import { floorProbes } from '../support/floor-probes.ts';
import { probeDetail, reportCase } from '../support/report.ts';
import { raisedBy } from '../support/plant-faults.ts';
import { runCli } from '../support/run-cli.ts';
import { ROOT } from '../support/root.ts';
import { harnessTemp } from '../support/harness-temp.ts';
import { existsSync, mkdtempSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  type GalleryBlock,
  DECLARATION_LEAD,
  TRANSCRIPT_DECLARATION,
  TRANSCRIPT_DECLARATION_LOOKBACK,
  TRANSCRIPT_GUTTER,
  TRANSCRIPT_BLOCK_TAG,
  transcriptAnchorField,
  transcriptRecordHeads,
  transcriptHeadAnchored,
  RECIPE_LEAD,
  REFUSAL_RECIPE,
  galleryBlocks,
  transcriptBody,
  type TranscriptRun,
  transcriptRunsFor,
  anchorsIn,
  nearestPrintedLine,
  TRANSCRIPT_PLANTS,
  transcriptWithoutItsAnchor,
} from '../support/transcript-readers.ts';
import { literalPattern, TRANSCRIPT_REASON_MIN } from '../support/doc-text.ts';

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

/**
 * The recipe sentence, as the pieces it is made of.
 *
 * 🔒 One list, two products: the shape a failure message SHOWS an author and the
 * pattern that PARSES an author's line are generated from it, so the sentence the
 * gate teaches and the sentence the gate accepts cannot be different sentences.
 * That is the same one-string rule the marker itself obeys, one level in — a
 * hand-written copy of the grammar in an error message is a second surface, and
 * the trap's message used to be exactly that.
 *
 * The fields are delimited by code spans, which is what makes the sentence
 * parseable AND readable at once: a reader sees the literal to replace set in
 * code, and the scanner takes everything between the backticks. ⚠️ The bound that
 * buys is that a field cannot itself contain a backtick — a recipe whose `from`
 * does is not a recipe, and faults by name rather than going quiet.
 */
interface RecipeField {
  /** How the rest of this file addresses the field — never its position, so the sentence can be reordered. */
  name: 'from' | 'to' | 'example' | 'spec' | 'command';
  /** The placeholder a message shows in its place. */
  shown: string;
  /** What may stand there. Every field is delimited by code spans, so none may contain a backtick. */
  pattern: string;
}

const RECIPE_GRAMMAR: Array<string | RecipeField> = [
  'replace `',
  { name: 'from', shown: '<from>', pattern: '[^`]*' },
  '` with `',
  { name: 'to', shown: '<to>', pattern: '[^`]*' },
  '` in `gallery/',
  { name: 'example', shown: '<example>', pattern: '[^`/]*' },
  '/',
  { name: 'spec', shown: '<spec>', pattern: '[^`/.]*' },
  '.json`, then run `',
  { name: 'command', shown: 'build [--profile <name>]', pattern: '[^`]*' },
  '`.',
];
const RECIPE_FIELDS = RECIPE_GRAMMAR.filter((part): part is RecipeField => typeof part !== 'string');
/** The sentence, with its fields left as placeholders — what a message shows an author. */
const RECIPE_SHAPE = RECIPE_GRAMMAR.map((part) => (typeof part === 'string' ? part : part.shown)).join('');
/** The same sentence as the pattern that reads its five fields out. */
const RECIPE_BODY = new RegExp(
  `^${RECIPE_GRAMMAR.map((part) => (typeof part === 'string' ? literalPattern(part) : `(${part.pattern})`)).join('')}$`,
);

/**
 * Write a recipe sentence out with its fields filled in — the only way one is
 * spelled anywhere in this file, GT05's nine probes included.
 *
 * ⛔ By NAME rather than by position, and that is the whole of why it exists. A
 * probe that filled the fields in order would keep agreeing with a grammar whose
 * order had changed — `from` and `to` swapped would produce a sentence the parser
 * read back swapped, and every clause would stay green while the sentence a
 * README carries meant the opposite thing.
 */
function recipeSentence(values: Record<RecipeField['name'], string>): string {
  return RECIPE_GRAMMAR.map((part) => (typeof part === 'string' ? part : values[part.name])).join('');
}

/** How a refusal announces itself at column 0, so the head itself can be collected from a run. */
const REFUSAL_ERROR_HEAD = /^(rigc [a-z]+ error):/;

interface RefusalRecipe {
  example: string;
  spec: 'rig' | 'motion';
  profile: string | null;
  from: string;
  to: string;
  /** The sentence after the marker's lead, for the cache key and for failure detail. */
  text: string;
}

/**
 * Parse a recipe, or say in one sentence why it is not one.
 *
 * Every rejection below is a FAULT at the call site rather than a reason to skip
 * the block: a marker that does not parse is an author who meant to gate
 * something, and treating it as absent is the one outcome that would be worse
 * than not having the marker at all.
 */
function parseRefusalRecipe(text: string, examples: Set<string>): RefusalRecipe | string {
  const fields = RECIPE_BODY.exec(text);
  if (fields === null) {
    return `is not the sentence a recipe is: it reads "${text}", where a recipe reads — ${RECIPE_SHAPE}`;
  }
  // Read out by name, for the reason `recipeSentence` fills them in by name.
  const field = (name: RecipeField['name']): string => fields[RECIPE_FIELDS.findIndex((f) => f.name === name) + 1];
  const [from, to, example, spec] = [field('from'), field('to'), field('example'), field('spec')];
  const words = field('command').split(/\s+/).filter((word) => word !== '');
  const [verb, ...rest] = words;
  if (!examples.has(example ?? '')) {
    return `names example "${example ?? ''}", which is not one of the ${examples.size} this run found (${[...examples].sort().join(', ')})`;
  }
  if (spec !== 'rig' && spec !== 'motion') {
    return `patches "${spec ?? ''}"; a recipe patches a gallery example's own \`rig\` or \`motion\` and nothing else`;
  }
  if (verb !== 'build') {
    return (
      `runs \`${verb ?? ''}\`; \`build\` is the only verb, because every refusal this gallery quotes is a build ` +
      'refusal and a branch no data reaches is not a control'
    );
  }
  let profile: string | null = null;
  if (rest.length === 2 && rest[0] === '--profile') profile = rest[1];
  else if (rest.length !== 0) return `carries [${rest.join(' ')}] after the verb; the only thing that may follow is \`--profile <name>\``;
  if (from === '') return 'has an empty <from>, so it would patch nothing and the run would be the example itself';
  if (to === '') return 'has an empty <to>; a blank field cannot be told from a typo, so it is refused rather than read as a deletion';
  return { example, spec, profile, from, to, text };
}

/** What one recipe printed. */
interface RefusalRun {
  /** Every line, right-trimmed only: the gutter is load-bearing for the tag vocabulary. */
  lines: string[];
  status: number | null;
  /** The file the recipe wrote — the one path prefix a message is allowed to carry. */
  patched: string;
  /** How many times `from` occurred. Zero is a recipe that patched nothing. */
  occurrences: number;
}

/**
 * Materialise the example into a temp directory with one spec patched, and build it.
 *
 * ⚠️ Everything but the patched file is SYMLINKED rather than copied, and that is
 * not a saving: a rig resolves `images` against its own directory, so a patched
 * rig sitting anywhere else would stop finding the art and the refusal under
 * measurement would be replaced by a missing-PNG one. Linking the whole example
 * beside the patch is what keeps the run the example's own.
 */
function runRefusalRecipe(galleryRoot: string, recipe: RefusalRecipe): RefusalRun {
  const src = join(galleryRoot, recipe.example);
  const dir = mkdtempSync(join(harnessTemp(), `rigc-refusal-${recipe.example}-`));
  for (const entry of readdirSync(src)) {
    if (entry === `${recipe.spec}.json`) continue;
    symlinkSync(join(src, entry), join(dir, entry));
  }
  const text = readFileSync(join(src, `${recipe.spec}.json`), 'utf8');
  const patched = join(dir, `${recipe.spec}.json`);
  const occurrences = text.split(recipe.from).length - 1;
  writeFileSync(patched, text.split(recipe.from).join(recipe.to));
  // A recipe whose `from` is not in the file describes the example itself, and
  // the caller faults on it — building it would be a green build nobody reads.
  if (occurrences === 0) return { lines: [], status: null, patched, occurrences };
  const argv = ['build', '--rig', join(dir, 'rig.json'), '--motion', join(dir, 'motion.json'), '--out', join(dir, 'build')];
  if (recipe.profile !== null) argv.push('--profile', recipe.profile);
  const result = runCli(argv);
  return {
    lines: `${result.stdout}${result.stderr}`.split('\n').map((line) => line.replace(/\s+$/, '')),
    status: result.status,
    patched,
    occurrences,
  };
}

/** The block as the one line the tool prints it on: every wrap taken back out. */
function refusalText(body: string[]): string {
  return body
    .map((line) => line.trim())
    .filter((line) => line !== '')
    .join(' ');
}

