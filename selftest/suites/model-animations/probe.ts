import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { ANIMATIONS_PROBE_IDLE, EVERY_GROUP_ANIMATION, writeModelRecordsProbe } from '../../support/model-fixtures.ts';
import { compile, CompileError } from '../../../src/compile.ts';
import { inEditorKeyOrder, withoutParserDefaults } from '../../../src/keyorder.ts';
import { type CompiledAnimation, type ModelKey, type ModelSlot } from '../../../src/model.ts';
import { type CompileResult, type SpineSkeletonJson } from '../../../src/types.ts';

/** A model key: `time` first, then `rest` in the order given — the order a compiler inserts. */
export function modelKey(time: number, rest: Record<string, unknown> = {}): ModelKey {
  return { time, ...rest };
}

/** An animation with every collection empty, `patch` laid over it. */
export function modelAnimation(patch: Partial<CompiledAnimation> = {}): CompiledAnimation {
  return {
    duration: 1,
    bones: new Map(),
    slots: new Map(),
    constraints: { ik: new Map(), transform: new Map(), path: new Map(), physics: new Map(), slider: new Map() },
    attachments: new Map(),
    drawOrder: [],
    events: [],
    ...patch,
  };
}

/** An emitted `animations` object through the two passes the compiler applies, and its text; a copy, so the passes stay off the caller's. */
export function animationsAsFileText(value: unknown): string {
  const holder: Record<string, unknown> = { animations: structuredClone(value) };
  inEditorKeyOrder(withoutParserDefaults(holder));
  return JSON.stringify(holder.animations);
}

/** The three ik-key flags, which the emitter writes only off their per-key default. */
export const IK_FLAGS_AT_DEFAULT: Readonly<Record<string, boolean>> = { bendPositive: true, compress: false, stretch: false };

/**
 * The records probe's rig with a motion spec of its own: `animations` replaces
 * the probe's, and `easings` its (empty) easing table. The rig's sliders apply
 * `idle`, so a caller keeps one.
 */
export function compileAnimationsProbe(
  animations: Record<string, unknown>,
  easings: Record<string, unknown> = {},
): { result: CompileResult | null; refusal: string } {
  const { dirs, motionPath } = writeModelRecordsProbe();
  try {
    const motion = JSON.parse(readFileSync(motionPath, 'utf8')) as Record<string, unknown>;
    writeFileSync(motionPath, `${JSON.stringify({ ...motion, easings, animations }, null, 2)}\n`);
    return { result: compile({ rigPath: dirs.rigPath, motionPath, outDir: dirs.outDir, imagesDir: dirs.dir }), refusal: '' };
  } catch (err) {
    return { result: null, refusal: err instanceof CompileError ? err.message : `not a CompileError: ${(err as Error).message}` };
  } finally {
    rmSync(dirs.dir, { recursive: true, force: true });
  }
}

export function buildAnimationProbe() {
  const slotsOf = (...names: string[]): ModelSlot[] => names.map((name) => ({ name, bone: 'root', setup: null }));
  const glide = { glide: [0.42, 0, 0.58, 1] };
  const everyCompiled = compileAnimationsProbe({ idle: ANIMATIONS_PROBE_IDLE, every: EVERY_GROUP_ANIMATION }, glide);
  const everyModel = everyCompiled.result?.model.animations.get('every');
  const everyFile = everyCompiled.result === null
    ? undefined
    : ((JSON.parse(everyCompiled.result.skeletonText) as SpineSkeletonJson).animations.every as Record<string, unknown> | undefined);

  const setupSlots = slotsOf('s0', 's1');
  const setupIndex = new Map(setupSlots.map((slot, i) => [slot.name, i] as const));
  return { everyCompiled, everyModel, everyFile, setupSlots, setupIndex };
}

export type AnimationProbe = ReturnType<typeof buildAnimationProbe>;
