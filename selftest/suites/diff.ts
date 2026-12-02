import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { compile, editorNamesInOrder } from '../../src/compile.ts';
import {
  diffSkeletons,
  diffSkeletonValues,
  movedAgnosticMeasures,
  movedMeasures,
  movedReportedMeasures,
  movedValueMeasures,
} from '../../src/diff.ts';
import { skeletonValues } from '../../src/validate.ts';
import { harnessTemp } from '../support/harness-temp.ts';
import { probeDetail, reportCase } from '../support/report.ts';
import { ROOT } from '../support/root.ts';

type DiffAnimationPair = import('../../src/diff.ts').DiffAnimationPair;
type DiffReport = import('../../src/diff.ts').DiffReport;
type DiffSection = import('../../src/diff.ts').DiffSection;

interface DiffTally {
  partOf(suite: 'diff', phase: 'identity' | 'measure', run: () => number): number;
}

// ---------------------------------------------------------------------------
// `rigc diff` — the same discipline, applied to a comparison instead of a gate
// ---------------------------------------------------------------------------
//
// A gate is proved by making it go red; a MEASURE is proved by making it move,
// and by making the measures beside it stay still. A comparison tool whose
// numbers all wobble together tells you a rig is wrong without telling you
// where, which is the same as telling you nothing — so each case below states
// the exact set of measures its edit may disturb, and the assertion is on the
// whole set, not on membership.
//
// The fixture is a Spine example rather than one of our cuts on purpose: the
// point of `diff` is comparing against editor output, and a fixture that only
// ever sees rigc's own emitter would let a whole-format blind spot survive.
// `examples/` is gitignored, so it may be absent — and then these cases say so
// loudly instead of quietly not running.

const DIFF_FIXTURE = resolve(ROOT, 'examples/3-timing-and-spacing/export/3-timing-and-spacing-ess.json');

/**
 * The second fixture, and why one was not enough (issue #46).
 *
 * `3-timing-and-spacing-ess` has **no mesh attachment at all** — three bones,
 * two slots, two regions — so every `attachments.mesh_*` measure is vacuous
 * against it (`0/0`, ratio 1.000) and not one of D01–D07 has ever moved one. A
 * `mesh_edges` case written against that fixture would mutate nothing, move
 * nothing, and fail with an empty diff, which reads like a broken measure
 * rather than a wrong fixture.
 *
 * `6-arcs-pro` carries two weighted meshes, both with `edges` (`ball` 8 entries,
 * `tail` 116), four transform constraints and a deform timeline. So it
 * un-vacuums `mesh_vertices`, `mesh_triangles`, `mesh_weighted`, `mesh_hull`
 * and `mesh_edges` at once, and the identity control over it is worth more than
 * the one measure it was added for.
 */
const DIFF_MESH_FIXTURE = resolve(ROOT, 'examples/6-arcs/export/6-arcs-pro.json');

/**
 * The third fixture, and the only one with a slider in it (issue #1078): issue
 * #1040's probe, rebuilt from `gallery/look` — the gallery's one slider rig —
 * with its animations renamed `5, -a, 10, 2b, 01` the way #1040 renamed them.
 * None of the twelve editor exports declares a slider, so without it every case
 * about a slider's wiring would mutate nothing.
 *
 * ⚠️ The renaming is PLANTED in the built JSON rather than built, and it has to
 * be: since #1040 the compiler refuses a slider whose animation an editor import
 * would move off its index, which is exactly this probe (`PS191`). So this is the
 * build as rigc 2.0.0 wrote it, and the repointing D47 plants is the export the
 * editor wrote from it. #1040 also renamed five bones and declared five events
 * under the same names; neither reaches a slider's wiring, so neither is here.
 */
const DIFF_SLIDER_SOURCE = { rig: 'gallery/look/rig.json', motion: 'gallery/look/motion.json' };

/**
 * The fourth fixture (issue #1085): `spineboy-pro`, the one export carrying every
 * name the animations and attachments resolve that the three above do not — a
 * clipping polygon with an `end`, attachment keys on many slots, ik and transform
 * timelines, an event key, and fourteen constraints whose order poses
 * differently (reversed, 98 of its 99 sampled poses move). Without it the cases
 * about those names would mutate nothing.
 */
const DIFF_NAMES_FIXTURE = resolve(ROOT, 'examples/spineboy/export/spineboy-pro.json');

/**
 * Each fixture's atlas, for the cases that read the VALUE walk as well as the
 * structure (issue #1084): `skeletonValues` parses through spine-core, and a
 * skeleton whose attachments need regions cannot be parsed without its pack.
 */
const DIFF_ATLASES = {
  default: resolve(ROOT, 'examples/3-timing-and-spacing/export/3-timing-and-spacing.atlas'),
  mesh: resolve(ROOT, 'examples/6-arcs/export/6-arcs.atlas'),
  names: resolve(ROOT, 'examples/spineboy/export/spineboy.atlas'),
} as const;
/** `gallery/look`'s animations, renamed as #1040's probe named them, and the two copies it added. */
const DIFF_SLIDER_RENAMES: ReadonlyArray<{ name: string; from: string }> = [
  { name: '5', from: 'turn' },
  { name: '-a', from: 'tilt' },
  { name: '10', from: 'sweep' },
  { name: '2b', from: 'sweep' },
  { name: '01', from: 'tilt' },
];

/* eslint-disable @typescript-eslint/no-explicit-any */
/** #1040's probe as a skeleton's JSON text — see `DIFF_SLIDER_SOURCE` — and the atlas its build wrote. */
function diffSliderProbe(): { text: string; atlasText: string } {
  const outDir = mkdtempSync(join(harnessTemp(), 'rigc-diff-slider-probe-'));
  const built = compile({
    rigPath: resolve(ROOT, DIFF_SLIDER_SOURCE.rig),
    motionPath: resolve(ROOT, DIFF_SLIDER_SOURCE.motion),
    outDir,
  });
  const j = JSON.parse(built.skeletonText) as any;
  const was = j.animations as Record<string, unknown>;
  const sliders = (j.constraints as any[]).filter((c) => c.type === 'slider');
  if (sliders.length !== 2) throw new Error(`gallery/look declares ${sliders.length} slider(s) where #1040's probe has two`);
  for (const r of DIFF_SLIDER_RENAMES) {
    if (was[r.from] === undefined) throw new Error(`gallery/look has no animation "${r.from}" to rename "${r.name}"`);
  }
  j.animations = Object.fromEntries(DIFF_SLIDER_RENAMES.map((r) => [r.name, structuredClone(was[r.from])]));
  // Each slider follows its animation to the FIRST name it was given, which is
  // #1040's `yaw -> "5"`, `tilt -> "-a"`.
  for (const s of sliders) {
    const to = DIFF_SLIDER_RENAMES.find((r) => r.from === s.animation);
    if (to === undefined) throw new Error(`slider "${s.name}" applies "${s.animation}", which the probe does not rename`);
    s.animation = to.name;
  }
  return { text: JSON.stringify(j), atlasText: built.atlasText };
}

/**
 * What the editor writes back for a slider: the animation at the slider's old
 * index once the object is re-sorted into the comparator's order (#1040's
 * measurement). Derived from the order the parsed file lists and the order
 * `editorNamesInOrder` emits, never typed — `"-a"` and `"2b"` are what this
 * returns on the probe, not what it was told.
 */
function editorRepointedSliders(j: any): Array<{ name: string; was: string; now: string }> {
  const fileOrder = Object.keys(j.animations ?? {});
  const editorOrder = editorNamesInOrder(fileOrder, 'animations');
  return (j.constraints as any[])
    .filter((c) => c.type === 'slider' && typeof c.animation === 'string')
    .map((c) => ({ name: c.name as string, was: c.animation as string, now: editorOrder[fileOrder.indexOf(c.animation)] }))
    .filter((s) => s.now !== s.was);
}
/* eslint-enable @typescript-eslint/no-explicit-any */

/**
 * Which fixture a case mutates. `mesh` is `DIFF_MESH_FIXTURE`, `sliders` is
 * #1040's probe, `names` is `DIFF_NAMES_FIXTURE`; the default is `DIFF_FIXTURE`.
 */
type DiffFixture = 'default' | 'mesh' | 'sliders' | 'names';

interface DiffCase {
  name: string;
  why: string;
  /** Every NAME-MATCHED measure id this edit must move — exactly, no more and no fewer. */
  expect: string[];
  /**
   * The same, for the name-agnostic reports under `bones` and `slots`. Pinned
   * on every case rather than only the ones about naming: those figures are
   * what a reader is now shown beside the section mean, and a figure nothing
   * asserts on is a figure that can quietly stop moving.
   */
  expectAgnostic: string[];
  /**
   * The same again, for the `(reported)` measures. Pinned on every case for the
   * same reason and one more of its own: nothing gates on these, so a reported
   * figure that stopped moving would break no clause and fail no other control.
   */
  expectReported: string[];
  /** Which skeleton to mutate — `DIFF_FIXTURE` unless a case says otherwise. */
  fixture?: DiffFixture;
  mutate: (skeleton: Record<string, unknown>) => void;
  /**
   * The same edit, on the REFERENCE side, for the one class of case a one-sided
   * mutation cannot state (issue #620).
   *
   * Every case above this line asks *what does an edit to one file do to the
   * report*, and the untouched fixture is the answer's baseline. An omitted
   * `x`/`y` against a stage **at the origin** is a different question — it needs
   * a reference whose origin is `0`, and no fixture in the corpus has one: all
   * twelve exports under `examples/` state `x` and `y`, and all twelve are
   * nonzero. Optional, so the cases that do not name it are unchanged.
   */
  mutateReference?: (skeleton: Record<string, unknown>) => void;
  /**
   * What the moved measure's note must say, for a case whose finding is only
   * useful if the report NAMES it (issue #1078): the measure, and every phrase
   * its note has to carry — derived from the two skeletons, so a case states the
   * object and both values rather than a string typed beside it.
   */
  expectNote?: (candidate: Record<string, unknown>, reference: Record<string, unknown>) => { id: string; parts: string[] };
  /**
   * Every VALUE measure the edit must move, exactly (issue #1084), for a case
   * about a field the value walk reads. Both sides are parsed through
   * `skeletonValues` against the fixture's own atlas. Absent on a case that says
   * nothing about the value level, which is then not computed.
   */
  expectValues?: string[];
  /** What the moved value measure's note must say, as `expectNote` is for a structural one. */
  expectValueNote?: (candidate: Record<string, unknown>, reference: Record<string, unknown>) => { id: string; parts: string[] };
}

/* eslint-disable @typescript-eslint/no-explicit-any */
/** Rename every bone and slot, and every reference to one, leaving the shape alone. */
function renameEverything(j: any): void {
  const boneName = (n: string): string => `b_${n}`;
  const slotName = (n: string): string => `s_${n}`;
  for (const b of j.bones) {
    if (b.parent !== undefined) b.parent = boneName(b.parent);
    b.name = boneName(b.name);
  }
  for (const s of j.slots) {
    s.bone = boneName(s.bone);
    s.name = slotName(s.name);
  }
  for (const skin of j.skins) {
    skin.attachments = Object.fromEntries(
      Object.entries(skin.attachments).map(([slot, atts]) => [slotName(slot), atts]),
    );
  }
  for (const anim of Object.values(j.animations) as any[]) {
    if (anim.bones) anim.bones = Object.fromEntries(Object.entries(anim.bones).map(([n, t]) => [boneName(n), t]));
    if (anim.slots) anim.slots = Object.fromEntries(Object.entries(anim.slots).map(([n, t]) => [slotName(n), t]));
  }
}

