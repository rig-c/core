import { writeAlphaClipFixture, ALPHA_CLIP_FIXTURE, alphaClipInputs, apertureDepthLevel } from '../../../fixtures/alpha_clip.ts';
import { harnessTemp } from '../../support/harness-temp.ts';
import { gateTextsOf } from '../../support/model-probes.ts';
import { reportCase } from '../../support/report.ts';
import { ROOT } from '../../support/root.ts';
import { validate } from '../../support/supplier-journal.ts';
import { poseAtSample } from '../../support/timeline-pose-probes.ts';
import { refuseClipCrossing, clipCarriers, refuseClipDegeneracy } from '../../../src/alpha_clip.ts';
import { compile, CompileError } from '../../../src/compile.ts';
import { segmentsMeet as meshSegmentsMeet } from '../../../src/mesh.ts';
import { uvCarriers } from '../../../src/meshcompare.ts';
import { modelDocument } from '../../../src/model.ts';
import { type RigSpec, type RigClippingAttachment, splitRigSkin, type RigAlphaClip } from '../../../src/rig.ts';
import type { MotionSpec } from '../../../src/types.ts';
import { buildAlphaClipProof, proveAlphaClipBuild, clipRoundingWorld, ALPHA_CLIP_BOUNDS } from '../../../tools/alpha_clip_proof.ts';
import { Plate, readPlate } from '../../../tools/plate.ts';
import { SkeletonJson, AtlasAttachmentLoader, TextureAtlas, MeshAttachment, ClippingAttachment } from '@esotericsoftware/spine-core';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

/** Alpha source compiler controls; the actual editor trip remains a separate prerequisite. */
export function runAlphaClipSuite(): number {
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
    const source = table.aperture.aperture as import('../../../src/rig.ts').RigMeshAttachment;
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
    const source = splitRigSkin(input.rig.skins!.default, 'fixture').attachments.aperture.aperture as import('../../../src/rig.ts').RigMeshAttachment;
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
    const source = splitRigSkin(input.rig.skins!.default, 'fixture').attachments.aperture.aperture as import('../../../src/rig.ts').RigMeshAttachment;
    const xy = source.vertices!;
    delete source.vertices;
    source.weights = Array.from({ length: xy.length / 2 }, (_, v) =>
      [0.5, 0.5].map((weight) => ({ bone: 'head', x: xy[2 * v], y: xy[2 * v + 1], weight })));
    source.depth = { image: 'depth.png', near: 'white', zScale: ALPHA_CLIP_FIXTURE.depthScale };
    for (const animation of Object.values(input.motion.animations)) {
      const keys: import('../../../src/types.ts').MotionDeformKey[] = [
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
