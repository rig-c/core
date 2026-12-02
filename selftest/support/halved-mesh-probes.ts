import { runCli } from './run-cli.ts';

import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { packInputsOf, atlasOnItsFilesOwnGrid } from './atlas-fixture-probes.ts';
import {
  writeContourArt,
  discArt,
  FAN_ART_R,
  FAN_SIZE,
  contourBlob,
  CONTOUR_W,
  CONTOUR_H,
  writeDepthSheet,
  fanMeshAttachment,
  FAN_RIM_COVERING,
  DEPTH_Z_SCALE,
  CONTOUR_ATTACHMENT,
  CONTOUR_TOLERANCE,
  CONTOUR_MARGIN,
  CONTOUR_BONE,
  CONTOUR_MOTION,
} from './contour-probes.ts';
import { harnessTemp } from './harness-temp.ts';
import { packAtlas, DEFAULT_PADDING, parseAtlasText, extractRegion } from '../../src/atlas.ts';
import { compile } from '../../src/compile.ts';
import { readPngInfo } from '../../src/png.ts';
import type { CompileResult } from '../../src/types.ts';
import { Plate, readPlate } from '../../tools/plate.ts';

/**
 * One page of three mesh parts whose figures come off their texels, packed and
 * then written three ways — at the size the atlas declares, at half resolution
 * under the same atlas text, and at half resolution re-declared with the
 * `scale:` header `A06` prints for it.
 *
 * The three parts are the three readers of a lifted part: an authored mesh that
 * names an `image` (its fit is measured against the art), a `grid` with a depth
 * sheet (the sheet's undrawn count reads the part's alpha), and a `contour`
 * (its outline IS the part's alpha). The art is the checkered placeholder shapes
 * the mesh suites already trace — the fan's disc and the contour blob — so no
 * figure here is about how anything looks.
 *
 * Built rather than found for PKR45's reason: every page of the example corpus
 * is the size its atlas says, so the corpus is the negative control and cannot
 * be the subject. The factor comes off the page edges `packAtlas` chose, and a
 * page with an odd edge has no exact half, which is returned as the reason
 * rather than measured around.
 */
interface HalvedMeshPacks {
  dir: string;
  parts: string;
  motionPath: string;
  /**
   * Every part (`all`), the two whose figures are withheld (`measured`), the fan alone, and the contour alone —
   * and three readers of a sheet made at the art's size beside the grid (issue #762): a soft mask (`softened`), a
   * depth sheet cut to the art (`tightSheet`), and a depth sheet at the half page's texel size (`texelSheet`).
   * `coarseTraced` is the contour alone at the tolerance and margin the `scale:` page's texels were traced at
   * before issue #779 — the suite's own two figures over the ratio — so on that page it is applied as exactly the
   * texel figures `traced` is applied as on the half page's texels handed over loose (`halfParts`).
   */
  rigs: {
    all: string;
    measured: string;
    fan: string;
    traced: string;
    coarseTraced: string;
    softened: string;
    tightSheet: string;
    texelSheet: string;
  };
  /** The three `.atlas` files — the declared-size pack, the half-resolution one, and its `scale:` restatement. */
  declared: string;
  half: string;
  honest: string;
  /** The declared-size page doubled texel for texel, under `scale: 2` — a finer grid for the same drawings. */
  twice: string;
  /**
   * Every region lifted off the half-resolution page at the `scale:` atlas's coordinates and written as a loose
   * part: the texels a `scale: 0.5` page measures on, handed over by a route that has no scale to divide by.
   */
  halfParts: string;
  /** The ratio the `honest` pack's header states, which is every other ratio here. */
  ratio: number;
  /** `A06`'s opening clause for each half-resolution page, derived from the atlas text and the file. */
  said: string[];
}

