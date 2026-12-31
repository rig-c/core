import { hypot2 } from '../numeric.ts';
import type { Footprint } from '../render_shared.ts';
import { applyTemplateMatch } from './correlation.ts';
import { checkInputs, labelAt } from './inputs.ts';
import { visibleField } from './template.ts';
import { searchRadius } from './track.ts';
import type { Component, ComponentField, SlotSource, SlotTrack } from './types.ts';

/** A second component this close to the nearest makes a component match a guess. */
const AMBIGUITY_RATIO = 1.25;
/**
 * How much bigger than the slot a component may be and still be *that slot's*.
 *
 * Above it, the slot is inside something larger — the reference merged it with a
 * neighbour, or drew it behind one — and the component's centroid is the merged
 * blob's, not the part's.
 *
 * ⚠️ Pixel count alone is not enough, and rung 3's transcription is the proof: at
 * `heavy/f0009` the pendulum touches the block, the two label as one 1227 px blob,
 * and the pendulum's own 836 px makes that only 1.47x — under any ratio loose
 * enough to tolerate antialiasing. The blob's **bounding box** gives it away (60 px
 * wide against the slot's 39), so both tests have to pass. Erring towards "merged"
 * is the safe direction: a slot wrongly called merged still gets a drift from the
 * template matcher, where a merged blob wrongly called the slot's own reports the
 * blob's centroid as the part's position.
 */
const MERGE_RATIO = 1.6;
/** How much wider or taller than the slot a component may be, as a fraction. */
const MERGE_MARGIN = 0.1;
/** ...and never less than this, so antialiasing alone cannot trip it. */
const MERGE_MARGIN_PIXELS = 2;

/**
 * Which drawn slots' ink sits inside each component, by centroid.
 *
 * ## Why this exists: a blob one part dominates is still a blob
 *
 * The size and bounding-box tests below catch a merge when the merged neighbour is
 * a material fraction of the blob. They cannot catch the case issue #37 filed:
 * rung 2's reference merges the course, the water, the panel and both rings into
 * one component, and the **course is 81 % of it**, so the blob is only 1.24x the
 * course's own ink and barely wider than the course's own box. It passed every
 * test, and the summary line reported *"course drift 11.2 px"* — the distance from
 * the course's centroid to the centroid of a blob holding four other parts, which
 * is not a measurement of the course at all.
 *
 * One label lookup per drawn slot answers it exactly: if anything else the
 * candidate drew lands on this component's own pixels, the component is more than
 * one part and its centroid is nobody's position. That is the same judgement the
 * two-claimants rule below already makes; what was missing is that a slot which
 * never got as far as *claiming* the blob — because it was refused for being 13x
 * too small, or diverted to the template matcher — still proves the blob is shared.
 */
function occupantsOf(field: ComponentField, footprints: Map<string, Footprint>): Map<number, string[]> {
  const out = new Map<number, string[]>();
  for (const [slot, foot] of footprints) {
    if (foot.pixels === 0) continue;
    const x = Math.floor(foot.cx);
    const y = Math.floor(foot.cy);
    if (x < 0 || y < 0 || x >= field.width || y >= field.height) continue;
    const label = labelAt(field, x, y);
    if (label < 0) continue;
    const seen = out.get(label) ?? [];
    seen.push(slot);
    out.set(label, seen);
  }
  return out;
}

interface Pending {
  track: SlotTrack;
  foot: Footprint;
  claimed: Component | null;
}

/**
 * Match each drawn slot to a reference component, then template-match the rest.
 *
 * Returns the tracks in slot-name order, plus how many reference components the
 * candidate accounted for — a component nothing overlaps is something in the shot
 * the candidate has not drawn.
 */
