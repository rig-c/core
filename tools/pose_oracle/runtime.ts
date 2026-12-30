import { CoreInputError, type CompiledDocument } from '../../src/core/index.ts';
import { sampleTime as coreSampleTime } from '../../src/core/animation.ts';
import { stepSchedule } from '../../src/core/constraints_physics.ts';
import {
  compileRuntime,
  DRAW_NONE,
  DRAW_REGION,
  RUNTIME_STAGE,
  RuntimePose,
  RuntimeRefusal,
  W_A,
  W_B,
  W_C,
  W_D,
  W_X,
  W_Y,
  WORLDS,
  type RuntimeMissing,
  type RuntimePlant,
} from '../../src/runtime/index.ts';
import {
  ORACLE_SPEC,
  ORACLE_RAW_SPEC,
  OracleInputError,
  type BoneRow,
  type SlotRow,
  type AttachmentRow,
  type ClipRow,
  type ClippedRow,
  type OracleDocumentSample,
  type OracleDocumentAnimation,
  type OracleOptions,
  type OracleDocumentPose,
  type OracleDocument,
} from './document.ts';
import { checkSampling, roundOf } from './sampling.ts';
import { type SkinViewOf, viewOf, modelRosters } from './model.ts';

/** Who posed a runtime dump — the entry point's *The third dumper*. */
export const RUNTIME_DUMPER = `rigc-runtime (stage ${RUNTIME_STAGE})`;

/** Why a runtime dump carries no page UVs. */
export const RUNTIME_NO_UVS_WHY = `the runtime poser (stage ${RUNTIME_STAGE}) poses no page UVs: where a drawing sits on a page is the atlas's, read by the consumer`;

/** Reason for consumers reporting an explicitly muted reading. runtimeDump itself keeps events. */
export const RUNTIME_NO_EVENTS_WHY = `an explicitly event-muted runtime dump was requested with ignore: ['events'] so the animations that key them are posed`;

/** A runtime dump: the document, holding the covered animations alone, and the animations refused with what each misses. */
export interface RuntimeDump {
  document: OracleDocument;
  refused: ReadonlyArray<{ animation: string; missing: readonly RuntimeMissing[] }>;
}

/**
 * The third dumper (the entry point's *The third dumper*): a `rigc-compiled/1`
 * document posed by the runtime poser (`src/runtime/`) into the same shape.
 * A model the runtime refuses throws its `RuntimeRefusal`, every missing
 * construct named; an animation it refuses is left out of `animations` and
 * listed in `refused`. A stepped dump resets each animation at zero and
 * applies every update between samples.
 */
