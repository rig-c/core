import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { MODEL_DOCUMENT_FILE, MODEL_DOCUMENT_SPEC } from '../../src/model.ts';
import { BASE_FILE, type HashesDocument } from '../../tools/emit_hashes.ts';
import { ROOT } from './root.ts';

/** The hashes command in a child process, as a caller runs it. */
function runHashes(args: string[]): { status: number | null; stdout: string; stderr: string } {
  const result = spawnSync(process.execPath, ['tools/emit_hashes.ts', ...args], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

/**
 * `after` as a base taken before two cuts to the model document reads it: with
 * `skeleton.model.json` taken out of every row whose `base` row does not carry
 * it (issue #922 made `build` write it), and, on a row whose base DOES carry it
 * and whose document differs, the document re-hashed with every region's atlas
 * rectangle removed (`withoutAtlasRects`, issue #935), with its `pages`
 * section removed and its spec set back to `/1` (`withoutPages`, issue
 * #1016), or both — standing in for the written one only when a re-hash
 * equals the base's to the byte.
 *
 * ⚠️ This is what lets the step-1 byte-identity gates (`MB07`, `MV09`, `MS12`,
 * `MA12`) keep meaning "the Spine bytes did not move" against a base older
 * than the document, its rectangles or its pages. It excuses exactly those
 * three changes and nothing else: `MD07` holds that the difference from a base
 * without the document is EXACTLY that one file on every row, and a document
 * that differs in any other byte than the rectangles keeps its own hash here
 * and reads DIFF. (`MG07` held the transition itself — every row of a base
 * with the document differing by exactly the rectangles — until issue #952
 * retired it: the document has moved since #935 for other reasons, so no base
 * producible from the tree reads green on it, and a hash document cannot say
 * whether its base already carries the rectangles.)
 *
 * `gateWork` is the `--work` directory the `after` run was given: its
 * per-recipe directories are numbered in the order of the recipes file, which
 * every caller writes from `base`'s rows in `base`'s order — `after`'s order,
 * since both documents sort their recipes by name. A mapping that were wrong
 * would re-hash another row's document, which matches no base, so it cannot
 * excuse anything.
 */
function withoutAddedModelDocument(base: HashesDocument, after: HashesDocument, gateWork: string): HashesDocument {
  const baseDocument = new Map(base.recipes.map((r) => [r.name, r.files.find((f) => f.path === MODEL_DOCUMENT_FILE)] as const));
  const dirs = existsSync(gateWork) ? readdirSync(gateWork).filter((d) => /^\d+$/.test(d)).sort() : [];
  return {
    ...after,
    recipes: after.recipes.map((r, i) => {
      if (!baseDocument.has(r.name)) return r;
      const was = baseDocument.get(r.name);
      if (was === undefined) return { ...r, files: r.files.filter((f) => f.path !== MODEL_DOCUMENT_FILE) };
      const now = r.files.find((f) => f.path === MODEL_DOCUMENT_FILE);
      if (now === undefined || now.sha256 === was.sha256 || dirs.length !== after.recipes.length) return r;
      const written = join(gateWork, dirs[i], 'out', MODEL_DOCUMENT_FILE);
      if (!existsSync(written)) return r;
      // The three transitions excused, in the order they happened: #1026's stage, editor order and page flags (with its spec), then #1016's pages (with its), then #935's rectangles.
      const text = readFileSync(written, 'utf8');
      const unpaged = withoutPages(text);
      const candidates = [withoutStated(text), unpaged, unpaged === null ? null : withoutAtlasRects(unpaged)];
      for (const stripped of candidates) {
        if (stripped === null) continue;
        const bytes = Buffer.from(stripped, 'utf8');
        const sha256 = createHash('sha256').update(bytes).digest('hex');
        if (sha256 === was.sha256) return { ...r, files: r.files.map((f) => (f === now ? { path: f.path, size: bytes.length, sha256 } : f)) };
      }
      return r;
    }),
  };
}

/**
 * A `rigc-compiled/1` text with every region record's `atlas` and every region
 * sequence's `atlas` removed, spelled back the way `modelDocument` spells —
 * the document as it was before issue #935 added the rectangles — or `null`
 * when the text is not a document with skins to walk, or is not what it parses
 * to spelled back (`MD01` holds that every written document is), so that no
 * difference in spelling alone can be excused.
 */
function withoutAtlasRects(text: string): string | null {
  let doc: unknown;
  try {
    doc = JSON.parse(text);
  } catch {
    return null;
  }
  // A text that is not its own spelling would be re-spelled below, and a difference in spelling alone excused.
  if (`${JSON.stringify(doc, null, 2)}\n` !== text) return null;
  const skins = (doc as { skins?: unknown }).skins;
  if (!Array.isArray(skins)) return null;
  for (const skin of skins as Array<{ attachments?: Record<string, Record<string, Record<string, unknown>>> }>) {
    for (const table of Object.values(skin.attachments ?? {})) {
      for (const record of Object.values(table)) {
        if (record.kind !== 'region') continue;
        delete record.atlas;
        const sequence = record.sequence as Record<string, unknown> | undefined;
        if (sequence !== undefined) delete sequence.atlas;
      }
    }
  }
  return `${JSON.stringify(doc, null, 2)}\n`;
}

/**
 * A `rigc-compiled/3` text with its `stage` and `editorOrder` sections and
 * every page's `pma` and `scale` removed and its `spec` set back to
 * `rigc-compiled/2`, spelled back the way `modelDocument` spells — the
 * document as it was before issue #1026 — or `null` when the text is not a
 * `/3` document carrying all of them, or is not what it parses to spelled back.
 */
function withoutStated(text: string): string | null {
  let doc: unknown;
  try {
    doc = JSON.parse(text);
  } catch {
    return null;
  }
  if (`${JSON.stringify(doc, null, 2)}\n` !== text) return null;
  const record = doc as Record<string, unknown>;
  if (record.spec !== MODEL_DOCUMENT_SPEC || !('stage' in record) || !('editorOrder' in record) || !Array.isArray(record.pages)) return null;
  const pages = record.pages as Array<Record<string, unknown>>;
  if (pages.some((page) => !('pma' in page) || !('scale' in page))) return null;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(record)) {
    if (key === 'stage' || key === 'editorOrder') continue;
    out[key] = key === 'spec' ? 'rigc-compiled/2' : key === 'pages' ? pages.map(({ pma: _pma, scale: _scale, ...page }) => page) : value;
  }
  return `${JSON.stringify(out, null, 2)}\n`;
}

/**
 * A `rigc-compiled/2` text — or a `/3` one, first taken back to `/2`
 * (`withoutStated`) — with its `pages` section removed and its `spec` set back
 * to `rigc-compiled/1`, spelled back the way `modelDocument` spells — the
 * document as it was before issue #1016 — or `null` when the text is not such
 * a document with a `pages` section, or is not what it parses to spelled back.
 */
function withoutPages(given: string): string | null {
  let text = given;
  let doc: unknown;
  try {
    doc = JSON.parse(text);
  } catch {
    return null;
  }
  if (`${JSON.stringify(doc, null, 2)}\n` !== text) return null;
  if ((doc as Record<string, unknown>).spec === MODEL_DOCUMENT_SPEC) {
    const v2 = withoutStated(text);
    if (v2 === null) return null;
    text = v2;
    doc = JSON.parse(text);
  }
  const record = doc as Record<string, unknown>;
  if (record.spec !== 'rigc-compiled/2' || !('pages' in record)) return null;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(record)) if (key !== 'pages') out[key] = key === 'spec' ? 'rigc-compiled/1' : value;
  return `${JSON.stringify(out, null, 2)}\n`;
}

