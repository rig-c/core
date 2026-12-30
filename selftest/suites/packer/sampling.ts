import { packInputsOf, packFixture } from '../../support/atlas-fixture-probes.ts';
import { optsForFixture } from '../../support/legacy-fixtures.ts';
import { join } from 'node:path';
import { compile } from '../../../src/compile.ts';
import { type CompileResult } from '../../../src/types.ts';
import { DEFAULT_PADDING, extractRegion, parseAtlasText } from '../../../src/atlas.ts';
import { BACKGROUND, framingViewport, posableFromText, PROTOCOL_FPS, renderFrame, sampleAll, sampleSetupPose } from '../../../src/render.ts';
import { type Fixture } from '../../../fixtures/public.ts';
import { readPlate } from '../../../tools/plate.ts';

/** The worst per-channel difference between two renders of the same skeleton, and how many. */
export function renderDelta(
  result: CompileResult,
  looseDir: string,
  packedText: string,
  packedDir: string,
): { frames: number; samples: number; total: number; worst: number } {
  const loose = posableFromText(result.skeletonText, result.atlasText, looseDir);
  const tight = posableFromText(result.skeletonText, packedText, packedDir);
  const viewport = framingViewport(loose.data, 256);
  if (!viewport) return { frames: 0, samples: 0, total: 0, worst: 0 };
  const looseSets =
    loose.data.animations.length === 0
      ? new Map([[SETUP_SET, sampleSetupPose(loose.data)]])
      : sampleAll(loose.data, PROTOCOL_FPS);
  const tightSets =
    tight.data.animations.length === 0
      ? new Map([[SETUP_SET, sampleSetupPose(tight.data)]])
      : sampleAll(tight.data, PROTOCOL_FPS);
  let frames = 0;
  let samples = 0;
  let total = 0;
  let worst = 0;
  for (const [name, looseFrames] of looseSets) {
    const tightFrames = tightSets.get(name);
    if (!tightFrames) continue;
    for (let i = 0; i < looseFrames.length && i < tightFrames.length; i++) {
      const a = renderFrame(looseFrames[i], loose.pages, viewport, BACKGROUND);
      const b = renderFrame(tightFrames[i], tight.pages, viewport, BACKGROUND);
      frames++;
      total += a.data.length;
      for (let k = 0; k < a.data.length; k++) {
        const d = Math.abs(a.data[k] - b.data[k]);
        if (d === 0) continue;
        samples++;
        if (d > worst) worst = d;
      }
    }
  }
  return { frames, samples, total, worst };
}

/** The key `sampleSetupPose`'s one frame set is filed under here. Not an animation name. */
const SETUP_SET = 'setup';

/** One kind of piece's sampling-coordinate agreement between a loose and a packed pose. */
interface CoordinateAgreement {
  /** Coordinates compared. */
  coords: number;
  /** How many were not exactly equal. */
  differing: number;
  /** Worst absolute difference, in page texels. */
  worst: number;
}

/**
 * The packed pose's sampling coordinates against the loose pose's, in texels.
 *
 * ⭐ This is the measurement that closed issue #266's first follow-up, and the
 * reason it is a gate rather than a note. `src/render.ts` samples a page at
 * `u · pageWidth − 0.5`, so a packed piece's coordinate is `regionX + localTexel`
 * where a loose one's is `localTexel` — the comparison is therefore
 * `u · pageWidth − regionX` against the loose `u · pageWidth`, which is exactly
 * what "sample in region-local coordinates" could ever recover. Split by piece
 * kind, because the two answers are different and the difference is the finding:
 * a region attachment's coordinate is recovered exactly, a mesh's is not, and a
 * mesh's cannot be — `spine-core` holds mesh page UVs in a `Float32Array` and the
 * low bits are gone before rigc reads them. See `src/atlas.ts`'s header.
 *
 * The loose build has one region per page, so a piece's page filename IS its
 * region name (`PK09` asserts that emit literally), which is what joins the two
 * poses without a second index.
 */
