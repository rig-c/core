/**
 * Where a scaleX drive's inertia lever divides by a collapsed length — the
 * second reading `rigc explain` prints under its physics block, when asked
 * for with `--lever-fold <fraction>` (issue #1427).
 *
 * ## The mechanism it reads
 *
 * A physics constraint that drives `scaleX` kicks its scale offset by its
 * bone's motion over a length: `scaleOffset += (dx·cos + dy·sin) · inertia /
 * rr` (`../core/constraints_physics.ts`, *The step*; spine-core 4.3.13's
 * `update` divides by the same `r`). `limit` caps `dx` and `dy`; nothing caps
 * the division, and the kick is skipped only when `rr` is not above 0. What
 * `rr` is depends on the drive:
 *
 * - with `rotate` or `shearX` driven too, `rr = length · |world x axis|` — the
 *   bone's world x-axis length (`√(a² + c²)` of the world matrix the step is
 *   handed, before the constraint moves it) times its length;
 * - with `scaleX` alone, `rr = length · |world x axis| − scaleLag · shown`
 *   — the same product less the last integration's move of the offset,
 *   weighted by how much of it was shown.
 *
 * ⚠️ **The divisor, not the world length alone, and this is measured, not
 * argued.** Issue #1422 traced a 5-link scaleX-only chain (inertia 10, `fps`
 * 15, 0.95 of the step bound) whose link 3 jumped its offset 24.3 → 349 in one
 * step, and read the cause as the bone's world length near 0. Walked here,
 * that step's lever reads link 3's world x axis at 0.5636 of its setup length
 * — and divides by 0.0588 of its setup divisor, because `scaleLag · shown`
 * (25.24 × 1) takes almost all of `length · |world x axis|` (28.18) away. A
 * reading of the world length alone misses that step at any fraction below
 * 0.5636 and names steps where the kick is skipped altogether (the same link
 * three steps earlier reads 0.481 of its setup length while `rr` is −8.47, so
 * nothing is divided); `LV04` plants it. On a drive that rotates too the two
 * are the same number, so nothing the card meant is lost.
 *
 * Whether a chain gets there depends on how far an offset swings, which no
 * authored number states (#1422's ruling), so this is a reading and not a
 * refusal.
 *
 * ## What it names
 *
 * Per animation, for every constraint that drives `scaleX`:
 *
 * - **the collapsed divisions** — the steps where the constraint's lever
 *   divides (`rr` above 0) by less than `fraction` × the divisor it would take
 *   at the setup pose, `length · |world x axis|` there (no lag has been
 *   integrated yet). A lever divides on a step where the constraint is not
 *   pending (the first update after a reset takes the bone where it is and
 *   integrates nothing), its `mix` is not 0 and its `inertia` is not 0 — with
 *   `inertia` 0 the quotient is multiplied by 0. Each line gives the least
 *   divisor, as that fraction, with the world x-axis length the lever read on
 *   that step beside it. `fraction` is the caller's, stated: there is no
 *   default, because what counts as collapsed is not a number the rig carries.
 * - **the jumps** — the steps where the scale factor the constraint applies,
 *   `1 + scaleOffset · mix · scaleX`, moves by more than 1 from one step to
 *   the next: by more than the bone's own setup scale, since the factor is 1
 *   at the setup pose and multiplies whatever scale the bone already has.
 *   That threshold is the card's, and it is the setup scale — not a choice.
 *
 * The walk is the whirl's (./turn.ts, *The walk*): the setup pose with every
 * physics state reset, then steps of `1 / WHIRL_HZ` to the duration, posed by
 * rigc's core — the walk #1422 traced on spine-core (CO56's recipe), so the
 * steps named are the steps a player draws. The reading hooks the core's
 * per-constraint step, reads the state the step is about to divide with, and
 * calls `stepPhysics` itself, unchanged, so what it reads is what poses.
 *
 * ⚠️ **The world matrix, not the parent's local scale.** Physics moves the
 * world matrix and never a bone's local transform, so a parent's local
 * `scaleX` stays at its setup value through every collapse this card is
 * about, and a reading of it names nothing on #1422's chain (`LV03` plants
 * it).
 *
 * A reading, not a gate: it decides nothing, and `explain`'s exit is the same
 * whatever it prints.
 */
