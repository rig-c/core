import { type TallyHarnessSources } from '../support/harness-sources.ts';
import ts from 'typescript-api';

// ---------------------------------------------------------------------------
// a figure in the summary comes off the run, never out of the source (#451)
// ---------------------------------------------------------------------------
//
// `countOf` refuses a number no suite produced, but it can only refuse a number
// somebody ASKED it for. The other half — a figure typed straight into the
// summary's prose, which asks nothing and is therefore never wrong out loud —
// is what issue #439 found four of and left standing, and what #451 settles.
// So this reads the summary's own source and refuses a hand-written one.
//
// ⚠️ The trap the whole check has to get past is that the summary is FULL of
// literal numbers that are not figures: "2 of them a spine-core round trip",
// "26.25 degrees", "[0, 360)", "0 / 255", "`v + 360 === 360`". A scanner that
// refused all of those would need an exception table beside it, and a
// hand-kept exception table is the same defect one file over. So the rule is
// structural rather than lexical, and it comes from the summary's own grammar:
// **it is a list, and every clause of it opens with `+ ` — the head of the list
// with `green — ` — followed immediately by that clause's figure.** A figure the
// run produced arrives through a hole between two literal chunks, because an
// interpolation or a concatenation supplies it. A figure somebody typed sits
// INSIDE a chunk, as a digit right after the opening. Prose numbers are never
// in that position: they sit mid-sentence, after a word.
//
// 🔒 Two-sided, for the reason `TY01` and `CUR01` are. A scanner that stops
// matching does not go red, it goes quiet — a summary rewritten into a shape
// with no `+ ` clauses in it would report a clean tree over nothing at all. So
// `TY10` also requires that every `n('key')` in the region — the derivation
// this file actually uses — sits at one of the openings the scanner found, and
// `TY11` plants a hand-written figure on a miniature summary to watch it fault
// and keeps the same text with the figure interpolated as the negative control.

/**
 * The line the summary's own source begins after, and the line it ends before.
 *
 * ⚠️ `SUMMARY_START` is spelled in two pieces because a file that reads itself
 * finds itself first: written whole, this constant IS the earliest match for
 * it, and the scan then reads the block comment above — including `TY11`'s
 * deliberately planted miniature — instead of the summary. Measured before the
 * split: 4 written figures reported, every one of them this suite's own test
 * data. It is safe to reword the anchor and unsafe to rejoin it, and neither
 * mistake is silent: the region is not found, and `TY10` goes red rather than
 * reporting a clean tree over the wrong text.
 */
export const SUMMARY_START = 'const n = (key: string)' + ': number => tally.countOf(key);';
/** Safe whole, because the source spells the newline `\n` as two characters and this is one. */
export const SUMMARY_END = '\nmain();';
/** The extracted module holding the green summary (`TY10`, `TY13`), and the anchor closing it (spelled in two pieces so it does not match itself). */
export const SUMMARY_FILE = 'selftest/harness/run-summary.ts';
export const SUMMARY_FILE_END = '\n// end' + ' summary';
/** Sibling modules holding the extracted green summary clauses and body parts (`TY10`, `TY13`). */
export const SUMMARY_EXTRA_FILES = [
  'selftest/harness/run-summary/preamble.ts',
  'selftest/harness/run-summary/body-a.ts',
  'selftest/harness/run-summary/body-b.ts',
] as const;

/** One run of text the summary emits literally, and where that run ends in the region. */
interface SummaryChunk {
  /** The text itself, with `\n` and friends resolved to what they print. */
  text: string;
  /** Offset in the region just past the run — where an interpolation takes over. */
  end: number;
}

/** The escapes this file's summary actually uses. Anything else is its own character. */
const SUMMARY_ESCAPES: Record<string, string> = { n: '\n', t: '\t', r: '\r' };

/**
 * Every run of literal text a stretch of source emits, comments and
 * interpolated expressions taken out.
 *
 * A stack rather than a loop over quotes, because `${}` nests: the summary's
 * mesh-rung clause puts a whole `', + ' + n('mesh-check') + '…'` inside one, and
 * a reader that skipped interpolation bodies wholesale would lose that clause's
 * opening and report it as prose.
 *
 * `blankText` blanks the string bodies out of `code` as well as the comments,
 * which is what the constant scan below needs and what the figure scan must NOT
 * have: `derivedFiguresAtOpenings` reads `n('key')` out of `code`, and blanking
 * the quoted key would take the derivation the whole check is looking for.
 */
