import { nearestNames } from '../../guide.ts';
import { MODEL_DOCUMENT_FILE } from '../../model.ts';
import { readVersion } from '../../package_meta.ts';
import { SpineRuntimeError, SPINE_SIDE_ABSENT } from '../../spine_side.ts';
import { checkFlagValues, checkPositionals } from '../argument_checks.ts';
import { UsageError, REPEATABLE_FLAGS, parseArgs } from '../args.ts';
import { routeConsoleLogThroughWriteWhole } from '../write_whole.ts';
import { resolveBuild } from './build-files.ts';
import { COMMANDS, type CommandDoc, entryCommands, KNOWN_COMMANDS } from './commands.ts';
import { commandHelp, HELP_DOC, usageText } from './help.ts';
import { type CliRefusal, refuse } from './refusals.ts';

// ---------------------------------------------------------------------------
// the dispatch — one for every entry (issue #1052)
// ---------------------------------------------------------------------------

/** What `rigc <command> …` hands a command's body: the flags, every occurrence of a repeatable one, and the positionals. */
export interface CommandArgs {
  /** Wall clock supplied by the executable entry, for producer receipts. */
  now?: () => string;
  /** The raw `SOURCE_DATE_EPOCH` for the build and render stamps, or `undefined` when unset. */
  sourceDateEpoch?: string;
  flags: Record<string, string>;
  lists: Record<string, string[]>;
  positional: string[];
  /** Every argument after the command's name, as given — what a delegating command (`CommandDoc.delegate`) hands over. */
  raw: readonly string[];
}

/** One command's body, as an entry registers it. */
export type CommandRun = (args: CommandArgs) => void;

/** An entry: the bodies it registers, and what only its side of the seam knows. */
export interface CliEntry {
  now?: () => string;
  /** The raw `SOURCE_DATE_EPOCH` this entry read from its environment, handed to `build` unparsed (`CommandArgs`). */
  sourceDateEpoch?: string;
  /** The file a source checkout runs this entry as — what the usage's first line names. */
  checkout: string;
  /**
   * Whether this entry links spine-core: `true` runs every command `COMMANDS`
   * documents, `false` only those whose `runtime` is `false` — the set is read
   * off the table, never listed beside it.
   */
  linksRuntime: boolean;
  /** Every command this entry runs, by name — exactly its set, or the run refuses to start. */
  runs: Readonly<Record<string, CommandRun>>;
  /** Each profile's rule count, for the `--profile` paragraph; the validator's, so only an entry that links it states it. */
  profileRules?: (profile: 'spine' | 'rig-play') => number;
  /** The refusals of bodies only this entry registers (`CliRefusal`). */
  refusals?: readonly CliRefusal[];
}

/**
 * What the refusal of a command that re-runs the gate says when its target is
 * a rigc build (issue #1097): that build already ran the gate, before it wrote
 * anything. A consumer met the refusal and read it as a gate the install could
 * not run, because the refusal said only what `validate` needs (#1095).
 *
 * ⚠️ Every clause is a fact about what the directory carries, never a reading
 * of the document: `skeleton.model.json` beside the pair is what makes it a
 * rigc build (`resolveBuild`'s `modelPath`), and emit-only-after-green is
 * what makes a rigc build gated on write. It does not say which entry wrote
 * it, which spec version the document is, or that the skeleton is still the
 * one the gate passed — nothing here reads the document, so those are said as
 * where to look (`spine.sha256`), not as findings.
 */
export function gatedOnWriteSentence(skeletonPath: string): string {
  return (
    `The target is a rigc build — ${skeletonPath} has ${MODEL_DOCUMENT_FILE} beside it — and a rigc build writes nothing until its gate is green: ` +
    `that gate ran when the pair was written, and the document is the record of what it passed, its spine.sha256 naming the skeleton bytes the gate read ` +
    "— on this entry the gate is the model side's rules over the document and the round trip's own restated over the emitted text, " +
    'with A00_ROUNDTRIP_PARSE alone reported as a SKIP.'
  );
}

/**
 * `gatedOnWriteSentence` for a refused command marked `rerunsTheGate`, or
 * `null` — the refusal then says what it always said. The target is
 * `cmdValidate`'s: the positional (`.` without one) through `resolveBuild`;
 * a `--cut` or `--rig` run derives its directory from a spec, which the
 * refusal does not compile, so it keeps the sentence it had. Arguments
 * `parseArgs` or `resolveBuild` refuses are the command's to refuse, not the
 * runtime refusal's, and leave it as it was.
 */
function gatedOnWrite(doc: CommandDoc, args: readonly string[]): string | null {
  if (doc.runtime === false || doc.runtime.rerunsTheGate !== true) return null;
  try {
    const { flags, positional } = parseArgs([...args], REPEATABLE_FLAGS[doc.name]);
    if (flags.cut !== undefined || flags.rig !== undefined) return null;
    const build = resolveBuild(positional[0] ?? '.', flags.atlas);
    return build.modelPath === null ? null : gatedOnWriteSentence(build.skeletonPath);
  } catch (err) {
    if (err instanceof UsageError) return null;
    throw err;
  }
}

/**
 * A command `COMMANDS` documents and this entry does not run, because its body
 * reaches spine-core and the entry links none of it — refused naming what the
 * command runs through the runtime for, and the commands the entry does run.
 * A `SpineRuntimeError`, so it is printed and exits as the export an entry
 * cannot pose is.
 */
