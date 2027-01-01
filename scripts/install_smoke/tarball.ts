import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { ROOT, RUNTIME } from './package.ts';
import { childExit, succeeded, type RunCommand } from './child.ts';
import { NAMED_EXPORTS } from './import-surface.ts';
import { type Plant, isDropPlant, DROPPED_ENTRIES, RENAME_PLANT, FORK_ERROR_MODULE, FORK_ERROR_IMPORT, FORK_ERROR_PLANTED, NODE_PLANT_MODULE, NODE_PLANT_LINE, CORE_BUILD_MODULE, CORE_BUILD_LINE, CORE_BUILD_PLANTS, TYPE_LEAK_MODULE, TYPE_LEAK_IMPORT, TYPE_LEAK_PLANTED } from './plant-targets.ts';

/** Where a case's tarball comes from: packed out of this tree, or the bytes the registry wait fetched. */
export type Source = { kind: 'tree' } | { kind: 'registry'; spec: string; tgz: string };

/**
 * A tarball to install, packed either out of this tree or downloaded from the
 * registry, and then — if a plant is asked for — extracted, patched and packed
 * again from the patched copy.
 *
 * 🔒 The patch never touches the worktree. `npm pack` writes into `work`, the
 * extraction is under `work`, and the second pack reads the extraction.
 */
