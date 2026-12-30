import { mqMask } from '../../support/mesh-quality-probes.ts';
import { probeDetail } from '../../support/report.ts';
import { ROOT } from '../../support/root.ts';
import {
  MeshReductionError, r6, writeMeshQualityReport, type ArtFitBounds, type MeasureRow,
  type MeshQualityReport,
} from '../../../src/mesh.ts';
import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { join } from 'node:path';
import {
  compareMeshesInMotion, comparePreparedMotion, prepareMotionReference, uvCarriers,
  type CompareAttachment, type MotionComparisonInput, type MotionReferenceInput,
  type PreparedMotionReference,
} from '../../../src/meshcompare.ts';
import { readModel, underNoSkin } from '../../../src/core/index.ts';
import { poseRawSetup } from '../../../src/core/raw.ts';
import { MC_W, MC_H, mcMesh, mcBuild, mcEdit } from './rigs.ts';
import type { compareContext } from './strip.ts';

export function runMotion(context: ReturnType<typeof compareContext>): void {
  const {
    mcGuard, mcInput, reference, rowOf, dir, fine, say, quad, stillRef, stillQuad, stepped, refusalOf,
    stepsOf, mask, compared, plates, loose, unit,
  } = context;

  unit('MQ55-MQ74', () => {
    // --- MQ55 (MQ00's motion half): a mesh compared with itself is 0 on every row and frame; one vertex moved k px reads k ---
    // Numbered MQ55, not MQ00: mesh-quality opens the MQ prefix at 00 and this suite continues it (TY18).
    mcGuard('MQ55', () => {
      const probes: string[] = [];
      const t0 = performance.now();
      const report = compareMeshesInMotion(mcInput(reference, [{ id: 'itself', model: reference }]));
      const wall = performance.now() - t0;
      const self = report.candidates[0];
      const frames = self.motion?.schedule.walked.length ?? 0;
      const samples = rowOf(self, 'MQ_LOCAL_DEFORMATION')?.sampling?.count ?? 0;
      const local = (self.perFrame ?? []).filter((p) => p.code === 'MQ_LOCAL_DEFORMATION');
      if (frames === 0 || local.length !== frames) probes.push(`${local.length} per-frame local-deformation value(s) over ${frames} frame(s)`);
      const nonzero = local.filter((p) => p.value !== 0);
      if (nonzero.length > 0) probes.push(`a mesh against itself reads ${nonzero.map((p) => `${p.value} at ${p.frame}`).join(', ')}`);
      // The stretch, squash and inversion of a candidate that IS the reference are the reference's own, frame by frame.
      for (const code of ['MQ_STRETCH', 'MQ_SQUASH', 'MQ_INVERSION']) {
        const mine = JSON.stringify((self.perFrame ?? []).filter((p) => p.code === code));
        const its = JSON.stringify((report.reference?.perFrame ?? []).filter((p) => p.code === code));
        if (mine !== its) probes.push(`${code} per frame differs from the reference's own: ${mine} vs ${its}`);
      }
      if (self.motion?.verdict !== 'pass' || !self.accepted) probes.push(`itself: motion ${self.motion?.verdict}, accepted ${self.accepted} under a bound of 0`);
      if (report.poser?.kind !== 'core' || report.poser.rigcVersion !== JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).version) probes.push(`poser ${JSON.stringify(report.poser)}`);
      // The planted half: hull vertex 1 (top row, x = 16, bound wholly to `a`) moved up K px in setup, its UV kept. Every
      // sample's displacement is its barycentric share of the moved vertex's, so the worst is the vertex's own UV — a hull
      // sample — and reads K: bone `a` carries it rigidly (no scale), at every frame.
      const K = 3;
      const moved = mcBuild(dir, 'moved', { mesh: mcMesh({ columns: fine, moved: { vertex: 1, dx: 0, dy: -K } }), physics: true });
      const plant = compareMeshesInMotion(mcInput(reference, [{ id: 'moved', model: moved }], { bounds: { maxLocalDeformation: K } }));
      const row = rowOf(plant.candidates[0], 'MQ_LOCAL_DEFORMATION');
      const uv1: [number, number] = [fine[1] / MC_W, 0];
      if (row?.value !== K || row.state !== 'pass' || row.worst?.at.vertex !== 1 || JSON.stringify(row.worst.at.uv) !== JSON.stringify(uv1)) probes.push(`a vertex moved ${K} px reads ${row?.value} (${row?.state}) worst ${JSON.stringify(row?.worst?.at)}; required ${K} at the vertex's own uv ${JSON.stringify(uv1)}, at its bound`);
      const perFrameK = (plant.candidates[0].perFrame ?? []).filter((p) => p.code === 'MQ_LOCAL_DEFORMATION' && p.value !== K);
      if (perFrameK.length > 0) probes.push(`frames that do not read ${K}: ${perFrameK.map((p) => `${p.frame} ${p.value}`).join(', ')}`);
      const held = probes.length === 0;
      say(
        'MQ55_CONTROL_A_MESH_COMPARED_WITH_ITSELF_MEASURES_ZERO_ON_EVERY_ROW_AND_EVERY_FRAME',
        held,
        probeDetail(
          held,
          probes,
          `the reference against itself reads 0 at all ${frames} frames (setup, grid and irr at 4 fps, physics stepped at 1/60) and its stretch, squash and inversion are the reference's own frame for frame; ` +
            `hull vertex 1 moved ${K} px reads ${row?.value} world units at uv ${JSON.stringify(row?.worst?.at.uv)} on every frame — the vertex is bound wholly to an unscaled bone. ` +
            `Cost, outside the report: one comparison of 1 candidate over ${frames} frames × ${samples} samples (posing the reference and the candidate, and the setup art fit of both) took ${wall.toFixed(1)} ms of wall time on this machine`,
        ),
        '§3 and MQ00\'s motion half: a comparison that reads anything but zero for a mesh against itself is measuring the instrument, and a planted displacement must read back as the displacement — the derivation, not the module, says what K is',
      );
    });

    // --- MQ10: no motion supplied leaves motion null, and motionRequired is then not accepted --------------------
    mcGuard('MQ10', () => {
      const probes: string[] = [];
      const required = compareMeshesInMotion(mcInput(reference, [{ id: 'quad', model: quad }], { schedule: null, motionRequired: true }));
      const optional = compareMeshesInMotion(mcInput(reference, [{ id: 'quad', model: quad }], { schedule: null, motionRequired: false }));
      for (const [label, r] of [['required', required], ['not required', optional]] as const) {
        for (const c of [r.reference, ...r.candidates]) {
          if (c?.motion !== null) probes.push(`${label}: ${c?.id} carries a motion section with no schedule`);
          if (c?.perFrame !== undefined) probes.push(`${label}: ${c?.id} carries a per-frame table with no schedule`);
          if (c?.geometry?.verdict !== 'pass') probes.push(`${label}: ${c?.id}'s geometry is ${c?.geometry?.verdict}, so the control could not tell acceptance by motion apart`);
        }
        if (r.poser !== null) probes.push(`${label}: poser ${JSON.stringify(r.poser)} with nothing posed`);
      }
      if (required.candidates[0].accepted || required.reference?.accepted) probes.push('motionRequired with no motion was accepted');
      if (!optional.candidates[0].accepted) probes.push('with motion not required, a passing geometry was not accepted');
      if (!writeMeshQualityReport(required).includes('"motion": null')) probes.push('the document does not write "motion": null');
      const held = probes.length === 0;
      say(
        'MQ10_NO_MOTION_SUPPLIED_LEAVES_MOTION_NULL_AND_MOTION_REQUIRED_IS_NOT_ACCEPTED',
        held,
        probeDetail(held, probes, `schedule null: every build's motion is null and no poser is named; geometry passes on both runs, so the motion requirement is the only difference — required: accepted ${required.candidates[0].accepted}; not required: accepted ${optional.candidates[0].accepted}`),
        'P6: no motion supplied is never an empty PASS, and a caller that required motion evidence does not get acceptance without it',
      );
    });

    // --- MQ15: a verdict that differs between phases says so, naming both frame ids ---------------------------
    mcGuard('MQ15', () => {
      const probes: string[] = [];
      const still = (bound: number): MotionComparisonInput => mcInput(stillRef, [{ id: 'quad', model: stillQuad }], { schedule: { ...stepped(1 / 60)!, physics: { mode: 'none' } }, bounds: { maxLocalDeformation: bound } });
      // With no physics the coarse quad's error grows with the bend, and the bend with time (0 → 60° linearly): each
      // phase's worst is its LAST frame — grid's at the duration, irr's one interval's IRR_OFFSET short of it.
      const wide = compareMeshesInMotion(still(1e9));
      const byPhase = rowOf(wide.candidates[0], 'MQ_LOCAL_DEFORMATION')?.motion?.byPhase ?? [];
      const grid = byPhase.find((p) => p.phase === 'grid');
      const irr = byPhase.find((p) => p.phase === 'irr');
      const walked = wide.candidates[0].motion?.schedule.walked ?? [];
      const lastOf = (phase: string): string | undefined => walked.filter((f) => f.phase === phase).at(-1)?.id;
      if (grid?.frame !== lastOf('grid') || irr?.frame !== lastOf('irr')) probes.push(`per-phase worst frames ${grid?.frame} and ${irr?.frame}; the bend grows with time, so required each phase's last frame, ${lastOf('grid')} and ${lastOf('irr')}`);
      if (grid?.value === null || irr?.value === null || grid === undefined || irr === undefined || !(grid.value! > irr.value!)) probes.push(`grid reads ${grid?.value} and irr ${irr?.value}; grid's last frame is the furthest bend, so required grid > irr`);
      if (wide.candidates[0].motion?.rows.some((r) => r.motion?.phasesDisagree !== null)) probes.push('with the bound above both phases a disagreement was reported');
      let between = 0;
      if (grid?.value != null && irr?.value != null) {
        between = (grid.value + irr.value) / 2;
        const split = compareMeshesInMotion(still(between));
        const row = rowOf(split.candidates[0], 'MQ_LOCAL_DEFORMATION');
        const d = row?.motion?.phasesDisagree;
        if (row?.state !== 'fail') probes.push(`the row is ${row?.state} with grid over its bound; the row is the worst over both phases`);
        if (d?.pass !== irr.frame || d?.fail !== grid.frame || !d.sentence.includes(irr.frame!) || !d.sentence.includes(grid.frame!)) probes.push(`the disagreement reads ${JSON.stringify(d)}; required pass ${irr.frame}, fail ${grid.frame}, both named in the sentence`);
      }
      const held = probes.length === 0;
      say(
        'MQ15_A_VERDICT_THAT_DIFFERS_BETWEEN_PHASES_SAYS_SO_NAMING_BOTH_FRAME_IDS',
        held,
        probeDetail(held, probes, `grid worst ${grid?.value} at ${grid?.frame}, irr worst ${irr?.value} at ${irr?.frame}; a bound of ${r6(between)} between them fails the row and names both frames; a bound above both reports no disagreement`),
        'P7 and §4 *Transition in time*: a row is the worst over the phases, and a verdict that holds at one phase and not another is said, with the frames, rather than folded into the worse one',
      );
    });

    // --- MQ20 / MQ39: correction 5 — one bone field, one physics setting, refused naming the input and both values --
    mcGuard('MQ20 / MQ39', () => {
      const probes: string[] = [];
      const boneX = mcEdit(quad, (doc) => {
        const bones = doc.bones as Array<Record<string, unknown>>;
        const b = bones.find((x) => x.name === 'b')!;
        b.x = (b.x as number) + 1;
      });
      const r20 = refusalOf(mcInput(reference, [{ id: 'moved-bone', model: boneX }]));
      const want20 = [`bones["b"].x`, `${MC_W / 2}`, `${MC_W / 2 + 1}`, 'candidate "moved-bone"'];
      if (r20?.code !== 'COMPARE_INPUTS_DIFFER' || !want20.every((w) => r20.message.includes(w))) probes.push(`a bone field changed: ${r20?.code ?? 'not refused'} — ${r20?.message}`);
      const strength = mcEdit(quad, (doc) => {
        const c = (doc.constraints as Array<Record<string, unknown>>).find((x) => x.name === 'b_follow')!;
        c.strength = (c.strength as number) - 10;
      });
      const r39 = refusalOf(mcInput(reference, [{ id: 'softer', model: strength }]));
      const want39 = [`constraints["b_follow"].strength`, '100', '90'];
      if (r39?.code !== 'COMPARE_INPUTS_DIFFER' || !want39.every((w) => r39.message.includes(w))) probes.push(`a physics strength changed: ${r39?.code ?? 'not refused'} — ${r39?.message}`);
      // The bones of the two documents are identical: the refusal is the physics setting's alone.
      if (JSON.stringify(JSON.parse(strength).bones) !== JSON.stringify(JSON.parse(reference).bones)) probes.push('the physics plant also changed a bone');
      // The positive half: the coarse quad differs from the reference only on the allowlist, and is compared.
      if (refusalOf(mcInput(reference, [{ id: 'quad', model: quad }])) !== null) probes.push(`the unplanted quad was refused: ${refusalOf(mcInput(reference, [{ id: 'quad', model: quad }]))?.message}`);
      const held = probes.length === 0;
      say(
        'MQ20_SKELETONS_THAT_DIFFER_IN_ONE_BONE_FIELD_ARE_REFUSED_NAMING_IT',
        held && r20 !== null,
        probeDetail(held, probes, `${r20?.message.slice(0, 220)}…`),
        'correction 5: identical bone rosters are necessary and not sufficient, and a candidate whose skeleton differs is not a comparison of meshes',
      );
      say(
        'MQ39_A_CHANGED_PHYSICS_SETTING_WITH_IDENTICAL_BONES_IS_REFUSED_NAMING_THE_INPUT_AND_BOTH_VALUES',
        held && r39 !== null,
        probeDetail(held, probes, `${r39?.message.slice(0, 220)}… — the bones identical, the unplanted quad (mesh, bindings, the meshes entry and the Spine digest all different) compared`),
        'correction 5: a changed physics setting confounds the comparison while every bone still matches, so equality covers every non-mesh input',
      );
    });

    // --- MQ22: the same reset for every candidate, and a changed dt moves the rows -------------------------------
    mcGuard('MQ22', () => {
      const probes: string[] = [];
      const twin = compareMeshesInMotion(mcInput(reference, [{ id: 'first', model: quad }, { id: 'second', model: quad }], { bounds: { maxLocalDeformation: 1e9 } }));
      const swapped = compareMeshesInMotion(mcInput(reference, [{ id: 'second', model: quad }, { id: 'first', model: quad }], { bounds: { maxLocalDeformation: 1e9 } }));
      const section = (r: MeshQualityReport, id: string): string => JSON.stringify(r.candidates.find((c) => c.id === id)?.motion);
      if (section(twin, 'first') !== section(twin, 'second')) probes.push('two copies of one candidate in one call measured differently');
      if (section(twin, 'first') !== section(swapped, 'first')) probes.push("a candidate's motion section moved when the candidates were listed in the other order");
      const sched = (c: MeshQualityReport['candidates'][number] | null | undefined): string => stepsOf(c?.motion?.schedule);
      if (sched(twin.reference) !== sched(twin.candidates[0]) || sched(twin.candidates[0]) !== sched(twin.candidates[1])) probes.push('the reference and the candidates were walked on different schedules');
      if (twin.candidates[0].motion?.schedule.reset !== 'physics reset at time 0') probes.push(`reset reads ${twin.candidates[0].motion?.schedule.reset}`);
      const walks = twin.candidates[0].motion?.schedule.walks ?? [];
      // 1 s at dt 1/60 is at least 60 steps on the grid walk to its last frame at the duration, and at most one more per
      // frame (the step that lands on a frame between two of dt's); the oracle's rule, read here as a range rather than restated.
      const gridSteps = walks.find((w) => w.phase === 'grid')?.steps ?? 0;
      const gridFrames = (twin.candidates[0].motion?.schedule.walked ?? []).filter((f) => f.phase === 'grid').length;
      if (gridSteps < 60 || gridSteps > 60 + gridFrames) probes.push(`the grid walk took ${gridSteps} step(s); at dt 1/60 to t = 1 over ${gridFrames} frames, required 60 to ${60 + gridFrames}`);
      const at = (model: string, ref: string, dt: number): number | null | undefined => rowOf(compareMeshesInMotion(mcInput(ref, [{ id: 'quad', model }], { schedule: stepped(dt), bounds: { maxLocalDeformation: 1e9 } })).candidates[0], 'MQ_LOCAL_DEFORMATION')?.value;
      const sixty = at(quad, reference, 1 / 60);
      const thirty = at(quad, reference, 1 / 30);
      if (sixty === thirty) probes.push(`dt 1/60 and 1/30 both read ${sixty} on the rig with a physics constraint on the bending bone`);
      // The control: without physics the step size moves nothing — what moved above was the physics.
      const stillSixty = at(stillQuad, stillRef, 1 / 60);
      const stillThirty = at(stillQuad, stillRef, 1 / 30);
      if (stillSixty !== stillThirty) probes.push(`with no physics constraint dt 1/60 reads ${stillSixty} and 1/30 ${stillThirty}`);
      const held = probes.length === 0;
      say(
        'MQ22_PHYSICS_RESET_IS_THE_SAME_FOR_EVERY_CANDIDATE_AND_A_CHANGED_DT_MOVES_THE_ROWS',
        held,
        probeDetail(held, probes, `two copies of one candidate, in either order, measure byte-identically on one schedule the reference shares (grid walk ${gridSteps} steps); local deformation ${sixty} at dt 1/60 and ${thirty} at 1/30 with physics on the bending bone, ${stillSixty} at both without it`),
        'P10: physics resets at time 0 and steps at the declared dt identically for the reference and every candidate, and the dt is an input that changes what is measured',
      );
    });

    // --- MQ35: a sample on a shared UV edge is one hit, carried to one world point ------------------------------
    mcGuard('MQ35', () => {
      const probes: string[] = [];
      // A column at x = 16.5 puts a vertical edge through every pixel centre of column 16: (16.5/64, (y + 0.5)/16).
      const edgeCols = [0, 16.5, 32, 48, 64];
      const edged = mcBuild(dir, 'edged', { mesh: mcMesh({ columns: edgeCols }), physics: true });
      const doc = readModel(edged);
      const g = doc.skins.find((k) => k.name === 'default')?.attachments.strip?.strip?.geometry;
      const pose = poseRawSetup(underNoSkin(doc));
      const world = pose.drawn.find((d) => d.slot === 'strip')?.vertices ?? [];
      let onEdge = 0;
      if (g === undefined || g.kind !== 'mesh') probes.push('the edged build has no strip mesh');
      else {
        const samples: Array<{ uv: [number, number] }> = [];
        for (let y = 0; y < MC_H; y++) samples.push({ uv: [(edgeCols[1]) / MC_W, (y + 0.5) / MC_H] });
        const carriers = uvCarriers(g.uvs, g.triangles, samples, 'edged');
        carriers.forEach((c, j) => {
          if (c === null) {
            probes.push(`sample ${j} on the edge has no carrier`);
            return;
          }
          // The test's own reading: every triangle containing the sample, and the point each carries it to.
          const points: Array<[number, number]> = [];
          for (let t = 0; t * 3 < g.triangles.length; t++) {
            const ids = [g.triangles[t * 3], g.triangles[t * 3 + 1], g.triangles[t * 3 + 2]];
            const [a, b, cc] = ids.map((i) => [g.uvs[i * 2], g.uvs[i * 2 + 1]]);
            const p = samples[j].uv;
            const det = (b[1] - cc[1]) * (a[0] - cc[0]) + (cc[0] - b[0]) * (a[1] - cc[1]);
            const l0 = ((b[1] - cc[1]) * (p[0] - cc[0]) + (cc[0] - b[0]) * (p[1] - cc[1])) / det;
            const l1 = ((cc[1] - a[1]) * (p[0] - cc[0]) + (a[0] - cc[0]) * (p[1] - cc[1])) / det;
            const lam = [l0, l1, 1 - l0 - l1];
            if (Math.min(...lam) < -1e-9) continue;
            points.push([lam.reduce((s, l, k) => s + l * world[ids[k] * 2], 0), lam.reduce((s, l, k) => s + l * world[ids[k] * 2 + 1], 0)]);
          }
          if (points.length >= 2) onEdge++;
          const spread = Math.max(...points.map((q) => Math.hypot(q[0] - points[0][0], q[1] - points[0][1])));
          if (spread > 1e-9) probes.push(`sample ${j}: its ${points.length} containing triangles carry it to points ${spread} apart`);
        });
        if (onEdge === 0) probes.push('no sample lay in two triangles, so the shared edge was never exercised');
      }
      const r = refusalOf(mcInput(edged, [{ id: 'itself', model: edged }]));
      const run = r === null ? compareMeshesInMotion(mcInput(edged, [{ id: 'itself', model: edged }])) : null;
      if (r !== null) probes.push(`the edged mesh against itself was refused: ${r.message}`);
      else if (rowOf(run!.candidates[0], 'MQ_LOCAL_DEFORMATION')?.value !== 0) probes.push(`the edged mesh against itself reads ${rowOf(run!.candidates[0], 'MQ_LOCAL_DEFORMATION')?.value}`);
      const held = probes.length === 0;
      say(
        'MQ35_CONTROL_A_SAMPLE_ON_A_SHARED_UV_EDGE_IS_ONE_HIT_CARRIED_TO_ONE_WORLD_POINT',
        held,
        probeDetail(held, probes, `${onEdge} pixel centres on the edge x = ${edgeCols[1]} each lie in two triangles by the test's own barycentric reading, which carry them to one setup world point; each is one carrier, and the mesh compares with itself at 0 without a refusal`),
        'correction 4: across a shared edge or vertex the carriers agree on the carried point by construction, so the hit is one hit — the refusal is for overlap, not adjacency',
      );
    });

    // --- MQ36: overlapping UV triangles give a sample two carriers, refused naming the sample and both triangles ---
    mcGuard('MQ36', () => {
      const probes: string[] = [];
      // Top vertex 1's UV slid past vertex 2's: triangles 0–3 now fold over their neighbours in UV, positions untouched.
      const folded = mcEdit(reference, (doc) => {
        const skin = (doc.skins as Array<Record<string, unknown>>).find((k) => k.name === 'default')!;
        const att = ((skin.attachments as Record<string, Record<string, Record<string, unknown>>>).strip.strip);
        const uvs = att.uvs as number[];
        uvs[2] = 40 / MC_W;
      });
      const r = refusalOf(mcInput(reference, [{ id: 'folded', model: folded }]));
      const m = r?.message.match(/sample at uv \(([^,]+), ([^)]+)\) lies in (\d+) UV triangles — (.*?) — that do not/);
      const named = m === null || m === undefined ? [] : [...m[4].matchAll(/triangle (\d+) \(vertices (\d+), (\d+), (\d+)\)/g)].map((x) => ({ t: Number(x[1]), v: [Number(x[2]), Number(x[3]), Number(x[4])] }));
      if (r?.code !== 'COMPARE_UV_CARRIER_NOT_UNIQUE' || !r.message.includes('candidate "folded"')) probes.push(`refusal ${r?.code ?? 'none'}: ${r?.message}`);
      else if (named.length < 2) probes.push(`the refusal names ${named.length} triangle(s): ${r.message}`);
      else {
        // The test's own check: the named sample lies in every named triangle of the folded UVs, and no two of them share
        // the edge or vertex it sits on.
        const doc = JSON.parse(folded) as { skins: Array<{ name: string; attachments: { strip: { strip: { uvs: number[] } } } }> };
        const uvs = doc.skins.find((k) => k.name === 'default')!.attachments.strip.strip.uvs;
        const p = [Number(m![1]), Number(m![2])];
        const inside = named.every(({ v }) => {
          const [a, b, c] = v.map((i) => [uvs[i * 2], uvs[i * 2 + 1]]);
          const cross = (o: number[], q: number[], s: number[]): number => (q[0] - o[0]) * (s[1] - o[1]) - (q[1] - o[1]) * (s[0] - o[0]);
          const s1 = cross(a, b, p);
          const s2 = cross(b, c, p);
          const s3 = cross(c, a, p);
          return (s1 >= -1e-12 && s2 >= -1e-12 && s3 >= -1e-12) || (s1 <= 1e-12 && s2 <= 1e-12 && s3 <= 1e-12);
        });
        if (!inside) probes.push(`the named sample (${p.join(', ')}) is not inside every named triangle by the test's own reading`);
      }
      const held = probes.length === 0;
      say(
        'MQ36_OVERLAPPING_UV_TRIANGLES_GIVING_A_SAMPLE_TWO_CARRIERS_ARE_REFUSED_NAMING_THE_SAMPLE_AND_BOTH_TRIANGLES',
        held,
        probeDetail(held, probes, `${r?.message.slice(0, 300)}…`),
        'correction 4: a sample two overlapping triangles carry would be carried by an arbitrary one, so the comparison map is unambiguous or refused',
      );
    });

    // --- MQ37: a nonuniformly scaled setup reports its two declared singular scales and no single ratio ---------
    mcGuard('MQ37', () => {
      const probes: string[] = [];
      const SX = 2;
      const SY = 0.5;
      const ROT = 30;
      const scaledRef = mcBuild(dir, 'scaled-reference', { mesh: mcMesh({ columns: fine }), a: { scaleX: SX, scaleY: SY, rotation: ROT } });
      const scaledQuad = mcBuild(dir, 'scaled-quad', { mesh: mcMesh({ columns: [0, 64] }), a: { scaleX: SX, scaleY: SY, rotation: ROT } });
      const report = compareMeshesInMotion(mcInput(scaledRef, [{ id: 'quad', model: scaledQuad }], { schedule: { ...stepped(1 / 60)!, physics: { mode: 'none' } }, bounds: { maxLocalDeformation: 1e9 } }));
      const row = rowOf(report.candidates[0], 'MQ_LOCAL_DEFORMATION');
      const map = row?.motion?.setupMap;
      // A rotation times a scale: its singular values are the two scales; its matrix [cos·sx, −sin·sy; sin·sx, cos·sy].
      const rad = (ROT * Math.PI) / 180;
      const expected = [Math.cos(rad) * SX, -Math.sin(rad) * SY, Math.sin(rad) * SX, Math.cos(rad) * SY];
      if (map === undefined) probes.push('no setup map on the world row');
      else {
        if (map.bone !== 'a') probes.push(`the map is bone ${map.bone}'s; the slot's bone is a`);
        if (JSON.stringify(map.singularScales) !== JSON.stringify([Math.max(SX, SY), Math.min(SX, SY)])) probes.push(`singular scales ${JSON.stringify(map.singularScales)}; declared ${SX} and ${SY}`);
        if (map.linear.some((v, i) => Math.abs(v - expected[i]) > 1e-5)) probes.push(`linear ${JSON.stringify(map.linear)}; the declared rotation and scale give ${JSON.stringify(expected.map(r6))}`);
        if (JSON.stringify(Object.keys(map)) !== JSON.stringify(['bone', 'linear', 'singularScales'])) probes.push(`the map carries ${Object.keys(map).join(', ')}`);
      }
      if (row?.unit !== 'world') probes.push(`the row's unit is ${row?.unit}`);
      const text = writeMeshQualityReport(report);
      if (/ratio"?\s*:\s*\d|worldPerPixel|pxPerWorld|"scale"\s*:/i.test(text.replace(/"unit": "ratio"/g, ''))) probes.push('the document carries a single world/px ratio');
      const held = probes.length === 0;
      say(
        'MQ37_A_NONUNIFORMLY_SCALED_SETUP_REPORTS_TWO_DECLARED_SINGULAR_SCALES_AND_NO_SINGLE_RATIO',
        held,
        probeDetail(held, probes, `bone a declared at scale ${SX} × ${SY}, turned ${ROT}°: the world row states its slot bone's setup 2×2 ${JSON.stringify(map?.linear)} and singular scales ${JSON.stringify(map?.singularScales)}, and no single ratio anywhere in the document`),
        'correction 4: a single world-per-pixel ratio is wrong under nonuniform scale or shear, so the declared map is stated with its two singular scales, read from the build and never fitted to vertices',
      );
    });

    // --- MQ41: a nonzero warm-up is refused by name and not run as zero -----------------------------------------
    mcGuard('MQ41', () => {
      const probes: string[] = [];
      const warm = (w: number, ref = reference): MotionComparisonInput => mcInput(ref, [{ id: 'quad', model: quad }], { schedule: { ...stepped(1 / 60)!, physics: { mode: 'step', dt: 1 / 60, warmupSteps: w as 0 } } });
      const r = refusalOf(warm(1));
      if (r?.code !== 'COMPARE_WARMUP_UNSUPPORTED' || !r.message.includes('warmupSteps is 1') || !r.message.includes('required 0')) probes.push(`warmupSteps 1: ${r?.code ?? 'not refused'} — ${r?.message}`);
      // Refused before anything is read or posed: the same input with an unreadable reference still names the warm-up.
      const early = refusalOf(warm(1, 'not a model document'));
      if (early?.code !== 'COMPARE_WARMUP_UNSUPPORTED') probes.push(`with an unreadable reference the refusal is ${early?.code}: the warm-up is refused before any build is read`);
      // The same call at 0 runs — so the refusal is the warm-up's, not the schedule's.
      const zero = refusalOf(warm(0));
      if (zero !== null) probes.push(`warmupSteps 0 was refused too: ${zero.message}`);
      const held = probes.length === 0;
      say(
        'MQ41_A_NONZERO_WARMUP_IS_REFUSED_BY_NAME_AND_NOT_RUN_AS_ZERO',
        held,
        probeDetail(held, probes, `${r?.message} — refused before any document is read, and the same schedule at 0 runs`),
        'P10: no warm-up exists in the tree; a caller asking for one gets a refusal by name rather than a report it would read as warmed up',
      );
    });

    // --- MQ42: a selection frame is never held out, and an empty held-out set makes no held-out claim -----------
    mcGuard('MQ42', () => {
      const probes: string[] = [];
      const chosen = 'bend@grid@0.5';
      const one = compareMeshesInMotion(mcInput(reference, [{ id: 'quad', model: quad }], { schedule: { ...stepped(1 / 60)!, selection: [chosen] }, bounds: { maxLocalDeformation: 1e9 } }));
      const walked = one.candidates[0].motion?.schedule.walked ?? [];
      const roleOf = (id: string): string | undefined => walked.find((f) => f.id === id)?.role;
      if (roleOf(chosen) !== 'selection') probes.push(`${chosen} is ${roleOf(chosen)}`);
      if (roleOf('setup') !== 'baseline') probes.push(`setup is ${roleOf('setup')}`);
      if (walked.some((f) => f.id !== chosen && f.id !== 'setup' && f.role !== 'held-out')) probes.push('a frame outside the selection is not held out');
      const row = rowOf(one.candidates[0], 'MQ_LOCAL_DEFORMATION');
      if (row?.motion?.byRole.heldOut?.frame === chosen) probes.push('the held-out worst is the selection frame');
      if (row?.motion?.byRole.selection?.frame !== chosen) probes.push(`the selection reading is at ${row?.motion?.byRole.selection?.frame}`);
      if (one.candidates[0].motion?.schedule.heldOutClaim !== true) probes.push('a schedule with held-out frames made no held-out claim');
      // Every walked frame chosen: no held-out frame, no held-out claim, and no held-out reading on any row.
      const all = walked.filter((f) => f.id !== 'setup').map((f) => f.id);
      const none = compareMeshesInMotion(mcInput(reference, [{ id: 'quad', model: quad }], { schedule: { ...stepped(1 / 60)!, selection: all }, bounds: { maxLocalDeformation: 1e9 } }));
      const s = none.candidates[0].motion?.schedule;
      if (s?.heldOutClaim !== false || JSON.stringify(s.roles) !== JSON.stringify(['baseline', 'selection'])) probes.push(`every frame selected: heldOutClaim ${s?.heldOutClaim}, roles ${JSON.stringify(s?.roles)}`);
      if (none.candidates[0].motion?.rows.some((r) => r.motion?.byRole.heldOut !== null)) probes.push('a row carries a held-out reading with no held-out frame');
      // Planted: a selection id the schedule does not walk would be read as held out if it were not refused.
      const stray = refusalOf(mcInput(reference, [{ id: 'quad', model: quad }], { schedule: { ...stepped(1 / 60)!, selection: ['bend@grid@0.3'] } }));
      if (stray?.code !== 'COMPARE_INPUT_MISSING' || !stray.message.includes('"bend@grid@0.3"')) probes.push(`an unscheduled selection id: ${stray?.code ?? 'not refused'} — ${stray?.message}`);
      const held = probes.length === 0;
      say(
        'MQ42_A_SELECTION_FRAME_IS_NEVER_HELD_OUT_AND_AN_EMPTY_HELD_OUT_SET_MAKES_NO_HELD_OUT_CLAIM',
        held,
        probeDetail(held, probes, `${chosen} selected: it is the selection reading and never the held-out one, setup is the baseline, the other ${walked.length - 2} frames held out; all ${all.length} frames selected: roles ${JSON.stringify(s?.roles)}, heldOutClaim ${s?.heldOutClaim}, no held-out reading; a selection id the schedule does not walk is ${stray?.code}`),
        'P11: parts supplies the split and rigc invents none — a frame that chose a candidate is not evidence about it, and no held-out claim is made from no held-out frame',
      );
    });

    // ===== Stage C2 (issue #1230): the rest of the contract's motion controls, printed from MQ56 up ===============
    // The contract numbers them MQ11, MQ12, MQ13, MQ31, MQ38 and the motion halves of MQ19, MQ21 and MQ28; those
    // numbers are mesh-quality's or already printed here, and a code names one control (TY17), so each is printed under
    // the next free number with the contract's statement — the mapping is docs/MESH_REDUCTION.md's control list.
    const still = (over: Partial<MotionComparisonInput> = {}): Partial<MotionComparisonInput> => ({ schedule: { ...stepped(1 / 60)!, physics: { mode: 'none' } }, ...over });
    /** The art samples of a mask at the final threshold, counted by the test: every pixel with alpha >= 1. */
    const artCount = (m: { alpha: Uint8Array }): number => m.alpha.reduce((n, a) => n + (a >= 1 ? 1 : 0), 0);
    /** A build's hull, read off its own document. */
    const hullOf = (model: string): number => {
      const g = readModel(model).skins.find((k) => k.name === 'default')?.attachments.strip?.strip?.geometry;
      return g !== undefined && g.kind === 'mesh' && g.hull !== undefined ? g.hull : -1;
    };
    const geometryRow = (c: { geometry: { rows: MeasureRow[] } | null } | null | undefined, code: string): MeasureRow | undefined => c?.geometry?.rows.find((r) => r.code === code && r.object.region === null);
    const localPerFrame = (c: { perFrame?: Array<{ code: string; frame: string; value: number | null }> } | null | undefined): Array<{ frame: string; value: number | null }> => (c?.perFrame ?? []).filter((p) => p.code === 'MQ_LOCAL_DEFORMATION');
    // Rigs whose strip is bound wholly to bone `b`, the one the bend turns: every vertex moves rigidly with it.
    const rigidRef = mcBuild(dir, 'rigid-reference', { mesh: mcMesh({ columns: fine, bone: 'b' }) });
    const rigidQuad = mcBuild(dir, 'rigid-quad', { mesh: mcMesh({ columns: [0, MC_W], bone: 'b' }) });

    // --- MQ56 (the contract's MQ11): two candidates that drop the same art agree and both fail coverage ------------
    mcGuard('MQ56', () => {
      const probes: string[] = [];
      // Both stop at x = 24 — a different triangulation of the same left part of the strip, the right part dropped — and
      // both ride bone `b` rigidly, so where they carry art at all they carry it to the same world point at every frame.
      const keep = 24;
      const three = mcBuild(dir, 'drop-three', { mesh: mcMesh({ columns: [0, keep / 3, keep], bone: 'b' }) });
      const two = mcBuild(dir, 'drop-two', { mesh: mcMesh({ columns: [0, keep], bone: 'b' }) });
      const coverage = r6(keep / MC_W);
      const strict: ArtFitBounds = { minCoverage: 1, maxOvershoot: MC_W, maxUndercut: MC_W };
      // Pairwise, as a diagnostic: one of them standing in as the reference under a loose bound, the other compared to it.
      const pair = compareMeshesInMotion(mcInput(three, [{ id: 'two', model: two }], still()));
      const pairValues = localPerFrame(pair.candidates[0]);
      if (pairValues.length === 0 || pairValues.some((p) => p.value !== 0)) probes.push(`the two read ${JSON.stringify(pairValues.map((p) => p.value))} against each other; they agree, so 0 at every frame`);
      if (pair.candidates[0].motion?.verdict !== 'pass') probes.push(`their pairwise motion verdict is ${pair.candidates[0].motion?.verdict} under a bound of 0`);
      // Against the source that carries all the art, held to coverage: each fails it, by the art it dropped, and neither is accepted.
      const real = compareMeshesInMotion(mcInput(rigidRef, [{ id: 'three', model: three }, { id: 'two', model: two }], still({ candidateArtFit: strict })));
      for (const c of real.candidates) {
        const row = geometryRow(c, 'MQ_COVERAGE');
        if (row?.state !== 'fail' || row.value !== coverage) probes.push(`${c.id}: coverage ${row?.value} (${row?.state}); it keeps ${keep} of ${MC_W} columns, so ${coverage}, failing a bound of 1`);
        if (c.accepted) probes.push(`${c.id} was accepted`);
        const values = localPerFrame(c);
        if (values.some((p) => p.value !== 0)) probes.push(`${c.id} against the reference reads ${JSON.stringify(values.map((p) => p.value))}; on the art it carries it moves with the reference`);
      }
      // And neither can stand in as the reference under the bound the candidates are held to.
      const asReference = refusalOf(mcInput(three, [{ id: 'two', model: two }], still({ referenceArtFit: strict })));
      if (asReference?.code !== 'COMPARE_REFERENCE_FAILS') probes.push(`one of them as the reference under coverage 1: ${asReference?.code ?? 'compared'}`);
      const held = probes.length === 0;
      say(
        'MQ56_TWO_CANDIDATES_THAT_DROP_THE_SAME_ART_AGREE_AND_BOTH_FAIL_COVERAGE',
        held,
        probeDetail(held, probes, `two triangulations that keep ${keep} of ${MC_W} columns read 0 against each other at every frame and against the reference on what they carry, yet each has coverage ${coverage} and fails a bound of 1, so neither is accepted; one of them as the reference under that bound is ${asReference?.code}`),
        '§3 *Independent evidence* (the contract\'s MQ11): two candidates that drop the same art agree perfectly, so pairwise agreement is necessary and never acceptance — each is held to its own art',
      );
    });

    // --- MQ57 (the contract's MQ12): a single-bone rigid motion needs no interior vertex to measure zero ------------
    mcGuard('MQ57', () => {
      const probes: string[] = [];
      const report = compareMeshesInMotion(mcInput(rigidRef, [{ id: 'quad', model: rigidQuad }], still()));
      const c = report.candidates[0];
      const values = localPerFrame(c);
      if (values.length === 0 || values.some((p) => p.value !== 0)) probes.push(`a four-vertex quad on the one bone the bend turns reads ${JSON.stringify(values.map((p) => p.value))}`);
      if (c.counts?.interiorVertices !== 0) probes.push(`the quad has ${c.counts?.interiorVertices} interior vertices`);
      if (c.motion?.verdict !== 'pass' || !c.accepted) probes.push(`motion ${c.motion?.verdict}, accepted ${c.accepted} under a bound of 0`);
      // The same quad split across the two bones is the contrast: the bend is no longer rigid, and it reads.
      const split = rowOf(compareMeshesInMotion(mcInput(stillRef, [{ id: 'quad', model: stillQuad }], still({ bounds: { maxLocalDeformation: 1e9 } }))).candidates[0], 'MQ_LOCAL_DEFORMATION');
      if (!(typeof split?.value === 'number' && split.value > 0)) probes.push(`the same quad weighted across both bones reads ${split?.value}; a bend it has no vertex for has to show`);
      const held = probes.length === 0;
      say(
        'MQ57_A_SINGLE_BONE_RIGID_MOTION_NEEDS_NO_INTERIOR_VERTEX_TO_MEASURE_ZERO',
        held,
        probeDetail(held, probes, `the 4-vertex quad, 0 interior vertices, bound wholly to the bone the bend turns, reads 0 against the ${hullOf(rigidRef)}-vertex reference at all ${values.length} frames; weighted across both bones it reads ${split?.value}`),
        'the contract\'s MQ12: a rigid motion carries every sample by one transform, so a reduction to the hull alone loses nothing in motion — the row must not penalise vertex count',
      );
    });

    // --- MQ58 (the contract's MQ13): a multi-bone bend without interior vertices fails local deformation at the bend frame ---
    mcGuard('MQ58', () => {
      const probes: string[] = [];
      const report = compareMeshesInMotion(mcInput(stillRef, [{ id: 'quad', model: stillQuad }], still()));
      const c = report.candidates[0];
      const row = rowOf(c, 'MQ_LOCAL_DEFORMATION');
      const walked = c.motion?.schedule.walked ?? [];
      // The bend is 0 → 60° linearly over the animation, so the furthest bend is the walked frame at the latest time.
      const bendFrame = walked.filter((f) => f.time !== null).reduce<(typeof walked)[number] | null>((best, f) => (best === null || (f.time ?? 0) > (best.time ?? 0) ? f : best), null);
      if (c.counts?.interiorVertices !== 0) probes.push(`the quad has ${c.counts?.interiorVertices} interior vertices`);
      if (row?.state !== 'fail' || !(typeof row.value === 'number' && row.value > 0)) probes.push(`local deformation ${row?.value} (${row?.state}) under a bound of 0`);
      if (row?.worst?.frame?.id !== bendFrame?.id) probes.push(`the worst frame is ${row?.worst?.frame?.id}; the furthest bend is ${bendFrame?.id}`);
      const atSetup = localPerFrame(c).find((p) => p.frame === 'setup')?.value;
      if (atSetup !== 0) probes.push(`at setup, before any bend, it reads ${atSetup}`);
      if (c.accepted) probes.push('a candidate failing local deformation with motion required was accepted');
      const held = probes.length === 0;
      say(
        'MQ58_A_MULTI_BONE_BEND_WITHOUT_INTERIOR_VERTICES_FAILS_LOCAL_DEFORMATION_AT_THE_BEND_FRAME',
        held,
        probeDetail(held, probes, `the 4-vertex quad weighted across two bones reads 0 at setup and ${row?.value} world units at ${row?.worst?.frame?.id}, the furthest bend, against a reference with a column at the joint; failed, not accepted`),
        'the contract\'s MQ13: a bend needs vertices where it bends, and a mesh without them passes every setup bound — only the motion row can see it, and it has to name the frame',
      );
    });

    // --- MQ59 (the contract's MQ19, motion half): a reference that fails its own coverage is refused as a reference --
    mcGuard('MQ59', () => {
      const probes: string[] = [];
      const halfAt = MC_W / 2;
      const half = mcBuild(dir, 'half', { mesh: mcMesh({ columns: [0, halfAt / 2, halfAt] }) });
      const coverage = r6(halfAt / MC_W);
      const at = (minCoverage: number): ArtFitBounds => ({ minCoverage, maxOvershoot: MC_W, maxUndercut: MC_W });
      const r = refusalOf(mcInput(half, [{ id: 'quad', model: stillQuad }], still({ referenceArtFit: at(1) })));
      const want = ['reference "reference"', 'MQ_COVERAGE', `${coverage}`, '>= 1'];
      if (r?.code !== 'COMPARE_REFERENCE_FAILS' || !want.every((w) => r.message.includes(w))) probes.push(`the half reference under coverage 1: ${r?.code ?? 'compared'} — ${r?.message}`);
      // At its own coverage it is admitted: the refusal is the bound's, not the mesh's.
      const atOwn = refusalOf(mcInput(half, [{ id: 'quad', model: stillQuad }], still({ referenceArtFit: at(coverage) })));
      if (atOwn !== null) probes.push(`at its own coverage ${coverage} it was refused: ${atOwn.message}`);
      // The same mesh as a CANDIDATE under the same bound is measured and reported failing, never refused.
      const asCandidate = refusalOf(mcInput(stillRef, [{ id: 'half', model: half }], still({ candidateArtFit: at(1) })));
      const reported = asCandidate === null ? compareMeshesInMotion(mcInput(stillRef, [{ id: 'half', model: half }], still({ candidateArtFit: at(1) }))).candidates[0] : null;
      if (asCandidate !== null) probes.push(`as a candidate it was refused: ${asCandidate.message}`);
      else if (reported?.geometry?.verdict !== 'fail' || reported.accepted) probes.push(`as a candidate: geometry ${reported?.geometry?.verdict}, accepted ${reported?.accepted}`);
      const held = probes.length === 0;
      say(
        'MQ59_A_REFERENCE_THAT_FAILS_ITS_OWN_COVERAGE_IS_REFUSED_AS_A_REFERENCE',
        held,
        probeDetail(held, probes, `${r?.message.slice(0, 260)}… — at its own coverage ${coverage} it is admitted, and as a candidate under the same bound it is reported failing, not refused`),
        'P8 and §3 *Independent evidence* (a), the contract\'s MQ19: a deviation from a reference that does not carry its own art is not evidence, so the reference is gated before anything is compared to it',
      );
    });

    // --- MQ60 (the contract's MQ21, motion half): a domain under its floor is not measurable with its count ---------
    mcGuard('MQ60', () => {
      const probes: string[] = [];
      const art = artCount(mask);
      const hull = hullOf(stillRef);
      if (hull < 1) probes.push(`the reference states a hull of ${hull}, so there is no hull sample to test the floor against`);
      const local = (floor: number, regions: CompareAttachment['regions'] = []): MeasureRow[] =>
        (compareMeshesInMotion(mcInput(stillRef, [{ id: 'quad', model: stillQuad }], still({ attachments: [{ ...compared, minArtSamples: floor, regions }], bounds: { maxLocalDeformation: 1e9 } }))).candidates[0].motion?.rows ?? []).filter((r) => r.code === 'MQ_LOCAL_DEFORMATION');
      // The attachment: a floor one above its art. Its hull samples would meet it, and do not count.
      const under = local(art + 1).find((r) => r.object.region === null);
      if (under?.state !== 'not-measurable' || under.art?.samples !== art || under.sampling?.count !== art + hull || !under.reason?.includes(`${art} art sample(s)`) || !under.reason.includes(`${art + 1}`)) {
        probes.push(`a floor of ${art + 1}: ${under?.state}, art ${under?.art?.samples}, sampled ${under?.sampling?.count}, "${under?.reason}"; required not-measurable naming ${art} of ${art + 1}, over ${art + hull} samples`);
      }
      const at = local(art).find((r) => r.object.region === null);
      if (at?.state !== 'pass') probes.push(`at a floor of exactly ${art} the row is ${at?.state}`);
      // A region: the strip's left end, closed, so the hull's two left vertices lie on it. Counted by the test.
      const edge = MC_W / 8;
      const polygon: Array<[number, number]> = [[0, 0], [edge, 0], [edge, MC_H], [0, MC_H]];
      const inside = (x: number, y: number): boolean => x >= 0 && x <= edge && y >= 0 && y <= MC_H;
      let regionArt = 0;
      for (let y = 0; y < MC_H; y++) for (let x = 0; x < MC_W; x++) if (mask.alpha[y * MC_W + x] >= 1 && inside(x + 0.5, y + 0.5)) regionArt++;
      const g = readModel(stillRef).skins.find((k) => k.name === 'default')?.attachments.strip?.strip?.geometry;
      let regionHull = 0;
      if (g !== undefined && g.kind === 'mesh') for (let v = 0; v < hull; v++) if (inside(g.uvs[v * 2] * MC_W, g.uvs[v * 2 + 1] * MC_H)) regionHull++;
      if (regionHull < 1) probes.push('no hull vertex lies in the region, so the region floor cannot show hull samples not counting');
      const rows = local(art, [
        { name: 'under', polygon, minArtSamples: regionArt + 1 },
        { name: 'at', polygon, minArtSamples: regionArt },
      ]);
      const rUnder = rows.find((r) => r.object.region === 'under');
      const rAt = rows.find((r) => r.object.region === 'at');
      if (rUnder?.state !== 'not-measurable' || rUnder.art?.samples !== regionArt || rUnder.sampling?.count !== regionArt + regionHull) probes.push(`region floor ${regionArt + 1}: ${rUnder?.state}, art ${rUnder?.art?.samples}, sampled ${rUnder?.sampling?.count}; required not-measurable with ${regionArt} art over ${regionArt + regionHull} samples`);
      if (rAt?.state !== 'pass' || rAt.art?.samples !== regionArt) probes.push(`region floor ${regionArt}: ${rAt?.state} with ${rAt?.art?.samples} art`);
      const held = probes.length === 0;
      say(
        'MQ60_A_DOMAIN_UNDER_ITS_SAMPLE_FLOOR_IS_NOT_MEASURABLE_WITH_ITS_COUNT_AND_HULL_SAMPLES_DO_NOT_RAISE_IT',
        held,
        probeDetail(held, probes, `the attachment: ${art} art samples and ${hull} hull samples, a floor of ${art + 1} is not measurable naming ${art} and one of ${art} passes; a region with ${regionArt} art and ${regionHull} hull samples: floor ${regionArt + 1} not measurable, ${regionArt} measured`),
        'P9, the contract\'s MQ21: a domain under its floor is never a pass over nothing, and the hull UVs are samples of the comparison but not evidence of art, so they never lift a domain over its floor',
      );
    });

    // --- MQ61 (the contract's MQ28, motion half): a duplicate candidate id is refused naming both ------------------
    mcGuard('MQ61', () => {
      const probes: string[] = [];
      const twin = refusalOf(mcInput(reference, [{ id: 'twin', model: quad }, { id: 'twin', model: quad }]));
      if (twin?.code !== 'COMPARE_INPUT_MISSING' || !['candidates[1]', 'candidates[0]', '"twin"'].every((w) => twin.message.includes(w))) probes.push(`two candidates "twin": ${twin?.code ?? 'compared'} — ${twin?.message}`);
      const asRef = refusalOf(mcInput(reference, [{ id: 'reference', model: quad }]));
      if (asRef?.code !== 'COMPARE_INPUT_MISSING' || !['candidates[0]', 'that reference has', '"reference"'].every((w) => asRef.message.includes(w))) probes.push(`a candidate with the reference's id: ${asRef?.code ?? 'compared'} — ${asRef?.message}`);
      const distinct = refusalOf(mcInput(reference, [{ id: 'first', model: quad }, { id: 'second', model: quad }]));
      if (distinct !== null) probes.push(`two distinct ids were refused: ${distinct.message}`);
      const held = probes.length === 0;
      say(
        'MQ61_A_DUPLICATE_CANDIDATE_ID_IS_REFUSED_NAMING_BOTH',
        held,
        probeDetail(held, probes, `${twin?.message.slice(0, 200)}…; a candidate under the reference's id is refused the same way, and the same model under two distinct ids is compared`),
        'correction 1, the contract\'s MQ28: a report echoes each build by its id, so two builds under one id would be one row nobody can attribute',
      );
    });

    // --- MQ62 (the contract's MQ31): local deformation states its sample domain and count; a sample removed lowers it ---
    mcGuard('MQ62', () => {
      const probes: string[] = [];
      const hull = hullOf(stillRef);
      const rowWith = (m: typeof mask): MeasureRow | undefined => rowOf(compareMeshesInMotion(mcInput(stillRef, [{ id: 'quad', model: stillQuad }], still({ attachments: [{ ...compared, art: { ...compared.art, mask: m } }], bounds: { maxLocalDeformation: 1e9 } }))).candidates[0], 'MQ_LOCAL_DEFORMATION');
      const whole = rowWith(mask);
      const art = artCount(mask);
      if (whole?.sampling === undefined || whole.sampling.count !== art + hull || !whole.sampling.domain.includes('alpha >= 1') || !whole.sampling.domain.includes('hull')) probes.push(`the row samples ${JSON.stringify(whole?.sampling)}; required the finite domain named (art at alpha >= 1 and the hull's UVs) over ${art} + ${hull}`);
      if (whole?.art?.samples !== art) probes.push(`art samples ${whole?.art?.samples}; the mask has ${art}`);
      // One art pixel cleared, inside the strip: one sample fewer, and nothing else about the domain changes.
      const cleared = new Uint8Array(mask.alpha);
      cleared[(MC_H / 2) * MC_W + MC_W / 4] = 0;
      const less = rowWith({ ...mask, alpha: cleared });
      if (less?.sampling?.count !== (whole?.sampling?.count ?? 0) - 1 || less?.art?.samples !== art - 1 || less.sampling.domain !== whole?.sampling?.domain) probes.push(`one pixel cleared: sampled ${less?.sampling?.count}, art ${less?.art?.samples}; required one fewer of each over the same domain`);
      const held = probes.length === 0;
      say(
        'MQ62_LOCAL_DEFORMATION_STATES_ITS_SAMPLE_DOMAIN_AND_COUNT_AND_A_SAMPLE_REMOVED_LOWERS_THE_COUNT',
        held,
        probeDetail(held, probes, `"${whole?.sampling?.domain}", ${whole?.sampling?.count} samples (${art} art + ${hull} hull); one art pixel cleared: ${less?.sampling?.count}`),
        'correction 2, the contract\'s MQ31: a sampled row is a maximum over a finite set it names, never a continuous maximum, and the count is the set\'s — so removing a sample has to show',
      );
    });

    // --- MQ63 (the contract's MQ38): candidates differing only in allowlisted inputs are compared; a permitted fold is listed --
    mcGuard('MQ63', () => {
      const probes: string[] = [];
      // The bend taken far enough to turn the quad's first triangle over (b at 170°, the joint 32 px from the far edge),
      // under a rig that exempts the slot from A39 — and the same rig without the exemption, as the contrast.
      const far = 170;
      const foldRef = mcBuild(dir, 'fold-reference', { mesh: mcMesh({ columns: fine }), bend: far, mayFold: true });
      const foldQuad = mcBuild(dir, 'fold-quad', { mesh: mcMesh({ columns: [0, MC_W] }), bend: far, mayFold: true });
      const heldRef = mcBuild(dir, 'held-reference', { mesh: mcMesh({ columns: fine }), bend: far });
      const heldQuad = mcBuild(dir, 'held-quad', { mesh: mcMesh({ columns: [0, MC_W] }), bend: far });
      // Allowlisted inputs beyond the mesh: atlas layout (the pages) and the Spine file's digest, both moved.
      const relaid = mcEdit(foldQuad, (doc) => {
        // The page doubled in each direction and every region moved into its right half: a different packing of the same art.
        for (const page of doc.pages as Array<{ width: number; height: number; regions: Array<{ x: number }> }>) {
          for (const region of page.regions) region.x += page.width;
          page.width *= 2;
          page.height *= 2;
        }
        const spine = doc.spine as Record<string, unknown>;
        spine.sha256 = '0'.repeat(64);
      });
      const loose = { bounds: { maxLocalDeformation: 1e9 } };
      const refused = refusalOf(mcInput(foldRef, [{ id: 'relaid', model: relaid }], still(loose)));
      if (refused !== null) probes.push(`the relaid quad was refused: ${refused.message}`);
      const run = refused === null ? compareMeshesInMotion(mcInput(foldRef, [{ id: 'relaid', model: relaid }], still(loose))) : null;
      const row = rowOf(run?.candidates[0], 'MQ_INVERSION');
      const folds = row?.motion?.folds ?? [];
      const walkedIds = new Set((run?.candidates[0].motion?.schedule.walked ?? []).map((f) => f.id));
      // The test's own reading of the list: the most folds at one frame is the row's value.
      const perFrameFolds = new Map<string, number>();
      for (const f of folds) perFrameFolds.set(f.frame, (perFrameFolds.get(f.frame) ?? 0) + 1);
      const most = Math.max(0, ...perFrameFolds.values());
      if (folds.length === 0) probes.push('no fold was listed; the bend was meant to turn a triangle over');
      if (row?.state !== 'undeclared' || row.bound !== null || row.value !== most || most === 0) probes.push(`the exempt row is ${row?.state}, bound ${JSON.stringify(row?.bound)}, value ${row?.value}; required undeclared, no bound, and the fold count ${most} — never zeroed`);
      if (folds.some((f) => !walkedIds.has(f.frame))) probes.push(`a fold names a frame the schedule did not walk: ${JSON.stringify(folds)}`);
      // Without the exemption the same count is held to 0 and fails: the exemption moved the bound and nothing else.
      const strict = rowOf(compareMeshesInMotion(mcInput(heldRef, [{ id: 'quad', model: heldQuad }], still(loose))).candidates[0], 'MQ_INVERSION');
      if (strict?.state !== 'fail' || strict.value !== row?.value || strict.motion?.folds !== undefined) probes.push(`without the exemption: ${strict?.state} at ${strict?.value}, folds ${JSON.stringify(strict?.motion?.folds)}; required the same count failing a bound of 0`);
      const held = probes.length === 0;
      say(
        'MQ63_CONTROL_CANDIDATES_DIFFERING_ONLY_IN_ALLOWLISTED_INPUTS_ARE_COMPARED_AND_A_PERMITTED_FOLD_IS_LISTED_NOT_ZEROED',
        held,
        probeDetail(held, probes, `a quad with its pages and Spine digest also changed is compared; bent to ${far}° under deformMayFold its inversion row is ${row?.state} at ${row?.value} with ${folds.length} fold(s) listed at ${[...perFrameFolds.keys()].join(', ')}; without the exemption the same ${strict?.value} fails`),
        'correction 5, the contract\'s MQ38: the allowlist is exactly the mesh, what follows from it and atlas layout, so those may differ and be compared; and an exemption from A39 removes a bound, never the evidence',
      );
    });

    // --- MQ64 (#1236): a comparison over a contour-GENERATED build is accepted; the sign flipped on read fails orientation --
    // ⭐ Every other control here compares authored strips, which the test winds counter-clockwise itself — so the one
    // input a consumer most often brings, a mesh the `contour` generator built, was never compared. It was refused on
    // every build: the generator emitted clockwise in Spine world and MQ_ORIENTATION read all of it as flipped (#1236,
    // found by the install smoke's flag rig). Built here by the tree's compiler from a lozenge of art inside the window.
    mcGuard('MQ64', () => {
      const probes: string[] = [];
      const lozengeMask = mqMask(plates, 'lozenge', MC_W, MC_H, (x, y) => (x >= 6 && x < MC_W - 6 && y >= 3 && y < MC_H - 3 && Math.abs(x - MC_W / 2) / (MC_W / 2 - 6) + Math.abs(y - MC_H / 2) / (MC_H / 2) < 1.4 ? 255 : 0));
      const lozenge: CompareAttachment = { ...compared, art: { ...compared.art, mask: lozengeMask } };
      const contour = mcBuild(dir, 'contour', {
        mesh: { type: 'mesh', image: 'lozenge.png', generator: { kind: 'contour', tolerance: 0.9, margin: 1.2, maxVertices: 32 } },
        budget: { meshSlots: 1, meshTriangles: 64 },
      });
      const input = (candidate: string, id: string): MotionComparisonInput => mcInput(contour, [{ id, model: candidate }], { attachments: [lozenge] });
      const self = compareMeshesInMotion(input(contour, 'itself'));
      const orientationOf = (c: MeshQualityReport['candidates'][number] | null | undefined): MeasureRow | undefined => c?.geometry?.rows.find((r) => r.code === 'MQ_ORIENTATION');
      const refRow = orientationOf(self.reference);
      const selfRow = orientationOf(self.candidates[0]);
      const triangles = self.candidates[0].counts?.triangles ?? 0;
      if (triangles === 0) probes.push('the contour build carries no triangles to read');
      if (refRow?.value !== 0 || refRow.state !== 'pass') probes.push(`the reference's MQ_ORIENTATION is ${refRow?.state} at ${refRow?.value}; required 0`);
      if (selfRow?.value !== 0 || selfRow.state !== 'pass') probes.push(`the candidate's MQ_ORIENTATION is ${selfRow?.state} at ${selfRow?.value}; required 0`);
      if (self.candidates[0].accepted !== true) probes.push(`the contour build against itself is not accepted: geometry ${self.candidates[0].geometry?.verdict}, motion ${self.candidates[0].motion?.verdict}`);
      // The plant: the sign flipped on read — every triangle's last two corners swapped in the candidate's model document,
      // which is how the generator's triangles read before #1236. Triangles are allowlisted, so the pair is still compared.
      const flipped = mcEdit(contour, (doc) => {
        for (const skin of doc.skins as Array<{ attachments: Record<string, Record<string, { triangles?: number[] }>> }>) {
          const t = skin.attachments.strip?.strip?.triangles;
          if (t === undefined) continue;
          for (let i = 0; i + 2 < t.length; i += 3) [t[i + 1], t[i + 2]] = [t[i + 2], t[i + 1]];
        }
      });
      const plant = compareMeshesInMotion(input(flipped, 'flipped'));
      const plantRow = orientationOf(plant.candidates[0]);
      const named = plantRow?.worst?.at.triangle;
      if (plantRow?.state !== 'fail' || plantRow.value !== triangles || typeof named !== 'number' || named < 0 || named >= triangles) probes.push(`the sign flipped on read: MQ_ORIENTATION ${plantRow?.state} at ${plantRow?.value} naming ${JSON.stringify(plantRow?.worst?.at)}; required fail at ${triangles} naming one of them`);
      if (plant.candidates[0].accepted !== false) probes.push('the flipped candidate is accepted');
      const held = probes.length === 0;
      say(
        'MQ64_A_COMPARISON_OVER_A_CONTOUR_GENERATED_BUILD_IS_ACCEPTED_AND_THE_SIGN_FLIPPED_ON_READ_FAILS_ORIENTATION_NAMING_THE_TRIANGLE',
        held,
        probeDetail(
          held,
          probes,
          `a contour-generated build of ${triangles} triangles against itself: MQ_ORIENTATION ${refRow?.value} for the reference and ${selfRow?.value} for the candidate, accepted ${self.candidates[0].accepted}; ` +
            `its triangles read with the sign flipped: MQ_ORIENTATION ${plantRow?.value} of ${triangles}, fail, naming triangle ${named}, accepted ${plant.candidates[0].accepted}`,
        ),
        '#1236: MQ_ORIENTATION holds a source counter-clockwise in Spine world, so a generated build has to arrive that way or no comparison over it can ever be accepted, and a sign read the other way has to be named',
      );
    });

    // --- MQ74 (#1254): referenceArtFit and candidateArtFit read a distance bound declared null as mesh-quality does ---
    mcGuard('MQ74', () => {
      const probes: string[] = [];
      const halfAt = MC_W / 2;
      const half = mcBuild(dir, 'half-null', { mesh: mcMesh({ columns: [0, halfAt / 2, halfAt] }) });
      const coverage = r6(halfAt / MC_W);
      const absent: ArtFitBounds = { minCoverage: coverage, maxOvershoot: null, maxUndercut: null };
      // As the reference: admitted under the nulls, its undercut measured and undeclared; at 0 refused naming the row.
      const asRef = refusalOf(mcInput(half, [{ id: 'quad', model: stillQuad }], still({ referenceArtFit: absent })));
      if (asRef !== null) probes.push(`the half reference under null distances was refused: ${asRef.code} — ${asRef.message}`);
      const zero = refusalOf(mcInput(half, [{ id: 'quad', model: stillQuad }], still({ referenceArtFit: { ...absent, maxUndercut: 0 } })));
      if (zero?.code !== 'COMPARE_REFERENCE_FAILS' || !zero.message.includes('MQ_UNDERCUT')) probes.push(`the half reference under maxUndercut 0: ${zero?.code ?? 'compared'} — ${zero?.message}; required COMPARE_REFERENCE_FAILS naming MQ_UNDERCUT, so the null is what admitted it`);
      // As a candidate: the row undeclared with its value, the geometry verdict decided by the rows still required.
      const report = asRef === null ? compareMeshesInMotion(mcInput(half, [{ id: 'half', model: half }], still({ referenceArtFit: absent, candidateArtFit: absent }))) : null;
      const undercut = report?.candidates[0]?.geometry?.rows.find((r) => r.code === 'MQ_UNDERCUT');
      if (undercut?.state !== 'undeclared' || undercut.bound !== null || !((undercut.value ?? 0) > 0)) probes.push(`the candidate's MQ_UNDERCUT is ${undercut?.state} at ${undercut?.value} (bound ${JSON.stringify(undercut?.bound)}); required undeclared with a value above 0`);
      if (report !== null && report.candidates[0]?.geometry?.verdict !== 'pass') probes.push(`the candidate's geometry verdict is ${report.candidates[0]?.geometry?.verdict}; required pass on the rows still required`);
      const e = report?.effective;
      if (e?.referenceArtFit?.maxUndercut !== null || e.candidateArtFit?.maxUndercut !== null || e.referenceArtFit.maxOvershoot !== null || e.candidateArtFit.maxOvershoot !== null) probes.push(`effective referenceArtFit ${JSON.stringify(e?.referenceArtFit)} and candidateArtFit ${JSON.stringify(e?.candidateArtFit)} do not echo null`);
      // A field left out is not a null.
      const leftOut: Record<string, unknown> = { ...absent };
      delete leftOut.maxUndercut;
      const missing = refusalOf(mcInput(half, [{ id: 'quad', model: stillQuad }], still({ candidateArtFit: leftOut as unknown as ArtFitBounds })));
      if (missing?.code !== 'COMPARE_INPUT_MISSING' || !missing.message.includes('candidateArtFit')) probes.push(`candidateArtFit with maxUndercut left out: ${missing?.code ?? 'compared'} — ${missing?.message}; required COMPARE_INPUT_MISSING naming candidateArtFit`);
      const held = probes.length === 0;
      say(
        'MQ74_A_COMPARISON_READS_A_DISTANCE_BOUND_DECLARED_NULL_AS_UNDECLARED_ADMITS_THE_REFERENCE_AND_REFUSES_IT_AT_0',
        held,
        probeDetail(
          held,
          probes,
          `the half-strip reference under coverage ${coverage} and null distances: admitted; at maxUndercut 0: ${zero?.code}; as a candidate: MQ_UNDERCUT ${undercut?.state} ${undercut?.value}, geometry ${report?.candidates[0]?.geometry?.verdict}; effective settings echo null; a field left out: ${missing?.code}`,
        ),
        'issue #1254: ArtFitBounds is one type, so the comparison reads its declared absence as the measurement and the reduction do — measured, undeclared, never refusing a reference — and an omitted field stays refused',
      );
    });
    // #1944: malformed input must not disappear when the comparison projects it onto the measurement or a walk.
    mcGuard('MQ190', () => {
      const at = (threshold: number) => mcInput(stillRef, [{ id: 'same', model: stillRef }], {
        attachments: [{ ...compared, art: { ...compared.art, threshold } }],
      });
      const probes: string[] = [];
      for (const value of [NaN, Infinity, 0, 1.5, 256]) {
        const r = refusalOf(at(value));
        if (r?.code !== 'COMPARE_INPUT_MISSING' || !r.message.includes(`attachments[0].art.threshold is ${value};`)) probes.push(`${value}: ${r?.message ?? 'compared'}`);
      }
      const valid = compareMeshesInMotion(at(255));
      const local = rowOf(valid.candidates[0], 'MQ_LOCAL_DEFORMATION');
      if (!valid.candidates[0].accepted || valid.effective.attachments[0].threshold !== 255 || local?.art?.threshold !== 1 || local.art.samples !== artCount(mask)) {
        probes.push(`threshold 255: accepted ${valid.candidates[0].accepted}, art ${JSON.stringify(local?.art)}`);
      }
      say(
        'MQ190_DECLARED_THRESHOLD_IS_VALIDATED_BEFORE_FINAL_THRESHOLD_IS_APPLIED',
        probes.length === 0, probeDetail(probes.length === 0, probes, `non-finite and out-of-range thresholds refused by name, 255 echoed and ${local?.art?.samples} samples at 1`),
        'P4 measures at 1, while the caller’s declared threshold is an independent required field in the report',
      );
    });

    mcGuard('MQ191', () => {
      const probes: string[] = [];
      const holes: Array<[string, (x: MotionComparisonInput) => void]> = [
        ['attachments[1]', (x) => { x.attachments.length++; }],
        ['attachments[0].regions[0]', (x) => { x.attachments[0].regions.length++; }],
        ['attachments[0].regions[0].polygon[1]', (x) => {
          const polygon: Array<[number, number]> = [[0, 0], [MC_W, 0], [0, MC_H]];
          delete polygon[1];
          x.attachments[0].regions.push({ name: 'corner', polygon, minArtSamples: 1 });
        }],
        ['schedule.frames[0]', (x) => { delete x.schedule!.frames[0]; }],
        ['schedule.frames[1].times[1]', (x) => {
          const times = [0, 1];
          delete times[1];
          x.schedule!.frames[1] = { animation: 'bend', times };
        }],
        ['schedule.phases[0]', (x) => { delete x.schedule!.phases[0]; }],
        ['schedule.selection[0]', (x) => { x.schedule!.selection.length++; }],
      ];
      const base = mcInput(stillRef, [{ id: 'same', model: stillRef }]);
      for (const [field, edit] of holes) {
        const input = structuredClone(base);
        edit(input);
        const r = refusalOf(input);
        if (r?.code !== 'COMPARE_INPUT_MISSING' || !r.message.includes(field)) probes.push(`${field}: ${r?.message ?? 'compared'}`);
      }
      if (!compareMeshesInMotion(base).candidates[0].accepted) probes.push('the dense control failed');
      say(
        'MQ191_SPARSE_DOMAINS_AND_SCHEDULES_NAME_THE_MISSING_INDEX',
        probes.length === 0, probeDetail(probes.length === 0, probes, `${holes.length} holes refused by index, dense identity accepted`),
        'a missing frame or region can silently remove the only evidence against a candidate',
      );
    });

    mcGuard('MQ192', () => {
      const edit = (change: (t: number[]) => void) => mcEdit(stillRef, (doc) => {
        const skins = doc.skins as Array<{ name: string; attachments: { strip: { strip: { triangles: number[] } } } }>;
        change(skins.find((s) => s.name === 'default')!.attachments.strip.strip.triangles);
      });
      const repeated = edit((t) => { t[1] = t[0]; });
      const empty = edit((t) => { t.length = 0; });
      const geometry = (ref: string, model: string) => mcInput(ref, [{ id: 'other', model }], { schedule: null, motionRequired: false });
      const badRef = refusalOf(geometry(repeated, stillRef));
      const badCandidate = refusalOf(geometry(stillRef, empty));
      const held = badRef?.code === 'REDUCE_SOURCE_NOT_ONE_LOOP' && badRef.message.includes('build "reference"') && badRef.message.includes('repeats a vertex')
        && badCandidate?.code === 'REDUCE_SOURCE_NOT_ONE_LOOP' && badCandidate.message.includes('build "other"') && badCandidate.message.includes('no outline')
        && compareMeshesInMotion(geometry(stillRef, stillRef)).candidates[0].accepted;
      say(
        'MQ192_UNSUPPORTED_OUTLINES_RETAIN_THE_MEASUREMENT_REFUSAL_AND_BUILD_ID',
        held, `repeated reference corner: ${badRef?.message ?? 'compared'}, empty candidate: ${badCandidate?.message ?? 'compared'}`,
        'a comparison cannot discard an unsupported-topology termination and accept a candidate against a reference with no setup measurement',
      );
    });

    mcGuard('MQ193', () => {
      // Both bones have their origins on the strip centre line. Keep every UV intact and collapse only the bind positions.
      const flat = mcEdit(stillRef, (doc) => {
        const skins = doc.skins as Array<{ name: string; attachments: { strip: { strip: { vertices: { bindings: Array<Array<{ y: number }>> } } } } }>;
        const mesh = skins.find((s) => s.name === 'default')!.attachments.strip.strip;
        for (const bindings of mesh.vertices.bindings) for (const binding of bindings) binding.y = 0;
      });
      const setup = (model: string) => compareMeshesInMotion(mcInput(model, [{ id: 'same', model }], {
        schedule: { frames: ['setup'], phases: ['grid'], physics: { mode: 'none' }, selection: [] },
      })).candidates[0];
      const ordinary = setup(stillRef);
      const collapsed = setup(flat);
      const row = rowOf(collapsed, 'MQ_INVERSION');
      const held = ordinary.accepted && rowOf(ordinary, 'MQ_INVERSION')?.value === 0
        && collapsed.geometry?.verdict === 'pass' && !collapsed.accepted && collapsed.motion?.verdict === 'not-measured'
        && row?.state === 'not-measurable' && row.value === null && row.reason?.includes('A39') === true
        && row.motion?.frames.measured === 0 && row.motion.degenerateAtSetup === collapsed.counts?.triangles
        && collapsed.perFrame?.find((r) => r.code === 'MQ_INVERSION')?.value === null;
      say(
        'MQ193_NO_SETUP_SIGN_CANNOT_PASS_INVERSION_ON_ZERO_TRIANGLES_READ',
        held, `ordinary accepted ${ordinary.accepted}, collapsed accepted ${collapsed.accepted}, inversion ${row?.state}, ${row?.motion?.degenerateAtSetup} degenerate of ${collapsed.counts?.triangles}`,
        'a reversal needs a setup sign, and two identical collapsed meshes supply none even though the art fits the UVs',
      );
    });

    // --- MQ180–MQ182 (#1595): the prepared source is bound to every input and cannot be poisoned by a report reader ---
    mcGuard('MQ180-MQ182', () => {
      const schedule: NonNullable<MotionComparisonInput['schedule']> = { frames: ['setup', { animation: 'bend', times: [0, 1] }], phases: ['grid'], physics: { mode: 'none' }, selection: [] };
      const input = mcInput(stillRef, [{ id: 'quad', model: stillQuad }], { schedule, bounds: { maxLocalDeformation: 1e9 }, perFrame: false, referenceArtFit: { ...loose }, candidateArtFit: { ...loose } });
      const { candidates: _candidates, ...bound } = input;
      const handle = prepareMotionReference(bound);
      const legacy = compareMeshesInMotion(input);
      const first = comparePreparedMotion(handle, input);
      const same = JSON.stringify(first) === JSON.stringify(legacy) && isDeepStrictEqual(first, legacy);
      say('MQ180_PREPARED_REFERENCE_AND_ONE_SHOT_REPORT_BYTES_ARE_IDENTICAL', same, `report bytes and deep values identical ${same}`, 'the candidate, schedule and all art inputs are the same; preparing the reference must not move a reported byte or a signed-zero value');

      const refused = (h: PreparedMotionReference, changed: MotionComparisonInput): string => {
        try { comparePreparedMotion(h, changed); return 'accepted'; }
        catch (e) { return e instanceof MeshReductionError ? `${e.code}: ${e.message}` : `${(e as Error).name}: ${(e as Error).message}`; }
      };
      const altered = (edit: (next: MotionComparisonInput) => void): MotionComparisonInput => { const next = structuredClone(input); edit(next); return next; };
      const mismatches = [
        refused(handle, altered((x) => { x.reference.model += ' '; })),
        refused(handle, altered((x) => { (x.schedule as NonNullable<MotionComparisonInput['schedule']>).selection.push('setup'); })),
        refused(handle, altered((x) => { x.attachments[0].art.mask.alpha[0] ^= 1; })),
        refused(handle, altered((x) => { x.attachments[0].art.mask.width += 1; })),
        refused(handle, altered((x) => { x.attachments[0].art.threshold += 1; })),
        refused(handle, altered((x) => { x.attachments[0].art.frame.width += 1; })),
        refused(handle, altered((x) => { x.attachments[0].minArtSamples += 1; })),
        refused(handle, altered((x) => { x.attachments[0].regions.push({ name: 'region', polygon: [[0, 0], [1, 0], [0, 1]], minArtSamples: 1 }); })),
        refused(handle, altered((x) => { x.referenceArtFit.maxOvershoot = 0; })),
        refused(handle, altered((x) => { x.candidateArtFit.maxOvershoot = 0; })),
        refused(handle, altered((x) => { x.bounds.maxLocalDeformation += 1; })),
        refused(handle, altered((x) => { x.motionRequired = false; })),
        refused(handle, altered((x) => { x.perFrame = true; })),
        refused(handle, altered((x) => { x.motionAmplitude = null; })),
        refused(handle, altered((x) => { x.overBound = { maxSamples: 1, triangles: 'all' }; })),
      ];
      const names = ['reference', 'schedule', 'attachments', 'attachments', 'attachments', 'attachments', 'attachments', 'attachments', 'referenceArtFit', 'candidateArtFit', 'bounds', 'motionRequired', 'perFrame', 'motionAmplitude', 'overBound'];
      const mismatchesNamed = mismatches.every((r, i) => r.startsWith('COMPARE_PREPARED_MISMATCH:') && r.includes(names[i]));
      const forged = refused({ kind: 'prepared-motion-reference/1' } as PreparedMotionReference, input);
      const mutation = structuredClone(input);
      const mutableBound = (({ candidates: _unused, ...rest }) => rest)(mutation);
      const mutableHandle = prepareMotionReference(mutableBound);
      mutation.attachments[0].art.mask.alpha[0] ^= 1;
      const mutationRefused = refused(mutableHandle, mutation);
      say('MQ181_PREPARED_HANDLE_REFUSES_EVERY_CHANGED_BOUND_FIELD_AND_FORGED_HANDLES', mismatchesNamed && forged.startsWith('COMPARE_PREPARED_HANDLE:') && mutationRefused.includes('attachments'), `mismatches ${mismatches.map((r) => r.split(':')[0]).join(', ')}; forged ${forged.split(':')[0]}; mutated alpha ${mutationRefused.split(':')[0]}`, 'the handle cannot silently reuse a model, schedule, sampling option or an art byte after preparation');

      const plusZero = altered((x) => { x.bounds.maxLocalDeformation = 0; });
      const { candidates: _zeroCandidates, ...zeroBound } = plusZero;
      const zeroHandle = prepareMotionReference(zeroBound);
      const minusZero = structuredClone(plusZero);
      minusZero.bounds.maxLocalDeformation = -0;
      const zeroRefusal = refused(zeroHandle, minusZero);
      const minusReport = compareMeshesInMotion(minusZero);
      say('MQ184_SIGNED_ZERO_IN_A_BOUND_IS_NOT_A_DIGEST_ALIAS', zeroRefusal.startsWith('COMPARE_PREPARED_MISMATCH:') && zeroRefusal.includes('bounds') && Object.is(minusReport.effective.motionBounds?.maxLocalDeformation, -0), `+0 handle used with -0: ${zeroRefusal.split(':')[0]}; one-shot echoed -0 ${Object.is(minusReport.effective.motionBounds?.maxLocalDeformation, -0)}`, 'both signed zeros pass bounds validation, and the report keeps the declared bound; a JSON digest would silently reuse the wrong reference row');

      const prepRefusal = (value: MotionReferenceInput): string => {
        try { prepareMotionReference(value); return 'accepted'; }
        catch (e) { return e instanceof MeshReductionError ? `${e.code}: ${e.message}` : `${(e as Error).name}: ${(e as Error).message}`; }
      };
      const malformedModel = prepRefusal({ ...bound, reference: { id: 'reference', model: 7 as unknown as string } });
      const malformedSchedule = prepRefusal({ ...bound, schedule: { ...schedule, phases: ['bad' as 'grid'] } });
      const uncloneable = structuredClone(bound) as MotionReferenceInput & { extra?: () => void };
      uncloneable.extra = () => {};
      const malformedClone = prepRefusal(uncloneable);
      const malformedNamed = [malformedModel, malformedSchedule, malformedClone].every((r) => r.startsWith('COMPARE_INPUT_MISSING:'));
      say('MQ183_PREPARE_REFUSES_MALFORMED_INPUTS_BY_NAME_BEFORE_OR_DURING_COPY', malformedNamed, `model ${malformedModel.split(':')[0]}, schedule ${malformedSchedule.split(':')[0]}, clone ${malformedClone.split(':')[0]}`, 'preparation is a public reader and must never leak a TypeError or DataCloneError');

      if (first.reference?.geometry?.rows[0] !== undefined) first.reference.geometry.rows[0].value = -999;
      if (first.reference?.motion?.rows[0] !== undefined) first.reference.motion.rows[0].value = -999;
      if (first.reference?.perFrame?.[0] !== undefined) first.reference.perFrame[0].value = -999;
      if (first.sourceCounts !== null) first.sourceCounts.triangles = -999;
      if (first.effective.schedule !== null) first.effective.schedule.selection.push('poison');
      const second = comparePreparedMotion(handle, structuredClone(input));
      const unpoisoned = JSON.stringify(second) === JSON.stringify(legacy) && isDeepStrictEqual(second, legacy);
      say('MQ182_RETURNED_REPORT_MUTATION_CANNOT_POISON_THE_PREPARED_REFERENCE', unpoisoned, `second report matches one-shot ${unpoisoned}`, 'every returned reference row, count, schedule and option is a defensive copy; the hidden prepared state survives a caller editing a prior report');
    });
  });
}
