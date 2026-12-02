import { harnessTemp } from './harness-temp.ts';
import type { Options } from './legacy-fixtures.ts';
import { writeOverlayProbePng } from './probe-rig.ts';
import { PATH_TRACK, PATH_RIDE_CONSTRAINT } from './rig-fixture-variants.ts';
import { runCli } from './run-cli.ts';
import { type ModelTwin, validate, threadedModel } from './supplier-journal.ts';
import { compile } from '../../src/compile.ts';
import type { CompileResult } from '../../src/types.ts';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * The half-width of the turn probe's plate, which IS the sphere radius the
 * projection is derived on: a column at `x` sits at depth `z = √(R² − x²)`.
 * docs/FACE.md §1 derives that and §4.2 the fold it implies.
 */
const TURN_R = 170;

/** Column positions, and the shipped `gallery/portrait` grid's own five. */
const TURN_COLUMNS = [-162, -120, 0, 120, 162];

/** Row positions. Five rows over a 380-tall plate, as the portrait grid has. */
const TURN_ROWS = [180, 90, 0, -90, -180];

/**
 * The order the fixture lists its grid in: the perimeter first — top row, right
 * column, bottom row, left column — then the interior, row-major. Each entry is
 * the row-major id `row · columns + column` of the vertex at that position.
 *
 * Spine's `hull` is the first `hull` vertices of the list in order, and rigc
 * derives it from the triangles and refuses a list arranged any other way
 * (issue #368) — a row-major grid's perimeter is interleaved with its interior
 * and is refused by name. This is the order `gallery/portrait` ships in, so a
 * flipped triangle's index means the same thing in both, and `turnColumn` is
 * how a case reads an emitted vertex index back to its column.
 */
const TURN_ORDER: number[] = (() => {
  const cols = TURN_COLUMNS.length;
  const rows = TURN_ROWS.length;
  const id = (c: number, r: number): number => r * cols + c;
  const perimeter: number[] = [];
  for (let c = 0; c < cols; c++) perimeter.push(id(c, 0));
  for (let r = 1; r < rows; r++) perimeter.push(id(cols - 1, r));
  for (let c = cols - 2; c >= 0; c--) perimeter.push(id(c, rows - 1));
  for (let r = rows - 2; r >= 1; r--) perimeter.push(id(0, r));
  const seen = new Set(perimeter);
  return [...perimeter, ...[...Array(cols * rows).keys()].filter((v) => !seen.has(v))];
})();

/** The column an emitted vertex index sits in. */
function turnColumn(vertex: number): number {
  return TURN_ORDER[vertex] % TURN_COLUMNS.length;
}

/**
 * The angle at which THIS column table folds, from the closed form rather than
 * from a search: `tan θ = Δx/Δz` over adjacent columns, minimised over the pairs
 * (docs/FACE.md §4.2). Turning one way, only one side's pairs can cross, which
 * is what the positive filter is.
 *
 * ⚠️ Derived at run time on purpose. A literal `31.372` here would be a measured
 * number hardcoded into a mutant — the thing `CLAUDE.md`'s selftest rules forbid
 * — and it would stop agreeing the moment somebody edited `TURN_COLUMNS`.
 */
function foldAngleDegrees(columns: number[], radius: number): number {
  const z = (x: number): number => Math.sqrt(radius * radius - x * x);
  let best = Infinity;
  for (let i = 0; i + 1 < columns.length; i++) {
    const dx = columns[i] - columns[i + 1];
    const dz = z(columns[i]) - z(columns[i + 1]);
    const angle = (Math.atan(dx / dz) * 180) / Math.PI;
    if (angle > 0) best = Math.min(best, angle);
  }
  return best;
}

/**
 * One row of the deform run: the x shift each column takes when the sphere turns
 * by `degrees`, from the same closed form.
 *
 * `x·(cos t − 1) − z·sin t` is the projected displacement, and the `y` of every
 * pair is 0 — a yaw moves nothing vertically.
 */
/**
 * Six decimals, which is the grid the compiler writes every emitted number on.
 * Local rather than imported because `r6` is private to three modules in `src/`
 * and this file is not the place to widen any of their surfaces.
 */
function round6(n: number): number {
  return Math.round(n * 1e6) / 1e6;
}

function turnRow(degrees: number): number[] {
  const t = (degrees * Math.PI) / 180;
  return TURN_COLUMNS.flatMap((x) => {
    const z = Math.sqrt(TURN_R * TURN_R - x * x);
    return [round6(x * (Math.cos(t) - 1) - z * Math.sin(t)), 0];
  });
}

