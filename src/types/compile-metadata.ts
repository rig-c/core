import type { AtlasRegion } from '../atlas/reader.ts';
import type { MeshKind } from '../mesh/geometry.ts';

export interface CompiledImage {
  /** Region name = attachment name = PNG basename. */
  region: string;
  /** Atlas page name: the PNG path relative to the atlas file. */
  page: string;
  /** Absolute path on disk, for the size assertions. */
  absPath: string;
  width: number;
  height: number;
  /**
   * A per-pixel alpha channel, and only that — colour types 4 and 6.
   *
   * ⚠️ Not "this part can be transparent": indexed and greyscale art keeps its
   * transparency in a `tRNS` chunk and reads `false` here. Anything asking
   * whether the art can draw a transparent pixel wants `PngInfo.hasTransparency`
   * ([`src/png.ts`](../png.ts)), which is the distinction A19 got wrong (#215).
   */
  hasAlpha: boolean;
  isBase: boolean;
  /**
   * The atlas region this part was resolved FROM, when it came out of a
   * pre-packed atlas (`build --atlas-in`). Absent for the ordinary case, where
   * the part is a loose PNG and its region covers its page exactly.
   *
   * Carried rather than flattened because a packed region says things a loose
   * PNG cannot: where on the page it sits, how much border the packer trimmed,
   * whether it is turned. `width`/`height` above are the untrimmed DRAWING's
   * size — the region's `originalWidth`/`originalHeight` divided by the page's
   * `scale:` — so every existing reader of this interface keeps the meaning it
   * had; this field is for the two that need the rectangle itself, in the page's
   * own texels (lifting the drawing back off the page, and reporting the pack).
   *
   * ⚠️ So these two are in DIFFERENT units whenever the page declares a `scale:`
   * other than 1: `width` is world/art size, `atlas.width` is texels. See
   * `atlasScale`.
   */
  atlas?: AtlasRegion;
  /**
   * The `scale:` of the page the region above sits on, when it declares one
   * other than 1. Absent otherwise, and absent for a loose PNG.
   *
   * Present so a message can show its work: `width`/`height` are already
   * descaled, and a refusal that says "region X is 746" without saying it read
   * 373 texels at `scale: 0.5` names a number that is in neither file.
   *
   * And so a figure taken off the lifted texels can be stated in the drawing's
   * pixels, which is what `width`/`height` are in (issue #762): a distance
   * measured on this page's grid is `texels / atlasScale` pixels of the drawing,
   * and a sheet made at the drawing's size is read at the same ratio. It is the
   * value the atlas states, never one rigc measured.
   */
  atlasScale?: number;
  /**
   * The page this region sits on, when that page's file is not the size the
   * atlas declares for it (issue #750): `said` is `pageGridSaid`'s clause and
   * `sentence` is `A06`'s whole sentence (`pageGridSentence`). Absent for a
   * page whose file agrees, and for a loose PNG, which is its own page.
   *
   * Carried because the region lift (`partPlate`) addresses the page at the
   * coordinates the atlas states, and on such a file those are not where the
   * part's texels are: every reader of the lift has to know that before it
   * takes a figure off it.
   */
  pageGrid?: { said: string; sentence: string };
}

/** Slider inputs to pose together for the declared winding invariant. */
export interface DeformSliderCombination {
  inputs: Array<{ slider: string; value: number }>;
}

/**
 * Structural expectations the validator cannot read out of skeleton JSON.
 *
 * Some invariants of a rig are simply not written down in the artifact:
 * nothing in the file says "this mesh is a ribbon" or "this emitter must not
 * hang off the part that released it". The compiler knows, because the rig
 * spec's `invariants` block says so, and it hands the knowledge over rather than
 * letting the validator guess. Mutants stay honest because a mutant edits the
 * ARTIFACT while this block keeps saying what the rig was supposed to be.
 */