const DIFF_CASES: DiffCase[] = [
  {
    name: 'D01_drop_a_bone',
    why: 'the whole bones section moves and nothing else does — a slot still names the bone it named, so the NAME-MATCHED binding figure is untouched and stays diagnostic. Name-agnostically the binding IS broken, because the bone is gone: the two reports disagree here on purpose, and that is what they are for',
    expect: [
      'bones.count',
      'bones.names',
      'bones.parent_by_name',
      'bones.order',
      'bones.length_present',
      'bones.inherit_present',
      'bones.depth_histogram',
      'bones.degree_sequence',
    ],
    expectAgnostic: [
      'bones.agnostic.count',
      'bones.agnostic.depth_histogram',
      'bones.agnostic.degree_sequence',
      'bones.agnostic.shape_histogram',
      'bones.agnostic.order_shape',
      'slots.agnostic.bone_binding_shape',
      'slots.agnostic.order_shape',
    ],
    expectReported: [],
    mutate: (j) => {
      (j as any).bones = (j as any).bones.filter((b: any) => b.name !== 'square');
    },
  },
  {
    name: 'D02_reorder_two_slots',
    why: 'the slots array IS the draw order, so this is a real defect — and it must move ONLY the order measure, or "wrong z-order" and "wrong rig" would read the same. Nothing agnostic moves: these two slots draw the same kind of attachment off the same shape of bone, so without their names they are the same slot and a swap is not observable. That is the measure the name-matched half exists to carry',
    expect: ['slots.order'],
    expectAgnostic: [],
    expectReported: [],
    mutate: (j) => {
      const slots = (j as any).slots;
      (j as any).slots = [slots[1], slots[0], ...slots.slice(2)];
    },
  },
  {
    name: 'D03_remove_an_animation',
    why:
      'every animation measure that can see a missing animation moves; event_keys does not, because neither side has ' +
      'events and a vacuous measure must not manufacture a gap. The skeleton is untouched, so no bone or slot figure ' +
      'moves in either report. Both reported RATES move too, and that is correct rather than a smear: `light` is ' +
      "keyed harder than `heavy` per second, so deleting it changes the whole shot's keys-per-second and its " +
      'keys-per-timeline. This is the case that keeps the rates honest about being AGGREGATES over the shots that ' +
      'exist — a per-animation figure would be unmoved here and would say the keying was unchanged. ' +
      '`animations.targets` moves with them since #1085: the deleted shot\'s timelines keyed bones, and those ' +
      'targets are gone. `keyed_names` does not, because this fixture keys no attachment, draw order or event',
    expect: [
      'animations.count',
      'animations.names',
      'animations.duration',
      'animations.timeline_kinds',
      'animations.key_counts',
      'animations.curve_kinds',
      'animations.draw_order',
      'animations.deform',
      'animations.targets',
    ],
    expectAgnostic: [],
    expectReported: ['animations.key_density', 'animations.keys_per_timeline'],
    mutate: (j) => {
      delete (j as any).animations.light;
    },
  },
  {
    name: 'D04_change_a_curve_kind',
    why: 'one bezier becomes stepped: same timelines, same key count, same duration. Only the curve histogram may notice, and that is the measure that carries timing quality',
    expect: ['animations.curve_kinds'],
    expectAgnostic: [],
    expectReported: [],
    mutate: (j) => {
      const keys = (j as any).animations.heavy.bones.bone.rotate;
      const at = keys.findIndex((k: any) => Array.isArray(k.curve));
      if (at < 0) throw new Error('fixture has no bezier key on heavy.bones.bone.rotate');
      keys[at].curve = 'stepped';
    },
  },
  {
    name: 'D05_rename_every_bone_and_slot',
    why: 'the case issue #21 was filed about: the same rig with its own vocabulary. Every name-keyed measure floors — including `attachments.names`, whose key embeds the slot name — and the name-agnostic reports stay at 1.000 throughout, because not one of their measures consults a name. A reader shown only the section mean would call this rig a total failure; shown the pair, they read "right shape, different words". Since #1085 two more name-keyed figures floor with them, for the same reason: `animations.targets` (every timeline keys a renamed bone) and `attachments.refs` (keyed, like `attachments.names`, by the slot)',
    expect: [
      'animations.targets',
      'attachments.refs',
      'bones.names',
      'bones.parent_by_name',
      'bones.order',
      'bones.length_present',
      'bones.inherit_present',
      'slots.names',
      'slots.order',
      'slots.bone',
      'slots.attachment',
      'slots.blend',
      'slots.color_present',
      'attachments.names',
    ],
    expectAgnostic: [],
    expectReported: [],
    mutate: (j) => renameEverything(j),
  },
  {
    name: 'D06_reparent_a_bone',
    why: 'the negative control for D05: a real structural defect, made under the SAME names, so the name-agnostic figures have to move on their own. Without this, "agnostic stays 1.000" in D05 would be indistinguishable from an agnostic report that can never move at all. `bones.names`, `bones.order` and `slots.bone` are untouched — the vocabulary is intact and only the tree changed',
    expect: ['bones.parent_by_name', 'bones.depth_histogram', 'bones.degree_sequence'],
    expectAgnostic: [
      'bones.agnostic.depth_histogram',
      'bones.agnostic.degree_sequence',
      'bones.agnostic.shape_histogram',
      'bones.agnostic.order_shape',
      'slots.agnostic.bone_binding_shape',
      'slots.agnostic.order_shape',
    ],
    expectReported: [],
    mutate: (j) => {
      const bone = (j as any).bones.find((b: any) => b.name === 'bone');
      if (!bone || bone.parent !== 'root') throw new Error('fixture bone `bone` is not a child of `root`');
      bone.parent = 'square';
    },
  },
  {
    name: 'D07_resize_a_region',
    why: 'what replaced `region_size_present` (issue #28). The old measure asked whether a size was STATED, was keyed by name, and so reported the naming gap a third time — D05 above would have moved it. This one asks how big the region is, name-agnostically, so D05 leaves it alone and an actual size difference moves it and nothing else',
    expect: ['attachments.region_size'],
    expectAgnostic: [],
    expectReported: [],
    mutate: (j) => {
      const att = (j as any).skins[0].attachments.square.square;
      if (typeof att.width !== 'number') throw new Error('fixture region `square` states no width');
      att.width += 41;
    },
  },
  {
    name: 'D08_drop_the_edges_key',
    fixture: 'mesh',
    why:
      "issue #46: `docs/LADDER.md` gates rung 6 on three features and `attachments` measured none of the third, so a " +
      'candidate that dropped its mesh `edges` scored a clean 1.000 for the meshes it kept. This is the case that ' +
      'makes the new measure fire — and it must move NOTHING else: dropping the edge list changes no vertex, no ' +
      'triangle and no weight, so "dropped nonessential editor data" and "wrong mesh" have to read differently. ' +
      'Nothing NAME-MATCHED moves at all, which is what puts the finding entirely in the reported block',
    expect: [],
    expectAgnostic: [],
    expectReported: ['attachments.mesh_edges'],
    mutate: (j) => {
      const atts = (j as any).skins[0].attachments;
      let dropped = 0;
      for (const slot of Object.values(atts) as any[]) {
        for (const att of Object.values(slot) as any[]) {
          if (att.type !== 'mesh' || !('edges' in att)) continue;
          delete att.edges;
          dropped++;
        }
      }
      if (dropped === 0) throw new Error('mesh fixture declares no `edges` on any mesh — the case would prove nothing');
    },
  },
  {
    name: 'D09_over_key_one_timeline',
    why:
      'issue #20, and the case is the failure mode rung 4 actually hit: a candidate carrying more keys than the ' +
      'reference along the same curve. `key_counts` is a histogram intersection over max(candidate, reference), so ' +
      'it moves — and it cannot say WHICH side is bigger, which is why the reported rates exist. Both of them move ' +
      'here (more keys over the same seconds, and more keys in the same eight timelines) while `timeline_kinds` and ' +
      '`duration` do not: the shot is the same length and has the same timelines in it. `curve_kinds` moves because ' +
      'the inserted keys are linear where the reference holds that span with one bezier, which is a true finding ' +
      'rather than a smear',
    expect: ['animations.key_counts', 'animations.curve_kinds'],
    expectAgnostic: [],
    expectReported: ['animations.key_density', 'animations.keys_per_timeline'],
    mutate: (j) => {
      const keys = (j as any).animations.heavy.bones.bone.rotate;
      if (!Array.isArray(keys) || keys.length < 3) throw new Error('fixture has no `heavy.bones.bone.rotate` to over-key');
      // Between the first two keys, so neither the first key's implicit t=0 nor
      // the last key's time — the shot's declared length — moves.
      const t0 = keys[0].time ?? 0;
      const t1 = keys[1].time;
      const inserted = [1, 2, 3].map((i) => ({ time: t0 + ((t1 - t0) * i) / 4, value: keys[0].value ?? 0 }));
      (j as any).animations.heavy.bones.bone.rotate = [keys[0], ...inserted, ...keys.slice(1)];
    },
  },
  {
    name: 'D37_take_the_stage_off_the_candidate',
    why:
      'issue #578, and the finding the corpus sweep could not make: a deliberately absurd unit stage `0,0,1,1` was ' +
      'handed to 37 real exports and 32 of them still read 1.000 on every measure, because no measure read the ' +
      'header at all. `bounds_present` is the one that has to move here — and `bounds_box` must NOT, because with one ' +
      'side declaring nothing there is no second box to compare and a figure invented for it would be the vacuous ' +
      '1.000 this file refuses, wearing a red coat. Nothing name-matched or name-agnostic moves: the stage is not a ' +
      'bone, a slot or an attachment, and a report that smeared it over them would say the rig changed when the ' +
      'header did',
    expect: [],
    expectAgnostic: [],
    expectReported: ['skeleton.bounds_present'],
    mutate: (j) => {
      const header = (j as any).skeleton;
      if (typeof header?.width !== 'number' || typeof header?.height !== 'number') {
        throw new Error('fixture declares no stage — the case would prove nothing');
      }
      for (const k of ['x', 'y', 'width', 'height']) delete header[k];
    },
  },
  {
    name: 'D38_move_the_stage_box_by_one_unit',
    why:
      'the other half of D37 and the reason `bounds_present` is not the whole measure: two files that both declare a ' +
      'stage agree on the QUESTION and can still disagree on the box. One unit on `x` is the smallest edit that ' +
      'says so — a transcriber who invented a stage would land here rather than on D37 — and it must leave ' +
      '`bounds_present` at 1.000, or "no stage at all" and "a stage somewhere else" would read the same',
    expect: [],
    expectAgnostic: [],
    expectReported: ['skeleton.bounds_box'],
    mutate: (j) => {
      const header = (j as any).skeleton;
      if (typeof header?.x !== 'number') throw new Error('fixture declares no stage origin — the case would prove nothing');
      header.x += 1;
    },
  },
  {
    name: 'D39_an_omitted_origin_against_a_stage_stated_at_the_origin',
    why:
      'issue #620, and the case D37 and D38 between them could not reach: neither of those has a reference whose ' +
      'origin is `0`, because no export in the corpus does — all twelve state `x` and `y` and all twelve are ' +
      'nonzero. The editor omits a header field at its default, so a stage sitting at `0,0` exports as ' +
      '`width`/`height` and NO `x`/`y`, and reading that as two absent numbers made a rigc build and its own ' +
      'export read `bounds_box` 2/4 — the same box, reported half moved. Nothing may move here: an origin the ' +
      'writer could not have spelled is not a box that travelled',
    expect: [],
    expectAgnostic: [],
    expectReported: [],
    mutate: (j) => {
      const header = (j as any).skeleton;
      if (typeof header?.width !== 'number' || typeof header?.height !== 'number') {
        throw new Error('fixture declares no stage — the case would prove nothing');
      }
      delete header.x;
      delete header.y;
    },
    mutateReference: (j) => {
      const header = (j as any).skeleton;
      header.x = 0;
      header.y = 0;
    },
  },
  {
    name: 'D40_an_omitted_origin_against_a_stage_stated_somewhere_else',
    why:
      'the other side of D39, and the reason it is a READING of the omission rather than a hole in the comparison. ' +
      'The cheap way to make D39 green is to compare only the fields both headers state, which would score this ' +
      'pair 2/2 and call a stage ten units away the same box. So the omitted origin has to be the VALUE `0` and ' +
      'read as moved against `10,0` — one unit of the four, exactly as D38 counts its own',
    expect: [],
    expectAgnostic: [],
    expectReported: ['skeleton.bounds_box'],
    mutate: (j) => {
      const header = (j as any).skeleton;
      if (typeof header?.width !== 'number' || typeof header?.height !== 'number') {
        throw new Error('fixture declares no stage — the case would prove nothing');
      }
      delete header.x;
      delete header.y;
    },
    mutateReference: (j) => {
      const header = (j as any).skeleton;
      header.x = 10;
      header.y = 0;
    },
  },
  {
    name: 'D41_an_origin_with_no_extent_is_still_not_a_stage',
    why:
      'the fence around D39: the default belongs to the ORIGIN and must not reach the extent. `headerBox` (once `stageFacts`) has ' +
      'said since #578 that a stage is declared by its `width` and `height` and that an `x`/`y` alone is an origin ' +
      'for a box that is not there, and nothing had ever made that clause fire — D37 deletes all four at once, so ' +
      'it cannot tell the rule from a rule about any header field. Here the origin stays and only the extent goes: ' +
      '`bounds_present` has to move and `bounds_box` has to stay vacuous. An extent defaulted to `0` the way the ' +
      'origin now is would read as a `0x0` stage at `0,0`, leave `bounds_present` still, and move `bounds_box` ' +
      'instead — which is this case failing rather than this case passing differently',
    expect: [],
    expectAgnostic: [],
    expectReported: ['skeleton.bounds_present'],
    mutate: (j) => {
      const header = (j as any).skeleton;
      if (typeof header?.x !== 'number' || typeof header?.y !== 'number') {
        throw new Error('fixture declares no stage origin — the case would prove nothing');
      }
      delete header.width;
      delete header.height;
    },
  },
  // --- D42-D44: the paired `animations` block, one measure at a time (#720) --
  //
  // All three take the `mesh` fixture and none of them could take the other
  // one: `6-arcs-pro` carries exactly one animation, so the two sides pair by
  // position with nothing said, which is what puts an `animations.agnostic.*`
  // block in the report at all. On `3-timing-and-spacing-ess` there is no block
  // for an edit to move, and a case written against it would pass while
  // measuring nothing.
  //
  // ⭐ These do NOT rename anything, and that is the point of where they sit.
  // The pairing controls in the identity phase ask *does a renamed copy still
  // read 1.000* — the feature. These ask *does the block MOVE when the data
  // does*, which is what stops it being a second name for 1.000. So both
  // blocks' figures fall together here and `animations.names` stays 1.000
  // throughout, because nothing touched a name.
  {
    name: 'D42_run_the_one_shot_a_second_longer',
    fixture: 'mesh',
    why:
      "the pairing's own duration measure, and the cleanest of the three: a key time is the only thing it reads, " +
      'so moving the latest key later moves `duration` in both blocks and leaves every count where it was. The ' +
      'reported `key_density` travels with it and `keys_per_timeline` does not, which is the pair those two exist ' +
      'to separate — the same keys over more seconds is a thinner shot, and the same keys in the same timelines is ' +
      'not a different keying at all',
    expect: ['animations.duration'],
    expectAgnostic: ['animations.agnostic.duration'],
    expectReported: ['animations.key_density'],
    mutate: (j) => {
      const anim = theOneShotOf(j);
      let latest: any = null;
      for (const key of timedKeysOf(anim)) if (latest === null || key.time > latest.time) latest = key;
      if (latest === null) throw new Error('the fixture keys no time at all — the case would prove nothing');
      latest.time += 1;
    },
  },
  {
    name: 'D43_key_one_bone_scale_where_it_keyed_rotation',
    fixture: 'mesh',
    why:
      'a timeline KIND, moved without moving a key. `timeline_kinds` and `key_counts` are two histograms over the ' +
      'same bucket — `<kind>.<timeline name>`, with the target dropped — so an edit that moves a timeline from one ' +
      'bucket to another necessarily moves both, and stating that here is honest where pretending to isolate it ' +
      'would need an edit no file could carry. What it does isolate is the other two: `curve_kinds` counts key ' +
      'shapes wherever they sit and both reported rates are totals, so all three stay at 1.000 while the same ' +
      'keys are declared under a different timeline',
    expect: ['animations.timeline_kinds', 'animations.key_counts'],
    expectAgnostic: ['animations.agnostic.timeline_kinds', 'animations.agnostic.key_counts'],
    expectReported: [],
    mutate: (j) => {
      const anim = theOneShotOf(j);
      for (const timelines of Object.values(anim.bones ?? {}) as any[]) {
        if (!Array.isArray(timelines.rotate) || Array.isArray(timelines.scale)) continue;
        timelines.scale = timelines.rotate;
        delete timelines.rotate;
        return;
      }
      throw new Error('no bone keys `rotate` without also keying `scale` — the case would prove nothing');
    },
  },
  {
    name: 'D44_declare_one_key_under_a_timeline_it_was_not_in',
    fixture: 'mesh',
    why:
      'a key count and nothing else, which is reachable only by MOVING a key rather than adding or dropping one. ' +
      'Every other edit to a count drags something with it — a new key is a new curve shape, a dropped key is a ' +
      'shorter shot or a missing one — while a key handed from one of a bone\'s timelines to another leaves the ' +
      'key total, the timeline total, every curve shape and the last key time exactly as they were. So this is the ' +
      'narrowest statement the block can make: `key_counts` alone, in both halves, and the two reported rates ' +
      'still 1.000 beside it',
    expect: ['animations.key_counts'],
    expectAgnostic: ['animations.agnostic.key_counts'],
    expectReported: [],
    mutate: (j) => {
      const anim = theOneShotOf(j);
      for (const timelines of Object.values(anim.bones ?? {}) as any[]) {
        if (!Array.isArray(timelines.rotate) || timelines.rotate.length < 2) continue;
        if (!Array.isArray(timelines.translatex)) continue;
        timelines.translatex.push(timelines.rotate.pop());
        return;
      }
      throw new Error('no bone keys both `rotate` (twice over) and `translatex` — the case would prove nothing');
    },
  },
  {
    name: 'D45_give_one_attachment_a_name_that_is_not_its_key',
    why:
      'issue #796, and the shape two production rebuilds had: every key in place, the texture unchanged, and the ' +
      'attachment answering to another name at runtime. Every other attachments measure is keyed by the ' +
      'placeholder, so this read 1.000 across the section before `runtime_name` existed. The `path` is pinned to ' +
      'the region the entry already resolved, so nothing about the art moves — only the name the runtime gives it',
    expect: [],
    expectAgnostic: [],
    expectReported: ['attachments.runtime_name'],
    mutate: (j) => {
      for (const skin of (j as any).skins ?? []) {
        for (const table of Object.values(skin.attachments ?? {}) as any[]) {
          for (const [placeholder, att] of Object.entries(table) as Array<[string, any]>) {
            if ((att.type ?? 'region') !== 'region' || att.name !== undefined) continue;
            att.path = att.path ?? placeholder;
            att.name = `${placeholder}-renamed`;
            return;
          }
        }
      }
      throw new Error('fixture carries no unnamed region attachment to rename — the case would prove nothing');
    },
  },
  {
    name: 'D46_state_every_attachments_own_key_as_its_name',
    why:
      'the tolerance half of D45: a stated `name` equal to the key is the name the runtime would have given it ' +
      'anyway (`getValue(map, "name", placeholder)`), so the measure reads the RUNTIME name and not the field — a ' +
      'measure that moved here would be a text comparison wearing a runtime one\'s name, and would score an export ' +
      'that spells its names out against one that leaves them to the parser',
    expect: [],
    expectAgnostic: [],
    expectReported: [],
    mutate: (j) => {
      let stated = 0;
      for (const skin of (j as any).skins ?? []) {
        for (const table of Object.values(skin.attachments ?? {}) as any[]) {
          for (const [placeholder, att] of Object.entries(table) as Array<[string, any]>) {
            if (att.name !== undefined) continue;
            att.name = placeholder;
            stated++;
          }
        }
      }
      if (stated === 0) throw new Error('fixture carries no unnamed attachment — the case would prove nothing');
    },
  },
  {
    name: 'D47_repoint_both_sliders_the_way_an_editor_import_does',
    fixture: 'sliders',
    why:
      'issue #1078, on the probe issue #1040 took through a licensed editor: the export came back with each slider ' +
      'applying the animation at its old index in the re-sorted list, and `diff` moved only `curve_kinds`, for an ' +
      'unrelated reason. The candidate is that export — the repointing derived from the two orders, not typed — and ' +
      '`constraints.refs` is the one measure that may move: the animation names, their count and every timeline ' +
      'are the same on both sides. Its note has to name each slider and both animations, because "2 of 3 ' +
      'constraints wired differently" sends a reader looking at every bone first',
    expect: ['constraints.refs'],
    expectAgnostic: [],
    expectReported: [],
    mutate: (j) => {
      const repointed = editorRepointedSliders(j);
      if (repointed.length !== 2) throw new Error(`the editor's re-sort repoints ${repointed.length} slider(s) of the probe where #1040 measured two`);
      for (const s of repointed) ((j as any).constraints as any[]).find((c) => c.name === s.name).animation = s.now;
    },
    expectNote: (_candidate, reference) => ({
      id: 'constraints.refs',
      parts: [
        '2 wired differently',
        ...editorRepointedSliders(reference).map(
          (s) => `slider constraint "${s.name}": animation ${JSON.stringify(s.now)} vs ${JSON.stringify(s.was)}`,
        ),
      ],
    }),
  },
  {
    name: 'D48_move_a_slider_to_another_property',
    fixture: 'sliders',
    why:
      'the census\'s second slider field: `property` names what the slider reads off its bone, from the set the ' +
      'parser throws outside of, and a slider moved from `rotate` to `x` drives its animation from another dial. ' +
      'Measured before this case existed, it moved no measure here and no value in the value walk either, so ' +
      'nothing in the tree compared it. `refs` alone moves',
    expect: ['constraints.refs'],
    expectAgnostic: [],
    expectReported: [],
    mutate: (j) => {
      const slider = ((j as any).constraints as any[]).find((c) => c.type === 'slider' && c.property === 'rotate');
      if (slider === undefined) throw new Error('the probe has no slider reading `rotate` — the case would prove nothing');
      slider.property = 'x';
    },
    expectNote: (candidate) => {
      const moved = ((candidate as any).constraints as any[]).find((c) => c.type === 'slider' && c.property === 'x');
      return { id: 'constraints.refs', parts: ['1 wired differently', `slider constraint "${moved?.name}": property "x" vs "rotate"`] };
    },
  },
  {
    name: 'D49_remap_a_transform_property_onto_another',
    fixture: 'mesh',
    why:
      'the census\'s transform field: the keys of `properties` are the property a transform reads and the one it ' +
      'writes, and `x>x` remapped to `x>y` moves a bone along the other axis. Same blindness as D48 — no measure ' +
      'and no value moved — because `diff` stopped at the bones and slots and the value walk skips `properties` by ' +
      'name. One constraint, so `refs` alone moves, and the note names the pair on both sides',
    expect: ['constraints.refs'],
    expectAgnostic: [],
    expectReported: [],
    mutate: (j) => {
      const remapped = ((j as any).constraints as any[]).find(
        (c) => c.type === 'transform' && Object.keys(c.properties ?? {}).join() === 'x' && Object.keys(c.properties.x.to ?? {}).join() === 'x',
      );
      if (remapped === undefined) throw new Error('fixture has no transform mapping `x` onto `x` alone — the case would prove nothing');
      remapped.properties = { x: { ...remapped.properties.x, to: { y: remapped.properties.x.to.x } } };
    },
    expectNote: (candidate) => {
      const moved = ((candidate as any).constraints as any[]).find((c) => c.type === 'transform' && c.properties?.x?.to?.y !== undefined && Object.keys(c.properties).join() === 'x');
      return { id: 'constraints.refs', parts: ['1 wired differently', `transform constraint "${moved?.name}": property "x>y" vs "x>x"`] };
    },
  },
  {
    name: 'D50_write_every_transform_properties_map_in_another_key_order',
    fixture: 'mesh',
    why:
      'the tolerance half of D49: `properties` is a JSON object, and any writer may key it in its own order — so ' +
      'the comparison reads the pairs as a set, and the same map written backwards moves nothing. A measure that ' +
      'moved here would call every re-serialised export rewired',
    expect: [],
    expectAgnostic: [],
    expectReported: [],
    mutate: (j) => {
      let reversed = 0;
      for (const c of ((j as any).constraints as any[]).filter((k) => k.type === 'transform')) {
        const from = Object.entries(c.properties ?? {}) as Array<[string, any]>;
        if (from.length < 2) continue;
        c.properties = Object.fromEntries(
          from.reverse().map(([k, v]) => [k, { ...v, to: Object.fromEntries(Object.entries(v.to ?? {}).reverse()) }]),
        );
        reversed++;
      }
      if (reversed === 0) throw new Error('fixture has no transform mapping two properties — the case would prove nothing');
    },
  },
  // ── issue #1084: the value walk's blind spots, one plant per field let back in ──
  {
    name: 'D51_move_a_transform_constraint_offset',
    fixture: 'mesh',
    why:
      'issue #1084: a transform\'s six offsets are the parser\'s `offsets` list, and the value walk skipped that key ' +
      'by name because a sequence\'s region offsets share it. Measured before this case, `tail`\'s `y` offset moved ' +
      'by 7 moved no value and moved the posed bones of every sample. Structure is untouched, so the value ' +
      'measure for constraints is the only one that may move, and its note names the offset',
    expect: [],
    expectAgnostic: [],
    expectReported: [],
    mutate: (j) => {
      const tail = ((j as any).constraints as any[]).find((c) => c.type === 'transform' && c.name === 'tail');
      if (tail === undefined) throw new Error('fixture has no transform `tail` — the case would prove nothing');
      tail.y = (tail.y ?? 0) + 7;
    },
    expectValues: ['values.constraints'],
    expectValueNote: () => ({ id: 'values.constraints', parts: ['constraints/TransformConstraintData:tail/offsets/'] }),
  },
  {
    name: 'D52_move_what_a_transform_property_adds_on_the_way_out',
    fixture: 'mesh',
    why:
      'issue #1084: everything inside `properties` was skipped by name (`derived from the constraint`, which it is ' +
      'not — it is the file\'s from/to map). The `to` entry\'s `offset` is added to what the transform writes; set ' +
      'from 0 to 5 on `tail`\'s `x>x`, it moved no value and moved every sampled pose',
    expect: [],
    expectAgnostic: [],
    expectReported: [],
    mutate: (j) => {
      const to = ((j as any).constraints as any[]).find((c) => c.name === 'tail')?.properties?.x?.to?.x;
      if (to === undefined) throw new Error('fixture has no `tail` mapping x onto x — the case would prove nothing');
      to.offset = 5;
    },
    expectValues: ['values.constraints'],
    expectValueNote: () => ({ id: 'values.constraints', parts: ['constraints/TransformConstraintData:tail/properties/FromX/to/ToX/offset'] }),
  },
  {
    name: 'D53_move_a_transform_property_s_ceiling',
    fixture: 'mesh',
    why:
      'the `to` entry\'s `max`, which reaches a pose only where the transform clamps — measured on spineboy-pro\'s ' +
      '`front-foot-board-transform`: `max` 100 → 1 alone moved nothing, and with `clamp` on both sides moved 97 of the ' +
      '99 sampled poses. It is a value the file carries either way, so the walk reads it either way',
    expect: [],
    expectAgnostic: [],
    expectReported: [],
    mutate: (j) => {
      const to = ((j as any).constraints as any[]).find((c) => c.name === 'tail')?.properties?.x?.to?.x;
      if (to === undefined) throw new Error('fixture has no `tail` mapping x onto x — the case would prove nothing');
      to.max = 50;
    },
    expectValues: ['values.constraints'],
    expectValueNote: () => ({ id: 'values.constraints', parts: ['constraints/TransformConstraintData:tail/properties/FromX/to/ToX/max 50 vs 100'] }),
  },
  {
    name: 'D54_move_what_a_transform_property_subtracts_on_the_way_in',
    fixture: 'mesh',
    why:
      'the `from` entry\'s own `offset`, read off the source before it is mapped: 0 → 5 on `tail` moved no value and ' +
      'moved every sampled pose',
    expect: [],
    expectAgnostic: [],
    expectReported: [],
    mutate: (j) => {
      const from = ((j as any).constraints as any[]).find((c) => c.name === 'tail')?.properties?.x;
      if (from === undefined) throw new Error('fixture has no `tail` reading x — the case would prove nothing');
      from.offset = 5;
    },
    expectValues: ['values.constraints'],
    expectValueNote: () => ({ id: 'values.constraints', parts: ['constraints/TransformConstraintData:tail/properties/FromX/offset'] }),
  },
  {
    name: 'D55_remap_a_transform_property_and_see_it_in_the_values_too',
    fixture: 'mesh',
    why:
      'D49\'s plant read at the value level. The pair is now keyed by its classes (`FromX`, `ToY`) rather than by ' +
      'position, so the walk names the property written rather than moving `mixX` by a side effect, which is all ' +
      'it saw before. `constraints.refs` moves as it does in D49',
    expect: ['constraints.refs'],
    expectAgnostic: [],
    expectReported: [],
    mutate: (j) => {
      const tail = ((j as any).constraints as any[]).find((c) => c.name === 'tail');
      if (tail?.properties?.x?.to?.x === undefined) throw new Error('fixture has no `tail` mapping x onto x — the case would prove nothing');
      tail.properties = { x: { ...tail.properties.x, to: { y: tail.properties.x.to.x } } };
    },
    expectValues: ['values.constraints'],
    expectValueNote: () => ({ id: 'values.constraints', parts: ['properties/FromX/to/ToY', '(candidate only)'] }),
  },
  {
    name: 'D56_write_a_transform_properties_map_backwards_and_move_no_value',
    fixture: 'mesh',
    why:
      'the tolerance half of D52–D55 at the value level, as D50 is at the structural one: the parser\'s list ' +
      'follows the order a writer keyed the map in, and posed, that order changes nothing (measured on spineboy-pro\'s ' +
      'six-property transform). Keyed by position, the walk would have called the reversed map every property moved',
    expect: [],
    expectAgnostic: [],
    expectReported: [],
    mutate: (j) => {
      let reversed = 0;
      for (const c of ((j as any).constraints as any[]).filter((k) => k.type === 'transform')) {
        const from = Object.entries(c.properties ?? {}) as Array<[string, any]>;
        if (from.length < 2) continue;
        c.properties = Object.fromEntries(from.reverse());
        reversed++;
      }
      if (reversed === 0) throw new Error('fixture has no transform mapping two properties — the case would prove nothing');
    },
    expectValues: [],
  },
  {
    name: 'D57_move_a_slider_to_another_property_and_see_it_in_the_values',
    fixture: 'sliders',
    why:
      'D48\'s plant at the value level: a slider reading `rotate` holds a `FromRotate`, one reading `x` a `FromX`, ' +
      'and the two have the same fields, so the walk — which reads fields — saw nothing. The class is now a value ' +
      'of its own wherever it is one of several sharing a shape',
    expect: ['constraints.refs'],
    expectAgnostic: [],
    expectReported: [],
    mutate: (j) => {
      const slider = ((j as any).constraints as any[]).find((c) => c.type === 'slider' && c.property === 'rotate');
      if (slider === undefined) throw new Error('the probe has no slider reading `rotate` — the case would prove nothing');
      slider.property = 'x';
    },
    expectValues: ['values.constraints'],
    expectValueNote: (candidate) => {
      const moved = ((candidate as any).constraints as any[]).find((c) => c.type === 'slider' && c.property === 'x');
      return { id: 'values.constraints', parts: [`constraints/SliderData:${moved?.name}/property/kind "FromX" vs "FromRotate"`] };
    },
  },
  {
    name: 'D58_flip_a_slider_s_local_flag',
    fixture: 'sliders',
    why:
      'issue #1084: a slider\'s `local` shares its name with a bone pose\'s derived `local`, and the skip list ' +
      'dropped both. Flipped on `yaw`, it moved no value and moved the posed bones of 5 of `gallery/look`\'s 27 ' +
      'samples. `local` is a flag, so no structural measure may move',
    expect: [],
    expectAgnostic: [],
    expectReported: [],
    mutate: (j) => {
      const slider = ((j as any).constraints as any[]).find((c) => c.type === 'slider');
      if (slider === undefined) throw new Error('the probe has no slider — the case would prove nothing');
      slider.local = !(slider.local ?? false);
    },
    expectValues: ['values.constraints'],
    expectValueNote: (candidate) => {
      const s = ((candidate as any).constraints as any[]).find((c) => c.type === 'slider');
      return { id: 'values.constraints', parts: [`constraints/SliderData:${s?.name}/local`] };
    },
  },
  {
    name: 'D59_make_a_tinted_slot_translucent',
    fixture: 'names',
    why:
      'issue #1084, and the widest of the walk\'s blind spots: a `Color`\'s `a` and `b` share their names with two ' +
      'entries of a bone\'s world matrix, so every slot, dark, bone and attachment colour lost its alpha and its ' +
      'blue. A slot\'s alpha `ff` → `80` moved no value and changes every posed slot row. The slot already states a ' +
      'tint, so `color_present` agrees and the value measure for slots is the only one that may move',
    expect: [],
    expectAgnostic: [],
    expectReported: [],
    mutate: (j) => {
      const slot = ((j as any).slots as any[]).find((s) => typeof s.color === 'string' && s.color.length === 8 && s.color.slice(6) !== '80');
      if (slot === undefined) throw new Error('fixture has no tinted slot — the case would prove nothing');
      slot.color = `${slot.color.slice(0, 6)}80`;
    },
    expectValues: ['values.slots'],
    expectValueNote: (candidate, reference) => {
      const at = ((candidate as any).slots as any[]).findIndex((s: any, i: number) => s.color !== ((reference as any).slots as any[])[i].color);
      return { id: 'values.slots', parts: [`slots/${((candidate as any).slots as any[])[at]?.name}/setup/color/a`] };
    },
  },
  {
    name: 'D60_take_the_blue_out_of_a_tinted_slot',
    fixture: 'names',
    why: 'the other channel the matrix entries hid: a tinted slot\'s blue byte to 00, invisible to the walk before, and every posed slot row changes',
    expect: [],
    expectAgnostic: [],
    expectReported: [],
    mutate: (j) => {
      const slot = ((j as any).slots as any[]).find((s) => typeof s.color === 'string' && s.color.length === 8 && s.color.slice(4, 6) !== '00');
      if (slot === undefined) throw new Error('fixture has no tinted slot with blue in it — the case would prove nothing');
      slot.color = `${slot.color.slice(0, 4)}00${slot.color.slice(6)}`;
    },
    expectValues: ['values.slots'],
    expectValueNote: (candidate, reference) => {
      const at = ((candidate as any).slots as any[]).findIndex((s: any, i: number) => s.color !== ((reference as any).slots as any[])[i].color);
      return { id: 'values.slots', parts: [`slots/${((candidate as any).slots as any[])[at]?.name}/setup/color/b`] };
    },
  },
  {
    name: 'D61_make_a_region_attachment_translucent',
    fixture: 'names',
    why:
      'the same blind spot on an attachment\'s own colour, which the pose oracle does not read and the frame does: ' +
      'rendered, 1 of spineboy-pro\'s 190 frames changes. No structural measure reads an attachment\'s colour, so ' +
      'the value measure for attachments is the only one that may move',
    expect: [],
    expectAgnostic: [],
    expectReported: [],
    mutate: (j) => {
      for (const skin of (j as any).skins ?? []) {
        for (const table of Object.values(skin.attachments ?? {}) as any[]) {
          for (const att of Object.values(table) as any[]) {
            if ((att.type ?? 'region') !== 'region' || att.color !== undefined) continue;
            att.color = 'ffffff80';
            return;
          }
        }
      }
      throw new Error('fixture has no untinted region — the case would prove nothing');
    },
    expectValues: ['values.attachments'],
    expectValueNote: () => ({ id: 'values.attachments', parts: ['/color/a 0.5019607843137255 vs 1'] }),
  },
  // ── issue #1085: the names `diff` could not see ──────────────────────────────
  {
    name: 'D62_declare_the_constraints_in_another_order',
    fixture: 'names',
    why:
      'issue #1085: 4.3 applies its one constraint array in order, and reversed, spineboy-pro moves 98 of its 99 ' +
      'sampled poses — while every measure here read 1.000 and the value walk, which keys constraints by name, ' +
      'could not see it by construction. `constraints.order` alone moves, and its note lists both orders',
    expect: ['constraints.order'],
    expectAgnostic: [],
    expectReported: [],
    mutate: (j) => {
      const list = (j as any).constraints as any[];
      if ((list ?? []).length < 2) throw new Error('fixture has fewer than two constraints — the case would prove nothing');
      list.reverse();
    },
    expectNote: (candidate) => {
      const first = ((candidate as any).constraints as any[])[0];
      return { id: 'constraints.order', parts: ['out of order', `candidate ${first.type} constraint "${first.name}"`] };
    },
    expectValues: [],
  },
  {
    name: 'D63_move_a_bone_timeline_onto_another_bone',
    why:
      'issue #1085: `timeline_kinds` keeps a timeline\'s kind and drops its target, so a rotate timeline moved from ' +
      'one bone to another read 1.000 everywhere — and posed, it is another animation. `animations.targets` is the ' +
      'measure that names the bone, and the note names both sides\' timeline',
    expect: ['animations.targets'],
    expectAgnostic: [],
    expectReported: [],
    mutate: (j) => {
      const bones = ((j as any).bones as any[]).map((b) => b.name as string);
      for (const anim of Object.values((j as any).animations ?? {}) as any[]) {
        const keyed = Object.keys(anim.bones ?? {});
        const free = bones.find((b) => !keyed.includes(b));
        if (keyed.length === 0 || free === undefined) continue;
        anim.bones[free] = anim.bones[keyed[0]];
        delete anim.bones[keyed[0]];
        return;
      }
      throw new Error('fixture has no bone timeline with an unkeyed bone to move it to — the case would prove nothing');
    },
    expectNote: () => ({ id: 'animations.targets', parts: ['candidate only:', 'reference only:', '|bones|'] }),
  },
  {
    name: 'D64_swap_two_slots_attachment_keys',
    fixture: 'names',
    why:
      'issue #1085: an attachment key names what a slot shows from that key on, and two slots\' keys swapped ' +
      'between them keep every timeline, every key count and every kind — measured, 9 of spineboy-pro\'s 99 ' +
      'sampled draws change. `animations.keyed_names` is the measure for a key\'s names',
    expect: ['animations.keyed_names'],
    expectAgnostic: [],
    expectReported: [],
    mutate: (j) => {
      for (const anim of Object.values((j as any).animations ?? {}) as any[]) {
        const firsts = Object.entries(anim.slots ?? {})
          .filter(([, t]: [string, any]) => typeof t.attachment?.[0]?.name === 'string')
          .map(([, t]: [string, any]) => t.attachment[0]);
        const pair = firsts.find((k) => k.name !== firsts[0].name);
        if (pair === undefined) continue;
        [firsts[0].name, pair.name] = [pair.name, firsts[0].name];
        return;
      }
      throw new Error('fixture has no animation keying two slots to different attachments — the case would prove nothing');
    },
    expectNote: () => ({ id: 'animations.keyed_names', parts: ['candidate only:', '|attachment key 0|'] }),
  },
  {
    name: 'D65_move_a_draw_order_offset_onto_the_next_slot',
    fixture: 'names',
    why:
      'a draw-order key names the slot it moves: measured on spineboy-ess, an offset moved onto the next slot ' +
      'changes 9 of its 72 sampled draw orders. spineboy-pro keys no draw order, so both sides are given the same ' +
      'key and the candidate\'s names the slot after it',
    expect: ['animations.keyed_names'],
    expectAgnostic: [],
    expectReported: [],
    mutateReference: (j) => {
      const slots = (j as any).slots as any[];
      theFirstAnimationOf(j).drawOrder = [{ time: 0.2, offsets: [{ slot: slots[1].name, offset: 1 }] }];
    },
    mutate: (j) => {
      const slots = (j as any).slots as any[];
      theFirstAnimationOf(j).drawOrder = [{ time: 0.2, offsets: [{ slot: slots[2].name, offset: 1 }] }];
    },
    expectNote: (_c, reference) => ({
      id: 'animations.keyed_names',
      parts: [`|drawOrder key 0|${((reference as any).slots as any[])[2].name}`, `|drawOrder key 0|${((reference as any).slots as any[])[1].name}`],
    }),
  },
  {
    name: 'D66_fire_another_event_from_a_key',
    fixture: 'names',
    why:
      'an event key names the event it fires, and `event_keys` counts firings: a key that fires a second, identical ' +
      'event read 1.000 — measured, it changes the event block of the sample it falls in. The second event is ' +
      'declared on both sides, so `events` agrees and `keyed_names` alone moves',
    expect: ['animations.keyed_names'],
    expectAgnostic: [],
    expectReported: [],
    mutateReference: (j) => {
      const events = (j as any).events as Record<string, unknown>;
      const first = Object.keys(events)[0];
      events[`${first}-2`] = structuredClone(events[first]);
    },
    mutate: (j) => {
      const events = (j as any).events as Record<string, unknown>;
      const first = Object.keys(events)[0];
      events[`${first}-2`] = structuredClone(events[first]);
      for (const anim of Object.values((j as any).animations ?? {}) as any[]) {
        if (!Array.isArray(anim.events) || anim.events.length === 0) continue;
        anim.events[0].name = `${first}-2`;
        return;
      }
      throw new Error('fixture has no event key — the case would prove nothing');
    },
    expectNote: () => ({ id: 'animations.keyed_names', parts: ['|event key 0|'] }),
  },
  {
    name: 'D67_point_a_region_at_another_atlas_region',
    fixture: 'names',
    why:
      'issue #1085: a region\'s `path` is the atlas region it draws, and moved to the other eye of spineboy-pro it ' +
      'changes 94 of the 99 sampled draws — under every key, name and type agreeing. `attachments.refs` reads the ' +
      'region the runtime resolves',
    expect: ['attachments.refs'],
    expectAgnostic: [],
    expectReported: [],
    mutate: (j) => {
      for (const skin of (j as any).skins ?? []) {
        for (const table of Object.values(skin.attachments ?? {}) as any[]) {
          const regions = Object.entries(table).filter(([, a]: [string, any]) => (a.type ?? 'region') === 'region' && a.sequence === undefined);
          if (regions.length < 2) continue;
          (regions[0][1] as any).path = (regions[1][1] as any).path ?? (regions[1][1] as any).name ?? regions[1][0];
          return;
        }
      }
      throw new Error('fixture has no slot holding two regions — the case would prove nothing');
    },
    expectNote: () => ({ id: 'attachments.refs', parts: ['1 differ: attachment', ': path '] }),
  },
  {
    name: 'D68_end_a_clipping_polygon_at_another_slot',
    fixture: 'names',
    why:
      'a clipping attachment\'s `end` is the slot its clipping stops at; moved six slots on in spineboy-pro, the ' +
      'clipping of 9 of its 99 sampled poses changes. One of the twelve editor exports carries a clipping polygon, ' +
      'and nothing compared its end',
    expect: ['attachments.refs'],
    expectAgnostic: [],
    expectReported: [],
    mutate: (j) => {
      const slots = ((j as any).slots as any[]).map((s) => s.name as string);
      for (const skin of (j as any).skins ?? []) {
        for (const table of Object.values(skin.attachments ?? {}) as any[]) {
          for (const att of Object.values(table) as any[]) {
            if (att.type !== 'clipping' || typeof att.end !== 'string') continue;
            att.end = slots[Math.min(slots.length - 1, slots.indexOf(att.end) + 6)];
            return;
          }
        }
      }
      throw new Error('fixture has no clipping attachment with an end — the case would prove nothing');
    },
    expectNote: (candidate) => {
      let end = '';
      for (const skin of (candidate as any).skins ?? []) for (const table of Object.values(skin.attachments ?? {}) as any[]) for (const att of Object.values(table) as any[]) if (att.type === 'clipping') end = att.end;
      return { id: 'attachments.refs', parts: [`end "${end}" vs "head-bb"`] };
    },
  },
  {
    name: 'D69_link_a_mesh_to_another_source',
    fixture: 'mesh',
    why:
      'a linked mesh takes its vertices and triangles from its `source`, and none of the twelve editor exports ' +
      'carries one, so both sides are given one beside the first mesh: the reference\'s links to it, the ' +
      'candidate\'s to the second mesh, named with its slot. Measured on gallery/nod, a linked mesh taking `ear_r` ' +
      'instead of `ear_l` changes every sampled draw',
    expect: ['attachments.refs'],
    expectAgnostic: [],
    expectReported: [],
    mutateReference: (j) => linkMeshTo(j, 0),
    mutate: (j) => linkMeshTo(j, 1),
    expectNote: () => ({ id: 'attachments.refs', parts: ['1 differ:', 'source '] }),
  },
  {
    name: 'D70_leave_a_skin_required_bone_out_of_its_skin',
    why:
      'issue #1085: a bone marked `skin: true` is active only under a skin that lists it, and a skin\'s `bones` were ' +
      'compared by nothing. Measured on gallery/look, a dial bone left out of the skin\'s list moves every one of the ' +
      '27 sampled poses. Both sides mark the bone; only the reference lists it',
    expect: ['attachments.skin_members'],
    expectAgnostic: [],
    expectReported: [],
    mutateReference: (j) => {
      const bone = ((j as any).bones as any[])[1];
      bone.skin = true;
      ((j as any).skins as any[])[0].bones = [bone.name];
    },
    mutate: (j) => {
      ((j as any).bones as any[])[1].skin = true;
    },
    expectNote: (_c, reference) => ({ id: 'attachments.skin_members', parts: [`bones none vs "${((reference as any).bones as any[])[1].name}"`] }),
  },
  {
    name: 'D71_state_every_region_s_path_as_the_region_it_already_resolves',
    fixture: 'names',
    why:
      'the tolerance half of D67, as D46 is of D45: a stated `path` equal to the region the runtime would have ' +
      'resolved anyway is the same region, so `attachments.refs` reads the resolved one and not the field',
    expect: [],
    expectAgnostic: [],
    expectReported: [],
    mutate: (j) => {
      let stated = 0;
      for (const skin of (j as any).skins ?? []) {
        for (const table of Object.values(skin.attachments ?? {}) as any[]) {
          for (const [key, att] of Object.entries(table) as Array<[string, any]>) {
            if (!['region', 'mesh'].includes(att.type ?? 'region') || att.path !== undefined) continue;
            att.path = att.name ?? key;
            stated++;
          }
        }
      }
      if (stated === 0) throw new Error('fixture has no region or mesh leaving its path to the parser — the case would prove nothing');
    },
  },
  {
    name: 'D72_write_every_timeline_group_in_another_key_order',
    fixture: 'names',
    why:
      'the tolerance half of D63–D66: an animation\'s groups are JSON objects any writer may key in its own order, ' +
      'so the targets are a multiset and the same timelines written backwards move nothing',
    expect: [],
    expectAgnostic: [],
    expectReported: [],
    mutate: (j) => {
      for (const anim of Object.values((j as any).animations ?? {}) as any[]) {
        for (const group of ['bones', 'slots', 'ik', 'transform']) {
          if (anim[group] !== undefined) anim[group] = Object.fromEntries(Object.entries(anim[group]).reverse());
        }
      }
    },
  },
];

