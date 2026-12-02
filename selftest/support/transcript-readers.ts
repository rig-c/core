import { runCli } from './run-cli.ts';
import { literalPattern } from './doc-text.ts';

// ---------------------------------------------------------------------------
// the gallery READMEs quote real command output (issue #415)
// ---------------------------------------------------------------------------
//
// ⭐ **Why this suite exists.** The currency gate above holds a doc's claims
// ABOUT the tool to the tool. This is the same class one surface over, and the
// surface is the one this project's audience actually reads: an agent that has
// never seen a rig opens `gallery/<name>/README.md` to learn what a run looks
// like, and a fenced block that no longer matches the tool is a wrong answer
// handed to exactly the reader who cannot check it.
//
// 🚨 It bit twice in one night. [#412](https://github.com/rig-c/core/issues/412)
// added one line and one suffix to what `build` prints for a depth mesh, and
// `gallery/look/README.md` — which quotes that block — went stale the moment it
// landed. Nothing went red. [#407](https://github.com/rig-c/core/issues/407)
// then regenerated the same README from a worktree that predated #412, so it
// landed stale again, and again nothing went red. A block repaired by hand is a
// block that will be stale again.
//
// The gap was visible rather than theoretical because these files are already
// HALF gated: `LS03` reads every gallery README and asserts that every
// *invocation* they ship is a measurement the tool will actually take. The
// commands were derived; the output beside them was not.
//
// **Scope: shape 1 of the three issue #415 names, deliberately.** A fenced block
// that is a transcript of a command the same README states. Left out on purpose,
// so a later reader knows the boundary was chosen and not missed: figures quoted
// in running prose (shape 2), and numbers that are arithmetic ABOUT the example
// rather than output of it (shape 3 — `selftest.ts` still carries one of those
// by hand, the `96 · cos(π/8) = 88.7 > 80` comment on `FAN_RIM_COVERING`).
//
// **How a block and its command are decided to belong together.** By its first
// line naming a record the run prints, and there are two ways a rigc report
// names one. Neither is a list written here — both are collected from the output
// of the runs themselves, so a name rigc stops printing stops being an anchor,
// and the floor below is what makes that loud instead of silent.
//
//  1. **A tag at rigc's own report gutter** — `MESH`, `DEFORM`, `MEMBER`, `PHYS`,
//     `PASS`, `SKIP`, `PROF`.
//  2. **The field a record head names itself with**, for the parts of the report
//     that are a tree rather than a gutter — `explain`'s `animations` and
//     `path constraints` sections, where a record is named `default/head/head.deform`
//     or `t=0.6` or `path constraints` and its detail hangs off it by indent.
//     A **record head** is derived, not described: a line the run prints with at
//     least one line deeper than it hanging off it — an interior node of the
//     report's own tree. Everything up to the first column gap is the anchor; the
//     rest of the line is content and is checked as content. (Issue #422.)
//
// 🚨 **Rule 2 is an addition to rule 1, and it must not become a relaxation of
// it.** The anchor has to be something that does NOT change when the block goes
// stale — the whole defect is that the block's CONTENT drifted. What keeps rule 2
// honest is the interior-node qualifier: a report's LEAF lines are the figures,
// so an anchor on one goes silent exactly when it goes stale, and that is the one
// failure this class cannot afford. ⚠️ Measured on this tree rather than argued:
// the stated runs print 340 indented
// `moved`/`area`/`stretch`/`winding`/`frame`/`skipped` rows (25 flex, 100 look,
// 168 nod, 28 portrait, 19 squash) and rule 2 reaches **none** of them, because
// none has anything hanging off it; over all 59 plain fenced blocks in the
// gallery it reaches 15, 9 of which rule 1 already had, so what it adds is
// exactly the 6 rule 1 cannot reach and nothing else. GT03 plants the loss of
// the anchor on every verified block under whichever rule found it, and requires
// that it fault NOTHING — a block that stops being a block is what the floor is
// for, not what a fault is for.
//
// What that leaves uncovered inside shape 1, stated rather than implied: blocks
// that are output of a different program altogether (`gallery/loop_seam.ts`, an
// example's `make_parts.ts`, a `bun -e` snippet). ⚠️ Two of the six that rule 2
// brought in were STALE when this suite was written — `nod`'s and `portrait`'s
// both still read `bezier[4]` on a hold segment that #376 taught the tool to
// emit as `stepped` — so that class was a real gap and not a theoretical one.
//
// 📌 **A block a run cannot reproduce declares itself**, the way a dated snapshot
// drops out of the currency gate: one line before the fence, opening on
// `DECLARATION_LEAD` below and giving its reason as the rest of that line —
// spelled once, there, for the reason the recipe grammar is. Every block that
// needs it is the same shape — lines lifted out of a run that does not print
// them adjacent, or a run cut short with an ellipsis. ⛔ No count of them here:
// `GT01` prints the declared set with each block's reason, and a tally beside it
// would be a hand-kept copy of a figure the run takes. One stood here and had
// drifted by one before anybody re-read it.
//
// ⭐ **And that line RENDERS**, which is the half of it a reader needs. This
// marker was an HTML comment, so a block the gate knew to be ABRIDGED read on
// the page as a complete transcript: not merely hidden — misleading. The recipe
// below had the same shape of defect the other way round, being the one thing on
// the page its reader would most want and the one thing they could not see.
//
// The reason is required (a marker with nothing after the lead is
// refused, as CUR01 refuses a `dated-record` marker with no date), the declared
// set is reported so it cannot grow quietly, and a declaration on a block that
// DOES reproduce is a fault — otherwise the marker would be a way to switch the
// gate off. A declaration also brings a block IN, for a block neither anchor
// rule can reach. ⚠️ Two declared blocks used to be in on that footing alone,
// because the tag anchor could not reach an `explain` record head; rule 2 reaches
// both of them now, so what still keeps them out of `verified` is the thing their
// declaration actually says — they are abridged, and an abridged block is not a
// contiguous run of anything.
//
// ⚠️ **Cost, measured rather than guessed.** The pool is one subprocess per
// stated command per example: `build` for all seven, `explain` for the six whose
// README names it, `build --profile rig-play` for the seven that mention that
// profile. Twenty runs, 6–18 s of wall clock depending on what else the machine
// is doing. It is NOT taken from `GALLERY_EXAMPLE_IS_GREEN`'s in-process
// `compile()` + `validate()`, which is the cheaper thing sitting right there:
// those lines are printed by `cli.ts`, so reading them out of the library would
// be the report agreeing with the report, and a change to the PRINTER — which is
// exactly what #412 was — would go unseen.
//
// The comparison is fair at all because emit is deterministic (`A18`) and every
// figure in these blocks is a function of the tree.