export function runtimeDump(model: CompiledDocument, options: OracleOptions, plant: RuntimePlant = {}, view: SkinViewOf = viewOf): RuntimeDump {
  let doc: CompiledDocument;
  try {
    doc = view(model, options.skin);
  } catch (err) {
    if (err instanceof CoreInputError) throw new OracleInputError(`runtime dump: ${err.message}`);
    throw err;
  }
  checkSampling(options, 'runtime dump: ');
  const round = roundOf(options);
  const runtime = compileRuntime(doc, {}, plant);
  const pose = new RuntimePose(runtime);
  const read = (): OracleDocumentPose => {
    pose.computeClipped();
    const clipping = pose.clipping;
    if (clipping !== null && !clipping.nativeRows) throw new RuntimeRefusal([{ feature: 'oracle-absent', detail: 'the oracle has no native clipped rows for a concave, inverse or repeated-vertex polygon; core coverage is available through RuntimePose.computeClipped', animation: null }]);
    const bones = runtime.boneNames.map((name, i): BoneRow => {
      const o = i * WORLDS;
      const w = pose.world;
      const parent = runtime.parents[i];
      return [name, round(w[o + W_X]), round(w[o + W_Y]), round(w[o + W_A]), round(w[o + W_B]), round(w[o + W_C]), round(w[o + W_D]), runtime.active[i] === 1 ? 1 : 0, parent < 0 ? null : runtime.boneNames[parent]];
    });
    const slots = runtime.slots.map((slot, s): SlotRow => {
      const shown = pose.shown[s];
      const at = shown < 0 ? null : runtime.attachments[shown];
      const o = s * 4;
      const d = s * 3;
      return [slot.name, at === null ? null : at.name, round(pose.light[o]), round(pose.light[o + 1]), round(pose.light[o + 2]), round(pose.light[o + 3]), slot.dark === null ? null : [round(pose.dark[d]), round(pose.dark[d + 1]), round(pose.dark[d + 2])], at === null ? null : at.path, slot.blend];
    });
    const drawOrder: string[] = [];
    const attachments: AttachmentRow[] = [];
    for (let i = 0; i < pose.drawOrder.length; i++) {
      const s = pose.drawOrder[i];
      const slot = runtime.slots[s];
      drawOrder.push(slot.name);
      const shown = pose.shown[s];
      const at = shown < 0 ? null : runtime.attachments[shown];
      if (at !== null && at.clip === undefined && at.draw !== DRAW_NONE) attachments.push([slot.name, at.name, at.draw === DRAW_REGION ? 'region' : 'mesh', [...pose.vertices.subarray(at.offset, at.offset + at.count)].map(round)]);
    }
    const clips: ClipRow[] = [], clipped: ClippedRow[] = [];
    if (clipping !== null) {
      for (let i = 0; i < clipping.clipCount; i++) {
        const s = clipping.clipSlots[i], at = runtime.attachments[pose.shown[s]];
        clips.push([runtime.slots[s].name, at.name, at.clip!.end, Array.from(pose.vertices.subarray(at.offset, at.offset + at.count), round)]);
      }
      for (let i = 0; i < clipping.drawCount; i++) {
        const s = clipping.drawSlots[i], at = runtime.attachments[pose.shown[s]], out = clipping.outputs[s];
        clipped.push([runtime.slots[s].name, at.name, out.clipped ? 1 : 0, Array.from(out.vertices.subarray(0, out.vertexCount * 2), round), Array.from(out.uvs.subarray(0, out.vertexCount * 2), round), Array.from(out.triangles.subarray(0, out.triangleCount * 3))]);
      }
    }
    return { bones, slots, drawOrder, attachments, clips, clipped, uvs: null };
  };
  pose.setupPose(options.physics === 'step' ? 'reset' : 'none');
  const setup = read();
  const covered = doc.animations.filter((a) => runtime.animations.has(a.name));
  // One pose for the whole document, every animation in turn: a value one pose left behind is a difference in the next.
  const animations: OracleDocumentAnimation[] = covered.map((a) => {
    pose.setAnimation(a.name);
    const d = a.timelines.duration;
    const samples: OracleDocumentSample[] = [];
    const schedule = options.physics === 'step' ? stepSchedule(options.phase, d, options.samples, options.dt!) : null;
    let previous = 0;
    let lastSample = -1;
    if (schedule !== null) pose.apply(0, 'reset', 0);
    for (let i = 0; i < options.samples; i++) {
      const t = coreSampleTime(options.phase, d, i, options.samples);
      if (schedule === null) pose.apply(t);
      else for (const next of schedule[i]) { pose.apply(next, 'update', next - previous); previous = next; }
      const sampleEvents = a.timelines.events.filter(e => e.time > lastSample && e.time <= t).map(e => [e.name, round(e.time), e.int, round(e.float), e.string] as [string, number | null, number, number | null, string | null]);
      lastSample = t;
      samples.push({ t: round(t), events: schedule === null ? pose.events.map(e => [e.name, round(e.time), e.int, round(e.float), e.string]) : sampleEvents, ...read() });
    }
    return { name: a.name, duration: round(d), samples };
  });
  const absent: Array<[string, string]> = [['setup.uvs', RUNTIME_NO_UVS_WHY], ['animations.uvs', RUNTIME_NO_UVS_WHY]];
  return {
    document: {
      spec: options.raw === true ? ORACLE_RAW_SPEC : ORACLE_SPEC,
      dumper: RUNTIME_DUMPER,
      source: { spine: null, hash: null },
      options: { phase: options.phase, samples: options.samples, skin: options.skin, physics: options.physics, dt: options.dt },
      absent,
      ...modelRosters(doc, round),
      setup,
      animations,
    },
    refused: runtime.refused,
  };
}
