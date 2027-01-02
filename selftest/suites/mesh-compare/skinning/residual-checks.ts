import { MV_BEND, MV_H, MV_STEP, MV_W } from '../../../support/mesh-quality-probes.ts';
import { probeDetail } from '../../../support/report.ts';
import {
  measureMeshQuality, measureMeshQualitySkinningPlanted, MeshReductionError, r6, reduceMesh,
  type MeasureRow, type MeshMeasureInput, type MeshQualityReport,
  type SkinningPlant, type SkinningResidualInput, type SourceMesh,
} from '../../../../src/mesh.ts';
import { cropToSpineY } from '../../../../src/transform.ts';
import { type SkBone, skBuild, skSource } from '../rigs.ts';
import type { compareContext } from '../strip.ts';
import type { runRamp } from '../ramp.ts';
import type { SkinningHelpers } from './helpers.ts';

export function runResidualChecks(
  context: ReturnType<typeof compareContext>,
  ramp: ReturnType<typeof runRamp>,
  helpers: SkinningHelpers,
): void {
  const { dir, mcGuard, say } = context;
  const { mvReduceInput, mvNoProtect } = ramp;
  const {
    skVariants, skAttachment, skEnvelope, skInput, skDeclared, skMeasure, skRow, skSaid, skCompare,
    skDeformations, skIdentity, skPopulation, skCase, SK_IDENTITY_TOLERANCE, skTolerance,
  } = helpers;
    mcGuard('MQ116', () => {
      const { skBuildError } = skPopulation();
      const probes: string[] = [];
      if (skBuildError !== null) probes.push(`the population was not built: ${skBuildError}`);
      const ramp = skCase('ramp, strict');
      const row = ramp?.row;
      const oracle = ramp?.oracle?.value ?? null;
      if (row?.state !== 'fail' || row.skinning === undefined) probes.push(`the ramp's strict reduction: ${skSaid(row)}; required measured above maxResidual 1`);
      const wf = row?.skinning?.weightField;
      if (wf === undefined || wf.l1 !== 0 || wf.lInf !== 0) probes.push(`the weight-field difference reads ${JSON.stringify(wf)}; required 0 in L1 and L∞ — the ramp is linear and both meshes interpolate it exactly`);
      if (!(row?.value !== null && (row?.value ?? 0) > 0)) probes.push(`the residual reads ${row?.value}; required above 0 where the field difference is 0`);
      if (oracle === null || ramp === undefined || Math.abs((row?.value ?? 0) - oracle) > skTolerance(ramp)) probes.push(`the residual ${row?.value} against the poser's ${oracle}: required within ${ramp === undefined ? '-' : skTolerance(ramp)} — on a pure rotation the bound loses nothing (§7, M2)`);
      const self = ramp === undefined ? undefined : skRow(skMeasure(ramp.source, skDeclared(ramp.source, ramp.envelope)));
      if (self?.state !== 'pass' || self.value !== 0 || JSON.stringify(self.worst) !== '{"at":{}}') probes.push(`the source against itself: ${skSaid(self)}, worst ${JSON.stringify(self?.worst)}; required 0, pass, nothing worse than ideal`);
      const planted = ramp === undefined ? undefined : skRow(skMeasure(ramp.candidate, skDeclared(ramp.source, ramp.envelope), 'drop-covariance'));
      if (planted?.value !== 0) probes.push(`the plant (the covariance term dropped — the field-only bound) reads ${planted?.value}; required 0, which is what makes the term necessary`);
      const held = probes.length === 0;
      say(
        'MQ116_A_ZERO_WEIGHT_FIELD_DIFFERENCE_IS_NOT_A_ZERO_MOTION_ERROR_AND_THE_RESIDUAL_SEES_THE_COVARIANCE_IT_COMES_FROM',
        held,
        probeDetail(
          held,
          probes,
          `MQ79's ramp, the source against its strict reduction: weight field L1 ${wf?.l1}, L∞ ${wf?.lInf}; MQ_SKINNING_RESIDUAL ${row?.value} (covariance ${row?.skinning?.worst?.covariance}, lever ${row?.skinning?.worst?.lever}) against the poser's MQ_LOCAL_DEFORMATION ${oracle}; the source against itself ${self?.value}; the plant without the covariance term ${planted?.value}`,
        ),
        'issue #1294 acceptance 1: the field-only proxy reads 0 on the very fixture that fails at 1.8 px (§7, M2), so a residual made of it alone would pass it — the covariance within each carrying triangle is the error',
      );
    });

    mcGuard('MQ117', () => {
      const { skBuildError, skCases } = skPopulation();
      const probes: string[] = [];
      if (skBuildError !== null) probes.push(`the population was not built: ${skBuildError}`);
      let compared = 0;
      let worst = 0;
      let plantWorst = 0;
      for (const c of skCases) {
        const bones = ['a', ...c.variant.bones.map((b) => b.name)];
        const poses = skDeformations(c.sourceModel, [0.5, 1.0]).slice(1);
        ['idle@grid@0.5', 'idle@grid@1.5'].forEach((id, i) => {
          const oracle = c.perFrame.get(id);
          if (oracle === undefined || oracle === null) {
            probes.push(`${c.label}: the poser has no value at ${id}`);
            return;
          }
          const identity = skIdentity(c.source, c.candidate, bones, poses[i], false);
          const planted = skIdentity(c.source, c.candidate, bones, poses[i], true);
          compared++;
          worst = Math.max(worst, Math.abs(identity - oracle));
          plantWorst = Math.max(plantWorst, Math.abs(planted - oracle));
          if (Math.abs(identity - oracle) > SK_IDENTITY_TOLERANCE) probes.push(`${c.label} at ${id}: the identity reads ${identity}, the poser ${oracle}; required within ${SK_IDENTITY_TOLERANCE}`);
        });
      }
      if (compared === 0) probes.push('nothing was compared');
      if (!(plantWorst > SK_IDENTITY_TOLERANCE)) probes.push(`the plant (the covariance term dropped from the identity) differs from the poser by at most ${plantWorst}; required beyond ${SK_IDENTITY_TOLERANCE}`);
      const held = probes.length === 0;
      say(
        'MQ117_THE_COVARIANCE_IDENTITY_REPRODUCES_THE_POSERS_LOCAL_DEFORMATION_AT_EVERY_KEY_POSE_OF_TWO_AND_THREE_BONES',
        held,
        probeDetail(
          held,
          probes,
          `${compared} (candidate, key pose) pairs — ${skCases.length} candidates of ${skVariants.length} variants, two and three bones, a far pivot, nonuniform scale, pruning to two influences, at 0.5 s and 1.5 s: the identity Σk (Ak − A0) Δsk + Σk Δw̄k (Dk − D0) p + (A0 + Σk w̄k (Ak − A0)) Δp, its D read off the core poser, against the poser's MQ_LOCAL_DEFORMATION within ${SK_IDENTITY_TOLERANCE} px, worst ${worst.toExponential(2)}; without the covariance term, up to ${r6(plantWorst)} px off`,
        ),
        'issue #1294 acceptance 2: the bound is only as good as the identity under it, and the identity is only established against the oracle it predicts, on more than the two-bone ramp it was derived on',
      );
    });

    mcGuard('MQ118', () => {
      const { skBuildError, skCases } = skPopulation();
      const probes: string[] = [];
      if (skBuildError !== null) probes.push(`the population was not built: ${skBuildError}`);
      let worstUnder = -Infinity;
      let worstLabel = '';
      const ratios: string[] = [];
      const planted: Record<string, string[]> = { 'drop-covariance': [], 'drop-lever': [] };
      for (const c of skCases) {
        const value = c.row?.value ?? null;
        const oracle = c.oracle?.value ?? null;
        if (c.row?.state === undefined || value === null || oracle === null) {
          probes.push(`${c.label}: residual ${skSaid(c.row)}, poser ${oracle}`);
          continue;
        }
        const under = oracle - value;
        if (under > worstUnder) {
          worstUnder = under;
          worstLabel = c.label;
        }
        ratios.push(`${c.label} ${oracle}/${value}`);
        if (under > skTolerance(c)) probes.push(`${c.label}: the poser measures ${oracle} and the residual bounds it by ${value}; required no understatement beyond ${skTolerance(c)}`);
        for (const plant of Object.keys(planted) as SkinningPlant[]) {
          const p = skRow(skMeasure(c.candidate, skDeclared(c.source, c.envelope), plant))?.value ?? null;
          if (p !== null && oracle - p > skTolerance(c)) planted[plant].push(c.label);
        }
      }
      for (const [plant, caught] of Object.entries(planted)) if (caught.length === 0) probes.push(`the plant ${plant} understates no candidate of the population`);
      const held = probes.length === 0;
      say(
        'MQ118_UNDER_ITS_ENVELOPE_THE_RESIDUAL_NEVER_UNDERSTATES_THE_POSERS_ERROR_AND_EACH_TERM_DROPPED_DOES',
        held,
        probeDetail(
          held,
          probes,
          `${skCases.length} candidates, idle at 12 fps grid + irr, every frame; the poser's MQ_LOCAL_DEFORMATION over the residual: ${ratios.join('; ')}; worst understatement ${r6(worstUnder)} (${worstLabel}) against a tolerance of (1 + max εk) × sampleGap + ${SK_IDENTITY_TOLERANCE}; understated by the plants — covariance dropped: ${planted['drop-covariance'].join(', ')}; lever dropped: ${planted['drop-lever'].join(', ')}`,
        ),
        'issue #1294 acceptance 2: a bound that a valid envelope lets the poser exceed is not a bound; and a term none of the controls needs is a term nobody has shown to be load-bearing',
      );
    });

    mcGuard('MQ119', () => {
      const probes: string[] = [];
      // The ramp bent ±15°, and a candidate that is the source but for the two triangles at the top middle vertex,
      // re-triangulated as a sliver along the rim (its height the rim's 0.08 px sag) and the triangle under it. No art
      // pixel centre lies in the sliver, so no sample is carried differently there; the bend flips it.
      const bend = 3 * MV_BEND;
      const bones: SkBone[] = [{ name: 'b', parent: 'a', joint: [MV_W / 2, MV_H / 2], rotate: [bend, -bend], scale: null }];
      const source = skSource((x) => ({ a: 1 - x / MV_W, b: x / MV_W }));
      const at = (x: number, top: boolean): number => source.points.findIndex((p, i) => p[0] === x && (top ? i < source.hull && p[1] < MV_STEP / 2 : i >= source.hull && Math.abs(p[1] - MV_STEP) < MV_STEP / 2));
      const [left, mid, right, below] = [at(MV_W / 2 - MV_STEP, true), at(MV_W / 2, true), at(MV_W / 2 + MV_STEP, true), at(MV_W / 2, false)];
      const triangles: number[] = [];
      for (let t = 0; t < source.triangles.length; t += 3) if (!source.triangles.slice(t, t + 3).includes(mid)) triangles.push(...source.triangles.slice(t, t + 3));
      for (const tri of [[left, mid, right], [left, below, right]]) {
        const [p, q, r] = tri.map((v) => source.points[v]);
        const twice = (q[0] - p[0]) * (cropToSpineY(r[1], MV_H) - cropToSpineY(p[1], MV_H)) - (r[0] - p[0]) * (cropToSpineY(q[1], MV_H) - cropToSpineY(p[1], MV_H));
        triangles.push(...(twice < 0 ? [tri[0], tri[2], tri[1]] : tri));
      }
      const sliver: SourceMesh = { ...source, triangles };
      const envelope = skEnvelope(bones);
      const measured = skMeasure(sliver, skDeclared(source, envelope));
      const row = skRow(measured);
      const report = skCompare(skBuild(dir, 'sk-sliver-source', source, bones), [
        { id: 'sliver', model: skBuild(dir, 'sk-sliver', sliver, bones) },
        { id: 'itself', model: skBuild(dir, 'sk-sliver-itself', source, bones) },
      ]);
      const inv = (i: number): MeasureRow | undefined => report.candidates[i]?.motion?.rows.find((r) => r.code === 'MQ_INVERSION');
      const local = report.candidates[0]?.motion?.rows.find((r) => r.code === 'MQ_LOCAL_DEFORMATION' && r.object.region === null);
      if ([left, mid, right, below].some((v) => v < 0)) probes.push(`the sliver's vertices were not found: ${[left, mid, right, below].join(', ')}`);
      if (row?.state !== 'pass') probes.push(`the residual reads ${skSaid(row)}; required pass at maxResidual 1`);
      if (measured.candidates[0]?.geometry?.verdict !== 'pass') probes.push(`the sliver's static geometry is ${measured.candidates[0]?.geometry?.verdict}; required pass, so only motion can tell`);
      if (local?.state !== 'pass') probes.push(`the poser's local deformation reads ${local?.value} ${local?.state}; required within 1 — the positions are right`);
      if (inv(0)?.state !== 'fail' || !((inv(0)?.value ?? 0) >= 1)) probes.push(`MQ_INVERSION of the sliver reads ${inv(0)?.value} ${inv(0)?.state}; required a reversed triangle, failing`);
      // The negative half: the source as its own candidate passes the same residual with no reversal, so the fold is the sliver's.
      if (inv(1)?.value !== 0) probes.push(`MQ_INVERSION of the source as a candidate reads ${inv(1)?.value}; required 0`);
      const held = probes.length === 0;
      say(
        'MQ119_A_CANDIDATE_THE_RESIDUAL_PASSES_STILL_FAILS_MQ_INVERSION_SO_THE_RESIDUAL_NEVER_REPLACES_THE_COMPARISON',
        held,
        probeDetail(held, probes, `the ramp bent ±${bend}°, a rim sliver in place of the two triangles at the top middle vertex: MQ_SKINNING_RESIDUAL ${row?.value} pass, static geometry ${measured.candidates[0]?.geometry?.verdict}, MQ_LOCAL_DEFORMATION ${local?.value} pass, MQ_INVERSION ${inv(0)?.value} ${inv(0)?.state} at ${inv(0)?.worst?.frame?.id ?? '-'}; the source as its own candidate: MQ_INVERSION ${inv(1)?.value}`),
        'issue #1294 acceptance 3: the residual bounds positions at samples, and a triangle no sample lies in can reverse within a bound of positions — it certifies no orientation, stretch or squash, and the comparison stays the acceptance',
      );
    });

    mcGuard('MQ130', () => {
      const { skCases } = skPopulation();
      const probes: string[] = [];
      // Rigid relative motion: two rigid halves, `a` left of the middle column and `b` from it, a hard seam. The seam
      // kept (`protect.weightJump` under its jump, so every seam edge is protected) is the positive; the strict
      // reduction smears it. Every vertex on `b` — rigid with the moving bone — is the third.
      const bones: SkBone[] = [{ name: 'b', parent: 'a', joint: [MV_W / 2, MV_H / 2], rotate: [MV_BEND, -MV_BEND], scale: null }];
      const envelope = skEnvelope(bones);
      const seam = skSource((x): Record<string, number> => (x < MV_W / 2 ? { a: 1 } : { b: 1 }));
      const rigid = skSource(() => ({ b: 1 }));
      const kept = reduceMesh(mvReduceInput(seam, { protect: { ...mvNoProtect, weightJump: 1 } })).mesh;
      const smeared = reduceMesh(mvReduceInput(seam)).mesh;
      const rigidStrict = reduceMesh(mvReduceInput(rigid)).mesh;
      const subjects: Array<{ label: string; source: SourceMesh; candidate: SourceMesh | null }> = [
        { label: 'seam kept', source: seam, candidate: kept },
        { label: 'seam smeared', source: seam, candidate: smeared },
        { label: 'rigid on the moving bone', source: rigid, candidate: rigidStrict },
      ];
      const lines: string[] = [];
      const verdicts: Array<{ label: string; residual: string | undefined; oracle: string | undefined; plantUnder: number }> = [];
      subjects.forEach((s, i) => {
        if (s.candidate === null) {
          probes.push(`${s.label}: the reduction returned no mesh`);
          return;
        }
        const row = skRow(skMeasure(s.candidate, skDeclared(s.source, envelope)));
        const planted = skRow(skMeasure(s.candidate, skDeclared(s.source, envelope), 'drop-covariance'));
        const report = skCompare(skBuild(dir, `sk-rigid-${i}-source`, s.source, bones), [{ id: s.label, model: skBuild(dir, `sk-rigid-${i}`, s.candidate, bones) }]);
        const oracle = report.candidates[0]?.motion?.rows.find((r) => r.code === 'MQ_LOCAL_DEFORMATION' && r.object.region === null);
        const tol = (1 + envelope.bones[0].linear) * (row?.skinning?.setup.sampleGap ?? 0) + SK_IDENTITY_TOLERANCE;
        verdicts.push({ label: s.label, residual: row?.state, oracle: oracle?.state, plantUnder: (oracle?.value ?? 0) - (planted?.value ?? 0) - tol });
        lines.push(`${s.label}: ${s.candidate.points.length} vertices, residual ${row?.value} ${row?.state}, poser ${oracle?.value} ${oracle?.state}, covariance dropped ${planted?.value}`);
        if (row?.value === null || oracle?.value === null || row === undefined || oracle === undefined || (oracle.value ?? 0) - (row.value ?? 0) > tol) probes.push(`${s.label}: the poser's ${oracle?.value} exceeds the residual ${row?.value} by more than ${tol}`);
      });
      const v = (label: string) => verdicts.find((x) => x.label === label);
      if (v('seam kept')?.residual !== 'pass' || v('seam kept')?.oracle !== 'pass') probes.push(`the seam kept: residual ${v('seam kept')?.residual}, poser ${v('seam kept')?.oracle}; required both pass`);
      if (v('seam smeared')?.residual !== 'fail' || v('seam smeared')?.oracle !== 'fail') probes.push(`the seam smeared: residual ${v('seam smeared')?.residual}, poser ${v('seam smeared')?.oracle}; required both fail`);
      if (v('rigid on the moving bone')?.residual !== 'pass') probes.push(`rigid on the moving bone: residual ${v('rigid on the moving bone')?.residual}; required pass`);
      // The varying fields of the population: a residual that passes is never a poser that fails.
      for (const c of skCases) {
        if (c.row?.state === 'pass' && c.oracle?.state !== 'pass') probes.push(`${c.label}: the residual passes at 1 and the poser reads ${c.oracle?.value}`);
      }
      const passing = skCases.filter((c) => c.row?.state === 'pass').map((c) => c.label);
      const failing = skCases.filter((c) => c.row?.state === 'fail').map((c) => c.label);
      if (passing.length === 0 || failing.length === 0) probes.push(`the varying fields give ${passing.length} passing and ${failing.length} failing residuals; required both`);
      // The plant: the covariance term dropped understates the smeared seam — the term a hard seam smeared needs.
      if (!((v('seam smeared')?.plantUnder ?? 0) > 0)) probes.push(`the plant (covariance dropped) on the smeared seam understates the poser by ${v('seam smeared')?.plantUnder} beyond the tolerance; required above 0`);
      const held = probes.length === 0;
      say(
        'MQ130_RIGID_RELATIVE_MOTION_AND_VARYING_FIELDS_PASS_AND_FAIL_THE_RESIDUAL_AS_THE_POSER_DOES_AND_A_DROPPED_COVARIANCE_UNDERSTATES_A_SMEARED_SEAM',
        held,
        probeDetail(held, probes, `${lines.join('; ')}; the population at maxResidual 1 — passing: ${passing.join(', ')}; failing: ${failing.join(', ')}`),
        'issue #1294 acceptance 1: rigid relative motion is the seam the field-only reading does see and the lever carries, a varying field is the covariance the M2 measurement found — each needs a pass and a fail it is right about',
      );
    });

    mcGuard('MQ131', () => {
      const probes: string[] = [];
      const ramp = skCase('ramp, strict');
      if (ramp === undefined) {
        probes.push('the ramp case was not built');
      } else {
        const { source, candidate, envelope } = ramp;
        const declared = skDeclared(source, envelope);
        const thrown = (skinning: unknown): string | null => {
          try {
            measureMeshQuality(skInput(candidate, skinning as SkinningResidualInput));
            return null;
          } catch (err) {
            return err instanceof MeshReductionError ? `${err.code}: ${err.message}` : `(not a MeshReductionError) ${(err as Error).message}`;
          }
        };
        const bone0 = envelope.bones[0];
        const malformed: Array<[string, unknown, string]> = [
          ['a number', 5, 'skinning is 5'],
          ['an empty source id', { ...declared, source: { id: '', mesh: source } }, 'skinning.source.id'],
          ['a source point', { ...declared, source: { id: 'source', mesh: { ...source, points: [[0, Number.NaN], ...source.points.slice(1)] } } }, 'skinning.source.mesh.points[0]'],
          ['an empty reference', { ...declared, envelope: { ...envelope, reference: '' } }, 'skinning.envelope.reference'],
          ['a negative linear', { ...declared, envelope: { ...envelope, bones: [{ ...bone0, linear: -1 }] } }, 'skinning.envelope.bones[0].linear'],
          ['a NaN linear', { ...declared, envelope: { ...envelope, bones: [{ ...bone0, linear: Number.NaN }] } }, 'skinning.envelope.bones[0].linear is NaN'],
          ['a pivot', { ...declared, envelope: { ...envelope, bones: [{ ...bone0, pivot: [0] }] } }, 'skinning.envelope.bones[0].pivot'],
          ['a negative translation', { ...declared, envelope: { ...envelope, bones: [{ ...bone0, translation: -1 }] } }, 'skinning.envelope.bones[0].translation'],
          ['a bone twice', { ...declared, envelope: { ...envelope, bones: [bone0, bone0] } }, 'declared twice'],
          ['the reference among the bones', { ...declared, envelope: { ...envelope, bones: [{ ...bone0, bone: 'a' }] } }, "the envelope's reference"],
          ['maxResidual left out', { source: declared.source, envelope, deform: [] }, 'skinning.maxResidual is missing'],
          ['a negative maxResidual', { ...declared, maxResidual: -1 }, 'skinning.maxResidual is -1'],
          ['deform not a list', { ...declared, deform: null }, 'skinning.deform'],
        ];
        const caught: string[] = [];
        for (const [label, value, path] of malformed) {
          const m = thrown(value);
          if (m === null || !m.startsWith('REDUCE_INPUT_MISSING') || !m.includes(path)) probes.push(`${label}: ${m ?? 'measured'}; required REDUCE_INPUT_MISSING naming ${path}`);
          else caught.push(label);
        }
        // Refused rows: what the measurement cannot read, by code — and required, so the verdict is not a pass.
        const moved: SourceMesh = { ...candidate, points: candidate.points.map((p, i) => (i === 3 ? [p[0] + 0.5, p[1]] : p)) };
        const short: SourceMesh = { ...candidate, weights: candidate.weights!.map((ws, i) => (i === 3 ? ws.map((w) => ({ ...w, weight: w.weight * 0.99 })) : ws)) };
        const overlapping: SourceMesh = { ...source, triangles: [...source.triangles, 0, source.hull - 1, source.hull] };
        const keyed = (kind: 'vertices' | 'transform'): SkinningResidualInput['deform'] => [
          { animation: 'idle', attachment: skAttachment, keys: [{ time: 0, kind: 'setup' }, kind === 'vertices' ? { time: 1, kind, offset: 0, vertices: [1, 1] } : { time: 1, kind }] },
        ];
        const refusals: Array<[string, MeshQualityReport, string, SkinningPlant]> = [
          ['an undeclared bone', skMeasure(candidate, skDeclared(source, { reference: 'a', bones: [] })), 'SKINNING_BONE_NOT_DECLARED', 'undeclared-bone-ignored'],
          ['an unknown bone', skMeasure(candidate, skDeclared(source, { reference: 'a', bones: [...envelope.bones, { ...bone0, bone: 'z' }] })), 'SKINNING_BONE_UNKNOWN', 'unknown-bone-accepted'],
          ['a vertex off its UV', skMeasure(moved, declared), 'SKINNING_SETUP_MISMATCH', 'setup-unchecked'],
          ['a vertices deform key', skMeasure(candidate, { ...declared, deform: keyed('vertices') }), 'SKINNING_DEFORM_UNSUPPORTED', 'deform-unchecked'],
          ['a transform deform key', skMeasure(candidate, { ...declared, deform: keyed('transform') }), 'SKINNING_DEFORM_UNSUPPORTED', 'deform-unchecked'],
        ];
        const refusedLines: string[] = [];
        for (const [label, report, code, plant] of refusals) {
          const row = skRow(report);
          if (row?.state !== 'refused' || !(row.reason ?? '').startsWith(code)) probes.push(`${label}: ${skSaid(row)}; required refused, ${code}`);
          else refusedLines.push(`${label} ${code}`);
          if (report.candidates[0]?.geometry?.verdict === 'pass' || report.candidates[0]?.accepted) probes.push(`${label}: the refused row, required by its bound, left the verdict ${report.candidates[0]?.geometry?.verdict}`);
          const inputOf = (): MeshMeasureInput => {
            if (label === 'an undeclared bone') return skInput(candidate, skDeclared(source, { reference: 'a', bones: [] }));
            if (label === 'an unknown bone') return skInput(candidate, skDeclared(source, { reference: 'a', bones: [...envelope.bones, { ...bone0, bone: 'z' }] }));
            if (label === 'a vertex off its UV') return skInput(moved, declared);
            return skInput(candidate, { ...declared, deform: keyed(label === 'a vertices deform key' ? 'vertices' : 'transform') });
          };
          const plantedRow = skRow(measureMeshQualitySkinningPlanted(inputOf(), plant));
          if (plantedRow?.state === 'refused') probes.push(`the plant ${plant} still refused ${label}`);
        }
        for (const [label, mesh, which, code] of [
          ['a share sum off the grid', short, 'candidate', 'SKINNING_WEIGHT_SUM'],
          ['an unweighted candidate', { ...candidate, weights: null }, 'candidate', 'SKINNING_UNWEIGHTED'],
          ['overlapping source UV triangles', overlapping, 'source', 'SKINNING_UV_CARRIER_NOT_UNIQUE'],
        ] as const) {
          const row = skRow(which === 'candidate' ? skMeasure(mesh, declared) : skMeasure(candidate, skDeclared(mesh, envelope)));
          if (row?.state !== 'refused' || !(row.reason ?? '').startsWith(code)) probes.push(`${label}: ${skSaid(row)}; required refused, ${code}`);
          else refusedLines.push(`${label} ${code}`);
        }
        // Not measurable — never a value: under the art floor, both unweighted, no sample carried by both.
        const floor = skRow(skMeasure(candidate, declared, null, { minArtSamples: 10 ** 7 }));
        const bothBare = skRow(skMeasure({ ...candidate, weights: null }, skDeclared({ ...source, weights: null }, envelope)));
        const corner: SourceMesh = { points: [[0, 0], [4, 0], [0, 4]], uvs: [0, 0, 4 / MV_W, 0, 0, 4 / MV_H], triangles: [0, 2, 1], hull: 3, weights: [[{ bone: 'a', weight: 1 }], [{ bone: 'a', weight: 1 }], [{ bone: 'a', weight: 1 }]] };
        const cornerOk = (() => {
          const t = corner.triangles;
          const p = corner.points;
          const twice = (p[t[1]][0] - p[t[0]][0]) * (cropToSpineY(p[t[2]][1], MV_H) - cropToSpineY(p[t[0]][1], MV_H)) - (p[t[2]][0] - p[t[0]][0]) * (cropToSpineY(p[t[1]][1], MV_H) - cropToSpineY(p[t[0]][1], MV_H));
          return twice > 0 ? corner : { ...corner, triangles: [0, 1, 2] };
        })();
        const none = skRow(skMeasure(cornerOk, declared));
        const nonePlanted = skRow(skMeasure(cornerOk, declared, 'uncarried-read-as-zero'));
        for (const [label, row] of [['a floor above the art', floor], ['both unweighted', bothBare], ['no sample carried by both', none]] as const) {
          if (row?.state !== 'not-measurable' || row.value !== null || row.reason === null) probes.push(`${label}: ${skSaid(row)}; required not-measurable, no value, a reason`);
        }
        if (nonePlanted?.state === 'not-measurable') probes.push('the plant (no carried sample read as 0) still read not-measurable');
        const held = probes.length === 0;
        say(
          'MQ131_A_DECLARATION_THE_RESIDUAL_CANNOT_READ_IS_REFUSED_BY_NAME_AND_ONE_IT_CANNOT_MEASURE_IS_NEVER_A_VALUE',
          held,
          probeDetail(
            held,
            probes,
            `thrown before any work, REDUCE_INPUT_MISSING naming the path: ${caught.join(', ')}; refused rows: ${refusedLines.join(', ')}; not measurable: a floor above the art (${floor?.reason?.slice(0, 40)}…), both unweighted, no sample carried by both; each refusal's plant measured instead, and the uncarried plant read ${nonePlanted?.state} ${nonePlanted?.value}`,
          ),
          'issue #1294 acceptance 4: malformed declarations, unknown bones, incompatible setup and UV maps and unsupported deform data name the failing input, and a reading over nothing is not a reading',
        );
        return;
      }
      say('MQ131_A_DECLARATION_THE_RESIDUAL_CANNOT_READ_IS_REFUSED_BY_NAME_AND_ONE_IT_CANNOT_MEASURE_IS_NEVER_A_VALUE', false, probes.join('; '), 'issue #1294 acceptance 4');
    });
}
