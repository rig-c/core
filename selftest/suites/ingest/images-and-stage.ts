import { mkdirSync, writeFileSync, readFileSync, rmSync, existsSync, mkdtempSync, readdirSync } from 'node:fs';
import { resolve, join, dirname } from 'node:path';
import { buildRootFor } from '../../support/build-roots.ts';
import { harnessTemp } from '../../support/harness-temp.ts';
import { packageVersion } from '../../support/package-version.ts';
import { probeDetail } from '../../support/report.ts';
import { ROOT } from '../../support/root.ts';
import { runCli } from '../../support/run-cli.ts';
import { documentStageBeside } from '../../../src/cli/shared.ts';
import { compile, relativeImagesPath } from '../../../src/compile.ts';
import { ingest, type IngestOptions, IngestError } from '../../../src/ingest.ts';
import { modelDocument, MODEL_DOCUMENT_FILE } from '../../../src/model.ts';
import type { CompileResult } from '../../../src/types.ts';
import { type Say } from './round-trip.ts';
import type { RoundTrips } from './round-trip-cases.ts';

/**
 * IG101–IG102 (issue #1168): a gallery rig asked to carry its stage as a
 * bounding box, built, and the pair alone — `skeleton.json` and the atlas, no
 * model document — ingested with `--stage-box`, the way a consumer that ships
 * the Spine files would hand them back.
 */
