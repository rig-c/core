import { parseAtlasText } from '../../src/atlas.ts';
import { modelDeclaredDurations, rigSectionProblems } from '../../src/assertions/model/declared.ts';
import type { ModelGiven } from '../../src/assertions/model/given.ts';
import { CoreInputError, readModel } from '../../src/core/index.ts';
import { MODEL_DOCUMENT_SPEC } from '../../src/model.ts';
import type { RigInfo } from '../../src/types.ts';

/**
 * What the model side is given beside a build's document (issue #1025, cut
 * 4c-1), read off the build itself: finite stage extents and atlas page `pma`.
 */
export function modelGivenOfBuild(skeletonText: string, atlasText: string): ModelGiven {
  const parsed: unknown = JSON.parse(skeletonText);
  const header = typeof parsed === 'object' && parsed !== null ? (parsed as { skeleton?: unknown }).skeleton : undefined;
  const stated = (key: 'width' | 'height'): number | undefined => {
    const value = typeof header === 'object' && header !== null ? (header as Record<string, unknown>)[key] : undefined;
    return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
  };
  const width = stated('width');
  const height = stated('height');
  return {
    stage:
      width === undefined && height === undefined
        ? null
        : { ...(width === undefined ? {} : { width }), ...(height === undefined ? {} : { height }) },
    pma: parseAtlasText(atlasText).pages.map((page) => page.pma),
  };
}

/**
 * What the model side is to be given beside `modelText` (issue #1026).
 * Returns `undefined` for `rigc-compiled/3` documents (self-contained) or when
 * fallback `skeletonText`/`atlasText` cannot be parsed.
 */
export function modelGivenOf(modelText: string, skeletonText: string, atlasText: string): ModelGiven | undefined {
  let spec: unknown;
  try {
    const parsed: unknown = JSON.parse(modelText);
    spec = typeof parsed === 'object' && parsed !== null ? (parsed as { spec?: unknown }).spec : undefined;
  } catch {
    spec = undefined;
  }
  if (spec === MODEL_DOCUMENT_SPEC) return undefined;
  try {
    return modelGivenOfBuild(skeletonText, atlasText);
  } catch {
    return undefined;
  }
}

/** The rig info the build's own document states (`rig` section), or `undefined`. */
export function documentRig(modelText: string): RigInfo | undefined {
  try {
    const json: unknown = JSON.parse(modelText);
    if (typeof json !== 'object' || json === null || Array.isArray(json)) return undefined;
    const record = json as Record<string, unknown>;
    return rigSectionProblems(record).length === 0 ? (record.rig as RigInfo) : undefined;
  } catch (err) {
    if (err instanceof CoreInputError || err instanceof SyntaxError) return undefined;
    throw err;
  }
}

/** The declared durations the build's own document states, or `undefined`. */
export function documentDurations(modelText: string): Record<string, number> | undefined {
  try {
    return modelDeclaredDurations({ doc: readModel(modelText), json: JSON.parse(modelText) as Record<string, unknown> });
  } catch (err) {
    if (err instanceof CoreInputError || err instanceof SyntaxError) return undefined;
    throw err;
  }
}
