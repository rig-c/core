import { join } from 'node:path';
import { type Fixture, makeDir, octagon, writeJson, writePlate } from './common.ts';

// ---------------------------------------------------------------------------
// overlay_probe
// ---------------------------------------------------------------------------

/**
 * A base plate with three overlay slots pinned on top by manifest offsets, one of
 * them promoted to a ring mesh.
 *
 * The shape it stands in for is the commonest one there is: an untouched frame
 * plus small regenerated patches that have to composite back onto it without a
 * findable seam. Everything the overlay assertions look at is here — a slot that
 * fades with an rgba timeline, a slot that swaps attachments, a mesh whose rim is
 * pinned and whose interior is driven by a control bone, and an `idle` that is
 * allowed to key none of it.
 */
export function overlayFixture(): Fixture {
  const dir = makeDir('overlay_probe');
  const crop = 256;

  writePlate(join(dir, 'plates', '00_stage.png'), crop, crop, 'stage', true);
  writePlate(join(dir, 'parts', 'lens_l_shut.png'), 64, 40, 'lens l');
  writePlate(join(dir, 'parts', 'lens_r_shut.png'), 64, 40, 'lens r');
  writePlate(join(dir, 'parts', 'iris_open.png'), 96, 64, 'iris open');
  writePlate(join(dir, 'parts', 'iris_wide.png'), 96, 64, 'iris wide');
  // A numbered image series: four frames one attachment steps through, named
  // the way `Sequence.getPath` asks for them — the stem, then the frame number
  // zero-padded to four digits. The stem sorts after every manifest part in
  // `parts/`, because `CLI87` corrupts the FIRST part there and measures the
  // manifest's `image "parts/…"` refusal — a frame sorting first would answer it
  // with the frame's sentence instead.
  for (let frame = 1; frame <= 4; frame++) {
    writePlate(join(dir, 'parts', `spark_${String(frame).padStart(4, '0')}.png`), 32, 32, `spark ${frame}`);
  }

  const irisWindow = { x: 80, y: 150, w: 96, h: 64 };
  const manifestPath = join(dir, 'manifest.json');
  writeJson(manifestPath, {
    schema: 'rigc-fixture/overlay/1',
    note: 'Synthetic. Every plate is a generated checkerboard; no seam or style claim can come from this cut.',
    crop: { x: 0, y: 0, w: crop, h: crop, resample: 'none' },
    base: 'plates/00_stage.png',
    state_machine: { lens: ['open', 'shut'], iris: ['closed', 'open', 'wide'] },
    parts: [
      { slot: 'stage', draw_order: 0, image: 'plates/00_stage.png', offset: [0, 0] },
      {
        slot: 'lens_l',
        draw_order: 10,
        state_key: 'lens',
        offset: [40, 60],
        size: [64, 40],
        states: { open: null, shut: 'parts/lens_l_shut.png' },
      },
      {
        slot: 'lens_r',
        draw_order: 11,
        state_key: 'lens',
        offset: [150, 60],
        size: [64, 40],
        states: { open: null, shut: 'parts/lens_r_shut.png' },
      },
      {
        slot: 'iris',
        draw_order: 20,
        state_key: 'iris',
        offset: [irisWindow.x, irisWindow.y],
        size: [irisWindow.w, irisWindow.h],
        polygon: octagon(irisWindow.x, irisWindow.y, irisWindow.w, irisWindow.h, 14),
        states: { closed: null, open: 'parts/iris_open.png', wide: 'parts/iris_wide.png' },
        mesh: {
          kind: 'ring',
          hull: 'polygon',
          center: [irisWindow.x + irisWindow.w / 2, irisWindow.y + irisWindow.h / 2],
          inner: 0.45,
          control_bone: 'iris_aperture',
          bias: { axis_deg: 0, ramp: [4, 16] },
        },
      },
    ],
  });

  const rigPath = join(dir, 'overlay_probe.rig.json');
  writeJson(rigPath, {
    spec: 'rigc-rig/1',
    name: 'overlay_probe',
    note: 'Synthetic fixture for the selftest. A handle bone re-seats the whole formation; every other bone sits at its part window centre, and `iris_aperture` is the mesh control bone the manifest names.',
    invariants: { meshSlots: 3, meshTriangles: 80 },
    // Where the rig's OWN skin finds its art — the numbered series below, which
    // no manifest part can state, in the directory the manifest's parts are in.
    images: 'parts',
    bones: [
      { name: 'root' },
      { name: 'panel', parent: 'root', x: 0, y: 0 },
      { name: 'stage', parent: 'panel', from: { slotWindow: 'stage' } },
      { name: 'lens_l', parent: 'panel', from: { slotWindow: 'lens_l' } },
      { name: 'lens_r', parent: 'panel', from: { slotWindow: 'lens_r' } },
      { name: 'iris', parent: 'panel', from: { slotWindow: 'iris' } },
      { name: 'iris_aperture', parent: 'iris', from: { meshCenter: 'iris' } },
    ],
    slots: [
      { name: 'stage', bone: 'stage' },
      { name: 'lens_l', bone: 'lens_l' },
      { name: 'lens_r', bone: 'lens_r' },
      { name: 'iris', bone: 'iris' },
      { name: 'spark', bone: 'panel' },
    ],
    // ⭐ The one slot the RIG fills rather than the manifest, because a
    // `sequence` is a rig-spec construct: a region whose frames are the four
    // `spark_0001`…`spark_0004` plates, stepped by `cycle` below. It is here
    // rather than on a probe of its own so the whole mutant table runs over a
    // skeleton that carries one (issue #729).
    skins: {
      default: { spark: { spark: { path: 'spark_', x: 40, y: 40, sequence: { count: 4, start: 1, digits: 4 } } } },
    },
  });

  const fade = (t: number, a: number, ease?: string): Record<string, unknown> => ({
    t,
    v: [1, 1, 1, a],
    ...(ease ? { ease } : {}),
  });
  const motionPath = join(dir, 'overlay_probe.motion.json');
  writeJson(motionPath, {
    spec: 'rigc-motion/1',
    archetype: 'overlay_probe',
    cut: 'overlay_probe',
    easings: { soft: [0.25, 0, 0.75, 1] },
    groups: { lenses: ['lens_l', 'lens_r'] },
    setup: {
      stage: { attachment: '00_stage' },
      lens_l: { attachment: 'lens_l_shut', color: [1, 1, 1, 0] },
      lens_r: { attachment: 'lens_r_shut', color: [1, 1, 1, 0] },
      iris: { attachment: null },
      spark: { attachment: 'spark' },
    },
    physics: {
      iris_settle: {
        bone: 'iris_aperture',
        x: 0.6,
        y: 0.6,
        inertia: 0.6,
        strength: 100,
        damping: 0.85,
        mass: 1,
        mix: 1,
      },
    },
    animations: {
      // `idle` keys nothing that drives a mesh: that is A15's whole subject, and
      // a fixture whose idle broke the rule could never show the rule holding.
      idle: {
        duration: 2,
        loop: true,
        tracks: [{ slot: 'stage', property: 'rgba', keys: [fade(0, 1), fade(2, 1)] }],
      },
      shut_once: {
        duration: 0.4,
        loop: false,
        tracks: [{ group: 'lenses', property: 'rgba', keys: [fade(0, 0, 'soft'), fade(0.2, 1, 'soft'), fade(0.4, 0)] }],
      },
      shut_auto: {
        duration: 3,
        loop: true,
        tracks: [{ group: 'lenses', property: 'rgba', keys: [fade(0, 0), fade(1.4, 1), fade(1.6, 0), fade(3, 0)] }],
      },
      cycle: {
        duration: 1,
        loop: true,
        tracks: [
          {
            slot: 'iris',
            property: 'attachment',
            keys: [
              { t: 0, v: 'iris_open' },
              { t: 0.5, v: 'iris_wide' },
              { t: 1, v: 'iris_open' },
            ],
          },
        ],
        // The series, looped and then bounced: two modes whose frames differ
        // from the second pass on, so a `pingpong` played as a `loop` shows.
        sequence: [
          {
            slot: 'spark',
            attachment: 'spark',
            keys: [
              { t: 0, mode: 'loop', delay: 0.1 },
              { t: 0.5, mode: 'pingpong', index: 1, delay: 0.1 },
            ],
          },
        ],
      },
    },
  });

  return { rig: 'overlay_probe', dir, rigPath, motionPath, manifestPath, outDir: join(dir, 'spine') };
}

