import type { LoadedData, Skeleton, Timeline } from './loaded-types.ts';
import { poseParts, poseReading } from './pose-reading.ts';

type Apply = (skeleton: Skeleton, time: number) => void;
type Create = (data: LoadedData) => Skeleton;

/**
 * What one timeline's own `apply` does with the `add` argument.
 *
 * - `accumulates` — a second application adds to the first, so two sliders both
 *   `additive` compose on it.
 * - `overwrites` — it writes its value whatever `add` says, so the later slider
 *   owns the property and `"additive": true` is not the repair.
 * - `inert` — applied with the arguments a slider passes it changes nothing a
 *   pose holds, so there is nothing for a second slider to erase.
 */
export type TimelineAddBehaviour = 'accumulates' | 'overwrites' | 'inert';

/**
 * The displacement the second start state carries, chosen to be exact in binary
 * floating point so the probe adds no rounding of its own.
 */
const PROBE_DISPLACEMENT = 0.375;

/** The whole of what a timeline could have changed, in one comparable string. */
function skeletonReading(skeleton: Skeleton): string {
  const parts: string[] = [];
  for (const bone of skeleton.bones) parts.push(poseReading(bone.appliedPose));
  for (const slot of skeleton.slots) parts.push(poseReading(slot.appliedPose));
  for (const constraint of skeleton.constraints) parts.push(poseReading(constraint.appliedPose as object));
  parts.push(skeleton.drawOrder.appliedPose.map((slot) => slot.data.name).join('>'));
  return parts.join('|');
}

/**
 * The two start states a probe is taken from, in order: the setup pose, and the
 * setup pose displaced.
 *
 * ⚠️ Both are needed and neither is redundant. From the **setup** pose a
 * `DeformTimeline` is live, because its `apply` is gated on the slot still
 * holding the attachment the timeline names. From the **displaced** pose a
 * timeline whose every key states its target's own setup value is still seen to
 * write, which from the setup pose alone would read as `inert` — a later slider
 * keying a slot's colour to exactly the colour it already has erases an earlier
 * one just the same.
 */
function probeStartStates(skeleton: Skeleton): Array<() => void> {
  return [
    () => undefined,
    () => {
      for (const bone of skeleton.bones) displacePose(bone.appliedPose);
      for (const slot of skeleton.slots) {
        displacePose(slot.appliedPose);
        slot.appliedPose.setAttachment(null);
      }
      for (const constraint of skeleton.constraints) displacePose(constraint.appliedPose as object);
      skeleton.drawOrder.appliedPose.push(...skeleton.drawOrder.appliedPose.splice(0, 1));
    },
  ];
}

/** Move every number a pose holds, so "it wrote nothing" cannot mean "it wrote what was there". */
function displacePose(pose: object): void {
  for (const key of Object.keys(pose)) {
    const value = (pose as Record<string, unknown>)[key];
    if (typeof value === 'number') {
      (pose as Record<string, number>)[key] = value + PROBE_DISPLACEMENT;
      continue;
    }
    if (value === null || typeof value !== 'object' || Array.isArray(value)) continue;
    const record = value as Record<string, unknown>;
    const keys = Object.keys(record);
    if (keys.length > 0 && keys.every((one) => typeof record[one] === 'number')) {
      for (const one of keys) (record as Record<string, number>)[one] += PROBE_DISPLACEMENT;
    }
  }
}

/** Every time the timeline's own frames name, the midpoints between them, and one past the end. */
function probeTimes(timeline: Timeline): number[] {
  const stride = timeline.getFrameEntries();
  const frames = timeline.frames;
  const at: number[] = [];
  for (let i = 0; i < frames.length; i += stride) at.push(frames[i]);
  const between: number[] = [];
  for (let i = 1; i < at.length; i++) between.push((at[i - 1] + at[i]) / 2);
  return [...at, ...between, (at.length ? at[at.length - 1] : 0) + 1];
}

/**
 * 🚨 **What `apply` does with `add`, posed rather than read off a flag.**
 *
 * `Timeline.additive` is the runtime's own declaration that a class "supports
 * being applied additively", and for two classes it is not what the class does:
 * `PathConstraintMixTimeline` and `SliderTimeline` declare `false` and pass the
 * `add` argument straight through anyway. A40 read the flag, so it refused two
 * correct rigs with a sentence about the runtime the runtime does not perform
 * (issue #655, measured by `PS143` over all thirty spellings of the motion
 * vocabulary).
 *
 * So the answer is taken from the object instead. The timeline is applied with
 * exactly the arguments `Slider.update` passes — `firedEvents` null, `alpha` 1,
 * `MixFrom.current`, `appliedPose` true — **twice**, at every time its own
 * frames name. A second application that moves the pose again is a class that
 * honours `add`; one that lands on the same value is a class that writes
 * outright; one that never moves the pose at all writes nothing a second slider
 * could erase, which is what an events timeline under a slider *is*.
 *
 * ⛔ Rejected: reading the source of `apply` (not a measurement of anything, and
 * a class whose body changes under a runtime bump would still read the old
 * answer), and a table of the two disagreeing classes written here (the same
 * hand-kept list this repository has a judgment about — it would have been
 * written after the census found two and been wrong at the third).
 *
 * ⚠️ **The skeleton wears every skin in turn, and that is not thoroughness.**
 * `Skeleton.updateCache` leaves a `skinRequired` constraint inactive under the
 * skins that do not list it, and an inactive target makes ANY timeline read
 * `inert` — a fact about that skin, not about the class. Reading one skin would
 * put a whole class in the third state and quietly stop refusing pairs that
 * share it, which is this repository's worst failure shape: a gate that looks
 * kept while checking nothing. The strongest verdict any skin produces wins.
 */
