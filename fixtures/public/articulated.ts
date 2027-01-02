import { join } from 'node:path';
import { type Fixture, makeDir, octagon, writeJson, writePlate } from './common.ts';

// ---------------------------------------------------------------------------
// articulated_probe — the rig both remaining fixtures compile against
// ---------------------------------------------------------------------------

const ARTICULATED_ANCHORS: Record<string, number[]> = {
  cam: [240, 135],
  stage: [240, 135],
  mass: [233, 175],
  mass_a: [212, 169, 195],
  mass_b: [255, 180, 15],
  axis: [158, 110],
  plunger: [230, 130],
  plunger_tip: [155, 110],
  rim: [158, 110],
  rim_grip_a: [168, 121, 45],
  rim_grip_b: [147, 121, 135],
  rim_grip_c: [147, 100, 225],
  rim_grip_d: [168, 100, 315],
  emitter: [158, 110],
  trail_a: [158, 132],
  trail_b: [158, 154],
  trail_c: [158, 176],
};

/** Screen degrees, y down. The compiler negates it into Spine's y-up CCW. */
const ARTICULATED_AXIS = { deg: 195, unit: [-0.9659, -0.2588] };

/**
 * The bone tree and slot table both articulated fixtures share.
 *
 * ⭐ The axis bone is the point of the whole formation. Its setup rotation
 * carries the direction of travel, so everything under it moves with a
 * translateX and one number re-aims the entire animation at a cut framed from
 * somewhere else. `invariants` is where that fact — and the forbidden parentage,
 * and the bone the mass hangs on — is written down, because the emitted skeleton
 * has nowhere to say any of it.
 */
function writeArticulatedRig(dir: string): string {
  const rigPath = join(dir, 'articulated_probe.rig.json');
  writeJson(rigPath, {
    spec: 'rigc-rig/1',
    name: 'articulated_probe',
    note: 'Synthetic fixture for the selftest. Nothing here is cut-specific: every position comes from the manifest anchors and the direction of travel from its axis angle, which is what lets one rig serve both articulated fixtures.',
    invariants: {
      meshSlots: 3,
      meshTriangles: 80,
      axisBone: 'axis',
      massBone: 'mass',
      detached: [
        {
          bone: 'emitter',
          notUnder: 'plunger',
          why: 'what the emitter releases stays where it was released and takes gravity; parented to the moving part it would be dragged along with every stroke',
        },
      ],
    },
    bones: [
      { name: 'root' },
      { name: 'cam', parent: 'root', from: { anchor: 'cam' } },
      { name: 'stage', parent: 'cam', from: { anchor: 'stage' } },
      { name: 'mass', parent: 'cam', from: { anchor: 'mass' } },
      { name: 'mass_a', parent: 'mass', from: { anchor: 'mass_a', rotation: 'anchor' } },
      { name: 'mass_b', parent: 'mass', from: { anchor: 'mass_b', rotation: 'anchor' } },
      // `color`/`icon` are editor affordances with no rendering effect; they ride
      // here so the round trip sees them copied through rather than dropped.
      { name: 'axis', parent: 'cam', from: { anchor: 'axis', rotation: 'axis' }, color: 'ff3f00ff', icon: 'arrowsB' },
      { name: 'plunger', parent: 'axis', from: { anchor: 'plunger' } },
      { name: 'plunger_tip', parent: 'plunger', from: { anchor: 'plunger_tip' } },
      { name: 'rim', parent: 'axis', from: { anchor: 'rim' } },
      { name: 'rim_grip_a', parent: 'rim', from: { anchor: 'rim_grip_a', rotation: 'anchor' } },
      { name: 'rim_grip_b', parent: 'rim', from: { anchor: 'rim_grip_b', rotation: 'anchor' } },
      { name: 'rim_grip_c', parent: 'rim', from: { anchor: 'rim_grip_c', rotation: 'anchor' } },
      { name: 'rim_grip_d', parent: 'rim', from: { anchor: 'rim_grip_d', rotation: 'anchor' } },
      { name: 'emitter', parent: 'axis', from: { anchor: 'emitter' } },
      { name: 'trail_a', parent: 'emitter', from: { anchor: 'trail_a' } },
      { name: 'trail_b', parent: 'trail_a', from: { anchor: 'trail_b' } },
      { name: 'trail_c', parent: 'trail_b', from: { anchor: 'trail_c' } },
    ],
    // The array order IS the draw order, and `collar` sitting after `plunger` is
    // the adjacency the whole illusion rests on: the moving part has to be hidden
    // where it enters. `near` and `grade` are declared and filled by no fixture,
    // which is legitimate — a slot table fixes where a slot will sit when a cut
    // does carry it.
    slots: [
      { name: 'stage', bone: 'stage' },
      { name: 'mass_pad', bone: 'mass' },
      { name: 'plunger', bone: 'plunger' },
      { name: 'plunger_blur', bone: 'plunger' },
      { name: 'collar', bone: 'rim' },
      { name: 'trail', bone: 'emitter' },
      { name: 'pool', bone: 'rim' },
      { name: 'near', bone: 'mass' },
      { name: 'grade', bone: 'cam' },
    ],
  });
  return rigPath;
}