function summaryChunks(region: string, blankText = false): { chunks: SummaryChunk[]; code: string } {
  const chunks: SummaryChunk[] = [];
  // The region with every comment blanked to spaces, offsets untouched. A
  // comment emits nothing, so anything read out of the code — the `n('…')`
  // calls below — has to be read out of this and not out of the raw text: this
  // very block quotes one, and the scan would count it.
  const code = region.split('');
  const blank = (from: number, to: number): void => {
    for (let k = from; k < to; k++) if (code[k] !== '\n') code[k] = ' ';
  };
  const stack: Array<{ kind: 'code'; depth: number } | { kind: 'text'; quote: string; text: string }> = [{ kind: 'code', depth: 0 }];
  let i = 0;
  while (i < region.length) {
    const top = stack[stack.length - 1];
    const ch = region[i];
    if (top.kind === 'code') {
      if (ch === '/' && region[i + 1] === '/') {
        const opened = i;
        while (i < region.length && region[i] !== '\n') i++;
        blank(opened, i);
        continue;
      }
      if (ch === '/' && region[i + 1] === '*') {
        const close = region.indexOf('*/', i + 2);
        const opened = i;
        i = close < 0 ? region.length : close + 2;
        blank(opened, i);
        continue;
      }
      if (ch === "'" || ch === '"' || ch === '`') {
        stack.push({ kind: 'text', quote: ch, text: '' });
        if (blankText) blank(i, i + 1);
        i++;
        continue;
      }
      if (ch === '{') top.depth++;
      else if (ch === '}') {
        if (top.depth === 0 && stack.length > 1) {
          stack.pop();
          i++;
          continue;
        }
        top.depth--;
      }
      i++;
      continue;
    }
    if (ch === '\\') {
      top.text += SUMMARY_ESCAPES[region[i + 1]] ?? region[i + 1];
      if (blankText) blank(i, i + 2);
      i += 2;
      continue;
    }
    if (ch === top.quote) {
      chunks.push({ text: top.text, end: i });
      stack.pop();
      if (blankText) blank(i, i + 1);
      i++;
      continue;
    }
    if (top.quote === '`' && ch === '$' && region[i + 1] === '{') {
      chunks.push({ text: top.text, end: i });
      top.text = '';
      stack.push({ kind: 'code', depth: 0 });
      if (blankText) blank(i, i + 2);
      i += 2;
      continue;
    }
    top.text += ch;
    if (blankText) blank(i, i + 1);
    i++;
  }
  return { chunks, code: code.join('') };
}

/**
 * Where a clause of the summary opens: at the head of the list, or at a `+ `
 * that begins a chunk, follows the `, ` of the previous clause, or begins a
 * continuation line. Never a `+ ` mid-sentence — that is arithmetic somebody is
 * quoting, and the summary quotes one.
 */
const SUMMARY_CLAUSE_OPENING = /(?:^|, |\n {2})\+ |green — /g;

/** What one pass of the scanner found in the summary's source. */
interface SummaryScan {
  /** Clause openings found. Zero means the scanner stopped recognising the summary. */
  openings: number;
  /** Openings a run-produced value fills, i.e. the literal text stops there. */
  derived: number;
  /** Openings a typed digit fills, quoted with enough text to find them by. */
  written: string[];
}

/** Read one stretch of summary source for figures that were typed rather than counted. */
export function scanSummaryFigures(region: string): { scan: SummaryScan; chunks: SummaryChunk[]; code: string } {
  const { chunks, code } = summaryChunks(region);
  const scan: SummaryScan = { openings: 0, derived: 0, written: [] };
  for (const chunk of chunks) {
    SUMMARY_CLAUSE_OPENING.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = SUMMARY_CLAUSE_OPENING.exec(chunk.text)) !== null) {
      const at = match.index + match[0].length;
      scan.openings++;
      if (at >= chunk.text.length) scan.derived++;
      else if (chunk.text[at] >= '0' && chunk.text[at] <= '9') {
        scan.written.push(chunk.text.slice(Math.max(0, match.index - 30), at + 40).replace(/\n/g, '\\n'));
      }
    }
  }
  return { scan, chunks, code };
}

