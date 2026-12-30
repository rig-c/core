/**
 * Does the PUBLISHED PACKAGE build a rig on a machine that has never seen this
 * repository?
 *
 *     bun run smoke                      the whole battery, on this tree's tarball
 *     bun run smoke -- --case clean      just the green one
 *     bun run smoke -- --source registry --version 0.21.0
 *
 * Four exit codes, because a caller has to be able to tell the outcomes apart
 * without reading prose: **0** every case passed, **1** a case went red —
 * against `--source registry`, the published artifact does not build — **2**
 * nothing ran at all, and **3** the registry never served the version inside
 * `--wait`, which says nothing about the package. See *The wait* below.
 *
 * `prepublishOnly` gates the source tree. `CUR16` reads the relative imports
 * of shipped modules. This smoke packs and installs the package into an empty
 * directory, builds with both gates and compares the files written to disk.
 * The release workflow uses it to confirm the registry artifact.
 *
 * 🔒 **Nothing under this repository is on the fixture's path at run time.** The
 * rig spec, the motion spec and the plate generator are written as text
 * into the install directory, and the generator imports `@rig-c/core/plate`
 * as a BARE specifier, so it resolves inside the install or not at all —
 * `SMOKE_FIXTURE_CAME_FROM_THE_PACKAGE` prints the path it resolved to and
 * refuses one that is not under the install. The only thing that crosses from the
 * checkout is the tarball this script packed out of it, which is the subject.
 *
 * 🌱 **The plants are part of the tool, not a story in a pull request.** A smoke
 * that has never been seen to fail proves that a program ran, not that a program
 * was checked, so every planted case rebuilds the tarball from a
 * PATCHED COPY of the extracted package — an allowlist entry removed, a module
 * removed, a dependency added back, the skills removed, the `exports` map
 * removed, a forbidden export pattern added, a named entry removed (one plant per entry
 * since #1212), one observed symbol renamed, the parser's error class forked
 * from the one its entry exports, the core entry's build made to refuse, one byte of that build's
 * output moved, a node builtin imported inside `@rig-c/core/core`'s closure (#1275) — and INVERTS the verdict: such a case is green only when the smoke
 * went red at the step it was supposed to, naming what went missing. The worktree is never patched; the patch is applied to the extraction
 * and packed from there, and a plant that removed nothing is itself a fault.
 *
 * ## The wait, and the two outcomes it separates (issue #563)
 *
 * ⏳ A publish returns before the registry serves what it published, and npm
 * says so on the way out: *"Your package is being processed and may take a few
 * minutes to become available."* That notice is the only statement of the
 * window anybody has, and it has no upper bound in it, so `--wait <minutes>`
 * keeps asking — 5 s, 10 s, 20 s, then every 30 s — and prints how long it has
 * been asking. The default is 15 minutes against three cuts measured between a
 * publish step returning and the version entering the registry's own packument
 * (`time[version]`): 4 min 11 s, 2 min 07 s and 2 min 38 s, all on 2026-09-16.
 * RELEASING.md carries those figures and their sources.
 *
 * 📦 **"Served" means the bytes, not the metadata** (issue #833). The packument
 * answering is the first half: v1.1.0's packument answered 2 min 38 s into the
 * wait and the tarball behind it was still a 404, so the first `npm pack` of
 * the battery failed and the run printed *the published artifact does not
 * build* over a package a dispatch confirmed green six minutes later. So each
 * attempt, once `npm view <spec> dist.tarball` answers, runs the fetch itself —
 * `npm pack <spec>`, the same command a case would run, through the same npm
 * configuration and cache — and the wait ends only when that has written a
 * non-empty tarball. The cases install **those bytes**, copied, rather than
 * fetching again, so "the fetch the smoke is about to make" and "the fetch the
 * wait saw succeed" are one fetch and there is no second one to race. Every
 * attempt line says which of the two pieces is still missing.
 *
 * 🚨 **Not-yet-served and served-and-broken are different facts and they do not
 * print the same red.** A version the registry has not finished processing says
 * nothing at all about the package: that is exit **3** and a message saying the
 * confirmation was not taken. Only a case going red on an artifact the registry
 * did serve is exit **1** and *the published artifact does not build*. The first
 * real run of the confirmation step went red on a cut that was fine, because a
 * 60-second wait ended in `npm view`'s raw `E404` and nothing said which of the
 * two had happened.
 *
 * What it cannot see, stated so nothing reads more into a green run than is
 * there: it does not run the published artifact unless `--source registry` asks
 * it to (the tarball this tree packs is not the tarball npm serves until a
 * publish makes it one), it says nothing about how the rig LOOKS — `rigc check`
 * is that instrument — and it is one platform's answer, the runner's. Both
 * halves of the probe are `--prefer-online` — npm caches a packument, a
 * negative answer included, and a poll reading its own earlier 404 back would
 * wait out the whole ceiling on a package that had already arrived.
 *
 * ## Why `scripts/` and not `tools/`
 *
 * It does not ship: it runs from a checkout, in CI and from `bun run smoke`, and
 * `scripts/fetch-examples.sh` is the standing example of exactly that. Both
 * directories are inside `bun run typecheck` — `tsconfig.json`'s `include` names
 * every `.ts` under `scripts/` as well as under `tools/` — and inside `bun run
 * lint`, so neither placement escapes a gate. But `tools/` is inside one more,
 * and being inside it is a cost rather than a benefit: `CUR18` asks whether every
 * declared spec key is named by code somewhere outside its own declaration, and
 * its population is `cli.ts`, `src/` and `tools/`. The rig and motion specs in
 * `install_smoke/fixture.ts` name keys as inputs. Counting those occurrences as
 * reads would conceal unused keys.
 *
 * The CLI owns selection, order, verdict inversion and alias confirmation.
 * See install_smoke/case.ts for the three install phases, observed-symbols.ts
 * for OBSERVED_SYMBOLS and meshcompare-probe.ts for MESHCOMPARE_PROBE_SOURCE.
 */
import { mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AliasTarballError, compareTarballs } from './alias_tarball.ts';
import { NAME, ROOT } from './install_smoke/package.ts';
import { caseCommandRunner, onPath } from './install_smoke/child.ts';
import { DEFAULT_WAIT_MINUTES, elapsedText, type RegistryWait, waitForRegistry } from './install_smoke/registry.ts';
import { type CaseSpec, type CaseResult } from './install_smoke/case-context.ts';
import { runCase } from './install_smoke/case.ts';
import { type Source } from './install_smoke/tarball.ts';
import { caseTiming } from './install_smoke/timing.ts';
import { LEFT_BEHIND } from './install_smoke/tools.ts';
import { runsRuntimeFreeTypecheck, TYPE_LEAK_ENTRIES, TYPE_LEAK_MODULE, DROPPED_ENTRIES, NODE_PLANT_MODULE, RENAME_PLANT, FORK_ERROR_MODULE } from './install_smoke/plant-targets.ts';
import { PLANTED } from './install_smoke/plant-expectations.ts';

export { caseCommandRunner };

/**
 * What this script exits with. They are the only machine-readable thing a
 * caller gets, and two of them exist because one number cannot carry two
 * facts — see *The wait* at the top of this file.
 */
const EXIT_GREEN = 0;
const EXIT_RED = 1;
const EXIT_NOTHING_RAN = 2;
const EXIT_NOT_SERVED = 3;

// ---------------------------------------------------------------------------
// The battery
// ---------------------------------------------------------------------------

