/**
 * ## The header's box (issue #907)
 *
 * Every row once more, in process: rigc's setup-pose bounding box over the
 * model document (`setupBounds` in `src/core/raw.ts`) against spine-core's
 * `getBounds` over the Spine pair (`spineSetupBounds` in `../pose_oracle.ts`)
 * at tolerance 0, and the header `build` wrote against that box on the
 * header's grid (`headerBoxNumber`, `boundsRow`). One `BOUNDS` line per row and a `BOUNDS GREEN|RED` verdict
 * line after the no-skin block; a DIFF or REFUSED row turns the run RED, and
 * a row the core cannot pose is SKIP, naming why, with the header carrying no
 * box.
 */
import { PAIR_AND_MODEL, missingBuildFiles, readBuildFiles } from './inputs.ts';
import { CoreInputError, readModel, type CorePlant } from '../../src/core/index.ts';
import { MODEL_DOCUMENT_FILE } from '../../src/model.ts';
import { headerBoxNumber } from '../../src/compile.ts';
import { setupBounds } from '../../src/core/raw.ts';
import { loadOracleData, OracleInputError, spineSetupBounds } from '../pose_oracle.ts';
import { type BuiltRow, buildFailed } from './recipes.ts';

/**
 * One build's setup-pose bounding box read three ways (issue #907): rigc's
 * core over the model document (`setupBounds`, `src/core/raw.ts`),
 * spine-core's `getBounds` over the Spine pair (`spineSetupBounds` in
 * `../pose_oracle.ts`: no skin set, `Physics.none`, no clipper), and the box
 * the header of `skeleton.json` carries.
 *
 * `IDENTICAL` when the core's box equals spine-core's in full doubles —
 * tolerance 0, the four numbers compared with `===` — and the header carries
 * each one on the header's grid (`headerBoxNumber`), or, where spine-core bounded nothing or the
 * model declares no stage (issue #578), carries no box at all; `SKIP` when the
 * core leaves the setup pose out (a construct its cuts do not pose, named) and
 * the header accordingly carries no box — nothing was compared, and the row
 * says why; `DIFF` naming the first disagreement otherwise; `REFUSED` when the
 * build wrote no pair or a side could not read it.
 */
export interface BoundsRow {
  name: string;
  verdict: 'IDENTICAL' | 'SKIP' | 'DIFF' | 'REFUSED';
  why: string | null;
  core: number[] | null;
  spine: number[] | null;
  header: number[] | null;
  /** Whether the model document declares a stage — the one input that says the header carries no box (issue #578). */
  staged: boolean;
}

// loadOracleData has already parsed the JSON. Omitted origins default to
// zero only inside a box with both extents. A partial box is never "no box".
function headerBoxOf(skeletonText: string, name: string): number[] | null {
  const head = (JSON.parse(skeletonText) as { skeleton?: Record<string, unknown> }).skeleton ?? {};
  if (['x', 'y', 'width', 'height'].every((key) => head[key] === undefined)) return null;
  const field = (key: string): number => {
    const value = head[key];
    if (value === undefined && (key === 'x' || key === 'y')) return 0;
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      throw new OracleInputError(`${name}: skeleton.json: skeleton.${key} is ${String(value)}, expected a finite number`);
    }
    return value;
  };
  return ['x', 'y', 'width', 'height'].map(field);
}

/** One built output directory's bounds row; `plant` is handed to the core's side, which is how a control plants a misreading. */
export function boundsRow(name: string, outDir: string, plant: CorePlant = {}): BoundsRow {
  const files = readBuildFiles(outDir, PAIR_AND_MODEL);
  if ('why' in files) return refusedBounds(name, files.why);
  const [skeleton, atlas, model] = files.texts;
  return boundsOfTexts(name, skeleton, atlas, model, plant);
}

function refusedBounds(name: string, why: string): BoundsRow {
  return { name, verdict: 'REFUSED', why, core: null, spine: null, header: null, staged: false };
}

