import ts from 'typescript-api';
import type { tallyHarnessBindings } from '../tally-source.ts';

// --- TY20: every suite that reads the example corpus reports its absence --
//
// This file's header used to state how many suites measure against the
// fetched Spine example corpus. It said `two more`; the tree had seven, and
// the sentence had been wrong across two landings before anybody counted
// (issue #617). The number is gone rather than retyped, for the reason this
// file already holds against every figure in its summary: a count nothing
// derives drifts, and replacing a stale one with a fresh one buys a year.
//
// ⭐ The count was the symptom. What it could not see is the negative half —
// a suite that READS the corpus and says nothing when it is missing prints a
// green case over a measurement that quietly shrank. `PS127` was exactly
// that: 195 lookups over 14 candidates with `examples/` on disk, 6 over 2
// without it, PASS both times and not a word about the difference. A header
// that had stated `eight` would have been just as green.
//
// So the two readings of the tree are derived here and compared. A suite is a
// corpus reader when it BUILDS a path under `examples/` — a matching literal
// handed to `resolve` or `join` — directly or through a top-level declaration
// it reads, which is the hop that matters: most of them hold the path in a
// top-level constant declared nowhere near the body that reads it, so a walk
// stopping at the function body would see almost none. It is NOT a reader when
// it merely names the directory: `everySpec` skips `examples` by name while
// walking this repository's own specs, and a scan reading that as a corpus
// read would enrol two suites that never open the corpus at all.
//
// 🔒 Reachability is transitive and reporting is not, and that asymmetry is
// the rule rather than an artefact of the walk: the HOLE is a line the suite
// prints, under its own header, in the run an absent corpus produced. A HOLE
// sentence sitting in a helper the suite does not call on that branch is text
// in the tree, not a line in the run, and reading it as one would let the
// defect back in wearing a helper's name.
/** One top-level declaration of a file, as the corpus scan reads it. */
interface CorpusDecl {
  name: string;
  /** Every identifier its body mentions — the edges the reachability walk follows. */
  refs: Set<ts.Declaration>;
  /** It BUILDS a path under the corpus: a matching literal handed to a path builder. */
  builds: boolean;
  /** Its own code carries the word a suite reports an absent corpus with. */
  reports: boolean;
}
export interface CorpusScan {
  /** Registered callbacks missing from the harness source inventory. */
  unresolved: string[];
  /** How many top-level declarations the walk read — 0 is a scan that saw nothing. */
  declarations: number;
  /** Every suite `main()` registers with the tally, in registration order. */
  registered: string[];
  /** Suite → the declarations through which it reaches a path built under the corpus. */
  readers: Map<string, string[]>;
  /** Corpus readers carrying no HOLE sentence of their own. */
  silent: string[];
}

function indexCorpusDeclarations(harness: ReturnType<typeof tallyHarnessBindings>, holeWord: string): Map<ts.Declaration, CorpusDecl> {
  /** A path segment naming the fetched corpus, wherever it sits in the literal. */
  const CORPUS_SEGMENT = /(^|\/)examples(\/|$)/;
  /** The functions that turn such a literal into a path — naming it is not reading it. */
  const PATH_BUILDERS = new Set(['resolve', 'join']);
  const decls = new Map<ts.Declaration, CorpusDecl>();
  const declaredBy = new Map<ts.SourceFile, ts.Declaration[]>();
  for (const tree of harness.trees) {
    const own: ts.Declaration[] = [];
    const record = (one: ts.Declaration, name: string): void => {
      own.push(one);
      decls.set(one, { name, refs: new Set(), builds: false, reports: false });
    };
    for (const statement of tree.statements) {
      if (ts.isFunctionDeclaration(statement) && statement.name !== undefined && statement.body !== undefined) {
        record(statement, statement.name.text);
      } else if (ts.isVariableStatement(statement)) {
        for (const one of statement.declarationList.declarations) {
          if (ts.isIdentifier(one.name)) record(one, one.name.text);
        }
      }
    }
    declaredBy.set(tree, own);
  }
  // Read off the AST rather than the characters, because a comment emits
  // nothing: this file talks about HOLEs and about `examples/` in prose far
  // more often than it prints either, and the two suites nearest this one say
  // so in comments alone.
  const emitted = (node: ts.Node): string | null => {
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
    const kind = node.kind;
    if (kind === ts.SyntaxKind.TemplateHead || kind === ts.SyntaxKind.TemplateMiddle || kind === ts.SyntaxKind.TemplateTail) {
      return (node as ts.TemplateLiteralLikeNode).text;
    }
    return null;
  };
  const read = (root: ts.Node, into: CorpusDecl, candidateNames: ReadonlySet<string>): void => {
    const visit = (node: ts.Node): void => {
      const literal = emitted(node);
      if (literal !== null) {
        if (literal.includes(holeWord)) into.reports = true;
        const call = node.parent;
        if (
          CORPUS_SEGMENT.test(literal) &&
          call !== undefined &&
          ts.isCallExpression(call) &&
          ts.isIdentifier(call.expression) &&
          PATH_BUILDERS.has(call.expression.text) &&
          call.arguments.indexOf(node as ts.Expression) >= 0
        ) {
          into.builds = true;
        }
      }
      if (ts.isIdentifier(node) && candidateNames.has(node.text)) {
        const target = harness.declarationOf(node);
        if (target !== undefined && decls.has(target)) into.refs.add(target);
      }
      ts.forEachChild(node, visit);
    };
    ts.forEachChild(root, visit);
  };
  // An import alias may spell a dependency differently from its declaration.
  // Keep the name filter local to each file so unrelated identifiers stay cheap.
  for (const [tree, own] of declaredBy) {
    const names = new Set(own.flatMap((one) => decls.get(one)?.name ?? []));
    for (const statement of tree.statements) {
      if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier) ||
        !statement.moduleSpecifier.text.startsWith('.')) continue;
      const clause = statement.importClause;
      if (clause?.name !== undefined) names.add(clause.name.text);
      if (clause?.namedBindings === undefined) continue;
      if (ts.isNamedImports(clause.namedBindings)) {
        for (const item of clause.namedBindings.elements) names.add(item.name.text);
      } else {
        // Namespace property reads use the export's spelling.
        for (const decl of decls.values()) names.add(decl.name);
      }
    }
    for (const one of own) {
      const decl = decls.get(one);
      if (decl !== undefined) read(one, decl, names);
    }
  }
  return decls;
}

