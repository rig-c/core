import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

// ---------------------------------------------------------------------------
// the run's memory ceiling (issue #1121)
// ---------------------------------------------------------------------------
//
// What is bounded is the run's HIGH-WATER — the largest RSS any suite line of
// the run printed — and only that, for two measured reasons. A suite's own
// growth is zero whenever an earlier suite already raised the mark higher, so
// a bound per suite would be a bound on the order the suites run in; the mark
// itself is the same whichever suite sets it. And the FINAL RSS, which this
// first held, is the allocator's word rather than the run's: on macOS Bun keeps
// freed pages and the final sits near the mark, but on Linux they are handed
// back and three CI runs of one tree ended at 599–604 MB under marks of 1,209,
// 1,241 and 1,324 MB — a base of final figures held a live high-water to the
// wrong quantity and went red on a correct run. The base is per platform (and,
// since issue #1490, per Bun release line) and tracked, written by the run itself (`--memory-base`), never typed — the
// pattern `tools/emit_hashes.base.json` and `EH06` set.

/**
 * The tracked base, relative to the checkout root — one row per platform and Bun
 * release line (issue #1490; one per platform before it), because the figure
 * is the allocator's as much as the run's: on the same tree the macOS
 * full run's high-water was 3,454 MB (it ended at 3,211) and Linux CI's
 * 1,209–1,324 MB (it ended at 599–604) — Linux's allocator hands pages back
 * where macOS's does not. One shared figure would be either useless on one
 * platform or red on the other. The darwin entry was written by
 * `--memory-base`'s reading of a full run's own column; the linux entry,
 * 1,324 MB, was written by the commander from CI's logs — the largest of three
 * runs' high-waters (1,324, 1,241, 1,209 MB: a spread of 1.10, inside the
 * margin), Bun 1.4.2, 69 suites.
 *
 * The children's half is one figure per SUITE (issue #1166), and the linux
 * one was written from CI run 37340730277 (main at f657d83, `--jobs 4`): each
 * suite's children's high-water as its shard document and the merge's own
 * line state it — exactly what `--merge … --memory-base-children
 * --reset-children-base` writes over that run's documents.
 *
 * The runtime is the allocator too (issue #1490): on linux the same tree
 * peaked at 1,870 MB on Bun 1.2.0 against 1,451–1,699 MB over nine runs on
 * 1.4.2, so a row is a runtime's — `MemoryBaseRow` — and a run is held to the
 * row of its own platform and Bun line or, with none, to nothing, by name.
 */
export const MEMORY_BASE_PATH = 'tools/selftest_memory.base.json';
/**
 * The base document's format word. `/3` since issue #1490: `rows`, one per
 * platform and Bun release line (`MemoryBaseRow`), where `/2` was keyed by
 * platform alone. `/2` since issue #1166: an entry's `children` is one figure
 * per suite (`ChildrenFigures`), where `/1` held one per platform. A `/2`
 * document reads as one row per entry, of that entry's own Bun's line, and is
 * written back as `/3`; a `/1` document's parent half reads as before, its
 * children's figure is not read, and `TY40` names it (`MEMORY_BASE_SPEC_V1`).
 */
export const MEMORY_BASE_SPEC = 'selftest-memory/3';
/** The format word from issue #1166 to #1490: one entry per platform, whatever Bun wrote it. Read as one row per entry, of its own Bun's line. */
export const MEMORY_BASE_SPEC_V2 = 'selftest-memory/2';
/** The format word before issue #1166: one children's figure per platform. Read for its parent half only. */
export const MEMORY_BASE_SPEC_V1 = 'selftest-memory/1';
/**
 * How far above its platform's base a run's high-water may reach before the run
 * is red. Not a figure anybody chose: the same high-water — the `currency` suite's
 * growth from a fresh process, the one quantity measured six times on one
 * machine before this landed — read 2,252, 2,288, 2,570, 2,723, 2,997 and
 * 3,094 MB on unchanged code, a spread of 3,094 / 2,252 = 1.37 between its
 * lowest and highest reading. The margin is that spread rounded up to the next
 * tenth, so a run as far above its base as the noisiest reading was above the
 * quietest stays green, and a retention that adds four tenths of the whole
 * run's memory does not.
 */
