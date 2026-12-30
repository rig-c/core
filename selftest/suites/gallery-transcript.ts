import { reportCase } from '../support/report.ts';
import { ROOT } from '../support/root.ts';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { readGallery } from './gallery-transcript/population.ts';
import { checkTranscriptMutants } from './gallery-transcript/mutants.ts';
import { checkIndexTags } from './gallery-transcript/index-tags.ts';
import { checkRefusals } from './gallery-transcript/refusals.ts';
import { checkFigures } from './gallery-transcript/figures.ts';

// ── the refusal half (issue #429) ───────────────────────────────────────────
//
// Everything above gates what a README quotes a GREEN run as printing, and
// #429 measured that it reaches no quoted REFUSAL at all — for two independent
// reasons. A refusal block carries no gutter tag and no record head to anchor
// on; and, the harder half, the command that prints it is not a command the
// README states, because reproducing a refusal needs a spec authored to be
// refused and the gallery's specs are authored to be correct. So the whole of
// the surface CLAUDE.md's first doctrine bullet calls the product was outside
// the gate: the wrap refusal's wording was changed in `src/compile.ts` with
// `gallery/look/README.md`'s verbatim quote left stale, and the suite ran green.
//
// 📌 **A refusal block states the edit that makes it**, on the line before the
// fence, in one sentence that cannot say anything else: a `from`, a `to`, the
// example spec they are replaced in, and the command that is then run.
//
// ⭐ **That sentence is written down exactly once** — `RECIPE_GRAMMAR` below —
// and everything else is generated from it: the pattern that parses an author's
// line, the shape a failure message shows them, and every probe GT05 builds. It
// is not spelled out again here, or in a message, or beside the marker, because
// the drift between two copies of one fact is the entire defect this family of
// gates exists to remove. `gallery/README.md` shows one filled in, and GT05
// checks that the one it shows parses and is a recipe a README really carries.
//
// It reads as prose because it renders as prose: the recipe is for the author
// who has to reproduce the refusal, and a recipe they cannot see is a recipe
// they do not have. ⚠️ The literal fields sit in code spans, which is what makes
// one string serve reader and scanner at once — so a field may not contain a
// backtick, and one that does faults by name rather than going quiet.
//
// ⛔ The bound such a declaration needs is a property of the GRAMMAR here, not a
// rule policed after the fact. There is no path in it — the file is
// `gallery/<example>/<rig|motion>.json` and the example has to be one this run
// discovered. There is no shell in it — the edit is a literal replace-all over
// that file's text into a temp directory the gate chooses, and the command is
// `bun cli.ts build` with the gate's own `--out`. A recipe that names anything
// else does not parse, and not parsing is a FAULT rather than a skip, so the
// grammar cannot be widened by writing something it does not accept.
//
// ⚠️ `build` is the only verb and that is deliberate: every refusal this gallery
// quotes is a `build` refusal, and a branch no data reaches is not a control —
// the reason `TC04` was deleted rather than kept. Widen it when a block needs it.
//
// ⭐ **The comparison is UNWRAPPED, and that is measured rather than chosen.**
// rigc prints a refusal on ONE line — the `local: false` message is 739
// characters of it — and every README wraps it to taste, `look` at about 110
// columns and `nod` at about 95. So the claim a block makes is not "these lines,
// in this order", which is what the green half checks; it is "this text, and the
// tool prints it as one line". The block's lines are trimmed and joined with a
// single space and the result must EQUAL a line the run printed. Equality and
// not prefix: an abridged quote is exactly the defect #423 found in
// `gallery/look`, and this rule's first run found two more of it.
//
// ⚠️ One normalisation, and only one: a `CompileError` attributed to an input
// file is printed with that file's `resolve()`d path in front of it, which is a
// different string on every machine and in every temp directory. The gate takes
// off exactly `${patched}: ` — the path of the file the recipe itself just
// wrote, so it is known rather than pattern-matched — and compares the rest
// character for character. A README therefore quotes such a message without a
// path, which is what `gallery/nod`'s wavelength block already did by hand.
//
// 🔒 **The recipe is not opt-in, or it would be the bypass.** The vocabulary a
// refusal announces itself with is DERIVED from these runs the way the gutter
// vocabulary is derived from the green ones: the error head at column 0
// (`rigc compile error`), and the gutter tags a refusal run prints that no green
// run does (which comes out as exactly `FAIL`). A block that opens on either and
// carries neither a recipe nor a declaration is a fault — it quotes a refusal
// and says nothing about how to make one.
//
// What that still leaves uncovered, stated rather than implied, because every
// clause of it was measured while writing this:
//
//  1. **`gallery/flex`'s three refusals are FRAGMENTS** — the body of a message
//     with `rigc compile error:` cut off the front — so nothing announces them;
//     and the edit behind two is not expressible as a literal replace-all (its
//     four `"generator"` lines are byte-identical, so no `from` selects one)
//     while the third needs the ART edited. Neither is a wording away.
//  2. **`docs/` quotes refusals too, and this scan is `gallery/` only.** Swept
//     2026-09-11, after issue #441: FIVE fenced refusal quotes live outside
//     the gallery — `README.md`, `docs/FACE.md`, `docs/INGEST.md`,
//     `docs/RIGGING.md`, and `bench/runs/2026-08-23-rung6-1/LOOP.md` — and
//     every unsealed one of them REPRODUCES.
//
//     ⚠️ This paragraph said EIGHT, then NINE, and said none of them was
//     reachable. Each reading was wrong, and the two corrections were the same
//     mistake twice: **"the spec is not in the tree" was read off the FILE
//     SYSTEM, and the specs were in the DOCUMENTS.** `README.md` spells `buoy`
//     out in its own fences, plates and all; `docs/RIGGING.md`'s Appendix does
//     the same for the rig behind its `A25` quote, down to the
//     `invariants.detached` edit that produces the file the quote names — and
//     that second one was still being called absent on the day the first had
//     already been measured, in a card whose whole subject is a claim nobody
//     re-derives. `docs/INGEST.md`'s `A00` quote reproduces from a command
//     stated in the fence above it, and `docs/FACE.md`'s `A39` quote from a
//     script over `gallery/portrait`, which is how it was caught printing a
//     triangle index the tool does not. The fifth is a landed run record,
//     sealed against editing by the ruling that seals every measure in
//     `bench/runs/` (#181), so the summarise remedy is forbidden there rather
//     than merely unattempted.
//
//     The four that really did come from specs nothing here contains are gone:
//     #441 replaced each with a summary of what the sentence says plus a
//     pointer to the `src/` module that builds it — which is all a transcript
//     nobody can rerun was ever worth. So the remainder is no longer a
//     mixture, and what it wants is a second grammar shape rather than a
//     declaration: a command stated ABOVE the block, which `docs/INGEST.md`
//     already satisfies while `README.md` and `docs/RIGGING.md` satisfy it
//     only as an Appendix a reader has to assemble. Whether the scan should
//     widen to take them is issue #468, which is measuring what that costs.
//  3. **A refusal quoted in running prose is out, and not for a reason this
//     rule could fix.** `docs/AUTHORING.md` quotes the `loop: true` wrap refusal
//     inside italics mid-sentence, with two backticks the author added around
//     `"loop": true`, and quotes another in a failure-map table CELL with
//     elisions and a U+2212 minus. Neither is a fenced block, so `galleryBlocks`
//     never sees either — they are #415's shape 2, left out there because a
//     quotation inside prose has nothing to anchor on. ⚠️ Note what that means
//     for the informal "a quote here may be abridged" convention the guide runs
//     on: it cannot become this file's declaration, because a declaration is an
//     escape FROM a check and shape 2 has no check to escape. Giving the guide
//     the marker first would leave it looking gated and not be — and now that
//     the marker renders, looking gated is what it would actually do.
//
//     🚨 **And shape 2 is where the damage turned out to be**, which is worth
//     stating here because this comment is where somebody deciding to widen a
//     gate will read. Issue #468 swept `docs/` to price exactly that widening
//     and declined it: the block grammar reaches 2 of the 18 green-anchored
//     blocks there, and — the deciding measurement — it catches **none** of the
//     stale ones the same sweep found. Of the defects that day, the two
//     heaviest were in shape 2 and no anchor rule could have reached either: an
//     `area` pair quoted at six sites across two files, reproducing at none,
//     with one of its two comparisons reversed in SIGN rather than merely
//     stale (#471); and a page's opening callout telling the reader to author
//     around a gap `A39` had half closed, on the page whose own §9.2 says so
//     (#472).
//
//     ⇒ The rule that falls out is not "widen the grammar" — the grammar is
//     already at its honest limit, and a quotation inside prose still has
//     nothing to anchor on. It is that **the fenced surface is the gated one,
//     so a figure that matters should be written INSIDE a fence, as a quote of
//     a stated command, or not written as a figure at all.** Both repairs #468
//     landed took the second road: two tallies were DELETED rather than
//     refreshed, because rigc prints no tally line and the number was arithmetic
//     wearing a transcript's clothes.
//
// ⚠️ **Cost, measured rather than guessed**, on the same footing as the green
// half's twenty runs: four recipe runs plus GT05's one deliberately-green probe,
// and they are cheap because they stop early — 0.29 s for a `CompileError`,
// which never reaches validation, and 0.56 s for the one that fails at `A39`
// after the whole gate has run. Each is memoised on the recipe's own text, so
// GT03's seventy-odd rescans add none.
//
// ⛔ And the rule this equality deliberately does NOT relax: markdown the author
// added inside the fence — the emphasis in case 3 is two characters of it — is a
// difference from what the tool printed and faults as one. Normalising markdown
// until things match is the knob that eventually swallows a real drift, so a
// fenced quote carries the tool's characters and nothing else.

function runGalleryTranscriptSuite(): number {
  console.log('\n── what a gallery README QUOTES the tool as printing (issue #415) ──');
  let bad = 0;
  const say = (name: string, ok: boolean, detail: string, why: string): void => {
    bad += reportCase(name, ok, detail, why);
  };

  const root = ROOT;
  const galleryRoot = join(root, 'gallery');
  if (!existsSync(galleryRoot)) {
    console.log('  INFO  no gallery/ directory, so no quoted transcript was checked in this run.');
    return bad;
  }
  const gallery = readGallery(galleryRoot, say);
  checkTranscriptMutants(gallery);
  checkIndexTags(gallery);
  checkRefusals(gallery);
  checkFigures(gallery);
  return bad;
}

export { runGalleryTranscriptSuite };
