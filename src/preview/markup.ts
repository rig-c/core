import { backgroundHex, escapeHtml } from './encoding.ts';
import type { PreviewGate, PreviewInput } from './player.ts';

/** The header's gate line, as one element: which rigc, what ran, and what it said. */
export function gateLine(gate: PreviewGate, version: string): string {
  const said =
    `rigc ${escapeHtml(version)}, re-gated as <code>rigc validate &lt;dir&gt;</code> gates it: ${escapeHtml(gate.summary)}`;
  return gate.refusal === null
    ? `<span class="rigc-gate" data-gate="green">${said}</span>`
    : `<span class="rigc-gate" data-gate="refused" style="opacity: 1; color: #7d1d1d; font-weight: 600">${said} — ` +
        `refused: ${escapeHtml(gate.refusal)}</span>`;
}

/** What a header says its player is playing. */
function playedText(animation: string | null, animations: string[]): string {
  return animation === null
    ? 'no animation — the setup pose'
    : `${escapeHtml(animation)}${animations.length > 1 ? ` (of ${animations.length}; pick another in the controls)` : ''}`;
}

/** The header over one player: the path, what it plays, and the gate's line. */
export function headerHtml(input: PreviewInput): string {
  return (
    `<header><b>${escapeHtml(input.label)}</b> <span>— ${playedText(input.animation, input.animations)}</span>` +
    `<br>${gateLine(input.gate, input.version)}</header>`
  );
}

/**
 * The licence paragraph, spelled once for the one-candidate page and the page
 * of panes so the two cannot drift. The ballot keeps its own copy of the same
 * words: its bytes are held by `vote`'s controls, not moved by this card.
 */
export const PLAYER_LICENCE = `  It plays them in the Spine Web Player, which is NOT embedded: the script and
  stylesheet below are loaded from unpkg. The Spine Runtimes are Copyright (c)
  2013-2025 Esoteric Software LLC and are licensed under the Spine Runtimes
  License Agreement — https://esotericsoftware.com/spine-runtimes-license — which
  requires each user of a product integrating them to hold a Spine Editor
  license. Nothing owned by Esoteric Software is redistributed by rigc.`;

/**
 * The grid panes sit in, as the style lines the ballot has always carried: one
 * column per pane, one column on a narrow screen. `buildBallot` calls this too,
 * so a ballot's bytes are what they were and the two pages cannot drift.
 */
export function paneGridCss(count: number): string {
  return `  #panes { display: grid; grid-template-columns: repeat(${count}, minmax(0, 1fr)); gap: 1px; background: rgba(0, 0, 0, 0.15); }
  @media (max-width: 720px) { #panes { grid-template-columns: minmax(0, 1fr); } }
  .pane { background: ${backgroundHex()}; display: flex; flex-direction: column; min-width: 0; }`;
}

/** The box a pane's player mounts in, as the ballot styles it. */
export const PANE_STAGE_CSS = '  .stage { height: 52vh; min-height: 260px; }';

/** One pane: a heading the caller writes, over the element its player mounts in. */
export function paneSection(stageId: string, heading: string): string {
  return `<section class="pane">
  ${heading}
  <div class="stage" id="${stageId}"></div>
</section>`;
}

/** The element pane `i` (0-based) mounts its player in, numbered from 1 as the CLI numbers candidates. */
export function previewPaneId(i: number): string {
  return `rigc-player-${i + 1}`;
}