export const MEMORY_MARGIN = 1.4;

/**
 * How far above a suite's tracked children's figure that suite's heaviest
 * child may reach before the run is red (issue #1166, `TY40`). Not a figure
 * anybody chose, and not `MEMORY_MARGIN`: over 48 CI runs on linux at
 * `--jobs 4` (2026-10-04 04:51 to 2026-10-05 16:25 UTC, 23 on main and 25 pull
 * request heads, every one green) the three suites that measure a child read
 * `core` 495–728 MB, `packer` 330–420 and `render-hashes` 154–183 — spreads
 * of 1.471, 1.273 and 1.188 between a suite's lowest and highest reading. The
 * same twelve units in the same order read 826 and 988 MiB on two darwin runs
 * (issue #1151), so the spread is the allocator's rather than the code's.
 *
 * ⚖️ A figure is written from ONE run (`--reset-children-base`, or the first
 * write of a suite), and nothing says which: the margin has to keep green
 * every run of that history whichever of them wrote the figure, so it is the
 * largest spread, 1.471, rounded up to the next tenth. 1.4 — today's
 * `MEMORY_MARGIN` — fails 9 of the 48 runs when the figure comes from the
 * lowest one (495 × 1.4 = 693, under 700–728), and 1.5 fails none from any
 * (the closest is 728 under 742). What it buys, from the linux figures as
 * tracked: a child is named at `core` +56 % over its median reading, `packer`
 * +53 % and `render-hashes` +57 % — where one figure per platform at the
 * ratchet's 726 MB × 1.4 named none under 1,016 MB, +80 %, +167 % and +510 %.
 */
export const CHILDREN_MARGIN = 1.5;

/** A suite's children's bound: its tracked figure × `CHILDREN_MARGIN`, in whole MB. */
export function childrenBound(figure: number): number {
  return Math.floor(figure * CHILDREN_MARGIN);
}

/**
 * How far above the bound `TY40`'s plant is sized, in MB (issues #1143,
 * #1166): one — the smallest whole figure the rule claims to name, so the plant
 * is the growth the bound says it detects and not a tenth past it. The planted
 * unit's own allocation crosses the bound with no help from the load it runs
 * over; the unit's own load (a `--unit` process holding nothing peaks near
 * 110 MB on linux and 141 MB on darwin) only takes it further over.
 */
export const TY40_PLANT_OVER_MB = 1;

/**
 * The most `TY40`'s plant may ask for, in MB (issue #1143). A plant runs on a
 * CI runner beside the unit next to it and the parent (whose own high-water
 * `TY26` holds, per platform, in the same base), and a runner's memory is finite:
 * GitHub documents its hosted Linux runners at 16 GB for a public repository
 * and 7 GB for a private one [their documentation, not measured here], so
 * 4,096 MB leaves the smaller room for the rest. Over it the plant does not
 * run and `TY40` names why — a plant must never be the thing that kills the
 * job, which is what a plant sized 1,024x too large did to main's merge job.
 */
export const TY40_PLANT_LIMIT_MB = 4096;

/**
 * A platform's children's figures (issue #1166): for each suite that measured
 * a child, its children's high-water in whole MB — the largest peak of any
 * child that suite started — and the one `--jobs` they were all read at,
 * because a `core` worker's share of the units is the batch over `jobs`.
 */
export interface ChildrenFigures {
  jobs: number;
  suites: Record<string, number>;
}

/**
 * One row's base: the high-water a green full run on its platform and its
 * Bun's release line reached (issue #1490 — one row per platform AND Bun
 * major.minor, where #1121 held one per platform).
 */
