import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { type Plate, readPlate } from '../../tools/plate.ts';
import { parseAtlasText } from '../atlas.ts';
import { MODEL_DOCUMENT_FILE } from '../model.ts';
import { corePoser, subsetOver, type CoreDocumentFacts } from '../render_core.ts';
import { atlasPagePath } from './atlas-pages.ts';
import { choosePosers } from './candidate-choice.ts';
import { skeletonFacts, type SkeletonFacts } from './candidate-facts.ts';
import { atlasAbsent, type CandidatePairError, pageRefusal, pairRefusal } from './candidate-refusals.ts';
import { type MakeCorePoser, type PoserChoice, PoserChoiceError, type PoserName, posersOver } from './poser-choice.ts';
import type { Poser, SkeletonData } from './poser.ts';
import { atlasPageNames, requireSpineRuntime, spineFacts, spineSkeletonData } from './spine.ts';

/**
 * Every page named, read from `atlasDir` by that name — the images a candidate
 * is drawn from, whichever poser draws it. A page that is not there is
 * `absent`'s refusal, handed the page's absolute path (issues #1033, #1042):
 * left to `readPlate`, it surfaced as an ENOENT and a stack. A page that is
 * there and is not a PNG says so itself (`readPlate`).
 */
function pagesAt(names: readonly string[], atlasDir: string, absent: (page: string) => Error): Map<string, Plate> {
  const pages = new Map<string, Plate>();
  for (const name of names) {
    const path = atlasPagePath(atlasDir, name);
    if (!existsSync(path)) throw absent(resolve(path));
    pages.set(name, readPlate(path));
  }
  return pages;
}

/** A candidate as `render` and `check` read it: the posers, the facts and the pages (issue #1014). */
export interface Candidate {
  choice: PoserChoice;
  facts: SkeletonFacts;
  pages: Map<string, Plate>;
}

/**
 * Load a candidate for `render` or `check`, choosing its poser FIRST (issue
 * #1014): a rigc build the core poses reads its facts off its model document
 * and its own JSON (`coreFacts`), its page images by the names the
 * document's `pages` gives (a `rigc-compiled/1` document's, by its atlas's)
 * and its skin roster off the document, and spine-core is never loaded for
 * it; `input.atlasText` is `null` where the atlas file is not there, which only
 * a `rigc-compiled/2` document the core poses is drawn without (issue #1020 —
 * anything else is refused, `CandidateAtlasError`); anything else — a Spine export,
 * `--poser spine`, a candidate handed over as text (`paths` null, `unplaced`
 * the reason) — is loaded through spine-core as `posableFromText` always
 * loaded it. The choice's spine-core poser stays unloaded until something
 * reads it, which on a rigc build is a fallback the poser line names.
 *
 * `--poser core` on an input that cannot carry it is NOT refused here: the
 * caller says it where it always has (`refuseUnchosen`), after the flags that
 * refuse before it.
 */
