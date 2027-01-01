/**
 * What every rigc entry shares (issue #1052, step 4e of #380): the argument
 * parser, the readers of the files a command line names, the helpers more
 * than one command calls, every command's documentation and the dispatch —
 * moved here unchanged from `cli.ts`, which is now one entry over it.
 *
 * ⭐ A command is documented once (`COMMANDS`), and the documentation says,
 * as data, what the command's body needs (`runtime`, `spineFormat`). An entry
 * is the documentation plus the bodies it registers (`runCli`): `cli.ts`
 * registers every command, and `cli_core.ts` registers only those whose
 * `runtime` is `false` — its set is read off this table, its `--help` prints
 * that set, and a command outside it is refused naming what it needs the
 * runtime for. Nothing in this file links spine-core, and neither does
 * anything it imports: the bodies that reach the runtime are
 * `./spine_commands.ts`'s, which only `cli.ts` imports.
 */

export { type CutEntry, type CutTable, readJsonFile, parseJsonNamed, resolveCut } from './cut_inputs.ts';
export { readProfile, readIntFlag, readPageEdges, readSheetFormat, readPackShape, readBuildInvocation, printAlphaClips, printBuildHeader, printCompiled, type BuildGateInput, type BuildGate, type BuildReport, buildReportDocument, writeBuildReport, readReportFlag, runBuild, dropLine } from './build_command.ts';
export { UsageError, MissingFlagError, BOOLEAN_FLAGS, REPEATABLE_FLAGS, parseArgs } from './args.ts';
export { meshDepthNote, meshInfluenceNote, PAGE_GRID_UNLOCATED, meshFit, meshBudget } from './mesh_report.ts';
export { DEFAULT_BALLOT, DEFAULT_LEDGER, DEFAULT_SKILLS_DIR } from './flag_help.ts';

// ---------------------------------------------------------------------------
// package metadata — the installed version and repository, for `--version`
// and for naming a remedy `bench` can only give from a repo checkout.
// ---------------------------------------------------------------------------

// The reader moved to `../package_meta.ts` (issue #1230), so a library module can read
// the version without loading the CLI; every name it had here is re-exported unchanged.
export { PACKAGE_ROOT, readPackageMeta, readVersion } from '../package_meta.ts';

export { type BuildFiles, readSkeletonText, resolveBuild, spinePairOf, writeJson, resolveViewable, ATLAS_ABSENT, resolveDrawable, STAGELESS_FRAMING, modelTextBeside, documentStageBeside } from './shared/build-files.ts';
export { runCheck, readAnimationFlag, readPoserFlag, DEFAULT_POSE_OUT, DEFAULT_CHAINFIT_OUT, requireSkillsInstall, readChainFitInputs, requireBallotCandidates } from './shared/input-readers.ts';
export { COMMANDS, KNOWN_COMMANDS, entryCommands } from './shared/commands.ts';
export { commandHelp, usageText } from './shared/help.ts';
export { type CommandArgs, type CommandRun, type CliEntry, gatedOnWriteSentence, helpArgv, runCli } from './shared/dispatch.ts';
export { type CliRefusal, ExplainError, SkillsInstallError, GuideError, DelegateError } from './shared/refusals.ts';
