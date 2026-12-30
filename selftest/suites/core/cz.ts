import { probeDetail } from '../../support/report.ts';
import { type OracleOptions } from '../../../tools/pose_oracle.ts';
import { readModel } from '../../../src/core/index.ts';
import { channelAt, keyIndexAt } from '../../../src/core/animation.ts';
import { type ConstraintPlant, type SolverRules } from '../../../src/core/constraints.ts';
import { type Obj, type SliderAnim, type Keyed, type CoreContext } from './context.ts';
import { type runCq } from './cq.ts';
import { type runCr } from './cr.ts';

export function runCz(
  { parent, say }: CoreContext,
  { sliderPair, sliderCompare, posedSkips, SIX_IRR, sliderSpine }: ReturnType<typeof runCq>,
  { RAW_ONE }: ReturnType<typeof runCr>,
): void {

  // --- CZ01: a slider poses again every bone its animation keys, a timeline before its first key included --
  if (parent) {
    const probes: string[] = [];
    // The three rigs of CQ06's population the old lcg never drew (issue #989), reduced to a world-space transform on b2 and one
    // slider after it that keys b2 or its parent before the timeline's first key — so it writes nothing, and b2 is still posed again.
    const rigs: Array<{ label: string; bones: Obj[]; constraints: Obj[]; anims: Record<string, SliderAnim>; slider: string }> = [
      {
        label: 'a dial on b2 itself, its time clamped to 0 before a scaleY key at 0.277',
        bones: [{ name: 'root' }, { name: 'g', parent: 'root', rotation: 57.812, scaleX: 1.005, shearY: -2.815 }, { name: 'b1', parent: 'g', x: 25.543, y: -11.455, rotation: -60.412, length: 28.022, inherit: 'noScaleOrReflection', scaleX: -0.547, scaleY: -0.85, shearX: 24.827, shearY: 22.886 }, { name: 'b2', parent: 'b1', x: 9.446, y: -10.452, rotation: 160.423, length: 25.304 }, { name: 'b5', parent: 'b1', x: -25.591, y: -14.127, rotation: 85.632, length: 34.567 }],
        constraints: [{ type: 'transform', name: 'tr', bones: ['b2'], source: 'b5', properties: { rotate: { to: { rotate: {} } } } }, { type: 'slider', name: 'sl', animation: 'sa', bone: 'b2', property: 'y', scale: 0.646, local: true, to: 0.893 }],
        anims: { sa: { bones: { b2: { scaley: [{ time: 0.277, value: 1.568 }, { time: 0.467, value: 0.918 }, { time: 0.978, value: -1.075 }] } } } },
        slider: 'sl',
      },
      {
        label: 'a bone-less slider at −0.471 keying b2\'s parent from 0.176',
        bones: [{ name: 'root' }, { name: 'g', parent: 'root', rotation: -139.331, scaleX: 0.619, shearY: -3.068 }, { name: 'b1', parent: 'g', x: -20.988, y: 10.617, rotation: 3.507, length: 7.153 }, { name: 'b2', parent: 'b1', x: -12.667, y: -18.728, rotation: 73.506, length: 38.563, scaleX: -1.464, scaleY: 1.246, shearX: -21.258, shearY: -18.452 }, { name: 'b5', parent: 'b2', x: -35.073, y: -3.554, rotation: 161.52, length: 48.894, inherit: 'noRotationOrReflection' }],
        constraints: [{ type: 'transform', name: 'tr', bones: ['b2'], source: 'b5', properties: { rotate: { to: { x: {} } } } }, { type: 'slider', name: 'sl', animation: 'sa', time: -0.471 }],
        anims: { sa: { bones: { b1: { scaley: [{ time: 0.176, value: -0.093 }, { time: 0.744, value: -0.163 }] } } } },
        slider: 'sl',
      },
      {
        label: 'a looped bone-less slider at −0.103 keying b2 at 0',
        bones: [{ name: 'root' }, { name: 'g', parent: 'root', rotation: -98.104, scaleX: 1.239, shearY: 12.487 }, { name: 'b2', parent: 'g', x: 15.871, y: -14.581, rotation: -66.707, length: 7.08, scaleX: -0.772, scaleY: 1.595, shearX: 24.147, shearY: 0.68 }, { name: 'b5', parent: 'b2', x: -27.515, y: 1.291, rotation: 12.746, length: 30.562, inherit: 'noRotationOrReflection', scaleX: 1.635, scaleY: 0.712, shearX: 26.069, shearY: -12.52 }],
        constraints: [{ type: 'transform', name: 'tr', bones: ['b2'], source: 'b5', properties: { shearY: { to: { rotate: {} } } } }, { type: 'slider', name: 'sl', animation: 'sa', loop: true, time: -0.103 }],
        anims: { sa: { bones: { b2: { scale: [{ time: 0, x: -0.608, y: 1.301 }] } } } },
        slider: 'sl',
      },
    ];
    const read: string[] = [];
    for (const rig of rigs) {
      const variant = (constraints: Obj[], anims: Record<string, SliderAnim>): { spine: string; model: string } => sliderPair(rig.bones, [], constraints, anims);
      const pair = variant(rig.constraints, rig.anims);
      const exact = sliderCompare(pair, RAW_ONE);
      if (!exact.identical || posedSkips(exact).length > 0) probes.push(`${rig.label}: ${posedSkips(exact).join('; ') || exact.first}`);
      // Planted: only the bones a timeline wrote posed again — the reading before, which kept the transform's world on b2.
      const planted = sliderCompare(pair, RAW_ONE, { solver: { sliderReposesKeyedBones: false } });
      const off = new Set(planted.rows[0].findings.filter((f) => f.startsWith('the setup pose: bone')).map((f) => /bone "([^"]+)"/.exec(f)?.[1]));
      if (!off.has('b2')) probes.push(`${rig.label}: the written bones alone posed again, planted, did not read b2 off — ${planted.first ?? 'exact'}`);
      // The rule's edges, each exact with nothing planted: at mix 0 nothing is posed again, nor is a bone the animation names with no timeline.
      const atMixZero = variant(rig.constraints.map((c) => (c.name === rig.slider ? { ...c, mix: 0 } : c)), rig.anims);
      const zero = sliderCompare(atMixZero, RAW_ONE);
      if (!zero.identical) probes.push(`${rig.label}, the slider at mix 0: ${zero.first}`);
      const keyed = Object.keys(rig.anims.sa.bones ?? {});
      const emptied = variant(rig.constraints, { sa: { bones: Object.fromEntries(keyed.map((b) => [b, {}])) } });
      const empty = sliderCompare(emptied, RAW_ONE);
      if (!empty.identical) probes.push(`${rig.label}, its animation naming ${keyed.join(', ')} with no timeline: ${empty.first}`);
      read.push(`${rig.label} — planted, ${[...off].sort().join(', ')} off`);
    }
    const ok = probes.length === 0;
    say(
      'CZ01_A_SLIDER_POSES_AGAIN_EVERY_BONE_ITS_ANIMATION_KEYS_A_TIMELINE_BEFORE_ITS_FIRST_KEY_INCLUDED',
      ok,
      probeDetail(ok, probes, `${rigs.length} rigs, each a world-space transform on b2 and a slider after it keying b2 or its parent before the timeline's first key, bit-exact under --raw at tolerance 0 on every bone, and exact again with the slider at mix 0 and with its animation naming the keyed bone with no timeline; only the bones a timeline wrote posed again, planted, reads each off: ${read.join('; ')}`),
      'issue #989: the old lcg\'s 10,466-state cycle never drew these three of CQ06\'s 300 rigs; the runtime rebuilds a slider-keyed bone\'s world from the local values read back after a world-space constraint, 1e-7 relative off the world the constraint wrote, even where the slider writes nothing',
    );
  }

  // --- CZ02: a slider's scale keys blend to the bit — additive as v·setup − setup, and the target itself at mix 1 --
  if (parent) {
    const probes: string[] = [];
    // Typed in, no generator: five setup scales, five key values, five mixes, additive or not, over the setup or over a current an earlier slider moved.
    const SETUPS = [-1.7, -0.35, 0.4, 1.3, 2];
    const VALUES = [-1.9, -0.6, 0.45, 1.1, 2.3];
    const MIXES = [1, 0.5, 0.37, -0.6, 1.8];
    const plants: Array<[string, Partial<SolverRules>]> = [['additive as (v − 1)·setup·mix', { sliderAdditiveScaleProduct: false }], ['mix 1 as current\' + (target − current\')·1', { sliderScaleMixOneIsTarget: false }]];
    const red = plants.map(() => 0);
    let rigsExact = 0;
    let rigCount = 0;
    let boneCount = 0;
    for (const mix of MIXES) {
      for (const additive of [false, true]) {
        for (const moved of [false, true]) {
          const bones: Obj[] = [{ name: 'root' }];
          const keys: Keyed = {};
          const pre: Keyed = {};
          SETUPS.forEach((s, i) => VALUES.forEach((v, j) => {
            const x = (i + j) % 2 === 0;
            const name = `p${i}${j}`;
            bones.push({ name, parent: 'root', rotation: 17 * i - 31 * j, [x ? 'scaleX' : 'scaleY']: s });
            keys[name] = { [x ? 'scalex' : 'scaley']: [{ time: 0, value: v }] };
            pre[name] = { [x ? 'scalex' : 'scaley']: [{ time: 0, value: VALUES[(j + 2) % VALUES.length] }] };
          }));
          const constraints: Obj[] = [...(moved ? [{ type: 'slider', name: 'pre', animation: 'pa' }] : []), { type: 'slider', name: 'sl', animation: 'sa', mix, ...(additive ? { additive: true } : {}) }];
          const pair = sliderPair(bones, [], constraints, { sa: { bones: keys }, ...(moved ? { pa: { bones: pre } } : {}) });
              rigCount++;
          boneCount += bones.length - 1;
          const c = sliderCompare(pair, RAW_ONE);
          const label = `mix ${mix}${additive ? ', additive' : ''}${moved ? ', over a moved current' : ''}`;
          if (c.identical && posedSkips(c).length === 0) rigsExact++;
          else if (probes.length < 3) probes.push(`${label}: ${posedSkips(c).join('; ') || c.first}`);
          plants.forEach(([, plant], p) => {
            red[p] += sliderCompare(pair, RAW_ONE, { solver: plant }).rows[0].findings.filter((f) => f.startsWith('the setup pose: bone')).length;
          });
        }
      }
    }
    if (rigsExact !== rigCount) probes.push(`${rigsExact} of ${rigCount} rigs bit-exact`);
    plants.forEach(([name], p) => {
      if (red[p] === 0) probes.push(`${name}, planted, read every bone exact — the rigs do not separate the two readings`);
    });
    const ok = probes.length === 0;
    say(
      'CZ02_A_SLIDERS_SCALE_KEYS_BLEND_TO_THE_BIT_ADDITIVE_AS_V_TIMES_SETUP_LESS_SETUP_AND_THE_TARGET_ITSELF_AT_MIX_1',
      ok,
      probeDetail(ok, probes, `${rigsExact} of ${rigCount} rigs (${boneCount} bones, each keyed by scalex or scaley) bit-exact under --raw at tolerance 0: ${SETUPS.length} setup scales by ${VALUES.length} key values, at ${MIXES.length} mixes, additive or not, over the setup or over a current an earlier slider moved; planted, ${plants.map(([name], p) => `${name} reads ${red[p]} bones off`).join(', ')}`),
      'issue #989: found beside CZ01, grid-invisible — the additive form multiplied (v − 1) by the setup, and the absolute form at mix 1 blended from |current| where the runtime writes the target',
    );
  }

  // --- CZ03: a slider timeline's keyed time and mix reach the slider through the setup blend --
  if (parent) {
    const probes: string[] = [];
    const RAW_SIX_IRR: OracleOptions = { ...SIX_IRR, raw: true };
    // Typed in, no generator: the rig issue #991 was reduced to (CQ06's probe 213 under the new sequence) — a looped dial on world
    // scaleX keying b2's shear and b5's translate, its mix keyed — and two cut further: the same shear key under a bone-less,
    // unlooped slider with the same mix key, and under one whose time is keyed instead. The loop and the dial are not the rule's.
    const bones: Obj[] = [
      { name: 'root' }, { name: 'g', parent: 'root', rotation: -98.104, scaleX: 1.239, shearY: 12.487 },
      { name: 'b2', parent: 'g', x: 15.871, y: -14.581, rotation: -66.707, length: 7.08, scaleX: -0.772, scaleY: 1.595, shearX: 24.147, shearY: 0.68 },
      { name: 'b5', parent: 'b2', x: -27.515, y: 1.291, rotation: 12.746, length: 30.562, inherit: 'noRotationOrReflection', scaleX: 1.635, scaleY: 0.712, shearX: 26.069, shearY: -12.52 },
      { name: 'dial', parent: 'g', x: 13.866, rotation: 74.089, scaleX: 1.456, scaleY: 1.989, shearY: 3.976 },
    ];
    const shear: Obj[] = [{ time: 0, x: -35.592, y: -4.584 }, { time: 0.521, x: 8.192, y: 28.113, curve: [0.621, -49.957, 0.621, -47.514, 0.621, 39.163, 0.621, 16.573] }, { time: 1.051, x: 31.905, y: -9.587 }];
    const translate: Obj[] = [{ time: 0.31, x: 1.893, y: 2.934, curve: 'stepped' }, { time: 0.909, x: 20.475, y: -22.161 }, { time: 1.176, x: 28.069, y: -0.831 }];
    const dialKeys: Obj[] = [{ time: 0, value: 139.906, curve: 'stepped' }, { time: 0.264, value: 174.994 }, { time: 0.558, value: 80.935 }];
    const mixKeys: Obj[] = [{ time: 0.389, value: 0.462 }, { time: 1.2, value: 0.152 }];
    const timeKeys: Obj[] = [{ time: 0.1, value: 0.2 }, { time: 1.2, value: 1.1 }];
    const looped: Obj = { type: 'slider', name: 'sl', animation: 'sa', loop: true, bone: 'dial', property: 'scaleX', scale: 0.201, to: 0.86 };
    const rigs: Array<{ label: string; channel: 'mix' | 'time'; bones: Obj[]; slider: Obj; anims: Record<string, SliderAnim> }> = [
      { label: 'the looped dial of issue #991, its mix keyed', channel: 'mix', bones, slider: looped, anims: { sa: { bones: { b2: { shear }, b5: { translate } } }, a: { bones: { dial: { rotate: dialKeys } }, slider: { sl: { mix: mixKeys } } } } },
      { label: 'a bone-less unlooped slider at 0.3, its mix keyed', channel: 'mix', bones: bones.slice(0, 4), slider: { type: 'slider', name: 'sl', animation: 'sa', time: 0.3 }, anims: { sa: { bones: { b2: { shear } } }, a: { bones: { b5: { rotate: dialKeys } }, slider: { sl: { mix: mixKeys } } } } },
      { label: 'a bone-less unlooped slider at mix 0.6, its time keyed', channel: 'time', bones: bones.slice(0, 4), slider: { type: 'slider', name: 'sl', animation: 'sa', time: 0.3, mix: 0.6 }, anims: { sa: { bones: { b2: { shear } } }, a: { bones: { b5: { rotate: dialKeys } }, slider: { sl: { time: timeKeys } } } } },
    ];
    /** The value as keyed planted on the keyed channel in place of `own + (value − own)·1` — a record rewrite that finds the sample by the blended value it was posed with (CY01's plant). */
    const asKeyedPlant = (pair: { spine: string; model: string }, channel: 'mix' | 'time'): ConstraintPlant => {
      const model = readModel(pair.model, 'the cz03 probe');
      const setup = model.constraints[0].record;
      const tl = model.animations.find((a) => a.name === 'a')?.constraints.slider[0]?.[channel];
      if (setup === undefined || setup.kind !== 'slider' || tl === undefined || tl === null) throw new Error(`the cz03 probe declares one slider whose ${channel} animation "a" keys`);
      const own = setup[channel];
      const keyed = new Map<number, number>();
      for (const s of sliderSpine(pair, RAW_SIX_IRR).animations.find((a) => a.name === 'a')?.samples ?? []) {
        const n = keyIndexAt(tl, s.t as number);
        if (n < 0) continue;
        const v = channelAt(tl, n, 0, s.t as number);
        keyed.set(own + (v - own) * 1, v);
      }
      return (records) => records.map((r) => (r.kind !== 'slider' || r[channel] === own || !keyed.has(r[channel]) ? r : { ...r, [channel]: keyed.get(r[channel]) }));
    };
    const read: string[] = [];
    for (const rig of rigs) {
      const pair = sliderPair(rig.bones, [], [rig.slider], rig.anims);
      const exact = sliderCompare(pair, RAW_SIX_IRR);
      if (!exact.identical || posedSkips(exact).length > 0) probes.push(`${rig.label}: ${posedSkips(exact).join('; ') || exact.first}`);
      const planted = sliderCompare(pair, RAW_SIX_IRR, { constraints: asKeyedPlant(pair, rig.channel) });
      const off = planted.rows.reduce((n, r) => n + r.findings.length, 0);
      if (off === 0) probes.push(`${rig.label}: the ${rig.channel} as keyed, planted, read every bone exact — the rig does not separate the two readings`);
      read.push(`${rig.label} — the ${rig.channel} as keyed reads ${off} bone row(s) off`);
    }
    // The edge: the looped dial with its mix unkeyed is exact, and the plant has nothing to reach there — the rule is the keyed channel's.
    const unkeyed = sliderPair(bones, [], [looped], { sa: rigs[0].anims.sa, a: { bones: { dial: { rotate: dialKeys } } } });
    const quiet = sliderCompare(unkeyed, RAW_SIX_IRR);
    if (!quiet.identical || posedSkips(quiet).length > 0) probes.push(`the looped dial with its mix unkeyed: ${posedSkips(quiet).join('; ') || quiet.first}`);
    const ok = probes.length === 0;
    say(
      'CZ03_A_SLIDER_TIMELINES_KEYED_TIME_AND_MIX_REACH_THE_SLIDER_THROUGH_THE_SETUP_BLEND',
      ok,
      probeDetail(ok, probes, `${rigs.length} typed-in rigs bit-exact under --raw at tolerance 0 at 6 irrational samples, and the looped dial exact with its mix unkeyed; the keyed value planted in place of own + (value − own)·1: ${read.join('; ')}`),
      'issue #991: a looped dial slider with its mix keyed read 1–7 ulp off at two samples; the slider\'s time and mix timelines were read as keyed where the ik, transform and path timelines go through the setup blend, and the loop, the dial and the translate key the issue was reduced with were incidental',
    );
  }
}