export function loadCandidate(
  input: { skeletonText: string; atlasText: string | null; atlasDir: string; label: string },
  paths: { skeleton: string; atlas: string } | null,
  forced: PoserName | undefined,
  options: { make?: MakeCorePoser; unplaced?: string } = {},
): Candidate {
  let data: SkeletonData | null = null;
  let choice: PoserChoice | null = null;
  // `null` is an atlas file that is not there (issue #1020): a candidate the core draws from its document needs none, and anything read through one is refused naming the file before the runtime is touched.
  const atlasText = (why: string): string => {
    if (input.atlasText === null) throw atlasAbsent(paths?.atlas ?? '(no atlas)', input.label, why);
    return input.atlasText;
  };
  // A pair the runtime cannot load — a skeleton.json or an atlas from another build beside this one's document — is
  // refused by name rather than surfacing the runtime's own throw and stack (issue #1033); `spineSkeletonData` is
  // where the catch is.
  // Under `--poser core` the runtime is loaded only for the facts the flags are checked against, and nothing would be
  // drawn through it: the refusal that is true there is the flag's, the one `refuseUnchosen` would have said next.
  const refusing = (refusal: CandidatePairError): Error =>
    forced === 'core' && choice !== null && choice.core === null ? new PoserChoiceError(`--poser core: ${choice.why}`) : refusal;
  const spineLoad = (text: string, why: string): SkeletonData =>
    spineSkeletonData(input.skeletonText, text, (runtime) => refusing(pairRefusal(input.label, paths, why, runtime)));
  const spineData = (): SkeletonData => {
    if (data === null) {
      const why = choice === null || choice.core !== null ? 'a fallback from the core poser' : choice.why;
      const text = atlasText(why);
      requireSpineRuntime(input.label, why);
      data = spineLoad(text, why);
    }
    return data;
  };
  const chosen =
    paths === null
      ? { choice: posersOver(forced, null, forced === 'spine' ? '--poser spine' : (options.unplaced ?? 'no path to find a model document beside'), spineData), document: null }
      : choosePosers(paths.skeleton, paths.atlas, input.atlasText, forced, spineData, options.make ?? corePoser);
  choice = chosen.choice;
  if (choice.core !== null && chosen.document !== null) {
    // A rigc-compiled/2 document names its pages; a /1 document is posed only with its atlas beside it, which names them (`choosePosers`).
    const named = chosen.document.pageNames;
    const names = named ?? parseAtlasText(atlasText(choice.why)).pages.map((page) => page.name);
    // A page the build names that is not here is a build moved away from where it was built (issue #1042): the
    // core accepted these files as one build, so the refusal does not say they are not one.
    const by = named === null || paths === null ? null : join(dirname(resolve(paths.skeleton)), MODEL_DOCUMENT_FILE);
    const reading = { by, draws: 'the core draws this build from it', refusedBuild: false };
    const accepted = choice.why;
    const pageDir = by === null ? input.atlasDir : dirname(by);
    const pages = pagesAt(names, pageDir, (page) => pageRefusal(page, paths, accepted, reading));
    return { choice, facts: coreFacts(input.skeletonText, input.atlasText, choice.core, chosen.document), pages };
  }
  const text = atlasText(choice.why);
  requireSpineRuntime(input.label, choice.why);
  // `posableFromText`'s two steps, in its order — every page the atlas declares, then the skeleton — each refusing
  // by name where the pair is not one: a page that is not there (`pageRefusal`), a skeleton the runtime cannot load
  // against the atlas (`spineLoad`). The directory is called "not one build" only where the core refused its files —
  // `--poser spine` never asked the core, and a build moved whole is one build whose pages are elsewhere.
  const reading = { by: null, draws: 'spine-core draws this pair through that atlas', refusedBuild: forced !== 'spine' };
  const why = choice.why;
  const pages = pagesAt(
    atlasPageNames(text),
    input.atlasDir,
    (page) => refusing(pageRefusal(page, paths, why, reading)),
  );
  data = spineLoad(text, choice.why);
  return { choice, facts: spineFacts(data, text), pages };
}

/**
 * A candidate's facts when the core poses it (issue #1020): what the model
 * document states, read from it — the bone tree and the slot list (the core
 * poser's own, which `rosterDifference` held to the Spine file's before the
 * core was chosen) and the slot subset's roster (`coreDocumentFacts`). Since
 * issue #1026 a `rigc-compiled/3` document states the rest too — the order
 * the animations and skins are listed in (the editor's, `editorOrder`),
 * whether a stage is declared (`stage`) and its pages' `scale:` lines — and
 * nothing is read off `skeleton.json` or the atlas. A `/2` or `/1` document
 * states none of those, so they are read where they were before: the orders
 * and the stage off the skeleton's own JSON, the scale lines off the atlas
 * (`null` with it gone) — and the poser line says so (`unstatedClause`).
 */
function coreFacts(skeletonText: string, atlasText: string | null, poser: Poser, document: CoreDocumentFacts): SkeletonFacts {
  const unstated = (): Pick<SkeletonFacts, 'atlasScales' | 'animations' | 'skins' | 'declaresStage'> => {
    const spine = skeletonFacts(skeletonText, atlasText);
    return { atlasScales: spine.atlasScales, animations: spine.animations, skins: spine.skins, declaresStage: spine.declaresStage };
  };
  const read = document.stated === null ? unstated() : { ...document.stated, atlasScales: document.stated.scales };
  return {
    atlasScales: read.atlasScales,
    animations: read.animations,
    skins: read.skins,
    declaresStage: read.declaresStage,
    bones: poser.bones,
    slots: poser.slots,
    subset: (opts, skin) => subsetOver(document.subset, opts, skin),
  };
}
