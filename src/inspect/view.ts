import { type Candidate, SHEET_COLUMNS, SHEET_GAP, type Viewport, viewportFor } from '../render_shared.ts';
import {
  DEFAULT_ZOOM_PAD_SHARE,
  DENSITY_RAMP,
  FOLD_COLOUR,
  INSPECT_COLOURS,
  INSPECT_SPEC,
  type InspectCompare,
  InspectError,
  type InspectLegend,
  type InspectPlant,
  type InspectRequest,
  type InspectResult,
  type InspectTexts,
  type LegendTile,
  WEIGHT_FLOOR,
  WEIGHT_RAMP,
  colour,
} from './contract.ts';
import { type Gathered, aboutBuild, gather } from './gather.ts';
import { filterOut, slotsLeftOut } from './selection.ts';
import type { WorldBox } from './zoom.ts';
import { Plate } from '../../tools/plate.ts';
import { drawTile } from './tile.ts';
import { showSpelled } from './query.ts';
import { DEGENERATE_SHARE, FOLDS_READING } from '../folds.ts';

/**
 * The picture and its legend, posed through `candidate`'s chosen poser — the
 * one `render` would pose it with (`throughPoser`), named in the result — and,
 * with `compare`, the same view of a second build beside it on one transform.
 */
export function inspectCandidate(candidate: Candidate, texts: InspectTexts, request: InspectRequest, plant: InspectPlant = {}, compare?: InspectCompare): InspectResult {
  if (request.animation === null && request.times.length > 0) {
    throw new InspectError('--at needs --animation <name>: the setup pose has no time. Without --at the picture is the setup pose');
  }
  if (request.animation !== null && request.times.length === 0) {
    throw new InspectError(`--animation ${request.animation} needs --at <s[,s…]>: the times of it to draw, on the ${request.fps} fps grid render draws it on`);
  }
  if (request.show.includes('weights') !== (request.weightsBone !== undefined)) {
    throw new InspectError('--show weights needs the bone whose weights it paints: weights:<bone>');
  }
  const a = gather('A', candidate, texts, request, plant);
  const builds = [a];
  if (compare !== undefined) builds.push(plant.compareFirstTwice ? { ...a, tag: 'B' } : gather('B', compare.candidate, compare.texts, request, plant));
  const drawn = view(builds, request, plant);
  return { ...drawn, poserNote: a.note, ...(compare === undefined ? {} : { comparePoserNote: builds[1].note }) };
}