/** The first animation a fixture declares, refusing a fixture with none. */
function theFirstAnimationOf(j: any): any {
  const names = Object.keys(j.animations ?? {});
  if (names.length === 0) throw new Error('fixture carries no animation — the case would prove nothing');
  return j.animations[names[0]];
}

/**
 * A linked mesh beside the fixture's first mesh, linked to its `n`th mesh (D69):
 * in the first mesh's slot, keyed `linked`, drawing the first mesh's own region
 * whatever its source, and naming the source's slot when that is another one.
 */
function linkMeshTo(j: any, n: number): void {
  const meshes: Array<{ slot: string; key: string; att: any }> = [];
  for (const [slot, table] of Object.entries(j.skins[0].attachments) as Array<[string, any]>) {
    for (const [key, att] of Object.entries(table) as Array<[string, any]>) if (att.type === 'mesh') meshes.push({ slot, key, att });
  }
  if (meshes.length < 2) throw new Error(`fixture has ${meshes.length} mesh(es) where linking one to another needs two`);
  const [first] = meshes;
  const source = meshes[n];
  j.skins[0].attachments[first.slot].linked = {
    type: 'linkedmesh',
    source: source.key,
    path: first.att.path ?? first.key,
    ...(source.slot === first.slot ? {} : { slot: source.slot }),
  };
}