import { posedBones } from '../core/animation.ts';
import { type CompiledDocument, CoreInputError, underNoSkin } from '../core/index.ts';
import { poseRawAnimationEach } from '../core/raw.ts';
import { observeLever, type LeverSeen } from './lever-step.ts';
import { checkedWhirlSteps, physicsSubjects, sliderTableWhy, WHIRL_HZ } from './walk.ts';

export interface LeverPlant {
  /**
   * `LV03`'s and `LV04`'s plants, a control's and never a caller's:
   * - `'parent-local-scale'` — the constrained bone's parent's local
   *   `scaleX` (setup and keys) in place of the lever's divisor;
   * - `'world-length'` — `length · |world x axis|` alone, the scaleX-only
   *   drive's `scaleLag · shown` left out, which is the card's own wording.
   */
  measure?: 'parent-local-scale' | 'world-length';
}

/** One constraint's lever over one animation's walk. */
export interface LeverRead {
  constraint: string;
  bone: string;
  /** The divisor the lever would take at the setup pose — `length · |world x axis|` there; `null` when not read (`why`). */
  setup: number | null;
  /** Every step whose lever divided by less than `fraction` × `setup`, ascending: the least divisor on it, and the world x-axis length the lever read there as a share of the setup pose's. */
  folds: LeverCollapse[];
  /** The least of those divisors — the earliest on a tie; `null` when there is none. */
  least: LeverCollapse | null;
  /** Every step whose applied scale factor moved by more than 1, ascending: the offset before and after, and the factor's move. */
  jumps: LeverJump[];
  /** The largest of those moves — the earliest on a tie; `null` when there is none. */
  largest: LeverJump | null;
  /** Why the constraint was not read; `null` when it was. */
  why: string | null;
}

/** One step a lever divided by a collapsed divisor: the step, its time, the divisor and the world x axis as a share of the setup pose's. */
export interface LeverCollapse {
  step: number;
  time: number;
  divisor: number;
  world: number;
}

/** One step a scale factor moved by more than its setup scale: the step, its time, the offset before and after, and the factor's move. */
export interface LeverJump {
  step: number;
  time: number;
  from: number;
  to: number;
  size: number;
}

/** One animation's walk and its scaleX constraints' levers. */
export interface LeverAnimation {
  animation: string;
  steps: number;
  reads: LeverRead[];
  refused: string | null;
}

/** The whole reading: the fraction it was taken at, the constraints with nothing to read, and each animation's walk. */
export interface LeverReading {
  fraction: number;
  /** Physics constraints that drive no `scaleX`, in declaration order — no lever of theirs divides by a length. */
  unread: string[];
  animations: LeverAnimation[];
}

/** A fraction `--lever-fold` can state — finite, above 0 and at most 1 — or the sentence refusing it. */
export function leverFractionWhy(value: number): string | null {
  return Number.isFinite(value) && value > 0 && value <= 1 ? null : `${String(value)} is not a fraction above 0 and at most 1`;
}

/**
 * Every animation of `doc` walked as the whirl walks it, and each scaleX
 * constraint's collapsed divisions and jumps (the header above). `fraction`
 * is the caller's stated threshold; a value `leverFractionWhy` refuses is
 * refused here too, by name.
 */
