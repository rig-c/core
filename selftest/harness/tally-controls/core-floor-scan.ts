import ts from 'typescript-api';

/** Every floor in `suite` written other than through `corpusFloor`, and every control holding one that does not report through `sayCorpus`. */
export function scanCorpusFloors(fn: ts.FunctionDeclaration | undefined, suite: string): { floors: number; problems: string[] } {
  const problems: string[] = [];
  let count = 0;
  if (fn?.body === undefined) return { floors: 0, problems: [`no unique function ${suite} was found in the harness sources`] };
  const tree = fn.getSourceFile();
  const callsTo = (node: ts.Node, name: string): ts.CallExpression[] => {
    const out: ts.CallExpression[] = [];
    const visit = (n: ts.Node): void => {
      if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && n.expression.text === name) out.push(n);
      ts.forEachChild(n, visit);
    };
    visit(node);
    return out;
  };
  const mentions = (node: ts.Node, name: string): boolean =>
    (ts.isIdentifier(node) && node.text === name) ||
    (ts.forEachChild(node, (n) => mentions(n, name) || undefined) ?? false);
  /**
   * The suite's controls: each top-level block, the block of an `if` (issue
   * #1133's `if (parent)`), the callback of a `unit(…)` naming one control,
   * and the controls inside one naming a group (`CO25+CO26`).
   */
  const controlsOf = (statements: readonly ts.Statement[]): ts.Block[] =>
    statements.flatMap((s): ts.Block[] => {
      if (ts.isBlock(s)) return [s];
      if (ts.isIfStatement(s) && ts.isBlock(s.thenStatement)) return [s.thenStatement];
      if (!ts.isExpressionStatement(s) || !ts.isCallExpression(s.expression) || !ts.isIdentifier(s.expression.expression) || s.expression.expression.text !== 'unit') return [];
      const [named, body] = s.expression.arguments;
      if (named === undefined || !ts.isStringLiteral(named) || body === undefined || !ts.isArrowFunction(body) || !ts.isBlock(body.body)) return [];
      return named.text.includes('+') ? controlsOf(body.body.statements) : [body.body];
    });
  for (const statement of controlsOf(fn.body.statements)) {
    const floorsHere = callsTo(statement, 'corpusFloor');
    count += floorsHere.length;
    const line = `${tree.fileName}:${tree.getLineAndCharacterOfPosition(statement.getStart()).line + 1}`;
    if (floorsHere.length > 0 && callsTo(statement, 'sayCorpus').length === 0) problems.push(`the control at line ${line} writes a corpus floor and reports through something other than sayCorpus`);
    const pushes: ts.CallExpression[] = [];
    const visit = (n: ts.Node): void => {
      if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) && n.expression.name.text === 'push') pushes.push(n);
      ts.forEachChild(n, visit);
    };
    visit(statement);
    for (const push of pushes) {
      for (const arg of push.arguments) {
        if (mentions(arg, 'examplesHole') && callsTo(arg, 'corpusFloor').length === 0) problems.push(`the control at line ${line} pushes a probe naming the corpus hole without corpusFloor`);
      }
    }
  }
  return { floors: count, problems };
}
