import { Skeleton, Physics } from '@esotericsoftware/spine-core';
import { segmentsFixture, SEGMENTS_PLATE, skirtFixture, SKIRT_INFLUENCE, SKIRT_PLATE } from '../../fixtures/public.ts';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Options } from '../support/legacy-fixtures.ts';
import { weightRuns, worldVertex } from '../support/mesh-geometry-probes.ts';
import { gateTextsOf } from '../support/model-probes.ts';
import { reportCase } from '../support/report.ts';
import { runCli } from '../support/run-cli.ts';
import { validate } from '../support/supplier-journal.ts';
import { compile, CompileError } from '../../src/compile.ts';
import {
  traceOutline,
  type EntrySegment,
  influenceShares,
  segmentShares,
  segmentDistance,
  type SegmentsInfluence,
  type InfluencePlant,
} from '../../src/mesh.ts';
import { modelDocument } from '../../src/model.ts';
import { posableFromText } from '../../src/render.ts';
import type { SpineSkeletonJson, CompileResult } from '../../src/types.ts';
import type { ValidateProfile } from '../../src/validate.ts';
import { Plate } from '../../tools/plate.ts';

/** The segments probe's rig spec, parsed, for the cases that edit it. */
type SegmentsRigSpec = {
  bones: Array<Record<string, unknown>>;
  skins: { default: { cloth: { cloth: Record<string, unknown> & { generator: Record<string, unknown> } } } };
};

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

  // Every refusal, by name.
  const blank = new Plate(SEGMENTS_PLATE.width, SEGMENTS_PLATE.height);
  blank.maskAlpha(() => 0);
  blank.writePng(join(probe.imagesDir, 'blank.png'));
  let attempt = 0;
  const refusal = (edit: (rig: SegmentsRigSpec) => void): string | null => {
    const rig = JSON.parse(readFileSync(probe.rigPath, 'utf8')) as SegmentsRigSpec;
    edit(rig);
    const rigPath = join(probe.dir, `refusal_${attempt}.rig.json`);
    writeFileSync(rigPath, `${JSON.stringify(rig, null, 2)}\n`);
    try {
      compile(optsOf(rigPath, `refusal_${attempt++}`));
      return null;
    } catch (err) {
      return err instanceof CompileError ? err.message : `NOT a CompileError: ${(err as Error).message}`;
    }
  };
  const gen = (rig: SegmentsRigSpec): Record<string, unknown> => rig.skins.default.cloth.cloth.generator;
  const fall = (rig: SegmentsRigSpec): Record<string, unknown> => gen(rig).falloff as Record<string, unknown>;
  const refusals: Array<[string, string | null, string]> = [
    ['a bone the rig does not declare', refusal((r) => (gen(r).bones = [['left_0', 'nobody']])), 'names mesh bone "nobody", which is not in the rig\'s bone list'],
    ['no bones at all', refusal((r) => (gen(r).bones = [])), 'names no bones'],
    ['a part whose alpha keeps no cell', refusal((r) => (r.skins.default.cloth.cloth.image = 'blank.png')), 'keeps no cell'],
    ['minWeight at 1', refusal((r) => (fall(r).minWeight = 1)), '"falloff.minWeight" is 1'],
    ['maxBones under 1', refusal((r) => (fall(r).maxBones = 0)), '"falloff.maxBones" is 0'],
    [
      'a vertex whose every share falls under minWeight',
      refusal((r) => {
        fall(r).radius = 100000;
        fall(r).maxBones = 4;
        fall(r).minWeight = 0.3;
      }),
      'keeps no bone',
    ],
    ['a lone bone with no length', refusal((r) => (gen(r).bones = ['body'])), 'which has no "length"'],
    ['a chain whose last link has no length', refusal((r) => (gen(r).bones = [['left_0']])), 'is the last link of its chain'],
    ['a chain whose next link is not under it', refusal((r) => (gen(r).bones = [['right_0', 'left_1']])), '"left_1" is not under "right_0"'],
    [
      'a chain link that shares its next link\'s origin',
      refusal((r) => {
        r.bones.push({ name: 'left_pin', parent: 'left_0', x: 0, y: 0, length: 4 });
        gen(r).bones = [['left_0', 'left_pin']];
      }),
      'share their setup origin',
    ],
    ['an empty chain', refusal((r) => (gen(r).bones = [[]])), 'is an empty chain'],
    ['a stated span with a malformed end', refusal((r) => (gen(r).bones = [{ bone: 'body', from: [0], to: [1, 2] }])), 'both ends are [x, y]'],
    ['an entry that is none of the three forms', refusal((r) => (gen(r).bones = [5])), 'an entry is a bone name'],
    ['no falloff block', refusal((r) => delete gen(r).falloff), 'states no "falloff" block'],
    ['a radius of 0', refusal((r) => (fall(r).radius = 0)), '"falloff.radius" is 0'],
    ['a power of 0', refusal((r) => (fall(r).power = 0)), '"falloff.power" is 0'],
    ['a malformed anchor', refusal((r) => (gen(r).anchor = [1])), '"anchor" is [1]'],
    ['a cell of 0', refusal((r) => (gen(r).cell = 0)), '"cell" is 0'],
    ['no image', refusal((r) => delete r.skins.default.cloth.cloth.image), 'needs an "image"'],
    ['a misspelt falloff key', refusal((r) => (fall(r).maxbones = 3)), '"maxbones"'],
  ];
  const missed = refusals.filter(([, got, want]) => got === null || !got.includes(want));
  say(
    'SG06_EVERY_WAY_TO_ASK_FOR_A_SEGMENTS_MESH_THAT_CANNOT_EXIST_IS_REFUSED_BY_NAME',
    missed.length === 0,
    missed.length === 0
      ? refusals.map(([label]) => label).join('; ')
      : missed.map(([label, got, want]) => `${label}: expected "${want}", got ${got === null ? 'a clean compile' : got}`).join(' | '),
    'the one the brief left open is the sixth: a vertex every share of which the falloff dropped is refused rather than handed the largest, because a bone the falloff did not keep is a weight nobody decided',
  );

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

