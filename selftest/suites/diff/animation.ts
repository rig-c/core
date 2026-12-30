import { editorRepointedSliders, type DiffCase, theOneShotOf, timedKeysOf } from './mutants.ts';

/* eslint-disable @typescript-eslint/no-explicit-any */
export const animationCases: DiffCase[] = [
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
];
/* eslint-enable @typescript-eslint/no-explicit-any */
