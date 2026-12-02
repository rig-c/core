import { ATLAS_EDIT_TWIN, packInputsOf, packFixture, runtimePageRect } from '../support/atlas-fixture-probes.ts';
import { buildContourRig, CONTOUR_ATTACHMENT, CONTOUR_W, CONTOUR_H } from '../support/contour-probes.ts';
import { emittedMeshes } from '../support/mesh-geometry-probes.ts';
import { refusalOf } from '../support/build-probes.ts';
import { stageFieldsOf } from '../support/skeleton-probes.ts';
import { floorProbes } from '../support/floor-probes.ts';
import { firstFew, probeDetail, reportCase } from '../support/report.ts';
import { runCli } from '../support/run-cli.ts';
import { ROOT } from '../support/root.ts';
import { harnessTemp } from '../support/harness-temp.ts';
import { writeProbeRig } from '../support/probe-rig.ts';
import { threadedModel, validate, type ModelTwin } from '../support/supplier-journal.ts';
import { optsForFixture, type Options } from '../support/legacy-fixtures.ts';
import { buildRootIn, galleryExampleNames } from '../support/omission-builds.ts';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { TextureAtlas } from '@esotericsoftware/spine-core';
import { buildAtlasText, compile } from '../../src/compile.ts';
import { modelDocument, pagesOfAtlas } from '../../src/model.ts';
import type { CompiledImage, CompileResult } from '../../src/types.ts';
import {
  DEFAULT_PADDING,
  DEFAULT_PAGE_SIZE,
  extractRegion,
  FREE_EDGE_STEP,
  freePageSearch,
  packAtlas,
  pageFootprint,
  placeAtWidth,
  parseAtlasText,
  type PackInput,
  emptyTally,
  FOOTPRINT_SLACK,
  footprintCell,
  footprintPass,
  packFootprints,
  type FootprintAnchors,
  type PassTally,
} from '../../src/atlas.ts';
import { BACKGROUND, framingViewport, posableFromText, PROTOCOL_FPS, renderFrame, sampleAll, sampleSetupPose } from '../../src/render.ts';
import { readPngInfo } from '../../src/png.ts';
import { runtimeFacts, runtimeRigFacts, VALIDATE_PROFILES, type ValidateProfile } from '../../src/validate.ts';
import { validateModel, type ModelReport } from '../../src/assertions/model/index.ts';
import type { Fixture } from '../../fixtures/public.ts';
import { Plate, readPlate } from '../../tools/plate.ts';
import { a49PackedFootprintsDoNotOverlap } from '../../src/assertions/bodies/a49.ts';
import { regionFootprints } from '../../src/assertions/footprints.ts';
import { POLYPACK_GAIN_SEED, POLYPACK_SEED, polypackShapes, writePolypackInputs } from '../../fixtures/polypack_shapes.ts';
import { anchorMain, tracedInputs, tracedPack } from '../../tools/pack_anchor.ts';
import { CONTOUR_GENERATOR_DEFAULTS, regionKindRegions, type Tightness } from '../../tools/trace_footprint.ts';
import { stagelessOptionsFor, manifestBaseAndOverlay, gateLooseAndPacked } from '../support/loose-packed-probes.ts';
import { SLIDE_MOTION } from '../support/slide-probe-motion.ts';
import { gateStagelessSpecBackdrop } from './currency.ts';
import { writeOpaqueProbeArt, turnedPack } from '../support/packer-probe-art.ts';

// ---------------------------------------------------------------------------
// the atlas packer and the importer — issue #4
// ---------------------------------------------------------------------------
//
// ⭐ **What actually has to be true, and it is not what the flag's name suggests.**
// `--pack` moves bytes onto a shared page. The interesting claim is not that the
// arrangement happened, it is that NOTHING ELSE happened: the same specs must
// still compile to the same skeleton, and the picture must still be the picture.
// So the controls below are ordered by how much they would let through.
//
//   * `PK02` is the exact one and the strongest: every region lifted back off the
//     page equals the loose PNG byte for byte. A packer that resampled, scaled,
//     trimmed or turned anything fails here and cannot be argued with.
//   * `PK05` is the rendered one, and it is stated as a BOUND rather than as
//     byte-identity — measured, not conceded. `PK18` says which half of a pose
//     that bound is about, and it is not the half issue #266 assumed: a packed
//     **region**'s sampling coordinate comes back EXACTLY (the origin, the region
//     extent and the page edge are all integers and the page is a power of two),
//     while a **mesh**'s cannot, because `spine-core` holds mesh page UVs in a
//     `Float32Array` and `f32(u + regionUVs[i] x width)` has dropped the low bits
//     before rigc reads the array. That is why the two rigs that are not
//     byte-identical are the two with meshes. Measured across three fixtures and
//     every frame of every animation:
//     the worst channel difference is **exactly 1**, on 0 to 480 samples out of
//     7 to 21 million, and on the repository's own thirteen rigs eleven are
//     byte-identical over 1,101 frames. The two that are not are the two with
//     meshes, at 1 and 146 samples of 6 and 60 million, all off by one.
//   * `PK06` is why `PK05`'s bound is a gate and not a shrug. The same
//     measurement with the gutter removed reports 22,000 to 60,000 samples and a
//     worst difference of 59 to 77 — bleed is three orders of magnitude louder
//     than arithmetic, and every wrong-texel bug is bleed-shaped.
//
// 🔒 Byte-identity for a build with no new flags is `PK09`, which spells the
// emitted shape out literally rather than comparing against another run of the
// same code.




