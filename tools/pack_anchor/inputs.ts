/**
 * Reading built atlas inputs and `--regions` JSON sets for `tools/pack_anchor.ts`.
 */
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import type { PolypackShape } from '../../fixtures/polypack_shapes.ts';
import { extractRegion, packFootprints, parseAtlasText, type PackInput } from '../../src/atlas.ts';
import { resolveWrittenPath } from '../../src/written_path.ts';
import { readPlate } from '../plate.ts';
import { AnchorInputError } from './types.ts';

/** A built recipe's atlas regions, lifted to loose parts with the footprints its skeleton states. */
export function inputsOfBuild(out: string, liftDir: string): { inputs: PackInput[]; duplicates: number; skeletonText: string; scales: Map<string, number> } {
  const atlasPath = join(out, 'skeleton.atlas');
  const skeletonPath = join(out, 'skeleton.json');
  if (!existsSync(atlasPath)) throw new AnchorInputError('the build wrote no skeleton.atlas');
  if (!existsSync(skeletonPath)) throw new AnchorInputError('the build wrote no skeleton.json');
  const atlas = parseAtlasText(readFileSync(atlasPath, 'utf8'));
  mkdirSync(liftDir, { recursive: true });
  const seen = new Set<string>();
  const lifted: Array<{ region: string; absPath: string; width: number; height: number }> = [];
  const scales = new Map<string, number>();
  let duplicates = 0;
  for (const page of atlas.pages) {
    const pagePath = isAbsolute(page.name) ? join(out, page.name) : resolveWrittenPath(out, page.name);
    if (!existsSync(pagePath)) throw new AnchorInputError(`the atlas names page ${JSON.stringify(page.name)} and the build wrote no such file`);
    const plate = readPlate(pagePath);
    for (const region of page.regions) {
      const name = region.name.trim();
      if (seen.has(name)) {
        duplicates++;
        continue;
      }
      seen.add(name);
      const absPath = join(liftDir, `${String(lifted.length).padStart(4, '0')}.png`);
      extractRegion(plate, region).writePng(absPath);
      lifted.push({ region: name, absPath, width: region.originalWidth, height: region.originalHeight });
      scales.set(name, page.scale);
    }
  }
  if (lifted.length === 0) throw new AnchorInputError('the atlas states no region');
  const sizes = new Map(lifted.map((p) => [p.region, { width: p.width, height: p.height }]));
  const skeletonText = readFileSync(skeletonPath, 'utf8');
  const footprints = packFootprints(skeletonText, (region) => sizes.get(region));
  const inputs = lifted.map((p): PackInput => {
    const footprint = footprints.get(p.region) ?? undefined;
    return footprint === undefined ? p : { ...p, footprint };
  });
  return { inputs, duplicates, skeletonText, scales };
}

/** A `--regions` document as generated-set shapes, refused by name where an entry is not one. */
export function readRegionSet(path: string): PolypackShape[] {
  if (!existsSync(path)) throw new AnchorInputError(`no such region set ${path}`);
  let value: unknown;
  try {
    value = JSON.parse(readFileSync(path, 'utf8'));
  } catch (err) {
    throw new AnchorInputError(`${path}: not JSON — ${(err as Error).message}`);
  }
  const list = Array.isArray(value)
    ? value
    : typeof value === 'object' && value !== null && Object.hasOwn(value, 'regions') && Array.isArray((value as Record<string, unknown>).regions)
      ? ((value as Record<string, unknown>).regions as unknown[])
      : null;
  if (list === null) throw new AnchorInputError(`${path}: neither an array of regions nor an object whose "regions" is one`);
  if (list.length === 0) throw new AnchorInputError(`${path}: no regions`);
  const seen = new Set<string>();
  return list.map((entry, i): PolypackShape => {
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
      throw new AnchorInputError(`${path}: regions[${i}] is not an object, got ${JSON.stringify(entry)}`);
    }
    const e = entry as Record<string, unknown>;
    const width = e.width ?? e.w;
    const height = e.height ?? e.h;
    const hull = e.hull;
    const named = e.region ?? e.name;
    if (!Number.isSafeInteger(width) || (width as number) < 1) throw new AnchorInputError(`${path}: regions[${i}] has no positive integer "width" (or "w"), got ${JSON.stringify(width)}`);
    if (!Number.isSafeInteger(height) || (height as number) < 1) throw new AnchorInputError(`${path}: regions[${i}] has no positive integer "height" (or "h"), got ${JSON.stringify(height)}`);
    if (!Array.isArray(hull) || hull.length < 6 || hull.length % 2 !== 0 || !hull.every((n) => typeof n === 'number' && Number.isFinite(n))) {
      throw new AnchorInputError(`${path}: regions[${i}] "hull" is not a flat loop of at least three [x, y] pairs of finite numbers`);
    }
    if (named !== undefined && (typeof named !== 'string' || named === '')) {
      throw new AnchorInputError(`${path}: regions[${i}] "region" (or "name") must be a non-empty string, got ${JSON.stringify(named)}`);
    }
    const region = typeof named === 'string' ? named : `region_${String(i).padStart(3, '0')}`;
    if (region.includes('/') || region.includes('\\') || region === '.' || region === '..') {
      throw new AnchorInputError(`${path}: regions[${i}] name ${JSON.stringify(region)} must be a simple file-safe name`);
    }
    if (seen.has(region)) {
      throw new AnchorInputError(`${path}: regions[${i}] duplicates region name ${JSON.stringify(region)}`);
    }
    seen.add(region);
    return { region, width: width as number, height: height as number, hull: hull as number[] };
  });
}
