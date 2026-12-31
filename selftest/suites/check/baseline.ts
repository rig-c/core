import { checkExtremes } from '../../support/check-extremes.ts';
import { harnessTemp } from '../../support/harness-temp.ts';
import { reportCase } from '../../support/report.ts';
import { ROOT } from '../../support/root.ts';
import { validate } from '../../support/supplier-journal.ts';
import { assertFrameReadable, checkAgainstFrames, CheckError, locateFrames } from '../../../src/check.ts';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { runReportControls } from './reports.ts';
import { CHECK_FRAMES, CHECK_TRANSCRIPTION, compileTranscription, type TranscriptionBuild } from './transcription.ts';

// ---------------------------------------------------------------------------
// `rigc check` — the instrument for the thing the gate cannot see
// ---------------------------------------------------------------------------
//
// The validator has no opinion about whether an animation is the RIGHT
// animation: three honest ladder runs produced zero FAILs between them, and one
// of them shipped a build with every easing reversed and came back green. `check`
// is what closes that, so it needs the same discipline as every other measure
// here — a positive control that says "right rig, nothing to report", and a
// negative control that makes it fire.
//
// The pair below is deliberately the same rig twice. `bench/transcriptions/` is a
// mechanical transcription of rung 3's export, so it scores 1.000 structurally;
// reversing its key times leaves the structure untouched — same timelines, same
// key count, same duration — and changes only what the shot LOOKS like. A tool
// that can tell those two apart is measuring motion and not structure, and that
// is the whole claim.
//
// ⚠️ The faithful control is not zero, and the reason is worth knowing before
// reading its threshold. The reference frames were rendered from the example's
// own packed atlas page, which ships at `scale: 0.5` — half resolution — while a
// rigc rig is compiled from the loose full-size PNGs beside it. Identical
// skeleton data, different pixels. The geometry agreement is exact to well under
// a pixel, which is what the drift threshold asserts; the residual colour
// difference is the resampling and nothing else.

/**
 * The same motion, played backwards: `t -> duration - t`, keys reversed.
 *
 * Every raw `curve` is dropped with them, because those control points are
 * absolute `(time, value)` pairs and reversing the times would leave them
 * pointing at moments that no longer exist. What is left is the same set of poses
 * in the opposite order — legal, compilable, gate-green, and not the shot.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
function reverseMotionTimes(text: string): string {
  const motion = JSON.parse(text);
  for (const animation of Object.values(motion.animations) as any[]) {
    const duration: number = animation.duration;
    for (const track of animation.tracks as any[]) {
      track.keys = (track.keys as any[])
        .map((key: any) => ({ t: Number((duration - key.t).toFixed(7)), v: key.v }))
        .reverse();
    }
  }
  return `${JSON.stringify(motion, null, 2)}\n`;
}
/* eslint-enable @typescript-eslint/no-explicit-any */