/** One fenced block of a gallery README, with the declaration that may precede it. */
interface GalleryBlock {
  /** 1-based line number of the opening fence. */
  line: number;
  /** The fence's info string — `json`, `sh`, or empty for a plain block. */
  info: string;
  /** The block's body, verbatim. */
  lines: string[];
  /** The reason the declaration above the fence gives, if there is one. */
  declared: string | null;
  /** The sentence the recipe above the fence states, unparsed, if there is one. */
  recipe: string | null;
}

/**
 * The lead that makes a line a declaration — what a reader sees, and the whole of
 * what the scanner keys on. The reason is the rest of the line, verbatim.
 */
const DECLARATION_LEAD = '**No run reproduces this:**';
/** The escape hatch, and the lookback that finds it: the line above the fence, blank lines allowed. */
const TRANSCRIPT_DECLARATION = new RegExp(`^${literalPattern(DECLARATION_LEAD)}[ \\t]*(.*?)[ \\t]*$`);
const TRANSCRIPT_DECLARATION_LOOKBACK = 3;

/** `  TAG  ` — how every record and every verdict rigc prints begins, at the report gutter. */
const TRANSCRIPT_GUTTER = /^ {2}([A-Z][A-Z\d_]{1,9}) {2}\S/;
/** The same tag on a block's first line, where the gutter has already been taken off. */
const TRANSCRIPT_BLOCK_TAG = /^([A-Z][A-Z\d_]{1,9}) {2}\S/;
/**
 * A **section rule** — the third thing a block can open on, and the one printed
 * structure that carries no data at all: `── summary ──`,
 * `── heavy — candidate animation "heavy", 12 fps ──`.
 *
 * 🔒 The glyph run IS the anchor, deliberately, and not the words between the
 * rules. That is the strongest form of the qualifier rule 2 is held to — *the
 * anchor has to be something that does NOT change when the block goes stale* —
 * because a rule's drawing is the same string whatever the figures beneath it
 * do. ⚠️ Anchoring instead on the rules the runs are observed to PRINT was
 * measured and rejected, and the control is what rejected it: it reaches the
 * same reproducing block and no illustration, which looks tighter, and then the
 * adrift plant shows why it may not ship — under it the anchor IS the content,
 * so a first line edited away stops matching and the block leaves the
 * population silently instead of staying anchored and unreachable. That is the
 * relaxation rule 2's own header forbids, and the shape-only form is the one
 * that satisfies it.
 */