/** True when this chunk's last clause opening is the last thing in it — i.e. a value follows. */
function endsOnClauseOpening(text: string): boolean {
  SUMMARY_CLAUSE_OPENING.lastIndex = 0;
  let last = -1;
  let match: RegExpExecArray | null;
  while ((match = SUMMARY_CLAUSE_OPENING.exec(text)) !== null) last = match.index + match[0].length;
  return text.length > 0 && last === text.length;
}

/**
 * The tally reads in a stretch of summary code — comments already blanked — and
 * whether each one sits at a clause opening, which is how the scanner proves it
 * is looking where the figures are and not past them.
 */
export function derivedFiguresAtOpenings(code: string, chunks: readonly SummaryChunk[]): { calls: string[]; misplaced: string[] } {
  const calls: string[] = [];
  const misplaced: string[] = [];
  // `/` because a phase of a suite is asked for as `diff/identity` (issue
  // #453). A pattern that did not admit one would not FAULT on the phases — it
  // would stop seeing them, and `TY10`'s "every derivation sits at an opening"
  // clause would be checking two fewer things while still printing green.
  const pattern = /\bn\('([A-Za-z0-9/-]+)'\)/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(code)) !== null) {
    calls.push(match[1]);
    let before: SummaryChunk | null = null;
    for (const chunk of chunks) {
      if (chunk.end <= match.index && (before === null || chunk.end > before.end)) before = chunk;
    }
    if (!endsOnClauseOpening(before?.text ?? '')) misplaced.push(match[1]);
  }
  return { calls, misplaced };
}

// ---------------------------------------------------------------------------
// the figure one hop outside the summary, where the scanner cannot see it (#453)
// ---------------------------------------------------------------------------
//
// `TY10` refuses a digit typed at a clause opening, and that is the whole of
// what it can see. A figure held in a constant arrives at the same opening
// through an interpolation — which is EXACTLY the shape a derived figure has —
// so the scanner reads a hand-written number as one the run produced.
//
// Measured on this tree before the check existed: `DIFF_IDENTITY_CONTROLS`, set
// to 99 over a diff suite that printed 15 case lines of which 6 were identity
// controls, ran to 568 PASS, 0 FAIL, exit 0, with the summary printing "+ 99
// diff identity controls". The sibling constant did the same thing before #452
// removed it.
//
// 🔒 The rule is the narrowest one that needs no exception table beside it, and
// that is why it can be green: a top-level constant whose value is one bare
// number, which the summary names, and which NOTHING outside the summary reads.
// Each of those three does work.
//   - one bare number, because a TABLE is not a figure: `DIFF_CASES.length` and
//     `RIG_MUTANTS.length` move when the loops over them do, which is a
//     derivation and not a claim.
//   - named by the summary, because a constant the summary never mentions is
//     not a figure the summary states.
//   - read by nothing else, because a constant a suite also reads is checked BY
//     that suite: `DIFF_AGNOSTIC_MEASURES` is asserted against the report it
//     counts, and would go red on its own if it drifted. What is left over is a
//     number that drives nothing, is compared with nothing, and is nevertheless
//     printed as a fact about the run.
//
/**
 * Resolve bindings using only the harness sources. All files are roots of this
 * virtual program, so relative imports resolve without opening dependencies.
 */
export function tallyHarnessBindings(sources: TallyHarnessSources) {
  const prefix = '/_rigc_selftest_sources_';
  const texts = new Map([...sources].map(([path, text]) => [prefix + '/' + path, text]));
  const options: ts.CompilerOptions = {
    noLib: true,
    noResolve: true,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    moduleDetection: ts.ModuleDetectionKind.Force,
    types: [],
  };
  const host = ts.createCompilerHost(options);
  host.getCurrentDirectory = () => prefix;
  host.fileExists = (path) => texts.has(path);
  host.readFile = (path) => texts.get(path);
  host.directoryExists = (dir) => [...texts.keys()].some((path) => path.startsWith(dir + '/'));
  host.realpath = (path) => path;
  const program = ts.createProgram([...texts.keys()], options, host);
  const checker = program.getTypeChecker();
  const declarationOf = (node: ts.Identifier): ts.Declaration | undefined => {
    const parent = node.parent;
    const symbol = ts.isShorthandPropertyAssignment(parent) && parent.name === node
      ? checker.getShorthandAssignmentValueSymbol(parent)
      : checker.getSymbolAtLocation(node);
    if (symbol === undefined) return undefined;
    return (symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol).valueDeclaration;
  };
  return {
    runner: program.getSourceFile(prefix + '/selftest.ts'),
    trees: program.getSourceFiles(),
    declarationOf,
  };
}

