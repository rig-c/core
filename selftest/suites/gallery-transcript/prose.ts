

/**
 * The report tags `gallery/README.md`'s own prose names, and how many places it
 * names them in.
 *
 * ⭐ By paragraph rather than by line, because the sentence wraps and the list
 * wraps with it. The phrase it keys on is the one the sentence exists to define,
 * so a rewrite that drops it takes the count to zero — which GT04 reads as a
 * fault, not as agreement. That is the whole point of returning the count.
 */
export function reportTagsNamedIn(text: string): { paragraphs: number; tags: string[] } {
  const paragraphs = text.split(/\n[ \t]*\n/).filter((block) => /report tag/i.test(block));
  const tags = new Set<string>();
  for (const block of paragraphs) for (const m of block.matchAll(/`([A-Z][A-Z\d_]{1,9})`/g)) tags.add(m[1]);
  return { paragraphs: paragraphs.length, tags: [...tags].sort() };
}

/**
 * The line a report closes on — `  ..    <N> assertions: …` (issue #568).
 *
 * A LOCATOR and not a claim: what it picks out of the run is read for its words,
 * never for its figures, so the vocabulary GT64 scans with follows whatever the
 * summary comes to say.
 */
export const REPORT_SUMMARY_LINE = /^ {2}\.{2} {2,}\d+ assertions: /;

/**
 * The two count words the gallery pages used that no `build` run prints.
 *
 * ⛔ Written down because they cannot be derived, and that is the point rather
 * than the exception: a figure spelled in a word the tool never produces is a
 * figure with nothing to compare it against, which is how all ten of #609's
 * sentences went stale while the run one line away printed the truth. The rest
 * of the vocabulary comes off `REPORT_SUMMARY_LINE`, so it follows the tool.
 */
export const PROSE_ONLY_COUNT_WORDS = ['ran', 'excluded'];

/** One page's figures stated in prose, and the same pairings that stand inside a fence. */
interface ProseFigureScan {
  /** `page:line  …` for every figure outside a fenced block — the fault list, and the message. */
  outside: string[];
  /** The same pairings inside a fence. The floor reads this: a pattern that stopped matching zeroes both. */
  inside: number;
  /** Lines outside a fence that were looked at, so a scan that read nothing cannot report clean. */
  lines: number;
}

export function scanProseFigures(pages: Array<[string, string]>, figure: RegExp): ProseFigureScan {
  const scan: ProseFigureScan = { outside: [], inside: 0, lines: 0 };
  for (const [where, text] of pages) {
    let fence: string | null = null;
    text.split('\n').forEach((line, i) => {
      const marker = /^ {0,3}(```+|~~~+)/.exec(line);
      if (marker !== null) {
        if (fence === null) fence = marker[1][0];
        else if (marker[1][0] === fence) fence = null;
        return;
      }
      const hits = [...line.matchAll(figure)].map((m) => m[0]);
      if (fence !== null) {
        scan.inside += hits.length;
        return;
      }
      scan.lines++;
      if (hits.length === 0) return;
      scan.outside.push(
        `${where}:${i + 1}  states ${hits.map((hit) => `"${hit}"`).join(', ')} in prose, where nothing re-runs the ` +
          `command: ${line.trim().slice(0, 90)}`,
      );
    });
  }
  return scan;
}

/** Splice an edited block body back into the README text it came from. */