export function leverReading(doc: CompiledDocument, fraction: number, plant: LeverPlant = {}): LeverReading {
  const bad = leverFractionWhy(fraction);
  if (bad !== null) throw new CoreInputError(`the lever reading's fraction: ${bad}`);
  const view = underNoSkin(doc);
  const all = physicsSubjects(view);
  const drivesScale = new Set<string>();
  for (const c of view.constraints) if (c.record?.kind === 'physics' && c.record.scaleX > 0) drivesScale.add(c.record.name);
  const constraints = all.filter((c) => drivesScale.has(c.name));
  const out: LeverReading = { fraction, unread: all.filter((c) => !drivesScale.has(c.name)).map((c) => c.name), animations: [] };
  if (constraints.length === 0) return out;
  const bones = new Map(view.bones.map((b) => [b.name, b] as const));
  for (const animation of view.animations) {
    const fresh = (why: string | null): LeverRead[] => constraints.map((c) => ({ constraint: c.name, bone: c.bone, setup: null, folds: [], least: null, jumps: [], largest: null, why }));
    const sliderWhy = sliderTableWhy(view, animation.name);
    if (sliderWhy !== null) {
      out.animations.push({ animation: animation.name, steps: 0, refused: null, reads: fresh(sliderWhy) });
      continue;
    }
    // The plant's figure, set per pose as it is visited: the parent's local |scaleX| as the animation poses it then.
    let locals: Map<string, number> | null = null;
    const parentScale = (bone: string): number => {
      const parent = bones.get(bone)?.parent;
      return parent === undefined || locals === null ? Number.NaN : (locals.get(parent) ?? Number.NaN);
    };
    // What the hook saw on the pose being made, by constraint; emptied as each pose is visited.
    const seen = new Map<string, LeverSeen>();
    const parentPlant = plant.measure === 'parent-local-scale';
    const hook = observeLever(seen, plant.measure === 'world-length', parentPlant ? parentScale : undefined);
    const reads = fresh(null);
    const setupWorld = constraints.map((): number => Number.NaN);
    const last = constraints.map((): number | null => null);
    const lost = constraints.map((): { step: number; time: number } | null => null);
    const localsAt = (time: number): Map<string, number> => new Map(posedBones(view, animation.timelines, time).map((b) => [b.name, Math.abs(b.scaleX ?? 1)] as const));
    let steps = 0;
    let refused: string | null = null;
    try {
      steps = checkedWhirlSteps(animation.timelines.duration);
      if (parentPlant) locals = localsAt(0);
      poseRawAnimationEach(view, animation.name, new Array<number>(steps).fill(1 / WHIRL_HZ), { physicsStep: hook }, 'setup', (pose, index) => {
        for (let i = 0; i < constraints.length; i++) {
          const s = seen.get(constraints[i].name);
          if (s === undefined || lost[i] !== null) continue;
          const r = reads[i];
          if (index === 0) {
            r.setup = s.handed;
            setupWorld[i] = s.world;
            last[i] = s.offset;
            continue;
          }
          if ((s.divided !== null && !Number.isFinite(s.divided.divisor)) || !Number.isFinite(s.world) || !Number.isFinite(s.offset)) {
            lost[i] = { step: index, time: pose.trackTime };
            continue;
          }
          if (s.divided !== null && r.setup !== null && s.divided.divisor < fraction * r.setup) {
            const collapse = { step: index, time: pose.trackTime, divisor: s.divided.divisor, world: s.divided.world / setupWorld[i] };
            r.folds.push(collapse);
            if (r.least === null || collapse.divisor < r.least.divisor) r.least = collapse;
          }
          const from = last[i];
          if (from !== null) {
            const size = Math.abs(s.offset - from) * s.weight;
            if (size > 1) {
              const jump = { step: index, time: pose.trackTime, from, to: s.offset, size };
              r.jumps.push(jump);
              if (r.largest === null || size > r.largest.size) r.largest = jump;
            }
          }
          last[i] = s.offset;
        }
        seen.clear();
        // The next pose's steps read the parent's local scale at the time that pose is applied at.
        if (parentPlant) locals = localsAt(Math.min(pose.trackTime + 1 / WHIRL_HZ, animation.timelines.duration));
      });
    } catch (err) {
      if (!(err instanceof CoreInputError)) throw err;
      refused = err.message;
    }
    for (let i = 0; i < constraints.length; i++) {
      const r = reads[i];
      const gone = lost[i];
      const why =
        refused !== null
          ? `the core refused to pose the walk — ${refused}`
          : constraints[i].why ?? (r.setup === null
              ? 'its constraint was not stepped at the setup pose, so there is no setup divisor to compare with'
              : !(r.setup > 0 && Number.isFinite(r.setup))
                ? `its setup divisor (length × world x axis) is ${String(r.setup)}, so no fraction of it is a divisor a step can fall below`
                : gone !== null
                  ? `its lever's divisor, its world x axis or its scale offset is not a number from step ${gone.step} (t=${gone.time.toFixed(4)}s)`
                  : null);
      // A reading that stopped is not read at all, rather than the steps it reached before it stopped (the whirl's `WH04`, for the same silence).
      if (why !== null) Object.assign(r, { folds: [], least: null, jumps: [], largest: null, why });
    }
    out.animations.push({ animation: animation.name, steps, refused, reads });
  }
  return out;
}
