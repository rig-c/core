import { lstatSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, extname, isAbsolute, join, relative, sep } from 'node:path';
import type { Expression, Node } from 'typescript';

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
  const ts: typeof import('typescript') = require('typescript');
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
  return faults;
}
