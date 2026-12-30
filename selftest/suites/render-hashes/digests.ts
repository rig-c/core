import { isRenderRunRecord } from '../../../src/cli/run_stamp.ts';
import { overlapsFileOf, overlapsOf, overlapsText } from '../../../src/overlaps.ts';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  BACKGROUND,
  framingViewport,
  geometryFileOf,
  geometryText,
  PROTOCOL_FPS,
  renderFrame,
  sampleAll,
  sampleAnimation,
  sampleSetupPose,
  contactSheet,
  SHEET_TILE,
  type Frame,
  type Poser,
} from '../../../src/render.ts';
import { Plate } from '../../../tools/plate.ts';

/**
 * Everything one poser draws and writes for one built skeleton, as digests by
 * name: the framing box, every frame's pixels and every contact sheet at the
 * protocol rate, each set's geometry file and bone snapshots, the setup pose
 * drawn over the same box, and the texture-carrying pieces of the setup pose
 * and of the first animation — the surface `rigc render` and `check` read.
 */
export function posedDigests(poser: Poser, pages: Map<string, Plate>, skin: string | undefined, maxSide = 256): Map<string, string> {
  const out = new Map<string, string>();
  const sha = (bytes: Uint8Array | string): string => createHash('sha256').update(bytes).digest('hex');
  const opts = skin === undefined ? undefined : { skin };
  const viewport = framingViewport(poser, maxSide, opts);
  out.set('framing', JSON.stringify(viewport));
  if (viewport === null) return out;
  const sets = sampleAll(poser, PROTOCOL_FPS, { ...opts, bones: true, geometry: true });
  for (const [name, frames] of sets) {
    frames.forEach((frame, i) => out.set(`${name}/f${i}`, sha(renderFrame(frame, pages, viewport, BACKGROUND).data)));
    if (frames.length > 1) out.set(`${name}/sheet`, sha(contactSheet(frames, pages, viewport, SHEET_TILE).data));
    const animation = poser.animations.length === 0 ? null : name;
    out.set(`${name}/geometry`, sha(geometryText(geometryFileOf(poser, animation, PROTOCOL_FPS, frames, viewport, skin))));
    out.set(`${name}/bones`, sha(JSON.stringify(frames.map((f) => f.bones ?? null))));
    // The overlap reading (issue #1480 Bar 4): who covers whom, read off the pieces this poser drew, so the two posers agree pair for pair.
    out.set(`${name}/overlaps`, sha(overlapsText(overlapsFileOf(animation, PROTOCOL_FPS, skin, overlapsOf(frames, pages, viewport)))));
  }
  out.set('setup', sha(renderFrame(sampleSetupPose(poser, opts)[0], pages, viewport, BACKGROUND).data));
  const plain = (frames: Frame[]): string =>
    JSON.stringify(frames.map((f) => f.pieces.map((p) => ({ ...p, uvs: Array.from(p.uvs), ...(p.kind === 'mesh' ? { triangles: Array.from(p.triangles) } : {}) }))));
  out.set('texture/setup', sha(plain(sampleSetupPose(poser, { ...opts, texture: true }))));
  // By name, not by position: the core lists the model's animation order and spine-core the file's (the editor's), which differ on five gallery rows.
  const first = poser.animations.map((a) => a.name).sort()[0];
  if (first !== undefined) out.set(`texture/${first}`, sha(plain(sampleAnimation(poser, first, PROTOCOL_FPS, { ...opts, texture: true }))));
  return out;
}

/** The names two digest maps disagree on, first `limit` of them. */
export function digestDifferences(a: Map<string, string>, b: Map<string, string>, limit = 6): string[] {
  const keys = [...new Set([...a.keys(), ...b.keys()])];
  return keys.filter((k) => a.get(k) !== b.get(k)).slice(0, limit);
}

/** A render's `poser` line, without its gutter — what `rigc render` said posed it. */
export function poserLine(stdout: string): string {
  return stdout.split('\n').find((l) => l.startsWith('  ..    poser    '))?.slice('  ..    poser    '.length) ?? '(no poser line)';
}

/** Every file under `dir` but a render's receipt, and its bytes' digest, by relative path — two render directories compared file by file. */
export function dirDigests(dir: string): Map<string, string> {
  const out = new Map<string, string>();
  const walk = (at: string): void => {
    if (!existsSync(at)) return;
    for (const entry of readdirSync(at, { withFileTypes: true }).sort((x, y) => (x.name < y.name ? -1 : x.name > y.name ? 1 : 0))) {
      const full = join(at, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (!isRenderRunRecord(full.slice(dir.length + 1))) out.set(full.slice(dir.length + 1), createHash('sha256').update(readFileSync(full)).digest('hex'));
    }
  };
  walk(dir);
  return out;
}
