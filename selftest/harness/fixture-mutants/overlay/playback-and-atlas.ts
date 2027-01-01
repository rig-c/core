import {
  ATLAS_EDIT_TWIN,
  LINK_GEOMETRY_IS_ENCODING,
  withoutStageBox,
  RIG_BONE_INHERIT,
  doubleFirstAtlasPageSize,
  editJson,
  type Mutant,
  docConstraint,
  boneTimelineFromTheBreak,
} from './dependencies.ts';

/* eslint-disable @typescript-eslint/no-explicit-any */
export const playbackAndAtlasMutants: Mutant[] = [
  {
    name: 'M43_event_key_carries_a_curve',
    origin: 'SPEC_COVERAGE part 1-8 — an event timeline is a list of firings, and a curve on one is meaningless data the parser drops',
    expect: 'A05_CURVE_ARRAY_LENGTH',
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        (j as any).events = { probe_event: {} };
        (j as any).animations.shut_once.events = [{ time: 0, name: 'probe_event', curve: 'stepped' }];
      }),
    }),
  },
  {
    // M14's edit under the OTHER profile, and it is a statement about the SPLIT
    // rather than about the assertion — M36a/M36b's precedent. Until issue #694
    // "a region inside the page it names" was a clause of the renderer's policy,
    // so this exact break was green under the profile the CLI defaults to: the
    // two production atlases that found it declare a 2048x256 page and place
    // regions at x = 2274 and at y = 252, and `rigc validate` called them valid
    // Spine. Both edges, because the clause compares two sums and one of them
    // held while the other did not on the corpus that reported it.
    name: 'M56_two_regions_outside_the_pages_they_name',
    origin:
      'a rectangle outside its page loads clean and samples whatever the wrap mode returns — and under `spine`, ' +
      'the default, no assertion asked (issue #694)',
    expect: 'A06_ATLAS_PAGE_SIZE_MATCHES_PNG',
    profile: 'spine',
    mutate: (a) => {
      // The unpacked convention: one region per page, covering it exactly. So
      // shifting a region by one texel in either direction puts that edge past
      // the page, and the sizes are read off the text rather than written down.
      let moved = 0;
      return {
        ...a,
        atlasText: a.atlasText.replace(/^bounds: \d+, \d+, (\d+), (\d+)$/gm, (line, w, h) => {
          moved++;
          if (moved === 1) return `bounds: 1, 0, ${w}, ${h}`;
          if (moved === 2) return `bounds: 0, 1, ${w}, ${h}`;
          return line;
        }),
      };
    },
    // The atlas edit, as the document's `pages` spell it (issue #1025, cut 4c-1).
    twin: ATLAS_EDIT_TWIN,
  },
  {
    // 🔗 The one shape the parser reads in silence (issue #710): a link declaring
    // the geometry it borrows. `readAttachment` returns from the `source` branch
    // at `:586`, before `map.uvs` is touched, so every array below is dead and
    // `setSourceMesh` fills the attachment with the source's instead.
    //
    // The edit copies the SOURCE's own arrays rather than inventing smaller ones,
    // which is the harder half: the file is then internally consistent — the
    // numbers it states are the numbers it draws — and it is still a file whose
    // geometry keys no runtime reads. A rule that compared the two shapes instead
    // of reading the keys would be green here.
    name: 'M63_a_linked_mesh_declaring_the_geometry_it_borrows',
    origin: 'the parser returns before `readVertices`, so the arrays load as the source\'s and nothing says so',
    expect: 'A44_LINKED_MESH_STATES_NO_GEOMETRY_OF_ITS_OWN',
    twin: LINK_GEOMETRY_IS_ENCODING,
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        // The first mesh the file declares, found structurally: an entry with a
        // `uvs` array is a mesh whatever its slot happens to be called.
        for (const skin of (j as any).skins as any[]) {
          for (const entries of Object.values(skin.attachments as Record<string, any>)) {
            for (const [placeholder, entry] of Object.entries(entries as Record<string, any>)) {
              if (!Array.isArray((entry as any).uvs)) continue;
              (entries as any).borrowed = {
                ...(entry as any),
                type: 'linkedmesh',
                source: placeholder,
                path: (entry as any).path ?? placeholder,
              };
              return;
            }
          }
        }
        throw new Error('the fixture declares no mesh for a link to borrow');
      }),
    }),
  },
  // ─── a constraint muted at rest, with and without the key that ──────────
  // ─── switches it on (issue #743) ────────────────────────────────────────
  //
  // The pair is two-sided for the reason M47/M48 are: this arm of A23 was
  // WIDENED, so the risk moved from "it never fires" to "it fires on correct
  // data", and a suite made only of breaks cannot see the second end. The
  // fixture keys no `mix` at all, which is what makes the first of these a
  // break rather than a design.
  {
    name: 'M64_physics_rests_muted_and_no_animation_switches_it_on',
    origin: 'the runtime returns at `mix` 0 (`PhysicsConstraint.js:109-111`), so the constraint parses, loads, and is never once applied',
    expect: 'A23_PHYSICS_CONSTRAINT_EFFECTIVE',
    twin: { forge: (doc) => void (docConstraint(doc, 'physics').mix = 0) },
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        (j as any).constraints.find((x: any) => x.type === 'physics').mix = 0;
      }),
    }),
  },
  {
    name: 'M65_physics_rests_muted_and_an_animation_keys_its_mix_up',
    origin:
      'a rig whose physics is off at rest and switched on by the animation that needs it — [measured] its bone poses ' +
      'identically to one that rests live, and A23 refused it for resting at the same number (issue #743)',
    expect: null,
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        const constraint = (j as any).constraints.find((x: any) => x.type === 'physics');
        constraint.mix = 0;
        // 1 is full mix rather than a measurement — the state the constraint
        // would have rested in had it not been muted.
        (j as any).animations.shut_once.physics = { [constraint.name]: { mix: [{ time: 0, value: 1 }] } };
      }),
    }),
  },
  {
    // The case the card behind issue #715 proposed to exempt, and the mutant is
    // here because the answer is that it is not exempt. Doubling both edges of
    // the first page's `size:` line makes the declared page a UNIFORM 2x of the
    // file under it — the shape a production pack ships when its pages were
    // halved after packing — and the factor comes off the line rather than out
    // of this table. A runtime draws such a page (`pageGridReading` in
    // `src/atlas.ts` has the routines and the figures); every reader that
    // addresses it in texels does not.
    name: 'M66_page_declares_a_uniform_double_of_its_own_file',
    origin: 'the picture still draws, and every reader that cuts the page by texel coordinates cuts the wrong rectangle',
    expect: 'A06_ATLAS_PAGE_SIZE_MATCHES_PNG',
    mutate: (a) => ({ ...a, atlasText: doubleFirstAtlasPageSize(a.atlasText) }),
    // The atlas edit, as the document's `pages` spell it (issue #1025, cut 4c-1).
    twin: ATLAS_EDIT_TWIN,
  },
  {
    // The converter defect behind issue #730, on the probe's own fade: a slot
    // keying `rgba` AND an `alpha`, which is what writing a separable `rgb` back
    // as `rgba` beside the `alpha` it kept produces. The alpha keys copy the
    // fade's own alpha channel at the fade's own times, so the POSE at every key
    // is unchanged — the only thing wrong is that one channel has two
    // timelines, and the one the file states first is read by nothing. The
    // slot is found structurally (the first one keying an `rgba`) rather than
    // named, and the values come off its hex.
    name: 'M67_a_fade_keyed_as_rgba_beside_an_alpha_that_keys_the_same_channel',
    origin:
      'both timelines apply and the later overwrites the other at every time, setup value included, so the file ' +
      'loads, poses, and carries keys nothing reads (issue #730)',
    expect: 'A45_SEPARABLE_COLOR_TIMELINES_OWN_THEIR_CHANNELS_AND_POSE_AS_WRITTEN',
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        const animation = Object.values((j as any).animations).find((anim: any) =>
          Object.values(anim.slots ?? {}).some((timelines: any) => Array.isArray(timelines.rgba)),
        ) as any;
        const timelines = Object.values(animation.slots).find((t: any) => Array.isArray(t.rgba)) as any;
        timelines.alpha = timelines.rgba.map((key: any) => ({
          time: key.time ?? 0,
          value: Number.parseInt(String(key.color).slice(6, 8), 16) / 255,
        }));
      }),
    }),
    // The same `alpha` beside the same `rgba`, in the document — after it, as
    // the file states it (issue #1025).
    twin: {
      forge: (doc) => {
        const animation = (doc as any).animations.find((anim: any) => anim.slots.some((slot: any) => slot.timelines.some((t: any) => t.name === 'rgba')));
        const slot = animation.slots.find((x: any) => x.timelines.some((t: any) => t.name === 'rgba'));
        const rgba = slot.timelines.find((t: any) => t.name === 'rgba');
        slot.timelines.push({
          name: 'alpha',
          keys: rgba.keys.map((key: any) => ({ time: key.time, value: Number.parseInt(String(key.color).slice(6, 8), 16) / 255 })),
        });
      },
    },
  },
  // ─── a bone `inherit` key the runtime resolves to no mode (issue #733) ──
  //
  // Every letter capitalised is a spelling the setup check's old
  // case-insensitive rule accepted and `Utils.enumValue` — which folds the
  // first letter and nothing else — does not resolve. The timeline's frame
  // stores NaN, the pose holds no mode, and the world POSITION stays finite,
  // which is why A10's stepping loop never saw it. The spelling is derived off
  // the table rather than typed, and the bone is the first one with a parent.
  {
    name: 'M70_bone_inherit_key_spelled_so_the_runtime_resolves_no_mode',
    origin:
      'the file loads, `InheritTimeline` sets `pose.inherit` to NaN, `updateWorldTransform` matches no mode and the bone ' +
      'keeps the rotation and scale it had — measured on a two-bone chain, bit for bit the setup pose (issue #733)',
    expect: 'A10_NO_NAN_AFTER_STEPPING',
    twin: boneTimelineFromTheBreak('inherit'),
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        const bone = (j as any).bones.find((b: any) => b.parent !== undefined).name;
        const animation = (j as any).animations[Object.keys((j as any).animations)[0]];
        animation.bones = animation.bones ?? {};
        animation.bones[bone] = { ...(animation.bones[bone] ?? {}), inherit: [{ time: 0, inherit: RIG_BONE_INHERIT[3].toUpperCase() }] };
      }),
    }),
  },
  {
    // The probe's numbered series (issue #729): the first `sequence` key that
    // advances, found structurally, with its mode's case changed. The runtime
    // reads `SequenceMode[mode]`, finds nothing, and stores mode bits 0 — so the
    // key holds its first frame, and every other byte of the file is correct.
    name: 'M73_a_sequence_key_whose_mode_is_spelt_in_the_wrong_case',
    origin: 'the key loads without a word and plays as "hold" — the series stops on its first frame (issue #729)',
    expect: 'A46_SEQUENCE_ATTACHMENTS_SHOW_THE_FRAME_THE_FILE_STATES',
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        for (const anim of Object.values((j as any).animations ?? {}) as any[]) {
          for (const perSkin of Object.values(anim.attachments ?? {}) as any[]) {
            for (const perSlot of Object.values(perSkin) as any[]) {
              for (const timelines of Object.values(perSlot) as any[]) {
                const key = (timelines.sequence ?? []).find((k: any) => typeof k.mode === 'string' && k.mode !== 'hold');
                if (key === undefined) continue;
                key.mode = key.mode.toUpperCase();
                return;
              }
            }
          }
        }
        throw new Error('the fixture keys no advancing sequence for the mutant to misspell');
      }),
    }),
    // The same key's mode, misspelt in the document (issue #1025, cut 4c-3): its first advancing sequence key.
    twin: {
      forge: (doc) => {
        for (const anim of doc.animations as Array<{ attachments: Array<{ slots: Array<{ attachments: Array<{ sequence?: Array<Record<string, unknown>> }> }> }> }>) {
          for (const skin of anim.attachments) {
            for (const slot of skin.slots) {
              for (const attachment of slot.attachments) {
                const key = (attachment.sequence ?? []).find((k) => typeof k.mode === 'string' && k.mode !== 'hold');
                if (key === undefined) continue;
                key.mode = String(key.mode).toUpperCase();
                return;
              }
            }
          }
        }
        throw new Error('the document keys no advancing sequence for the twin to misspell');
      },
    },
  },
  // ─── the stage box taken off: the shape of a production export (issue #714) ─
  //
  // An edit the gate has to ACCEPT. A skeleton that declares no stage is valid
  // Spine data — the runtime copies the four fields across unconditionally and
  // reads none of them — and it is what 48 of 48 production exports look like.
  // `A14` has nothing to measure on it and SKIPs by name; a rule that refused it
  // would be refusing correct data, and one that passed it would be certifying
  // a full frame nobody declared.
  {
    name: 'M74_the_stage_box_taken_off_is_a_skeleton_the_gate_accepts',
    origin:
      'every production export issue #714 counts carries no `skeleton.x`/`y`/`width`/`height`, and none of the ' +
      'runtime\'s own readers needs them — so a gate that refused the shape would refuse the corpus it exists to read',
    expect: null,
    mutate: (a) => ({ ...a, skeletonText: withoutStageBox(a.skeletonText) }),
  },
];
/* eslint-enable @typescript-eslint/no-explicit-any */
