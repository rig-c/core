import { existsSync, mkdirSync, statSync, copyFileSync, mkdtempSync } from 'node:fs';
import { join, relative, basename } from 'node:path';
import { galleryBlocks, type TranscriptRun } from '../../support/transcript-readers.ts';
import { docStatements } from '../../support/doc-text.ts';
import { docsQuoteUnquoted, docsQuoteInvocation, docsQuoteLooksLikePath } from './commands.ts';
import { spawnSync } from 'node:child_process';
import { type DocsQuoteCommand } from './anchors.ts';

// --- setup fences (issue #887) ---------------------------------------------
//
// ⭐ **A fence whose info string carries the word `setup` is executed, before
// the page's invocations, in a directory of the round's own — and it is
// executed by THIS RUNNER, never by a shell.** Four statements are understood,
// the four the tree's pages actually state: `mkdir -p`, `cd`, `cp` and
// `bun -e '…'`, split on `&&`. Anything else is refused by name, and so is any
// path that would leave the directory: absolute, home-relative, carrying a
// `..`, or asking for an expansion the shell would have done.
//
// 🔒 **Why this and not "pages must state their inputs as files the tree
// ships".** The suite's bar is that a green run cannot depend on the reader's
// shell, and a runner that interprets four statements itself meets it exactly —
// there is no shell in the loop to depend on, and `bun` is the repository's own
// runtime. The alternative would move `docs/MOTION.md` §6's plates and frames
// into the tree and make the section runnable only from a checkout, when it is
// written so that a reader with nothing but the installed package can run it end
// to end; that is a regression in the product to make the gate's life easier,
// and it would rewrite a section another card owns.
//
// **What a page with a setup fence gets.** Its invocations run in that
// directory, from wherever the last `cd` left it, and the directory is an
// OVERLAY on the checkout: a path the setup or an earlier `--out` wrote is read
// from the overlay, any other path falls through to the checkout at the same
// relative place, and `--out` writes into the overlay under the name the page
// spells. So a later command reading what an earlier one wrote is reached with
// no placeholder — which is the reader's own model of a shell session, and the
// reason the redirection rule above cannot serve here.
//
// ⚠️ **What this cannot promise, stated because it is a limit and not a
// feature.** `bun -e` runs JavaScript, and a script can compute a path this
// runner never sees. What is refused is every string LITERAL in the script that
// escapes — an absolute path or a `..` — which is how the tree's scripts name
// what they write; a path built out of pieces is not read. The working-copy
// bracket around the round is what measures the checkout itself.

/** The word in a fence's info string that makes it setup this runner executes. */
function docsQuoteSetupTag(): string {
  return 'setup';
}

export function docsQuoteIsSetup(info: string): boolean {
  return info.split(/\s+/).includes(docsQuoteSetupTag());
}

