import { writeAlphaClipFixture, ALPHA_CLIP_FIXTURE, alphaClipInputs, apertureDepthLevel } from '../../fixtures/alpha_clip.ts';
import { harnessTemp } from '../support/harness-temp.ts';
import { gateTextsOf } from '../support/model-probes.ts';
import { refusal, type ProbeDirs } from '../support/probe-refusal.ts';
import { writeProbeRig } from '../support/probe-rig.ts';
import { reportCase, probeDetail } from '../support/report.ts';
import { ROOT } from '../support/root.ts';
import { validate, type ModelTwin, linesOfCode } from '../support/supplier-journal.ts';
import { poseAtSample } from '../support/timeline-pose-probes.ts';
import { refuseClipCrossing, clipCarriers, refuseClipDegeneracy } from '../../src/alpha_clip.ts';
import { SKIP_NO_STAGE_BOX } from '../../src/assertions/facts/stage_box.ts';
import { type ModelReport, validateModel } from '../../src/assertions/model/index.ts';
import { compile, CompileError } from '../../src/compile.ts';
import { segmentsMeet as meshSegmentsMeet } from '../../src/mesh.ts';
import { uvCarriers } from '../../src/meshcompare.ts';
import { modelDocument } from '../../src/model.ts';
import { posableFromText } from '../../src/render.ts';
import { type RigSpec, type RigClippingAttachment, splitRigSkin, type RigAlphaClip } from '../../src/rig.ts';
import type { MotionSpec, CompileResult } from '../../src/types.ts';
import type { ValidateReport } from '../../src/validate.ts';
import { buildAlphaClipProof, proveAlphaClipBuild, clipRoundingWorld, ALPHA_CLIP_BOUNDS } from '../../tools/alpha_clip_proof.ts';
import { Plate, readPlate } from '../../tools/plate.ts';
import {
  SkeletonJson,
  AtlasAttachmentLoader,
  TextureAtlas,
  MeshAttachment,
  ClippingAttachment,
  BoundingBoxAttachment,
} from '@esotericsoftware/spine-core';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const POLYGON_RIG = {
  skins: {
    default: {
      block: { block: { image: 'block.png' } },
      marker: {
        marker: { image: 'marker.png' },
        marker_bb: { type: 'boundingbox', vertexCount: 4, vertices: [0, 0, 12, 0, 12, 8, 0, 8], color: 'ce3a3aff' },
        marker_clip: { type: 'clipping', end: 'marker', vertexCount: 3, vertices: [0, 0, 20, 0, 0, 20] },
      },
    },
  },
};

const POLYGON_MOTION = {
  spec: 'rigc-motion/1',
  archetype: 'static_probe',
  cut: 'static_probe',
  easings: {},
  animations: {},
};

