// A05 and A45 ask whether a file's timeline name is in a table. Inherited
// names such as "constructor" are neither timeline kinds nor colour channels.
function byName<T extends object>(entries: T): T {
  return { __proto__: null, ...entries };
}

/**
 * How many value channels each timeline carries. A curve array holds exactly
 * four numbers PER channel; anything shorter
 * multiplies `undefined` into the cubic and produces a NaN curve with no error
 * (case 6g). `null` means "this timeline takes no curve at all".
 */
const BONE_CHANNELS: Record<string, number | null> = {
  rotate: 1,
  translate: 2,
  translatex: 1,
  translatey: 1,
  scale: 2,
  scalex: 1,
  scaley: 1,
  shear: 2,
  shearx: 1,
  sheary: 1,
  inherit: null,
};
const SLOT_CHANNELS: Record<string, number | null> = {
  attachment: null,
  rgba: 4,
  rgb: 3,
  alpha: 1,
  rgba2: 7,
  rgb2: 6,
};
const ATTACHMENT_CHANNELS: Record<string, number | null> = {
  deform: 1,
  sequence: null,
};
const PHYSICS_CHANNELS: Record<string, number | null> = {
  inertia: 1,
  strength: 1,
  damping: 1,
  mass: 1,
  wind: 1,
  gravity: 1,
  mix: 1,
  reset: null,
};
const PATH_CHANNELS: Record<string, number | null> = {
  position: 1,
  spacing: 1,
  mix: 3,
};
const SLIDER_CHANNELS: Record<string, number | null> = {
  time: 1,
  mix: 1,
};
/**
 * `ik` and `transform` are ONE timeline per constraint with no sub-name — the
 * group maps a constraint name straight to a key array. There is no name in the
 * file to look up, so the walker passes the group's own name and these tables
 * hold that single entry.
 */
const IK_CHANNELS: Record<string, number | null> = { ik: 2 };
const TRANSFORM_CHANNELS: Record<string, number | null> = { transform: 6 };
/** Whole-animation timelines. None of the three can carry a curve at all. */
const DRAW_ORDER_CHANNELS: Record<string, number | null> = { drawOrder: null };
const DRAW_ORDER_FOLDER_CHANNELS: Record<string, number | null> = { drawOrderFolder: null };
const EVENT_CHANNELS: Record<string, number | null> = { events: null };

/**
 * Every timeline group `readAnimation` reads (SPEC_COVERAGE part 1-8), keyed by
 * the walker's `kind`. A05 selects its channel table from here, so a group that
 * is missing from this map is a group whose curves nobody checks.
 */
export const CHANNELS_BY_KIND: Record<TimelineKind, Record<string, number | null>> = {
  bone: byName(BONE_CHANNELS),
  slot: byName(SLOT_CHANNELS),
  ik: byName(IK_CHANNELS),
  transform: byName(TRANSFORM_CHANNELS),
  path: byName(PATH_CHANNELS),
  physics: byName(PHYSICS_CHANNELS),
  slider: byName(SLIDER_CHANNELS),
  attachment: byName(ATTACHMENT_CHANNELS),
  drawOrder: byName(DRAW_ORDER_CHANNELS),
  drawOrderFolder: byName(DRAW_ORDER_FOLDER_CHANNELS),
  event: byName(EVENT_CHANNELS),
};

/** The eleven timeline groups one animation can hold in 4.3. */
export type TimelineKind =
  | 'bone'
  | 'slot'
  | 'ik'
  | 'transform'
  | 'path'
  | 'physics'
  | 'slider'
  | 'attachment'
  | 'drawOrder'
  | 'drawOrderFolder'
  | 'event';

/** One of the three colours a slot poses: the light colour's rgb, its alpha, and the dark colour. */
export type SlotColorChannel = 'rgb' | 'alpha' | 'dark';

/**
 * Which of a slot's colour channels each of the format's five colour timelines
 * poses — the `propertyIds` each class registers in `Animation.js`
 * (`Property.rgb`, `Property.alpha`, `Property.rgb2`), under the names an author
 * reads them by.
 *
 * ⭐ **It is the whole of what makes `rgb` + `alpha` a different thing from
 * `rgba`**, and the reason it is a table rather than a fact every reader knows:
 * `RGBTimeline.apply1` writes `color.r/g/b` and never touches `color.a`,
 * `AlphaTimeline.apply` writes `color.a` alone, and `RGB2Timeline` writes the
 * light rgb and the dark colour and leaves the light alpha where it was. A
 * timeline that poses a channel poses it at EVERY time — before its first key
 * it writes the setup value (`MixFrom.setup`) — so two timelines of one slot
 * that share a channel are not two layers of one colour: the one applied later,
 * which is the one the file states later, overwrites the other everywhere, and
 * the earlier one's keys on that channel are read by nothing.
 *
 * It lives here, beside the catalogue, for `PHYSICS_POSE_RULES`' reason:
 * `compile.ts` refuses two tracks that share a channel, `A45` names the same
 * pair on a file rigc did not write, and the two have to be one criterion. The
 * compiler links no runtime, so it cannot ask a timeline for its ids; a selftest
 * control asks the linked runtime instead and holds this table to what it says.
 */
export const SLOT_COLOR_CHANNELS: Record<string, readonly SlotColorChannel[]> = byName({
  rgba: ['rgb', 'alpha'],
  rgb: ['rgb'],
  alpha: ['alpha'],
  rgba2: ['rgb', 'alpha', 'dark'],
  rgb2: ['rgb', 'dark'],
} as const);
