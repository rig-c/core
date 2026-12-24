import { lstatSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, extname, isAbsolute, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Expression, Node } from 'typescript-api';

const ENTRY = 'selftest.ts';
const DIRECTORY = 'selftest';
const ROOT_SUPPORT = 'selftest/support/root.ts';
const IMPORT_META_PATHS = new Set(['dir', 'dirname', 'path', 'url', 'filename']);

/** Sorted checkout-relative paths, with slash separators on every platform. */
export function selftestSourcePaths(root: string): string[] {
  if (!lstatSync(join(root, ENTRY)).isFile()) {
    throw new Error(`SELFTEST_POPULATION_READ: ${ENTRY} must be a regular file`);
  }
  const paths = [ENTRY];
  function descend(directory: string): void {
    for (const entry of readdirSync(join(root, directory), { withFileTypes: true })) {
      const path = `${directory}/${entry.name}`;
      if (entry.isSymbolicLink()) throw new Error(`SELFTEST_POPULATION_READ: ${path} must not be a symbolic link`);
      if (entry.isDirectory()) descend(path);
      else if (entry.name.endsWith('.ts')) {
        if (!entry.isFile()) throw new Error(`SELFTEST_POPULATION_READ: ${path} must be a regular file`);
        paths.push(path);
      }
    }
  }
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (entry.name === DIRECTORY) {
      if (!entry.isDirectory()) throw new Error(`SELFTEST_POPULATION_READ: ${DIRECTORY}/ must be a directory`);
      descend(DIRECTORY);
    } else if (entry.name.startsWith('selftest_') && entry.name.endsWith('.ts')) {
      if (!entry.isFile()) throw new Error(`SELFTEST_POPULATION_READ: ${entry.name} must be a regular file`);
      paths.push(entry.name);
    }
  }
  return paths.sort();
}

