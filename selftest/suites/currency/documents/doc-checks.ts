import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { roundTripOnlyCodes } from '../../../../src/assertions/emitted/index.ts';
import { MODEL_SIDE_CODES, MOVED_ASSERTIONS } from '../../../../src/assertions/model/index.ts';
import { CURRENCY_HEADER_LINES, literalPattern } from '../../../support/doc-text.ts';
import { floorProbes } from '../../../support/floor-probes.ts';
import { raisedBy } from '../../../support/plant-faults.ts';
import { probeDetail } from '../../../support/report.ts';
import { runCli } from '../../../support/run-cli.ts';
import { type CurrencyContext } from '../context.ts';
import { CURRENCY_DOCTRINE, DATED_RECORD_LEAD, DATED_RECORD_MARKER, readCurrencyDoc, type CurrencyDoc } from '../readers.ts';
import {
  CURRENCY_EXPORTED_SYMBOLS,
  CURRENCY_RED_FIRST,
  emptyScan,
  mergeScan,
  scanAssertionTallies,
  scanGateVersion,
  scanNamedThings,
  scanWorkedCases,
} from './scanners.ts';

export function runCurrencyDocChecks({ say, root, packageName, allowlist, unreadable, shipsToo, docs, truth }: CurrencyContext): {
  marked: CurrencyDoc[];
  probeFaults: string[];
} {
  const scan = emptyScan();
  for (const doc of docs) {
    mergeScan(scan, scanAssertionTallies(doc, truth));
    mergeScan(scan, scanGateVersion(doc, truth));
    mergeScan(scan, scanWorkedCases(doc, truth, root));
    mergeScan(scan, scanNamedThings(doc, shipsToo, packageName));
  }
  const sitesOf = (limb: string): number => scan.sites.get(limb) ?? 0;
  const tallySites = [...scan.sites].filter(([limb]) => limb.startsWith('tally:'));

  // --- CUR01: the derivation floor ------------------------------------------
  // PKG01's argument, one class over. Every step here can come back empty — a
  // `files` array read as absent, a landing scan that resolves nothing, a form
  // that no longer matches its own phrasing, a gallery with no motion specs, a
  // GATE.md header that moved — and each of those makes a case below pass while
  // reading nothing.
  const markedWithoutDate = docs.filter((doc) => doc.dated && doc.headerDate === null);
  const markedReadme = docs.filter((doc) => doc.dated && doc.path === 'README.md');
  const thinForms = tallySites.filter(([, n]) => n === 0);
  const marked = docs.filter((doc) => doc.dated);
  const misdeclared = docs.filter((doc) => doc.misdeclared !== null);
  // 🔸 `floorProbes` inside `probeDetail` rather than `RD02`'s line (issue
  // #498). Nine of the twenty-four terms are the derivation floors and the
  // detail's selector read none of them, and the shape of the miss is the one
  // this control exists for: `sitesOf` reads a Map, so a limb that matched
  // NOTHING has no entry to print and drops out of `Sites read:` altogether.
  // Planted with the installed-path form spelled `spine-rigd`, the old sentence
  // printed a full, true-looking report with `installed path` simply absent —
  // silent about the only failure the control is built to catch. Nine floors is
  // exactly what `floorProbes` is for, and the branches that already existed
  // become rows rather than a chain in which only the first one prints.
  //
  // ⚠️ `> 0` is written `>= 1` in the table: these are counts off a Map, so the
  // two are the same condition and `floorProbes` states a floor.
  const currencyProbes = [
    ...(misdeclared.length > 0
      ? [
          `a header line opens with the dated-record marker's lead and is then not the marker: ` +
            `${misdeclared.map((doc) => `${doc.path} reads "${doc.misdeclared}"`).join('; ')}. It is ` +
            `"${DATED_RECORD_MARKER}" and nothing else, so a near miss is an escape hatch an author meant to take ` +
            'and did not — which is worse than a file that never asked for one',
        ]
      : []),
    ...(marked.length === 0
      ? [
          'not one document carries the dated-record marker and one is supposed to: either the sentence moved ' +
            'in the tree and not here, or the escape hatch has stopped being taken and a page whose figures are ' +
            'known to be stale is now being read as current',
        ]
      : []),
    ...(unreadable.length > 0 ? [`\`files\` entries this scan could not expand: ${unreadable.join('; ')}`] : []),
    ...(markedWithoutDate.length > 0
      ? [
          `dated-record marker with no ISO date in its first ${CURRENCY_HEADER_LINES} lines: ` +
            `${markedWithoutDate.map((doc) => doc.path).join(', ')} — a marker is an as-of annotation, so it has ` +
            'to say as of when',
        ]
      : []),
    ...(markedReadme.length > 0
      ? ['README.md carries the dated-record marker, which would take the landing page itself out of the scan']
      : []),
    ...(truth.reached !== truth.total
      ? [
          `the live report reached ${truth.reached} of ${truth.total} assertions, so its profile split is not ` +
            "the registry's split and no tally below can be trusted",
        ]
      : []),
    ...(thinForms.length > 0
      ? [`these tally forms matched nothing at all: ${thinForms.map(([limb]) => limb).join(', ')}`]
      : []),
    ...(docs.some((doc) => doc.path === 'README.md') ? [] : ['README.md is not among the documents this scan read']),
    ...(docs.some((doc) => doc.path === CURRENCY_DOCTRINE)
      ? []
      : [
          `${CURRENCY_DOCTRINE} is not among the documents this scan read — the doctrine is reached by name rather ` +
            'than by a tier, so its absence here is a file that moved and a scan that went on printing a count',
        ]),
    ...CURRENCY_EXPORTED_SYMBOLS.filter(
      (symbol) =>
        !new RegExp(`export\\s+(?:async\\s+)?(?:const|let|function|class)\\s+${literalPattern(symbol.identifier)}\\b`).test(
          readFileSync(join(root, 'src/validate.ts'), 'utf8'),
        ),
    ).map(
      (symbol) =>
        `\`${symbol.spelling}\` is read as a statement of ${symbol.quantity} and src/validate.ts exports no ` +
        `\`${symbol.identifier}\` — the form would go on matching a spelling nothing produces`,
    ),
    ...(docs.filter((doc) => doc.tier === 'shipped').length >= allowlist.filter((e) => e.endsWith('.md')).length
      ? []
      : [
          `${docs.filter((doc) => doc.tier === 'shipped').length} shipped doc(s) read against ` +
            `${allowlist.filter((e) => e.endsWith('.md')).length} \`.md\` entr(ies) in \`files\` — the scan is short of the allowlist`,
        ]),
    ...(docs.filter((doc) => doc.tier === 'landing').length > 0
      ? []
      : ['no document one hop off README was reached, so the landing tier read nothing']),
    ...(truth.total > 0 ? [] : ['the assertion registry answered 0 assertions, so every tally below compares against nothing']),
    // Issue #1183: the core report's figures are read off a live run, and that run is held to the lists it derives from.
    ...(truth.core.modelSide === MODEL_SIDE_CODES.length && truth.core.total === new Set([...MODEL_SIDE_CODES, ...roundTripOnlyCodes()]).size
      ? []
      : [
          `the live core report printed ${truth.core.modelSide} code(s) on the model side and ${truth.core.total} in all, where MODEL_SIDE_CODES holds ` +
            `${MODEL_SIDE_CODES.length} and the round trip's own rules ${roundTripOnlyCodes().length} more — the report reached something other than the lists`,
        ]),
    ...(truth.spine > 0 ? [] : ['the `spine` profile answered 0 assertions']),
    ...(truth.excluded === truth.rendererNames.length + truth.archetypeNames.length
      ? []
      : [
          `the profile excludes ${truth.excluded} where the roster names ` +
            `${truth.rendererNames.length} renderer + ${truth.archetypeNames.length} archetype`,
        ]),
    ...(truth.gateVersion !== null ? [] : ['docs/GATE.md gave up no gate version, so CUR03 compares against nothing']),
    ...(truth.galleryKinds.size > 0 ? [] : ['the gallery answered 0 worked kinds']),
    ...floorProbes(
      [
        [tallySites.length, 5, `${tallySites.length} tally form(s) are being scanned for`],
        [sitesOf('profile row'), 1, `${sitesOf('profile row')} profile row(s) were read`],
        [sitesOf('roster:renderer'), 1, `${sitesOf('roster:renderer')} renderer roster(s) were read`],
        [sitesOf('roster:archetype'), 1, `${sitesOf('roster:archetype')} archetype roster(s) were read`],
        [sitesOf('report summary'), 1, `${sitesOf('report summary')} report summary/summaries were read`],
        [sitesOf('gate version'), 2, `${sitesOf('gate version')} gate-version site(s) were read`],
        [sitesOf('worked case'), 5, `${sitesOf('worked case')} worked case(s) were read`],
        [sitesOf('assertion name'), 100, `${sitesOf('assertion name')} assertion name(s) were read`],
        [sitesOf('installed path'), 3, `${sitesOf('installed path')} installed path(s) were read`],
        [sitesOf('exported symbol'), 2, `${sitesOf('exported symbol')} exported-symbol claim(s) were read`],
      ],
      'and a form that has stopped matching its own phrasing leaves the case it feeds printing PASS over zero sites',
    ),
  ];
  const currencyHeld = currencyProbes.length === 0;
  say(
    'CUR01_THE_CURRENCY_SCAN_READ_THE_DOCS_THE_TOOL_AND_THE_GALLERY',
    currencyHeld,
    probeDetail(
      currencyHeld,
      currencyProbes,
      `${docs.length} doc(s) read — ${docs.filter((d) => d.tier === 'shipped').length} shipped, ` +
        `${docs.filter((d) => d.tier === 'landing').length} one hop off README, ` +
        `${docs.filter((d) => d.tier === 'doctrine').length} doctrine; ` +
        `${marked.length} declared a dated record (${marked.map((d) => `${d.path} @ ${d.headerDate}`).join(', ') || 'none'}). ` +
        `The tool answers: registry ${truth.total}, \`spine\` ${truth.spine}, excluded ${truth.excluded} ` +
        `(${truth.rendererNames.length} renderer + ${truth.archetypeNames.length} archetype, off a live ` +
        `report that reached all ${truth.reached}), gate ${truth.gateVersion} from docs/GATE.md, ` +
        `${truth.galleryKinds.size} gallery-worked kind(s) ` +
        `(${[...truth.galleryKinds].map(([k, v]) => `${k}→${v.join('+')}`).join(', ')}). Sites read: ` +
        `${[...scan.sites].map(([limb, n]) => `${limb} ${n}`).join(', ')}`,
      (count) => `${count} step(s) of the derivation did not hold:`,
    ),
    'every value this suite compares against is derived and every site is found by a scan, so both ends can come ' +
      'back empty. A form that stops matching its own phrasing is the quiet one: the case it feeds goes on ' +
      'printing PASS over zero sites. The floors are what make that loud — the marker is one of them, because a ' +
      'sentence that has stopped matching would take the one dated document back into the scan, or, the other ' +
      'way round, leave a near miss reading as a page that never claimed to be dated',
  );

  // --- CUR02: the assertion tallies -----------------------------------------
  const tallyFaults = scan.faults.filter((f) => /holds \d+$|roster says|a quoted report says/.test(f));
  say(
    'CUR02_A_STATED_ASSERTION_TALLY_IS_THE_ONE_THE_VALIDATOR_HOLDS',
    tallyFaults.length === 0,
    tallyFaults.length === 0
      ? `${tallySites.reduce((n, [, v]) => n + v, 0)} stated tall(ies), ${sitesOf('profile row')} profile-table row(s), ` +
        `${sitesOf('roster:renderer') + sitesOf('roster:archetype')} roster row(s) and ` +
        `${sitesOf('report summary')} quoted report summar(ies) all agree with the validator ` +
        `(registry ${truth.total}, \`spine\` ${truth.spine}, ${truth.rendererNames.length} renderer + ` +
        `${truth.archetypeNames.length} archetype excluded)`
      : `${tallyFaults.length} stale tall(ies):\n          ${tallyFaults.join('\n          ')}`,
    'the class that recurred most: 36 / 39 / 40 for one registry, 22 / 25 for one profile, 14 / 15 for what it ' +
      'leaves out, in six documents at once. `src/validate.ts` exports the first two precisely so nobody has to ' +
      'quote them, and the per-kind split comes off a live report — the same array `reportLines` builds the ' +
      'summary a transcript quotes from',
  );

  // --- CUR03: the gate version ----------------------------------------------
  const versionFaults = scan.faults.filter((f) => f.includes('as the current gate'));
  say(
    'CUR03_A_CURRENT_GATE_CLAIM_NAMES_THE_VERSION_GATE_MD_DECLARES',
    versionFaults.length === 0,
    versionFaults.length === 0
      ? `${sitesOf('gate version')} version token(s) on a line asserting currency, all ${truth.gateVersion} — the ` +
        'version docs/GATE.md\'s own header declares'
      : `${versionFaults.length} superseded gate version(s) asserted as current:\n          ` +
        versionFaults.join('\n          '),
    'the bump lands in GATE.md and the sentences that quote it are elsewhere, so a bump repairs them one at a ' +
      'time and forgets one. #359 found three at once and left a fourth; this reads GATE.md\'s header instead. ' +
      'Dated references to a superseded version stay — the trigger is a phrase claiming currency, not the token',
  );

  // --- CUR04: the worked cases ----------------------------------------------
  const workedFaults = scan.faults.filter((f) => f.includes("'s worked case"));
  say(
    'CUR04_A_WORKED_CASE_CELL_NAMES_A_GALLERY_EXAMPLE_THAT_WORKS_THAT_KIND',
    workedFaults.length === 0,
    workedFaults.length === 0
      ? `${sitesOf('worked case')} Worked case cell(s) checked against the gallery's own motion specs; every named ` +
        'example exists and declares the kind of the row it sits in, and no cell is `—` for a kind the gallery works'
      : `${workedFaults.length} Worked case cell(s) out of date:\n          ${workedFaults.join('\n          ')}`,
    'a `—` means "nobody has done this yet", so it goes false the day an example does it — and it did, for the ' +
      'whole gap between gallery/nod landing and #357 telling the two tables about it. The answer is in the ' +
      'gallery\'s motion specs, which is what LS03 reads too',
  );

  // --- CUR05/06: the names and the installed paths ---------------------------
  const namedFaults = scan.faults.filter(
    (f) => f.includes('which the registry does not have') || f.includes('is not in `files`'),
  );
  say(
    'CUR05_AN_ASSERTION_AND_AN_INSTALLED_PATH_A_DOC_NAMES_BOTH_EXIST',
    namedFaults.length === 0,
    namedFaults.length === 0
      ? `${sitesOf('assertion name')} A??_NAME mention(s) all in the registry of ${truth.total} or among the model side's own ` +
        `${MODEL_SIDE_CODES.length - MOVED_ASSERTIONS.length} parse rule(s) a core-entry report prints, and ` +
        `${sitesOf('installed path')} node_modules/${packageName}/ path(s) all in \`files\``
      : `${namedFaults.length} name(s) that resolve to nothing:\n          ${namedFaults.join('\n          ')}`,
    'the cheap half of the same rule, and exhaustive rather than sampled: a renamed assertion leaves every doc ' +
      'that named it pointing at a rule the reader cannot find, and an installed path is the one place PKG02 ' +
      'cannot look, because it is written as plain text rather than as a link',
  );

  // --- CUR06: the scanner against the rows it was built from ----------------
  const probeFaults: string[] = [];
  for (const probe of CURRENCY_RED_FIRST) {
    const stale = emptyScan();
    const staleDoc = readCurrencyDoc('probe.md', 'shipped', probe.stale);
    mergeScan(stale, scanAssertionTallies(staleDoc, truth));
    mergeScan(stale, scanGateVersion(staleDoc, truth));
    mergeScan(stale, scanWorkedCases(staleDoc, truth, root));
    const clean = emptyScan();
    const cleanDoc = readCurrencyDoc('probe.md', 'shipped', probe.clean);
    mergeScan(clean, scanAssertionTallies(cleanDoc, truth));
    mergeScan(clean, scanGateVersion(cleanDoc, truth));
    mergeScan(clean, scanWorkedCases(cleanDoc, truth, root));
    // ⚠️ Against the REPAIRED spelling's own faults, not against zero (issue
    // #506). The two documents differ in one row and are read against the same
    // live truth, so a fault with nothing to do with the stale spelling — a
    // worked case whose command changed, say — stands in both, and the
    // absolute form reads it as this probe's doing and stops testing the probe
    // on exactly the run that matters. The clause below is what pins the
    // baseline to nothing, which is why the subtraction is the identity today
    // and changes what this case measures on no green run.
    if (raisedBy(stale.faults, { was: clean.faults }).length === 0) {
      probeFaults.push(`${probe.row}: the stale spelling was NOT faulted`);
    }
    if (clean.faults.length > 0) {
      probeFaults.push(`${probe.row}: the REPAIRED spelling faulted — ${clean.faults.join('; ')}`);
    }
  }
  // --- CUR08: the counts the CLI's own help prints --------------------------
  //
  // `README.md` states the profile split and this gate holds it there. The HELP
  // stated it too, in a usage string no gate read, and so it kept **20 / 36 /
  // 14** from before `A36`–`A39` landed while the tool ran 25 / 40 / 15 (issue
  // #373). A literal in a usage string is a hand-maintained tally like any
  // other, and the help is the surface an agent meets FIRST.
  //
  // 🚨 The reference is a live report's own PROF lines, not
  // `assertionCountForProfile`. The help calls that function now, so comparing
  // the two would be the code agreeing with itself — the shape of check this
  // repository keeps catching itself writing. A `spine`-profile report reaches
  // every assertion in the registry and names each one it excluded, which
  // yields all three numbers with the counting function nowhere in the path.
  {
    const help = runCli(['--help']).stdout;
    const seen = (re: RegExp): number | null => {
      const m = re.exec(help);
      return m ? Number(m[1]) : null;
    };
    const printedDefault = seen(/THE DEFAULT — (\d+) rules/);
    const printedAll = seen(/all (\d+) rules, opt-in/);
    const printedExtra = seen(/Those extra (\d+) fire on real/);
    // Independent of the counting function, by construction.
    const wantAll = truth.reached;
    const wantExtra = truth.rendererNames.length + truth.archetypeNames.length;
    const wantDefault = wantAll - wantExtra;
    const rows: Array<[string, number | null, number]> = [
      ['THE DEFAULT — N rules', printedDefault, wantDefault],
      ['all N rules, opt-in', printedAll, wantAll],
      ['Those extra N', printedExtra, wantExtra],
    ];
    // A `null` here is a row whose wording moved out from under the pattern,
    // and it counts as WRONG rather than as absent — a scan that stops matching
    // goes silent, which is the one failure a tally gate cannot afford.
    const wrong = rows.filter(([, got, want]) => got !== want);
    say(
      'CUR08_THE_PROFILE_COUNTS_IN_THE_CLI_HELP_ARE_THE_TOOLS_OWN',
      wrong.length === 0 && wantAll > 0 && wantExtra > 0,
      wrong.length === 0
        ? `\`rigc --help\` prints ${printedDefault} / ${printedAll} / ${printedExtra}, and a live spine-profile ` +
          `report reached ${wantAll} assertion(s) and excluded ${truth.rendererNames.length} renderer + ` +
          `${truth.archetypeNames.length} archetype`
        : wrong.map(([row, got, want]) => `"${row}" printed ${got ?? '(no match)'} and the tool has ${want}`).join('; '),
      'the help is the first surface an agent meets and the only one that had no gate, so it kept 20 / 36 / 14 ' +
        'through two assertions landing and a profile split moving (#373)',
    );
  }

  return { marked, probeFaults };
}

