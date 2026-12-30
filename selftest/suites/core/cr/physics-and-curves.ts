import { probeDetail } from '../../../support/report.ts';
import { seededRandom } from '../../../support/seeded-draws.ts';
import { type ModelVertices } from '../../../../src/model.ts';
import { compareDumps, dumpSkeleton, loadOracleData, type OracleOptions, coreDump } from '../../../../tools/pose_oracle.ts';
import { readModel } from '../../../../src/core/index.ts';
import { bezierPolyline, keyIndexAt } from '../../../../src/core/animation.ts';
import { DEFORM_CURVE_END, deformAt, heldArray, type CoreDeformKey } from '../../../../src/core/deform.ts';
import { type runCc } from '../cc.ts';
import { type Obj, type StepAnim, type CoreContext } from '../context.ts';
import { type runCoSetup } from '../co-setup.ts';
import { type runCk } from '../ck.ts';
import { type runCd } from '../cd.ts';
import { type runClAfterCorpus } from '../cl.ts';

export function runPhysicsAndCurves(
  { within, pickOf, MODES5, amplify }: ReturnType<typeof runCc>,
  { parent, say }: CoreContext,
  { modelOf, probeSkeleton, probeAtlas, ONE, probeModelText, atlasOf }: ReturnType<typeof runCoSetup>,
  { someComponents, settingValue, stepPair, stepOptions, STEP_DTS, stepCompare }: ReturnType<typeof runCk>,
  { dec5, FORTY_IRR, remainderPair, remainderCompare, blocksSkipped, randomMesh, randomDeformKeys, deformLengthOf }: ReturnType<typeof runCd>,
  { DENSE }: ReturnType<typeof runClAfterCorpus>,
): void {
  // --- CR07: the stepped physics population with every inherit mode reads bit-exact through --raw --
  if (parent) {
    const probes: string[] = [];
    const rnd = seededRandom(96631);
    const R = within(rnd);
    const pick = pickOf(rnd);
    const N = 150;
    let exact = 0;
    let moded = 0;
    let readBackRigs = 0;
    for (let i = 0; i < N; i++) {
      const bones: Obj[] = [{ name: 'root' }];
      for (let j = 1; j <= 6; j++) {
        const b: Obj = { name: `b${j}`, parent: j === 1 ? 'root' : pick(bones.map((x) => x.name as string)), x: R(-40, 40), y: R(-40, 40), rotation: R(-180, 180), length: R(5, 60) };
        if (rnd() < 0.3) Object.assign(b, { scaleX: pick([1, -1]) * R(0.3, 2), scaleY: pick([1, -1]) * R(0.3, 2), shearX: R(-30, 30), shearY: R(-30, 30) });
        if (rnd() < 0.4) b.inherit = pick(MODES5.slice(1));
        bones.push(b);
      }
      if (bones.some((b) => b.inherit !== undefined && b.inherit !== 'onlyTranslation')) moded++;
      const names = bones.slice(1).map((b) => b.name as string);
      bones.push(...amplify(names[names.length - 1]), ...amplify(names[2]));
      const constraints: Obj[] = [];
      for (let k = 0, n = 1 + Math.floor(rnd() * 3); k < n; k++) {
        const c: Obj = { type: 'physics', name: `k${k}`, bone: pick(names), ...someComponents(rnd) };
        for (const f of ['inertia', 'strength', 'damping', 'mass', 'wind', 'gravity', 'mix']) if (rnd() < 0.4) c[f] = settingValue(rnd, f);
        constraints.push(c);
      }
      const anims: Record<string, StepAnim> = { a: { bones: { [pick(names)]: { rotate: [{ time: 0, value: R(-90, 90) }, { time: 1, value: R(-90, 90) }] }, [pick(names)]: { translate: [{ time: 0, x: R(-30, 30), y: R(-30, 30) }, { time: 1, x: 0, y: 0 }] } } } };
      const pair = stepPair(bones, constraints, anims);
      const options = { ...stepOptions(pick([...STEP_DTS]), 9, pick(['grid', 'irr'])), raw: true };
      const c = stepCompare(pair, options);
      // A physics constraint listed before one on its bone's ancestor: its bone is re-posed from the local values read back from its world (`localFromWorld`) — the read-back HOLE until issue #966's second cut, counted so the detail says the population reaches it.
      const parentOf = new Map(bones.map((b) => [b.name as string, b.parent as string | undefined]));
      const above = (top: string, n: string): boolean => {
        for (let at = parentOf.get(n); at !== undefined; at = parentOf.get(at)) if (at === top) return true;
        return false;
      };
      const on = constraints.map((x) => x.bone as string);
      const readBack = on.some((bi, k) => on.some((bj, j) => j > k && above(bj, bi)));
      if (readBack) readBackRigs++;
      if (c.identical) exact++;
      else if (probes.length < 3) probes.push(`probe ${i}${readBack ? ' (read back)' : ''}: ${c.first}`);
    }
    if (readBackRigs === 0) probes.push('no rig re-poses a physics bone from values read back after a later constraint on its ancestor — the population no longer reaches localFromWorld');
    const ok = probes.length === 0 && exact === N && moded > N / 4;
    say(
      'CR07_THE_STEPPED_PHYSICS_POPULATION_WITH_EVERY_INHERIT_MODE_READS_BIT_EXACT_THROUGH_THE_RAW_DUMP',
      ok,
      probeDetail(ok, probes, `${exact} of ${N} rigs bit-exact under --raw at tolerance 0 — one to three physics constraints on six bones, ${moded} of them with a bone in noRotationOrReflection, noScale or noScaleOrReflection (the modes CK07 held out), two amplifiers each, stepped at 1/60, 1/30 or 1/120 on grid or irrational samples; ${readBackRigs} of them re-pose a physics bone from local values read back after a later constraint on its ancestor`),
      'issue #959: the step amplified a last-bit gap in three inherit modes tenfold per 0.1 s; with the modes exact to the bit the stepped population was widened to them, and the read-back HOLE left (10 of 23 read-back rigs last-bit off) closed in issue #966\'s second cut (CW01–CW03)',
    );
  }

  // --- CR08: the bone channels' Bézier, the deform curve, the weighted sum and the region corners read bit-exact at a 1e9 amplifier --
  if (parent) {
    const probes: string[] = [];
    const rnd = seededRandom(96681);
    const D = dec5(rnd);
    const RAW_DENSE: OracleOptions = { ...DENSE, raw: true };
    const RAW_FORTY: OracleOptions = { ...FORTY_IRR, raw: true };
    const read: string[] = [];
    // Bone channels: every kind keyed by a random Bézier on a bone with two children 1e9 units out.
    const kinds = ['rotate', 'translate', 'scale', 'shear'];
    let bezierExact = 0;
    const NB = 40;
    for (let i = 0; i < NB; i++) {
      const kind = kinds[i % kinds.length];
      const curve = (): number[] => {
        const u = [rnd(), rnd()].sort((a, b) => a - b);
        return kind === 'rotate' ? [D(0, 0.2) + 0.1 * u[0], D(-90, 90), 0.3 + 0.2 * u[1], D(-90, 90)] : [0.1 * u[0], D(-2, 2), 0.3 + 0.2 * u[1], D(-2, 2), 0.1 * u[0], D(-2, 2), 0.3 + 0.2 * u[1], D(-2, 2)];
      };
      const key = (time: number, withCurve: boolean): Obj => {
        const value = kind === 'rotate' ? { value: D(-180, 180) } : kind === 'scale' ? { x: D(0.3, 2), y: D(0.3, 2) } : { x: D(-40, 40), y: D(-40, 40) };
        return { time, ...value, ...(withCurve ? { curve: curve() } : {}) };
      };
      const pair = remainderPair({
        bones: [{ name: 'root' }, { name: 'p', parent: 'root', rotation: D(-180, 180), x: D(-20, 20) }, { name: 'amp', parent: 'p', x: 1e9 }, { name: 'ampY', parent: 'p', y: 1e9 }],
        slots: [], skins: { default: {} },
        anims: { a: { bones: { p: { [kind]: [key(0, true), key(D(0.3, 0.6), true), key(1, false)] } } } },
      });
      const c = remainderCompare(pair, RAW_DENSE);
      if (c.identical && blocksSkipped(c).length === 0) bezierExact++;
      else if (probes.length < 3) probes.push(`${kind} Bézier probe ${i}: ${blocksSkipped(c).join('; ') || c.first}`);
    }
    read.push(`${bezierExact} of ${NB} Bézier bone channels at 200 dense samples`);
    if (bezierExact !== NB) probes.push(`Bézier bone channels: ${bezierExact} of ${NB} bit-exact`);
    // Deform curves and the weighted sum: CD03's and CD04's populations, their bone under a 1e9 amplifier, raw.
    // Every one bit-exact since issue #975 (the deform Bézier percent's end pieces); a miss is a probe line.
    let unweighted = 0;
    let weighted = 0;
    const deformMisses: string[] = [];
    const ND = 30;
    for (let i = 0; i < ND; i++) {
      const plain = randomMesh(rnd, 4 + Math.floor(rnd() * 3), false, []);
      const pairU = remainderPair({
        bones: [{ name: 'root' }, { name: 'b', parent: 'root', rotation: D(-180, 180), scaleX: D(0.3, 2), scaleY: D(-2, 2), shearX: D(-30, 30), x: D(-20, 20), y: D(-20, 20) }, { name: 'amp', parent: 'b', x: 1e9 }],
        slots: [{ name: 's', bone: 'b', attachment: 'm' }], skins: { default: { s: { m: plain } } },
        anims: { a: { deform: [{ slot: 's', attachment: 'm', keys: randomDeformKeys(rnd, deformLengthOf(plain)) }] } },
      });
      const cu = remainderCompare(pairU, RAW_FORTY);
      if (cu.identical && blocksSkipped(cu).length === 0) unweighted++;
      else if (blocksSkipped(cu).length > 0) probes.push(`unweighted deform probe ${i}: ${blocksSkipped(cu).join('; ')}`);
      else if (deformMisses.length < 3) deformMisses.push(`unweighted deform probe ${i}: ${cu.first}`);
      const bound = randomMesh(rnd, 3 + Math.floor(rnd() * 3), true, ['b0', 'b1', 'b2']);
      const pairW = remainderPair({
        bones: [
          { name: 'root' }, { name: 'b0', parent: 'root', rotation: D(-180, 180), scaleX: D(0.3, 2), x: D(-20, 20), y: D(-20, 20) },
          { name: 'b1', parent: 'b0', rotation: D(-180, 180), scaleY: D(-2, 2), shearX: D(-30, 30), x: D(-20, 20) }, { name: 'b2', parent: 'root', rotation: D(-180, 180), x: D(-20, 20) }, { name: 'amp', parent: 'b1', x: 1e9 },
        ],
        slots: [{ name: 's', bone: 'root', attachment: 'm' }], skins: { default: { s: { m: bound } } },
        anims: { a: { deform: [{ slot: 's', attachment: 'm', keys: randomDeformKeys(rnd, deformLengthOf(bound)) }], bones: { b1: { rotate: [{ time: 0, value: 0 }, { time: 2, value: D(-90, 90) }] } } } },
      });
      const cw = remainderCompare(pairW, RAW_FORTY);
      if (cw.identical && blocksSkipped(cw).length === 0) weighted++;
      else if (blocksSkipped(cw).length > 0) probes.push(`weighted deform probe ${i}: ${blocksSkipped(cw).join('; ')}`);
      else if (deformMisses.length < 3) deformMisses.push(`weighted deform probe ${i}: ${cw.first}`);
    }
    read.push(`${unweighted} of ${ND} unweighted and ${weighted} of ${ND} weighted deformed meshes at 40 samples`);
    if (unweighted + weighted < 2 * ND) probes.push(`deformed meshes ${unweighted} and ${weighted} of ${ND} bit-exact: ${deformMisses.join(' | ')}`);
    // Region corners: CO17's attachment probe — trimmed and turned on a scaled page, mirrored, a sequence frame, weighted and linked meshes, clips — raw.
    const spineAttach = dumpSkeleton(loadOracleData(probeSkeleton, probeAtlas, 'the attachment probe'), { ...ONE, raw: true });
    const coreAttach = coreDump(readModel(probeModelText, 'the attachment probe'), { ...ONE, raw: true });
    const ca = compareDumps(spineAttach, coreAttach, { xy: 0, m: 0 });
    if (!ca.identical) probes.push(`the attachment probe: ${ca.first}`);
    else read.push(`CO17's attachment probe (${ca.rows[0]?.vertices ?? 0} vertices)`);
    const ok = probes.length === 0;
    say(
      'CR08_THE_BEZIER_THE_DEFORM_CURVE_THE_WEIGHTED_SUM_AND_THE_REGION_CORNERS_READ_BIT_EXACT_AT_A_1E9_AMPLIFIER',
      ok,
      probeDetail(ok, probes, `under --raw at tolerance 0, the animated bone or the mesh's bone carrying a child 1e9 units out: ${read.join('; ')}`),
      'issue #966 ask 3: each evaluator the census could implicate held to the bit on a probe where a last-bit difference reads as whole units',
    );
  }

  // --- CR09: a deform segment, linear or Bézier, reads bit-exact whatever the key vertices' float32-ness; each end piece's form planted back is red --
  if (parent) {
    const probes: string[] = [];
    const counts: Record<string, number> = {};
    const N = 60;
    const RAW_IRR: OracleOptions = { phase: 'irr', samples: 40, skin: 'all', physics: 'none', dt: null, raw: true };
    /** The deform evaluator with one end piece read in the between pieces' form `y0 + (t − x0)/(x1 − x0)·(y1 − y0)` — the reading issue #975 replaced. */
    const endPieceAsBetween = (end: 'first' | 'last') => (vertices: ModelVertices, keys: readonly CoreDeformKey[], t: number): number[] | null => {
      const i = keyIndexAt(keys, t);
      if (i < 0) return null;
      const a = keys[i];
      const b = keys[i + 1];
      if (b === undefined || !Array.isArray(a.curve)) return deformAt(vertices, keys, t);
      const c = a.curve;
      const points = [a.time, 0, ...bezierPolyline(a.stated, 0, c[0], c[1], c[2], c[3], b.stated, DEFORM_CURVE_END), b.time, 1];
      let k = 2;
      while (k < points.length - 2 && points[k] < t) k += 2;
      const [x0, y0, x1, y1] = [points[k - 2], points[k - 1], points[k], points[k + 1]];
      const between = (end === 'first' && k === 2) || (end === 'last' && k === points.length - 2);
      const p = between || (k !== 2 && k !== points.length - 2) ? y0 + ((t - x0) / (x1 - x0)) * (y1 - y0) : k === 2 ? (y1 * (t - x0)) / (x1 - x0) : y0 + ((1 - y0) * (t - x0)) / (x1 - x0);
      const held = heldArray(vertices, a);
      const next = heldArray(vertices, b);
      return held.map((v, j) => v + (next[j] - v) * p);
    };
    const plants = { first: endPieceAsBetween('first'), last: endPieceAsBetween('last') };
    for (const bezier of [false, true]) {
      for (const f32 of [false, true]) {
        const rnd = seededRandom(4242);
        const dec = (lo: number, hi: number): number => {
          const v = Math.round((lo + rnd() * (hi - lo)) * 1e5) / 1e5;
          return f32 ? Math.fround(v) : v;
        };
        const cell = `${bezier ? 'bezier' : 'linear'}${f32 ? ' f32' : ''}`;
        let exact = 0;
        const plantedRed = { first: 0, last: 0 };
        for (let i = 0; i < N; i++) {
          const n = 5;
          const xy = Array.from({ length: 2 * n }, () => dec(-200, 200));
          const keyV = (): number[] => Array.from({ length: 2 * n }, () => dec(-60, 60));
          const t1 = Math.round((0.3 + rnd()) * 1e4) / 1e4;
          const u = [rnd(), rnd()].sort((a, b) => a - b);
          const handles = [Math.round(t1 * u[0] * 1e4) / 1e4, Math.round(rnd() * 1e4) / 1e4, Math.round(t1 * u[1] * 1e4) / 1e4, Math.round(rnd() * 1e4) / 1e4];
          const k0 = { time: 0, vertices: keyV(), ...(bezier ? { curve: handles } : {}) };
          const k1 = { time: t1, vertices: keyV() };
          const uvs = Array.from({ length: 2 * n }, () => rnd());
          const triangles = [0, 1, 2, 0, 2, 3, 0, 3, 4];
          const bones = [{ name: 'root' }, { name: 'b', parent: 'root', rotation: dec(-180, 180), x: dec(-20, 20) }];
          const spine = {
            skeleton: { spine: '4.3.13' }, bones, slots: [{ name: 's', bone: 'b', attachment: 'm' }],
            skins: [{ name: 'default', attachments: { s: { m: { type: 'mesh', path: 'm', uvs, triangles, vertices: xy, hull: n, width: 10, height: 10 } } } }],
            animations: { a: { attachments: { default: { s: { m: { deform: [k0, k1] } } } } } },
          };
          const model = readModel(modelOf({
            bones, slots: [{ name: 's', bone: 'b', setup: 'm' }],
            skins: [{ name: 'default', bones: [], constraints: {}, attachments: { s: { m: { kind: 'mesh', path: 'm', uvs, triangles, vertices: { weighted: false, xy }, hull: n, edges: [], width: 10, height: 10 } } } }],
            animations: [{ name: 'a', duration: 0, bones: [], slots: [], constraints: { ik: [], transform: [], path: [], physics: [], slider: [] }, attachments: [{ name: 'default', slots: [{ name: 's', attachments: [{ name: 'm', deform: [k0, k1] }] }] }], drawOrder: [], events: [] }],
          }), 'the deform probe');
          const spineDoc = dumpSkeleton(loadOracleData(JSON.stringify(spine), atlasOf(['m']), 'the deform probe'), RAW_IRR);
          const c = compareDumps(spineDoc, coreDump(model, RAW_IRR), { xy: 0, m: 0 });
          const skippedAttachments = c.skipped.some((x) => x.startsWith('animations.attachments'));
          if (skippedAttachments) probes.push(`probe ${i}: the core left the attachments out`);
          else if (c.identical) exact++;
          else if (probes.length < 3) probes.push(`${cell} probe ${i}: ${c.first}`);
          if (bezier) for (const end of ['first', 'last'] as const) if (!compareDumps(spineDoc, coreDump(model, RAW_IRR, { deform: plants[end] }), { xy: 0, m: 0 }).identical) plantedRed[end]++;
        }
        counts[cell] = exact;
        if (bezier) {
          counts[`${cell} first`] = plantedRed.first;
          counts[`${cell} last`] = plantedRed.last;
          for (const end of ['first', 'last'] as const) if (plantedRed[end] === 0) probes.push(`${cell}: the ${end} piece read in the between form, planted, turned no probe red`);
        }
      }
    }
    for (const cell of ['linear', 'linear f32', 'bezier', 'bezier f32']) if (counts[cell] !== N) probes.push(`${cell} segments ${counts[cell]} of ${N} bit-exact`);
    const ok = probes.length === 0;
    say(
      'CR09_A_DEFORM_SEGMENT_LINEAR_OR_BEZIER_IS_BIT_EXACT_AND_EACH_END_PIECE_FORM_PLANTED_BACK_IS_RED',
      ok,
      probeDetail(ok, probes, `an unweighted five-vertex mesh, one deform segment sampled at 40 irrational times, under --raw at tolerance 0: linear ${counts.linear} and ${counts['linear f32']} of ${N}, Bézier ${counts.bezier} and ${counts['bezier f32']} of ${N} (key vertices spelled with five decimals, then float32-exact); the first piece read in the between form, planted, red on ${counts['bezier first']} and ${counts['bezier f32 first']}, the last piece on ${counts['bezier last']} and ${counts['bezier f32 last']}`),
      'issue #975: the deform timeline\'s Bézier percent reads its first piece as y1·(t − x0)/(x1 − x0) and its last as y0 + (1 − y0)·(t − x0)/(x1 − x0), each product before its division, where a bone channel reads every piece as y0 + (t − x0)/(x1 − x0)·(y1 − y0); the commander\'s private-corpus finding on issue #966 (one mesh 1 ulp off inside a Bézier deform segment) was this',
    );
  }
}
