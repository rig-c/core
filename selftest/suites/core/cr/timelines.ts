import { probeDetail } from '../../../support/report.ts';
import { seededRandom } from '../../../support/seeded-draws.ts';
import { type OracleOptions } from '../../../../tools/pose_oracle.ts';
import { type TimelinePlant } from '../../../../src/core/animation.ts';
import { deformAt, SEQUENCE_MODES as CORE_SEQUENCE_MODES, sequenceFrameAt } from '../../../../src/core/deform.ts';
import { drawOrderAt } from '../../../../src/core/draw_order.ts';
import { type runCc } from '../cc.ts';
import { type Obj, type StepAnim, type RAtt, type Keyed, type CoreContext } from '../context.ts';
import { type runCk } from '../ck.ts';
import { type runCd } from '../cd.ts';
import { type runClAfterCorpus } from '../cl.ts';
import { type runCq } from '../cq.ts';
import { type runCp } from '../cp.ts';
import { drewTheSame, ulpOut, MIX_ULP, pathExact, PLANT_PREFIX } from './probes.ts';

export function runTimelines(
  { ONE_SAMPLE, constraintCompare, within, constraintPair, pickOf, amplify, probeModels }: ReturnType<typeof runCc>,
  { parent, say }: CoreContext,
  { someComponents, settingValue, stepPair, stepOptions, STEP_DTS, stepCompare, ckModels, plantedRecord, oneStepProbe }: ReturnType<typeof runCk>,
  { dec5, FORTY_IRR, remainderPair, remainderCompare, blocksSkipped, randomMesh, randomDeformKeys, deformLengthOf, cdModels }: ReturnType<typeof runCd>,
  { DENSE, GRID9 }: ReturnType<typeof runClAfterCorpus>,
  { posedSkips }: ReturnType<typeof runCq>,
  { walkPair, pathLengthsOf, mix32, pathPoints }: ReturnType<typeof runCp>,
): void {
  // --- CR14: the ik and transform timelines at a sample and CK07's stepped physics population read bit-exact through --raw --
  if (parent) {
    const probes: string[] = [];
    const read: string[] = [];
    // CC08's keyed skeleton, at its 200 dense samples and at the grid.
    {
      const bones: Obj[] = [
        { name: 'root' }, { name: 'hip', parent: 'root', x: 10, y: 40, rotation: 5 },
        { name: 'thigh', parent: 'hip', rotation: -80, length: 40.12345, scaleX: 1.01 }, { name: 'shin', parent: 'thigh', x: 40.12345, y: 2.5, length: 38.54321 }, { name: 'foot', parent: 'root', x: 30, y: -20 },
        { name: 'arm', parent: 'hip', x: 5, y: 10, rotation: 30, length: 25.33333 }, { name: 'hand', parent: 'root', x: -30, y: 70 },
        { name: 'aim', parent: 'root', x: 12.34567, y: 5.4321, rotation: 33.33333 }, { name: 'head', parent: 'hip', x: 3, y: 30, rotation: 90 },
        ...amplify('thigh'), ...amplify('shin'), ...amplify('head'),
      ];
      const constraints: Obj[] = [
        { type: 'ik', name: 'leg', bones: ['thigh', 'shin'], target: 'foot', bendPositive: false, softness: 4.444 },
        { type: 'ik', name: 'reach', bones: ['arm'], target: 'hand', mix: 0.3, compress: true, scaleY: 'volume' },
        { type: 'transform', name: 'look', bones: ['head'], source: 'aim', properties: { rotate: { to: { rotate: {} } }, x: { to: { x: {}, y: { scale: 0.5 } } }, scaleX: { to: { scaleX: {} } } }, mixRotate: 0, mixX: 0, mixScaleX: 0 },
      ];
      const keys = {
        ik: {
          leg: [
            { time: 0.4, mix: 0.2, softness: 1.23457, bendPositive: false, curve: [0.6, 0.93333, 0.8, 1.1, 0.5, 20.12345, 0.9, 3.3] },
            { time: 1.2, mix: 1, softness: 12.34567, bendPositive: true, stretch: true, curve: 'stepped' },
            { time: 1.6, softness: 0.5, bendPositive: false },
            { time: 2.0, mix: 0.55555, softness: 30, compress: true },
          ],
          reach: [{ time: 0, mix: 0.1, compress: true, curve: [0.3, 0.9, 0.7, 0.2, 0.3, 0, 0.7, 0] }, { time: 1, mix: 0.95, stretch: true }, { time: 2.2, mix: 0.4 }],
        },
        transform: {
          look: [
            { time: 0.3 },
            { time: 0.9, mixRotate: 0.5, mixX: 0.33333, curve: [1.0, 0.7, 1.2, 0.1, 1.0, 0.1, 1.2, 0.9, 1.0, 0.2, 1.2, 0.8, 1.0, 0.4, 1.2, 0.6, 1.0, 0.6, 1.2, 0.3, 1.0, 1.5, 1.2, -0.5] },
            { time: 1.5, mixRotate: 1, mixX: 1, mixY: 0, mixScaleX: 2, mixScaleY: 0, mixShearY: 1 },
            { time: 2.4, mixRotate: 0.25 },
          ],
        },
      };
      const pair = constraintPair(bones, constraints, { ...keys, bones: { root: { rotate: [{ time: 0, value: 0 }, { time: 2.4, value: 0 }] } } });
      if (!probeModels.includes(pair.model)) probes.push('CC08: the typed skeleton is none its control wrote — the copy has drifted');
      let exact = 0;
      let red = 0;
      for (const options of [{ ...DENSE, raw: true }, { ...GRID9, raw: true }]) {
        const c = constraintCompare(pair, options);
        if (c.identical) exact++;
        else probes.push(`CC08 at ${options.phase} ${options.samples}: ${c.first}`);
        if (!constraintCompare(pair, options, MIX_ULP).identical) red++;
      }
      read.push(`CC08 ${exact} of 2 samplings (200 dense and the grid; every mix one ulp out red on ${red})`);
      if (red === 0) probes.push('CC08: every mix moved one ulp turned neither sampling red');
    }
    // CK07's generator, from its seed: physics stepped among ik and transform.
    {
      const rnd = seededRandom(95631);
      const R = within(rnd);
      const pick = pickOf(rnd);
      const N = 150;
      const models: string[] = [];
      let exact = 0;
      let red = 0;
      for (let i = 0; i < N; i++) {
        const bones: Obj[] = [{ name: 'root' }];
        for (let j = 1; j <= 6; j++) {
          const b: Obj = { name: `b${j}`, parent: j === 1 ? 'root' : pick(bones.map((x) => x.name as string)), x: R(-40, 40), y: R(-40, 40), rotation: R(-180, 180), length: R(5, 60) };
          if (rnd() < 0.3) Object.assign(b, { scaleX: pick([1, -1]) * R(0.3, 2), scaleY: pick([1, -1]) * R(0.3, 2), shearX: R(-30, 30), shearY: R(-30, 30) });
          if (rnd() < 0.2) b.inherit = 'onlyTranslation';
          bones.push(b);
        }
        const names = bones.slice(1).map((b) => b.name as string);
        bones.push(...amplify(names[names.length - 1]), ...amplify(names[2]));
        const parentOf = new Map(bones.map((b) => [b.name as string, b.parent as string | undefined]));
        const below = (top: string, n: string): boolean => {
          for (let at = parentOf.get(n); at !== undefined; at = parentOf.get(at)) if (at === top) return true;
          return false;
        };
        const constraints: Obj[] = [];
        const physics: Keyed = {};
        for (let k = 0, n = 1 + Math.floor(rnd() * 5); k < n; k++) {
          const kind = k === 0 ? 'physics' : pick(['physics', 'physics', 'ik', 'transform']);
          if (kind === 'physics') {
            const c: Obj = { type: 'physics', name: `k${k}`, bone: pick(names), ...someComponents(rnd) };
            for (const f of ['inertia', 'strength', 'damping', 'mass', 'wind', 'gravity', 'mix', 'limit', 'fps']) if (rnd() < 0.4) c[f] = settingValue(rnd, f);
            for (const f of ['inertia', 'strength', 'damping', 'mass', 'wind', 'gravity', 'mix']) if (rnd() < 0.3) c[`${f}Global`] = true;
            if (rnd() < 0.1) c.skin = true;
            constraints.push(c);
            if (rnd() < 0.6) {
              const tl: Record<string, Obj[]> = {};
              for (const f of ['inertia', 'strength', 'damping', 'mass', 'wind', 'gravity', 'mix', 'reset']) if (rnd() < 0.3) tl[f] = f === 'reset' ? [{ time: R(0.05, 0.95) }] : [{ time: R(0, 0.4), value: settingValue(rnd, f), ...(rnd() < 0.3 ? { curve: 'stepped' } : {}) }, { time: R(0.5, 1), value: settingValue(rnd, f) }];
              if (Object.keys(tl).length > 0) physics[c.name as string] = tl;
            }
          } else if (kind === 'ik') {
            const b = pick(names);
            const targets = names.filter((n) => n !== b && !below(b, n));
            if (targets.length > 0) constraints.push({ type: 'ik', name: `k${k}`, bones: [b], target: pick(targets), mix: pick([1, R(0, 1)]) });
          } else {
            const b = pick(names);
            const sources = names.filter((n) => n !== b && !below(b, n));
            if (sources.length > 0) constraints.push({ type: 'transform', name: `k${k}`, bones: [b], source: pick(sources), properties: { rotate: { to: { rotate: {} } } }, ...(rnd() < 0.4 ? { localTarget: true } : {}) });
          }
        }
        if (rnd() < 0.5) physics[''] = { [pick(['inertia', 'strength', 'damping', 'wind', 'gravity', 'mix'])]: [{ time: R(0, 0.4), value: R(0.1, 1) }, { time: R(0.5, 1), value: R(0.1, 1) }] };
        const anims: Record<string, StepAnim> = {
          a: { bones: { [pick(names)]: { rotate: [{ time: 0, value: R(-90, 90) }, { time: 1, value: R(-90, 90) }] }, [pick(names)]: { translate: [{ time: 0, x: R(-30, 30), y: R(-30, 30) }, { time: R(0.2, 0.8), x: R(-30, 30), y: R(-30, 30) }, { time: 1, x: 0, y: 0 }] } }, ...(Object.keys(physics).length > 0 ? { physics } : {}) },
          b: { bones: { [pick(names)]: { translate: [{ time: 0, x: 0, y: 0 }, { time: 0.5, x: R(-50, 50), y: R(-50, 50) }] } } },
        };
        const pair = stepPair(bones, constraints, anims);
        models.push(pair.model);
        const options: OracleOptions = { ...stepOptions(pick([...STEP_DTS, R(0.005, 0.05)]), 9, pick(['grid', 'irr'])), raw: true };
        const c = stepCompare(pair, options);
        if (c.identical && posedSkips(c).length === 0) exact++;
        else if (probes.length < 3) probes.push(`CK07 rig ${i}: ${posedSkips(c).join('; ') || c.first}`);
        if (i < PLANT_PREFIX && !stepCompare(pair, options, MIX_ULP).identical) red++;
      }
      const drift = drewTheSame(ckModels, models, 'CK07');
      if (drift !== null) probes.push(drift);
      read.push(`CK07 ${exact} of ${N} stepped (every mix one ulp out red on ${red} of the first ${PLANT_PREFIX})`);
      if (exact !== N) probes.push(`CK07: ${exact} of ${N} bit-exact`);
      if (red === 0) probes.push('CK07: every mix moved one ulp turned no rig red');
    }
    const ok = probes.length === 0;
    say(
      'CR14_THE_IK_AND_TRANSFORM_TIMELINES_AT_A_SAMPLE_AND_THE_STEPPED_PHYSICS_POPULATION_READ_BIT_EXACT_THROUGH_THE_RAW_DUMP',
      ok,
      probeDetail(ok, probes, `each control's rigs, seed and samples, both dumpers under --raw at tolerance 0: ${read.join(', ')}`),
      'issue #993: CC08 and CK07 compare on the r6 grid; CR07 reads a stepped physics population raw, but not CK07\'s (onlyTranslation bones, skin-required constraints, the timeline naming no constraint, a free dt), and the census read both bit-exact',
    );
  }

  // --- CR15: the deform, sequence and draw-order populations and CP05's stated lengths read bit-exact through --raw --
  if (parent) {
    const probes: string[] = [];
    const read: string[] = [];
    /** A deform timeline's array one ulp out on every value — planted, a gap only the raw reading sees. */
    const deformUlp: TimelinePlant = { deform: (vertices, keys, t) => deformAt(vertices, keys, t)?.map(ulpOut) ?? null };
    const run = (what: string, pairs: Array<{ spine: string; model: string; atlas: string }>, options: OracleOptions, plant: TimelinePlant, plantName: string): void => {
      const drift = drewTheSame(cdModels, pairs.slice(0, 3).map((p) => p.model), what);
      if (drift !== null) probes.push(drift);
      let exact = 0;
      let red = 0;
      pairs.forEach((pair, i) => {
        const c = remainderCompare(pair, { ...options, raw: true });
        if (c.identical && blocksSkipped(c).length === 0) exact++;
        else if (probes.length < 3) probes.push(`${what} probe ${i}: ${blocksSkipped(c).join('; ') || c.first}`);
        if (!remainderCompare(pair, { ...options, raw: true }, plant).identical) red++;
      });
      read.push(`${what} ${exact} of ${pairs.length} (${plantName}, planted, red on ${red})`);
      if (exact !== pairs.length) probes.push(`${what}: ${exact} of ${pairs.length} bit-exact`);
      if (red === 0) probes.push(`${what}: ${plantName}, planted, turned none red`);
    };
    // CD03's generator, from its seed: unweighted deforms.
    {
      const rnd = seededRandom(9553);
      const D = dec5(rnd);
      const pairs = Array.from({ length: 40 }, () => {
        const mesh = randomMesh(rnd, 4 + Math.floor(rnd() * 3), false, []);
        return remainderPair({
          bones: [{ name: 'root' }, { name: 'b', parent: 'root', rotation: D(-180, 180), scaleX: D(0.3, 2), scaleY: D(-2, 2), shearX: D(-30, 30), x: D(-20, 20), y: D(-20, 20) }],
          slots: [{ name: 's', bone: 'b', attachment: 'm' }],
          skins: { default: { s: { m: mesh } } },
          anims: { a: { deform: [{ slot: 's', attachment: 'm', keys: randomDeformKeys(rnd, deformLengthOf(mesh)) }] } },
        });
      });
      run('CD03', pairs, FORTY_IRR, deformUlp, 'every deformed value one ulp out');
    }
    // CD04's generator, from its seed: weighted deforms under an animated bone.
    {
      const rnd = seededRandom(9554);
      const D = dec5(rnd);
      const pairs = Array.from({ length: 40 }, () => {
        const bones: Obj[] = [
          { name: 'root' }, { name: 'b0', parent: 'root', rotation: D(-180, 180), scaleX: D(0.3, 2), x: D(-20, 20), y: D(-20, 20) },
          { name: 'b1', parent: 'b0', rotation: D(-180, 180), scaleY: D(-2, 2), shearX: D(-30, 30), x: D(-20, 20) }, { name: 'b2', parent: 'root', rotation: D(-180, 180), x: D(-20, 20) },
        ];
        const mesh = randomMesh(rnd, 3 + Math.floor(rnd() * 3), true, ['b0', 'b1', 'b2']);
        return remainderPair({
          bones, slots: [{ name: 's', bone: 'root', attachment: 'm' }], skins: { default: { s: { m: mesh } } },
          anims: { a: { deform: [{ slot: 's', attachment: 'm', keys: randomDeformKeys(rnd, deformLengthOf(mesh)) }], bones: { b1: { rotate: [{ time: 0, value: 0 }, { time: 2, value: D(-90, 90) }] } } } },
        });
      });
      run('CD04', pairs, FORTY_IRR, deformUlp, 'every deformed value one ulp out');
    }
    // CD08's generator, from its seed: sequences. A frame is an integer, so the raw reading adds the region corners it draws.
    {
      const rnd = seededRandom(9558);
      const pick = pickOf(rnd);
      const pairs = Array.from({ length: 40 }, () => {
        const count = 1 + Math.floor(rnd() * 6);
        const delay = pick([0.1, 0.05, 0.02, 0.04]) * (1 + pick([0, 1e-6, -1e-6, 3e-6, -3e-6, 8e-6, -8e-6, 1.5e-5, -1.5e-5]));
        const keys: Obj[] = [{ time: Math.round(rnd() * 30) / 100, mode: pick(CORE_SEQUENCE_MODES), index: Math.floor(rnd() * count), delay }];
        if (rnd() < 0.5) keys.push({ time: 1 + Math.round(rnd() * 30) / 100, ...(rnd() < 0.5 ? { mode: pick(CORE_SEQUENCE_MODES) } : {}), ...(rnd() < 0.5 ? { index: Math.floor(rnd() * count) } : {}), ...(rnd() < 0.5 ? { delay: pick([0.1, 0.05]) } : {}) });
        const setup = rnd() < 0.5 ? Math.floor(rnd() * count) : undefined;
        return remainderPair({
          bones: [{ name: 'root' }, { name: 'b', parent: 'root', rotation: 25 }],
          slots: [{ name: 's', bone: 'b', attachment: 'r' }],
          skins: { default: { s: { r: { kind: 'region', path: 'seq', frames: count, ...(setup === undefined ? {} : { setup }) } } } },
          anims: { a: { sequence: [{ slot: 's', attachment: 'r', keys }], bones: { root: { rotate: [{ time: 0, value: 0 }, { time: 2, value: 0 }] } } } },
        });
      });
      run('CD08', pairs, { phase: 'grid', samples: 201, skin: 'all', physics: 'none', dt: null }, { sequence: (k, n, t) => {
        const f = sequenceFrameAt(k, n, t);
        return f === null || n < 2 ? f : (f + 1) % n;
      } }, 'the frame shifted one');
    }
    // CD09's generator, from its seed: draw-order keys over three to eight slots.
    {
      const rnd = seededRandom(9559);
      const pairs = Array.from({ length: 40 }, () => {
        const n = 3 + Math.floor(rnd() * 6);
        const slots = Array.from({ length: n }, (_v, k) => ({ name: `s${k}`, bone: 'root', attachment: 'm' }));
        const keys: Array<{ time: number; offsets?: Array<{ slot: string; offset: number }> }> = [];
        let t = Math.round(rnd() * 30) / 100;
        for (let k = 0; k < 1 + Math.floor(rnd() * 4); k++) {
          if (rnd() < 0.2) keys.push({ time: t });
          else {
            const moved = Array.from({ length: n }, (_v, q) => q).sort(() => rnd() - 0.5).slice(0, 1 + Math.floor(rnd() * Math.min(3, n)));
            const landing = Array.from({ length: n }, (_v, q) => q).sort(() => rnd() - 0.5).slice(0, moved.length);
            keys.push({ time: t, offsets: moved.map((q, j) => ({ slot: `s${q}`, offset: landing[j] - q })) });
          }
          t += Math.round((0.1 + rnd() * 0.5) * 100) / 100;
        }
        return remainderPair({ bones: [{ name: 'root' }], slots, skins: { default: Object.fromEntries(slots.map((s) => [s.name, { m: { kind: 'mesh', xy: [0, 0, 1, 0, 0, 1] } as RAtt }])) }, anims: { a: { drawOrder: keys, bones: { root: { rotate: [{ time: 0, value: 0 }, { time: t, value: 0 }] } } } } });
      });
      run('CD09', pairs, { phase: 'irr', samples: 30, skin: 'all', physics: 'none', dt: null }, { drawOrder: (count, k, t) => {
        const o = drawOrderAt(count, k, t);
        return o === null ? null : [o[1], o[0], ...o.slice(2)];
      } }, 'the first two slots swapped');
    }
    // CP05's generator, from its seed: a stated lengths table off the geometry, at constant speed and off it.
    {
      const rnd = mix32(80405);
      const R = within(rnd);
      let exact = 0;
      let red = 0;
      let n = 0;
      for (let i = 0; i < 120; i++) {
        const closed = rnd() < 0.4;
        const curves = 2 + Math.floor(rnd() * 3);
        const xy = pathPoints(rnd, closed ? 3 * curves : 3 * (curves + 1));
        let total = 0;
        const stated = pathLengthsOf(xy).map(() => Math.round((total += R(5, 120)) * 100000) / 100000);
        const c: Obj = { position: R(0, 1), spacingMode: 'percent', spacing: R(0, 0.3), rotateMode: 'chain' };
        for (const constantSpeed of [true, false]) {
          const pair = walkPair(xy, { closed, constantSpeed, lengths: stated }, c);
          n++;
          const r = pathExact(pair, ONE_SAMPLE);
          if (r.exact) exact++;
          else if (probes.length < 3) probes.push(`CP05 probe ${i} constantSpeed ${constantSpeed}: ${r.first}`);
          if (i < PLANT_PREFIX / 2 && !pathExact(pair, ONE_SAMPLE, MIX_ULP).exact) red++;
        }
      }
      read.push(`CP05 ${exact} of ${n} (every mix one ulp out red on ${red} of the first ${PLANT_PREFIX})`);
      if (exact !== n) probes.push(`CP05: ${exact} of ${n} bit-exact`);
      if (red === 0) probes.push('CP05: every mix moved one ulp turned none red');
    }
    const ok = probes.length === 0;
    say(
      'CR15_THE_DEFORM_SEQUENCE_AND_DRAW_ORDER_POPULATIONS_AND_THE_STATED_LENGTHS_READ_BIT_EXACT_THROUGH_THE_RAW_DUMP',
      ok,
      probeDetail(ok, probes, `each control's rigs, seed and samples, both dumpers under --raw at tolerance 0: ${read.join(', ')}`),
      'issue #993: CD03, CD04, CD08, CD09 and CP05 compare on the r6 grid (CR08 reads a deform population of its own raw, not theirs); the census read each bit-exact under --raw',
    );
  }

  // --- CR16: the stepped per-component, per-setting and per-timeline probes read bit-exact through --raw --
  if (parent) {
    const probes: string[] = [];
    const read: string[] = [];
    const MIX_ULP_STEP = plantedRecord((r) => ({ ...r, mix: ulpOut(r.mix) }));
    const models: string[] = [];
    const run = (what: string, draws: Array<{ pair: { spine: string; model: string }; options: OracleOptions }>): void => {
      let exact = 0;
      let red = 0;
      draws.forEach(({ pair, options }, i) => {
        models.push(pair.model);
        const c = stepCompare(pair, { ...options, raw: true });
        if (c.identical && posedSkips(c).length === 0) exact++;
        else if (probes.length < 3) probes.push(`${what} probe ${i}: ${posedSkips(c).join('; ') || c.first}`);
        if (!stepCompare(pair, { ...options, raw: true }, MIX_ULP_STEP).identical) red++;
      });
      read.push(`${what} ${exact}/${draws.length} (${red} red)`);
      if (exact !== draws.length) probes.push(`${what}: ${exact} of ${draws.length} bit-exact`);
    };
    // CK04's probes: a component or several, one seed each.
    const shapes: Array<[string, Obj]> = [['x', { x: 1 }], ['y', { y: 1 }], ['rotate', { rotate: 1 }], ['scaleX', { scaleX: 1 }], ['shearX', { shearX: 1 }], ['rotate and shearX', { rotate: 0.7, shearX: 0.5 }], ['a negative shearX beside rotate', { rotate: 1, shearX: -0.4 }], ['scaleX under rotate', { scaleX: 1, rotate: 0.5 }], ['all five', { x: 1, y: 0.8, rotate: 1, scaleX: 0.6, shearX: 0.4 }]];
    shapes.forEach(([label, comps], i) => {
      const rnd = seededRandom(95601 + i);
      run(`CK04 ${label}`, Array.from({ length: 30 }, () => oneStepProbe(rnd, comps)));
    });
    // CK05's probes: a setting varied alone over random components.
    ['inertia', 'strength', 'damping', 'mass', 'wind', 'gravity', 'mix', 'limit', 'fps'].forEach((f, i) => {
      const rnd = seededRandom(95611 + i);
      run(`CK05 ${f}`, Array.from({ length: 25 }, () => oneStepProbe(rnd, { ...someComponents(rnd), [f]: settingValue(rnd, f) })));
    });
    // CK06's probes: each timeline keyed on the constraint or, flagged global, on the timeline naming none; and its four typed rigs.
    ['inertia', 'strength', 'damping', 'mass', 'wind', 'gravity', 'mix'].forEach((f, i) => {
      const keys = (rnd: () => number): Obj[] => [{ time: within(rnd)(0, 0.4), value: settingValue(rnd, f === 'mix' ? 'mix' : f) }, { time: within(rnd)(0.5, 1), value: settingValue(rnd, f) }];
      const rnd = seededRandom(95621 + i);
      run(`CK06 ${f}`, Array.from({ length: 20 }, () => {
        const global = rnd() < 0.3;
        const comps = someComponents(rnd);
        return oneStepProbe(rnd, { ...comps, ...(global ? { [`${f}Global`]: true } : {}) }, global ? undefined : { [f]: keys(rnd) }, global ? { [f]: keys(rnd) } : undefined);
      }));
    });
    const bones = [{ name: 'root' }, { name: 'p', parent: 'root' }, { name: 'b', parent: 'p', length: 40 }];
    run('CK06 typed', [
      { pair: stepPair([{ name: 'root' }, { name: 'p', parent: 'root' }, { name: 'b', parent: 'p', length: 10 }], [{ type: 'physics', name: 'k', bone: 'b', x: 1, y: 1, limit: 1e15, mass: 0.3 }], { a: { bones: { p: { translate: [{ time: 0, x: 0, y: 0, curve: 'stepped' }, { time: 0.1, x: 3e11, y: -2e11 }] } }, physics: { k: { mass: [{ time: 0, value: 0.7 }, { time: 1, value: 0.91 }] } } } }), options: stepOptions(1 / 60, 30, 'irr') },
      { pair: stepPair(bones, [{ type: 'physics', name: 'k', bone: 'b', x: 1, rotate: 1 }], { a: { bones: { p: { translate: [{ time: 0, x: 0, y: 0 }, { time: 1, x: 90, y: 40 }] } }, physics: { k: { reset: [{ time: 0.5 }] } } } }), options: stepOptions(1 / 60) },
      { pair: stepPair(bones, [{ type: 'physics', name: 'k', bone: 'b', x: 1, rotate: 1 }], { a: { bones: { p: { translate: [{ time: 0, x: 0, y: 0 }, { time: 1, x: 90, y: 40 }] } }, physics: { '': { reset: [{ time: 0.3 }] } } } }), options: stepOptions(1 / 30) },
      { pair: stepPair(bones, [{ type: 'physics', name: 'k', bone: 'b', x: 1, y: 1, rotate: 1, mix: 0 }], { a: { bones: { p: { translate: [{ time: 0, x: 0, y: 0 }, { time: 1, x: 90, y: 40 }] } }, physics: { k: { mix: [{ time: 0, value: 0, curve: 'stepped' }, { time: 0.3, value: 1 }] } } } }), options: stepOptions(1 / 60, 12, 'irr') },
    ]);
    const missing = models.filter((m) => !ckModels.includes(m)).length;
    if (missing > 0) probes.push(`${missing} of ${models.length} rigs are none CK04–CK06 drew — the copy has drifted`);
    if (!read.some((l) => !l.endsWith('(0 red)'))) probes.push('every mix one ulp out, planted, turned no probe red');
    const ok = probes.length === 0;
    say(
      'CR16_THE_STEPPED_PER_COMPONENT_PER_SETTING_AND_PER_TIMELINE_PROBES_READ_BIT_EXACT_THROUGH_THE_RAW_DUMP',
      ok,
      probeDetail(ok, probes, `CK04's, CK05's and CK06's probes from their seeds, stepped, both dumpers under --raw at tolerance 0, with the physics mix one ulp out planted: ${read.join(', ')}`),
      'issue #993: the stepped probes compare on the r6 grid, and a step amplifies a last-bit gap (issue #959); the census read each bit-exact under --raw',
    );
  }
}
