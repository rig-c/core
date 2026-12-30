import { createHash } from 'node:crypto';

// --- #968 the Spine file the document was written beside: begin ---
/**
 * The document's last section, `spine`: `{ "sha256": "<64 lowercase hex>" }`,
 * the SHA-256 of the exact bytes `build` writes to `skeleton.json` in the same
 * run (the UTF-8 of `skeletonText`, as `writeFileSync` writes it).
 *
 * ⭐ Why it exists (issue #968). `build` writes the Spine pair and this document
 * as one output, and `rigc render` poses the document through rigc's own core
 * when it finds one beside the skeleton. Nothing else ties the two files: a
 * `skeleton.json` edited by hand after the build, beside the document it was
 * built with, was drawn from the document — the build's rig, not the file the
 * render was pointed at (the `RF89`/`RF91`/`RF93` plants, exit 0 where the
 * Spine file refuses). The render takes the core only when the file beside the
 * document hashes to this value, and names the mismatch otherwise.
 *
 * Named `spine.sha256` rather than a top-level `skeletonSha256`: the section
 * is the document's statement about the Spine output it was written with, a
 * digest of it and nothing about the rig, so it sits apart from the model's
 * fields and after them; and an object leaves the atlas's digest a field to
 * add, not a second section. The file's NAME is not recorded — `build` always
 * writes `skeleton.json` beside this document, and a copied pair keeps both.
 *
 * Deterministic because the Spine file is (`A18` compares a second compile's
 * bytes), so two builds and two platforms write the same value wherever their
 * Spine files agree.
 */
export function spineFileSha256(skeletonText: string | Uint8Array): string {
  return createHash('sha256').update(skeletonText).digest('hex');
}
// --- #968 the Spine file the document was written beside: end ---