function view(builds: readonly Gathered[], request: InspectRequest, plant: InspectPlant): Omit<InspectResult, 'poserNote' | 'comparePoserNote'> {
  const notes: string[] = [];
  const compare = builds.length > 1;
  const weightsBone = plant.weightsOf ?? request.weightsBone;
  if (weightsBone !== undefined) {
    for (const b of builds) {
      if (!b.bones.some((bone) => bone.name === weightsBone)) {
        aboutBuild(b.tag, () => {
          throw new InspectError(`--show weights:${weightsBone}: no bone of that name; the bones are [${b.bones.map((bone) => bone.name).join(', ')}]`);
        });
      }
    }
  }
  const filtered = builds.map((b) => aboutBuild(b.tag, () => filterOut(b.bones, request.boneFilter, plant.ignoreFilter !== true)));
  const slotsOut = builds.map((b) => aboutBuild(b.tag, () => slotsLeftOut(b.slots, request.slotFilter, plant.ignoreSlotFilter !== true)));
  // The world box and its pixels: one for every tile of both builds, so a sheet's tiles and a compare's halves overlay.
  let viewport: Viewport;
  let framing: InspectLegend['framing'];
  if (request.frame.kind === 'viewport') {
    const f = request.frame;
    viewport = viewportFor(f.x, f.y, f.x + f.width, f.y + f.height, request.maxSide);
    framing = { kind: 'viewport' };
  } else if (request.frame.kind === 'zoom') {
    const found = builds.map((b) => b.zoom).filter((z): z is NonNullable<Gathered['zoom']> => z !== null);
    if (found.length === 0) {
      // Only `--zoom folds` finds nothing without having refused already: a bone or slot that names nothing is refused while posing.
      const misses = builds.map((b) => (compare ? `${b.tag === 'A' ? 'the --candidate build' : 'the --compare build'}: ${b.foldsMiss ?? ''}` : (b.foldsMiss ?? '')));
      throw new InspectError(`--zoom ${request.frame.target}: nothing to frame — ${misses.join('; ')}`);
    }
    const [x0, y0, x1, y1] = found.reduce<WorldBox>(
      (u, z) => [Math.min(u[0], z.box[0]), Math.min(u[1], z.box[1]), Math.max(u[2], z.box[2]), Math.max(u[3], z.box[3])],
      [Infinity, Infinity, -Infinity, -Infinity],
    );
    const longer = Math.max(x1 - x0, y1 - y0);
    const pad = request.frame.pad ?? longer * DEFAULT_ZOOM_PAD_SHARE;
    if (longer + 2 * pad === 0) {
      throw new InspectError(
        `--zoom ${JSON.stringify(request.frame.target)}: what it names is one point, (${x0}, ${y0}), at every time of this picture, so ` +
          `the box has no size — state a pad in world units: --zoom ${request.frame.target}:<pad>`,
      );
    }
    viewport = viewportFor(x0 - pad, y0 - pad, x1 + pad, y1 + pad, request.maxSide);
    const first = found[0];
    framing = {
      kind: 'zoom',
      ...(first?.bone === undefined ? {} : { bone: first.bone }),
      ...(first?.slot === undefined ? {} : { slot: first.slot }),
      ...(first?.folds === undefined ? {} : { folds: first.folds }),
      pad,
      padFrom: request.frame.pad === null ? 'default' : 'stated',
    };
  } else {
    const shots = builds.map((b) => b.shot).filter((v): v is Viewport => v !== null);
    if (!compare) {
      viewport = shots[0];
      framing = { kind: 'shot', note: "render's own framing: every animation's posed box at 60 fps, padded — the grid render draws this build on at the same --max" };
    } else {
      viewport = viewportFor(
        Math.min(...shots.map((v) => v.minX)),
        Math.min(...shots.map((v) => v.minY)),
        Math.max(...shots.map((v) => v.maxX)),
        Math.max(...shots.map((v) => v.maxY)),
        request.maxSide,
      );
      framing = {
        kind: 'shot',
        note:
          "the union of render's own framing of each build (every animation's posed box at 60 fps, padded), so both halves share one " +
          "transform — a half is render's frame of its build only where the two boxes agree",
      };
    }
  }
  const { width, height, scale } = viewport;
  const count = builds[0].poses.length;
  const sheet = count > 1;
  // One build: tiles left to right, eight to a row. Two: each time's pair side by side, four pairs to a row.
  const pairs = compare ? Math.min(SHEET_COLUMNS / 2, count) : 0;
  const columns = compare ? pairs * 2 : sheet ? Math.min(SHEET_COLUMNS, count) : 1;
  const rows = compare ? Math.ceil(count / pairs) : Math.ceil(count / columns);
  const gap = sheet || compare ? SHEET_GAP : 0;
  const plate = new Plate(columns * (width + gap) + gap, rows * (height + gap) + gap);
  for (let i = 0; i < plate.data.length; i += 4) plate.data.set(colour('rule'), i);
  const tiles: LegendTile[] = [];
  const weighted = builds.map(() => false);
  let anyMesh = false;
  for (let k = 0; k < count; k++) {
    for (const [bi, build] of builds.entries()) {
      const column = compare ? (k % pairs) * 2 + bi : k % columns;
      const row = compare ? Math.floor(k / pairs) : Math.floor(k / columns);
      const x0 = gap + column * (width + gap);
      const y0 = gap + row * (height + gap);
      const drawnTile = drawTile(build, build.poses[k], filtered[bi], slotsOut[bi], { x0, y0, viewport, sheet, compare, weightsBone, first: k === 0 && bi === 0 }, request, plant, notes);
      if (drawnTile.weighted) weighted[bi] = true;
      if (drawnTile.anyMesh) anyMesh = true;
      for (let y = 0; y < height; y++) plate.data.set(drawnTile.tile.data.subarray(y * width * 4, (y + 1) * width * 4), ((y0 + y) * plate.width + x0) * 4);
      tiles.push(drawnTile.legend);
    }
  }
  // With a slot filter the sentence says the filter is part of why: the same build unfiltered may paint.
  if (weightsBone !== undefined) {
    for (const [bi, b] of builds.entries()) {
      if (!weighted[bi]) notes.push(`weights: bone "${weightsBone}" weights no vertex of any region or mesh${request.slotFilter === undefined ? '' : ' of the slots the filter keeps'} ${compare ? `build ${b.tag} ` : ''}shows here — nothing painted`);
    }
  }
  if ((request.show.includes('mesh') || request.show.includes('hull')) && !anyMesh) notes.push(`mesh/hull: no slot${request.slotFilter === undefined ? '' : ' the filter keeps'} shows a mesh here — nothing drawn for it`);
  const legend: InspectLegend = {
    spec: INSPECT_SPEC,
    poser: builds[0].poser,
    show: showSpelled(request, weightsBone),
    dim: request.dim,
    ...(request.skin === undefined ? {} : { skin: request.skin }),
    animation: request.animation,
    fps: request.fps,
    framing,
    ...(request.boneFilter === undefined
      ? {}
      : { boneFilter: { include: request.boneFilter.include === undefined ? null : [...request.boneFilter.include], exclude: request.boneFilter.exclude === undefined ? null : [...request.boneFilter.exclude] } }),
    ...(request.slotFilter === undefined
      ? {}
      : { slotFilter: { include: request.slotFilter.include === undefined ? null : [...request.slotFilter.include], exclude: request.slotFilter.exclude === undefined ? null : [...request.slotFilter.exclude] } }),
    ...(weightsBone === undefined
      ? {}
      : {
          weights: {
            bone: weightsBone,
            ramp: WEIGHT_RAMP.map((s) => ({ weight: s.weight, rgba: [...s.rgba] })),
            floor: WEIGHT_FLOOR,
            reading:
              "a pixel is painted when its centre lies in a triangle of a region or mesh: the ramp's colour at the barycentric blend of " +
              "the triangle's corners' weights for the bone, each channel rounded, linear between the stops; below floor it is not painted. " +
              "Each vertex's weight is in its tile's meshes[].weights, read off skeleton.json",
          },
        }),
    ...(request.show.includes('density')
      ? {
          density: {
            ramp: DENSITY_RAMP.map((s) => ({ ratio: s.ratio, rgba: [...s.rgba] })),
            scale:
              "log2: a ratio's colour is interpolated in log2(ratio) between the two stops either side, each channel rounded; " +
              `at or below ${DENSITY_RAMP[0].ratio} and at or above ${DENSITY_RAMP[DENSITY_RAMP.length - 1].ratio} it is the end stop's. ` +
              '1, as dense as the figure, is the neutral grey',
            area:
              "a part's area is its posed mesh's own: the sum of its triangles' absolute areas in world units², through the vertices " +
              "the pose carries — not the image's box and not its alpha. A region is two triangles over its quad",
            totals:
              "the figure's are over EVERY slot whose attachment at the pose is a region or mesh — whatever --overlay-slot and " +
              '--hide-overlay-slot keep, whatever its alpha, wherever it lies against the box drawn',
            ratio:
              "a part's triangles per world unit² over the figure's (Σ triangles / Σ area): 2 is twice as dense as the figure, 0.5 " +
              "half. null where a part's posed area is 0, with why",
            reading:
              "each kept part is filled with its ratio's colour — every pixel whose centre lies in one of its triangles — in the " +
              "posed draw order, so where parts overlap the pixel is the part drawn last, as in the art. Each tile's density " +
              "states the figure and every kept part's row, in draw order",
          },
        }
      : {}),
    ...(request.show.includes('folds')
      ? {
          folds: {
            rgba: [...FOLD_COLOUR.rgba],
            meaning: FOLD_COLOUR.meaning,
            degenerateShare: DEGENERATE_SHARE,
            ...FOLDS_READING,
          },
        }
      : {}),
    ...(compare ? { builds: builds.map((b) => ({ build: b.tag, poser: b.poser, skeletonSha256: b.sha })) } : {}),
    coordinates: {
      world: 'spine world: y up, world units',
      image: 'the picture: y down, from its top-left corner; pixel (i, j) covers [i, i+1) x [j, j+1), so a position\'s pixel is its floor',
      toPixel: 'px = x0 + (x - minX) * scale; py = y0 + (maxY - y) * scale — each tile\'s own transform',
      toWorld: 'x = minX + (px - x0) / scale; y = maxY - (py - y0) / scale',
    },
    viewport: { minX: viewport.minX, minY: viewport.minY, maxX: viewport.maxX, maxY: viewport.maxY, scale, width, height },
    size: { width: plate.width, height: plate.height },
    colours: Object.fromEntries(Object.entries(INSPECT_COLOURS).map(([k, v]) => [k, { rgba: [...v.rgba], meaning: v.meaning }])) as InspectLegend['colours'],
    tiles,
  };
  return { plate, legend, notes };
}

/** The legend as its file holds it: two-space JSON and a newline, so two runs over one build are one byte sequence. */
export function legendText(legend: InspectLegend): string {
  return `${JSON.stringify(legend, null, 2)}\n`;
}