/** Why a path in a setup statement or an overlay `--out` would leave the round's directory, or null. */
function docsQuoteEscape(word: string): string | null {
  if (word.startsWith('/')) return 'it is an absolute path';
  if (word.startsWith('~')) return 'it is relative to a home directory';
  if (/[$`*?{}]/.test(word)) return 'it asks for an expansion a shell would perform and this runner does not';
  if (word.split('/').includes('..')) return 'it climbs out with `..`';
  return null;
}

/** One statement's parts, split on `&&` outside single quotes. */
function docsQuoteSetupParts(text: string): string[] {
  const parts: string[] = [];
  let held = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === "'") quoted = !quoted;
    if (!quoted && text.startsWith('&&', i)) {
      parts.push(held.trim());
      held = '';
      i++;
      continue;
    }
    held += text[i];
  }
  if (held.trim() !== '') parts.push(held.trim());
  return parts.filter((part) => part !== '');
}

/** Where a path the page spells lives: the overlay if something wrote it there, else the checkout at the same place. */
function docsQuoteOverlayPath(word: string, cwd: string, sandbox: string, root: string): string | null {
  if (existsSync(join(cwd, word))) return join(cwd, word);
  const tree = join(root, relative(sandbox, cwd), word);
  return existsSync(tree) ? tree : null;
}

/**
 * Execute a page's setup fences, in page order, inside `sandbox`.
 *
 * Stops at the first statement it refuses or that fails, because every
 * statement after it may depend on it and a half-built directory is a
 * directory nothing on the page describes.
 */
export function docsQuoteRunSetup(
  file: string,
  text: string,
  sandbox: string,
  root: string,
  ignored: ReadonlySet<string>,
): { cwd: string; ran: string[]; refusals: string[]; hole: string | null } {
  let cwd = sandbox;
  const ran: string[] = [];
  const refusals: string[] = [];
  for (const block of galleryBlocks(text)) {
    if (!docsQuoteIsSetup(block.info)) continue;
    for (const statement of docStatements(block.lines, block.line + 1)) {
      if (statement.comment) continue;
      for (const part of docsQuoteSetupParts(statement.text)) {
        const where = `${file}:${statement.line}`;
        const flat = part.replace(/\\\n\s*/g, ' ').replace(/\s+/g, ' ').trim();
        // A rigc invocation in a setup fence is the page's, and the pool runs it.
        if (docsQuoteInvocation().test(flat)) continue;
        const refuse = (why: string): { cwd: string; ran: string[]; refusals: string[]; hole: string | null } => {
          refusals.push(`${where}  the setup statement \`${flat.slice(0, 72)}\` is refused: ${why}`);
          return { cwd, ran, refusals, hole: null };
        };
        if (/^bun -e '/.test(part)) {
          const source = part.slice(part.indexOf("'") + 1, part.lastIndexOf("'"));
          // Only the two escapes a literal can spell. The rest of what
          // `docsQuoteEscape` refuses is shell syntax, and a script's literals
          // are data — base64, JSON — that carry braces and slashes of their own.
          for (const found of source.matchAll(/(["'`])((?:\\.|(?!\1)[^\\])*)\1/g)) {
            const literal = found[2];
            const why = /^[/~]/.test(literal)
              ? 'a script literal that starts at the root or a home directory writes outside the round'
              : literal.split('/').includes('..')
                ? 'a script literal carrying `..` climbs out of the round'
                : null;
            if (why !== null) return refuse(`its script names \`${literal.slice(0, 48)}\`, and ${why}`);
          }
          const run = spawnSync(process.execPath, ['-e', source], { cwd, encoding: 'utf8', timeout: 60_000 });
          if (run.error !== undefined || run.status !== 0) {
            return refuse(`its script exited ${String(run.status)}: ${`${run.stderr ?? ''}`.trim().split('\n')[0] ?? ''}`);
          }
          ran.push(`${where} bun -e`);
          continue;
        }
        const words = flat.split(' ').map(docsQuoteUnquoted);
        const [verb, ...args] = words;
        if (verb !== 'mkdir' && verb !== 'cd' && verb !== 'cp') {
          return refuse(
            `\`${verb}\` is not one of the four statements a setup fence may state — \`mkdir -p\`, \`cd\`, \`cp\` and ` +
              "`bun -e '…'` — and this runner hands nothing to a shell",
          );
        }
        const operands = verb === 'mkdir' ? args.filter((word) => word !== '-p') : args;
        for (const word of operands) {
          const why = word.startsWith('-') ? `\`${word}\` is a flag this runner does not implement` : docsQuoteEscape(word);
          if (why !== null) return refuse(`\`${word}\`: ${why}`);
        }
        if (verb === 'mkdir') {
          if (operands.length === 0) return refuse('it names no directory');
          for (const word of operands) mkdirSync(join(cwd, word), { recursive: true });
        } else if (verb === 'cd') {
          if (operands.length !== 1) return refuse(`it names ${operands.length} directories where \`cd\` takes one`);
          const next = join(cwd, operands[0]);
          if (!existsSync(next) || !statSync(next).isDirectory()) return refuse(`\`${operands[0]}\` is not a directory it made`);
          cwd = next;
        } else {
          if (operands.length < 2) return refuse('it names no source and destination');
          const target = operands[operands.length - 1];
          for (const source of operands.slice(0, -1)) {
            const from = docsQuoteOverlayPath(source, cwd, sandbox, root);
            // The fetched corpus absent is a HOLE, as it is for an invocation:
            // the setup stops, and nothing is refused, because nothing is wrong
            // with the page.
            if (from === null && ignored.has(source)) return { cwd, ran, refusals, hole: source };
            if (from === null || !statSync(from).isFile()) {
              return refuse(`\`${source}\` is not a file here or in the checkout`);
            }
            const into = join(cwd, target);
            const dest =
              target.endsWith('/') || (existsSync(into) && statSync(into).isDirectory()) ? join(into, basename(source)) : into;
            copyFileSync(from, dest);
          }
        }
        ran.push(`${where} ${verb}`);
      }
    }
  }
  return { cwd, ran, refusals, hole: null };
}

