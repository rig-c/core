import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { writeProbeRig } from './probe-rig.ts';

/** One rig this suite round-trips: its two specs, and where its art comes from. */
interface IngestCandidate {
  name: string;
  rigPath: string;
  motionPath: string;
  manifestPath?: string;
  imagesDir?: string;
  /**
   * The directory a build of this candidate lands inside (`buildRootIn`, issue #1127): a fixture's or a probe's own. Absent
   * for a gallery example, whose art is the checkout's and which no build here writes into.
   */
  home?: string;
}

/**
 * The bones, slots, skins and constraints of the coverage probe.
 *
 * ⭐ It exists because the tree's own rigs do not reach every branch `ingest`
 * has, and a branch no rig reaches is a branch nobody has seen work. Measured
 * before it was written: over the seven gallery examples and the three generated
 * probes, the emitted skeletons carry `region`/`mesh`/`path` attachments,
 * `ik`/`path`/`physics`/`slider` constraints and the `bones`/`slots`/`ik`/`path`/
 * `attachments` timeline groups — and **nothing** with a bounding box, a clipping
 * polygon, a transform constraint, a second skin, a `drawOrder` or an `events`
 * timeline, a `shear` of any axis, or a physics, slider or path-`mix` timeline.
 * This probe carries exactly that remainder, so `IG00` can be a two-sided
 * coverage gate instead of a list somebody keeps by hand.
 *
 * 🚫 Its art is `writeProbeRig`'s two flat colour blocks and no claim about
 * appearance comes from it. Nothing here is measured from anything — the
 * geometry is chosen, and only "it compiles and gates green" is load-bearing.
 */
const INGEST_PROBE_RIG: Record<string, unknown> = {
  name: 'ingest_probe',
  bones: [
    { name: 'root' },
    { name: 'block', parent: 'root', length: 12 },
    { name: 'aim', parent: 'root', x: 20 },
    { name: 'cart', parent: 'root' },
    { name: 'dial', parent: 'root', x: -20 },
    // A `length`, because `wobble` drives `rotate` on it: the solver steps a
    // rotation off the bone's tip, and a length-0 bone has none — A23 refuses
    // that by name since issue #1195, and this probe was the first it refused.
    { name: 'spring', parent: 'block', y: 10, length: 10 },
  ],
  slots: [
    { name: 'block', bone: 'block', attachment: 'block' },
    // The `dark` half of the two-colour tint, and the precondition of the
    // `rgba2` track below: the runtime allocates a slot's dark colour only when
    // its setup pose declares one, so a rig that keys the timeline has to
    // declare it (issue #690).
    { name: 'marker', bone: 'block', attachment: 'marker', dark: '204060' },
    // A slot some skin fills and the setup pose shows nothing in: the `null` the
    // rig spec spells and `ingest` has to read back out of an ABSENT field.
    { name: 'badge', bone: 'root', attachment: null },
    { name: 'box', bone: 'root', attachment: 'box' },
    { name: 'clip', bone: 'root', attachment: 'clip' },
    { name: 'track', bone: 'root', attachment: 'track' },
    // A mesh and a LINK to it, in two slots on two bones (issue #691). The link
    // is the only attachment type whose geometry is not its own, and `IG03` asks
    // whether every word of `INGEST_VOCABULARY` is exercised by a rig somebody
    // builds — so adding `linkedmesh` to the module's list and not to a rig here
    // would move the hole rather than close it. Two slots rather than two skins,
    // because the link then has to STATE `slot`, which is the field a rebuild
    // writing the parser's default instead would lose in silence.
    //
    // The mesh's slot also owns the second `dark`, for the `rgb2` track below
    // (issue #730): `marker`'s tint is keyed by `rgba2`, and one slot keying
    // both would be a channel keyed twice, which the compiler refuses.
    { name: 'panel', bone: 'root', attachment: 'panel', dark: '402010' },
    { name: 'panel_echo', bone: 'aim', attachment: 'panel_echo' },
  ],
  events: { ping: { int: 1 } },
  constraints: [
    {
      name: 'aimer',
      type: 'transform',
      bones: ['block'],
      source: 'aim',
      // Each of the six properties driving itself (issue #765). With no
      // `properties` the parser reads none of the six mixes below and the
      // constraint moves nothing — [measured] this shape, keyed as `move` keys
      // it, poses every bone exactly where no constraint does, and `A48`
      // refuses it by name. Declaring all six is what makes every mix here,
      // and every channel of the `transform` track, data the runtime reads.
      properties: {
        rotate: { to: { rotate: {} } },
        x: { to: { x: {} } },
        y: { to: { y: {} } },
        scaleX: { to: { scaleX: {} } },
        scaleY: { to: { scaleY: {} } },
        shearY: { to: { shearY: {} } },
      },
      rotation: 10,
      mixRotate: 1,
      mixX: 1,
      mixY: 1,
      mixScaleX: 1,
      mixScaleY: 1,
      mixShearY: 1,
    },
    {
      name: 'rail',
      type: 'path',
      bones: ['cart'],
      slot: 'track',
      positionMode: 'percent',
      spacingMode: 'percent',
      rotateMode: 'tangent',
      position: 0,
      spacing: 0,
      mixRotate: 1,
      mixX: 1,
      mixY: 1,
    },
    {
      name: 'knob',
      type: 'slider',
      animation: 'dialled',
      bone: 'dial',
      property: 'rotate',
      from: 0,
      to: 90,
      scale: 0.01,
      max: 90,
      local: true,
      additive: true,
      mix: 1,
    },
  ],
  skins: {
    default: {
      block: { block: { image: 'block.png' } },
      marker: { marker: { image: 'marker.png' } },
      box: { box: { type: 'boundingbox', vertexCount: 4, vertices: [0, 0, 12, 0, 12, 8, 0, 8] } },
      clip: { clip: { type: 'clipping', vertexCount: 4, vertices: [0, 0, 20, 0, 20, 20, 0, 20], end: 'marker' } },
      track: {
        track: { type: 'path', vertexCount: 6, vertices: [0, 0, 10, 10, 20, 10, 30, 0, 40, -10, 50, -10] },
      },
      panel: {
        panel: {
          type: 'mesh',
          image: 'block.png',
          uvs: [0, 0, 1, 0, 1, 1, 0, 1],
          triangles: [0, 1, 2, 0, 2, 3],
          vertices: [0, 0, 12, 0, 12, 8, 0, 8],
          hull: 4,
        },
      },
      // `slot` and `timelines` are both away from the parser's defaults on
      // purpose: those two keys are written only when they differ, so a probe
      // taking both defaults would exercise a branch that emits nothing.
      panel_echo: { panel_echo: { type: 'linkedmesh', image: 'marker.png', source: 'panel', slot: 'panel', timelines: false } },
    },
    // A second skin, filling a placeholder the default skin does not: two skins
    // in the emitted array, which is the only shape that exercises the skin
    // ordering and the deform timeline's own `skin` key. It fills a placeholder
    // of its own rather than contesting one, because a contested placeholder the
    // DEFAULT skin also fills is refused outright (#567).
    alt: { badge: { badge: { image: 'marker.png' } } },
  },
};