export function timelineAddBehaviour(data: LoadedData, timeline: Timeline, create: Create, apply: Apply): TimelineAddBehaviour {
  let wrote = false;
  for (const skin of [null, ...data.skins]) {
    const skeleton = create(data);
    if (skin !== null) skeleton.setSkin(skin);
    for (const displace of probeStartStates(skeleton)) {
      for (const time of probeTimes(timeline)) {
        skeleton.setupPose();
        for (const bone of skeleton.bones) bone.resetConstrained();
        for (const slot of skeleton.slots) slot.resetConstrained();
        for (const constraint of skeleton.constraints) constraint.resetConstrained();
        skeleton.drawOrder.resetConstrained();
        displace();
        const before = skeletonReading(skeleton);
        apply(skeleton, time);
        const once = skeletonReading(skeleton);
        apply(skeleton, time);
        if (skeletonReading(skeleton) !== once) return 'accumulates';
        if (once !== before) wrote = true;
      }
    }
  }
  return wrote ? 'overwrites' : 'inert';
}

/** One skin under one start state of `timelineAddBehaviour`'s probe: what the cell reads, and every pose field the applications moved. */
export interface TimelineAddCell {
  /** The skin worn, `(none)` for no skin set. */
  view: string;
  state: 'setup' | 'displaced';
  /** `A` a second application moved the pose at some time, `W` only the first did, `-` neither ever did. */
  letter: 'A' | 'W' | '-';
  /** Each field the first or the second application moved, at each time: `bone:<name>.<key>`, `slot:<name>.<key>` or `constraint:<name>.<key>`, with its three readings. */
  changed: Array<{ field: string; t: number; before: string; once: string; twice: string }>;
}

/**
 * `timelineAddBehaviour`'s probe, every cell kept: the same skins, start states,
 * times and arguments, read per field rather than as one string — what the
 * core suite's `CO27` holds the core's additive probe (`src/core/additive.ts`)
 * to, cell by cell and value by value (issue #1025, cut 4c-5). The class the
 * cells read is held to `timelineAddBehaviour`'s own answer on every timeline
 * there, so the two cannot drift.
 */
export function timelineAddCells(data: LoadedData, timeline: Timeline, create: Create, apply: Apply): TimelineAddCell[] {
  const fields = (skeleton: Skeleton): Map<string, string> => {
    const out = new Map<string, string>();
    const take = (kind: string, name: string, pose: object): void => {
      for (const [key, text] of poseParts(pose)) out.set(`${kind}:${name}.${key}`, text);
    };
    for (const bone of skeleton.bones) take('bone', bone.data.name, bone.appliedPose);
    for (const slot of skeleton.slots) take('slot', slot.data.name, slot.appliedPose);
    for (const constraint of skeleton.constraints) take('constraint', constraint.data.name, constraint.appliedPose as object);
    out.set('drawOrder', skeleton.drawOrder.appliedPose.map((slot) => slot.data.name).join('>'));
    return out;
  };
  const cells: TimelineAddCell[] = [];
  for (const skin of [null, ...data.skins]) {
    const skeleton = create(data);
    if (skin !== null) skeleton.setSkin(skin);
    probeStartStates(skeleton).forEach((displace, at) => {
      const cell: TimelineAddCell = { view: skin?.name ?? '(none)', state: at === 0 ? 'setup' : 'displaced', letter: '-', changed: [] };
      for (const time of probeTimes(timeline)) {
        skeleton.setupPose();
        for (const bone of skeleton.bones) bone.resetConstrained();
        for (const slot of skeleton.slots) slot.resetConstrained();
        for (const constraint of skeleton.constraints) constraint.resetConstrained();
        skeleton.drawOrder.resetConstrained();
        displace();
        const before = fields(skeleton);
        apply(skeleton, time);
        const once = fields(skeleton);
        apply(skeleton, time);
        const twice = fields(skeleton);
        let wrote = false;
        let again = false;
        for (const [field, b] of before) {
          const o = once.get(field) ?? '';
          const w = twice.get(field) ?? '';
          if (o !== b) wrote = true;
          if (w !== o) again = true;
          if (o !== b || w !== o) cell.changed.push({ field, t: time, before: b, once: o, twice: w });
        }
        if (again) cell.letter = 'A';
        else if (wrote && cell.letter === '-') cell.letter = 'W';
      }
      cells.push(cell);
    });
  }
  return cells;
}
