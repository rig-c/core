import type { SkinTableEntry } from '../../model.ts';

/**
 * The document spec `build` writes today (issue #1026): the `pages` section
 * (issue #1016) with each page's `pma` and `scale`, and the `stage` and
 * `editorOrder` sections — what only the Spine files beside a `/2` document
 * state.
 */
export const CORE_DOCUMENT_SPEC = 'rigc-compiled/3';

/**
 * The spec before issue #1026: `/3` without `stage`, `editorOrder` and the
 * pages' `pma` and `scale`. Read as before, with `stated` null — a reader that
 * needs those reads them off the Spine files beside the document, and says so
 * (`src/render.ts`'s poser line, the survey's order).
 */
export const CORE_DOCUMENT_SPEC_2 = 'rigc-compiled/2';

/**
 * The spec before issue #1016: `/2` without `pages`. Read as before — the
 * draw then takes where each region sits from the atlas beside the document
 * (`corePoser` in `src/render_core.ts` says so by name), because a `/1`
 * document does not state it.
 */
export const CORE_DOCUMENT_SPEC_1 = 'rigc-compiled/1';

/** Every spec this reader takes, newest first. */
export const CORE_DOCUMENT_SPECS: readonly string[] = [CORE_DOCUMENT_SPEC, CORE_DOCUMENT_SPEC_2, CORE_DOCUMENT_SPEC_1];

/** Who posed a dump the core wrote — the oracle document's `dumper`. */
export const CORE_DUMPER = 'rigc-core';

/** A refusal about the document read. Every problem is collected and named in one throw. */
export class CoreInputError extends Error {}

/** The document's sections after `spec`, in its key order (`modelDocument` in `src/model.ts`). */
export const CORE_SECTIONS = [
  // Issue #1026: `stage` (the header's setup-pose box, or null) and `editorOrder` (the order the Spine file lists skins, slot keys and animations in). `/3` only.
  'referenceScale', 'stage', 'bones', 'slots', 'skins', 'constraints', 'events', 'animations', 'editorOrder',
  'images', 'pageGrids', 'droppedStates', 'absentParts', 'meshBones', 'meshes', 'physics', 'deformTransforms', 'trackDerivations', 'rig',
  // Issue #1016: where each region sits on its page, in the atlas written beside the document (`pagesOfAtlas` in `src/model.ts`). `/2` only.
  'pages',
  // Issue #968: the digest of the `skeleton.json` written beside the document (`spineFileSha256` in `src/model.ts`).
  'spine',
] as const;

/** The sections of a `rigc-compiled/2` document: `CORE_SECTIONS` without `stage` and `editorOrder`. */
export const CORE_SECTIONS_2: readonly string[] = CORE_SECTIONS.filter((key) => key !== 'stage' && key !== 'editorOrder');

/** The sections of a `rigc-compiled/1` document: `CORE_SECTIONS_2` without `pages`. */
export const CORE_SECTIONS_1: readonly string[] = CORE_SECTIONS_2.filter((key) => key !== 'pages');

/** The fields of a page and of a region in the `pages` section, as the writer lists them (`MODEL_PAGE_FIELDS`, `MODEL_PAGE_REGION_FIELDS` in `src/model.ts`, mirrored). */
export const CORE_PAGE_FIELDS = ['name', 'width', 'height', 'pma', 'scale', 'regions'] as const;
/** A `rigc-compiled/2` page's fields: `CORE_PAGE_FIELDS` without `pma` and `scale` (issue #1026). */
export const CORE_PAGE_FIELDS_2: readonly string[] = CORE_PAGE_FIELDS.filter((key) => key !== 'pma' && key !== 'scale');
/** The stage's fields, as the writer lists them (`MODEL_STAGE_FIELDS` in `src/model.ts`, mirrored). */
export const CORE_STAGE_FIELDS = ['x', 'y', 'width', 'height'] as const;
/** The stage box's fields (issue #1168), as the writer lists them (`MODEL_STAGE_BOX_FIELDS` in `src/model.ts`, mirrored). */
export const CORE_STAGE_BOX_FIELDS = ['slot', 'attachment'] as const;
export const CORE_PAGE_REGION_FIELDS = ['name', 'x', 'y', 'width', 'height', 'offsetX', 'offsetY', 'originalWidth', 'originalHeight', 'degrees', 'index'] as const;

