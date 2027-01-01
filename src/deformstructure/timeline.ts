import { heldArray } from '../core/deform/arrays.ts';
import { deformPolyline } from '../core/deform/interpolate.ts';
import type { CoreAttachmentTimeline, CoreDeformKey } from '../core/deform/timelines.ts';
import { CoreInputError } from '../core/index/schema.ts';
import type { modelRecords } from './records.ts';
import type { SurveyDeformTimeline, SurveySkin } from './types.ts';

/** The stored readings of a single deform timeline. */
export function modelDeformTimeline(
  t: CoreAttachmentTimeline,
  keys: readonly CoreDeformKey[],
  slotIndex: ReadonlyMap<string, number>,
  { meshOf, recordAt }: ReturnType<typeof modelRecords>,
  skinOf: (name: string) => SurveySkin | null,
): SurveyDeformTimeline {
  const at = slotIndex.get(t.slot);
  if (at === undefined) throw new CoreInputError(`the deform timeline ${t.skin}/${t.slot}/${t.attachment} names slot "${t.slot}", which is not a slot of the model document`);
  const mesh = meshOf(t);
  const entry = recordAt(t.skin, t.slot, t.attachment);
  const g = entry?.geometry;
  const vertices = g !== undefined && g.kind !== 'region' && g.kind !== 'linkedmesh' ? g.vertices : null;
  const held = new Map<number, number[]>();
  return {
    slotIndex: at,
    mesh,
    frames: keys.map((k) => k.time),
    vertices: (frame) => {
      const key = keys[frame];
      if (key === undefined || vertices === null) return undefined;
      let array = held.get(frame);
      if (array === undefined) {
        array = heldArray(vertices, key);
        held.set(frame, array);
      }
      return array;
    },
    curve: (frame) => {
      const a = keys[frame];
      const b = keys[frame + 1];
      if (a === undefined || b === undefined) throw new CoreInputError(`the deform timeline ${t.skin}/${t.slot}/${t.attachment} has no segment after key ${frame}`);
      if (a.curve === 'linear') return { kind: 'linear' };
      if (a.curve === 'stepped') return { kind: 'stepped' };
      return { kind: 'bezier', points: deformPolyline(a, b, a.curve) };
    },
    placement: () => ({ skin: t.skin, holder: skinOf(t.skin), placeholder: t.attachment }),
  };
}
