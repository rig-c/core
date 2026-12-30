import { type DiffCase, renameEverything } from './mutants.ts';

/* eslint-disable @typescript-eslint/no-explicit-any */
export const structureCases: DiffCase[] = [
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
];
/* eslint-enable @typescript-eslint/no-explicit-any */
