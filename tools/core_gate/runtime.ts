/**
 * ## The runtime poser (issue #1591)
 *
 * After the bounds, every built row once more through the third dumper
 * (`runtimeDump` in `../pose_oracle.ts`): the runtime poser (`src/runtime/`)
 * against the core under `--raw` at the oracle's default samples, whatever
 * flag the run was given, and compared twice at tolerance 0 — by `compare`, and
 * cell by cell over every pose block both sides carry (`strictPoseDiff`, which
 * reads the bones `compare`'s ill-conditioned rule leaves out). The page UVs
 * are the atlas's and are compared by neither. One `RUNTIME` line per row —
 * `IDENTICAL` (covered whole and equal), `SKIP` (refused at load, every
 * missing feature named with how often and where first; or covered in part,
 * every refused animation, every block the core leaves out and events not
 * fired named — the rest compared), `DIFF` with the first difference,
 * `REFUSED` — then one `RUNTIME SKIP feature` line per feature with its rows,
 * a `HOLE` line when no row is covered whole or nothing was compared, and the
 * `RUNTIME GREEN|RED` verdict line counting the rows each way and the poses and
 * values compared. A DIFF or REFUSED turns the run RED; a corpus the runtime
 * poses none of prints a HOLE and the load refusals.
 */
import { readBuildFiles } from './inputs.ts';
import { CoreInputError, readModel } from '../../src/core/index.ts';
import { MODEL_DOCUMENT_FILE } from '../../src/model.ts';
import {
  compareDumps,
  coreDump,
  OracleInputError,
  uvSourceOf,
  type OracleDocument,
  runtimeDump,
  RUNTIME_NO_EVENTS_WHY,
  type RuntimeDump,
} from '../pose_oracle.ts';
import { missingText, RuntimeRefusal, RUNTIME_STAGE, type RuntimeMissing, type RuntimePlant } from '../../src/runtime/index.ts';
import { GATE_OPTIONS, STEPPED_OPTIONS, RAW_TOLERANCE, rawOptions } from './options.ts';
import { type GateVerdict } from './schema.ts';
import { RUNTIME_POSE_BLOCKS, strictPoseDiff } from './pose-cells.ts';
import { type BuiltRow, buildFailed } from './recipes.ts';

/** One built row's third dumper (issue #1591): the runtime poser against the oracle at tolerance 0, or why not. */
export interface RuntimeRow {
  name: string;
  /** IDENTICAL: covered whole and equal. SKIP: refused at load, or animations or events left out, every one named. DIFF: a compared value differs. REFUSED: the build or a document could not be read. */
  verdict: GateVerdict;
  why: string | null;
  /** The model's own refusal, when it was refused at load. */
  refusedAtLoad: readonly RuntimeMissing[] | null;
  /** The animations posed and compared, and those refused with what each misses. */
  covered: string[];
  refusedAnimations: ReadonlyArray<{ animation: string; missing: readonly RuntimeMissing[] }>;
  /** Poses compared (the setup pose and every covered sample) and numbers compared in them, cell by cell. */
  poses: number;
  values: number;
  /** The dump explicitly muted events (`RUNTIME_NO_EVENTS_WHY`). */
  eventsNotFired: boolean;
}

/** Each feature once, with how often and the first object it was found on — a refusal list as a reader reads it. */
export function missingSummary(missing: readonly RuntimeMissing[]): string {
  const by = new Map<string, { n: number; first: RuntimeMissing }>();
  for (const m of missing) {
    const kept = by.get(m.feature);
    if (kept === undefined) by.set(m.feature, { n: 1, first: m });
    else kept.n++;
  }
  return [...by.values()].map(({ n, first }) => `${n > 1 ? `${first.feature} ×${n}` : first.feature} (first: ${missingText(first).slice(first.feature.length + 2)})`).join('; ');
}

/** The oracle's document with only the animations the runtime posed, for a like-for-like comparison. */
function coveredOf(oracle: OracleDocument, covered: ReadonlySet<string>): OracleDocument {
  return { ...oracle, animations: oracle.animations === null ? null : oracle.animations.filter((a) => covered.has(a.name)) };
}

