import { chainFitLines, type ChainFitOptions, estimateChainFit } from '../chainfit.ts';
import { estimatePose, poseLines, type PoseOptions } from '../pose.ts';
import { resolveBuild, DEFAULT_CHAINFIT_OUT, DEFAULT_POSE_OUT, readChainFitInputs, UsageError, writeJson } from './shared.ts';
import { existsSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

/** `--scale 0.5,2` / `--rotation -30,30` — a pair of numbers, low first. */
function readRange(flags: Record<string, string>, key: string): { low: number; high: number } | undefined {
  const raw = flags[key];
  if (raw === undefined) return undefined;
  if (raw.split(',').some((s) => s.trim() === '')) {
    throw new UsageError(`--${key} takes two numbers: <min>,<max>, got ${JSON.stringify(raw)}`);
  }
  const parts = raw.split(',').map((s) => Number(s.trim()));
  if (parts.length !== 2 || parts.some((n) => !Number.isFinite(n))) {
    throw new UsageError(`--${key} takes two numbers: <min>,<max>`);
  }
  if (parts[1] < parts[0]) throw new UsageError(`--${key} ${JSON.stringify(raw)}: the minimum must not exceed the maximum`);
  return { low: parts[0], high: parts[1] };
}

export function cmdPose(flags: Record<string, string>): void {
  if (flags.images === undefined) throw new UsageError('pose needs --images <dir> — the directory the loose part PNGs are in');
  if (flags.frame === undefined) throw new UsageError('pose needs --frame <path> — one pose frame to read the placements out of');
  const options: PoseOptions = { imagesDir: flags.images, framePath: flags.frame };
  const scale = readRange(flags, 'scale');
  if (scale) {
    if (scale.low <= 0) throw new UsageError('--scale minimum must be greater than zero');
    options.scale = { min: scale.low, max: scale.high };
  }
  const rotation = readRange(flags, 'rotation');
  if (rotation) {
    if (rotation.high - rotation.low > 360) throw new UsageError('--rotation cannot span more than a full turn');
    options.rotation = { minDeg: rotation.low, maxDeg: rotation.high };
  }
  if (flags['max-residual'] !== undefined) {
    const value = Number(flags['max-residual']);
    if (!Number.isFinite(value) || value <= 0 || value > 1) throw new UsageError('--max-residual must be a number in (0, 1]');
    options.maxResidual = value;
  }

  console.log('rigc pose');
  const report = estimatePose(options);
  for (const line of poseLines(report)) console.log(line);

  // Same `--out` shape as `preview` and `vote`: one file, and a directory means
  // "the default name in here" rather than a report written over a directory.
  const target = resolve(flags.out ?? DEFAULT_POSE_OUT);
  const out = existsSync(target) && statSync(target).isDirectory() ? join(target, DEFAULT_POSE_OUT) : target;
  writeJson(out, report);
}

export function cmdChainFit(flags: Record<string, string>): void {
  const { candidate, images, frame } = readChainFitInputs(flags);
  // The candidate through the one statement of a build (issue #1046): a path, or a directory holding no skeleton.json,
  // is refused here as by every command that takes a build, rather than by `src/chainfit.ts`'s own reader in its own words.
  resolveBuild(candidate, undefined);
  const options: ChainFitOptions = {
    candidatePath: candidate,
    imagesDir: images,
    framePath: frame,
  };
  if (flags.anchor !== undefined) options.anchorPath = flags.anchor;
  const hinge = readRange(flags, 'hinge');
  if (hinge) {
    if (hinge.high - hinge.low > 360) throw new UsageError('--hinge cannot span more than a full turn');
    options.hinge = { minDeg: hinge.low, maxDeg: hinge.high };
  }
  if (flags.stretch !== undefined) {
    const value = Number(flags.stretch);
    if (!Number.isFinite(value) || value < 1) throw new UsageError('--stretch must be a ratio of 1 or more, e.g. 1.25');
    options.stretch = value;
  }
  if (flags['min-visible'] !== undefined) {
    const raw = flags['min-visible'];
    if (raw.trim() === '') throw new UsageError(`--min-visible needs a number, got ${JSON.stringify(raw)}`);
    const value = Number(raw);
    if (!Number.isFinite(value) || value < 0 || value > 1) throw new UsageError('--min-visible must be a number in [0, 1]');
    options.minVisible = value;
  }
  if (flags['max-residual'] !== undefined) {
    const value = Number(flags['max-residual']);
    if (!Number.isFinite(value) || value <= 0 || value > 1) throw new UsageError('--max-residual must be a number in (0, 1]');
    options.maxResidual = value;
  }
  if (flags.passes !== undefined) {
    const value = Number(flags.passes);
    if (!Number.isInteger(value) || value < 1 || value > 8) throw new UsageError('--passes must be a whole number in 1..8');
    options.passes = value;
  }
  if (flags['inward-lever'] !== undefined) {
    const raw = flags['inward-lever'];
    if (raw.trim() === '') throw new UsageError(`--inward-lever needs a number, got ${JSON.stringify(raw)}`);
    const value = Number(raw);
    if (!Number.isFinite(value) || value < 0) throw new UsageError('--inward-lever must be a number of frame pixels, 0 or more');
    options.minLeverPx = value;
  }
  if (flags['anchor-residual'] !== undefined) {
    const value = Number(flags['anchor-residual']);
    if (!Number.isFinite(value) || value <= 0 || value > 1) throw new UsageError('--anchor-residual must be a number in (0, 1]');
    options.anchorMaxResidual = value;
  }
  const scale = readRange(flags, 'scale');
  if (scale) {
    if (scale.low <= 0) throw new UsageError('--scale minimum must be greater than zero');
    options.scale = { min: scale.low, max: scale.high };
  }
  const rotation = readRange(flags, 'rotation');
  if (rotation) {
    if (rotation.high - rotation.low > 360) throw new UsageError('--rotation cannot span more than a full turn');
    options.rotation = { minDeg: rotation.low, maxDeg: rotation.high };
  }

  console.log('rigc chainfit');
  const report = estimateChainFit(options);
  for (const line of chainFitLines(report)) console.log(line);

  const target = resolve(flags.out ?? DEFAULT_CHAINFIT_OUT);
  const out = existsSync(target) && statSync(target).isDirectory() ? join(target, DEFAULT_CHAINFIT_OUT) : target;
  writeJson(out, report);
}
