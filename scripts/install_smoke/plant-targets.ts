export type Plant =
  | 'none'
  | 'drop-render-shared-entry'
  | 'stub-render-shared-sampler'
  | 'drop-plate'
  | 'drop-src-module'
  | 'add-dependency'
  | 'drop-core-entry'
  | 'drop-skills'
  | 'drop-exports'
  | 'add-export-pattern'
  | 'drop-named-entry'
  | 'drop-rig-entry'
  | 'drop-mesh-entry'
  | 'drop-errors-entry'
  | 'drop-meshcompare-entry'
  | 'drop-core-named-entry'
  | 'import-node-in-core'
  | 'rename-symbol'
  | 'fork-compile-error'
  | 'refuse-core-build'
  | 'move-core-byte'
  | 'type-leak-render-core';

export const runsRuntimeFreeTypecheck = (plant: Plant): boolean => plant === 'none' || plant === 'type-leak-render-core';

/**
 * The symbol `rename-symbol` renames in the packed copy. The export is renamed
 * and the function kept, so the module still loads, every call inside it still
 * reaches the function, and the build still runs; only a dependant reading the
 * old name can tell.
 *
 * ⚠️ That holds only for a symbol no other module in the package imports, and
 * which the probe's route calls do not read. When the entry also defines the symbol,
 * renaming its export affects internal importers too. The plant once renamed
 * `headerBoxNumber`, which `src/assertions/bodies/a50.ts` imports, and then
 * `rigc --version`, both builds, render and the skills all died on the
 * missing export while the case stayed green by reading one step (issue
 * #1184). `loadPosable` is imported by no shipped module, and `alone` on the
 * plant measures that on every run: the day something inside imports it, the
 * other steps go red and the case says so.
 */
export const RENAME_PLANT = { entry: './render', symbol: 'loadPosable', renamed: 'loadPosableRenamed' };

/**
 * The named entry each drop plant takes out of the packed map: `./render`, one
 * of the three #1167 added, and each of the three #1212 added — a plant per
 * entry, because each is a different dependant's import that has to go red by
 * its own name.
 */
export type DropPlant = 'drop-render-shared-entry' | 'drop-named-entry' | 'drop-rig-entry' | 'drop-mesh-entry' | 'drop-errors-entry' | 'drop-meshcompare-entry' | 'drop-core-named-entry';
// ⚠️ `./core`'s plant is `drop-core-named-entry`, not `drop-core-entry`: that name was
// taken by #1061 for `cli_core.ts` leaving `files`, a different fault at a different step.
export const DROPPED_ENTRIES: Record<DropPlant, string> = {
  'drop-render-shared-entry': './render-shared',
  'drop-named-entry': './render',
  'drop-rig-entry': './rig',
  'drop-mesh-entry': './mesh',
  'drop-errors-entry': './errors',
  'drop-meshcompare-entry': './meshcompare',
  'drop-core-named-entry': './core',
};
export const isDropPlant = (plant: Plant): plant is DropPlant => plant in DROPPED_ENTRIES;

/**
 * What `fork-compile-error` does to the packed `src/rig.ts`: the import of
 * `CompileError` from `./errors.ts` replaced by a class of its own, so the
 * parser throws an error that is a `CompileError` by name and by message and
 * is NOT the class `rig-c/errors` exports. Nothing in the package imports
 * `CompileError` through `src/rig.ts` and a valid spec throws nothing, so the
 * module loads and every build runs; only a dependant that catches the
 * parser's refusal by its class — `instanceof` across the package boundary,
 * issue #1212 — can tell, and the call probe has to go red alone.
 */
export const FORK_ERROR_IMPORT = "import { CompileError, NotImplementedError } from './errors.ts';";
export const FORK_ERROR_PLANTED = "import { NotImplementedError } from './errors.ts';\nclass CompileError extends Error { constructor(message?: string, readonly code?: string) { super(message); } }";
export const FORK_ERROR_MODULE = 'src/rig.ts';

/**
 * What `type-leak-render-core` does to the packed `src/render_core.ts`: the
 * type import of renderer types from `./render_shared/pose.ts` pointed back at
 * `./render.ts` as #1679 had it (issue #1683). Bun erases type imports at run
 * time so every runtime probe and build passes, and `tsc` without the runtime
 * has to go red at `exports-without-runtime` alone, naming
 * `rig-c/render-shared`, `rig-c/passthrough` and `rig-c/seam`.
 */
export const TYPE_LEAK_MODULE = 'src/render_core.ts';
export const TYPE_LEAK_IMPORT = "  SlotSubset,\n} from './render_shared/pose.ts';";
export const TYPE_LEAK_PLANTED = "  SlotSubset,\n} from './render.ts';";
export const TYPE_LEAK_ENTRIES = ['./render-shared', './passthrough', './seam'] as const;

/**
 * What `import-node-in-core` puts at the top of the packed core index: an
 * import of a node builtin that nothing calls. Bun loads it, so every other
 * step still runs; vite tree-shakes the binding and, unrefused, would bundle
 * it to nothing — which is exactly the silence the browser probe refusal exists for.
 */
export const NODE_PLANT_MODULE = 'src/core/index.ts';
export const NODE_PLANT_LINE = "import { readFileSync as plantedNodeRead } from 'node:fs';\nexport const plantedNodeReader = plantedNodeRead;\n";

/**
 * The line of the packed `src/cli/core_commands.ts` that registers the core
 * entry's `build` body (issue #1060), which the two core-build plants replace.
 *
 * Patching this registration isolates the core build. Removing a static
 * import would also break `rigc --version`. The full entry registers its own
 * build. The plant expectations require every unrelated step to stay green.
 */
export const CORE_BUILD_LINE = '  build: ({ flags, now, sourceDateEpoch }) => runBuild(flags, MODEL_AND_TEXT_GATE, null, now, sourceDateEpoch),';
export const CORE_BUILD_MODULE = 'src/cli/core_commands.ts';
export const CORE_BUILD_PLANTS: Record<'refuse-core-build' | 'move-core-byte', string> = {
  'refuse-core-build': "  build: () => { throw new UsageError('install smoke plant: the core entry\\'s build refuses before it compiles'); },",
  // After the gate and after the write, so the gate passes and the files land:
  // one byte appended to the atlas the core entry wrote, which only the
  // comparison against the round-tripped build can see.
  'move-core-byte':
    "  build: ({ flags, now, sourceDateEpoch }) => { runBuild(flags, MODEL_AND_TEXT_GATE, null, now, sourceDateEpoch); const at = join(flags.out, 'skeleton.atlas'); writeFileSync(at, `${readFileSync(at, 'utf8')}\\n`); },",
};
