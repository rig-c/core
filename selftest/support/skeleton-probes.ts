import {
  SkeletonJson,
  AtlasAttachmentLoader,
  TextureAtlas,
  RegionAttachment,
  MeshAttachment,
  type TextureAtlasRegion,
} from '@esotericsoftware/spine-core';

/** The four fields a setup stage is, as the editor and `compile` write them. */
const STAGE_BOX_FIELDS = ['x', 'y', 'width', 'height'] as const;

/** A skeleton's text with every stage field taken out of its header — the shape issue #714 counts in production. */
function withoutStageBox(skeletonText: string): string {
  const root = JSON.parse(skeletonText) as { skeleton?: Record<string, unknown> };
  for (const field of STAGE_BOX_FIELDS) delete root.skeleton?.[field];
  return `${JSON.stringify(root, null, 2)}\n`;
}

/** Which of the four stage fields a skeleton's header states as numbers. */
function stageFieldsOf(skeletonText: string): string[] {
  const header = ((JSON.parse(skeletonText) as { skeleton?: Record<string, unknown> }).skeleton ?? {}) as Record<string, unknown>;
  return STAGE_BOX_FIELDS.filter((field) => typeof header[field] === 'number');
}

/** One loaded attachment, as spine-core built it — see `loadedAttachments`. */
interface LoadedAttachment {
  /** `Attachment.name`: the stated `name`, else the placeholder (`SkeletonJson.js:526`). */
  name: string;
  /** The atlas region the first frame resolved, on a region or a mesh; `null` on the other types. */
  region: string | null;
  /** A linked mesh's source, as the `skin/slot/placeholder` it is filed under; `null` for anything else. */
  source: string | null;
  /** A region's `x` — what tells two skins' regions under one placeholder apart. */
  x: number | null;
  /** A mesh's own vertex run, as text; `null` on a link or a non-mesh. */
  vertices: string | null;
}

/**
 * Every attachment of a skeleton as spine-core loads it, keyed
 * `skin/slot/placeholder` — the name the runtime gives it, the region it drew
 * and, for a linked mesh, which filed attachment it bound (issue #796).
 *
 * 🔑 Read off the runtime, not off the JSON, because the defect this exists for
 * was a file stating plausible fields while the loaded `Attachment.name`
 * differed from the source's — and the question #541 answered wrongly, which
 * mesh a link binds when two skins share a name, is only answered by the loader.
 */
function loadedAttachments(skeletonText: string, atlasText: string): Map<string, LoadedAttachment> | string {
  try {
    const data = new SkeletonJson(new AtlasAttachmentLoader(new TextureAtlas(atlasText))).readSkeletonData(
      JSON.parse(skeletonText),
    );
    const filed = new Map<unknown, string>();
    for (const skin of data.skins) {
      for (const entry of skin.getAttachments()) filed.set(entry.attachment, `${skin.name}/${data.slots[entry.slotIndex].name}/${entry.placeholder}`);
    }
    const out = new Map<string, LoadedAttachment>();
    for (const [attachment, at] of filed) {
      const drawn = attachment instanceof RegionAttachment || attachment instanceof MeshAttachment ? attachment : null;
      const region = drawn?.sequence.regions[0] as TextureAtlasRegion | null | undefined;
      const source = attachment instanceof MeshAttachment ? attachment.getSourceMesh() : null;
      out.set(at, {
        name: (attachment as { name: string }).name,
        region: drawn === null ? null : (region?.name ?? null),
        source: source === null ? null : (filed.get(source) ?? '(unfiled)'),
        x: attachment instanceof RegionAttachment ? attachment.x : null,
        vertices: attachment instanceof MeshAttachment && source === null ? JSON.stringify(Array.from(attachment.vertices ?? [])) : null,
      });
    }
    return out;
  } catch (err) {
    return `the loader refused it: ${(err as Error).message}`;
  }
}

export { withoutStageBox, stageFieldsOf, loadedAttachments };
export type { LoadedAttachment };