/** One built output directory's runtime row; `plant` is handed to the runtime's load, which is how a control plants a misreading. */
export function runtimeRow(name: string, outDir: string, plant: RuntimePlant = {}): RuntimeRow {
  const files = readBuildFiles(outDir, ['skeleton.atlas', MODEL_DOCUMENT_FILE]);
  if ('why' in files) return { name, verdict: 'REFUSED', why: files.why, refusedAtLoad: null, covered: [], refusedAnimations: [], poses: 0, values: 0, eventsNotFired: false };
  const [atlas, model] = files.texts;
  return runtimeOfTexts(name, model, atlas, plant);
}

/** `runtimeRow` over the model and atlas texts, for a document a control wrote itself (an empty atlas text: no page UVs on either side). */
export function runtimeOfTexts(name: string, modelText: string, atlasText: string, plant: RuntimePlant = {}, skin = 'all', physics: 'none' | 'step' = 'none'): RuntimeRow {
  const options = { ...rawOptions(physics === 'step' ? STEPPED_OPTIONS : GATE_OPTIONS, true), skin };
  const empty = (verdict: GateVerdict, why: string, refusedAtLoad: readonly RuntimeMissing[] | null = null): RuntimeRow => ({ name, verdict, why, refusedAtLoad, covered: [], refusedAnimations: [], poses: 0, values: 0, eventsNotFired: false });
  let rt: RuntimeDump;
  let oracle: OracleDocument;
  try {
    const doc = readModel(modelText, `${name}: ${MODEL_DOCUMENT_FILE}`);
    try {
      rt = runtimeDump(doc, options, plant);
    } catch (err) {
      if (err instanceof RuntimeRefusal) return empty('SKIP', `refused at load — ${missingSummary(err.missing)}`, err.missing);
      throw err;
    }
    oracle = coreDump(doc, options, {}, atlasText === '' ? null : uvSourceOf(atlasText, modelText));
  } catch (err) {
    if (err instanceof OracleInputError || err instanceof CoreInputError) return empty('REFUSED', err.message);
    throw err;
  }
  const covered = rt.document.animations?.map((a) => a.name) ?? [];
  const eventsNotFired = (rt.document.absent ?? []).some((x) => x[0] === 'animations.events');
  const base = { name, refusedAtLoad: null, covered, refusedAnimations: rt.refused, eventsNotFired };
  const oracleSide = coveredOf(oracle, new Set(covered));
  const c = compareDumps(withoutUvs(oracleSide), withoutUvs(rt.document), RAW_TOLERANCE);
  const strict = strictPoseDiff(oracleSide, rt.document);
  const figures = { poses: strict.poses, values: strict.values };
  if (physics === 'none' && c.identical && strict.first === null) {
    const stepped = runtimeOfTexts(name, modelText, atlasText, plant, skin, 'step');
    figures.poses += stepped.poses;
    figures.values += stepped.values;
    if (stepped.verdict === 'DIFF' || stepped.verdict === 'REFUSED') return { ...base, ...figures, verdict: stepped.verdict, why: `stepped: ${stepped.why}` };
  }
  if (!c.identical) return { ...base, ...figures, verdict: 'DIFF', why: `compare: ${c.first}` };
  if (strict.first !== null) return { ...base, ...figures, verdict: 'DIFF', why: `cell by cell: ${strict.first}` };
  const skipped: string[] = [];
  for (const r of rt.refused) skipped.push(`animation "${r.animation}" refused — ${missingSummary(r.missing)}`);
  for (const [block, why] of oracleSide.absent ?? []) if (!block.endsWith('.uvs') && RUNTIME_POSE_BLOCKS.some((b) => block.endsWith(`.${b}`))) skipped.push(`${block} left out by the oracle — ${why}`);
  if (eventsNotFired) skipped.push(`events: not fired (${RUNTIME_NO_EVENTS_WHY})`);
  return { ...base, ...figures, verdict: skipped.length === 0 ? 'IDENTICAL' : 'SKIP', why: skipped.length === 0 ? null : skipped.join(' | ') };
}

/**
 * A document with its page UVs emptied and no longer named absent: the UVs are
 * the atlas's and the runtime writes none (`RUNTIME_NO_UVS_WHY`), so both
 * sides are handed to `compare` without them rather than as one side's SKIP.
 */