/** The worst per-channel difference between two renders of the same skeleton, and how many. */
function renderDelta(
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
function samplingCoordinates(fixture: Fixture): { region: CoordinateAgreement; mesh: CoordinateAgreement } {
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
function losslessReport(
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


// ---------------------------------------------------------------------------
// polygon packing — the footprints a pack keeps apart (issue #1099)
// ---------------------------------------------------------------------------
//
// ⭐ Read here from the two files a build writes, by a reader of its own and not
// by `packFootprints`: the packer and this check must not share the reading
// they are held to agree on. What a region's attachments draw is its hull loop
// — the mesh's first `hull` UVs over the region's own size — or, for any
// region a region attachment names, its whole rectangle.

/** A point in texels. */
type Texel2 = [number, number];

const isRecordValue = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * What each region of a build draws, in the region's own texels (x right, y
 * down from the drawing's top-left): `'rect'`, or the hull loops of the meshes
 * that sample it. The region an attachment samples is its `path`, else its
 * `name`, else its key; a linked mesh draws its `source`'s hull over its own
 * region; a sequence samples `name + (start + frame)` padded to `digits`.
 */
function drawnLoops(skeletonText: string, sizeOf: (region: string) => { width: number; height: number } | undefined): Map<string, 'rect' | Texel2[][]> {
  const doc: unknown = JSON.parse(skeletonText);
  const skins = isRecordValue(doc) && Array.isArray(doc.skins) ? doc.skins.filter(isRecordValue) : [];
  const out = new Map<string, 'rect' | Texel2[][]>();
  const mark = (region: string, loop: number[] | null): void => {
    const held = out.get(region);
    if (held === 'rect') return;
    const size = sizeOf(region);
    if (loop === null || size === undefined) {
      out.set(region, 'rect');
      return;
    }
    const points: Texel2[] = [];
    for (let i = 0; i + 1 < loop.length; i += 2) points.push([loop[i] * size.width, loop[i + 1] * size.height]);
    if (held === undefined) out.set(region, [points]);
    else held.push(points);
  };
  for (const skin of skins) {
    if (!isRecordValue(skin.attachments)) continue;
    for (const [slot, table] of Object.entries(skin.attachments)) {
      if (!isRecordValue(table)) continue;
      for (const [key, att] of Object.entries(table)) {
        if (!isRecordValue(att)) continue;
        const type = att.type ?? 'region';
        if (type !== 'region' && type !== 'mesh' && type !== 'linkedmesh') continue;
        const base = typeof att.path === 'string' ? att.path : typeof att.name === 'string' ? att.name : key;
        const seq = att.sequence;
        const regions = isRecordValue(seq) && typeof seq.count === 'number'
          ? Array.from({ length: seq.count }, (_, f) => base + String((typeof seq.start === 'number' ? seq.start : 1) + f).padStart(typeof seq.digits === 'number' ? seq.digits : 0, '0'))
          : [base];
        let geometry: Record<string, unknown> | undefined;
        if (type === 'mesh') geometry = att;
        if (type === 'linkedmesh') {
          const host = skins.find((s) => s.name === (typeof att.skin === 'string' ? att.skin : 'default'));
          const hostTable = host !== undefined && isRecordValue(host.attachments) ? host.attachments[typeof att.slot === 'string' ? att.slot : slot] : undefined;
          const source = isRecordValue(hostTable) ? hostTable[typeof att.source === 'string' ? att.source : String(att.parent)] : undefined;
          geometry = isRecordValue(source) ? source : undefined;
        }
        const uvs = geometry?.uvs;
        const hull = geometry?.hull;
        const loop = Array.isArray(uvs) && typeof hull === 'number' ? uvs.slice(0, 2 * hull).map(Number) : null;
        for (const region of regions) mark(region, loop);
      }
    }
  }
  return out;
}

const cross2 = (o: Texel2, a: Texel2, b: Texel2): number => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
const between = (a: number, x: number, b: number): boolean => Math.min(a, b) <= x && x <= Math.max(a, b);

/** Whether two closed segments share a point. */
function segmentsMeet(p1: Texel2, p2: Texel2, p3: Texel2, p4: Texel2): boolean {
  const d1 = cross2(p3, p4, p1);
  const d2 = cross2(p3, p4, p2);
  const d3 = cross2(p1, p2, p3);
  const d4 = cross2(p1, p2, p4);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) return true;
  const on = (a: Texel2, q: Texel2, b: Texel2): boolean => between(a[0], q[0], b[0]) && between(a[1], q[1], b[1]);
  return (d1 === 0 && on(p3, p1, p4)) || (d2 === 0 && on(p3, p2, p4)) || (d3 === 0 && on(p1, p3, p2)) || (d4 === 0 && on(p1, p4, p2));
}

function pointSegmentDistance(p: Texel2, a: Texel2, b: Texel2): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len = dx * dx + dy * dy;
  const t = len === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

/** Even-odd: whether `p` is inside the closed loop's interior. */
function insideLoop(p: Texel2, loop: readonly Texel2[]): boolean {
  let inside = false;
  for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
    const [xi, yi] = loop[i];
    const [xj, yj] = loop[j];
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** The Euclidean distance between two closed polygons, 0 when they meet (an edge in common, or one inside the other). */
function loopDistance(a: readonly Texel2[], b: readonly Texel2[]): number {
  let best = Infinity;
  for (let i = 0; i < a.length; i++) {
    const a0 = a[i];
    const a1 = a[(i + 1) % a.length];
    for (let j = 0; j < b.length; j++) {
      const b0 = b[j];
      const b1 = b[(j + 1) % b.length];
      if (segmentsMeet(a0, a1, b0, b1)) return 0;
      best = Math.min(best, pointSegmentDistance(a0, b0, b1), pointSegmentDistance(a1, b0, b1), pointSegmentDistance(b0, a0, a1), pointSegmentDistance(b1, a0, a1));
    }
  }
  if (insideLoop(a[0], b) || insideLoop(b[0], a)) return 0;
  return best;
}

/** What `packedFootprintFindings` measured. */
interface FootprintReading {
  /** Regions read, and how many of them are hulls. */
  regions: number;
  hulls: number;
  /** Pairs of regions on one page, and how many of those pairs' RECTANGLES overlap — what the mode is for. */
  pairs: number;
  rectanglesOverlapping: number;
  /** The least distance between two footprints on one page, in texels. */
  closest: number;
  findings: string[];
}

/**
 * The geometric check the gate of issue #1099 will make (`A49`, a second
 * landing), written here first so that landing reuses it: on every page of a
 * packed atlas, no two regions' drawn footprints — a mesh region's hull in page
 * texels, read from its UVs and the region's bounds; a region attachment's
 * rectangle — meet, and none comes closer to another than `padding`. A finding
 * names the page, both regions and the distance.
 *
 * Exact where it can be: whether two footprints meet is decided by orientation
 * tests on the coordinates as given, and the distance is the least
 * point-to-segment distance in doubles, read against `padding` with no margin.
 */
function packedFootprintFindings(atlasText: string, skeletonText: string, padding: number): FootprintReading {
  const parsed = parseAtlasText(atlasText);
  const sizes = new Map(parsed.regions.map((r) => [r.name.trim(), { width: r.originalWidth, height: r.originalHeight }]));
  const drawn = drawnLoops(skeletonText, (region) => sizes.get(region));
  const out: FootprintReading = { regions: 0, hulls: 0, pairs: 0, rectanglesOverlapping: 0, closest: Infinity, findings: [] };
  for (const page of parsed.pages) {
    const feet = page.regions.map((region) => {
      const name = region.name.trim();
      const top = region.originalHeight - region.offsetY - region.height;
      const rect: Texel2[] = [
        [region.x, region.y],
        [region.x + region.width, region.y],
        [region.x + region.width, region.y + region.height],
        [region.x, region.y + region.height],
      ];
      const loops = drawn.get(name);
      out.regions++;
      if (loops === undefined || loops === 'rect' || region.degrees !== 0) return { name, rect, loops: [rect] };
      out.hulls++;
      return { name, rect, loops: loops.map((loop) => loop.map(([x, y]): Texel2 => [region.x + x - region.offsetX, region.y + y - top])) };
    });
    for (let i = 0; i < feet.length; i++) {
      for (let j = i + 1; j < feet.length; j++) {
        const a = feet[i];
        const b = feet[j];
        out.pairs++;
        const [ax0, ay0] = a.rect[0];
        const [ax1, ay1] = a.rect[2];
        const [bx0, by0] = b.rect[0];
        const [bx1, by1] = b.rect[2];
        if (ax0 < bx1 && bx0 < ax1 && ay0 < by1 && by0 < ay1) out.rectanglesOverlapping++;
        let d = Infinity;
        for (const la of a.loops) for (const lb of b.loops) d = Math.min(d, loopDistance(la, lb));
        out.closest = Math.min(out.closest, d);
        if (d === 0) out.findings.push(`page "${page.name}": the footprints of "${a.name}" and "${b.name}" meet`);
        else if (d < padding) out.findings.push(`page "${page.name}": the footprints of "${a.name}" and "${b.name}" are ${d.toFixed(4)} texels apart, closer than the padding ${padding}`);
      }
    }
  }
  return out;
}

/**
 * Every region whose page texels within one texel of what it draws are not
 * its own — the values `extrudeCell` gives its cell: the plate's texel, the
 * edge extended into the gutter. One texel is where a bilinear tap anywhere
 * inside a footprint can reach, so a region that passes draws on the page what
 * it drew loose. Brute force over every cell texel, and independent of the
 * packer's own protected sets: a texel's square grown by one texel on every
 * side is tested against each hull loop (a loop vertex inside it, its centre
 * inside the loop, or an edge crossing it); a rectangle region is held to its
 * whole cell.
 */
function footprintTexelsWrong(pages: readonly Plate[], atlasText: string, skeletonText: string, inputs: readonly PackInput[], padding: number): { checked: number; texels: number; wrong: string[] } {
  const parsed = parseAtlasText(atlasText);
  const sizes = new Map(parsed.regions.map((r) => [r.name.trim(), { width: r.originalWidth, height: r.originalHeight }]));
  const drawn = drawnLoops(skeletonText, (region) => sizes.get(region));
  const wrong: string[] = [];
  let checked = 0;
  let texels = 0;
  parsed.pages.forEach((page, p) => {
    const plate = pages[p];
    for (const region of page.regions) {
      const name = region.name.trim();
      const input = inputs.find((i) => i.region === name);
      if (input === undefined) {
        wrong.push(`${name} (no such part)`);
        continue;
      }
      checked++;
      const source = readPlate(input.absPath);
      const loops = drawn.get(name);
      const hulls = loops === undefined || loops === 'rect' ? null : loops.map((loop) => loop.map(([x, y]): Texel2 => [x + padding, y + padding]));
      const reaches = (cx: number, cy: number): boolean => {
        if (hulls === null) return true;
        const box: Texel2[] = [[cx - 1, cy - 1], [cx + 2, cy - 1], [cx + 2, cy + 2], [cx - 1, cy + 2]];
        return hulls.some((loop) => loopDistance(box, loop) === 0);
      };
      let first: string | null = null;
      for (let cy = 0; cy < source.height + 2 * padding && first === null; cy++) {
        for (let cx = 0; cx < source.width + 2 * padding && first === null; cx++) {
          if (!reaches(cx, cy)) continue;
          texels++;
          const sx = Math.max(0, Math.min(source.width - 1, cx - padding));
          const sy = Math.max(0, Math.min(source.height - 1, cy - padding));
          const want = source.get(sx, sy);
          const got = plate.get(region.x - padding + cx, region.y - padding + cy);
          if (want.some((v, c) => v !== got[c])) first = `${name} (cell texel ${cx},${cy}: page ${got.join(',')} where its own is ${want.join(',')})`;
        }
      }
      if (first !== null) wrong.push(first);
    }
  });
  return { checked, texels, wrong };
}

/**
 * The four `degrees` values `MeshAttachment.computeUVs` gives their own branch.
 *
 * Every other integer the atlas parser accepts — and it accepts any, `rotate:`
 * is a bare `parseInt` — falls to the same `default:` as 0 in the runtime, so
 * there is no fifth case to cover and no fifth case to refuse.
 */
const TURNS = [0, 90, 180, 270] as const;


/** The same plate turned by a quarter, a half or three quarters — the asymmetry probe. */
function plateTurned(plate: Plate, degrees: number): Plate {
  const out = degrees === 180 ? new Plate(plate.width, plate.height) : new Plate(plate.height, plate.width);
  for (let y = 0; y < plate.height; y++) {
    for (let x = 0; x < plate.width; x++) {
      if (degrees === 90) out.set(y, plate.width - 1 - x, plate.get(x, y));
      else if (degrees === 180) out.set(plate.width - 1 - x, plate.height - 1 - y, plate.get(x, y));
      else out.set(plate.height - 1 - y, x, plate.get(x, y));
    }
  }
  return out;
}

/** Whether two plates are the same size and the same bytes. */
function samePlate(a: Plate, b: Plate): boolean {
  return a.width === b.width && a.height === b.height && a.data.every((v, k) => v === b.data[k]);
}

/** Two packs that are one pack: the same atlas text and every page's pixels. */
function packsSame(a: ReturnType<typeof packAtlas>, b: ReturnType<typeof packAtlas>): boolean {
  return a.atlasText === b.atlasText && a.pages.length === b.pages.length && a.pages.every((p, i) => p.plate.data.every((v, k) => v === b.pages[i].plate.data[k]));
}

/** One set PK96–PK99 pack: values only, so it crosses a process boundary as JSON (issue #1128). */
interface AnchorSet {
  name: string;
  inputs: PackInput[];
  skeleton: string;
  pageSize: number;
}

/** What a pack is reduced to for PK96–PK99: every page's size and the candidate kept. */
interface PackFigures {
  pages: Array<{ width: number; height: number }>;
  candidate: ReturnType<typeof packAtlas>['candidate'];
}

/** One (set, page edges) row of PK96–PK99, as the controls read it. */
export interface AnchorRow {
  name: string;
  pageEdges: 'pot' | 'free';
  rect: PackFigures;
  box: PackFigures;
  poly: PackFigures;
  same: boolean;
  texels: { checked: number; texels: number; wrong: string[] } | null;
}

/**
 * One row of PK96–PK99 (issue #1104): the set packed `rect`, `polygon` under the
 * owned box's anchor alone, and `polygon` as it packs — made again and from its
 * parts reversed for PK99, and the brute force over the polygon pack for PK98.
 *
 * ⚡ Module-level and over values (issue #1128) so the same code runs in this
 * process at `--jobs 1` and in a unit process above it (`selftestUnit`): it
 * reads nothing but its arguments and the part PNGs their `absPath`s name,
 * writes nothing, records no seeded draw and makes no `validate` call — the
 * three things a child's process would keep from the parent's run state.
 *
 * 🧮 Each row keeps the FIGURES its controls compare — every page's size and
 * the candidate kept — and never a pack's decoded pages (issue #1121): held
 * whole, five packs per set and page edge put about 140 packs of pages in
 * memory at once, the packer suite's +1.3 GB peak. The two readings that need
 * a pack's pixels are taken here, while its pages are still in hand: PK99's
 * sameness, and PK98's brute force over the polygon pack.
 */
export function anchorRowOf(set: AnchorSet, pageEdges: 'pot' | 'free'): AnchorRow {
  const figuresOf = (r: ReturnType<typeof packAtlas>): PackFigures => ({
    pages: r.pages.map((p) => ({ width: p.width, height: p.height })),
    candidate: r.candidate,
  });
  const base = { pageEdges, pageSize: set.pageSize };
  const name = `${set.name}/${pageEdges}`;
  const rect = figuresOf(packAtlas(set.inputs, base));
  const box = figuresOf(packAtlas(set.inputs, { ...base, shape: 'polygon', footprintAnchors: 'box' }));
  const packed = packAtlas(set.inputs, { ...base, shape: 'polygon' });
  const same = packsSame(packed, packAtlas(set.inputs, { ...base, shape: 'polygon' })) && packsSame(packed, packAtlas(set.inputs.slice().reverse(), { ...base, shape: 'polygon' }));
  const texels = packed.candidate === 'rect' ? null : footprintTexelsWrong(packed.pages.map((p) => p.plate), packed.atlasText, set.skeleton, set.inputs, packed.padding);
  return { name, pageEdges, rect, box, poly: figuresOf(packed), same, texels };
}

/** A pack row's unit (issue #1128): the set and the page edges, both values. */
export type AnchorUnitSpec = { kind: 'anchor-row'; set: AnchorSet; pageEdges: 'pot' | 'free' };

interface PackerSuiteDependencies {
  OVERLAY: Fixture;
  ARTICULATED: Fixture;
  PACK_FIXTURES: ReadonlyArray<readonly [string, Fixture]>;
  inUnits: (specs: readonly AnchorUnitSpec[], jobs?: number) => AnchorRow[];
  selftestUnitWork: (spec: AnchorUnitSpec) => AnchorRow;
}

export function runPackerSuite({ OVERLAY, ARTICULATED, PACK_FIXTURES, inUnits, selftestUnitWork }: PackerSuiteDependencies): number {
  console.log('\n── atlas packer + importer (issue #4) ──');
  let bad = 0;
  const say = (name: string, ok: boolean, detail: string, why: string): void => {
    bad += reportCase(name, ok, detail, why);
  };

  // --- PK01: the arrangement itself -----------------------------------------
  const overlayCompile = compile(optsForFixture(OVERLAY));
  const overlayPack = packAtlas(packInputsOf(overlayCompile.images), {});
  const isPot = (n: number): boolean => n > 0 && (n & (n - 1)) === 0;
  const placedRegions = new Set(overlayPack.placements.map((p) => p.region));
  say(
    'PK01_PACK_PUTS_EVERY_PART_ONTO_SHARED_PAGES',
    overlayPack.pages.length === 1 &&
      overlayCompile.images.length > 1 &&
      placedRegions.size === overlayCompile.images.length &&
      overlayPack.pages.every((p) => isPot(p.width) && isPot(p.height)) &&
      overlayPack.pages.every((p) => p.width <= DEFAULT_PAGE_SIZE && p.height <= DEFAULT_PAGE_SIZE),
    `${overlayCompile.images.length} loose part(s) -> ${overlayPack.pages.length} page(s) of ` +
      `${overlayPack.pages.map((p) => `${p.width}x${p.height} at ${(p.occupancy * 100).toFixed(1)}%`).join(', ')}`,
    'the npm keyword "atlas" promised this and nine loose PNGs used to compile to pages=9 regions=9 (issue #4, W14)',
  );
  say(
    'PK01B_PAGE_EDGES_ARE_POWERS_OF_TWO',
    overlayPack.pages.every((p) => isPot(p.width) && isPot(p.height)),
    `${overlayPack.pages.map((p) => `${p.width}x${p.height}`).join(', ')}`,
    'a region is sampled through `x / pageWidth`, and only a power-of-two denominator makes that division exact ' +
      'in binary floating point — which is what keeps a packed sample on the same grid as an unpacked one',
  );

  // --- PK02: the exact claim -------------------------------------------------
  const lossless = PACK_FIXTURES.map(([name, fixture]) => [name, losslessReport(fixture, DEFAULT_PADDING)] as const);
  const losslessWrong = lossless.flatMap(([name, r]) => r.wrong.map((w) => `${name}/${w}`));
  // 🔸 `probeDetail` rather than `RD02`'s line (issue #498). This is the shape
  // that helper is FOR and the only site in this tranche that is: the verdict is
  // one list's emptiness and its contents are what a FAIL has to print. Planted
  // with the packer sampling one source column over as it extrudes a cell, the
  // old detail printed `15 region(s) across 3 fixtures lifted back off their
  // page and compared byte for byte against the loose PNG` — the claim itself,
  // with zero data, on the run where all 15 differed. `P01`/`B01`'s shape, which
  // this card ranked fourth and #507 repaired one surface over.
  const losslessHeld = losslessWrong.length === 0;
  say(
    'PK02_EVERY_PACKED_REGION_IS_A_LOSSLESS_COPY',
    losslessHeld,
    probeDetail(
      losslessHeld,
      losslessWrong,
      `${lossless.reduce((n, [, r]) => n + r.regions, 0)} region(s) across ${lossless.length} fixtures lifted back ` +
        'off their page and compared byte for byte against the loose PNG',
      (count) => `${count} region(s) are not the bytes they were packed from:`,
    ),
    'this is the whole promise of the feature: packing is an arrangement of bytes, and a packer that resampled, ' +
      'scaled, trimmed or turned anything would be changing the art while claiming to move it',
  );
  if (losslessWrong.length > 0) console.log(`          wrong: ${losslessWrong.slice(0, 5).join('; ')}`);

  // --- PK03: determinism ----------------------------------------------------
  // Two independent compiles, and the second one's images handed over SHUFFLED:
  // the packer's own sort has to be the thing that decides the layout, because
  // `Bun.Glob` and `readdirSync` are unsorted and a caller that ever gathered
  // images that way would otherwise write a different page every run.
  const againImages = compile(optsForFixture(OVERLAY)).images;
  const shuffled = packInputsOf(againImages).slice().reverse();
  const packA = packAtlas(packInputsOf(overlayCompile.images), {});
  const packB = packAtlas(shuffled, {});
  const pageBytes = (result: ReturnType<typeof packAtlas>): string =>
    result.pages.map((p) => `${p.name}:${Buffer.from(p.plate.data).toString('base64').length}`).join('|');
  const pngHash = (result: ReturnType<typeof packAtlas>): string =>
    result.pages
      .map((p) => {
        const path = join(OVERLAY.dir, `det_${p.name}`);
        p.plate.writePng(path);
        return `${p.name}:${readFileSync(path).length}:${Buffer.from(readFileSync(path)).toString('base64').slice(-32)}`;
      })
      .join('|');
  // ⚠️ The clause asserted the identity while the figures beside it were the
  // PLACEMENT and PAGE counts — not a reading of anything compared (issue #638).
  // Planted with the second pack given one more pixel of gutter, the line printed
  // `atlas text and every page's pixels identical across two independent
  // compiles` over two layouts that were not. Each half is bound so it can be
  // named, which is also what puts a reading of the compared thing on the line.
  //
  // 🔸 The reading is the byte the two part at — `PK09`'s, one control below,
  // for the same claim. A length against a length is not a reading of an
  // identity, which this repair's own first run demonstrated by printing
  // `atlas text (394 B against 394 B)` over two different files.
  const partingByte = (a: string, b: string): number => {
    const shared = Math.min(a.length, b.length);
    for (let i = 0; i < shared; i++) if (a[i] !== b[i]) return i;
    return a.length === b.length ? -1 : shared;
  };
  const texelsOff = packA.pages.reduce((total, p, i) => {
    const other = packB.pages[i];
    if (other === undefined) return total + p.plate.data.length;
    return total + p.plate.data.reduce((n, v, k) => (v === other.plate.data[k] ? n : n + 1), 0);
  }, 0);
  // Bound once each: `pngHash` writes a PNG to read its length back, so naming
  // it in both the verdict and the reading would write four files to answer one
  // question.
  const bytesA = pageBytes(packA);
  const bytesB = pageBytes(packB);
  const hashA = pngHash(packA);
  const hashB = pngHash(packB);
  const packSame = [
    [
      'atlas text',
      packA.atlasText === packB.atlasText,
      `parting at byte ${partingByte(packA.atlasText, packB.atlasText)} of ${packA.atlasText.length}`,
    ],
    ['page bytes', bytesA === bytesB, `${bytesA} against ${bytesB}`],
    ['page PNGs', hashA === hashB, `${hashA} against ${hashB}`],
    [
      'page pixels',
      packA.pages.length === packB.pages.length &&
        packA.pages.every((p, i) => p.plate.data.every((v, k) => v === packB.pages[i].plate.data[k])),
      `${texelsOff} channel byte(s) differ over ${packA.pages.length} page(s) against ${packB.pages.length}`,
    ],
  ] as const;
  const packMoved = packSame.filter(([, same]) => !same);
  say(
    'PK03_TWO_PACKS_OF_THE_SAME_PARTS_ARE_BYTE_IDENTICAL',
    packMoved.length === 0,
    (packMoved.length === 0
      ? `atlas text and every page's pixels identical across two independent compiles`
      : `two independent compiles DIFFER in ${packMoved.map(([what, , reading]) => `${what} (${reading})`).join('; ')}`) +
      `, the second handed to the ` +
      `packer in reverse order (${packA.placements.length} placements, ${packA.pages.length} page(s))`,
    'a packer whose layout depended on the order it happened to receive its inputs would make every rebuild a ' +
      'different artifact, and A18 would be checking one arbitrary run against another',
  );

  // --- PK04: padding ---------------------------------------------------------
  // The gutter each region reserves is `padding` on every side, so two
  // neighbours end up at least 2*padding apart and every region sits at least
  // `padding` from the page edge. Measured as the smallest gap that exists.
  let minGap = Infinity;
  let minEdge = Infinity;
  for (const [, fixture] of PACK_FIXTURES) {
    const result = compile(optsForFixture(fixture));
    const packed = packAtlas(packInputsOf(result.images), { padding: DEFAULT_PADDING });
    for (const page of packed.pages) {
      const on = packed.placements.filter((p) => packed.pages[p.page].name === page.name);
      for (const a of on) {
        minEdge = Math.min(minEdge, a.x, a.y, page.width - (a.x + a.width), page.height - (a.y + a.height));
        for (const b of on) {
          if (a === b) continue;
          // Chebyshev gap between two axis-aligned rectangles: negative means overlap.
          const dx = Math.max(a.x - (b.x + b.width), b.x - (a.x + a.width));
          const dy = Math.max(a.y - (b.y + b.height), b.y - (a.y + a.height));
          minGap = Math.min(minGap, Math.max(dx, dy));
        }
      }
    }
  }
  say(
    'PK04_NO_TWO_REGIONS_ARE_CLOSER_THAN_THE_PADDING',
    minGap >= DEFAULT_PADDING && minEdge >= DEFAULT_PADDING,
    `closest pair ${minGap === Infinity ? 'n/a' : minGap}px apart, closest page edge ${minEdge}px, ` +
      `--padding ${DEFAULT_PADDING} across ${PACK_FIXTURES.length} fixtures`,
    'the gutter is what the edge extrusion is written into, and two regions in adjacent texels put one drawing ' +
      "inside the other's bilinear tap — which is PK06",
  );

  // --- PK05 / PK06: the rendered claim, and the control that gives it teeth ---
  const deltas = PACK_FIXTURES.map(([name, fixture]) => {
    const packed = packFixture(fixture, DEFAULT_PADDING);
    return [name, renderDelta(packed.result, optsForFixture(fixture).outDir, packed.atlasText, packed.dir)] as const;
  });
  const exact = deltas.filter(([, d]) => d.samples === 0).map(([n]) => n);
  say(
    'PK05_A_PACKED_RENDER_NEVER_READS_A_WRONG_TEXEL',
    deltas.every(([, d]) => d.frames > 0 && d.worst <= 1),
    deltas
      .map(
        ([name, d]) =>
          `${name}: ${d.frames} frame(s), ${d.samples}/${d.total} channel samples differ, worst ${d.worst}`,
      )
      .join('; ') + (exact.length ? ` — byte-identical on ${exact.join(', ')}` : ''),
    'a wrong texel is the failure this whole feature can have, and it cannot hide under a bound of 1: the only ' +
      "thing that reaches 1 is the sampling coordinate's last bit, because a packed region's UVs are x/pageWidth " +
      'rather than 0..1. Anything that reads the wrong pixel is PK06-shaped',
  );
  const bleeds = PACK_FIXTURES.map(([name, fixture]) => {
    const packed = packFixture(fixture, 0);
    return [name, renderDelta(packed.result, optsForFixture(fixture).outDir, packed.atlasText, packed.dir)] as const;
  });
  say(
    'PK06_A_MISSING_GUTTER_IS_LOUD_NOT_SUBTLE',
    bleeds.every(([, d]) => d.worst > 1 && d.samples > 1000),
    bleeds.map(([name, d]) => `${name}: ${d.samples} samples differ, worst ${d.worst}`).join('; ') +
      ` — against ${deltas.map(([, d]) => d.samples).join('/')} and worst 1 at --padding ${DEFAULT_PADDING}`,
    "red-first control for PK05: with --padding 0 the regions touch, bilinear reaches into the neighbour and the " +
      'difference is three orders of magnitude bigger. If this ever stopped being loud, PK05 would stop meaning ' +
      'anything',
  );

  // --- PK07 / PK08: the page's limits ---------------------------------------
  const tooBig = refusalOf(() =>
    packAtlas([{ region: 'wide', absPath: '/nowhere/wide.png', width: 200, height: 20 }], { pageSize: 128 }),
  );
  say(
    'PK07_A_PART_TOO_BIG_FOR_THE_PAGE_IS_REFUSED_BY_NAME',
    tooBig !== null &&
      tooBig.includes('"wide"') &&
      tooBig.includes('200x20') &&
      tooBig.includes('204x24') &&
      tooBig.includes('128x128') &&
      tooBig.includes('--page-size'),
    tooBig === null ? 'packed a 200px part onto a 128px page' : tooBig.slice(0, 170),
    'the format cannot split one drawing across two pages, so the only alternatives are a bigger page and no ' +
      'pack — and the message has to name both rather than leaving a part silently unplaced',
  );
  const spillDirs = writeProbeRig();
  const spillResult = compile({
    rigPath: spillDirs.rigPath,
    motionPath: (() => {
      const p = join(spillDirs.dir, 'probe.motion.json');
      writeFileSync(p, `${JSON.stringify(SLIDE_MOTION, null, 2)}\n`);
      return p;
    })(),
    outDir: spillDirs.outDir,
    imagesDir: spillDirs.dir,
  });
  // block.png is 12x8 and marker.png is 6x6; a 16x16 page holds one padded cell
  // and not two, so this is the smallest possible spill.
  const spilled = packAtlas(packInputsOf(spillResult.images), { pageSize: 16, padding: 1 });
  // ⚠️ The PAIRS that share a rectangle rather than the boolean that used to
  // stand here: a bound boolean gives the sentence below nothing to print, and
  // it printed `2 part(s) on a 16x16 page -> 2 page(s): block@skeleton.png,
  // marker@skeleton.png` — the spill reported as done — on a run where the two
  // regions were laid over each other (issue #498). Measured by making the
  // packer record every placement's page as 0.
  const overlapping = spilled.placements.flatMap((a) =>
    spilled.placements
      .filter(
        (b) =>
          a !== b &&
          a.page === b.page &&
          a.x < b.x + b.width &&
          b.x < a.x + a.width &&
          a.y < b.y + b.height &&
          b.y < a.y + a.height,
      )
      .map((b) => `${a.region} over ${b.region} on ${spilled.pages[a.page].name}`),
  );
  say(
    'PK08_A_SET_THAT_WILL_NOT_FIT_SPILLS_TO_ANOTHER_PAGE',
    spilled.pages.length === 2 &&
      spilled.placements.length === spillResult.images.length &&
      overlapping.length === 0 &&
      parseAtlasText(spilled.atlasText).pages.length === 2,
    `${spillResult.images.length} part(s) on a 16x16 page -> ${spilled.pages.length} page(s): ` +
      spilled.placements
        .map((p) => `${p.region}@${spilled.pages[p.page].name} at ${p.x},${p.y} ${p.width}x${p.height}`)
        .join(', ') +
      `; ${overlapping.length} pair(s) share a rectangle and the floor is 0` +
      (overlapping.length === 0 ? '' : ` — ${overlapping.join('; ')}`),
    'the alternative to a second page is overlapping two regions, which loads clean and draws one part over ' +
      'another',
  );

  // --- PK08B: and each spilled page is only as big as it needs to be ---------
  // ⭐ The oracle is the packer's OWN single-page path, which PK01 already holds
  // to picking the smallest power-of-two page a set fits: hand it one spilled
  // page's regions on their own and it must choose exactly the size that page
  // was written at. So this is a cross-check between the two paths rather than a
  // second opinion about what "smallest" means — and it is the whole of issue
  // #266's third follow-up, which is that a spill used to write `pageSize x
  // pageSize` for every page and charge a set that overflowed by one small part
  // a second full page of transparency.
  const spillInputs = new Map(packInputsOf(spillResult.images).map((input) => [input.region, input]));
  const pageSizeFaults: string[] = [];
  spilled.pages.forEach((page, index) => {
    const own = spilled.placements.filter((p) => p.page === index).map((p) => spillInputs.get(p.region));
    if (own.some((input) => input === undefined)) {
      pageSizeFaults.push(`${page.name}: a placement names a region no input has`);
      return;
    }
    const alone = packAtlas(own.filter((input): input is PackInput => input !== undefined), {
      pageSize: 16,
      padding: 1,
    });
    if (alone.pages.length !== 1) {
      pageSizeFaults.push(`${page.name}: its own ${own.length} region(s) re-pack to ${alone.pages.length} page(s)`);
      return;
    }
    if (alone.pages[0].width !== page.width || alone.pages[0].height !== page.height) {
      pageSizeFaults.push(
        `${page.name} is ${page.width}x${page.height} but its own regions fit ` +
          `${alone.pages[0].width}x${alone.pages[0].height}`,
      );
    }
  });
  say(
    'PK08B_A_SPILLED_PAGE_IS_ONLY_AS_BIG_AS_WHAT_IS_ON_IT',
    pageSizeFaults.length === 0 && spilled.pages.length > 1,
    `${spilled.pages.length} spilled page(s): ` +
      spilled.pages.map((p) => `${p.name} ${p.width}x${p.height} at ${(p.occupancy * 100).toFixed(1)}%`).join(', ') +
      (pageSizeFaults.length === 0 ? '' : ` — ${pageSizeFaults.join('; ')}`),
    'red-first: with every spilled page written at the maximum, this fixture\'s second page is 16x16 holding one ' +
      '6x6 part, and the same shape on gallery/portrait at --page-size 1024 is a second 1024x1024 page at 40.4% ' +
      'occupancy — 8.000 MiB of decoded RAM against 6.000 once the page is 1024x512. The page count is the ' +
      'positive control: with no spill there is nothing here to be too big',
  );

  // --- PK09: the default emit, spelled out ----------------------------------
  // Literal rather than a comparison against another run: `writeAtlasText` is
  // now shared with the packer, and the thing that must not move is the exact
  // text a build with no new flags has always written.
  const oneImage: CompiledImage[] = [
    { region: 'torso', page: '../parts/torso.png', absPath: '/x/torso.png', width: 40, height: 80, hasAlpha: true, isBase: false },
    { region: 'head', page: '../parts/head.png', absPath: '/x/head.png', width: 24, height: 24, hasAlpha: true, isBase: false },
  ];
  const expectedDefault =
    '../parts/torso.png\nsize: 40, 80\nfilter: Linear, Linear\npma: false\ntorso\nbounds: 0, 0, 40, 80\n' +
    'offsets: 0, 0, 40, 80\nrotate: 0\n\n' +
    '../parts/head.png\nsize: 24, 24\nfilter: Linear, Linear\npma: false\nhead\nbounds: 0, 0, 24, 24\n' +
    'offsets: 0, 0, 24, 24\nrotate: 0\n';
  // "Byte for byte" is the claim, so the byte the two part at is the detail.
  // The sentence used to describe the literal and nothing else, which is true
  // of the literal on every run including the one where the emit left it.
  const defaultAtlas = buildAtlasText(oneImage);
  const partsAtByte = (() => {
    const shared = Math.min(defaultAtlas.length, expectedDefault.length);
    for (let i = 0; i < shared; i++) if (defaultAtlas[i] !== expectedDefault[i]) return i;
    return defaultAtlas.length === expectedDefault.length ? -1 : shared;
  })();
  say(
    'PK09_THE_UNPACKED_EMIT_IS_BYTE_FOR_BYTE_WHAT_IT_ALWAYS_WAS',
    defaultAtlas === expectedDefault,
    'one page per part, one blank line between pages, no indentation, `rotate: 0`, asserted as the literal text: ' +
      `${defaultAtlas.length} byte(s) emitted against the literal's ${expectedDefault.length}, ` +
      (partsAtByte === -1
        ? 'identical byte for byte'
        : `parting at byte ${partsAtByte} — the emit reads ` +
          `${JSON.stringify(defaultAtlas.slice(partsAtByte, partsAtByte + 32))} where the literal reads ` +
          `${JSON.stringify(expectedDefault.slice(partsAtByte, partsAtByte + 32))}`),
    'the body of the default emit moved into src/atlas.ts so the packer could share it, and "the defaults change ' +
      'nothing" has to be a checked property of that move rather than a claim about two functions that look alike',
  );

  // --- PK10: the flag combinations that are refused -------------------------
  const combos: Array<[string, string[], string]> = [
    ['page-size without pack', ['--page-size', '512'], 'only means something with --pack'],
    ['padding without pack', ['--padding', '4'], 'only means something with --pack'],
    ['pack with copy-images', ['--pack', '--copy-images'], 'Drop --copy-images'],
    // `pack with spine-html` was the fourth pair until issue #266's second
    // follow-up. It is now an ordinary build — PK19 gates one — and the pair that
    // survives here is the two that really do ask one question twice.
  ];
  const comboDirs = writeProbeRig();
  writeFileSync(join(comboDirs.dir, 'probe.motion.json'), `${JSON.stringify(SLIDE_MOTION, null, 2)}\n`);
  const comboBase = [
    'build',
    '--rig', comboDirs.rigPath,
    '--motion', join(comboDirs.dir, 'probe.motion.json'),
    '--images', comboDirs.dir,
    '--out', comboDirs.outDir,
  ];
  const comboResults = combos.map(([label, extra, needle]) => {
    const run = runCli([...comboBase, ...extra]);
    return { label, ok: run.status !== 0 && run.stderr.includes(needle), status: run.status, first: run.stderr.split('\n')[0] };
  });
  say(
    'PK10_CONTRADICTORY_FLAG_PAIRS_ARE_REFUSED_BY_NAME',
    comboResults.every((r) => r.ok),
    comboResults.map((r) => `${r.label}: exit=${String(r.status)}`).join('; '),
    'each pair asks one question twice and answers it differently; resolving one silently would ship an artifact ' +
      'the caller did not describe',
  );
  if (!comboResults.every((r) => r.ok)) {
    for (const r of comboResults.filter((x) => !x.ok)) console.log(`          ${r.label}: ${r.first}`);
  }

  // --- the importer ---------------------------------------------------------
  const packedForImport = packFixture(OVERLAY, DEFAULT_PADDING);
  const importOpts = { ...optsForFixture(OVERLAY), outDir: join(OVERLAY.dir, 'imported'), atlasInPath: join(packedForImport.dir, 'skeleton.atlas') };
  const imported = compile(importOpts);
  say(
    'PK11_IMPORT_RESOLVES_EVERY_PART_AGAINST_THE_PACK',
    imported.images.length === packedForImport.result.images.length &&
      imported.images.every((img) => img.atlas !== undefined) &&
      imported.skeletonText === packedForImport.result.skeletonText,
    // ⚠️ `CPI08`'s own sentence, which cites this control by name and has always
    // been two-sided; this half said `byte-identical to the loose build`
    // unconditionally (issue #638). On the plant that moved `skeleton.images`,
    // `CPI08` and `PK17` printed `DIFFERENT from` / `DIFFERS from` on the same
    // run this line printed `byte-identical`.
    `${imported.images.length} part(s) resolved to regions of ${packedForImport.pages.join(', ')}; the skeleton is ` +
      (imported.skeletonText === packedForImport.result.skeletonText
        ? 'byte-identical to the loose build'
        : `DIFFERENT from the loose build — ${imported.skeletonText.length} B against ` +
          `${packedForImport.result.skeletonText.length} B`),
    'R5: sizes are still the drawings\' own (the region\'s originalWidth/Height), so how the pixels were delivered ' +
      'cannot change the skeleton — and it is the skeleton that every downstream measurement is taken from',
  );

  // Round trip: rigc packed this atlas, so importing it and emitting again must
  // reproduce it. Only the page NAME line may move, because it is a path and the
  // output directory changed.
  const roundTripped = imported.atlasText.split('\n').slice(1).join('\n');
  const original = packedForImport.atlasText.split('\n').slice(1).join('\n');
  // …and spine-core has to agree that the regions land where the pack put them.
  const spineAtlas = new TextureAtlas(packedForImport.atlasText);
  const spinePages = new Map(packedForImport.pages.map((name) => [name, readPlate(join(packedForImport.dir, name))]));
  const uvMisses: string[] = [];
  for (const region of spineAtlas.regions) {
    const plate = spinePages.get(region.page.name);
    const source = packInputsOf(packedForImport.result.images).find((i) => i.region === region.name.trim());
    if (!plate || !source) {
      uvMisses.push(`${region.name.trim()} (no page or no part)`);
      continue;
    }
    const loose = readPlate(source.absPath);
    // Straight off spine-core's own u/v rather than off the parse above: the
    // runtime is what will resolve these at load time, so it is the runtime's
    // arithmetic that has to land on the drawing.
    const x0 = Math.round(region.u * region.page.width);
    const y0 = Math.round(region.v * region.page.height);
    let mismatch: string | null = null;
    for (let y = 0; y < loose.height && mismatch === null; y++) {
      for (let x = 0; x < loose.width; x++) {
        const a = loose.get(x, y);
        const b = plate.get(x0 + x, y0 + y);
        if (a[0] === b[0] && a[1] === b[1] && a[2] === b[2] && a[3] === b[3]) continue;
        mismatch = `${region.name.trim()} at ${x},${y}: [${a}] vs [${b}]`;
        break;
      }
    }
    if (mismatch) uvMisses.push(mismatch);
  }
  const importedDelta = renderDelta(imported, importOpts.outDir, imported.atlasText, dirname(importOpts.atlasInPath));
  // 🔸 `probeDetail` rather than `RD02`'s line (issue #498). Four independent
  // things, two of which reached the reader only as an assertion in the clean
  // sentence — and the second of those threw away a diagnostic it had already
  // computed. `uvMisses` names the region and the exact pixel that disagreed;
  // the FAIL it raised printed "spine-core's own u/v put all 5 region(s) on the
  // right pixels" and not one row of it.
  const firstFieldApart = roundTripped.split('\n').findIndex((line, i) => line !== original.split('\n')[i]);
  const importProbes = [
    ...(roundTripped === original
      ? []
      : [
          `the re-emitted atlas differs from the packed one below the page-name line, first at line ` +
            `${firstFieldApart + 1}: ${JSON.stringify(roundTripped.split('\n')[firstFieldApart] ?? '')} against ` +
            `${JSON.stringify(original.split('\n')[firstFieldApart] ?? '')}`,
        ]),
    ...firstFew(
      uvMisses.map((miss) => `spine-core's own u/v did not land on the drawing — ${miss}`),
      'region(s)',
    ),
    ...floorProbes(
      [[importedDelta.frames, 1, `${importedDelta.frames} frame(s) were rendered from the imported atlas`]],
      'a render that produced no frame compares the two builds on nothing at all',
    ),
    ...(importedDelta.worst <= 1
      ? []
      : [
          `the worst rendered sample differs by ${importedDelta.worst} over ${importedDelta.samples} sample(s) — ` +
            'the bound is 1',
        ]),
  ];
  const importHeld = importProbes.length === 0;
  say(
    'PK12_PACK_THEN_IMPORT_ROUND_TRIPS_AND_THE_UVS_LAND_ON_THE_DRAWING',
    importHeld,
    probeDetail(
      importHeld,
      importProbes,
      `every field below the page-name line identical; spine-core's own u/v put all ${spineAtlas.regions.length} ` +
        `region(s) on the right pixels; ${importedDelta.frames} rendered frame(s) differ in ${importedDelta.samples} ` +
        `sample(s), worst ${importedDelta.worst}`,
    ),
    'the natural self-test for an importer is the emitter it has to agree with, and a UV check through the RUNTIME ' +
      "is the only one that answers 'will the thing that loads this find the drawing'",
  );
  if (uvMisses.length > 0) console.log(`          uv misses: ${uvMisses.slice(0, 3).join('; ')}`);

  // --- PK13-PK16: the importer's refusals ------------------------------------
  const atlasPath = join(packedForImport.dir, 'skeleton.atlas');
  const atlasSource = readFileSync(atlasPath, 'utf8');
  const variant = (name: string, text: string): string => {
    const dir = join(OVERLAY.dir, `atlas_in_${name}`);
    mkdirSync(dir, { recursive: true });
    for (const page of packedForImport.pages) copyFileSync(join(packedForImport.dir, page), join(dir, page));
    const path = join(dir, 'skeleton.atlas');
    writeFileSync(path, text);
    return path;
  };
  const importFrom = (path: string): string | null =>
    refusalOf(() => compile({ ...optsForFixture(OVERLAY), outDir: join(OVERLAY.dir, 'imported_bad'), atlasInPath: path }));

  // The base plate is the manifest's one UNCONDITIONAL `image`, which is the
  // entry the brief's refusal is about; a state is optional and takes the DROP
  // path below.
  const renamed = importFrom(variant('renamed', atlasSource.replace(/^00_stage$/m, '00_stagee')));
  say(
    'PK13_A_REGION_THE_ATLAS_DOES_NOT_HAVE_IS_REFUSED_WITH_ITS_NEAR_MISSES',
    renamed !== null &&
      renamed.includes('"00_stage"') &&
      renamed.includes('does not have') &&
      renamed.includes('"00_stagee"') &&
      renamed.includes('region(s):'),
    renamed === null ? 'compiled against an atlas missing the region' : renamed.slice(0, 190),
    'an attachment that resolves to no region does not fail — `AtlasAttachmentLoader` returns null and the part ' +
      'silently does not draw. The commonest cause is one character, so the message costs a Levenshtein pass',
  );

  // An OPTIONAL state is the one absence that is not a refusal, in either
  // delivery: a manifest can outlive art the pipeline dropped, and rigc has
  // always reported that as a DROP rather than deciding for the author. What it
  // must not do is report it as a missing FILE — an `--atlas-in` build opened no
  // file, and sending the reader to a directory hides the pack that is short a
  // region.
  const droppedAtlas = variant('dropped', atlasSource.replace(/^iris_open$/m, 'iris_opne'));
  const dropped = (() => {
    try {
      return compile({
        ...optsForFixture(OVERLAY),
        outDir: join(OVERLAY.dir, 'imported_dropped'),
        atlasInPath: droppedAtlas,
      }).droppedStates;
    } catch {
      // The motion spec keys that state, so the compile still stops — later, and
      // for a different reason. The DROP is what this control is about, and it is
      // recorded before that happens; a throw here means it was not.
      return null;
    }
  })();
  const droppedNote = dropped?.find((d) => d.state === 'open');
  const droppedLoose = compile({ ...optsForFixture(OVERLAY), outDir: join(OVERLAY.dir, 'imported_loose_drop') }).droppedStates;
  say(
    'PK13B_A_DROPPED_STATE_NAMES_WHAT_WAS_CONSULTED',
    (droppedNote === undefined || (droppedNote.why ?? '').includes('no region "iris_open"')) &&
      droppedLoose.every((d) => d.why === undefined),
    droppedNote === undefined
      ? `the compile stopped before the DROP could be recorded (dropped=${dropped === null ? 'threw' : String(dropped.length)})`
      : `import: ${JSON.stringify(droppedNote.why)}; loose build reports ${droppedLoose.length} drop(s) with no ` +
        '`why`, so its message is the one it always was',
    '"no PNG at parts/iris_open.png" is a false statement about a build that never opened a PNG, and it is the ' +
      'sort of message that sends an author to re-export art when the pack is what is short a region',
  );

  const resized = importFrom(variant('resized', atlasSource.replace('bounds: ', 'bounds: ').replace(/^offsets: 0, 0, 96, 64$/m, 'offsets: 0, 0, 96, 65')));
  say(
    'PK14_A_SIZE_THE_SPEC_DISAGREES_WITH_IS_REFUSED_BY_NAME',
    resized !== null && resized.includes('96x65') && (resized.includes('manifest window') || resized.includes('declares')),
    resized === null ? 'compiled against a region a pixel taller than the spec' : resized.slice(0, 190),
    'a region whose size disagrees with the spec loads fine and collapses the quad — the same silence A06 exists ' +
      'for, one link earlier in the chain',
  );

  const noPage = importFrom(variant('nopage', atlasSource.replace(/^skeleton\.png$/m, 'absent.png')));
  say(
    'PK15_A_PAGE_THE_ATLAS_NAMES_AND_THE_DISK_LACKS_IS_REFUSED',
    noPage !== null && noPage.includes('absent.png') && noPage.includes('not on disk'),
    noPage === null ? 'compiled against an atlas naming a page that is not there' : noPage.slice(0, 170),
    'A17 catches this on the way OUT; catching it on the way IN names the atlas that is wrong rather than the ' +
      'artifact rigc then wrote from it',
  );

  const offPage = importFrom(variant('offpage', atlasSource.replace(/^bounds: (\d+), (\d+), 96, 64$/m, 'bounds: 9000, $2, 96, 64')));
  say(
    'PK16_A_RECTANGLE_THAT_RUNS_OFF_ITS_PAGE_IS_REFUSED',
    offPage !== null && offPage.includes('runs off the page'),
    offPage === null ? 'accepted a region whose rectangle leaves the page' : offPage.slice(0, 170),
    'x + width past the page width makes u2 > 1, which samples whatever the wrap mode does — never what the pack ' +
      'meant, and never visible in the file',
  );

  // --- PK17: the page's `scale:` is applied to the size (issue #267) ---------
  //
  // 🚨 The refusal above is the loud half of the importer and this is the quiet
  // one. A page that declares `scale: 0.5` holds texels half the size of the
  // drawings it was packed from; taking the region's `originalWidth/Height` as
  // the attachment's size therefore produced a valid skeleton at HALF scale, with
  // a green gate and nothing in the report to read. Nine of the ten atlases in
  // the example corpus declare a `scale:`.
  //
  // The probe rig is used rather than a PACK fixture because rigc's own packer
  // writes no `scale:` line (there is nothing to declare — a packed region is a
  // lossless copy), so the only way to hold the importer to a scaled pack is to
  // state one. Indented, which is how the editor writes it, so `atlasScales` and
  // `parseAtlasText` are reading the same line.
  //
  // Both directions in one control: the same atlas with and without the line, so
  // a fix that applied the scale everywhere would fail here as loudly as the bug
  // it replaced.
  const scaleDirs = writeProbeRig();
  const scaleMotion = join(scaleDirs.dir, 'probe.motion.json');
  writeFileSync(scaleMotion, `${JSON.stringify(SLIDE_MOTION, null, 2)}\n`);
  const scaleBase = { rigPath: scaleDirs.rigPath, motionPath: scaleMotion, imagesDir: scaleDirs.dir };
  const looseBuild = compile({ ...scaleBase, outDir: join(scaleDirs.dir, 'loose') });
  // `compile` returns the text and writes nothing, so the directory the atlas is
  // ANCHORED to has to be made before the two variants can be written into it:
  // the page names are relative to it, and that is how the importer finds the
  // PNGs. Both variants live in the same place for exactly that reason.
  mkdirSync(join(scaleDirs.dir, 'loose'), { recursive: true });
  const plainAtlas = join(scaleDirs.dir, 'loose', 'plain.atlas');
  const scaledAtlas = join(scaleDirs.dir, 'loose', 'scaled.atlas');
  writeFileSync(plainAtlas, looseBuild.atlasText);
  writeFileSync(scaledAtlas, looseBuild.atlasText.replace(/^pma: false$/gm, 'pma: false\n  scale: 0.5'));
  const sizesOf = (result: ReturnType<typeof compile>): string =>
    result.images
      .map((img) => `${img.region} ${img.width}x${img.height}`)
      .sort()
      .join(', ');
  const importedPlain = compile({ ...scaleBase, outDir: join(scaleDirs.dir, 'in_plain'), atlasInPath: plainAtlas });
  const importedScaled = compile({ ...scaleBase, outDir: join(scaleDirs.dir, 'in_scaled'), atlasInPath: scaledAtlas });
  // The drawings are 12x8 and 6x6, so a `scale: 0.5` pack of them says its texels
  // are half of that — which makes the drawings twice the region, not the region.
  const wantScaled = 'block 24x16, marker 12x12';
  const wantPlain = 'block 12x8, marker 6x6';
  say(
    'PK17_AN_IMPORTED_PAGES_SCALE_IS_APPLIED_TO_THE_ATTACHMENT_SIZE',
    sizesOf(importedScaled) === wantScaled &&
      sizesOf(importedPlain) === wantPlain &&
      importedPlain.skeletonText === looseBuild.skeletonText &&
      importedScaled.images.every((img) => img.atlasScale === 0.5) &&
      importedPlain.images.every((img) => img.atlasScale === undefined),
    `scale: 0.5 -> ${sizesOf(importedScaled)} (wanted ${wantScaled}); no scale: line -> ${sizesOf(importedPlain)} ` +
      `(wanted ${wantPlain}), skeleton ${importedPlain.skeletonText === looseBuild.skeletonText ? 'identical to' : 'DIFFERS from'} the loose build`,
    "the line is an instruction to whoever imports the pack and `--atlas-in` is the importer; a size read out of a " +
      'coarser page is in the page\'s texels, and nothing downstream of rigc undoes it — `SkeletonJson` reads an ' +
      'attachment\'s width straight out of the JSON with the atlas nowhere in the expression',
  );

  // --- PK18: where PK05's last bit is, and where it is not ------------------
  // ⭐ PK05 states a BOUND on the rendered difference. This says which half of a
  // packed pose that bound is about, which is the whole content of issue #266's
  // first follow-up: it proposed making the render exact by sampling in
  // region-local coordinates and adding the integer page origin to the tap
  // indices, on the diagnosis that `fl(regionX + fl(s x width))` was where the
  // bit went. The measurement below IS that proposal's best case — the packed
  // coordinate with the origin taken back off — and it splits in two.
  //
  //   * A REGION attachment's coordinate comes back EXACTLY. `regionX`,
  //     `regionWidth` and `pageWidth` are integers and the page is a power of
  //     two, so nothing was lost to begin with. That is why eleven of thirteen
  //     rigs are already byte-identical, and it is asserted as 0 rather than as
  //     a bound because a bound here would hide the finding.
  //   * A MESH's does not, and cannot: `spine-core` stores mesh page UVs in a
  //     Float32Array, so `f32(u + regionUVs[i] x width)` has already discarded
  //     the low bits when rigc reads the array. No change to src/render.ts can
  //     recover them, and re-deriving them from `regionUVs` would give the
  //     renderer a second opinion about the runtime's own trim mapping — which
  //     is what `artUvsOf` exists to avoid.
  //
  // So the follow-up is closed as MEASURED, and this is the case that stops it
  // being re-proposed on the old diagnosis.
  const agreement = PACK_FIXTURES.map(([name, fixture]) => [name, samplingCoordinates(fixture)] as const);
  const regionTotal = agreement.reduce((n, [, a]) => n + a.region.coords, 0);
  const regionOff = agreement.reduce((n, [, a]) => n + a.region.differing, 0);
  const meshTotal = agreement.reduce((n, [, a]) => n + a.mesh.coords, 0);
  const meshOff = agreement.reduce((n, [, a]) => n + a.mesh.differing, 0);
  const meshWorst = agreement.reduce((n, [, a]) => Math.max(n, a.mesh.worst), 0);
  say(
    'PK18_A_PACKED_REGIONS_SAMPLING_COORDINATE_IS_EXACT_AND_A_MESHS_IS_THE_RUNTIMES',
    regionTotal > 0 && regionOff === 0 && meshTotal > 0 && meshOff > 0 && meshWorst < 1e-3,
    `${regionTotal} region coordinate(s): ${regionOff} differ from the loose pose. ` +
      `${meshTotal} mesh coordinate(s): ${meshOff} differ, worst ${meshWorst.toExponential(3)} texels. Per fixture ` +
      agreement
        .map(([n, a]) => `${n} ${a.region.differing}/${a.region.coords} region, ${a.mesh.differing}/${a.mesh.coords} mesh`)
        .join('; '),
    'the region count being exactly 0 is the positive half — it is what "sample in region-local coordinates" would ' +
      'have bought, and it is already there. The mesh count being NONZERO is the negative half, and it is asserted ' +
      'rather than tolerated: if it ever became 0, spine-core would have stopped storing mesh UVs in float32 and ' +
      'this file would owe the reader a different explanation of PK05. Both counts are also the positive control ' +
      'for each other, since a join that matched nothing would report 0 differing over 0 coordinates',
  );

  // --- PK19..PK22: a pack under the RENDERER's rulebook ---------------------
  // ⭐ Issue #266's second follow-up. `--pack --profile spine-html` was a named
  // CLI refusal because A06's coverage clause was "one part per page" flat, so
  // the one artifact shape that exercises shared-page sampling could never be
  // gated by the rules that own the renderer. The clause is now "one part per
  // page OR a tiling page" and these four cases are what that is worth: one
  // positive control, two ways a foreign tiling is refused, and the one that
  // keeps the relaxation from quietly hollowing out a neighbouring assertion.
  const gatePacked = (
    dir: string,
    atlasText: string,
    result: CompileResult,
    // The renderer's own rulebook is what PK19-PK22 are about, so it stays the
    // default; PK58 onwards name a profile because the clause they measure is
    // validity and has to hold under both (#694).
    profile: ValidateProfile = 'rig-play',
    // The atlas edit's model-side twin (issue #1025, cut 4c-1), declared by each call that breaks a moved assertion.
    twin?: ModelTwin,
  ): ReturnType<typeof validate> =>
    validate({
      skeletonText: result.skeletonText,
      atlasText,
      atlasDir: dir,
      declaredDurations: result.declaredDurations,
      modelText: threadedModel(result, result.atlasText),
      rig: result.rig,
      profile,
    }, twin);
  /** Rewrite one region's `bounds:` line, structurally — no measured literal. */
  const withBounds = (atlasText: string, region: string, x: number, y: number, w: number, h: number): string => {
    const lines = atlasText.split('\n');
    const at = lines.findIndex((line) => line.trim() === region);
    const bounds = lines.findIndex((line, i) => i > at && line.trim().startsWith('bounds:'));
    lines[bounds] = `bounds: ${x}, ${y}, ${w}, ${h}`;
    return lines.join('\n');
  };
  const htmlPack = packFixture(ARTICULATED, DEFAULT_PADDING);
  const htmlReport = gatePacked(htmlPack.dir, htmlPack.atlasText, htmlPack.result);
  const packedRegions = parseAtlasText(htmlPack.atlasText).pages[0].regions;
  say(
    'PK19_A_PACKED_ATLAS_GATES_GREEN_UNDER_THE_RENDERER_PROFILE',
    htmlReport.failures.length === 0 && packedRegions.length > 1 && htmlPack.pages.length >= 1,
    `${packedRegions.length} region(s) on ${htmlPack.pages.length} shared page(s): ${htmlReport.passed.length} ` +
      `assertion(s) ran, ${htmlReport.skipped.length} skipped, ${htmlReport.failures.length} failed` +
      (htmlReport.failures.length ? ` — ${htmlReport.failures.map((f) => f.assertion).join(', ')}` : ''),
    'the positive control for the relaxation, and the region count is what makes it one: a page with a single ' +
      'full-page region would pass under the OLD clause too and prove nothing about a pack',
  );
  const overlapped = withBounds(
    htmlPack.atlasText,
    packedRegions[1].name.trim(),
    packedRegions[0].x,
    packedRegions[0].y,
    packedRegions[1].width,
    packedRegions[1].height,
  );
  const overlapReport = gatePacked(htmlPack.dir, overlapped, htmlPack.result, 'rig-play', ATLAS_EDIT_TWIN);
  say(
    'PK20_TWO_REGIONS_OVER_THE_SAME_TEXELS_ARE_REFUSED_BY_NAME',
    overlapReport.failures.some(
      (f) =>
        f.assertion === 'A49_PACKED_FOOTPRINTS_DO_NOT_OVERLAP' &&
        f.detail.includes('overlap') &&
        f.detail.includes(packedRegions[0].name.trim()) &&
        f.detail.includes(packedRegions[1].name.trim()),
    ),
    `"${packedRegions[1].name.trim()}" moved onto "${packedRegions[0].name.trim()}"'s corner: ` +
      (overlapReport.failures.find((f) => f.assertion === 'A49_PACKED_FOOTPRINTS_DO_NOT_OVERLAP')?.detail.slice(0, 150) ??
        'A49 did not fire'),
    'a tiling page is the alternative the clause now accepts, so what "tiling" excludes has to be a named ' +
      'failure — two rectangles over the same texels load clean and draw one drawing inside another. Both names ' +
      'are required in the message because the repair needs the pair. Since issue #1099 the clause is A49\'s, ' +
      'and a rectangle\'s footprint is the rectangle, so this pair is refused there as it was by A06',
  );
  const runsOff = withBounds(
    htmlPack.atlasText,
    packedRegions[0].name.trim(),
    parseAtlasText(htmlPack.atlasText).pages[0].width - packedRegions[0].width + 1,
    packedRegions[0].y,
    packedRegions[0].width,
    packedRegions[0].height,
  );
  const offReport = gatePacked(htmlPack.dir, runsOff, htmlPack.result, 'rig-play', ATLAS_EDIT_TWIN);
  say(
    'PK21_A_REGION_THAT_RUNS_OFF_ITS_SHARED_PAGE_IS_REFUSED_BY_NAME',
    offReport.failures.some(
      (f) =>
        f.assertion === 'A06_ATLAS_PAGE_SIZE_MATCHES_PNG' &&
        f.detail.includes('runs off its page') &&
        f.detail.includes(packedRegions[0].name.trim()),
    ),
    `"${packedRegions[0].name.trim()}" pushed one texel past the page's right edge: ` +
      (offReport.failures.find((f) => f.assertion === 'A06_ATLAS_PAGE_SIZE_MATCHES_PNG')?.detail.slice(0, 150) ??
        'A06 did not fire'),
    'the other half of what the full-page clause used to guarantee for free. One texel past the edge is the ' +
      'smallest possible break, and it is derived from the page width rather than written down',
  );

  // PK22 is the case that keeps the relaxation honest, and it is not about A06.
  // A packed page's own FILE all but always declares transparency, because the
  // gutter is transparent — so A19's page-level question is answered by the
  // packing itself and would have become a pass that measures nothing the moment
  // packs became gateable here. The probe rig's two parts are rewritten fully
  // OPAQUE, so on a shared page A19 has to name each of them.
  const opaqueDirs = writeProbeRig();
  writeOpaqueProbeArt(opaqueDirs);
  writeFileSync(join(opaqueDirs.dir, 'probe.motion.json'), `${JSON.stringify(SLIDE_MOTION, null, 2)}\n`);
  const opaqueResult = compile({
    rigPath: opaqueDirs.rigPath,
    motionPath: join(opaqueDirs.dir, 'probe.motion.json'),
    outDir: opaqueDirs.outDir,
    imagesDir: opaqueDirs.dir,
  });
  const opaquePack = packAtlas(packInputsOf(opaqueResult.images), {});
  const opaqueDir = join(opaqueDirs.dir, 'packed');
  mkdirSync(opaqueDir, { recursive: true });
  for (const page of opaquePack.pages) page.plate.writePng(join(opaqueDir, page.name));
  const opaqueReport = gatePacked(opaqueDir, opaquePack.atlasText, opaqueResult, 'rig-play', ATLAS_EDIT_TWIN);
  const pageDeclaresAlpha = readPngInfo(join(opaqueDir, opaquePack.pages[0].name)).hasTransparency;
  const named = opaqueResult.images.map((img) => img.region);
  const alphaFailures = opaqueReport.failures.filter((f) => f.assertion === 'A19_OVERLAY_PNGS_HAVE_ALPHA');
  say(
    'PK22_AN_OPAQUE_PART_ON_A_SHARED_PAGE_IS_STILL_NAMED',
    pageDeclaresAlpha &&
      alphaFailures.length === named.length &&
      named.every((region) => alphaFailures.some((f) => f.detail.includes(`"${region}"`))),
    `the packed page itself ${pageDeclaresAlpha ? 'DOES' : 'does not'} declare transparency (the gutter), and A19 ` +
      `named ${alphaFailures.length} of ${named.length} opaque part(s)` +
      (alphaFailures.length ? `: ${alphaFailures.map((f) => f.detail.slice(0, 60)).join(' | ')}` : ''),
    'the vacuity control for the relaxation. The first clause is the red-first half stated as a fact rather than ' +
      'a mutant: the page-level question A19 used to ask is answered "yes" by the packing, so had it kept asking ' +
      'it, this case would report a green gate over two solid rectangles. Counting the failures against the part ' +
      'count is what stops one name standing in for both',
  );

  // --- PK29-PK31: a pack that TURNS a region (issue #570) ---------------------
  //
  // `extractRegion` refused a rotated region until this issue, on the argument
  // that spine-core holds three irreconcilable opinions about where such a
  // region's texels are. It holds one — `MeshAttachment.computeUVs`, which is
  // also the routine `substituteTexture` already goes through — and two places
  // that do not implement it for every rotation. So the reader transcribes that
  // one, and these three controls are the measurement the argument was standing
  // in for: the bytes come back, the generator that reads them is unmoved, and
  // the figure the card was filed about gets printed instead of raising a
  // refusal inside a measurement.
  const turnParts = packInputsOf(overlayCompile.images);
  const symmetric = turnParts
    .map((part) => ({
      region: part.region,
      plate: readPlate(part.absPath),
    }))
    .map((p) => ({ region: p.region, under: [90, 180, 270].filter((d) => samePlate(plateTurned(p.plate, d), p.plate)) }))
    .filter((p) => p.under.length > 0);
  const liftWrong: string[] = [];
  let liftRegions = 0;
  for (const degrees of TURNS) {
    const pack = turnedPack(turnParts, degrees);
    const parsed = parseAtlasText(readFileSync(pack.atlasPath, 'utf8'));
    const page = readPlate(join(pack.dir, pack.pageName));
    for (const region of parsed.regions) {
      const part = turnParts.find((p) => p.region === region.name.trim());
      if (!part) {
        liftWrong.push(`rotate ${degrees}: "${region.name.trim()}" is on the page and not in the fixture`);
        continue;
      }
      liftRegions++;
      const source = readPlate(part.absPath);
      // A reader that hands back a refusal instead of a drawing is this
      // control's other failure mode and not a crash: it is what the reader did
      // until issue #570, and a run that aborted here would report the reason
      // in a stack trace rather than on the case line.
      let lifted: Plate;
      try {
        lifted = extractRegion(page, region);
      } catch (err) {
        liftWrong.push(`rotate ${degrees}: "${region.name.trim()}" was not lifted at all — ${(err as Error).message}`);
        continue;
      }
      if (lifted.width !== source.width || lifted.height !== source.height) {
        liftWrong.push(
          `rotate ${degrees}: "${region.name.trim()}" lifted ${lifted.width}x${lifted.height} against the ` +
            `${source.width}x${source.height} drawing`,
        );
        continue;
      }
      const at = source.data.findIndex((v, k) => v !== lifted.data[k]);
      if (at >= 0) {
        liftWrong.push(`rotate ${degrees}: "${region.name.trim()}" byte ${at} is ${lifted.data[at]}, the drawing's is ${source.data[at]}`);
      }
    }
  }
  const liftProbes = [
    ...firstFew(liftWrong, 'lift(s)'),
    ...(symmetric.length === 0
      ? []
      : [
          `${symmetric.map((p) => `"${p.region}" is unchanged by a turn of ${p.under.join('/')}`).join('; ')} — a ` +
            'part that survives its own rotation cannot tell a right lift from a wrong one, so the byte comparison ' +
            'above would pass on a reader that turned it the other way',
        ]),
    ...floorProbes(
      [[liftRegions, turnParts.length * TURNS.length, `${liftRegions} region(s) were lifted`]],
      'a run that lifted nothing compared nothing',
    ),
  ];
  const liftHeld = liftProbes.length === 0;
  say(
    'PK29_EVERY_TURN_THE_RUNTIME_DISTINGUISHES_LIFTS_THE_DRAWING_BACK_BYTE_FOR_BYTE',
    liftHeld,
    probeDetail(
      liftHeld,
      liftProbes,
      `${turnParts.length} trimmed part(s) laid out at each of rotate: ${TURNS.join(', ')} — ${liftRegions} lift(s) ` +
        'in all, every one byte-identical to the loose PNG, and no part is its own rotation at any of the three turns',
    ),
    'the claim the refusal was standing in for. `MeshAttachment.computeUVs` states where a region\'s texels are ' +
      'for all four rotations and `extractRegion` is now its inverse, so the proof is byte-identity and not a ' +
      'tolerance. The asymmetry clause is what stops it being vacuous: a checkerboard that happened to be its own ' +
      'half-turn would pass the comparison under a reader that read the turn backwards',
  );

  // PK30 is the card's own case. An authored mesh naming an `image` is MEASURED
  // against that art and never refused (issue #277), and the measurement went
  // through `extractRegion` — so on a pack that turned the region, a function
  // whose doc comment opens "a measurement, never a refusal" ended the build.
  const authoredQuad: Record<string, unknown> = {
    type: 'mesh',
    image: 'blob.png',
    // The left 55% of the window, so the figure is strictly inside 0..1 and the
    // blob's bitten right side is outside the triangles: a quad over all of it
    // would read 100% at every rotation and measure nothing.
    uvs: [0, 0, 0.55, 0, 0.55, 1, 0, 1],
    vertices: [
      -CONTOUR_W / 2,
      CONTOUR_H / 2,
      -CONTOUR_W / 2 + 0.55 * CONTOUR_W,
      CONTOUR_H / 2,
      -CONTOUR_W / 2 + 0.55 * CONTOUR_W,
      -CONTOUR_H / 2,
      -CONTOUR_W / 2,
      -CONTOUR_H / 2,
    ],
    triangles: [0, 3, 2, 0, 2, 1],
  };
  const authored = buildContourRig(authoredQuad);
  const authoredParts = [{ region: 'blob', absPath: authored.artPath }];
  const looseFit = authored.result.meshes.find((m) => m.slot === 'blob');
  const fitAt = (degrees: number, label: number): { coverage?: number; overshoot?: number } | string => {
    const pack = turnedPack(authoredParts, degrees, label, authored.dir);
    try {
      const built = compile({
        ...authored.opts,
        outDir: join(authored.dir, `spine_a${degrees}_${label}`),
        atlasInPath: pack.atlasPath,
      });
      const mesh = built.meshes.find((m) => m.slot === 'blob');
      return mesh === undefined ? 'the build emitted no mesh for "blob"' : { coverage: mesh.coverage, overshoot: mesh.overshoot };
    } catch (err) {
      return `REFUSED: ${(err as Error).message}`;
    }
  };
  const fitRead = TURNS.map((degrees) => [degrees, fitAt(degrees, degrees)] as const);
  // The negative leg: pixels turned one way, `rotate:` claiming another. A reader
  // that ignored the line would print the same figure for these as for the
  // honest packs above, and the control could not tell the two apart.
  const misread = ([[90, 270], [270, 90], [0, 180]] as const).map(([turn, label]) => [turn, label, fitAt(turn, label)] as const);
  const figureOf = (r: { coverage?: number; overshoot?: number } | string): string =>
    typeof r === 'string' ? r : `covers ${((r.coverage ?? 0) * 100).toFixed(2)}%, reaching ${r.overshoot?.toFixed(4) ?? '?'}px past it`;
  const agrees = (r: { coverage?: number; overshoot?: number } | string): boolean =>
    typeof r !== 'string' && r.coverage === looseFit?.coverage && r.overshoot === looseFit?.overshoot;
  const fitProbes = [
    ...(looseFit?.coverage === undefined
      ? ['the loose build reported no fit figure at all, so there is nothing for the turned builds to reproduce']
      : looseFit.coverage <= 0 || looseFit.coverage >= 1
        ? [`the loose build covers ${(looseFit.coverage * 100).toFixed(2)}% — a figure at either end cannot discriminate`]
        : []),
    ...firstFew(
      fitRead.filter(([, r]) => !agrees(r)).map(([degrees, r]) => `rotate ${degrees} read ${figureOf(r)} where the loose build reads ${figureOf({ coverage: looseFit?.coverage, overshoot: looseFit?.overshoot })}`),
      'turn(s)',
    ),
    ...firstFew(
      misread.filter(([, , r]) => agrees(r)).map(([turn, label]) => `a pack turned ${turn} and labelled rotate: ${label} read the loose figure, so the label was not read`),
      'mislabelled pack(s)',
    ),
  ];
  const fitHeld = fitProbes.length === 0;
  say(
    'PK30_AN_AUTHORED_MESH_OVER_A_TURNED_REGION_IS_MEASURED_RATHER_THAN_REFUSED',
    fitHeld,
    probeDetail(
      fitHeld,
      fitProbes,
      `the loose build ${figureOf({ coverage: looseFit?.coverage, overshoot: looseFit?.overshoot })}, and so does the ` +
        `same rig through --atlas-in at each of rotate: ${TURNS.join(', ')}; the three packs whose rotate: line ` +
        `disagrees with their own pixels read ${misread.map(([t, l, r]) => `${t}→${l} ${figureOf(r)}`).join(', ')}`,
    ),
    'the defect issue #570 was filed on: `measureAuthoredFit` promises a figure and never a refusal, and three ' +
      'frames down it called a reader that refused a turned region — so on a foreign pack, where turning is the ' +
      'norm, the promise ended the build. Reproducing the loose figure EXACTLY is the assertion; the mislabelled ' +
      'packs are what make it one, since a figure that ignored the turn would be equally exact and equally wrong',
  );

  // PK31 is the other caller — the one whose refusal was correct where it lived.
  // A `contour` traces the art's alpha, so it is the case where a wrong lift
  // would move real geometry rather than one printed number.
  const contourLoose = buildContourRig(CONTOUR_ATTACHMENT);
  const contourParts = [{ region: 'blob', absPath: contourLoose.artPath }];
  const contourApart: string[] = [];
  for (const degrees of TURNS) {
    const pack = turnedPack(contourParts, degrees, degrees, contourLoose.dir);
    let turnedText: string;
    try {
      turnedText = compile({
        ...contourLoose.opts,
        outDir: join(contourLoose.dir, `spine_c${degrees}`),
        atlasInPath: pack.atlasPath,
      }).skeletonText;
    } catch (err) {
      contourApart.push(`rotate ${degrees}: REFUSED ${(err as Error).message}`);
      continue;
    }
    if (turnedText === contourLoose.result.skeletonText) continue;
    const mine = turnedText.split('\n');
    const theirs = contourLoose.result.skeletonText.split('\n');
    const at = mine.findIndex((line, i) => line !== theirs[i]);
    contourApart.push(`rotate ${degrees}: the skeleton differs first at line ${at + 1}: ${JSON.stringify(mine[at] ?? '')} against ${JSON.stringify(theirs[at] ?? '')}`);
  }
  const contourMesh = emittedMeshes(contourLoose.result.skeletonText).find((m) => m.slot === 'blob');
  const contourProbes = [
    ...firstFew(contourApart, 'turn(s)'),
    ...floorProbes(
      [[contourMesh?.vertexCount ?? 0, 4, `the traced contour has ${contourMesh?.vertexCount ?? 0} vertices`]],
      'a contour of three vertices or fewer is not a silhouette anybody traced',
    ),
  ];
  const contourHeld = contourProbes.length === 0;
  say(
    'PK31_A_GENERATOR_THAT_MEASURES_PIXELS_TRACES_THE_SAME_ART_THROUGH_A_TURNED_PACK',
    contourHeld,
    probeDetail(
      contourHeld,
      contourProbes,
      `the ${contourMesh?.vertexCount ?? 0}-vertex contour traced off the loose PNG is emitted byte for byte by a ` +
        `build through --atlas-in at each of rotate: ${TURNS.join(', ')} — the whole skeleton, not the mesh alone`,
    ),
    'the refusal was right for THIS caller and that is what made it plausible: a contour is geometry rigc asserts ' +
      'about somebody\'s art, so a lift that turned the drawing the wrong way would emit a wrong silhouette under ' +
      'a green gate. The claim is therefore the strongest available one — how the art was delivered changes not ' +
      'one byte of the artifact — rather than a tolerance on the traced outline',
  );

  // --- PK56-PK57: the rectangle a turned region occupies ON ITS PAGE (#579) ---
  //
  // `bounds:` states the kept rectangle in the DRAWING's orientation, so a region
  // a packer turned a quarter covers `height x width` of the page. Two readers in
  // `src/validate.ts` transposed at 90 and NOT at 270, under a comment reading
  // "spine-core transposes a region's extent at 90 and not at 270 when it derives
  // the UVs, so the rectangle ON THE PAGE follows the same rule". The premise is
  // about `u2`/`v2`, which `MeshAttachment.computeUVs` never reads for an atlas
  // region; the page rectangle is a different quantity and is transposed at both
  // quarter turns. All four readers of it now call `pageFootprint`.
  //
  // ⭐ The two cases are the two things that rectangle is USED for, and only one
  // of them is what the card assumed. PK56 is the rectangle the overlap clause
  // PRINTS beside a failure — A06's until issue #1099, A49's since, which reads
  // a turned region as its whole rectangle (`src/assertions/footprints.ts`). PK57 is the rectangle A19 OPENS — a scan that walks past the drawing
  // into the transparent gutter finds its texel there and names nothing, so this
  // one is an assertion's own verdict and not a diagnostic.
  //
  // The population is `turnedPack`'s and not the corpus's, and that is measured
  // rather than assumed: see `PKR39`, where the only corpus region packed at 270
  // is square and therefore cannot tell the two rules apart.
  const footRectIn = (detail: string): Map<string, string> => {
    const out = new Map<string, string>();
    for (const m of detail.matchAll(/"([^"]+)" \((\d+,\d+ \d+x\d+)\)/g)) out.set(m[1], m[2]);
    return out;
  };
  const footWrong: string[] = [];
  const footByTurn = new Map<number, Map<string, string>>();
  let footNamed = 0;
  let footDiscriminating = 0;
  for (const degrees of TURNS) {
    const pack = turnedPack(turnParts, degrees);
    const text = readFileSync(pack.atlasPath, 'utf8');
    const regions = new TextureAtlas(text).regions;
    // PK20's structural move, so the overlap clause fires and PRINTS both
    // rectangles: the second region onto the first's origin. No measured
    // literal — the origin is read off the region it is moved onto, and the
    // sizes off the region being moved.
    const overlapped = withBounds(
      text,
      regions[1].name.trim(),
      regions[0].x,
      regions[0].y,
      regions[1].width,
      regions[1].height,
    );
    const report = gatePacked(pack.dir, overlapped, overlayCompile, 'rig-play', ATLAS_EDIT_TWIN);
    const printed = new Map<string, string>();
    for (const f of report.failures) {
      if (f.assertion !== 'A49_PACKED_FOOTPRINTS_DO_NOT_OVERLAP' || !f.detail.includes('overlap on page')) continue;
      for (const [name, rect] of footRectIn(f.detail)) printed.set(name, rect);
    }
    footByTurn.set(degrees, printed);
    // Re-parsed from the atlas A06 was handed, so the oracle reads the same
    // geometry the assertion did — and it is the RUNTIME's answer, never
    // `pageFootprint`'s. See `runtimePageRect`.
    for (const region of new TextureAtlas(overlapped).regions) {
      const name = region.name.trim();
      const rect = printed.get(name);
      if (rect === undefined) continue;
      footNamed++;
      const at = runtimePageRect(region);
      const want = `${at.x},${at.y} ${at.width}x${at.height}`;
      // A square region occupies the same rectangle under either rule, so it is
      // counted but cannot carry the claim.
      const turned = degrees === 90 || degrees === 270;
      if (turned && region.width !== region.height) footDiscriminating++;
      if (rect !== want) {
        footWrong.push(
          `rotate ${degrees}: A49 names "${name}" at ${rect} where the runtime samples ${want} for its ` +
            `${region.width}x${region.height} drawing`,
        );
      }
    }
  }
  // The same parts at the two quarter turns occupy the same page rectangle, so
  // the two readings have to be the same reading. This is the clause the 90-only
  // transposition fails while every other one still holds.
  const quarterApart = [...(footByTurn.get(90) ?? new Map<string, string>())].flatMap(([name, rect]) => {
    const other = footByTurn.get(270)?.get(name);
    return other === rect ? [] : [`"${name}" is ${rect} at rotate 90 and ${other ?? 'unnamed'} at rotate 270`];
  });
  const footProbes = [
    ...firstFew(footWrong, 'rectangle(s)'),
    ...firstFew(quarterApart, 'region(s)'),
    ...floorProbes(
      [
        [footNamed, TURNS.length * 2, `A49 printed ${footNamed} rectangle(s) in all`],
        [footDiscriminating, 1, `${footDiscriminating} of them are a quarter turn of a non-square drawing`],
      ],
      'a rectangle nobody printed, or one that is square at a quarter turn, cannot tell the two rules apart',
    ),
  ];
  const footHeld = footProbes.length === 0;
  say(
    'PK56_THE_PAGE_RECTANGLE_A49_NAMES_FOR_A_TURNED_REGION_IS_THE_ONE_THE_PAGE_HOLDS',
    footHeld,
    probeDetail(
      footHeld,
      footProbes,
      `${footNamed} rectangle(s) printed across rotate: ${TURNS.join(', ')}, each one the page rectangle ` +
        `MeshAttachment.computeUVs samples for that region — ${footDiscriminating} of them a quarter turn of a ` +
        'non-square drawing, and every region named at both quarter turns named with the same rectangle',
    ),
    'the message is the UI, so a rectangle in it is a measurement and not decoration: a reader repairing an ' +
      'overlapping pack moves a region by the numbers this line gives. The 90-against-270 clause is what makes ' +
      'the case two-sided — the transposition was there and applied to one turn, so a control that only asked ' +
      '"is it transposed" would have been green on the defect',
  );

  // PK57 is the same rectangle on the other site, and the reason this card was
  // not the cosmetic one it was filed as. A19 opens the rectangle and stops at
  // the first transparent texel it finds.
  const turnedOpaqueDirs = writeProbeRig();
  writeOpaqueProbeArt(turnedOpaqueDirs);
  writeFileSync(join(turnedOpaqueDirs.dir, 'probe.motion.json'), `${JSON.stringify(SLIDE_MOTION, null, 2)}\n`);
  const turnedOpaqueResult = compile({
    rigPath: turnedOpaqueDirs.rigPath,
    motionPath: join(turnedOpaqueDirs.dir, 'probe.motion.json'),
    outDir: turnedOpaqueDirs.outDir,
    imagesDir: turnedOpaqueDirs.dir,
  });
  const opaqueNames = turnedOpaqueResult.images.map((img) => img.region);
  const scanWrong: string[] = [];
  let scanNamed = 0;
  let scanDiscriminating = 0;
  for (const degrees of TURNS) {
    const pack = turnedPack(packInputsOf(turnedOpaqueResult.images), degrees);
    const text = readFileSync(pack.atlasPath, 'utf8');
    const report = gatePacked(pack.dir, text, turnedOpaqueResult, 'rig-play', ATLAS_EDIT_TWIN);
    const named = new Map<string, string>();
    for (const f of report.failures) {
      if (f.assertion !== 'A19_OVERLAY_PNGS_HAVE_ALPHA') continue;
      const m = /part "([^"]+)" is opaque in every one of its (\d+x\d+) texels/.exec(f.detail);
      if (m) named.set(m[1], m[2]);
    }
    for (const region of new TextureAtlas(text).regions) {
      const name = region.name.trim();
      if (!opaqueNames.includes(name)) continue;
      // The runtime's answer, not `pageFootprint`'s — see `runtimePageRect`.
      const at = runtimePageRect(region);
      const want = `${at.width}x${at.height}`;
      if ((degrees === 90 || degrees === 270) && region.width !== region.height) scanDiscriminating++;
      const rect = named.get(name);
      if (rect === undefined) {
        scanWrong.push(
          `rotate ${degrees}: A19 said nothing about "${name}", which is opaque in every one of the ${want} ` +
            'texels it covers — the scan walked off the drawing into the gutter and found its transparent texel there',
        );
        continue;
      }
      scanNamed++;
      if (rect !== want) scanWrong.push(`rotate ${degrees}: A19 names "${name}" over ${rect} texels where it covers ${want}`);
    }
  }
  const scanProbes = [
    ...firstFew(scanWrong, 'part(s)'),
    ...floorProbes(
      [
        [scanNamed, TURNS.length * opaqueNames.length, `A19 named ${scanNamed} opaque part(s)`],
        [scanDiscriminating, 1, `${scanDiscriminating} region(s) are a quarter turn of a non-square drawing`],
      ],
      'a part A19 never named, or a square one at a quarter turn, cannot tell the two rules apart',
    ),
  ];
  const scanHeld = scanProbes.length === 0;
  say(
    'PK57_A19_OPENS_THE_RECTANGLE_THE_PAGE_HOLDS_SO_A_TURNED_OPAQUE_PART_IS_STILL_NAMED',
    scanHeld,
    probeDetail(
      scanHeld,
      scanProbes,
      `${opaqueNames.length} fully opaque part(s) — ${opaqueNames.join(', ')} — on one shared page at each of ` +
        `rotate: ${TURNS.join(', ')}: A19 named every one of the ${scanNamed}, over exactly the texels ` +
        `MeshAttachment.computeUVs samples for its region, ${scanDiscriminating} of those readings a quarter ` +
        'turn of a non-square drawing',
    ),
    'the card this came from reasoned that a wrong rectangle here could only degrade a diagnostic printed beside ' +
      'A06\'s rotation refusal, which already fails any turned region under this profile. Measurement refutes it: ' +
      'the scan walks the rectangle, so one wider than the drawing reaches the transparent gutter, takes that ' +
      'texel for the part\'s own and returns. Two solid rectangles on one page were measured GREEN by A19 at ' +
      'rotate: 270 and red at 0, 90 and 180 — the same pixels, the same assertion, opposite verdicts',
  );

  // --- PK58..PK62: a rectangle inside the page it names is VALIDITY (#694) ---
  //
  // The clause has read the same four numbers since #266 and it stood inside the
  // policy half, behind a guard that skipped a page carrying one full-page
  // region. So a pack whose regions leave their page gated GREEN under `spine` —
  // the profile a stranger's `rigc validate` runs. Measured on the branch point
  // with the two shapes the card reports, a page declaring 2048x256 carrying
  // regions at `2274,0 980x200` and `0,252 100x258`: A06, A07, A08 and A17 all
  // PASS, and the first of the two parts draws 0 of the 10,517 pixels the same
  // rig draws when it is built from the loose art.
  //
  // ⭐ What the card did not know: the tool's OTHER half already refused it.
  // `resolveFromAtlas` throws a `CompileError` naming the same rectangle under
  // every profile, so the `--atlas-in` route the card calls silent is closed.
  // PK62 measures the two together, and their agreement is why the clause
  // belongs on A06 rather than on an assertion of its own.
  //
  // ⚠️ Its neighbour does NOT move, and the corpus is the reason rather than the
  // symmetry: over the ten atlases in `examples/`, 0 of 132 regions are off
  // their page and 49 pairs on four of those pages OVERLAP — editor-exported and
  // correct. PK61 is that split stated as a verdict.
  const packPage = parseAtlasText(htmlPack.atlasText).pages[0];
  const pastRightEdge = withBounds(
    htmlPack.atlasText,
    packedRegions[0].name.trim(),
    packPage.width - packedRegions[0].width + 1,
    packedRegions[0].y,
    packedRegions[0].width,
    packedRegions[0].height,
  );
  const pastBothEdges = withBounds(
    pastRightEdge,
    packedRegions[1].name.trim(),
    packedRegions[1].x,
    packPage.height - packedRegions[1].height + 1,
    packedRegions[1].width,
    packedRegions[1].height,
  );
  const ATLAS_RULE = 'A06_ATLAS_PAGE_SIZE_MATCHES_PNG';
  /** What A06 said about one region's rectangle, or null where it said nothing about it. */
  const offPageDetail = (report: ReturnType<typeof validate>, region: string): string | null =>
    report.failures.find(
      (f) => f.assertion === ATLAS_RULE && f.detail.includes('runs off') && f.detail.includes(`"${region}"`),
    )?.detail ?? null;
  /** Which of the three lists an assertion came back in, for a probe that has to say. */
  const verdictOf = (report: ReturnType<typeof validate>, name: string): string =>
    report.passed.includes(name)
      ? 'PASS'
      : report.skipped.some((s) => s.assertion === name)
        ? 'SKIP'
        : `FAIL: ${report.failures
            .filter((f) => f.assertion === name)
            .map((f) => f.detail.slice(0, 90))
            .join(' | ')}`;
  const plantedRects = [
    [packedRegions[0].name.trim(), `${packPage.width - packedRegions[0].width + 1},${packedRegions[0].y}`],
    [packedRegions[1].name.trim(), `${packedRegions[1].x},${packPage.height - packedRegions[1].height + 1}`],
  ] as const;
  const packPageSize = `${packPage.width}x${packPage.height}`;
  const edgeProbes: string[] = [];
  let edgeNamed = 0;
  for (const profile of VALIDATE_PROFILES) {
    const report = gatePacked(htmlPack.dir, pastBothEdges, htmlPack.result, profile, ATLAS_EDIT_TWIN);
    for (const [region, at] of plantedRects) {
      const detail = offPageDetail(report, region);
      if (detail === null) {
        edgeProbes.push(
          `profile ${profile}: "${region}" is at ${at} on a ${packPageSize} page and A06 came back ` +
            verdictOf(report, ATLAS_RULE),
        );
        continue;
      }
      edgeNamed++;
      const absent = [at, packPageSize].filter((token) => !detail.includes(token));
      if (absent.length > 0) {
        edgeProbes.push(`profile ${profile}: A06 names "${region}" without ${absent.join(' and ')} — ${detail}`);
      }
    }
  }
  const edgeHeld = edgeProbes.length === 0;
  say(
    'PK58_A_REGION_PAST_ITS_PAGES_EDGE_IS_NAMED_UNDER_EVERY_PROFILE',
    edgeHeld,
    probeDetail(
      edgeHeld,
      edgeProbes,
      `one region one texel past the right edge ("${plantedRects[0][0]}" at ${plantedRects[0][1]}) and one past ` +
        `the bottom ("${plantedRects[1][0]}" at ${plantedRects[1][1]}) on a ${packPageSize} page: A06 named ` +
        `${edgeNamed} of them across ${VALIDATE_PROFILES.join(' and ')}, each with its rectangle and the page's size`,
    ),
    'the production shapes this came from are exactly these two, and under the default profile the branch point ' +
      'called them green. One texel is the smallest break there is and both offsets are derived from the page, so ' +
      'nothing here is a number somebody typed; both profiles are required because the clause is validity, and a ' +
      'clause that fires under one of them only is the defect this case exists for',
  );

  // PK59: the turn is HONOURED, and the same four numbers read two ways decide
  // it. `turnedPack` sizes its page for the TURNED footprints, so a region moved
  // to the page's right edge by the width it occupies AT 90 — its `height` —
  // fits exactly there; with only its `rotate:` line changed to 0 it occupies
  // `width` instead and hangs `width - height` texels past the edge.
  /** The same atlas with one region's `rotate:` line rewritten, structurally. */
  const withTurn = (atlasText: string, region: string, degrees: number): string => {
    const lines = atlasText.split('\n');
    const at = lines.findIndex((line) => line.trim() === region);
    const turn = lines.findIndex((line, i) => i > at && line.trim().startsWith('rotate:'));
    lines[turn] = lines[turn].replace(/rotate:.*/, `rotate: ${degrees}`);
    return lines.join('\n');
  };
  const quarterTurn = turnedPack(turnParts, 90);
  const quarterText = readFileSync(quarterTurn.atlasPath, 'utf8');
  const quarterPage = parseAtlasText(quarterText).pages[0];
  const oblong = quarterPage.regions.find((r) => r.width > r.height);
  const turnProbes: string[] = [];
  let turnedClean = '';
  if (oblong === undefined) {
    turnProbes.push(
      'no region on the turned page is wider than it is tall, so no rectangle here can tell a footprint from its ' +
        `transpose: ${quarterPage.regions.map((r) => `${r.name.trim()} ${r.width}x${r.height}`).join(', ')}`,
    );
  } else {
    const name = oblong.name.trim();
    const edge = quarterPage.width - oblong.height;
    const atEdge = withBounds(quarterText, name, edge, 0, oblong.width, oblong.height);
    const turnedReport = gatePacked(quarterTurn.dir, atEdge, overlayCompile, 'spine');
    const flatReport = gatePacked(quarterTurn.dir, withTurn(atEdge, name, 0), overlayCompile, 'spine', ATLAS_EDIT_TWIN);
    const flatDetail = offPageDetail(flatReport, name);
    if (!turnedReport.passed.includes(ATLAS_RULE)) {
      turnProbes.push(
        `at rotate 90 "${name}" occupies ${oblong.height}x${oblong.width} at ${edge},0 of a ` +
          `${quarterPage.width}x${quarterPage.height} page, which is inside it, and A06 came back ` +
          verdictOf(turnedReport, ATLAS_RULE),
      );
    }
    if (flatDetail === null) {
      turnProbes.push(
        `at rotate 0 the same region occupies ${oblong.width}x${oblong.height} from ${edge}, which ends ` +
          `${oblong.width - oblong.height} texel(s) past the page, and A06 came back ` +
          verdictOf(flatReport, ATLAS_RULE),
      );
    } else if (!flatDetail.includes(`${oblong.width}x${oblong.height}`)) {
      turnProbes.push(`at rotate 0 A06 names "${name}" over a rectangle that is not the drawing's own — ${flatDetail}`);
    }
    turnedClean =
      `"${name}" is a ${oblong.width}x${oblong.height} drawing at ${edge},0 on a ` +
      `${quarterPage.width}x${quarterPage.height} page: at rotate 90 it occupies ${oblong.height}x${oblong.width} ` +
      `and A06 PASSES, at rotate 0 it occupies ${oblong.width}x${oblong.height} and A06 names it — ` +
      (flatDetail ?? '').slice(0, 130);
  }
  const turnHeld = turnProbes.length === 0;
  say(
    'PK59_A_REGION_THAT_FITS_ONLY_BECAUSE_IT_IS_TURNED_IS_INSIDE_ITS_PAGE',
    turnHeld,
    probeDetail(turnHeld, turnProbes, turnedClean),
    "the positive control for the clause, and the one a rule written on `bounds:` alone fails: a foreign packer " +
      "turns a region to fit it, so a gate reading the drawing's own orientation would refuse the pack the editor " +
      'ships. The two halves are one line apart — the same four numbers, one `rotate:` — so a rule that ignored ' +
      'the turn goes red on the first and a rule that never fires goes red on the second',
  );

  // PK60: the page shape the guard used to skip. `onePartPerPage` — one region
  // whose UVs are exactly (0,0)-(1,1) — was a `continue` above both clauses, so
  // rigc's OWN unpacked emit was the one artifact this rule never read. It is
  // read now, and it passes, on both loose emits this suite already holds.
  const looseEmits = [
    ['overlay', overlayCompile, optsForFixture(OVERLAY).outDir],
    ['articulated', htmlPack.result, optsForFixture(ARTICULATED).outDir],
  ] as const;
  const looseProbes: string[] = [];
  let fullPagePages = 0;
  for (const [name, result, dir] of looseEmits) {
    for (const page of parseAtlasText(result.atlasText).pages) {
      const only = page.regions.length === 1 ? page.regions[0] : null;
      if (only && only.x === 0 && only.y === 0 && only.width === page.width && only.height === page.height) {
        fullPagePages++;
      }
    }
    for (const profile of VALIDATE_PROFILES) {
      const report = gatePacked(dir, result.atlasText, result, profile);
      if (!report.passed.includes(ATLAS_RULE)) {
        looseProbes.push(`${name} under ${profile}: A06 came back ${verdictOf(report, ATLAS_RULE)}`);
      }
    }
  }
  looseProbes.push(
    ...floorProbes(
      [[fullPagePages, 2, `${fullPagePages} page(s) carry exactly one region covering them`]],
      'the shape the guard used to skip has to be IN the population, or this case measures the packed shape twice',
    ),
  );
  const looseHeld = looseProbes.length === 0;
  say(
    'PK60_THE_UNPACKED_CONVENTION_IS_MEASURED_BY_THE_CLAUSE_NOW_AND_PASSES',
    looseHeld,
    probeDetail(
      looseHeld,
      looseProbes,
      `${looseEmits.length} loose emit(s) carrying ${fullPagePages} one-region page(s) between them, gated under ` +
        `${VALIDATE_PROFILES.join(' and ')}: A06 PASS on every one`,
    ),
    'the clause is stated over every region now rather than over the pages a guard let through, and that guard ' +
      'covered exactly the shape rigc itself writes — so the widening is only honest if the shape it newly reads ' +
      'is green. A SKIP would not do either: an atlas with regions always has something to measure',
  );

  // PK61: and the neighbour it stood beside does NOT move. Two regions over the
  // same texels is what an editor's own packer writes — 49 pairs on four of the
  // ten corpus atlases — so it stays the renderer's policy while the rectangle
  // leaves it. Since issue #1099 the overlap is A49's, a renderer rule.
  const FOOTPRINT_RULE = 'A49_PACKED_FOOTPRINTS_DO_NOT_OVERLAP';
  const splitProbes: string[] = [];
  for (const profile of VALIDATE_PROFILES) {
    // Overlap is the renderer's policy, so only `rig-play` fails a moved assertion over it — and only there does the twin run.
    const report = gatePacked(htmlPack.dir, overlapped, htmlPack.result, profile, profile === 'rig-play' ? ATLAS_EDIT_TWIN : undefined);
    const named = report.failures.some((f) => f.assertion === FOOTPRINT_RULE && f.detail.includes('overlap on page'));
    if (profile === 'spine' && named) {
      splitProbes.push(`profile ${profile} refuses two regions over the same texels: ${verdictOf(report, FOOTPRINT_RULE)}`);
    }
    if (profile === 'rig-play' && !named) {
      splitProbes.push(
        `profile ${profile} accepts two regions over the same texels: A49 came back ${verdictOf(report, FOOTPRINT_RULE)}`,
      );
    }
  }
  const splitHeld = splitProbes.length === 0;
  say(
    'PK61_TWO_REGIONS_OVER_THE_SAME_TEXELS_STAY_THE_RENDERERS_POLICY',
    splitHeld,
    probeDetail(
      splitHeld,
      splitProbes,
      `"${packedRegions[1].name.trim()}" moved onto "${packedRegions[0].name.trim()}"'s corner, on one atlas text: ` +
        'no overlap named under spine, one named under rig-play',
    ),
    'the two clauses sat in one profile and only one of them belongs there, so moving both would refuse correct ' +
      'foreign data and moving neither would leave the defect standing. The corpus decides it rather than ' +
      'symmetry: 0 of its 132 regions are off their page and 49 pairs of them overlap',
  );

  // PK62: the compiler and the gate refuse the same rectangle. `resolveFromAtlas`
  // has thrown on it under every profile since `--atlas-in` existed; for as long
  // as the gate's clause was policy the two halves of the tool disagreed about
  // the same four numbers, and the gate is the half a pack somebody else made
  // ever reaches.
  const offPageDir = join(ARTICULATED.dir, 'atlas_in_off_page');
  mkdirSync(offPageDir, { recursive: true });
  for (const page of htmlPack.pages) copyFileSync(join(htmlPack.dir, page), join(offPageDir, page));
  const offPagePath = join(offPageDir, 'skeleton.atlas');
  writeFileSync(offPagePath, pastBothEdges);
  const compileRefusal = refusalOf(() =>
    compile({
      ...optsForFixture(ARTICULATED),
      outDir: join(ARTICULATED.dir, 'imported_off_page'),
      atlasInPath: offPagePath,
    }),
  );
  const gateReport = gatePacked(htmlPack.dir, pastBothEdges, htmlPack.result, 'spine', ATLAS_EDIT_TWIN);
  const agreeProbes: string[] = [];
  const refusedRegion =
    compileRefusal === null ? undefined : plantedRects.find(([region]) => compileRefusal.includes(`"${region}"`));
  if (compileRefusal === null) {
    agreeProbes.push('the compiler took the same atlas through --atlas-in and wrote an artifact from it');
  } else if (refusedRegion === undefined) {
    agreeProbes.push(`the compiler refused something else: ${compileRefusal.slice(0, 140)}`);
  } else {
    const [region, at] = refusedRegion;
    const gateDetail = offPageDetail(gateReport, region);
    const absent = [at, packPageSize].filter((token) => !compileRefusal.includes(token));
    if (absent.length > 0) {
      agreeProbes.push(`the compile-time refusal states neither ${absent.join(' nor ')}: ${compileRefusal.slice(0, 140)}`);
    }
    if (gateDetail === null) {
      agreeProbes.push(`the gate says nothing about "${region}": A06 came back ${verdictOf(gateReport, ATLAS_RULE)}`);
    }
  }
  const agreeHeld = agreeProbes.length === 0;
  say(
    'PK62_THE_COMPILER_AND_THE_GATE_REFUSE_THE_SAME_RECTANGLE',
    agreeHeld,
    probeDetail(
      agreeHeld,
      agreeProbes,
      `one atlas, both halves: --atlas-in throws "${(compileRefusal ?? '').slice(0, 120)}" and A06 under spine ` +
        `names ${gateReport.failures.filter((f) => f.assertion === ATLAS_RULE).length} region(s) on the same text`,
    ),
    'this is what decides that the clause belongs on A06 rather than on an assertion of its own: the tool already ' +
      'had a name for this rectangle, in the message an author gets when the pack arrives through the compiler. A ' +
      'second name would leave a reader working out that A06 under one profile and a new code under the other are ' +
      'the same sentence about the same four numbers',
  );

  // --- PK63..PK66: A19's scan counts what it READ (issue #705) --------------
  //
  // ⭐ Seen while landing #694 and deliberately left standing there. On a pack
  // whose region lies outside the page it names, A19 printed `part "x" is
  // opaque in every one of its 12x8 texels` over **0 of 96** — its scan
  // `continue`s past every out-of-page coordinate, so a walk that opened
  // nothing came out of the loop as "found no transparent texel", which is the
  // same state a solid drawing leaves it in. The sentence is then a claim about
  // texels nobody read, and it is actionable in the wrong direction: measured
  // on a part carrying 36 clear texels of its 96, the vacuous line named it
  // opaque and told the author to re-export art whose alpha was never the
  // problem.
  //
  // ⚠️ The verdict does NOT move, on any artifact — a rectangle with no texel
  // on its page failed this rule before and fails it now — so nothing here can
  // be a row in `MUTANTS`, whose `expect` is an assertion name: such a row is
  // green on the branch point. What moved is the DETAIL, so the cases read the
  // detail, and each one is red on the branch point for a sentence rather than
  // for a verdict.
  const ALPHA_RULE = 'A19_OVERLAY_PNGS_HAVE_ALPHA';
  /** Every A19 failure naming one region, as the sentences it printed. */
  const alphaDetails = (report: ReturnType<typeof validate>, region: string): string[] =>
    report.failures.filter((f) => f.assertion === ALPHA_RULE && f.detail.includes(`part "${region}"`)).map((f) => f.detail);
  /**
   * The texels of a rectangle that are ON a decoded page — the count this rule
   * may speak for. Derived from the intersection rather than from the scan it
   * is the oracle for; `PK56`'s first draft is why that matters.
   */
  const texelsOnPage = (rect: { x: number; y: number; width: number; height: number }, plate: Plate): number => {
    const across = Math.min(rect.x + rect.width, plate.width) - Math.max(rect.x, 0);
    const down = Math.min(rect.y + rect.height, plate.height) - Math.max(rect.y, 0);
    return Math.max(across, 0) * Math.max(down, 0);
  };

  // PK63: the rectangle none of whose texels are on the page, on the pack this
  // suite builds from the articulated fixture's own art. Moved to the first
  // column PAST the page's right edge — `packPage.width`, read off the page and
  // not typed — so the whole rectangle is off it.
  //
  // ⚠️ The SUBJECT has to be chosen the way A19 chooses one, and the first draft
  // of this case was not: it planted on `packedRegions[0]`, which is this
  // fixture's full-stage plate — the one region this rule EXEMPTS — and went red
  // on both sides reporting that A19 had said nothing. So the region is the one
  // whose art is smaller than the stage in either direction, which is the
  // negation of the exemption's own question rather than a name.
  const packStage = ((): { width: number; height: number } => {
    // The stage is the model's since issue #907; the header carries the setup-pose bounding box.
    const stage = htmlPack.result.model.stage;
    return { width: stage?.width ?? 0, height: stage?.height ?? 0 };
  })();
  const overlayRegion = packedRegions.find((region) => {
    const art = htmlPack.result.images.find((img) => img.region === region.name.trim());
    return (
      art !== undefined &&
      packStage.width > 0 &&
      packStage.height > 0 &&
      (art.width < packStage.width || art.height < packStage.height)
    );
  });
  const unreadProbes: string[] = [];
  let unreadClean = '';
  if (overlayRegion === undefined) {
    unreadProbes.push(
      `no region on this pack is an overlay by A19's own question — every one of ${packedRegions
        .map((r) => r.name.trim())
        .join(', ')} covers the ${packStage.width}x${packStage.height} stage, so the exemption would answer this ` +
        'case rather than the scan',
    );
  } else {
    const unreadName = overlayRegion.name.trim();
    const unreadRect = {
      x: packPage.width,
      y: overlayRegion.y,
      width: overlayRegion.width,
      height: overlayRegion.height,
    };
    const unreadText = withBounds(
      htmlPack.atlasText,
      unreadName,
      unreadRect.x,
      unreadRect.y,
      unreadRect.width,
      unreadRect.height,
    );
    const unreadPlate = readPlate(join(htmlPack.dir, packPage.name));
    const unreadDeclared = unreadRect.width * unreadRect.height;
    const unreadOnPage = texelsOnPage(unreadRect, unreadPlate);
    const unreadDetails = alphaDetails(gatePacked(htmlPack.dir, unreadText, htmlPack.result, 'rig-play', ATLAS_EDIT_TWIN), unreadName);
    if (unreadDetails.length !== 1) {
      unreadProbes.push(
        `A19 printed ${unreadDetails.length} line(s) about "${unreadName}" and one rectangle is one subject: ` +
          (unreadDetails.join(' | ').slice(0, 160) || 'nothing at all'),
      );
    }
    for (const detail of unreadDetails) {
      if (detail.includes('is opaque in')) {
        unreadProbes.push(
          `A19 states opacity over a rectangle it read ${unreadOnPage} texel(s) of — ${detail.slice(0, 150)}`,
        );
      }
      const missing = [
        'is not measured',
        `0 of the ${unreadDeclared} texels`,
        `${unreadRect.width}x${unreadRect.height} rectangle at ${unreadRect.x},${unreadRect.y}`,
        `${unreadPlate.width}x${unreadPlate.height}`,
        ATLAS_RULE,
      ].filter((token) => !detail.includes(token));
      if (missing.length > 0) unreadProbes.push(`the line omits ${missing.join(' and ')} — ${detail.slice(0, 150)}`);
    }
    unreadProbes.push(
      ...floorProbes(
        [
          [
            unreadDeclared - unreadOnPage,
            unreadDeclared,
            `${unreadOnPage} of the rectangle's ${unreadDeclared} texel(s) are on the page`,
          ],
          [packedRegions.length, 2, `the page carries ${packedRegions.length} region(s)`],
        ],
        'a rectangle with a texel still on the page, or a page carrying one region, never reaches the per-region scan',
      ),
    );
    unreadClean =
      `"${unreadName}" — an overlay by A19's own question, ${
        htmlPack.result.images.find((img) => img.region === unreadName)?.width ?? 0
      }px wide against a ${packStage.width}x${packStage.height} stage — moved to ${unreadRect.x},${unreadRect.y} ` +
      `on a ${unreadPlate.width}x${unreadPlate.height} page, ${unreadOnPage} of its ${unreadDeclared} texels on ` +
      `it: ${(unreadDetails[0] ?? '').slice(0, 170)}`;
  }
  const unreadHeld = unreadProbes.length === 0;
  say(
    'PK63_A_RECTANGLE_WITH_NO_TEXEL_ON_ITS_PAGE_IS_NAMED_AS_NOT_MEASURED',
    unreadHeld,
    probeDetail(unreadHeld, unreadProbes, unreadClean),
    'the branch point printed the opposite sentence here — opacity, over the whole declared rectangle, on a scan ' +
      'that opened nothing — and it is indifferent to the art, which is what makes it a non-measurement rather ' +
      'than a wrong measurement: the same line comes out over transparent art and over solid art. The A06 pointer ' +
      'is required because the repair is the rectangle and not the PNG, and the branch-point sentence sent the ' +
      'reader to the PNG',
  );

  // PK64: partly on the page. Packed with NO padding, so a part sits against
  // the page's own corner and a rectangle pushed one column and one row off it
  // keeps every texel it still has inside the drawing — which is what makes the
  // opacity verdict fire at all, and the count something to state it over.
  const flushDir = join(turnedOpaqueDirs.dir, 'packed_flush');
  mkdirSync(flushDir, { recursive: true });
  const flushPack = packAtlas(packInputsOf(turnedOpaqueResult.images), { padding: 0 });
  for (const page of flushPack.pages) page.plate.writePng(join(flushDir, page.name));
  const flushPage = parseAtlasText(flushPack.atlasText).pages[0];
  const flushPlate = readPlate(join(flushDir, flushPage.name));
  const corner = flushPage.regions.find((r) => r.x === 0 && r.y === 0);
  const partlyProbes: string[] = [];
  let partlyClean = '';
  if (corner === undefined) {
    partlyProbes.push(
      'no region sits at the page origin, so no rectangle here can hang off an edge with the drawing still under ' +
        `every texel that stays: ${flushPage.regions.map((r) => `${r.name.trim()} at ${r.x},${r.y}`).join(', ')}`,
    );
  } else {
    const partlyName = corner.name.trim();
    const partlyRect = { x: corner.x - 1, y: corner.y - 1, width: corner.width, height: corner.height };
    const partlyDeclared = partlyRect.width * partlyRect.height;
    const partlyRead = texelsOnPage(partlyRect, flushPlate);
    const partlyText = withBounds(
      flushPack.atlasText,
      partlyName,
      partlyRect.x,
      partlyRect.y,
      partlyRect.width,
      partlyRect.height,
    );
    const partlyDetails = alphaDetails(gatePacked(flushDir, partlyText, turnedOpaqueResult, 'rig-play', ATLAS_EDIT_TWIN), partlyName);
    if (partlyDetails.length !== 1) {
      partlyProbes.push(
        `A19 printed ${partlyDetails.length} line(s) about "${partlyName}", which is opaque over the ` +
          `${partlyRead} texel(s) of its rectangle that are on the page: ` +
          (partlyDetails.join(' | ').slice(0, 160) || 'nothing at all'),
      );
    }
    for (const detail of partlyDetails) {
      const missing = [
        `every one of the ${partlyRead} texels`,
        `${partlyDeclared - partlyRead} of the ${partlyDeclared}`,
        `${partlyRect.width}x${partlyRect.height} rectangle at ${partlyRect.x},${partlyRect.y}`,
      ].filter((token) => !detail.includes(token));
      if (missing.length > 0) partlyProbes.push(`the line omits ${missing.join(' and ')} — ${detail.slice(0, 170)}`);
      if (detail.includes(`every one of its ${partlyRect.width}x${partlyRect.height} texels`)) {
        partlyProbes.push(
          `A19 states the verdict over the whole declared rectangle where it read ${partlyRead} of ` +
            `${partlyDeclared} — ${detail.slice(0, 150)}`,
        );
      }
    }
    partlyProbes.push(
      ...floorProbes(
        [
          [partlyRead, 1, `${partlyRead} texel(s) of the rectangle are on the page`],
          [partlyDeclared - partlyRead, 1, `${partlyDeclared - partlyRead} of them are not`],
          [flushPage.regions.length, 2, `the flush page carries ${flushPage.regions.length} region(s)`],
        ],
        'a rectangle wholly on or wholly off its page is one of the other two cases, and a one-region page never ' +
          'reaches the per-region scan',
      ),
    );
    partlyClean =
      `"${partlyName}" pushed one column and one row off a ${flushPlate.width}x${flushPlate.height} page it was ` +
      `packed flush against: ${partlyRead} of its ${partlyDeclared} texels stay on it, and A19 says so — ` +
      (partlyDetails[0] ?? '').slice(0, 150);
  }
  const partlyHeld = partlyProbes.length === 0;
  say(
    'PK64_A_RECTANGLE_PARTLY_ON_ITS_PAGE_STATES_THE_VERDICT_OVER_THE_TEXELS_IT_READ',
    partlyHeld,
    probeDetail(partlyHeld, partlyProbes, partlyClean),
    'the shape short of a full miss, and the one a rule written as "all or nothing" would still get wrong: the ' +
      'scan really did find every texel it read opaque, so the verdict stands — what it may not do is state it ' +
      'over texels that are not there. The count is the whole claim, so it is derived from the intersection of ' +
      'the rectangle with the decoded page rather than from the scan being measured',
  );

  // PK65: and the sentence a part wholly on its page gets does not move. The
  // same flush pack, untouched: every region on it is opaque and on the page,
  // so every one is named, in the words the branch point used, to the byte.
  const intactReport = gatePacked(flushDir, flushPack.atlasText, turnedOpaqueResult, 'rig-play', ATLAS_EDIT_TWIN);
  const intactProbes: string[] = [];
  let intactNamed = 0;
  for (const region of flushPage.regions) {
    const name = region.name.trim();
    const rect = { x: region.x, y: region.y, width: region.width, height: region.height };
    const read = texelsOnPage(rect, flushPlate);
    const details = alphaDetails(intactReport, name);
    if (read !== rect.width * rect.height) {
      intactProbes.push(`"${name}" is not wholly on its page — ${read} of ${rect.width * rect.height} texels — so it is the wrong control`);
      continue;
    }
    if (details.length !== 1) {
      intactProbes.push(`A19 printed ${details.length} line(s) about the opaque part "${name}"`);
      continue;
    }
    const want =
      `part "${name}" is opaque in every one of its ${rect.width}x${rect.height} texels on shared page ` +
      `"${flushPage.name}", so it would paint a solid rectangle over whatever is drawn behind it. Re-export the ` +
      'part with transparency and pack again.';
    if (!details[0].startsWith(want)) {
      intactProbes.push(`the sentence for "${name}" moved — ${details[0].slice(0, 190)}`);
      continue;
    }
    intactNamed++;
  }
  intactProbes.push(
    ...floorProbes(
      [[intactNamed, flushPage.regions.length, `${intactNamed} of ${flushPage.regions.length} region(s) were named in the old words`]],
      'a control that names no part cannot show that its sentence held',
    ),
  );
  const intactHeld = intactProbes.length === 0;
  say(
    'PK65_A_PART_WHOLLY_ON_ITS_PAGE_IS_NAMED_IN_THE_WORDS_IT_ALWAYS_WAS',
    intactHeld,
    probeDetail(
      intactHeld,
      intactProbes,
      `${intactNamed} opaque part(s) wholly on a ${flushPlate.width}x${flushPlate.height} page, each named with ` +
        'the whole-rectangle sentence unchanged to the byte',
    ),
    'the counting clause is only worth having if it leaves the ordinary verdict alone: every quotation of this ' +
      'message in the tree, `PK57`\'s regex included, is a reading of a rectangle wholly on its page. The check is ' +
      'a prefix of the literal sentence rather than a token from it, because a clause inserted mid-sentence is ' +
      'exactly what a token test would miss',
  );

  // PK66: the positive control. The clause has to be SILENT on every pack this
  // suite builds, and the population has to be one where it could have spoken:
  // every region of it is measured over every texel it declares.
  // The twin (issue #1025, cut 4c-1) rides the one entry whose atlas is not the one its compile wrote and whose
  // opaque part A19 names; the others are their model's own pair, or fail nothing the model side runs.
  const alphaPopulation = [
    ['articulated pack', htmlPack.dir, htmlPack.atlasText, htmlPack.result, undefined],
    ['flush probe pack', flushDir, flushPack.atlasText, turnedOpaqueResult, ATLAS_EDIT_TWIN],
    ['overlay loose emit', optsForFixture(OVERLAY).outDir, overlayCompile.atlasText, overlayCompile, undefined],
    ['articulated loose emit', optsForFixture(ARTICULATED).outDir, htmlPack.result.atlasText, htmlPack.result, undefined],
  ] as const;
  const silentProbes: string[] = [];
  let regionsSeen = 0;
  let fullyRead = 0;
  for (const [label, dir, text, result, twin] of alphaPopulation) {
    const report = gatePacked(dir, text, result, 'rig-play', twin);
    for (const f of report.failures) {
      if (f.assertion === ALPHA_RULE && f.detail.includes('is not measured')) {
        silentProbes.push(`${label}: ${f.detail.slice(0, 150)}`);
      }
    }
    for (const page of parseAtlasText(text).pages) {
      const plate = readPlate(join(dir, page.name));
      for (const region of page.regions) {
        regionsSeen++;
        const rect = { x: region.x, y: region.y, width: region.width, height: region.height };
        const read = texelsOnPage(rect, plate);
        if (read === rect.width * rect.height) fullyRead++;
        else silentProbes.push(`${label}: "${region.name.trim()}" has ${read} of its ${rect.width * rect.height} texels on "${page.name}"`);
      }
    }
  }
  silentProbes.push(
    ...floorProbes(
      [
        [fullyRead, regionsSeen, `${fullyRead} of the ${regionsSeen} region(s) read are wholly on their page`],
        [regionsSeen, alphaPopulation.length, `${regionsSeen} region(s) across ${alphaPopulation.length} artifact(s)`],
      ],
      'a clause that stayed silent over no region at all is silent for the wrong reason',
    ),
  );
  const silentHeld = silentProbes.length === 0;
  say(
    'PK66_THE_NOT_MEASURED_CLAUSE_IS_SILENT_ON_EVERY_PACK_THIS_SUITE_BUILDS',
    silentHeld,
    probeDetail(
      silentHeld,
      silentProbes,
      `${regionsSeen} region(s) across ${alphaPopulation.length} artifact(s) — ${alphaPopulation
        .map(([label]) => label)
        .join(', ')} — every one of them wholly on the page it names, and not one "is not measured" line`,
    ),
    'a new refusal is worth what it does not say as much as what it does: the clause reads the same rectangles ' +
      'every correct pack in this suite carries, and one that fired on them would be refusing rigc\'s own emit. ' +
      'The second half is what keeps it honest — the population is measured to be one the clause could have ' +
      'spoken about, so silence here is a verdict rather than an absence',
  );


  // --- PK67: `--pack` never reads the stage (issue #714) -------------------
  //
  // The packer's inputs are a region name, a path and a size per part, so the
  // stage is not reachable from it at all. Measured on the articulated fixture,
  // whose crop is its stage: the same rig with the absence stated packs to the
  // same atlas and the same page bytes, and the packed pair gates green with no
  // box in its header.
  {
    const root = buildRootIn(ARTICULATED.dir, 'rigc-pack-stageless-');
    const stagedResult = compile(optsForFixture(ARTICULATED));
    const stagelessOpts = stagelessOptionsFor(ARTICULATED, root, 'packed');
    const stagelessResult = compile(stagelessOpts);
    const stagedPack = packAtlas(packInputsOf(stagedResult.images), { padding: DEFAULT_PADDING });
    const stagelessPack = packAtlas(packInputsOf(stagelessResult.images), { padding: DEFAULT_PADDING });
    for (const page of stagelessPack.pages) page.plate.writePng(join(stagelessOpts.outDir, page.name));
    const stagedPagesDir = join(root, 'staged-pages');
    mkdirSync(stagedPagesDir, { recursive: true });
    for (const page of stagedPack.pages) page.plate.writePng(join(stagedPagesDir, page.name));
    // Under `spine`: the question is validity. The same pack under `rig-play`
    // is PK68's: A19 used to refuse its opaque base plate here, because its one
    // reading of "base plate" was the image covering the stage (issue #770).
    const packGate = gatePacked(stagelessOpts.outDir, stagelessPack.atlasText, stagelessResult, 'spine');
    const packProbes = [
      ...(stageFieldsOf(stagedResult.skeletonText).length === 4
        ? []
        : ['the fixture\'s own build declares no stage, so the pack is not compared against a staged one']),
      ...(stageFieldsOf(stagelessResult.skeletonText).length === 0
        ? []
        : [`the stageless pack's header carries [${stageFieldsOf(stagelessResult.skeletonText).join(', ')}]`]),
      ...(stagelessPack.atlasText === stagedPack.atlasText ? [] : ['the packed atlas moved with the stage']),
      ...(stagelessPack.pages.length === stagedPack.pages.length ? [] : ['the page count moved with the stage']),
      ...stagelessPack.pages
        .filter((page) => !readFileSync(join(stagelessOpts.outDir, page.name)).equals(readFileSync(join(stagedPagesDir, page.name))))
        .map((page) => `page "${page.name}" differs from the staged pack's`),
      ...packGate.failures.map((f) => `${f.assertion}: ${f.detail.slice(0, 120)}`),
    ];
    const packHeld = packProbes.length === 0;
    say(
      'PK67_A_STAGELESS_RIG_PACKS_TO_THE_SAME_PAGES_AND_GATES_GREEN_WITH_NO_BOX',
      packHeld,
      probeDetail(
        packHeld,
        packProbes,
        `${stagelessPack.pages.length} page(s) and ${stagelessPack.placements.length} placement(s), atlas and page bytes ` +
          `identical to the staged pack's; the packed pair gated ${packGate.passed.length} assertion(s) with 0 ` +
          'failures under spine, header carrying none of x/y/width/height',
        (count) => `${count} thing(s) the stageless pack did not do:`,
      ),
      'issue #714 asks what `--pack` does without a stage, and the answer is structural — the packer never sees ' +
        'one — so it is measured as bytes rather than restated as a property of its signature',
    );
  }

  // --- PK68–PK69: the base plate a stageless pack is allowed (issue #770) ----
  //
  // PK67 gates its stageless pack under `spine` because under `rig-play` A19
  // refused the pack's opaque base plate: the only reading of "base plate" it
  // had was an image at least the stage's size, and the rig states no stage. A
  // cut manifest names the plate itself, so that build has an answer with no
  // box; a rig spec has no way to name one, so its build has none — and says so.
  {
    const { base } = manifestBaseAndOverlay(ARTICULATED);
    const baseRegion = basename(base.image, '.png');
    const root = buildRootIn(ARTICULATED.dir, 'rigc-pack-baseplate-');
    const stageless = gateLooseAndPacked(stagelessOptionsFor(ARTICULATED, root, 'stageless'), 'rig-play');
    const stagedOut = join(root, 'staged');
    mkdirSync(stagedOut, { recursive: true });
    const staged = gateLooseAndPacked({ ...optsForFixture(ARTICULATED), outDir: stagedOut }, 'rig-play');
    // The exemption is only worth anything if the plate really is opaque where
    // it was packed and really shares its page: otherwise this passes on
    // transparency, or on the file-level read, and measures nothing.
    const packedAtlas = new TextureAtlas(stageless.packedAtlas);
    const region = packedAtlas.findRegion(baseRegion);
    let clear = -1;
    let neighbours = 0;
    if (region) {
      const plate = readPlate(join(stageless.packedDir, region.page.name));
      const { width, height } = pageFootprint(region);
      clear = 0;
      for (let y = region.y; y < region.y + height; y++) {
        for (let x = region.x; x < region.x + width; x++) if (plate.get(x, y)[3] < 255) clear++;
      }
      neighbours = packedAtlas.regions.filter((other) => other.page === region.page && other !== region).length;
    }
    const failuresOf = (label: string, report: ReturnType<typeof validate>): string[] =>
      report.failures.map((f) => `${label}: ${f.assertion}: ${f.detail.slice(0, 140)}`);
    const probes = [
      ...(region ? [] : [`the pack has no region "${baseRegion}"`]),
      ...(clear === 0 ? [] : [`the base plate's packed rectangle has ${clear} texel(s) below full alpha, so it is not the opaque plate this case is about`]),
      ...(neighbours > 0 ? [] : ['the base plate is alone on its page, so the shared-page scan never ran']),
      ...failuresOf('stageless packed', stageless.packed),
      ...failuresOf('stageless loose', stageless.loose),
      ...failuresOf('staged packed', staged.packed),
      ...failuresOf('staged loose', staged.loose),
      ...(stageless.packed.passed.includes('A19_OVERLAY_PNGS_HAVE_ALPHA') ? [] : ['A19 did not pass on the stageless pack']),
    ];
    const held = probes.length === 0;
    say(
      'PK68_A_STAGELESS_MANIFEST_RIGS_PACK_EXEMPTS_THE_BASE_PLATE_IT_NAMES',
      held,
      probeDetail(
        held,
        probes,
        `"${baseRegion}" is opaque in all of its packed rectangle and shares its page with ${neighbours} other ` +
          'region(s); the stageless pack passes A19 under rig-play, and so do its loose build and both staged builds',
        (count) => `${count} thing(s) the stageless pack's gate did not do:`,
      ),
      'the manifest names its base plate — the part whose window is the crop — so "no stage" is not "no base plate" ' +
        'for this build, and the loose and packed routes must not disagree about the same plate',
    );
  }
  {
    const backdrop = gateStagelessSpecBackdrop();
    const packed = backdrop.packed.failures.find((f) => f.assertion === 'A19_OVERLAY_PNGS_HAVE_ALPHA')?.detail ?? '';
    const looseVerdict = backdrop.loose.passed.includes('A19_OVERLAY_PNGS_HAVE_ALPHA') ? 'passes' : 'does not pass';
    const missing = [
      packed === '' ? 'the packed build was not refused by A19' : null,
      packed === '' || packed.startsWith(`part "${backdrop.part}" is opaque`) ? null : `the refusal is not about "${backdrop.part}"`,
      /names no base plate/.test(packed) ? null : 'what is missing here (the build names no base plate)',
      /"skeleton" stage/.test(packed) ? null : 'the first remedy (a "skeleton" stage the plate covers)',
      /cut manifest/.test(packed) && /whose window is the crop/.test(packed)
        ? null
        : 'the second remedy (a cut manifest, whose base plate is the part whose window is the crop)',
      /nothing here qualifies/.test(packed) ? 'DROP the old sentence, which named no door' : null,
    ].filter((m): m is string => m !== null);
    say(
      'PK69_A_STAGELESS_SPEC_RIGS_OPAQUE_BACKDROP_IS_REFUSED_WITH_THE_TWO_WAYS_TO_DECIDE_IT',
      missing.length === 0,
      missing.length === 0
        ? `${packed} (the loose build of the same rig ${looseVerdict})`
        : `missing: ${missing.join('; ')} — got: ${packed}`,
      'a rig spec cannot name a base plate, so on a stageless one nothing decides it; the refusal stands, and it ' +
        'has to say what would decide it rather than that nothing does',
    );
  }

  // --- PK70..PK73: `--page-edges free` (issue #860) --------------------------
  // The default is untouched — every control above packs `pot` and reads the
  // figures it always did — so these hold the opt-in to the same three claims
  // the default is held to: a page no bigger than it has to be, a region that
  // is its own bytes, a render inside PK05's bound. None of it takes a figure
  // from the packer it measures: the set below is chosen so the two answers are
  // far apart, and PK70 compares them rather than stating either.
  //
  // Three 300x300 parts: with the default gutter each cell is 304x304 and the
  // three cells together cover 277,248 texels, more than a 512x512 page — so the
  // smallest power-of-two page is twice that, while a width of three cells
  // wastes almost nothing.
  const freeDir = mkdtempSync(join(harnessTemp(), 'rigc-free-pages-'));
  const freeInputs: PackInput[] = ['free_a', 'free_b', 'free_c'].map((region, n) => {
    const plate = new Plate(300, 300);
    // A pattern that differs per part and per texel, so a lift-back that read
    // the wrong part, or the right part one texel over, cannot compare equal.
    for (let y = 0; y < 300; y++) {
      for (let x = 0; x < 300; x++) plate.set(x, y, [(x * 7 + n * 50) % 256, (y * 5 + n * 90) % 256, (x ^ y) % 256, 255]);
    }
    const absPath = join(freeDir, `${region}.png`);
    plate.writePng(absPath);
    return { region, absPath, width: 300, height: 300 };
  });
  const potPage = packAtlas(freeInputs, {});
  const freePage = packAtlas(freeInputs, { pageEdges: 'free' });
  const freeLift = (result: ReturnType<typeof packAtlas>): string[] => {
    const wrong: string[] = [];
    const parsed = parseAtlasText(result.atlasText);
    parsed.pages.forEach((page, i) => {
      for (const region of page.regions) {
        const input = freeInputs.find((f) => f.region === region.name.trim());
        const lifted = extractRegion(result.pages[i].plate, region);
        const source = input === undefined ? null : readPlate(input.absPath);
        if (source === null || source.data.length !== lifted.data.length || source.data.some((v, k) => v !== lifted.data[k])) {
          wrong.push(region.name.trim());
        }
      }
    });
    return wrong;
  };
  const freeWrong = freeLift(freePage);
  const potArea = potPage.pages.reduce((n, p) => n + p.width * p.height, 0);
  const freeArea = freePage.pages.reduce((n, p) => n + p.width * p.height, 0);
  const freeShape = freePage.pages.map((p) => `${p.width}x${p.height}`).join(', ');
  say(
    'PK70_A_FREE_PAGE_IS_SMALLER_THAN_THE_POWER_OF_TWO_PAGE_AND_EVERY_REGION_LIFTS_BACK',
    freePage.pages.length === 1 &&
      potPage.pages.length === 1 &&
      freeArea < potArea &&
      freeWrong.length === 0 &&
      freeLift(potPage).length === 0,
    `3 parts of 300x300: pot ${potPage.pages.map((p) => `${p.width}x${p.height}`).join(', ')} = ${potArea} texels, ` +
      `free ${freeShape} = ${freeArea} texels (widths tried on a ${FREE_EDGE_STEP}px step); ` +
      `${freeInputs.length - freeWrong.length} of ${freeInputs.length} region(s) lifted back byte for byte` +
      (freeWrong.length ? ` — wrong: ${freeWrong.join(', ')}` : ''),
    'the one lever issue #860 measured a gain on: a set whose area already overflows the next power-of-two page ' +
      'down cannot get smaller under `pot`, and `free` is only worth shipping if it does get smaller and moves no byte',
  );

  // PK71: PK03's determinism, for the free search. The width loop and its three
  // tie-breaks are the new code, and a tie broken by iteration order would show
  // up here as two layouts of one set.
  const freeAgain = packAtlas(freeInputs.slice().reverse(), { pageEdges: 'free' });
  const freeFixtureA = packAtlas(packInputsOf(compile(optsForFixture(OVERLAY)).images), { pageEdges: 'free' });
  const freeFixtureB = packAtlas(packInputsOf(compile(optsForFixture(OVERLAY)).images).reverse(), { pageEdges: 'free' });
  const samePack = (a: ReturnType<typeof packAtlas>, b: ReturnType<typeof packAtlas>): boolean =>
    a.atlasText === b.atlasText &&
    a.pages.length === b.pages.length &&
    a.pages.every((p, i) => p.plate.data.every((v, k) => v === b.pages[i].plate.data[k]));
  const freeSame = [
    ['three-part set', samePack(freePage, freeAgain), freeShape],
    [
      'overlay fixture',
      samePack(freeFixtureA, freeFixtureB),
      freeFixtureA.pages.map((p) => `${p.width}x${p.height}`).join(', '),
    ],
  ] as const;
  say(
    'PK71_TWO_FREE_PACKS_OF_THE_SAME_PARTS_ARE_BYTE_IDENTICAL',
    freeSame.every(([, same]) => same),
    freeSame
      .map(([what, same, shape]) => `${what} (${shape}): ${same ? 'atlas text and page pixels identical' : 'DIFFERENT'}`)
      .join('; ') + ', the second pack of each handed its parts in reverse order',
    'A18 compares two compiles byte for byte, and a free search whose ties fell to iteration order would make it ' +
      'compare one arbitrary run against another',
  );

  // PK72: the rendered claim. `free` gives up the exactness of `x / pageWidth`
  // for region attachments, and what it may give it up TO is PK05's bound —
  // measured here against the loose build on every pack fixture, with the
  // lift-back beside it so a page that drew the right picture from the wrong
  // bytes could not pass.
  const freeDeltas = PACK_FIXTURES.map(([name, fixture]) => {
    const packed = packFixture(fixture, DEFAULT_PADDING, 'free');
    const shape = parseAtlasText(packed.atlasText).pages.map((p) => `${p.width}x${p.height}`).join('+');
    const delta = renderDelta(packed.result, optsForFixture(fixture).outDir, packed.atlasText, packed.dir);
    return { name, shape, delta, wrong: losslessReport(fixture, DEFAULT_PADDING, 'free').wrong };
  });
  say(
    'PK72_A_FREE_PACK_RENDERS_WITHIN_PK05S_BOUND_AND_MOVES_NO_BYTE',
    freeDeltas.every((d) => d.delta.frames > 0 && d.delta.worst <= 1 && d.wrong.length === 0),
    freeDeltas
      .map(
        (d) =>
          `${d.name} (${d.shape}): ${d.delta.frames} frame(s), ${d.delta.samples}/${d.delta.total} channel samples ` +
          `differ, worst ${d.delta.worst}, ${d.wrong.length} region(s) not their own bytes`,
      )
      .join('; '),
    'the cost of a free page is stated as one least significant bit and no more; a wrong texel would be PK06-shaped ' +
      'and far above it, and this is where it would show',
  );

  // PK73: the value is refused by name, at both doors. The CLI's is a usage
  // error, exit 2; the API's is a CompileError. Both have to list what IS known,
  // and the CLI must also refuse the flag without `--pack`, like its siblings.
  const edgesDirs = writeProbeRig();
  writeFileSync(join(edgesDirs.dir, 'probe.motion.json'), `${JSON.stringify(SLIDE_MOTION, null, 2)}\n`);
  const edgesBase = [
    'build',
    '--rig', edgesDirs.rigPath,
    '--motion', join(edgesDirs.dir, 'probe.motion.json'),
    '--images', edgesDirs.dir,
    '--out', edgesDirs.outDir,
  ];
  const typo = runCli([...edgesBase, '--pack', '--page-edges', 'squre']);
  const unpacked = runCli([...edgesBase, '--page-edges', 'free']);
  const apiTypo = refusalOf(() => packAtlas(freeInputs, { pageEdges: 'squre' as 'pot' }));
  const edgesMissing = [
    typo.status === 2 ? null : `--page-edges squre exited ${String(typo.status)}, not 2`,
    typo.stderr.includes('--page-edges "squre"') && typo.stderr.includes('pot, free')
      ? null
      : `--page-edges squre said: ${typo.stderr.split('\n')[0]}`,
    unpacked.status !== 0 && unpacked.stderr.includes('--page-edges only means something with --pack')
      ? null
      : `--page-edges without --pack said: ${unpacked.stderr.split('\n')[0]} (exit ${String(unpacked.status)})`,
    apiTypo !== null && apiTypo.includes('"squre"') && apiTypo.includes('pot, free')
      ? null
      : `packAtlas said: ${String(apiTypo)}`,
  ].filter((m): m is string => m !== null);
  say(
    'PK73_AN_UNKNOWN_PAGE_EDGES_VALUE_IS_REFUSED_BY_NAME',
    edgesMissing.length === 0,
    edgesMissing.length === 0
      ? `${typo.stderr.split('\n')[0]} (exit ${String(typo.status)}); ${unpacked.stderr.split('\n')[0]}; ` +
          `packAtlas: ${String(apiTypo)}`
      : edgesMissing.join('; '),
    'a typo that fell back to `pot` would hand the caller who asked for the smaller page the bigger one, green',
  );

  // --- PK74..PK77: the free search tries every width (issue #872) -----------
  // `free` used to try widths on a 32-px grid; it now tries every width, and
  // prunes with two bounds that are claimed not to change the answer. These
  // hold that claim against references rebuilt in this file from
  // `placeAtWidth` — the same unbounded MaxRects pass the packer runs — so
  // none of them takes a figure from the search it measures.
  //
  // The cells are what `packAtlas` places: each part plus the default gutter
  // on every side, in the packer's stated order (long side, then area, both
  // descending, then name).
  const cellsInPackOrder = (parts: ReadonlyArray<{ region: string; width: number; height: number }>, padding: number) =>
    parts
      .slice()
      .sort(
        (a, b) =>
          Math.max(b.width, b.height) - Math.max(a.width, a.height) ||
          b.width * b.height - a.width * a.height ||
          (a.region < b.region ? -1 : a.region > b.region ? 1 : 0),
      )
      .map((part) => ({ w: part.width + 2 * padding, h: part.height + 2 * padding }));
  type RefPage = { width: number; height: number };
  // The free rule's order, restated from AUTHORING §0.1 rather than imported:
  // least area, then squarer, then narrower.
  const freeBeats = (a: RefPage, b: RefPage | null): boolean => {
    if (b === null) return true;
    if (a.width * a.height !== b.width * b.height) return a.width * a.height < b.width * b.height;
    const squareA = Math.abs(a.width - a.height);
    const squareB = Math.abs(b.width - b.height);
    return squareA !== squareB ? squareA < squareB : a.width < b.width;
  };
  const referenceFree = (cells: Array<{ w: number; h: number }>, maxEdge: number, step: number): RefPage | null => {
    let widest = 0;
    for (const cell of cells) widest = Math.max(widest, cell.w);
    const widths: number[] = [];
    for (let w = Math.ceil(widest / step) * step; w <= maxEdge; w += step) widths.push(w);
    if (widths[widths.length - 1] !== maxEdge && widest <= maxEdge) widths.push(maxEdge);
    let best: RefPage | null = null;
    for (const width of widths) {
      const page = placeAtWidth(cells, width, maxEdge);
      if (page !== null && freeBeats(page, best)) best = { width: page.width, height: page.height };
    }
    return best;
  };
  const shapeOf = (page: RefPage | null): string => (page === null ? 'none' : `${page.width}x${page.height}`);
  const areaOf = (page: RefPage | null): number => (page === null ? Infinity : page.width * page.height);
  const RETIRED_FREE_STEP = 32;

  // PK74: the reason for the change, on rectangles built here. PK70's three
  // 304x304 cells fit three abreast at 912 px, which is not a multiple of 32:
  // the grid's nearest width is 928, so the grid pays for 16 empty columns the
  // every-width search does not.
  const freeCells = cellsInPackOrder(freeInputs, DEFAULT_PADDING);
  const gridPage = referenceFree(freeCells, DEFAULT_PAGE_SIZE, RETIRED_FREE_STEP);
  const shippedPage: RefPage = { width: freePage.pages[0].width, height: freePage.pages[0].height };
  say(
    'PK74_THE_FREE_SEARCH_FINDS_A_SMALLER_PAGE_THAN_THE_RETIRED_32PX_GRID',
    freePage.pages.length === 1 && gridPage !== null && areaOf(shippedPage) < areaOf(gridPage),
    `3 parts of 300x300: the ${RETIRED_FREE_STEP}px grid, rebuilt from placeAtWidth, packs ${shapeOf(gridPage)} = ` +
      `${areaOf(gridPage)} texels; the shipped search packs ${shapeOf(shippedPage)} = ${areaOf(shippedPage)} texels`,
    'issue #872 measured the grid leaving up to 11.38 % of a page on twelve region sets; a search that could not ' +
      'beat the grid where the two differ would be the grid again under another name',
  );

  // PK75: the bounds are exact. On three sets — PK70's, the overlay fixture's
  // parts and a generated mix of rectangles — the shipped search's page equals
  // an unbounded every-width reference, and the bounds had something to do: a
  // set on which nothing was skipped or abandoned would make the equality
  // vacuous. The width count is checked as well, so a search that quietly
  // dropped widths cannot pass by being cheap.
  const mixedParts = Array.from({ length: 14 }, (_, i) => ({
    region: `mix_${String(i).padStart(2, '0')}`,
    width: 40 + ((i * 37) % 150),
    height: 30 + ((i * 53) % 170),
  }));
  const exactSets = [
    ['three-part set', freeCells],
    ['overlay fixture', cellsInPackOrder(packInputsOf(compile(optsForFixture(OVERLAY)).images), DEFAULT_PADDING)],
    ['14 generated rectangles', cellsInPackOrder(mixedParts, DEFAULT_PADDING)],
  ] as const;
  const exactRows = exactSets.map(([what, cells]) => {
    const search = freePageSearch(cells, DEFAULT_PAGE_SIZE);
    const reference = referenceFree(cells, DEFAULT_PAGE_SIZE, 1);
    let widest = 0;
    for (const cell of cells) widest = Math.max(widest, cell.w);
    const expectedWidths = DEFAULT_PAGE_SIZE - widest + 1;
    return { what, search, reference, expectedWidths };
  });
  const pruned = exactRows.reduce((n, r) => n + r.search.skipped, 0);
  const abandoned = exactRows.reduce((n, r) => n + r.search.abandoned, 0);
  say(
    'PK75_THE_BOUNDED_FREE_SEARCH_RETURNS_THE_EVERY_WIDTH_PAGE',
    exactRows.every(
      (r) =>
        r.reference !== null &&
        r.search.page !== null &&
        r.search.page.width === r.reference.width &&
        r.search.page.height === r.reference.height &&
        r.search.widths === r.expectedWidths &&
        r.search.completed + r.search.abandoned + r.search.skipped === r.search.widths,
    ) &&
      pruned > 0 &&
      abandoned > 0,
    exactRows
      .map(
        (r) =>
          `${r.what}: search ${shapeOf(r.search.page)}, unbounded reference ${shapeOf(r.reference)}; ` +
          `${r.search.widths} of ${r.expectedWidths} width(s): ${r.search.completed} placed to the end, ` +
          `${r.search.abandoned} abandoned, ${r.search.skipped} skipped`,
      )
      .join('; '),
    'the two bounds are what make every width affordable, and they are only allowed because they cannot change ' +
      'the page; a bound that was off by one, or not strict, would change it here and nowhere a reader would see',
  );

  // PK76: `pot` does not move. The abandon bound lives in the pass `pot` also
  // uses, so its default has to be "never" — held here by rebuilding the whole
  // `pot` search from the unbounded pass (every power-of-two pair in order of
  // area, then width; the first that fits) and comparing page and every
  // placement against `packAtlas`, on every pack fixture and PK70's set.
  const potRows = [
    ...PACK_FIXTURES.map(([name, fixture]) => [name, packInputsOf(compile(optsForFixture(fixture)).images)] as const),
    ['three-part set', freeInputs] as const,
  ].map(([what, inputs]) => {
    const packed = packAtlas(inputs, {});
    const cells = cellsInPackOrder(inputs, DEFAULT_PADDING);
    const edges: number[] = [];
    for (let e = 1; e <= DEFAULT_PAGE_SIZE; e *= 2) edges.push(e);
    const pairs = edges.flatMap((w) => edges.map((h) => ({ w, h }))).sort((a, b) => a.w * a.h - b.w * b.h || a.w - b.w);
    let reference: ReturnType<typeof placeAtWidth> = null;
    for (const pair of pairs) {
      const placed = placeAtWidth(cells, pair.w, pair.h);
      if (placed === null) continue;
      reference = { ...placed, height: pair.h };
      break;
    }
    const same =
      reference !== null &&
      packed.pages.length === 1 &&
      packed.pages[0].width === reference.width &&
      packed.pages[0].height === reference.height &&
      packed.placements.length === reference.rects.length &&
      packed.placements.every(
        (place, i) => place.x === reference.rects[i].x + DEFAULT_PADDING && place.y === reference.rects[i].y + DEFAULT_PADDING,
      );
    return { what, same, shape: packed.pages.map((p) => `${p.width}x${p.height}`).join('+'), regions: packed.placements.length };
  });
  say(
    'PK76_A_POT_PACK_IS_PLACED_BY_THE_UNBOUNDED_PASS',
    potRows.every((r) => r.same),
    potRows
      .map((r) => `${r.what} (${r.shape}, ${r.regions} region(s)): ${r.same ? 'page and every placement match' : 'DIFFERENT'}`)
      .join('; '),
    '`pot` is the default and issue #872 changes only `free`; a bound that leaked into the default would move the ' +
      'bytes of every packed build anybody has already shipped',
  );

  // PK77: A18 on a free build, through the CLI — the second independent
  // compile+pack a packed build is gated on, now that the search has bounds
  // whose bookkeeping could in principle differ between two runs.
  const freeBuild = runCli([...edgesBase, '--pack', '--page-edges', 'free']);
  const a18Lines = freeBuild.stdout.split('\n').filter((line) => line.includes('A18_DETERMINISTIC_EMIT'));
  const freePackLine = freeBuild.stdout.split('\n').find((line) => line.includes('page edges free')) ?? '(no pack line)';
  say(
    'PK77_A_FREE_BUILD_PASSES_A18_ON_ITS_PACKED_ATLAS',
    freeBuild.status === 0 && a18Lines.length === 2 && a18Lines.every((line) => line.includes('PASS')),
    `build --pack --page-edges free exited ${String(freeBuild.status)}; ${freePackLine.trim()}; ` +
      `A18 rows: ${a18Lines.map((line) => line.trim()).join(' / ') || 'none'}`,
    'A18 compares two independent compiles byte for byte, and the packed gate is the only place it sees the atlas ' +
      'a free search chose',
  );

  // --- PK78..PK85: `--pack-shape polygon` (issue #1099) ---------------------
  {
    // The default is untouched — every control above packs `rect`, and EH06 holds
    // the gallery's bytes — so these hold the opt-in. A set is built here whose
    // two answers are far apart: a 200x200 wedge whose mesh draws its upper-left
    // half, four 50x50 tiles, and a 40x40 gem whose mesh draws a diamond in its
    // middle (so its cell reaches past what it owns, over its neighbours). The
    // skeleton beside it is a minimal Spine file naming each part, so the
    // footprints come out of `packFootprints` exactly as a build's do, and the
    // checks read them back with their own reader (`drawnLoops`).
    const polyDir = mkdtempSync(join(harnessTemp(), 'rigc-polygon-pack-'));
    const polyPart = (region: string, width: number, height: number, draws: (x: number, y: number) => boolean, n: number): PackInput => {
      const plate = new Plate(width, height);
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) plate.set(x, y, draws(x, y) ? [(x * 7 + n * 40) % 256, (y * 5 + n * 70) % 256, (x ^ y) % 256, 255] : [0, 0, 0, 0]);
      }
      const absPath = join(polyDir, `${region}.png`);
      plate.writePng(absPath);
      return { region, absPath, width, height };
    };
    const polyParts = [
      polyPart('wedge', 200, 200, (x, y) => x + y < 200, 0),
      ...['a', 'b', 'c', 'd'].map((s, i) => polyPart(`tile_${s}`, 50, 50, () => true, i + 1)),
      polyPart('gem', 40, 40, (x, y) => Math.abs(x - 20) + Math.abs(y - 20) < 10, 6),
    ];
    const polySkeleton = (wedgeUvs: number[]): string =>
      JSON.stringify({
        skins: [
          {
            name: 'default',
            attachments: {
              w: { wedge: { type: 'mesh', uvs: wedgeUvs, hull: wedgeUvs.length / 2, triangles: [0, 1, 2], vertices: wedgeUvs } },
              g: { gem: { type: 'mesh', uvs: [0.5, 0.25, 0.75, 0.5, 0.5, 0.75, 0.25, 0.5], hull: 4, triangles: [0, 1, 2, 0, 2, 3], vertices: [0, 0, 0, 0, 0, 0, 0, 0] } },
              ta: { tile_a: {} },
              tb: { tile_b: {} },
              tc: { tile_c: {} },
              td: { tile_d: {} },
            },
          },
        ],
      });
    const WEDGE = [0, 0, 1, 0, 0, 1];
    const honestSkeleton = polySkeleton(WEDGE);
    const withFootprints = (inputs: readonly PackInput[], skeletonText: string): PackInput[] => {
      const sizes = new Map(inputs.map((p) => [p.region, { width: p.width, height: p.height }]));
      const feet = packFootprints(skeletonText, (region) => sizes.get(region));
      return inputs.map((p) => {
        const f = feet.get(p.region) ?? undefined;
        return f === undefined ? { ...p } : { ...p, footprint: f };
      });
    };
    const polyInputs = withFootprints(polyParts, honestSkeleton);
    const shapeOfPack = (r: { pages: ReadonlyArray<{ width: number; height: number }> }): string => r.pages.map((p) => `${p.width}x${p.height}`).join('+');
    const areaOfPack = (r: { pages: ReadonlyArray<{ width: number; height: number }> }): number => r.pages.reduce((n, p) => n + p.width * p.height, 0);

    // PK78: determinism, and the gain it is determinism OF. Two packs of the set,
    // the second handed its parts reversed, under both page edges; and against
    // each the `rect` pack of the same parts, which the polygon page must not
    // exceed on any set and must beat on this one — a mode that never moved a
    // region would be determinism over nothing.
    const polyRows = (['pot', 'free'] as const).map((pageEdges) => {
      const a = packAtlas(polyInputs, { pageEdges, shape: 'polygon' });
      const b = packAtlas(polyInputs.slice().reverse(), { pageEdges, shape: 'polygon' });
      const rect = packAtlas(polyInputs, { pageEdges, shape: 'rect' });
      return { pageEdges, a, rect, same: samePack(a, b) };
    });
    const fixtureRows = PACK_FIXTURES.flatMap(([name, fixture]) => {
      const result = compile(optsForFixture(fixture));
      const inputs = withFootprints(packInputsOf(result.images), result.skeletonText);
      return (['pot', 'free'] as const).map((pageEdges) => {
        const poly = packAtlas(inputs, { pageEdges, shape: 'polygon' });
        const again = packAtlas(inputs.slice().reverse(), { pageEdges, shape: 'polygon' });
        const rect = packAtlas(inputs, { pageEdges });
        return { name: `${name}/${pageEdges}`, poly, rect, same: samePack(poly, again), meshes: inputs.filter((i) => i.footprint !== undefined).length };
      });
    });
    say(
      'PK78_TWO_POLYGON_PACKS_ARE_BYTE_IDENTICAL_AND_NONE_IS_LARGER_THAN_THE_RECT_PACK',
      polyRows.every((r) => r.same && areaOfPack(r.a) < areaOfPack(r.rect)) &&
        fixtureRows.every((r) => r.same && areaOfPack(r.poly) <= areaOfPack(r.rect)),
      polyRows
        .map((r) => `wedge set/${r.pageEdges}: polygon ${shapeOfPack(r.a)} against rect ${shapeOfPack(r.rect)}, ${r.same ? 'the reversed pack identical' : 'the reversed pack DIFFERENT'}`)
        .concat(fixtureRows.map((r) => `${r.name} (${r.meshes} mesh region(s)): polygon ${shapeOfPack(r.poly)} against rect ${shapeOfPack(r.rect)}, ${r.same ? 'identical' : 'DIFFERENT'} reversed`))
        .join('; '),
      'issue #1099: A18 compares two compiles byte for byte, and the footprint pass adds a free list split by masks; ' +
        'and the mode is opt-in on the promise that it never costs a page — each pass is run against the rectangle ' +
        'pass on the same page and the better kept, so a larger polygon page is a broken promise, not a trade',
    );

    // PK79: losslessness where the mode can lose it. Every region's texels
    // within one texel of what it draws are its own, on every polygon pack above —
    // the reach of a bilinear tap anywhere inside the footprint. Planted: the
    // same placements drawn by a packer that lets a later cell overwrite an
    // earlier region (every cell whole, in packing order — the first pass alone),
    // which the gem's cell, reaching past its diamond, does over a tile it was
    // placed beside.
    const polyFree = polyRows[1].a;
    const naivePages = (r: ReturnType<typeof packAtlas>, inputs: readonly PackInput[]): Plate[] =>
      r.pages.map((page, index) => {
        const plate = new Plate(page.width, page.height);
        for (const place of r.placements.filter((p) => p.page === index)) {
          const input = inputs.find((i) => i.region === place.region);
          if (input === undefined) continue;
          const source = readPlate(input.absPath);
          for (let cy = 0; cy < source.height + 2 * r.padding; cy++) {
            for (let cx = 0; cx < source.width + 2 * r.padding; cx++) {
              const sx = Math.max(0, Math.min(source.width - 1, cx - r.padding));
              const sy = Math.max(0, Math.min(source.height - 1, cy - r.padding));
              plate.set(place.x - r.padding + cx, place.y - r.padding + cy, source.get(sx, sy));
            }
          }
        }
        return plate;
      });
    const ownRows = [
      ...polyRows.map((r) => ({ name: `wedge set/${r.pageEdges}`, pack: r.a, skeleton: honestSkeleton, inputs: polyInputs })),
      ...PACK_FIXTURES.map(([name, fixture]) => {
        const result = compile(optsForFixture(fixture));
        const inputs = withFootprints(packInputsOf(result.images), result.skeletonText);
        return { name: `${name}/free`, pack: packAtlas(inputs, { pageEdges: 'free', shape: 'polygon' }), skeleton: result.skeletonText, inputs };
      }),
    ].map((row) => ({ ...row, reading: footprintTexelsWrong(row.pack.pages.map((p) => p.plate), row.pack.atlasText, row.skeleton, row.inputs, row.pack.padding) }));
    const ownWrong = ownRows.flatMap((r) => r.reading.wrong.map((w) => `${r.name}: ${w}`));
    const naive = footprintTexelsWrong(naivePages(polyFree, polyInputs), polyFree.atlasText, honestSkeleton, polyInputs, polyFree.padding);
    const ownProbes = [
      ...ownWrong,
      ...(naive.wrong.length === 0 ? ['the later-wins plant overwrote no region the check could see'] : []),
    ];
    const ownHeld = ownProbes.length === 0;
    say(
      'PK79_EVERY_REGION_ON_A_POLYGON_PAGE_KEEPS_THE_TEXELS_IT_DRAWS',
      ownHeld,
      probeDetail(
        ownHeld,
        ownProbes,
        ownRows.map((r) => `${r.name}: ${r.reading.checked} region(s), ${r.reading.texels} texel(s) within reach of a footprint, each its own`).join('; ') +
          `; planted later-wins drawing of wedge set/free: ${naive.wrong.length} region(s) named — ${naive.wrong.slice(0, 2).join('; ')}`,
      ),
      'issue #1099: under `polygon` two cells may overlap, so the page can no longer be lifted back region by region ' +
        '(PK02) — what is left of losslessness is that no texel a region can sample is anybody else\'s, and a drawing ' +
        'order that let the later cell win would break exactly that while every placement stayed legal',
    );

    // PK80: the footprint check, and the plant it exists for. The honest packs
    // above hold no two footprints that meet or come within the padding, with
    // their rectangles overlapping (that is the mode). Planted: the wedge handed
    // to the packer as drawing only its corner — a footprint smaller than its
    // hull, the alpha contour's mistake the card rejects — so tiles land inside
    // the hull the file's UVs state, and the check names the wedge and a tile.
    const understated = withFootprints(polyParts, polySkeleton([0, 0, 0.5, 0, 0, 0.5]));
    const plantPack = packAtlas(understated, { pageEdges: 'free', shape: 'polygon' });
    const honestReadings = ownRows.map((r) => ({ name: r.name, reading: packedFootprintFindings(r.pack.atlasText, r.skeleton, r.pack.padding) }));
    const plantReading = packedFootprintFindings(plantPack.atlasText, honestSkeleton, plantPack.padding);
    const hullProbes = [
      ...honestReadings.flatMap((r) => r.reading.findings.map((f) => `${r.name}: ${f}`)),
      ...(honestReadings[1].reading.rectanglesOverlapping === 0 ? ['the honest wedge set overlaps no two rectangles, so the check had no mode to hold'] : []),
      ...(plantReading.findings.some((f) => f.includes('"wedge"') && f.includes('"tile_') && f.includes('meet')) ? [] : [`the understated wedge was not named: ${JSON.stringify(plantReading.findings.slice(0, 2))}`]),
    ];
    const hullHeld = hullProbes.length === 0;
    say(
      'PK80_A_NEIGHBOUR_INSIDE_A_HULL_IS_NAMED_BY_THE_FOOTPRINT_CHECK',
      hullHeld,
      probeDetail(
        hullHeld,
        hullProbes,
        honestReadings.map((r) => `${r.name}: ${r.reading.pairs} pair(s), ${r.reading.rectanglesOverlapping} with rectangles overlapping, none of whose footprints meet`).join('; ') +
          `; planted wedge footprint at a quarter of its hull: ${plantReading.findings.length} finding(s) — ${plantReading.findings[0] ?? 'none'}`,
      ),
      'issue #1099: the hull is the honest boundary because a mesh samples every texel its triangles cover, ' +
        'transparent ones included; a packer that trusted anything smaller would draw a neighbour into the mesh, and ' +
        'the check the gate will make (A49, the second landing) has to see it from the files alone',
    );

    // PK81: the padding between footprints. Each footprint keeps `padding` of its
    // own, so two are at least twice that apart — today's rule between two
    // rectangles. Planted: the same parts packed by a footprint test that drops
    // the padding (packed at `--padding 0`) and read against the padding 2 the
    // honest pack states.
    const unpadded = packAtlas(polyInputs, { pageEdges: 'free', shape: 'polygon', padding: 0 });
    const unpaddedReading = packedFootprintFindings(unpadded.atlasText, honestSkeleton, DEFAULT_PADDING);
    const closest = Math.min(...honestReadings.map((r) => r.reading.closest));
    const padProbes = [
      ...(closest >= 2 * DEFAULT_PADDING ? [] : [`two honest footprints are ${closest.toFixed(4)} texels apart, under twice the padding`]),
      ...(unpaddedReading.findings.some((f) => f.includes(`closer than the padding ${DEFAULT_PADDING}`) || f.includes('meet')) ? [] : ['the unpadded pack was not named']),
    ];
    const padHeld = padProbes.length === 0;
    say(
      'PK81_FOOTPRINTS_KEEP_TWICE_THE_PADDING_APART',
      padHeld,
      probeDetail(
        padHeld,
        padProbes,
        `closest two footprints over ${honestReadings.length} polygon pack(s): ${closest.toFixed(4)} texels at --padding ${DEFAULT_PADDING}; ` +
          `planted padding-free footprint test: ${unpaddedReading.findings.length} finding(s) — ${unpaddedReading.findings[0] ?? 'none'}`,
      ),
      'issue #1099: the padding is what the edge extension and a bilinear tap are given room in, and the card keeps it ' +
        'between footprints as it is kept between rectangles; a footprint test that forgot it would put two drawings ' +
        'within one tap of each other while every hull stayed clear',
    );

    // PK82: a pack with nothing to gain is the rect pack, byte for byte — the
    // three 300x300 parts of PK70, the same three with the first drawn by a mesh
    // whose hull is its whole rectangle, and the overlay fixture's parts with
    // every footprint stripped, under both page edges.
    const fullHull = freeInputs.map((input, i) => (i === 0 ? { ...input, footprint: { polygons: [[0, 0, input.width, 0, input.width, input.height, 0, input.height]] } } : input));
    const rectOnly = [
      ['three-part set', freeInputs],
      ['three-part set, one hull its whole rectangle', fullHull],
      ['overlay fixture, no footprint', packInputsOf(compile(optsForFixture(OVERLAY)).images)],
    ] as const;
    const sameRows = rectOnly.flatMap(([what, inputs]) =>
      (['pot', 'free'] as const).map((pageEdges) => {
        const rect = packAtlas(inputs, { pageEdges });
        const poly = packAtlas(inputs, { pageEdges, shape: 'polygon' });
        return { what: `${what}/${pageEdges}`, same: samePack(rect, poly), shape: shapeOfPack(rect) };
      }),
    );
    say(
      'PK82_A_PACK_WITH_NO_MESH_FOOTPRINT_IS_THE_SAME_UNDER_BOTH_SHAPES',
      sameRows.every((r) => r.same),
      sameRows.map((r) => `${r.what} (${r.shape}): ${r.same ? 'atlas text and page pixels identical' : 'DIFFERENT'}`).join('; '),
      'issue #1099: a rectangle footprint is the cell, so the footprint test between two of them is today\'s test and ' +
        'the pass must make today\'s decisions — a rig with no mesh that moved under `polygon` would be a second packer ' +
        'wearing the first one\'s name',
    );

    // PK83: the pack line names the mode at its end, under both shapes, through
    // the CLI — appended after `page edges free` when that is set, because a
    // reader takes the line whole — and a polygon build passes A18 on its packed
    // atlas, the second independent compile+pack.
    const lineOf = (run: { stdout: string }): string => run.stdout.split('\n').find((line) => line.includes('  pack: ')) ?? '(no pack line)';
    const meshBase = ['build', '--rig', OVERLAY.rigPath, '--motion', OVERLAY.motionPath, ...(OVERLAY.manifestPath === undefined ? [] : ['--manifest', OVERLAY.manifestPath]), '--out', join(buildRootIn(OVERLAY.dir, 'rigc-polygon-pack-'), 'cli')];
    const lineRuns = [
      ['--pack', runCli([...edgesBase, '--pack']), /, padding \d+, shape rect$/],
      ['--pack --pack-shape rect', runCli([...edgesBase, '--pack', '--pack-shape', 'rect']), /, padding \d+, shape rect$/],
      ['--pack --pack-shape polygon', runCli([...meshBase, '--pack', '--pack-shape', 'polygon']), /, padding \d+, shape polygon$/],
      ['--pack --page-edges free --pack-shape polygon', runCli([...meshBase, '--pack', '--page-edges', 'free', '--pack-shape', 'polygon']), /, padding \d+, page edges free, shape polygon$/],
    ] as const;
    const lineProbes = lineRuns.flatMap(([flags, run, want]) => {
      const line = lineOf(run).trimEnd();
      const a18 = run.stdout.split('\n').filter((l) => l.includes('A18_DETERMINISTIC_EMIT'));
      return [
        ...(run.status === 0 ? [] : [`${flags} exited ${String(run.status)}: ${run.stderr.split('\n')[0]}`]),
        ...(want.test(line) ? [] : [`${flags}: the pack line is ${JSON.stringify(line)}`]),
        ...(a18.length === 2 && a18.every((l) => l.includes('PASS')) ? [] : [`${flags}: A18 rows ${JSON.stringify(a18.map((l) => l.trim()))}`]),
      ];
    });
    const lineHeld = lineProbes.length === 0;
    say(
      'PK83_THE_PACK_LINE_ENDS_WITH_THE_SHAPE_UNDER_BOTH_SHAPES',
      lineHeld,
      probeDetail(lineHeld, lineProbes, lineRuns.map(([flags, run]) => `${flags}: ${lineOf(run).trim()}`).join('; ') + '; A18 PASS on both gates of each'),
      'issue #1099: rig-parts reads the pack line whole (`CHECK_PACK_LINE_READS`), so the field is appended rather ' +
        'than inserted, and it is printed under the default too, so a reader never infers the mode from an absent word',
    );

    // PK84: the flag is refused by name at both doors, as `--page-edges` is.
    const shapeTypo = runCli([...edgesBase, '--pack', '--pack-shape', 'poly']);
    const shapeUnpacked = runCli([...edgesBase, '--pack-shape', 'polygon']);
    const shapeApi = refusalOf(() => packAtlas(freeInputs, { shape: 'poly' as 'rect' }));
    const shapeProbes = [
      shapeTypo.status === 2 && shapeTypo.stderr.includes('--pack-shape "poly"') && shapeTypo.stderr.includes('rect, polygon')
        ? null
        : `--pack-shape poly exited ${String(shapeTypo.status)}: ${shapeTypo.stderr.split('\n')[0]}`,
      shapeUnpacked.status === 2 && shapeUnpacked.stderr.includes('--pack-shape only means something with --pack')
        ? null
        : `--pack-shape without --pack exited ${String(shapeUnpacked.status)}: ${shapeUnpacked.stderr.split('\n')[0]}`,
      shapeApi !== null && shapeApi.includes('"poly"') && shapeApi.includes('rect, polygon') ? null : `packAtlas said: ${String(shapeApi)}`,
    ].filter((m): m is string => m !== null);
    const shapeHeld = shapeProbes.length === 0;
    say(
      'PK84_PACK_SHAPE_IS_REFUSED_BY_NAME_UNKNOWN_OR_WITHOUT_PACK',
      shapeHeld,
      probeDetail(shapeHeld, shapeProbes, `${shapeTypo.stderr.split('\n')[0]} (exit ${String(shapeTypo.status)}); ${shapeUnpacked.stderr.split('\n')[0]} (exit ${String(shapeUnpacked.status)}); packAtlas: ${String(shapeApi)}`),
      'a typo that fell back to `rect` would hand the caller who asked for the denser page the looser one, green, and ' +
        'a shape given without a pack would be a flag that did nothing',
    );

    // PK85: the footprint set is exact where the coordinates are, and rounds only
    // outward where they are not. `footprintCell` against a brute-force reference
    // — a texel is owned when its square grown by `reach` meets the CLOSED
    // polygon — on dyadic polygons, where every double in both is exact: a wedge
    // whose edge runs through texel corners, a diamond, an inset rectangle whose
    // edges sit exactly `reach` from a row of texels, and the whole rectangle,
    // which must come back as the cell itself. Then a polygon with 7-decimal UVs,
    // as `skeleton.json` writes them, where the set may only grow. The planted
    // reference treats contact as apart (the OPEN polygon), and must disagree on
    // the inset rectangle — so the reference can tell the reading that lets two
    // footprints touch.
    const PROBE_W = 16;
    const PROBE_H = 12;
    const reachOf = Math.max(DEFAULT_PADDING, 1);
    const probeCell = { w: PROBE_W + 2 * DEFAULT_PADDING, h: PROBE_H + 2 * DEFAULT_PADDING };
    const referenceSet = (polygon: number[]): Uint8Array => {
      const loop: Texel2[] = [];
      for (let i = 0; i < polygon.length; i += 2) loop.push([polygon[i] + DEFAULT_PADDING, polygon[i + 1] + DEFAULT_PADDING]);
      const set = new Uint8Array(probeCell.w * probeCell.h);
      for (let y = 0; y < probeCell.h; y++) {
        for (let x = 0; x < probeCell.w; x++) {
          const box: Texel2[] = [[x - reachOf, y - reachOf], [x + 1 + reachOf, y - reachOf], [x + 1 + reachOf, y + 1 + reachOf], [x - reachOf, y + 1 + reachOf]];
          set[y * probeCell.w + x] = loopDistance(box, loop) === 0 ? 1 : 0;
        }
      }
      return set;
    };
    // The planted reading, for an axis-aligned rectangle only: owned when the
    // grown square and the rectangle share INTERIOR — strict inequalities, so a
    // square that only touches the rectangle is apart.
    const openRectSet = ([x0, y0, x1, y1]: [number, number, number, number]): Uint8Array => {
      const set = new Uint8Array(probeCell.w * probeCell.h);
      for (let y = 0; y < probeCell.h; y++) {
        for (let x = 0; x < probeCell.w; x++) {
          const inside = x - reachOf < x1 + DEFAULT_PADDING && x0 + DEFAULT_PADDING < x + 1 + reachOf && y - reachOf < y1 + DEFAULT_PADDING && y0 + DEFAULT_PADDING < y + 1 + reachOf;
          set[y * probeCell.w + x] = inside ? 1 : 0;
        }
      }
      return set;
    };
    const dyadic: Array<[string, number[]]> = [
      ['wedge through texel corners', [0, 0, 16, 0, 0, 12]],
      ['diamond', [8, 1, 15, 6, 8, 11, 1, 6]],
      ['inset rectangle', [4, 3, 12, 3, 12, 9, 4, 9]],
      ['whole rectangle', [0, 0, 16, 0, 16, 12, 0, 12]],
    ];
    const exactProbes: string[] = [];
    const exactSaid: string[] = [];
    for (const [what, polygon] of dyadic) {
      const cell = footprintCell(PROBE_W, PROBE_H, DEFAULT_PADDING, { polygons: [polygon] });
      const want = referenceSet(polygon);
      let differ = 0;
      for (let k = 0; k < want.length; k++) if (want[k] !== cell.mask[k]) differ++;
      const owned = cell.mask.reduce((n, v) => n + v, 0);
      if (differ > 0) exactProbes.push(`${what}: ${differ} texel(s) differ from the closed reference`);
      if (what === 'whole rectangle' && !cell.whole) exactProbes.push('the whole rectangle did not come back as the cell');
      exactSaid.push(`${what} ${owned}/${want.length}`);
    }
    const decimal = [0.1234567, 0.0416667, 0.9583333, 0.3333333, 0.6666667, 0.9583333, 0.0416667, 0.6666667].map((n, i) => n * (i % 2 === 0 ? PROBE_W : PROBE_H));
    const decimalCell = footprintCell(PROBE_W, PROBE_H, DEFAULT_PADDING, { polygons: [decimal] });
    const decimalWant = referenceSet(decimal);
    let missing = 0;
    let extra = 0;
    for (let k = 0; k < decimalWant.length; k++) {
      if (decimalWant[k] === 1 && decimalCell.mask[k] === 0) missing++;
      if (decimalWant[k] === 0 && decimalCell.mask[k] === 1) extra++;
    }
    if (missing > 0) exactProbes.push(`the 7-decimal polygon's set is missing ${missing} texel(s) the closed reference owns`);
    const open = openRectSet([4, 3, 12, 9]);
    const closedInset = footprintCell(PROBE_W, PROBE_H, DEFAULT_PADDING, { polygons: [dyadic[2][1]] });
    let openDiffer = 0;
    for (let k = 0; k < open.length; k++) if (open[k] !== closedInset.mask[k]) openDiffer++;
    if (openDiffer === 0) exactProbes.push('the open reference agreed with the set on the inset rectangle, so contact was never tested');
    const exactHeld = exactProbes.length === 0;
    say(
      'PK85_THE_FOOTPRINT_SET_IS_EXACT_ON_DYADIC_POLYGONS_AND_ONLY_GROWS_ELSEWHERE',
      exactHeld,
      probeDetail(
        exactHeld,
        exactProbes,
        `a ${PROBE_W}x${PROBE_H} region at --padding ${DEFAULT_PADDING}, owned/cell texels equal to the closed reference: ${exactSaid.join(', ')}; ` +
          `7-decimal polygon: ${missing} missing, ${extra} extra (FOOTPRINT_SLACK ${FOOTPRINT_SLACK}); planted open reference: ${openDiffer} texel(s) apart on the inset rectangle`,
      ),
      'issue #1099: the brief\'s rule is that a rounding which lets two footprints touch is a defect — so the set is ' +
        'held to the closed polygon where doubles are exact, and allowed only to grow where they are not',
    );

    // PK86: a polygon pack that spills. Which parts share a page is decided at
    // the largest page, and each spilled page is then re-searched for its own
    // smallest size. The `free` search skipped a width when the cells' AREA
    // exceeded it — true of disjoint rectangles and false of overlapping cells —
    // so a spilled page whose cells overlapped was refused as fitting no page
    // (measured first on a 48-region production rig: `rect` exit 0, `polygon`
    // `page 1 of the spill holds 25 region(s) that no page fits`). The bound is
    // the texels the cells OWN, which are disjoint. Held on a set that spills —
    // a 250x250 wedge and ten 50x50 tiles at --page-size 256 — under both page
    // edges, with no more pages than `rect`; on two gallery rigs that spill at
    // --page-size 1024 through the CLI, with as many pages as `rect`; and the
    // bound itself: the first polygon page's cells, handed to `freePageSearch`
    // without their shapes (the cell-area bound), find no page.
    const spillParts = [polyPart('wedge250', 250, 250, (x, y) => x + y < 250, 0), ...Array.from({ length: 10 }, (_, i) => polyPart(`spill_${i}`, 50, 50, () => true, i + 1))];
    const spillSkeleton = JSON.stringify({
      skins: [
        {
          name: 'default',
          attachments: Object.fromEntries([
            ['w', { wedge250: { type: 'mesh', uvs: WEDGE, hull: 3, triangles: [0, 1, 2], vertices: WEDGE } }],
            ...Array.from({ length: 10 }, (_, i) => [`s${i}`, { [`spill_${i}`]: {} }]),
          ]),
        },
      ],
    });
    const spillInputs = withFootprints(spillParts, spillSkeleton);
    const spillProbes: string[] = [];
    const spillSaid: string[] = [];
    for (const pageEdges of ['pot', 'free'] as const) {
      const rect = packAtlas(spillInputs, { pageSize: 256, pageEdges });
      let poly: ReturnType<typeof packAtlas> | null = null;
      try {
        poly = packAtlas(spillInputs, { pageSize: 256, pageEdges, shape: 'polygon' });
      } catch (err) {
        spillProbes.push(`${pageEdges}: the polygon pack threw ${(err as Error).message}`);
      }
      if (poly === null) continue;
      if (rect.pages.length < 2) spillProbes.push(`${pageEdges}: the rect pack did not spill (${shapeOfPack(rect)}), so nothing here is a spill`);
      if (poly.pages.length > rect.pages.length) spillProbes.push(`${pageEdges}: polygon wrote ${poly.pages.length} page(s) where rect wrote ${rect.pages.length}`);
      const owned = footprintTexelsWrong(poly.pages.map((pg) => pg.plate), poly.atlasText, spillSkeleton, spillInputs, poly.padding);
      if (owned.wrong.length > 0) spillProbes.push(`${pageEdges}: ${owned.wrong.join('; ')}`);
      spillSaid.push(`${pageEdges}: rect ${shapeOfPack(rect)}, polygon ${shapeOfPack(poly)}`);
      if (pageEdges === 'free') {
        const first = poly.placements.filter((pl) => pl.page === 0);
        const cells = first.map((pl) => ({ w: pl.width + 2 * poly.padding, h: pl.height + 2 * poly.padding }));
        const shapes = first.map((pl) => footprintCell(pl.width, pl.height, poly.padding, spillInputs.find((i) => i.region === pl.region)?.footprint));
        const byOwned = freePageSearch(cells, 256, shapes).page;
        const byCells = freePageSearch(cells, 256).page;
        const cellArea = cells.reduce((n, c) => n + c.w * c.h, 0);
        if (byOwned === null) spillProbes.push('the first polygon page re-searched with its shapes found no page');
        if (cellArea <= 256 * 256) spillProbes.push(`the first polygon page's cells cover ${cellArea} texels, within the page, so a cell-area bound would not have refused it`);
        if (byCells !== null) spillProbes.push(`the first polygon page re-searched by cell area found ${byCells.width}x${byCells.height}, so the plant does not reach the bound`);
        spillSaid.push(`its first page's ${first.length} cells cover ${cellArea} texels of cell over a 256x256 = 65536 page: searched by what they own, ${byOwned === null ? 'none' : `${byOwned.width}x${byOwned.height}`}; by their cells' area (the planted bound), ${byCells === null ? 'no page' : `${byCells.width}x${byCells.height}`}`);
      }
    }
    for (const name of ['look', 'portrait']) {
      const counts = (['rect', 'polygon'] as const).map((shape) => {
        const run = runCli([
          'build', '--rig', join(ROOT, 'gallery', name, 'rig.json'), '--motion', join(ROOT, 'gallery', name, 'motion.json'),
          '--out', join(polyDir, `spill-${name}-${shape}`), '--pack', '--page-size', '1024', '--page-edges', 'free', '--pack-shape', shape,
        ]);
        if (run.status !== 0) spillProbes.push(`gallery/${name} --pack-shape ${shape} --page-size 1024 exited ${String(run.status)}: ${run.stderr.split('\n')[0]}`);
        return run.stdout.split('\n').filter((line) => line.includes('  pack: ')).length;
      });
      if (counts[0] < 2) spillProbes.push(`gallery/${name} at --page-size 1024 wrote ${counts[0]} rect page(s), so it does not spill`);
      if (counts[1] > counts[0]) spillProbes.push(`gallery/${name}: polygon wrote ${counts[1]} page(s) where rect wrote ${counts[0]}`);
      spillSaid.push(`gallery/${name} at --page-size 1024: ${counts[0]} rect page(s), ${counts[1]} polygon page(s)`);
    }
    const spillHeld = spillProbes.length === 0;
    say(
      'PK86_A_POLYGON_PACK_THAT_SPILLS_WRITES_NO_MORE_PAGES_THAN_RECT',
      spillHeld,
      probeDetail(spillHeld, spillProbes, spillSaid.join('; ')),
      'issue #1099: a production rig of 48 regions spilled under `rect` and was refused under `polygon` — the area ' +
        'bound of the `free` search assumed cells never overlap, which is the one assumption the mode removes',
    );

    // --- PK87..PK91: the gate reads footprints (issue #1099, A49) -----------
    //
    // A49 replaced A06's tiling clause: two regions on one page are refused
    // where their rectangles overlap AND what they draw does — a mesh's hull,
    // every other region's rectangle. These hold it over real art: the gallery,
    // built the way rig-parts' `check` stage builds a demo, the plant a
    // polygon pack must never pass, the pack it must pass, the plant a rect
    // pack must not pass, and the gate's footprints held to the packer's.
    const FOOTPRINT_RULE = 'A49_PACKED_FOOTPRINTS_DO_NOT_OVERLAP';
    const galleryRoot = resolve(ROOT, 'gallery');
    const galleryNames = existsSync(galleryRoot) ? galleryExampleNames(galleryRoot) : [];
    const galleryOpts = (name: string, outDir: string): Options => ({ rigPath: join(galleryRoot, name, 'rig.json'), motionPath: join(galleryRoot, name, 'motion.json'), outDir });
    /** A gallery rig compiled and packed in process, its pages on disk, and the document `build` writes beside that pack. */
    const galleryPack = (name: string, shape: 'rect' | 'polygon') => {
      const dir = mkdtempSync(join(harnessTemp(), `rigc-a49-${name}-${shape}-`));
      const result = compile(galleryOpts(name, dir));
      const pack = packAtlas(withFootprints(packInputsOf(result.images), result.skeletonText), { pageEdges: 'free', shape });
      for (const page of pack.pages) page.plate.writePng(join(dir, page.name));
      return { name, dir, result, pack, modelText: modelDocument(result.model, result.skeletonText, pack.atlasText) };
    };
    type GalleryPack = ReturnType<typeof galleryPack>;
    const gateOn = (g: GalleryPack, atlasText: string, profile: ValidateProfile, twin?: ModelTwin): ReturnType<typeof validate> =>
      validate({ skeletonText: g.result.skeletonText, atlasText, atlasDir: g.dir, declaredDurations: g.result.declaredDurations, rig: g.result.rig, modelText: g.modelText, profile }, twin);
    /** The model side over the same edit: the document's pages spelled from the edited atlas, as `ATLAS_EDIT_TWIN` forges them. */
    const modelOn = (g: GalleryPack, atlasText: string, profile: ValidateProfile): ModelReport => {
      const doc = JSON.parse(g.modelText) as Record<string, unknown>;
      doc.pages = pagesOfAtlas(atlasText);
      return validateModel({ modelText: `${JSON.stringify(doc, null, 2)}\n`, atlasDir: g.dir, profile });
    };
    const a49Lines = (report: { failures: Array<{ assertion: string; detail: string }> }): string[] => report.failures.filter((f) => f.assertion === FOOTPRINT_RULE).map((f) => f.detail);
    const galleryProbes = galleryNames.length === 0 ? [`no gallery rig under ${galleryRoot}, so nothing here measured real art`] : [];

    // PK86: the route rig-parts' `check` stage runs — every gallery rig built
    // `--pack --page-edges free --pack-shape polygon` through the CLI, under both
    // profiles — exits 0, with A49 measured (PASS) under `rig-play` and out of
    // profile under `spine`. The case is only worth something because some of
    // those pages overlap two rectangles: `nod` and `squash` do, and under A06's
    // clause they failed `spine-html` by name.
    const routeRows = galleryNames.flatMap((name) =>
      VALIDATE_PROFILES.map((profile) => {
        const out = mkdtempSync(join(harnessTemp(), `rigc-a49-route-${name}-`));
        const run = runCli(['build', '--rig', join(galleryRoot, name, 'rig.json'), '--motion', join(galleryRoot, name, 'motion.json'), '--out', out, '--profile', profile, '--pack', '--page-edges', 'free', '--pack-shape', 'polygon']);
        const lines = run.stdout.split('\n');
        const rows = lines.filter((line) => line.includes(FOOTPRINT_RULE)).map((line) => line.trim());
        const summaries = lines.filter((line) => /^ {2}\.\. {4}\d+ assertions: /.test(line)).map((line) => line.trim());
        const reading = run.status === 0 ? packedFootprintFindings(readFileSync(join(out, 'skeleton.atlas'), 'utf8'), readFileSync(join(out, 'skeleton.json'), 'utf8'), DEFAULT_PADDING) : null;
        return { name, profile, run, rows, summaries, overlapping: reading?.rectanglesOverlapping ?? 0 };
      }),
    );
    const routeProbes = [
      ...galleryProbes,
      ...routeRows.flatMap((r) => {
        const packed = r.rows[r.rows.length - 1] ?? '(no A49 row)';
        const want = r.profile === 'rig-play' ? `PASS  ${FOOTPRINT_RULE}` : `PROF  ${FOOTPRINT_RULE}`;
        return [
          ...(r.run.status === 0 ? [] : [`${r.name}/${r.profile} exited ${String(r.run.status)}: ${(r.run.stdout.split('\n').find((l) => l.includes('FAIL')) ?? r.run.stderr.split('\n')[0]).trim()}`]),
          ...(r.run.status !== 0 || (r.rows.length === 2 && packed.startsWith(want)) ? [] : [`${r.name}/${r.profile}: the packed gate's A49 row is ${JSON.stringify(packed)}`]),
        ];
      }),
      ...(routeRows.some((r) => r.profile === 'rig-play' && r.overlapping > 0) ? [] : ['no gallery polygon pack overlaps two rectangles, so the case cannot tell A49 from the clause it replaced']),
    ];
    const routeHeld = routeProbes.length === 0;
    const overlapsSaid = routeRows.filter((r) => r.profile === 'rig-play' && r.overlapping > 0).map((r) => `${r.name} ${r.overlapping}`);
    const nodLine = routeRows.find((r) => r.name === 'nod' && r.profile === 'rig-play')?.summaries.slice(-1)[0] ?? '(no nod row)';
    say(
      'PK87_EVERY_GALLERY_POLYGON_PACK_BUILDS_GREEN_UNDER_BOTH_PROFILES',
      routeHeld,
      probeDetail(
        routeHeld,
        routeProbes,
        `${routeRows.length} build(s) of ${galleryNames.length} gallery rig(s), \`--pack --page-edges free --pack-shape polygon\` under ${VALIDATE_PROFILES.join(' and ')}: ` +
          `every one exit 0, A49 PASS on each packed gate under rig-play and PROF under spine; rectangle pairs overlapping on ${overlapsSaid.join(', ') || 'none'}; ` +
          `nod under rig-play: ${nodLine}`,
      ),
      'issue #1099: the polygon pack is the mode\'s whole point, and the rectangle clause it replaced refused it by ' +
        'name under the renderer\'s profile — so the route a consumer gates a demo on has to come back green, on the ' +
        'pages where rectangles overlap and footprints do not',
    );

    // PK87: the plant a polygon pack must never pass — on `nod`'s polygon pack,
    // the smallest other region moved so its rectangle is centred on the centroid
    // of a mesh's first triangle, read off the file. No measured literal: the
    // mesh, the triangle, the region and the page are found, not written down.
    // Red by name on both suppliers under `rig-play`, the same line on each;
    // and under `spine` the rule is out of profile and the build is green.
    const hullProbes2: string[] = [...galleryProbes];
    let plantSaid = '(no plant)';
    if (galleryNames.includes('nod')) {
      const nod = galleryPack('nod', 'polygon');
      const parsedNod = parseAtlasText(nod.pack.atlasText);
      const skel = JSON.parse(nod.result.skeletonText) as { skins: Array<{ attachments: Record<string, Record<string, Record<string, unknown>>> }> };
      let host: { region: string; uvs: number[]; triangles: number[] } | null = null;
      for (const skin of skel.skins) {
        for (const table of Object.values(skin.attachments)) {
          for (const [key, att] of Object.entries(table)) {
            if (host !== null || att.type !== 'mesh') continue;
            host = { region: typeof att.path === 'string' ? att.path : typeof att.name === 'string' ? att.name : key, uvs: att.uvs as number[], triangles: att.triangles as number[] };
          }
        }
      }
      const hostRegion = host === null ? undefined : parsedNod.regions.find((r) => r.name.trim() === host?.region);
      const page = parsedNod.pages.find((p) => p.regions.some((r) => r === hostRegion));
      const visitor = page?.regions.filter((r) => r !== hostRegion).sort((a, b) => a.width * a.height - b.width * b.height)[0];
      if (host === null || hostRegion === undefined || page === undefined || visitor === undefined) hullProbes2.push('nod carries no mesh region with a neighbour on its page, so there is nothing to plant');
      else {
        const [t0, t1, t2] = host.triangles;
        const cx = hostRegion.x + ((host.uvs[2 * t0] + host.uvs[2 * t1] + host.uvs[2 * t2]) / 3) * hostRegion.originalWidth;
        const cy = hostRegion.y + ((host.uvs[2 * t0 + 1] + host.uvs[2 * t1 + 1] + host.uvs[2 * t2 + 1]) / 3) * hostRegion.originalHeight;
        const vx = Math.max(0, Math.min(page.width - visitor.width, Math.round(cx - visitor.width / 2)));
        const vy = Math.max(0, Math.min(page.height - visitor.height, Math.round(cy - visitor.height / 2)));
        const planted = withBounds(nod.pack.atlasText, visitor.name.trim(), vx, vy, visitor.width, visitor.height);
        const spineSide = gateOn(nod, planted, 'rig-play', ATLAS_EDIT_TWIN);
        const modelSide = modelOn(nod, planted, 'rig-play');
        const outOfProfile = gateOn(nod, planted, 'spine');
        const spineLines = a49Lines(spineSide);
        const modelLines = a49Lines(modelSide);
        const names = (line: string): boolean => line.includes(`"${host?.region}"`) && line.includes(`"${visitor.name.trim()}"`) && line.includes(`page "${page.name}"`) && line.includes(`the hull of mesh`);
        if (!spineLines.some(names)) hullProbes2.push(`spine-core's side did not name "${visitor.name.trim()}" inside "${host.region}"'s hull: ${JSON.stringify(spineLines.slice(0, 1))}`);
        if (!modelLines.some(names)) hullProbes2.push(`the model side did not name "${visitor.name.trim()}" inside "${host.region}"'s hull: ${JSON.stringify(modelLines.slice(0, 1))}`);
        if (JSON.stringify(spineLines) !== JSON.stringify(modelLines)) hullProbes2.push(`the two suppliers printed different A49 lines: ${JSON.stringify(spineLines)} against ${JSON.stringify(modelLines)}`);
        if (spineSide.failures.some((f) => f.assertion === 'A06_ATLAS_PAGE_SIZE_MATCHES_PNG')) hullProbes2.push('A06 fired on the plant too, so the plant is not about the footprint alone');
        if (outOfProfile.failures.length > 0 || !outOfProfile.profileSkipped.some((p) => p.assertion === FOOTPRINT_RULE)) {
          hullProbes2.push(`under spine the plant came back ${outOfProfile.failures.map((f) => f.assertion).join(', ') || 'with A49 not out of profile'}`);
        }
        plantSaid = `"${visitor.name.trim()}" (${visitor.width}x${visitor.height}) centred at ${vx},${vy} on the centroid of mesh "${host.region}"'s first triangle: ${spineLines[0] ?? 'nothing'}`;
      }
    }
    const hullHeld2 = hullProbes2.length === 0;
    say(
      'PK88_A_REGION_MOVED_INSIDE_A_MESH_HULL_IS_REFUSED_BY_A49_ON_BOTH_SUPPLIERS',
      hullHeld2,
      probeDetail(hullHeld2, hullProbes2, `${plantSaid}; the model side printed the same line; under spine A49 is out of profile and the plant builds green`),
      'issue #1099: the hull is what a mesh samples, so a neighbour inside it is drawn into the mesh — the one ' +
        'overlap the polygon mode must still refuse, by the page and both regions, whichever supplier gates the build',
    );

    // PK88: the pack it must pass, and the reading it must not be. On the
    // gallery's polygon packs whose rectangles overlap outside the hulls, A49
    // passes on both suppliers (the document is the pack's own, so the supplier
    // check compares every line); the same body handed no meshes — every
    // footprint its rectangle, A06's old reading — names every one of those
    // pairs, so the pass is the footprints' and not a rule that measured nothing.
    const passProbes: string[] = [...galleryProbes];
    const passSaid: string[] = [];
    for (const name of galleryNames) {
      const g = galleryPack(name, 'polygon');
      const reading = packedFootprintFindings(g.pack.atlasText, g.result.skeletonText, g.pack.padding);
      if (reading.rectanglesOverlapping === 0) continue;
      const report = gateOn(g, g.pack.atlasText, 'rig-play');
      const runtime = runtimeFacts(g.result.skeletonText, g.pack.atlasText);
      const asRectangles: string[] = [];
      if (runtime !== null) a49PackedFootprintsDoNotOverlap({ fail: (_a, detail) => void asRectangles.push(detail), skip: () => {}, stats: {} }, runtime.atlasRegions, runtime.regionJoins, null);
      if (!report.passed.includes(FOOTPRINT_RULE)) passProbes.push(`${name}: A49 came back ${verdictOf(report, FOOTPRINT_RULE)} on its honest polygon pack`);
      if (asRectangles.length !== reading.rectanglesOverlapping) passProbes.push(`${name}: the rectangle reading named ${asRectangles.length} pair(s), and ${reading.rectanglesOverlapping} rectangle pair(s) overlap`);
      passSaid.push(`${name}: ${reading.rectanglesOverlapping} rectangle pair(s) overlapping, A49 PASS, the rectangle reading names ${asRectangles.length}`);
    }
    if (galleryNames.length > 0 && passSaid.length === 0) passProbes.push('no gallery polygon pack overlaps two rectangles, so nothing here was a pass the old clause refused');
    const passHeld = passProbes.length === 0;
    say(
      'PK89_RECTANGLES_OVERLAPPING_OUTSIDE_THE_HULLS_PASS_A49',
      passHeld,
      probeDetail(passHeld, passProbes, passSaid.join('; ')),
      'issue #1099: that is the mode\'s point — a neighbour in a mesh\'s transparent corner draws nothing the mesh ' +
        'samples — and the counterfactual is what keeps the pass honest: a body that read every footprint as its ' +
        'rectangle would refuse exactly these pairs, so a pass here is a measurement of the hulls',
    );

    // PK89: the plant a rect pack must not pass. On `nod`'s rect pack, the second
    // region a region attachment draws moved onto the first one's corner — two
    // rectangles, each its own footprint — refused by A49 naming both, on both
    // suppliers.
    const rectProbes: string[] = [...galleryProbes];
    let rectSaid = '(no plant)';
    if (galleryNames.includes('nod')) {
      const nodRect = galleryPack('nod', 'rect');
      const facts = runtimeFacts(nodRect.result.skeletonText, nodRect.pack.atlasText);
      const meshes = runtimeRigFacts(nodRect.result.skeletonText, nodRect.pack.atlasText)?.meshes ?? null;
      const whole = facts === null ? [] : regionFootprints(facts.atlasRegions, facts.regionJoins, meshes).filter((f) => f.whole && f.drawn.includes('region attachment'));
      if (whole.length < 2) rectProbes.push(`nod's rect pack has ${whole.length} region(s) a region attachment draws, so two rectangles cannot be planted`);
      else {
        const [first, second] = whole;
        const planted = withBounds(nodRect.pack.atlasText, second.region.name.trim(), first.region.x, first.region.y, second.region.width, second.region.height);
        const spineLines = a49Lines(gateOn(nodRect, planted, 'rig-play', ATLAS_EDIT_TWIN));
        const modelLines = a49Lines(modelOn(nodRect, planted, 'rig-play'));
        const names = (line: string): boolean => line.includes(`"${first.region.name}"`) && line.includes(`"${second.region.name}"`) && line.includes('the two rectangles share');
        if (!spineLines.some(names)) rectProbes.push(`spine-core's side did not name the pair: ${JSON.stringify(spineLines.slice(0, 1))}`);
        if (JSON.stringify(spineLines) !== JSON.stringify(modelLines)) rectProbes.push(`the two suppliers printed different A49 lines: ${JSON.stringify(spineLines)} against ${JSON.stringify(modelLines)}`);
        rectSaid = `"${second.region.name}" moved onto "${first.region.name}"'s corner on nod's rect pack: ${spineLines[0] ?? 'nothing'}`;
      }
    }
    const rectHeld = rectProbes.length === 0;
    say(
      'PK90_TWO_RECTANGLES_OVER_THE_SAME_TEXELS_ON_A_RECT_PACK_ARE_REFUSED_BY_A49',
      rectHeld,
      probeDetail(rectHeld, rectProbes, `${rectSaid}; the model side printed the same line`),
      'issue #1099: a rectangle\'s footprint is the rectangle, so every pair A06\'s tiling clause refused between two ' +
        'region attachments is refused by A49 — the replacement is not a relaxation of the rectangle case',
    );

    // PK90: the gate's footprints are the packer's. Over every gallery rig, the
    // regions the gate reads as hulls (`regionFootprints`, over spine-core's
    // facts) are exactly the regions `packFootprints` hands the packer a polygon
    // for — two readers of one rule, the packer's off `skeleton.json` and the
    // gate's off the loaded skins, held to the same answer.
    const sameProbes: string[] = [...galleryProbes];
    let hullRegions = 0;
    for (const name of galleryNames) {
      const dir = mkdtempSync(join(harnessTemp(), `rigc-a49-same-${name}-`));
      const result = compile(galleryOpts(name, dir));
      const sizes = new Map(result.images.map((img) => [img.region, { width: img.width, height: img.height }]));
      const packer = [...packFootprints(result.skeletonText, (region) => sizes.get(region))].filter(([, f]) => f !== null).map(([region]) => region).sort();
      const facts = runtimeFacts(result.skeletonText, result.atlasText);
      const meshes = runtimeRigFacts(result.skeletonText, result.atlasText)?.meshes ?? null;
      const gate = facts === null ? [] : regionFootprints(facts.atlasRegions, facts.regionJoins, meshes).filter((f) => !f.whole).map((f) => f.region.name).sort();
      hullRegions += gate.length;
      if (JSON.stringify(packer) !== JSON.stringify(gate)) sameProbes.push(`${name}: the packer reads hulls on [${packer.join(', ')}] and the gate on [${gate.join(', ')}]`);
    }
    if (galleryNames.length > 0 && hullRegions === 0) sameProbes.push('no gallery rig carries a mesh region, so the two readings were compared on rectangles alone');
    const sameHeld = sameProbes.length === 0;
    say(
      'PK91_THE_GATE_READS_A_HULL_ON_EXACTLY_THE_REGIONS_THE_PACKER_PACKS_BY_ONE',
      sameHeld,
      probeDetail(sameHeld, sameProbes, `${galleryNames.length} gallery rig(s): ${hullRegions} mesh region(s), each read as a hull by both the packer and the gate, and every other region a rectangle by both`),
      'issue #1099: a packer that placed by a hull the gate read as a rectangle would be refused on its own honest ' +
        'pack, and one the gate read as a hull where the packer kept a rectangle would let a neighbour in unseen',
    );

    // --- PK92..PK95: what the polygon pack costs (issue #1102) -----------------
    // A production rig of 31 meshes packed `polygon` in 1,764 s against `rect`'s
    // 19 s, the same pages. Its silhouette is private; `fixtures/polypack_shapes.ts`
    // generates sets of its size bands and hull-vertex range from a seed. The
    // cost is held as an operation count, not a clock — the tree times nothing
    // in this file (`src/` is clock-free and a timing control would be the one
    // nondeterministic verdict here). The unit is a free-list split: one per
    // cell a rectangle pass places, one per band of every cell a footprint pass
    // places (`PassTally`). Every search a pack runs is rebuilt from the
    // exported search, as PK86 does: the single-page search over every part,
    // and — when the pack spilled — each page's own search over its parts.
    const polyGenDir = join(polyDir, 'polypack');
    const replicaShaped = writePolypackInputs(join(polyGenDir, `seed-${POLYPACK_SEED}`), polypackShapes(POLYPACK_SEED));
    const gainShaped = writePolypackInputs(join(polyGenDir, `seed-${POLYPACK_GAIN_SEED}`), polypackShapes(POLYPACK_GAIN_SEED));
    const inPackOrder = <T extends { region: string; width: number; height: number }>(parts: readonly T[]): T[] =>
      parts.slice().sort((a, b) => Math.max(b.width, b.height) - Math.max(a.width, a.height) || b.width * b.height - a.width * a.height || (a.region < b.region ? -1 : a.region > b.region ? 1 : 0));
    const searchesOf = (inputs: readonly PackInput[], pack: ReturnType<typeof packAtlas>): PackInput[][] =>
      pack.pages.length === 1
        ? [inputs.slice()]
        : [inputs.slice(), ...pack.pages.map((_, i) => inputs.filter((p) => pack.placements.some((pl) => pl.page === i && pl.region === p.region)))];
    type SearchCost = { splits: number; footprintPlaced: number; containmentTests: number; pages: string[] };
    const costOf = (inputs: readonly PackInput[], pack: ReturnType<typeof packAtlas>, shape: 'rect' | 'polygon', options: { stopAtMiss?: boolean; edgeIndex?: boolean; anchors?: FootprintAnchors } = {}): SearchCost => {
      const out: SearchCost = { splits: 0, footprintPlaced: 0, containmentTests: 0, pages: [] };
      for (const set of searchesOf(inputs, pack)) {
        const sorted = inPackOrder(set);
        const cells = sorted.map((p) => ({ w: p.width + 2 * pack.padding, h: p.height + 2 * pack.padding }));
        const shapes = shape === 'polygon' ? sorted.map((p) => footprintCell(p.width, p.height, pack.padding, p.footprint)) : undefined;
        const search = freePageSearch(cells, DEFAULT_PAGE_SIZE, shapes, options);
        out.splits += search.tally.rectPlaced + search.tally.bandSplits;
        out.footprintPlaced += search.tally.footprintPlaced;
        out.containmentTests += search.tally.containmentTests;
        out.pages.push(search.page === null ? 'none' : `${search.page.width}x${search.page.height}@${search.page.rects.map((r) => `${r.x},${r.y}`).join(';')}`);
      }
      return out;
    };
    const genRows = ([['replica-shaped', POLYPACK_SEED, replicaShaped], ['gain-shaped', POLYPACK_GAIN_SEED, gainShaped]] as const).map(([what, seed, inputs]) => {
      const rect = packAtlas(inputs, { pageEdges: 'free' });
      const poly = packAtlas(inputs, { pageEdges: 'free', shape: 'polygon' });
      const again = packAtlas(inputs.slice().reverse(), { pageEdges: 'free', shape: 'polygon' });
      // The owned box's anchor alone — the search before issue #1104, the one
      // the rig this set stands for was packed by (PK97's plant).
      const box = packAtlas(inputs, { pageEdges: 'free', shape: 'polygon', footprintAnchors: 'box' });
      return { what: `${what} set (seed ${seed}, ${inputs.length} meshes)`, inputs, rect, poly, box, same: samePack(poly, again), identical: samePack(rect, box) };
    });

    // PK92: on both generated sets the polygon pack is the rect pack or a
    // smaller one, and deterministic. The replica-shaped set is the shape it
    // stands for under the search the rig was packed by — the owned box's
    // anchor alone, before issue #1104: two pages, the rect pages to the byte,
    // since its largest region's mesh draws a small part of it and that anchor
    // cannot place the region on an empty page (its owned box does not start
    // at its cell's corner). Both sets pack smaller as `polygon` now packs them.
    const genProbes = genRows.flatMap((r) => [
      ...(r.same ? [] : [`${r.what}: the reversed polygon pack DIFFERS`]),
      ...(areaOfPack(r.poly) <= areaOfPack(r.rect) ? [] : [`${r.what}: polygon ${shapeOfPack(r.poly)} is larger than rect ${shapeOfPack(r.rect)}`]),
    ]);
    if (genRows[0].rect.pages.length < 2 || !genRows[0].identical) genProbes.push(`the replica-shaped set did not spill to identical packs under the owned box's anchor alone (rect ${shapeOfPack(genRows[0].rect)}, polygon ${shapeOfPack(genRows[0].box)}), so it is not the shape it stands for`);
    for (const r of genRows) if (areaOfPack(r.poly) >= areaOfPack(r.rect)) genProbes.push(`${r.what} gained nothing (rect ${shapeOfPack(r.rect)}, polygon ${shapeOfPack(r.poly)}), so no footprint pass did work`);
    const genHeld = genProbes.length === 0;
    say(
      'PK92_A_PRODUCTION_SHAPED_SET_PACKS_NO_LARGER_UNDER_POLYGON',
      genHeld,
      probeDetail(
        genHeld,
        genProbes,
        genRows.map((r) => `${r.what}: rect ${shapeOfPack(r.rect)} = ${areaOfPack(r.rect)}, polygon ${shapeOfPack(r.poly)} = ${areaOfPack(r.poly)} (${r.poly.candidate}), the reversed pack identical; the owned box's anchor alone ${shapeOfPack(r.box)} = ${areaOfPack(r.box)}${r.identical ? ', the rect pack to the byte' : ''}`).join('; '),
      ),
      'issue #1102: the set the cost is held on has to be the shape that cost — few regions, a few of them large, a ' +
        'spill — and a pack that moved nothing would hold the cost of a mode doing nothing, so the second set is one it wins on',
    );

    // PK93: the bound, read again for issue #1104. It was ten times rect's
    // splits on a set where every footprint pass was thrown away; with the
    // second anchor the passes place, and `polygon` runs three whole packs
    // (rect, the owned box's anchor, the second anchor) and keeps the smallest.
    // The unit is now every search the pack runs, the spill's assignment pass
    // included (`PackOptions.tally`). The shape that matters is the production
    // rig's — a set that spills under `rect`, where the polygon pack does its
    // work — which this set stands for: measured 13.6x here, and the replica of
    // that rig 14.6–16.4x per rule (so about 18x for the three). Sets that fit
    // one rect page read up to 126x, because rect's one search is cheap there,
    // not because the polygon pack is: the ratio is a ratio to the denominator.
    // 25x sits above the production figures with room and an order of magnitude
    // under the pathology #1102 removed (PK95: about 190x).
    const COST_BOUND = 25;
    const packCost = (inputs: readonly PackInput[], options: Parameters<typeof packAtlas>[1]): { splits: number; tally: PassTally } => {
      const tally = emptyTally();
      packAtlas(inputs.slice(), { ...options, tally });
      return { splits: tally.rectPlaced + tally.bandSplits, tally };
    };
    const rectCost = packCost(replicaShaped, { pageEdges: 'free' });
    const polyCost = packCost(replicaShaped, { pageEdges: 'free', shape: 'polygon' });
    const boundHeld = rectCost.splits > 0 && polyCost.splits <= COST_BOUND * rectCost.splits;
    say(
      'PK93_THE_POLYGON_PACK_OF_A_PRODUCTION_SHAPED_SET_COSTS_WITHIN_TWENTY_FIVE_TIMES_RECT',
      boundHeld,
      `${genRows[0].what}: rect ${rectCost.splits} free-list split(s) over every search its pack ran, polygon ${polyCost.splits} over its three ` +
        `candidate packs (${polyCost.tally.footprintPlaced} cell(s) placed by footprint passes), ${(polyCost.splits / rectCost.splits).toFixed(2)}x; bound ${COST_BOUND}x = ${COST_BOUND * rectCost.splits}`,
      'issue #1102: before it the single-page search ran a full footprint pass at every width although nothing fits, and ' +
        'each one was thrown away — on the rig that was 1,764 s against 19 s; issue #1104: a search that now places costs ' +
        'what placing costs, so the bound is read against the production shape it is for, not the discarded work it was set on',
    );

    // PK94: the savings move no page. On every gallery rig (the seven whose
    // rect bytes `EH06` holds), packed `polygon` on a `free` page, the page and
    // every placement the pack wrote are what the search finds with both savings
    // off — every footprint pass run to its end, every prune scanning the whole
    // free list — and the edge index prunes with fewer containment tests
    // wherever a footprint pass did work. And on the replica-shaped set, whose
    // passes miss, the same with the early stop off.
    const galleryDir = resolve(ROOT, 'gallery');
    const galleryRows = readdirSync(galleryDir)
      .sort()
      .filter((n) => existsSync(join(galleryDir, n, 'rig.json')) && existsSync(join(galleryDir, n, 'motion.json')))
      .map((name) => {
        const result = compile({ rigPath: join(galleryDir, name, 'rig.json'), motionPath: join(galleryDir, name, 'motion.json'), outDir: join(polyGenDir, `gallery-${name}`) });
        const inputs = withFootprints(packInputsOf(result.images), result.skeletonText);
        const pack = packAtlas(inputs, { pageEdges: 'free', shape: 'polygon' });
        // The search of the candidate the pack kept (issue #1104): rect's, or
        // one footprint rule's.
        const kept = pack.candidate === 'rect' ? ('rect' as const) : ('polygon' as const);
        const rule = pack.candidate === 'rect' ? undefined : pack.candidate;
        const on = costOf(inputs, pack, kept, { anchors: rule });
        const off = costOf(inputs, pack, kept, { stopAtMiss: false, edgeIndex: false, anchors: rule });
        const written = `${pack.pages.map((p) => `${p.width}x${p.height}`).join('+')}`;
        return { name, inputs, skeleton: result.skeletonText, pack, on, off, written, meshes: inputs.filter((i) => i.footprint !== undefined).length };
      });
    const replicaBoxOn = costOf(replicaShaped, genRows[0].box, 'polygon', { anchors: 'box' });
    const replicaBoxOff = costOf(replicaShaped, genRows[0].box, 'polygon', { stopAtMiss: false, anchors: 'box' });
    const keepProbes = [
      ...galleryRows.flatMap((r) => [
        ...(r.on.pages.join('|') === r.off.pages.join('|') ? [] : [`gallery/${r.name}: the search with the savings off finds ${r.off.pages.join(' | ')} where the pack's finds ${r.on.pages.join(' | ')}`]),
        ...(r.pack.pages.length === 1 && r.on.pages[0].startsWith(`${r.written}@`) ? [] : [`gallery/${r.name}: the pack wrote ${r.written}, the search finds ${r.on.pages[0]}`]),
        ...(r.off.containmentTests > 0 && r.on.containmentTests >= r.off.containmentTests ? [`gallery/${r.name}: the edge index made ${r.on.containmentTests} containment test(s), the full scan ${r.off.containmentTests}`] : []),
      ]),
      ...(galleryRows.some((r) => r.off.containmentTests > 0) ? [] : ['no gallery rig ran a footprint pass that pruned, so the edge index was never asked']),
      ...(replicaBoxOff.pages.join('|') === replicaBoxOn.pages.join('|') ? [] : [`${genRows[0].what}, the owned box's anchor alone: with the early stop off the searches find ${replicaBoxOff.pages.join(' | ')}`]),
    ];
    const keepHeld = keepProbes.length === 0;
    say(
      'PK94_THE_COST_SAVINGS_MOVE_NO_PAGE_ON_THE_GALLERY_OR_THE_GENERATED_SET',
      keepHeld,
      probeDetail(
        keepHeld,
        keepProbes,
        galleryRows.map((r) => `gallery/${r.name} (${r.meshes} mesh region(s)): ${r.written}, the same with the savings off; containment tests ${r.on.containmentTests} against ${r.off.containmentTests}`).join('; ') +
          `; ${genRows[0].what}, the owned box's anchor alone (every pass missing a cell): the same ${replicaBoxOff.pages.length} search(es) with the early stop off`,
      ),
      'issue #1102: a cost fix is admitted on the argument that no decision changes — the early stop drops only what a ' +
        'page search throws away, the edge index asks the containment test of the only entries that can answer yes — ' +
        'and the argument is held here by the answer it predicts, on every rig whose bytes are already held',
    );

    // PK95: the plant. The replica-shaped set's polygon pack with the early
    // stop off — the code before issue #1102 — makes more free-list splits than
    // the bound allows, so PK93 measures the saving it exists for.
    const replicaOff = packCost(replicaShaped, { pageEdges: 'free', shape: 'polygon', stopAtMiss: false });
    const plantHeld = replicaOff.splits > COST_BOUND * rectCost.splits;
    say(
      'PK95_A_POLYGON_SEARCH_WITHOUT_THE_EARLY_STOP_IS_PAST_THE_BOUND',
      plantHeld,
      `${genRows[0].what}, every footprint pass run to its end: ${replicaOff.splits} free-list split(s) ` +
        `(${replicaOff.tally.footprintPlaced} cell(s) placed by footprint passes) against the bound ${COST_BOUND * rectCost.splits}, ` +
        `${(replicaOff.splits / rectCost.splits).toFixed(1)}x rect`,
      'a bound nobody has seen fail is not a bound: this is the work every width of a search that cannot fit one page ' +
        'did and discarded, measured in the unit PK93 holds',
    );

    // --- PK96..PK99: `polygon` as a choice between whole packs (issue #1104) ---
    // Every set this suite packs, under both page edges: the wedge set, the
    // three fixtures, PK86's spill set at --page-size 256, both generated sets
    // and every gallery rig — each packed `rect`, `polygon` under the owned
    // box's anchor alone (`footprintAnchors: 'box'`, the search before #1104),
    // and `polygon` as it packs.
    const polySkeletonOf = (shapes: ReadonlyArray<{ region: string; width: number; height: number; hull: number[] }>): string =>
      JSON.stringify({
        skins: [
          {
            name: 'default',
            attachments: Object.fromEntries(
              shapes.map((sh) => {
                const uvs = sh.hull.map((v, i) => (i % 2 === 0 ? v / sh.width : v / sh.height));
                return [sh.region, { [sh.region]: { type: 'mesh', uvs, hull: uvs.length / 2, triangles: [], vertices: uvs } }];
              }),
            ),
          },
        ],
      });
    const anchorSets: AnchorSet[] = [
      { name: 'wedge set', inputs: polyInputs, skeleton: honestSkeleton, pageSize: DEFAULT_PAGE_SIZE },
      ...PACK_FIXTURES.map(([name, fixture]) => {
        const result = compile(optsForFixture(fixture));
        return { name, inputs: withFootprints(packInputsOf(result.images), result.skeletonText), skeleton: result.skeletonText, pageSize: DEFAULT_PAGE_SIZE };
      }),
      { name: 'PK86 spill set', inputs: spillInputs, skeleton: spillSkeleton, pageSize: 256 },
      { name: genRows[0].what, inputs: replicaShaped, skeleton: polySkeletonOf(polypackShapes(POLYPACK_SEED)), pageSize: DEFAULT_PAGE_SIZE },
      { name: genRows[1].what, inputs: gainShaped, skeleton: polySkeletonOf(polypackShapes(POLYPACK_GAIN_SEED)), pageSize: DEFAULT_PAGE_SIZE },
      ...galleryRows.map((r) => ({ name: `gallery/${r.name}`, inputs: r.inputs, skeleton: r.skeleton, pageSize: DEFAULT_PAGE_SIZE })),
    ];
    // ⚡ Each (set, page edges) row is `anchorRowOf` over values — the pack of
    // one set reads nothing another row wrote — so the rows run as units
    // (issue #1128): in this process at `--jobs 1`, through `inUnits` above it.
    // They come back in this order either way, and the controls below read only
    // what came back.
    const anchorSpecs = anchorSets.flatMap((set) => (['pot', 'free'] as const).map((pageEdges): AnchorUnitSpec => ({ kind: 'anchor-row', set, pageEdges })));
    const anchorRows = inUnits(anchorSpecs);

    // PK96: Σ page area, over every page a pack writes, is never above `rect`'s
    // nor above the owned box's anchor alone on any set — by construction, since
    // both are candidates of the choice — and is below the latter where #1104
    // says it must be: on the replica-shaped set, whose one-anchor pack is the
    // rect pack. The defect it closes is in the population: seed 1105 under
    // `pot`, where the one-anchor pack wrote 8,388,608 texels against rect's
    // 6,291,456.
    const replicaFree = anchorRows.find((r) => r.name === `${genRows[0].what}/free`);
    const sumProbes = [
      ...anchorRows.flatMap((r) => [
        ...(areaOfPack(r.poly) <= areaOfPack(r.rect) ? [] : [`${r.name}: polygon ${shapeOfPack(r.poly)} = ${areaOfPack(r.poly)} is larger than rect ${shapeOfPack(r.rect)} = ${areaOfPack(r.rect)}`]),
        ...(areaOfPack(r.poly) <= areaOfPack(r.box) ? [] : [`${r.name}: polygon ${shapeOfPack(r.poly)} = ${areaOfPack(r.poly)} is larger than the owned box's anchor alone ${shapeOfPack(r.box)} = ${areaOfPack(r.box)}`]),
      ]),
      ...(replicaFree !== undefined && areaOfPack(replicaFree.poly) < areaOfPack(replicaFree.box) ? [] : [`${genRows[0].what}/free: polygon packed no smaller than the owned box's anchor alone, so the second anchor did no work`]),
    ];
    const sumHeld = sumProbes.length === 0;
    const boxOverRect = anchorRows.filter((r) => areaOfPack(r.box) > areaOfPack(r.rect));
    const keptCount = (name: string): number => anchorRows.filter((r) => r.poly.candidate === name).length;
    say(
      'PK96_A_POLYGON_PACK_IS_NEVER_LARGER_IN_PAGE_AREA_THAN_RECT_OR_ONE_ANCHOR_ON_ANY_SET',
      sumHeld,
      probeDetail(
        sumHeld,
        sumProbes,
        `${anchorRows.length} pack(s) over ${anchorSets.length} set(s) under pot and free: kept rect ${keptCount('rect')}, box ${keptCount('box')}, box-else-cell ${keptCount('box-else-cell')}; ` +
          anchorRows.filter((r) => areaOfPack(r.poly) < areaOfPack(r.box)).map((r) => `${r.name} ${areaOfPack(r.box)} -> ${areaOfPack(r.poly)}`).join(', ') +
          `; the owned box's anchor alone larger than rect on ${boxOverRect.map((r) => `${r.name} (${areaOfPack(r.box)} against ${areaOfPack(r.rect)})`).join(', ') || 'none'}`,
      ),
      'issue #1104: no single greedy rule is never-larger — one more candidate position packed the wedge set 7.2 % ' +
        'larger, and a spill\'s first page choosing differently left seed 1105 under pot on two full pages where rect ' +
        'wrote one and a half — so the mode chooses between whole packs on the figure it exists to lower',
    );

    // PK97: the plant. The second anchor dropped — the owned box's anchor alone
    // — puts the replica-shaped set back on the rect pages to the byte, while
    // `polygon` packs it on fewer pages: the control sees the anchor. And the
    // census `tools/pack_anchor.ts` prints, in the tally it reads: one footprint
    // pass of every cell on an empty page of the maximum size refuses candidates
    // for the page edge alone and misses cells a free rectangle held, with the
    // first anchor; with the second, it misses none.
    const replicaShapes = inPackOrder(replicaShaped).map((p) => footprintCell(p.width, p.height, genRows[0].poly.padding, p.footprint));
    const firstBox = footprintPass(replicaShapes, DEFAULT_PAGE_SIZE, DEFAULT_PAGE_SIZE, 'box');
    const firstTwo = footprintPass(replicaShapes, DEFAULT_PAGE_SIZE, DEFAULT_PAGE_SIZE, 'box-else-cell');
    const insetCells = replicaShapes.filter((c) => c.bbox.x !== 0 || c.bbox.y !== 0).length;
    const plantProbes = [
      ...(genRows[0].identical ? [] : [`with the owned box's anchor alone the set packs ${shapeOfPack(genRows[0].box)}, not the rect pack ${shapeOfPack(genRows[0].rect)}`]),
      ...(genRows[0].poly.pages.length < genRows[0].box.pages.length ? [] : [`polygon packs ${shapeOfPack(genRows[0].poly)}, no fewer pages than the owned box's anchor alone (${shapeOfPack(genRows[0].box)})`]),
      ...(firstBox.tally.boxAnchorRefused > 0 && firstBox.tally.missedByAnchor > 0 ? [] : [`the first anchor's pass refused ${firstBox.tally.boxAnchorRefused} candidate(s) for the page edge and missed ${firstBox.tally.missedByAnchor} cell(s), so the census saw nothing to count`]),
      ...(firstTwo.tally.missedByAnchor === 0 && firstTwo.tally.secondAnchorPlaced > 0 ? [] : [`with the second anchor the pass still missed ${firstTwo.tally.missedByAnchor} cell(s) a free rectangle held, placing ${firstTwo.tally.secondAnchorPlaced} at the second`]),
    ];
    const plantSeen = plantProbes.length === 0;
    say(
      'PK97_DROPPING_THE_SECOND_ANCHOR_PUTS_THE_REPLICA_SHAPED_SET_BACK_ON_THE_RECT_PAGES',
      plantSeen,
      probeDetail(
        plantSeen,
        plantProbes,
        `${genRows[0].what}: the owned box's anchor alone ${shapeOfPack(genRows[0].box)}, the rect pack to the byte; polygon ${shapeOfPack(genRows[0].poly)} (${genRows[0].poly.candidate}). ` +
          `One pass of all ${replicaShapes.length} cells (${insetCells} with an inset owned box) on an empty ${DEFAULT_PAGE_SIZE}x${DEFAULT_PAGE_SIZE} page: the first anchor ` +
          `refuses ${firstBox.tally.boxAnchorRefused} candidate(s) for the page edge alone and misses ${firstBox.tally.missedByAnchor} cell(s); with the second, ` +
          `${firstTwo.tally.missedByAnchor} missed, ${firstTwo.tally.secondAnchorPlaced} placed at the second`,
      ),
      'a fix nobody has seen undone is not held: the replica-shaped set is the production rig\'s shape, and on that ' +
        'rig the owned box\'s anchor gave the rect page to the texel — so taking the second anchor away has to give it back',
    );

    // PK98: every sampled texel its own, on every polygon pack above that kept
    // a footprint candidate — PK79's brute force against the hull loops each
    // set's skeleton states (a skeleton written for the generated sets).
    const texelRows = anchorRows.flatMap((r) => (r.texels === null ? [] : [{ name: r.name, reading: r.texels }]));
    const texelProbes = [
      ...texelRows.flatMap((r) => r.reading.wrong.map((w) => `${r.name}: ${w}`)),
      ...(texelRows.some((r) => r.name === `${genRows[0].what}/free`) ? [] : ['the replica-shaped set\'s free pack kept rect, so its two-anchor page was never read']),
    ];
    const texelHeld = texelProbes.length === 0;
    say(
      'PK98_EVERY_REGION_ON_A_KEPT_FOOTPRINT_PACK_KEEPS_THE_TEXELS_IT_DRAWS',
      texelHeld,
      probeDetail(texelHeld, texelProbes, texelRows.map((r) => `${r.name}: ${r.reading.checked} region(s), ${r.reading.texels} texel(s), each its own`).join('; ')),
      'issue #1104: the second anchor is what puts most of a set inside its largest cell\'s rectangle, where a cell drawn ' +
        'whole later could overwrite an earlier region — PK79\'s check on the packs where that happens, not only on its own sets',
    );

    // PK99: determinism. Every polygon pack above made again, and once more
    // from its parts handed over reversed, byte-identical — over a choice that
    // adds a tie (the earlier candidate wins) and a second anchor's tie-break.
    const detProbes = anchorRows.filter((r) => !r.same).map((r) => `${r.name}: the polygon pack made again or from reversed parts DIFFERS`);
    const detHeld = detProbes.length === 0;
    say(
      'PK99_EVERY_POLYGON_PACK_OF_EVERY_SET_IS_BYTE_IDENTICAL_MADE_AGAIN_OR_FROM_REVERSED_PARTS',
      detHeld,
      probeDetail(detHeld, detProbes, `${anchorRows.length} polygon pack(s), each identical made again and from its parts reversed — atlas text and every page's pixels`),
      'A18 compares two compiles byte for byte; a choice between three whole packs is three chances to depend on input order',
    );

    // PK100: the instrument's reaction to a set the packer refuses (issue
    // #1104, the production run). `tools/pack_anchor.ts` over two region sets
    // at --page-size 256, the second holding one region whose cell does not fit
    // the page: the packer refuses that set by name, and the instrument must
    // print it as a REFUSED row carrying the packer's sentence, measure the
    // other, sum over the measured one saying one was refused, and exit 0; over
    // the refused set alone it exits 2. Planted: the refusal let through — the
    // instrument as it was, where one recipe's refusal escaped `map` and the
    // other thirteen printed nothing.
    const square = (w: number, h: number): number[] => [0, 0, w, 0, w, h, 0, h];
    const goodSet = join(polyDir, 'anchor-good.json');
    const badSet = join(polyDir, 'anchor-bad.json');
    writeFileSync(goodSet, JSON.stringify([{ region: 'a', w: 60, h: 40, hull: [30, 4, 56, 36, 4, 36] }, { region: 'b', w: 30, h: 30, hull: square(30, 30) }]));
    writeFileSync(badSet, JSON.stringify([{ region: 'big', w: 300, h: 300, hull: square(300, 300) }, { region: 'c', w: 20, h: 20, hull: square(20, 20) }]));
    const runAnchor = (sets: string[], work: string, refusals: 'row' | 'throw' = 'row'): { code: number | string; out: string[]; err: string[] } => {
      const out: string[] = [];
      const err: string[] = [];
      try {
        const code = anchorMain([...sets.flatMap((p) => ['--regions', p]), '--page-size', '256', '--work', join(polyDir, work)], (l) => out.push(l), (l) => err.push(l), refusals);
        return { code, out, err };
      } catch (e) {
        return { code: `threw ${(e as Error).constructor.name}: ${(e as Error).message.split('\n')[0]}`, out, err };
      }
    };
    const both = runAnchor([goodSet, badSet], 'anchor-both');
    const badOnly = runAnchor([badSet], 'anchor-bad-only');
    const planted = runAnchor([goodSet, badSet], 'anchor-plant', 'throw');
    const refusedLine = both.out.find((l) => l.startsWith('| regions 2 ') && l.includes('REFUSED:')) ?? null;
    const measuredLine = both.out.find((l) => l.startsWith('| regions 1 ') && !l.includes('REFUSED')) ?? null;
    const sumLine = both.out.find((l) => l.startsWith('| **Σ**')) ?? null;
    const anchorProbes = [
      ...(both.code === 0 ? [] : [`two sets, one refused: exit ${String(both.code)}, not 0`]),
      ...(refusedLine !== null && refusedLine.includes('does not fit a 256x256 page') && refusedLine.includes('"big"') ? [] : [`no REFUSED row carrying the packer's sentence for the set holding "big" (${refusedLine ?? 'none'})`]),
      ...(measuredLine !== null ? [] : ['the set the packer accepts was not measured']),
      ...(sumLine !== null && sumLine.includes('over 1 measured set(s); 1 refused') ? [] : [`the Σ row does not say it is over 1 measured set with 1 refused (${sumLine ?? 'none'})`]),
      ...(badOnly.code === 2 ? [] : [`the refused set alone: exit ${String(badOnly.code)}, not 2`]),
      ...(typeof planted.code === 'string' && planted.code.startsWith('threw CompileError') ? [] : [`the plant (refusal let through) did not throw: ${String(planted.code)}`]),
    ];
    const anchorHeld = anchorProbes.length === 0;
    say(
      'PK100_THE_ANCHOR_INSTRUMENT_PRINTS_A_SET_THE_PACKER_REFUSES_AS_A_REFUSED_ROW_AND_MEASURES_THE_REST',
      anchorHeld,
      probeDetail(
        anchorHeld,
        anchorProbes,
        `two sets at --page-size 256: exit ${String(both.code)}; regions 2 REFUSED: ${((refusedLine ?? '').split('REFUSED: ')[1] ?? '').split(' (/')[0]}; Σ row "${(sumLine ?? '').split('|')[1]?.trim() ?? ''}"; ` +
          `the refused set alone exit ${String(badOnly.code)}; planted (the refusal let through): ${String(planted.code).split(' (/')[0]}`,
      ),
      'issue #1104: an instrument that dies on one refused set measures nothing — the production run lost thirteen ' +
        'recipes to one drawing past the page — and the packer\'s refusal is the reason a reader needs, so it is the row',
    );

    // --- PK101..PK104: `pack_anchor --trace-regions` (issue #1115) -----------
    // The three generated probes, each carrying region attachments over plates
    // whose art is strictly inside the rectangle (a 2-texel transparent margin,
    // fixtures/public.ts's `writePlate`), packed as the instrument packs them:
    // `rect`, `polygon` with meshes only (today), and `polygon` with every
    // region-kind region converted in memory to its traced contour, at
    // tolerance 0 (`lattice`) and at the mesher with tolerance 1 and the contour
    // generator's defaults for the rest.
    const TRACE_TOLERANCE = 1;
    const tightnesses: ReadonlyArray<{ label: string; tightness: Tightness }> = [
      { label: 'traced:0', tightness: { kind: 'lattice' } },
      { label: `traced:t=${TRACE_TOLERANCE}`, tightness: { kind: 'mesher', tolerance: TRACE_TOLERANCE } },
    ];
    const noScales = new Map<string, number>();
    const traceSets = PACK_FIXTURES.map(([name, fixture]) => {
      const result = compile(optsForFixture(fixture));
      return { name, bare: packInputsOf(result.images), inputs: withFootprints(packInputsOf(result.images), result.skeletonText), skeleton: result.skeletonText };
    });
    type TraceRow = { name: string; label: string; pageEdges: 'free' | 'pot'; rect: number; poly: number; traced: number; kept: string; byContour: number; regionKind: number; refused: string };
    const traceRowsOf = (drop: boolean): TraceRow[] =>
      traceSets.flatMap((set) =>
        tightnesses.flatMap(({ label, tightness }) => {
          const tp = tracedPack(set.inputs, set.skeleton, noScales, tightness, DEFAULT_PADDING, DEFAULT_PAGE_SIZE, drop);
          return (['free', 'pot'] as const).map((pageEdges): TraceRow => ({
            name: set.name,
            label,
            pageEdges,
            rect: areaOfPack(packAtlas(set.bare.slice(), { pageEdges })),
            poly: areaOfPack(packAtlas(set.inputs.slice(), { pageEdges, shape: 'polygon' })),
            traced: tp[pageEdges].area,
            kept: tp[pageEdges].kept,
            byContour: tp.byContour,
            regionKind: tp.regionKind,
            refused: Object.entries(tp.refused).map(([why, n]) => `${n} ${why}`).join(', '),
          }));
        }),
      );
    const traceRows = traceRowsOf(false);
    const traceLine = (r: TraceRow): string => `${r.name}/${r.label}/${r.pageEdges}: rect ${r.rect}, polygon ${r.poly}, traced ${r.traced} (${r.kept}), ${r.byContour}/${r.regionKind} by contour${r.refused === '' ? '' : ` (rect: ${r.refused})`}`;
    // The strict-gain sets: tolerance 0 on `articulated`, the mesher on `contained`, both `free` — the probe output this was written against.
    const GAIN_SETS = [`articulated/traced:0/free`, `contained/traced:t=${TRACE_TOLERANCE}/free`];
    const pk101Probes = (rows: readonly TraceRow[]): string[] => [
      ...rows.flatMap((r) => (r.traced <= r.poly ? [] : [`${r.name}/${r.label}/${r.pageEdges}: traced ${r.traced} is larger than the meshes-only polygon pack ${r.poly}`])),
      ...GAIN_SETS.flatMap((key) => {
        const r = rows.find((x) => `${x.name}/${x.label}/${x.pageEdges}` === key);
        if (r === undefined) return [`${key}: not packed`];
        return [
          ...(r.byContour >= 1 ? [] : [`${key}: no region-kind region packed by contour (${r.byContour}/${r.regionKind})`]),
          ...(r.traced < r.rect ? [] : [`${key}: traced ${r.traced} is not below rect ${r.rect} — the contour was read and the pack did not use it`]),
        ];
      }),
    ];
    const pk101 = pk101Probes(traceRows);
    const pk101Held = pk101.length === 0;
    say(
      'PK101_TRACE_REGIONS_PACKS_A_REGION_KIND_REGION_BY_ITS_CONTOUR_BELOW_RECT_AND_NO_LARGER_THAN_MESHES_ONLY',
      pk101Held,
      probeDetail(pk101Held, pk101, `${traceRows.length} pack(s): ${traceRows.filter((r) => r.pageEdges === 'free').map(traceLine).join('; ')}; every pot pack ${traceRows.filter((r) => r.pageEdges === 'pot').every((r) => r.traced === r.rect) ? 'equals rect' : 'differs from rect somewhere'}`),
      'issue #1115: the stage-2 figure is the pack a conversion would write, so a region-kind region has to pack by the ' +
        'contour its art states — and a figure that read the contour and packed the rectangle would print a ceiling\'s worth of nothing',
    );

    // PK102: every region on a traced pack that kept a footprint candidate
    // keeps the texels it draws — PK79's brute force (`footprintTexelsWrong`)
    // over the CONVERTED skeleton, so a converted region is held to its traced
    // polygon's texels. Planted: the same packs read against the skeleton as
    // built, where a region attachment still draws its whole quad — the check
    // has to name a region, which is the measurement that the gain is real
    // overlap and that it is a conversion's to claim, not today's build's.
    const texelReads = traceSets.flatMap((set) =>
      tightnesses.flatMap(({ label, tightness }) => {
        const { parts, traced } = tracedInputs(set.inputs, set.skeleton, noScales, tightness);
        return (['free', 'pot'] as const).flatMap((pageEdges) => {
          const pack = packAtlas(parts.slice(), { pageEdges, shape: 'polygon' });
          if (pack.candidate === 'rect') return [];
          const plates = pack.pages.map((p) => p.plate);
          return [{
            name: `${set.name}/${label}/${pageEdges}`,
            honest: footprintTexelsWrong(plates, pack.atlasText, traced.skeletonText, parts, pack.padding),
            asBuilt: footprintTexelsWrong(plates, pack.atlasText, set.skeleton, parts, pack.padding),
          }];
        });
      }),
    );
    const pk102 = [
      ...texelReads.flatMap((r) => r.honest.wrong.map((w) => `${r.name}: ${w}`)),
      ...(texelReads.length > 0 ? [] : ['no traced pack kept a footprint candidate, so no traced page was read']),
      ...(texelReads.some((r) => r.asBuilt.wrong.length > 0) ? [] : ['read against the skeleton as built, no traced pack named a region — the check cannot see a traced overlap']),
    ];
    const pk102Held = pk102.length === 0;
    say(
      'PK102_EVERY_REGION_ON_A_TRACED_PACK_KEEPS_THE_TEXELS_ITS_TRACED_POLYGON_DRAWS',
      pk102Held,
      probeDetail(
        pk102Held,
        pk102,
        `${texelReads.map((r) => `${r.name}: ${r.honest.checked} region(s), ${r.honest.texels} texel(s), each its own`).join('; ')}; ` +
          `planted (read against the skeleton as built): ${texelReads.filter((r) => r.asBuilt.wrong.length > 0).length} of ${texelReads.length} pack(s) name a region — ${texelReads.flatMap((r) => r.asBuilt.wrong.slice(0, 1).map((w) => `${r.name}: ${w}`)).slice(0, 2).join('; ')}`,
      ),
      'issue #1115: a traced region packs by a polygon smaller than the quad it draws today, so its neighbours may land ' +
        'inside that quad — legal only for the mesh a conversion would write, and only if every texel that mesh samples is its own',
    );

    // PK103: the two tightnesses order — the mesher's footprint holds the
    // lattice outline pushed out by a margin, so on a set where the two differ
    // its Σ must not be below tolerance 0's; where every region's owned set is
    // the same under both, the packs are the same pack. Printed: per set, how
    // many region-kind regions own the same texels under both. Also held: the
    // defaults the instrument restates are the ones `src/compile.ts` states.
    const ownedSame = traceSets.map((set) => {
      const masks = tightnesses.map(({ tightness }) => tracedInputs(set.inputs, set.skeleton, noScales, tightness));
      const regionKind = regionKindRegions(set.skeleton).regions;
      const kinds = set.inputs.filter((p) => regionKind.has(p.region));
      const sameRegions = new Set<string>();
      for (const part of kinds) {
        const cell = (m: { parts: PackInput[] }): Uint8Array => footprintCell(part.width, part.height, DEFAULT_PADDING, m.parts.find((p) => p.region === part.region)?.footprint).mask;
        const a = cell(masks[0]);
        const b = cell(masks[1]);
        if (a.length === b.length && a.every((v, k) => v === b[k])) sameRegions.add(part.region);
      }
      // Where the mesher changes nothing: the set cut down to its region-kind
      // regions that own the same texels under both, packed `free` under each
      // tightness — the same pack, to the texel of page area.
      const subset = (m: { parts: PackInput[] }): PackInput[] => m.parts.filter((p) => sameRegions.has(p.region));
      const subsetAreas = sameRegions.size === 0 ? null : masks.map((m) => areaOfPack(packAtlas(subset(m), { pageEdges: 'free', shape: 'polygon' })));
      return { name: set.name, kinds: kinds.length, same: sameRegions.size, subsetAreas };
    });
    const orderRows = traceSets.flatMap((set) =>
      (['free', 'pot'] as const).map((pageEdges) => {
        const at = (label: string): TraceRow => traceRows.find((r) => r.name === set.name && r.label === label && r.pageEdges === pageEdges) as TraceRow;
        return { key: `${set.name}/${pageEdges}`, zero: at('traced:0').traced, mesher: at(`traced:t=${TRACE_TOLERANCE}`).traced };
      }),
    );
    const ORDER_SET = 'contained/free';
    const ordered = orderRows.find((r) => r.key === ORDER_SET);
    const compileText = readFileSync(join(ROOT, 'src', 'compile.ts'), 'utf8');
    const statedDefaults = /const CONTOUR_DEFAULTS = \{ margin: (\d+(?:\.\d+)?), maxVertices: (\d+), alpha: (\d+) \} as const;/.exec(compileText);
    const pk103 = [
      ...(ordered === undefined ? [`${ORDER_SET}: not packed`] : ordered.mesher > ordered.zero ? [] : [`${ORDER_SET}: the two tightnesses do not differ here (traced:0 ${ordered.zero}, mesher ${ordered.mesher}), or the mesher packs smaller`]),
      ...(ownedSame.some((s) => s.subsetAreas !== null) ? [] : ['no set has a region-kind region owning the same texels under both tightnesses, so the equal half was never packed']),
      ...ownedSame.flatMap((s) => (s.subsetAreas !== null && s.subsetAreas[0] !== s.subsetAreas[1] ? [`${s.name}: its ${s.same} region(s) owning the same texels under both pack to ${s.subsetAreas[0]} and ${s.subsetAreas[1]}`] : [])),
      ...ownedSame.flatMap((s) => (s.same === s.kinds ? orderRows.filter((r) => r.key.startsWith(`${s.name}/`) && r.zero !== r.mesher).map((r) => `${r.key}: every owned set the same under both tightnesses and the packs differ (${r.zero} against ${r.mesher})`) : [])),
      ...(statedDefaults === null
        ? ['src/compile.ts no longer states CONTOUR_DEFAULTS in the form this control reads']
        : Number(statedDefaults[1]) === CONTOUR_GENERATOR_DEFAULTS.margin && Number(statedDefaults[2]) === CONTOUR_GENERATOR_DEFAULTS.maxVertices && Number(statedDefaults[3]) === CONTOUR_GENERATOR_DEFAULTS.alpha
          ? []
          : [`src/compile.ts states margin ${statedDefaults[1]}, maxVertices ${statedDefaults[2]}, alpha ${statedDefaults[3]} and tools/trace_footprint.ts restates ${JSON.stringify(CONTOUR_GENERATOR_DEFAULTS)}`]),
    ];
    const pk103Held = pk103.length === 0;
    say(
      'PK103_THE_MESHER_TIGHTNESS_PACKS_NO_SMALLER_THAN_TOLERANCE_ZERO_WHERE_THEY_DIFFER',
      pk103Held,
      probeDetail(
        pk103Held,
        pk103,
        `${orderRows.map((r) => `${r.key}: traced:0 ${r.zero}, traced:t=${TRACE_TOLERANCE} ${r.mesher}${r.zero === r.mesher ? ' (equal)' : ''}`).join('; ')}; ` +
          `region-kind regions owning the same texels under both, and those alone packed free under each: ${ownedSame.map((s) => `${s.name} ${s.same}/${s.kinds}${s.subsetAreas === null ? '' : ` (${s.subsetAreas.join(' = ')})`}`).join(', ')}; ` +
          `defaults margin ${CONTOUR_GENERATOR_DEFAULTS.margin}, maxVertices ${CONTOUR_GENERATOR_DEFAULTS.maxVertices}, alpha ${CONTOUR_GENERATOR_DEFAULTS.alpha} as src/compile.ts states them`,
      ),
      'issue #1115: tolerance 0 is the polygon no mesher improves on and the mesher\'s is what a conversion emits; a ' +
        'mesher column below the lattice one on a set where they differ would be a reading of something other than the two polygons',
    );

    // PK104: the plant — the contour read and then dropped, every region-kind
    // region packed as its rectangle while the count still says "by contour"
    // (`tracedSet`'s `drop`). PK101's own probes, run on the planted rows,
    // have to name it.
    const plantRows = traceRowsOf(true);
    const plantNamed = pk101Probes(plantRows);
    const plantCaught = plantNamed.some((p) => p.includes('is not below rect'));
    say(
      'PK104_A_TRACE_THAT_PACKS_THE_RECTANGLE_AFTER_ALL_IS_NAMED_BY_PK101',
      plantCaught,
      `planted (contour read, rectangle packed): PK101_TRACE_REGIONS_PACKS_A_REGION_KIND_REGION_BY_ITS_CONTOUR_BELOW_RECT_AND_NO_LARGER_THAN_MESHES_ONLY names ${plantNamed.length} probe(s) — ${plantNamed.slice(0, 2).join('; ') || 'none'}; ` +
        `${plantRows.filter((r) => GAIN_SETS.includes(`${r.name}/${r.label}/${r.pageEdges}`)).map(traceLine).join('; ')}`,
      'a gate nobody has seen fail is not a gate: the count of regions packed by contour is the instrument\'s own word, ' +
        'and only the pack can show that the word was kept',
    );

    // PK105 (issue #1128): what crosses the unit boundary. PK96–PK99 read rows
    // that came from `inUnits` — in this process at --jobs 1, from `--unit`
    // processes above it, as JSON both ways. The first four rows (the wedge
    // set and the first fixture, under both page edges) made here and made by
    // two unit processes are the same values, compared by `Object.is` at every
    // leaf, so a `-0` or a `NaN` JSON flattened on the way would be named.
    // Planted: the comparison over a `-0` sent through JSON, which it must see.
    const sameValue = (x: unknown, y: unknown, at: string, out: string[]): void => {
      if (typeof x === 'object' && x !== null && typeof y === 'object' && y !== null) {
        const keys = [...new Set([...Object.keys(x), ...Object.keys(y)])].sort();
        for (const key of keys) sameValue((x as Record<string, unknown>)[key], (y as Record<string, unknown>)[key], `${at}.${key}`, out);
      } else if (!Object.is(x, y)) {
        const spell = (v: unknown): string => (Object.is(v, -0) ? '-0' : String(v));
        out.push(`${at}: ${spell(x)} here, ${spell(y)} from the unit`);
      }
    };
    const crossing = anchorSpecs.slice(0, 4);
    const here = crossing.map((spec) => selftestUnitWork(spec));
    const there = inUnits(crossing, 2);
    const boundary: string[] = [];
    here.forEach((row, k) => sameValue(row, there[k], `row ${row.name}`, boundary));
    const jsonPlant: string[] = [];
    sameValue({ x: -0 }, JSON.parse(JSON.stringify({ x: -0 })) as unknown, 'plant', jsonPlant);
    const crossProbes = [...boundary, ...(jsonPlant.length === 1 ? [] : ['a -0 sent through JSON compared equal, so the comparison cannot see what JSON flattens'])];
    const crossHeld = crossProbes.length === 0;
    const sent = crossing.reduce((n, spec) => n + JSON.stringify(spec).length, 0);
    const back = there.reduce((n, row) => n + JSON.stringify(row).length, 0);
    say(
      'PK105_AN_ANCHOR_ROW_MADE_IN_A_UNIT_PROCESS_IS_THE_ROW_MADE_HERE_TO_EVERY_LEAF',
      crossHeld,
      probeDetail(
        crossHeld,
        crossProbes,
        `${crossing.length} row(s) [${here.map((r) => r.name).join(', ')}] made here and by two \`--unit\` processes: equal at every leaf by Object.is — ` +
          `${sent} character(s) of input crossed as JSON and ${back} came back; the plant (a -0 through JSON) is named: ${jsonPlant[0] ?? 'nothing'}`,
      ),
      'issue #1128: a pack run in another process is the same code over the same values only if the values survive the trip; ' +
        'JSON spells -0 as 0 and NaN as null, and a row that changed on the way would print a verdict about another input',
    );

    // --- PK106..PK107: where a free polygon pack's time goes (issue #1165) ----
    // On production rigs of 90 to 144 parts over two to four pages the pack
    // took 14–107 s against rect's half second. Measured: almost all of it is
    // footprint passes a page search throws away — every width below the
    // page's own runs a pass that places tens of cells and then misses one —
    // and inside those passes nearly all of it was band splits reading the
    // whole free list, which `splitFreeByCell` now parts once per cell so a
    // band reads only the entries near it. The set is `onsetShapes` at the
    // first size at which the sweep of issue #1165 read the pack's median over
    // three seeds past 5 s before that change (45 parts, one page — the mechanism is the single page search's
    // discarded widths, which a spill only repeats per page); the cost is held
    // as a count, not a clock: the free-list entries a band split reads, on
    // average (`PassTally` `entriesRead` over `bandSplits`) — measured 138.3
    // with the partition and 402.4 without, so the bound sits between them.
    const onsetInputs = writePolypackInputs(join(polyGenDir, `onset-${ONSET_SEED}-${ONSET_PARTS}`), onsetShapes(ONSET_SEED, ONSET_PARTS));
    const ONSET_READ_BOUND = 200;
    const onsetCost = (partition: boolean): { tally: PassTally; pack: ReturnType<typeof packAtlas> } => {
      const tally = emptyTally();
      const pack = packAtlas(onsetInputs.slice(), { pageEdges: 'free', shape: 'polygon', tally, partition });
      return { tally, pack };
    };
    const onsetOn = onsetCost(true);
    const onsetOff = onsetCost(false);
    const perSplit = (t: PassTally): number => (t.bandSplits === 0 ? Infinity : t.entriesRead / t.bandSplits);
    const onsetRect = packAtlas(onsetInputs.slice(), { pageEdges: 'free' });
    const onsetProbes = [
      ...(onsetOn.tally.bandSplits > 0 ? [] : ['no footprint pass split a band, so nothing was measured']),
      ...(perSplit(onsetOn.tally) <= ONSET_READ_BOUND ? [] : [`a band split read ${perSplit(onsetOn.tally).toFixed(1)} free-list entries on average, past the bound ${ONSET_READ_BOUND}`]),
      ...(samePack(onsetOn.pack, onsetOff.pack) ? [] : [`the pack with the partition off is ${shapeOfPack(onsetOff.pack)}, with it ${shapeOfPack(onsetOn.pack)}`]),
    ];
    const onsetHeld = onsetProbes.length === 0;
    const onsetLine = (t: PassTally): string =>
      `${t.bandSplits} band split(s) over ${t.footprintPlaced} footprint-placed cell(s) read ${t.entriesRead} free-list entries, ${perSplit(t).toFixed(1)} per split`;
    say(
      'PK106_A_FREE_POLYGON_PACK_OF_A_PRODUCTION_SHAPED_SET_SPLITS_ITS_BANDS_OVER_THE_ENTRIES_NEAR_THEM',
      onsetHeld,
      probeDetail(
        onsetHeld,
        onsetProbes,
        `onset set (seed ${ONSET_SEED}, ${ONSET_PARTS} parts): rect ${shapeOfPack(onsetRect)}, polygon ${shapeOfPack(onsetOn.pack)} (${onsetOn.pack.candidate}); ` +
          `${onsetLine(onsetOn.tally)}, bound ${ONSET_READ_BOUND}; the same pack, byte for byte, with the partition off`,
      ),
      'issue #1165: the consumer waits for this pack in build; the work that was removed is the whole free list read by ' +
        'every band of every cell of every pass a page search throws away, and it is held in the unit that names it',
    );

    // PK107: the plant. The same pack with the partition off — every band split
    // over the whole free list, the code before issue #1165 — reads more
    // entries per split than the bound allows, so PK106 measures the saving it
    // exists for.
    const onsetPlantHeld = perSplit(onsetOff.tally) > ONSET_READ_BOUND;
    say(
      'PK107_A_FREE_POLYGON_PACK_WITHOUT_THE_PARTITION_IS_PAST_THE_BOUND',
      onsetPlantHeld,
      `onset set (seed ${ONSET_SEED}, ${ONSET_PARTS} parts), every band split over the whole free list: ${onsetLine(onsetOff.tally)}, ` +
        `against the bound ${ONSET_READ_BOUND} (${(perSplit(onsetOff.tally) / perSplit(onsetOn.tally)).toFixed(1)}x the pack's own)`,
      'a bound nobody has seen fail is not a bound: this is the work every band of a discarded pass did over the list ' +
        'before the partition, measured in the unit PK106 holds',
    );
  }
  return bad;
}

