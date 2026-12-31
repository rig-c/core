import { type MqPt, mqMask, mqFrame, mvSource, MV_W, MV_H, MV_BEND } from '../../support/mesh-quality-probes.ts';
import { probeDetail } from '../../support/report.ts';
import {
  type SourceMesh, type MeshMeasureInput, type MeshQualityReport, type MeasureRow, type MotionAmplitude,
  r6, inClosedPolygon, type ArtFitBounds, measureMeshQuality, reduceMesh, earClip, writeMeshQualityReport,
  measureMeshQualityPlanted,
} from '../../../src/mesh.ts';
import {
  type AllocationPlant, type Reading, allocationContrast, boundaryNecessity, boundaryNecessityOnce,
  deformLoad, gradeMax, minAngleP10, shortcutTest, smallestAngles,
} from '../../../src/meshallocation.ts';
import { mqMesh, mqInput, mqRows, mqRow, mqSay, mqSayEnd } from './geometry.ts';
import { AL_W, AL_H, AL_THETA, alAmplitude, alDistance, type AlFixture, alFixtures } from './allocation-fixtures.ts';
import type { qualityFixtures } from './fixtures.ts';
import type { runReplay } from './replay.ts';

export function runAllocation(fixtures: ReturnType<typeof qualityFixtures>, replay: ReturnType<typeof runReplay>): void {
  const { exact, pushed, rectMask, frame, say, strict, dir, noTargets, hull, refusalOf, dense, twoBone } = fixtures;
  const { rpFull, rpSource, rpMask, rpStrict } = replay;

  // --- MQ120–MQ127 (#1280): the five allocation rows and the amplitude they read ------------------------------------
  // Numbered from MQ120, not from the next free code: `mesh-quality` and `mesh-compare` share the MQ prefix, and another
  // change was opening codes from MQ91 in `mesh-compare` while this one was written — so this one starts clear of it
  // (TY17: a code names one control). The subjects are §8's six fixtures (`alFixtures`, rebuilt here — every figure
  // compared is read off this build), the shared quality fixtures, and #1266's reproducer (`rpFull`, the strict run
  // MQ81 takes). Every plant is an `AllocationPlant` passed through `measureMeshQualityPlanted`; `measureMeshQuality`
  // plants none.
  const ALLOCATION_CODES = ['MQ_ALLOCATION_CONTRAST', 'MQ_BOUNDARY_NECESSARY', 'MQ_DEFORM_LOAD', 'MQ_GRADE', 'MQ_MIN_ANGLE_P10'];
  const alFx = alFixtures();
  const alFrame = mqFrame(AL_W, AL_H);
  const alMasks = new Map(alFx.map((f) => [f.id, mqMask(dir, `allocation-${f.id}`, AL_W, AL_H, (x, y) => (inClosedPolygon([x + 0.5, y + 0.5], f.mesh.points.slice(0, f.mesh.hull)) ? 1 : 0))]));
  const alHull = (f: AlFixture): MqPt[] => f.mesh.points.slice(0, f.mesh.hull);
  const alInput = (f: AlFixture, over: Partial<MeshMeasureInput> = {}): MeshMeasureInput =>
    mqInput(alMasks.get(f.id)!, alFrame, f.mesh, { artFit: null, maxBoundaryDeviation: 1, regions: f.regions }, { referenceHull: alHull(f), motionAmplitude: alAmplitude(), ...over });
  const alRows = (report: MeshQualityReport): MeasureRow[] => mqRows(report).filter((r) => ALLOCATION_CODES.includes(r.code));
  const alValue = (report: MeshQualityReport, code: string): number | null => mqRow(report, code)?.value ?? null;
  const byId = (id: AlFixture['id']): AlFixture => alFx.find((f) => f.id === id)!;
  const alReports = new Map(alFx.map((f) => [f.id, measureMeshQuality(alInput(f))]));
  /** A row's value on each named fixture, under `read`, as `id value` phrases and as numbers. */
  const readOn = (ids: Array<AlFixture['id']>, code: string, read: (f: AlFixture) => MeshQualityReport = (f) => alReports.get(f.id)!): number[] => ids.map((id) => alValue(read(byId(id)), code) ?? NaN);
  /** The report's text with the five allocation rows taken out and every summary recounted from the rows left. */
  const withoutAllocation = (text: string): string => {
    const doc = JSON.parse(text) as { candidates: Array<{ geometry: { rows: Array<{ code: string; state: string }>; summary: Record<string, number> } | null }> };
    for (const c of doc.candidates) {
      if (c.geometry === null) continue;
      c.geometry.rows = c.geometry.rows.filter((r) => !ALLOCATION_CODES.includes(r.code));
      const s = c.geometry.summary;
      for (const k of Object.keys(s)) s[k] = 0;
      for (const r of c.geometry.rows) {
        if (r.state === 'pass') s.pass++;
        else if (r.state === 'fail') s.fail++;
        else if (r.state === 'undeclared') s.undeclared++;
        else if (r.state === 'refused') s.refused++;
        else s.notMeasurable++;
      }
      s.measured = s.pass + s.fail;
    }
    return `${JSON.stringify(doc, null, 2)}\n`;
  };
  const fmt = (v: number, places: number): string => v.toFixed(places);

  // --- MQ120: §8's separations, read off the six fixtures ------------------------------------------------------------
  {
    const probes: string[] = [];
    const lines: string[] = [];
    for (const f of alFx) {
      const rep = alReports.get(f.id)!;
      const rows = alRows(rep);
      if (rows.length !== 5 || rows.some((r) => r.state !== 'undeclared' || r.bound !== null || r.allocation?.reading === undefined)) {
        probes.push(`${f.id}: ${rows.map(mqSay).join('; ')} — not five undeclared rows with a reading and no bound`);
      }
      lines.push(`${f.id} ${ALLOCATION_CODES.map((c) => `${c.slice(3)} ${alValue(rep, c)}`).join(' ')}`);
    }
    /** One row's separation: every must-accept on one side of every must-flag, and the two extremes §8 prints. */
    const separates = (code: string, accept: Array<AlFixture['id']>, flag: Array<AlFixture['id']>, flagIsHigh: boolean, printed: [string, string], places: number, read?: (f: AlFixture) => MeshQualityReport): string | null => {
      const a = readOn(accept, code, read);
      const g = readOn(flag, code, read);
      const worstAccept = flagIsHigh ? Math.max(...a) : Math.min(...a);
      const bestFlag = flagIsHigh ? Math.min(...g) : Math.max(...g);
      const apart = flagIsHigh ? worstAccept < bestFlag : worstAccept > bestFlag;
      const said = `${code}: must-accept [${accept.join(', ')}] worst ${worstAccept}, must-flag [${flag.join(', ')}] best ${bestFlag}`;
      if (!apart) return `${said} — not separated`;
      if (fmt(worstAccept, places) !== printed[0] || fmt(bestFlag, places) !== printed[1]) return `${said} — §8 prints ${printed[0]} → ${printed[1]}`;
      return null;
    };
    const checks = (read?: (f: AlFixture) => MeshQualityReport, gradation?: number): string[] =>
      [
        separates('MQ_GRADE', ['F+', 'N2', 'N3', 'N4'], ['N1', 'N2a'], true, ['0.998', '2.694'], 3, read),
        separates('MQ_MIN_ANGLE_P10', ['F+', 'N2', 'N2a', 'N3', 'N4'], ['N1'], false, ['17.10', '3.53'], 2, read),
        separates('MQ_ALLOCATION_CONTRAST', ['F+', 'N2', 'N2a', 'N3'], ['N1', 'N4'], true, [gradation === 1.64 ? '0.124' : '0.000', '0.510'], 3, read),
      ].filter((p): p is string => p !== null);
    probes.push(...checks());
    // §8: "holds for gradation G 0.5–1.64 (accept ≤ 0.124)".
    for (const gradation of [0.5, 1.0, 1.64]) {
      const at = new Map(alFx.map((f) => [f.id, measureMeshQuality(alInput(f, { motionAmplitude: alAmplitude(gradation) }))]));
      const sep = separates('MQ_ALLOCATION_CONTRAST', ['F+', 'N2', 'N2a', 'N3'], ['N1', 'N4'], true, [gradation === 1.64 ? '0.124' : fmt(Math.max(...readOn(['F+', 'N2', 'N2a', 'N3'], 'MQ_ALLOCATION_CONTRAST', (f) => at.get(f.id)!)), 3), '0.510'], 3, (f) => at.get(f.id)!);
      if (sep !== null) probes.push(`gradation ${gradation}: ${sep}`);
    }
    // N3 and N4 are one mesh: the geometry rows read alike, and only the contrast tells them apart.
    const [n3, n4] = [alReports.get('N3')!, alReports.get('N4')!];
    for (const code of ['MQ_GRADE', 'MQ_MIN_ANGLE_P10']) if (alValue(n3, code) !== alValue(n4, code)) probes.push(`${code} reads N3 ${alValue(n3, code)} and N4 ${alValue(n4, code)} on one mesh`);
    // The plant: the deformation need dropped — the reading §8 rejected — has to lose a separation.
    const planted = new Map(alFx.map((f) => [f.id, measureMeshQualityPlanted(alInput(f), 'contrast-without-amplitude')]));
    const plantedSaid = checks((f) => planted.get(f.id)!);
    if (plantedSaid.length === 0) probes.push('planted contrast-without-amplitude: every separation still held, so the separations do not read the amplitude');
    const held = probes.length === 0;
    say(
      'MQ120_THE_ALLOCATION_ROWS_SEPARATE_SECTION_8S_FIXTURES_AT_THE_FIGURES_IT_PRINTS_AND_EVERY_ROW_IS_UNDECLARED',
      held,
      probeDetail(held, probes, `${lines.join('; ')} — grade 0.998 → 2.694, P10 17.10° → 3.53°, Δ 0.000 → 0.510 (0.124 → 0.510 at gradation 1.64), N3 and N4 alike but for Δ; planted contrast-without-amplitude: ${plantedSaid.join('; ')}`),
      'issue #1280 and §8: each row is reported because it separates fixtures built to be accepted from fixtures built to be flagged — read off this build, not restated — and the dense-share reading separates nothing without a declared amplitude',
    );
  }

  // --- MQ121: grade, P10 and the load equal the suite's own derivation ------------------------------------------------
  {
    const probes: string[] = [];
    /** The suite's own readings — not the module's code read twice. */
    const own = (mesh: SourceMesh): { grade: number; gradeEdge: string; p10: number; load: number } => {
      const edges = new Map<string, [number, number]>();
      for (let t = 0; t < mesh.triangles.length; t += 3) {
        for (const [a, b] of [
          [mesh.triangles[t], mesh.triangles[t + 1]],
          [mesh.triangles[t + 1], mesh.triangles[t + 2]],
          [mesh.triangles[t + 2], mesh.triangles[t]],
        ]) {
          const k: [number, number] = a < b ? [a, b] : [b, a];
          edges.set(`${k[0]},${k[1]}`, k);
        }
      }
      const sorted = [...edges.values()].sort((p, q) => p[0] - q[0] || p[1] - q[1]);
      const lens = new Map<number, number[]>();
      for (const [a, b] of sorted) {
        const L = alDistance(mesh.points[a], mesh.points[b]);
        lens.set(a, [...(lens.get(a) ?? []), L]);
        lens.set(b, [...(lens.get(b) ?? []), L]);
      }
      const h = (v: number): number => lens.get(v)!.reduce((s, x) => s + x, 0) / lens.get(v)!.length;
      let grade = -1;
      let gradeEdge = '';
      let load = 0;
      for (const [a, b] of sorted) {
        const L = alDistance(mesh.points[a], mesh.points[b]);
        const g = Math.abs(h(a) - h(b)) / L;
        if (g > grade) {
          grade = g;
          gradeEdge = `${a},${b}`;
        }
        const share = (v: number): number => mesh.weights![v].find((x) => x.bone === 'b')?.weight ?? 0;
        load = Math.max(load, (L * Math.abs(share(a) - share(b)) * AL_THETA) / 4);
      }
      const angles: number[] = [];
      for (let t = 0; t < mesh.triangles.length; t += 3) {
        const [A, B, C] = [mesh.points[mesh.triangles[t]], mesh.points[mesh.triangles[t + 1]], mesh.points[mesh.triangles[t + 2]]];
        const [a, b, c] = [alDistance(B, C), alDistance(A, C), alDistance(A, B)];
        const at = (o: number, p: number, q: number): number => (Math.acos(Math.max(-1, Math.min(1, (p * p + q * q - o * o) / (2 * p * q)))) * 180) / Math.PI;
        angles.push(Math.min(at(a, b, c), at(b, a, c), at(c, a, b)));
      }
      const ranked = angles.slice().sort((x, y) => x - y);
      return { grade, gradeEdge, p10: ranked[Math.round((ranked.length - 1) * 0.1)], load };
    };
    const lines: string[] = [];
    const disagree = (read: (f: AlFixture) => MeshQualityReport): string[] => {
      const out: string[] = [];
      for (const f of alFx) {
        const o = own(f.mesh);
        const rep = read(f);
        const gradeRow = mqRow(rep, 'MQ_GRADE');
        if (Math.abs((gradeRow?.value ?? NaN) - o.grade) > 1e-6 || JSON.stringify(gradeRow?.worst?.at.edge) !== `[${o.gradeEdge}]`) out.push(`${f.id}: ${mqSay(gradeRow)}, the suite reads ${r6(o.grade)} at [${o.gradeEdge}]`);
        if (Math.abs((alValue(rep, 'MQ_MIN_ANGLE_P10') ?? NaN) - o.p10) > 1e-6) out.push(`${f.id}: MQ_MIN_ANGLE_P10 ${alValue(rep, 'MQ_MIN_ANGLE_P10')}, the suite reads ${r6(o.p10)}`);
        if (Math.abs((alValue(rep, 'MQ_DEFORM_LOAD') ?? NaN) - o.load) > 1e-6) out.push(`${f.id}: MQ_DEFORM_LOAD ${alValue(rep, 'MQ_DEFORM_LOAD')}, the suite reads ${r6(o.load)}`);
      }
      return out;
    };
    probes.push(...disagree((f) => alReports.get(f.id)!));
    for (const f of alFx) {
      const o = own(f.mesh);
      lines.push(`${f.id} grade ${r6(o.grade)} P10 ${r6(o.p10)} load ${r6(o.load)}`);
    }
    const caught: string[] = [];
    for (const plant of ['grade-undivided', 'p10-is-min', 'load-without-theta'] as AllocationPlant[]) {
      const said = disagree((f) => measureMeshQualityPlanted(alInput(f), plant));
      if (said.length === 0) probes.push(`planted ${plant}: every reading still agreed with the suite's`);
      else caught.push(`${plant} (${said[0]})`);
    }
    const held = probes.length === 0;
    say(
      'MQ121_GRADE_MIN_ANGLE_P10_AND_DEFORM_LOAD_EQUAL_THE_SUITES_OWN_DERIVATION_ON_EVERY_FIXTURE',
      held,
      probeDetail(held, probes, `${lines.join('; ')}, each equal to its row and the grade at the same edge; planted: ${caught.join('; ')}`),
      'issue #1280: a row is its definition — max |h_u − h_v| / L with h the mean incident edge, the nearest-rank tenth percentile of the smallest angles, the largest L · Δshare · θ / 4 — read by a second implementation (the law of cosines, a string-keyed edge set), so a wrong reading is not compared with itself',
    );
  }

  // --- MQ122: what each row needs, and the sentence it says when the input does not give it ------------------------
  {
    const probes: string[] = [];
    const n4 = byId('N4');
    const stateOf = (rep: MeshQualityReport): string => alRows(rep).map((r) => `${r.code.slice(3)} ${r.state}`).join(', ');
    const missingSaid = (label: string, rep: MeshQualityReport, codes: string[], words: string): string[] => {
      const out: string[] = [];
      for (const code of ALLOCATION_CODES) {
        const row = mqRow(rep, code);
        const missing = codes.includes(code);
        if (missing && (row?.state !== 'not-measurable' || !(row.reason ?? '').includes(words) || row.value !== null)) out.push(`${label}: ${mqSay(row)} — not not-measurable naming "${words}": ${row?.reason}`);
        if (!missing && row?.state !== 'undeclared') out.push(`${label}: ${mqSay(row)} — ${row?.reason ?? ''}, not undeclared`);
      }
      return out;
    };
    const expectMissing = (label: string, rep: MeshQualityReport, codes: string[], words: string): void => {
      probes.push(...missingSaid(label, rep, codes, words));
    };
    const leftOut = measureMeshQuality(alInput(n4, { motionAmplitude: undefined }));
    expectMissing('motionAmplitude left out', leftOut, ['MQ_ALLOCATION_CONTRAST', 'MQ_DEFORM_LOAD'], 'motionAmplitude is not declared');
    if ('motionAmplitude' in leftOut.effective) probes.push('motionAmplitude left out is echoed in effective');
    const declaredNull = measureMeshQuality(alInput(n4, { motionAmplitude: null }));
    expectMissing('motionAmplitude null', declaredNull, ['MQ_ALLOCATION_CONTRAST', 'MQ_DEFORM_LOAD'], 'declared absent (null)');
    if (declaredNull.effective.motionAmplitude !== null) probes.push('motionAmplitude null is not echoed as null');
    expectMissing('motionAmplitude given', alReports.get('N4')!, [], '');
    const unweighted = measureMeshQuality(alInput(n4, { source: { ...n4.mesh, weights: null } }));
    expectMissing('source.weights null', unweighted, ['MQ_ALLOCATION_CONTRAST', 'MQ_DEFORM_LOAD'], 'source.weights is null');
    const noDelta = measureMeshQuality(alInput(n4, { targets: { artFit: null, maxBoundaryDeviation: null, regions: [] } }));
    expectMissing('maxBoundaryDeviation null', noDelta, ['MQ_ALLOCATION_CONTRAST', 'MQ_BOUNDARY_NECESSARY'], 'targets.maxBoundaryDeviation is null');
    const noReference = measureMeshQuality(alInput(n4, { referenceHull: null }));
    expectMissing('referenceHull null', noReference, ['MQ_BOUNDARY_NECESSARY'], 'no referenceHull was given');
    // A third bone the track does not move: `b`'s share is `c`'s at x >= 128, so the edges across x = 128 move a share
    // between `c` and both of the others — pairs no track declares.
    const threeBone: SourceMesh = { ...n4.mesh, weights: n4.mesh.weights!.map((v, i) => (n4.mesh.points[i][0] >= 128 ? v.map((x) => (x.bone === 'b' ? { bone: 'c', weight: x.weight } : x)) : v)) };
    const undeclaredPair = measureMeshQuality(alInput(n4, { source: threeBone }));
    expectMissing('a pair no track declares', undeclaredPair, ['MQ_ALLOCATION_CONTRAST', 'MQ_DEFORM_LOAD'], 'and "c", and a share moves between them across');
    const declaredToo = measureMeshQuality(
      alInput(n4, {
        source: threeBone,
        motionAmplitude: {
          ...alAmplitude(),
          tracks: [
            ...alAmplitude().tracks,
            {
              track: 'still',
              pairs: [
                { bones: ['c', 'b'], theta: 0 },
                { bones: ['a', 'c'], theta: 0 },
              ],
              epsilon: 1,
            },
          ],
        },
      }),
    );
    expectMissing('the same pair declared with θ 0', declaredToo, [], '');
    // The plants: the rejected reading measured without an amplitude, and an undeclared pair read as rigid.
    const plantedAbsent = measureMeshQualityPlanted(alInput(n4, { motionAmplitude: undefined }), 'contrast-without-amplitude');
    if (missingSaid('planted', plantedAbsent, ['MQ_ALLOCATION_CONTRAST', 'MQ_DEFORM_LOAD'], 'motionAmplitude is not declared').length === 0) probes.push('planted contrast-without-amplitude: the left-out check still held');
    const plantedRigid = measureMeshQualityPlanted(alInput(n4, { source: threeBone }), 'undeclared-pair-is-rigid');
    if (missingSaid('planted', plantedRigid, ['MQ_ALLOCATION_CONTRAST', 'MQ_DEFORM_LOAD'], 'and "c", and a share moves between them across').length === 0) probes.push('planted undeclared-pair-is-rigid: the undeclared-pair check still held');
    const held = probes.length === 0;
    say(
      'MQ122_CONTRAST_AND_LOAD_ARE_NOT_MEASURABLE_WITHOUT_A_DECLARED_AMPLITUDE_OR_WEIGHTS_OR_FOR_AN_UNDECLARED_PAIR_NAMING_THE_FIELD',
      held,
      probeDetail(
        held,
        probes,
        `left out: ${stateOf(leftOut)}; null: ${stateOf(declaredNull)}, echoed null; given: ${stateOf(alReports.get('N4')!)}; unweighted, no deviation bound, no reference hull and a share moving to a bone \`c\` no track declares each leave exactly the rows that read them not-measurable with the reason naming the field or the pair; those pairs declared at θ 0 are measured (${mqRow(declaredToo, 'MQ_DEFORM_LOAD')?.value} px); planted, the rejected reading reads ${mqRow(plantedAbsent, 'MQ_ALLOCATION_CONTRAST')?.value} without an amplitude and the undeclared pair ${mqRow(plantedRigid, 'MQ_DEFORM_LOAD')?.value} as if rigid — each caught as not the tree's not-measurable`,
      ),
      '§8 and rig-parts#126 (Q2): without {θ, ε} no reading of justification separates anything (the dense share reads 0.920 on the even fixture and 0.981 on the worst), so such a row is not-measurable, never a pass; and no amplitude is assumed for a pair the caller did not declare',
    );
  }

  // --- MQ123: the rows never block, never pass, never count towards acceptance -------------------------------------
  {
    const probes: string[] = [];
    const strictFit: ArtFitBounds = { minCoverage: 1, maxOvershoot: 3, maxUndercut: 0 };
    const subjects: Array<[string, MeshMeasureInput]> = [
      ...alFx.map((f): [string, MeshMeasureInput] => [f.id, alInput(f, { targets: { artFit: strictFit, maxBoundaryDeviation: 1, minAngle: 0, regions: f.regions } })]),
      ['exact', mqInput(rectMask, frame, exact, { artFit: strict, maxBoundaryDeviation: 0, regions: [] }, { referenceHull: hull })],
      ['lattice, a region', mqInput(rectMask, frame, twoBone, { artFit: strict, maxBoundaryDeviation: 0, regions: [dense] }, { referenceHull: hull, motionAmplitude: { tracks: [{ track: 't', pairs: [{ bones: ['a', 'b'], theta: 0.1 }], epsilon: 0.5 }], gradation: 1 } })],
    ];
    const verdicts: string[] = [];
    const compareWith = (plant: AllocationPlant | null): string[] => {
      const out: string[] = [];
      for (const [label, input] of subjects) {
        const rep = plant === null ? measureMeshQuality(input) : measureMeshQualityPlanted(input, plant);
        const base = measureMeshQualityPlanted(input, 'omit-rows');
        const c = rep.candidates[0];
        const b = base.candidates[0];
        if (c.accepted !== b.accepted || c.geometry?.verdict !== b.geometry?.verdict || c.geometry?.summary.pass !== b.geometry?.summary.pass || c.geometry?.summary.fail !== b.geometry?.summary.fail) {
          out.push(`${label}: accepted ${c.accepted} verdict ${c.geometry?.verdict} pass ${c.geometry?.summary.pass} fail ${c.geometry?.summary.fail}, without the rows ${b.accepted} ${b.geometry?.verdict} ${b.geometry?.summary.pass} ${b.geometry?.summary.fail}`);
        }
        for (const r of alRows(rep)) if (r.bound !== null || (r.state !== 'undeclared' && r.state !== 'not-measurable')) out.push(`${label}: ${mqSay(r)}`);
        if (plant === null) verdicts.push(`${label} ${c.geometry?.verdict}/${c.accepted ? 'accepted' : 'not accepted'}`);
      }
      return out;
    };
    probes.push(...compareWith(null));
    // The reduction: its result report carries the rows, and no step stops on one.
    const reduced = alRows(rpFull.report);
    const end = rpFull.report.termination;
    if (reduced.length !== 5) probes.push(`the reduction's report carries ${reduced.length} allocation rows, not 5`);
    if (end === null || !('blockingConstraint' in end) || ALLOCATION_CODES.some((c) => end.blockingConstraint.includes(c))) probes.push(`the reduction ended ${mqSayEnd(end)}`);
    if (!rpFull.report.candidates[0].accepted) probes.push('the reduction\'s result is not accepted');
    const plantedSaid = compareWith('rows-required');
    if (plantedSaid.length === 0) probes.push('planted rows-required: every verdict unchanged, so the comparison cannot see a required row');
    const held = probes.length === 0;
    say(
      'MQ123_NO_ALLOCATION_ROW_IS_REQUIRED_SO_NONE_BLOCKS_A_STEP_PASSES_OR_MOVES_A_VERDICT',
      held,
      probeDetail(held, probes, `${verdicts.join(', ')} — each the verdict, acceptance and pass/fail counts of the same report without the rows; the reduction's result carries the five and ends ${mqSayEnd(end)}; planted rows-required: ${plantedSaid[0]}`),
      'issue #1280 and rig-parts#126 (Q7): parts declares a bound on none of the five, so each is undeclared or not-measurable — out of the pass count, never required, never the constraint a step is refused on',
    );
  }

  // --- MQ124: the opt-out — every report is today's but for the five rows ------------------------------------------
  {
    const probes: string[] = [];
    const rpRef = rpSource.points.slice(0, rpSource.hull);
    const subjects: Array<[string, MeshMeasureInput]> = [
      ['exact', mqInput(rectMask, frame, exact, noTargets)],
      ['pushed-out against its hull', mqInput(rectMask, frame, pushed, { artFit: strict, maxBoundaryDeviation: 0, regions: [] }, { referenceHull: hull })],
      ['lattice, two bones, a region', mqInput(rectMask, frame, twoBone, { artFit: strict, maxBoundaryDeviation: 0, regions: [dense] })],
      ['the reproducer, its own hull', mqInput(rpMask, mqFrame(MV_W, MV_H), rpSource, { artFit: rpStrict, maxBoundaryDeviation: 1, regions: [] }, { referenceHull: rpRef })],
      ...alFx.map((f): [string, MeshMeasureInput] => [f.id, alInput(f, { motionAmplitude: undefined })]),
    ];
    const sizes: string[] = [];
    const differing = (plant: AllocationPlant | null): string[] => {
      const out: string[] = [];
      for (const [label, input] of subjects) {
        const copy: MeshMeasureInput = { ...input, source: { ...input.source, triangles: input.source.triangles.slice() } };
        const full = writeMeshQualityReport(plant === null ? measureMeshQuality(copy) : measureMeshQualityPlanted(copy, plant));
        const base = writeMeshQualityReport(measureMeshQualityPlanted(input, 'omit-rows'));
        if (withoutAllocation(full) !== base) out.push(`${label}: the report without its allocation rows is not the report the tree writes without them`);
        if (plant === null) sizes.push(`${label} ${base.length} + ${full.length - base.length}`);
      }
      return out;
    };
    probes.push(...differing(null));
    const plantedSaid = differing('mutates-input');
    if (plantedSaid.length === 0) probes.push('planted mutates-input: every report still matched, so the comparison cannot see a measurement that changes its input');
    const held = probes.length === 0;
    say(
      'MQ124_EVERY_REPORT_WITHOUT_ITS_FIVE_ALLOCATION_ROWS_IS_THE_REPORT_WITHOUT_THEM_BYTE_FOR_BYTE',
      held,
      probeDetail(held, probes, `bytes without the rows + bytes they add: ${sizes.join(', ')} — each identical once the five rows are taken out and the summary recounted; planted mutates-input: ${plantedSaid.length} of ${subjects.length} caught, first ${plantedSaid[0]}`),
      'issue #1280: the opt-out path — an existing caller declares nothing new and reads every row it read before, byte for byte; measured on the recorded consumer inputs out of suite (docs/MESH_REDUCTION.md §8, implemented)',
    );
  }

  // --- MQ125: B* — an outline of that many reference hull vertices holds every static row ---------------------------
  {
    const probes: string[] = [];
    const lines: string[] = [];
    const fit: ArtFitBounds = { minCoverage: 1, maxOvershoot: null, maxUndercut: 0 };
    const outlineFails = (f: AlFixture, plant: AllocationPlant | null): string | null => {
      const ref = alHull(f);
      const mask = alMasks.get(f.id)!;
      const found = boundaryNecessity(ref, 1, { mask, bits: Uint8Array.from(mask.alpha, (a) => (a >= 1 ? 1 : 0)), scale: 1 }, plant);
      const pts = found.path.map((i) => ref[i]);
      const outline = mqMesh(pts, earClip(pts), pts.length, AL_H, AL_W);
      const rep = measureMeshQuality(mqInput(mask, alFrame, outline, { artFit: fit, maxBoundaryDeviation: 1, regions: [] }, { referenceHull: ref }));
      const bad = ['MQ_COVERAGE', 'MQ_UNDERCUT', 'MQ_BOUNDARY_DEVIATION', 'MQ_ORIENTATION', 'MQ_DEGENERATE'].map((c) => mqRow(rep, c)).filter((r) => r?.state !== 'pass');
      if (plant === null) lines.push(`${f.id} B* ${found.count} of ${ref.length} (${found.tests} of at most ${found.bound} shortcuts tested)`);
      if (plant === null && found.tests > found.bound) probes.push(`${f.id}: ${found.tests} shortcuts tested against a bound of ${found.bound}`);
      return bad.length === 0 ? null : `${f.id}: B* ${found.count} outline ${bad.map(mqSay).join('; ')}`;
    };
    for (const f of alFx) {
      const said = outlineFails(f, null);
      if (said !== null) probes.push(said);
      const row = mqRow(alReports.get(f.id)!, 'MQ_BOUNDARY_NECESSARY');
      const search = row?.allocation?.search;
      if (search === undefined || search.bound !== f.mesh.hull * (f.mesh.hull - 2)) probes.push(`${f.id}: the row's search is ${JSON.stringify(search)}, not tests against n × (n − 2) = ${f.mesh.hull * (f.mesh.hull - 2)}`);
    }
    // A rectangle sampled along its sides keeps its four corners and nothing else.
    for (const id of ['F+', 'N1', 'N3', 'N4'] as const) {
      const v = alValue(alReports.get(id)!, 'MQ_BOUNDARY_NECESSARY');
      if (v !== 4) probes.push(`${id}: B* ${v} on a rectangle's outline, not its 4 corners`);
    }
    // The reproducer's strict run keeps exactly B* boundary vertices (§8) — read off the reduction's own report.
    const kept = rpFull.report.candidates[0].counts?.boundaryVertices;
    const necessary = mqRow(rpFull.report, 'MQ_BOUNDARY_NECESSARY');
    if (necessary?.value !== kept) probes.push(`the strict run keeps ${kept} boundary vertices and its report reads ${mqSay(necessary)}`);
    const planted = alFx.map((f) => outlineFails(f, 'bstar-ignores-art')).filter((p): p is string => p !== null);
    if (planted.length === 0) probes.push('planted bstar-ignores-art: every outline still held its rows, so the art test is not what keeps them');
    const held = probes.length === 0;
    say(
      'MQ125_AN_OUTLINE_OF_B_STAR_REFERENCE_HULL_VERTICES_HOLDS_COVERAGE_UNDERCUT_AND_DEVIATION_AND_THE_SEARCH_STAYS_UNDER_ITS_BOUND',
      held,
      probeDetail(held, probes, `${lines.join('; ')} — each outline, ear-clipped, passes coverage, undercut, deviation, orientation and degeneracy against its reference; a rectangle's is its 4 corners; the reproducer's strict run keeps ${kept} = B* ${necessary?.value} (worst ${JSON.stringify(necessary?.worst?.at)}); planted bstar-ignores-art: ${planted[0]}`),
      '§8: B* is the number that says boundary is kept beyond what the silhouette needs — so the outline it counts has to be one every static row holds, and its search has to be bounded (n × (n − 2) shortcut tests)',
    );
  }

  // --- MQ126: one input, one text — and the amplitude echoed in the type's key order --------------------------------
  {
    const probes: string[] = [];
    const n2 = byId('N2');
    const text = writeMeshQualityReport(measureMeshQuality(alInput(n2)));
    if (writeMeshQualityReport(measureMeshQuality(alInput(n2))) !== text) probes.push('two measurements of one input wrote different bytes');
    const a = alAmplitude();
    const reversed = {
      gradation: a.gradation,
      tracks: a.tracks.map((t) => ({ epsilon: t.epsilon, pairs: t.pairs.map((p) => ({ theta: p.theta, bones: p.bones })), track: t.track })),
    } as MotionAmplitude;
    if (writeMeshQualityReport(measureMeshQuality(alInput(n2, { motionAmplitude: reversed }))) !== text) probes.push('the amplitude built in reverse key order wrote different bytes');
    const echo = /"motionAmplitude": \{\s*"tracks": \[\s*\{\s*"track": "bend",\s*"pairs": \[\s*\{\s*"bones": \[\s*"a",\s*"b"\s*\],\s*"theta": [0-9.e-]+\s*\}\s*\],\s*"epsilon": [0-9.e-]+\s*\}\s*\],\s*"gradation": [0-9.e-]+\s*\}/;
    if (!echo.test(text)) probes.push('effective.motionAmplitude is not written tracks, track, pairs, bones, theta, epsilon, gradation');
    const allocationKeys = (text.match(/"allocation": \{\s*"reading"/g) ?? []).length;
    if (allocationKeys !== 5) probes.push(`"allocation" is written ${allocationKeys} times, reading first; required once on each of the five rows`);
    const moved = writeMeshQualityReport(measureMeshQuality(alInput(n2, { motionAmplitude: { ...a, tracks: [{ ...a.tracks[0], pairs: [{ bones: ['a', 'b'], theta: AL_THETA * 2 }] }] } })));
    if (moved === text) probes.push('doubling θ did not change the bytes, so the comparison above compared nothing');
    const leftOut = writeMeshQualityReport(measureMeshQuality(alInput(n2, { motionAmplitude: undefined })));
    if (leftOut.includes('"motionAmplitude"')) probes.push('motionAmplitude left out is written');
    const held = probes.length === 0;
    say(
      'MQ126_THE_ALLOCATION_ROWS_AND_THE_AMPLITUDE_ECHO_ARE_BYTE_IDENTICAL_FOR_ONE_INPUT_IN_ANY_KEY_ORDER',
      held,
      probeDetail(held, probes, `${text.length} bytes twice, and again from the amplitude built in reverse key order; the echo in the type's order, "allocation" on the five rows only, reading first; θ doubled changes the bytes; left out, no echo`),
      "A18's standard and MQ25's: the bytes depend on the values alone, never on the key order an input object was built in — the new field and the new row detail are rebuilt like every other object of the document",
    );
  }

  // --- MQ127: a malformed amplitude is refused by name ---------------------------------------------------------------
  {
    const probes: string[] = [];
    const n4 = byId('N4');
    const a = alAmplitude();
    const track = a.tracks[0];
    const cases: Array<[string, unknown, string]> = [
      ['not an object', 5, 'motionAmplitude is 5'],
      ['tracks not a list', { gradation: 1, tracks: {} }, 'motionAmplitude is'],
      ['gradation a string', { ...a, gradation: '0.75' }, 'motionAmplitude.gradation is "0.75"'],
      ['gradation negative', { ...a, gradation: -1 }, 'motionAmplitude.gradation is -1'],
      ['gradation NaN', { ...a, gradation: NaN }, 'motionAmplitude.gradation is NaN'],
      ['gradation infinite', { ...a, gradation: Infinity }, 'motionAmplitude.gradation is Infinity'],
      ['a track unnamed', { ...a, tracks: [{ ...track, track: '' }] }, 'motionAmplitude.tracks[0] is'],
      ['epsilon 0', { ...a, tracks: [{ ...track, epsilon: 0 }] }, 'motionAmplitude.tracks[0].epsilon is 0'],
      ['epsilon left out', { ...a, tracks: [{ track: 'bend', pairs: track.pairs }] }, 'motionAmplitude.tracks[0].epsilon is undefined'],
      ['theta negative', { ...a, tracks: [{ ...track, pairs: [{ bones: ['a', 'b'], theta: -0.1 }] }] }, 'motionAmplitude.tracks[0].pairs[0].theta is -0.1'],
      ['one bone', { ...a, tracks: [{ ...track, pairs: [{ bones: ['a'], theta: 0.1 }] }] }, 'motionAmplitude.tracks[0].pairs[0].bones is ["a"]'],
      ['a bone with itself', { ...a, tracks: [{ ...track, pairs: [{ bones: ['a', 'a'], theta: 0.1 }] }] }, 'motionAmplitude.tracks[0].pairs[0].bones is ["a","a"]'],
    ];
    const seen: string[] = [];
    for (const [label, value, words] of cases) {
      const refusal = refusalOf(alInput(n4, { motionAmplitude: value as MotionAmplitude }));
      if (refusal === null || refusal.code !== 'REDUCE_INPUT_MISSING' || !refusal.message.includes(words) || !refusal.message.includes('probe-slot/probe')) probes.push(`${label}: ${refusal === null ? 'admitted' : `${refusal.code}: ${refusal.message}`} — not refused naming "${words}"`);
      else seen.push(label);
    }
    for (const [label, value] of [
      ['left out', undefined],
      ['null', null],
      ['no tracks', { tracks: [], gradation: 0 }],
      ['gradation left out', { tracks: a.tracks }],
      ['gradation null', { tracks: a.tracks, gradation: null }],
    ] as Array<[string, MotionAmplitude | null | undefined]>) {
      const refusal = refusalOf(alInput(n4, { motionAmplitude: value }));
      if (refusal !== null) probes.push(`${label}: refused ${refusal.code}: ${refusal.message}`);
    }
    const held = probes.length === 0;
    say(
      'MQ127_A_MOTION_AMPLITUDE_THAT_IS_NOT_A_MOTION_AMPLITUDE_IS_REFUSED_NAMING_THE_FIELD',
      held,
      probeDetail(held, probes, `${seen.join(', ')} — each refused REDUCE_INPUT_MISSING naming the field and the attachment, a non-finite gradation by its own value rather than JSON's null; left out, null, a declaration of no track, and gradation left out or null admitted (MQ128 reads what those two leave unmeasured)`),
      'issue #1280: the declaration has no default inside the operation — a field the rows would read is either a number they can use or a refusal by name, never a value filled in; issue #1291: gradation is the author\'s, so left out or null it is admitted and named by the one row that reads it',
    );
  }

  // --- MQ128 (#1291): gradation is the author's — without it the load is measured and Δ names the field ---------------
  {
    const probes: string[] = [];
    const n4 = byId('N4');
    const a = alAmplitude();
    const withG = alReports.get('N4')!;
    const leftOut = measureMeshQuality(alInput(n4, { motionAmplitude: { tracks: a.tracks } }));
    const declaredNull = measureMeshQuality(alInput(n4, { motionAmplitude: { tracks: a.tracks, gradation: null } }));
    /** Every row but Δ, and the verdict: what an absent gradation may not move. */
    const besideContrast = (rep: MeshQualityReport): string => JSON.stringify([mqRows(rep).filter((r) => r.code !== 'MQ_ALLOCATION_CONTRAST'), rep.candidates[0]?.geometry?.verdict, rep.candidates[0]?.accepted]);
    const words = { leftOut: 'motionAmplitude.gradation is not declared (the field is left out)', declaredNull: 'motionAmplitude.gradation is declared absent (null)' };
    for (const [label, rep, said] of [
      ['left out', leftOut, words.leftOut],
      ['null', declaredNull, words.declaredNull],
    ] as Array<[string, MeshQualityReport, string]>) {
      const contrast = mqRow(rep, 'MQ_ALLOCATION_CONTRAST');
      if (contrast?.state !== 'not-measurable' || contrast.value !== null || !(contrast.reason ?? '').includes(said)) probes.push(`gradation ${label}: ${mqSay(contrast)} (${contrast?.reason}) — required not-measurable naming "${said}"`);
      const load = mqRow(rep, 'MQ_DEFORM_LOAD');
      if (load?.state !== 'undeclared' || JSON.stringify(load) !== JSON.stringify(mqRow(withG, 'MQ_DEFORM_LOAD'))) probes.push(`gradation ${label}: ${mqSay(load)} — required the load the amplitude with gradation reads, ${mqSay(mqRow(withG, 'MQ_DEFORM_LOAD'))}`);
      if (besideContrast(rep) !== besideContrast(withG)) probes.push(`gradation ${label}: a row other than MQ_ALLOCATION_CONTRAST, the verdict or the acceptance moved`);
    }
    // The echo says which: no key for a gradation left out, null for one declared absent.
    const echoed = (rep: MeshQualityReport): string => JSON.stringify(JSON.parse(writeMeshQualityReport(rep)).effective.motionAmplitude);
    const echoLeftOut = echoed(leftOut);
    const echoNull = echoed(declaredNull);
    if (echoLeftOut.includes('gradation')) probes.push(`gradation left out is echoed: ${echoLeftOut}`);
    if (!echoNull.endsWith(',"gradation":null}')) probes.push(`gradation null is echoed ${echoNull}; required "gradation": null, last`);
    // The plants: an absent gradation read at the fixtures' 0.75, and the load refused for want of it.
    const defaulted = mqRow(measureMeshQualityPlanted(alInput(n4, { motionAmplitude: { tracks: a.tracks } }), 'gradation-defaulted'), 'MQ_ALLOCATION_CONTRAST');
    if (defaulted?.state === 'not-measurable') probes.push('planted gradation-defaulted: Δ still not-measurable, so the plant did not reach the row');
    else if (defaulted?.state !== 'undeclared' || defaulted.value !== mqRow(withG, 'MQ_ALLOCATION_CONTRAST')?.value) probes.push(`planted gradation-defaulted: ${mqSay(defaulted)} — not the value at 0.75, so the plant is not the default it names`);
    const loadPlanted = mqRow(measureMeshQualityPlanted(alInput(n4, { motionAmplitude: { tracks: a.tracks } }), 'load-needs-gradation'), 'MQ_DEFORM_LOAD');
    if (loadPlanted?.state !== 'not-measurable') probes.push('planted load-needs-gradation: the load still measured');
    const held = probes.length === 0;
    say(
      'MQ128_AN_AMPLITUDE_WITHOUT_GRADATION_MEASURES_THE_LOAD_AND_LEAVES_THE_CONTRAST_NOT_MEASURABLE_NAMING_GRADATION',
      held,
      probeDetail(
        held,
        probes,
        `N4, the amplitude without gradation: MQ_DEFORM_LOAD ${mqRow(leftOut, 'MQ_DEFORM_LOAD')?.value} px as with it, MQ_ALLOCATION_CONTRAST not-measurable naming the field left out; with gradation null, the same, naming it declared absent; every other row, the verdict and the acceptance those of the amplitude with gradation; echoed ${echoLeftOut} and ${echoNull}; planted, an absent gradation read at 0.75 measures Δ ${defaulted?.value}, and the load refused for want of it reads ${loadPlanted?.state} — each caught`,
      ),
      'issue #1291 (rig-parts#126, the STOP): §8 measured that G derives from nothing a rig declares and that Δ moves with it, so no default is chosen — a caller with θ and ε and no G still reads the load, which never reads G, and Δ says which field it is missing',
    );
  }

  // --- MQ129 (#1291): G is a reading's input, not a constant either limit can stand in for -------------------------
  // §8 *G — what it derives from*: the two constant-free readings of the need field each lose a separation — carried at
  // its source only (G → ∞, read at 1e12, finite so the validator admits it) flags the must-accept N2 at §8's bar, and
  // carried everywhere (G = 0) leaves nothing removable on MQ79's motion-accepted replay — and inside the range the
  // fixtures allow, MQ79's uniformly over-dense source and its uneven replay swap order. The replay is step 94 of the
  // strict run (§7, §8: the step the motion comparison accepts); the bar is §8's printed midpoint.
  {
    const probes: string[] = [];
    const BAR = 0.25;
    const at = (f: AlFixture, gradation: number, plant: AllocationPlant | null): number => {
      const input = alInput(f, { motionAmplitude: alAmplitude(gradation) });
      return mqRow(plant === null ? measureMeshQuality(input) : measureMeshQualityPlanted(input, plant), 'MQ_ALLOCATION_CONTRAST')?.value ?? NaN;
    };
    const mvSrc = mvSource(false);
    const mvHull = mvSrc.points.slice(0, mvSrc.hull);
    const mvMask = mqMask(dir, 'allocation-ramp', MV_W, MV_H, (x, y) => (inClosedPolygon([x + 0.5, y + 0.5], mvHull) ? 1 : 0));
    const mvArt = { mask: mvMask, threshold: 1, frame: mqFrame(MV_W, MV_H) };
    const mvFit: ArtFitBounds = { minCoverage: 1, maxOvershoot: 3, maxUndercut: 0 };
    const replay = reduceMesh({
      attachment: { skin: null, slot: 'probe-slot', attachment: 'probe' },
      art: mvArt,
      source: mvSrc,
      sourceBounds: mvFit,
      targets: { artFit: mvFit, maxBoundaryDeviation: 1, regions: [] },
      protect: { hull: false, vertices: [], edges: [], regionBoundaries: [], weightJump: null, influences: [] },
      influences: { maxInfluences: 4, minWeight: 0 },
      boneOrder: ['root', 'a', 'b'],
      preset: null,
      budget: { maxCandidates: 5000 },
      minArtSamples: 1,
      regionArtSamples: [],
      deform: [],
      linkedMeshes: [],
      stopAfterAccepted: 94,
    }).mesh;
    const mvTheta = 2 * Math.sin((MV_BEND * Math.PI) / 360);
    const ramp = (mesh: SourceMesh, gradation: number, plant: AllocationPlant | null): { contrast: number; economy: number } => {
      const input = mqInput(mvMask, mvArt.frame, mesh, { artFit: mvFit, maxBoundaryDeviation: 1, regions: [] }, { referenceHull: mvHull, motionAmplitude: { tracks: [{ track: 'idle', pairs: [{ bones: ['a', 'b'], theta: mvTheta }], epsilon: 1 }], gradation } });
      const row = mqRow(plant === null ? measureMeshQuality(input) : measureMeshQualityPlanted(input, plant), 'MQ_ALLOCATION_CONTRAST');
      return { contrast: row?.value ?? NaN, economy: row?.allocation?.contrast?.economy ?? NaN };
    };
    const lines: string[] = [];
    const claims = (plant: AllocationPlant | null): string[] => {
      const out: string[] = [];
      const n2 = at(byId('N2'), 1e12, plant);
      if (!(n2 >= BAR)) out.push(`G 1e12: N2, which must be accepted, reads Δ ${n2} — not at or above the bar ${BAR}`);
      if (replay === null) return [...out, 'no replay at step 94'];
      const zero = ramp(replay, 0, plant);
      const usual = ramp(replay, 0.75, plant);
      if (!(zero.contrast === 0 && zero.economy === 0 && usual.contrast > 0)) out.push(`G 0: MQ79's replay reads Δ ${zero.contrast}, E ${zero.economy} against Δ ${usual.contrast} at 0.75 — not nothing removable`);
      const [srcLow, repLow, srcMid, repMid] = [ramp(mvSrc, 0.5, plant).contrast, ramp(replay, 0.5, plant).contrast, ramp(mvSrc, 0.75, plant).contrast, usual.contrast];
      if (!(srcLow > repLow && srcMid < repMid)) out.push(`MQ79 source / replay: ${srcLow} / ${repLow} at G 0.5 and ${srcMid} / ${repMid} at 0.75 — not swapped`);
      if (plant === null) lines.push(`N2 at G 1e12 ${n2}; the replay at G 0 Δ ${zero.contrast} E ${zero.economy} (at 0.75: ${usual.contrast}); source / replay ${srcLow} / ${repLow} at 0.5, ${srcMid} / ${repMid} at 0.75`);
      return out;
    };
    probes.push(...claims(null));
    const ignored = claims('gradation-ignored');
    if (ignored.length === 0) probes.push('planted gradation-ignored: every claim still held, so they do not read the declared G');
    const held = probes.length === 0;
    say(
      'MQ129_NEITHER_LIMIT_OF_GRADATION_KEEPS_THE_SEPARATIONS_AND_MQ79_SWAPS_ORDER_INSIDE_THE_FIXTURES_RANGE_SO_G_IS_DECLARED',
      held,
      probeDetail(held, probes, `${lines.join('')}; planted gradation-ignored (the need relaxed at 0.75 whatever is declared): ${ignored.join('; ')}`),
      'issue #1291: whether G could leave the declaration — a derivation that drops it has to be one of its limits or a constant, and the limits each lose a separation §8 relies on while the order of two readings already moves inside the range the six fixtures allow',
    );
  }

  // #1974: exercise the helpers directly, before traceOutline or the report's input checks can refuse for them.
  {
    const points: MqPt[] = [[0, 0], [0, 3], [4, 3], [4, 0]];
    const triangles = [0, 1, 2, 0, 2, 3];
    const bits = new Uint8Array(12).fill(1);
    const art = { mask: { width: 4, height: 3, alpha: bits }, bits, scale: 1 };
    const weights = ['a', 'a', 'b', 'b'].map((bone) => [{ bone, weight: 1 }]);
    const motion = (theta: number): MotionAmplitude => ({ tracks: [{ track: 'bend', pairs: [{ bones: ['a', 'b'], theta }], epsilon: 1 }], gradation: 0 });
    const probes: string[] = [];
    const throwsNamed = (run: () => unknown, ...parts: string[]): void => {
      try {
        run();
        probes.push(`accepted ${parts.join(' ')}`);
      } catch (error) {
        if (!(error instanceof Error) || !parts.every((part) => error.message.includes(part))) probes.push(`expected ${parts.join(' ')}, got ${error}`);
      }
    };
    const unread = (result: Reading<unknown>, ...parts: string[]): void => {
      if (result.measured || !parts.every((part) => result.reason.includes(part))) probes.push(`expected ${parts.join(' ')}, got ${JSON.stringify(result)}`);
    };

    const exactOutline = boundaryNecessity(points, 0, art, null);
    if (exactOutline.count !== 4 || exactOutline.path.join() !== '0,1,2,3' || exactOutline.tests !== 8 || exactOutline.bound !== 8) probes.push(JSON.stringify(exactOutline));
    const code = 'MQ_BOUNDARY_NECESSARY';
    for (const n of [0, 1, 2]) throwsNamed(() => boundaryNecessity(points.slice(0, n), 1, art, null), code, `hull has ${n}`, 'at least 3');
    for (const d of [-1, NaN, Infinity]) throwsNamed(() => shortcutTest(points, d, art, null), code, `delta is ${d}`, 'finite');
    throwsNamed(() => boundaryNecessityOnce({}, new Array<MqPt>(3), 0, art, null), code, 'hull[0]', 'undefined');
    throwsNamed(() => boundaryNecessity([[0, 0], [1, Infinity], [1, 1]], 0, art, null), code, 'hull[1]', 'Infinity');
    throwsNamed(() => shortcutTest(points, 0, art, null).valid(-1, 0), code, '[-1, 0]', 'indices');
    say(
      'MQ204_BOUNDARY_NECESSITY_REQUIRES_A_FINITE_HULL_AND_DEVIATION',
      probes.length === 0,
      probeDetail(probes.length === 0, probes, 'zero deviation kept all four corners in eight tests; short, sparse and non-finite hulls, invalid deviations and an absent endpoint refused by name'),
      'issue #1974: the search used to give a two-vertex outline and an invalid deviation could reach the subdivision loop',
    );

    probes.length = 0;
    const huge: MqPt[] = [[0, 0], [1e200, 0], [0, 1e200]];
    const triple = [0, 1, 2];
    const angle = minAngleP10(points, triangles, null);
    const grade = gradeMax(points, triangles, null);
    if (!angle.measured || angle.value.triangle !== 0 || !grade.measured || !Number.isFinite(grade.value.value)) probes.push(JSON.stringify({ angle, grade }));
    unread(gradeMax([points[0], points[0], points[2]], triple, null), 'zero length');
    unread(gradeMax(points, new Array<number>(3), null), 'MQ_GRADE', 'triangles[0]', 'undefined');
    unread(gradeMax(new Array<MqPt>(3), triple, null), 'MQ_GRADE', 'points[0]', 'undefined');
    unread(gradeMax(huge, triple, null), 'MQ_GRADE', 'edge [0, 1]', 'Infinity');
    unread(minAngleP10(points, [0, 1, 2, 3], null), 'MQ_MIN_ANGLE_P10', '4 indices', 'triples');
    unread(minAngleP10(points, [0, 1, 4], null), 'MQ_MIN_ANGLE_P10', 'triangles[2]', '4');
    unread(minAngleP10(huge, triple, null), 'MQ_MIN_ANGLE_P10', 'triangle 0', 'Infinity');
    throwsNamed(() => smallestAngles(points, [0, 1]), 'MQ_MIN_ANGLE_P10', '2 indices', 'triples');
    say(
      'MQ205_ALLOCATION_GEOMETRY_REFUSES_TRUNCATION_MISSING_VERTICES_AND_OVERFLOW',
      probes.length === 0,
      probeDetail(probes.length === 0, probes, 'finite rectangle, first triangle on a tie; zero-length edge, sparse mesh, partial triples, missing vertex and overflowing geometry all named'),
      'issue #1974: a trailing index disappeared from the percentile and overflowing lengths could leave the initial grade of -1 as a measurement',
    );

    probes.length = 0;
    const load = deformLoad(points, triangles, weights, motion(0.25), null);
    if (!load.measured || load.value.value !== 5 * 0.25 / 4 || load.value.edge?.join() !== '0,2') probes.push(JSON.stringify(load));
    unread(deformLoad([], [], [], motion(1), null), 'MQ_DEFORM_LOAD', 'no edge');
    unread(deformLoad(points, triangles, weights.slice(0, 3), motion(1), null), 'MQ_DEFORM_LOAD', 'weights[3]');
    unread(deformLoad(points, triangles, weights, motion(Number.MAX_VALUE), null), 'MQ_DEFORM_LOAD', 'Infinity');
    unread(deformLoad(points, triangles, weights, motion(1e304), null), 'MQ_DEFORM_LOAD', 'rounded load Infinity');
    const contrastAt = (p: MqPt[], g: number, silhouette = [0, 1, 2, 3]) => allocationContrast(p, triangles, 4, weights, 1, art, [], motion(0.25), g, silhouette, null);
    if (!contrastAt(points, 0).measured) probes.push('zero gradation refused');
    for (const g of [-1, NaN, Infinity]) unread(contrastAt(points, g), 'MQ_ALLOCATION_CONTRAST', `gradation is ${g}`);
    unread(contrastAt(points, 0, [0, 1, 4]), 'MQ_ALLOCATION_CONTRAST', 'silhouette[2]', '4');
    unread(contrastAt([[0, 0], [1, 0], [2, 0], [3, 0]], 0), 'MQ_ALLOCATION_CONTRAST', 'area is 0');
    say(
      'MQ206_ALLOCATION_LOAD_AND_CONTRAST_NAME_ABSENT_OR_UNREPRESENTABLE_READINGS',
      probes.length === 0,
      probeDetail(probes.length === 0, probes, 'diagonal load and zero gradation measured; no edges, missing bindings, overflowing loads, invalid gradation, missing silhouette vertex and zero area named'),
      'issue #1974: a maximum over no edges cannot establish zero load, and an area-weighted median needs positive finite mass',
    );
  }
}
