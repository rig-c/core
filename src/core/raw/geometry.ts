import { type ShownGeometry, type CoreAttachmentRow, type CoreClipRow, poseGeometry, meshArraysOf } from '../vertices.ts';
import { CoreInputError, type CorePlant, rawNumber, type CompiledDocument, activeBones, drawWalkOf, sourceOfDoc, viewColours, WHITE } from '../index.ts';
import { type ShapeClipper, type CoreClippedRow, REGION_UVS, REGION_TRIANGLES } from '../clipping.ts';
import { type CoreWorld, RUNTIME_DEG } from '../world.ts';
import type { RawBone, ScanBone, ScanDrawn, RawDrawn, RawClip, RawClipped } from './types.ts';

// --- #968 render: begin ---
/** The shown records in `order`, the pose's draw order (a pose's `shown`). */
export function drawOrderOf(shown: readonly ShownGeometry[], order: readonly string[]): ShownGeometry[] {
  const rank = new Map(order.map((n, r) => [n, r]));
  return [...shown].sort((a, b) => (rank.get(a.slot) ?? 0) - (rank.get(b.slot) ?? 0));
}
// --- #968 render: end ---

/** A double the entry computed: never `null`, since a non-finite pose is refused rather than passed on. */
export function finite(v: number | null, what: string): number {
  if (v === null) throw new CoreInputError(`the raw pose computed a non-finite ${what}`);
  return v;
}

/**
 * How a walk treats the two things the raw entry and the looping walk
 * (`../walk.ts`, issue #1025) read differently: whether the track loops, and
 * whether a value that is not finite is kept in the pose or refuses the call.
 * The raw entry is `{ loop: false, keep: false }`, and that is its contract.
 */
export interface WalkMode {
  loop: boolean;
  keep: boolean;
  /** A plant only (the core suite's `CO26`): the animation time a looping step applies at, from its track time, the duration and the track time before it — `loopedTime` unless given. */
  time?: (trackTime: number, duration: number, before: number) => number;
  /** What the physics clock moves by, from the step and how far the animation time moved — the step itself unless given: a plant (`CO26`), the render's offline clock passed to `poseRawAnimationEach` (issue #1380), or a live track's `clock` option (`../track.ts`, issue #1396). */
  clock?: (dt: number, moved: number) => number;
  /** A plant only (`CO26`): `false` fires no `reset` key across the wrap — the reading the walk was measured against and rejected. */
  wrapResets?: boolean;
  /**
   * The live track's looping mode (`../track.ts`, issue #1276): a looping walk
   * that fires its events across the wrap and cuts its clipped rows, as the
   * raw entry does. Absent on A10's looping walk (`../walk.ts`), which does
   * neither — its one reader reads no event and no clipped row.
   */
  live?: boolean;
}

/** The raw entry's mode: a track that holds at its duration, and a non-finite value refused. */
export const RAW_MODE: WalkMode = { loop: false, keep: false };

/** What a kept walk writes a number as: the double itself, finite or not — so a NaN and an Infinity stay what they are. */
const keptNumber = (v: number): number => v;

/** The plant a walk in `mode` poses with: the raw entry's unrounded double, or under `keep` the number whatever it is. */
export const roundPlant = (mode: WalkMode): CorePlant => ({ round: mode.keep ? keptNumber : rawNumber });

/** A double a kept walk computed, as it is; a raw walk's, refused when it is not finite (`finite`). */
function numberOf(v: number | null, what: string, mode: WalkMode): number {
  return mode.keep ? (v === null ? Number.NaN : v) : finite(v, what);
}

/**
 * What the looping walk cuts a drawn attachment through under a clip: nothing
 * (issue #1179). Its one reader, A10, reads no clipped row — `../walk.ts`
 * narrows them away with the events — so the walk does not cut them; what it
 * still does is plan every clip it starts (`poseClipped`'s `clipShapeOf`), so
 * a clip the core does not draw refuses the walk by name as before. Every
 * number a looping pose carries is computed as it was.
 */
const NO_CLIPPED_ROWS: ShapeClipper = () => null;

/** The bones of a pose from the world transforms (the header's `bones`). */
export function rawBones(doc: CompiledDocument, world: ReadonlyMap<string, CoreWorld>): RawBone[] {
  const active = activeBones(doc);
  return doc.bones.map((b): RawBone => {
    const w = world.get(b.name);
    if (w === undefined) throw new CoreInputError(`bone "${b.name}" has no world transform`);
    return {
      name: b.name,
      parent: b.parent ?? null,
      active: active.has(b.name),
      a: w.a,
      b: w.b,
      c: w.c,
      d: w.d,
      worldX: w.worldX,
      worldY: w.worldY,
      rotationX: Math.atan2(w.c, w.a) * RUNTIME_DEG,
      rotationY: Math.atan2(w.d, w.b) * RUNTIME_DEG,
      scaleX: Math.sqrt(w.a * w.a + w.c * w.c),
      scaleY: Math.sqrt(w.b * w.b + w.d * w.d),
    };
  });
}

