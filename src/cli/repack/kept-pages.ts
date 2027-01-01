import { type ParsedAtlas } from '../../atlas/reader.ts';
import { CompileError } from '../../errors.ts';
import { MODEL_DOCUMENT_FILE, pagesOfAtlas, spineFileSha256 } from '../../model.ts';
import { skeletonDifferences } from '../../repack/comparisons.ts';
import { RepackError } from '../../repack/contract.ts';
import { resolveWrittenPath } from '../../written_path.ts';
import { type BuildGate, type BuildReport, writeBuildReport } from '../build_command.ts';
import { parseJsonNamed } from '../cut_inputs.ts';
import { constants, copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { ACCEPT_FLAG, KEEP_PAGES_FLAG } from './options.ts';
import { SKELETON_DIFFERENCES_SHOWN, skeletonHead, stagedBuild } from './rebuild.ts';

/** The name the input atlas is staged under in the work directory: not `skeleton.atlas`, which the build writes beside it. */
const KEPT_ATLAS = 'kept.atlas';

/**
 * `--keep-pages`' tail (issue #1339): `build --atlas-in` over the input atlas
 * — the build that resolves every part against a pack somebody already made
 * and writes no page — then the two checks that say the document it spelled
 * describes the files on disk, then the one write.
 *
 * The input atlas and its pages are staged as copies in the build's own
 * directory, so `--atlas-in`'s re-anchored page names (`relative(outDir, …)`)
 * are the atlas's own spellings and the document's `pages` names what sits
 * beside the input skeleton. Nothing under the input is opened for writing.
 *
 *   (a) the document's `pages` are `pagesOfAtlas` of the input atlas text,
 *       field for field — what `build` would have stated had it written this
 *       atlas itself;
 *   (b) the rebuilt `skeleton.json` is byte-identical to the input's, so the
 *       document's `spine.sha256` names the file it will sit beside. There is
 *       no acceptance here: a digest of a skeleton that is not on disk is the
 *       document the command exists not to write;
 *   (c) the gate is green — `runBuild` returns only then.
 */
export function keptPagesDocument(c: {
  gate: BuildGate;
  record: BuildReport | null;
  input: { skeletonPath: string; atlasPath: string };
  skeletonText: string;
  atlasText: string;
  parsed: ParsedAtlas;
  out: string;
  rigPath: string;
  motionPath: string;
  buildDir: string;
  profile: string;
}): void {
  const atlasDir = dirname(c.input.atlasPath);
  mkdirSync(c.buildDir, { recursive: true });
  const keptAtlas = join(c.buildDir, KEPT_ATLAS);
  writeFileSync(keptAtlas, c.atlasText);
  for (const page of c.parsed.pages) {
    const to = join(c.buildDir, page.name);
    mkdirSync(dirname(to), { recursive: true });
    copyFileSync(resolveWrittenPath(atlasDir, page.name), to);
  }

  // (c) `build --atlas-in` through the entry's own gate. It returns only green; a red gate exits from inside it.
  // A compile refusal names the staged copy of the atlas, so it is restated naming the input's own.
  try {
    stagedBuild({ rig: c.rigPath, motion: c.motionPath, out: c.buildDir, 'atlas-in': keptAtlas, profile: c.profile }, c.gate, c.record);
  } catch (err) {
    if (!(err instanceof CompileError)) throw err;
    throw new RepackError(`the build against ${c.input.atlasPath} as it stands refused: ${err.message.split(keptAtlas).join(c.input.atlasPath)} — nothing was written`);
  }

  const lost: string[] = [];
  const documentText = readFileSync(join(c.buildDir, MODEL_DOCUMENT_FILE), 'utf8');
  const doc = parseJsonNamed(documentText, join(c.buildDir, MODEL_DOCUMENT_FILE)) as { pages?: unknown; spine?: { sha256?: unknown } };
  const stated = skeletonDifferences(pagesOfAtlas(c.atlasText), doc.pages, SKELETON_DIFFERENCES_SHOWN);
  const regionCount = c.parsed.pages.reduce((n, p) => n + p.regions.length, 0);
  if (stated.total > 0) {
    lost.push(
      `(a) pages: ${stated.total} place(s) where the document would not state the atlas as it stands${stated.total > stated.lines.length ? ` (the first ${stated.lines.length})` : ''} — "the input" is the atlas read, "the rebuild" the document:`,
      ...stated.lines.map((d) => `  pages${d.startsWith('[') ? '' : '.'}${d}`),
    );
  } else {
    console.log(
      `  ..    check  (a) pages: the document states the atlas's ${c.parsed.pages.length} page(s) and ${regionCount} region(s) as they stand, field for field (pagesOfAtlas of the input atlas) — ` +
        'no page and no atlas is written',
    );
  }
  const outSkeleton = readFileSync(join(c.buildDir, 'skeleton.json'), 'utf8');
  if (outSkeleton === c.skeletonText) {
    console.log("  ..    check  (b) skeleton.json: byte-identical to the input's — the document's spine.sha256 names the file on disk");
  } else {
    const diff = skeletonDifferences(parseJsonNamed(c.skeletonText, c.input.skeletonPath), parseJsonNamed(outSkeleton, join(c.buildDir, 'skeleton.json')), SKELETON_DIFFERENCES_SHOWN);
    lost.push(
      `(b) ${skeletonHead(diff.total, c.skeletonText, outSkeleton)}${diff.total > diff.lines.length ? ` (the first ${diff.lines.length})` : ''}:`,
      ...diff.lines.map((d) => `  ${d}`),
      `  the document's spine.sha256 would name this rebuild, not the skeleton.json beside it — the one thing --${KEEP_PAGES_FLAG} must not write, so it takes no --${ACCEPT_FLAG}. ` +
        'repack without it writes the rebuild together with its own atlas and pages, every difference listed under that flag; a build written before 2.2.0, whose header was the stage, differs here in its header box and nowhere else',
    );
  }
  if (lost.length > 0) throw new RepackError(`no ${MODEL_DOCUMENT_FILE} describes these files as they stand, so nothing was written to ${c.out}:\n${lost.map((l) => `  ${l}`).join('\n')}`);
  if (doc.spine?.sha256 !== spineFileSha256(c.skeletonText)) throw new Error(`internal: the staged ${MODEL_DOCUMENT_FILE}'s spine.sha256 is not the digest of the skeleton.json it was built from`);
  console.log('  ..    check  (c) gate: green — the report above, on the build against the atlas as it stands');

  mkdirSync(c.out, { recursive: true });
  // `readKeptOut` refused an existing document; one appearing since is refused here rather than written over.
  copyFileSync(join(c.buildDir, MODEL_DOCUMENT_FILE), join(c.out, MODEL_DOCUMENT_FILE), constants.COPYFILE_EXCL);
  console.log(`rigc: wrote ${join(c.out, MODEL_DOCUMENT_FILE)}`);
  if (c.record !== null) writeBuildReport(c.record);
  if (resolve(c.out) === resolve(dirname(c.input.skeletonPath))) console.log(c.gate.look(c.out));
  else {
    console.log(
      `rigc: ${MODEL_DOCUMENT_FILE} names the atlas's pages as paths from ${dirname(c.input.skeletonPath)} and the digest of the skeleton.json there; ` +
        'it is read beside those files',
    );
  }
}
