/**
 * ## Per row
 *
 * `tools/pose_oracle.ts`'s two dumpers on the build in `{{out}}`: `dump` of
 * `skeleton.json` + `skeleton.atlas` (spine-core) and `dump --core` of
 * `skeleton.model.json`, both under the default options (grid, nine samples,
 * every skin, no physics), then `compare`. Each block the core poses —
 * `setup.bones`, `setup.slots`, `setup.drawOrder`, `setup.attachments`,
 * `setup.clips`, `setup.clipped`, and a sample's `bones`, `slots`,
 * `drawOrder`, `attachments`, `clips`, `clipped` and `events` (`GATE_BLOCKS`;
 * the sample's draw order, attachments, clips and events and the setup's draw
 * order since issue #955, both `clipped` blocks since issue #964, with a
 * clipping census — `CLIPPED_CENSUS_FIELDS` — off the spine-core dump; both
 * `uvs` blocks since issue #967, the core reading the build's
 * `skeleton.atlas` beside the model, judged at tolerance 0 and with a census
 * of what they reach — `UV_CENSUS_FIELDS`) — is
 * judged on its own, by a
 * `compare` of the spine-core dump against the core's with the other posed
 * blocks left out, and reads:
 *
 *   - `IDENTICAL` — the block agrees;
 *   - `SKIP` — the core left the block out, with the construct it names (a
 *     path walking a slot whose placeholder skins fill differently, or
 *     another case `src/core/constraints_path.ts` names, or a slider keying a
 *     constraint timeline, for the bones — every constraint kind is posed
 *     since issue #938; a slider keying a slot on such a row, or skins
 *     disagreeing over a placeholder — under the merged view only, and
 *     judged per skin below — for the slots; either of those, a shown
 *     region whose atlas rectangle is `null`, or a deform or sequence
 *     timeline moving a record several skins fill, for the attachments; a
 *     slider keying the draw order on a row whose bones are absent, for the
 *     draw order), so the row holds nothing about it;
 *   - `DIFF` — with the first difference.
 *
 * The row's own verdict is `DIFF` when any block is (or the whole comparison
 * is), `IDENTICAL` when every block is, `SKIP` otherwise — naming the blocks
 * skipped — and `REFUSED` when the build chain exited non-zero or a document
 * could not be read; a refused row is not measured and says why. Under the
 * row, one line per animation (issue #936): its verdict on each sample
 * block, and the first difference of a DIFF.
 *
 * ## Per skin (issue #932)
 *
 * The run above poses every skin merged (`--skin all`), which is the
 * instrument's view and not a state a runtime is ever in: a placeholder
 * several skins fill shows the last of them in the Spine file's order,
 * which the model does not hold, so the core leaves such a block out. A row
 * whose model declares several skins is therefore run once more per skin,
 * both dumpers under `--skin <name>` (the named skin's record, else the
 * default skin's; the named skin's bones and constraint lists alone —
 * `src/core/skins.ts`), each block judged alone as above, the stepped run
 * too. A block the merged run leaves out and every skin's run poses is
 * judged by those runs — DIFF when any skin's is, IDENTICAL otherwise, its
 * reason saying so — and a skin's DIFF makes the row DIFF, naming the skin.
 * The merged run stays: it is what the rosters are compared on, and a
 * block it poses is judged there as before. A row declaring one skin (or
 * none) is not run again: its one skin and the merged view are the same
 * pose — measured on the nineteen tree rows, spine-core's dump under
 * `--skin <its skin>` equals its `--skin all` dump in every block
 * (`CN05`) — so the per-skin runs cost nothing on a one-skin corpus. Each
 * skin's verdict prints under its row, the verdict line counts the rows
 * declaring several skins and their runs, and a corpus with none prints a
 * `per skin` HOLE.
 */
import { PAIR_AND_MODEL, readBuildFiles } from './inputs.ts';
import { join } from 'node:path';
import { CoreInputError, readModel } from '../../src/core/index.ts';
import { type TimelinePlant } from '../../src/core/animation.ts';
import { MODEL_DOCUMENT_FILE } from '../../src/model.ts';
import { type Recipe } from '../emit_hashes.ts';
import { type UvReading } from '../../src/core/uvs.ts';
import {
  compareDumps,
  coreDump,
  dumpSkeleton,
  loadOracleData,
  ORACLE_DEFAULT_TOL,
  OracleInputError,
  uvSourceOf,
  type OracleComparison,
  type OracleOptions,
} from '../pose_oracle.ts';
import { GATE_OPTIONS, STEPPED_OPTIONS, RAW_TOLERANCE, rawOptions } from './options.ts';
import {
  type SteppedRow,
  type CensusRow,
  type SlotCensusRow,
  type AttachmentCensusRow,
  type ConstraintCensusRow,
  type PathCensusRow,
  GATE_BLOCKS,
  type GateBlock,
  type AnimationCensusRow,
  type AnimationVerdict,
  type BlockVerdict,
  type GateRow,
  type SkinRun,
  type ClippedCensusRow,
  type UvCensusRow,
} from './schema.ts';
import { censusOf, slotCensusOf, animationCensusOf, attachmentCensusOf } from './model-census.ts';
import { constraintCensusOf, pathCensusOf } from './constraint-census.ts';
import { clippedCensusOf, uvCensusOf } from './drawing-census.ts';
import { firstBlockDiff, judgeBlocks, promotePerSkin, combineStepped } from './blocks.ts';
import { steppedRun } from './stepped.ts';
import { type BuiltRow, buildFailed, buildRecipes } from './recipes.ts';

