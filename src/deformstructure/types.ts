import type { DialBoneField } from '../core/hooks.ts';

/** The record a mesh is in the model document — the identity a deform timeline keys and the core poses by. */
export interface SurveyRecord {
  skin: string;
  slot: string;
  placeholder: string;
}

/** A skin, as the survey wears it. One handle per skin: the survey keys its caches on the handle. */
export interface SurveySkin {
  readonly name: string;
}

/** A mesh a deform timeline moves, as far as the survey reads it. */
export interface SurveyMesh {
  /** The attachment's name — the record's stated `name`, else its placeholder. */
  readonly name: string;
  readonly triangles: ArrayLike<number>;
  /** Two numbers per vertex. */
  readonly worldVerticesLength: number;
  /** Whether its vertices are bound to bones (`MeshAttachment.bones !== null`). */
  readonly weighted: boolean;
  /** The other slots the deform reaches (`Attachment.timelineSlots`), read as a set. */
  readonly timelineSlots: readonly number[];
  /** The model record it is, or `null` when no skin holds it — the core then refuses to pose it, by name. */
  readonly record: SurveyRecord | null;
}

/** How the runtime gets from one key's geometry to the next. */
export type SurveyCurve = { kind: 'linear' } | { kind: 'stepped' } | { kind: 'bezier'; points: ArrayLike<number> };

/** One deform timeline of one animation. */
export interface SurveyDeformTimeline {
  /** The slot it is filed under, by index into `SurveyStructure.slotName`. */
  readonly slotIndex: number;
  /** The mesh it moves, or `null` when the attachment has a vertex array and no triangles (a bounding box, a clipping polygon, a path). */
  readonly mesh: SurveyMesh | null;
  /** Each key's time, as the runtime stores it. */
  readonly frames: ArrayLike<number>;
  /** Key `frame`'s vertex array, as the runtime holds it. */
  vertices(frame: number): ArrayLike<number> | undefined;
  /** The curve from key `frame` to key `frame + 1`. */
  curve(frame: number): SurveyCurve;
  /** The skin that holds the mesh, by name and handle (`null` when none does), and the placeholder the timeline names. */
  placement(): { skin: string; holder: SurveySkin | null; placeholder: string };
}

/** One animation, as far as the survey reads it. */
export interface SurveyAnimation {
  readonly name: string;
  /** Its deform timelines, in the runtime's order. */
  readonly deforms: readonly SurveyDeformTimeline[];
  /** Every key time of every timeline filed under one of `slots` — the times a slot's visibility can change at. */
  slotKeyTimes(slots: ReadonlySet<number>): number[];
}

/**
 * One slider constraint, as far as the survey reads it.
 *
 * ⚠️ `stated`, `reader`, `from`, `to` and `scale` are the dial's mapping and are
 * read only for a slider with a `bone`: a bone-less one's dial is its time. The
 * two readers part there and nothing reads the difference — spine-core sets no
 * property on a bone-less slider and leaves its `scale` at 0, where the model
 * document states the parser's 1 (measured, `tools/survey_hashes.ts structure`).
 */
export interface SurveySlider {
  readonly name: string;
  /** Its mix at setup. */
  readonly mix: number;
  /** The animation it applies, by name. */
  readonly animation: string;
  /** That animation's duration, as the runtime computes it. */
  readonly duration: number;
  /** Its driving bone, or `null` on the bone-less form. */
  readonly bone: string | null;
  readonly local: boolean;
  /** The bone field its property reads — `null` on a reader this file does not know. */
  readonly stated: DialBoneField | null;
  /** What that reader is called, for a report that has to name an unknown one. */
  readonly reader: string;
  /** `from` — the property value at which the animation's time is `to`. */
  readonly from: number;
  /** `to`. */
  readonly to: number;
  readonly scale: number;
  readonly loop: boolean;
}

/** Everything the survey reads of a skeleton's structure. */
export interface SurveyStructure {
  /** Every skin, one handle each, in the skeleton's order — not read by the survey, which wears the skin a timeline names; the instruments walk it. */
  readonly skins: readonly SurveySkin[];
  /** In the runtime's order. */
  readonly animations: readonly SurveyAnimation[];
  /** In the skeleton's constraint order. */
  readonly sliders: readonly SurveySlider[];
  /** A slot's name, or `#<index>` for an index that is not a slot. */
  slotName(index: number): string;
  /** How many skins carry this name — the core wears a skin by its name, so two of one name cannot be posed. */
  skinsNamed(name: string): number;
}
