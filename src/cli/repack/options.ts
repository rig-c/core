import { type IngestStage } from '../../ingest.ts';
import { MODEL_DOCUMENT_FILE } from '../../model.ts';
import { RepackError } from '../../repack/contract.ts';
import { UsageError } from '../args.ts';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

/**
 * The switch that writes a rebuild whose skeleton differs from the input's
 * (issue #1169's follow-up). Default off: check (b) refuses a difference, and
 * the refusal names this flag. A general acceptance rather than a switch for one
 * field, because the command cannot know WHY a skeleton differs — only where —
 * and every path is printed when it is accepted.
 */
export const ACCEPT_FLAG = 'accept-skeleton-differences';

/**
 * The switch that writes `skeleton.model.json` alone, for the atlas and pages
 * as they stand (issue #1339): `build --atlas-in` over the input atlas in place
 * of the lift and `build --pack`, nothing written but the document.
 */
export const KEEP_PAGES_FLAG = 'keep-pages';

/** `--stage x,y,w,h`, read as `ingest` reads it. */
export function readStageFlag(raw: string | undefined): IngestStage | undefined {
  if (raw === undefined) return undefined;
  const parts = raw.split(',').map((field) => field.trim() === '' ? NaN : Number(field));
  if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) throw new UsageError(`--stage is ${JSON.stringify(raw)}; give four numbers, x,y,width,height`);
  return { x: parts[0], y: parts[1], width: parts[2], height: parts[3] };
}

/** `--out`: required, and absent or an empty directory — refused by name otherwise, before anything is read. */
export function readOut(flags: Record<string, string>): string {
  if (flags.out === undefined) throw new UsageError('repack needs --out <dir> — the directory the repacked build is written into');
  const out = resolve(flags.out);
  if (existsSync(out)) {
    if (!statSync(out).isDirectory()) throw new RepackError(`--out ${out} is a file; it takes a directory, absent or empty — nothing was written`, 2);
    const held = readdirSync(out).sort();
    if (held.length > 0) {
      throw new RepackError(
        `--out ${out} is not empty (${held.slice(0, 4).join(', ')}${held.length > 4 ? `, … ${held.length} entries` : ''}) — a page an earlier pack wrote and this one does not ` +
          'would stay beside the new atlas with nothing naming it, so repack writes only into an absent or empty directory; nothing was written',
        2,
      );
    }
  }
  return out;
}

/**
 * `--keep-pages`'s flags beside the ones it makes meaningless — each refused
 * by name rather than ignored (issue #1339).
 */
const KEEP_PAGES_REFUSED: Readonly<Record<string, string>> = {
  'page-size': 'nothing is packed, so a page size says nothing',
  padding: 'nothing is packed, so a padding says nothing',
  'page-edges': 'nothing is packed, so the page edges say nothing',
  'pack-shape': 'nothing is packed, so the pack shape says nothing',
  [ACCEPT_FLAG]:
    `a document whose spine.sha256 names a skeleton other than the skeleton.json on disk is exactly what --${KEEP_PAGES_FLAG} must not write, and --${KEEP_PAGES_FLAG} writes no skeleton — ` +
    'repack without it writes the rebuild, its atlas and its pages together',
};

/** Every flag given that `--keep-pages` makes meaningless, refused by name. */
export function refuseKeepPagesConflicts(flags: Record<string, string>): void {
  for (const name of Object.keys(KEEP_PAGES_REFUSED).sort()) {
    if (flags[name] !== undefined) throw new UsageError(`repack --${KEEP_PAGES_FLAG} takes no --${name}: ${KEEP_PAGES_REFUSED[name]}`);
  }
}

/**
 * `--out` under `--keep-pages`: required, a directory or absent, and holding
 * no `skeleton.model.json` — the one file the command writes is never written
 * over (issue #1339). Any other file may be there: the input's own directory
 * is the usual `--out`, since the document belongs beside the pair and pages
 * it states.
 */
export function readKeptOut(flags: Record<string, string>): string {
  if (flags.out === undefined) throw new UsageError(`repack --${KEEP_PAGES_FLAG} needs --out <dir> — the directory ${MODEL_DOCUMENT_FILE} is written into (the build's own directory, to sit beside the pages it states)`);
  const out = resolve(flags.out);
  if (existsSync(out)) {
    if (!statSync(out).isDirectory()) throw new RepackError(`--out ${out} is a file; it takes a directory — nothing was written`, 2);
    const held = join(out, MODEL_DOCUMENT_FILE);
    if (existsSync(held)) {
      throw new RepackError(
        `--out ${out} already holds ${MODEL_DOCUMENT_FILE} — --${KEEP_PAGES_FLAG} writes that file and nothing else, and never over one: ` +
          'a document already there is a record somebody kept, and which of the two describes the pages is not this command\'s to decide. ' +
          `Remove ${held} first to have it rewritten, or name another --out; nothing was written`,
        2,
      );
    }
  }
  return out;
}
