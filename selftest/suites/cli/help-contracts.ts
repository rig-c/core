import { ROOT } from '../../support/root.ts';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { probeDetail } from '../../support/report.ts';
import { runCli } from '../../support/run-cli.ts';
import { raisedBy } from '../../support/plant-faults.ts';
import { corpusExports } from '../../support/corpus-exports.ts';
import { INGEST_CORPUS_ROOT } from '../../support/corpus-root.ts';

function helpContractControls(say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  // --- CLI71-CLI73: what earns a per-command flag override ------------------
  //
  // `cli.ts` keeps one meaning per flag name and a table of per-command
  // exceptions to it. The comment over that table said *"Three flags earn it"*
  // while nine flag names carried one (issue #605) — a count in a comment, which
  // nothing reads and nothing compares, so it was wrong by six and had been for
  // long enough that nobody could say when.
  //
  // ⭐ The repair is not a re-count. A count is the wrong thing for that sentence
  // to carry: it tells an author how many exceptions exist and not whether the
  // one they are about to add is allowed. So the sentence states the CRITERION,
  // and these cases hold it — which is only possible because half of it turned
  // out to be mechanical.
  //
  // 🔒 **The mechanical half is the one that bites.** A flag only one command
  // takes has nothing to differ FROM, so an override for it is the second table
  // the comment forbids, with its wording in the wrong file. And an override
  // whose printed row is the row every other taker prints bought nothing at all.
  // Both are read off `--help` — what a reader actually sees — rather than off
  // the strings in the source, so a wording that stops reaching the page fails
  // here even while the table still carries it.
  {
    // The command table and its interface are `src/cli/shared.ts`'s since issue #1052, where every entry reads them.
    const source = readFileSync(join(ROOT, 'src', 'cli', 'shared.ts'), 'utf8');

    /** The text between one bracket and the one that closes it, brackets excluded. */
    const balanced = (text: string, from: number, open: string, close: string): string => {
      let depth = 0;
      for (let i = from; i < text.length; i++) {
        if (text[i] === open) depth++;
        else if (text[i] === close && --depth === 0) return text.slice(from + 1, i);
      }
      return '';
    };
    /** The top-level `{…}` members of a `[…]` region, in order. */
    const objectsOf = (region: string): string[] => {
      const out: string[] = [];
      let depth = 0;
      let opened = -1;
      for (let i = 0; i < region.length; i++) {
        const c = region[i];
        if (c === '{' || c === '[') {
          if (depth === 0 && c === '{') opened = i;
          depth++;
        } else if ((c === '}' || c === ']') && --depth === 0 && c === '}') out.push(region.slice(opened, i + 1));
      }
      return out;
    };
    /** The quoted entries of `<field>: [ … ]`. */
    const listField = (body: string, field: string): string[] => {
      const at = body.indexOf(`${field}: [`);
      return at < 0 ? [] : [...balanced(body, body.indexOf('[', at), '[', ']').matchAll(/'([^']+)'/g)].map((m) => m[1]);
    };
    /** The top-level keys of `<field>: { … }`. */
    const keyField = (body: string, field: string): string[] => {
      const at = body.indexOf(`${field}: {`);
      if (at < 0) return [];
      const inner = balanced(body, body.indexOf('{', at), '{', '}');
      const parts: string[] = [];
      let depth = 0;
      let from = 0;
      for (let i = 0; i < inner.length; i++) {
        if (inner[i] === '{' || inner[i] === '[') depth++;
        else if (inner[i] === '}' || inner[i] === ']') depth--;
        else if (inner[i] === ',' && depth === 0) {
          parts.push(inner.slice(from, i));
          from = i + 1;
        }
      }
      parts.push(inner.slice(from));
      return parts.map((part) => /^\s*'?([A-Za-z-]+)'?\s*:/.exec(part)?.[1] ?? '').filter((key) => key !== '');
    };

    const declaration = source.indexOf('const COMMANDS: CommandDoc[] = [');
    const table =
      declaration < 0 ? [] : objectsOf(balanced(source, source.indexOf('[', source.indexOf('= [', declaration)), '[', ']'));
    const commands = table.map((body) => ({
      name: /name: '([^']+)'/.exec(body)?.[1] ?? '',
      flags: listField(body, 'flags'),
      overrides: keyField(body, 'overrides'),
    }));

    /** Every command that documents a flag, from the tables the source carries. */
    const takers = new Map<string, string[]>();
    for (const command of commands) {
      for (const flag of command.flags) takers.set(flag, [...(takers.get(flag) ?? []), command.name]);
    }

    /**
     * One command's help, as `flag -> "<value>|<meaning>"`.
     *
     * The row is `  --flag <value>` then a column gap then the meaning — CLI10's
     * parse, kept to the same shape. The gap itself is normalised away because
     * the column each command aligns to is its own longest flag, which is a fact
     * about that command's table and not about this flag's wording.
     */
    const helpRows = (command: string): Map<string, string> => {
      const rows = new Map<string, string>();
      for (const line of runCli([command, '--help']).stdout.split('\n')) {
        const row = /^ {2}(--[a-z][a-z-]*)((?: \S+)?) {2,}(\S.*)$/.exec(line.replace(/\s+$/, ''));
        if (row !== null) rows.set(row[1].slice(2), `${row[2].trim()}|${row[3].replace(/\s+/g, ' ')}`);
      }
      return rows;
    };
    const rows = new Map(commands.filter((c) => c.name !== '').map((c) => [c.name, helpRows(c.name)] as const));

    /**
     * The criterion, as a function of the two derived tables, so the plants below
     * can hand it a doctored one. Returns a fault per override that fails it.
     */
    const audit = (
      model: Array<{ name: string; flags: string[]; overrides: string[] }>,
      printed: Map<string, Map<string, string>>,
    ): string[] => {
      const by = new Map<string, string[]>();
      for (const command of model) for (const flag of command.flags) by.set(flag, [...(by.get(flag) ?? []), command.name]);
      const faults: string[] = [];
      for (const command of model) {
        for (const flag of command.overrides) {
          const shared = by.get(flag) ?? [];
          if (shared.length < 2) {
            faults.push(
              `\`${command.name}\` overrides \`--${flag}\`, and ${shared.length === 0 ? 'no command' : `only \`${shared[0]}\``} ` +
                'takes it — a flag one command takes has nothing to differ from, so its wording belongs in ' +
                'FLAG_MEANINGS/FLAG_VALUES rather than in a second table',
            );
            continue;
          }
          const wordings = new Set(shared.map((name) => printed.get(name)?.get(flag) ?? `<${name} prints no row>`));
          if (wordings.size < 2) {
            faults.push(
              `\`${command.name}\` overrides \`--${flag}\`, and all ${shared.length} command(s) that take it ` +
                `(${shared.join(', ')}) print the same row "${[...wordings][0]}" — the override restates the default`,
            );
          }
        }
      }
      return faults;
    };

    const faults = audit(commands, rows);
    const entries = commands.reduce((n, command) => n + command.overrides.length, 0);
    const names = new Set(commands.flatMap((command) => command.overrides));
    const unparsed = commands.flatMap((command) =>
      command.flags.filter((flag) => !rows.get(command.name)?.has(flag)).map((flag) => `${command.name} --${flag}`),
    );

    say(
      'CLI71_EVERY_PER_COMMAND_FLAG_OVERRIDE_NAMES_A_SHARED_FLAG_AND_CHANGES_WHAT_IT_PRINTS',
      faults.length === 0 && commands.length >= 2 && entries >= 2 && names.size >= 2 && unparsed.length === 0,
      commands.length < 2 || entries < 2 || unparsed.length > 0
        ? `the source parse found ${commands.length} command(s) and ${entries} override entry(ies), and ` +
          `${unparsed.length} documented flag(s) had no help row${unparsed.length > 0 ? ` (${unparsed.join(', ')})` : ''} ` +
          '— this case cannot conclude anything'
        : faults.length === 0
          ? `${entries} override entry(ies) over ${names.size} flag name(s) (${[...names].sort().join(', ')}): each ` +
            'names a flag at least two commands take, and each prints a row at least one other taker does not'
          : faults.join('\n          '),
      'issue #605: the comment over this table counted the exceptions instead of saying what earns one, so it told ' +
        'an author a number that was wrong by six and nothing about the question they had. The criterion is the ' +
        'half of that sentence worth keeping, and it is checkable, so it is checked',
    );

    // The positive control. Both halves of the criterion are stated as a bound
    // on something that could be widened by accident, so each is planted by
    // widening it — a fabricated override on a flag nobody shares, and a real
    // one whose printed row is flattened onto its neighbours'.
    const single = commands.find((command) => command.flags.some((flag) => (takers.get(flag) ?? []).length === 1));
    const soleFlag = single?.flags.find((flag) => (takers.get(flag) ?? []).length === 1);
    const shared = commands.find((command) => command.overrides.length > 0);
    const sharedFlag = shared?.overrides[0];
    const flattened = new Map([...rows].map(([name, table]) => [name, new Map(table)] as const));
    if (sharedFlag !== undefined) {
      for (const name of takers.get(sharedFlag) ?? []) flattened.get(name)?.set(sharedFlag, 'one wording|for all of them');
    }
    const plants = [
      ...(single === undefined || soleFlag === undefined
        ? ['no command documents a flag no other command takes, so the first half could not be planted']
        : audit(
            commands.map((command) =>
              command === single ? { ...command, overrides: [...command.overrides, soleFlag] } : command,
            ),
            rows,
          ).some((fault) => fault.includes(`--${soleFlag}`))
          ? []
          : [`an override fabricated on \`--${soleFlag}\`, which only \`${single.name}\` takes, was not faulted`]),
      ...(sharedFlag === undefined
        ? ['no command carries an override, so the second half could not be planted']
        : audit(commands, flattened).some((fault) => fault.includes(`--${sharedFlag}`))
          ? []
          : [`\`--${sharedFlag}\` flattened onto one wording for every taker was not faulted`]),
    ];
    say(
      'CLI72_THE_OVERRIDE_CRITERION_FAULTS_A_FABRICATED_ENTRY_AND_A_FLATTENED_WORDING',
      plants.length === 0,
      plants.length === 0
        ? `\`--${String(soleFlag)}\` is taken by \`${String(single?.name)}\` alone and an override fabricated on it ` +
          `faults; \`--${String(sharedFlag)}\` faults once every command that takes it prints the same row, and ` +
          'neither plant is in the tree'
        : plants.join('\n          '),
      'CLI71 passing means nothing until it has been seen to fail: an audit that returned an empty list whatever it ' +
        'was handed would print the same PASS, and so would one that only ever checked the half the tree happens ' +
        'to satisfy more comfortably',
    );

    // --- CLI73: and the sentence itself --------------------------------------
    //
    // ⚠️ A count and a criterion are not two wordings of one thing: a count
    // answers a question nobody asks of this table, and it is the only half that
    // can go stale. So the check is one-directional on purpose — the comment may
    // say whatever it likes about what earns an entry, and may not put a number
    // in front of the flags.
    //
    // ⛔ The number words are written down, and they are the one literal here
    // that cannot be derived from anything: they are a fact about English rather
    // than a measurement of this tree, and a scan keyed only on digits would have
    // read straight past the word *"Three"* this case exists because of.
    const NUMBER_BEFORE_FLAGS =
      /\b(\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\s+(?:\*\*)?flags?\b/i;
    const shape = source.indexOf('interface CommandDoc {');
    const members = shape < 0 ? '' : balanced(source, source.indexOf('{', shape), '{', '}');
    const upToOverrides = members.slice(0, members.indexOf('overrides?:'));
    const opened = upToOverrides.lastIndexOf('/**');
    const comment = opened < 0 ? '' : upToOverrides.slice(opened);
    const counted = NUMBER_BEFORE_FLAGS.exec(comment);
    const probes = [
      ...(NUMBER_BEFORE_FLAGS.test(`${comment} Three flags earn it.`)
        ? []
        : ['the sentence this case was written against was not caught when planted back into the comment']),
      ...(NUMBER_BEFORE_FLAGS.test(`${comment} Several flags earn it.`)
        ? ['a comment naming no count at all was caught, so the rule reads more than the number']
        : []),
    ];
    say(
      'CLI73_THE_OVERRIDE_COMMENT_SAYS_WHAT_EARNS_AN_ENTRY_AND_DOES_NOT_COUNT_THEM',
      counted === null && comment.length > 200 && probes.length === 0,
      comment.length <= 200
        ? `the doc comment over \`overrides\` was located as ${comment.length} character(s) — this case cannot ` +
          'conclude anything'
        : counted === null && probes.length === 0
          ? `${comment.length} character(s) of comment over \`overrides\`, naming no count of the flags it covers; ` +
            'a planted count is caught and a countless sentence beside it is not'
          : [
              ...(counted === null ? [] : [`the comment states "${counted[0]}", a count of a table nothing compares it to`]),
              ...probes,
            ].join('\n          '),
      'the defect in #605 was not that the number was wrong, it was that a number was there at all: it answers ' +
        '"how many exceptions exist", which no author needs, instead of "may I add this one", which is the ' +
        'question the table raises. CLAUDE.md *The selftest and its fixtures* — a hand-kept figure with no gate ' +
        'under it drifts, and this one drifted by six',
    );
  }

  // --- CLI74-CLI76: the stage belongs to the file, not to the editor --------
  //
  // `--stage`'s help said, in substance, that an editor export carries no
  // `skeleton` box and that the flag is how a caller supplies one (issue #616).
  // Issue #594 measured the corpus and it is false of every file in it: all
  // twelve `examples/*/export/*.json` declare `x`, `y`, `width` and `height`,
  // `ingest` takes `ingestHeader`'s early return on each of them, and `--stage`
  // was used nowhere — by hand or in the `IG` suite.
  //
  // ⭐ The claim that survives is about the FILE and not about the editor: a
  // skeleton JSON need not carry the stage, and when it does not rigc cannot
  // derive one — posing the rig gives the ANIMATED extent, which is a different
  // number from the setup box. An editor export MAY be such a file: a rigc build
  // declaring no stage (issue #578) came back from a Spine 4.3.26 round trip with
  // a header of `hash`, `spine`, `images`, `audio` and no box at all, so the
  // editor preserves an absence rather than inventing a stage (issue #616).
  //
  // 🔒 The two halves fail in opposite directions, which is why one case holds
  // both. Refusing the pairing alone is satisfied by DELETING the sentence, and
  // the deletion takes the underivability with it — the one thing a caller who
  // really has no stage has to be told. Requiring the clause alone is satisfied
  // by the retired text, which already carried it. What separates the two is the
  // hedge: *an editor export MAY carry none* is the measured claim and *an editor
  // export carries none* is the retired one, the same words but one.
  //
  // ⚠️ Read off `--help` rather than off `FLAG_MEANINGS`, for CLI71's reason: a
  // wording that stops reaching the page fails here while the source still
  // carries it.
  {
    const surfaces = [
      { where: 'rigc --help', text: runCli(['--help']).stdout },
      { where: 'rigc ingest --help', text: runCli(['ingest', '--help']).stdout },
    ];

    /** The meaning column of the `--stage` row, as `rigc ingest --help` prints it. */
    const stageRow =
      surfaces[1].text
        .split('\n')
        .map((line) => /^ {2}--stage(?: \S+)? {2,}(\S.*)$/.exec(line.replace(/\s+$/, ''))?.[1] ?? '')
        .find((meaning) => meaning !== '') ?? '';

    // A clause, because the pairing is a claim made in one breath: a hedge three
    // sentences away does not make *an editor export carries none* any less of an
    // assertion, and splitting on the punctuation the help wraps its clauses in
    // is what stops one rescuing the other.
    const clausesOf = (text: string): string[] =>
      text
        .replace(/\s+/g, ' ')
        .split(/(?<=[.;:!?])\s+|\s+—\s+|\s*[()]\s*/)
        .map((clause) => clause.trim())
        .filter((clause) => clause !== '');
    const EXPORT = /\bexports?\b/i;
    const ABSENCE = /\bcarr(?:y|ies)\s+(?:none|no\b)|\bno\s+stage\b|\bnever\s+(?:does|carries|has)\b/i;
    const HEDGE = /\bmay\b|\bmight\b|\bcan\b|\bneed not\b/i;
    const pairings = (read: ReadonlyArray<{ where: string; text: string }>): string[] =>
      read.flatMap(({ where, text }) =>
        clausesOf(text)
          .filter((clause) => EXPORT.test(clause) && ABSENCE.test(clause) && !HEDGE.test(clause))
          .map((clause) => `${where} tells a caller an editor export has no stage, unhedged: "${clause}"`),
      );

    // ⛔ Written down, and the one thing here not derived from the tree: they are
    // what a caller who really has no stage needs the row to say, and a scan for
    // the flag's own name would read straight past a row that had stopped saying
    // any of it.
    const REQUIRED: ReadonlyArray<{ what: string; test: RegExp }> = [
      { what: 'that rigc cannot derive a stage', test: /\bcannot be derived\b|\bnot derivable\b|\bnever derived\b/i },
      { what: 'what posing gives instead', test: /\banimated\b/i },
      { what: 'which file the flag is for', test: /\bdeclares none\b|\bcarries none\b|\bhas none\b/i },
    ];

    const stageProbes = [
      ...(stageRow === ''
        ? ['`rigc ingest --help` printed no `--stage` row — this case cannot conclude anything']
        : REQUIRED.filter(({ test }) => !test.test(stageRow)).map(({ what }) => `the --stage row does not say ${what}`)),
      ...pairings(surfaces),
    ];
    const stageHeld = stageProbes.length === 0;
    say(
      'CLI74_THE_STAGE_HELP_SAYS_A_SKELETON_MAY_LACK_A_STAGE_AND_NOT_THAT_AN_EDITOR_EXPORT_DOES',
      stageHeld,
      probeDetail(
        stageHeld,
        stageProbes,
        `the --stage row (${stageRow.length} characters) says all ${REQUIRED.length} of: ` +
          `${REQUIRED.map(({ what }) => what).join(', ')}; and across ${surfaces.length} help surface(s) ` +
          `(${surfaces.map(({ where }) => where).join(', ')}, ` +
          `${surfaces.reduce((n, surface) => n + clausesOf(surface.text).length, 0)} clause(s) read) not one pairs ` +
          'an editor export with an absent stage without hedging it',
        (count) => `${count} thing(s) the --stage help says or fails to say:`,
      ),
      'issue #616: the row said an editor export carries no stage and the flag is how you supply one, which #594 ' +
        'measured false of all twelve exports in the corpus — they declare the box and `ingest` reads it straight ' +
        'through. The true sentence is narrower and it is about the file: a skeleton JSON need not carry a stage, ' +
        'and when it does not there is nothing to derive one from. ⚠️ Both halves, because either alone is ' +
        'satisfied by the defect pointed the other way — a deleted sentence carries no false pairing, and the ' +
        'retired sentence carried every required clause',
    );

    // The positive control. Three plants, and the third is the one that decides
    // whether this rule reads an assertion or a word: the measured claim is the
    // retired sentence with `MAY` in it, so a rule that faulted it would be
    // faulting `export` and reporting it as a judgement about stages.
    const RETIRED_ROW = 'An editor export carries none and rigc refuses a compile without one';
    const RETIRED_OVERVIEW = 'setup stage (--stage; an export carries none) and how the spec reaches the art';
    const HEDGED = 'An editor export MAY carry none, and every one measured here carries a box';
    const struck = stageRow.replace(new RegExp(REQUIRED[0].test.source, 'i'), 'is derived from the art');

    // 🔒 Both marks, because a plant is made into a surface that can carry a
    // fault of its OWN: the overview plant goes into the real `rigc --help`, so a
    // pairing already standing there would satisfy the row that reports this
    // plant going unnoticed. The baseline is the same surface under the same
    // label, which is what makes the subtraction exact — nothing here moves a
    // clause, it only adds one (issue #506).
    const planted = (text: string): string[] => pairings([{ where: 'plant', text }]);
    const rowStanding = planted(stageRow);
    const overviewStanding = planted(surfaces[0].text);
    const stagePlants = [
      ...(raisedBy(planted(`${stageRow} ${RETIRED_ROW}.`), { was: rowStanding, at: 'plant' }).length > 0
        ? []
        : ['the retired sentence planted back into the --stage row was not faulted']),
      ...(raisedBy(planted(`${surfaces[0].text}\n${RETIRED_OVERVIEW}`), { was: overviewStanding, at: 'plant' }).length > 0
        ? []
        : ['the retired parenthetical planted back into `rigc --help`\'s ingest paragraph was not faulted']),
      ...(raisedBy(planted(`${stageRow} ${HEDGED}.`), { was: rowStanding, at: 'plant' }).length === 0
        ? []
        : [
            'the hedged sentence — the claim the corpus supports — was faulted too, so this rule reads the word ' +
              '"export" rather than what the clause asserts about one',
          ]),
      ...(struck === stageRow
        ? ['the underivability clause could not be struck from the row, so the required half was never planted']
        : REQUIRED.some(({ test }) => !test.test(struck))
          ? []
          : ['the row with its underivability clause struck still satisfied every required clause']),
    ];
    const plantsHeld = stagePlants.length === 0;
    say(
      'CLI75_THE_STAGE_HELP_RULE_FAULTS_THE_RETIRED_SENTENCE_AND_LEAVES_THE_HEDGED_ONE_ALONE',
      plantsHeld,
      probeDetail(
        plantsHeld,
        stagePlants,
        'the retired row sentence and the retired overview parenthetical are each faulted where they used to ' +
          'stand, the same sentence hedged with "MAY" is not, and the row with its underivability clause struck ' +
          `fails ${REQUIRED.filter(({ test }) => !test.test(struck)).length} of ${REQUIRED.length} required ` +
          'clause(s); none of the four plants is in the tree',
      ),
      'CLI74 passing means nothing until it has been seen to fail, and a one-sided plant would not have been ' +
        'enough here: a rule that faulted every mention of an editor export would fault the corrected sentence ' +
        'too and print the same PASS on a tree that had simply stopped talking about exports',
    );

    // --- CLI76: the measurement the sentence rests on -------------------------
    //
    // ⚠️ Fetched, not tracked — an absent `examples/` is a HOLE here and never a
    // pass, the way `IG11` and `IG16` report one.
    //
    // 🔒 Not a second ingest run. `IG16` already ingests every export in this
    // corpus and gates `blockers.length === 0`, which covers a `NO_STAGE` blocker
    // without naming it; what was missing is the fact underneath, said out loud
    // where the sentence lives. So this reads the twelve headers and nothing
    // else, and it is what stops CLI74 being a rule about vocabulary: the day an
    // export in this corpus stops declaring a box, the help's hedged sentence
    // stops being a hedge and this goes red, rather than CLI74 staying green on a
    // word list.
    const stageCorpus = corpusExports();
    if (stageCorpus.length === 0) {
      console.log(`  SKIP  CLI76 did not run: no editor export under ${INGEST_CORPUS_ROOT}.`);
      console.log('          run `bun run fetch-examples` and re-run this suite.');
      console.log(
        '          ⚠️ This is a HOLE in this run, not a pass — the sentence CLI74 holds was measured against a ' +
          'word list and against no editor export at all.',
      );
    } else {
      const STAGE_FIELDS = ['x', 'y', 'width', 'height'] as const;
      const corpusProbes: string[] = [];
      for (const entry of stageCorpus) {
        const head = ((JSON.parse(readFileSync(entry.path, 'utf8')) as Record<string, unknown>).skeleton ?? {}) as Record<
          string,
          unknown
        >;
        const missing = STAGE_FIELDS.filter((field) => typeof head[field] !== 'number');
        if (missing.length > 0) corpusProbes.push(`${entry.label} declares no ${missing.join('/')}`);
      }
      const corpusHeld = corpusProbes.length === 0;
      say(
        'CLI76_EVERY_EDITOR_EXPORT_IN_THE_CORPUS_DECLARES_THE_STAGE_THE_HELP_ONCE_SAID_IT_LACKS',
        corpusHeld,
        probeDetail(
          corpusHeld,
          corpusProbes,
          `${stageCorpus.length} editor export(s) under ${INGEST_CORPUS_ROOT}, and every one declares all ` +
            `${STAGE_FIELDS.length} of skeleton.${STAGE_FIELDS.join('/')} — so \`ingest\` takes the early return ` +
            'on each, no NO_STAGE finding can arise, and --stage is needed by none of them',
          (count) => `${count} export(s) carry no stage, which the --stage help may now say of them:`,
        ),
        'the measurement issue #594 made, and issue #616 is the last place it had not reached. It is the fact the ' +
          'help sentence is about, kept beside the sentence: `IG16` is the run that ingests these twelve and gates ' +
          'no blocker, and this names why a NO_STAGE blocker is not among them without ingesting anything twice',
      );
    }
  }
}

export { helpContractControls };
