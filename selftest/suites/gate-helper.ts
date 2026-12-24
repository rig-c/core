import { floorProbes } from '../support/floor-probes.ts';
import { type TallyHarnessSources, readTallyHarnessSources } from '../support/harness-sources.ts';
import { raisedBy } from '../support/plant-faults.ts';
import { reportCase, probeDetail, firstFew } from '../support/report.ts';
import { ROOT } from '../support/root.ts';
import ts from 'typescript-api';

/**
 * What a row says when a plant was not caught. The population of the sweep
 * below is defined by this and by nothing else, which is a choice with a
 * measured cost: it is the only one of five rules issue #491's repair tried
 * that had full recall over the sites it had to find, and it is still a
 * VOCABULARY — a clause that reports its miss in words nobody has used yet is
 * invisible here, and that is the blind spot rather than a bound on it.
 *
 * 🔸 Each phrase's hit count is printed by the case, so a phrase that has gone
 * dead is visible instead of sitting in the list looking like coverage.
 *
 * ⚠️ Spelled in two pieces each, for the reason `SUMMARY_START` below is: a
 * file that reads itself finds its own vocabulary first, and four phrases
 * sitting in a list would have been four rows of a population that has no
 * clause under them at all.
 */
const PLANT_MISS_PHRASES: readonly string[] = ['not ' + 'faulted', 'did not ' + 'fire', 'had to ' + 'fault', 'not ' + 'caught'];

/** One clause that decides a plant-miss row, and what its guards test. */
type PlantClauseScan = {
  /** Every string row this scan looked at, whatever it said. */
  read: number;
  /** Those of them that say a plant was not caught. */
  rows: number;
  /** How many rows each phrase accounted for, in the order the list states them. */
  hits: number[];
  faults: string[];
};

/**
 * Every plant-miss row in a source file, and whether the condition that decides
 * it reads a fault list against a constant (issue #506).
 *
 * ⭐ **Why this reads code rather than lines.** The condition governing a row
 * reaches it three different ways in this file — an `if` around it, the branch
 * of a ternary spread into a probe list, and an early `return` above it — and a
 * window of source lines cannot tell the third from a coincidence. The early
 * return is not an edge case either: it is how the one site issue #486's sweep
 * missed entirely is written.
 *
 * 🔒 **A row is an element of a LIST, never a sentence.** That single narrowing
 * is what makes the population honest rather than an exception table: without
 * it a detail that merely SAYS an assertion did not fire is dragged in by
 * whatever `if` happens to enclose the case, and every one of those would have
 * had to be excused by name. With it the scan reports no such row.
 */
