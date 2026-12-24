import { ingestFindingCodes } from '../support/guide-readers.ts';
import { floorProbes } from '../support/floor-probes.ts';
import { probeDetail, reportCase } from '../support/report.ts';
import { raisedBy } from '../support/plant-faults.ts';
import { ROOT } from '../support/root.ts';
import { writeProbeRig } from '../support/probe-rig.ts';
import { STATIC_MOTION } from '../support/static-motion.ts';
import { MeshError } from '../../src/mesh.ts';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import ts from 'typescript-api';
import { compile, CompileError } from '../../src/compile.ts';
import { findingLine } from '../../src/ingest.ts';
import { TransformError } from '../../src/transform.ts';
import { DepthError } from '../../src/depth.ts';
import { VOTE_RULES } from '../../src/ballot.ts';
import {
  allRuleRows,
  COMPILE_ERROR_SECTION,
  GUIDE_RULES,
  compileErrorLine,
  failLine,
  GUIDE_FILE,
  GUIDE_RULE_TABLES_ELSEWHERE,
  guideAnswer,
  guidePointer,
  guideSections,
  numberingFaults,
  type GuideRow,
  type GuideSection,
  type GuideTexts,
} from '../../src/guide.ts';
import { NotImplementedError } from '../../src/errors.ts';
import { ASSERTION_NAMES } from '../../src/validate.ts';
import { MODEL_PARSE_KIND } from '../../src/assertions/model/parse.ts';
import { MAX_STALLS, STALL_WAIT_CAP_MS, StdoutWriteError, writeWhole, type WriteWholePlants } from '../../src/cli/write_whole.ts';

// ---------------------------------------------------------------------------
// guide — the row a failure line names, one ledger, one pointer (issue #1397)
// ---------------------------------------------------------------------------

