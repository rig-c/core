import { mkdirSync, writeFileSync, readFileSync, rmSync, existsSync, mkdtempSync, readdirSync } from 'node:fs';
import { resolve, join, dirname, basename } from 'node:path';
import { writeBoneRotation } from '../support/bone-rotation.ts';
import { refusalOf, LINK_GEOMETRY_IS_ENCODING } from '../support/build-probes.ts';
import { buildRootFor } from '../support/build-roots.ts';
import { corpusExports } from '../support/corpus-exports.ts';
import { INGEST_CORPUS_ROOT } from '../support/corpus-root.ts';
import { floorProbes } from '../support/floor-probes.ts';
import { ingestFindingCodes, ruleRowOf, ROW_ANCHOR } from '../support/guide-readers.ts';
import { readTallyHarnessSources, type TallyHarnessSources } from '../support/harness-sources.ts';
import { harnessTemp } from '../support/harness-temp.ts';
import { isIngestObject, differingJsonPaths } from '../support/ingest-json.ts';
import { type IngestCandidate, writeIngestProbe, INGEST_PROBE_MOTION } from '../support/ingest-probe.ts';
import { keyOrderReading, parserDefaultRowsHeld } from '../support/key-order-probes.ts';
import { OVERLAY, ARTICULATED, CONTAINED } from '../support/legacy-fixtures.ts';
import { gateTextsOf } from '../support/model-probes.ts';
import { galleryExampleNames, buildRootIn, type OmissionBuild, omissionBuilds } from '../support/omission-builds.ts';
import { packageVersion } from '../support/package-version.ts';
import { raisedBy } from '../support/plant-faults.ts';
import { writeProbePng, writeProbeRig } from '../support/probe-rig.ts';
import { probeDetail, reportCase, firstFew } from '../support/report.ts';
import {
  PATH_RIG,
  pathMotion,
  PATH_MOVE,
  threeTipsRig,
  threeTipsMotion,
  THREE_TIPS,
  inheritChainRig,
  inheritChainMotion,
  timelineMotion,
  PATH_LENGTH_OPEN_VERTICES,
  PATH_RIDE_CONSTRAINT,
} from '../support/rig-fixture-variants.ts';
import { ROOT } from '../support/root.ts';
import { runCli } from '../support/run-cli.ts';
import { writeSeriesProbe, buildSeriesProbe, SERIES_COUNT } from '../support/series-probe.ts';
import { withoutStageBox, stageFieldsOf, type LoadedAttachment, loadedAttachments } from '../support/skeleton-probes.ts';
import { STATIC_MOTION } from '../support/static-motion.ts';
import { validate, threadedModel } from '../support/supplier-journal.ts';
import { documentStageBeside } from '../../src/cli/shared.ts';
import { compile, relativeImagesPath, f32, CompileError, EDITOR_NAME_FOLD, headerBoxNumber } from '../../src/compile.ts';
import { skeletonDataFromText } from '../../src/deformmeasure.ts';
import {
  diffSkeletons,
  diffSkeletonValues,
  movedValueMeasures,
  movedMeasures,
  movedAgnosticMeasures,
  movedReportedMeasures,
  valueFigures,
  valueTolerance,
  VALUE_EMITTED_GRID,
} from '../../src/diff.ts';
import {
  TOPLEVEL_CONSTRAINT_ARRAYS,
  PHYSICS_FIELDS_WHOSE_DEFAULT_MOVED,
  SPINE_GENERATIONS,
  spineGeneration,
} from '../../src/generation.ts';
import {
  type IngestFinding,
  ingest,
  type IngestOptions,
  IngestError,
  INGEST_VOCABULARY,
  INGEST_GUTTERS,
  IngestSpecRefused,
  UNSPELT_SLOT_TRACKS,
  type IngestResult,
} from '../../src/ingest.ts';
import {
  PARSER_DEFAULTS,
  parserReading,
  EDITOR_KEY_ORDER,
  forEachKindedObject,
  type KeyOrderTable,
  type ParserDefaultTable,
} from '../../src/keyorder.ts';
import { modelDocument, MODEL_DOCUMENT_FILE } from '../../src/model.ts';
import { RIG_KEYS } from '../../src/rig.ts';
import { CHANNELS_BY_KIND } from '../../src/timelines.ts';
import type { CompileResult } from '../../src/types.ts';
import { skeletonValues, type ValidateProfile } from '../../src/validate.ts';
import { spineSetupBounds, loadOracleData } from '../../tools/pose_oracle.ts';

/** What one round trip produced, and everything a case reads off it. */
interface IngestTrip {
  a: CompileResult;
  b: CompileResult;
  findings: IngestFinding[];
  rig: Record<string, unknown>;
  motion: Record<string, unknown>;
  /** The directories the FIRST build drew its part PNGs from. */
  artDirs: string[];
  /** Where the FIRST build's `skeleton.json` and `skeleton.atlas` were written, so a case can re-gate or re-build A. */
  aDir: string;
  /** How many edits the planted defect made, or 0 when there was none. */
  mutations: number;
}

/**
 * The atlas as a multiset of its blank-line-separated blocks.
 *
 * One block is a page and the regions on it, which for a one-part-per-page build
 * — every rig in this run — is one region with its page. Sorting is the whole
 * point: it is what makes the comparison blind to the order the pages were
 * collected in, and that order is the one thing a decompiled spec cannot know.
 */
function atlasRegionBlocks(text: string): string[] {
  return text
    .split('\n\n')
    .map((block) => block.trim())
    .filter((block) => block.length > 0)
    .sort();
}

/** Every rig this run can round-trip: the gallery, the three probes, the coverage probe. */
function ingestCandidates(): IngestCandidate[] {
  const out: IngestCandidate[] = [];
  // Shared with `runGallerySuite` and `CUR13`: one criterion for *which examples
  // does this repository have*, because issue #520 is what a second one cost.
  const galleryRoot = resolve(ROOT, 'gallery');
  for (const name of galleryExampleNames(galleryRoot)) {
    out.push({ name, rigPath: join(galleryRoot, name, 'rig.json'), motionPath: join(galleryRoot, name, 'motion.json') });
  }
  for (const [name, fixture] of [
    ['overlay_probe', OVERLAY],
    ['articulated_probe', ARTICULATED],
    ['contained_probe', CONTAINED],
  ] as const) {
    out.push({ name, rigPath: fixture.rigPath, motionPath: fixture.motionPath, manifestPath: fixture.manifestPath, home: fixture.dir });
  }
  out.push(writeIngestProbe());
  return out;
}

/**
 * `build` it, `ingest` that, `build` the result — optionally with a defect
 * planted in the decompiler's output on the way through.
 *
 * ⚠️ `A` and `B` are siblings of the same depth on purpose. `skeleton.images` and
 * every atlas page name are written `relative(outDir, …)`, so two output
 * directories at different depths produce two different — and both correct —
 * strings for the same art. That is a property of the harness, not of the round
 * trip, and putting them side by side is how it is kept out of the measurement.
 *
 * `art: 'loose'` returns null when the first build drew its parts from more than
 * one directory: `skeleton.images` is then absent by construction (there is no
 * single path that is true of all of them), and a rebuild that resolves them out
 * of one directory would write the field the original had no way to. Derived
 * from the build rather than listed, and `IG00` names what it left out.
 */
function ingestRoundTrip(
  candidate: IngestCandidate,
  art: 'loose' | 'none',
  mutate?: (rig: Record<string, unknown>, motion: Record<string, unknown>) => number,
): IngestTrip | null {
  const prefix = `rigc-ingest-${candidate.name}-`;
  const root = buildRootFor(candidate.home, prefix);
  const aDir = join(root, 'A');
  const bDir = join(root, 'B');
  const specDir = join(root, 'S');
  for (const dir of [aDir, bDir, specDir]) mkdirSync(dir, { recursive: true });
  const a = compile({
    rigPath: candidate.rigPath,
    motionPath: candidate.motionPath,
    outDir: aDir,
    manifestPath: candidate.manifestPath,
    imagesDir: candidate.imagesDir,
  });
  const artDirs = [...new Set(a.images.map((img) => dirname(img.absPath)))].sort();
  if (art === 'loose' && artDirs.length !== 1) return null;
  writeFileSync(join(aDir, 'skeleton.atlas'), a.atlasText);

  const rigName = (JSON.parse(readFileSync(candidate.rigPath, 'utf8')) as { name: string }).name;
  const result = ingest(JSON.parse(a.skeletonText), {
    name: rigName,
    art,
    source: 'skeleton.json',
    version: packageVersion(),
  });
  const rig = result.rig as unknown as Record<string, unknown>;
  const motion = result.motion as unknown as Record<string, unknown>;
  const mutations = mutate === undefined ? 0 : mutate(rig, motion);
  writeFileSync(join(specDir, 'rig.json'), `${JSON.stringify(rig, null, 2)}\n`);
  writeFileSync(join(specDir, 'motion.json'), `${JSON.stringify(motion, null, 2)}\n`);

  const b = compile({
    rigPath: join(specDir, 'rig.json'),
    motionPath: join(specDir, 'motion.json'),
    outDir: bDir,
    imagesDir: art === 'loose' ? artDirs[0] : undefined,
    atlasInPath: art === 'none' ? join(aDir, 'skeleton.atlas') : undefined,
  });
  return { a, b, findings: result.findings, rig, motion, artDirs, aDir, mutations };
}

/** Every construct one emitted skeleton carries, in `INGEST_VOCABULARY`'s own vocabulary. */
function ingestCensus(skeleton: Record<string, unknown>, into: Map<string, Set<string>>): void {
  const add = (family: string, value: string): void => {
    const seen = into.get(family) ?? new Set<string>();
    seen.add(value);
    into.set(family, seen);
  };
  const objectsOf = (node: unknown): Array<[string, Record<string, unknown>]> =>
    Object.entries(isIngestObject(node) ? node : {}).filter(
      (entry): entry is [string, Record<string, unknown>] => isIngestObject(entry[1]),
    );
  for (const skin of Array.isArray(skeleton.skins) ? skeleton.skins : []) {
    for (const [, perSlot] of objectsOf(isIngestObject(skin) ? skin.attachments : {})) {
      for (const [, att] of objectsOf(perSlot)) add('attachments', att.type === undefined ? 'region' : String(att.type));
    }
  }
  for (const constraint of Array.isArray(skeleton.constraints) ? skeleton.constraints : []) {
    if (isIngestObject(constraint)) add('constraints', String(constraint.type));
  }
  for (const [, animation] of objectsOf(skeleton.animations)) {
    for (const group of Object.keys(animation)) add('animationGroups', group);
    for (const [, timelines] of objectsOf(animation.bones)) for (const p of Object.keys(timelines)) add('boneTracks', p);
    for (const [, timelines] of objectsOf(animation.slots)) for (const p of Object.keys(timelines)) add('slotTracks', p);
    for (const family of ['path', 'physics', 'slider']) {
      for (const [, timelines] of objectsOf(animation[family])) for (const p of Object.keys(timelines)) add(family, p);
    }
  }
}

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

function runIngestSuite(): number {
  console.log('\n── ingest: build(ingest(build(spec))) is the file it was read from ──');
  let bad = 0;
  const say = (name: string, ok: boolean, detail: string, why: string): void => {
    bad += reportCase(name, ok, detail, why);
  };

  const candidates = ingestCandidates();
  const trips = new Map<string, IngestTrip>();
  const census = new Map<string, Set<string>>();

  // --- the two halves, one line per rig per half ----------------------------
  const looseSkipped: string[] = [];
  for (const candidate of candidates) {
    const trip = ingestRoundTrip(candidate, 'none');
    if (trip === null) throw new Error(`internal: the atlas-in round trip is never skipped (${candidate.name})`);
    trips.set(candidate.name, trip);
    ingestCensus(JSON.parse(trip.a.skeletonText) as Record<string, unknown>, census);
    const paths = differingJsonPaths(JSON.parse(trip.a.skeletonText), JSON.parse(trip.b.skeletonText));
    const identical = trip.a.skeletonText === trip.b.skeletonText;
    const atlasIdentical = trip.a.atlasText === trip.b.atlasText;
    const blockers = trip.findings.filter((f) => f.kind === 'blocker');
    say(
      `IG00_THE_REBUILT_SKELETON_IS_THE_FILE_IT_WAS_READ_FROM[${candidate.name}]`,
      identical && atlasIdentical && blockers.length === 0,
      identical && atlasIdentical
        ? `skeleton.json ${trip.a.skeletonText.length} B identical, skeleton.atlas identical, 0 differing field ` +
            `paths; ${trip.findings.length} finding(s), ${blockers.length} blocker(s)`
        : `${paths.length} differing field path(s)${atlasIdentical ? '' : ', and the atlas differs'}` +
            (blockers.length > 0 ? `, ${blockers.length} blocker(s): ${blockers.map((f) => f.code).join(', ')}` : '') +
            (paths.length > 0 ? `\n          ${paths.join('\n          ')}` : ''),
      'the contract, and the only reference in this repository that rigc did not write: the second build is held ' +
        'to the FILE the decompiler read, not to an assertion about it. `--art none` + `--atlas-in` here, so the ' +
        'rebuild resolves every attachment against the very pack the first build emitted',
    );
  }
  const looseTrips = new Map<string, IngestTrip>();
  for (const candidate of candidates) {
    const trip = ingestRoundTrip(candidate, 'loose');
    if (trip === null) {
      looseSkipped.push(candidate.name);
      continue;
    }
    looseTrips.set(candidate.name, trip);
    const identical = trip.a.skeletonText === trip.b.skeletonText;
    const blocks = { a: atlasRegionBlocks(trip.a.atlasText), b: atlasRegionBlocks(trip.b.atlasText) };
    const sameRegions = JSON.stringify(blocks.a) === JSON.stringify(blocks.b);
    const paths = differingJsonPaths(JSON.parse(trip.a.skeletonText), JSON.parse(trip.b.skeletonText));
    say(
      `IG01_A_LOOSE_REBUILD_REPRODUCES_THE_SKELETON_AND_THE_ATLASES_REGIONS[${candidate.name}]`,
      identical && sameRegions,
      identical && sameRegions
        ? `skeleton.json identical; ${blocks.a.length} atlas region block(s) equal as a multiset` +
            `${trip.a.atlasText === trip.b.atlasText ? ' (and in the same order)' : ' (in a different order — see IG02)'}`
        : `skeleton ${identical ? 'identical' : `differs at ${paths.join('; ')}`}; atlas regions ` +
            `${sameRegions ? 'equal' : `NOT equal (${blocks.a.length} vs ${blocks.b.length} block(s))`}`,
      'the other code path, and the one `--atlas-in` cannot reach: here the atlas is rebuilt from PNGs found by ' +
        'the name `ingest` derived for each attachment, so a wrong `path`/`image` inversion points at a region ' +
        'that is not there instead of being handed the right one',
    );
  }

  // --- IG02: page order, which is the one thing the skeleton does not hold ---
  const measured = [...looseTrips.entries()];
  const permuted = measured.filter(([, trip]) => trip.a.atlasText !== trip.b.atlasText);
  // ⚠️ The count of rebuilds that came back UNEQUAL, rather than the boolean it
  // used to be: `every` hands back a term with no value behind it, and the
  // sentence below then stated "every one equal as a multiset" on the one run
  // where they were not (issue #498). Planted by giving `ingest` a second
  // placeholder the first one's image, the old line read `10 loose rebuild(s):
  // every one equal as a multiset of region blocks, 5 of them in a DIFFERENT
  // page order (…)` while three of the ten differed by a whole block.
  const differing = measured.filter(
    ([, trip]) => JSON.stringify(atlasRegionBlocks(trip.a.atlasText)) !== JSON.stringify(atlasRegionBlocks(trip.b.atlasText)),
  );
  say(
    'IG02_THE_ATLASES_PAGE_ORDER_IS_THE_ONE_THING_A_DECOMPILED_SPEC_CANNOT_KNOW',
    measured.length > 0 && differing.length === 0 && permuted.length > 0,
    `${measured.length} loose rebuild(s), ${measured.length - differing.length} of them equal as a multiset of ` +
      `region blocks and the floor is all ${measured.length}` +
      (differing.length === 0 ? '' : ` — NOT equal on ${differing.map(([name]) => name).join(', ')}`) +
      `; ${permuted.length} of them in a DIFFERENT page order (${permuted.map(([name]) => name).join(', ')})`,
    'this is why the contract says "as a multiset" for the atlas and "byte for byte" for the skeleton, and the ' +
      'asymmetry is measured rather than assumed: `build` collects images in the order the rig spec\'s skins table ' +
      'names slots, a decompiled spec names them in the order the EMITTED skeleton does, and that order is in no ' +
      'field of the file. The permuted count is the positive control — if every rebuild happened to come back in ' +
      'the same order, "equal as a multiset" would be an untested weakening',
  );

  // --- IG03: is every branch `ingest` has exercised by a rig somebody builds --
  const uncovered: string[] = [];
  for (const [family, vocabulary] of Object.entries(INGEST_VOCABULARY)) {
    const seen = census.get(family) ?? new Set<string>();
    for (const word of vocabulary) if (!seen.has(word)) uncovered.push(`${family}.${word}`);
  }
  const covered = [...census.values()].reduce((total, set) => total + set.size, 0);
  say(
    'IG03_EVERY_CONSTRUCT_INGEST_HAS_A_BRANCH_FOR_IS_EXERCISED_BY_A_RIG_IN_THIS_RUN',
    candidates.length > 0 && covered > 0 && uncovered.length === 0,
    `${candidates.length} rig(s) round-tripped, ${covered} construct(s) of ${Object.values(INGEST_VOCABULARY).flat().length} ` +
      `in the module's own vocabulary exercised` +
      (uncovered.length === 0 ? '' : `; NOT reached: ${uncovered.join(', ')}`) +
      (looseSkipped.length === 0
        ? ''
        : `. The loose half left out ${looseSkipped.join(', ')}: their parts come from more than one directory, ` +
          'so the original wrote no `skeleton.images` and a single-directory rebuild would write one'),
    'a decompiler branch no rig reaches is a branch nobody has seen work, which is this file\'s own definition of ' +
      'not a gate. The vocabulary comes from `src/ingest.ts` and the census from the emitted skeletons, so neither ' +
      'side is a list kept by hand — and the coverage probe exists because the measurement said the tree\'s own ' +
      'rigs reach neither a bounding box, a clipping polygon, a transform constraint, a second skin, a drawOrder ' +
      'or events timeline, a shear on any axis, nor a physics, slider or path-mix timeline',
  );

  // --- IG04 / IG05: the mutants — a decompiler that drops something ----------
  const probe = candidates.find((c) => c.name === 'ingest_probe')!;
  const droppedField = ingestRoundTrip(probe, 'none', (rig) => {
    let dropped = 0;
    for (const bone of (rig.bones as Array<Record<string, unknown>>) ?? []) {
      if (bone.length === undefined) continue;
      delete bone.length;
      dropped++;
    }
    return dropped;
  })!;
  const fieldPaths = differingJsonPaths(JSON.parse(droppedField.a.skeletonText), JSON.parse(droppedField.b.skeletonText));
  say(
    'IG04_A_DECOMPILER_THAT_DROPS_A_BONE_FIELD_IS_CAUGHT_AND_THE_FIELD_IS_NAMED',
    droppedField.mutations > 0 &&
      droppedField.a.skeletonText !== droppedField.b.skeletonText &&
      fieldPaths.some((path) => path.includes('length')),
    `${droppedField.mutations} bone "length" field(s) removed from the decompiled rig spec; the rebuild differs at ` +
      `${fieldPaths.length} path(s): ${fieldPaths.join('; ')}`,
    'red-first, and the mutation count is half the case: a plant with nothing to delete passes while checking ' +
      'nothing. ⚠️ The brief for this suite proposed dropping `inherit`, and that mutant is VACUOUS on this tree — ' +
      'no rig in it declares one, so the plant would have removed 0 fields and the round trip would have come ' +
      'back identical, green. `length` is a field the probe actually carries',
  );
  const droppedFamily = ingestRoundTrip(probe, 'none', (_rig, motion) => {
    let dropped = 0;
    for (const animation of Object.values((motion.animations as Record<string, Record<string, unknown>>) ?? {})) {
      if (animation.transform === undefined) continue;
      delete animation.transform;
      dropped++;
    }
    return dropped;
  })!;
  const familyA = JSON.parse(droppedFamily.a.skeletonText) as Record<string, unknown>;
  const familyB = JSON.parse(droppedFamily.b.skeletonText) as Record<string, unknown>;
  const lostGroups = Object.entries((familyA.animations ?? {}) as Record<string, Record<string, unknown>>).filter(
    ([name, animation]) =>
      animation.transform !== undefined &&
      ((familyB.animations as Record<string, Record<string, unknown>>)[name]?.transform === undefined),
  );
  say(
    'IG05_A_DECOMPILER_THAT_DROPS_A_TIMELINE_FAMILY_IS_CAUGHT',
    droppedFamily.mutations > 0 && lostGroups.length === droppedFamily.mutations,
    `${droppedFamily.mutations} transform timeline group(s) removed from the decompiled motion spec; the rebuilt ` +
      `skeleton is missing ${lostGroups.length} of them (${lostGroups.map(([name]) => name).join(', ')})`,
    'the other shape a decompiler fails in, and the one a field-by-field walk finds hardest to shout about: not a ' +
      'wrong value but a whole group that is simply not there. It is caught here for the same reason the parser ' +
      'cannot catch it — an animation with one fewer timeline loads perfectly',
  );

  // --- IG06: the stage, which is the one value that is not in a skeleton -----
  //
  // Four states, and #714 moved one of them: a header with NONE of the four
  // fields — the shape issue #714 counts on 48 of 48 production exports — is
  // carried as the absence it is (`"width": null, "height": null`) with no
  // finding, where it used to be a blocker that only a caller's number could
  // clear. Half a stage (an origin with no extent) is still the blocker, because
  // the rig spec cannot hold it; a supplied one is still the judgement.
  const bareSource = JSON.parse(trips.get('ingest_probe')!.a.skeletonText) as Record<string, unknown>;
  const bareHeader = bareSource.skeleton as Record<string, unknown>;
  const boxStated = ['x', 'y', 'width', 'height'].filter((field) => typeof bareHeader[field] === 'number');
  for (const field of ['x', 'y', 'width', 'height']) delete bareHeader[field];
  const stripped = JSON.parse(trips.get('ingest_probe')!.a.skeletonText) as Record<string, unknown>;
  const header = stripped.skeleton as Record<string, unknown>;
  delete header.width;
  delete header.height;
  const carried = ingest(bareSource, { name: 'p', art: 'none', source: 's.json', version: '0' });
  const withoutStage = ingest(stripped, { name: 'p', art: 'none', source: 's.json', version: '0' });
  const supplied = { x: 1, y: 2, width: 64, height: 48 };
  const withStage = ingest(bareSource, { name: 'p', art: 'none', source: 's.json', version: '0', stage: supplied });
  const blockerless = trips.get('ingest_probe')!.findings.filter((f) => f.code === 'NO_STAGE');
  const carriedFindings = carried.findings.filter((f) => f.code === 'NO_STAGE');
  const carriedHeader = (carried.rig.skeleton ?? {}) as Record<string, unknown>;
  const refused = withoutStage.findings.filter((f) => f.code === 'NO_STAGE' && f.kind === 'blocker');
  const judged = withStage.findings.filter((f) => f.code === 'NO_STAGE' && f.kind === 'judgement');
  const wrote = withStage.rig.skeleton as Record<string, unknown> | undefined;
  const wroteWithout = (withoutStage.rig.skeleton as Record<string, unknown> | undefined)?.width;
  // 🔸 `probeDetail` rather than `RD02`'s line (issue #498). Two of the seven
  // terms went unread, and the sharper of them reaches the reader as the flat
  // prose *"and no width written"* — which is the claim, not a reading of it.
  // Planted by stripping only `height` from the header, so the blocker still
  // fires and `width` survives into the rig, it printed `no --stage: 1 NO_STAGE
  // blocker and no width written` on the run where one was.
  const stageProbes = [
    ...(boxStated.length === 4
      ? []
      : [`the probe's own build states ${boxStated.length} of the four stage fields, so no state below is a reading of anything`]),
    ...(carriedFindings.length === 0
      ? []
      : [`a header with no stage field at all raised ${carriedFindings.length} NO_STAGE finding(s) — ` +
          `${carriedFindings.map((f) => `${f.kind}: ${f.detail.slice(0, 80)}`).join('; ')} — and is owed none`]),
    ...(carriedHeader.width === null && carriedHeader.height === null
      ? []
      : [`a header with no stage field at all was written as width ${JSON.stringify(carriedHeader.width)}, height ` +
          `${JSON.stringify(carriedHeader.height)} rather than the stated absence, null and null`]),
    ...('x' in carriedHeader || 'y' in carriedHeader
      ? [`the carried absence also wrote an origin: ${JSON.stringify(carriedHeader)}`]
      : []),
    ...(refused.length === 1 ? [] : [`an origin with no extent raised ${refused.length} NO_STAGE blocker(s), and this skeleton wants exactly 1`]),
    ...(refused.every((f) => f.detail.includes('"x"') && f.detail.includes('"y"'))
      ? []
      : [`the half-stage blocker does not name the fields the header states: ${refused.map((f) => f.detail.slice(0, 100)).join('; ')}`]),
    ...(wroteWithout === undefined
      ? []
      : [`an origin with no extent still wrote a stage into the rig: width ${JSON.stringify(wroteWithout)} — a refusal writes nothing plausible`]),
    ...(judged.length === 1 ? [] : [`--stage raised ${judged.length} NO_STAGE judgement(s), and this skeleton wants exactly 1`]),
    ...(withStage.findings.every((f) => f.kind !== 'blocker')
      ? []
      : [`--stage still left ${withStage.findings.filter((f) => f.kind === 'blocker').length} blocker(s): ` +
          `${withStage.findings.filter((f) => f.kind === 'blocker').map((f) => f.code).join(', ')}`]),
    ...(wrote?.width === supplied.width
      ? []
      : [`--stage width ${supplied.width} reached the header as ${JSON.stringify(wrote?.width)}`]),
    ...(wrote?.x === supplied.x ? [] : [`--stage x ${supplied.x} reached the header as ${JSON.stringify(wrote?.x)}`]),
    ...(blockerless.length === 0
      ? []
      : [`a skeleton that HAS a stage raised ${blockerless.length} NO_STAGE finding(s), and it is owed none`]),
  ];
  const stageHeld = stageProbes.length === 0;
  say(
    'IG06_A_SKELETON_WITH_NO_STAGE_IS_CARRIED_HALF_A_STAGE_IS_A_BLOCKER_AND_A_SUPPLIED_ONE_IS_A_JUDGEMENT',
    stageHeld,
    probeDetail(
      stageHeld,
      stageProbes,
      `no stage field at all: ${carriedFindings.length} NO_STAGE finding(s), rig skeleton ` +
        `${JSON.stringify(carriedHeader)}. An origin with no extent: ${refused.length} NO_STAGE blocker and no ` +
        `width written. --stage ${JSON.stringify(supplied)}: ${judged.length} NO_STAGE judgement, header ` +
        `${JSON.stringify(wrote)}. A skeleton that HAS a stage: ${blockerless.length} NO_STAGE finding(s)`,
      (count) => `${count} of the four states the stage is read in did not hold:`,
    ),
    'the one value a decompiler cannot read out of a skeleton. Until #714 its absence was a blocker, so the only ' +
      'road through a stageless file was a caller\'s number — the invention this module exists to refuse, moved ' +
      'one flag earlier. The absence is a claim the rig spec can state (#578), so it is carried and nothing is ' +
      'recorded: nothing was lost and nobody decided. Four-sided because two of the states are traps: an origin ' +
      'with no extent looks like "no stage" and is not something the spec can hold, and a supplied box recorded ' +
      'as anything but a JUDGEMENT is the whole difference between a transcription and an invention',
  );

  // --- IG07: the other judgement ------------------------------------------
  const probeTrip = trips.get('ingest_probe')!;
  const durations = probeTrip.findings.filter((f) => f.code === 'DURATION');
  const probeAnimations = Object.keys(
    ((JSON.parse(probeTrip.a.skeletonText) as Record<string, unknown>).animations ?? {}) as Record<string, unknown>,
  );
  const declared = Object.entries((probeTrip.motion.animations ?? {}) as Record<string, { duration: number }>);
  const largestKeyTime = (animation: unknown): number => {
    let max = 0;
    const walk = (node: unknown): void => {
      if (Array.isArray(node)) {
        for (const item of node) walk(item);
        return;
      }
      if (!isIngestObject(node)) return;
      if (typeof node.time === 'number' && node.time > max) max = node.time;
      for (const value of Object.values(node)) walk(value);
    };
    walk(animation);
    return max;
  };
  const sourceAnimations = ((JSON.parse(probeTrip.a.skeletonText) as Record<string, unknown>).animations ?? {}) as Record<
    string,
    unknown
  >;
  const wrongDuration = declared.filter(([name, animation]) => animation.duration !== largestKeyTime(sourceAnimations[name]));
  // 🔸 `probeDetail` rather than `RD02`'s line (issue #498): the clean sentence
  // asserts its terms outright, so each has to be read. ⚠️ This control carried a
  // second half until issue #804 — *a path's lengths are re-measured*, held
  // two-sided on `PATH_LENGTHS` — and that finding is gone with the loss it
  // named: a stated `lengths` is carried now. `IG96` holds the new reading.
  const ingestJudgements = [
    ...(durations.length === probeAnimations.length
      ? []
      : [`${durations.length} DURATION judgement(s) over ${probeAnimations.length} animation(s) — one each is what a transcription owes`]),
    ...(durations.every((f) => f.kind === 'judgement')
      ? []
      : [`${durations.filter((f) => f.kind !== 'judgement').length} DURATION finding(s) are not judgements: ` +
          `${[...new Set(durations.map((f) => f.kind))].join(', ')}`]),
    ...(wrongDuration.length === 0
      ? []
      : [`${wrongDuration.length} declared duration(s) are not the largest key time: ` +
          `${wrongDuration.map(([name, animation]) => `${name} states ${animation.duration}, largest key ${largestKeyTime(sourceAnimations[name])}`).join('; ')}`]),
  ];
  const ingestJudged = ingestJudgements.length === 0;
  say(
    'IG07_THE_DURATION_IS_THE_LARGEST_KEY_TIME_AND_SAYS_SO',
    ingestJudged,
    probeDetail(
      ingestJudged,
      ingestJudgements,
      `${durations.length} DURATION judgement(s) over ${probeAnimations.length} animation(s), all equal to the ` +
        'largest key time',
      (count) => `${count} of the duration's readings did not hold:`,
    ),
    'skeleton JSON has no duration field at all, so the largest key time is the only derivable answer AND it is ' +
      'wrong for an animation that holds past its last key — which is exactly the shape of thing that has to be ' +
      'reported rather than chosen',
  );

  // --- IG08: constructs the spec cannot hold, refused BY NAME ----------------
  const planted = JSON.parse(probeTrip.a.skeletonText) as Record<string, unknown>;
  const skins = planted.skins as Array<Record<string, unknown>>;
  const blockAttachments = (skins[0].attachments as Record<string, Record<string, unknown>>).block;
  blockAttachments.tip = { type: 'point', x: 1, y: 2 };
  // A sequence with no `count`. Since issue #729 a well-formed block is carried,
  // so the plant is the one shape the rig spec still cannot say: the parser
  // reads the omitted count as 0 and the attachment loads holding no region.
  (blockAttachments.block as Record<string, unknown>).sequence = { start: 1 };
  // ⚠️ An attachment `name` was planted here as `ATTACHMENT_NAME` until issue
  // #796: the rig spec had no field for one, so it was dropped. It has one now
  // and `ingest` carries it verbatim, so there is no loss left to plant and the
  // code is gone — `IG86` is the carry measured instead.
  // The two header fields the editor writes and the rig spec has no room for.
  const plantedHeader = planted.skeleton as Record<string, unknown>;
  plantedHeader.hash = 'Kx9plantedhash';
  plantedHeader.audio = 'audio/';
  (planted.bones as Array<Record<string, unknown>>)[0].transform = 'onlyTranslation';
  (planted.slots as Array<Record<string, unknown>>)[0].attachment2 = 'block';
  const plantedConstraints = planted.constraints as Array<Record<string, unknown>>;
  plantedConstraints[0].uniform = true;
  plantedConstraints.push({ name: 'gravity_well', type: 'gravity' });
  const plantedAnimation = (planted.animations as Record<string, Record<string, unknown>>).everything;
  plantedAnimation.audio = {};
  // A slot timeline outside the format. It was `rgb` until issue #730 made the
  // motion spec carry all six the format has, so the only name that can still
  // reach `SLOT_TIMELINE` is one the runtime's reader throws on — `sequence` is
  // the likeliest, being an ATTACHMENT timeline written one level too high.
  ((plantedAnimation.slots ??= {}) as Record<string, Record<string, unknown>>).block = { sequence: [{ time: 0, color: 'ffffff' }] };
  (plantedAnimation.bones as Record<string, Record<string, unknown>>).block.translatez = [{ time: 0, value: 1 }];
  const plantedResult = ingest(planted, { name: 'p', art: 'none', source: 's.json', version: '0' });
  // Code AND kind, because the kind is what the exit code turns on: a construct
  // the rebuild will be missing has to be a `blocker`, and one the skeleton
  // states that rigc re-derives has to be `lossy`. Reporting the second as the
  // first would make every editor export exit non-zero for nothing.
  // ⚠️ `ATTACHMENT_LINKEDMESH` stood at the head of this list until issue #691,
  // planted as `{ type: 'linkedmesh', parent: 'block', skin: 'default' }` — the
  // 4.2 spelling, which 4.3 does not read at all. It is gone rather than
  // repaired because the construct is no longer a blocker: `IG38`–`IG40` measure
  // it being CARRIED, which is the stronger claim, and `IG39` is what keeps the
  // family's remaining member refused by name.
  const expected: Array<[string, IngestFinding['kind']]> = [
    ['ATTACHMENT_POINT', 'blocker'],
    ['ATTACHMENT_SEQUENCE', 'blocker'],
    ['BONE_FIELD', 'blocker'],
    ['SLOT_FIELD', 'blocker'],
    ['CONSTRAINT_FIELD', 'blocker'],
    ['CONSTRAINT_TYPE', 'blocker'],
    ['ANIMATION_GROUP', 'blocker'],
    ['SLOT_TIMELINE', 'blocker'],
    ['BONE_TIMELINE', 'blocker'],
    ['HEADER_BOOKKEEPING', 'lossy'],
  ];
  const missed = expected.filter(([code, kind]) => !plantedResult.findings.some((f) => f.code === code && f.kind === kind));
  const cleanCodes = new Set(probeTrip.findings.map((f) => f.code));
  const spurious = expected.filter(([code]) => cleanCodes.has(code));
  // ⚠️ `RD02`'s line rather than `probeDetail` (issue #498). One term of three
  // went unread — that every finding carries a sentence and a place — and the
  // other two already have a clause each. Planted with every ingest finding's
  // `where` emptied, the old detail printed `12 construct(s) planted in a real
  // skeleton, 12 reported under the code and kind they are owed; the unplanted
  // skeleton raises 0 of them`: complete, true, and silent about the third of
  // the control's own title that fell — `CUR01`'s shape (#633). The reading is
  // spelled INLINE so the sweep can see the repair.
  const mute = plantedResult.findings.filter((f) => !(f.detail.length > 30 && f.where.length > 0));
  say(
    'IG08_A_CONSTRUCT_THE_SPEC_CANNOT_HOLD_IS_A_FINDING_WITH_A_CODE_A_KIND_AND_A_SENTENCE',
    missed.length === 0 && spurious.length === 0 && mute.length === 0,
    `${expected.length} construct(s) planted in a real skeleton, ${expected.length - missed.length} reported under ` +
      'the code and kind they are owed' +
      (missed.length === 0 ? '' : ` — MISSED ${missed.map(([code, kind]) => `${code}/${kind}`).join(', ')}`) +
      `; the unplanted skeleton raises ${spurious.length} of them; ${
        mute.length === 0
          ? `all ${plantedResult.findings.length} carry a sentence and a place`
          : `${mute.length} of ${plantedResult.findings.length} carry no sentence or no place: ` +
            `${mute.map((f) => `${f.code} where=${JSON.stringify(f.where)} detail=${f.detail.length} char(s)`).join(', ')}`
      }`,
    'the product of a decompiler is its refusals: a construct approximated is a rig that gates green and is not ' +
      'the one that was read. Each is planted into an emitted skeleton rather than a hand-written stub, so the ' +
      'finding has to survive a file that is correct in every other respect — and the clean run is the other ' +
      'side, because a decompiler that reported all twelve on everything would pass the first clause alone',
  );

  // --- IG09: the note, which is the only thing no gate can catch -------------
  const noteRig = String((probeTrip.rig as { note?: unknown }).note ?? '');
  const noteMotion = String((probeTrip.motion as { note?: unknown }).note ?? '');
  const clock = /\d{4}-\d{2}-\d{2}|\d{1,2}:\d{2}:\d{2}|GMT|UTC/;
  const twice = [0, 1].map(() =>
    JSON.stringify(ingest(JSON.parse(probeTrip.a.skeletonText), { name: 'p', art: 'none', source: 's.json', version: '9.9.9' })),
  );
  say(
    'IG09_THE_PROVENANCE_NOTE_SAYS_DECOMPILED_NAMES_ITS_SOURCE_AND_CARRIES_NO_CLOCK',
    [noteRig, noteMotion].every(
      (note) => note.includes('DECOMPILED') && note.includes('skeleton.json') && note.includes(packageVersion()) && !clock.test(note),
    ) && twice[0] === twice[1],
    `rig note ${noteRig.length} B, motion note ${noteMotion.length} B, both naming the source and ${packageVersion()}, ` +
      `neither matching ${String(clock)}; two ingests of one skeleton are ${twice[0] === twice[1] ? 'byte-identical' : 'DIFFERENT'}`,
    'a decompiled spec is indistinguishable from an authored one by inspection and every gate in this tree calls ' +
      'it green, because it IS green — so the note is the one statement nothing can check for you, which is why ' +
      '`ingest` writes it rather than leaving it to the caller. The clock clause is not tidiness: `A18` compares ' +
      'two independent compiles byte for byte, and a dated note would break the first rebuild from the spec',
  );

  // --- IG10: the six physics timelines, both ways (issue #593) ---------------
  //
  // `IG00` already holds `ingest_probe` to byte identity and the probe now keys
  // all eight physics timelines, so a decompiler that dropped one would be red
  // there. This names the half that identity cannot: WHICH timelines came back,
  // and with which numbers. The distinction is the one `IG03` is built on — a
  // rebuild is identical either when the inversion worked or when both sides
  // are missing the same thing, and only reading the motion spec tells them
  // apart.
  const probeEmitted = JSON.parse(probeTrip.a.skeletonText) as Record<string, unknown>;
  const probeWobble = (((probeEmitted.animations as Record<string, Record<string, unknown>>).everything?.physics ??
    {}) as Record<string, Record<string, Array<Record<string, unknown>>>>).wobble ?? {};
  const probePhysicsTracks = (
    ((probeTrip.motion.animations ?? {}) as Record<string, { tracks?: Array<Record<string, unknown>> }>).everything?.tracks ?? []
  ).filter((track) => track.physics === 'wobble');
  const decompiledValues = new Map(probePhysicsTracks.map((track) => [String(track.property), track.keys]));
  const physicsRoundTripWrong = Object.entries(probeWobble).flatMap(([property, keys]) => {
    const decompiled = decompiledValues.get(property) as Array<{ v?: unknown }> | undefined;
    if (decompiled === undefined) return [`${property}: no track in the decompiled motion spec`];
    if (decompiled.length !== keys.length) return [`${property}: ${decompiled.length} key(s) against ${keys.length}`];
    // A value the emitter left out is the parser's default for the key's kind
    // (issue #716), which is what `ingest` fills it with; `reset` has no row
    // and no value, and is `null`.
    const row = PARSER_DEFAULTS[`physics ${property} key`];
    const valueOf = (key: Record<string, unknown>): unknown =>
      key.value !== undefined ? key.value : row === undefined ? undefined : parserReading(row, { object: key, previous: () => null }, 'value');
    const mismatch = keys.filter((key, i) => JSON.stringify(decompiled[i].v) !== JSON.stringify(valueOf(key) === undefined ? null : [valueOf(key)]));
    return mismatch.length === 0 ? [] : [`${property}: ${mismatch.length} key(s) differ`];
  });
  const physicsBlockers = probeTrip.findings.filter((f) => f.kind === 'blocker');
  say(
    'IG10_EVERY_PHYSICS_TIMELINE_THE_PROBE_KEYS_COMES_BACK_AS_A_TRACK_WITH_ITS_OWN_VALUES',
    Object.keys(probeWobble).length === INGEST_VOCABULARY.physics.length &&
      physicsRoundTripWrong.length === 0 &&
      physicsBlockers.length === 0 &&
      probeTrip.a.skeletonText === probeTrip.b.skeletonText,
    `${Object.keys(probeWobble).length} emitted physics timeline(s) (${Object.keys(probeWobble).join(', ')}) against ` +
      `${INGEST_VOCABULARY.physics.length} in the module's vocabulary; ${probePhysicsTracks.length} decompiled track(s)` +
      (physicsRoundTripWrong.length === 0 ? ', every key equal' : `; WRONG: ${physicsRoundTripWrong.join('; ')}`) +
      `; ${physicsBlockers.length} blocker(s); the rebuild is ` +
      `${probeTrip.a.skeletonText === probeTrip.b.skeletonText ? 'byte-identical' : 'DIFFERENT'}`,
    'the inversion of a value track is positional — the spec\'s `v` is an array in field order — so a table that ' +
      'gained the six names and not their shapes would decompile `wind` into a track with an empty `v` and rebuild ' +
      'a file that differs only where the numbers were. Read off the EMITTED skeleton rather than off a list here, ' +
      'so a timeline the probe stops keying takes the vocabulary count with it instead of passing',
  );

  // --- IG11: the corpus export that made the card (issue #593) ---------------
  //
  // Not a gate — `examples/` is fetched, so this is a HOLE and never a pass
  // when it is absent. It is here because it is the only measurement in this
  // file made against a skeleton nobody in this repository wrote: six physics
  // timeline names across six animations, five of which the motion spec could
  // not state at all — 69 refusals in one file — which is a shape no probe
  // would have been built to carry.
  if (!existsSync(PHYSICS_CORPUS_EXPORT)) {
    console.log(`  SKIP  IG11 did not run: ${PHYSICS_CORPUS_EXPORT} is not on disk.`);
    console.log('          run `bun run fetch-examples` and re-run this suite.');
    console.log('          ⚠️ This is a HOLE in this run, not a pass — no editor export was ingested here.');
  } else {
    const corpus = ingest(JSON.parse(readFileSync(PHYSICS_CORPUS_EXPORT, 'utf8')) as Record<string, unknown>, {
      name: 'corpus',
      art: 'none',
      source: PHYSICS_CORPUS_EXPORT,
      version: packageVersion(),
    });
    const corpusBlockers = corpus.findings.filter((f) => f.kind === 'blocker');
    const corpusPhysics = corpus.findings.filter((f) => f.code === 'PHYSICS_TIMELINE');
    const keyed = new Set<string>();
    for (const animation of Object.values(
      ((JSON.parse(readFileSync(PHYSICS_CORPUS_EXPORT, 'utf8')) as Record<string, unknown>).animations ?? {}) as Record<
        string,
        Record<string, unknown>
      >,
    )) {
      for (const timelines of Object.values((animation.physics ?? {}) as Record<string, Record<string, unknown>>)) {
        for (const name of Object.keys(timelines)) keyed.add(name);
      }
    }
    say(
      'IG11_THE_EDITOR_EXPORT_THAT_KEYS_SIX_PHYSICS_TIMELINES_INGESTS_WITH_NO_BLOCKER',
      corpusBlockers.length === 0 && corpusPhysics.length === 0 && keyed.size >= 6,
      `${keyed.size} distinct physics timeline name(s) keyed in the source (${[...keyed].sort().join(', ')}); ` +
        `${corpus.findings.length} finding(s), ${corpusBlockers.length} blocker(s), ` +
        `${corpusPhysics.length} PHYSICS_TIMELINE` +
        (corpusBlockers.length === 0 ? '' : `: ${corpusBlockers.map((f) => `${f.code} at ${f.where}`).join('; ')}`),
      'the card was opened by this file refusing to transcribe, and a repair that did not move this number would ' +
        'be a table that grew and a decompiler that did not. The keyed-name count is the other side: a corpus ' +
        'that stopped keying physics at all would satisfy "no blocker" while measuring nothing',
    );
  }

  // --- IG12: the blocker that is left, and that it is still reachable --------
  const plantedTimeline = JSON.parse(probeTrip.a.skeletonText) as Record<string, unknown>;
  const plantedPhysics = ((plantedTimeline.animations as Record<string, Record<string, unknown>>).everything.physics ??
    {}) as Record<string, Record<string, unknown>>;
  plantedPhysics.wobble.stiffness = [{ time: 0, value: 1 }];
  const plantedResult2 = ingest(plantedTimeline, { name: 'p', art: 'none', source: 's.json', version: '0' });
  const stillBlocked = plantedResult2.findings.filter((f) => f.code === 'PHYSICS_TIMELINE' && f.kind === 'blocker');
  say(
    'IG12_A_PHYSICS_TIMELINE_NAME_THE_PARSER_ITSELF_DROPS_IS_STILL_A_BLOCKER_BY_NAME',
    stillBlocked.length === 1 &&
      stillBlocked[0].where.includes('stiffness') &&
      probeTrip.findings.every((f) => f.code !== 'PHYSICS_TIMELINE'),
    `a "stiffness" timeline planted under physics "wobble": ${stillBlocked.length} PHYSICS_TIMELINE blocker` +
      (stillBlocked.length === 1 ? ` at ${stillBlocked[0].where}` : '') +
      `; the unplanted probe raises ${probeTrip.findings.filter((f) => f.code === 'PHYSICS_TIMELINE').length}`,
    'with the table complete against `SkeletonJson`\'s switch, this code path is reachable only for a name the ' +
      'PARSER falls through too (`:1094`) — so the question the repair had to answer is whether it had become an ' +
      'unreachable branch, which this file calls not a gate. It has not: `ingest`\'s contract is byte identity, ' +
      'and a name nothing reads is still a name the rebuild does not write. Two-sided, because a decompiler that ' +
      'reported the blocker on every physics timeline would pass the first clause alone',
  );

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

  // --- IG16–IG21: the corpus half — twelve skeletons nobody here wrote -------
  //
  // ⭐ The strongest reference this file has, and the one every case above is
  // structurally unable to reach. `IG00` holds every rig THIS REPOSITORY builds
  // to byte identity, which is a real contract and a narrow one: each of those
  // skeletons came out of `src/emit.ts`, so what it proves is that the
  // decompiler inverts the emitter — including any habit the two share. The
  // twelve exports under `examples/` were written by the Spine editor. Nobody
  // here chose their field order, their float spellings, which constructs they
  // use, or how densely they are keyed.
  //
  // 🚨 So the contract here is `diff` at 1.000 and NOT byte identity, and that
  // is a property of the input rather than a weakening chosen for comfort. An
  // editor export's header carries `hash` and `audio`, which the rig spec has no
  // field for and which `ingest` reports as HEADER_BOOKKEEPING; its `spine`
  // string is the editor's own build, which a rebuild restates as the version
  // rigc links (HEADER_REDERIVED). A byte comparison would differ on those three
  // fields for all twelve files and would be measuring the header, not the round
  // trip. `diff` is what compares the rest, measure by measure and by name.
  //
  // ⚠️ Every ratio-bearing measure gates, INCLUDING the `(reported)` ones that
  // gate nowhere else in this tree. That is not an oversight of `docs/GATE.md`'s
  // *What never gates*: that rule is about grading a TRANSCRIPTION, where a
  // measure no reading of the frames could decide must not decide a rung. Here
  // the reference is the very file the specs were read from, so `mesh_edges`
  // moving is not a candidate's entitlement — it is an edge list the decompiler
  // lost, and this is the one suite in a position to say so.
  //
  // ⚠️ Fetched, not tracked. An absent `examples/` is a HOLE and never a pass,
  // the way `IG11` and the `diff`, `bonedist`, `check` and mesh suites report
  // one. ⚠️ Measured, because the card assumed otherwise: a run with no corpus
  // exits **0**, not 2 — `tallyFaults`' per-suite floor fires on a suite that
  // says it RAN and then prints nothing, and a suite that says it did not run
  // and prints a SKIP saying so is an accounted-for state. A fresh clone with no
  // corpus is a green run by design (CLAUDE.md *The selftest and its fixtures*),
  // and nothing here changes that.
  const corpus = corpusExports();
  /** Every export's source and rebuild, kept for IG73–IG75's text-level reading at the end of this suite. */
  const corpusRebuilds: Array<{ label: string; sourceText: string; skeletonText: string; packText: string; findings: string[] }> = [];
  /** Each rebuilt export's editor residual — the largest distance between the box the editor wrote and `getBounds` over the export (issue #907, `withRuntimeBox`). */
  const editorResiduals: Array<{ label: string; residual: number; box: number[]; sourceText: string; rebuildText: string }> = [];
  if (corpus.length === 0) {
    console.log(`  SKIP  IG16–IG21 did not run: no editor export under ${INGEST_CORPUS_ROOT}.`);
    console.log('          run `bun run fetch-examples` and re-run this suite.');
    console.log(
      '          ⚠️ This is a HOLE in this run, not a pass — not one skeleton written outside this repository ' +
        'was ingested, rebuilt or diffed here.',
    );
  } else {
    /** Every export a case line was actually printed for. `IG17` is what reads it. */
    const readExports: string[] = [];
    /** Measure id → how many exports compared something (`total > 0`) under it. `IG18`. */
    const exercised = new Map<string, number>();
    /** Every ratio-bearing measure id the report defines, in the order it defines them. */
    const gatingIds: string[] = [];
    /** The same for the `(reported)` ones, kept apart so IG18 states both without a literal. */
    const reportedIds: string[] = [];
    /** How much each export actually gave the ratio-bearing measures to compare. IG18's spread. */
    const density: Array<{ label: string; over: number; of: number }> = [];
    /** Value measure id → how many exports compared something under it, and over how many values. `IG19`. */
    const valueCoverage = new Map<string, { exports: number; values: number }>();
    /** Every value measure id, in the order `diffSkeletonValues` defines them. */
    const valueIds: string[] = [];
    /**
     * One rebuilt export kept whole, for the three mutants below to plant into.
     * The FIRST one whose rebuild carries a bone with a non-zero `rotation` and
     * a bone with none — both of which IG20 and IG21 need — so that which export
     * they run on is decided by what the corpus contains rather than by a name
     * written here (`fixtures/public.ts`'s rule, on somebody else's art).
     */
    let plant: { label: string; skeletonText: string; atlasText: string; sourceText: string; packText: string } | null = null;
    for (const entry of corpus) {
      const sourceText = readFileSync(entry.path, 'utf8');
      const source = JSON.parse(sourceText) as Record<string, unknown>;
      const decompiled = ingest(source, {
        name: entry.name,
        art: 'none',
        source: basename(entry.path),
        version: packageVersion(),
      });
      const blockers = decompiled.findings.filter((f) => f.kind === 'blocker');
      const root = mkdtempSync(join(harnessTemp(), `rigc-corpus-${entry.name}-`));
      const specDir = join(root, 'S');
      mkdirSync(specDir, { recursive: true });
      const rigPath = join(specDir, 'rig.json');
      const motionPath = join(specDir, 'motion.json');
      writeFileSync(rigPath, `${JSON.stringify(decompiled.rig, null, 2)}\n`);
      writeFileSync(motionPath, `${JSON.stringify(decompiled.motion, null, 2)}\n`);

      // Which pack is "the example's own" is decided by RESOLVING against each
      // one in turn, never by matching its filename against the skeleton's —
      // `docs/INGEST.md` §0.2 is a whole section on why that heuristic is wrong,
      // and `spineboy/export` is the directory that proves it: two atlases, and
      // `spineboy-run.atlas` packs only what one animation needs. A refusal is
      // kept per candidate so a run where NO pack resolves prints what each one
      // said instead of the last one.
      let built: CompileResult | null = null;
      let pack = '';
      /** The pack that resolved, by path: the value walk parses the SOURCE against it. */
      let packPath = '';
      const refusals: string[] = [];
      for (const [index, candidate] of entry.packs.entries()) {
        const outDir = join(root, `B${index}`);
        mkdirSync(outDir, { recursive: true });
        try {
          built = compile({ rigPath, motionPath, outDir, atlasInPath: candidate });
          pack = basename(candidate);
          packPath = candidate;
          // The gate the by-hand loop ran as `rigc build`: compiled twice, so
          // A18's determinism claim is made over floats nobody in this
          // repository chose, and judged under `spine` — the profile for foreign
          // data, since the other rulebook is this project's own renderer policy
          // (`docs/INGEST.md` §3.3).
          const verdict = validate({
            skeletonText: built.skeletonText,
            atlasText: built.atlasText,
            atlasDir: outDir,
            declaredDurations: built.declaredDurations,
            rig: built.rig,
            modelText: modelDocument(built.model, built.skeletonText, built.atlasText),
            reEmit: gateTextsOf(compile({ rigPath, motionPath, outDir: join(root, `R${index}`), atlasInPath: candidate })),
            profile: 'spine',
          });
          if (verdict.failures.length > 0) {
            // The FIRST failure and a count, never all of them: a pack that
            // covers none of the skeleton fails one assertion per attachment,
            // and fifty of those on one line is how a real message gets lost.
            refusals.push(
              `${basename(candidate)}: compiled, then failed ${verdict.failures.length} assertion(s), the first ` +
                `${verdict.failures[0].assertion}: ${verdict.failures[0].detail.slice(0, 160)}`,
            );
            built = null;
            pack = '';
            packPath = '';
            continue;
          }
          break;
        } catch (err) {
          refusals.push(`${basename(candidate)}: ${(err as Error).message.split('\n')[0].slice(0, 160)}`);
        }
      }
      /** The packs that did not cover it, by name. The reasons are the FAIL branch's business. */
      const declined = refusals.map((line) => line.slice(0, line.indexOf(':')));

      // Issue #907: the reference is the export with its header box replaced by
      // `getBounds` of the export on the header's grid (`withRuntimeBox`) — a rebuild's box
      // is computed, and the editor's is its own arithmetic.
      const boxed = built === null ? null : withRuntimeBox(entry.label, sourceText, readFileSync(packPath, 'utf8'));
      const referenceText = boxed === null ? sourceText : boxed.text;
      if (boxed !== null && built !== null) editorResiduals.push({ label: entry.label, residual: boxed.residual, box: boxed.box, sourceText, rebuildText: built.skeletonText });
      const report = built === null ? null : diffSkeletons(JSON.parse(built.skeletonText), JSON.parse(referenceText));
      // The value level (issue #615). `diff` above compares structure over raw
      // JSON; this compares the numbers inside it, with the format's defaults
      // taken from the parser rather than from a table here — `skeletonValues`
      // reads both sides through spine-core and `diffSkeletonValues` compares
      // what it returns, under a tolerance derived from rigc's own 1e-6 grid and
      // the runtime's float32 storage.
      //
      // 🚨 It GATES here, and nowhere else. `docs/GATE.md`'s *What never gates*
      // keeps it out of a ladder verdict, because no reading of a rung's frames
      // could decide a bone `length` or a constraint `mix` at rest. The corpus
      // is the case that rule does not cover, for the reason IG16 already gives
      // about `mesh_edges`: the reference IS the file the specs were read from,
      // so a value that moved is a decompiler loss and there is nothing for a
      // candidate to be entitled to.
      const valueMeasures =
        built === null
          ? []
          : diffSkeletonValues(
              skeletonValues(built.skeletonText, built.atlasText),
              skeletonValues(referenceText, readFileSync(packPath, 'utf8')),
            );
      const movedValues = movedValueMeasures(valueMeasures);
      const valuesCompared = valueMeasures.reduce((n, m) => n + m.total, 0);
      for (const m of valueMeasures) {
        if (!valueIds.includes(m.id)) valueIds.push(m.id);
        const held = valueCoverage.get(m.id) ?? { exports: 0, values: 0 };
        if (m.total > 0) held.exports++;
        held.values += m.total;
        valueCoverage.set(m.id, held);
      }
      if (built !== null) {
        corpusRebuilds.push({
          label: entry.label,
          sourceText: referenceText,
          skeletonText: built.skeletonText,
          packText: readFileSync(packPath, 'utf8'),
          findings: decompiled.findings.map((f) => f.code),
        });
      }
      if (built !== null && plant === null && plantable(built.skeletonText)) {
        plant = {
          label: entry.label,
          skeletonText: built.skeletonText,
          atlasText: built.atlasText,
          sourceText: referenceText,
          packText: readFileSync(packPath, 'utf8'),
        };
      }
      const gating = report === null ? [] : report.sections.flatMap((s) => [...s.measures, ...(s.nameAgnostic?.measures ?? [])]);
      const moved = report === null ? [] : [...movedMeasures(report), ...movedAgnosticMeasures(report)];
      const movedReported = report === null ? [] : movedReportedMeasures(report);
      const reported = report === null ? [] : [...report.sections.flatMap((s) => s.reported?.measures ?? []), ...report.header.measures];
      const substantive = gating.filter((m) => m.total > 0);
      for (const [into, measures] of [[gatingIds, gating], [reportedIds, reported]] as const) {
        for (const m of measures) {
          if (!into.includes(m.id)) into.push(m.id);
          if (m.total > 0) exercised.set(m.id, (exercised.get(m.id) ?? 0) + 1);
        }
      }
      if (report !== null) density.push({ label: entry.label, over: substantive.length, of: gating.length });
      const figures = report === null ? '' : report.sections.map((s) => `${s.name} ${s.ratio.toFixed(3)}`).join(' · ');
      say(
        `IG16_AN_EDITOR_EXPORT_REBUILDS_FROM_ITS_DECOMPILED_SPECS_AT_1_000_ON_EVERY_MEASURE[${entry.label}]`,
        blockers.length === 0 && built !== null && moved.length === 0 && movedReported.length === 0 && movedValues.length === 0,
        built === null
          ? `${decompiled.findings.length} finding(s), ${blockers.length} blocker(s)` +
              (blockers.length === 0 ? '' : `: ${blockers.map((f) => `${f.code} at ${f.where}`).join('; ')}`) +
              `; NO REBUILD — ${entry.packs.length} pack(s) beside the export, each refused: ${refusals.join(' | ')}`
          : `${decompiled.findings.length} finding(s), ${blockers.length} blocker(s)` +
              (blockers.length === 0 ? '' : `: ${blockers.map((f) => `${f.code} at ${f.where}`).join('; ')}`) +
              `; rebuilt green through ${pack} (${entry.packs.length} pack(s) beside the export` +
              (declined.length === 0 ? '' : `, ${declined.length} of which does not cover it: ${declined.join(', ')}`) +
              '); ' +
              `${gating.length - moved.length}/${gating.length} ratio-bearing measure(s) at 1.000, ` +
              `${substantive.length} of them over something; ${reported.length - movedReported.length}/${reported.length} ` +
              `reported measure(s) at 1.000; ${figures}` +
              `\n          values: ${valueMeasures.length - movedValues.length}/${valueMeasures.length} measure(s) at ` +
              `1.000 over ${valuesCompared} compared value(s); ${valueFigures(valueMeasures)}` +
              (moved.length === 0 ? '' : `\n          MOVED: ${moved.join(', ')}`) +
              (movedReported.length === 0 ? '' : `\n          MOVED (reported): ${movedReported.join(', ')}`) +
              (movedValues.length === 0
                ? ''
                : `\n          MOVED (values): ${valueMeasures
                    .filter((m) => m.ratio < 1)
                    .map((m) => `${m.id} ${m.matched}/${m.total} — ${m.note ?? 'no note'}`)
                    .join('\n          ')}`),
        'the measurement issue #594 was opened to write down, which until now lived in a pull request body and so, ' +
          'by this repository\'s own rule about a decision nobody wrote into the tree, had not happened. One line ' +
          'per export, naming the pack it resolved through and any blocker by code, so that a file the decompiler ' +
          'cannot yet carry reads as known-by-name rather than as noise. The count of measures that compared ' +
          'SOMETHING is printed beside the total because `diff` scores an empty comparison 1.000 by definition: on ' +
          'a rig with no mesh and no constraint a third of this line is vacuous, and IG18 is what holds the corpus ' +
          'as a whole to putting something in front of every measure. ⭐ The `values:` line is the half none of ' +
          'that reaches (issue #615): 1.000 on all 49 structural measures is silent about the numbers inside the ' +
          'structure, so a decompiler that halved every rotation or mirrored every vertex read green here until ' +
          'this line existed',
      );
      readExports.push(entry.label);
    }

    // --- IG97-IG98: the header box is computed, not carried (issue #907) -------
    //
    // Since #907 a rebuild's header is the setup-pose bounding box rigc computes
    // (`headerBounds` in `src/compile.ts`), and IG16 reads every export against
    // a copy whose box is `getBounds` of the export on the header's grid
    // (`withRuntimeBox`). IG97 holds that copy's box to the rebuild's header at
    // tolerance 0, export by export, and plants the smallest edit — one float32
    // step on the rebuild's `width` — that it must see. IG98 is why the copy
    // exists at all: against the editor's own numbers the rebuild's box reads
    // below 4/4, and if it ever read 4/4 on every export the substitution would
    // be hiding nothing and could go.
    {
      const headerBoxOf = (text: string): number[] => {
        const h = (JSON.parse(text) as { skeleton: Record<string, unknown> }).skeleton;
        return [h.x, h.y, h.width, h.height].map((v) => (typeof v === 'number' ? v : Number.NaN));
      };
      const nudged = (text: string): string => {
        const j = JSON.parse(text) as { skeleton: { width: number } };
        const step = new Float32Array([j.skeleton.width]);
        new Uint32Array(step.buffer)[0] += 1;
        j.skeleton.width = f32(step[0]);
        return JSON.stringify(j);
      };
      const off = editorResiduals.flatMap((r) => {
        const got = headerBoxOf(r.rebuildText);
        const at = got.findIndex((v, i) => v !== r.box[i]);
        return at < 0 ? [] : [`${r.label}: the rebuild's header ${['x', 'y', 'width', 'height'][at]} is ${got[at]}, getBounds of its source on the header's grid is ${r.box[at]}`];
      });
      const plantSeen = editorResiduals.length > 0 && editorResiduals.every((r) => headerBoxOf(nudged(r.rebuildText)).some((v, i) => v !== r.box[i]));
      const worst = editorResiduals.reduce((m, r) => (r.residual > m.residual ? r : m), { label: '(none)', residual: 0 });
      const ig97Probes = [
        ...(editorResiduals.length > 0 ? [] : ['no export rebuilt, so no header was compared']),
        ...off,
        ...(plantSeen ? [] : ['a rebuild whose width was moved by one float32 step still read as the source\'s box']),
      ];
      const ig97Held = ig97Probes.length === 0;
      say(
        'IG97_EVERY_REBUILDS_HEADER_BOX_IS_GETBOUNDS_OF_ITS_SOURCE_EXPORT_ON_THE_HEADERS_GRID',
        ig97Held,
        probeDetail(
          ig97Held,
          ig97Probes,
          `${editorResiduals.length} rebuild(s), each header's four numbers equal to spine-core's getBounds over the export it was read from, on the header's grid (headerBoxNumber); ` +
            `the planted rebuild (width one float32 step up) was told apart on all ${editorResiduals.length}; the editor's own box sat at most ${worst.residual.toPrecision(3)} from getBounds (${worst.label})`,
          (count) => `${count} header(s) not the source's box:`,
        ),
        'issue #907: the header is the setup-pose bounding box, computed by rigc and held to getBounds — so what a ' +
          'rebuild owes its source is the box OF the source, and that needs every drawn vertex to be the source\'s to ' +
          'the bit. The editor\'s numbers are not that box: they are its own arithmetic over the same skeleton',
      );
      const editorScores = editorResiduals.map((r) => {
        const report = diffSkeletons(JSON.parse(r.rebuildText), JSON.parse(r.sourceText));
        const m = report.header.measures.find((x) => x.id === 'skeleton.bounds_box');
        return { label: r.label, matched: m?.matched ?? -1, total: m?.total ?? -1 };
      });
      const below = editorScores.filter((e) => e.matched < e.total);
      const ig98Held = editorScores.length > 0 && below.length > 0 && editorScores.every((e) => e.total === 4);
      say(
        'IG98_AGAINST_THE_EDITORS_OWN_NUMBERS_A_REBUILDS_BOX_READS_BELOW_4_OF_4',
        ig98Held,
        `${below.length} of ${editorScores.length} rebuild(s) read \`bounds_box\` below 4/4 against the export as the editor wrote it: ` +
          editorScores.map((e) => `${e.label} ${e.matched}/${e.total}`).join(', '),
        'the reason IG16 reads a copy of each export with getBounds in its header rather than the export itself: the ' +
          'editor\'s box differs from getBounds by its arithmetic. Two-sided, because a substitution that hides nothing ' +
          'is a reading nobody needs — if every export ever read 4/4 here, the copy could go',
      );
    }

    // --- IG17: the positive control the card asked for ------------------------
    //
    // Derived from the directory at BOTH ends: `corpusExports` walks it, and this
    // walks it again and compares against the labels the loop actually printed a
    // line for. Two-sided, because the two failures are different — an export the
    // loop dropped (a `continue` on a shape nobody anticipated) and an export
    // measured twice (a directory walked once per pack, say) are the same count
    // apart in opposite directions, and only the multiset catches both.
    const onDisk: string[] = [];
    for (const example of readdirSync(INGEST_CORPUS_ROOT).sort()) {
      const dir = join(INGEST_CORPUS_ROOT, example, 'export');
      if (!existsSync(dir)) continue;
      for (const file of readdirSync(dir).sort()) if (file.endsWith('.json')) onDisk.push(`${example}/${file}`);
    }
    const missed = onDisk.filter((label) => !readExports.includes(label));
    const twice = readExports.filter((label, at) => readExports.indexOf(label) !== at);
    say(
      'IG17_EVERY_SKELETON_IN_THE_CORPUS_DIRECTORY_WAS_READ_AND_EACH_OF_THEM_EXACTLY_ONCE',
      onDisk.length > 0 && missed.length === 0 && twice.length === 0,
      `${onDisk.length} \`export/*.json\` file(s) under ${INGEST_CORPUS_ROOT}, ${readExports.length} case line(s) ` +
        `printed above` +
        (missed.length === 0 ? '' : `; NOT READ: ${missed.join(', ')}`) +
        (twice.length === 0 ? '' : `; READ TWICE: ${twice.join(', ')}`),
      'the control this half would be worthless without: every clause above is about the exports that WERE read, ' +
        'so a loop that quietly stopped at the first directory would print nothing but passes. The expected set is ' +
        'the directory rather than a number kept here, which is what makes `fetch-examples` adding a thirteenth ' +
        'export a thirteenth case line and not an edit to this file',
    );

    // --- IG18: what stops "1.000 on everything" from being vacuous ------------
    const defined = [...gatingIds, ...reportedIds];
    const never = defined.filter((id) => (exercised.get(id) ?? 0) === 0);
    const thin = defined.filter((id) => (exercised.get(id) ?? 0) < corpus.length);
    const ranked = [...density].sort((a, b) => a.over - b.over);
    const leanest = ranked[0];
    const densest = ranked[ranked.length - 1];
    say(
      'IG18_EVERY_MEASURE_THE_REPORT_DEFINES_IS_COMPARED_OVER_SOMETHING_BY_AT_LEAST_ONE_EXPORT',
      defined.length > 0 && density.length > 0 && never.length === 0,
      `${defined.length - never.length}/${defined.length} measure(s) the report defines ` +
        `(${gatingIds.length} ratio-bearing + ${reportedIds.length} reported) compared something on at least one ` +
        `export; ${thin.length} of them are vacuous on at least one` +
        (leanest === undefined || densest === undefined
          ? ''
          : `. The spread over this corpus: ${leanest.label} compared ${leanest.over} of ${leanest.of} ` +
            `ratio-bearing measure(s), ${densest.label} ${densest.over} of ${densest.of}`) +
        (never.length === 0 ? '' : `; VACUOUS ON EVERY EXPORT: ${never.join(', ')}`),
      '`diff` scores a comparison of nothing against nothing as 1.000 — `ratioOf` returns 1 when the total is 0 — ' +
        'so IG16\'s green is worth exactly what the corpus put in front of each measure, and on the leanest export ' +
        'a large minority of that line is vacuous by construction (no mesh, no constraint, no event). The spread is ' +
        'printed rather than described so that nobody has to keep it in step: this goes red the day the corpus ' +
        'stops carrying a construct, which is a different day from any measure breaking',
    );

    // --- IG19–IG21: the value level, and the three things it needs to be a gate
    //
    // ⭐ The card these three answer (issue #615) is what IG16's green did NOT
    // say. `diff` compares structure, so a decompiler that halved every
    // rotation, dropped every bone's `length` or mirrored every vertex read
    // **1.000 on all 49 measures** — and on an editor export nothing else was
    // watching, because `IG00`'s byte identity only holds for rigs rigc emitted.
    //
    // Three cases, because a value comparison can be wrong in three ways and
    // each of them looks like green:
    //
    //   IG19  it compared nothing            coverage, and a second parse of one file
    //   IG20  it cannot see a moved value    a planted loss, with the structure held at 1.000
    //   IG21  its tolerance admits anything  the two sides of the line, one grid step apart
    //
    // 🔒 IG21 is the one that keeps the other two honest. A tolerance is a claim
    // about what a gate will refuse, and a bound nobody has seen refuse
    // anything is a bound that could be a mile wide.
    const identity =
      plant === null
        ? []
        : diffSkeletonValues(skeletonValues(plant.sourceText, plant.packText), skeletonValues(plant.sourceText, plant.packText));
    const identityMoved = movedValueMeasures(identity);
    const identityOver = identity.reduce((n, m) => n + m.total, 0);
    const coveredNever = valueIds.filter((id) => (valueCoverage.get(id)?.exports ?? 0) === 0);
    const coveredThin = valueIds.filter((id) => (valueCoverage.get(id)?.exports ?? 0) < corpus.length);
    say(
      'IG19_EVERY_VALUE_MEASURE_COMPARED_SOMETHING_AND_A_SECOND_PARSE_OF_ONE_FILE_MOVES_NOTHING',
      valueIds.length > 0 && plant !== null && coveredNever.length === 0 && identityMoved.length === 0 && identityOver > 0,
      `${valueIds.length - coveredNever.length}/${valueIds.length} value measure(s) compared something on at least ` +
        `one export, ${coveredThin.length} of them vacuous on at least one; over the corpus ` +
        `${valueIds.map((id) => `${id.slice(id.indexOf('.') + 1)} ${valueCoverage.get(id)?.values ?? 0}`).join(' · ')}` +
        (plant === null
          ? '; NO EXPORT WAS PLANTABLE, so the identity control did not run'
          : `; and ${plant.label} parsed twice, independently, compares ${identityOver} value(s) at 1.000`) +
        (coveredNever.length === 0 ? '' : `; VACUOUS ON EVERY EXPORT: ${coveredNever.join(', ')}`) +
        (identityMoved.length === 0 ? '' : `; A SECOND PARSE MOVED: ${identityMoved.join(', ')}`),
      'IG18\'s argument, one level down, plus the control only this half needs. The coverage clause is the same ' +
        'one: a measure nothing put a value in front of is a 1.000 nobody earned. The identity clause is for the ' +
        'walk itself — two independent parses of ONE file must read the same values, which is what refuses a path ' +
        'built from anything the runtime numbers per process. `VertexAttachment.id` is exactly that, and it reaches ' +
        '`DeformTimeline.getPropertyIds()`, so a walk keyed on property ids leaves every deform timeline of the ' +
        'second parse unpaired — measured, before the key was changed to the resolved owner',
    );

    // IG20 — the plant the card asked for, made permanent. The mutation is
    // DERIVED from the rebuild (the first bone carrying a non-zero rotation),
    // never a name or a number written here: the corpus is somebody else's art
    // and a literal in it is what made this file unrunnable elsewhere once.
    const halved = plant === null ? null : halveFirstBoneRotation(plant.skeletonText);
    const halvedStructure = plant === null || halved === null ? null : diffSkeletons(JSON.parse(halved.text), JSON.parse(plant.sourceText));
    const halvedValues =
      plant === null || halved === null
        ? []
        : diffSkeletonValues(skeletonValues(halved.text, plant.atlasText), skeletonValues(plant.sourceText, plant.packText));
    const halvedStructureMoved =
      halvedStructure === null
        ? []
        : [...movedMeasures(halvedStructure), ...movedAgnosticMeasures(halvedStructure), ...movedReportedMeasures(halvedStructure)];
    const halvedValuesMoved = movedValueMeasures(halvedValues);
    const bonesNote = halvedValues.find((m) => m.id === 'values.bones')?.note ?? '(no note)';
    say(
      'IG20_A_DECOMPILER_THAT_HALVES_A_ROTATION_IS_CAUGHT_BY_NAME_WHILE_THE_STRUCTURE_STAYS_AT_1_000',
      halved !== null &&
        halvedStructureMoved.length === 0 &&
        halvedValuesMoved.join(',') === 'values.bones' &&
        bonesNote.includes(halved.bone),
      halved === null
        ? 'no export in this corpus rebuilt into a skeleton with a bone rotation to halve'
        : `${plant?.label}: bone "${halved.bone}" rotation ${halved.was} → ${halved.now}; structure moved ` +
          `[${halvedStructureMoved.join(', ')}], values moved [${halvedValuesMoved.join(', ')}]\n          ${bonesNote}`,
      'the whole of issue #615 in one case. The edit is invisible to every structural measure — same bones, same ' +
        'parents, same order, same timelines — so before this the twelve stayed green through it, and the report ' +
        'said 1.000 on all 49 measures over a rig posed differently from the one it was read from. ⚠️ The pair ' +
        'with `length` is worth knowing: DROPPING a length moves `bones.length_present`, because presence is ' +
        'structural — it is the MAGNITUDE that nothing was reading, which is why the plant moves a number rather ' +
        'than removing one',
    );

    // IG21 — the tolerance, from both sides, on a value the file does not state
    // at all. The edit is `k` steps of rigc's own 1e-6 grid, where `k` is the
    // smallest count the tolerance cannot admit at that magnitude: derived from
    // the two exported constants, so a wider tolerance moves the control with it
    // rather than leaving it asserting yesterday's bound.
    const admitted = Math.floor(valueTolerance(0) / VALUE_EMITTED_GRID);
    const refused = admitted + 1;
    const grid = plant === null ? null : boneWithNoRotation(plant.skeletonText);
    const measuredAt = (steps: number): { moved: string[]; note: string } => {
      if (plant === null || grid === null) return { moved: [], note: '(not run)' };
      const text = writeBoneRotation(plant.skeletonText, grid, steps * VALUE_EMITTED_GRID);
      const values = diffSkeletonValues(skeletonValues(text, plant.atlasText), skeletonValues(plant.sourceText, plant.packText));
      return { moved: movedValueMeasures(values), note: values.find((m) => m.id === 'values.bones')?.note ?? '(no note)' };
    };
    const under = measuredAt(admitted);
    const over = measuredAt(refused);
    say(
      'IG21_THE_TOLERANCE_ADMITS_THE_EMITTED_GRID_AND_REFUSES_THE_SMALLEST_STEP_ABOVE_IT',
      grid !== null && under.moved.length === 0 && over.moved.join(',') === 'values.bones' && over.note.includes(grid),
      grid === null
        ? 'no export in this corpus rebuilt into a skeleton with a bone that states no rotation'
        : `${plant?.label}: bone "${grid}" states no rotation, so the parser's own default is what it is compared ` +
          `against. ${admitted} grid step(s) of ${VALUE_EMITTED_GRID} moved [${under.moved.join(', ')}]; ` +
          `${refused} moved [${over.moved.join(', ')}]\n          ${over.note}`,
      'a tolerance is a claim about what a gate REFUSES, and one nobody has watched refuse anything could be a ' +
        'mile wide. Both terms of it are derived — rigc evaluates its closed-form models onto a 1e-6 grid ' +
        '(`onModelGrid`, the one absolute grid it still emits on since #716 made every other number its float\'s ' +
        'shortest name) and spine-core holds frames, curves and vertices in a Float32Array — so the step that must ' +
        'be admitted is the grid itself and the smallest one that must not be is the next. ⭐ It plants on a bone the file gives no rotation at all, which makes the case say a ' +
        'second thing: the value it is compared against is the parser\'s default, and no table here states it',
    );
  }

  // --- IG22–IG24: the two silences around the stage (issues #622, #626) ------
  //
  // Both live in `ingestHeader` and neither was WRONG — the rebuild carried the
  // right numbers both times. What was missing was the record, which is the only
  // thing an agent that cannot see the rig has:
  //
  //   IG22  an origin the source omitted     written as 0, with the note that says so
  //   IG23  a --stage beside a declared box  refused by name, both boxes in the message
  //   IG24  the stage-less case              still IG06's, read here rather than restated
  //
  // ⭐ Neither needs a planted defect: the unrepaired tree IS the red state for
  // both, and both were quoted failing before the repair. What IG23 does plant is
  // the OTHER side — the same flag on a header with no extent, which must still
  // reach `ingest` rather than be refused, because that is the one file the flag
  // is for (`FLAG_MEANINGS.stage`, issue #616).
  {
    // A round trip of the probe, built here so that the atlas the rebuild
    // resolves against sits where its page paths say it does — `ingestRoundTrip`
    // mutates the SPEC and this mutates the SOURCE, which is the one thing it
    // cannot be asked for.
    const probeCandidate = candidates.find((c) => c.name === 'ingest_probe')!;
    const originRoot = buildRootFor(probeCandidate.home, 'rigc-ingest-origin-');
    const originA = join(originRoot, 'A');
    const originB = join(originRoot, 'B');
    for (const dir of [originA, originB]) mkdirSync(dir, { recursive: true });
    const originBuild = compile({
      rigPath: probeCandidate.rigPath,
      motionPath: probeCandidate.motionPath,
      outDir: originA,
      manifestPath: probeCandidate.manifestPath,
      imagesDir: probeCandidate.imagesDir,
    });
    writeFileSync(join(originA, 'skeleton.atlas'), originBuild.atlasText);

    const omittedSource = JSON.parse(originBuild.skeletonText) as Record<string, unknown>;
    const omittedHeader = omittedSource.skeleton as Record<string, unknown>;
    const sourceBox = { x: omittedHeader.x, y: omittedHeader.y, width: omittedHeader.width, height: omittedHeader.height };
    // Half the case: a source that never stated an origin would make every
    // clause below vacuous, which is IG04's lesson about a plant with nothing
    // to delete.
    const statedOrigin = typeof omittedHeader.x === 'number' && typeof omittedHeader.y === 'number';
    delete omittedHeader.x;
    delete omittedHeader.y;
    const omitted = ingest(omittedSource, { name: 'p', art: 'none', source: 's.json', version: '0' });
    const originFindings = omitted.findings.filter((f) => f.code === 'HEADER_ORIGIN');
    const originSpec = omitted.rig.skeleton as Record<string, unknown> | undefined;
    writeFileSync(join(originRoot, 'rig.json'), `${JSON.stringify(omitted.rig, null, 2)}\n`);
    writeFileSync(join(originRoot, 'motion.json'), `${JSON.stringify(omitted.motion, null, 2)}\n`);
    const originRebuild = compile({
      rigPath: join(originRoot, 'rig.json'),
      motionPath: join(originRoot, 'motion.json'),
      outDir: originB,
      atlasInPath: join(originA, 'skeleton.atlas'),
    });
    const rebuiltHeader = ((JSON.parse(originRebuild.skeletonText) as Record<string, unknown>).skeleton ?? {}) as Record<
      string,
      unknown
    >;
    // The stage the rebuild states — the model's since issue #907, when the header became the setup-pose bounding box.
    const rebuiltBox = originRebuild.model.stage;
    const originProbes = [
      ...(statedOrigin ? [] : ['the probe\'s own build states no origin to omit, so this case cannot conclude anything']),
      ...(originFindings.length === 1 ? [] : [`${originFindings.length} HEADER_ORIGIN finding(s), not 1`]),
      ...(originFindings.every((f) => f.kind === 'lossy') ? [] : ['a HEADER_ORIGIN finding is not `lossy`']),
      ...(originFindings.every((f) => f.where.includes('x') && f.where.includes('y'))
        ? []
        : ['the finding does not name `skeleton.x`/`skeleton.y`']),
      ...(originSpec?.x === 0 && originSpec?.y === 0 ? [] : [`the rig spec states x=${originSpec?.x}, y=${originSpec?.y}, not 0,0`]),
      ...(JSON.stringify(rebuiltBox) === JSON.stringify({ ...sourceBox, x: 0, y: 0 })
        ? []
        : [`the rebuild's stage is ${JSON.stringify(rebuiltBox)}, not the source's box at an origin of 0,0`]),
      // The half the box comparison cannot see, and the one the finding is
      // about: the KEYS moved even though the numbers did not.
      ...('x' in rebuiltHeader && 'y' in rebuiltHeader && !('x' in omittedHeader) && !('y' in omittedHeader)
        ? []
        : ['the rebuild does not spell an origin the source omitted, so there is nothing for the finding to warn about']),
    ];
    say(
      'IG22_AN_OMITTED_ORIGIN_INSIDE_A_DECLARED_EXTENT_IS_WRITTEN_AS_ZERO_AND_SAID_OUT_LOUD',
      originProbes.length === 0,
      probeDetail(
        originProbes.length === 0,
        originProbes,
        `source header ${JSON.stringify(sourceBox)} with x/y deleted: ${originFindings.length} HEADER_ORIGIN ` +
          `finding, rig spec skeleton ${JSON.stringify(originSpec)}, rebuilt stage ${JSON.stringify(rebuiltBox)}` +
          `\n          ${originFindings[0]?.detail ?? '(no detail)'}`,
        (count) => `${count} thing(s) the omitted origin did not do:`,
      ),
      'issue #622. The rebuild was already right and that was the problem: `compile` writes `rig.skeleton?.x ?? 0` ' +
        'under the extent guard and `diff`\'s `bounds_box` reads the same omission the same way (issue #620), so the ' +
        'numbers agreed and no finding said where the 0 came from — the one header field whose journey left no ' +
        'trace. Writing it into the spec is a reading of the format rather than an invention, and the four ' +
        'measurements for that reading are in `stageFacts`; what the finding adds is the other half, which is ' +
        'measured right here: the rebuilt file SPELLS two fields the source omitted, so a foreign export with a ' +
        'stage at the origin is not byte-identical through the round trip and now says so',
    );

    // IG23 — two sources for one value. The refusal, and the boundary that keeps
    // it from swallowing the file the flag exists for.
    const declaredSource = JSON.parse(originBuild.skeletonText) as Record<string, unknown>;
    const declaredHeader = declaredSource.skeleton as Record<string, unknown>;
    const fileBox = { x: declaredHeader.x, y: declaredHeader.y, width: declaredHeader.width, height: declaredHeader.height };
    const flagBox = { x: 1, y: 2, width: 64, height: 48 };
    let refusal: unknown = null;
    try {
      ingest(declaredSource, { name: 'p', art: 'none', source: 's.json', version: '0', stage: flagBox });
    } catch (err) {
      refusal = err;
    }
    const refusalMessage = refusal instanceof Error ? refusal.message : '';
    // The whole box in one spelling, rather than four numbers that could each
    // have come from anywhere in the sentence: `0` is in every message.
    const spell = (box: Record<string, unknown>): string => [box.x, box.y, box.width, box.height].join(',');
    const namesBox = (box: Record<string, unknown>): boolean => refusalMessage.includes(spell(box));
    // The other side: a header with no extent is the file `--stage` is for, and
    // the refusal must not reach it. WHAT it records there is IG06's, not this
    // case's — see IG24.
    const statelessSource = JSON.parse(originBuild.skeletonText) as Record<string, unknown>;
    const statelessHeader = statelessSource.skeleton as Record<string, unknown>;
    delete statelessHeader.width;
    delete statelessHeader.height;
    let boundary: unknown = null;
    try {
      ingest(statelessSource, { name: 'p', art: 'none', source: 's.json', version: '0', stage: flagBox });
    } catch (err) {
      boundary = err;
    }
    const flagProbes = [
      ...(refusal instanceof IngestError ? [] : [`a --stage beside a declared box was not refused (${String(refusal)})`]),
      ...(namesBox(fileBox) ? [] : [`the refusal does not name the file's box as ${spell(fileBox)}`]),
      ...(namesBox(flagBox) ? [] : [`the refusal does not name the flag's box as ${spell(flagBox)}`]),
      ...(boundary === null ? [] : [`the same flag on a header with no extent was refused too: ${String(boundary)}`]),
    ];
    say(
      'IG23_A_SUPPLIED_STAGE_BESIDE_A_DECLARED_ONE_IS_REFUSED_BY_NAME_AND_NOWHERE_ELSE',
      flagProbes.length === 0,
      probeDetail(
        flagProbes.length === 0,
        flagProbes,
        `file box ${JSON.stringify(fileBox)} + --stage ${JSON.stringify(flagBox)}: refused, both boxes named; the ` +
          'same flag on a header with no extent is not refused\n          ' +
          refusalMessage,
        (count) => `${count} thing(s) the two boxes did not do:`,
      ),
      'issue #626. `ingestHeader` returned on a declared extent BEFORE it read `opts.stage`, so `--stage` on any of ' +
        'the twelve corpus exports wrote the file\'s box, said nothing and exited 0 — and a caller who meant to ' +
        'override a wrong box got the file\'s and believed they got theirs. Refused rather than recorded, for the ' +
        'reason ten lines above it in `cmdIngest` refuses `--images` with `--art none`: a flag that silently does ' +
        'nothing is worse than one that says why it cannot. The flag\'s own meaning is what makes this a ' +
        'contradiction rather than a preference — it is for a skeleton that declares none (#616) — so the second ' +
        'clause is the load-bearing one: the refusal must stop exactly at the extent',
    );

    // IG24 — the third state is IG06's, and this says so by reading it rather
    // than by taking the same measurement twice. The negative clause is the one
    // worth having: a second restatement anywhere in the selftest sources is
    // two gates that have to agree.
    const suiteSources = readTallyHarnessSources(ROOT);
    const IG06_NAME = 'IG06_A_SKELETON_WITH_NO_STAGE_IS_CARRIED_HALF_A_STAGE_IS_A_BLOCKER_AND_A_SUPPLIED_ONE_IS_A_JUDGEMENT';
    const readStageGate = (sources: TallyHarnessSources) => {
      const blocks = [...sources].flatMap(([path, text]) => {
        const start = /^[ \t]*\/\/ --- IG06:/m.exec(text)?.index ?? -1;
        const end = /^[ \t]*\/\/ --- IG07:/m.exec(text)?.index ?? -1;
        return start >= 0 && end > start ? [{ path, start, end, text }] : [];
      });
      const block = blocks.length === 1 ? blocks[0] : undefined;
      const NO_STAGE_READ = new RegExp(`code === ${"'NO_STAGE'"}`, 'g');
      const all = [...sources].flatMap(([path, text]) =>
        [...text.matchAll(NO_STAGE_READ)].map((match) => ({ path, at: match.index })),
      );
      return {
        block: block?.text.slice(block.start, block.end) ?? '',
        reads: all,
        outside: all.filter(({ path, at }) => block?.path !== path || at < block.start || at >= block.end),
      };
    };
    const { block: ig06Block, reads: stageReads, outside } = readStageGate(suiteSources);
    const moved = 'selftest/suites/ig-probe.ts';
    const igRunner = ['selftest.ts', ['// --- IG' + '06:', '  void finding;', '// --- IG' + '07:'].join('\n')] as const;
    const movedClean = readStageGate(new Map([igRunner, [moved, 'export {};']])).outside;
    const movedReads = readStageGate(new Map([
      igRunner,
      [moved, `const duplicate = finding.code === ${"'NO_STAGE'"};`],
    ])).outside;
    const movedHeld = movedClean.length === 0 && movedReads.length === 1 && movedReads[0].path === moved;
    const IG06_CLAUSES: ReadonlyArray<{ what: string; test: RegExp }> = [
      { what: 'the absence carried with no finding', test: /carriedFindings\.length === 0/ },
      { what: 'the blocker on half a stage', test: /kind === 'blocker'/ },
      { what: 'the judgement with one', test: /kind === 'judgement'/ },
      { what: 'a rig that HAS a stage recording neither', test: /blockerless/ },
    ];
    const ig06Probes = [
      ...(ig06Block === '' ? ['IG06\'s block could not be located, so this case cannot conclude anything'] : []),
      ...(ig06Block.includes(IG06_NAME) ? [] : ['IG06\'s block no longer holds the case name it prints']),
      ...(ig06Block === '' ? [] : IG06_CLAUSES.filter(({ test }) => !test.test(ig06Block)).map(({ what }) => `IG06 no longer reads ${what}`)),
      ...(outside.length === 0 ? [] : [`${outside.length} reading(s) of a NO_STAGE finding outside IG06: ${outside.map(({ path }) => path).join(', ')}`]),
      ...(movedHeld ? [] : ['a duplicate in a moved suite was not detected with the runner held fixed']),
    ];
    say(
      'IG24_THE_STAGE_LESS_CASE_IS_STILL_IG06S_AND_IS_STATED_ONCE',
      ig06Probes.length === 0,
      probeDetail(
        ig06Probes.length === 0,
        ig06Probes,
        `IG06's block (${ig06Block.length} characters) still reads all ${IG06_CLAUSES.length} of: ` +
          `${IG06_CLAUSES.map(({ what }) => what).join(', ')}; and all ${stageReads.length} reading(s) of a ` +
          'NO_STAGE finding in the selftest sources are inside it. The moved-source duplicate was named.',
        (count) => `${count} thing(s) about where the stage-less contract lives:`,
      ),
      'the third state of the stage was already gated and issues #622 and #626 must not have moved it. Read rather ' +
        'than repeated, for this file\'s own reason: a second copy of a three-sided measurement is two gates that ' +
        'have to agree, and the one that goes stale is the copy. The negative clause is what makes it a gate — ' +
        'IG23 deliberately measures only that the refusal does NOT reach a stage-less header, and says nothing ' +
        'about what is recorded there',
    );
  }

  // --- IG25/IG26: the finding codes, against the page that documents them ----
  //
  // The code is the one part of a finding line that is the same on every run —
  // `IngestFinding.code` says as much, *"so a table can count them and a doc can
  // name one"* — and no shipped document named twelve of them (issue #675), ten
  // of those blockers that decide the exit code. The repair is a table in
  // `docs/INGEST.md` §2.0; what makes it a table rather than a list somebody
  // typed is this pair:
  //
  //   IG25  the page and the module agree     read out of both, compared as sets
  //   IG26  it says so when they do not       a row removed, invented, flipped; the heading taken away
  //
  // ⚠️ **The card's own list was short and the shape of the miss is the lesson.**
  // Nineteen codes were extracted by a scan for quoted ones, and three `note(`
  // calls COMPOSE a code instead — so `PATH_TIMELINE`, `PHYSICS_TIMELINE`,
  // `SLIDER_TIMELINE`, `IK_KEY_FIELD` and `TRANSFORM_KEY_FIELD` were in neither
  // the source's list nor the page's, and one of the five is what `IG12` twelve
  // cases up is about. A control built on the same scan would have agreed with
  // itself, which is why `ingestFindingCodes` counts `note(` calls against the
  // sites it could read and `IG25` carries that as a floor.
  {
    const ingestSource = readFileSync(resolve(ROOT, 'src/ingest.ts'), 'utf8');
    const ingestPage = readFileSync(resolve(ROOT, INGEST_PAGE), 'utf8');
    const emitted = ingestFindingCodes(ingestSource);
    const stated = findingCodeRows(ingestPage);
    const disagreements = findingCodeFaults(emitted.codes, stated);
    const tableProbes = [
      ...disagreements,
      ...emitted.unresolved,
      ...floorProbes(
        [
          [emitted.sites, emitted.calls, `${emitted.sites} of ${emitted.calls} \`note(\` call(s) in src/ingest.ts were read`],
          [emitted.codes.size, 1, `${emitted.codes.size} code(s) came back from the module`],
          [stated === null ? 0 : stated.rows.size, 1, `${stated === null ? 0 : stated.rows.size} row(s) came back from the page`],
        ],
        'and a code the scan cannot see is absent from BOTH sides, which is the one failure comparing two sets ' +
          'is structurally unable to report',
      ),
    ];
    const tableHeld = tableProbes.length === 0;
    say(
      'IG25_EVERY_FINDING_CODE_THE_MODULE_EMITS_IS_A_ROW_ON_THE_PAGE_UNDER_THE_GUTTER_IT_PRINTS',
      tableHeld,
      probeDetail(
        tableHeld,
        tableProbes,
        `${emitted.codes.size} code(s) off ${emitted.sites} of ${emitted.calls} \`note(\` call(s), against ` +
          `${stated === null ? 0 : stated.rows.size} row(s) of ${INGEST_PAGE}: ` +
          `${[...emitted.codes].map(([code, kinds]) => `${code} ${[...kinds].map((kind) => INGEST_GUTTERS[kind]).sort().join('+')}`).sort().join(', ')}`,
        (count) => `${count} thing(s) the page and the module do not agree about:`,
      ),
      'the validator\'s messages are the UI and `ingest`\'s findings are the same surface — a code an agent reads ' +
        'and has to act on. Eighteen of the twenty-five were named in no shipped document at all, so the only ' +
        'reading of one was the sentence beside it, and the commonest code in a real run was among them. Twelve ' +
        'is the figure issue #675 carries, and the difference is the five composed codes its scan could not see ' +
        'plus the family. The comparison is two-way on purpose: a ' +
        'row for a code nothing emits is the same defect pointed the other way, and it is the one a rename ' +
        'produces. The gutter is compared too, because the gutter is what the exit code turns on',
    );

    // IG26 — the plants. Each is an edit to a COPY of the page text; the page on
    // disk is never written, so this needs no mutation window and cannot leave
    // a tree behind it.
    const sampleCode = [...emitted.codes.keys()].sort()[0] ?? '';
    const blockerCode = [...emitted.codes].sort().find(([, kinds]) => kinds.has('blocker'))?.[0] ?? '';
    const INVENTED = 'NO_SUCH_FINDING';
    const rowsOf = (doc: string): string[] => doc.split('\n');
    const withoutRow = (code: string): string =>
      rowsOf(ingestPage)
        .filter((line) => !ruleRowOf(line, code))
        .join('\n');
    const withInventedRow = (): string =>
      ingestPage.replace(
        new RegExp(`^(?=\\| ${ROW_ANCHOR}\`${sampleCode}\` \\|)`, 'm'),
        () => `| <a id="${INVENTED}"></a>\`${INVENTED}\` | \`BLOCK\` | 1 | planted | planted |\n`,
      );
    const withFlippedGutter = (code: string): string =>
      rowsOf(ingestPage)
        .map((line) =>
          ruleRowOf(line, code) ? line.replace(INGEST_GUTTERS.blocker, INGEST_GUTTERS.lossy) : line,
        )
        .join('\n');
    const faultsOf = (doc: string): string[] => findingCodeFaults(emitted.codes, findingCodeRows(doc));
    const removed = raisedBy(faultsOf(withoutRow(sampleCode)), { was: disagreements, at: `${sampleCode}:` });
    const invented = raisedBy(faultsOf(withInventedRow()), { was: disagreements, at: `${INVENTED}:` });
    const flipped = raisedBy(faultsOf(withFlippedGutter(blockerCode)), { was: disagreements, at: `${blockerCode}:` });
    const headless = raisedBy(faultsOf(ingestPage.replace(FINDING_TABLE_HEADING, '#### Something else')), {
      was: disagreements,
      at: INGEST_PAGE,
    });
    const plantProbes = [
      ...(sampleCode === '' || blockerCode === ''
        ? ['the module gave up no code to plant with, so none of the clauses below can conclude anything']
        : []),
      ...(emitted.codes.has(INVENTED) ? [`the module emits ${INVENTED}, so the invented row is not invented`] : []),
      ...(removed.length > 0 ? [] : [`${sampleCode}: a row taken out of the copy was NOT faulted`]),
      ...(invented.length > 0 ? [] : [`${INVENTED}: a row for a code nothing emits was NOT faulted`]),
      ...(flipped.length > 0 ? [] : [`${blockerCode}: a gutter cell flipped from a blocker to a loss was NOT faulted`]),
      ...(headless.length > 0 ? [] : [`${INGEST_PAGE}: the table's own heading taken away was NOT faulted`]),
    ];
    const plantsHeld = plantProbes.length === 0;
    say(
      'IG26_A_ROW_REMOVED_INVENTED_OR_FLIPPED_AND_A_MISSING_HEADING_ARE_EACH_NAMED',
      plantsHeld,
      probeDetail(
        plantsHeld,
        plantProbes,
        `4 plant(s) on a copy of ${INGEST_PAGE}, each faulted by name — ${removed[0] ?? ''}; ${invented[0] ?? ''}; ` +
          `${flipped[0] ?? ''}; ${headless[0] ?? ''}`,
        (count) => `${count} plant(s) the comparison did not report:`,
      ),
      'a table nobody has seen refused is a table nobody is holding to anything, and the three ways it can go ' +
        'wrong are not one clause: a row can be missing, a row can name something the source no longer emits, and ' +
        'a row can be there with the wrong gutter — which is the quiet one, because it changes what a reader ' +
        'believes about the exit code while the code count still reconciles. The fourth plant is the floor rather ' +
        'than a spelling: a heading that moved would leave both sets empty and every other clause vacuously true',
    );
  }

  // --- IG27/IG28: two blocker details brought to SLOT_TIMELINE's shape -------
  //
  // `SLOT_TIMELINE` names what a slot track may be — *"a slot track is attachment
  // or rgba and nothing else, so the rebuild plays nothing here"* — and its two
  // neighbours stopped at the object: *"timeline "x" is not in the motion spec"*,
  // *"group "x" is not one readAnimation reads"*. Object and value found, no
  // value required (issue #675). Both plants were a name the RUNTIME plays, which
  // is the half that made them worth a sentence: a reader who met one was
  // holding a file that works and a rebuild that would not.
  //
  // ⚠️ The bone half no longer can be. Its plant was `inherit`, the eleventh case
  // of the runtime's bone switch, and since issue #733 the motion spec carries
  // it — so there is no bone timeline left that the runtime plays and the spec
  // lacks, and the blocker is reachable only for a name the PARSER throws on
  // (`Invalid timeline type for a bone`), the same position #593 left
  // `PHYSICS_TIMELINE` in. What this still measures is the half that does not
  // depend on the plant: the sentence names every track the family admits.
  {
    const unplayedBoneTimeline = 'wobble';
    const forgedBone = JSON.parse(probeTrip.a.skeletonText) as Record<string, unknown>;
    const boneTimelines = ((forgedBone.animations as Record<string, Record<string, unknown>>).everything.bones ??
      {}) as Record<string, Record<string, unknown>>;
    const boneName = Object.keys(boneTimelines)[0] ?? '';
    if (boneName !== '') boneTimelines[boneName][unplayedBoneTimeline] = [{ time: 0, value: 1 }];
    const boneResult = ingest(forgedBone, { name: 'p', art: 'none', source: 's.json', version: '0' });
    const boneFindings = boneResult.findings.filter((f) => f.code === 'BONE_TIMELINE');
    const boneDetail = boneFindings[0]?.detail ?? '';
    const boneMissing = INGEST_VOCABULARY.boneTracks.filter((track) => !new RegExp(`\\b${track}\\b`).test(boneDetail));
    const boneProbes = [
      ...(boneName === '' ? ['the probe keys no bone timeline at all, so there is nowhere to plant one'] : []),
      ...(boneFindings.length === 1 ? [] : [`${boneFindings.length} BONE_TIMELINE finding(s), not 1`]),
      ...(boneFindings.every((f) => f.kind === 'blocker') ? [] : ['a BONE_TIMELINE finding is not a `blocker`']),
      ...(boneFindings.every((f) => f.where.includes(boneName) && f.where.includes(unplayedBoneTimeline))
        ? []
        : [`the finding's \`where\` does not name bone "${boneName}" and the timeline`]),
      ...(boneMissing.length === 0 ? [] : [`the detail does not name ${boneMissing.join(', ')} — the track(s) the family admits`]),
      ...(probeTrip.findings.some((f) => f.code === 'BONE_TIMELINE')
        ? ['the unplanted probe raises a BONE_TIMELINE of its own, so this plant proves nothing']
        : []),
    ];
    const boneHeld = boneProbes.length === 0;
    say(
      'IG27_A_BONE_TIMELINE_THE_SPEC_HAS_NO_TRACK_FOR_IS_REFUSED_WITH_THE_TRACKS_IT_DOES_HAVE',
      boneHeld,
      probeDetail(
        boneHeld,
        boneProbes,
        `a "${unplayedBoneTimeline}" timeline planted on bone "${boneName}": ${boneFindings.length} BONE_TIMELINE blocker at ` +
          `${boneFindings[0]?.where ?? '(nowhere)'}, naming all ${INGEST_VOCABULARY.boneTracks.length} bone ` +
          `track(s)\n          ${boneDetail}`,
        (count) => `${count} thing(s) the refusal did not do:`,
      ),
      'the plant was `inherit` until issue #733 carried it, because it was the eleventh case of the runtime\'s own ' +
        'bone switch and the motion spec had ten; now the spec has all eleven and a name nothing plays is the only ' +
        'one left to plant. The old sentence told the reader only that something was "not in the motion spec". ' +
        'What the family admits is the value REQUIRED, which is ' +
        'the third of a failure detail this one was missing — and it is read off `BONE_TRACKS` rather than typed, ' +
        'so a track added to the spec reaches the message without anybody editing it',
    );

    const forgedGroup = JSON.parse(probeTrip.a.skeletonText) as Record<string, unknown>;
    (forgedGroup.animations as Record<string, Record<string, unknown>>).everything.drawOrderFolder = [];
    const groupResult = ingest(forgedGroup, { name: 'p', art: 'none', source: 's.json', version: '0' });
    const groupFindings = groupResult.findings.filter((f) => f.code === 'ANIMATION_GROUP');
    const groupDetail = groupFindings[0]?.detail ?? '';
    const groupMissing = INGEST_VOCABULARY.animationGroups.filter((group) => !new RegExp(`\\b${group}\\b`).test(groupDetail));
    const groupProbes = [
      ...(groupFindings.length === 1 ? [] : [`${groupFindings.length} ANIMATION_GROUP finding(s), not 1`]),
      ...(groupFindings.every((f) => f.kind === 'blocker') ? [] : ['an ANIMATION_GROUP finding is not a `blocker`']),
      ...(groupDetail.includes('drawOrderFolder') ? [] : ['the detail does not name the group that was planted']),
      ...(groupMissing.length === 0 ? [] : [`the detail does not name ${groupMissing.join(', ')} — the group(s) the family admits`]),
      ...(/readAnimation/.test(groupDetail)
        ? ['the detail still claims the parser does not read the group, which is what made it wrong']
        : []),
      ...(probeTrip.findings.some((f) => f.code === 'ANIMATION_GROUP')
        ? ['the unplanted probe raises an ANIMATION_GROUP of its own, so this plant proves nothing']
        : []),
    ];
    const groupHeld = groupProbes.length === 0;
    say(
      'IG28_AN_ANIMATION_GROUP_THE_SPEC_CANNOT_CARRY_IS_REFUSED_WITH_THE_GROUPS_IT_DOES_CARRY',
      groupHeld,
      probeDetail(
        groupHeld,
        groupProbes,
        `a "drawOrderFolder" group planted on the probe's animation: ${groupFindings.length} ANIMATION_GROUP ` +
          `blocker, naming all ${INGEST_VOCABULARY.animationGroups.length} group(s) the spec carries` +
          `\n          ${groupDetail}`,
        (count) => `${count} thing(s) the refusal did not do:`,
      ),
      'the plant is the measurement that made this a defect rather than a thin sentence. The old detail said the ' +
        'group "is not one readAnimation reads" — and `SkeletonJson.readAnimation` reads `drawOrderFolder` and ' +
        'builds a `DrawOrderFolderTimeline` from it, so on the one group an export can realistically carry the ' +
        'sentence told an author the runtime ignores something it plays. The claim that survives is the one about ' +
        'the spec, and the clause refusing the old wording is what keeps it from coming back',
    );
  }

  // --- IG29–IG31: a name under two kinds, and the refusal that was silent ----
  //
  // Two halves of issue #692, both measured on the probe's own emitted skeleton
  // so neither needs the corpus:
  //
  //   IG29  a name under two kinds       carried, because Spine's namespace is per kind
  //   IG30  a spec the parser refuses    a coded BLOCK finding and a findings.json on disk
  //   IG31  what the refusal carries     the specs it was given, and the page that names the code
  //
  // 🚨 The second is the sharper one. `parseRigSpec` threw out through `ingest()`
  // itself, so the run exited 1 with no line, no code and **no `findings.json`
  // written at all** — the one exit in this command whose reason the finding
  // codes could not count, and the four production skeletons that took it were
  // read by a census as refused for no stated reason.
  {
    const forgedKinds = JSON.parse(probeTrip.a.skeletonText) as Record<string, unknown>;
    const kindList = forgedKinds.constraints as Array<Record<string, unknown>>;
    // The probe's transform constraint, given an IK chain of the same name — the
    // studio naming behind the card, where the chain and the transform
    // constraint that follows it are one name. Valid Spine: `findConstraint`
    // resolves by name AND type.
    const sharedName = String(kindList.find((c) => c.type === 'transform')?.name ?? '');
    kindList.push({ name: sharedName, type: 'ik', bones: ['spring'], target: 'aim' });
    const kindsRefusal = refusalOf(() => ingest(forgedKinds, { name: 'p', art: 'none', source: 's.json', version: '0' }));
    const kindsResult = kindsRefusal === null ? ingest(forgedKinds, { name: 'p', art: 'none', source: 's.json', version: '0' }) : null;
    const carried = (kindsResult?.rig.constraints ?? [])
      .filter((c) => c.name === sharedName)
      .map((c) => `${c.type} "${c.name}"`)
      .sort();
    const newBlockers = (kindsResult?.findings ?? [])
      .filter((f) => f.kind === 'blocker' && !probeTrip.findings.some((had) => had.code === f.code && had.where === f.where))
      .map((f) => `${f.code}: ${f.where}`);
    const kindsProbes = [
      ...(sharedName === '' ? ['the probe declares no transform constraint, so there is no name to share'] : []),
      ...(kindsRefusal === null ? [] : [`ingest refused the forged skeleton: ${kindsRefusal}`]),
      ...(carried.join(', ') === `ik "${sharedName}", transform "${sharedName}"`
        ? []
        : [`the written rig spec carries [${carried.join(', ')}] under that name, not one constraint of each kind`]),
      ...(newBlockers.length === 0 ? [] : [`the forgery raised ${newBlockers.length} new blocker(s): ${newBlockers.join('; ')}`]),
    ];
    const kindsHeld = kindsProbes.length === 0;
    say(
      'IG29_A_SKELETON_THAT_CARRIES_ONE_NAME_UNDER_TWO_KINDS_INGESTS_AND_THE_SPEC_HOLDS_BOTH',
      kindsHeld,
      probeDetail(
        kindsHeld,
        kindsProbes,
        `an ik constraint named "${sharedName}" planted beside the transform constraint of that name: the rig ` +
          `spec carries [${carried.join(', ')}] and the run raises no blocker it did not raise before`,
        (count) => `${count} thing(s) the decompiler did not do:`,
      ),
      'the shape that made the card, from the direction `ingest` meets it: the rig spec kept one namespace over ' +
        'the whole constraints array and the format keeps one per kind, so a skeleton the runtime plays had no ' +
        'spec at all — and the refusal arrived as a `CompileError` from the parser rather than as a finding. ' +
        'What is read is the WRITTEN spec, because a decompiler that carried one of the pair and dropped the ' +
        'other would exit 0 just as quietly',
    );

    // A shape the format holds and the rig spec cannot say: a constraint that is
    // `skinRequired` and that no skin lists. The runtime loads it — it is simply
    // inactive under every skin — and `parseRigSpec` refuses it by name, so it
    // is the plant this pair needs and it is not invented for the occasion.
    const forgedRefusal = JSON.parse(probeTrip.a.skeletonText) as Record<string, unknown>;
    const refusedConstraint = (forgedRefusal.constraints as Array<Record<string, unknown>>)[0];
    refusedConstraint.skin = true;
    let refusedFindings: IngestFinding[] = [];
    let refusedSpecs: { rig: unknown; motion: unknown } | null = null;
    let refusedThrown = 'nothing was thrown';
    try {
      ingest(forgedRefusal, { name: 'p', art: 'none', source: 's.json', version: '0' });
    } catch (err) {
      refusedThrown = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
      if (err instanceof IngestSpecRefused) {
        refusedFindings = err.findings;
        refusedSpecs = { rig: err.rig, motion: err.motion };
      }
    }
    const refusedCoded = refusedFindings.filter((f) => f.code === 'SPEC_REFUSED');
    // The same run through the CLI, because the file on disk is the half a
    // library call cannot reach and the half the census reads.
    const cliRoot = mkdtempSync(join(harnessTemp(), 'rigc-ingest-refused-'));
    const cliSkeleton = join(cliRoot, 'skeleton.json');
    writeFileSync(cliSkeleton, JSON.stringify(forgedRefusal));
    const cliOut = join(cliRoot, 'specs');
    const cliRun = runCli(['ingest', cliSkeleton, '--out', cliOut, '--art', 'none']);
    const writtenFindings = existsSync(join(cliOut, 'findings.json'))
      ? (JSON.parse(readFileSync(join(cliOut, 'findings.json'), 'utf8')) as IngestFinding[])
      : null;
    const refusedProbes = [
      ...(refusedCoded.length === 1 ? [] : [`${refusedCoded.length} SPEC_REFUSED finding(s) from the library call, not 1`]),
      ...(refusedCoded.every((f) => f.kind === 'blocker') ? [] : ['the SPEC_REFUSED finding is not a `blocker`']),
      ...(refusedCoded.some((f) => f.detail.includes(String(refusedConstraint.name)) && f.detail.includes('"skin": true'))
        ? []
        : [`the detail does not carry the parser's own sentence: ${JSON.stringify(refusedCoded[0]?.detail ?? refusedThrown)}`]),
      ...(cliRun.status === 1 ? [] : [`the CLI exited ${String(cliRun.status)}, not 1`]),
      ...(cliRun.stdout.includes(`${INGEST_GUTTERS.blocker} SPEC_REFUSED`) ? [] : ['the run printed no `BLOCK SPEC_REFUSED` line']),
      ...(writtenFindings === null
        ? ['no findings.json was written at all']
        : writtenFindings.some((f) => f.code === 'SPEC_REFUSED')
          ? []
          : ['findings.json was written and does not carry the code']),
      ...(probeTrip.findings.some((f) => f.code === 'SPEC_REFUSED')
        ? ['the unplanted probe raises a SPEC_REFUSED of its own, so this plant proves nothing']
        : []),
    ];
    const refusedHeld = refusedProbes.length === 0;
    say(
      'IG30_A_SPEC_THE_PARSERS_REFUSE_IS_A_CODED_BLOCKER_AND_A_FINDINGS_FILE_ON_DISK',
      refusedHeld,
      probeDetail(
        refusedHeld,
        refusedProbes,
        `\`"skin": true\` planted on constraint "${String(refusedConstraint.name)}": ${refusedCoded.length} ` +
          `SPEC_REFUSED blocker, CLI exit ${String(cliRun.status)}, ${writtenFindings?.length ?? 0} finding(s) in ` +
          `findings.json\n          ${refusedCoded[0]?.detail ?? refusedThrown}`,
        (count) => `${count} thing(s) the refusal did not do:`,
      ),
      'the branch point exited 1 here with no line, no code and no findings.json — the parser\'s `CompileError` ' +
        'was the run\'s last word, which is the one exit whose reason a census of finding codes cannot see. The ' +
        'CLI half is measured as well as the library one because the file on disk is what such a census reads, ' +
        'and a code raised in memory and never written would satisfy the library clause alone',
    );

    const rigWritten = existsSync(join(cliOut, 'rig.json'))
      ? (JSON.parse(readFileSync(join(cliOut, 'rig.json'), 'utf8')) as { constraints?: Array<Record<string, unknown>> })
      : null;
    const pageRow = findingCodeRows(readFileSync(resolve(ROOT, INGEST_PAGE), 'utf8'))?.rows.get('SPEC_REFUSED');
    const carriedProbes = [
      ...(refusedSpecs === null ? [`the refusal was not an IngestSpecRefused: ${refusedThrown}`] : []),
      ...(refusedFindings.length > 1 ? [] : ['the refusal carries only its own finding, so the run\'s earlier ones were lost']),
      ...(refusedFindings.at(-1)?.code === 'SPEC_REFUSED' ? [] : ['the coded finding is not the last thing the run recorded']),
      ...(rigWritten === null
        ? ['no rig.json was written beside the finding']
        : rigWritten.constraints?.some((c) => c.name === refusedConstraint.name && c.skin === true)
          ? []
          : ['the written rig spec is not the one the parser refused — it does not carry the planted flag']),
      ...(existsSync(join(cliOut, 'motion.json')) ? [] : ['no motion.json was written beside it']),
      ...(pageRow === undefined
        ? [`${INGEST_PAGE} has no SPEC_REFUSED row`]
        : pageRow.gutters.includes(INGEST_GUTTERS.blocker)
          ? []
          : [`${INGEST_PAGE}'s SPEC_REFUSED row names gutter(s) ${pageRow.gutters.join('/')} rather than BLOCK`]),
    ];
    const carriedHeld = carriedProbes.length === 0;
    say(
      'IG31_THE_REFUSAL_CARRIES_THE_SPECS_IT_WAS_GIVEN_AND_EVERYTHING_THE_RUN_HAD_FOUND',
      carriedHeld,
      probeDetail(
        carriedHeld,
        carriedProbes,
        `${refusedFindings.length} finding(s) came back with the refusal, SPEC_REFUSED last; rig.json and ` +
          `motion.json are on disk and rig.json is the file the parser refused; ${INGEST_PAGE} carries the row ` +
          `under ${pageRow?.gutters.join('/') ?? '(no row)'}`,
        (count) => `${count} thing(s) missing from the refused run:`,
      ),
      'what makes the page\'s sentence true — *"both specs are on disk either way"* — and what makes the finding ' +
        'readable: a code with no file beside it sends a reader back to a console line that has scrolled away. ' +
        'The earlier findings are checked because a refusal that carried only its own would throw away the ' +
        'LOSS and JUDGE lines the run had already earned. `IG25` compares the page and the module as sets; this ' +
        'reads the one row, because a gutter cell is what a reader believes about the exit code',
    );
  }

  // --- a deform keyed on a PATH attachment, forged (issue #696) -------------
  //
  // ⭐ Forged rather than built from a spec, and that is the whole point: until
  // this landing rigc could not WRITE such a file, so the only skeleton that
  // could exercise the reader was one produced by hand. The construct is
  // ordinary Spine 4.3 — `PathAttachment extends VertexAttachment`
  // (`attachments/PathAttachment.js:34`), and `SkeletonJson`'s deform branch
  // builds a `DeformTimeline` from `attachment.vertices` with no test of the
  // attachment's type at all — and four skeletons of a production corpus carry
  // one. The probe already has the path (`track`) and the constraint that rides
  // it, so what is added here is the timeline and nothing else.
  const forgedPath = JSON.parse(probeTrip.a.skeletonText) as Record<string, unknown>;
  const PATH_DEFORM_OFFSET = 4;
  const PATH_DEFORM_RUN = [0, 40, 0, 40];
  const forgedTimeline = {
    default: {
      // The first key is `{}`, as the editor writes it: its `time` is 0, the
      // value the parser reads in its absence, and since issue #716 the
      // emitter leaves it out too — so a forgery that spelled it would be a
      // file no rebuild reproduces, for a reason that is not the deform.
      track: { track: { deform: [{}, { time: 1, offset: PATH_DEFORM_OFFSET, vertices: PATH_DEFORM_RUN }] } },
    },
  };
  // ⚠️ Inserted where the group BELONGS and not appended, which is a property of
  // the file rather than of this fixture: `readAnimation`'s reading order puts
  // `attachments` after the constraint groups and before `drawOrder`, and the
  // editor writes it there too (`spineboy-pro`'s `hoverboard` is `slots, bones,
  // transform, attachments`). Appended last, the forgery holds the same values
  // in different bytes — measured, and it fails IG33 while every structural
  // measure reads 1.000, which is exactly the difference a byte comparison is
  // here to catch and a field walk cannot see.
  const AFTER_ATTACHMENTS = ['drawOrder', 'events'];
  const forgedAnimation = (forgedPath.animations as Record<string, Record<string, unknown>>).everything;
  const orderedAnimation: Record<string, unknown> = {};
  for (const [group, value] of Object.entries(forgedAnimation)) {
    if (orderedAnimation.attachments === undefined && AFTER_ATTACHMENTS.includes(group)) {
      orderedAnimation.attachments = forgedTimeline;
    }
    orderedAnimation[group] = value;
  }
  if (orderedAnimation.attachments === undefined) orderedAnimation.attachments = forgedTimeline;
  (forgedPath.animations as Record<string, Record<string, unknown>>).everything = orderedAnimation;
  const forgedPathText = `${JSON.stringify(forgedPath, null, 2)}\n`;
  /** Ingest the forged file and rebuild it against the pack the probe emitted. */
  const rebuildForged = (
    mutate?: (motion: Record<string, unknown>) => number,
  ): { findings: IngestFinding[]; motion: Record<string, unknown>; built: CompileResult | null; refusal: string; edits: number } => {
    const root = buildRootFor(candidates.find((c) => c.name === 'ingest_probe')?.home, 'rigc-ingest-pathdeform-');
    const specDir = join(root, 'S');
    const outDir = join(root, 'B');
    for (const dir of [specDir, outDir]) mkdirSync(dir, { recursive: true });
    const atlasPath = join(root, 'skeleton.atlas');
    writeFileSync(atlasPath, probeTrip.a.atlasText);
    const decompiled = ingest(JSON.parse(forgedPathText), {
      name: 'ingest_probe',
      art: 'none',
      source: 'skeleton.json',
      version: packageVersion(),
    });
    const motion = decompiled.motion as unknown as Record<string, unknown>;
    const edits = mutate === undefined ? 0 : mutate(motion);
    writeFileSync(join(specDir, 'rig.json'), `${JSON.stringify(decompiled.rig, null, 2)}\n`);
    writeFileSync(join(specDir, 'motion.json'), `${JSON.stringify(motion, null, 2)}\n`);
    try {
      const built = compile({
        rigPath: join(specDir, 'rig.json'),
        motionPath: join(specDir, 'motion.json'),
        outDir,
        atlasInPath: atlasPath,
      });
      return { findings: decompiled.findings, motion, built, refusal: '', edits };
    } catch (err) {
      return { findings: decompiled.findings, motion, built: null, refusal: (err as Error).message, edits };
    }
  };

  const pathTrip = rebuildForged();
  const pathTrack = ((pathTrip.motion.animations as Record<string, Record<string, unknown>>).everything.deform ??
    []) as Array<Record<string, unknown>>;
  const pathEntry = pathTrack.find((entry) => entry.slot === 'track');
  const pathKeysRead = (pathEntry?.keys ?? []) as Array<Record<string, unknown>>;
  const newBlockers = pathTrip.findings.filter(
    (f) => f.kind === 'blocker' && !probeTrip.findings.some((was) => was.code === f.code && was.where === f.where),
  );
  const ig32Probes = [
    ...firstFew(
      newBlockers.map((f) => `${f.code} at ${f.where}: ${f.detail.slice(0, 160)}`),
      'blocker(s) the forged timeline added',
    ),
    ...(pathEntry === undefined ? ['the decompiled motion spec carries no deform track on slot "track"'] : []),
    ...(pathKeysRead.length === 2 ? [] : [`the decompiled track has ${pathKeysRead.length} key(s) rather than 2`]),
    ...(pathKeysRead[1]?.offset === PATH_DEFORM_OFFSET ? [] : ['the run\'s start index did not survive the read']),
    ...(JSON.stringify(pathKeysRead[1]?.vertices) === JSON.stringify(PATH_DEFORM_RUN)
      ? []
      : [`the run came back as ${JSON.stringify(pathKeysRead[1]?.vertices)} and not ${JSON.stringify(PATH_DEFORM_RUN)}`]),
  ];
  const ig32Held = ig32Probes.length === 0;
  say(
    'IG32_A_FORGED_PATH_DEFORM_IS_READ_INTO_THE_MOTION_SPEC_WITH_ITS_START_AND_ITS_RUN',
    ig32Held,
    probeDetail(
      ig32Held,
      ig32Probes,
      `${JSON.stringify(pathEntry)} — ${pathTrip.findings.length} finding(s), none of them a blocker this timeline ` +
        'added',
    ),
    'the reader was never the half that refused a path deform, which is worth stating in a case rather than in a ' +
      'sentence: `ingest` carried this timeline before #696 exactly as it carries a mesh\'s, and the refusal was ' +
      'in the REBUILD — so a decompiled spec could be written to disk and then not compile',
  );

  const rebuiltPathText = pathTrip.built?.skeletonText ?? '';
  const pathStructure = pathTrip.built === null ? null : diffSkeletons(JSON.parse(rebuiltPathText), JSON.parse(forgedPathText));
  const pathValues =
    pathTrip.built === null
      ? []
      : diffSkeletonValues(
          skeletonValues(rebuiltPathText, pathTrip.built.atlasText),
          skeletonValues(forgedPathText, probeTrip.a.atlasText),
        );
  const pathMovedStructure = pathStructure === null ? ['(nothing built)'] : [...movedMeasures(pathStructure), ...movedAgnosticMeasures(pathStructure)];
  const pathMovedValues = movedValueMeasures(pathValues);
  const pathValuesCompared = pathValues.reduce((n, m) => n + m.total, 0);
  const deformMeasure = pathStructure?.sections
    .flatMap((s) => s.measures)
    .find((m) => m.id === 'animations.deform');
  const ig33Probes = [
    ...(pathTrip.built === null ? [`the rebuild was refused: ${pathTrip.refusal.split(': ').slice(1).join(': ')}`] : []),
    ...(pathTrip.built !== null && rebuiltPathText !== forgedPathText
      ? [
          // ⚠️ Two sentences, because an empty path list is a finding and not an
          // absence: a field walk compares key SETS, so a rebuild that moved a
          // group to another place in the object differs in bytes and in no
          // path at all. Saying "is not the forged file:" and then nothing is
          // how this case first read, and it named nothing an author could act on.
          ((paths) =>
            paths.length > 0
              ? `the rebuilt skeleton is not the forged file: ${paths.join('; ')}`
              : 'the rebuilt skeleton holds every value the forged file holds and not the same bytes, so what ' +
                'moved is the order of the keys or the spacing between them')(
            differingJsonPaths(JSON.parse(rebuiltPathText), JSON.parse(forgedPathText)),
          ),
        ]
      : []),
    ...(pathMovedStructure.length === 0 ? [] : [`structural measure(s) below 1.000: ${pathMovedStructure.join(', ')}`]),
    ...(pathMovedValues.length === 0 ? [] : [`value measure(s) below 1.000: ${pathMovedValues.join(', ')}`]),
    ...(pathValuesCompared > 0 ? [] : ['the value walk compared nothing at all, so its 1.000 is vacuous']),
  ];
  const ig33Held = ig33Probes.length === 0;
  say(
    'IG33_THE_REBUILD_OF_A_FORGED_PATH_DEFORM_IS_THE_FILE_IT_WAS_READ_FROM',
    ig33Held,
    probeDetail(
      ig33Held,
      ig33Probes,
      `skeleton.json ${rebuiltPathText.length} B identical; every structural measure 1.000 with ` +
        `${deformMeasure?.matched}/${deformMeasure?.total} on \`animations.deform\`, and ` +
        `${pathValuesCompared} value(s) compared at 1.000`,
    ),
    'the same contract IG00 holds every rig in this run to, asked of the one construct rigc could not emit — and ' +
      'held to the FILE rather than to an assertion about it, which is what makes the deform run\'s start index ' +
      'and its numbers a measurement rather than a claim',
  );

  const droppedPath = rebuildForged((motion) => {
    const animations = motion.animations as Record<string, Record<string, unknown>>;
    let dropped = 0;
    for (const animation of Object.values(animations)) {
      const tracks = animation.deform;
      if (!Array.isArray(tracks)) continue;
      const kept = (tracks as Array<Record<string, unknown>>).filter((entry) => entry.slot !== 'track');
      if (kept.length === tracks.length) continue;
      dropped += tracks.length - kept.length;
      if (kept.length === 0) delete animation.deform;
      else animation.deform = kept;
    }
    return dropped;
  });
  const droppedPaths =
    droppedPath.built === null ? [] : differingJsonPaths(JSON.parse(droppedPath.built.skeletonText), JSON.parse(forgedPathText));
  const ig34Probes = [
    ...(droppedPath.edits > 0 ? [] : ['the plant had no path deform to remove, so it checks nothing']),
    ...(droppedPath.built === null ? [`the planted rebuild was refused rather than measured: ${droppedPath.refusal}`] : []),
    ...(droppedPath.built !== null && droppedPath.built.skeletonText === forgedPathText
      ? ['the rebuild came back identical with the timeline removed, so IG33 would pass on a decompiler that drops it']
      : []),
    ...(droppedPaths.some((path) => path.includes('attachments'))
      ? []
      : [`the difference is not on an attachments timeline: ${droppedPaths.join('; ') || '(none)'}`]),
  ];
  const ig34Held = ig34Probes.length === 0;
  say(
    'IG34_A_DECOMPILER_THAT_DROPS_THE_PATH_DEFORM_IS_CAUGHT_AND_THE_TIMELINE_IS_NAMED',
    ig34Held,
    probeDetail(
      ig34Held,
      ig34Probes,
      `${droppedPath.edits} deform track(s) removed from the decompiled motion spec; the rebuild differs at ` +
        `${droppedPaths.length} path(s): ${droppedPaths.join('; ')}`,
    ),
    'IG33 is a byte comparison and a byte comparison passes for two reasons — the timeline came back, or nothing ' +
      'about it was ever written. This is which: the plant deletes the track from the decompiled spec and the ' +
      'rebuild has to notice. The edit count is half the case, for IG04\'s reason: a plant with nothing to delete ' +
      'is green and checks nothing',
  );

  // --- IG35-IG37: the two-colour tint, carried rather than blocked (#690) ----
  //
  // ⭐ `SLOT_TIMELINE` fired **433 times over six skeletons** of the production
  // corpus the 1.0 exam feeds rigc, and the corpus census counted exactly 433
  // `rgba2` timelines — one for one, so the blocker WAS the feature. What closes
  // it is one branch beside `rgba`'s, and the two cases below are the two
  // directions that branch can be wrong in: it can fail to carry what it now
  // claims, and it can swallow the three timelines still unspelt.
  //
  // 🔒 The probe rig itself is where the construct lives, not a forgery, and that
  // is deliberate for `IG03`'s reason: a decompiler branch no rig reaches is a
  // branch nobody has seen work. So `rgba2` is authored into
  // `INGEST_PROBE_MOTION` and the whole suite round-trips it — which also makes
  // `IG00[ingest_probe]` a statement about this timeline.
  {
    const slotTracksOf = (motion: Record<string, unknown>, slot: string): Array<Record<string, unknown>> => {
      const animations = (motion.animations ?? {}) as Record<string, { tracks?: Array<Record<string, unknown>> }>;
      return (animations.everything?.tracks ?? []).filter((t) => t.slot === slot);
    };
    const carried = slotTracksOf(probeTrip.motion as unknown as Record<string, unknown>, 'marker').find(
      (t) => t.property === 'rgba2',
    );
    const carriedKeys = (carried?.keys ?? []) as Array<{ t?: number; v?: number[] }>;
    const darkSlot = ((probeTrip.rig as unknown as { slots?: Array<Record<string, unknown>> }).slots ?? []).find(
      (slot) => slot.name === 'marker',
    );
    const carryProbes = [
      ...(probeTrip.findings.some((f) => f.code === 'SLOT_TIMELINE')
        ? [`the probe still raises ${probeTrip.findings.filter((f) => f.code === 'SLOT_TIMELINE').length} SLOT_TIMELINE blocker(s)`]
        : []),
      ...(carried === undefined ? ['the decompiled motion spec carries no `rgba2` track on slot "marker"'] : []),
      ...(carriedKeys.length === 2 ? [] : [`the track came back with ${carriedKeys.length} key(s), and the probe authors 2`]),
      ...(carriedKeys.every((key) => Array.isArray(key.v) && key.v.length === 7)
        ? []
        : [`a key came back with ${JSON.stringify(carriedKeys.map((k) => (Array.isArray(k.v) ? k.v.length : null)))} channel(s), and an rgba2 key is 7`]),
      ...(darkSlot?.dark === '204060' ? [] : [`the slot's setup dark came back as ${JSON.stringify(darkSlot?.dark)}`]),
    ];
    const carryHeld = carryProbes.length === 0;
    say(
      'IG35_AN_RGBA2_TIMELINE_IS_CARRIED_INTO_THE_MOTION_SPEC_INSTEAD_OF_BLOCKING',
      carryHeld,
      probeDetail(
        carryHeld,
        carryProbes,
        `slot "marker" came back with dark ${JSON.stringify(darkSlot?.dark)} and an rgba2 track of ` +
          `${carriedKeys.length} key(s), 7 channels each: ${JSON.stringify(carriedKeys)}`,
        (count) => `${count} thing(s) the decompiler did not carry:`,
      ),
      'both halves of the tint, because either alone is unusable: the setup `dark` was already carried by ' +
        '`SLOT_FIELDS` and had nothing to move it, and a timeline without it is a file the runtime throws on. The ' +
        'channels are counted rather than compared to a literal here — what they ARE is `IG37`\'s question, ' +
        'against the file rather than against a number typed beside it',
    );

    // 🔒 The plants are the format's own leftovers AND one name outside the
    // format, and the second is not decoration: since issue #730 carried `rgb`,
    // `alpha` and `rgb2` the leftovers are none — `UNSPELT_SLOT_TRACKS` is
    // measured empty — so a name the runtime's reader throws on is all that can
    // still reach the branch. Its sentence must say that, and must not end in a
    // "remaining" list with nothing in it.
    const OUTSIDE_THE_FORMAT = 'sequence';
    const stillBlocked = [...UNSPELT_SLOT_TRACKS, OUTSIDE_THE_FORMAT].map((property) => {
      const forged = JSON.parse(probeTrip.a.skeletonText) as Record<string, unknown>;
      const animations = forged.animations as Record<string, Record<string, unknown>>;
      const slots = (animations.everything.slots ??= {}) as Record<string, Record<string, unknown>>;
      (slots.block ??= {})[property] = [{ time: 0, color: 'ffffff' }];
      const findings = ingest(forged, { name: 'p', art: 'none', source: 's.json', version: '0' }).findings.filter(
        (f) => f.code === 'SLOT_TIMELINE',
      );
      return { property, findings };
    });
    const blockProbes = [
      ...(OUTSIDE_THE_FORMAT in CHANNELS_BY_KIND.slot ? [`"${OUTSIDE_THE_FORMAT}" is a slot timeline of the format, so it plants nothing outside it`] : []),
      ...stillBlocked.flatMap(({ property, findings }) => {
        const detail = findings[0]?.detail ?? '';
        const inFormat = property in CHANNELS_BY_KIND.slot;
        return [
          ...(findings.length === 1 && findings[0].kind === 'blocker'
            ? []
            : [`"${property}" raised ${findings.length} SLOT_TIMELINE blocker(s), and this plant wants exactly 1`]),
          ...(detail.includes(`timeline "${property}"`) ? [] : [`the blocker for "${property}" does not name it`]),
          ...(INGEST_VOCABULARY.slotTracks.every((track) => new RegExp(`\\b${track}\\b`).test(detail))
            ? []
            : [`the blocker for "${property}" does not name the track(s) the spec does carry`]),
          ...(detail.includes(inFormat ? 'is in the format' : 'is not a slot timeline the format has')
            ? []
            : [`the blocker for "${property}" says it is ${inFormat ? 'outside' : 'inside'} the format, and it is ${inFormat ? 'in' : 'not'}`]),
          ...(UNSPELT_SLOT_TRACKS.length === 0
            ? detail.includes('remaining')
              ? [`the blocker for "${property}" prints a "remaining" list with nothing left to name`]
              : []
            : UNSPELT_SLOT_TRACKS.every((other) => new RegExp(`\\b${other}\\b`).test(detail))
              ? []
              : [`the blocker for "${property}" does not name the format's remaining slot timelines`]),
        ];
      }),
    ];
    const blockHeld = blockProbes.length === 0;
    say(
      'IG36_A_SLOT_TIMELINE_THE_SPEC_HAS_NO_TRACK_FOR_IS_STILL_BLOCKED_AND_NAMES_ONLY_THE_LISTS_THAT_HOLD_SOMETHING',
      blockHeld,
      probeDetail(
        blockHeld,
        blockProbes,
        `the format has ${UNSPELT_SLOT_TRACKS.length} slot timeline(s) the spec lacks ` +
          `[${UNSPELT_SLOT_TRACKS.join(', ')}]; ${stillBlocked.length} plant(s) — ` +
          `${stillBlocked.map((s) => s.property).join(', ')} — each one SLOT_TIMELINE blocker naming the spec's list` +
          `\n          ${stillBlocked[stillBlocked.length - 1]?.findings[0]?.detail ?? ''}`,
        (count) => `${count} thing(s) the remaining blockers did not do:`,
      ),
      'the negative side: a widening that widened by removing the branch would carry any slot timeline into a spec ' +
        'that cannot hold it, and a rebuild would play nothing there in silence. Both lists are read off the tables ' +
        '— `SLOT_TRACKS` and `CHANNELS_BY_KIND.slot` — because this row of `docs/INGEST.md` named `rgba2` among the ' +
        'timelines nobody carries for as long as that was true, and went on naming it afterwards',
    );


    const rgba2Of = (skeletonText: string): unknown[] => {
      const skeleton = JSON.parse(skeletonText) as {
        animations?: Record<string, { slots?: Record<string, Record<string, unknown[]>> }>;
      };
      return skeleton.animations?.everything?.slots?.marker?.rgba2 ?? [];
    };
    const before = rgba2Of(probeTrip.a.skeletonText);
    const after = rgba2Of(probeTrip.b.skeletonText);
    const identityProbes = [
      ...(before.length === 2 ? [] : [`the first build emitted ${before.length} rgba2 key(s), and the probe authors 2`]),
      ...(JSON.stringify(before) === JSON.stringify(after)
        ? []
        : [`the rebuild emitted ${JSON.stringify(after)} where the first build emitted ${JSON.stringify(before)}`]),
      ...(before.some((key) => isIngestObject(key) && typeof key.curve === 'object')
        ? []
        : ['neither key carries a curve array, so the 28-number path went unmeasured']),
    ];
    const identityHeld = identityProbes.length === 0;
    say(
      'IG37_A_TWO_COLOUR_TIMELINE_SURVIVES_BUILD_INGEST_BUILD_KEY_FOR_KEY',
      identityHeld,
      probeDetail(
        identityHeld,
        identityProbes,
        `slots.marker.rgba2 is the same ${before.length} key(s) on both sides of the round trip: ${JSON.stringify(before)}`,
        (count) => `${count} thing(s) the round trip did not preserve:`,
      ),
      'the contract `IG00` states over the whole file, isolated onto the construct this landing adds — and the ' +
        'curve clause is why it is worth stating separately. An `rgba2` key eases over **seven** channels, so its ' +
        'raw curve is 28 numbers where `rgba`\'s is 16; a decompiler that read the array back at the wrong width, ' +
        'or an emitter that wrote it at the wrong one, produces a file that loads and interpolates through NaN. ' +
        'The probe\'s first key carries a named easing for exactly that reason',
    );
  }

  // --- IG38–IG40: the linked mesh, carried rather than blocked (issue #691) --
  {
    const probeSkins = (probeTrip.rig as { skins: Record<string, Record<string, Record<string, Record<string, unknown>>>> }).skins;
    const carried = probeSkins.default?.panel_echo?.panel_echo ?? {};
    const linkBlockers = probeTrip.findings.filter((f) => f.code === 'ATTACHMENT_LINKEDMESH');
    // The same skeleton with the two non-default keys taken off the link: a
    // rebuild that wrote them anyway would be stating more than the file did.
    const bare = JSON.parse(probeTrip.a.skeletonText) as Record<string, unknown>;
    const bareSkins = bare.skins as Array<{ name: string; attachments: Record<string, Record<string, Record<string, unknown>>> }>;
    const bareLink = bareSkins.find((skin) => skin.name === 'default')?.attachments.panel_echo?.panel_echo;
    if (bareLink) {
      delete bareLink.slot;
      delete bareLink.timelines;
      bareLink.source = 'panel_echo';
    }
    const bareRig = ingest(bare, { name: 'p', art: 'none', source: 's.json', version: '0' }).rig as {
      skins: Record<string, Record<string, Record<string, Record<string, unknown>>>>;
    };
    const bareCarried = bareRig.skins.default?.panel_echo?.panel_echo ?? {};
    const carriedKeys = Object.keys(carried).sort().join(', ');
    say(
      'IG38_A_LINKED_MESH_IS_CARRIED_WITH_THE_FIELDS_THE_FILE_STATES_AND_NO_OTHERS',
      linkBlockers.length === 0 &&
        carried.type === 'linkedmesh' &&
        carried.source === 'panel' &&
        carried.slot === 'panel' &&
        carried.timelines === false &&
        carried.skin === undefined &&
        bareCarried.type === 'linkedmesh' &&
        bareCarried.slot === undefined &&
        bareCarried.timelines === undefined,
      `${linkBlockers.length} ATTACHMENT_LINKEDMESH blocker(s); the rebuilt link states [${carriedKeys}], and with ` +
        `\`slot\` and \`timelines\` taken off the source file it states [${Object.keys(bareCarried).sort().join(', ')}]`,
      '`slot`, `skin` and `timelines` each have a parser default — this attachment\'s slot, the default skin, ' +
        'true — so a decompiler that wrote one the source omitted would be inventing a value, and one that ' +
        'dropped one the source stated would move the link to another slot or another skin in silence. Both ' +
        'directions are read, because a writer that emitted nothing would pass the second clause alone',
    );

    const pointOnly = JSON.parse(probeTrip.a.skeletonText) as Record<string, unknown>;
    const pointSkins = pointOnly.skins as Array<{ name: string; attachments: Record<string, Record<string, unknown>> }>;
    pointSkins.find((skin) => skin.name === 'default')!.attachments.marker = { marker: { type: 'point', x: 1, y: 2 } };
    const pointFindings = ingest(pointOnly, { name: 'p', art: 'none', source: 's.json', version: '0' }).findings.filter(
      (f) => f.code === 'ATTACHMENT_POINT',
    );
    const pointDetail = pointFindings[0]?.detail ?? '';
    say(
      'IG39_POINT_IS_THE_ONE_DEFERRED_ATTACHMENT_LEFT_AND_THE_BLOCKER_SAYS_SO',
      pointFindings.length === 1 &&
        pointFindings[0].kind === 'blocker' &&
        pointDetail.includes('point is the one deferred type left') &&
        INGEST_VOCABULARY.attachments.includes('linkedmesh') &&
        !INGEST_VOCABULARY.attachments.includes('point') &&
        INGEST_VOCABULARY.attachments.every((type) => pointDetail.includes(type)),
      pointFindings.length === 0
        ? 'a `point` attachment was carried, and the rig spec has no field that could hold one'
        : `${pointDetail}\n          the module carries [${INGEST_VOCABULARY.attachments.join(', ')}]`,
      'the family row is composed from the type it found, so it is the sentence that has to name what is LEFT — ' +
        'and the list it names is the module\'s own, read here rather than typed, because a blocker claiming to ' +
        'emit something it does not is the one failure a set comparison cannot show you. ⚠️ Nothing in this tree ' +
        'holds `ATTACHMENT_TYPES` equal to `src/compile.ts`\'s `EMITTED_ATTACHMENT_TYPES`: that constant is not ' +
        'exported, and `IG03` asks the adjacent question instead — is every word here reached by a rig somebody ' +
        'builds',
    );

    // The card's own shape: one mesh, two links, two skins — which the coverage
    // probe does not carry, because its link is in the default skin beside its
    // source. `skin` is therefore STATED on both, and a rebuild that dropped it
    // would resolve them against the default skin instead.
    const twoSkinDir = mkdtempSync(join(harnessTemp(), 'rigc-linkskins-'));
    writeProbePng(join(twoSkinDir, 'block.png'), 12, 8, [40, 60, 90, 255]);
    writeProbePng(join(twoSkinDir, 'marker.png'), 6, 6, [180, 70, 50, 255]);
    const twoSkinRigPath = join(twoSkinDir, 'probe.rig.json');
    writeFileSync(
      twoSkinRigPath,
      `${JSON.stringify(
        {
          spec: 'rigc-rig/1',
          name: 'link_skins',
          skeleton: { width: 64, height: 64 },
          bones: [{ name: 'root' }, { name: 'block', parent: 'root', length: 12 }],
          slots: [
            { name: 'block', bone: 'block', attachment: 'block' },
            { name: 'echo', bone: 'root', attachment: 'echo' },
          ],
          skins: {
            base: {
              block: {
                block: {
                  type: 'mesh',
                  image: 'block.png',
                  uvs: [0, 0, 1, 0, 1, 1, 0, 1],
                  triangles: [0, 1, 2, 0, 2, 3],
                  vertices: [0, 0, 12, 0, 12, 8, 0, 8],
                  hull: 4,
                },
              },
              echo: { echo: { type: 'linkedmesh', image: 'marker.png', source: 'block', slot: 'block', skin: 'base' } },
            },
            alt: {
              echo: { echo: { type: 'linkedmesh', image: 'marker.png', source: 'block', slot: 'block', skin: 'base', timelines: false } },
            },
          },
        },
        null,
        2,
      )}\n`,
    );
    const twoSkinMotionPath = join(twoSkinDir, 'probe.motion.json');
    writeFileSync(twoSkinMotionPath, `${JSON.stringify({ ...STATIC_MOTION, archetype: 'link_skins', cut: 'link_skins' }, null, 2)}\n`);
    let twoSkinLine = 'the two-skin rig did not compile';
    let twoSkinHeld = false;
    try {
      const first = compile({
        rigPath: twoSkinRigPath,
        motionPath: twoSkinMotionPath,
        outDir: join(twoSkinDir, 'spine'),
        imagesDir: twoSkinDir,
      });
      const decompiled = ingest(JSON.parse(first.skeletonText) as Record<string, unknown>, {
        name: 'link_skins',
        art: 'loose',
        source: 'skeleton.json',
        version: '0',
      });
      const rebuiltRig = join(twoSkinDir, 'rebuilt.rig.json');
      const rebuiltMotion = join(twoSkinDir, 'rebuilt.motion.json');
      writeFileSync(rebuiltRig, `${JSON.stringify(decompiled.rig, null, 2)}\n`);
      writeFileSync(rebuiltMotion, `${JSON.stringify(decompiled.motion, null, 2)}\n`);
      const second = compile({
        rigPath: rebuiltRig,
        motionPath: rebuiltMotion,
        outDir: join(twoSkinDir, 'spine2'),
        imagesDir: twoSkinDir,
      });
      const identical = first.skeletonText === second.skeletonText;
      const blockers = decompiled.findings.filter((f) => f.kind === 'blocker');
      twoSkinHeld = identical && blockers.length === 0;
      twoSkinLine = identical
        ? `one mesh and two links across two skins: ${first.skeletonText.length} B out and back, byte for byte, ` +
          `with ${blockers.length} blocker(s)`
        : `${differingJsonPaths(JSON.parse(first.skeletonText), JSON.parse(second.skeletonText)).join('; ')}`;
    } catch (err) {
      twoSkinLine = `refused: ${(err as Error).message}`;
    }
    say(
      'IG40_ONE_MESH_AND_TWO_LINKS_ACROSS_TWO_SKINS_REBUILD_BYTE_FOR_BYTE',
      twoSkinHeld,
      twoSkinLine,
      'the shape the type exists for and the one `IG00`\'s probe cannot reach, because that probe\'s link sits in ' +
        'the default skin beside its source and so states no `skin` at all. Here both links state one, and a ' +
        'rebuild that dropped it would resolve them against the default skin — a different mesh, or none, with ' +
        'the gate green either way',
    );
  }

  // --- IG41/IG42/IG43: the generation, before a field of the file is read ---
  //
  // 🚨 **Measured on the branch point, and the shape is the card's own.** The
  // probe's emit with its three constraints moved into the top-level `path` /
  // `physics` / `slider` arrays 4.2 kept them in, and one bone's `inherit`
  // spelled `transform`, ingested here: the rig spec came back with **0
  // constraints**, **no finding named them**, and the only blocker was
  // `BONE_FIELD` — about the bone key, not about the file. Reproduced on
  // `gallery/ride` (one `path` constraint, gone, 0 findings). The 3.8 spelling
  // was quieter still: one `LOSS HEADER_REDERIVED` line and exit 0.
  //
  // ⇒ So the code is about the GENERATION and the detail carries what a 4.3
  // reader loses on THIS file. One code with the generation in the sentence
  // rather than `GENERATION_<3.8|4.0|4.1|4.2>`, and the reason is `IG25` two
  // cases up: it derives its table by reading `note(` calls for a code matching
  // `[A-Z_]+`, and the page's rows are matched with `[A-Z_<>]+`. A composed code
  // would read `GENERATION_3.8` at runtime — digits and a dot, matched by
  // neither — so the call would be a `note(` the scan cannot resolve, `sites`
  // would fall below `calls`, and `IG25`'s own floor would go red for a code
  // that is invisible on both sides of the comparison it makes.
  {
    const PROBE_SPINE = String(
      ((JSON.parse(probeTrip.a.skeletonText) as { skeleton?: { spine?: unknown } }).skeleton ?? {}).spine ?? '',
    );

    /**
     * The probe's own emit rewritten into the shape a pre-4.3 export has: the
     * header's version, every constraint moved out of `constraints` into the
     * top-level array of its own kind (#706 row 1), and one bone's `inherit`
     * spelled 4.0/4.1's `transform` (row 6).
     *
     * ⚠️ Nothing is invented and nothing is deleted: `inertia` and `damping` are
     * left exactly as the compiler wrote them, so row 4's count is the file's
     * own. Every expected number below is read back off the forged file rather
     * than typed — a literal here would be this suite agreeing with itself.
     */
    const forge = (version: string, park: boolean): Record<string, unknown> => {
      const file = JSON.parse(probeTrip.a.skeletonText) as Record<string, unknown>;
      (file.skeleton as Record<string, unknown>).spine = version;
      if (!park) return file;
      for (const one of (file.constraints as Array<Record<string, unknown>> | undefined) ?? []) {
        const kind = String(one.type);
        const rest: Record<string, unknown> = { ...one };
        delete rest.type;
        const parked = (file[kind] as Array<Record<string, unknown>> | undefined) ?? [];
        parked.push(rest);
        file[kind] = parked;
      }
      delete file.constraints;
      const bones = file.bones as Array<Record<string, unknown>>;
      const renamed = bones[bones.length - 1];
      renamed.transform = renamed.inherit ?? 'noRotationOrReflection';
      delete renamed.inherit;
      return file;
    };
    const parkedIn = (file: Record<string, unknown>): Array<readonly [string, number]> =>
      TOPLEVEL_CONSTRAINT_ARRAYS.map(
        (kind) => [kind, Array.isArray(file[kind]) ? (file[kind] as unknown[]).length : 0] as const,
      ).filter(([, count]) => count > 0);
    const renamedIn = (file: Record<string, unknown>): string[] =>
      (file.bones as Array<Record<string, unknown>>).filter((bone) => bone.transform !== undefined).map((bone) => String(bone.name));
    const omittingIn = (file: Record<string, unknown>): Array<readonly [string, number]> => {
      const physics = (Array.isArray(file.physics) ? (file.physics as Array<Record<string, unknown>>) : []).concat(
        (Array.isArray(file.constraints) ? (file.constraints as Array<Record<string, unknown>>) : []).filter(
          (one) => one.type === 'physics',
        ),
      );
      return PHYSICS_FIELDS_WHOSE_DEFAULT_MOVED.map(
        (field) => [field, physics.filter((one) => one[field] === undefined).length] as const,
      ).filter(([, count]) => count > 0);
    };
    const ingestForged = (file: Record<string, unknown>): IngestFinding[] =>
      ingest(file, { name: 'p', art: 'none', source: 's.json', version: '0' }).findings;

    // IG41 — four pre-4.3 labels, each blocked by name with its own counts.
    const OLDER: ReadonlyArray<readonly [string, string]> = [
      ['3.8.99', '3.8'],
      ['4.0.33', '4.0'],
      ['4.0-from-4.1.24', '4.0'],
      ['4.2.43', '4.2'],
    ];
    const olderProbes: string[] = [];
    let olderDetail = '';
    let olderCounts = '';
    for (const [version, generation] of OLDER) {
      const file = forge(version, true);
      const findings = ingestForged(file);
      const found = findings.filter((f) => f.code === 'GENERATION_UNSUPPORTED');
      const detail = found[0]?.detail ?? '';
      const parked = parkedIn(file);
      const renamed = renamedIn(file);
      const omitting = omittingIn(file);
      const at = `${JSON.stringify(version)}:`;
      if (olderDetail === '') {
        olderDetail = detail;
        olderCounts =
          `${parked.map(([kind, count]) => `${kind} ${count}`).join(', ')}; ` +
          `bone(s) carrying transform: ${renamed.join(', ')}; ` +
          `${omitting.map(([field, count]) => `${count} omit ${field}`).join(', ') || 'no omitted physics default'}`;
      }
      olderProbes.push(
        ...(found.length === 1 ? [] : [`${at} ${found.length} GENERATION_UNSUPPORTED finding(s), not 1`]),
        ...(found.every((f) => f.kind === 'blocker') ? [] : [`${at} the finding is not a \`blocker\``]),
        ...(found.every((f) => f.where === 'skeleton.spine') ? [] : [`${at} the finding's \`where\` is not skeleton.spine`]),
        ...(detail.includes(JSON.stringify(version)) ? [] : [`${at} the detail does not quote the version string it read`]),
        ...(detail.includes(`Spine ${generation}`) ? [] : [`${at} the detail does not name the generation ${generation}`]),
        ...parked
          .filter(([kind, count]) => !detail.includes(`${kind} ${count}`))
          .map(([kind, count]) => `${at} the detail does not count the ${count} constraint(s) parked in "${kind}"`),
        ...renamed.filter((bone) => !detail.includes(bone)).map((bone) => `${at} the detail does not name bone "${bone}"`),
        ...omitting
          .filter(([field, count]) => !detail.includes(`${count} omit "${field}"`))
          .map(([field, count]) => `${at} the detail does not count the ${count} physics constraint(s) omitting "${field}"`),
        ...(findings.some((f) => f.code === 'GENERATION_UNKNOWN') ? [`${at} it ALSO raised GENERATION_UNKNOWN`] : []),
        ...floorProbes(
          [
            [parked.reduce((total, [, count]) => total + count, 0), 1, `${at} ${parked.length} top-level array(s) were planted`],
            [renamed.length, 1, `${at} ${renamed.length} bone(s) carry "transform"`],
            [omitting.reduce((total, [, count]) => total + count, 0), 1, `${at} ${omitting.length} physics default(s) are omitted`],
          ],
          'a forgery with nothing in it would let the detail say nothing and still satisfy every clause above',
        ),
      );
    }
    const olderHeld = olderProbes.length === 0;
    say(
      'IG41_A_PRE_4_3_FILE_IS_BLOCKED_BY_ITS_GENERATION_WITH_WHAT_THIS_READER_LOSES_COUNTED_ON_IT',
      olderHeld,
      probeDetail(
        olderHeld,
        olderProbes,
        `${OLDER.length} pre-4.3 label(s) — ${OLDER.map(([version, generation]) => `${version} (${generation})`).join(', ')} — ` +
          `each one blocker naming its generation and the file's own counts (${olderCounts})\n          ${olderDetail}`,
        (count) => `${count} thing(s) the blocker did not do:`,
      ),
      'the acceptance issue #706 states is that a pre-4.3 input ends in a loud coded refusal or in a read that ' +
        "applies that generation's defaults, and never in a silent drop. This is the first half; the second is " +
        'item 2 and the detail says so rather than implying the file was read. The counts are the whole of why ' +
        'the finding is worth reading — "this is 4.2 data" is a label, and "3 constraints are in arrays this ' +
        'reader does not open, one bone carries the key 4.3 renamed, one physics constraint omits a default whose ' +
        'value moved" is what the file will actually cost',
    );

    // IG42 — a string no generation matches, and a header that states none.
    const unknownFile = forge('5.0.1', true);
    const unknownFindings = ingestForged(unknownFile);
    const absentFile = forge('5.0.1', true);
    delete (absentFile.skeleton as Record<string, unknown>).spine;
    const absentFindings = ingestForged(absentFile);
    const unknownFound = unknownFindings.filter((f) => f.code === 'GENERATION_UNKNOWN');
    const absentFound = absentFindings.filter((f) => f.code === 'GENERATION_UNKNOWN');
    const unknownProbes = [
      ...(unknownFound.length === 1 ? [] : [`"5.0.1": ${unknownFound.length} GENERATION_UNKNOWN finding(s), not 1`]),
      ...(absentFound.length === 1 ? [] : [`an absent skeleton.spine: ${absentFound.length} GENERATION_UNKNOWN finding(s), not 1`]),
      ...([...unknownFound, ...absentFound].every((f) => f.kind === 'blocker') ? [] : ['a GENERATION_UNKNOWN finding is not a `blocker`']),
      ...(unknownFound[0]?.detail.includes('"5.0.1"') ? [] : ['the detail does not quote the string it could not read']),
      ...(absentFound[0]?.detail.includes('no `skeleton.spine`') ? [] : ['the detail does not say the field is absent']),
      ...SPINE_GENERATIONS.filter((generation) => !(unknownFound[0]?.detail ?? '').includes(generation)).map(
        (generation) => `the detail does not name ${generation} among the generations it knows`,
      ),
      ...([...unknownFindings, ...absentFindings].some((f) => f.code === 'GENERATION_UNSUPPORTED')
        ? ['a string no generation matches was ALSO reported as an unsupported generation, which would be a guess']
        : []),
    ];
    const unknownHeld = unknownProbes.length === 0;
    say(
      'IG42_A_VERSION_NO_GENERATION_MATCHES_AND_A_HEADER_THAT_STATES_NONE_ARE_THEIR_OWN_BLOCKER',
      unknownHeld,
      probeDetail(
        unknownHeld,
        unknownProbes,
        `"5.0.1" and an absent skeleton.spine each raise one GENERATION_UNKNOWN blocker and no ` +
          `GENERATION_UNSUPPORTED\n          ${unknownFound[0]?.detail ?? ''}`,
        (count) => `${count} thing(s) the unknown blocker did not do:`,
      ),
      'the two codes are not one code with a hole in it: an unsupported generation is a file this reader can say ' +
        'something ABOUT, and an unknown one is a file it cannot, so rounding the second into the first would be ' +
        'the guess #706 policy 1 refuses. A header that states no version at all is the same question — the data ' +
        'has to state its generation, and one that does not has not stated it',
    );

    // IG43 — the negative control, and it is the version string alone.
    const relabelled = forge(PROBE_SPINE, true);
    const relabelledFindings = ingestForged(relabelled);
    const relabelledGeneration = relabelledFindings.filter((f) => f.code.startsWith('GENERATION_'));
    const cleanGeneration = probeTrip.findings.filter((f) => f.code.startsWith('GENERATION_'));
    const negativeProbes = [
      ...(PROBE_SPINE === '' ? ["the probe's own emit states no version, so there is nothing to put back"] : []),
      ...(relabelledGeneration.length === 0
        ? []
        : [`the same file with this reader's own label still raises ${relabelledGeneration.map((f) => f.code).join(', ')}`]),
      ...(cleanGeneration.length === 0
        ? []
        : [`the unplanted probe raises ${cleanGeneration.map((f) => f.code).join(', ')}, so nothing above proves anything`]),
      ...(spineGeneration(PROBE_SPINE) === null ? [`the probe's own label ${JSON.stringify(PROBE_SPINE)} reads as no generation`] : []),
    ];
    const negativeHeld = negativeProbes.length === 0;
    say(
      'IG43_THE_SAME_FORGED_FILE_UNDER_THIS_READERS_OWN_LABEL_RAISES_NO_GENERATION_FINDING',
      negativeHeld,
      probeDetail(
        negativeHeld,
        negativeProbes,
        `the 4.2-shaped forgery with only its version put back to ${JSON.stringify(PROBE_SPINE)} raises 0 ` +
          `GENERATION_* finding(s), and so does the unplanted probe (${probeTrip.findings.length} finding(s), none of them here)`,
      ),
      'the one thing that separates this blocker from a check on the arrays is the version string, so the control ' +
        'changes the version string and nothing else — the constraints are still parked in the same file. ⚠️ Which ' +
        'is also what it does NOT claim: a file that LABELS itself 4.3 and parks its constraints anyway is read ' +
        'with them dropped and no finding, and this case deliberately asserts nothing about that, because a clause ' +
        'holding that hole open would go red the day somebody closes it',
    );
  }

  // --- IG46–IG48: geometry on a link, dropped and SAID (issue #710) ----------
  //
  // The rig spec has no home for it — `buildRigLinkedMesh` refuses geometry on a
  // link by name — so a decompiler must drop it. What it must not do is drop it
  // in silence, which is what it did until this landing: measured on the branch
  // point, the forged file below and the clean one produced BYTE-IDENTICAL specs
  // and identical findings, so nothing anywhere said the round trip had
  // normalised somebody's file.
  {
    /**
     * The geometry keys the FORMAT carries on a mesh — stated here so that the
     * two modules under test are held against a third party rather than against
     * each other.
     */
    const geometryKeys = ['uvs', 'triangles', 'vertices', 'hull', 'edges'];
    const forgedSource = JSON.parse(probeTrip.a.skeletonText) as Record<string, unknown>;
    const forgedSkins = forgedSource.skins as Array<{
      name: string;
      attachments: Record<string, Record<string, Record<string, unknown>>>;
    }>;
    const forgedTable = forgedSkins.find((skin) => skin.name === 'default')!.attachments;
    const forgedLink = forgedTable.panel_echo?.panel_echo ?? {};
    const forgedMesh = forgedTable.panel?.panel ?? {};
    // Copied from the SOURCE rather than invented: the file is then internally
    // consistent and the keys are still read by nothing, which is the case a
    // rule comparing two shapes would miss.
    const planted = geometryKeys.filter((key) => forgedMesh[key] !== undefined);
    for (const key of planted) forgedLink[key] = forgedMesh[key];
    const forgedResult = ingest(forgedSource, { name: 'ingest_probe', art: 'none', source: 'skeleton.json', version: '0' });
    const lossFindings = forgedResult.findings.filter((f) => f.code === 'ATTACHMENT_LINK_GEOMETRY');
    const lossDetail = lossFindings[0]?.detail ?? '';
    const lossProbes = [
      ...(lossFindings.length === 1 ? [] : [`${lossFindings.length} ATTACHMENT_LINK_GEOMETRY finding(s), and the plant makes one link lossy`]),
      ...(lossFindings[0]?.kind === 'lossy' ? [] : [`the finding is \`${lossFindings[0]?.kind ?? 'absent'}\`, and a normalisation the rebuild can carry is not a blocker`]),
      ...(lossFindings[0]?.where === 'skin "default" slot "panel_echo" attachment "panel_echo"'
        ? []
        : [`the finding names ${JSON.stringify(lossFindings[0]?.where ?? '')} rather than the link the plant edited`]),
      ...(planted.length === 0 ? ['the probe\'s own mesh states none of the format\'s geometry keys, so this plant is empty'] : []),
      ...(planted.every((key) => lossDetail.includes(`\`${key}\``)) ? [] : ['the detail does not name every key it dropped']),
      ...(geometryKeys.filter((key) => !planted.includes(key)).filter((key) => lossDetail.includes(`\`${key}\``)).length === 0
        ? []
        : ['the detail names a key the plant did not write']),
      ...(lossDetail.includes('the geometry of "panel"') ? [] : ['the detail does not say whose geometry the attachment draws instead']),
      ...(probeTrip.findings.some((f) => f.code === 'ATTACHMENT_LINK_GEOMETRY')
        ? ['the UNPLANTED probe raises it too, so this plant proves nothing']
        : []),
    ];
    const lossHeld = lossProbes.length === 0;
    say(
      'IG46_GEOMETRY_ON_A_LINK_IS_A_CODED_LOSS_NAMING_EVERY_KEY_IT_DROPPED',
      lossHeld,
      probeDetail(
        lossHeld,
        lossProbes,
        `${lossFindings[0]?.kind ?? 'no'} ATTACHMENT_LINK_GEOMETRY @ ${lossFindings[0]?.where ?? '—'}: ${lossDetail}\n` +
          `          the plant copied ${planted.length} of the format's ${geometryKeys.length} geometry keys onto the ` +
          `link, which is what the probe's own mesh states: [${planted.join(', ')}]`,
        (count) => `${count} thing(s) the finding does not do:`,
      ),
      'a `LOSS` and deliberately not a `BLOCK`: the rebuild is not missing anything the runtime was drawing — it ' +
        'is missing keys the runtime never read — so exit 0 is the honest code and the line is the whole product. ' +
        'The last clause is the one that makes the rest a measurement: the same probe without the plant carries a ' +
        'link already, so a finding raised on every link would satisfy every clause above',
    );

    const cleanResult = ingest(JSON.parse(probeTrip.a.skeletonText), {
      name: 'ingest_probe',
      art: 'none',
      source: 'skeleton.json',
      version: '0',
    });
    const rebuiltDir = buildRootFor(candidates.find((c) => c.name === 'ingest_probe')?.home, 'rigc-linkgeom-');
    const rebuiltRigPath = join(rebuiltDir, 'rig.json');
    const rebuiltMotionPath = join(rebuiltDir, 'motion.json');
    writeFileSync(rebuiltRigPath, `${JSON.stringify(forgedResult.rig, null, 2)}\n`);
    writeFileSync(rebuiltMotionPath, `${JSON.stringify(forgedResult.motion, null, 2)}\n`);
    let rebuiltLink: Record<string, unknown> | null = null;
    let rebuildLine = 'the decompiled spec did not compile';
    try {
      const rebuilt = compile({
        rigPath: rebuiltRigPath,
        motionPath: rebuiltMotionPath,
        outDir: join(rebuiltDir, 'spine'),
        atlasInPath: join(probeTrip.aDir, 'skeleton.atlas'),
      });
      const rebuiltSkins = (JSON.parse(rebuilt.skeletonText) as Record<string, unknown>).skins as Array<{
        name: string;
        attachments: Record<string, Record<string, Record<string, unknown>>>;
      }>;
      rebuiltLink = rebuiltSkins.find((skin) => skin.name === 'default')?.attachments.panel_echo?.panel_echo ?? null;
      rebuildLine = `the rebuilt link states [${Object.keys(rebuiltLink ?? {}).sort().join(', ')}]`;
    } catch (err) {
      rebuildLine = `refused: ${(err as Error).message}`;
    }
    const specsMatch = JSON.stringify(forgedResult.rig) === JSON.stringify(cleanResult.rig);
    const rebuildProbes = [
      ...(specsMatch ? [] : ['the spec read off the forged file differs from the spec read off the clean one, so the drop is not exactly the normalisation the finding claims']),
      ...(rebuiltLink === null ? ['the decompiled spec did not rebuild the link at all'] : []),
      ...(rebuiltLink === null ? [] : planted.filter((key) => rebuiltLink![key] !== undefined).map((key) => `the rebuilt link carries \`${key}\`, which the rig spec refuses on a link`)),
      ...(forgedResult.findings.some((f) => f.code === 'SPEC_REFUSED') ? ['rigc\'s own parser refused the decompiled spec'] : []),
    ];
    const rebuildHeld = rebuildProbes.length === 0;
    say(
      'IG47_THE_DECOMPILED_SPEC_STILL_PARSES_AND_REBUILDS_THE_MESH_THE_RUNTIME_WAS_DRAWING',
      rebuildHeld,
      probeDetail(
        rebuildHeld,
        rebuildProbes,
        `${rebuildLine}; the spec read off the forged file is ${specsMatch ? 'identical to' : 'DIFFERENT from'} the ` +
          'spec read off the clean one',
        (count) => `${count} thing(s) the round trip did not do:`,
      ),
      'the other half of the finding, and the half that says what "dropped" means. Carrying the keys through would ' +
        'write a spec `build` refuses by name, so the only question left is whether what comes out is the file the ' +
        'runtime was ALREADY drawing — which is what the identity against the clean file measures, rather than ' +
        'asserting it from the code that did the dropping',
    );

    const gated = validate({
      skeletonText: `${JSON.stringify(forgedSource, null, 2)}\n`,
      atlasText: probeTrip.a.atlasText,
      atlasDir: probeTrip.aDir,
      declaredDurations: probeTrip.a.declaredDurations,
      modelText: threadedModel(probeTrip.a, probeTrip.a.atlasText),
      rig: probeTrip.a.rig,
      profile: 'spine',
    }, LINK_GEOMETRY_IS_ENCODING);
    const gateDetail =
      gated.failures.find((f) => f.assertion === 'A44_LINKED_MESH_STATES_NO_GEOMETRY_OF_ITS_OWN')?.detail ?? '';
    const named = (detail: string, quote: (key: string) => string): string[] =>
      geometryKeys.filter((key) => detail.includes(quote(key)));
    const gateKeys = named(gateDetail, (key) => `"${key}"`);
    const lossKeys = named(lossDetail, (key) => `\`${key}\``);
    const agreeProbes = [
      ...(gateKeys.length === planted.length ? [] : [`the gate names [${gateKeys.join(', ')}] of the ${planted.length} key(s) the plant wrote`]),
      ...(lossKeys.length === planted.length ? [] : [`the finding names [${lossKeys.join(', ')}] of the ${planted.length} key(s) the plant wrote`]),
      ...(JSON.stringify(gateKeys) === JSON.stringify(lossKeys) ? [] : ['the two modules name different key sets']),
    ];
    const agreeHeld = agreeProbes.length === 0;
    say(
      'IG48_THE_GATE_AND_THE_DECOMPILER_NAME_THE_SAME_DEAD_KEYS_ON_ONE_FILE',
      agreeHeld,
      probeDetail(
        agreeHeld,
        agreeProbes,
        `both name [${gateKeys.join(', ')}] on the same forged skeleton, and the plant wrote [${planted.join(', ')}]`,
        (count) => `${count} disagreement(s) between the two readers of one file:`,
      ),
      '⚠️ `src/validate.ts` and `src/ingest.ts` each carry their OWN list of the keys the `source` branch does ' +
        'not reach, because the first links spine-core and the second must not — importing one into the other ' +
        'would pull the runtime into every `ingest`. So nothing in the tree held them equal, which is a hand-kept ' +
        'pair of lists and the shape this repository refuses. This holds them equal by a RUN rather than by a ' +
        'shared constant: one file through both readers, the two key sets compared against each other and both ' +
        'against what the plant wrote, so a list that loses a key goes red on the module that lost it',
    );
  }

  // --- IG49–IG50: a bone two skins activate, through the round trip (#725) ---
  //
  // `ingest` always carried the member lists — `SKIN_LISTS` is derived from
  // `RIG_KEYS.RigSkinEntry`, so it has no opinion about what is in them — and on
  // the branch point that was the defect: it wrote a spec faithfully and then
  // rigc's OWN parser refused it, so the run ended `BLOCK SPEC_REFUSED` and the
  // rebuild never happened. The source here is a rig the compiler now writes,
  // which is the honest subject: the decompiler is asked about a file the tool
  // itself emits, not about a shape forged for the occasion.
  {
    const sharedSkins = {
      default: PATH_RIG.skins.default,
      armoured: { bones: ['pauldron'], ik: ['pauldron-ik'] },
      plated: { bones: ['pauldron'], ik: ['pauldron-ik'] },
    };
    const sharedDirs = writeProbeRig({ ...PATH_RIG, skins: sharedSkins });
    const sharedMotionPath = join(sharedDirs.dir, 'shared.motion.json');
    writeFileSync(sharedMotionPath, `${JSON.stringify(pathMotion(PATH_MOVE), null, 2)}\n`);
    // ⚠️ The round trip's FIRST step is a compile of the shared rig, which the
    // branch point refused — so the call is guarded and the refusal becomes a
    // probe row. An exception here would take the rest of this suite and every
    // suite after it with it, and a red-first window would show where the run
    // stopped instead of which cases went red.
    let sharedTrip: IngestTrip | null = null;
    let tripRefusal: string | null = null;
    try {
      sharedTrip = ingestRoundTrip(
        { name: 'sharedskin', rigPath: sharedDirs.rigPath, motionPath: sharedMotionPath, imagesDir: sharedDirs.dir, home: sharedDirs.dir },
        'none',
      );
    } catch (err) {
      tripRefusal = err instanceof CompileError ? err.message : `NOT a CompileError: ${(err as Error).message}`;
    }
    const tripRows = sharedTrip === null ? [`the round trip did not run: ${tripRefusal ?? 'it was skipped'}`] : [];
    /** `skinName -> "bones=[…] ik=[…]"`, off a skin array in either spelling. */
    const sourceLists = (text: string): Record<string, string> => {
      const skeleton = JSON.parse(text) as { skins: Array<{ name: string; bones?: string[]; ik?: string[] }> };
      return Object.fromEntries(
        skeleton.skins.map((s) => [s.name, `bones=[${(s.bones ?? []).join(', ')}] ik=[${(s.ik ?? []).join(', ')}]`]),
      );
    };
    const specLists = (rig: Record<string, unknown>): Record<string, string> =>
      Object.fromEntries(
        Object.entries((rig.skins ?? {}) as Record<string, Record<string, unknown>>).map(([name, skin]) => [
          name,
          `bones=[${((skin.bones ?? []) as string[]).join(', ')}] ik=[${((skin.ik ?? []) as string[]).join(', ')}]`,
        ]),
      );
    const fromFile = sharedTrip === null ? {} : sourceLists(sharedTrip.a.skeletonText);
    const fromSpec = sharedTrip === null ? {} : specLists(sharedTrip.rig);
    const shared = Object.entries(fromFile).filter(([, lists]) => lists.includes('pauldron'));
    const refusedFindings = (sharedTrip?.findings ?? []).filter((f) => f.code === 'SPEC_REFUSED');
    const writeProbes = [
      ...tripRows,
      ...(shared.length === 2 ? [] : [`${shared.length} skin(s) in the source name the bone, and this case needs two`]),
      ...shared
        .filter(([name, lists]) => fromSpec[name] !== lists)
        .map(([name, lists]) => `the spec writes skin "${name}" as ${fromSpec[name] ?? '(absent)'} and the file says ${lists}`),
      ...refusedFindings.map((f) => `SPEC_REFUSED: ${f.detail}`),
      ...(sharedTrip?.findings ?? []).filter((f) => f.kind === 'blocker').map((f) => `a blocker remains: ${f.code} ${f.where}`),
    ];
    const writeHeld = writeProbes.length === 0;
    say(
      'IG49_THE_DECOMPILED_SPEC_CARRIES_A_MEMBER_LIST_TWO_SKINS_SHARE_AND_RIGCS_OWN_PARSER_TAKES_IT',
      writeHeld,
      probeDetail(
        writeHeld,
        writeProbes,
        `the source's two variants read ${shared.map(([name, lists]) => `"${name}" ${lists}`).join(' and ')}, the ` +
          `written rig spec says the same of both, and ${sharedTrip?.findings.length ?? 0} finding(s) came back with no ` +
          'SPEC_REFUSED among them',
        (count) => `${count} thing(s) the decompiled spec did not do:`,
      ),
      'the card\'s own blocker, and the reason it is worth a case of its own: the decompiler was never wrong here — ' +
        'it wrote both lists — and the round trip still ended in `BLOCK SPEC_REFUSED` because `parseRigSpec` ' +
        'refused what `ingest` had faithfully written. So the clause that matters is the absence of that finding ' +
        'beside the lists, not either one alone',
    );

    const rebuiltLists = sharedTrip === null ? {} : sourceLists(sharedTrip.b.skeletonText);
    const identical = sharedTrip !== null && sharedTrip.a.skeletonText === sharedTrip.b.skeletonText;
    const paths = sharedTrip === null ? [] : differingJsonPaths(JSON.parse(sharedTrip.a.skeletonText), JSON.parse(sharedTrip.b.skeletonText));
    const rebuildProbes = [
      ...tripRows,
      ...(identical ? [] : [`${paths.length} differing field path(s): ${paths.join('; ')}`]),
      ...(sharedTrip !== null && sharedTrip.a.atlasText === sharedTrip.b.atlasText ? [] : ['the rebuilt atlas differs']),
      ...shared
        .filter(([name, lists]) => rebuiltLists[name] !== lists)
        .map(([name, lists]) => `the rebuild emits skin "${name}" as ${rebuiltLists[name] ?? '(absent)'} and the source says ${lists}`),
    ];
    const rebuildHeld = rebuildProbes.length === 0;
    say(
      'IG50_THE_REBUILD_PUTS_THE_SHARED_NAME_BACK_IN_BOTH_SKINS_AND_THE_FILE_IS_THE_ONE_IT_WAS_READ_FROM',
      rebuildHeld,
      probeDetail(
        rebuildHeld,
        rebuildProbes,
        `skeleton.json ${sharedTrip?.a.skeletonText.length ?? 0} B identical, skeleton.atlas identical, 0 differing field ` +
          `paths, and the two variants come back as ${shared.map(([name]) => `"${name}" ${rebuiltLists[name]}`).join(' and ')}`,
        (count) => `${count} thing(s) the rebuild lost:`,
      ),
      'byte identity is the contract this suite is built on, and the member lists are read back beside it because ' +
        'identity alone would also be satisfied by a rebuild that dropped the lists from BOTH files — the source ' +
        'is one rigc emitted, so a drop on the emit side would move the reference with the measurement',
    );
  }

  // --- IG54-IG56: the separable colour timelines, carried (issue #730) --------
  //
  // ⭐ `SLOT_TIMELINE` was the blocker for all three: an exam rig of the private
  // corpus keyed `rgb` and `alpha` as two timelines on their own key times, and
  // six blockers on three slots were the whole of what stood between it and a
  // rebuild. `UNSPELT_SLOT_TRACKS` is measured empty after this, which `IG36`
  // reads. What follows is the three directions the new branches can be wrong
  // in: they can fail to carry, they can carry into the wrong timeline, and a
  // file somebody else wrote can differ from rigc's in the one place the
  // format lets an alpha key be silent.
  {
    const authored = (INGEST_PROBE_MOTION.animations as Record<string, { tracks: Array<Record<string, unknown>> }>).everything.tracks;
    const separable = authored.filter((t) => t.property === 'rgb' || t.property === 'alpha' || t.property === 'rgb2');
    const decompiled = ((probeTrip.motion.animations as Record<string, { tracks?: Array<Record<string, unknown>> }>).everything
      ?.tracks ?? []) as Array<Record<string, unknown>>;
    const WIDTHS: Record<string, number> = { rgb: 3, alpha: 1, rgb2: 6 };
    const slotTimelinesIn = (skeletonText: string): Record<string, Record<string, unknown[]>> =>
      ((JSON.parse(skeletonText) as { animations: Record<string, { slots?: Record<string, Record<string, unknown[]>> }> })
        .animations.everything?.slots ?? {}) as Record<string, Record<string, unknown[]>>;
    const firstSlots = slotTimelinesIn(probeTrip.a.skeletonText);
    const rebuiltSlots = slotTimelinesIn(probeTrip.b.skeletonText);
    const carryProbes = [
      ...(separable.length === 3 ? [] : [`the probe authors ${separable.length} separable track(s), and this case reads 3`]),
      ...(probeTrip.findings.some((f) => f.code === 'SLOT_TIMELINE')
        ? [`the probe still raises ${probeTrip.findings.filter((f) => f.code === 'SLOT_TIMELINE').length} SLOT_TIMELINE blocker(s)`]
        : []),
      ...separable.flatMap((track) => {
        const back = decompiled.find((t) => t.slot === track.slot && t.property === track.property);
        const want = (track.keys as Array<{ t: number }>).map((k) => k.t);
        const got = ((back?.keys ?? []) as Array<{ t?: number; v?: unknown }>).map((k) => k.t);
        const widths = ((back?.keys ?? []) as Array<{ v?: unknown }>).map((k) => (Array.isArray(k.v) ? k.v.length : null));
        const emitted = firstSlots[String(track.slot)]?.[String(track.property)] ?? [];
        const rebuilt = rebuiltSlots[String(track.slot)]?.[String(track.property)] ?? [];
        const curve = (emitted[0] as { curve?: unknown } | undefined)?.curve;
        return [
          ...(back === undefined ? [`no "${String(track.property)}" track on slot "${String(track.slot)}" came back`] : []),
          ...(JSON.stringify(got) === JSON.stringify(want)
            ? []
            : [`"${String(track.property)}" came back keyed at [${got.join(', ')}], and the probe keys it at [${want.join(', ')}]`]),
          ...(widths.every((w) => w === WIDTHS[String(track.property)])
            ? []
            : [`"${String(track.property)}" came back with ${JSON.stringify(widths)} channel(s), and it is ${WIDTHS[String(track.property)]}`]),
          ...(Array.isArray(curve) && curve.length === 4 * WIDTHS[String(track.property)]
            ? []
            : [`the eased "${String(track.property)}" key carries curve ${JSON.stringify(curve)}`]),
          ...(JSON.stringify(emitted) === JSON.stringify(rebuilt)
            ? []
            : [`slots.${String(track.slot)}.${String(track.property)} rebuilt as ${JSON.stringify(rebuilt)}, first built as ${JSON.stringify(emitted)}`]),
        ];
      }),
      ...(Object.keys(rebuiltSlots.block ?? {}).includes('rgba') ? ['slot "block" rebuilt with an rgba timeline'] : []),
    ];
    const carryHeld = carryProbes.length === 0;
    say(
      'IG54_RGB_ALPHA_AND_RGB2_ARE_CARRIED_AS_THEMSELVES_ON_THEIR_OWN_KEY_TIMES_AND_REBUILD_KEY_FOR_KEY',
      carryHeld,
      probeDetail(
        carryHeld,
        carryProbes,
        separable
          .map((track) => `${String(track.slot)}.${String(track.property)} ${JSON.stringify(rebuiltSlots[String(track.slot)]?.[String(track.property)])}`)
          .join('\n          '),
        (count) => `${count} thing(s) the decompiler did not carry:`,
      ),
      'the three blockers closed in the direction that matters: each timeline under its own name, its keys at its ' +
        'own times, and its eased key\'s curve at its own width — 12, 4 and 24, against `rgba`\'s 16 — through ' +
        'build, ingest and build again. The key times are the clause a folding decompiler cannot pass, because an ' +
        '`rgba` has one set of them',
    );

    // The step-1 file of the card, forged into the probe's own emitted skeleton:
    // `rgb` and `alpha` on a slot that keys no colour, at times neither shares,
    // spelt the way the format spells them. Byte identity is the claim for the
    // file as written; the second forgery is the one place an editor spells an
    // alpha key differently from rigc — it omits `value` at the parser's default
    // of 0 — which rebuilds as the same pose and different bytes, and has to say so.
    const forgeOnto = (alphaKeys: Array<Record<string, unknown>>): string => {
      const forged = JSON.parse(probeTrip.a.skeletonText) as Record<string, unknown>;
      const slots = ((forged.animations as Record<string, Record<string, unknown>>).everything.slots ??= {}) as Record<string, unknown>;
      slots.box = { rgb: [{ time: 0, color: 'ffffff' }, { time: 0.5, color: '336699' }], alpha: alphaKeys };
      return `${JSON.stringify(forged, null, 2)}\n`;
    };
    const rebuildText = (text: string): { findings: IngestFinding[]; built: CompileResult | null; refusal: string } => {
      const root = buildRootFor(candidates.find((c) => c.name === 'ingest_probe')?.home, 'rigc-ingest-separable-');
      const specDir = join(root, 'S');
      const outDir = join(root, 'B');
      for (const dir of [specDir, outDir]) mkdirSync(dir, { recursive: true });
      const atlasPath = join(root, 'skeleton.atlas');
      writeFileSync(atlasPath, probeTrip.a.atlasText);
      const decompiledText = ingest(JSON.parse(text), { name: 'ingest_probe', art: 'none', source: 'skeleton.json', version: packageVersion() });
      writeFileSync(join(specDir, 'rig.json'), `${JSON.stringify(decompiledText.rig, null, 2)}\n`);
      writeFileSync(join(specDir, 'motion.json'), `${JSON.stringify(decompiledText.motion, null, 2)}\n`);
      try {
        const built = compile({ rigPath: join(specDir, 'rig.json'), motionPath: join(specDir, 'motion.json'), outDir, atlasInPath: atlasPath });
        return { findings: decompiledText.findings, built, refusal: '' };
      } catch (err) {
        return { findings: decompiledText.findings, built: null, refusal: (err as Error).message };
      }
    };
    const statedText = forgeOnto([{ time: 0.25, value: 1 }, { time: 1, value: 0.2 }]);
    const stated = rebuildText(statedText);
    const silentText = forgeOnto([{ time: 0.25 }, { time: 1, value: 0.2 }]);
    const silent = rebuildText(silentText);
    const silentPaths = silent.built === null ? [] : differingJsonPaths(JSON.parse(silent.built.skeletonText), JSON.parse(silentText));
    const restated = silent.findings.filter((f) => f.code === 'TIMELINE_KEY_RESTATED' && f.where.includes('slot "box" alpha'));
    const forgedProbes = [
      ...(stated.built === null ? [`the forged file was refused on rebuild: ${stated.refusal}`] : []),
      ...(stated.built !== null && stated.built.skeletonText === statedText
        ? []
        : stated.built === null
          ? []
          : [`the rebuild differs from the forged file at ${differingJsonPaths(JSON.parse(stated.built.skeletonText), JSON.parse(statedText)).join('; ') || 'no value — so in bytes alone'}`]),
      ...(stated.findings.some((f) => f.code === 'SLOT_TIMELINE') ? ['the forged file raised a SLOT_TIMELINE blocker'] : []),
      ...(silent.built === null ? [`the omitted-value file was refused on rebuild: ${silent.refusal}`] : []),
      ...(silentPaths.length === 1 && silentPaths[0].includes('box') && silentPaths[0].includes('alpha')
        ? []
        : [`the omitted-value rebuild differs at [${silentPaths.join('; ')}], and it should differ at the one key that omitted it`]),
      ...(restated.length === 1 && restated[0].kind === 'lossy' ? [] : [`${restated.length} TIMELINE_KEY_RESTATED line(s) for slot "box" alpha`]),
    ];
    const forgedHeld = forgedProbes.length === 0;
    say(
      'IG55_A_FORGED_RGB_AND_ALPHA_ON_THEIR_OWN_KEY_TIMES_REBUILD_AS_THE_FILE_AND_AN_OMITTED_ALPHA_IS_SAID',
      forgedHeld,
      probeDetail(
        forgedHeld,
        forgedProbes,
        `skeleton.json ${stated.built?.skeletonText.length ?? 0} B identical to the forged file; with the first alpha ` +
          `key's value omitted the rebuild differs at ${silentPaths.join('; ')} and says: ${restated[0]?.detail ?? ''}`,
        (count) => `${count} thing(s) the round trip did not do:`,
      ),
      'the file as a stranger wrote it rather than as rigc emitted it, which is what `ingest` exists for. The ' +
        'omitted value is the half with a finding: `readTimeline1` defaults it to 0, the editor leaves it out there, ' +
        'and the motion spec\'s `v` is positional — so the rebuild states the 0 and the pose is the same, which is ' +
        'a restatement the reader should be told about rather than find in a diff',
    );

    // A decompiler that folds the two into one `rgba` — at the rgb's key times,
    // with the alpha each would have had to be given — is the defect the card
    // names, and the rebuild has to notice. The folded alpha is the SETUP's
    // (the probe's `block` states none, so 1), which is the value a folding
    // converter invents: read off the rig spec the decompiler wrote, not typed.
    const folded = ingestRoundTrip(probe, 'none', (rig, motion) => {
      const animation = (motion.animations as Record<string, { tracks: Array<Record<string, unknown>> }>).everything;
      const rgb = animation.tracks.find((t) => t.slot === 'block' && t.property === 'rgb');
      if (rgb === undefined || !animation.tracks.some((t) => t.slot === 'block' && t.property === 'alpha')) return 0;
      const blockSlot = ((rig.slots as Array<Record<string, unknown>>) ?? []).find((slot) => slot.name === 'block');
      const setupAlpha = typeof blockSlot?.color === 'string' ? Number.parseInt(blockSlot.color.slice(6, 8), 16) / 255 : 1;
      animation.tracks = animation.tracks.filter((t) => !(t.slot === 'block' && (t.property === 'rgb' || t.property === 'alpha')));
      animation.tracks.push({
        slot: 'block',
        property: 'rgba',
        keys: (rgb.keys as Array<{ t: number; v: number[] }>).map((k) => ({ t: k.t, v: [...k.v, setupAlpha] })),
      });
      return 1;
    })!;
    const foldedPaths = differingJsonPaths(JSON.parse(folded.a.skeletonText), JSON.parse(folded.b.skeletonText));
    const foldedProbes = [
      ...(folded.mutations === 1 ? [] : ['the plant found no rgb and alpha on slot "block" to fold, so it checks nothing']),
      ...(folded.a.skeletonText !== folded.b.skeletonText ? [] : ['the folded rebuild is byte-identical, so IG54 would pass a decompiler that folds']),
      ...(foldedPaths.some((path) => path.includes('slots') && path.includes('block'))
        ? []
        : [`the difference is not on slot "block": ${foldedPaths.join('; ') || '(none)'}`]),
    ];
    const foldedHeld = foldedProbes.length === 0;
    say(
      'IG56_A_DECOMPILER_THAT_FOLDS_RGB_AND_ALPHA_INTO_ONE_RGBA_IS_CAUGHT_AND_THE_SLOT_IS_NAMED',
      foldedHeld,
      probeDetail(
        foldedHeld,
        foldedProbes,
        `${folded.mutations} rgb + alpha pair folded into one rgba in the decompiled spec; the rebuild differs at ` +
          `${foldedPaths.length} path(s): ${foldedPaths.join('; ')}`,
        (count) => `${count} thing(s) the round trip did not notice:`,
      ),
      'IG54 is a byte comparison and a byte comparison passes for two reasons — the timelines came back, or the ' +
        'plant did nothing. This is which, and it is the one fold that COMPILES: the folded track is a legal ' +
        '`rgba` and the gate is green on it, because the file it builds is a correct rgba — only the comparison ' +
        'with the file that was read can say it is not the same object',
    );
  }

  // --- IG57–IG59: a physics constraint that drives nothing (issue #731) ------
  //
  // 🚨 **Measured on the branch point.** A physics constraint none of whose
  // `x`/`y`/`rotate`/`scaleX`/`shearX` is above 0 moves no bone —
  // `PhysicsConstraint.update` applies a component only above 0
  // (`PhysicsConstraint.js:112`) — and `ingest` carried it through with no line
  // at all, so the rebuild was refused whole: `FAIL
  // A23_PHYSICS_CONSTRAINT_EFFECTIVE: physics "<c>" drives no component; it
  // parses and does nothing`, and `build` wrote nothing. A spec that dropped the
  // constraint and kept its timeline was refused one step earlier, at compile,
  // for keying an unknown physics constraint. The source here is the
  // articulated probe's own emit with one constraint added: its first driven
  // physics constraint copied under a new name with its five components taken
  // away, which is the shape an editor exports and the smallest edit that makes
  // it.
  {
    const physicsTrip = trips.get('articulated_probe')!;
    type LooseSkeleton = {
      constraints: Array<Record<string, unknown>>;
      skins: Array<Record<string, unknown>>;
      animations: Record<string, Record<string, unknown>>;
    };
    const cleanSkeleton = JSON.parse(physicsTrip.a.skeletonText) as LooseSkeleton;
    const components = ['x', 'y', 'rotate', 'scaleX', 'shearX'];
    const template = cleanSkeleton.constraints.find((c) => c.type === 'physics');
    const animationNames = Object.keys(cleanSkeleton.animations);
    const inertName = 'inert_physics';
    /** The template under `name`, with `set` laid over it after its components are removed. */
    const physicsLike = (name: string, set: Record<string, number>): Record<string, unknown> => {
      const out: Record<string, unknown> = { ...(template ?? {}), name };
      for (const field of components) delete out[field];
      return { ...out, ...set };
    };
    const durationOf = (animation: string): number => physicsTrip.a.declaredDurations[animation] ?? 0;
    // Two animations each get a timeline keyed to the inert constraint: the
    // first inside its own length, the second with a key at twice its length,
    // which is the one shape where omitting the timeline moves something — the
    // rebuilt animation is as long as the keys it has left.
    const [keyedInside, keyedPast] = animationNames;
    const forgedSkeleton = structuredClone(cleanSkeleton);
    // `skin: true` because a skin's member list may name only a skin-required
    // constraint — rigc's own parser refuses the other shape by name — and a
    // skin-required constraint is the shape whose list has to let go of it.
    forgedSkeleton.constraints.push({ ...physicsLike(inertName, {}), skin: true });
    const defaultSkin = forgedSkeleton.skins.find((skin) => skin.name === 'default');
    if (defaultSkin !== undefined) defaultSkin.physics = [inertName];
    if (keyedInside !== undefined) {
      forgedSkeleton.animations[keyedInside].physics = {
        [inertName]: { strength: [{ time: 0, value: 1 }, { time: durationOf(keyedInside), value: 2 }] },
      };
    }
    if (keyedPast !== undefined) {
      forgedSkeleton.animations[keyedPast].physics = {
        [inertName]: { damping: [{ time: 0, value: 0.5 }, { time: durationOf(keyedPast) * 2, value: 0.6 }] },
      };
    }
    const ingestOptions = { name: 'articulated_probe', art: 'none' as const, source: 'skeleton.json', version: '0' };
    const cleanRead = ingest(JSON.parse(physicsTrip.a.skeletonText), ingestOptions);
    /**
     * `ingest` on a forged file, with a refusal turned into a probe row: a throw
     * here would take every suite after this one with it, and a red-first run
     * has to show which of these cases went red rather than where the run stopped.
     */
    const readForged = (skeleton: unknown): { read: IngestResult; refusal: string | null } => {
      try {
        return { read: ingest(skeleton, ingestOptions), refusal: null };
      } catch (err) {
        if (!(err instanceof IngestSpecRefused)) throw err;
        return {
          read: { rig: err.rig, motion: err.motion, findings: err.findings } as unknown as IngestResult,
          refusal: err.message,
        };
      }
    };
    const forgedTry = readForged(structuredClone(forgedSkeleton));
    const forgedRead = forgedTry.read;
    const inertFindings = forgedRead.findings.filter((f) => f.code === 'PHYSICS_DRIVES_NOTHING');
    const inertDetail = inertFindings[0]?.detail ?? '';
    const otherFindings = forgedRead.findings.filter((f) => f.code !== 'PHYSICS_DRIVES_NOTHING');
    const specText = (read: { rig: unknown; motion: unknown }): string => JSON.stringify([read.rig, read.motion]);
    const namedInSpec = specText(forgedRead).includes(`"${inertName}"`);
    const noteProbes = [
      ...(forgedTry.refusal === null ? [] : [`ingest refused the specs it wrote: ${forgedTry.refusal}`]),
      ...(template === undefined ? ['the articulated probe declares no physics constraint to copy, so this plant is empty'] : []),
      ...(keyedPast === undefined ? ['the articulated probe has fewer than two animations, so one half of this plant is empty'] : []),
      ...(inertFindings.length === 1 ? [] : [`${inertFindings.length} PHYSICS_DRIVES_NOTHING finding(s), and the plant adds one inert constraint`]),
      ...(inertFindings[0]?.kind === 'lossy' ? [] : [`the finding is \`${inertFindings[0]?.kind ?? 'absent'}\`, and omitting a no-op the rebuild does not need is not a blocker`]),
      ...(inertFindings[0]?.where === `constraint "${inertName}" (physics)`
        ? []
        : [`the finding names ${JSON.stringify(inertFindings[0]?.where ?? '')} rather than the constraint the plant added`]),
      ...[`animation "${keyedInside}" strength`, `animation "${keyedPast}" damping`]
        .filter((timeline) => !inertDetail.includes(timeline))
        .map((timeline) => `the detail does not name the omitted timeline ${timeline}`),
      ...(inertDetail.includes('skin(s) "default"') ? [] : ['the detail does not name the skin whose physics list let go of it']),
      ...(inertDetail.includes(
        `animation "${keyedPast}" had its last key at ${durationOf(keyedPast) * 2}s on one of them, so the rebuilt animation ends at ${durationOf(keyedPast)}s`,
      )
        ? []
        : ['the detail does not say which animation the omission shortened, and to what']),
      ...(inertDetail.includes(`animation "${keyedInside}" had its last key`) ? ['the detail claims a shortening on the animation keyed inside its own length'] : []),
      ...(JSON.stringify(otherFindings) === JSON.stringify(cleanRead.findings)
        ? []
        : ['the forged file raises other findings than the clean one besides this code, so the omission is not the only difference']),
      ...(cleanRead.findings.some((f) => f.code === 'PHYSICS_DRIVES_NOTHING') ? ['the UNPLANTED file raises it too, so this plant proves nothing'] : []),
      ...(namedInSpec ? [`the written specs still name "${inertName}" somewhere`] : []),
    ];
    const noteHeld = noteProbes.length === 0;
    say(
      'IG57_A_PHYSICS_CONSTRAINT_THAT_DRIVES_NOTHING_IS_OMITTED_WITH_A_CODED_LOSS_NAMING_EVERYTHING_THAT_WENT_WITH_IT',
      noteHeld,
      probeDetail(
        noteHeld,
        noteProbes,
        `${inertFindings[0]?.kind ?? 'no'} PHYSICS_DRIVES_NOTHING @ ${inertFindings[0]?.where ?? '—'}: ${inertDetail}\n` +
          `          every other finding is the clean file's (${cleanRead.findings.length}), and neither written spec names ` +
          `"${inertName}"`,
        (count) => `${count} thing(s) the finding does not do:`,
      ),
      'a `LOSS` and deliberately not a `BLOCK`: the rebuild is missing a constraint that moved nothing and the ' +
        'timelines that keyed it, so exit 0 is the honest code and the line is the whole record of the omission. ' +
        'Carrying it and letting `A23` SKIP it was the rejected branch — a pass-shaped line over exactly the ' +
        'construct #536 refuses. The clauses that make it a measurement are the last three: the clean twin raises ' +
        'none, the forged file raises nothing else new, and the one place the omission is not a no-op — the ' +
        'animation whose last key sat on an omitted timeline — is named with both lengths',
    );

    // IG58: the predicate, both sides of it. One constraint per component with
    // only that component above 0 must be carried exactly as the file states
    // it; a component stated at 0 or below is the runtime's "not driven" too.
    const predicateSkeleton = structuredClone(cleanSkeleton);
    const drivenNames = components.map((field) => `driven_by_${field}`);
    components.forEach((field, i) => predicateSkeleton.constraints.push(physicsLike(drivenNames[i], { [field]: 0.5 })));
    predicateSkeleton.constraints.push(physicsLike('stated_at_or_below_zero', { x: 0, rotate: -1 }));
    const predicateTry = readForged(structuredClone(predicateSkeleton));
    const predicateRead = predicateTry.read;
    const sortedJson = (value: unknown): string =>
      JSON.stringify(value, (_key, v: unknown) =>
        isIngestObject(v) ? Object.fromEntries(Object.entries(v).sort(([p], [q]) => (p < q ? -1 : p > q ? 1 : 0))) : v,
      );
    const specConstraints = ((predicateRead.rig as unknown as { constraints?: Array<Record<string, unknown>> }).constraints ?? []);
    const carriedWrong = drivenNames.filter((name) => {
      const written = specConstraints.find((c) => c.name === name);
      const stated = predicateSkeleton.constraints.find((c) => c.name === name);
      return written === undefined || sortedJson(written) !== sortedJson(stated);
    });
    const predicateFindings = predicateRead.findings.filter((f) => f.code === 'PHYSICS_DRIVES_NOTHING');
    const belowDetail = predicateFindings.find((f) => f.where === 'constraint "stated_at_or_below_zero" (physics)')?.detail ?? '';
    const predicateProbes = [
      ...(predicateTry.refusal === null ? [] : [`ingest refused the specs it wrote: ${predicateTry.refusal}`]),
      ...carriedWrong.map((name) => `constraint "${name}" is not carried exactly as the file states it`),
      ...predicateFindings
        .filter((f) => drivenNames.some((name) => f.where.includes(`"${name}"`)))
        .map((f) => `a driven constraint is reported as driving nothing: ${f.where}`),
      ...(predicateFindings.length === 1 ? [] : [`${predicateFindings.length} PHYSICS_DRIVES_NOTHING finding(s), and exactly one constraint here drives nothing`]),
      ...(belowDetail.includes('it states x 0, rotate -1') ? [] : ['the constraint stating x 0 and rotate -1 is not named with the values it states']),
      ...(specConstraints.some((c) => c.name === 'stated_at_or_below_zero') ? ['the constraint stating only x 0 and rotate -1 is carried, and the runtime drives neither'] : []),
    ];
    const predicateHeld = predicateProbes.length === 0;
    say(
      'IG58_A_PHYSICS_CONSTRAINT_DRIVING_ANY_ONE_COMPONENT_IS_CARRIED_UNTOUCHED_AND_ONE_STATED_AT_OR_BELOW_ZERO_IS_NOT',
      predicateHeld,
      probeDetail(
        predicateHeld,
        predicateProbes,
        `${drivenNames.length} one-component constraints (${components.join(', ')}) carried field for field as the ` +
          `file states them; the one stating x 0 and rotate -1 omitted: ${belowDetail}`,
        (count) => `${count} thing(s) the predicate got wrong:`,
      ),
      'the rule is the runtime\'s own comparison — `data.x > 0` and its four siblings — so it has two edges and ' +
        'this holds both: every component alone is enough to be carried untouched, and a component the file ' +
        'STATES at 0 or below is not driven either, which an absence test would have carried into A23',
    );

    // IG59: the rebuild. The forged file's specs are the clean file's, so the
    // rebuild is the clean file byte for byte and gates green; the two ways of
    // carrying the constraint through are each refused, by name, where they are.
    const rebuildDir = buildRootIn(ARTICULATED.dir, 'rigc-inertphysics-');
    const atlasInPath = join(physicsTrip.aDir, 'skeleton.atlas');
    /** Write a rig and motion spec, compile them, and gate the result; the refusal as text when there is one. */
    const buildSpecs = (tag: string, rig: unknown, motion: unknown): { text: string | null; refusal: string; failures: string[] } => {
      const dir = join(rebuildDir, tag);
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'rig.json'), `${JSON.stringify(rig, null, 2)}\n`);
      writeFileSync(join(dir, 'motion.json'), `${JSON.stringify(motion, null, 2)}\n`);
      try {
        const built = compile({
          rigPath: join(dir, 'rig.json'),
          motionPath: join(dir, 'motion.json'),
          outDir: join(dir, 'spine'),
          atlasInPath,
        });
        const gated = validate({
          skeletonText: built.skeletonText,
          atlasText: built.atlasText,
          // The rebuilt atlas spells its pages relative to the directory it was
          // compiled for, so that — not the first build's — is what they resolve against.
          atlasDir: join(dir, 'spine'),
          declaredDurations: built.declaredDurations,
          modelText: modelDocument(built.model, built.skeletonText, built.atlasText),
          rig: built.rig,
          profile: 'spine',
        });
        return { text: built.skeletonText, refusal: '', failures: gated.failures.map((f) => `${f.assertion}: ${f.detail}`) };
      } catch (err) {
        return { text: null, refusal: (err as Error).message, failures: [] };
      }
    };
    const rebuilt = buildSpecs('omitted', forgedRead.rig, forgedRead.motion);
    const sourceEntry = forgedSkeleton.constraints.find((c) => c.name === inertName);
    const carriedRig = structuredClone(forgedRead.rig) as unknown as { constraints: Array<Record<string, unknown>> };
    // Carried as the branch point wrote it, less `skin`: the skin's list is gone
    // from the spec, and a skin-required constraint under no skin is a different
    // refusal from the one this clause is about.
    const { skin: _skinRequired, ...carriedEntry } = sourceEntry ?? {};
    carriedRig.constraints.push(carriedEntry);
    const carried = buildSpecs('carried', carriedRig, forgedRead.motion);
    const halfMotion = structuredClone(forgedRead.motion) as unknown as { animations: Record<string, { tracks: unknown[] }> };
    if (keyedInside !== undefined) {
      halfMotion.animations[keyedInside].tracks.push({ physics: inertName, property: 'strength', keys: [{ t: 0, v: [1] }] });
    }
    const dangling = buildSpecs('dangling', forgedRead.rig, halfMotion);
    const a23Sentence = `A23_PHYSICS_CONSTRAINT_EFFECTIVE: physics "${inertName}" drives no component; it parses and does nothing`;
    const rebuildProbes = [
      ...(forgedTry.refusal === null ? [] : [`ingest refused the specs it wrote: ${forgedTry.refusal}`]),
      ...(specText(forgedRead) === specText(cleanRead) ? [] : ['the specs read off the forged file differ from the specs read off the clean one']),
      ...(rebuilt.text === null ? [`the decompiled specs did not compile: ${rebuilt.refusal}`] : []),
      ...(rebuilt.text !== null && rebuilt.text !== physicsTrip.a.skeletonText
        ? [`the rebuild differs from the clean file at ${differingJsonPaths(JSON.parse(physicsTrip.a.skeletonText), JSON.parse(rebuilt.text)).join('; ')}`]
        : []),
      ...rebuilt.failures.map((failure) => `the rebuild is refused at the gate: ${failure}`),
      ...(carried.failures.includes(a23Sentence) ? [] : [`the spec carrying the constraint through is not refused with A23's sentence (${carried.failures.join('; ') || carried.refusal || 'green'})`]),
      ...(dangling.refusal.includes(`keys unknown physics constraint "${inertName}"`)
        ? []
        : [`the spec keeping a timeline on the omitted constraint is not refused for naming it (${dangling.refusal || 'it compiled'})`]),
    ];
    const rebuildHeld = rebuildProbes.length === 0;
    say(
      'IG59_THE_REBUILD_OMITTING_IT_IS_THE_CLEAN_FILE_AND_GATES_GREEN_WHERE_CARRYING_IT_OR_ITS_TIMELINE_IS_REFUSED_BY_NAME',
      rebuildHeld,
      probeDetail(
        rebuildHeld,
        rebuildProbes,
        `the specs read off the forged file are the clean file's, the rebuild is the clean file byte for byte ` +
          `(${physicsTrip.a.skeletonText.length} B) with ${rebuilt.failures.length} gate failure(s); carried through it ` +
          `is refused — ${a23Sentence} — and a kept timeline is refused at compile: ` +
          dangling.refusal.slice(Math.max(0, dangling.refusal.indexOf('animation "'))),
        (count) => `${count} thing(s) the rebuild did not do:`,
      ),
      'the half that says what "omitted" buys. The identity against the clean file is the measurement that the ' +
        'omission is exactly the no-op the finding claims, rather than an assertion of it from the code that did ' +
        'the omitting; the two refusals are the branch point\'s output and the half-fix, each named where it fails — ' +
        'so a decompiler that stopped omitting either the constraint or its timelines goes red here by the sentence ' +
        'the author would have met',
    );
  }

  // --- IG60–IG62: the timeline that names no constraint (issue #726) --------
  //
  // 🚨 **Measured on the branch point.** A skeleton keying `physics: { "": {
  // strength } }` ingested with exit 0 and no finding at all, wrote
  // `"physics": ""` into the motion spec, and `build` refused that spec with
  // `keys unknown physics constraint ""`. The source here is rigc's own emit of
  // `threeTipsRig` keyed by NAME, with the group moved onto the empty name — so
  // it can be forged on the branch point and on this one alike.
  {
    const unnamedIngest = { name: 'static_probe', art: 'loose' as const, source: 'skeleton.json', version: '0' };
    /** Compile `threeTipsRig(globalOn)` keyed by name, move the `jiggle` group onto the empty name, and hand back the text. */
    const forgeUnnamed = (globalOn: readonly string[], extra: Record<string, unknown> = {}, tracks: unknown[] = []) => {
      const dirs = writeProbeRig({ ...threeTipsRig(globalOn), ...extra });
      const motionPath = join(dirs.dir, 'probe.motion.json');
      writeFileSync(motionPath, `${JSON.stringify(threeTipsMotion('jiggle', tracks), null, 2)}\n`);
      const built = compile({ rigPath: dirs.rigPath, motionPath, outDir: dirs.outDir, imagesDir: dirs.dir });
      const skeleton = JSON.parse(built.skeletonText) as { animations: Record<string, Record<string, Record<string, unknown>>> };
      const physics = skeleton.animations.jig.physics;
      physics[''] = physics.jiggle;
      delete physics.jiggle;
      return { dirs, text: `${JSON.stringify(skeleton, null, 2)}\n`, atlasText: built.atlasText };
    };
    /** `ingest` the text, write both specs, `build` them the way the CLI would, and gate. */
    const rebuildUnnamed = (forged: ReturnType<typeof forgeUnnamed>) => {
      let read: IngestResult;
      try {
        read = ingest(JSON.parse(forged.text), unnamedIngest);
      } catch (err) {
        if (!(err instanceof IngestSpecRefused)) throw err;
        return { read: null, refusal: `ingest refused the specs it wrote: ${err.message}`, text: null, failures: [] as string[] };
      }
      const specDir = join(forged.dirs.dir, 'S');
      mkdirSync(specDir, { recursive: true });
      writeFileSync(join(specDir, 'rig.json'), `${JSON.stringify(read.rig, null, 2)}\n`);
      writeFileSync(join(specDir, 'motion.json'), `${JSON.stringify(read.motion, null, 2)}\n`);
      try {
        const outDir = join(forged.dirs.dir, 'B');
        const built = compile({
          rigPath: join(specDir, 'rig.json'),
          motionPath: join(specDir, 'motion.json'),
          outDir,
          imagesDir: forged.dirs.dir,
        });
        const gated = validate({
          skeletonText: built.skeletonText,
          atlasText: built.atlasText,
          atlasDir: outDir,
          declaredDurations: built.declaredDurations,
          modelText: modelDocument(built.model, built.skeletonText, built.atlasText),
          rig: built.rig,
          profile: 'spine',
        });
        return { read, refusal: '', text: built.skeletonText, failures: gated.failures.map((f) => `${f.assertion}: ${f.detail}`) };
      } catch (err) {
        return { read, refusal: (err as Error).message, text: null, failures: [] as string[] };
      }
    };
    const tracksOf = (read: IngestResult | null): Array<Record<string, unknown>> =>
      ((read?.motion as unknown as { animations?: Record<string, { tracks: Array<Record<string, unknown>> }> })?.animations?.jig?.tracks ?? []);

    // IG60: the reaching case — the round trip is exact, so there is nothing to report.
    const reaching = forgeUnnamed(['jiggle', 'jiggle_b']);
    const reachingTrip = rebuildUnnamed(reaching);
    const namedTwin = ingest(JSON.parse(forgeUnnamed(['jiggle', 'jiggle_b']).text.replace('"": {', '"jiggle": {')), unnamedIngest);
    const unnamedTrack = tracksOf(reachingTrip.read).find((track) => track.property === 'strength');
    const reachingProbes = [
      ...(reachingTrip.refusal ? [reachingTrip.refusal] : []),
      ...(unnamedTrack?.physics === '*' ? [] : [`the strength track targets ${JSON.stringify(unnamedTrack?.physics)}, not "*"`]),
      ...(reachingTrip.text === null || reachingTrip.text === reaching.text
        ? []
        : [`the rebuild differs from the forged file at ${differingJsonPaths(JSON.parse(reaching.text), JSON.parse(reachingTrip.text)).join('; ')}`]),
      ...reachingTrip.failures.map((failure) => `the rebuild is refused at the gate: ${failure}`),
      ...(JSON.stringify(reachingTrip.read?.findings.map((f) => f.code)) === JSON.stringify(namedTwin.findings.map((f) => f.code))
        ? []
        : ['the unnamed file raises other findings than its named twin, and a round trip that is exact has nothing to report']),
    ];
    const reachingHeld = reachingProbes.length === 0;
    say(
      'IG60_AN_UNNAMED_PHYSICS_TIMELINE_IS_CARRIED_AS_STAR_AND_REBUILDS_BYTE_FOR_BYTE_WITH_NO_FINDING_OF_ITS_OWN',
      reachingHeld,
      probeDetail(
        reachingHeld,
        reachingProbes,
        `the group keyed "" over two strengthGlobal constraints is carried as \`"physics": "*"\`, the rebuild is the ` +
          `forged file byte for byte (${reaching.text.length} B) with ${reachingTrip.failures.length} gate failure(s), ` +
          `and the findings are the named twin's (${namedTwin.findings.map((f) => f.code).join(', ') || 'none'})`,
        (count) => `${count} thing(s) the round trip did not do:`,
      ),
      'no finding, argued rather than forgotten: the defect was a spelling the motion spec lacked, and once it has ' +
        'one the rebuild is the source to the byte — a LOSS row over an exact round trip would be a line reporting ' +
        'that nothing was lost',
    );

    // IG61: the no-op — no constraint declares strengthGlobal, so the timeline
    // reached nobody in the source either. A named `mix` track on `jiggle_c`
    // at the same key times keeps the animation's length, so the omission is
    // the only difference the rebuild can show.
    const mixKeys = [{ t: 0, v: [1] }, { t: 1, v: [1] }];
    const nobody = forgeUnnamed([], {}, [{ physics: 'jiggle_c', property: 'mix', keys: mixKeys }]);
    const nobodyTrip = rebuildUnnamed(nobody);
    const nobodyFindings = nobodyTrip.read?.findings.filter((f) => f.code === 'PHYSICS_GLOBAL_REACHES_NOTHING') ?? [];
    const nobodyDetail = nobodyFindings[0]?.detail ?? '';
    const withoutIt = JSON.parse(nobody.text) as { animations: Record<string, Record<string, Record<string, unknown>>> };
    delete withoutIt.animations.jig.physics[''];
    const nobodyProbes = [
      ...(nobodyTrip.refusal ? [nobodyTrip.refusal] : []),
      ...(nobodyFindings.length === 1 ? [] : [`${nobodyFindings.length} PHYSICS_GLOBAL_REACHES_NOTHING finding(s), not one`]),
      ...(nobodyFindings[0] === undefined || (nobodyFindings[0].kind === 'lossy' && nobodyFindings[0].where === 'animation "jig" physics "" strength')
        ? []
        : [`the finding is ${nobodyFindings[0].kind} at ${nobodyFindings[0].where}`]),
      ...(nobodyDetail.includes('"strengthGlobal"') && THREE_TIPS.every((name) => nobodyDetail.includes(`"${name}"`))
        ? []
        : ['the detail does not name the flag and the constraints that do not declare it']),
      ...(tracksOf(nobodyTrip.read).some((track) => track.physics === '*') ? ['the no-op track is still in the motion spec'] : []),
      ...(nobodyTrip.text === null || nobodyTrip.text === `${JSON.stringify(withoutIt, null, 2)}\n`
        ? []
        : ['the rebuild is not the source less that one timeline']),
      ...nobodyTrip.failures.map((failure) => `the rebuild is refused at the gate: ${failure}`),
    ];
    const nobodyHeld = nobodyProbes.length === 0;
    say(
      'IG61_AN_UNNAMED_PHYSICS_TIMELINE_NO_CONSTRAINT_DECLARES_GLOBAL_FOR_IS_OMITTED_WITH_A_CODED_LOSS',
      nobodyHeld,
      probeDetail(
        nobodyHeld,
        nobodyProbes,
        `${nobodyFindings[0]?.kind} ${nobodyFindings[0]?.code} @ ${nobodyFindings[0]?.where}: ${nobodyDetail}\n` +
          '          the rebuild is the source less that timeline, byte for byte, and gates green',
        (count) => `${count} thing(s) the omission did not do:`,
      ),
      'the same argument as `PHYSICS_DRIVES_NOTHING`, one level down: the timeline walked every constraint and ' +
        'wrote into none, and `build` refuses a `"*"` track that reaches nobody by name — so carrying it made a spec ' +
        'its own build refuses, and dropping it silently would be the loss nobody hears about',
    );

    // IG62: #731's omission meets this one. The only constraint declaring
    // strengthGlobal drives no component, so `ingest` omits it — and with it
    // the only thing the unnamed timeline could reach.
    const inertOnly = forgeUnnamed(['jiggle_b'], {
      constraints: (threeTipsRig(['jiggle_b']).constraints as Array<Record<string, unknown>>).map((constraint) =>
        constraint.name === 'jiggle_b' ? { ...constraint, x: 0, y: 0 } : constraint,
      ),
    }, [{ physics: 'jiggle_c', property: 'mix', keys: mixKeys }]);
    const inertOnlyTrip = rebuildUnnamed(inertOnly);
    const inertOnlyCodes = (inertOnlyTrip.read?.findings ?? []).map((f) => `${f.code} @ ${f.where}`);
    const inertOnlyProbes = [
      ...(inertOnlyTrip.refusal ? [inertOnlyTrip.refusal] : []),
      ...['PHYSICS_DRIVES_NOTHING @ constraint "jiggle_b" (physics)', 'PHYSICS_GLOBAL_REACHES_NOTHING @ animation "jig" physics "" strength']
        .filter((code) => !inertOnlyCodes.includes(code))
        .map((code) => `no ${code}`),
      ...inertOnlyTrip.failures.map((failure) => `the rebuild is refused at the gate: ${failure}`),
      ...(inertOnlyTrip.text === null ? ['nothing was rebuilt'] : []),
    ];
    const inertOnlyHeld = inertOnlyProbes.length === 0;
    say(
      'IG62_WHEN_THE_ONLY_GLOBAL_CONSTRAINT_DRIVES_NOTHING_BOTH_OMISSIONS_ARE_SAID_AND_THE_REBUILD_GATES_GREEN',
      inertOnlyHeld,
      probeDetail(
        inertOnlyHeld,
        inertOnlyProbes,
        `${inertOnlyCodes.filter((code) => code.startsWith('PHYSICS_')).join('; ')}; the rebuild gates green`,
        (count) => `${count} thing(s) the two omissions did not do:`,
      ),
      'what the unnamed timeline can reach is read against the constraints the REBUILD carries, not the ones the ' +
        'file declares: read against the file, the timeline was carried as `"*"` onto a rig with no strengthGlobal ' +
        'left in it, and `build` refused the spec `ingest` had just written',
    );
  }

  // --- IG63/IG64: the bone `inherit` timeline (issue #733) ------------------
  //
  // IG63 is the card's own shape on a generated file: a chain rigc builds, with
  // an `inherit` timeline written INTO the emitted file the way an editor would
  // — so the file is one the branch point could not have produced — then read,
  // rebuilt, and compared byte for byte against itself.
  {
    const chainDirs = writeProbeRig(inheritChainRig());
    const chainMotion = join(chainDirs.dir, 'probe.motion.json');
    writeFileSync(chainMotion, `${JSON.stringify(inheritChainMotion(null), null, 2)}\n`);
    const plainChain = compile({ rigPath: chainDirs.rigPath, motionPath: chainMotion, outDir: chainDirs.outDir, imagesDir: chainDirs.dir });
    const packDir = mkdtempSync(join(harnessTemp(), 'rigc-inherittrack-'));
    writeFileSync(join(packDir, 'skeleton.atlas'), plainChain.atlasText);
    const plantedKeys = [
      { time: 0.5, inherit: 'noScale' },
      { time: 1, inherit: 'onlyTranslation' },
    ];
    const forgedChain = JSON.parse(plainChain.skeletonText) as { animations: Record<string, { bones: Record<string, unknown> }> };
    forgedChain.animations.swap.bones.lower = { inherit: plantedKeys };
    const forgedText = `${JSON.stringify(forgedChain, null, 2)}\n`;
    const read = ingest(JSON.parse(forgedText), { name: 'static_probe', art: 'none', source: 'skeleton.json', version: packageVersion() });
    const specDir = join(packDir, 'S');
    mkdirSync(specDir, { recursive: true });
    writeFileSync(join(specDir, 'rig.json'), `${JSON.stringify(read.rig, null, 2)}\n`);
    writeFileSync(join(specDir, 'motion.json'), `${JSON.stringify(read.motion, null, 2)}\n`);
    let rebuiltText: string | null = null;
    let rebuildRefusal = '';
    try {
      rebuiltText = compile({
        rigPath: join(specDir, 'rig.json'),
        motionPath: join(specDir, 'motion.json'),
        outDir: join(packDir, 'B'),
        atlasInPath: join(packDir, 'skeleton.atlas'),
      }).skeletonText;
    } catch (err) {
      rebuildRefusal = (err as Error).message;
    }
    const carriedTrack = ((read.motion as unknown as { animations: Record<string, { tracks: Array<Record<string, unknown>> }> }).animations.swap?.tracks ?? []).find(
      (track) => track.bone === 'lower' && track.property === 'inherit',
    );
    const blockers = read.findings.filter((f) => f.kind === 'blocker');
    const tripProbes = [
      ...blockers.map((f) => `ingest recorded a blocker: ${f.code}: ${f.where} — ${f.detail}`),
      ...(carriedTrack === undefined ? ['the written motion spec has no inherit track on bone "lower"'] : []),
      ...(rebuiltText === null ? [`the decompiled specs did not build: ${rebuildRefusal}`] : []),
      ...(rebuiltText !== null && rebuiltText !== forgedText
        ? [`the rebuild differs from the file it was read from at ${differingJsonPaths(JSON.parse(forgedText), JSON.parse(rebuiltText)).join('; ')}`]
        : []),
      ...(plainChain.skeletonText === forgedText ? ['the planted file is the unplanted one, so this measured nothing'] : []),
    ];
    const tripHeld = tripProbes.length === 0;
    say(
      'IG63_A_FILE_KEYING_A_BONES_INHERIT_MODE_INGESTS_AND_REBUILDS_BYTE_FOR_BYTE',
      tripHeld,
      probeDetail(
        tripHeld,
        tripProbes,
        `an inherit timeline of ${plantedKeys.length} key(s) written into a built chain: ${blockers.length} blocker(s), ` +
          `carried as ${JSON.stringify(carriedTrack?.keys ?? null)}, and the rebuild is the file it was read from ` +
          `(${forgedText.length} B identical)`,
        (count) => `${count} thing(s) the round trip did not do:`,
      ),
      'issue #733: the one rig of the exam that keyed `inherit` ingested to one blocker, `BONE_TIMELINE`, and its ' +
        'rebuild played nothing there. The contract `ingest` states is byte identity, so the plant is written into ' +
        'the FILE rather than into a spec — a spec-side plant would have been built by the same compiler it checks',
    );

    // IG64 — no bone timeline the format has is one the motion spec lacks, on
    // either side of the tool, and neither side has one the format lacks.
    const catalogue = Object.keys(CHANNELS_BY_KIND.bone);
    const carried = [...INGEST_VOCABULARY.boneTracks];
    writeFileSync(
      chainMotion,
      `${JSON.stringify({ ...inheritChainMotion(null), animations: { swap: { duration: 1, loop: false, tracks: [{ bone: 'lower', property: 'wobble', keys: [{ t: 0, v: [0] }] }] } } }, null, 2)}\n`,
    );
    let listed = '';
    try {
      compile({ rigPath: chainDirs.rigPath, motionPath: chainMotion, outDir: chainDirs.outDir, imagesDir: chainDirs.dir });
    } catch (err) {
      listed = /\(it has: ([^)]*)\)/.exec((err as Error).message)?.[1] ?? '';
    }
    const compiled = listed.split(/,\s*/).filter(Boolean);
    const sides: Array<[string, string[]]> = [
      ['the compiler (the list its refusal prints)', compiled],
      ["ingest (`INGEST_VOCABULARY.boneTracks`)", carried],
    ];
    const vocabularyProbes = [
      ...sides.flatMap(([side, names]) => [
        ...catalogue.filter((name) => !names.includes(name)).map((name) => `${side} has no track for the format's bone timeline "${name}"`),
        ...names.filter((name) => !catalogue.includes(name)).map((name) => `${side} names "${name}", which the format's catalogue does not have`),
      ]),
      ...floorProbes([[compiled.length, 1, `${compiled.length} name(s) read off the compiler's refusal`]], 'a refusal the reader could not parse would make every clause above vacuous'),
    ];
    const vocabularyHeld = vocabularyProbes.length === 0;
    say(
      'IG64_EVERY_BONE_TIMELINE_THE_FORMAT_HAS_IS_A_TRACK_ON_BOTH_SIDES_OF_THE_TOOL',
      vocabularyHeld,
      probeDetail(
        vocabularyHeld,
        vocabularyProbes,
        `the format's bone catalogue (\`CHANNELS_BY_KIND.bone\` in src/timelines.ts) is [${catalogue.join(', ')}]; the ` +
          `compiler prints the same ${compiled.length} and ingest carries the same ${carried.length}, so the ` +
          '`BONE_TIMELINE` blocker is left with no timeline the runtime plays',
        (count) => `${count} name(s) the three lists disagree on:`,
      ),
      'the blocker\'s sentence names what the spec HAS, and it could name all of them while the format still had ' +
        'one more — which is exactly where it stood with `inherit`. The catalogue is the validator\'s, read off ' +
        '`SkeletonJson`\'s own switch, and it is compared against both halves of the tool rather than against a ' +
        'number, so the next timeline 4.x adds turns this red on whichever side forgot it',
    );
  }

  // --- IG65–IG67: a numbered series and the track that steps it (issue #729) --
  //
  // On the branch point the forged file below ingested to two blockers,
  // `ATTACHMENT_SEQUENCE` and `ATTACHMENT_TIMELINE`, and exited 1: the rebuild
  // drew the one region `path` names — which the atlas does not have — and
  // played nothing. What changed is that both are the ordinary carrying path;
  // IG67 is what says the two codes are still reachable, and by what.
  {
    const seriesIngest = { name: 'series_probe', art: 'loose' as const, source: 'skeleton.json', version: '0' };
    const seriesKeys = [{ t: 0, mode: 'loop', delay: 0.1 }, { t: 0.5, mode: 'pingpong', index: 1, delay: 0.1 }];
    const probe = writeSeriesProbe({ x: 3 }, seriesKeys);
    const source = buildSeriesProbe(probe).built;
    const read = source === null ? null : ingest(JSON.parse(source.skeletonText), seriesIngest);
    const rigEntry = (read?.rig as unknown as { skins?: Record<string, Record<string, Record<string, Record<string, unknown>>>> } | undefined)?.skins?.default?.glint?.glint;
    const motionTrack = (read?.motion as unknown as { animations?: Record<string, { sequence?: unknown[] }> } | undefined)?.animations?.spark?.sequence;
    const blocked = (read?.findings ?? []).filter((f) => f.code === 'ATTACHMENT_SEQUENCE' || f.code === 'ATTACHMENT_TIMELINE');
    const carriedProbes = [
      ...(source === null ? ['the series probe did not compile, so nothing was ingested'] : []),
      ...blocked.map((f) => `${f.kind} ${f.code} @ ${f.where}: ${f.detail}`),
      // As the FILE states them, and the file is the build's: it leaves out the
      // block's `start: 1` and the second key's `delay` (the first key's, the
      // parser's `lastDelay`) because the 4.3 parser reads both the same way
      // without them (issue #716) — so neither is in the specs either.
      ...(JSON.stringify(rigEntry) === JSON.stringify({ path: 'glint_', width: 16, height: 16, x: 3, sequence: { count: SERIES_COUNT, digits: 4 } })
        ? []
        : [`the rig spec's entry is ${JSON.stringify(rigEntry)}`]),
      ...(JSON.stringify(motionTrack) ===
      JSON.stringify([{ slot: 'glint', attachment: 'glint', keys: [seriesKeys[0], { t: 0.5, mode: 'pingpong', index: 1 }] }])
        ? []
        : [`the motion spec's sequence family is ${JSON.stringify(motionTrack)}`]),
    ];
    const carriedHeld = carriedProbes.length === 0;
    say(
      'IG65_A_SEQUENCE_BLOCK_AND_ITS_TIMELINE_ARE_CARRIED_AS_THE_FILE_STATES_THEM_WITH_NO_IMAGE',
      carriedHeld,
      probeDetail(
        carriedHeld,
        carriedProbes,
        `rig spec: ${JSON.stringify(rigEntry)}; motion spec: ${JSON.stringify(motionTrack)}; ` +
          `${read?.findings.length ?? 0} finding(s), none of them ATTACHMENT_SEQUENCE or ATTACHMENT_TIMELINE`,
        (count) => `${count} thing(s) the carry did not do:`,
      ),
      'no `image` on a loose route is the half a copy of the region branch would get wrong: `carryArt` names the ' +
        'PNG after the region the attachment resolves, and a series resolves `count` regions — `glint_.png` is a ' +
        'file nobody has, and the rig spec refuses an image beside a sequence by name. Each key field is carried ' +
        'only where the file wrote it, because each has a parser default the rebuild must not restate',
    );

    let rebuilt: string | null = null;
    let rebuildRefusal = '';
    let rebuildFailures: string[] = [];
    if (read !== null && source !== null) {
      const specDir = join(probe.dirs.dir, 'S');
      mkdirSync(specDir, { recursive: true });
      writeFileSync(join(specDir, 'rig.json'), `${JSON.stringify(read.rig, null, 2)}\n`);
      writeFileSync(join(specDir, 'motion.json'), `${JSON.stringify(read.motion, null, 2)}\n`);
      try {
        const outDir = join(probe.dirs.dir, 'B');
        const built = compile({ rigPath: join(specDir, 'rig.json'), motionPath: join(specDir, 'motion.json'), outDir, imagesDir: probe.dirs.dir });
        rebuilt = built.skeletonText;
        rebuildFailures = validate({
          skeletonText: built.skeletonText,
          atlasText: built.atlasText,
          atlasDir: outDir,
          declaredDurations: built.declaredDurations,
          modelText: modelDocument(built.model, built.skeletonText, built.atlasText),
          rig: built.rig,
          profile: 'spine',
        }).failures.map((f) => `${f.assertion}: ${f.detail}`);
      } catch (err) {
        rebuildRefusal = (err as Error).message;
      }
    }
    const tripProbes = [
      ...(rebuildRefusal ? [`the rebuild was refused: ${rebuildRefusal}`] : []),
      ...(rebuilt === null || source === null || rebuilt === source.skeletonText
        ? []
        : [`the rebuild differs at ${differingJsonPaths(JSON.parse(source.skeletonText), JSON.parse(rebuilt)).join('; ')}`]),
      ...rebuildFailures.map((failure) => `the rebuild is refused at the gate: ${failure}`),
      ...(rebuilt === null && !rebuildRefusal ? ['nothing was rebuilt'] : []),
    ];
    const tripHeld = tripProbes.length === 0;
    say(
      'IG66_A_SERIES_REBUILDS_FROM_WHAT_INGEST_READ_BYTE_FOR_BYTE_AND_GATES_GREEN',
      tripHeld,
      probeDetail(
        tripHeld,
        tripProbes,
        `${source?.skeletonText.length ?? 0} B out, ingested, rebuilt from the loose frames: byte for byte, 0 gate failure(s)`,
        (count) => `${count} thing(s) the round trip did not do:`,
      ),
      'the contract `IG00` holds every other rig to, on the construct this landing adds — and `IG00[overlay_probe]` ' +
        'is the same claim over `--atlas-in`, since that fixture carries the series too. Loose here, because the ' +
        'loose route is the one where a frame has to be FOUND by its name rather than handed over by a pack',
    );

    type Tree = { [key: string]: Tree } & Record<string, unknown>;
    const planted = JSON.parse(source?.skeletonText ?? '{}') as Tree & { skins?: Tree[] };
    const plantedBlock = planted.skins?.[0]?.attachments?.glint?.glint?.sequence;
    if (plantedBlock !== undefined) delete plantedBlock.count;
    const perAttachment = planted.animations?.spark?.attachments?.default?.glint?.glint;
    if (perAttachment !== undefined) perAttachment.sequnce = perAttachment.sequence;
    const plantedRead = source === null ? null : ingest(planted, seriesIngest);
    const sequenceBlock = plantedRead?.findings.find((f) => f.code === 'ATTACHMENT_SEQUENCE');
    const timelineBlock = plantedRead?.findings.find((f) => f.code === 'ATTACHMENT_TIMELINE');
    const reachProbes = [
      ...(sequenceBlock?.kind === 'blocker' && sequenceBlock.detail.includes('states no `count`, and `readSequence` reads 0')
        ? []
        : [`a block with no count: ${sequenceBlock ? `${sequenceBlock.kind} ${sequenceBlock.detail}` : 'no ATTACHMENT_SEQUENCE'}`]),
      ...(timelineBlock?.kind === 'blocker' &&
      timelineBlock.detail.includes('timeline "sequnce" is not an attachment timeline the format has')
        ? []
        : [`a timeline called "sequnce": ${timelineBlock ? `${timelineBlock.kind} ${timelineBlock.detail}` : 'no ATTACHMENT_TIMELINE'}`]),
    ];
    const reachHeld = reachProbes.length === 0;
    say(
      'IG67_BOTH_CODES_ARE_STILL_REACHED_BY_A_FILE_THE_RUNTIME_READS_AS_SOMETHING_ELSE',
      reachHeld,
      probeDetail(
        reachHeld,
        reachProbes,
        `${sequenceBlock?.code}: ${sequenceBlock?.detail}\n          ${timelineBlock?.code}: ${timelineBlock?.detail}`,
        (count) => `${count} code(s) that went unreached or unexplained:`,
      ),
      'retiring a code is a claim that nothing reaches it, and both are still reached — by measurement, not by ' +
        'keeping them: a block with no `count` loads a series of no region (`readSequence` reads 0), and ' +
        '`readAnimation` tests an attachment timeline for "deform" and "sequence" and ignores every other name, so ' +
        'a misspelt one plays nothing in any player. Each detail says which of those it is',
    );
  }


  // --- IG71: a stageless skeleton comes back byte for byte (issue #714) -----
  //
  // What IG06 records about the absence is only worth having if the rebuild is
  // the file that was read. The exam's byte round-trip subject was 0 of 42 on
  // this alone, so the equality is measured here on the shape it counted — a
  // header with none of the four fields — and `diff` is asked the question the
  // card put to it: both sides absent is agreement, `bounds_present` 1/1, and
  // `bounds_box` has no two boxes to compare.
  {
    const probe = candidates.find((c) => c.name === 'ingest_probe')!;
    const root = buildRootFor(probe.home, 'rigc-ingest-stageless-');
    const dirA = join(root, 'A');
    const dirB = join(root, 'B');
    for (const dir of [dirA, dirB]) mkdirSync(dir, { recursive: true });
    const built = compile({
      rigPath: probe.rigPath,
      motionPath: probe.motionPath,
      outDir: dirA,
      manifestPath: probe.manifestPath,
      imagesDir: probe.imagesDir,
    });
    writeFileSync(join(dirA, 'skeleton.atlas'), built.atlasText);
    const sourceText = withoutStageBox(built.skeletonText);
    const read = ingest(JSON.parse(sourceText) as Record<string, unknown>, {
      name: 'p',
      art: 'none',
      source: 's.json',
      version: '0',
    });
    writeFileSync(join(root, 'rig.json'), `${JSON.stringify(read.rig, null, 2)}\n`);
    writeFileSync(join(root, 'motion.json'), `${JSON.stringify(read.motion, null, 2)}\n`);
    let rebuilt: CompileResult | null = null;
    let refusedWith = '';
    try {
      rebuilt = compile({
        rigPath: join(root, 'rig.json'),
        motionPath: join(root, 'motion.json'),
        outDir: dirB,
        atlasInPath: join(dirA, 'skeleton.atlas'),
      });
    } catch (err) {
      refusedWith = err instanceof Error ? err.message : String(err);
    }
    const rebuiltGate =
      rebuilt === null
        ? null
        : validate({
            skeletonText: rebuilt.skeletonText,
            atlasText: rebuilt.atlasText,
            atlasDir: dirA,
            declaredDurations: rebuilt.declaredDurations,
            modelText: threadedModel(rebuilt, rebuilt.atlasText),
            rig: rebuilt.rig,
            // The probe is a validity probe — dark colours, a clipping
            // attachment — so the renderer's rulebook refuses it staged or not;
            // A14's SKIP on a stageless build is S36's measurement.
            profile: 'spine',
          });
    // The probe is a coverage probe that no suite gates, so the rebuild is held
    // to the verdicts of the STAGED source it came from rather than to green:
    // taking the stage off may move no assertion either way.
    const stagedGate = validate({
      skeletonText: built.skeletonText,
      atlasText: built.atlasText,
      atlasDir: dirA,
      declaredDurations: built.declaredDurations,
      modelText: threadedModel(built, built.atlasText),
      rig: built.rig,
      profile: 'spine',
    });
    const verdictsOf = (gate: ReturnType<typeof validate>): string =>
      JSON.stringify({
        passed: [...gate.passed].sort(),
        failed: gate.failures.map((f) => `${f.assertion} ${f.detail}`).sort(),
        skipped: gate.skipped.map((sk) => sk.assertion).sort(),
      });
    const report = rebuilt === null ? null : diffSkeletons(JSON.parse(sourceText), JSON.parse(rebuilt.skeletonText));
    const present = report?.header.measures.find((m) => m.id === 'skeleton.bounds_present');
    const box = report?.header.measures.find((m) => m.id === 'skeleton.bounds_box');
    const blockers = read.findings.filter((f) => f.kind === 'blocker');
    const tripProbes = [
      ...(stageFieldsOf(built.skeletonText).length === 4
        ? []
        : ['the probe\'s own build declares no full stage, so taking it off tests nothing']),
      ...blockers.map((f) => `ingest recorded a blocker: ${f.code} — ${f.detail.slice(0, 120)}`),
      ...(rebuilt === null ? [`the specs ingest wrote were refused by build: ${refusedWith.slice(0, 200)}`] : []),
      ...(rebuilt !== null && rebuilt.skeletonText !== sourceText
        ? ['the rebuild is not the stageless source byte for byte']
        : []),
      ...(rebuiltGate === null || verdictsOf(rebuiltGate) === verdictsOf(stagedGate)
        ? []
        : ['the rebuild\'s verdicts differ from the staged source\'s, so the absence moved an assertion']),
      ...(report === null || (present?.matched === 1 && present.total === 1)
        ? []
        : [`bounds_present read ${present ? `${present.matched}/${present.total}` : 'nothing'}, not 1/1`]),
      ...(report === null || box?.total === 0 ? [] : [`bounds_box read ${box ? `${box.matched}/${box.total}` : 'nothing'}, not 0/0`]),
    ];
    const tripHeld = tripProbes.length === 0;
    say(
      'IG71_A_STAGELESS_SKELETON_INGESTS_WITH_NO_BLOCKER_AND_REBUILDS_BYTE_FOR_BYTE',
      tripHeld,
      probeDetail(
        tripHeld,
        tripProbes,
        `ingest_probe's build with x/y/width/height taken off: ${read.findings.length} finding(s), 0 blockers; ` +
          `build(ingest(A)) === A over ${sourceText.length} bytes; under spine the rebuild's ${rebuiltGate?.passed.length ?? 0} ` +
          `pass(es), ${rebuiltGate?.failures.length ?? 0} failure(s) and ${rebuiltGate?.skipped.length ?? 0} skip(s) are the ` +
          `staged source's own; diff reads bounds_present ${present?.matched}/${present?.total} ` +
          `and bounds_box ${box?.matched}/${box?.total} — ${box?.note ?? 'no note'}`,
        (count) => `${count} thing(s) the stageless round trip did not do:`,
      ),
      'issue #714: every production export of one corpus declares no stage, so a round trip that needed a caller\'s ' +
        'box was a round trip that could only succeed by inventing one. Byte identity is the claim because it is ' +
        'the only one strong enough — a rebuild with a plausible stage would pass every figure a rung reads',
    );
  }

  // --- IG72: the coverage probe's own build is green (issue #771) -----------
  //
  // Every other suite that builds a probe gates it; this one round-tripped
  // `ingest_probe` for months with no suite asking whether its OWN build passed,
  // and it did not — `A45` refused its `alpha` key at 0.2, a false refusal of
  // the gate's (S91). IG71 found it only because it held a rebuild to the
  // source's verdicts, and a failure present on both sides agrees with itself.
  // So the probe is held to green under the profile it targets, and the
  // renderer profile's refusals are stated rather than tolerated: each has to
  // be a rule `spine` does not run, read off `profileSkipped` rather than listed.
  {
    const probe = candidates.find((c) => c.name === 'ingest_probe')!;
    const outDir = buildRootFor(probe.home, 'rigc-ingest-own-');
    const built = compile({
      rigPath: probe.rigPath,
      motionPath: probe.motionPath,
      outDir,
      manifestPath: probe.manifestPath,
      imagesDir: probe.imagesDir,
    });
    const gateUnder = (profile: ValidateProfile): ReturnType<typeof validate> =>
      validate({
        skeletonText: built.skeletonText,
        atlasText: built.atlasText,
        atlasDir: outDir,
        declaredDurations: built.declaredDurations,
        modelText: threadedModel(built, built.atlasText),
        rig: built.rig,
        profile,
      });
    const own = gateUnder('spine');
    const renderer = gateUnder('rig-play');
    const policy = new Set(own.profileSkipped.filter((p) => p.kind === 'renderer').map((p) => p.assertion));
    const refusedBy = [...new Set(renderer.failures.map((f) => f.assertion))];
    const ownProbes = [
      ...own.failures.map((f) => `under spine ${f.assertion}: ${f.detail.slice(0, 200)}`),
      ...renderer.failures
        .filter((f) => !policy.has(f.assertion))
        .map((f) => `under rig-play ${f.assertion}, which is not a renderer rule: ${f.detail.slice(0, 200)}`),
    ];
    const ownHeld = ownProbes.length === 0;
    say(
      'IG72_THE_COVERAGE_PROBES_OWN_BUILD_IS_GREEN_UNDER_SPINE_AND_REFUSED_ONLY_BY_RENDERER_RULES',
      ownHeld,
      probeDetail(
        ownHeld,
        ownProbes,
        `ingest_probe's build: under spine ${own.passed.length} pass(es), 0 failures, ${own.skipped.length} skip(s); ` +
          `under rig-play refused by [${refusedBy.join(', ')}] only, each a renderer rule spine does not run`,
        (count) => `${count} refusal(s) of the coverage probe's own build:`,
      ),
      'issue #771: every probe the selftest builds is gated green by the profile it targets, or the suite says why ' +
        'not. This one carries a dark colour and a clipping attachment on purpose — the coverage it exists for — so ' +
        'the renderer\'s rulebook refuses its dark colour by design (A12; the clip was refused as well until issue ' +
        '#1404 retired A11), and that is the one refusal it may carry',
    );
  }

  // --- IG73-IG75: the corpus rebuild read as TEXT (issue #716) --------------
  //
  // IG16 reads the rebuild through `diff`, which compares values within a
  // tolerance; this reads the two files as text, in canonical form —
  // `JSON.stringify(JSON.parse(text), null, 2)` of each, which keeps every number
  // as parsed, every key in its order and every omitted key omitted, and drops
  // only whitespace and exponent spelling. Whitespace is an export setting (the
  // examples are tab-indented; a command-line export of the same editor is one
  // line), so it is not a property of the rig and not compared.
  //
  //   IG73  every number        the rebuild spells each one as its source does
  //   IG74  every key time      #99's side of the same rule, counted apart
  //   IG75  everything else     what still differs is one of the kinds #716's
  //                             later tranches own, counted by kind
  if (corpus.length === 0) {
    console.log(`  SKIP  IG73–IG75 did not run: no editor export under ${INGEST_CORPUS_ROOT}.`);
  } else {
    /** Every number of `source`, each against what `rebuild` holds at the same path. */
    const numberPairs = (source: unknown, rebuild: unknown, path: string, out: Array<{ path: string; a: number; b: unknown }>): void => {
      if (typeof source === 'number') {
        out.push({ path, a: source, b: rebuild });
        return;
      }
      if (Array.isArray(source)) {
        source.forEach((v, i) => numberPairs(v, Array.isArray(rebuild) ? rebuild[i] : undefined, `${path}[${i}]`, out));
        return;
      }
      if (source !== null && typeof source === 'object') {
        const other = rebuild !== null && typeof rebuild === 'object' && !Array.isArray(rebuild) ? (rebuild as Record<string, unknown>) : {};
        for (const [k, v] of Object.entries(source as Record<string, unknown>)) numberPairs(v, other[k], `${path}.${k}`, out);
      }
    };
    const spelled = (n: unknown): string => (typeof n === 'number' ? JSON.stringify(n) : `(${n === undefined ? 'absent' : typeof n})`);
    const rows = corpusRebuilds.map((r) => {
      const source = JSON.parse(r.sourceText) as unknown;
      const rebuild = JSON.parse(r.skeletonText) as unknown;
      const pairs: Array<{ path: string; a: number; b: unknown }> = [];
      numberPairs(source, rebuild, '', pairs);
      const times = pairs.filter((p) => p.path.startsWith('.animations.') && p.path.endsWith('.time'));
      return {
        label: r.label,
        source,
        rebuild,
        pairs,
        differing: pairs.filter((p) => spelled(p.a) !== spelled(p.b)),
        times,
        timesMoved: times.filter((p) => spelled(p.a) !== spelled(p.b)),
      };
    });
    const numbersTotal = rows.reduce((n, r) => n + r.pairs.length, 0);
    const numbersMoved = rows.flatMap((r) => r.differing.map((p) => `${r.label}${p.path}: ${spelled(p.a)} vs ${spelled(p.b)}`));
    const numberProbes = [
      ...(rows.length === corpus.length ? [] : [`${corpus.length - rows.length} export(s) did not rebuild, so their numbers were never read`]),
      ...(numbersTotal > 0 ? [] : ['the corpus carried no number at all, so this measured nothing']),
      ...numbersMoved.slice(0, 12),
      ...(numbersMoved.length > 12 ? [`…and ${numbersMoved.length - 12} more`] : []),
    ];
    const numbersHeld = numberProbes.length === 0;
    say(
      'IG73_EVERY_NUMBER_AN_EDITOR_EXPORT_CARRIES_IS_SPELLED_BY_ITS_REBUILD_AS_THE_EXPORT_SPELLS_IT',
      numbersHeld,
      probeDetail(
        numbersHeld,
        numberProbes,
        `${numbersTotal} number(s) over ${rows.length} export(s), each paired with the rebuild's number at the same ` +
          `path and each spelled alike in canonical form: ` +
          rows.map((r) => `${r.label.slice(r.label.indexOf('/') + 1)} ${r.pairs.length}`).join(' · '),
        () => `${numbersMoved.length} of ${numbersTotal} number(s) the rebuild spells differently from the export (canonical form):`,
      ),
      'issue #716: the editor writes each number as the shortest decimal naming its float32, and a rebuild that wrote ' +
        'six fixed decimals rewrote every number with more digits — a loss of up to 7e-7 per value with no LOSS line, ' +
        'so `ingest -> build -> ingest` did not have to be a fixed point, and A18, whose two compiles round alike, ' +
        'could not say so. A number the rebuild does not carry at the same path is counted here too: a pairing that ' +
        'skipped it would call a dropped value agreement',
    );

    const timesTotal = rows.reduce((n, r) => n + r.times.length, 0);
    const timesMoved = rows.flatMap((r) => r.timesMoved.map((p) => `${r.label}${p.path}: ${spelled(p.a)} vs ${spelled(p.b)}`));
    const timeProbes = [
      ...(timesTotal > 0 ? [] : ['the corpus carried no key time, so this measured nothing']),
      ...timesMoved.slice(0, 12),
      ...(timesMoved.length > 12 ? [`…and ${timesMoved.length - 12} more`] : []),
    ];
    const timesHeld = timeProbes.length === 0;
    say(
      'IG74_EVERY_KEY_TIME_AN_EDITOR_EXPORT_CARRIES_IS_EMITTED_UNCHANGED',
      timesHeld,
      probeDetail(
        timesHeld,
        timeProbes,
        `${timesTotal} key time(s) over ${rows.length} export(s), every one written back as the export wrote it`,
        () => `${timesMoved.length} of ${timesTotal} key time(s) the rebuild moved:`,
      ),
      'counted apart from IG73 because key times have a quantiser of their own (#99): a time is never stored later ' +
        'than the author meant, and a time the editor wrote already names a float, so that rule and byte identity ' +
        'agree on every carried time — this is the measurement of that, and K07 the probe',
    );

    // IG75 — what still differs, by kind. Each kind is taken off both sides —
    // the header's declared exceptions, keys the rebuild writes and the export
    // omits, and key order — and what is left must be the same text. So a
    // difference of any other kind is red by name, and the counts are the
    // measured line #716's tranches drove to zero.
    //
    // ⭐ The exceptions are derived, not listed: the header keys the editor
    // writes (`EDITOR_KEY_ORDER.header`, read off the twelve exports) that the
    // rig spec has no field for (`RIG_KEYS.RigSkeletonHeader`) — `hash`, the
    // editor's project hash, and `spine`, the runtime's version by design.
    // `audio` left this list when the rig spec gained the field (tranche 3).
    const headerExceptions = EDITOR_KEY_ORDER.header.filter((k) => !(RIG_KEYS.RigSkeletonHeader as readonly string[]).includes(k));
    const kinds = new Map<string, number>();
    const tally = (kind: string): void => {
      kinds.set(kind, (kinds.get(kind) ?? 0) + 1);
    };
    const strip = (source: unknown, rebuild: unknown, path: string): [unknown, unknown] => {
      if (Array.isArray(source) && Array.isArray(rebuild)) {
        const pairs = source.map((v, i) => strip(v, rebuild[i], `${path}[${i}]`));
        return [pairs.map((p) => p[0]), [...pairs.map((p) => p[1]), ...rebuild.slice(source.length)]];
      }
      const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);
      if (!isRecord(source) || !isRecord(rebuild)) return [source, rebuild];
      const shared = Object.keys(source).filter((k) => k in rebuild);
      if (shared.join('\u0000') !== Object.keys(rebuild).filter((k) => k in source).join('\u0000')) tally('key order');
      const outA: Record<string, unknown> = {};
      const outB: Record<string, unknown> = {};
      for (const k of Object.keys(source).sort()) {
        if (path === '.skeleton' && headerExceptions.includes(k)) {
          tally(`header \`${k}\` — by design`);
          continue;
        }
        if (!(k in rebuild)) {
          outA[k] = source[k];
          continue;
        }
        [outA[k], outB[k]] = strip(source[k], rebuild[k], `${path}.${k}`);
      }
      for (const k of Object.keys(rebuild).sort()) {
        if (k in source || (path === '.skeleton' && headerExceptions.includes(k))) continue;
        tally(rebuild[k] === null ? `\`${k}: null\` written` : 'a key the export omits, written');
      }
      return [outA, outB];
    };
    const residue: string[] = [];
    for (const r of rows) {
      const [a, b] = strip(r.source, r.rebuild, '');
      const left = JSON.stringify(a, null, 2);
      const right = JSON.stringify(b, null, 2);
      if (left === right) continue;
      const at = [...left].findIndex((ch, i) => ch !== right[i]);
      residue.push(`${r.label}: the remainder differs at character ${at}: ${JSON.stringify(left.slice(Math.max(0, at - 40), at + 40))}`);
    }
    const kindsSaid = [...kinds].sort((x, y) => x[0].localeCompare(y[0])).map(([k, n]) => `${k} ${n}`).join(' · ');
    const kindProbes = [...(rows.length > 0 ? [] : ['no export rebuilt, so there was nothing to read']), ...residue];
    const kindsHeld = kindProbes.length === 0;
    say(
      'IG75_WHAT_STILL_DIFFERS_BETWEEN_AN_EXPORT_AND_ITS_REBUILD_IS_ONE_OF_THE_KINDS_ISSUE_716_NAMES',
      kindsHeld,
      probeDetail(
        kindsHeld,
        kindProbes,
        `over ${rows.length} export(s), with the header's declared exceptions, the keys only the rebuild writes and ` +
          `key order taken off both sides, every export and its rebuild are the same text — by kind: ${kindsSaid || 'none'}`,
        (n) => `${n} export(s) with a difference of no kind #716 names:`,
      ),
      'the rest of #716 is key order, restated defaults, `"name": null` and the header, and those are later ' +
        'tranches: this is their measured starting point, and the guarantee that no number hides among them. A ' +
        'difference of any other kind reaches the remainder and is red with the place it starts',
    );

    // --- IG76-IG78: key order, read against the exports (#716 tranche 2) ----
    //
    //   IG76  the rebuild       every object carries its shared keys in the
    //                           export's order — IG75's `key order` at zero
    //   IG77  the table         every export object is in its row's order and
    //                           every key it writes is in the row, so the
    //                           table is these files' own order
    //   IG78  the text          with only tranche 3's kinds taken off, each
    //                           rebuild is its export's canonical text, key
    //                           order INCLUDED (IG75 sorts it away)
    const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);
    const misordered: string[] = [];
    let pairedObjects = 0;
    for (const r of rows) {
      const kindAt = new Map<string, string>();
      forEachKindedObject(r.source, (kind, _object, path) => kindAt.set(path, kind));
      const walk = (a: unknown, b: unknown, path: string): void => {
        if (Array.isArray(a) && Array.isArray(b)) {
          a.forEach((v, i) => walk(v, b[i], `${path}[${i}]`));
          return;
        }
        if (!isRecord(a) || !isRecord(b)) return;
        pairedObjects++;
        const inA = Object.keys(a).filter((k) => k in b);
        const inB = Object.keys(b).filter((k) => k in a);
        if (inA.join('\u0000') !== inB.join('\u0000')) {
          misordered.push(`${r.label}${path} (${kindAt.get(path) ?? 'keyed by name'}): the export writes ${inA.join(', ')}, the rebuild ${inB.join(', ')}`);
        }
        for (const k of inA) walk(a[k], b[k], `${path}.${k}`);
      };
      walk(r.source, r.rebuild, '');
    }
    const orderProbes = [
      ...(rows.length > 0 && pairedObjects > 0 ? [] : ['no export rebuilt, so no object was paired']),
      ...misordered.slice(0, 12),
      ...(misordered.length > 12 ? [`…and ${misordered.length - 12} more`] : []),
    ];
    const orderHeld = orderProbes.length === 0;
    say(
      'IG76_EVERY_OBJECT_OF_AN_EXPORTS_REBUILD_CARRIES_ITS_KEYS_IN_THE_EXPORTS_ORDER',
      orderHeld,
      probeDetail(
        orderHeld,
        orderProbes,
        `${pairedObjects} object(s) over ${rows.length} export(s), paired by key name as IG75 pairs them, each with ` +
          'its shared keys in the order the export writes them',
        () => `${misordered.length} object(s) of a rebuild whose keys come in another order than the export's:`,
      ),
      'issue #716 tranche 2: the editor writes a fixed field order per kind of object and rigc wrote its own, so ' +
        '280 objects of the twelve rebuilds — bones, slots, regions, the three constraint types, the top level and ' +
        'the slot keys of 11 skins — were the export\'s values in another text. This is the count IG75 tallied as ' +
        '`key order`, driven to zero and named per object if it comes back',
    );

    const exportReadings = rows.map((r) => ({ label: r.label, reading: keyOrderReading(r.source, EDITOR_KEY_ORDER) }));
    const exportObjects = exportReadings.reduce((n, r) => n + [...r.reading.named.values()].reduce((s, v) => s + v, 0), 0);
    const contradicting = exportReadings.flatMap((r) => r.reading.faults.map((fault) => `${r.label}${fault}`));
    const unlisted = new Map<string, Set<string>>();
    const rowless = new Map<string, { objects: number; widest: number }>();
    for (const r of rows) {
      forEachKindedObject(r.source, (kind, object) => {
        const row = EDITOR_KEY_ORDER[kind];
        const keys = Object.keys(object);
        if (row === undefined) {
          const seen = rowless.get(kind) ?? { objects: 0, widest: 0 };
          seen.objects++;
          seen.widest = Math.max(seen.widest, keys.length);
          rowless.set(kind, seen);
          return;
        }
        for (const key of keys) {
          if (row.includes(key)) continue;
          const set = unlisted.get(kind) ?? new Set<string>();
          set.add(key);
          unlisted.set(kind, set);
        }
      });
    }
    // The plant: the first row the exports order two keys of, reversed. The
    // reading of the SAME files must name that kind on every object it orders.
    const plantKind = Object.keys(EDITOR_KEY_ORDER).find((kind) => exportReadings.some((r) => (r.reading.orderedByKind.get(kind) ?? 0) > 0));
    let plantSaid = '';
    const tableProbes = [
      ...(exportObjects > 0 ? [] : ['the exports carry no object of any kind the table has a row for']),
      ...contradicting.slice(0, 12),
      ...(contradicting.length > 12 ? [`…and ${contradicting.length - 12} more`] : []),
      ...[...unlisted].map(([kind, keys]) => `the exports write "${kind}" keys its row does not list: ${[...keys].join(', ')}`),
      ...[...rowless]
        .filter(([, seen]) => seen.widest > 1)
        .map(([kind, seen]) => `the exports write "${kind}" with up to ${seen.widest} keys and the table has no row for it`),
    ];
    if (plantKind === undefined) tableProbes.push('no row orders two keys of any export object, so nothing was planted');
    else {
      const planted: KeyOrderTable = { ...EDITOR_KEY_ORDER, [plantKind]: [...EDITOR_KEY_ORDER[plantKind]].reverse() };
      const after = rows.flatMap((r) => keyOrderReading(r.source, planted).faults.map((fault) => `${r.label}${fault}`));
      const raised = raisedBy(after, { was: contradicting });
      const want = exportReadings.reduce((n, r) => n + (r.reading.orderedByKind.get(plantKind) ?? 0), 0);
      if (raised.length !== want || raised.some((fault) => !fault.includes(`: ${plantKind} keys `))) {
        tableProbes.push(`the "${plantKind}" row reversed raised ${raised.length} fault(s) over the ${want} export object(s) it orders`);
      } else plantSaid = `the "${plantKind}" row reversed is named on all ${want} export object(s) it orders`;
    }
    const tableHeld = tableProbes.length === 0;
    say(
      'IG77_THE_KEY_ORDER_TABLE_IS_THE_ORDER_EVERY_EDITOR_EXPORT_WRITES_ITS_OBJECTS_IN',
      tableHeld,
      probeDetail(
        tableHeld,
        tableProbes,
        `${exportObjects} object(s) of ${new Set(exportReadings.flatMap((r) => [...r.reading.named.keys()])).size} row ` +
          `kind(s) over ${rows.length} export(s), each in its row's order and every key they write in its row; ` +
          `kinds the exports write with no row, none with two keys: ` +
          `${[...rowless].map(([kind, seen]) => `${kind} ${seen.objects}`).join(' · ') || 'none'} — and ${plantSaid}`,
        () =>
          `the table is not these exports' order — ${contradicting.length} export object(s) out of their row's order, ` +
          `${unlisted.size} kind(s) with keys their row does not list:`,
      ),
      'the table is read off these files, not off memory of the editor, so this is the table\'s own oracle: an ' +
        'export that wrote a kind in another order, or a key its row does not list, would make the row a guess. ' +
        'S98 cannot see that — it holds the build to the table, and a wrong row is emitted consistently',
    );

    // IG78 — the text. IG75 compares its remainder with every object's keys
    // SORTED, so key order is invisible to it; this takes off only what the
    // third tranche owns and compares what is left as it stands.
    const withoutLaterTranches = (source: unknown, rebuild: unknown, path: string): [unknown, unknown] => {
      if (Array.isArray(source) && Array.isArray(rebuild)) {
        const pairs = source.map((v, i) => withoutLaterTranches(v, rebuild[i], `${path}[${i}]`));
        return [pairs.map((p) => p[0]), [...pairs.map((p) => p[1]), ...rebuild.slice(source.length)]];
      }
      if (!isRecord(source) || !isRecord(rebuild)) return [source, rebuild];
      const header = path === '.skeleton';
      const outA: Record<string, unknown> = {};
      const outB: Record<string, unknown> = {};
      for (const k of Object.keys(source)) {
        if (header && headerExceptions.includes(k)) continue;
        if (k in rebuild) [outA[k]] = withoutLaterTranches(source[k], rebuild[k], `${path}.${k}`);
        else outA[k] = source[k];
      }
      for (const k of Object.keys(rebuild)) {
        if (!(k in source) || (header && headerExceptions.includes(k))) continue;
        [, outB[k]] = withoutLaterTranches(source[k], rebuild[k], `${path}.${k}`);
      }
      return [outA, outB];
    };
    const textResidue: string[] = [];
    for (const r of rows) {
      const [a, b] = withoutLaterTranches(r.source, r.rebuild, '');
      const left = JSON.stringify(a, null, 2);
      const right = JSON.stringify(b, null, 2);
      if (left === right) continue;
      const at = [...left].findIndex((ch, i) => ch !== right[i]);
      textResidue.push(`${r.label}: differs at character ${at}: ${JSON.stringify(left.slice(Math.max(0, at - 40), at + 40))}`);
    }
    const textProbes = [...(rows.length > 0 ? [] : ['no export rebuilt, so there was no text to read']), ...textResidue];
    const textHeld = textProbes.length === 0;
    say(
      'IG78_WITH_ONLY_THE_THIRD_TRANCHES_KINDS_TAKEN_OFF_EVERY_REBUILD_IS_ITS_EXPORTS_CANONICAL_TEXT_KEY_ORDER_INCLUDED',
      textHeld,
      probeDetail(
        textHeld,
        textProbes,
        `${rows.length} export(s): with the header's declared exceptions and the keys only the rebuild writes taken off both ` +
          'sides and nothing re-sorted, each rebuild is the same canonical text as its export',
        (count) => `${count} export(s) whose rebuild is another text once the third tranche's kinds are gone:`,
      ),
      'the pass line #716 is working toward is the rebuild and the export identical in canonical form. After ' +
        'numbers (IG73) and key order (IG76), what stands between them is the restated defaults, `"name": null` and ' +
        'the header — tranche 3 — and this is where anything else would surface first, in the text rather than in ' +
        'a count',
    );

    // --- IG81-IG83: the restated defaults, read against the exports (#716 tranche 3)
    //
    //   IG81  the counts     IG75's restated keys and `"name": null` at zero,
    //                        its header kinds exactly the declared exceptions,
    //                        and ingest restating nothing on any export
    //   IG82  the table      every row of `PARSER_DEFAULTS` held by the parser
    //                        on an export object that reads it, or on an
    //                        in-tree one (S103) — a row held by neither is one
    //                        nothing has checked
    //   IG83  the text       each rebuild is its export's canonical text with
    //                        nothing taken off but the declared exceptions
    const restatedWritten = kinds.get('a key the export omits, written') ?? 0;
    const nullWritten = [...kinds].filter(([k]) => k.endsWith(': null` written')).reduce((n, [, c]) => n + c, 0);
    const headerKinds = [...kinds.keys()].filter((k) => k.startsWith('header ')).sort();
    const headerWanted = headerExceptions.map((k) => `header \`${k}\` — by design`).sort();
    const restatingFindings = rows.flatMap((r) =>
      (corpusRebuilds.find((c) => c.label === r.label)?.findings ?? [])
        .filter((code) => code === 'TIMELINE_KEY_RESTATED' || code === 'CONSTRAINT_KEY_RESTATED')
        .map((code) => `${r.label}: ingest reports ${code}`),
    );
    const countProbes = [
      ...(rows.length > 0 ? [] : ['no export rebuilt, so there was nothing to count']),
      ...(restatedWritten === 0 ? [] : [`${restatedWritten} key(s) the export omits are written by the rebuild`]),
      ...(nullWritten === 0 ? [] : [`${nullWritten} \`"name": null\` written by the rebuild`]),
      ...(headerKinds.join(',') === headerWanted.join(',')
        ? []
        : [`the header differs in ${headerKinds.join(', ') || 'nothing'}, where the declared exceptions are ${headerWanted.join(', ')}`]),
      ...restatingFindings.slice(0, 12),
    ];
    const countsHeld = countProbes.length === 0;
    say(
      'IG81_NO_REBUILD_WRITES_A_KEY_ITS_EXPORT_LEAVES_TO_THE_PARSER',
      countsHeld,
      probeDetail(
        countsHeld,
        countProbes,
        `over ${rows.length} export(s): 0 key(s) the export omits written, 0 \`"name": null\`, the header differing in ` +
          `${headerExceptions.map((k) => `\`${k}\``).join(' and ')} alone — the declared exceptions, by design — and no export ingested with a ` +
          'TIMELINE_KEY_RESTATED or CONSTRAINT_KEY_RESTATED line',
        (count) => `${count} thing(s) a rebuild still restates:`,
      ),
      'issue #716 tranche 3: the twelve rebuilds wrote 2,338 keys at the value the parser reads without them, and ' +
        '87 `"name": null`, and `ingest` said so on 341 value tracks and 20 constraint tracks. These are IG75\'s own ' +
        'counts at zero, and the ingest lines are the same fact said by the reader',
    );

    const exportBuilds: OmissionBuild[] = rows.flatMap((r) => {
      const held = corpusRebuilds.find((c) => c.label === r.label);
      return held === undefined ? [] : [{ label: r.label, skeletonText: held.sourceText, atlasText: held.packText }];
    });
    // Smallest first: the first object that reads a row decides it, and a small
    // export reaches it for the fewest loads.
    exportBuilds.sort((a, b) => a.skeletonText.length - b.skeletonText.length || a.label.localeCompare(b.label));
    const overExports = parserDefaultRowsHeld(exportBuilds, PARSER_DEFAULTS);
    const inTree = parserDefaultRowsHeld(omissionBuilds(), PARSER_DEFAULTS);
    const heldByNeither = (exports: typeof overExports, tree: typeof inTree): string[] =>
      exports.unreached.filter((name) => tree.unreached.includes(name)).map((name) => `${name}: no export and no in-tree object reads it`);
    const neither = heldByNeither(overExports, inTree);
    // The plant: a field the parser never reads, given a row. Loaded through the
    // parser it is unreached everywhere, and it must be named as held by neither.
    const PLANTED_FIELD = 'unreadField';
    const plantedTable: ParserDefaultTable = { ...PARSER_DEFAULTS, bone: { ...PARSER_DEFAULTS.bone, [PLANTED_FIELD]: 0 } };
    const plantName = `bone\u0000${PLANTED_FIELD}`;
    const plantedNeither = heldByNeither(parserDefaultRowsHeld(exportBuilds, plantedTable, [plantName]), parserDefaultRowsHeld(omissionBuilds(), plantedTable, [plantName]));
    const rowTableProbes = [
      ...(exportBuilds.length > 0 ? [] : ['no export rebuilt, so the parser was asked about nothing']),
      ...overExports.contradicted,
      ...neither,
      ...(plantedNeither.length === 1 && plantedNeither[0].startsWith(`bone.${PLANTED_FIELD}:`)
        ? []
        : [`a row for a field the parser never reads raised ${plantedNeither.length} held-by-neither line(s), not that one`]),
    ];
    const rowTableHeld = rowTableProbes.length === 0;
    say(
      'IG82_EVERY_ROW_OF_THE_DEFAULTS_TABLE_IS_WHAT_THE_PARSER_LOADS_ON_AN_EXPORT_OR_AN_IN_TREE_BUILD',
      rowTableHeld,
      probeDetail(
        rowTableHeld,
        rowTableProbes,
        `${overExports.verified.size} of ${overExports.total} row field(s) held on an export object that reads them, ` +
          `${inTree.verified.size} on an in-tree build (S103), ${overExports.total - neither.length} by one or the ` +
          `other and none by neither; a row given to \`bone.${PLANTED_FIELD}\` is named as held by neither`,
        (count) => `${count} row field(s) the parser contradicts, or that nothing loads:`,
      ),
      'the rows are the emitter\'s knowledge of the parser, and the exports are the one population here nobody in ' +
        'this repository wrote: a transform constraint and its keys, the physics keys and the draw-order and event ' +
        'keys reach no in-tree build at all, so this is the only place their rows are held',
    );

    // IG83 — the headline: nothing taken off but the declared exceptions.
    const firstDifference = (a: unknown, b: unknown, path: string): string | null => {
      if (Array.isArray(a) && Array.isArray(b)) {
        if (a.length !== b.length) return `${path}: ${a.length} entries vs ${b.length}`;
        for (let i = 0; i < a.length; i++) {
          const inner = firstDifference(a[i], b[i], `${path}[${i}]`);
          if (inner !== null) return inner;
        }
        return null;
      }
      if (isRecord(a) && isRecord(b)) {
        const ka = Object.keys(a);
        const kb = Object.keys(b);
        if (ka.join('\u0000') !== kb.join('\u0000')) return `${path}: keys ${ka.join(', ')} vs ${kb.join(', ')}`;
        for (const k of ka) {
          const inner = firstDifference(a[k], b[k], `${path}.${k}`);
          if (inner !== null) return inner;
        }
        return null;
      }
      return JSON.stringify(a) === JSON.stringify(b) ? null : `${path}: ${JSON.stringify(a)} vs ${JSON.stringify(b)}`;
    };
    const withoutExceptions = (text: string): Record<string, unknown> => {
      const parsed = JSON.parse(text) as Record<string, unknown>;
      if (isRecord(parsed.skeleton)) for (const k of headerExceptions) delete parsed.skeleton[k];
      return parsed;
    };
    const canonicalDifferences = (pairs: ReadonlyArray<{ label: string; source: string; rebuild: Record<string, unknown> }>): string[] =>
      pairs.flatMap(({ label, source, rebuild }) => {
        const a = withoutExceptions(source);
        if (JSON.stringify(a, null, 2) === JSON.stringify(rebuild, null, 2)) return [];
        return [`${label}: first differs at ${firstDifference(a, rebuild, '') ?? '(no path: the texts differ in spacing alone)'}`];
      });
    const pairs = rows.flatMap((r) => {
      const held = corpusRebuilds.find((c) => c.label === r.label);
      return held === undefined ? [] : [{ label: r.label, source: held.sourceText, rebuild: withoutExceptions(held.skeletonText) }];
    });
    const canonicalStanding = canonicalDifferences(pairs);
    // The plant: one default written back into the first rebuild — the first
    // object lacking a field its row gives a constant for, at that constant.
    let canonicalPlantSaid = '';
    const canonicalPlantProbes: string[] = [];
    const firstPair = pairs[0];
    if (firstPair !== undefined) {
      const rebuild = JSON.parse(JSON.stringify(firstPair.rebuild)) as Record<string, unknown>;
      let planted: string | null = null;
      forEachKindedObject(rebuild, (kind, object, path) => {
        if (planted !== null) return;
        for (const [field, rule] of Object.entries(PARSER_DEFAULTS[kind] ?? {})) {
          if (field in object || (rule !== null && typeof rule === 'object')) continue;
          object[field] = rule;
          planted = `${path}: keys`;
          return;
        }
      });
      const raised =
        planted === null
          ? []
          : raisedBy(canonicalDifferences([{ ...firstPair, rebuild }, ...pairs.slice(1)]), { was: canonicalStanding });
      if (planted === null) canonicalPlantProbes.push(`${firstPair.label}'s rebuild has no object to write a default back onto`);
      else if (raised.length !== 1 || !raised[0].startsWith(`${firstPair.label}: first differs at ${planted as string}`)) {
        canonicalPlantProbes.push(`one default written back into ${firstPair.label} raised ${raised.length} line(s), not that one`);
      } else canonicalPlantSaid = `one default written back is named: "${raised[0]}"`;
    }
    const canonicalProbes = [
      ...(pairs.length > 0 ? [] : ['no export rebuilt, so there was no text to read']),
      ...canonicalStanding,
      ...canonicalPlantProbes,
    ];
    const canonicalHeld = canonicalProbes.length === 0;
    say(
      'IG83_EACH_REBUILD_IS_ITS_EXPORTS_CANONICAL_TEXT_APART_FROM_THE_DECLARED_EXCEPTIONS',
      canonicalHeld,
      probeDetail(
        canonicalHeld,
        canonicalProbes,
        `${pairs.length - canonicalStanding.length} of ${pairs.length} export(s): with the header's ` +
          `${headerExceptions.map((k) => `\`${k}\``).join(' and ')} taken off both sides and nothing else, each ` +
          `rebuild is the same canonical text as its export — and ${canonicalPlantSaid}`,
        () => `${canonicalStanding.length} of ${pairs.length} export(s) whose rebuild is another text:`,
      ),
      'the pass line #716 was opened for: an editor export ingested and rebuilt is the export, in canonical form ' +
        '(`JSON.stringify(JSON.parse(text), null, 2)`), apart from the editor\'s project hash and the runtime ' +
        'version rigc stamps. Nothing is sorted, stripped or tallied away here, so a difference of any kind is ' +
        'named with the first path it starts at',
    );
  }

  // --- IG79-IG80: a muted constraint is carried as the consumer's (issue #784)
  //
  // The production shape the card reproduces on a generated rig: an ik and a
  // transform resting muted that no animation keys up, which `A47` / `A48`
  // refuse. `ingest` writes the declaration the file cannot make and prints a
  // judgement naming each constraint; the rebuild is the same bytes and gates
  // green under both profiles, with each constraint SKIPped by name. Taking the
  // declaration back off the written spec is the control that it is the
  // declaration, and not something else, that turns the rebuild green.
  {
    const dirs = writeProbeRig({
      bones: [
        { name: 'root' },
        { name: 'block', parent: 'root', x: 0, y: 0, length: 12 },
        { name: 'upper', parent: 'root', x: 0, y: 0, length: 20 },
        { name: 'goal', parent: 'root', x: 10, y: 30 },
        { name: 'follower', parent: 'root', x: 40, y: 0, length: 20 },
        { name: 'source', parent: 'root', x: 60, y: 0, rotation: 45, length: 20 },
      ],
      constraints: [
        { name: 'reach', type: 'ik', bones: ['upper'], target: 'goal', mix: 0 },
        { name: 'follow', type: 'transform', bones: ['follower'], source: 'source', properties: { rotate: { to: { rotate: {} } } }, mixRotate: 0 },
      ],
    });
    const root = buildRootIn(dirs.dir, 'rigc-ingest-consumer-');
    const motionPath = join(dirs.dir, 'probe.motion.json');
    writeFileSync(
      motionPath,
      `${JSON.stringify(
        timelineMotion({
          duration: 1,
          loop: false,
          tracks: [
            { bone: 'goal', property: 'translate', keys: [{ t: 0, v: [10, 30] }, { t: 1, v: [30, 10] }] },
            { bone: 'source', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 1, v: [60] }] },
          ],
        }),
        null,
        2,
      )}\n`,
    );
    const built = compile({ rigPath: dirs.rigPath, motionPath, outDir: dirs.outDir, imagesDir: dirs.dir });
    mkdirSync(dirs.outDir, { recursive: true });
    const atlasPath = join(dirs.outDir, 'skeleton.atlas');
    writeFileSync(atlasPath, built.atlasText);
    const gateOf = (result: CompileResult, profile: ValidateProfile, atlasDir: string): ReturnType<typeof validate> =>
      validate({
        skeletonText: result.skeletonText,
        atlasText: result.atlasText,
        atlasDir,
        declaredDurations: result.declaredDurations,
        modelText: modelDocument(result.model, result.skeletonText, result.atlasText),
        rig: result.rig,
        profile,
      });
    const read = ingest(JSON.parse(built.skeletonText) as Record<string, unknown>, { name: 'p', art: 'none', source: 's.json', version: '0' });
    const rebuildFrom = (rig: unknown, tag: string): CompileResult => {
      const dir = join(root, tag);
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'rig.json'), `${JSON.stringify(rig, null, 2)}\n`);
      writeFileSync(join(dir, 'motion.json'), `${JSON.stringify(read.motion, null, 2)}\n`);
      return compile({ rigPath: join(dir, 'rig.json'), motionPath: join(dir, 'motion.json'), outDir: join(dir, 'out'), atlasInPath: atlasPath });
    };
    const rebuilt = rebuildFrom(read.rig, 'S');
    const { invariants: _written, ...undeclared } = read.rig as unknown as Record<string, unknown>;
    const withoutIt = rebuildFrom(undeclared, 'U');
    const expected = [
      ['reach', 'ik', 'A47_IK_CONSTRAINT_NOT_MUTED_THROUGHOUT'],
      ['follow', 'transform', 'A48_TRANSFORM_CONSTRAINT_NOT_MUTED_THROUGHOUT'],
    ] as const;
    const written = read.rig.invariants?.consumerDrivenMix ?? [];
    const judged = read.findings.filter((f) => f.code === 'CONSUMER_DRIVEN_MIX');
    const gates = (['spine', 'rig-play'] as const).map((profile) => [profile, gateOf(rebuilt, profile, join(root, 'S', 'out'))] as const);
    const bareGate = gateOf(withoutIt, 'spine', join(root, 'U', 'out'));
    const carryProbes = [
      ...read.findings.filter((f) => f.kind === 'blocker').map((f) => `ingest recorded a blocker: ${f.code} — ${f.detail.slice(0, 120)}`),
      ...(written.length === expected.length ? [] : [`the rig spec declares ${written.length} constraint(s), not ${expected.length}`]),
      ...(judged.length === expected.length ? [] : [`${judged.length} CONSUMER_DRIVEN_MIX finding(s), not ${expected.length}`]),
      ...expected.flatMap(([name, type, assertion]) => [
        ...(written.some((e) => e.constraint === name && e.type === type && e.why.trim().length > 0)
          ? []
          : [`the rig spec does not declare ${type} constraint "${name}" with a why`]),
        ...(judged.some((f) => f.kind === 'judgement' && f.where === `constraint "${name}" (${type})` && f.detail.includes(assertion))
          ? []
          : [`no judgement names ${type} constraint "${name}" and ${assertion}`]),
        ...gates.flatMap(([profile, gate]) =>
          (gate.skipped.find((s) => s.assertion === assertion)?.reason ?? '').includes(`"${name}"`)
            ? []
            : [`under ${profile} ${assertion} did not SKIP "${name}" by name`],
        ),
        ...(bareGate.failures.some((f) => f.assertion === assertion && f.detail.includes(`"${name}"`))
          ? []
          : [`with the declaration taken off, ${assertion} did not refuse "${name}", so the declaration is not what turned it green`]),
      ]),
      ...gates.flatMap(([profile, gate]) => gate.failures.map((f) => `under ${profile} ${f.assertion}: ${f.detail.slice(0, 200)}`)),
      ...(rebuilt.skeletonText === built.skeletonText ? [] : ['the rebuild is not the source byte for byte']),
      ...(String(read.rig.note).includes('consumerDrivenMix') ? [] : ['the rig spec\'s note still says `invariants` is absent']),
    ];
    const carryHeld = carryProbes.length === 0;
    say(
      'IG79_A_MUTED_CONSTRAINT_INGEST_CANNOT_TELL_FROM_A_DIAL_IS_DECLARED_THE_CONSUMERS_AND_THE_REBUILD_GATES_GREEN',
      carryHeld,
      probeDetail(
        carryHeld,
        carryProbes,
        `${judged.map((f) => `${f.code}: ${f.where} — ${f.detail}`).join('\n          ')}\n          build(ingest(A)) === A over ` +
          `${built.skeletonText.length} bytes; ${gates.map(([profile, gate]) => `${profile} ${gate.failures.length} failure(s)`).join(', ')}; ` +
          `with the declaration off, refused by ${[...new Set(bareGate.failures.map((f) => f.assertion))].join(', ')}`,
        (count) => `${count} thing(s) the consumer-driven carry did not do:`,
      ),
      'issue #784: the one refusal a production corpus drew at v0.34.0 was an ik its game turns on from code — the ' +
        'rebuild of a correct file refused because the spec had no spelling for what it is. A declaration written ' +
        'without a line would be the rebuild claiming something in silence, which is why the finding is the half that matters',
    );
  }

  // IG80: the twelve editor exports carry no such constraint, so `ingest`
  // writes no declaration and prints no line — the byte identity of every
  // decompiled rig spec, stated as a measurement rather than assumed.
  if (corpus.length === 0) {
    console.log(`  SKIP  IG80 did not run: no editor export under ${INGEST_CORPUS_ROOT}.`);
  } else {
    let constraintsRead = 0;
    const quietProbes: string[] = [];
    for (const entry of corpus) {
      const source = JSON.parse(readFileSync(entry.path, 'utf8')) as Record<string, unknown>;
      constraintsRead += (Array.isArray(source.constraints) ? source.constraints : []).filter(
        (c) => typeof c === 'object' && c !== null && ['ik', 'transform'].includes(String((c as Record<string, unknown>).type)),
      ).length;
      const decompiled = ingest(source, { name: entry.name, art: 'none', source: basename(entry.path), version: packageVersion() });
      const lines = decompiled.findings.filter((f) => f.code === 'CONSUMER_DRIVEN_MIX');
      if (lines.length) quietProbes.push(`${entry.label}: ${lines.map((f) => f.where).join(', ')}`);
      if (decompiled.rig.invariants !== undefined) quietProbes.push(`${entry.label}: the rig spec carries invariants ${JSON.stringify(decompiled.rig.invariants)}`);
      if (!String(decompiled.rig.note).includes('deliberately absent')) quietProbes.push(`${entry.label}: the rig spec's note changed`);
    }
    if (constraintsRead === 0) quietProbes.push('the corpus carried no ik or transform constraint, so this measured nothing');
    const quietHeld = quietProbes.length === 0;
    say(
      'IG80_AN_EXPORT_WITH_NO_MUTED_CONSTRAINT_IS_DECOMPILED_WITH_NO_DECLARATION_AND_NO_LINE',
      quietHeld,
      probeDetail(
        quietHeld,
        quietProbes,
        `${corpus.length} export(s), ${constraintsRead} ik and transform constraint(s) among them: no CONSUMER_DRIVEN_MIX ` +
          'line, no `invariants` written, and every rig spec\'s note unchanged',
        (count) => `${count} export(s) where the declaration appeared:`,
      ),
      'an aim rig rests its constraints muted and keys them up in the animation that needs them — the idiom, not ' +
        'the shape — and a declaration written there would be the rebuild claiming a dial the file already turns, ' +
        'which the gate refuses as exempting nothing',
    );
  }

  // --- IG84-IG85: what the corpus cannot teach about key order (issue #791) --
  //
  // §10.6b says a mesh's `path`/`color` position and the slot-name fold are
  // measured on a production set because the twelve exports carry neither
  // shape. These count both, so the sentence is held to the files: an export
  // that gained one would turn the count red and the corpus into the place the
  // rule is derived from. Each count is planted once to show it can see one.
  if (corpus.length === 0) {
    console.log(`  SKIP  IG84–IG85 did not run: no editor export under ${INGEST_CORPUS_ROOT}.`);
  } else {
    type ExportSkins = Array<{ name?: string; attachments?: Record<string, Record<string, Record<string, unknown>>> }>;
    const sources = corpus.map((entry) => ({ label: entry.label, skeleton: JSON.parse(readFileSync(entry.path, 'utf8')) as Record<string, unknown> }));
    const skinsOf = (skeleton: Record<string, unknown>): ExportSkins => (Array.isArray(skeleton.skins) ? (skeleton.skins as ExportSkins) : []);
    const meshTextureCarriers = (label: string, skeleton: Record<string, unknown>): { meshes: number; carriers: string[] } => {
      let meshes = 0;
      const carriers: string[] = [];
      for (const skin of skinsOf(skeleton)) {
        for (const [slot, byName] of Object.entries(skin.attachments ?? {})) {
          for (const [name, att] of Object.entries(byName)) {
            if (att.type !== 'mesh' || !Array.isArray(att.uvs)) continue;
            meshes++;
            const keys = ['path', 'color'].filter((k) => k in att);
            if (keys.length) carriers.push(`${label}: skin "${skin.name}" mesh ${slot}/${name} carries ${keys.join(' and ')}`);
          }
        }
      }
      return { meshes, carriers };
    };
    const meshReadings = sources.map((s) => meshTextureCarriers(s.label, s.skeleton));
    const meshCount = meshReadings.reduce((n, r) => n + r.meshes, 0);
    const meshCarriers = meshReadings.flatMap((r) => r.carriers);
    // The plant: `path` written onto the first mesh of the first export that has one.
    let meshPlantSaid = '';
    const meshPlantProbes: string[] = [];
    const withMesh = sources.find((_s, i) => meshReadings[i].meshes > 0);
    if (withMesh === undefined) meshPlantProbes.push('no export carries a mesh, so nothing was planted');
    else {
      const planted = JSON.parse(JSON.stringify(withMesh.skeleton)) as Record<string, unknown>;
      let done = false;
      for (const skin of skinsOf(planted)) {
        for (const byName of Object.values(skin.attachments ?? {})) {
          for (const att of Object.values(byName)) {
            if (done || att.type !== 'mesh' || !Array.isArray(att.uvs)) continue;
            att.path = 'planted';
            done = true;
          }
        }
      }
      const raised = raisedBy(meshTextureCarriers(withMesh.label, planted).carriers, { was: meshCarriers });
      if (raised.length !== 1) meshPlantProbes.push(`\`path\` written onto one mesh of ${withMesh.label} was counted ${raised.length} time(s), not once`);
      else meshPlantSaid = `\`path\` written onto one mesh is counted: "${raised[0]}"`;
    }
    const meshProbes = [
      ...floorProbes([[meshCount, 1, `${meshCount} mesh attachment(s) read`]], 'so there was nothing to count on'),
      ...firstFew(meshCarriers, 'mesh(es)'),
      ...meshPlantProbes,
    ];
    const meshHeld = meshProbes.length === 0;
    say(
      'IG84_NO_EXPORT_MESH_CARRIES_A_PATH_OR_A_COLOR_SO_THEIR_POSITION_IS_THE_CONSTRUCTORS',
      meshHeld,
      probeDetail(
        meshHeld,
        meshProbes,
        `${meshCount} mesh attachment(s) over ${sources.length} export(s), 0 carrying \`path\` or \`color\` — so the ` +
          '`mesh attachment` row has no position for them and theirs is `meshTextureKeys`\'s, measured on a production ' +
          `set (#791) and held by S104 — and ${meshPlantSaid}`,
        (count) => `${count} export mesh(es) carrying a key §10.6b says the corpus cannot teach — derive its position here:`,
      ),
      'the row is read off these files and says nothing about a key they do not write; a `path` or `color` appearing ' +
        'on one of their meshes would make the production measurement checkable against the public corpus, and the ' +
        'guide\'s sentence that it is not false',
    );

    const foldCovers = (name: string): boolean =>
      [...name].some((ch) => EDITOR_NAME_FOLD.some(([first, last]) => (ch.codePointAt(0) ?? 0) >= first && (ch.codePointAt(0) ?? 0) <= last));
    const slotNameReadings = (label: string, skeleton: Record<string, unknown>): { slots: number; odd: string[] } => {
      const slots = Array.isArray(skeleton.slots) ? (skeleton.slots as Array<{ name?: unknown }>) : [];
      const odd: string[] = [];
      for (const slot of slots) {
        const name = String(slot.name);
        const nonAscii = [...name].some((ch) => (ch.codePointAt(0) ?? 0) > 0x7f);
        if (nonAscii || foldCovers(name)) {
          odd.push(`${label}: slot ${JSON.stringify(name)} carries ${foldCovers(name) ? 'a character the fold covers' : 'a character outside ASCII'}`);
        }
      }
      return { slots: slots.length, odd };
    };
    const nameReadings = sources.map((s) => slotNameReadings(s.label, s.skeleton));
    const slotCount = nameReadings.reduce((n, r) => n + r.slots, 0);
    const oddNames = nameReadings.flatMap((r) => r.odd);
    // The plant: the first slot of the first export renamed with U+3000 in it.
    let namePlantSaid = '';
    const namePlantProbes: string[] = [];
    const withSlots = sources.find((_s, i) => nameReadings[i].slots > 0);
    if (withSlots === undefined) namePlantProbes.push('no export carries a slot, so nothing was planted');
    else {
      const planted = JSON.parse(JSON.stringify(withSlots.skeleton)) as { slots: Array<{ name: string }> };
      planted.slots[0].name = `${planted.slots[0].name}${String.fromCodePoint(EDITOR_NAME_FOLD[0][0])}`;
      const raised = raisedBy(slotNameReadings(withSlots.label, planted as unknown as Record<string, unknown>).odd, { was: oddNames });
      if (raised.length !== 1 || !raised[0].includes('the fold covers')) namePlantProbes.push(`one slot renamed with the fold's first character was counted ${raised.length} time(s), not once as covered`);
      else namePlantSaid = `one slot renamed with U+${EDITOR_NAME_FOLD[0][0].toString(16).toUpperCase()} in it is counted: "${raised[0]}"`;
    }
    const nameProbes = [
      ...floorProbes([[slotCount, 1, `${slotCount} slot name(s) read`]], 'so there was nothing to count on'),
      ...firstFew(oddNames, 'slot name(s)'),
      ...namePlantProbes,
    ];
    const nameHeld = nameProbes.length === 0;
    say(
      'IG85_NO_EXPORT_SLOT_NAME_CARRIES_A_CHARACTER_OUTSIDE_ASCII_SO_THE_FOLD_IS_THE_PRODUCTION_SETS',
      nameHeld,
      probeDetail(
        nameHeld,
        nameProbes,
        `${slotCount} slot name(s) over ${sources.length} export(s), 0 outside ASCII and 0 carrying a character ` +
          '`EDITOR_NAME_FOLD` covers — so the fold a skin\'s slot keys are compared under is measured on a production ' +
          `set (#791) and held by S105 — and ${namePlantSaid}`,
        (count) => `${count} export slot name(s) the fold's measurement could now be re-taken on:`,
      ),
      'the twelve reproduce every skin map under the comparator with or without the fold, so they can neither ' +
        'confirm nor refute it; a slot name outside ASCII appearing in one would, and the guide\'s sentence that ' +
        'the corpus cannot would then be false',
    );
  }

  // --- IG86–IG89: an attachment's `name` is carried, not lost (issue #796) -----
  //
  // 🚨 **Measured on the branch point, on forged exports and on two production
  // rigs.** The rig spec had no field for an attachment's own name, so `ingest`
  // dropped every one: a stated name on a placeholder one skin fills was kept
  // only as `path` (#742) and the runtime answered to the placeholder, and a
  // contested placeholder was renamed `<skin>/<placeholder>` by the compiler
  // (#541) whatever the source said — both reported as `ATTACHMENT_NAME`, a
  // loss by construction. The field exists now, `ingest` carries it verbatim,
  // and the code is gone with the loss it named.
  //
  // 🌱 The plant is DATA: every `name` deleted out of the decompiled spec before
  // the rebuild, which is the branch point's spec reproduced inside the run.
  {
    const nameDir = mkdtempSync(join(harnessTemp(), 'rigc-attachment-name-'));
    writeProbePng(join(nameDir, 'block.png'), 12, 8, [40, 60, 90, 255]);
    writeProbePng(join(nameDir, 'panel.png'), 10, 10, [90, 40, 60, 255]);
    writeProbePng(join(nameDir, 'plate.png'), 10, 10, [30, 120, 40, 255]);
    writeProbePng(join(nameDir, 'echo.png'), 6, 6, [180, 70, 50, 255]);

    const quad = (image: string, x: number): Record<string, unknown> => ({
      type: 'mesh',
      image,
      uvs: [0, 0, 1, 0, 1, 1, 0, 1],
      triangles: [0, 1, 2, 0, 2, 3],
      vertices: [x, 0, x + 10, 0, x + 10, 10, x, 10],
      hull: 4,
    });
    /** Write one rig spec and its static motion into this block's art directory, as a round-trip candidate. */
    const candidateOf = (name: string, slots: Array<Record<string, unknown>>, skins: Record<string, unknown>): IngestCandidate => {
      const rigPath = join(nameDir, `${name}.rig.json`);
      const motionPath = join(nameDir, `${name}.motion.json`);
      writeFileSync(
        rigPath,
        `${JSON.stringify(
          {
            spec: 'rigc-rig/1',
            name,
            skeleton: { width: 64, height: 64 },
            bones: [{ name: 'root' }, { name: 'pin', parent: 'root', length: 12 }],
            slots,
            skins,
          },
          null,
          2,
        )}\n`,
      );
      writeFileSync(motionPath, `${JSON.stringify({ ...STATIC_MOTION, archetype: name, cut: name }, null, 2)}\n`);
      return { name, rigPath, motionPath, imagesDir: nameDir, home: nameDir };
    };
    /** Compile a candidate on its own, for a forge to start from. */
    const emitOf = (candidate: IngestCandidate): { skeletonText: string; atlasText: string } => {
      const outDir = join(nameDir, `${candidate.name}-emit`);
      mkdirSync(outDir, { recursive: true });
      const built = compile({ rigPath: candidate.rigPath, motionPath: candidate.motionPath, outDir, imagesDir: nameDir });
      return { skeletonText: built.skeletonText, atlasText: built.atlasText };
    };

    type SkinFile = { skins: Array<{ name: string; attachments: Record<string, Record<string, Record<string, unknown>>> }> };
    /**
     * An emitted skeleton rewritten into the shape an editor export has: every
     * entry `nameFor` answers for STATES that name — as its first key, where the
     * editor writes it — and no `path`, with the pack re-keyed to the region the
     * name now resolves (`path = getValue(map, "path", name)`), so the forged
     * pair is one the runtime loads. Nothing is invented about the art: the
     * region each entry resolved before the rewrite is read off the file by the
     * parser's own `path ?? name ?? placeholder`, and it is that line of the pack
     * that is renamed.
     */
    const forgeNames = (
      source: { skeletonText: string; atlasText: string },
      nameFor: (skin: string, placeholder: string) => string | undefined,
    ): { skeletonText: string; atlasText: string; forged: number } => {
      const file = JSON.parse(source.skeletonText) as SkinFile;
      let atlasText = source.atlasText;
      let forged = 0;
      for (const skin of file.skins) {
        for (const perSlot of Object.values(skin.attachments)) {
          for (const [placeholder, att] of Object.entries(perSlot)) {
            const name = nameFor(skin.name, placeholder);
            if (name === undefined) continue;
            forged++;
            const kind = att.type === undefined ? 'region' : String(att.type);
            const drawn = kind === 'region' || kind === 'mesh' || kind === 'linkedmesh';
            const was = typeof att.path === 'string' ? att.path : typeof att.name === 'string' ? att.name : placeholder;
            const { path: _path, name: _name, ...rest } = att;
            perSlot[placeholder] = drawn ? { name, ...rest } : { name, ...att };
            if (drawn && was !== name) atlasText = atlasText.replace(new RegExp(`^${was}$`, 'm'), name);
          }
        }
      }
      return { skeletonText: `${JSON.stringify(file, null, 2)}\n`, atlasText, forged };
    };
    /** Every `name` the decompiled spec states, deleted — the branch point's spec, as data. */
    const dropNames = (rig: Record<string, unknown>): number => {
      let removed = 0;
      for (const skin of Object.values((rig.skins ?? {}) as Record<string, Record<string, unknown>>)) {
        const table = (skin.attachments ?? skin) as Record<string, Record<string, Record<string, unknown>>>;
        for (const perSlot of Object.values(table)) {
          if (typeof perSlot !== 'object' || perSlot === null) continue;
          for (const att of Object.values(perSlot)) {
            if (typeof att !== 'object' || att === null || att.name === undefined) continue;
            delete att.name;
            removed++;
          }
        }
      }
      return removed;
    };
    /** `ingest --art none` of a forged file, then the rebuild against its own pack, with an optional plant. */
    const rebuild = (
      label: string,
      forged: { skeletonText: string; atlasText: string },
      plant?: (rig: Record<string, unknown>) => number,
    ): { findings: IngestFinding[]; rig: Record<string, unknown>; skeletonText: string; atlasText: string; refusal: string | null; planted: number } => {
      const got = ingest(JSON.parse(forged.skeletonText), { name: label, art: 'none', source: 'skeleton.json', version: '0' });
      const rig = got.rig as unknown as Record<string, unknown>;
      const planted = plant === undefined ? 0 : plant(rig);
      const specDir = join(nameDir, `${label}-${plant === undefined ? 'kept' : 'plant'}`);
      mkdirSync(join(specDir, 'out'), { recursive: true });
      writeFileSync(join(specDir, 'in.atlas'), forged.atlasText);
      writeFileSync(join(specDir, 'rig.json'), `${JSON.stringify(rig, null, 2)}\n`);
      writeFileSync(join(specDir, 'motion.json'), `${JSON.stringify(got.motion, null, 2)}\n`);
      try {
        const built = compile({
          rigPath: join(specDir, 'rig.json'),
          motionPath: join(specDir, 'motion.json'),
          outDir: join(specDir, 'out'),
          atlasInPath: join(specDir, 'in.atlas'),
        });
        return { findings: got.findings, rig, skeletonText: built.skeletonText, atlasText: built.atlasText, refusal: null, planted };
      } catch (err) {
        return { findings: got.findings, rig, skeletonText: '', atlasText: '', refusal: (err as Error).message, planted };
      }
    };
    /** `skin/slot/placeholder -> what the decompiled spec states for it`. */
    const specEntries = (rig: Record<string, unknown>): Map<string, Record<string, unknown>> => {
      const out = new Map<string, Record<string, unknown>>();
      for (const [skin, entry] of Object.entries((rig.skins ?? {}) as Record<string, Record<string, unknown>>)) {
        const table = (entry.attachments ?? entry) as Record<string, Record<string, Record<string, unknown>>>;
        for (const [slot, perSlot] of Object.entries(table)) {
          if (typeof perSlot !== 'object' || perSlot === null || Array.isArray(perSlot)) continue;
          for (const [placeholder, att] of Object.entries(perSlot)) {
            if (typeof att === 'object' && att !== null) out.set(`${skin}/${slot}/${placeholder}`, att);
          }
        }
      }
      return out;
    };
    /** Every row on which two loads disagree about a name, a region or a link's source. */
    const loadRows = (
      got: Map<string, LoadedAttachment> | string,
      want: Map<string, LoadedAttachment> | string,
      whose: string,
    ): string[] => {
      if (typeof want === 'string') return [`the source: ${want}`];
      if (typeof got === 'string') return [`${whose}: ${got}`];
      return [...want].flatMap(([at, w]) => {
        const g = got.get(at);
        if (g === undefined) return [`${whose} has no "${at}"`];
        return (['name', 'region', 'source'] as const)
          .filter((field) => g[field] !== w[field])
          .map((field) => `${whose} loads "${at}" ${field} ${JSON.stringify(g[field])} where the source loads ${JSON.stringify(w[field])}`);
      });
    };

    const skinSlots = [
      { name: 'block', bone: 'pin', attachment: 'block' },
      { name: 'panel', bone: 'root', attachment: 'panel' },
      { name: 'echo', bone: 'root', attachment: 'echo' },
    ];
    const skinTable = {
      default: { block: { block: { image: 'block.png' } } },
      base: {
        panel: { panel: quad('panel.png', 0) },
        echo: { echo: { type: 'linkedmesh', image: 'echo.png', source: 'panel', slot: 'panel', skin: 'base' } },
      },
      alt: { panel: { panel: quad('plate.png', 20) } },
    };
    const skinned = candidateOf('attachment_names', skinSlots, skinTable);
    /** How many entries the NAMED skins hold — read off the fixture, never counted by hand. */
    const namedSkinEntries = Object.entries(skinTable)
      .filter(([skin]) => skin !== 'default')
      .flatMap(([, table]) => Object.values(table).flatMap((perSlot) => Object.keys(perSlot))).length;
    const skinnedEmit = emitOf(skinned);

    // -- IG86: a stated name ≠ its key, contested and not ---------------------
    const statedFor = (skin: string, placeholder: string): string | undefined => (skin === 'default' ? undefined : `art_${skin}_${placeholder}`);
    const stated = forgeNames(skinnedEmit, statedFor);
    const statedBuilt = rebuild('attachment_names', stated);
    const statedPlanted = rebuild('attachment_names', stated, dropNames);
    const statedSpec = specEntries(statedBuilt.rig);
    const sourceLoaded = loadedAttachments(stated.skeletonText, stated.atlasText);
    const plantLoaded = statedPlanted.refusal === null ? loadedAttachments(statedPlanted.skeletonText, statedPlanted.atlasText) : statedPlanted.refusal;
    const statedProbes = [
      ...(stated.forged === namedSkinEntries && namedSkinEntries > 0
        ? []
        : [`the forge stated ${stated.forged} name(s), and the probe has ${namedSkinEntries} named-skin entr(ies)`]),
      ...[...statedSpec].flatMap(([at, att]) => {
        const [skin, , placeholder] = at.split('/');
        const want = statedFor(skin, placeholder);
        return [
          ...(att.name === want ? [] : [`the spec writes "${at}" with name ${JSON.stringify(att.name ?? null)} and the source states ${JSON.stringify(want ?? null)}`]),
          ...(att.path === undefined ? [] : [`the spec writes "${at}" with path ${JSON.stringify(att.path)}, which the source never stated`]),
        ];
      }),
      ...statedBuilt.findings.filter((f) => f.code === 'ATTACHMENT_NAME').map((f) => `an ATTACHMENT_NAME line is still raised: ${f.where} — ${f.detail}`),
      ...(statedBuilt.refusal === null ? [] : [`the rebuild was refused: ${statedBuilt.refusal}`]),
      ...(statedBuilt.refusal === null ? loadRows(loadedAttachments(statedBuilt.skeletonText, statedBuilt.atlasText), sourceLoaded, 'the rebuild') : []),
      ...(statedBuilt.skeletonText === stated.skeletonText
        ? []
        : [`the rebuild moves ${differingJsonPaths(JSON.parse(stated.skeletonText), JSON.parse(statedBuilt.skeletonText || '{}')).length} field path(s) of the source`]),
      ...(statedPlanted.planted === namedSkinEntries ? [] : [`the plant deleted ${statedPlanted.planted} name(s), so it is not the branch point's spec`]),
      ...(typeof plantLoaded === 'string' || loadRows(plantLoaded, sourceLoaded, 'the plant').length > 0
        ? []
        : ['the plant that drops every carried name rebuilt to the same loaded names and regions, so this control cannot fail']),
    ];
    const statedHeld = statedProbes.length === 0;
    say(
      'IG86_A_STATED_NAME_IS_CARRIED_VERBATIM_CONTESTED_OR_NOT_AND_THE_REBUILD_LOADS_THE_SOURCES_NAMES',
      statedHeld,
      probeDetail(
        statedHeld,
        statedProbes,
        `${stated.forged} named-skin entr(ies) — a contested mesh in two skins and an uncontested link — state names ` +
          'that are not their keys and no `path`: the spec carries each `name` verbatim and writes no `path`, no ' +
          `ATTACHMENT_NAME line is raised, the rebuild is the source's ${stated.skeletonText.length} B byte for byte ` +
          `and loads its names, regions and link, and dropping the ${statedPlanted.planted} carried name(s) ` +
          `${statedPlanted.refusal === null ? 'rebuilds to a load that differs' : 'is refused by the compiler'}`,
        (count) => `${count} thing(s) the name did not survive:`,
      ),
      'both shapes the branch point lost, in one file: a name on a placeholder one skin fills (kept only as `path`, ' +
        'the runtime answering to the key) and a name on a contested placeholder (renamed `<skin>/<placeholder>`). ' +
        'The loaded names are the clause that matters, because `Attachment.name` is what a consumer reads — and the ' +
        'plant is the branch point\'s spec put back as data, so what goes red here is the loss itself',
    );

    // -- IG87: a name equal to its key is carried exactly as the source has it --
    const echoing = forgeNames(skinnedEmit, (_skin, placeholder) => placeholder);
    const echoingBuilt = rebuild('attachment_names_echo', echoing);
    const plainBuilt = rebuild('attachment_names_plain', skinnedEmit);
    const echoingSpec = specEntries(echoingBuilt.rig);
    const plainSpec = specEntries(plainBuilt.rig);
    let exportAttachments = 0;
    let exportNamed = 0;
    for (const entry of corpus) {
      const file = JSON.parse(readFileSync(entry.path, 'utf8')) as Partial<SkinFile>;
      for (const skin of file.skins ?? []) {
        for (const perSlot of Object.values(skin.attachments ?? {})) {
          for (const att of Object.values(perSlot)) {
            exportAttachments++;
            if ('name' in att) exportNamed++;
          }
        }
      }
    }
    const echoProbes = [
      ...[...echoingSpec].filter(([at, att]) => att.name !== at.split('/')[2]).map(([at, att]) => `the spec writes "${at}" with name ${JSON.stringify(att.name ?? null)}, and the source states its key`),
      ...(echoingBuilt.skeletonText === echoing.skeletonText ? [] : [`a name equal to its key does not rebuild the source byte for byte: ${echoingBuilt.refusal ?? `${differingJsonPaths(JSON.parse(echoing.skeletonText), JSON.parse(echoingBuilt.skeletonText)).length} path(s) moved`}`]),
      ...[...plainSpec].filter(([, att]) => 'name' in att).map(([at, att]) => `the spec writes "${at}" with name ${JSON.stringify(att.name)}, and the source states none`),
      ...(plainBuilt.skeletonText === skinnedEmit.skeletonText ? [] : [`a source stating no name does not rebuild byte for byte: ${plainBuilt.refusal ?? 'the text moved'}`]),
      ...(exportNamed === 0 ? [] : [`${exportNamed} of the ${exportAttachments} export attachment(s) state a name, so the corpus can now say which spelling the editor uses`]),
    ];
    const echoHeld = echoProbes.length === 0;
    say(
      'IG87_A_NAME_EQUAL_TO_ITS_KEY_IS_WRITTEN_EXACTLY_WHERE_THE_SOURCE_WRITES_ONE',
      echoHeld,
      probeDetail(
        echoHeld,
        echoProbes,
        `${echoing.forged} entr(ies) stating their own key as \`name\` carry it and rebuild byte for byte, and the ` +
          `unforged emit carries none and rebuilds byte for byte; ${
            corpus.length === 0
              ? 'no editor export is on disk, so the corpus half was not read'
              : `${exportNamed} of the ${exportAttachments} attachment(s) across ${corpus.length} editor export(s) state a \`name\` at all`
          }`,
        (count) => `${count} thing(s) the source's own spelling did not survive:`,
      ),
      'the rule is decided by the source and not by a normal form, because the twelve exports cannot decide it: none ' +
        'of their attachments states a name, equal to its key or not, so there is no editor spelling to normalise ' +
        'towards — and a rebuild is held to the text it was read from. The last clause turns red the day an export ' +
        'does state one, which is the day the corpus can say more',
    );

    // -- IG88: a rigc build stating names on all six types round-trips ----------
    const sixSlots = [
      { name: 'block', bone: 'pin', attachment: 'block' },
      { name: 'panel', bone: 'root', attachment: 'panel' },
      { name: 'echo', bone: 'root', attachment: 'echo' },
      { name: 'hull', bone: 'root', attachment: 'hull' },
      { name: 'mask', bone: 'root', attachment: 'mask' },
      { name: 'rail', bone: 'root', attachment: 'rail' },
    ];
    const sixNames = { block: 'plate-a', panel: 'panel', echo: 'echo-link', hull: 'hit-box', mask: 'window', rail: 'track' };
    const sixCandidate = candidateOf('attachment_names_six', sixSlots, {
      default: {},
      base: {
        block: { block: { name: sixNames.block, image: 'plate.png' } },
        panel: { panel: { ...quad('panel.png', 0), name: sixNames.panel } },
        echo: { echo: { type: 'linkedmesh', name: sixNames.echo, image: 'echo.png', source: 'panel', slot: 'panel', skin: 'base' } },
        hull: { hull: { type: 'boundingbox', name: sixNames.hull, vertexCount: 3, vertices: [0, 0, 8, 0, 8, 8] } },
        mask: { mask: { type: 'clipping', name: sixNames.mask, vertexCount: 3, vertices: [0, 0, 20, 0, 0, 20] } },
        rail: { rail: { type: 'path', name: sixNames.rail, vertexCount: 6, vertices: [0, 0, 4, 0, 8, 0, 12, 4, 16, 4, 20, 4] } },
      },
    });
    const sixTrips = (['none', 'loose'] as const).map((art) => {
      try {
        return { art, trip: ingestRoundTrip(sixCandidate, art), refusal: null };
      } catch (err) {
        return { art, trip: null, refusal: (err as Error).message };
      }
    });
    const sixProbes = sixTrips.flatMap(({ art, trip, refusal }) => {
      if (trip === null) return [`--art ${art}: ${refusal ?? 'the round trip was skipped'}`];
      const spec = specEntries(trip.rig);
      return [
        ...(trip.a.skeletonText === trip.b.skeletonText
          ? []
          : [`--art ${art}: ${differingJsonPaths(JSON.parse(trip.a.skeletonText), JSON.parse(trip.b.skeletonText)).join('; ')}`]),
        ...(art === 'none' && trip.a.atlasText !== trip.b.atlasText ? ['--art none: the rebuilt atlas differs'] : []),
        ...Object.entries(sixNames)
          .filter(([slot, name]) => spec.get(`base/${slot}/${slot}`)?.name !== name)
          .map(([slot, name]) => `--art ${art}: the spec writes "base/${slot}/${slot}" with name ${JSON.stringify(spec.get(`base/${slot}/${slot}`)?.name ?? null)}, not ${JSON.stringify(name)}`),
        ...trip.findings.filter((f) => f.kind === 'blocker').map((f) => `--art ${art}: a blocker: ${f.code} ${f.where}`),
      ];
    });
    const sixHeld = sixProbes.length === 0;
    say(
      'IG88_A_BUILD_STATING_A_NAME_ON_EVERY_TYPE_INGESTS_AND_REBUILDS_BYTE_FOR_BYTE',
      sixHeld,
      probeDetail(
        sixHeld,
        sixProbes,
        `a skin stating a name on a region, a mesh (its own key), a linked mesh, a bounding box, a clipping mask and ` +
          `a path round-trips under --art none and --art loose: skeleton ${sixTrips[0].trip?.a.skeletonText.length ?? 0} B ` +
          'identical each time, every name carried, no blocker',
        (count) => `${count} thing(s) the round trip did not hold:`,
      ),
      'the contract the suite is built on, asked of the new field on every type that has it — and of the mesh whose ' +
        'name is its own key, which is the spelling a normalising decompiler would drop. `--art loose` is the half ' +
        'that reads the name as art: the loose PNG is named after the region the attachment resolves, which with no ' +
        '`path` is its name',
    );

    // -- IG89: the production shape — two skins, one placeholder, a link each ---
    const production = candidateOf(
      'attachment_names_shared',
      [
        { name: 'panel', bone: 'root', attachment: 'panel' },
        { name: 'echo', bone: 'root', attachment: 'echo' },
      ],
      {
        default: {},
        base: {
          panel: { panel: quad('panel.png', 0) },
          echo: { echo: { type: 'linkedmesh', image: 'echo.png', source: 'panel', slot: 'panel', skin: 'base' } },
        },
        alt: {
          panel: { panel: quad('plate.png', 20) },
          echo: { echo: { type: 'linkedmesh', image: 'echo.png', source: 'panel', slot: 'panel', skin: 'alt' } },
        },
      },
    );
    const productionTrip = ingestRoundTrip(production, 'none');
    const productionLoaded = productionTrip === null ? 'skipped' : loadedAttachments(productionTrip.b.skeletonText, productionTrip.b.atlasText);
    const productionProbes = [
      ...(productionTrip === null ? ['the round trip was skipped'] : []),
      ...(productionTrip !== null && productionTrip.a.skeletonText !== productionTrip.b.skeletonText
        ? [`${differingJsonPaths(JSON.parse(productionTrip.a.skeletonText), JSON.parse(productionTrip.b.skeletonText)).join('; ')}`]
        : []),
      ...(productionTrip === null ? [] : [...specEntries(productionTrip.rig)].filter(([, att]) => 'name' in att).map(([at]) => `the spec writes a name on "${at}", and the file states none`)),
      ...(productionTrip === null ? [] : productionTrip.findings.filter((f) => f.code.includes('NAME')).map((f) => `a name finding: ${f.code} ${f.where}`)),
      ...(typeof productionLoaded === 'string'
        ? [`the rebuild did not load: ${productionLoaded}`]
        : (['base', 'alt'] as const).flatMap((skin) => [
            ...(productionLoaded.get(`${skin}/panel/panel`)?.name === 'panel' ? [] : [`skin "${skin}"'s mesh loads named ${JSON.stringify(productionLoaded.get(`${skin}/panel/panel`)?.name ?? null)}`]),
            ...(productionLoaded.get(`${skin}/echo/echo`)?.source === `${skin}/panel/panel` ? [] : [`skin "${skin}"'s link binds ${JSON.stringify(productionLoaded.get(`${skin}/echo/echo`)?.source ?? null)}`]),
          ])),
    ];
    const productionHeld = productionProbes.length === 0;
    say(
      'IG89_TWO_SKINS_SHARING_A_PLACEHOLDER_AND_A_LINK_EACH_INGEST_AND_REBUILD_WITH_NO_NAME_ANYWHERE',
      productionHeld,
      probeDetail(
        productionHeld,
        productionProbes,
        `two named skins fill "panel" with a mesh each and "echo" with a link to their own mesh, no \`name\` anywhere: ` +
          `the spec states none, the rebuild is the file's ${productionTrip?.a.skeletonText.length ?? 0} B byte for byte, ` +
          'both meshes load named "panel" and each link binds its own skin\'s',
        (count) => `${count} thing(s) the shared placeholder did not survive:`,
      ),
      'the shape the editor exported on the production rig #796 was found on, and the one the branch point renamed ' +
        'in both skins. It is also the shape #541 claimed the editor could not hold because a link resolves by name; ' +
        'what holds it together is the link\'s `skin`, which the round trip carries and this case reads back',
    );

    // -- IG90–IG91: the default skin is carried as the export states it (issue #801) --
    //
    // 🔬 The 4.3.26 editor exports a rig whose `default` skin is empty with NO
    // `default` at all (`skins` 3 → 2). `ingest` already wrote what the file
    // stated — no key — and it was `compile` that put one back, empty, so the
    // rebuild read `attachments.skins 1/2` against the export it came from. The
    // forge below is that export: a build of the three-skin shape with the empty
    // `default` entry taken out, which is exactly the editor's edit.
    //
    // 🌱 The plant is DATA, and it is the branch point's emit reproduced inside
    // the run: `"default": {}` written into the decompiled spec, which is the one
    // skin the old compiler added on its own.
    const defaultSkinShape = candidateOf('default_skin_empty', [{ name: 'panel', bone: 'root', attachment: 'panel' }], {
      default: {},
      base: { panel: { panel: quad('panel.png', 0) } },
      alt: { panel: { panel: quad('plate.png', 20) } },
    });
    const withEmptyDefault = emitOf(defaultSkinShape);
    const emptyDefaultFile = JSON.parse(withEmptyDefault.skeletonText) as SkinFile;
    const exportedNoDefault = {
      ...withEmptyDefault,
      skeletonText: `${JSON.stringify({ ...emptyDefaultFile, skins: emptyDefaultFile.skins.filter((skin) => skin.name !== 'default') }, null, 2)}\n`,
    };
    const canonical = (text: string): string => (text === '' ? '' : JSON.stringify(JSON.parse(text)));
    const skinNamesOf = (text: string): string[] => (text === '' ? [] : (JSON.parse(text) as SkinFile).skins.map((skin) => skin.name));
    const plantDefault = (rig: Record<string, unknown>): number => {
      rig.skins = { default: {}, ...((rig.skins ?? {}) as Record<string, unknown>) };
      return 1;
    };
    const noDefaultTrip = rebuild('default_skin_absent', exportedNoDefault);
    const noDefaultPlant = rebuild('default_skin_absent', exportedNoDefault, plantDefault);
    const noDefaultRows = [
      ...(noDefaultTrip.refusal === null ? [] : [`the rebuild was refused: ${noDefaultTrip.refusal}`]),
      ...(Object.keys((noDefaultTrip.rig.skins ?? {}) as object).includes('default') ? ['the decompiled spec states a "default" skin, and the export declares none'] : []),
      ...noDefaultTrip.findings.filter((f) => f.where.includes('skin') || f.code.includes('SKIN')).map((f) => `a skin finding: ${f.code} ${f.where}`),
      ...(canonical(noDefaultTrip.skeletonText) === canonical(exportedNoDefault.skeletonText)
        ? []
        : [`the rebuild is not the export's canonical text: ${differingJsonPaths(JSON.parse(exportedNoDefault.skeletonText), JSON.parse(noDefaultTrip.skeletonText || '{}')).join('; ')}`]),
    ];
    // The plant must be seen: the same comparison, on a spec with the old emit's
    // skin written back, has to come out unequal and say it is the skins array.
    const plantSeen =
      noDefaultPlant.refusal === null &&
      noDefaultPlant.planted === 1 &&
      canonical(noDefaultPlant.skeletonText) !== canonical(exportedNoDefault.skeletonText) &&
      skinNamesOf(noDefaultPlant.skeletonText).includes('default');
    const noDefaultHeld = noDefaultRows.length === 0 && plantSeen;
    say(
      'IG90_AN_EXPORT_WITH_NO_DEFAULT_SKIN_INGESTS_TO_A_SPEC_WITH_NONE_AND_REBUILDS_TO_ITS_CANONICAL_TEXT',
      noDefaultHeld,
      probeDetail(
        noDefaultHeld,
        [...noDefaultRows, ...(plantSeen ? [] : [`the planted "default": {} did not move the rebuild off the export (skins [${skinNamesOf(noDefaultPlant.skeletonText).join(', ')}])`])],
        `an export declaring skins [${skinNamesOf(exportedNoDefault.skeletonText).join(', ')}] ingests to a spec stating ` +
          `[${Object.keys((noDefaultTrip.rig.skins ?? {}) as object).join(', ')}] with no skin finding, and the rebuild is its ` +
          `${canonical(exportedNoDefault.skeletonText).length} B canonical text; the planted empty default rebuilds ` +
          `[${skinNamesOf(noDefaultPlant.skeletonText).join(', ')}] and is told apart`,
        (count) => `${count} thing(s) the absent default skin did not survive:`,
      ),
      'the card\'s measurement as a control: nothing is lost on the way in, so there is no finding to print, and the ' +
        'rebuild writes no skin the export does not declare. The plant is the branch point\'s compiler, as data',
    );

    // -- IG91: an export that DOES declare an empty default keeps it ------------
    const emptyDefaultTrip = rebuild('default_skin_kept', withEmptyDefault);
    const keptRows = [
      ...(emptyDefaultTrip.refusal === null ? [] : [`the rebuild was refused: ${emptyDefaultTrip.refusal}`]),
      ...(JSON.stringify(((emptyDefaultTrip.rig.skins ?? {}) as Record<string, unknown>).default) === '{}'
        ? []
        : [`the decompiled spec states default ${JSON.stringify(((emptyDefaultTrip.rig.skins ?? {}) as Record<string, unknown>).default ?? null)}, and the file declares an empty one`]),
      ...(canonical(emptyDefaultTrip.skeletonText) === canonical(withEmptyDefault.skeletonText)
        ? []
        : [`the rebuild is not the file's canonical text: ${differingJsonPaths(JSON.parse(withEmptyDefault.skeletonText), JSON.parse(emptyDefaultTrip.skeletonText || '{}')).join('; ')}`]),
    ];
    const keptHeld = keptRows.length === 0;
    say(
      'IG91_AN_EXPORT_DECLARING_AN_EMPTY_DEFAULT_SKIN_KEEPS_IT_THROUGH_INGEST_AND_REBUILD',
      keptHeld,
      probeDetail(
        keptHeld,
        keptRows,
        `a file declaring skins [${skinNamesOf(withEmptyDefault.skeletonText).join(', ')}] with "default" empty ingests to ` +
          '`"default": {}` and rebuilds to its canonical text',
        (count) => `${count} thing(s) the stated empty default did not survive:`,
      ),
      'IG90\'s twin, and the half that rules out "drop an empty default" as the fix: the JSON can state one, a file ' +
        'that does is the record, and a rebuild that dropped it would be the same defect in the other direction',
    );

    // -- IG94–IG96: a path's `lengths` is carried, not re-measured (#804) -------
    //
    // 🚨 **Measured on the branch point.** `ingest` dropped every path's
    // `lengths` as `LOSS PATH_LENGTHS` and the rebuild re-measured it — on two
    // production 4.1 rigs with `constantSpeed: false` paths that moved every
    // bone downstream of them, because the editor's number is its measurement
    // of a pose rigc does not reproduce. The array is carried verbatim now and
    // the code is gone with the loss it named.
    //
    // 🌱 The forged export states numbers the geometry does not measure — rigc's
    // own emit with every entry moved 1 % and rounded to a quarter, which a
    // float32 holds exactly — so a rebuild that re-measured would say so. The
    // plant is DATA: the same spec with `lengths` deleted, which is the branch
    // point's spec reproduced inside the run.
    const lengthsDir = mkdtempSync(join(harnessTemp(), 'rigc-path-lengths-'));
    const lengthsRigPath = join(lengthsDir, 'path_lengths.rig.json');
    const lengthsMotionPath = join(lengthsDir, 'path_lengths.motion.json');
    writeFileSync(
      lengthsRigPath,
      `${JSON.stringify(
        {
          spec: 'rigc-rig/1',
          name: 'path_lengths',
          skeleton: { width: 64, height: 64 },
          bones: [
            { name: 'root' },
            { name: 'near', parent: 'root', x: 30, y: -20, rotation: 15 },
            { name: 'far', parent: 'root', x: -40, y: 60, rotation: 40, scaleX: 2, scaleY: 1.5 },
            { name: 'rider', parent: 'root', length: 20 },
          ],
          slots: [{ name: 'track', bone: 'root', attachment: 'track' }],
          skins: {
            default: {
              track: {
                track: {
                  type: 'path',
                  vertexCount: PATH_LENGTH_OPEN_VERTICES.length / 2,
                  weights: Array.from({ length: PATH_LENGTH_OPEN_VERTICES.length / 2 }, (_, i) => [
                    { bone: 'near', x: PATH_LENGTH_OPEN_VERTICES[2 * i] * 0.5, y: PATH_LENGTH_OPEN_VERTICES[2 * i + 1] * 0.5, weight: 0.5 },
                    { bone: 'far', x: PATH_LENGTH_OPEN_VERTICES[2 * i] * 0.25, y: PATH_LENGTH_OPEN_VERTICES[2 * i + 1] * 0.25, weight: 0.5 },
                  ]),
                },
              },
            },
          },
          constraints: [PATH_RIDE_CONSTRAINT],
        },
        null,
        2,
      )}\n`,
    );
    writeFileSync(lengthsMotionPath, `${JSON.stringify({ ...STATIC_MOTION, archetype: 'path_lengths', cut: 'path_lengths' }, null, 2)}\n`);
    const lengthsA = join(lengthsDir, 'A');
    mkdirSync(lengthsA, { recursive: true });
    const lengthsSource = compile({ rigPath: lengthsRigPath, motionPath: lengthsMotionPath, outDir: lengthsA, imagesDir: lengthsDir });
    type PathFile = { skins: Array<{ name: string; attachments: Record<string, Record<string, Record<string, unknown>>> }> };
    const trackOf = (file: PathFile): Record<string, unknown> => file.skins.find((s) => s.name === 'default')!.attachments.track.track;
    const measuredLengths = trackOf(JSON.parse(lengthsSource.skeletonText) as PathFile).lengths as number[];
    /** Ingest a forged export, optionally edit the spec, and rebuild it. */
    const lengthsTrip = (
      exported: PathFile,
      label: string,
      edit?: (rig: Record<string, unknown>) => void,
    ): { findings: IngestFinding[]; spec: Record<string, unknown> | undefined; rebuilt: PathFile | null; refusal: string | null } => {
      const got = ingest(exported as unknown as Record<string, unknown>, { name: 'path_lengths', art: 'none', source: 'skeleton.json', version: packageVersion() });
      const rig = got.rig as unknown as Record<string, unknown>;
      edit?.(rig);
      const specDir = join(lengthsDir, `${label}-spec`);
      const outDir = join(lengthsDir, `${label}-B`);
      mkdirSync(specDir, { recursive: true });
      mkdirSync(outDir, { recursive: true });
      writeFileSync(join(specDir, 'rig.json'), `${JSON.stringify(rig, null, 2)}\n`);
      writeFileSync(join(specDir, 'motion.json'), `${JSON.stringify(got.motion, null, 2)}\n`);
      const spec = specEntries(rig).get('default/track/track');
      try {
        const built = compile({
          rigPath: join(specDir, 'rig.json'),
          motionPath: join(specDir, 'motion.json'),
          outDir,
          // No `--atlas-in`: the rig draws nothing, so its pack declares no
          // region and the flag refuses an empty one.
          imagesDir: lengthsDir,
        });
        return { findings: got.findings, spec, rebuilt: JSON.parse(built.skeletonText) as PathFile, refusal: null };
      } catch (err) {
        return { findings: got.findings, spec, rebuilt: null, refusal: (err as Error).message };
      }
    };

    // -- IG94: a stated array is written into the spec verbatim ---------------
    const forged = JSON.parse(lengthsSource.skeletonText) as PathFile;
    const forgedLengths = measuredLengths.map((n) => Math.round(n * 1.01 * 4) / 4);
    trackOf(forged).lengths = forgedLengths;
    const carried = lengthsTrip(forged, 'carried');
    const planted = lengthsTrip(forged, 'planted', (rig) => {
      const entry = specEntries(rig).get('default/track/track');
      if (entry !== undefined) delete entry.lengths;
    });
    const plantedRebuilt = planted.rebuilt === null ? null : (trackOf(planted.rebuilt).lengths as number[]);
    const carriedProbes = [
      ...(carried.refusal === null ? [] : [`the rebuild was refused: ${carried.refusal}`]),
      ...(JSON.stringify(carried.spec?.lengths) === JSON.stringify(forgedLengths)
        ? []
        : [`the export states lengths ${JSON.stringify(forgedLengths)} and the spec writes ${JSON.stringify(carried.spec?.lengths ?? null)}`]),
      ...(carried.rebuilt === null
        ? []
        : differingJsonPaths(forged, carried.rebuilt).map((path) => `the rebuild differs from the export at ${path}`)),
      ...carried.findings.filter((f) => f.code.includes('LENGTHS')).map((f) => `a lengths finding: ${f.kind} ${f.code} ${f.where}`),
      // The plant: the branch point's spec, `lengths` deleted, re-measures —
      // so a rebuild equal to the export above was not a coincidence.
      ...(plantedRebuilt !== null && JSON.stringify(plantedRebuilt) !== JSON.stringify(forgedLengths) && JSON.stringify(plantedRebuilt) === JSON.stringify(measuredLengths)
        ? []
        : [`with lengths deleted from the spec the rebuild emits ${JSON.stringify(plantedRebuilt)}, which is not rigc's own measurement ${JSON.stringify(measuredLengths)} apart from the export's — the case cannot tell a carry from a re-measure`]),
    ];
    const carriedHeld = carriedProbes.length === 0;
    say(
      'IG94_A_PATHS_STATED_LENGTHS_IS_WRITTEN_INTO_THE_SPEC_VERBATIM_AND_THE_REBUILD_IS_THE_EXPORT',
      carriedHeld,
      probeDetail(
        carriedHeld,
        carriedProbes,
        `an export stating ${JSON.stringify(forgedLengths)} on a weighted open path — numbers its geometry does not ` +
          `measure — ingests with them in the spec and no lengths finding, and rebuilds canonically equal to the ` +
          `export; the same spec with the array deleted rebuilds ${JSON.stringify(plantedRebuilt)} instead`,
        (count) => `${count} thing(s) the stated array did not survive:`,
      ),
      'the file is the record of what was measured. An editor export\'s `lengths` is the editor\'s measurement of the ' +
        'pose the first update hands the path constraint, constraints applied, and rigc does not pose — so the only ' +
        'rebuild that is its export on this field is one that carries the array',
    );

    // -- IG95: an export that omits the array rebuilds with a measured one ----
    const omitted = JSON.parse(lengthsSource.skeletonText) as PathFile;
    delete trackOf(omitted).lengths;
    const omittedTrip = lengthsTrip(omitted, 'omitted');
    const omittedRebuilt = omittedTrip.rebuilt === null ? null : (trackOf(omittedTrip.rebuilt).lengths as number[] | undefined);
    let parserOnSource = 'loaded';
    try {
      skeletonDataFromText(JSON.stringify(omitted), lengthsSource.atlasText);
    } catch (err) {
      parserOnSource = `${(err as Error).constructor.name}: ${(err as Error).message}`;
    }
    const omittedProbes = [
      ...(omittedTrip.refusal === null ? [] : [`the rebuild was refused: ${omittedTrip.refusal}`]),
      ...(omittedTrip.spec !== undefined && !('lengths' in omittedTrip.spec) ? [] : ['the spec states a lengths the export did not']),
      ...(omittedRebuilt !== undefined && omittedRebuilt !== null && omittedRebuilt.length === PATH_LENGTH_OPEN_VERTICES.length / 6
        ? []
        : [`the rebuild carries ${JSON.stringify(omittedRebuilt ?? null)}, where the parser sizes ${PATH_LENGTH_OPEN_VERTICES.length / 6} entries`]),
      ...(JSON.stringify(omittedRebuilt) === JSON.stringify(measuredLengths)
        ? []
        : [`the rebuild measures ${JSON.stringify(omittedRebuilt)} where a build of the same geometry measures ${JSON.stringify(measuredLengths)}`]),
    ];
    const omittedHeld = omittedProbes.length === 0;
    say(
      'IG95_AN_EXPORT_WHOSE_PATH_OMITS_LENGTHS_REBUILDS_WITH_THE_MEASURED_ARRAY_AT_THE_PARSERS_COUNT',
      omittedHeld,
      probeDetail(
        omittedHeld,
        omittedProbes,
        `a path with no \`lengths\` ingests with none in the spec and rebuilds with ${JSON.stringify(omittedRebuilt)}, ` +
          `vertexCount / 3 entries measured as a build of the same geometry measures them. The source itself: ${parserOnSource}`,
        (count) => `${count} thing(s) the omitted array did not become:`,
      ),
      'none of the twelve public exports carries a path, so the shape is generated. It is not one an editor writes — ' +
        'the parser dereferences `map.lengths.length` unconditionally, and the line above says what it does with the ' +
        'source — but a hand-edited file is, and the rebuild of one has to be a file the parser loads',
    );

    // -- IG96: no round trip in this run reports or loses a path's lengths ----
    let pathsSeen = 0;
    const tripProbes: string[] = [];
    for (const [name, trip] of trips) {
      for (const finding of trip.findings) {
        if (finding.code.includes('LENGTHS')) tripProbes.push(`${name}: ${finding.kind} ${finding.code} ${finding.where}`);
      }
      const source = JSON.parse(trip.a.skeletonText) as PathFile;
      const rebuilt = JSON.parse(trip.b.skeletonText) as PathFile;
      const spec = specEntries(trip.rig);
      for (const skin of source.skins) {
        for (const [slot, table] of Object.entries(skin.attachments)) {
          for (const [key, att] of Object.entries(table)) {
            if (att.type !== 'path') continue;
            pathsSeen++;
            const at = `${skin.name}/${slot}/${key}`;
            const stated = spec.get(at)?.lengths;
            const back = rebuilt.skins.find((s) => s.name === skin.name)?.attachments[slot]?.[key]?.lengths;
            if (JSON.stringify(stated) !== JSON.stringify(att.lengths)) {
              tripProbes.push(`${name}: ${at} states ${JSON.stringify(att.lengths)} and the spec writes ${JSON.stringify(stated ?? null)}`);
            }
            if (JSON.stringify(back) !== JSON.stringify(att.lengths)) {
              tripProbes.push(`${name}: ${at} rebuilds ${JSON.stringify(back ?? null)} from ${JSON.stringify(att.lengths)}`);
            }
          }
        }
      }
    }
    tripProbes.push(...floorProbes([[pathsSeen, 1, `${pathsSeen} path attachment(s) across ${trips.size} round trip(s)`]], 'so nothing here read a path'));
    const tripsHeld = tripProbes.length === 0;
    say(
      'IG96_EVERY_ROUND_TRIPS_PATH_CARRIES_ITS_SOURCES_LENGTHS_INTO_THE_SPEC_AND_BACK_AND_NONE_REPORTS_A_LOSS',
      tripsHeld,
      probeDetail(
        tripsHeld,
        tripProbes,
        `${pathsSeen} path attachment(s) across ${trips.size} round trip(s): each spec states its source's lengths, ` +
          'each rebuild carries them, and no trip reports a lengths finding',
        (count) => `${count} thing(s) a round trip did not carry:`,
      ),
      'the reading `IG07` carried two-sided until #804 — *a path\'s lengths are re-measured* — inverted: the finding ' +
        'is gone with the loss it named, and a trip that reported it or dropped the array would be the branch point ' +
        'coming back',
    );
  }

  return bad;
}

/**
 * Whether a rebuilt export can carry IG20's and IG21's plants: one bone with a
 * non-zero `rotation` to halve, and one with none, so that the tolerance case
 * lands on a field the file does not state.
 */
function plantable(skeletonText: string): boolean {
  const bones = boneList(skeletonText);
  return bones.some((b) => typeof b.rotation === 'number' && b.rotation !== 0) && bones.some((b) => b.rotation === undefined);
}

/** The `bones` array of a skeleton file, as plain records. */
function boneList(skeletonText: string): Array<Record<string, unknown>> {
  const parsed = JSON.parse(skeletonText) as Record<string, unknown>;
  const bones = parsed.bones;
  return Array.isArray(bones) ? (bones.filter((b) => typeof b === 'object' && b !== null) as Array<Record<string, unknown>>) : [];
}

/** IG20's edit: the first bone with a non-zero rotation, halved. `null` when there is none. */
function halveFirstBoneRotation(skeletonText: string): { text: string; bone: string; was: number; now: number } | null {
  const parsed = JSON.parse(skeletonText) as Record<string, unknown>;
  const bones = Array.isArray(parsed.bones) ? (parsed.bones as Array<Record<string, unknown>>) : [];
  for (const bone of bones) {
    const was = bone.rotation;
    if (typeof was !== 'number' || was === 0) continue;
    bone.rotation = was / 2;
    return { text: JSON.stringify(parsed), bone: String(bone.name), was, now: was / 2 };
  }
  return null;
}

/** IG21's bone: the first that states no rotation, so the parser's default is the reference. */
function boneWithNoRotation(skeletonText: string): string | null {
  for (const bone of boneList(skeletonText)) if (bone.rotation === undefined) return String(bone.name);
  return null;
}

/** The page whose §2.0 documents what `ingest` prints, read by `IG25` and planted on by `IG26`. */
const INGEST_PAGE = 'docs/INGEST.md';

/** The heading the finding-code table sits under, which is also the fence `IG26` takes away. */
const FINDING_TABLE_HEADING = '#### Every finding code';

/**
 * The finding-code rows a page states: the code, the gutters its cell names and
 * the exit it claims. `null` where the section itself is not there, which is a
 * floor the caller reports rather than an empty table it would read as agreement.
 */
function findingCodeRows(
  doc: string,
): { rows: Map<string, { gutters: string[]; exit: string }>; repeated: string[] } | null {
  const at = doc.indexOf(FINDING_TABLE_HEADING);
  if (at < 0) return null;
  const rest = doc.slice(at + FINDING_TABLE_HEADING.length);
  const ends = rest.search(/\n#{1,4} /);
  const section = ends < 0 ? rest : rest.slice(0, ends);
  const rows = new Map<string, { gutters: string[]; exit: string }>();
  const repeated: string[] = [];
  for (const match of section.matchAll(/^\| (?:<a id="[^"]*"><\/a>)?`([A-Z_<>]+)` \|([^|]*)\|([^|]*)\|/gm)) {
    const code = match[1];
    if (rows.has(code)) {
      repeated.push(code);
      continue;
    }
    rows.set(code, {
      gutters: Object.values(INGEST_GUTTERS)
        .filter((gutter) => match[2].includes(gutter))
        .sort(),
      exit: match[3].replace(/[`\s]/g, ''),
    });
  }
  return { rows, repeated };
}

/**
 * What the page and the module disagree about, one row per disagreement.
 *
 * Both directions, because they are different defects: a code with no row is a
 * finding an agent can only read from the sentence beside it, and a row for a
 * code nothing emits is what a rename leaves behind. The gutter is compared as
 * well, and the exit derived from it rather than read twice — a cell claiming
 * exit 0 under a blocker is the quiet one, since the code count still reconciles.
 */
function findingCodeFaults(
  codes: ReadonlyMap<string, ReadonlySet<IngestFinding['kind']>>,
  stated: { rows: Map<string, { gutters: string[]; exit: string }>; repeated: string[] } | null,
): string[] {
  if (stated === null) {
    return [`${INGEST_PAGE}: no section headed "${FINDING_TABLE_HEADING}", so there is no table to compare against`];
  }
  const faults: string[] = [];
  for (const code of stated.repeated) faults.push(`${code}: the table states it on more than one row`);
  for (const code of [...codes.keys()].sort()) {
    const row = stated.rows.get(code);
    if (row === undefined) {
      faults.push(`${code}: \`src/ingest.ts\` emits it and the table has no row for it`);
      continue;
    }
    const gutters = [...(codes.get(code) ?? [])].map((kind) => INGEST_GUTTERS[kind]).sort();
    if (row.gutters.join(' ') !== gutters.join(' ')) {
      faults.push(
        `${code}: the table's gutter cell names ${row.gutters.join(' ') || 'nothing'} where the source records ` +
          `${gutters.join(' ')}`,
      );
    }
    const exit = gutters.includes(INGEST_GUTTERS.blocker) ? '1' : '0';
    if (row.exit !== exit) faults.push(`${code}: the table states exit ${row.exit} where a ${gutters.join('/')} gutter means ${exit}`);
  }
  for (const code of [...stated.rows.keys()].sort()) {
    if (!codes.has(code)) faults.push(`${code}: the table has a row and no \`note(\` in \`src/ingest.ts\` emits it`);
  }
  return faults;
}

/**
 * An editor export with its header's box replaced by the box rigc writes for
 * it (issue #907): spine-core's `getBounds` over the export itself — no skin
 * set, `Physics.none`, no clipper (`spineSetupBounds`) — on the header's grid (`headerBoxNumber`),
 * spelled in place of the four numbers the editor wrote, every other byte the
 * export's. The corpus suite diffs a rebuild against THIS, because since #907
 * a rebuild's header is not carried from its source but computed, and the
 * editor's own box is its own arithmetic: on the twelve examples it sits up to
 * 0.0071 units from `getBounds` over the same file (`residual`, the largest of
 * the four distances). Diffing against the editor's numbers would measure the
 * editor's arithmetic, not the round trip; diffing against `getBounds` of the
 * SOURCE holds the rebuild's header to the box of the file it was read from,
 * at tolerance 0 — which is a strictly stronger reading than "carried", since
 * it needs every vertex the rebuild draws to be the source's to the bit.
 *
 * Refused by name when the export states no box, or a field outside the one
 * spelling every example uses (`"x": <number>` inside the header block): a
 * substitution that silently did nothing would put the editor's numbers back.
 */
function withRuntimeBox(label: string, sourceText: string, packText: string): { text: string; box: number[]; residual: number } {
  const bounds = spineSetupBounds(loadOracleData(sourceText, packText, label));
  if (bounds === null) throw new Error(`${label}: spine-core bounded nothing, so there is no box to put in the header`);
  const box = bounds.map(headerBoxNumber);
  const open = sourceText.indexOf('"skeleton"');
  const close = sourceText.indexOf('}', open);
  if (open < 0 || close < 0) throw new Error(`${label}: no "skeleton" header block to substitute in`);
  let head = sourceText.slice(open, close);
  const header = (JSON.parse(sourceText) as { skeleton: Record<string, unknown> }).skeleton;
  let residual = 0;
  (['x', 'y', 'width', 'height'] as const).forEach((key, i) => {
    const pattern = new RegExp(`("${key}":\\s*)(-?[0-9][0-9.eE+-]*)`);
    if (typeof header[key] !== 'number' || !pattern.test(head)) throw new Error(`${label}: the header does not state "${key}" as a number, so the substitution has nothing to replace`);
    residual = Math.max(residual, Math.abs((header[key] as number) - bounds[i]));
    head = head.replace(pattern, (_m, lead: string) => `${lead}${JSON.stringify(box[i])}`);
  });
  return { text: sourceText.slice(0, open) + head + sourceText.slice(close), box, residual };
}

/**
 * The one public example export that keys physics timelines — five of the six
 * value tracks, over six animations (`docs/SURVEY_2026-08-22.md` §3.2).
 *
 * Fetched, not tracked, which is why `IG11` reports a HOLE rather than a pass
 * when it is absent: it is the only skeleton this file measures against that
 * nobody in this repository wrote.
 */
const PHYSICS_CORPUS_EXPORT = resolve(ROOT, 'examples/7-anticipation/export/sack-pro.json');

export { runIngestSuite };
