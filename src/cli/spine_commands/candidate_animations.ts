import { parseJsonNamed, UsageError } from '../shared.ts';

/** The animation names an emitted skeleton carries, in the order it lists them. */
export function skeletonAnimationNames(skeletonText: string, path: string): string[] {
  const parsed = parseJsonNamed(skeletonText, path);
  if (typeof parsed !== 'object' || parsed === null) throw new UsageError(`${path} is not a skeleton object`);
  const animations = (parsed as { animations?: unknown }).animations;
  if (animations === undefined) return [];
  if (typeof animations !== 'object' || animations === null || Array.isArray(animations)) {
    throw new UsageError(`${path} has an "animations" field that is not an object`);
  }
  return Object.keys(animations);
}
