import { modelRigInfo } from './declared.ts';
import { fileOrderedEntries } from './skin_entries.ts';
import type { ReadDocument } from './parse.ts';
import type { ModelValidateInput } from './contracts.ts';

/**
 * The attachment figures `validate()` counts over the skins it loaded (issue
 * #1114), counted over the document's skins in the file's walk order: a
 * `region` record is a region attachment, and a `mesh` or `linkedmesh` record
 * a mesh attachment — the runtime loads a linked mesh as a mesh. Written only
 * where the document read and its regions held, as the round trip writes them
 * only where it loaded the skeleton, and before any body's figure, which is
 * where `validate()` writes them.
 */
export function attachmentFigures(stats: Record<string, number | string>, read: ReadDocument): void {
  const kinds = fileOrderedEntries(read).map((entry) => entry.record.kind);
  stats.regionAttachments = kinds.filter((kind) => kind === 'region').length;
  stats.meshAttachments = kinds.filter((kind) => kind === 'mesh' || kind === 'linkedmesh').length;
}

/**
 * `rig` — the archetype the document's rig section states (`validate()` prints
 * its caller's; the model side reads the document's, issue #1054 — read
 * directly rather than through `supply.rigInfo`, whose refusal of a caller's
 * `rig` beside the document is the rules' line to print, not this figure's),
 * left out where there is no document to state one — and `profile`, the profile this
 * run was handed: the same argument both entries read off `--profile`.
 */
export function rigFigures(stats: Record<string, number | string>, read: ReadDocument | null, input: ModelValidateInput): void {
  if (read !== null) stats.rig = modelRigInfo(read).archetype;
  stats.profile = input.profile;
}
