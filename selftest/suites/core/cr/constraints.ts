import { probeDetail } from '../../../support/report.ts';
import { type CorePlant, CORE_INHERIT_MODES as CORE_INHERIT_MODES_ALL } from '../../../../src/core/index.ts';
import { modeMatrix, worldTransforms, type CoreInheritMode } from '../../../../src/core/world.ts';
import { type runCc } from '../cc.ts';
import { type Obj, type CoreContext } from '../context.ts';
import { type rawComparison } from './comparison.ts';

export function runConstraints(
  { ikOneProbe, ikTwoProbe, readBackProbe, orderProbe, transformProbe, within, constraintPair, skewed }: ReturnType<typeof runCc>,
  { parent, say }: CoreContext,
  { RAW_ONE, rawPopulation }: ReturnType<typeof rawComparison>,
): void {
  // --- CR01: every constraint population reads bit-exact through --raw, or misses only inside a HOLE named by its construct --
  if (parent) {
    const probes: string[] = [];
    const read: string[] = [];
    // The read-back, update-order and transform populations carried two HOLEs until issue #966's second cut (localFromWorld, an additive world-space shearY); both are closed (CW01–CW04), so every probe of every population must now read exact.
    const exactRuns: Array<[string, number, number, (rnd: () => number) => { spine: string; model: string }]> = [
      ['one-bone ik', 600, 9381, ikOneProbe], ['two-bone ik', 1200, 9382, ikTwoProbe],
      ['read back', 400, 9386, readBackProbe], ['update order', 400, 9385, orderProbe], ['transform', 900, 9387, transformProbe],
    ];
    for (const [label, n, seed, make] of exactRuns) {
      const r = rawPopulation(n, seed, make);
      read.push(`${label} ${r.exact} of ${n}`);
      if (r.exact !== n) probes.push(`${label}: ${r.exact} of ${n} bit-exact — ${r.unexplained.join(' | ')}`);
    }
    const ok = probes.length === 0;
    say(
      'CR01_EVERY_CONSTRAINT_POPULATION_READS_BIT_EXACT_THROUGH_THE_RAW_DUMP_OR_MISSES_INSIDE_A_NAMED_HOLE',
      ok,
      probeDetail(ok, probes, `the CC controls' populations and seeds, both dumpers under --raw, compared in ulps at tolerance 0: ${read.join(', ')} — no HOLE left to miss inside`),
      'issue #966: the grid hid last-bit gaps the render reads, and the raw comparison is where an operation order is decided; the two HOLEs this control named by construct (localFromWorld on 236 of 400 read-back and 11 of 400 update-order probes, an additive world-space shearY on 35 of 900 transform probes) closed in the second cut, so a miss anywhere is now red',
    );
  }

  // --- CR02: every inherit mode reads bit-exact under a 1e9 amplifier, and each rejected operation order is named --
  if (parent) {
    const probes: string[] = [];
    const modeProbe = (mode: string) => (rnd: () => number): { spine: string; model: string } => {
      const R = within(rnd);
      const p: Obj = { name: 'p', parent: 'root', x: R(-30, 30), y: R(-30, 30), rotation: R(-180, 180) };
      const b: Obj = { name: 'b', parent: 'p', x: R(-40, 40), y: R(-40, 40), rotation: R(-180, 180), inherit: mode };
      return constraintPair([{ name: 'root' }, rnd() < 0.5 ? skewed(rnd, p) : p, rnd() < 0.5 ? skewed(rnd, b) : b, { name: 'b_ax', parent: 'b', x: 1e9 }, { name: 'b_ay', parent: 'b', y: 1e9 }], []);
    };
    const RAD = 3.1415927 / 180;
    /** The orders issue #966 rejected, each planted in a copy of the mode computation. */
    const rejected: Array<[string, CoreInheritMode, (parent: { a: number; b: number; c: number; d: number }, bone: { rotation?: number; shearX?: number; shearY?: number; scaleX?: number; scaleY?: number }) => [number, number, number, number]]> = [
      ['the parent angle divided by pi/180', 'noRotationOrReflection', (p, bone) => {
        const k = Math.abs(p.a * p.d - p.b * p.c) / (p.a * p.a + p.c * p.c);
        const r = (bone.rotation ?? 0) - Math.atan2(p.c, p.a) / RAD;
        const x = (r + (bone.shearX ?? 0)) * RAD;
        const y = (r + (bone.shearY ?? 0) + 90) * RAD;
        const l = [Math.cos(x) * (bone.scaleX ?? 1), Math.cos(y) * (bone.scaleY ?? 1), Math.sin(x) * (bone.scaleX ?? 1), Math.sin(y) * (bone.scaleY ?? 1)];
        const cv = [p.a, -p.c * k, p.c, p.a * k];
        return [cv[0] * l[0] + cv[1] * l[2], cv[0] * l[1] + cv[1] * l[3], cv[2] * l[0] + cv[3] * l[2], cv[2] * l[1] + cv[3] * l[3]];
      }],
      ['the right angle added before the shear', 'noRotationOrReflection', (p, bone) => {
        const k = Math.abs(p.a * p.d - p.b * p.c) / (p.a * p.a + p.c * p.c);
        const r = (bone.rotation ?? 0) - Math.atan2(p.c, p.a) * (180 / 3.1415927);
        const x = (r + (bone.shearX ?? 0)) * RAD;
        const y = (r + 90 + (bone.shearY ?? 0)) * RAD;
        const l = [Math.cos(x) * (bone.scaleX ?? 1), Math.cos(y) * (bone.scaleY ?? 1), Math.sin(x) * (bone.scaleX ?? 1), Math.sin(y) * (bone.scaleY ?? 1)];
        const cv = [p.a, -p.c * k, p.c, p.a * k];
        return [cv[0] * l[0] + cv[1] * l[2], cv[0] * l[1] + cv[1] * l[3], cv[2] * l[0] + cv[3] * l[2], cv[2] * l[1] + cv[3] * l[3]];
      }],
      ['the direction divided by its length', 'noScale', (p, bone) => {
        const r = (bone.rotation ?? 0) * RAD;
        let ux = p.a * Math.cos(r) + p.b * Math.sin(r);
        let uy = p.c * Math.cos(r) + p.d * Math.sin(r);
        const length = Math.sqrt(ux * ux + uy * uy);
        ux /= length;
        uy /= length;
        const flip = p.a * p.d - p.b * p.c < 0 ? -1 : 1;
        const x = (bone.shearX ?? 0) * RAD;
        const y = (90 + (bone.shearY ?? 0)) * RAD;
        const l = [Math.cos(x) * (bone.scaleX ?? 1), Math.cos(y) * (bone.scaleY ?? 1), Math.sin(x) * (bone.scaleX ?? 1), Math.sin(y) * (bone.scaleY ?? 1)];
        const t = [ux, -uy * flip, uy, ux * flip];
        return [t[0] * l[0] + t[1] * l[2], t[0] * l[1] + t[1] * l[3], t[2] * l[0] + t[3] * l[2], t[2] * l[1] + t[3] * l[3]];
      }],
    ];
    const read: string[] = [];
    CORE_INHERIT_MODES_ALL.forEach((mode, i) => {
      const r = rawPopulation(300, 96601 + i, modeProbe(mode));
      read.push(`${mode} ${r.exact} of 300`);
      if (r.exact !== 300) probes.push(`${mode}: ${r.exact} of 300 bit-exact — ${r.unexplained.join(' | ')}`);
    });
    const reds: string[] = [];
    for (const [label, mode, order] of rejected) {
      const plant: CorePlant = { evaluate: (bones, active) => worldTransforms(bones, active, (m, parent, bone) => (m === mode ? order(parent, bone) : modeMatrix(m, parent, bone))) };
      const own = rawPopulation(300, 96601 + CORE_INHERIT_MODES_ALL.indexOf(mode), modeProbe(mode), () => false, RAW_ONE, plant);
      const other = rawPopulation(100, 96611, modeProbe('normal'), () => false, RAW_ONE, plant);
      reds.push(`${label} ${300 - own.exact} of 300 red`);
      if (own.exact === 300) probes.push(`${label}, planted: every ${mode} probe still bit-exact`);
      if (other.exact !== 100) probes.push(`${label}, planted: ${100 - other.exact} normal probe(s) red, which it does not reach`);
    }
    const ok = probes.length === 0;
    say(
      'CR02_EVERY_INHERIT_MODE_READS_BIT_EXACT_UNDER_A_1E9_AMPLIFIER_AND_EACH_REJECTED_ORDER_IS_NAMED',
      ok,
      probeDetail(ok, probes, `a bone in each mode under a parent rotated, scaled, sheared and reflecting or not, itself skewed or not, two amplifier children 1e9 units out, under --raw at tolerance 0: ${read.join(', ')}; each order issue #966 rejected, planted in a copy — ${reds.join(', ')} — and no normal probe red`),
      'issue #959: the three modes matched spine-core on the r6 grid and not to the bit; the step amplified the gap tenfold per 0.1 s',
    );
  }
}