/**
 * The single animation of a one-shot fixture, refusing anything else.
 *
 * The refusal is the case's own precondition: a fixture that grew a second
 * animation would stop pairing by position, the block the three cases above
 * measure would stop being emitted, and each of them would pass while asserting
 * that nothing moved.
 */
function theOneShotOf(j: any): any {
  const names = Object.keys(j.animations ?? {});
  if (names.length !== 1) {
    throw new Error(`fixture carries ${names.length} animation(s) where pairing by position needs exactly one`);
  }
  return j.animations[names[0]];
}

/** Every keyed object under a node, found by carrying a `time` rather than by path. */
function timedKeysOf(node: any): any[] {
  const out: any[] = [];
  const walk = (v: any): void => {
    if (Array.isArray(v)) {
      for (const x of v) walk(x);
      return;
    }
    if (v === null || typeof v !== 'object') return;
    if (typeof v.time === 'number') out.push(v);
    for (const x of Object.values(v)) walk(x);
  };
  walk(node);
  return out;
}
/* eslint-enable @typescript-eslint/no-explicit-any */

/** How many name-agnostic measures the two always-split sections carry between them. */
const DIFF_AGNOSTIC_MEASURES = 9;
/**
 * How many `animations` carries, when something has paired the two sides' shots.
 *
 * ⚠️ A second constant rather than a bigger first one, because this block is
 * CONDITIONAL where the other two are not (issue #720): it is emitted only where
 * `--as` pairs the animations or each side has exactly one. Folding the two
 * figures into one would make the sum reachable two ways — nine plus six on a
 * one-shot fixture, and fifteen on a two-shot fixture whose block wrongly
 * appeared — and a control cannot tell those apart from a total.
 */
