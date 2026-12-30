import { FORGED_SPINE_SHA256 } from '../../support/model-document-forgery.ts';
import { probeDetail } from '../../support/report.ts';
import { coreRefusal } from '../../support/model-probes.ts';
import { seededRandom } from '../../support/seeded-draws.ts';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  AnimationState,
  AnimationStateData,
  MeshAttachment,
  Physics,
  RegionAttachment,
  Skeleton,
} from '@esotericsoftware/spine-core';
import { UNSTATED_REFERENCE_SCALE } from '../../../src/emit_spine.ts';
import { MODEL_DOCUMENT_FILE, type ModelVertices } from '../../../src/model.ts';
import {
  compareDumps,
  dumpSkeleton,
  dumpText,
  loadOracleData,
  type OracleOptions,
  asOracleDocument,
  coreDump,
  OracleInputError,
  type OracleDocument,
  ORACLE_RAW_SPEC,
  ulpDistance,
} from '../../../tools/pose_oracle.ts';
import {
  CoreInputError,
  readModel,
  type CorePlant,
  underSkin,
  CORE_INHERIT_MODES as CORE_INHERIT_MODES_ALL,
} from '../../../src/core/index.ts';
import { type RegionPoser } from '../../../src/core/vertices.ts';
import { GATE_BLOCKS, gateBuilt, rawCensusLines } from '../../../tools/core_gate.ts';
import {
  bezierPolyline,
  BONE_TIMELINE_KINDS,
  channelAt,
  keyIndexAt,
  SLOT_TIMELINE_KINDS,
  type TimelinePlant,
} from '../../../src/core/animation.ts';
import {
  DEFORM_CURVE_END,
  deformAt,
  heldArray,
  SEQUENCE_MODES as CORE_SEQUENCE_MODES,
  sequenceFrameAt,
  type CoreDeformKey,
  blendDeform,
  setupArray,
  type DeformBlender,
} from '../../../src/core/deform.ts';
import { drawOrderAt } from '../../../src/core/draw_order.ts';
import { modeMatrix, worldTransforms, type CoreInheritMode } from '../../../src/core/world.ts';
import {
  TRANSFORM_PROPERTIES,
  type CoreConstraintRecord,
  type CoreTransformRecord,
  type SolverRules,
} from '../../../src/core/constraints.ts';
import { poseRawAnimation, poseRawSetup, type RawPose } from '../../../src/core/raw.ts';
import { type runCc } from './cc.ts';
import { type Obj, type StepAnim, type RAtt, type SliderAnim, type Keyed, type PathAttachmentSpec, type CoreContext } from './context.ts';
import { type runCoSetup } from './co-setup.ts';
import { type runCk } from './ck.ts';
import { type runCd } from './cd.ts';
import { type runClAfterCorpus } from './cl.ts';
import { type runCcUnposed } from './cc-unposed.ts';
import { type runCq } from './cq.ts';
import { type runCp } from './cp.ts';