/** The skirt probe's rig spec, parsed, for the cases that edit it. */
type SkirtRigSpec = {
  bones: Array<Record<string, unknown>>;
  skins: { default: { skirt: { skirt: Record<string, unknown> & { generator: Record<string, unknown> } } } };
};

/** One vertex's bindings by bone name, and where it sits at the setup pose. */
interface NamedVertex {
  at: [number, number];
  bindings: Array<{ bone: string; weight: number }>;
}

/** What the influence promises, counted over a set of vertices — every figure 0 on a kept build. */
interface InfluenceFaults {
  /** Vertices binding more bones than `max`. */
  overCap: number;
  /** The worst `|sum - 1|` of a vertex's weights. */
  worstSum: number;
  /** Bindings on a link whose segment is `radius` or farther from the vertex (1e-3 of slack for float32 binds). */
  outOfReach: number;
  /** The farthest binding found, in world units — a reading, so a cap that is never tested says so. */
  farthest: number;
  /** Vertices binding links of more than one chain. */
  multiChain: number;
  /** Vertices whose bones are not listed in the order `bones` names them. */
  outOfOrder: number;
  /** Vertices binding exactly `max` bones — the cap engaged. */
  atCap: number;
}

/**
 * The skirt's controls (issue #1415): a wide `influence` builds and gates green,
 * and each of its four promises — the cap, the sum, the reach, one chain under
 * `across: false` — is read off the artifact against the setup pose spine-core
 * poses, and then shown to go red on weights a plant broke exactly that step of.
 */
