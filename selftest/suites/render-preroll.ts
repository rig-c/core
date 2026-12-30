import { skirtFixture } from '../../fixtures/public.ts';
import { harnessTemp } from '../support/harness-temp.ts';
import { ARTICULATED } from '../support/legacy-fixtures.ts';
import { buildSpringLoopProbe } from '../support/physics-render-probes.ts';
import { reportCase } from '../support/report.ts';
import { runCli } from '../support/run-cli.ts';
import { environmentResponse } from '../../src/environment.ts';
import { MODEL_DOCUMENT_FILE } from '../../src/model.ts';
import { corePoser } from '../../src/render_core.ts';
import { spinePoser } from '../../src/render.ts';
import { loadOracleData } from '../../tools/pose_oracle.ts';
import { mkdtempSync, readFileSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { type Subject, names, ORIGIN, physicsBonesOf } from './render-preroll/shared.ts';
import { runWalkControls } from './render-preroll/walks.ts';
import { runOffGridControls } from './render-preroll/off-grid.ts';
import { runLandingControls } from './render-preroll/landing.ts';

/**
 * `render --preroll <n>` (issue #1684): the track set looping, `n` whole loops
 * walked and drawn by no frame, then the next loop recorded — the physics
 * carried across every wrap, as a player's looping track carries it, on both
 * render posers.
 *
 * Three subjects: the skirt fixture (`fixtures/public.ts`, six chains of five
 * links on physics, swayed from the hip on a 2 s `sway`), the spring probe of
 * LS05–LS06 (two links on a ±12° swing, one 4 s period from t = 0) and the
 * articulated fixture (three physics constraints over three animations).
 *
 * - PRE01 renders each through the core and `--poser spine` with `--preroll 2
 *   --geometry --sheet` and holds every file equal — frames.json, geometry.json
 *   and the sheet files byte for byte, every PNG by its pixels — and that each
 *   file records the pre-roll.
 * - PRE02 is the card's bar: on the skirt and the spring probe, after a pre-roll
 *   of 1 loop, every physics bone's frame-0-against-last-frame difference —
 *   its tip's distance and its rotation — is within that bone's own largest
 *   step between two adjacent frames of the loop; without the flag the same
 *   reading is red on both (the spring released from rest). Read off the
 *   `geometry.json` the CLI wrote, on both posers.
 * - PRE03 plants the rejected walks on the core's side and holds each red
 *   against spine-core: the loop flag ignored (a track that holds at its
 *   duration through the pre-roll), and the pre-roll dropped (the recorded loop
 *   walked from rest). The unplanted core is the positive control.
 * - PRE04: without the flag the render is the one it was — every walk the core
 *   is asked for holds (`loop` absent) and takes `count` steps, spine-core's
 *   track is set with `loop` false, and no file carries a `preroll` field; the
 *   gallery's bytes are held by `RH05` and `EH06` (`render_hashes`,
 *   `emit_hashes` `base --check`), which this change regenerates neither of.
 * - PRE05: every refusal by name, exit 2, nothing written; and `check` refuses a
 *   frame set drawn after a pre-roll as a reference.
 * - PRE06: on a loop that is no whole number of frames (1.03 s at 12 fps) with a
 *   stepped key, every frame's keyed bones after pre-rolls of 1 and 3 are the
 *   render from rest's to the bit on both posers — frame 0 at animation time 0
 *   — and the uniform grid of `preroll · count` steps this flag first landed
 *   with, planted on the core, is red at frame 0; and over a sweep of float64
 *   durations the walk `prerollTimes` lays out lands on `prerollStart` exactly,
 *   one float past every product that rounds short of the wrap.
 *
 * PRE07–PRE09 (issue #1687) take a fourth subject, the preroll probe
 * (`prerollFixture`): a four-link spring chain under loops of 8/3 s and 1.6 s,
 * which the posers read as the float32 just short of 32 frames at 12 fps and
 * 80 at 30, and just past 48 at 30. There the step onto the wrap is a frame
 * short (or a sliver past one) by `n · δ`, and moving the physics clock by it
 * dropped a physics step at the landing and started the loop recorded on a
 * fresh transient.
 *
 * - PRE07 is the card's bar: on the probe's stepped loops at pre-rolls of 2 and
 *   10, on both posers, the loop recorded is loop `n + 1` of a plain looping
 *   walk on the uniform grid — every keyed bone to the bit (the stepped keys
 *   sit 1/120 s from every frame, past any re-phase), and every spring's tip
 *   and rotation within what the plain walk moves by with its physics clock
 *   one more `PHYSICS_CLOCK_LEAD` ahead. That bound is the render's own
 *   resolution of physics time (issue #1380): a dropped or added physics step
 *   is 1/60 s, over 10⁵ leads at any clock this suite reaches. The eased loop's distance, which is the
 *   re-phase onto the wrap and not the clock, is printed as a reading.
 * - PRE08: after 10 loops, where the plain walk's own loop closes, the loop
 *   recorded closes its physics seam on both posers, every spring within its
 *   largest in-loop step — and the short landing, planted on the core, opens
 *   at least one.
 * - PRE09 plants the walk this card retires on the core — the physics clock
 *   moved by every step's own length, the step onto the wrap included — and
 *   holds PRE07's reading red on every (loop, pre-roll) pair, by name.
 */
function runRenderPrerollSuite(): number {
  console.log('\n── render --preroll: a looping track walked whole loops first, alike on both posers (issue #1684) ──');
  let bad = 0;
  const say = (name: string, ok: boolean, detail: string, why: string): void => {
    bad += reportCase(name, ok, detail, why);
  };
  const work = mkdtempSync(join(harnessTemp(), 'rigc-render-preroll-'));
  try {
    // --- the subjects ----------------------------------------------------------
    const problems: string[] = [];
    const subjects: Subject[] = [];
    const admit = (label: string, built: { out: string } | { why: string }): void => {
      if ('why' in built) {
        problems.push(built.why);
        return;
      }
      const out = built.out;
      const modelPath = join(out, MODEL_DOCUMENT_FILE);
      const modelText = readFileSync(modelPath, 'utf8');
      const atlasText = readFileSync(join(out, 'skeleton.atlas'), 'utf8');
      const skeletonPath = join(out, 'skeleton.json');
      const skeletonText = readFileSync(skeletonPath, 'utf8');
      const skeleton = { path: skeletonPath, bytes: readFileSync(skeletonPath) };
      const json = JSON.parse(skeletonText) as { bones: Array<{ name: string; length?: number }> };
      subjects.push({
        label,
        out,
        core: (walk) => corePoser(modelText, atlasText, modelPath, skeleton, undefined, walk === undefined ? {} : { walk }),
        spine: () => spinePoser(loadOracleData(skeletonText, atlasText, label)),
        physics: environmentResponse(skeletonText).declared.length === 0 ? [] : physicsBonesOf(skeletonText),
        lengths: new Map(json.bones.map((b) => [b.name, b.length ?? 0])),
      });
    };
    const skirt = skirtFixture();
    const skirtOut = join(work, 'skirt');
    const skirtBuilt = runCli(['build', '--rig', skirt.rigPath, '--motion', skirt.motionPath, '--images', skirt.imagesDir, '--out', skirtOut]);
    admit(`the ${skirt.rig} fixture`, skirtBuilt.status === 0 ? { out: skirtOut } : { why: `the ${skirt.rig} fixture did not build (exit ${String(skirtBuilt.status)}): ${skirtBuilt.stderr.trim().split('\n').slice(-1)[0] ?? ''}` });
    mkdirSync(join(work, 'spring'));
    admit('the spring probe', buildSpringLoopProbe(join(work, 'spring'), 0, 4));
    const articulatedOut = join(work, 'articulated');
    const articulated = runCli(['build', '--rig', ARTICULATED.rigPath, '--motion', ARTICULATED.motionPath, '--manifest', ARTICULATED.manifestPath, '--out', articulatedOut]);
    admit(`the ${ARTICULATED.rig} fixture`, articulated.status === 0 ? { out: articulatedOut } : { why: `the ${ARTICULATED.rig} fixture did not build (exit ${String(articulated.status)}): ${articulated.stderr.trim().split('\n').slice(-1)[0] ?? ''}` });
    if (problems.length > 0 || subjects.length < 3 || subjects.some((s) => s.physics.length === 0)) {
      for (const name of names) say(name, false, problems.join('; ') || `${subjects.length} subject(s) built, ${subjects.filter((s) => s.physics.length === 0).length} declaring no physics`, ORIGIN);
      return bad;
    }
    const noPhysicsBuild = runWalkControls(say, work, subjects);
    runOffGridControls(say, work);
    runLandingControls(say, work, noPhysicsBuild);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
  return bad;
}

export { runRenderPrerollSuite };
