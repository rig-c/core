import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { REPORT_SUMMARY_LINE, PROSE_ONLY_COUNT_WORDS, scanProseFigures } from './prose.ts';
import { type Gallery } from './population.ts';

export function checkFigures(gallery: Gallery): void {
  const { pools, galleryRoot, readmes, say } = gallery;

  // --- GT64/GT65: the same figures, said in PROSE instead of quoted ---------
  //
  // Everything above holds what a README QUOTES. It reaches nothing a README
  // merely SAYS — and five pages said their verdict rather than quoting it:
  // *"20 assertions ran, 6 skipped"* in a table cell, with the run one line away
  // printing seven (issue #609). Every one of those ten figures was stale, and
  // none of them was stale by much, which is the shape that survives a reader.
  //
  // ⭐ The repair is the quoted block those pages now carry, and this is the
  // clause that keeps the repair from being undone by an author who finds a
  // sentence tidier than a fence. It is the pair to GT02: that one says a quoted
  // figure has to reproduce, this one says a figure has to be quoted.
  //
  // 🔒 Two-sided, because "no page states it" is satisfied for free by a scanner
  // that matches nothing. The same words appear INSIDE the quoted blocks on every
  // one of those pages, so the run reports that count too — a pattern that had
  // stopped matching would take both sides to zero at once, and the floor reads
  // the inside one.
  //
  // ⚠️ What it cannot do is name a synonym nobody has used yet. The report's own
  // half of the vocabulary is derived from the summary line the runs print, so it
  // follows the tool; the two words beside it are prose the tool never printed,
  // which is why they cannot be derived and exactly why the sentences drifted —
  // a figure written in a word no run produces has nothing to be compared with.
  {
    const summaryLines = [...pools.values()]
      .flatMap((runs) => runs.flatMap((run) => run.lines))
      .filter((line) => REPORT_SUMMARY_LINE.test(line));
    const derived = new Set(
      summaryLines.flatMap((line) => [...line.matchAll(/\b\d+\s+([a-z][a-z-]*)/g)].map((m) => m[1])),
    );
    const words = [...new Set([...derived, ...PROSE_ONLY_COUNT_WORDS])].sort();
    const figure = new RegExp(`\\b\\d+\\s+(?:\\*\\*)?(?:${words.join('|')})\\b`, 'g');

    const index = join(galleryRoot, 'README.md');
    const pages: Array<[string, string]> = [
      ...(existsSync(index) ? ([['gallery/README.md', readFileSync(index, 'utf8')]] as Array<[string, string]>) : []),
      ...[...readmes].map(([example, text]) => [`gallery/${example}/README.md`, text] as [string, string]),
    ];
    const scan = scanProseFigures(pages, figure);

    say(
      'GT64_NO_GALLERY_README_STATES_A_RUN_FIGURE_IN_PROSE',
      scan.outside.length === 0 && pages.length >= 2 && derived.size >= 4 && summaryLines.length > 0 && scan.inside > 0,
      summaryLines.length === 0 || derived.size < 4
        ? `the count vocabulary was read off ${summaryLines.length} summary line(s) and came back as ` +
          `{${[...derived].sort().join(' ')}} — this case cannot conclude anything`
        : scan.outside.length === 0
          ? `${pages.length} page(s), ${scan.lines} line(s) outside a fence: none pairs a figure with any of ` +
            `{${words.join(' ')}}, while ${scan.inside} such pairing(s) stand inside quoted blocks, which is where ` +
            'the transcript gate above re-runs the command and compares them'
          : scan.outside.join('\n          '),
      'issue #609: the five pages that stated their verdict in a sentence had all ten figures wrong, and the ' +
        'selftest printed the right ones one line away from them every run. A count a page keeps by hand is a ' +
        'claim nothing measures — CLAUDE.md *The selftest and its fixtures*, and the reason the repair is a quoted ' +
        'block rather than a re-taken sentence',
    );

    // The positive control, and the two ways this rule could be wrong rather
    // than merely unfired: it could fault a figure that IS quoted, and it could
    // fault any figure at all rather than the report's own words.
    //
    // ⚠️ The sentence carries TWO pairings, not one, and the quoted plant is
    // counted rather than incremented for that reason — this case failed on its
    // first run asserting `inside + 1` against an inside count that had moved by
    // two. The figure is read off the plant with the same pattern the scan uses,
    // so a plant reworded later still reconciles.
    const PLANTED = '18 assertions ran, 7 skipped';
    const FOREIGN = ' 18 widgets ran, 7 sprockets';
    const plantedPairs = [...PLANTED.matchAll(figure)].length;
    const victim = pages[pages.length - 1];
    const plantedProse = scanProseFigures(
      [...pages.slice(0, -1), [victim[0], `${victim[1]}\n\n| a claim | ${PLANTED} |\n`]],
      figure,
    );
    const plantedQuoted = scanProseFigures(
      [...pages.slice(0, -1), [victim[0], `${victim[1]}\n\n\`\`\`\n${PLANTED}\n\`\`\`\n`]],
      figure,
    );
    const plantedForeign = scanProseFigures(
      [...pages.slice(0, -1), [victim[0], `${victim[1]}\n\n| a claim |${FOREIGN} |\n`]],
      figure,
    );
    const plants = [
      ...(plantedPairs > 0 ? [] : [`the planted sentence "${PLANTED}" pairs no figure with any of the scanned words`]),
      ...(plantedProse.outside.length === scan.outside.length + 1
        ? []
        : [`a prose figure planted in ${victim[0]} moved the fault count from ${scan.outside.length} to ${plantedProse.outside.length}`]),
      ...(plantedProse.outside.some((fault) => fault.startsWith(`${victim[0]}:`))
        ? []
        : ['the planted fault was not reported against the page it was planted in']),
      ...(plantedQuoted.outside.length === scan.outside.length
        ? []
        : ['the same sentence inside a fence was faulted, so the rule does not mean what it says']),
      ...(plantedQuoted.inside === scan.inside + plantedPairs
        ? []
        : [
            `the same sentence inside a fence moved the quoted count from ${scan.inside} to ${plantedQuoted.inside}, ` +
              `where its own ${plantedPairs} pairing(s) say it should read ${scan.inside + plantedPairs}`,
          ]),
      ...(plantedForeign.outside.length === scan.outside.length
        ? []
        : ['a figure paired with words no report prints was faulted, so the rule keys on digits rather than on the report']),
    ];
    say(
      'GT65_THE_PROSE_FIGURE_SCAN_FAULTS_A_PLANT_AND_LEAVES_A_QUOTED_ONE_ALONE',
      plants.length === 0 && pages.length >= 2,
      // ⚠️ The page count is bound in front of BOTH branches, because it is the
      // floor this whole probe stands on and the clean branch had no value for
      // it: with the gallery README set reduced to one page on disk the old
      // sentence printed `on gallery/walk/README.md: "…" faults in prose by page
      // and line, …` — the everything-is-fine line, on the run where the set it
      // scans had collapsed (issue #498). GT64 one case above prints the same
      // count, which is what makes the pair readable.
      `over ${pages.length} page(s), and the floor is 2 — one page is a plant with nothing beside it: ` +
      (plants.length === 0
        ? `on ${victim[0]}: "${PLANTED}" faults in prose by page and line, the same sentence inside a fence does ` +
          `not and joins the ${plantedQuoted.inside} quoted pairing(s) instead, and "${FOREIGN.trim()}" faults nowhere`
        : plants.join('\n          ')),
      'a scan that faults everything and a scan that faults nothing both leave GT64 printing PASS. The middle ' +
        'plant is the load-bearing one: the repair for #609 is to move these figures INTO quoted blocks, so a rule ' +
        'that faulted them there would forbid the fix it exists to protect',
    );
  }
}
