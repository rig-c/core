import type { ProbeDirs } from './probe-refusal.ts';
import { writeProbePng } from './probe-rig.ts';
import { join } from 'node:path';
import { DEFAULT_PADDING } from '../../src/atlas.ts';
import { readPlate, Plate } from '../../tools/plate.ts';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { harnessTemp } from './harness-temp.ts';

/**
 * The probe rig's two parts rewritten opaque in every texel — the art the
 * packer suite's A19 negatives name on a shared page. The rig's own art keeps
 * one clear texel each (`writeOverlayProbePng`), because a correct rig's
 * overlays can draw a transparent pixel and every other suite gates it as one.
 */
function writeOpaqueProbeArt(dirs: ProbeDirs): void {
  writeProbePng(join(dirs.dir, 'block.png'), 12, 8, [40, 60, 90, 255]);
  writeProbePng(join(dirs.dir, 'marker.png'), 6, 6, [180, 70, 50, 255]);
}

/**
 * The same loose parts on ONE page, each trimmed to its own bounds and turned by
 * `degrees` — the shape a foreign pack routinely has and rigc's own packer never
 * writes (issue #570).
 *
 * 🔒 It lives HERE and not in `src/atlas.ts`, because `PACK_NO_ROTATE` is a
 * promise about what rigc emits and this file must not be able to weaken it. The
 * product packer still cannot turn a region; this is a fixture that arranges
 * bytes the way somebody else's packer would, so that the reader has something
 * foreign to be measured against without a foreign file in the repository.
 *
 * The trim is the part's own non-zero bounds, and *non-zero* rather than
 * *opaque*: a plate can carry colour under `alpha: 0`, and trimming on alpha
 * alone threw those bytes away and then reported the lift that recovered them as
 * a mismatch — 4 of 5 fixture parts, at `rotate: 0`, where nothing had turned at
 * all.
 *
 * `label` writes a `rotate:` line that may LIE about the turn the pixels
 * actually took. That is PK30's negative leg and nothing else: it is how a
 * control shows that the figure it prints depends on reading the turn right,
 * rather than asserting that it does.
 */
function turnedPack(
  parts: ReadonlyArray<{ region: string; absPath: string }>,
  degrees: number,
  label: number = degrees,
  under?: string,
): { dir: string; atlasPath: string; pageName: string } {
  const gap = DEFAULT_PADDING * 2;
  const laid = parts.map((part) => {
    const plate = readPlate(part.absPath);
    let left = plate.width;
    let top = plate.height;
    let right = -1;
    let bottom = -1;
    for (let y = 0; y < plate.height; y++) {
      for (let x = 0; x < plate.width; x++) {
        if (plate.get(x, y).every((c) => c === 0)) continue;
        if (x < left) left = x;
        if (x > right) right = x;
        if (y < top) top = y;
        if (y > bottom) bottom = y;
      }
    }
    if (right < left || bottom < top) {
      left = 0;
      top = 0;
      right = plate.width - 1;
      bottom = plate.height - 1;
    }
    const w = right - left + 1;
    const h = bottom - top + 1;
    const turned = degrees === 90 || degrees === 270;
    return { region: part.region, plate, left, top, w, h, footW: turned ? h : w, footH: turned ? w : h };
  });
  const pageWidth = Math.max(...laid.map((p) => p.footW)) + gap * 2;
  const pageHeight = laid.reduce((sum, p) => sum + p.footH + gap, gap);
  const page = new Plate(pageWidth, pageHeight);
  const lines = ['turned.png', `\tsize: ${pageWidth}, ${pageHeight}`, '\tfilter: Linear, Linear'];
  let at = gap;
  for (const p of laid) {
    for (let y = 0; y < p.h; y++) {
      for (let x = 0; x < p.w; x++) {
        const texel = p.plate.get(p.left + x, p.top + y);
        if (degrees === 90) page.set(gap + y, at + p.w - 1 - x, texel);
        else if (degrees === 180) page.set(gap + p.w - 1 - x, at + p.h - 1 - y, texel);
        else if (degrees === 270) page.set(gap + p.h - 1 - y, at + x, texel);
        else page.set(gap + x, at + y, texel);
      }
    }
    lines.push(
      p.region,
      // `bounds` is the kept rectangle in the DRAWING's orientation and
      // `offsets` is the trim from its left and its BOTTOM, then the untrimmed
      // size — the format's own meanings, which is why the page footprint above
      // is the transpose at a quarter turn and this line is not.
      `\tbounds: ${gap}, ${at}, ${p.w}, ${p.h}`,
      `\toffsets: ${p.left}, ${p.plate.height - (p.top + p.h)}, ${p.plate.width}, ${p.plate.height}`,
      `\trotate: ${label}`,
    );
    at += p.footH + gap;
  }
  // `under`: the rig's own directory, for a caller that builds through the pack from beside it — the pack is written to a
  // directory named by its turn and label inside it, so the page name spells no temp directory (issue #1127).
  const dir = under === undefined ? mkdtempSync(join(harnessTemp(), `rigc-turned${degrees}-`)) : join(under, `turned${degrees}_${label}`);
  mkdirSync(dir, { recursive: true });
  page.writePng(join(dir, 'turned.png'));
  const atlasPath = join(dir, 'turned.atlas');
  writeFileSync(atlasPath, `${lines.join('\n')}\n`);
  return { dir, atlasPath, pageName: 'turned.png' };
}

export { turnedPack, writeOpaqueProbeArt };