/** Alpha source compiler controls; the actual editor trip remains a separate prerequisite. */
function runAlphaClipSuite(): number {
  let bad = 0;
  const say = (name: string, faults: string[], detail: string): void => { bad += reportCase(name, faults.length === 0, faults.length ? faults.join('; ') : detail, 'issue #1585: named-slot alpha, source geometry, existing projection and emit gate'); };
  // The old predicate correctly accepts both positive controls. Only the
  // separated case must go red under its epsilon-zero proper branch.
  {
    type Point = readonly [number, number];
    type Edges = readonly [Point, Point, Point, Point];
    const orient = (p: Point, q: Point, r: Point): number => {
      const v = (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
      return Math.abs(v) < 1e-9 ? 0 : Math.sign(v);
    };
    const signs = ([a, b, c, d]: Edges): readonly [number, number, number, number] =>
      [orient(a, b, c), orient(a, b, d), orient(c, d, a), orient(c, d, b)];
    const endpointOn = (p: Point, q: Point, r: Point): boolean =>
      orient(p, q, r) === 0 &&
      Math.min(p[0], q[0]) - 1e-9 <= r[0] && r[0] <= Math.max(p[0], q[0]) + 1e-9 &&
      Math.min(p[1], q[1]) - 1e-9 <= r[1] && r[1] <= Math.max(p[1], q[1]) + 1e-9;
    const plantedNoProper = ([a, b, c, d]: Edges): boolean =>
      endpointOn(a, b, c) || endpointOn(a, b, d) || endpointOn(c, d, a) || endpointOn(c, d, b);
    const plantedOld = (edges: Edges): boolean => {
      const [o1, o2, o3, o4] = signs(edges);
      return (o1 !== o2 && o3 !== o4) || plantedNoProper(edges);
    };
    const crossing: Edges = [[0, 0], [2, 2], [0, 2], [2, 0]];
    const touching: Edges = [[0, 0], [1, 0], [1, 0], [2, 0]];
    // The y gap is 2^-29 > 1e-9, while its orientation area is 2^-32 < 1e-9.
    // The old proper branch mistakes that epsilon-zero for a side switch.
    const nearGap = 2 ** -29;
    const separated: Edges = [[0, 0], [0, 1], [0, 1 + nearGap], [1 / 8, 1 + nearGap + 1 / 8]];
    say('ALC16_SHARED_SEGMENTS_TRUE_CROSS', meshSegmentsMeet(...crossing) && plantedOld(crossing) ? [] : ['strict crossing rejected by current or old predicate'], 'strict crossing remains accepted by both predicates; an always-false fix goes red');
    say('ALC17_SHARED_SEGMENTS_END_TOUCH', meshSegmentsMeet(...touching) && plantedOld(touching) ? [] : ['collinear end touch rejected by current or old predicate'], 'endpoint contact remains accepted by both predicates; an always-false fix goes red');
    say('ALC18_SHARED_SEGMENTS_NEAR_COLLINEAR_SEPARATED', !meshSegmentsMeet(...separated) && plantedOld(separated) ? [] : ['disjoint gap or old proper-branch plant was not distinguished'], 'positive gap exceeds the endpoint bound; old epsilon-zero proper branch goes red');
  }
  const sourceFormCodes = { region: 'ALC01', grid: 'ALC20', contour: 'ALC21', authored: 'ALC22', linked: 'ALC23' } as const;
  for (const form of ['region', 'grid', 'contour', 'authored', 'linked'] as const) {
    const root = mkdtempSync(join(harnessTemp(), 'alpha-clip-'));
    const opts = writeAlphaClipFixture(root, form);
    const faults: string[] = [];
    try {
      const a = compile(opts), b = compile(opts);
      if (a.skeletonText !== b.skeletonText || JSON.stringify(a.alphaClips) !== JSON.stringify(b.alphaClips)) faults.push('independent compiles differ');
      const gate = validate({ skeletonText: a.skeletonText, atlasText: a.atlasText, atlasDir: opts.outDir, declaredDurations: a.declaredDurations, modelText: modelDocument(a.model, a.skeletonText, a.atlasText), rig: a.rig, profile: 'spine', reEmit: gateTextsOf(b) });
      if (gate.failures.length) faults.push(...gate.failures.map((f) => `${f.assertion}: ${f.detail}`));
      if (!gate.passed.includes('A33_VERTEX_ATTACHMENT_GEOMETRY') || !gate.passed.includes('A18_DETERMINISTIC_EMIT')) faults.push('A18/A33 did not execute');
      const report = a.alphaClips?.[0];
      if (!report || report.vertices > report.maxVertices || report.maxTraceDeviation > ALPHA_CLIP_FIXTURE.tolerance + 0.5e-6) faults.push(`invalid/missing fit ${JSON.stringify(report)}`);
      // Ordinary CLI build is the only writer of the pair consumed by the runtime proof.
      const proof = buildAlphaClipProof(root, form);
      if (proof.states.length !== 8) faults.push('runtime proof did not execute all 8 states');
    } catch (error) { faults.push(error instanceof Error ? error.message : String(error)); }
    say(`${sourceFormCodes[form]}_SOURCE_FORM_${form}`, faults, `${form}: deterministic compile, A33 and eight source-bound core/SkeletonClipping states`);
  }
  {
    const root = mkdtempSync(join(harnessTemp(), 'alpha-clip-grid-simple-'));
    const opts = writeAlphaClipFixture(root, 'grid');
    const faults: string[] = [];
    try { if (!compile(opts).alphaClips?.[0]) faults.push('generated grid clip report absent'); }
    catch (error) { faults.push(error instanceof Error ? error.message : String(error)); }
    say('ALC19_GENERATED_GRID_CARRIED_SIMPLE', faults, 'generated grid source compiles through its carried clip without a false crossing');
  }
  const negative = (name: string, edit: (dir: string, rig: RigSpec, motion: MotionSpec) => void, code: string): void => {
    const dir = mkdtempSync(join(harnessTemp(), 'alpha-clip-red-')), opts = writeAlphaClipFixture(dir, 'grid');
    const input = alphaClipInputs('grid'); edit(dir, input.rig, input.motion);
    writeFileSync(opts.rigPath, JSON.stringify(input.rig)); writeFileSync(opts.motionPath, JSON.stringify(input.motion));
    let caught = '';
    try { compile(opts); } catch (error) { caught = error instanceof CompileError ? error.code ?? '' : String(error); }
    say(name, caught === code ? [] : [`wanted ${code}, got ${caught || 'no refusal'}`], code);
  };
  const clipOf = (rig: RigSpec): RigClippingAttachment => splitRigSkin(rig.skins!.default, 'fixture').attachments.clip.clip as RigClippingAttachment;
  negative('ALC02_SLOT_WITH_NO_ALPHA', (dir) => { const plate = new Plate(64, 48); for (let y = 0; y < 48; y++) for (let x = 0; x < 64; x++) plate.set(x, y, [255, 255, 255, 255]); plate.writePng(join(dir, 'aperture.png')); }, 'CE_COMPILE_ALPHA_CLIP_NO_ALPHA');
  negative('ALC03_POLYGON_OVER_DECLARED_VERTEX_BUDGET', (_dir, rig) => { clipOf(rig).alphaClip!.maxVertices = 3; }, 'CE_COMPILE_ALPHA_CLIP_VERTEX_BUDGET');
  negative('ALC04_MISSING_SOURCE_IS_NAMED', (_dir, rig) => { clipOf(rig).alphaClip!.slot = 'absent'; }, 'CE_COMPILE_ALPHA_CLIP_SOURCE');
  negative('ALC05_MISSING_DECLARED_THRESHOLD', (_dir, rig) => { delete (clipOf(rig).alphaClip as Partial<RigAlphaClip>).alpha; }, 'CE_COMPILE_ALPHA_CLIP_PARAMETERS');
  negative('ALC06_AUTHOR_AND_GENERATOR_CONFLICT', (_dir, rig) => { clipOf(rig).vertexCount = 3; }, 'CE_COMPILE_ALPHA_CLIP_CONFLICT');
  negative('ALC07_SOURCE_DEPTH_IS_NOT_AUTOMATICALLY_CLIP_DEFORM', (_dir, _rig, motion) => { delete motion.animations.left_minus15.deform; motion.animations.left_minus15.deform = [{ slot: 'aperture', attachment: 'aperture', keys: [{ t: 0, transform: { kind: 'yaw', degrees: -15, depth: true } }] }]; }, 'CE_COMPILE_ALPHA_CLIP_DEFORM');
  negative('ALC08_HOLE_IS_NOT_FILLED_FOR_CLIPPING', (dir) => { const plate = readPlate(join(dir, 'aperture.png')); plate.set(32, 24, [0, 0, 0, 0]); plate.writePng(join(dir, 'aperture.png')); }, 'CE_COMPILE_ALPHA_CLIP_TOPOLOGY');
  let crossed = '';
  try { refuseClipCrossing([[0, 0], [4, 4], [0, 4], [4, 0]], 'forged simplifier output'); }
  catch (error) { crossed = error instanceof CompileError ? error.code ?? '' : String(error); }
  say('ALC09_SELF_INTERSECTION_HELPER_ONLY', crossed === 'CE_COMPILE_ALPHA_CLIP_SELF_INTERSECTION' ? [] : ['crossing not refused'], 'forged helper input, not a traced raster counterexample');
  const rectangle: Array<[number, number]> = [[0, 0], [1, 0], [1, 1], [0, 1]];
  const stripUvs = [0, 0, 0.4, 0, 0.4, 1, 0, 1, 0.6, 0, 1, 0, 1, 1, 0.6, 1];
  const stripTriangles = [0, 1, 2, 2, 3, 0, 4, 5, 6, 6, 7, 4];
  let gap = '';
  try { clipCarriers(rectangle, stripUvs, stripTriangles, 'carried endpoints with open middle gap'); }
  catch (error) { gap = error instanceof CompileError ? error.code ?? '' : String(error); }
  say('ALC11_CARRIED_ENDPOINTS_CANNOT_BRIDGE_UNCARRIED_EDGE_INTERVAL', gap === 'CE_COMPILE_ALPHA_CLIP_CARRIER' ? [] : ['uncovered middle interval was not refused'], 'each endpoint lies on a source strip, open edge midpoint has no carrier');
  let rectangleFault = '';
  try { clipCarriers(rectangle, [0, 0, 1, 0, 1, 1, 0, 1], [0, 1, 2, 2, 3, 0], 'covered rectangle'); }
  catch (error) { rectangleFault = String(error); }
  say('ALC12_FULLY_COVERED_RECTANGLE_INTERVALS_ARE_ACCEPTED', rectangleFault ? [rectangleFault] : [], 'same complete outline has carried open intervals');
  let collapsed = '';
  try { refuseClipDegeneracy([[0, 0], [0, 0], [1, 1]], 'rounded adjacent vertices'); }
  catch (error) { collapsed = error instanceof CompileError ? error.code ?? '' : String(error); }
  say('ALC13_ADJACENT_ROUNDED_DUPLICATE_IS_NAMED', collapsed === 'CE_COMPILE_ALPHA_CLIP_TOPOLOGY' ? [] : ['rounded duplicate was not refused'], 'helper-level final-coordinate degeneracy control');
  negative('ALC14_FLOAT32_WORLD_COLLAPSE_IS_REFUSED', (_dir, rig) => { rig.bones.find((bone) => bone.name === 'head')!.x = 2 ** 30; }, 'CE_COMPILE_ALPHA_CLIP_TOPOLOGY');
  const deformFrameCodes = { duplicate: 'ALC15', single: 'ALC24', world: 'ALC25' } as const;
  for (const mode of ['duplicate', 'single', 'world'] as const) {
    const dir = mkdtempSync(join(harnessTemp(), 'alpha-clip-frame-'));
    const opts = writeAlphaClipFixture(dir, 'authored');
    const input = alphaClipInputs('authored');
    const table = splitRigSkin(input.rig.skins!.default, 'fixture').attachments;
    const source = table.aperture.aperture as import('../../src/rig.ts').RigMeshAttachment;
    const xy = source.vertices!;
    delete source.vertices;
    if (mode === 'world') input.rig.bones.push({ name: 'head_aux', parent: 'root', x: 8, y: -3 });
    source.weights = Array.from({ length: xy.length / 2 }, (_, i) => {
      const binding = { bone: 'head', x: xy[2 * i], y: xy[2 * i + 1], weight: mode === 'single' ? 1 : 0.5 };
      return mode === 'single' ? [binding] : [binding, { ...binding, bone: mode === 'world' ? 'head_aux' : 'head' }];
    });
    for (const animation of Object.values(input.motion.animations)) {
      const keys = [0, 1].map((t) => ({ t, transform: { kind: 'affine' as const, scale: [1.1, 1.05] as [number, number] } }));
      animation.deform = [{ slot: 'aperture', attachment: 'aperture', keys }, { slot: 'clip', attachment: 'clip', keys }];
    }
    writeFileSync(opts.rigPath, JSON.stringify(input.rig)); writeFileSync(opts.motionPath, JSON.stringify(input.motion));
    const frameFaults: string[] = [];
    try {
      const compiled = compile(opts);
      if (mode === 'duplicate') frameFaults.push('world source / bind-space clip was accepted');
      else {
        const child = spawnSync(process.execPath, [join(ROOT, 'cli.ts'), 'build', '--rig', opts.rigPath, '--motion', opts.motionPath, '--images', dir, '--out', opts.outDir], { encoding: 'utf8' });
        if (child.status !== 0) frameFaults.push(`${child.status}: ${child.stderr}`);
        else if (proveAlphaClipBuild(dir, 'authored').states.length !== 8) frameFaults.push('compatible frame positive did not render eight states');
        if (!compiled.alphaClips?.length) frameFaults.push('compatible-frame report absent');
      }
    } catch (error) {
      if (mode !== 'duplicate' || !(error instanceof CompileError) || error.code !== 'CE_COMPILE_ALPHA_CLIP_DEFORM' || !error.message.includes('source frame=world') || !error.message.includes('clip frame=bone:head')) frameFaults.push(String(error));
    }
    say(`${deformFrameCodes[mode]}_DEFORM_FRAME_${mode}`, frameFaults, `${mode}: actual DeformGeometry frame compatibility, nonidentity head bone`);
  }
  const authoredDepthCodes = { yaw: 'ALC26', pitch: 'ALC27' } as const;
  for (const kind of ['yaw', 'pitch'] as const) {
    const dir = mkdtempSync(join(harnessTemp(), 'alpha-clip-authored-depth-'));
    const opts = writeAlphaClipFixture(dir, 'authored'), input = alphaClipInputs('authored');
    const source = splitRigSkin(input.rig.skins!.default, 'fixture').attachments.aperture.aperture as import('../../src/rig.ts').RigMeshAttachment;
    source.depth = { image: 'depth.png', near: 'white', zScale: ALPHA_CLIP_FIXTURE.depthScale };
    for (const [name, animation] of Object.entries(input.motion.animations)) {
      const degrees = name.includes('minus') ? -15 : 15;
      const keys = [0, 1].map((t) => ({ t, transform: { kind, degrees, depth: true as const } }));
      animation.deform = [{ slot: 'aperture', attachment: 'aperture', keys }, { slot: 'clip', attachment: 'clip', keys }];
    }
    writeFileSync(opts.rigPath, JSON.stringify(input.rig)); writeFileSync(opts.motionPath, JSON.stringify(input.motion));
    const faults: string[] = [], readings: string[] = [];
    try {
      const compiled = compile(opts), report = compiled.alphaClips?.[0];
      if (!report || report.uvs.length < 3) throw new Error('authored depth clip has no measured UV boundary');
      const data = new SkeletonJson(new AtlasAttachmentLoader(new TextureAtlas(compiled.atlasText)))
        .readSkeletonData(JSON.parse(compiled.skeletonText));
      const carriers = uvCarriers(source.uvs!, source.triangles!, report.uvs.map((uv) => ({ uv })), 'authored depth source boundary');
      const bound = clipRoundingWorld(), f = ALPHA_CLIP_FIXTURE;
      for (const [name, animation] of Object.entries(input.motion.animations)) {
        const posed = poseAtSample(data, name, f.fps, f.sampleIndex);
        const sourceSlot = posed.findSlot('aperture')!, clipSlot = posed.findSlot('clip')!;
        const sourceAttachment = sourceSlot.appliedPose.attachment, clipAttachment = clipSlot.appliedPose.attachment;
        if (!(sourceAttachment instanceof MeshAttachment) || !(clipAttachment instanceof ClippingAttachment)) throw new Error('authored source/clip runtime geometry absent');
        const world = new Float32Array(sourceAttachment.worldVerticesLength), polygon = new Float32Array(clipAttachment.worldVerticesLength);
        sourceAttachment.computeWorldVertices(posed, sourceSlot, 0, world.length, world, 0, 2);
        clipAttachment.computeWorldVertices(posed, clipSlot, 0, polygon.length, polygon, 0, 2);
        if (polygon.length !== carriers.length * 2 || world.length !== source.vertices!.length) throw new Error('source/clip cardinality changed');
        if (![...world, ...polygon].every((v) => Number.isFinite(v) && Math.abs(v) <= ALPHA_CLIP_BOUNDS.coordinateMagnitude)) throw new Error('posed geometry exceeds frozen rounding magnitude');
        // The source is an authored rectangle on the translated head. Its depth
        // ramp is linear; at the rectangle's edges sampling clamps to end texels.
        // This independent closed form also refuses a source-and-clip frame drift.
        const transform = animation.deform![0].keys[0].transform!;
        if (transform.kind !== 'yaw' && transform.kind !== 'pitch') throw new Error('depth turn control lost its transform');
        const radians = transform.degrees * Math.PI / 180, along = kind === 'yaw' ? 0 : 1;
        let sourceError = 0;
        for (let v = 0; v < world.length / 2; v++) {
          const x = source.vertices![2 * v], y = source.vertices![2 * v + 1];
          const texel = Math.max(0, Math.min(f.width - 1, x + f.width / 2 - 0.5));
          const z = apertureDepthLevel(texel) / 255 * f.depthScale;
          const expected = [x + f.sourceBone[0], y + f.sourceBone[1]];
          expected[along] = expected[along] * Math.cos(radians) - z * Math.sin(radians);
          sourceError = Math.max(sourceError, Math.hypot(world[2 * v] - expected[0], world[2 * v + 1] - expected[1]));
        }
        let projectionError = 0, firstVertexError = 0;
        carriers.forEach((carrier, v) => {
          if (carrier === null) throw new Error(`source UV boundary vertex ${v} is uncarried`);
          const expected = [0, 0];
          carrier.corners.forEach((corner, k) => {
            expected[0] += carrier.bary[k] * world[2 * corner];
            expected[1] += carrier.bary[k] * world[2 * corner + 1];
          });
          const error = Math.hypot(polygon[2 * v] - expected[0], polygon[2 * v + 1] - expected[1]);
          if (v === 0) firstVertexError = error;
          projectionError = Math.max(projectionError, error);
        });
        const detail = `${name}: source closed-form error=${sourceError}, source-to-clip projection error=${projectionError}, first clip vertex mismatch=${firstVertexError}, frozen bound=${bound}, source vertices=${world.length / 2}, clip vertices=${polygon.length / 2}`;
        readings.push(detail);
        if (sourceError > bound || projectionError > bound) faults.push(detail);
      }
    } catch (error) { faults.push(error instanceof Error ? error.message : String(error)); }
    say(`${authoredDepthCodes[kind]}_AUTHORED_DEPTH_${kind}_SOURCE_BOUNDARY`, faults, readings.join('; '));
  }
  {
    const dir = mkdtempSync(join(harnessTemp(), 'alpha-clip-depth-mixed-frame-'));
    const opts = writeAlphaClipFixture(dir, 'authored'), input = alphaClipInputs('authored');
    const source = splitRigSkin(input.rig.skins!.default, 'fixture').attachments.aperture.aperture as import('../../src/rig.ts').RigMeshAttachment;
    const xy = source.vertices!;
    delete source.vertices;
    source.weights = Array.from({ length: xy.length / 2 }, (_, v) =>
      [0.5, 0.5].map((weight) => ({ bone: 'head', x: xy[2 * v], y: xy[2 * v + 1], weight })));
    source.depth = { image: 'depth.png', near: 'white', zScale: ALPHA_CLIP_FIXTURE.depthScale };
    for (const animation of Object.values(input.motion.animations)) {
      const keys: import('../../src/types.ts').MotionDeformKey[] = [
        { t: 0, transform: { kind: 'yaw', degrees: 15, depth: true } },
        { t: 1, transform: { kind: 'affine', scale: [1.1, 1.05] } },
      ];
      animation.deform = [{ slot: 'aperture', attachment: 'aperture', keys }, { slot: 'clip', attachment: 'clip', keys }];
    }
    writeFileSync(opts.rigPath, JSON.stringify(input.rig)); writeFileSync(opts.motionPath, JSON.stringify(input.motion));
    let caught = '';
    try { compile(opts); } catch (error) {
      if (error instanceof CompileError && error.code === 'CE_COMPILE_ALPHA_CLIP_DEFORM' &&
        error.message.includes('source frame=world') && error.message.includes('clip frame=bone:head')) caught = error.code;
      else caught = String(error);
    }
    say('ALC28_AUTHORED_DEPTH_MIXED_KEYS_KEEP_AFFINE_FRAME', caught === 'CE_COMPILE_ALPHA_CLIP_DEFORM' ? [] : [`affine world-source/bind-clip key was not named: ${caught || 'accepted'}`], 'first depth:true key shares setup-world; later affine key retains the incompatible ordinary frame');
  }
  // Compile failures on both public build entry points must leave no new skeleton/atlas/model artifact.
  const dir = mkdtempSync(join(harnessTemp(), 'alpha-clip-gate-')), opts = writeAlphaClipFixture(dir, 'region');
  const rig = alphaClipInputs('region').rig; clipOf(rig).alphaClip!.maxVertices = 3; writeFileSync(opts.rigPath, JSON.stringify(rig));
  const faults: string[] = [];
  for (const entry of ['cli.ts', 'cli_core.ts']) {
    const result = spawnSync(process.execPath, [join(ROOT, entry), 'build', '--rig', opts.rigPath, '--motion', opts.motionPath, '--images', dir, '--out', opts.outDir], { encoding: 'utf8' });
    if (result.status !== 1 || !result.stderr.includes('CE_COMPILE_ALPHA_CLIP_VERTEX_BUDGET')) faults.push(`${entry}: ${result.status}, ${result.stderr}`);
    for (const file of ['skeleton.json', 'skeleton.atlas', 'skeleton.model.json']) if (existsSync(join(opts.outDir, file))) faults.push(`${entry} emitted ${file} on refusal`);
  }
  say('ALC10_BOTH_BUILD_ENTRY_POINTS_REFUSE_BEFORE_EMIT', faults, 'both entry points refuse; no new emitted artifacts');
  return bad;
}

function runPolygonSuite(): number {
  const dirs = writeProbeRig(POLYGON_RIG);
  let bad = 0;
  console.log('\n── bounding boxes and clipping (self-contained) ──');
  bad += runAlphaClipSuite();
  const say = (name: string, ok: boolean, detail: string, why: string): void => {
    bad += reportCase(name, ok, detail, why);
  };

  const motionPath = join(dirs.dir, 'probe.motion.json');
  writeFileSync(motionPath, `${JSON.stringify(POLYGON_MOTION, null, 2)}\n`);
  const built = compile({ rigPath: dirs.rigPath, motionPath, outDir: dirs.outDir, imagesDir: dirs.dir });
  const gate = validate({
    skeletonText: built.skeletonText,
    atlasText: built.atlasText,
    atlasDir: dirs.outDir,
    declaredDurations: built.declaredDurations,
    modelText: modelDocument(built.model, built.skeletonText, built.atlasText),
    rig: built.rig,
    profile: 'spine',
  });
  say(
    'CONTROL_A_RIG_WITH_A_BOX_AND_A_CLIP_IS_GREEN',
    gate.failures.length === 0 && gate.passed.includes('A33_VERTEX_ATTACHMENT_GEOMETRY'),
    gate.failures.length === 0
      ? `${gate.passed.length} assertions ran; A33 ${gate.passed.includes('A33_VERTEX_ATTACHMENT_GEOMETRY') ? 'ran' : 'did NOT run'}`
      : `[${gate.failures.map((f) => `${f.assertion}: ${f.detail}`).join('; ')}]`,
    'neither type draws a pixel, so every other check in this repository is blind to both — this is the only one that is not',
  );

  const policy = validate({
    skeletonText: built.skeletonText,
    atlasText: built.atlasText,
    atlasDir: dirs.outDir,
    declaredDurations: built.declaredDurations,
    modelText: modelDocument(built.model, built.skeletonText, built.atlasText),
    rig: built.rig,
    profile: 'rig-play',
  });
  // Until issue #1404 this case held the opposite: `A11_NO_CLIPPING_ATTACHMENTS`
  // refused the clip under the opt-in profile, for a renderer that skipped clips
  // silently. The player `rig-play` names draws them in both modes, so A11 is
  // retired and the same build is green under both rulebooks.
  say(
    'PG01_the_same_rig_is_green_under_rig_play_too',
    policy.failures.length === 0,
    policy.failures.length === 0
      ? `${policy.passed.length} assertions ran under rig-play, none failed`
      : `[${policy.failures.map((f) => `${f.assertion}: ${f.detail}`).join('; ')}]`,
    'a clipping attachment is valid Spine and the player the opt-in profile names draws it (issue #1404), so no rulebook refuses it',
  );

  const posable = posableFromText(built.skeletonText, built.atlasText, dirs.outDir);
  const skin = posable.data.findSkin('default');
  const box = skin?.getAttachment(posable.data.findSlot('marker')!.index, 'marker_bb');
  say(
    'PG02_the_bounding_box_loads_back_with_its_polygon',
    box instanceof BoundingBoxAttachment &&
      box.worldVerticesLength === 8 &&
      !box.bones &&
      [...box.vertices].join(',') === '0,0,12,0,12,8,0,8',
    box instanceof BoundingBoxAttachment
      ? `worldVerticesLength ${box.worldVerticesLength}, vertices [${[...box.vertices].join(', ')}]`
      : `the skin returned ${box === null || box === undefined ? 'nothing' : box.constructor.name}`,
    'a box that loaded with zero vertices is indistinguishable from a correct one everywhere except here',
  );

  const clip = skin?.getAttachment(posable.data.findSlot('marker')!.index, 'marker_clip');
  say(
    'PG03_the_clip_loads_back_pointing_at_its_end_slot',
    clip instanceof ClippingAttachment && clip.endSlot?.name === 'marker' && clip.worldVerticesLength === 6,
    clip instanceof ClippingAttachment
      ? `endSlot ${clip.endSlot ? `"${clip.endSlot.name}"` : 'null'}, worldVerticesLength ${clip.worldVerticesLength}`
      : `the skin returned ${clip === null || clip === undefined ? 'nothing' : clip.constructor.name}`,
    'findSlot returns null on a miss and the parser assigns it, so "ends nowhere" has to be told apart from "ends here"',
  );

  // --- the refusals ---------------------------------------------------------
  const weighted = writeProbeRig({
    skins: {
      default: {
        block: { block: { image: 'block.png' } },
        marker: {
          marker: { image: 'marker.png' },
          marker_bb: {
            type: 'boundingbox',
            vertexCount: 3,
            weights: [
              [{ bone: 'block', x: 0, y: 0, weight: 1 }],
              [{ bone: 'block', x: 12, y: 0, weight: 1 }],
              [{ bone: 'no_such_bone', x: 12, y: 8, weight: 1 }],
            ],
          },
        },
      },
    },
  });
  const unknownBone = refusal(weighted, POLYGON_MOTION);
  say(
    'PG04_a_weighted_box_binding_an_unknown_bone_is_refused',
    unknownBone !== null && unknownBone.includes('which the rig does not declare as a bone'),
    unknownBone === null ? 'the compile went through' : `refused with: ${unknownBone}`,
    'the polygon shares the mesh’s by-name encoder, so it inherits the refusal issue #45 was filed for',
  );

  const deferred = writeProbeRig({
    skins: {
      default: {
        block: { block: { image: 'block.png' } },
        marker: { marker: { image: 'marker.png' }, marker_pt: { type: 'point', x: 1, y: 2 } },
      },
    },
  });
  const notImplemented = refusal(deferred, POLYGON_MOTION);
  say(
    'PG05_a_deferred_attachment_type_says_why_it_is_deferred',
    notImplemented !== null &&
      notImplemented.includes('rigc does not emit it yet') &&
      notImplemented.includes('benchmark corpus'),
    notImplemented === null ? 'the compile went through' : `refused with: ${notImplemented}`,
    'a NotImplementedError is a promise about the failure mode, and a deferral without its reason is a wall (issue #5)',
  );

  // --- PG06..PG10: the stage as a bounding box (issue #1168) ---------------
  //
  // A rig that asks (`skeleton.stageBox`) carries its stage in the Spine files
  // as a bounding box `compile` writes from the stage; A50 holds it to the
  // stage on both suppliers. The probe is this suite's own rig with a slot on
  // the root, so every number below is read off the probe, not written here.
  runStageBoxCases(say);

  // --- AX01..AX06: bones declared to share an axis (issue #1351) -----------
  runAxesCases(say);

  return bad;
}

/** The stage box probe: the static probe's rig with a `stage` slot on the root, asking for the box there — or, with `ask` false, the same slot empty. */
function writeStageBoxProbe(ask: boolean, edit: (rig: { skeleton: Record<string, unknown>; bones: Array<Record<string, unknown>>; slots: Array<Record<string, unknown>> }) => void = () => {}): ProbeDirs {
  const rig = {
    skeleton: { width: 64, height: 48, ...(ask ? { stageBox: { slot: 'stage', attachment: 'stage' } } : {}) } as Record<string, unknown>,
    bones: [{ name: 'root' }, { name: 'block', parent: 'root', x: 0, y: 0, length: 12 }] as Array<Record<string, unknown>>,
    slots: [
      { name: 'block', bone: 'block', attachment: 'block' },
      { name: 'marker', bone: 'block', attachment: 'marker' },
      { name: 'stage', bone: 'root', ...(ask ? { attachment: 'stage' } : {}) },
    ] as Array<Record<string, unknown>>,
  };
  edit(rig);
  return writeProbeRig(rig);
}

/** PG06..PG09 (issue #1168), reported through the polygon suite's own `say`, which counts them. */
function runStageBoxCases(sayHere: (name: string, ok: boolean, detail: string, why: string) => void): void {
  const CODE = 'A50_STAGE_BOX_IS_THE_STAGE';
  const build = (dirs: ProbeDirs): CompileResult => {
    const motionPath = join(dirs.dir, 'probe.motion.json');
    writeFileSync(motionPath, `${JSON.stringify(POLYGON_MOTION, null, 2)}\n`);
    return compile({ rigPath: dirs.rigPath, motionPath, outDir: dirs.outDir, imagesDir: dirs.dir });
  };
  const runtimeGate = (built: CompileResult, skeletonText: string, modelText: string | undefined, outDir: string, twin?: ModelTwin): ValidateReport =>
    validate({ skeletonText, atlasText: built.atlasText, atlasDir: outDir, declaredDurations: built.declaredDurations, ...(modelText === undefined ? {} : { modelText }), rig: built.rig, profile: 'spine' }, twin);
  const modelGate = (modelText: string, outDir: string): ModelReport => validateModel({ modelText, atlasDir: outDir, profile: 'spine' });

  const askDirs = writeStageBoxProbe(true);
  const plainDirs = writeStageBoxProbe(false);
  const asked = build(askDirs);
  const plain = build(plainDirs);
  const askedDoc = modelDocument(asked.model, asked.skeletonText, asked.atlasText);
  const plainDoc = modelDocument(plain.model, plain.skeletonText, plain.atlasText);
  const stage = asked.model.stage;
  const corners = stage === null ? [] : [stage.x, stage.y, stage.x + stage.width, stage.y, stage.x + stage.width, stage.y + stage.height, stage.x, stage.y + stage.height];

  // PG06 — the box is emitted from the stage, spine-core returns it by slot and name, A50 passes on both suppliers, and the header box does not move.
  {
    const probes: string[] = [];
    const json = JSON.parse(asked.skeletonText) as { skeleton: Record<string, unknown>; skins: Array<{ name: string; attachments: Record<string, Record<string, Record<string, unknown>>> }> };
    const emitted = json.skins.find((k) => k.name === 'default')?.attachments.stage?.stage;
    if (emitted?.type !== 'boundingbox' || JSON.stringify(emitted.vertices) !== JSON.stringify(corners)) probes.push(`the emitted box is ${JSON.stringify(emitted)}, not a boundingbox over the stage's corners ${JSON.stringify(corners)}`);
    const posable = posableFromText(asked.skeletonText, asked.atlasText, askDirs.outDir);
    const slot = posable.data.findSlot('stage');
    const loaded = slot === null ? null : posable.data.defaultSkin?.getAttachment(slot.index, 'stage');
    if (!(loaded instanceof BoundingBoxAttachment) || [...loaded.vertices].join(',') !== corners.join(',')) {
      probes.push(`spine-core returned ${loaded === null || loaded === undefined ? 'nothing' : loaded.constructor.name} for slot "stage" attachment "stage"${loaded instanceof BoundingBoxAttachment ? ` holding [${[...loaded.vertices].join(', ')}]` : ''}`);
    }
    const spineLines = linesOfCode(runtimeGate(asked, asked.skeletonText, askedDoc, askDirs.outDir), CODE);
    const modelLines = linesOfCode(modelGate(askedDoc, askDirs.outDir), CODE);
    if (JSON.stringify(spineLines) !== JSON.stringify([`  PASS  ${CODE}`]) || JSON.stringify(modelLines) !== JSON.stringify(spineLines)) probes.push(`A50 printed ${JSON.stringify(spineLines)} through spine-core and ${JSON.stringify(modelLines)} on the model side`);
    const head = (text: string): string => JSON.stringify((JSON.parse(text) as { skeleton: unknown }).skeleton);
    if (head(asked.skeletonText) !== head(plain.skeletonText)) probes.push(`the header with the box is ${head(asked.skeletonText)} and without it ${head(plain.skeletonText)}`);
    const held = probes.length === 0;
    sayHere(
      'PG06_A_STAGE_BOX_IS_WRITTEN_FROM_THE_STAGE_RETURNED_BY_NAME_AND_PASSES_A50_ON_BOTH_SUPPLIERS',
      held,
      probeDetail(held, probes, `a ${stage?.width}x${stage?.height} stage: the box [${corners.join(', ')}] emitted and loaded back by slot and name, A50 PASS on both suppliers, the header ${head(asked.skeletonText)} identical with and without it`),
      'issue #1168: a consumer that ships the Spine files alone reads the stage there; a box nobody reads back, or one that moves the header the format defines, is not that',
    );
  }

  // PG07 — the mutant: the box moved, on each supplier's own source, fires A50 by name; the bone moved at setup fires the pose clause.
  {
    const probes: string[] = [];
    const said: string[] = [];
    const moveVertex = (json: { skins: Array<{ name: string; attachments: Record<string, Record<string, { vertices: number[] }>> }> }): void => {
      const box = json.skins.find((k) => k.name === 'default')?.attachments.stage?.stage;
      if (box !== undefined) box.vertices[2] += 1;
    };
    const skeletonMoved = JSON.parse(asked.skeletonText) as Parameters<typeof moveVertex>[0];
    moveVertex(skeletonMoved);
    // The twin: the same vertex moved in the document's own record, which the model side reads in place of the Spine text.
    const moveRecord = (doc: Record<string, unknown>): void => {
      const record = (doc as { skins: Array<{ name: string; attachments: Record<string, Record<string, { vertices: { xy: number[] } }>> }> }).skins.find((k) => k.name === 'default')?.attachments.stage?.stage;
      if (record !== undefined) record.vertices.xy[2] += 1;
    };
    const docMoved = JSON.parse(askedDoc) as Record<string, unknown>;
    moveRecord(docMoved);
    const spineMoved = linesOfCode(runtimeGate(asked, JSON.stringify(skeletonMoved), askedDoc, askDirs.outDir, { forge: moveRecord }), CODE);
    const modelMoved = linesOfCode(modelGate(`${JSON.stringify(docMoved, null, 2)}\n`, askDirs.outDir), CODE);
    if (!spineMoved.some((l) => l.startsWith(`  FAIL  ${CODE}`) && l.includes('vertex 1 is stored as'))) probes.push(`the box's second vertex one unit right came back ${JSON.stringify(spineMoved)} through spine-core`);
    if (JSON.stringify(modelMoved) !== JSON.stringify(spineMoved)) probes.push(`the same plant on the model's own document printed ${JSON.stringify(modelMoved)}`);
    said.push(spineMoved[0] ?? '(no line)');
    // The bone moved at setup: the stored corners still the stage, the posed box not.
    const skeletonShifted = JSON.parse(asked.skeletonText) as { bones: Array<Record<string, unknown>> };
    skeletonShifted.bones[0].x = 1;
    const shiftRoot = (doc: Record<string, unknown>): void => void ((doc as { bones: Array<Record<string, unknown>> }).bones[0].x = 1);
    const docShifted = JSON.parse(askedDoc) as Record<string, unknown>;
    shiftRoot(docShifted);
    const spineShifted = linesOfCode(runtimeGate(asked, JSON.stringify(skeletonShifted), askedDoc, askDirs.outDir, { forge: shiftRoot }), CODE);
    const modelShifted = linesOfCode(modelGate(`${JSON.stringify(docShifted, null, 2)}\n`, askDirs.outDir), CODE);
    if (!spineShifted.some((l) => l.startsWith(`  FAIL  ${CODE}`) && l.includes('at the setup pose'))) probes.push(`the root moved one unit at setup came back ${JSON.stringify(spineShifted)} through spine-core`);
    if (JSON.stringify(modelShifted) !== JSON.stringify(spineShifted)) probes.push(`the same plant on the model's own document printed ${JSON.stringify(modelShifted)}`);
    said.push(spineShifted[0] ?? '(no line)');
    const held = probes.length === 0;
    sayHere(
      'PG07_A_STAGE_BOX_MOVED_OR_POSED_ELSEWHERE_FAILS_A50_BY_NAME_ON_BOTH_SUPPLIERS',
      held,
      probeDetail(held, probes, said.map((l) => l.trim().slice(0, 220)).join(' | ')),
      'a gate nobody has seen fail is not a gate: the box is held to the stage on the data a consumer reads and on the pose it reads at setup, and both suppliers name the same vertex',
    );
  }

  // PG08 — a rig that does not ask: SKIP, never a pass, on both suppliers and with no document at all.
  {
    const lines = [
      linesOfCode(runtimeGate(plain, plain.skeletonText, plainDoc, plainDirs.outDir), CODE),
      linesOfCode(modelGate(plainDoc, plainDirs.outDir), CODE),
      linesOfCode(runtimeGate(asked, asked.skeletonText, undefined, askDirs.outDir), CODE),
    ];
    const want = `  SKIP  ${CODE}: ${SKIP_NO_STAGE_BOX}`;
    const off = lines.filter((l) => JSON.stringify(l) !== JSON.stringify([want]));
    sayHere(
      'PG08_A_RIG_THAT_ASKS_FOR_NO_STAGE_BOX_SKIPS_A50_NEVER_PASSES',
      off.length === 0,
      off.length === 0 ? `the rig without the field, on both suppliers, and the box's own skeleton with no document: ${want.trim().slice(0, 120)}…` : `printed ${JSON.stringify(lines)}`,
      'an assertion with nothing to measure reports SKIP: a rig that does not ask is unmeasured, not certified',
    );
  }

  // PG09 — every refusal names the field, before any slot is built.
  {
    const cases: Array<[string, ProbeDirs, string]> = [
      ['a slot the rig does not declare', writeStageBoxProbe(true, (rig) => void (rig.skeleton.stageBox = { slot: 'nowhere', attachment: 'stage' })), 'slot "nowhere" is not one the rig declares'],
      ['a slot on a bone below the root', writeStageBoxProbe(true, (rig) => void (rig.slots[2].bone = 'block')), 'which is not the root'],
      ['a root that states a setup transform', writeStageBoxProbe(true, (rig) => void (rig.bones[0].rotation = 90)), 'states a setup transform (rotation 90)'],
      ['a slot something else fills', writeStageBoxProbe(true, (rig) => void (rig.skeleton.stageBox = { slot: 'marker', attachment: 'stage' })), 'is also filled by'],
      ['no attachment name', writeStageBoxProbe(true, (rig) => void (rig.skeleton.stageBox = { slot: 'stage' })), 'states no "attachment"'],
      ['a stage declared absent', writeStageBoxProbe(true, (rig) => void Object.assign(rig.skeleton, { width: null, height: null })), 'declares no stage (width: null, height: null) — a box around nothing'],
    ];
    const missed: string[] = [];
    const named: string[] = [];
    for (const [label, dirs, expected] of cases) {
      const message = refusal(dirs, POLYGON_MOTION);
      if (message === null || !message.includes(expected) || !message.includes('stageBox')) missed.push(`${label}: ${message === null ? 'the compile went through' : `refused with: ${message.slice(0, 200)}`}`);
      else named.push(label);
    }
    sayHere(
      'PG09_A_STAGE_BOX_BUILD_COULD_NOT_HOLD_IS_REFUSED_NAMING_THE_FIELD',
      missed.length === 0,
      probeDetail(missed.length === 0, missed, `${named.length} refusal(s), each naming skeleton.stageBox: ${named.join('; ')}`),
      'the compiler never invents a value: a box on a moving bone, in a shared slot or around no stage would be a number nobody can reason about',
    );
  }
}

/** The tilt the probe face is painted at, in degrees counter-clockwise (Spine world). */
const AXES_TILT = 30;

/** The tolerance the probe declares, in degrees. */
const AXES_TOLERANCE = 5;

/** The code every case below reads. */
const A51 = 'A51_BONES_LIE_ALONG_THEIR_DECLARED_AXIS';

/** The probe's declaration, with `over` merged into its one entry. */
function axesEntry(over: Record<string, unknown> = {}): Array<Record<string, unknown>> {
  return [{ name: 'face', through: ['eye_r', 'eye_l'], bones: ['eye_r', 'eye_l', 'brow_l', 'mouth'], tolerance: AXES_TOLERANCE, ...over }];
}

/**
 * The probe face. `rotated` true: a `head` bone carries the tilt and the face
 * bones sit on it at rotation 0, so every one of them lies along the eye line —
 * the fixed rig. `rotated` false: the head is level and the face bones are
 * placed along the tilted line at rotation 0 — the shape the card measured,
 * the page's axes on a tilted face. `edit` changes the bones after they are
 * built; `axes` is the declaration (`null` declares none).
 */
function writeAxesProbe(rotated: boolean, edit: (bones: Array<Record<string, unknown>>) => void = () => {}, axes: unknown[] | null = axesEntry()): ProbeDirs {
  // Each face bone's place on the face: along the eye line, and across it.
  const parts: Array<[string, number, number]> = [['eye_r', -10, 0], ['eye_l', 10, 0], ['brow_l', 10, 8], ['mouth', 0, -12]];
  const rad = (AXES_TILT * Math.PI) / 180;
  const bones: Array<Record<string, unknown>> = [{ name: 'root' }, { name: 'block', parent: 'root', x: 0, y: 0, length: 12 }, { name: 'head', parent: 'root', ...(rotated ? { rotation: AXES_TILT } : {}) }];
  for (const [name, u, v] of parts) {
    const [x, y] = rotated ? [u, v] : [u * Math.cos(rad) - v * Math.sin(rad), u * Math.sin(rad) + v * Math.cos(rad)];
    bones.push({ name, parent: 'head', x, y });
  }
  edit(bones);
  return writeProbeRig({ name: 'axes_probe', bones, ...(axes === null ? {} : { invariants: { axes } }) });
}

const AXES_MOTION = { spec: 'rigc-motion/1', archetype: 'axes_probe', cut: 'axes_probe', easings: {}, animations: {} };

/** AX01..AX06 (issue #1351), reported through the polygon suite's own `say`, which counts them. */
function runAxesCases(sayHere: (name: string, ok: boolean, detail: string, why: string) => void): void {
  const build = (dirs: ProbeDirs): CompileResult => {
    const motionPath = join(dirs.dir, 'probe.motion.json');
    writeFileSync(motionPath, `${JSON.stringify(AXES_MOTION, null, 2)}\n`);
    return compile({ rigPath: dirs.rigPath, motionPath, outDir: dirs.outDir, imagesDir: dirs.dir });
  };
  // The default profile, on purpose: the rule is validity, so a declaration is read where an author builds without a flag.
  const gate = (built: CompileResult, outDir: string, withRig: boolean): ValidateReport =>
    validate({
      skeletonText: built.skeletonText,
      atlasText: built.atlasText,
      atlasDir: outDir,
      declaredDurations: built.declaredDurations,
      ...(withRig ? { rig: built.rig, modelText: modelDocument(built.model, built.skeletonText, built.atlasText) } : {}),
      profile: 'spine',
    });
  /** Both suppliers' lines of A51 on one build. */
  const both = (dirs: ProbeDirs): { spine: string[]; model: string[]; built: CompileResult; outDir: string } => {
    const built = build(dirs);
    const model = linesOfCode(validateModel({ modelText: modelDocument(built.model, built.skeletonText, built.atlasText), atlasDir: dirs.outDir, profile: 'spine' }), A51);
    return { spine: linesOfCode(gate(built, dirs.outDir, true), A51), model, built, outDir: dirs.outDir };
  };
  /** The degrees a FAIL line prints a bone off the line by, or null. */
  const offOf = (line: string, bone: string): number | null => {
    const m = new RegExp(`bone "${bone}" world x axis at -?[0-9.]+°, ([0-9.]+)° off`).exec(line);
    return m === null ? null : Number(m[1]);
  };
  const turnBone = (name: string, rotation: number) => (bones: Array<Record<string, unknown>>): void => {
    const bone = bones.find((b) => b.name === name);
    if (bone !== undefined) bone.rotation = rotation;
  };
  const pass = [`  PASS  ${A51}`];

  // AX01 — the fixed face: every declared bone on the eye line, PASS on both suppliers under the default profile; and a turned bone lies along it too.
  {
    const probes: string[] = [];
    const fixed = both(writeAxesProbe(true));
    if (JSON.stringify(fixed.spine) !== JSON.stringify(pass)) probes.push(`the face rotated onto its eye line printed ${JSON.stringify(fixed.spine)} through spine-core`);
    if (JSON.stringify(fixed.model) !== JSON.stringify(fixed.spine)) probes.push(`the model side printed ${JSON.stringify(fixed.model)}`);
    // The brow turned end for end: its x axis points the other way along the same line.
    const turned = both(writeAxesProbe(true, turnBone('brow_l', 180)));
    if (JSON.stringify(turned.spine) !== JSON.stringify(pass)) probes.push(`the brow turned 180° printed ${JSON.stringify(turned.spine)}; a line has no direction`);
    if (JSON.stringify(turned.model) !== JSON.stringify(turned.spine)) probes.push(`the model side printed ${JSON.stringify(turned.model)} on the turned brow`);
    const held = probes.length === 0;
    sayHere(
      'AX01_A_FACE_ROTATED_ONTO_ITS_EYE_LINE_PASSES_A51_ON_BOTH_SUPPLIERS_AND_A_TURNED_BONE_LIES_ALONG_IT',
      held,
      probeDetail(held, probes, `a face tilted ${AXES_TILT}° with its bones on the head: ${fixed.spine[0]?.trim()} on both suppliers under profile spine; the brow turned 180° PASS too`),
      "issue #1351: the positive control — a rig whose bones carry the face's axis is green, and \"along a line\" admits either direction",
    );
  }

  // AX02 — the card's defect: the face tilted, its bones at the page's rotation 0 — FAIL for every held bone, by name, on both suppliers.
  {
    const probes: string[] = [];
    const page = both(writeAxesProbe(false));
    const fails = page.spine.filter((l) => l.startsWith(`  FAIL  ${A51}`));
    for (const bone of ['eye_r', 'eye_l', 'brow_l', 'mouth']) {
      const line = fails.find((l) => l.includes(`bone "${bone}"`));
      const off = line === undefined ? null : offOf(line, bone);
      if (off === null || Math.abs(off - AXES_TILT) > 1e-3) probes.push(`bone "${bone}": ${line === undefined ? 'no FAIL line' : `off ${off} on ${line.trim()}, not ${AXES_TILT}`}`);
    }
    if (JSON.stringify(page.model) !== JSON.stringify(page.spine)) probes.push(`the model side printed ${JSON.stringify(page.model)} against spine-core's ${JSON.stringify(page.spine)}`);
    const held = probes.length === 0;
    sayHere(
      'AX02_A_TILTED_FACE_WITH_ITS_BONES_AT_THE_PAGES_ROTATION_FAILS_A51_FOR_EACH_BONE_BY_NAME',
      held,
      probeDetail(held, probes, `${fails.length} FAIL line(s), each ${AXES_TILT}° off, identical on both suppliers: ${fails[0]?.trim().slice(0, 260)}`),
      "issue #1351: the trailer rig's eye line sat 23.7° off the page with five face bones at rotation 0, and a blink squashed the eyes along the page — green on every other rule",
    );
  }

  // AX03 — the mutant and its near miss: one declared bone turned tolerance + 1° off fires, by name; tolerance − 1° passes.
  {
    const probes: string[] = [];
    const over = both(writeAxesProbe(true, turnBone('brow_l', AXES_TOLERANCE + 1)));
    const under = both(writeAxesProbe(true, turnBone('brow_l', AXES_TOLERANCE - 1)));
    const fail = over.spine.find((l) => l.startsWith(`  FAIL  ${A51}`)) ?? '';
    const off = offOf(fail, 'brow_l');
    if (over.spine.length !== 1 || off === null || Math.abs(off - (AXES_TOLERANCE + 1)) > 1e-3 || !fail.includes(`tolerance ${AXES_TOLERANCE}°`) || !fail.includes('axis "face" (through "eye_r"→"eye_l"')) {
      probes.push(`the brow turned ${AXES_TOLERANCE + 1}° printed ${JSON.stringify(over.spine)}`);
    }
    if (JSON.stringify(over.model) !== JSON.stringify(over.spine)) probes.push(`the model side printed ${JSON.stringify(over.model)} on the turned brow`);
    if (JSON.stringify(under.spine) !== JSON.stringify(pass) || JSON.stringify(under.model) !== JSON.stringify(under.spine)) {
      probes.push(`the brow turned ${AXES_TOLERANCE - 1}° printed ${JSON.stringify(under.spine)} through spine-core and ${JSON.stringify(under.model)} on the model side`);
    }
    const held = probes.length === 0;
    sayHere(
      'AX03_ONE_BONE_TURNED_PAST_THE_TOLERANCE_FAILS_A51_BY_NAME_AND_ONE_DEGREE_INSIDE_IT_PASSES',
      held,
      probeDetail(held, probes, `${fail.trim()} | turned ${AXES_TOLERANCE - 1}°: ${under.spine[0]?.trim()} — both suppliers alike`),
      'a gate nobody has seen fail is not a gate, and one that fails a bone inside its tolerance refuses correct work',
    );
  }

  // AX04 — two `through` bones on one world origin: no line, refused by the gate by the entry's name (the parser does not pose).
  {
    const probes: string[] = [];
    // The left eye put on the right eye's place: the spec names two bones, the setup pose places them at one point.
    const shared = both(writeAxesProbe(true, (bones) => {
      const right = bones.find((b) => b.name === 'eye_r');
      const left = bones.find((b) => b.name === 'eye_l');
      if (right !== undefined && left !== undefined) Object.assign(left, { x: right.x, y: right.y });
    }));
    const line = shared.spine[0] ?? '';
    if (shared.spine.length !== 1 || !line.startsWith(`  FAIL  ${A51}: axis "face": "eye_r" and "eye_l" share the world origin`) || !line.includes('draw no line')) {
      probes.push(`two eyes at one origin printed ${JSON.stringify(shared.spine)}`);
    }
    if (JSON.stringify(shared.model) !== JSON.stringify(shared.spine)) probes.push(`the model side printed ${JSON.stringify(shared.model)}`);
    const held = probes.length === 0;
    sayHere(
      'AX04_TWO_THROUGH_BONES_AT_ONE_WORLD_ORIGIN_FAIL_A51_NAMING_THE_ENTRY',
      held,
      probeDetail(held, probes, line.trim()),
      'a line through one point has no direction, and an angle read off it would be atan2(0, 0) = 0 — a measurement of nothing that prints like one',
    );
  }

  // AX05 — nothing declared: SKIP, never a pass, on both suppliers; and with no rig at all.
  {
    const plain = both(writeAxesProbe(false, () => {}, null));
    const bare = linesOfCode(gate(plain.built, plain.outDir, false), A51);
    const want = [`  SKIP  ${A51}: the rig "axes_probe" declares no axes (invariants.axes)`];
    const wantBare = [`  SKIP  ${A51}: no rig info (validating a bare directory)`];
    const ok = JSON.stringify(plain.spine) === JSON.stringify(want) && JSON.stringify(plain.model) === JSON.stringify(want) && JSON.stringify(bare) === JSON.stringify(wantBare);
    sayHere(
      'AX05_A_RIG_THAT_DECLARES_NO_AXES_SKIPS_A51_NEVER_PASSES',
      ok,
      ok ? `${want[0].trim()} on both suppliers — the tilted face, undeclared; with no rig: ${wantBare[0].trim()}` : `printed ${JSON.stringify([plain.spine, plain.model, bare])}`,
      'an assertion with nothing to measure reports SKIP: the tilted face undeclared is unmeasured, not certified',
    );
  }

  // AX06 — every refusal names the field, before anything is built.
  {
    const without = (key: string): unknown[] => axesEntry().map((e) => Object.fromEntries(Object.entries(e).filter(([k]) => k !== key)));
    const cases: Array<[string, unknown[], string]> = [
      ['an unknown bone in through', axesEntry({ through: ['eye_r', 'nose'] }), 'through[1] names bone "nose", which this rig does not declare'],
      ['an unknown bone in bones', axesEntry({ bones: ['eye_r', 'chin'] }), 'bones[1] names bone "chin", which this rig does not declare'],
      ['through naming one bone twice', axesEntry({ through: ['eye_r', 'eye_r'] }), '"through" names bone "eye_r" twice'],
      ['through of three bones', axesEntry({ through: ['eye_r', 'eye_l', 'mouth'] }), '"through" is ["eye_r","eye_l","mouth"], expected two bone names'],
      ['a repeated entry name', [...axesEntry(), ...axesEntry({ bones: ['mouth'] })], 'invariants.axes names "face" twice'],
      ['no tolerance', without('tolerance'), '"tolerance" is absent; it must be a number of degrees above 0 and below 90'],
      ['a tolerance of 0', axesEntry({ tolerance: 0 }), '"tolerance" is 0; it must be a number of degrees above 0 and below 90'],
      ['a tolerance of 90', axesEntry({ tolerance: 90 }), '"tolerance" is 90; it must be a number of degrees above 0 and below 90'],
      ['no name', without('name'), 'invariants.axes[0] needs a "name"'],
      ['no bones', axesEntry({ bones: [] }), '"bones" is [], expected a non-empty array of bone names'],
    ];
    const missed: string[] = [];
    const named: string[] = [];
    for (const [label, axes, expected] of cases) {
      const message = refusal(writeAxesProbe(true, () => {}, axes), AXES_MOTION);
      if (message === null || !message.includes(expected) || !message.includes('invariants.axes')) missed.push(`${label}: ${message === null ? 'the compile went through' : `refused with: ${message.slice(0, 240)}`}`);
      else named.push(label);
    }
    sayHere(
      'AX06_AN_AXIS_DECLARATION_THAT_COULD_HOLD_NOTHING_IS_REFUSED_NAMING_THE_FIELD',
      missed.length === 0,
      probeDetail(missed.length === 0, missed, `${named.length} refusal(s), each naming invariants.axes: ${named.join('; ')}`),
      'the compiler never invents a value, and a name that resolves to nothing is held to nothing while reading like it was',
    );
  }
}

export { runPolygonSuite };
