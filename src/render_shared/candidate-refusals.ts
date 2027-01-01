import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { MODEL_DOCUMENT_FILE } from '../model.ts';

/**
 * A candidate with no atlas beside it that has to be read through one —
 * refused naming the file and why (issue #1020).
 *
 * A rigc build whose model document states where each region sits on its page
 * (`rigc-compiled/2`, the `pages` section) is drawn by the core without its
 * atlas. Everything else reads one: a Spine export, `--poser spine`, a
 * `rigc-compiled/1` document, and a build the core refuses and spine-core
 * draws instead. A class of its own so `cli.ts` refuses it as an invocation
 * (exit 2, nothing written), as it refuses a missing atlas on an export.
 */
export class CandidateAtlasError extends Error {}

/** The refusal for a candidate that has to be read through an atlas it does not have. */
export function atlasAbsent(atlasPath: string, label: string, why: string): CandidateAtlasError {
  return new CandidateAtlasError(
    `nothing at ${atlasPath}: ${label} is drawn through its atlas (${why}). ` +
      'Only a rigc build whose skeleton.model.json is a rigc-compiled/2 or /3 document, posed by the core, is drawn ' +
      'without one — it states where each region sits on its page',
  );
}

/**
 * A candidate whose skeleton spine-core cannot load against the atlas beside
 * it — refused naming both files, why the runtime was drawing them, and what
 * the runtime could not resolve, in its own words (issue #1033).
 *
 * On a rigc build this is a directory whose files are not one build: a
 * `skeleton.json` or a `skeleton.atlas` from another build put beside this
 * one's `skeleton.model.json`. The core refuses the pair first (the digest, or
 * the atlas's pages, on the poser line's reason), the fallback hands it to
 * spine-core, and the runtime stops at the first name it cannot resolve —
 * which surfaced as its own uncaught error and a stack. A class of its own so
 * `cli.ts` refuses it as an invocation (exit 2, nothing written), as it
 * refuses a missing atlas on an export: the files the command was pointed at
 * have to change, not the rig.
 *
 * Since issue #1042 it is also `bonedist`'s (and `bench --bones`'), on either
 * side (`loadPosedSkeleton`), and the refusal for a page a candidate is drawn
 * from that is not there on every poser's path — the core's included, where a
 * build moved whole away from where it was built died on `readPlate`'s ENOENT.
 */
export class CandidatePairError extends Error {}

/** Where a candidate's files sit, as the refusals below name them: the atlas, and the directory when it holds a model document. */
function pairPlace(paths: { skeleton: string; atlas: string } | null): { atlas: string; build: string | null } {
  const dir = paths === null ? null : dirname(resolve(paths.skeleton));
  return { atlas: paths === null ? 'the atlas handed over with it' : resolve(paths.atlas), build: dir !== null && existsSync(join(dir, MODEL_DOCUMENT_FILE)) ? dir : null };
}

/** What a directory whose files are not one build is told to do. */
function notOneBuild(dir: string): string {
  return (
    `${dir} is not one build: ${MODEL_DOCUMENT_FILE}, skeleton.json and skeleton.atlas are written together by one \`rigc build\`, ` +
    "and these are not one build's — build it again, or put that build's own files back beside each other"
  );
}

/**
 * The refusal for a skeleton the runtime could not load against its atlas:
 * `runtime` is the runtime's own message, and `does` what spine-core was
 * loading it to do — `draws` for `render` and `check`, `poses` for a command
 * that reads the posed bones and draws nothing (`bonedist`, issue #1042).
 */
export function pairRefusal(
  label: string,
  paths: { skeleton: string; atlas: string } | null,
  why: string,
  runtime: string,
  does: 'draws' | 'poses' = 'draws',
): CandidatePairError {
  const { atlas, build } = pairPlace(paths);
  const head = `${label} does not load against ${atlas}: spine-core ${does} this pair (${why}) and could not resolve it — ${JSON.stringify(runtime)}. `;
  return new CandidatePairError(head + (build === null ? 'The skeleton and the atlas are not one pair: the atlas has to be the one the skeleton was exported or built with' : notOneBuild(build)));
}

/**
 * The refusal for a page a candidate is drawn from that is not there — the
 * page's path is relative to the directory of the file that names it, so the
 * file was written somewhere else. What the last clause may claim depends on
 * what is known about the directory:
 *
 * - an export (no model document): only that the page has to be there;
 * - a rigc build whose files the core REFUSED (issue #1033): an atlas copied
 *   from another build's directory, and the directory is not one build — the
 *   core's own reason, on the poser line's words, says so;
 * - a rigc build the core ACCEPTED, or one `--poser spine` never asked the
 *   core about (issue #1042): the build was moved or copied away from where it
 *   was built. "Not one build" would be a guess there, and on a build moved
 *   whole — measured — a false one.
 *
 * `by` is the file that names the page (`null`: the atlas), `draws` what is
 * drawn from it.
 */
export function pageRefusal(
  page: string,
  paths: { skeleton: string; atlas: string } | null,
  why: string,
  reading: { by: string | null; draws: string; refusedBuild: boolean },
): CandidatePairError {
  const { atlas, build } = pairPlace(paths);
  // The poser line's reason, unless it is only the document's path — which the sentence has just named.
  const because = why === reading.by ? '' : ` (${why})`;
  const head =
    `nothing at ${page}: ${reading.by ?? atlas} names it as a page, and ${reading.draws}${because}. ` +
    `A page path is relative to the ${reading.by === null ? "atlas's own" : "build's"} directory`;
  const tail =
    build === null
      ? ', and the page has to be there'
      : reading.refusedBuild
        ? `, so an atlas copied from another build's directory names pages that are not here. ${notOneBuild(build)}`
        : `, so a build moved or copied away from the directory it was built in names pages that are not here — ` +
          'build it again where it is, or build it with --copy-images, which writes its pages beside it';
  return new CandidatePairError(head + tail);
}