function halvedMeshPacks(): HalvedMeshPacks | string {
  const dir = mkdtempSync(join(harnessTemp(), 'rigc-halved-mesh-'));
  const parts = join(dir, 'parts');
  mkdirSync(parts);
  writeContourArt(join(parts, 'fan.png'), discArt(FAN_ART_R, FAN_SIZE), FAN_SIZE, FAN_SIZE);
  writeContourArt(join(parts, 'blob.png'), contourBlob, CONTOUR_W, CONTOUR_H);
  writeContourArt(join(parts, 'lattice.png'), contourBlob, CONTOUR_W, CONTOUR_H);
  writeDepthSheet(join(parts, 'lattice_depth.png'), 'ramp', CONTOUR_W, CONTOUR_H, contourBlob);
  const ratio = 0.5;
  writeDepthSheet(join(parts, 'lattice_soft.png'), 'softmask', CONTOUR_W, CONTOUR_H, contourBlob);
  writeDepthSheet(join(parts, 'lattice_tight.png'), 'tight', CONTOUR_W, CONTOUR_H, contourBlob);
  writeDepthSheet(join(parts, 'lattice_texels.png'), 'ramp', CONTOUR_W * ratio, CONTOUR_H * ratio, contourBlob);
  const latticeWith = (extra: Record<string, unknown>): Record<string, unknown> => ({
    type: 'mesh',
    image: 'lattice.png',
    generator: { kind: 'grid', cols: 4, rows: 3, ...extra },
  });
  const attachments: Record<string, Record<string, unknown>> = {
    fan: { ...fanMeshAttachment(FAN_RIM_COVERING, FAN_SIZE), image: 'fan.png' },
    lattice: {
      type: 'mesh',
      image: 'lattice.png',
      generator: { kind: 'grid', cols: 4, rows: 3, depth: { image: 'lattice_depth.png', near: 'white', zScale: DEPTH_Z_SCALE } },
    },
    blob: CONTOUR_ATTACHMENT,
  };
  const coarseContour = {
    ...CONTOUR_ATTACHMENT,
    generator: { ...CONTOUR_ATTACHMENT.generator, tolerance: CONTOUR_TOLERANCE / ratio, margin: CONTOUR_MARGIN / ratio },
  };
  const writeRig = (
    file: string,
    slots: readonly string[],
    /** The attachment the rig's one mesh slot carries instead of its default — a lattice's or the contour's. */
    replaced?: Record<string, unknown>,
    extraBones: ReadonlyArray<Record<string, unknown>> = [],
  ): string => {
    const path = join(dir, file);
    writeFileSync(
      path,
      `${JSON.stringify(
        {
          spec: 'rigc-rig/1',
          name: 'contour_probe',
          skeleton: { width: 512, height: 512 },
          invariants: { meshSlots: slots.length, meshTriangles: 200 },
          bones: [
            { name: 'root' },
            ...slots.map((slot, i) => ({ name: slot, parent: 'root', x: CONTOUR_BONE[0] + i * FAN_SIZE, y: CONTOUR_BONE[1] })),
            ...extraBones,
          ],
          slots: slots.map((slot) => ({ name: slot, bone: slot, attachment: slot })),
          skins: {
            default: Object.fromEntries(
              slots.map((slot) => [
                slot,
                { [slot]: (slot === 'lattice' || slot === 'blob') && replaced !== undefined ? replaced : attachments[slot] },
              ]),
            ),
          },
        },
        null,
        2,
      )}\n`,
    );
    return path;
  };
  const rigs = {
    all: writeRig('all.rig.json', ['fan', 'lattice', 'blob']),
    measured: writeRig('measured.rig.json', ['fan', 'lattice']),
    fan: writeRig('fan.rig.json', ['fan']),
    traced: writeRig('traced.rig.json', ['blob']),
    coarseTraced: writeRig('coarse-traced.rig.json', ['blob'], coarseContour),
    softened: writeRig('softened.rig.json', ['lattice'], latticeWith({ soft: { bone: 'wobble', mask: 'lattice_soft.png' } }), [
      { name: 'wobble', parent: 'lattice', x: 0, y: 0 },
    ]),
    tightSheet: writeRig(
      'tight.rig.json',
      ['lattice'],
      latticeWith({ depth: { image: 'lattice_tight.png', near: 'white', zScale: DEPTH_Z_SCALE } }),
    ),
    texelSheet: writeRig(
      'texels.rig.json',
      ['lattice'],
      latticeWith({ depth: { image: 'lattice_texels.png', near: 'white', zScale: DEPTH_Z_SCALE } }),
    ),
  };
  const motionPath = join(dir, 'probe.motion.json');
  writeFileSync(motionPath, `${JSON.stringify(CONTOUR_MOTION, null, 2)}\n`);
  const loose = compile({ rigPath: rigs.all, motionPath, outDir: join(dir, 'loose'), imagesDir: parts });
  const packed = packAtlas(packInputsOf(loose.images), { padding: DEFAULT_PADDING });
  const declaredDir = join(dir, 'declared');
  const halfDir = join(dir, 'half');
  mkdirSync(declaredDir);
  mkdirSync(halfDir);
  const said: string[] = [];
  for (const page of packed.pages) {
    const full = page.plate;
    if (full.width % 2 !== 0 || full.height % 2 !== 0) {
      return `the packer put these parts on a ${full.width}x${full.height} page, which has no exact half`;
    }
    full.writePng(join(declaredDir, page.name));
    const half = new Plate(full.width / 2, full.height / 2);
    for (let y = 0; y < half.height; y++) {
      for (let x = 0; x < half.width; x++) half.set(x, y, full.get(x * 2, y * 2));
    }
    half.writePng(join(halfDir, page.name));
  }
  writeFileSync(join(declaredDir, 'skeleton.atlas'), packed.atlasText);
  writeFileSync(join(halfDir, 'skeleton.atlas'), packed.atlasText);
  writeFileSync(join(halfDir, 'honest.atlas'), atlasOnItsFilesOwnGrid(packed.atlasText, ratio));
  // The same page on a finer grid: every texel doubled, and the header saying so.
  const twiceDir = join(dir, 'twice');
  const halfParts = join(dir, 'half-parts');
  mkdirSync(twiceDir);
  mkdirSync(halfParts);
  const upscale = 1 / ratio;
  for (const page of packed.pages) {
    const full = page.plate;
    const fine = new Plate(full.width * upscale, full.height * upscale);
    for (let y = 0; y < fine.height; y++) {
      for (let x = 0; x < fine.width; x++) fine.set(x, y, full.get(Math.floor(x / upscale), Math.floor(y / upscale)));
    }
    fine.writePng(join(twiceDir, page.name));
  }
  writeFileSync(join(twiceDir, 'skeleton.atlas'), atlasOnItsFilesOwnGrid(packed.atlasText, upscale));
  const honestAtlas = parseAtlasText(readFileSync(join(halfDir, 'honest.atlas'), 'utf8'));
  for (const page of honestAtlas.pages) {
    const texels = readPlate(join(halfDir, page.name));
    for (const region of page.regions) extractRegion(texels, region).writePng(join(halfParts, `${region.name}.png`));
  }
  for (const page of parseAtlasText(packed.atlasText).pages) {
    const file = readPngInfo(join(halfDir, page.name));
    said.push(
      `page "${page.name}" declares ${page.width}x${page.height} and its PNG is ${file.width}x${file.height} — ` +
        `${(file.width / page.width).toFixed(4)} of the declared width and ${(file.height / page.height).toFixed(4)} ` +
        'of the declared height',
    );
  }
  return {
    dir,
    parts,
    motionPath,
    rigs,
    declared: join(declaredDir, 'skeleton.atlas'),
    half: join(halfDir, 'skeleton.atlas'),
    honest: join(halfDir, 'honest.atlas'),
    twice: join(twiceDir, 'skeleton.atlas'),
    halfParts,
    ratio,
    said,
  };
}

