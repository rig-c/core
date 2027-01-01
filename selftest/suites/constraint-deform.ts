import { writeProbeRig } from '../support/probe-rig.ts';
import { TIMELINE_RIG } from '../support/timeline-pose-probes.ts';
import { reportCase } from '../support/report.ts';
import { runTimelines } from './constraint-deform/timelines.ts';
import { runPhysicsKeys } from './constraint-deform/physics-keys.ts';
import { runStrength } from './constraint-deform/strength.ts';
import { runPhysicsMix } from './constraint-deform/physics-mix.ts';
import { runPathMix } from './constraint-deform/path-mix.ts';
import { runSetupBounds } from './constraint-deform/setup-bounds.ts';
import { runMutedConstraints } from './constraint-deform/muted-constraints.ts';
import { runDamping } from './constraint-deform/damping.ts';
import { runPhysicsBasis } from './constraint-deform/physics-basis.ts';
import { runA23Boundary } from './constraint-deform/a23-boundary.ts';

// ---------------------------------------------------------------------------
// constraint timelines (ik, transform) and deform timelines
// ---------------------------------------------------------------------------
//
// ⭐ The three timeline families a first-time author reaches for the moment an
// idle works: a walk needs IK, an aim rig needs a transform constraint mixed in
// by the animation that wants it, and squash-and-stretch needs a deform. rigc
// could emit all three CONSTRAINTS since rung 6 and could not key any of them
// (issues #87, #88, #89).
//
// 🚨 Every case below that matters loads the emitted skeleton through spine-core
// and reads a NUMBER back off the posed skeleton, because the failure mode this
// suite is designed against is the one a parse-only test cannot see: a timeline
// written under a field name the parser does not read loads perfectly and does
// nothing. `mixRotation` instead of `mixRotate`, `bendDirection` instead of
// `bendPositive`, `vertices` at an offset one pair past the end of a
// `Float32Array` — all three produce a green parse and a dead animation. So the
// controls assert the mix the runtime applied, the rotation the constrained bone
// actually took, and the world position the deformed vertex actually moved to.

export function runConstraintAndDeformSuite(): number {
  const dirs = writeProbeRig(TIMELINE_RIG);
  let bad = 0;
  console.log('\n── constraint and deform timelines (self-contained: an IK chain, an aim rig and two meshes) ──');
  const say = (name: string, ok: boolean, detail: string, why: string): void => {
    bad += reportCase(name, ok, detail, why);
  };

  runTimelines(say, dirs);
  const keys = runPhysicsKeys(say);
  const span = runStrength(say, keys);
  const mix = runPhysicsMix(say, keys);
  const path = runPathMix(say, mix);
  const bounds = runSetupBounds(say, keys, span, mix);
  runMutedConstraints(say, path);
  runDamping(say, span, bounds);
  runPhysicsBasis(say, mix, bounds);
  runA23Boundary(say);
  return bad;
}
