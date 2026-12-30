import { dirname, join } from 'node:path';
import ts from 'typescript-api';

/** A source census, not a second ledger: constructor identity and every fixed message fragment are read anew. */
export interface CompileGuideSite {
  file: string;
  line: number;
  start: number;
  codeStart: number | null;
  codeEnd: number | null;
  code: string | null;
  relay: boolean;
  chunks: string[];
  templates: string[];
}
export interface CompileGuideCensus {
  sites: CompileGuideSite[];
  faults: string[];
}

export function compileGuideCensus(files: ReadonlyArray<{ path: string; text: string }>): CompileGuideCensus {
  const trees = files.map(({ path, text }) => ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true));
  const sites: CompileGuideSite[] = [];
  const faults: string[] = [];
  const scopeOf = (node: ts.Node): ts.Node => {
    let at = node.parent;
    while (at.parent && !ts.isFunctionLike(at) && !ts.isSourceFile(at)) at = at.parent;
    return at;
  };
  const walk = (node: ts.Node, visit: (node: ts.Node) => void): void => {
    visit(node);
    ts.forEachChild(node, (child) => walk(child, visit));
  };
  const functionName = (node: ts.Node): string | null => {
    if (ts.isFunctionDeclaration(node)) return node.name?.text ?? null;
    if ((ts.isArrowFunction(node) || ts.isFunctionExpression(node)) && ts.isVariableDeclaration(node.parent) && ts.isIdentifier(node.parent.name)) return node.parent.name.text;
    return null;
  };
  const functions = new Map<string, ts.Node[]>();
  const calls = new Map<string, ts.CallExpression[]>();
  for (const tree of trees) walk(tree, (node) => {
    const name = functionName(node);
    if (name !== null) functions.set(name, [...(functions.get(name) ?? []), node]);
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) calls.set(node.expression.text, [...(calls.get(node.expression.text) ?? []), node]);
  });
  const targets = (name: string, at: ts.Node): ts.Node[] => {
    const own = (functions.get(name) ?? []).filter((fn) => fn.getSourceFile() === at.getSourceFile());
    let lexical = scopeOf(at);
    while (true) {
      const visible = own.filter((fn) => scopeOf(fn) === lexical);
      if (visible.length) return visible;
      if (ts.isSourceFile(lexical)) break;
      lexical = scopeOf(lexical);
    }
    for (const statement of at.getSourceFile().statements) {
      if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier) || !statement.moduleSpecifier.text.startsWith('.')) continue;
      const bindings = statement.importClause?.namedBindings;
      if (!bindings || !ts.isNamedImports(bindings)) continue;
      const imported = bindings.elements.find((e) => e.name.text === name);
      if (imported) {
        const path = join(dirname(at.getSourceFile().fileName), statement.moduleSpecifier.text);
        return (functions.get(imported.propertyName?.text ?? imported.name.text) ?? []).filter((fn) => fn.getSourceFile().fileName === path);
      }
    }
    return [];
  };
  const bindingCache = new Map<ts.Node, Map<string, Array<{ expression: ts.Expression; property?: string }>>>();
  const declarationCache = new Map<ts.Node, Map<string, ts.VariableDeclaration[]>>();
  const assignmentCache = new Map<ts.Node, Map<string, ts.Expression[]>>();
  const declared = (name: string, at: ts.Node): ts.VariableDeclaration[] => {
    let scope: ts.Node = at;
    while (true) {
      const cached = declarationCache.get(scope);
      if (cached !== undefined) {
        const found = cached.get(name) ?? [];
        if (found.length) return found;
        if (ts.isSourceFile(scope)) return [];
        scope = scopeOf(scope);
        continue;
      }
      const all = new Map<string, ts.VariableDeclaration[]>();
      const scan = (node: ts.Node): void => {
        if (node !== scope && ts.isFunctionLike(node)) return;
        if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name)) all.set(node.name.text, [...(all.get(node.name.text) ?? []), node]);
        ts.forEachChild(node, scan);
      };
      scan(scope);
      declarationCache.set(scope, all);
      const found = all.get(name) ?? [];
      if (found.length) return found;
      if (ts.isSourceFile(scope)) return [];
      scope = scopeOf(scope);
    }
  };
  const assignments = (name: string, scope: ts.Node): ts.Expression[] => {
    const cache = assignmentCache.get(scope);
    if (cache !== undefined) return cache.get(name) ?? [];
    const all = new Map<string, ts.Expression[]>();
    const add = (key: string, value: ts.Expression): void => { all.set(key, [...(all.get(key) ?? []), value]); };
    walk(scope, (node) => {
      if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken ) add(node.left.getText(), node.right);
      if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === 'push' ) for (const arg of node.arguments) add(node.expression.expression.getText(), arg);
    });
    assignmentCache.set(scope, all);
    return all.get(name) ?? [];
  };
  // These are runtime values, not prose factories: their string representation is deliberately a hole.
  const valuePrinters = new Set(['String', 'JSON.stringify', 'f32', 'round', 'r6', 'channelHex', 'dottedPath', 'nameDistance', 'stopFigure']);
  const unwrap = (node: ts.Expression): ts.Expression => {
    while (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isSatisfiesExpression(node) || ts.isNonNullExpression(node)) node = node.expression;
    return node;
  };
  const stringUnion = (type: ts.TypeNode | undefined, tree: ts.SourceFile, seen: Set<string> = new Set()): boolean => {
    if (!type) return false;
    if (ts.isLiteralTypeNode(type)) return ts.isStringLiteral(type.literal);
    if (ts.isUnionTypeNode(type)) return type.types.every((part) => stringUnion(part, tree, new Set(seen)));
    if (ts.isTypeReferenceNode(type) && ts.isIdentifier(type.typeName) && !seen.has(type.typeName.text)) {
      const name = type.typeName.text;
      seen.add(name);
      const alias = tree.statements.find((statement) => ts.isTypeAliasDeclaration(statement) && statement.name.text === name);
      return alias !== undefined && ts.isTypeAliasDeclaration(alias) && stringUnion(alias.type, tree, seen);
    }
    return false;
  };
  const enumLookup = (node: ts.Expression): boolean => {
    const lookup = unwrap(node);
    if (!ts.isElementAccessExpression(lookup) || !ts.isIdentifier(lookup.expression)) return false;
    return declared(lookup.expression.text, scopeOf(lookup)).some((decl) => {
      const type = decl.type;
      return type !== undefined && ts.isTypeReferenceNode(type) && type.typeName.getText() === 'Record' && stringUnion(type.typeArguments?.[1], decl.getSourceFile());
    });
  };
  let tracedTemplates = new Set<string>();
  const templateOf = (expression: ts.Expression): string => {
    const node = unwrap(expression);
    if (ts.isStringLiteralLike(node)) return node.text;
    if (ts.isTemplateExpression(node)) return node.head.text + node.templateSpans.map((span) => `<value>${span.literal.text}`).join('');
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) return templateOf(node.left) + templateOf(node.right);
    if (ts.isConditionalExpression(node)) return `{${templateOf(node.whenTrue)} / ${templateOf(node.whenFalse)}}`;
    return '<value>';
  };
  const traceTemplate = (expression: ts.Expression): void => {
    let node: ts.Expression = expression;
    while (ts.isExpression(node.parent) && (ts.isParenthesizedExpression(node.parent) || ts.isTemplateExpression(node.parent) || ts.isConditionalExpression(node.parent) || (ts.isBinaryExpression(node.parent) && node.parent.operatorToken.kind === ts.SyntaxKind.PlusToken))) node = node.parent;
    tracedTemplates.add(templateOf(node));
  };
  const pieces = (expression: ts.Expression, active: Set<string> = new Set(), property?: string): string[] => {
    const node = unwrap(expression);
    const key = `${node.getSourceFile().fileName}:${node.pos}:${node.end}:${node.kind}:${property ?? ''}`;
    if (active.has(key)) return [];
    const next = active;
    next.add(key);
    const run = (e: ts.Expression, p?: string): string[] => pieces(e, next, p);
    if (ts.isStringLiteralLike(node)) { if (property === undefined) traceTemplate(node); return property === undefined ? [node.text] : []; }
    if (ts.isTemplateExpression(node)) { if (property === undefined) traceTemplate(node); return property === undefined ? [node.head.text, ...node.templateSpans.flatMap((span) => [...run(span.expression), span.literal.text])] : []; }
    if (ts.isConditionalExpression(node)) return [...run(node.whenTrue, property), ...run(node.whenFalse, property)];
    if (ts.isBinaryExpression(node)) {
      if ([ts.SyntaxKind.PlusToken, ts.SyntaxKind.QuestionQuestionToken, ts.SyntaxKind.BarBarToken].includes(node.operatorToken.kind)) return [...run(node.left, property), ...run(node.right, property)];
      return [];
    }
    if (ts.isArrayLiteralExpression(node)) return node.elements.flatMap((e) => ts.isSpreadElement(e) ? run(e.expression, property) : run(e, property));
    if (ts.isObjectLiteralExpression(node)) return node.properties.flatMap((p) => {
      if (ts.isPropertyAssignment(p)) return property === undefined || p.name.getText().replace(/^['"]|['"]$/g, '') === property ? run(p.initializer) : run(p.initializer, property);
      if (ts.isShorthandPropertyAssignment(p) && (property === undefined || p.name.text === property)) return run(p.name);
      if (ts.isSpreadAssignment(p)) return run(p.expression, property);
      return [];
    });
    if (ts.isIdentifier(node)) {
      const values = declared(node.text, scopeOf(node));
      if (values.length) return values.flatMap((d) => [...(d.initializer && !(property === undefined && enumLookup(d.initializer)) ? run(d.initializer, property) : []), ...assignments(node.text, scopeOf(d)).flatMap((e) => run(e, property))]);
      const scope = scopeOf(node);
      let bound = bindingCache.get(scope);
      if (bound === undefined) {
        bound = new Map<string, Array<{ expression: ts.Expression; property?: string }>>();
        const add = (name: string, expression: ts.Expression, p?: string): void => { bound!.set(name, [...(bound!.get(name) ?? []), { expression, property: p }]); };
        walk(scope, (decl) => {
          if (ts.isVariableDeclaration(decl) && ts.isObjectBindingPattern(decl.name) && decl.initializer) {
            for (const element of decl.name.elements) if (ts.isIdentifier(element.name)) add(element.name.text, decl.initializer, element.propertyName?.getText() ?? element.name.text);
          }
          if (ts.isForOfStatement(decl) && ts.isVariableDeclarationList(decl.initializer)) for (const d of decl.initializer.declarations) {
            if (ts.isArrayBindingPattern(d.name)) {
              const collection = unwrap(decl.expression);
              if (ts.isArrayLiteralExpression(collection)) d.name.elements.forEach((element, index) => {
                if (!ts.isBindingElement(element) || !ts.isIdentifier(element.name)) return;
                for (const tuple of collection.elements) { const array = unwrap(tuple); if (ts.isArrayLiteralExpression(array) && array.elements[index]) add(element.name.text, array.elements[index]); }
              });
            }
          }
        });
        bindingCache.set(scope, bound);
      }
      const bindings = bound.get(node.text) ?? [];
      if (bindings.length) return bindings.flatMap((binding) => run(binding.expression, binding.property ?? property));
      if (ts.isFunctionDeclaration(scope) || ts.isFunctionExpression(scope) || ts.isArrowFunction(scope)) {
        const index = scope.parameters.findIndex((p) => ts.isIdentifier(p.name) && p.name.text === node.text);
        const name = functionName(scope);
        if (index >= 0 && property === undefined && stringUnion(scope.parameters[index].type, scope.getSourceFile())) return [];
        // File paths, key paths, names and discriminants supplied by callers are data holes.
        // Their authored local declarations were resolved above, so prose cannot hide behind the binding name.
        if (index >= 0 && property === undefined && ['where', 'key', 'path', 'file', 'name', 'kind', 'type'].includes(node.text) && name !== 'truncated') return [];
        if (index >= 0 && name !== null) return [...assignments(node.text, scope).flatMap((e) => run(e, property)), ...(scope.parameters[index].initializer ? run(scope.parameters[index].initializer!, property) : []), ...(calls.get(name) ?? []).filter((call) => ts.isIdentifier(call.expression) && targets(call.expression.text, call).includes(scope)).flatMap((call) => call.arguments[index] ? run(call.arguments[index], property) : [])];
      }
      if (property !== undefined && (ts.isArrowFunction(scope) || ts.isFunctionExpression(scope)) && ts.isCallExpression(scope.parent) && ts.isPropertyAccessExpression(scope.parent.expression)) {
        return run(scope.parent.expression.expression, property);
      }
      if (property !== undefined && targets(node.text, node).length) return targets(node.text, node).flatMap((fn) => outputs(fn, next, property));
      // A variable imported by alias resolves only to that module's exported declaration.
      // Same-named constants in unrelated modules are not evidence for this expression.
      for (const statement of node.getSourceFile().statements) {
        if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier) || !statement.moduleSpecifier.text.startsWith('.')) continue;
        const bindings = statement.importClause?.namedBindings;
        if (!bindings || !ts.isNamedImports(bindings)) continue;
        const imported = bindings.elements.find((element) => element.name.text === node.text);
        if (!imported) continue;
        const path = join(dirname(node.getSourceFile().fileName), statement.moduleSpecifier.text);
        const tree = trees.find((tree) => tree.fileName === path);
        if (!tree) return [];
        const sourceName = imported.propertyName?.text ?? imported.name.text;
        return declared(sourceName, tree).flatMap((decl) => decl.initializer ? run(decl.initializer, property) : []);
      }
      return [];
    }
    if (ts.isPropertyAccessExpression(node)) {
      const name = node.name.text;
      if (['message', 'problem', 'why', 'hint', 'readAs', 'required', 'stated', 'reach', 'noun', 'statesKeyed', 'sentence', 'setupWhy', 'because', 'repair', 'side', 'known', 'spelling', 'expression', 'does', 'lines', 'says'].includes(name) || property !== undefined) {
        if (name === 'message' && ts.isIdentifier(unwrap(node.expression))) {
          let at: ts.Node | undefined = node.parent;
          while (at && !ts.isCatchClause(at)) at = at.parent;
          if (at && ts.isCatchClause(at) && ts.isTryStatement(at.parent)) return upstream(at.parent.tryBlock, next);
        }
        const producers: Record<string, string> = { sentence: 'pageGridSentence', setupWhy: 'deformGeometryOf', statesKeyed: 'physicsRuleFor', because: 'editorNameOrder', repair: 'editorNameOrder' };
        const extra = producers[name] === undefined ? [] : (functions.get(producers[name]) ?? []).flatMap((fn) => outputs(fn, next, ['sentence'].includes(name) ? undefined : (property ?? name)));
        return [...run(node.expression, property ?? name), ...extra];
      }
      return [];
    }
    if (ts.isElementAccessExpression(node)) return run(node.expression, property);
    if (ts.isCallExpression(node)) {
      const callName = node.expression.getText();
      if (valuePrinters.has(callName) || /\.(?:toFixed|toExponential|toString)$/.test(callName)) return [];
      if (ts.isPropertyAccessExpression(node.expression) && ['join', 'map', 'filter', 'sort', 'slice', 'find', 'flatMap'].includes(node.expression.name.text)) {
        return [...run(node.expression.expression, property), ...node.arguments.flatMap((arg) => {
          if (ts.isArrowFunction(arg) || ts.isFunctionExpression(arg)) return outputs(arg, next, property);
          return run(arg, property);
        })];
      }
      if (ts.isIdentifier(node.expression)) return targets(node.expression.text, node).flatMap((fn) => outputs(fn, next, property));
      return [];
    }
    return [];
  };
  const outputs = (fn: ts.Node, active: Set<string>, property?: string): string[] => {
    const result: string[] = [];
    if (ts.isArrowFunction(fn) && !ts.isBlock(fn.body)) result.push(...pieces(fn.body, active, property));
    const scan = (node: ts.Node): void => {
      if (node !== fn && ts.isFunctionLike(node)) return;
      if (ts.isReturnStatement(node) && node.expression) result.push(...pieces(node.expression, active, property));
      ts.forEachChild(node, scan);
    };
    scan(fn);
    return result;
  };
  const upstream = (block: ts.Node, active: Set<string>): string[] => {
    const result: string[] = [];
    const visited = new Set<ts.Node>();
    const scan = (root: ts.Node): void => {
      if (visited.has(root)) return;
      visited.add(root);
      walk(root, (node) => {
        if (ts.isNewExpression(node) && ts.isIdentifier(node.expression) && /Error$/.test(node.expression.text) && node.arguments?.[0]) result.push(...pieces(node.arguments[0], active));
        if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) for (const fn of targets(node.expression.text, node)) scan(fn);
      });
    };
    scan(block);
    return result;
  };
  for (const tree of trees) walk(tree, (node) => {
    if (!ts.isNewExpression(node) || !ts.isIdentifier(node.expression) || !['CompileError', 'NotImplementedError'].includes(node.expression.text)) return;
    const line = tree.getLineAndCharacterOfPosition(node.getStart(tree)).line + 1;
    const second = node.arguments?.[1];
    const literal = second && ts.isStringLiteral(second) && /^CE_[A-Z0-9_]+$/.test(second.text) ? second.text : null;
    const fn = scopeOf(node);
    const relay = second?.getText() === 'err.code' && functionName(fn) === 'withMotionSource' &&
      fn.getText().includes('err instanceof CompileError') && node.arguments?.[0]?.getText() === '`${motionPath}: ${err.message}`' &&
      ts.isThrowStatement(node.parent);
    if (literal === null && !relay) faults.push(`${tree.fileName}:${line} ${node.expression.text} has no literal CE_ code (or verified withMotionSource relay)`);
    tracedTemplates = new Set<string>();
    const chunks = node.arguments?.[0] ? [...new Set(pieces(node.arguments[0]).filter((s) => s !== ''))] : [];
    if (!relay && chunks.length === 0) faults.push(`${tree.fileName}:${line} ${literal ?? '(uncoded)'} has no traceable fixed message text`);
    sites.push({ file: tree.fileName, line, start: node.getStart(tree), codeStart: second?.getStart(tree) ?? null, codeEnd: second?.end ?? null, code: literal, relay, chunks, templates: [...tracedTemplates] });
  });
  return { sites, faults };
}
