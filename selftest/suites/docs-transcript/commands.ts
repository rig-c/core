import { type DocsQuoteCommand } from './anchors.ts';
import { galleryBlocks, type TranscriptRun } from '../../support/transcript-readers.ts';
import { existsSync, mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { harnessTemp } from '../../support/harness-temp.ts';
import { spawnSync } from 'node:child_process';
import { spawnFailed } from '../../support/process-result.ts';
import { runCli } from '../../support/run-cli.ts';

/** A shell word with one layer of single quotes taken off, when the whole word is quoted and holds no space. */
export function docsQuoteUnquoted(word: string): string {
  return /^'[^'"\s]*'$/.test(word) ? word.slice(1, -1) : word;
}

/**
 * The statements of one fenced block — a shell line at a time, a `\` at the end
 * of a line holding the next one open.
 *
 * Comments come off before anything else, which is what stops a `# (a) …` label
 * being read as part of the command below it.
 */
function docsQuoteStatements(body: readonly string[], first: number): Array<{ line: number; text: string }> {
  const out: Array<{ line: number; text: string }> = [];
  let held: string[] = [];
  let at = first;
  for (let i = 0; i < body.length; i++) {
    const line = body[i];
    if (held.length === 0 && /^\s*#/.test(line)) continue;
    if (held.length === 0) at = first + i;
    held.push(line.replace(/\s+#.*$/, ''));
    if (/\\\s*$/.test(line)) continue;
    const text = held.join(' ').replace(/\\\s+/g, ' ').replace(/\s+/g, ' ').trim();
    if (text !== '') out.push({ line: at, text });
    held = [];
  }
  if (held.length > 0) {
    const text = held.join(' ').replace(/\\\s+/g, ' ').replace(/\s+/g, ' ').trim();
    if (text !== '') out.push({ line: at, text });
  }
  return out;
}

/** How a page spells an invocation of this tool: from a checkout, or installed. */
export function docsQuoteInvocation(): RegExp {
  return /^(?:bun cli\.ts|rigc)\s+([a-z][a-z-]*)\b/;
}

/**
 * Is this argument something the tool would have to open?
 *
 * A slash or an extension, because both forms appear: `gallery/squash/rig.json`
 * and `candidate.json`. Getting this wrong is not silent in the safe direction
 * — a path-shaped word this misses is one the runner passes through to a
 * command it then runs, which is how `--json report.json` would have written
 * into the checkout.
 */
export function docsQuoteLooksLikePath(word: string): boolean {
  // A number list is not a path, whatever it ends in: `--viewport
  // 20.4013,31.8317,119.1974,153.8671` ends in `.8671` and was reported as a
  // path the repository does not carry until this line was here.
  if (/^[\d.,+-]+$/.test(word)) return false;
  return /\//.test(word) || /\.[A-Za-z0-9]{1,6}$/.test(word);
}

/**
 * Every rigc invocation a document states, with the reason each unrunnable one
 * is unrunnable.
 *
 * ⛔ Read out of fences that carry an info string ONLY. A plain fence is output,
 * which is the split the population itself is made on — and it is not a nicety:
 * `docs/INGEST.md` opens four transcripts with the bare line `rigc render`,
 * `rigc diff`, `rigc check`, `rigc pose`, which is the tool's own report header.
 * Reading those as invocations ran four commands that could only print usage.
 */
export function docsQuoteCommands(file: string, text: string, root: string): DocsQuoteCommand[] {
  const out: DocsQuoteCommand[] = [];
  for (const block of galleryBlocks(text)) {
    if (block.info === '') continue;
    // A `<placeholder>` is resolvable only against an `--out` in its OWN fence:
    // one fence is one runnable unit, as `DS01`'s runner has it.
    const produced = new Set<string>();
    for (const statement of docsQuoteStatements(block.lines, block.line + 1)) {
      if (!docsQuoteInvocation().test(statement.text)) continue;
      const argv = statement.text.replace(docsQuoteInvocation(), '$1').split(' ');
      const outAt = argv.indexOf('--out');
      const command: DocsQuoteCommand = {
        file,
        line: statement.line,
        text: statement.text,
        argv,
        outAt,
        kind: null,
        reason: null,
        hole: false,
      };
      const falls = (kind: DocsQuoteCommand['kind'], reason: string): void => {
        command.kind = kind;
        command.reason = reason;
      };
      if (/[…]|\.\.\./.test(statement.text)) falls('elided', 'the command it states is elided');
      else {
        for (let i = 1; i < argv.length; i++) {
          // One layer of quotes around a word with no space in it is taken off
          // (issue #887): `'ref-big/light@4fps/f0002.png'` is one word however a
          // shell reads it, and it is the only quoting two of the tree's `pose`
          // commands carry. Anything a shell would read differently still falls.
          argv[i] = docsQuoteUnquoted(argv[i]);
          const word = argv[i];
          if (outAt >= 0 && i === outAt + 1) continue; // the one value this runner supplies
          if (produced.has(word)) continue;
          if (/[<>]/.test(word)) {
            falls('placeholder', `it reads \`${word}\`, a placeholder no \`--out\` of its own fence writes`);
            break;
          }
          if (/['"]/.test(word)) {
            falls('quoted', `it reads \`${word}\`, which carries shell quoting this runner does not parse`);
            break;
          }
          if (word.startsWith('-')) continue;
          if (!docsQuoteLooksLikePath(word)) continue;
          if (word.startsWith('/')) {
            falls('absolute', `it reads \`${word}\`, an absolute path outside this repository`);
            break;
          }
          if (!existsSync(join(root, word))) {
            // `absent` or `untracked` is settled below, in one call, once every
            // absent path is known: the two mean different things and only one
            // of them is a HOLE. The reason holds the bare path until then.
            falls('absent', word);
            break;
          }
        }
      }
      if (command.reason === null && outAt >= 0 && /^<[^<>]+>$/.test(argv[outAt + 1] ?? '')) {
        produced.add(argv[outAt + 1]);
      }
      out.push(command);
    }
  }
  return out;
}

/**
 * Which of these absent paths the repository deliberately does not track.
 *
 * 🔒 Asked of git, in a throwaway repository holding this repository's own
 * `.gitignore`, and never of the live tree. `git check-ignore` reads today's
 * disk: it answers IGNORED for `examples` only while that name happens to be a
 * real directory, and in the worktree this was written in — where it was a
 * symlink to one — it refused the whole query with *"beyond a symbolic link"*.
 * The same command in a repository with nothing in it but the ignore file
 * answers the question that was actually asked, which is about the RULES.
 */
export function docsQuoteIgnored(paths: string[], root: string): { ignored: Set<string>; fault: string | null } {
  if (paths.length === 0) return { ignored: new Set<string>(), fault: null };
  const dir = mkdtempSync(join(harnessTemp(), 'rigc-docsquote-ignore-'));
  try {
    writeFileSync(join(dir, '.gitignore'), readFileSync(join(root, '.gitignore'), 'utf8'));
    const init = spawnSync('git', ['init', '-q', dir], { encoding: 'utf8' });
    if (init.error !== undefined || init.status !== 0) {
      return { ignored: new Set<string>(), fault: 'git could not make the throwaway repository the ignore rules are asked in' };
    }
    const asked = spawnSync('git', ['-C', dir, 'check-ignore', '--stdin'], { input: paths.join('\n'), encoding: 'utf8' });
    // Exit 1 means "none of them matched", which is an answer and not a failure.
    if (spawnFailed(asked) || (asked.status !== 0 && asked.status !== 1)) {
      return {
        ignored: new Set<string>(),
        fault: `git could not say which of ${paths.length} absent path(s) this repository deliberately does not track`,
      };
    }
    return { ignored: new Set(asked.stdout.split('\n').filter((line) => line !== '')), fault: null };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * What a git working copy looks like right now, as one string.
 *
 * 🚨 This suite runs commands **a document wrote for a reader who has a
 * checkout**, and the reader's checkout is where those commands are meant to
 * write. `--out` is the one value redirected, and the only thing standing
 * between the rest and this tree is that every other path-shaped argument has
 * to already exist: a `--json report.json` pointed at a file that DOES exist
 * would be run and would overwrite it. That is an argument, and an argument is
 * not a measurement — so the round is bracketed by this and a difference is a
 * fault. `DQ03` shows it firing, on a throwaway repository rather than on this
 * one, because a probe that proved it by dirtying the tree would be the defect.
 */
export function docsQuoteWorkingCopy(dir: string): string {
  const seen = spawnSync('git', ['-C', dir, 'status', '--porcelain', '--untracked-files=all'], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  if (seen.error !== undefined || seen.status !== 0) return `git could not read the working copy at ${dir}`;
  return seen.stdout.split('\n').sort().join('\n');
}

/**
 * Run one document's pool, in the order the page states it.
 *
 * Memoised on the resolved argv with `--out`'s value blanked, so two pages
 * stating the same command are one subprocess — and two that differ by one flag
 * are not, which is why the key is the argv and not the page's own wording.
 */
export function docsQuotePool(
  commands: readonly DocsQuoteCommand[],
  roundDir: string,
  memo: Map<string, { run: TranscriptRun; out: string | null }>,
): TranscriptRun[] {
  const produced = new Map<string, string>();
  const runs: TranscriptRun[] = [];
  for (const command of commands) {
    if (command.reason !== null) continue;
    const fresh = join(roundDir, `out-${memo.size}-${runs.length}`);
    const key = command.argv
      .map((word, i) => (command.outAt >= 0 && i === command.outAt + 1 ? '<out>' : (produced.get(word) ?? word)))
      .join(' ');
    const cached = memo.get(key);
    // 🔒 **A memoised run hands back the directory IT wrote, not a fresh name.**
    // The placeholder a later command reads has to name artifacts that exist, and
    // on a cache hit nothing writes to `fresh` — so registering `fresh` against
    // the placeholder pointed every reader of it at an empty path and the run
    // that reads it failed for a reason no page states. Found by issue #678: two
    // fences in `docs/AUTHORING.md` state the same `gallery/squash` build with
    // different `--out`s, and the second one's `render`/`check` were never run.
    const out = cached?.out ?? fresh;
    const argv = command.argv.map((word, i) =>
      command.outAt >= 0 && i === command.outAt + 1 ? out : (produced.get(word) ?? word),
    );
    if (command.outAt >= 0 && /^<[^<>]+>$/.test(command.argv[command.outAt + 1] ?? '')) {
      produced.set(command.argv[command.outAt + 1], out);
    }
    if (cached !== undefined) {
      runs.push(cached.run);
      continue;
    }
    const result = runCli(argv);
    const run: TranscriptRun = {
      command: command.text,
      lines: `${result.stdout}${result.stderr}`.split('\n'),
      status: result.status,
    };
    memo.set(key, { run, out: command.outAt >= 0 ? out : null });
    runs.push(run);
  }
  return runs;
}
