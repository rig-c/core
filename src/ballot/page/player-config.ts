import { ATLAS_KEY, backgroundHex, dataUri, SKELETON_KEY } from '../../preview.ts';
import { BallotError, type BallotCandidateInput } from '../protocol.ts';

/**
 * One player's config, in the shape `preview.ts` established.
 *
 * ⚠️ Every candidate keys its own skeleton and atlas under the SAME names, and
 * that is safe rather than lucky: `SpinePlayer` builds one `AssetManager` and
 * one `Downloader` per instance, and `setRawDataURI` writes into that
 * instance's own map. Renaming the keys per candidate would work too, but it
 * would move each atlas page's lookup under a prefix — the player resolves a
 * page as `dirname(config.atlas) + pageName` — and the value of embedding the
 * atlas text verbatim is that the file which plays is the file that was built.
 */
export function playerConfig(candidate: BallotCandidateInput, animation: string | null, candidateIndex: number): Record<string, unknown> {
  const rawDataURIs: Record<string, string> = {
    [SKELETON_KEY]: dataUri('application/json', candidate.skeletonText),
    [ATLAS_KEY]: dataUri('text/plain', candidate.atlasText),
  };
  for (let i = 0; i < candidate.pages.length; i++) {
    const { name, bytes } = candidate.pages[i];
    const field = `ballot.candidates[${candidateIndex}].pages[${i}].name`;
    const named = `BALLOT_PAGE_KEY_COLLISION: ${field} ${JSON.stringify(name)}`;
    // The map is embedded as a JavaScript object literal. "__proto__" cannot
    // carry an own image URI there, even if the writer made it an own key.
    if (name === '__proto__' || name === SKELETON_KEY || name === ATLAS_KEY) {
      throw new BallotError(`${named} is reserved by the embedded player config; required an atlas page name that can hold its own image`);
    }
    const uri = dataUri('image/png', bytes);
    // Multiple atlas entries can refer to the same file. They can share one
    // config key when that key still carries the bytes both entries name.
    if (Object.hasOwn(rawDataURIs, name) && rawDataURIs[name] !== uri) {
      throw new BallotError(`${named} repeats an atlas page name with different bytes; required identical bytes for a shared page name`);
    }
    rawDataURIs[name] = uri;
  }
  const config: Record<string, unknown> = {
    skeleton: SKELETON_KEY,
    atlas: ATLAS_KEY,
    rawDataURIs,
    showControls: true,
    alpha: false,
    backgroundColor: backgroundHex(),
  };
  // Present only when there is one, exactly as in `preview.ts`: the player
  // checks for the key rather than for a null, and `config.animation` is what
  // makes it autoplay looping.
  if (animation !== null) {
    config.animation = animation;
    config.animations = [animation];
  }
  return config;
}