function withoutUvs(d: OracleDocument): OracleDocument {
  return {
    ...d,
    absent: (d.absent ?? []).filter((x) => !x[0].endsWith('.uvs')),
    setup: { ...d.setup, uvs: [] },
    animations: d.animations === null ? null : d.animations.map((a) => ({ ...a, samples: a.samples.map((x) => ({ ...x, uvs: [] })) })),
  };
}

/** Every built row's runtime row, a refused build chain named. */
export function runtimeBuilt(built: readonly BuiltRow[], plant: RuntimePlant = {}): RuntimeRow[] {
  return built.map((r) => (buildFailed(r) ? { name: r.name, verdict: 'REFUSED' as const, why: `the build chain exited ${JSON.stringify(r.exits)}`, refusedAtLoad: null, covered: [], refusedAnimations: [], poses: 0, values: 0, eventsNotFired: false } : runtimeRow(r.name, r.out, plant)));
}

/**
 * The runtime rows' lines and their verdict line: GREEN with no row DIFF or
 * REFUSED. A corpus the runtime poses none of compares nothing, which is a
 * HOLE line and not a pass: the count of rows covered whole, partly and
 * refused is printed beside it, and each feature that refused one, with its
 * rows.
 */
export function runtimeLines(rows: readonly RuntimeRow[]): { lines: string[]; ok: boolean } {
  const lines = rows.map(
    (r) =>
      `  RUNTIME ${r.verdict.padEnd(9)} ${r.name}: ` +
      (r.refusedAtLoad === null && r.verdict !== 'REFUSED' ? `${r.poses} pose(s) and ${r.values} value(s) compared at tolerance 0, ${r.covered.length} animation(s) posed, ${r.refusedAnimations.length} refused` : '') +
      (r.why === null ? '' : `${r.refusedAtLoad === null && r.verdict !== 'REFUSED' ? ' — ' : ''}${r.why}`),
  );
  const count = (v: GateVerdict): number => rows.filter((r) => r.verdict === v).length;
  const atLoad = rows.filter((r) => r.refusedAtLoad !== null);
  const partly = rows.filter((r) => r.verdict === 'SKIP' && r.refusedAtLoad === null);
  const poses = rows.reduce((n, r) => n + r.poses, 0);
  const values = rows.reduce((n, r) => n + r.values, 0);
  const features = new Map<string, Set<string>>();
  for (const r of rows) for (const m of [...(r.refusedAtLoad ?? []), ...r.refusedAnimations.flatMap((x) => x.missing)]) features.set(m.feature, (features.get(m.feature) ?? new Set()).add(r.name));
  for (const r of rows) if (r.eventsNotFired) features.set('events (not fired; posed)', (features.get('events (not fired; posed)') ?? new Set()).add(r.name));
  for (const [f, names] of [...features].sort((x, y) => (x[0] < y[0] ? -1 : 1))) lines.push(`  RUNTIME SKIP feature ${f}: ${names.size} row(s) — ${[...names].join(', ')}`);
  if (count('IDENTICAL') === 0) lines.push(`  HOLE  runtime: no row is posed whole by the runtime poser (stage ${RUNTIME_STAGE}), so no model was held to the oracle in full`);
  if (poses === 0) lines.push(`  HOLE  runtime: the runtime poser posed nothing in this corpus, so the third dumper compared nothing`);
  const ok = count('DIFF') === 0 && count('REFUSED') === 0;
  lines.push(
    `RUNTIME ${ok ? 'GREEN' : 'RED'} — ${rows.length} row(s): the runtime poser (stage ${RUNTIME_STAGE}) against the oracle at tolerance 0, --raw doubles, compared and cell by cell: ` +
      `${count('IDENTICAL')} covered whole and IDENTICAL, ${partly.length} covered in part (SKIP, every animation or block left out named), ${atLoad.length} refused at load (SKIP, every feature named), ${count('DIFF')} DIFF, ${count('REFUSED')} REFUSED; ` +
      `${poses} pose(s), ${values} value(s) compared (issue #1591)`,
  );
  return { lines, ok };
}
