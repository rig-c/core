import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Every name a module under `root` imports from spine-core by value — `src/`,
 * `tools/` and `cli.ts` — which is every export the stub of `RC11` has to stand
 * in for: a module importing a name the stub does not export fails to link,
 * and would read as a runtime access it is not.
 */
export function spineCoreImportNames(root: string): string[] {
  const names = new Set<string>();
  const read = (path: string): void => {
    for (const m of readFileSync(path, 'utf8').matchAll(/import\s*\{([^}]*)\}\s*from\s*'@esotericsoftware\/spine-core'/g)) {
      for (const part of m[1].split(',')) {
        const name = part.trim().split(/\s+as\s+/)[0].trim();
        if (name !== '' && !name.startsWith('type ')) names.add(name);
      }
    }
  };
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) walk(join(dir, entry.name));
      else if (entry.name.endsWith('.ts')) read(join(dir, entry.name));
    }
  };
  for (const dir of ['src', 'tools']) walk(join(root, dir));
  read(join(root, 'cli.ts'));
  return [...names].sort();
}

/**
 * The spine-core stub of `RC11` (issue #1014): a module-resolution hook — a Bun
 * preload whose plugin registers `@esotericsoftware/spine-core` as a module of
 * its own — whose every export is a stub that throws `SPINE_CORE_LOADED:
 * <name><access>` on ANY access: a property read, a call, a construction, an
 * `instanceof` against it. Importing it costs nothing; touching it is fatal and
 * named. Nothing is written into a `node_modules`: the hook stands in front of
 * the real package for the one process it is preloaded into.
 */
export function writeSpineCoreStub(dir: string, names: readonly string[]): string {
  const path = join(dir, 'spine-core-stub.ts');
  writeFileSync(
    path,
    [
      "import { plugin } from 'bun';",
      `const NAMES: string[] = ${JSON.stringify(names)};`,
      'const stub = (name: string): unknown => {',
      '  const touched = (how: string): never => {',
      '    throw new Error(`SPINE_CORE_LOADED: ${name}${how}`);',
      '  };',
      '  return new Proxy(function () {}, {',
      '    get: (_t, p) => touched(`.${String(p)}`),',
      "    apply: () => touched('()'),",
      "    construct: () => touched(' (new)'),",
      '    has: (_t, p) => touched(` has ${String(p)}`),',
      '    set: (_t, p) => touched(` set ${String(p)}`),',
      "    ownKeys: () => touched(' ownKeys'),",
      "    getPrototypeOf: () => touched(' getPrototypeOf'),",
      '  });',
      '};',
      'plugin({',
      "  name: 'rigc-selftest-spine-core-stub',",
      '  setup(build) {',
      "    build.module('@esotericsoftware/spine-core', () => ({ exports: Object.fromEntries(NAMES.map((n) => [n, stub(n)])), loader: 'object' }));",
      '  },',
      '});',
      '',
    ].join('\n'),
  );
  return path;
}

/** `bun --preload <stub> cli.ts <args>` from `root` — the CLI with spine-core stubbed (`writeSpineCoreStub`). */
export function runCliStubbed(stub: string, root: string, args: string[]): { status: number | null; stdout: string; stderr: string } {
  const result = spawnSync(process.execPath, ['--preload', stub, 'cli.ts', ...args], { cwd: root, encoding: 'utf8' });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}