// The registry `main()` actually walks, in both spellings it uses:
// `tally.of('key', runThing)` and `tally.of('key', () => runThing(tally))`.
function registeredCorpusEntries(
  harness: ReturnType<typeof tallyHarnessBindings>,
  decls: ReadonlyMap<ts.Declaration, CorpusDecl>,
): { registered: Map<ts.Declaration, string>; unresolved: string[] } {
  const registered = new Map<ts.Declaration, string>();
  const unresolved: string[] = [];
  const registry = (node: ts.Node): void => {
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      node.expression.name.text === 'of' &&
      ts.isIdentifier(node.expression.expression) &&
      node.expression.expression.text === 'tally'
    ) {
      const [label, argument] = node.arguments;
      const walk = (inner: ts.Node): ts.Declaration | undefined => {
        if (ts.isIdentifier(inner)) {
          const target = harness.declarationOf(inner);
          if (target !== undefined && decls.has(target)) return target;
        }
        return ts.forEachChild(inner, walk);
      };
      const first = argument === undefined ? undefined : walk(argument);
      const decl = first === undefined ? undefined : decls.get(first);
      if (first !== undefined && decl !== undefined) registered.set(first, decl.name);
      else unresolved.push(label !== undefined && ts.isStringLiteral(label) ? label.text : node.getText());
    }
    ts.forEachChild(node, registry);
  };
  // Scan only the actual main. Other suites call tally.of on miniature
  // tallies. The real main also registers SUITES with a dynamic label.
  const main = harness.runner?.statements.find((statement): statement is ts.FunctionDeclaration =>
    ts.isFunctionDeclaration(statement) && statement.name?.text === 'main');
  if (main?.body !== undefined) registry(main.body);
  return { registered, unresolved };
}

export function scanCorpusSuites(harness: ReturnType<typeof tallyHarnessBindings>, holeWord: string): CorpusScan {
  const decls = indexCorpusDeclarations(harness, holeWord);
  const { registered, unresolved } = registeredCorpusEntries(harness, decls);
  const readers = new Map<string, string[]>();
  const silent: string[] = [];
  for (const [entry, suite] of registered) {
    const seen = new Set<ts.Declaration>();
    const stack = [entry];
    const through: string[] = [];
    while (stack.length > 0) {
      const one = stack.pop();
      if (one === undefined || seen.has(one)) continue;
      seen.add(one);
      const decl = decls.get(one);
      if (decl === undefined) continue;
      if (decl.builds) through.push(decl.name);
      for (const next of decl.refs) if (!seen.has(next)) stack.push(next);
    }
    if (through.length > 0) {
      readers.set(suite, through.sort());
      if (decls.get(entry)?.reports !== true) silent.push(suite);
    }
  }
  return { declarations: decls.size, registered: [...registered.values()], readers, silent, unresolved };
}
