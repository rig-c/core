import { relativeImagesPath } from '../../compile.ts';
import { findingLine, ingest, type IngestFinding, IngestSpecRefused, type IngestStage } from '../../ingest.ts';
import { MODEL_DOCUMENT_FILE } from '../../model.ts';
import { spelledDir } from '../run_stamp.ts';
import { existsSync, readFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { documentStageBeside, readJsonFile, readVersion, UsageError } from '../shared.ts';

export function resolveIngestSource(positional: string[]): string {
  const [source] = positional;
  if (!source) throw new UsageError('ingest takes one path: <skeleton.json>');
  const skeletonPath = resolve(source);
  if (!existsSync(skeletonPath)) throw new UsageError(`nothing at ${skeletonPath}`);
  // The same sentence `resolveArtifacts` refuses a `.spine` with, for the same
  // reason (docs/INGEST.md §5): this reads Spine 4.3 skeleton JSON and nothing
  // else — not a project file, not a binary `.skel`, not the atlas.
  if (!skeletonPath.endsWith('.json')) {
    throw new UsageError(
      `${skeletonPath} is not a .json skeleton — ingest reads Spine 4.3 skeleton JSON and nothing else: not a ` +
        '.spine project, not a binary .skel, not an atlas. Re-export as JSON',
    );
  }
  return skeletonPath;
}

export function printIngestResult(findings: IngestFinding[], outDir: string, art: 'loose' | 'none', specImages: string | undefined): void {
  // Grouped by kind rather than printed in discovery order: a blocker is what
  // decides the exit code, and a reader scanning for one should not have to
  // read past a hundred DURATION lines to find it.
  // The gutter words are `INGEST_GUTTERS`, which is also the column
  // `docs/INGEST.md` §2.0's finding-code table is keyed on (issue #675); the
  // line, its pad and its pointer to the code's row are `findingLine`'s (#1397).
  for (const kind of ['blocker', 'judgement', 'lossy'] as const) {
    for (const finding of findings.filter((f) => f.kind === kind)) console.log(findingLine(finding));
  }
  console.log(`rigc: wrote ${join(outDir, 'rig.json')}`);
  console.log(`rigc: wrote ${join(outDir, 'motion.json')}`);
  console.log(`rigc: wrote ${join(outDir, 'findings.json')}`);
  // The hint is the command the caller will actually run, so it drops `--images`
  // exactly when the spec now carries the directory itself — a hint that asks for
  // a flag the spec made unnecessary is the defect issue #595 is about, printed.
  const artFlag = art === 'none' ? ' --atlas-in <pack.atlas>' : specImages === undefined ? ' --images <dir>' : '';
  console.log(
    `rigc: build it with  rigc build --rig ${join(outDir, 'rig.json')} --motion ${join(outDir, 'motion.json')}` +
      `${artFlag} --out <dir>`,
  );

  const blockers = findings.filter((f) => f.kind === 'blocker');
  if (blockers.length > 0) {
    console.error(
      `rigc: ${blockers.length} blocker(s) — both specs were written, and a build from them will NOT be the ` +
        `skeleton that was read (${[...new Set(blockers.map((f) => f.code))].join(', ')})`,
    );
    process.exit(1);
  }
}

export function readIngest(flags: Record<string, string>, positional: string[]) {
  const skeletonPath = resolveIngestSource(positional);
  if (flags.out === undefined) throw new UsageError('ingest needs --out <dir> — the directory to write rig.json and motion.json into');
  const art = flags.art ?? 'loose';
  if (art !== 'loose' && art !== 'none') {
    throw new UsageError(
      `--art is ${JSON.stringify(art)}; it is "loose" (name an image per attachment, for \`build --images <dir>\`) ` +
        'or "none" (state width/height only, for `build --atlas-in <pack>`). A skeleton encodes neither, which is ' +
        'why this is a flag',
    );
  }
  let stage: IngestStage | undefined;
  if (flags.stage !== undefined) {
    // Number('') is zero, but a missing coordinate is not an authored zero.
    const parts = flags.stage.split(',').map((field) => field.trim() === '' ? NaN : Number(field));
    if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) {
      throw new UsageError(`--stage is ${JSON.stringify(flags.stage)}; give four numbers, x,y,width,height`);
    }
    stage = { x: parts[0], y: parts[1], width: parts[2], height: parts[3] };
  }
  // By the platform's link rule, as `build`'s is (issues #1773, #1775): `images` below is spelled from it as a relative path.
  const outDir = spelledDir(flags.out);
  /**
   * The rig spec's own `images`, spelled from `--out` the way `build` spells
   * `skeleton.images` from its own output directory — the SAME function, so the
   * two conventions cannot drift (issue #595). Without it the field is left out,
   * an `image` name resolves against the spec's own directory, and every rebuild
   * of the spec has to carry `build --images <dir>`.
   */
  let specImages: string | undefined;
  if (flags.images !== undefined) {
    // Refused rather than ignored, for the reason `chainfit` refuses `--atlas`:
    // a flag that silently does nothing is worse than one that says why it
    // cannot. Measured — an `--art none` spec rebuilt with `--images` naming a
    // directory that does not exist is byte-identical to one rebuilt without
    // it, because no attachment carries an `image` for that directory to be the
    // base of.
    if (art === 'none') {
      throw new UsageError(
        '--images <dir> and --art none contradict: `none` writes width/height and no `image` at all, so the rig ' +
          "spec's `images` directory would be the base of nothing and no rebuild would read it. Use --art loose to " +
          'name an image per attachment, or drop --images — an `--art none` spec rebuilds with `build --atlas-in ' +
          '<pack.atlas>`',
      );
    }
    // Not checked for existence, deliberately: `ingest` reads the skeleton and
    // nothing else, so the parts may well be extracted AFTER the specs are
    // written, and refusing a directory this command never opens would refuse a
    // legitimate order of work. `build` is where a missing PNG is named.
    specImages = relativeImagesPath(outDir, spelledDir(flags.images));
  }
  console.log(`rigc ingest ${skeletonPath}`);
  console.log(`  ..    out  ${outDir}`);
  console.log(`  ..    art  ${art}`);
  if (specImages !== undefined) console.log(`  ..    images ${specImages}  (the rig spec's own, from ${outDir})`);

  /**
   * What the run has to report, however the parse went.
   *
   * 🔒 A spec the tree's own parser refuses is a **finding**, not an escape
   * (issue #692): the three files are written, the coded `BLOCK` line is
   * printed, and the exit code comes off the findings like every other run's.
   * The two specs are read as `unknown` because that is all this function does
   * with them — `JSON.stringify` — and a cast to `RigSpec` here would be this
   * file claiming a parse that did not happen.
   */
  // A rigc build's stage is the model document's beside it, when that document is this skeleton's (issue #907): its header is the
  // setup-pose bounding box. An export, or a skeleton with no such document, is read off its header.
  const documentStage = documentStageBeside(skeletonPath, readFileSync(skeletonPath, 'utf8'));
  if (documentStage !== undefined) {
    console.log(`  ..    stage  ${documentStage === null ? 'none declared' : `${documentStage.width} x ${documentStage.height}`} — read from the ${MODEL_DOCUMENT_FILE} beside it (its spine.sha256 is this skeleton's); the header's box is the setup-pose bounding box`);
  }
  if (flags['stage-box'] !== undefined) console.log(`  ..    stage  read from the bounding box in slot "${flags['stage-box']}" (--stage-box); the header's box is the setup-pose bounding box`);
  let result: { rig: unknown; motion: unknown; findings: IngestFinding[] };
  try {
    result = ingest(readJsonFile(skeletonPath), {
      ...(documentStage === undefined ? {} : { documentStage }),
      name: flags.name ?? basename(skeletonPath, '.json'),
      art,
      images: specImages,
      stage,
      ...(flags['stage-box'] === undefined ? {} : { stageBox: flags['stage-box'] }),
      source: basename(skeletonPath),
      version: readVersion(),
    });
  } catch (err) {
    if (!(err instanceof IngestSpecRefused)) throw err;
    result = { rig: err.rig, motion: err.motion, findings: err.findings };
  }

  return { outDir, result, art, specImages } as const;
}
