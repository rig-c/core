/**
 * `stops` — a swinging chain held off a leg (issue #1413).
 *
 * Spine has no collider and no angle limit — a physics constraint's `limit` is
 * a velocity cap — so a skirt chain driven by physics swings its hem straight
 * through the thigh it hangs in front of. The working stand-in, tuned by hand on
 * a dancer's pleated skirt, is a small network per chain: a point on the leg, a
 * frame that aims at it from the chain's root, the swinging link's rotation
 * copied onto that frame, and the DRAWN link — the one the mesh is weighted to —
 * held by a transform clamp, so it may swing away from the leg and not past its
 * rest angle toward it. One declaration here expands to exactly that network,
 * and to nothing else: what it writes is what an author would write by hand,
 * bone for bone and constraint for constraint, which `LG01` holds byte for byte.
 *
 * ⭐ **The expansion happens before anything else reads the rig.** `parseRigSpec`
 * calls `expandStops` ahead of its own name resolution, so every reader after it
 * — the parse's own checks, `compile`, the gate — sees ordinary bones and
 * constraints and nothing that knows a stop was there. A stop therefore cannot
 * buy an exemption, a default or a code path of its own: it is spelling.
 *
 * Every position and angle is the declaration's, or derived from it and the
 * setup pose the rig spec states — no value is measured off the art and none is
 * defaulted. What is derived, and from what:
 *
 *   - the point bone's `x`/`y` are `at`, in `against`'s local space, as written;
 *   - the frame hangs where the first link hangs — its parent, `x`, `y` and
 *     `length` are the link's — and its `rotation` points it at the point;
 *   - the drawn link's rest rotation in the frame is the angle from the aim line
 *     to the link, so at rest the drawn link lies on the link;
 *   - which way is **inward** is the way from the link toward the aim line: the
 *     point is on the leg, so turning toward it is turning into the leg;
 *   - the clamp's two bounds are that rest angle moved by `inward` and `outward`.
 *
 * The angles are read in the exact frame (`computeExactFrameTransforms`): they
 * are statements about the rig as authored, the rule `src/transform.ts` states
 * for what is measured rather than bound.
 */

export { expandStops } from './stop/expansion.ts';
export { stopNames, type StopNames, type StopPlant } from './stop/types.ts';
