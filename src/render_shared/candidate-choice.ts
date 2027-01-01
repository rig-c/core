import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { CoreInputError } from '../core/index.ts';
import { MODEL_DOCUMENT_FILE } from '../model.ts';
import { coreDocumentFacts, type CoreDocumentFacts } from '../render_core.ts';
import { rosterDifference, skeletonRosters } from './candidate-facts.ts';
import { type MakeCorePoser, type PoserChoice, type PoserName, posersOver } from './poser-choice.ts';
import type { Poser, SkeletonData, SkinRoster } from './poser.ts';

/**
 * The choice `candidatePosers` and `loadCandidate` share, refusing nothing:
 * the core poser when `skeleton.model.json` sits beside the skeleton, the
 * skeleton's bytes hash to the digest the document records (`spine.sha256`:
 * it is the file that build wrote, not one edited after it), the atlas is the
 * one beside it too, the core reads both and the document's rosters are the
 * skeleton's — read off the skeleton's own JSON (`skeletonRosters`), so
 * choosing loads nothing through spine-core (issue #1014).
 */
export function choosePosers(
  skeletonPath: string,
  atlasPath: string,
  /** The atlas file's text, or `null` when there is no file at `atlasPath` (issue #1020). */
  atlasText: string | null,
  forced: PoserName | undefined,
  spineData: () => SkeletonData,
  make: MakeCorePoser,
): { choice: PoserChoice; document: CoreDocumentFacts | null } {
  const dir = dirname(resolve(skeletonPath));
  const modelPath = join(dir, MODEL_DOCUMENT_FILE);
  let core: { poser: Poser; roster: SkinRoster } | null = null;
  let document: CoreDocumentFacts | null = null;
  let why: string;
  if (forced === 'spine') why = '--poser spine';
  else if (!existsSync(modelPath)) why = `no ${MODEL_DOCUMENT_FILE} beside ${resolve(skeletonPath)} — a Spine export, not a rigc build`;
  else if (dirname(resolve(atlasPath)) !== dir) {
    why =
      `the atlas ${resolve(atlasPath)} is not beside ${modelPath}: the document's region trims are its own build's ` +
      "atlas's, and the core would pose them against another one's pages";
  } else {
    try {
      const modelText = readFileSync(modelPath, 'utf8');
      const bytes = readFileSync(skeletonPath);
      // No atlas is `''`: a rigc-compiled/2 document draws from its own `pages`, and a /1 document is refused by name (`placementOf`). An atlas that is there is held to the document's `pages` (#1016) and refused, naming the first difference, when it is not the one the build wrote.
      const candidate = make(modelText, atlasText ?? '', modelPath, { path: resolve(skeletonPath), bytes });
      const rosters = skeletonRosters(bytes.toString('utf8'));
      const differs = rosterDifference(candidate, rosters);
      if (differs === null) {
        document = coreDocumentFacts(modelText, modelPath, rosters.skins);
        core = { poser: candidate, roster: document.roster };
        // The poser line names where the placement came from when it is not the document's own (issue #1020): a /1 document states none, and the core reads it from the atlas beside it.
        // And, since issue #1026, where the orders, the stage and the scale lines came from when the document does not state them: a /2 or /1 document's are read off the files beside it.
        const unstated = document.stated === null ? unstatedClause(resolve(skeletonPath), atlasText === null ? null : resolve(atlasPath)) : '';
        why =
          document.pageNames === null
            ? `${modelPath} — a ${document.spec} document, which does not state where each region sits on its page: that is read from ${resolve(atlasPath)}; nor ${unstated}`
            : document.stated === null
              ? `${modelPath} — a ${document.spec} document, which does not state ${unstated}`
              : modelPath;
      } else why = `${modelPath} does not describe ${resolve(skeletonPath)}: ${differs}`;
    } catch (err) {
      if (!(err instanceof CoreInputError)) throw err;
      // The reader names the document itself (`readModel`'s `where`), so a message that already starts with its path is not given it twice.
      why = `the core refused ${err.message.startsWith(`${modelPath}: `) ? err.message : `${modelPath}: ${err.message}`}`;
    }
  }
  return { choice: posersOver(forced, core, why, spineData), document: core === null ? null : document };
}

/**
 * What a `rigc-compiled/2` or `/1` document does not state and a render or a
 * check reads off the files beside it instead (issue #1026), as the poser line
 * says it: the order the skeleton lists its skins and animations in and its
 * stage, off `skeleton`, and its pages' `scale:` lines, off `atlas` — or not
 * at all where no atlas is beside it (issue #1020).
 */
function unstatedClause(skeleton: string, atlas: string | null): string {
  return (
    `the order its skins and animations are listed in or its stage, read from ${skeleton}, ` +
    `or its pages' scale: lines, ${atlas === null ? 'not read — no atlas is beside it' : `read from ${atlas}`}`
  );
}
