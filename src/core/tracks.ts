/**
 * The core's live tracks (issue #1336, piece (a)): several animations over
 * one document, each on a track of its own, queued, replaced and mixed out the
 * way spine-core 4.3.13's `AnimationState` does it, stepped one `dt` at a
 * time — a player composing a character in real time: a looping base on
 * track 0, a pose held at its end on track 1 and replaced over a mix, a
 * one-shot on track 2 played once and mixed back out, and the player's own
 * bone-local adjustment (`LocalAdjust`, issue #1336's piece (b)) after every
 * track. Every pose is the raw entry's (`RawPose` in `./raw.ts`).
 *
 * It sits beside `openTrack` (`./track.ts`) rather than inside it because it
 * is a different object: one track holds one animation and its walk, and the
 * mixing below is a second state machine as long as that module's whole body.
 * What the two share is the pose path past the timelines — the adjustment,
 * the world, every constraint and the physics step (`steppedLocalsWorld` in
 * `./animation.ts`), the slot rows and the sliders (`slotRowsFrom`), the draw
 * order, the attachments and the pose's assembly (`openRawTracksPath` in
 * `./raw.ts`) — one body that the single track reaches with the locals one
 * animation posed and this state with the locals its mixed entries posed.
 *
 * ## What a step is
 *
 * `step(dt)` is a player's frame on spine-core: `AnimationState.update(dt)`,
 * `apply`, `Skeleton.update(dt)`, `updateWorldTransform(Physics.update)`. The
 * update moves every entry's track time, starts a queued entry whose delay
 * has passed, moves every mix and ends the entries a finished mix leaves; the
 * apply poses every track in order 0..N over the setup pose — every pose is
 * posed from the setup pose, as the single track's is, so nothing but the
 * entries' state survives a step — and then the adjustment, the constraints
 * and the physics. `start()` is pose 0, the reset, where `reset` says
 * (`RawReset`): at the setup pose with nothing applied, or with the tracks set
 * so far applied at 0 (an `apply` with no `update`) and reset there.
 *
 * ## The mixing — spine-core's, ported and measured
 *
 * The state below is `AnimationState`'s, field for field and in its order of
 * operations, over the core's own timelines — so that every number is the one
 * the runtime computes, which is the only thing a control at tolerance 0 can
 * hold. In brief:
 *
 * - **Track 0 at full weight poses from the setup pose** (`MixFrom.setup`,
 *   alpha 1): exactly the single track's pose. `CO51`'s positive control holds
 *   a state with only track 0 set to `openTrack` on the same animation, every
 *   field, bit for bit.
 * - **Every other application reads its `timelineMode`**: a property no
 *   earlier entry of the same track and no lower track keys mixes from the
 *   setup pose (`SETUP`); one a lower track keys mixes from the value it left
 *   (`CURRENT`: a bone channel `current + (value + setup − current)·alpha`,
 *   and nothing at all before the timeline's first key); one an older entry of
 *   the same track keys mixes from the current value, and before its first key
 *   towards the setup value (`FIRST`). A property the entry mixing in keys too
 *   is HELD on the entry mixing out — applied at the hold alpha
 *   `alphaMix / (1 − mix)` rather than faded, so the two do not dip through
 *   the setup pose — and a hold whose next entry stops keying it fades by that
 *   entry's own mix (`timelineHoldMix`).
 * - **The mix**: `mixTime / mixDuration` clamped to 1 (a mix of 0 is 1), the
 *   mixing-out entry applied at `alphaMix = a·(1 − mix)`; the entry mixing in
 *   at the mix. A rotation mixed at an alpha below 1 turns the way it first
 *   turned (`applyRotateTimeline`'s remembered direction); a scale mixed out
 *   keeps the sign of the value it mixes from.
 * - **Attachments**: an entry mixing out never keeps an attachment it keys —
 *   it shows it for its own deform timelines and the slot goes back to its
 *   setup attachment at the end of the apply unless an entry applied at full
 *   strength keyed it (`ATTACH_SETUP` / `ATTACH_RETAIN`).
 * - **The queue**: `addAnimation` with a delay at or below 0 starts the entry
 *   when the entry before it completes less its mix — at its duration, or for
 *   a looping one at the end of its current cycle (`getTrackComplete`) — plus
 *   the delay; `addEmptyAnimation(track, mix, 0)` after a one-shot so mixes it
 *   out over its last `mix` seconds. A `delay` above 0 is that many seconds
 *   after the entry before starts.
 * - **Events** fire from each track's current entry as the single live track
 *   fires them (`CO47`'s rule, across the wrap included). ⚠️ **An entry mixing
 *   out fires none** — not "until the mix passes half way": `eventThreshold`
 *   defaults to 0 and an entry's events are applied only while `mix <
 *   eventThreshold`, which no mix is. `complete` is not carried (issue #1276).
 * - **Physics** steps on top of the mixed locals, as on one track — and on
 *   the same clock: `TracksOptions.clock`, what each step moves the physics
 *   clock by, has the single track's meaning (`./track.ts`, *The physics
 *   clock*, issue #1396). The entries' track times, the mixes, the queue and
 *   the events stay on the steps; `start()` under `reset: 'animation'` moves
 *   the clock by `clock(0)`.
 *
 * `CO51` holds all of it to spine-core 4.3.13 at tolerance 0 — every bone's
 * world transform, every drawn attachment's world vertices, every slot's
 * colour and attachment, the draw order and the events — over scripted calls
 * and seeded steps on the tree's rows, and reads each rejected reading red
 * (`TracksPlant`). The oracle's bones are brought back to the setup pose
 * (`Skeleton.setupPoseBones`) before every `apply`, as `CO50`'s are, and
 * measured that reset is needed for one thing only: with no adjustment,
 * spine-core with no reset at all agrees on every walk — `AnimationState`
 * writes back every property it keyed, through mixes, holds, empties and the
 * queue — while the player's write on a channel no entry keys carries and
 * compounds without it. The state carries nothing from one step to the next
 * but its entries, so a write lasts one pose, as on the single track.
 *
 * ## Alpha and additive entries (issue #1344)
 *
 * An entry carries spine-core's `TrackEntry.alpha` (`MixOptions.alpha`, 1 when
 * absent, changed while it plays by `setAlpha`) and `TrackEntry.additive`
 * (`MixOptions.additive`). 4.3.13 has no `MixBlend` on an entry — `additive` is
 * a boolean fixed before the next apply — so the option carries that name and
 * that type. What the runtime does with them, ported and measured (`CO52`):
 *
 * - **Alpha is a weight, multiplied in**: the current entry applies at
 *   `alpha · mix`; one mixing out at `from.alpha · fromMix · (1 − mix)`, its
 *   held timelines at that over `1 − mix · to.alpha`. Track 0 below alpha 1
 *   leaves the setup-pose shortcut and mixes as a higher track does.
 * - **Events ignore alpha**: the current entry fires its events at any alpha,
 *   0 included; an entry mixing out fires none (`eventThreshold` 0, above).
 * - **Attachments ignore alpha**: `alphaAttachmentThreshold` is 0, so the
 *   current entry keeps its attachments at any alpha, 0 included;
 *   `mixAttachmentThreshold` is 0, so an entry mixing out keeps none. The draw
 *   order stays refused, so `mixDrawOrderThreshold` has nothing to act on.
 * - **Additive adds what the runtime marks additive** (`Timeline.additive`):
 *   every bone timeline keying numbers and the deform. On a property a lower
 *   track or an older entry keyed, the keyed value (a rotation's, a
 *   translation's, a shear's) is added times alpha — `current + value · alpha`
 *   — a scale's offset from the setup scale is added, and a deform's offset
 *   from the setup vertices (weighted: the offsets themselves). From the setup
 *   pose it is the same as replacing. A rotation is added as it stands, with
 *   no shortest-angle wrap and no remembered direction (`shortestRotation` is
 *   `additive || …`). Colour, attachment, inherit and event timelines do not
 *   read `add`: under an additive entry they apply as under a replacing one.
 *   Track 0 at alpha 1 with no mix adds nothing — the runtime passes `add`
 *   false on that shortcut.
 * - **An additive entry is never held**, and does not hold what it mixes in
 *   over: its additive timelines take their mode with no `HOLD` bit, and a
 *   timeline of an entry it replaces is not held for it. Mixing out, an
 *   additive entry adds at its faded alpha, so its offset fades to nothing.
 *
 * `CO52`'s oracle resets bones and slots (`setupPose()`) before every apply,
 * not the bones alone as `CO51`'s does: on its blend probe a two-colour key at
 * a partial alpha over track 0's `rgba` mixes the dark colour from what the
 * previous frame left, which carries in a runtime whose slots are not reset —
 * measured off with the bones-only reset, equal with the full one. The state
 * poses every frame from the setup pose, slots included, as it always has.
 *
 * Each rejected reading is planted (`TracksPlant`) and read red by `CO52`:
 * alpha inverted, alpha ignored, additive as replace, an additive rotation
 * through the remembered direction, an additive entry's attachments as a
 * plain timeline, the hold blind to the entry mixing in, the holds as if no
 * entry were additive, and an alpha threshold of one half on attachments.
 *
 * ## What is left out, by name
 *
 * An animation is refused when it is set or queued if it keys what the state
 * does not mix: a constraint timeline (ik, transform, path, physics, slider),
 * a sequence timeline, the draw order, or a deform of a path attachment (a
 * path's deformed curve reaches the constraints, which this state poses from
 * their records as they stand). `timeScale`, `holdPrevious`, `reverse`,
 * `shortestRotation` on a replacing entry, the thresholds as options, per-pair
 * mix tables and the listeners are not offered. An additive entry is refused
 * nothing more: every timeline the state accepts is defined under it (*Alpha
 * and additive entries* below).
 *
 * ⛔ **A state refused part-way stays refused**, as a live track does: a step
 * is checked before anything moves, and a refusal past that — a construct the
 * core leaves out, a non-finite vertex or write, an error the caller's own
 * `adjust` throws — comes after the entries and the physics have moved, so
 * every later call refuses naming the call it was refused at.
 */
export type { LiveTracks, MixOptions, QueueOptions, TrackEntryView, TracksOptions, TracksPlant } from './tracks/contract.ts';
export { mixPropertyOrder } from './tracks/timelines.ts';
export { openTracks } from './tracks/live.ts';
