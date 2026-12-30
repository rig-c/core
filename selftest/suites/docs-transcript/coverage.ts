import { floorProbes } from '../../support/floor-probes.ts';
import { docsQuoteReachFloors } from './scan.ts';
import { docsAnchorRules } from './anchors.ts';
import { type Say, type collectTranscripts } from './collect-transcripts.ts';

export function coverage(say: Say, transcripts: ReturnType<typeof collectTranscripts>): void {
  const {
    treeFault,
    asked,
    setupRefusals,
    copyBefore,
    copyAfter,
    scan,
    docs,
    galleryExamples,
    galleryRuns,
    vocabulary,
    heads,
    stated,
    memo,
    sealed,
    setupRan,
    overlaid,
    outOfReach,
    byKind,
    pages,
    reachable,
  } = transcripts;

  // --- DQ01: the derivation floor, and the coverage this run publishes ------
  //
  // 🔒 `GT01`'s argument, and here it carries more than usual: this gate does
  // not fault a block that fails to reproduce, so a block leaving the verified
  // set is caught HERE or nowhere. Every step above can also come back empty —
  // a gallery that stops printing a tag, a page that stops stating its command,
  // a corpus that is not on disk — and each of those makes `DQ02` pass over
  // less while saying nothing. ⭐ The floors are one per step and never one on
  // their sum.
  //
  // ⚠️ **What a run REACHED is floored per anchor rule and never on their sum**
  // (issue #510), and the rows are in `docsQuoteReachFloors`. Each says the
  // same thing about a different rule — *this one still reaches a block* — and
  // that is a claim about the population rather than a figure off the run. The
  // rest of the table — `docs.size`, `heads.size` and their neighbours — are
  // smoke floors, there to catch a derivation returning nothing at all. Do not
  // read any of them as budgets.
  //
  // 🚨 **This clause used to be a number, and the number is how it failed.** It
  // read `reachable >= 6`, and its own comment said in so many words that the
  // floor was load-bearing and not a smoke floor — six blocks either way, one
  // departure taking it to five. The tree then grew past it in both directions
  // and nothing said so, because a bound cannot notice that its subject moved:
  // at the measurement that replaced this text the reach was nine with the
  // corpus and nine without, so a floor described as tight was carrying three
  // blocks of slack. ⛔ Raising it to nine would have bought one week of the
  // same thing. The bound has to be a claim the tree cannot outgrow.
  //
  // ⭐ **`verified + hole` and never `verified` alone**, which is what makes the
  // rows say the same thing on a fresh clone as in CI: a missing corpus moves a
  // block between those two lists and changes neither its anchor nor the count.
  // The two figures were taken with `examples/` present and with it deleted and
  // the per-rule reach is identical, so the clause that the sum is the same
  // either way survives its figures being removed. ⚠️ It still turns on
  // something thin: `docs/INGEST.md`'s pool survives a missing corpus because
  // ONE of its stated commands reads `bench/transcriptions/`, which is tracked
  // — so its unreachable blocks stay unreachable instead of becoming HOLEs.
  // Were that command to go they would flip, and under a sum the floor would
  // silently gain their slack on every corpus-less machine. Under a row per
  // rule they arrive in the rule that found them and the row says so.
  //
  // 🚨 **What a floor cannot do, stated because splitting it does not fix it.**
  // Issue #482 closed half of this: a block that stops reproducing while keeping
  // its anchor faults in `DQ02` by name. What is left is a block whose first
  // line drifts, and a floor sees that only where the rule it was found by has
  // nothing else to stand in for it. **If one block leaves a rule's set in the
  // same change that another enters it, the row holds and the run is green** —
  // narrower than the sum, which any arriving block anywhere could hold up, and
  // not closed. Closing it wants a comparison against a revision this run is not
  // allowed to see, which is a different instrument in a different place.
  //
  // ✅ **What the fault rule took away.** A block that stops reproducing while
  // keeping its anchor is now a fault in `DQ02`, by name, with the line it
  // diverged at — so the ordinary departure, a figure that moved under a quote
  // nobody re-took, no longer needs this clause at all.
  //
  // ⚠️ **What is left, and it is the sharper half.** A block whose OWN FIRST
  // LINE drifts loses its anchor: nothing is laid against it, the fault rule
  // correctly does not reach it, and it leaves the verified set silently — the
  // failure `GT01`'s header names, *an anchor on a leaf goes silent exactly when
  // it goes stale*. That departure shows up in these rows or nowhere, and `DQ04`
  // is what makes them a gate rather than a hope: it takes every reachable block
  // of a rule out of the tree in turn and reads the row that fires.
  //
  // ⛔ Raising the fault rule to reach an unanchored block is the other thing
  // that does not work: that is precisely the class-2 population the rule is
  // scoped away from, and it would fault a dozen illustrations to catch a
  // departure that has not yet happened.
  const derivation = [
    ...(treeFault === null ? [] : [treeFault]),
    ...(asked.fault === null ? [] : [asked.fault]),
    // A setup statement this runner refused, or one that failed, by name
    // (issue #887): the page's own directory could not be built, so what its
    // commands read is not what the page describes.
    ...setupRefusals,
    ...(copyBefore === copyAfter
      ? []
      : [
          'running the commands these pages state CHANGED the working copy, which a gate may never do — before ' +
            `the round git reported ${copyBefore.split('\n').length} line(s) and after it ${copyAfter.split('\n').length}: ` +
            copyAfter
              .split('\n')
              .filter((line) => !copyBefore.split('\n').includes(line))
              .join(', '),
        ]),
    ...scan.faults,
    // 🚨 Every floor is a PROBE and not a conjunct, and this repository has
    // already paid for that twice (`CUR09`, `TY12`): a floor in the verdict's
    // boolean with a detail that reads only the fault list makes the FAIL print
    // the sentence saying everything is fine. It happened here on the run this
    // was written, on the reach clause, which is the one the whole gate rests
    // on — the mutant said RED and the detail said clean.
    ...floorProbes(
      [
      [docs.size, 50, `${docs.size} tracked markdown file(s) outside \`gallery/\` were read`],
      [galleryExamples, 5, `${galleryExamples} gallery example(s) gave up their stated commands`],
      [galleryRuns, 14, `${galleryRuns} run(s) of those commands supplied the vocabulary`],
      [vocabulary.size, 5, `${vocabulary.size} gutter tag(s) came out of them`],
      [heads.size, 100, `${heads.size} record head(s) came out of them`],
      [stated, 100, `${stated} rigc invocation(s) were found stated in those pages`],
      [memo.size, 10, `${memo.size} distinct command(s) of them ran`],
      [scan.found, 18, `${scan.found} block(s) were anchored`],
      [scan.byTag, 12, `${scan.byTag} of them by a gutter tag`],
      [scan.byHead, 6, `${scan.byHead} of them by a record head`],
      // ⚠️ A smoke floor and deliberately not a tight one, which is the
      // opposite of the row above it. Most of what this rule reaches is
      // illustrations that can never fault, so holding the tree to their number
      // would turn an ordinary edit to a page of prose into a red run carrying
      // a message about an anchor rule — the shape of first action issue #468
      // refused. What has to be caught here is the rule reaching NOTHING; the
      // block a run IS laid against is held by that rule's own reach row below,
      // where it belongs.
      [scan.byRule, 1, `${scan.byRule} of them by a section rule`],
      [scan.byHeader, 1, `${scan.byHeader} of them by a report header`],
      [sealed.prefixes.length, 1, `${sealed.prefixes.length} sealed-subtree marker(s) were read`],
      [scan.excluded.length, 1, `${scan.excluded.length} block(s) were excluded by one`],
      [scan.verified.length, 1, `${scan.verified.length} block(s) reproduced`],
      ],
      'so a step of this derivation came back thinner than it has ever been',
    ),
    // The reach, one row per anchor rule. Read `docsQuoteReachFloors` for why
    // it is a claim about the population and not the number this run produced.
    ...docsQuoteReachFloors(scan),
  ];
  say(
    'DQ01_THE_DOCS_TRANSCRIPT_SCAN_READ_THE_TREE_THE_COMMANDS_AND_WHAT_IT_COULD_NOT_REACH',
    derivation.length === 0,
    derivation.length > 0
      ? derivation.join('\n          ')
      : `${docs.size} tracked markdown file(s) outside \`gallery/\`; the vocabulary comes from ${galleryRuns} run(s) ` +
        `of ${galleryExamples} gallery example(s) — {${[...vocabulary].sort().join(' ')}} at the gutter and ` +
        `${heads.size} record head(s). ${stated} rigc invocation(s) are stated in those pages and ${memo.size} ` +
        `distinct one(s) ran, ${setupRan.length} setup statement(s) having run first in the overlay of ` +
        `${overlaid.size} page(s) (${[...overlaid].sort().join(', ') || 'none'}); ${outOfReach.length} are out of reach — ` +
        `${[...byKind].sort().map(([kind, count]) => `${count} ${kind}`).join(', ')} — of which the ones on a page ` +
        `that holds an anchored block are:\n          ` +
        (outOfReach
          .filter((command) => pages.includes(command.file))
          .map((command) => `      ${command.file}:${command.line} — ${command.reason ?? ''}`)
          .join('\n          ') || '      none') +
        `\n          ${scan.found} anchored block(s) over ${pages.length} page(s) — ${scan.byTag} by a gutter tag, ` +
        `${scan.byHead} by a record head, ${scan.byRule} by a section rule, ${scan.byHeader} by a report header, ` +
        `${scan.byDeclared} by a declaration alone, ${scan.byShape} by the shape of its first line alone — of which ` +
        `${scan.verified.length} reproduce, ${scan.declared.length} are declared unreproducible, ` +
        `${scan.holes.length} are a HOLE and ${scan.unreachable.length} are unreachable. ` +
        `${reachable} block(s) were reached, and the floor on that is one row per anchor rule: ` +
        `${docsAnchorRules()
          .map(
            (rule) =>
              `${rule} ${scan.verified.filter((entry) => entry.anchor === rule).length}+` +
              `${scan.holes.filter((entry) => entry.anchor === rule).length}`,
          )
          .join(', ')} (reproducing + HOLE):\n          ` +
        [
          ...scan.holes.map((entry) => `HOLE  ${entry.where} (by ${entry.anchor}) — ${entry.why}`),
          // The declared set is printed with its reasons for the reason the
          // marker's own rule exists: a declaration nobody reads is a bypass,
          // and one this run could not reach is a marker holding no gate down.
          ...scan.declared.map(
            (entry) =>
              `DECL  ${entry.where} — ${entry.reason} [${entry.compared ? 'compared against a run and diverges' : 'never compared here'}]`,
          ),
          ...scan.unreachable.map((entry) => `      ${entry.where} — ${entry.why}`),
        ].join('\n          ') +
        `\n          ${scan.excluded.length} further block(s) are excluded as sealed records: ` +
        `${scan.excluded.map((entry) => `${entry.where} (by ${entry.sealedBy})`).join(', ')}` +
        (scan.holes.length === 0
          ? ''
          : '\n          ⚠️ Those HOLEs are not passes — this run did not check them. `bun run fetch-examples` gets the corpus.'),
    'the coverage IS the finding. This gate reaches a fraction of what `docs/` fences, and a partial scan that ' +
      'publishes its own coverage is not what this family refuses to be — a silent one is, which is why every ' +
      'unreachable block is printed with its reason rather than counted, and every declared one with the ' +
      'reason its page shows a reader. ⚠️ What this floor is still the ONLY witness of is narrower than it was ' +
      'before issue #482 and it is not nothing: a block that stops reproducing while KEEPING its anchor now ' +
      'faults in `DQ02`, but one whose own first line drifts is compared against nothing, leaves the verified ' +
      'set silently, and is seen here or nowhere — and seen here only if no other block enters under the SAME ' +
      'anchor rule in the same change, because the reach is floored one row per rule rather than on their sum ' +
      '(issue #510). The floor is a claim about the population and never a figure off this run: the number it ' +
      'used to be described a tight bound and was three blocks of slack by the time anybody re-took it. The ' +
      'sealed set is reported for the same reason, and a marker excluding nothing is a fault rather than a no-op',
  );

  // --- DQ02: the blocks themselves ------------------------------------------
  say(
    'DQ02_EVERY_DOCS_TRANSCRIPT_THIS_GATE_CAN_REACH_IS_STILL_A_RUN_OF_A_COMMAND_ITS_PAGE_STATES',
    scan.faults.length === 0 && scan.verified.length > 0,
    scan.faults.length > 0
      ? `${scan.faults.length} fault(s):\n          ${scan.faults.join('\n          ')}`
      : `${scan.verified.length} block(s) — ${scan.verified.reduce((n, entry) => n + entry.lines, 0)} line(s) — each ` +
        'a contiguous run of the output of a command its own page states: ' +
        `${scan.verified.map((entry) => `${entry.where} (${entry.lines}L, by ${entry.anchor}) <- \`${entry.command.slice(0, 60)}\``).join('; ')}` +
        `; and ${scan.declared.length} declared block(s) that no such run prints, as declared, of which ` +
        `${scan.declared.filter((entry) => entry.compared).length} were compared against a run and diverge — ` +
        'which is the set this check would fault if their declaration went',
    'the positive half is load-bearing exactly as `GT02`\'s is: a check that only reported failures would pass a ' +
      'runner that had stopped running anything, so each block, its length and the command it came from are ' +
      'named. 🔒 Since issue #482 `GT02`\'s own rule stands here too, scoped to what was actually COMPARED: a ' +
      'block whose first line a stated command does print, which then diverges and carries no declaration, is ' +
      `a fault. The scope is the whole of the care — ${scan.unreachable.filter((entry) => !entry.compared).length} ` +
      'blocks in these pages are anchored illustrations whose first line no run prints, they were never ' +
      'compared against anything, and a rule that reached them would make this gate\'s first act a demand for ' +
      'that many document repairs, which is what issue #468 spent a card refusing. The other faults are the ' +
      'two that would turn the declaration marker into a bypass — a ' +
      'reproducing block declared away, and a declaration with no reason — plus a sealed marker that is ' +
      'mis-placed or unreasoned',
  );
}
