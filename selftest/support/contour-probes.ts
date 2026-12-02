import { MeshAttachment } from '@esotericsoftware/spine-core';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { harnessTemp } from './harness-temp.ts';
import type { Options } from './legacy-fixtures.ts';
import { compile, CompileError } from '../../src/compile.ts';
import { type Posable, posableFromText } from '../../src/render.ts';
import type { CompileResult } from '../../src/types.ts';
import { Plate } from '../../tools/plate.ts';

/** The part window every case in this suite traces. */
const CONTOUR_W = 96;
const CONTOUR_H = 64;

/**
 * Where the slot bone sits, away from the origin on both axes.
 *
 * At (0,0) "the window is centred on its slot bone" and "the window is centred
 * on the world origin" are the same measurement, and issue #1's convention is
 * the first of those. A bone off both axes tells them apart.
 */
const CONTOUR_BONE: [number, number] = [20, -10];

/** Tolerance and margin every accepted case uses, so the numbers are comparable. */
const CONTOUR_TOLERANCE = 1.5;
const CONTOUR_MARGIN = 2;

const CONTOUR_MOTION = {
  spec: 'rigc-motion/1',
  archetype: 'contour_probe',
  cut: 'contour_probe',
  easings: {},
  animations: {},
};

/**
 * The blob every case traces: a checkered ellipse with a bite out of one side.
 *
 * Concave on purpose — a convex outline is triangulated correctly by a fan, so an
 * ear-clipper that could only do fans would pass a convex fixture. The bite is
 * what makes at least one corner reflex.
 *
 * Checkered rather than flat for the reason every plate in this repository is:
 * a flat fill makes a wrong uv invisible, and the rest-pose comparison is
 * exactly a claim about uvs.
 */
function contourBlob(x: number, y: number): boolean {
  const inEllipse = Math.hypot((x - 44) / 40, (y - 32) / 28) <= 1;
  const inBite = Math.hypot(x - 92, y - 32) <= 22;
  return inEllipse && !inBite;
}

// ---------------------------------------------------------------------------
// issue #277's fixture: a round part meshed as a fan
// ---------------------------------------------------------------------------
//
// 🚨 The geometry that was green and clipped its own art. A ball meshed as a
// centre vertex plus 8 rim vertices is the obvious topology for a round part you
// want to squash — and putting those 8 on the silhouette is the obvious placement
// for them. Eight rim vertices form an OCTAGON, and an octagon's sides pass
// `R · cos(π/8)` from its centre, so the rim is outside the art along the eight
// spokes and inside it everywhere between them: with the rim exactly on the
// silhouette, `2√2 / π` ≈ 90% of the disc is inside the triangles and the rest —
// including the whole outline — is not drawn on any runtime.
//
// The same art as a `contour` would have been refused by name at 99.5%; authored,
// it built green with 18 assertions running and nothing anywhere saying so. The
// two cases below are that shape and its correction, and what they assert is that
// the REPORT tells them apart.
const FAN_SIZE = 200;
const FAN_ART_R = 80;
/** `96 · cos(π/8) = 88.7 > 80`, the arithmetic `gallery/squash/README.md` records. */
const FAN_RIM_COVERING = 96;

/** A centred disc of radius `r`, sampled at pixel centres — the mesh's convention. */
function discArt(r: number, size: number): (x: number, y: number) => boolean {
  return (x, y) => Math.hypot(x + 0.5 - size / 2, y + 0.5 - size / 2) <= r;
}

/**
 * An authored 8-spoke fan over a `size`x`size` part: a centre vertex, 8 rim
 * vertices at `rim` pixels, and the 8 triangles between them.
 *
 * The two coordinate systems are the ones `gallery/squash`'s ball uses:
 * `vertices` are slot-bone local pixels with y UP, and `uvs` are the part window
 * in 0..1 with y DOWN. Unweighted, so `vertices.length === uvs.length` and the
 * parser reads x/y pairs — nothing here binds a bone, which is what makes the
 * case about geometry rather than about weights.
 */