/** A source census, not a second ledger: constructor identity and every fixed message fragment are read anew. */
interface CompileGuideSite {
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
interface CompileGuideCensus {
  sites: CompileGuideSite[];
  faults: string[];
}

function compileGuideCensus(files: ReadonlyArray<{ path: string; text: string }>): CompileGuideCensus {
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

/** Pipe cells, preserving escaped pipe characters inside message text. */
function compileGuideCells(line: string): string[] {
  return line.split(/(?<!\\)\|/).slice(1, -1).map((cell) => cell.trim());
}
function compileGuideReadable(text: string): string {
  return text.replace(/\\([|`\\])/g, '$1')
    .replace(/&#(x[0-9a-f]+|[0-9]+);/gi, (_, value: string) => String.fromCodePoint(value[0].toLowerCase() === 'x' ? parseInt(value.slice(1), 16) : parseInt(value, 10)))
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&')
    .replace(/<br\s*\/?\s*>/g, '\n');
}
function compileMessageFaults(census: CompileGuideCensus, rows: readonly GuideRow[]): string[] {
  const faults = [...census.faults];
  for (const site of census.sites) {
    if (site.code === null) continue;
    const row = rows.find((row) => row.rule === site.code);
    if (row === undefined) continue; // The equality gate owns a missing row, by code.
    const cells = compileGuideCells(row.text);
    const text = compileGuideReadable(cells[1] ?? '');
    for (const chunk of site.chunks) if (!text.includes(chunk)) faults.push(`${site.file}:${site.line} ${site.code}: guide message cell ${row.file}:${row.line} omits fixed message text ${JSON.stringify(chunk)}`);
  }
  return faults;
}

function compileSliceBytes(text: string, address: string): number | null {
  const answer = guideAnswer(`§${address}`, { guide: text, elsewhere: {} });
  return answer.ok ? new TextEncoder().encode(answer.lines.map((line) => `${line}\n`).join('')).length : null;
}
function compileSliceFaults(text: string): string[] {
  const sections = guideSections(text);
  const slices = sections.filter((s) => s.address === '5.1' || (s.address.startsWith('5.1.') && s.heading.level === 4));
  const faults = slices.some((s) => s.heading.level === 4) ? [] : ['§5.1 has no addressable #### slices'];
  if (!slices.some((s) => s.address === '5.1')) faults.push('§5.1: guide has no compile-error parent section');
  for (const slice of slices) {
    const bytes = compileSliceBytes(text, slice.address);
    if (bytes === null) faults.push(`§${slice.address}: guide refuses its counted slice`);
    else if (bytes > 30000) faults.push(`§${slice.address}: ${bytes} printed UTF-8 bytes exceeds 30000`);
  }
  return faults;
}

/** Read the answer against the ledger's byte spans, independently of the answer's line slicing (issue #1447). */
function guideSectionOutputFaults(text: string, address: string, output: string, all = false): string[] {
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
function emittableRules(ingestSource: string, compileSites: readonly CompileGuideSite[] = []): Map<string, string> {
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
function guideTextsAt(root: string): GuideTexts {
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
function guideRowFaults(rules: ReadonlyMap<string, string>, rows: readonly GuideRow[]): string[] {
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
function guideAnchorFaults(rows: readonly GuideRow[]): string[] {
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

/**
 * Every place a module prints a coded failure line by hand rather than through
 * the one writer — a template that opens `  FAIL  ${…`, or an ingest gutter
 * padded into a line — outside `src/guide.ts` and `findingLine`. Named by file
 * and line. A reader of the lines (`startsWith('  FAIL  ')`) writes nothing and
 * is not one.
 */
function pointerBypasses(files: ReadonlyArray<{ path: string; text: string }>): string[] {
  const faults: string[] = [];
  for (const { path, text } of files) {
    if (path === 'src/guide.ts') continue;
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
function tsFilesUnder(root: string, dir: string): string[] {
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

function runGuideSuite(): number {
  console.log('\n── the guide: one ledger, the row a line names, and the pointer to it (issue #1397) ──');
  let bad = 0;
  const say = (name: string, ok: boolean, detail: string, why: string): void => {
    bad += reportCase(name, ok, detail, why);
  };
  const root = ROOT;
  const texts = guideTextsAt(root);
  const rows = allRuleRows(texts);
  const compileSources = tsFilesUnder(root, 'src').map((path) => ({ path, text: readFileSync(join(root, path), 'utf8') }));
  const compileCensus = compileGuideCensus(compileSources);
  const rules = emittableRules(readFileSync(join(root, 'src/ingest.ts'), 'utf8'), compileCensus.sites);
  console.log(`COMPILE_SOURCE_CODES ${JSON.stringify([...new Set(compileCensus.sites.flatMap((site) => site.code === null ? [] : [site.code]))].sort())}`);
  console.log(`COMPILE_GUIDE_ROWS ${JSON.stringify(rows.filter((row) => row.rule.startsWith('CE_')).map((row) => row.rule).sort())}`);
  console.log(`COMPILE_SOURCE_SITES ${compileCensus.sites.length}, coded ${compileCensus.sites.filter((site) => site.code !== null).length}, relayed ${compileCensus.sites.filter((site) => site.relay).length}`);
  const caught = (what: string, raised: readonly string[], name: string, cases: string[], probes: string[]): void => {
    const hit = raised.find((fault) => fault.includes(name));
    if (hit === undefined) probes.push(`"${what}" (${name}) was planted and ` + 'not ' + `caught: it raised [${raised.join('; ')}]`);
    else cases.push(`${what} -> ${hit}`);
  };

  // GD01 — the gate: every rule the source can emit has exactly one row, and no row names a rule it cannot.
  {
    const live = guideRowFaults(rules, rows);
    const probes = [
      ...live,
      ...floorProbes(
        [
          [rules.size, ASSERTION_NAMES.length + VOTE_RULES.length + 20, `${rules.size} rule(s) were read off the source`],
          [rows.length, rules.size, `${rows.length} rule row(s) were read off the guide and ${GUIDE_RULE_TABLES_ELSEWHERE.map((t) => t.file).join(', ')}`],
          [rows.filter((row) => row.file !== GUIDE_FILE).length, 20, `${rows.filter((row) => row.file !== GUIDE_FILE).length} row(s) were read off the finding-code table`],
        ],
        'so a reader matched less than the tables hold, and two lists that agree about nothing agree',
      ),
    ];
    const cases: string[] = [];
    const first = rows.find((row) => row.file === GUIDE_FILE);
    const vote = rows.find((row) => row.rule === VOTE_RULES[0]);
    if (first === undefined || vote === undefined) probes.push('the guide has no assertion row or no vote row to plant on, so no plant was made');
    else {
      const removed = texts.guide.split('\n').filter((_, k) => k + 1 !== first.line).join('\n');
      caught('a row removed', raisedBy(guideRowFaults(rules, allRuleRows({ ...texts, guide: removed })), { was: live }), first.rule, cases, probes);
      const PHANTOM = 'A99_PHANTOM_PLANTED_BY_GD01';
      const phantom = texts.guide.replace(first.text, () => `${first.text}\n${first.text.replaceAll(first.rule, PHANTOM)}`);
      caught('a phantom row added', raisedBy(guideRowFaults(rules, allRuleRows({ ...texts, guide: phantom })), { was: live }), PHANTOM, cases, probes);
      const doubled = texts.guide.replace(first.text, () => `${first.text}\n${vote.text}`);
      caught('a second row for a rule that has one', raisedBy(guideRowFaults(rules, allRuleRows({ ...texts, guide: doubled })), { was: live }), vote.rule, cases, probes);
    }
    const held = probes.length === 0;
    const where = [...new Set(rows.map((row) => row.file))].map((file) => `${rows.filter((row) => row.file === file).length} in ${file}`).join(', ');
    say(
      'GD01_EVERY_RULE_A_LINE_CAN_NAME_HAS_EXACTLY_ONE_ROW_AND_EVERY_ROW_NAMES_ONE',
      held,
      probeDetail(
        held,
        probes,
        `${rules.size} rule(s) a line can name — ${ASSERTION_NAMES.length} assertion(s), ${Object.keys(MODEL_PARSE_KIND).length} model-side parse rule(s), ` +
          `${VOTE_RULES.length} vote refusal(s), ${GUIDE_RULES.length} guide refusal(s), ` +
          `${ingestFindingCodes(readFileSync(join(root, 'src/ingest.ts'), 'utf8')).codes.size} ingest finding code(s), ${new Set(compileCensus.sites.flatMap((site) => site.code === null ? [] : [site.code])).size} compile refusal code(s) — ` +
          `each with exactly one of the ${rows.length} rule row(s) (${where}); over ${cases.length} plant(s): ${cases.join('; ')}`,
        (count) => `${count} way(s) the rule rows and the rules disagree:`,
      ),
      'issue #1397: the guide is the only map from a named failure to the file that has to change, and the pointer on every line is a promise that a row is there — the seven vote refusals had none, and two assertions had two',
    );
  }

  // GD02 — one writer: no module writes a coded failure line except through `failLine` / `findingLine`.
  {
    const sources = [...tsFilesUnder(root, 'src'), 'cli.ts', 'cli_core.ts'].map((path) => ({ path, text: readFileSync(join(root, path), 'utf8') }));
    const live = pointerBypasses(sources);
    const callers = (name: string): number =>
      sources.reduce((n, { path, text }) => n + (path === 'src/guide.ts' ? 0 : [...text.matchAll(new RegExp(`(?<!function )\\b${name}\\(`, 'g'))].length), 0);
    const probes = [
      ...live,
      ...floorProbes(
        [
          [sources.length, 50, `${sources.length} module(s) were read`],
          [callers('failLine'), 2, `${callers('failLine')} call(s) of failLine — the gate's report and vote --record`],
          [callers('findingLine'), 2, `${callers('findingLine')} call(s) of findingLine — ingest and repack`],
          [callers('compileErrorLine'), 1, `${callers('compileErrorLine')} call(s) of compileErrorLine — the CLI's refusal chain`],
        ],
        'so the scan did not read the modules that print these lines',
      ),
    ];
    const cases: string[] = [];
    const plantOn = (path: string, line: string, mark: string): void => {
      const planted = sources.map((s) => (s.path === path ? { path, text: `${s.text}\n${line}\n` } : s));
      const at = `${path}:${sources.find((s) => s.path === path)!.text.split('\n').length + 1}`;
      caught(mark, raisedBy(pointerBypasses(planted), { was: live }), at, cases, probes);
    };
    plantOn('src/cli/spine_commands.ts', "console.error(`  FAIL  ${'V00'}: planted`);", 'a FAIL line written by hand');
    plantOn('src/cli/core_commands.ts', 'console.error(`rigc compile error: ${String(1)}`);', 'a compile error line written by hand');
    plantOn('src/cli/repack.ts', "lines.push(`  ${INGEST_GUTTERS.blocker.padEnd(5)} X`); const y = INGEST_GUTTERS['blocker'].padEnd(5);", 'a finding line written by hand');
    const held = probes.length === 0;
    say(
      'GD02_EVERY_LINE_THAT_NAMES_A_RULE_IS_WRITTEN_BY_THE_ONE_POINTER_WRITER',
      held,
      probeDetail(
        held,
        probes,
        `${sources.length} module(s) under src/ and the two entries: no FAIL line, finding line or compile error line written by hand; failLine called ${callers('failLine')} time(s), ` +
          `findingLine ${callers('findingLine')}, compileErrorLine ${callers('compileErrorLine')}; over ${cases.length} plant(s): ${cases.join('; ')}`,
        (count) => `${count} line writer(s) that bypass the pointer:`,
      ),
      'issue #1397: "one function writes it" is what makes every line carry the same pointer; a second writer is a line without one',
    );
  }

  // GD03 — the pointer is the shared form, and every rule it can name resolves through `guide` to one row.
  {
    const probes: string[] = [];
    const FORM = ' (see rigc guide A20_MESH_WEIGHTS_COHERENT)';
    if (guidePointer('A20_MESH_WEIGHTS_COHERENT') !== FORM) probes.push(`the pointer reads ${JSON.stringify(guidePointer('A20_MESH_WEIGHTS_COHERENT'))}, where the shared form is ${JSON.stringify(FORM)}`);
    const fail = failLine('A20_MESH_WEIGHTS_COHERENT', 'mesh "x" vertex 12 weights sum to 0.9000');
    if (fail !== `  FAIL  A20_MESH_WEIGHTS_COHERENT: mesh "x" vertex 12 weights sum to 0.9000${FORM}`) probes.push(`a FAIL line reads ${JSON.stringify(fail)}`);
    const finding = findingLine({ code: 'DURATION', where: 'animation "idle"', detail: 'planted', kind: 'judgement' });
    if (finding !== '  JUDGE DURATION: animation "idle" — planted (see rigc guide DURATION)') probes.push(`a finding line reads ${JSON.stringify(finding)}`);
    const compiled = compileErrorLine('rig.json: a rig spec needs a "name"');
    if (compiled !== 'rigc compile error: rig.json: a rig spec needs a "name" (see rigc guide §5.1)') probes.push(`a compile error line reads ${JSON.stringify(compiled)}`);
    const codedCompile = compileErrorLine('rig.json: a rig spec needs a "name"', 'CE_RIG_NAME_REQUIRED');
    if (codedCompile !== 'rigc compile error: rig.json: a rig spec needs a "name" (see rigc guide CE_RIG_NAME_REQUIRED)') probes.push(`coded compile error line reads ${JSON.stringify(codedCompile)}`);
    const section = guideAnswer(COMPILE_ERROR_SECTION, texts);
    if (!section.ok) probes.push(`the section a compile error points at, ${COMPILE_ERROR_SECTION}, is refused: ${section.rule}: ${section.detail}`);
    // Every rule, and one member of each family, through the command's own reader.
    const asked = [...rules.keys()].map((rule) => (rule.includes('<') ? rule.replace(/<[A-Z]+>/g, 'POINT') : rule));
    let resolved = 0;
    for (const rule of asked) {
      const answer = guideAnswer(rule, texts);
      if (!answer.ok) probes.push(`${rule}: guide refuses it — ${answer.rule}: ${answer.detail}`);
      else resolved++;
    }
    const cases: string[] = [];
    const first = rows.find((row) => row.file === GUIDE_FILE);
    if (first !== undefined) {
      const removed = { ...texts, guide: texts.guide.split('\n').filter((_, k) => k + 1 !== first.line).join('\n') };
      const answer = guideAnswer(first.rule, removed);
      if (answer.ok) probes.push(`with ${first.rule}'s row removed, guide still answered it — the pointer would lead nowhere and say nothing`);
      else cases.push(`${first.rule}'s row removed -> refused by ${answer.rule}: ${answer.detail.slice(0, 120)}…`);
    }
    const held = probes.length === 0 && resolved === asked.length;
    say(
      'GD03_THE_POINTER_IS_THE_SHARED_FORM_AND_EVERY_RULE_IT_CAN_NAME_RESOLVES',
      held,
      probeDetail(
        held,
        probes,
        `the pointer is ${JSON.stringify(FORM)} for A20, on a FAIL line and on a finding line alike, and a compile error's ends ` +
          `" (see rigc guide ${COMPILE_ERROR_SECTION})", which guide prints; ${resolved} of ${asked.length} rule(s) ` +
          `(a family asked as its POINT member) answered by guide over the shipped texts; ${cases.join('; ')}`,
        (count) => `${count} way(s) the pointer is not the form, or leads nowhere:`,
      ),
      'issue #1397 and rig-c/parts#343: the form is shared with rig-parts word for word — "that text, that spacing, nothing else" — and a pointer that resolves to no row is a line that lies',
    );
  }

  // GD04 — the numbers the guide writes on its ### and #### headings are the positions §<n>.<m> and §<n>.<m>.<k> count.
  {
    const live = numberingFaults(texts.guide);
    const sections = guideSections(texts.guide);
    const subs = sections.filter((s) => s.heading.level === 3);
    const subsubs = sections.filter((s) => s.heading.level === 4);
    const numbered = (list: readonly GuideSection[]): number => list.filter((s) => /^\d/.test(s.heading.title)).length;
    const probes = [
      ...live,
      ...floorProbes(
        [
          [subs.length, 40, `${subs.length} ### heading(s) were counted`],
          [subsubs.length, 10, `${subsubs.length} #### heading(s) were counted`],
        ],
        'so the heading reader matched less than the guide holds',
      ),
    ];
    const cases: string[] = [];
    const lines = texts.guide.split('\n');
    const at = (address: string): GuideSection | undefined => sections.find((s) => s.address === address);
    const swap = (a: GuideSection, b: GuideSection, level: string): string =>
      lines
        .map((line, k) =>
          k + 1 === a.heading.line
            ? line.replace(`${level} ${a.address} `, `${level} ${b.address} `)
            : k + 1 === b.heading.line
              ? line.replace(`${level} ${b.address} `, `${level} ${a.address} `)
              : line,
        )
        .join('\n');
    const five2 = at('5.2');
    const five3 = at('5.3');
    const eleven1 = at('4.11.1');
    const eleven2 = at('4.11.2');
    const lettered = lines.findIndex((line) => /^##### 10\.6b /.test(line));
    if (five2 === undefined || five3 === undefined || eleven1 === undefined || eleven2 === undefined || lettered < 0) {
      probes.push('the guide has no §5.2/§5.3, no §4.11.1/§4.11.2 or no ##### 10.6b to plant on, so no plant was made');
    } else {
      caught('§5.2 and §5.3 written in each other\'s place', raisedBy(numberingFaults(swap(five2, five3, '###')), { was: live }), `${GUIDE_FILE}:${five2.heading.line} "### 5.3 `, cases, probes);
      caught('§4.11.1 and §4.11.2 written in each other\'s place', raisedBy(numberingFaults(swap(eleven1, eleven2, '####')), { was: live }), `${GUIDE_FILE}:${eleven1.heading.line} "#### 4.11.2 `, cases, probes);
      const raised = lines.map((line, k) => (k === lettered ? line.slice(1) : line));
      caught('a lettered heading raised back to ####', raisedBy(numberingFaults(raised.join('\n')), { was: live }), `${GUIDE_FILE}:${lettered + 1} "#### 10.6b `, cases, probes);
    }
    const held = probes.length === 0;
    say(
      'GD04_EVERY_NUMBERED_HEADING_SITS_WHERE_GUIDE_COUNTS_IT',
      held,
      probeDetail(
        held,
        probes,
        `${subs.length} ### heading(s) (${numbered(subs)} numbered) and ${subsubs.length} #### heading(s) (${numbered(subsubs)} numbered) under ` +
          `${sections.filter((s) => s.heading.level === 2).length} numbered chapter(s), each number the one §<n>.<m> or §<n>.<m>.<k> counts it at; ` +
          `over ${cases.length} plant(s): ${cases.join('; ')}`,
        (count) => `${count} heading(s) whose written number is not where guide counts them:`,
      ),
      'HQ\'s rulings on rig-c/parts#343: §<n>.<m> is the m-th ### under ## <n>. and §<n>.<m>.<k> the k-th #### under that, counted when it is read — so a number written on a heading has to be that count, or `rigc guide §4.6` prints a heading that says 4.5.1',
    );
  }

  // GD05 — the web anchor at the start of every rule row's first cell, the rule name verbatim.
  {
    const live = guideAnchorFaults(rows);
    const probes = [...live];
    const cases: string[] = [];
    const first = rows.find((row) => row.file === GUIDE_FILE);
    const id = first?.anchor ?? null;
    if (first === undefined || id === null) probes.push('the guide has no anchored row to plant on, so no plant was made');
    else {
      const bare = texts.guide.replace(first.text, () => first.text.replace(`<a id="${id}"></a>`, ''));
      caught('an anchor taken off', raisedBy(guideAnchorFaults(allRuleRows({ ...texts, guide: bare })), { was: live }), `${first.rule}: ${GUIDE_FILE}:${first.line} has no`, cases, probes);
      const wrong = texts.guide.replace(first.text, () => first.text.replace(`<a id="${id}"></a>`, `<a id="${id.toLowerCase()}"></a>`));
      caught('an anchor not spelled as its rule', raisedBy(guideAnchorFaults(allRuleRows({ ...texts, guide: wrong })), { was: live }), `${first.rule}: ${GUIDE_FILE}:${first.line} opens with`, cases, probes);
    }
    const held = probes.length === 0;
    say(
      'GD05_EVERY_RULE_ROW_OPENS_WITH_ITS_OWN_ANCHOR',
      held,
      probeDetail(
        held,
        probes,
        `${rows.length} rule row(s), each opening with <a id="<RULE>"></a> for its own rule, no id used twice in one file; over ${cases.length} plant(s): ${cases.join('; ')}`,
        (count) => `${count} row(s) a link cannot land on:`,
      ),
      'issue #1397 change 4: a link to AUTHORING.md#<RULE> on github.com lands on the row only if the row carries the id',
    );
  }

  // GD06 — the command, as an agent runs it, on each kind of name and through both entries.
  {
    const probes: string[] = [];
    const cases: string[] = [];
    const run = (entry: string, args: string[]): { status: number | null; stdout: string; stderr: string } => {
      const r = spawnSync(process.execPath, [entry, 'guide', ...args], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
      return { status: r.status, stdout: r.stdout, stderr: r.stderr };
    };
    const rowText = (rule: string): string => rows.find((row) => row.rule === rule)?.text ?? `(no row for ${rule})`;
    const ingestRule = [...rules.keys()].find((rule) => rows.some((row) => row.rule === rule && row.file !== GUIDE_FILE)) ?? '';
    const sectionOutput = (address: string, all = false) => (out: string): string | null => {
      const faults = guideSectionOutputFaults(texts.guide, address, out, all);
      return faults.length === 0 ? null : faults.join('; ');
    };
    const expectations: Array<{ what: string; args: string[]; status: number; out: (stdout: string, stderr: string) => string | null }> = [
      { what: 'a compile code', args: ['CE_RIG_NAME_REQUIRED'], status: 0, out: (o) => (o.startsWith(`${GUIDE_FILE} §5.1.`) && o.includes(rowText('CE_RIG_NAME_REQUIRED')) ? null : 'not its one compile row under its positional slice') },
      { what: 'an unknown compile code', args: ['CE_RIG_NAME_REQUIRE'], status: 1, out: (o, e) => (o === '' && e.startsWith('FAIL  GUIDE_RULE_KNOWN:') && e.includes('the nearest: CE_RIG_NAME_REQUIRED, ') && e.endsWith(' (see rigc guide GUIDE_RULE_KNOWN)\n') ? null : 'not the unknown-code refusal with real nearest names') },
      { what: 'an assertion', args: ['A20_MESH_WEIGHTS_COHERENT'], status: 0, out: (o) => (o.startsWith(`${GUIDE_FILE} §5.2, line `) && o.includes(rowText('A20_MESH_WEIGHTS_COHERENT')) ? null : 'not its §5.2 row under the file and section') },
      { what: 'a vote refusal', args: [VOTE_RULES[0]], status: 0, out: (o) => (o.includes(rowText(VOTE_RULES[0])) ? null : 'not its row') },
      { what: 'an ingest finding code', args: [ingestRule], status: 0, out: (o) => (o.startsWith('docs/INGEST.md, line ') && o.includes(rowText(ingestRule)) ? null : 'not its row from docs/INGEST.md, naming that file') },
      { what: 'a family member', args: ['ATTACHMENT_POINT'], status: 0, out: (o) => (o.includes('the row for the family ATTACHMENT_<TYPE>') ? null : 'not the family row, said as one') },
      { what: 'a section', args: ['§5'], status: 0, out: sectionOutput('5') },
      { what: 'a ### listing its ####', args: ['§4.5'], status: 0, out: sectionOutput('4.5') },
      { what: 'the compile parent index within the byte cap', args: ['§5.1'], status: 0, out: (o) => new TextEncoder().encode(o).length > 30000 ? '§5.1 printed more than 30000 UTF-8 bytes' : sectionOutput('5.1')(o) },
      { what: 'all compile groups', args: ['§5.1', '--all'], status: 0, out: sectionOutput('5.1', true) },
      { what: '--all before the section', args: ['--all', '§5.1'], status: 0, out: sectionOutput('5.1', true) },
      { what: 'all chapter subsections', args: ['§5', '--all'], status: 0, out: sectionOutput('5', true) },
      { what: 'all #### bodies', args: ['§4.5', '--all'], status: 0, out: sectionOutput('4.5', true) },
      { what: 'a compile leaf', args: ['§5.1.1'], status: 0, out: sectionOutput('5.1.1') },
      { what: 'a compile leaf with --all', args: ['§5.1.1', '--all'], status: 0, out: sectionOutput('5.1.1', true) },
      { what: '--all with a rule', args: ['CE_RIG_NAME_REQUIRED', '--all'], status: 2, out: (o, e) => o === '' && e.startsWith('rigc: guide --all takes a §section,') && e.includes('omit --all to read its row') ? null : 'not the section-only --all usage refusal' },
      { what: 'an unknown guide flag', args: ['§5.1', '--al'], status: 2, out: (o, e) => o === '' && e.includes('--al') ? null : 'not a usage refusal naming --al' },
      { what: 'a ####', args: ['§4.5.1'], status: 0, out: (o) => (/^docs\/AUTHORING\.md §4\.5\.1 "4\.5\.1 [^"]*", lines /.test(o) && o.includes('\n#### 4.5.1 ') && !o.includes('\n#### 4.5.2 ') ? null : 'not §4.5.1 alone') },
      { what: 'a subsection', args: ['§5.2'], status: 0, out: (o) => (o.includes('\n### 5.2 Assertions') && !o.includes('\n### 5.3 ') ? null : 'not §5.2 alone') },
      {
        what: 'an unknown rule',
        args: ['A20_MESH_WEIGHT_COHERENT'],
        status: 1,
        out: (o, e) =>
          o === '' && /^FAIL {2}GUIDE_RULE_KNOWN: "A20_MESH_WEIGHT_COHERENT" — no row in docs\/AUTHORING\.md or docs\/INGEST\.md names it; the nearest: A20_MESH_WEIGHTS_COHERENT, [A-Z0-9_]+, [A-Z0-9_]+ \(see rigc guide GUIDE_RULE_KNOWN\)\n$/.test(e)
            ? null
            : 'not the GUIDE_RULE_KNOWN refusal with the three nearest real names, the right one first',
      },
      {
        what: 'an unknown section',
        args: ['§5.9'],
        status: 1,
        out: (o, e) =>
          o === '' && /^FAIL {2}GUIDE_SECTION_KNOWN: "§5\.9" — no such section; the deepest that exists is §5 "5\. Reading a failure", whose sections are: §5\.1, §5\.2, (§5\.\d, )*§5\.\d \(see rigc guide GUIDE_SECTION_KNOWN\)\n$/.test(e)
            ? null
            : 'not the GUIDE_SECTION_KNOWN refusal naming §5 and its sections',
      },
    ];
    for (const entry of ['cli.ts', 'cli_core.ts']) {
      for (const want of expectations) {
        const r = run(entry, want.args);
        const wrong = r.status !== want.status ? `exit ${String(r.status)}, not ${want.status}` : want.out(r.stdout, r.stderr);
        if (wrong !== null) probes.push(`${entry} guide ${want.args.join(' ')} (${want.what}): ${wrong} — ${JSON.stringify((r.stdout || r.stderr).slice(0, 200))}`);
        else if (entry === 'cli.ts') cases.push(`${want.what} -> exit ${want.status}`);
      }
    }
    const held = probes.length === 0;
    say(
      'GD06_GUIDE_ANSWERS_EVERY_KIND_OF_NAME_FROM_THE_SHIPPED_FILES_ON_BOTH_ENTRIES',
      held,
      probeDetail(
        held,
        probes,
        `rigc guide through cli.ts and cli_core.ts: ${cases.join('; ')}`,
        (count) => `${count} answer(s) that are not the shared form:`,
      ),
      'issue #1397 changes 1, 2 and 7, and the form on rig-c/parts#343: a rule\'s row under its heading, a section, the file a finding code is read from, and a refusal by name with the nearest real names, exit 1',
    );
  }

  // GD07 — every shipped skill says, before its first section, that a failure line ends with the command to run first.
  {
    const skills = readdirSync(join(root, 'skills'), { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && existsSync(join(root, 'skills', entry.name, 'SKILL.md')))
      .map((entry) => `skills/${entry.name}/SKILL.md`)
      .sort();
    const missing = (text: string): boolean => {
      const body = text.split('\n## ')[0];
      return !body.includes('(see rigc guide <RULE>)') || !body.includes('Run that command first') || !body.includes('CE_') || !body.includes('§5.1.<k>') || !body.includes('30,000') || !body.includes('subsection index') || !body.includes('--all') || !body.includes('A leaf prints its full text either way');
    };
    const probes = [
      ...skills.filter((path) => missing(readFileSync(join(root, path), 'utf8'))).map((path) => `${path} does not say, before its first ## section, that a failure line ends with \`(see rigc guide <RULE>)\` and to run that command first`),
      ...floorProbes([[skills.length, 1, `${skills.length} shipped skill(s) were read`]], 'so the skills/ directory was not read'),
    ];
    const cases: string[] = [];
    if (skills.length > 0) {
      const text = readFileSync(join(root, skills[0]), 'utf8');
      if (missing(text.replace('Run that command first', 'Run it'))) cases.push(`${skills[0]} with the instruction reworded -> faulted`);
      else probes.push(`${skills[0]} with the instruction reworded was ` + 'not ' + 'caught');
      if (missing(text.replaceAll('--all', '--everything'))) cases.push(`${skills[0]} with --all reworded -> faulted`);
      else probes.push(`${skills[0]} with --all reworded was ` + 'not ' + 'caught');
    }
    const held = probes.length === 0;
    say(
      'GD07_EVERY_SHIPPED_SKILL_SAYS_TO_RUN_THE_POINTER_FIRST_BEFORE_ITS_FIRST_SECTION',
      held,
      probeDetail(held, probes, `${skills.length} skill(s) (${skills.join(', ')}) each say it before their first section; ${cases.join('; ')}`, (count) => `${count} skill(s) that do not:`),
      'issue #1397 change 6: an agent loads a skill before it meets its first failure, and the skill is where it learns that the line carries the command',
    );
  }

  // GD08 — every site carries a literal code; only the source-checked motion relay may inherit one.
  {
    const probes = [...compileCensus.faults];
    const cases: string[] = [];
    const first = compileCensus.sites.find((site) => site.code !== null && site.codeStart !== null && site.codeEnd !== null);
    if (first === undefined) probes.push('no coded constructor to plant on');
    else {
      const source = compileSources.find((s) => s.path === first.file)!;
      const bare = source.text.slice(0, first.codeStart!) + 'undefined' + source.text.slice(first.codeEnd!);
      const planted = compileGuideCensus(compileSources.map((s) => s.path === source.path ? { ...s, text: bare } : s));
      caught('constructor code removed', planted.faults, `${first.file}:${first.line}`, cases, probes);
      const row = rows.find((row) => row.rule === first.code);
      if (row === undefined) probes.push(`${first.code} has no row to plant on`);
      else {
        caught('compile row removed', guideRowFaults(rules, rows.filter((r) => r !== row)), first.code!, cases, probes);
        const phantom = { ...row, rule: 'CE_PHANTOM_PLANTED_BY_GD08' };
        caught('unemittable compile row added', guideRowFaults(rules, [...rows, phantom]), phantom.rule, cases, probes);
        caught('compile row duplicated', guideRowFaults(rules, [...rows, row]), first.code!, cases, probes);
      }
    }
    say('GD08_EVERY_COMPILE_CONSTRUCTOR_NAMES_ITS_ONE_EMITTABLE_CODE', probes.length === 0,
      probeDetail(probes.length === 0, probes, `${compileCensus.sites.length} source sites, ${compileCensus.sites.filter((site) => site.relay).length} verified relay; ${cases.join('; ')}`),
      'issue #1399: constructor coverage is source-derived; a missing code names file:line, missing/phantom/double rows name the code');
  }

  // GD09 — literal chunks are read from expressions and their prose-producing helpers, never from a mirror table.
  {
    const live = compileMessageFaults(compileCensus, rows);
    const probes = [...live];
    const cases: string[] = [];
    const first = compileCensus.sites.find((site) => site.code !== null && site.chunks.some((chunk) => /[A-Za-z]/.test(chunk)));
    if (first === undefined) probes.push('no fixed-message source site to plant on');
    else {
      const source = compileSources.find((s) => s.path === first.file)!;
      const tree = ts.createSourceFile(source.path, source.text, ts.ScriptTarget.Latest, true);
      let ctor: ts.NewExpression | undefined;
      const find = (node: ts.Node): void => { if (ts.isNewExpression(node) && node.getStart(tree) === first.start) ctor = node; ts.forEachChild(node, find); };
      find(tree);
      const expression = ctor?.arguments?.[0];
      if (expression === undefined) probes.push(`${first.code}: constructor expression disappeared`);
      else {
        const changed = source.text.slice(0, expression.getStart(tree)) + `('GD09_PLANTED_SOURCE_TEXT ' + (${expression.getText(tree)}))` + source.text.slice(expression.end);
        const census = compileGuideCensus(compileSources.map((s) => s.path === source.path ? { ...s, text: changed } : s));
        caught('fixed source text changed', compileMessageFaults(census, rows), `${first.code}:`, cases, probes);
      }
      const chunk = first.chunks.find((chunk) => /[A-Za-z]/.test(chunk))!;
      const altered = rows.map((row) => row.rule === first.code ? { ...row, text: row.text.replaceAll(chunk, 'GD09_PLANTED_ROW_TEXT') } : row);
      caught('fixed row text changed', compileMessageFaults(compileCensus, altered), `${first.code}:`, cases, probes);
    }
    // A new phrase in the shared motion hint is visible only after traversing its callers.
    const motion = compileSources.find((s) => s.path === 'src/motion.ts');
    if (motion === undefined) probes.push('src/motion.ts absent for helper plant');
    else {
      const changed = motion.text.replace('a named easing is FOUR finite numbers', 'GD09_PLANTED_HELPER_TEXT a named easing is FOUR finite numbers');
      if (changed === motion.text) probes.push('the motion hint to plant on was not found');
      else caught('helper hint changed upstream of refuse', compileMessageFaults(compileGuideCensus(compileSources.map((s) => s === motion ? { ...s, text: changed } : s)), rows), 'CE_MOTION_FIELD_SHAPE:', cases, probes);
    }
    if (first?.code !== null && first !== undefined) {
      const code = first.code;
      const local = { path: 'src/gd-local-prose.ts', text: `import { CompileError } from './errors.ts'; function refusal() { const name = 'GD09_LOCAL_PROSE'; throw new CompileError('prefix ' + name, '${code}'); }` };
      caught('authored local prose behind a data-shaped binding name', compileMessageFaults(compileGuideCensus([...compileSources, local]), rows), 'GD09_LOCAL_PROSE', cases, probes);
      const provider = { path: 'src/gd-imported-prose.ts', text: "export const OWN_PROSE = 'GD09_IMPORTED_ALIAS_PROSE';" };
      const alias = { path: 'src/gd-alias-prose.ts', text: `import { CompileError } from './errors.ts'; import { OWN_PROSE as hint } from './gd-imported-prose.ts'; throw new CompileError('prefix ' + hint, '${code}');` };
      caught('prose imported by alias from its actual module', compileMessageFaults(compileGuideCensus([...compileSources, provider, alias]), rows), 'GD09_IMPORTED_ALIAS_PROSE', cases, probes);
      const row = rows.find((row) => row.rule === code);
      if (row) {
        const cells = compileGuideCells(row.text);
        const moved = { ...row, text: `| ${cells[0]} | unrelated replacement | ${cells[2]}<br>${cells[1]} |` };
        caught('message text moved entirely into the remedy', compileMessageFaults(compileCensus, rows.map((candidate) => candidate === row ? moved : candidate)), `${code}:`, cases, probes);
      }
    }
    if (first?.code !== null && first !== undefined) {
      const code = first.code;
      const provider = { path: 'src/gd-provenance-a.ts', text: 'export function helper(hint: string): string { return hint; }' };
      const otherProvider = { path: 'src/gd-provenance-b.ts', text: 'export function helper(hint: string): string { return hint; }' };
      const consumer = { path: 'src/gd-provenance-consumer.ts', text: `import { CompileError } from './errors.ts'; import { helper } from './gd-provenance-a.ts'; throw new CompileError(helper('GD09_REAL_MODULE_PROSE'), '${code}');` };
      const otherConsumer = { path: 'src/gd-provenance-other.ts', text: "import { helper } from './gd-provenance-b.ts'; const text = helper('GD09_UNRELATED_MODULE_PROSE');" };
      const nested = { path: 'src/gd-provenance-nested.ts', text: `import { CompileError } from './errors.ts'; function prose() { function ignored() { const hint = 'GD09_UNCALLED_NESTED_PROSE'; return hint; } return 'GD09_REAL_LEXICAL_PROSE'; } throw new CompileError(prose(), '${code}');` };
      const domains = { path: 'src/gd-provenance-domain.ts', text: `import { CompileError } from './errors.ts'; type Value = 'rgba' | 'attachment'; const DOMAIN: Record<string, Value> = { colour: 'rgba', other: 'attachment' }; function consume(input: {value: string}) { const shape = DOMAIN[input.value]; throw new CompileError('prefix ' + shape, '${code}'); }` };
      const census = compileGuideCensus([...compileSources, provider, otherProvider, consumer, otherConsumer, nested, domains]);
      const moduleSite = census.sites.find((site) => site.file === consumer.path);
      const nestedSite = census.sites.find((site) => site.file === nested.path);
      const valueSite = census.sites.find((site) => site.file === domains.path);
      if (!moduleSite?.chunks.includes('GD09_REAL_MODULE_PROSE') || moduleSite.chunks.includes('GD09_UNRELATED_MODULE_PROSE')) probes.push('same-name helper parameters leaked callsites from an unrelated imported module');
      if (!nestedSite?.chunks.includes('GD09_REAL_LEXICAL_PROSE') || nestedSite.chunks.includes('GD09_UNCALLED_NESTED_PROSE')) probes.push('uncalled nested local return leaked into the outer helper output');
      if (valueSite === undefined || valueSite.chunks.includes('attachment') || valueSite.chunks.includes('rgba')) probes.push('typed finite lookup values were expanded as fixed prose');
      caught('actual imported prose still needs its row text', compileMessageFaults(census, rows), 'GD09_REAL_MODULE_PROSE', cases, probes);
      caught('actual lexical helper prose still needs its row text', compileMessageFaults(census, rows), 'GD09_REAL_LEXICAL_PROSE', cases, probes);
      cases.push('unrelated module callsites and uncalled nested bindings omitted; finite typed lookup values remain data holes');
    }
    const enumCode = compileCensus.sites.find((site) => site.code === 'CE_COMPILE_COLOUR_CHANNEL_COUNT');
    if (enumCode === undefined || enumCode.chunks.includes('attachment') || compileCensus.sites.some((site) => site.code === 'CE_COMPILE_SLOT_KEY_VALUE_SHAPE' && site.chunks.includes('attachment'))) probes.push('typed colour value domain was expanded into unreachable attachment prose');
    else cases.push('SlotColourShape parameter remains a data value hole; attachment is absent from its fixed prose');
    const tickSite = compileCensus.sites.find((site) => site.code !== null && site.chunks.some((chunk) => chunk.includes('`')));
    if (tickSite) {
      const row = rows.find((row) => row.rule === tickSite.code)!;
      const encoded = { ...row, text: row.text.replaceAll('`', '&#96;') };
      const encodedFaults = compileMessageFaults({ sites: [tickSite], faults: [] }, [encoded]);
      if (encodedFaults.length) probes.push(`numeric backtick entity changes correct fixed text: ${encodedFaults.join('; ')}`);
      else cases.push(`${tickSite.code}: numeric backtick entities preserve the quoted message`);
      const wrong = { ...encoded, text: encoded.text.replaceAll('&#96;', '&#39;') };
      caught('numeric entity changed to another literal character', compileMessageFaults({ sites: [tickSite], faults: [] }, [wrong]), `${tickSite.code}:`, cases, probes);
    } else probes.push('no backtick-bearing message for numeric-entity control');
    if (compileGuideReadable('&#96;setup&#x60;') !== '`setup`') probes.push('numeric HTML entities do not decode to literal backticks');
    say('GD09_EVERY_FIXED_COMPILE_MESSAGE_CHUNK_IS_IN_ITS_CODE_ROW', probes.length === 0,
      probeDetail(probes.length === 0, probes, `${compileCensus.sites.length} sites traced, ${compileCensus.sites.reduce((n, site) => n + site.chunks.length, 0)} fixed chunks; ${cases.join('; ')}`),
      'issue #1399: a prose factory, conditional alternative or caught upstream error is part of the displayed message; runtime names and numbers remain value holes');
  }

  // GD10 — every positional compile-error slice fits the agreed decimal byte cap.
  {
    const live = compileSliceFaults(texts.guide);
    const probes = [...live];
    const slices = guideSections(texts.guide).filter((s) => s.address.startsWith('5.1.') && s.heading.level === 4);
    console.log(`COMPILE_GUIDE_SLICE §5.1 ${compileSliceBytes(texts.guide, '5.1')} printed bytes (limit 30000)`);
    for (const slice of slices) console.log(`COMPILE_GUIDE_SLICE §${slice.address} ${compileSliceBytes(texts.guide, slice.address)} printed bytes (limit 30000)`);
    const cases: string[] = [];
    const first = slices[0];
    if (first === undefined) probes.push('no compile #### slice for the oversize plant');
    else {
      const parent = guideSections(texts.guide).find((s) => s.address === '5.1');
      if (parent === undefined) probes.push('no compile parent for the oversized-introduction plant');
      else {
        const parentLines = texts.guide.split('\n');
        parentLines.splice(parent.firstLine, 0, '한'.repeat(10001));
        caught('oversized parent introduction', compileSliceFaults(parentLines.join('\n')), '§5.1:', cases, probes);
      }
      const lines = texts.guide.split('\n');
      lines.splice(first.firstLine, 0, 'x'.repeat(30001));
      caught('oversized compile slice', compileSliceFaults(lines.join('\n')), `§${first.address}:`, cases, probes);
      const boundary = texts.guide.split('\n');
      boundary.splice(first.firstLine, 0, 'x'.repeat(29990 - (first.end - first.start) - 1));
      const near = boundary.join('\n');
      const raw = guideSections(near).find((section) => section.address === first.address)!;
      if (raw.end - raw.start !== 29990) probes.push(`near-boundary raw slice was ${raw.end - raw.start}, expected 29990`);
      caught('raw slice within cap but printed header exceeds it', compileSliceFaults(near), `§${first.address}:`, cases, probes);
    }
    say('GD10_EVERY_COMPILE_SLICE_IS_AT_MOST_30000_UTF8_BYTES', probes.length === 0,
      probeDetail(probes.length === 0, probes, `the §5.1 parent index and ${slices.length} positional slices, every byte size printed; ${cases.join('; ')}`),
      'issues #1399 and #1447: the default compile-parent index and each group from the sole AUTHORING ledger fit the actual printed UTF-8 cap, including headers');
  }

  // GD11 — a coded error remains the same error family, and motion prefixing retains its code and message.
  {
    const probes: string[] = [];
    const empty = new CompileError();
    const cause = new Error('cause');
    const caused = new CompileError('legacy cause', { cause });
    const codedCause = new CompileError('coded cause', 'CE_RIG_NAME_REQUIRED', { cause });
    if (empty.message !== '' || Object.hasOwn(empty, 'code')) probes.push('no-argument native Error behavior changed');
    if (caused.cause !== cause || Object.hasOwn(caused, 'code') || caused.message !== 'legacy cause') probes.push('legacy ErrorOptions/cause behavior changed');
    if (codedCause.cause !== cause || codedCause.code !== 'CE_RIG_NAME_REQUIRED') probes.push('coded error lost native ErrorOptions/cause');
    const legacy = new CompileError('legacy message');
    const coded = new CompileError('coded message', 'CE_RIG_NAME_REQUIRED');
    const deferred = new NotImplementedError('deferred message', 'CE_COMPILE_ATTACHMENT_TYPE_DEFERRED');
    if (!(deferred instanceof NotImplementedError) || !(deferred instanceof CompileError) || deferred.message !== 'deferred message' || deferred.code !== 'CE_COMPILE_ATTACHMENT_TYPE_DEFERRED') probes.push('NotImplementedError changed identity, code or message');
    if (Object.hasOwn(legacy, 'code') || Object.hasOwn(legacy, 'droppedStates')) probes.push('legacy CompileError acquired an own undefined field');
    if (!(coded instanceof Error) || !(coded instanceof CompileError) || coded.message !== 'coded message' || coded.code !== 'CE_RIG_NAME_REQUIRED') probes.push('coded CompileError changed identity or message');
    const dirs = writeProbeRig();
    const motionPath = join(dirs.dir, 'probe.motion.json');
    writeFileSync(motionPath, JSON.stringify({ ...STATIC_MOTION, archetype: 'other' }));
    let refusal: CompileError | null = null;
    try { compile({ rigPath: dirs.rigPath, motionPath, outDir: dirs.outDir, imagesDir: dirs.dir }); }
    catch (err) { if (err instanceof CompileError) refusal = err; else probes.push(`motion mismatch threw ${String(err)}`); }
    const expectedCode = 'CE_COMPILE_MOTION_ARCHETYPE_MISMATCH';
    const originalMessage = `motion spec names archetype "other" but the rig spec at ${dirs.rigPath} is called "static_probe"`;
    if (refusal === null || refusal.code !== expectedCode || refusal.message !== `${motionPath}: ${originalMessage}`) probes.push(`motion relay did not retain original code/message/prefix: ${refusal?.code}: ${refusal?.message}`);
    else {
      const line = compileErrorLine(refusal.message, refusal.code);
      if (line !== `rigc compile error: ${refusal.message}${guidePointer(refusal.code!)}`) probes.push('compile pointer changed the original message');
      if (!guideAnswer(refusal.code!, texts).ok) probes.push(`${refusal.code} pointer does not resolve`);
    }
    // Execute the exact caught-error blocks on the real upstream error classes.
    // These private wrappers cannot be imported; compiling their source is the instrument,
    // rather than a duplicate hand-written implementation of their catch/rethrow behavior.
    const compileSource = compileSources.find((s) => s.path === 'src/compile.ts')!;
    const compileTree = ts.createSourceFile(compileSource.path, compileSource.text, ts.ScriptTarget.Latest, true);
    for (const want of [
      { code: 'CE_COMPILE_RING_RIBBON_GENERATOR_INVALID', error: new MeshError('ribbon needs at least 3 rows, got 2'), prefix: 'probe: ' },
      { code: 'CE_COMPILE_DEPTH_TONE_SCALE_INVALID', error: new DepthError('probe: depth tone "gamma" is 0; a gamma at or below 0 maps every level to the same nearness'), prefix: '' },
      { code: 'CE_COMPILE_SETUP_TRANSFORM_INVALID', error: new TransformError('bone "child" names parent "absent", which is not declared before it'), prefix: '' },
    ]) {
      let block: ts.Block | undefined;
      const scan = (node: ts.Node): void => {
        if (ts.isNewExpression(node) && node.arguments?.[1] && ts.isStringLiteral(node.arguments[1]) && node.arguments[1].text === want.code) {
          let at: ts.Node | undefined = node;
          while (at && !ts.isCatchClause(at)) at = at.parent;
          if (at && ts.isCatchClause(at)) block = at.block;
        }
        ts.forEachChild(node, scan);
      };
      scan(compileTree);
      if (block === undefined) { probes.push(`${want.code}: caught-error block absent`); continue; }
      const harness = ts.transpileModule(`const run = (err: unknown, where: string) => { try { throw err; } catch (err) ${block.getText(compileTree)} };`, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText;
      const factory = new Function('CompileError', 'MeshError', 'DepthError', 'TransformError', `${harness}\nreturn run;`) as (a: typeof CompileError, b: typeof MeshError, c: typeof DepthError, d: typeof TransformError) => (err: Error, where: string) => never;
      let wrapped: CompileError | null = null;
      try { factory(CompileError, MeshError, DepthError, TransformError)(want.error, 'probe'); }
      catch (err) { if (err instanceof CompileError) wrapped = err; else probes.push(`${want.code}: wrapper threw ${String(err)}`); }
      if (wrapped === null || wrapped.code !== want.code || wrapped.message !== want.prefix + want.error.message) probes.push(`${want.code}: wrapper lost code or original message: ${wrapped?.code}: ${wrapped?.message}`);
      else if (!guideAnswer(wrapped.code!, texts).ok || compileErrorLine(wrapped.message, wrapped.code) !== `rigc compile error: ${wrapped.message}${guidePointer(want.code)}`) probes.push(`${want.code}: wrapper pointer failed`);
    }
    rmSync(dirs.dir, { recursive: true, force: true });
    say('GD11_COMPILE_CODES_ARE_ADDITIVE_AND_SURVIVE_THE_MOTION_SOURCE_RELAY', probes.length === 0,
      probeDetail(probes.length === 0, probes, `legacy own fields absent, class identity and messages retained; motion refusal ${refusal?.code} retains its source prefix and resolves`),
      'issue #1399: code metadata may change the pointer only; messages, legacy library errors and inherited CompileError semantics stay compatible');
  }

  // GD12 — default parents retain their own prose and every child index; leaves never lose their text.
  {
    const synthetic = [
      '## 1. Synthetic', 'CHAPTER_PROSE 🌱', '~~~markdown', '### fenced fake child', '~~~',
      '### 1.1 Parent', 'PARENT_PROSE 한글', '#### 1.1.1 Leaf', 'LEAF_PAYLOAD 🎈',
      '##### An unaddressed descendant', 'LEAF_OWN_TEXT', '#### 1.1.2 Sibling', 'SIBLING_PAYLOAD',
      '### 1.2 Leaf', 'CHAPTER_LEAF_PAYLOAD', '## 2. Leaf chapter', 'LAST_CHAPTER_PAYLOAD', '',
    ].join('\n');
    const probes: string[] = [];
    const cases: string[] = [];
    const output = (address: string, all = false): string | null => {
      const answer = guideAnswer(`§${address}`, { guide: synthetic, elsewhere: {} }, { all });
      if (!answer.ok) { probes.push(`§${address}: refused the synthetic section`); return null; }
      return answer.lines.map((line) => `${line}\n`).join('');
    };
    for (const section of guideSections(synthetic)) {
      for (const all of [false, true]) {
        const out = output(section.address, all);
        if (out === null) continue;
        const faults = guideSectionOutputFaults(synthetic, section.address, out, all);
        probes.push(...faults);
        if (faults.length === 0) cases.push(`§${section.address}${all ? ' --all' : ''}`);
      }
    }
    const parent = output('1.1');
    const leaf = output('1.1.1');
    if (parent !== null && leaf !== null) {
      caught('leaf reduced to its heading', guideSectionOutputFaults(synthetic, '1.1.1', leaf.split('\n').slice(0, 2).join('\n')), '§1.1.1: leaf text', cases, probes);
      caught('child body leaked into parent', guideSectionOutputFaults(synthetic, '1.1', `${parent}LEAF_PAYLOAD 🎈\n`), '§1.1: heading and own prose', cases, probes);
      caught('one child index removed', guideSectionOutputFaults(synthetic, '1.1', parent.split('\n').filter((line) => !line.startsWith('§1.1.2 ')).join('\n')), '§1.1.2 once', cases, probes);
      caught('child size changed', guideSectionOutputFaults(synthetic, '1.1', parent.replace(/§1\.1\.1 +[\d.]+ KB/, (line) => line.replace(/[\d.]+ KB$/, '999.0 KB'))), '§1.1.1 once', cases, probes);
    }
    say('GD12_PARENTS_PRINT_THEIR_OWN_PROSE_AND_INDEX_UNLESS_ALL_AND_LEAVES_KEEP_THEIR_TEXT', probes.length === 0,
      probeDetail(probes.length === 0, probes, `${cases.length} readings and plants: ${cases.join('; ')}`),
      'issue #1447: a byte cap alone cannot detect a short child leak, missing index, or lost leaf body; byte-span readings include Unicode, fenced fake headings and unaddressed leaf descendants');
  }

  // GD13 — the guide's writer puts every byte out through a pipe that takes some, none, or refuses (issue #1487).
  //
  // A real non-blocking pipe cannot be made from here (Bun has no fcntl), so the pipe is a writer the helper is
  // handed: a sink that takes at most a few KB a call, answers EAGAIN or 0, closes, or fails. The text crosses
  // 64 KiB with multi-byte characters at every offset, the shape Bun 1.2.0's console corrupted. The single
  // `writeSync` the loop replaced is run through the same readings and must be caught by them.
  {
    const probes: string[] = [];
    const cases: string[] = [];
    const text = `${'§5 – é ✓ 漢字 🎈 '.repeat(6000)}\n`;
    const want = Buffer.from(text, 'utf8');
    type Writer = (fd: number, text: string, plants: WriteWholePlants) => void;
    const eagain = (): never => {
      throw Object.assign(new Error('EAGAIN: resource temporarily unavailable'), { code: 'EAGAIN' });
    };
    const fault = (code: string) => (): never => {
      throw Object.assign(new Error(`${code}: planted`), { code });
    };
    // One reading: run `writer` over a sink whose answer to each call is `answer(call, offered)`, and say what came out.
    const reading = (writer: Writer, answer: (call: number, offered: number) => number) => {
      const got: Buffer[] = [];
      const waits: number[] = [];
      let calls = 0;
      let threw: unknown = null;
      try {
        writer(1, text, {
          write: (_fd, buffer, offset, length) => {
            const n = answer(calls++, length);
            got.push(Buffer.from(buffer.subarray(offset, offset + n)));
            return n;
          },
          wait: (ms) => waits.push(ms),
        });
      } catch (err) {
        threw = err;
      }
      return { out: Buffer.concat(got), waits, calls, threw };
    };
    const faultsOf = (writer: Writer): string[] => {
      const faults: string[] = [];
      const whole = (what: string, answer: (call: number, offered: number) => number): void => {
        const r = reading(writer, answer);
        if (r.threw !== null) faults.push(`${what}: threw ${String(r.threw)}`);
        else if (!r.out.equals(want)) faults.push(`${what}: ${r.out.length} of ${want.length} byte(s) out`);
      };
      whole('4096 bytes a call', (_c, offered) => Math.min(offered, 4096));
      whole('one byte a call for the first 70000 calls', (c, offered) => (c < 70000 ? 1 : offered));
      whole('EAGAIN on every other call', (c, offered) => (c % 2 === 0 ? eagain() : Math.min(offered, 65536)));
      whole('a zero count on every other call', (c, offered) => (c % 2 === 0 ? 0 : Math.min(offered, 3000)));
      whole(`EAGAIN ${MAX_STALLS} times in a row, then the rest`, (c, offered) => (c < MAX_STALLS ? eagain() : offered));
      const stuck = reading(writer, eagain);
      if (!(stuck.threw instanceof StdoutWriteError) || !String(stuck.threw.message).includes(`took nothing for ${MAX_STALLS} attempt(s) in a row`)) faults.push(`a reader that never takes: ${stuck.threw === null ? 'returned' : String(stuck.threw)} — not the named stall refusal`);
      else if (stuck.calls !== MAX_STALLS + 1 || Math.max(...stuck.waits) !== STALL_WAIT_CAP_MS || stuck.waits.length !== MAX_STALLS) faults.push(`a reader that never takes: ${stuck.calls} call(s), ${stuck.waits.length} wait(s), longest ${Math.max(...stuck.waits)} ms — not ${MAX_STALLS + 1}, ${MAX_STALLS} and ${STALL_WAIT_CAP_MS}`);
      const bad = reading(writer, (c, _offered) => (c === 0 ? 10000 : fault('EBADF')()));
      if (!(bad.threw instanceof StdoutWriteError) || !String(bad.threw.message).startsWith(`10000 of ${want.length} byte(s) confirmed written`) || !String(bad.threw.message).includes('EBADF')) faults.push(`EBADF after 10000 bytes: ${bad.threw === null ? 'returned' : String(bad.threw)} — not the named refusal saying 10000 of ${want.length}`);
      const closed = reading(writer, (c) => (c === 0 ? 10000 : fault('EPIPE')()));
      if (closed.threw !== null || closed.out.length !== 10000) faults.push(`a reader that closes after 10000 bytes: ${closed.threw === null ? `${closed.out.length} byte(s) and returned` : String(closed.threw)} — not a quiet stop at 10000`);
      return faults;
    };
    const live = faultsOf(writeWhole);
    probes.push(...live.map((f) => `writeWhole: ${f}`));
    // The plant: the loop taken away — one `writeSync` of the whole text, its count ignored, as before the fix.
    const single: Writer = (fd, t, plants) => {
      const bytes = Buffer.from(t, 'utf8');
      (plants.write ?? (() => 0))(fd, bytes, 0, bytes.length);
    };
    const caughtSingle = faultsOf(single);
    if (caughtSingle.length === 0) probes.push('the single writeSync the loop replaced passed every reading — the readings cannot see a short write');
    cases.push(`writeWhole over ${want.length} UTF-8 byte(s): whole through 4096-byte calls, one-byte calls, EAGAIN and zero counts, ${MAX_STALLS} stalls in a row; refused by name after ${MAX_STALLS + 1}, waits capped at ${STALL_WAIT_CAP_MS} ms; EBADF refused naming the bytes out; EPIPE a quiet stop`);
    cases.push(`the single writeSync planted in its place caught by ${caughtSingle.length} reading(s): ${caughtSingle.slice(0, 2).join('; ')}`);
    say('GD13_THE_GUIDE_WRITER_PUTS_EVERY_BYTE_THROUGH_SHORT_WRITES_AND_EAGAIN_AND_REFUSES_A_STUCK_READER_BY_NAME', probes.length === 0,
      probeDetail(probes.length === 0, probes, cases.join('; ')),
      'issue #1487: console.log of the §5 --all answer was corrupted on Bun 1.2.0 and cut near 64 KiB on a non-blocking pipe on every Bun, and a single writeSync returns a short count there and throws nothing');
  }

  return bad;
}

export { runGuideSuite };