const HELP = `rigc install smoke — does the published package build a rig in an empty directory?

usage:
  bun run smoke                          every case below, on a tarball packed from this tree
  bun run smoke -- --case clean          one case by name
  bun run smoke -- --source registry --version 0.21.0
  bun run smoke -- --source registry --version 0.21.0 --wait 15
  bun run smoke -- --source registry --version 2.39.0 --alias rig-c --alias spine-rigc
  bun run smoke -- --installer bun       install the tarball with \`bun add\` instead of \`npm install\`
  bun run smoke -- --keep                leave the install directories where they are

--wait <minutes> is for \`--source registry\` and nothing else: a publish returns
before the registry serves what it published, so this is how long to keep asking
before giving up. Default ${DEFAULT_WAIT_MINUTES}; \`--wait 0\` asks once and does not sleep.

--alias <name> is for \`--source registry\` too, and is given once per alias: after
the cases, the same version under each other name the package is published as is
fetched — within what is left of --wait, asked at least once — and its unpacked
files are held to the ones the cases installed, byte for byte but for the name
line of package.json. Each alias is read on its own line, so one that differs or
has not arrived is named while the others still pass. The aliases are compared,
not installed: identical files are the stronger claim, and they take seconds.

exit codes:
  0  every case passed
  1  a case went red — against \`--source registry\`, the published artifact does not build —
     or an --alias tarball carries other files or other bytes than the package's
  2  no case ran, so this run measured nothing
  3  the registry did not serve the version — its packument, or the tarball behind it, under
     the name or under --alias — within --wait, so the confirmation was NOT taken; nothing
     here says the package is broken

cases:
  clean          a correct package installs WITHOUT spine-core and its rigc runs the core entry, whose build has to exit 0 and write its files; with spine-core installed beside it the same rigc builds through the round trip, writing the same bytes as the core entry's build of the same fixture, reaches every exact \`exports\` key and refuses every other shipped subpath, reads every observed symbol through its entry and calls the ones a dependant was seen calling; with spine-core taken away again it imports every observed entry as stated, compares meshes of that build through ${NAME}/meshcompare, poses its setup pose through ${NAME}/core and through a vite browser bundle of that entry holding no node module, renders and checks that build, refuses \`rigc review\` by name (REVIEW_NOT_INSTALLED, the project untouched) until the review package that refusal names is installed and then runs \`rigc review check\` on that build, links its skills, and the bin shim names Bun when bun is absent
  unusual-path   the same, installed at an absolute path with spaces and non-ASCII in it
  drop-plate     tools/plate.ts out of \`files\`  — the smoke has to go RED naming it
  drop-src-module  src/validate.ts out of the packed tree — the smoke has to go RED naming it
  add-dependency   @esotericsoftware/spine-core put back in \`dependencies\` — the install has to go RED naming it
  drop-core-entry  cli_core.ts out of \`files\` — the install's \`rigc --version\` has to go RED naming it
  drop-skills      \`skills\` out of \`files\` — \`rigc skills install\` has to go RED naming it
  drop-exports     \`exports\` out of package.json — importing ${NAME}/plate has to go RED naming it
  add-export-pattern  a forbidden ./*.ts export pattern added — the private path ${NAME}/tools/plate.ts has to go RED naming it
  drop-named-entry   ${DROPPED_ENTRIES['drop-named-entry']} out of \`exports\` — importing ${NAME}${DROPPED_ENTRIES['drop-named-entry'].slice(1)} has to go RED naming it
  drop-rig-entry     ${DROPPED_ENTRIES['drop-rig-entry']} out of \`exports\` — importing ${NAME}${DROPPED_ENTRIES['drop-rig-entry'].slice(1)} has to go RED naming it, with the runtime and without it, and nothing else
  drop-mesh-entry    ${DROPPED_ENTRIES['drop-mesh-entry']} out of \`exports\` — importing ${NAME}${DROPPED_ENTRIES['drop-mesh-entry'].slice(1)} has to go RED naming it, with the runtime and without it, and nothing else
  drop-errors-entry  ${DROPPED_ENTRIES['drop-errors-entry']} out of \`exports\` — importing ${NAME}${DROPPED_ENTRIES['drop-errors-entry'].slice(1)} has to go RED naming it, with the runtime and without it, and nothing else
  drop-meshcompare-entry  ${DROPPED_ENTRIES['drop-meshcompare-entry']} out of \`exports\` — importing ${NAME}${DROPPED_ENTRIES['drop-meshcompare-entry'].slice(1)} and the comparison from the install have to go RED naming it, and nothing else
  drop-core-named-entry  ${DROPPED_ENTRIES['drop-core-named-entry']} out of \`exports\` — importing ${NAME}${DROPPED_ENTRIES['drop-core-named-entry'].slice(1)}, the pose from the install and the browser bundle have to go RED naming it, and nothing else
  import-node-in-core    an import of node:fs at the top of the packed ${NODE_PLANT_MODULE} — the browser bundle, and only it, has to go RED naming the module
  drop-render-shared-entry  ./render-shared out of exports — the imports and installed read calls must go RED naming the entry
  stub-render-shared-sampler  callable sampleSetupPose returning no frames — only the installed read calls must go RED
  rename-symbol      ${RENAME_PLANT.symbol} exported under another name — the symbol read through ${NAME}${RENAME_PLANT.entry.slice(1)} has to go RED naming both
  fork-compile-error ${FORK_ERROR_MODULE} given a CompileError of its own — the parser's refusal, caught by the class ${NAME}/errors exports, has to go RED alone naming both
  refuse-core-build  the core entry's build body made to refuse — the core-build step, and only it, has to go RED naming SMOKE_CORE_ENTRY_BUILDS
  move-core-byte     one byte appended to the atlas the core entry's build wrote — the comparison, and only it, has to go RED naming the file
  type-leak-render-core  ${TYPE_LEAK_MODULE} type import pointed back at ./render.ts — exports-without-runtime, and only it, has to go RED naming ${TYPE_LEAK_ENTRIES.map((entry) => `${NAME}${entry.slice(1)}`).join(', ')}

A plant case is green when the smoke failed the way the plant says it must, and
red when the smoke passed anyway. Nothing is written inside the repository.
`;