export function runCurrencyCur06AndCur09({ say, docs }: CurrencyContext, marked: CurrencyDoc[], probeFaults: string[]): void {
  say(
    'CUR06_THE_SCANNER_STILL_FAULTS_THE_ROWS_THIS_GATE_WAS_BUILT_FROM',
    probeFaults.length === 0 && CURRENCY_RED_FIRST.length >= 11,
    probeFaults.length === 0
      ? `${CURRENCY_RED_FIRST.length} row(s) from #357, #359 and this tree, each faulted in its stale spelling and ` +
        'clean in its repaired one'
      : `${probeFaults.length} of ${CURRENCY_RED_FIRST.length} row(s) no longer behave:\n          ` +
        probeFaults.join('\n          '),
    'a scan is a vocabulary of forms and a form that stops matching goes silent, not red. CUR01\'s floors catch a ' +
      'form that stops matching the TREE; this catches one that stops matching the DEFECT. Both directions are ' +
      'required, because a form loose enough to fault the repair is not a gate either',
  );

  // --- CUR09: the marker a reader can see (issue #444) ----------------------
  //
  // 🔒 The whole of this case is the one-string rule, held to on the surface
  // CUR01 depends on. The escape hatch used to be an HTML comment, so the one
  // page in this tree whose figures are deliberately NOT kept current showed a
  // reader nothing at all — the claim on the page and the machinery that exempts
  // it were two different objects, one of them invisible. #442 settled the shape
  // for the gallery's two markers and this is the same argument on the third.
  //
  // Every probe goes through `readCurrencyDoc` rather than through a copy of its
  // rule, so a change to the parser reaches them; and every one is two-sided,
  // because a reader that declared nothing would satisfy every refusal below on
  // its own — the shape `ERT05` exists for.
  {
    const at = (body: string[]): CurrencyDoc => readCurrencyDoc('probe.md', 'landing', body.join('\n'));
    const dated = (line: string): CurrencyDoc => at(['# probe', '', 'Research note, 2026-08-22.', '', line]);
    const RETIRED_COMMENT = '<!-- currency: dated-record -->';
    const nearMiss = `${DATED_RECORD_LEAD} a page that has not been re-measured.`;
    const belowHeader = at(['# probe', 'Research note, 2026-08-22.', ...Array(CURRENCY_HEADER_LINES).fill(''), DATED_RECORD_MARKER]);
    const undated = at(['# probe', '', DATED_RECORD_MARKER]);
    const shown = docs.filter((doc) => doc.dated && doc.raw.slice(0, CURRENCY_HEADER_LINES).includes(DATED_RECORD_MARKER));
    const inProse = docs.filter(
      (doc) => doc.dated && doc.prose.slice(0, CURRENCY_HEADER_LINES).includes(DATED_RECORD_MARKER),
    );
    const probes = [
      // ① the form that parses is the sentence, and it is not also a near miss.
      ...(dated(DATED_RECORD_MARKER).dated ? [] : ['the marker sentence did not declare a dated record']),
      ...(dated(DATED_RECORD_MARKER).misdeclared === null ? [] : ['the marker sentence was reported as a near miss too']),
      // ② exactly one form. The comment it replaced is retired, not deprecated,
      //    and a sentence hidden inside a comment is the same defect returning.
      ...(dated(RETIRED_COMMENT).dated ? ['the retired HTML comment still declares a dated record'] : []),
      ...(dated(RETIRED_COMMENT).misdeclared === null ? [] : ['the retired comment was reported as a near miss rather than as nothing']),
      ...(dated(`<!-- ${DATED_RECORD_MARKER} -->`).dated
        ? ['the marker declared a dated record from inside an HTML comment, where no reader would see it']
        : []),
      // ③ a near miss is a FAULT by name, never silence: an author who opened
      //    with the lead meant to take the escape hatch.
      ...(dated(nearMiss).misdeclared === nearMiss ? [] : ['a line opening with the lead and then not the sentence was not reported as a near miss']),
      ...(dated(nearMiss).dated ? ['a line opening with the lead and then not the sentence declared a dated record anyway'] : []),
      ...(dated(DATED_RECORD_LEAD).misdeclared === DATED_RECORD_LEAD ? [] : ['the lead with nothing after it was not reported as a near miss']),
      // ④ the header bound, both ways.
      ...(belowHeader.dated ? [`the marker declared a dated record from below the ${CURRENCY_HEADER_LINES}-line header bound`] : []),
      // ⑤ the ISO-date clause CUR01 refuses on, seen to reach the state it refuses.
      ...(undated.dated && undated.headerDate === null ? [] : ['a marked page with no ISO date in its header did not reach the state CUR01 refuses']),
      ...(dated(DATED_RECORD_MARKER).headerDate === null ? ['a marked page WITH an ISO date in its header read as having none'] : []),
      // ⑥ and the tree itself: the string is in the file, on a line that renders.
      //    The floor is a probe rather than a bare conjunct in the verdict, because
      //    a case whose detail says everything is fine while the gutter says FAIL
      //    names nothing — measured by running the mutant, which printed exactly that.
      ...(marked.length >= 1
        ? []
        : ['no document in the tree carries the marker, so every clause above was checked against synthetic text only']),
      ...(shown.length === marked.length ? [] : ['a document declared a dated record without carrying the sentence verbatim']),
      ...(inProse.length === marked.length ? [] : ['the marker line does not survive into the running text, so a reader does not see it']),
    ];
    say(
      'CUR09_THE_DATED_RECORD_MARKER_IS_THE_SENTENCE_THE_PAGE_SHOWS',
      probes.length === 0,
      probes.length === 0
        ? `the sentence parses and the retired comment does not; a line that opens with the lead and then is not ` +
          `the sentence is reported by name rather than read as undeclared, and so is the lead alone; the same ` +
          `sentence inside an HTML comment or below the ${CURRENCY_HEADER_LINES}-line header bound declares ` +
          `nothing; a marked page with no ISO date reaches the state CUR01 refuses and one with a date does ` +
          `not; and all ${marked.length} marked document(s) carry the sentence verbatim, on a line the running ` +
          'text keeps'
        : probes.join('\n          '),
      'the marker is the only thing on the page that says how the claim is kept true, so hiding it in a comment ' +
        'left the reader with a claim and no provenance while the machinery sat one layer down — #442 exactly, ' +
        'one suite over. What this case has to prove is that making it visible did not buy a second accepted ' +
        'spelling: the retired comment declares nothing, and the sentence wrapped back into a comment declares ' +
        'nothing either. The near-miss clauses are the other half, because the worst outcome is not a malformed ' +
        'marker but a malformed marker read as a page that never asked to be exempt',
    );
  }
}
