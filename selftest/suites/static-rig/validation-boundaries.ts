import { a09AnimationDurationMatchesSpec } from '../../../src/assertions/bodies/a09.ts';
import { a13MeshBudget } from '../../../src/assertions/bodies/a13.ts';
import { a32EventKeysResolve } from '../../../src/assertions/bodies/a32.ts';
import { a35DeformKeysFitTheAttachment } from '../../../src/assertions/bodies/a35.ts';
import { verdictHarness, type Verdicts } from '../../../src/assertions/harness.ts';
import { ASSERTION_KIND } from '../../../src/assertions/kinds.ts';
import { modelDeclaredDurations } from '../../../src/assertions/model/declared.ts';
import type { RigInfo } from '../../../src/types.ts';
import { rawEventKeys } from '../../../src/validate.ts';
import { checkDeformKeys } from '../../../src/validate/timeline-checks.ts';
import { pushValue } from '../../../src/validate/value-walk.ts';
import { probeDetail } from '../../support/report.ts';

type Say = (name: string, ok: boolean, detail: string, why: string) => void;

export function validationBoundaries(say: Say): void {
  const probes: string[] = [];
  let rows = 0;
  const expect = (code: string, body: (v: Verdicts) => void, expected: string | null): void => {
    const h = verdictHarness('rig-play', ASSERTION_KIND, 'validate');
    h.check(code, () => body(h.verdicts));
    const actual = h.passed.includes(code) ? null : h.failures.map((f) => f.assertion === code ? f.detail : f.assertion).join('; ');
    rows++;
    if (actual !== expected) probes.push(`${code}: got ${JSON.stringify(actual)}, expected ${JSON.stringify(expected)}`);
  };
  const duration = (name: string, loaded: number, declared: Record<string, number>, expected: string | null): void =>
    expect('A09_ANIMATION_DURATION_MATCHES_SPEC', (v) => a09AnimationDurationMatchesSpec(v, {
      animations: [{ name, duration: loaded, timelineDurations: [loaded] }],
    }, declared), expected);
  for (const name of ['__proto__', 'constructor', 'idle']) {
    duration(name, 1, {}, `skeleton has animation "${name}" with no spec entry`);
    const declared = modelDeclaredDurations({
      doc: { animations: [{ name, timelines: { declared: 1 } }] },
    } as unknown as Parameters<typeof modelDeclaredDurations>[0]);
    duration(name, 1, declared, null);
    duration(name, 0, declared, `animation "${name}" loaded duration 0s, spec declares 1s`);
    for (const events of [undefined, {}, { [name]: { audio: 'cue' } }]) {
      const facts = rawEventKeys({ events, animations: { move: { events: [{ name }] } } });
      expect('A32_EVENT_KEYS_RESOLVE', (v) => a32EventKeysResolve(v, facts), events && Object.hasOwn(events, name) ? null :
        `animation "move" event key 0: fires "${name}", which the skeleton's events block does not declare (that block is empty or absent)`);
    }
    const out: Array<{ path: string; value: string | number }> = [];
    pushValue({ [name]: 7 }, 'probe', out, 0);
    if (out.length !== 1 || out[0].path !== `probe/${name}` || out[0].value !== 7) probes.push(`value walk for ${name}: ${JSON.stringify(out)}`);
  }
  for (const n of [NaN, Infinity, -Infinity]) {
    duration('idle', 1, { idle: n }, `animation "idle" loaded duration 1s, spec declares ${n}s; both durations must be finite`);
    duration('idle', n, { idle: 1 }, `animation "idle" loaded duration ${n}s, spec declares 1s; both durations must be finite`);
    for (const field of ['meshSlots', 'meshTriangles']) {
      const rig = { archetype: 'probe', meshSlotBudget: field === 'meshSlots' ? n : 0, meshTriangleBudget: field === 'meshTriangles' ? n : null } as RigInfo;
      expect('A13_MESH_BUDGET', (v) => a13MeshBudget(v, { meshes: [] }, { rig }), `rig "probe" invariants.${field} is ${n}, expected a finite budget`);
    }
  }
  const code = 'A35_DEFORM_KEYS_FIT_THE_ATTACHMENT';
  const at = 'animation "idle" deform default/panel/ink';
  for (const n of [3.4028234663852886e38, 3.5e38, -3.5e38]) {
    const keys = [{ offset: 1, vertices: [n] }];
    const raw = {
      skins: [{ name: 'default', attachments: { panel: { ink: { type: 'mesh', uvs: [0, 0], vertices: [1, 0, 0, 0, 1] } } } }],
      animations: { idle: { attachments: { default: { panel: { ink: { deform: keys } } } } } },
    };
    const expected = Number.isFinite(new Float32Array([n])[0]) ? null : `${at} key 0: deform value ${n} overflows float32; expected a finite stored coordinate`;
    expect(code, (v) => checkDeformKeys(v.fail, at, keys, 2), expected);
    expect(code, (v) => a35DeformKeysFitTheAttachment(v, raw), expected);
  }
  const ok = probes.length === 0;
  say('S1984_DECLARATIONS_AND_NUMERIC_LIMITS', ok, probeDetail(ok, probes, `${rows} exact verdicts and three own field walks`),
    'Inherited names cannot declare a duration or event. Non-finite limits hide violations, and a finite deform can overflow its stored coordinate.');
}