const TRANSCRIPT_SECTION_RULE = /^\s*─{2,}/;

/** How far in a report line sits — the only structure the tree half of a report has. */
function transcriptIndent(line: string): number {
  return line.length - line.trimStart().length;
}

/**
 * The field a report line names its record with: everything up to the first
 * column gap.
 *
 * ⭐ This is the SAME split the gutter tag is, generalised. A `DEFORM  idle  …`
 * line names its record `DEFORM` and the rest is content; an
 * `explain` timeline head names its record `default/head/head.deform` and the
 * `3 key(s)` beside it is content. Taking only the first field is what keeps the
 * anchor off the figures — a key count moving has to be a FAULT, not a silent
 * unanchoring.
 */
function transcriptAnchorField(line: string): string {
  return line.trimStart().split(/ {2,}/)[0];
}

/**
 * Every record head a run prints, by the field it names itself with.
 *
 * 🔒 A record head is an INTERIOR NODE of the report's own tree: a line with at
 * least one line hanging deeper off it. That qualifier is the whole of what keeps
 * this rule from being the loose anchor issue #422 forbids — a report's leaves
 * are its figures, and an anchor on a figure goes quiet on exactly the edit it
 * exists to catch. Derived from the run, never listed: a head rigc stops printing
 * stops being an anchor, and GT01's floor is what makes that loud.
 */
function transcriptRecordHeads(lines: string[]): Set<string> {
  const heads = new Set<string>();
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].replace(/\s+$/, '');
    if (line.trim() === '') continue;
    let next = i + 1;
    while (next < lines.length && lines[next].trim() === '') next++;
    if (next >= lines.length) continue;
    if (transcriptIndent(lines[next]) <= transcriptIndent(line)) continue;
    heads.add(transcriptAnchorField(line));
  }
  return heads;
}

/**
 * Does this block open on a record head, and carry at least one line of that
 * record's detail?
 *
 * The second half is not decoration: a head is a line something hangs off, so a
 * block quoting a head with nothing under it is not quoting a record. Requiring
 * the block to have that shape too is what stops the rule reaching a one-line
 * quotation whose first field happens to collide with a head's.
 */
function transcriptHeadAnchored(body: string[], heads: Set<string>): boolean {
  let next = 1;
  while (next < body.length && body[next].trim() === '') next++;
  if (next >= body.length) return false;
  if (transcriptIndent(body[next]) <= transcriptIndent(body[0])) return false;
  return heads.has(transcriptAnchorField(body[0]));
}

/** The lead that makes a line a recipe. The sentence after it is `RECIPE_SHAPE`. */
const RECIPE_LEAD = '**Reproduce it:**';
/** The lead, and the sentence after it: which edit to a gallery spec prints this block. */
const REFUSAL_RECIPE = new RegExp(`^${literalPattern(RECIPE_LEAD)}[ \\t]*(.*?)[ \\t]*$`);

