import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isRecord } from './fields.ts';

/** Reflex turns of the world's own doubles, winding independent; straight turns are not reflex. */
function reflexVertices(polygon: readonly number[]): number {
  if (polygon.length % 2 !== 0) {
    throw new Error(`clip polygon has odd coordinate count (${polygon.length})`);
  }
  const n = polygon.length / 2;
  let area2 = 0;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    area2 += polygon[2 * i] * polygon[2 * j + 1] - polygon[2 * j] * polygon[2 * i + 1];
  }
  const winding = Math.sign(area2);
  if (winding === 0) return 0;
  let count = 0;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const k = (i + 2) % n;
    const turn =
      (polygon[2 * j] - polygon[2 * i]) * (polygon[2 * k + 1] - polygon[2 * j + 1]) -
      (polygon[2 * j + 1] - polygon[2 * i + 1]) * (polygon[2 * k] - polygon[2 * j]);
    if (turn !== 0 && Math.sign(turn) !== winding) count++;
  }
  return count;
}

/**
 * Report editor-added `convex: true` flags on concave clipping attachments (issue #1630).
 * Imports `src/render.ts` lazily so no-editor/trial/read refusals need no runtime.
 */
export async function addedConvexClipFailures(
  buildSkeleton: Record<string, unknown>,
  exportedSkeleton: Record<string, unknown>,
  buildPath: string,
  buildDir: string,
): Promise<string[]> {
  const before = Array.isArray(buildSkeleton.skins) ? buildSkeleton.skins : [];
  const after = Array.isArray(exportedSkeleton.skins) ? exportedSkeleton.skins : [];
  const candidates: Array<{ skin: string; slot: string; attachment: string; end: string | null }> = [];
  for (const skin of after) {
    if (!isRecord(skin) || typeof skin.name !== 'string') continue;
    const originalSkin = before.find((s): s is Record<string, unknown> => isRecord(s) && s.name === skin.name);
    const attachmentsBySlot = isRecord(skin.attachments) ? skin.attachments : {};
    const origBySlot = originalSkin && isRecord(originalSkin.attachments) ? originalSkin.attachments : undefined;
    for (const [slot, attachments] of Object.entries(attachmentsBySlot)) {
      if (!isRecord(attachments)) continue;
      const originals = origBySlot && Object.hasOwn(origBySlot, slot) && isRecord(origBySlot[slot])
        ? origBySlot[slot]
        : undefined;
      for (const [attachment, clip] of Object.entries(attachments)) {
        if (!isRecord(clip)) continue;
        const original = originals && Object.hasOwn(originals, attachment) && isRecord(originals[attachment])
          ? originals[attachment]
          : undefined;
        if (clip.type === 'clipping' && clip.convex === true && original?.type === 'clipping' && original.convex !== true) {
          candidates.push({
            skin: skin.name,
            slot,
            attachment,
            end: typeof original.end === 'string' ? original.end : null,
          });
        }
      }
    }
  }
  if (candidates.length === 0) return [];
  const { posableFromText, setupClipPolygon } = await import('../../src/render.ts');
  const atlas = readdirSync(buildDir).filter((name) => name.endsWith('.atlas')).sort()[0];
  if (atlas === undefined) throw new Error(`no .atlas file in ${buildDir}`);
  const { data } = posableFromText(readFileSync(buildPath, 'utf8'), readFileSync(join(buildDir, atlas), 'utf8'), buildDir);
  const lines: string[] = [];
  for (const candidate of candidates) {
    const polygon = setupClipPolygon(data, candidate.skin, candidate.slot, candidate.attachment);
    const reflex = reflexVertices(polygon);
    if (reflex > 0) {
      lines.push(
        `  FAIL  EDITOR_ADDED_CONVEX_ON_CONCAVE_CLIP skin ${JSON.stringify(candidate.skin)} slot ${JSON.stringify(candidate.slot)} ` +
          `attachment ${JSON.stringify(candidate.attachment)} end ${JSON.stringify(candidate.end)}: export convex=true, build convex is not true; ` +
          `setup reflex vertices=${reflex}; the editor's export clips with the convex hull of the authored concave polygon`,
      );
    }
  }
  return lines;
}
