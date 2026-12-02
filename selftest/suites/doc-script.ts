import { floorProbes } from '../support/floor-probes.ts';
import { probeDetail, reportCase } from '../support/report.ts';
import { raisedBy } from '../support/plant-faults.ts';
import { ROOT } from '../support/root.ts';
import { harnessTemp } from '../support/harness-temp.ts';
import { checkHullOrder, traceOutline } from '../../src/mesh.ts';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { docStatements } from '../support/doc-text.ts';

// ---------------------------------------------------------------------------
// the scripts a document STATES still do what the page says (issue #477)
// ---------------------------------------------------------------------------
//
// ⭐ **Why this suite exists, and why it is not the transcript gate one surface
// over.** `GT01`–`GT06` hold what a page QUOTES to what the tool prints, and
// `CUR01`–`CUR11` hold what a page SAYS ABOUT the tool to the tool. Neither of
// them runs a page's own scripts, and `LS03` — which reads a gallery README's
// invocations — does not either, because a `bun -e` snippet is not a rigc
// invocation. So the tree had an instrument for a doc's output and one for a
// doc's claims, and nothing that ran a doc's commands.
//
// 🚨 It cost a week. `docs/FACE.md` §9.2 states three builds of
// `gallery/portrait`, two of them driven by a `bun -e` script that writes a
// variant motion spec. Script (a) built its deform run as one row of five shifts
// repeated five times — the mesh's own column order, correct while the vertex
// list was row-major. [#375](https://github.com/rig-c/core/issues/375)
// renumbered that list along its outline walk on 2026-09-04 and the script went
// on writing the same five values at the same POSITIONS in a list where a
// position no longer meant a column. A `vertices` run is positional by format,
// so scattered shifts are a perfectly legal deform: the build stayed green,
// nothing on the page moved, and the section spent a week demonstrating
// something other than what it says (#471).
//
// ⭐ **A stale figure shows up at one site; a broken command shows up at every
// figure it feeds.** That one script fed §9.2's comparison table and §9.3's
// `check` row, and the two stayed consistent with each other while diverging
// from the tool — which is why comparing a transcript against one of them is a
// weak signal and running the command is a strong one.
//
// **What this asks, and it is deliberately the cheaper question.** Not *are the
// figures current* — that is #468's business and #474's clause covers the fenced
// half of it — but **does the command still do what the page says it does?** The
// claims it checks are verdicts: `A39_DEFORM_KEEPS_TRIANGLE_WINDING` PASS on one
// build and FAIL on another, and the emit rule under them, `refused, and nothing
// written`. Not one figure is read.
//
// ⚠️ **The reach of that, measured rather than implied, because the limit is the
// first thing a later reader will need.** Reproducing the broken script (a)
// verbatim and running this gate's own comparison: `A35 PASS`, `A39 PASS`, exit
// 0, artifact written — **exactly what the page states for it**, so this suite
// does NOT catch the 2026-09-04 defect it was written after. What it does catch
// is the 2026-09-03 one, which is the same class the other way up: both scripts
// had gone silent, build (b) came back green where the page says FAIL, and this
// suite reports that on the same run. ⇒ A verdict claim is falsifiable exactly
// where the page's own verdict differs from the build the script would produce
// if it did nothing at all — for (b) it does, for (a) it does not. Closing (a)
// needs a figure or a render, and both are a different cost class.
//
// **How the population is derived, one clause at a time and never a list.** The
// universe is `git ls-files` filtered to markdown — the repository's own answer
// to what is in the tree, so no document is left out by a judgement made here.
// Inside it, a script is a `bun -e '…'` statement of a fenced block. Everything
// that narrows it from there is a property of the script, and every script that
// falls out carries the reason it fell, printed by `DS01`:
//
//  1. it reads a path the repository does not carry — the boundary #429 and #441
//     both drew, and the reason `gallery/nod`'s third script is out: it reads
//     `gallery/nod/build/skeleton.json`, which is generated and gitignored;
//  2. it writes no file under a name the page spells, which is what a script
//     that only prints figures looks like, and what a base64 art-writer looks
//     like too (`Bun.write(p, …)` names nothing);
//  3. no rigc command in its fence reads what it writes — one fence is one
//     runnable unit, and a page whose next step is "save this JSON block under
//     this name" is stating an authoring step rather than a command;
//  4. its product is not somewhere this runner can redirect, or its command
//     carries shell quoting this runner does not parse;
//  5. the fence gives it no `(x)` label, or no table of its own page opens a
//     column on that label, or that column states no assertion verdict.
//
// ⚠️ **The population is thin, and it is stated rather than hidden** — `DS01`
// prints the counts it derives on every run (documents, fences, scripts, and
// which of them are verified), its floor is what makes it loud if it goes
// thinner, and the reasons above are what a later reader needs in order to
// widen it deliberately. 🔸 A hand-kept restatement of those counts stood here
// and had drifted from the run; it is deleted rather than retyped, for the
// reason issue #634 gives and #617 landed against in the file header.
//
// **How a claim is read, and why it is a verdict and never a figure.** A fence
// labels a script `# (a) …`; a table on the same page opens a column on `(a)`;
// a row of that table whose first cell names exactly one assertion states that
// assertion's verdict in every column. So the claim is `A39 PASS` for the build
// script (a) feeds and `A39 FAIL` for script (b)'s, and it is compared against
// the run's own gutter line — the same `  PASS  A39_…` the tool prints for
// everybody. 🔒 A row whose cell carries digits contributes nothing: the reader
// takes `PASS` or `FAIL` and stops, which is what keeps this from drifting into
// #468 with extra steps.
//
// ⚠️ **Every path a document hardcodes under `/tmp/` is redirected into the
// round's own directory**, and a script that writes anywhere else is out of
// reach rather than run. §9.2 states `/tmp/swapped.motion.json`: two runs of
// `bun run selftest` at once would share it and one would read the other's file.
// Nothing is written into the repository, and nothing survives the round.
//
// **What is NOT in scope, stated so the boundary reads as chosen.** §9.2's good
// build is not run here: its stated command renders 57 frames and writes both
// its artifacts INTO the repository, and the same build is already gated by
// `GALLERY_EXAMPLE_IS_GREEN[portrait/rig-play]` — which the page itself says,
// leaving the tally to the tool. §9.3's `check` row needs
// `gallery/portrait/render/`, generated and gitignored, and a gate that renders
// per run is a different cost class. Both of those are the `good` column and the
// unmapped columns `DS01` counts.
//
// ⚠️ **Cost, measured rather than guessed.** One round is every verified script
// followed by every command that reads one — 4 subprocesses today — and there
// are four rounds: the tree's own, one per script with its write dropped, and
// one with the products rotated. **Sixteen runs, 1.6–2.8 s of wall clock** over
// five measurements, depending on what else the machine is doing. The two cheap
// plants cost nothing at all: a flipped verdict and a removed label are re-read
// off the outcomes already taken.

/**
 * The one prefix this runner can redirect, and therefore the only place a
 * verified script may write.
 *
 * ⚠️ A function and not a `const`, because this suite is appended AFTER `main()`
 * is called: a module-level binding down here is in its temporal dead zone when
 * the suite runs, and a function declaration is hoisted. The same reason
 * `readerProperties` above is one.
 */
function docScratchPrefix(): string {
  return '/tmp/';
}

/** One fenced block of a document, whatever its info string. */
interface DocFence {
  file: string;
  line: number;
  body: string[];
}

