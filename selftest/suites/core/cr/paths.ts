import { FORGED_SPINE_SHA256 } from '../../../support/model-document-forgery.ts';
import { probeDetail } from '../../../support/report.ts';
import { UNSTATED_REFERENCE_SCALE } from '../../../../src/emit_spine.ts';
import { type OracleOptions } from '../../../../tools/pose_oracle.ts';
import { TRANSFORM_PROPERTIES } from '../../../../src/core/constraints.ts';
import { type runCc } from '../cc.ts';
import { type Obj, type PathAttachmentSpec, type CoreContext } from '../context.ts';
import { type runClAfterCorpus } from '../cl.ts';
import { type runCp } from '../cp.ts';
import { drewTheSame, MIX_ULP, pathExact, PLANT_PREFIX } from './probes.ts';

export function runPaths(
  { ONE_SAMPLE, within, skewed, pickOf, MODES5, amplify }: ReturnType<typeof runCc>,
  { parent, say }: CoreContext,
  { DENSE }: ReturnType<typeof runClAfterCorpus>,
  { WALK_POINTS, walkPair, pathLengthsOf, mix32, pathPair, pathProbe, pathProbeModels }: ReturnType<typeof runCp>,
): void {
  // --- CR13: the path populations read bit-exact through --raw — CP02's walk, CP03's and CP06's probes, CP07's rigs, CP08's timelines and CP13's orders --
  if (parent) {
    const probes: string[] = [];
    const read: string[] = [];
    const tally = (what: string, n: number, each: (i: number) => { pair: { spine: string; model: string }; options: OracleOptions }): void => {
      let exact = 0;
      let red = 0;
      for (let i = 0; i < n; i++) {
        const { pair, options } = each(i);
        const r = pathExact(pair, options);
        if (r.exact) exact++;
        else if (probes.length < 3) probes.push(`${what} ${i}: ${r.first}`);
        if (i < PLANT_PREFIX && !pathExact(pair, options, MIX_ULP).exact) red++;
      }
      read.push(`${what} ${exact} of ${n} (every mix one ulp out red on ${red} of the first ${Math.min(n, PLANT_PREFIX)})`);
      if (exact !== n) probes.push(`${what}: ${exact} of ${n} bit-exact`);
      if (red === 0) probes.push(`${what}: every mix moved one ulp turned none red`);
    };
    // CP02's walk: one bone over a grid of positions.
    const walk: Array<{ spine: string; model: string }> = [];
    for (const knots of [3, 4]) for (const closed of [false, true]) for (const constantSpeed of [true, false]) for (const positionMode of ['percent', 'fixed']) {
      const xy = closed ? WALK_POINTS[knots].slice(0, knots * 6) : WALK_POINTS[knots];
      for (let i = 0; i <= 20; i++) walk.push(walkPair(xy, { closed, constantSpeed, lengths: pathLengthsOf(xy) }, { positionMode, position: positionMode === 'percent' ? Math.round((-0.25 + i * 0.075) * 1000) / 1000 : -80 + i * 30 }));
    }
    tally('CP02 position', walk.length, (i) => ({ pair: walk[i], options: ONE_SAMPLE }));
    // CP03's generator function, from its seed.
    const cp03 = mix32(93803);
    tally('CP03 probe', 600, () => ({ pair: pathPair(pathProbe(cp03)), options: ONE_SAMPLE }));
    // CP06's weighted population: CP03's generator, every path bound to w1.
    const cp06 = mix32(60606);
    tally('CP06 weighted probe', 300, () => {
      const spec = pathProbe(cp06);
      const att = spec.paths.s.p;
      if (att.weighted === undefined) att.weighted = (att.xy ?? []).reduce<Array<Array<{ bone: string; x: number; y: number; w: number }>>>((acc, v, i, xy) => (i % 2 === 0 ? [...acc, [{ bone: 'w1', x: v, y: xy[i + 1], w: 1 }]] : acc), []);
      delete att.xy;
      return { pair: pathPair(spec), options: ONE_SAMPLE };
    });
    // CP07's generator, from its seed: path, ik and transform in random order.
    const cp07Pairs: Array<{ spine: string; model: string }> = [];
    {
      const rnd = mix32(70707);
      const R = within(rnd);
      const pick = pickOf(rnd);
      const draw = (): { spine: string; model: string } | null => {
        const bones: Obj[] = [{ name: 'root' }];
        for (let k = 1; k <= 9; k++) {
          const b: Obj = { name: `b${k}`, parent: k === 1 ? 'root' : pick(bones.map((x) => x.name as string)), x: R(-40, 40), y: R(-40, 40), rotation: R(-180, 180), length: R(5, 60) };
          if (rnd() < 0.2) b.inherit = pick(MODES5.slice(1));
          bones.push(rnd() < 0.5 ? skewed(rnd, b) : b);
        }
        const parentOf = new Map(bones.map((b) => [b.name as string, b.parent as string | undefined]));
        const below = (top: string, x: string): boolean => {
          for (let at = parentOf.get(x); at !== undefined; at = parentOf.get(at)) if (at === top) return true;
          return false;
        };
        const names = bones.slice(1).map((b) => b.name as string);
        const closed = rnd() < 0.4;
        const curves = 1 + Math.floor(rnd() * 3);
        const points = closed ? 3 * curves : 3 * (curves + 1);
        const local: number[] = [];
        for (let i = 0; i < points; i++) local.push(R(-80, 80), R(-80, 80));
        const att: PathAttachmentSpec = { lengths: pathLengthsOf(local), ...(closed ? { closed: true } : {}), ...(rnd() < 0.5 ? { constantSpeed: false } : {}) };
        if (rnd() < 0.5) att.weighted = local.reduce<Array<Array<{ bone: string; x: number; y: number; w: number }>>>((acc, v, i) => (i % 2 === 0 ? [...acc, [{ bone: pick(names), x: v, y: local[i + 1], w: 0.5 }, { bone: pick(names), x: R(-80, 80), y: R(-80, 80), w: 0.5 }]] : acc), []);
        else att.xy = local;
        const constraints: Obj[] = [];
        for (let k = 0, count = 2 + Math.floor(rnd() * 4); k < count; k++) {
          const kind = pick(['path', 'path', 'ik1', 'ik2', 'transform']);
          if (kind === 'path') {
            const bs = [pick(names)];
            for (let j = 0; j < 3 && rnd() < 0.6; j++) {
              const kids = names.filter((x) => parentOf.get(x) === bs[bs.length - 1]);
              if (kids.length === 0) break;
              bs.push(pick(kids));
            }
            const c: Obj = { type: 'path', name: `k${k}`, bones: bs, slot: 's', rotateMode: pick(['tangent', 'chain', 'chainScale']), spacingMode: pick(['length', 'fixed', 'percent', 'proportional']), positionMode: pick(['percent', 'fixed']) };
            c.position = c.positionMode === 'percent' ? R(-0.2, 1.2) : R(-30, 300);
            c.spacing = c.spacingMode === 'percent' || c.spacingMode === 'proportional' ? R(-0.1, 0.4) : R(-10, 40);
            if (rnd() < 0.3) c.rotation = R(-90, 90);
            for (const m of ['mixRotate', 'mixX', 'mixY']) if (rnd() < 0.3) c[m] = pick([0, R(0, 1)]);
            constraints.push(c);
          } else if (kind === 'ik2') {
            const child = pick(names.filter((x) => parentOf.get(x) !== 'root'));
            if (child === undefined) continue;
            const parent = parentOf.get(child) as string;
            const targets = names.filter((x) => x !== parent && x !== child && !below(parent, x));
            if (targets.length > 0) constraints.push({ type: 'ik', name: `k${k}`, bones: [parent, child], target: pick(targets), mix: pick([1, R(0, 1)]), bendPositive: rnd() < 0.5 });
          } else if (kind === 'ik1') {
            const b = pick(names);
            const targets = names.filter((x) => x !== b && !below(b, x));
            if (targets.length > 0) constraints.push({ type: 'ik', name: `k${k}`, bones: [b], target: pick(targets), mix: pick([1, R(0, 1)]) });
          } else {
            const b = pick(names);
            const sources = names.filter((x) => x !== b && !below(b, x));
            const props = [...TRANSFORM_PROPERTIES];
            if (sources.length > 0) constraints.push({ type: 'transform', name: `k${k}`, bones: [b], source: pick(sources), properties: { [pick(props)]: { to: { [pick(props)]: {} } } }, ...(rnd() < 0.3 ? { localTarget: true } : {}) });
          }
        }
        if (!constraints.some((c) => c.type === 'path')) return null;
        return pathPair({ bones: [...bones, ...names.flatMap((x) => amplify(x))], slots: [{ name: 's', bone: pick(names), attachment: 'p' }], paths: { s: { p: att } }, constraints });
      };
      while (cp07Pairs.length < 200) {
        const pair = draw();
        if (pair !== null) cp07Pairs.push(pair);
      }
    }
    const cp07Drift = drewTheSame(pathProbeModels, cp07Pairs.map((p) => p.model), 'CP07');
    if (cp07Drift !== null) probes.push(cp07Drift);
    tally('CP07 rig', cp07Pairs.length, (i) => ({ pair: cp07Pairs[i], options: ONE_SAMPLE }));
    // CP08's timelines, at its 200 dense samples.
    const cp08: Array<{ spine: string; model: string }> = [];
    {
      const xy = [-30, 0, 0, 0, 30, 40, 60, 40, 90, 40, 120, -20, 150, 0, 180, 0, 210, 0];
      const timelines: Array<Record<string, Obj[]>> = [
        { position: [{ time: 0, value: 0 }, { time: 1, value: 1 }] },
        { position: [{ time: 0.2, value: 0.1, curve: [0.4, 0.9, 0.7, 0.2] }, { time: 1.3, value: 0.8 }] },
        { position: [{ time: 0, value: 0.2, curve: 'stepped' }, { time: 0.5, value: 0.6 }, { time: 1, value: 0.9 }] },
        { position: [{ time: 0.1 }, { time: 0.9, value: 0.7 }] },
        { spacing: [{ time: 0, value: 0 }, { time: 1, value: 15, curve: [1.2, 3, 1.6, 12] }, { time: 2, value: -5 }] },
        { mix: [{ time: 0, mixRotate: 0, mixX: 0, mixY: 0 }, { time: 1, mixRotate: 1, mixX: 0.5, mixY: 0.2, curve: [1.2, 1, 1.5, 0, 1.1, 0.5, 1.3, 1, 1.4, 0.2, 1.6, 0.9] }, { time: 2, mixRotate: 0.3, mixX: 1, mixY: 1 }] },
        { mix: [{ time: 0.2, mixX: 0.4 }, { time: 1, mixRotate: 0.2 }, { time: 1.5 }] },
        { position: [{ time: 0, value: 0.9 }, { time: 2, value: 0.05 }], spacing: [{ time: 0.5, value: 4 }, { time: 1.5, value: 30 }], mix: [{ time: 0, mixRotate: 1, mixX: 1, mixY: 1 }, { time: 2, mixRotate: 0.5, mixX: 0.7, mixY: 0.1 }] },
      ];
      for (const rotateMode of ['tangent', 'chain', 'chainScale']) for (const keys of timelines) {
        cp08.push(pathPair({
          bones: [{ name: 'root' }, { name: 'b', parent: 'root', length: 20 }, { name: 'c', parent: 'b', x: 20, length: 20 }, ...amplify('b'), ...amplify('c')],
          slots: [{ name: 's', bone: 'root', attachment: 'p' }],
          paths: { s: { p: { xy, lengths: pathLengthsOf(xy) } } },
          constraints: [{ type: 'path', name: 'k', bones: ['b', 'c'], slot: 's', position: 0.3, spacing: 2, rotateMode, mixX: 0.8 }],
          keys: { k: keys },
        }));
      }
    }
    const cp08Drift = drewTheSame(pathProbeModels, cp08.map((p) => p.model), 'CP08');
    if (cp08Drift !== null) probes.push(cp08Drift);
    tally('CP08 keyed skeleton', cp08.length, (i) => ({ pair: cp08[i], options: DENSE }));
    // CP13's orders of physics, slider, ik and transform around a weighted path, as its control writes them.
    {
      const bones: Obj[] = [
        { name: 'root' }, { name: 'sp', parent: 'root', x: 5, rotation: 10 }, { name: 'sb', parent: 'sp', x: 3, y: 4, rotation: 20 },
        { name: 'sc', parent: 'sb', x: 7, rotation: 5 }, { name: 'w1', parent: 'root', x: 1, y: 2 }, { name: 'o', parent: 'root', x: -4 },
        { name: 'b', parent: 'root', length: 10 }, ...amplify('b'),
      ];
      const points = [[-10, 0], [0, 0], [10, 20], [60, 30], [90, 0], [100, -5]];
      const w1 = bones.findIndex((b) => b.name === 'w1');
      const spineAtt = { type: 'path', vertexCount: 6, vertices: points.flatMap(([x, y]) => [1, w1, x, y, 1]), lengths: [100, 200] };
      const modelAtt = { kind: 'path', vertexCount: 6, vertices: { weighted: true, bindings: points.map(([x, y]) => [{ bone: 'w1', x, y, weight: 1 }]) }, lengths: [100, 200] };
      type Keys = Record<string, Record<string, Obj[]>>;
      const orderPair = (before: Obj[], anims: Record<string, Keys>, after: Obj[] = []): { spine: string; model: string } => {
        const constraints = [...before, { type: 'path', name: 'k', bones: ['b'], slot: 's', rotation: 30 }, ...after];
        const all: Record<string, Keys> = { a: { o: { rotate: [{ time: 0, value: 1 }, { time: 1, value: 2 }] } }, ...anims };
        const spine = { skeleton: { spine: '4.3.13' }, bones, slots: [{ name: 's', bone: 'sb', attachment: 'p' }], constraints, skins: [{ name: 'default', attachments: { s: { p: spineAtt } } }], animations: Object.fromEntries(Object.entries(all).map(([n, k]) => [n, { bones: k }])) };
        const model = {
          spec: 'rigc-compiled/1', referenceScale: UNSTATED_REFERENCE_SCALE, bones, slots: [{ name: 's', bone: 'sb', setup: 'p' }],
          skins: [{ name: 'default', bones: [], constraints: {}, attachments: { s: { p: modelAtt } } }],
          constraints: constraints.map(({ type, name, ...c }) => ({ kind: type, name, declaredIn: 'rig', ...c })), events: [],
          animations: Object.entries(all).map(([name, k]) => ({ name, duration: 0, bones: Object.entries(k).map(([n, tls]) => ({ name: n, timelines: Object.entries(tls).map(([t, keys]) => ({ name: t, keys })) })), slots: [], constraints: { ik: [], transform: [], path: [], physics: [], slider: [] }, attachments: [], drawOrder: [], events: [] })),
          images: [], pageGrids: [], droppedStates: [], absentParts: [], meshBones: {}, meshes: {}, physics: [], deformTransforms: [], trackDerivations: [], rig: {}, spine: { sha256: FORGED_SPINE_SHA256 },
        };
        return { spine: JSON.stringify(spine), model: JSON.stringify(model) };
      };
      const phys = (bone: string): Obj => ({ type: 'physics', name: `ph_${bone}`, bone, rotate: 1, x: 1 });
      const slide = (dial: string | null): Obj => (dial === null ? { type: 'slider', name: 'sl', animation: 'x', time: 0.5 } : { type: 'slider', name: 'sl', animation: 'x', bone: dial, property: 'rotate', scale: 0.01, local: true });
      const keys = (bone: string, flip: boolean): Record<string, Keys> => ({ x: { [bone]: flip ? { scale: [{ time: 0, x: -1, y: 1 }] } : { rotate: [{ time: 0, value: 40 }] } } });
      const readsSc = { type: 'transform', name: 't2', bones: ['o'], source: 'sc', mixRotate: 0.5 };
      // Each case with the reading spine-core gave; the rejected rule each one separates is named beside it.
      const cases: Array<[string, { spine: string; model: string }, 'turned' | 'negated']> = [
        ['the path alone', orderPair([], {}), 'negated'],
        ['a transform on sb', orderPair([{ type: 'transform', name: 't', bones: ['sb'], source: 'o', mixRotate: 0.5 }], {}), 'turned'],
        ['physics on sb (physics ordering nothing misses)', orderPair([phys('sb')], {}), 'turned'],
        ['physics on sb\'s parent', orderPair([phys('sp')], {}), 'negated'],
        ['physics on sb\'s child (its parents ordered first)', orderPair([phys('sc')], {}), 'turned'],
        ['physics on another bone', orderPair([phys('o')], {}), 'negated'],
        ['physics on sb after the path', orderPair([], {}, [phys('sb')]), 'negated'],
        ['a slider keying sb (a slider ordering its keyed bones misses)', orderPair([slide(null)], keys('sb', false)), 'negated'],
        ['a slider keying sb\'s child', orderPair([slide(null)], keys('sc', false)), 'negated'],
        ['a slider on dial sb (a slider ordering its dial misses)', orderPair([slide('sb')], keys('o', false)), 'negated'],
        ['a slider on dial sc', orderPair([slide('sc')], keys('o', false)), 'negated'],
        ['physics on sb, then a slider reflecting sp', orderPair([phys('sb'), slide(null)], keys('sp', true)), 'turned'],
        ['physics on sb, a slider reflecting sp, a transform reading sc (a slider resetting nothing misses)', orderPair([phys('sb'), slide(null), readsSc], keys('sp', true)), 'negated'],
        ['physics on sb, a slider reflecting sb, a transform reading sc (a slider resetting only below its bones misses)', orderPair([phys('sb'), slide(null), readsSc], keys('sb', true)), 'negated'],
        ['physics on sb, a slider reflecting sb, physics on sc', orderPair([phys('sb'), slide(null), phys('sc')], keys('sb', true)), 'negated'],
        ['physics on sb, a slider on dial sp, a transform reading sc (a dial is not reset)', orderPair([phys('sb'), slide('sp'), readsSc], keys('o', false)), 'turned'],
        ['physics on sc, a slider keying sc, a transform reading sb', orderPair([phys('sc'), slide(null), { type: 'transform', name: 't2', bones: ['o'], source: 'sb', mixRotate: 0.5 }], keys('sc', false)), 'turned'],
        ['an ik on sp, then physics on sc', orderPair([{ type: 'ik', name: 'i', bones: ['sp'], target: 'o', mix: 0.5 }, phys('sc')], {}), 'turned'],
      ];
      tally('CP13 order', cases.length, (i) => ({ pair: cases[i][1], options: { phase: 'grid', samples: 3, skin: 'all', physics: 'none', dt: null } }));
    }
    const ok = probes.length === 0;
    say(
      'CR13_THE_PATH_POPULATIONS_READ_BIT_EXACT_THROUGH_THE_RAW_DUMP',
      ok,
      probeDetail(ok, probes, `each control's rigs, seed and samples, both dumpers under --raw at tolerance 0, the paths and pathAttachments blocks included: ${read.join(', ')}`),
      'issue #993: the path controls compare on the r6 grid, and #984\'s rule was one a population reached and the corpus did not; the census read every path population bit-exact under --raw, so each is held there now',
    );
  }
}
