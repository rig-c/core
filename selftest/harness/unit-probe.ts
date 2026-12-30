import { spawnSync } from 'node:child_process';

/** One independent unit of a suite: a command, the directory it runs from, and the output its sequential call could hold. */
export interface ParallelUnit {
  argv: readonly string[];
  cwd: string;
  /** The `maxBuffer` the unit's sequential `spawnSync` was given; past it the two paths would differ, so it is refused. */
  maxBuffer?: number;
  /**
   * What the suite line calls this unit when it is the heaviest (issue #1143).
   * Deterministic text: absent, it is the script's file name, the word after
   * it and the unit's place in its batch (`unitLabel`), which no temp
   * directory's name can reach.
   */
  label?: string;
}

/**
 * What one unit left: what `spawnSync` would have handed back, and what the
 * driver read of the child (issue #1143) — its peak resident set in BYTES,
 * normalised by the factor its driver's calibration child read through the
 * same call (`spawnMaxRssScale`, carried as `scale`), and its seconds.
 * `peakBytes` and `scale` are `null` on the sequential path (`--jobs 1`, or a
 * batch of one): `spawnSync` hands back no resource usage, so that child's
 * peak is not read rather than guessed — and `null` too when the calibration
 * read neither unit.
 */
export interface UnitResult {
  status: number | null;
  stdout: string;
  stderr: string;
  peakBytes: number | null;
  scale: 1 | 1024 | null;
  /** What the driver's calibration child read, or `null` on the sequential path and from a driver that wrote none. */
  calibration: UnitCalibration | null;
  seconds: number;
}

/**
 * What the driver read of its calibration child: the bytes it was asked to
 * hold, the `maxRSS` `Bun.spawn`'s `resourceUsage()` reported for it (`null`
 * when the child failed or no usage came back), its exit, and what it cost.
 */
export interface UnitCalibration {
  bytes: number;
  maxRss: number | null;
  exit: number | null;
  ms: number;
}

/**
 * `TY40`'s scratch unit (issue #1143): a `--unit` process that touches
 * `megabytes` MiB and holds them to its end, so its peak is the unit's
 * load plus a stated amount. Not a suite's work — `TY40` runs a pair of them,
 * one holding nothing, to see the run's own path carry a child's peak to the
 * parent and the ceiling name the unit that went over.
 */
export type AllocateUnitSpec = { kind: 'ty40-allocate'; megabytes: number; label: string };

/**
 * What `TY40`'s scratch unit hands back: how many MiB it held and the first
 * byte of each, so the pages cannot be skipped — or, when the allocation was
 * refused, `refused` with what refused it, so the parent names the plant's
 * fault rather than dying of it.
 */
export interface AllocateUnitValue {
  megabytes: number;
  touched: number;
  refused?: string;
  /**
   * Present only when the unit's own resident set, read after its last write,
   * was below what it wrote (issue #1185) — the one case in which the
   * driver's `maxRSS` can read below the plant, since that figure is never
   * below this one. It carries a reading that counts the pages the resident
   * set does not, where the platform has one (`unitFootprint`).
   */
  unresident?: UnitFootprint;
}

/**
 * What `TY40`'s scratch unit read of itself when its resident set came out
 * below what it wrote (issue #1185): its `rss` in bytes, and darwin's
 * `phys_footprint` and its peak as `/usr/bin/footprint` printed them — the
 * figure that counts compressed and swapped pages, which a resident-set
 * high-water does not — or `null` with the reason. The driver's reading is
 * not enough for this: it is the resident-set high-water, which is exactly
 * the figure that went under, and the unit's own `maxRSS` read the same
 * figure as the driver's on every under-read measured (954 and 954, 1,217
 * and 1,217 MB holding 1,397), so neither can say whether the pages were
 * still held.
 */
export interface UnitFootprint {
  rssBytes: number;
  footprintBytes: number | null;
  peakBytes: number | null;
  why: string;
}

/**
 * The two figures `/usr/bin/footprint <pid>` prints under "Auxiliary data" —
 * `phys_footprint: 1410 MB` and `phys_footprint_peak: 1410 MB` — in bytes, or
 * `null` for a line it did not print. Units B, KB, MB, GB, each 1,024 of the
 * one before (the tool's own header reads `1328 KB (16384 bytes per page)`).
 */
export function footprintOf(text: string): { footprintBytes: number | null; peakBytes: number | null } {
  const read = (name: string): number | null => {
    const m = new RegExp(`^\\s*${name}:\\s+([\\d.]+)\\s+(B|KB|MB|GB)\\s*$`, 'm').exec(text);
    if (m === null) return null;
    const scale = { B: 1, KB: 1024, MB: 1024 * 1024, GB: 1024 * 1024 * 1024 }[m[2] as 'B' | 'KB' | 'MB' | 'GB'];
    return Math.round(Number(m[1]) * scale);
  };
  return { footprintBytes: read('phys_footprint'), peakBytes: read('phys_footprint_peak') };
}

/** This process's `UnitFootprint`: darwin's `/usr/bin/footprint` over its own pid (about 10 ms, measured), nothing elsewhere. */
function unitFootprint(rssBytes: number): UnitFootprint {
  if (process.platform !== 'darwin') {
    return { rssBytes, footprintBytes: null, peakBytes: null, why: `no reading that counts compressed or swapped pages is taken on ${process.platform}` };
  }
  const run = spawnSync('/usr/bin/footprint', [String(process.pid)], { encoding: 'utf8' });
  if (run.status !== 0) {
    return { rssBytes, footprintBytes: null, peakBytes: null, why: `/usr/bin/footprint exited ${String(run.status)}${run.error === undefined ? '' : ` (${run.error.message})`}` };
  }
  const read = footprintOf(run.stdout);
  return { rssBytes, ...read, why: read.footprintBytes === null ? '/usr/bin/footprint printed no phys_footprint line' : '' };
}

/** `TY40`'s scratch unit's work: `megabytes` MiB allocated and every page written, held until the value is returned. */
export function allocateUnitWork(spec: AllocateUnitSpec): AllocateUnitValue {
  let held: Buffer;
  try {
    // Issue #1143: on main a plant sized 1,024x too large threw `RangeError`
    // here and the merge job died of it. A refused allocation is the plant's
    // fault and comes back as a value naming it.
    held = Buffer.alloc(spec.megabytes * 1024 * 1024);
  } catch (err) {
    return { megabytes: spec.megabytes, touched: 0, refused: `${(err as Error).name}: ${(err as Error).message}` };
  }
  let touched = 0;
  for (let at = 0; at < held.length; at += 4096) {
    held[at] = 1;
    touched += held[at];
  }
  // Issue #1185: under memory pressure macOS compresses the plant's pages out
  // of its resident set as it writes them, so the driver's peak can read below
  // the plant. `rss` is bytes on every platform and never above the peak the
  // driver reads, so a resident set at what was written rules that out here.
  const rssBytes = process.memoryUsage().rss;
  if (rssBytes < touched * 4096) return { megabytes: spec.megabytes, touched, unresident: unitFootprint(rssBytes) };
  return { megabytes: spec.megabytes, touched };
}

export type RunUnits = (units: readonly ParallelUnit[], jobs: number, driverSource?: string) => UnitResult[];
