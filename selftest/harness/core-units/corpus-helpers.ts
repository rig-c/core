import { type TallyHarnessSources } from '../../support/harness-sources.ts';
import ts from 'typescript-api';
import { CORE_CONSTRAINT_KINDS } from '../../../src/core/index.ts';
import { ADMITTED_CONSTRAINT_KINDS } from '../../../src/core/constraints.ts';
import { type CorpusCaseVerdict } from '../../suites/core.ts';

/** Find the unique declaration and its source, including a suite moved out of the runner. */
export function findTallySuiteFunction(sources: TallyHarnessSources, name: string): ts.FunctionDeclaration | undefined {
  let found: ts.FunctionDeclaration | undefined;
  for (const [path, text] of sources) {
    if (!text.includes(name)) continue;
    const tree = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
    for (const statement of tree.statements) {
      if (!ts.isFunctionDeclaration(statement) || statement.name?.text !== name || statement.body === undefined) continue;
      if (found !== undefined) return undefined;
      found = statement;
    }
  }
  return found;
}

/** The constraint kinds no cut of construct 5 poses yet — what a skipped row names. */
export const LATER_KINDS: readonly string[] = CORE_CONSTRAINT_KINDS.filter((k) => !ADMITTED_CONSTRAINT_KINDS.includes(k));
/** How a detail names what a skipped row declares: the later kinds, or that none is left (since issue #938's path cut, every kind is posed). */
export const LATER_WORDS = LATER_KINDS.length === 0 ? 'a constraint of a later kind (none is left)' : `a ${LATER_KINDS.join(', ')} constraint`;

/**
 * What a core-suite control holding a corpus floor prints (issue #1004).
 *
 * Two states used to print the same FAIL: a corpus that is on the machine and
 * reaches nothing — a fault of the tree, since a construct no row uses is never
 * a pass — and a corpus that is not on the machine at all, which is the run's
 * state and which every other corpus suite reports as a HOLE by name. So the
 * verdict reads WHO is absent: a HOLE only when the corpus is (`hole` is the
 * note `treeRecipes` wrote) and every unmet probe is a floor only a corpus row
 * can clear. A floor unmet with the corpus present is a FAIL, and so is any
 * other probe whatever the corpus — a gallery row that reads DIFF is a fault on
 * every machine.
 */
export function corpusCaseVerdict(probes: readonly string[], floors: ReadonlySet<string>, hole: string | null): CorpusCaseVerdict {
  if (probes.length === 0) return 'PASS';
  return hole !== null && probes.every((probe) => floors.has(probe)) ? 'HOLE' : 'FAIL';
}

/** The lines a core control prints for a HOLE: a `SKIP` gutter, never PASS or FAIL, then each floor and the sentence every corpus suite prints. */
export function corpusHoleLines(name: string, probes: readonly string[]): string[] {
  return [
    `  SKIP  ${name}: not measured — every probe it left unmet needs a corpus row, and the example corpus is not on this machine`,
    ...probes.map((probe) => `          ${probe}`),
    '          run `bun run fetch-examples` and re-run this suite.',
    '          ⚠️ This is a HOLE in this run, not a pass — the gallery rows alone cannot reach what this control holds a corpus row to.',
  ];
}

/**
 * Every core control that went through `sayCorpus` in this run, with its verdict and whether the core suite found
 * the corpus absent — what `TY22` reads of the run it is part of. Recorded rather than re-read off the disk, so
 * `TY22` builds no path under `examples/` and does not enrol its own suite as a corpus reader in `TY20`.
 */
export const CORE_CORPUS_CASES: Array<{ name: string; verdict: CorpusCaseVerdict; absent: boolean }> = [];

