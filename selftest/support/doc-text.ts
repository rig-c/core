import { dirname } from 'node:path';

/** How far into a file the dated-record marker and its date have to be to count as a header declaration. */
const CURRENCY_HEADER_LINES = 40;

/**
 * Every line with the FENCED ones replaced by `null`, so offsets still line up
 * with the raw lines and nothing below ever reads a claim out of a transcript.
 *
 * The fence rule, spelled once because two copies of it would drift apart: a
 * fence is closed only by its own character, so a ``` inside a ~~~ block stays
 * inside it. `readCurrencyDoc` blanks inline code spans on top of this; `CUR12`
 * deliberately does not, because the coordinate it refuses is written inside one.
 */
function linesOutsideFences(raw: readonly string[]): (string | null)[] {
  const out: (string | null)[] = [];
  let fence: string | null = null;
  for (const line of raw) {
    const marker = /^ {0,3}(```+|~~~+)/.exec(line);
    if (marker !== null) {
      if (fence === null) fence = marker[1][0];
      else if (marker[1][0] === fence) fence = null;
      out.push(null);
      continue;
    }
    out.push(fence === null ? line : null);
  }
  return out;
}

// ── the two markers, and the one thing that is true of both ────────────────────
//
// 🔒 **A marker is one string: the line a reader reads IS the line this scanner
// parses.** Both of these used to be HTML comments, which render to nothing — so
// the recipe that says how to reproduce a refusal was invisible to the only
// audience that needs it, and, worse, a block declared ABRIDGED read on the page
// as a complete transcript.
//
// ⛔ The fix is NOT a comment for the scanner and a sentence for the reader. Two
// copies of one fact drifting apart is the defect every gate in this section was
// written for — #415, #422 and #429 each found the same shape again — so a marker
// with a machine half and a reader half would be that defect, committed by the
// gate against it. There is exactly one form, an author writes it as prose, and
// this scanner reads the characters they wrote.
//
// ⚠️ A second ACCEPTED spelling is the same defect one step removed, so the
// comment form is gone rather than deprecated and the migration is total. What
// that costs, measured rather than implied: a marker is ONE line however long the
// sentence runs, the longest in this gallery being 198 characters in
// `gallery/look` against the 191 of the comment it replaced. So nothing about
// the source shape has moved; what has moved is that the line renders.

/** Escape a literal so it can stand inside a pattern — the markers are prose, and prose has dots in it. */
function literalPattern(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** A declaration shorter than this is not a reason, and a marker without a reason is refused. */
const TRANSCRIPT_REASON_MIN = 12;

/** One statement of a fenced block — a comment, a script, or a command. */
interface DocStatement {
  /** 1-based line of its first line. */
  line: number;
  text: string;
  comment: boolean;
}

/**
 * The statements of a fenced block.
 *
 * A statement runs to the end of its line unless a single quote is still open or
 * the line ends on a continuation, which is the whole of the shell this needs: a
 * document states a script as one `bun -e '…'` and nothing here nests.
 *
 * ⚠️ Comment lines come off BEFORE the quote count, and that is not tidiness.
 * §9.2's own label reads `# (a) INVERT ONE BAND: give the two far columns each
 * other's shift.` — one apostrophe — and a counter that read it would swallow
 * the script below into the comment and find no script at all.
 */
function docStatements(body: readonly string[], first: number): DocStatement[] {
  const out: DocStatement[] = [];
  let held: string[] = [];
  let at = first;
  let quotes = 0;
  for (let i = 0; i < body.length; i++) {
    const line = body[i];
    if (held.length === 0 && /^\s*#/.test(line)) {
      out.push({ line: first + i, text: line, comment: true });
      continue;
    }
    if (held.length === 0) at = first + i;
    held.push(line);
    quotes += (line.match(/'/g) ?? []).length;
    if (quotes % 2 !== 0 || /\\$/.test(line)) continue;
    if (held.join('\n').trim() !== '') out.push({ line: at, text: held.join('\n'), comment: false });
    held = [];
  }
  if (held.length > 0 && held.join('\n').trim() !== '') out.push({ line: at, text: held.join('\n'), comment: false });
  return out;
}

/**
 * The lead that makes a line a sealed-subtree marker — what a reader reads, and
 * the whole of what this scanner keys on. The reason is the rest of the line.
 *
 * ⚠️ A function rather than a `const`, for the reason `docScratchPrefix` above
 * is one: this region is appended AFTER `main()` is called, so a module-level
 * binding here is in its temporal dead zone when the suite runs.
 */
function sealedSubtreeLead(): string {
  return '**A sealed subtree:**';
}

/** The lead, and whatever an author wrote after it — which has to be a reason. */
function sealedSubtreeLine(): RegExp {
  return new RegExp(`^${literalPattern(sealedSubtreeLead())}[ \\t]*(.*?)[ \\t]*$`);
}

/**
 * Which directories a marker seals, and every way a marker can be wrong.
 *
 * A marker seals the directory of the file it sits in, and everything below it,
 * so a run that lands tomorrow needs no action. It has to sit in the file's
 * header — `CURRENCY_HEADER_LINES`, the same window the dated-record marker
 * uses — because a declaration buried at the bottom of a long page is one the
 * reader it is written for will not meet.
 */
function sealedSubtrees(docs: Map<string, string>): {
  prefixes: Array<{ where: string; prefix: string; reason: string }>;
  faults: string[];
} {
  const prefixes: Array<{ where: string; prefix: string; reason: string }> = [];
  const faults: string[] = [];
  for (const [path, text] of docs) {
    const lines = text.split('\n');
    lines.forEach((line, i) => {
      const found = sealedSubtreeLine().exec(line);
      if (found === null) return;
      const where = `${path}:${i + 1}`;
      if (i >= CURRENCY_HEADER_LINES) {
        faults.push(
          `${where}  opens with \`${sealedSubtreeLead()}\` below the header — a marker seals a subtree and a ` +
            `reader has to meet it, so it belongs in the first ${CURRENCY_HEADER_LINES} lines or nowhere`,
        );
        return;
      }
      if (found[1].length < TRANSCRIPT_REASON_MIN) {
        faults.push(
          `${where}  seals a subtree and gives no reason for it ("${found[1]}"): the ruling that seals a ` +
            'subtree is the whole of what makes the exclusion checkable, so it has to be named',
        );
        return;
      }
      const dir = dirname(path);
      prefixes.push({ where, prefix: dir === '.' ? '' : `${dir}/`, reason: found[1] });
    });
  }
  return { prefixes, faults };
}

export { CURRENCY_HEADER_LINES, linesOutsideFences, literalPattern, TRANSCRIPT_REASON_MIN, docStatements, sealedSubtreeLead, sealedSubtrees };