export interface RigInfo {
  /** The rig spec's `name`. Reported by the validator so a green names its rig. */
  archetype: string;
  /** The bone whose setup rotation carries the cut's axis, if the rig has one. */
  axisBone: string | null;
  /** Bones under the axis bone, whose translate keys must stay on the axis. */
  axisSubtree: string[];
  /** [bone, ancestor it must never have] — see `invariants.detached`. */
  detached: Array<[string, string]>;
  /** Canonical draw order (the rig's slot array), or null if it declares none. */
  slotOrder: string[] | null;
  /**
   * slot -> what built this mesh, for the kind-aware mesh assertions.
   *
   * `ring`, `ribbon` and `contour` are rigc's own generators, whose topology it
   * therefore knows: where the rim is, which edge is the entry row, that the
   * rows pair up, that a contour's hull IS every vertex it has.
   * **`authored`** is geometry that came in through the rig spec — drawn by an
   * animator, transcribed from an export — and rigc knows nothing about its
   * topology at all. An assertion that measures generator topology has nothing
   * to say about one, so it SKIPs with that as the reason rather than checking
   * a ring the mesh was never supposed to be.
   */
  meshKinds: Record<string, MeshKind | 'authored'>;
  /**
   * slot -> every bone the compiler bound this mesh to, in the order the `MESH`
   * report line prints them: the slot bone first, then the control bones the
   * generator named.
   *
   * ⭐ A20 reads it to ask the one question a weighted run cannot answer about
   * itself — whether a bone the mesh DECLARES is bound by any vertex at all. A
   * ring that named two grips and bound one was a green build on every
   * per-vertex rule there is, because each of those rules reads a vertex and the
   * missing bone is in none of them (issue #684).
   *
   * ⚠️ On an `authored` mesh this is the set the weights themselves name, so it
   * is a tautology there and A20's clause skips it with the rest of the
   * generator policy — rigc did not choose those bindings.
   */
  meshDeclaredBones: Record<string, string[]>;
  /**
   * Slots whose mesh carries a SOFT region on a second bone, and which bone —
   * from a generator's `soft` block.
   *
   * ⭐ A21 reads it. A rim vertex the mask CARRIED is supposed to move — that
   * is what a soft region is — so the rule splits by declaration rather than
   * being relaxed, exactly as it already splits for a ribbon's entry row: on
   * such a mesh the invariant is that a vertex is either pinned to the slot
   * bone or shared between it and the declared bone, and never anything else.
   */
  meshSoftBones: Record<string, string>;
  /**
   * Slots whose deform timelines may turn a triangle inside out, from
   * `invariants.deformMayFold`. Empty is the ordinary case, and A39 gates every
   * mesh not named here — see `RigInvariants.deformMayFold` for why the default
   * is on.
   */
  deformMayFold: string[];
  /** Explicit inputs measured together by A53, omitted when no tuples are declared. */
  deformSliderCombinations?: DeformSliderCombination[];
  /**
   * Ik and transform constraints whose mix the consumer sets, from
   * `invariants.consumerDrivenMix`, in the rig spec's order. `A47` / `A48` do
   * not measure these: a declared constraint is named on the stats line, and it
   * is the SKIP's subject when nothing else of its kind is left to measure. A
   * bare `validate <dir>` has no rig and so no declaration, and refuses every
   * muted constraint as before (issue #784).
   */
  consumerDrivenMix: Array<{ type: 'ik' | 'transform'; constraint: string; why: string }>;
  /**
   * The `why` of `invariants.idleDrivesMeshes`, or null when the rig does not
   * declare that its `idle` deforms meshes on purpose. Declared, `A15` SKIPs
   * with the renderer cost it measured, or FAILs when the `idle` keys no
   * mesh-driving bone and the declaration switches off nothing. A bare
   * `validate <dir>` has no rig, so null, and A15 refuses per bone as before.
   */
  idleDrivesMeshes: string | null;
  /**
   * The lines the rig declares some of its bones to lie along, from
   * `invariants.axes`, in the rig spec's order — each with the two bones whose
   * setup-pose world origins draw it, the bones held to it and the tolerance in
   * degrees. Empty is the ordinary case, and `A51` SKIPs on it. `parseRigSpec`
   * resolved every name and refused every shape before this was built (issue
   * #1351).
   */
  axes: Array<{ name: string; through: [string, string]; bones: string[]; tolerance: number }>;
  /**
   * The atlas region(s) the build names as its base plate — the one image
   * `A19_OVERLAY_PNGS_HAVE_ALPHA` lets be opaque — in compile order.
   *
   * A cut manifest states it: the part whose window IS the crop
   * (`CompiledImage.isBase`), with no stage box involved. A rig spec has no way
   * to state it, so a build from one names none and this is empty. `A19` reads
   * this first and falls back to "an attachment at least the stage's size" only
   * when it is empty (issue #770) — two readings that can disagree need an
   * order, and the statement outranks the measurement.
   */
  basePlates: string[];
  /** Mesh slots this rig budgets for, or null when it declares no budget. */
  meshSlotBudget: number | null;
  /** Triangles one mesh may carry, or null when the rig declares no budget. */
  meshTriangleBudget: number | null;
  /** Deepest inward advance the two masses allow, from the manifest. */
  contactDepth: number | null;
  /**
   * Deepest inward advance at which the cap contour is still covered, from the
   * manifest. Null when the cut has not measured one — A30 then says nothing
   * rather than inventing a wall.
   */
  capContainmentCeiling: number | null;
  /**
   * The bone the inserting mass hangs on. Its own inward keys spend the same
   * clearance the stroke does: if both move in, both close the gap.
   */
  massBone: string | null;
  /** Inward unit vector in SPINE world (y up), for projecting off-axis keys. */
  inwardUnit: [number, number] | null;
}

/**
 * A state the manifest lists whose art was not where the manifest said.
 *
 * Named rather than written inline in `CompileResult` because it outlives the
 * result: a compile that REFUSES returns nothing, and the drops it recorded on
 * the way to that refusal are facts about the inputs the caller still has to be
 * told (issue #671). `CompileError.droppedStates` carries them, and it can only
 * do that if the shape has a name.
 */
export interface DroppedState {
  slot: string;
  state: string;
  path: string;
  /**
   * What was consulted and came up empty, when it was not a file on disk.
   *
   * Absent on the ordinary path, where "no PNG at <path>" says everything. An
   * `--atlas-in` build opened no such file — it looked for a REGION — so
   * reporting the path would send the reader to a directory instead of to the
   * pack that is missing it.
   */
  why?: string;
}

/** Alpha-derived clipping fit, on the source plate's pixel-centre grid. */
export interface AlphaClipReport {
  target: string;
  source: string;
  alpha: number;
  tolerance: number;
  maxVertices: number;
  tracedVertices: number;
  simplifiedVertices: number;
  vertices: number;
  artPixels: number;
  coveredArt: number;
  coverage: number;
  falsePositive: number;
  falseNegative: number;
  /** Original trace-corner distance to simplified outline, in drawing pixels, before binding. */
  maxTraceDeviation: number;
  /** Maximum setup-world displacement caused by final float32 bind/world rounding, in world units. */
  maxBindingDeviationWorld: number;
  overshoot: number;
  /** source normalized UVs in the emitted clipping vertex order, including carrier crossings. */
  uvs: Array<[number, number]>;
}
