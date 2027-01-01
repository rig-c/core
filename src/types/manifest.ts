import type { SpecEnumTable, SpecTypeRow } from '../keys/spec-types.ts';

// ---------------------------------------------------------------------------
// Cut manifest (face class)
// ---------------------------------------------------------------------------

/**
 * Mesh declaration for a part — geometry, so it belongs to the manifest and not
 * to the motion spec. It says WHERE the deformable ring
 * is; the motion spec says WHEN it moves, by keying the control bone.
 */
export interface FaceManifestMesh {
  /**
   * Which generator builds this mesh. Absent means `ring`, so every manifest
   * written before the joint archetype keeps its meaning.
   *
   *   ring   — three concentric rings + a hub. The outer two are pinned (region
   *            border, then mask contour) and only the aperture ring moves.
   *   ribbon — a two-wide strip along a bone chain. Length changes, width does
   *            not, because paired vertices carry identical weights.
   */
  kind?: 'ring' | 'ribbon';
  /** Ring only. The part's own mask polygon, which is the seam. */
  hull?: 'polygon';
  /** Ring only. Aperture centre in CROP pixels (y down) — measured, not guessed. */
  center?: [number, number];
  /** Ring only. Inner ring position between centre (0) and hull (1). */
  inner?: number;
  /**
   * Ring only, legacy form: ONE control bone which the compiler CREATES as a
   * child of the slot bone. Used by archetypes that have no explicit bone tree.
   */
  control_bone?: string;
  /**
   * Control bones that already exist in the archetype's bone tree — the ring's
   * authority is split between them by angular position, so a four-grip ring
   * can expand asymmetrically without a key per vertex.
   */
  control_bones?: string[];
  /** Ribbon only. Number of cross rows; triangles = 2 * (rows - 1). */
  rows?: number;
  /** Ribbon only. The bone chain the strip rides, root first. */
  chain?: string[];
  /**
   * Directional weighting. Without it the ring deforms symmetrically about the
   * centre, which moves the upper lip and the upper teeth along with the jaw —
   * anatomically wrong, and the owner spotted it on the first review.
   *
   * `axis_deg` is the mouth line measured on the art (screen degrees, y down).
   * `ramp` is the signed distance across that axis, in part pixels, over which
   * control authority goes 0 -> 1; positive is the jaw side.
   */
  bias?: { axis_deg: number; ramp: [number, number]; note?: string };
}

export interface FaceManifestPart {
  slot: string;
  /**
   * The archetype slot this part joins on, when it differs from `slot`.
   *
   * ⚠️ A cut manifest is often ALSO the record of the pipeline that generated
   * the art, and that pipeline names parts after what they depict while a rig
   * names them after the role they play. The rig's slot table has to stay
   * single-valued — the runtime, the tooling and A26 all join on the emitted slot
   * name, and a second alias for one slot is how a slot vanishes with no error.
   * So the manifest carries the mapping and `slot` keeps meaning what its author
   * meant. Absent = the two are the same name.
   */
  rig_slot?: string;
  draw_order: number;
  /**
   * Base plate only: the unmodified crop. Explicit `null` (with no `states`)
   * means the manifest is recording a part this cut does NOT carry, and the
   * compiler skips it and reports the absence.
   */
  image?: string | null;
  /** Top-left of the part window in crop pixels, y down. */
  offset: [number, number];
  /** Part window size in pixels. Absent on the base plate (= the crop size). */
  size?: [number, number];
  /** Which key of `state_machine` drives this slot. */
  state_key?: string;
  /** state name -> PNG path relative to the manifest, or null for "base pixels". */
  states?: Record<string, string | null>;
  /** Mask polygon in CROP pixels (y down). Required when `mesh` is present. */
  polygon?: Array<[number, number]>;
  /** Promote this part's attachments from regions to ring meshes. */
  mesh?: FaceManifestMesh;
}

export interface FaceManifest {
  schema: string;
  crop: { x: number; y: number; w: number; h: number; resample: string };
  base: string;
  /** Overlay archetypes only; the joint archetype has no per-slot state list. */
  state_machine?: Record<string, string[]>;
  parts: FaceManifestPart[];

