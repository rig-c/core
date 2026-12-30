import type { AttachmentRest, Frame, Poser } from '../render_shared.ts';
import { InspectError, type InspectPlant, type InspectRequest } from './contract.ts';
import { restKey } from './mesh.ts';
import { foldExtent, foldedAt, foldsOf, indexRuns, setupArea, setupReading } from '../folds.ts';

export type WorldBox = [number, number, number, number];

/** The word `--zoom` takes for the fold reading's box rather than a bone's or a slot's (issue #1386). */
export const ZOOM_FOLDS = 'folds';

/**
 * `--zoom folds`: the world box of every folded triangle of every kept mesh at
 * the times drawn — the box the legend's `folds[]` states per tile, unioned —
 * or, when none is folded there, `null` and the sentence that says which frames
 * of the grid do fold, so the refusal points at them.
 */
export function foldsZoomBox(
  poser: Poser,
  poses: ReadonlyArray<{ frame: Frame }>,
  grid: readonly Frame[],
  slotsOut: ReadonlySet<string>,
  request: InspectRequest,
  plant: InspectPlant,
): { box: WorldBox; folds: string } | { miss: string } {
  const rests = new Map<string, AttachmentRest>();
  const restOf = (frames: ReadonlyArray<{ frame: Frame }>): void => {
    for (const r of poser.rest(request.skin, frames.map((p) => p.frame.attachments ?? []))) rests.set(restKey(r.slot, r.attachment), r);
  };
  restOf(poses);
  const box: WorldBox = [Infinity, Infinity, -Infinity, -Infinity];
  for (const { frame } of poses) {
    for (const shown of frame.attachments ?? []) {
      if (slotsOut.has(shown.slot)) continue;
      const rest = rests.get(restKey(shown.slot, shown.attachment));
      if (rest === undefined || rest.kind !== 'mesh') continue;
      const extent = foldExtent(rest, shown.vertices, foldedAt(rest, setupReading(rest), shown.vertices), setupArea(rest), plant.foldPlant);
      if (extent === null) continue;
      box[0] = Math.min(box[0], extent.box[0]);
      box[1] = Math.min(box[1], extent.box[1]);
      box[2] = Math.max(box[2], extent.box[2]);
      box[3] = Math.max(box[3], extent.box[3]);
    }
  }
  const kept = request.slotFilter === undefined ? 'mesh' : 'mesh the filter keeps';
  if (box.every(Number.isFinite)) return { box, folds: `every triangle of every ${kept} folded over at the time(s) drawn` };
  const at = request.animation === null ? 'the setup pose' : `t=${request.times.map((t) => `${t}s`).join(', ')}`;
  if (request.animation === null) {
    return { miss: `no ${kept} has a triangle folded over at ${at} — the setup pose is what a fold is read against, so nothing folds there; name --animation <name> --at <s>` };
  }
  // Where the grid does fold: the reading `render --folds` prints, over every frame of it, for the kept meshes.
  restOf(grid.map((frame) => ({ frame })));
  const keptRest = [...rests.values()].filter((r) => !slotsOut.has(r.slot));
  const read = grid.map((frame, index) => ({ index, time: frame.time, attachments: (frame.attachments ?? []).filter((a) => !slotsOut.has(a.slot)) }));
  const folding = foldsOf(keptRest, read).filter((m) => m.worst !== null);
  const where =
    folding.length === 0
      ? `no ${kept} folds on any frame of ${JSON.stringify(request.animation)} at ${request.fps} fps`
      : `at ${request.fps} fps these do: ${folding
          .map((m) => `"${m.slot}" on frame(s) [${indexRuns(m.frames.map((f) => f.index))}], worst frame ${m.worst?.index} (t=${m.worst?.time.toFixed(4)}s)`)
          .join('; ')}`;
  return { miss: `no ${kept} has a triangle folded over at ${at} of ${JSON.stringify(request.animation)} — ${where}` };
}

/** The world box of what `--zoom` names, over every pose of the picture. */
export function zoomBox(
  poser: Poser,
  poses: ReadonlyArray<{ frame: Frame }>,
  target: string,
  lengths: Map<string, number>,
): { box: WorldBox; bone?: string; slot?: string } {
  const isBone = poser.bones.some((b) => b.name === target);
  const isSlot = poser.slots.some((s) => s.name === target);
  if (isBone && isSlot) {
    // A rig names a slot after its bone often; which box is meant is the caller's to say, not a guess.
    throw new InspectError(
      `--zoom ${JSON.stringify(target)} names both a bone and a slot; say which with --zoom bone:${target} or --zoom slot:${target}`,
    );
  }
  let kind: 'bone' | 'slot' | null = isBone ? 'bone' : isSlot ? 'slot' : null;
  let name = target;
  for (const prefix of ['bone', 'slot'] as const) {
    if (kind === null && target.startsWith(`${prefix}:`)) {
      name = target.slice(prefix.length + 1);
      const has = prefix === 'bone' ? poser.bones.some((b) => b.name === name) : poser.slots.some((s) => s.name === name);
      if (has) kind = prefix;
    }
  }
  if (kind === null) {
    throw new InspectError(
      `--zoom ${JSON.stringify(target)}: no bone or slot of that name. Bones: [${poser.bones.map((b) => b.name).join(', ')}]; ` +
        `slots: [${poser.slots.map((s) => s.name).join(', ')}]`,
    );
  }
  const box: WorldBox = [Infinity, Infinity, -Infinity, -Infinity];
  const take = (x: number, y: number): void => {
    box[0] = Math.min(box[0], x);
    box[1] = Math.min(box[1], y);
    box[2] = Math.max(box[2], x);
    box[3] = Math.max(box[3], y);
  };
  for (const { frame } of poses) {
    if (kind === 'bone') {
      const b = frame.bones?.find((s) => s.name === name);
      if (b === undefined) continue;
      if (b.a === 0 && b.b === 0 && b.c === 0 && b.d === 0) continue;
      const length = lengths.get(name) ?? 0;
      take(b.worldX, b.worldY);
      take(b.worldX + length * b.a, b.worldY + length * b.c);
    } else {
      for (const shown of frame.attachments ?? []) {
        if (shown.slot !== name) continue;
        for (let i = 0; i + 1 < shown.vertices.length; i += 2) take(shown.vertices[i], shown.vertices[i + 1]);
      }
    }
  }
  if (!box.every(Number.isFinite)) {
    throw new InspectError(
      kind === 'bone'
        ? `--zoom ${JSON.stringify(target)}: bone "${name}" is not posed at any time of this picture (its world matrix is 0 — unposed by the skin, or a scale of 0)`
        : `--zoom ${JSON.stringify(target)}: slot "${name}" shows no region or mesh at any time of this picture`,
    );
  }
  return kind === 'bone' ? { box, bone: name } : { box, slot: name };
}
