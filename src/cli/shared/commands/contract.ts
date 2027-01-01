import type { parseArgs } from '../../args.ts';

/**
 * A command whose body differs by entry (issue #1060): the body the entry that
 * links none of spine-core runs under the same name, as that entry's page
 * documents it. `runtime.for` still says what the full entry's body runs
 * through the runtime for, and the full entry's page is the command's own
 * fields, unchanged; the second entry's page takes `usage`, `flags` (the
 * command's own where this states none) and `notes` from here
 * (`entryCommands`). Registered by `../../core_commands.ts`'s `CORE_ENTRY_RUNS`,
 * which only the second entry registers — `RC26` holds each body to the
 * closure of the module that registers it.
 */
interface CoreBody {
  usage: string[];
  flags?: string[];
  notes: string[];
}

export interface CommandDoc {
  name: string;
  /** One or more invocation forms, each already spelling the command name. */
  usage: string[];
  /** Flag names (into FLAG_MEANINGS/FLAG_VALUES), in display order. `--help` is appended automatically. */
  flags: string[];
  /** Preserve a command's existing diagnostic for flags outside its declaration. A return uses the shared refusal. */
  refuseUndeclaredFlags?: (names: readonly string[], declared: readonly string[], args: ReturnType<typeof parseArgs>) => void;
  /** One clause the shared refusal ends with for an undeclared flag, by flag name: where the thing asked for is done. */
  undeclaredFlagHints?: Readonly<Record<string, string>>;
  /**
   * Per-command wording for a flag whose value or meaning genuinely differs here.
   *
   * ⚠️ The default above it — one meaning per flag name, everywhere — is the rule
   * and this is the named exception to it, not a second table. What earns an entry
   * is the criterion rather than a headcount: the flag is **shared with another
   * command**, and it means something different in this one. Examples, and not an
   * inventory: `--out` is a directory of artifacts to `build`, a directory of specs
   * to `ingest`, a directory of pictures to
   * `render` and one file to `preview` and `vote`; `--fps` is the rate a frame set
   * was RECORDED at to `check`, which reads it off a sidecar, and the rate to
   * SAMPLE at to `render`, which is choosing it; `--candidate` is one artifact
   * everywhere except `vote`, which is the one command that takes several and is
   * the reason there is a ballot at all. Writing any of them as one sentence
   * covering every command would leave every command's own help less true.
   *
   * ⛔ The other side of the criterion, which is the one that keeps this from
   * becoming the second table it says it is not: a flag no other command takes has
   * nothing to differ FROM, so its wording belongs in `FLAG_MEANINGS` /
   * `FLAG_VALUES` in `../../flag_help.ts` and an entry here for it buys only a second place to look.
   * Both halves are read off `--help` by `CLI71` in `selftest.ts`, which is why
   * this sentence no longer counts anything: it said *"three"* where #605 counted
   * nine, and nothing had ever compared the two.
   */
  overrides?: Record<string, { value?: string; meaning?: string }>;
  /**
   * Lines printed under the flag table: what this command's own figures mean.
   *
   * ⚠️ Not a second place to describe a flag. It exists for what is true of the
   * **command** and of no flag it takes — and the case that earned it is issue
   * #678: `pose` and `chainfit` each say *"it is a reporting threshold, not a
   * pass bar"* on the flag that carries their threshold, and `check` has no such
   * flag, so its page said nothing at all about whether any of its figures is a
   * bar to beat. An agent reading `slot drift worst 3.7 px` off a correct rig had
   * no page to consult and no exit code to read it in.
   */
  notes?: string[];
  /**
   * What the command's body reaches of spine-core, as data (issue #1052):
   * `false` when nothing — it runs in an entry that links none of the runtime
   * (`cli_core.ts`) — and otherwise what it runs through the runtime for,
   * which is what that entry says when it refuses the command. ⚠️ Not a
   * claim anybody keeps by hand: `RC26` in `selftest.ts` derives it from the
   * import graph of the module whose bodies register the command, and a
   * mark that disagrees with the graph is red by name.
   *
   * `rerunsTheGate` marks a command whose body re-runs the gate `build` ran
   * before it wrote (`validate`): refused by the entry that links none of the
   * runtime and pointed at a rigc build, its refusal says that gate already
   * ran (`gatedOnWrite`, issue #1097).
   */
  runtime: false | { for: string; core?: CoreBody; rerunsTheGate?: true };
  /**
   * Whether the command exists for the Spine format — reads, writes, compares
   * or embeds Spine skeleton data as the whole of what it does with it — so
   * the commands that are Spine's without being the runtime's (`ingest`,
   * `diff`) can be moved to another side in one place.
   */
  spineFormat: boolean;
  /** The command's delegate owns its flags and help. */
  delegateFlags?: true;
  /**
   * A command whose body is another package's bin (issue #1457): the dispatch
   * hands it every argument after the name untouched — nothing is parsed as a
   * flag, `--help` included, so its page is the delegate's own — and the
   * delegate's exit code is the command's. `flags` is empty for that reason:
   * rigc documents no flag of a program it does not own. A control that reads
   * a command's flag table off `--help` reads it off the commands without this.
   *
   * `bareTarget` and `subcommands` (issue #1486): a first argument that is none
   * of `subcommands` and does not start with `-` is a target, handed over as
   * `<bareTarget> <target> …` — the one rewrite the launcher makes.
   */
  delegate?: { package: string; bin: string; bareTarget?: string; subcommands?: readonly string[] };
}
