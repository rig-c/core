import { FRAMES_SIDECAR, type FrameSet, type FramesSidecar, viewportOfSize } from '../render_shared.ts';
import { checkBackground } from '../slots/inputs.ts';
import { CheckError } from './error.ts';
import type { CheckOptions } from './options.ts';

// JSON.stringify alone would say null for an overflowing number.
function found(value: unknown): string {
  return typeof value === 'number' ? String(value) : JSON.stringify(value) ?? 'absent';
}

function checkRate(where: string, fps: number): void {
  if (!Number.isFinite(fps) || fps <= 0) {
    throw new CheckError(`${where} is ${found(fps)}; expected a finite positive rate`);
  }
}

/** Direct callers have no CLI flag parser. A misspelled scope would run per shot under a different label. */
export function checkOptions(options: CheckOptions, sidecar: FramesSidecar | null): void {
  if (options.framing !== undefined && options.framing !== 'per-shot' && options.framing !== 'shared') {
    throw new CheckError(`--framing is ${found(options.framing)}; expected "per-shot" or "shared"`);
  }
  // With a sidecar the comparison already names both rates on disagreement.
  if (sidecar === null && options.fps !== undefined) checkRate('--fps', options.fps);
}

/** A directory identifies the actual frames. One animation may have distinct directories at different rates. */
export function selectedSets(sets: FrameSet[], only: string[]): FrameSet[] {
  const selected: FrameSet[] = [];
  const seen = new Map<string, number>();
  for (const [i, set] of sets.entries()) {
    const where = `${FRAMES_SIDECAR} sets[${i}]`;
    if (set === null || typeof set !== 'object' || Array.isArray(set)) {
      throw new CheckError(`${where} is ${found(set)}; expected a frame set object`);
    }
    if (only.length > 0 && !only.includes(set.dir)) continue;
    if (typeof set.dir !== 'string' || set.dir.length === 0) {
      throw new CheckError(`${where}.dir is ${found(set.dir)}; expected a nonempty directory name`);
    }
    const previous = seen.get(set.dir);
    if (previous !== undefined) {
      throw new CheckError(`${where}.dir is ${found(set.dir)}, also used by sets[${previous}]; expected distinct frame directories`);
    }
    seen.set(set.dir, i);
    if (set.animation !== null && typeof set.animation !== 'string') {
      throw new CheckError(`${where}.animation is ${found(set.animation)}; expected an animation name or null for setup`);
    }
    // Setup poses bypass the animation sampler, but their rate still goes in the report.
    checkRate(`${where}.fps`, set.fps);
    selected.push(set);
  }
  return selected;
}

/** Even a pinned comparison reports the reference grid and uses its scale for world extents. */
export function checkGrid({ background, viewport: v }: FramesSidecar): void {
  checkBackground(FRAMES_SIDECAR, background);
  if (v === null || typeof v !== 'object' || Array.isArray(v)) {
    throw new CheckError(`${FRAMES_SIDECAR} viewport is ${found(v)}; expected a viewport object`);
  }
  // A null span would silently coerce to zero when added to its origin.
  for (const key of ['width', 'height'] as const) {
    if (!Number.isFinite(v[key]) || v[key] < 0) {
      throw new CheckError(`${FRAMES_SIDECAR} viewport.${key} is ${found(v[key])}; expected a finite non-negative span`);
    }
  }
  try {
    viewportOfSize(v.x, v.y, v.width, v.height, v.scale, v.pixelWidth, v.pixelHeight);
  } catch (error) {
    if (!(error instanceof Error)) throw error;
    throw new CheckError(`${FRAMES_SIDECAR} ${error.message}`);
  }
}
