import type { EnvironmentChange } from '../environment.ts';
import type { WorldTransform } from '../nonfinite.ts';
import { inactiveBoneSnapshot, unposedBones } from '../render_core.ts';
import type { BoneSnapshot } from '../render_shared.ts';

interface Named {
  data: { name: string };
}

interface BoneReading extends Named {
  parent: Named | null;
  active: boolean;
  appliedPose: Omit<WorldTransform, 'name'> & {
    getWorldRotationX(): number;
    getWorldRotationY(): number;
    getWorldScaleX(): number;
    getWorldScaleY(): number;
  };
}

interface EnvironmentTarget {
  windX: number;
  windY: number;
  gravityX: number;
  gravityY: number;
}

/**
 * Apply `render --environment`'s change for one frame (issue #1416), preserving
 * any half left out.
 */
export function applyEnvironment(target: EnvironmentTarget, change: EnvironmentChange | undefined): void {
  if (change?.wind !== undefined) [target.windX, target.windY] = change.wind;
  if (change?.gravity !== undefined) [target.gravityX, target.gravityY] = change.gravity;
}

export function unposedIn(bones: readonly BoneReading[]): Set<string> {
  return unposedBones(bones.map((bone) => ({
    name: bone.data.name, parent: bone.parent?.data.name ?? null, active: bone.active,
  })));
}

/** Snapshots zero inactive branches; the gate reads even the matrices the pose left behind. */
export function snapshotsOf(bones: readonly BoneReading[]): BoneSnapshot[] {
  const unposed = unposedIn(bones);
  return bones.map((bone) => {
    if (unposed.has(bone.data.name)) return inactiveBoneSnapshot(bone.data.name);
    const pose = bone.appliedPose;
    return {
      name: bone.data.name,
      worldX: pose.worldX,
      worldY: pose.worldY,
      a: pose.a,
      b: pose.b,
      c: pose.c,
      d: pose.d,
      rotationX: pose.getWorldRotationX(),
      rotationY: pose.getWorldRotationY(),
      scaleX: pose.getWorldScaleX(),
      scaleY: pose.getWorldScaleY(),
    };
  });
}

export function worldTransformsOf(bones: readonly BoneReading[]): WorldTransform[] {
  return bones.map((bone) => {
    const { a, b, c, d, worldX, worldY } = bone.appliedPose;
    return { name: bone.data.name, a, b, c, d, worldX, worldY };
  });
}

/** The clock that moved to this frame is the one the constraint recorded. */
export function steppedPhysicsOf(time: number, constraints: readonly (Named & { lastTime: number })[]): string[] {
  if (!(time > 0)) return [];
  return constraints
    .filter((constraint) => constraint.lastTime === time)
    .map((constraint) => constraint.data.name)
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}
