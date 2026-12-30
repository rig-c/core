import { writeClipProbe, type ClipProbe } from '../../support/clip-preview-probes.ts';
import { floorProbes } from '../../support/floor-probes.ts';
import { probeDetail } from '../../support/report.ts';
import { sampleSetupPose, framingViewport, unionBounds, renderFrame, BACKGROUND, projector } from '../../../src/render.ts';
import { Skeleton, Physics, ClippingAttachment } from '@esotericsoftware/spine-core';

export function runClipCases(say: (name: string, ok: boolean, detail: string, why: string) => void): ClipProbe[] {
  // --- R13-R15: a clipping attachment masks what it clips (issue #844) ------
  //
  // `piecesOf` skipped a clipping attachment as "draws no pixel", so every slot
  // it clips drew whole: a blink read as irises over closed lids, and `check`
  // blamed the rig for it. Everything below is counted off rendered pixels and
  // the clip's own posed polygon, which spine-core computes — never off the
  // numbers in the fixture table, which only choose a polygon smaller than both
  // parts so each of them has pixels to lose.
  const clipped = writeClipProbe('clipped');
  const bare = writeClipProbe('bare');
  const ended = writeClipProbe('ended');
  const clipBuilds = [clipped, bare, ended].flatMap((probe) =>
    probe.posable === null ? [`the "${probe.variant}" clip fixture did not build: ${probe.buildError}`] : [],
  );

  // R13 — inside the clip, nothing of the clipped slot is drawn outside the polygon.
  const clippedBlock = clipSlotPixels(clipped, 'block');
  const bareBlock = clipSlotPixels(bare, 'block');
  const maskProbes = [
    ...clipBuilds,
    ...(clippedBlock.outside === 0
      ? []
      : [`slot "block" draws ${clippedBlock.outside} px outside the clip polygon with the clip on — the clip was not applied`]),
    ...floorProbes(
      [
        [clippedBlock.inside, 1, `slot "block" draws ${clippedBlock.inside} px inside the polygon with the clip on`],
        [bareBlock.outside, 1, `slot "block" draws ${bareBlock.outside} px outside the polygon with the clip removed`],
      ],
      'so a clip that erased the whole slot, or a fixture whose part never reached past the polygon, would read as a ' +
        'working mask',
    ),
  ];
  const maskHeld = maskProbes.length === 0;
  say(
    'R13_A_CLIP_REMOVES_EVERY_PIXEL_OF_ITS_SLOT_OUTSIDE_THE_POLYGON',
    maskHeld,
    probeDetail(
      maskHeld,
      maskProbes,
      `slot "block" under the clip draws ${clippedBlock.inside} px inside its posed polygon and 0 outside it; the ` +
        `same skeleton with the clip removed draws ${bareBlock.outside} px outside it`,
      (count) => `${count} thing(s) the clip did not do:`,
    ),
    'issue #844: the runtime removes these pixels and the rasteriser drew them, so every figure `check` took over a ' +
      'masked slot was a figure about pixels no player shows — and it was silent',
  );

  // R14 — the clip ends AT its end slot: that slot is clipped, the next one is not.
  const endedMarker = clipSlotPixels(ended, 'marker');
  const bareMarker = clipSlotPixels(bare, 'marker');
  const endedBlock = clipSlotPixels(ended, 'block');
  const endProbes = [
    ...clipBuilds,
    ...(endedMarker.outside === 0
      ? []
      : [`the end slot "marker" draws ${endedMarker.outside} px outside the polygon — the clip ended before it`]),
    ...floorProbes(
      [[bareMarker.outside, 1, `slot "marker" draws ${bareMarker.outside} px outside the polygon with the clip removed`]],
      'so the end slot being clipped would be true of a part the polygon never cut',
    ),
    ...(endedBlock.pixels !== null && endedBlock.pixels.equals(bareBlock.pixels ?? Buffer.alloc(0))
      ? []
      : [
          `slot "block", drawn after the end slot, renders ${endedBlock.pixels === null ? 'nothing' : 'a different frame'} ` +
            `from the same slot with no clip at all (${endedBlock.outside} px outside the polygon against ` +
            `${bareBlock.outside})`,
        ]),
  ];
  const endHeld = endProbes.length === 0;
  say(
    'R14_THE_CLIP_ENDS_AT_ITS_END_SLOT_AND_THE_SLOT_AFTER_IT_IS_DRAWN_WHOLE',
    endHeld,
    probeDetail(
      endHeld,
      endProbes,
      `with the clip ending at "marker", "marker" draws 0 px outside the polygon (${bareMarker.outside} without the ` +
        'clip) and "block", drawn after it, is byte-identical to the frame of a skeleton with no clip',
      (count) => `${count} thing(s) the end slot did wrong:`,
    ),
    'spine-webgl ends a clip with `clipEnd(slot)` AFTER drawing each slot, so the end slot is inside the mask and the ' +
      'one after it is not; a clip that ran on, or stopped one slot short, is the same silence R13 exists for',
  );

  // R15 — the framing box counts what the clip removes.
  const framingOf = (probe: ClipProbe): string =>
    probe.posable === null ? 'none' : JSON.stringify(framingViewport(probe.posable.data, 256));
  const boxOf = (probe: ClipProbe): string =>
    probe.posable === null ? 'none' : JSON.stringify(unionBounds([sampleSetupPose(probe.posable.data)]));
  const framingProbes = [
    ...clipBuilds,
    ...(framingOf(clipped) === framingOf(bare)
      ? []
      : [`the clipped skeleton frames to ${framingOf(clipped)} and the same one unclipped to ${framingOf(bare)}`]),
    // The sensitivity half: the drawn geometry has to shrink, or equal framings
    // would be true of a clip that never cut anything the box could see.
    ...(boxOf(clipped) !== boxOf(bare)
      ? []
      : ['the clipped pieces span the same box as the unclipped ones, so equal framings prove nothing about the clip']),
  ];
  const framingHeld = framingProbes.length === 0;
  say(
    'R15_A_CLIP_MOVES_NO_PIXEL_OF_THE_FRAMING',
    framingHeld,
    probeDetail(
      framingHeld,
      framingProbes,
      `clipped and unclipped skeletons frame to the same viewport ${framingOf(clipped)}, while their drawn pieces ` +
        `span ${boxOf(clipped)} against ${boxOf(bare)}`,
      (count) => `${count} way(s) the clip reached the framing:`,
    ),
    'the viewport is a property of the shot, like the one `--slot`/`--hide` keep: framed on clipped geometry, adding ' +
      'or keying a mask would move every pixel it leaves drawn and strand every frames.json already written for the rig',
  );
  return [clipped, bare, ended];
}

