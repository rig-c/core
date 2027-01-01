import { UsageError } from '../args.ts';
import { resolveCut } from '../cut_inputs.ts';
import { DEFAULT_PACK_SHAPE, DEFAULT_PADDING, DEFAULT_PAGE_EDGES, DEFAULT_PAGE_SIZE, PACK_SHAPES, PAGE_EDGES, type PackShape, type PageEdges } from '../../atlas.ts';
import { CLI_DEFAULT_PROFILE, VALIDATE_PROFILES } from '../../assertions/report.ts';
import { type AssertionProfile } from '../../assertions/kinds.ts';
import { type CompileOptions } from '../../compile.ts';
import { DEFAULT_SHEET_FORMAT, SHEET_FORMATS, type SheetFormat } from '../../sheet.ts';

/**
 * Read `--profile`, defaulting to `spine` — see `CLI_DEFAULT_PROFILE`.
 *
 * An unknown name is a usage error rather than a silent fallback, and that
 * matters in both directions: a typo used to re-apply the strictest rulebook to
 * data the caller was trying to exempt, and it would now drop the policy layer
 * from a caller who typed `--profile spine-htlm` and believes they asked for it.
 * Neither is something to discover from a green.
 */
export function readProfile(flags: Record<string, string>): AssertionProfile {
  const raw = flags.profile;
  if (raw === undefined) return CLI_DEFAULT_PROFILE;
  const found = VALIDATE_PROFILES.find((p) => p === raw);
  if (!found) throw new UsageError(`--profile ${JSON.stringify(raw)}; known profiles: ${VALIDATE_PROFILES.join(', ')}`);
  return found;
}

/**
 * Read one non-negative integer flag, or its default.
 *
 * A usage error rather than a `NaN` that reaches the packer: `--padding two`
 * would otherwise place every region at NaN and write a blank page, which is a
 * green build and an empty picture.
 */
export function readIntFlag(flags: Record<string, string>, name: string, fallback: number): number {
  const raw = flags[name];
  if (raw === undefined) return fallback;
  if (!/^\d+$/.test(raw)) throw new UsageError(`--${name} takes a non-negative integer, got ${JSON.stringify(raw)}`);
  const value = Number(raw);
  if (!Number.isSafeInteger(value)) throw new UsageError(`--${name} takes an integer at most ${Number.MAX_SAFE_INTEGER}, got ${JSON.stringify(raw)}`);
  return value;
}

/**
 * Read `--page-edges`, or its default — `pot`.
 *
 * An unknown value is a usage error for `readProfile`'s reason: a typo that fell
 * back to `pot` would hand the caller who asked for the smaller page the bigger
 * one, green, and say nothing.
 */
export function readPageEdges(flags: Record<string, string>): PageEdges {
  const raw = flags['page-edges'];
  if (raw === undefined) return DEFAULT_PAGE_EDGES;
  const found = PAGE_EDGES.find((e) => e === raw);
  if (!found) throw new UsageError(`--page-edges ${JSON.stringify(raw)}; known values: ${PAGE_EDGES.join(', ')}`);
  return found;
}

/**
 * Read `--sheet-format`, or its default — `json-hash` (issue #1560).
 */
export function readSheetFormat(flags: Record<string, string>): SheetFormat {
  const raw = flags['sheet-format'];
  if (raw === undefined) return DEFAULT_SHEET_FORMAT;
  const found = SHEET_FORMATS.find((f) => f === raw);
  if (!found) throw new UsageError(`--sheet-format ${JSON.stringify(raw)}; known formats: ${SHEET_FORMATS.join(', ')}`);
  return found;
}

/**
 * Read `--pack-shape`, or its default — `rect` (issue #1099).
 *
 * Refused on any other value for `readPageEdges`'s reason: a typo that fell
 * back to `rect` would hand the caller who asked for the denser page the
 * looser one, green, and say nothing.
 */
export function readPackShape(flags: Record<string, string>): PackShape {
  const raw = flags['pack-shape'];
  if (raw === undefined) return DEFAULT_PACK_SHAPE;
  const found = PACK_SHAPES.find((e) => e === raw);
  if (!found) throw new UsageError(`--pack-shape ${JSON.stringify(raw)}; known values: ${PACK_SHAPES.join(', ')}`);
  return found;
}

/**
 * `build`'s invocation, read and refused before anything compiles — the cut,
 * the profile, and the flag combinations that disagree about one question —
 * for both bodies of the command (issue #1060): the one that writes the Spine
 * pair (`./spine_commands.ts`) and the one that writes the model document
 * alone (`./core_commands.ts`). Moved here unchanged from `cmdBuild`.
 */
export function readBuildInvocation(flags: Record<string, string>): { label: string; opts: CompileOptions; profile: AssertionProfile; packing: boolean } {
  const { label, opts } = resolveCut(flags, 'build');
  const profile = readProfile(flags);
  const packing = flags.pack !== undefined;
  // Two combinations are refused rather than silently resolved, because in each
  // one the two flags disagree about a single question and there is no answer
  // that is not a guess about which the caller meant. (There were three until
  // issue #266 — see the note below the second.)
  if (packing && opts.atlasInPath !== undefined) {
    throw new UsageError(
      '--pack and --atlas-in are opposite directions through the same door: --pack MAKES an atlas out of the ' +
        'loose parts, --atlas-in resolves the parts against one somebody already made. Pick one',
    );
  }
  if (packing && flags['copy-images'] !== undefined) {
    throw new UsageError(
      '--pack already writes self-contained pages into --out (that is what packing is), and --copy-images copies ' +
        'the loose part PNGs, which a packed atlas does not reference. Drop --copy-images',
    );
  }
  // The copy itself happens after the gate (below). The header has to know NOW,
  // because the skeleton text the gate reads is the skeleton text that is written
  // — `skeleton.images` says where the parts will be (issue #370).
  if (flags['copy-images'] !== undefined) opts.copyImages = true;
  // `--pack --profile spine-html` used to be the third refusal here, because
  // A06's coverage clause was "one part per page" flat and a legitimate pack
  // arrived at the gate reading as a defect. Since issue #266's second follow-up
  // that clause is "one part per page OR a tiling page", so the combination is
  // now a build like any other — and it is the only one that puts the renderer's
  // own rulebook over shared-page sampling.
  if (!packing) {
    for (const name of ['page-size', 'padding', 'page-edges', 'pack-shape'] as const) {
      if (flags[name] !== undefined) throw new UsageError(`--${name} only means something with --pack`);
    }
  }
  return { label, opts, profile, packing };
}

/** The pack-only flags, read in invocation order before touching output. */
export function readPackOptions(flags: Record<string, string>) {
  return {
    pageSize: readIntFlag(flags, 'page-size', DEFAULT_PAGE_SIZE),
    padding: readIntFlag(flags, 'padding', DEFAULT_PADDING),
    pageEdges: readPageEdges(flags),
    shape: readPackShape(flags),
    pageStem: 'skeleton',
  };
}