function fanMeshAttachment(rim: number, size: number): Record<string, unknown> {
  const uvs: number[] = [];
  const vertices: number[] = [];
  const triangles: number[] = [];
  const round = (n: number): number => Math.round(n * 1e6) / 1e6;
  for (let i = 0; i < 8; i++) {
    const angle = (i / 8) * 2 * Math.PI;
    const vx = rim * Math.cos(angle);
    const vy = rim * Math.sin(angle);
    vertices.push(round(vx), round(vy));
    uvs.push(round((size / 2 + vx) / size), round((size / 2 - vy) / size));
    triangles.push(8, i, (i + 1) % 8);
  }
  vertices.push(0, 0);
  uvs.push(0.5, 0.5);
  return {
    type: 'mesh',
    image: 'blob.png',
    uvs,
    vertices,
    triangles,
    hull: 8,
    width: size,
    height: size,
  };
}

function writeContourArt(path: string, art: (x: number, y: number) => boolean, width: number, height: number): void {
  const plate = new Plate(width, height);
  const cell = 6;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!art(x, y)) continue;
      const on = (Math.floor(x / cell) + Math.floor(y / cell)) % 2 === 0;
      plate.set(x, y, on ? [206, 212, 226, 255] : [24, 28, 36, 255]);
    }
  }
  plate.writePng(path);
}

/**
 * A depth sheet for the blob, in the blob's own grid (issue #382).
 *
 * `kind` picks which property of the input is being exercised:
 *
 *   flat    — one level everywhere, fully opaque. Every vertex gets the SAME z,
 *             which is the only shape whose expected value survives bilinear
 *             sampling as exact arithmetic and can therefore be asserted
 *             against a number written here rather than against the sampler.
 *   ramp    — level rises with x, fully opaque. The case that proves z actually
 *             VARIES per vertex, which is the whole feature.
 *   tight   — a ramp cut to the art's own alpha. The hazard: a contour mesh's
 *             vertices are all on the silhouette, pushed out by the margin, so
 *             a sheet cut to the art covers NONE of them.
 *   colour  — not greyscale.
 */
function writeDepthSheet(
  path: string,
  kind: 'flat' | 'ramp' | 'tight' | 'colour' | 'softmask' | 'dome',
  width: number,
  height: number,
  art: (x: number, y: number) => boolean,
  flatLevel = DEPTH_FLAT_LEVEL,
): void {
  const plate = new Plate(width, height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (kind === 'colour') {
        plate.set(x, y, [10, 200, 10, 255]);
        continue;
      }
      // A painted region rather than a threshold: white over the left third,
      // a drawn falloff across the next third, black after that — which is
      // what a person with a brush produces and what a threshold cannot.
      const level =
        kind === 'flat'
          ? flatLevel
          : kind === 'softmask'
            ? Math.round(255 * Math.min(1, Math.max(0, (width * 0.6 - x) / (width * 0.3))))
            : // A dome curves on BOTH axes, which a ramp does not: `TC03` shows
              // that a sheet linear in x cannot fold a `pitch` at all, so the
              // four-ceiling case needs a sheet whose gradient turns.
              kind === 'dome'
              ? Math.round(
                  255 *
                    Math.sqrt(
                      Math.max(0, 1 - (((x + 0.5) / width - 0.5) * 2) ** 2 - (((y + 0.5) / height - 0.5) * 2) ** 2),
                    ),
                )
              : Math.round((x / (width - 1)) * 255);
      const covered = kind === 'tight' ? art(x, y) : true;
      plate.set(x, y, [level, level, level, covered ? 255 : 0]);
    }
  }
  plate.writePng(path);
}

/**
 * The one level a `flat` sheet carries.
 *
 * 51, because 51/255 is 0.2 and 0.2 × 50 is 10 — a chain of exact arithmetic,
 * so DP01 can assert a NUMBER rather than a tolerance and a wrong sampler has
 * nowhere to hide inside rounding.
 */
const DEPTH_FLAT_LEVEL = 51;
/** World units the sheet's full range spans, stated in the spec like a radius. */
const DEPTH_Z_SCALE = 50;

