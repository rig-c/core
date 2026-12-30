import { transcriptAnchorField, transcriptIndent } from '../../support/transcript-readers.ts';

/**
 * The anchor RULES — the ways a fence in a document is recognised as output the
 * tool prints. The declaration marker is deliberately not among them: it names
 * a block the tool CANNOT print, and a declared block leaves this scan through
 * its own branch before either the verified list or the HOLE list, so it can
 * never be part of what a run reaches.
 *
 * ⭐ The reach floors are one per entry here rather than one on their sum, and
 * that is the whole reason this is a list rather than three literals at the
 * floor table: a fourth rule cannot be added to the union without appearing in
 * the population those floors iterate, because the union is derived from this.
 */
export function docsAnchorRules(): readonly ('tag' | 'head' | 'rule' | 'header')[] {
  return ['tag', 'head', 'rule', 'header'];
}

/**
 * The fourth anchor rule's shape: a **report header**, the bare `rigc <verb>`
 * line seven commands open their report on (issue #887).
 *
 * ⭐ Shape-only, for the reason `TRANSCRIPT_SECTION_RULE` is: the header carries
 * no data — it names the verb and nothing else — so it is the same string
 * however stale the block beneath it goes, which is the qualifier every anchor
 * here is held to. It is read off the first FIELD rather than the whole line so
 * the adrift plant, which keeps the field and rewrites the rest, leaves it
 * anchored, exactly as it leaves a tag or a head.
 *
 * ⚠️ **Why a shape and not a vocabulary**, since the brief this was built from
 * asked for the second: `pose`'s tags could only enter the vocabulary from a
 * gallery example stating a `pose` run, and none can state one honestly. The
 * vocabulary's runner synthesises `build` and `explain` from the example's name
 * and runs nothing a README writes; `pose` places every PNG in `--images`, and
 * the gallery ships no directory holding one part; and measured over the
 * nearest candidate — `gallery/squash`'s sixteen parts against its own frame 0
 * — it took 32 s of CPU and placed **0 of 16** under the default window. The
 * header needs none of that, reaches `render`, `diff`, `check` and `vote`
 * blocks the vocabulary never could, and brings no tag with it, so `FAIL` —
 * the tag the refusal half derives by subtraction — cannot ride in on it.
 */
function docsQuoteHeaderField(): RegExp {
  return /^rigc [a-z][a-z-]*$/;
}

/** A block opening on a report header with at least one line of that report hanging under it. */
export function docsQuoteHeaderAnchored(body: string[]): boolean {
  if (!docsQuoteHeaderField().test(transcriptAnchorField(body[0]))) return false;
  let next = 1;
  while (next < body.length && body[next].trim() === '') next++;
  return next < body.length && transcriptIndent(body[next]) > transcriptIndent(body[0]);
}

/**
 * Which shape only rigc's output opens on, for a block no anchor rule reached —
 * or null. The whole of issue #887's first defect is what this returns.
 *
 * 🚨 **A transcript that loses every anchor used to leave the population
 * without a word**, and five `pose` blocks went stale at #719 that way: none
 * was among the unreachable, and their page was not among the pages. So a block
 * that opens on the gutter's own `..` mark, or on a bare report header with
 * nothing under it, is COUNTED — as unreachable, with this shape as its reason
 * — and never compared, because a `..` line carries data and anchoring on one
 * is the loose anchor issue #422 forbids. What it buys is not a gate on the
 * block; it is that the summary can no longer hide one.
 */
export function docsQuoteTranscriptShape(body: string[]): string | null {
  const field = transcriptAnchorField(body[0]);
  if (field === '..') return 'the `..` gutter mark every rigc report prints';
  if (docsQuoteHeaderField().test(field)) return `\`${field}\`, a report header, with no line of its report under it`;
  return null;
}

/** How a block was found: by one of the anchor rules, by its declaration alone, or by its shape alone. */
type DocsQuoteAnchor = ReturnType<typeof docsAnchorRules>[number] | 'declared' | 'shape';

/** One block of a document this gate can see, with how it was found. */
export interface DocsQuoteBlock {
  file: string;
  /** 1-based line of the opening fence. */
  line: number;
  body: string[];
  anchor: DocsQuoteAnchor;
  declared: string | null;
}

/** One rigc invocation a document states, and whether this runner can run it. */
export interface DocsQuoteCommand {
  file: string;
  line: number;
  /** As the page spells it, whitespace collapsed — what a failure detail has to name. */
  text: string;
  argv: string[];
  /** Index of `--out` in `argv`, or -1. Its value is the one thing the runner supplies. */
  outAt: number;
  /**
   * Which shape of unrunnable this is, or `null` for one that runs.
   *
   * ⭐ A field rather than a reading of the sentence, because `DQ01` reports the
   * out-of-reach set by KIND: 116 of them are stated in this tree, so spelling
   * each one out would bury the per-block reasons the floor is actually for
   * under a page of prose nobody reads. The kinds are the derivation's own
   * branches, so a branch that stops being taken shows up as a zero.
   */
  kind: 'elided' | 'placeholder' | 'quoted' | 'absolute' | 'absent' | 'untracked' | null;
  /** Why it is not run, in one sentence, or null. */
  reason: string | null;
  /** True when the reason is a path the tree deliberately does not track — a HOLE, not an absence. */
  hole: boolean;
}

/** What one pass over the tree found. */
export interface DocsQuoteScan {
  found: number;
  byTag: number;
  byHead: number;
  byRule: number;
  byHeader: number;
  byDeclared: number;
  /** Counted by the shape it opens on, with no anchor rule behind it — never compared (issue #887). */
  byShape: number;
  verified: Array<{ where: string; command: string; lines: number; anchor: DocsQuoteBlock['anchor'] }>;
  /**
   * Declared unreproducible, and whether this run actually COMPARED it.
   *
   * ⭐ The flag is what makes the declaration-removal plant two-sided rather
   * than a formality: a declaration on a compared block is load-bearing, and
   * taking it off has to go red; a declaration on a block nothing here can
   * reach carries no gate, and taking it off has to change nothing. The pair
   * only means something if the two are told apart, and they are told apart by
   * the same value that decides the fault.
   */
  declared: Array<{ where: string; reason: string; compared: boolean }>;
  /**
   * Anchored, and the material its page's commands read is not on this disk.
   *
   * ⭐ Carries its anchor for the same reason `verified` does: what a run
   * reaches is verified PLUS these, and the floor on that is stated per anchor
   * rule. A corpus that is not fetched moves a block from one list to the
   * other without changing which rule found it, which is what lets the floor
   * be the same on a fresh clone as it is in CI.
   */
  holes: Array<{ where: string; why: string; anchor: DocsQuoteAnchor }>;
  /**
   * Anchored, not verified, not declared — and `compared` says which of the two
   * very different things that is. `false` is an illustration: its first line is
   * its own, nothing was measured against it, and the fault rule may never reach
   * it. `true` is a block a run DID print the first line of, which diverged and
   * declared nothing — a fault, and it is listed here as well because the fault
   * says the tree is wrong while this list says what the run measured.
   */
  unreachable: Array<{ where: string; why: string; compared: boolean }>;
  /** Blocks a sealed marker took out of the population, by the marker that took them. */
  excluded: Array<{ where: string; sealedBy: string }>;
  faults: string[];
}
