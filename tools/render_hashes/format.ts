/**
 * Pixel hashing and canonical `render-hashes/1` serialization helpers.
 */
import { createHash } from 'node:crypto';
import type { StageEntry } from '../emit_hashes.ts';
import { decodePng } from '../plate.ts';
import type { PixelHash, RenderFile, RenderHashesDocument } from './types.ts';

/** SHA-256 over width, height (u32 big-endian each) and the RGBA rows `decodePng` returns. */
export function pixelHash(png: Uint8Array): PixelHash {
  const plate = decodePng(png);
  const head = new Uint8Array(8);
  const view = new DataView(head.buffer);
  view.setUint32(0, plate.width);
  view.setUint32(4, plate.height);
  return { width: plate.width, height: plate.height, sha256: createHash('sha256').update(head).update(plate.data).digest('hex') };
}

/** A run as the tracked base records it: every PNG's pixel hash alone, the framing numbers left out. */
export function pixelsOnly(doc: RenderHashesDocument): RenderHashesDocument {
  return {
    ...doc,
    recipes: doc.recipes.map((r) => ({
      ...r,
      framing: null,
      files: r.files.flatMap((f): RenderFile[] => (f.pixels === undefined ? [] : [{ path: f.path, pixels: f.pixels }])),
    })),
  };
}

/** One file with its keys in the fixed order, and only the ones it carries. */
function fileText(f: RenderFile): RenderFile {
  return {
    path: f.path,
    ...(f.size === undefined ? {} : { size: f.size }),
    ...(f.sha256 === undefined ? {} : { sha256: f.sha256 }),
    ...(f.pixels === undefined ? {} : { pixels: { width: f.pixels.width, height: f.pixels.height, sha256: f.pixels.sha256 } }),
  };
}

export function renderHashesText(doc: RenderHashesDocument): string {
  const ordered: RenderHashesDocument = {
    spec: doc.spec,
    render: doc.render,
    recipes: doc.recipes.map((r) => ({
      name: r.name,
      stage: r.stage.map((s: StageEntry) => ({ from: s.from, to: s.to })),
      commands: r.commands,
      exits: r.exits,
      renderExit: r.renderExit,
      framing: r.framing === null ? null : { x: r.framing.x, y: r.framing.y, width: r.framing.width, height: r.framing.height, scale: r.framing.scale, pixelWidth: r.framing.pixelWidth, pixelHeight: r.framing.pixelHeight },
      files: r.files.map(fileText),
    })),
  };
  return `${JSON.stringify(ordered, null, 2)}\n`;
}