const DIFF_ANIMATION_AGNOSTIC_MEASURES = 6;
/**
 * How many `(reported)` measures the report carries in total — the section
 * blocks and the `skeleton` header block together.
 *
 * ⚠️ One figure over both, not one each. The header's two measures (issue #578)
 * are reported for the same reason the others are and are reached through the
 * same `movedReportedMeasures`, so a second constant would be a second place to
 * forget, and a block that stopped being emitted is exactly what this number is
 * here to catch. It went from 5 to 6 with `attachments.runtime_name` (issue #796).
 */
const DIFF_REPORTED_MEASURES = 6;

/** The four identity controls, over one fixture. Returns the failure count. */
function runDiffIdentityControls(label: string, text: string): number {
  let bad = 0;
  const reference: Record<string, unknown> = JSON.parse(text);

  // Positive control. `diff X X` has to be 1.000 on every measure, or every
  // number below it is being read against a baseline that is not zero.
  const identity = diffSkeletons(JSON.parse(text), reference);
  const drift = movedMeasures(identity);
  if (drift.length === 0) {
    const measures = identity.sections.reduce((n, sec) => n + sec.measures.length, 0);
    console.log(`  PASS  CONTROL_DIFF_OF_A_FILE_WITH_ITSELF_IS_ONE [${label}]  (${measures} measures, all 1.000)`);
  } else {
    bad++;
    console.log(`  FAIL  CONTROL_DIFF_OF_A_FILE_WITH_ITSELF_IS_ONE [${label}]: [${drift.join(', ')}] are below 1.000`);
  }

  // Second positive control, for the half the one above cannot see: the
  // name-agnostic reports have to exist and have to be 1.000 on identity too. A
  // section that quietly stopped emitting one would still pass the control
  // above, because a report with no measures has nothing below 1.000 in it.
  // ⚠️ What is expected here is read off the FIXTURE and not stated per label
  // (issue #720). `animations` carries a name-agnostic block only where
  // something pairs the two sides' shots, and on an identity comparison that is
  // a file with exactly one animation in it — which `6-arcs-pro` is and
  // `3-timing-and-spacing-ess` is not. A figure written per label would say the
  // same thing twice and stop being true the day either fixture changed; this
  // asks the file.
  const shots = Object.keys((reference.animations ?? {}) as Record<string, unknown>).length;
  const pairs = shots === 1;
  const wantSections = pairs ? ['bones', 'slots', 'animations'] : ['bones', 'slots'];
  const wantMeasures = DIFF_AGNOSTIC_MEASURES + (pairs ? DIFF_ANIMATION_AGNOSTIC_MEASURES : 0);
  const split = identity.sections.filter((s) => s.nameAgnostic !== undefined);
  const agnosticDrift = movedAgnosticMeasures(identity);
  const agnosticCount = split.reduce((n, s) => n + (s.nameAgnostic?.measures.length ?? 0), 0);
  const sectionsFound = split.map((s) => s.name);
  if (
    sectionsFound.join(', ') === wantSections.join(', ') &&
    agnosticCount === wantMeasures &&
    agnosticDrift.length === 0
  ) {
    console.log(
      `  PASS  CONTROL_NAME_AGNOSTIC_REPORTS_EXIST_AND_ARE_ONE [${label}]  (${sectionsFound.join(', ')}; ${agnosticCount} measures, all 1.000; ${shots} animation(s) in the fixture)`,
    );
  } else {
    bad++;
    console.log(
      `  FAIL  CONTROL_NAME_AGNOSTIC_REPORTS_EXIST_AND_ARE_ONE [${label}]: sections [${sectionsFound.join(', ')}] ` +
        `carrying ${agnosticCount} measure(s); below 1.000: [${agnosticDrift.join(', ')}]  ` +
        `(want: ${wantSections.join(' and ')}, ${wantMeasures} measures, none below 1.000 — the fixture has ` +
        `${shots} animation(s), so the paired \`animations\` block ${pairs ? 'is' : 'is not'} among them)`,
    );
  }

  // Third, for the block that gates nothing and would therefore break nothing
  // else if it vanished. Same argument as the control above it, one layer out:
  // `movedReportedMeasures` on a report that emits no reported block at all is
  // the empty list, which is indistinguishable from a block that is all 1.000.
  // So the COUNT is asserted as well as the drift.
  // ⭐ The `skeleton` header block is counted here rather than beside this, for
  // the reason the count exists at all: it reports and never gates, it is
  // reached through the same `movedReportedMeasures`, and a second tally would
  // be a second place for one to go missing from (issue #578).
  const reportedSections = identity.sections.filter((s) => s.reported !== undefined);
  const reportedDrift = movedReportedMeasures(identity);
  const reportedCount =
    reportedSections.reduce((n, s) => n + (s.reported?.measures.length ?? 0), 0) + identity.header.measures.length;
  const reportedBlocks = [...reportedSections.map((s) => s.name), 'skeleton (header)'];
  const noMean = reportedSections.every((s) => !('ratio' in (s.reported ?? {}))) && !('ratio' in identity.header);
  if (reportedCount === DIFF_REPORTED_MEASURES && reportedDrift.length === 0 && noMean) {
    console.log(
      `  PASS  CONTROL_REPORTED_MEASURES_EXIST_ARE_ONE_AND_CARRY_NO_MEAN [${label}]  ` +
        `(${reportedBlocks.join(', ')}; ${reportedCount} measures, all 1.000, no mean over them)`,
    );
  } else {
    bad++;
    console.log(
      `  FAIL  CONTROL_REPORTED_MEASURES_EXIST_ARE_ONE_AND_CARRY_NO_MEAN [${label}]: blocks ` +
        `[${reportedBlocks.join(', ')}] carrying ${reportedCount} measure(s); below 1.000: ` +
        `[${reportedDrift.join(', ')}]; a mean over them: ${!noMean}  (want: ${DIFF_REPORTED_MEASURES} measures, ` +
        'none below 1.000, and no mean anywhere)',
    );
  }

  // Fourth, the half every control above it is blind to: `diff X X` on a file
  // that declares NO stage (issue #578). `bounds_present` has to read 1/1 there
  // and not `0/0` — two sides that both say "none" have agreed about something,
  // and scoring that as vacuous would put the one shape this measure was built
  // for back into the silence it came out of. `bounds_box` is the one that is
  // rightly vacuous, because there are no two boxes.
  const barePair = [JSON.parse(text), JSON.parse(text)] as Array<Record<string, unknown>>;
  for (const one of barePair) {
    const bare = one.skeleton as Record<string, unknown>;
    for (const k of ['x', 'y', 'width', 'height']) delete bare[k];
  }
  const bareReport = diffSkeletons(barePair[0], barePair[1]);
  const bareDrift = movedMeasures(bareReport);
  const bareReported = movedReportedMeasures(bareReport);
  const present = bareReport.header.measures.find((m) => m.id === 'skeleton.bounds_present');
  const box = bareReport.header.measures.find((m) => m.id === 'skeleton.bounds_box');
  if (
    bareDrift.length === 0 &&
    bareReported.length === 0 &&
    present !== undefined &&
    present.total === 1 &&
    box !== undefined &&
    box.total === 0
  ) {
    console.log(
      `  PASS  CONTROL_A_STAGE_LESS_FILE_AGAINST_ITSELF_IS_ONE_AND_ITS_AGREEMENT_IS_NOT_VACUOUS [${label}]  ` +
        `(bounds_present ${present.matched}/${present.total}, bounds_box ${box.matched}/${box.total} — ${box.note ?? 'no note'})`,
    );
  } else {
    bad++;
    console.log(
      `  FAIL  CONTROL_A_STAGE_LESS_FILE_AGAINST_ITSELF_IS_ONE_AND_ITS_AGREEMENT_IS_NOT_VACUOUS [${label}]: ` +
        `below 1.000: [${[...bareDrift, ...bareReported].join(', ')}]; bounds_present ` +
        `${present ? `${present.matched}/${present.total}` : 'absent'}, bounds_box ${box ? `${box.matched}/${box.total}` : 'absent'}  ` +
        '(want: nothing below 1.000, bounds_present counted 1/1 rather than 0/0, and bounds_box vacuous at 0/0)',
    );
  }
  return bad;
}