export function matchSlots(
  footprints: Map<string, Footprint>,
  field: ComponentField,
  source: SlotSource | null,
): { tracks: SlotTrack[]; matchedComponents: number } {
  checkInputs(footprints, field);
  const components = field.components;
  const pending: Pending[] = [];
  const takenBy = new Map<Component, string[]>();
  const occupants = occupantsOf(field, footprints);
  /** Which component each one is, so an occupancy list can be looked up by it. */
  const idOf = new Map<Component, number>();
  components.forEach((component, id) => idOf.set(component, id));

  for (const [slot, foot] of [...footprints].sort((a, b) => a[0].localeCompare(b[0]))) {
    const track = blankTrack(slot);
    if (foot.pixels === 0) {
      track.ambiguity = 'the candidate draws nothing here — the slot is empty or entirely outside the frame';
      pending.push({ track, foot, claimed: null });
      continue;
    }
    track.candidate = {
      cx: foot.cx,
      cy: foot.cy,
      width: foot.maxX - foot.minX,
      height: foot.maxY - foot.minY,
      pixels: Math.round(foot.pixels),
    };
    const radius = searchRadius(track.candidate.width, track.candidate.height);
    track.searchRadius = radius;
    if (components.length === 0) {
      track.ambiguity = 'the reference frame is empty — nothing to match against';
      pending.push({ track, foot, claimed: null });
      continue;
    }

    // A component whose box holds this slot's centroid and is not much bigger than
    // the slot is that slot's own blob. One much bigger than the slot is a merge:
    // its centroid is the merged shape's and says nothing about this part.
    const covering = components.filter(
      (c) => foot.cx >= c.minX - 1 && foot.cx <= c.maxX + 1 && foot.cy >= c.minY - 1 && foot.cy <= c.maxY + 1,
    );
    const width = track.candidate.width;
    const height = track.candidate.height;
    const margin = Math.max(MERGE_MARGIN_PIXELS, MERGE_MARGIN * Math.max(width, height));
    const own = covering
      .filter(
        (c) =>
          c.pixels <= foot.pixels * MERGE_RATIO &&
          c.maxX - c.minX <= width + margin &&
          c.maxY - c.minY <= height + margin,
      )
      .sort((a, b) => Math.abs(a.pixels - foot.pixels) - Math.abs(b.pixels - foot.pixels))[0];

    // Containment plus a compatible size is a far stronger claim than nearest
    // centroid, so it is taken at face value and the runner-up test below — which
    // exists to catch a *guess* — does not apply to it.
    if (own) {
      fillComponentMatch(track, foot, own);
      claim(takenBy, own, slot);
      pending.push({ track, foot, claimed: own });
      continue;
    }

    if (covering.length > 0) {
      const biggest = covering.sort((a, b) => b.pixels - a.pixels)[0];
      track.ambiguity =
        `this slot is inside a reference component ${(biggest.pixels / Math.max(1, foot.pixels)).toFixed(1)}x its ` +
        `size and ${biggest.maxX - biggest.minX}x${biggest.maxY - biggest.minY} px against its ${width}x${height} — ` +
        'the reference merged it with something it touches or is drawn behind';
      pending.push({ track, foot, claimed: null });
      continue;
    }

    // Nothing contains it: the slot landed in open background. Nearest centroid is
    // a guess, so it is bounded by what this slot could plausibly have moved, and
    // a rival about as near makes it a guess between two things.
    const ranked = components
      .map((c) => ({ c, d: hypot2(c.cx - foot.cx, c.cy - foot.cy) }))
      .sort((a, b) => a.d - b.d);
    const nearest = ranked[0];
    if (nearest.d > radius) {
      track.ambiguity =
        `the nearest reference component is ${nearest.d.toFixed(1)} px away, past the ${radius} px this ` +
        `${Math.round(Math.max(track.candidate.width, track.candidate.height))} px slot could have moved and still ` +
        'be itself';
      pending.push({ track, foot, claimed: null });
      continue;
    }
    if (ranked[1] && ranked[1].d <= nearest.d * AMBIGUITY_RATIO) {
      track.ambiguity =
        `two reference components are about equally near (${nearest.d.toFixed(1)} px and ${ranked[1].d.toFixed(1)} px)`;
      pending.push({ track, foot, claimed: null });
      continue;
    }
    fillComponentMatch(track, foot, nearest.c);
    claim(takenBy, nearest.c, slot);
    pending.push({ track, foot, claimed: nearest.c });
  }

  // A component two slots both claim is one blob the reference merged. Neither
  // claim is a measurement of its slot, so both drop to the template matcher.
  for (const [component, claimants] of takenBy) {
    if (claimants.length < 2) continue;
    for (const entry of pending) {
      if (!claimants.includes(entry.track.slot)) continue;
      const others = claimants.filter((s) => s !== entry.track.slot);
      entry.track.ambiguity =
        `shares one reference component with ${others.map((s) => JSON.stringify(s)).join(', ')} — they touch or ` +
        'overlap in this frame';
      entry.claimed = component;
      clearMatch(entry.track);
    }
  }

  // ...and a component ONE slot claimed while other ink of the candidate's sits
  // inside it is the same blob by the other route — the one that reported a
  // dominant part's distance to a five-part blob as that part's drift (#37). The
  // claim goes to the template matcher for the same reason: a centroid shared by
  // several parts is not this part's position.
  for (const entry of pending) {
    if (entry.claimed === null || entry.track.ambiguity !== null) continue;
    const id = idOf.get(entry.claimed);
    if (id === undefined) continue;
    const others = (occupants.get(id) ?? []).filter((slot) => slot !== entry.track.slot);
    if (others.length === 0) continue;
    entry.track.ambiguity =
      `this slot's reference component also holds ${others.map((s) => JSON.stringify(s)).join(', ')} — ` +
      `${entry.claimed.pixels} px of blob against this slot's own ${Math.round(entry.foot.pixels)} px, so its ` +
      "centroid is the merged shape's and not this part's";
    clearMatch(entry.track);
  }

  // The fallback: anything the components could not attribute, correlated against
  // the pixels of its own that the candidate's composite lets show. The owner mask
  // is a property of the frame rather than of the slot, so it is taken once and
  // only when something is actually going to correlate against it.
  if (source) {
    const wanted = pending.filter(
      (entry) => entry.track.ambiguity !== null && entry.track.candidate !== null && entry.foot.pixels > 0,
    );
    if (wanted.length > 0) {
      const visible = visibleField(source);
      for (const entry of wanted) applyTemplateMatch(entry.track, entry.foot, source, visible);
    }
  }

  const tracks = pending.map((p) => p.track);
  return { tracks, matchedComponents: countExplained(footprints, components) };
}

