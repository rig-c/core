import { literalPattern } from '../../support/doc-text.ts';
import { type TranscriptRun, anchorsIn, transcriptBody } from '../../support/transcript-readers.ts';

// --- elided paths (issue #887) ---------------------------------------------
//
// 🔒 **`…/` at the start of a token stands for an absolute prefix, and for
// nothing else.** `pose`, `render` and `build` print the absolute paths they
// resolved, and a page cannot state an absolute path that is true on a reader's
// disk, so it writes `…/semaphore/poseA.png`. The rule that lets that compare is
// exact in every other respect: the tool's token has to be an ABSOLUTE path, the
// elision takes whole leading components off it and nothing else, and every
// character after `…/` has to be the tool's own. A `…/` inside a token is not an
// elision and compares as the literal it is, so it never matches.
//
// ⚠️ **Rejected: a `pose` flag printing paths relative to `--images`.** It
// would move the question rather than answer it: `render` and `build` print the
// same absolute paths and the pages elide them the same way, so every one of
// those verbs would need the flag, and each flag is a second output format the
// tool has to keep — for the benefit of this suite, which is the wrong direction
// for a gate to pull a product. The prefix rule costs one comparison and changes
// no output.

/** Does a page's line say what the tool printed, with a leading `…/` standing for an absolute prefix? */
export function docsQuoteSameLine(page: string, tool: string): boolean {
  if (page === tool) return true;
  if (!page.includes('…/')) return false;
  return docsQuoteElision(page).test(tool);
}

/** The page's line as a pattern: literal throughout, except that a token-leading `…/` is `/` plus any whole components. */
function docsQuoteElision(page: string): RegExp {
  const pieces = page.split(/(?<=^|\s)…\//);
  return new RegExp(`^${pieces.map(literalPattern).join('\\/(?:\\S*\\/)?')}$`);
}

/**
 * `bestTranscriptWindow`, with the one relaxation above: a line matches when it
 * is the tool's line or the tool's line under a token-leading elision.
 *
 * ⚡ The fast path is kept wherever the first line carries no elision, which is
 * every block but the few that open on a path — the first line is then looked
 * up exactly, as before.
 */
export function docsQuoteWindow(
  body: string[],
  runs: TranscriptRun[],
): { command: string; window: string[]; shared: number } | null {
  let best: { command: string; window: string[]; shared: number } | null = null;
  const head = body[0].trimStart();
  for (const run of runs) {
    const starts = head.includes('…/')
      ? run.lines
          .map((line, i) => (docsQuoteSameLine(head, line.trimStart().replace(/\s+$/, '')) ? i : -1))
          .filter((i) => i >= 0)
      : anchorsIn(run, head);
    for (const i of starts) {
      if (i + body.length > run.lines.length) continue;
      const window = transcriptBody(run.lines.slice(i, i + body.length));
      if (window.length !== body.length) continue;
      let shared = 0;
      while (shared < body.length && docsQuoteSameLine(body[shared], window[shared])) shared++;
      if (best === null || shared > best.shared) best = { command: run.command, window, shared };
      if (shared === body.length) return best;
    }
  }
  return best;
}