/** Use one real still per directory. A pin must not hide a broken reference grid. */
function runInputControls(faithful: TranscriptionBuild): number {
  const source = locateFrames(CHECK_FRAMES).sidecar;
  if (!source) throw new Error('the check baseline needs its reference sidecar');
  const framesDir = mkdtempSync(join(harnessTemp(), 'rigc-check-inputs-'));
  let bad = 0;
  try {
    const file = join(framesDir, 'frames.json');
    const dirs = ['__proto__', 'constructor', 'toString'];
    const sets = dirs.map((dir) => {
      mkdirSync(join(framesDir, dir));
      copyFileSync(join(CHECK_FRAMES, source.sets[0].dir, 'f0000.png'), join(framesDir, dir, 'f0000.png'));
      return { ...source.sets[0], dir, written: 1 };
    });
    const options = { ...faithful, framesDir, viewport: source.viewport };
    writeFileSync(file, JSON.stringify({ ...source, sets }));
    const shots = checkAgainstFrames(options).animations;
    bad += reportCase(
      'CH1977A01_DISTINCT_PROTOTYPE_NAMES',
      shots.length === dirs.length && shots.every((shot, i) => shot.dir === dirs[i] && shot.compared === 1),
      JSON.stringify(shots.map((shot) => [shot.dir, shot.compared])),
      'one animation may have several sets, each identified by its own directory',
    );
    const set = sets[0];
    const background = [231.5, 232, 232, 255];
    writeFileSync(file, JSON.stringify({ ...source, sets: [set], background }));
    const measured = checkAgainstFrames(options).background;
    bad += reportCase('CH1977A15_FRACTIONAL_RGBA', measured[0] === background[0], JSON.stringify(measured),
      'the renderer accepts fractional channels and the comparison must retain them');
    const cases: Array<[string, object | null, string, object?]> = [
      ['CH1977A02_DUPLICATE_DIR', { sets: [set, set] },
        'frames.json sets[1].dir is "__proto__", also used by sets[0]; expected distinct frame directories'],
      ['CH1977A03_NULL_SET', { sets: [set, null] },
        'frames.json sets[1] is null; expected a frame set object'],
      ['CH1977A04_EMPTY_DIR', { sets: [{ ...set, dir: '' }] },
        'frames.json sets[0].dir is ""; expected a nonempty directory name'],
      ['CH1977A05_MISSING_ANIMATION', { sets: [{ ...set, animation: undefined }] },
        'frames.json sets[0].animation is absent; expected an animation name or null for setup'],
      ['CH1977A06_SETUP_RATE', { sets: [{ ...set, animation: null, fps: 0 }] },
        'frames.json sets[0].fps is 0; expected a finite positive rate'],
      ['CH1977A07_SCOPE', {}, '--framing is "constructor"; expected "per-shot" or "shared"', { framing: 'constructor' }],
      ['CH1977A08_RATE', null, '--fps is NaN; expected a finite positive rate',
        { framesDir: join(framesDir, dirs[0]), fps: NaN }],
      ['CH1977A09_SHORT_RGBA', { background: [0, 0, 0] },
        'frames.json background is 0,0,0, expected four RGBA channels'],
      ['CH1977A10_NULL_CHANNEL', { background: [0, null, 0, 255] },
        'frames.json background[1] is null, expected a finite channel in 0..255'],
      ['CH1977A11_OVERFLOW_CHANNEL', { background: [2 ** 128, 0, 0, 255] },
        `frames.json background[0] is ${2 ** 128}, expected a finite channel in 0..255`],
      ['CH1977A12_MISSING_GRID', { viewport: null },
        'frames.json viewport is null; expected a viewport object'],
      ['CH1977A13_NULL_SPAN', { viewport: { ...source.viewport, width: null } },
        'frames.json viewport.width is null; expected a finite non-negative span'],
      ['CH1977A14_PINNED_SCALE', { viewport: { ...source.viewport, scale: 0 } },
        'frames.json viewport scale is 0, expected a finite positive number'],
    ];
    for (const [name, patch, expected, extra] of cases) {
      if (patch === null) rmSync(file);
      else writeFileSync(file, JSON.stringify({ ...source, sets: [set], ...patch }));
      let refusal: unknown;
      try {
        checkAgainstFrames({ ...options, ...extra });
      } catch (error) {
        refusal = error;
      }
      bad += reportCase(name, refusal instanceof CheckError && refusal.message === expected,
        refusal === undefined ? 'accepted invalid comparison inputs' : String(refusal),
        'a comparison needs an unambiguous set, sampling rate, background and coordinate system');
    }
  } finally {
    rmSync(framesDir, { recursive: true, force: true });
  }
  return bad;
}