export function runCr(
  { ONE_SAMPLE, constraintCompare, ikOneProbe, ikTwoProbe, readBackProbe, orderProbe, transformProbe, within, constraintPair, skewed, pickOf, MODES5, amplify, probeModels }: ReturnType<typeof runCc>,
  { parent, say, built, examplesHole, free, unit }: CoreContext,
  { modelOf, UNTRIMMED4, probeSkeleton, probeAtlas, ONE, probeModelText, atlasOf }: ReturnType<typeof runCoSetup>,
  { someComponents, settingValue, stepPair, stepOptions, STEP_DTS, stepCompare, ckModels, plantedRecord, oneStepProbe }: ReturnType<typeof runCk>,
  { dec5, FORTY_IRR, remainderPair, remainderCompare, blocksSkipped, randomMesh, randomDeformKeys, deformLengthOf, cdModels }: ReturnType<typeof runCd>,
  { DENSE, GRID9 }: ReturnType<typeof runClAfterCorpus>,
  { localReaders }: ReturnType<typeof runCcUnposed>,
  { sliderSpine, sliderCompare, posedSkips, hexOf, sliderPair, cqModels, SIX_IRR }: ReturnType<typeof runCq>,
  { WALK_POINTS, walkPair, pathLengthsOf, mix32, pathPair, pathProbe, pathProbeModels, pathPoints }: ReturnType<typeof runCp>,
) {

  // ===========================================================================
  // The raw entry (issue #966, step 3b of issue #380): full doubles, no grid.
  // The populations above re-run through `dump --raw` on both dumpers and
  // compared in ulps at tolerance 0 — the reading the render consumes — and
  // the raw walk (`src/core/raw.ts`) held against spine-core running the two
  // consumers' own recipes.
  // ===========================================================================
  const RAW_ONE: OracleOptions = { ...ONE_SAMPLE, raw: true };
  /** A population compared raw: how many read bit-exact, and the misses `explained` does not account for, the first three named. */
  const rawPopulation = (n: number, seed: number, make: (rnd: () => number) => { spine: string; model: string }, explained: (model: string) => boolean = () => false, options: OracleOptions = RAW_ONE, plant: CorePlant = {}): { exact: number; explainedMisses: number; unexplained: string[] } => {
    const rnd = seededRandom(seed);
    let exact = 0;
    let explainedMisses = 0;
    const unexplained: string[] = [];
    for (let i = 0; i < n; i++) {
      const pair = make(rnd);
      const c = constraintCompare(pair, options, plant);
      if (c.identical) exact++;
      else if (explained(pair.model)) explainedMisses++;
      else if (unexplained.length < 3) unexplained.push(`probe ${i}: ${c.first}`);
    }
    return { exact, explainedMisses, unexplained };
  };

  // --- CR01: every constraint population reads bit-exact through --raw, or misses only inside a HOLE named by its construct --
  if (parent) {
    const probes: string[] = [];
    const read: string[] = [];
    // The read-back, update-order and transform populations carried two HOLEs until issue #966's second cut (localFromWorld, an additive world-space shearY); both are closed (CW01–CW04), so every probe of every population must now read exact.
    const exactRuns: Array<[string, number, number, (rnd: () => number) => { spine: string; model: string }]> = [
      ['one-bone ik', 600, 9381, ikOneProbe], ['two-bone ik', 1200, 9382, ikTwoProbe],
      ['read back', 400, 9386, readBackProbe], ['update order', 400, 9385, orderProbe], ['transform', 900, 9387, transformProbe],
    ];
    for (const [label, n, seed, make] of exactRuns) {
      const r = rawPopulation(n, seed, make);
      read.push(`${label} ${r.exact} of ${n}`);
      if (r.exact !== n) probes.push(`${label}: ${r.exact} of ${n} bit-exact — ${r.unexplained.join(' | ')}`);
    }
    const ok = probes.length === 0;
    say(
      'CR01_EVERY_CONSTRAINT_POPULATION_READS_BIT_EXACT_THROUGH_THE_RAW_DUMP_OR_MISSES_INSIDE_A_NAMED_HOLE',
      ok,
      probeDetail(ok, probes, `the CC controls' populations and seeds, both dumpers under --raw, compared in ulps at tolerance 0: ${read.join(', ')} — no HOLE left to miss inside`),
      'issue #966: the grid hid last-bit gaps the render reads, and the raw comparison is where an operation order is decided; the two HOLEs this control named by construct (localFromWorld on 236 of 400 read-back and 11 of 400 update-order probes, an additive world-space shearY on 35 of 900 transform probes) closed in the second cut, so a miss anywhere is now red',
    );
  }

  // --- CR02: every inherit mode reads bit-exact under a 1e9 amplifier, and each rejected operation order is named --
  if (parent) {
    const probes: string[] = [];
    const modeProbe = (mode: string) => (rnd: () => number): { spine: string; model: string } => {
      const R = within(rnd);
      const p: Obj = { name: 'p', parent: 'root', x: R(-30, 30), y: R(-30, 30), rotation: R(-180, 180) };
      const b: Obj = { name: 'b', parent: 'p', x: R(-40, 40), y: R(-40, 40), rotation: R(-180, 180), inherit: mode };
      return constraintPair([{ name: 'root' }, rnd() < 0.5 ? skewed(rnd, p) : p, rnd() < 0.5 ? skewed(rnd, b) : b, { name: 'b_ax', parent: 'b', x: 1e9 }, { name: 'b_ay', parent: 'b', y: 1e9 }], []);
    };
    const RAD = 3.1415927 / 180;
    /** The orders issue #966 rejected, each planted in a copy of the mode computation. */
    const rejected: Array<[string, CoreInheritMode, (parent: { a: number; b: number; c: number; d: number }, bone: { rotation?: number; shearX?: number; shearY?: number; scaleX?: number; scaleY?: number }) => [number, number, number, number]]> = [
      ['the parent angle divided by pi/180', 'noRotationOrReflection', (p, bone) => {
        const k = Math.abs(p.a * p.d - p.b * p.c) / (p.a * p.a + p.c * p.c);
        const r = (bone.rotation ?? 0) - Math.atan2(p.c, p.a) / RAD;
        const x = (r + (bone.shearX ?? 0)) * RAD;
        const y = (r + (bone.shearY ?? 0) + 90) * RAD;
        const l = [Math.cos(x) * (bone.scaleX ?? 1), Math.cos(y) * (bone.scaleY ?? 1), Math.sin(x) * (bone.scaleX ?? 1), Math.sin(y) * (bone.scaleY ?? 1)];
        const cv = [p.a, -p.c * k, p.c, p.a * k];
        return [cv[0] * l[0] + cv[1] * l[2], cv[0] * l[1] + cv[1] * l[3], cv[2] * l[0] + cv[3] * l[2], cv[2] * l[1] + cv[3] * l[3]];
      }],
      ['the right angle added before the shear', 'noRotationOrReflection', (p, bone) => {
        const k = Math.abs(p.a * p.d - p.b * p.c) / (p.a * p.a + p.c * p.c);
        const r = (bone.rotation ?? 0) - Math.atan2(p.c, p.a) * (180 / 3.1415927);
        const x = (r + (bone.shearX ?? 0)) * RAD;
        const y = (r + 90 + (bone.shearY ?? 0)) * RAD;
        const l = [Math.cos(x) * (bone.scaleX ?? 1), Math.cos(y) * (bone.scaleY ?? 1), Math.sin(x) * (bone.scaleX ?? 1), Math.sin(y) * (bone.scaleY ?? 1)];
        const cv = [p.a, -p.c * k, p.c, p.a * k];
        return [cv[0] * l[0] + cv[1] * l[2], cv[0] * l[1] + cv[1] * l[3], cv[2] * l[0] + cv[3] * l[2], cv[2] * l[1] + cv[3] * l[3]];
      }],
      ['the direction divided by its length', 'noScale', (p, bone) => {
        const r = (bone.rotation ?? 0) * RAD;
        let ux = p.a * Math.cos(r) + p.b * Math.sin(r);
        let uy = p.c * Math.cos(r) + p.d * Math.sin(r);
        const length = Math.sqrt(ux * ux + uy * uy);
        ux /= length;
        uy /= length;
        const flip = p.a * p.d - p.b * p.c < 0 ? -1 : 1;
        const x = (bone.shearX ?? 0) * RAD;
        const y = (90 + (bone.shearY ?? 0)) * RAD;
        const l = [Math.cos(x) * (bone.scaleX ?? 1), Math.cos(y) * (bone.scaleY ?? 1), Math.sin(x) * (bone.scaleX ?? 1), Math.sin(y) * (bone.scaleY ?? 1)];
        const t = [ux, -uy * flip, uy, ux * flip];
        return [t[0] * l[0] + t[1] * l[2], t[0] * l[1] + t[1] * l[3], t[2] * l[0] + t[3] * l[2], t[2] * l[1] + t[3] * l[3]];
      }],
    ];
    const read: string[] = [];
    CORE_INHERIT_MODES_ALL.forEach((mode, i) => {
      const r = rawPopulation(300, 96601 + i, modeProbe(mode));
      read.push(`${mode} ${r.exact} of 300`);
      if (r.exact !== 300) probes.push(`${mode}: ${r.exact} of 300 bit-exact — ${r.unexplained.join(' | ')}`);
    });
    const reds: string[] = [];
    for (const [label, mode, order] of rejected) {
      const plant: CorePlant = { evaluate: (bones, active) => worldTransforms(bones, active, (m, parent, bone) => (m === mode ? order(parent, bone) : modeMatrix(m, parent, bone))) };
      const own = rawPopulation(300, 96601 + CORE_INHERIT_MODES_ALL.indexOf(mode), modeProbe(mode), () => false, RAW_ONE, plant);
      const other = rawPopulation(100, 96611, modeProbe('normal'), () => false, RAW_ONE, plant);
      reds.push(`${label} ${300 - own.exact} of 300 red`);
      if (own.exact === 300) probes.push(`${label}, planted: every ${mode} probe still bit-exact`);
      if (other.exact !== 100) probes.push(`${label}, planted: ${100 - other.exact} normal probe(s) red, which it does not reach`);
    }
    const ok = probes.length === 0;
    say(
      'CR02_EVERY_INHERIT_MODE_READS_BIT_EXACT_UNDER_A_1E9_AMPLIFIER_AND_EACH_REJECTED_ORDER_IS_NAMED',
      ok,
      probeDetail(ok, probes, `a bone in each mode under a parent rotated, scaled, sheared and reflecting or not, itself skewed or not, two amplifier children 1e9 units out, under --raw at tolerance 0: ${read.join(', ')}; each order issue #966 rejected, planted in a copy — ${reds.join(', ')} — and no normal probe red`),
      'issue #959: the three modes matched spine-core on the r6 grid and not to the bit; the step amplified the gap tenfold per 0.1 s',
    );
  }

  // --- CR03: the raw walk poses every built row as spine-core's render and deform-measure recipes do, bit for bit --
  if (parent) {
    const probes: string[] = [];
    const tally = { frames: 0, bones: 0, drawn: 0, events: 0, jumps: 0, setups: 0 };
    let redSum = 0;
    let redReset = 0;
    const FPS = 12;
    const sameBones = (skeleton: Skeleton, pose: RawPose): string | null => {
      for (const [i, bone] of skeleton.bones.entries()) {
        const p = bone.appliedPose;
        const r = pose.bones[i];
        const theirs = [p.a, p.b, p.c, p.d, p.worldX, p.worldY, p.getWorldRotationX(), p.getWorldRotationY(), p.getWorldScaleX(), p.getWorldScaleY()];
        const ours = [r.a, r.b, r.c, r.d, r.worldX, r.worldY, r.rotationX, r.rotationY, r.scaleX, r.scaleY];
        const k = theirs.findIndex((v, j) => v !== ours[j] && !(Number.isNaN(v) && Number.isNaN(ours[j])));
        if (k >= 0) return `bone "${bone.data.name}" reading ${k}: ${theirs[k]} vs ${ours[k]}`;
      }
      return null;
    };
    const sameDrawn = (skeleton: Skeleton, pose: RawPose): string | null => {
      const order = skeleton.drawOrder.appliedPose.map((x) => x.data.name).join();
      if (order !== pose.drawOrder.join()) return 'the draw order';
      let k = 0;
      for (const slot of skeleton.drawOrder.appliedPose) {
        const att = slot.appliedPose.attachment;
        if (!(att instanceof MeshAttachment) && !(att instanceof RegionAttachment)) continue;
        const d = pose.drawn[k++];
        if (d === undefined || d.slot !== slot.data.name) return `the drawn roster at slot "${slot.data.name}"`;
        const world = new Array<number>(att instanceof MeshAttachment ? att.worldVerticesLength : 8).fill(0);
        if (att instanceof MeshAttachment) att.computeWorldVertices(skeleton, slot, 0, att.worldVerticesLength, world, 0, 2);
        else att.computeWorldVertices(slot, att.getOffsets(slot.appliedPose), world, 0, 2);
        const uvs = att instanceof MeshAttachment ? Array.from(att.regionUVs) : [0, 1, 0, 0, 1, 0, 1, 1];
        const triangles = att instanceof MeshAttachment ? Array.from(att.triangles) : [0, 1, 2, 2, 3, 0];
        const hull = att instanceof MeshAttachment ? att.hullLength / 2 : null;
        const seq = att.sequence === null ? null : att.sequence.resolveIndex(slot.appliedPose);
        const c = att.color;
        if (world.some((v, j) => v !== d.vertices[j])) return `slot "${d.slot}" vertices`;
        if (uvs.join() !== d.uvs.join() || triangles.join() !== d.triangles.join() || hull !== d.hull) return `slot "${d.slot}" uvs, triangles or hull`;
        if (seq !== d.sequenceIndex) return `slot "${d.slot}" sequence frame ${seq} vs ${d.sequenceIndex}`;
        if ([c.r, c.g, c.b, c.a].join() !== d.colour.join()) return `slot "${d.slot}" attachment colour`;
      }
      for (const [i, s] of skeleton.slots.entries()) {
        const p = s.appliedPose;
        const r = pose.slots[i];
        const theirs = [p.color.r, p.color.g, p.color.b, p.color.a, ...(p.darkColor === null ? [] : [p.darkColor.r, p.darkColor.g, p.darkColor.b])].join();
        if (theirs !== [r[2], r[3], r[4], r[5], ...(r[6] ?? [])].join() || (p.attachment?.name ?? null) !== r[1]) return `slot "${s.data.name}" colour or attachment`;
      }
      return null;
    };
    for (const b of built) {
      if (b.exits.some((e) => e !== 0)) continue;
      const data = loadOracleData(readFileSync(join(b.out, 'skeleton.json'), 'utf8'), readFileSync(join(b.out, 'skeleton.atlas'), 'utf8'), b.name);
      const model = readModel(readFileSync(join(b.out, MODEL_DOCUMENT_FILE), 'utf8'), b.name);
      const doc = underSkin(model, data.defaultSkin?.name ?? 'default');
      try {
        // Render's setup pose: setupPose, update(0), Physics.reset.
        const rest = new Skeleton(data);
        rest.setupPose();
        rest.update(0);
        rest.updateWorldTransform(Physics.reset);
        const setup = poseRawSetup(doc);
        const why = sameBones(rest, setup) ?? sameDrawn(rest, setup);
        if (why !== null) probes.push(`${b.name} setup: ${why}`);
        tally.setups++;
        for (const anim of data.animations) {
          const n = Math.round(anim.duration * FPS);
          const step = 1 / FPS;
          const poses = poseRawAnimation(doc, anim.name, new Array<number>(n).fill(step));
          // The frames the track-time rule decides: where the running sum is not i·dt, the reading spine-core's track time rejects.
          const byIndex = poses.map((q, i) => q.trackTime === i * step);
          const skeleton = new Skeleton(data);
          const state = new AnimationState(new AnimationStateData(data));
          const fired: string[] = [];
          state.addListener({ event: (_entry, e) => fired.push(`${e.data.name}@${e.time}`) });
          const entry = state.setAnimation(0, anim.name, false);
          skeleton.setupPose();
          for (let i = 0; i <= n; i++) {
            fired.length = 0;
            if (i > 0) {
              state.update(step);
              state.apply(skeleton);
              skeleton.update(step);
              skeleton.updateWorldTransform(Physics.update);
            } else {
              state.apply(skeleton);
              skeleton.update(0);
              skeleton.updateWorldTransform(Physics.reset);
            }
            const p = poses[i];
            tally.frames++;
            if (entry.trackTime !== p.trackTime || entry.getAnimationTime() !== p.animationTime) probes.push(`${b.name} "${anim.name}" frame ${i}: track ${entry.trackTime} / animation ${entry.getAnimationTime()} vs ${p.trackTime} / ${p.animationTime}`);
            if (!byIndex[i]) redSum++;
            const why2 = sameBones(skeleton, p) ?? sameDrawn(skeleton, p);
            if (why2 !== null && probes.length < 12) probes.push(`${b.name} "${anim.name}" frame ${i}: ${why2}`);
            tally.bones += p.bones.length;
            tally.drawn += p.drawn.length;
            const ours = p.events.map((e) => `${e[0]}@${e[1]}`).join();
            tally.events += fired.length;
            if (ours !== fired.join()) probes.push(`${b.name} "${anim.name}" frame ${i}: events [${fired.join()}] vs [${ours}]`);
          }
          // Deform-measure's poseAt: reset at the setup pose, then one step of `time`.
          for (const time of [anim.duration * 0.37, anim.duration + 0.25]) {
            const sk = new Skeleton(data);
            const st = new AnimationState(new AnimationStateData(data));
            st.setAnimation(0, anim.name, false);
            sk.setupPose();
            sk.update(0);
            sk.updateWorldTransform(Physics.reset);
            st.update(time);
            st.apply(sk);
            sk.update(time);
            sk.updateWorldTransform(Physics.update);
            const q = poseRawAnimation(doc, anim.name, [time], {}, 'setup');
            const why3 = sameBones(sk, q[1]);
            if (why3 !== null) probes.push(`${b.name} "${anim.name}" one step of ${time}: ${why3}`);
            if (sameBones(sk, poseRawAnimation(doc, anim.name, [time], {}, 'animation')[1]) !== null) redReset++;
            tally.jumps++;
          }
        }
      } catch (err) {
        if (err instanceof CoreInputError) probes.push(`${b.name}: refused — ${err.message}`);
        else throw err;
      }
    }
    if (tally.frames === 0) probes.push('no built row walked a frame');
    if (redSum === 0) probes.push('no frame\'s running-sum track time differs from i·dt, so the rule is not read');
    const ok = probes.length === 0;
    say(
      'CR03_THE_RAW_WALK_POSES_EVERY_BUILT_ROW_AS_SPINE_CORES_RENDER_AND_DEFORM_MEASURE_RECIPES_DO',
      ok,
      probeDetail(ok, probes.slice(0, 12), `${built.length} built row(s): ${tally.setups} setup poses, ${tally.frames} frames at ${FPS} fps (AnimationState, one non-looping track, one step of 1/${FPS} per frame) and ${tally.jumps} one-step jumps — ${tally.bones} bone readings with the four getters, ${tally.drawn} drawn attachments with their UVs, triangles, hull, sequence frame and colour, every slot row, the draw order and ${tally.events} events bit-exact; the track time the running sum on every frame, where i·dt reads another on ${redSum}; a jump reset at the animation rather than the setup off on ${redReset}`),
      'issue #966: the consumers step, they do not sample a phase grid — render one step of 1/fps per frame, deform-measure one step of the time asked; the raw entry is posed to their walks, and held to spine-core running them',
    );
    if (examplesHole !== null) console.log(`          ⚠️ HOLE: ${examplesHole} — the walk was held on the gallery's rows alone`);
  }

  // --- CR04: the raw entry and the model reader refuse by name, and retain the colour, hull and sequence frame --
  if (parent) {
    const probes: string[] = [];
    if (free !== null) {
      const refusal = (f: () => unknown): string => {
        try {
          f();
          return '';
        } catch (err) {
          if (err instanceof CoreInputError) return err.message;
          throw err;
        }
      };
      const anim = free.model.animations[0]?.name;
      if (anim === undefined) probes.push(`${free.name} has no animation to walk`);
      else {
        const unknown = refusal(() => poseRawAnimation(free.model, '__nope', []));
        if (!unknown.includes('"__nope" is not one of this document')) probes.push(`an unknown animation: ${JSON.stringify(unknown)}`);
        const negative = refusal(() => poseRawAnimation(free.model, anim, [0.1, -0.5]));
        if (!negative.includes('step 1 is -0.5, not a finite time at or above 0')) probes.push(`a negative step: ${JSON.stringify(negative)}`);
        const walked = poseRawAnimation(free.model, anim, [0.1, 0.2]);
        if (walked.length !== 3 || walked[2].trackTime !== 0.1 + 0.2) probes.push(`two steps walked ${walked.length} pose(s) ending at track time ${walked[walked.length - 1]?.trackTime}`);
      }
      // A merged view whose skins disagree over a placeholder is left out by the core, so the raw entry refuses it.
      const conflicted = refusal(() => poseRawSetup(readModel(modelOf({
        bones: [{ name: 'root' }], slots: [{ name: 's', bone: 'root', setup: 'a' }],
        skins: [{ name: 'default', bones: [], constraints: {}, attachments: { s: { a: { kind: 'region', path: 'p', width: 4, height: 4, atlas: UNTRIMMED4 } } } }, { name: 'k', bones: [], constraints: {}, attachments: { s: { a: { kind: 'region', path: 'q', width: 4, height: 4, atlas: UNTRIMMED4 } } } }],
      }))));
      if (!conflicted.includes('setup.slots out')) probes.push(`skins disagreeing under the merged view: ${JSON.stringify(conflicted)}`);
    } else probes.push('no gallery rig built a model that declares no constraint');
    // The model reader keeps what the raw entry reads, and refuses a bad value by name.
    const record = (extra: Record<string, unknown>): string => modelOf({
      bones: [{ name: 'root' }], slots: [{ name: 's', bone: 'root', setup: 'a' }],
      skins: [{ name: 'default', bones: [], constraints: {}, attachments: { s: { a: { kind: 'mesh', path: 'm', uvs: [0, 0, 1, 0, 0, 1], triangles: [0, 1, 2], vertices: { weighted: false, xy: [0, 0, 4, 0, 0, 4] }, hull: 3, edges: [], width: 4, height: 4, ...extra } } } }],
    });
    const kept = readModel(record({ color: 'ff800040', sequence: { count: 3, setup: 2, start: 1, digits: 0, mode: 'hold', delay: 0 } })).skins[0].attachments.s.a;
    const g = kept.geometry;
    if (kept.color !== 'ff800040' || kept.sequenceSetup !== 2 || g?.kind !== 'mesh' || g.hull !== 3) probes.push(`kept colour ${kept.color}, sequence setup ${kept.sequenceSetup}, hull ${g?.kind === 'mesh' ? g.hull : 'none'}`);
    for (const [label, extra, want] of [
      ['a colour of five digits', { color: 'ff800' }, 'color is "ff800", not six or eight hex digits'],
      ['a hull past the vertices', { hull: 4 }, 'hull is 4, not a whole number of vertices from 0 to 3'],
      ['a sequence setup frame past the series', { sequence: { count: 2, setup: 2 } }, 'setup is 2, not a frame of the 2'],
    ] as const) {
      const why = coreRefusal(record(extra));
      if (!why.includes(want)) probes.push(`${label}: refused ${JSON.stringify(why)}, not naming ${JSON.stringify(want)}`);
    }
    const ok = probes.length === 0;
    say(
      'CR04_THE_RAW_ENTRY_AND_THE_MODEL_READER_REFUSE_BY_NAME_AND_RETAIN_THE_COLOUR_HULL_AND_SEQUENCE_FRAME',
      ok,
      probeDetail(ok, probes, 'an unknown animation, a negative step and skins disagreeing under the merged view refused by name; two steps walked three poses at the running sum; an attachment colour, a hull and a sequence\'s setup frame kept, and a five-digit colour, a hull past the vertices and a setup frame past the series each refused naming the field'),
      'issue #966: the render forms its tint from the attachment colour and draws the frame a sequence shows, which the core did not retain; a construct the core leaves out is a refusal, never a pose with a block missing',
    );
  }

  // --- CR05: pose_oracle --raw writes full doubles under its own spec, and compare reads them in ulps at tolerance 0 --
  if (parent) {
    const probes: string[] = [];
    if (free !== null) {
      const text = (options: OracleOptions): string => dumpText(dumpSkeleton(loadOracleData(readFileSync(join(free.out, 'skeleton.json'), 'utf8'), readFileSync(join(free.out, 'skeleton.atlas'), 'utf8'), free.out), options));
      const RAW3: OracleOptions = { phase: 'grid', samples: 3, skin: 'all', physics: 'none', dt: null, raw: true };
      const a = text(RAW3);
      if (a !== text(RAW3)) probes.push('two raw dumps of one build are not byte-identical');
      const doc = JSON.parse(a) as OracleDocument;
      if (doc.spec !== ORACLE_RAW_SPEC || 'raw' in doc.options) probes.push(`the raw dump's spec is ${doc.spec} and its options ${JSON.stringify(doc.options)}`);
      const core = coreDump(free.model, RAW3);
      const same = compareDumps(doc, core, { xy: 0, m: 0 });
      if (!same.identical || same.raw !== true) probes.push(`${free.name} raw: ${same.first}`);
      // One bone's a moved by one ulp: named in ulps.
      const moved = JSON.parse(a) as OracleDocument;
      const row = moved.setup.bones?.find((r) => r[3] !== null && r[3] !== 0);
      if (row === undefined || row[3] === null) probes.push('no setup bone with a non-zero a to move');
      else {
        const f = new Float64Array([row[3]]);
        const i = new BigInt64Array(f.buffer);
        i[0] += 1n;
        row[3] = f[0];
        const c = compareDumps(moved, core, { xy: 0, m: 0 });
        if (c.identical || !(c.first ?? '').includes(`bone "${row[0]}"`) || !(c.first ?? '').includes('Δabcd 1 ulp')) probes.push(`one ulp on bone "${row[0]}": ${c.identical ? 'IDENTICAL' : c.first}`);
        // On the grid the same one-ulp move is invisible: the grid documents of the build compare IDENTICAL.
        if (!compareDumps(asOracleDocument(JSON.parse(text({ ...RAW3, raw: false })), 'grid'), coreDump(free.model, { ...RAW3, raw: false }), { xy: 0, m: 0 }).identical) probes.push('the grid reading of the same build is not IDENTICAL');
      }
      if (ulpDistance(0, -0) !== 0 || ulpDistance(1, 1 + Number.EPSILON) !== 1 || ulpDistance(-Number.MIN_VALUE, Number.MIN_VALUE) !== 2) probes.push('ulpDistance miscounts 0/-0, 1/1+eps or the two smallest subnormals');
      const refused = (f: () => unknown, want: string, label: string): void => {
        try {
          f();
          probes.push(`${label}: not refused`);
        } catch (err) {
          if (!(err instanceof OracleInputError) || !err.message.includes(want)) probes.push(`${label}: ${(err as Error).message}`);
        }
      };
      refused(() => compareDumps(doc, coreDump(free.model, { ...RAW3, raw: false }), { xy: 0, m: 0 }), 'a --raw dump compares only with a --raw dump', 'a raw document against a grid one');
      refused(() => compareDumps(doc, core, { xy: 1e-6, m: 0 }), 'compare at tolerance 0 in ulps', 'a tolerance on two raw documents');
      refused(() => asOracleDocument({ ...doc, spec: 'pose-oracle-raw/0' }, 'old'), 'spec is "pose-oracle-raw/0"', 'another raw spec');
    } else probes.push('no gallery rig built a model that declares no constraint');
    const ok = probes.length === 0;
    say(
      'CR05_POSE_ORACLE_RAW_WRITES_FULL_DOUBLES_UNDER_ITS_OWN_SPEC_AND_COMPARE_READS_THEM_IN_ULPS',
      ok,
      probeDetail(ok, probes, `two raw dumps byte-identical under spec ${ORACLE_RAW_SPEC} (no raw key in the options), the core's raw dump IDENTICAL to spine-core's, one ulp on a bone's a named "Δabcd 1 ulp", ulps counted across 0 and -0 and the subnormals; a raw document against a grid one, a tolerance on two raw ones and another raw spec each refused by name`),
      'issue #966: the grid compare measured agreement to 1e-6 and nothing finer; a raw document is refused by a grid reader rather than compared on the grid, and two raw documents compare at tolerance 0',
    );
  }

  // --- CR06: core_gate --raw reads every built row bit-exact, and a rejected corner order planted in a copy turns the rows drawing regions red --
  unit('CR06', () => {
    const probes: string[] = [];
    const rawRows = gateBuilt(built, {}, undefined, true);
    for (const r of rawRows) if (r.verdict === 'DIFF' || r.verdict === 'REFUSED' || r.stepped?.verdict === 'DIFF') probes.push(`${r.name}: ${r.verdict}, stepped ${r.stepped?.verdict} — ${r.why ?? r.stepped?.why}`);
    const lines = rawCensusLines(rawRows);
    for (const block of GATE_BLOCKS) if (!lines.some((l) => l.startsWith(`  RAW   ${block}: `))) probes.push(`the raw census prints no line for ${block}`);
    // The corners with the placement added after the sine term — the order issue #966 rejected.
    const lateAdd: RegionPoser = (region, bone) => {
      const W = region.width;
      const H = region.height;
      const sx = region.scaleX ?? 1;
      const sy = region.scaleY ?? 1;
      const a = region.atlas;
      const kx = (W / a.originalWidth) * sx;
      const ky = (H / a.originalHeight) * sy;
      const x1 = (-W / 2) * sx + a.offsetX * kx;
      const y1 = (-H / 2) * sy + a.offsetY * ky;
      const angle = (region.rotation ?? 0) * (3.1415927 / 180);
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      const out: number[] = [];
      for (const [px, py] of [[x1, y1], [x1, y1 + a.height * ky], [x1 + a.width * kx, y1 + a.height * ky], [x1 + a.width * kx, y1]]) {
        const lx = px * cos - py * sin + (region.x ?? 0);
        const ly = px * sin + py * cos + (region.y ?? 0);
        out.push(bone.a * lx + bone.b * ly + bone.worldX, bone.c * lx + bone.d * ly + bone.worldY);
      }
      return out;
    };
    const planted = gateBuilt(built, { region: lateAdd }, undefined, true);
    const red = planted.filter((r) => r.blocks?.['setup.attachments'].verdict === 'DIFF' || r.blocks?.['animations.attachments'].verdict === 'DIFF').map((r) => r.name);
    const gridRed = gateBuilt(built, { region: lateAdd }).filter((r) => r.verdict === 'DIFF').map((r) => r.name);
    if (red.length === 0) probes.push('the late-added placement, planted, turned no row red under --raw');
    if (gridRed.length > 0) probes.push(`the late-added placement turned [${gridRed.join(', ')}] red on the grid too, so the grid would have caught it and the raw gate proves nothing new`);
    const ok = probes.length === 0;
    say(
      'CR06_CORE_GATE_RAW_READS_EVERY_BUILT_ROW_BIT_EXACT_AND_A_REJECTED_CORNER_ORDER_IS_NAMED',
      ok,
      probeDetail(ok, probes, `${rawRows.length} built row(s) IDENTICAL under --raw in every block, stepped too, a RAW census line per block; the corners' placement added after the sine term, planted, red under --raw on [${red.join(', ')}] and on no row on the grid`),
      'issue #966: `core_gate --raw` is the census of last-bit gaps on every corpus; a plant only the raw reading sees is what shows the raw reading sees more than the grid',
    );
    if (examplesHole !== null) console.log(`          ⚠️ HOLE: ${examplesHole} — the raw gate read the gallery's rows alone`);
  });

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

  // ===========================================================================
  // The raw gate's remaining HOLEs closed (issue #966's second cut, #959, #380)
  // — band CW. Each population is compared against spine-core under --raw at
  // tolerance 0 (every bone row, or by `Object.is` where a bone is collapsed
  // and compare would leave it out), and each rule the dump decided is
  // planted back to the reading before it (`SolverRules`, or a record
  // rewrite), which must turn the same population red.
  // ===========================================================================
  /** A read-back probe in one inherit mode: `readBackProbe`'s world edit then a translation of nothing on the parent, with the edited bone's six local values read onto posed readers. */
  const readBackIn = (mode: string) => (rnd: () => number): { spine: string; model: string } => {
    const R = within(rnd);
    const pick = pickOf(rnd);
    const p = skewed(rnd, { name: 'p', parent: 'root', x: R(-30, 30), y: R(-30, 30), rotation: R(-180, 180) });
    const x = skewed(rnd, { name: 'x', parent: 'p', x: R(-30, 30), y: R(-30, 30), rotation: R(-180, 180), inherit: mode });
    const s: Obj = { name: 's', parent: 'root', x: R(-30, 30), y: R(-30, 30), rotation: R(-180, 180), scaleX: R(0.5, 1.5), scaleY: R(0.5, 1.5) };
    const prop = pick(['rotate', 'scaleX', 'scaleY', 'shearY', 'x']);
    const edit: Obj = { type: 'transform', name: 'edit', bones: ['x'], source: 's', properties: { [prop]: { to: { [prop]: {} } } }, mixScaleY: 1 };
    const nudge: Obj = { type: 'transform', name: 'nudge', bones: ['p'], source: 'root', additive: true, properties: { x: { to: { x: {} } } } };
    const rd = localReaders(['x']);
    return constraintPair([{ name: 'root' }, p, x, ...amplify('x'), s, ...rd.bones], [edit, nudge, ...rd.constraints]);
  };
  /** A read-back population in `modes`, raw, and the same probes with `plant`: how many read exact each way, the first misses named. */
  const readBackRun = (modes: readonly string[], n: number, seed: number, plant: Partial<SolverRules>): { exact: number; plantedExact: number; misses: string[] } => {
    const rnd = seededRandom(seed);
    const pick = pickOf(rnd);
    let exact = 0;
    let plantedExact = 0;
    const misses: string[] = [];
    for (let i = 0; i < n; i++) {
      const pair = readBackIn(pick(modes))(rnd);
      const c = constraintCompare(pair, RAW_ONE);
      if (c.identical) exact++;
      else if (misses.length < 3) misses.push(`probe ${i}: ${c.first}`);
      if (constraintCompare(pair, RAW_ONE, { solver: plant }).identical) plantedExact++;
    }
    return { exact, plantedExact, misses };
  };

  // ===========================================================================
  // The raw populations (issue #993): every population-style control of this
  // suite compared on the r6 grid, read again through `dump --raw` on both
  // dumpers at tolerance 0 — the reading #984, #989 and #991 each needed a
  // population for, where a 1–2 ulp mix cannot show on the grid. A population
  // whose generator is inline in its grid control is drawn again here from the
  // same seed in the same order, and held to the models that control kept
  // (`drewTheSame`), so a copy that no longer draws the same rigs is a named
  // failure rather than a different population read in silence. Each reading
  // carries a plant only the raw reading sees.
  // ===========================================================================
  /** A redrawn population's models against the models its grid control kept: the redrawn run must sit, in order, inside the kept one. */
  const drewTheSame = (kept: readonly string[], mine: readonly string[], what: string): string | null => {
    if (mine.length === 0) return `${what}: the copy drew nothing`;
    const at = kept.indexOf(mine[0]);
    if (at < 0) return `${what}: the copy's first rig is none its grid control drew — the copy has drifted from the generator`;
    const k = mine.findIndex((m, j) => kept[at + j] !== m);
    return k < 0 ? null : `${what}: the copy's rig ${k} is not its grid control's — the copy has drifted from the generator`;
  };
  /** One unit in the last place away from zero (0 to the smallest subnormal). */
  const ulpOut = (v: number): number => {
    if (v === 0) return Number.MIN_VALUE;
    const f = new Float64Array([v]);
    const i = new BigInt64Array(f.buffer);
    i[0] += 1n;
    return f[0];
  };
  /** Planted: every mix a record carries moved one ulp away from zero — ik, transform, path and slider. */
  const MIX_ULP: CorePlant = {
    constraints: (records) => records.map((r): CoreConstraintRecord => {
      if (r.kind === 'ik' || r.kind === 'slider') return { ...r, mix: ulpOut(r.mix) };
      if (r.kind === 'path') return { ...r, mixRotate: ulpOut(r.mixRotate), mixX: ulpOut(r.mixX), mixY: ulpOut(r.mixY) };
      if (r.kind === 'transform') return { ...r, mixes: Object.fromEntries(Object.entries(r.mixes).map(([k, m]) => [k, ulpOut(m)])) as CoreTransformRecord['mixes'] };
      return r;
    }),
  };
  /** Issue #991's rule planted back over every slider of a rig: each keyed `time` and `mix` of animation "a" as keyed rather than through the setup blend — a record rewrite finding each sample by the blended value, as CZ03's plant does for one. */
  const sliderAsKeyed = (pair: { spine: string; model: string }, options: OracleOptions): CorePlant => {
    const model = readModel(pair.model, 'the raw slider population');
    const back = new Map<string, number>();
    const times = (sliderSpine(pair, options).animations.find((a) => a.name === 'a')?.samples ?? []).map((s) => s.t as number);
    for (const tl of model.animations.find((a) => a.name === 'a')?.constraints.slider ?? []) {
      const r = model.constraints.find((c) => c.name === tl.name)?.record;
      if (r === undefined || r.kind !== 'slider') continue;
      for (const channel of ['time', 'mix'] as const) {
        const keys = tl[channel];
        if (keys === null) continue;
        for (const t of times) {
          const n = keyIndexAt(keys, t);
          if (n < 0) continue;
          const v = channelAt(keys, n, 0, t);
          const blended = r[channel] + (v - r[channel]) * 1;
          if (!Object.is(blended, v)) back.set(`${tl.name}/${channel}/${blended}`, v);
        }
      }
    }
    return {
      constraints: (records) => records.map((r): CoreConstraintRecord => {
        if (r.kind !== 'slider') return r;
        const time = back.get(`${r.name}/time/${r.time}`);
        const mix = back.get(`${r.name}/mix/${r.mix}`);
        return time === undefined && mix === undefined ? r : { ...r, time: time ?? r.time, mix: mix ?? r.mix };
      }),
    };
  };
  /** A slider or physics pair compared raw: exact only with no posed block skipped. */
  const sliderExact = (pair: { spine: string; model: string }, options: OracleOptions, plant: CorePlant = {}): { exact: boolean; first: string } => {
    const c = sliderCompare(pair, { ...options, raw: true }, plant);
    return { exact: c.identical && posedSkips(c).length === 0, first: posedSkips(c).join('; ') || (c.first ?? '') };
  };
  /** A path pair compared raw — through the same two dumpers as `pathCompare`, without adding its model to CP11's census. */
  const pathExact = (pair: { spine: string; model: string }, options: OracleOptions, plant: CorePlant = {}): { exact: boolean; first: string } => {
    const c = compareDumps(dumpSkeleton(loadOracleData(pair.spine, '', 'the raw path probe'), { ...options, raw: true }), coreDump(readModel(pair.model, 'the raw path probe'), { ...options, raw: true }, plant), { xy: 0, m: 0 });
    return { exact: c.identical, first: c.first ?? '' };
  };
  /** How many of the first `n` pairs a plant turns red. */
  const PLANT_PREFIX = 40;

  // --- CR10: CD05's slider-deform population reads bit-exact through --raw — additive at mix 1 over no current deform is the target, and each rejected form planted back is red --
  if (parent) {
    const probes: string[] = [];
    const rnd = seededRandom(9555);
    const D = dec5(rnd);
    const pick = pickOf(rnd);
    const RAW5: OracleOptions = { phase: 'irr', samples: 5, skin: 'all', physics: 'none', dt: null, raw: true };
    // CD05's generator from its seed, 300 rigs, the first 60 CD05's own: the class is about one rig in six of those unweighted, additive at mix 1.
    const N = 300;
    const pairs: Array<{ pair: { spine: string; model: string; atlas: string }; reach: boolean }> = [];
    for (let i = 0; i < N; i++) {
      const weighted = rnd() < 0.5;
      const mesh = randomMesh(rnd, 4, weighted, ['b']);
      const length = deformLengthOf(mesh);
      const own = rnd() < 0.6;
      const slider: Obj = { type: 'slider', name: 'sl', animation: 'sa', time: D(0, 1.5), mix: pick([1, 0.5, D(-1, 2)]), additive: rnd() < 0.5 };
      const pair = remainderPair({
        bones: [{ name: 'root' }, { name: 'b', parent: 'root', rotation: D(-180, 180), scaleX: D(0.3, 2), x: D(-20, 20) }],
        slots: [{ name: 's', bone: weighted ? 'root' : 'b', attachment: 'm' }],
        skins: { default: { s: { m: mesh } } },
        constraints: [slider],
        anims: {
          sa: { deform: [{ slot: 's', attachment: 'm', keys: [{ time: 0.2, vertices: Array.from({ length }, () => D(-30, 30)) }, { time: 1.2, vertices: Array.from({ length }, () => D(-30, 30)) }] }] },
          a: own ? { deform: [{ slot: 's', attachment: 'm', keys: [{ time: 0, vertices: Array.from({ length }, () => D(-30, 30)) }, { time: 1, vertices: Array.from({ length }, () => D(-30, 30)) }] }] } : { bones: { root: { rotate: [{ time: 0, value: 0 }, { time: 1, value: 0 }] } } },
        },
      });
      pairs.push({ pair, reach: !weighted && slider.additive === true && slider.mix === 1 });
    }
    // CD05 keeps its first three models: the redraw must begin with them.
    const drift = drewTheSame(cdModels, pairs.slice(0, 3).map((p) => p.pair.model), 'CD05');
    if (drift !== null) probes.push(drift);
    const read = (plant: TimelinePlant, only: (p: { reach: boolean }) => boolean = () => true): { exact: number; ownExact: number; misses: string[] } => {
      let exact = 0;
      let ownExact = 0;
      const misses: string[] = [];
      pairs.forEach((p, i) => {
        if (!only(p)) return;
        const c = remainderCompare(p.pair, RAW5, plant);
        if (c.identical && blocksSkipped(c).length === 0) {
          exact++;
          if (i < 60) ownExact++;
        } else if (misses.length < 3) misses.push(`probe ${i}: ${blocksSkipped(c).join('; ') || c.first}`);
      });
      return { exact, ownExact, misses };
    };
    const r = read({});
    const reach = pairs.filter((p) => p.reach).length;
    if (r.exact !== N) probes.push(`${r.exact} of ${N} bit-exact — ${r.misses.join(' | ')}`);
    // The forms issue #993 rejected, each planted where the rule applies (additive, mix 1, no current deform); elsewhere the core's own blend.
    const rejected: Array<[string, (v: readonly number[], c: readonly number[], t: readonly number[], s: readonly number[]) => number[]]> = [
      ['setup + (target − setup)·1, the stated blend', (_v, c, t, s) => c.map((x, k) => x + (t[k] - s[k]) * 1)],
      ['current + target − setup', (_v, c, t, s) => c.map((x, k) => x + t[k] - s[k])],
    ];
    const reds: string[] = [];
    for (const [label, form] of rejected) {
      const deformBlend: DeformBlender = (vertices, current, target, alpha, additive) => {
        if (!(additive && alpha === 1 && current === null)) return blendDeform(vertices, current, target, alpha, additive);
        const setup = setupArray(vertices);
        return form(target, setup, target, setup);
      };
      // Planted on the rigs the rule reaches: unweighted, additive at mix 1 (weighted, the setup is zeros and every form is the target).
      const planted = read({ deformBlend }, (p) => p.reach);
      reds.push(`${label} ${reach - planted.exact} of ${reach} red`);
      if (planted.exact === reach) probes.push(`${label}, planted: every rig it reaches still bit-exact`);
    }
    // Over a current deform the stated blend stands: the target there instead is red too.
    const always = read({ deformBlend: (vertices, current, target, alpha, additive) => (additive && alpha === 1 ? [...target] : blendDeform(vertices, current, target, alpha, additive)) });
    reds.push(`the target over a current deform too ${N - always.exact} of ${N} red`);
    if (always.exact === N) probes.push('the target over a current deform too, planted: every rig still bit-exact');
    const ok = probes.length === 0;
    say(
      'CR10_A_SLIDERS_ADDITIVE_DEFORM_AT_MIX_1_OVER_NO_CURRENT_DEFORM_IS_THE_TARGET_AND_CD05S_POPULATION_READS_BIT_EXACT_RAW',
      ok,
      probeDetail(ok, probes, `CD05's generator from its seed under --raw at tolerance 0, setup and five irrational samples: ${r.exact} of ${N} rigs bit-exact (${r.ownExact} of CD05's own 60), ${reach} of them unweighted, additive at mix 1; each rejected form planted — ${reds.join(', ')}`),
      'issue #993: CD05 read 60 of 60 on the r6 grid and 57 of 60 through the raw dump — every miss unweighted, additive, mix 1, at a pose with no current deform, 1–16 ulp on a vertex; there the runtime writes the target, as it does non-additive at mix 1 (issue #969)',
    );
  }

  // --- CR11: the slider populations read bit-exact through --raw — CQ06's and CQ02's rigs redrawn, and CQ03–CQ05's and CQ07's typed rigs --
  if (parent) {
    const probes: string[] = [];
    const read: string[] = [];
    // CQ06's generator, from its seed.
    const cq06 = ((): (() => { pair: { spine: string; model: string }; options: OracleOptions }) => {
      const rnd = seededRandom(93806);
      const R = within(rnd);
      const pick = pickOf(rnd);
      const BK = [...BONE_TIMELINE_KINDS];
      const SK = [...SLOT_TIMELINE_KINDS];
      const boneKeys = (kind: string, n: number, t0: number): Obj[] => {
        const keys: Obj[] = [];
        let t = t0;
        for (let i = 0; i < n; i++) {
          const k: Obj = { time: Math.round(t * 1000) / 1000 };
          if (kind === 'inherit') k.inherit = pick(MODES5);
          else if (kind === 'translate' || kind === 'shear') Object.assign(k, { x: R(-40, 40), y: R(-40, 40) });
          else if (kind === 'scale') Object.assign(k, { x: R(-2, 2.5), y: R(-2, 2.5) });
          else if (kind === 'scalex' || kind === 'scaley') k.value = R(-2, 2.5);
          else k.value = kind === 'rotate' ? R(-200, 200) : R(-40, 40);
          const channels = kind === 'translate' || kind === 'shear' || kind === 'scale' ? 2 : 1;
          if (i < n - 1 && kind !== 'inherit' && rnd() < 0.3) k.curve = rnd() < 0.3 ? 'stepped' : Array.from({ length: channels * 4 }, (_v, j) => (j % 2 === 0 ? Math.round((t + 0.1) * 1000) / 1000 : R(-50, 50)));
          keys.push(k);
          t += R(0.1, 0.6);
        }
        return keys;
      };
      const slotKeys = (kind: string, n: number): Obj[] => {
        const keys: Obj[] = [];
        let t = R(0, 0.5);
        const channels = { rgba: 4, rgb: 3, alpha: 1, rgba2: 7, rgb2: 6 }[kind] ?? 0;
        for (let i = 0; i < n; i++) {
          const k: Obj = { time: Math.round(t * 1000) / 1000 };
          if (kind === 'attachment') k.name = pick(['q', 'r', 'u', null]);
          else if (kind === 'rgba') k.color = hexOf(rnd, 4);
          else if (kind === 'rgb') k.color = hexOf(rnd, 3);
          else if (kind === 'alpha') k.value = R(0, 1);
          else Object.assign(k, { light: hexOf(rnd, kind === 'rgba2' ? 4 : 3), dark: hexOf(rnd, 3) });
          if (i < n - 1 && channels > 0 && rnd() < 0.3) k.curve = Array.from({ length: channels * 4 }, (_v, j) => (j % 2 === 0 ? Math.round((t + 0.05) * 1000) / 1000 : R(-0.5, 1.5)));
          keys.push(k);
          t += R(0.1, 0.5);
        }
        return keys;
      };
      return () => {
          const bones: Obj[] = [{ name: 'root' }, { name: 'g', parent: 'root', rotation: R(-180, 180), scaleX: R(0.5, 2) * pick([1, -1]), shearY: R(-20, 20) }];
          for (let k = 1; k <= 5; k++) {
            const b: Obj = { name: `b${k}`, parent: pick(['g', ...bones.slice(2).map((x) => x.name as string)]), x: R(-40, 40), y: R(-40, 40), rotation: R(-180, 180), length: R(5, 50) };
            if (rnd() < 0.2) b.inherit = pick(MODES5.slice(1));
            bones.push(rnd() < 0.5 ? skewed(rnd, b) : b);
          }
          bones.push({ name: 'dial', parent: 'g', x: R(-20, 20), rotation: R(-100, 100), scaleX: R(0.2, 2), scaleY: R(0.2, 2), shearY: R(-20, 20) }, { name: 'dial2', parent: 'b1', rotation: R(-50, 50) });
          bones.push(...amplify('b1'), ...amplify('b3'), ...amplify('b5'));
          const slots: Obj[] = [0, 1, 2].map((k) => ({ name: `s${k}`, bone: `b${k + 1}`, ...(rnd() < 0.7 ? { attachment: pick(['q', 'r']) } : {}), ...(rnd() < 0.6 ? { color: hexOf(rnd, 4) } : {}), ...(rnd() < 0.5 ? { dark: hexOf(rnd, 3) } : {}) }));
          const withDark = new Set(slots.filter((s) => s.dark !== undefined).map((s) => s.name as string));
          const animBones = (n: number): Keyed => {
            const out: Keyed = {};
            for (let j = 0; j < n; j++) {
              const b = pick(['b1', 'b2', 'b3', 'b4', 'b5']);
              const kind = pick(BK);
              out[b] = { ...(out[b] ?? {}), [kind]: boneKeys(kind, 1 + Math.floor(rnd() * 4), rnd() < 0.3 ? R(0.1, 0.8) : 0) };
            }
            return out;
          };
          const animSlots = (n: number): Keyed => {
            const out: Keyed = {};
            for (let j = 0; j < n; j++) {
              const s = pick(['s0', 's1', 's2']);
              let kind = pick(SK);
              if ((kind === 'rgba2' || kind === 'rgb2') && !withDark.has(s)) kind = 'rgba';
              out[s] = { ...(out[s] ?? {}), [kind]: slotKeys(kind, 1 + Math.floor(rnd() * 3)) };
            }
            return out;
          };
          const constraints: Obj[] = [];
          const anims: Record<string, SliderAnim> = {};
          for (let k = 0, n = 1 + Math.floor(rnd() * 3); k < n; k++) {
            anims[`sa${k}`] = { bones: animBones(1 + Math.floor(rnd() * 3)), ...(rnd() < 0.6 ? { slots: animSlots(1 + Math.floor(rnd() * 2)) } : {}) };
            const c: Obj = { type: 'slider', name: `sl${k}`, animation: `sa${k}` };
            if (rnd() < 0.5) c.additive = true;
            if (rnd() < 0.5) c.mix = pick([0, 1, R(0, 1), R(-1, 2)]);
            if (rnd() < 0.3) c.loop = true;
            if (rnd() < 0.65) {
              Object.assign(c, { bone: pick(['dial', 'dial2', 'b2']), property: pick([...TRANSFORM_PROPERTIES]), scale: pick([R(0.001, 0.05), R(-0.05, -0.001), R(0.1, 1)]) });
              if (rnd() < 0.5) c.local = true;
              if (rnd() < 0.6) c.from = R(-50, 50);
              if (rnd() < 0.6) c.to = R(0, 1);
            } else if (rnd() < 0.8) c.time = R(-0.5, 3);
            constraints.push(c);
          }
          if (rnd() < 0.5) constraints.splice(Math.floor(rnd() * (constraints.length + 1)), 0, { type: 'transform', name: 'tr', bones: [pick(['b2', 'b4', 'dial'])], source: 'b5', properties: { [pick([...TRANSFORM_PROPERTIES])]: { to: { [pick([...TRANSFORM_PROPERTIES])]: {} } } }, ...(rnd() < 0.5 ? { localTarget: true } : {}) });
          if (rnd() < 0.3) constraints.splice(Math.floor(rnd() * (constraints.length + 1)), 0, { type: 'ik', name: 'ik', bones: ['b3'], target: 'dial2', mix: R(0, 1) });
          if (rnd() < 0.3) constraints.splice(Math.floor(rnd() * (constraints.length + 1)), 0, { type: 'physics', name: 'ph', bone: pick(['b1', 'b2']), rotate: 1, x: 1 });
          const sample: SliderAnim = { bones: { ...animBones(2), dial: { rotate: boneKeys('rotate', 3, 0), translate: boneKeys('translate', 2, 0) } }, slots: animSlots(2) };
          const keyed: Keyed = {};
          for (const c of constraints) {
            if (c.type !== 'slider' || rnd() < 0.5) continue;
            const tls: Keyed[string] = {};
            if (rnd() < 0.7) tls.time = [{ time: 0, value: R(-0.2, 2) }, { time: 1, ...(rnd() < 0.7 ? { value: R(0, 2) } : {}) }];
            if (rnd() < 0.7) tls.mix = [{ time: R(0, 0.5), value: R(0, 1) }, { time: 1.2, ...(rnd() < 0.7 ? { value: R(-0.5, 1.5) } : {}) }];
            if (Object.keys(tls).length > 0) keyed[c.name as string] = tls;
          }
          if (Object.keys(keyed).length > 0) sample.slider = keyed;
          anims.a = sample;
          const pair = sliderPair(bones, slots, constraints, anims);
        return { pair, options: { phase: pick(['grid', 'irr', 'off']), samples: 6, skin: 'all', physics: 'none', dt: null } };
      };
    })();
    const cq06Pairs = Array.from({ length: 300 }, () => cq06());
    const cq06Drift = drewTheSame(cqModels, cq06Pairs.map((p) => p.pair.model), 'CQ06');
    if (cq06Drift !== null) probes.push(cq06Drift);
    let cq06Exact = 0;
    let keyedRed = 0;
    let ulpRed = 0;
    cq06Pairs.forEach(({ pair, options }, i) => {
      const r = sliderExact(pair, options);
      if (r.exact) cq06Exact++;
      else if (probes.length < 3) probes.push(`CQ06 rig ${i}: ${r.first}`);
      if (i < PLANT_PREFIX * 2) {
        if (!sliderExact(pair, options, sliderAsKeyed(pair, { ...options, raw: true })).exact) keyedRed++;
        if (i < PLANT_PREFIX && !sliderExact(pair, options, MIX_ULP).exact) ulpRed++;
      }
    });
    read.push(`CQ06 ${cq06Exact} of 300 (issue #991's time and mix as keyed, planted, red on ${keyedRed} of the first ${PLANT_PREFIX * 2}; every mix one ulp out red on ${ulpRed} of the first ${PLANT_PREFIX})`);
    if (cq06Exact !== 300) probes.push(`CQ06: ${cq06Exact} of 300 bit-exact`);
    if (keyedRed === 0) probes.push('CQ06: issue #991\'s reading planted back turned no rig red');
    if (ulpRed === 0) probes.push('CQ06: every mix moved one ulp turned no rig red');
    // CQ02's generator, from its seed: physics under Physics.none among ik and transform.
    {
      const rnd = seededRandom(93802);
      const R = within(rnd);
      const pick = pickOf(rnd);
      const models: string[] = [];
      let exact = 0;
      let red = 0;
      for (let i = 0; i < 240; i++) {
        const bones: Obj[] = [{ name: 'root' }];
        for (let k = 1; k <= 7; k++) {
          const b: Obj = { name: `b${k}`, parent: k === 1 ? 'root' : pick(bones.map((x) => x.name as string)), x: R(-40, 40), y: R(-40, 40), rotation: R(-180, 180), length: R(5, 60) };
          if (rnd() < 0.25) b.inherit = pick(MODES5.slice(1));
          bones.push(rnd() < 0.5 ? skewed(rnd, b) : b);
        }
        const parentOf = new Map(bones.map((b) => [b.name as string, b.parent as string | undefined]));
        const below = (top: string, n: string): boolean => {
          for (let at = parentOf.get(n); at !== undefined; at = parentOf.get(at)) if (at === top) return true;
          return false;
        };
        const names = bones.slice(1).map((b) => b.name as string);
        bones.push(...amplify('b1'), ...amplify(names[names.length - 1]));
        const constraints: Obj[] = [];
        const physics: Keyed = {};
        for (let k = 0, n = 2 + Math.floor(rnd() * 4); k < n; k++) {
          const kind = k === 0 ? 'physics' : pick(['physics', 'physics', 'ik', 'transform']);
          if (kind === 'physics') {
            const c: Obj = { type: 'physics', name: `k${k}`, bone: pick(names) };
            for (const f of ['x', 'y', 'rotate', 'scaleX', 'shearX']) if (rnd() < 0.6) c[f] = pick([1, R(0, 2), R(-1, 1)]);
            for (const f of ['limit', 'fps', 'inertia', 'strength', 'damping', 'mass', 'wind', 'gravity', 'mix']) if (rnd() < 0.4) c[f] = f === 'fps' ? pick([30, 60, 120]) : f === 'mass' ? R(0.1, 3) : R(-2, 200);
            for (const f of ['inertiaGlobal', 'windGlobal', 'mixGlobal']) if (rnd() < 0.3) c[f] = true;
            constraints.push(c);
            if (rnd() < 0.5) physics[c.name as string] = { mix: [{ time: 0, value: R(0, 1) }, { time: 0.8, value: 1 }], wind: [{ time: 0.3, value: R(-5, 5) }], reset: [{ time: 0.4 }] };
          } else if (kind === 'ik') {
            const b = pick(names);
            const targets = names.filter((n) => n !== b && !below(b, n));
            if (targets.length > 0) constraints.push({ type: 'ik', name: `k${k}`, bones: [b], target: pick(targets), mix: pick([1, R(0, 1)]) });
          } else {
            const b = pick(names);
            const sources = names.filter((n) => n !== b && !below(b, n));
            if (sources.length > 0) constraints.push({ type: 'transform', name: `k${k}`, bones: [b], source: pick(sources), properties: { [pick([...TRANSFORM_PROPERTIES])]: { to: { [pick([...TRANSFORM_PROPERTIES])]: {} } } }, ...(rnd() < 0.4 ? { localTarget: true } : {}) });
          }
        }
        const swing: Keyed = { [pick(names)]: { rotate: [{ time: 0, value: R(-90, 90) }, { time: 1, value: R(-90, 90) }] }, [pick(names)]: { translate: [{ time: 0.2, x: R(-30, 30), y: R(-30, 30) }, { time: 0.9, x: 0, y: 0 }] } };
        const pair = sliderPair(bones, [], constraints, { a: { bones: swing, ...(Object.keys(physics).length > 0 ? { physics } : {}) } });
        models.push(pair.model);
        const r = sliderExact(pair, SIX_IRR);
        if (r.exact) exact++;
        else if (probes.length < 3) probes.push(`CQ02 rig ${i}: ${r.first}`);
        if (i < PLANT_PREFIX && !sliderExact(pair, SIX_IRR, MIX_ULP).exact) red++;
      }
      const drift = drewTheSame(cqModels, models, 'CQ02');
      if (drift !== null) probes.push(drift);
      read.push(`CQ02 ${exact} of 240 (every mix one ulp out red on ${red} of the first ${PLANT_PREFIX})`);
      if (exact !== 240) probes.push(`CQ02: ${exact} of 240 bit-exact`);
      if (red === 0) probes.push('CQ02: every mix moved one ulp turned no rig red');
    }
    // The typed rigs: CQ03's dials, CQ04's settings, CQ05's slot settings and CQ07's keyed timelines, each as its control writes it.
    const typed: Array<[string, { spine: string; model: string }, OracleOptions]> = [];
    const cq03 = (slider: Obj, dial: Obj): { spine: string; model: string } => sliderPair([{ name: 'root' }, { name: 'g', parent: 'root', rotation: 30, scaleX: 2 }, { name: 'd', parent: 'g', ...dial }, { name: 'p', parent: 'root' }], [], [{ type: 'slider', name: 'sl', animation: 's', bone: 'd', ...slider }], { s: { bones: { p: { translatex: [{ time: 0, value: 0 }, { time: 2, value: 200 }] } } } });
    for (const [slider, dial] of [
      [{ property: 'rotate', local: true, scale: 0.01 }, { rotation: 10 }], [{ property: 'rotate', local: true, from: 5, to: 0.2, scale: 0.01 }, { rotation: 10 }],
      [{ property: 'rotate', local: true, scale: 0.01 }, { rotation: -50 }], [{ property: 'rotate', local: true, scale: 0.02, loop: true }, { rotation: 150 }],
      [{ property: 'rotate', local: true, scale: 0.01, loop: true }, { rotation: -50 }], [{ property: 'rotate', scale: 0.01 }, { rotation: 10 }],
      [{ property: 'rotate', scale: 0.001 }, { rotation: -50 }], [{ property: 'x', local: true, scale: 0.1 }, { x: 7 }], [{ property: 'x', scale: 0.01 }, { x: 7 }],
      [{ property: 'y', scale: 0.01 }, { x: 7 }], [{ property: 'scaleX', local: true }, { scaleX: 1.5 }], [{ property: 'scaleY' }, { scaleY: 1.5 }],
      [{ property: 'shearY', local: true, scale: 0.01 }, { shearY: 20 }], [{ property: 'x', local: true, scale: 0.1, time: 1.5 }, { x: 7 }],
    ] as Array<[Obj, Obj]>) typed.push(['CQ03', cq03(slider, dial), ONE_SAMPLE]);
    // CQ03's looping dials over a zero-length animation: the one set of rigs its control does not keep, so the only ones not held to a kept model.
    for (const slider of [{ bone: 'd', property: 'x', local: true, loop: true }, { bone: 'd', property: 'x', local: true }, { time: 0.5, loop: true }]) typed.push(['CQ03 zero-length', sliderPair([{ name: 'root' }, { name: 'd', parent: 'root', x: 3 }, { name: 'p', parent: 'root', rotation: 20 }], [], [{ type: 'slider', name: 'sl', animation: 'z', ...slider }], { z: { bones: { p: { rotate: [{ time: 0, value: 45 }] } } } }), ONE_SAMPLE]);
    const PROPS6 = ['rotate', 'x', 'y', 'scaleX', 'scaleY', 'shearY'] as const;
    for (const slider of [{ time: 0.5 }, { time: 0.5, mix: 0.5 }, { time: 0.5, mix: -0.5 }, { time: 0.5, additive: true }, { time: 0.5, additive: true, mix: 0.5 }, { time: 0.9, mix: 0.3 }, { time: -0.2 }, { time: 0.5, mix: 0 }] as Obj[]) {
      const bones: Obj[] = [{ name: 'root' }, { name: 'p', parent: 'root', rotation: 20, x: 3, y: 4, scaleX: 2, scaleY: 0.5, shearX: 5, shearY: 7 }, ...PROPS6.map((p) => ({ name: `r_${p}`, parent: 'root' }))];
      const readers: Obj[] = PROPS6.map((p) => ({ type: 'transform', name: `r_${p}`, bones: [`r_${p}`], source: 'p', localSource: true, localTarget: true, properties: { [p]: { to: { x: {} } } } }));
      typed.push(['CQ04', sliderPair(bones, [], [{ type: 'slider', name: 'sl', animation: 's', ...slider }, ...readers], {
        s: { bones: { p: { rotate: [{ time: 0, value: 0 }, { time: 1, value: 300 }], translate: [{ time: 0, x: 0, y: 0 }, { time: 1, x: 100, y: 50 }], scale: [{ time: 0, x: 1, y: 1 }, { time: 1, x: 5, y: -3 }], shear: [{ time: 0, x: 0, y: 0 }, { time: 1, x: 40, y: 80 }] } } },
        a: { bones: { p: { rotate: [{ time: 0, value: 30 }], translate: [{ time: 0, x: 10, y: -10 }], scale: [{ time: 0, x: 3, y: -2 }], shear: [{ time: 0, x: 11, y: 13 }] } } },
      }), ONE_SAMPLE]);
    }
    const cq05 = (slider: Obj, keys: Keyed[string]): { spine: string; model: string } => sliderPair([{ name: 'root' }], [{ name: 's', bone: 'root', attachment: 'r', color: '80406020', dark: '102030' }], [{ type: 'slider', name: 'sl', animation: 'x', ...slider }], {
      x: { slots: { s: keys } },
      a: { slots: { s: { rgba2: [{ time: 0, light: 'ff0000ff', dark: '00ff00' }], attachment: [{ time: 0, name: 'u' }] } } },
    });
    const twoColour = { rgba2: [{ time: 0, light: '00000000', dark: '000000' }, { time: 1, light: 'ffffffff', dark: 'ffffff' }], attachment: [{ time: 0.4, name: 'q' }] };
    for (const slider of [{ time: 0.5 }, { time: 0.5, mix: 0.5 }, { time: 0.5, mix: 0.5, additive: true }, { time: 0.5, mix: -1 }, { time: 0.5, mix: 2 }, { time: 0.5, mix: 0.01 }, { time: 0.2, mix: 0.5 }, { time: 0.5, mix: 0 }] as Obj[]) typed.push(['CQ05', cq05(slider, twoColour), ONE_SAMPLE]);
    for (const keys of [{ rgb: [{ time: 0.3, color: '00ff00' }], alpha: [{ time: 0.3, value: 0.9 }] }, { rgb2: [{ time: 0.3, light: '00ff00', dark: '0000ff' }], attachment: [{ time: 0.3, name: null }] }] as Keyed[string][]) {
      for (const time of [0.1, 0.5]) typed.push(['CQ05', cq05({ time, mix: 0.5 }, keys), ONE_SAMPLE]);
    }
    {
      const bones: Obj[] = [{ name: 'root' }, { name: 'p', parent: 'root', rotation: 20, x: 5 }, ...amplify('p')];
      const slots: Obj[] = [{ name: 's', bone: 'p', attachment: 'r', color: '80808080' }];
      const constraints: Obj[] = [{ type: 'slider', name: 'free', animation: 'x', time: 0.25, mix: 0.8 }, { type: 'slider', name: 'dial', animation: 'x', bone: 'p', property: 'x', local: true, scale: 0.1, additive: true }];
      const x: SliderAnim = { bones: { p: { rotate: [{ time: 0, value: 0 }, { time: 2, value: 180, curve: 'stepped' }, { time: 2.5, value: 190 }], translatey: [{ time: 0.5, value: 10 }, { time: 1.5, value: -10 }] } }, slots: { s: { rgba: [{ time: 0, color: 'ff000000' }, { time: 2, color: '00ff00ff' }] } } };
      const keys: Keyed = {
        free: { time: [{ time: 0.3, value: 0.1, curve: [0.5, 1.9, 0.8, 0.4] }, { time: 1.1, value: 2.2, curve: 'stepped' }, { time: 1.6 }], mix: [{ time: 0.2, value: 0.3 }, { time: 1.4, curve: [1.5, -0.3, 1.7, 1.2] }, { time: 1.9, value: 0.55555 }] },
        dial: { time: [{ time: 0, value: 2 }], mix: [{ time: 0.7, value: 0.25 }, { time: 1.3 }] },
      };
      typed.push(['CQ07', sliderPair(bones, slots, constraints, { x, a: { bones: { root: { rotate: [{ time: 0, value: 0 }, { time: 2.2, value: 0 }] } }, slider: keys } }), DENSE]);
    }
    const missing = typed.filter(([what, pair]) => what !== 'CQ03 zero-length' && !cqModels.includes(pair.model)).map(([what]) => what);
    if (missing.length > 0) probes.push(`${missing.length} typed rig(s) are none their control wrote (${[...new Set(missing)].join(', ')}) — the copy has drifted`);
    const byControl = new Map<string, [number, number]>();
    let typedRed = 0;
    for (const [what, pair, options] of typed) {
      const r = sliderExact(pair, options);
      const tally = byControl.get(what) ?? [0, 0];
      tally[1]++;
      if (r.exact) tally[0]++;
      else if (probes.length < 3) probes.push(`${what}: ${r.first}`);
      byControl.set(what, tally);
      if (!sliderExact(pair, options, MIX_ULP).exact) typedRed++;
    }
    for (const [what, [exact, n]] of byControl) {
      read.push(`${what} ${exact} of ${n}`);
      if (exact !== n) probes.push(`${what}: ${exact} of ${n} bit-exact`);
    }
    if (typedRed === 0) probes.push('the typed rigs: every mix moved one ulp turned none red');
    const ok = probes.length === 0;
    say(
      'CR11_THE_SLIDER_POPULATIONS_AND_THE_SLIDER_CONTROLS_TYPED_RIGS_READ_BIT_EXACT_THROUGH_THE_RAW_DUMP',
      ok,
      probeDetail(ok, probes, `each control's rigs, seed and samples, both dumpers under --raw at tolerance 0, bones, slots and region vertices: ${read.join(', ')}; every mix one ulp out red on ${typedRed} of the ${typed.length} typed rigs`),
      'issue #993: CQ06 compares on the r6 grid, where issue #991\'s 1–2 ulp mix cannot show, and read 300 of 300 through it; the census read every slider population bit-exact under --raw on the tree #991 left, so each is held there now',
    );
  }

  // --- CR12: a slider population keying mix on 85 % and time on 70 % of bone-less sliders reads bit-exact through --raw, and issue #991's reading planted back is red --
  unit('CR12', () => {
    const probes: string[] = [];
    // Issue #991's scratch generator, brought in: one or two sliders, each a looped dial, an unlooped dial, a bone-less slider or a looped
    // bone-less one; every numeric bone timeline kind in their animations; the sample animation keying the dial and each slider's mix on
    // 85 % of sliders, time on 70 % of the bone-less and 20 % of the dials. #991 drew one seed per rig (99101 on); here the 400 rigs
    // are drawn in turn from the one generator of seed 99101. That is how it landed: nine of those per-rig seeds (99141 the first) were
    // drawn fewer than RG02's 4,096 reference draws and RG02 read them as a false mismatch; since issue #998 RG02 draws every seed and its
    // twin over the larger of its reach and 4,096, so per-rig seeds would no longer trip it, and the single stream is kept as landed.
    const KINDS = ['rotate', 'translate', 'translatex', 'translatey', 'scale', 'scalex', 'scaley', 'shear', 'shearx', 'sheary'];
    const stream = seededRandom(99101);
    const rig = (): { pair: { spine: string; model: string }; options: OracleOptions; tags: string[] } => {
      const rnd = stream;
      const R = within(rnd);
      const pick = pickOf(rnd);
      const bones: Obj[] = [{ name: 'root' }, { name: 'g', parent: 'root', rotation: R(-180, 180), scaleX: R(0.5, 2) * pick([1, -1]), shearY: R(-20, 20) }];
      for (let k = 1; k <= 5; k++) {
        const b: Obj = { name: `b${k}`, parent: pick(['g', ...bones.slice(2).map((x) => x.name as string)]), x: R(-40, 40), y: R(-40, 40), rotation: R(-180, 180), length: R(5, 50) };
        bones.push(rnd() < 0.5 ? skewed(rnd, b) : b);
      }
      bones.push({ name: 'dial', parent: 'g', x: R(-20, 20), rotation: R(-100, 100), scaleX: R(0.2, 2), scaleY: R(0.2, 2), shearY: R(-20, 20) });
      bones.push(...amplify('b1'), ...amplify('b3'), ...amplify('b5'));
      const keys = (kind: string): Obj[] => {
        const out: Obj[] = [];
        let t = rnd() < 0.3 ? R(0.05, 0.6) : 0;
        const n = 1 + Math.floor(rnd() * 4);
        const two = kind === 'translate' || kind === 'shear' || kind === 'scale';
        for (let i = 0; i < n; i++) {
          const k: Obj = { time: Math.round(t * 1000) / 1000 };
          if (two) Object.assign(k, kind === 'scale' ? { x: R(-2, 2.5), y: R(-2, 2.5) } : { x: R(-40, 40), y: R(-40, 40) });
          else k.value = kind.startsWith('scale') ? R(-2, 2.5) : kind === 'rotate' ? R(-200, 200) : R(-40, 40);
          if (i < n - 1 && rnd() < 0.35) k.curve = rnd() < 0.3 ? 'stepped' : Array.from({ length: (two ? 2 : 1) * 4 }, (_v, j) => (j % 2 === 0 ? Math.round((t + 0.1) * 1000) / 1000 : R(-50, 50)));
          out.push(k);
          t += R(0.1, 0.6);
        }
        return out;
      };
      const tags: string[] = [];
      const constraints: Obj[] = [];
      const anims: Record<string, SliderAnim> = {};
      for (let s = 0, nsl = 1 + Math.floor(rnd() * 2); s < nsl; s++) {
        const ab: Keyed = {};
        for (let j = 0, n = 1 + Math.floor(rnd() * 3); j < n; j++) {
          const b = pick(['b1', 'b2', 'b3', 'b4', 'b5']);
          ab[b] = { ...(ab[b] ?? {}), [pick(KINDS)]: keys('') };
        }
        // The generator drew each timeline's keys once before its kind was known and again after; both draws are kept, as #991's generator made them.
        for (const b of Object.keys(ab)) for (const k of Object.keys(ab[b])) ab[b][k] = keys(k);
        anims[`sa${s}`] = { bones: ab };
        const c: Obj = { type: 'slider', name: `sl${s}`, animation: `sa${s}` };
        const shape = pick(['loopdial', 'loopdial', 'dial', 'free', 'loopfree']);
        tags.push(shape);
        if (shape === 'loopdial' || shape === 'loopfree') c.loop = true;
        if (rnd() < 0.3) c.additive = true;
        if (rnd() < 0.6) c.mix = pick([1, 0, R(0, 1), R(-1, 2), R(0, 1)]);
        if (shape.endsWith('dial')) {
          Object.assign(c, { bone: 'dial', property: pick([...TRANSFORM_PROPERTIES]), scale: pick([R(0.001, 0.05), R(-0.05, -0.001), R(0.1, 1)]) });
          if (rnd() < 0.4) c.local = true;
          if (rnd() < 0.5) c.from = R(-50, 50);
          if (rnd() < 0.6) c.to = R(0, 1);
        } else if (rnd() < 0.8) c.time = R(-0.5, 3);
        constraints.push(c);
      }
      const sample: SliderAnim = { bones: { dial: { rotate: keys('rotate'), ...(rnd() < 0.5 ? { scalex: keys('scalex') } : {}) } } };
      const slider: Keyed = {};
      for (const c of constraints) {
        const tls: Keyed[string] = {};
        const onDial = c.bone !== undefined;
        const mixKeyed = rnd() < 0.85;
        const timeKeyed = !onDial ? rnd() < 0.7 : rnd() < 0.2;
        const k2 = (lo: number, hi: number): Obj[] => {
          const t0 = R(0, 0.5);
          const ks: Obj[] = [{ time: t0, value: R(lo, hi) }];
          const cv = rnd();
          if (cv < 0.3) ks[0].curve = [Math.round((t0 + 0.1) * 1000) / 1000, R(-1, 2), 0.9, R(-1, 2)];
          else if (cv < 0.4) ks[0].curve = 'stepped';
          ks.push({ time: 1.2, ...(rnd() < 0.8 ? { value: R(lo, hi) } : {}) });
          if (rnd() < 0.3) ks.push({ time: 1.7, value: R(lo, hi) });
          return ks;
        };
        if (mixKeyed) {
          tls.mix = k2(-0.5, 1.5);
          tags.push('mixkey');
        }
        if (timeKeyed) {
          tls.time = k2(-0.2, 2.5);
          tags.push(onDial ? 'timekey-ignored' : 'timekey');
        }
        if (Object.keys(tls).length > 0) slider[c.name as string] = tls;
      }
      if (Object.keys(slider).length > 0) sample.slider = slider;
      anims.a = sample;
      const pair = sliderPair(bones, [{ name: 's0', bone: 'b1', attachment: 'q' }], constraints, anims);
      return { pair, options: { phase: pick(['irr', 'irr', 'off', 'grid']), samples: 8, skin: 'all', physics: 'none', dt: null, raw: true }, tags };
    };
    const N = 400;
    let exact = 0;
    let red = 0;
    let keyedRigs = 0;
    const byTag = new Map<string, [number, number]>();
    for (let i = 0; i < N; i++) {
      const { pair, options, tags } = rig();
      const r = sliderExact(pair, options);
      if (r.exact) exact++;
      else if (probes.length < 3) probes.push(`rig ${i}: ${r.first}`);
      for (const t of new Set(tags)) {
        const tally = byTag.get(t) ?? [0, 0];
        tally[1]++;
        byTag.set(t, tally);
      }
      if (!tags.includes('mixkey') && !tags.includes('timekey')) continue;
      keyedRigs++;
      const planted = sliderExact(pair, options, sliderAsKeyed(pair, options));
      if (!planted.exact) {
        red++;
        for (const t of new Set(tags)) (byTag.get(t) as [number, number])[0]++;
      }
    }
    if (exact !== N) probes.push(`${exact} of ${N} bit-exact`);
    if (red === 0) probes.push('issue #991\'s time and mix as keyed, planted, turned no rig red');
    const tagLine = [...byTag.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([t, [r, n]]) => `${t} ${r} of ${n}`).join(', ');
    const ok = probes.length === 0;
    say(
      'CR12_A_SLIDER_POPULATION_KEYING_MIX_AND_TIME_READS_BIT_EXACT_THROUGH_THE_RAW_DUMP_AND_ISSUE_991S_READING_IS_RED',
      ok,
      probeDetail(ok, probes, `${exact} of ${N} rigs drawn in turn from seed 99101, bit-exact under --raw at tolerance 0 at 8 irrational, offset or grid samples, on setup and sampled bones, slots and region vertices — one or two sliders each, looped and unlooped dials on every property and bone-less sliders, every numeric bone timeline kind, mix and time keyed; issue #991's time and mix as keyed, planted, red on ${red} of the ${keyedRigs} rigs keying either (red of rigs, by shape and key: ${tagLine})`),
      'issue #993 ask 4: the population issue #991 was closed on, brought into the tree — richer than CQ06\'s (mix keyed on 85 % of sliders, time on 70 % of the bone-less), the rigs where #991\'s rule is about one in three',
    );
  });

  // --- CR13: the path populations read bit-exact through --raw — CP02's walk, CP03's and CP06's probes, CP07's rigs, CP08's timelines and CP13's orders --
  if (parent) {
    const probes: string[] = [];
    const read: string[] = [];
    const tally = (what: string, n: number, each: (i: number) => { pair: { spine: string; model: string }; options: OracleOptions }): void => {
      let exact = 0;
      let red = 0;
      for (let i = 0; i < n; i++) {
        const { pair, options } = each(i);
        const r = pathExact(pair, options);
        if (r.exact) exact++;
        else if (probes.length < 3) probes.push(`${what} ${i}: ${r.first}`);
        if (i < PLANT_PREFIX && !pathExact(pair, options, MIX_ULP).exact) red++;
      }
      read.push(`${what} ${exact} of ${n} (every mix one ulp out red on ${red} of the first ${Math.min(n, PLANT_PREFIX)})`);
      if (exact !== n) probes.push(`${what}: ${exact} of ${n} bit-exact`);
      if (red === 0) probes.push(`${what}: every mix moved one ulp turned none red`);
    };
    // CP02's walk: one bone over a grid of positions.
    const walk: Array<{ spine: string; model: string }> = [];
    for (const knots of [3, 4]) for (const closed of [false, true]) for (const constantSpeed of [true, false]) for (const positionMode of ['percent', 'fixed']) {
      const xy = closed ? WALK_POINTS[knots].slice(0, knots * 6) : WALK_POINTS[knots];
      for (let i = 0; i <= 20; i++) walk.push(walkPair(xy, { closed, constantSpeed, lengths: pathLengthsOf(xy) }, { positionMode, position: positionMode === 'percent' ? Math.round((-0.25 + i * 0.075) * 1000) / 1000 : -80 + i * 30 }));
    }
    tally('CP02 position', walk.length, (i) => ({ pair: walk[i], options: ONE_SAMPLE }));
    // CP03's generator function, from its seed.
    const cp03 = mix32(93803);
    tally('CP03 probe', 600, () => ({ pair: pathPair(pathProbe(cp03)), options: ONE_SAMPLE }));
    // CP06's weighted population: CP03's generator, every path bound to w1.
    const cp06 = mix32(60606);
    tally('CP06 weighted probe', 300, () => {
      const spec = pathProbe(cp06);
      const att = spec.paths.s.p;
      if (att.weighted === undefined) att.weighted = (att.xy ?? []).reduce<Array<Array<{ bone: string; x: number; y: number; w: number }>>>((acc, v, i, xy) => (i % 2 === 0 ? [...acc, [{ bone: 'w1', x: v, y: xy[i + 1], w: 1 }]] : acc), []);
      delete att.xy;
      return { pair: pathPair(spec), options: ONE_SAMPLE };
    });
    // CP07's generator, from its seed: path, ik and transform in random order.
    const cp07Pairs: Array<{ spine: string; model: string }> = [];
    {
      const rnd = mix32(70707);
      const R = within(rnd);
      const pick = pickOf(rnd);
      const draw = (): { spine: string; model: string } | null => {
        const bones: Obj[] = [{ name: 'root' }];
        for (let k = 1; k <= 9; k++) {
          const b: Obj = { name: `b${k}`, parent: k === 1 ? 'root' : pick(bones.map((x) => x.name as string)), x: R(-40, 40), y: R(-40, 40), rotation: R(-180, 180), length: R(5, 60) };
          if (rnd() < 0.2) b.inherit = pick(MODES5.slice(1));
          bones.push(rnd() < 0.5 ? skewed(rnd, b) : b);
        }
        const parentOf = new Map(bones.map((b) => [b.name as string, b.parent as string | undefined]));
        const below = (top: string, x: string): boolean => {
          for (let at = parentOf.get(x); at !== undefined; at = parentOf.get(at)) if (at === top) return true;
          return false;
        };
        const names = bones.slice(1).map((b) => b.name as string);
        const closed = rnd() < 0.4;
        const curves = 1 + Math.floor(rnd() * 3);
        const points = closed ? 3 * curves : 3 * (curves + 1);
        const local: number[] = [];
        for (let i = 0; i < points; i++) local.push(R(-80, 80), R(-80, 80));
        const att: PathAttachmentSpec = { lengths: pathLengthsOf(local), ...(closed ? { closed: true } : {}), ...(rnd() < 0.5 ? { constantSpeed: false } : {}) };
        if (rnd() < 0.5) att.weighted = local.reduce<Array<Array<{ bone: string; x: number; y: number; w: number }>>>((acc, v, i) => (i % 2 === 0 ? [...acc, [{ bone: pick(names), x: v, y: local[i + 1], w: 0.5 }, { bone: pick(names), x: R(-80, 80), y: R(-80, 80), w: 0.5 }]] : acc), []);
        else att.xy = local;
        const constraints: Obj[] = [];
        for (let k = 0, count = 2 + Math.floor(rnd() * 4); k < count; k++) {
          const kind = pick(['path', 'path', 'ik1', 'ik2', 'transform']);
          if (kind === 'path') {
            const bs = [pick(names)];
            for (let j = 0; j < 3 && rnd() < 0.6; j++) {
              const kids = names.filter((x) => parentOf.get(x) === bs[bs.length - 1]);
              if (kids.length === 0) break;
              bs.push(pick(kids));
            }
            const c: Obj = { type: 'path', name: `k${k}`, bones: bs, slot: 's', rotateMode: pick(['tangent', 'chain', 'chainScale']), spacingMode: pick(['length', 'fixed', 'percent', 'proportional']), positionMode: pick(['percent', 'fixed']) };
            c.position = c.positionMode === 'percent' ? R(-0.2, 1.2) : R(-30, 300);
            c.spacing = c.spacingMode === 'percent' || c.spacingMode === 'proportional' ? R(-0.1, 0.4) : R(-10, 40);
            if (rnd() < 0.3) c.rotation = R(-90, 90);
            for (const m of ['mixRotate', 'mixX', 'mixY']) if (rnd() < 0.3) c[m] = pick([0, R(0, 1)]);
            constraints.push(c);
          } else if (kind === 'ik2') {
            const child = pick(names.filter((x) => parentOf.get(x) !== 'root'));
            if (child === undefined) continue;
            const parent = parentOf.get(child) as string;
            const targets = names.filter((x) => x !== parent && x !== child && !below(parent, x));
            if (targets.length > 0) constraints.push({ type: 'ik', name: `k${k}`, bones: [parent, child], target: pick(targets), mix: pick([1, R(0, 1)]), bendPositive: rnd() < 0.5 });
          } else if (kind === 'ik1') {
            const b = pick(names);
            const targets = names.filter((x) => x !== b && !below(b, x));
            if (targets.length > 0) constraints.push({ type: 'ik', name: `k${k}`, bones: [b], target: pick(targets), mix: pick([1, R(0, 1)]) });
          } else {
            const b = pick(names);
            const sources = names.filter((x) => x !== b && !below(b, x));
            const props = [...TRANSFORM_PROPERTIES];
            if (sources.length > 0) constraints.push({ type: 'transform', name: `k${k}`, bones: [b], source: pick(sources), properties: { [pick(props)]: { to: { [pick(props)]: {} } } }, ...(rnd() < 0.3 ? { localTarget: true } : {}) });
          }
        }
        if (!constraints.some((c) => c.type === 'path')) return null;
        return pathPair({ bones: [...bones, ...names.flatMap((x) => amplify(x))], slots: [{ name: 's', bone: pick(names), attachment: 'p' }], paths: { s: { p: att } }, constraints });
      };
      while (cp07Pairs.length < 200) {
        const pair = draw();
        if (pair !== null) cp07Pairs.push(pair);
      }
    }
    const cp07Drift = drewTheSame(pathProbeModels, cp07Pairs.map((p) => p.model), 'CP07');
    if (cp07Drift !== null) probes.push(cp07Drift);
    tally('CP07 rig', cp07Pairs.length, (i) => ({ pair: cp07Pairs[i], options: ONE_SAMPLE }));
    // CP08's timelines, at its 200 dense samples.
    const cp08: Array<{ spine: string; model: string }> = [];
    {
      const xy = [-30, 0, 0, 0, 30, 40, 60, 40, 90, 40, 120, -20, 150, 0, 180, 0, 210, 0];
      const timelines: Array<Record<string, Obj[]>> = [
        { position: [{ time: 0, value: 0 }, { time: 1, value: 1 }] },
        { position: [{ time: 0.2, value: 0.1, curve: [0.4, 0.9, 0.7, 0.2] }, { time: 1.3, value: 0.8 }] },
        { position: [{ time: 0, value: 0.2, curve: 'stepped' }, { time: 0.5, value: 0.6 }, { time: 1, value: 0.9 }] },
        { position: [{ time: 0.1 }, { time: 0.9, value: 0.7 }] },
        { spacing: [{ time: 0, value: 0 }, { time: 1, value: 15, curve: [1.2, 3, 1.6, 12] }, { time: 2, value: -5 }] },
        { mix: [{ time: 0, mixRotate: 0, mixX: 0, mixY: 0 }, { time: 1, mixRotate: 1, mixX: 0.5, mixY: 0.2, curve: [1.2, 1, 1.5, 0, 1.1, 0.5, 1.3, 1, 1.4, 0.2, 1.6, 0.9] }, { time: 2, mixRotate: 0.3, mixX: 1, mixY: 1 }] },
        { mix: [{ time: 0.2, mixX: 0.4 }, { time: 1, mixRotate: 0.2 }, { time: 1.5 }] },
        { position: [{ time: 0, value: 0.9 }, { time: 2, value: 0.05 }], spacing: [{ time: 0.5, value: 4 }, { time: 1.5, value: 30 }], mix: [{ time: 0, mixRotate: 1, mixX: 1, mixY: 1 }, { time: 2, mixRotate: 0.5, mixX: 0.7, mixY: 0.1 }] },
      ];
      for (const rotateMode of ['tangent', 'chain', 'chainScale']) for (const keys of timelines) {
        cp08.push(pathPair({
          bones: [{ name: 'root' }, { name: 'b', parent: 'root', length: 20 }, { name: 'c', parent: 'b', x: 20, length: 20 }, ...amplify('b'), ...amplify('c')],
          slots: [{ name: 's', bone: 'root', attachment: 'p' }],
          paths: { s: { p: { xy, lengths: pathLengthsOf(xy) } } },
          constraints: [{ type: 'path', name: 'k', bones: ['b', 'c'], slot: 's', position: 0.3, spacing: 2, rotateMode, mixX: 0.8 }],
          keys: { k: keys },
        }));
      }
    }
    const cp08Drift = drewTheSame(pathProbeModels, cp08.map((p) => p.model), 'CP08');
    if (cp08Drift !== null) probes.push(cp08Drift);
    tally('CP08 keyed skeleton', cp08.length, (i) => ({ pair: cp08[i], options: DENSE }));
    // CP13's orders of physics, slider, ik and transform around a weighted path, as its control writes them.
    {
      const bones: Obj[] = [
        { name: 'root' }, { name: 'sp', parent: 'root', x: 5, rotation: 10 }, { name: 'sb', parent: 'sp', x: 3, y: 4, rotation: 20 },
        { name: 'sc', parent: 'sb', x: 7, rotation: 5 }, { name: 'w1', parent: 'root', x: 1, y: 2 }, { name: 'o', parent: 'root', x: -4 },
        { name: 'b', parent: 'root', length: 10 }, ...amplify('b'),
      ];
      const points = [[-10, 0], [0, 0], [10, 20], [60, 30], [90, 0], [100, -5]];
      const w1 = bones.findIndex((b) => b.name === 'w1');
      const spineAtt = { type: 'path', vertexCount: 6, vertices: points.flatMap(([x, y]) => [1, w1, x, y, 1]), lengths: [100, 200] };
      const modelAtt = { kind: 'path', vertexCount: 6, vertices: { weighted: true, bindings: points.map(([x, y]) => [{ bone: 'w1', x, y, weight: 1 }]) }, lengths: [100, 200] };
      type Keys = Record<string, Record<string, Obj[]>>;
      const orderPair = (before: Obj[], anims: Record<string, Keys>, after: Obj[] = []): { spine: string; model: string } => {
        const constraints = [...before, { type: 'path', name: 'k', bones: ['b'], slot: 's', rotation: 30 }, ...after];
        const all: Record<string, Keys> = { a: { o: { rotate: [{ time: 0, value: 1 }, { time: 1, value: 2 }] } }, ...anims };
        const spine = { skeleton: { spine: '4.3.13' }, bones, slots: [{ name: 's', bone: 'sb', attachment: 'p' }], constraints, skins: [{ name: 'default', attachments: { s: { p: spineAtt } } }], animations: Object.fromEntries(Object.entries(all).map(([n, k]) => [n, { bones: k }])) };
        const model = {
          spec: 'rigc-compiled/1', referenceScale: UNSTATED_REFERENCE_SCALE, bones, slots: [{ name: 's', bone: 'sb', setup: 'p' }],
          skins: [{ name: 'default', bones: [], constraints: {}, attachments: { s: { p: modelAtt } } }],
          constraints: constraints.map(({ type, name, ...c }) => ({ kind: type, name, declaredIn: 'rig', ...c })), events: [],
          animations: Object.entries(all).map(([name, k]) => ({ name, duration: 0, bones: Object.entries(k).map(([n, tls]) => ({ name: n, timelines: Object.entries(tls).map(([t, keys]) => ({ name: t, keys })) })), slots: [], constraints: { ik: [], transform: [], path: [], physics: [], slider: [] }, attachments: [], drawOrder: [], events: [] })),
          images: [], pageGrids: [], droppedStates: [], absentParts: [], meshBones: {}, meshes: {}, physics: [], deformTransforms: [], trackDerivations: [], rig: {}, spine: { sha256: FORGED_SPINE_SHA256 },
        };
        return { spine: JSON.stringify(spine), model: JSON.stringify(model) };
      };
      const phys = (bone: string): Obj => ({ type: 'physics', name: `ph_${bone}`, bone, rotate: 1, x: 1 });
      const slide = (dial: string | null): Obj => (dial === null ? { type: 'slider', name: 'sl', animation: 'x', time: 0.5 } : { type: 'slider', name: 'sl', animation: 'x', bone: dial, property: 'rotate', scale: 0.01, local: true });
      const keys = (bone: string, flip: boolean): Record<string, Keys> => ({ x: { [bone]: flip ? { scale: [{ time: 0, x: -1, y: 1 }] } : { rotate: [{ time: 0, value: 40 }] } } });
      const readsSc = { type: 'transform', name: 't2', bones: ['o'], source: 'sc', mixRotate: 0.5 };
      // Each case with the reading spine-core gave; the rejected rule each one separates is named beside it.
      const cases: Array<[string, { spine: string; model: string }, 'turned' | 'negated']> = [
        ['the path alone', orderPair([], {}), 'negated'],
        ['a transform on sb', orderPair([{ type: 'transform', name: 't', bones: ['sb'], source: 'o', mixRotate: 0.5 }], {}), 'turned'],
        ['physics on sb (physics ordering nothing misses)', orderPair([phys('sb')], {}), 'turned'],
        ['physics on sb\'s parent', orderPair([phys('sp')], {}), 'negated'],
        ['physics on sb\'s child (its parents ordered first)', orderPair([phys('sc')], {}), 'turned'],
        ['physics on another bone', orderPair([phys('o')], {}), 'negated'],
        ['physics on sb after the path', orderPair([], {}, [phys('sb')]), 'negated'],
        ['a slider keying sb (a slider ordering its keyed bones misses)', orderPair([slide(null)], keys('sb', false)), 'negated'],
        ['a slider keying sb\'s child', orderPair([slide(null)], keys('sc', false)), 'negated'],
        ['a slider on dial sb (a slider ordering its dial misses)', orderPair([slide('sb')], keys('o', false)), 'negated'],
        ['a slider on dial sc', orderPair([slide('sc')], keys('o', false)), 'negated'],
        ['physics on sb, then a slider reflecting sp', orderPair([phys('sb'), slide(null)], keys('sp', true)), 'turned'],
        ['physics on sb, a slider reflecting sp, a transform reading sc (a slider resetting nothing misses)', orderPair([phys('sb'), slide(null), readsSc], keys('sp', true)), 'negated'],
        ['physics on sb, a slider reflecting sb, a transform reading sc (a slider resetting only below its bones misses)', orderPair([phys('sb'), slide(null), readsSc], keys('sb', true)), 'negated'],
        ['physics on sb, a slider reflecting sb, physics on sc', orderPair([phys('sb'), slide(null), phys('sc')], keys('sb', true)), 'negated'],
        ['physics on sb, a slider on dial sp, a transform reading sc (a dial is not reset)', orderPair([phys('sb'), slide('sp'), readsSc], keys('o', false)), 'turned'],
        ['physics on sc, a slider keying sc, a transform reading sb', orderPair([phys('sc'), slide(null), { type: 'transform', name: 't2', bones: ['o'], source: 'sb', mixRotate: 0.5 }], keys('sc', false)), 'turned'],
        ['an ik on sp, then physics on sc', orderPair([{ type: 'ik', name: 'i', bones: ['sp'], target: 'o', mix: 0.5 }, phys('sc')], {}), 'turned'],
      ];
      tally('CP13 order', cases.length, (i) => ({ pair: cases[i][1], options: { phase: 'grid', samples: 3, skin: 'all', physics: 'none', dt: null } }));
    }
    const ok = probes.length === 0;
    say(
      'CR13_THE_PATH_POPULATIONS_READ_BIT_EXACT_THROUGH_THE_RAW_DUMP',
      ok,
      probeDetail(ok, probes, `each control's rigs, seed and samples, both dumpers under --raw at tolerance 0, the paths and pathAttachments blocks included: ${read.join(', ')}`),
      'issue #993: the path controls compare on the r6 grid, and #984\'s rule was one a population reached and the corpus did not; the census read every path population bit-exact under --raw, so each is held there now',
    );
  }

  // --- CR14: the ik and transform timelines at a sample and CK07's stepped physics population read bit-exact through --raw --
  if (parent) {
    const probes: string[] = [];
    const read: string[] = [];
    // CC08's keyed skeleton, at its 200 dense samples and at the grid.
    {
      const bones: Obj[] = [
        { name: 'root' }, { name: 'hip', parent: 'root', x: 10, y: 40, rotation: 5 },
        { name: 'thigh', parent: 'hip', rotation: -80, length: 40.12345, scaleX: 1.01 }, { name: 'shin', parent: 'thigh', x: 40.12345, y: 2.5, length: 38.54321 }, { name: 'foot', parent: 'root', x: 30, y: -20 },
        { name: 'arm', parent: 'hip', x: 5, y: 10, rotation: 30, length: 25.33333 }, { name: 'hand', parent: 'root', x: -30, y: 70 },
        { name: 'aim', parent: 'root', x: 12.34567, y: 5.4321, rotation: 33.33333 }, { name: 'head', parent: 'hip', x: 3, y: 30, rotation: 90 },
        ...amplify('thigh'), ...amplify('shin'), ...amplify('head'),
      ];
      const constraints: Obj[] = [
        { type: 'ik', name: 'leg', bones: ['thigh', 'shin'], target: 'foot', bendPositive: false, softness: 4.444 },
        { type: 'ik', name: 'reach', bones: ['arm'], target: 'hand', mix: 0.3, compress: true, scaleY: 'volume' },
        { type: 'transform', name: 'look', bones: ['head'], source: 'aim', properties: { rotate: { to: { rotate: {} } }, x: { to: { x: {}, y: { scale: 0.5 } } }, scaleX: { to: { scaleX: {} } } }, mixRotate: 0, mixX: 0, mixScaleX: 0 },
      ];
      const keys = {
        ik: {
          leg: [
            { time: 0.4, mix: 0.2, softness: 1.23457, bendPositive: false, curve: [0.6, 0.93333, 0.8, 1.1, 0.5, 20.12345, 0.9, 3.3] },
            { time: 1.2, mix: 1, softness: 12.34567, bendPositive: true, stretch: true, curve: 'stepped' },
            { time: 1.6, softness: 0.5, bendPositive: false },
            { time: 2.0, mix: 0.55555, softness: 30, compress: true },
          ],
          reach: [{ time: 0, mix: 0.1, compress: true, curve: [0.3, 0.9, 0.7, 0.2, 0.3, 0, 0.7, 0] }, { time: 1, mix: 0.95, stretch: true }, { time: 2.2, mix: 0.4 }],
        },
        transform: {
          look: [
            { time: 0.3 },
            { time: 0.9, mixRotate: 0.5, mixX: 0.33333, curve: [1.0, 0.7, 1.2, 0.1, 1.0, 0.1, 1.2, 0.9, 1.0, 0.2, 1.2, 0.8, 1.0, 0.4, 1.2, 0.6, 1.0, 0.6, 1.2, 0.3, 1.0, 1.5, 1.2, -0.5] },
            { time: 1.5, mixRotate: 1, mixX: 1, mixY: 0, mixScaleX: 2, mixScaleY: 0, mixShearY: 1 },
            { time: 2.4, mixRotate: 0.25 },
          ],
        },
      };
      const pair = constraintPair(bones, constraints, { ...keys, bones: { root: { rotate: [{ time: 0, value: 0 }, { time: 2.4, value: 0 }] } } });
      if (!probeModels.includes(pair.model)) probes.push('CC08: the typed skeleton is none its control wrote — the copy has drifted');
      let exact = 0;
      let red = 0;
      for (const options of [{ ...DENSE, raw: true }, { ...GRID9, raw: true }]) {
        const c = constraintCompare(pair, options);
        if (c.identical) exact++;
        else probes.push(`CC08 at ${options.phase} ${options.samples}: ${c.first}`);
        if (!constraintCompare(pair, options, MIX_ULP).identical) red++;
      }
      read.push(`CC08 ${exact} of 2 samplings (200 dense and the grid; every mix one ulp out red on ${red})`);
      if (red === 0) probes.push('CC08: every mix moved one ulp turned neither sampling red');
    }
    // CK07's generator, from its seed: physics stepped among ik and transform.
    {
      const rnd = seededRandom(95631);
      const R = within(rnd);
      const pick = pickOf(rnd);
      const N = 150;
      const models: string[] = [];
      let exact = 0;
      let red = 0;
      for (let i = 0; i < N; i++) {
        const bones: Obj[] = [{ name: 'root' }];
        for (let j = 1; j <= 6; j++) {
          const b: Obj = { name: `b${j}`, parent: j === 1 ? 'root' : pick(bones.map((x) => x.name as string)), x: R(-40, 40), y: R(-40, 40), rotation: R(-180, 180), length: R(5, 60) };
          if (rnd() < 0.3) Object.assign(b, { scaleX: pick([1, -1]) * R(0.3, 2), scaleY: pick([1, -1]) * R(0.3, 2), shearX: R(-30, 30), shearY: R(-30, 30) });
          if (rnd() < 0.2) b.inherit = 'onlyTranslation';
          bones.push(b);
        }
        const names = bones.slice(1).map((b) => b.name as string);
        bones.push(...amplify(names[names.length - 1]), ...amplify(names[2]));
        const parentOf = new Map(bones.map((b) => [b.name as string, b.parent as string | undefined]));
        const below = (top: string, n: string): boolean => {
          for (let at = parentOf.get(n); at !== undefined; at = parentOf.get(at)) if (at === top) return true;
          return false;
        };
        const constraints: Obj[] = [];
        const physics: Keyed = {};
        for (let k = 0, n = 1 + Math.floor(rnd() * 5); k < n; k++) {
          const kind = k === 0 ? 'physics' : pick(['physics', 'physics', 'ik', 'transform']);
          if (kind === 'physics') {
            const c: Obj = { type: 'physics', name: `k${k}`, bone: pick(names), ...someComponents(rnd) };
            for (const f of ['inertia', 'strength', 'damping', 'mass', 'wind', 'gravity', 'mix', 'limit', 'fps']) if (rnd() < 0.4) c[f] = settingValue(rnd, f);
            for (const f of ['inertia', 'strength', 'damping', 'mass', 'wind', 'gravity', 'mix']) if (rnd() < 0.3) c[`${f}Global`] = true;
            if (rnd() < 0.1) c.skin = true;
            constraints.push(c);
            if (rnd() < 0.6) {
              const tl: Record<string, Obj[]> = {};
              for (const f of ['inertia', 'strength', 'damping', 'mass', 'wind', 'gravity', 'mix', 'reset']) if (rnd() < 0.3) tl[f] = f === 'reset' ? [{ time: R(0.05, 0.95) }] : [{ time: R(0, 0.4), value: settingValue(rnd, f), ...(rnd() < 0.3 ? { curve: 'stepped' } : {}) }, { time: R(0.5, 1), value: settingValue(rnd, f) }];
              if (Object.keys(tl).length > 0) physics[c.name as string] = tl;
            }
          } else if (kind === 'ik') {
            const b = pick(names);
            const targets = names.filter((n) => n !== b && !below(b, n));
            if (targets.length > 0) constraints.push({ type: 'ik', name: `k${k}`, bones: [b], target: pick(targets), mix: pick([1, R(0, 1)]) });
          } else {
            const b = pick(names);
            const sources = names.filter((n) => n !== b && !below(b, n));
            if (sources.length > 0) constraints.push({ type: 'transform', name: `k${k}`, bones: [b], source: pick(sources), properties: { rotate: { to: { rotate: {} } } }, ...(rnd() < 0.4 ? { localTarget: true } : {}) });
          }
        }
        if (rnd() < 0.5) physics[''] = { [pick(['inertia', 'strength', 'damping', 'wind', 'gravity', 'mix'])]: [{ time: R(0, 0.4), value: R(0.1, 1) }, { time: R(0.5, 1), value: R(0.1, 1) }] };
        const anims: Record<string, StepAnim> = {
          a: { bones: { [pick(names)]: { rotate: [{ time: 0, value: R(-90, 90) }, { time: 1, value: R(-90, 90) }] }, [pick(names)]: { translate: [{ time: 0, x: R(-30, 30), y: R(-30, 30) }, { time: R(0.2, 0.8), x: R(-30, 30), y: R(-30, 30) }, { time: 1, x: 0, y: 0 }] } }, ...(Object.keys(physics).length > 0 ? { physics } : {}) },
          b: { bones: { [pick(names)]: { translate: [{ time: 0, x: 0, y: 0 }, { time: 0.5, x: R(-50, 50), y: R(-50, 50) }] } } },
        };
        const pair = stepPair(bones, constraints, anims);
        models.push(pair.model);
        const options: OracleOptions = { ...stepOptions(pick([...STEP_DTS, R(0.005, 0.05)]), 9, pick(['grid', 'irr'])), raw: true };
        const c = stepCompare(pair, options);
        if (c.identical && posedSkips(c).length === 0) exact++;
        else if (probes.length < 3) probes.push(`CK07 rig ${i}: ${posedSkips(c).join('; ') || c.first}`);
        if (i < PLANT_PREFIX && !stepCompare(pair, options, MIX_ULP).identical) red++;
      }
      const drift = drewTheSame(ckModels, models, 'CK07');
      if (drift !== null) probes.push(drift);
      read.push(`CK07 ${exact} of ${N} stepped (every mix one ulp out red on ${red} of the first ${PLANT_PREFIX})`);
      if (exact !== N) probes.push(`CK07: ${exact} of ${N} bit-exact`);
      if (red === 0) probes.push('CK07: every mix moved one ulp turned no rig red');
    }
    const ok = probes.length === 0;
    say(
      'CR14_THE_IK_AND_TRANSFORM_TIMELINES_AT_A_SAMPLE_AND_THE_STEPPED_PHYSICS_POPULATION_READ_BIT_EXACT_THROUGH_THE_RAW_DUMP',
      ok,
      probeDetail(ok, probes, `each control's rigs, seed and samples, both dumpers under --raw at tolerance 0: ${read.join(', ')}`),
      'issue #993: CC08 and CK07 compare on the r6 grid; CR07 reads a stepped physics population raw, but not CK07\'s (onlyTranslation bones, skin-required constraints, the timeline naming no constraint, a free dt), and the census read both bit-exact',
    );
  }

  // --- CR15: the deform, sequence and draw-order populations and CP05's stated lengths read bit-exact through --raw --
  if (parent) {
    const probes: string[] = [];
    const read: string[] = [];
    /** A deform timeline's array one ulp out on every value — planted, a gap only the raw reading sees. */
    const deformUlp: TimelinePlant = { deform: (vertices, keys, t) => deformAt(vertices, keys, t)?.map(ulpOut) ?? null };
    const run = (what: string, pairs: Array<{ spine: string; model: string; atlas: string }>, options: OracleOptions, plant: TimelinePlant, plantName: string): void => {
      const drift = drewTheSame(cdModels, pairs.slice(0, 3).map((p) => p.model), what);
      if (drift !== null) probes.push(drift);
      let exact = 0;
      let red = 0;
      pairs.forEach((pair, i) => {
        const c = remainderCompare(pair, { ...options, raw: true });
        if (c.identical && blocksSkipped(c).length === 0) exact++;
        else if (probes.length < 3) probes.push(`${what} probe ${i}: ${blocksSkipped(c).join('; ') || c.first}`);
        if (!remainderCompare(pair, { ...options, raw: true }, plant).identical) red++;
      });
      read.push(`${what} ${exact} of ${pairs.length} (${plantName}, planted, red on ${red})`);
      if (exact !== pairs.length) probes.push(`${what}: ${exact} of ${pairs.length} bit-exact`);
      if (red === 0) probes.push(`${what}: ${plantName}, planted, turned none red`);
    };
    // CD03's generator, from its seed: unweighted deforms.
    {
      const rnd = seededRandom(9553);
      const D = dec5(rnd);
      const pairs = Array.from({ length: 40 }, () => {
        const mesh = randomMesh(rnd, 4 + Math.floor(rnd() * 3), false, []);
        return remainderPair({
          bones: [{ name: 'root' }, { name: 'b', parent: 'root', rotation: D(-180, 180), scaleX: D(0.3, 2), scaleY: D(-2, 2), shearX: D(-30, 30), x: D(-20, 20), y: D(-20, 20) }],
          slots: [{ name: 's', bone: 'b', attachment: 'm' }],
          skins: { default: { s: { m: mesh } } },
          anims: { a: { deform: [{ slot: 's', attachment: 'm', keys: randomDeformKeys(rnd, deformLengthOf(mesh)) }] } },
        });
      });
      run('CD03', pairs, FORTY_IRR, deformUlp, 'every deformed value one ulp out');
    }
    // CD04's generator, from its seed: weighted deforms under an animated bone.
    {
      const rnd = seededRandom(9554);
      const D = dec5(rnd);
      const pairs = Array.from({ length: 40 }, () => {
        const bones: Obj[] = [
          { name: 'root' }, { name: 'b0', parent: 'root', rotation: D(-180, 180), scaleX: D(0.3, 2), x: D(-20, 20), y: D(-20, 20) },
          { name: 'b1', parent: 'b0', rotation: D(-180, 180), scaleY: D(-2, 2), shearX: D(-30, 30), x: D(-20, 20) }, { name: 'b2', parent: 'root', rotation: D(-180, 180), x: D(-20, 20) },
        ];
        const mesh = randomMesh(rnd, 3 + Math.floor(rnd() * 3), true, ['b0', 'b1', 'b2']);
        return remainderPair({
          bones, slots: [{ name: 's', bone: 'root', attachment: 'm' }], skins: { default: { s: { m: mesh } } },
          anims: { a: { deform: [{ slot: 's', attachment: 'm', keys: randomDeformKeys(rnd, deformLengthOf(mesh)) }], bones: { b1: { rotate: [{ time: 0, value: 0 }, { time: 2, value: D(-90, 90) }] } } } },
        });
      });
      run('CD04', pairs, FORTY_IRR, deformUlp, 'every deformed value one ulp out');
    }
    // CD08's generator, from its seed: sequences. A frame is an integer, so the raw reading adds the region corners it draws.
    {
      const rnd = seededRandom(9558);
      const pick = pickOf(rnd);
      const pairs = Array.from({ length: 40 }, () => {
        const count = 1 + Math.floor(rnd() * 6);
        const delay = pick([0.1, 0.05, 0.02, 0.04]) * (1 + pick([0, 1e-6, -1e-6, 3e-6, -3e-6, 8e-6, -8e-6, 1.5e-5, -1.5e-5]));
        const keys: Obj[] = [{ time: Math.round(rnd() * 30) / 100, mode: pick(CORE_SEQUENCE_MODES), index: Math.floor(rnd() * count), delay }];
        if (rnd() < 0.5) keys.push({ time: 1 + Math.round(rnd() * 30) / 100, ...(rnd() < 0.5 ? { mode: pick(CORE_SEQUENCE_MODES) } : {}), ...(rnd() < 0.5 ? { index: Math.floor(rnd() * count) } : {}), ...(rnd() < 0.5 ? { delay: pick([0.1, 0.05]) } : {}) });
        const setup = rnd() < 0.5 ? Math.floor(rnd() * count) : undefined;
        return remainderPair({
          bones: [{ name: 'root' }, { name: 'b', parent: 'root', rotation: 25 }],
          slots: [{ name: 's', bone: 'b', attachment: 'r' }],
          skins: { default: { s: { r: { kind: 'region', path: 'seq', frames: count, ...(setup === undefined ? {} : { setup }) } } } },
          anims: { a: { sequence: [{ slot: 's', attachment: 'r', keys }], bones: { root: { rotate: [{ time: 0, value: 0 }, { time: 2, value: 0 }] } } } },
        });
      });
      run('CD08', pairs, { phase: 'grid', samples: 201, skin: 'all', physics: 'none', dt: null }, { sequence: (k, n, t) => {
        const f = sequenceFrameAt(k, n, t);
        return f === null || n < 2 ? f : (f + 1) % n;
      } }, 'the frame shifted one');
    }
    // CD09's generator, from its seed: draw-order keys over three to eight slots.
    {
      const rnd = seededRandom(9559);
      const pairs = Array.from({ length: 40 }, () => {
        const n = 3 + Math.floor(rnd() * 6);
        const slots = Array.from({ length: n }, (_v, k) => ({ name: `s${k}`, bone: 'root', attachment: 'm' }));
        const keys: Array<{ time: number; offsets?: Array<{ slot: string; offset: number }> }> = [];
        let t = Math.round(rnd() * 30) / 100;
        for (let k = 0; k < 1 + Math.floor(rnd() * 4); k++) {
          if (rnd() < 0.2) keys.push({ time: t });
          else {
            const moved = Array.from({ length: n }, (_v, q) => q).sort(() => rnd() - 0.5).slice(0, 1 + Math.floor(rnd() * Math.min(3, n)));
            const landing = Array.from({ length: n }, (_v, q) => q).sort(() => rnd() - 0.5).slice(0, moved.length);
            keys.push({ time: t, offsets: moved.map((q, j) => ({ slot: `s${q}`, offset: landing[j] - q })) });
          }
          t += Math.round((0.1 + rnd() * 0.5) * 100) / 100;
        }
        return remainderPair({ bones: [{ name: 'root' }], slots, skins: { default: Object.fromEntries(slots.map((s) => [s.name, { m: { kind: 'mesh', xy: [0, 0, 1, 0, 0, 1] } as RAtt }])) }, anims: { a: { drawOrder: keys, bones: { root: { rotate: [{ time: 0, value: 0 }, { time: t, value: 0 }] } } } } });
      });
      run('CD09', pairs, { phase: 'irr', samples: 30, skin: 'all', physics: 'none', dt: null }, { drawOrder: (count, k, t) => {
        const o = drawOrderAt(count, k, t);
        return o === null ? null : [o[1], o[0], ...o.slice(2)];
      } }, 'the first two slots swapped');
    }
    // CP05's generator, from its seed: a stated lengths table off the geometry, at constant speed and off it.
    {
      const rnd = mix32(80405);
      const R = within(rnd);
      let exact = 0;
      let red = 0;
      let n = 0;
      for (let i = 0; i < 120; i++) {
        const closed = rnd() < 0.4;
        const curves = 2 + Math.floor(rnd() * 3);
        const xy = pathPoints(rnd, closed ? 3 * curves : 3 * (curves + 1));
        let total = 0;
        const stated = pathLengthsOf(xy).map(() => Math.round((total += R(5, 120)) * 100000) / 100000);
        const c: Obj = { position: R(0, 1), spacingMode: 'percent', spacing: R(0, 0.3), rotateMode: 'chain' };
        for (const constantSpeed of [true, false]) {
          const pair = walkPair(xy, { closed, constantSpeed, lengths: stated }, c);
          n++;
          const r = pathExact(pair, ONE_SAMPLE);
          if (r.exact) exact++;
          else if (probes.length < 3) probes.push(`CP05 probe ${i} constantSpeed ${constantSpeed}: ${r.first}`);
          if (i < PLANT_PREFIX / 2 && !pathExact(pair, ONE_SAMPLE, MIX_ULP).exact) red++;
        }
      }
      read.push(`CP05 ${exact} of ${n} (every mix one ulp out red on ${red} of the first ${PLANT_PREFIX})`);
      if (exact !== n) probes.push(`CP05: ${exact} of ${n} bit-exact`);
      if (red === 0) probes.push('CP05: every mix moved one ulp turned none red');
    }
    const ok = probes.length === 0;
    say(
      'CR15_THE_DEFORM_SEQUENCE_AND_DRAW_ORDER_POPULATIONS_AND_THE_STATED_LENGTHS_READ_BIT_EXACT_THROUGH_THE_RAW_DUMP',
      ok,
      probeDetail(ok, probes, `each control's rigs, seed and samples, both dumpers under --raw at tolerance 0: ${read.join(', ')}`),
      'issue #993: CD03, CD04, CD08, CD09 and CP05 compare on the r6 grid (CR08 reads a deform population of its own raw, not theirs); the census read each bit-exact under --raw',
    );
  }

  // --- CR16: the stepped per-component, per-setting and per-timeline probes read bit-exact through --raw --
  if (parent) {
    const probes: string[] = [];
    const read: string[] = [];
    const MIX_ULP_STEP = plantedRecord((r) => ({ ...r, mix: ulpOut(r.mix) }));
    const models: string[] = [];
    const run = (what: string, draws: Array<{ pair: { spine: string; model: string }; options: OracleOptions }>): void => {
      let exact = 0;
      let red = 0;
      draws.forEach(({ pair, options }, i) => {
        models.push(pair.model);
        const c = stepCompare(pair, { ...options, raw: true });
        if (c.identical && posedSkips(c).length === 0) exact++;
        else if (probes.length < 3) probes.push(`${what} probe ${i}: ${posedSkips(c).join('; ') || c.first}`);
        if (!stepCompare(pair, { ...options, raw: true }, MIX_ULP_STEP).identical) red++;
      });
      read.push(`${what} ${exact}/${draws.length} (${red} red)`);
      if (exact !== draws.length) probes.push(`${what}: ${exact} of ${draws.length} bit-exact`);
    };
    // CK04's probes: a component or several, one seed each.
    const shapes: Array<[string, Obj]> = [['x', { x: 1 }], ['y', { y: 1 }], ['rotate', { rotate: 1 }], ['scaleX', { scaleX: 1 }], ['shearX', { shearX: 1 }], ['rotate and shearX', { rotate: 0.7, shearX: 0.5 }], ['a negative shearX beside rotate', { rotate: 1, shearX: -0.4 }], ['scaleX under rotate', { scaleX: 1, rotate: 0.5 }], ['all five', { x: 1, y: 0.8, rotate: 1, scaleX: 0.6, shearX: 0.4 }]];
    shapes.forEach(([label, comps], i) => {
      const rnd = seededRandom(95601 + i);
      run(`CK04 ${label}`, Array.from({ length: 30 }, () => oneStepProbe(rnd, comps)));
    });
    // CK05's probes: a setting varied alone over random components.
    ['inertia', 'strength', 'damping', 'mass', 'wind', 'gravity', 'mix', 'limit', 'fps'].forEach((f, i) => {
      const rnd = seededRandom(95611 + i);
      run(`CK05 ${f}`, Array.from({ length: 25 }, () => oneStepProbe(rnd, { ...someComponents(rnd), [f]: settingValue(rnd, f) })));
    });
    // CK06's probes: each timeline keyed on the constraint or, flagged global, on the timeline naming none; and its four typed rigs.
    ['inertia', 'strength', 'damping', 'mass', 'wind', 'gravity', 'mix'].forEach((f, i) => {
      const keys = (rnd: () => number): Obj[] => [{ time: within(rnd)(0, 0.4), value: settingValue(rnd, f === 'mix' ? 'mix' : f) }, { time: within(rnd)(0.5, 1), value: settingValue(rnd, f) }];
      const rnd = seededRandom(95621 + i);
      run(`CK06 ${f}`, Array.from({ length: 20 }, () => {
        const global = rnd() < 0.3;
        const comps = someComponents(rnd);
        return oneStepProbe(rnd, { ...comps, ...(global ? { [`${f}Global`]: true } : {}) }, global ? undefined : { [f]: keys(rnd) }, global ? { [f]: keys(rnd) } : undefined);
      }));
    });
    const bones = [{ name: 'root' }, { name: 'p', parent: 'root' }, { name: 'b', parent: 'p', length: 40 }];
    run('CK06 typed', [
      { pair: stepPair([{ name: 'root' }, { name: 'p', parent: 'root' }, { name: 'b', parent: 'p', length: 10 }], [{ type: 'physics', name: 'k', bone: 'b', x: 1, y: 1, limit: 1e15, mass: 0.3 }], { a: { bones: { p: { translate: [{ time: 0, x: 0, y: 0, curve: 'stepped' }, { time: 0.1, x: 3e11, y: -2e11 }] } }, physics: { k: { mass: [{ time: 0, value: 0.7 }, { time: 1, value: 0.91 }] } } } }), options: stepOptions(1 / 60, 30, 'irr') },
      { pair: stepPair(bones, [{ type: 'physics', name: 'k', bone: 'b', x: 1, rotate: 1 }], { a: { bones: { p: { translate: [{ time: 0, x: 0, y: 0 }, { time: 1, x: 90, y: 40 }] } }, physics: { k: { reset: [{ time: 0.5 }] } } } }), options: stepOptions(1 / 60) },
      { pair: stepPair(bones, [{ type: 'physics', name: 'k', bone: 'b', x: 1, rotate: 1 }], { a: { bones: { p: { translate: [{ time: 0, x: 0, y: 0 }, { time: 1, x: 90, y: 40 }] } }, physics: { '': { reset: [{ time: 0.3 }] } } } }), options: stepOptions(1 / 30) },
      { pair: stepPair(bones, [{ type: 'physics', name: 'k', bone: 'b', x: 1, y: 1, rotate: 1, mix: 0 }], { a: { bones: { p: { translate: [{ time: 0, x: 0, y: 0 }, { time: 1, x: 90, y: 40 }] } }, physics: { k: { mix: [{ time: 0, value: 0, curve: 'stepped' }, { time: 0.3, value: 1 }] } } } }), options: stepOptions(1 / 60, 12, 'irr') },
    ]);
    const missing = models.filter((m) => !ckModels.includes(m)).length;
    if (missing > 0) probes.push(`${missing} of ${models.length} rigs are none CK04–CK06 drew — the copy has drifted`);
    if (!read.some((l) => !l.endsWith('(0 red)'))) probes.push('every mix one ulp out, planted, turned no probe red');
    const ok = probes.length === 0;
    say(
      'CR16_THE_STEPPED_PER_COMPONENT_PER_SETTING_AND_PER_TIMELINE_PROBES_READ_BIT_EXACT_THROUGH_THE_RAW_DUMP',
      ok,
      probeDetail(ok, probes, `CK04's, CK05's and CK06's probes from their seeds, stepped, both dumpers under --raw at tolerance 0, with the physics mix one ulp out planted: ${read.join(', ')}`),
      'issue #993: the stepped probes compare on the r6 grid, and a step amplifies a last-bit gap (issue #959); the census read each bit-exact under --raw',
    );
  }

  return { readBackRun, RAW_ONE };
}