interface TurnBuild {
  dir: string;
  opts: Options;
  result: CompileResult;
  /**
   * The deform run this build wrote into its own motion spec, so a case can
   * derive a bound from the INPUT instead of typing one beside the output.
   *
   * ⭐ The input half specifically. `DW08` compares the report block against the
   * number of keys that carry no offsets, and both the block and the emitted
   * skeleton come out of the same compile — so a bound read off either would
   * move with the defect and agree with itself. This does not.
   */
  deformKeys: ReadonlyArray<Record<string, unknown>>;
}

/**
 * A 5×5 grid mesh over its own plate, with one deform key generated from the
 * projection above — the smallest rig that can carry the failure #296 is about.
 *
 * The mesh is AUTHORED and unweighted, which is what `gallery/portrait`'s head
 * is: an authored grid takes its pose from the slot bone, and the deform array
 * is then one `x, y` pair per vertex in that bone's own space. That is also the
 * shape in which the projection above is the whole of the geometry, so a reader
 * can check the numbers against the columns.
 */
function buildTurnRig(
  row: number[],
  extra: {
    invariants?: Record<string, unknown>;
    slots?: Array<Record<string, unknown>>;
    skins?: Record<string, unknown>;
    /** State the model on the key instead of transcribing `row` (issue #294). */
    transform?: Record<string, unknown>;
    /**
     * The moving key's time. `0.5` by default because it is exact in float32 and
     * the DW/DT cases quote it; #316's cases pass `0.62` — `gallery/portrait`'s
     * own time, and one that is NOT exact in float32, so a report matching a
     * compiled `transform` to a loaded key has to tolerate the rounding.
     */
    time?: number;
    /**
     * Slot tracks alongside the deform — an `rgba` fade or an `attachment` swap,
     * which is how a face gets past its own turn ceiling (issue #401) and
     * therefore how the DW06+ cases put the mesh out of sight at the key that
     * folds.
     */
    tracks?: Array<Record<string, unknown>>;
    /**
     * A second attachment in the same slot's skin, with a plate of its own, so a
     * case can key `attachment` to something OTHER than null. "Shows nothing" and
     * "shows another part" reach A39 down different branches and the second is
     * the one a real crossfade uses.
     */
    swapTo?: string;
    /**
     * A second animation carrying the SAME deform timeline under its own name and
     * its own tracks. The loophole control: an exemption earned in one animation
     * must not travel to another.
     */
    also?: { name: string; tracks?: Array<Record<string, unknown>> };
    /**
     * The deform run written out in full, in place of the three-key `{ t } ->
     * row -> { t }` shape above (issue #403).
     *
     * The between-keys cases need to state what happens BETWEEN two keys, which
     * means writing both of them: a table that is not `row`, or a curve on the
     * segment. `{ mid: true }` in an entry is replaced by the transcribed `row`,
     * so a case that only wants a curve on the usual fold does not restate the
     * table.
     */
    deformKeys?: Array<Record<string, unknown>>;
    /**
     * Slider constraints applying the deform animation (issue #407).
     *
     * ⭐ The whole of #407 is that an animation a slider applies is never played
     * on a track, so the only way to build the case is to put one here: each
     * entry is a rig-spec `slider` minus its `type`, and every `bone` it names
     * that the rig does not already have is added as a child of `root` at the
     * origin — a dial, which is what a driving bone is.
     */
    sliders?: Array<Record<string, unknown>>;
    /**
     * Put the slot's attachments in a NAMED skin of this name instead of in the
     * default one, and key the deform timeline on it (issue #583).
     *
     * ⭐ One option rather than two, because the format does not let them come
     * apart: a deform timeline is keyed on a `skin / slot / attachment` triple,
     * so moving the mesh moves the timeline with it. The default skin is then
     * left EMPTY, which is what makes the case sharp — a pose that wears nothing
     * resolves the slot through `defaultSkin` alone and finds no attachment at
     * all, which is exactly the SKIP #583 is about.
     */
    meshSkin?: string;
    /**
     * `"skin": true` on every dial bone and on every slider in `sliders`, with
     * `meshSkin` activating them (issue #583).
     *
     * The other two thirds of what `Skeleton.setSkin` does: `updateCache` leaves
     * a `skinRequired` bone inactive and a `skinRequired` constraint out of the
     * cache under any skin that does not list them, so a pose that wears nothing
     * has the slider switched off rather than merely undressed.
     */
    skinRequiredDials?: boolean;
    /**
     * A second deform timeline in the same animation, on a `path` attachment
     * (issue #696).
     *
     * ⭐ The mesh is what this fixture is for, and that is the point: a path has
     * a vertex array and NO triangles, so the survey passes over it — and the
     * one thing that has to stay true is that passing over it does not cost the
     * MESH its measurement. No rig in this tree keys both, so the interaction
     * could not be stated without a rig that does.
     *
     * The curve is `PATH_RIG`'s own straight track, on `root` rather than on the
     * head, so nothing about the grid moves.
     */
    pathDeform?: Array<Record<string, unknown>>;
    /**
     * A rotation on `root`, which every dial above hangs off (issue #419).
     *
     * ⭐ The only way to reach a case where the field that drives a slider is not
     * the one its `property` names. `FromX.value` under `local: false` returns
     * `parent.a·x + parent.b·y + parent.worldX`, so what moves a world reading is
     * the PARENT's business: at 45° local `x` and local `y` move it equally, at
     * 90° local `x` does not move it at all. Nothing on the slider can express
     * that, and turning the driving bone itself cannot either.
     */
    rootRotation?: number;
  } = {},
): TurnBuild {
  const dir = mkdtempSync(join(harnessTemp(), 'rigc-turn-'));
  const width = TURN_R * 2;
  const height = 380;
  writeOverlayProbePng(join(dir, 'head.png'), width, height, [200, 170, 150, 255]);
  const uvs: number[] = [];
  const vertices: number[] = [];
  for (const id of TURN_ORDER) {
    const x = TURN_COLUMNS[id % TURN_COLUMNS.length];
    const y = TURN_ROWS[Math.floor(id / TURN_COLUMNS.length)];
    uvs.push(round6(x / width + 0.5), round6(0.5 - y / height));
    vertices.push(x, y);
  }
  // The quads in row-major ids, each split into the two triangles
  // `gallery/portrait` declares, then each id mapped to its place in the
  // perimeter-first list — so a flipped triangle's index means the same thing
  // in both.
  const position = new Map(TURN_ORDER.map((id, i) => [id, i]));
  const triangles: number[] = [];
  for (let r = 0; r + 1 < TURN_ROWS.length; r++) {
    for (let c = 0; c + 1 < TURN_COLUMNS.length; c++) {
      const tl = r * TURN_COLUMNS.length + c;
      const tr = tl + 1;
      const bl = tl + TURN_COLUMNS.length;
      const br = bl + 1;
      triangles.push(...[tl, bl, br, tl, br, tr].map((id) => position.get(id)!));
    }
  }
  const attachments: Record<string, unknown> = {
    head: { type: 'mesh', image: 'head.png', width, height, uvs, triangles, vertices },
  };
  if (extra.swapTo !== undefined) {
    writeOverlayProbePng(join(dir, `${extra.swapTo}.png`), 20, 20, [90, 60, 40, 255]);
    attachments[extra.swapTo] = { type: 'region', image: `${extra.swapTo}.png`, width: 20, height: 20 };
  }
  const rigPath = join(dir, 'turn.rig.json');
  // A dial for every driving bone a slider names, so a case states the mapping
  // and nothing else (issue #407).
  const dials = [
    ...new Set((extra.sliders ?? []).map((s) => String(s.bone ?? '')).filter((name) => name.length > 0)),
  ].map((name) => ({ name, parent: 'root', x: 400, y: 400, ...(extra.skinRequiredDials ? { skin: true } : {}) }));
  // The skin table. `meshSkin` moves the whole attachment table into a named
  // skin and leaves the default one empty; `skinRequiredDials` adds the member
  // lists that switch the dial bones and their sliders on under it, which is the
  // long form (`{ attachments, bones, slider }`) rather than the short one.
  // The path, its slot and the bone it carries — present only when a case asked
  // for one, so every rig built without `pathDeform` is the file it always was.
  const pathSlot = extra.pathDeform === undefined ? [] : [{ name: 'track', bone: 'root', attachment: 'track' }];
  const pathAttachments =
    extra.pathDeform === undefined
      ? {}
      : { track: { track: { type: 'path', vertexCount: PATH_TRACK.vertexCount, vertices: PATH_TRACK.vertices } } };
  const skinTable: Record<string, unknown> =
    extra.meshSkin === undefined
      ? { default: { head: attachments, ...pathAttachments } }
      : {
          default: { ...pathAttachments },
          [extra.meshSkin]: extra.skinRequiredDials
            ? {
                attachments: { head: attachments },
                bones: dials.map((d) => d.name),
                slider: (extra.sliders ?? []).map((s) => String(s.name)),
              }
            : { head: attachments },
        };
  writeFileSync(
    rigPath,
    `${JSON.stringify(
      {
        spec: 'rigc-rig/1',
        name: 'turn_probe',
        skeleton: { width: 800, height: 800 },
        invariants: extra.invariants ?? { meshSlots: 1, meshTriangles: 40 },
        bones: [
          extra.rootRotation === undefined ? { name: 'root' } : { name: 'root', rotation: extra.rootRotation },
          { name: 'head', parent: 'root', x: 400, y: 400 },
          ...dials,
          ...(extra.pathDeform === undefined ? [] : [{ name: 'rider', parent: 'root', x: 0, y: 0, length: 20 }]),
        ],
        slots: [...(extra.slots ?? [{ name: 'head', bone: 'head', attachment: 'head' }]), ...pathSlot],
        // ⚠️ The condition is still "did a case ask for either", not "is the list
        // non-empty": a case passing `sliders: []` emitted an empty
        // `constraints` array before #696 and has to go on emitting one.
        ...(extra.sliders !== undefined || extra.pathDeform !== undefined
          ? {
              constraints: [
                ...(extra.sliders ?? []).map((s) => ({
                  type: 'slider',
                  ...s,
                  ...(extra.skinRequiredDials ? { skin: true } : {}),
                })),
                ...(extra.pathDeform === undefined ? [] : [{ ...PATH_RIDE_CONSTRAINT }]),
              ],
            }
          : {}),
        skins: extra.skins ?? skinTable,
      },
      null,
      2,
    )}\n`,
  );
  const motionPath = join(dir, 'turn.motion.json');
  // The one key is either the TRANSCRIBED table — `row` repeated down the grid,
  // which is what `gallery/portrait` shipped before #294 — or the same model
  // STATED, which is what it ships now. Both spellings exist here so a case can
  // compare them, and comparing them is the generator's only real control: the
  // test derives the projection from docs/FACE.md §1 and `src/deformgen.ts`
  // derives it from the same line, so agreement is the claim and a byte
  // difference is a defect in one of the two.
  const midTime = extra.time ?? 0.5;
  // The transcribed table is one pair per vertex IN LIST ORDER, so each vertex
  // takes its own column's pair out of `row` rather than `row` repeated per row.
  const midKey =
    extra.transform === undefined
      ? { t: midTime, fromVertex: 0, vertices: TURN_ORDER.flatMap((id) => [row[2 * (id % TURN_COLUMNS.length)], row[2 * (id % TURN_COLUMNS.length) + 1]]) }
      : { t: midTime, transform: extra.transform };
  // The three-key run, or the one a between-keys case wrote out in full with
  // `{ mid: true }` standing in for the transcribed table.
  const deformKeys =
    extra.deformKeys === undefined
      ? [{ t: 0 }, midKey, { t: 1 }]
      : extra.deformKeys.map((k) => (k.mid === true ? { ...midKey, ...k, mid: undefined } : k));
  writeFileSync(
    motionPath,
    `${JSON.stringify(
      {
        spec: 'rigc-motion/1',
        archetype: 'turn_probe',
        cut: 'turn_probe',
        easings: {},
        animations: {
          turn: {
            duration: 1,
            loop: false,
            tracks: extra.tracks ?? [],
            deform: [
              {
                ...(extra.meshSkin === undefined ? {} : { skin: extra.meshSkin }),
                slot: 'head',
                attachment: 'head',
                keys: deformKeys,
              },
              // The path's own timeline, after the mesh's so the emitted order is
              // the one the skin table already puts them in (issue #696). Keyed
              // on the default skin whatever `meshSkin` says, because that is
              // where the curve was put.
              ...(extra.pathDeform === undefined
                ? []
                : [{ slot: 'track', attachment: 'track', keys: extra.pathDeform }]),
            ],
          },
          // The same fold under a second name, when a case asked for one. It
          // carries its own tracks so the two animations can differ in exactly
          // one thing: whether the slot is drawing the mesh at the folding key.
          ...(extra.also
            ? {
                [extra.also.name]: {
                  duration: 1,
                  loop: false,
                  tracks: extra.also.tracks ?? [],
                  deform: [
                    {
                      ...(extra.meshSkin === undefined ? {} : { skin: extra.meshSkin }),
                      slot: 'head',
                      attachment: 'head',
                      keys: deformKeys,
                    },
                  ],
                },
              }
            : {}),
        },
      },
      null,
      2,
    )}\n`,
  );
  const opts: Options = { rigPath, motionPath, outDir: join(dir, 'spine'), imagesDir: dir };
  return { dir, opts, result: compile(opts), deformKeys };
}

