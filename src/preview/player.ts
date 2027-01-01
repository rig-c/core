/**
 * The single-file preview — a compiled artifact playing in Esoteric Software's
 * own web player, with nothing beside it.
 *
 * ⭐ Why this exists at all. `validate` answers "is this valid Spine", `check`
 * answers "does it match these frames", and neither of them can answer the
 * question a first user actually has: *does it look right?* A rig whose head sits
 * visibly off its torso compiles green, loads in `spine-core` and steps
 * numerically clean — the offsets are the ones the spec asked for. The only
 * remedy for that class of error is looking, and until this command the package
 * offered no way to look (issue #216).
 *
 * ## Why the official player, and not our own renderer
 *
 * There is a rasteriser in [`render.ts`](../render.ts) already, and `rigc render`
 * uses it. This is deliberately the other thing: `SpinePlayer` is the runtime
 * Esoteric ships, so a rig that plays here has been played by the reference
 * implementation rather than by ours. Every picture our own code draws is, at
 * some level, rigc checking its own work — this one is not, which is why issue
 * #151 settled on it as the surface a human votes on.
 *
 * ## Why one file, and what `rawDataURIs` is doing
 *
 * `SpinePlayer` normally fetches its skeleton, atlas and pages over HTTP, which
 * would make a preview a directory plus a web server — a thing to set up rather
 * than a thing to open. Its `rawDataURIs` option maps each of those paths to a
 * `data:` URI instead, and the player's downloader takes the mapping in
 * preference to the network. So the whole artifact — skeleton JSON, atlas text
 * and every page's PNG bytes — is embedded, and the result is one `.html` file
 * that plays when double-clicked and can be attached to a message.
 *
 * ⚠️ The keys are the paths the player asks for, and they must match exactly.
 * The player's texture resolution uses `parentPath + pageName`, which lets us
 * choose an asset directory while embedding the atlas text verbatim.
 *
 * ## The player is referenced, never vendored
 *
 * The `<script>` and `<link>` point at unpkg. Nothing Esoteric owns is copied
 * into this repository or into the published package — see [NOTICE.md](../../NOTICE.md)
 * — and the generated page belongs to whoever ran the command. The cost is that
 * the file needs the network the first time it is opened, which the page says out
 * loud when the script does not arrive.
 */
import { SPINE_VERSION } from '../compile.ts';
import { backgroundHex, dataUri } from './encoding.ts';

/**
 * The Spine Web Player line the generated page loads.
 *
 * Derived from the runtime line the compiler emits rather than written down
 * twice: a page playing 4.2 data in a 4.3 player (or the reverse) is a failure
 * mode nobody would look for, and this makes the two impossible to edit apart.
 *
 * The **patch** is deliberately a wildcard where `SPINE_VERSION` is exact. Data
 * compatibility is a property of the minor line, and pinning a patch would break
 * every generated page on the day spine-core ships a version the player did not.
 */
export const PLAYER_LINE = `${SPINE_VERSION.split('.').slice(0, 2).join('.')}.*`;
export const PLAYER_SCRIPT_URL = `https://unpkg.com/@esotericsoftware/spine-player@${PLAYER_LINE}/dist/iife/spine-player.js`;
export const PLAYER_STYLE_URL = `https://unpkg.com/@esotericsoftware/spine-player@${PLAYER_LINE}/dist/spine-player.css`;

/** The name the embedded skeleton and atlas are asked for under, inside the page. */
export const SKELETON_KEY = 'skeleton.json';
export const ATLAS_KEY = 'skeleton.atlas';

/** One atlas page, named exactly as the atlas spells it, with its bytes. */
export interface PreviewPage {
  /** The page name from the atlas text — a path, quite possibly a relative one. */
  name: string;
  bytes: Uint8Array;
}

export interface PreviewInput {
  skeletonText: string;
  atlasText: string;
  pages: PreviewPage[];
  /** The animation to autoplay and loop, or `null` for a skeleton with none. */
  animation: string | null;
  /** Every animation the page offers in its picker. */
  animations: string[];
  /** What the page calls itself — the skeleton's path, for the tab and the header. */
  label: string;
  /** rigc's own version, for the generated-by line and the header's gate line. */
  version: string;
  /** What the gate said about this candidate on THIS run — see `PreviewGate`. */
  gate: PreviewGate;
}

/**
 * The gate's reading of a candidate, taken when the page is written (issue #837).
 *
 * ⭐ Both strings are the validator's own lines, never a paraphrase: `summary`
 * is the `N assertions: …` line `rigc validate <dir>` prints last and `refusal`
 * is its first `FAIL` line, each without the report's gutter. The caller
 * measures them on the run that writes the page, because a figure carried over
 * from the build would be a claim about bytes nothing here read — and a bare
 * directory re-gated is NOT what `build` gated: with no rig spec and no second
 * compile, `A09` and `A18` report SKIP there, so the two runs print different
 * counts over the same files and only this one's belongs on this page.
 *
 * `refusal` is `null` on green. A refused candidate is still previewed —
 * looking at a red build is what this command is for — and its header says so
 * in the gate's words.
 */
export interface PreviewGate {
  summary: string;
  refusal: string | null;
}

/**
 * One player's config. `animation` is left off a skeleton with none rather than
 * set to null: the player checks for the key's presence, and the setup pose
 * held still is the honest picture of a rig that has no animation to play.
 */
export function previewConfig(input: PreviewInput): Record<string, unknown> {
  // With no directory, a page can collide with an embedded document or with a
  // prototype key in the player config literal and the player's asset maps.
  const needsDirectory = input.pages.some(({ name }) =>
    name === SKELETON_KEY || name === ATLAS_KEY || Object.hasOwn(Object.prototype, name),
  );
  const directory = needsDirectory ? './' : '';
  let atlasName = ATLAS_KEY;
  if (needsDirectory) {
    const pageNames = new Set(input.pages.map(({ name }) => name));
    for (let suffix = 1; pageNames.has(atlasName); suffix++) atlasName = `${suffix}-${ATLAS_KEY}`;
  }
  const atlas = directory + atlasName;
  const rawDataURIs: Record<string, string> = {
    [SKELETON_KEY]: dataUri('application/json', input.skeletonText),
    [atlas]: dataUri('text/plain', input.atlasText),
  };
  for (const page of input.pages) rawDataURIs[directory + page.name] = dataUri('image/png', page.bytes);
  const config: Record<string, unknown> = {
    skeleton: SKELETON_KEY,
    atlas,
    rawDataURIs,
    animations: input.animations,
    showControls: true,
    alpha: false,
    backgroundColor: backgroundHex(),
  };
  if (input.animation !== null) config.animation = input.animation;
  return config;
}