export function tarballFor(
  work: string,
  source: Source,
  plant: Plant,
  run: RunCommand,
): { tgz: string; faults: string[]; paths: string[]; evidence: string } {
  const faults: string[] = [];
  const packDir = join(work, 'pack');
  mkdirSync(packDir, { recursive: true });

  // The registry arm does not fetch: the wait already did, and "served" means
  // exactly that fetch succeeded (issue #833). A copy of those bytes is what
  // every case installs, so no second fetch can go red on a tarball the
  // registry is still propagating and be printed as a broken artifact.
  if (source.kind === 'registry') copyFileSync(source.tgz, join(packDir, basename(source.tgz)));
  const packed =
    source.kind === 'tree'
      ? run('npm', ['pack', ROOT, '--pack-destination', packDir, '--silent'], work)
      : null;
  const tarballs = existsSync(packDir) ? readdirSync(packDir).filter((f) => f.endsWith('.tgz')) : [];
  if ((packed !== null && !succeeded(packed)) || tarballs.length !== 1) {
    const result = packed === null ? 'copying the registry tarball' : `\`npm pack\` ${childExit(packed)}`;
    faults.push(
      `SMOKE_PACK_WROTE_A_TARBALL: ${result} left ${tarballs.length} tarball(s) in ${packDir}; one was required. ${packed?.out.trim() ?? ''}`,
    );
    return { tgz: '', faults, paths: [], evidence: '' };
  }
  const first = join(packDir, tarballs[0]);
  const paths = tarPaths(first, work, run);
  if (typeof paths === 'string') {
    return { tgz: '', faults: [`SMOKE_PACK_WROTE_A_TARBALL: ${paths}`], paths: [], evidence: '' };
  }
  if (plant === 'none') return { tgz: first, faults, paths, evidence: '' };

  // Extract, patch, pack again. `npm pack <dir>` reads that directory's own
  // package.json, so a `files` entry removed from the extraction is a file the
  // second tarball does not carry.
  const patchDir = join(work, 'patched');
  mkdirSync(patchDir, { recursive: true });
  const untar = run('tar', ['-xzf', first, '-C', patchDir], work);
  const pkgDir = join(patchDir, 'package');
  if (!succeeded(untar) || !existsSync(join(pkgDir, 'package.json'))) {
    faults.push(`SMOKE_PLANT_APPLIED: extracting ${first} left no package/package.json under ${patchDir}. ${untar.out.trim()}`);
    return { tgz: '', faults, paths: [], evidence: '' };
  }

  const pkgPath = join(pkgDir, 'package.json');
  const pkg = JSON.parse(readFileSync(pkgPath, 'utf8')) as {
    files?: string[];
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
    exports?: Record<string, string>;
  };
  if (plant === 'drop-plate') {
    pkg.files = (pkg.files ?? []).filter((entry) => entry !== 'tools/plate.ts');
    writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`);
  } else if (plant === 'add-dependency') {
    pkg.dependencies = { ...(pkg.dependencies ?? {}), [RUNTIME]: pkg.devDependencies?.[RUNTIME] ?? 'latest' };
    writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`);
  } else if (plant === 'drop-core-entry') {
    pkg.files = (pkg.files ?? []).filter((entry) => entry !== 'cli_core.ts');
    writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`);
  } else if (plant === 'drop-skills') {
    pkg.files = (pkg.files ?? []).filter((entry) => entry !== 'skills');
    writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`);
  } else if (plant === 'drop-exports') {
    delete pkg.exports;
    writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`);
  } else if (plant === 'add-export-pattern') {
    pkg.exports = { ...pkg.exports, './*.ts': './*.ts' };
    writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`);
  } else if (isDropPlant(plant)) {
    pkg.exports = Object.fromEntries(Object.entries(pkg.exports ?? {}).filter(([key]) => key !== DROPPED_ENTRIES[plant]));
    writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`);
  } else if (plant === 'stub-render-shared-sampler') {
    const victim = join(pkgDir, NAMED_EXPORTS['./render-shared']);
    const text = readFileSync(victim, 'utf8');
    const line = '  sampleSetupPose,';
    if (text.split(line).length !== 2) {
      faults.push('SMOKE_PLANT_APPLIED: the renderer read entry has no unique sampleSetupPose re-export');
      return { tgz: '', faults, paths: [], evidence: '' };
    }
    writeFileSync(victim, text.replace(line, '') + '\nexport function sampleSetupPose() { return []; }\n');
  } else if (plant === 'rename-symbol') {
    // The export renamed and the function kept, so every call inside the
    // defining module still reaches it: `export function X(` becomes
    // `function X(`, and an `export { X as Renamed }` is appended. A module
    // that IMPORTS X would not survive this, which is why RENAME_PLANT names a
    // symbol nothing inside imports and `alone` holds it. Checked below, on
    // the tarball.
    const victim = join(pkgDir, NAMED_EXPORTS[RENAME_PLANT.entry]);
    const declared = `export function ${RENAME_PLANT.symbol}(`;
    const text = existsSync(victim) ? readFileSync(victim, 'utf8') : '';
    if (text.split(declared).length !== 2) {
      faults.push(`SMOKE_PLANT_APPLIED: ${NAMED_EXPORTS[RENAME_PLANT.entry]} declares \`${declared}\` ${text.split(declared).length - 1} time(s) where once was required, so the rename plants nothing`);
      return { tgz: '', faults, paths: [], evidence: '' };
    }
    writeFileSync(victim, `${text.replace(declared, `function ${RENAME_PLANT.symbol}(`)}\nexport { ${RENAME_PLANT.symbol} as ${RENAME_PLANT.renamed} };\n`);
  } else if (plant === 'fork-compile-error') {
    const victim = join(pkgDir, FORK_ERROR_MODULE);
    const text = existsSync(victim) ? readFileSync(victim, 'utf8') : '';
    if (text.split(FORK_ERROR_IMPORT).length !== 2) {
      faults.push(`SMOKE_PLANT_APPLIED: ${FORK_ERROR_MODULE} carries \`${FORK_ERROR_IMPORT}\` ${text.split(FORK_ERROR_IMPORT).length - 1} time(s) where once was required, so the plant "${plant}" plants nothing`);
      return { tgz: '', faults, paths: [], evidence: '' };
    }
    writeFileSync(victim, text.replace(FORK_ERROR_IMPORT, FORK_ERROR_PLANTED));
  } else if (plant === 'import-node-in-core') {
    const victim = join(pkgDir, NODE_PLANT_MODULE);
    if (!existsSync(victim)) {
      faults.push(`SMOKE_PLANT_APPLIED: ${NODE_PLANT_MODULE} is not in the packed tree, so the plant "${plant}" plants nothing`);
      return { tgz: '', faults, paths: [], evidence: '' };
    }
    writeFileSync(victim, `${NODE_PLANT_LINE}${readFileSync(victim, 'utf8')}`);
  } else if (plant === 'refuse-core-build' || plant === 'move-core-byte') {
    const victim = join(pkgDir, CORE_BUILD_MODULE);
    const text = existsSync(victim) ? readFileSync(victim, 'utf8') : '';
    if (text.split(CORE_BUILD_LINE).length !== 2) {
      faults.push(`SMOKE_PLANT_APPLIED: ${CORE_BUILD_MODULE} carries \`${CORE_BUILD_LINE.trim()}\` ${text.split(CORE_BUILD_LINE).length - 1} time(s) where once was required, so the plant "${plant}" plants nothing`);
      return { tgz: '', faults, paths: [], evidence: '' };
    }
    writeFileSync(victim, text.replace(CORE_BUILD_LINE, CORE_BUILD_PLANTS[plant]));
  } else if (plant === 'type-leak-render-core') {
    const victim = join(pkgDir, TYPE_LEAK_MODULE);
    const text = existsSync(victim) ? readFileSync(victim, 'utf8').replace(/\r\n/g, '\n') : '';
    if (text.split(TYPE_LEAK_IMPORT).length !== 2) {
      faults.push(`SMOKE_PLANT_APPLIED: ${TYPE_LEAK_MODULE} carries \`${TYPE_LEAK_IMPORT}\` ${text.split(TYPE_LEAK_IMPORT).length - 1} time(s) where once was required, so the plant "${plant}" plants nothing`);
      return { tgz: '', faults, paths: [], evidence: '' };
    }
    writeFileSync(victim, text.replace(TYPE_LEAK_IMPORT, TYPE_LEAK_PLANTED));
  } else {
    const victim = join(pkgDir, 'src', 'validate.ts');
    if (!existsSync(victim)) {
      faults.push(`SMOKE_PLANT_APPLIED: src/validate.ts is not in the packed tree, so removing it plants nothing`);
      return { tgz: '', faults, paths: [], evidence: '' };
    }
    rmSync(victim);
  }

  const repackDir = join(work, 'repack');
  mkdirSync(repackDir, { recursive: true });
  const repacked = run('npm', ['pack', pkgDir, '--pack-destination', repackDir, '--silent'], work);
  const again = readdirSync(repackDir).filter((f) => f.endsWith('.tgz'));
  if (!succeeded(repacked) || again.length !== 1) {
    faults.push(`SMOKE_PLANT_APPLIED: re-packing the patched copy ${childExit(repacked)} with ${again.length} tarball(s). ${repacked.out.trim()}`);
    return { tgz: '', faults, paths: [], evidence: '' };
  }
  const second = join(repackDir, again[0]);

  // 🚨 The control on the plant itself, read out of the TARBALL that will be
  // installed rather than out of the directory it was packed from. A plant that
  // removed nothing would let the case go green on a package that is still
  // whole, and the inverted verdict in the CLI would then be reporting that a correct
  // package fails.
  //
  // ⚠️ Some plants change the path list and the rest do not, so one clause
  // cannot serve both: `add-dependency` and the `exports` plants leave every
  // path where it was and edit `package.json`, the rename and the two core-build
  // plants edit one shipped module, and a clause written only for the first
  // kind would pass them by construction.
  const before = new Set(paths);
  const after = tarPaths(second, work, run);
  if (typeof after === 'string') {
    return { tgz: '', faults: [`SMOKE_PLANT_APPLIED: ${after}`], paths: [], evidence: '' };
  }
  const gone = [...before].filter((p) => !after.includes(p));
  let evidence = '';
  if (plant === 'add-dependency') {
    const shipped = run('tar', ['-xzOf', second, 'package/package.json'], work);
    const deps = succeeded(shipped) ? ((JSON.parse(shipped.stdout) as { dependencies?: Record<string, string> }).dependencies ?? {}) : {};
    if (!succeeded(shipped) || !(RUNTIME in deps)) {
      faults.push(
        `SMOKE_PLANT_APPLIED: the packed package.json declares ${Object.keys(deps).join(', ') || 'no dependencies'}, not ${RUNTIME}, so nothing was planted and a red below would be somebody else's fault`,
      );
    } else {
      evidence = `the packed package.json declares ${RUNTIME} ${deps[RUNTIME]} in dependencies, where the tree declares it only as a devDependency`;
    }
  } else if (isDropPlant(plant)) {
    const dropped = DROPPED_ENTRIES[plant];
    const shipped = run('tar', ['-xzOf', second, 'package/package.json'], work);
    const map = succeeded(shipped) ? (JSON.parse(shipped.stdout) as { exports?: Record<string, string> }).exports : undefined;
    const kept = Object.keys(NAMED_EXPORTS).filter((key) => key !== dropped);
    if (map === undefined || dropped in map || kept.some((key) => !(key in map))) {
      faults.push(
        `SMOKE_PLANT_APPLIED: the packed package.json maps ${map === undefined ? 'no exports' : `exports ${Object.keys(map).join(', ')}`}, and a map without ${dropped} and with every other named entry was required, so the plant "${plant}" planted something else`,
      );
    } else {
      evidence = `the packed package.json maps ${Object.keys(map).length} exports key(s), ${dropped} not among them`;
    }
  } else if (plant === 'fork-compile-error') {
    const shipped = run('tar', ['-xzOf', second, `package/${FORK_ERROR_MODULE}`], work);
    if (!succeeded(shipped) || shipped.stdout.includes(FORK_ERROR_IMPORT) || !shipped.stdout.includes(FORK_ERROR_PLANTED)) {
      faults.push(`SMOKE_PLANT_APPLIED: the packed ${FORK_ERROR_MODULE} still imports CompileError from ./errors.ts, or does not declare its own as the plant "${plant}" writes it, so nothing was planted`);
    } else {
      evidence = `the packed ${FORK_ERROR_MODULE} declares a CompileError of its own rather than importing the one ./errors.ts exports`;
    }
  } else if (plant === 'stub-render-shared-sampler') {
    const shipped = run('tar', ['-xzOf', second, `package/${NAMED_EXPORTS['./render-shared']}`], work);
    if (!succeeded(shipped) || !shipped.stdout.includes('export function sampleSetupPose() { return []; }')) {
      faults.push('SMOKE_PLANT_APPLIED: the packed read entry does not carry the sampleSetupPose stub');
    } else evidence = 'the packed read entry exports a callable sampleSetupPose returning no frames';
  } else if (plant === 'rename-symbol') {
    const file = NAMED_EXPORTS[RENAME_PLANT.entry];
    const shipped = run('tar', ['-xzOf', second, `package/${file}`], work);
    const renamed = `export { ${RENAME_PLANT.symbol} as ${RENAME_PLANT.renamed} };`;
    if (!succeeded(shipped) || shipped.stdout.includes(`export function ${RENAME_PLANT.symbol}(`) || !shipped.stdout.includes(renamed)) {
      faults.push(`SMOKE_PLANT_APPLIED: the packed ${file} does not export ${RENAME_PLANT.symbol} under the name ${RENAME_PLANT.renamed} alone, so the plant "${plant}" planted nothing`);
    } else {
      evidence = `the packed ${file} exports ${RENAME_PLANT.symbol} as ${RENAME_PLANT.renamed} and no longer under its own name`;
    }
  } else if (plant === 'import-node-in-core') {
    const shipped = run('tar', ['-xzOf', second, `package/${NODE_PLANT_MODULE}`], work);
    if (!succeeded(shipped) || !shipped.stdout.startsWith(NODE_PLANT_LINE)) {
      faults.push(`SMOKE_PLANT_APPLIED: the packed ${NODE_PLANT_MODULE} does not open with the planted import of node:fs, so the plant "${plant}" planted nothing`);
    } else {
      evidence = `the packed ${NODE_PLANT_MODULE} opens with an import of node:fs`;
    }
  } else if (plant === 'refuse-core-build' || plant === 'move-core-byte') {
    const shipped = run('tar', ['-xzOf', second, `package/${CORE_BUILD_MODULE}`], work);
    if (!succeeded(shipped) || shipped.stdout.includes(CORE_BUILD_LINE) || !shipped.stdout.includes(CORE_BUILD_PLANTS[plant])) {
      faults.push(`SMOKE_PLANT_APPLIED: the packed ${CORE_BUILD_MODULE} still registers the core entry's build as the tree does, or not as the plant "${plant}" writes it, so nothing was planted`);
    } else {
      evidence = `the packed ${CORE_BUILD_MODULE} registers the core entry's build as \`${CORE_BUILD_PLANTS[plant].trim()}\``;
    }
  } else if (plant === 'type-leak-render-core') {
    const shipped = run('tar', ['-xzOf', second, `package/${TYPE_LEAK_MODULE}`], work);
    const shippedText = shipped.stdout.replace(/\r\n/g, '\n');
    if (!succeeded(shipped) || shippedText.includes(TYPE_LEAK_IMPORT) || !shippedText.includes(TYPE_LEAK_PLANTED)) {
      faults.push(`SMOKE_PLANT_APPLIED: the packed ${TYPE_LEAK_MODULE} still imports its renderer types from ./render_shared/pose.ts, or not from ./render.ts as the plant "${plant}" writes it, so nothing was planted`);
    } else {
      evidence = `the packed ${TYPE_LEAK_MODULE} imports its renderer types from ./render.ts instead of ./render_shared/pose.ts`;
    }
  } else if (plant === 'drop-exports' || plant === 'add-export-pattern') {
    const shipped = run('tar', ['-xzOf', second, 'package/package.json'], work);
    const map = succeeded(shipped) ? (JSON.parse(shipped.stdout) as { exports?: Record<string, string> }).exports : undefined;
    const keys = map === undefined ? [] : Object.keys(map);
    const treeKeys = Object.keys((JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { exports?: Record<string, string> }).exports ?? {});
    const planted =
      succeeded(shipped) &&
      (plant === 'drop-exports'
        ? map === undefined
        : keys.length === treeKeys.length + 1 && map?.['./*.ts'] === './*.ts' && treeKeys.every((key) => map?.[key] === './' + NAMED_EXPORTS[key]));
    if (!planted) {
      faults.push(
        `SMOKE_PLANT_APPLIED: the packed package.json maps ${map === undefined ? 'no exports' : `exports ${keys.join(', ')}`} where the tree maps ${treeKeys.length} key(s), so the plant "${plant}" planted nothing and a red below would be somebody else's fault`,
      );
    } else {
      evidence = `the packed package.json maps ${keys.length} exports key(s) where the tree maps ${treeKeys.length}`;
    }
  } else if (gone.length === 0) {
    faults.push(
      `SMOKE_PLANT_APPLIED: the plant "${plant}" left the packed path list unchanged at ${after.length} path(s), so nothing was planted and a red below would be somebody else's fault`,
    );
  } else {
    // An unrelated omission is not evidence that the requested removal took effect.
    const target = {
      'drop-plate': 'tools/plate.ts',
      'drop-src-module': 'src/validate.ts',
      'drop-core-entry': 'cli_core.ts',
      'drop-skills': 'skills/',
    }[plant];
    const matches = (path: string): boolean => target.endsWith('/') ? path.startsWith(target) : path === target;
    if (!gone.some(matches) || after.some(matches)) {
      faults.push(`SMOKE_PLANT_APPLIED: the plant "${plant}" did not remove ${target} from the pack`);
    } else {
      evidence = `the plant took ${gone.join(', ')} out of the pack`;
    }
  }
  return { tgz: faults.length === 0 ? second : '', faults, paths: after, evidence };
}

/** The paths inside a tarball, as `tar -tzf` lists them, with the leading `package/` stripped. */
function tarPaths(tgz: string, cwd: string, run: RunCommand): string[] | string {
  const listed = run('tar', ['-tzf', tgz], cwd);
  // A partial listing would skip private paths or make a failed repack look like a successful removal.
  if (!succeeded(listed)) return `tar -tzf ${tgz} ${childExit(listed)}. ${listed.out.trim().slice(0, 1500)}`;
  const files = listed.stdout.split('\n').map((line) => line.trim()).filter((line) => line !== '' && !line.endsWith('/'));
  if (!files.includes('package/package.json')) return `tar -tzf ${tgz} listed no package/package.json`;
  return files.map((line) => (line.startsWith('package/') ? line.slice('package/'.length) : line));
}
