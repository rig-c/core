import { Skeleton, Physics } from '@esotericsoftware/spine-core';
import { segmentsFixture, SEGMENTS_PLATE } from '../../fixtures/public.ts';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Options } from '../support/legacy-fixtures.ts';
import { weightRuns, worldVertex } from '../support/mesh-geometry-probes.ts';
import { gateTextsOf } from '../support/model-probes.ts';
import { reportCase } from '../support/report.ts';
import { runCli } from '../support/run-cli.ts';
import { validate } from '../support/supplier-journal.ts';
import { compile } from '../../src/compile.ts';
import { traceOutline, type EntrySegment, influenceShares, segmentShares, segmentDistance } from '../../src/mesh.ts';
import { modelDocument } from '../../src/model.ts';
import { posableFromText } from '../../src/render.ts';
import type { SpineSkeletonJson } from '../../src/types.ts';
import type { ValidateProfile } from '../../src/validate.ts';
import { runSkirtInfluenceCases } from './segments-mesh/skirt-influence.ts';
import { checkRefusals, type SegmentsRigSpec } from './segments-mesh/refusals.ts';

function runSegmentsMeshSuite(): number {
  let bad = 0;
  console.log('\n── segments meshes: a lattice over the part\'s alpha, weighted by distance to named bones (self-contained) ──');
  const say = (name: string, ok: boolean, detail: string, why: string): void => {
    bad += reportCase(name, ok, detail, why);
  };
  const probe = segmentsFixture();
  const optsOf = (rigPath: string, outName: string): Options => ({
    rigPath,
    motionPath: probe.motionPath,
    outDir: join(probe.dir, outName),
    imagesDir: probe.imagesDir,
  });
  const base = JSON.parse(readFileSync(probe.rigPath, 'utf8')) as SegmentsRigSpec;
  const generator = base.skins.default.cloth.cloth.generator;
  const falloff = generator.falloff as Record<string, number>;
  const opts = optsOf(probe.rigPath, 'spine');
  const first = compile(opts);
  const second = compile({ ...opts, outDir: join(probe.dir, 'spine_again') });
  const gateUnder = (profile: ValidateProfile): ReturnType<typeof validate> =>
    validate({
      skeletonText: first.skeletonText,
      atlasText: first.atlasText,
      atlasDir: opts.outDir,
      declaredDurations: first.declaredDurations,
      rig: first.rig,
      profile,
      modelText: modelDocument(first.model, first.skeletonText, first.atlasText),
      reEmit: gateTextsOf(second),
    });
  const plain = gateUnder('spine');
  const policy = gateUnder('rig-play');
  const mesh = first.meshes.find((m) => m.slot === 'cloth');
  const a21 = policy.skipped.find((sk) => sk.assertion === 'A21_MESH_RIM_PINNED');
  const green = plain.failures.length === 0 && policy.failures.length === 0;
  say(
    'SG00_CONTROL_A_TWO_ISLAND_SEGMENTS_MESH_COMPILES_AND_GATES_GREEN_UNDER_BOTH_PROFILES',
    green &&
      mesh?.kind === 'segments' &&
      plain.passed.includes('A20_MESH_WEIGHTS_COHERENT') &&
      policy.passed.includes('A20_MESH_WEIGHTS_COHERENT') &&
      a21 !== undefined &&
      a21.reason.includes('"segments" lattice') &&
      !policy.passed.includes('A21_MESH_RIM_PINNED'),
    green
      ? `slot "cloth" is a ${mesh?.kind} of ${mesh?.vertices} vertices / ${mesh?.triangles} triangles; A20 passed under ` +
          `both profiles, and A21 SKIPPED under rig-play with "${a21?.reason ?? 'NO SKIP'}"`
      : `[${[...plain.failures, ...policy.failures].map((f) => `${f.assertion}: ${f.detail}`).join('; ')}]`,
    'every control below reads this build; and A21 must SKIP rather than pass, because a segments mesh makes no claim about a pinned rim for it to have checked',
  );
  if (!green || mesh === undefined || mesh.influence === undefined) {
    console.log('  SKIP  SG_EVERY_CONTROL_BELOW_SG00  (the segments probe did not gate green, so there is no artifact to read)');
    return bad;
  }

  // The weights, off the artifact.
  const skeleton = JSON.parse(first.skeletonText) as SpineSkeletonJson;
  const boneNames = skeleton.bones.map((b) => b.name);
  const emitted = (skeleton.skins.find((sk) => sk.name === 'default')?.attachments?.cloth?.cloth ?? {}) as {
    uvs?: number[];
    vertices?: number[];
    hull?: number;
    triangles?: number[];
  };
  const runs = weightRuns(emitted.vertices ?? []);
  const named = new Set<string>((generator.bones as string[][]).flat());
  let worstSum = 0;
  let over = 0;
  let under = 0;
  let foreign = 0;
  const strongest: string[] = [];
  for (const at of runs) {
    const n = emitted.vertices![at];
    let sum = 0;
    let best = -1;
    let bestBone = '';
    if (n > falloff.maxBones) over++;
    for (let k = 0; k < n; k++) {
      const bone = boneNames[emitted.vertices![at + 1 + k * 4]];
      const weight = emitted.vertices![at + 4 + k * 4];
      sum += weight;
      // float32 on the file's side of the comparison: a kept share is at least minWeight before it is written
      if (weight < falloff.minWeight - 1e-6) under++;
      if (!named.has(bone)) foreign++;
      if (weight > best) {
        best = weight;
        bestBone = bone;
      }
    }
    worstSum = Math.max(worstSum, Math.abs(sum - 1));
    strongest.push(bestBone);
  }
  say(
    'SG01_EVERY_VERTEX_CLOSES_AT_ONE_WITHIN_MAXBONES_ON_NAMED_BONES_ONLY',
    runs.length === mesh.vertices && worstSum < 1e-6 && over === 0 && under === 0 && foreign === 0,
    `${runs.length} vertex run(s) read off the emitted skeleton: worst |sum - 1| ${worstSum.toExponential(2)}, ` +
      `${over} over the spec's maxBones ${falloff.maxBones}, ${under} binding(s) under its minWeight ${falloff.minWeight}, ` +
      `${foreign} binding(s) on a bone "bones" does not name`,
    'the three things the falloff promises and A20 checks only the first of: A20 knows nothing about maxBones or minWeight, and a bone outside the named set is a weight the author did not decide',
  );

  // Where the vertices land, through spine-core at the setup pose.
  const posable = posableFromText(first.skeletonText, first.atlasText, opts.outDir);
  const posed = new Skeleton(posable.data);
  posed.setupPose();
  posed.updateWorldTransform(Physics.none);
  const slotBone = posed.findBone('body')!;
  const { width: pw, height: ph } = SEGMENTS_PLATE;
  let worstPlace = 0;
  for (let v = 0; v < mesh.vertices; v++) {
    const [wx, wy] = worldVertex(posed, 'cloth', v);
    const px = (emitted.uvs![v * 2] ?? NaN) * pw;
    const py = (emitted.uvs![v * 2 + 1] ?? NaN) * ph;
    worstPlace = Math.max(worstPlace, Math.hypot(wx - (slotBone.appliedPose.worldX + px - pw / 2), wy - (slotBone.appliedPose.worldY + ph / 2 - py)));
  }
  const outline = traceOutline(mesh.vertices, emitted.triangles ?? []);
  const inf = mesh.influence;
  say(
    'SG02_TWO_ISLANDS_JOIN_INTO_ONE_OUTLINE_AND_THE_POSED_MESH_SITS_ON_ITS_ART',
    inf.islands === 2 &&
      inf.keptCells > inf.artCells &&
      outline.hull === emitted.hull &&
      mesh.coverage === 1 &&
      worstPlace < 1e-3,
    `${inf.islands} island(s) of art cells, ${inf.keptCells - inf.artCells} cell(s) added by the join; the triangles' ` +
      `own outline is ${outline.hull} vertices and the file declares hull ${emitted.hull}; coverage ` +
      `${((mesh.coverage ?? 0) * 100).toFixed(2)}%; posed at setup through spine-core, the worst vertex sits ` +
      `${worstPlace.toExponential(2)} from its uv's place on the plate centred on the slot bone`,
    'a two-island layer is the case the "outline is not one closed loop" refusal would otherwise fire on, and a weighted mesh whose bind coordinates were computed in the wrong frame loads and gates green while drawing somewhere else',
  );

  // The weights follow the chains: each island's vertices are owned by its own chain.
  const [left, right] = SEGMENTS_PLATE.islands;
  let wrongSide = 0;
  let onIsland = 0;
  for (let v = 0; v < mesh.vertices; v++) {
    const px = (emitted.uvs![v * 2] ?? NaN) * pw;
    const side = px <= left[1] ? 'left_' : px >= right[0] ? 'right_' : null;
    if (side === null) continue;
    onIsland++;
    if (!strongest[v].startsWith(side)) wrongSide++;
  }
  say(
    'SG03_EACH_ISLAND_IS_OWNED_BY_THE_CHAIN_IT_HANGS_UNDER',
    onIsland > 0 && wrongSide === 0 && inf.bound.length === named.size,
    `${onIsland} vertices over an island, ${wrongSide} whose strongest bone is the OTHER chain's; ` +
      `${inf.bound.length} of the ${named.size} named bones bound by some vertex`,
    'weights by distance have to be weights by THIS distance: a port that measured to the wrong end of a segment, or from the wrong origin, still closes at one and still gates green',
  );

  say(
    'SG04_TWO_INDEPENDENT_COMPILES_ARE_BYTE_IDENTICAL',
    first.skeletonText === second.skeletonText && first.atlasText === second.atlasText && plain.passed.includes('A18_DETERMINISTIC_EMIT'),
    `skeleton ${first.skeletonText === second.skeletonText ? 'identical' : 'DIFFERS'}, atlas ` +
      `${first.atlasText === second.atlasText ? 'identical' : 'DIFFERS'}, and A18 ` +
      `${plain.passed.includes('A18_DETERMINISTIC_EMIT') ? 'passed on the pair' : 'did NOT pass'}`,
    'the island join and the boundary walk both iterate collections, and an order nobody made explicit is how a second compile differs',
  );

  // `explain` prints the influence figures where the mesh is.
  const explained = runCli([
    'explain', '--rig', probe.rigPath, '--motion', probe.motionPath, '--images', probe.imagesDir, '--out', join(probe.dir, 'explained'),
  ]);
  const influenceLine =
    `influence  max ${inf.maxBones} bone(s) per vertex, mean ${inf.meanBones.toFixed(2)}, ` +
    `${inf.singleBone} of ${mesh.vertices} vertices`;
  const latticeLine = `lattice    cell ${inf.cell}px, ${inf.cols}x${inf.rows} cells, ${inf.artCells} with art, ${inf.keptCells} kept`;
  say(
    'SG05_EXPLAIN_PRINTS_THE_INFLUENCE_AND_LATTICE_LINES_UNDER_THE_MESH',
    explained.status === 0 && explained.stdout.includes(influenceLine) && explained.stdout.includes(latticeLine) && explained.stdout.includes('island(s) joined'),
    explained.status === 0
      ? `explain prints "${influenceLine}" and "${latticeLine}"${explained.stdout.includes('island(s) joined') ? ' with the join' : ' WITHOUT the join'}`
      : `explain exited ${explained.status}: ${explained.stderr.trim().split('\n').slice(-1)[0]}`,
    'the weights are the output and nobody can see a per-vertex number; the three figures that say whether the falloff did what was meant have to be where the mesh is',
  );

  checkRefusals(say, probe, optsOf);

  // An absent `influence` leaves every vertex on the `falloff` model (issue #1415): the probe's weights, read
  // off the artifact, are `segmentShares` over the segments spine-core poses at setup — and `influenceShares`
  // over the same segments, the plant, is told apart from them.
  const probePosedSegments: EntrySegment[] = [];
  const probeBones = (generator.bones as string[][]).flat();
  (generator.bones as string[][]).forEach((chain, entry) =>
    chain.forEach((name, k) => {
      const pose = posed.findBone(name)!.appliedPose;
      const next = k + 1 < chain.length ? posed.findBone(chain[k + 1])!.appliedPose : null;
      const length = posed.findBone(name)!.data.length;
      probePosedSegments.push({
        bone: probeBones.indexOf(name),
        entry,
        a: [pose.worldX, pose.worldY],
        b: next ? [next.worldX, next.worldY] : [pose.worldX + pose.a * length, pose.worldY + pose.c * length],
      });
    }),
  );
  const probeFalloff = { power: 2, radius: falloff.radius, maxBones: falloff.maxBones, minWeight: falloff.minWeight };
  const sharesOff = (v: number, planted: boolean): Map<string, number> => {
    const at = worldVertex(posed, 'cloth', v);
    const got = planted
      ? influenceShares(at, probePosedSegments, { radius: 40, across: true, max: falloff.maxBones, shape: 'smooth' })
      : segmentShares(at, probePosedSegments, probeFalloff);
    return new Map('weights' in got ? got.weights.map((w) => [probeBones[w.control ?? 0], w.weight] as const) : []);
  };
  let firstDeparture = '';
  const departures = (planted: boolean): number => {
    let off = 0;
    runs.forEach((at, v) => {
      const want = sharesOff(v, planted);
      const n = emitted.vertices![at];
      let differs = n !== want.size;
      const got: string[] = [];
      // A bone the recomputation swapped for another at the same distance is the float32 setup pose breaking an
      // exact tie the compiler's doubles kept (equal pulls keep the first-named bone): the same share on a twin.
      const reachOf = (bone: string): number =>
        Math.min(...probePosedSegments.filter((sg) => probeBones[sg.bone] === bone).map((sg) => segmentDistance(worldVertex(posed, 'cloth', v), sg.a, sg.b)));
      const twins = [...want.keys()].filter((b) => ![...Array(n).keys()].some((k) => boneNames[emitted.vertices![at + 1 + k * 4]] === b));
      for (let k = 0; k < n; k++) {
        const bone = boneNames[emitted.vertices![at + 1 + k * 4]];
        const weight = emitted.vertices![at + 4 + k * 4];
        const twin = twins.find((b) => Math.abs(reachOf(b) - reachOf(bone)) < 1e-3 && Math.abs((want.get(b) ?? NaN) - weight) <= 2e-6);
        const w = want.get(bone) ?? (twin === undefined ? undefined : want.get(twin));
        got.push(`${bone} ${weight}`);
        if (w === undefined || Math.abs(w - weight) > 2e-6) differs = true;
      }
      if (differs) off++;
      if (differs && !planted && firstDeparture === '') {
        firstDeparture = `; vertex ${v} emits [${got.join(', ')}] and the recomputation says [${[...want].map(([b, w]) => `${b} ${w}`).join(', ')}]`;
      }
    });
    return off;
  };
  const keptOff = departures(false);
  const plantedOff = departures(true);
  say(
    'SG07_WITHOUT_AN_INFLUENCE_BLOCK_EVERY_VERTEX_KEEPS_THE_FALLOFF_WEIGHTS',
    keptOff === 0 && plantedOff > 0,
    `${keptOff} of ${runs.length} emitted vertices depart from segmentShares over the setup pose's segments ` +
      `(2e-6, the grid and float32); the plant — the same vertices through influenceShares — departs on ${plantedOff}` +
      firstDeparture,
    'the new block is a second weighting beside the first, and an absent one must leave the first exactly where it was: a vertex quietly moved onto the influence model would close at one and gate green',
  );

  runSkirtInfluenceCases(say);
  return bad;
}

export { runSegmentsMeshSuite };