interface ContourBuild {
  dir: string;
  opts: Options;
  artPath: string;
  result: CompileResult;
}

/**
 * One bare rig spec — no manifest — showing `attachment` on a slot whose bone
 * sits at `CONTOUR_BONE`, plus whatever extra bones the generator needs.
 *
 * `invariants.meshSlots` is declared because it has to be: a rig that states no
 * budget has an implicit one of ZERO for rigc's own generators (compile.ts's
 * `budgeted`), so "the rig never asked rigc to build a mesh" is itself a
 * refusal. `CT10` is the case that tests that refusal on purpose, by passing
 * `invariants: null`; every other generator case here declares the budget so
 * that it is testing something else.
 */
function buildContourRig(
  attachment: Record<string, unknown>,
  extra: {
    bones?: Array<Record<string, unknown>>;
    art?: (x: number, y: number) => boolean;
    width?: number;
    height?: number;
    bone?: [number, number];
    invariants?: Record<string, unknown> | null;
    /** Also write a depth sheet beside the art — see `writeDepthSheet`. */
    depth?: { kind: 'flat' | 'ramp' | 'tight' | 'colour' | 'dome'; width?: number; height?: number };
    /**
     * Also write a depth sheet beside the art, one level per TEXEL from a
     * function of its integer coordinates, fully opaque.
     *
     * The turn-ceiling spread cases (`TC04`–`TC06`, issue #412) need sheets
     * `writeDepthSheet`'s five kinds cannot express — a bounded-slope form, the
     * same form with exactly one texel moved, and a staircase placed at a
     * stated number of levels per mesh cell. Their whole point is that the
     * caller fixes every texel, so a named kind here would be a fixture nobody
     * could read the expected answer off.
     */
    depthLevels?: (x: number, y: number) => number;
    /** Also write a soft-region mask beside the art. */
    softmask?: { kind: 'softmask' | 'colour' | 'flat'; level?: number; width?: number; height?: number };
    /** A motion spec other than the empty one, for the cases that key a deform. */
    motion?: Record<string, unknown>;
    /**
     * More slots beside `blob`'s, and the attachments that fill them in the
     * default skin — for the linked-mesh cases, which need a second slot to put
     * a link in and a source for it to name (issue #691). Absent, the rig is the
     * one-slot rig every other case here builds.
     */
    slots?: Array<Record<string, unknown>>;
    attachments?: Record<string, Record<string, unknown>>;
  } = {},
): ContourBuild {
  const dir = mkdtempSync(join(harnessTemp(), 'rigc-contour-'));
  const artPath = join(dir, 'blob.png');
  const art = extra.art ?? contourBlob;
  writeContourArt(artPath, art, extra.width ?? CONTOUR_W, extra.height ?? CONTOUR_H);
  if (extra.depth) {
    writeDepthSheet(
      join(dir, 'blob_depth.png'),
      extra.depth.kind,
      extra.depth.width ?? extra.width ?? CONTOUR_W,
      extra.depth.height ?? extra.height ?? CONTOUR_H,
      art,
    );
  }
  if (extra.depthLevels) {
    const dw = extra.width ?? CONTOUR_W;
    const dh = extra.height ?? CONTOUR_H;
    const plate = new Plate(dw, dh);
    for (let y = 0; y < dh; y++) {
      for (let x = 0; x < dw; x++) {
        const l = extra.depthLevels(x, y);
        plate.set(x, y, [l, l, l, 255]);
      }
    }
    plate.writePng(join(dir, 'blob_depth.png'));
  }
  if (extra.softmask) {
    writeDepthSheet(
      join(dir, 'blob_soft.png'),
      extra.softmask.kind,
      extra.softmask.width ?? extra.width ?? CONTOUR_W,
      extra.softmask.height ?? extra.height ?? CONTOUR_H,
      art,
      extra.softmask.level ?? 0,
    );
  }
  const [bx, by] = extra.bone ?? CONTOUR_BONE;
  const rigPath = join(dir, 'probe.rig.json');
  writeFileSync(
    rigPath,
    `${JSON.stringify(
      {
        spec: 'rigc-rig/1',
        name: 'contour_probe',
        skeleton: { width: 256, height: 256 },
        ...(extra.invariants === null ? {} : { invariants: extra.invariants ?? { meshSlots: 1, meshTriangles: 120 } }),
        bones: [{ name: 'root' }, { name: 'blob', parent: 'root', x: bx, y: by }, ...(extra.bones ?? [])],
        slots: [{ name: 'blob', bone: 'blob', attachment: 'blob' }, ...(extra.slots ?? [])],
        skins: { default: { blob: { blob: attachment }, ...(extra.attachments ?? {}) } },
      },
      null,
      2,
    )}\n`,
  );
  const motionPath = join(dir, 'probe.motion.json');
  writeFileSync(motionPath, `${JSON.stringify(extra.motion ?? CONTOUR_MOTION, null, 2)}\n`);
  const opts: Options = { rigPath, motionPath, outDir: join(dir, 'spine'), imagesDir: dir };
  return { dir, opts, artPath, result: compile(opts) };
}

