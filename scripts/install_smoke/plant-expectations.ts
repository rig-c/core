import { NAME, RUNTIME } from './package.ts';
import { NAMED_EXPORTS } from './import-surface.ts';
import { type Plant, type DropPlant, DROPPED_ENTRIES, NODE_PLANT_MODULE, CORE_BUILD_MODULE, RENAME_PLANT, FORK_ERROR_MODULE, TYPE_LEAK_MODULE, TYPE_LEAK_ENTRIES } from './plant-targets.ts';
import { CORE_POSE_STEP, CORE_BROWSER_STEP, CORE_BROWSER_CASE, NODE_REFUSAL } from './core-probe.ts';
import { MESHCOMPARE_STEP } from './meshcompare-probe.ts';

/**
 * Removing one entry must break both import probes and every additional
 * installed consumer that uses that entry. Unrelated steps must stay green.
 */
function droppedEntryPlant(plant: Exclude<DropPlant, 'drop-named-entry'>, issue = '#1212'): { names: string[]; steps: string[]; what: string; alone: true } {
  const entry = DROPPED_ENTRIES[plant];
  // The comparison probe imports `rig-c/meshcompare`, and `rig-c/mesh` for the class its refusal is caught
  // by, so taking either entry away reddens that step too — by the entry's name, which is what the plant requires.
  const compares = entry === './meshcompare' || entry === './mesh';
  // The core's two steps import `rig-c/core` by its bare name — the call from the install and the browser bundle — so
  // taking the entry away reddens both of them too, by the entry's name (issue #1275).
  const poses = entry === './core';
  const readsRenderer = entry === './render-shared';
  return {
    names: [`${NAME}${entry.slice(1)}`, ...(entry === './mesh' ? ['buildSegmentsLattice', 'segmentDistance', 'influenceShares'] : [])],
    steps: ['exports', 'exports-without-runtime', ...(compares ? [MESHCOMPARE_STEP] : []), ...(poses ? [CORE_POSE_STEP, CORE_BROWSER_STEP] : []), ...(readsRenderer ? ['render-shared'] : [])],
    alone: true,
    what: `the named entry \`${entry}\` removed from \`exports\` (issue ${issue}), which the patterns do not rescue — \`./*\` maps it to a file at the package root that does not exist — so a dependant importing \`${NAME}${entry.slice(1)}\` is the one who finds out: both import probes${compares ? ' and the comparison from the install' : ''}${poses ? ', the pose from the install and the browser bundle' : ''} have to go red naming the entry, and nothing else`,
  };
}

/**
 * The expected failure steps and evidence for each planted defect. `alone` holds that no OTHER step went red — the plant broke one
 * thing, and a red anywhere else would be the plant being larger than it says.
 */
