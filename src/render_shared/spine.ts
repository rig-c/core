import { spinePosingFor } from '../spine_side.ts';
import type { SkeletonFacts } from './candidate-facts.ts';
import type { Poser, PoseSource, SkeletonData, SkinRoster } from './poser.ts';

// ---------------------------------------------------------------------------
// the Spine side, through the seam (issue #1052)
// ---------------------------------------------------------------------------
//
// ⭐ The names `./render.ts` gives these, so the bodies below call what they
// always called; each asks the seam for the side `./render.ts` registered and
// is refused by name (`SpineRuntimeError`) where nothing did. The first call
// on every path that reaches the runtime is `requireSpineRuntime`, so the
// refusal names the input and why it needed the runtime, as #1014 says it.

/** What the seam's refusals name a parsed skeleton handed straight to a sampler as. */
const PARSED_SKELETON = 'a skeleton spine-core parsed';
const PARSED_WHY = 'handed over already parsed';

/** Touch the runtime once, before anything is parsed through it, and refuse by name when it cannot be used. */
export function requireSpineRuntime(label: string, why: string): void {
  spinePosingFor(label, why).requireRuntime(label, why);
}

/** The skeleton parsed against its atlas through the runtime, a pair it cannot load being `refuse`'s refusal. */
export function spineSkeletonData(skeletonText: string, atlasText: string, refuse: (runtime: string) => Error): SkeletonData {
  return spinePosingFor(PARSED_SKELETON, 'loaded through its atlas').skeletonData(skeletonText, atlasText, refuse);
}

/** The facts as spine-core loaded them. */
export function spineFacts(data: SkeletonData, atlasText: string | null): SkeletonFacts {
  return spinePosingFor(PARSED_SKELETON, PARSED_WHY).facts(data, atlasText);
}

/** spine-core's poser over a parsed skeleton. */
export function spinePoser(data: SkeletonData): Poser {
  return spinePosingFor(PARSED_SKELETON, PARSED_WHY).poser(data);
}

/** The skin roster of a parsed skeleton, as the runtime flags it. */
export function skinRosterOf(data: SkeletonData): SkinRoster {
  return spinePosingFor(PARSED_SKELETON, PARSED_WHY).skinRoster(data);
}

/** The page names an atlas declares, as the runtime's atlas reader reads them. */
export function atlasPageNames(atlasText: string): string[] {
  return spinePosingFor('an atlas', "read through spine-core's atlas reader").atlasPageNames(atlasText);
}

/**
 * Whether a pose source is a `Poser` — told by the seam's own entries rather
 * than by `instanceof SkeletonData`, which reads the runtime's class and so
 * reached spine-core on every sample a rigc build took through the core
 * (issue #1014). A parsed skeleton carries none of the three.
 */
export function isPoser(source: PoseSource): source is Poser {
  const seam = source as Partial<Poser>;
  return typeof seam.setup === 'function' && typeof seam.animation === 'function' && typeof seam.rest === 'function';
}

export function poserOf(source: PoseSource): Poser {
  return isPoser(source) ? source : spinePoser(source);
}
