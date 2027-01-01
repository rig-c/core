import { ingestFindingCodes } from '../../support/guide-readers.ts';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { VOTE_RULES } from '../../../src/ballot.ts';
import {
  GUIDE_RULES,
  GUIDE_FILE,
  GUIDE_RULE_TABLES_ELSEWHERE,
  guideSections,
  type GuideRow,
  type GuideTexts,
} from '../../../src/guide.ts';
import { ASSERTION_NAMES } from '../../../src/validate.ts';
import { MODEL_PARSE_KIND } from '../../../src/assertions/model/parse.ts';
import { type CompileGuideSite } from './compile-census.ts';

/** Read the answer against the ledger's byte spans, independently of the answer's line slicing (issue #1447). */
export function guideSectionOutputFaults(text: string, address: string, output: string, all = false): string[] {
  const sections = guideSections(text);
  const section = sections.find((s) => s.address === address);
  if (section === undefined) return [`§${address}: no section to measure`];
  const children = sections.filter((s) => s.address.startsWith(`${address}.`) && s.heading.level === section.heading.level + 1);
  const bytes = new TextEncoder().encode(text);
  const end = !all && children.length > 0 ? children[0].start : section.end;
  const body = new TextDecoder().decode(bytes.slice(section.start, end)).replace(/\n+$/, '');
  const lines = output.replace(/\n+$/, '').split('\n');
  const faults: string[] = [];
  const header = `${GUIDE_FILE} §${address} "${section.heading.title}", lines ${section.firstLine}–${section.lastLine}, ${((section.end - section.start) / 1024).toFixed(1)} KB`;
  if (lines[0] !== header) faults.push(`§${address}: header must name its full ledger span and size`);
  const index: string[] = [];
  for (const line of lines.slice(1)) {
    if (!line.startsWith('§')) break;
    index.push(line);
  }
  for (const child of children) {
    const found = index.filter((line) => line.startsWith(`§${child.address} `));
    const size = `${((child.end - child.start) / 1024).toFixed(1)} KB`;
    if (found.length !== 1 || !found[0].trimEnd().endsWith(`  ${child.heading.title}`) || !found[0].includes(` ${size} `)) {
      faults.push(`§${address}: index must carry §${child.address} once with ${size} and its title`);
    }
  }
  if (index.length !== children.length) faults.push(`§${address}: index carries ${index.length} entries, required ${children.length}`);
  const actual = lines.slice(1 + index.length).join('\n');
  if (actual !== body) faults.push(`§${address}: ${children.length === 0 ? 'leaf text' : all ? 'full section text' : 'heading and own prose without child bodies'} differs from its ledger span`);
  return faults;
}

/**
 * Every rule a rigc line can name, with what names it: the registry's
 * assertions and the model side's two parse rules (a gate's `FAIL` line),
 * `vote --record`'s refusals, and every finding code `src/ingest.ts` can print
 * — read the way `IG25` reads them, composed codes expanded and a family kept
 * as its family (`ATTACHMENT_<TYPE>`). Compile refusals add the literal codes read from their constructor sites;
 * the withMotionSource relay adds no new rule.
 */
export function emittableRules(ingestSource: string, compileSites: readonly CompileGuideSite[] = []): Map<string, string> {
  const rules = new Map<string, string>();
  for (const site of compileSites) if (site.code !== null) rules.set(site.code, `a compile refusal (${site.file}:${site.line})`);
  for (const code of ASSERTION_NAMES) rules.set(code, 'a gate FAIL line (the registry)');
  for (const code of Object.keys(MODEL_PARSE_KIND)) rules.set(code, 'a gate FAIL line (the model side\'s parse)');
  for (const code of VOTE_RULES) rules.set(code, 'a vote --record FAIL line');
  for (const code of GUIDE_RULES) rules.set(code, 'a guide refusal');
  for (const code of ingestFindingCodes(ingestSource).codes.keys()) rules.set(code, 'an ingest finding');
  return rules;
}

/** The guide and the documents a rule table lives in, as texts, from `root` — what `rigc guide` reads. */
export function guideTextsAt(root: string): GuideTexts {
  const elsewhere: Record<string, string> = {};
  for (const table of GUIDE_RULE_TABLES_ELSEWHERE) {
    const path = join(root, table.file);
    if (existsSync(path)) elsewhere[table.file] = readFileSync(path, 'utf8');
  }
  return { guide: readFileSync(join(root, GUIDE_FILE), 'utf8'), elsewhere };
}

