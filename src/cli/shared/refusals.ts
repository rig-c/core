import { BallotError } from '../../ballot.ts';
import { ChainFitError } from '../../chainfit.ts';
import { CheckError } from '../../check.ts';
import { CompileError } from '../../compile.ts';
import { compileErrorLine } from '../../guide.ts';
import { IngestError } from '../../ingest.ts';
import { InspectError } from '../../inspect.ts';
import { SplitError } from '../../meshsplit.ts';
import { NotAPngError } from '../../png.ts';
import { PoseError } from '../../pose.ts';
import { CandidateAtlasError, CandidatePairError, GeometryError, PoserChoiceError, UnframeablePoseError } from '../../render_shared.ts';
import { RepackError } from '../../repack.ts';
import { SpineRuntimeError } from '../../spine_side.ts';
import { MissingFlagError, UsageError } from '../args.ts';
import { dropLine } from '../build_command.ts';
import { StdoutWriteError } from '../write_whole.ts';

/**
 * `explain` refusing a pair it cannot pose — a usage error in kind, printed
 * without the usage block for `PoseError`'s and `IngestError`'s reason: the
 * message names an attachment, a region and two flags, and reprinting every
 * command's usage under it buries the one line that says what to change.
 */
export class ExplainError extends Error {}

/** An install refused before its first write — nothing to install, or an entry in the way. Exit 1. */
export class SkillsInstallError extends Error {}

/** `guide` asked for a rule or a section the guide does not have (issue #1397): a refusal by `GUIDE_RULE_KNOWN` or `GUIDE_SECTION_KNOWN`, whose message is the whole line. Exit 1. */
export class GuideError extends Error {}

/**
 * A delegating command (`CommandDoc.delegate`, issue #1457) that could not hand
 * over: the package it delegates to does not resolve, or resolves without the
 * bin it names. Nothing ran, so the exit is `status` (2) and the message is the
 * whole of what is printed after `rigc <command>: `.
 */
export class DelegateError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

/**
 * A refusal a body throws that the shared chain below does not know, because
 * the class lives in a module only one entry links — `bonedist`'s, whose
 * module poses through spine-core. Printed as `prefix` + the message, then
 * exit `status`.
 */
export interface CliRefusal {
  is(err: unknown): boolean;
  prefix: string;
  status: number;
}

/**
 * Every refusal a command can end on, printed and mapped to its exit code —
 * the chain `cli.ts`'s dispatch always ended on, moved here unchanged (issue
 * #1052) but for `bonedist`'s refusal, which its entry hands over
 * (`CliEntry.refusals`). Anything else is not a refusal and is thrown on.
 */
