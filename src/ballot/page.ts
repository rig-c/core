import type { BallotInput, BallotManifest } from './protocol.ts';
import { ballotManifest } from './manifest.ts';
import { ballotHtml } from './page/layout.ts';
import { playerConfig } from './page/player-config.ts';

/** What a saved vote should be called, so the page and the CLI say the same name. */
export function resultFilename(ballot: string): string {
  return `vote-${ballot}.json`;
}

/**
 * The whole ballot: the page, and the manifest that is embedded in it.
 *
 * Both, from one call, because the caller needs both and the digests are a hash
 * over every page's bytes — computing them twice is the kind of duplication
 * that eventually computes two different answers. There is no template file and
 * no build step, the same reasoning as `buildPreview`: the published package
 * carries this the way it carries every other module.
 */
export function buildBallot(input: BallotInput): { html: string; manifest: BallotManifest } {
  const manifest = ballotManifest(input);
  const configs = input.candidates.map((candidate, i) => playerConfig(candidate, input.animation, i));
  const filename = resultFilename(manifest.ballot);
  return { html: ballotHtml(input, manifest, filename, configs), manifest };
}