/**
 * Gate one turn build under the profile A39 lives in — or a mutated ARTIFACT of
 * it, which is how a case reaches a rig the compiler is right to refuse.
 *
 * `"local": false` on a `rotate` slider whose range dips below 0° is the one
 * that matters here (issue #405 refuses it at compile, and #407's unreachable
 * report is what the artifact side then has to say about it).
 */
function gateTurn(build: TurnBuild, skeletonText?: string, twin?: ModelTwin): ReturnType<typeof validate> {
  return validate({
    skeletonText: skeletonText ?? build.result.skeletonText,
    atlasText: build.result.atlasText,
    atlasDir: build.opts.outDir,
    declaredDurations: build.result.declaredDurations,
    modelText: threadedModel(build.result, build.result.atlasText),
    rig: build.result.rig,
    profile: 'rig-play',
  }, twin);
}

/** The compile message a turn rig spec was refused with, or null if it compiled. */
function turnRefusal(extra: Parameters<typeof buildTurnRig>[1]): string | null {
  try {
    buildTurnRig(turnRow(12), extra);
    return null;
  } catch (err) {
    return (err as Error).message;
  }
}

/** The x shift `turnRow` derives for each column, one per column. */
function turnShifts(degrees: number): number[] {
  return turnRow(degrees).filter((_, i) => i % 2 === 0);
}