/**
 * The four controls over the animation PAIRING, run once rather than per
 * fixture (issue #720).
 *
 * They sit in the identity phase because that is what they are: a renamed copy
 * of a real export is the same rig under another vocabulary, so the
 * name-agnostic figures have to come back 1.000 exactly as `diff X X` does, and
 * the name-matched ones have to come back 0. What makes them a separate
 * function is that each needs a fixture with a PARTICULAR number of animations
 * — one to pair by position, two to pair with `--as` and two to have nothing
 * pair them — so running them under both labels would run two of the three
 * against a fixture that cannot state their question.
 *
 * ⭐ The third is the one that decides whether this feature is a measurement or
 * a flatterer. Pairing two against two by position would make it read 1.000
 * here, which is why the block is absent instead — and the crossed `--as` in
 * the second shows the same thing from the other side: pair the shots wrongly
 * and the figures fall, so the block is reading the pairing it was given rather
 * than agreeing with itself.
 */
function runDiffPairingControls(texts: Record<DiffFixture, string>): number {
  let bad = 0;
  const say = (name: string, ok: boolean, detail: string, why: string): void => {
    bad += reportCase(name, ok, detail, why);
  };
  /** The fixture with every animation renamed, and the names it had. */
  const renamedShots = (text: string): { skeleton: Record<string, unknown>; was: string[]; now: string[] } => {
    const skeleton = JSON.parse(text) as Record<string, unknown>;
    const animations = (skeleton.animations ?? {}) as Record<string, unknown>;
    const was = Object.keys(animations);
    const now = was.map((_, i) => `shot0${i + 1}`);
    skeleton.animations = Object.fromEntries(was.map((name, i) => [now[i], animations[name]]));
    return { skeleton, was, now };
  };
  const animationsOf = (report: DiffReport): DiffSection =>
    report.sections.find((s) => s.name === 'animations') ?? { name: 'animations', ratio: 0, measures: [] };
  const ratioOf = (section: DiffSection, id: string): number | null =>
    section.measures.find((m) => m.id === id)?.ratio ?? null;

  // --- one animation each side: paired by position, with no flag at all -----
  {
    const one = renamedShots(texts.mesh);
    const report = diffSkeletons(one.skeleton, JSON.parse(texts.mesh));
    const section = animationsOf(report);
    const agnostic = section.nameAgnostic;
    const names = ratioOf(section, 'animations.names');
    const matchedZero = section.measures.filter((m) => m.ratio === 0).map((m) => m.id);
    const probes = [
      ...(one.was.length === 1 ? [] : [`the fixture has ${one.was.length} animation(s), so nothing here pairs by position`]),
      ...(agnostic === undefined ? ['the `animations` section carries no name-agnostic block at all'] : []),
      ...(agnostic === undefined
        ? []
        : agnostic.measures.filter((m) => m.ratio < 1).map((m) => `${m.id} reads ${m.ratio.toFixed(3)} (${m.matched}/${m.total})`)),
      ...(agnostic?.measures.length === DIFF_ANIMATION_AGNOSTIC_MEASURES
        ? []
        : [`the block carries ${agnostic?.measures.length ?? 0} measure(s) where ${DIFF_ANIMATION_AGNOSTIC_MEASURES} is the block`]),
      ...(names === 0 ? [] : [`\`animations.names\` reads ${names === null ? 'nothing' : names.toFixed(3)} where a renamed copy must read 0`]),
      ...(agnostic?.pairedBy === undefined ? ['the block says nothing about how it paired the two sides'] : []),
    ];
    const held = probes.length === 0;
    say(
      'CONTROL_A_RENAMED_COPY_OF_A_REAL_EXPORT_PAIRS_BY_POSITION_AND_READS_ONE_WITH_ITS_NAMES_AT_ZERO',
      held,
      probeDetail(
        held,
        probes,
        `6-arcs-pro with ${JSON.stringify(one.was)} renamed to ${JSON.stringify(one.now)}: the name-agnostic block ` +
          `reads ${agnostic?.ratio.toFixed(3) ?? 'nothing'} over its ${agnostic?.measures.length ?? 0} measures ` +
          `(${agnostic?.pairedBy ?? 'no pairing stated'}) while \`animations.names\` reads 0.000 and ` +
          `${matchedZero.length} name-matched measure(s) sit at zero beside it: ${matchedZero.join(', ')}`,
        (count) => `${count} thing(s) this control requires did not hold:`,
      ),
      'a candidate authored from a brief that withholds the animation name scored 0.000 on every animation measure ' +
        'but `count` — on a shot it had got right — so the instrument, not the rig, was what could not be passed ' +
        '(issue #720)',
    );
  }

  // --- two each side: the flag is honoured, and pairing them wrongly costs --
  {
    const two = renamedShots(texts.default);
    const reference = JSON.parse(texts.default) as Record<string, unknown>;
    const asPairs = (pairs: DiffAnimationPair[]): DiffSection =>
      animationsOf(diffSkeletons(two.skeleton, reference, { animationPairs: pairs }));
    const straight = asPairs(two.now.map((now, i) => ({ candidate: now, reference: two.was[i] })));
    // The same two shots paired the other way round. It is a control on the
    // INPUT, in `BD04`'s sense one instrument over: a flag that was read and
    // then ignored would leave the straight pairing green and prove nothing.
    const crossed = asPairs(two.now.map((now, i) => ({ candidate: now, reference: two.was[two.was.length - 1 - i] })));
    const drifted = crossed.nameAgnostic?.measures.filter((m) => m.ratio < 1).map((m) => m.id) ?? [];
    const probes = [
      ...(two.was.length === 2 ? [] : [`the fixture has ${two.was.length} animation(s) where this control needs two`]),
      ...(straight.nameAgnostic === undefined ? ['the straight pairing produced no name-agnostic block'] : []),
      ...(straight.nameAgnostic?.measures ?? [])
        .filter((m) => m.ratio < 1)
        .map((m) => `the straight pairing reads ${m.id} at ${m.ratio.toFixed(3)} where the two shots are the same data`),
      ...(crossed.nameAgnostic === undefined ? ['the crossed pairing produced no name-agnostic block'] : []),
      ...(drifted.length > 0
        ? []
        : ['the crossed pairing reads 1.000 on every measure, so the block is not reading the pairing it was given']),
      ...(straight.ratio === crossed.ratio
        ? []
        : ['the two pairings moved the NAME-MATCHED figure, which no pairing may touch']),
    ];
    const held = probes.length === 0;
    say(
      'CONTROL_AN_ANIMATION_PAIRING_IS_HONOURED_AND_THE_SAME_SHOTS_PAIRED_THE_OTHER_WAY_ROUND_ARE_NOT',
      held,
      probeDetail(
        held,
        probes,
        `3-timing-and-spacing-ess with ${JSON.stringify(two.was)} renamed to ${JSON.stringify(two.now)}: paired ` +
          `straight the block reads ${straight.nameAgnostic?.ratio.toFixed(3) ?? 'nothing'} over ` +
          `${straight.nameAgnostic?.measures.length ?? 0} measures (${straight.nameAgnostic?.pairedBy ?? 'none'}); ` +
          `paired the other way round it reads ${crossed.nameAgnostic?.ratio.toFixed(3) ?? 'nothing'} and ` +
          `${drifted.length} measure(s) fall: ${drifted.join(', ')}. The name-matched figure is ` +
          `${straight.ratio.toFixed(3)} either way`,
        (count) => `${count} thing(s) this control requires did not hold:`,
      ),
      'a pairing is an input — two skeletons cannot derive which of their shots are the same shot — and an input ' +
        'that is quietly ignored leaves every other case on this page green',
    );
  }

  // --- two each side and nothing pairing them: no block, not a vacuous one --
  {
    const two = renamedShots(texts.default);
    const report = diffSkeletons(two.skeleton, JSON.parse(texts.default));
    const section = animationsOf(report);
    const agnosticElsewhere = report.sections.filter((s) => s.nameAgnostic !== undefined).map((s) => s.name);
    const probes = [
      ...(two.was.length === 2 ? [] : [`the fixture has ${two.was.length} animation(s) where this control needs two`]),
      ...(section.nameAgnostic === undefined
        ? []
        : [
            `the \`animations\` section carries a name-agnostic block reading ` +
              `${section.nameAgnostic.ratio.toFixed(3)} (${section.nameAgnostic.pairedBy ?? 'no pairing stated'}) on ` +
              'two shots nothing paired — which is a figure invented out of declaration order',
          ]),
      ...(agnosticElsewhere.join(', ') === 'bones, slots'
        ? []
        : [`the sections carrying a name-agnostic block are [${agnosticElsewhere.join(', ')}] and not [bones, slots]`]),
    ];
    const held = probes.length === 0;
    say(
      'CONTROL_TWO_SHOTS_WITH_NOTHING_TO_PAIR_THEM_GET_NO_BLOCK_RATHER_THAN_A_VACUOUS_ONE',
      held,
      probeDetail(
        held,
        probes,
        `3-timing-and-spacing-ess renamed to ${JSON.stringify(two.now)} against itself, with no pairing stated: the ` +
          `sections carrying a name-agnostic block are [${agnosticElsewhere.join(', ')}], and \`animations\` is not ` +
          'among them — two against two has several readings, and the block says so by having none',
        (count) => `${count} thing(s) this control requires did not hold:`,
      ),
      'the cheap way to make the control above green is to pair by declaration order whatever the rosters are, ' +
        'which would score a candidate that declares its two shots in the other order 0.000 across the block and ' +
        'call that a measurement',
    );
  }

  // --- the written report, under the naming the header contract states ------
  //
  // ⚠️ The prefix is derived from the section's own name rather than typed, for
  // the reason the contract gives it: `<section>.agnostic.*` is a rule about
  // every such block and not a spelling for this one.
  {
    const one = renamedShots(texts.mesh);
    const report = diffSkeletons(one.skeleton, JSON.parse(texts.mesh));
    const written = JSON.parse(JSON.stringify({ candidatePath: 'a', referencePath: 'b', ...report })) as DiffReport;
    const unpaired = diffSkeletons(one.skeleton, JSON.parse(texts.mesh), {
      animationPairs: [{ candidate: 'no such shot', reference: 'no such shot either' }],
    });
    const section = animationsOf(written);
    const misnamed = (section.nameAgnostic?.measures ?? [])
      .filter((m) => !m.id.startsWith(`${section.name}.agnostic.`))
      .map((m) => m.id);
    const nameMatchedMoved = JSON.stringify(section.measures) !== JSON.stringify(animationsOf(unpaired).measures);
    const probes = [
      ...(section.nameAgnostic === undefined ? ['the written report carries no name-agnostic block for `animations`'] : []),
      ...misnamed.map((id) => `${id} is not under \`${section.name}.agnostic.\``),
      ...(section.nameAgnostic?.pairedBy === undefined ? ['`pairedBy` did not survive being written out'] : []),
      ...(nameMatchedMoved ? ['the name-matched measures differ between a paired report and an unpaired one'] : []),
      ...(animationsOf(unpaired).nameAgnostic === undefined
        ? []
        : ['a pairing naming no animation on either side still produced a block'] ),
    ];
    const held = probes.length === 0;
    say(
      'CONTROL_THE_WRITTEN_REPORT_CARRIES_THE_PAIRED_BLOCK_UNDER_THE_NAMING_THE_CONTRACT_STATES',
      held,
      probeDetail(
        held,
        probes,
        `\`--json\` carries ${section.nameAgnostic?.measures.length ?? 0} measure(s), every id under ` +
          `\`${section.name}.agnostic.\` (${(section.nameAgnostic?.measures ?? []).map((m) => m.id.slice(`${section.name}.agnostic.`.length)).join(', ')}), ` +
          `with \`pairedBy\` "${section.nameAgnostic?.pairedBy ?? ''}" beside them; the name-matched measures are ` +
          'the same list a report with no pairing writes, and a pairing naming no animation on either side ' +
          'produces no block at all',
        (count) => `${count} thing(s) this control requires did not hold:`,
      ),
      'a spread once quietly overwrote the file paths in this very report (CLAUDE.md, *Verification*), so what a ' +
        'block is called in the JSON is asserted here rather than read off the console table',
    );
  }
  return bad;
}