/**
 * The full articulated cut: two ring meshes, a ribbon on a bone chain, and a
 * measured contact ceiling.
 *
 * 🎯 `contact_depth` is 66 and the deepest key its motion spec asks for is 57, so
 * the smallest whole-pixel edit that crosses the ceiling is +10 — which is what
 * the mutant that drives past it claims, and the claim is only checkable because
 * the gap is stated here.
 */
export function articulatedFixture(): Fixture {
  const dir = makeDir('articulated_probe');
  const rigPath = writeArticulatedRig(dir);

  writePlate(join(dir, 'plates', '00_stage.png'), 480, 270, 'stage', true);
  writePlate(join(dir, 'plates', '04_mass_pad.png'), 130, 90, 'mass pad');
  writePlate(join(dir, 'plates', '01_plunger.png'), 200, 80, 'plunger');
  writePlate(join(dir, 'plates', '01b_plunger_blur.png'), 200, 80, 'blur');
  writePlate(join(dir, 'plates', '02_collar.png'), 105, 105, 'collar');
  writePlate(join(dir, 'plates', '03_trail.png'), 30, 105, 'trail');
  writePlate(join(dir, 'plates', '05_pool.png'), 75, 28, 'pool');

  const manifestPath = join(dir, 'manifest.json');
  writeJson(manifestPath, {
    schema: 'rigc-fixture/articulated/1',
    archetype: 'articulated_probe',
    note: 'Synthetic. Every plate is a generated checkerboard; this fixture proves rig mechanics and nothing about appearance.',
    crop: { x: 0, y: 0, w: 480, h: 270, resample: 'none' },
    base: 'plates/00_stage.png',
    insertion: [158, 110],
    axis: ARTICULATED_AXIS,
    stroke: { amplitude: 30, extension: 190, contact_depth: 66 },
    anchors: ARTICULATED_ANCHORS,
    parts: [
      { slot: 'stage', draw_order: 0, image: 'plates/00_stage.png', offset: [0, 0], size: [480, 270] },
      {
        slot: 'mass_pad',
        draw_order: 1,
        image: 'plates/04_mass_pad.png',
        offset: [168, 130],
        size: [130, 90],
        polygon: octagon(168, 130, 130, 90, 18),
        mesh: {
          kind: 'ring',
          hull: 'polygon',
          center: [233, 175],
          inner: 0.5,
          control_bones: ['mass_a', 'mass_b'],
        },
      },
      { slot: 'plunger', draw_order: 2, image: 'plates/01_plunger.png', offset: [130, 90], size: [200, 80] },
      { slot: 'plunger_blur', draw_order: 3, image: 'plates/01b_plunger_blur.png', offset: [130, 90], size: [200, 80] },
      {
        slot: 'collar',
        draw_order: 4,
        image: 'plates/02_collar.png',
        offset: [105, 58],
        size: [105, 105],
        polygon: octagon(105, 58, 105, 105, 22),
        mesh: {
          kind: 'ring',
          hull: 'polygon',
          center: [158, 110],
          inner: 0.47,
          control_bones: ['rim_grip_a', 'rim_grip_b', 'rim_grip_c', 'rim_grip_d'],
        },
      },
      {
        slot: 'trail',
        draw_order: 5,
        image: 'plates/03_trail.png',
        offset: [143, 110],
        size: [30, 105],
        mesh: { kind: 'ribbon', rows: 8, chain: ['trail_a', 'trail_b', 'trail_c'] },
      },
      { slot: 'pool', draw_order: 6, image: 'plates/05_pool.png', offset: [120, 207], size: [75, 28] },
    ],
  });

  const motionPath = join(dir, 'articulated_probe.motion.json');
  writeJson(motionPath, {
    spec: 'rigc-motion/1',
    archetype: 'articulated_probe',
    cut: 'articulated_probe',
    easings: { drive: [0.4, 0, 0.2, 1] },
    setup: {
      stage: { attachment: '00_stage' },
      mass_pad: { attachment: '04_mass_pad' },
      plunger: { attachment: '01_plunger' },
      plunger_blur: { attachment: null },
      collar: { attachment: '02_collar' },
      trail: { attachment: '03_trail', color: [1, 1, 1, 0] },
      pool: { attachment: null },
    },
    physics: {
      mass_a_settle: { bone: 'mass_a', x: 0.5, y: 0.5, inertia: 0.55, strength: 90, damping: 0.8, mass: 1, mix: 1 },
      rim_a_settle: { bone: 'rim_grip_a', x: 0.4, y: 0.4, inertia: 0.6, strength: 110, damping: 0.75, mass: 1, mix: 1 },
      trail_a_hang: {
        bone: 'trail_a',
        x: 0.8,
        y: 0.8,
        inertia: 0.4,
        strength: 60,
        damping: 0.7,
        mass: 1,
        gravity: 60,
        mix: 1,
      },
    },
    animations: {
      // Keys `cam`, which drives no mesh — see A15. The bones that do (`mass_*`,
      // `rim_grip_*`, `trail_*`) are driven by physics and never by idle keys.
      idle: {
        duration: 2,
        loop: true,
        tracks: [
          {
            bone: 'cam',
            property: 'translate',
            keys: [
              { t: 0, v: [0, 0] },
              { t: 1, v: [0, 1] },
              { t: 2, v: [0, 0] },
            ],
          },
        ],
      },
      advance_slow: {
        duration: 1.2,
        loop: true,
        tracks: [
          {
            bone: 'plunger',
            property: 'translate',
            keys: [
              { t: 0, v: [0, 0] },
              { t: 0.6, v: [57, 0], ease: 'drive' },
              { t: 1.2, v: [0, 0] },
            ],
          },
          {
            // Legal here, and only here: this fixture declares no containment
            // ceiling, so nothing was measured on an undeformed contour for a
            // scale key to invalidate. The same key on the contained fixture is a
            // defect, which is exactly what one of its mutants asserts.
            bone: 'plunger',
            property: 'scale',
            keys: [
              { t: 0, v: [1, 1] },
              { t: 0.2, v: [1.04, 0.97] },
              { t: 0.8, v: [1, 1] },
            ],
          },
        ],
      },
      advance_fast: {
        duration: 0.5,
        loop: true,
        tracks: [
          {
            bone: 'plunger',
            property: 'translate',
            keys: [
              { t: 0, v: [0, 0] },
              { t: 0.25, v: [57, 0], ease: 'drive' },
              { t: 0.5, v: [0, 0] },
            ],
          },
        ],
      },
    },
  });

  return { rig: 'articulated_probe', dir, rigPath, motionPath, manifestPath, outDir: join(dir, 'spine') };
}