/**
 * The bones of a scan pose (`ScanBone`): `rawBones` less the parent, the
 * active flag and the four getter readings, which nothing the scan reads is
 * computed from — each reading is formed from the world after it is posed,
 * and the matrix and origin are copied as they are.
 */
export function scanBones(doc: CompiledDocument, world: ReadonlyMap<string, CoreWorld>): ScanBone[] {
  return doc.bones.map((b): ScanBone => {
    const w = world.get(b.name);
    if (w === undefined) throw new CoreInputError(`bone "${b.name}" has no world transform`);
    return { name: b.name, a: w.a, b: w.b, c: w.c, d: w.d, worldX: w.worldX, worldY: w.worldY };
  });
}

/**
 * What a pose draws, posed and refused where the core leaves it out: the
 * attachment rows, the clip rows and the drawn clipped rows — what `rawDrawn`
 * and `scanDrawn` both assemble from.
 */
function drawnGeometry(doc: CompiledDocument, shown: readonly ShownGeometry[], world: ReadonlyMap<string, CoreWorld>, order: readonly string[], plant: CorePlant, mode: WalkMode): { rows: CoreAttachmentRow[]; clips: CoreClipRow[]; drawnClipped: CoreClippedRow[] } {
  const draw = drawWalkOf(doc, order, plant);
  const geometry = poseGeometry(shown, world, sourceOfDoc(doc), mode.keep ? keptNumber : rawNumber, { region: plant.region, vertices: plant.vertices, deformedVertices: plant.deformedVertices }, mode.loop && mode.live !== true && plant.through === undefined ? { ...draw, through: NO_CLIPPED_ROWS } : draw);
  if (geometry.attachments === null) throw new CoreInputError(`the raw pose leaves the attachments out: ${geometry.attachmentsWhy}`);
  // The drawn rows (issue #964): the oracle's `clipped` rows where it is posed, and a concave or inverse clip cut through the core's own decomposition.
  if (geometry.drawnClipped === null) throw new CoreInputError(`the raw pose leaves the clipped triangles out: ${geometry.drawnClippedWhy}`);
  return { rows: geometry.attachments, clips: geometry.clips, drawnClipped: geometry.drawnClipped };
}

/**
 * The drawn attachments of a scan pose (`ScanDrawn`): `rawDrawn`'s rows, each
 * its slot, its name and its world vertices through the same `numberOf`, and
 * none of what `rawDrawn` reads past them for a renderer — the UVs and
 * triangles it copies, the record it looks up for the colour and the sequence
 * frame, the hull, the clip rows' numbers. No vertex is computed from any of
 * those. The one refusal `rawDrawn` makes past the rows, a linked mesh whose
 * source carries no mesh, is not reachable here: `poseGeometry` resolved the
 * same source by the same lookup (`sourceOfDoc`) and throws before it returns.
 *
 * 🔁 **No copy of the vertices** (issue #1179, the second part): `rawDrawn`
 * maps each row through `numberOf` into a new array; under `keep` that map is
 * the identity on every number and turns only a `null` into NaN. The scan
 * hands the row's own array on wherever it holds no `null` (`allNumbers`) and
 * maps it as before where it does, so A10 reads the same values either way.
 * What makes the row's array safe to keep past the step — A10 collects an
 * animation's 120 frames before it scans one — is that it is the pose's own:
 * `poseGeometry` (`../vertices.ts`) hands every row the corners or the skinned
 * vertices the poser just computed, a new array per attachment per pose, or a
 * rounded copy of it (`roundedRow`, issue #1530), held by nothing but the row.
 * The core suite's `CO45` plants a scan that hands every pose the same array
 * and `CO59` a poser that does, and both read the retained frames red.
 */
export function scanDrawn(doc: CompiledDocument, shown: readonly ShownGeometry[], world: ReadonlyMap<string, CoreWorld>, order: readonly string[], plant: CorePlant, mode: WalkMode, scanPlant: ScanPlant = {}): ScanDrawn[] {
  const { rows } = drawnGeometry(doc, shown, world, order, plant, mode);
  const drawn: ScanDrawn[] = [];
  let k = 0;
  for (const s of shown) {
    const g = s.geometry;
    if (g.kind !== 'region' && g.kind !== 'mesh' && g.kind !== 'linkedmesh') continue;
    const row = rows[k++];
    if (row === undefined || row[0] !== s.slot) throw new CoreInputError(`slot "${s.slot}": the attachment rows are not in the shown records' order`);
    const vertices = row[3];
    const kept = mode.keep && allNumbers(vertices) ? vertices : vertices.map((v) => numberOf(v, `vertex of slot "${s.slot}"`, mode));
    drawn.push({ slot: s.slot, attachment: row[1], vertices: scanPlant.vertices === undefined ? kept : scanPlant.vertices(kept, s.slot) });
  }
  return drawn;
}

