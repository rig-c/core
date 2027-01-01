/** Single-file previews and the player markup shared with ballots. */
export { backgroundHex, dataUri, embeddedJson, escapeHtml } from './preview/encoding.ts';
export { gateLine, PANE_STAGE_CSS, paneGridCss, paneSection, previewPaneId } from './preview/markup.ts';
export { buildPreviewPanes } from './preview/panes.ts';
export { ATLAS_KEY, PLAYER_LINE, PLAYER_SCRIPT_URL, PLAYER_STYLE_URL, SKELETON_KEY, type PreviewGate, type PreviewInput, type PreviewPage } from './preview/player.ts';
export { buildPreview } from './preview/single.ts';