function scanPlantClauses(path: string, text: string): PlantClauseScan {
  const source = ts.createSourceFile(path, text, ts.ScriptTarget.ESNext, true);
  const out: PlantClauseScan = { read: 0, rows: 0, hits: PLANT_MISS_PHRASES.map(() => 0), faults: [] };

  /** The text of a literal row, or null where the node is not one literal. */
  const literalOf = (node: ts.Node): string | null => {
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
    if (ts.isTemplateExpression(node)) return node.head.text + node.templateSpans.map((span) => span.literal.text).join(' ');
    return null;
  };

  /** Whether this literal is an element of a list rather than part of a sentence. */
  const isRow = (node: ts.Node): boolean => {
    let child: ts.Node = node;
    let parent: ts.Node | undefined = node.parent;
    while (parent !== undefined && ts.isBinaryExpression(parent) && parent.operatorToken.kind === ts.SyntaxKind.PlusToken) {
      child = parent;
      parent = parent.parent;
    }
    if (parent === undefined) return false;
    if (ts.isArrayLiteralExpression(parent)) return true;
    return (
      ts.isCallExpression(parent) &&
      ts.isPropertyAccessExpression(parent.expression) &&
      parent.expression.name.text === 'push' &&
      parent.arguments.some((argument) => argument === child)
    );
  };

  /** A branch that leaves the block, which is what makes the `if` above it a guard. */
  const leaves = (node: ts.Statement | undefined): boolean => {
    if (node === undefined) return false;
    if (ts.isReturnStatement(node) || ts.isContinueStatement(node) || ts.isBreakStatement(node)) return true;
    return ts.isBlock(node) && node.statements.some(leaves);
  };

  /** Every condition that decides whether this node is reached at all. */
  const guardsOf = (node: ts.Node): ts.Expression[] => {
    const guards: ts.Expression[] = [];
    let child: ts.Node = node;
    let parent: ts.Node | undefined = node.parent;
    while (parent !== undefined) {
      if (ts.isIfStatement(parent) && parent.expression !== child) guards.push(parent.expression);
      if (ts.isConditionalExpression(parent) && parent.condition !== child) guards.push(parent.condition);
      if (ts.isBlock(parent) || ts.isSourceFile(parent)) {
        const statements = parent.statements;
        const at = statements.findIndex((statement) => statement === child);
        for (let i = 0; i < at; i++) {
          const statement = statements[i];
          if (ts.isIfStatement(statement) && leaves(statement.thenStatement)) guards.push(statement.expression);
        }
      }
      child = parent;
      parent = parent.parent;
    }
    return guards;
  };

  const COMPARISONS = new Set<ts.SyntaxKind>([
    ts.SyntaxKind.EqualsEqualsEqualsToken,
    ts.SyntaxKind.ExclamationEqualsEqualsToken,
    ts.SyntaxKind.GreaterThanToken,
    ts.SyntaxKind.GreaterThanEqualsToken,
    ts.SyntaxKind.LessThanToken,
    ts.SyntaxKind.LessThanEqualsToken,
  ]);

  const statementsOf = (node: ts.Node): readonly ts.Statement[] =>
    ts.isBlock(node) || ts.isSourceFile(node) || ts.isCaseClause(node) ? node.statements : [];

  /**
   * Whether a name was bound to what this plant raised, read outward through
   * the scopes that could have declared it so a shadowing declaration wins.
   *
   * 🔒 A BINDING has to count, or this rule would push every caller into an
   * inline call — and issue #496 measured the opposite: a call bound to a name
   * is what lets the detail beside a verdict read the same value the verdict
   * did. ⚠️ The scan resolves a name and not a value, so a binding whose
   * initializer is reassigned later reads as the call it opened with.
   */
  const boundToRaised = (name: string, from: ts.Node): boolean => {
    let scope: ts.Node | undefined = from;
    while (scope !== undefined) {
      for (const statement of statementsOf(scope)) {
        if (!ts.isVariableStatement(statement)) continue;
        for (const declaration of statement.declarationList.declarations) {
          if (!ts.isIdentifier(declaration.name) || declaration.name.text !== name) continue;
          const initializer = declaration.initializer;
          return (
            initializer !== undefined &&
            ts.isCallExpression(initializer) &&
            ts.isIdentifier(initializer.expression) &&
            initializer.expression.text === raisedBy.name
          );
        }
      }
      scope = scope.parent;
    }
    return false;
  };

  /** `<list>.length <op> <number>` inside a guard, where the list is not one this plant raised. */
  const againstAConstant = (guard: ts.Node): string[] => {
    const found: string[] = [];
    const visit = (node: ts.Node): void => {
      if (ts.isBinaryExpression(node) && COMPARISONS.has(node.operatorToken.kind)) {
        const sides: Array<[ts.Expression, ts.Expression]> = [
          [node.left, node.right],
          [node.right, node.left],
        ];
        for (const [side, other] of sides) {
          if (!ts.isPropertyAccessExpression(side) || side.name.text !== 'length' || !ts.isNumericLiteral(other)) continue;
          const list = side.expression;
          const named =
            (ts.isCallExpression(list) && ts.isIdentifier(list.expression) && list.expression.text === raisedBy.name) ||
            (ts.isIdentifier(list) && boundToRaised(list.text, node));
          if (!named) found.push(node.getText(source).replace(/\s+/g, ' '));
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(guard);
    return found;
  };

  const visit = (node: ts.Node): void => {
    const literal = literalOf(node);
    if (literal !== null) {
      out.read++;
      const said = PLANT_MISS_PHRASES.map((phrase) => literal.toLowerCase().includes(phrase));
      if (said.some(Boolean) && isRow(node)) {
        out.rows++;
        said.forEach((hit, i) => {
          if (hit) out.hits[i]++;
        });
        const against = guardsOf(node).flatMap(againstAConstant);
        const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
        for (const comparison of against) {
          out.faults.push(
            `${path}:${line} decides "${literal.replace(/\s+/g, ' ').trim().slice(0, 72)}" on \`${comparison}\` — a ` +
              'fault list against a constant answers "did ANYTHING fault" while the row under it reports a plant ' +
              `that went unreported, so a fault standing anywhere else decides it: state what the plant raised ` +
              `(\`${raisedBy.name}\`)`,
          );
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return out;
}

// ---------------------------------------------------------------------------
// the helpers the gates call, gated (issues #499, #506)
// ---------------------------------------------------------------------------
//
// `probeDetail`'s guard branch — the one naming a verdict and a detail derived
// from different things — is the mechanism the whole helper exists for, and it
// was exercised by two mutants while it was being written and by nothing that
// runs. By this repository's own rule that is not a gate.
//
// ⚠️ It is a gate over a HELPER the gates call, not over the tree, which is why
// it opens a section of its own instead of sitting inside a suite about
// something else: a reader meeting these three lines in the middle of the
// ballot or the atlas-reader section would have no way to tell which of the two
// they were.
//
// 🔸 `PD03` is the whole of it. The other two are here so it means something —
// a guard that fired on everything would be the same emptiness as one that
// fires on nothing, and no suite that only ever asked the guard to fire could
// tell them apart.
//
// ⭐ `raisedBy` arrived here for the same reason one layer over (issue #506).
// It answers *did MY plant fault* where a comparison against a constant answers
// *did ANYTHING fault*, and the `RB` cases below are in three parts: the three
// marks measured against the four situations the sites in this file actually
// present, the one shape that survives both noise sources, and a sweep of this
// file's own source refusing the bare comparison wherever a plant-miss row
// hangs off it.
function runGateHelperSuite(): number {
  console.log('\n── the helpers the gates call ──');
  let bad = 0;
  const say = (name: string, ok: boolean, detail: string, why: string): void => {
    bad += reportCase(name, ok, detail, why);
  };

  const clean = 'every probe held';
  const rows = ['the first row fell', 'the second row fell'];
  const withHeader = probeDetail(false, rows, clean, (count) => `${count} row(s) did not hold:`);
  const bare = probeDetail(false, rows, clean);
  say(
    'PD01_A_NON_EMPTY_LIST_PRINTS_ITS_ROWS_AND_A_HEADER_ONLY_WHEN_ONE_IS_GIVEN',
    rows.every((row) => withHeader.includes(row) && bare.includes(row)) &&
      withHeader.startsWith('2 row(s) did not hold:') &&
      !bare.includes('did not hold:') &&
      !withHeader.includes(clean) &&
      !bare.includes(clean),
    `with a header: ${JSON.stringify(withHeader)}; with none: ${JSON.stringify(bare)}`,
    'the rows are the detail a FAIL prints and the header states how many there are, so a helper that dropped ' +
      'either would leave every caller of `floorProbes` printing a FAIL with nothing under it',
  );

  const held = probeDetail(true, [], clean);
  const heldWithHeader = probeDetail(true, [], clean, (count) => `${count} row(s) did not hold:`);
  say(
    'PD02_CONTROL_AN_EMPTY_LIST_UNDER_A_TRUE_VERDICT_IS_THE_CLEAN_SENTENCE',
    held === clean && heldWithHeader === clean,
    `an empty list under a true verdict returns ${JSON.stringify(held)}, and ${JSON.stringify(heldWithHeader)} ` +
      'when a header is supplied, there being no count for one to state',
    'the positive control, and the half `PD03` is worthless without: a guard that answered the refusal here ' +
      'would fire on every green run in this file and would be proving nothing by firing',
  );

  const refused = probeDetail(false, [], clean);
  say(
    'PD03_AN_EMPTY_LIST_UNDER_A_FALSE_VERDICT_IS_THE_REFUSAL_AND_NEVER_THE_CLEAN_SENTENCE',
    refused !== clean &&
      !refused.includes(clean) &&
      refused.includes('the verdict and the detail were derived from different things'),
    `a false verdict over an empty list returns ${JSON.stringify(refused)}`,
    'the one branch nobody exercises by accident, because it fires only while a control is being written wrong: ' +
      'a term added to the line that decides the verdict and not to the list the detail comes from. That is the ' +
      'defect the helper exists to make unwritable, so a helper printing the clean sentence here would be the ' +
      'exact shape it was built to refuse — and it would print it under a FAIL',
  );

  // --- RB01–RB03: the two marks, against the four situations the sites carry -
  //
  // ⭐ Every fixture below is the shape a scanner in this file really emits — a
  // name, two spaces, and what went wrong — because the whole of attribution is
  // that a fault opens with the name of the thing it is about. Nothing here is
  // a coordinate anybody could follow: the page and the lines are this
  // fixture's own and are spelled by it.
  const said = (page: string, line: number, what: string): string => `${page}.md:${line}  ${what}`;

  // ① the plant rewrites in place and the judge is scoped to one object.
  const inPlaceWas = [said('probe', 4, 'the block it is anchored at no longer reproduces')];
  const inPlaceAfter = [...inPlaceWas, said('probe', 4, 'the figure the run prints moved under the quotation')];
  // ② the plant MOVES LINES: a marker goes in above the fence, so the standing
  //    fault below it comes back carrying a line number one further down.
  const movedWas = [said('probe', 7, 'a block that has stopped reproducing')];
  const movedAfter = [said('probe', 4, 'the marker this plant put in'), said('probe', 8, 'a block that has stopped reproducing')];
  // ③ + ④ the seal plant, which is both at once: the marker can already fault
  //    at its own name, and moving it UNSEALS its subtree so the blocks it was
  //    holding out come back and fault on their own account. This one is the
  //    plant that raised NOTHING — the run a plant clause exists for.
  const sealWas = [said('probe', 9, 'seals a subtree with no anchored block in it')];
  const sealAfter = [...sealWas, said('other', 2, 'a block that came back when the seal moved')];

  const inPlaceSubtracted = raisedBy(inPlaceAfter, { was: inPlaceWas });
  const movedSubtracted = raisedBy(movedAfter, { was: movedWas });
  const movedAttributed = raisedBy(movedAfter, { at: said('probe', 4, '') });
  const sealAttributed = raisedBy(sealAfter, { at: said('probe', 9, '') });
  const sealSubtracted = raisedBy(sealAfter, { was: sealWas });
  const sealBoth = raisedBy(sealAfter, { was: sealWas, at: said('probe', 9, '') });
  say(
    'RB01_SUBTRACTION_IS_EXACT_IN_PLACE_AND_READS_A_MOVED_FAULT_AS_THIS_PLANTS_DOING',
    inPlaceSubtracted.length === 1 &&
      inPlaceSubtracted[0] === inPlaceAfter[1] &&
      movedSubtracted.length === 2 &&
      movedAttributed.length === 1 &&
      movedAttributed[0] === movedAfter[0],
    `rewritten in place, subtracting the baseline leaves ${inPlaceSubtracted.length} row(s) — ` +
      `${JSON.stringify(inPlaceSubtracted)}; with one line put in above the fence the SAME subtraction leaves ` +
      `${movedSubtracted.length} row(s) (${JSON.stringify(movedSubtracted)}), of which one is a standing fault that ` +
      `only moved, while attributing to the block's computed name leaves ${movedAttributed.length}: ` +
      JSON.stringify(movedAttributed),
    'which mark a site needs is decided by whether its plant moves lines, and that is a measurement rather than a ' +
      'preference: a subtraction by string cannot tell a fault that moved from a fault that is new, because both ' +
      'are strings the baseline does not carry',
  );
  say(
    'RB02_ATTRIBUTION_ALONE_IS_SATISFIED_BY_A_FAULT_ALREADY_STANDING_AT_THAT_NAME',
    sealAttributed.length === 1 &&
      sealAttributed[0] === sealWas[0] &&
      sealSubtracted.length === 1 &&
      sealSubtracted[0] === sealAfter[1] &&
      sealBoth.length === 0,
    `over a plant that raised nothing: attributing to the marker's own name leaves ${sealAttributed.length} row(s) ` +
      `— ${JSON.stringify(sealAttributed)}, which was already standing — and subtracting the baseline leaves ` +
      `${sealSubtracted.length} — ${JSON.stringify(sealSubtracted)}, which is a block the moved seal stopped ` +
      `holding out. Both marks together leave ${sealBoth.length}, which is what a clause has to see to report the ` +
      'miss',
    'the sharpest of the four situations and the reason the helper takes two marks rather than one: each mark ' +
      'ALONE is satisfied here, by a different piece of noise, and a clause satisfied by either goes on printing ' +
      'that its plant behaved over a plant that did nothing at all',
  );

  const raisedSeal = said('probe', 9, 'seals a subtree and gives no reason for it');
  const caught = raisedBy([...sealAfter, raisedSeal], { was: sealWas, at: said('probe', 9, '') });
  const blankName = raisedBy(sealAfter, { at: '' });
  const wholePage = raisedBy(sealAfter, { at: 'probe' });
  say(
    'RB03_CONTROL_A_PLANT_THAT_DID_RAISE_ITS_FAULT_IS_NAMED_WITH_BOTH_NOISE_SOURCES_STANDING',
    caught.length === 1 && caught[0] === raisedSeal && blankName.length === 0 && wholePage.length > 0,
    `the same list with the plant's own fault in it leaves ${caught.length} row(s) under both marks — ` +
      `${JSON.stringify(caught)} — so the clause reports nothing; a name that is the empty string attributes ` +
      `${blankName.length} row(s) rather than all ${sealAfter.length}, while a real prefix attributes ` +
      `${wholePage.length}`,
    'the load-bearing negative twice over. A mark that came back empty on a plant that DID fault would make every ' +
      'red-first clause in this file report a miss, which is the same emptiness as one that never comes back ' +
      'empty; and an empty name is the bare comparison wearing this helper\'s name, so it has to attribute ' +
      'nothing rather than everything — the direction that makes the caller report rather than go quiet',
  );

  // --- RB04/RB05: no plant-miss row in this file hangs off a constant --------
  //
  // 🔑 The population is every row in the selftest sources that says a plant was not
  // caught, and the rule over it is one thing: the condition deciding such a
  // row may not test a fault list against a number. A site that attributes with
  // `startsWith` carries no such comparison and is left alone — this refuses a
  // FORM, it does not require a helper where a line does.
  //
  // ⚠️ What bounds it is stated rather than implied. The population is a
  // VOCABULARY (`PLANT_MISS_PHRASES`), so a clause reporting its miss in words
  // nobody has used yet is invisible to this; and a comparison against a bound
  // PARAMETER rather than a literal — the shape `CUR12`'s own plant controls
  // use, where the expected count is passed in — is outside the rule by
  // construction, because the number there is named by the caller and the scan
  // does not follow it.
  const scanSources = (sources: TallyHarnessSources): PlantClauseScan => {
    const scans = [...sources].map(([path, text]) => scanPlantClauses(path, text));
    return {
      read: scans.reduce((total, scan) => total + scan.read, 0),
      rows: scans.reduce((total, scan) => total + scan.rows, 0),
      hits: PLANT_MISS_PHRASES.map((_phrase, i) => scans.reduce((total, scan) => total + scan.hits[i], 0)),
      faults: scans.flatMap((scan) => scan.faults),
    };
  };
  const livePlantClauses = scanSources(readTallyHarnessSources(ROOT));
  const sweepProbes = [
    ...floorProbes(
      [
        [livePlantClauses.read, 1, `${livePlantClauses.read} string row(s) were read from the selftest sources`],
        [livePlantClauses.rows, 1, `${livePlantClauses.rows} of them report a plant nothing caught`],
      ],
      'a step that comes back empty makes this case read a clean file off nothing at all',
    ),
    ...firstFew(livePlantClauses.faults, 'plant clause(s)'),
  ];
  const sweepHeld = sweepProbes.length === 0;
  say(
    'RB04_NO_PLANT_MISS_IN_THIS_FILE_IS_DECIDED_BY_A_FAULT_LIST_AGAINST_A_CONSTANT',
    sweepHeld,
    probeDetail(
      sweepHeld,
      sweepProbes,
      `${livePlantClauses.rows} row(s) reporting a plant nothing caught, out of ${livePlantClauses.read} string ` +
        `row(s) in the selftest sources — ${PLANT_MISS_PHRASES.map((phrase, i) => `"${phrase}" ${livePlantClauses.hits[i]}`).join(', ')} — ` +
        'and not one of them is decided by a fault list compared against a number',
    ),
    'two sweeps found this defect by what the comparison LOOKS like and both under-counted: one swept for `=== 0` ' +
      'while both of its own subjects were `!== 0` (#486), the other named ten quiet sites where there were ' +
      'fourteen (#491). The repairs were right and the accounting was not, which is where `probeDetail` stood ' +
      'before #496 — and the answer there was not to find every site but to make the shape unwritable, so the ' +
      'sweep becomes a check that it has no callers',
  );

  // The miniatures are held in memory rather than planted into this file, for
  // `TY11`'s reason: the real file is what the run has to keep reading. Each is
  // one function, so what the scan is asked is exactly which condition it reads
  // as the guard of the row.
  const miniature = (guard: string, setup: string = '', says: string = PLANT_MISS_PHRASES[0]): string =>
    'function suite(): string[] {\n' +
    '  const misses: string[] = [];\n' +
    '  const after = rescan(planted);\n' +
    setup +
    `  if (${guard}) misses.push('the figure bumped — ${says}');\n` +
    '  return misses;\n' +
    '}\n';
  const bareForm = scanPlantClauses('bare.ts', miniature('after.faults.length === 0'));
  const throughHelper = scanPlantClauses('helper.ts', miniature('raisedBy(after.faults, { was: before.faults }).length === 0'));
  const byName = scanPlantClauses('name.ts', miniature('!after.faults.some((fault) => fault.startsWith(at))'));
  // A binding of the call counts, and a binding of anything else does not —
  // the two sides of the one hop this scan follows.
  const boundCall = scanPlantClauses(
    'bound.ts',
    miniature('raised.length === 0', '  const raised = raisedBy(after.faults, { was: before.faults });\n'),
  );
  const boundOther = scanPlantClauses(
    'shadow.ts',
    miniature('raised.length === 0', "  const raised = after.faults.filter((fault) => fault !== '');\n"),
  );
  // The early return is the guard, and it is how the one site neither sweep
  // reached is written.
  const earlyReturn = scanPlantClauses(
    'early.ts',
    'function probe(): string[] {\n' +
      '  const spoke = faultsOf(back);\n' +
      '  if (spoke.length === 1) return [];\n' +
      "  return ['putting the slash back had to fault that line and only that line'];\n" +
      '}\n',
  );
  // A sentence is not a row: this is a detail SAYING an assertion stayed quiet,
  // under an `if` that happens to count something.
  const sentence = scanPlantClauses(
    'sentence.ts',
    'function control(): void {\n' +
      '  if (gate.failures.length === 2) {\n' +
      "    say('DP05', agreed, `the refusal ${named === null ? 'did not fire' : 'fired'}`, why);\n" +
      '  }\n' +
      '}\n',
  );
  // And a row with no plant under it: a control counting the shape of its own
  // fixture, which is a comparison against a constant and correctly so.
  const unrelated = scanPlantClauses(
    'unrelated.ts',
    'function control(): string[] {\n' +
      '  const probes: string[] = [];\n' +
      "  if (rows.length === 2) probes.push('the control file did not parse into two hiding lines');\n" +
      '  return probes;\n' +
      '}\n',
  );
  const miniatures: Array<[string, PlantClauseScan, number, number]> = [
    ['the bare comparison', bareForm, 1, 1],
    ['the same clause through the helper', throughHelper, 1, 0],
    ['the same clause attributing by name', byName, 1, 0],
    ['the helper bound to a name first', boundCall, 1, 0],
    ['a name bound to anything else', boundOther, 1, 1],
    ['an early return as the guard', earlyReturn, 1, 1],
    ['a detail sentence rather than a row', sentence, 0, 0],
    ['a row with no plant under it', unrelated, 0, 0],
  ];
  // Every phrase in the vocabulary, put under the bare comparison in turn. A
  // phrase the live file happens to use nowhere still has to be READ here, or
  // the list beside it would be coverage nobody has seen work.
  const perPhrase = PLANT_MISS_PHRASES.flatMap((phrase) => {
    const scan = scanPlantClauses('phrase.ts', miniature('after.faults.length === 0', '', phrase));
    return scan.rows === 1 && scan.faults.length === 1
      ? []
      : [`a row saying "${phrase}" over the bare comparison was read as ${scan.rows} row(s) and ${scan.faults.length} refused clause(s)`];
  });
  const moved = 'selftest/suites/rb-probe.ts';
  const fixedRunner = ['selftest.ts', "import './selftest/suites/rb-probe.ts';"] as const;
  const movedGreen = scanSources(new Map([fixedRunner, [moved, 'export {};']]));
  const movedRed = scanSources(new Map([fixedRunner, [moved, miniature('after.faults.length === 0')]]));
  const miniatureProbes = [
    ...floorProbes([[movedRed.faults.filter((fault) => fault.includes(moved)).length, 1, 'the moved plant was refused by path']], 'the runner stayed fixed'),
    ...(movedGreen.faults.length === 0 && movedRed.faults.length === 1 ? [] : ['changing only the moved suite must raise exactly one fault']),
    ...miniatures.flatMap(([what, scan, rows, faults]) =>
      scan.rows === rows && scan.faults.length === faults
        ? []
        : [
            `${what} was read as ${scan.rows} row(s) reporting an uncaught plant and ${scan.faults.length} refused ` +
              `clause(s), and this control requires ${rows} and ${faults}` +
              (scan.faults.length === 0 ? '' : ` — it said: ${scan.faults.join('; ')}`),
          ],
    ),
    ...perPhrase,
  ];
  const miniaturesHeld = miniatureProbes.length === 0;
  say(
    'RB05_THE_SWEEP_PLANTED_AND_THE_SHAPES_IT_MUST_NOT_REFUSE',
    miniaturesHeld,
    probeDetail(
      miniaturesHeld,
      miniatureProbes,
      miniatures.map(([what, scan]) => `${what}: ${scan.rows} row(s), ${scan.faults.length} refused`).join('; ') +
        `; and each of the ${PLANT_MISS_PHRASES.length} phrase(s) in the vocabulary is read as a row under that ` +
        'same bare comparison. The moved-source plant faults with the runner held fixed.',
    ),
    'the negatives are most of the design. A scan that refused every length comparison in this file would be red ' +
      'on hundreds of correct controls and would need a table of allowed sites beside it, which is the antipattern ' +
      'this repository has a settled judgment about — so the population is narrowed twice, to rows of a LIST and ' +
      'to rows that report an uncaught plant, and both narrowings are measured here rather than asserted. The ' +
      'attribution spelling is the third negative: it carries no constant and must be left alone, or this would be ' +
      'a rule requiring a helper where a line already does the work',
  );
  return bad;
}

export { runGateHelperSuite };
