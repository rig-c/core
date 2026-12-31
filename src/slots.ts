/**
 * Slot tracking — which part landed where, and when that cannot be said.
 *
 * ## Two matchers, in order, and a cap on both
 *
 * The cheap matcher labels the reference frame's connected components and asks
 * which one each of the candidate's slots landed on. It is right whenever the
 * parts of a shot are separate blobs, and it has three failure modes that honest
 * ladder runs hit head-on (issues #34 and #37) — all three the same mistake, which
 * is treating a blob as a part:
 *
 * - **Parts that touch label as one component.** Rung 4 is a disc with five chain
 *   links hanging off it; they touch in every frame of every animation, so every
 *   slot came back "ambiguous" and the run produced **no drift table at all**.
 * - **Nearest-centroid has no notion of "too far to be the same thing".** Rung 5's
 *   4 px ball, on the frames where it rests against the course and has no component
 *   of its own, matched the floating girder 47 px away — and the summary line
 *   reported **48.3 px of drift for a 4 px ball**, unflagged.
 * - **A blob one part dominates passes for that part.** Rung 2's reference merges
 *   the course, the water, the panel and both rings into one component in which the
 *   course is 81 % of the ink, so it is 1.24x the course's own and no wider than its
 *   box — both merge tests see nothing, and the run reported *"course drift
 *   11.2 px"*, the distance to a five-part centroid (issue #37). `occupantsOf`
 *   answers that one with the label map: anything else the candidate drew inside the
 *   blob makes the blob's centroid nobody's position.
 *
 * So: components first, and when a component cannot be attributed to one slot, the
 * slot's own rendered quad is **template-matched** against the reference in a
 * window around where the candidate drew it. Touching parts stop being fatal —
 * a link that overlaps its neighbour still correlates against its own pixels.
 *
 * ⛔ **Its own pixels means the ones you can see.** The template is the slot drawn
 * alone and the reference is a composite, so a template pixel the candidate itself
 * draws something over matches nothing at the true offset — and a residual that is
 * there at every offset is not evidence about position. Left in, it *moves the
 * answer*: issue #698 measured four of the seven shipped examples reporting
 * 0.8–2.2 px against frames rendered from themselves, and on every one the score
 * field's own whole-pixel minimum sat off the identity offset because the covered
 * samples' gradient outvoted a shallow basin. `visibleField` drops them, and the
 * minimum comes back to the origin on all seven.
 *
 * ⛔ And both matchers are capped by `searchRadius`: a part may be displaced by
 * about its own size and still be the same part in the picture, and past that the
 * honest report is **no match**. A number that is not a measurement of the slot it
 * is printed beside is worse than a blank, because it is actionable and wrong.
 */
export { componentField, componentsOf } from './slots/components.ts';
export { matchSlots } from './slots/match.ts';
export { driftBound, isAttributable, searchRadius, SUBPIXEL_CLAMP } from './slots/track.ts';
export type { Component, ComponentField, MatchMethod, SlotSource, SlotTrack } from './slots/types.ts';
