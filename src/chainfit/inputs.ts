import { existsSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Plate, readPlate } from '../../tools/plate.ts';
import { estimatePose, type PoseReport } from '../pose.ts';
import { type Anchors, chooseAnchors, validateAnchorReport } from './anchors.ts';
import { ChainFitError, type ChainFitOptions } from './contract.ts';
import type { DrawnSlot, Rig } from './geometry.ts';
import { initialPart, type PartState, withPartImage } from './parts.ts';

/** A directory or a `skeleton.json` path, the way every other command takes a candidate. */
export function resolveSkeletonPath(target: string): string {
  const abs = resolve(target);
  if (!existsSync(abs)) throw new ChainFitError(`nothing at ${abs}`);
  if (statSync(abs).isDirectory()) return join(abs, 'skeleton.json');
  if (!abs.endsWith('.json')) throw new ChainFitError(`${abs} is neither a directory nor a .json skeleton`);
  return abs;
}

/** A part PNG, or the reason it is not one. */
function loadPart(path: string, cache: Map<string, Plate | null>): Plate | string {
  if (cache.has(path)) {
    const held = cache.get(path) ?? null;
    return held === null ? `cannot read ${path}` : held;
  }
  if (!existsSync(path)) {
    cache.set(path, null);
    return `${path} is not there — --images must hold one PNG per attachment image name the candidate uses`;
  }
  try {
    const plate = readPlate(path);
    cache.set(path, plate);
    return plate;
  } catch (err) {
    cache.set(path, null);
    return `cannot decode ${path}: ${(err as Error).message}`;
  }
}

export function loadParts(drawn: DrawnSlot[], imagesDir: string, rig: Rig): PartState[] {
  const plateCache = new Map<string, Plate | null>();
  return drawn.map((slot) => {
    const path = join(imagesDir, `${slot.image}.png`);
    const state = initialPart(slot, path, rig);
    // Unsupported slots never read or populate the image cache.
    return state.blocked === null ? withPartImage(state, loadPart(path, plateCache)) : state;
  });
}

function readAnchorFile(path: string): PoseReport {
  if (!existsSync(path)) throw new ChainFitError(`no anchor report at ${path}`);
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(path, 'utf8'));
  } catch (err) {
    throw new ChainFitError(`cannot parse the anchor report ${path} as JSON: ${(err as Error).message}`);
  }
  return validateAnchorReport(path, parsed);
}

export function selectAnchors(
  states: PartState[], options: ChainFitOptions, imagesDir: string, framePath: string,
  criterion: { maxResidual: number; maxUnexplained: number },
): Anchors {
  const anchorSource: 'pose' | 'file' = options.anchorPath === undefined ? 'pose' : 'file';
  const partPaths = [...new Set(states.filter((s) => s.plate !== null).map((s) => s.path))].sort();
  if (options.anchorPath === undefined && partPaths.length === 0) {
    throw new ChainFitError(
      'no drawn slot produced a usable part image — check the per-slot geometry and --images directory',
    );
  }
  const anchorReport =
    options.anchorPath === undefined
      ? // ⭐ The internal anchor pass IS `pose`, over exactly the parts this
        // candidate draws — not a second estimator with the same job. `--anchor`
        // is the same call made earlier and saved.
        estimatePose({ imagesDir, framePath, parts: partPaths, scale: options.scale, rotation: options.rotation })
      : readAnchorFile(options.anchorPath);
  return chooseAnchors(states, anchorSource, anchorReport, criterion);
}
