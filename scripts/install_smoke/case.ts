import { appendFileSync, existsSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { NAME, RUNTIME } from './package.ts';
import { caseCommandRunner, childExit, installProblem, type RecordChild } from './child.ts';
import { type TimePhase } from './timing.ts';
import { tarballFor } from './tarball.ts';
import { type CaseContext, type CaseResult, type CaseSpec, mkdirIn } from './case-context.ts';
import { writeFixture, buildCore, buildWithRuntime } from './builds.ts';
import { FULL_OUT } from './build-evidence.ts';
import { probeImports, probeRuntimeFreeImports } from './imports.ts';
import { probeMeshComparison, probeCore, renderAndCheck } from './runtime-free.ts';
import { checkReview, checkSkills, checkShim } from './commands.ts';

export function runCase(spec: CaseSpec, work: string, keep: boolean, typecheckedCases: readonly string[], timePhase: TimePhase): CaseResult {
  const faults: string[] = [];
  const steps: string[] = [];
  const notes: string[] = [];
  const result: CaseResult = { name: spec.name, faults, steps, notes, output: '' };
  const fault = (step: string, message: string): void => {
    faults.push(message);
    steps.push(step);
  };
  const recordChild: RecordChild = (json) => {
    console.log(`  SMOKE_CHILD[${spec.name}] ${json}`);
    if (keep) appendFileSync(join(work, 'child-failures.jsonl'), json + '\n');
  };
  const run = caseCommandRunner(recordChild);

  const built = timePhase('pack', `tarball-${spec.source.kind}`, () => tarballFor(work, spec.source, spec.plant, run));
  for (const f of built.faults) fault('pack', f);
  if (built.tgz === '') return result;
  notes.push(`the tarball carries ${built.paths.length} path(s)`);
  if (built.evidence !== '') notes.push(built.evidence);

  // An EMPTY directory with a package.json of its own, so npm resolves here and
  // does not walk up into whatever this temp directory happens to sit under.
  // `realpathSync` because a module specifier resolves through the real path:
  // on macOS this temp directory is reached as /var/… and reported as /private/var/…,
  // and the control below compares the two. `.native`, because on Windows the
  // temp directory is reached through an 8.3 short name (`RUNNER~1`) that the
  // JavaScript `realpathSync` keeps and the module resolver expands, so the two
  // spellings of one directory read as "not under" each other (issue #1214);
  // the native call asks the OS for the final path, which is the long name.
  const home = realpathSync.native(mkdirIn(work, spec.dirName));
  writeFileSync(join(home, 'package.json'), `${JSON.stringify({ name: 'rigc-install-smoke', private: true, version: '0.0.0' }, null, 2)}\n`);

  const install = timePhase('install', 'package', () =>
    spec.installer === 'npm'
      ? run('npm', ['install', built.tgz, '--no-audit', '--no-fund'], home)
      : run('bun', ['add', built.tgz], home));
  result.output += install.out;
  const pkgRoot = join(home, 'node_modules', NAME);
  const packageProblem = installProblem(install, existsSync(join(pkgRoot, 'package.json')), `node_modules/${NAME}/package.json under ${home}`);
  if (packageProblem !== null) {
    fault(
      'install',
      `SMOKE_INSTALL_EMPTY_DIR: ${spec.installer} install of ${built.tgz} ${packageProblem}. ${install.out.trim().slice(0, 4000)}`,
    );
    if (!keep) rmSync(home, { recursive: true, force: true });
    return result;
  }

  // On Windows `.bin/rigc` is npm's shell-script shim, which only a POSIX shell
  // runs; the shim a Windows caller runs is `rigc.cmd` from npm and `rigc.exe`
  // from bun (issue #1214).
  const bin = join(home, 'node_modules', '.bin', process.platform !== 'win32' ? 'rigc' : spec.installer === 'npm' ? 'rigc.cmd' : 'rigc.exe');
  if (!existsSync(bin)) {
    fault('install', `SMOKE_INSTALL_EMPTY_DIR: the install wrote no node_modules/.bin/rigc under ${home}, so the package's own \`bin\` entry never reached a shim`);
  }

  // 🔒 Phase one: the install as a user receives it — no runtime (issue #1061).
  // The package declares spine-core as a devDependency, so an install that
  // fetched it is installing some other package than the one this tree packs.
  const runtimeDir = join(home, 'node_modules', '@esotericsoftware', 'spine-core');
  const corePkg = join(runtimeDir, 'package.json');
  const shippedManifest = JSON.parse(readFileSync(join(pkgRoot, 'package.json'), 'utf8')) as { version?: string; devDependencies?: Record<string, string> };
  const pkgVersion = shippedManifest.version ?? '';
  const runtimeWanted = shippedManifest.devDependencies?.[RUNTIME] ?? null;
  if (existsSync(corePkg)) {
    fault(
      'install',
      `SMOKE_INSTALL_HAS_NO_SPINE_CORE: the install brought ${RUNTIME} ${(JSON.parse(readFileSync(corePkg, 'utf8')) as { version?: string }).version ?? ''} into node_modules, so it is not the install a user of this package receives — the runtime is a devDependency and nothing installs it`,
    );
  } else {
    notes.push(`installed without ${RUNTIME} (a devDependency${runtimeWanted === null ? '' : ` at ${runtimeWanted}`}, not installed)`);
  }
  const expectVersion = (step: string, entry: string, says: string): void => {
    const ran = run(bin, ['--version'], home);
    result.output += ran.out;
    const lines = ran.out.split('\n');
    if (ran.status !== 0 || !lines.includes(pkgVersion) || !ran.out.includes(says)) {
      fault(step, `SMOKE_VERSION_NAMES_THE_ENTRY: \`node_modules/.bin/rigc --version\` ${childExit(ran)} printing ${JSON.stringify(ran.out.trim().slice(0, 600))}; ${pkgVersion} and "${says}" were required — the launcher has to run ${entry} here and say so`);
    } else {
      notes.push(`--version: ${ran.out.trim().split('\n').join(' / ')}`);
    }
  };

  const ctx: CaseContext = { spec, home, bin, run, recordChild, timePhase, result, fault };
  writeFixture(ctx);
  expectVersion('version', 'cli_core.ts', `entry: cli_core.ts — ${RUNTIME} absent`);
  const coreBuilt = buildCore(ctx);

  // 🔒 Phase two: the runtime installed beside the package, by the version the
  // package declares — and the SAME `rigc` now runs cli.ts and the round trip.
  // The emitted skeleton names that version back, and those two have to be the
  // same fact.
  let coreVersion: string | null = null;
  if (runtimeWanted === null) {
    fault('runtime', `SMOKE_RUNTIME_INSTALLS_BESIDE: the installed package.json declares no ${RUNTIME} devDependency, so there is no version to install beside it`);
  } else {
    const beside = timePhase('install', 'runtime', () =>
      spec.installer === 'npm'
        ? run('npm', ['install', `${RUNTIME}@${runtimeWanted}`, '--no-save', '--no-audit', '--no-fund'], home)
        : run('bun', ['add', `${RUNTIME}@${runtimeWanted}`], home));
    result.output += beside.out;
    const runtimeProblem = installProblem(beside, existsSync(corePkg), corePkg);
    if (runtimeProblem !== null) {
      fault('runtime', `SMOKE_RUNTIME_INSTALLS_BESIDE: ${spec.installer} install of ${RUNTIME}@${runtimeWanted} ${runtimeProblem}. ${beside.out.trim().slice(0, 2000)}`);
    } else {
      coreVersion = (JSON.parse(readFileSync(corePkg, 'utf8')) as { version?: string }).version ?? null;
      notes.push(`${RUNTIME} ${coreVersion ?? '(no version field)'} installed beside it`);
    }
  }
  if (coreVersion !== null) expectVersion('version', 'cli.ts', `entry: cli.ts — ${RUNTIME} ${coreVersion} present`);
  buildWithRuntime(ctx, coreBuilt, coreVersion);
  const runExportsProbe = probeImports(ctx, built.paths);

  // 🔒 Phase three: the runtime taken away again, and the build rendered and
  // checked by the core entry. `check` is held against the frames `render` just
  // wrote, so it measures that the core entry reads the build and the frames,
  // not how the rig looks.
  //
  // ⚖️ It reads `build/`, the round-tripped build, and not `core-build/`: the
  // comparison above holds the two to the same bytes, so the input is the same
  // either way, and reading the full entry's keeps a broken core build from
  // also reddening render and check — the `refuse-core-build` plant goes red at
  // one step, which is what shows render and check are untouched by it.
  rmSync(runtimeDir, { recursive: true, force: true });
  rmSync(dirname(runtimeDir), { recursive: true, force: true });
  if (!existsSync(runtimeDir)) {
    expectVersion('version', 'cli_core.ts', `entry: cli_core.ts — ${RUNTIME} absent`);
    probeRuntimeFreeImports(ctx, runExportsProbe, typecheckedCases);
    const outDir = join(home, FULL_OUT);
    probeMeshComparison(ctx, outDir);
    probeCore(ctx, outDir);
    renderAndCheck(ctx, outDir);
    checkReview(ctx);
  }

  checkSkills(ctx, pkgRoot);
  checkShim(ctx);

  if (!keep) rmSync(home, { recursive: true, force: true });
  return result;
}