/** `boundsRow` over the three texts, for a pair a control wrote itself. */
export function boundsOfTexts(name: string, skeletonText: string, atlasText: string, modelText: string, plant: CorePlant = {}): BoundsRow {
  let core: number[] | null;
  let spine: number[] | null;
  let staged: boolean;
  let header: number[] | null;
  try {
    const doc = readModel(modelText, `${name}: ${MODEL_DOCUMENT_FILE}`);
    staged = doc.stated?.stage != null;
    const data = loadOracleData(skeletonText, atlasText, `${name}: skeleton.json`);
    header = headerBoxOf(skeletonText, name);
    spine = spineSetupBounds(data);
    try {
      const box = setupBounds(doc, plant);
      core = box === null ? null : [box.x, box.y, box.width, box.height];
    } catch (err) {
      if (!(err instanceof CoreInputError)) throw err;
      // The core leaves this setup pose out: nothing to compare, and the header must say nothing either (`headerBoundsOf`).
      return header === null
        ? { name, verdict: 'SKIP', why: err.message, core: null, spine, header, staged }
        : { name, verdict: 'DIFF', why: `the core does not pose this setup pose (${err.message}), and the header still carries [${header.join(', ')}]`, core: null, spine, header, staged };
    }
  } catch (err) {
    if (err instanceof OracleInputError || err instanceof CoreInputError) return refusedBounds(name, err.message);
    throw err;
  }
  const FIELDS = ['x', 'y', 'width', 'height'];
  const spell = (b: number[] | null): string => (b === null ? 'none' : `[${b.join(', ')}]`);
  let why: string | null = null;
  if ((core === null) !== (spine === null)) why = `rigc's core bounds ${spell(core)} and spine-core's getBounds ${spell(spine)}`;
  else if (core !== null && spine !== null) {
    const at = core.findIndex((v, i) => v !== spine?.[i]);
    if (at >= 0) why = `${FIELDS[at]}: rigc's core ${core[at]}, spine-core's getBounds ${spine[at]} (tolerance 0)`;
  }
  if (why === null) {
    const want = !staged || spine === null ? null : spine.map(headerBoxNumber);
    if ((want === null) !== (header === null)) why = `the header carries ${spell(header)} where ${want === null ? (staged ? 'nothing is drawn, so no box' : 'the model declares no stage, so no box') : `getBounds on the header's grid is ${spell(want)}`}`;
    else if (want !== null && header !== null) {
      const at = want.findIndex((v, i) => v !== header[i]);
      if (at >= 0) why = `the header's ${FIELDS[at]} is ${header[at]}, getBounds on the header's grid is ${want[at]}`;
    }
  }
  return { name, verdict: why === null ? 'IDENTICAL' : 'DIFF', why, core, spine, header, staged };
}

/** Every built row's bounds row. */
export function boundsBuilt(built: readonly BuiltRow[], plant: CorePlant = {}): BoundsRow[] {
  // Preserve the missing-file diagnostic on failed builds. Never measure leftover files.
  return built.map((b) => buildFailed(b)
    ? refusedBounds(b.name, missingBuildFiles(b.out, PAIR_AND_MODEL) ?? `the build chain exited ${JSON.stringify(b.exits)}`)
    : boundsRow(b.name, b.out, plant));
}

/** The bounds rows' lines and their verdict line: GREEN with no row DIFF or REFUSED and at least one row IDENTICAL — a run of SKIPs compared nothing. */
export function boundsLines(rows: readonly BoundsRow[]): { lines: string[]; ok: boolean } {
  const lines = rows.map(
    (r) =>
      `  BOUNDS ${r.verdict.padEnd(9)} ${r.name}: ` +
      (r.verdict === 'REFUSED' ? '' : `getBounds ${r.spine === null ? 'none' : `[${r.spine.join(', ')}]`}, header ${r.header === null ? 'no box' : `[${r.header.join(', ')}]`}${r.staged ? '' : ' (no stage declared)'}`) +
      (r.why === null ? '' : ` — ${r.why}`),
  );
  const count = (v: BoundsRow['verdict']): number => rows.filter((r) => r.verdict === v).length;
  const ok = count('IDENTICAL') > 0 && count('DIFF') === 0 && count('REFUSED') === 0;
  lines.push(
    `BOUNDS ${ok ? 'GREEN' : 'RED'} — ${rows.length} row(s): rigc's setup-pose bounding box against spine-core's getBounds at tolerance 0, and the header against it on the header's grid: ` +
      `${count('IDENTICAL')} IDENTICAL, ${count('SKIP')} SKIP, ${count('DIFF')} DIFF, ${count('REFUSED')} REFUSED (issue #907)`,
  );
  return { lines, ok };
}
