/**
 * What one timeline does when it is applied additively — the question A40
 * asks of the timeline a later slider shares with an earlier one (issue
 * #1025, cut 4c-5 of step 4c of #380). The validator asks the runtime by
 * posing (`timelineAddBehaviour` in `src/validate.ts`): the timeline applied
 * with `add` set, at alpha 1, `MixFrom.current`, no events, TWICE, at every
 * time its own keys name, the midpoints between them and one past the last,
 * from two start states — the setup pose, and the setup pose with every number
 * a pose holds moved by `0.375`, every slot showing nothing and the draw order
 * turned by one — under no skin and under every skin. A second application
 * that moves the pose again is `accumulates`; one that moved it the first time
 * and not the second is `overwrites`; one that never moves it is `inert`; the
 * strongest any cell reads wins. This module answers the same question from
 * the model document, with the core's own readings.
 *
 * ## The class is not a function of the timeline's kind alone
 *
 * Measured first, by posing the runtime's probe over a seeded population that
 * reaches every timeline the catalogue lists (`src/timelines.ts`), each in
 * three value variants — keys away from the setup, keys stating the setup
 * values, keys stating the identity (0, scale 1, white, no draw-order move) —
 * under no skin, the default skin and a second one, with targets active under
 * one skin only (234 timelines, the core suite's `CO27`): of the 36
 * spellings, 18 read one class on every timeline and 18 did not — every
 * adding kind read `accumulates` on some timelines and `inert` on others, and
 * a deform read all three. The kind decides what an application CAN do; three
 * facts of the rig decide what it does:
 *
 * - **Whether its target is active under some skin.** A timeline whose bone,
 *   slot bone or constraint is inactive under every view writes nothing:
 *   `inert`, whatever its kind. The rules are the core's own — `activeBones`,
 *   `slotTimelinesApply`, `constraintInactiveWhy` (an ik is gated on its
 *   target, a transform on its source, a path on its slot's bone, a physics
 *   constraint on its bone, a slider on its dial) — measured equal here on an
 *   ik over a skin-required bone (applied) and onto one (not applied).
 * - **Whether a deform or sequence timeline's attachment is shown.** Both
 *   are gated on the slot showing the record they are keyed on, or a linked
 *   mesh that plays its timelines (`playsTimeline`); from the displaced
 *   state the slot shows nothing, so only the setup state can be written. A
 *   deform keyed on a record no view shows at setup is `inert`; a deform
 *   whose every offset is 0 fills the empty deform array once and adds 0 the
 *   second time — `overwrites`, not `accumulates`.
 * - **Whether the value it adds is 0.** The ten bone value timelines, the
 *   transform mixes, a path's position and mix, physics wind and gravity and
 *   a slider's time and mix ADD: `current + v` (a scale `current + (v·setup −
 *   setup)`, the setup's and not the current's — a displaced `scaleX` 1.875
 *   over setup 1.5 keyed 3 read 4.875). Keyed to 0 (a scale to 1) they write
 *   nothing at all: `inert`.
 *
 * So the class is a computation over the document, and the table in `catalogue.ts`
 * carries only what the kind contributes — what its application does when it
 * writes. The rest is computed per cell, as the probe reads it. (What the
 * runtime calls the timeline is the validator's table, `RUNTIME_TIMELINE`,
 * since issue #1054.)
 *
 * ## The cells, per kind
 *
 * - `adds`: each field `once = current + d`, `twice = once + d`, `d` the
 *   keyed value at the time (`channelAt`, the runtime's curve as the core
 *   reproduces it), a scale's `v·setup − setup`; `current` the setup value,
 *   or the setup value plus `0.375`. A deform: the setup state holds no
 *   deform, `once` is the keyed array (`deformAt`) and `twice` the core's
 *   additive blend of it over itself at alpha 1 (`blendDeform`).
 * - `writes`: the keyed value replaces the current one — a number through the
 *   setup blend at alpha 1, `current + (v − current)`, a mass as its inverse; a
 *   colour channel the keyed value clamped to [0, 1]; an ik's flags as keyed;
 *   an inherit mode, an attachment by the name it resolves to under the view
 *   (`shownAttachment`), a draw order (`drawOrderAt`) against the setup order
 *   or the order turned by one; a sequence writes its frame wherever its
 *   record is shown (the setup pose holds no frame index).
 * - `writes nothing`: an event timeline (a slider fires none) and a physics
 *   `reset` (no time passes between the two applications).
 *
 * A physics timeline naming no constraint (`*`) writes every active record
 * whose `…Global` flag for its value is on (`unnamedPhysicsTargets`).
 *
 * ## Held
 *
 * The core suite's `CO27` poses the runtime's probe over the seeded
 * population and holds every cell's letter, and every added field's three
 * values at tolerance 0, to this module's; one row of the table flipped per
 * class turns exactly the timelines using it red.
 *
 * ## Purity
 *
 * As the rest of the core: nothing from the Spine runtime package, nothing
 * from `src/transform.ts`, no clock, no randomness, no I/O.
 */

