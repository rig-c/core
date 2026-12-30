import { ROOT } from '../../support/root.ts';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { writeProbeRig } from '../../support/probe-rig.ts';
import { writeTypedPng } from '../../support/typed-png-probes.ts';
import { STATIC_MOTION } from '../../support/static-motion.ts';
import { A19 } from '../../support/loose-packed-probes.ts';
import { COMMANDS } from '../../../src/cli/shared.ts';
import { runCli } from '../../support/run-cli.ts';
import { assertionCountForProfile, ASSERTION_NAMES, validate as validateOverSpine } from '../../../src/validate.ts';
import { ASSERTION_KIND, kindRunsUnder, type AssertionProfile } from '../../../src/assertions/kinds.ts';
import { validateModel } from '../../../src/assertions/model/index.ts';
import { type ContourBuild, buildContourRig, CONTOUR_ATTACHMENT, fanMeshAttachment, FAN_ART_R, FAN_SIZE, discArt, CONTOUR_MOTION } from '../../support/contour-probes.ts';

function buildControls(say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  {
    const { status, stderr } = runCli(['init']);
    say(
      'CLI01_UNKNOWN_SUBCOMMAND_IS_NAMED_AND_NONZERO',
      status !== 0 && status !== null && stderr.includes('unknown command: init'),
      `exit=${String(status)} stderr=${JSON.stringify(stderr.split('\n')[0])}`,
      '`rigc init` used to fall through to the plain usage text, silently indistinguishable from any other typo',
    );
  }

  {
    const { status: bareStatus, stderr: bareStderr } = runCli([]);
    say(
      'CLI02_NO_ARGS_IS_USAGE_NOT_AN_UNKNOWN_COMMAND',
      bareStatus !== 0 && bareStatus !== null && bareStderr.includes('usage:') && !bareStderr.includes('unknown command'),
      `exit=${String(bareStatus)} stderr=${JSON.stringify(bareStderr.split('\n')[0])}`,
      'a bare invocation is a caller asking for the shape of the tool, not a typo\'d command name',
    );
  }

  {
    const { status, stdout, stderr } = runCli(['build', '--help']);
    say(
      'CLI03_BUILD_HELP_NO_LONGER_ERRORS',
      status === 0 && stderr === '' && stdout.includes('--rig') && stdout.includes('flags:'),
      `exit=${String(status)} stderr=${JSON.stringify(stderr)} stdout starts ${JSON.stringify(stdout.slice(0, 60))}`,
      '`rigc build --help` used to fail argument parsing itself: "rigc: --help needs a value"',
    );
  }

  {
    const pkgVersion = (JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { version: string })
      .version;
    const { status, stdout } = runCli(['--version']);
    say(
      'CLI04_VERSION_PRINTS_THE_PACKAGE_VERSION',
      status === 0 && stdout.trim() === pkgVersion,
      `expected ${pkgVersion}, got ${JSON.stringify(stdout.trim())} (exit=${String(status)})`,
      '`rigc --version` used to fall through to the plain usage text instead of naming a version at all',
    );
  }

  {
    const { status, stdout } = runCli(['-v']);
    say(
      'CLI05_SHORT_VERSION_FLAG_WORKS_TOO',
      status === 0 && /^\d+\.\d+\.\d+/.test(stdout.trim()),
      `got ${JSON.stringify(stdout.trim())} (exit=${String(status)})`,
      'cheap to add alongside --version, and every other CLI\'s users reach for it out of habit',
    );
  }

  // --- the default profile, exercised as a stranger meets it (issue #221) ----
  //
  // ⭐ The art is chosen so that ONE rule separates the two profiles: `block.png`
  // is an opaque indexed PNG with no tRNS, which A19 — renderer policy — refuses
  // and no validity rule has an opinion about. So the same two files must build
  // green with no flag and RED under `--profile rig-play`, and the pair states
  // the default in the only place a default can be stated honestly: what happens
  // when nobody says anything.
  //
  // It runs the real subprocess rather than reading `CLI_DEFAULT_PROFILE`,
  // because the constant is not the thing users meet — the flag plumbing between
  // it and the gate is, and a test that imported the constant would go on passing
  // if `readProfile` stopped consulting it.
  {
    const dirs = writeProbeRig();
    writeTypedPng(join(dirs.dir, 'block.png'), 12, 8, { colourType: 3, trns: false });
    const motionPath = join(dirs.dir, 'probe.motion.json');
    writeFileSync(motionPath, `${JSON.stringify(STATIC_MOTION, null, 2)}\n`);
    const args = (extra: string[]): string[] => [
      'build',
      '--rig',
      dirs.rigPath,
      '--motion',
      motionPath,
      '--images',
      dirs.dir,
      '--out',
      dirs.outDir,
      ...extra,
    ];
    const assertions = (out: string): Set<string> =>
      new Set([...out.matchAll(/^ {2}(?:PASS|FAIL|SKIP|PROF) {2}(A\d\d_[A-Z0-9_]+)/gm)].map((m) => m[1]));

    // ⚠️ Both counts below are DERIVED from the validator's own registry rather
    // than written here. They used to be the literals `14` and `39`, and a
    // literal is a guardrail that has to be remembered: adding one assertion
    // failed two cases whose names said nothing about counting.
    const everyAssertion = assertionCountForProfile('rig-play');
    const policyAssertions = everyAssertion - assertionCountForProfile('spine');

    const bare = runCli(args([]));
    const bareProf = [...bare.stdout.matchAll(/^ {2}PROF {2}(A\d\d_[A-Z0-9_]+)/gm)].map((m) => m[1]);
    say(
      'CLI06_NO_PROFILE_FLAG_MEANS_SPINE',
      bare.status === 0 &&
        /profile spine\b/.test(bare.stdout) &&
        !/profile rig-play/.test(bare.stdout) &&
        bareProf.includes(A19) &&
        bareProf.length === policyAssertions,
      bare.status === 0
        ? `green, profile=${/rig=\S+ profile=(\S+)/.exec(bare.stdout)?.[1] ?? '?'}, ${bareProf.length} PROF of ` +
            `${policyAssertions} policy rules, including ${bareProf.includes(A19) ? A19 : `NOT ${A19}`}`
        : `exit=${String(bare.status)} — the default refused art only renderer policy objects to: ${bare.stderr.trim()}`,
      "the npm pitch is that the output imports into the Spine editor, and a stranger's first build was being " +
        "judged against a third-party renderer's policy instead (#221)",
    );

    const opted = runCli(args(['--profile', 'rig-play']));
    const optedAll = assertions(opted.stdout);
    const optedProf = [...opted.stdout.matchAll(/^ {2}PROF {2}A\d\d_/gm)].length;
    say(
      'CLI07_PROFILE_RIG_PLAY_STILL_RUNS_EVERY_ASSERTION',
      opted.status !== 0 &&
        opted.status !== null &&
        optedAll.size === everyAssertion &&
        optedProf === 0 &&
        new RegExp(`^ {2}FAIL {2}${A19}`, 'm').test(opted.stdout),
      `exit=${String(opted.status)}, ${optedAll.size}/${everyAssertion} assertions reported, ${optedProf} PROF, ` +
        `A19 ${new RegExp(`^ {2}FAIL {2}${A19}`, 'm').test(opted.stdout) ? 'FAILED as it must' : 'did not fire'}`,
      'flipping a default is only safe if the old one is still reachable and still complete — the opt-in has to be ' +
        'every rule it always was, not a weakened copy',
    );

    // Issue #1668: 3.0 removes the former profile, without changing either rulebook.
    const former = 'spine-html';
    const removed = runCli(args(['--profile', former]));
    say(
      'CLI110_THE_REMOVED_PROFILE_IS_REFUSED_BY_NAME',
      removed.status === 2 && removed.stdout === '' &&
        removed.stderr.includes('--profile "spine-html"; known profiles: spine, rig-play') &&
        !removed.stderr.includes('deprecated'),
      `exit ${String(removed.status)}, stderr ${JSON.stringify(removed.stderr.split('\n')[0])}`,
      'the major removes the alias; silently falling back would run a rulebook the caller did not ask for (#1668)',
    );
    const typo = runCli(args(['--profile', 'spine-htlm']));
    say(
      'CLI111_AN_UNKNOWN_PROFILE_IS_REFUSED_BY_NAME_AND_LISTS_THE_PROFILES',
      typo.status === 2 && typo.stdout === '' &&
        typo.stderr.includes('--profile "spine-htlm"; known profiles: spine, rig-play'),
      `exit ${String(typo.status)}, stderr ${JSON.stringify(typo.stderr.split('\n')[0])}`,
      'a near miss must remain a usage error',
    );
    // Independent rulebook: the old opt-in ran every validity, renderer and archetype rule.
    // Drop one renderer rule as a negative control for exact membership.
    const before = ASSERTION_NAMES.filter((name) => ['validity', 'renderer', 'archetype'].includes(ASSERTION_KIND[name]));
    const direct = ASSERTION_NAMES.filter((name) => kindRunsUnder(ASSERTION_KIND[name], 'rig-play'));
    const membershipDiff = (a: readonly string[], b: readonly string[]): string[] => [
      ...a.filter((name) => !b.includes(name)).map((name) => `only before: ${name}`),
      ...b.filter((name) => !a.includes(name)).map((name) => `only after: ${name}`),
    ];
    const dropped = ASSERTION_NAMES.filter((name) => ASSERTION_KIND[name] === 'renderer').slice(-1)[0] ?? '(no renderer rule)';
    const planted = membershipDiff(before, direct.filter((name) => name !== dropped));
    say(
      'CLI112_RIG_PLAY_RUNS_EXACTLY_THE_RULES_THE_FORMER_PROFILE_RAN',
      before.length === ASSERTION_NAMES.length && membershipDiff(before, direct).length === 0 &&
        planted.length === 1 && planted[0] === `only before: ${dropped}`,
      `before ${before.length} rules, rig-play ${direct.length}; planted: ${planted.join('; ')}`,
      'removing a spelling does not retire an assertion or weaken the replacement profile',
    );
    const resolvedOut = join(dirs.dir, 'cli113-out');
    const greenBuild = runCli(['build', '--rig', dirs.rigPath, '--motion', motionPath, '--images', dirs.dir, '--out', resolvedOut]);
    const readOut = (file: string): string => existsSync(join(resolvedOut, file)) ? readFileSync(join(resolvedOut, file), 'utf8') : '';
    const faults: string[] = [];
    for (const profile of [former, 'nonesuch']) {
      for (const supplier of ['validate', 'the model side']) {
        let refusal = '';
        try {
          if (supplier === 'validate') validateOverSpine({ skeletonText: readOut('skeleton.json'), atlasText: readOut('skeleton.atlas'), atlasDir: resolvedOut, modelText: readOut('skeleton.model.json'), profile: profile as AssertionProfile });
          else validateModel({ modelText: readOut('skeleton.model.json'), atlasDir: resolvedOut, profile: profile as AssertionProfile });
        } catch (err) { refusal = (err as Error).message; }
        const expected = `${supplier}: profile ${JSON.stringify(profile)} is not a profile; the profiles are "spine" and "rig-play"`;
        if (refusal !== expected) faults.push(`${supplier} under ${profile}: ${JSON.stringify(refusal)}`);
      }
    }
    say(
      'CLI113_REMOVED_AND_UNKNOWN_PROFILES_ARE_REFUSED_BY_BOTH_SUPPLIERS',
      greenBuild.status === 0 && faults.length === 0,
      `control build exit ${String(greenBuild.status)}; ${faults.length ? faults.join('; ') : 'both suppliers refuse both names by name'}`,
      'a caller past the CLI must not bypass profile validation and silently get the validity rules alone',
    );
  }

  // --- issues #275 and #277: what the MESH line actually says ---------------
  //
  // 🚨 A subprocess, because the line is printed by `cli.ts` and by nothing else,
  // and both defects were in the SENTENCE rather than in the numbers. A control
  // that imported `compile` and read `result.meshes` would have gone on passing
  // while the report said `(budget 80)` to a rig that declared 64 and never
  // mentioned the hole it had measured.
  {
    /** A donut: art whose traced outline encloses transparent pixels. */
    const donut = (x: number, y: number): boolean => {
      const d = Math.hypot(x + 0.5 - 48, y + 0.5 - 48);
      return d <= 40 && d >= 16;
    };
    const meshLine = (build: ContourBuild): string =>
      runCli([
        'build',
        '--rig',
        build.opts.rigPath,
        '--motion',
        build.opts.motionPath,
        '--images',
        build.opts.imagesDir ?? build.dir,
        '--out',
        build.opts.outDir,
      ])
        .stdout.split('\n')
        .find((row) => row.startsWith('  MESH')) ?? '';

    // 41 rather than 80, so a hardcoded literal and the declared budget cannot
    // agree by accident — which is exactly how the old line went unnoticed on
    // every rig that happened to budget 80.
    const declared = meshLine(
      buildContourRig(CONTOUR_ATTACHMENT, {
        art: donut,
        width: 96,
        height: 96,
        invariants: { meshSlots: 1, meshTriangles: 41 },
      }),
    );
    const holeFigure = /enclosing (\d+)px of hole/.exec(declared);
    say(
      'CLI08_THE_MESH_LINE_PRINTS_THE_RIGS_BUDGET_AND_THE_HOLE_IT_MEASURED',
      declared.includes('(budget 41)') && !declared.includes('(budget 80)') && Number(holeFigure?.[1]) > 0,
      declared === '' ? 'the build printed no MESH line at all' : declared.trim(),
      'issue #275: `(budget 80)` was a literal, and under the default `--profile spine` A13 is PROF, so the printed ' +
        'number is the only budget figure in the output; and `holePixels` was measured and never printed, which ' +
        'left an unintentional hole — a gap in the art, a stroke that failed to join — invisible in the loop',
    );

    const undeclared = meshLine(
      buildContourRig(fanMeshAttachment(FAN_ART_R, FAN_SIZE), {
        art: discArt(FAN_ART_R, FAN_SIZE),
        width: FAN_SIZE,
        height: FAN_SIZE,
        invariants: null,
      }),
    );
    say(
      'CLI09_AN_AUTHORED_MESH_WITH_NO_BUDGET_SAYS_SO_AND_STILL_REPORTS_ITS_COVERAGE',
      undeclared.includes('(no budget declared)') &&
        undeclared.includes('authored') &&
        /covers 9\d\.\d\d% of the art/.test(undeclared),
      undeclared === '' ? 'the build printed no MESH line at all' : undeclared.trim(),
      'the same distinction A13 SKIPs on — an undeclared budget is unmeasured and not a wall — and issue #277\'s ' +
        'octagon rim, which used to print counts and nothing else',
    );
  }

  // --- issue #328: the help and the parser are one statement about a flag ----
  //
  // ⭐ Both cases below DERIVE their flag lists from what `rigc <command> --help`
  // prints, and neither names a flag. That is the whole point of them: the defect
  // was a hand-kept list that had drifted out from under three documents. In
  // `cli.ts`, `--all-bones` was in `bonedist`'s usage line, in the shared flag
  // table with no `<value>` column, and — worse — in the hint `src/bonedist.ts`
  // prints under a truncated bone table (`--all-bones for every row`). It was not
  // in `BOOLEAN_FLAGS`, so the parser took the value branch and the caller who
  // followed rigc's own hint got `rigc: --all-bones needs a value`, an error
  // whose text points nowhere near the cause. A control spelling `--all-bones`
  // would have had to be REMEMBERED when the next switch was added; these two
  // read the same column the reader does, so the next one is covered on arrival.
  //
  // 🚨 They are a pair and neither is sufficient. CLI10 alone is satisfied by
  // deleting the value branch — by inferring "a switch is a flag whose next
  // argument starts with --", which is exactly what the comment over
  // `BOOLEAN_FLAGS` refuses because it turns the real typo `--out --json r.json`
  // into a silent switch plus a stray positional. CLI11 is that refusal's
  // positive control: a flag the help spells WITH a value must still be refused
  // when it is given none.
  {
    /**
     * Command names as the tool itself lists them, from the `usage:` block of a bare invocation — less the ones
     * whose `--help` is another program's page (`delegate`, issue #1457), which have no flag table of rigc's to read.
     */
    const commands = [...new Set([...runCli([]).stderr.matchAll(/^ {2}rigc ([a-z][a-z-]*) /gm)].map((m) => m[1]))].filter(
      (name) => COMMANDS.find((doc) => doc.name === name)?.delegate === undefined,
    );

    /**
     * One command's flag table, split into the switches and the value-takers.
     *
     * The table is `  --flag <value>` then two-or-more spaces then the meaning,
     * so a row whose first column is a lone `--flag` is the tool stating, to the
     * reader, that this flag takes nothing.
     */
    const flagTable = (command: string): { bare: string[]; valued: string[] } => {
      const { stdout } = runCli([command, '--help']);
      const bare: string[] = [];
      const valued: string[] = [];
      for (const line of stdout.split('\n')) {
        const row = /^ {2}(--[a-z][a-z-]*)( \S+)? {2,}\S/.exec(line);
        if (row === null) continue;
        (row[2] === undefined ? bare : valued).push(row[1].slice(2));
      }
      return { bare, valued };
    };

    const tables = new Map(commands.map((command) => [command, flagTable(command)] as const));

    // The parse of the help output is itself derived, so it needs a floor: every
    // command documents `--help` and every command documents at least one
    // value-taker. A regex that matched nothing would otherwise make both cases
    // below vacuously green — which is the failure mode this whole file exists
    // to refuse.
    // ⚠️ "At least one value-taker" held for every command until `guide` (issue #1397), which takes none: its
    // table is `--help` alone. So the floor is the table's own size — every flag the command table documents for
    // the command, plus `--help`, parsed off its page — which still refuses a regex that matched nothing.
    const emptyTables = commands.filter((command) => {
      const table = tables.get(command)!;
      const documented = COMMANDS.find((doc) => doc.name === command)?.flags.length ?? 0;
      return !table.bare.includes('help') || table.bare.length + table.valued.length !== documented + 1;
    });

    /** Every switch any command documents, and the first command that documents each. */
    const switches = new Map<string, string>();
    for (const [command, { bare }] of tables) for (const flag of bare) if (!switches.has(flag)) switches.set(flag, command);

    const refusedBare = [...switches]
      .filter(([flag, command]) => runCli([command, `--${flag}`]).stderr.includes(`--${flag} needs a value`))
      .map(([flag, command]) => `rigc ${command} --${flag}`);
    say(
      'CLI10_A_FLAG_THE_HELP_SPELLS_BARE_IS_ACCEPTED_BARE',
      commands.length > 0 && emptyTables.length === 0 && switches.size > 0 && refusedBare.length === 0,
      emptyTables.length > 0
        ? `the flag table of ${emptyTables.join(', ')} did not parse — this case cannot conclude anything`
        : `${switches.size} switch(es) documented across ${commands.length} commands ` +
            `(${[...switches.keys()].join(', ')}); ${refusedBare.length} refused bare` +
            (refusedBare.length > 0 ? `: ${refusedBare.join('; ')}` : ''),
      'issue #328: `--all-bones` was printed bare by two commands, by the shared flag table and by bonedist\'s own ' +
        'report hint, and refused bare by the parser — the working spelling, `--all-bones=1`, was documented nowhere',
    );

    // The other direction, over one value-taker per command rather than all of
    // them: the flags are shared, the parser is not per-command, and a value
    // branch that survives for `--rig` survives for every one of them.
    const swallowed = commands
      .map((command) => [command, tables.get(command)!.valued[0]] as const)
      .filter(([, flag]) => flag !== undefined)
      .filter(([command, flag]) => !runCli([command, `--${flag}`]).stderr.includes(`--${flag} needs a value`))
      .map(([command, flag]) => `rigc ${command} --${flag}`);
    say(
      'CLI11_A_FLAG_THE_HELP_SPELLS_WITH_A_VALUE_IS_STILL_REFUSED_WITHOUT_ONE',
      commands.length > 0 && emptyTables.length === 0 && swallowed.length === 0,
      emptyTables.length > 0
        ? `the flag table of ${emptyTables.join(', ')} did not parse — this case cannot conclude anything`
        : `${commands.length - swallowed.length} of ${commands.length} commands refused their first value-taker ` +
            `with no value` + (swallowed.length > 0 ? `; swallowed: ${swallowed.join('; ')}` : ''),
      'the positive control for CLI10: the cheap way to pass that one is to infer switches from "the next argument ' +
        'starts with --", which turns the real typo `--out --json report.json` into a silent switch and a stray ' +
        'positional — a report about a file the caller did not name',
    );
  }

  // --- CLI12: the scale key's own area factor, and the key that has none ----
  //
  // `explain` already printed this reading for the OTHER spelling of squash and
  // stretch: a `transform: affine` deform key reports `area x1.020800`, which is
  // exactly its own 0.88 x 1.16. The `scale` timeline got nothing — so the
  // author who reached for the advanced spelling was told whether the volume
  // held and the author who reached for the cheap one was not, while
  // `docs/MOTION.md` §7 points a first candidate at the cheap one on purpose
  // (issue #377).
  //
  // 🔒 Read through the SUBPROCESS, because the report is the product.
  //
  // ⚠️ `scaleProduct`'s "both axes or nothing" branch is NOT exercised here, and
  // saying so is the point. It was written for a key that moves one axis, on the
  // assumption that Spine's writer omits a value of 1 — measured, and rigc's
  // emitter does not: a `v: [2, 1]` key comes back as `x=2 y=1`. So the branch is
  // type narrowing over an `unknown`, not a reachable case, and a clause
  // asserting it would have been a control over something this tool cannot
  // produce. The figure moving between two keys is what is checked instead.
  {
    const scaleMotion = {
      ...CONTOUR_MOTION,
      animations: {
        squash: {
          duration: 1,
          tracks: [
            {
              bone: 'blob',
              property: 'scale',
              // 0.8 x 1.25 is EXACTLY 1 — the volume kept — and 1.6 x 0.5 is
              // 0.8, which is not. Two keys on one track, so the reader sees
              // the figure move rather than one number that might be a constant.
              keys: [
                { t: 0, v: [0.8, 1.25] },
                { t: 1, v: [1.6, 0.5] },
              ],
            },
          ],
        },
      },
    };
    let printed: string[] = [];
    let ran = false;
    try {
      const build = buildContourRig(CONTOUR_ATTACHMENT, { motion: scaleMotion });
      const out = runCli(['explain', '--rig', build.opts.rigPath, '--motion', build.opts.motionPath, '--out', build.opts.outDir, '--images', build.dir]);
      ran = out.status === 0;
      printed = out.stdout.split('\n').filter((l) => /x=|x·y=|area factor/.test(l));
    } catch (err) {
      ran = false;
      printed = [`(refused: ${(err as Error).message})`];
    }
    // 0.8 x 1.25 is exactly 1, which is the volume KEPT — and 1.6 x 0.5 is 0.8,
    // which is not. Both stated, because a reader has to see the figure move.
    const kept = printed.some((l) => /x=0\.8 y=1\.25/.test(l) && /x·y=1\.0000/.test(l));
    const lost = printed.some((l) => /x=1\.6 y=0\.5/.test(l) && /x·y=0\.8000/.test(l));
    const caveat = printed.some((l) => /never a rule/.test(l));
    say(
      'CLI12_A_SCALE_KEY_REPORTS_ITS_OWN_AREA_FACTOR_BESIDE_THE_CAVEAT_THAT_IT_IS_NOT_A_RULE',
      ran && kept && lost && caveat,
      ran
        ? `0.8x1.25 ${kept ? 'reads x·y=1.0000' : 'did NOT read 1.0000'}; 1.6x0.5 ${lost ? 'reads x·y=0.8000' : 'did NOT read 0.8000'}; ` +
          `the caveat line is ${caveat ? 'present' : 'MISSING'}`
        : `explain did not run on the probe, so nothing here concluded — ${(printed[0] ?? '(no reason captured)').slice(0, 400)}`,
      'the volume an animator asks about is a product, and rigc printed it for one spelling of squash and stretch ' +
        'and not for the other — the one the guide recommends first. It is a READING and can never be a gate: a ' +
        'shadow, a zoom and a cartoon squash all change area on purpose',
    );
  }

  // --- CLI13: the two build modes write one skeleton ------------------------
  //
  // 🚨 **Nothing in this tree compared the two build modes**, and the hole is
  // older than the card that exposed it. `A18_DETERMINISTIC_EMIT` re-compiles
  // with the SAME options and compares byte for byte, which is a statement about
  // one mode run twice; `--copy-images` is a second set of options, and no
  // assertion has ever put the two side by side.
  //
  // ⭐ It was found the way holes like this are found — by somebody measuring
  // through the hole and reporting a defect that was not there. A build made
  // with `--copy-images` was observed carrying no attachment names while the
  // default build carried all four, which would have meant the flag reached the
  // skin table. It does not: `copyImages` has exactly one consumer in `src/`
  // (`skeletonImagesPath`), `cli.ts` compiles once and writes
  // `result.skeletonText` unchanged in both modes, and the flag's only other
  // effect rewrites the ATLAS text after the gate (`src/emit.ts`). The reading
  // was an artifact of measuring a tree while a plant was applied to it.
  //
  // ⇒ The claim is therefore not "the flag is safe for skins", it is the whole
  // invariant, stated once where both halves are visible: **`--copy-images`
  // moves `skeleton.images` and nothing else.** A control scoped to the naming
  // would have gone green on a flag that broke something else in the skeleton,
  // which is how this hole survived the first time.
  {
    /**
     * Each skin's entry STATES a name of its own. Until issue #796 the names
     * here were the ones rigc composed (`<skin>/marker`); nothing is composed any
     * more, and a stated `name` is now the newest field on the emit — which is
     * the property this rig was chosen for.
     */
    const skinOf = (skin: string, x: number): Record<string, unknown> => ({
      marker: { marker: { name: `${skin}-marker`, image: 'marker.png', x } },
    });
    /**
     * The non-default skins, named once so the expected names are DERIVED from
     * the fixture rather than counted by hand. `default` holds `block` only
     * (#567), so it is deliberately not in here — a count would have been one
     * literal to retune when that rule changed, and it was.
     */
    const contestingSkins = { zulu: 1, mike: 2, alpha: 3 };
    const dirs = writeProbeRig({
      skins: {
        // ⚠️ The default skin holds `block` only. It filled `marker` beside the
        // three until issue #567, which refuses a placeholder the default skin
        // shares with a named skin — so the fixture follows the refusal's own
        // remedy rather than asserting a shape the editor cannot hold.
        default: { block: { block: { image: 'block.png' } } },
        ...Object.fromEntries(Object.entries(contestingSkins).map(([name, x]) => [name, skinOf(name, x)])),
      },
    });
    const motionPath = join(dirs.dir, 'probe.motion.json');
    writeFileSync(motionPath, `${JSON.stringify(STATIC_MOTION, null, 2)}\n`);
    const buildInto = (out: string, extra: string[]): { status: number | null; stdout: string; stderr: string } =>
      runCli(['build', '--rig', dirs.rigPath, '--motion', motionPath, '--images', dirs.dir, '--out', out, ...extra]);
    const plainDir = join(dirs.dir, 'plain');
    const copiedDir = join(dirs.dir, 'copied');
    const plain = buildInto(plainDir, []);
    const copied = buildInto(copiedDir, ['--copy-images']);
    const read = (dir: string): Record<string, unknown> | null => {
      const path = join(dir, 'skeleton.json');
      return existsSync(path) ? (JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>) : null;
    };
    const a = read(plainDir);
    const b = read(copiedDir);
    /** Every field but the one the flag is FOR, so "identical" is a real claim. */
    const withoutImages = (skeleton: Record<string, unknown> | null): string => {
      if (skeleton === null) return '(no skeleton written)';
      const header = { ...(skeleton.skeleton as Record<string, unknown>) };
      delete header.images;
      return JSON.stringify({ ...skeleton, skeleton: header });
    };
    const imagesOf = (skeleton: Record<string, unknown> | null): unknown =>
      skeleton === null ? null : (skeleton.skeleton as Record<string, unknown>).images;
    /** The stated names the four-skin rig must carry, in BOTH builds. */
    const namesIn = (skeleton: Record<string, unknown> | null): string[] => {
      if (skeleton === null) return [];
      const skins = skeleton.skins as Array<{ attachments: Record<string, Record<string, { name?: string }>> }>;
      return skins
        .flatMap((skin) => Object.values(skin.attachments).flatMap((table) => Object.values(table)))
        .map((att) => att.name)
        .filter((name): name is string => name !== undefined)
        .sort();
    };
    const sameBody = a !== null && b !== null && withoutImages(a) === withoutImages(b);
    const movedImages = imagesOf(a) !== imagesOf(b);
    const names = namesIn(a);
    const wantNames = Object.keys(contestingSkins)
      .map((skin) => `${skin}-marker`)
      .sort();
    say(
      'CLI13_COPY_IMAGES_MOVES_SKELETON_IMAGES_AND_NOTHING_ELSE_IN_THE_SKELETON',
      plain.status === 0 &&
        copied.status === 0 &&
        sameBody &&
        movedImages &&
        JSON.stringify(names) === JSON.stringify(wantNames) &&
        JSON.stringify(names) === JSON.stringify(namesIn(b)),
      plain.status !== 0 || copied.status !== 0
        ? `a build refused: no-flag exit=${String(plain.status)}, --copy-images exit=${String(copied.status)} — ` +
          `${(copied.stderr || plain.stderr).trim().split('\n').pop() ?? ''}`
        : `both builds green; skeleton.images ${JSON.stringify(imagesOf(a))} -> ${JSON.stringify(imagesOf(b))} ` +
          `(${movedImages ? 'moved, as the flag is for' : 'DID NOT MOVE, so this case is vacuous'}), and every ` +
          `other byte ${sameBody ? 'identical' : 'DIFFERS'}; the stated attachment names are [${names.join(', ')}] ` +
          `in both, against [${wantNames.join(', ')}] derived from the fixture's non-default skins`,
      'the second clause is what stops it being vacuous — a flag that moved nothing at all would satisfy "the ' +
        'skeletons agree" without doing its job. The four-skin rig is deliberate: the fields most recently added ' +
        'to the emit are the ones least likely to be reached by every path that writes it. ⚠️ The expected names ' +
        'are derived from the skin table rather than counted: this case said `4` until #567 stopped the DEFAULT ' +
        "skin filling `marker`, and a count cannot tell \"the flag dropped a name\" from \"the emitter's rule moved\". " +
        'Since #796 the names are the spec\'s own rather than composed ones, so the emitter has no rule of its own ' +
        'about them left to move',
    );
  }
}

export { buildControls };