/** The functions that form the oracle's bone rows (`CO62`): `stepRows` rounds them, the two exports hand them out. */
export const ROW_FORMING = new Set(['stepRows', 'posedBoneWorld', 'posedBoneRows']);
/** The modules a walk — batch, scan or live — steps through past its timelines (`CO62`). */
export const WALK_MODULES = new Set(['src/core/raw.ts', 'src/core/track.ts', 'src/core/tracks.ts']);
/** The module the walk's bone poser lives in, and the sample's (`CO62`). */
export const BONE_POSER_MODULE = 'src/core/animation.ts';

/**
 * The phrasings issue #1015's sixteen used to say a routine here copies a
 * runtime routine. A participle after an article ("a transcribed name") is an
 * adjective on a noun, not a claim about code, and is left out.
 */
export const TRANSCRIPTION_CLAIMS: ReadonlyArray<RegExp> = [
  /(?<!\b(?:[Aa]n?|[Tt]he) )\b(?:[Tt]ranscrib(?:e|es|ed|ing)|TRANSCRIB(?:E|ES|ED|ING))\b/,
  /\b[Aa] transcription of\b/,
  /\bwritten (?:straight )?off\b/i,
  /\bline for line\b/i,
  /\bterm for term\b/i,
  /\bmirrors\b[^.]*\bexactly\b/i,
  /\bthe runtime's own predicate\b/i,
];

/** The seeded skeleton's one atlas page: a region per attachment, a frame per step of the series. */
export const ADDITIVE_SEED_ATLAS = ['seed.png', 'size: 256, 256', 'filter: Linear, Linear', ...['ra', 'rb', 'mm', 'mw', 'rn', 'rc', 'sq_0', 'sq_1', 'sq_2', 'mm2', 'mk'].flatMap((name, i) => [name, `bounds: ${20 * i}, 0, 20, 20`]), ''].join('\n');

// ---------------------------------------------------------------------------
// no skin set (issue #1051) — CO29, CO30
// ---------------------------------------------------------------------------

// Its own statements, so the section lands as one hunk.

/** The seeded no-skin skeletons' one atlas page: ten 20-pixel regions. */
export const NOSKIN_SEED_ATLAS = ['noskin.png', 'size: 200, 20', 'filter: Linear, Linear', ...Array.from({ length: 10 }, (_v, i) => [`r${i}`, `bounds: ${20 * i}, 0, 20, 20`]).flat(), ''].join('\n');

/** The order the corpus controls print in, read off `runCoreSuite`'s `sayCorpus` calls in source order (`CO42`). */
export function corpusControlOrder(sources: TallyHarnessSources): string[] {
  const fn = findTallySuiteFunction(sources, 'runCoreSuite');
  const names: string[] = [];
  const visit = (n: ts.Node): void => {
    if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === 'sayCorpus' && n.arguments.length > 0 && ts.isStringLiteral(n.arguments[0])) names.push(n.arguments[0].text);
    ts.forEachChild(n, visit);
  };
  if (fn?.body !== undefined) visit(fn.body);
  return names;
}

/** Keep the runner fixed and vary only the module that owns the core suite. */
export function coreSuiteSourcePlant(body: string): TallyHarnessSources {
  return new Map([
    ['selftest.ts', "import { runCoreSuite } from './selftest/suites/core.ts';\nfunction main() { tally.of('core', runCoreSuite); }\n"],
    ['selftest/suites/core.ts', `export function runCoreSuite() {\n  {\n${body}\n  }\n}\n`],
  ]);
}

/** What `TY22`'s live half reads of the core's corpus cases: how many, and each verdict's count with the HOLEs named. */
export function coreCorpusReading(cases: ReadonlyArray<{ name: string; verdict: CorpusCaseVerdict }>): string {
  const holes = cases.filter((c) => c.verdict === 'HOLE').map((c) => c.name.split('_')[0]);
  return (
    `${cases.length} core control(s) hold a corpus floor, ` +
    `${cases.filter((c) => c.verdict === 'PASS').length} PASS, ${cases.filter((c) => c.verdict === 'FAIL').length} FAIL, ` +
    `${holes.length} HOLE${holes.length > 0 ? ` [${holes.join(', ')}]` : ''}`
  );
}
