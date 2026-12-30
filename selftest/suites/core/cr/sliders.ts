import { probeDetail } from '../../../support/report.ts';
import { seededRandom } from '../../../support/seeded-draws.ts';
import { type OracleOptions } from '../../../../tools/pose_oracle.ts';
import { readModel, type CorePlant } from '../../../../src/core/index.ts';
import { BONE_TIMELINE_KINDS, channelAt, keyIndexAt, SLOT_TIMELINE_KINDS, type TimelinePlant } from '../../../../src/core/animation.ts';
import { blendDeform, setupArray, type DeformBlender } from '../../../../src/core/deform.ts';
import { TRANSFORM_PROPERTIES, type CoreConstraintRecord } from '../../../../src/core/constraints.ts';
import { type runCc } from '../cc.ts';
import { type Obj, type SliderAnim, type Keyed, type CoreContext } from '../context.ts';
import { type runCd } from '../cd.ts';
import { type runClAfterCorpus } from '../cl.ts';
import { type runCq } from '../cq.ts';
import { drewTheSame, MIX_ULP, PLANT_PREFIX } from './probes.ts';

export function runSliders(
  { ONE_SAMPLE, within, skewed, pickOf, MODES5, amplify }: ReturnType<typeof runCc>,
  { parent, say, unit }: CoreContext,
  { dec5, remainderPair, remainderCompare, blocksSkipped, randomMesh, deformLengthOf, cdModels }: ReturnType<typeof runCd>,
  { DENSE }: ReturnType<typeof runClAfterCorpus>,
  { sliderSpine, sliderCompare, posedSkips, hexOf, sliderPair, cqModels, SIX_IRR }: ReturnType<typeof runCq>,
): void {
  /** Issue #991's rule planted back over every slider of a rig: each keyed `time` and `mix` of animation "a" as keyed rather than through the setup blend — a record rewrite finding each sample by the blended value, as CZ03's plant does for one. */
  const sliderAsKeyed = (pair: { spine: string; model: string }, options: OracleOptions): CorePlant => {
    const model = readModel(pair.model, 'the raw slider population');
    const back = new Map<string, number>();
    const times = (sliderSpine(pair, options).animations.find((a) => a.name === 'a')?.samples ?? []).map((s) => s.t as number);
    for (const tl of model.animations.find((a) => a.name === 'a')?.constraints.slider ?? []) {
      const r = model.constraints.find((c) => c.name === tl.name)?.record;
      if (r === undefined || r.kind !== 'slider') continue;
      for (const channel of ['time', 'mix'] as const) {
        const keys = tl[channel];
        if (keys === null) continue;
        for (const t of times) {
          const n = keyIndexAt(keys, t);
          if (n < 0) continue;
          const v = channelAt(keys, n, 0, t);
          const blended = r[channel] + (v - r[channel]) * 1;
          if (!Object.is(blended, v)) back.set(`${tl.name}/${channel}/${blended}`, v);
        }
      }
    }
    return {
      constraints: (records) => records.map((r): CoreConstraintRecord => {
        if (r.kind !== 'slider') return r;
        const time = back.get(`${r.name}/time/${r.time}`);
        const mix = back.get(`${r.name}/mix/${r.mix}`);
        return time === undefined && mix === undefined ? r : { ...r, time: time ?? r.time, mix: mix ?? r.mix };
      }),
    };
  };
  /** A slider or physics pair compared raw: exact only with no posed block skipped. */
  const sliderExact = (pair: { spine: string; model: string }, options: OracleOptions, plant: CorePlant = {}): { exact: boolean; first: string } => {
    const c = sliderCompare(pair, { ...options, raw: true }, plant);
    return { exact: c.identical && posedSkips(c).length === 0, first: posedSkips(c).join('; ') || (c.first ?? '') };
  };
  // --- CR10: CD05's slider-deform population reads bit-exact through --raw — additive at mix 1 over no current deform is the target, and each rejected form planted back is red --
  if (parent) {
    const probes: string[] = [];
    const rnd = seededRandom(9555);
    const D = dec5(rnd);
    const pick = pickOf(rnd);
    const RAW5: OracleOptions = { phase: 'irr', samples: 5, skin: 'all', physics: 'none', dt: null, raw: true };
    // CD05's generator from its seed, 300 rigs, the first 60 CD05's own: the class is about one rig in six of those unweighted, additive at mix 1.
    const N = 300;
    const pairs: Array<{ pair: { spine: string; model: string; atlas: string }; reach: boolean }> = [];
    for (let i = 0; i < N; i++) {
      const weighted = rnd() < 0.5;
      const mesh = randomMesh(rnd, 4, weighted, ['b']);
      const length = deformLengthOf(mesh);
      const own = rnd() < 0.6;
      const slider: Obj = { type: 'slider', name: 'sl', animation: 'sa', time: D(0, 1.5), mix: pick([1, 0.5, D(-1, 2)]), additive: rnd() < 0.5 };
      const pair = remainderPair({
        bones: [{ name: 'root' }, { name: 'b', parent: 'root', rotation: D(-180, 180), scaleX: D(0.3, 2), x: D(-20, 20) }],
        slots: [{ name: 's', bone: weighted ? 'root' : 'b', attachment: 'm' }],
        skins: { default: { s: { m: mesh } } },
        constraints: [slider],
        anims: {
          sa: { deform: [{ slot: 's', attachment: 'm', keys: [{ time: 0.2, vertices: Array.from({ length }, () => D(-30, 30)) }, { time: 1.2, vertices: Array.from({ length }, () => D(-30, 30)) }] }] },
          a: own ? { deform: [{ slot: 's', attachment: 'm', keys: [{ time: 0, vertices: Array.from({ length }, () => D(-30, 30)) }, { time: 1, vertices: Array.from({ length }, () => D(-30, 30)) }] }] } : { bones: { root: { rotate: [{ time: 0, value: 0 }, { time: 1, value: 0 }] } } },
        },
      });
      pairs.push({ pair, reach: !weighted && slider.additive === true && slider.mix === 1 });
    }
    // CD05 keeps its first three models: the redraw must begin with them.
    const drift = drewTheSame(cdModels, pairs.slice(0, 3).map((p) => p.pair.model), 'CD05');
    if (drift !== null) probes.push(drift);
    const read = (plant: TimelinePlant, only: (p: { reach: boolean }) => boolean = () => true): { exact: number; ownExact: number; misses: string[] } => {
      let exact = 0;
      let ownExact = 0;
      const misses: string[] = [];
      pairs.forEach((p, i) => {
        if (!only(p)) return;
        const c = remainderCompare(p.pair, RAW5, plant);
        if (c.identical && blocksSkipped(c).length === 0) {
          exact++;
          if (i < 60) ownExact++;
        } else if (misses.length < 3) misses.push(`probe ${i}: ${blocksSkipped(c).join('; ') || c.first}`);
      });
      return { exact, ownExact, misses };
    };
    const r = read({});
    const reach = pairs.filter((p) => p.reach).length;
    if (r.exact !== N) probes.push(`${r.exact} of ${N} bit-exact — ${r.misses.join(' | ')}`);
    // The forms issue #993 rejected, each planted where the rule applies (additive, mix 1, no current deform); elsewhere the core's own blend.
    const rejected: Array<[string, (v: readonly number[], c: readonly number[], t: readonly number[], s: readonly number[]) => number[]]> = [
      ['setup + (target − setup)·1, the stated blend', (_v, c, t, s) => c.map((x, k) => x + (t[k] - s[k]) * 1)],
      ['current + target − setup', (_v, c, t, s) => c.map((x, k) => x + t[k] - s[k])],
    ];
    const reds: string[] = [];
    for (const [label, form] of rejected) {
      const deformBlend: DeformBlender = (vertices, current, target, alpha, additive) => {
        if (!(additive && alpha === 1 && current === null)) return blendDeform(vertices, current, target, alpha, additive);
        const setup = setupArray(vertices);
        return form(target, setup, target, setup);
      };
      // Planted on the rigs the rule reaches: unweighted, additive at mix 1 (weighted, the setup is zeros and every form is the target).
      const planted = read({ deformBlend }, (p) => p.reach);
      reds.push(`${label} ${reach - planted.exact} of ${reach} red`);
      if (planted.exact === reach) probes.push(`${label}, planted: every rig it reaches still bit-exact`);
    }
    // Over a current deform the stated blend stands: the target there instead is red too.
    const always = read({ deformBlend: (vertices, current, target, alpha, additive) => (additive && alpha === 1 ? [...target] : blendDeform(vertices, current, target, alpha, additive)) });
    reds.push(`the target over a current deform too ${N - always.exact} of ${N} red`);
    if (always.exact === N) probes.push('the target over a current deform too, planted: every rig still bit-exact');
    const ok = probes.length === 0;
    say(
      'CR10_A_SLIDERS_ADDITIVE_DEFORM_AT_MIX_1_OVER_NO_CURRENT_DEFORM_IS_THE_TARGET_AND_CD05S_POPULATION_READS_BIT_EXACT_RAW',
      ok,
      probeDetail(ok, probes, `CD05's generator from its seed under --raw at tolerance 0, setup and five irrational samples: ${r.exact} of ${N} rigs bit-exact (${r.ownExact} of CD05's own 60), ${reach} of them unweighted, additive at mix 1; each rejected form planted — ${reds.join(', ')}`),
      'issue #993: CD05 read 60 of 60 on the r6 grid and 57 of 60 through the raw dump — every miss unweighted, additive, mix 1, at a pose with no current deform, 1–16 ulp on a vertex; there the runtime writes the target, as it does non-additive at mix 1 (issue #969)',
    );
  }

  // --- CR11: the slider populations read bit-exact through --raw — CQ06's and CQ02's rigs redrawn, and CQ03–CQ05's and CQ07's typed rigs --
  if (parent) {
    const probes: string[] = [];
    const read: string[] = [];
    // CQ06's generator, from its seed.
    const cq06 = ((): (() => { pair: { spine: string; model: string }; options: OracleOptions }) => {
      const rnd = seededRandom(93806);
      const R = within(rnd);
      const pick = pickOf(rnd);
      const BK = [...BONE_TIMELINE_KINDS];
      const SK = [...SLOT_TIMELINE_KINDS];
      const boneKeys = (kind: string, n: number, t0: number): Obj[] => {
        const keys: Obj[] = [];
        let t = t0;
        for (let i = 0; i < n; i++) {
          const k: Obj = { time: Math.round(t * 1000) / 1000 };
          if (kind === 'inherit') k.inherit = pick(MODES5);
          else if (kind === 'translate' || kind === 'shear') Object.assign(k, { x: R(-40, 40), y: R(-40, 40) });
          else if (kind === 'scale') Object.assign(k, { x: R(-2, 2.5), y: R(-2, 2.5) });
          else if (kind === 'scalex' || kind === 'scaley') k.value = R(-2, 2.5);
          else k.value = kind === 'rotate' ? R(-200, 200) : R(-40, 40);
          const channels = kind === 'translate' || kind === 'shear' || kind === 'scale' ? 2 : 1;
          if (i < n - 1 && kind !== 'inherit' && rnd() < 0.3) k.curve = rnd() < 0.3 ? 'stepped' : Array.from({ length: channels * 4 }, (_v, j) => (j % 2 === 0 ? Math.round((t + 0.1) * 1000) / 1000 : R(-50, 50)));
          keys.push(k);
          t += R(0.1, 0.6);
        }
        return keys;
      };
      const slotKeys = (kind: string, n: number): Obj[] => {
        const keys: Obj[] = [];
        let t = R(0, 0.5);
        const channels = { rgba: 4, rgb: 3, alpha: 1, rgba2: 7, rgb2: 6 }[kind] ?? 0;
        for (let i = 0; i < n; i++) {
          const k: Obj = { time: Math.round(t * 1000) / 1000 };
          if (kind === 'attachment') k.name = pick(['q', 'r', 'u', null]);
          else if (kind === 'rgba') k.color = hexOf(rnd, 4);
          else if (kind === 'rgb') k.color = hexOf(rnd, 3);
          else if (kind === 'alpha') k.value = R(0, 1);
          else Object.assign(k, { light: hexOf(rnd, kind === 'rgba2' ? 4 : 3), dark: hexOf(rnd, 3) });
          if (i < n - 1 && channels > 0 && rnd() < 0.3) k.curve = Array.from({ length: channels * 4 }, (_v, j) => (j % 2 === 0 ? Math.round((t + 0.05) * 1000) / 1000 : R(-0.5, 1.5)));
          keys.push(k);
          t += R(0.1, 0.5);
        }
        return keys;
      };
      return () => {
          const bones: Obj[] = [{ name: 'root' }, { name: 'g', parent: 'root', rotation: R(-180, 180), scaleX: R(0.5, 2) * pick([1, -1]), shearY: R(-20, 20) }];
          for (let k = 1; k <= 5; k++) {
            const b: Obj = { name: `b${k}`, parent: pick(['g', ...bones.slice(2).map((x) => x.name as string)]), x: R(-40, 40), y: R(-40, 40), rotation: R(-180, 180), length: R(5, 50) };
            if (rnd() < 0.2) b.inherit = pick(MODES5.slice(1));
            bones.push(rnd() < 0.5 ? skewed(rnd, b) : b);
          }
          bones.push({ name: 'dial', parent: 'g', x: R(-20, 20), rotation: R(-100, 100), scaleX: R(0.2, 2), scaleY: R(0.2, 2), shearY: R(-20, 20) }, { name: 'dial2', parent: 'b1', rotation: R(-50, 50) });
          bones.push(...amplify('b1'), ...amplify('b3'), ...amplify('b5'));
          const slots: Obj[] = [0, 1, 2].map((k) => ({ name: `s${k}`, bone: `b${k + 1}`, ...(rnd() < 0.7 ? { attachment: pick(['q', 'r']) } : {}), ...(rnd() < 0.6 ? { color: hexOf(rnd, 4) } : {}), ...(rnd() < 0.5 ? { dark: hexOf(rnd, 3) } : {}) }));
          const withDark = new Set(slots.filter((s) => s.dark !== undefined).map((s) => s.name as string));
          const animBones = (n: number): Keyed => {
            const out: Keyed = {};
            for (let j = 0; j < n; j++) {
              const b = pick(['b1', 'b2', 'b3', 'b4', 'b5']);
              const kind = pick(BK);
              out[b] = { ...(out[b] ?? {}), [kind]: boneKeys(kind, 1 + Math.floor(rnd() * 4), rnd() < 0.3 ? R(0.1, 0.8) : 0) };
            }
            return out;
          };
          const animSlots = (n: number): Keyed => {
            const out: Keyed = {};
            for (let j = 0; j < n; j++) {
              const s = pick(['s0', 's1', 's2']);
              let kind = pick(SK);
              if ((kind === 'rgba2' || kind === 'rgb2') && !withDark.has(s)) kind = 'rgba';
              out[s] = { ...(out[s] ?? {}), [kind]: slotKeys(kind, 1 + Math.floor(rnd() * 3)) };
            }
            return out;
          };
          const constraints: Obj[] = [];
          const anims: Record<string, SliderAnim> = {};
          for (let k = 0, n = 1 + Math.floor(rnd() * 3); k < n; k++) {
            anims[`sa${k}`] = { bones: animBones(1 + Math.floor(rnd() * 3)), ...(rnd() < 0.6 ? { slots: animSlots(1 + Math.floor(rnd() * 2)) } : {}) };
            const c: Obj = { type: 'slider', name: `sl${k}`, animation: `sa${k}` };
            if (rnd() < 0.5) c.additive = true;
            if (rnd() < 0.5) c.mix = pick([0, 1, R(0, 1), R(-1, 2)]);
            if (rnd() < 0.3) c.loop = true;
            if (rnd() < 0.65) {
              Object.assign(c, { bone: pick(['dial', 'dial2', 'b2']), property: pick([...TRANSFORM_PROPERTIES]), scale: pick([R(0.001, 0.05), R(-0.05, -0.001), R(0.1, 1)]) });
              if (rnd() < 0.5) c.local = true;
              if (rnd() < 0.6) c.from = R(-50, 50);
              if (rnd() < 0.6) c.to = R(0, 1);
            } else if (rnd() < 0.8) c.time = R(-0.5, 3);
            constraints.push(c);
          }
          if (rnd() < 0.5) constraints.splice(Math.floor(rnd() * (constraints.length + 1)), 0, { type: 'transform', name: 'tr', bones: [pick(['b2', 'b4', 'dial'])], source: 'b5', properties: { [pick([...TRANSFORM_PROPERTIES])]: { to: { [pick([...TRANSFORM_PROPERTIES])]: {} } } }, ...(rnd() < 0.5 ? { localTarget: true } : {}) });
          if (rnd() < 0.3) constraints.splice(Math.floor(rnd() * (constraints.length + 1)), 0, { type: 'ik', name: 'ik', bones: ['b3'], target: 'dial2', mix: R(0, 1) });
          if (rnd() < 0.3) constraints.splice(Math.floor(rnd() * (constraints.length + 1)), 0, { type: 'physics', name: 'ph', bone: pick(['b1', 'b2']), rotate: 1, x: 1 });
          const sample: SliderAnim = { bones: { ...animBones(2), dial: { rotate: boneKeys('rotate', 3, 0), translate: boneKeys('translate', 2, 0) } }, slots: animSlots(2) };
          const keyed: Keyed = {};
          for (const c of constraints) {
            if (c.type !== 'slider' || rnd() < 0.5) continue;
            const tls: Keyed[string] = {};
            if (rnd() < 0.7) tls.time = [{ time: 0, value: R(-0.2, 2) }, { time: 1, ...(rnd() < 0.7 ? { value: R(0, 2) } : {}) }];
            if (rnd() < 0.7) tls.mix = [{ time: R(0, 0.5), value: R(0, 1) }, { time: 1.2, ...(rnd() < 0.7 ? { value: R(-0.5, 1.5) } : {}) }];
            if (Object.keys(tls).length > 0) keyed[c.name as string] = tls;
          }
          if (Object.keys(keyed).length > 0) sample.slider = keyed;
          anims.a = sample;
          const pair = sliderPair(bones, slots, constraints, anims);
        return { pair, options: { phase: pick(['grid', 'irr', 'off']), samples: 6, skin: 'all', physics: 'none', dt: null } };
      };
    })();
    const cq06Pairs = Array.from({ length: 300 }, () => cq06());
    const cq06Drift = drewTheSame(cqModels, cq06Pairs.map((p) => p.pair.model), 'CQ06');
    if (cq06Drift !== null) probes.push(cq06Drift);
    let cq06Exact = 0;
    let keyedRed = 0;
    let ulpRed = 0;
    cq06Pairs.forEach(({ pair, options }, i) => {
      const r = sliderExact(pair, options);
      if (r.exact) cq06Exact++;
      else if (probes.length < 3) probes.push(`CQ06 rig ${i}: ${r.first}`);
      if (i < PLANT_PREFIX * 2) {
        if (!sliderExact(pair, options, sliderAsKeyed(pair, { ...options, raw: true })).exact) keyedRed++;
        if (i < PLANT_PREFIX && !sliderExact(pair, options, MIX_ULP).exact) ulpRed++;
      }
    });
    read.push(`CQ06 ${cq06Exact} of 300 (issue #991's time and mix as keyed, planted, red on ${keyedRed} of the first ${PLANT_PREFIX * 2}; every mix one ulp out red on ${ulpRed} of the first ${PLANT_PREFIX})`);
    if (cq06Exact !== 300) probes.push(`CQ06: ${cq06Exact} of 300 bit-exact`);
    if (keyedRed === 0) probes.push('CQ06: issue #991\'s reading planted back turned no rig red');
    if (ulpRed === 0) probes.push('CQ06: every mix moved one ulp turned no rig red');
    // CQ02's generator, from its seed: physics under Physics.none among ik and transform.
    {
      const rnd = seededRandom(93802);
      const R = within(rnd);
      const pick = pickOf(rnd);
      const models: string[] = [];
      let exact = 0;
      let red = 0;
      for (let i = 0; i < 240; i++) {
        const bones: Obj[] = [{ name: 'root' }];
        for (let k = 1; k <= 7; k++) {
          const b: Obj = { name: `b${k}`, parent: k === 1 ? 'root' : pick(bones.map((x) => x.name as string)), x: R(-40, 40), y: R(-40, 40), rotation: R(-180, 180), length: R(5, 60) };
          if (rnd() < 0.25) b.inherit = pick(MODES5.slice(1));
          bones.push(rnd() < 0.5 ? skewed(rnd, b) : b);
        }
        const parentOf = new Map(bones.map((b) => [b.name as string, b.parent as string | undefined]));
        const below = (top: string, n: string): boolean => {
          for (let at = parentOf.get(n); at !== undefined; at = parentOf.get(at)) if (at === top) return true;
          return false;
        };
        const names = bones.slice(1).map((b) => b.name as string);
        bones.push(...amplify('b1'), ...amplify(names[names.length - 1]));
        const constraints: Obj[] = [];
        const physics: Keyed = {};
        for (let k = 0, n = 2 + Math.floor(rnd() * 4); k < n; k++) {
          const kind = k === 0 ? 'physics' : pick(['physics', 'physics', 'ik', 'transform']);
          if (kind === 'physics') {
            const c: Obj = { type: 'physics', name: `k${k}`, bone: pick(names) };
            for (const f of ['x', 'y', 'rotate', 'scaleX', 'shearX']) if (rnd() < 0.6) c[f] = pick([1, R(0, 2), R(-1, 1)]);
            for (const f of ['limit', 'fps', 'inertia', 'strength', 'damping', 'mass', 'wind', 'gravity', 'mix']) if (rnd() < 0.4) c[f] = f === 'fps' ? pick([30, 60, 120]) : f === 'mass' ? R(0.1, 3) : R(-2, 200);
            for (const f of ['inertiaGlobal', 'windGlobal', 'mixGlobal']) if (rnd() < 0.3) c[f] = true;
            constraints.push(c);
            if (rnd() < 0.5) physics[c.name as string] = { mix: [{ time: 0, value: R(0, 1) }, { time: 0.8, value: 1 }], wind: [{ time: 0.3, value: R(-5, 5) }], reset: [{ time: 0.4 }] };
          } else if (kind === 'ik') {
            const b = pick(names);
            const targets = names.filter((n) => n !== b && !below(b, n));
            if (targets.length > 0) constraints.push({ type: 'ik', name: `k${k}`, bones: [b], target: pick(targets), mix: pick([1, R(0, 1)]) });
          } else {
            const b = pick(names);
            const sources = names.filter((n) => n !== b && !below(b, n));
            if (sources.length > 0) constraints.push({ type: 'transform', name: `k${k}`, bones: [b], source: pick(sources), properties: { [pick([...TRANSFORM_PROPERTIES])]: { to: { [pick([...TRANSFORM_PROPERTIES])]: {} } } }, ...(rnd() < 0.4 ? { localTarget: true } : {}) });
          }
        }
        const swing: Keyed = { [pick(names)]: { rotate: [{ time: 0, value: R(-90, 90) }, { time: 1, value: R(-90, 90) }] }, [pick(names)]: { translate: [{ time: 0.2, x: R(-30, 30), y: R(-30, 30) }, { time: 0.9, x: 0, y: 0 }] } };
        const pair = sliderPair(bones, [], constraints, { a: { bones: swing, ...(Object.keys(physics).length > 0 ? { physics } : {}) } });
        models.push(pair.model);
        const r = sliderExact(pair, SIX_IRR);
        if (r.exact) exact++;
        else if (probes.length < 3) probes.push(`CQ02 rig ${i}: ${r.first}`);
        if (i < PLANT_PREFIX && !sliderExact(pair, SIX_IRR, MIX_ULP).exact) red++;
      }
      const drift = drewTheSame(cqModels, models, 'CQ02');
      if (drift !== null) probes.push(drift);
      read.push(`CQ02 ${exact} of 240 (every mix one ulp out red on ${red} of the first ${PLANT_PREFIX})`);
      if (exact !== 240) probes.push(`CQ02: ${exact} of 240 bit-exact`);
      if (red === 0) probes.push('CQ02: every mix moved one ulp turned no rig red');
    }
    // The typed rigs: CQ03's dials, CQ04's settings, CQ05's slot settings and CQ07's keyed timelines, each as its control writes it.
    const typed: Array<[string, { spine: string; model: string }, OracleOptions]> = [];
    const cq03 = (slider: Obj, dial: Obj): { spine: string; model: string } => sliderPair([{ name: 'root' }, { name: 'g', parent: 'root', rotation: 30, scaleX: 2 }, { name: 'd', parent: 'g', ...dial }, { name: 'p', parent: 'root' }], [], [{ type: 'slider', name: 'sl', animation: 's', bone: 'd', ...slider }], { s: { bones: { p: { translatex: [{ time: 0, value: 0 }, { time: 2, value: 200 }] } } } });
    for (const [slider, dial] of [
      [{ property: 'rotate', local: true, scale: 0.01 }, { rotation: 10 }], [{ property: 'rotate', local: true, from: 5, to: 0.2, scale: 0.01 }, { rotation: 10 }],
      [{ property: 'rotate', local: true, scale: 0.01 }, { rotation: -50 }], [{ property: 'rotate', local: true, scale: 0.02, loop: true }, { rotation: 150 }],
      [{ property: 'rotate', local: true, scale: 0.01, loop: true }, { rotation: -50 }], [{ property: 'rotate', scale: 0.01 }, { rotation: 10 }],
      [{ property: 'rotate', scale: 0.001 }, { rotation: -50 }], [{ property: 'x', local: true, scale: 0.1 }, { x: 7 }], [{ property: 'x', scale: 0.01 }, { x: 7 }],
      [{ property: 'y', scale: 0.01 }, { x: 7 }], [{ property: 'scaleX', local: true }, { scaleX: 1.5 }], [{ property: 'scaleY' }, { scaleY: 1.5 }],
      [{ property: 'shearY', local: true, scale: 0.01 }, { shearY: 20 }], [{ property: 'x', local: true, scale: 0.1, time: 1.5 }, { x: 7 }],
    ] as Array<[Obj, Obj]>) typed.push(['CQ03', cq03(slider, dial), ONE_SAMPLE]);
    // CQ03's looping dials over a zero-length animation: the one set of rigs its control does not keep, so the only ones not held to a kept model.
    for (const slider of [{ bone: 'd', property: 'x', local: true, loop: true }, { bone: 'd', property: 'x', local: true }, { time: 0.5, loop: true }]) typed.push(['CQ03 zero-length', sliderPair([{ name: 'root' }, { name: 'd', parent: 'root', x: 3 }, { name: 'p', parent: 'root', rotation: 20 }], [], [{ type: 'slider', name: 'sl', animation: 'z', ...slider }], { z: { bones: { p: { rotate: [{ time: 0, value: 45 }] } } } }), ONE_SAMPLE]);
    const PROPS6 = ['rotate', 'x', 'y', 'scaleX', 'scaleY', 'shearY'] as const;
    for (const slider of [{ time: 0.5 }, { time: 0.5, mix: 0.5 }, { time: 0.5, mix: -0.5 }, { time: 0.5, additive: true }, { time: 0.5, additive: true, mix: 0.5 }, { time: 0.9, mix: 0.3 }, { time: -0.2 }, { time: 0.5, mix: 0 }] as Obj[]) {
      const bones: Obj[] = [{ name: 'root' }, { name: 'p', parent: 'root', rotation: 20, x: 3, y: 4, scaleX: 2, scaleY: 0.5, shearX: 5, shearY: 7 }, ...PROPS6.map((p) => ({ name: `r_${p}`, parent: 'root' }))];
      const readers: Obj[] = PROPS6.map((p) => ({ type: 'transform', name: `r_${p}`, bones: [`r_${p}`], source: 'p', localSource: true, localTarget: true, properties: { [p]: { to: { x: {} } } } }));
      typed.push(['CQ04', sliderPair(bones, [], [{ type: 'slider', name: 'sl', animation: 's', ...slider }, ...readers], {
        s: { bones: { p: { rotate: [{ time: 0, value: 0 }, { time: 1, value: 300 }], translate: [{ time: 0, x: 0, y: 0 }, { time: 1, x: 100, y: 50 }], scale: [{ time: 0, x: 1, y: 1 }, { time: 1, x: 5, y: -3 }], shear: [{ time: 0, x: 0, y: 0 }, { time: 1, x: 40, y: 80 }] } } },
        a: { bones: { p: { rotate: [{ time: 0, value: 30 }], translate: [{ time: 0, x: 10, y: -10 }], scale: [{ time: 0, x: 3, y: -2 }], shear: [{ time: 0, x: 11, y: 13 }] } } },
      }), ONE_SAMPLE]);
    }
    const cq05 = (slider: Obj, keys: Keyed[string]): { spine: string; model: string } => sliderPair([{ name: 'root' }], [{ name: 's', bone: 'root', attachment: 'r', color: '80406020', dark: '102030' }], [{ type: 'slider', name: 'sl', animation: 'x', ...slider }], {
      x: { slots: { s: keys } },
      a: { slots: { s: { rgba2: [{ time: 0, light: 'ff0000ff', dark: '00ff00' }], attachment: [{ time: 0, name: 'u' }] } } },
    });
    const twoColour = { rgba2: [{ time: 0, light: '00000000', dark: '000000' }, { time: 1, light: 'ffffffff', dark: 'ffffff' }], attachment: [{ time: 0.4, name: 'q' }] };
    for (const slider of [{ time: 0.5 }, { time: 0.5, mix: 0.5 }, { time: 0.5, mix: 0.5, additive: true }, { time: 0.5, mix: -1 }, { time: 0.5, mix: 2 }, { time: 0.5, mix: 0.01 }, { time: 0.2, mix: 0.5 }, { time: 0.5, mix: 0 }] as Obj[]) typed.push(['CQ05', cq05(slider, twoColour), ONE_SAMPLE]);
    for (const keys of [{ rgb: [{ time: 0.3, color: '00ff00' }], alpha: [{ time: 0.3, value: 0.9 }] }, { rgb2: [{ time: 0.3, light: '00ff00', dark: '0000ff' }], attachment: [{ time: 0.3, name: null }] }] as Keyed[string][]) {
      for (const time of [0.1, 0.5]) typed.push(['CQ05', cq05({ time, mix: 0.5 }, keys), ONE_SAMPLE]);
    }
    {
      const bones: Obj[] = [{ name: 'root' }, { name: 'p', parent: 'root', rotation: 20, x: 5 }, ...amplify('p')];
      const slots: Obj[] = [{ name: 's', bone: 'p', attachment: 'r', color: '80808080' }];
      const constraints: Obj[] = [{ type: 'slider', name: 'free', animation: 'x', time: 0.25, mix: 0.8 }, { type: 'slider', name: 'dial', animation: 'x', bone: 'p', property: 'x', local: true, scale: 0.1, additive: true }];
      const x: SliderAnim = { bones: { p: { rotate: [{ time: 0, value: 0 }, { time: 2, value: 180, curve: 'stepped' }, { time: 2.5, value: 190 }], translatey: [{ time: 0.5, value: 10 }, { time: 1.5, value: -10 }] } }, slots: { s: { rgba: [{ time: 0, color: 'ff000000' }, { time: 2, color: '00ff00ff' }] } } };
      const keys: Keyed = {
        free: { time: [{ time: 0.3, value: 0.1, curve: [0.5, 1.9, 0.8, 0.4] }, { time: 1.1, value: 2.2, curve: 'stepped' }, { time: 1.6 }], mix: [{ time: 0.2, value: 0.3 }, { time: 1.4, curve: [1.5, -0.3, 1.7, 1.2] }, { time: 1.9, value: 0.55555 }] },
        dial: { time: [{ time: 0, value: 2 }], mix: [{ time: 0.7, value: 0.25 }, { time: 1.3 }] },
      };
      typed.push(['CQ07', sliderPair(bones, slots, constraints, { x, a: { bones: { root: { rotate: [{ time: 0, value: 0 }, { time: 2.2, value: 0 }] } }, slider: keys } }), DENSE]);
    }
    const missing = typed.filter(([what, pair]) => what !== 'CQ03 zero-length' && !cqModels.includes(pair.model)).map(([what]) => what);
    if (missing.length > 0) probes.push(`${missing.length} typed rig(s) are none their control wrote (${[...new Set(missing)].join(', ')}) — the copy has drifted`);
    const byControl = new Map<string, [number, number]>();
    let typedRed = 0;
    for (const [what, pair, options] of typed) {
      const r = sliderExact(pair, options);
      const tally = byControl.get(what) ?? [0, 0];
      tally[1]++;
      if (r.exact) tally[0]++;
      else if (probes.length < 3) probes.push(`${what}: ${r.first}`);
      byControl.set(what, tally);
      if (!sliderExact(pair, options, MIX_ULP).exact) typedRed++;
    }
    for (const [what, [exact, n]] of byControl) {
      read.push(`${what} ${exact} of ${n}`);
      if (exact !== n) probes.push(`${what}: ${exact} of ${n} bit-exact`);
    }
    if (typedRed === 0) probes.push('the typed rigs: every mix moved one ulp turned none red');
    const ok = probes.length === 0;
    say(
      'CR11_THE_SLIDER_POPULATIONS_AND_THE_SLIDER_CONTROLS_TYPED_RIGS_READ_BIT_EXACT_THROUGH_THE_RAW_DUMP',
      ok,
      probeDetail(ok, probes, `each control's rigs, seed and samples, both dumpers under --raw at tolerance 0, bones, slots and region vertices: ${read.join(', ')}; every mix one ulp out red on ${typedRed} of the ${typed.length} typed rigs`),
      'issue #993: CQ06 compares on the r6 grid, where issue #991\'s 1–2 ulp mix cannot show, and read 300 of 300 through it; the census read every slider population bit-exact under --raw on the tree #991 left, so each is held there now',
    );
  }

  // --- CR12: a slider population keying mix on 85 % and time on 70 % of bone-less sliders reads bit-exact through --raw, and issue #991's reading planted back is red --
  unit('CR12', () => {
    const probes: string[] = [];
    // Issue #991's scratch generator, brought in: one or two sliders, each a looped dial, an unlooped dial, a bone-less slider or a looped
    // bone-less one; every numeric bone timeline kind in their animations; the sample animation keying the dial and each slider's mix on
    // 85 % of sliders, time on 70 % of the bone-less and 20 % of the dials. #991 drew one seed per rig (99101 on); here the 400 rigs
    // are drawn in turn from the one generator of seed 99101. That is how it landed: nine of those per-rig seeds (99141 the first) were
    // drawn fewer than RG02's 4,096 reference draws and RG02 read them as a false mismatch; since issue #998 RG02 draws every seed and its
    // twin over the larger of its reach and 4,096, so per-rig seeds would no longer trip it, and the single stream is kept as landed.
    const KINDS = ['rotate', 'translate', 'translatex', 'translatey', 'scale', 'scalex', 'scaley', 'shear', 'shearx', 'sheary'];
    const stream = seededRandom(99101);
    const rig = (): { pair: { spine: string; model: string }; options: OracleOptions; tags: string[] } => {
      const rnd = stream;
      const R = within(rnd);
      const pick = pickOf(rnd);
      const bones: Obj[] = [{ name: 'root' }, { name: 'g', parent: 'root', rotation: R(-180, 180), scaleX: R(0.5, 2) * pick([1, -1]), shearY: R(-20, 20) }];
      for (let k = 1; k <= 5; k++) {
        const b: Obj = { name: `b${k}`, parent: pick(['g', ...bones.slice(2).map((x) => x.name as string)]), x: R(-40, 40), y: R(-40, 40), rotation: R(-180, 180), length: R(5, 50) };
        bones.push(rnd() < 0.5 ? skewed(rnd, b) : b);
      }
      bones.push({ name: 'dial', parent: 'g', x: R(-20, 20), rotation: R(-100, 100), scaleX: R(0.2, 2), scaleY: R(0.2, 2), shearY: R(-20, 20) });
      bones.push(...amplify('b1'), ...amplify('b3'), ...amplify('b5'));
      const keys = (kind: string): Obj[] => {
        const out: Obj[] = [];
        let t = rnd() < 0.3 ? R(0.05, 0.6) : 0;
        const n = 1 + Math.floor(rnd() * 4);
        const two = kind === 'translate' || kind === 'shear' || kind === 'scale';
        for (let i = 0; i < n; i++) {
          const k: Obj = { time: Math.round(t * 1000) / 1000 };
          if (two) Object.assign(k, kind === 'scale' ? { x: R(-2, 2.5), y: R(-2, 2.5) } : { x: R(-40, 40), y: R(-40, 40) });
          else k.value = kind.startsWith('scale') ? R(-2, 2.5) : kind === 'rotate' ? R(-200, 200) : R(-40, 40);
          if (i < n - 1 && rnd() < 0.35) k.curve = rnd() < 0.3 ? 'stepped' : Array.from({ length: (two ? 2 : 1) * 4 }, (_v, j) => (j % 2 === 0 ? Math.round((t + 0.1) * 1000) / 1000 : R(-50, 50)));
          out.push(k);
          t += R(0.1, 0.6);
        }
        return out;
      };
      const tags: string[] = [];
      const constraints: Obj[] = [];
      const anims: Record<string, SliderAnim> = {};
      for (let s = 0, nsl = 1 + Math.floor(rnd() * 2); s < nsl; s++) {
        const ab: Keyed = {};
        for (let j = 0, n = 1 + Math.floor(rnd() * 3); j < n; j++) {
          const b = pick(['b1', 'b2', 'b3', 'b4', 'b5']);
          ab[b] = { ...(ab[b] ?? {}), [pick(KINDS)]: keys('') };
        }
        // The generator drew each timeline's keys once before its kind was known and again after; both draws are kept, as #991's generator made them.
        for (const b of Object.keys(ab)) for (const k of Object.keys(ab[b])) ab[b][k] = keys(k);
        anims[`sa${s}`] = { bones: ab };
        const c: Obj = { type: 'slider', name: `sl${s}`, animation: `sa${s}` };
        const shape = pick(['loopdial', 'loopdial', 'dial', 'free', 'loopfree']);
        tags.push(shape);
        if (shape === 'loopdial' || shape === 'loopfree') c.loop = true;
        if (rnd() < 0.3) c.additive = true;
        if (rnd() < 0.6) c.mix = pick([1, 0, R(0, 1), R(-1, 2), R(0, 1)]);
        if (shape.endsWith('dial')) {
          Object.assign(c, { bone: 'dial', property: pick([...TRANSFORM_PROPERTIES]), scale: pick([R(0.001, 0.05), R(-0.05, -0.001), R(0.1, 1)]) });
          if (rnd() < 0.4) c.local = true;
          if (rnd() < 0.5) c.from = R(-50, 50);
          if (rnd() < 0.6) c.to = R(0, 1);
        } else if (rnd() < 0.8) c.time = R(-0.5, 3);
        constraints.push(c);
      }
      const sample: SliderAnim = { bones: { dial: { rotate: keys('rotate'), ...(rnd() < 0.5 ? { scalex: keys('scalex') } : {}) } } };
      const slider: Keyed = {};
      for (const c of constraints) {
        const tls: Keyed[string] = {};
        const onDial = c.bone !== undefined;
        const mixKeyed = rnd() < 0.85;
        const timeKeyed = !onDial ? rnd() < 0.7 : rnd() < 0.2;
        const k2 = (lo: number, hi: number): Obj[] => {
          const t0 = R(0, 0.5);
          const ks: Obj[] = [{ time: t0, value: R(lo, hi) }];
          const cv = rnd();
          if (cv < 0.3) ks[0].curve = [Math.round((t0 + 0.1) * 1000) / 1000, R(-1, 2), 0.9, R(-1, 2)];
          else if (cv < 0.4) ks[0].curve = 'stepped';
          ks.push({ time: 1.2, ...(rnd() < 0.8 ? { value: R(lo, hi) } : {}) });
          if (rnd() < 0.3) ks.push({ time: 1.7, value: R(lo, hi) });
          return ks;
        };
        if (mixKeyed) {
          tls.mix = k2(-0.5, 1.5);
          tags.push('mixkey');
        }
        if (timeKeyed) {
          tls.time = k2(-0.2, 2.5);
          tags.push(onDial ? 'timekey-ignored' : 'timekey');
        }
        if (Object.keys(tls).length > 0) slider[c.name as string] = tls;
      }
      if (Object.keys(slider).length > 0) sample.slider = slider;
      anims.a = sample;
      const pair = sliderPair(bones, [{ name: 's0', bone: 'b1', attachment: 'q' }], constraints, anims);
      return { pair, options: { phase: pick(['irr', 'irr', 'off', 'grid']), samples: 8, skin: 'all', physics: 'none', dt: null, raw: true }, tags };
    };
    const N = 400;
    let exact = 0;
    let red = 0;
    let keyedRigs = 0;
    const byTag = new Map<string, [number, number]>();
    for (let i = 0; i < N; i++) {
      const { pair, options, tags } = rig();
      const r = sliderExact(pair, options);
      if (r.exact) exact++;
      else if (probes.length < 3) probes.push(`rig ${i}: ${r.first}`);
      for (const t of new Set(tags)) {
        const tally = byTag.get(t) ?? [0, 0];
        tally[1]++;
        byTag.set(t, tally);
      }
      if (!tags.includes('mixkey') && !tags.includes('timekey')) continue;
      keyedRigs++;
      const planted = sliderExact(pair, options, sliderAsKeyed(pair, options));
      if (!planted.exact) {
        red++;
        for (const t of new Set(tags)) (byTag.get(t) as [number, number])[0]++;
      }
    }
    if (exact !== N) probes.push(`${exact} of ${N} bit-exact`);
    if (red === 0) probes.push('issue #991\'s time and mix as keyed, planted, turned no rig red');
    const tagLine = [...byTag.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([t, [r, n]]) => `${t} ${r} of ${n}`).join(', ');
    const ok = probes.length === 0;
    say(
      'CR12_A_SLIDER_POPULATION_KEYING_MIX_AND_TIME_READS_BIT_EXACT_THROUGH_THE_RAW_DUMP_AND_ISSUE_991S_READING_IS_RED',
      ok,
      probeDetail(ok, probes, `${exact} of ${N} rigs drawn in turn from seed 99101, bit-exact under --raw at tolerance 0 at 8 irrational, offset or grid samples, on setup and sampled bones, slots and region vertices — one or two sliders each, looped and unlooped dials on every property and bone-less sliders, every numeric bone timeline kind, mix and time keyed; issue #991's time and mix as keyed, planted, red on ${red} of the ${keyedRigs} rigs keying either (red of rigs, by shape and key: ${tagLine})`),
      'issue #993 ask 4: the population issue #991 was closed on, brought into the tree — richer than CQ06\'s (mix keyed on 85 % of sliders, time on 70 % of the bone-less), the rigs where #991\'s rule is about one in three',
    );
  });
}