/** The `contour` generator every accepted case in this suite declares. */
const CONTOUR_ATTACHMENT = {
  type: 'mesh',
  image: 'blob.png',
  generator: { kind: 'contour', tolerance: CONTOUR_TOLERANCE, margin: CONTOUR_MARGIN, maxVertices: 48 },
};

/**
 * A `ring` generator on the same window, for issue #1's placement case.
 *
 * The hull is an invented octagon inside the window, star-shaped about its
 * centre — the two things `buildRingMesh` refuses without. Nothing about it is
 * measured off the blob: the ring's rim sits on the WINDOW edge whatever the
 * hull is, and the window is what this case is about.
 */
const RING_ATTACHMENT = {
  type: 'mesh',
  image: 'blob.png',
  generator: {
    kind: 'ring',
    size: [CONTOUR_W, CONTOUR_H],
    center: [CONTOUR_W / 2, CONTOUR_H / 2],
    inner: 0.45,
    controls: ['blob_ctl'],
    hull: [
      [36, 8],
      [60, 8],
      [88, 24],
      [88, 40],
      [60, 56],
      [36, 56],
      [8, 40],
      [8, 24],
    ],
  },
};

/** The compile message a rig spec was refused with, or null if it went through. */
function contourRefusal(attachment: Record<string, unknown>, extra?: Parameters<typeof buildContourRig>[1]): string | null {
  try {
    buildContourRig(attachment, extra);
    return null;
  } catch (err) {
    return err instanceof CompileError ? err.message : `NOT a CompileError: ${(err as Error).message}`;
  }
}

/** The mesh attachment a build emitted, read back off the artifact through spine-core. */
function loadedContourMesh(build: ContourBuild): { posable: Posable; mesh: MeshAttachment } {
  const posable = posableFromText(build.result.skeletonText, build.result.atlasText, build.opts.outDir);
  const slot = posable.data.findSlot('blob');
  const attachment = slot ? posable.data.findSkin('default')?.getAttachment(slot.index, 'blob') : null;
  if (!(attachment instanceof MeshAttachment)) {
    throw new Error(`the contour build's slot shows ${attachment ? attachment.constructor.name : 'nothing'}`);
  }
  return { posable, mesh: attachment };
}

export {
  CONTOUR_W,
  CONTOUR_H,
  CONTOUR_BONE,
  CONTOUR_TOLERANCE,
  CONTOUR_MARGIN,
  CONTOUR_MOTION,
  contourBlob,
  FAN_SIZE,
  FAN_ART_R,
  FAN_RIM_COVERING,
  discArt,
  fanMeshAttachment,
  writeContourArt,
  writeDepthSheet,
  DEPTH_FLAT_LEVEL,
  DEPTH_Z_SCALE,
  buildContourRig,
  CONTOUR_ATTACHMENT,
  RING_ATTACHMENT,
  contourRefusal,
  loadedContourMesh,
};
export type { ContourBuild };