/**
 * One slot of a clip fixture drawn alone at its setup pose, on the whole rig's
 * grid, and its drawn pixels split by the clip's POSED polygon — which spine-core
 * computes off the skeleton, so the split is measured rather than restated from
 * `CLIP_PROBE_POLYGON`. A pixel counts as outside only when its centre is outside
 * the polygon by more than a millionth of a pixel: a centre on the boundary is the
 * rasteriser's fill rule to decide, not a leak.
 */
function clipSlotPixels(probe: ClipProbe, slot: string): { inside: number; outside: number; pixels: Buffer | null } {
  if (probe.posable === null) return { inside: 0, outside: 0, pixels: null };
  const { data, pages } = probe.posable;
  const viewport = framingViewport(data, 256);
  if (viewport === null) return { inside: 0, outside: 0, pixels: null };
  const plate = renderFrame(sampleSetupPose(data, { slots: [slot] })[0], pages, viewport, BACKGROUND);

  const skeleton = new Skeleton(data);
  skeleton.setupPose();
  skeleton.update(0);
  skeleton.updateWorldTransform(Physics.reset);
  const maskSlot = skeleton.findSlot('mask');
  const clip = data.defaultSkin?.getAttachment(data.findSlot('mask')?.index ?? -1, 'mask');
  if (maskSlot === null || !(clip instanceof ClippingAttachment)) return { inside: 0, outside: 0, pixels: null };
  const world = new Array<number>(clip.worldVerticesLength).fill(0);
  clip.computeWorldVertices(skeleton, maskSlot, 0, clip.worldVerticesLength, world, 0, 2);
  const project = projector(viewport);
  const polygon: Array<[number, number]> = [];
  for (let i = 0; i < world.length; i += 2) polygon.push(project(world[i], world[i + 1]));

  const edgeDistance = (px: number, py: number): number => {
    let best = Infinity;
    for (let i = 0; i < polygon.length; i++) {
      const [ax, ay] = polygon[i];
      const [bx, by] = polygon[(i + 1) % polygon.length];
      const t = Math.max(0, Math.min(1, ((px - ax) * (bx - ax) + (py - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2)));
      best = Math.min(best, Math.hypot(px - (ax + t * (bx - ax)), py - (ay + t * (by - ay))));
    }
    return best;
  };
  const contains = (px: number, py: number): boolean => {
    let odd = false;
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
      const [xi, yi] = polygon[i];
      const [xj, yj] = polygon[j];
      if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) odd = !odd;
    }
    return odd;
  };
  let inside = 0;
  let outside = 0;
  for (let y = 0; y < plate.height; y++) {
    for (let x = 0; x < plate.width; x++) {
      const [r, g, b, a] = plate.get(x, y);
      if (r === BACKGROUND[0] && g === BACKGROUND[1] && b === BACKGROUND[2] && a === BACKGROUND[3]) continue;
      if (contains(x + 0.5, y + 0.5) || edgeDistance(x + 0.5, y + 0.5) <= 1e-6) inside++;
      else outside++;
    }
  }
  return { inside, outside, pixels: Buffer.from(plate.data) };
}