/**
 * The same rig, three plates, and the OTHER ceiling.
 *
 * 🎯 `cap_containment_ceiling` is 96 against a deepest key of 54, so +43 is the
 * smallest whole-pixel edit that crosses it and +42 is not. It declares no
 * contact depth at all — two plates cut from one piece of art are adjacent at
 * rest and never "meet" — which is what makes this a fixture rather than a
 * duplicate: on the other two, the containment assertion has nothing to look at.
 *
 * It also renames a slot. The manifest calls the occluding part `shroud` and maps
 * it onto the rig's `collar` with `rig_slot`, so the join that resolves the two
 * gets exercised by something.
 */
export function containedFixture(): Fixture {
  const dir = makeDir('contained_probe');
  const rigPath = writeArticulatedRig(dir);

  writePlate(join(dir, 'plates', '00_stage.png'), 480, 270, 'stage', true);
  writePlate(join(dir, 'plates', '01_plunger.png'), 200, 80, 'plunger');
  writePlate(join(dir, 'plates', '02_shroud.png'), 105, 105, 'shroud');

  const manifestPath = join(dir, 'manifest.json');
  writeJson(manifestPath, {
    schema: 'rigc-fixture/contained/1',
    archetype: 'articulated_probe',
    note: 'Synthetic. Three plates, no meshes, and the containment ceiling the other fixtures do not declare.',
    crop: { x: 0, y: 0, w: 480, h: 270, resample: 'none' },
    base: 'plates/00_stage.png',
    insertion: [158, 110],
    axis: ARTICULATED_AXIS,
    stroke: { amplitude: 28, extension: 190, cap_containment_ceiling: 96 },
    anchors: ARTICULATED_ANCHORS,
    parts: [
      { slot: 'stage', draw_order: 0, image: 'plates/00_stage.png', offset: [0, 0], size: [480, 270] },
      { slot: 'plunger', draw_order: 2, image: 'plates/01_plunger.png', offset: [130, 90], size: [200, 80] },
      {
        slot: 'shroud',
        rig_slot: 'collar',
        draw_order: 4,
        image: 'plates/02_shroud.png',
        offset: [105, 58],
        size: [105, 105],
      },
    ],
  });

  const motionPath = join(dir, 'contained_probe.motion.json');
  writeJson(motionPath, {
    spec: 'rigc-motion/1',
    archetype: 'articulated_probe',
    cut: 'contained_probe',
    easings: { drive: [0.4, 0, 0.2, 1] },
    setup: {
      stage: { attachment: '00_stage' },
      plunger: { attachment: '01_plunger' },
      collar: { attachment: '02_shroud' },
    },
    animations: {
      idle: {
        duration: 2,
        loop: true,
        tracks: [
          {
            bone: 'cam',
            property: 'translate',
            keys: [
              { t: 0, v: [0, 0] },
              { t: 1, v: [0, 1] },
              { t: 2, v: [0, 0] },
            ],
          },
        ],
      },
      advance_slow: {
        duration: 1.2,
        loop: true,
        tracks: [
          {
            bone: 'plunger',
            property: 'translate',
            keys: [
              { t: 0, v: [0, 0] },
              { t: 0.6, v: [54, 0], ease: 'drive' },
              { t: 1.2, v: [0, 0] },
            ],
          },
        ],
      },
      advance_fast: {
        duration: 0.5,
        loop: true,
        tracks: [
          {
            bone: 'plunger',
            property: 'translate',
            keys: [
              { t: 0, v: [0, 0] },
              { t: 0.25, v: [54, 0], ease: 'drive' },
              { t: 0.5, v: [0, 0] },
            ],
          },
        ],
      },
    },
  });

  return { rig: 'articulated_probe', dir, rigPath, motionPath, manifestPath, outDir: join(dir, 'spine') };
}

