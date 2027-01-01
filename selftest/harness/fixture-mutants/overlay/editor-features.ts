import { docSkinTable, editJson, type Mutant, docEventsTwin } from './dependencies.ts';

/* eslint-disable @typescript-eslint/no-explicit-any */
export const editorFeatureMutants: Mutant[] = [
  {
    name: 'M13_version_label_from_the_4_2_era',
    origin: 'the label is never checked by the parser',
    expect: 'A16_SKELETON_VERSION_4_3',
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        (j as any).skeleton.spine = '4.2.43';
      }),
    }),
  },
  {
    name: 'M13a_version_label_from_the_next_major',
    origin: 'the assertion is about the MAJOR.MINOR pair, and widening it for pre-releases must not widen it past 4.3',
    expect: 'A16_SKELETON_VERSION_4_3',
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        (j as any).skeleton.spine = '5.0.13';
      }),
    }),
  },
  {
    name: 'M13b_editor_pre_release_label_is_accepted',
    origin: 'SURVEY_2026-08-22 part 3-0 — all twelve official example exports declare "4.3.75-beta", which the old regex rejected (blocker B2)',
    expect: null,
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        (j as any).skeleton.spine = '4.3.75-beta';
      }),
    }),
  },
  {
    // This pair was the profile split's own control until issue #1404: the
    // SAME edit caught by `A11_NO_CLIPPING_ATTACHMENTS` under the opt-in
    // profile and waved through by `spine`. A11 is retired — the player
    // `rig-play` names draws a clipping attachment in both modes (rig-c/play
    // #120: dom / canvas parity on its figure mask, 0.515 % against a 1.5 %
    // limit on chromium, where a mutant that never applies the clip scores
    // 16.0 %) — so both halves are now tolerances, and this one is the
    // retirement's control: a rule re-registered to refuse a clip goes red
    // here by name. The split itself keeps its control in `S70` (A12, a
    // renderer rule refused under `rig-play` and PROF under `spine`).
    name: 'M36a_clipping_attachment_draws_under_rig_play',
    origin: 'issue #1404 — the player rig-play names draws clipping attachments in both modes, so the opt-in profile refuses none; spineboy-pro ships one',
    expect: null,
    profile: 'rig-play',
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        (j as any).skins[0].attachments.stage.stage_clip = {
          type: 'clipping',
          vertexCount: 4,
          vertices: [0, 0, 64, 0, 64, 64, 0, 64],
        };
      }),
    }),
    // No twin: a twin is the model side's copy of a break that fails a moved
    // assertion (VF03), and this edit now fails none.
  },
  {
    name: 'M36b_clipping_attachment_is_valid_spine',

    origin: 'the same edit under --profile spine: a clipping attachment is legal Spine 4.3 and no runtime but ours objects',
    expect: null,
    profile: 'spine',
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        (j as any).skins[0].attachments.stage.stage_clip = {
          type: 'clipping',
          vertexCount: 4,
          vertices: [0, 0, 64, 0, 64, 64, 0, 64],
        };
      }),
    }),
  },
  {
    // The three event mutants are one claim in three parts, and they need each
    // other: the accepted one proves the assertion is not simply refusing every
    // event timeline, and the two breaks are the only failure modes of an event
    // timeline that a runtime does not shout about.
    name: 'M45a_event_timeline_is_accepted_when_it_resolves',
    origin: 'the positive control for A32 — a declared event fired once in order is ordinary, correct Spine 4.3',
    expect: null,
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        (j as any).events = { probe_step: { int: 2 } };
        const anim = Object.values((j as any).animations)[0] as any;
        anim.events = [{ time: 0, name: 'probe_step' }];
      }),
    }),
  },
  {
    name: 'M45b_event_key_fires_an_undeclared_event',
    origin: 'SkeletonJson.ts:1244 — findEvent returns null and readAnimation throws, in the CONSUMER’s process',
    expect: 'A32_EVENT_KEYS_RESOLVE',
    // A kept clause (issue #1025, cut 4c-4): the reader refuses an undeclared event by the animation's name.
    twin: docEventsTwin(['probe_step'], [{ time: 0, name: 'probe_stpe' }]),
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        (j as any).events = { probe_step: {} };
        const anim = Object.values((j as any).animations)[0] as any;
        anim.events = [{ time: 0, name: 'probe_stpe' }];
      }),
    }),
  },
  {
    name: 'M45c_event_key_times_go_backwards',
    origin:
      'SkeletonJson.ts:1241 — frames are filled in ARRAY order and never sorted, so a decreasing time builds ' +
      'an EventTimeline whose earlier firing is unreachable, with a perfectly clean load',
    expect: 'A32_EVENT_KEYS_RESOLVE',
    // A kept clause (issue #1025, cut 4c-4): the reader refuses event times that go backwards, by the animation's name.
    twin: docEventsTwin(['probe_step'], [{ time: 0.5, name: 'probe_step' }, { time: 0.25, name: 'probe_step' }]),
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        (j as any).events = { probe_step: {} };
        const anim = Object.values((j as any).animations)[0] as any;
        anim.events = [
          { time: 0.5, name: 'probe_step' },
          { time: 0.25, name: 'probe_step' },
        ];
      }),
    }),
  },
  {
    name: 'M45d_event_key_sets_volume_on_a_silent_event',
    origin:
      'SkeletonJson.ts:1254-1257 — volume and balance are read only inside `if (event.data.audioPath)`, ' +
      'so on an event with no audio path they are two numbers nothing will ever read',
    expect: 'A32_EVENT_KEYS_RESOLVE',
    // The moved clause (issue #1025, cut 4c-4): the document holds a key's volume and the event's audio.
    twin: docEventsTwin(['probe_step'], [{ time: 0, name: 'probe_step', volume: 0.5 }]),
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        (j as any).events = { probe_step: {} };
        const anim = Object.values((j as any).animations)[0] as any;
        anim.events = [{ time: 0, name: 'probe_step', volume: 0.5 }];
      }),
    }),
  },
  {
    name: 'M46a_a_well_formed_bounding_box_is_accepted',
    origin: 'the positive control for A33 — spineboy-ess ships exactly this shape, a 6-vertex box on a head slot',
    expect: null,
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        (j as any).skins[0].attachments.stage.stage_bb = {
          type: 'boundingbox',
          vertexCount: 4,
          vertices: [0, 0, 64, 0, 64, 64, 0, 64],
        };
      }),
    }),
  },
  {
    name: 'M46b_bounding_box_without_a_vertex_count',
    origin:
      'SkeletonJson.ts:552 — `undefined << 1` is 0, so readVertices takes the weighted branch, decodes the ' +
      'coordinates as a weight run, and hands back a box with nothing in it. A bounding box draws no pixel, ' +
      'so nothing downstream ever notices',
    expect: 'A33_VERTEX_ATTACHMENT_GEOMETRY',
    // The twin states the count the runtime reads for the missing key — 0 — on a
    // box whose vertices the document keeps: a document missing the key is one the
    // writer never writes, and reading its absence would restate the parser's `<< 1`.
    twin: { forge: (doc) => void (docSkinTable(doc).stage.stage_bb = { kind: 'boundingbox', vertexCount: 0, vertices: { weighted: false, xy: [0, 0, 64, 0, 64, 64, 0, 64] } }) },
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        (j as any).skins[0].attachments.stage.stage_bb = {
          type: 'boundingbox',
          vertices: [0, 0, 64, 0, 64, 64, 0, 64],
        };
      }),
    }),
  },
  {
    name: 'M46c_bounding_box_vertex_count_disagrees_with_its_vertices',
    origin: 'a count one short reads the coordinate array as a weighted run — the mesh trap of A04 without the uvs',
    expect: 'A33_VERTEX_ATTACHMENT_GEOMETRY',
    twin: {
      encodingOnly:
        'a count one short of the array beside it: the parser decides weighted by that length comparison alone and decodes the ' +
        "coordinates as a weight run, and what fires is the run's decode (`polygonRunFindings`) — a document states the weighted form " +
        'outright, so no record of it can be read as the other encoding',
    },
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        (j as any).skins[0].attachments.stage.stage_bb = {
          type: 'boundingbox',
          vertexCount: 3,
          vertices: [0, 0, 64, 0, 64, 64, 0, 64],
        };
      }),
    }),
  },
  {
    name: 'M46d_clipping_ends_at_a_slot_that_is_not_there',
    origin:
      'SkeletonJson.ts:626-627 — findSlot returns null on a miss and the null is assigned, so the clip runs ' +
      'to the bottom of the draw order. Checked on the raw JSON: a null endSlot and an absent `end` load alike',
    expect: 'A33_VERTEX_ATTACHMENT_GEOMETRY',
    twin: { forge: (doc) => void (docSkinTable(doc).stage.stage_clip = { kind: 'clipping', end: 'no_such_slot', vertexCount: 4, vertices: { weighted: false, xy: [0, 0, 64, 0, 64, 64, 0, 64] } }) },
    profile: 'spine',
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        (j as any).skins[0].attachments.stage.stage_clip = {
          type: 'clipping',
          end: 'no_such_slot',
          vertexCount: 4,
          vertices: [0, 0, 64, 0, 64, 64, 0, 64],
        };
      }),
    }),
  },
  {
    // Issue #1025, cut 4c-2: the clauses A33 keeps with the round trip because
    // their subject is the encoding — a weighted run's decode — each with the
    // break that fires it, so "kept" is read off a mutant and not asserted.
    name: 'M46e_bounding_box_weighted_run_indexes_past_the_bones',
    origin: 'a binding index past the bone array loads in silence and is only found when a pose reads `bones[index]`',
    expect: 'A33_VERTEX_ATTACHMENT_GEOMETRY',
    profile: 'spine',
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        const past = (j as any).bones.length;
        (j as any).skins[0].attachments.stage.stage_bb = {
          type: 'boundingbox',
          vertexCount: 3,
          vertices: [1, past, 0, 0, 1, 1, past, 64, 0, 1, 1, past, 64, 64, 1],
        };
      }),
    }),
    twin: {
      encodingOnly:
        'a binding index past the bone array: the document names a binding\'s bone (`ModelBinding.bone`, refused by name by the ' +
        'reader when it is not a bone) and the index is the emitter\'s to write (`emitVertices`), so the index run has no model-side subject',
    },
  },
  {
    name: 'M46f_bounding_box_weighted_run_decodes_to_another_vertex_count',
    origin: 'a weighted run of four vertices under a count of three loads, and the polygon the runtime holds is not the one the count states',
    expect: 'A33_VERTEX_ATTACHMENT_GEOMETRY',
    profile: 'spine',
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        (j as any).skins[0].attachments.stage.stage_bb = {
          type: 'boundingbox',
          vertexCount: 3,
          vertices: [1, 0, 0, 0, 1, 1, 0, 64, 0, 1, 1, 0, 64, 64, 1, 1, 0, 0, 64, 1],
        };
      }),
    }),
    twin: {
      encodingOnly:
        'a weighted run decoding to another count than the one beside it: the document states a weighted polygon as one list of ' +
        'bindings per vertex, so the count of a run and the count stated beside it are one number there',
    },
  },
];
/* eslint-enable @typescript-eslint/no-explicit-any */