/**
 * The base hash document the step-1 gates (`MB07`, `MV09`, `MS12`, `MA12`,
 * `MD07`) hold this tree's builds to (issue #930): the one
 * `RIGC_EMIT_HASHES_BASE` names when it names one — a fuller document, the
 * fetched exports' rows included — else the tracked gallery base
 * `tools/emit_hashes.base.json`, else none, which each gate prints as a HOLE.
 *
 * ⚠️ Until #930 CI named none, so all five were a SKIP and a HOLE on every CI
 * run, and a HOLE on every run cannot be told from one that matters. The
 * tracked base carries the gallery's rows only, because `examples/` is not in
 * CI; `EH06` holds it to what `tools/emit_hashes.ts base` writes on this tree,
 * so a gate reading it reads this tree's own record, not a stale copy. It
 * carries the Spine files only (`skeleton.json` and the atlas), because the
 * model document was measured to differ across machines (the tool's `## base`
 * says where); `withoutAddedModelDocument` then holds the four identity gates
 * to the Spine files, and `MD07` reads it in its original sense — every row
 * differs by exactly the added document.
 */
function gateBase(): { path: string; shown: string } | null {
  const named = process.env.RIGC_EMIT_HASHES_BASE;
  if (named !== undefined && named !== '') return { path: resolve(named), shown: named };
  const tracked = resolve(ROOT, BASE_FILE);
  return existsSync(tracked) ? { path: tracked, shown: `${BASE_FILE} (the tracked gallery base; RIGC_EMIT_HASHES_BASE unset)` } : null;
}

export { gateBase, runHashes, withoutAddedModelDocument, withoutAtlasRects, withoutPages, withoutStated };
