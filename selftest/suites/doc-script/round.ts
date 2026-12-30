import { harnessTemp } from '../../support/harness-temp.ts';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { docScratchPrefix, type DocScript, type DocClaim } from './scanner.ts';

/** What one command a document states actually did. */
interface DocOutcome {
  /** The exit status of the script that fed it. */
  scriptStatus: number | null;
  /** The exit status of the command itself. */
  status: number | null;
  /** Assertion → the verdict the run printed for it. A FAIL anywhere wins. */
  verdicts: Map<string, string>;
  /** Whether the `--out` the command names is there afterwards. */
  wrote: boolean;
  /** What the tool said when it refused, so a detail can quote it. */
  stderr: string;
}

/**
 * Run one round: every verified script, then every command that reads one.
 *
 * ⚠️ The scripts go first as a group rather than each before its own command,
 * and the licence for that is asserted rather than assumed — `DS01` requires
 * that no script in the population reads another's product, which makes the two
 * orders the same execution. What it buys is the rotated-products plant: a
 * script handed its neighbour's path has to be able to write it before the
 * neighbour's command goes looking, or that plant would only ever measure a
 * missing file, which is the plant beside it.
 *
 * ⚠️ Every `/tmp/` a document hardcodes is redirected into this round's own
 * directory, which is removed afterwards. Two runs of `bun run selftest` at once
 * would otherwise share `/tmp/swapped.motion.json` and one would read the
 * other's; and a script the page points at the repository is refused by
 * `scanDocScripts` rather than run, so nothing here writes into the tree.
 */
export function runDocScriptRound(
  scripts: readonly DocScript[],
  edits: ReadonlyMap<string, string>,
  treeRoot: string,
): Map<string, DocOutcome> {
  /** The gutter line every verdict of a rigc report is printed on. */
  const verdictLine = /^ {2}(PASS|FAIL|SKIP) {2}(A\d\d_[A-Z\d_]+)/;
  const dir = mkdtempSync(join(harnessTemp(), 'rigc-doc-script-'));
  const outcomes = new Map<string, DocOutcome>();
  try {
    const here = (text: string): string => text.split(docScratchPrefix()).join(`${dir}/`);
    const scriptStatus = new Map<string, number | null>();
    for (const script of scripts) {
      const run = spawnSync(process.execPath, ['-e', here(edits.get(script.where) ?? script.source)], {
        cwd: treeRoot,
        encoding: 'utf8',
      });
      scriptStatus.set(script.where, run.status);
    }
    for (const script of scripts) {
      const run = spawnSync(process.execPath, ['cli.ts', ...script.argv.map(here)], {
        cwd: treeRoot,
        encoding: 'utf8',
      });
      const verdicts = new Map<string, string>();
      for (const line of `${run.stdout}`.split('\n')) {
        const found = verdictLine.exec(line);
        if (found === null) continue;
        if (found[1] === 'FAIL' || !verdicts.has(found[2])) verdicts.set(found[2], found[1]);
      }
      outcomes.set(script.where, {
        scriptStatus: scriptStatus.get(script.where) ?? null,
        status: run.status,
        verdicts,
        wrote: script.out !== null && existsSync(here(script.out)),
        stderr: `${run.stderr}`.trim(),
      });
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  return outcomes;
}

/**
 * Everything the runs disagree with the pages about.
 *
 * Three clauses per script and not one of them is a figure: the verdict every
 * claim states, read off the run's own gutter; the tool's emit rule, read off
 * two channels that cannot agree by accident — the exit status and whether the
 * `--out` is there; and the page's own `refused, and nothing written`, taken
 * from the verdicts the page states and from nothing else.
 */
export function judgeDocScripts(
  scripts: readonly DocScript[],
  claims: readonly DocClaim[],
  outcomes: ReadonlyMap<string, DocOutcome>,
): string[] {
  const faults: string[] = [];
  for (const script of scripts) {
    const outcome = outcomes.get(script.where);
    if (outcome === undefined) {
      faults.push(`${script.where}: nothing ran it, so nothing here says whether its page is still right about it`);
      continue;
    }
    if (outcome.scriptStatus !== 0) {
      faults.push(`${script.where}: the script itself exited ${String(outcome.scriptStatus)} rather than running to the end`);
    }
    const mine = claims.filter((one) => one.file === script.file && one.label === script.label);
    for (const claim of mine) {
      const got = outcome.verdicts.get(claim.assertion) ?? 'nothing at all';
      if (got !== claim.verdict) {
        faults.push(
          `${claim.where}: the page states ${claim.assertion} ${claim.verdict} for the build \`${script.where}\` feeds, ` +
            `and \`${(script.command ?? '').split('\n')[0].trim()}\` printed ${got}`,
        );
      }
    }
    if ((outcome.status === 0) !== outcome.wrote) {
      faults.push(
        `${script.where}: the build exited ${String(outcome.status)} and ${outcome.wrote ? 'wrote' : 'did not write'} ` +
          `\`${script.out ?? ''}\`, so its status and its artifact disagree about whether it was refused`,
      );
    }
    const refused = mine.some((claim) => claim.verdict === 'FAIL');
    if (refused === outcome.wrote) {
      faults.push(
        `${script.where}: the page states ` +
          `${refused ? 'a FAIL, so this build is refused and writes nothing' : 'no FAIL, so this build is green'}, and it ` +
          `${outcome.wrote ? 'wrote' : 'wrote nothing'} (exit ${String(outcome.status)}` +
          `${outcome.stderr === '' ? '' : `; ${outcome.stderr}`})`,
      );
    }
  }
  return faults;
}

/** A document with one line blanked to a bare `#` — how the label plant is applied. */
export function docWithBlankedLine(text: string, line: number): string {
  const lines = text.split('\n');
  lines[line - 1] = '#';
  return lines.join('\n');
}

/** A script that stops writing anything: every `Bun.write` line taken off it. */
export function scriptWithoutItsWrite(source: string): string {
  return source
    .split('\n')
    .filter((line) => !line.includes('Bun.write('))
    .join('\n');
}

/** A script that writes somebody else's product instead of its own. */
export function scriptWritingInstead(script: DocScript, path: string): string {
  return script.source.split(`"${script.writes[0]}"`).join(`"${path}"`);
}