/** The mutant cases, over whichever fixture each one names. Returns the failure count. */
function runDiffMeasureControls(texts: Record<DiffFixture, string>, atlases: Record<DiffFixture, string>): number {
  let bad = 0;
  for (const c of DIFF_CASES) {
    const text = texts[c.fixture ?? 'default'];
    const reference: Record<string, unknown> = JSON.parse(text);
    const candidate: Record<string, unknown> = JSON.parse(text);
    c.mutate(candidate);
    if (c.mutateReference !== undefined) c.mutateReference(reference);
    const report = diffSkeletons(candidate, reference);
    const moved = movedMeasures(report);
    const movedAgnostic = movedAgnosticMeasures(report);
    const movedReported = movedReportedMeasures(report);
    const want = [...c.expect].sort().join(', ');
    const got = [...moved].sort().join(', ');
    const wantAgnostic = [...c.expectAgnostic].sort().join(', ');
    const gotAgnostic = [...movedAgnostic].sort().join(', ');
    const wantReported = [...c.expectReported].sort().join(', ');
    const gotReported = [...movedReported].sort().join(', ');
    // The note, for a case that states one: found by id over every block, and
    // held to carry each phrase the case derived from the two skeletons.
    const noteWanted = c.expectNote?.(candidate, reference);
    const noteMeasure =
      noteWanted === undefined
        ? undefined
        : [
            ...report.sections.flatMap((s) => [...s.measures, ...(s.nameAgnostic?.measures ?? []), ...(s.reported?.measures ?? [])]),
            ...report.header.measures,
          ].find((m) => m.id === noteWanted.id);
    const noteMissing = noteWanted === undefined ? [] : noteWanted.parts.filter((p) => !(noteMeasure?.note ?? '').includes(p));
    // The value level, for a case that states it: both sides through the
    // parser, against the fixture's own pack (issue #1084).
    const atlas = atlases[c.fixture ?? 'default'];
    const values =
      c.expectValues === undefined
        ? []
        : diffSkeletonValues(skeletonValues(JSON.stringify(candidate), atlas), skeletonValues(JSON.stringify(reference), atlas));
    const movedValues = movedValueMeasures(values);
    const wantValues = [...(c.expectValues ?? [])].sort().join(', ');
    const gotValues = [...movedValues].sort().join(', ');
    const valueNoteWanted = c.expectValueNote?.(candidate, reference);
    const valueNoteMeasure = valueNoteWanted === undefined ? undefined : values.find((m) => m.id === valueNoteWanted.id);
    const valueNoteMissing =
      valueNoteWanted === undefined ? [] : valueNoteWanted.parts.filter((p) => !(valueNoteMeasure?.note ?? '').includes(p));
    if (
      want === got &&
      wantAgnostic === gotAgnostic &&
      wantReported === gotReported &&
      noteMissing.length === 0 &&
      wantValues === gotValues &&
      valueNoteMissing.length === 0
    ) {
      console.log(
        `  PASS  ${c.name}  (moved exactly ${moved.length} name-matched, ${movedAgnostic.length} name-agnostic, ` +
          `${movedReported.length} reported measure(s)` +
          (c.expectValues === undefined ? '' : `, ${movedValues.length} value measure(s)`) +
          ')',
      );
      if (noteMeasure !== undefined) {
        console.log(`          ${noteMeasure.id} ${noteMeasure.matched}/${noteMeasure.total} — ${noteMeasure.note ?? 'no note'}`);
      }
      if (valueNoteMeasure !== undefined) {
        console.log(
          `          ${valueNoteMeasure.id} ${valueNoteMeasure.matched}/${valueNoteMeasure.total} — ${valueNoteMeasure.note ?? 'no note'}`,
        );
      }
      console.log(`          ${c.why}`);
    } else {
      bad++;
      console.log(`  FAIL  ${c.name}`);
      if (want !== got) {
        console.log(`          name-matched expected to move: [${want}]`);
        console.log(`          name-matched actually moved:   [${got}]`);
      }
      if (wantAgnostic !== gotAgnostic) {
        console.log(`          name-agnostic expected to move: [${wantAgnostic}]`);
        console.log(`          name-agnostic actually moved:   [${gotAgnostic}]`);
      }
      if (wantReported !== gotReported) {
        console.log(`          reported expected to move: [${wantReported}]`);
        console.log(`          reported actually moved:   [${gotReported}]`);
      }
      if (noteMissing.length > 0) {
        console.log(
          `          ${noteWanted?.id} note ${noteMeasure === undefined ? '(no such measure)' : JSON.stringify(noteMeasure.note ?? '')} ` +
            `does not say: ${noteMissing.map((p) => JSON.stringify(p)).join(', ')}`,
        );
      }
      if (wantValues !== gotValues) {
        console.log(`          values expected to move: [${wantValues}]`);
        console.log(`          values actually moved:   [${gotValues}]`);
        for (const m of values.filter((v) => v.ratio < 1)) console.log(`            ${m.id} ${m.matched}/${m.total} — ${m.note ?? 'no note'}`);
      }
      if (valueNoteMissing.length > 0) {
        console.log(
          `          ${valueNoteWanted?.id} note ${valueNoteMeasure === undefined ? '(no such measure)' : JSON.stringify(valueNoteMeasure.note ?? '')} ` +
            `does not say: ${valueNoteMissing.map((p) => JSON.stringify(p)).join(', ')}`,
        );
      }
    }
  }
  return bad;
}

