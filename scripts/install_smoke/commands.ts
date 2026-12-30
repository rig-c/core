import { existsSync, lstatSync, readFileSync, readdirSync, readlinkSync, realpathSync } from 'node:fs';
import { delimiter, dirname, isAbsolute, join } from 'node:path';
import { type CaseContext } from './case-context.ts';
import { RUNTIME } from './package.ts';
import { childExit, installProblem, onPath, BUN_BINARY } from './child.ts';
import { FULL_OUT } from './build-evidence.ts';

/** `rigc review` from the install (issues #1457, #1486): refused REVIEW_NOT_INSTALLED, the project untouched, before the review package is installed; `review check` exit 0 after. */
const REVIEW_STEP = 'review';

export function checkReview(ctx: CaseContext): void {
  const { home, bin, run, timePhase, spec, fault, result } = ctx;
  const { notes } = result;
  // Issues #1457 and #1486: `rigc review` from the install, the runtime gone. The package is not a dependency, so
  // first the refusal — REVIEW_NOT_INSTALLED and its two guidance lines, exit 2, and the project untouched (rigc
  // never installs) — and then the package those lines name, installed the way the first says (no version: the
  // command a reader runs is the one checked), and `rigc review check` over the round-tripped build, which has to
  // exit 0. The name is read off the refusal rather than written here, so a refusal naming the wrong package fails
  // at the install, not in a second copy of the name.
  const manifestBefore = readFileSync(join(home, 'package.json'), 'utf8');
  const refusal = run(bin, ['review', 'check', FULL_OUT], home);
  result.output += refusal.out;
  // Read off the two streams rather than `out` (see `Ran`): exit 2, nothing on stdout, and the three lines on stderr.
  const named = /^rigc review: REVIEW_NOT_INSTALLED: (\S+) is not installed [^\n]*\nbun add -d (\S+)\nbunx (\S+) (.*)\n$/.exec(refusal.stderr);
  const touched = readFileSync(join(home, 'package.json'), 'utf8') !== manifestBefore;
  if (refusal.status !== 2 || refusal.stdout !== '' || named === null || named[1] !== named[2] || named[1] !== named[3] || named[4] !== `check ${FULL_OUT}` || touched) {
    fault(REVIEW_STEP, `SMOKE_REVIEW_REFUSED_UNTIL_INSTALLED: \`rigc review check ${FULL_OUT}\` with nothing installed beside the package ${childExit(refusal)} printing ${JSON.stringify(refusal.stdout.slice(0, 300))} on stdout and ${JSON.stringify(refusal.stderr.slice(0, 600))} on stderr${touched ? ', and changed package.json' : ''}; exit 2, nothing on stdout, package.json unchanged and the lines "rigc review: REVIEW_NOT_INSTALLED: <package> is not installed …", "bun add -d <package>" and "bunx <package> check ${FULL_OUT}" on stderr were required`);
  } else {
    const reviewPackage = named[1];
    const added = timePhase('install', 'review', () => spec.installer === 'npm' ? run('npm', ['install', '-D', reviewPackage, '--no-audit', '--no-fund'], home) : run('bun', ['add', '-d', reviewPackage], home));
    result.output += added.out;
    const reviewManifest = join(home, 'node_modules', ...reviewPackage.split('/'), 'package.json');
    const reviewProblem = installProblem(added, existsSync(reviewManifest), reviewManifest);
    if (reviewProblem !== null) {
      fault(REVIEW_STEP, `SMOKE_REVIEW_CHECKS_THE_BUILD: ${spec.installer === 'npm' ? 'npm i -D' : 'bun add -d'} ${reviewPackage} ${reviewProblem}. ${added.out.trim().slice(0, 2000)}`);
    } else {
      const reviewRead = JSON.parse(readFileSync(reviewManifest, 'utf8')) as { version?: string; engines?: { bun?: unknown } };
      const reviewVersion = reviewRead.version ?? '(no version field)';
      // The floor the installed review declares (issue #1486), compared here on its own rather than through the
      // launcher's code: under a Bun below it — the declared-minimum job — the launcher's refusal is the run.
      const floor = typeof reviewRead.engines?.bun === 'string' ? /^\s*>=\s*(\d+)\.(\d+)\.(\d+)\s*$/.exec(reviewRead.engines.bun) : null;
      const running = (/^(\d+)\.(\d+)\.(\d+)/.exec(String(process.versions.bun)) ?? []).slice(1, 4).map(Number);
      const below = floor !== null && running.length === 3 && ((): boolean => {
        for (let i = 0; i < 3; i++) if (running[i] !== Number(floor[i + 1])) return running[i] < Number(floor[i + 1]);
        return false;
      })();
      const checked = run(bin, ['review', 'check', FULL_OUT], home);
      result.output += checked.out;
      const tooOld = `rigc review: REVIEW_BUN_TOO_OLD: Bun ${String(process.versions.bun)}, ${reviewPackage} needs ${String(reviewRead.engines?.bun)}\n`;
      if (below) {
        if (checked.status !== 2 || checked.stdout !== '' || checked.stderr !== tooOld) {
          fault(REVIEW_STEP, `SMOKE_REVIEW_CHECKS_THE_BUILD: \`rigc review check ${FULL_OUT}\` under Bun ${String(process.versions.bun)}, below the ${String(reviewRead.engines?.bun)} ${reviewPackage} ${reviewVersion} declares, ${childExit(checked)} printing ${JSON.stringify(checked.stdout.slice(0, 300))} on stdout and ${JSON.stringify(checked.stderr.slice(0, 600))} on stderr; exit 2, nothing on stdout and ${JSON.stringify(tooOld)} were required`);
        } else {
          notes.push(`without ${RUNTIME}: rigc review refused by name until ${reviewPackage} was installed, then refused REVIEW_BUN_TOO_OLD under Bun ${String(process.versions.bun)} (${reviewPackage} ${reviewVersion} needs ${String(reviewRead.engines?.bun)})`);
        }
      } else if (checked.status !== 0) {
        fault(REVIEW_STEP, `SMOKE_REVIEW_CHECKS_THE_BUILD: \`rigc review check ${FULL_OUT}\` with ${reviewPackage} ${reviewVersion} installed beside the package ${childExit(checked)}, and 0 was required. ${checked.out.trim().slice(0, 2000)}`);
      } else {
        notes.push(`without ${RUNTIME}: rigc review refused by name until ${reviewPackage} was installed, then \`review check ${FULL_OUT}\` through ${reviewPackage} ${reviewVersion} exited 0 (${checked.out.trim().split('\n').join(' / ').slice(0, 240)})`);
      }
    }
  }
}

