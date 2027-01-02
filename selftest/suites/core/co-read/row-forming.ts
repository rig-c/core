import ts from 'typescript-api';
import { dependencies } from '../context.ts';

/** The name of the function, method or `const` a node sits in, innermost first; `(module)` at the top level. */
function enclosingName(node: ts.Node): string {
  for (let at: ts.Node | undefined = node.parent; at !== undefined; at = at.parent) {
    if ((ts.isFunctionDeclaration(at) || ts.isMethodDeclaration(at)) && at.name !== undefined) return at.name.getText();
    if (ts.isVariableDeclaration(at) && at.initializer !== undefined && (ts.isArrowFunction(at.initializer) || ts.isFunctionExpression(at.initializer))) return at.name.getText();
    if (ts.isPropertyAssignment(at) && (ts.isArrowFunction(at.initializer) || ts.isFunctionExpression(at.initializer))) return at.name.getText();
  }
  return '(module)';
}

/** Each bare-identifier call in a source, with the function it sits in and its line. */
function bareCallsIn(path: string, text: string): Array<{ caller: string; callee: string; line: number }> {
  const tree = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
  const out: Array<{ caller: string; callee: string; line: number }> = [];
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) out.push({ caller: enclosingName(node), callee: node.expression.text, line: tree.getLineAndCharacterOfPosition(node.getStart()).line + 1 });
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return out;
}

/**
 * Where a walk forms the oracle's bone rows (`CO62`), by the chain of calls
 * that reaches them. A walk's modules (`WALK_MODULES`) must call none of
 * `ROW_FORMING`, and no function of the bone poser's module they call may
 * reach one through that module's own calls — the call graph is read off the
 * tree, so the walk's entries are not named here. `formed` lists every other
 * call of `ROW_FORMING`: the sites where the rows are the reason — the
 * sample's, and the readers outside a walk.
 */
export function rowFormingCalls(population: ReadonlyMap<string, string>): { faults: string[]; formed: string[]; entries: string[] } {
  const { ROW_FORMING, WALK_MODULES, BONE_POSER_MODULE } = dependencies;
  const faults: string[] = [];
  const formed: string[] = [];
  const poser = [...population].filter(([path]) => path === BONE_POSER_MODULE || path.startsWith('src/core/animation/'))
    .flatMap(([path, text]) => bareCallsIn(path, text).map((call) => ({ ...call, path })));
  const callees = new Map<string, Array<{ callee: string; line: number; path: string }>>();
  for (const c of poser) callees.set(c.caller, [...(callees.get(c.caller) ?? []), c]);
  const defined = new Set(callees.keys());
  const entries = new Set<string>();
  const walks = new Set(WALK_MODULES);
  for (const path of population.keys()) if (path.startsWith('src/core/tracks/') || path.startsWith('src/core/raw/')) walks.add(path);
  for (const path of walks) {
    for (const c of bareCallsIn(path, population.get(path) ?? '')) {
      if (ROW_FORMING.has(c.callee)) faults.push(`${path}:${c.line}: ${c.caller} calls ${c.callee}`);
      else if (defined.has(c.callee)) entries.add(c.callee);
    }
  }
  // Breadth first from each entry, through the poser module's own functions; a row-forming call on the way is a fault, named by its chain.
  const reached = new Map<string, string[]>([...entries].map((e) => [e, [e]]));
  const queue = [...entries];
  while (queue.length > 0) {
    const fn = queue.shift() as string;
    const chain = reached.get(fn) as string[];
    for (const { callee, line, path } of callees.get(fn) ?? []) {
      if (ROW_FORMING.has(callee)) faults.push(`${path}:${line}: a walk reaches ${callee} through ${[...chain, callee].join(' → ')}`);
      else if (defined.has(callee) && !reached.has(callee)) {
        reached.set(callee, [...chain, callee]);
        queue.push(callee);
      }
    }
  }
  for (const [path, text] of population) {
    if (!path.startsWith('src/core/') || walks.has(path)) continue;
    for (const c of bareCallsIn(path, text)) if (ROW_FORMING.has(c.callee) && !((path === BONE_POSER_MODULE || path.startsWith('src/core/animation/')) && reached.has(c.caller))) formed.push(`${path}:${c.line}: ${c.caller} calls ${c.callee}`);
  }
  return { faults, formed, entries: [...entries].sort() };
}