export function refuse(err: unknown, command: string | undefined, USAGE: string, entry: { refusals?: readonly CliRefusal[] }): never {
  if (err instanceof MissingFlagError) {
    console.error(`rigc: ${err.message}`);
    process.exit(2);
  }
  if (err instanceof UsageError) {
    console.error(`rigc: ${err.message}\n\n${USAGE}`);
    process.exit(2);
  }
  // A ballot refuses on its arguments, like a usage error, but its messages are
  // long enough that reprinting the whole usage under them buries the reason.
  if (err instanceof BallotError) {
    console.error(`rigc vote: ${err.message}`);
    process.exit(2);
  }
  if (err instanceof CompileError) {
    // The site's code points at its one AUTHORING row; uncoded library errors keep the legacy section.
    console.error(compileErrorLine(err.message, err.code));
    // The drops the compile recorded before it stopped, in the same line the
    // green build prints (issue #671). They were reported from the compile
    // RESULT alone, so the run that failed BECAUSE a file was missing was the
    // one run that never named the file. On stderr with the refusal rather than
    // on stdout, so redirecting one stream does not separate a fact from the
    // sentence it explains.
    for (const dropped of err.droppedStates ?? []) console.error(dropLine(dropped));
    process.exit(1);
  }
  if (err instanceof CheckError) {
    console.error(`rigc check error: ${err.message}`);
    process.exit(1);
  }
  // The refusals of bodies only this entry registers — `bonedist`'s, whose module poses through spine-core — checked
  // where the chain always checked them. Every class in it is unrelated to every other, so the place is not load-bearing.
  for (const refusal of entry.refusals ?? []) {
    if (refusal.is(err)) {
      console.error(`${refusal.prefix}${(err as Error).message}`);
      process.exit(refusal.status);
    }
  }
  // Like a usage error in kind — a missing directory, an unreadable frame — but
  // its messages name a path and a reason, and reprinting the whole usage under
  // them buries that.
  if (err instanceof PoseError) {
    console.error(`rigc pose: ${err.message}`);
    process.exit(2);
  }
  // A refusal of the invocation, like the two below it, and exit 2 for the same
  // reason: nothing was posed and nothing was written, so it is the command line
  // that has to change (issue #697).
  if (err instanceof ExplainError) {
    console.error(`rigc explain: ${err.message}`);
    process.exit(2);
  }
  // Same kind as a PoseError, and printed the same way for the same reason: the
  // messages name a path, a bone or an attachment, and reprinting the whole
  // usage under them buries the one line that says what to change.
  // A view refused before anything was drawn (issue #1357): a name the build does not have, a time off render's
  // frame grid, a box with no size. The message lists what exists; the usage under it would bury that.
  if (err instanceof InspectError) {
    console.error(`rigc inspect: ${err.message}`);
    process.exit(2);
  }
  if (err instanceof ChainFitError) {
    console.error(`rigc chainfit: ${err.message}`);
    process.exit(2);
  }
  // A usage error in kind — an option that contradicts the file it was given —
  // and exit 2 for that reason rather than 1: nothing was compiled and nothing
  // was written, so it is the invocation that has to change (issue #626). It is
  // raised in `src/ingest.ts` rather than here because the library caller who
  // passes the same contradiction deserves the same refusal, and one rule in one
  // place is what stops the two from drifting apart.
  if (err instanceof IngestError) {
    console.error(`rigc ingest: ${err.message}`);
    process.exit(2);
  }
  // A repack refused (issue #1169): an atlas it cannot lift exactly, a repack that lost something, or an `--out`
  // it will not write into. The message names every reason and says that nothing was written; `status` is 1 for a
  // file that is not what a repack needs and 2 for an invocation that has to change.
  if (err instanceof RepackError) {
    console.error(`rigc repack: ${err.message}`);
    process.exit(err.status);
  }
  // A split refused (issue #1414): a name the specs do not have (2 — the invocation has to change), or something
  // the specs hold that the split cannot carry (1). The message names it, and the usage under it would bury that.
  if (err instanceof SplitError) {
    console.error(`rigc split: ${err.message}`);
    process.exit(err.status);
  }
  // A page or frame that is not a PNG rigc can read, from any command that
  // opens one (`render`, `check`, `preview`, …) — issue #732. The sentence is
  // the one reader's and already names the file, what it is and what rigc
  // reads; a stack under it is the tool describing its own internals instead.
  // Exit 1, like a compile error: the invocation was fine, a file was not.
  // A pose that is not finite (issues #864, #873): the invocation was fine and
  // the skeleton posed a NaN or an infinity, so exit 1 like a file that is not
  // a PNG. Raised by the geometry export and by the framing — the one sentence
  // naming the bone or vertex and its value — before the first file is written.
  // A pose whose every drawn vertex sits at one point (issue #997), from
  // `render` or `check`: exit 2 like *nothing to draw*, the other framing
  // refusal, because the usual fix is the invocation's — `--skin` — and nothing
  // was written. A `GeometryError` in kind, so it is caught before that.
  if (err instanceof UnframeablePoseError) {
    console.error(`rigc ${command}: ${err.message}`);
    process.exit(2);
  }
  if (err instanceof GeometryError) {
    console.error(`rigc render: ${err.message}`);
    process.exit(1);
  }
  // `--poser core` on an input the core cannot carry (issue #968): a refusal of
  // the invocation, nothing written, and the message names the input and why —
  // the usage under it would bury that. Without the flag the same refusal is a
  // fallback to spine-core, named on the render's `poser` line instead.
  if (err instanceof PoserChoiceError) {
    console.error(`rigc ${command}: ${err.message}`);
    process.exit(2);
  }
  if (err instanceof NotAPngError) {
    console.error(`rigc: ${err.message}`);
    process.exit(1);
  }
  // An input posed through spine-core — a Spine export, `--poser spine`, a
  // fallback — on a run where the runtime cannot be used (issue #1014). The
  // sentence names the input and why it needs the runtime; exit 1, like a file
  // that is not a PNG: the invocation was fine and the run could not pose it.
  // A candidate with no atlas beside it that has to be read through one (issue
  // #1020): a refusal of the invocation like a missing atlas on an export, exit
  // 2 and nothing written, and the message names the file and why it is needed.
  if (err instanceof CandidateAtlasError) {
    console.error(`rigc ${command}: ${err.message}`);
    process.exit(2);
  }
  // A skeleton spine-core could not load against the atlas beside it (issue #1033) — on a rigc build, a
  // skeleton.json or an atlas from another build beside this one's model document. The same class as the
  // missing atlas above: nothing was posed or written, and it is the directory the command was pointed at that
  // has to change. The message names both files, the reason the runtime drew them and the runtime's own words.
  // Since issue #1042 also `bonedist` and `bench --bones` on either side, and a page a candidate is drawn from that
  // is not there, whichever poser draws it.
  if (err instanceof CandidatePairError) {
    console.error(`rigc ${command}: ${err.message}`);
    process.exit(2);
  }
  if (err instanceof SpineRuntimeError) {
    console.error(`rigc ${command}: ${err.message}`);
    process.exit(1);
  }
  // An install refused before its first write (issue #831): the invocation was
  // fine and an entry on disk was not what this command would write, so exit 1
  // like a file that is not a PNG. The message names every such entry, what is
  // there and what was required; the usage under it would bury that.
  if (err instanceof SkillsInstallError) {
    console.error(`rigc skills install: ${err.message}`);
    process.exit(1);
  }
  // A document the reader stopped taking (issue #1487): exit 1 like a lookup that could not answer, and the line
  // says how many bytes went out of how many and why — a silent short write is what `writeWhole` exists to refuse.
  if (err instanceof StdoutWriteError) {
    console.error(`rigc ${command}: ${err.message}`);
    process.exit(1);
  }
  // A rule or section the guide does not have (issue #1397): exit 1 like a lookup that found nothing, and the
  // message names what was asked and the nearest real names — the usage under it would bury them.
  if (err instanceof GuideError) {
    // The message is the whole line — `FAIL  GUIDE_RULE_KNOWN: …` or `FAIL  GUIDE_SECTION_KNOWN: …`, with its pointer.
    console.error(err.message);
    process.exit(1);
  }
  // A delegate that could not be handed the run (issue #1457): one line naming the package and what to run, nothing else —
  // the usage under it would bury the one command that fixes it.
  if (err instanceof DelegateError) {
    console.error(`rigc ${command}: ${err.message}`);
    process.exit(err.status);
  }
  throw err;
}