export function checkSkills(ctx: CaseContext, pkgRoot: string): void {
  const { home, bin, run, fault, result } = ctx;
  const { notes } = result;
  // The skills, the way an agent host needs them (issue #831): the INSTALLED
  // package links its own `skills/` into a directory of this install — one with a
  // space in it, so a link that was not relative-and-quoted-safe would show —
  // and the entry skill is read back through the link. A checkout cannot see
  // this: the command finds the skills from where it is installed, and a tree
  // always has them.
  const skillsDir = join(home, 'agent skills');
  const skills = run(bin, ['skills', 'install', '--dir', skillsDir], home);
  result.output += skills.out;
  const entryLink = join(skillsDir, 'rigc');
  const shippedEntry = join(pkgRoot, 'skills', 'rigc', 'SKILL.md');
  if (skills.status !== 0) {
    fault('skills', `SMOKE_SKILLS_INSTALL_FROM_THE_PACKAGE: \`node_modules/.bin/rigc skills install --dir <tmp>\` ${childExit(skills)}, so the package's skills/ directory did not reach a host directory. ${skills.out.trim().slice(0, 2000)}`);
  } else if (!existsSync(join(entryLink, 'SKILL.md')) || !lstatSync(entryLink).isSymbolicLink()) {
    fault('skills', `SMOKE_SKILLS_INSTALL_FROM_THE_PACKAGE: skills install exited 0 and ${entryLink} is ${existsSync(entryLink) ? 'not a link' : 'not there'}, so rigc/SKILL.md cannot be read through one`);
  } else if (isAbsolute(readlinkSync(entryLink)) || realpathSync(entryLink) !== realpathSync(dirname(shippedEntry))) {
    fault('skills', `SMOKE_SKILLS_INSTALL_FROM_THE_PACKAGE: ${entryLink} links to ${readlinkSync(entryLink)}, and a relative link to ${dirname(shippedEntry)} was required`);
  } else if (!readFileSync(join(entryLink, 'SKILL.md')).equals(readFileSync(shippedEntry))) {
    fault('skills', `SMOKE_SKILLS_INSTALL_FROM_THE_PACKAGE: rigc/SKILL.md read through ${entryLink} is not the bytes of ${shippedEntry}`);
  } else {
    notes.push(`skills install linked ${readdirSync(skillsDir).length} skill(s) from the install; rigc/SKILL.md read through ${readlinkSync(entryLink)}`);
  }
}

export function checkShim(ctx: CaseContext): void {
  const { home, bin, run, recordChild, fault, result } = ctx;
  const { notes } = result;
  // The shim's own promise, measured rather than assumed: with bun off PATH the
  // `bin` entry has to say so in one sentence instead of dying as `env: bun: No
  // such file or directory`.
  const bunPath = onPath('bun', recordChild);
  if (bunPath === null) {
    notes.push('SKIP the without-bun control: bun is not on PATH in this run, which is the state it is about');
  } else {
    // EVERY directory on PATH that holds a bun, not only the first: with a
    // version under test put in front of the machine's own — which is how the
    // declared minimum is measured by hand (issue #1214) — removing the first
    // leaves the second, the shim finds it, and the control goes red on every
    // case for a bun that was never absent.
    // Windows spells the variable `Path`, and a second key spelled `PATH`
    // beside it leaves which one the child reads to the order of the two.
    const pathKey = Object.keys(process.env).find((key) => key.toUpperCase() === 'PATH') ?? 'PATH';
    const parts = (process.env[pathKey] ?? '').split(delimiter);
    const bunDirs = [...new Set([dirname(bunPath), ...parts.filter((part) => part !== '' && existsSync(join(part, BUN_BINARY)))])];
    const bunDir = bunDirs.join(delimiter);
    const stripped = parts.filter((part) => !bunDirs.includes(part));
    const nodePath = onPath('node', recordChild);
    if (nodePath !== null && bunDirs.includes(dirname(nodePath))) {
      notes.push(`SKIP the without-bun control: node and bun share ${dirname(nodePath)}, so removing it would remove the shim's own interpreter`);
    } else {
      const withoutBun = run(bin, ['--version'], home, { ...process.env, [pathKey]: stripped.join(delimiter) });
      if (withoutBun.status === 0 || !/runs on Bun/.test(withoutBun.out)) {
        fault(
          'shim',
          `SMOKE_SHIM_NAMES_BUN_WHEN_BUN_IS_ABSENT: with ${bunDir} off PATH the shim ${childExit(withoutBun)} saying ${JSON.stringify(withoutBun.out.trim().slice(0, 400))}; a non-zero exit naming Bun was required`,
        );
      } else {
        notes.push('with bun off PATH the shim names Bun and stops');
      }
    }
  }
}
