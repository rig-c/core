import type { ModelVertices } from '../../model.ts';
import { CORE_REGION_KINDS, readBlend, readColour, shownAttachment, shownRow, sourceOfDoc, underSkin, type CompiledDocument } from '../../core/index.ts';
import { timelineIdentity } from '../../core/deform.ts';
import { DRAW_MESH, DRAW_NONE, DRAW_REGION, DRAW_WEIGHTED, RAD } from './layout.ts';
import { RuntimeInputError, type Refusals, type RuntimeFeature } from './refusals.ts';
import type { RuntimeAttachment, RuntimePlant, RuntimeSlot } from './types.ts';

/** Resolve setup attachments and retain the same cache for animation attachment keys. */
export function compileSlots(
  doc: CompiledDocument,
  active: ReadonlySet<string>,
  indexOf: (name: string) => number,
  nb: number,
  plant: RuntimePlant,
  refusals: Refusals,
) {
  const hasClipping = doc.skins.some(s => Object.values(s.attachments).some(table => Object.values(table).some(at => at.geometry?.kind === 'clipping')));
  const attachments: RuntimeAttachment[] = [];
  let vertexCount = 0;
  let deformCount = 0;
  const sourceOf = sourceOfDoc(doc);
  const attachmentView = plant.attachmentSkin === undefined ? doc : underSkin(doc, plant.attachmentSkin);
  /** Per slot, each placeholder's attachment index (−1 shows nothing) and what it misses, resolved once and its refusal noted for every animation that shows it. */
  const resolvedBySlot = doc.slots.map(() => new Map<string | null, { index: number; missing: readonly [RuntimeFeature, string] | null }>());
  const resolve = (si: number, placeholder: string | null, animation: string | null): number => {
    const cache = resolvedBySlot[si];
    let kept = cache.get(placeholder);
    if (kept === undefined) {
      kept = resolveRecord(si, placeholder);
      cache.set(placeholder, kept);
    }
    if (kept.missing !== null) refusals.note(kept.missing[0], kept.missing[1], animation);
    return kept.index;
  };
  const resolveRecord = (si: number, placeholder: string | null): { index: number; missing: readonly [RuntimeFeature, string] | null } => {
    const slot = doc.slots[si];
    const shown = placeholder === null ? null : shownAttachment(attachmentView, slot, placeholder);
    if (shown === null) return { index: -1, missing: null };
    if ('conflict' in shown) return { index: -1, missing: ['skin-conflict', `slot "${slot.name}" placeholder "${placeholder}" is filled by skins that disagree`] };
    const row = shownRow(shown);
    const g = shown.record.geometry;
    const at = { timeline: timelineIdentity(slot.name, shown), deformOffset: deformCount, slot: si, name: row.name, skin: shown.skin, placeholder: shown.placeholder, path: CORE_REGION_KINDS.has(shown.record.kind) ? row.path : null, bone: indexOf(slot.bone), offset: vertexCount };
    let made: RuntimeAttachment | null = null;
    let missing: readonly [RuntimeFeature, string] | null = null;
    if (g?.kind === 'clipping') {
      made = { ...meshAttachment(at, g.vertices, indexOf, plant.bindingIndex, nb), clip: { end: g.end, inverse: g.inverse, convex: g.convex } };
    }
    else if (g?.kind === 'region') {
      const r = g.region;
      if (r.atlas === null) missing = ['null-atlas-region', `slot "${slot.name}" shows region "${row.name}", whose atlas rectangle the model states as null`];
      else {
        // `regionCorners`' local half (src/core/vertices.ts), the same operations in the same order: only `a·lx + b·ly + worldX` depends on the pose.
        const W = r.width;
        const H = r.height;
        const sx = r.scaleX ?? 1;
        const sy = r.scaleY ?? 1;
        const rect = r.atlas;
        for (const field of ['originalWidth', 'originalHeight'] as const) {
          const value = rect[field];
          if (value === 0) throw new RuntimeInputError(`slot "${slot.name}" region "${row.name}": atlas.${field} is ${value}, expected a nonzero source dimension`);
        }
        const kx = (W / rect.originalWidth) * sx;
        const ky = (H / rect.originalHeight) * sy;
        const x1 = (-W / 2) * sx + rect.offsetX * kx;
        const y1 = (-H / 2) * sy + rect.offsetY * ky;
        const x2 = x1 + rect.width * kx;
        const y2 = y1 + rect.height * ky;
        const angle = (r.rotation ?? 0) * RAD;
        const cos = Math.cos(angle);
        const sin = Math.sin(angle);
        const x = r.x ?? 0;
        const y = r.y ?? 0;
        const local = new Float64Array(8);
        const corners = [x1, y1, x1, y2, x2, y2, x2, y1];
        for (let k = 0; k < 8; k += 2) {
          const px = corners[k];
          const py = corners[k + 1];
          const lx = px * cos + x - py * sin;
          const ly = py * cos + y + px * sin;
          if (!Number.isFinite(lx) || !Number.isFinite(ly)) {
            throw new RuntimeInputError(
              `slot "${slot.name}" region "${row.name}": corner ${k / 2} is non-finite (${lx}, ${ly})`,
            );
          }
          local[k] = lx;
          local[k + 1] = ly;
        }
        made = vertexAttachment(at, DRAW_REGION, local, 8);
      }
    } else if (g?.kind === 'mesh' || g?.kind === 'linkedmesh') {
      const source = g.kind === 'mesh' ? g.vertices : sourceOf(g.skin, g.slot, g.source);
      if (typeof source === 'string') throw new RuntimeInputError(`slot "${slot.name}": ${source} (readModel refuses it first)`);
      made = meshAttachment(at, source, indexOf, plant.bindingIndex, nb);
    } else if (g?.kind === 'path') {
      made = pathAttachment(at, g.vertices, indexOf, plant.bindingIndex, nb);
    }
    // A bounding box, a refused record admitted by a plant: the row's name and path, and nothing drawn.
    if (made === null) made = vertexAttachment(at, DRAW_NONE, new Float64Array(0), 0);
    if (hasClipping) {
      if (g?.kind === 'region') made = { ...made, clipTopology: { triangles: REGION_CLIP_TRIANGLES, uvs: REGION_CLIP_UVS } };
      else if (g?.kind === 'mesh' || g?.kind === 'linkedmesh') {
        let mesh: Extract<typeof g, { kind: 'mesh' }> | undefined;
        if (g.kind === 'mesh') {
          mesh = g;
        } else {
          const skin = doc.skins.find((s) => s.name === g.skin);
          const bySlot = skin !== undefined && Object.hasOwn(skin.attachments, g.slot) ? skin.attachments[g.slot] : undefined;
          const record = bySlot !== undefined && Object.hasOwn(bySlot, g.source) ? bySlot[g.source] : undefined;
          const geom = record?.geometry;
          mesh = geom?.kind === 'mesh' ? geom : undefined;
        }
        if (mesh?.kind !== 'mesh') throw new RuntimeInputError('clipping topology: linked source is not a mesh (readModel refuses it first)');
        made = { ...made, clipTopology: { triangles: Int32Array.from(mesh.triangles), uvs: Float64Array.from(mesh.uvs) } };
      }
    }
    attachments.push(made);
    vertexCount += made.count;
    deformCount += made.deformCount;
    return { index: attachments.length - 1, missing };
  };
  const slots: RuntimeSlot[] = doc.slots.map((slot, si) => {
    const bone = indexOf(slot.bone);
    return {
      name: slot.name,
      bone,
      // A slot on a bone the view leaves inactive is not animated (`slotTimelinesApply` in src/core/skins.ts).
      live: active.has(slot.bone),
      setupAttachment: resolve(si, slot.setup, null),
      light: slot.color === undefined ? WHITE_RGBA : Float64Array.from(readColour(slot.color)),
      dark: slot.dark === undefined ? null : Float64Array.from(readColour(slot.dark).slice(0, 3)),
      blend: readBlend(slot),
    };
  });
  return {
    slots,
    attachments,
    resolve,
    get vertexCount() { return vertexCount; },
    get deformCount() { return deformCount; },
  };
}

