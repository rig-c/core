import type {
  SurveyAnimation,
  SurveyCurve,
  SurveyDeformTimeline,
  SurveyMesh,
  SurveySkin,
  SurveySlider,
  SurveyStructure,
} from '../deformstructure.ts';
import { BEZIER_POINTS, type DialField } from '../deformsurvey.ts';
import type { Posable } from '../render.ts';

type SkeletonData = Posable['data'];
type Skin = SkeletonData['skins'][number];
type Attachment = ReturnType<Skin['getAttachments']>[number]['attachment'];
type Timeline = SkeletonData['animations'][number]['timelines'][number];

interface MeshReading extends Attachment {
  readonly triangles: SurveyMesh['triangles'];
  readonly worldVerticesLength: number;
  readonly bones: readonly number[] | null;
}

interface DeformReading extends Pick<Timeline, 'frames'> {
  readonly slotIndex: number;
  readonly attachment: Attachment;
  readonly vertices: readonly ArrayLike<number>[];
}

interface SliderReading {
  readonly name: string;
  readonly setupPose: { readonly mix: number };
  readonly animation: { readonly name: string; readonly duration: number };
  readonly bone: { readonly name: string } | null;
  readonly local: boolean;
  readonly property: { readonly offset: number };
  readonly offset: number;
  readonly scale: number;
  readonly loop: boolean;
}

/**
 * Which skin holds this attachment, and under which placeholder — the other two
 * thirds of the `skin/slot/attachment` triple the format keys a deform timeline
 * on, and the triple `explain` already prints for the timeline itself.
 *
 * ⚠️ Recovered by identity rather than by name. A `DeformTimeline` carries the
 * attachment it RESOLVED to and neither the skin it came out of nor the
 * placeholder it was written as, and those two are not the same string in
 * general: a skin puts its own attachment behind a shared placeholder, which is
 * the whole point of skins. So the scan compares the attachment object, and the
 * placeholder printed is the one the spec wrote.
 *
 * ⭐ The `Skin` it found comes back with the name, because that object is what
 * the pose wears (`skeletonUnderSkin`, issue #583). Handing the pose the name
 * instead would resolve it again through `SkeletonData.findSkin`, which returns
 * the FIRST skin of that name — a second resolution that can land somewhere else
 * on a skeleton declaring two, and land there silently.
 *
 * `holder` is `null` only when no skin carries this attachment at all. Nothing
 * reaches that through `SkeletonJson`, which resolves a deform timeline's
 * attachment out of a skin before it can build the timeline, so it is the
 * defensive branch and not a case: the pose then wears nothing and behaves
 * exactly as every pose here did before #583.
 */
function placementOf(
  data: SkeletonData,
  slotIndex: number,
  attachment: Attachment,
): { skin: string; holder: Skin | null; placeholder: string } {
  for (const skin of [data.defaultSkin, ...data.skins]) {
    if (!skin) continue;
    const entries = skin.attachments[slotIndex];
    if (!entries) continue;
    // Skin.setAttachment assigns into a plain object. For "__proto__"
    // the mesh becomes its prototype, and the runtime's for-in walk can
    // then mistake the inherited timelineAttachment for a placeholder.
    for (const placeholder of Object.keys(entries)) {
      if (entries[placeholder] === attachment) return { skin: skin.name, holder: skin, placeholder };
    }
    if (Object.getPrototypeOf(entries) === attachment && skin.getAttachment(slotIndex, '__proto__') === attachment) {
      return { skin: skin.name, holder: skin, placeholder: '__proto__' };
    }
  }
  return { skin: 'default', holder: null, placeholder: attachment.name };
}

/** The parsed objects behind the runtime reader's handles — what spine-core's poser is handed. */
export interface RuntimeLinks<Mesh, Slider> {
  skin(handle: SurveySkin | null): Skin | null;
  mesh(handle: SurveyMesh): Mesh;
  slider(handle: SurveySlider): Slider;
}

/**
 * The slot timelines' key times on `slots` — every timeline carrying a
 * `slotIndex`, duck-typed (see `scanDeformSpan`'s visibility split).
 *
 * ⭐ Duck-typed rather than matched against a list of classes, because a list
 * is a thing that goes stale when the format grows a timeline and the failure
 * would be silent.
 */
function visibilityKeyTimes(timelines: readonly Timeline[], slots: ReadonlySet<number>): number[] {
  const times: number[] = [];
  for (const timeline of timelines) {
    const carrier = timeline as unknown as { slotIndex?: unknown };
    if (typeof carrier.slotIndex !== 'number' || !slots.has(carrier.slotIndex)) continue;
    const entries = timeline.getFrameEntries();
    for (let i = 0; i < timeline.getFrameCount(); i++) times.push(timeline.frames[i * entries]);
  }
  return times;
}

/**
 * Read the parsed skeleton as the survey's structure and keep its objects
 * available to the runtime poser by their handles.
 */
