import { openTrack, readModel, underSkin, type LiveTrack, type RawPose } from '../../src/core/entry.ts';
import type { CorePlant, CoreStage, StageHooks } from '../../src/core/index.ts';
import { buildFrameSource, frameOfPost199, type FrameSource, type PosedFrame } from './frames.ts';
import { DT, type RigStage } from './stages.ts';

// ---------------------------------------------------------------------------
// `rig-c` arm setup & stepping
// ---------------------------------------------------------------------------

export interface RigArmConfig {
  label: string;
  plant?: Omit<CorePlant, 'stage'>;
  frameFn?: (source: FrameSource, pose: RawPose) => PosedFrame;
}

export interface RigArmState {
  label: string;
  source: FrameSource;
  tracks: LiveTrack[];
  frameFn: (source: FrameSource, pose: RawPose) => PosedFrame;
  stageNs: Record<CoreStage, number>;
  tStart: number;
  active: boolean;
}

export function createRigArm(
  modelText: string,
  parsedModel: unknown,
  count: number,
  config: RigArmConfig,
  animation = 'walk',
): RigArmState {
  const doc = readModel(modelText);
  const view = underSkin(doc, 'default');
  const source = buildFrameSource(view, parsedModel);
  const stageNs: Record<CoreStage, number> = {
    timeline: 0,
    world: 0,
    constraints: 0,
    geometry: 0,
    readout: 0,
  };
  const state: RigArmState = {
    label: config.label,
    source,
    tracks: [],
    frameFn: config.frameFn ?? frameOfPost199,
    stageNs,
    tStart: 0,
    active: false,
  };
  const hooks: StageHooks = {
    begin(_stage) {
      if (!state.active) return;
      state.tStart = Bun.nanoseconds();
    },
    end(stage) {
      if (!state.active) return;
      state.stageNs[stage] += Bun.nanoseconds() - state.tStart;
    },
  };
  const plant: CorePlant = { ...config.plant, stage: hooks };
  for (let i = 0; i < count; i++) {
    const track = openTrack(view, animation, { loop: true, reset: 'setup' }, plant);
    const offset = (i * 0.07) % 1.0;
    if (offset > 0) track.step(offset);
    state.tracks.push(track);
  }
  return state;
}

export function stepRigArm(arm: RigArmState, dt: number, outUs: Record<RigStage, number>, subSteps = 1): number {
  arm.stageNs.timeline = 0;
  arm.stageNs.world = 0;
  arm.stageNs.constraints = 0;
  arm.stageNs.geometry = 0;
  arm.stageNs.readout = 0;
  arm.active = true;
  let frameNs = 0;
  let slotSink = 0;
  const { tracks, source, frameFn } = arm;
  for (let rep = 0; rep < subSteps; rep++) {
    for (let i = 0; i < tracks.length; i++) {
      const pose = tracks[i].step(dt);
      const f0 = Bun.nanoseconds();
      const frame = frameFn(source, pose);
      frameNs += Bun.nanoseconds() - f0;
      slotSink += frame.order.length;
    }
  }
  arm.active = false;
  const scale = 1000 * subSteps;
  outUs.timeline = arm.stageNs.timeline / scale;
  outUs.world = arm.stageNs.world / scale;
  outUs.constraints = arm.stageNs.constraints / scale;
  outUs.geometry = arm.stageNs.geometry / scale;
  outUs.readout = arm.stageNs.readout / scale;
  outUs.frame = frameNs / scale;
  return slotSink;
}

// ---------------------------------------------------------------------------
// Verification Bar 1: `Object.is` bit-equality against uninstrumented path
// ---------------------------------------------------------------------------

function sameBits(a: unknown, b: unknown, path: string): string | null {
  if (Object.is(a, b)) return null;
  if (typeof a !== typeof b || a === null || b === null || typeof a !== 'object') {
    return `${path}: ${String(a)} !== ${String(b)}`;
  }
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) {
      return `${path}: array length mismatch`;
    }
    for (let i = 0; i < a.length; i++) {
      const diff = sameBits(a[i], b[i], `${path}[${i}]`);
      if (diff !== null) return diff;
    }
    return null;
  }
  const recA = a as Record<string, unknown>;
  const recB = b as Record<string, unknown>;
  const keysA = Object.keys(recA);
  const keysB = Object.keys(recB);
  if (keysA.length !== keysB.length) return `${path}: key count mismatch (${keysA.join(',')} vs ${keysB.join(',')})`;
  for (const key of keysA) {
    if (!Object.prototype.hasOwnProperty.call(recB, key)) return `${path}: missing key "${key}"`;
    const diff = sameBits(recA[key], recB[key], `${path}.${key}`);
    if (diff !== null) return diff;
  }
  return null;
}

export function verifyBitEquality(
  skeletonName: string,
  modelText: string,
  parsedModel: unknown,
  candidateConfig?: RigArmConfig,
  frames = 60,
): { ok: boolean; checkedFrames: number; detail: string } {
  const docA = readModel(modelText);
  const viewA = underSkin(docA, 'default');
  const sourceA = buildFrameSource(viewA, parsedModel);
  const trackUninstrumented = openTrack(viewA, 'walk', { loop: true, reset: 'setup' });

  const docB = readModel(modelText);
  const viewB = underSkin(docB, 'default');
  const sourceB = buildFrameSource(viewB, parsedModel);
  let stageCalls = 0;
  const hooks: StageHooks = {
    begin() {
      stageCalls++;
    },
    end() {
      stageCalls++;
    },
  };
  const trackInstrumented = openTrack(viewB, 'walk', { loop: true, reset: 'setup' }, {
    ...candidateConfig?.plant,
    stage: hooks,
  });
  const frameFn = candidateConfig?.frameFn ?? frameOfPost199;

  for (let f = 0; f < frames; f++) {
    const poseA = f === 0 ? trackUninstrumented.first : trackUninstrumented.step(DT);
    const poseB = f === 0 ? trackInstrumented.first : trackInstrumented.step(DT);
    const frameA = frameOfPost199(sourceA, poseA);
    const frameB = frameFn(sourceB, poseB);
    const poseDiff = sameBits(poseA, poseB, `${skeletonName}@frame${f}.pose`);
    if (poseDiff !== null) return { ok: false, checkedFrames: f, detail: poseDiff };
    const frameDiff = sameBits(frameA, frameB, `${skeletonName}@frame${f}.frame`);
    if (frameDiff !== null) return { ok: false, checkedFrames: f, detail: frameDiff };
  }
  if (stageCalls === 0) {
    return { ok: false, checkedFrames: frames, detail: `${skeletonName}: stage hooks never fired` };
  }
  return {
    ok: true,
    checkedFrames: frames,
    detail: `${skeletonName}: ${frames} frames bit-identical (Object.is) across RawPose and PosedFrame (${stageCalls} hook transitions)`,
  };
}
