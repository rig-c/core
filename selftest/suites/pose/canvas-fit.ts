import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { estimatePose } from '../../../src/pose.ts';
import { Plate } from '../../../tools/plate.ts';
import { harnessTemp } from '../../support/harness-temp.ts';
import { type Say } from './prepare-pose.ts';

export function canvasFit(say: Say): void {
  const dir = mkdtempSync(join(harnessTemp(), 'rigc-pose-canvas-fit-'));
  try {
    const bar = new Plate(37, 7);
    for (let y = 0; y < bar.height; y++) for (let x = 0; x < bar.width; x++) {
      bar.set(x, y, [20 + (Math.floor(x / 4) * 71 % 225), 40 + (y * 53 % 210), (x * 39 + y * 21) % 256, 255]);
    }
    const barPath = join(dir, 'bar.png');
    bar.writePng(barPath);
    const frame = new Plate(35, 35);
    const center = frame.width / 2;
    // Here the bar's rotated width and height are both (37 + 7) / sqrt(2).
    // Paint that placement directly, sampling the bar at each pixel center.
    for (let y = 0; y < frame.height; y++) for (let x = 0; x < frame.width; x++) {
      const dx = x + 0.5 - center;
      const dy = y + 0.5 - center;
      const px = Math.floor((dx + dy) / Math.SQRT2 + bar.width / 2);
      const py = Math.floor((dy - dx) / Math.SQRT2 + bar.height / 2);
      if (px >= 0 && px < bar.width && py >= 0 && py < bar.height) frame.set(x, y, bar.get(px, py));
    }
    const framePath = join(dir, 'frame.png');
    frame.writePng(framePath);

    const impossible = [[51, 7], [36, 36]].map(([width, height]) => {
      const path = join(dir, `solid-${width}x${height}.png`);
      const plate = new Plate(width, height);
      plate.rect(0, 0, width, height, [31, 65, 98, 255]);
      plate.writePng(path);
      return path;
    });
    const [diagonal, ...oversized] = estimatePose({
      imagesDir: dir, framePath, parts: [barPath, ...impossible],
      scale: { min: 1, max: 1 }, rotation: { minDeg: 45, maxDeg: 45 },
    }).parts;
    const best = diagonal.placement;
    const placed = diagonal.refusal === null && best !== null &&
      Math.abs(best.x - center) <= 0.1 && Math.abs(best.y - center) <= 0.1 &&
      best.rotationDeg === 45 && best.offCanvas === 0;
    const refused = oversized.every((part) => part.refusal?.reason === 'larger-than-canvas' && part.placement === null && part.coarse === null);
    say(
      'PO44_AN_OBLIQUE_PART_CAN_FIT_WHEN_BOTH_AXIS_ALIGNED_ORIENTATIONS_FAIL',
      placed && refused,
      `diagonal: ${diagonal.refusal?.detail ?? JSON.stringify(best)}; oversized: ${oversized.map((part) => part.refusal?.reason).join(', ')}`,
      'a part can fit diagonally while neither axis-aligned orientation fits. A part longer than the canvas diagonal ' +
        'or with more material area than the canvas still refuses before searching.',
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
