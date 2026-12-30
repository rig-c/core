/**
 * ## No skin set (issue #1051)
 *
 * After the census, the rows posed with no skin set — both dumpers under
 * `--skin none` (`NOSKIN_OPTIONS`; `--raw` with the run), the state `render`
 * without `--skin`, A10's walk and `validate()` pose in: each corpus row
 * whose document declares skins and no `default` one, or a `default` skin
 * naming a skin-required bone or constraint (`noSkinClass`), and three
 * hand-written probes built through `ingest` and `compile`
 * (`noSkinProbeSkeleton`: no default skin, a default skin naming members, a
 * plain default for contrast). Each prints a `NOSKIN` line — every posed
 * block judged alone, the stepped run under the same option, and every bone
 * unposed in either pose compared to the bit (`compareUnposed`, the
 * runtime's fresh reading classing HISTORY) — then a `NO SKIN` verdict line;
 * a corpus with no row in the class prints a HOLE naming the probes as the
 * only reading. A DIFF or REFUSED there turns the run RED. `--walk` walks the
 * same three probes beside the inactive-bone ones.
 */
import { PAIR_AND_MODEL, readBuildFiles } from './inputs.ts';
import { join } from 'node:path';
import { CoreInputError, readModel, type CompiledDocument } from '../../src/core/index.ts';
import { MODEL_DOCUMENT_FILE } from '../../src/model.ts';
import { CORE_DEFAULT_SKIN } from '../../src/core/skins.ts';
import {
  compareDumps,
  coreDump,
  dumpSkeleton,
  loadOracleData,
  ORACLE_DEFAULT_TOL,
  OracleInputError,
  uvSourceOf,
  type OracleOptions,
  compareUnposed,
  ORACLE_NO_SKIN,
  type SkinViewOf,
} from '../pose_oracle.ts';
import { GATE_OPTIONS, RAW_TOLERANCE, rawOptions } from './options.ts';
import { type SteppedRow, GATE_BLOCKS, type GateBlock, type GateVerdict, type BlockVerdict } from './schema.ts';
import { firstBlockDiff, judgeBlocks } from './blocks.ts';
import { steppedRun } from './stepped.ts';
import { type BuiltRow, buildFailed } from './recipes.ts';

/** The options the no-skin run takes both dumps under: the gate's, with no skin set (`--skin none`). */
export const NOSKIN_OPTIONS: OracleOptions = { ...GATE_OPTIONS, skin: ORACLE_NO_SKIN };

/** What sets a document apart with no skin set: skins and none named `default`, or a `default` skin naming a skin-required bone or constraint — `null` for a document the default skin's view already poses. */
export function noSkinClass(doc: CompiledDocument): string | null {
  if (doc.skins.length === 0) return null;
  const fallback = doc.skins.find((k) => k.name === CORE_DEFAULT_SKIN);
  if (fallback === undefined) return 'no default skin';
  const members = fallback.bones.length + Object.values(fallback.constraints).reduce((n, names) => n + names.length, 0);
  return members > 0 ? 'a default skin naming skin-required members' : null;
}

/** One build posed with no skin set by both dumpers (issue #1051). */
export interface NoSkinRow {
  name: string;
  /** `noSkinClass` of the document, or `null` for a probe whose view the default skin's already poses (the contrast). */
  class: string | null;
  verdict: GateVerdict;
  why: string | null;
  blocks: Record<GateBlock, { verdict: BlockVerdict; why: string | null; worst?: number }> | null;
  boneSamples: number;
  slotRows: number;
  /** The setup's drawn attachments compared, and the skin-required bones inactive at setup on the spine-core side. */
  attachmentRows: number;
  inactive: number;
  stepped: SteppedRow | null;
  /** `pose_oracle unposed`'s comparison: every bone unposed in either pose, to the bit and the sign of zero; HISTORY by the runtime's own second reading. */
  unposed: { boneSamples: number; exact: number; history: number; first: string | null } | null;
}

/**
 * Both dumpers with no skin set (`NOSKIN_OPTIONS`, `--raw` when `raw`) on one
 * build: each posed block judged alone, the stepped run under the same
 * option, and the unposed bones compared to the bit (`compareUnposed`, the
 * runtime's fresh reading classing HISTORY). A refusal is REFUSED, by name.
 */
