import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { docStatements } from '../../support/doc-text.ts';

/**
 * The one prefix this runner can redirect, and therefore the only place a
 * verified script may write.
 *
 * ⚠️ A function and not a `const`, because this suite is appended AFTER `main()`
 * is called: a module-level binding down here is in its temporal dead zone when
 * the suite runs, and a function declaration is hoisted. The same reason
 * `readerProperties` above is one.
 */
export function docScratchPrefix(): string {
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
export interface DocScript {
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
export interface DocClaim {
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
export function scanDocScripts(docs: ReadonlyMap<string, string>, treeRoot: string): DocScriptScan {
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
export function verifiedDocScripts(scan: DocScriptScan): DocScript[] {
  return scan.scripts.filter((script) => script.reason === null);
}