/**
 * Returns the number of failures, or `null` when the fixtures are not on disk.
 *
 * The two phases are bracketed separately because the summary states them
 * separately (issue #453). `tally.partOf` counts each off the lines it printed,
 * exactly as `tally.of` counts the suite, and `partFaults` requires the two to
 * add up to what the suite itself printed — so a third phase added here and not
 * bracketed is named rather than quietly dropped out of one of the two halves.
 */
export function runDiffSuite(tally: DiffTally): number | null {
  const missing = [DIFF_FIXTURE, DIFF_MESH_FIXTURE, DIFF_NAMES_FIXTURE, ...Object.values(DIFF_ATLASES)].filter((f) => !existsSync(f));
  if (missing.length > 0) {
    console.log('\n── rigc diff ──');
    console.log('  SKIP  the diff self-checks did not run: no example corpus on disk.');
    for (const f of missing) console.log(`          expected ${f}`);
    console.log('          run `bun run fetch-examples` and re-run this suite.');
    console.log('          ⚠️ This is a HOLE in this run, not a pass — `rigc diff` was not exercised at all.');
    return null;
  }
  console.log('\n── rigc diff (fixtures: 3-timing-and-spacing-ess, 6-arcs-pro, #1040\'s slider probe from gallery/look, spineboy-pro) ──');
  const probe = diffSliderProbe();
  const texts: Record<DiffFixture, string> = {
    default: readFileSync(DIFF_FIXTURE, 'utf8'),
    mesh: readFileSync(DIFF_MESH_FIXTURE, 'utf8'),
    sliders: probe.text,
    names: readFileSync(DIFF_NAMES_FIXTURE, 'utf8'),
  };
  const atlases: Record<DiffFixture, string> = {
    default: readFileSync(DIFF_ATLASES.default, 'utf8'),
    mesh: readFileSync(DIFF_ATLASES.mesh, 'utf8'),
    sliders: probe.atlasText,
    names: readFileSync(DIFF_ATLASES.names, 'utf8'),
  };
  let bad = 0;

  // Both fixtures, because they exercise different measures: `6-arcs-pro` is
  // the only one of the two with a mesh, a constraint or a deform timeline in
  // it, so identity over the rung-3 skeleton alone leaves every mesh and
  // constraint measure at a vacuous 1.000 it did not earn.
  bad += tally.partOf(
    'diff',
    'identity',
    () =>
      runDiffIdentityControls('3-timing-and-spacing-ess', texts.default) +
      runDiffIdentityControls('6-arcs-pro', texts.mesh) +
      // The positive control for D47–D48 (issue #1078): the probe against
      // itself, so the slider wiring those two move reads 1.000 on an
      // identical pair before either case is allowed to say it moved.
      runDiffIdentityControls('gallery/look slider probe', texts.sliders) +
      // The positive control for the name cases over spineboy-pro (issue #1085).
      runDiffIdentityControls('spineboy-pro', texts.names) +
      // In this phase and not a third one: a renamed copy against its original
      // is an identity comparison whose vocabulary moved, which is the question
      // this phase already asks. A third bracket would also need the summary to
      // state a third figure, and the summary's sentence already covers these —
      // they are name-agnostic controls over both fixtures.
      runDiffPairingControls(texts),
  );
  bad += tally.partOf('diff', 'measure', () => runDiffMeasureControls(texts, atlases));
  return bad;
}
