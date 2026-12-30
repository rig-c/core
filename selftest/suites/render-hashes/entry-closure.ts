import { probeDetail } from '../../support/report.ts';
import { codeOnly } from '../../support/code-only.ts';
import { specifiersOf } from '../../support/core-source-scan.ts';
import { runCli } from '../../support/run-cli.ts';
import { ROOT } from '../../support/root.ts';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { MODEL_DOCUMENT_FILE } from '../../../src/model.ts';
import { COMMANDS, entryCommands } from '../../../src/cli/shared.ts';
import { CORE_COMMAND_RUNS, CORE_ENTRY_RUNS } from '../../../src/cli/core_commands.ts';
import { SPINE_COMMAND_RUNS } from '../../../src/cli/spine_commands.ts';
import { SPINE_SIDE_ABSENT } from '../../../src/spine_side.ts';
import { entryPopulation } from '../currency.ts';
import { absentTree, runEntryIn } from '../../support/entry-probes.ts';
import type { Gallery } from './gallery.ts';
import type { RunInParallel, ParallelUnit, UnitResult } from './hash-command.ts';
import { digestDifferences, dirDigests } from './digests.ts';

// ---------------------------------------------------------------------------
// an entry with the package absent (issue #1052) — RC24–RC26's instruments
// ---------------------------------------------------------------------------

/**
 * The static closure of `entry` over `population`: every module it reaches by
 * a value import, re-export or side-effect import (comments are not code; an
 * `import type` links nothing and is not followed), and each reached module
 * that imports `@esotericsoftware/spine-core` as a value, with the shortest
 * chain of modules that reaches it.
 */
function entryClosure(population: ReadonlyMap<string, string>, entry: string): { modules: string[]; linkers: Array<{ module: string; chain: string[] }> } {
  const via = new Map<string, string | null>([[entry, null]]);
  const queue = [entry];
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
  return { modules: [...via.keys()].filter((m) => population.has(m)).sort(), linkers };
}

/**
 * Each command's `runtime` mark held to the import graph: the module that
 * registers its body (`CORE_COMMAND_RUNS` in `src/cli/core_commands.ts`,
 * `SPINE_COMMAND_RUNS` in `src/cli/spine_commands.ts`) and whether that
 * module's closure reaches spine-core. A command marked `false` whose module
 * reaches it, one marked with a need whose module reaches none, and one no
 * module (or both) registers are faults, each named.
 */
function runtimeMarkFaults(
  docs: ReadonlyArray<{ name: string; runtime: false | { for: string; core?: unknown } }>,
  population: ReadonlyMap<string, string>,
): { faults: string[]; core: string[]; spine: string[]; both: string[] } {
  const registrars: Array<[string, Readonly<Record<string, unknown>>]> = [
    ['src/cli/core_commands.ts', CORE_COMMAND_RUNS],
    ['src/cli/spine_commands.ts', SPINE_COMMAND_RUNS],
  ];
  const reach = new Map(registrars.map(([module]) => [module, entryClosure(population, module).linkers] as const));
  const faults: string[] = [];
  const core: string[] = [];
  const spine: string[] = [];
  // A command with a body of its own in the entry that links none of the runtime (`runtime.core`, issue #1060) is
  // registered there by `CORE_ENTRY_RUNS`, whose module is the core one: marked and registered, both or neither.
  const both: string[] = [];
  const coreModuleLinks = reach.get('src/cli/core_commands.ts') ?? [];
  for (const doc of docs) {
    const marked = doc.runtime !== false && doc.runtime.core !== undefined;
    const registered = Object.prototype.hasOwnProperty.call(CORE_ENTRY_RUNS, doc.name);
    if (marked !== registered) faults.push(`${doc.name} ${marked ? 'states a second body and CORE_ENTRY_RUNS registers none' : 'is registered by CORE_ENTRY_RUNS and states no second body'}`);
    else if (marked && coreModuleLinks.length > 0) faults.push(`${doc.name}'s second body is registered by src/cli/core_commands.ts, which reaches spine-core: ${coreModuleLinks[0].chain.join(' > ')}`);
    else if (marked) both.push(doc.name);
  }
  for (const doc of docs) {
    const by = registrars.filter(([, runs]) => Object.prototype.hasOwnProperty.call(runs, doc.name)).map(([module]) => module);
    if (by.length !== 1) {
      faults.push(`${doc.name} is registered by ${by.length} module(s) [${by.join(', ')}], not one`);
      continue;
    }
    const linkers = reach.get(by[0]) ?? [];
    if (doc.runtime === false && linkers.length > 0) faults.push(`${doc.name} is marked runtime: false and ${by[0]} reaches spine-core: ${linkers[0].chain.join(' > ')}`);
    else if (doc.runtime !== false && linkers.length === 0) faults.push(`${doc.name} is marked as needing spine-core (${doc.runtime.for}) and ${by[0]} links none of it, so an entry without the runtime refuses it for nothing`);
    else (doc.runtime === false ? core : spine).push(doc.name);
  }
  return { faults, core, spine, both };
}