/** What one pass of the constant scan found. */
export interface ConstantScan {
  /** Top-level constants declared. Zero means the declaration scan stopped matching. */
  declared: number;
  /** Identifiers the summary's own code names. Zero means the region scan stopped matching. */
  named: number;
  /** Declared constants the summary names, whether or not they are figures. */
  referenced: string[];
  /** The figures: numeric, named by the summary, and read by nothing outside it. */
  written: string[];
}

/** A read follows its declaration through imports and ignores comments, prose and shadowed names. */
export function summaryOnlyConstants(
  bindings: ReturnType<typeof tallyHarnessBindings>,
  from: number,
  to: number,
  summaryTree: ts.SourceFile | undefined = bindings.runner,
  extraSummaryTrees: readonly ts.SourceFile[] = [],
): ConstantScan {
  const declared = new Map<ts.Declaration, { name: string; numeric: boolean }>();
  for (const tree of bindings.trees) {
    for (const statement of tree.statements) {
      if (!ts.isVariableStatement(statement) || !(statement.declarationList.flags & ts.NodeFlags.Const)) continue;
      for (const one of statement.declarationList.declarations) {
        if (!ts.isIdentifier(one.name)) continue;
        const init = one.initializer;
        const numeric = init !== undefined && (
          ts.isNumericLiteral(init) ||
          (ts.isPrefixUnaryExpression(init) && init.operator === ts.SyntaxKind.MinusToken && ts.isNumericLiteral(init.operand))
        );
        declared.set(one, { name: one.name.text, numeric });
      }
    }
  }

  const named = new Set<string>();
  const referenced = new Set<ts.Declaration>();
  const inRange = (node: ts.Node, rFrom: number, rTo: number): void => {
    if (node.end <= rFrom || node.pos >= rTo) return;
    if (ts.isIdentifier(node) && node.getStart() >= rFrom && node.end <= rTo) {
      named.add(node.text);
      const declaration = bindings.declarationOf(node);
      if (declaration !== undefined && declared.has(declaration)) referenced.add(declaration);
    }
    ts.forEachChild(node, (child) => inRange(child, rFrom, rTo));
  };
  if (summaryTree !== undefined) ts.forEachChild(summaryTree, (node) => inRange(node, from, to));
  const extraSet = new Set<ts.SourceFile>(extraSummaryTrees);
  for (const extra of extraSummaryTrees) {
    ts.forEachChild(extra, (node) => inRange(node, 0, extra.end));
  }

  const onlySummary = new Set([...referenced].filter((one) => declared.get(one)?.numeric));
  const outside = (node: ts.Node, inSummaryFile: boolean): void => {
    if (onlySummary.size === 0 || ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) return;
    if (inSummaryFile && node.pos >= from && node.end <= to) return;
    if (ts.isIdentifier(node)) {
      const declaration = bindings.declarationOf(node);
      if (declaration !== undefined && ts.isVariableDeclaration(declaration) && declaration.name !== node) {
        onlySummary.delete(declaration);
      }
    }
    ts.forEachChild(node, (child) => outside(child, inSummaryFile));
  };
  if (onlySummary.size > 0) {
    for (const tree of bindings.trees) {
      if (extraSet.has(tree)) continue;
      ts.forEachChild(tree, (node) => outside(node, tree === summaryTree));
    }
  }

  const names = (set: ReadonlySet<ts.Declaration>): string[] =>
    [...declared].flatMap(([one, { name }]) => set.has(one) ? [name] : []);
  return { declared: declared.size, named: named.size, referenced: names(referenced), written: names(onlySummary) };
}
