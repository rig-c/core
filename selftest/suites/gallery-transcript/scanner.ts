import {
  DECLARATION_LEAD,
  TRANSCRIPT_BLOCK_TAG,
  transcriptAnchorField,
  transcriptHeadAnchored,
  RECIPE_LEAD,
  galleryBlocks,
  transcriptBody,
  type TranscriptRun,
  anchorsIn,
  nearestPrintedLine,
} from '../../support/transcript-readers.ts';
import { TRANSCRIPT_REASON_MIN } from '../../support/doc-text.ts';
import {
  RECIPE_SHAPE,
  type RefusalRecipe,
  parseRefusalRecipe,
  type RefusalRun,
  refusalText,
  refusalMatch,
  refusalAnchored,
} from './recipes.ts';

/** What one README's transcript scan found. */
export interface TranscriptScan {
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
export interface RefusalContext {
  /** The examples a recipe may name — the whole of what its grammar can address. */
  examples: Set<string>;
  /** What a refusal announces itself with, derived from the runs rather than listed. */
  vocabulary: { heads: Set<string>; tags: Set<string> };
  /** Run a recipe. Memoised by the caller: GT03 rescans the same READMEs 70-odd times. */
  run: (recipe: RefusalRecipe) => RefusalRun;
}

export function scanGalleryTranscripts(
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