export const PLANTED: Record<Exclude<Plant, 'none'>, { names: string[]; steps: string[]; what: string; alone?: true }> = {
  'drop-render-shared-entry': droppedEntryPlant('drop-render-shared-entry', '#1561'),
  'stub-render-shared-sampler': {
    names: [`${NAME}/render-shared`, 'sampleSetupPose'], steps: ['render-shared'], alone: true,
    what: 'the packed renderer read entry keeps sampleSetupPose callable but returns no frames; only the installed read calls must go red (issue #1561)',
  },
  'drop-plate': {
    names: ['tools/plate.ts'],
    steps: ['fixture', 'build'],
    what: '`tools/plate.ts` removed from `files`, which is the allowlist hole CLAUDE.md describes: "A module added under `tools/` and left out of `files` still runs from a clone — the installed package is where it throws `Cannot find module`, on the command that needs it"',
  },
  'drop-src-module': {
    names: ['validate.ts'],
    steps: ['build'],
    what: '`src/validate.ts` removed from the packed tree. `files` names the `src` DIRECTORY, so a module leaves the package by leaving the tree rather than by leaving the array, and this is what that looks like from the install: the owner of the spine-core round trip is the module that goes missing',
  },
  // An installer can fail naming the runtime before the smoke finds it installed.
  'add-dependency': {
    names: ['SMOKE_INSTALL_HAS_NO_SPINE_CORE', '@esotericsoftware/spine-core'],
    steps: ['install'],
    what: '`@esotericsoftware/spine-core` put back in `dependencies` (issue #1061), which is the package every version before 2.0.0 shipped: the install fetches the runtime, so the state this smoke exists to measure — an install with no spine-core, running the core entry — never happens, and the install step has to say so rather than quietly testing the other package',
  },
  'drop-core-entry': {
    names: ['cli_core.ts'],
    steps: ['version'],
    what: '`cli_core.ts` removed from `files` (issue #1061). A clone always has it, and the launcher only reaches for it where spine-core is absent — which is every install — so a package that ships no core entry is one whose `rigc` dies on its first command, and only an install can show it',
  },
  'drop-skills': {
    names: ['skills/'],
    steps: ['skills'],
    what: '`skills` removed from `files` (issue #831). `rigc skills install` finds the skills from its own location in the install, so a package that ships none is the one place this can be seen — a checkout always has them',
  },
  'drop-exports': {
    names: [`${NAME}/plate`],
    steps: ['exports'],
    what: `\`exports\` removed from \`package.json\` (issue #859), which is the package v1.2.3 shipped: every deep path still resolves, so what goes missing is the named surface, and a dependant importing \`${NAME}/plate\` is the one who finds out`,
  },
  'add-export-pattern': {
    names: [`${NAME}/tools/plate.ts`],
    steps: ['exports'],
    what: `a forbidden ./*.ts export pattern added to the packed map (issue #1668): the private path ${NAME}/tools/plate.ts starts resolving, and the refusal sweep must name it`,
  },
  'drop-named-entry': {
    names: [`${NAME}${DROPPED_ENTRIES['drop-named-entry'].slice(1)}`],
    steps: ['exports'],
    what: `the named entry \`${DROPPED_ENTRIES['drop-named-entry']}\` removed from \`exports\` (issue #1167), which the patterns do not rescue — \`./*\` maps it to a file at the package root that does not exist — so a dependant importing \`${NAME}${DROPPED_ENTRIES['drop-named-entry'].slice(1)}\` is the one who finds out, and the line has to name the entry`,
  },
  'drop-rig-entry': droppedEntryPlant('drop-rig-entry'),
  'drop-mesh-entry': droppedEntryPlant('drop-mesh-entry'),
  'drop-errors-entry': droppedEntryPlant('drop-errors-entry'),
  'drop-meshcompare-entry': droppedEntryPlant('drop-meshcompare-entry', '#1230'),
  'drop-core-named-entry': droppedEntryPlant('drop-core-named-entry', '#1275'),
  'import-node-in-core': {
    names: [CORE_BROWSER_CASE, NODE_REFUSAL, 'node:fs'],
    steps: [CORE_BROWSER_STEP],
    alone: true,
    what: `an import of \`node:fs\` put at the top of the packed \`${NODE_PLANT_MODULE}\` (issue #1275), which \`${NAME}/core\` reaches: Bun loads it, so the builds, the direct pose and every probe still run, and vite left to itself would tree-shake the binding to a bundle with no \`node:\` string in it and exit 0 — so the browser step, and only it, has to go red naming the module`,
  },
  'rename-symbol': {
    names: [`${NAME}${RENAME_PLANT.entry.slice(1)}`, RENAME_PLANT.symbol],
    steps: ['exports'],
    alone: true,
    what: `\`${RENAME_PLANT.symbol}\` exported as \`${RENAME_PLANT.renamed}\` from \`${NAMED_EXPORTS[RENAME_PLANT.entry]}\` (issues #1167, #1184), a symbol no module inside the package imports: \`rigc --version\`, both builds, the comparison, render and check still work, and only a dependant reading the old name can tell — so the observed-symbol probe has to go red alone, naming the entry and the symbol`,
  },
  'fork-compile-error': {
    names: [`${NAME}/rig`, 'CompileError'],
    steps: ['exports'],
    alone: true,
    what: `the packed \`${FORK_ERROR_MODULE}\` given a \`CompileError\` class of its own in place of the one \`${NAME}/errors\` exports (issue #1212): every module loads, a valid spec throws nothing so every build runs, and the parser's refusal still reads as a CompileError by name and by message — only a dependant catching it by its class, across the package boundary, can tell, so the call probe has to go red alone, naming the entry and the class`,
  },
  'refuse-core-build': {
    names: ['SMOKE_CORE_ENTRY_BUILDS'],
    steps: ['core-build'],
    alone: true,
    what: `the core entry's \`build\` body in \`${CORE_BUILD_MODULE}\` made to refuse (issue #1178) — the build every install runs, which this smoke once recorded as a HOLE when it exited non-zero, and a HOLE does not move the exit code: \`rigc --version\`, the round-tripped build, render and check still work, so the core-build step has to go red alone`,
  },
  'move-core-byte': {
    names: ['SMOKE_ENTRIES_BUILD_THE_SAME_BYTES', 'skeleton.atlas'],
    steps: ['compare'],
    alone: true,
    what: `one byte appended to the \`skeleton.atlas\` the core entry's build wrote, after its gate (issue #1178) — the core build still exits 0 and writes every file, so only the comparison with the round-tripped build of the same fixture can see it, and it has to name the file`,
  },
  'type-leak-render-core': {
    names: ['SMOKE_ENTRIES_STATE_WHAT_THEY_NEED', ...TYPE_LEAK_ENTRIES.map((entry) => `${NAME}${entry.slice(1)}`)],
    steps: ['exports-without-runtime'],
    alone: true,
    what: `the packed \`${TYPE_LEAK_MODULE}\` type import pointed back at \`./render.ts\` instead of \`./render_shared/pose.ts\` (issues #1679, #1683): Bun erases type imports at run time so every runtime probe and build passes, and \`tsc\` without ${RUNTIME} has to go red at \`exports-without-runtime\` alone, naming ${TYPE_LEAK_ENTRIES.map((entry) => `\`${NAME}${entry.slice(1)}\``).join(', ')}`,
  },
};