// Find possible local string literals, including overlapping matches in source
// trivia. The Bun parser, rather than this pattern, decides which are imports.
const LOCAL_LITERALS = /(?=((["'\x60])(?=[./\\]|file:|[A-Za-z]:[\\/])(?:\\(?:\r\n|[\s\S])|(?!\2)[^\\\r\n\u2028\u2029])*\2))/g;
const TRIVIA = '(?:\\s|//[^\\r\\n\\u2028\\u2029]*(?:\\r\\n|[\\r\\n\\u2028\\u2029])|/\\*(?:[^*]|\\*(?!/))*\\*/)*';
const TYPE_PATH_PREFIX = new RegExp('(?<![$\\p{ID_Continue}])(?:(from)|(import|require)' + TRIVIA + '\\()' + TRIVIA + '$', 'u');
const IMPORT_PROBE = '__rigc_selftest_runner_import_probe__';
const RUNNER_IMPORT_LOADERS = new Map<string, 'js' | 'jsx' | 'ts' | 'tsx'>([
  ['.js', 'js'], ['.mjs', 'js'], ['.cjs', 'js'], ['.jsx', 'jsx'],
  ['.ts', 'ts'], ['.mts', 'ts'], ['.cts', 'ts'], ['.tsx', 'tsx'],
]);

function isRunnerPath(path: string, directory: string, runner: string): boolean {
  if (!/^\.\.?(?:[\\/]|$)/.test(path) && !isAbsolute(path) && !path.startsWith('file:')) return false;
  try {
    if (path.startsWith('file:')) return realpathSync(fileURLToPath(path)) === runner;
    const resolved = Bun.resolveSync(path, directory);
    // Bun preserves the query in the resolved module identifier.
    const queryAt = path.indexOf('?');
    const query = queryAt < 0 ? '' : path.slice(queryAt);
    const target = query && resolved.endsWith(query) ? resolved.slice(0, -query.length) : resolved;
    return realpathSync(target) === runner;
  } catch {
    return false;
  }
}

function needsStringAt(scanner: Bun.Transpiler, source: string, offset: number): boolean {
  try {
    scanner.scanImports(source);
    return false;
  } catch (error) {
    if (!(error instanceof Error) || !('position' in error)) return false;
    const position = error.position;
    return error.message === 'Expected string but found "' + IMPORT_PROBE + '"' &&
      typeof position === 'object' && position !== null && 'offset' in position &&
      position.offset === Buffer.byteLength(source.slice(0, offset));
  }
}

function isTypeOnlyPath(scanner: Bun.Transpiler, source: string, literal: string, offset: number): boolean {
  const prefix = TYPE_PATH_PREFIX.exec(source.slice(0, offset));
  if (prefix === null || literal.startsWith('\x60')) return false;
  // Bun erases type-only edges from its result, but still parses their paths.
  const afterLiteral = source.slice(offset + literal.length);
  if (!needsStringAt(scanner, source.slice(0, offset) + IMPORT_PROBE + afterLiteral, offset)) return false;

  // Prove that the prefix belongs to the grammar. E.g. a line comment ending
  // in "from" can appear before an import attribute that also requires a string.
  const keywordLength = (prefix[1] ?? prefix[2]).length;
  try {
    scanner.scanImports(source.slice(0, prefix.index) + '@' + source.slice(prefix.index + keywordLength));
    return false;
  } catch {
    return true;
  }
}

/** Find direct imports of the runner without loading the dev dependencies. */
export function selftestRunnerImportFaults(root: string): string[] {
  const checkout = realpathSync(root);
  const entry = join(checkout, ENTRY);
  if (!lstatSync(entry).isFile()) {
    throw new Error('SELFTEST_POPULATION_READ: ' + ENTRY + ' must be a regular file');
  }
  const runner = realpathSync(entry);
  // This guard also checks modules outside the digest and static-closure population.
  const extensions = [...RUNNER_IMPORT_LOADERS.keys()].map(ext => ext.slice(1)).join(',');
  const glob = new Bun.Glob('selftest/{suites,support}/**/*.{' + extensions + '}');
  const paths = Array.from(glob.scanSync({ cwd: checkout, dot: true }), path => path.split(sep).join('/')).sort();
  const scanners = {
    js: new Bun.Transpiler({ loader: 'js', trimUnusedImports: false }),
    jsx: new Bun.Transpiler({ loader: 'jsx', trimUnusedImports: false }),
    ts: new Bun.Transpiler({ loader: 'ts', trimUnusedImports: false }),
    tsx: new Bun.Transpiler({ loader: 'tsx', trimUnusedImports: false }),
  };
  const probe = 'import type { T } from ';
  for (const loader of ['ts', 'tsx'] as const) {
    if (!needsStringAt(scanners[loader], probe + IMPORT_PROBE, probe.length)) {
      throw new Error('SELFTEST_RUNNER_IMPORT_SCAN: Bun cannot locate a type-only ' + loader + ' import specifier');
    }
  }
  const faults: string[] = [];
  for (const path of paths) {
    const loader = RUNNER_IMPORT_LOADERS.get(extname(path));
    if (loader === undefined) continue;
    const scanner = scanners[loader];
    const file = join(checkout, path);
    const directory = dirname(file);
    const source = readFileSync(file, 'utf8').replace(/^#![^\r\n]*/, '');
    const candidates = [...source.matchAll(LOCAL_LITERALS)];
    if (candidates.length === 0) continue;

    let imports: ReturnType<Bun.Transpiler['scanImports']>;
    try {
      imports = scanner.scanImports(source);
    } catch (error) {
      throw new Error('SELFTEST_RUNNER_IMPORT_SCAN: cannot scan ' + path, { cause: error });
    }
    const runtimePaths = new Set(imports.map(edge => edge.path));
    let marker = IMPORT_PROBE;
    while (runtimePaths.has(marker)) marker += '_';

    for (const candidate of candidates) {
      const literal = candidate[1];
      const offset = candidate.index;
      if (literal.startsWith('\x60') && /(?:^|[^\\])(?:\\\\)*\$\{/.test(literal)) continue;
      let specifier: string | undefined;
      try {
        // Let Bun decode escapes without executing the import.
        specifier = scanner.scanImports('import(' + literal + ')')[0]?.path;
      } catch {
        continue;
      }
      if (specifier === undefined || !isRunnerPath(specifier, directory, runner)) continue;

      let runtime = false;
      if (runtimePaths.has(specifier)) {
        // Keep the delimiters. Only a real edge at this site acquires the marker.
        const marked = source.slice(0, offset + 1) + marker + source.slice(offset + literal.length - 1);
        try {
          runtime = scanner.scanImports(marked).some(edge => edge.path === marker);
        } catch {
          // A candidate need not be a token boundary in the original source.
        }
      }
      if (runtime || ((loader === 'ts' || loader === 'tsx') && isTypeOnlyPath(scanner, source, literal, offset))) {
        const line = source.slice(0, offset).split(/\r\n|[\r\n\u2028\u2029]/).length;
        faults.push('SELFTEST_RUNNER_IMPORT: ' + path + ':' + line + ' imports ' + JSON.stringify(specifier));
      }
    }
  }
  return faults;
}

function staticClosure(root: string): Set<string> {
  const scanners = {
    ts: new Bun.Transpiler({ loader: 'ts' }),
    tsx: new Bun.Transpiler({ loader: 'tsx' }),
    js: new Bun.Transpiler({ loader: 'js' }),
    jsx: new Bun.Transpiler({ loader: 'jsx' }),
  };
  const visited = new Set<string>();
  const pending = [join(root, ENTRY)];
  for (const file of pending) {
    if (visited.has(file)) continue;
    visited.add(file);
    const extension = extname(file);
    const loader = /^\.[cm]?ts$/.test(extension) ? 'ts'
      : /^\.[cm]?js$/.test(extension) ? 'js'
      : extension === '.tsx' ? 'tsx' : extension === '.jsx' ? 'jsx' : null;
    if (loader === null) continue;
    // scanImports takes source text and does not accept the entrypoint's shebang.
    const source = readFileSync(file, 'utf8').replace(/^#![^\r\n]*/, '');
    for (const edge of scanners[loader].scanImports(source)) {
      if (edge.kind !== 'import-statement' || !/^\.\.?(?:\/|$)/.test(edge.path)) continue;
      let target: string;
      try {
        target = realpathSync(Bun.resolveSync(edge.path, dirname(file)));
      } catch (error) {
        throw new Error(`SELFTEST_IMPORT: ${relative(root, file)} cannot resolve ${JSON.stringify(edge.path)}`, { cause: error });
      }
      const localPath = relative(root, target);
      if (localPath === '..' || localPath.startsWith(`..${sep}`) || isAbsolute(localPath)) {
        throw new Error(`SELFTEST_IMPORT: ${relative(root, file)} resolves ${JSON.stringify(edge.path)} outside the checkout`);
      }
      pending.push(target);
    }
  }
  return visited;
}

function relocatedPathFaults(root: string, paths: readonly string[]): string[] {
  // Digest-only callers of selftestSourcePaths do not need the parser.
  const ts: typeof import('typescript-api') = require('typescript-api');
  const faults: string[] = [];
  for (const path of paths) {
    const source = ts.createSourceFile(path, readFileSync(join(root, path), 'utf8'), ts.ScriptTarget.Latest, true);
    function visit(node: Node): void {
      let spelling: string | undefined;
      if (ts.isPropertyAccessExpression(node) && IMPORT_META_PATHS.has(node.name.text)) {
        let receiver: Expression = node.expression;
        while (ts.isParenthesizedExpression(receiver)) receiver = receiver.expression;
        if (ts.isMetaProperty(receiver) && receiver.keywordToken === ts.SyntaxKind.ImportKeyword && receiver.name.text === 'meta') {
          spelling = `import.meta.${node.name.text}`;
        }
      } else if (ts.isIdentifier(node) && (node.text === '__dirname' || node.text === '__filename')) {
        const parent = node.parent;
        const named = 'name' in parent && parent.name === node && !ts.isShorthandPropertyAssignment(parent);
        const renamed = 'propertyName' in parent && parent.propertyName === node;
        if (!named && !renamed) spelling = node.text;
      }
      if (spelling !== undefined) {
        const { line } = source.getLineAndCharacterOfPosition(node.getStart(source));
        faults.push(`SELFTEST_MODULE_PATH: ${path}:${line + 1} uses ${spelling}; use ROOT from ${ROOT_SUPPORT}`);
      }
      ts.forEachChild(node, visit);
    }
    visit(source);
  }
  return faults;
}

/**
 * Check the root's checkout-local runtime static imports and re-exports, and
 * match each direct selftest/suites/<only-name>.ts to its --only name. Pass the
 * completed tally.registered roster from the runner's actual tally.of calls.
 * The import graph checks that the file is loaded. The roster checks that its
 * expected name is registered. Inline suites and root siblings use their
 * existing names without any filename requirement. Files under selftest/suites/
 * and selftest/support/ use ROOT for checkout paths, with an exception for its definition.
 * Suite and support modules may not import the runner.
 * A filesystem, resolution or scan error throws and must fail the check.
 */
export function selftestPopulationFaults(root: string, registered: readonly string[]): string[] {
  const checkout = realpathSync(root);
  const paths = selftestSourcePaths(checkout);
  const reached = staticClosure(checkout);
  const counts = new Map<string, number>();
  for (const name of registered) {
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  const faults: string[] = [];
  for (const path of paths) {
    const file = join(checkout, path);
    if (!reached.has(file)) faults.push(`SELFTEST_IMPORT_CLOSURE: ${path} is unreachable from ${ENTRY} by local static imports or re-exports`);
    const suite = /^selftest\/suites\/([^/]+)\.ts$/.exec(path);
    if (suite === null) continue;
    const name = suite[1];
    const count = counts.get(name) ?? 0;
    if (count !== 1) {
      faults.push(`SELFTEST_SUITE_REGISTRATION: ${path} requires exactly one --only ${name} registration, found ${count}`);
    }
  }
  const extracted = paths.filter((path) =>
    (path.startsWith('selftest/suites/') || path.startsWith('selftest/support/')) && path !== ROOT_SUPPORT);
  if (extracted.length > 0) faults.push(...relocatedPathFaults(checkout, extracted));
  faults.push(...selftestRunnerImportFaults(checkout));
  return faults;
}
