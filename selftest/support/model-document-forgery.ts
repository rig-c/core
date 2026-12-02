/**
 * The \`spine.sha256\` a hand-written model document states (issue #968): a
 * well-formed digest of no file — these documents are posed on their own, never
 * beside a Spine file the render would check it against.
 */
const FORGED_SPINE_SHA256 = '0'.repeat(64);

export { FORGED_SPINE_SHA256 };