function runBaselineControls() {
  let bad = 0;

  // --- the honesty invariant, made to refuse ------------------------------
  // `check` reading the reference skeleton would silently convert every future
  // ladder run from authoring into transcription, so the guard that stops it
  // gets a negative control like any other gate.
  const refusals: Array<{ what: string; path: string }> = [
    { what: 'a reference skeleton beside the frames', path: join(CHECK_FRAMES, '3-timing-and-spacing-ess.json') },
    { what: 'anything at all outside --frames', path: resolve(ROOT, 'examples/3-timing-and-spacing/export/3-timing-and-spacing-ess.json') },
    { what: 'the licence text the frames ship with', path: join(CHECK_FRAMES, 'license.txt') },
  ];
  const accepted = { what: 'a frame', path: join(CHECK_FRAMES, 'heavy', 'f0000.png') };
  const refused: string[] = [];
  for (const { what, path } of refusals) {
    try {
      assertFrameReadable(CHECK_FRAMES, path);
    } catch {
      refused.push(what);
    }
  }
  let acceptsFrames = true;
  try {
    assertFrameReadable(CHECK_FRAMES, accepted.path);
  } catch {
    acceptsFrames = false;
  }
  if (refused.length === refusals.length && acceptsFrames) {
    console.log(`  PASS  C00_CHECK_READS_FRAMES_AND_NOTHING_ELSE  (refused ${refused.length}, accepted a .png)`);
    console.log('          origin: the ladder honesty rule is the only thing that makes a rung number mean anything');
  } else {
    bad++;
    console.log(
      `  FAIL  C00_CHECK_READS_FRAMES_AND_NOTHING_ELSE: refused ${refused.length}/${refusals.length}` +
        `${acceptsFrames ? '' : ', and it also refused a real frame'}`,
    );
  }

  // --- positive control ---------------------------------------------------
  const faithful = compileTranscription(null);
  const faithfulReport = checkAgainstFrames({ ...faithful, framesDir: CHECK_FRAMES });
  bad += runInputControls(faithful);
  bad += runReportControls(faithfulReport);
  const f = checkExtremes(faithfulReport);
  // Sub-pixel geometry and a colour residual that is only the atlas resampling.
  const faithfulOk = f.sets === 2 && f.drift < 1 && f.frameMae < 0.5 && f.meanMae < 10;
  if (faithfulOk) {
    console.log(
      `  PASS  C01_A_FAITHFUL_TRANSCRIPTION_HAS_NOTHING_TO_REPORT  ` +
        `(worst slot drift ${f.drift.toFixed(2)}px, whole-frame MAE ${f.frameMae.toFixed(3)}, union MAE ${f.meanMae.toFixed(2)})`,
    );
    console.log('          origin: a comparison tool that cannot recognise a right answer is reporting noise');
  } else {
    bad++;
    console.log(
      `  FAIL  C01_A_FAITHFUL_TRANSCRIPTION_HAS_NOTHING_TO_REPORT: ${f.sets} set(s), drift ${f.drift.toFixed(2)}px, ` +
        `whole-frame MAE ${f.frameMae.toFixed(3)}, union MAE ${f.meanMae.toFixed(2)}`,
    );
  }

  // --- negative control ---------------------------------------------------
  const reversedText = reverseMotionTimes(
    readFileSync(join(CHECK_TRANSCRIPTION, '3-timing-and-spacing-ess.motion.json'), 'utf8'),
  );
  const reversed = compileTranscription(reversedText);
  // The gate has to be green on it, or the control proves nothing about the
  // gate's blindness — that blindness is the reason `check` exists.
  const gate = validate({
    skeletonText: reversed.skeletonText,
    atlasText: reversed.atlasText,
    atlasDir: reversed.atlasDir,
    modelText: reversed.modelText,
    profile: 'spine',
  });
  const reversedReport = checkAgainstFrames({ ...reversed, framesDir: CHECK_FRAMES });
  const r = checkExtremes(reversedReport);
  const reversedOk = gate.failures.length === 0 && r.drift > 10 && r.meanMae > f.meanMae * 3;
  if (reversedOk) {
    console.log(
      `  PASS  C02_A_TIME_REVERSED_MOTION_IS_LOUD  ` +
        `(gate green, worst slot drift ${r.drift.toFixed(1)}px vs ${f.drift.toFixed(2)}px, union MAE ` +
        `${r.meanMae.toFixed(1)} vs ${f.meanMae.toFixed(1)})`,
    );
    console.log('          origin: rung 1 shipped a build with every easing reversed and the validator passed it green');
  } else {
    bad++;
    console.log(
      `  FAIL  C02_A_TIME_REVERSED_MOTION_IS_LOUD: gate ${gate.failures.length} FAIL(s), drift ${r.drift.toFixed(1)}px, ` +
        `union MAE ${r.meanMae.toFixed(1)} against a faithful ${f.meanMae.toFixed(1)}`,
    );
  }
  return { bad, faithful, faithfulReport, f, reversed, reversedReport, r };
}

type BaselineControls = ReturnType<typeof runBaselineControls>;

export { runBaselineControls, type BaselineControls };