function runSkirtInfluenceCases(say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  const probe = skirtFixture();
  const base = JSON.parse(readFileSync(probe.rigPath, 'utf8')) as SkirtRigSpec;
  const chains = base.skins.default.skirt.skirt.generator.bones as string[][];
  const flat = chains.flat();
  const chainOf = new Map(chains.flatMap((chain, c) => chain.map((name) => [name, c] as const)));
  let variant = 0;
  const build = (influence: Record<string, unknown>): { built: CompileResult; opts: Options; gate: (p: ValidateProfile) => ReturnType<typeof validate> } => {
    const rig = structuredClone(base);
    rig.skins.default.skirt.skirt.generator.influence = influence;
    const rigPath = join(probe.dir, `variant_${variant}.rig.json`);
    writeFileSync(rigPath, `${JSON.stringify(rig, null, 2)}\n`);
    const opts: Options = { rigPath, motionPath: probe.motionPath, outDir: join(probe.dir, `variant_${variant++}`), imagesDir: probe.imagesDir };
    const built = compile(opts);
    const again = compile({ ...opts, outDir: `${opts.outDir}_again` });
    const gate = (profile: ValidateProfile): ReturnType<typeof validate> =>
      validate({
        skeletonText: built.skeletonText,
        atlasText: built.atlasText,
        atlasDir: opts.outDir,
        declaredDurations: built.declaredDurations,
        rig: built.rig,
        profile,
        modelText: modelDocument(built.model, built.skeletonText, built.atlasText),
        reEmit: gateTextsOf(again),
      });
    return { built, opts, gate };
  };
  const wide = build({ ...SKIRT_INFLUENCE });
  const narrow = build({ ...SKIRT_INFLUENCE, max: 2 });
  const own = build({ ...SKIRT_INFLUENCE, across: false });
  const verdicts = [wide, narrow, own].map((b) => ({ plain: b.gate('spine'), policy: b.gate('rig-play') }));
  const red = verdicts.flatMap((v) => [...v.plain.failures, ...v.policy.failures]);
  const allPassed = (code: string): boolean => verdicts.every((v) => v.plain.passed.includes(code) && v.policy.passed.includes(code));
  const wideMesh = wide.built.meshes.find((m) => m.slot === 'skirt');
  say(
    'SG08_CONTROL_A_SKIRT_UNDER_AN_INFLUENCE_BLOCK_GATES_GREEN_AT_MAX_6_MAX_2_AND_ON_ITS_OWN_CHAIN',
    red.length === 0 &&
      allPassed('A20_MESH_WEIGHTS_COHERENT') &&
      allPassed('A52_WEIGHTED_VERTICES_SHARE_ONE_BONE_ORDER') &&
      allPassed('A18_DETERMINISTIC_EMIT') &&
      wideMesh?.influence?.reach !== undefined,
    red.length === 0
      ? `three builds of the ${SKIRT_PLATE.chains}x${SKIRT_PLATE.links}-link skirt (${wideMesh?.vertices} vertices / ${wideMesh?.triangles} triangles); ` +
          `A20, A52 and A18 passed on each under both profiles; at max ${SKIRT_INFLUENCE.max} ${wideMesh?.influence?.reach?.capped} vertices ` +
          `had more links in reach than the cap (widest ${wideMesh?.influence?.reach?.widest})`
      : `[${red.map((f) => `${f.assertion}: ${f.detail}`).join('; ')}]`,
    'every control below reads these builds; A52 is the rule a many-bone weighting is likeliest to break, so it is named rather than assumed',
  );
  if (red.length > 0) {
    console.log('  SKIP  SG_EVERY_SKIRT_CONTROL_BELOW_SG08  (the skirt did not gate green, so there is no artifact to read)');
    return;
  }

  // The artifact's vertices, and the setup pose's links, through spine-core.
  const readBuild = (b: { built: CompileResult; opts: Options }): { vertices: NamedVertex[]; segments: EntrySegment[] } => {
    const skeleton = JSON.parse(b.built.skeletonText) as SpineSkeletonJson;
    const names = skeleton.bones.map((bone) => bone.name);
    const emitted = (skeleton.skins.find((sk) => sk.name === 'default')?.attachments?.skirt?.skirt ?? {}) as { vertices?: number[] };
    const posable = posableFromText(b.built.skeletonText, b.built.atlasText, b.opts.outDir);
    const posed = new Skeleton(posable.data);
    posed.setupPose();
    posed.updateWorldTransform(Physics.none);
    const vertices = weightRuns(emitted.vertices ?? []).map((at, v) => {
      const n = emitted.vertices![at];
      const bindings: NamedVertex['bindings'] = [];
      for (let k = 0; k < n; k++) bindings.push({ bone: names[emitted.vertices![at + 1 + k * 4]], weight: emitted.vertices![at + 4 + k * 4] });
      return { at: worldVertex(posed, 'skirt', v), bindings };
    });
    const segments: EntrySegment[] = [];
    chains.forEach((chain, entry) =>
      chain.forEach((name, k) => {
        const bone = posed.findBone(name)!;
        const pose = bone.appliedPose;
        const next = k + 1 < chain.length ? posed.findBone(chain[k + 1])!.appliedPose : null;
        segments.push({
          bone: flat.indexOf(name),
          entry,
          a: [pose.worldX, pose.worldY],
          b: next ? [next.worldX, next.worldY] : [pose.worldX + pose.a * bone.data.length, pose.worldY + pose.c * bone.data.length],
        });
      }),
    );
    return { vertices, segments };
  };
  const faultsOf = (vertices: readonly NamedVertex[], segments: readonly EntrySegment[], max: number, radius: number): InfluenceFaults => {
    const segOf = new Map<string, EntrySegment[]>();
    for (const s of segments) segOf.set(flat[s.bone], [...(segOf.get(flat[s.bone]) ?? []), s]);
    const faults: InfluenceFaults = { overCap: 0, worstSum: 0, outOfReach: 0, farthest: 0, multiChain: 0, outOfOrder: 0, atCap: 0 };
    for (const { at, bindings } of vertices) {
      if (bindings.length > max) faults.overCap++;
      if (bindings.length === max) faults.atCap++;
      let sum = 0;
      for (const { bone, weight } of bindings) {
        sum += weight;
        const d = Math.min(...(segOf.get(bone) ?? []).map((s) => segmentDistance(at, s.a, s.b)));
        faults.farthest = Math.max(faults.farthest, d);
        if (!(d < radius + 1e-3)) faults.outOfReach++;
      }
      faults.worstSum = Math.max(faults.worstSum, Math.abs(sum - 1));
      if (new Set(bindings.map((b) => chainOf.get(b.bone))).size > 1) faults.multiChain++;
      const order = bindings.map((b) => flat.indexOf(b.bone));
      if (order.some((o, k) => k > 0 && o <= order[k - 1])) faults.outOfOrder++;
    }
    return faults;
  };
  const planted = (vertices: readonly NamedVertex[], segments: readonly EntrySegment[], influence: SegmentsInfluence, plant: InfluencePlant): NamedVertex[] =>
    vertices.map(({ at }) => {
      const got = influenceShares(at, segments, influence, plant);
      return { at, bindings: 'weights' in got ? got.weights.map((w) => ({ bone: flat[w.control ?? 0], weight: w.weight })) : [] };
    });

  const wideRead = readBuild(wide);
  const narrowRead = readBuild(narrow);
  const ownRead = readBuild(own);
  const spec = { ...SKIRT_INFLUENCE } as SegmentsInfluence;
  const wideFaults = faultsOf(wideRead.vertices, wideRead.segments, spec.max, spec.radius);
  const narrowFaults = faultsOf(narrowRead.vertices, narrowRead.segments, 2, spec.radius);
  const ownFaults = faultsOf(ownRead.vertices, ownRead.segments, spec.max, spec.radius);
  const narrowSpec = { ...spec, max: 2 };
  const capPlant = faultsOf(planted(narrowRead.vertices, narrowRead.segments, narrowSpec, { ignoreCap: true }), narrowRead.segments, 2, spec.radius);
  say(
    'SG09_NO_VERTEX_BINDS_MORE_LINKS_THAN_MAX_AND_THE_CAP_IS_REACHED',
    wideFaults.overCap === 0 && narrowFaults.overCap === 0 && wideFaults.atCap > 0 && narrowFaults.atCap > 0 && capPlant.overCap > 0,
    `max ${spec.max}: ${wideFaults.overCap} over, ${wideFaults.atCap} at the cap; max 2: ${narrowFaults.overCap} over, ` +
      `${narrowFaults.atCap} at the cap; planted (the cap ignored, max 2): ${capPlant.overCap} vertices over — the check goes red`,
    'A20 knows nothing of the cap, and a cap never reached is a cap never tested: both builds have vertices with more links in reach than they keep',
  );
  const sumPlant = faultsOf(planted(wideRead.vertices, wideRead.segments, spec, { skipNormalise: true }), wideRead.segments, spec.max, spec.radius);
  say(
    'SG10_EVERY_VERTEX_CLOSES_AT_ONE',
    Math.max(wideFaults.worstSum, narrowFaults.worstSum, ownFaults.worstSum) < 1e-6 && sumPlant.worstSum > 1e-3,
    `worst |sum - 1| ${wideFaults.worstSum.toExponential(2)} (max ${spec.max}), ${narrowFaults.worstSum.toExponential(2)} (max 2), ` +
      `${ownFaults.worstSum.toExponential(2)} (own chain); planted (the pulls unnormalised): ${sumPlant.worstSum.toFixed(4)}, past A20's 1e-3`,
    'the strongest link closes each vertex on the 6-decimal grid, so the file holds 1 to float32, a thousand times inside the tolerance A20 allows',
  );
  const reachPlant = faultsOf(planted(wideRead.vertices, wideRead.segments, spec, { ignoreReach: true }), wideRead.segments, spec.max, spec.radius);
  say(
    'SG11_NO_LINK_AT_OR_PAST_THE_RADIUS_EVER_BINDS',
    wideFaults.outOfReach === 0 && narrowFaults.outOfReach === 0 && ownFaults.outOfReach === 0 && wideFaults.farthest > spec.radius / 2 && reachPlant.outOfReach > 0,
    `${wideFaults.outOfReach + narrowFaults.outOfReach + ownFaults.outOfReach} binding(s) at or past radius ${spec.radius} over the three builds; ` +
      `the farthest kept binding is ${wideFaults.farthest.toFixed(3)} from its vertex; planted (the reach ignored): ${reachPlant.outOfReach} binding(s) past it`,
    'the reach is the one promise a falloff without compact support cannot make, and the distance here is spine-core\'s setup pose, not the compiler\'s',
  );
  const acrossPlant = faultsOf(planted(ownRead.vertices, ownRead.segments, { ...spec, across: false }, { ignoreAcross: true }), ownRead.segments, spec.max, spec.radius);
  say(
    'SG12_ACROSS_FALSE_KEEPS_EACH_VERTEX_ON_ONE_CHAIN',
    ownFaults.multiChain === 0 && wideFaults.multiChain > 0 && acrossPlant.multiChain > 0,
    `across false: ${ownFaults.multiChain} vertex(es) binding two chains; across true: ${wideFaults.multiChain} do; ` +
      `planted (across ignored): ${acrossPlant.multiChain}`,
    'a chain that should move its own strip and pulls its neighbour\'s cloth still closes at one and gates green',
  );
  say(
    'SG13_EVERY_VERTEX_LISTS_ITS_BONES_IN_THE_ORDER_BONES_NAMES_THEM',
    wideFaults.outOfOrder === 0 && narrowFaults.outOfOrder === 0 && ownFaults.outOfOrder === 0 && wideFaults.atCap > 0,
    `${wideFaults.outOfOrder + narrowFaults.outOfOrder + ownFaults.outOfOrder} vertex(es) out of the named order over the three builds`,
    'one order per attachment by construction, so A52 holds without the #1407 rewrite moving a byte: the order is the spec\'s, and a reader can find it there',
  );

  // Every refusal, by name.
  let attempt = 0;
  const refusal = (edit: (g: Record<string, unknown>) => void): string | null => {
    const rig = structuredClone(base);
    edit(rig.skins.default.skirt.skirt.generator);
    const rigPath = join(probe.dir, `refusal_${attempt}.rig.json`);
    writeFileSync(rigPath, `${JSON.stringify(rig, null, 2)}\n`);
    try {
      compile({ rigPath, motionPath: probe.motionPath, outDir: join(probe.dir, `refusal_${attempt++}`), imagesDir: probe.imagesDir });
      return null;
    } catch (err) {
      return err instanceof CompileError ? err.message : `NOT a CompileError: ${(err as Error).message}`;
    }
  };
  const inf = (g: Record<string, unknown>): Record<string, unknown> => g.influence as Record<string, unknown>;
  const refusals: Array<[string, string | null, string]> = [
    ['both falloff and influence', refusal((g) => (g.falloff = { radius: 4 })), 'states both "falloff" and "influence"'],
    ['a radius of 0', refusal((g) => (inf(g).radius = 0)), '"influence.radius" is 0'],
    ['no radius', refusal((g) => delete inf(g).radius), '"influence.radius" is absent'],
    ['no across', refusal((g) => delete inf(g).across), '"influence.across" is absent'],
    ['a max of 0', refusal((g) => (inf(g).max = 0)), '"influence.max" is 0'],
    ['a fractional max', refusal((g) => (inf(g).max = 2.5)), '"influence.max" is 2.5'],
    ['no shape', refusal((g) => delete inf(g).shape), '"influence.shape" is absent'],
    ['a shape that is not one', refusal((g) => (inf(g).shape = 'cubic')), '"influence.shape" is "cubic"; one of "linear", "smooth"'],
    ['across as a string', refusal((g) => (inf(g).across = 'yes')), 'across'],
    ['a misspelt influence key', refusal((g) => (inf(g).radiu = 4)), '"radiu"'],
    ['a vertex no link reaches', refusal((g) => (inf(g).radius = 4)), 'is reached by no link'],
  ];
  const missed = refusals.filter(([, got, want]) => got === null || !got.includes(want));
  say(
    'SG14_EVERY_WAY_TO_ASK_FOR_AN_INFLUENCE_THAT_CANNOT_EXIST_IS_REFUSED_BY_NAME',
    missed.length === 0,
    missed.length === 0
      ? refusals.map(([label]) => label).join('; ')
      : missed.map(([label, got, want]) => `${label}: expected "${want}", got ${got === null ? 'a clean compile' : got}`).join(' | '),
    'no field of the block has a default, so each missing one is a refusal naming it — and a vertex the reach leaves bare is refused rather than handed the nearest link, a weight nobody decided',
  );
}

export { runSegmentsMeshSuite };
