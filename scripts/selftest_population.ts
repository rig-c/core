import { lstatSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, extname, isAbsolute, join, relative, sep } from 'node:path';

const ENTRY = 'selftest.ts';
const DIRECTORY = 'selftest';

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

/**
 * Check the root's checkout-local runtime static imports and re-exports, and
 * match each direct selftest/suites/<only-name>.ts to its --only name. Pass the
 * completed tally.registered roster from the runner's actual tally.of calls.
 * The import graph checks that the file is loaded. The roster checks that its
 * expected name is registered. Inline suites and root siblings use their
 * existing names without any filename requirement.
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
  return faults;
}