  // -- articulated-cut fields ------------------------------------------------
  /**
   * Entry point in crop pixels, y down — the origin of the cut's axis frame.
   */
  insertion?: [number, number];
  /**
   * ⭐ The one value a new cut of this archetype changes.
   * `deg` is SCREEN degrees, y down, the same convention as `mesh.bias.axis_deg`;
   * the compiler negates it into Spine's y-up CCW rotation. `unit` is the same
   * direction as a vector and is cross-checked against `deg`, because a manifest
   * that disagrees with itself is the cheapest bug to catch and the worst to
   * debug later.
   */
  axis?: { deg: number; unit: [number, number] };
  /**
   * One-way stroke amplitude in axis pixels, the extension the plate covers, and
   * the DERIVED ceiling on inward travel.
   *
   * 🎯 `contact_depth` is the owner's rule of 2026-08-22 made mechanical: the
   * swallow goes at most until the inserting mass touches the occluder. It is a
   * MEASURED fact about two plates (rigc/tools/contact.ts), so it belongs in the
   * manifest for exactly the reason `mesh.center` does — the compiler never
   * re-measures art. Assertion A29 holds every animation to it.
   */
  stroke?: {
    amplitude?: number;
    extension?: number;
    contact_depth?: number | null;
    /**
     * 🎯 The second, independent ceiling on inward travel: the deepest insert at
     * which the moving part's cap contour is still entirely inside the occluder's
     * opaque footprint. Past it the cap is DRAWN where it should be swallowed.
     *
     * It is not a restatement of `contact_depth`. Contact asks when two masses
     * collide; containment asks when the drawn flesh runs out of patch to hide
     * behind — and a cut can have one without the other. The real tier-2 cut has
     * exactly that shape: no contact ceiling at all, and a containment ceiling of
     * 118px. Measured, like every other art fact in this file. Assertion A30.
     */
    cap_containment_ceiling?: number | null;
  };
  /** ROI box, recorded for provenance; the compiler does not read it. */
  roi?: { x: number; y: number; w: number; h: number };
  /**
   * Bone positions in crop pixels, y down: `[x, y]`, or `[x, y, facing_deg]`
   * where the third element is a SCREEN-space facing angle that becomes the
   * bone's setup rotation. A grip whose local +X points radially outward turns
   * "expand the ring" into one shared translate key, which is the same trick the
   * `axis` bone plays for the stroke.
   */
  anchors?: Record<string, number[]>;
}

/**
 * The type every field of the cut manifest holds, shape by shape — what
 * `refuseValuesOfTheWrongType` refuses a manifest value against (issue #890).
 * The three interfaces above name three rows; the inline object types they
 * declare (`crop`, `axis`, `stroke`, `roi`, `mesh.bias`) are rows named
 * `<interface>.<field>`, and the selftest derives every row's keys and checked
 * types from the declarations here.
 *
 * ⚠️ A manifest has no key scan, and this table does not add one: a manifest is
 * often also the record of the pipeline that made the art and carries fields
 * rigc does not read. A key outside a row is left alone, exactly as before; a
 * key inside one must hold its type. Measured before the walk existed, 62 of 84
 * wrong-typed plants on the three fixture manifests built green —
 * `crop.h: "256"` among them — and 4 threw a TypeError from `node:path`.
 *
 * Unchecked by this walk: `mesh.kind` and `mesh.hull` (`enum`) — see
 * `MANIFEST_ENUMS`, below; `crop` and the other nested shapes, `parts` and
 * `mesh` (`object`) — the readers that walk them.
 */
export const MANIFEST_TYPES = {
  FaceManifest: {
    schema: 'string', crop: 'object', base: 'string', state_machine: 'map of string[]', parts: 'object[]',
    insertion: 'number[]', axis: 'object', stroke: 'object', roi: 'object', anchors: 'map of number[]',
  },
  'FaceManifest.crop': { x: 'number', y: 'number', w: 'number', h: 'number', resample: 'string' },
  'FaceManifest.axis': { deg: 'number', unit: 'number[]' },
  'FaceManifest.stroke': {
    amplitude: 'number', extension: 'number', contact_depth: 'number | null', cap_containment_ceiling: 'number | null',
  },
  'FaceManifest.roi': { x: 'number', y: 'number', w: 'number', h: 'number' },
  FaceManifestPart: {
    slot: 'string', rig_slot: 'string', draw_order: 'number', image: 'string | null', offset: 'number[]', size: 'number[]',
    state_key: 'string', states: 'map of string | null', polygon: 'number[][]', mesh: 'object',
  },
  FaceManifestMesh: {
    kind: 'enum', hull: 'enum', center: 'number[]', inner: 'number', control_bone: 'string', control_bones: 'string[]',
    rows: 'number', chain: 'string[]', bias: 'object',
  },
  'FaceManifestMesh.bias': { axis_deg: 'number', ramp: 'number[]', note: 'string' },
} as const satisfies Record<string, SpecTypeRow>;

/** The two mesh generators a manifest part may name (`FaceManifestMesh.kind`); absent means `ring`. */
export const MANIFEST_MESH_KINDS = ['ring', 'ribbon'] as const satisfies ReadonlyArray<NonNullable<FaceManifestMesh['kind']>>;

/**
 * Who refuses each `enum` row of `MANIFEST_TYPES` outside its set (issue #900);
 * [`SpecEnumTable`](../keys/spec-types.ts) says what an entry means.
 *
 * 🚨 `mesh.kind` was listed as held by "the manifest mesh reader", and it was
 * not held at all: that reader has three places that ask the kind, and they
 * disagreed about a value outside the two. The mesh checks read `"foo"` as a
 * ribbon, while the control-bone reader and the geometry builder read it as a
 * ring — so a ring part was refused as *a ribbon mesh needs mesh.rows and a
 * mesh.chain*, and a ribbon part as *a mesh with no control bone deforms
 * nothing*, both naming a fault the part did not have. `hull` is held: the ring
 * check refuses anything but `"polygon"` by name, and keeps that sentence.
 */
export const MANIFEST_ENUMS = {
  FaceManifestMesh: {
    kind: {
      set: MANIFEST_MESH_KINDS,
      readAs:
        'anything else was read as a ribbon by the mesh checks and as a ring by the control-bone reader and the ' +
        'geometry builder, so the refusal it got named a fault the part did not have',
    },
    hull: { owner: 'compileInto' },
  },
} as const satisfies SpecEnumTable<typeof MANIFEST_TYPES>;