export interface MemoryBaseEntry {
  /** The largest RSS any suite line of that run printed, in whole MB. */
  highWater: number;
  /** How many suites that run called — a base from a run with fewer suites is a different run. */
  suites: number;
  /**
   * The Bun that ran it, in full. The allocator is the runtime's, so the row
   * is keyed by this version's release line (`bunLineOf`), and a run on
   * another line is held to that line's row or to nothing (issue #1490).
   */
  bun: string;
  /**
   * Each suite's children's figure (issue #1166, `TY40`). Absent from an entry
   * no writer gave children to, or whose `selftest-memory/1` figure was not
   * read; then `TY40` is a SKIP that names the command, never a pass.
   */
  children?: ChildrenFigures;
}

/**
 * One row of the base (issue #1490): a platform, a Bun release line, and the
 * figures a run of that runtime wrote. `bunLine` is never typed — the writer
 * derives it from `entry.bun`, and the reader refuses a row whose `bunLine` is
 * not its own Bun's.
 *
 * ⚖️ Keyed by major.minor, not the full version and not the platform alone,
 * because both of those were measured wrong. The platform alone: Bun 1.2.0
 * (then the declared minimum) peaked at 1,870 MB on linux against the 1,853 MB bound
 * of a base written on 1.4.2, where nine 1.4.2 runs of one day read
 * 1,451–1,699 MB — red on the runtime alone. The full version: every patch
 * release would be a row nobody has written, and the control a SKIP on it.
 */
export interface MemoryBaseRow {
  platform: string;
  /** `bunLineOf(entry.bun)`: the major.minor every Bun of that line is held to. */
  bunLine: string;
  entry: MemoryBaseEntry;
}

/** The base document: one row per platform and Bun release line (issue #1490). */
export interface MemoryBase {
  spec: string;
  rows: MemoryBaseRow[];
  /** The rows (`memoryRowName`) whose entry carried a `selftest-memory/1` children's figure, which is not read (issue #1166); never written. */
  unreadV1?: string[];
}

/**
 * A Bun version's release line, `major.minor` (issue #1490) — `1.4.2` and
 * `1.4.9` are one line, `1.40.0` another, a canary `1.4.0-canary.1+abc` is
 * `1.4` — or `null` for a version that does not open with two whole numbers.
 */
export function bunLineOf(version: string): string | null {
  const m = /^(\d+)\.(\d+)(?=[.+-]|$)/.exec(version);
  return m === null ? null : `${Number(m[1])}.${Number(m[2])}`;
}

/** `linux on bun 1.4` — the name a row goes by in every line that reads one. */
export function memoryRowName(platform: string, bunLine: string): string {
  return `${platform} on bun ${bunLine}`;
}

/** The name of the row a runtime is held to: its platform and its Bun's line, or the version as given when it has none. */
export function memoryRuntimeName(platform: string, bunVersion: string): string {
  return memoryRowName(platform, bunLineOf(bunVersion) ?? bunVersion);
}

/**
 * The row a run on `platform` under Bun `bunVersion` is held to (issue
 * #1490): the one of that platform and that version's release line, or
 * `undefined` — never another line's row, and never another platform's.
 */
export function memoryRowOf(base: MemoryBase | null, platform: string, bunVersion: string): MemoryBaseEntry | undefined {
  const line = bunLineOf(bunVersion);
  if (line === null || base === null) return undefined;
  return base.rows.find((row) => row.platform === platform && row.bunLine === line)?.entry;
}

/** The command that writes a runtime's row (issue #1490): both halves off one process, on that platform and that Bun. */
const MEMORY_ROW_COMMAND =
  '`bun selftest.ts --memory-base` on a green one-process full run at --jobs 2 or more on that platform under that Bun writes both halves of its row ' +
  '(`--merge <file>… --memory-base-children [<file>]` writes only the children\'s half of a row that exists)';

/**
 * Why a run on `platform` under Bun `bunVersion` is held to nothing (issue
 * #1490), or `null` when the base holds its row. The sentence of `TY26`'s and
 * `TY40`'s HOLE: it names the runtime, the rows the base does hold and the
 * command that writes the missing one.
 */