/** The seed and size of the set `PK106` holds the free polygon pack's cost on — a size past the onset issue #1165 measured. */
const ONSET_SEED = 1166;
const ONSET_PARTS = 45;

/**
 * A seeded set of `parts` regions with the size and hull distribution of the
 * production rigs issue #1165 measured — the set the onset of a free polygon
 * pack's cost was swept on, and `PK106`'s.
 *
 * The bands are fitted to aggregate quantiles of three production rigs (90 to
 * 144 parts, two to four `free` pages at 2048) and carry no region of theirs:
 * the long side log-uniform in 50–600 texels, one part in 25 large (600–1300);
 * the short side 0.2–1 of the long (0.5–1 for a large part); about one part in
 * seven a whole rectangle, the rest a star hull of 4 to 40 vertices covering
 * about a tenth to nine tenths of its rectangle (median about half), its
 * centre off the rectangle's wherever the hull leaves room — so its owned box
 * is often inset from the cell's corner, as on the rigs. Quantiles read off
 * five seeds of 120: long side 51/94/179/358/1254 (min, lower quartile,
 * median, upper quartile, max), hull vertices 4/13/22/31/40, hull over
 * rectangle 0.09/0.25/0.48/0.71/0.92; cell area about 1.7 pages at 90 parts
 * and 3 at 150. A pure function of the seed (mulberry32), so two calls agree
 * to the bit.
 */
