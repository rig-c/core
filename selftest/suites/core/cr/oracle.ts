import { probeDetail } from '../../../support/report.ts';
import { coreRefusal } from '../../../support/model-probes.ts';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { AnimationState, AnimationStateData, MeshAttachment, Physics, RegionAttachment, Skeleton } from '@esotericsoftware/spine-core';
import { MODEL_DOCUMENT_FILE } from '../../../../src/model.ts';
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
} from '../../../../tools/pose_oracle.ts';
import { CoreInputError, readModel, underSkin } from '../../../../src/core/index.ts';
import { type RegionPoser } from '../../../../src/core/vertices.ts';
import { GATE_BLOCKS, gateBuilt, rawCensusLines } from '../../../../tools/core_gate.ts';
import { poseRawAnimation, poseRawAnimationEach, poseRawLoopEach, poseRawSetup, type RawPose, type RawReset } from '../../../../src/core/raw.ts';
import { type CoreContext } from '../context.ts';
import { type runCoSetup } from '../co-setup.ts';

export function runOracle(
  { parent, say, built, examplesHole, free, unit }: CoreContext,
  { modelOf, UNTRIMMED4 }: ReturnType<typeof runCoSetup>,
): void {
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

  // No springs here. A bad clock must be refused even when no constraint reads it.
  if (parent) {
    const probes: string[] = [];
    const anim = '__proto__';
    const doc = readModel(modelOf({
      bones: [{ name: 'root' }], slots: [], skins: [],
      animations: [{ name: anim, duration: 0, bones: [], slots: [], constraints: { ik: [], transform: [], path: [], physics: [], slider: [] }, attachments: [], drawOrder: [], events: [] }],
    }));
    const refuse = (run: () => void, why: string) => {
      try {
        run();
        probes.push(`accepted input requiring "${why}"`);
      } catch (err) {
        if (!(err instanceof CoreInputError) || !err.message.includes(why)) probes.push(`expected "${why}", got ${String(err)}`);
      }
    };
    refuse(() => poseRawAnimation(doc, anim, [], {}, 'unknown' as RawReset), 'reset is "unknown"');
    refuse(() => poseRawAnimation(doc, anim, [Number.MAX_VALUE, Number.MAX_VALUE]), 'track time is Infinity');
    for (const each of [poseRawAnimationEach, poseRawLoopEach]) {
      const seen: number[] = [];
      const walk = (clock: (dt: number) => number) => {
        seen.length = 0;
        each(doc, anim, [1, 2], {}, 'setup', (p) => seen.push(p.trackTime), clock);
      };
      walk(() => 0);
      if (seen.join() !== '0,1,3') probes.push(`${each.name} stopped the track on a frozen physics clock: ${seen}`);
      refuse(() => walk(2 as unknown as (dt: number) => number), 'clock is number');
      for (const bad of [NaN, Infinity, -1]) {
        refuse(() => walk((dt) => dt === 1 ? dt : bad), `clock moved the physics by ${bad} for a step of 2`);
        if (seen.join() !== '0,1') probes.push(`${each.name} visited [${seen}] with a clock returning ${bad} on step two`);
      }
      refuse(() => walk(() => Number.MAX_VALUE), 'physics time is Infinity');
    }
    say(
      'CR17_RAW_WALKS_REFUSE_INVALID_RESETS_CLOCKS_AND_OVERFLOW_BEFORE_VISITING_A_BAD_POSE',
      probes.length === 0,
      probeDetail(probes.length === 0, probes, 'held and looping walks advance on a frozen physics clock and refuse a bad reset, clock or time overflow'),
      'A raw pose must have finite time even on a document with no physics constraints.',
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
}
