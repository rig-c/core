import { ALIASES } from '../../../../scripts/alias_tarball.ts';
import { harnessTemp } from '../../../support/harness-temp.ts';
import { probeDetail } from '../../../support/report.ts';
import { type CurrencyContext } from '../context.ts';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, join } from 'node:path';

export interface FakeRegistryResult {
  fakeVersion: string;
  byHandPrinted: string;
}

/** The smoke, run the way a caller runs it, optionally with a fake registry dir in front of PATH. */
export function smokeWith(root: string, dir: string | null, argv: readonly string[]): { status: number; out: string } {
  const ran = spawnSync(process.execPath, ['scripts/install_smoke.ts', ...argv], {
    cwd: root,
    encoding: 'utf8',
    env: dir === null ? process.env : { ...process.env, PATH: `${dir}${delimiter}${process.env.PATH ?? ''}` },
  });
  return { status: ran.status ?? -1, out: `${ran.stdout ?? ''}${ran.stderr ?? ''}` };
}

export function checkFakeRegistry({ say, root, packageName }: CurrencyContext): FakeRegistryResult {
    /** A directory holding an `npm` that answers instead of the registry, to go first on PATH. */
    const fakeRegistry = (body: string): string => {
      const dir = mkdtempSync(join(harnessTemp(), 'rigc-fake-npm-'));
      writeFileSync(join(dir, 'npm'), body);
      chmodSync(join(dir, 'npm'), 0o755);
      return dir;
    };
    /** Run `scripts/install_smoke.ts` in `root` with `dir` in front of PATH. */
    const runSmoke = (dir: string | null, argv: readonly string[]) => smokeWith(root, dir, argv);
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
    let late: { status: number; out: string };
    try {
      late = runSmoke(nothingServed, ['--source', 'registry', '--version', FAKE, '--case', 'clean', '--wait', '0.05']);
    } finally {
      rmSync(nothingServed, { recursive: true, force: true });
    }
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
      let ran: { status: number; out: string };
      try {
        ran = runSmoke(dir, ['--source', 'registry', '--version', FAKE, '--case', 'clean', '--wait', '0.05']);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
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
    let broken: { status: number; out: string };
    try {
      broken = runSmoke(servesThenBreaks, ['--source', 'registry', '--version', FAKE, '--case', 'clean', '--wait', '0.05']);
    } finally {
      rmSync(servesThenBreaks, { recursive: true, force: true });
    }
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
      try {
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
        let ran: { status: number; out: string };
        try {
          ran = runSmoke(dir, ['--source', 'registry', '--version', FAKE, '--case', 'clean', '--wait', '0.05', ...aliasFlags]);
        } finally {
          rmSync(dir, { recursive: true, force: true });
        }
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
        const ran = runSmoke(null, one.argv);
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
      try {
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
      } finally {
        rmSync(toolDir, { recursive: true, force: true });
      }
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
      } finally {
        rmSync(stage, { recursive: true, force: true });
      }
    }

    return { fakeVersion: FAKE, byHandPrinted };
}
