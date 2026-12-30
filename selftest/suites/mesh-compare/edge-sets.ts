import { mqMask, mqFrame } from '../../support/mesh-quality-probes.ts';
import { probeDetail } from '../../support/report.ts';
import {
  MeshReductionError, r6, reduceMeshWith, type MeshReductionInput, type ReductionPlant,
  type AttemptObserver, type EdgeSetAudit, type FloorAudit, type SourceMesh,
} from '../../../src/mesh.ts';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { artRastersOf, stepRastersOf } from '../../../src/meshrasters.ts';
import { compareMeshesInMotion, compareMeshesInMotionPlanted, type ComparePlant, type MotionComparisonInput } from '../../../src/meshcompare.ts';
import { CONTAINS, uvCarriersWith } from '../../../src/meshcarriers.ts';
import { MC_W, MC_H, mcMesh, mcBuild, mcEdit } from './rigs.ts';
import { AB_W, AB_H, abInside, abSource } from './bean.ts';
import { reductionBytes } from './memo.ts';
import type { compareContext } from './strip.ts';
import type { runRamp } from './ramp.ts';

export function runEdgeSets(context: ReturnType<typeof compareContext>, ramp: ReturnType<typeof runRamp>): void {
  const { mcGuard, mcInput, reference, rowOf, dir, say, refusalOf, unit } = context;
  const { mvReduceInput, mvSrc, mvCounts, mvNoProtect } = ramp;

  // --- MQ150 (#1307): the edge sets keyed by number, built only where read, held to the string-keyed construction ----
  // Numbered from MQ150, not the next free MQ144: issue #1302's controls are written from MQ144 in parallel, and the
  // gap keeps the two cards from claiming one number. The reduction's added-edge lists (condition (b) and the load
  // order read them, (b) in order — it names the first edge over weightJump) and the triangulation's edge set the
  // protected edges are looked up in are each built a second time the way they were before the issue, string-keyed,
  // through `EdgeSetAudit`, and compared: a list member for member and in order, a set member for member. Two
  // subjects under the dependant's trial policy (boundary runs 8, the load order, the post-pass): MQ85's traced bean at
  // half its largest source edge jump, so edges are protected and (b) refuses, and MQ79's ramp at 1.5 times its own,
  // so nothing is protected and (b) reads every added edge. No recorded input declares weightJump, so these are where
  // those two paths are read. The audit with no plant must leave the call's bytes as they are; each plant — an edge
  // dropped from every list and set, every list of two or more reversed — must be found.
  unit('MQ150', () => {
    mcGuard('MQ150', () => {
      const probes: string[] = [];
      const jumpOf = (src: SourceMesh): number => {
        let most = 0;
        for (let t = 0; t < src.triangles.length; t += 3) {
          for (let k = 0; k < 3; k++) {
            const shares = new Map<string, number>();
            for (const x of src.weights![src.triangles[t + k]]) shares.set(x.bone, (shares.get(x.bone) ?? 0) + x.weight);
            for (const x of src.weights![src.triangles[t + ((k + 1) % 3)]]) shares.set(x.bone, (shares.get(x.bone) ?? 0) - x.weight);
            most = Math.max(most, [...shares.values()].reduce((sum, d) => sum + Math.abs(d), 0));
          }
        }
        return most;
      };
      const plates150 = join(dir, 'plates-mq150');
      mkdirSync(plates150, { recursive: true });
      const beanMask = mqMask(plates150, 'bean', AB_W, AB_H, (x, y) => (abInside(x + 0.5, y + 0.5) ? 1 : 0));
      const bean = abSource(beanMask).mesh;
      const trial = { boundaryRuns: { maxVertices: 8 }, removalOrder: 'deformation-load', retriangulate: 'delaunay' } as const;
      const beanJump = r6(jumpOf(bean) / 2);
      const rampJump = r6(jumpOf(mvSrc) * 1.5);
      const subjects: Array<{ label: string; input: MeshReductionInput; protects: boolean }> = [
        {
          label: `the bean at weightJump ${beanJump} (half its largest source edge jump)`,
          input: { ...mvReduceInput(bean, { ...trial, protect: { ...mvNoProtect, weightJump: beanJump } }), attachment: { skin: null, slot: 'bean', attachment: 'bean' }, art: { mask: beanMask, threshold: 1, frame: mqFrame(AB_W, AB_H) }, boneOrder: ['root', 'a', 'b', 'c'] },
          protects: true,
        },
        { label: `the ramp at weightJump ${rampJump} (1.5 times its largest source edge jump)`, input: mvReduceInput(mvSrc, { ...trial, protect: { ...mvNoProtect, weightJump: rampJump } }), protects: false },
      ];
      const fresh = (): EdgeSetAudit => ({ addedLists: 0, addedEdges: 0, orderedLists: 0, edgeSets: 0, edgeSetEdges: 0, differences: [] });
      const lines: string[] = [];
      const caught: string[] = [];
      for (const subject of subjects) {
        const rasters = artRastersOf(subject.input.art);
        const run = (audit: EdgeSetAudit | null, observe: AttemptObserver | null = null, over: Partial<MeshReductionInput> = {}): ReturnType<typeof reduceMeshWith> =>
          reduceMeshWith({ ...subject.input, ...over }, rasters, stepRastersOf(rasters), null, observe, null, audit);
        const plain = run(null);
        const audit = fresh();
        const refusedBy = new Map<string, number>();
        let runAttempts = 0;
        const audited = run(audit, (a) => {
          if (a.kind === 'boundary-run') runAttempts++;
          // A floor refusal's name is a full measurement; the structural names are what this control is about.
          if (a.refusedBy === null || a.decidedByFloor) return;
          const name = a.refusedBy().split(':')[0];
          refusedBy.set(name, (refusedBy.get(name) ?? 0) + 1);
        });
        if (reductionBytes(audited) !== reductionBytes(plain)) probes.push(`${subject.label}: the audited call wrote other bytes than the call without the audit`);
        for (const d of audit.differences.slice(0, 2)) probes.push(`${subject.label}: ${d}`);
        if (audit.differences.length > 2) probes.push(`${subject.label}: ${audit.differences.length - 2} difference(s) more`);
        if (audit.orderedLists === 0) probes.push(`${subject.label}: no added-edge list of two or more was compared, so no order was held`);
        if (subject.protects && audit.edgeSets === 0) probes.push(`${subject.label}: no triangulation edge set was compared — nothing was protected`);
        if (!subject.protects && audit.edgeSets !== 0) probes.push(`${subject.label}: ${audit.edgeSets} triangulation edge set(s) built with nothing protected — built where nothing reads it`);
        if ((refusedBy.get('weightJump (b)') ?? 0) === 0) probes.push(`${subject.label}: condition (b) refused no attempt, so the order it reads decided nothing here`);
        if (runAttempts === 0) probes.push(`${subject.label}: no boundary run was tried`);
        lines.push(
          `${subject.label}: ${mvCounts(plain.report.candidates[0])}, ${audit.addedLists} added-edge list(s) (${audit.addedEdges} edges, ${audit.orderedLists} of two or more) and ${audit.edgeSets} edge set(s) (${audit.edgeSetEdges} edges) equal to the string construction, ${runAttempts} boundary-run attempt(s), refusals ${[...refusedBy].map(([k, n]) => `${k} ${n}`).join(', ')}`,
        );
        // The plants: the first 200 candidates are enough for each to show, and the plain run's prefix is not compared.
        for (const plant of ['drop-one', 'reorder'] as const) {
          const planted: EdgeSetAudit = { ...fresh(), plant };
          run(planted, null, { budget: { maxCandidates: 200 } });
          const lists = planted.differences.filter((d) => d.includes('added edges')).length;
          const sets = planted.differences.filter((d) => d.includes('edge set')).length;
          const wanted = plant === 'reorder' ? lists > 0 : lists > 0 && (sets > 0 || !subject.protects);
          if (!wanted) probes.push(`${subject.label}: the plant ${plant} was not found (${lists} list and ${sets} set difference(s))`);
          caught.push(`${plant} on ${subject.label.split(' at ')[0]}: ${lists} list and ${sets} set difference(s)`);
        }
      }
      const held = probes.length === 0;
      say(
        'MQ150_THE_EDGE_SETS_KEYED_BY_NUMBER_AND_BUILT_ONLY_WHERE_READ_EQUAL_THE_STRING_KEYED_CONSTRUCTION_IN_MEMBERSHIP_AND_READ_ORDER',
        held,
        probeDetail(held, probes, `${lines.join('; ')}; the audited calls wrote the unaudited calls' bytes; plants: ${caught.join('; ')}`),
        'issue #1307: the edge sets on the removal and boundary-run paths changed representation for cost alone, so they are held to the construction they replaced on every attempt of two subjects that read them, and each way the new one could differ — an edge lost, the order (b) reads changed — has a plant here',
      );
    });
  });

  // --- MQ151 (#1309): the deviation floor read before the candidate's structure, held to the floor read after it ------
  // Since #1309 the floor is read off the current outline walk less the removed vertices, turned as `canonicalise` turns
  // it, before the removal, condition (b), the protected edges or the canonical candidate are built — so an attempt it
  // refuses costs its floor. `FloorAudit` runs the path before beside it on every attempt the floor is read on: every
  // structural check, then the floor off the canonical candidate, decided at FLOOR_MARGIN. Where the structure passes the
  // two floors are held equal bit for bit and their decisions equal; where the early floor refuses an attempt the
  // structure would have refused first, the name a reader is shown is held to the structure's and the observer's
  // decidedByFloor to false. Two subjects under the dependant's trial policy (boundary runs 8, the load order, the
  // post-pass): MQ85's traced bean and MQ79's ramp. The audited, observed call must write the plain call's bytes. The
  // plants: the floor read half a pixel short (MQ96's) must change bytes on a subject, and an early refusal named off
  // the floor — never reaching the structural check that would have refused first — must be found by the audit.
  unit('MQ151', () => {
    mcGuard('MQ151', () => {
      const probes: string[] = [];
      const plates151 = join(dir, 'plates-mq151');
      mkdirSync(plates151, { recursive: true });
      const beanMask = mqMask(plates151, 'bean', AB_W, AB_H, (x, y) => (abInside(x + 0.5, y + 0.5) ? 1 : 0));
      const bean = abSource(beanMask).mesh;
      const trial = { boundaryRuns: { maxVertices: 8 }, removalOrder: 'deformation-load', retriangulate: 'delaunay' } as const;
      const subjects: Array<{ label: string; input: MeshReductionInput }> = [
        { label: "MQ85's bean under T", input: { ...mvReduceInput(bean, trial), attachment: { skin: null, slot: 'bean', attachment: 'bean' }, art: { mask: beanMask, threshold: 1, frame: mqFrame(AB_W, AB_H) }, boneOrder: ['root', 'a', 'b', 'c'] } },
        { label: "MQ79's ramp under T", input: mvReduceInput(mvSrc, trial) },
      ];
      const fresh = (plant?: FloorAudit['plant']): FloorAudit => ({ ...(plant === undefined ? {} : { plant }), attempts: 0, compared: 0, turned: 0, refused: 0, refusedStructurally: 0, differences: [] });
      const lines: string[] = [];
      const caught: string[] = [];
      let shortChanged = 0;
      for (const subject of subjects) {
        const rasters = artRastersOf(subject.input.art);
        const run = (plant: ReductionPlant | null, observe: AttemptObserver | null, audit: FloorAudit | null): ReturnType<typeof reduceMeshWith> =>
          reduceMeshWith(subject.input, rasters, stepRastersOf(rasters), plant, observe, null, null, audit);
        const plain = reductionBytes(run(null, null, null));
        const audit = fresh();
        let floored = 0;
        const audited = reductionBytes(
          run(null, (a) => {
            if (a.decidedByFloor) floored++;
          }, audit),
        );
        if (audited !== plain) probes.push(`${subject.label}: the audited, observed call wrote other bytes than the plain call`);
        for (const d of audit.differences.slice(0, 2)) probes.push(`${subject.label}: ${d}`);
        if (audit.differences.length > 2) probes.push(`${subject.label}: ${audit.differences.length - 2} difference(s) more`);
        if (audit.compared === 0) probes.push(`${subject.label}: no attempt's structure passed, so no early floor was compared with the late one`);
        if (audit.refused - audit.refusedStructurally === 0) probes.push(`${subject.label}: the early floor refused no attempt whose structure passes, so no refusing decision was compared`);
        if (audit.refusedStructurally === 0) probes.push(`${subject.label}: the early floor refused no attempt the structure refuses first, so the name a reader is shown there was never held`);
        if (floored !== audit.refused - audit.refusedStructurally) probes.push(`${subject.label}: the observer read decidedByFloor on ${floored} attempt(s); the floor refused ${audit.refused - audit.refusedStructurally} whose structure passes`);
        lines.push(
          `${subject.label}: the floor read on ${audit.attempts} attempt(s), ${audit.compared} with a passing structure equal bit for bit to the floor off the canonical candidate (${audit.turned} walked the other way) and decided alike; ${audit.refused} refused early, ${audit.refusedStructurally} of them refused by the structure first and named by it, decidedByFloor on the other ${floored}`,
        );
        // Plant 1: the floor read half a pixel short of the bound (MQ96's) — it refuses steps the rows take, so it has to
        // move the bytes, or throw when such a refusal's name is read, on a subject.
        let short: string;
        try {
          short = reductionBytes(run('floor-half-a-pixel-short', null, null)) === plain ? 'the same bytes' : 'bytes differ';
        } catch (err) {
          short = `threw — ${(err as Error).message.slice(0, 80)}`;
        }
        if (short !== 'the same bytes') shortChanged++;
        caught.push(`half a pixel short on ${subject.label.split(' under ')[0]}: ${short}`);
        // Plant 2: the early refusal named off the floor, skipping the structural check that would have refused first.
        const named = fresh('refusal-named-by-the-floor');
        try {
          run(null, null, named);
        } catch {
          // A name read off the floor can make no step pass, so nothing here should throw; the count below is the reading.
        }
        if (named.differences.length === 0) probes.push(`${subject.label}: the plant — an early refusal named off the floor — was not found by the audit`);
        caught.push(`named off the floor on ${subject.label.split(' under ')[0]}: ${named.differences.length} difference(s)`);
      }
      if (shortChanged === 0) probes.push(`the plant — the floor half a pixel short of the bound — wrote the same bytes on every subject (${caught.filter((c) => c.startsWith('half')).join('; ')})`);
      const held = probes.length === 0;
      say(
        'MQ151_THE_DEVIATION_FLOOR_READ_BEFORE_THE_STRUCTURE_EQUALS_THE_FLOOR_READ_AFTER_IT_IN_VALUE_AND_DECISION_AND_A_REFUSAL_IT_MAKES_EARLY_NAMES_THE_STRUCTURE',
        held,
        probeDetail(held, probes, `${lines.join('; ')}; the audited, observed calls wrote the plain calls' bytes; plants: ${caught.join('; ')}`),
        'issue #1309: the floor is read before the structure is built, so an attempt it refuses costs its floor — held to the floor the path before read after every structural check, on every attempt of two subjects, and each way the early one could differ — a floor that refuses steps the rows take, a refusal named before the structure that would have refused first — has a plant here',
      );
    });
  });

  // --- MQ159–MQ161 (#1323): a sample within the slack of a shared edge, a sliver on one side ---------------------------
  // The public reproduction (demo/bottomwear at source spacing 12 and 18): a pixel centre on a 45° edge between
  // whole-pixel vertices, the UVs rounded to six places putting it 1.35e-10 uv to one side, a sliver on that side. The
  // containment slack, read per barycentric coordinate, admits the triangle it is outside of; the sliver, whose height
  // is small, reads its third corner's coordinate above CONTAINS, so the two per-coordinate supports differed and the
  // hit read as an overlap — no fold: every triangle wound one way, their areas summing to the outline's. Here the same
  // arrangement on the suite's strip: a column one pixel wide beside one 16.5 px wide, the shared edge on a
  // pixel-centre column, nudged in UV only by half the slack the wide triangle allows.
  unit('MQ159-MQ161', () => {
    const cols = [0, 16.5, 17.5, 32, 48, 64];
    const thin = mcBuild(dir, 'mq159-thin', { mesh: mcMesh({ columns: cols }), physics: true });
    const meshOf = (model: string): { uvs: number[]; triangles: number[] } => {
      const doc = JSON.parse(model) as { skins: Array<{ name: string; attachments: { strip: { strip: { uvs: number[]; triangles: number[] } } } }> };
      return doc.skins.find((k) => k.name === 'default')!.attachments.strip.strip;
    };
    // The wide triangle's corner across the shared edge lies cols[1] px from it: a nudge of half the slack it allows,
    // CONTAINS / 2 of its height, puts every column sample that far outside it and inside the sliver, whose corner
    // across the edge is cols[2] − cols[1] px away, at CONTAINS / 2 × cols[1] / (cols[2] − cols[1]) — above CONTAINS.
    const nudge = (CONTAINS / 2) * (cols[1] / MC_W);
    const edgeU = cols[1] / MC_W;
    const nudged = mcEdit(thin, (doc) => {
      const skin = (doc.skins as Array<Record<string, unknown>>).find((k) => k.name === 'default')!;
      const uvs = (skin.attachments as Record<string, Record<string, Record<string, unknown>>>).strip.strip.uvs as number[];
      for (let i = 0; i < uvs.length; i += 2) if (uvs[i] === edgeU) uvs[i] -= nudge;
    });
    const samples: Array<{ uv: [number, number] }> = [];
    for (let y = 0; y < MC_H; y++) samples.push({ uv: [edgeU, (y + 0.5) / MC_H] });
    // The test's own reading: every triangle whose barycentric coordinates are all at least −CONTAINS, with its smallest
    // and its largest coordinate on a corner other than the shared edge's.
    const reading = (m: { uvs: number[]; triangles: number[] }, p: [number, number]): Array<{ t: number; min: number; ids: number[]; l: number[] }> => {
      const out: Array<{ t: number; min: number; ids: number[]; l: number[] }> = [];
      for (let t = 0; t * 3 < m.triangles.length; t++) {
        const ids = [0, 1, 2].map((k) => m.triangles[t * 3 + k]);
        const [a, b, c] = ids.map((i) => [m.uvs[i * 2], m.uvs[i * 2 + 1]]);
        const det = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
        const l1 = ((p[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (p[1] - a[1])) / det;
        const l2 = ((b[0] - a[0]) * (p[1] - a[1]) - (p[0] - a[0]) * (b[1] - a[1])) / det;
        const l = [1 - l1 - l2, l1, l2];
        if (Math.min(...l) >= -CONTAINS) out.push({ t, min: Math.min(...l), ids, l });
      }
      return out;
    };
    const nm = meshOf(nudged);
    // A tie: two containing triangles, one only through the slack (a coordinate below 0), the other with a coordinate
    // above CONTAINS on the corner the first does not have — the two per-coordinate supports differ.
    const tieOf = (h: ReturnType<typeof reading>): boolean => {
      if (h.length !== 2) return false;
      const [p, q] = h;
      const supp = (x: (typeof h)[number]): string => x.ids.filter((_v, k) => x.l[k] > CONTAINS).sort((m1, m2) => m1 - m2).join(',');
      return (p.min < 0) !== (q.min < 0) && supp(p) !== supp(q);
    };
    const ties = samples.map((s) => reading(nm, s.uv)).filter(tieOf);
    const plantedRefusal = (input: MotionComparisonInput, plant: ComparePlant): { code: string; message: string } | null => {
      try {
        compareMeshesInMotionPlanted(input, plant);
        return null;
      } catch (err) {
        if (err instanceof MeshReductionError) return { code: err.code, message: err.message };
        throw err;
      }
    };
    const nudgedInput = (): MotionComparisonInput => mcInput(thin, [{ id: 'nudged', model: nudged }], { bounds: { maxLocalDeformation: 1e-6 } });

    // --- MQ159: the rule before #1323 refuses the tie as an overlap -----------------------------------------------------
    mcGuard('MQ159', () => {
      const probes: string[] = [];
      if (ties.length !== samples.length) probes.push(`${ties.length} of the ${samples.length} column samples are the tie by the test's own reading`);
      const r = plantedRefusal(nudgedInput(), 'slack-support-unread');
      const named = r === null ? [] : [...r.message.matchAll(/triangle (\d+) \(vertices/g)].map((x) => Number(x[1])).sort((a, b) => a - b);
      const expected = ties.length === 0 ? [] : ties[0].map((x) => x.t).sort((a, b) => a - b);
      if (r?.code !== 'COMPARE_UV_CARRIER_NOT_UNIQUE' || !r.message.includes('candidate "nudged"')) probes.push(`the rule before #1323: refusal ${r?.code ?? 'none'}: ${r?.message ?? ''}`);
      else if (!r.message.includes(`uv (${edgeU}, `) || named.join(',') !== expected.join(',')) probes.push(`the refusal names triangles ${named.join(', ')}, the test reads the tie at ${expected.join(', ')}: ${r.message}`);
      // A plant that changes nothing is no control: the same input, unplanted, must not be refused here.
      const clean = refusalOf(nudgedInput());
      if (clean !== null) probes.push(`unplanted, the same input is refused too: ${clean.message}`);
      const held = probes.length === 0;
      say(
        'MQ159_CONTROL_THE_RULE_BEFORE_1323_REFUSES_A_SAMPLE_WITHIN_THE_SLACK_OF_A_SHARED_EDGE_WITH_A_SLIVER_BESIDE_IT_AS_AN_OVERLAP',
        held,
        probeDetail(held, probes, `${ties.length} column samples, each outside one triangle within the slack and inside the sliver above CONTAINS on its far corner; the rule before #1323 refuses: ${r?.message.slice(0, 260)}…`),
        "issue #1323: the plant — the per-coordinate support alone reads a sample on a shared edge, a hair to a sliver's side, as an overlap, which is what refused the public reproduction",
      );
    });

    // --- MQ160: the support read to the slack's distance is the shared edge, and the comparison takes the input ---------
    mcGuard('MQ160', () => {
      const probes: string[] = [];
      const carriers = uvCarriersWith(nm.uvs, nm.triangles, samples, 'nudged', null);
      let carried = 0;
      samples.forEach((s, j) => {
        const c = carriers[j];
        const h = reading(nm, s.uv);
        if (c === null) probes.push(`sample ${j} has no carrier`);
        else if (!h.some((x) => x.t === c.triangle)) probes.push(`sample ${j} is carried by triangle ${c.triangle}, which does not contain it`);
        else carried++;
      });
      const r = refusalOf(nudgedInput());
      const run = r === null ? compareMeshesInMotion(nudgedInput()) : null;
      const ld = run === null ? null : (rowOf(run.candidates[0], 'MQ_LOCAL_DEFORMATION')?.value ?? null);
      if (r !== null) probes.push(`the comparison refused the nudged candidate: ${r.message}`);
      else if (ld === null || ld > 1e-6) probes.push(`the nudged candidate reads local deformation ${ld} against its own unnudged mesh`);
      // The mutant: the slack read as the narrowest triangle's — the sliver's — rather than the widest's.
      const p = plantedRefusal(nudgedInput(), 'narrowest-slack');
      if (p?.code !== 'COMPARE_UV_CARRIER_NOT_UNIQUE') probes.push(`under the plant narrowest-slack the nudged candidate is ${p === null ? 'taken' : `refused ${p.code}`}, so this control cannot tell the slack's width`);
      const held = probes.length === 0;
      say(
        'MQ160_A_SAMPLE_WITHIN_THE_SLACK_OF_A_SHARED_EDGE_IS_ONE_HIT_THOUGH_A_SLIVER_BESIDE_IT_READS_A_COORDINATE_ABOVE_CONTAINS',
        held,
        probeDetail(held, probes, `${carried} of ${samples.length} column samples carried, the comparison takes the nudged candidate (local deformation ${ld} against its own unnudged mesh); plant narrowest-slack: refused ${p?.code}`),
        "issue #1323: the slack is per coordinate, so in distance it is CONTAINS times a corner's height; read to the widest of those — the furthest outside a triangle the containment test admitted any hit — a sample a hair beside a shared edge is on it, whatever the sliver's height",
      );
    });

    // --- MQ161: two triangles that both hold a sample well inside are still refused -----------------------------------
    mcGuard('MQ161', () => {
      const probes: string[] = [];
      // MQ36's fold: vertex 1's UV slid past vertex 2's, positions untouched.
      const folded = mcEdit(reference, (doc) => {
        const skin = (doc.skins as Array<Record<string, unknown>>).find((k) => k.name === 'default')!;
        const uvs = (skin.attachments as Record<string, Record<string, Record<string, unknown>>>).strip.strip.uvs as number[];
        uvs[2] = 40 / MC_W;
      });
      const input = mcInput(reference, [{ id: 'folded', model: folded }]);
      const r = refusalOf(input);
      const m = r?.message.match(/sample at uv \(([^,]+), ([^)]+)\)/);
      const fm = meshOf(folded);
      // The test's own reading of the refused sample: each containing triangle's support at 1e-6 uv — the corners the
      // sample lies more than 1e-6 uv inside of, a thousand times the slack's distance on this strip — and how many
      // distinct supports there are. Two or more is an overlap no slack explains.
      const supports = new Set<string>();
      if (m !== null && m !== undefined) {
        for (const x of reading(fm, [Number(m[1]), Number(m[2])])) {
          const [a, b, c] = x.ids.map((i) => [fm.uvs[i * 2], fm.uvs[i * 2 + 1]]);
          const twice = Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]));
          const ps = [a, b, c];
          const deep = x.ids.filter((_v, k) => x.l[k] * (twice / Math.hypot(ps[(k + 2) % 3][0] - ps[(k + 1) % 3][0], ps[(k + 2) % 3][1] - ps[(k + 1) % 3][1])) > 1e-6);
          supports.add(deep.sort((p1, p2) => p1 - p2).join(','));
        }
      }
      const inside = supports.size;
      if (r?.code !== 'COMPARE_UV_CARRIER_NOT_UNIQUE') probes.push(`the fold is not refused: ${r?.code ?? 'none'} ${r?.message ?? ''}`);
      else if (inside < 2) probes.push(`the refused sample's containing triangles read ${inside} support(s) at 1e-6 uv by the test's own reading, so it is not the overlap this control is about`);
      // The mutant: any vertex the hits share excused, whatever the distance — the fold must then pass.
      const p = plantedRefusal(input, 'any-shared-vertex');
      if (p !== null && p.code === 'COMPARE_UV_CARRIER_NOT_UNIQUE') probes.push('under the plant any-shared-vertex the fold is still refused, so this control cannot tell the rule from the plant');
      const held = probes.length === 0;
      say(
        'MQ161_A_SAMPLE_TWO_TRIANGLES_BOTH_HOLD_WELL_INSIDE_IS_STILL_REFUSED_AS_AN_OVERLAP',
        held,
        probeDetail(held, probes, `the folded candidate's refused sample reads ${inside} distinct supports at 1e-6 uv across its containing triangles: ${r?.message.slice(0, 200)}…; under the plant any-shared-vertex it is ${p === null ? 'taken' : `refused ${p.code}`}`),
        "issue #1323: the support is read to the slack's distance and no further, so an overlap or a fold — two triangles holding the sample well inside — is still correction 4's refusal",
      );
    });
  });
}
