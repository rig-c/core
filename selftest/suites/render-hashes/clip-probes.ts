import type { ProbeDirs } from '../../support/probe-refusal.ts';
import { runCli } from '../../support/run-cli.ts';
import { harnessTemp } from '../../support/harness-temp.ts';
import { writeProbeRig } from '../../support/probe-rig.ts';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Plate } from '../../../tools/plate.ts';
import { SLIDE_MOTION } from '../../support/slide-probe-motion.ts';

/**
 * `RC08`'s probe (issue #964): a textured 96×72 region and two markers under a
 * clip on its own bone, ending at `marker`, the block sliding and turning and the
 * mask turning across one second. The art varies in every channel from texel to
 * texel, with a periodic alpha, so a UV a few float32 steps off moves a pixel.
 */
export function writeClipPixelProbe(polygon: number[], flags: { inverse?: boolean; convex?: boolean; rotation?: number; scale?: number } = {}): { dir: string; outDir: string; status: number | null; stderr: string } {
  const dir = mkdtempSync(join(harnessTemp(), 'rigc-clip-pixels-'));
  const art = (name: string, w: number, h: number, seed: number): void => {
    const plate = new Plate(w, h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        plate.set(x, y, [
          Math.round(127 + 120 * Math.sin(x * 0.37 + y * 0.11 + seed)),
          Math.round(127 + 120 * Math.sin(x * 0.13 - y * 0.29 + 2 * seed)),
          (x * 7 + y * 13 + seed * 50) % 256,
          (x + y) % 17 === 0 ? 120 : 255,
        ]);
      }
    }
    plate.set(0, 0, [0, 0, 0, 0]);
    plate.writePng(join(dir, name));
  };
  art('block.png', 96, 72, 1);
  art('marker.png', 40, 40, 2);
  const clip: Record<string, unknown> = { type: 'clipping', vertexCount: polygon.length / 2, vertices: polygon, end: 'marker', ...(flags.inverse === true ? { inverse: true } : {}), ...(flags.convex === true ? { convex: true } : {}) };
  const rigPath = join(dir, 'probe.rig.json');
  const motionPath = join(dir, 'probe.motion.json');
  writeFileSync(rigPath, `${JSON.stringify({
    spec: 'rigc-rig/1', name: 'clip_probe', skeleton: { width: 160, height: 160 },
    bones: [{ name: 'root' }, { name: 'mask', parent: 'root', x: 0, y: 0, length: 10, rotation: flags.rotation ?? 0, scaleX: flags.scale ?? 1, scaleY: flags.scale ?? 1 }, { name: 'block', parent: 'root', x: 0, y: 0, length: 12 }],
    slots: [{ name: 'mask', bone: 'mask', attachment: 'mask' }, { name: 'block', bone: 'block', attachment: 'block' }, { name: 'marker', bone: 'block', attachment: 'marker' }, { name: 'after', bone: 'root', attachment: 'after' }],
    skins: { default: { block: { block: { image: 'block.png' } }, marker: { marker: { image: 'marker.png', x: 20, y: 10 } }, after: { after: { image: 'marker.png', x: -50, y: -50 } }, mask: { mask: clip } } },
  }, null, 2)}\n`);
  writeFileSync(motionPath, `${JSON.stringify({
    spec: 'rigc-motion/1', archetype: 'clip_probe', cut: 'clip_probe', easings: {},
    animations: { slide: { duration: 1, loop: false, tracks: [
      { bone: 'block', property: 'translatex', keys: [{ t: 0, v: [-30] }, { t: 1, v: [30] }] },
      { bone: 'block', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 1, v: [75] }] },
      { bone: 'mask', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 1, v: [-40] }] },
    ] } },
  }, null, 2)}\n`);
  const outDir = join(dir, 'spine');
  const build = runCli(['build', '--rig', rigPath, '--motion', motionPath, '--images', dir, '--out', outDir, '--copy-images']);
  return { dir, outDir, status: build.status, stderr: build.stderr };
}

/** The probe rig with a clipping slot over `block` whose polygon is `polygon` — `RC04`'s, built through the CLI. */
export function writePolygonClipProbe(polygon: number[]): { dirs: ProbeDirs; status: number | null; stderr: string } {
  const dirs = writeProbeRig({
    slots: [
      { name: 'mask', bone: 'block', attachment: 'mask' },
      { name: 'block', bone: 'block', attachment: 'block' },
      { name: 'marker', bone: 'block', attachment: 'marker' },
    ],
    skins: {
      default: {
        block: { block: { image: 'block.png' } },
        marker: { marker: { image: 'marker.png' } },
        mask: { mask: { type: 'clipping', vertexCount: polygon.length / 2, vertices: polygon, end: 'block' } },
      },
    },
  });
  const motionPath = join(dirs.dir, 'probe.motion.json');
  writeFileSync(motionPath, `${JSON.stringify(SLIDE_MOTION, null, 2)}\n`);
  const build = runCli(['build', '--rig', dirs.rigPath, '--motion', motionPath, '--images', dirs.dir, '--out', dirs.outDir, '--copy-images']);
  return { dirs, status: build.status, stderr: build.stderr };
}