export function noSkinRun(name: string, outDir: string, raw = false, view?: SkinViewOf): NoSkinRow {
  const skeleton = join(outDir, 'skeleton.json');
  const model = join(outDir, MODEL_DOCUMENT_FILE);
  const refused = (why: string, klass: string | null = null): NoSkinRow => ({ name, class: klass, verdict: 'REFUSED', why, blocks: null, boneSamples: 0, slotRows: 0, attachmentRows: 0, inactive: 0, stepped: null, unposed: null });
  const files = readBuildFiles(outDir, PAIR_AND_MODEL);
  if ('why' in files) return refused(files.why);
  const [skeletonText, atlasText, modelText] = files.texts;
  let klass: string | null = null;
  try {
    const doc = readModel(modelText, model);
    klass = noSkinClass(doc);
    const data = loadOracleData(skeletonText, atlasText, skeleton);
    const options = rawOptions(NOSKIN_OPTIONS, raw);
    const tol = raw ? RAW_TOLERANCE : { xy: ORACLE_DEFAULT_TOL, m: ORACLE_DEFAULT_TOL };
    const spine = dumpSkeleton(data, options);
    const core = coreDump(doc, options, {}, uvSourceOf(atlasText, modelText), view);
    const whole = compareDumps(spine, core, tol);
    const { blocks } = judgeBlocks(spine, core, tol);
    const stepped = steppedRun(skeletonText, atlasText, skeleton, modelText, model, {}, tol, ORACLE_NO_SKIN, undefined, raw, view);
    const signed: OracleOptions = { ...NOSKIN_OPTIONS, signed: true };
    const u = compareUnposed(dumpSkeleton(data, signed), coreDump(doc, signed, {}, null, view), dumpSkeleton(data, { ...signed, fresh: true }));
    const unposed = { boneSamples: u.boneSamples, exact: u.exact, history: u.history, first: u.findings[0] ?? null };
    const inactive = (spine.setup.bones ?? []).filter((r) => r[7] === 0).length;
    const skipped = GATE_BLOCKS.filter((b) => blocks[b].verdict === 'SKIP');
    const counts = { boneSamples: whole.boneSamples, slotRows: core.setup.slots?.length ?? 0, attachmentRows: core.setup.attachments?.length ?? 0, inactive, stepped, unposed };
    if (!whole.identical) return { name, class: klass, verdict: 'DIFF', why: whole.first, blocks, ...counts };
    const diff = firstBlockDiff(blocks);
    if (diff !== null) return { name, class: klass, verdict: 'DIFF', why: diff, blocks, ...counts };
    if (stepped.verdict === 'DIFF') return { name, class: klass, verdict: 'DIFF', why: `stepped: ${stepped.why}`, blocks, ...counts };
    if (unposed.first !== null) return { name, class: klass, verdict: 'DIFF', why: `unposed: ${unposed.first}`, blocks, ...counts };
    if (skipped.length > 0) return { name, class: klass, verdict: 'SKIP', why: skipped.map((b) => `${b}: ${blocks[b].why}`).join(' | '), blocks, ...counts };
    return { name, class: klass, verdict: 'IDENTICAL', why: null, blocks, ...counts };
  } catch (err) {
    if (err instanceof OracleInputError || err instanceof CoreInputError) return refused(err.message, klass);
    throw err;
  }
}

/**
 * The no-skin run's rows: each built corpus row whose document is in the
 * class (`noSkinClass`), and the probes. A corpus none of whose rows is in
 * the class prints a HOLE naming the probes as the run's only reading.
 */
export function noSkinBuilt(built: readonly BuiltRow[], probes: readonly BuiltRow[], raw = false): NoSkinRow[] {
  const corpus = built.filter((r) => {
    // The main gate reports failed builds and unreadable models. Only classified rows run again here.
    if (buildFailed(r)) return false;
    const model = readBuildFiles(r.out, [MODEL_DOCUMENT_FILE]);
    if ('why' in model) return false;
    try {
      return noSkinClass(readModel(model.texts[0])) !== null;
    } catch (err) {
      if (err instanceof CoreInputError) return false;
      throw err;
    }
  });
  return [...corpus, ...probes].map((r) => (buildFailed(r) ? { name: r.name, class: null, verdict: 'REFUSED' as const, why: `the build chain exited ${JSON.stringify(r.exits)}`, blocks: null, boneSamples: 0, slotRows: 0, attachmentRows: 0, inactive: 0, stepped: null, unposed: null } : noSkinRun(r.name, r.out, raw)));
}

/** The no-skin run's lines and its verdict. */
export function noSkinLines(rows: readonly NoSkinRow[]): { lines: string[]; ok: boolean } {
  const lines: string[] = [];
  for (const r of rows) {
    lines.push(
      `  NOSKIN ${r.verdict.padEnd(9)} ${r.name} (${r.class ?? 'the default skin\'s view'})` +
        (r.blocks === null ? '' : ` [${GATE_BLOCKS.map((b) => `${b} ${r.blocks?.[b].verdict}`).join(', ')}]`) +
        `: ${r.boneSamples} bone-sample(s), ${r.slotRows} slot row(s), ${r.attachmentRows} attachment row(s) at setup, ${r.inactive} bone(s) inactive at setup` +
        (r.stepped === null ? '' : `; stepped ${r.stepped.verdict}`) +
        (r.unposed === null ? '' : `; ${r.unposed.exact} of ${r.unposed.boneSamples} unposed bone-sample(s) equal to the bit, ${r.unposed.history} HISTORY`) +
        (r.why === null ? '' : ` — ${r.why}`),
    );
  }
  if (!rows.some((r) => !r.name.startsWith('probe/'))) lines.push('  HOLE  no skin: no corpus row declares skins and no default one, or a default skin naming a skin-required member — the probes are the run\'s only reading');
  const count = (v: GateVerdict): number => rows.filter((r) => r.verdict === v).length;
  const ok = count('DIFF') === 0 && count('REFUSED') === 0 && rows.length > 0;
  lines.push(`NO SKIN ${ok ? 'GREEN' : 'RED'} — ${rows.length} row(s) posed with no skin set (--skin none): ${count('IDENTICAL')} IDENTICAL, ${count('SKIP')} SKIP, ${count('DIFF')} DIFF, ${count('REFUSED')} REFUSED; ${rows.reduce((n, r) => n + r.boneSamples, 0)} bone-sample(s), ${rows.reduce((n, r) => n + (r.unposed?.boneSamples ?? 0), 0)} unposed bone-sample(s) to the bit`);
  return { lines, ok };
}