export function memoryRowHole(base: MemoryBase | null, platform: string, bunVersion: string): string | null {
  if (memoryRowOf(base, platform, bunVersion) !== undefined) return null;
  const line = bunLineOf(bunVersion);
  const held =
    base === null
      ? `there is no ${MEMORY_BASE_PATH}`
      : base.rows.length === 0
        ? `${MEMORY_BASE_PATH} holds no row`
        : `${MEMORY_BASE_PATH} holds rows for ${base.rows.map((row) => memoryRowName(row.platform, row.bunLine)).join(', ')}`;
  const wanted = line === null ? `${platform} under bun ${bunVersion}, a version with no major.minor` : memoryRowName(platform, line);
  return (
    `${held} and none for ${wanted} (this run's Bun is ${bunVersion}) — a memory figure is the allocator's and the allocator is the runtime's, ` +
    `so this run's memory is held to nothing; ${MEMORY_ROW_COMMAND}`
  );
}

/** The lines a memory control prints for a runtime with no row (issue #1490): one SKIP gutter, then the HOLE sentence — never a PASS or a FAIL. */
export function memoryHoleLines(name: string, hole: string, rest = ''): [string, string] {
  return [`  SKIP  ${name}: no memory base for this runtime — a HOLE in this run, not a pass${rest === '' ? '' : `; ${rest}`}`, `          ⚠️ HOLE: ${hole}`];
}

/** The base as it is on disk, or `null` with no file; a file that is not a base throws, by name. */
export function readMemoryBase(root: string): MemoryBase | null {
  const path = join(root, MEMORY_BASE_PATH);
  if (!existsSync(path)) return null;
  return parseMemoryBase(readFileSync(path, 'utf8'));
}

/**
 * A base document's text read as rows (issue #1490). A `selftest-memory/2`
 * or `/1` document, keyed by platform alone, reads as one row per entry, of
 * that entry's own Bun's line — the row its run would have written — so the
 * writer, rewriting it, writes the `/3` document a fresh run would.
 */