/** Every path a page's setup fences name outside a script, so git can be asked which of them it does not track. */
export function docsQuoteSetupWords(text: string): string[] {
  const words: string[] = [];
  for (const block of galleryBlocks(text)) {
    if (!docsQuoteIsSetup(block.info)) continue;
    for (const statement of docStatements(block.lines, block.line + 1)) {
      if (statement.comment) continue;
      for (const part of docsQuoteSetupParts(statement.text)) {
        if (/^bun -e '/.test(part)) continue;
        for (const word of part.replace(/\\\n\s*/g, ' ').split(/\s+/).map(docsQuoteUnquoted)) {
          if (!word.startsWith('-') && docsQuoteEscape(word) === null && docsQuoteLooksLikePath(word)) words.push(word);
        }
      }
    }
  }
  return words;
}

/**
 * Run the pool of a page that has setup fences, inside its overlay.
 *
 * Every command the static pass did not refuse for its SHAPE is re-derived
 * here, after the setup and every earlier command have run, because what exists
 * is only known then: a path is resolved in the overlay first and the checkout
 * second, and a command reading a path in neither falls out with the static
 * reason for that path — a HOLE where git says the tree does not track it.
 */
export function docsQuoteOverlayPool(
  file: string,
  text: string,
  commands: readonly DocsQuoteCommand[],
  roundDir: string,
  root: string,
  memo: Map<string, { run: TranscriptRun; out: string | null }>,
  ignored: ReadonlySet<string>,
): { runs: TranscriptRun[]; refusals: string[]; ran: string[] } {
  const sandbox = mkdtempSync(join(roundDir, 'overlay-'));
  const setup = docsQuoteRunSetup(file, text, sandbox, root, ignored);
  const runs: TranscriptRun[] = [];
  const refusals = [...setup.refusals];
  const produced = new Map<string, string>();
  for (const command of commands) {
    if (command.kind !== null && command.kind !== 'absent' && command.kind !== 'untracked') continue;
    const argv = [...command.argv];
    let why: { kind: DocsQuoteCommand['kind']; reason: string; hole: boolean } | null = null;
    for (let i = 1; i < argv.length; i++) {
      const word = argv[i];
      if (command.outAt >= 0 && i === command.outAt + 1) {
        if (/^<[^<>]+>$/.test(word)) {
          const fresh = mkdtempSync(join(sandbox, 'out-'));
          produced.set(word, fresh);
          argv[i] = fresh;
          continue;
        }
        const escapes = docsQuoteEscape(word);
        if (escapes !== null) {
          why = { kind: 'absolute', reason: `its \`--out ${word}\` would write outside the page's directory: ${escapes}`, hole: false };
          break;
        }
        continue;
      }
      const mapped = produced.get(word);
      if (mapped !== undefined) {
        argv[i] = mapped;
        continue;
      }
      if (word.startsWith('-') || !docsQuoteLooksLikePath(word)) continue;
      const at = docsQuoteOverlayPath(word, setup.cwd, sandbox, root);
      if (at === null) {
        // A setup that stopped on the fetched corpus takes every path it would
        // have written with it, and those are HOLEs for the same reason.
        const hole = ignored.has(word) || setup.hole !== null;
        why = {
          kind: hole ? 'untracked' : 'absent',
          reason: hole
            ? ignored.has(word)
              ? `it reads \`${word}\`, which this repository generates or fetches rather than tracking`
              : `it reads \`${word}\`, which its page's setup would have written from \`${setup.hole ?? ''}\` — ` +
                'which this repository generates or fetches rather than tracking'
            : `it reads \`${word}\`, which neither its page's setup nor the repository carries`,
          hole,
        };
        break;
      }
      // What the setup or an earlier command wrote is read where it was
      // written, under the name the page gave it; the checkout is read whole.
      if (!at.startsWith(`${sandbox}/`)) argv[i] = at;
    }
    if (why !== null) {
      command.kind = why.kind;
      command.reason = why.reason;
      command.hole = why.hole;
      continue;
    }
    command.kind = null;
    command.reason = null;
    command.hole = false;
    const result = spawnSync(process.execPath, [join(root, 'cli.ts'), ...argv], { cwd: setup.cwd, encoding: 'utf8' });
    const run: TranscriptRun = {
      command: command.text,
      lines: `${result.stdout}${result.stderr}`.split('\n'),
      status: result.status,
    };
    memo.set(`${file} (overlay) ${argv.join(' ')}`, { run, out: null });
    runs.push(run);
  }
  return { runs, refusals, ran: setup.ran };
}
