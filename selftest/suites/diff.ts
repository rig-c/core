import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ROOT } from '../support/root.ts';
import { diffSliderProbe, type DiffFixture } from './diff/mutants.ts';
import { runDiffIdentityControls, runDiffPairingControls } from './diff/identity.ts';
import { runDiffMeasureControls } from './diff/measure.ts';

interface DiffTally {
  partOf(suite: 'diff', phase: 'identity' | 'measure', run: () => number): number;
}

// ---------------------------------------------------------------------------
// `rigc diff` — the same discipline, applied to a comparison instead of a gate
// ---------------------------------------------------------------------------
//
// A gate is proved by making it go red; a MEASURE is proved by making it move,
// and by making the measures beside it stay still. A comparison tool whose
// numbers all wobble together tells you a rig is wrong without telling you
// where, which is the same as telling you nothing — so each case below states
// the exact set of measures its edit may disturb, and the assertion is on the
// whole set, not on membership.
//
// The fixture is a Spine example rather than one of our cuts on purpose: the
// point of `diff` is comparing against editor output, and a fixture that only
// ever sees rigc's own emitter would let a whole-format blind spot survive.
// `examples/` is gitignored, so it may be absent — and then these cases say so
// loudly instead of quietly not running.

const DIFF_FIXTURE = resolve(ROOT, 'examples/3-timing-and-spacing/export/3-timing-and-spacing-ess.json');

/**
 * The second fixture, and why one was not enough (issue #46).
 *
 * `3-timing-and-spacing-ess` has **no mesh attachment at all** — three bones,
 * two slots, two regions — so every `attachments.mesh_*` measure is vacuous
 * against it (`0/0`, ratio 1.000) and not one of D01–D07 has ever moved one. A
 * `mesh_edges` case written against that fixture would mutate nothing, move
 * nothing, and fail with an empty diff, which reads like a broken measure
 * rather than a wrong fixture.
 *
 * `6-arcs-pro` carries two weighted meshes, both with `edges` (`ball` 8 entries,
 * `tail` 116), four transform constraints and a deform timeline. So it
 * un-vacuums `mesh_vertices`, `mesh_triangles`, `mesh_weighted`, `mesh_hull`
 * and `mesh_edges` at once, and the identity control over it is worth more than
 * the one measure it was added for.
 */
const DIFF_MESH_FIXTURE = resolve(ROOT, 'examples/6-arcs/export/6-arcs-pro.json');

/**
 * The fourth fixture (issue #1085): `spineboy-pro`, the one export carrying every
 * name the animations and attachments resolve that the three above do not — a
 * clipping polygon with an `end`, attachment keys on many slots, ik and transform
 * timelines, an event key, and fourteen constraints whose order poses
 * differently (reversed, 98 of its 99 sampled poses move). Without it the cases
 * about those names would mutate nothing.
 */
const DIFF_NAMES_FIXTURE = resolve(ROOT, 'examples/spineboy/export/spineboy-pro.json');

/**
 * Each fixture's atlas, for the cases that read the VALUE walk as well as the
 * structure (issue #1084): `skeletonValues` parses through spine-core, and a
 * skeleton whose attachments need regions cannot be parsed without its pack.
 */
const DIFF_ATLASES = {
  default: resolve(ROOT, 'examples/3-timing-and-spacing/export/3-timing-and-spacing.atlas'),
  mesh: resolve(ROOT, 'examples/6-arcs/export/6-arcs.atlas'),
  names: resolve(ROOT, 'examples/spineboy/export/spineboy.atlas'),
} as const;

/**
 * Returns the number of failures, or `null` when the fixtures are not on disk.
 *
 * The two phases are bracketed separately because the summary states them
 * separately (issue #453). `tally.partOf` counts each off the lines it printed,
 * exactly as `tally.of` counts the suite, and `partFaults` requires the two to
 * add up to what the suite itself printed — so a third phase added here and not
 * bracketed is named rather than quietly dropped out of one of the two halves.
 */
export function runDiffSuite(tally: DiffTally): number | null {
  const missing = [DIFF_FIXTURE, DIFF_MESH_FIXTURE, DIFF_NAMES_FIXTURE, ...Object.values(DIFF_ATLASES)].filter((f) => !existsSync(f));
  if (missing.length > 0) {
    console.log('\n── rigc diff ──');
    console.log('  SKIP  the diff self-checks did not run: no example corpus on disk.');
    for (const f of missing) console.log(`          expected ${f}`);
    console.log('          run `bun run fetch-examples` and re-run this suite.');
    console.log('          ⚠️ This is a HOLE in this run, not a pass — `rigc diff` was not exercised at all.');
    return null;
  }
  console.log('\n── rigc diff (fixtures: 3-timing-and-spacing-ess, 6-arcs-pro, #1040\'s slider probe from gallery/look, spineboy-pro) ──');
  const probe = diffSliderProbe();
  const texts: Record<DiffFixture, string> = {
    default: readFileSync(DIFF_FIXTURE, 'utf8'),
    mesh: readFileSync(DIFF_MESH_FIXTURE, 'utf8'),
    sliders: probe.text,
    names: readFileSync(DIFF_NAMES_FIXTURE, 'utf8'),
  };
  const atlases: Record<DiffFixture, string> = {
    default: readFileSync(DIFF_ATLASES.default, 'utf8'),
    mesh: readFileSync(DIFF_ATLASES.mesh, 'utf8'),
    sliders: probe.atlasText,
    names: readFileSync(DIFF_ATLASES.names, 'utf8'),
  };
  let bad = 0;

  // Both fixtures, because they exercise different measures: `6-arcs-pro` is
  // the only one of the two with a mesh, a constraint or a deform timeline in
  // it, so identity over the rung-3 skeleton alone leaves every mesh and
  // constraint measure at a vacuous 1.000 it did not earn.
  bad += tally.partOf(
    'diff',
    'identity',
    () =>
      runDiffIdentityControls('3-timing-and-spacing-ess', texts.default) +
      runDiffIdentityControls('6-arcs-pro', texts.mesh) +
      // The positive control for D47–D48 (issue #1078): the probe against
      // itself, so the slider wiring those two move reads 1.000 on an
      // identical pair before either case is allowed to say it moved.
      runDiffIdentityControls('gallery/look slider probe', texts.sliders) +
      // The positive control for the name cases over spineboy-pro (issue #1085).
      runDiffIdentityControls('spineboy-pro', texts.names) +
      // In this phase and not a third one: a renamed copy against its original
      // is an identity comparison whose vocabulary moved, which is the question
      // this phase already asks. A third bracket would also need the summary to
      // state a third figure, and the summary's sentence already covers these —
      // they are name-agnostic controls over both fixtures.
      runDiffPairingControls(texts),
  );
  bad += tally.partOf('diff', 'measure', () => runDiffMeasureControls(texts, atlases));
  return bad;
}