function runStageBoxIngestCases(say: (name: string, ok: boolean, detail: string, why: string) => void, galleryDir: string, name: string, root: string): void {
  mkdirSync(root, { recursive: true });
  const rig = JSON.parse(readFileSync(join(galleryDir, name, 'rig.json'), 'utf8')) as { name: string; images?: string; skeleton: Record<string, unknown>; bones: Array<{ name: string }>; slots: Array<Record<string, unknown>> };
  rig.images = resolve(galleryDir, name, rig.images ?? '.');
  rig.skeleton.stageBox = { slot: 'stage', attachment: 'stage' };
  rig.slots.push({ name: 'stage', bone: rig.bones[0].name, attachment: 'stage' });
  writeFileSync(join(root, 'rig.json'), `${JSON.stringify(rig, null, 2)}\n`);
  const shipped = join(root, 'shipped');
  const original = compile({ rigPath: join(root, 'rig.json'), motionPath: join(galleryDir, name, 'motion.json'), outDir: shipped });
  mkdirSync(shipped, { recursive: true });
  writeFileSync(join(shipped, 'skeleton.json'), original.skeletonText);
  writeFileSync(join(shipped, 'skeleton.atlas'), original.atlasText);
  const source = JSON.parse(original.skeletonText) as Record<string, unknown>;
  const read = (skeleton: unknown, extra: Partial<IngestOptions>): ReturnType<typeof ingest> =>
    ingest(skeleton, { name: rig.name, art: 'none', source: 'skeleton.json', version: packageVersion(), ...extra });
  const rebuild = (result: ReturnType<typeof ingest>, tag: string): CompileResult => {
    const spec = join(root, `S-${tag}`);
    mkdirSync(spec, { recursive: true });
    writeFileSync(join(spec, 'rig.json'), `${JSON.stringify(result.rig, null, 2)}\n`);
    writeFileSync(join(spec, 'motion.json'), `${JSON.stringify(result.motion, null, 2)}\n`);
    return compile({ rigPath: join(spec, 'rig.json'), motionPath: join(spec, 'motion.json'), outDir: join(root, `B-${tag}`), atlasInPath: join(shipped, 'skeleton.atlas') });
  };
  const stageOf = (r: CompileResult): string => JSON.stringify(r.model.stage);

  // IG101 — read with the flag, the rebuild is the build; read without it, the stage is the header's box and nothing asks for the box.
  {
    const withBox = rebuild(read(source, { stageBox: 'stage' }), 'box');
    const withoutBox = rebuild(read(source, {}), 'header');
    const doc = modelDocument(original.model, original.skeletonText, original.atlasText);
    writeFileSync(join(shipped, MODEL_DOCUMENT_FILE), doc);
    const beside = documentStageBeside(join(shipped, 'skeleton.json'), original.skeletonText);
    const withDoc = rebuild(read(source, { stageBox: 'stage', ...(beside === undefined ? {} : { documentStage: beside }) }), 'doc');
    rmSync(join(shipped, MODEL_DOCUMENT_FILE));
    const probes = [
      ...(withBox.skeletonText === original.skeletonText ? [] : ['the rebuild from the shipped pair is not the build\'s skeleton.json, byte for byte']),
      ...(stageOf(withBox) === stageOf(original) ? [] : [`the rebuild's stage is ${stageOf(withBox)}, the build's ${stageOf(original)}`]),
      ...(withoutBox.model.stage?.box === undefined && stageOf(withoutBox) !== stageOf(original) ? [] : [`without --stage-box the rebuild's stage is ${stageOf(withoutBox)} — the flag is not what read the box`]),
      ...(beside !== undefined && withDoc.skeletonText === original.skeletonText ? [] : ['with the build\'s own document beside it the read was refused or rebuilt otherwise']),
    ];
    say(
      'IG101_A_STAGE_BOX_IS_READ_BACK_AS_THE_STAGE_FROM_THE_SHIPPED_PAIR_AND_THE_REBUILD_IS_THE_BUILD',
      probes.length === 0,
      probeDetail(probes.length === 0, probes, `gallery/${name} with a stage box on its root, the pair alone ingested with --stage-box stage: the rebuild states the stage ${stageOf(withBox)} and writes skeleton.json byte-identical to the build's; without the flag the stage is the header's box ${stageOf(withoutBox)} and nothing asks for the box; with the build's document beside it, the same rebuild`),
      'issue #1168: the shipped files carry the stage only if a reader of those files gets it back — and ingest → build is the reader this tree has',
    );
  }

  // IG102 — what build could not write back is refused by name; what build spells otherwise is the lossy STAGE_BOX_REWRITTEN.
  {
    type Plant = (json: { slots: Array<Record<string, unknown>>; bones: Array<Record<string, unknown>>; skins: Array<{ name: string; attachments: Record<string, Record<string, Record<string, unknown>>> }> }) => void;
    const planted = (plant: Plant): unknown => {
      const json = JSON.parse(original.skeletonText) as Parameters<Plant>[0];
      plant(json);
      return json;
    };
    const box = (json: Parameters<Plant>[0]): Record<string, unknown> => json.skins.find((k) => k.name === 'default')?.attachments.stage?.stage ?? {};
    const cases: Array<[string, unknown, Partial<IngestOptions>, string]> = [
      ['a slot the skeleton does not have', source, { stageBox: 'nowhere' }, 'has no slot "nowhere"'],
      ['a slot on a bone below the root', planted((json) => void (json.slots.find((sl) => sl.name === 'stage')!.bone = json.bones[1].name)), { stageBox: 'stage' }, 'which is not the root'],
      ['a box that is not a rectangle', planted((json) => void ((box(json).vertices as number[])[2] += 1)), { stageBox: 'stage' }, 'not the four corners of one axis-aligned rectangle'],
      ['a clipping polygon in the slot', planted((json) => void (box(json).type = 'clipping')), { stageBox: 'stage' }, 'not a bounding box'],
      ['--stage beside it', source, { stageBox: 'stage', stage: { x: 0, y: 0, width: 1, height: 1 } }, 'two sources for one value'],
      ['a document stating another stage', source, { stageBox: 'stage', documentStage: { x: 0, y: 0, width: 1, height: 1 } }, 'disagree'],
    ];
    const missed: string[] = [];
    for (const [label, skeleton, extra, expected] of cases) {
      let message: string | null = null;
      try {
        read(skeleton, extra);
      } catch (err) {
        message = err instanceof IngestError ? err.message : `NOT an IngestError: ${(err as Error).message}`;
      }
      if (message === null || !message.includes(expected)) missed.push(`${label}: ${message === null ? 'read without a word' : message.slice(0, 200)}`);
    }
    const respelled = planted((json) => {
      const b = box(json);
      const v = b.vertices as number[];
      b.vertices = [...v.slice(2), ...v.slice(0, 2)];
      b.color = '60ef00ff';
    });
    const rewritten = read(respelled, { stageBox: 'stage' });
    const finding = rewritten.findings.find((f) => f.code === 'STAGE_BOX_REWRITTEN');
    const back = rebuild(rewritten, 'respelled');
    if (finding?.kind !== 'lossy' || !finding.detail.includes('color') || !finding.detail.includes("build's order")) missed.push(`the box in another order with the editor's colour came back with ${JSON.stringify(finding ?? 'no STAGE_BOX_REWRITTEN finding')}`);
    if (back.skeletonText !== original.skeletonText) missed.push('the respelled box did not rebuild the build\'s skeleton.json');
    say(
      'IG102_A_STAGE_BOX_BUILD_COULD_NOT_WRITE_BACK_IS_REFUSED_BY_NAME',
      missed.length === 0,
      probeDetail(missed.length === 0, missed, `${cases.length} refusal(s), each by name; the box in another order with the editor's colour is LOSS STAGE_BOX_REWRITTEN and rebuilds the build byte for byte`),
      'a slot named by the caller that holds no stage is the caller\'s mistake to be told about, not a number to guess',
    );
  }
}