type AttachmentHead = { timeline: string | null; deformOffset: number; slot: number; name: string; skin: string; placeholder: string; path: string | null; bone: number; offset: number };

const NO_INTS = new Int32Array(0);
const NO_NUMBERS = new Float64Array(0);
const WHITE_RGBA = new Float64Array([1, 1, 1, 1]);
const REGION_CLIP_TRIANGLES = new Int32Array([0, 1, 2, 2, 3, 0]);
const REGION_CLIP_UVS = new Float64Array([0, 1, 0, 0, 1, 0, 1, 1]);

function vertexAttachment(at: AttachmentHead, draw: number, local: Float64Array, count: number): RuntimeAttachment {
  return { ...at, draw, local, count, deformCount: draw === DRAW_MESH ? count : 0, bindingCounts: NO_INTS, bindingBones: NO_INTS, bindingX: NO_NUMBERS, bindingY: NO_NUMBERS, bindingWeights: NO_NUMBERS };
}

/** A mesh's (or a linked mesh's source's) vertices: every stored number through `Math.fround` (src/core/vertices.ts, *A mesh's vertices*). */
function meshAttachment(at: AttachmentHead, vertices: ModelVertices, indexOf: (name: string) => number, rewrite: RuntimePlant['bindingIndex'], bones: number): RuntimeAttachment {
  if (!vertices.weighted) {
    const n = vertices.xy.length - (vertices.xy.length % 2);
    const local = new Float64Array(n);
    for (let i = 0; i < n; i++) local[i] = Math.fround(vertices.xy[i]);
    return vertexAttachment(at, DRAW_MESH, local, n);
  }
  const counts: number[] = [];
  const ids: number[] = [];
  const xs: number[] = [];
  const ys: number[] = [];
  const ws: number[] = [];
  for (const influences of vertices.bindings) {
    counts.push(influences.length);
    for (const b of influences) {
      const i = indexOf(b.bone);
      ids.push(rewrite === undefined ? i : rewrite(i, bones));
      xs.push(Math.fround(b.x));
      ys.push(Math.fround(b.y));
      ws.push(Math.fround(b.weight));
    }
  }
  return { ...at, deformCount: ids.length * 2, draw: DRAW_WEIGHTED, local: NO_NUMBERS, count: counts.length * 2, bindingCounts: Int32Array.from(counts), bindingBones: Int32Array.from(ids), bindingX: Float64Array.from(xs), bindingY: Float64Array.from(ys), bindingWeights: Float64Array.from(ws) };
}

/** A path attachment's vertices and bindings: stored and deformed like a mesh, never drawn into `RuntimePose.vertices`. */
function pathAttachment(at: AttachmentHead, vertices: ModelVertices, indexOf: (name: string) => number, rewrite: RuntimePlant['bindingIndex'], bones: number): RuntimeAttachment {
  const m = meshAttachment(at, vertices, indexOf, rewrite, bones);
  return { ...m, draw: DRAW_NONE, count: 0 };
}