function main(): number {
  const argv = process.argv.slice(2);
  if (argv.includes('--help') || argv.includes('-h')) {
    console.log(HELP);
    return 0;
  }
  const flag = (name: string): string | null => {
    const at = argv.indexOf(`--${name}`);
    return at === -1 || at === argv.length - 1 ? null : argv[at + 1];
  };
  const keep = argv.includes('--keep');
  const only = flag('case');
  const installer = flag('installer') === 'bun' ? 'bun' : 'npm';
  const sourceKind = flag('source') === 'registry' ? 'registry' : 'tree';
  const version = flag('version');
  const pkgVersion = (JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { version?: string }).version ?? '';
  const wanted = version ?? pkgVersion;
  const registrySpec = sourceKind === 'registry' ? `${NAME}@${wanted}` : null;

  // A flag that quietly does nothing is worse than one that is refused: a
  // `--wait` on a tarball this tree packs would read as a wait that was taken.
  const waitFlag = flag('wait');
  const waitMinutes = waitFlag === null ? DEFAULT_WAIT_MINUTES : Number(waitFlag);
  if (waitFlag !== null && sourceKind !== 'registry') {
    console.log(
      '  FAIL  SMOKE_WAIT_IS_MINUTES_ON_THE_REGISTRY_PATH: --wait is for `--source registry`. A tarball packed from ' +
        'this tree is on disk the moment `npm pack` returns, so there is nothing here to wait for',
    );
    return EXIT_RED;
  }
  if ((argv.includes('--wait') && !waitFlag?.trim()) || !Number.isFinite(waitMinutes * 60_000) || waitMinutes < 0) {
    console.log(`  FAIL  SMOKE_WAIT_IS_MINUTES_ON_THE_REGISTRY_PATH: --wait ${JSON.stringify(waitFlag)} is not a number of minutes`);
    return EXIT_RED;
  }
  // The same rule for the aliases: there is no second name to compare against
  // in a tarball this tree packs, so a run that was given one and read none
  // would print a confirmation nobody took.
  //
  // ⚖️ `--alias` is repeated, once per name, rather than one flag holding a
  // list (issue #1347). Every other flag here is `--name value`, read by the
  // same index walk, and a repeated flag keeps that shape: each alias stays
  // the one token after its own `--alias`, which is how release.yml's calls
  // are read back by CUR122 and how the by-hand line below is spelled, and a
  // call written before the second alias existed still means what it meant.
  const aliases: string[] = [];
  for (let at = argv.indexOf('--alias'); at !== -1; at = argv.indexOf('--alias', at + 1)) {
    const value = argv[at + 1];
    if (value === undefined || value.startsWith('--')) {
      console.log('  FAIL  SMOKE_ALIAS_CARRIES_THE_SAME_FILES: --alias needs another name the package is published as');
      return EXIT_RED;
    }
    aliases.push(value);
  }
  if (aliases.length > 0 && sourceKind !== 'registry') {
    console.log(
      '  FAIL  SMOKE_ALIAS_CARRIES_THE_SAME_FILES: --alias is for `--source registry`. A tarball this tree packs ' +
        `carries one name, ${NAME}, so there is no second tarball here to hold to it`,
    );
    return EXIT_RED;
  }
  for (const alias of aliases) {
    if (alias === NAME) {
      console.log(`  FAIL  SMOKE_ALIAS_CARRIES_THE_SAME_FILES: --alias ${alias} is the name this tree publishes, not a second one`);
      return EXIT_RED;
    }
    if (aliases.indexOf(alias) !== aliases.lastIndexOf(alias)) {
      console.log(`  FAIL  SMOKE_ALIAS_CARRIES_THE_SAME_FILES: --alias ${alias} is given twice, so one of the names it was meant to confirm was not given at all`);
      return EXIT_RED;
    }
  }

  console.log(`rigc install smoke — ${registrySpec === null ? `a tarball packed from ${ROOT}` : `${registrySpec} from the registry`}, installed with ${installer}`);

  for (const tool of ['npm', 'bun', 'tar']) {
    if (onPath(tool) === null) {
      console.log(`  FAIL  SMOKE_PREREQ_TOOLS_ON_PATH: \`${tool}\` is not on PATH, and this smoke installs and runs a package that needs it`);
      return EXIT_RED;
    }
  }

  // ⏳ The first of the two outcomes issue #563 separates. A version the
  // registry has not finished processing is not a package that fails to build,
  // and the two must not end in the same red — so this returns its own exit
  // code, names what was not taken, and says how to take it later.
  let served: RegistryWait | null = null;
  let source: Source = { kind: 'tree' };
  const waitStarted = Date.now();
  let fetchDir = '';
  const byHand = `bun run smoke -- --source registry --version ${wanted} --case clean${aliases.map((alias) => ` --alias ${alias}`).join('')}`;
  if (registrySpec !== null) {
    fetchDir = realpathSync.native(mkdtempSync(join(tmpdir(), 'rigc-smoke-fetch-')));
    LEFT_BEHIND.push(fetchDir);
    served = waitForRegistry(registrySpec, waitMinutes, ROOT, join(fetchDir, 'pack'));
    if (!served.served) {
      // Which piece never came, in the sentence that carries the exit code:
      // metadata with no bytes behind it is a version still arriving, and the
      // #833 run printed it as an artifact that does not build.
      const never =
        served.missing === 'tarball' && served.packument !== null
          ? `its packument answered on attempt ${served.packument.attempt} (${elapsedText(served.packument.ms)}) and its ` +
            `tarball (${served.tarballUrl || 'no dist.tarball named'}) never did`
          : 'its packument never answered';
      console.log(
        `  FAIL  SMOKE_REGISTRY_SERVED_THE_VERSION: the registry did not serve ${registrySpec} within ${waitMinutes} min ` +
          `(${served.attempts} attempt(s), ${elapsedText(served.ms)}) — ${never} — the confirmation was NOT taken, and nothing here ` +
          'says the package is broken. npm\'s own notice on publish is "Your package is being processed and may take a ' +
          'few minutes to become available". Re-run the confirmation (Actions -> release -> Run workflow, version ' +
          `${wanted}) or take it by hand once the registry answers: ${byHand}` +
          (served.last === '' ? '' : `. The last thing npm said was: ${served.last}`),
      );
      console.log(`rigc install smoke: the registry did not serve ${registrySpec} — confirmation NOT taken`);
      return EXIT_NOT_SERVED;
    }
    const metadata = served.packument === null ? '' : ` — the packument on attempt ${served.packument.attempt} (${elapsedText(served.packument.ms)}), the tarball on attempt ${served.attempts}`;
    console.log(
      `  the registry served ${registrySpec} on attempt ${served.attempts}, ${elapsedText(served.ms)} after this run ` +
        `started asking${metadata}`,
    );
    source = { kind: 'registry', spec: registrySpec, tgz: served.tgz };
  }

  const battery: CaseSpec[] = [
    { name: 'clean', source, installer, plant: 'none', dirName: 'empty' },
    { name: 'drop-render-shared-entry', source, installer, plant: 'drop-render-shared-entry', dirName: 'planted-render-shared-entry' },
    { name: 'stub-render-shared-sampler', source, installer, plant: 'stub-render-shared-sampler', dirName: 'planted-render-shared-sampler' },
    // The negative control the card asks for: a CORRECT package at a path
    // nothing in the tree has ever seen, so a pass here is not a pass about
    // this machine's tidy temp directory.
    { name: 'unusual-path', source, installer, plant: 'none', dirName: 'install smoke ünïcode 한글' },
    { name: 'drop-plate', source, installer, plant: 'drop-plate', dirName: 'planted-plate' },
    { name: 'drop-src-module', source, installer, plant: 'drop-src-module', dirName: 'planted-src' },
    { name: 'add-dependency', source, installer, plant: 'add-dependency', dirName: 'planted-dep' },
    { name: 'drop-core-entry', source, installer, plant: 'drop-core-entry', dirName: 'planted-core-entry' },
    { name: 'drop-skills', source, installer, plant: 'drop-skills', dirName: 'planted-skills' },
    { name: 'drop-exports', source, installer, plant: 'drop-exports', dirName: 'planted-exports' },
    { name: 'add-export-pattern', source, installer, plant: 'add-export-pattern', dirName: 'planted-deep-exports' },
    { name: 'drop-named-entry', source, installer, plant: 'drop-named-entry', dirName: 'planted-named-entry' },
    { name: 'drop-rig-entry', source, installer, plant: 'drop-rig-entry', dirName: 'planted-rig-entry' },
    { name: 'drop-mesh-entry', source, installer, plant: 'drop-mesh-entry', dirName: 'planted-mesh-entry' },
    { name: 'drop-errors-entry', source, installer, plant: 'drop-errors-entry', dirName: 'planted-errors-entry' },
    { name: 'drop-meshcompare-entry', source, installer, plant: 'drop-meshcompare-entry', dirName: 'planted-meshcompare-entry' },
    { name: 'drop-core-named-entry', source, installer, plant: 'drop-core-named-entry', dirName: 'planted-core-named-entry' },
    { name: 'import-node-in-core', source, installer, plant: 'import-node-in-core', dirName: 'planted-node-in-core' },
    { name: 'rename-symbol', source, installer, plant: 'rename-symbol', dirName: 'planted-rename' },
    { name: 'fork-compile-error', source, installer, plant: 'fork-compile-error', dirName: 'planted-fork-error' },
    { name: 'refuse-core-build', source, installer, plant: 'refuse-core-build', dirName: 'planted-core-build' },
    { name: 'move-core-byte', source, installer, plant: 'move-core-byte', dirName: 'planted-core-byte' },
    { name: 'type-leak-render-core', source, installer, plant: 'type-leak-render-core', dirName: 'planted-type-leak-render-core' },
  ];
  const typecheckedCases = battery.filter((c) => runsRuntimeFreeTypecheck(c.plant)).map((c) => c.name);
  const chosen = only === null ? battery : battery.filter((c) => c.name === only);
  if (chosen.length === 0) {
    console.log(`  FAIL  SMOKE_PREREQ_TOOLS_ON_PATH: no case is named "${only}" — ${battery.map((c) => c.name).join(', ')}`);
    return EXIT_RED;
  }

  let bad = 0;
  let ran = 0;
  for (const spec of chosen) {
    // The long name from the start (see `home` in runCase), so every path a
    // fault prints is the one a child process would print back.
    const work = realpathSync.native(mkdtempSync(join(tmpdir(), 'rigc-smoke-')));
    try {
      const timing = caseTiming(spec.name);
      let result: CaseResult;
      try {
        result = runCase(spec, work, keep, typecheckedCases, timing.phase);
      } finally {
        timing.finish();
      }
      ran += 1;
      const planted = spec.plant === 'none' ? null : PLANTED[spec.plant];
      if (planted === null) {
        if (result.faults.length === 0) {
          console.log(`  PASS  SMOKE_CASE[${spec.name}]  ${result.notes.join('; ')}`);
        } else {
          bad += 1;
          console.log(`  FAIL  SMOKE_CASE[${spec.name}]`);
          for (const f of result.faults) console.log(`          ${f}`);
        }
      } else {
        // 🌱 Inverted: the plant is green when the smoke went red where it said
        // it would, naming what went missing.
        const missed: string[] = [];
        if (result.faults.length === 0) missed.push('the smoke passed on a package the plant broke');
        for (const step of planted.steps) {
          if (!result.steps.includes(step)) missed.push(`no fault came from the ${step} step, where this plant has to bite`);
        }
        if (planted.alone === true) {
          const elsewhere = [...new Set(result.steps.filter((step) => !planted.steps.includes(step)))];
          if (elsewhere.length > 0) missed.push(`the ${elsewhere.join(', ')} step(s) went red as well, and this plant breaks only ${planted.steps.join(', ')}: ${result.faults.find((_, i) => elsewhere.includes(result.steps[i]))?.split('\n')[0].slice(0, 300) ?? ''}`);
        }
        const said = `${result.faults.join('\n')}\n${result.output}`;
        for (const name of planted.names) {
          if (!said.includes(name)) missed.push(`nothing in the run named ${name}, so the failure does not say what is missing`);
        }
        if (missed.length === 0) {
          console.log(`  PASS  SMOKE_PLANT[${spec.name}]  ${planted.what}`);
          for (const note of result.notes) console.log(`          ${note}`);
          const redLimit = spec.plant === 'type-leak-render-core' ? TYPE_LEAK_ENTRIES.length : 2;
          for (const f of result.faults.slice(0, redLimit)) console.log(`          red: ${f.split('\n')[0].slice(0, 300)}`);
        } else {
          bad += 1;
          console.log(`  FAIL  SMOKE_PLANT[${spec.name}]`);
          for (const m of missed) console.log(`          ${m}`);
        }
      }
    } finally {
      if (!keep) rmSync(work, { recursive: true, force: true });
      else console.log(`          kept: ${work}`);
    }
  }

  // 🚨 The floor. A run that installed nothing and printed a tidy summary is the
  // shape of false green this whole repository is written against.
  if (ran === 0) {
    console.log('  FAIL  SMOKE_PREREQ_TOOLS_ON_PATH: no case ran, so this run measured nothing');
    return EXIT_NOTHING_RAN;
  }
  // 🪞 The aliases (issues #1258, #1347): the same version under each of the
  // package's other names, fetched after the cases so it has had their minutes
  // to arrive, and held to the tarball the cases installed. A difference is a
  // fault of what was published, exit 1 like a red case; an alias the registry
  // has not served yet is a confirmation not taken, exit 3 — but only when
  // nothing above went red, because a red case is a fact and a late alias is
  // not. Each alias is read on its own, in the order given, within what is
  // left of the one wait, and each prints its own line.
  const redAliases: string[] = [];
  const lateAliases: string[] = [];
  const sameAliases: string[] = [];
  const fetched = served;
  for (const [index, alias] of aliases.entries()) {
    if (fetched === null) break;
    const aliasSpec = `${alias}@${wanted}`;
    const left = Math.max(0, waitMinutes - (Date.now() - waitStarted) / 60_000);
    const got = waitForRegistry(aliasSpec, left, ROOT, join(fetchDir, `alias-${index}`));
    if (!got.served) {
      lateAliases.push(alias);
      console.log(
        `  FAIL  SMOKE_ALIAS_CARRIES_THE_SAME_FILES: the registry did not serve ${aliasSpec} within what was left of the ` +
          `${waitMinutes} min wait (${got.attempts} attempt(s), ${elapsedText(got.ms)}; ` +
          `${got.packument === null ? 'its packument never answered' : 'its packument answered and its tarball never did'}) — ` +
          `the alias's confirmation was NOT taken, and nothing here says it differs. Take it by hand once the registry answers: ${byHand}` +
          (got.last === '' ? '' : `. The last thing npm said was: ${got.last}`),
      );
    } else {
      try {
        const reading = compareTarballs(fetched.tgz, got.tgz);
        if (reading.faults.length === 0) {
          sameAliases.push(alias);
          console.log(
            `  PASS  SMOKE_ALIAS_CARRIES_THE_SAME_FILES: the registry served ${aliasSpec} and its ${reading.files} file(s) are ` +
              `${registrySpec}'s, byte for byte but for the name line of package.json`,
          );
        } else {
          redAliases.push(alias);
          console.log(`  FAIL  SMOKE_ALIAS_CARRIES_THE_SAME_FILES: the registry served ${aliasSpec} and it is not ${registrySpec} under another name:`);
          for (const fault of reading.faults) console.log(`          ${fault}`);
        }
      } catch (error) {
        if (!(error instanceof AliasTarballError)) throw error;
        redAliases.push(alias);
        console.log(`  FAIL  SMOKE_ALIAS_CARRIES_THE_SAME_FILES: the registry served ${aliasSpec} and it could not be read as a package: ${error.message}`);
      }
    }
  }

  const aliasRed = redAliases.length > 0;
  const aliasLate = lateAliases.length > 0;
  const aliasNote = [
    ...redAliases.map((alias) => `; the alias ${alias} differs`),
    ...lateAliases.map((alias) => `; the alias ${alias} was NOT confirmed`),
    ...sameAliases.map((alias) => `; the alias ${alias} carries the same files`),
  ].join('');
  console.log(
    bad === 0 && !aliasRed && !aliasLate ? `rigc install smoke: green — ${ran} case(s)${aliasNote}` : `rigc install smoke: ${bad} of ${ran} case(s) failed${aliasNote}`,
  );
  if (bad === 0 && !aliasRed && !aliasLate) return EXIT_GREEN;
  if (bad === 0 && !aliasRed) return EXIT_NOT_SERVED;
  if (bad === 0) return EXIT_RED;
  // 🚨 The second of the two outcomes, said out loud. Reaching here on a
  // registry source means the wait above ENDED — the registry handed over this
  // version's bytes — so what went red went red on the artifact people receive, and
  // calling that a propagation delay would be the #563 defect pointed the other
  // way.
  if (served !== null) {
    console.log(
      `the published artifact does not build: the registry served ${registrySpec} ${elapsedText(served.ms)} after this ` +
        `run started asking, and ${bad} of ${ran} case(s) above went red on it. ` +
        'This is a fault in what was published, not a wait that was too short',
    );
  }
  return EXIT_RED;
}

if (import.meta.main) {
  let code: number;
  try {
    code = main();
  } finally {
    for (const dir of LEFT_BEHIND) {
      if (process.argv.includes('--keep')) console.log(`          kept: ${dir}`);
      else rmSync(dir, { recursive: true, force: true });
    }
  }
  process.exit(code);
}