/**
 * The printed line closest to what the block claims, and whether it IS it.
 *
 * Reporting the divergence point rather than a verdict is the same bar the green
 * half is held to — "line N of the message reads X and the tool prints Y" is
 * actionable and "this block is stale" is not.
 */
function refusalMatch(body: string[], run: RefusalRun): { line: string; shared: number; equal: boolean } | null {
  const want = refusalText(body);
  const prefix = `${run.patched}: `;
  let best: { line: string; shared: number; equal: boolean } | null = null;
  for (const printed of run.lines) {
    const trimmed = printed.trim();
    if (trimmed === '') continue;
    const forms = trimmed.includes(prefix) ? [trimmed, trimmed.split(prefix).join('')] : [trimmed];
    for (const line of forms) {
      if (line === want) return { line, shared: want.length, equal: true };
      let shared = 0;
      while (shared < line.length && shared < want.length && line[shared] === want[shared]) shared++;
      if (best === null || shared > best.shared) best = { line, shared, equal: false };
    }
  }
  return best;
}

/**
 * How a refusal names itself, collected from the refusal runs and never listed.
 *
 * ⭐ The tag half is a DIFFERENCE, not a set: a failing build still prints
 * `MESH`, `PASS` and `SKIP` at the gutter, and anchoring on those would drag
 * every ordinary block into the refusal path. What names a refusal is a tag the
 * green runs never print, which on this tree comes out as exactly `FAIL` — and
 * comes out that way by subtraction rather than by anybody writing it down.
 */
function refusalVocabulary(runs: RefusalRun[], green: Set<string>): { heads: Set<string>; tags: Set<string> } {
  const heads = new Set<string>();
  const tags = new Set<string>();
  for (const run of runs) {
    for (const line of run.lines) {
      const head = REFUSAL_ERROR_HEAD.exec(line.trim());
      if (head !== null) heads.add(head[1]);
      const tag = TRANSCRIPT_GUTTER.exec(line);
      if (tag !== null && !green.has(tag[1])) tags.add(tag[1]);
    }
  }
  return { heads, tags };
}

/** Does this block open on something only a refusal prints? */
function refusalAnchored(body: string[], vocabulary: { heads: Set<string>; tags: Set<string> }): boolean {
  const first = body[0].trim();
  for (const head of vocabulary.heads) if (first.startsWith(`${head}:`)) return true;
  const tag = TRANSCRIPT_BLOCK_TAG.exec(first);
  return tag !== null && vocabulary.tags.has(tag[1]);
}

/** What one README's transcript scan found. */
interface TranscriptScan {
  /** Blocks any anchor rule recognised as transcripts, plus the declared and the recipe-carrying ones. */
  found: number;
  /** Of those, how many each rule reached — reported so none of the three can go quiet. */
  byTag: number;
  byHead: number;
  byRecipe: number;
  verified: Array<{ where: string; command: string; lines: number; anchor: 'tag' | 'head' | 'recipe' }>;
  declared: Array<{ where: string; reason: string }>;
  faults: string[];
}

/**
 * The longest run of the block's own lines a stated command actually prints,
 * which is both the match test and the failure message.
 *
 * Reporting the FIRST line that diverges, and what the tool printed there
 * instead, is the whole difference between a detail somebody can act on and
 * "this block is stale" — the same bar every assertion in this repository is
 * held to.
 */
function bestTranscriptWindow(
  body: string[],
  runs: TranscriptRun[],
): { command: string; window: string[]; shared: number } | null {
  let best: { command: string; window: string[]; shared: number } | null = null;
  for (const run of runs) {
    // ⚡ Only the lines whose own trimmed text IS the block's first line can
    // start a match, and that is not a heuristic: a window matches only if every
    // line of it equals the block's after one common margin comes off both, and
    // a margin is spaces, so the two first lines agree once trimmed. Testing
    // every offset instead costs the whole suite about a minute over the plants.
    for (const i of anchorsIn(run, body[0].trimStart())) {
      if (i + body.length > run.lines.length) continue;
      const window = transcriptBody(run.lines.slice(i, i + body.length));
      if (window.length !== body.length) continue;
      let shared = 0;
      while (shared < body.length && window[shared] === body[shared]) shared++;
      if (best === null || shared > best.shared) best = { command: run.command, window, shared };
      if (shared === body.length) return best;
    }
  }
  return best;
}

/** Everything the refusal half of the scan needs, so the plants can reuse one set of runs. */
interface RefusalContext {
  /** The examples a recipe may name — the whole of what its grammar can address. */
  examples: Set<string>;
  /** What a refusal announces itself with, derived from the runs rather than listed. */
  vocabulary: { heads: Set<string>; tags: Set<string> };
  /** Run a recipe. Memoised by the caller: GT03 rescans the same READMEs 70-odd times. */
  run: (recipe: RefusalRecipe) => RefusalRun;
}

function scanGalleryTranscripts(
  where: string,
  readme: string,
  runs: TranscriptRun[],
  vocabulary: Set<string>,
  heads: Set<string>,
  refusal: RefusalContext,
): TranscriptScan {
  const scan: TranscriptScan = { found: 0, byTag: 0, byHead: 0, byRecipe: 0, verified: [], declared: [], faults: [] };
  for (const block of galleryBlocks(readme)) {
    if (block.info !== '') continue; // ```json / ```sh are spec and invocation, not output
    const body = transcriptBody(block.lines);
    if (body.length === 0) continue;
    const tag = TRANSCRIPT_BLOCK_TAG.exec(body[0]);
    // Any anchor is how a block gets picked up WITHOUT anybody saying so, and a
    // declaration is somebody saying so — a block that calls itself a transcript
    // is one, whatever it opens with. Because "declared and it reproduces" is a
    // fault, saying so is not free either.
    const byRecipe = block.recipe !== null;
    const byTag = !byRecipe && tag !== null && vocabulary.has(tag[1]);
    const byHead = !byRecipe && !byTag && transcriptHeadAnchored(body, heads);
    // 🔒 And the trap: a block that opens on something only a refusal prints is
    // IN whether or not anybody said so. That is the clause that stops the
    // recipe being opt-in — having no recipe, such a block has nothing to be
    // compared against, so it has to say why it has none.
    const trapped = !byRecipe && refusalAnchored(body, refusal.vocabulary);
    if (!byTag && !byHead && !byRecipe && !trapped && block.declared === null) continue;
    scan.found++;
    if (byTag) scan.byTag++;
    if (byHead) scan.byHead++;
    if (byRecipe) scan.byRecipe++;
    const at = `${where}:${block.line}`;

    // What the tool says, by whichever route this block claims. Each branch sets
    // the same three things, so the declaration rules below stay one chain.
    let command = '';
    let reproduces = false;
    let mismatch = '';
    if (byRecipe && block.recipe !== null) {
      const parsed = parseRefusalRecipe(block.recipe, refusal.examples);
      if (typeof parsed === 'string') {
        scan.faults.push(`${at}  carries a \`${RECIPE_LEAD}\` line that does not parse — it ${parsed}`);
        continue;
      }
      command = `build gallery/${parsed.example} with ${parsed.spec}.json's "${parsed.from}" -> "${parsed.to}"` +
        (parsed.profile === null ? '' : ` --profile ${parsed.profile}`);
      const run = refusal.run(parsed);
      if (run.occurrences === 0) {
        scan.faults.push(
          `${at}  recipe replaces "${parsed.from}" in gallery/${parsed.example}/${parsed.spec}.json, and that text ` +
            'is not in the file — so the run it names is the example itself, unedited',
        );
        continue;
      }
      if (run.status === 0) {
        scan.faults.push(
          `${at}  recipe's \`${command}\` replaced ${run.occurrences} occurrence(s) and exited 0: it quotes a ` +
            'refusal, and the edit it names no longer refuses anything',
        );
        continue;
      }
      const want = refusalText(body);
      const found = refusalMatch(body, run);
      reproduces = found !== null && found.equal;
      mismatch =
        found === null || found.shared === 0
          ? `${at}  quotes ${want.length} character(s) of refusal that its own recipe's run does not print, from the ` +
            `first character: "${want.slice(0, 100)}"`
          : `${at}  agrees with its recipe's run for ${found.shared} of ${want.length} character(s), and then the ` +
            `README reads "${want.slice(found.shared, found.shared + 70)}" where the tool prints ` +
            `"${found.line.slice(found.shared, found.shared + 70)}"`;
    } else if (trapped) {
      command = 'no recipe';
      mismatch =
        `${at}  opens on something only a refusal prints ("${body[0].trim().slice(0, 70)}") and says nothing ` +
        `about how to make one: put \`${RECIPE_LEAD} ${RECIPE_SHAPE}\` on the line above the fence, or ` +
        `\`${DECLARATION_LEAD} <why>\` if no edit to a gallery spec produces it`;
    } else {
      const best = bestTranscriptWindow(body, runs);
      reproduces = best !== null && best.shared === body.length;
      command = best?.command ?? '';
      if (best === null || best.shared === 0) {
        const near = nearestPrintedLine(body[0].trimStart(), runs);
        mismatch =
          `${at}  quotes ${body.length} line(s) of ` +
          `${byTag && tag !== null ? `\`${tag[1]}\`` : byHead ? `\`${transcriptAnchorField(body[0])}\`` : 'tool'} ` +
          `output whose first line no command this README states prints: "${body[0].trim()}"` +
          (near === null ? '' : `; the closest \`${near.command}\` prints is "${near.line}"`);
      } else if (!reproduces) {
        mismatch =
          `${at}  line ${best.shared + 1} of ${body.length} reads "${body[best.shared].trim()}" and ` +
          `\`${best.command}\` prints "${best.window[best.shared].trim()}"`;
      }
    }

    if (block.declared !== null) {
      if (block.declared.length < TRANSCRIPT_REASON_MIN) {
        scan.faults.push(
          `${at}  declares itself a transcript no run reproduces and gives no reason for it ` +
            `("${block.declared}"): a marker is an as-of annotation, so it has to say as of what`,
        );
      } else if (reproduces) {
        scan.faults.push(
          `${at}  is declared unreproducible ("${block.declared}") and \`${command}\` prints it verbatim — ` +
            'a declaration is the escape for a block the tool cannot print, not a way to stop checking one it can',
        );
      } else {
        scan.declared.push({ where: at, reason: block.declared });
      }
    } else if (reproduces) {
      scan.verified.push({
        where: at,
        command,
        lines: body.length,
        anchor: byRecipe ? 'recipe' : byTag ? 'tag' : 'head',
      });
    } else {
      scan.faults.push(mismatch);
    }
  }
  return scan;
}

