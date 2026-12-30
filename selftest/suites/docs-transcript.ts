import { reportCase } from '../support/report.ts';
import { collectTranscripts } from './docs-transcript/collect-transcripts.ts';
import { coverage } from './docs-transcript/coverage.ts';
import { scannerMutants } from './docs-transcript/scanner-mutants.ts';
import { reachFloors } from './docs-transcript/reach-floors.ts';
import { sliderRanges } from './docs-transcript/slider-ranges.ts';
import { setupAndElision } from './docs-transcript/setup-and-elision.ts';

// ---------------------------------------------------------------------------
// the transcripts `docs/` and `README.md` quote, held to the commands those
// pages state (issue #468)
// ---------------------------------------------------------------------------
//
// ⭐ **Why this suite exists, and why it is not `GT01`–`GT06` with a wider
// glob.** The gallery gate holds a `gallery/*/README.md` block to a command that
// README states, and #429 drew its boundary at `gallery/` deliberately. Issue
// #468 priced widening it, ruled **no gate**, and was **reopened the same day**
// because the ruling was wrong in a way worth keeping: the report's
// recommendation said no stale block sat in the reachable set, while the
// report's own per-block table classified two that did — `docs/FACE.md`'s
// `DEFORM … key 1 t=0.620000` (**"does not reproduce"**, and reachable) and
// `docs/LADDER.md`'s `bench 3` (called unreachable while being described as
// reproducing for 38 of its 57 lines, which is not unreachable, it is failing).
// Both were then found by hand and repaired by hand (#473, #480). Removing that
// loop is the whole of what this suite is for.
//
// 🚨 **The root defect was a classification that put "not reachable" and
// "currently failing" in one bucket**, so nothing here shares a bucket: a block
// is **verified**, **declared**, **a HOLE**, or **unreachable with its reason
// printed**, and those four are counted and named separately.
//
// **How the population is derived, and it is never a list.**
//
//  1. The universe is `git ls-files` filtered to markdown, minus `gallery/`,
//     which `GT01`–`GT06` already hold. The repository's own answer to what is
//     in the tree, so nothing is left out by a judgement made here.
//  2. A **plain** fenced block (no info string) is output — the same split
//     `galleryBlocks` already makes, where `json` and `bash` are source.
//  3. It is anchored the two ways the gallery anchors one, through the same
//     functions: a gutter tag in the vocabulary the runs print
//     (`transcriptBlockTag`), or a **record head** those runs print
//     (`transcriptHeadAnchored`) — an interior node of the report's own tree.
//     And a third the gallery has no use for: a **section rule**
//     (`TRANSCRIPT_SECTION_RULE`), a printed structure that carries no data, so
//     neither of the first two can see it.
//     And a fourth, for the same reason: a **report header**, the bare
//     `rigc <verb>` line `pose`, `render`, `diff`, `check`, `vote`, `preview`
//     and `chainfit` open on (`docsQuoteHeaderField`, issue #887). Because a
//     header names a verb and not a run, a block it found is COMPARED only
//     where a run also prints the line under it.
//  4. A plain fence that no rule anchors and that opens the way only rigc's
//     output opens — the `..` gutter, or a header with nothing under it — is
//     **counted** as unreachable with that shape as its reason, and never
//     compared (`docsQuoteTranscriptShape`). Before issue #887 it left the
//     population without a word, which is how five `pose` blocks went stale
//     at #719 with nothing on the summary line moving.
//
// ⚠️ **Rule 3 is here because a fence opening on one went stale for a week and
// a hand pass caught it** — `docs/LADDER.md`'s `bench 3` summary, whose last
// continuation row had been missing since the day it was written (#475, then
// repaired by hand in #480), sitting directly above the measure table this gate
// already watches. It was measured before it was written rather than argued
// for, and the measurement is the one #468's ruling asks for: **of the fences
// this rule newly reaches, how many can a run be laid against?** Most of that
// population is inside the seal and drops out there; of what is left, the
// summary above reproduces and the rest are illustrations whose first line no
// stated command prints, so they land in `unreachable` and can never reach a
// fault. `DQ01` prints both sides of that every run — the rule's own count at
// the gutter, the sealed set, and each unreachable block with its reason — so
// no figure of it is written here.
//
// 🔸 The risk the rule was checked for and does not run: a hand-drawn box
// diagram anchoring as if it were output. The tree has one, in `docs/MOTION.md`,
// and its fence opens on the pipeline line above the box rather than on the
// rule, so nothing reaches it. Were that to change it would land in
// `unreachable` beside the illustrations, which is the same containment rule 2's
// own false positive is held to.
//
// ⚠️ **Rule 2 needs record heads POOLED across examples, which the gallery
// suite refuses inside itself**, and that relaxation has a measured cost rather
// than a theoretical one: it anchors the `340 × 380 plate` table in
// `docs/FACE.md`, hand-drawn and not tool output in any sense, because `head` is
// a record head in another example's run. **The decision is that a false
// positive may land in `unreachable` and may never land in a fault**, which is
// exactly what it does
// here — it is printed with the reason "its first line is printed by no run".
// The relaxation is worth its false positive because rule 2 is what reaches
// `docs/LADDER.md`'s `bench 3` block, one of the two the reopening comment
// names, and `docs/AUTHORING.md`'s `deform` rollup.
//
// **The command pairing, derived and never told.** 🔒 A told-command table is
// the hand-maintained list this repository has a standing judgment about, and
// #468's first measurement rejected the whole gate partly on those grounds. So
// the pool for a document is **every rigc invocation that document states in a
// fence with an info string**, and everything that narrows it is a property of
// the invocation, printed by `DQ01` for each one that falls out:
//
//  1. it is elided (`…`) or carries a `<placeholder>` no command of its own
//     fence writes — a shape, not a command;
//  2. it reads an absolute path, which is outside this repository;
//  3. it reads a path the repository does not carry. Split in two, because the
//     two mean different things: a path **the tree deliberately does not
//     track** — the fetched corpus, a build product — is a **HOLE**, and any
//     other absent path is simply out of reach. That split is asked of git in a
//     throwaway repository holding this repository's own `.gitignore`, never of
//     the live tree: `git check-ignore examples/…` answers off today's disk, and
//     in the worktree this was written in it refused outright with *"beyond a
//     symbolic link"*.
//
// ⚠️ **`--out` is redirected into the round's own directory and nothing else
// is**, which is the same rule `DS01`'s runner obeys one surface over. Two
// consequences, both stated because both are limits: a block quoting the `--out`
// path back cannot verify (rigc prints it, and the runner's path is not the
// page's), and a later command in the **same fence** reading what `--out` wrote
// is given the runner's directory **only where the page wrote a
// `<placeholder>`**. Where the page names a real directory the runner may not
// write to, that later command is out of reach instead. ⭐ One override is a
// redirection; two is a different recipe — and the measured cost of the rule is
// exactly `docs/FACE.md`'s two `render` runs and one `preview`, **20.4 s of
// 22.2 s**, feeding no anchored block.
//
// ⭐ **A page with a `setup` fence is the exception, and it is one rule rather
// than a second recipe** (issue #887; the fences and the reasons are at
// `docsQuoteSetupTag`). Its setup runs first, in an overlay directory of the
// round's own, and its invocations run inside that overlay: `--out` writes
// there under the page's own name and a later command reads it back by that
// name, which is what a reader's shell does. Every other page is run exactly as
// above. The printed paths that come out of either are compared under one
// relaxation, a token-leading `…/` (`docsQuoteSameLine`).
//
// **The verdict, and the floor that makes a thin one honest.** #468's closing
// argument against this gate was that a small verified set *"buys the appearance
// of coverage"*. The answer is `GT01`'s own mechanism: a partial scan that
// **publishes its own coverage** is not what this family refuses to be, a
// **silent** one is. So `DQ01` states how many blocks were found, how many
// verified, how many are a HOLE and how many are unreachable **with the reason
// for each**, and a run that verifies nothing exits non-zero rather than
// printing green.
//
// 🚨 **What this gate does and what it deliberately still does not, and the
// line between them is one measurement.** `GT02` faults a gallery block that is
// anchored and does not reproduce. Since issue #482 that rule stands here too,
// **scoped to the blocks a stated run actually COMPARED**: a block whose first
// line a command of its own page prints, which then diverges and carries no
// declaration, is a fault by name.
//
// ⛔ It reaches no further, and the boundary is not a matter of taste. The
// anchored population splits in two, and `DQ01` prints which each block is:
//
//  1. **compared** — a stated run prints the block's first line, so a window of
//     that run was laid against it line for line and a divergence is a finding
//     about the BLOCK. Four blocks were in this class with nothing said about
//     them; all four now carry a declaration and their reasons are below.
//  2. **never compared** — the first line is the page's own, not the tool's,
//     and no window was ever laid against it. "It does not reproduce" is then a
//     statement about the pool rather than about the block, and there are a
//     dozen of them: mesh rosters over rigs this repository does not carry, a
//     depth study's `grid` line, a faded-slot `DEFORM` record illustrating a
//     spec nothing in the tree holds. A rule reaching those would open by
//     demanding a dozen document repairs, which is the outcome issue #468 spent
//     a whole card refusing.
//
// 🔒 One value in `scanDocsQuotes` decides both which sentence a block's report
// gets and whether its divergence faults, so the scope cannot drift into class
// 2 without the printed reason changing with it — and `DQ03` plants both sides:
// a declaration pulled off a compared block must go red, a first line sent
// adrift must stay quiet.
//
// ⭐ **What the four declarations say, because they were measured one at a time
// and two of them are not what this comment used to claim.** All four are
// abridgements or assemblies of REAL runs, and none is an invented example:
//
// ⛔ Each is named by what it holds and by no line number. `DQ01` prints the
// declared set with each block's own coordinate and the reason its page shows a
// reader, so a coordinate written down here would be a second copy of a figure
// the run already takes — and `CUR12` refuses the whole form.
//
//  - `docs/AUTHORING.md`'s `group members` legend and the `group "features"`
//    record, byte-for-byte out of `explain portrait`, which prints two
//    `bone "faceshift"` records between them. ⚠️ This comment said the record
//    was *invented over a rig that is not `portrait`* and it is not:
//    `gallery/portrait/motion.json` declares `features` with exactly those six
//    members and the tool prints the record verbatim.
//  - the same page's `deform` legend and `head/head` keys 0 and 1, then the
//    `WORST` rollup, with the run's other six `DEFORM` records cut from
//    between: `head/head` keys 2 and 3 and all four of `hair_bang/hair_bang`.
//  - the same page's one-line-per-verdict-kind block, assembled. The `PASS` and
//    the `PROF` are byte-exact from the `build` the page states at §3.4; the
//    `SKIP` is a real message cut at an ellipsis and printed only under
//    `--profile rig-play`, which this page states no command for; the `FAIL`
//    is invented — no green build prints one, and its mesh, vertex and sum are
//    the doctrine's own example values.
//  - `docs/FACE.md`'s `MEMBER` record — the same one the first of these quotes,
//    with the five derivation lines the run prints between its head and its rows
//    cut away.
//
// 🔒 **The sealed subtree.** Three landed run records under `bench/runs/` carry
// anchored output and [#181](https://github.com/rig-c/core/issues/181)
// forbids repairing any measure or reading in them; one of the three is
// anchored by the two rules above. A gate whose population contains a record
// nobody may touch is publishing a figure it cannot act on, so the subtree is
// excluded **derivably**: one rendered marker line in the header of the
// directory's own README, in the family this tree already has three of
// (`DECLARATION_LEAD`, `RECIPE_LEAD`, `DATED_RECORD_MARKER`). Its floors come
// with the family — the reason is required, the excluded set is printed so it
// cannot grow quietly, and **a marker that excludes no block at all is a
// fault**, which is what stops it becoming a way to switch the gate off.
//
// ⚠️ **Cost, measured rather than guessed.** The vocabulary has to come from
// runs, and this suite builds its own gallery pool through `transcriptRunsFor`
// rather than reaching into `runGalleryTranscriptSuite`'s locals: 20 runs,
// ~1.6 s. The documents' own pool is 15 more, ~1.1 s, of which `bench 3` and
// the build that feeds it are 90 ms — cheap, and worth it, because that block
// is one of the two this card was reopened for. Every plant below is free: the
// rescans re-read the runs already taken. **35 subprocesses, ~2.7 s.**
// ⚠️ **The two overlay pages cost more than the rest together** (issue #887),
// measured one page at a time on the same tree at a load average near 6: run
// the old way, `docs/MOTION.md` was 4 runs in 0.5 s and `docs/INGEST.md` 11 in
// 2.3 s; in their overlays they are 9 runs in 20.9 s and 16 in 13.8 s. The
// difference is what the overlay reaches — five `pose` searches, and the
// renders and the `check` whose output the pages quote — and it is the price of
// those blocks being compared at all.
// ⚠️ Deriving the vocabulary from the documents' OWN runs instead was built and
// **rejected on measurement**: it costs the same (3.1 s), it drags `FAIL` into
// the green vocabulary — the tag the refusal half derives by SUBTRACTION from
// it — and, decisively, it is corpus-dependent, so a fresh clone would silently
// anchor 119 heads instead of 205 and the population would shrink rather than
// report a hole.

function runDocsQuoteSuite(): { failures: number; holes: number } {
  console.log('\n── what `docs/` and `README.md` QUOTE the tool as printing (issue #468) ──');
  let bad = 0;
  const say = (name: string, ok: boolean, detail: string, why: string): void => {
    bad += reportCase(name, ok, detail, why);
  };

  const transcripts = collectTranscripts();
  coverage(say, transcripts);
  const rescans = scannerMutants(say, transcripts);
  reachFloors(say, transcripts, rescans);
  sliderRanges(say, transcripts);
  setupAndElision(say, rescans, transcripts);
  const { scan } = transcripts;

  return { failures: bad, holes: scan.holes.length };
}

export { runDocsQuoteSuite };
