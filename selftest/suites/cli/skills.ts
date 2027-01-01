import { ROOT } from '../../support/root.ts';
import { mkdtempSync, existsSync, readFileSync, writeFileSync, mkdirSync, rmSync, cpSync, readdirSync, symlinkSync, realpathSync, lstatSync, readlinkSync } from 'node:fs';
import { join } from 'node:path';
import { harnessTemp } from '../../support/harness-temp.ts';
import { spawnSync } from 'node:child_process';
import { probeDetail } from '../../support/report.ts';
import { absentTree } from '../../support/entry-probes.ts';
import { raisedBy } from '../../support/plant-faults.ts';
import { trackedFiles } from '../../support/tracked-paths.ts';
import { packageNameOf } from '../../support/package-paths.ts';

function skillsControls(say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  // --- CLI97–CLI99: `rigc skills install` (issue #831) ----------------------
  //
  // Every run below is a real subprocess in its own temp workspace, because the
  // command's default target is a path under the WORKING DIRECTORY and `runCli`
  // runs from the repository root — a green run there would write
  // `.agents/skills/` into the tree this file is measuring. The skills it must
  // install are read off the tree (`skills/<name>/SKILL.md`, tracked), never
  // listed here, and the entry the refusals plant is the first of them.
  {
    const cli = join(ROOT, 'cli.ts');
    const inWs = (cwd: string, args: string[]): { status: number | null; stdout: string; stderr: string } => {
      const ran = spawnSync(process.execPath, [cli, ...args], { cwd, encoding: 'utf8' });
      return { status: ran.status, stdout: ran.stdout, stderr: ran.stderr };
    };
    const shipped = trackedFiles(ROOT)
      .map((path) => /^skills\/([^/]+)\/SKILL\.md$/.exec(path)?.[1])
      .filter((name): name is string => name !== undefined)
      .sort();
    const realSkill = (name: string): string => realpathSync(join(ROOT, 'skills', name));
    const work = mkdtempSync(join(harnessTemp(), 'rigc-skills-install-'));
    const ws = (label: string): string => {
      const dir = join(work, label);
      mkdirSync(dir, { recursive: true });
      return realpathSync(dir);
    };
    /** Every entry under `dir`, as `name -> "link <text>" | "dir" | "file"`, so two moments compare as one string. */
    const snapshot = (dir: string): string =>
      existsSync(dir)
        ? readdirSync(dir)
            .sort()
            .map((name) => {
              const stat = lstatSync(join(dir, name));
              return `${name} ${stat.isSymbolicLink() ? `link ${readlinkSync(join(dir, name))}` : stat.isDirectory() ? 'dir' : 'file'}`;
            })
            .join('; ')
        : '(absent)';
    const first = shipped[0] ?? '';
    const entry = trackedFiles(ROOT).includes('.claude-plugin/plugin.json')
      ? (JSON.parse(readFileSync(join(ROOT, '.claude-plugin/plugin.json'), 'utf8')) as { name?: string }).name ?? ''
      : '';

    // CLI97 — a fresh workspace, the default --dir, and the run after it.
    const fresh = ws('fresh');
    const target = join(fresh, '.agents', 'skills');
    const one = inWs(fresh, ['skills', 'install']);
    const afterOne = snapshot(target);
    const two = inWs(fresh, ['skills', 'install']);
    const freshProbes: string[] = [];
    if (shipped.length === 0) freshProbes.push('the tree tracks no skills/<name>/SKILL.md, so there is nothing this case can expect');
    if (one.status !== 0) freshProbes.push(`the first run exited ${String(one.status)}: ${(one.stderr || one.stdout).trim().slice(0, 300)}`);
    for (const name of shipped) {
      const at = join(target, name);
      if (!existsSync(at) || !lstatSync(at).isSymbolicLink()) {
        freshProbes.push(`${name} is ${existsSync(at) ? 'not a symlink' : 'not there'} after the first run`);
        continue;
      }
      const text = readlinkSync(at);
      if (text.startsWith('/')) freshProbes.push(`${name} links to the absolute ${text}; a relative link was required`);
      if (realpathSync(at) !== realSkill(name)) freshProbes.push(`${name} resolves to ${realpathSync(at)}, not ${realSkill(name)}`);
      // `<target> -> `, because `.agents/skills/rigc` is a prefix of `.agents/skills/rigc-face`.
      const said = one.stdout.split('\n').filter((line) => line.includes(`${at} -> `) && line.includes(`(${join(ROOT, 'skills', name)})`));
      if (said.length !== 1) freshProbes.push(`the first run printed ${said.length} line(s) naming both ${at} and its source; one was required`);
    }
    if (entry !== '' && existsSync(join(target, entry, 'SKILL.md'))) {
      if (!readFileSync(join(target, entry, 'SKILL.md')).equals(readFileSync(join(ROOT, 'skills', entry, 'SKILL.md')))) {
        freshProbes.push(`${entry}/SKILL.md read through the link is not the package's bytes`);
      }
    } else {
      freshProbes.push(`the entry skill "${entry}" is not readable through ${join(target, entry, 'SKILL.md')}`);
    }
    if (two.status !== 0) freshProbes.push(`the second run exited ${String(two.status)}: ${(two.stderr || two.stdout).trim().slice(0, 300)}`);
    if (!/nothing to do/.test(two.stdout)) freshProbes.push(`the second run did not say it had nothing to do: ${JSON.stringify(two.stdout.trim().split('\n').pop() ?? '')}`);
    const alreadyLines = two.stdout.split('\n').filter((line) => /^ {2}already linked {2}/.test(line)).length;
    if (alreadyLines !== shipped.length) freshProbes.push(`the second run printed ${alreadyLines} "already linked" line(s) over ${shipped.length} skill(s)`);
    if (snapshot(target) !== afterOne) freshProbes.push(`the second run changed the directory: ${afterOne} became ${snapshot(target)}`);
    const freshHeld = freshProbes.length === 0;
    say(
      'CLI97_SKILLS_INSTALL_LINKS_EVERY_SHIPPED_SKILL_RELATIVE_INTO_THE_WORKING_DIRECTORY_AND_A_SECOND_RUN_IS_A_NO_OP',
      freshHeld,
      probeDetail(
        freshHeld,
        freshProbes,
        `${shipped.length} skill(s) (${shipped.join(', ')}) linked into <cwd>/.agents/skills as relative links that ` +
          `resolve to the package's own folders, one line each naming both ends, "${entry}/SKILL.md" readable through ` +
          `its link; the second run exits 0 with ${alreadyLines} "already linked" line(s), says it has nothing to do, ` +
          'and leaves the directory as it found it',
      ),
      'issue #831: after `bun add -d spine-rigc` the skills sat in node_modules, which no host reads, and the README ' +
        'said an agent would find them. A command that puts them where Codex, Gemini CLI and Antigravity look is only ' +
        'worth having if running it twice is safe, so both runs are the case',
    );

    // CLI98 — an entry in the way is refused by name and nothing is written;
    // a link to the same folder that this command did not make is not in the way.
    const refusals: string[] = [];
    const refuse = (label: string, plant: (at: string) => void, found: string): void => {
      const dir = ws(label);
      const skills = join(dir, '.agents', 'skills');
      mkdirSync(skills, { recursive: true });
      plant(join(skills, first));
      const before = snapshot(skills);
      const ran = inWs(dir, ['skills', 'install']);
      const said = ran.stderr;
      if (ran.status !== 1) refusals.push(`${label}: exited ${String(ran.status)}; 1 was required`);
      if (!said.includes(`${join(skills, first)} is ${found}`)) refusals.push(`${label}: stderr does not say "${join(skills, first)} is ${found}": ${JSON.stringify(said.trim().slice(0, 300))}`);
      if (!said.includes('was required')) refusals.push(`${label}: stderr does not say what was required`);
      if (!said.includes('nothing was written')) refusals.push(`${label}: stderr does not say nothing was written`);
      if (snapshot(skills) !== before) refusals.push(`${label}: the refused run changed the directory: ${before} became ${snapshot(skills)}`);
    };
    refuse('plain-file', (at) => writeFileSync(at, 'somebody else\n'), 'a plain file');
    const elsewhere = ws('elsewhere');
    refuse('foreign-link', (at) => symlinkSync(elsewhere, at, 'dir'), `a symlink to ${elsewhere}`);
    refuse('directory', (at) => mkdirSync(at), 'a directory');
    // The case that must NOT be refused: the same folder, linked by somebody
    // else and spelled absolute — "a link to the same target" is the rule, not
    // "a link this command spelled".
    const theirs = ws('same-target');
    const theirSkills = join(theirs, '.agents', 'skills');
    mkdirSync(theirSkills, { recursive: true });
    symlinkSync(realSkill(first), join(theirSkills, first), 'dir');
    const kept = inWs(theirs, ['skills', 'install']);
    if (kept.status !== 0) refusals.push(`same-target: a link to the package's own ${first} was refused (exit ${String(kept.status)}): ${kept.stderr.trim().slice(0, 300)}`);
    if (!kept.stdout.split('\n').some((line) => /^ {2}already linked {2}/.test(line) && line.includes(join(theirSkills, first)))) {
      refusals.push(`same-target: no "already linked" line for ${first}`);
    }
    if (readlinkSync(join(theirSkills, first)) !== realSkill(first)) refusals.push('same-target: the existing link was rewritten');
    const refusedHeld = refusals.length === 0;
    say(
      'CLI98_SKILLS_INSTALL_REFUSES_AN_ENTRY_IN_THE_WAY_BY_NAME_AND_WRITES_NOTHING_AND_KEEPS_A_LINK_TO_THE_SAME_FOLDER',
      refusedHeld,
      probeDetail(
        refusedHeld,
        refusals,
        `a plain file, a link to another directory and a directory at .agents/skills/${first} each exit 1 naming the ` +
          'path, what is there and what was required, and leave the directory as it was; an absolute link to the ' +
          `package's own ${first} is kept, reported "already linked", and the rest are linked beside it`,
      ),
      'a host directory is shared with every other tool that installs skills, so an entry this command did not make ' +
        'is somebody else\'s, and overwriting it is the silent failure pointed outward — while refusing a link that ' +
        'already points where this one would is the false refusal that would make a re-run the thing to avoid',
    );

    // CLI99 — `--copy`, a relative `--dir`, and the invocations that are refused before anything is touched.
    const copies = ws('copy');
    const copied = join(copies, 'vendor', 'skills');
    const copyOne = inWs(copies, ['skills', 'install', '--copy', '--dir', 'vendor/skills']);
    const copyTwo = inWs(copies, ['skills', 'install', '--copy', '--dir', 'vendor/skills']);
    const copyProbes: string[] = [];
    if (copyOne.status !== 0) copyProbes.push(`the --copy run exited ${String(copyOne.status)}: ${(copyOne.stderr || copyOne.stdout).trim().slice(0, 300)}`);
    for (const name of shipped) {
      const at = join(copied, name);
      if (!existsSync(at) || lstatSync(at).isSymbolicLink() || !lstatSync(at).isDirectory()) {
        copyProbes.push(`${name} is ${existsSync(at) ? 'not a plain directory' : 'not there'} under the relative --dir vendor/skills`);
      } else if (!readFileSync(join(at, 'SKILL.md')).equals(readFileSync(join(ROOT, 'skills', name, 'SKILL.md')))) {
        copyProbes.push(`${name}/SKILL.md is not the package's bytes`);
      }
    }
    if (copyTwo.status !== 0 || !/nothing to do/.test(copyTwo.stdout)) {
      copyProbes.push(`the second --copy run exited ${String(copyTwo.status)} saying ${JSON.stringify(copyTwo.stdout.trim().split('\n').pop() ?? copyTwo.stderr.trim())}`);
    }
    if (first !== '' && existsSync(join(copied, first, 'SKILL.md'))) {
      writeFileSync(join(copied, first, 'SKILL.md'), `${readFileSync(join(copied, first, 'SKILL.md'), 'utf8')}\nedited\n`);
      const stale = inWs(copies, ['skills', 'install', '--copy', '--dir', 'vendor/skills']);
      if (stale.status !== 1 || !stale.stderr.includes(`${join(copied, first)} is a directory that is not the package's copy (SKILL.md differs)`)) {
        copyProbes.push(`an edited copy of ${first} was not refused naming SKILL.md (exit ${String(stale.status)}): ${JSON.stringify(stale.stderr.trim().slice(0, 300))}`);
      }
    }
    const usage = ws('usage');
    for (const [args, says] of [
      [['skills'], 'skills takes a subcommand'],
      [['skills', '--copy'], 'skills takes a subcommand'],
      [['skills', 'uninstall'], 'unknown skills subcommand: uninstall'],
      [['skills', 'install', 'here'], 'takes no positional argument'],
      [['skills', 'install', '--rig', 'x'], '--rig is not one of them'],
    ] as const) {
      const ran = inWs(usage, [...args]);
      if (ran.status !== 2 || !ran.stderr.includes(says)) {
        copyProbes.push(`\`rigc ${args.join(' ')}\` exited ${String(ran.status)} without saying "${says}": ${JSON.stringify(ran.stderr.split('\n')[0])}`);
      }
    }
    if (readdirSync(usage).length !== 0) copyProbes.push(`the refused invocations wrote into their working directory: ${readdirSync(usage).join(', ')}`);
    const copyHeld = copyProbes.length === 0;
    say(
      'CLI99_SKILLS_INSTALL_COPY_WRITES_THE_PACKAGES_BYTES_A_STALE_COPY_IS_REFUSED_AND_A_BAD_INVOCATION_TOUCHES_NOTHING',
      copyHeld,
      probeDetail(
        copyHeld,
        copyProbes,
        `--copy --dir vendor/skills writes ${shipped.length} plain folder(s) under the working directory, byte for ` +
          'byte the package\'s, and a second run has nothing to do; one edited SKILL.md makes the third run exit 1 ' +
          'naming the file; `skills` with no subcommand, with an unknown one, with a positional or with another ' +
          'command\'s flag exits 2 and writes nothing',
      ),
      'a copy is the one shape an upgrade does not reach, so a copy that is no longer the package\'s is refused rather ' +
        'than kept or overwritten; and the refusals are measured to happen before the first write, because CLI10 and ' +
        'CLI11 run `rigc skills` from the repository root',
    );

    // CLI122–CLI123 — sibling @rig-c/* and alias discovery, realpath deduplication, duplicate-name refusal, and planted regressions (issue #1672).
    const ownPackageName = packageNameOf(ROOT);
    const writeSkillPkg = (
      pkgRoot: string,
      pkgName: string,
      skillName: string,
      body: string,
      repository = 'git+https://github.com/rig-c/core.git',
    ): string => {
      const skillDir = join(pkgRoot, 'skills', skillName);
      mkdirSync(skillDir, { recursive: true });
      writeFileSync(
        join(pkgRoot, 'package.json'),
        `${JSON.stringify({ name: pkgName, version: '0.0.0', repository: { type: 'git', url: repository } }, null, 2)}\n`,
      );
      writeFileSync(join(skillDir, 'SKILL.md'), `---\nname: ${skillName}\ndescription: ${body}\n---\n\n# ${skillName}\n${body}\n`);
      return skillDir;
    };

    const evaluateDiscovery = (runnerScript: string, rootDir: string, labelPrefix: string): string[] => {
      const faults: string[] = [];
      const runWith = (cwd: string, args: string[]): { status: number | null; stdout: string; stderr: string } => {
        const ran = spawnSync(process.execPath, [runnerScript, ...args], { cwd, encoding: 'utf8' });
        return { status: ran.status, stdout: ran.stdout, stderr: ran.stderr };
      };
      const ownRealSkill = (name: string): string => realpathSync(join(rootDir, 'skills', name));

      // 1. A project with no sibling keeps today's behavior and output shape, tagging each line with `[<package>]`.
      const solo = ws(`${labelPrefix}-solo`);
      const soloTarget = join(solo, '.agents', 'skills');
      const soloRun = runWith(solo, ['skills', 'install']);
      if (soloRun.status !== 0) faults.push(`no-sibling: exited ${String(soloRun.status)}: ${(soloRun.stderr || soloRun.stdout).trim().slice(0, 300)}`);
      const soloInstalled = existsSync(soloTarget) ? readdirSync(soloTarget).sort() : [];
      if (JSON.stringify(soloInstalled) !== JSON.stringify(shipped)) {
        faults.push(`no-sibling: installed ${JSON.stringify(soloInstalled)}, required ${JSON.stringify(shipped)}`);
      }
      for (const name of shipped) {
        const at = join(soloTarget, name);
        const line = soloRun.stdout.split('\n').find((l) => l.includes(`${at} -> `)) ?? '';
        if (!line.includes(`(${join(rootDir, 'skills', name)})`) || !line.includes(`[${ownPackageName}]`)) {
          faults.push(`no-sibling: line for ${name} is ${JSON.stringify(line)}, missing (${join(rootDir, 'skills', name)}) or [${ownPackageName}]`);
        }
      }
      const soloSummary = `rigc skills install: ${shipped.length} of ${shipped.length} skill(s) linked into ${soloTarget}`;
      if (!soloRun.stdout.split('\n').includes(soloSummary)) {
        faults.push(`no-sibling: summary line ${JSON.stringify(soloSummary)} absent from ${JSON.stringify(soloRun.stdout.trim().split('\n').pop() ?? '')}`);
      }

      // 2. Sibling @rig-c/* packages, unscoped alias package, symlink alias to the same realpath (deduplicated),
      //    unrelated third-party packages with skills/ (including `rig-foreign` with a `rig-` prefix and non-rig-c repository, ignored), and second run as a no-op.
      const sib = ws(`${labelPrefix}-siblings`);
      const sibTarget = join(sib, '.agents', 'skills');
      const partsSkill = writeSkillPkg(
        join(sib, 'node_modules', '@rig-c', 'parts'),
        '@rig-c/parts',
        'rig-parts',
        'cut parts fixture',
        'git+https://github.com/rig-c/parts.git',
      );
      const playSkill = writeSkillPkg(
        join(sib, 'node_modules', '@rig-c', 'play'),
        '@rig-c/play',
        'rig-play',
        'play fixture',
        'git+https://github.com/rig-c/play.git',
      );
      const poseSkill = writeSkillPkg(
        join(sib, 'node_modules', 'rig-pose'),
        'rig-pose',
        'rig-pose',
        'pose alias fixture',
        'git+https://github.com/rig-c/pose.git',
      );
      writeSkillPkg(
        join(sib, 'node_modules', 'unrelated-tool'),
        'unrelated-tool',
        'unrelated-skill',
        'must not be installed',
        'git+https://github.com/other-org/unrelated-tool.git',
      );
      writeSkillPkg(
        join(sib, 'node_modules', 'rig-foreign'),
        'rig-foreign',
        'x',
        'foreign skill with rig- prefix',
        'git+https://github.com/other-org/rig-c/rig-foreign.git',
      );
      // An alias symlink and a self-symlink into rootDir: both resolve (`realpathSync`) to already-discovered folders.
      symlinkSync(join(sib, 'node_modules', '@rig-c', 'parts'), join(sib, 'node_modules', 'rig-parts'), 'dir');
      symlinkSync(rootDir, join(sib, 'node_modules', '@rig-c', 'core'), 'dir');

      const expectedAll: Array<{ name: string; pkg: string; real: string }> = [
        ...shipped.map((name) => ({ name, pkg: ownPackageName, real: ownRealSkill(name) })),
        { name: 'rig-parts', pkg: '@rig-c/parts', real: realpathSync(partsSkill) },
        { name: 'rig-play', pkg: '@rig-c/play', real: realpathSync(playSkill) },
        { name: 'rig-pose', pkg: 'rig-pose', real: realpathSync(poseSkill) },
      ].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));

      const sibOne = runWith(sib, ['skills', 'install']);
      const afterSibOne = snapshot(sibTarget);
      const sibTwo = runWith(sib, ['skills', 'install']);
      if (sibOne.status !== 0) faults.push(`siblings first run: exited ${String(sibOne.status)}: ${(sibOne.stderr || sibOne.stdout).trim().slice(0, 300)}`);
      const sibInstalled = existsSync(sibTarget) ? readdirSync(sibTarget).sort() : [];
      if (sibInstalled.includes('x') || sibOne.stdout.includes('rig-foreign') || sibOne.stdout.includes('/skills/x')) {
        faults.push(
          `siblings: third-party rig-foreign was installed or printed: installed=${JSON.stringify(sibInstalled)} stdout=${JSON.stringify(sibOne.stdout.trim().slice(0, 300))}`,
        );
      }
      const expectedNames = expectedAll.map((e) => e.name);
      if (JSON.stringify(sibInstalled) !== JSON.stringify(expectedNames)) {
        faults.push(`siblings: installed ${JSON.stringify(sibInstalled)}, required ${JSON.stringify(expectedNames)}`);
      }
      for (const item of expectedAll) {
        const at = join(sibTarget, item.name);
        if (!existsSync(at) || !lstatSync(at).isSymbolicLink()) {
          faults.push(`siblings: ${item.name} is ${existsSync(at) ? 'not a symlink' : 'absent'}`);
          continue;
        }
        const linkText = readlinkSync(at);
        if (linkText.startsWith('/')) faults.push(`siblings: ${item.name} is an absolute link ${linkText}`);
        if (realpathSync(at) !== item.real) faults.push(`siblings: ${item.name} resolves to ${realpathSync(at)}, required ${item.real}`);
        if (!readFileSync(join(at, 'SKILL.md')).equals(readFileSync(join(item.real, 'SKILL.md')))) {
          faults.push(`siblings: ${item.name}/SKILL.md bytes do not match ${item.real}/SKILL.md`);
        }
        const matchingLines = sibOne.stdout.split('\n').filter((l) => l.includes(`${at} -> `) && l.includes(`[${item.pkg}]`));
        if (matchingLines.length !== 1) {
          faults.push(`siblings: printed ${matchingLines.length} line(s) for ${item.name} naming [${item.pkg}]; 1 was required`);
        }
      }
      if (sibOne.stdout.includes('(chose ')) {
        faults.push(`siblings: symlink alias was treated as a second copy instead of deduplicated by realpathSync: ${JSON.stringify(sibOne.stdout.trim().slice(0, 300))}`);
      }
      if (sibTwo.status !== 0) faults.push(`siblings second run: exited ${String(sibTwo.status)}: ${(sibTwo.stderr || sibTwo.stdout).trim().slice(0, 300)}`);
      if (!/nothing to do/.test(sibTwo.stdout)) faults.push(`siblings second run: did not say "nothing to do": ${JSON.stringify(sibTwo.stdout.trim().split('\n').pop() ?? '')}`);
      const sibAlready = sibTwo.stdout.split('\n').filter((l) => /^ {2}already linked {2}/.test(l)).length;
      if (sibAlready !== expectedAll.length) faults.push(`siblings second run: printed ${sibAlready} "already linked" line(s), required ${expectedAll.length}`);
      if (snapshot(sibTarget) !== afterSibOne) faults.push(`siblings second run changed the target directory`);

      // 3. Same product under two names (`@rig-c/parts` beside `rig-parts`, and project `rig-c` beside running package),
      //    with differing bytes: not refused; project `node_modules` copy wins over running package, and scoped `@rig-c/*`
      //    wins over unscoped `rig-*` alias, printing which copy was chosen.
      const sameProd = ws(`${labelPrefix}-same-product`);
      const sameProdTarget = join(sameProd, '.agents', 'skills');
      const scopedPartsSource = writeSkillPkg(
        join(sameProd, 'node_modules', '@rig-c', 'parts'),
        '@rig-c/parts',
        'rig-parts',
        'scoped parts bytes v2.0.2',
        'git+https://github.com/rig-c/parts.git',
      );
      const aliasPartsSource = writeSkillPkg(
        join(sameProd, 'node_modules', 'rig-parts'),
        'rig-parts',
        'rig-parts',
        'unscoped alias parts bytes v1.0.0',
        'git+https://github.com/rig-c/parts.git',
      );
      const projectRigcSource = writeSkillPkg(
        join(sameProd, 'node_modules', 'rig-c'),
        'rig-c',
        'rigc',
        'project unscoped rig-c bytes',
        'git+https://github.com/rig-c/core.git',
      );
      const sameProdRun = runWith(sameProd, ['skills', 'install']);
      if (sameProdRun.status !== 0) {
        faults.push(`same-product: exited ${String(sameProdRun.status)}: ${(sameProdRun.stderr || sameProdRun.stdout).trim().slice(0, 300)}`);
      } else {
        const installedParts = join(sameProdTarget, 'rig-parts', 'SKILL.md');
        if (!existsSync(installedParts) || !readFileSync(installedParts, 'utf8').includes('scoped parts bytes v2.0.2')) {
          faults.push(`same-product: rig-parts bytes were not taken from scoped @rig-c/parts (${scopedPartsSource})`);
        }
        const expectedPartsChoice = `(chose @rig-c/parts at ${scopedPartsSource} over rig-parts at ${aliasPartsSource})`;
        if (!sameProdRun.stdout.includes(expectedPartsChoice)) {
          faults.push(`same-product: stdout did not print chosen copy ${JSON.stringify(expectedPartsChoice)}: ${JSON.stringify(sameProdRun.stdout.trim().slice(0, 400))}`);
        }
        const installedRigc = join(sameProdTarget, 'rigc', 'SKILL.md');
        if (!existsSync(installedRigc) || !readFileSync(installedRigc, 'utf8').includes('project unscoped rig-c bytes')) {
          faults.push(`same-product: rigc bytes were not taken from project node_modules/rig-c (${projectRigcSource})`);
        }
        const expectedRigcChoice = `(chose rig-c at ${projectRigcSource} over ${ownPackageName} at ${join(rootDir, 'skills', 'rigc')})`;
        if (!sameProdRun.stdout.includes(expectedRigcChoice)) {
          faults.push(`same-product: stdout did not print chosen copy ${JSON.stringify(expectedRigcChoice)}: ${JSON.stringify(sameProdRun.stdout.trim().slice(0, 400))}`);
        }
      }

      // 4. Duplicate skill name across two DIFFERENT products (`@rig-c/parts` and `@rig-c/pose`) is refused naming both sources, and writes nothing.
      const dup = ws(`${labelPrefix}-collision`);
      const dupTarget = join(dup, '.agents', 'skills');
      const dupSourceA = writeSkillPkg(join(dup, 'node_modules', '@rig-c', 'parts'), '@rig-c/parts', 'rig-parts', 'canonical parts skill', 'git+https://github.com/rig-c/parts.git');
      const dupSourceB = writeSkillPkg(join(dup, 'node_modules', '@rig-c', 'pose'), '@rig-c/pose', 'rig-parts', 'different product shipping rig-parts', 'git+https://github.com/rig-c/pose.git');
      const dupRun = runWith(dup, ['skills', 'install']);
      if (dupRun.status !== 1) faults.push(`collision: exited ${String(dupRun.status)}; 1 was required`);
      if (!dupRun.stderr.includes('duplicate skill name(s) across packages')) {
        faults.push(`collision: stderr does not name duplicate skill names across packages: ${JSON.stringify(dupRun.stderr.trim().slice(0, 300))}`);
      }
      if (!dupRun.stderr.includes(`@rig-c/parts (${dupSourceA})`) || !dupRun.stderr.includes(`@rig-c/pose (${dupSourceB})`)) {
        faults.push(`collision: stderr does not name both sources (@rig-c/parts (${dupSourceA}) and @rig-c/pose (${dupSourceB})): ${JSON.stringify(dupRun.stderr.trim().slice(0, 300))}`);
      }
      if (!dupRun.stderr.includes('nothing was written')) faults.push('collision: stderr does not say nothing was written');
      if (existsSync(dupTarget) || existsSync(join(dup, '.agents'))) {
        faults.push(`collision: refused run wrote ${snapshot(dupTarget)} under ${dup}`);
      }
      return faults;
    };

    const discoveryProbes = evaluateDiscovery(cli, ROOT, 'live');
    const discoveryHeld = discoveryProbes.length === 0;
    say(
      'CLI122_SKILLS_INSTALL_REACHES_EVERY_SIBLING_AND_ALIAS_PACKAGE_DEDUPLICATES_BY_REALPATH_AND_REFUSES_DUPLICATE_SKILL_NAMES',
      discoveryHeld,
      probeDetail(
        discoveryHeld,
        discoveryProbes,
        `a project with no sibling installs the ${shipped.length} own skill(s) keeping today's summary and tagging [${ownPackageName}]; ` +
          `a project with @rig-c/parts, @rig-c/play, unscoped rig-pose, a symlink alias rig-parts -> @rig-c/parts, a self-symlink @rig-c/core, ` +
          `and unrelated third-party packages (including rig-foreign with skills/x/SKILL.md and a non-rig-c repository) installs ${shipped.length + 3} skill(s) ` +
          '(ignoring both unrelated packages and deduplicating both symlinks by realpathSync), ' +
          'names the source package on every line, and is a no-op on the second run; two copies of the same product with differing bytes ' +
          '(@rig-c/parts beside rig-parts, and project rig-c beside the running package) choose the project copy first and the scoped package over the alias, ' +
          'printing which copy was chosen; two different products (@rig-c/parts and @rig-c/pose) shipping rig-parts exit 1 naming both sources and write nothing',
      ),
      'issue #1672: a user installing @rig-c/core alongside @rig-c/parts or @rig-c/play previously got only core\'s five skills while sibling skills sat unlinked in node_modules',
    );

    // CLI123 — planted negative controls on a copy of the tree (`absentTree` + `skills/`), proving CLI122 catches each regression.
    const plantBase = join(work, 'plant-tree');
    absentTree(plantBase);
    cpSync(join(ROOT, 'skills'), join(plantBase, 'skills'), { recursive: true });
    const plantRunner = join(plantBase, 'cli_core.ts');
    const discoveryPlants: Array<{ file: string; label: string; target: string; replacement: string; expectedSubstring: string }> = [
      {
        file: 'skills_command/discovery.ts',
        label: 'scan only PACKAGE_ROOT/skills',
        target: 'for (const nm of nodeModulesRoots(cwd, packageRoot)) {',
        replacement: 'for (const nm of [] as string[]) {',
        expectedSubstring: 'siblings: installed',
      },
      {
        file: 'skills_command/discovery.ts',
        label: 'accept unscoped directory by rig- name prefix without repository check',
        target: 'function isRigcAliasDir(pkgDir: string): boolean {',
        replacement: 'function isRigcAliasDir(pkgDir: string): boolean {\n  if (basename(pkgDir).startsWith(\'rig-\')) return true;',
        expectedSubstring: 'siblings: third-party rig-foreign was installed or printed',
      },
      {
        file: 'skills_command/selection.ts',
        label: 'deduplicate by raw path string instead of realpathSync',
        target: 'if (list.some((item) => item.realFrom === realFrom)) {',
        replacement: 'if (list.some((item) => item.source === from)) {',
        expectedSubstring: 'siblings: symlink alias was treated as a second copy',
      },
      {
        file: 'skills_command/selection.ts',
        label: 'refuse alias beside scoped copy of the same product',
        target: 'if (packageName.startsWith(\'rig-\')) {',
        replacement: 'if (packageName.startsWith(\'__never__\')) {',
        expectedSubstring: 'same-product: exited 1',
      },
      {
        file: 'skills_command/selection.ts',
        label: 'prefer unscoped alias over scoped package for two project copies',
        target: 'if (a.isScoped !== b.isScoped) return a.isScoped ? -1 : 1;',
        replacement: 'if (a.isScoped !== b.isScoped) return a.isScoped ? 1 : -1;',
        expectedSubstring: 'same-product: rig-parts bytes were not taken from scoped @rig-c/parts',
      },
      {
        file: 'skills_command/selection.ts',
        label: 'drop duplicate-skill collision refusal',
        target: 'if (collisions.length > 0) {',
        replacement: 'if (collisions.length > 999) {',
        expectedSubstring: 'collision: exited 0; 1 was required',
      },
      {
        file: 'skills_command.ts',
        label: 'omit package provenance from output lines',
        target: '(${entry.source})  [${entry.packageName}]',
        replacement: '(${entry.source})',
        expectedSubstring: 'missing',
      },
    ];
    const plantRegressionProbes: string[] = [];
    const plantNotes: string[] = [];
    for (const [idx, p] of discoveryPlants.entries()) {
      const skillsFile = join(plantBase, 'src', 'cli', p.file);
      const originalSkills = readFileSync(skillsFile, 'utf8');
      const firstHit = originalSkills.indexOf(p.target);
      if (firstHit === -1 || firstHit !== originalSkills.lastIndexOf(p.target)) {
        plantRegressionProbes.push(`plant "${p.label}": target snippet was not unique in src/cli/${p.file}`);
        continue;
      }
      let caughtFaults: string[];
      try {
        writeFileSync(skillsFile, originalSkills.replace(p.target, p.replacement));
        caughtFaults = raisedBy(evaluateDiscovery(plantRunner, plantBase, `plant-${idx}`), { was: discoveryProbes });
      } finally {
        writeFileSync(skillsFile, originalSkills);
      }
      if (!caughtFaults.some((f) => f.includes(p.expectedSubstring))) {
        plantRegressionProbes.push(
          `plant "${p.label}" was not caught with "${p.expectedSubstring}": faults were ${JSON.stringify(caughtFaults)}`,
        );
      } else {
        plantNotes.push(`${p.label} -> caught (${caughtFaults.find((f) => f.includes(p.expectedSubstring))?.slice(0, 90) ?? ''})`);
      }
    }
    const plantRegressionHeld = plantRegressionProbes.length === 0;
    say(
      'CLI123_SKILLS_INSTALL_DISCOVERY_CONTROLS_CATCH_PLANTED_REGRESSIONS',
      plantRegressionHeld,
      probeDetail(
        plantRegressionHeld,
        plantRegressionProbes,
        `${discoveryPlants.length} planted regression(s) each caught by CLI122's evaluator: ${plantNotes.join('; ')}`,
      ),
      'issue #1672: each clause of CLI122 is proven against a planted regression in the skills command or its helpers',
    );

    // CLI136 — skill markers, copy shape, and a destination inside its source.
    const boundary = ws('skill-boundary');
    const boundaryPkg = join(boundary, 'node_modules', '@rig-c', 'parts');
    const proto = writeSkillPkg(boundaryPkg, '@rig-c/parts', '__proto__', 'ordinary skill name');
    const ctor = writeSkillPkg(boundaryPkg, '@rig-c/parts', 'constructor', 'ordinary skill name');
    mkdirSync(join(boundaryPkg, 'skills', 'broken-marker', 'SKILL.md'), { recursive: true });
    symlinkSync(ctor, join(boundaryPkg, 'skills', 'linked-source'), 'dir');
    symlinkSync('missing.md', join(ctor, 'dangling.md'), 'file');
    const boundaryCopy = join(boundary, 'copies');
    const boundaryArgs = ['skills', 'install', '--copy', '--dir', 'copies'];
    const boundaryFirst = inWs(boundary, boundaryArgs);
    const boundaryNext = inWs(boundary, boundaryArgs);
    const boundaryFaults: string[] = [];
    if (boundaryFirst.status !== 0 || boundaryNext.status !== 0 || !boundaryNext.stdout.includes('nothing to do')) {
      boundaryFaults.push(`copy and rerun: exits ${boundaryFirst.status}/${boundaryNext.status}; ${boundaryFirst.stderr}${boundaryNext.stderr}`);
    }
    for (const [name, source] of [['__proto__', proto], ['constructor', ctor], ['linked-source', ctor]]) {
      const at = join(boundaryCopy, name);
      const marker = join(at, 'SKILL.md');
      if (!existsSync(marker) || !lstatSync(at).isDirectory() || !readFileSync(marker).equals(readFileSync(join(source, 'SKILL.md')))) {
        boundaryFaults.push(`${name} was not copied as a plain directory with its SKILL.md bytes`);
      }
    }
    const copiedLink = join(boundaryCopy, 'linked-source', 'dangling.md');
    if (lstatSync(copiedLink, { throwIfNoEntry: false })?.isSymbolicLink() !== true) {
      boundaryFaults.push('a nested dangling symlink was not preserved as a link');
    }
    if (existsSync(join(boundaryCopy, 'broken-marker'))) boundaryFaults.push('a directory named SKILL.md was installed as a skill');

    const occupied = join(boundary, 'occupied');
    mkdirSync(join(occupied, '__proto__'), { recursive: true });
    symlinkSync(join(proto, 'SKILL.md'), join(occupied, '__proto__', 'SKILL.md'), 'file');
    const wrongShape = inWs(boundary, ['skills', 'install', '--copy', '--dir', 'occupied']);
    if (wrongShape.status !== 1 || !wrongShape.stderr.includes('SKILL.md differs') || !wrongShape.stderr.includes('nothing was written') ||
        readdirSync(occupied).length !== 1 || !lstatSync(join(occupied, '__proto__', 'SKILL.md')).isSymbolicLink()) {
      boundaryFaults.push(`same-byte symlink replacing a file: exit ${wrongShape.status}, entries [${readdirSync(occupied)}], stderr ${wrongShape.stderr}`);
    }

    const sourceAlias = join(boundary, 'source-alias');
    symlinkSync(ctor, sourceAlias, 'dir');
    const insideAlias = join(sourceAlias, 'generated');
    const inside = inWs(boundary, ['skills', 'install', '--dir', insideAlias]);
    if (inside.status !== 1 || !inside.stderr.includes(insideAlias) || !inside.stderr.includes(ctor) ||
        !inside.stderr.includes('nothing was written') || existsSync(join(ctor, 'generated'))) {
      boundaryFaults.push(`destination inside its source: exit ${inside.status}, stderr ${inside.stderr}`);
    }
    const boundaryHeld = boundaryFaults.length === 0;
    say(
      'CLI136_SKILLS_INSTALL_CHECKS_MARKER_FILES_COPY_SHAPE_AND_SOURCE_OVERLAP',
      boundaryHeld,
      probeDetail(boundaryHeld, boundaryFaults,
        'a directory marker is ignored; __proto__, constructor and a linked skill source copy as directories and rerun unchanged, including a nested dangling link; ' +
        'a same-byte link in place of a copied file and a destination reached through a link into a source skill both refuse before writing'),
      'a successful install promises a readable skill, a repeatable copy and a destination outside the shipped source tree',
    );

    rmSync(work, { recursive: true, force: true });
  }
}

export { skillsControls };