/**
 * The report tags `gallery/README.md`'s own prose names, and how many places it
 * names them in.
 *
 * ⭐ By paragraph rather than by line, because the sentence wraps and the list
 * wraps with it. The phrase it keys on is the one the sentence exists to define,
 * so a rewrite that drops it takes the count to zero — which GT04 reads as a
 * fault, not as agreement. That is the whole point of returning the count.
 */
function reportTagsNamedIn(text: string): { paragraphs: number; tags: string[] } {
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
const REPORT_SUMMARY_LINE = /^ {2}\.{2} {2,}\d+ assertions: /;

/**
 * The two count words the gallery pages used that no `build` run prints.
 *
 * ⛔ Written down because they cannot be derived, and that is the point rather
 * than the exception: a figure spelled in a word the tool never produces is a
 * figure with nothing to compare it against, which is how all ten of #609's
 * sentences went stale while the run one line away printed the truth. The rest
 * of the vocabulary comes off `REPORT_SUMMARY_LINE`, so it follows the tool.
 */
const PROSE_ONLY_COUNT_WORDS = ['ran', 'excluded'];

/** One page's figures stated in prose, and the same pairings that stand inside a fence. */
interface ProseFigureScan {
  /** `page:line  …` for every figure outside a fenced block — the fault list, and the message. */
  outside: string[];
  /** The same pairings inside a fence. The floor reads this: a pattern that stopped matching zeroes both. */
  inside: number;
  /** Lines outside a fence that were looked at, so a scan that read nothing cannot report clean. */
  lines: number;
}

function scanProseFigures(pages: Array<[string, string]>, figure: RegExp): ProseFigureScan {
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
function plantIntoReadme(readme: string, block: GalleryBlock, edited: string[]): string {
  const raw = readme.split('\n');
  return [...raw.slice(0, block.line), ...edited, ...raw.slice(block.line + block.lines.length)].join('\n');
}

/** The bounds GT05 formerly kept outside its failure list; each falling term now names its reading (issue #1447). */
function refusalRecipeBoundFaults(read: { recipeBlocks: number; notDragged: number; elisionProbes: number; namedHeads: number; namedTags: number }): string[] {
  return [
    ...floorProbes([
      [read.recipeBlocks, 4, `${read.recipeBlocks} verified refusal recipe block(s)`],
      [read.notDragged, 14, `${read.notDragged} stated-command block(s) kept outside the refusal path`],
      [read.elisionProbes, 4, `${read.elisionProbes} path-elision probe(s)`],
      [read.namedHeads, 1, `${read.namedHeads} error head(s) named in gallery/README.md`],
      [read.namedTags, 1, `${read.namedTags} refusal verdict(s) named in gallery/README.md`],
    ], 'so the refusal recipe control did not measure its required population'),
    ...(read.elisionProbes === read.recipeBlocks ? [] : [`${read.elisionProbes} path-elision probe(s) for ${read.recipeBlocks} verified refusal recipe block(s); required one per block`]),
  ];
}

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
  const examples = readdirSync(galleryRoot)
    .filter(
      (name) =>
        existsSync(join(galleryRoot, name, 'README.md')) &&
        existsSync(join(galleryRoot, name, 'rig.json')) &&
        existsSync(join(galleryRoot, name, 'motion.json')),
    )
    .sort();

  const readmes = new Map<string, string>();
  const pools = new Map<string, TranscriptRun[]>();
  const unstated: string[] = [];
  const broken: string[] = [];
  for (const example of examples) {
    const readme = readFileSync(join(galleryRoot, example, 'README.md'), 'utf8');
    readmes.set(example, readme);
    // Shape 1 is "a command the same README states", so the pool is derived from
    // the README rather than assumed: an example whose README never hands a
    // stranger a `build` line is not one this gate has a command for.
    if (!new RegExp(`bun cli\\.ts build[^\\n]*--rig gallery/${example}/rig\\.json`).test(readme)) {
      unstated.push(example);
      continue;
    }
    const runs = transcriptRunsFor(example, readme, mkdtempSync(join(harnessTemp(), `rigc-transcript-${example}-`)));
    for (const run of runs) {
      if (run.status !== 0 || run.lines.length < 20) {
        broken.push(`gallery/${example}: \`${run.command}\` exited ${run.status} with ${run.lines.length} line(s)`);
      }
    }
    pools.set(example, runs);
  }

  const vocabulary = new Set<string>();
  for (const runs of pools.values()) {
    for (const run of runs) {
      for (const line of run.lines) {
        const tag = TRANSCRIPT_GUTTER.exec(line);
        if (tag !== null) vocabulary.add(tag[1]);
      }
    }
  }

  // 🔒 The gutter vocabulary is one report-wide alphabet, so it is pooled across
  // every example. Record heads are NOT: `default/head/head.deform` is a name out
  // of one rig, and letting one example's names anchor another example's blocks
  // would be a rule looser than the thing it is derived from. Per example.
  const headsBy = new Map<string, Set<string>>();
  for (const [example, runs] of pools) {
    const heads = new Set<string>();
    for (const run of runs) for (const head of transcriptRecordHeads(run.lines)) heads.add(head);
    headsBy.set(example, heads);
  }

  // --- the refusal runs (issue #429) ----------------------------------------
  //
  // One subprocess per DISTINCT recipe, memoised on the recipe's own text: GT03
  // rescans each README once per plant, and re-running a build for every one of
  // those would be seventy builds instead of the four the gallery asks for.
  // ⚠️ The cache is the reason a recipe's identity is its text — two blocks that
  // state the same edit are the same run, and two that differ by one character
  // are not.
  const recipeNames = new Set(examples);
  const recipeRuns = new Map<string, RefusalRun>();
  const runRecipe = (recipe: RefusalRecipe): RefusalRun => {
    const cached = recipeRuns.get(recipe.text);
    if (cached !== undefined) return cached;
    const fresh = runRefusalRecipe(galleryRoot, recipe);
    recipeRuns.set(recipe.text, fresh);
    return fresh;
  };
  // The vocabulary has to exist before the first scan, because the trap that
  // makes the recipe non-optional reads it — so every recipe in the tree is
  // parsed and run here, ahead of any block being looked at. A recipe that does
  // not parse is not skipped: the scan below faults on it by name, and this pass
  // simply has nothing to run for it.
  for (const readme of readmes.values()) {
    for (const block of galleryBlocks(readme)) {
      if (block.info !== '' || block.recipe === null) continue;
      const parsed = parseRefusalRecipe(block.recipe, recipeNames);
      if (typeof parsed !== 'string') runRecipe(parsed);
    }
  }
  const refusalVocab = refusalVocabulary([...recipeRuns.values()], vocabulary);
  const refusal: RefusalContext = { examples: recipeNames, vocabulary: refusalVocab, run: runRecipe };

  const scans = new Map<string, TranscriptScan>();
  for (const [example, runs] of pools) {
    scans.set(
      example,
      scanGalleryTranscripts(
        `gallery/${example}/README.md`,
        readmes.get(example) ?? '',
        runs,
        vocabulary,
        headsBy.get(example) ?? new Set<string>(),
        refusal,
      ),
    );
  }
  const found = [...scans.values()].reduce((n, scan) => n + scan.found, 0);
  const byTag = [...scans.values()].reduce((n, scan) => n + scan.byTag, 0);
  const byHead = [...scans.values()].reduce((n, scan) => n + scan.byHead, 0);
  const byRecipe = [...scans.values()].reduce((n, scan) => n + scan.byRecipe, 0);
  const verified = [...scans.values()].flatMap((scan) => scan.verified);
  const declared = [...scans.values()].flatMap((scan) => scan.declared);
  const faults = [...scans.values()].flatMap((scan) => scan.faults);
  const covered = [...scans].filter(([, scan]) => scan.verified.length > 0).map(([example]) => example);
  const runCount = [...pools.values()].reduce((n, runs) => n + runs.length, 0);

  // --- GT01: the derivation floor, asserted before anything about content ----
  //
  // 🔒 CUR01's argument, and it is the one that matters most here. Every step
  // above can come back empty — a gallery with no example, a README that stops
  // stating its own build line, a command that starts failing, a gutter tag the
  // tool renames, a record head it restructures — and each of those makes GT02
  // below pass while reading nothing. A scanner that silently matched no block
  // would report a clean tree, which is the one failure a gate like this cannot
  // afford. ⭐ The anchor rules are floored SEPARATELY, because a floor on their
  // sum would let one of them go to zero while the others grew — and issue #429
  // added a third population and two more derived sets to keep that way up.
  // ⚠️ `headCount >= 100` below is a SMOKE floor, chosen against an observed 281
  // and not a measured bound. Nobody has established how far it could honestly
  // fall on a smaller gallery; it is there to catch the head derivation returning
  // nothing at all, which is the failure that would make rule 2 silently stop
  // anchoring. Do not read it as a budget.
  const headCount = [...headsBy.values()].reduce((n, heads) => n + heads.size, 0);
  // 🚨 Every floor is a PROBE and not a conjunct — `DQ01`'s clause, applied to
  // its untouched twin (issue #496). Sixteen terms stood in this verdict and
  // the detail's ternary read TWO of them, `unstated` and `broken`.
  //
  // ⭐ What that cost is worth stating precisely, because it is not what `GT03`
  // cost and the two get filed together: the paragraph this used to print on a
  // floor failure is not a false sentence. It interpolates every floored
  // quantity, so a reader of that FAIL got all thirteen VALUES — and not one
  // BOUND, so which of them fell was the one thing the line did not carry. A
  // trace with no bound, rather than a clean sweep reported over a broken one.
  // The repair is the bound, printed on the row whose floor is the one that
  // went, and nothing else about the line changes.
  //
  // 🔸 One line would have done it for a control with ONE floor: `RD02` binds
  // `over ${rows.length} of 12 row(s)` in front of both its branches and its
  // reader is served. That idiom does not scale to thirteen — every green run
  // would carry thirteen bounds nobody reads, and the FAIL would still make the
  // reader compare thirteen pairs by eye to find the one that moved.
  //
  // ⛔ Nothing here is a new assertion or a relaxed one: the rows below are the
  // same sixteen terms, with the same thresholds, in one list the detail reads.
  const derivation = [
    ...unstated.map(
      (example) =>
        `gallery/${example}/README.md no longer states a \`bun cli.ts build --rig gallery/${example}/rig.json\` ` +
        'line, so this gate has no command to hold its blocks to',
    ),
    ...broken.map((one) => `a command a README states did not run: ${one}`),
    ...(pools.size === examples.length
      ? []
      : [
          `${pools.size} pool(s) of runs came back over ${examples.length} example(s), so an example was read and ` +
            'then went missing between the two',
        ]),
    ...floorProbes(
      [
        [examples.length, 5, `${examples.length} gallery example(s) were read`],
        [runCount, 14, `${runCount} run(s) of the commands their READMEs state supplied the vocabulary`],
        [vocabulary.size, 5, `${vocabulary.size} gutter tag(s) came out of those runs`],
        [headCount, 100, `${headCount} record head(s) came out of them`],
        [found, 25, `${found} quoted transcript(s) were anchored`],
        [byTag, 14, `${byTag} of them by a gutter tag`],
        [byHead, 6, `${byHead} of them by a record head`],
        [byRecipe, 4, `${byRecipe} of them by a refusal recipe`],
        [recipeRuns.size, 4, `${recipeRuns.size} distinct refusal recipe(s) ran`],
        [refusalVocab.heads.size, 1, `${refusalVocab.heads.size} name(s) at column 0 came out of those refusal runs`],
        [
          refusalVocab.tags.size,
          1,
          `${refusalVocab.tags.size} gutter tag(s) are left after subtracting the green vocabulary from them`,
        ],
        [verified.length, 18, `${verified.length} block(s) reproduced verbatim`],
        [covered.length, 6, `${covered.length} example(s) hold at least one block that reproduced`],
      ],
      'so one END of this derivation came back thinner than it has ever been, and the scan below would be reading ' +
        'less than it used to while still reporting a clean tree',
    ),
  ];
  const held = derivation.length === 0;
  say(
    'GT01_THE_TRANSCRIPT_SCAN_READ_THE_GALLERY_THE_TOOL_AND_THE_BLOCKS',
    held,
    probeDetail(
      held,
      derivation,
      `${examples.length} example(s), ${runCount} stated command run(s), gutter vocabulary ` +
        `{${[...vocabulary].sort().join(' ')}} and ${headCount} record head(s) the runs print; ` +
        `${recipeRuns.size} refusal recipe run(s), which name themselves ` +
        `{${[...refusalVocab.heads].sort().join(' ')}} at column 0 and ` +
        `{${[...refusalVocab.tags].sort().join(' ')}} at the gutter; ` +
        `${found} quoted transcript(s) found — ${byTag} by a gutter tag, ${byHead} by a record head, ` +
        `${byRecipe} by a refusal recipe — ` +
        `${verified.length} reproduced verbatim across ${covered.length} example(s) (${covered.join(', ')}), ` +
        `${declared.length} declared unreproducible ` +
        `(${declared.map((d) => `${d.where} — ${d.reason}`).join('; ') || 'none'})`,
      (count) => `${count} check(s) over this derivation did not hold:`,
    ),
    'every end of this can come back empty: one anchor is a tag the tool prints, one is a record head it prints ' +
      'and one is an edit to a gallery spec, so a renamed tag, a restructured section or a spec that stops ' +
      'refusing takes every block anchored on it out of the scan at once, and the pool is the commands a README ' +
      'states, so a rewritten quickstart takes the whole example out. The refusal vocabulary is derived from the ' +
      'recipe runs the same way, and it is floored on its two halves separately because the tag half is a ' +
      'SUBTRACTION from the green one — if a green run started printing `FAIL` the subtraction would empty and ' +
      'the trap would stop trapping. The floors are one per rule, never one on their sum — and since issue #496 ' +
      'each one is a ROW in the list this detail prints rather than a conjunct of the verdict, because the ' +
      'paragraph above carries every floored VALUE and not one of the bounds, so the run that breached one ' +
      'printed thirteen numbers and no way to tell which of them had stopped clearing its floor',
  );

  // --- GT02: the blocks themselves ------------------------------------------
  say(
    'GT02_EVERY_QUOTED_TRANSCRIPT_IS_A_RUN_OF_THE_COMMAND_ITS_README_STATES',
    faults.length === 0,
    faults.length === 0
      ? `${verified.filter((v) => v.anchor !== 'recipe').length} block(s) — ` +
        `${verified.filter((v) => v.anchor !== 'recipe').reduce((n, v) => n + v.lines, 0)} line(s) — each a ` +
        'contiguous run of the output of the command it sits beside (' +
        `${[...new Set(verified.filter((v) => v.anchor !== 'recipe').map((v) => `\`${v.command}\``))].join(', ')}); ` +
        `${verified.filter((v) => v.anchor === 'recipe').length} refusal block(s) — ` +
        `${verified.filter((v) => v.anchor === 'recipe').reduce((n, v) => n + v.lines, 0)} wrapped line(s) — each ` +
        'unwrapped to exactly one line its own recipe\'s run prints (' +
        `${verified.filter((v) => v.anchor === 'recipe').map((v) => v.where.replace('gallery/', '')).join(', ')}); ` +
        `and ${declared.length} declared block(s) that none of those runs prints, as declared`
      : `${faults.length} quoted transcript(s) the tool no longer prints:\n          ${faults.join('\n          ')}`,
    'the positive half is load-bearing: a check that only reported failures would pass a tool that had stopped ' +
      'printing anything at all, so the line count and the commands are named. #412 added one line and one ' +
      'suffix to a depth-mesh report and #407 regenerated the same README from a worktree that predated it — ' +
      'twice stale in one night, twice green. #429 added the refusal half and its first run found three more: a ' +
      'FAIL verdict whose triangle indices had drifted, a message abridged at an ellipsis, and one carrying a ' +
      "machine's own temp path",
  );

  // --- GT03: the scanner against the ways a transcript goes stale -----------
  //
  // Red-first, on every block GT02 verifies rather than on one chosen by hand,
  // and two-sided: the planted spelling must fault and the tree's own must not
  // (GT02 is that half). The last plant is the one that motivates GT01 — take
  // the ANCHOR off a block's first line and the block does not fault, it
  // silently stops being a block at all. ⭐ Since #422 that plant runs over both
  // anchor rules with one edit, because both anchor on the first line's first
  // field: it flips the case of that field's first letter, which un-tags a
  // gutter record and un-names a record head alike.
  const misses: string[] = [];
  let planted = 0;
  let silenced = 0;
  let unplantable = 0;
  let unrecipe = 0;
  for (const [example, runs] of pools) {
    const readme = readmes.get(example) ?? '';
    const heads = headsBy.get(example) ?? new Set<string>();
    const verifiedHere = new Map(
      (scans.get(example)?.verified ?? []).map((v) => [v.where, v.anchor] as const),
    );
    const rescan = (text: string): TranscriptScan =>
      scanGalleryTranscripts(`gallery/${example}/README.md`, text, runs, vocabulary, heads, refusal);
    // ⚠️ Did THIS BLOCK fault — not "did anything fault" (issue #491). A fault
    // standing anywhere else in the same README satisfies a bare
    // `faults.length === 0` whatever the plant did, so a clause written that
    // way stops testing its plant the moment the example goes stale, which is
    // the one run it exists for. Measured with every plant in this loop
    // replaced by a no-op and one block the runs do not print appended to each
    // README: the absolute form printed PASS over 94 plants that faulted
    // nothing, and this form names all 94.
    //
    // 🔒 Attribution rather than the subtraction issue #486 used four lines
    // down, and the reason is a measurement rather than a preference: three of
    // these four plants MOVE LINES — the interior-line plant takes one out of
    // the block, and both declaration markers put one in above the fence — so
    // a fault standing lower in the file comes back with a different line
    // number in it and a string subtraction reads it as newly raised. Every
    // fault this scanner emits opens with the block's own name and two spaces,
    // which is what makes the stronger claim available at all.
    const faultedAt = (text: string, at: number): boolean =>
      raisedBy(rescan(text).faults, { at: `gallery/${example}/README.md:${at}  ` }).length > 0;
    for (const block of galleryBlocks(readme)) {
      const anchor = verifiedHere.get(`gallery/${example}/README.md:${block.line}`);
      if (anchor === undefined) continue;
      for (const { name, plant } of TRANSCRIPT_PLANTS) {
        const edited = plant(block.lines);
        if (edited === null) continue;
        planted++;
        // The plant replaces the block's body, so the fence it is named by has
        // not moved.
        if (!faultedAt(plantIntoReadme(readme, block, edited), block.line)) {
          misses.push(`gallery/${example}/README.md:${block.line}: ${name} — not faulted`);
        }
      }
      // The declaration is not a way to switch the gate off. ⚠️ Both markers go
      // in ABOVE the fence, so the block answers to one line further down in
      // the rescan — computed for the reason the declaration-removal plant in
      // the docs suite computes its own: reading the old name back would find
      // nothing and report a miss it could not explain.
      const declaredOnly = plantIntoReadme(readme, block, block.lines);
      const declaredLines = declaredOnly.split('\n');
      declaredLines.splice(block.line - 1, 0, `${DECLARATION_LEAD} lifted out of a run that does not print it`);
      planted++;
      if (!faultedAt(declaredLines.join('\n'), block.line + 1)) {
        misses.push(`gallery/${example}/README.md:${block.line}: declared while still reproducing — not faulted`);
      }
      // A marker with nothing after the colon is not a declaration.
      const emptyLines = declaredOnly.split('\n');
      emptyLines.splice(block.line - 1, 0, DECLARATION_LEAD);
      planted++;
      if (!faultedAt(emptyLines.join('\n'), block.line + 1)) {
        misses.push(`gallery/${example}/README.md:${block.line}: declared with no reason — not faulted`);
      }

      // 🚨 The last plant differs by anchor rule, and the difference is the whole
      // reason issue #429 exists. Take the anchor off a TAG- or HEAD-anchored
      // block and it goes quiet — no fault, one fewer block, only GT01's floor
      // between that and a clean tree. Take the RECIPE off a refusal block and it
      // must NOT go quiet: the trap reads it as a refusal quote with nothing
      // behind it and faults. That is the clause that keeps the recipe from being
      // an opt-in, and it is planted on every refusal block rather than argued.
      if (anchor === 'recipe') {
        const withoutRecipe = readme
          .split('\n')
          .filter((line, i) => !(i < block.line - 1 && i >= block.line - 1 - TRANSCRIPT_DECLARATION_LOOKBACK && REFUSAL_RECIPE.test(line)))
          .join('\n');
        planted++;
        // Taking the recipe off deletes whole lines above the fence, so the
        // block moves UP by however many came off — counted rather than assumed
        // at one, because the lookback window can hold more than one.
        const lifted = readme.split('\n').length - withoutRecipe.split('\n').length;
        if (withoutRecipe === readme) {
          unrecipe++;
        } else if (!faultedAt(withoutRecipe, block.line - lifted)) {
          misses.push(`gallery/${example}/README.md:${block.line}: its recipe removed — not faulted by the trap`);
        }
        continue;
      }
      // And the silent one: no anchor, no candidate, no fault — only the floor.
      const unanchored = transcriptWithoutItsAnchor(block.lines);
      if (unanchored === null) {
        unplantable++;
        continue;
      }
      const after = rescan(plantIntoReadme(readme, block, unanchored));
      const scan = scans.get(example);
      // ⚠️ Against this README's unplanted faults, not against zero — issue
      // #486, the third of four sites that had the same one line. "Quiet" is a
      // claim about what THIS EDIT raises; a block elsewhere in the same README
      // that had already gone stale is not this plant's doing, and the two are
      // the same number only while the example is green. This rescan is scoped
      // to one README rather than to the tree, so the standing fault has to be
      // in the same file — which five clauses in this very loop can put there.
      // Measured on a doubly-planted run — a copy of `look`'s `MESH head` block
      // appended to its own README one interior line short, leaving one standing
      // fault, and then this plant on top of it: the absolute form counted all
      // 14 of `look`'s unanchored plants as noisy when every one had gone quiet,
      // and this form counts none.
      const raisedByPlant = after.faults.filter((fault) => !(scan?.faults ?? []).includes(fault));
      if (scan === undefined || after.found !== scan.found - 1 || raisedByPlant.length !== 0) silenced++;
    }
  }

  // ⭐ `unplantable` is the one clause above that this gallery cannot make fire,
  // so it gets a mutant rather than standing as a line that is always true.
  //
  // It counts a verified block whose anchor field has no letter to flip — the
  // negative plant would then be a silent no-op, and a plant that does nothing is
  // a control that checks nothing. Measured: all 281 record heads the runs print
  // today name themselves with a field that has a letter in it, so no README in
  // this tree can reach the branch. That is exactly the shape `TC04` was DELETED
  // for — a control that passed the mutant it existed to catch — and the
  // difference here is that the branch is reachable by data the report could
  // plausibly grow (a record named by a number, beside the `t=0.6` it already
  // prints), not merely by an edit to this file. So it is exercised on a
  // synthetic report, through the same functions the real loop calls: a run that
  // prints one record named `12.5`, and a README quoting it.
  //
  // Two-sided, because a probe that only showed `null` would also be satisfied by
  // a helper that returned `null` for everything: the same block with a letter in
  // its anchor field has to come back plantable.
  const synthetic = (name: string): { body: string[]; scan: TranscriptScan } => {
    const body = [`  ${name}  a record this report names without a letter`, '        one line of detail under it'];
    const runs: TranscriptRun[] = [{ command: 'a synthetic run', lines: ['', ...body, ''], status: 0 }];
    return {
      body,
      // No gutter vocabulary at all, so only rule 2 can anchor this and a pass
      // cannot be the tag rule quietly standing in for it.
      scan: scanGalleryTranscripts(
        'synthetic',
        ['```', ...body, '```'].join('\n'),
        runs,
        new Set<string>(),
        transcriptRecordHeads(runs[0].lines),
        refusal,
      ),
    };
  };
  const letterless = synthetic('12.5');
  const lettered = synthetic('v12.5');
  const built = (probe: { scan: TranscriptScan }): boolean =>
    probe.scan.verified.length === 1 && probe.scan.byHead === 1 && probe.scan.faults.length === 0;
  const counterProbes = [
    ...(built(letterless) && built(lettered)
      ? []
      : ['the synthetic probes did not build a verified head-anchored block, so they say nothing about the counter']),
    ...(transcriptWithoutItsAnchor(letterless.body) === null
      ? []
      : ['a verified block whose anchor field has no letter was still plantable, so `unplantable` is a clause that cannot fire']),
    ...(transcriptWithoutItsAnchor(lettered.body) !== null
      ? []
      : ['the same block with a letter in its anchor field was NOT plantable, so the counter would swallow every block']),
  ];

  // 🚨 Every floor is a PROBE and not a conjunct — `DQ01`'s clause, applied
  // backwards to the control that predates it (issue #493). Four of the seven
  // terms of the old verdict were read by the detail's ternary and three were
  // not: `planted >= 78`, `silenced === 0` and the population floor lived in
  // the boolean alone, so a run failing on any of those three printed the
  // sentence saying every plant behaved. ⭐ Note where the old FAIL branch had
  // a clause for `silenced` and it still could not print: the parenthetical
  // existed, and the ternary that selects that branch did not read the counter,
  // so the one run it was written for never reached it. Measured on #486's
  // doubly-planted run, where which conjunct had failed had to be DERIVED from
  // the clean sentence's own figures rather than read off the line.
  //
  // ⛔ Nothing here is a new assertion or a relaxed one: the rows below are the
  // same seven terms, with the same thresholds, in a list the detail reads.
  const probes = [
    ...misses,
    ...counterProbes,
    ...(silenced === 0
      ? []
      : [
          `${silenced} of the unanchored plant(s) did not drop out cleanly — the block stayed in the scan, or ` +
            'the plant raised a fault its own README was not already carrying',
        ]),
    ...(unplantable === 0 ? [] : [`${unplantable} verified block(s) had no anchor letter to take off`]),
    ...(unrecipe === 0 ? [] : [`${unrecipe} refusal block(s) had no recipe line the plant could find`]),
    ...(planted >= 78
      ? []
      : [
          `only ${planted} edit(s) were planted over ${verified.length} verified block(s), where 78 is the floor, ` +
            'so a plant stopped being APPLIED rather than stopped being caught',
        ]),
    ...(verified.length > 0 ? [] : ['not one block is verified, which is not a population to plant on']),
  ];

  say(
    'GT03_THE_SCANNER_FAULTS_EVERY_WAY_A_QUOTED_TRANSCRIPT_GOES_STALE',
    probes.length === 0,
    probes.length === 0
      ? `${planted} planted edit(s) over the ${verified.length} verified block(s) — a figure bumped, an interior ` +
        'line dropped, a suffix appended, a reproducing block declared away, and a declaration with no reason — ' +
        'each faulted; and taking the anchor off a first line — the gutter tag on ' +
        `${verified.filter((v) => v.anchor === 'tag').length} of them, the record head's own name on ` +
        `${verified.filter((v) => v.anchor === 'head').length} — faulted NOTHING on those ` +
        `${verified.filter((v) => v.anchor !== 'recipe').length}, dropping each silently out of the scan, which is ` +
        "what GT01's floors are for; while taking the RECIPE off each of the " +
        `${verified.filter((v) => v.anchor === 'recipe').length} refusal block(s) faulted every time, which is the ` +
        'opposite behaviour and the reason the recipe is not an opt-in; and the guard that says every one of them ' +
        'actually RECEIVED that plant is itself shown to fire, on a synthetic record this gallery cannot produce — ' +
        'one named `12.5`, with no letter in it to take off'
      : `${planted} edit(s) were planted and ${probes.length} check(s) over them did not hold:\n          ` +
        probes.join('\n          '),
    'a scanner is a vocabulary of shapes and a shape that stops matching goes silent, not red. #412 was a line ' +
      'and a suffix; a figure moving is the same defect a third way, and the declaration has to be refused on a ' +
      'block that reproduces or it becomes the bypass. #422 added a second anchor rule and this is what holds it ' +
      'to the same bar: the new rule has to go quiet in exactly the way the old one does, never louder and never ' +
      'more forgiving. #429 added a third that must do the opposite — a refusal quote whose recipe is gone is ' +
      'still recognisably a refusal quote, so the trap has to catch it rather than let it drop. ⚠️ Every floor ' +
      'here is a row in one list rather than a conjunct of the verdict, for the reason issue #493 names: the ' +
      'clean sentence below says taking the anchor off faulted NOTHING, and while `silenced` sat in the ' +
      "boolean alone that was the sentence a run failing on `silenced` printed — the detail lying on precisely " +
      'the run it exists for',
  );

  // --- GT04: the vocabulary the gallery index NAMES, against the derived one --
  //
  // 🔒 `gallery/README.md` documents this convention, and documenting it means
  // writing the tag list down by hand while the scanner COLLECTS it from the
  // runs. That is this issue's own defect one turn later, in a file this suite
  // reads: the day `cli.ts` prints a new tag at the gutter the code learns it
  // and the paragraph does not. So the prose is derived too.
  //
  // The locator is a paragraph rather than a line, because the sentence wraps —
  // and it reports how many paragraphs it matched, because a locator that
  // silently matched none would compare an empty set against an empty set and
  // call the tree clean. Both directions are probed below: a tag the runs print
  // that the prose omits, a tag the prose names that no run prints, and the
  // reworded sentence that takes the locator to zero.
  {
    const index = existsSync(join(galleryRoot, 'README.md'))
      ? readFileSync(join(galleryRoot, 'README.md'), 'utf8')
      : '';
    const named = reportTagsNamedIn(index);
    const derived = [...vocabulary].sort();
    const disagree = (prose: string[], tags: string[]): string[] => [
      ...tags
        .filter((tag) => !prose.includes(tag))
        .map((tag) => `the runs print \`${tag}\` at the gutter and gallery/README.md does not name it`),
      ...prose
        .filter((tag) => !tags.includes(tag))
        .map((tag) => `gallery/README.md names \`${tag}\` as a report tag and no run prints one`),
    ];
    const faults = [
      ...(named.paragraphs === 1
        ? []
        : [`${named.paragraphs} paragraph(s) of gallery/README.md define a "report tag"; the locator needs exactly one`]),
      ...(named.tags.length >= 5 ? [] : [`the locator read ${named.tags.length} tag name(s) out of that paragraph`]),
      ...disagree(named.tags, derived),
    ];
    // A name nothing in the tree carries, so neither probe can pass by accident.
    const INVENTED = 'NOSUCHTAG';
    // ⚠️ Each probe asks whether the INJECTED name was faulted, not whether
    // anything was — issue #491, the same shape as the plant clauses two cases
    // up and a spelling neither of that sweep's rules reached, because the list
    // here is neither called `faults` nor produced by a rescan. A prose/runs
    // disagreement standing in the tree satisfies `length > 0` whatever the
    // injection did, so the red-first half of this case switches itself off on
    // exactly the run the case goes red. Measured with one invented tag added
    // to the prose side and the injected name replaced by one both sides
    // already carry: the absolute form left both probes silent, and this form
    // names both.
    const probes = [
      ...(disagree(named.tags, [...derived, INVENTED]).some((fault) => fault.includes(INVENTED))
        ? []
        : ['a tag the runs print and the prose omits was not faulted']),
      ...(disagree([...named.tags, INVENTED], derived).some((fault) => fault.includes(INVENTED))
        ? []
        : ['a tag the prose names and no run prints was not faulted']),
      ...(reportTagsNamedIn(index.replace(/report tag/gi, 'report label')).paragraphs === 0
        ? []
        : ['the locator still found its paragraph after the phrase it keys on was reworded away']),
    ];
    say(
      'GT04_THE_REPORT_TAGS_GALLERY_README_NAMES_ARE_THE_ONES_THE_RUNS_PRINT',
      faults.length === 0 && probes.length === 0 && derived.length > 0,
      faults.length === 0 && probes.length === 0
        ? `gallery/README.md's one "report tag" paragraph names ${named.tags.length} tag(s) — ` +
          `${named.tags.map((tag) => `\`${tag}\``).join(', ')} — and that is exactly the gutter vocabulary the ` +
          `${runCount} stated run(s) print; red-first both ways, plus the reworded sentence that takes the ` +
          'locator to zero paragraphs'
        : [...faults, ...probes].join('\n          '),
      'the paragraph that explains this gate would otherwise be the next thing it fails to cover: the scanner ' +
        'collects the vocabulary and the prose spells it out, so a new report tag teaches the code and leaves ' +
        'the documentation wrong. That is #360 exactly, one surface further in',
    );
  }

  // --- GT05: the refusal recipe's own bounds (issue #429) --------------------
  //
  // GT02 says the refusal blocks reproduce and GT03 says every way of breaking
  // one faults. This is the other half of #429's bar: that the new path did not
  // reach anything it has no business reaching, and that each of the ways the
  // grammar refuses a recipe actually fires. Four probes, every one of them
  // two-sided, because a refusal-only check passes a parser that refuses
  // everything — which is the shape `ERT05` was written for.
  {
    const recipeBlocks = verified.filter((v) => v.anchor === 'recipe');
    const statedAt = new Set(verified.filter((v) => v.anchor !== 'recipe').map((v) => v.where));

    // ① Not dragged in. No block a STATED command already reproduces may look
    // like a refusal to the trap, and none may carry a recipe: the refusal path
    // is a second population, not a wider net over the first one.
    const dragged: string[] = [];
    let notDragged = 0;
    for (const [example, readme] of readmes) {
      for (const block of galleryBlocks(readme)) {
        if (block.info !== '') continue;
        const body = transcriptBody(block.lines);
        if (body.length === 0) continue;
        const at = `gallery/${example}/README.md:${block.line}`;
        if (!statedAt.has(at)) continue;
        notDragged++;
        if (refusalAnchored(body, refusalVocab)) dragged.push(`${at} reads as a refusal to the trap`);
        if (block.recipe !== null) dragged.push(`${at} reproduces from a stated command and carries a recipe too`);
      }
    }

    // ② The grammar. One well-formed recipe has to parse — otherwise every
    // rejection below is satisfied by a parser that rejects everything — and
    // each way of stepping outside the bound has to come back as a sentence.
    const anExample = [...recipeNames].sort()[0] ?? '';
    // Every probe below is the grammar filled in, never a sentence typed out
    // beside it: a change to the sentence has to reach these or they would go on
    // testing a spelling no README carries.
    const aRecipe = (over: Partial<Record<RecipeField['name'], string>>): string =>
      recipeSentence({ from: 'a', to: 'b', example: anExample, spec: 'rig', command: 'build', ...over });
    const wellFormed = parseRefusalRecipe(aRecipe({ command: 'build --profile rig-play' }), recipeNames);
    const malformed: Array<[string, string]> = [
      ['a line that is not the sentence at all', `${anExample} rig build | a | b`],
      ['an example this run never found', aRecipe({ example: 'no-such-example' })],
      ['a file that is neither spec', aRecipe({ spec: 'atlas' })],
      ['a verb that is not build', aRecipe({ command: 'explain' })],
      ['an argument the bound does not allow', aRecipe({ command: 'build --out /tmp/anywhere' })],
      ['nothing to replace', aRecipe({ from: '' })],
      ['nothing to replace it with', aRecipe({ to: '' })],
    ];
    const grammar = [
      ...(typeof wellFormed === 'string'
        ? [`a well-formed recipe did not parse: it ${wellFormed}`]
        : []),
      ...malformed
        .filter(([, text]) => typeof parseRefusalRecipe(text, recipeNames) !== 'string')
        .map(([why]) => `a recipe naming ${why} parsed anyway`),
    ];

    // ③ The two ways a recipe can be well-formed and still say nothing. Both go
    // through the whole scan rather than through the parser, because both are
    // properties of the RUN: an edit that is not in the file, and an edit that
    // leaves the build green. The second costs one green build and there is no
    // way to see the clause fire without paying it.
    const probeScan = (recipeText: string): TranscriptScan =>
      scanGalleryTranscripts(
        'probe',
        `${RECIPE_LEAD} ${recipeText}\n\`\`\`\nrigc compile error: a line no run prints\n\`\`\``,
        [],
        vocabulary,
        new Set<string>(),
        refusal,
      );
    const absent = probeScan(aRecipe({ from: 'a string no rig spec in this gallery contains', to: 'x' }));
    const green = probeScan(aRecipe({ from: '"name"', to: '"name"' }));
    const runs = [
      ...(absent.faults.some((f) => f.includes('is not in the file'))
        ? []
        : ['a recipe whose `from` is not in the spec was not faulted']),
      ...(green.faults.some((f) => f.includes('exited 0'))
        ? []
        : ['a recipe whose edit leaves the build green was not faulted']),
    ];

    // ④ The one normalisation is not a wildcard. The gate takes the patched
    // file's own path off a message; it must not take any other path off, or the
    // comparison would quietly stop reading the part of a message that names
    // what was wrong.
    const foreign: string[] = [];
    let elisionProbes = 0;
    for (const [example, readme] of readmes) {
      for (const block of galleryBlocks(readme)) {
        if (block.info !== '' || block.recipe === null) continue;
        const at = `gallery/${example}/README.md:${block.line}`;
        if (!recipeBlocks.some((v) => v.where === at)) continue;
        const parsed = parseRefusalRecipe(block.recipe, recipeNames);
        if (typeof parsed === 'string') continue;
        const run = refusal.run(parsed);
        const body = transcriptBody(block.lines);
        elisionProbes++;
        if (refusalMatch(body, run)?.equal !== true) foreign.push(`${at} stopped matching its own run`);
        const withForeignPath = [`/somewhere/else/${parsed.spec}.json: ${body[0].trim()}`, ...body.slice(1)];
        if (refusalMatch(withForeignPath, run)?.equal === true) {
          foreign.push(`${at} still matched with a path the recipe never wrote in front of it`);
        }
      }
    }

    // ⑤ GT04's rule, one surface further in — and the answer to "what does this
    // change make stale next?". `gallery/README.md` now explains the recipe, and
    // explaining it means writing down what announces a refusal while the code
    // COLLECTS it from the runs. So the prose is derived too: the paragraph that
    // names them is located by the phrase it exists to define, its count is
    // reported so a locator that matched nothing cannot compare empty against
    // empty, and the documented example recipe has to be one this tree really
    // carries rather than an invented one that no longer parses.
    //
    // ⭐ **Both markers are shown there, so both examples are checked here.** The
    // declaration's was not, and that was the gap this card walked into: the
    // index carried a hand-typed `transcript:` comment that nothing compared to
    // anything, so the day the marker changed shape the paragraph teaching it
    // would have gone on teaching the old one. It is held to exactly the recipe's
    // bar — the example parses as a declaration, and it is one a README really
    // carries.
    const index = existsSync(join(galleryRoot, 'README.md'))
      ? readFileSync(join(galleryRoot, 'README.md'), 'utf8')
      : '';
    const announces = index.split(/\n[ \t]*\n/).filter((para) => /announces a refusal/i.test(para));
    const namedHeads = new Set(announces.flatMap((p) => [...p.matchAll(/`(rigc [a-z]+ error):?`/g)].map((m) => m[1])));
    const namedTags = new Set(announces.flatMap((p) => [...p.matchAll(/`([A-Z][A-Z\d_]{1,9})`/g)].map((m) => m[1])));
    const disagree = (prose: Set<string>, derived: Set<string>, what: string): string[] => [
      ...[...derived].filter((x) => !prose.has(x)).map((x) => `the runs print \`${x}\` as ${what} and gallery/README.md does not name it`),
      ...[...prose].filter((x) => !derived.has(x)).map((x) => `gallery/README.md names \`${x}\` as ${what} and no refusal run prints one`),
    ];
    // The two names nothing in this tree can print, which the red-first pair at
    // the end of this list injects and then looks for by name.
    const NOHEAD = 'rigc nosuch error';
    const NOVERDICT = 'NOSUCHTAG';
    // Both markers are one anchored line, so the index is read line by line for them.
    const documented = [...index.matchAll(new RegExp(REFUSAL_RECIPE.source, 'gm'))].map((m) => m[1]);
    const shownDeclarations = [...index.matchAll(new RegExp(TRANSCRIPT_DECLARATION.source, 'gm'))].map((m) => m[1]);
    const carriedDeclarations = new Set(declared.map((d) => d.reason));
    const prose = [
      ...(announces.length === 1
        ? []
        : [`${announces.length} paragraph(s) of gallery/README.md say what "announces a refusal"; the locator needs exactly one`]),
      ...disagree(namedHeads, refusalVocab.heads, 'an error head'),
      ...disagree(namedTags, refusalVocab.tags, 'a refusal verdict'),
      ...(documented.length === 1 ? [] : [`gallery/README.md shows ${documented.length} example recipe(s); it should show exactly one`]),
      ...documented
        .filter((text) => typeof parseRefusalRecipe(text, recipeNames) === 'string')
        .map((text) => `the recipe gallery/README.md shows does not parse: "${text}"`),
      ...documented
        .filter((text) => ![...recipeRuns.keys()].includes(text))
        .map((text) => `the recipe gallery/README.md shows is not one any README carries: "${text}"`),
      ...(shownDeclarations.length === 1
        ? []
        : [`gallery/README.md shows ${shownDeclarations.length} example declaration(s); it should show exactly one`]),
      ...shownDeclarations
        .filter((reason) => reason.length < TRANSCRIPT_REASON_MIN)
        .map((reason) => `the declaration gallery/README.md shows gives no reason: "${reason}"`),
      ...shownDeclarations
        .filter((reason) => !carriedDeclarations.has(reason))
        .map((reason) => `the declaration gallery/README.md shows is not one any README carries: "${reason}"`),
      // Red-first both ways, on a name nothing in the tree can print — and
      // each probe asks whether THAT name was faulted rather than whether
      // anything was, for the reason `GT04`'s pair states (issue #491).
      ...(disagree(namedHeads, new Set([...refusalVocab.heads, NOHEAD]), 'an error head').some((f) => f.includes(NOHEAD))
        ? []
        : ['an error head the runs print and the prose omits was not faulted']),
      ...(disagree(new Set([...namedTags, NOVERDICT]), refusalVocab.tags, 'a refusal verdict').some((f) => f.includes(NOVERDICT))
        ? []
        : ['a verdict the prose names and no refusal run prints was not faulted']),
      ...(index.replace(/announces a refusal/gi, 'introduces a refusal').split(/\n[ \t]*\n/).filter((p) => /announces a refusal/i.test(p)).length === 0
        ? []
        : ['the locator still found its paragraph after the phrase it keys on was reworded away']),
    ];

    const trouble = [...dragged, ...grammar, ...runs, ...foreign, ...prose,
      ...refusalRecipeBoundFaults({ recipeBlocks: recipeBlocks.length, notDragged, elisionProbes, namedHeads: namedHeads.size, namedTags: namedTags.size }),
    ];
    const held = trouble.length === 0;
    say(
      'GT05_THE_REFUSAL_RECIPE_REACHES_REFUSALS_AND_NOTHING_ELSE',
      held,
      probeDetail(held, trouble,
          `${notDragged} block(s) a stated command already reproduces: none reads as a refusal to the trap and ` +
          `none carries a recipe; ${malformed.length} way(s) of stepping outside the recipe grammar each refused ` +
          'by name with a well-formed one parsing beside them; a recipe whose `from` is absent and one whose edit ' +
          `leaves the build green each faulted; on all ${elisionProbes} refusal block(s) the path elision ` +
          'matched the run it came from and refused a path the recipe never wrote; and the one paragraph of ' +
          'gallery/README.md that says what announces a refusal names ' +
          `{${[...namedHeads].sort().join(' ')}} and {${[...namedTags].sort().join(' ')}}, which is exactly what ` +
          `the recipe runs print, with the ${documented.length} recipe and the ${shownDeclarations.length} ` +
          'declaration it shows as examples each being one a README really carries'),
      'the recipe widens what may be RUN, so the thing to prove is that it did not widen what COUNTS. Every ' +
        'clause here is two-sided on purpose: a parser that refused every recipe would satisfy the grammar half, ' +
        'a matcher that equalled nothing would satisfy the elision half, and both would leave the gate reading ' +
        'nothing while printing a clean line. The last clause is GT04 one surface further in and it is the answer ' +
        'to what this change makes stale next — documenting the recipe means writing down what announces a ' +
        'refusal, so the paragraph that does is derived from the same runs the code reads',
    );
  }

  // GT07 — the actual FAIL line names only missing bounds, even when the former trouble list was empty.
  {
    const base = { recipeBlocks: 4, notDragged: 14, elisionProbes: 4, namedHeads: 1, namedTags: 1 };
    const probes = refusalRecipeBoundFaults(base);
    const plants = [
      { read: { ...base, recipeBlocks: 3 }, names: ['3 verified refusal recipe block(s)', 'floor is 4'] },
      { read: { ...base, notDragged: 13 }, names: ['13 stated-command block(s)', 'floor is 14'] },
      { read: { ...base, elisionProbes: 3 }, names: ['3 path-elision probe(s)', 'floor is 4'] },
      { read: { ...base, namedHeads: 0 }, names: ['0 error head(s)', 'floor is 1'] },
      { read: { ...base, namedTags: 0 }, names: ['0 refusal verdict(s)', 'floor is 1'] },
      { read: { ...base, recipeBlocks: 5 }, names: ['4 path-elision probe(s) for 5 verified refusal recipe block(s)', 'required one per block'] },
    ];
    const cases: string[] = [];
    for (const plant of plants) {
      const faults = refusalRecipeBoundFaults(plant.read);
      if (!plant.names.every((name) => faults.some((fault) => fault.includes(name)))) probes.push(`bound plant ${JSON.stringify(plant.read)} did not name ${plant.names.join(' and ')}: ${faults.join('; ')}`);
      else cases.push(faults.join('; '));
      const held = faults.length === 0;
      const lines: string[] = [];
      const print = console.log;
      let result = 0;
      console.log = (...args: unknown[]): void => { lines.push(args.map(String).join(' ')); };
      try { result = reportCase('GT05_PLANTED_BOUND', held, probeDetail(held, faults, 'POSITIVE_FORM_PLANTED_BY_GT07'), 'ORIGIN_PLANTED_BY_GT07'); }
      finally { console.log = print; }
      const out = lines.join('\n');
      if (result !== 1 || !out.startsWith('  FAIL  GT05_PLANTED_BOUND: ') || !plant.names.every((name) => out.includes(name)) || out.includes('POSITIVE_FORM_PLANTED_BY_GT07') || out.includes('ORIGIN_PLANTED_BY_GT07')) {
        probes.push(`bound plant printed ${JSON.stringify(out)}, required FAIL naming only its missing bounds`);
      }
    }
    say('GT07_A_REFUSAL_RECIPE_BOUND_FAILURE_PRINTS_ONLY_THE_BOUND_THAT_FAILED', probes.length === 0,
      probeDetail(probes.length === 0, probes, `positive bounds clean; ${cases.length} bound plants captured the actual FAIL line: ${cases.join('; ')}`),
      'issue #1447: the verdict and explanation formerly read different predicates; each unchanged floor and the coverage equality must enter the same fault list');
  }

  // --- GT06: the edit a recipe states is spelled once (issue #443) ----------
  //
  // 🚨 The defect this closes was in the tree while #442 was written, one
  // directory over: `gallery/nod/README.md` carried the recipe's own
  // replace-all a second time, as a `sed` one-liner in a ```sh fence directly
  // above the block. Both copies were real — measured rather than assumed, the
  // `sed` lines ran and produced exactly the quoted refusals — and only one of
  // them was checked, because the scan skips a fence with an info string. Two
  // copies of one fact with a gate on one of them is #415, #422 and #429 in
  // turn, and this is the fourth.
  //
  // ⛔ The remedy is removal and not a second checker. A gate over the copy
  // would keep both spellings alive and make the tree agree with itself; what
  // this case asserts is that the copy is GONE and cannot come back, which is
  // why it reads the fences the transcript scan cannot see and nothing else.
  //
  // ⭐ What it deliberately does NOT refuse: a command that mentions a recipe's
  // `from`. `gallery/nod` keeps the green half of its own bracket, which the
  // recipe grammar structurally cannot express — a recipe whose edit leaves the
  // build green is a fault one case up — and the sweeps
  // beside it patch the same fields to other values. A rule that refused those
  // would be refusing every command in the gallery that touches a spec, which
  // is the `ERT05` shape: a check that refuses everything tells nothing from
  // nothing. The line is both halves of one edit on one line.
  //
  // ⚠️ **`gallery/README.md` is outside this scan, and the reason is a
  // measurement rather than an oversight.** The index shows one filled-in recipe
  // inside a ```markdown fence, so it carries both halves of an edit on one line
  // and this rule would read it as a copy. It is not one: `GT05` already requires
  // that example to parse AND to be a recipe some README really carries, so it is
  // DERIVED from this population rather than a second unchecked spelling of it.
  // Widening the scan here would fault the one copy in the gallery already gated.
  {
    const recipes: RefusalRecipe[] = [];
    for (const readme of readmes.values()) {
      for (const block of galleryBlocks(readme)) {
        if (block.info !== '' || block.recipe === null) continue;
        const parsed = parseRefusalRecipe(block.recipe, recipeNames);
        if (typeof parsed !== 'string') recipes.push(parsed);
      }
    }
    const restates = (line: string, recipe: RefusalRecipe): boolean =>
      line.includes(recipe.from) && line.includes(recipe.to);

    const copies: string[] = [];
    const infoStrings = new Set<string>();
    let skippedFences = 0;
    let mentions = 0;
    for (const [example, readme] of readmes) {
      for (const block of galleryBlocks(readme)) {
        if (block.info === '') continue;
        skippedFences++;
        infoStrings.add(block.info);
        block.lines.forEach((line, k) => {
          for (const recipe of recipes) {
            if (restates(line, recipe)) {
              copies.push(
                `gallery/${example}/README.md:${block.line + 1 + k} spells a recipe's whole edit a second time, ` +
                  `in a \`${block.info}\` fence this scan skips — the recipe is "${recipe.text}"`,
              );
            } else if (line.includes(recipe.from)) mentions++;
          }
        });
      }
    }

    // Red-first, on a command GENERATED from a recipe rather than typed here:
    // the one that was deleted is the one the rule has to catch, and generating
    // it is the only way this probe cannot drift away from the grammar.
    const one = recipes[0];
    const probes =
      one === undefined
        ? ['no recipe was parsed, so the rule was probed against nothing']
        : [
            ...(restates(`sed 's/${one.from}/${one.to}/g' gallery/${one.example}/${one.spec}.json > /tmp/x.json`, one)
              ? []
              : ['a command spelling a whole recipe edit was not caught']),
            ...(restates(`sed 's/${one.from}/whatever else/g' gallery/${one.example}/${one.spec}.json`, one)
              ? ['a command naming only the recipe\'s `from` was caught, so the rule refuses commands that copy nothing']
              : []),
            ...(restates(`bun cli.ts build --rig gallery/${one.example}/rig.json --out /tmp/x`, one)
              ? ['a command naming neither half of the edit was caught']
              : []),
          ];

    say(
      'GT06_THE_EDIT_A_REFUSAL_RECIPE_STATES_IS_SPELLED_ONCE',
      copies.length === 0 && probes.length === 0 && recipes.length >= 4 && skippedFences >= 10,
      copies.length === 0 && probes.length === 0
        ? `${skippedFences} fence(s) this scan skips — {${[...infoStrings].sort().join(' ')}} — read against the ` +
          `${recipes.length} recipe(s) the gallery carries: none spells one of their edits a second time, while ` +
          `${mentions} line(s) name a recipe's \`from\` and patch it to something else, which is the half the ` +
          'rule has to leave alone'
        : [...copies, ...probes].join('\n          '),
      'a refusal recipe is checked to the character and a shell line beside it is checked not at all, so the two ' +
        'spellings of one edit drift apart and the ungated one is the one a reader copies. #442 made both of them ' +
        'visible and that is how this became legible at all: before it, the recipe was an HTML comment and only ' +
        'the `sed` line was on the page, so there was nothing for a reader to compare',
    );
  }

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

  return bad;
}

export { runGalleryTranscriptSuite };
