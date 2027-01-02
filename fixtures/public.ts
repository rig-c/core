/**
 * The selftest's own fixtures — synthetic, public, and written fresh every run.
 *
 * ⭐ Why this file exists. The suite in [`selftest.ts`](../selftest.ts) proves the
 * validator can go RED, and a break has to be aimed at something real to be a
 * break at all: a mutant names an attachment, a bone, an animation. For as long
 * as those names belonged to one private project's art, the gate this repository
 * ships was a gate a fresh clone could not run — the tool's central claim,
 * demonstrable only by the one person who already had the fixtures.
 *
 * So the fixtures are generated. Nine of them, and between them they carry every
 * structure the assertions have an opinion about:
 *
 *   - `overlay_probe`    — a base plate with alpha overlays pinned on top, one of
 *                          them a deformable ring mesh on a control bone, plus a
 *                          physics constraint and four animations. Region
 *                          attachments, attachment swaps, rgba fades, curves.
 *   - `articulated_probe` — a bone tree with an AXIS bone whose subtree travels
 *                          along it, a detached emitter, a ribbon mesh on a bone
 *                          chain, a second ring mesh, an occluder that must be
 *                          drawn after the part it hides, and a measured contact
 *                          ceiling.
 *   - `contained_probe`  — the SAME rig against a second manifest: no contact
 *                          ceiling, a containment ceiling instead, and a slot
 *                          whose manifest name differs from its rig name. It is a
 *                          separate fixture for the same reason its private
 *                          ancestor was: a ceiling that only one cut declares
 *                          makes its assertion vacuous on every other one, and a
 *                          break there would be caught by nothing.
 *   - `segments_probe`   — the one with NO manifest: a rig spec whose only mesh is
 *                          a `segments` generator over a plate of two islands,
 *                          under two bone chains, so the island join and the
 *                          distance weighting both run on every build of it.
 *   - `skirt_probe`      — also with no manifest: one plate under six chains of
 *                          five links, every link on a physics constraint, the
 *                          mesh weighted by an `influence` block (issue #1415),
 *                          and a hip sway for the physics to answer.
 *   - `pass_through_probe` — a skirt region swung through a leg region it is
 *                          drawn over, with a second copy of the leg drawn over
 *                          it, a draw-order key and a squashed hip — what
 *                          `render --pass-through` is held to (issue #1413).
 *   - `leg_stop_probe`   — a skirt chain swung into a leg three ways: held by a
 *                          `stops` declaration, held by the same network written
 *                          by hand, and not held (issue #1413).
 *   - `overlap_probe`    — an arm slid across a still body, once with a
 *                          draw-order key that puts it behind (issue #1480).
 *   - `preroll_probe`    — a four-link spring chain under loops whose durations,
 *                          as the posers read them, sit just short of and just
 *                          past a whole number of frames (issue #1687).
 *
 * 🚫 **None of this is art.** Every plate is a checkerboard with its own name
 * burned into it by `tools/plate.ts`, and no claim about seams, blending or style
 * can be made from any of them. They exist to be structurally real — a PNG with a
 * true size and a true alpha channel, in the place the manifest says it is — so
 * that the compiler measures something and the atlas points somewhere.
 *
 * The numbers are chosen, not measured, and two of them are load-bearing:
 * `contact_depth` and `cap_containment_ceiling` sit a known distance above the
 * deepest key their motion spec asks for, so that the mutants which drive past
 * them can state the SMALLEST whole-pixel edit that crosses the line. A fixture
 * that cleared its ceiling by a mile would let a mutant pass while proving
 * nothing about where the boundary is.
 */
export { type Fixture, type SpecOnlyFixture, writePlate, placeFixturesUnder } from './public/common.ts';
export { overlayFixture } from './public/overlay.ts';
export { articulatedFixture, containedFixture } from './public/articulated.ts';
export { SEGMENTS_PLATE, segmentsFixture } from './public/segments.ts';
export { SKIRT_PLATE, SKIRT_INFLUENCE, skirtFixture } from './public/skirt.ts';
export { PASS_PLATE, passThroughFixture, OVERLAP_PLATE, overlapFixture } from './public/pass-overlap.ts';
export { LEG_STOP_PLATE, type LegStopFixture, legStopHandNetwork, legStopFixture } from './public/leg-stop.ts';
export { PREROLL_PROBE, prerollFixture } from './public/preroll.ts';