const INGEST_PROBE_MOTION: Record<string, unknown> = {
  spec: 'rigc-motion/1',
  archetype: 'ingest_probe',
  cut: 'ingest_probe',
  easings: { ease: [0.4, 0, 0.6, 1] },
  physics: { wobble: { bone: 'spring', rotate: 1, mix: 1 } },
  animations: {
    // The slider's lookup table, not an animation anybody plays.
    dialled: {
      duration: 0.9,
      tracks: [{ bone: 'dial', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 0.9, v: [90] }] }],
    },
    everything: {
      duration: 1,
      tracks: [
        { bone: 'block', property: 'shear', keys: [{ t: 0, v: [0, 0], ease: 'ease' }, { t: 1, v: [4, 2] }] },
        { bone: 'aim', property: 'shearx', keys: [{ t: 0, v: [0] }, { t: 1, v: [3] }] },
        { bone: 'aim', property: 'sheary', keys: [{ t: 0, v: [0] }, { t: 1, v: [2] }] },
        // The bone timeline whose key is a NAME, here for the reason the eight
        // physics timelines below are: `IG03` asks whether every word of
        // `INGEST_VOCABULARY` is exercised by a rig somebody builds, and
        // `inherit` joined that vocabulary with issue #733. Two keys, neither of
        // them the setup mode, so a decompiler that dropped one or wrote the
        // parser's default in its place is visible in the rebuild.
        { bone: 'spring', property: 'inherit', keys: [{ t: 0, v: 'noScale' }, { t: 0.5, v: 'onlyTranslation' }] },
        { path: 'rail', property: 'position', keys: [{ t: 0, v: [0] }, { t: 1, v: [1] }] },
        { path: 'rail', property: 'spacing', keys: [{ t: 0, v: [0] }, { t: 1, v: [0.5] }] },
        { path: 'rail', property: 'mix', keys: [{ t: 0, v: [1, 1, 1] }, { t: 1, v: [0.5, 1, 1] }] },
        // All eight physics timelines on one constraint (#593). Six of them are
        // the constraint's own tuning keyed over time, and they are here rather
        // than on a rig of their own because `IG03` asks whether every word of
        // `INGEST_VOCABULARY` is exercised by a rig somebody builds — adding the
        // words to the module and not to a rig would move the hole rather than
        // close it. The values are chosen, not measured, and each differs from
        // both the constraint's default and the parser's per-key default so a
        // decompiler that filled either in would be visible in the rebuild.
        { physics: 'wobble', property: 'inertia', keys: [{ t: 0, v: [0.5] }, { t: 1, v: [0.2] }] },
        { physics: 'wobble', property: 'strength', keys: [{ t: 0, v: [100] }, { t: 1, v: [40] }] },
        { physics: 'wobble', property: 'damping', keys: [{ t: 0, v: [0.85] }, { t: 1, v: [0.6] }] },
        { physics: 'wobble', property: 'mass', keys: [{ t: 0, v: [1] }, { t: 1, v: [2.5] }] },
        { physics: 'wobble', property: 'wind', keys: [{ t: 0, v: [0] }, { t: 1, v: [12] }] },
        { physics: 'wobble', property: 'gravity', keys: [{ t: 0, v: [0] }, { t: 1, v: [-9] }] },
        { physics: 'wobble', property: 'mix', keys: [{ t: 0, v: [1] }, { t: 1, v: [0.25] }] },
        { physics: 'wobble', property: 'reset', keys: [{ t: 0, v: null }] },
        { slider: 'knob', property: 'time', keys: [{ t: 0, v: [1] }, { t: 1, v: [0.5] }] },
        { slider: 'knob', property: 'mix', keys: [{ t: 0, v: [1] }, { t: 1, v: [0.75] }] },
        // The two-colour tint, here for the reason the eight physics timelines
        // are: `IG03` asks whether every word of `INGEST_VOCABULARY` is
        // exercised by a rig somebody builds, and `rgba2` joined that vocabulary
        // when `SLOT_TRACKS` grew (issue #690). Seven channels — light r g b a,
        // then dark r g b — chosen as exact fifths so every one is a whole byte,
        // and every one differs between the two keys so a decompiler that lost a
        // channel is visible in the rebuild.
        {
          slot: 'marker',
          property: 'rgba2',
          keys: [
            { t: 0, v: [1, 1, 1, 1, 0, 0, 0], ease: 'ease' },
            { t: 1, v: [1, 0.8, 0.6, 0.4, 1, 0.4, 0.2] },
          ],
        },
        // The three separable colour timelines, for the same `IG03` reason
        // (issue #730). `rgb` and `alpha` share a slot and keep their own key
        // times — the shape a production export writes and the one a decompiler
        // that folded them into `rgba` would have to invent values for — and the
        // first of each is eased, so the 12- and 4-number curve widths are on the
        // round trip too. Exact fifths again, every channel different between
        // its two keys.
        {
          slot: 'block',
          property: 'rgb',
          keys: [
            { t: 0, v: [1, 0.8, 0.6], ease: 'ease' },
            { t: 0.6, v: [0.2, 0.4, 1] },
          ],
        },
        {
          slot: 'block',
          property: 'alpha',
          keys: [
            { t: 0.2, v: [0.4], ease: 'ease' },
            { t: 1, v: [0.8] },
          ],
        },
        {
          slot: 'panel',
          property: 'rgb2',
          keys: [
            { t: 0, v: [1, 1, 1, 0, 0, 0], ease: 'ease' },
            { t: 1, v: [0.6, 0.8, 0.4, 0.2, 0.6, 0.4] },
          ],
        },
      ],
      transform: [
        {
          constraint: 'aimer',
          keys: [
            { t: 0, mixRotate: 1, mixX: 1, mixY: 1, mixScaleX: 1, mixScaleY: 1, mixShearY: 1 },
            { t: 1, mixRotate: 0, mixX: 1, mixY: 1, mixScaleX: 1, mixScaleY: 1, mixShearY: 1 },
          ],
        },
      ],
      drawOrder: [{ t: 0, offsets: [{ slot: 'marker', offset: 1 }] }, { t: 0.5 }],
      events: [{ t: 0.25, name: 'ping' }],
    },
  },
};

/** The coverage probe on disk, over `writeProbeRig`'s own two PNGs. */
function writeIngestProbe(): IngestCandidate {
  const dirs = writeProbeRig(INGEST_PROBE_RIG);
  const motionPath = join(dirs.dir, 'ingest_probe.motion.json');
  writeFileSync(motionPath, `${JSON.stringify(INGEST_PROBE_MOTION, null, 2)}\n`);
  return { name: 'ingest_probe', rigPath: dirs.rigPath, motionPath, imagesDir: dirs.dir, home: dirs.dir };
}

export { INGEST_PROBE_MOTION, writeIngestProbe };
export type { IngestCandidate };
