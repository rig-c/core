import { ASSERTION_KIND } from '../../../src/assertions/kinds.ts';
import { MODEL_SIDE_CODES } from '../../../src/assertions/model/index.ts';
import { MODEL_PARSE_KIND } from '../../../src/assertions/model/parse.ts';
import { CORE_COMMAND_RUNS } from '../../../src/cli/core_commands.ts';
import { COMMANDS, entryCommands } from '../../../src/cli/shared.ts';
import { SPINE_COMMAND_RUNS } from '../../../src/cli/spine_commands.ts';
import * as rendererReads from '../../../src/render_read.ts';
import * as rendererImplementation from '../../../src/render_shared.ts';
import { ASSERTION_NAMES } from '../../../src/validate.ts';
import { firstOnPath } from '../../support/binary-on-path.ts';
import { codeOnly } from '../../support/code-only.ts';
import { specifiersOf, srcPopulation } from '../../support/core-source-scan.ts';
import { absentTree } from '../../support/entry-probes.ts';
import { floorProbes } from '../../support/floor-probes.ts';
import { harnessTemp } from '../../support/harness-temp.ts';
import { probeDetail } from '../../support/report.ts';
import { type CurrencyContext } from './context.ts';
import { entryPopulation } from './population.ts';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync } from 'node:fs';
import { dirname, join, posix, relative } from 'node:path';
import ts from 'typescript-api';

// ---------------------------------------------------------------------------
// the shipped closure (issue #1061) — CUR113–CUR115's instruments
// ---------------------------------------------------------------------------

/** What `coreClosureFrom` returns: every module reached by value with the module it was first reached from, the runtime's linkers among them, and every reached path the population does not hold. */
interface CoreClosure {
  modules: string[];
  via: ReadonlyMap<string, string | null>;
  linkers: Array<{ module: string; chain: string[] }>;
  problems: string[];
}

/** The static value closure of `roots` over `population`, breadth first, so each module's recorded chain is a shortest one. */
function coreClosureFrom(population: ReadonlyMap<string, string>, roots: readonly string[]): CoreClosure {
  const via = new Map<string, string | null>();
  const queue: string[] = [];
  for (const r of roots) {
    if (via.has(r)) continue;
    via.set(r, null);
    queue.push(r);
  }
  const linkers: Array<{ module: string; chain: string[] }> = [];
  const chainOf = (module: string): string[] => {
    const chain: string[] = [];
    for (let at: string | null = module; at !== null; at = via.get(at) ?? null) chain.unshift(at);
    return chain;
  };
  while (queue.length > 0) {
    const rel = queue.shift() as string;
    const text = population.get(rel);
    if (text === undefined) continue;
    for (const { spec, typeOnly } of specifiersOf(codeOnly(text))) {
      if (typeOnly) continue;
      if (/^@esotericsoftware\/spine-core(\/|$)/.test(spec)) {
        if (!linkers.some((l) => l.module === rel)) linkers.push({ module: rel, chain: [...chainOf(rel), spec] });
        continue;
      }
      if (!spec.startsWith('.')) continue;
      const target = join(dirname(rel), spec).split('\\').join('/');
      if (!via.has(target)) {
        via.set(target, rel);
        queue.push(target);
      }
    }
  }
  const problems = [...via.keys()].filter((m) => !population.has(m)).map((m) => `${m} is reached (${chainOf(m).join(' > ')}) and is not in the population read`);
  return { modules: [...via.keys()].filter((m) => population.has(m)).sort(), via, linkers, problems };
}

/** `population` with `line` added at the top of `rel` — a plant, on a copy. */
function plantedInto(population: ReadonlyMap<string, string>, rel: string, line: string): Map<string, string> {
  const out = new Map(population);
  out.set(rel, `${line}\n${population.get(rel) ?? ''}`);
  return out;
}

/** A closure's members counted by directory, with the top-level `src/` and `tools/` members named — the reading the next cut takes. */
function closureByDirectory(modules: readonly string[]): string {
  const core = modules.filter((m) => m.startsWith('src/core/')).length;
  const assertions = modules.filter((m) => m.startsWith('src/assertions/')).length;
  const top = modules.filter((m) => m.startsWith('src/') && !m.slice(4).includes('/'));
  const other = modules.filter((m) => !m.startsWith('src/'));
  const rest = modules.length - core - assertions - top.length - other.length;
  return `src/core/ ${core}, src/assertions/ ${assertions}, src/ ${top.length} [${top.map((m) => m.slice(4)).join(', ')}]${rest > 0 ? `, other src/ subdirectories ${rest}` : ''}, outside src/ ${other.length} [${other.join(', ')}]`;
}