export function parseMemoryBase(text: string): MemoryBase {
  const parsed = JSON.parse(text) as { spec?: unknown; rows?: unknown; platforms?: unknown };
  const again = 'write it again with `bun selftest.ts --memory-base`';
  let raw: Array<{ where: string; platform: unknown; bunLine: unknown; entry: Record<string, unknown> }>;
  if (parsed.spec === MEMORY_BASE_SPEC && Array.isArray(parsed.rows)) {
    raw = (parsed.rows as unknown[]).map((row, i) => {
      const { platform, bunLine, ...entry } = (typeof row === 'object' && row !== null ? row : {}) as Record<string, unknown>;
      return { where: `row ${i + 1}`, platform, bunLine, entry };
    });
  } else if ((parsed.spec === MEMORY_BASE_SPEC_V2 || parsed.spec === MEMORY_BASE_SPEC_V1) && typeof parsed.platforms === 'object' && parsed.platforms !== null && !Array.isArray(parsed.platforms)) {
    raw = Object.entries(parsed.platforms as Record<string, unknown>).map(([platform, entry]) => ({
      where: `the ${platform} entry`,
      platform,
      bunLine: undefined,
      entry: (typeof entry === 'object' && entry !== null ? entry : {}) as Record<string, unknown>,
    }));
  } else {
    throw new Error(`${MEMORY_BASE_PATH} is not a "${MEMORY_BASE_SPEC}" document; ${again}`);
  }
  const v1 = parsed.spec === MEMORY_BASE_SPEC_V1;
  const rows: MemoryBaseRow[] = [];
  const unreadV1: string[] = [];
  for (const { where, platform, bunLine, entry } of raw) {
    if (typeof platform !== 'string' || platform === '') throw new Error(`${MEMORY_BASE_PATH}: ${where} states no "platform"; ${again}`);
    if (typeof entry.highWater !== 'number') throw new Error(`${MEMORY_BASE_PATH}: ${where} states no "highWater"; ${again}`);
    const line = typeof entry.bun === 'string' ? bunLineOf(entry.bun) : null;
    if (line === null) {
      throw new Error(`${MEMORY_BASE_PATH}: ${where} states no Bun version with a major.minor ("bun": ${JSON.stringify(entry.bun)}), which its row is keyed by (issue #1490); ${again}`);
    }
    if (bunLine !== undefined && bunLine !== line) {
      throw new Error(`${MEMORY_BASE_PATH}: ${where}'s "bunLine" is ${JSON.stringify(bunLine)} where its own Bun ${String(entry.bun)} is ${line} — the writer derives it, so this row was typed; ${again}`);
    }
    const name = memoryRowName(platform, line);
    if (rows.some((row) => row.platform === platform && row.bunLine === line)) throw new Error(`${MEMORY_BASE_PATH} holds two rows for ${name}; ${again}`);
    const { children, ...parent } = entry as unknown as MemoryBaseEntry & { children?: Partial<ChildrenFigures> };
    const row: MemoryBaseRow = { platform, bunLine: line, entry: parent };
    rows.push(row);
    if (children === undefined) continue;
    // Issue #1166: a `/1` figure is one per platform — not a figure of any suite — so it is left unread and named, never mapped.
    if (v1) {
      unreadV1.push(name);
      continue;
    }
    const figures = children.suites as unknown;
    if (typeof children.jobs !== 'number' || typeof figures !== 'object' || figures === null) {
      throw new Error(`${MEMORY_BASE_PATH}: ${where}'s "children" states no "jobs" and "suites"; ${again}`);
    }
    const suites: Record<string, number> = {};
    for (const [suite, figure] of Object.entries(figures as Record<string, unknown>)) {
      if (typeof figure !== 'number' || !Number.isInteger(figure) || figure < 1) {
        throw new Error(`${MEMORY_BASE_PATH}: ${where}'s children's figure for "${suite}" is ${JSON.stringify(figure)}, not a whole number of MB from 1; ${again}`);
      }
      suites[suite] = figure;
    }
    row.entry = { ...parent, children: { jobs: children.jobs, suites } };
  }
  const spec = typeof parsed.spec === 'string' ? parsed.spec : MEMORY_BASE_SPEC;
  return unreadV1.length > 0 ? { spec, rows, unreadV1 } : { spec, rows };
}

/** Rows in the order the writer writes them: by platform, then by Bun line as numbers (`1.4` before `1.40`). */
function compareMemoryRows(a: MemoryBaseRow, b: MemoryBaseRow): number {
  if (a.platform !== b.platform) return a.platform < b.platform ? -1 : 1;
  const [am, an] = a.bunLine.split('.').map(Number);
  const [bm, bn] = b.bunLine.split('.').map(Number);
  return am !== bm ? am - bm : an - bn;
}

/**
 * The base document with the row of `platform` and `entry.bun`'s release line
 * replaced (or added), every other row kept, in order (issue #1490). The one
 * writer of the file's shape: `--memory-base` and `--memory-base-children`
 * both write through it, and it writes `selftest-memory/3` whatever it read.
 */
export function memoryBaseText(base: MemoryBase | null, platform: string, entry: MemoryBaseEntry): string {
  const line = bunLineOf(entry.bun);
  if (line === null) throw new Error(`the ${platform} row to write states no Bun version with a major.minor ("bun": ${JSON.stringify(entry.bun)}), which a row is keyed by (issue #1490)`);
  const rows = [...(base?.rows ?? []).filter((row) => !(row.platform === platform && row.bunLine === line)), { platform, bunLine: line, entry }].sort(compareMemoryRows);
  return `${JSON.stringify({ spec: MEMORY_BASE_SPEC, rows: rows.map((row) => ({ platform: row.platform, bunLine: row.bunLine, ...row.entry })) }, null, 2)}\n`;
}

