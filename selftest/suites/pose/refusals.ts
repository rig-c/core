import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { harnessTemp } from '../../support/harness-temp.ts';
import { type RGBA, Plate } from '../../../tools/plate.ts';
import { BACKGROUND } from '../../../src/render.ts';
import { poseChecker } from '../../support/pose-fixture-helpers.ts';
import { estimatePose, POSE_FLOOR } from '../../../src/pose.ts';
import { runCli } from '../../support/run-cli.ts';
import { ROOT } from '../../support/root.ts';
import { type Say } from './prepare-pose.ts';

export function refusals(say: Say): void {
  // --- which of the two readings a refusal is (issue #857) -----------------
  //
  // ⭐ One synthetic frame, two parts, one sentence each. A plain block of one
  // colour is laid on the ground, and the two parts are the two ends of the
  // question the issue asked: a PLAIN part cut from inside that block — it fits
  // anywhere in it, so the search cannot tell its placements apart, and at
  // 40 px it is over the floor's span, so it is its plainness being read — and a
  // loud, large checker the frame does not hold at all. The first must be read
  // as "too small or too plain", the second as "the cut is the suspect", and
  // each sentence must carry the figures it was chosen by. `--scale 1,1` holds
  // the span at the part's own size, so which side of the floor each lands on
  // is a fact about the part rather than about a scale the search wandered to.
  {
    const dir = mkdtempSync(join(harnessTemp(), 'rigc-pose-legible-'));
    const plainColour: RGBA = [70, 120, 180, 255];
    const frame = new Plate(320, 240);
    for (let y = 0; y < frame.height; y++) for (let x = 0; x < frame.width; x++) frame.set(x, y, BACKGROUND);
    for (let y = 40; y < 200; y++) for (let x = 40; x < 280; x++) frame.set(x, y, plainColour);
    const framePath = join(dir, 'frame.png');
    frame.writePng(framePath);
    const plain = new Plate(40, 28);
    for (let y = 0; y < plain.height; y++) for (let x = 0; x < plain.width; x++) plain.set(x, y, plainColour);
    const plainPath = join(dir, 'plain.png');
    plain.writePng(plainPath);
    const loud = poseChecker(200, 150, [0, 0, 0, 255], [255, 255, 255, 255], 4);
    const loudPath = join(dir, 'loud.png');
    loud.writePng(loudPath);
    const read = estimatePose({ imagesDir: dir, framePath, parts: [plainPath, loudPath], scale: { min: 1, max: 1 } });
    const plainPart = read.parts.find((p) => p.part === 'plain.png');
    const loudPart = read.parts.find((p) => p.part === 'loud.png');
    const cli = runCli(['pose', '--images', dir, '--frame', framePath, '--scale', '1,1', '--out', join(dir, 'pose.json')]);
    // The guide teaches these two sentences by quoting them, so each control
    // also asks the page for its sentence verbatim: a reworded message goes red
    // here until §11.5 is reworded with it.
    const guide = readFileSync(resolve(ROOT, 'docs/AUTHORING.md'), 'utf8');

    {
      const l = plainPart?.legibility ?? null;
      const reading = l?.reading ?? '';
      const figures = l === null ? [] : [`${l.width}x${l.height} px`, `texture ${l.texture}`, `${l.candidates} candidate(s)`];
      const ok =
        plainPart !== undefined &&
        (plainPart.ambiguous || plainPart.refusal !== null) &&
        l !== null &&
        l.texture === 0 &&
        l.floor === 'below' &&
        reading.includes('below the measured floor') &&
        reading.includes('too plain for pose') &&
        Math.max(l.width, l.height) >= POSE_FLOOR.span &&
        figures.every((f) => reading.includes(f)) &&
        cli.stdout.includes(reading) &&
        guide.includes(reading);
      say(
        'PO20_A_PLAIN_PART_THE_SEARCH_CANNOT_PIN_IS_READ_AS_BELOW_THE_FLOOR_WITH_ITS_FIGURES',
        ok,
        plainPart === undefined
          ? 'plain.png is not in the report'
          : `ambiguous=${plainPart.ambiguous} refused=${plainPart.refusal !== null} floor=${l?.floor ?? 'n/a'}; ` +
              `on the console: ${cli.stdout.includes(reading) && reading !== ''}, quoted in §11.5: ` +
              `${guide.includes(reading) && reading !== ''}; ${JSON.stringify(reading)}`,
        'a correct cut of a plain sleeve and a wrong part end in the same verdict; without the part\'s own size and ' +
          'texture beside the floor, the user cannot tell which one they are holding (issue #857)',
      );
    }
    {
      const l = loudPart?.legibility ?? null;
      const reading = l?.reading ?? '';
      const detail = loudPart?.refusal?.detail ?? '';
      const ok =
        loudPart !== undefined &&
        loudPart.refusal?.reason === 'no-match' &&
        l !== null &&
        l.floor === 'above' &&
        l.span === 200 &&
        reading.includes('above the measured floor') &&
        reading.includes('the cut (or the search window) is the suspect') &&
        reading.includes(`texture ${l.texture}`) &&
        detail.endsWith(reading) &&
        cli.stdout.includes(reading) &&
        guide.includes(reading);
      say(
        'PO21_A_LEGIBLE_PART_THAT_IS_REFUSED_NAMES_THE_CUT_AS_THE_SUSPECT',
        ok,
        loudPart === undefined
          ? 'loud.png is not in the report'
          : `${loudPart.refusal?.reason ?? 'accepted'} floor=${l?.floor ?? 'n/a'} span=${l?.span ?? 'n/a'}; ` +
              `in the detail: ${detail.endsWith(reading) && reading !== ''}, quoted in §11.5: ` +
              `${guide.includes(reading) && reading !== ''}; ${JSON.stringify(reading)}`,
        'the other half of the same sentence: a part with size and texture to spare that still matched nowhere is ' +
          'evidence about the cut, and calling it "too plain" would send the user to the wrong remedy',
      );
    }
    rmSync(dir, { recursive: true, force: true });
  }
}