export function checkEntries({ say, root, shipped, truth }: CurrencyContext): void {
  // --- CUR113–CUR115: the package as an install receives it — spine-core a devDependency (issue #1061) --
  //
  // `@esotericsoftware/spine-core` is a devDependency: a clone and CI install it,
  // an install of the package does not. So the package has to run without it, and
  // what makes that true is a property of the shipped import graph, held here over
  // `files` rather than over the tree: the entry the launcher picks when the runtime
  // is absent (`cli_core.ts`) reaches, through what ships, none of the modules that
  // import the runtime and none of the modules registering a command the command
  // table marks as needing it (CUR113); the entry it picks when the runtime resolves
  // (`cli.ts`) reaches every one of those linkers, so the round trip is still what a
  // clone runs (CUR114); and the manifest, the lockfile and the launcher state the
  // split the graph needs — the runtime declared only as a devDependency, at the
  // version the lockfile pins, and chosen by resolution alone (CUR115).
  {
    const RUNTIME_SPEC = /^@esotericsoftware\/spine-core(\/|$)/;
    const shippedModules = [...shipped].filter((file) => /\.(ts|mjs|cjs)$/.test(file)).sort();
    const population = new Map(shippedModules.map((file) => [file, readFileSync(join(root, file), 'utf8')] as const));
    const linkersOf = (pop: ReadonlyMap<string, string>): string[] =>
      [...pop].filter(([, text]) => specifiersOf(codeOnly(text)).some((s) => !s.typeOnly && RUNTIME_SPEC.test(s.spec))).map(([file]) => file).sort();
    // The modules that register a body the command table marks as needing the runtime — RC26's registrars, read off the marks.
    const registrars: Array<[string, Readonly<Record<string, unknown>>]> = [
      ['src/cli/core_commands.ts', CORE_COMMAND_RUNS],
      ['src/cli/spine_commands.ts', SPINE_COMMAND_RUNS],
    ];
    const runtimeRegistrars = registrars
      .filter(([, runs]) => COMMANDS.some((doc) => doc.runtime !== false && Object.prototype.hasOwnProperty.call(runs, doc.name)))
      .map(([module]) => module);
    const chainIn = (closure: CoreClosure, module: string): string => {
      const chain: string[] = [];
      for (let at: string | null = module; at !== null; at = closure.via.get(at) ?? null) chain.unshift(at);
      return chain.join(' > ');
    };
    const shippedClosureFaults = (pop: ReadonlyMap<string, string>, entry: string): { closure: CoreClosure; faults: string[] } => {
      const closure = coreClosureFrom(pop, [entry]);
      const faults: string[] = [];
      if (!pop.has(entry)) faults.push(`${entry} is not shipped — \`files\` does not carry the entry the launcher runs without the runtime`);
      for (const missing of closure.problems) faults.push(`🔒 ${missing.replace('is not in the population read', 'is not shipped')}`);
      const linkers = linkersOf(pop);
      for (const module of closure.modules) {
        if (linkers.includes(module)) faults.push(`🔒 ${module} imports spine-core and the install's entry reaches it: ${chainIn(closure, module)}`);
        if (runtimeRegistrars.includes(module)) faults.push(`🔒 ${module} registers commands marked as needing the runtime and the install's entry reaches it: ${chainIn(closure, module)}`);
      }
      return { closure, faults };
    };

    // CUR113
    const live = shippedClosureFaults(population, 'cli_core.ts');
    const probes113 = [...live.faults];
    // The plant: one closure member, the deepest the walk recorded, importing the round trip.
    const member = [...live.closure.modules].filter((m) => m !== 'cli_core.ts' && m.startsWith('src/')).sort((a, b) => chainIn(live.closure, b).split(' > ').length - chainIn(live.closure, a).split(' > ').length || a.localeCompare(b))[0];
    let plantedChain = '';
    if (member === undefined) probes113.push('cli_core.ts reaches no module of src/, so the plant has nowhere to go');
    else {
      const spec = relative(dirname(member), 'src/validate.ts').split('\\').join('/');
      const planted = shippedClosureFaults(plantedInto(population, member, `import { validate as planted } from '${spec.startsWith('.') ? spec : `./${spec}`}';`), 'cli_core.ts');
      const raised = planted.faults.filter((f) => !live.faults.includes(f));
      plantedChain = raised.find((f) => f.includes(`${member} > src/validate.ts`)) ?? '';
      if (plantedChain === '') probes113.push(`an import of validate.ts planted in ${member} raised [${raised.join('; ')}], none naming the chain through ${member}`);
    }
    const dropped = shippedClosureFaults(new Map([...population].filter(([file]) => file !== 'cli_core.ts')), 'cli_core.ts');
    if (!dropped.faults.some((f) => f.startsWith('cli_core.ts is not shipped'))) probes113.push('a package whose `files` leaves cli_core.ts out was not faulted');
    const held113 = probes113.length === 0 && live.closure.modules.length > 1;
    say(
      'CUR113_THE_ENTRY_AN_INSTALL_RUNS_REACHES_NO_RUNTIME_LINKER_AND_NO_RUNTIME_COMMAND_THROUGH_WHAT_SHIPS',
      held113,
      probeDetail(
        held113,
        probes113,
        `\`files\` ships ${shippedModules.length} module(s); cli_core.ts's static closure within them is ${live.closure.modules.length} module(s) (${closureByDirectory(live.closure.modules)}), every one shipped, and reaches none of the ` +
          `${linkersOf(population).length} shipped module(s) that import spine-core [${linkersOf(population).join(', ')}] nor the module(s) registering a command marked as needing it [${runtimeRegistrars.join(', ')}]; ` +
          `an import of validate.ts planted in ${member ?? '(none)'} is named — ${plantedChain.replace(/^🔒 /, '')} — and a \`files\` without cli_core.ts is named`,
      ),
      'issue #1061: spine-core is a devDependency, so an install has no runtime and the launcher hands it to cli_core.ts; RC24–RC26 hold that entry over the tree, and this holds it over what `files` ships — the allowlist an install actually has, where a module reached and not shipped is `Cannot find module` and a module reached that links the runtime is the same',
    );

    // CUR114
    const full = coreClosureFrom(population, ['cli.ts']);
    const linkers = linkersOf(population);
    const unreached = linkers.filter((module) => !full.modules.includes(module));
    const probes114 = unreached.map((module) => `${module} imports spine-core and cli.ts does not reach it, so the full entry does not run what it links`);
    if (linkers.length === 0) probes114.push('no shipped module imports spine-core, so there is no round trip for the full entry to reach');
    const extra = 'src/planted_linker.ts';
    const withExtra = new Map(population).set(extra, "import { Skeleton } from '@esotericsoftware/spine-core';\nexport const planted = Skeleton;\n");
    const extraUnreached = linkersOf(withExtra).filter((module) => !coreClosureFrom(withExtra, ['cli.ts']).modules.includes(module));
    if (!extraUnreached.includes(extra)) probes114.push('a shipped module linking the runtime that cli.ts does not reach was not named');
    const held114 = probes114.length === 0;
    say(
      'CUR114_THE_ENTRY_A_CLONE_RUNS_REACHES_EVERY_SHIPPED_MODULE_THAT_LINKS_SPINE_CORE',
      held114,
      probeDetail(
        held114,
        probes114,
        `cli.ts's static closure within \`files\` is ${full.modules.length} module(s) and reaches all ${linkers.length} shipped linker(s) [${linkers.join(', ')}] — the round trip a clone and CI run, and the launcher's choice when the runtime resolves; a planted linker it does not reach is named`,
      ),
      'issue #1061: the launcher runs cli.ts exactly when spine-core resolves, so the promise that a clone and CI still round-trip every build is the promise that cli.ts reaches every module linking the runtime — a linker nothing reaches is dead weight in the package and a gate nobody runs',
    );

    // CUR115
    const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { dependencies?: Record<string, string>; devDependencies?: Record<string, string>; bin?: Record<string, string> };
    const RUNTIME = '@esotericsoftware/spine-core';
    const lock = readFileSync(join(root, 'bun.lock'), 'utf8');
    const pinned = new RegExp(`"${RUNTIME.replace('/', '\\/')}": \\["${RUNTIME.replace('/', '\\/')}@([^"]+)"`).exec(lock)?.[1] ?? null;
    const probes115: string[] = [];
    if (manifest.dependencies !== undefined && RUNTIME in manifest.dependencies) probes115.push(`package.json declares ${RUNTIME} in dependencies, so every install fetches it`);
    const declared = manifest.devDependencies?.[RUNTIME];
    if (declared === undefined) probes115.push(`package.json declares no ${RUNTIME} devDependency, so a clone and CI would have no round trip`);
    else if (pinned === null || declared !== pinned) probes115.push(`package.json pins ${RUNTIME} at ${JSON.stringify(declared)} and bun.lock resolves ${JSON.stringify(pinned)}`);
    const launcher = manifest.bin?.rigc;
    let launcherLine = 'not run: no `node` on PATH (the launcher suite says so)';
    if (launcher === undefined) probes115.push('package.json names no `rigc` bin');
    else if (firstOnPath('node') !== null) {
      const nodeBin = join(firstOnPath('node') as string, 'node');
      const work = mkdtempSync(join(harnessTemp(), 'rigc-cur115-'));
      const tree = (name: string, runtime: boolean, drop?: string): string => {
        const at = absentTree(join(work, name));
        mkdirSync(join(at, 'bin'), { recursive: true });
        cpSync(join(root, launcher), join(at, launcher));
        if (runtime) {
          mkdirSync(join(at, 'node_modules', '@esotericsoftware'), { recursive: true });
          symlinkSync(join(root, 'node_modules', '@esotericsoftware', 'spine-core'), join(at, 'node_modules', '@esotericsoftware', 'spine-core'), 'dir');
        }
        if (drop !== undefined) rmSync(join(at, drop));
        return at;
      };
      const version = (JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { version: string }).version;
      const installed = (JSON.parse(readFileSync(join(root, 'node_modules', '@esotericsoftware', 'spine-core', 'package.json'), 'utf8')) as { version?: string }).version;
      const runIn = (at: string, env?: Record<string, string>): { status: number | null; stdout: string; stderr: string } => {
        const r = spawnSync(nodeBin, [join(at, launcher), '--version'], { cwd: work, encoding: 'utf8', env: { ...process.env, ...env } });
        return { status: r.status, stdout: r.stdout, stderr: r.stderr };
      };
      const absent = runIn(tree('absent', false));
      const present = runIn(tree('present', true));
      // Whatever an environment says, the choice is the resolution's: the absent tree under a variable naming the full entry still runs the core one.
      const urged = runIn(join(work, 'absent'), { RIGC_ENTRY: 'cli.ts', RIGC_FULL: '1' });
      const noCore = runIn(tree('nocore', false, 'cli_core.ts'));
      if (absent.status !== 0 || absent.stdout !== `${version}\n` || !absent.stderr.includes(`entry: cli_core.ts — ${RUNTIME} absent`)) probes115.push(`with ${RUNTIME} absent the launcher exited ${absent.status} printing ${JSON.stringify(absent.stdout)} / ${JSON.stringify(absent.stderr.trim())}`);
      if (present.status !== 0 || present.stdout !== `${version}\n` || present.stderr.trim() !== `entry: cli.ts — ${RUNTIME} ${installed} present`) probes115.push(`with ${RUNTIME} beside it the launcher exited ${present.status} printing ${JSON.stringify(present.stdout)} / ${JSON.stringify(present.stderr.trim())}`);
      if (urged.stderr !== absent.stderr || urged.stdout !== absent.stdout) probes115.push(`an environment naming the full entry changed what the launcher ran: ${JSON.stringify(urged.stderr.trim())}`);
      if (noCore.status === 0 || noCore.stdout.includes(version)) probes115.push(`with ${RUNTIME} absent and cli_core.ts removed the launcher exited ${noCore.status} printing ${JSON.stringify(noCore.stdout)} — it fell back to an entry rather than failing`);
      launcherLine = `${launcher} under node in a copy with an empty node_modules: stdout ${JSON.stringify(absent.stdout.trim())}, stderr ${JSON.stringify(absent.stderr.trim())}; with the runtime linked beside it: ${JSON.stringify(present.stderr.trim())}; an environment naming the full entry changes nothing; with cli_core.ts gone it exits ${noCore.status}`;
      rmSync(work, { recursive: true, force: true });
    }
    const held115 = probes115.length === 0;
    say(
      'CUR115_THE_RUNTIME_IS_A_DEVDEPENDENCY_AND_THE_LAUNCHER_CHOOSES_ITS_ENTRY_BY_RESOLUTION_ALONE',
      held115,
      probeDetail(
        held115,
        probes115,
        `package.json declares ${RUNTIME} only as a devDependency, at ${JSON.stringify(declared)}, the version bun.lock resolves; ${launcherLine}`,
      ),
      'issue #1061: the owner settled 2.0.0 as one package whose install carries no runtime — the round trip stays what a clone and CI run, so the dependency moves to devDependencies, and the launcher is the one place that decides which entry an install runs; a choice anything but resolution could flip would be a bypass of the 🔒 invariant spelled as a variable',
    );

    // The checked consumer gets one explicit entry, not the implementation's wider namespace (#1561).
    {
      const functions = ['loadCandidate', 'throughPoser', 'sampleAnimation', 'sampleSetupPose', 'pageFor', 'projector', 'rasterisePiece', 'renderFrame'] as const;
      const failures = ['CandidateAtlasError', 'CandidatePairError', 'PoserChoiceError', 'SlotSubsetError', 'SpineRuntimeError', 'CoreInputError'];
      const expected = [...functions, ...failures].sort();
      const exportsMap = (JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { exports: Record<string, string> }).exports;
      const target = exportsMap['./render-shared'];
      const entry = (target ?? '').replace(/^\.\//, '');
      const population = entryPopulation(root);
      const text = population.get(entry) ?? '';
      const namesFaults = (source: string): string[] => {
        const file = ts.createSourceFile('read-entry.ts', source, ts.ScriptTarget.Latest, true);
        const names: string[] = [];
        const faults: string[] = [];
        for (const node of file.statements) {
          if (ts.isExportDeclaration(node) && !node.isTypeOnly) {
            if (node.exportClause === undefined || !ts.isNamedExports(node.exportClause)) faults.push('wildcard value export');
            else for (const item of node.exportClause.elements) if (!item.isTypeOnly) names.push(item.name.text);
          }
        }
        if (JSON.stringify(names.sort()) !== JSON.stringify(expected)) faults.push('value exports differ from the agreed reads and failures');
        return faults;
      };
      const live = namesFaults(text);
      const faults = [...live];
      if (target !== './src/render_read.ts') faults.push(`./render-shared maps to ${JSON.stringify(target)}`);
      if (JSON.stringify(Object.keys(rendererReads).sort()) !== JSON.stringify(expected)) faults.push('actual namespace differs');
      for (const name of functions) if (rendererReads[name] !== rendererImplementation[name]) faults.push(`${name} is not the official implementation`);
      const closure = coreClosureFrom(population, [entry]);
      faults.push(...closure.problems, ...closure.linkers.map((l) => `runtime reached: ${l.chain.join(' > ')}`));
      if (namesFaults(text + "\nexport * from './render_shared.ts';").length === 0) faults.push('wildcard export plant escaped');
      if (namesFaults(text + "\nexport { fill } from './render_shared.ts';").length === 0) faults.push('extra export plant escaped');
      if (namesFaults(text + "\nexport type { Frame as ReadFrame } from './render_shared.ts';").length !== 0) faults.push('type-only edge refused');
      const valuePlant = coreClosureFrom(plantedInto(population, entry, "import { Skeleton } from '@esotericsoftware/spine-core';"), [entry]);
      const typePlant = coreClosureFrom(plantedInto(population, entry, "import type { Skeleton } from '@esotericsoftware/spine-core';"), [entry]);
      if (valuePlant.linkers.length === 0 || typePlant.linkers.length !== 0) faults.push('runtime value/type edge was not distinguished');
      say('CUR135_RENDER_SHARED_PROMISE_IS_EXPLICIT_AND_USES_THE_OFFICIAL_RUNTIME_FREE_READS', faults.length === 0,
        probeDetail(faults.length === 0, faults, `./render-shared names exactly eight reads and their failure classes; ${closure.modules.length} value modules reach no Spine import; wildcard/extra-export/runtime plants caught, type-only edge accepted; installed calls are held by stock smoke`),
        'issue #1561: transport courtesy does not promise an API; the checked consumer needs the official chooser, samplers and raster reads without eagerly importing the optional runtime');
    }

    // CUR123 — the entry a browser player links reaches only the core (issue #1275).
    //
    // `rig-c/core` is promised to bundle for a browser with no node polyfill, and
    // what makes that true is a property of the entry's static closure: its value
    // modules live under src/core/ plus src/errors.ts, the shared compiler
    // error class f32 can throw. The error module may name only the DroppedState
    // type from src/types/compile-metadata.ts. The core may name src/model.ts as a type, which
    // a bundler erases — model.ts itself
    // imports `node:crypto`, so a value import of it would carry node into the
    // browser. The same closure walk as CUR113, from a smaller root, over src/
    // read off the disk (a file not yet committed included). The install smoke
    // measures the bundle; this names the module that would break it, before a
    // pack. The entry is read from package.json's `exports`, not spelled here.
    {
      const exportsMap = (JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { exports?: Record<string, string> }).exports ?? {};
      const target = exportsMap['./core'];
      const entry = target === undefined ? '' : target.replace(/^\.\//, '');
      const TYPE_EXCEPTION = 'src/model.ts';
      const ERROR_LEAF = 'src/errors.ts';
      const ERROR_TYPES = './types/compile-metadata.ts';
      const corePopulation = srcPopulation(root);
      const closureFaults = (pop: ReadonlyMap<string, string>): { modules: string[]; typeOnly: string[]; faults: string[] } => {
        const faults: string[] = [];
        if (entry === '' || !pop.has(entry)) {
          faults.push(`package.json's exports maps ./core to ${JSON.stringify(target)}, which is not a module under src/`);
          return { modules: [], typeOnly: [], faults };
        }
        const closure = coreClosureFrom(pop, [entry]);
        const chain = (module: string): string => {
          const out: string[] = [];
          for (let at: string | null = module; at !== null; at = closure.via.get(at) ?? null) out.unshift(at);
          return out.join(' > ');
        };
        faults.push(...closure.problems);
        const typeOnly = new Set<string>();
        for (const module of closure.modules) {
          if (module !== ERROR_LEAF && !module.startsWith('src/core/')) faults.push(`🔒 ${module} is outside src/core/ and ./core reaches it by value: ${chain(module)}`);
          for (const { spec, typeOnly: isType } of specifiersOf(codeOnly(pop.get(module) ?? ''))) {
            if (module === ERROR_LEAF && (!isType || spec !== ERROR_TYPES)) {
              faults.push(`${ERROR_LEAF} links "${spec}", and the browser entry requires it to be a value leaf`);
            }
            if (!spec.startsWith('.')) {
              if (!isType) faults.push(`🔒 ${module} imports "${spec}" by value, and ./core reaches it: ${chain(module)}`);
              continue;
            }
            if (!isType) continue;
            const reached = join(dirname(module), spec).split('\\').join('/');
            if (reached.startsWith('src/core/') || (module === ERROR_LEAF && spec === ERROR_TYPES)) continue;
            typeOnly.add(reached);
            if (reached !== TYPE_EXCEPTION) faults.push(`${module} type-imports ${reached}, and the one module outside src/core/ the entry's closure may name, as a type, is ${TYPE_EXCEPTION}`);
          }
        }
        return { modules: closure.modules, typeOnly: [...typeOnly].sort(), faults };
      };
      const live123 = closureFaults(corePopulation);
      const probes123 = [...live123.faults];
      // The plants, each on a copy of the population, each into the deepest closure member other than the entry.
      const member123 = live123.modules.filter((m) => m !== entry).sort((a, b) => b.split('/').length - a.split('/').length || a.localeCompare(b))[0];
      const from = posix.dirname(member123 ?? entry);
      const plants123: Array<[string, string, string]> = [
        ['a value import of src/model.ts', `import { spineFileSha256 as planted } from '${posix.relative(from, TYPE_EXCEPTION)}';`, `${TYPE_EXCEPTION} is outside src/core/`],
        ['a node builtin', "import { readFileSync as planted } from 'node:fs';", 'imports "node:fs" by value'],
        ['a package', "import { Skeleton as planted } from '@esotericsoftware/spine-core';", 'imports "@esotericsoftware/spine-core" by value'],
        ['a type import of a module other than src/model.ts', `import type { CompileError as Planted } from '${posix.relative(from, ERROR_LEAF)}';`, 'type-imports src/errors.ts'],
      ];
      const caught123: string[] = [];
      if (member123 === undefined) probes123.push('./core reaches no module but itself, so the plants have nowhere to go');
      else {
        for (const [label, line, mustSay] of plants123) {
          const raised = closureFaults(plantedInto(corePopulation, member123, line)).faults.filter((f) => !live123.faults.includes(f));
          if (!raised.some((f) => f.includes(mustSay))) probes123.push(`${label} planted in ${member123} raised [${raised.join('; ')}], none saying "${mustSay}"`);
          else caught123.push(label);
        }
      }
      const leafPlant = closureFaults(plantedInto(corePopulation, ERROR_LEAF, "import { f32 } from './core/float32.ts';"));
      if (!leafPlant.faults.some((fault) => fault.includes('requires it to be a value leaf'))) {
        probes123.push('the error leaf accepted a value edge back into the core');
      }
      const typeCycle = closureFaults(plantedInto(corePopulation, ERROR_LEAF, "import type { DroppedState as Planted } from './types.ts';"));
      if (!typeCycle.faults.some((fault) => fault.includes('src/errors.ts links "./types.ts"'))) {
        probes123.push('the error leaf accepted a type edge back through the motion and model declarations');
      }
      const held123 = probes123.length === 0 && live123.modules.length > 1;
      say(
        'CUR123_THE_CORE_ENTRY_REACHES_ONLY_THE_CORE_BY_VALUE_AND_MODEL_TS_ONLY_AS_A_TYPE',
        held123,
        probeDetail(
          held123,
          probes123,
          `./core is ${entry}; its static value closure over src/ read off the disk is ${live123.modules.length} module(s), under src/core/ or the compiler error leaf [${live123.modules.join(', ')}], none importing a package or a node builtin by value; ` +
            `outside the core and the error leaf it names [${live123.typeOnly.join(', ')}], as a type; planted in ${member123 ?? '(none)'}, ${caught123.length} of ${plants123.length} are named — ${caught123.join('; ')}; error leaf value-import plant refused`,
        ),
        'issue #1275: rig-c/core is the entry a runtime-free web player bundles for a browser, so it may reach nothing a browser lacks — src/model.ts imports node:crypto and is admitted only as a type, which the bundler erases; the install smoke bundles it and this names the module that would break that before a pack',
      );
    }

    // CUR136 — the runtime poser's entry a browser player links reaches only the runtime and the core (issue #1591).
    //
    // `rig-c/runtime` (experimental) is play's in-place poser, so it carries the
    // promise `rig-c/core` carries: bundled for a browser, it may reach nothing a
    // browser lacks. The same walk as CUR123 over its closure, read off the
    // disk: every module it reaches by value is under src/runtime/ or src/core/,
    // none names a package or a node builtin by value, and outside those two it
    // names only src/model.ts, as a type. The entry is read from `exports`.
    {
      const exportsMap = (JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { exports?: Record<string, string> }).exports ?? {};
      const target = exportsMap['./runtime'];
      const entry = target === undefined ? '' : target.replace(/^\.\//, '');
      const TYPE_EXCEPTION = 'src/model.ts';
      const inside = (m: string): boolean => m.startsWith('src/runtime/') || m.startsWith('src/core/');
      const runtimePopulation = srcPopulation(root);
      const faultsOf = (pop: ReadonlyMap<string, string>): { modules: string[]; faults: string[] } => {
        const faults: string[] = [];
        if (entry === '' || !pop.has(entry)) return { modules: [], faults: [`package.json's exports maps ./runtime to ${JSON.stringify(target)}, which is not a module under src/`] };
        const closure = coreClosureFrom(pop, [entry]);
        faults.push(...closure.problems);
        for (const module of closure.modules) {
          if (!inside(module)) faults.push(`🔒 ${module} is outside src/runtime/ and src/core/, and ./runtime reaches it by value`);
          for (const { spec, typeOnly: isType } of specifiersOf(codeOnly(pop.get(module) ?? ''))) {
            if (!spec.startsWith('.')) {
              if (!isType) faults.push(`🔒 ${module} imports "${spec}" by value, and ./runtime reaches it`);
              continue;
            }
            const reached = join(dirname(module), spec).split('\\').join('/');
            if (isType && !inside(reached) && reached !== TYPE_EXCEPTION) faults.push(`${module} type-imports ${reached}, and the one module outside src/runtime/ and src/core/ the entry may name, as a type, is ${TYPE_EXCEPTION}`);
          }
        }
        return { modules: closure.modules, faults };
      };
      const live136 = faultsOf(runtimePopulation);
      const probes136 = [...live136.faults];
      if (!live136.modules.some((m) => m.startsWith('src/runtime/')) || !live136.modules.some((m) => m.startsWith('src/core/'))) probes136.push(`./runtime's closure is [${live136.modules.join(', ')}], which does not reach both the runtime and the core it reads`);
      const plants136: Array<[string, string, string]> = [
        ['a node builtin', "import { readFileSync as planted } from 'node:fs';", 'imports "node:fs" by value'],
        ['the Spine runtime package', "import { Skeleton as planted } from '@esotericsoftware/spine-core';", 'imports "@esotericsoftware/spine-core" by value'],
        ['a value import of src/model.ts', "import { spineFileSha256 as planted } from '../model.ts';", `${TYPE_EXCEPTION} is outside`],
      ];
      const caught136: string[] = [];
      for (const [label, line, mustSay] of plants136) {
        const raised = faultsOf(plantedInto(runtimePopulation, 'src/runtime/pose.ts', line)).faults.filter((f) => !live136.faults.includes(f));
        if (!raised.some((f) => f.includes(mustSay))) probes136.push(`${label} planted in src/runtime/pose.ts raised [${raised.join('; ')}], none saying "${mustSay}"`);
        else caught136.push(label);
      }
      const held136 = probes136.length === 0;
      say(
        'CUR136_THE_RUNTIME_ENTRY_REACHES_ONLY_THE_RUNTIME_AND_THE_CORE_BY_VALUE_AND_MODEL_TS_ONLY_AS_A_TYPE',
        held136,
        probeDetail(held136, probes136, `./runtime is ${entry}; its static value closure over src/ read off the disk is ${live136.modules.length} module(s), every one under src/runtime/ or src/core/, none importing a package or a node builtin by value; planted in src/runtime/pose.ts, ${caught136.length} of ${plants136.length} are named — ${caught136.join('; ')}`),
        'issue #1591: rig-c/runtime is the in-place poser a browser player (play#200) bundles, so it carries rig-c/core\'s promise — nothing a browser lacks; the entry is experimental, the browser rule is not',
      );
    }

    // CUR117 — RELEASING.md's row of the commands an install without the
    // runtime runs is the set the command table derives (issue #1178). At
    // v2.12.0 the row listed eight while `bun cli_core.ts --help` listed ten —
    // `build` (#1060) and `repack` (#1177) have bodies on that entry — because
    // nothing read it. The set is read off
    // `COMMANDS` by the rule `entryCommands` applies — a `runtime` of `false`, or
    // one carrying a `core` body — and the row's commands are its backticked
    // lowercase words after the entry's own name, so the parenthesis beside them
    // (`A00_ROUNDTRIP_PARSE`) is not one. Both directions, each difference named.
    {
      const ROW = '| no `@esotericsoftware/spine-core`';
      const derived = COMMANDS.filter((doc) => doc.runtime === false || doc.runtime.core !== undefined).map((doc) => doc.name);
      const rowFaults = (doc: string): { faults: string[]; listed: string[] } => {
        const rows = doc.split('\n').filter((line) => line.startsWith(ROW));
        if (rows.length !== 1) return { faults: [`RELEASING.md has ${rows.length} row(s) starting \`${ROW}\` where one was required, so there is no single statement to read`], listed: [] };
        const cell = rows[0].split('|')[2] ?? '';
        const tokens = [...cell.matchAll(/`([^`]+)`/g)].map((found) => found[1]);
        if (tokens[0] !== 'cli_core.ts') return { faults: [`the row's second cell names ${JSON.stringify(tokens[0] ?? '(nothing)')} first, and the entry an install runs, cli_core.ts, was required`], listed: [] };
        const listed = [...new Set(tokens.slice(1).filter((token) => /^[a-z][a-z0-9-]*$/.test(token)))];
        const faults: string[] = [];
        for (const name of derived.filter((n) => !listed.includes(n))) faults.push(`\`${name}\` runs on cli_core.ts by the command table and the row does not list it`);
        for (const name of listed.filter((n) => !derived.includes(n))) {
          faults.push(COMMANDS.some((doc) => doc.name === name) ? `the row lists \`${name}\`, which the command table marks as needing the runtime with no body on cli_core.ts, so an install refuses it` : `the row lists \`${name}\`, which is not a command`);
        }
        return { faults, listed };
      };
      const releasing = readFileSync(join(root, 'RELEASING.md'), 'utf8');
      const live117 = rowFaults(releasing);
      const probes117 = [...live117.faults];
      const viaEntry = entryCommands(false).map((doc) => doc.name);
      if (viaEntry.join(',') !== derived.join(',')) probes117.push(`the rule read here gives [${derived.join(', ')}] and entryCommands(false) gives [${viaEntry.join(', ')}], so this control reads a different set from the one the entry runs`);
      if (derived.length === 0) probes117.push('the command table derives no command for cli_core.ts, so the row has nothing to be held to');
      // The plants, derived from the live row and the table rather than typed:
      // the row's last command dropped, and the first command the table keeps
      // off the entry (validate, today) added after the entry's name.
      const row = releasing.split('\n').find((line) => line.startsWith(ROW)) ?? '';
      const last = live117.listed[live117.listed.length - 1];
      const outsider = COMMANDS.find((doc) => !derived.includes(doc.name))?.name;
      const plants117: Array<{ what: string; name: string | undefined; doc: string | null }> = [
        { what: 'a command dropped from the row', name: last, doc: last === undefined || !row.includes(`, \`${last}\``) ? null : releasing.replace(row, row.replace(`, \`${last}\``, '')) },
        { what: 'a command added to the row', name: outsider, doc: outsider === undefined ? null : releasing.replace(row, row.replace('`cli_core.ts` — ', `\`cli_core.ts\` — \`${outsider}\`, `)) },
      ];
      const plantCases117: string[] = [];
      for (const plant of plants117) {
        if (plant.doc === null || plant.name === undefined || plant.doc === releasing) {
          probes117.push(`"${plant.what}": the edit found nothing to change, so this plant was never made`);
          continue;
        }
        const raised = rowFaults(plant.doc).faults.filter((f) => !live117.faults.includes(f));
        const named = raised.find((f) => f.includes(`\`${plant.name}\``));
        if (named === undefined) probes117.push(`"${plant.what}" (\`${plant.name}\`) was planted and raised [${raised.join('; ')}], none naming it`);
        else plantCases117.push(`${plant.what} -> ${named}`);
      }
      const held117 = probes117.length === 0;
      say(
        'CUR117_RELEASINGS_ROW_OF_CORE_ENTRY_COMMANDS_IS_THE_SET_THE_COMMAND_TABLE_DERIVES',
        held117,
        probeDetail(
          held117,
          probes117,
          `RELEASING.md's row for an install without the runtime lists the ${live117.listed.length} command(s) [${live117.listed.join(', ')}] and the command table derives the same ${derived.length} for cli_core.ts, as entryCommands(false) does; ` +
            `over ${plantCases117.length} plant(s): ${plantCases117.join('; ')}`,
        ),
        'issue #1178: the row listed eight commands while `bun cli_core.ts --help` listed ten — `build` and `repack` had bodies on that entry and the document an installer reads said they were refused',
      );
    }

    // CUR118 — every code a build report prints, on either entry, has exactly one
    // row in docs/AUTHORING.md §5.2, and every row there is a code one of them
    // prints (issue #1183). At v2.12.0 the core entry's build printed
    // `A00_MODEL_READ` and `A00_MODEL_REGIONS_ON_PAGES` — the model side's own
    // parse rules, outside the registry — and the guide that maps each named
    // failure to the file to change had no row for either, because nothing held
    // the table to anything: not to the registry, and not to the model side.
    // What each entry prints is read, not listed: `cli.ts build`'s report is
    // `validate()`'s, whose rows partition the registry (`S09`, and CUR01's
    // `reached`); `cli_core.ts build`'s is the live core report `currencyTruth`
    // ran, held there to MODEL_SIDE_CODES and the round trip's own codes. The
    // profile column is held too, derived from the code's kind the way the
    // harness excludes it: validity runs under both, the other two are named.
    {
      const GUIDE118 = 'docs/AUTHORING.md';
      const guide118 = readFileSync(join(root, GUIDE118), 'utf8');
      const kindOf118: Readonly<Record<string, string>> = { ...ASSERTION_KIND, ...MODEL_PARSE_KIND };
      const columnOf118 = (kind: string | undefined): string | null => (kind === undefined ? null : kind === 'validity' ? 'both' : kind);
      const entries118: ReadonlyArray<readonly [string, readonly string[]]> = [
        ['cli.ts build', [...ASSERTION_NAMES]],
        ['cli_core.ts build', truth.core.codes],
      ];
      /** §5.2's table rows whose first cell is one code: the code, its profile cell, and the line. */
      const rowsOf118 = (text: string): Array<{ code: string; profile: string; line: number }> => {
        const lines = text.split('\n');
        const start = lines.findIndex((line) => line.startsWith('### 5.2 '));
        if (start < 0) return [];
        const after = lines.findIndex((line, k) => k > start && /^#{1,3} /.test(line));
        const out: Array<{ code: string; profile: string; line: number }> = [];
        for (let k = start + 1; k < (after < 0 ? lines.length : after); k++) {
          const row = /^\| (?:<a id="[^"]*"><\/a>)?`([A-Z]\d\d_[A-Z\d_]+)` \| ([^|]*?) \|/.exec(lines[k]);
          if (row !== null) out.push({ code: row[1], profile: row[2].replace('◑', '').trim(), line: k + 1 });
        }
        return out;
      };
      const faults118 = (text: string, printed: ReadonlyArray<readonly [string, readonly string[]]>): string[] => {
        const rows = rowsOf118(text);
        const codes = [...new Set(printed.flatMap(([, list]) => list))].sort();
        const faults: string[] = [];
        for (const code of codes) {
          const mine = rows.filter((row) => row.code === code);
          const by = printed.filter(([, list]) => list.includes(code)).map(([entry]) => entry).join(' and ');
          if (mine.length === 0) faults.push(`\`${code}\` is printed by ${by} and ${GUIDE118} §5.2 has no row for it`);
          else if (mine.length > 1) faults.push(`\`${code}\` is printed by ${by} and ${GUIDE118} §5.2 has ${mine.length} rows for it (lines ${mine.map((row) => row.line).join(', ')})`);
        }
        for (const row of rows) {
          if (!codes.includes(row.code)) {
            faults.push(`${GUIDE118}:${row.line} is a §5.2 row for \`${row.code}\`, which neither entry's build report prints`);
            continue;
          }
          const want = columnOf118(kindOf118[row.code]);
          if (want === null) faults.push(`${GUIDE118}:${row.line} \`${row.code}\` has no kind in ASSERTION_KIND or MODEL_PARSE_KIND, so its profile column cannot be derived`);
          else if (row.profile !== want) faults.push(`${GUIDE118}:${row.line} files \`${row.code}\` under "${row.profile}", and its kind (${kindOf118[row.code]}) runs it under "${want}"`);
        }
        return faults;
      };
      const live118 = faults118(guide118, entries118);
      const rows118 = rowsOf118(guide118);
      const printed118 = [...new Set(entries118.flatMap(([, list]) => list))];
      const probes118 = [
        ...live118,
        ...floorProbes(
          [
            [rows118.length, printed118.length, `${rows118.length} §5.2 row(s) read against ${printed118.length} printed code(s)`],
            [truth.core.codes.filter((code) => !ASSERTION_NAMES.includes(code)).length, 1, 'the core report printed no code outside the registry'],
          ],
          'so the table was not read the way this control reads it, or the core report was not the one it describes',
        ),
      ];
      // The plants, derived rather than typed: a code joining the model side's
      // list with no row, and a copy of the first row filed under a code neither
      // entry prints.
      const PLANTED_CODE = `${MODEL_SIDE_CODES[0]}_PLANTED_BY_CUR118`;
      const firstRow = guide118.split('\n').find((_line, k) => rows118.length > 0 && k + 1 === rows118[0].line) ?? '';
      const PLANTED_ROW = `${rows118[0]?.code ?? 'A00'}_ROW_PLANTED_BY_CUR118`;
      const plants118: Array<{ what: string; name: string; faults: string[] | null }> = [
        { what: 'a code added to the model side with no row', name: PLANTED_CODE, faults: faults118(guide118, [entries118[0], ['cli_core.ts build', [...entries118[1][1], PLANTED_CODE]]]) },
        {
          what: 'a row for a code neither entry prints',
          name: PLANTED_ROW,
          faults: firstRow === '' ? null : faults118(guide118.replace(firstRow, () => `${firstRow}\n${firstRow.replace(`\`${rows118[0].code}\``, () => `\`${PLANTED_ROW}\``)}`), entries118),
        },
      ];
      const plantCases118: string[] = [];
      for (const plant of plants118) {
        if (plant.faults === null) {
          probes118.push(`"${plant.what}": the guide had no row to copy, so this plant was never made`);
          continue;
        }
        const raised = plant.faults.filter((f) => !live118.includes(f));
        const named = raised.find((f) => f.includes(`\`${plant.name}\``));
        if (raised.length !== 1 || named === undefined) probes118.push(`"${plant.what}" (\`${plant.name}\`) raised [${raised.join('; ')}], where one fault naming it was required`);
        else plantCases118.push(`${plant.what} -> ${named}`);
      }
      const held118 = probes118.length === 0;
      say(
        'CUR118_EVERY_CODE_EITHER_ENTRYS_BUILD_REPORT_PRINTS_HAS_EXACTLY_ONE_GUIDE_ROW_AND_EVERY_ROW_IS_ONE',
        held118,
        probeDetail(
          held118,
          probes118,
          `${GUIDE118} §5.2 has ${rows118.length} row(s), one for each of the ${printed118.length} code(s) a build report prints — the ${ASSERTION_NAMES.length} of cli.ts build's ` +
            `and the ${truth.core.codes.length} of cli_core.ts build's, ${truth.core.codes.filter((code) => !ASSERTION_NAMES.includes(code)).length} of them outside the registry ` +
            `[${truth.core.codes.filter((code) => !ASSERTION_NAMES.includes(code)).join(', ')}] — each filed under the profile its kind runs it in; ` +
            `over ${plantCases118.length} plant(s): ${plantCases118.join('; ')}`,
        ),
        'issue #1183: the core entry printed two rules no shipped document named, so an agent meeting either as a FAIL on an install had no row to read — and the guide is the only map from a named failure to the file that has to change',
      );
    }
  }
}