function onsetShapes(seed: number, parts: number): Array<{ region: string; width: number; height: number; hull: number[] }> {
  let a = seed >>> 0;
  const random = (): number => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const at2 = (n: number): number => Math.round(n * 100) / 100;
  const shapes: Array<{ region: string; width: number; height: number; hull: number[] }> = [];
  for (let i = 0; i < parts; i++) {
    const large = random() < 0.04;
    const long = large ? Math.round(600 + random() * 700) : Math.round(Math.exp(Math.log(50) + random() * (Math.log(600) - Math.log(50))));
    const short = Math.max(8, Math.round(long * (large ? 0.5 + 0.5 * random() : 0.2 + 0.8 * random())));
    const wide = random() < 0.5;
    const width = wide ? long : short;
    const height = wide ? short : long;
    let hull: number[];
    if (random() < 0.15) {
      hull = [width, height, 0, height, 0, 0, width, 0];
    } else {
      const n = 4 + Math.floor(random() * 37);
      const scale = 0.4 + 0.9 * random();
      const rx = (width / 2) * scale;
      const ry = (height / 2) * scale;
      const cx = width / 2 + (random() - 0.5) * Math.max(0, width - 2 * rx);
      const cy = height / 2 + (random() - 0.5) * Math.max(0, height - 2 * ry);
      const phase = random() * 2 * Math.PI;
      hull = [];
      for (let k = 0; k < n; k++) {
        const angle = phase + (2 * Math.PI * k) / n;
        const f = 0.7 + random() * 0.45;
        hull.push(at2(Math.min(width, Math.max(0, cx + Math.cos(angle) * rx * f))), at2(Math.min(height, Math.max(0, cy + Math.sin(angle) * ry * f))));
      }
    }
    shapes.push({ region: `part_${String(i).padStart(3, '0')}`, width, height, hull });
  }
  return shapes;
}
