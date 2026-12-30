import { ALIASES } from '../../../scripts/alias_tarball.ts';
import { harnessTemp } from '../../support/harness-temp.ts';
import { raisedBy } from '../../support/plant-faults.ts';
import { probeDetail } from '../../support/report.ts';
import { type CurrencyContext } from './context.ts';
import { BUN_YAML, readYaml, reportYamlHole } from './yaml.ts';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, join } from 'node:path';

export function checkRegistry({ say, root, packageName }: CurrencyContext): void {
  // --- CUR29/30/31: the post-publish confirmation (issue #563) ---------------
  //
  // 🚨 **The defect printed a good cut as a broken one.** `release.yml`'s
  // confirmation step waited sixty seconds for a registry whose own notice on
  // publish says *"Your package is being processed and may take a few minutes
  // to become available"*, and then ended in a trailing `npm view`'s raw
  // `E404`. So two different facts left the same red — *the registry has not
  // served this version yet*, which says nothing at all about the package, and
  // *the artifact is there and does not build*, which is the only thing the
  // step exists to find. All three cuts that ran that step went red and all
  // three packages were fine; RELEASING.md carries the figures and their
  // sources.
  //
  // ⭐ **Why these three can exist at all.** The card that designed the step
  // (#556) said its own firing could not be observed without a real publish,
  // and for a `run:` body that is simply true. The repair moves the wait into
  // `scripts/install_smoke.ts`, and a script is a subprocess with a PATH in
  // front of it: an `npm` that answers E404 drives the first outcome and one
  // that serves the version and cannot hand over its tarball drives the second,
  // offline, in seconds. `CUR31` then holds the workflow and the document to
  // what those two runs printed. ⚠️ What none of them reaches is a real
  // publish — that is still the confirmation's own ground, and it is why the
  // GATE is `ci.yml`'s `installs` job and this is a confirmation beside it.
  {
    interface WfStep {
      name?: string;
      id?: string;
      uses?: string;
      run?: string;
      if?: string;
      env?: Record<string, string>;
      'continue-on-error'?: boolean;
    }
    interface WfJob {
      if?: string;
      needs?: string | string[];
      outputs?: Record<string, string>;
      'timeout-minutes'?: number;
      steps?: WfStep[];
    }
    interface Workflow {
      on?: {
        push?: { tags?: string[]; branches?: string[] };
        workflow_dispatch?: { inputs?: Record<string, { required?: boolean }> };
      };
      jobs?: Record<string, WfJob>;
    }

    /** A directory holding an `npm` that answers instead of the registry, to go first on PATH. */
    const fakeRegistry = (body: string): string => {
      const dir = mkdtempSync(join(harnessTemp(), 'rigc-fake-npm-'));
      writeFileSync(join(dir, 'npm'), body);
      chmodSync(join(dir, 'npm'), 0o755);
      return dir;
    };
    /** The smoke, run the way a caller runs it, with that fake registry in front of the real one. */
    const smokeWith = (dir: string | null, argv: readonly string[]): { status: number; out: string } => {
      const ran = spawnSync(process.execPath, ['scripts/install_smoke.ts', ...argv], {
        cwd: root,
        encoding: 'utf8',
        env: dir === null ? process.env : { ...process.env, PATH: `${dir}${delimiter}${process.env.PATH ?? ''}` },
      });
      return { status: ran.status ?? -1, out: `${ran.stdout ?? ''}${ran.stderr ?? ''}` };
    };
    const FAKE = '0.0.0-fake-registry';
    const SPEC = `${packageName}@${FAKE}`;

    // --- CUR29: a version nobody is serving is a confirmation not taken ------
    const nothingServed = fakeRegistry(
      '#!/bin/sh\n' +
        '# A registry that has finished processing nothing: every version is a 404.\n' +
        'if [ "$1" = "view" ]; then\n' +
        '  echo "npm error code E404" >&2\n' +
        `  echo "npm error 404 No match found for version \${2#${packageName}@}" >&2\n` +
        '  exit 1\n' +
        'fi\n' +
        'echo "npm error this fake registry answers nothing but view" >&2\n' +
        'exit 1\n',
    );
    // 0.05 min = 3 s, which is one step of the backoff: the first ask, a sleep
    // capped by what is left of the wait, and a second ask that runs out of it.
    // Short enough to sit in a suite, long enough that the elapsed line below
    // is printed rather than skipped.
    const late = smokeWith(nothingServed, ['--source', 'registry', '--version', FAKE, '--case', 'clean', '--wait', '0.05']);
    rmSync(nothingServed, { recursive: true, force: true });
    const byHandPrinted = /take it by hand once the registry answers: ([^\n]*?)(?:\. |$)/m.exec(late.out)?.[1]?.trim() ?? '';
    const lateAttempts = Number(/\((\d+) attempt\(s\)/.exec(late.out)?.[1] ?? '0');
    const lateProbes = [
      ...(late.status === 3
        ? []
        : [`a registry serving nothing ended the smoke at exit ${late.status}, and 3 — the code that means the confirmation was not taken — was required`]),
      ...(late.out.includes('SMOKE_REGISTRY_SERVED_THE_VERSION') ? [] : ['the run named no SMOKE_REGISTRY_SERVED_THE_VERSION, so the wait ended with nothing anybody can grep for']),
      ...(late.out.includes('the confirmation was NOT taken') ? [] : ['the run does not say the confirmation was NOT taken, which is the whole of what a wait that ran out knows']),
      ...(byHandPrinted === `bun run smoke -- --source registry --version ${FAKE} --case clean`
        ? []
        : [`the run offers ${byHandPrinted === '' ? 'no by-hand command' : `\`${byHandPrinted}\``}, and a cut whose wait ran out has nothing else to act on`]),
      ...(late.out.includes('npm error code E404')
        ? []
        : ['the message does not name what npm actually said, so a network that is down and a version that is late would read the same']),
      ...(lateAttempts >= 2 ? [] : [`the wait made ${lateAttempts} attempt(s) inside 3 s, so nothing here measured a second ask`]),
      ...(/attempt 1, \dm \d\ds into a 0\.05 min wait/.test(late.out) ? [] : ['no attempt announced its own elapsed time, which is what the sixty-second step could not be read for']),
      ...(late.out.includes('does not build') ? ['the run ALSO printed the served-and-broken message, so the two outcomes are still one message'] : []),
      ...late.out
        .split('\n')
        .filter((line) => /attempt \d+, \dm \d\ds into a 0\.05 min wait/.test(line) && !/packument/.test(line))
        .map((line) => `an attempt line does not say it is the packument that is missing: ${line.trim()}`),
      ...(/PASS {2}SMOKE_CASE/.test(late.out) ? ['a case ran and passed against a registry that is serving nothing'] : []),
    ];
    const lateHeld = lateProbes.length === 0;
    say(
      'CUR29_A_VERSION_THE_REGISTRY_HAS_NOT_SERVED_IS_A_CONFIRMATION_NOT_TAKEN_AND_SAYS_SO',
      lateHeld,
      probeDetail(
        lateHeld,
        lateProbes,
        'an `npm` on PATH that answers every version with E404 ends `--source registry --wait 0.05` at exit ' +
          `${late.status} after ${lateAttempts} attempt(s), naming SMOKE_REGISTRY_SERVED_THE_VERSION, the ` +
          "confirmation NOT taken, npm's own E404 and the by-hand command — and printing nothing about an " +
          'artifact that does not build, because none was fetched',
      ),
      'the first real run of the confirmation step, on v0.22.0, went red 63 s after a publish the registry served ' +
        '4 min 11 s later — and the package was fine. What was wrong was the clock and the message, so the wait is ' +
        "now the script's and the two outcomes carry different exit codes",
    );

    // --- CUR111: the packument without the tarball is a version NOT served (#833)
    //
    // 🚨 **The defect printed a good cut as a broken one a second time, one
    // layer further in.** v1.1.0's confirmation waited out the packument
    // (`npm view` answered on attempt 8), then `npm pack` 404'd on a tarball
    // the registry had not finished serving, and the run said *"the published
    // artifact does not build … This is a fault in what was published"* — exit
    // 1 on a package a dispatch confirmed green six minutes later. So the wait
    // now ends on the bytes, and these two runs hold it to that: metadata that
    // answers over a tarball that 404s, and over a pack that exits 0 having
    // written nothing, are both a confirmation not taken, and both say it was
    // the tarball that never came.
    const tarballFile = `${packageName.replace(/^@/, '').replace(/\//g, '-')}-${FAKE}.tgz`;
    const tarballUrl = `https://registry.invalid/${packageName}/-/${tarballFile}`;
    const metadataOnly = (pack: string): string =>
      fakeRegistry(
        '#!/bin/sh\n' +
          '# The packument answers; the tarball behind it does not.\n' +
          'if [ "$1" = "view" ]; then\n' +
          `  echo "${tarballUrl}"\n` +
          '  exit 0\n' +
          'fi\n' +
          'if [ "$1" = "pack" ]; then\n' +
          pack +
          'fi\n' +
          'echo "npm error this fake registry answers nothing but view and pack" >&2\n' +
          'exit 1\n',
      );
    const tarballRuns: Array<{ what: string; pack: string; said: string }> = [
      {
        what: 'a tarball that 404s',
        pack: '  echo "npm error code E404" >&2\n' + `  echo "npm error 404 Not Found - GET ${tarballUrl}" >&2\n` + '  exit 1\n',
        said: 'npm error code E404',
      },
      { what: 'a pack that exits 0 and writes no bytes', pack: '  exit 0\n', said: 'no bytes' },
    ];
    const tarballProbes: string[] = [];
    const tarballCases: string[] = [];
    for (const one of tarballRuns) {
      const dir = metadataOnly(one.pack);
      const ran = smokeWith(dir, ['--source', 'registry', '--version', FAKE, '--case', 'clean', '--wait', '0.05']);
      rmSync(dir, { recursive: true, force: true });
      const failLine = ran.out.split('\n').find((line) => line.includes('SMOKE_REGISTRY_SERVED_THE_VERSION')) ?? '';
      const progress = ran.out.split('\n').filter((line) => /attempt \d+, \dm \d\ds into a 0\.05 min wait/.test(line));
      const attempts = Number(/\((\d+) attempt\(s\)/.exec(ran.out)?.[1] ?? '0');
      const faults = [
        ...(ran.status === 3 ? [] : [`exit ${ran.status}, and 3 — the confirmation was not taken — was required`]),
        ...(failLine === '' ? ['no SMOKE_REGISTRY_SERVED_THE_VERSION line, so the wait ended with nothing anybody can grep for'] : []),
        ...(failLine !== '' && !/tarball/.test(failLine) ? ['the not-served line does not name the tarball, which is the piece that never came'] : []),
        ...(failLine !== '' && !/packument answered/.test(failLine) ? ['the not-served line does not say the packument answered, so it reads the same as a version nobody published'] : []),
        ...(failLine.includes(one.said) ? [] : [`the not-served line does not carry "${one.said}", what the registry actually handed back`]),
        ...(ran.out.includes('the confirmation was NOT taken') ? [] : ['the run does not say the confirmation was NOT taken']),
        ...(attempts >= 2 ? [] : [`${attempts} attempt(s) inside 3 s, so nothing here measured a second ask for the bytes`]),
        ...(progress.length > 0 ? [] : ['no attempt announced its elapsed time']),
        ...progress.filter((line) => !/tarball/.test(line)).map((line) => `an attempt line does not say it is the tarball that is missing: ${line.trim()}`),
        ...(ran.out.includes('does not build') ? ['the run printed the served-and-broken message on bytes that never arrived — the #833 defect'] : []),
        ...(ran.out.includes('SMOKE_PACK_WROTE_A_TARBALL') ? ['a case reached its own pack, so the wait let through a version whose tarball it never had'] : []),
        ...(/PASS {2}SMOKE_CASE/.test(ran.out) ? ['a case passed with no tarball behind it'] : []),
      ];
      for (const f of faults) tarballProbes.push(`${one.what}: ${f}`);
      tarballCases.push(`${one.what} -> exit ${ran.status} after ${attempts} attempt(s)`);
    }
    const tarballHeld = tarballProbes.length === 0;
    say(
      'CUR111_A_PACKUMENT_WITHOUT_ITS_TARBALL_IS_A_VERSION_NOT_SERVED_AND_NAMES_THE_TARBALL',
      tarballHeld,
      probeDetail(
        tarballHeld,
        tarballProbes,
        `an \`npm\` whose \`view\` answers ${SPEC} and whose \`pack\` cannot hand over the bytes ends ` +
          `\`--source registry --wait 0.05\` at exit 3 both ways — ${tarballCases.join('; ')} — with every attempt ` +
          "line and the not-served line naming the tarball, npm's own answer carried, and no case reached",
      ),
      "v1.1.0's confirmation went red at exit 1 on a package that was fine: the packument answered at 09:08:37 UTC " +
        'and its tarball was still a 404, so a wait that ended on metadata printed "the published artifact does not ' +
        'build". Red on the script before #833 — exit 1, the served-and-broken message',
    );

    // --- CUR30: a version that IS served is the artifact, and its red says so -
    //
    // ⚠️ Since #833 "served" means the bytes arrived, so this registry hands
    // over a REAL tarball — a package.json and nothing else, no `bin` — and
    // installs it by extracting it. What goes red is the artifact itself: an
    // install that leaves no `rigc` shim. The fake this replaced answered the
    // pack with E500, which is now a tarball that never came, and CUR111 says so.
    const servesThenBreaks = fakeRegistry(
      '#!/bin/sh\n' +
        '# The version is served, bytes and all; what it serves carries no bin.\n' +
        'if [ "$1" = "view" ]; then\n' +
        `  echo "${tarballUrl}"\n` +
        '  exit 0\n' +
        'fi\n' +
        'if [ "$1" = "pack" ]; then\n' +
        '  dest=""; prev=""\n' +
        '  for arg in "$@"; do if [ "$prev" = "--pack-destination" ]; then dest="$arg"; fi; prev="$arg"; done\n' +
        '  stage=$(mktemp -d)\n' +
        '  mkdir -p "$stage/package"\n' +
        `  printf '{"name":"${packageName}","version":"${FAKE}"}\\n' > "$stage/package/package.json"\n` +
        `  tar -czf "$dest/${tarballFile}" -C "$stage" package\n` +
        '  rm -rf "$stage"\n' +
        '  exit 0\n' +
        'fi\n' +
        'if [ "$1" = "install" ]; then\n' +
        `  mkdir -p node_modules/${packageName}\n` +
        `  tar -xzf "$2" -C node_modules/${packageName} --strip-components=1\n` +
        '  exit $?\n' +
        'fi\n' +
        'exit 1\n',
    );
    const broken = smokeWith(servesThenBreaks, ['--source', 'registry', '--version', FAKE, '--case', 'clean', '--wait', '0.05']);
    rmSync(servesThenBreaks, { recursive: true, force: true });
    const brokenProbes = [
      ...(broken.status === 1 ? [] : [`a served version whose artifact fails ended the smoke at exit ${broken.status}, and 1 was required`]),
      ...(broken.status === late.status ? [`both outcomes exited ${broken.status}, which is the defect this pair is written against`] : []),
      ...(broken.out.includes('the published artifact does not build') ? [] : ['the run never says the published artifact does not build, so a red cut still reads as a slow registry']),
      ...(broken.out.includes(`the registry served ${SPEC}`) ? [] : ["the run does not record that the registry answered, which is what makes this red the artifact's rather than the wait's"]),
      ...(broken.out.includes('SMOKE_REGISTRY_SERVED_THE_VERSION') ? ['the run ALSO printed the not-served message on a version the registry served'] : []),
      ...(broken.out.includes('confirmation was NOT taken') ? ['the run says the confirmation was not taken, and it was: the artifact was asked for and went red'] : []),
      ...(broken.out.includes('SMOKE_INSTALL_EMPTY_DIR') ? [] : ['no fault named the install step, where a package with no `bin` goes red, so this case cannot say what it measured']),
      ...(broken.out.includes('SMOKE_PACK_WROTE_A_TARBALL') ? ['the pack went red on a registry that handed over its bytes'] : []),
    ];
    const brokenHeld = brokenProbes.length === 0;
    say(
      'CUR30_A_VERSION_THE_REGISTRY_DOES_SERVE_IS_THE_ARTIFACT_AND_A_RED_ON_IT_SAYS_SO',
      brokenHeld,
      probeDetail(
        brokenHeld,
        brokenProbes,
        `an \`npm\` that serves ${SPEC} with a tarball carrying no \`bin\` ends the same command at exit ` +
          `${broken.status} — the published artifact does not build, named at the install — where the registry ` +
          `serving nothing ends it at exit ${late.status}. Two fake registries, two codes, and neither message ` +
          'reaches the other run',
      ),
      'these two are one control in two halves. One red for both facts was the whole of issue #563, so the half ' +
        'that proves the repair is not "the wait is named" but "the wait is named and a broken artifact is still ' +
        'named something else"',
    );

    // --- CUR121: each alias is held to the package by its files (issues #1258, #1347)
    //
    // 🪞 The package is published under its `package.json` name (`@rig-c/core`)
    // and under every name in `ALIASES` — `rig-c`, the convenience unscoped
    // name, and `spine-rigc`, the name every version up to 2.20.4 shipped under
    // — and the promise is that each alias carries the package's files at every
    // version. The confirmation reads that off the registry: one `--alias` per
    // name fetches the same version under it and compares the unpacked
    // tarballs, each alias on its own line. A registry on PATH that serves
    // every name drives it offline — the tarball file named the way `npm pack`
    // names a scoped package, `@scope/name` as `scope-name` — once with every
    // alias identical but for its name line, once per way an alias can
    // differ, and once with the difference in the first alias rather than the
    // last, so a reading that stopped at the first verdict or read only one
    // alias goes red. The tool that makes each alias for the publish is driven
    // over the same tarballs, under every name. ⚠️ What none of these reaches is
    // a green case: the fake installs nothing, so every run here is red at the
    // install, and the exit code of a late alias over a green case (3) is read
    // in the script rather than seen here. The lines are what is held.
    {
      const stage = mkdtempSync(join(harnessTemp(), 'rigc-fake-alias-stage-'));
      const manifestOf = (name: string, version = FAKE): string => `{\n  "name": ${JSON.stringify(name)},\n  "version": ${JSON.stringify(version)}\n}\n`;
      /** The file `npm pack` names a package's tarball after: a scoped `@scope/name` is `scope-name`. */
      const fileOf = (name: string): string => name.replace(/^@/, '').replace(/\//g, '-');
      /** A tarball of `package/<path>` files, written to `into`. */
      const tarball = (label: string, files: Record<string, string>, into: string): string => {
        const src = join(stage, fileOf(label));
        // Cleared first: a label is reused across runs, and a file an earlier run wrote must not ride into a later one.
        rmSync(src, { recursive: true, force: true });
        for (const [path, text] of Object.entries(files)) {
          mkdirSync(dirname(join(src, 'package', path)), { recursive: true });
          writeFileSync(join(src, 'package', path), text);
        }
        const tgz = join(into, `${fileOf(label)}.tgz`);
        const made = spawnSync('tar', ['-czf', tgz, '-C', src, 'package'], { encoding: 'utf8' });
        if (made.status !== 0) throw new Error(`CUR121: tar of ${label} exited ${String(made.status)}: ${made.stderr}`);
        return tgz;
      };
      const primaryFiles = { 'package.json': manifestOf(packageName), 'src/probe.ts': 'export const probe = 1;\n' };
      const sameAs = (alias: string): Record<string, string> => ({ ...primaryFiles, 'package.json': manifestOf(alias) });
      /** A registry serving `<file>.tgz` from its own directory for every name it holds, and installing nothing. */
      const servesNames = (aliasFiles: ReadonlyMap<string, Record<string, string> | null>): string => {
        const dir = fakeRegistry(
          '#!/bin/sh\n' +
            '# Serves each name whose tarball sits beside this script; installs nothing.\n' +
            'here=$(dirname "$0")\n' +
            'name="${2%@*}"\n' +
            "file=$(printf '%s' \"$name\" | sed -e 's#^@##' -e 's#/#-#g')\n" +
            'if [ "$1" = "view" ]; then\n' +
            '  if [ -f "$here/$file.tgz" ]; then echo "https://registry.invalid/$file.tgz"; exit 0; fi\n' +
            '  echo "npm error code E404" >&2\n' +
            '  exit 1\n' +
            'fi\n' +
            'if [ "$1" = "pack" ]; then\n' +
            '  dest=""; prev=""\n' +
            '  for arg in "$@"; do if [ "$prev" = "--pack-destination" ]; then dest="$arg"; fi; prev="$arg"; done\n' +
            `  cp "$here/$file.tgz" "$dest/$file-${FAKE}.tgz"\n` +
            '  exit $?\n' +
            'fi\n' +
            'echo "npm error this fake registry installs nothing" >&2\n' +
            'exit 1\n',
        );
        tarball(packageName, primaryFiles, dir);
        for (const [alias, files] of aliasFiles) if (files !== null) tarball(alias, files, dir);
        return dir;
      };
      const ALIAS_CASE = 'SMOKE_ALIAS_CARRIES_THE_SAME_FILES';
      const aliasFlags = ALIASES.flatMap((alias) => ['--alias', alias]);
      /** The output from the alias's own verdict line on, or '' when no line names it. */
      const aliasTail = (out: string, alias: string): string => {
        const lines = out.split('\n');
        const at = lines.findIndex((line) => line.includes(ALIAS_CASE) && line.includes(`${alias}@${FAKE}`));
        return at === -1 ? '' : lines.slice(at).join('\n');
      };
      const first = ALIASES[0];
      const last = ALIASES[ALIASES.length - 1];
      interface AliasRun {
        what: string;
        /** The alias the case changes, and how; every other alias is served identical but for its name line. */
        target: string;
        files: (alias: string) => Record<string, string> | null;
        said: string[];
      }
      const runs: AliasRun[] = [
        { what: 'every alias identical but for its name line', target: '', files: sameAs, said: ['2 file(s)', `${packageName}@${FAKE}`] },
        { what: `one byte appended to a file of ${last}`, target: last, files: (alias) => ({ ...sameAs(alias), 'src/probe.ts': 'export const probe = 1;\n!' }), said: ['package/src/probe.ts differs', 'first parting at byte'] },
        { what: `a file the package does not carry, in ${last}`, target: last, files: (alias) => ({ ...sameAs(alias), 'src/extra.ts': 'x\n' }), said: ['package/src/extra.ts is in'] },
        { what: `${last}'s manifest changed beyond its name`, target: last, files: (alias) => ({ ...primaryFiles, 'package.json': manifestOf(alias, '0.0.1-other') }), said: ['package/package.json differs beyond its name line'] },
        { what: `${last} not served by the registry`, target: last, files: () => null, said: [`${last}@${FAKE}`, 'NOT taken', aliasFlags.join(' ')] },
        { what: `one byte appended to a file of ${first}, the first alias read`, target: first, files: (alias) => ({ ...sameAs(alias), 'src/probe.ts': 'export const probe = 1;\n!' }), said: ['package/src/probe.ts differs'] },
      ];
      const aliasProbes: string[] = [];
      const aliasCases: string[] = [];
      if (ALIASES.length < 2 || new Set(ALIASES).size !== ALIASES.length) aliasProbes.push(`ALIASES is ${JSON.stringify(ALIASES)}, and these runs are written over two or more distinct names`);
      for (const one of runs) {
        const dir = servesNames(new Map(ALIASES.map((alias) => [alias, alias === one.target ? one.files(alias) : sameAs(alias)])));
        const ran = smokeWith(dir, ['--source', 'registry', '--version', FAKE, '--case', 'clean', '--wait', '0.05', ...aliasFlags]);
        rmSync(dir, { recursive: true, force: true });
        const verdicts: string[] = [];
        for (const alias of ALIASES) {
          const tail = aliasTail(ran.out, alias);
          const line = tail.split('\n')[0] ?? '';
          const pass = alias !== one.target;
          const faults = [
            ...(line === '' ? [`no ${ALIAS_CASE} line names ${alias}@${FAKE}, so that alias was never read`] : []),
            ...(line !== '' && pass && !line.includes(`PASS  ${ALIAS_CASE}`) ? [`${alias} was not passed: ${line.trim().slice(0, 200)}`] : []),
            ...(line !== '' && !pass && !line.includes(`FAIL  ${ALIAS_CASE}`) ? [`${alias} was not failed: ${line.trim().slice(0, 200)}`] : []),
            ...(pass ? (one.target === '' ? one.said : []) : one.said).filter((text) => !tail.includes(text)).map((text) => `${alias}'s reading does not say "${text}"`),
          ];
          for (const f of faults) aliasProbes.push(`${one.what}: ${f}`);
          verdicts.push(`${alias} ${line.includes(`PASS  ${ALIAS_CASE}`) ? 'PASS' : line.includes(`FAIL  ${ALIAS_CASE}`) ? 'FAIL' : 'unread'}`);
        }
        if (!ran.out.includes('SMOKE_INSTALL_EMPTY_DIR')) aliasProbes.push(`${one.what}: the case did not reach the install, so the aliases were read on a run that did not get as far as a real one`);
        if (ran.status !== 1) aliasProbes.push(`${one.what}: exit ${ran.status}, where a red case — the fake installs nothing — is 1 whatever the aliases read`);
        aliasCases.push(`${one.what} -> ${verdicts.join(', ')}`);
      }
      // The flag where it cannot mean anything is refused, not ignored.
      const refusals: Array<{ what: string; argv: string[]; said: string }> = [
        { what: '--alias on a tarball this tree packs', argv: ['--case', 'clean', ...aliasFlags], said: '--source registry' },
        { what: "--alias naming the package's own name", argv: ['--source', 'registry', '--version', FAKE, '--case', 'clean', ...aliasFlags, '--alias', packageName], said: 'not a second one' },
        { what: '--alias naming one alias twice', argv: ['--source', 'registry', '--version', FAKE, '--case', 'clean', '--alias', first, '--alias', first], said: 'given twice' },
        { what: '--alias with no name after it', argv: ['--source', 'registry', '--version', FAKE, '--case', 'clean', '--alias', first, '--alias'], said: 'needs another name' },
      ];
      for (const one of refusals) {
        const ran = smokeWith(null, one.argv);
        const line = ran.out.split('\n').find((text) => text.includes(ALIAS_CASE)) ?? '';
        if (ran.status !== 1 || !line.includes(`FAIL  ${ALIAS_CASE}`) || !line.includes(one.said) || ran.out.includes('SMOKE_CASE')) {
          aliasProbes.push(`${one.what}: exit ${ran.status}, line ${JSON.stringify(line.trim().slice(0, 200))} — a refusal naming "${one.said}", before any case, was required`);
        }
        aliasCases.push(`${one.what} -> refused`);
      }
      // The tool the publish runs, over the same tarballs and under every
      // name: it makes each alias, holds it to the package, and refuses a
      // manifest whose name it cannot change in exactly one line.
      const tool = (argv: string[]): { status: number; out: string; stdout: string } => {
        const ran = spawnSync(process.execPath, ['scripts/alias_tarball.ts', ...argv], { cwd: root, encoding: 'utf8' });
        return { status: ran.status ?? -1, out: `${ran.stdout ?? ''}${ran.stderr ?? ''}`, stdout: ran.stdout ?? '' };
      };
      const toolDir = mkdtempSync(join(harnessTemp(), 'rigc-alias-tool-'));
      const primaryTgz = tarball('tool-primary', primaryFiles, toolDir);
      for (const alias of ALIASES) {
        const made = tool(['pack', '--name', alias, '--out', join(toolDir, `out-${fileOf(alias)}`), '--tarball', primaryTgz]);
        const madeTgz = made.stdout.trim().split('\n').pop() ?? '';
        if (made.status !== 0 || !madeTgz.endsWith('.tgz') || !existsSync(madeTgz)) aliasProbes.push(`alias_tarball pack --name ${alias} exited ${made.status} printing ${JSON.stringify(madeTgz)}: ${made.out.trim().slice(0, 300)}`);
        else {
          const same = tool(['compare', primaryTgz, madeTgz]);
          if (same.status !== 0 || !same.out.includes(`PASS  ALIAS_SAME_CONTENT: ${alias} carries`)) aliasProbes.push(`alias_tarball compare of the package and the alias ${alias} it made exited ${same.status}: ${same.out.trim().slice(0, 300)}`);
        }
        const differs = tool(['compare', primaryTgz, tarball(`tool-differs-${fileOf(alias)}`, { ...sameAs(alias), 'src/probe.ts': 'export const probe = 2;\n' }, toolDir)]);
        if (differs.status !== 1 || !differs.out.includes('package/src/probe.ts differs')) aliasProbes.push(`alias_tarball compare of ${alias} with a changed file exited ${differs.status}, and 1 naming the file was required: ${differs.out.trim().slice(0, 300)}`);
      }
      const minified = tool(['pack', '--name', first, '--out', join(toolDir, 'out-minified'), '--tarball', tarball('tool-minified', { ...primaryFiles, 'package.json': `{"name":${JSON.stringify(packageName)},"version":"${FAKE}"}\n` }, toolDir)]);
      if (minified.status !== 2 || !minified.out.includes('exactly one')) aliasProbes.push(`alias_tarball pack of a one-line manifest exited ${minified.status}, and 2 refusing a name it cannot change in exactly one line was required: ${minified.out.trim().slice(0, 300)}`);
      aliasCases.push(`alias_tarball pack and compare both ways under ${ALIASES.join(' and ')}, and a one-line manifest -> read`);
      rmSync(toolDir, { recursive: true, force: true });
      rmSync(stage, { recursive: true, force: true });
      const aliasHeld = aliasProbes.length === 0;
      say(
        'CUR121_THE_ALIAS_THE_REGISTRY_SERVES_IS_HELD_TO_THE_PACKAGE_FILE_BY_FILE_AND_A_DIFFERENCE_OR_A_LATE_ALIAS_IS_NAMED',
        aliasHeld,
        probeDetail(
          aliasHeld,
          aliasProbes,
          `an \`npm\` serving ${packageName}@${FAKE} and ${ALIASES.map((alias) => `${alias}@${FAKE}`).join(' and ')} ends \`${aliasFlags.join(' ')}\` with ` +
            `one ${ALIAS_CASE} line per alias, passed on an alias identical but for its name line and failed, naming the path, on each way ` +
            `one can differ, the others still read — ${aliasCases.join('; ')}`,
        ),
        'issue #1258: the package is published under more than one name, and the promise that each alias carries the ' +
          'package\'s files is only as good as the reading that would see it broken — the tarballs cannot share a hash, so ' +
          'the unpacked files are what is compared; issue #1347 made it a list, so a reading of one alias is a reading of too few',
      );
    }

    // --- CUR122: release.yml publishes the aliases it confirms (issues #1258, #1347)
    //
    // Each alias's name is written in two places a person edits — its own pack
    // step and every confirmation call — and in one a program reads,
    // `ALIASES`. They have to agree name for name, every alias publish has to
    // follow the gated one in the same job (the gate's verdict is about this
    // commit, and each alias is this commit's files), and RELEASING.md has to
    // say how to confirm every name. Dropping any one alias from the publish
    // or from either confirmation is planted, once per alias.
    if (BUN_YAML === null) {
      reportYamlHole('CUR122_RELEASE_YML_PUBLISHES_THE_ALIAS_AFTER_THE_GATED_PUBLISH_FROM_THE_TARBALL_IT_COMPARED_AND_CONFIRMS_THE_SAME_ALIAS');
    } else {
      interface AliasStep {
        name?: string;
        run?: string;
      }
      interface AliasWorkflow {
        jobs?: Record<string, { steps?: AliasStep[] }>;
      }
      const PACK = 'scripts/alias_tarball.ts pack';
      const aliasFaults = (yml: string, doc: string): string[] => {
        const faults: string[] = [];
        let wf: AliasWorkflow;
        try {
          wf = readYaml(yml) as AliasWorkflow;
        } catch (error) {
          return [`release.yml does not parse as YAML: ${error instanceof Error ? error.message : String(error)}`];
        }
        const lines = (step: AliasStep): string[] => (step.run ?? '').split('\n').map((line) => line.trim());
        const packers: Array<{ job: string; at: number; step: AliasStep }> = [];
        const publishers: Array<{ job: string; at: number }> = [];
        for (const [job, body] of Object.entries(wf.jobs ?? {})) {
          (body.steps ?? []).forEach((step, at) => {
            if (lines(step).some((line) => line.includes(PACK))) packers.push({ job, at, step });
            if (lines(step).some((line) => /^npm publish(\s|$)/.test(line))) publishers.push({ job, at });
          });
        }
        const packed: string[] = [];
        for (const packer of packers) {
          const packLines = lines(packer.step).filter((line) => line.includes(PACK));
          if (packLines.length !== 1) {
            faults.push(`release.yml: step "${packer.step.name ?? '(unnamed)'}" packs ${packLines.length} alias(es) with ${PACK}, where each step packs one`);
            continue;
          }
          const [packLine] = packLines;
          const named = /--name\s+"?([^"\s]+)"?/.exec(packLine)?.[1] ?? null;
          packed.push(named ?? '(no --name)');
          if (named === null || !ALIASES.includes(named)) faults.push(`release.yml: an alias is packed as ${JSON.stringify(named)}, which is not among the names scripts/alias_tarball.ts holds (${ALIASES.join(', ')})`);
          const variable = /^([A-Za-z_][A-Za-z_\d]*)="\$\(bun scripts\/alias_tarball\.ts pack\b/.exec(packLine)?.[1] ?? null;
          const publishesIt = variable !== null && lines(packer.step).some((line) => line.startsWith(`npm publish "$${variable}"`));
          if (!publishesIt) faults.push(`release.yml: the step that packs ${JSON.stringify(named)} does not \`npm publish\` the path it printed, so what is published is not what was compared`);
          const gated = publishers.filter((p) => p.job === packer.job && p.at < packer.at && !packers.some((other) => other.job === p.job && other.at === p.at));
          if (gated.length === 0) faults.push(`release.yml: no \`npm publish\` from the checkout runs before the alias ${JSON.stringify(named)} in job "${packer.job}", so it goes out ahead of — or without — the gated publish`);
        }
        for (const alias of ALIASES) {
          const times = packed.filter((name) => name === alias).length;
          if (times !== 1) faults.push(`release.yml: ${times} step(s) pack and publish the alias ${alias}, where one does — scripts/alias_tarball.ts names ${ALIASES.length} alias(es) and each is published at every version`);
        }
        const calls: string[] = [];
        for (const body of Object.values(wf.jobs ?? {})) for (const step of body.steps ?? []) calls.push(...lines(step).filter((line) => line.startsWith('bun run smoke')));
        if (calls.length === 0) faults.push('release.yml calls no `bun run smoke`, so nothing confirms any name');
        for (const call of calls) {
          const argv = call.split(/\s+/);
          const given = argv.flatMap((arg, at) => (arg === '--alias' ? [argv[at + 1] ?? '(nothing)'] : []));
          for (const alias of ALIASES) if (!given.includes(alias)) faults.push(`release.yml: \`${call}\` does not confirm the alias ${alias}, which is published`);
          for (const name of given) if (!ALIASES.includes(name)) faults.push(`release.yml: \`${call}\` confirms ${JSON.stringify(name)}, which no step publishes as an alias`);
        }
        for (const name of [packageName, ...ALIASES]) {
          if (!doc.includes(`npm view ${name} version`)) faults.push(`RELEASING.md carries no \`npm view ${name} version\`, so the cut's own confirmation of that name is stated nowhere`);
        }
        return faults;
      };
      const yml = readFileSync(join(root, '.github', 'workflows', 'release.yml'), 'utf8');
      const doc = readFileSync(join(root, 'RELEASING.md'), 'utf8');
      const standing = aliasFaults(yml, doc);
      const edit = (text: string, from: string, to: string): string | null => (text.includes(from) ? text.split(from).join(to) : null);
      /** `from` → `to` on the one line holding `marker`, or null when no line holds both. */
      const editLine = (text: string, marker: string, from: string, to: string): string | null => {
        const lines = text.split('\n');
        const at = lines.findIndex((line) => line.includes(marker) && line.includes(from));
        if (at === -1) return null;
        lines[at] = lines[at].split(from).join(to);
        return lines.join('\n');
      };
      const stepOf = (alias: string): string => {
        const at = yml.indexOf(`      - name: Publish the alias ${alias}\n`);
        return at === -1 ? '' : yml.slice(at, yml.indexOf('\n\n', at) + 2);
      };
      const gatedStep = '      - name: Publish to npm\n';
      const plants: Array<{ what: string; yml: string | null; doc?: string | null; quiet?: boolean }> = [
        ...ALIASES.flatMap((alias) => {
          const step = stepOf(alias);
          return [
            { what: `the cut's confirmation stops confirming ${alias}`, yml: editLine(yml, '"$version" --wait', ` --alias ${alias}`, '') },
            { what: `the re-run stops confirming ${alias}`, yml: editLine(yml, '"$VERSION" --wait', ` --alias ${alias}`, '') },
            { what: `${alias} is packed under another name`, yml: edit(yml, `pack --name ${alias} `, `pack --name ${alias}-other `) },
            { what: `${alias}'s step is dropped`, yml: step === '' ? null : edit(yml, step, '') },
            { what: `${alias} is published ahead of the gated publish`, yml: step === '' ? null : edit(yml.replace(step, ''), gatedStep, `${step}${gatedStep}`) },
            { what: `RELEASING.md stops confirming ${alias}`, yml, doc: edit(doc, `npm view ${alias} version`, `npm view ${alias} dist-tags`) },
            { what: `${alias}'s step is renamed`, yml: edit(yml, `name: Publish the alias ${alias}\n`, `name: Another name for ${alias}\n`), quiet: true },
          ];
        }),
        { what: 'the alias steps publish the checkout instead of the tarball', yml: edit(yml, 'npm publish "$alias_tgz" --provenance', 'npm publish --provenance') },
      ];
      const plantProbes: string[] = [];
      const plantCases: string[] = [];
      for (const plant of plants) {
        const planted = plant.doc === undefined ? doc : plant.doc;
        if (plant.yml === null || planted === null) {
          plantProbes.push(`"${plant.what}": the edit found nothing to change, so this plant was never made`);
          continue;
        }
        const raised = raisedBy(aliasFaults(plant.yml, planted), { was: standing });
        if (plant.quiet === true) {
          if (raised.length > 0) plantProbes.push(`"${plant.what}" changes nothing this gate is about and ${raised.length} fault(s) fired: ${raised[0].slice(0, 160)}`);
          plantCases.push(`${plant.what} -> quiet`);
          continue;
        }
        if (raised.length === 0) plantProbes.push(`"${plant.what}" was planted and this gate did not fire`);
        plantCases.push(`${plant.what} -> ${raised.length}`);
      }
      const held = standing.length === 0 && plantProbes.length === 0;
      say(
        'CUR122_RELEASE_YML_PUBLISHES_THE_ALIAS_AFTER_THE_GATED_PUBLISH_FROM_THE_TARBALL_IT_COMPARED_AND_CONFIRMS_THE_SAME_ALIAS',
        held,
        probeDetail(
          held,
          [...standing, ...plantProbes],
          `release.yml packs each of ${ALIASES.join(' and ')} — the names scripts/alias_tarball.ts holds — once, in its own step after the gated ` +
            '`npm publish` in the same job, and publishes the tarball it printed; every `bun run smoke` call confirms every alias, and RELEASING.md ' +
            `carries \`npm view\` for ${[packageName, ...ALIASES].join(', ')} — over ${plants.length} plant(s): ${plantCases.join('; ')}`,
        ),
        'issue #1258: an alias named in three places drifts in the one nobody reads, and an alias published ahead of the gate ' +
          'or from another tree than the one compared is the same files only by luck; issue #1347 made the alias a list, so ' +
          'dropping any one name from the publish or from either confirmation has to be its own red',
      );
    }

    // --- CUR31: the workflow and the document, against those two runs --------
    if (BUN_YAML === null) {
      reportYamlHole('CUR31_THE_RELEASE_WORKFLOW_CALLS_THE_CONFIRMATION_AS_ITS_DOCUMENT_STATES_AND_A_DISPATCH_CUTS_NOTHING');
    } else {
      const help = smokeWith(null, ['--help']);
      const confirmationFaults = (yml: string, doc: string, helpText: string): string[] => {
        const faults: string[] = [];
        let parsed: Workflow;
        try {
          parsed = readYaml(yml) as Workflow;
        } catch (error) {
          return [`release.yml does not parse as YAML: ${error instanceof Error ? error.message : String(error)}`];
        }
        const jobs = Object.entries(parsed.jobs ?? {});
        if (jobs.length === 0) return ['release.yml declares no jobs at all, so every clause below would be reading nothing'];
        const bodyOf = (job: WfJob): string => (job.steps ?? []).map((step) => step.run ?? '').join('\n');

        // 1. A dispatch exists, and it takes the version it is asked to confirm.
        const dispatch = parsed.on?.workflow_dispatch;
        const input = dispatch?.inputs?.version;
        if (dispatch === undefined) {
          faults.push('release.yml declares no `workflow_dispatch`, so a confirmation whose wait ran out can only be re-taken by publishing again');
        } else if (input === undefined) {
          faults.push('`workflow_dispatch` declares no `version` input, so a re-run has nothing to say which cut it is confirming');
        } else if (input.required !== true && !jobs.some(([, job]) => /\binputs\.version\s*!=\s*''/.test(job.if ?? '') && /bun run smoke/.test(bodyOf(job)))) {
          // Optional since issue #1504 (a dispatch gives `tag` or `version`, and GitHub refuses one that omits a required
          // input), so the job that confirms is what has to refuse an empty version instead.
          faults.push('the `version` input is not required and no confirming job runs under `inputs.version != \'\'`, so a dispatch with that field left empty would confirm whatever the checked-out package.json last said');
        }

        // 2. What a dispatch can reach. The guard is structural — `on.push` is
        //    held to `tags: ['v*']` (no release-please step), and the job that
        //    publishes is held to the resolved cut output from `plan`'s `target`
        //    step through the verified admission producer. "Held" is a top-level
        //    `&&` term: a push term joined by `||` holds nothing.
        const pushTags = parsed.on?.push?.tags ?? [];
        const pushBranches = parsed.on?.push?.branches ?? [];
        if (!pushTags.includes('v*') || pushBranches.length > 0) {
          faults.push(`release.yml \`on.push\` is ${JSON.stringify(parsed.on?.push ?? null)}, where \`tags: ['v*']\` with no \`branches\` holds push runs to release tags`);
        }
        const heldBy = (condition: string | undefined, term: RegExp): boolean => {
          const bare = (condition ?? '').replace(/^\s*\$\{\{\s*|\s*\}\}\s*$/g, '');
          return !bare.includes('||') && bare.split('&&').some((one) => term.test(one.trim()));
        };
        const push = /^github\.event_name\s*==\s*'push'$/;
        const resolvedTag = /^needs\.[A-Za-z_][\w-]*\.outputs\.publish\s*==\s*'true'$/;
        const needsOf = (job: WfJob): string[] => Array.isArray(job.needs) ? job.needs : job.needs === undefined ? [] : [job.needs];
        const admittedCut = (publisher: WfJob): boolean => {
          const relayName = /^\$\{\{ (?:!cancelled\(\) && )?needs\.([A-Za-z_][\w-]*)\.outputs\.ready == 'true' \}\}$/.exec(publisher.if ?? '')?.[1];
          if (relayName === undefined) return false;
          if (publisher.if !== `\${{ !cancelled() && needs.${relayName}.outputs.ready == 'true' }}`) {
            faults.push(`publish condition ${JSON.stringify(publisher.if ?? null)} lacks a status function (!cancelled()), so implicit success() skips publish whenever the reuse path skips gate`);
            return false;
          }
          const relay = parsed.jobs?.[relayName];
          const producerId = /^\$\{\{ steps\.([A-Za-z_][\w-]*)\.outputs\.ready \}\}$/.exec(relay?.outputs?.ready ?? '')?.[1];
          const producer = relay?.steps?.find((step) => step.id === producerId);
          const plan = jobs.filter(([, job]) => (job.steps ?? []).some((step) => step.id === 'target'));
          if (relay === undefined || !needsOf(publisher).includes(relayName) || producerId === undefined ||
            producer?.run === undefined || producer.if !== undefined || producer['continue-on-error'] === true ||
            relay.steps?.length !== 1 || plan.length !== 1 || !needsOf(relay).includes(plan[0][0]) ||
            producer.env?.CUT !== `\${{ needs.${plan[0][0]}.outputs.publish }}`) {
            faults.push(`admission "${relayName}" does not bind its ready output to one unconditional producer needing the actual plan and reading that plan's publish output as CUT`);
            return false;
          }
          const directory = mkdtempSync(join(harnessTemp(), 'rigc-admission-'));
          const output = join(directory, 'outputs');
          const cases = [
            { what: 'cut false', cut: 'false', reused: 'true', lookup: 'success', gate: 'success', verdict: 'green', ready: 'false' },
            { what: 'cut unset', cut: undefined, reused: 'true', lookup: 'success', gate: 'success', verdict: 'green', ready: 'false' },
            { what: 'reused cut', cut: 'true', reused: 'true', lookup: 'success', gate: 'skipped', verdict: '', ready: 'true' },
            { what: 'fresh green cut', cut: 'true', reused: 'false', lookup: 'success', gate: 'success', verdict: 'green', ready: 'true' },
            { what: 'failed gate', cut: 'true', reused: 'false', lookup: 'success', gate: 'failure', verdict: '', ready: 'false' },
            { what: 'failed lookup', cut: 'true', reused: 'true', lookup: 'failure', gate: 'success', verdict: 'green', ready: 'false' },
          ];
          const before = faults.length;
          try {
            for (const one of cases) {
              writeFileSync(output, '');
              const env: NodeJS.ProcessEnv = {
                PATH: process.env.PATH, GITHUB_OUTPUT: output, CUT: one.cut ?? '',
                REUSED: one.reused, LOOKUP_RESULT: one.lookup, GATE_RESULT: one.gate, VERDICT: one.verdict,
              };
              // Actions maps an unset needs output to an empty env value.
              const ran = spawnSync('bash', ['-c', producer.run], { cwd: root, env, encoding: 'utf8', timeout: 5_000 });
              const ready = readFileSync(output, 'utf8').split('\n').filter((line) => line.startsWith('ready='));
              if (ran.status !== 0 || ready.length !== 1 || ready[0] !== `ready=${one.ready}`) {
                faults.push(`admission "${relayName}" ${one.what}: exit ${String(ran.status)}, outputs ${JSON.stringify(ready)}, required ready=${one.ready}`);
              }
            }
          } finally {
            rmSync(directory, { recursive: true, force: true });
          }
          return faults.length === before;
        };
        const publishers = jobs.filter(([, job]) => /npm publish/.test(bodyOf(job)));
        if (publishers.length !== 1) {
          faults.push(`${publishers.length} job(s) run \`npm publish\` where exactly one does today — this clause is reading something other than the publish`);
        }
        for (const [name, job] of jobs) {
          if (/npm publish/.test(bodyOf(job)) && !heldBy(job.if, push) && !heldBy(job.if, resolvedTag) && !admittedCut(job)) {
            faults.push(
              `job "${name}" publishes and its \`if\` is ${JSON.stringify(job.if ?? null)}, which binds neither a push nor a resolved cut directly or through its verified admission producer`,
            );
          }
          for (const step of job.steps ?? []) {
            if (/release-please/.test(step.uses ?? '')) {
              faults.push(`job "${name}" still invokes release-please`);
            }
          }
        }

        // 3. Every call of the confirmation, and the flags the document states.
        const calls: Array<{ job: string; argv: string[]; timeout: number | undefined }> = [];
        for (const [name, job] of jobs) {
          for (const step of job.steps ?? []) {
            const line = (step.run ?? '').split('\n').map((one) => one.trim()).find((one) => one.startsWith('bun run smoke'));
            if (line === undefined) continue;
            calls.push({ job: name, argv: line.split(/\s+/).slice(4), timeout: job['timeout-minutes'] });
          }
        }
        if (calls.length < 2) {
          faults.push(`${calls.length} step(s) call \`bun run smoke\`, and the cut's own path and the re-run path are two — a confirmation on one path only is the one that cannot be re-taken`);
        }
        const after = (argv: readonly string[], name: string): string | null => {
          const at = argv.indexOf(name);
          return at === -1 || at === argv.length - 1 ? null : argv[at + 1];
        };
        const waits = new Set<string>();
        for (const call of calls) {
          if (after(call.argv, '--source') !== 'registry') faults.push(`the smoke call in job "${call.job}" does not pass \`--source registry\`, so it confirms a tarball this tree packed rather than the published one`);
          if (after(call.argv, '--version') === null) faults.push(`the smoke call in job "${call.job}" passes no \`--version\``);
          if (after(call.argv, '--case') !== 'clean') faults.push(`the smoke call in job "${call.job}" does not pass \`--case clean\`, so a cut would run the plants against the published package`);
          const wait = after(call.argv, '--wait');
          if (wait === null) {
            faults.push(`the smoke call in job "${call.job}" passes no \`--wait\`, so how long a cut waits for the registry is not readable in the file whose own timeout has to cover it`);
            continue;
          }
          waits.add(wait);
          const minutes = Number(wait);
          if (!Number.isFinite(minutes) || minutes <= 0) {
            faults.push(`the smoke call in job "${call.job}" waits ${JSON.stringify(wait)}, which is not a number of minutes`);
          } else if (call.timeout === undefined || call.timeout <= minutes) {
            faults.push(
              `job "${call.job}" waits ${wait} min for the registry under a timeout-minutes of ${String(call.timeout)}, so the job is cancelled before its own wait can end — and a cancelled job is neither of the two outcomes`,
            );
          }
        }
        if (waits.size > 1) faults.push(`the confirmation is called with ${[...waits].join(' and ')} minute(s) of wait on different paths, so a re-run does not wait the way the cut did`);

        // 4. The document, against the workflow and against the script's own
        //    `--help`, and never against a figure written here.
        for (const wait of waits) {
          if (!doc.includes(`--wait ${wait}`)) faults.push(`the workflow waits ${wait} min for the registry and RELEASING.md states no \`--wait ${wait}\``);
        }
        const codes = [...helpText.matchAll(/^ {2}(\d)\s{2}\S/gm)].map((found) => found[1]);
        if (codes.length < 4) {
          faults.push(`\`--help\` lists ${codes.length} exit code(s) where the script distinguishes four — this clause is reading the wrong block`);
        }
        for (const code of codes) {
          if (!new RegExp(`^\\|\\s*\`${code}\`\\s*\\|`, 'm').test(doc)) faults.push(`the script's \`--help\` lists exit code ${code} and RELEASING.md has no row for it`);
        }
        for (const found of doc.matchAll(/^\|\s*`(\d)`\s*\|/gm)) {
          if (!codes.includes(found[1])) faults.push(`RELEASING.md states an exit code ${found[1]} that the script's \`--help\` does not list`);
        }
        // 5. The by-hand command, taken from what the run above PRINTED rather
        //    than written out here a second time: somebody whose cut timed out is
        //    sent to this document, and the document has to carry the command the
        //    tool is offering them.
        if (byHandPrinted !== '' && !doc.includes(byHandPrinted.split(FAKE).join('<version>'))) {
          faults.push(`the run whose wait ended offers \`${byHandPrinted}\` and RELEASING.md carries no such line with \`<version>\` in it`);
        }
        return faults;
      };

      const ymlText = readFileSync(join(root, '.github', 'workflows', 'release.yml'), 'utf8');
      const docText = readFileSync(join(root, 'RELEASING.md'), 'utf8');
      const standing = confirmationFaults(ymlText, docText, help.out);
      const jobCount = Object.keys((readYaml(ymlText) as Workflow).jobs ?? {}).length;
      /** An edit that has to change the text it is given — a plant that planted nothing is a fault of its own. */
      const plantInto = (text: string, from: string, to: string): string | null => (text.includes(from) ? text.split(from).join(to) : null);
      const plants: Array<{ what: string; yml: [string, string] | null; doc: [string, string] | null; quiet?: boolean }> = [
        { what: 'push trigger stops being held to v* tags', yml: ["  push:\n    tags: ['v*']\n", "  push:\n    branches: [main]\n"], doc: null },
        { what: 'the publishing job stops being held to the admission', yml: ["    needs: [plan, admit]\n    if: ${{ !cancelled() && needs.admit.outputs.ready == 'true' }}\n", '    needs: [plan, admit]\n'], doc: null },
        { what: 'the publishing job condition lacks a status function', yml: ["    needs: [plan, admit]\n    if: ${{ !cancelled() && needs.admit.outputs.ready == 'true' }}\n", "    needs: [plan, admit]\n    if: ${{ needs.admit.outputs.ready == 'true' }}\n"], doc: null },
        { what: 'the admission starts ready before checking the cut', yml: ['          ready=false\n', '          ready=true\n'], doc: null },
        { what: 'the admission reads a different cut output', yml: ['          CUT: ${{ needs.plan.outputs.publish }}\n', '          CUT: ${{ needs.plan.outputs.unrelated }}\n'], doc: null },
        { what: 'the confirmation stops refusing an empty version', yml: [" && inputs.version != '' && inputs.tag == '' }}", " && inputs.tag == '' }}"], doc: null },
        { what: 'the workflow stops taking a dispatch', yml: ['  workflow_dispatch:\n', '  workflow_call:\n'], doc: null },
        { what: 'the re-run path waits three times as long as the cut did', yml: ['--version "$VERSION" --wait 15', '--version "$VERSION" --wait 45'], doc: null },
        { what: 'the cut stops passing a wait at all', yml: ['--version "$version" --wait 15 --case clean', '--version "$version" --case clean'], doc: null },
        { what: 'the re-run stops naming the case', yml: ['--version "$VERSION" --wait 15 --case clean', '--version "$VERSION" --wait 15'], doc: null },
        { what: 'the publishing job is given a timeout under its own wait', yml: ['    timeout-minutes: 60\n', '    timeout-minutes: 10\n'], doc: null },
        { what: 'the document states a wait the workflow does not pass', yml: null, doc: ['--wait 15', '--wait 5'] },
        { what: 'the document drops the row for the not-served exit code', yml: null, doc: ['| `3` |', '| `9` |'] },
        { what: 'the confirmation job is renamed', yml: ['\n  confirm:\n', '\n  reconfirm:\n'], doc: null, quiet: true },
      ];
      const plantProbes: string[] = [];
      const plantCases: string[] = [];
      for (const plant of plants) {
        const yml = plant.yml === null ? ymlText : plantInto(ymlText, plant.yml[0], plant.yml[1]);
        const doc = plant.doc === null ? docText : plantInto(docText, plant.doc[0], plant.doc[1]);
        if (yml === null || doc === null) {
          plantProbes.push(`"${plant.what}": the edit found nothing to change, so this plant was never made`);
          continue;
        }
        const raised = raisedBy(confirmationFaults(yml, doc, help.out), { was: standing });
        if (plant.quiet === true) {
          if (raised.length > 0) plantProbes.push(`"${plant.what}" changes nothing this gate is about and ${raised.length} fault(s) fired: ${raised[0].slice(0, 160)}`);
          plantCases.push(`${plant.what} -> quiet`);
          continue;
        }
        if (raised.length === 0) plantProbes.push(`"${plant.what}" was planted and this gate did not fire`);
        plantCases.push(`${plant.what} -> ${raised.length}`);
      }
      const confirmationHeld = standing.length === 0 && plantProbes.length === 0;
      say(
        'CUR31_THE_RELEASE_WORKFLOW_CALLS_THE_CONFIRMATION_AS_ITS_DOCUMENT_STATES_AND_A_DISPATCH_CUTS_NOTHING',
        confirmationHeld,
        probeDetail(
          confirmationHeld,
          [...standing, ...plantProbes],
          `release.yml's ${jobCount} job(s) read as a workflow whose push runs are held to version tags, whose publish is held to the tag ` +
            'a plan job resolved, and whose confirming job refuses an empty `version`, with every `bun run smoke` call passing the same wait under a timeout that ' +
            'covers it, and RELEASING.md carrying that wait, a row for each exit code `--help` lists, and the ' +
            `by-hand command the run above printed — over ${plants.length} plant(s): ${plantCases.join('; ')}`,
        ),
        'a `run:` body cannot be red-firsted anywhere, so the wait moved into a script and what stayed in the ' +
          'workflow is a call. This is what keeps the call honest — and the quiet plant is what says the scan is ' +
          'structural rather than a search for the job that happens to be named `confirm`',
      );
    }
  }

  // --- CUR112: the publish gate runs over the corpus CI's gate runs over (#1003)
  //
  // 🚨 **v1.6.0 was tagged, released on GitHub and never served.** The release
  // job's `prepublishOnly` ran the same three commands as `ci.yml`'s `test`
  // job, but not over the same tree: `test` fetches the Spine examples before
  // its selftest and the release job did not, on the premise — written in both
  // the workflow and RELEASING.md — that the selftest needs no corpus. The core
  // suite retired that premise: with no examples/ its corpus controls are red,
  // correctly, and four of them failed the publish ten minutes in.
  //
  // ⭐ Read structurally, like CUR31: the job that runs `npm publish` and the
  // job that runs `bun run selftest` are found by what their steps run, not by
  // their names, and the fetch has to sit before the gated step in each, with
  // the same body and environment, and — in the release job — under the same
  // `if:` as the publish. A fetch that runs when nothing is being released is
  // a different fault from a missing one, but it is still one: the two steps
  // stop being a pair.
  if (BUN_YAML === null) {
    reportYamlHole('CUR112_THE_PUBLISH_GATE_FETCHES_THE_CORPUS_BEFORE_NPM_PUBLISH_AS_CI_DOES_BEFORE_THE_SELFTEST');
  } else {
    interface CorpusStep {
      name?: string;
      run?: string;
      if?: string;
      env?: Record<string, string>;
    }
    interface CorpusWorkflow {
      jobs?: Record<string, { steps?: CorpusStep[] }>;
    }
    const FETCH = 'bun run fetch-examples';
    const runsExactly = (step: CorpusStep, command: string): boolean =>
      (step.run ?? '')
        .split('\n')
        .map((line) => line.trim())
        .includes(command);
    const corpusFaults = (releaseYml: string, ciYml: string, doc: string): string[] => {
      const faults: string[] = [];
      const parse = (file: string, text: string): CorpusWorkflow | null => {
        try {
          return readYaml(text) as CorpusWorkflow;
        } catch (error) {
          faults.push(`${file} does not parse as YAML: ${error instanceof Error ? error.message : String(error)}`);
          return null;
        }
      };
      const release = parse('release.yml', releaseYml);
      // Since issue #1249 the selftest job is selftest-shards.yml's, which ci.yml and release.yml both call.
      const ci = parse('selftest-shards.yml', ciYml);
      if (release === null || ci === null) return faults;

      /** The one job whose steps run `gated`, the index of that step, and the index of the fetch in it. */
      const pairIn = (
        file: string,
        wf: CorpusWorkflow,
        gated: string,
        matches: (step: CorpusStep) => boolean,
      ): { job: string; steps: CorpusStep[]; gate: number; fetch: number } | null => {
        const holders = Object.entries(wf.jobs ?? {}).filter(([, job]) => (job.steps ?? []).some(matches));
        if (holders.length !== 1) {
          faults.push(`${file}: ${holders.length} job(s) run \`${gated}\` where exactly one does today — this control is reading something other than the gate`);
          return null;
        }
        const [job, body] = holders[0];
        const steps = body.steps ?? [];
        const gate = steps.findIndex(matches);
        const fetches = steps.map((step, at) => (runsExactly(step, FETCH) ? at : -1)).filter((at) => at !== -1);
        if (fetches.length !== 1) {
          faults.push(
            `${file}: job "${job}" runs \`${FETCH}\` in ${fetches.length} step(s) where exactly one is required, so its \`${gated}\` ` +
              (fetches.length === 0 ? 'reads a tree with no example corpus — the #1003 fault' : 'has no single fetch to be ordered against'),
          );
          return null;
        }
        const fetch = fetches[0];
        if (fetch > gate) {
          faults.push(
            `${file}: job "${job}" runs \`${FETCH}\` at step ${fetch + 1}, after \`${gated}\` at step ${gate + 1}, so the gate has already read a tree with no corpus when it arrives`,
          );
        }
        return { job, steps, gate, fetch };
      };
      const publish = pairIn('release.yml', release, 'bun scripts/prepublish_gate.ts', (step) => step.run === 'bun scripts/prepublish_gate.ts');
      const test = pairIn('selftest-shards.yml', ci, 'bun run selftest', (step) => runsExactly(step, 'bun run selftest'));
      // The pairing is read only when both halves were found; the document
      // below is read either way, so a tree carrying both faults names both.
      if (publish !== null && test !== null) {
        const releaseFetch = publish.steps[publish.fetch];
        const ciFetch = test.steps[test.fetch];
        const publishIf = publish.steps[publish.gate].if;
        if (releaseFetch.if !== publishIf) {
          faults.push(
            `release.yml: the fetch in job "${publish.job}" runs under \`if: ${releaseFetch.if ?? '(none)'}\` and the publish under ` +
              `\`if: ${publishIf ?? '(none)'}\`, so the corpus is fetched on runs that publish nothing, or missing on one that does`,
          );
        }
        const envOf = (step: CorpusStep): string => JSON.stringify(Object.entries(step.env ?? {}).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
        if (envOf(releaseFetch) !== envOf(ciFetch)) {
          faults.push(
            `release.yml: the fetch in job "${publish.job}" runs with env ${envOf(releaseFetch)} and selftest-shards.yml's in job "${test.job}" with ` +
              `${envOf(ciFetch)}, so the two gates fetch under different rate limits and can read different corpora`,
          );
        }
      }

      // The document: the paragraph that states what `prepublishOnly` runs.
      const paragraph = doc
        .split(/\n\s*\n/)
        .find((one) => one.startsWith('`prepublishOnly` runs'))
        ?.replace(/\s+/g, ' ');
      if (paragraph === undefined) {
        faults.push('RELEASING.md has no paragraph beginning "`prepublishOnly` runs", so what the publish gate reads is stated nowhere this control can find');
        return faults;
      }
      for (const sentence of paragraph.split(/(?<=[.;])\s+/)) {
        if (/needs no corpus|does not fetch the Spine examples/.test(sentence)) {
          faults.push(`RELEASING.md's \`prepublishOnly\` paragraph still states the retired premise: "${sentence.trim()}"`);
        }
      }
      if (!paragraph.includes(`\`${FETCH}\``)) {
        faults.push(`RELEASING.md's \`prepublishOnly\` paragraph does not name \`${FETCH}\`, so it does not say the publish gate reads the corpus`);
      }
      return faults;
    };

    const releaseText = readFileSync(join(root, '.github', 'workflows', 'release.yml'), 'utf8');
    const ciText = readFileSync(join(root, '.github', 'workflows', 'selftest-shards.yml'), 'utf8');
    const releasingText = readFileSync(join(root, 'RELEASING.md'), 'utf8');
    const standing = corpusFaults(releaseText, ciText, releasingText);
    const edit = (text: string, from: string, to: string): string | null => (text.includes(from) ? text.split(from).join(to) : null);
    // Since issue #1249 the publishing job is held to the release by its own `if:`, so neither step carries one.
    const fetchStep =
      '      - name: Fetch the Spine example corpus\n' +
      '        run: bun run fetch-examples\n' +
      '        env:\n' +
      '          GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}\n\n';
    const publishRun = '        run: bun scripts/prepublish_gate.ts\n';
    const moved = ((): string | null => {
      const dropped = edit(releaseText, fetchStep, '');
      return dropped === null ? null : edit(dropped, publishRun, `${publishRun}\n${fetchStep.slice(0, -1)}`);
    })();
    const plants: Array<{ what: string; release: string | null; ci?: string | null; doc?: string | null; quiet?: boolean }> = [
      { what: 'the fetch step is dropped from release.yml', release: edit(releaseText, fetchStep, '') },
      { what: 'the fetch step is moved after the publish', release: moved },
      {
        what: 'the fetch step gains an `if:` the publish does not carry',
        release: edit(
          releaseText,
          '      - name: Fetch the Spine example corpus\n        run: bun run fetch-examples\n',
          "      - name: Fetch the Spine example corpus\n        if: ${{ github.event_name == 'workflow_dispatch' }}\n        run: bun run fetch-examples\n",
        ),
      },
      {
        what: 'the release fetch loses the token ci.yml passes',
        release: edit(releaseText, 'run: bun run fetch-examples\n        env:\n          GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}\n', 'run: bun run fetch-examples\n'),
      },
      {
        what: "RELEASING.md's paragraph gets the retired sentence back",
        release: releaseText,
        doc: edit(
          releasingText,
          'every push, and they run over the same corpus.',
          'every push; the selftest needs no corpus and no arguments, and reports the\nexample suites as HOLEs rather than passes when `examples/` is absent, which is\nwhy the publish job does not fetch the Spine examples the way `ci.yml` does. And',
        ),
      },
      {
        what: "selftest-shards.yml's own fetch is moved after its selftest",
        release: releaseText,
        ci: ((): string | null => {
          const at = ciText.indexOf('      - name: Fetch the Spine example corpus\n');
          const selftest = '      - run: bun run selftest\n';
          if (at === -1 || !ciText.includes(selftest)) return null;
          const end = ciText.indexOf('\n\n', at);
          const step = ciText.slice(at, end + 2);
          return edit(ciText.replace(step, ''), selftest, `${selftest}\n${step.slice(0, -1)}`);
        })(),
      },
      { what: 'the release fetch step is renamed', release: edit(releaseText, 'name: Fetch the Spine example corpus\n        run:', 'name: Examples\n        run:'), quiet: true },
    ];
    const plantProbes: string[] = [];
    const plantCases: string[] = [];
    for (const plant of plants) {
      const ciYml = plant.ci === undefined ? ciText : plant.ci;
      const doc = plant.doc === undefined ? releasingText : plant.doc;
      if (plant.release === null || ciYml === null || doc === null) {
        plantProbes.push(`"${plant.what}": the edit found nothing to change, so this plant was never made`);
        continue;
      }
      const raised = raisedBy(corpusFaults(plant.release, ciYml, doc), { was: standing });
      if (plant.quiet === true) {
        if (raised.length > 0) plantProbes.push(`"${plant.what}" changes nothing this gate is about and ${raised.length} fault(s) fired: ${raised[0].slice(0, 160)}`);
        plantCases.push(`${plant.what} -> quiet`);
        continue;
      }
      if (raised.length === 0) plantProbes.push(`"${plant.what}" was planted and this gate did not fire`);
      plantCases.push(`${plant.what} -> ${raised.length}`);
    }
    const corpusHeld = standing.length === 0 && plantProbes.length === 0;
    say(
      'CUR112_THE_PUBLISH_GATE_FETCHES_THE_CORPUS_BEFORE_NPM_PUBLISH_AS_CI_DOES_BEFORE_THE_SELFTEST',
      corpusHeld,
      probeDetail(
        corpusHeld,
        [...standing, ...plantProbes],
        `release.yml's publishing job runs \`${FETCH}\` before \`npm publish\`, under the publish's own \`if:\` and with ` +
          "the environment selftest-shards.yml's shard job — ci.yml's gate and release.yml's — fetches with, as that job does before `bun run selftest`, and " +
          `RELEASING.md's \`prepublishOnly\` paragraph names the fetch and not the retired premise — over ${plants.length} ` +
          `plant(s): ${plantCases.join('; ')}`,
      ),
      "v1.6.0's publish ran the selftest with no examples/ and four core-suite corpus controls went red after the " +
        'tag and the GitHub release existed, because the workflow and RELEASING.md both said the selftest needs no ' +
        'corpus. Red on the tree before #1003 — no fetch step in the publishing job',
    );
  }
}