/**
 * How much each adjacent column pair's spacing scales, given one x shift per
 * column.
 *
 * ⭐ This IS the area ratio of every triangle spanning that pair, and no
 * approximation is involved: the grid's triangles each span one column pair and
 * two rows, a yaw moves nothing vertically, so the triangle's height is untouched
 * and its area scales exactly as its width does.
 *
 * The same relation fixes the stretch: the map from the cleared triangle to the
 * deformed one is `diag(r, 1)`, so its singular values are `max(r, 1)` and
 * `min(r, 1)` — which is why DR00 can check four printed figures against one
 * table.
 *
 * It takes SHIFTS rather than an angle so that DR06 can hand it a wrong
 * projection: an inverted band is not `x·cos t − z·sin t` at any angle, and the
 * point of that case is what the block says about a table no closed form
 * produced. Derived at run time for `foldAngleDegrees`'s reason — a literal here
 * would be a measured number hardcoded into a mutant, and it would stop agreeing
 * the moment somebody edited `TURN_COLUMNS`.
 */
function columnRatios(shifts: number[]): number[] {
  const out: number[] = [];
  for (let i = 0; i + 1 < TURN_COLUMNS.length; i++) {
    const before = TURN_COLUMNS[i + 1] - TURN_COLUMNS[i];
    const after = TURN_COLUMNS[i + 1] + shifts[i + 1] - (TURN_COLUMNS[i] + shifts[i]);
    out.push(after / before);
  }
  return out;
}