/**
 * A row's numbers as the pose hands them on (issue #1530): the row's own
 * array wherever it holds no `null` — `numberOf` is then the identity on
 * every one of them, under either mode — and mapped through `numberOf` as
 * before where it does, so a raw walk refuses the same value by the same
 * name and a kept one turns it into NaN. The row's array is the pose's own:
 * `poseGeometry` (`../vertices.ts`, `roundedRow`) hands each row the array
 * the poser just built or a fresh rounded copy of it, and `poseClipped` maps
 * every clipped row into a new array; nothing else holds one, so a frame a
 * consumer keeps is not written by the next pose. The core suite's
 * retained-frame control plants a poser that keeps one buffer per slot and
 * reads the kept frames red.
 */
export function numbersOf(values: Array<number | null>, what: string, mode: WalkMode): number[] {
  return allNumbers(values) ? values : values.map((v) => numberOf(v, what, mode));
}

/** Whether a row's vertices hold no `null` — what `numberOf` would map — so the row's own array can be handed on as numbers. */
function allNumbers(values: Array<number | null>): values is number[] {
  for (const v of values) if (v === null) return false;
  return true;
}

/**
 * The scan's one plant (the core suite's `CO45`): what a drawn row's vertices
 * are handed on as, given the array the scan would hand on. A poser that
 * reuses one buffer per slot across steps is the plant `CO45` passes.
 * Nothing but a control passes one.
 */
export interface ScanPlant {
  vertices?: (vertices: number[], slot: string) => number[];
}

/** Every region and mesh the shown records draw, with what the renderer reads past the vertices (the header's `drawn`). */
export function rawDrawn(doc: CompiledDocument, shown: readonly ShownGeometry[], world: ReadonlyMap<string, CoreWorld>, order: readonly string[], plant: CorePlant, mode: WalkMode = RAW_MODE): { drawn: RawDrawn[]; clips: RawClip[]; clipped: RawClipped[] } {
  const stage = plant.stage;
  if (stage !== undefined) stage.begin('geometry');
  const geometry = drawnGeometry(doc, shown, world, order, plant, mode);
  if (stage !== undefined) {
    stage.end('geometry');
    stage.begin('readout');
  }
  // Under a concave or inverse clip the oracle's `clipped` block is absent (the runtime's own triangle list); what the core draws is `drawnClipped`,
  // its own decomposition, and the render samples each drawn triangle at its source triangle's affine UV, so the pixels are the decomposition's
  // coverage alone (issue #964, `Mesh.source` in src/render.ts).
  const rows = geometry.rows;
  const drawn: RawDrawn[] = [];
  // Each record's stated colour, read once per view (`viewColours`) and copied into the pose's own tuple, as the pose's arrays are its own.
  const stated = viewColours(doc);
  let k = 0;
  for (const s of shown) {
    const g = s.geometry;
    if (g.kind !== 'region' && g.kind !== 'mesh' && g.kind !== 'linkedmesh') continue;
    const row = rows[k++];
    if (row === undefined || row[0] !== s.slot) throw new CoreInputError(`slot "${s.slot}": the attachment rows are not in the shown records' order`);
    const record = doc.skins.find((x) => x.name === s.skin)?.attachments[s.slot]?.[s.placeholder];
    const read = record?.color === undefined ? WHITE : stated(record.color);
    const colour: [number, number, number, number] = [read[0], read[1], read[2], read[3]];
    let uvs: readonly number[];
    let triangles: readonly number[];
    let hull: number | null = null;
    if (g.kind === 'region') {
      uvs = REGION_UVS;
      triangles = REGION_TRIANGLES;
    } else {
      const source = g.kind === 'mesh' ? g : doc.skins.find((x) => x.name === g.skin)?.attachments[g.slot]?.[g.source]?.geometry;
      if (source === undefined || source.kind !== 'mesh') throw new CoreInputError(`slot "${s.slot}": the linked mesh's source carries no mesh`);
      ({ uvs, triangles } = (plant.meshArrays ?? meshArraysOf)(source));
      hull = source.hull ?? null;
    }
    const sequenceIndex = s.frame ?? record?.sequenceSetup ?? 0;
    drawn.push({ slot: s.slot, attachment: row[1], kind: row[2], vertices: numbersOf(row[3], `vertex of slot "${s.slot}"`, mode), uvs, triangles, hull, sequenceIndex, colour });
  }
  const clips = geometry.clips.map((c): RawClip => [c[0], c[1], c[2], numbersOf(c[3], `clip vertex of slot "${c[0]}"`, mode)]);
  const clipped = geometry.drawnClipped.map((c): RawClipped => [c[0], c[1], c[2], numbersOf(c[3], `clipped vertex of slot "${c[0]}"`, mode), numbersOf(c[4], `clipped uv of slot "${c[0]}"`, mode), c[5]]);
  if (stage !== undefined) stage.end('readout');
  return { drawn, clips, clipped };
}