export function runtimeStructure<Mesh extends MeshReading, Deform extends DeformReading, Slider extends SliderReading>(
  data: SkeletonData,
  readers: {
    MeshAttachment: abstract new (...args: never[]) => Mesh;
    DeformTimeline: abstract new (...args: never[]) => Deform;
    SliderData: abstract new (...args: never[]) => Slider;
    curveStorage: (timeline: Deform) => ArrayLike<number>;
    readerField: (property: Slider['property']) => DialField | null;
  },
): { structure: SurveyStructure; links: RuntimeLinks<Mesh, Slider> } {
  const { MeshAttachment, DeformTimeline, SliderData, curveStorage, readerField } = readers;
  const skins = new Map<Skin, SurveySkin>();
  const skinBack = new Map<SurveySkin, Skin>();
  const skinOf = (skin: Skin | null): SurveySkin | null => {
    if (skin === null) return null;
    let handle = skins.get(skin);
    if (handle === undefined) {
      handle = { name: skin.name };
      skins.set(skin, handle);
      skinBack.set(handle, skin);
    }
    return handle;
  };
  const meshes = new Map<Mesh, SurveyMesh>();
  const meshBack = new Map<SurveyMesh, Mesh>();
  const meshOf = (attachment: Mesh, slotIndex: number): SurveyMesh => {
    const already = meshes.get(attachment);
    if (already !== undefined) return already;
    const placed = placementOf(data, slotIndex, attachment);
    const handle: SurveyMesh = {
      name: attachment.name,
      triangles: attachment.triangles,
      worldVerticesLength: attachment.worldVerticesLength,
      weighted: attachment.bones !== null,
      timelineSlots: attachment.timelineSlots,
      record: placed.holder === null ? null : { skin: placed.skin, slot: data.slots[slotIndex]?.name ?? `#${slotIndex}`, placeholder: placed.placeholder },
    };
    meshes.set(attachment, handle);
    meshBack.set(handle, attachment);
    return handle;
  };
  const deformOf = (timeline: Deform): SurveyDeformTimeline => {
    const attachment = timeline.attachment;
    const mesh = attachment instanceof MeshAttachment ? meshOf(attachment, timeline.slotIndex) : null;
    return {
      slotIndex: timeline.slotIndex,
      mesh,
      frames: timeline.frames,
      vertices: (frame) => timeline.vertices[frame],
      curve: (frame): SurveyCurve => {
        const curves = curveStorage(timeline);
        const code = curves[frame];
        // 1 is STEPPED and 0 LINEAR; 2 + i is BEZIER, its sampled points starting at `i`.
        if (code === 1) return { kind: 'stepped' };
        if (code === 0) return { kind: 'linear' };
        const points: number[] = [];
        for (let i = code - 2, n = code - 2 + BEZIER_POINTS * 2; i < n; i++) points.push(curves[i]);
        return { kind: 'bezier', points };
      },
      placement: () => {
        const placed = placementOf(data, timeline.slotIndex, attachment);
        return { skin: placed.skin, holder: skinOf(placed.holder), placeholder: placed.placeholder };
      },
    };
  };
  const animations: SurveyAnimation[] = data.animations.map((anim) => ({
    name: anim.name,
    deforms: anim.timelines.flatMap((timeline) => (timeline instanceof DeformTimeline ? [deformOf(timeline)] : [])),
    slotKeyTimes: (slots) => visibilityKeyTimes(anim.timelines, slots),
  }));
  const sliderBack = new Map<SurveySlider, Slider>();
  const sliders: SurveySlider[] = [];
  for (const constraint of data.constraints) {
    if (!(constraint instanceof SliderData)) continue;
    // The animation and the property are read when they are used, as they always were: only a slider with an
    // animation is planned, and only one with a bone has a property — a bone-less one's is not set at all.
    const handle: SurveySlider = {
      name: constraint.name,
      mix: constraint.setupPose.mix,
      animation: constraint.animation?.name ?? '',
      get duration() {
        return constraint.animation.duration;
      },
      bone: constraint.bone?.name ?? null,
      local: constraint.local,
      get stated() {
        return readerField(constraint.property);
      },
      get reader() {
        return constraint.property.constructor.name;
      },
      get from() {
        return constraint.property.offset;
      },
      to: constraint.offset,
      scale: constraint.scale,
      loop: constraint.loop,
    };
    sliders.push(handle);
    sliderBack.set(handle, constraint);
  }
  const structure: SurveyStructure = {
    skins: [data.defaultSkin, ...data.skins].flatMap((k, i, all) => (k !== null && all.indexOf(k) === i ? [skinOf(k) as SurveySkin] : [])),
    animations,
    sliders,
    slotName: (index) => data.slots[index]?.name ?? `#${index}`,
    skinsNamed: (name) => data.skins.filter((k) => k.name === name).length,
  };
  const foreign = (what: string): Error => new Error(`internal: spine-core's poser was handed a ${what} another reader made — it poses the parsed skeleton's own objects`);
  const links: RuntimeLinks<Mesh, Slider> = {
    skin: (handle) => {
      if (handle === null) return null;
      const skin = skinBack.get(handle);
      if (skin === undefined) throw foreign(`skin "${handle.name}"`);
      return skin;
    },
    mesh: (handle) => {
      const mesh = meshBack.get(handle);
      if (mesh === undefined) throw foreign(`mesh "${handle.name}"`);
      return mesh;
    },
    slider: (handle) => {
      const slider = sliderBack.get(handle);
      if (slider === undefined) throw foreign(`slider "${handle.name}"`);
      return slider;
    },
  };
  return { structure, links };
}
