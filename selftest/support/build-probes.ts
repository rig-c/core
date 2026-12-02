import type { ModelTwin } from './supplier-journal.ts';

/**
 * The twin of every break that writes geometry onto a linked mesh (issue #1025,
 * cut 4c-2): a linked-mesh record has no geometry field (`CORE_ATTACHMENT_FIELDS`
 * in `src/core/index.ts`, whose reader refuses a field it does not know), so the
 * keys A44 refuses exist only in the Spine text, and the clause that refuses them
 * stayed with the round trip.
 */
const LINK_GEOMETRY_IS_ENCODING: ModelTwin = {
  encodingOnly:
    'a link that states geometry of its own: a linked-mesh record has no geometry field (`CORE_ATTACHMENT_FIELDS.linkedmesh` in ' +
    'src/core/index.ts) and the reader refuses one it does not know, so the keys exist only in the Spine text',
};

/** What `compile()` throws, as a string, or null when it did not throw. */
function refusalOf(fn: () => unknown): string | null {
  try {
    fn();
    return null;
  } catch (err) {
    return (err as Error).message;
  }
}

export { LINK_GEOMETRY_IS_ENCODING, refusalOf };
