import { floorProbes } from '../../../support/floor-probes.ts';
import { probeDetail } from '../../../support/report.ts';
import { seededRandom } from '../../../support/seeded-draws.ts';
import {
  AtlasAttachmentLoader,
  PathAttachment,
  PathConstraint,
  Physics,
  RegionAttachment,
  type Sequence,
  Skeleton,
  SkeletonJson,
  TextureAtlas,
} from '@esotericsoftware/spine-core';
import { f32, pathCurveLengths, sequenceFrameRegion } from '../../../../src/compile.ts';
import { computeWorldTransforms, toBoneLocal, type BoneTransform } from '../../../../src/transform.ts';
import { attachmentRegionLookups } from '../../../../src/validate.ts';
import { loadOracleData } from '../../../../tools/pose_oracle.ts';
import { modeMatrix, worldTransforms, type WorldArithmetic } from '../../../../src/core/world.ts';
import { frameRegionName } from '../../../../src/core/uvs.ts';
import { curveLengthTable } from '../../../../src/core/constraints_path.ts';
import { type GalleryContext } from '../context.ts';

export function runCoReadPathAndSequence({ parent, say }: GalleryContext): void {
  // --- CO21: the compiler's path lengths are the core's table, and it is the runtime's -----
  //
  // Issue #1015: `pathCurveLengths` in `src/compile.ts` used to be a second copy of the
  // core's curve table, and now calls it (`curveLengthTable`). What holds the one
  // computation is the runtime's own `PathConstraint.curves`: one loaded skeleton
  // whose path attachment is given each chain of a seeded population in turn, open
  // and closed, one to six curves, and posed. Both the core's table on the
  // constraint's own world chain and the compiler's entry on the same points must
  // read every entry exactly (`Object.is`). The plants are the two readings the
  // spelling guards against: a running total restarted per curve, and one entry a
  // single ulp away, which only a comparison at tolerance 0 can see.
  if (parent) {
    const probes: string[] = [];
    const json = {
      skeleton: {},
      bones: [{ name: 'root' }, { name: 'rider', parent: 'root' }],
      slots: [{ name: 'track', bone: 'root', attachment: 'track' }],
      skins: [{ name: 'default', attachments: { track: { track: { type: 'path', vertexCount: 6, vertices: [0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5], lengths: [1, 2] } } } }],
      constraints: [{ name: 'ride', type: 'path', bones: ['rider'], slot: 'track' }],
    };
    const posed = new Skeleton(new SkeletonJson(new AtlasAttachmentLoader(new TextureAtlas(''))).readSkeletonData(json));
    posed.setupPose();
    const constraint = posed.findConstraint('ride', PathConstraint);
    const attachment = constraint?.slot.appliedPose.attachment;
    type Table = (chain: readonly number[], curveCount: number) => number[];
    const restarted: Table = (chain, count) => curveLengthTable(chain, count).map((v, i, all) => (i === 0 ? v : v - all[i - 1]));
    const ulpOff: Table = (chain, count) => curveLengthTable(chain, count).map((v, i) => (i === count - 1 ? v + Math.abs(v) * Number.EPSILON : v));
    const CHAINS = 100000;
    const PLANT_CHAINS = 1000;
    let chains = 0;
    let curves = 0;
    let open = 0;
    const off = { core: 0, compiler: 0, restarted: 0, ulpOff: 0 };
    const firstOff: string[] = [];
    if (constraint === null || !(attachment instanceof PathAttachment)) probes.push('the hand-written path skeleton did not load a path constraint over a path attachment');
    else {
      attachment.constantSpeed = true;
      const rnd = seededRandom(1015);
      for (let n = 0; n < CHAINS; n++) {
        const closed = rnd() < 0.5;
        const count = 1 + Math.floor(rnd() * 6);
        const vertexCount = closed ? 3 * count : 3 * (count + 1);
        const vertices = new Float32Array(2 * vertexCount);
        for (let i = 0; i < vertices.length; i++) vertices[i] = rnd() * 1000 - 500;
        attachment.closed = closed;
        attachment.vertices = vertices;
        attachment.worldVerticesLength = 2 * vertexCount;
        attachment.lengths = new Array<number>(vertexCount / 3).fill(0);
        posed.updateWorldTransform(Physics.none);
        // The chain the constraint measured: knot, handle, handle, knot …, `3 · count + 1` points.
        const world = Array.from(constraint.world.slice(0, 6 * count + 2));
        const runtime = Array.from(constraint.curves.slice(0, count));
        const pairs: Array<[number, number]> = [];
        for (let i = 0; i + 1 < world.length; i += 2) pairs.push([world[i], world[i + 1]]);
        const readings: Array<[keyof typeof off, number[]]> = [
          ['core', curveLengthTable(world, count)],
          ['compiler', pathCurveLengths(pairs)],
          ...(n < PLANT_CHAINS ? ([['restarted', restarted(world, count)], ['ulpOff', ulpOff(world, count)]] as Array<[keyof typeof off, number[]]>) : []),
        ];
        for (const [which, got] of readings) {
          if (got.length === count && got.every((v, i) => Object.is(v, runtime[i]))) continue;
          off[which]++;
          if ((which === 'core' || which === 'compiler') && firstOff.length < 3) {
            firstOff.push(`${which}, chain ${n} (${closed ? 'closed' : 'open'}, ${count} curve(s)): [${got.join(', ')}] where PathConstraint.curves holds [${runtime.join(', ')}]`);
          }
        }
        chains++;
        curves += count;
        if (!closed) open++;
      }
    }
    probes.push(...firstOff);
    if (off.core > 0) probes.push(`the core's table read ${off.core} of ${chains} chain(s) differently from the runtime's`);
    if (off.compiler > 0) probes.push(`the compiler's pathCurveLengths read ${off.compiler} of ${chains} chain(s) differently from the runtime's`);
    if (off.restarted === 0) probes.push(`a running total restarted per curve read every one of ${PLANT_CHAINS} chain(s) as the runtime does, so the comparison cannot see it`);
    if (off.ulpOff === 0) probes.push(`a last entry one ulp off read every one of ${PLANT_CHAINS} chain(s) as the runtime does, so the comparison is not at tolerance 0`);
    probes.push(...floorProbes([[chains, CHAINS, `${chains} chain(s) were posed`], [open, 1, `${open} of them open`], [chains - open, 1, `${chains - open} of them closed`]], 'a population that posed fewer chains than it states measured less than it claims'));
    const ok = probes.length === 0;
    say(
      'CO21_THE_COMPILERS_PATH_LENGTHS_ARE_THE_CORES_TABLE_AND_READ_AS_PATHCONSTRAINT_CURVES_ON_A_SEEDED_POPULATION',
      ok,
      probeDetail(ok, probes, `${chains} seeded chain(s) (${open} open, ${chains - open} closed, ${curves} curve(s)) posed through spine-core's PathConstraint at constant speed: the core's curveLengthTable on the constraint's own world chain and the compiler's pathCurveLengths on the same points read every entry of PathConstraint.curves exactly; on the first ${PLANT_CHAINS}, a total restarted per curve read ${off.restarted} chain(s) off and a last entry one ulp away ${off.ulpOff}`),
      'issue #1015: the compiler measured an omitted `lengths` with its own copy of the table the core walks. It now calls the core\'s, and the runtime is what both are held to — over a population rather than the two fixtures PS67/PS68 read, at tolerance 0, the compiler\'s entry included',
    );
  }

  // --- CO22: a sequence's frame names, against the loader's own Sequence ----------------
  //
  // Issue #1015: `sequenceFrameRegion` in `src/compile.ts` and A08's walk
  // (`attachmentRegionLookups` in `src/validate.ts`) each spelled the frame name
  // out, and both now call the core's `frameRegionName`. None of the recipes calls
  // the compiler's (no gallery rig or corpus export declares a sequence), so the
  // cases are direct: per `start` × `digits` (each also left unstated), a skeleton
  // whose region declares a 64-frame series is LOADED by spine-core — its atlas
  // holding every frame the loader asks for — and the series the loader built
  // answers `getPath` for every frame. The defaults are read off that series, not
  // stated here. Plants: the padding one digit wide, and an unstated `start` read
  // as 0.
  if (parent) {
    const probes: string[] = [];
    const STARTS: ReadonlyArray<number | undefined> = [undefined, -10, -3, -1, 0, 1, 2, 5, 9, 10, 99, 100, 999, 1000, 12345];
    const DIGITS: ReadonlyArray<number | undefined> = [undefined, 0, 1, 2, 3, 4, 6, 10];
    const FRAMES = 64;
    const stem = 'art';
    let cases = 0;
    let loads = 0;
    const off = { compiler: 0, core: 0, a08: 0, widePadding: 0, startZero: 0 };
    const firstOff: string[] = [];
    const defaults = new Set<string>();
    for (const start of STARTS) {
      for (const digits of DIGITS) {
        const sequence: { count: number; start?: number; digits?: number } = { count: FRAMES };
        if (start !== undefined) sequence.start = start;
        if (digits !== undefined) sequence.digits = digits;
        const named: string[] = [];
        for (let i = 0; i < FRAMES; i++) {
          const frame = String((start ?? 1) + i);
          named.push(`${stem}${frame.padStart(digits ?? 0, '0')}`);
        }
        const atlasText = `page.png\nsize: 1024,1024\n${named.map((name, i) => `${name}\nbounds: ${(i % 32) * 8},${Math.floor(i / 32) * 8},8,8\n`).join('')}`;
        const json = {
          skeleton: {},
          bones: [{ name: 'root' }],
          slots: [{ name: 's', bone: 'root', attachment: stem }],
          skins: [{ name: 'default', attachments: { s: { [stem]: { width: 8, height: 8, sequence } } } }],
        };
        let series: Sequence | null = null;
        try {
          const loaded = new SkeletonJson(new AtlasAttachmentLoader(new TextureAtlas(atlasText))).readSkeletonData(json).defaultSkin?.getAttachment(0, stem);
          series = loaded instanceof RegionAttachment ? loaded.sequence : null;
        } catch (err) {
          probes.push(`start ${String(start)}, digits ${String(digits)}: spine-core refused the skeleton — ${(err as Error).message}`);
          continue;
        }
        if (series === null) {
          probes.push(`start ${String(start)}, digits ${String(digits)}: the loaded region carries no sequence`);
          continue;
        }
        loads++;
        if (start === undefined && digits === undefined) defaults.add(`start ${series.start}, digits ${series.digits}`);
        const rigSeq = { count: FRAMES, ...(start !== undefined ? { start } : {}), ...(digits !== undefined ? { digits } : {}) };
        const coreSeries = { count: FRAMES, start: series.start, digits: series.digits, setup: 0 };
        const a08 = attachmentRegionLookups(sequence, stem);
        for (let i = 0; i < FRAMES; i++) {
          const want = series.getPath(stem, i);
          cases++;
          const readings: Array<[keyof typeof off, string | undefined]> = [
            ['compiler', sequenceFrameRegion(stem, rigSeq, i)],
            ['core', frameRegionName(stem, coreSeries, i)],
            ['a08', a08?.[i]],
            ['widePadding', frameRegionName(stem, { ...coreSeries, digits: coreSeries.digits + 1 }, i)],
            ['startZero', sequenceFrameRegion(stem, { ...rigSeq, start: rigSeq.start ?? 0 }, i)],
          ];
          for (const [which, got] of readings) {
            if (got === want) continue;
            off[which]++;
            if ((which === 'compiler' || which === 'core' || which === 'a08') && firstOff.length < 3) firstOff.push(`${which}, start ${String(start)}, digits ${String(digits)}, frame ${i}: ${JSON.stringify(got)} where Sequence.getPath gives ${JSON.stringify(want)}`);
          }
        }
        if (a08 === null || a08.length !== FRAMES) probes.push(`start ${String(start)}, digits ${String(digits)}: A08's walk predicts ${a08 === null ? 'nothing' : `${a08.length} lookup(s)`} for a ${FRAMES}-frame series`);
      }
    }
    probes.push(...firstOff);
    for (const which of ['compiler', 'core', 'a08'] as const) if (off[which] > 0) probes.push(`${which} named ${off[which]} of ${cases} frame(s) otherwise than Sequence.getPath`);
    if (off.widePadding === 0) probes.push('a padding one digit wider named every frame as the loader does, so the comparison cannot see the padding');
    if (off.startZero === 0) probes.push('an unstated start read as 0 named every frame as the loader does, so the comparison cannot see the default');
    probes.push(...floorProbes([[cases, STARTS.length * DIGITS.length * FRAMES, `${cases} frame(s) were compared`]], 'a run that compared fewer cases than the grid states measured less than it claims'));
    const ok = probes.length === 0;
    say(
      'CO22_A_SEQUENCES_FRAME_NAMES_ARE_THE_LOADERS_IN_THE_COMPILER_THE_CORE_AND_A08',
      ok,
      probeDetail(ok, probes, `${loads} skeleton(s) loaded by spine-core, ${STARTS.length} start(s) × ${DIGITS.length} digit count(s) × ${FRAMES} frame(s) = ${cases} case(s) (the loader's defaults read off its own series: ${[...defaults].join('; ')}): the compiler's sequenceFrameRegion, the core's frameRegionName and A08's walk name every frame as Sequence.getPath does; padding one digit wider read ${off.widePadding} off and an unstated start read as 0 ${off.startZero}`),
      'issue #1015: three spellings of one name — the compiler\'s, A08\'s and the core\'s — became one function, and no recipe reaches the compiler\'s, so the loader is asked directly; the defaults are measured off the series it builds rather than stated beside it',
    );
  }
}