/** The fields a bone record may carry, as the writer lists them. A field outside this list is refused. */
export const CORE_BONE_FIELDS = ['name', 'parent', 'length', 'x', 'y', 'rotation', 'scaleX', 'scaleY', 'shearX', 'shearY', 'inheritMode', 'skinRequired', 'editor'] as const;

/** The fields a slot record may carry. */
export const CORE_SLOT_FIELDS = ['name', 'bone', 'setup', 'color', 'dark', 'blend'] as const;
/** The fields a skin record may carry. */
export const CORE_SKIN_FIELDS = ['name', 'bones', 'constraints', 'attachments'] as const;
/**
 * The fields each attachment kind's record may carry, as the writer lists them
 * (`ATTACHMENT_FIELDS` in `src/model.ts`, mirrored as the bone and slot lists
 * are). A field outside its kind's list is refused.
 */
export const CORE_ATTACHMENT_FIELDS: Readonly<Record<SkinTableEntry['kind'], readonly string[]>> = {
  mesh: ['kind', 'name', 'path', 'color', 'uvs', 'triangles', 'vertices', 'hull', 'edges', 'width', 'height', 'sequence'],
  boundingbox: ['kind', 'name', 'vertexCount', 'vertices', 'editorColor'],
  clipping: ['kind', 'name', 'end', 'convex', 'inverse', 'vertexCount', 'vertices', 'editorColor'],
  path: ['kind', 'name', 'closed', 'constantSpeed', 'vertexCount', 'vertices', 'lengths', 'editorColor'],
  region: ['kind', 'name', 'path', 'x', 'y', 'rotation', 'scaleX', 'scaleY', 'width', 'height', 'color', 'sequence', 'atlas'],
  linkedmesh: ['kind', 'name', 'path', 'source', 'skin', 'slot', 'timelines', 'width', 'height', 'color', 'sequence'],
};
/** The kinds whose shown record names an atlas region — the ones the oracle's row gives a path (the header's measurement). */
export const CORE_REGION_KINDS: ReadonlySet<SkinTableEntry['kind']> = new Set(['region', 'mesh', 'linkedmesh']);

/** The blend modes, as the runtime's enum names them (the header's measurement). */
export const CORE_BLEND_MODES = ['Normal', 'Additive', 'Multiply', 'Screen'] as const;
export type CoreBlendMode = (typeof CORE_BLEND_MODES)[number];
/** A stated blend's reading: its first letter upper-cased, when that is one of the four names; `null` otherwise. */
export function foldBlend(stated: string): CoreBlendMode | null {
  const folded = `${stated.slice(0, 1).toUpperCase()}${stated.slice(1)}`;
  return (CORE_BLEND_MODES as readonly string[]).includes(folded) ? (folded as CoreBlendMode) : null;
}
/** The five constraint kinds a document names. */
export const CORE_CONSTRAINT_KINDS = ['ik', 'transform', 'path', 'physics', 'slider'] as const;
export type CoreConstraintKind = (typeof CORE_CONSTRAINT_KINDS)[number];
/** The five inherit modes, as the rig spec spells them once its first letter is lower-cased. */
export const CORE_INHERIT_MODES = ['normal', 'onlyTranslation', 'noRotationOrReflection', 'noScale', 'noScaleOrReflection'] as const;

/**
 * The fields of a region's atlas rectangle (`ModelAtlasRect` in `src/model.ts`,
 * issue #935), every one required and a finite number.
 */
export const CORE_ATLAS_RECT_FIELDS = ['width', 'height', 'offsetX', 'offsetY', 'originalWidth', 'originalHeight'] as const;

/** The mode a stated `inheritMode` folds to — the first letter lower-cased and nothing else — or null. */
export function foldInheritMode(value: string): (typeof CORE_INHERIT_MODES)[number] | null {
  const folded = value.length === 0 ? value : value[0].toLowerCase() + value.slice(1);
  return CORE_INHERIT_MODES.find((m) => m === folded) ?? null;
}
