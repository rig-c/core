import { type DiffCase, theFirstAnimationOf, linkMeshTo } from './mutants.ts';

/* eslint-disable @typescript-eslint/no-explicit-any */
export const valueCases: DiffCase[] = [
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
/* eslint-enable @typescript-eslint/no-explicit-any */