export function runImagesAndStage(say: Say, { candidates, trips }: RoundTrips): void {
  // --- IG13–IG15: the images directory a decompiled spec carries itself ------
  //
  // 🚨 The claim is an EQUALITY between two rebuilds, not "it builds". A spec
  // whose `images` pointed somewhere else would still build wherever a PNG of
  // the right name happened to sit, so green is not the measurement — the
  // measurement is that dropping `--images` from the command line changes
  // nothing about the file that comes out.
  //
  // ⚠️ One rig rather than all eleven, on purpose: the field is a property of
  // the spec's header and not of its contents, so a second rig re-measures the
  // same line of code with a bigger bill. `IG00`/`IG01` are where breadth lives.
  {
    const probeCandidate = candidates.find((c) => c.name === 'ingest_probe')!;
    /**
     * build → ingest → build it twice: once handed NO images directory, which
     * is the thing `images` is supposed to make unnecessary, and once handed the
     * directory on the command line, which is the reference the first is held to.
     *
     * `writeImages` is the whole subject. False is the state before issue #595
     * and the red half of the pair — and because BOTH rebuilds run off the same
     * spec directory, a red run that fails while its flagged twin succeeds
     * names the field as the only difference, rather than a missing PNG.
     */
    const imagesTrip = (
      writeImages: boolean,
    ): { specDir: string; artDir: string; images?: string; unflagged?: CompileResult; refusal?: string; flagged: CompileResult } => {
      const root = buildRootFor(probeCandidate.home, 'rigc-ingest-images-');
      const [aDir, bDir, fDir, specDir] = ['A', 'B', 'F', 'S'].map((leaf) => join(root, leaf));
      // Every output directory a sibling of every other, for the reason
      // `ingestRoundTrip` says: a path written `relative(outDir, …)` is a
      // property of the depth it was written at.
      for (const dir of [aDir, bDir, fDir, specDir]) mkdirSync(dir, { recursive: true });
      const a = compile({
        rigPath: probeCandidate.rigPath,
        motionPath: probeCandidate.motionPath,
        outDir: aDir,
        manifestPath: probeCandidate.manifestPath,
        imagesDir: probeCandidate.imagesDir,
      });
      const artDirs = [...new Set(a.images.map((img) => dirname(img.absPath)))];
      if (artDirs.length !== 1) {
        throw new Error(`internal: the coverage probe draws its parts from ${artDirs.length} directories, not one`);
      }
      // Spelled exactly as `cli.ts` spells it, by calling the same function.
      const images = writeImages ? relativeImagesPath(specDir, artDirs[0]) : undefined;
      const result = ingest(JSON.parse(a.skeletonText), {
        name: (JSON.parse(readFileSync(probeCandidate.rigPath, 'utf8')) as { name: string }).name,
        art: 'loose',
        images,
        source: 'skeleton.json',
        version: packageVersion(),
      });
      writeFileSync(join(specDir, 'rig.json'), `${JSON.stringify(result.rig, null, 2)}\n`);
      writeFileSync(join(specDir, 'motion.json'), `${JSON.stringify(result.motion, null, 2)}\n`);
      const specs = { rigPath: join(specDir, 'rig.json'), motionPath: join(specDir, 'motion.json') };
      const flagged = compile({ ...specs, outDir: fDir, imagesDir: artDirs[0] });
      try {
        return { specDir, artDir: artDirs[0], images, unflagged: compile({ ...specs, outDir: bDir }), flagged };
      } catch (err) {
        return { specDir, artDir: artDirs[0], images, refusal: err instanceof Error ? err.message : String(err), flagged };
      }
    };

    const carried = imagesTrip(true);
    const sameSkeleton = carried.unflagged?.skeletonText === carried.flagged.skeletonText;
    const sameAtlas = carried.unflagged?.atlasText === carried.flagged.atlasText;
    const pointsAtTheArt = carried.images !== undefined && resolve(carried.specDir, carried.images) === carried.artDir;
    say(
      'IG13_A_SPEC_THAT_CARRIES_ITS_IMAGES_DIRECTORY_REBUILDS_WITH_NO_FLAG_AND_IS_THE_SAME_FILE',
      sameSkeleton && sameAtlas && pointsAtTheArt,
      carried.unflagged === undefined
        ? `the rebuild with no --images was REFUSED: ${carried.refusal}`
        : `\`images\` = ${JSON.stringify(carried.images)}, resolving to ${pointsAtTheArt ? 'the art directory' : 'SOMEWHERE ELSE'}; ` +
            `rebuilt with no --images: skeleton.json ${carried.unflagged.skeletonText.length} B ` +
            `${sameSkeleton ? 'identical to' : 'DIFFERS from'} the rebuild given --images, atlas ` +
            `${sameAtlas ? 'identical' : 'DIFFERS'}`,
      'issue #595: a decompiled spec that needs a flag on every build is a spec whose `note` has to say so. The ' +
        'field is written with `relativeImagesPath`, the same function `build` spells `skeleton.images` with, so ' +
        'the two conventions cannot drift — and the verdict is the equality rather than a green build, because a ' +
        'spelling that pointed at a different directory of PNGs by the same names would build and be wrong',
    );

    // The red half. It is the state this repository shipped until #595, so it
    // is not a hypothetical mutant — it is the behaviour, kept as a control.
    const bare = imagesTrip(false);
    const namesTheSpecDir = bare.refusal !== undefined && bare.refusal.includes(bare.specDir);
    say(
      'IG14_WITHOUT_THE_FIELD_THE_SAME_SPEC_RESOLVES_ITS_PARTS_AGAINST_ITS_OWN_DIRECTORY_AND_IS_REFUSED_BY_NAME',
      bare.unflagged === undefined && namesTheSpecDir && bare.flagged.skeletonText.length > 0,
      bare.unflagged !== undefined
        ? `the rebuild given no --images SUCCEEDED (${bare.unflagged.skeletonText.length} B) with \`images\` = ` +
            `${JSON.stringify(bare.images)} — so this is not the field-absent trip it has to be, and the case ` +
            'measured something else'
        : `refused: ${bare.refusal}; the same spec built from the same directory WITH --images, ` +
            `${bare.flagged.skeletonText.length} B — so the field is the only difference`,
      'the negative control for IG13, and the measurement behind the card: with the field absent an `image` name ' +
        'resolves against the spec\'s OWN directory — `--out`, which holds rig.json, motion.json and findings.json ' +
        'and no art — so the parts are looked for in the one place they are certainly not. The flagged twin is the ' +
        'other side: without it a run that failed because the PNGs had moved would read as this one',
    );

    // --- IG15: the same flag as the CLI presents it ---------------------------
    //
    // The library takes a spelled string; `cli.ts` is what turns a directory
    // somebody typed into it, and that half is reachable only through a real
    // invocation. Three clauses, because a refusal with no positive control
    // beside it is satisfied by refusing everything.
    const cliRoot = mkdtempSync(join(harnessTemp(), 'rigc-ingest-images-cli-'));
    const cliSkeleton = join(cliRoot, 'skeleton.json');
    writeFileSync(cliSkeleton, trips.get('ingest_probe')!.a.skeletonText);
    const artDir = resolve(dirname(probeCandidate.rigPath));
    const outOf = (leaf: string): string => join(cliRoot, leaf);
    const refusedPair = runCli(['ingest', cliSkeleton, '--out', outOf('none'), '--art', 'none', '--images', artDir]);
    const accepted = runCli(['ingest', cliSkeleton, '--out', outOf('loose'), '--art', 'loose', '--images', artDir]);
    const unflagged = runCli(['ingest', cliSkeleton, '--out', outOf('plain'), '--art', 'loose']);
    const written = existsSync(join(outOf('loose'), 'rig.json'))
      ? (JSON.parse(readFileSync(join(outOf('loose'), 'rig.json'), 'utf8')) as { images?: string }).images
      : undefined;
    const cliFaults: string[] = [];
    if (refusedPair.status !== 2 || !refusedPair.stderr.includes('--images') || !refusedPair.stderr.includes('--art none')) {
      cliFaults.push(`--art none + --images exited ${String(refusedPair.status)} saying ${JSON.stringify(refusedPair.stderr.slice(0, 120))}`);
    }
    if (accepted.status !== 0) cliFaults.push(`--art loose + --images exited ${String(accepted.status)}`);
    if (written === undefined || resolve(outOf('loose'), written) !== artDir) {
      cliFaults.push(`the written \`images\` is ${JSON.stringify(written)}, which does not resolve to ${artDir}`);
    }
    if (accepted.stdout.includes('--images <dir>')) cliFaults.push('the build hint still asks for --images after writing the field');
    if (!unflagged.stdout.includes('--images <dir>')) cliFaults.push('the build hint omits --images even with no field written');
    say(
      'IG15_THE_CLI_WRITES_THE_DIRECTORY_IT_WAS_GIVEN_REFUSES_THE_PAIR_THAT_MEANS_NOTHING_AND_STOPS_ASKING',
      cliFaults.length === 0,
      cliFaults.length === 0
        ? `\`--art none --images\` refused (exit ${String(refusedPair.status)}), \`--art loose --images\` wrote ` +
            `${JSON.stringify(written)} resolving to the directory given, and the build hint asks for --images only ` +
            'when the spec does not carry it'
        : cliFaults.join('; '),
      '`--art none` writes no `image` at all, so an images directory under it would be the base of nothing — ' +
        'measured: an `--art none` spec rebuilt with `--images /nonexistent` is byte-identical to one rebuilt ' +
        'without it. Refused rather than ignored, the way `chainfit` refuses `--atlas`. The hint clause is the ' +
        'same rule pointed at the output: the command prints the build line a caller will run, and a line asking ' +
        'for a flag the spec just made unnecessary is the defect #595 is about, printed',
    );
  }

  // --- IG99–IG100: a rigc build's stage is its document's (issue #907) ------
  //
  // Since #907 a rigc build's header is the setup-pose bounding box and the
  // stage is only in `skeleton.model.json`. `ingest` reads the rebuild's stage
  // from the document beside the skeleton (`documentStageBeside`) when its
  // `spine.sha256` is that skeleton's digest, and the header otherwise. IG99
  // takes the gallery rig whose stage and box differ most, measured rather
  // than named; IG100 is the document of another skeleton, which is not read.
  {
    const galleryDir = resolve(ROOT, 'gallery');
    const rows = existsSync(galleryDir)
      ? readdirSync(galleryDir).sort().filter((n) => existsSync(join(galleryDir, n, 'rig.json')) && existsSync(join(galleryDir, n, 'motion.json')))
      : [];
    const docRoot = mkdtempSync(join(harnessTemp(), 'rigc-ingest-docstage-'));
    /** One gallery build, written as `build` writes it: the pair and the document. */
    const written = rows.map((name) => {
      const dir = join(docRoot, name, 'A');
      mkdirSync(dir, { recursive: true });
      const built = compile({ rigPath: join(galleryDir, name, 'rig.json'), motionPath: join(galleryDir, name, 'motion.json'), outDir: dir });
      writeFileSync(join(dir, 'skeleton.json'), built.skeletonText);
      writeFileSync(join(dir, 'skeleton.atlas'), built.atlasText);
      writeFileSync(join(dir, MODEL_DOCUMENT_FILE), modelDocument(built.model, built.skeletonText, built.atlasText));
      const head = (JSON.parse(built.skeletonText) as { skeleton: Record<string, unknown> }).skeleton;
      const stage = built.model.stage;
      const ratio = stage === null || typeof head.width !== 'number' || typeof head.height !== 'number' ? 1 : (head.width * head.height) / (stage.width * stage.height);
      return { name, dir, built, ratio };
    });
    const widest = written.reduce<(typeof written)[number] | null>((m, r) => (m === null || Math.abs(Math.log(r.ratio)) > Math.abs(Math.log(m.ratio)) ? r : m), null);
    /** Ingest the build in `dir` with `documentStage` as given, rebuild through its atlas, and hand back the rebuild. */
    const rebuild = (name: string, dir: string, documentStage: ReturnType<typeof documentStageBeside>, tag: string): CompileResult => {
      const spec = join(docRoot, name, `S-${tag}`);
      mkdirSync(spec, { recursive: true });
      const read = ingest(JSON.parse(readFileSync(join(dir, 'skeleton.json'), 'utf8')) as Record<string, unknown>, { name: (JSON.parse(readFileSync(join(galleryDir, name, 'rig.json'), 'utf8')) as { name: string }).name, art: 'none', source: 'skeleton.json', version: packageVersion(), ...(documentStage === undefined ? {} : { documentStage }) });
      writeFileSync(join(spec, 'rig.json'), `${JSON.stringify(read.rig, null, 2)}\n`);
      writeFileSync(join(spec, 'motion.json'), `${JSON.stringify(read.motion, null, 2)}\n`);
      return compile({ rigPath: join(spec, 'rig.json'), motionPath: join(spec, 'motion.json'), outDir: join(docRoot, name, `B-${tag}`), atlasInPath: join(dir, 'skeleton.atlas') });
    };
    const box = (r: CompileResult): string => {
      const h = (JSON.parse(r.skeletonText) as { skeleton: Record<string, unknown> }).skeleton;
      return `${String(h.width)}x${String(h.height)}`;
    };
    const stageOf = (r: CompileResult): string => (r.model.stage === null ? 'none' : `${r.model.stage.width}x${r.model.stage.height}`);
    if (widest === null) {
      console.log(`  SKIP  IG99–IG100 did not run: no gallery rig under ${galleryDir}.`);
      console.log('          ⚠️ This is a HOLE in this run, not a pass — no rigc build was ingested against its document.');
    } else {
      const skeletonPath = join(widest.dir, 'skeleton.json');
      const read = documentStageBeside(skeletonPath, readFileSync(skeletonPath, 'utf8'));
      const original = widest.built;
      const back = rebuild(widest.name, widest.dir, read, 'doc');
      const planted = rebuild(widest.name, widest.dir, undefined, 'header');
      const probes = [
        ...(widest.ratio === 1 ? ['no gallery rig\'s header box differs from its stage, so nothing here tells the two readings apart'] : []),
        ...(read === undefined || read === null ? [`the document beside gallery/${widest.name}'s skeleton was not read (${JSON.stringify(read)})`] : []),
        ...(stageOf(back) === stageOf(original) ? [] : [`the rebuilt document's stage is ${stageOf(back)}, the original's ${stageOf(original)}`]),
        ...(back.skeletonText === original.skeletonText ? [] : ['the rebuilt skeleton.json is not the build\'s, byte for byte']),
        ...(back.atlasText === original.atlasText ? [] : ['the rebuilt skeleton.atlas is not the build\'s, byte for byte']),
        ...(stageOf(planted) === box(original) && stageOf(planted) !== stageOf(original) ? [] : [`the header read as the stage rebuilt a stage of ${stageOf(planted)}, where the box is ${box(original)} — the plant did not show the reading`]),
      ];
      say(
        'IG99_A_RIGC_BUILDS_STAGE_IS_READ_FROM_ITS_DOCUMENT_AND_THE_REBUILT_PAIR_IS_THE_BUILD',
        probes.length === 0,
        probeDetail(probes.length === 0, probes, `gallery/${widest.name} (the widest stage/box gap of ${written.length} gallery build(s)): stage ${stageOf(original)}, header box ${box(original)}; ingested with the document beside it, the rebuild states the stage ${stageOf(back)} and writes skeleton.json and skeleton.atlas byte-identical to the build's; the header read as the stage (the plant) rebuilt the stage ${stageOf(planted)}`),
        'issue #907: every reader of the stage reads the stage, never the header — and on a rigc build the header is the setup-pose bounding box, so an ingest reading it as the stage rebuilds a rig whose stage is its own box and measures A14 and A19 against a number the author never stated',
      );
      // IG100: the document of another skeleton — the same build's document beside a skeleton one byte different — is not read.
      const otherDir = join(docRoot, widest.name, 'other');
      mkdirSync(otherDir, { recursive: true });
      const otherSkeleton = join(otherDir, 'skeleton.json');
      writeFileSync(otherSkeleton, `${original.skeletonText}\n`);
      writeFileSync(join(otherDir, 'skeleton.atlas'), original.atlasText);
      writeFileSync(join(otherDir, MODEL_DOCUMENT_FILE), modelDocument(original.model, original.skeletonText, original.atlasText));
      const stray = documentStageBeside(otherSkeleton, readFileSync(otherSkeleton, 'utf8'));
      const strayBack = rebuild(widest.name, otherDir, stray, 'stray');
      const matched = documentStageBeside(skeletonPath, readFileSync(skeletonPath, 'utf8'));
      const probes100 = [
        ...(stray === undefined ? [] : [`a document whose spine.sha256 is not the skeleton beside it was read: ${JSON.stringify(stray)}`]),
        ...(stageOf(strayBack) === box(original) ? [] : [`with the stray document left unread the rebuild's stage is ${stageOf(strayBack)}, not the header's box ${box(original)}`]),
        ...(matched !== undefined ? [] : ['the matching document beside the build itself was not read, so this case shows nothing']),
      ];
      say(
        'IG100_A_DOCUMENT_WHOSE_DIGEST_IS_NOT_THE_SKELETONS_IS_NOT_READ_AND_THE_STAGE_IS_THE_HEADERS_BOX',
        probes100.length === 0,
        probeDetail(probes100.length === 0, probes100, `gallery/${widest.name}'s document beside its skeleton with one byte appended: not read, the rebuild's stage is the header's box ${stageOf(strayBack)}; beside the skeleton it digests, read (${JSON.stringify(matched)})`),
        'issue #907: a document is evidence about the skeleton it digests and no other — reading the stage off a document written beside some other skeleton would hand the rebuild a number about a different file',
      );
      // IG101–IG102: the stage a rig carried as a bounding box (issue #1168), read back from the files a consumer ships.
      runStageBoxIngestCases(say, galleryDir, widest.name, join(docRoot, widest.name, 'box'));
    }
    rmSync(docRoot, { recursive: true, force: true });
  }
}