function claim(takenBy: Map<Component, string[]>, component: Component, slot: string): void {
  const claimants = takenBy.get(component) ?? [];
  claimants.push(slot);
  takenBy.set(component, claimants);
}

function blankTrack(slot: string): SlotTrack {
  return {
    slot,
    candidate: null,
    method: 'none',
    reference: null,
    drift: null,
    driftX: null,
    driftY: null,
    widthDrift: null,
    heightDrift: null,
    confidence: null,
    searchRadius: null,
    wholePixel: null,
    ambiguity: null,
  };
}

function fillComponentMatch(track: SlotTrack, foot: Footprint, component: Component): void {
  track.method = 'component';
  track.reference = {
    cx: component.cx,
    cy: component.cy,
    width: component.maxX - component.minX,
    height: component.maxY - component.minY,
    pixels: component.pixels,
  };
  track.driftX = component.cx - foot.cx;
  track.driftY = component.cy - foot.cy;
  track.drift = hypot2(track.driftX, track.driftY);
  track.widthDrift = foot.maxX - foot.minX - track.reference.width;
  track.heightDrift = foot.maxY - foot.minY - track.reference.height;
}

function clearMatch(track: SlotTrack): void {
  track.method = 'none';
  track.reference = null;
  track.drift = null;
  track.driftX = null;
  track.driftY = null;
  track.widthDrift = null;
  track.heightDrift = null;
  track.wholePixel = null;
}

/**
 * How many reference components the candidate accounts for.
 *
 * Overlap rather than the drift match, and deliberately so: a slot whose drift
 * could not be measured has still *drawn* over that blob, and counting it as
 * unaccounted would report "something in the shot you have not drawn" about a part
 * that is right there. What this number is for is the opposite case — a component
 * no slot reaches at all.
 */
function countExplained(footprints: Map<string, Footprint>, components: Component[]): number {
  let explained = 0;
  for (const component of components) {
    for (const foot of footprints.values()) {
      if (foot.pixels === 0) continue;
      if (foot.minX >= component.maxX || component.minX >= foot.maxX) continue;
      if (foot.minY >= component.maxY || component.minY >= foot.maxY) continue;
      explained++;
      break;
    }
  }
  return explained;
}