/**
 * The `DEFORM` block `explain` prints for one turn build, as an author reads it.
 *
 * Through a real `bun cli.ts explain` subprocess rather than by calling the
 * survey: the block IS the product of this issue, and a control that measured the
 * struct would pass on a block that printed the wrong field. DW01 reads A39's
 * message for the same reason.
 */
function turnDeformBlock(build: TurnBuild): string[] {
  const run = runCli([
    'explain',
    '--rig',
    build.opts.rigPath,
    '--motion',
    build.opts.motionPath,
    '--out',
    build.opts.outDir,
    '--images',
    build.dir,
  ]);
  if (run.status !== 0) throw new Error(`explain exited ${run.status}: ${run.stderr}`);
  const lines = run.stdout.split('\n');
  const start = lines.findIndex((line) => line.startsWith('deform  '));
  if (start < 0) return [];
  const end = lines.findIndex((line, i) => i > start && line.startsWith('meshes'));
  return lines.slice(start, end < 0 ? undefined : end).filter((line) => line.trim().length > 0);
}

export { TURN_COLUMNS, TURN_ORDER, TURN_R, TURN_ROWS, buildTurnRig, columnRatios, foldAngleDegrees, gateTurn, round6, turnColumn, turnDeformBlock, turnRefusal, turnRow, turnShifts };
export type { TurnBuild };
