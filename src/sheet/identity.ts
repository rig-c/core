import { createHash } from 'node:crypto';
import { basename } from 'node:path';
import type { EnvironmentStep } from '../environment.ts';
import { MODEL_DOCUMENT_FILE, spineFileSha256 } from '../model.ts';
import type { SlotSubset } from '../render_shared.ts';
import type { SheetManifestSource } from './contract.ts';

/**
 * Build the `source` identity block for `sheet-manifest.json`: relative filenames
 * (no directory paths) and SHA-256 hex digests of the `skeleton.json` and
 * `skeleton.model.json` the sheet was rendered from.
 */
export function sheetSourceOf(
  skeletonPath: string,
  skeletonText: string | Uint8Array,
  modelText: string | Uint8Array | null,
): SheetManifestSource {
  return {
    skeleton: {
      file: basename(skeletonPath),
      sha256: spineFileSha256(skeletonText),
    },
    model:
      modelText === null
        ? null
        : {
            file: MODEL_DOCUMENT_FILE,
            sha256: spineFileSha256(modelText),
          },
  };
}

/**
 * Derive the deterministic `<rig>` identifier for frame keys from the compiled
 * model document's `rig.archetype` (`buildRigInfo` in `src/compile.ts` sets
 * `archetype: rig.name` directly from the rig spec's `name` field, and `RIG_FIELDS`
 * in `src/assertions/model/declared.ts` holds it as a required string on every
 * model document). For a foreign Spine
 * export without `skeleton.model.json`, uses the skeleton file's stem when it is
 * not `"skeleton"`, or a content-deterministic digest of `skeletonText` — never
 * the build's parent directory name, so moving or copying a build folder never
 * changes frame keys or emitted sheet bytes.
 */
export function sheetRigNameOf(
  skeletonPath: string,
  modelText: string | null,
  skeletonText?: string | Uint8Array,
): string {
  if (modelText !== null) {
    try {
      const parsed = JSON.parse(modelText) as {
        rig?: { archetype?: unknown; name?: unknown; skeleton?: { name?: unknown } };
      };
      const name = parsed.rig?.archetype ?? parsed.rig?.name ?? parsed.rig?.skeleton?.name;
      if (typeof name === 'string' && name.trim().length > 0) {
        return sanitizeNamespaceSegment(name.trim());
      }
    } catch {
      // Fall back below when model JSON is unparseable.
    }
  }
  const stem = basename(skeletonPath, '.json');
  if (stem !== 'skeleton' && stem.length > 0) {
    return sanitizeNamespaceSegment(stem);
  }
  if (skeletonText !== undefined) {
    return `skeleton-${spineFileSha256(skeletonText).slice(0, 8)}`;
  }
  return 'rig';
}

function sanitizeNamespaceSegment(segment: string): string {
  return segment.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '') || 'rig';
}

/**
 * Build the collision-free frame-key namespace `<rig>/<anim>[/<variant>]` for a
 * rendered set. Non-default skin, slot subset, environment schedule or pre-roll
 * are encoded in `<variant>` in fixed order so multiple exports loaded into a
 * shared texture cache cannot collide on frame keys.
 */
export function sheetNamespaceOf(opts: {
  rigName: string;
  setName: string;
  skin?: string;
  subset?: SlotSubset;
  environment?: EnvironmentStep[];
  preroll?: number;
  physicsMode?: 'off';
}): string {
  const rig = sanitizeNamespaceSegment(opts.rigName);
  const anim = sanitizeNamespaceSegment(opts.setName);
  const variants: string[] = [];
  if (opts.skin !== undefined) variants.push(`skin=${opts.skin}`);
  if (opts.subset !== undefined) variants.push(`${opts.subset.mode}=${opts.subset.names.join(',')}`);
  if (opts.environment !== undefined) {
    const digest = createHash('sha256').update(JSON.stringify(opts.environment)).digest('hex').slice(0, 8);
    variants.push(`env=${digest}`);
  }
  if (opts.preroll !== undefined) variants.push(`preroll=${opts.preroll}`);
  if (opts.physicsMode !== undefined) variants.push(`physics=${opts.physicsMode}`);
  return variants.length === 0 ? `${rig}/${anim}` : `${rig}/${anim}/${variants.join('+')}`;
}

/** Zero-padded frame key `<namespace>/f<NNNN>` in chronological order. */
export function sheetFrameKey(namespace: string, index: number): string {
  return `${namespace}/f${String(index).padStart(4, '0')}`;
}
