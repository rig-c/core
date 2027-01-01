/**
 * Construct 5 of the core, third cut (issue #938, step 2e-iii of issue
 * #380): the slider constraint at the setup pose and at a sample time, with
 * its timelines. A slider applies an animation — the one constraint kind
 * that writes bones' LOCAL values and slots rather than a world transform.
 *
 * Every rule below was measured by posing hand-written skeletons through
 * `tools/pose_oracle.ts dump` (spine-core 4.3.13, `--skin all`,
 * `--physics none`) and reading the rows back — a bone's local values through
 * `localSource` transform constraints written onto spare bones, a slot's row
 * as the dump prints it — then held at tolerance 0 by the core suite's `CQ`
 * controls. Nothing here was written from the runtime's source.
 *
 * ## Where it stands: the update order
 *
 * A slider is one more constraint in the document's order (`./constraints.ts`,
 * *The update order*): it reads its dial bone as the constraints before it
 * left it, writes the local values of the bones its animation keys, and those
 * bones and everything below them are posed again before the next
 * constraint. **Every bone its animation keys is posed again, whether or not
 * a timeline wrote it** (issue #989): a slider before a timeline's first key
 * writes nothing (below), and the bone is still posed again from its local
 * values — which is observable only on a bone an earlier constraint moved in
 * world space, whose world transform the runtime then rebuilds from the
 * local values read back from it (`localFromWorld` in `./constraints.ts`,
 * last-bit lossy against the world it came from). Measured on the three rigs
 * of `CQ06`'s population the lcg never drew (each a world-space transform on
 * `b2`, then a slider before its first key keying `b2` or its parent): `b2`'s
 * y column read 1e-7 relative off with the world kept, exact with it posed
 * again; so did every bone below. A slider at `mix` 0 poses nothing again
 * (the same three at mix 0 read exact only without it), nor does a bone
 * the animation names with no timeline (a `"b2": {}` entry). `CZ01` holds
 * the three, and plants the reading before.
 *
 * The runtime's setup pose and every sample apply it: at setup
 * the sliders compose on the setup pose; at a sample on the pose the sample's
 * own animation left (applied at alpha 1 from the setup pose, construct 4),
 * so **the sample's animation first, then each slider in constraint order**.
 *
 * ## The time it applies its animation at
 *
 * - **Bone-less**: the slider's `time` (a `slider` timeline's `time` key at a
 *   sample), as it is: a negative time is a time before the animation's keys.
 * - **With a `bone`**: `to + (value − from) · scale`, `value` the dial's
 *   `property` read exactly as a transform constraint reads its source with
 *   no offset (`sourceValue` in `./constraints.ts`): `local` the local field
 *   as earlier constraints left it, unwrapped; world `rotate` the x column's
 *   angle brought into [0, 360); world `x`, `y` the origin; world `scaleX`,
 *   `scaleY` the column lengths; world `shearY` the angle between the columns
 *   less 90. Measured on a dial under a parent turned 30° and scaled 2 in x:
 *   a local 10° at `scale` 0.01 read time 0.1, a world 10° read 0.350384 (the
 *   x column at 35.0384°), a world −50° read 359.21° (0.35921 at 0.001).
 *   Then `max(0, time)` — a dial at −50° applied the first frame — or, with
 *   `loop`, `duration + (time mod duration)`: 3 over a 2 s animation read 1,
 *   −0.5 read 1.5. A stated `time` beside a `bone` is not read (the bone won).
 * - The animation is then applied at that time, wrapped `time mod duration`
 *   when `loop` (a bone-less 3.25 over 1 s read 0.25, which is before the
 *   first key at 0.5 and so applied nothing), `duration` being the runtime's
 *   (`./animation.ts`, the last key time as float32). ⚠️ A dial looping over
 *   an animation of duration 0 computes `0 + (time mod 0)`, NaN — and the
 *   runtime still applied the animation's one key (a rotate keyed 45 on a
 *   bone at 20 read 65, as the same slider without `loop` and the bone-less
 *   form looping at 0 and at 0.5 did): every key of such an animation sits
 *   at 0, so the core applies it at 0. The compiler refuses the shape (A37);
 *   a foreign file can still carry it.
 *
 * ## How it composes: the current pose, the mix, `additive`
 *
 * Each timeline of the slider's animation, in the animation's order, blends
 * from the CURRENT pose — whatever the setup, the sample's animation and the
 * constraints before it left — with `alpha` the slider's `mix`:
 *
 * - **Before the timeline's first key it writes nothing** (the current pose
 *   stands: a slider at 0.2 over a rotate keyed from 0.5 left 20° at setup
 *   and the sample's 50° alike). Not the setup value, as a sample's own
 *   animation writes (construct 4).
 * - **`mix` 0 applies nothing at all** — not even an attachment key.
 * - `rotate`, `translate`/`x`/`y`, `shear`/`x`/`y`: `current + (setup + v −
 *   current) · mix`; **`additive`**: `current + v · mix`. Measured on setup
 *   rotation 20 and a sample at 50, the slider's value 150: 170 at mix 1,
 *   110 at 0.5, −10 at −0.5 (no clamp); additive 200 and 125. No wrap to the
 *   short way round: 50 toward 290 at 0.3 read 122.
 * - `scale`/`x`/`y`: the target is `setup · v`; `current' + (target −
 *   current') · mix` where `current'` is |current| with the TARGET's sign — a
 *   setup `scaleY` 0.5 toward −0.5 at mix 0.5 read −0.5, not 0 — and ⚠️ at
 *   mix exactly 1 the target itself (issue #989: `current' + (target −
 *   current')·1` reads 11 of `CZ02`'s 50 absolute bones at mix 1 last-bit
 *   off under `--raw`, the target none); **additive**: `current + (v · setup
 *   − setup) · mix` (a current 6 on setup 2, v 3 read 10; issue #989:
 *   `(v − 1) · setup · mix`, the reading before, reads 65 of `CZ02`'s 250
 *   additive bones last-bit off, this none). The other kinds read 1,122 of
 *   1,122 probes of issue #989's scratch population bit-exact at every mix,
 *   over the setup and over a current an earlier slider moved, and were left
 *   as they are.
 * - `inherit`: the key's mode, from its first key on (`CQ06` holds it).
 * - Slot colours (`rgba`, `rgb`, `alpha`, `rgba2`, `rgb2`): each channel the
 *   timeline names moves from the current value toward the key's by the mix
 *   and is then clamped to [0, 1] — ⚠️ at mix exactly 1 it IS the key's value:
 *   `current + (v − current)·1` read 1 ulp off spine-core on 30 of 13,950
 *   slot readings of issue #969's hand-written population (`DM01`), the key's
 *   value on none (a mix of −1 read alpha 0, of 2 read
 *   0.87451 from 0.12549 toward 0.5); `additive` changes nothing for them.
 * - `attachment`: the key's placeholder from its first key on, whatever the
 *   mix above 0 (0.01 switched it); `null` shows nothing.
 *
 * ## Its timelines
 *
 * A sample's animation may key a slider's `time` and `mix` (one channel
 * each, construct 4's key search and curves, float32 key values). Before the
 * first key the slider's own value; a key omitting `value` reads 1 (the
 * compiler's note on the parser, measured again by `CQ07`). A bone-driven
 * slider ignores a `time` key: its time is its dial's.
 *
 * The keyed value reaches the slider through the setup blend at alpha 1,
 * `own + (value − own)·1` with `own` the slider's own `time` or `mix` —
 * the rule the ik, transform and path timelines follow (`./constraints.ts`,
 * *The timelines*). The two agree on the grid and part in the last bit: a
 * mix keyed linearly from 0.462 to 0.152 read 0.3521456338160804 as keyed
 * and 0.35214563381608044 through the blend at one sample, and the
 * partial-mix blend of a shear key then carried that ulp into the pose (issue
 * #991, which found it on a looped dial; the loop, the dial and the
 * translate key it was reduced with each turned out incidental — the same
 * rig without them misses on 44 to 71 of 200 draws of its two mix values as
 * keyed and on none through the blend). Measured on the issue's scratch
 * population — 500 rigs of one or two sliders, looped and unlooped dials and
 * bone-less ones, over own mixes in [−1, 2], mix keys and time keys in
 * linear, stepped and Bézier segments, under `--raw` at tolerance 0 — the
 * value as keyed read 351 of 500 exact, the blend on `mix` alone 465, on
 * `time` alone 375, on both 500. `CZ03` holds a reduced rig and plants the
 * value as keyed.
 *
 * ## What is left out, by name
 *
 * A slider whose animation keys a constraint timeline (ik, transform, path,
 * slider — writing a later constraint's pose, issue #665's case) is not
 * posed: the document's bones are absent, naming it; so is one whose
 * animation deforms a curve a path constraint walks (unmeasured). A slider's
 * deform, sequence and draw-order keys are posed since issue #955, after the
 * sample's own (`./deform.ts`, `./draw_order.ts`; they were `sliderAttachmentsWhy`'s
 * absence before). Its physics timelines are posed since issue #1049 (below),
 * and events a slider does not fire, so neither leaves anything out.
 *
 * ## Its physics timelines (issue #1049)
 *
 * Under `Physics.none` a physics constraint applies nothing
 * (`./constraints_physics.ts`), so neither do a slider's physics keys. Under
 * the step they do, and until issue #1049 the core applied none of them: on
 * the selftest's own builds where a dial's animation keys `wind` or
 * `gravity` of a constraint declared after it, every bone the constraint
 * drives left spine-core from the third step (`tip` worldX
 * 14.87037037037037 against 12.092592592592593 at 0.025 s), and with a slot
 * on that bone `render` drew wrong frames with no refusal. Measured against
 * spine-core 4.3.13's output only — A10's looping walk, `render`'s recipe at
 * 60 and 12 fps and the oracle's stepped grid under `--raw`, on 400 compiled
 * rigs of one or two sliders and one or two physics constraints in random
 * order, every kind keyed, at tolerance 0 — the rule is:
 *
 * - **A slider writes its physics keys into the pass's physics records, at
 *   its place in the update order**, at the time it applies its animation at
 *   (`at`), after the step's own animation posed them; a physics constraint
 *   after it steps with what it wrote, one before it has already stepped.
 *   Applying the writes to every constraint of the pass whatever its place
 *   read 239 of the 400 rigs off; not applying them, 205.
 * - **A write lasts one pass.** The next step's records start again from the
 *   step's own animation: a write that stood where the step's animation does
 *   not key read 323 of 400 off.
 * - **Before the timeline's first key it writes nothing**, as for bones.
 * - **`wind`, `gravity` under `additive`: `current + v·mix`.** Every other
 *   value (`inertia`, `strength`, `damping`, `mass`, `mix`), and every value
 *   of a slider that is not additive: `current + (v − current)·mix`, with
 *   `current` the value as the pass holds it (the step's own animation and
 *   any slider before). Adding every kind read 104 of 400 off; blending from
 *   the setup value (before the step's own animation), 80; writing the key
 *   itself at mix exactly 1, 20 — in the last bit.
 * - **A `mass` key blends the mass**, `1 / (m + (v − m)·mix)` with `m =
 *   1 / massInverse`; blending the inverse read 28 of 400 off.
 * - **A `reset` key fires nothing** — the slider applies its animation at one
 *   time, from that time, so no key is crossed (the path-slider suite's
 *   `PS159` measured the same on the pose); firing a key at or before `at` on
 *   every pass read 112 of 400 off.
 * - The timeline naming no constraint (`*`) writes every active constraint
 *   whose `…Global` flag for that value is on, as a step's own does.
 *
 * `CO31` holds the rule on the `core_gate` probe rows and a seeded population
 * on all three entries; `CO32` plants each rejected reading (`SolverRules`).
 *
 * ## Purity
 *
 * As the rest of the core: nothing from the Spine runtime package, nothing
 * from `src/transform.ts`, no clock, no randomness, no I/O.
 */
export { SLIDER_FIELDS, readSliderRecord, readSliderTimelines } from './constraints_slider/read.ts';
export type { CoreSliderRecord, CoreSliderTimeline, SliderApplication } from './constraints_slider/types.ts';
export { type SliderTimelinePlant, posedSlider } from './constraints_slider/timelines.ts';
export { applySlider, sliderBonesWhy } from './constraints_slider/bones.ts';
export { type SliderPhysicsTarget, sliderPhysicsTarget } from './constraints_slider/physics.ts';
export { type SlotPoseState, applySliderSlots } from './constraints_slider/slots.ts';