/**
 * What the rule rows and the rules disagree about, one sentence each and named:
 * a rule with no row, a rule with more than one, a row naming a rule nothing
 * emits. One row per rule across every rule table — HQ's ruling on
 * rig-c/parts#343 — so a rule documented in two tables is a fault, not two
 * answers. A rule a family row answers for (`ATTACHMENT_POINT`) has no row of its
 * own and needs none; the family row is the rule the source emits.
 */
export function guideRowFaults(rules: ReadonlyMap<string, string>, rows: readonly GuideRow[]): string[] {
  const faults: string[] = [];
  for (const rule of [...rules.keys()].sort()) {
    const own = rows.filter((row) => row.rule === rule);
    if (own.length === 0) faults.push(`${rule}: ${rules.get(rule)} names it and no rule table has a row for it`);
    else if (own.length > 1) faults.push(`${rule}: ${own.length} rows name it (${own.map((row) => `${row.file}:${row.line}`).join(', ')}), and one rule has one row`);
  }
  for (const row of rows) if (!rules.has(row.rule)) faults.push(`${row.rule}: ${row.file}:${row.line} is a row for it, and nothing the source can print names it`);
  return faults;
}

/** Every row whose first cell does not open with its own rule's anchor, and every anchor id used twice — named. */
export function guideAnchorFaults(rows: readonly GuideRow[]): string[] {
  const faults: string[] = [];
  const seen = new Map<string, string>();
  for (const row of rows) {
    if (row.anchor === null) faults.push(`${row.rule}: ${row.file}:${row.line} has no <a id="${row.rule}"></a> at the start of its first cell`);
    else if (row.anchor !== row.rule) faults.push(`${row.rule}: ${row.file}:${row.line} opens with <a id="${row.anchor}"></a>, where the rule's own name is required`);
    if (row.anchor !== null) {
      const key = `${row.file}#${row.anchor.toLowerCase()}`;
      if (seen.has(key)) faults.push(`${row.anchor}: ${row.file}:${row.line} repeats the anchor ${seen.get(key)} carries — github.com lowercases ids, so the two are one link`);
      else seen.set(key, `${row.file}:${row.line}`);
    }
  }
  return faults;
}

export const GUIDE_POINTER_WRITER = 'src/guide/contract.ts';

/**
 * Every place a module prints a coded failure line by hand rather than through
 * the one writer — a template that opens `  FAIL  ${…`, or an ingest gutter
 * padded into a line — outside the guide pointer writer and `findingLine`. Named by file
 * and line. A reader of the lines (`startsWith('  FAIL  ')`) writes nothing and
 * is not one.
 */
export function pointerBypasses(files: ReadonlyArray<{ path: string; text: string }>): string[] {
  const faults: string[] = [];
  for (const { path, text } of files) {
    if (path === GUIDE_POINTER_WRITER) continue;
    const lines = text.split('\n');
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (/`\s*FAIL {2}\$\{/.test(line)) faults.push(`${path}:${i + 1} writes a FAIL line by hand — \`failLine\` writes it, with the pointer to the rule's row`);
      if (/`rigc compile error: \$\{/.test(line)) faults.push(`${path}:${i + 1} writes a compile error line by hand — \`compileErrorLine\` writes it, with the pointer to its code row (or legacy §5.1)`);
      if (/INGEST_GUTTERS\[[^\]]*\]\.padEnd/.test(line) && !(path === 'src/ingest.ts' && /findingLine/.test(lines.slice(Math.max(0, i - 3), i + 1).join('\n')))) {
        faults.push(`${path}:${i + 1} writes an ingest finding line by hand — \`findingLine\` writes it, with the pointer to the code's row`);
      }
    }
  }
  return faults;
}

/** Every `.ts` file under `dir`, relative to `root`, sorted — read off the disk, so a new module is in it before it is tracked. */
export function tsFilesUnder(root: string, dir: string): string[] {
  const out: string[] = [];
  const walk = (rel: string): void => {
    for (const entry of readdirSync(join(root, rel), { withFileTypes: true })) {
      const path = `${rel}/${entry.name}`;
      if (entry.isDirectory()) walk(path);
      else if (entry.name.endsWith('.ts')) out.push(path);
    }
  };
  walk(dir);
  return out.sort();
}


export const caught = (what: string, raised: readonly string[], name: string, cases: string[], probes: string[]): void => {
  const hit = raised.find((fault) => fault.includes(name));
  if (hit === undefined) probes.push(`"${what}" (${name}) was planted and ` + 'not ' + `caught: it raised [${raised.join('; ')}]`);
  else cases.push(`${what} -> ${hit}`);
};
