import { deformAt, setupArray } from '../../deform.ts';
import type { TracksPlant } from '../contract.ts';
import type { Pose } from '../pose.ts';
import { FIRST, type MixTimeline, SETUP } from '../timelines.ts';

/** `DeformTimeline.apply`: every live slot showing the record the timeline keys, its deform array mixed. */
export function applyDeform(plant: TracksPlant, pose: Pose, tl: Extract<MixTimeline, { type: 'deform' }>, time: number, alpha: number, from: number, add: boolean): void {
  const keys = tl.timeline.deform;
  if (keys === null) return;
  pose.slots.forEach((s, k) => {
    if (!pose.slotLive(k)) return;
    const shown = pose.resolve(k, s.placeholder);
    if (!shown.vertex || shown.timeline !== tl.identity || shown.vertices === null) return;
    const vertices = shown.vertices;
    if (!s.seen.includes(tl.identity)) s.seen.push(tl.identity);
    const target = (plant.deform ?? deformAt)(vertices, keys, time);
    let mixFrom = from;
    if (s.deform === null) mixFrom = SETUP;
    if (target === null) {
      // `applyBeforeFirst`.
      if (mixFrom === SETUP) s.deform = null;
      else if (mixFrom === FIRST) {
        if (alpha === 1) {
          s.deform = null;
          return;
        }
        const current = s.deform as number[];
        if (!vertices.weighted) {
          const setup = setupArray(vertices);
          s.deform = current.map((c, i) => c + (setup[i] - c) * alpha);
        } else {
          const keep = 1 - alpha;
          s.deform = current.map((c) => c * keep);
        }
      }
      return;
    }
    // `applyToSlot`: added only over a deform already there — over none it is the setup pose's branch, additive or not.
    const fromSetup = mixFrom === SETUP;
    if (alpha === 1) {
      if (add && !fromSetup) {
        const current = s.deform as number[];
        if (!vertices.weighted) {
          const setup = setupArray(vertices);
          s.deform = current.map((c, i) => c + (target[i] - setup[i]));
        } else s.deform = current.map((c, i) => c + target[i]);
      } else s.deform = [...target];
    } else if (fromSetup) {
      if (!vertices.weighted) {
        const setup = setupArray(vertices);
        s.deform = target.map((v, i) => setup[i] + (v - setup[i]) * alpha);
      } else s.deform = target.map((v) => v * alpha);
    } else if (add) {
      const current = s.deform as number[];
      if (!vertices.weighted) {
        const setup = setupArray(vertices);
        s.deform = current.map((c, i) => c + (target[i] - setup[i]) * alpha);
      } else s.deform = current.map((c, i) => c + target[i] * alpha);
    } else {
      const current = s.deform as number[];
      s.deform = current.map((c, i) => c + (target[i] - c) * alpha);
    }
  });
}