/**
 * The fixture's contour-only rig with its generator's fields replaced, written beside the others — so a case can
 * state a `maxVertices` read off a build rather than typed.
 */
function tracedRigWith(packs: HalvedMeshPacks, file: string, generator: Record<string, unknown>): string {
  interface TracedRig {
    skins: { default: { blob: { blob: { generator: Record<string, unknown> } } } };
  }
  const rig = JSON.parse(readFileSync(packs.rigs.traced, 'utf8')) as TracedRig;
  rig.skins.default.blob.blob.generator = { ...rig.skins.default.blob.blob.generator, ...generator };
  const path = join(packs.dir, file);
  writeFileSync(path, `${JSON.stringify(rig, null, 2)}\n`);
  return path;
}

/** Compile one of those rigs against the fixture's parts, loose or through a pack; a refusal comes back as its message. */
function compileHalvedMesh(packs: HalvedMeshPacks, rig: string, images: string, atlasIn: string | null): CompileResult | string {
  try {
    return compile({
      rigPath: rig,
      motionPath: packs.motionPath,
      outDir: join(packs.dir, 'traced-grid'),
      imagesDir: images,
      ...(atlasIn === null ? {} : { atlasInPath: atlasIn }),
    });
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  }
}

export { halvedMeshPacks, tracedRigWith, compileHalvedMesh };
export type { HalvedMeshPacks };

/** `explain` over one of those packs — or over the loose parts, with no pack at all. */
function explainHalvedMesh(packs: HalvedMeshPacks, rig: string, atlasIn: string | null): ReturnType<typeof runCli> {
  return runCli([
    'explain', '--rig', rig, '--motion', packs.motionPath, '--images', packs.parts,
    ...(atlasIn === null ? [] : ['--atlas-in', atlasIn]),
    '--out', join(packs.dir, 'explain'),
  ]);
}

export { explainHalvedMesh };