/** Every fenced block of one document. */
function docFences(file: string, text: string): DocFence[] {
  const out: DocFence[] = [];
  const lines = text.split('\n');
  let open: { line: number; body: string[] } | null = null;
  for (let i = 0; i < lines.length; i++) {
    if (!/^```/.test(lines[i])) {
      if (open !== null) open.body.push(lines[i]);
      continue;
    }
    if (open === null) open = { line: i + 1, body: [] };
    else {
      out.push({ file, line: open.line, body: open.body });
      open = null;
    }
  }
  return out;
}

/** One `bun -e` script a document states, and everything derived about it. */
interface DocScript {
  /** The page and the line its `bun -e` statement opens on — what a failure detail has to name. */
  where: string;
  file: string;
  /** The letter its fence labels it with, or null when the fence states none. */
  label: string | null;
  /** The line that label sits on, so a plant can take it off. */
  labelLine: number | null;
  /** The JS between the quotes, which is what actually runs. */
  source: string;
  /** Literal paths it reads and writes. A path built out of a variable is neither. */
  reads: string[];
  writes: string[];
  /** The tool statement in the same fence that reads its product, as the page spells it. */
  command: string | null;
  /** That command as argv, with `bun`, `cli.ts` and `rigc` taken off the front. */
  argv: string[];
  /** The `--out` it names, which is where "nothing written" is actually read. */
  out: string | null;
  /** Why this script is out of this gate's reach, or null when it is inside it. */
  reason: string | null;
}

/** One verdict a page states for one script, read off a table of the page's own. */
interface DocClaim {
  /** The page and the line of the table row the verdict is stated on. */
  where: string;
  file: string;
  label: string;
  assertion: string;
  verdict: 'PASS' | 'FAIL';
}

/** A markdown table, split into cells. */
interface DocTable {
  line: number;
  head: string[];
  rows: Array<{ line: number; cells: string[] }>;
}

/** One row of a markdown table, split on its pipes. */
function docTableCells(row: string): string[] {
  const trimmed = row.trim();
  return trimmed.slice(1, trimmed.length - 1).split('|').map((cell) => cell.trim());
}

/**
 * A cell with its decoration taken off — emphasis, code ticks, and whatever a
 * page puts in FRONT of what the cell names (`🆕 `). Everything after that is
 * content and is read as content.
 */
function docPlainCell(cell: string): string {
  return cell.replace(/\*\*/g, '').replace(/`/g, '').replace(/^[^\p{L}\p{N}(]*/u, '').trim();
}

/** Every markdown table of one document. */
function docTables(text: string): DocTable[] {
  const lines = text.split('\n');
  const out: DocTable[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (!/^\|/.test(lines[i]) || !/^\|[\s:|-]+\|$/.test(lines[i + 1] ?? '')) continue;
    const rows: DocTable['rows'] = [];
    for (let j = i + 2; j < lines.length && /^\|/.test(lines[j]); j++) {
      rows.push({ line: j + 1, cells: docTableCells(lines[j]) });
    }
    out.push({ line: i + 1, head: docTableCells(lines[i]), rows });
  }
  return out;
}

/** What one scan of the documents found. */
interface DocScriptScan {
  /** Documents read. */
  files: number;
  /** Documents that state at least one script. */
  stating: string[];
  /** Fenced blocks that state at least one script. */
  fences: number;
  scripts: DocScript[];
  claims: DocClaim[];
  /** Tables some script's label maps onto. */
  tables: number;
  /** Columns of those tables no script's label names — the builds this gate does not run. */
  unmapped: number;
  faults: string[];
}

/**
 * Everything the documents say about the scripts they state.
 *
 * 🔒 The narrowing is the interesting half and every step of it is a property of
 * the script rather than a name on a list, because a hand-kept population is the
 * next thing to drift and this repository has a judgement about that. What a
 * script that falls out carries is the reason, which is what lets `DS01` print
 * the shape of the population instead of only its size.
 */
function scanDocScripts(docs: ReadonlyMap<string, string>, treeRoot: string): DocScriptScan {
  /** How a document states a script. The only form any page in this tree uses. */
  const lead = /^bun -e '/;
  /** How a fence labels one, so a table can open a column on the same thing. */
  const labelOf = /^#\s*\(([a-z])\)\s/;
  /** How a document states the tool: as this repository runs it, or as an installed reader does. */
  const toolStatement = /^(?:bun cli\.ts|rigc)\s+[a-z-]+\b/;
  const scratch = docScratchPrefix();
  const scan: DocScriptScan = {
    files: docs.size,
    stating: [],
    fences: 0,
    scripts: [],
    claims: [],
    tables: 0,
    unmapped: 0,
    faults: [],
  };
  const labelled = new Map<string, DocScript[]>();
  for (const [file, text] of docs) {
    let statesOne = false;
    for (const fence of docFences(file, text)) {
      const statements = docStatements(fence.body, fence.line + 1);
      if (!statements.some((one) => !one.comment && lead.test(one.text))) continue;
      scan.fences++;
      statesOne = true;
      for (let i = 0; i < statements.length; i++) {
        const statement = statements[i];
        if (statement.comment || !lead.test(statement.text)) continue;
        let label: string | null = null;
        let labelLine: number | null = null;
        for (let k = i - 1; k >= 0 && statements[k].comment; k--) {
          const found = labelOf.exec(statements[k].text.trim());
          if (found !== null) {
            label = found[1];
            labelLine = statements[k].line;
          }
        }
        const opens = statement.text.indexOf("'");
        const closes = statement.text.lastIndexOf("'");
        const source = closes > opens ? statement.text.slice(opens + 1, closes) : '';
        const reads = [...statement.text.matchAll(/Bun\.file\(\s*"([^"]+)"/g)].map((m) => m[1]);
        const writes = [...statement.text.matchAll(/Bun\.write\(\s*"([^"]+)"/g)].map((m) => m[1]);
        const consumer = statements
          .slice(i + 1)
          .find((one) => !one.comment && toolStatement.test(one.text) && writes.some((path) => one.text.includes(path)));
        const command = consumer?.text ?? null;
        const flat = command === null ? '' : command.replace(/\\\n\s*/g, ' ').replace(/\s+/g, ' ').trim();
        const argv =
          flat === '' ? [] : flat.split(' ').filter((token) => token !== 'bun' && token !== 'cli.ts' && token !== 'rigc');
        const outAt = argv.indexOf('--out');
        const stray = writes.find((path) => !path.startsWith(scratch));
        const script: DocScript = {
          where: `${file}:${statement.line}`,
          file,
          label,
          labelLine,
          source,
          reads,
          writes,
          command,
          argv,
          out: outAt >= 0 ? (argv[outAt + 1] ?? null) : null,
          reason: null,
        };
        const missing = reads.find((path) => !existsSync(join(treeRoot, path)));
        script.reason =
          missing !== undefined
            ? `it reads \`${missing}\`, which the repository does not carry`
            : writes.length === 0
              ? 'it writes no file under a name the page spells, so nothing in its fence can read what it made'
              : writes.length > 1
                ? `it writes ${writes.length} files under names the page spells, and the rotated-products plant below moves one product per script`
                : command === null
                  ? 'no rigc command in its fence reads what it writes'
                  : /["']/.test(flat)
                    ? 'the command beside it carries shell quoting this runner does not parse'
                    : script.out === null
                      ? 'the command beside it names no `--out`, so there is nowhere to read "nothing written" from'
                      : stray !== undefined
                        ? `it writes \`${stray}\`, which is not under \`${scratch}\` and so is not somewhere this runner can redirect`
                        : /\/tmp(?!\/)/.test(`${statement.text} ${flat}`)
                          ? `it or its command names \`/tmp\` without a trailing slash, which this runner cannot redirect into a directory of its own`
                          : label === null
                            ? 'the fence gives it no `(x)` label, so no column of any table names it'
                            : null;
        scan.scripts.push(script);
        if (script.reason === null && label !== null) {
          const bucket = labelled.get(file) ?? [];
          bucket.push(script);
          labelled.set(file, bucket);
        }
      }
    }
    if (statesOne) scan.stating.push(file);
  }

  // The claims. A label maps to a column of a table on its own page, and a row
  // whose first cell names exactly one assertion states that assertion's verdict
  // in every column of it.
  for (const [file, scripts] of labelled) {
    const tables = docTables(docs.get(file) ?? '');
    const used = new Set<number>();
    for (const script of scripts) {
      const label = script.label ?? '';
      const opens = (table: DocTable): boolean => table.head.some((cell) => docPlainCell(cell).startsWith(`(${label})`));
      const hits = tables.filter(opens);
      if (hits.length === 0) {
        script.reason = `no table in \`${file}\` opens a column on \`(${label})\`, so its page states no verdict for it`;
        continue;
      }
      if (hits.length > 1) {
        scan.faults.push(
          `${script.where}: ${hits.length} tables in \`${file}\` open a column on \`(${label})\` (lines ` +
            `${hits.map((table) => table.line).join(', ')}), so which of them states this script's verdicts is undecided`,
        );
        continue;
      }
      const table = hits[0];
      used.add(table.line);
      const column = table.head.findIndex((cell) => docPlainCell(cell).startsWith(`(${label})`));
      let stated = 0;
      for (const row of table.rows) {
        const names = [...row.cells[0].matchAll(/`(A\d\d_[A-Z\d_]+)`/g)].map((m) => m[1]);
        if (names.length !== 1) continue;
        const verdict = /\b(PASS|FAIL)\b/.exec(row.cells[column] ?? '');
        if (verdict === null) continue;
        stated++;
        scan.claims.push({
          where: `${file}:${row.line}`,
          file,
          label,
          assertion: names[0],
          verdict: verdict[1] === 'FAIL' ? 'FAIL' : 'PASS',
        });
      }
      if (stated === 0) {
        script.reason = `the table at \`${file}:${table.line}\` opens a column on \`(${label})\` and states no assertion verdict in it`;
      }
    }
    scan.tables += used.size;
    for (const table of tables) {
      if (!used.has(table.line)) continue;
      scan.unmapped += table.head.filter(
        (cell, at) =>
          at > 0 && cell.trim() !== '' && !scripts.some((one) => docPlainCell(cell).startsWith(`(${one.label ?? ''})`)),
      ).length;
    }
  }
  return scan;
}

/** The verified scripts of a scan, in the order the documents state them. */
function verifiedDocScripts(scan: DocScriptScan): DocScript[] {
  return scan.scripts.filter((script) => script.reason === null);
}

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
function runDocScriptRound(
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
function judgeDocScripts(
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
function docWithBlankedLine(text: string, line: number): string {
  const lines = text.split('\n');
  lines[line - 1] = '#';
  return lines.join('\n');
}

/** A script that stops writing anything: every `Bun.write` line taken off it. */
function scriptWithoutItsWrite(source: string): string {
  return source
    .split('\n')
    .filter((line) => !line.includes('Bun.write('))
    .join('\n');
}

/** A script that writes somebody else's product instead of its own. */
function scriptWritingInstead(script: DocScript, path: string): string {
  return script.source.split(`"${script.writes[0]}"`).join(`"${path}"`);
}

function runDocScriptSuite(): number {
  console.log('\n── the scripts a shipped document STATES, run (issue #477) ──');
  let bad = 0;
  const say = (name: string, ok: boolean, detail: string, why: string): void => {
    bad += reportCase(name, ok, detail, why);
  };

  const root = ROOT;
  // The universe is the repository's own answer to what is in the tree. A skip
  // list here would be the hand-kept population this whole suite is arranged to
  // avoid, and `git ls-files` needs none: what is untracked or ignored — the
  // corpus, `node_modules`, a private symlink — is simply not in it.
  const listed = spawnSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'buffer', maxBuffer: 256 * 1024 * 1024 });
  const treeFault =
    listed.error !== undefined || listed.status !== 0
      ? `git could not list the tracked files (${listed.error?.message ?? `exit ${String(listed.status)}: ${listed.stderr.toString('utf8').trim()}`})`
      : null;
  const docs = new Map<string, string>();
  if (treeFault === null) {
    for (const path of listed.stdout.toString('utf8').split('\u0000')) {
      if (path.endsWith('.md') && existsSync(join(root, path))) docs.set(path, readFileSync(join(root, path), 'utf8'));
    }
  }

  const scan = scanDocScripts(docs, root);
  const verified = verifiedDocScripts(scan);
  const outcomes = runDocScriptRound(verified, new Map(), root);
  const faults = judgeDocScripts(verified, scan.claims, outcomes);

  // --- DS01: the derivation floor, asserted before anything about content ---
  //
  // 🔒 Every end of this can come back empty and none of them goes red on its
  // own: a document that stops fencing its script, a fence that stops stating
  // the command beside it, a table renamed or reflowed, a label dropped, an
  // assertion renamed. Each of those takes a script out of the scan and leaves
  // `DS02` passing over nothing at all, which is the one failure a runner like
  // this cannot afford. ⭐ The floors are one per step and never one on their
  // sum, for `GT01`'s reason: a total that still clears its floor is exactly how
  // one step that went to zero stays hidden.
  //
  // ⚠️ `files >= 50` is a SMOKE floor against an observed 108, not a measured
  // bound — it is there to catch the listing coming back empty, which is what a
  // missing `git` looks like. Do not read it as a budget.
  const assertions = new Set(scan.claims.map((claim) => claim.assertion));
  const unreached = [...assertions].filter(
    (name) => ![...outcomes.values()].some((outcome) => outcome.verdicts.has(name)),
  );
  const products = new Set(verified.flatMap((script) => script.writes));
  const chained = verified.filter((script) => script.reads.some((path) => products.has(path)));
  // 🚨 Every floor is a PROBE and not a conjunct — `DQ01`'s clause, applied to
  // the second untouched twin (issue #496). Nine terms stood in this verdict
  // and the detail's ternary read ONE, `derivation`.
  //
  // ⭐ As in `GT01`, and worth the same precision: the sentence below is not a
  // false one. It interpolates all eight floored quantities, so a FAIL carried
  // every VALUE and no BOUND — the reader was told what the scan found and not
  // which floor it had stopped clearing. What moves is the bound, onto the row
  // for the step that went.
  //
  // ⛔ Nothing here is a new assertion or a relaxed one: the rows are the same
  // nine terms with the same thresholds, in one list the detail reads.
  const derivation = [
    ...(treeFault === null ? [] : [treeFault]),
    ...scan.faults,
    ...unreached.map(
      (name) =>
        `a table states a verdict for \`${name}\`, and not one of the runs prints that name — so the row is prose ` +
        'rather than a claim about this tool',
    ),
    ...chained.map(
      (script) =>
        `${script.where} reads another verified script's product, so running the scripts of a round before its ` +
        'commands is no longer the order the page states',
    ),
    ...floorProbes(
      [
        [scan.files, 50, `${scan.files} tracked markdown file(s) were read`],
        [scan.stating.length, 4, `${scan.stating.length} of them state a script`],
        [scan.fences, 5, `${scan.fences} fence(s) came off those pages`],
        [scan.scripts.length, 7, `${scan.scripts.length} script(s) came out of those fences`],
        [scan.tables, 1, `${scan.tables} table(s) of stated verdicts were found`],
        [scan.claims.length, 4, `${scan.claims.length} stated verdict(s) came off those tables`],
        [assertions.size, 2, `${assertions.size} distinct assertion(s) are named by them`],
        [verified.length, 2, `${verified.length} script(s) are verified and run here`],
      ],
      'so one STEP of this derivation came back thinner than it has ever been, and `DS02` below would be reporting ' +
        'a clean tree over less than it used to read',
    ),
  ];
  const reasons = scan.scripts.filter((script) => script.reason !== null);
  const held = derivation.length === 0;
  say(
    'DS01_THE_DOC_SCRIPT_SCAN_READ_THE_DOCUMENTS_THE_SCRIPTS_AND_THE_VERDICTS_STATED_FOR_THEM',
    held,
    probeDetail(
      held,
      derivation,
      `${scan.files} tracked markdown file(s) read, ${scan.stating.length} of which state a script ` +
        `(${scan.stating.join(', ')}); ${scan.fences} fence(s), ${scan.scripts.length} script(s), of which ` +
        `${verified.length} are run here and ${reasons.length} are out of reach — ` +
        `${reasons.map((script) => `${script.where} (${script.reason ?? ''})`).join('; ')}. The ${verified.length} ` +
        `verified: ${verified.map((script) => `${script.where} \`(${script.label ?? ''})\``).join(', ')}, holding ` +
        `${scan.claims.length} stated verdict(s) over ${assertions.size} assertion(s) ` +
        `{${[...assertions].sort().join(' ')}} off ${scan.tables} table(s), whose other ${scan.unmapped} column(s) ` +
        'no script of this population feeds',
    ),
    'a scanner is a vocabulary of shapes and a shape that stops matching goes quiet, not red. Five separate ' +
      'derivations stand between a document and a claim here — the fence, the script, the command that reads its ' +
      'product, the label, and the table column that opens on that label — and any one of them emptying leaves ' +
      'the check below reporting a clean tree over nothing. The out-of-reach set is printed rather than counted ' +
      'because it is the part a later reader has to widen deliberately: the scripts this tree states are a thin ' +
      'population and only a few of them are runnable, and the honest response to that is to say which ones are ' +
      'out of reach and why, not to stretch the grammar until the number looks better. ⚠️ Three cardinals stood ' +
      'in this sentence and two of them had drifted from the population the sentence above derives on every run, ' +
      'so they are deleted rather than retyped (issue #634) — and the cardinal that stood in "all eight figures" ' +
      'below went with them, for the same reason. ⚠️ Every floor here is a row in that same list rather than a conjunct of ' +
      'the verdict, for issue #493\'s reason: the sentence above is the one a run failing on a floor used to ' +
      'print, and it carries every figure without carrying one of the floors they are held to',
  );

  // --- DS02: the claims themselves ------------------------------------------
  //
  // The positive half is load-bearing exactly as `GT02`'s is: a check that only
  // reported disagreements would pass a runner that had stopped running
  // anything, so what each command was and what it printed is named here.
  say(
    'DS02_EVERY_SCRIPT_A_DOCUMENT_STATES_STILL_GETS_THE_VERDICT_ITS_PAGE_GIVES_IT',
    faults.length === 0 && verified.length > 0,
    faults.length > 0
      ? `${faults.length} disagreement(s) between a page and a run:\n          ${faults.join('\n          ')}`
      : verified.length === 0
        ? 'not one script was verified, so this line would be a pass over nothing at all'
        : `${verified.length} script(s) ran to the end and the ${verified.length} command(s) they feed reported ` +
          `${scan.claims.length} stated verdict(s) unchanged — ` +
          verified
            .map((script) => {
              const outcome = outcomes.get(script.where);
              const mine = scan.claims.filter((claim) => claim.file === script.file && claim.label === script.label);
              return (
                `\`(${script.label ?? ''})\` ${mine.map((claim) => `${claim.assertion} ${claim.verdict}`).join(', ')}, ` +
                `exit ${String(outcome?.status)} and ` +
                `${outcome?.wrote === true ? `wrote \`${script.out ?? ''}\`` : 'nothing written'}`
              );
            })
            .join('; '),
    'the two rows of §9.2\'s table this reads are claims the page makes in WORDS — one build passes A39 and one ' +
      'is refused by it — so no figure is compared and none has to be. That is the whole difference between this ' +
      'and the transcript gate: a stale figure shows up at one site, and a broken command shows up at every ' +
      'figure it feeds. Script (a) fed §9.2\'s table AND §9.3\'s `check` row for a week while agreeing with ' +
      'neither the tool nor itself, and nothing in the tree ran it',
  );

  // --- DS03: the runner against the ways a stated script stops matching -----
  //
  // Red-first, on every verified script rather than on one chosen by hand, and
  // four-sided. Two plants are free — they are re-read off the outcomes already
  // taken — and two cost a round each.
  //
  // ⭐ The label plant is the one that motivates `DS01`: take a script's label
  // off and it does not go red, it stops being a script this suite knows about.
  // That has to fault NOTHING and drop exactly one, which is the shape `GT03`
  // holds its own anchor plant to.
  const misses: string[] = [];
  let planted = 0;
  let silenced = 0;

  for (let i = 0; i < scan.claims.length; i++) {
    const flipped = scan.claims.map((claim, at) =>
      at === i ? { ...claim, verdict: (claim.verdict === 'PASS' ? 'FAIL' : 'PASS') as 'PASS' | 'FAIL' } : claim,
    );
    planted++;
    // ⚠️ Against what the unplanted run already judges, not against zero —
    // issue #491, and the inverse of the correction the label plant below
    // carries. A page this run already disagrees with leaves a fault standing
    // whatever this flip does, so the absolute form reports the flip as caught
    // without testing it. Measured with every flip replaced by a no-op and
    // every verdict in the tree flipped to leave one standing disagreement per
    // page: the absolute form printed PASS over four flips that changed
    // nothing, and this form names all four. Spelled through `raisedBy` since
    // issue #506, which is the same subtraction with the question in front of
    // it rather than behind.
    if (raisedBy(judgeDocScripts(verified, flipped, outcomes), { was: faults }).length === 0) {
      misses.push(`${scan.claims[i].where}: ${scan.claims[i].assertion} for \`(${scan.claims[i].label})\` flipped — not faulted`);
    }
  }

  for (const script of verified) {
    const edited = new Map(docs);
    const before = docs.get(script.file) ?? '';
    const after = docWithBlankedLine(before, script.labelLine ?? 0);
    planted++;
    if (after === before) {
      misses.push(`${script.where}: its label line could not be taken off, so the plant changed nothing`);
      continue;
    }
    edited.set(script.file, after);
    const again = scanDocScripts(edited, root);
    const left = verifiedDocScripts(again);
    // ⚠️ Against what the unplanted run already judges, not against zero —
    // issue #486, the fourth of four sites, and one layer up: the list here is
    // a JUDGEMENT rather than a scan's `faults`, and the shape is the same
    // because `faults` above is that same judgement over the unplanted tree.
    // Taking a label off has to raise nothing NEW; a verdict a page was already
    // wrong about is not something this plant did. Measured on a doubly-planted
    // run — every verdict `docs/FACE.md` states for
    // `A35_DEFORM_KEYS_FIT_THE_ATTACHMENT` flipped, leaving the page
    // disagreeing with the run, and then this plant on top of it: the absolute
    // form reported `(and 2 unlabelled script(s) did not drop out cleanly)` on
    // both scripts when both had dropped out cleanly, and this form reports
    // neither.
    const raisedByPlant = judgeDocScripts(left, again.claims, outcomes).filter((fault) => !faults.includes(fault));
    if (
      raisedByPlant.length !== 0 ||
      left.length !== verified.length - 1 ||
      again.scripts.length !== scan.scripts.length
    ) {
      silenced++;
    }
  }

  for (const script of verified) {
    const edited = scriptWithoutItsWrite(script.source);
    planted++;
    if (edited === script.source) {
      misses.push(`${script.where}: it has no \`Bun.write\` line to take off, so the plant changed nothing`);
      continue;
    }
    const round = runDocScriptRound(verified, new Map([[script.where, edited]]), root);
    // ⚠️ Against the unplanted judgement, not against zero — issue #491. The
    // judge here is scoped to one script, and so is the standing fault it can
    // be satisfied by: a page already wrong about the verdicts of THIS script
    // leaves this clause reporting nothing whatever the edit did. `faults` is
    // that same judgement over the whole verified set, and because the judge
    // walks scripts independently, what it holds for this one is exactly the
    // baseline to take off.
    if (raisedBy(judgeDocScripts([script], scan.claims, round), { was: faults }).length === 0) {
      misses.push(`${script.where}: its write dropped — not faulted`);
    }
  }

  {
    const edits = new Map<string, string>();
    for (let i = 0; i < verified.length; i++) {
      const mine = verified[i];
      const theirs = verified[(i + 1) % verified.length].writes[0];
      const edited = scriptWritingInstead(mine, theirs);
      planted++;
      if (edited === mine.source) {
        misses.push(`${mine.where}: its product could not be rotated to \`${theirs}\`, so the plant changed nothing`);
        continue;
      }
      edits.set(mine.where, edited);
    }
    if (edits.size === verified.length) {
      const round = runDocScriptRound(verified, edits, root);
      for (const script of verified) {
        // Against the unplanted judgement, for the reason the write plant above
        // gives — issue #491.
        if (raisedBy(judgeDocScripts([script], scan.claims, round), { was: faults }).length === 0) {
          misses.push(`${script.where}: the products rotated — not faulted`);
        }
      }
    }
  }

  // 🚨 The floors are rows in this list and not conjuncts of the verdict, for
  // `DQ01`'s reason and issue #493's measurement: the clean sentence below says
  // the label plant "faulted nothing on all N of them", and with `planted >= 8`
  // in the boolean alone that was the sentence a run short of its plants
  // printed. ⛔ Same four terms, same thresholds — only the detail changes.
  const probes = [
    ...misses,
    ...(silenced === 0 ? [] : [`${silenced} unlabelled script(s) did not drop out cleanly`]),
    ...(planted >= 8
      ? []
      : [
          `only ${planted} edit(s) were planted over ${verified.length} verified script(s), where 8 is the floor, ` +
            'so a plant stopped being APPLIED rather than stopped being caught',
        ]),
    ...(verified.length > 0 ? [] : ['not one script is verified, which is not a population to plant on']),
  ];
  say(
    'DS03_THE_RUNNER_FAULTS_EVERY_WAY_A_STATED_SCRIPT_STOPS_DOING_WHAT_ITS_PAGE_SAYS',
    probes.length === 0,
    probes.length === 0
      ? `${planted} planted edit(s) over ${verified.length} verified script(s) and ${scan.claims.length} stated ` +
        'verdict(s) — every verdict flipped in turn, every script\'s write dropped, and the products rotated so ' +
        'each build reads what its neighbour wrote — each faulted by name; and taking a script\'s LABEL off ' +
        `faulted nothing on all ${verified.length} of them, dropping each silently out of the verified set while ` +
        `all ${scan.scripts.length} script(s) are still found, which is what DS01's floor is for`
      : `${planted} edit(s) were planted and ${probes.length} check(s) over them did not hold:\n          ` +
        probes.join('\n          '),
    'a runner that reports clean while running nothing is the failure this whole family is written against, so ' +
      'the plants are two kinds on purpose. The flipped verdict and the rotated products break the COMPARISON and ' +
      'the SCRIPT respectively, and both have to be loud. The dropped write is the shape the 2026-09-03 defect ' +
      'had — a script that quietly stopped producing anything — and the label plant is the opposite requirement: ' +
      'it must go quiet, because a script that stops being labelled stops being one this suite can hold to ' +
      'anything, and only a floor can see that — which is why the floor that says the plant RAN is a row here ' +
      'rather than a conjunct nothing prints',
  );

  // --- DS04–DS06: the renumbering a stated script's product has to survive --
  //
  // ⭐ **What the three cases above cannot see, and it is the more expensive
  // class.** `DS02` compares a page's VERDICT against a run's gutter line, so a
  // claim is falsifiable exactly where the page's verdict differs from the
  // build the script would produce doing nothing at all. For §9.2's build (b)
  // it does — the page says `A39 FAIL` — and for (a) it does not. Script (a) as
  // it shipped 2026-09-04 → 09-11 put through `DS02`'s own comparison reports
  // `A35 PASS`, `A39 PASS`, exit 0, artifact written: **exactly what the page
  // states for it**. A script that goes QUIET is caught above; a script that
  // stays GREEN while doing something else is not, and that is the one #471
  // cost a week.
  //
  // **The property, and why it is read off the product rather than off a
  // sentence.** §9.2's own comment states it in words — *a `vertices` run is
  // positional, so a script that assumes the list's order rather than reading
  // it breaks in silence the day the list is renumbered* — and issue #479
  // refused to gate that sentence, because a subject picked out of one comment
  // in one document is a hand-kept list wearing a derivation. So the subject
  // here is not the sentence. It is **every script whose product is a
  // `vertices` run**, which is a property of the artifact the script writes and
  // is read off that artifact every run.
  //
  // ⚠️ **That population is ONE script today, and the size is not the
  // objection.** What makes a population hand-kept is that a member was chosen,
  // and nothing is chosen here: the day a second page's script writes a motion
  // spec with a positional run it joins without an edit, and the day §9.2's
  // stops writing one the floor below goes red rather than the case going
  // quiet. The alternative issue #479 records — the property becomes something
  // a script DECLARES, the way a block declares itself unreproducible to
  // `GT01` — was rejected for the reverse reason: `GT01`'s marker is an OPT-OUT
  // of a population already derived, and a declaration here would be an
  // OPT-IN. A script that assumes its list's order and declares nothing is
  // precisely the defect, so the gate's subject would become the author's
  // memory. #471's script would not have declared.
  //
  // 🔒 **The renumbering is derived from the refusal, not from the mesh.**
  // `checkHullOrder` states two clauses and nothing else: the outline vertices
  // are the first `hull` of the list, and they trace the walk in order — either
  // direction, since it is the same polygon. Read as a specification rather
  // than as two error messages, that says the accepted relabelings are exactly
  // **any dihedral map of the outline walk onto itself, times any permutation
  // at all of the interior**, because the interior is what neither clause
  // mentions. The family below is one representative per generator of that
  // group plus their composite, built from `traceOutline`'s own walk — and it
  // is re-asked of the permuted list through `checkHullOrder` itself, so the
  // day a clause is added about the interior this window REFUSES by name
  // instead of quietly permuting something the compiler no longer accepts.
  //
  // ⚠️ `checkHullOrder` is not the only reader of a vertex list — `meshEdges`,
  // the deform runs, `A21` and `A39` all index into it — so passing that
  // function is not the claim. Each renumbering is BUILT, through the page's
  // own command, and `DS04` holds it to green with its artifact on disk.
  //
  // **Two-sided, and the negative half is the load-bearing one.** A permutation
  // check that faults on everything is the "test only refusals" failure: what
  // makes the positive reading mean anything is that a script which resolves
  // each shift through the vertex's own coordinate reports **0 of N** under
  // every one of these, while the run it writes has visibly moved (`DS05`
  // prints both figures side by side, and a renumbering that moved the product
  // in no way is a row rather than a pass).
  //
  // ⚠️ **Cost, measured rather than guessed.** One baseline run of each
  // subject, then a script run and a build per renumbering, then a script run
  // per renumbering for the plant — **thirteen subprocesses** on this tree,
  // about the same again as the four rounds above.
  /**
   * The phrase the moved-offset row is recognised by. It is a `const` and not
   * a repeated literal because the plant below has to name the row it needs
   * rather than take any new fault — which is the defect that clause shipped
   * with for one run.
   */
  const MOVED_OFFSET_ROW = 'differ after un-permuting';
  const renumberRoot = mkdtempSync(join(harnessTemp(), 'rigc-doc-renumber-'));
  const construction: string[] = [];
  const invariance: string[] = [];
  const plantMisses: string[] = [];
  const told: string[] = [];
  const measured: string[] = [];
  const refused: string[] = [];
  let subjectCount = 0;
  let familyNames: string[] = [];
  let permutedMeshes = 0;
  let plantsRun = 0;

  /** A parsed JSON object, as much of one as this window reads. */
  const asObject = (value: unknown): Record<string, unknown> | null =>
    typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
  /** A list of numbers, or null where the field is something else. */
  const asNumbers = (value: unknown): number[] | null =>
    Array.isArray(value) && value.every((one) => typeof one === 'number') ? (value as number[]) : null;
  /** Whatever `JSON.parse` makes of this text, or null where it makes nothing. */
  const asJson = (text: string): unknown => {
    try {
      return JSON.parse(text) as unknown;
    } catch {
      return null;
    }
  };

  /** Every authored mesh of a parsed rig spec, under the path that names it. */
  const meshesOfRig = (node: unknown, path: readonly string[] = []): Array<{ at: string[]; att: Record<string, unknown> }> => {
    const here = asObject(node);
    if (here === null) return [];
    const mine =
      asNumbers(here.vertices) !== null && asNumbers(here.triangles) !== null ? [{ at: [...path], att: here }] : [];
    return [...mine, ...Object.keys(here).flatMap((key) => meshesOfRig(here[key], [...path, key]))];
  };

  /**
   * Every renumbering `checkHullOrder`'s two clauses leave open for one mesh,
   * as `newIndexOf[old]` maps. The walk and the interior both come out of
   * `traceOutline`, so nothing here knows a number about any particular mesh.
   */
  const renumberingsOf = (att: Record<string, unknown>): Map<string, number[]> => {
    const count = (asNumbers(att.vertices) ?? []).length / 2;
    const outline = traceOutline(count, asNumbers(att.triangles) ?? []);
    checkHullOrder(outline, count);
    const { hull, walk } = outline;
    const onWalk = new Set(walk);
    const interior = [...Array(count).keys()].filter((one) => !onWalk.has(one));
    const inside = interior.length;
    const map = (turn: number, flip: boolean, mirror: boolean): number[] => {
      const out = [...Array(count).keys()];
      walk.forEach((vertex, at) => {
        out[vertex] = walk[flip ? (hull - at + turn) % hull : (at + turn) % hull];
      });
      interior.forEach((vertex, at) => {
        out[vertex] = inside === 0 ? vertex : interior[mirror ? inside - 1 - at : at];
      });
      return out;
    };
    return new Map([
      ['the outline rotated one step along its walk', map(1, false, false)],
      ['the outline reflected', map(0, true, false)],
      ['the interior reversed', map(0, false, true)],
      ['the outline rotated and the interior reversed', map(1, false, true)],
    ]);
  };

  /** One mesh renumbered in place — every field that indexes its vertex list moved with it. */
  const renumberMesh = (att: Record<string, unknown>, newIndexOf: readonly number[]): void => {
    const vertices = asNumbers(att.vertices) ?? [];
    const uvs = asNumbers(att.uvs);
    const weights = Array.isArray(att.weights) ? (att.weights as unknown[]) : null;
    const movedVertices = [...vertices];
    const movedUvs = uvs === null ? null : [...uvs];
    const movedWeights = weights === null ? null : [...weights];
    for (let i = 0; i < newIndexOf.length; i++) {
      const to = newIndexOf[i];
      movedVertices[2 * to] = vertices[2 * i];
      movedVertices[2 * to + 1] = vertices[2 * i + 1];
      if (uvs !== null && movedUvs !== null) {
        movedUvs[2 * to] = uvs[2 * i];
        movedUvs[2 * to + 1] = uvs[2 * i + 1];
      }
      if (weights !== null && movedWeights !== null) movedWeights[to] = weights[i];
    }
    att.vertices = movedVertices;
    if (movedUvs !== null) att.uvs = movedUvs;
    if (movedWeights !== null) att.weights = movedWeights;
    att.triangles = (asNumbers(att.triangles) ?? []).map((one) => newIndexOf[one]);
    const edges = asNumbers(att.edges);
    if (edges !== null) att.edges = edges.map((one) => 2 * newIndexOf[one / 2]);
  };

  /** One positional deform key of a motion spec, as the fields a comparison needs. */
  interface DocDeformRun {
    /** `animation/slot/key`, which is what pairs a key with itself across two runs. */
    where: string;
    skin: string;
    slot: string;
    attachment: string | null;
    from: number;
    values: number[];
  }

  /** Every `vertices` key a motion spec states, or null where it is not one. */
  const deformRunsOf = (text: string): DocDeformRun[] | null => {
    const spec = asObject(asJson(text));
    const animations = spec === null ? null : asObject(spec.animations);
    if (animations === null) return null;
    const out: DocDeformRun[] = [];
    for (const name of Object.keys(animations)) {
      const body = asObject(animations[name]);
      const tracks = body === null || !Array.isArray(body.deform) ? [] : (body.deform as unknown[]);
      for (const one of tracks) {
        const track = asObject(one);
        const keys = track === null || !Array.isArray(track.keys) ? [] : (track.keys as unknown[]);
        keys.forEach((rawKey, at) => {
          const key = asObject(rawKey);
          const values = key === null ? null : asNumbers(key.vertices);
          if (key === null || values === null) return;
          out.push({
            where: `${name}/${String(track?.slot ?? '')}/key${at}`,
            skin: typeof track?.skin === 'string' ? track.skin : 'default',
            slot: typeof track?.slot === 'string' ? track.slot : '',
            attachment: typeof track?.attachment === 'string' ? track.attachment : null,
            from: typeof key.fromVertex === 'number' ? key.fromVertex : 0,
            values,
          });
        });
      }
    }
    return out;
  };

  /** The authored mesh one deform key indexes into, under the rig's own skin/slot/attachment path. */
  const meshPathOf = (rig: unknown, run: DocDeformRun): string[] | null => {
    const skins = asObject(asObject(rig)?.skins);
    const slot = asObject(asObject(skins?.[run.skin])?.[run.slot]);
    if (slot === null) return null;
    const authored = Object.keys(slot).filter((name) => {
      const att = asObject(slot[name]);
      return att !== null && asNumbers(att.vertices) !== null && asNumbers(att.triangles) !== null;
    });
    const wanted = run.attachment ?? (authored.length === 1 ? authored[0] : null);
    return wanted !== null && authored.includes(wanted) ? ['skins', run.skin, run.slot, wanted] : null;
  };

  /** One deform key as a full per-vertex offset table, zero where the run does not reach. */
  const offsetTable = (run: DocDeformRun, count: number): Array<[number, number]> => {
    const out: Array<[number, number]> = [...Array(count)].map((): [number, number] => [0, 0]);
    for (let i = 0; run.from + i < count && i * 2 + 1 < run.values.length; i++) {
      out[run.from + i] = [run.values[i * 2], run.values[i * 2 + 1]];
    }
    return out;
  };

  /**
   * Two products compared offset by offset, each one read at the index the
   * renumbering moved it to. `missing` is a key the second run does not state
   * at all, which is a different failure from a key whose numbers moved.
   */
  const compareProducts = (
    was: readonly DocDeformRun[],
    now: readonly DocDeformRun[] | null,
    mapOf: (run: DocDeformRun) => readonly number[] | null,
  ): { differ: number; total: number; worst: number; missing: number } => {
    let differ = 0;
    let total = 0;
    let worst = 0;
    let missing = 0;
    for (const run of was) {
      const map = mapOf(run);
      const mate = now?.find((one) => one.where === run.where) ?? null;
      if (map === null || mate === null) {
        missing++;
        continue;
      }
      const before = offsetTable(run, map.length);
      const after = offsetTable(mate, map.length);
      for (let i = 0; i < map.length; i++) {
        total++;
        const dx = Math.abs(after[map[i]][0] - before[i][0]);
        const dy = Math.abs(after[map[i]][1] - before[i][1]);
        if (dx > 1e-9 || dy > 1e-9) differ++;
        worst = Math.max(worst, dx, dy);
      }
    }
    return { differ, total, worst, missing };
  };

  /**
   * One script run into a directory of its own, with the product it wrote.
   *
   * ⚠️ The redirect is applied to the source AND to the path the product is
   * read back from, and that is not symmetry for its own sake. The first
   * version of the plant below wrote into the round's directory and looked for
   * its product under the literal `/tmp/` the page spells, where nothing was:
   * the plant then faulted as a MISSING key rather than as a moved offset, so
   * `DS06` printed green over a clause that had never run. It was found by
   * planting a plant that is not broken — the real script in the plant's
   * place — and watching `DS06` stay green where it had to go red.
   *
   * 🚨 **The redirect rewrites a page's own literal and nothing else, and the
   * rule that keeps it that way is ORDER: `here` runs on page text FIRST, and
   * a path already resolved inside `dir` is spliced in AFTER it, never
   * through it.** A rewrite of the prefix `/tmp/` is not idempotent, because
   * on a machine where `os.tmpdir()` IS `/tmp` the replacement text starts
   * with the pattern: running it over `<dir>/rig.json` yields
   * `<dir>/<dir-relative>/rig.json`. CI on ubuntu found exactly that, on a
   * tree whose macOS runs were green because `os.tmpdir()` there is under
   * `/var/folders/…` and the two never collided.
   *
   * ⭐ So this suite has to be run BOTH ways before it is believed, and the
   * second way is one environment variable:
   * `TMPDIR=/tmp/rigc-ci-sim bun run selftest` (create the directory first;
   * Bun's `os.tmpdir()` honours it). A green run under the default tmpdir is
   * half the measurement on this platform.
   */
  const runScriptInto = (
    script: DocScript,
    source: string,
    dir: string,
    rig: { from: string; to: string } | null,
  ): { status: number | null; product: string | null } => {
    const here = (text: string): string => text.split(docScratchPrefix()).join(`${dir}/`);
    const edited = rig === null ? here(source) : here(source).split(rig.from).join(rig.to);
    const ran = spawnSync(process.execPath, ['-e', edited], { cwd: root, encoding: 'utf8' });
    const at = here(script.writes[0] ?? '');
    return { status: ran.status, product: at !== '' && existsSync(at) ? readFileSync(at, 'utf8') : null };
  };

  try {
    // --- the population: a script whose PRODUCT is a positional run ---------
    interface RenumberSubject {
      script: DocScript;
      /** The `--rig` its own command names, which is what its run indexes into. */
      rig: string;
      rigText: string;
      /** Where the compiler would look for that rig's art — `src/compile.ts`'s own rule. */
      images: string;
      runs: DocDeformRun[];
      product: string;
      meshes: Map<string, string[]>;
    }
    const subjects: RenumberSubject[] = [];
    for (const script of verified) {
      const rigAt = script.argv.indexOf('--rig');
      const rig = rigAt >= 0 ? (script.argv[rigAt + 1] ?? null) : null;
      if (rig === null || !existsSync(join(root, rig))) {
        told.push(
          `${script.where}: its command names ` +
            `${rig === null ? 'no `--rig`, so nothing says which vertex list its run indexes into' : `\`--rig ${rig}\`, which the repository does not carry`}`,
        );
        continue;
      }
      const dir = mkdtempSync(join(renumberRoot, 'base-'));
      const first = runScriptInto(script, script.source, dir, null);
      const runs = first.product === null ? null : deformRunsOf(first.product);
      if (first.status !== 0 || first.product === null || runs === null) {
        told.push(`${script.where}: it wrote no product this window can read (exit ${String(first.status)})`);
        continue;
      }
      if (runs.length === 0) {
        told.push(`${script.where}: its product states no \`vertices\` key, so it writes no positional run to renumber under`);
        continue;
      }
      const copied = script.reads.find((path) => {
        const at = join(root, path);
        return existsSync(at) && (deformRunsOf(readFileSync(at, 'utf8')) ?? []).length > 0;
      });
      if (copied !== undefined) {
        told.push(
          `${script.where}: it reads \`${copied}\`, which states a \`vertices\` key itself, so a run it writes may ` +
            'be a copy rather than something it computed and this window cannot tell the two apart',
        );
        continue;
      }
      if (first.product.includes(docScratchPrefix())) {
        told.push(`${script.where}: its product names \`${docScratchPrefix()}\`, which the plant below cannot carry through a redirect`);
        continue;
      }
      const rigText = readFileSync(join(root, rig), 'utf8');
      const parsed = asJson(rigText);
      const meshes = new Map<string, string[]>();
      const unresolved: string[] = [];
      for (const run of runs) {
        const at = meshPathOf(parsed, run);
        if (at === null) unresolved.push(run.where);
        else meshes.set(run.where, at);
      }
      if (unresolved.length > 0) {
        told.push(
          `${script.where}: \`${rig}\` states no single authored mesh for ${unresolved.join(', ')}, so there is no ` +
            'vertex list to un-permute its offsets against',
        );
        continue;
      }
      const declared = asObject(parsed)?.images;
      subjects.push({
        script,
        rig,
        rigText,
        images: resolve(dirname(join(root, rig)), typeof declared === 'string' ? declared : '.'),
        runs,
        product: first.product,
        meshes,
      });
    }
    subjectCount = subjects.length;

    // --- the construction, re-asked of the compiler's own rule --------------
    const identityOf = (count: number): number[] => [...Array(count).keys()];
    for (const subject of subjects) {
      const rig = asJson(subject.rigText);
      const all = meshesOfRig(rig);
      if (familyNames.length === 0 && all.length > 0) {
        try {
          familyNames = [...renumberingsOf(all[0].att).keys()];
        } catch (err) {
          construction.push(`${subject.script.where}: \`${subject.rig}\` states a mesh this window cannot read an outline off — ${(err as Error).message}`);
        }
      }
      // 🔒 The two clauses, each planted against itself. A map that lifts an
      // interior vertex into the hull block and a map that swaps two
      // neighbours on the walk must BOTH be refused, on every authored mesh of
      // every subject — which is what says the family above is legal because
      // of the rule rather than in spite of it.
      for (const { at, att } of all) {
        const count = (asNumbers(att.vertices) ?? []).length / 2;
        let walk: number[] = [];
        let hull = 0;
        try {
          const outline = traceOutline(count, asNumbers(att.triangles) ?? []);
          walk = outline.walk;
          hull = outline.hull;
        } catch (err) {
          construction.push(`${subject.script.where}: \`${at.join('/')}\` has no outline to derive a renumbering from — ${(err as Error).message}`);
          continue;
        }
        const interior = [...Array(count).keys()].filter((one) => !walk.includes(one));
        for (const [what, illegal] of [
          [
            'an interior vertex lifted into the hull block',
            ((): number[] => {
              const out = identityOf(count);
              if (interior.length === 0) return out;
              out[walk[0]] = interior[0];
              out[interior[0]] = walk[0];
              return out;
            })(),
          ],
          [
            'two neighbours swapped on the outline walk',
            ((): number[] => {
              const out = identityOf(count);
              if (hull < 3) return out;
              out[walk[0]] = walk[1];
              out[walk[1]] = walk[0];
              return out;
            })(),
          ],
        ] as ReadonlyArray<readonly [string, number[]]>) {
          if (illegal.every((to, from) => to === from)) {
            construction.push(`${subject.script.where}: \`${at.join('/')}\` admits no map with ${what}, so that clause is untested on it`);
            continue;
          }
          const copy = asObject(asJson(JSON.stringify(att)));
          if (copy === null) continue;
          renumberMesh(copy, illegal);
          try {
            const again = traceOutline(count, asNumbers(copy.triangles) ?? []);
            checkHullOrder(again, count);
            construction.push(
              `${subject.script.where}: \`${at.join('/')}\` with ${what} is ACCEPTED by \`checkHullOrder\`, so the ` +
                'family below is no longer the set the compiler leaves open and this window is permuting by habit',
            );
          } catch (err) {
            refused.push(`${what} → ${(err as Error).message.split('.')[0]}`);
          }
        }
      }
    }

    // --- every renumbering: run it, build it, and compare the products ------
    interface RenumberRound {
      subject: RenumberSubject;
      name: string;
      maps: Map<string, number[]>;
      moved: number;
      product: DocDeformRun[] | null;
    }
    const rounds: RenumberRound[] = [];
    for (const subject of subjects) {
      for (const name of familyNames) {
        const rig = asJson(subject.rigText);
        const maps = new Map<string, number[]>();
        let moved = 0;
        for (const { at, att } of meshesOfRig(rig)) {
          let map: number[] | undefined;
          try {
            map = renumberingsOf(att).get(name);
          } catch (err) {
            construction.push(`${subject.script.where}: ${name} of \`${at.join('/')}\` could not be built — ${(err as Error).message}`);
            continue;
          }
          if (map === undefined) continue;
          maps.set(at.join('/'), map);
          renumberMesh(att, map);
          moved += map.filter((to, from) => to !== from).length;
          permutedMeshes++;
          try {
            const count = (asNumbers(att.vertices) ?? []).length / 2;
            checkHullOrder(traceOutline(count, asNumbers(att.triangles) ?? []), count);
          } catch (err) {
            construction.push(
              `${subject.script.where}: ${name} of \`${at.join('/')}\` is not a renumbering the compiler accepts — ` +
                `${(err as Error).message}. The rule this window derives the family from has moved`,
            );
          }
        }
        if (moved === 0) {
          construction.push(
            `${subject.script.where}: ${name} moved no vertex of \`${subject.rig}\`, so the comparison under it ` +
              'would hold whatever the script did',
          );
        }
        const dir = mkdtempSync(join(renumberRoot, 'perm-'));
        const rigPath = join(dir, 'rig.json');
        writeFileSync(rigPath, JSON.stringify(rig, null, 2));
        const ran = runScriptInto(subject.script, subject.script.source, dir, { from: subject.rig, to: rigPath });
        // ⚠️ Redirect first, splice second — see `runScriptInto`. Swapping
        // the rig in before the redirect fed `<dir>/rig.json` back through a
        // rewrite of `/tmp/` and doubled it wherever `os.tmpdir()` is `/tmp`.
        const argv = subject.script.argv
          .map((token) => token.split(docScratchPrefix()).join(`${dir}/`))
          .map((token, at) => (subject.script.argv[at] === subject.rig ? rigPath : token));
        const built = spawnSync(process.execPath, ['cli.ts', ...argv, '--images', subject.images], {
          cwd: root,
          encoding: 'utf8',
        });
        const out = (subject.script.out ?? '').split(docScratchPrefix()).join(`${dir}/`);
        const wrote = out !== '' && existsSync(out);
        if (built.status !== 0 || !wrote) {
          construction.push(
            `${subject.script.where}: \`${subject.rig}\` with ${name} exited ${String(built.status)} and ` +
              `${wrote ? 'wrote' : 'wrote nothing'} through the command its page states, so this renumbering is not ` +
              `one the whole compiler accepts${built.stderr.trim() === '' ? '' : ` — ${built.stderr.trim().split('\n')[0]}`}`,
          );
        }
        const product = ran.product === null ? null : deformRunsOf(ran.product);
        rounds.push({ subject, name, maps, moved, product });
        if (ran.status !== 0) {
          invariance.push(`${subject.script.where}: under ${name} the script itself exited ${String(ran.status)} rather than running to the end`);
        }
      }
    }

    /**
     * What one round disagrees with its own unpermuted product about. `mapOf`
     * is the un-permutation; handing it the identity is what the third plant
     * below does, and it must not come back empty.
     */
    const judgeRound = (round: RenumberRound, mapOf: (run: DocDeformRun) => readonly number[] | null): string[] => {
      const seen = compareProducts(round.subject.runs, round.product, mapOf);
      const rows: string[] = [];
      if (seen.missing > 0) {
        rows.push(
          `${round.subject.script.where}: under ${round.name} its product states ${seen.missing} fewer \`vertices\` ` +
            'key(s) than the same script wrote on the tree as it stands',
        );
      }
      if (seen.differ > 0) {
        rows.push(
          `${round.subject.script.where}: under ${round.name} ${seen.differ} of ${seen.total} offset(s) ` +
            `${MOVED_OFFSET_ROW}, worst ${seen.worst.toFixed(4)} — so it wrote the same numbers at the same ` +
            'POSITIONS in a ' +
            'list whose positions moved, which is a script assuming its vertex list rather than reading it',
        );
      }
      return rows;
    };
    const unpermute = (round: RenumberRound) => (run: DocDeformRun): readonly number[] | null =>
      round.maps.get((round.subject.meshes.get(run.where) ?? []).join('/')) ?? null;

    for (const round of rounds) {
      invariance.push(...judgeRound(round, unpermute(round)));
      const moved = compareProducts(round.subject.runs, round.product, (run) => {
        const map = unpermute(round)(run);
        return map === null ? null : identityOf(map.length);
      });
      if (moved.differ === 0) {
        invariance.push(
          `${round.subject.script.where}: under ${round.name} the product it wrote is the same at every position as ` +
            'the one it wrote unpermuted, so nothing was measured and the clause above holds vacuously',
        );
      }
      measured.push(
        `${round.subject.script.where} \`(${round.subject.script.label ?? ''})\` under ${round.name}: ` +
          `${judgeRound(round, unpermute(round)).length === 0 ? '0' : 'some'} of ` +
          `${compareProducts(round.subject.runs, round.product, unpermute(round)).total} offset(s) differ after ` +
          `un-permuting, with ${round.moved} index/indices moved and the run itself ${moved.differ} of ${moved.total} ` +
          'different at its own positions',
      );
    }

    // --- the plants ---------------------------------------------------------
    //
    // ⭐ The first is the defect itself, generalised rather than transcribed:
    // a script that writes its run at fixed positions whatever the rig says.
    // It is built out of the subject's OWN product, so nothing broken is
    // written into this file and the plant cannot go stale against the script
    // it plants on. §9.2's script as it shipped 2026-09-04 is one instance of
    // it — measured on that exact source, 16 to 46 of 50 offsets differ.
    for (const subject of subjects) {
      const mine = rounds.filter((round) => round.subject === subject);
      for (const round of mine) {
        const dir = mkdtempSync(join(renumberRoot, 'plant-'));
        const rig = asJson(subject.rigText);
        for (const { at: where, att } of meshesOfRig(rig)) {
          const map = round.maps.get(where.join('/'));
          if (map !== undefined) renumberMesh(att, map);
        }
        const rigPath = join(dir, 'rig.json');
        writeFileSync(rigPath, JSON.stringify(rig, null, 2));
        // The page's OWN literal, redirected once inside `runScriptInto` —
        // the same order rule. Pre-redirecting it here is what doubled the
        // path under a `/tmp` tmpdir, and the product it carries is refused
        // above if it names the prefix itself.
        const positional =
          `await Bun.write(${JSON.stringify(subject.script.writes[0] ?? '')}, ${JSON.stringify(subject.product)});`;
        plantsRun++;
        const ran = runScriptInto(subject.script, positional, dir, { from: subject.rig, to: rigPath });
        const planted: RenumberRound = { ...round, product: ran.product === null ? null : deformRunsOf(ran.product) };
        // 🔒 The row it has to raise is named, not merely counted. The first
        // version of this clause took ANY new fault, and the one it got was
        // `missing` — the plant's product was being looked for where it had
        // not been written — so the offsets clause it exists for never ran and
        // the case printed green over it.
        const raised = raisedBy(judgeRound(planted, unpermute(planted)), { was: invariance });
        if (!raised.some((one) => one.includes(MOVED_OFFSET_ROW))) {
          plantMisses.push(
            `${subject.script.where}: a product written at fixed positions under ${round.name} — not faulted as ` +
              `a moved offset (${raised.length === 0 ? 'nothing was raised at all' : raised.join('; ')})`,
          );
        }
      }
      // The identity renumbering: the non-vacuity row above has to fire on it,
      // or a family that quietly stopped permuting anything would read green.
      const first = mine[0];
      if (first !== undefined) {
        const idle: RenumberRound = {
          ...first,
          name: 'the identity renumbering',
          maps: new Map([...first.maps].map(([where, map]) => [where, identityOf(map.length)])),
          moved: 0,
          product: subject.runs,
        };
        plantsRun++;
        const still = compareProducts(subject.runs, idle.product, (run) => {
          const map = unpermute(idle)(run);
          return map === null ? null : identityOf(map.length);
        });
        if (still.differ !== 0) {
          plantMisses.push(`${subject.script.where}: a renumbering that permutes nothing — not caught by the non-vacuity row`);
        }
        // And the un-permutation itself: compare a real round at raw positions
        // and it has to go red, or the comparison is not doing the work its
        // figure claims.
        plantsRun++;
        if (
          raisedBy(
            judgeRound(first, (run) => {
              const map = unpermute(first)(run);
              return map === null ? null : identityOf(map.length);
            }),
            { was: invariance },
          ).length === 0
        ) {
          plantMisses.push(`${subject.script.where}: the comparison run without un-permuting — not faulted`);
        }
      }
    }
  } finally {
    rmSync(renumberRoot, { recursive: true, force: true });
  }

  const constructionProbes = [
    ...construction,
    ...floorProbes(
      [
        [subjectCount, 1, `${subjectCount} stated script(s) write a \`vertices\` run this window can renumber under`],
        [familyNames.length, 4, `${familyNames.length} renumbering(s) came out of \`checkHullOrder\`'s two clauses`],
        [permutedMeshes, 4, `${permutedMeshes} authored mesh/meshes were renumbered across them`],
        [refused.length, 2, `${refused.length} illegal map(s) were refused by the compiler's own rule`],
      ],
      'so one step of this construction came back thinner than it has ever been, and the two cases below would be ' +
        'measuring a renumbering nothing derived',
    ),
  ];
  say(
    'DS04_THE_RENUMBERINGS_A_STATED_SCRIPTS_PRODUCT_IS_MEASURED_UNDER_ARE_THE_ONES_THE_COMPILER_ACCEPTS',
    constructionProbes.length === 0,
    probeDetail(
      constructionProbes.length === 0,
      constructionProbes,
      `${subjectCount} of the ${verified.length} verified script(s) write a \`vertices\` run — ` +
        `${told.length} do not and say why: ${told.join('; ')}. Each is renumbered ${familyNames.length} way(s) ` +
        `{${familyNames.join('; ')}}, ${permutedMeshes} authored mesh/meshes in all, every one re-asked of ` +
        '`checkHullOrder` and rebuilt green through the command its own page states; and the two clauses that rule ' +
        `states are planted against themselves — ${[...new Set(refused)].join(' | ')}`,
    ),
    'issue #479 refused to gate this on the sentence §9.2 states it in, because a subject picked out of one ' +
      'comment is a hand-kept list wearing a derivation. So the subject is the PRODUCT — a script that writes a ' +
      '`vertices` run — and the population is one today without being chosen: a second page that writes one joins ' +
      'with no edit here, and the floor goes red if this one stops. The renumbering is derived the same way: ' +
      "`checkHullOrder` says the outline comes first and traces its walk in order, and says NOTHING about the " +
      'interior, so the accepted set is the dihedral maps of that walk times any permutation of the interior. ' +
      'Deriving it rather than hardcoding "rotate inside the perimeter block" is what makes it break by REFUSING ' +
      'the day a clause is added — and passing that one function is not the claim, because `meshEdges`, the ' +
      'deform runs, `A21` and `A39` read the same list, which is why each renumbering is built rather than argued',
  );

  say(
    'DS05_A_STATED_SCRIPT_THAT_WRITES_A_VERTICES_RUN_WRITES_THE_SAME_GEOMETRY_UNDER_EVERY_ONE_OF_THEM',
    invariance.length === 0 && measured.length > 0,
    probeDetail(
      invariance.length === 0 && measured.length > 0,
      [
        ...invariance,
        ...(measured.length > 0 ? [] : ['not one renumbering was measured, so this line would be a pass over nothing at all']),
      ],
      `${measured.length} measurement(s) — ${measured.join('; ')}`,
    ),
    'this is the half `DS02` cannot reach: a verdict claim is falsifiable only where the page\'s verdict differs ' +
      'from the build the script would produce doing nothing, so a script that goes QUIET is caught above and one ' +
      'that stays GREEN while doing something else is not. A run is positional by format — that is `fromVertex`\'s ' +
      'whole job — and a GENERATOR of one has no reason to be, so the property under test is that renumbering the ' +
      'rig moves the product with it. ⚠️ The second figure on each line is the load-bearing one: it says the run ' +
      'DID move at its own positions, so 0 of N after un-permuting is a measurement rather than a tautology',
  );

  say(
    'DS06_A_SCRIPT_THAT_WRITES_ITS_RUN_AT_FIXED_POSITIONS_IS_FAULTED_BY_THE_RENUMBERING',
    plantMisses.length === 0 && plantsRun >= 6,
    probeDetail(
      plantMisses.length === 0 && plantsRun >= 6,
      [
        ...plantMisses,
        ...floorProbes(
          [[plantsRun, 6, `${plantsRun} plant(s) were applied over ${subjectCount} subject(s)`]],
          'so a plant stopped being APPLIED rather than stopped being caught',
        ),
      ],
      `${plantsRun} plant(s) over ${subjectCount} subject(s) — a product written at fixed positions whatever the rig ` +
        `says faulted under each of the ${familyNames.length} renumbering(s); a renumbering that permutes nothing is ` +
        'caught by the non-vacuity row rather than passing; and the comparison run WITHOUT its un-permutation ' +
        'faults, which is what says the un-permutation is doing the work its figure claims',
    ),
    'a permutation check that faults on everything is the "test only refusals" failure this repository already has ' +
      'a judgement about, so the two sides are stated together: the repaired script reports 0 of N under every ' +
      'legal renumbering and the positional one does not. The plant is built out of the subject\'s OWN product ' +
      'rather than transcribed from the script that shipped 2026-09-04, because a broken script written into this ' +
      'file goes stale against the page the day the page is edited, and what the defect IS — the same numbers at ' +
      'the same positions whatever the rig says — is exactly what a product replayed verbatim is',
  );

  return bad;
}

export { runDocScriptSuite };
