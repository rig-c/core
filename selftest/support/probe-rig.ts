import { mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Plate, type RGBA } from '../../tools/plate.ts';
import { harnessTemp } from './harness-temp.ts';
import type { ProbeDirs } from './probe-refusal.ts';

/** A tiny opaque PNG. Size and colour are arbitrary; only "it is a real file" is load-bearing. */
function writeProbePng(path: string, width: number, height: number, colour: RGBA): void {
  const plate = new Plate(width, height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) plate.set(x, y, colour);
  plate.writePng(path);
}

/**
 * `writeProbePng` with its top-left texel clear: the art of a part that is drawn
 * OVER something. An overlay that is opaque in every texel paints a solid
 * rectangle, which is exactly what `A19` refuses — and since issue #777 it
 * refuses it on the loose route too, where the file's colour type alone used to
 * pass it. One texel is the smallest statement that the part can draw a
 * transparent pixel, and the corner is the one no probe here samples.
 */
function writeOverlayProbePng(path: string, width: number, height: number, colour: RGBA): void {
  const plate = new Plate(width, height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) plate.set(x, y, colour);
  plate.set(0, 0, [colour[0], colour[1], colour[2], 0]);
  plate.writePng(path);
}

/**
 * A two-slot rig spec plus its art, written fresh into a temp directory.
 *
 * `extra` is merged over the spec, so a suite that needs one more block — an
 * `events` table, an attachment the base probe does not carry — states just that
 * block instead of forking a second near-identical rig. The base spec stays the
 * one every other suite already runs against.
 */
function writeProbeRig(extra: Record<string, unknown> = {}): ProbeDirs {
  const dir = mkdtempSync(join(harnessTemp(), 'rigc-static-'));
  writeOverlayProbePng(join(dir, 'block.png'), 12, 8, [40, 60, 90, 255]);
  writeOverlayProbePng(join(dir, 'marker.png'), 6, 6, [180, 70, 50, 255]);
  const rigPath = join(dir, 'probe.rig.json');
  writeFileSync(
    rigPath,
    `${JSON.stringify(
      {
        spec: 'rigc-rig/1',
        name: 'static_probe',
        skeleton: { width: 64, height: 64 },
        bones: [{ name: 'root' }, { name: 'block', parent: 'root', x: 0, y: 0, length: 12 }],
        slots: [
          { name: 'block', bone: 'block', attachment: 'block' },
          { name: 'marker', bone: 'block', attachment: 'marker' },
        ],
        skins: {
          default: {
            block: { block: { image: 'block.png' } },
            marker: { marker: { image: 'marker.png' } },
          },
        },
        ...extra,
      },
      null,
      2,
    )}\n`,
  );
  return { dir, rigPath, outDir: join(dir, 'spine') };
}

export { writeOverlayProbePng, writeProbeRig, writeProbePng };