function commandNeedsRuntime(doc: CommandDoc, runs: readonly string[], args: readonly string[]): SpineRuntimeError {
  const needs = doc.runtime === false ? 'nothing' : doc.runtime.for;
  const gated = gatedOnWrite(doc, args);
  return new SpineRuntimeError(
    `\`${doc.name}\` runs through spine-core (${needs}), and the runtime could not be used: ${SPINE_SIDE_ABSENT}. ` +
      (gated === null ? '' : `${gated} `) +
      `The commands this entry runs are ${runs.join(', ')}; the entry that links spine-core runs \`${doc.name}\` — ` +
      `installed, \`rigc ${doc.name}\` once @esotericsoftware/spine-core is installed beside the package; from a source checkout, \`bun cli.ts ${doc.name}\``,
  );
}

/**
 * `rigc help [<command>]` (issue #1440): the command line it stands for, which
 * the dispatch then runs in its place — `rigc --help` for `help` alone,
 * `rigc <command> --help` for a command the table documents — or `null` for
 * `help`'s own page (`help --help`, `help help`). Rewritten rather than
 * printed here, so the page and the exit code are the ones that spelling gets
 * on this entry and cannot come apart from them: a command this entry does not
 * run is refused as `<command> --help` is.
 *
 * ⚠️ A name the table does not document is refused by name with the nearest
 * one, as a `UsageError` — printed and exited as an unknown command is, exit 2
 * — and so is more than one name, rather than a guess at which was meant.
 */
export function helpArgv(rest: readonly string[]): string[] | null {
  if (rest.length === 0) return ['--help'];
  if (rest.length > 1) {
    throw new UsageError(`help takes one command name and was given ${rest.length}: ${rest.join(' ')} — \`rigc help <command>\` is \`rigc <command> --help\``);
  }
  const [name] = rest;
  if (name === HELP_DOC.name || name === '--help' || name === '-h') return null;
  if (KNOWN_COMMANDS.includes(name)) return [name, '--help'];
  const [nearest] = nearestNames(name, [...KNOWN_COMMANDS, HELP_DOC.name], 1);
  throw new UsageError(`unknown command: ${name} — the nearest command is ${nearest} (\`rigc help ${nearest}\`)`);
}

/**
 * Run `argv` (`process.argv` without the runtime and the script) through
 * `entry`: the usage, `--version`, a command's `--help`, the command, and
 * every refusal printed and mapped to its exit code — the dispatch `cli.ts`
 * always had, written once for both entries.
 */
export function runCli(entry: CliEntry, argv: readonly string[]): void {
  // Before anything prints: every line on stdout goes out whole, or is refused by name (issue #1493).
  routeConsoleLogThroughWriteWhole();
  const docs = entryCommands(entry.linksRuntime);
  const known = docs.map((doc) => doc.name);
  const registered = Object.keys(entry.runs).sort();
  if (JSON.stringify([...known].sort()) !== JSON.stringify(registered)) {
    throw new Error(`internal: this entry runs [${known.join(', ')}] by the command table and registers [${registered.join(', ')}]`);
  }
  const USAGE = usageText(docs, entry.checkout, entry.profileRules);
  if (argv[0] === 'help') {
    let target: string[] | null;
    try {
      target = helpArgv(argv.slice(1));
    } catch (err) {
      refuse(err, 'help', USAGE, entry);
    }
    if (target === null) {
      console.log(commandHelp(HELP_DOC.name, [HELP_DOC]));
      process.exit(0);
    }
    runCli(entry, target);
    return;
  }
  const [command, ...rest] = argv;
  try {
    if (command === undefined) {
      console.error(USAGE);
      process.exit(2);
    }
    if (command === '--version' || command === '-v') {
      console.log(readVersion());
      process.exit(0);
    }
    if (command === '--help' || command === '-h') {
      console.log(USAGE);
      process.exit(0);
    }
    const doc = docs.find((candidate) => candidate.name === command);
    if (doc === undefined) {
      const elsewhere = COMMANDS.find((doc) => doc.name === command);
      if (elsewhere !== undefined) throw commandNeedsRuntime(elsewhere, known, rest);
      throw new UsageError(`unknown command: ${command}`);
    }
    // A delegating command reads nothing here: not a flag, not `--help` (issue #1457).
    if (doc.delegateFlags === true) {
      entry.runs[command]({ flags: {}, lists: {}, positional: [], raw: rest });
      return;
    }

    const declared = [...doc.flags, 'help'];
    const takesFlag = (name: string): boolean => declared.includes(name);
    const refuseUndeclared = (names: readonly string[]): never => {
      const hints = doc.undeclaredFlagHints ?? {};
      const hinted = names.find((name) => Object.hasOwn(hints, name));
      const hint = hinted === undefined ? '' : `; ${hints[hinted]}`;
      throw new UsageError(`${command} takes no --${names.join(', --')}; it takes --${declared.join(', --')}${hint}`);
    };
    // Commands with a legacy refusal need the parsed invocation to preserve its ordering and wording.
    const checkFlagName = doc.refuseUndeclaredFlags === undefined
      ? (name: string): void => { if (!takesFlag(name)) refuseUndeclared([name]); }
      : undefined;
    const parsed = parseArgs(rest, REPEATABLE_FLAGS[command], checkFlagName);
    const { flags, lists, positional } = parsed;
    const undeclared = Object.keys(flags).filter((name) => !takesFlag(name));
    if (undeclared.length > 0) {
      doc.refuseUndeclaredFlags?.(undeclared, doc.flags, parsed);
      refuseUndeclared(undeclared);
    }
    checkFlagValues(command, lists);
    if (flags.help !== undefined) {
      console.log(commandHelp(command, docs));
      process.exit(0);
    }
    checkPositionals(command, positional, flags.cut !== undefined || flags.rig !== undefined);
    entry.runs[command]({ flags, lists, positional, raw: rest, now: entry.now, sourceDateEpoch: entry.sourceDateEpoch });
  } catch (err) {
    refuse(err, command, USAGE, entry);
  }
}