export function samplingCoordinates(fixture: Fixture): { region: CoordinateAgreement; mesh: CoordinateAgreement } {
  const opts = optsForFixture(fixture);
  const result = compile(opts);
  const packed = packFixture(fixture, DEFAULT_PADDING);
  const loose = posableFromText(result.skeletonText, result.atlasText, opts.outDir);
  const tight = posableFromText(result.skeletonText, packed.atlasText, packed.dir);
  const rects = new Map<string, { x: number; y: number }>();
  for (const page of parseAtlasText(packed.atlasText).pages) {
    for (const region of page.regions) rects.set(region.name.trim(), { x: region.x, y: region.y });
  }
  const looseSets = loose.data.animations.length === 0 ? new Map([[SETUP_SET, sampleSetupPose(loose.data)]]) : sampleAll(loose.data, PROTOCOL_FPS);
  const tightSets = tight.data.animations.length === 0 ? new Map([[SETUP_SET, sampleSetupPose(tight.data)]]) : sampleAll(tight.data, PROTOCOL_FPS);
  const out = {
    region: { coords: 0, differing: 0, worst: 0 },
    mesh: { coords: 0, differing: 0, worst: 0 },
  };
  for (const [name, looseFrames] of looseSets) {
    const tightFrames = tightSets.get(name);
    if (!tightFrames) continue;
    for (let f = 0; f < looseFrames.length && f < tightFrames.length; f++) {
      const a = looseFrames[f].pieces;
      const b = tightFrames[f].pieces;
      for (let i = 0; i < a.length && i < b.length; i++) {
        const loosePage = loose.pages.get(a[i].page);
        const tightPage = tight.pages.get(b[i].page);
        const rect = rects.get(a[i].page.replace(/^.*\//, '').replace(/\.png$/i, ''));
        if (!loosePage || !tightPage || !rect) continue;
        const bucket = a[i].kind === 'mesh' ? out.mesh : out.region;
        for (let k = 0; k + 1 < a[i].uvs.length && k + 1 < b[i].uvs.length; k += 2) {
          const dx = Math.abs(b[i].uvs[k] * tightPage.width - rect.x - a[i].uvs[k] * loosePage.width);
          const dy = Math.abs(b[i].uvs[k + 1] * tightPage.height - rect.y - a[i].uvs[k + 1] * loosePage.height);
          bucket.coords += 2;
          if (dx !== 0) bucket.differing++;
          if (dy !== 0) bucket.differing++;
          bucket.worst = Math.max(bucket.worst, dx, dy);
        }
      }
    }
  }
  return out;
}

/** Every fixture's parts, byte-compared against what the page gives back. */
export function losslessReport(
  fixture: Fixture,
  padding: number,
  pageEdges: 'pot' | 'free' = 'pot',
): { regions: number; wrong: string[] } {
  const packed = packFixture(fixture, padding, pageEdges);
  const parsed = parseAtlasText(packed.atlasText);
  const inputs = packInputsOf(packed.result.images);
  const wrong: string[] = [];
  let regions = 0;
  for (const page of parsed.pages) {
    const plate = readPlate(join(packed.dir, page.name));
    for (const region of page.regions) {
      regions++;
      const input = inputs.find((i) => i.region === region.name.trim());
      if (!input) {
        wrong.push(`${region.name.trim()} (no such part)`);
        continue;
      }
      const source = readPlate(input.absPath);
      const lifted = extractRegion(plate, region);
      if (lifted.width !== source.width || lifted.height !== source.height) {
        wrong.push(`${region.name.trim()} (${lifted.width}x${lifted.height} vs ${source.width}x${source.height})`);
        continue;
      }
      for (let k = 0; k < source.data.length; k++) {
        if (source.data[k] === lifted.data[k]) continue;
        wrong.push(`${region.name.trim()} (byte ${k}: ${source.data[k]} vs ${lifted.data[k]})`);
        break;
      }
    }
  }
  return { regions, wrong };
}
