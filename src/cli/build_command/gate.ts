import { buildReportGate, type BuildReportGate, type BuildReportSupplier, type GateHere } from '../../assertions/report.ts';
import { type VerdictLists } from '../../assertions/harness.ts';
import { type AssertionProfile } from '../../assertions/kinds.ts';
import { compile, type CompileOptions } from '../../compile.ts';
import { modelDocument } from '../../model.ts';
import { type CompileResult } from '../../types.ts';
import { type BuildReport } from './report.ts';

/**
 * An atlas text to gate INSTEAD of the compile's own, with the second, independent
 * emit A18 compares it against.
 *
 * `--pack` is the only caller. A packed build is gated twice on purpose — once as
 * compiled (which is the gate that reads the loose PNGs, so `A06`'s size-vs-file
 * clause still measures the art R5 measures) and once as packed (which is the pair
 * that actually ships). Handing the second pass its texts rather than re-deriving
 * them here keeps `runGate` ignorant of what a pack is.
 */
interface AtlasOverride {
  text: string;
  again: string;
}

/**
 * What one gate of `build` is handed (issue #1060): the compile, the atlas text
 * it gates (the compile's own, or the packed one), the directory its pages
 * resolve against, the document `build` writes, and a second, independent
 * compile's three texts for A18 — the same arguments `cli.ts build` has always
 * handed `validate()`, so each entry's gate reads one statement of them.
 */
export interface BuildGateInput {
  result: CompileResult;
  atlasText: string;
  atlasDir: string;
  modelText: string;
  reEmit: { skeletonText: string; atlasText: string; modelText: string };
  profile: AssertionProfile;
}

/**
 * The gate a `build` body runs, by entry (issue #1060): `cli.ts`'s is the
 * round trip through spine-core (`../spine_commands.ts`), `cli_core.ts`'s the
 * model side and the rules restated over the emitted text
 * (`../core_commands.ts`). Everything else `build` does — compile, the
 * document, `--copy-images`, `--pack`, the writes and their order — is
 * `runBuild`'s, written once, so the two entries write the same build.
 */
export interface BuildGate {
  /** Which supplier this gate is, as the `--report` document names it (issue #1213). */
  supplier: BuildReportSupplier;
  /** The line before the first gate's report, naming what judges it. */
  heading: (profile: AssertionProfile) => string;
  /** Run the gate, print its report, and return the lists it printed — and, on the core entry, its `here:` line's values. */
  run: (input: BuildGateInput) => { report: VerdictLists & { profile: AssertionProfile }; here: GateHere | null };
  /** The command a green build ends by naming, for its own `--out`. */
  look: (outDir: string) => string;
}

export function runGate(
  gate: BuildGate,
  record: BuildReport | null,
  atlasKind: BuildReportGate['atlas'],
  result: CompileResult,
  modelText: string,
  opts: CompileOptions,
  profile: AssertionProfile,
  /** The atlas text `build` writes for a compile's own — `--copy-images` renames the pages — which the second compile's document is spelled from, as `modelText` was (issue #1016). */
  written: (atlasText: string) => string,
  atlas?: AtlasOverride,
): number {
  // The determinism check compares a second, independent compile — its model
  // document included, which is the text `build` writes beside the pair, and
  // which states where each region sits in the atlas written with it (`pages`,
  // issue #1016): so the second document is spelled from the second compile's
  // atlas as it would be written, or from the second, independent pack.
  const again = compile(opts);
  const { report, here } = gate.run({
    result,
    atlasText: atlas ? atlas.text : result.atlasText,
    atlasDir: opts.outDir,
    modelText,
    reEmit: { skeletonText: again.skeletonText, atlasText: atlas ? atlas.again : again.atlasText, modelText: modelDocument(again.model, again.skeletonText, atlas ? atlas.again : written(again.atlasText)) },
    profile,
  });
  record?.gates.push(buildReportGate(atlasKind, report, here));
  return report.failures.length;
}