import { drawOrderAt } from '../draw_order.ts';
import { activeBonesOf } from '../index/view-cache.ts';
import { appliedSkins } from '../skins.ts';
import { probeAttachment } from './attachments.ts';
import {
  ADDITIVE_DISPLACEMENT, ADDITIVE_MODE, additiveSpelling, additiveTimes,
  type AdditiveCell, type AdditiveMode, type AdditivePlant, type AdditiveTimeline, type AdditiveView,
} from './catalogue.ts';
import { probeConstraint } from './constraints.ts';
import { probeBone, probeSlot } from './local-pose.ts';
import type { CellProbe } from './samples.ts';

function probeDrawOrder(probe: CellProbe, t: Extract<AdditiveTimeline, { group: 'drawOrder' }>): void {
  const count = probe.doc.slots.length;
  const setup = Array.from({ length: count }, (_v, i) => i);
  const current = probe.state === 'setup' ? setup : [...setup.slice(1), ...setup.slice(0, 1)];
  for (const time of probe.times) {
    const order = drawOrderAt(count, t.keys, time);
    if (order !== null && order.join(',') !== current.join(',')) probe.wrote = true;
  }
}

/** One view, one start state: the letter and the values (the header's cells). */
function cellOf(view: AdditiveView, state: AdditiveCell['state'], t: AdditiveTimeline, mode: AdditiveMode): AdditiveCell {
  // A keyless timeline has no fields to sample at the probe's synthetic tail time.
  if (mode === 'writes nothing' || (t.group !== 'events' && t.keys.length === 0)) {
    return { view: view.name, state, letter: '-', values: [] };
  }
  const probe: CellProbe = {
    doc: view.doc,
    active: activeBonesOf(view.doc, appliedSkins),
    state, mode,
    shift: state === 'setup' ? 0 : ADDITIVE_DISPLACEMENT,
    times: additiveTimes(t.group === 'events' ? t.times : t.keys.map((k) => k.time)),
    values: [],
    wrote: false,
    again: false,
  };
  switch (t.group) {
    case 'bone': probeBone(probe, t); break;
    case 'slot': probeSlot(probe, t); break;
    case 'attachment': probeAttachment(probe, t); break;
    case 'drawOrder': probeDrawOrder(probe, t); break;
    // Only a plant makes an event timeline write when applied by a slider.
    case 'events': probe.wrote = mode === 'writes'; break;
    default: probeConstraint(probe, t);
  }
  return { view: view.name, state, letter: probe.again ? 'A' : probe.wrote ? 'W' : '-', values: probe.values };
}

/** Every cell of the probe over `views` — each view under the setup state, then the displaced one. */
export function additiveCells(views: readonly AdditiveView[], t: AdditiveTimeline, plant: AdditivePlant = {}): AdditiveCell[] {
  const modes = plant.modes ?? ADDITIVE_MODE;
  const spelled = additiveSpelling(t);
  const mode = Object.hasOwn(modes, spelled) ? modes[spelled] : undefined;
  if (mode === undefined) throw new Error(`internal: "${spelled}" is no row of the additive table`);
  return views.flatMap((view) => [cellOf(view, 'setup', t, mode), cellOf(view, 'displaced', t, mode)]);
}