function galleryBlocks(text: string): GalleryBlock[] {
  const raw = text.split('\n');
  const out: GalleryBlock[] = [];
  let open: GalleryBlock | null = null;
  let fence: string | null = null;
  raw.forEach((line, i) => {
    const marker = /^ {0,3}(```+|~~~+)(.*)$/.exec(line);
    if (marker !== null) {
      if (open === null) {
        fence = marker[1][0];
        let declared: string | null = null;
        let recipe: string | null = null;
        // ⚠️ A marker does not stop the lookback, ordinary prose does — and
        // a marker IS prose now, so the two are told apart by the lead
        // each opens with and by nothing else. The two markers can be stacked,
        // and GT03 stacks them on purpose: a declaration above a block that
        // already carries a recipe, to show that declaring a reproducing block
        // away is still a fault. Breaking on the first marker found would
        // silently take the recipe off instead, and the plant would pass by
        // going quiet.
        for (let k = i - 1; k >= 0 && k >= i - TRANSCRIPT_DECLARATION_LOOKBACK; k--) {
          const found = TRANSCRIPT_DECLARATION.exec(raw[k]);
          if (found !== null) {
            if (declared === null) declared = found[1];
            continue;
          }
          const cooked = REFUSAL_RECIPE.exec(raw[k]);
          if (cooked !== null) {
            if (recipe === null) recipe = cooked[1];
            continue;
          }
          if (raw[k].trim() !== '') break;
        }
        open = { line: i + 1, info: marker[2].trim(), lines: [], declared, recipe };
      } else if (marker[1][0] === fence) {
        out.push(open);
        open = null;
        fence = null;
      }
      return;
    }
    if (open !== null) open.lines.push(line);
  });
  return out;
}

/**
 * Strip the blank edges and the common left margin, and nothing else.
 *
 * READMEs re-indent a quoted report to taste — `gallery/flex` keeps none of the
 * two-space gutter, `gallery/look` keeps all of it — so the margin is not part of
 * the claim. What IS part of it is the relative indentation inside the block,
 * which is how a record's continuation lines hang off it, so only the margin
 * every line shares comes off.
 */
function transcriptBody(lines: string[]): string[] {
  const body = lines.map((line) => line.replace(/\s+$/, ''));
  while (body.length > 0 && body[0] === '') body.shift();
  while (body.length > 0 && body[body.length - 1] === '') body.pop();
  if (body.length === 0) return [];
  const margin = Math.min(...body.filter((line) => line !== '').map((line) => line.length - line.trimStart().length));
  return body.map((line) => (line === '' ? '' : line.slice(margin)));
}

/** One command a README states, and what it printed. */
interface TranscriptRun {
  /** As the README spells it, which is what a failure detail has to name. */
  command: string;
  lines: string[];
  status: number | null;
  /** Trimmed line text → the offsets it occurs at, built on first use by `anchorsIn`. */
  anchors?: Map<string, number[]>;
}

/** Does the README state this command at all? `bun cli.ts explain`, `rigc explain`, or a bare `explain`. */
function readmeStates(readme: string, verb: string): boolean {
  return new RegExp(`(?:bun cli\\.ts|rigc)\\s+${verb}\\b|\`${verb}\``).test(readme);
}

/**
 * Run every command this example's README states, over the example's own spec.
 *
 * The third is what keeps a `--profile rig-play` verdict from being reported
 * stale: under the default profile those rules print `PROF`, not `PASS`, so a
 * README quoting the opt-in run would have nothing to match against.
 */
function transcriptRunsFor(example: string, readme: string, outDir: string): TranscriptRun[] {
  const spec = [
    '--rig',
    `gallery/${example}/rig.json`,
    '--motion',
    `gallery/${example}/motion.json`,
    '--out',
    outDir,
  ];
  const wanted: Array<[string, string[]]> = [['build', ['build', ...spec]]];
  if (readmeStates(readme, 'explain')) wanted.push(['explain', ['explain', ...spec]]);
  if (readme.includes('rig-play')) {
    wanted.push(['build --profile rig-play', ['build', ...spec, '--profile', 'rig-play']]);
  }
  return wanted.map(([command, argv]) => {
    const result = runCli(argv);
    return { command, lines: `${result.stdout}${result.stderr}`.split('\n'), status: result.status };
  });
}

/** The lines of a run whose trimmed text is `head`, indexed once per run. */
function anchorsIn(run: TranscriptRun, head: string): number[] {
  if (run.anchors === undefined) {
    run.anchors = new Map<string, number[]>();
    run.lines.forEach((line, i) => {
      const key = line.trimStart().replace(/\s+$/, '');
      const at = run.anchors?.get(key);
      if (at === undefined) run.anchors?.set(key, [i]);
      else at.push(i);
    });
  }
  return run.anchors.get(head) ?? [];
}

/**
 * The line the tool prints that comes closest to one a README claims it prints.
 *
 * Only reached when nothing anchors, which is the case where "no command prints
 * this" is true and useless — `gallery/flex`'s roster had gained an
 * `attachments=[…]` column, so every line was wrong from the same character on,
 * and naming that character is the whole difference between a detail somebody
 * can act on and one they have to go bisect by hand.
 */
function nearestPrintedLine(want: string, runs: TranscriptRun[]): { command: string; line: string } | null {
  let best: { command: string; line: string; shared: number } | null = null;
  for (const run of runs) {
    for (const raw of run.lines) {
      const line = raw.trimStart().replace(/\s+$/, '');
      let shared = 0;
      while (shared < line.length && shared < want.length && line[shared] === want[shared]) shared++;
      if (shared > 0 && (best === null || shared > best.shared)) best = { command: run.command, line, shared };
    }
  }
  return best === null ? null : { command: best.command, line: best.line };
}

/**
 * The three ways a quoted transcript goes stale, planted on EVERY block this
 * suite verifies rather than on one chosen by hand (issue #415's red-first bar).
 *
 * ⭐ Structural, no literal: the figure to bump is found by walking for the last
 * digit run, the line to drop is an interior one, and the suffix is a token
 * nothing prints. That is the same rule the fixture mutants obey — reintroducing
 * a measured number here is how a suite stops being runnable when the numbers
 * move. Each returns `null` where it does not apply, and a block only one line
 * long has no interior to drop.
 */
const TRANSCRIPT_PLANTS: Array<{ name: string; plant: (lines: string[]) => string[] | null }> = [
  {
    name: 'a figure the tool prints, changed by one',
    plant: (lines) => {
      for (let i = lines.length - 1; i >= 0; i--) {
        const digits = [...lines[i].matchAll(/\d+/g)];
        if (digits.length === 0) continue;
        const last = digits[digits.length - 1];
        const bumped = String(Number(last[0]) + 1);
        const next = [...lines];
        next[i] = `${lines[i].slice(0, last.index)}${bumped}${lines[i].slice(last.index + last[0].length)}`;
        return next;
      }
      return null;
    },
  },
  {
    name: 'a line the tool prints, dropped',
    plant: (lines) => (lines.length < 3 ? null : [...lines.slice(0, 1), ...lines.slice(2)]),
  },
  {
    name: 'a suffix the tool does not print, appended',
    plant: (lines) => [...lines.slice(0, -1), `${lines[lines.length - 1]} and a bit more`],
  },
];

/**
 * Take the block's ANCHOR off its first line — whichever of the two rules found
 * it — and nothing else.
 *
 * ⛔ This plant is the one that has to fault NOTHING. A block that stops being
 * recognisable does not go red, it goes quiet, and GT01's floor is the only thing
 * that sees it. The first two rules anchor on the first field of the first line,
 * so one edit serves both: flip the case of its first letter. `DEFORM` becomes
 * `dEFORM`, which no run prints at the gutter; `t=0.6` becomes `T=0.6`, which no
 * run prints as a record head. Structural, no literal — and it deliberately
 * leaves the rest of the line alone, so what is being demonstrated is the loss of
 * the ANCHOR rather than a content edit that would fault for the ordinary reason.
 *
 * 🚨 **A section rule needs its own edit, and finding that out is the whole of
 * what the third rule cost.** Its anchor is the glyph run and not a letter, so
 * the case flip lands on the WORD between the rules — `── summary ──` becomes
 * `── Summary ──`, which is still a section rule, still anchored, and the plant
 * reports a block that would not go quiet. That the existing control caught it
 * rather than passing over it is the argument for having written the control at
 * all: breaking the leading glyph is what takes the anchor off here.
 *
 * Returns `null` for a first field with no letter in it, which the caller counts
 * rather than skips: a plant that cannot be made is not a plant that passed.
 */
function transcriptWithoutItsAnchor(lines: string[]): string[] | null {
  const first = lines.findIndex((line) => line.trim() !== '');
  if (first < 0) return null;
  const line = lines[first];
  const margin = transcriptIndent(line);
  if (TRANSCRIPT_SECTION_RULE.test(line)) {
    const next = [...lines];
    next[first] = `${line.slice(0, margin)}-${line.slice(margin + 1)}`;
    return next;
  }
  const at = transcriptAnchorField(line).search(/[A-Za-z]/);
  if (at < 0) return null;
  const letter = line[margin + at];
  const flipped = letter === letter.toLowerCase() ? letter.toUpperCase() : letter.toLowerCase();
  const next = [...lines];
  next[first] = `${line.slice(0, margin + at)}${flipped}${line.slice(margin + at + 1)}`;
  return next;
}

export { DECLARATION_LEAD, TRANSCRIPT_DECLARATION, TRANSCRIPT_DECLARATION_LOOKBACK, TRANSCRIPT_GUTTER, TRANSCRIPT_BLOCK_TAG, TRANSCRIPT_SECTION_RULE, transcriptIndent, transcriptAnchorField, transcriptRecordHeads, transcriptHeadAnchored, RECIPE_LEAD, REFUSAL_RECIPE, galleryBlocks, transcriptBody, transcriptRunsFor, anchorsIn, nearestPrintedLine, TRANSCRIPT_PLANTS, transcriptWithoutItsAnchor };
export type { GalleryBlock, TranscriptRun };