export function runEntryClosure({ work, say, galleryBuilds }: Gallery, inParallel: RunInParallel): void {
  // --- RC24–RC26: an entry that links nothing of spine-core (issue #1052) --
  //
  // RC11 makes the runtime unusable and shows what a command REACHES; it cannot
  // show what an entry LINKS, because the stub is a module the loader finds. So
  // RC24 builds the state the package is in when it is not installed — a copy
  // of what a checkout runs, with an `node_modules` of its own that holds
  // nothing (`absentTree`), never a write into a real one — and runs the second
  // entry there on the cheapest gallery build RC11 drew: `--help`, `--version`,
  // and `render`, `render --geometry`, `check`, `explain`, `pose` and `chainfit`,
  // each held to `cli.ts` in this tree (exit 0, the same lines, every file the
  // same bytes); an export, `--poser spine`, a fallback and a runtime command
  // refused by name. Its positive control is the full entry in the same copy,
  // which must fail to link naming the package — the proof the copy is the
  // absent state at all. RC25 reads the same fact off the disk without running
  // anything: the second entry's static closure, and the chain into a module
  // that imports the runtime where there is one. RC26 holds each command's
  // `runtime` mark to the closure of the module that registers its body.
  //
  // 💰 Cost: `pose` and `chainfit` are held on a narrowed search (two parts, a
  // scale and rotation window, `--anchor`, one pass) — the default search over
  // every part runs 13–40 s per entry on a gallery frame, and the PR of #1052
  // carries those runs in full. Everything else runs as a user types it.
  {
    const row = [...galleryBuilds].sort((x, y) => statSync(join(x.out, 'skeleton.json')).size - statSync(join(y.out, 'skeleton.json')).size || (x.name < y.name ? -1 : 1))[0];
    const spec = row === undefined ? '' : join(ROOT, row.name);
    const probes24: string[] = [];
    let figures24 = '';
    let held25 = false;
    let detail25 = '';
    const probes25: string[] = [];
    if (row === undefined || !existsSync(join(spec, 'rig.json')) || !existsSync(join(spec, 'parts'))) {
      probes24.push(`no gallery build with its spec beside it to run (${row?.name ?? 'none'})`);
    } else {
      const tree = absentTree(join(work, 'rc24-tree'));
      const full = runCli(['--version']);
      // The positive control: the absent state is real only if the full entry cannot link in it.
      const control = runEntryIn(tree, 'cli.ts', ['--version'], work);
      if (control.status !== 1 || !control.stderr.includes("Cannot find module '@esotericsoftware/spine-core'")) {
        probes24.push(`the copy is not the absent state: cli.ts --version there exited ${control.status} — ${JSON.stringify(control.stderr.trim().split('\n')[0] ?? '')}`);
      }
      const version = runEntryIn(tree, 'cli_core.ts', ['--version'], work);
      if (version.status !== 0 || version.stdout !== full.stdout) probes24.push(`cli_core.ts --version exited ${version.status} printing ${JSON.stringify(version.stdout.trim())}, not ${JSON.stringify(full.stdout.trim())} — ${JSON.stringify(version.stderr.trim().split('\n')[0] ?? '')}`);
      // --help: the commands whose `runtime` is false, every usage line of each, and none of any other.
      const help = runEntryIn(tree, 'cli_core.ts', ['--help'], work);
      const runs = entryCommands(false);
      // The commands the entry does not run: since issue #1060 `build` has a body in both, documented by its own lines here (RC32).
      const others = COMMANDS.filter((doc) => !runs.some((run) => run.name === doc.name));
      if (help.status !== 0) probes24.push(`cli_core.ts --help exited ${help.status}`);
      for (const doc of runs) for (const line of doc.usage) if (!help.stdout.includes(`  ${line}\n`)) probes24.push(`cli_core.ts --help leaves out ${doc.name}'s usage line ${JSON.stringify(line.slice(0, 60))}`);
      for (const doc of others) for (const line of doc.usage) if (help.stdout.includes(`  ${line}\n`)) probes24.push(`cli_core.ts --help prints ${doc.name}'s usage line, a command it does not run`);
      if (help.stdout.includes('--profile spine|rig-play:')) probes24.push('cli_core.ts --help prints the --profile paragraph, about commands it does not run');
      // The commands, each in both entries; `dir` stands for where the run writes.
      const parts = join(spec, 'parts');
      const two = join(work, 'rc24-two-parts');
      mkdirSync(two, { recursive: true });
      // The two smallest part images by their bytes — chosen by measurement, so no part is named here.
      for (const name of readdirSync(parts).filter((f) => f.endsWith('.png')).sort((x, y) => statSync(join(parts, x)).size - statSync(join(parts, y)).size || (x < y ? -1 : 1)).slice(0, 2)) cpSync(join(parts, name), join(two, name));
      const ref = join(work, 'rc24-reference');
      const refRun = runCli(['render', '--candidate', row.out, '--out', ref]);
      const firstSet = existsSync(ref) ? readdirSync(ref).filter((f) => statSync(join(ref, f)).isDirectory()).sort()[0] : undefined;
      const frame = firstSet === undefined ? '' : join(ref, firstSet, 'f0000.png');
      if (refRun.status !== 0 || !existsSync(frame)) probes24.push(`the reference render cli.ts drew for check, pose and chainfit exited ${refRun.status} with no ${frame || 'frame set'}`);
      const anchor = join(work, 'rc24-anchor.json');
      const cases: Array<{ name: string; args: (dir: string) => string[] }> = [
        { name: 'render', args: (dir) => ['render', '--candidate', row.out, '--max', '96', '--out', dir] },
        { name: 'render --geometry', args: (dir) => ['render', '--candidate', row.out, '--geometry', '--max', '96', '--out', dir] },
        { name: 'check', args: (dir) => ['check', '--candidate', row.out, '--frames', ref, '--json', join(dir, 'check.json')] },
        { name: 'explain', args: (dir) => ['explain', '--rig', join(spec, 'rig.json'), '--motion', join(spec, 'motion.json'), '--images', parts, '--out', dir] },
        { name: 'pose', args: (dir) => ['pose', '--images', two, '--frame', frame, '--scale', '0.45,0.6', '--rotation', '-20,20', '--out', join(dir, 'pose.json')] },
        { name: 'chainfit', args: (dir) => ['chainfit', '--candidate', row.out, '--images', parts, '--frame', frame, '--anchor', anchor, '--hinge', '-10,10', '--passes', '1', '--out', join(dir, 'chainfit.json')] },
      ];
      let files = 0;
      // ⚡ Issue #1128: each case's two runs write into their own directories and
      // read only what is already on disk — except `chainfit`, whose --anchor is
      // the pose the `pose` case's cli.ts run wrote. So every case but chainfit
      // runs through `inParallel`, the anchor is copied, then chainfit's pair
      // does; the loop below reads them in the order it always ran them.
      const caseDir = (side: 'full' | 'core', i: number): string => join(work, `rc24-${side}-${i}`);
      for (const i of cases.keys()) {
        mkdirSync(caseDir('full', i), { recursive: true });
        mkdirSync(caseDir('core', i), { recursive: true });
      }
      const pairUnits = (i: number): ParallelUnit[] => [
        { argv: [process.execPath, 'cli.ts', ...cases[i].args(caseDir('full', i))], cwd: ROOT },
        { argv: [process.execPath, join(tree, 'cli_core.ts'), ...cases[i].args(caseDir('core', i))], cwd: work, maxBuffer: 64 * 1024 * 1024 },
      ];
      const caseRuns = new Map<number, UnitResult[]>();
      const before = [...cases.keys()].filter((i) => cases[i].name !== 'chainfit');
      const firstRuns = inParallel(before.flatMap(pairUnits));
      before.forEach((i, k) => caseRuns.set(i, firstRuns.slice(2 * k, 2 * k + 2)));
      const poseAt = cases.findIndex((c) => c.name === 'pose');
      if (poseAt >= 0 && existsSync(join(caseDir('full', poseAt), 'pose.json'))) cpSync(join(caseDir('full', poseAt), 'pose.json'), anchor);
      const after = [...cases.keys()].filter((i) => cases[i].name === 'chainfit');
      const lastRuns = inParallel(after.flatMap(pairUnits));
      after.forEach((i, k) => caseRuns.set(i, lastRuns.slice(2 * k, 2 * k + 2)));
      for (const [i, c] of cases.entries()) {
        const a = caseDir('full', i);
        const b = caseDir('core', i);
        const pair = caseRuns.get(i);
        if (pair === undefined || pair.length !== 2) throw new Error(`RC24: case ${c.name} was handed to no batch`);
        const [twin, run] = pair;
        const fa = dirDigests(a);
        const fb = dirDigests(b);
        const differ = digestDifferences(fb, fa);
        files += fb.size;
        if (twin.status !== 0) probes24.push(`${c.name}: cli.ts exited ${twin.status} — ${JSON.stringify(twin.stderr.trim().split('\n')[0] ?? '')}`);
        else if (run.status !== 0) probes24.push(`${c.name}: cli_core.ts with the package absent exited ${run.status} — ${JSON.stringify(run.stderr.trim().split('\n')[0] ?? '')}`);
        else if (run.stdout.split(b).join('<out>') !== twin.stdout.split(a).join('<out>')) probes24.push(`${c.name}: cli_core.ts printed other lines than cli.ts`);
        else if (differ.length > 0 || fa.size !== fb.size) probes24.push(`${c.name}: cli_core.ts wrote other files than cli.ts: ${differ.join(', ') || `${fb.size} against ${fa.size}`}`);
      }
      // The refusals: an export (the build with its model document taken away), --poser spine, a fallback (the skeleton edited after the
      // build, so the core refuses the pair and the poser line would name spine-core), and a command whose body is the runtime's.
      const exportDir = join(work, 'rc24-export');
      cpSync(row.out, exportDir, { recursive: true });
      rmSync(join(exportDir, MODEL_DOCUMENT_FILE));
      const editedDir = join(work, 'rc24-edited');
      cpSync(row.out, editedDir, { recursive: true });
      writeFileSync(join(editedDir, 'skeleton.json'), `${readFileSync(join(editedDir, 'skeleton.json'), 'utf8')}\n`);
      const absentReason = `and the runtime could not be used: ${SPINE_SIDE_ABSENT}.`;
      const exportSkeleton = join(exportDir, 'skeleton.json');
      const refusals: Array<{ name: string; args: string[]; starts: string; wrote: string }> = [
        { name: 'render of a Spine export', args: ['render', '--candidate', exportDir, '--out', join(work, 'rc24-r-export')], starts: `rigc render: ${exportSkeleton} is posed through spine-core (no ${MODEL_DOCUMENT_FILE} beside ${exportSkeleton} — a Spine export, not a rigc build), ${absentReason}`, wrote: join(work, 'rc24-r-export') },
        { name: 'render --poser spine', args: ['render', '--candidate', row.out, '--poser', 'spine', '--out', join(work, 'rc24-r-spine')], starts: `rigc render: ${join(row.out, 'skeleton.json')} is posed through spine-core (--poser spine), ${absentReason}`, wrote: join(work, 'rc24-r-spine') },
        { name: 'render of an edited skeleton (a fallback)', args: ['render', '--candidate', editedDir, '--out', join(work, 'rc24-r-edited')], starts: `rigc render: ${join(editedDir, 'skeleton.json')} is posed through spine-core (the core refused `, wrote: join(work, 'rc24-r-edited') },
        // `validate` rather than `build`, which the entry runs since issue #1060 (RC33): a command whose only body is the runtime's.
        { name: 'validate', args: ['validate', row.out], starts: 'rigc validate: `validate` runs through spine-core (', wrote: join(work, 'rc24-r-validate') },
      ];
      for (const r of refusals) {
        const run = runEntryIn(tree, 'cli_core.ts', r.args, work);
        const said = run.stderr.trim().split('\n')[0] ?? '';
        if (run.status !== 1 || !said.startsWith(r.starts)) probes24.push(`${r.name}: cli_core.ts exited ${run.status} saying ${JSON.stringify(said.slice(0, 240))}, not the refusal naming the runtime as absent`);
        if (!said.includes(SPINE_SIDE_ABSENT)) probes24.push(`${r.name}: the refusal does not name the runtime as absent: ${JSON.stringify(said.slice(0, 240))}`);
        if (existsSync(r.wrote)) probes24.push(`${r.name}: the refused run wrote ${r.wrote}`);
      }
      figures24 =
        `${row.name}, the smallest gallery build by its skeleton's bytes, in a copy of src/, cli.ts, cli_core.ts, package.json and the two tools src/ imports ` +
        `beside an empty node_modules — where cli.ts --version fails naming '@esotericsoftware/spine-core': cli_core.ts --version and --help (${runs.length} command(s), every usage line of each and none of the other ${others.length}) exit 0, ` +
        `and ${cases.map((c) => c.name).join(', ')} exit 0 with cli.ts's lines and ${files} file(s) to the byte; ` +
        `${refusals.map((r) => r.name).join(', ')} exit 1 naming the runtime as not installed in this entry`;
      // The plant: a static import of the module that links the runtime, added to the module whose bodies the entry registers.
      const planted = absentTree(join(work, 'rc24-planted'), { file: join('src', 'cli', 'core_commands.ts'), line: "import '../render.ts';\n" });
      const plantRun = runEntryIn(planted, 'cli_core.ts', ['--version'], work);
      if (plantRun.status === 0) probes24.push('a static import of src/render.ts planted in src/cli/core_commands.ts left cli_core.ts --version exiting 0 with the package absent');
      else if (!plantRun.stderr.includes("Cannot find module '@esotericsoftware/spine-core'")) probes24.push(`the planted import read red for another reason: ${JSON.stringify(plantRun.stderr.trim().split('\n')[0] ?? '')}`);
      // RC25 — the second entry's static closure, off the disk.
      const population = entryPopulation(ROOT);
      const live = entryClosure(population, 'cli_core.ts');
      const fullClosure = entryClosure(population, 'cli.ts');
      probes25.push(...live.linkers.map((l) => `cli_core.ts reaches ${l.module}, which imports spine-core: ${l.chain.join(' > ')}`));
      const linkersSeen = fullClosure.linkers.map((l) => l.module).sort();
      if (linkersSeen.length < 3) probes25.push(`the walk found ${linkersSeen.length} module(s) importing spine-core from cli.ts [${linkersSeen.join(', ')}], so it cannot be trusted to find one from cli_core.ts`);
      const plants25: Array<{ label: string; file: string; line: string; fires: boolean }> = [
        { label: 'a static import of src/render.ts in the command module', file: 'src/cli/core_commands.ts', line: "import '../render.ts';\n", fires: true },
        { label: 'a value import of src/render.ts in the renderer the core path draws with', file: 'src/render_shared.ts', line: "import { atlasPageNames as planted } from './render.ts';\n", fires: true },
        { label: 'a type-only import of src/render.ts', file: 'src/render_shared.ts', line: "import type { Posable as Planted } from './render.ts';\n", fires: false },
        { label: 'the runtime named in a comment', file: 'src/cli/shared.ts', line: "// not '@esotericsoftware/spine-core'\n", fires: false },
      ];
      const chains: string[] = [];
      for (const p of plants25) {
        const doctored = new Map(population);
        doctored.set(p.file, `${p.line}${population.get(p.file) ?? ''}`);
        const found = entryClosure(doctored, 'cli_core.ts').linkers;
        if (p.fires && found.length === 0) probes25.push(`${p.label} (${p.file}) was not found in cli_core.ts's closure`);
        else if (!p.fires && found.length > 0) probes25.push(`${p.label} (${p.file}) was read as linking the runtime: ${found[0].chain.join(' > ')}`);
        else if (p.fires) chains.push(found[0].chain.join(' > '));
      }
      held25 = probes25.length === 0;
      detail25 =
        `cli_core.ts's static closure, read off the disk: ${live.modules.length} module(s), none importing spine-core as a value; cli.ts's reaches the ${linkersSeen.length} that do [${linkersSeen.join(', ')}]; ` +
        `a planted import is named by its chain (${chains.join('; ')}), and a type-only import and a comment are not`;
    }
    const held24 = probes24.length === 0;
    say(
      'RC24_THE_SECOND_ENTRY_RUNS_THE_CORE_COMMANDS_WITH_THE_PACKAGE_ABSENT_AS_CLI_TS_RUNS_THEM_AND_REFUSES_THE_REST_BY_NAME',
      held24,
      probeDetail(held24, probes24, figures24),
      'issue #1052: every command, --help included, exited 1 with Cannot find module when the package was absent, although render, check, explain, pose and chainfit on a ' +
        'rigc build execute nothing of it (#1024, #1027) — what stopped them was linking. Only a run where the package is not there shows what an entry links, and the ' +
        'planted import of src/render.ts is what shows the run would see one',
    );
    say(
      'RC25_THE_SECOND_ENTRYS_STATIC_CLOSURE_HOLDS_NO_MODULE_THAT_IMPORTS_SPINE_CORE',
      held25,
      probeDetail(held25, probes25, detail25),
      'issue #1052: RC24 says that the entry links; this says what it links, without running it, and names the chain where a module that imports the runtime is reached — ' +
        'the reading a refactor needs, since the run only says "Cannot find module" from wherever the loader first met it',
    );
    // RC26 — each command's `runtime` mark against the closure of the module that registers its body.
    {
      const population = entryPopulation(ROOT);
      const live = runtimeMarkFaults(COMMANDS, population);
      const probes26 = [...live.faults];
      const flip = (name: string, to: false | { for: string }): typeof COMMANDS => COMMANDS.map((doc) => (doc.name === name ? { ...doc, runtime: to } : doc));
      const spineSide = COMMANDS.find((doc) => doc.runtime !== false)?.name;
      const coreSide = COMMANDS.find((doc) => doc.runtime === false)?.name;
      const doctored = new Map(population);
      doctored.set('src/cli/core_commands.ts', `import { validate as planted } from '../validate.ts';\n${population.get('src/cli/core_commands.ts') ?? ''}`);
      const plants26: Array<[string, string[]]> = [
        [`${spineSide} marked runtime: false`, spineSide === undefined ? [] : runtimeMarkFaults(flip(spineSide, false), population).faults],
        [`${coreSide} marked as needing the runtime`, coreSide === undefined ? [] : runtimeMarkFaults(flip(coreSide, { for: 'a planted need' }), population).faults],
        // Issue #1060: the second body taken out of the table while its module still registers it.
        [`${live.both[0]} stating no second body`, live.both[0] === undefined ? [] : runtimeMarkFaults(flip(live.both[0], { for: 'a planted need' }), population).faults],
        ['the module of the unmarked bodies importing the round trip', runtimeMarkFaults(COMMANDS, doctored).faults],
      ];
      for (const [label, faults] of plants26) if (faults.length === 0) probes26.push(`${label}: no fault`);
      const spineFormat = COMMANDS.filter((doc) => doc.spineFormat && doc.runtime === false).map((doc) => doc.name);
      const held26 = probes26.length === 0;
      say(
        'RC26_EVERY_COMMANDS_RUNTIME_MARK_IS_WHAT_THE_MODULE_REGISTERING_ITS_BODY_LINKS',
        held26,
        probeDetail(
          held26,
          probes26,
          `${COMMANDS.length} command(s): ${live.core.length} marked runtime: false and registered by a module whose closure imports no spine-core [${live.core.join(', ')}], ` +
            `${live.spine.length} marked with what they need it for and registered by one whose closure does [${live.spine.join(', ')}]; Spine's without being the runtime's: [${spineFormat.join(', ')}]; ` +
            `with a second body in the entry that links none of it, registered by a module whose closure imports none: [${live.both.join(', ')}]; ` +
            `${plants26.map(([label, faults]) => `${label} is ${faults.length} fault(s)`).join(', ')}`,
        ),
        'issue #1052: the second entry runs the commands marked runtime: false, and its --help prints them — a mark nobody derives would be the list typed beside the code ' +
          'that the card refuses, so the mark is held to the import graph both ways: a command marked free whose body links the runtime, and one marked bound whose body links none',
      );
    }
  }
}