export function runCoReadBindMatrices({ parent, say }: GalleryContext): void {
  // --- CO24: the compiler binds through the runtime's matrices, so a bound point poses where it was authored ---
  //
  // Issue #1021: every point the compiler binds from a world position — a bone's
  // origin under its parent, a region's centre, a mesh vertex in each influence —
  // is `toBoneLocal` of `computeWorldTransforms`, spelled in float32, and the
  // runtime poses it back through its own setup matrix. The two arithmetics
  // differed in the last bits (Math.PI against 3.1415927, the rotation-only frame,
  // radians to degrees by division), and an unrotated root alone shows it: the
  // runtime reads its `b` as −2.3e-8, so a point 256 units up was bound 5.9e-6
  // off before the spelling. Measured from inside `compile` on the 19 recipes, the
  // old arithmetic left gallery/look's bound points up to 8.6e-5 off, the runtime's
  // put every one at the float32 floor. This holds the claim on a seeded
  // population: per rig, the compiler's setup transforms read bit for bit as
  // spine-core's setup pose of the same bones (all five modes, roots at 0 and
  // turned, scaled, sheared and reflecting), and every point bound through them,
  // spelled as the file holds it (a double-held decimal for bones and regions, a
  // float32 for mesh vertices), poses no farther from where it was authored than
  // the spelling of the exact runtime inverse does — the float32 floor. Plants:
  // the old arithmetic, and the middle row of the card (the runtime's constant and
  // degree turn with the rotation-only frame kept), each through a copy of the
  // evaluator.
  if (parent) {
    const probes: string[] = [];
    const RIGS = 2000;
    const POINTS = 4;
    const draw = seededRandom(1021);
    const MODES = ['normal', 'normal', 'normal', 'onlyTranslation', 'noRotationOrReflection', 'noScale', 'noScaleOrReflection'] as const;
    type ProbeBone = { name: string; parent?: string; x?: number; y?: number; rotation?: number; scaleX?: number; scaleY?: number; shearX?: number; shearY?: number; inherit?: string };
    type Evaluated = ReadonlyMap<string, { a: number; b: number; c: number; d: number; worldX: number; worldY: number }>;
    const OLD_ARITHMETIC: WorldArithmetic = { radiansPerDegree: Math.PI / 180, degreesOf: (radians) => radians / (Math.PI / 180), rotationOnlyFrame: true };
    const MIDDLE_ARITHMETIC: WorldArithmetic = { radiansPerDegree: 3.1415927 / 180, degreesOf: (radians) => radians * (180 / 3.1415927), rotationOnlyFrame: true };
    const through = (arithmetic: WorldArithmetic) => (bones: readonly ProbeBone[]): Evaluated =>
      worldTransforms(bones.map((b) => ({ name: b.name, parent: b.parent, x: b.x, y: b.y, rotation: b.rotation, scaleX: b.scaleX, scaleY: b.scaleY, shearX: b.shearX, shearY: b.shearY, inheritMode: b.inherit })), null, modeMatrix, arithmetic);
    const evaluators: Array<[string, (bones: readonly ProbeBone[]) => Evaluated]> = [
      ['the compiler', (bones) => computeWorldTransforms(bones)],
      ['the old arithmetic, planted', through(OLD_ARITHMETIC)],
      ['the middle row, planted', through(MIDDLE_ARITHMETIC)],
    ];
    const tally = evaluators.map(() => ({ bonesOff: 0, pointsFarther: 0, worst: 0 }));
    let bones = 0;
    let points = 0;
    let floorWorst = 0;
    let plainRoots = 0;
    const firstOff: string[] = [];
    const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(draw() * xs.length)];
    for (let rig = 0; rig < RIGS; rig++) {
      const count = 1 + Math.floor(draw() * 6);
      const spec: ProbeBone[] = [];
      for (let i = 0; i < count; i++) {
        const bone: ProbeBone = { name: `b${i}` };
        if (i > 0) {
          bone.parent = `b${Math.floor(draw() * i)}`;
          const mode = pick(MODES);
          if (mode !== 'normal') bone.inherit = mode;
          bone.x = f32((draw() - 0.5) * 600);
          bone.y = f32((draw() - 0.5) * 600);
        }
        // A quarter of the bones unrotated, a quarter at a right angle: the frames the old arithmetic held exactly.
        const turn = draw();
        bone.rotation = turn < 0.25 ? 0 : turn < 0.5 ? pick([90, 180, -90, 270]) : f32((draw() - 0.5) * 360);
        if (draw() < 0.4) {
          bone.scaleX = f32((draw() < 0.2 ? -1 : 1) * (0.25 + draw() * 2.5));
          bone.scaleY = f32((draw() < 0.2 ? -1 : 1) * (0.25 + draw() * 2.5));
          if (draw() < 0.5) bone.shearX = f32((draw() - 0.5) * 40);
          if (draw() < 0.5) bone.shearY = f32((draw() - 0.5) * 40);
        }
        if (i === 0 && bone.scaleX === undefined) plainRoots++;
        spec.push(bone);
      }
      const data = loadOracleData(JSON.stringify({ skeleton: {}, bones: spec }), '', `the CO24 probe rig ${rig}`);
      const skeleton = new Skeleton(data);
      skeleton.setupPose();
      skeleton.updateWorldTransform(Physics.none);
      const worldPoints = spec.map(() => Array.from({ length: POINTS }, (): [number, number] => [(draw() - 0.5) * 2048, (draw() - 0.5) * 2048]));
      const evaluated = evaluators.map(([, evaluate]) => evaluate(spec));
      spec.forEach((bone, i) => {
        const runtime = skeleton.bones[i].appliedPose;
        const matrix: BoneTransform = { a: runtime.a, b: runtime.b, c: runtime.c, d: runtime.d, worldX: runtime.worldX, worldY: runtime.worldY, worldRotation: 0 };
        const det = runtime.a * runtime.d - runtime.b * runtime.c;
        bones++;
        for (const [k, worlds] of evaluated.entries()) {
          const m = worlds.get(bone.name);
          if (m === undefined) throw new Error(`CO24: ${evaluators[k][0]} gave no transform for ${bone.name}`);
          const same = m.a === runtime.a && m.b === runtime.b && m.c === runtime.c && m.d === runtime.d && m.worldX === runtime.worldX && m.worldY === runtime.worldY;
          if (!same) {
            tally[k].bonesOff++;
            if (k === 0 && firstOff.length < 3) firstOff.push(`rig ${rig} bone "${bone.name}" (${bone.inherit ?? 'normal'}, rotation ${bone.rotation}): the compiler reads [${m.a}, ${m.b}, ${m.c}, ${m.d}, ${m.worldX}, ${m.worldY}] where spine-core poses [${runtime.a}, ${runtime.b}, ${runtime.c}, ${runtime.d}, ${runtime.worldX}, ${runtime.worldY}]`);
          }
        }
        if (Math.abs(det) < 1e-9) return;
        for (const w of worldPoints[i]) {
          for (const held of [(v: number) => f32(v), (v: number) => Math.fround(f32(v))]) {
            const posedAt = (local: readonly [number, number]): number =>
              Math.hypot(held(local[0]) * runtime.a + held(local[1]) * runtime.b + runtime.worldX - w[0], held(local[0]) * runtime.c + held(local[1]) * runtime.d + runtime.worldY - w[1]);
            const floor = posedAt(toBoneLocal(matrix, w[0], w[1]));
            if (floor > floorWorst) floorWorst = floor;
            points++;
            for (const [k, worlds] of evaluated.entries()) {
              const m = worlds.get(bone.name)!;
              const distance = posedAt(toBoneLocal({ ...m, worldRotation: 0 }, w[0], w[1]));
              if (distance > tally[k].worst) tally[k].worst = distance;
              if (distance > floor) {
                tally[k].pointsFarther++;
                if (k === 0 && firstOff.length < 3) firstOff.push(`rig ${rig} bone "${bone.name}": a point authored at (${w[0]}, ${w[1]}) poses ${distance} from it, where the spelling of the runtime's own inverse poses ${floor}`);
              }
            }
          }
        }
      });
    }
    probes.push(...firstOff);
    if (tally[0].bonesOff > 0) probes.push(`the compiler's setup transforms read ${tally[0].bonesOff} of ${bones} bone(s) otherwise than spine-core's setup pose`);
    if (tally[0].pointsFarther > 0) probes.push(`${tally[0].pointsFarther} of ${points} bound point(s) pose farther from where they were authored than the float32 floor`);
    for (const k of [1, 2]) {
      if (tally[k].bonesOff === 0 || tally[k].pointsFarther === 0) probes.push(`${evaluators[k][0]} read ${tally[k].bonesOff} bone(s) off and ${tally[k].pointsFarther} point(s) past the floor, so the comparison cannot see it`);
    }
    probes.push(...floorProbes([[bones, RIGS, `${bones} bone(s) were posed`], [plainRoots, 1, `${plainRoots} root(s) with the default scale and no shear`]], 'a population that posed fewer than it states measured less than it claims'));
    const ok = probes.length === 0;
    say(
      'CO24_THE_COMPILER_BINDS_THROUGH_SPINE_CORES_SETUP_MATRICES_AND_A_BOUND_POINT_POSES_AT_THE_FLOAT32_FLOOR',
      ok,
      probeDetail(ok, probes, `${RIGS} seeded rig(s), ${bones} bone(s) in all five modes (${plainRoots} plain root(s)), posed at setup by spine-core: the compiler's setup transforms read every bone bit for bit, and ${points} bound point(s) — ${POINTS} per bone, each spelled as a double-held decimal and as a float32 — pose no farther from where they were authored than the float32 floor (worst ${tally[0].worst.toExponential(2)}, floor worst ${floorWorst.toExponential(2)}); the old arithmetic, planted, read ${tally[1].bonesOff} bone(s) off and ${tally[1].pointsFarther} point(s) past the floor (worst ${tally[1].worst.toExponential(2)}), the middle row ${tally[2].bonesOff} and ${tally[2].pointsFarther}`),
      'issue #1021: a binding is right when the runtime, posing the emitted rig at setup, puts each bound point where it was authored — the compiler bound through Math.PI and a rotation-only frame the runtime does not pose with, and left gallery/look\'s points up to 8.6e-5 off where the runtime\'s arithmetic leaves them at the float32 floor',
    );
  }
}