/** One built row: both dumps, the comparisons — whole and per block — and the census. `plant` replaces a part of the core (a control's plant), `uvReading` a rejected page-UV reading (`src/core/uvs.ts`), `raw` every dump under `--raw` (issue #966). */
export function gateBuild(name: string, outDir: string, plant: TimelinePlant = {}, uvReading?: UvReading, raw = false): GateRow {
  const skeleton = join(outDir, 'skeleton.json');
  const model = join(outDir, MODEL_DOCUMENT_FILE);
  const refused = (why: string): GateRow => ({ name, verdict: 'REFUSED', why, blocks: null, boneSamples: 0, slotRows: 0, worstXy: 0, worstM: 0, census: null, slotCensus: null, attachmentRows: 0, vertices: 0, attachmentCensus: null, constraintCensus: null, pathCensus: null, animations: [], animationCensus: null });
  const files = readBuildFiles(outDir, PAIR_AND_MODEL);
  if ('why' in files) return refused(files.why);
  const [skeletonText, atlasText, modelText] = files.texts;
  let c: OracleComparison;
  let census: CensusRow;
  let slotCensus: SlotCensusRow;
  let animationCensus: AnimationCensusRow;
  const blocks = {} as Record<GateBlock, { verdict: BlockVerdict; why: string | null; worst?: number }>;
  const perAnimation = new Map<string, AnimationVerdict>();
  let slotRows = 0;
  let attachmentCensus: AttachmentCensusRow;
  let constraintCensus: ConstraintCensusRow;
  let pathCensus: PathCensusRow;
  let stepped: SteppedRow;
  let attachmentRows = 0;
  let clippedCensus: ClippedCensusRow;
  let uvCensus: UvCensusRow;
  const perSkin: SkinRun[] = [];
  // What the per-skin runs compared, added to the merged run's figures.
  const extra = { boneSamples: 0, slotRows: 0, attachmentRows: 0, worstXy: 0, worstM: 0 };
  try {
    const spine = dumpSkeleton(loadOracleData(skeletonText, atlasText, skeleton), rawOptions(GATE_OPTIONS, raw));
    const modelDoc = readModel(modelText, model);
    // The core's page UVs read the build's own atlas beside the model (issue #967): the model carries no page layout.
    const uv = uvSourceOf(atlasText, modelText, uvReading);
    const core = coreDump(modelDoc, rawOptions(GATE_OPTIONS, raw), plant, uv);
    const tol = raw ? RAW_TOLERANCE : { xy: ORACLE_DEFAULT_TOL, m: ORACLE_DEFAULT_TOL };
    c = compareDumps(spine, core, tol);
    clippedCensus = clippedCensusOf(spine);
    uvCensus = uvCensusOf(modelDoc, uvSourceOf(atlasText, modelText), GATE_OPTIONS);
    const judged = judgeBlocks(spine, core, tol);
    Object.assign(blocks, judged.blocks);
    for (const [k, v] of judged.animations) perAnimation.set(k, v);
    // A row declaring several skins is posed once per skin as well (issue #932): the merged view is an artefact of the instrument, each skin a state a runtime is in.
    if (modelDoc.skins.length > 1) {
      for (const k of modelDoc.skins) {
        const options: OracleOptions = rawOptions({ ...GATE_OPTIONS, skin: k.name }, raw);
        const spineK = dumpSkeleton(loadOracleData(skeletonText, atlasText, skeleton), options);
        const coreK = coreDump(modelDoc, options, plant, uv);
        const whole = compareDumps(spineK, coreK, tol);
        const j = judgeBlocks(spineK, coreK, tol);
        const diff = firstBlockDiff(j.blocks);
        const skippedK = GATE_BLOCKS.filter((b) => j.blocks[b].verdict === 'SKIP');
        extra.boneSamples += whole.boneSamples;
        extra.worstXy = Math.max(extra.worstXy, whole.worstXy);
        extra.worstM = Math.max(extra.worstM, whole.worstM);
        if (j.blocks['setup.slots'].verdict !== 'SKIP') extra.slotRows += coreK.setup.slots?.length ?? 0;
        if (j.blocks['setup.attachments'].verdict !== 'SKIP') extra.attachmentRows += coreK.setup.attachments?.length ?? 0;
        if (j.blocks['setup.clips'].verdict !== 'SKIP') extra.attachmentRows += coreK.setup.clips?.length ?? 0;
        const steppedK = steppedRun(skeletonText, atlasText, skeleton, modelText, model, plant, tol, k.name, uvReading, raw);
        perSkin.push({
          skin: k.name,
          verdict: !whole.identical || diff !== null ? 'DIFF' : skippedK.length > 0 ? 'SKIP' : 'IDENTICAL',
          why: !whole.identical ? whole.first : diff !== null ? diff : skippedK.length > 0 ? skippedK.map((b) => `${b}: ${j.blocks[b].why}`).join(' | ') : null,
          blocks: j.blocks,
          animations: [...j.animations.values()],
          stepped: steppedK,
        });
      }
      promotePerSkin(blocks, perAnimation, perSkin);
    }
    if (core.setup.slots !== null) slotRows = core.setup.slots.length;
    attachmentRows = (core.setup.attachments?.length ?? 0) + (core.setup.clips?.length ?? 0);
    const reflecting = new Set(spine.setup.bones.filter((b) => b[3] !== null && b[4] !== null && b[5] !== null && b[6] !== null && b[3] * b[6] - b[4] * b[5] < 0).map((b) => b[0]));
    census = censusOf(modelText, reflecting);
    slotCensus = slotCensusOf(modelText);
    animationCensus = animationCensusOf(modelText);
    const sheared = new Set(spine.setup.bones.filter((b) => b[3] !== null && b[4] !== null && b[5] !== null && b[6] !== null && Math.abs(b[3] * b[4] + b[5] * b[6]) > 1e-6).map((b) => b[0]));
    attachmentCensus = attachmentCensusOf(modelText, reflecting, sheared);
    constraintCensus = constraintCensusOf(modelText);
    pathCensus = pathCensusOf(modelText);
    stepped = steppedRun(skeletonText, atlasText, skeleton, modelText, model, plant, tol, STEPPED_OPTIONS.skin, uvReading, raw);
  } catch (err) {
    if (err instanceof OracleInputError || err instanceof CoreInputError) return refused(err.message);
    throw err;
  }
  const animations = [...perAnimation.values()];
  const setupRow = c.rows.find((x) => x.name === '(setup)');
  const base = {
    name, blocks, boneSamples: c.boneSamples + extra.boneSamples, slotRows: slotRows + extra.slotRows, worstXy: Math.max(c.worstXy, extra.worstXy), worstM: Math.max(c.worstM, extra.worstM), census, slotCensus,
    attachmentRows: attachmentRows + extra.attachmentRows, vertices: setupRow?.vertices ?? 0, attachmentCensus, constraintCensus, pathCensus, animations, animationCensus, stepped: combineStepped(stepped, perSkin), clippedCensus, uvCensus, perSkin,
  };
  if (!c.identical) return { ...base, verdict: 'DIFF', why: c.first };
  const redSkin = perSkin.find((k) => k.verdict === 'DIFF');
  if (redSkin !== undefined) return { ...base, verdict: 'DIFF', why: `--skin ${JSON.stringify(redSkin.skin)}: ${redSkin.why}` };
  const diff = firstBlockDiff(blocks);
  if (diff !== null) return { ...base, verdict: 'DIFF', why: diff };
  const skipped = GATE_BLOCKS.filter((b) => blocks[b].verdict === 'SKIP');
  if (skipped.length > 0) return { ...base, verdict: 'SKIP', why: skipped.map((b) => `${b}: ${blocks[b].why}`).join(' | ') };
  return { ...base, verdict: 'IDENTICAL', why: null };
}

/** Built rows gated; `plant` replaces a part of the core on every row (a control's plant), `uvReading` a rejected page-UV reading, `raw` every dump under `--raw` (issue #966). */
export function gateBuilt(built: readonly BuiltRow[], plant: TimelinePlant = {}, uvReading?: UvReading, raw = false): GateRow[] {
  return built.map((r) =>
    buildFailed(r)
      ? { name: r.name, verdict: 'REFUSED' as const, why: `the build chain exited ${JSON.stringify(r.exits)}`, blocks: null, boneSamples: 0, slotRows: 0, worstXy: 0, worstM: 0, census: null, slotCensus: null, attachmentRows: 0, vertices: 0, attachmentCensus: null, constraintCensus: null, pathCensus: null, animations: [], animationCensus: null }
      : gateBuild(r.name, r.out, plant, uvReading, raw),
  );
}

/** Every recipe built into `work` and gated, in name order. */
export function gateRecipes(recipes: readonly Recipe[], work: string, root: string, progress: (line: string) => void = () => {}, plant: TimelinePlant = {}, raw = false): GateRow[] {
  return gateBuilt(buildRecipes(recipes, work, root, progress), plant, undefined, raw);
}
