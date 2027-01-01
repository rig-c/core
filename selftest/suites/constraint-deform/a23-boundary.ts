import { a23PhysicsConstraintEffective } from '../../../src/assertions/bodies/a23.ts';
import type { ConstraintFacts } from '../../../src/assertions/facts/constraints.ts';
import type { MeshFacts } from '../../../src/assertions/facts/mesh_attachments.ts';
import { verdictHarness } from '../../../src/assertions/harness.ts';
import { ASSERTION_KIND } from '../../../src/assertions/kinds.ts';
import { modelConstraintFacts } from '../../../src/assertions/model/constraints.ts';
import { modelMeshFacts } from '../../../src/assertions/model/mesh_attachments.ts';
import { readModel } from '../../../src/core/index.ts';
import { runtimeRigFacts } from '../../../src/validate.ts';
import type { Say } from './probes.ts';

const A23 = 'A23_PHYSICS_CONSTRAINT_EFFECTIVE';
const ANIMATION = 'constructor';
const CONSTRAINT = '__proto__';
const CURVE_OVERSHOOTS = [
  ['mix', -1, 'must be >= 0'],
  ['mass', -1, 'must be > 0'],
  ['damping', 2, 'must be inside [0, 1)'],
  ['strength', -1, 'must be >= 0'],
] as const;

/** Read equivalent foreign files through the two suppliers used by the gates. */
function probe(word: (typeof CURVE_OVERSHOOTS)[number][0], mix: number, value: number, handle?: number) {
  const bones = [{ name: 'root' }];
  const physics = { name: CONSTRAINT, bone: bones[0].name, x: 1, mix };
  const curve = handle === undefined ? {} : { curve: [0.25, handle, 0.75, handle] };
  const keys = [{ time: 0, value, ...curve }, { time: 1, value }];
  const spine = {
    skeleton: {},
    bones,
    constraints: [{ type: 'physics', ...physics }],
    animations: { [ANIMATION]: { physics: { [CONSTRAINT]: { [word]: keys } } } },
  };
  const model = {
    spec: 'rigc-compiled/3', referenceScale: 100, stage: null,
    bones, slots: [], skins: [], constraints: [{ kind: 'physics', declaredIn: 'motion', ...physics }],
    events: [],
    animations: [{
      name: ANIMATION, duration: 1, bones: [], slots: [], attachments: [], drawOrder: [], events: [],
      constraints: { ik: [], transform: [], path: [], slider: [], physics: [{ name: CONSTRAINT, timelines: [{ name: word, keys }] }] },
    }],
    editorOrder: { skins: [], animations: [ANIMATION] },
    images: [], pageGrids: [], droppedStates: [], absentParts: [], meshBones: [], meshes: [],
    physics: [], deformTransforms: [], trackDerivations: [], rig: {}, pages: [],
    spine: { sha256: '0'.repeat(64) },
  };
  const runtime = runtimeRigFacts(JSON.stringify(spine), '');
  const read = { doc: readModel(JSON.stringify(model)), json: model };
  const judge = (constraints: ConstraintFacts, meshes: MeshFacts) => {
    const report = verdictHarness('spine', ASSERTION_KIND, 'A23 boundary probe');
    report.check(A23, () => a23PhysicsConstraintEffective(report.verdicts, constraints, meshes));
    return { passed: report.passed.includes(A23), failures: report.failures, stats: report.stats };
  };
  const reference = runtime === null ? null : judge(runtime.constraints, runtime.meshes);
  const own = judge(modelConstraintFacts(read), modelMeshFacts(read));
  return { agrees: JSON.stringify(reference) === JSON.stringify(own) && own.stats.physicsTimelineKeys === keys.length, ...own };
}

export function runA23Boundary(say: Say): void {
  const muted = probe('mix', 0, 0.5);
  const inverted = probe('mix', -0.5, 0.5);
  say(
    'T117_A23_A_POSITIVE_MIX_KEY_SWITCHES_ON_A_MUTED_SETUP_WITHOUT_RESCUING_AN_INVERTED_ONE',
    muted.agrees && muted.passed && muted.stats.physicsMutedUntilKeyed === 1 &&
      inverted.agrees && !inverted.passed && inverted.stats.physicsMutedUntilKeyed === undefined &&
      inverted.failures.length === 1 && inverted.failures[0].assertion === A23 &&
      inverted.failures[0].detail.startsWith(`physics "${CONSTRAINT}" has mix -0.5 at setup`) &&
      inverted.failures[0].detail.includes('the jiggle is applied inverted') &&
      inverted.failures[0].detail.includes('An animation can switch on a setup mix of 0'),
    `both suppliers agree on zero and negative setup mix: ${muted.agrees && inverted.agrees}; ${inverted.failures.map((f) => f.detail).join(' / ') || 'no refusal'}`,
    'a mix key activates a constraint resting at 0, where update returns early. A negative setup mix already applies inverted motion',
  );

  const curves = CURVE_OVERSHOOTS.map(([word, handle, bound]) => {
    const accepted = probe(word, 1, 0.5, 0.75);
    const overshoot = probe(word, 1, 0.5, handle);
    const found = overshoot.failures[0];
    const named = found?.assertion === A23 && found.detail.startsWith(`animation "${ANIMATION}" physics "${CONSTRAINT}" ${word} Bézier sample is `) &&
      found.detail.includes(bound);
    return {
      ok: accepted.agrees && accepted.passed && overshoot.agrees && !overshoot.passed && overshoot.failures.length === 1 && named,
      detail: found?.detail ?? `${word}: no refusal`,
    };
  });
  say(
    'T118_A23_BOUNDS_PHYSICS_CURVE_SAMPLES_EVEN_WHEN_BOTH_KEYS_ARE_IN_RANGE',
    curves.every(({ ok }) => ok),
    curves.map(({ detail }) => detail).join(' / '),
    'both suppliers read the Bézier samples between keys of 0.5. Moving the handles alone can reverse the applied mix or defeat the restoring step',
  );

  const lifted = probe('mix', 0, 0, 0.75);
  const large = probe('mix', 1, 0.5, 1e38);
  const overflow = probe('mix', 1, 0.5, 1e39);
  const found = overflow.failures[0];
  say(
    'T119_A23_ACCEPTS_FINITE_MIX_SAMPLES_AND_NAMES_FLOAT32_OVERFLOW_BETWEEN_KEYS',
    lifted.agrees && lifted.passed && lifted.stats.physicsMutedUntilKeyed === 1 && large.agrees && large.passed &&
      overflow.agrees && !overflow.passed && overflow.failures.length === 1 && found?.assertion === A23 &&
      found.detail.includes('mix Bézier sample is Infinity; mix must be finite when stored as a float32'),
    `both suppliers agree: ${lifted.agrees && large.agrees && overflow.agrees}; ${found?.detail ?? 'no refusal'}`,
    'an in-range curve can switch on a muted setup with two zero keys. Mix has no upper bound within its finite storage range',
  );
}
