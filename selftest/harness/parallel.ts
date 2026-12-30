import { UNIT_PEAKS_TAKEN } from './run-tally.ts';
import { type ParallelUnit, type UnitCalibration, type UnitResult } from './unit-probe.ts';
import { EVAL_ARGV_SLOT } from '../support/unit-eval-source.ts';
import { harnessTemp } from '../support/harness-temp.ts';
import { spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';

/**
 * The factor that turns a process's OWN `process.resourceUsage().maxRSS` into
 * bytes, read off that same process (issue #1143): `1` when the reading is
 * bytes, `1024` when it is KiB, `null` when it is neither. It is for a process
 * reading itself and for nothing else — a `--unit` child's peak, which the
 * driver reads through another API, is scaled by `spawnMaxRssScale`.
 *
 * ⚠️ There are two APIs and they do not agree on every platform:
 * - `process.resourceUsage().maxRSS` (the Node API, a process reading itself):
 *   bytes on darwin, measured (a `bun -e` child that touched 64 MiB read
 *   92,864,512 beside an `rss` of 92,880,896; Bun 1.3.11) — and KiB on Linux,
 *   as Node documents it and CI showed (below).
 * - `Bun.spawn(...).resourceUsage().maxRSS` (Bun's API, a parent reading a
 *   child that exited): bytes on darwin, measured (the same child read
 *   93,175,808 — 300-odd KiB above its own last reading, the exit's tail) —
 *   and bytes on Linux, which CI showed.
 *
 * On darwin both are bytes, so nothing measured there could tell them apart.
 * PR #1145 scaled every child by the DRIVER's own Node reading, and on Linux
 * CI the suite lines printed `core` children high-water 736924 MB: a ~720 MB
 * worker read in bytes and multiplied by the 1024 the driver's KiB reading
 * asked for. The rule since: a figure's unit is read through the call that
 * produced the figure, never through a neighbour.
 *
 * Here the unit is decided by the reading itself, a process's own `maxRSS`
 * beside its own `process.memoryUsage().rss`, which is bytes on every
 * platform. A peak is never below the resident set it peaked over, and the two
 * candidate units are 1024 apart, so the ratio's distance from 1 decides it at
 * the geometric middle, 32. (Not exactly 1: on darwin a fresh process read
 * `maxRSS` 21,725,184 beside an `rss` of 21,741,568 — the peak is refreshed
 * lazily — so the reading is a ratio, never an inequality.)
 */
export function maxRssScale(rawMaxRss: number, rssBytes: number): 1 | 1024 | null {
  if (!(rawMaxRss > 0) || !(rssBytes > 0)) return null;
  const ratio = rssBytes / rawMaxRss;
  if (ratio < 32 && ratio > 1 / 32) return 1;
  if (ratio / 1024 < 32 && ratio / 1024 > 1 / 32) return 1024;
  return null;
}

/**
 * What the unit driver's calibration child allocates and touches before the
 * driver's first unit (issue #1143): 64 MiB, enough that a `bun -e` process's
 * own load (22 MB on darwin, measured) cannot carry the reading out of its
 * window, and small enough to cost the driver ~11 ms (darwin, measured).
 */
export const CALIBRATION_BYTES = 64 * 1024 * 1024;

/**
 * The factor that turns `Bun.spawn(...).resourceUsage().maxRSS` into bytes,
 * read through that same call (issue #1143): the driver's calibration child
 * held `bytes` and reported `maxRss`, and a peak is never below what the
 * process touched, so in bytes the ratio `maxRss / bytes` is at least 1, in
 * KiB at least 1/1024 — the two windows 1,024 apart and split at their
 * geometric middle, 1/32: `[1, 32)` is bytes, `[1/1024, 1/32)` is KiB, and
 * anything else (a ratio under 1/1024, one in `[1/32, 1)` — a peak below the
 * allocation, which no unit reads — or one 32 times the allocation) is
 * neither, `null` with the reason, never a guess. Measured on darwin: 64 MiB
 * read 93,126,656–93,208,576 (ratio 1.388–1.389), 256 MiB 294,518,784–
 * 294,535,168 (1.097). The driver's own `process.resourceUsage()` is not
 * consulted: that is the Node API, and it is the one that differs (see
 * `maxRssScale`).
 */
export function spawnMaxRssScale(calibration: UnitCalibration | undefined): { scale: 1 | 1024 | null; why: string } {
  if (calibration === undefined) return { scale: null, why: 'the driver wrote no calibration, so no child of it has a unit' };
  const { bytes, maxRss, exit } = calibration;
  if (maxRss === null || !(maxRss > 0) || !(bytes > 0)) {
    return { scale: null, why: `the calibration child holding ${bytes} bytes exited ${String(exit)} and reported maxRSS ${String(maxRss)}, so its unit is not read` };
  }
  const ratio = maxRss / bytes;
  if (ratio >= 1 && ratio < 32) return { scale: 1, why: `the calibration child holding ${bytes} bytes reported maxRSS ${maxRss}: bytes (ratio ${ratio.toFixed(4)})` };
  if (ratio >= 1 / 1024 && ratio < 1 / 32) return { scale: 1024, why: `the calibration child holding ${bytes} bytes reported maxRSS ${maxRss}: KiB (ratio ${ratio.toFixed(6)})` };
  return { scale: null, why: `the calibration child holding ${bytes} bytes reported maxRSS ${maxRss} (ratio ${ratio.toFixed(6)}), inside neither bytes' window [1, 32) nor KiB's [1/1024, 1/32)` };
}

/**
 * What a unit is called with no `label` of its own: its script, the command
 * word after it, and its place in the batch — `render_hashes.ts base, unit 1
 * of 8` — all read off the command and none off a path, so no temp directory's
 * name reaches the line. Inline code (`bun -e …`) is called `bun -e`, never by
 * its text.
 */
function unitLabel(unit: ParallelUnit, k: number, of: number): string {
  if (unit.label !== undefined) return unit.label;
  const inline = unit.argv[1] === '-e';
  const script = inline ? 'bun -e' : unit.argv[1] === undefined ? basename(unit.argv[0] ?? '?') : basename(unit.argv[1]);
  const after = unit.argv[2];
  const word = !inline && after !== undefined && /^[A-Za-z][\w-]*$/.test(after) ? ` ${after}` : '';
  return `${script}${word}, unit ${k + 1} of ${of}`;
}

/** `spawnSync`'s own default `maxBuffer`, which every sequential call here that names none was held to. */
const SPAWN_MAX_BUFFER = 1024 * 1024;

/**
 * `process.resourceUsage`, or `null` on a Bun that has none (issue #1482):
 * measured absent on Bun 1.2.0 (then the declared minimum), where a child's
 * `resourceUsage()` from `Bun.spawn` is there. A process that cannot read its
 * own peak reports none (`null`) rather than a figure, and a control that has
 * to read it says it did not (`TY40`).
 */
export const PROCESS_RESOURCE_USAGE: (() => { maxRSS: number }) | null = ((): (() => { maxRSS: number }) | null => {
  const runtime: { resourceUsage?: () => { maxRSS: number } } = process;
  const read = runtime.resourceUsage;
  return read === undefined ? null : () => read.call(process);
})();

/**
 * The child that runs a batch of units concurrently (issue #1128). This file is
 * synchronous from `main` down — every suite returns its count, and `tally.of`
 * brackets a call — so the one way to wait on several processes from inside a
 * suite is to wait on ONE process that waits on them: `inParallel` starts this
 * with `spawnSync`, it starts up to `jobs` units with `Bun.spawn`, takes each
 * unit's stdout, stderr, exit and peak RSS, and writes them in the units' order
 * to the file its spec names. Plain JavaScript, because `bun -e` reads it.
 */
export const UNIT_DRIVER = [
  'const spec = JSON.parse(await Bun.file(process.argv[process.argv.length - 1]).text());',
  // Issue #1143: the unit of a child's `maxRSS` is read through the call that
  // reads the children — `Bun.spawn`'s `resourceUsage()` — off one child that
  // holds a stated amount, once per driver and before its first unit, and
  // handed back beside every unit's figure (`spawnMaxRssScale` decides it).
  // A spec with no `calibrationBytes` gets no calibration, and then the parent
  // reads no child's peak rather than assuming a unit.
  'let calibration;',
  "if (typeof spec.calibrationBytes === 'number') {",
  '  const began = performance.now();',
  "  const hold = 'const b = Buffer.alloc(' + spec.calibrationBytes + '); let t = 0; for (let i = 0; i < b.length; i += 4096) { b[i] = 1; t += b[i]; } if (t !== Math.ceil(b.length / 4096)) process.exit(3);';",
  "  const child = Bun.spawn([process.execPath, '-e', hold], { stdin: 'ignore', stdout: 'ignore', stderr: 'pipe' });",
  '  await new Response(child.stderr).text();',
  '  await child.exited;',
  '  const usage = child.resourceUsage();',
  '  calibration = { bytes: spec.calibrationBytes, maxRss: child.exitCode === 0 && usage !== undefined ? Number(usage.maxRSS) : null, exit: child.exitCode, ms: performance.now() - began };',
  '}',
  'const results = new Array(spec.units.length);',
  'let next = 0;',
  'const lane = async () => {',
  '  while (next < spec.units.length) {',
  '    const k = next++;',
  '    const unit = spec.units[k];',
  '    const began = performance.now();',
  "    const child = Bun.spawn(unit.argv, { cwd: unit.cwd, stdin: 'ignore', stdout: 'pipe', stderr: 'pipe' });",
  '    const [stdout, stderr] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text()]);',
  '    await child.exited;',
  '    const usage = child.resourceUsage();',
  '    const ended = performance.now();',
  '    results[k] = { status: child.exitCode, stdout, stderr, maxRss: usage === undefined ? null : Number(usage.maxRSS), calibration, seconds: (ended - began) / 1000, began: began / 1000, ended: ended / 1000 };',
  '  }',
  '};',
  'await Promise.all(Array.from({ length: Math.min(spec.jobs, spec.units.length) }, lane));',
  'await Bun.write(spec.out, JSON.stringify(results));',
].join('\n');

/**
 * Run a suite's independent units, up to `jobs` at once, and hand back what
 * each left in the units' own order (issue #1128).
 *
 * 🔒 Why the log cannot interleave: a unit prints nothing to this process — its
 * stdout and stderr come back as values — and the caller prints its case lines
 * only after this returns, which is after EVERY unit has finished, in the order
 * its sequential code already prints them. So `jobs` decides when a unit ran and
 * never what anybody printed. ⚠️ The caller's half of that is to hand over only
 * units whose result does not depend on another unit having run first — each in
 * its own work directory, none reading what another writes — which is the
 * condition `inParallel` cannot check and the call sites state.
 *
 * `jobs` 1, or one unit, is the sequential path: `spawnSync` per unit, in
 * order, exactly the call each site made before. Above that one driver child
 * runs them (`UNIT_DRIVER`), and every unit's peak RSS, as the driver read it of
 * the child, comes back in its result and is appended to `UNIT_PEAKS_TAKEN`
 * (issue #1143) — the reading the parent's own column cannot take (`TY26`
 * reads this process), which the suite's line states as its children's
 * high-water and `TY40` holds under the platform's base. No flag asks for it.
 *
 * `RIGC_UNIT_PEAKS=<file>` stays as the per-unit JOURNAL: one line per unit
 * with its command, peak, seconds and when in the batch it started and ended.
 * The log carries one figure per suite — the largest child and its name —
 * because a line per unit would print 100-odd figures that differ run to run;
 * the journal is where the overlap of a batch's children is read from
 * (the sum alive at once, which the log does not state — see `TY40`).
 */
// `driverSource` is `UNIT_DRIVER` everywhere but `TY33`, which hands in the
// plant — a driver that interleaves its units' lines — to see it read.
export function inParallel(units: readonly ParallelUnit[], jobs: number, driverSource: string = UNIT_DRIVER): UnitResult[] {
  if (jobs < 1 || !Number.isInteger(jobs)) throw new Error(`inParallel: jobs ${jobs} is not a whole number from 1`);
  if (jobs === 1 || units.length <= 1) {
    return units.map((unit) => {
      const began = performance.now();
      const result = spawnSync(unit.argv[0], unit.argv.slice(1), { cwd: unit.cwd, encoding: 'utf8', maxBuffer: unit.maxBuffer ?? SPAWN_MAX_BUFFER });
      return { status: result.status, stdout: result.stdout, stderr: result.stderr, peakBytes: null, scale: null, calibration: null, seconds: (performance.now() - began) / 1000 };
    });
  }
  const dir = mkdtempSync(join(harnessTemp(), 'rigc-selftest-units-'));
  try {
    const specPath = join(dir, 'units.json');
    const out = join(dir, 'results.json');
    writeFileSync(specPath, JSON.stringify({ jobs, out, calibrationBytes: CALIBRATION_BYTES, units: units.map((unit) => ({ argv: unit.argv, cwd: unit.cwd })) }));
    const driver = spawnSync(process.execPath, ['-e', driverSource, EVAL_ARGV_SLOT, specPath], { encoding: 'utf8' });
    if (driver.status !== 0 || !existsSync(out)) {
      throw new Error(`inParallel: the unit driver exited ${String(driver.status)} over ${units.length} unit(s) and wrote ${existsSync(out) ? 'its results' : 'nothing'}: ${driver.stderr.trim().slice(0, 300)}`);
    }
    // What the driver wrote per unit. Every field past the three `spawnSync`
    // would hand back is optional: `TY33`'s planted driver writes none of them,
    // and a unit with no reading is a unit whose peak is not known, never 0.
    const results = JSON.parse(readFileSync(out, 'utf8')) as Array<{
      status: number | null;
      stdout: string;
      stderr: string;
      maxRss?: number | null;
      calibration?: UnitCalibration;
      seconds?: number;
      began?: number;
      ended?: number;
    }>;
    const peaks = process.env.RIGC_UNIT_PEAKS;
    return results.map((result, k) => {
      const unit = units[k];
      const limit = unit.maxBuffer ?? SPAWN_MAX_BUFFER;
      for (const [stream, text] of [['stdout', result.stdout], ['stderr', result.stderr]] as const) {
        const bytes = Buffer.byteLength(text, 'utf8');
        if (bytes > limit) {
          throw new Error(
            `inParallel: unit ${k} (${unit.argv.slice(1, 4).join(' ')} …) wrote ${bytes} byte(s) to ${stream}, past the ${limit} its sequential spawnSync allowed — ` +
              '--jobs 1 would have cut it off and this path would not, so the two runs would differ',
          );
        }
      }
      // The scale comes from the calibration this driver read through the
      // call that read the unit; a calibration that read neither unit leaves
      // the peak unread (the journal says why) rather than guessed.
      const { scale, why } = spawnMaxRssScale(result.calibration);
      const peakBytes = typeof result.maxRss === 'number' && scale !== null ? result.maxRss * scale : null;
      const seconds = result.seconds ?? 0;
      const label = unitLabel(unit, k, units.length);
      if (peakBytes !== null && scale !== null) UNIT_PEAKS_TAKEN.push({ label, peakBytes, scale, seconds });
      if (peaks !== undefined && peaks !== '') {
        appendFileSync(
          peaks,
          `${JSON.stringify({ jobs, unit: k, of: units.length, label, argv: unit.argv.slice(1).map((a) => basename(a)).join(' '), maxRss: result.maxRss ?? null, calibration: result.calibration ?? null, scale, why, peakBytes, seconds, began: result.began ?? null, ended: result.ended ?? null })}\n`,
        );
      }
      return { status: result.status, stdout: result.stdout, stderr: result.stderr, peakBytes, scale, calibration: result.calibration ?? null, seconds };
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
