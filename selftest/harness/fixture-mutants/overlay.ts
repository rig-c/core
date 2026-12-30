import { ATLAS_EDIT_TWIN } from '../../support/atlas-fixture-probes.ts';
import { weightRuns } from '../../support/mesh-geometry-probes.ts';
import { LINK_GEOMETRY_IS_ENCODING } from '../../support/build-probes.ts';
import { PATH_TRACK } from '../../support/rig-fixture-variants.ts';
import { withoutStageBox } from '../../support/skeleton-probes.ts';
import { RIG_BONE_INHERIT } from '../../../src/rig.ts';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { editorSlotKeyOrder } from '../../../src/compile.ts';
import { physicsStepStability } from '../../../src/timelines.ts';
import { PHYSICS_DEFAULTS } from '../../../src/core/constraints_physics.ts';
import { type DocRecord, docSkinTable, docRecord, docBindings, docSkin, docRepathTwin } from '../../support/document-skin-probes.ts';
import { doubleFirstAtlasPageSize } from '../../support/atlas-page-probes.ts';
import { BLANK_LINE_LAYOUT_ONLY, docSlotTimelines, docKeys, ANIMATION_ROSTER_ONLY, docAnimationConstraints } from '../../support/document-timeline-probes.ts';
import { editJson } from '../../support/artifact-edits.ts';
import { physicsValue, strengthOnTheStabilityBound, oneStabilityLine } from '../../support/physics-stability-probes.ts';
import { pathChainOf, runtimeCurveLengths } from '../../support/path-curve-probes.ts';
import { type Mutant } from '../../support/legacy-fixture-rows.ts';
import {
  firstPageLine,
  atlasWithPagesOffDisk,
  notAPng,
  cutInsideFirstIdat,
  pngChunks,
  zeroDimension,
  brokenStream,
  streamInThreeIdats,
  unreadableFirstPartPage,
  firstPartPageAs,
  unreadableFirstPartPageHold,
  saidByA06,
  M12I_WRITTEN,
  coversTheStage,
  stageOfAtlas,
  pagesOffDiskHold,
  firstRegionName,
} from './atlas-pages.ts';
import { idleBonesTwin, docConstraint, docEventsTwin, SETUP_FROM_THE_BREAK, boneTimelineFromTheBreak } from './document-twins.ts';
import { idleMeshCost, IDLE_DRIVES_WHY, IRIS_IDLE_BONES, keyIrisInIdle } from './idle.ts';
import { OVERFLOW_TOKEN, leafOf, firstAnimationOf, plantOverflow, plantScaleChain, a10Names, a10Is, a10SaysOnAStaticRig } from './overflow.ts';
import { ikProbeChain, ikShapeBreak, oneA47Line } from './ik.ts';
import { a23LinesSay, dampingAt1Says, DAMPING_JUST_BELOW_1, FPS_WHERE_THE_DECAY_ROUNDS_TO_1 } from './physics.ts';
import { refileDefaultSkinAsNamed, rekeyFirstRegion, docRekeyFiledRegion, forgeMeasuredPath } from './skin-and-path.ts';
import { firstBlendedRun } from './mesh.ts';

/* eslint-disable @typescript-eslint/no-explicit-any */
const MUTANTS: Mutant[] = [
  {
    name: 'M01_legacy_toplevel_physics_array',
    origin: 'the constraint vanishes and the load is clean',
    expect: 'A01_NO_LEGACY_TOPLEVEL_CONSTRAINT_ARRAYS',
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        (j as any).physics = [{ name: 'stray_phys', bone: 'panel', inertia: 0.6 }];
      }),
    }),
  },
  {
    name: 'M02_bone_transform_key',
    origin: 'inheritance silently falls back to Normal',
    expect: 'A02_NO_BONE_TRANSFORM_KEY',
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        (j as any).bones[2].transform = 'noRotationOrReflection';
      }),
    }),
  },
  {
    name: 'M03_region_missing_width',
    origin: 'width/height load as NaN, with no error',
    expect: 'A03_REGION_WIDTH_HEIGHT_FINITE',
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        delete (j as any).skins[0].attachments.lens_l.lens_l_shut.width;
      }),
    }),
    // The same record without its width, in the document: the reader refuses
    // it by the record's address, which names the region (issue #1025).
    twin: {
      forge: (doc) => {
        const skin = (doc as any).skins.find((k: any) => k.attachments.lens_l?.lens_l_shut !== undefined);
        delete skin.attachments.lens_l.lens_l_shut.width;
      },
    },
  },
  {
    name: 'M04_short_curve_array',
    origin: '4 numbers where 16 are needed; a NaN curve, with no error',
    expect: 'A05_CURVE_ARRAY_LENGTH',
    // The same short curve on the document's key, spelled as the file's (issue #1025, cut 4c-5a: A10 fires on it too).
    twin: { forge: (doc) => {
      const key = docKeys(docSlotTimelines(doc, 'shut_once', 'lens_l'), 'rgba')[0];
      key.curve = (key.curve as number[]).slice(0, 4);
    } },
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        const keys = (j as any).animations.shut_once.slots.lens_l.rgba;
        keys[0].curve = keys[0].curve.slice(0, 4);
      }),
    }),
  },
  {
    name: 'M05_curve_on_attachment_timeline',
    origin: 'attachment timelines take no curve',
    expect: 'A05_CURVE_ARRAY_LENGTH',
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        (j as any).animations.cycle.slots.iris.attachment[0].curve = 'stepped';
      }),
    }),
  },
  {
    name: 'M06_atlas_size_disagrees_with_png',
    origin: 'the UVs collapse; rigid attachments look fine and meshes do not',
    expect: 'A06_ATLAS_PAGE_SIZE_MATCHES_PNG',
    mutate: (a) => ({ ...a, atlasText: a.atlasText.replace(/^size: .*$/m, 'size: 2048, 2048') }),
    // The atlas edit, as the document's `pages` spell it (issue #1025, cut 4c-1).
    twin: ATLAS_EDIT_TWIN,
  },
  {
    name: 'M07_atlas_region_name_indented',
    origin: 'page names are trimmed and region names are not, so an indent renames the region',
    expect: 'A07_ATLAS_TEXT_SHAPE',
    mutate: (a) => {
      const region = firstRegionName(a.atlasText);
      return { ...a, atlasText: a.atlasText.replace(`\n${region}\n`, `\n  ${region}\n`) };
    },
    // The atlas edit, as the document's `pages` spell it (issue #1025, cut 4c-1).
    twin: ATLAS_EDIT_TWIN,
  },
  {
    name: 'M08_atlas_blank_line_inside_page_block',
    origin: 'a blank line closes the page block, so every region after it becomes a page',
    expect: 'A07_ATLAS_TEXT_SHAPE',
    mutate: (a) => ({ ...a, atlasText: a.atlasText.replace(/^(pma: .*)$/m, '$1\n') }),
    twin: BLANK_LINE_LAYOUT_ONLY,
  },
  {
    name: 'M09_dark_two_colour_tint',
    origin: 'parsed, then silently ignored by the renderer',
    expect: 'A12_NO_DARK_COLOR',
    // The document states a slot's dark colour where the file does (`emitSlots`), slot for slot (issue #1025, cut 4c-4).
    twin: { forge: (doc) => void ((doc.slots as Array<Record<string, unknown>>)[1].dark = '404040') },
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        (j as any).slots[1].dark = '404040';
      }),
    }),
  },
  {
    name: 'M10_loop_truncated_by_a_missing_last_key',
    origin: 'skeleton JSON has no duration field; the last key IS the duration',
    expect: 'A09_ANIMATION_DURATION_MATCHES_SPEC',
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        for (const slot of ['lens_l', 'lens_r']) (j as any).animations.shut_auto.slots[slot].rgba.pop();
      }),
    }),
    // The same last keys, off the document's two timelines (issue #1025, cut 4c-3).
    twin: {
      forge: (doc) => {
        for (const slot of ['lens_l', 'lens_r']) docKeys(docSlotTimelines(doc, 'shut_auto', slot), 'rgba').pop();
      },
    },
  },
  {
    name: 'M11_attachment_points_at_a_missing_region',
    origin: 'one of the two things that DOES throw loudly',
    expect: 'A00_ROUNDTRIP_PARSE',
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        (j as any).skins[0].attachments.iris.iris_wide.path = '99_typo';
      }),
    }),
    // The same record's `path`, in the document (issue #1025, cut 4c-1).
    twin: docRepathTwin('default', 'iris', 'iris_wide', '99_typo'),
  },
  {
    name: 'M12_page_png_not_on_disk',
    origin: 'a shipped skeleton.atlas once declared a page that never existed on disk',
    expect: 'A17_ATLAS_PAGE_FILES_EXIST',
    mutate: (a) => ({ ...a, atlasText: a.atlasText.replace(firstPageLine(a.atlasText), '../nope_not_here.png') }),
    // The document's first page under the same name (issue #1025).
    twin: {
      forge: (doc) => {
        (doc as any).pages[0].name = '../nope_not_here.png';
      },
    },
  },
  // ─── a page file not on disk is named once, and read by nobody (issue #1055) ───
  //
  // M12's break, asked of the two rules that read a page's FILE beside the one
  // whose subject the file is. Until #1055 both walked past a page they could
  // not open and printed PASS. Now A17 names the file and is the report's
  // only red line about it; A06 and A19 SKIP, naming what they did not read.
  // The page is chosen structurally — the first block that does not hold the
  // stage-covering base plate, so A19 has a part on it to have not read.
  {
    name: 'M12b_one_page_file_not_on_disk_is_named_by_A17_alone_and_A06_A19_skip',
    origin:
      'issue #1055: with a page file missing, A06\'s size clause and A19 walked past it and printed PASS over a page ' +
      'neither had opened',
    expect: 'A17_ATLAS_PAGE_FILES_EXIST',
    mutate: (a) => {
      const base = coversTheStage(a.atlasText);
      let first = true;
      const off = atlasWithPagesOffDisk(a.atlasText, (block) => {
        if (!first || base(block)) return false;
        first = false;
        return true;
      });
      return { ...a, atlasText: off.atlasText };
    },
    holds: (report, broken) => {
      const blocks = broken.atlasText.split('\n\n');
      const pages = blocks.length;
      const withParts = blocks.filter((block) => !coversTheStage(broken.atlasText)(block.split('\n'))).length;
      const moved = broken.atlasText.split('\n').filter((line) => line.includes('/not_on_disk/'));
      return pagesOffDiskHold(
        report,
        moved,
        `the size of 1 of the ${pages} page(s) the atlas declares was not measured — "${moved[0]}"`,
        `1 of the ${withParts} page(s) carrying a part were not read — "${moved[0]}"`,
      );
    },
    // The atlas edit, as the document's `pages` spell it (issue #1025, cut 4c-1).
    twin: ATLAS_EDIT_TWIN,
  },
  {
    name: 'M12c_every_page_file_not_on_disk_is_named_by_A17_alone_and_A06_A19_skip',
    origin: 'issue #1055: with every page file missing, A19 printed PASS having read nothing at all',
    expect: 'A17_ATLAS_PAGE_FILES_EXIST',
    mutate: (a) => ({ ...a, atlasText: atlasWithPagesOffDisk(a.atlasText, () => true).atlasText }),
    holds: (report, broken) => {
      const blocks = broken.atlasText.split('\n\n');
      const pages = blocks.length;
      const withParts = blocks.filter((block) => !coversTheStage(broken.atlasText)(block.split('\n'))).length;
      const moved = broken.atlasText.split('\n').filter((line) => line.includes('/not_on_disk/'));
      return pagesOffDiskHold(
        report,
        moved,
        `none of the ${pages} page file(s) the atlas declares is on disk`,
        `none of the ${withParts} page file(s) carrying a part is on disk`,
      );
    },
    twin: ATLAS_EDIT_TWIN,
  },
  // ─── a page file on disk and not a PNG is named once, by A06 (issue #1064) ───
  //
  // #1055's rule, asked of the other way a page goes unread. The file is
  // there, so A17 passes; A06, whose subject the file's readability is, FAILs
  // naming it; and A19, which used to add a second FAIL about the same file
  // (#732's `not measured … belongs to A06`), SKIPs naming the page and
  // pointing at A06. The page is chosen as M12b's is — the first block that
  // does not hold the stage-covering base plate — so A19 has a part on it.
  {
    name: 'M12d_one_page_file_that_is_not_a_png_is_named_by_A06_alone_and_A19_skips',
    origin:
      'issue #1064: a page whose file is text was named by A06\'s refusal and again by A19\'s "not measured" FAIL — ' +
      'two red lines about one file',
    expect: 'A06_ATLAS_PAGE_SIZE_MATCHES_PNG',
    mutate: (a, atlasDir) => ({ ...a, atlasText: unreadableFirstPartPage(a, atlasDir, 'text', notAPng).atlasText }),
    holds: (report, broken) => unreadableFirstPartPageHold(report, broken, 'text'),
    // The atlas edit, as the document's `pages` spell it (issue #1025, cut 4c-1).
    twin: ATLAS_EDIT_TWIN,
  },
  {
    name: 'M12e_one_page_file_that_is_a_truncated_png_is_named_by_A06_alone_and_A19_skips',
    origin:
      'issue #1064: a PNG cut inside its pixel data was named by A06 ("is a truncated PNG") and again by A19 — the ' +
      'header intact, so the cut is the one the old length floor passed (#732)',
    expect: 'A06_ATLAS_PAGE_SIZE_MATCHES_PNG',
    mutate: (a, atlasDir) => ({ ...a, atlasText: unreadableFirstPartPage(a, atlasDir, 'cut', cutInsideFirstIdat).atlasText }),
    holds: (report, broken) => unreadableFirstPartPageHold(report, broken, 'cut'),
    twin: ATLAS_EDIT_TWIN,
  },
  // ─── a page whose IHDR states a dimension of 0 is unreadable, and A06's (issue #1073) ───
  //
  // `pngProblem` accepted it, so A06 printed its grid sentence over a ratio of
  // 0.0000 and A19 a "not measured" line once per region on the page. The
  // reader refuses it now, and the page takes #1064's route: one A06 line
  // naming the file and the dimension, A19 SKIPping over it.
  {
    name: 'M12f_one_page_file_whose_ihdr_width_is_0_is_named_by_A06_alone_and_A19_skips',
    origin:
      'issue #1073: a page whose IHDR stated a width of 0 was read as a PNG of the wrong size — A06\'s grid sentence ' +
      'at 0.0000 and A19\'s "not measured" once per region',
    expect: 'A06_ATLAS_PAGE_SIZE_MATCHES_PNG',
    mutate: (a, atlasDir) => ({ ...a, atlasText: unreadableFirstPartPage(a, atlasDir, 'w0', zeroDimension(0)).atlasText }),
    holds: (report, broken) => saidByA06(unreadableFirstPartPageHold(report, broken, 'w0'), report, ': its width is 0, where the format requires'),
    twin: ATLAS_EDIT_TWIN,
  },
  {
    name: 'M12g_one_page_file_whose_ihdr_height_is_0_is_named_by_A06_alone_and_A19_skips',
    origin: 'issue #1073: the same with the height, the other field the format requires to be at least 1',
    expect: 'A06_ATLAS_PAGE_SIZE_MATCHES_PNG',
    mutate: (a, atlasDir) => ({ ...a, atlasText: unreadableFirstPartPage(a, atlasDir, 'h0', zeroDimension(1)).atlasText }),
    holds: (report, broken) => saidByA06(unreadableFirstPartPageHold(report, broken, 'h0'), report, ': its height is 0, where the format requires'),
    twin: ATLAS_EDIT_TWIN,
  },
  // ─── a page whose image data does not decode is A06's too (issue #1074) ───
  //
  // The chunk walk intact, the compressed stream broken past its first half.
  // A06 read the header only and PASSED; A19 alone named the file, as
  // `threw: cannot decode PNG …`. A06 now asks the decoder's refusing half and
  // names it in a sentence carrying the decoder's own words; A19 SKIPs.
  {
    name: 'M12h_one_page_file_whose_compressed_stream_is_broken_is_named_by_A06_alone_and_A19_skips',
    origin:
      'issue #1074: a page with an intact header over a broken zlib stream passed A06 and was named only by A19\'s ' +
      'thrown decode error — a stack message as the detail',
    expect: 'A06_ATLAS_PAGE_SIZE_MATCHES_PNG',
    mutate: (a, atlasDir) => ({ ...a, atlasText: unreadableFirstPartPage(a, atlasDir, 'zlib', brokenStream).atlasText }),
    holds: (report, broken) =>
      saidByA06(unreadableFirstPartPageHold(report, broken, 'zlib'), report, 'image data cannot be decoded: the decoder stops with "'),
    twin: ATLAS_EDIT_TWIN,
  },
  {
    name: 'M12i_a_page_whose_compressed_stream_is_cut_into_three_idat_chunks_is_accepted',
    origin:
      'issue #1074\'s tolerance: the stream is the concatenation of every IDAT, so the same image re-cut into three ' +
      'chunks is a legal file, and a stream check that inflated one chunk alone would refuse it',
    expect: null,
    mutate: (a, atlasDir) => {
      const { atlasText, moved } = firstPartPageAs(a, atlasDir, 'three_idats', streamInThreeIdats);
      M12I_WRITTEN.splice(0, M12I_WRITTEN.length, ...moved.map((name) => resolve(atlasDir, name)));
      return { ...a, atlasText };
    },
    holds: (report) => {
      const verdicts = ['A06_ATLAS_PAGE_SIZE_MATCHES_PNG', 'A19_OVERLAY_PNGS_HAVE_ALPHA'].map((code) => [code.slice(0, 3), report.passed.includes(code)] as const);
      const idats = M12I_WRITTEN.map((path) => pngChunks(readFileSync(path)).filter((c) => c.type === 'IDAT').length);
      return {
        held: M12I_WRITTEN.length === 1 && idats.every((n) => n === 3) && verdicts.every(([, passed]) => passed),
        read: `${M12I_WRITTEN.length} page(s) re-cut, into [${idats.join(', ')}] IDAT chunk(s); ${verdicts.map(([code, passed]) => `${code} ${passed ? 'PASS' : 'not PASS'}`).join(', ')}`,
      };
    },
  },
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
  {
    // Re-aimed by issue #266. It used to shift AND shrink the region — `bounds:
    // 4, 4, 12, 12` — on the argument that "one part per page means u2=v2=1,
    // always". Since A06's profile clause became "one part per page OR a tiling
    // page", a region that merely fails to cover its page is what a pack looks
    // like and is no longer a defect; a region outside the page it names still
    // is, under either alternative, because it samples texels that are not
    // there. So the break keeps the region's own SIZE — which the unpacked emit
    // set to the page's — and only moves it, which puts its far edge 4 texels
    // past the page. Derived from the atlas text rather than written down, so
    // the mutant carries no measured number (see CLAUDE.md).
    name: 'M14_region_runs_off_its_page',
    origin:
      'a rectangle outside the page loads clean and samples texels that are not there; under the unpacked ' +
      'convention the region IS the page, so any offset at all runs off it',
    expect: 'A06_ATLAS_PAGE_SIZE_MATCHES_PNG',
    mutate: (a) => ({
      ...a,
      atlasText: a.atlasText.replace(/^bounds: \d+, \d+, (\d+), (\d+)$/m, (_line, w, h) => `bounds: 4, 4, ${w}, ${h}`),
    }),
    // The atlas edit, as the document's `pages` spell it (issue #1025, cut 4c-1).
    twin: ATLAS_EDIT_TWIN,
  },
  {
    name: 'M16_rim_vertex_pinned_to_the_control_bone',
    origin: 'if the rim can move, the seam can move',
    expect: 'A21_MESH_RIM_PINNED',
    twin: { forge: (doc) => void (docBindings(docRecord(doc, 'iris', 'iris_wide'))[0][0].bone = 'iris_aperture') },
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        // Vertex 0 is a rim vertex: [boneCount=1, boneIndex, bindX, bindY, 1].
        // Repoint it at the control bone and the weight stays valid — the sum is
        // still 1, nothing throws, and the seam quietly gains a hinge.
        const mesh = (j as any).skins[0].attachments.iris.iris_wide;
        mesh.vertices[weightRuns(mesh.vertices)[0] + 1] = (j as any).bones.findIndex(
          (b: any) => b.name === 'iris_aperture',
        );
      }),
    }),
  },
  {
    name: 'M17_weights_do_not_sum_to_one',
    origin: 'weights are read, never checked',
    expect: 'A20_MESH_WEIGHTS_COHERENT',
    twin: {
      forge: (doc) => {
        const blended = docBindings(docRecord(doc, 'iris', 'iris_wide')).find((vertex) => vertex.length > 1);
        if (blended === undefined) throw new Error('the document\'s iris_wide binds no vertex to two bones');
        blended[0].weight = 0.9;
      },
    },
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        const mesh = (j as any).skins[0].attachments.iris.iris_wide;
        // The first vertex that blends two bones: [2, b0, x, y, w0, b1, x, y, w1].
        // Knock its first weight down and the pair no longer sums to 1.
        mesh.vertices[firstBlendedRun(mesh.vertices) + 4] = 0.9;
      }),
    }),
  },
  {
    // Issue #1025, cut 4c-2: the clause A20 keeps with the round trip, with the break that fires it.
    name: 'M17b_weighted_run_indexes_past_the_bones',
    origin: 'a binding index past the bone array loads in silence; the weights still sum and nothing but a pose reading `bones[index]` notices',
    expect: 'A20_MESH_WEIGHTS_COHERENT',
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        const mesh = (j as any).skins[0].attachments.iris.iris_wide;
        mesh.vertices[weightRuns(mesh.vertices)[0] + 1] = (j as any).bones.length;
      }),
    }),
    twin: {
      encodingOnly:
        'a binding index past the bone array: the document names a binding\'s bone (`ModelBinding.bone`, refused by name by the ' +
        'reader when it is not a bone) and the index is the emitter\'s to write (`emitVertices`), so the index run has no model-side subject',
    },
  },
  {
    // Issue #1407: the order the Spine editor refuses and spine-core reads.
    name: 'M17c_one_vertex_lists_its_two_bones_in_the_other_order',
    origin:
      'issue #1407 — rig-parts writes a vertex\'s weights heaviest-first, so two vertices of one mesh list the same two bones in ' +
      'opposite orders; spine-core and the whole gate read that green, and the Spine editor refuses the import ("Index -2 out of bounds")',
    expect: 'A52_WEIGHTED_VERTICES_SHARE_ONE_BONE_ORDER',
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        const mesh = (j as any).skins[0].attachments.iris.iris_wide;
        // The first vertex that blends two bones, its two (bone, x, y, weight) tuples swapped: the same vertex, listed backwards.
        const at = firstBlendedRun(mesh.vertices);
        const tuples = [mesh.vertices.slice(at + 1, at + 5), mesh.vertices.slice(at + 5, at + 9)];
        mesh.vertices.splice(at + 1, 8, ...tuples[1], ...tuples[0]);
      }),
    }),
    holds: (report, broken) => {
      const mesh = (JSON.parse(broken.skeletonText) as any).skins[0].attachments.iris.iris_wide;
      const at = firstBlendedRun(mesh.vertices);
      const vertex = weightRuns(mesh.vertices).indexOf(at);
      const [b0, b1] = [mesh.vertices[at + 1], mesh.vertices[at + 5]];
      const lines = report.failures.filter((f) => f.assertion === 'A52_WEIGHTED_VERTICES_SHARE_ONE_BONE_ORDER');
      const named = lines.length === 1 && lines[0].detail.startsWith('mesh "default/iris/iris_wide": ') && lines[0].detail.includes(`vertex ${vertex} lists bone ${b0} before ${b1} (its bones: ${b0}, ${b1})`);
      return { held: named, read: `${lines.length} A52 line(s); the swapped vertex is ${vertex}, bones ${b0}, ${b1}${named ? ', named in the line' : `: ${lines.map((l) => l.detail).join(' | ')}`}` };
    },
  },
  {
    name: 'M17d_one_vertex_lists_one_bone_twice',
    origin: 'issue #1407 — measured: the editor refuses a vertex that binds one bone twice, as it refuses two vertices in opposite orders; spine-core sums the two',
    expect: 'A52_WEIGHTED_VERTICES_SHARE_ONE_BONE_ORDER',
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        const mesh = (j as any).skins[0].attachments.iris.iris_wide;
        const at = firstBlendedRun(mesh.vertices);
        mesh.vertices[at + 5] = mesh.vertices[at + 1];
      }),
    }),
  },
  {
    name: 'M17e_every_vertex_in_one_descending_order_is_accepted',
    origin:
      'issue #1407 — measured: the editor imports a rig whose every vertex lists its bones in DESCENDING order, and four of the twelve ' +
      'editor exports in the example corpus list bones out of ascending order, one order per attachment; "ascending" would refuse Esoteric\'s own files',
    expect: null,
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        const mesh = (j as any).skins[0].attachments.iris.iris_wide;
        for (const at of weightRuns(mesh.vertices)) {
          const n = mesh.vertices[at];
          const tuples: number[][] = [];
          for (let k = 0; k < n; k++) tuples.push(mesh.vertices.slice(at + 1 + k * 4, at + 5 + k * 4));
          tuples.sort((p, q) => q[0] - p[0]);
          mesh.vertices.splice(at + 1, n * 4, ...tuples.flat());
        }
      }),
    }),
    holds: (report, broken) => {
      const mesh = (JSON.parse(broken.skeletonText) as any).skins[0].attachments.iris.iris_wide;
      const descending = weightRuns(mesh.vertices).filter((at) => mesh.vertices[at] > 1 && mesh.vertices[at + 1] > mesh.vertices[at + 5]).length;
      const ran = report.passed.includes('A52_WEIGHTED_VERTICES_SHARE_ONE_BONE_ORDER');
      return { held: descending > 0 && ran, read: `${descending} multi-bone vertex(es) listed in descending order; A52 ${ran ? 'ran and passed' : 'did not pass'}` };
    },
  },
  {
    name: 'M18_uv_outside_the_region',
    origin: 'uvs decide worldVerticesLength, not their own sanity',
    expect: 'A22_MESH_UVS_IN_UNIT_RANGE',
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        (j as any).skins[0].attachments.iris.iris_wide.uvs[0] = 1.4;
      }),
    }),
    // The same UV, in the document's record (issue #1025, cut 4c-1).
    twin: {
      forge: (doc) => {
        (docSkin(doc, 'default').attachments.iris.iris_wide.uvs as number[])[0] = 1.4;
      },
    },
  },
  {
    name: 'M19_idle_keys_the_mesh_control_bone',
    origin: 'a mesh keyed in idle dirties its canvas forever',
    expect: 'A15_IDLE_NO_MESH_BONE_KEYS',
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        // The pre-mesh check looked at the slot's own bone only, so this exact
        // break used to pass: the control bone is a different bone.
        (j as any).animations.idle.bones = {
          iris_aperture: { scale: [{ time: 0, x: 1, y: 1 }] },
        };
      }),
    }),
    // The same keys, in the document's spelling (issue #1025, cut 4c-1).
    twin: idleBonesTwin({ iris_aperture: { scale: [{ time: 0, x: 1, y: 1 }] } }),
  },
  {
    // 🔑 The positive control for issue #855: the same kind of break as M19,
    // on a rig that says its idle deforms meshes on purpose. What must hold is
    // not "accepted" alone — it is that A15 SKIPs rather than passes (the rule
    // was switched off, not satisfied) and that the SKIP's three figures are the
    // ones this file computes from the skeleton text by its own walk.
    name: 'M90_a_declared_painting_idle_skips_with_its_cost',
    origin: 'issue #855: 42 refusals on a rig whose idle was meant to deform every mesh, and 42 extra bones to get past them',
    expect: null,
    mutate: keyIrisInIdle,
    rig: (rig) => ({ ...rig, idleDrivesMeshes: IDLE_DRIVES_WHY }),
    holds: (report, broken) => {
      const said = report.skipped.find((s) => s.assertion === 'A15_IDLE_NO_MESH_BONE_KEYS')?.reason ?? '';
      const cost = idleMeshCost(broken.skeletonText, ['iris', 'iris_aperture']);
      const figures =
        `idle keys ${cost.bones.length} bone(s) that drive ${cost.meshes} mesh attachment(s) totalling ${cost.vertices} vertices`;
      const held =
        cost.bones.length === 2 &&
        cost.meshes > 0 &&
        said.includes(`("${IDLE_DRIVES_WHY}")`) &&
        said.includes(figures) &&
        cost.bones.every((name) => said.includes(`"${name}"`)) &&
        !report.passed.includes('A15_IDLE_NO_MESH_BONE_KEYS');
      return {
        held,
        read:
          `this file's own walk reads "${figures}"; A15 ` +
          (said === ''
            ? `did not skip — it is in ${report.passed.includes('A15_IDLE_NO_MESH_BONE_KEYS') ? '`passed`' : 'neither list'}`
            : `skipped: ${said}`),
      };
    },
  },
  {
    // The same break without the declaration: refused per bone as it always was,
    // and the genre named ONCE — on the first line, not after every bone.
    name: 'M91_idle_keys_two_mesh_bones_and_the_case_is_named_once',
    origin: 'issue #855: the first painting rig read as 42 separate mistakes because nothing said they were one case',
    expect: 'A15_IDLE_NO_MESH_BONE_KEYS',
    mutate: keyIrisInIdle,
    holds: (report) => {
      const lines = report.failures.filter((f) => f.assertion === 'A15_IDLE_NO_MESH_BONE_KEYS');
      const hinted = lines.filter((f) => f.detail.includes('invariants.idleDrivesMeshes'));
      const held =
        lines.length === 2 &&
        hinted.length === 1 &&
        lines[0] === hinted[0] &&
        hinted[0].detail.includes('2 bone(s) keyed by idle drive meshes') &&
        hinted[0].detail.includes('FACE.md §3');
      return {
        held,
        read: `${lines.length} A15 line(s) for 2 keyed mesh bones, ${hinted.length} of them naming the declaration` +
          (hinted.length ? `, first: ${hinted[0].detail}` : ''),
      };
    },
    // The same keys, in the document's spelling (issue #1025, cut 4c-1).
    twin: idleBonesTwin(IRIS_IDLE_BONES),
  },
  {
    // A declaration nothing exercises is refused, not skipped: the pristine
    // overlay's idle keys only a slot's rgba, so no bone at all.
    name: 'M92_a_declaration_on_an_idle_that_keys_no_bone',
    origin: 'an opt-out that switches off nothing reads exactly like one that worked — the "applied" antipattern',
    expect: 'A15_IDLE_NO_MESH_BONE_KEYS',
    mutate: (a) => a,
    rig: (rig) => ({ ...rig, idleDrivesMeshes: IDLE_DRIVES_WHY }),
    holds: (report) => {
      const said = report.failures.find((f) => f.assertion === 'A15_IDLE_NO_MESH_BONE_KEYS')?.detail ?? '';
      return {
        held: said.includes('carries no bone timeline') && said.includes('switches off nothing'),
        read: said || 'A15 did not fail',
      };
    },
  },
  {
    // The sharper half of the stale case: idle keys a bone, just not one that
    // drives a mesh — `root` is no slot's bone and no weight names it.
    name: 'M93_a_declaration_on_an_idle_that_keys_only_bones_that_drive_no_mesh',
    origin: 'a declaration copied onto a rig that has since moved its keys off every mesh bone',
    expect: 'A15_IDLE_NO_MESH_BONE_KEYS',
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        (j as any).animations.idle.bones = { root: { rotate: [{ time: 0, value: 0 }, { time: 1, value: 2 }] } };
      }),
    }),
    rig: (rig) => ({ ...rig, idleDrivesMeshes: IDLE_DRIVES_WHY }),
    holds: (report) => {
      const said = report.failures.find((f) => f.assertion === 'A15_IDLE_NO_MESH_BONE_KEYS')?.detail ?? '';
      return {
        held: said.includes('"idle" keys no bone that drives a mesh') && said.includes('switches off nothing'),
        read: said || 'A15 did not fail',
      };
    },
    // The same keys, in the document's spelling (issue #1025, cut 4c-1).
    twin: idleBonesTwin({ root: { rotate: [{ time: 0, value: 0 }, { time: 1, value: 2 }] } }),
  },
  {
    name: 'M20_mesh_falls_back_to_unweighted',
    origin: 'the encoding is chosen by a length comparison alone',
    expect: 'A20_MESH_WEIGHTS_COHERENT',
    twin: {
      forge: (doc) => {
        const mesh = docRecord(doc, 'iris', 'iris_wide');
        mesh.vertices = { weighted: false, xy: new Array((mesh.uvs as number[]).length).fill(0) };
      },
    },
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        const mesh = (j as any).skins[0].attachments.iris.iris_wide;
        // Exactly uvs.length numbers => the loader reads them as raw positions
        // and the bone weights are gone. No error, and the mesh stops moving.
        mesh.vertices = new Array(mesh.uvs.length).fill(0);
      }),
    }),
  },
  {
    name: 'M21_physics_drives_no_component',
    origin: 'the five component fields all default to 0',
    expect: 'A23_PHYSICS_CONSTRAINT_EFFECTIVE',
    twin: {
      forge: (doc) => {
        const c = docConstraint(doc, 'physics');
        delete c.x;
        delete c.y;
      },
    },
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        const c = (j as any).constraints.find((x: any) => x.type === 'physics');
        delete c.x;
        delete c.y;
      }),
    }),
  },
  {
    name: 'M22_physics_damping_never_settles',
    // It stood ON the top end until issue #794 closed the bound, and moved past it;
    // #1422 opened the bound at 1 again, and `M104` stands on that end now.
    origin: 'damping above 1 multiplies every velocity up on every step, so it never settles and a mesh canvas stays alive forever',
    expect: 'A23_PHYSICS_CONSTRAINT_EFFECTIVE',
    twin: { forge: (doc) => void (docConstraint(doc, 'physics').damping = 1.5) },
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        (j as any).constraints.find((x: any) => x.type === 'physics').damping = 1.5;
      }),
    }),
  },
  {
    name: 'M23_physics_zero_mass',
    origin: 'mass is stored as 1/mass, so 0 becomes Infinity',
    expect: 'A23_PHYSICS_CONSTRAINT_EFFECTIVE',
    twin: { forge: (doc) => void (docConstraint(doc, 'physics').mass = 0) },
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        (j as any).constraints.find((x: any) => x.type === 'physics').mass = 0;
      }),
    }),
  },
  {
    name: 'M15_premultiplied_alpha_flag',
    origin: 'the renderer does not un-premultiply, so every part gains a black rim',
    expect: 'A06_ATLAS_PAGE_SIZE_MATCHES_PNG',
    mutate: (a) => ({ ...a, atlasText: a.atlasText.replace('pma: false', 'pma: true') }),
    // Since issue #1026 `pma` is in the document's `pages`, so this pair is no longer the model's own and is an after-emit
    // break: its twin rewrites the document's pages from the edited atlas, which then states `pma: true` itself.
    twin: ATLAS_EDIT_TWIN,
  },

  // ─── the timeline groups the walker used to skip ─────────────────────────
  //
  // ⚠️ Seven of the eleven 4.3 timeline groups were never visited by
  // `walkTimelines`, so A05 could not see a curve array in any of them. That is
  // the format's nastiest silent failure (a short bezier multiplies `undefined`
  // into the cubic and yields NaN with no error) going completely unguarded on
  // every group rigc does not itself emit yet — which is every group the
  // benchmark ladder needs. These seven mutants are the proof that the walker
  // now reaches them, one per group, and they are deliberately written against
  // constraints and events the fixture does not have: a rig cannot be broken in
  // a group it has no data in, so each mutant forges the minimum real structure
  // (a constraint the parser will accept) and then breaks its timeline.
  //
  // Each key stays inside the animation's declared duration, so A09 does not
  // fire alongside and the mutant proves exactly one thing.
  {
    name: 'M37_ik_timeline_short_curve',
    origin: 'SPEC_COVERAGE part 1-8 — an ik timeline is 2 channels (mix, softness), so its bezier is 8 numbers',
    expect: 'A05_CURVE_ARRAY_LENGTH',
    // The constraint and its short curve, in the document (issue #1025, cut 4c-5a: A10 fires on it too).
    twin: { forge: (doc) => {
      (doc.constraints as Array<Record<string, unknown>>).push({ kind: 'ik', name: 'probe_ik', declaredIn: 'rig', bones: ['panel'], target: 'root' });
      docAnimationConstraints(doc, 'shut_once').ik = [{ name: 'probe_ik', keys: [{ time: 0, mix: 1, curve: [0, 1, 0.1] }, { time: 0.1, mix: 0 }] }];
    } },
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        (j as any).constraints.push({ type: 'ik', name: 'probe_ik', bones: ['panel'], target: 'root' });
        (j as any).animations.shut_once.ik = {
          probe_ik: [{ time: 0, mix: 1, curve: [0, 1, 0.1] }, { time: 0.1, mix: 0 }],
        };
      }),
    }),
  },
  {
    name: 'M38_transform_timeline_short_curve_is_a_nan_curve',
    origin:
      'SPEC_COVERAGE part 1-8 — 6 channels, 24 numbers. ⭐ A10 does NOT catch this one: the NaN never reaches a bone world transform, so A05 is the only guard the format has here',
    expect: 'A05_CURVE_ARRAY_LENGTH',
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        (j as any).constraints.push({
          type: 'transform',
          name: 'probe_tf',
          bones: ['panel'],
          source: 'root',
          properties: { rotate: { to: { rotate: {} } } },
        });
        (j as any).animations.shut_once.transform = {
          probe_tf: [{ time: 0, mixRotate: 1, curve: [0, 1, 0.1, 1] }, { time: 0.1, mixRotate: 0 }],
        };
      }),
    }),
  },
  {
    name: 'M39_path_timeline_short_curve',
    origin: 'SPEC_COVERAGE part 1-8 — path position is 1 channel, 4 numbers',
    expect: 'A05_CURVE_ARRAY_LENGTH',
    // The twin is A36's half of the break — the constraint on a slot no skin gives a
    // path — with a well-formed position key: the short curve is A05's, which has
    // not moved, and the reader refuses it by the timeline's index, not a name.
    twin: {
      forge: (doc) => {
        (doc.constraints as DocRecord[]).push({ kind: 'path', name: 'probe_path', declaredIn: 'rig', bones: ['panel'], slot: 'stage' });
        docAnimationConstraints(doc, 'shut_once').path.push({ name: 'probe_path', timelines: [{ name: 'position', keys: [{ time: 0, value: 0 }, { time: 0.1, value: 1 }] }] });
      },
    },
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        (j as any).constraints.push({ type: 'path', name: 'probe_path', bones: ['panel'], slot: 'stage' });
        (j as any).animations.shut_once.path = {
          probe_path: { position: [{ time: 0, value: 0, curve: [0, 1] }, { time: 0.1, value: 1 }] },
        };
      }),
    }),
  },
  {
    name: 'M40_slider_timeline_short_curve',
    origin: 'SPEC_COVERAGE part 1-8 — the slider constraint is 4.3-only; its time timeline is 1 channel',
    expect: 'A05_CURVE_ARRAY_LENGTH',
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        (j as any).constraints.push({ type: 'slider', name: 'probe_slider', animation: 'idle' });
        (j as any).animations.shut_once.slider = {
          probe_slider: { time: [{ time: 0, value: 0, curve: [0, 1] }, { time: 0.1, value: 1 }] },
        };
      }),
    }),
  },
  {
    name: 'M41_draw_order_key_carries_a_curve',
    origin:
      'a drawOrder timeline takes no curve and the parser ignores a stray one. ⚠️ The obvious break — an offset naming a slot that does not exist — is NOT this mutant: the parser throws "Draw order slot not found" on that, so it was never the blind spot',
    expect: 'A05_CURVE_ARRAY_LENGTH',
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        (j as any).animations.shut_once.drawOrder = [
          { time: 0, offsets: [{ slot: 'lens_l', offset: 1 }], curve: 'stepped' },
        ];
      }),
    }),
  },
  {
    name: 'M42_draw_order_folder_key_carries_a_curve',
    origin: 'SPEC_COVERAGE part 1-8 — drawOrderFolder is 4.3-only and nests its keys one level deeper than drawOrder',
    expect: 'A05_CURVE_ARRAY_LENGTH',
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        (j as any).animations.shut_once.drawOrderFolder = [
          { slots: ['lens_l', 'lens_r'], keys: [{ time: 0, curve: 'stepped' }] },
        ];
      }),
    }),
  },
  // ─── a physics TIMELINE key the runtime cannot use (issue #610) ──────────
  //
  // A23's second arm. `iris_settle` drives `iris_aperture`, which is the mesh
  // control bone, so this is the shape the assertion was written for: the
  // constraint's setup pose is correct and an animation keys it into a state the
  // integrator cannot use. The pair is two-sided on purpose — widening A23 to
  // read timeline keys moves the risk from "it never fires" to "it fires on
  // correct data", and the editor's own corpus keys the accepted value.
  {
    name: 'M47_physics_timeline_keys_zero_mass',
    origin:
      'the pose holds 1/mass, so a keyed 0 is an infinite massInverse and every velocity goes NaN. Before this ' +
      'arm the only thing that said anything was A10, from the BONE, naming no animation, constraint or key (issue #610)',
    expect: 'A23_PHYSICS_CONSTRAINT_EFFECTIVE',
    twin: {
      forge: (doc) => {
        const name = docConstraint(doc, 'physics').name;
        docAnimationConstraints(doc, 'shut_once').physics = [{ name, timelines: [{ name: 'mass', keys: [{ time: 0, value: 0 }] }] }];
      },
    },
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        const name = (j as any).constraints.find((x: any) => x.type === 'physics').name;
        (j as any).animations.shut_once.physics = { [name]: { mass: [{ time: 0, value: 0 }] } };
      }),
    }),
  },
  {
    name: 'M48_physics_timeline_mutes_the_constraint_and_is_accepted',
    origin:
      'the runtime opens `update` with `if (mix === 0) return;` and the editor\'s `sack-pro` export keys mix to 0 on ' +
      '24 of its 36 mix keys — carrying the setup pose\'s `mix > 0` onto keys would refuse correct data 24 times (issue #610)',
    expect: null,
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        const name = (j as any).constraints.find((x: any) => x.type === 'physics').name;
        (j as any).animations.shut_once.physics = { [name]: { mix: [{ time: 0, value: 0 }] } };
      }),
    }),
  },
  // ─── the step itself has to settle (issue #1416, part B) ──────────────────
  //
  // Every value below is inside its own `PHYSICS_POSE_RULES` row, which is why
  // each of these built green before: the fault is the joint condition
  // `strength·massInverse·step² < 2·(1 + damping^(60·step))`. [measured] on the
  // issue's grid, a rig past it runs past 10⁶ units under a unit gust — most of
  // them with no gust at all — identically on spine-core.
  {
    name: 'M100_physics_at_5_fps_runs_away_on_the_runtimes_own_defaults',
    origin:
      'strength 100, mass 1 and damping 0.85 are the parser\'s defaults and each is inside its own bound; at fps 5 the ' +
      'step is 0.2 s and k is 4 against a bound of 2.28, so one push grows without bound — and A23 and A10 passed it (#1416)',
    expect: 'A23_PHYSICS_CONSTRAINT_EFFECTIVE',
    twin: {
      forge: (doc) => {
        const c = docConstraint(doc, 'physics');
        Object.assign(c, { fps: 5, strength: PHYSICS_DEFAULTS.strength, mass: PHYSICS_DEFAULTS.mass, damping: PHYSICS_DEFAULTS.damping });
      },
    },
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        const c = (j as any).constraints.find((x: any) => x.type === 'physics');
        c.fps = 5;
        delete c.strength;
        delete c.mass;
        delete c.damping;
      }),
    }),
    holds: (report, broken) => oneStabilityLine(report, broken, (name) => `physics "${name}" has strength `),
  },
  {
    name: 'M101_physics_light_mass_and_stiff_spring_run_away_at_60_fps',
    origin:
      'the light-mass route needs no low fps: mass 0.01 is massInverse 100, and strength 400 makes k 11.1 against 3.70 ' +
      'at 60 fps — 4.9e231 units in 6 s under a gust of [0, 1], every gate green (#1416)',
    expect: 'A23_PHYSICS_CONSTRAINT_EFFECTIVE',
    twin: { forge: (doc) => void Object.assign(docConstraint(doc, 'physics'), { mass: 0.01, strength: 400 }) },
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        Object.assign((j as any).constraints.find((x: any) => x.type === 'physics'), { mass: 0.01, strength: 400 });
      }),
    }),
    holds: (report, broken) => oneStabilityLine(report, broken, (name) => `physics "${name}" has strength `),
  },
  {
    name: 'M102_physics_strength_just_past_the_stability_bound',
    origin:
      'the near miss from above: the fixture\'s own fps, mass and damping, and the strength that puts k on the bound ' +
      'nudged up by one part in 10⁹ — a margin tuned into the clause would let this through',
    expect: 'A23_PHYSICS_CONSTRAINT_EFFECTIVE',
    twin: {
      forge: (doc) => {
        const c = docConstraint(doc, 'physics');
        c.strength = strengthOnTheStabilityBound(c) * (1 + 1e-9);
      },
    },
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        const c = (j as any).constraints.find((x: any) => x.type === 'physics');
        c.strength = strengthOnTheStabilityBound(c) * (1 + 1e-9);
      }),
    }),
    holds: (report, broken) => oneStabilityLine(report, broken, (name) => `physics "${name}" has strength `),
  },
  {
    name: 'M102b_physics_strength_just_inside_the_stability_bound_is_accepted',
    origin:
      'the near miss from below, the same edge nudged down by one part in 10⁹: a stable step, if barely, and a clause ' +
      'that refused it would be refusing a number that settles',
    expect: null,
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        const c = (j as any).constraints.find((x: any) => x.type === 'physics');
        c.strength = strengthOnTheStabilityBound(c) * (1 - 1e-9);
      }),
    }),
  },
  {
    // ⚠️ It stood at damping 1 and k exactly 4 until issue #1422, when the damping
    // row stopped admitting 1 and that rig became the row's to refuse rather than
    // this clause's. d = 0 is the other end the row admits, and puts the edge at
    // k = 2, where the step map is [[−1, 1], [0, 0]].
    name: 'M102c_physics_exactly_on_the_bound_at_damping_0_is_refused',
    origin:
      'the bound is strict: at damping 0 and k exactly 2 the step map has trace −1 and determinant 0, so its eigenvalues ' +
      'are −1 and 0 and the offset flips sign every step without settling. fps 4 makes the step 0.25 and every product ' +
      'exact, so k is 2 to the bit',
    expect: 'A23_PHYSICS_CONSTRAINT_EFFECTIVE',
    twin: {
      forge: (doc) => {
        const c = docConstraint(doc, 'physics');
        Object.assign(c, { fps: 4, damping: 0, mass: 1 });
        c.strength = strengthOnTheStabilityBound(c);
      },
    },
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        const c = (j as any).constraints.find((x: any) => x.type === 'physics');
        Object.assign(c, { fps: 4, damping: 0, mass: 1 });
        c.strength = strengthOnTheStabilityBound(c);
      }),
    }),
    holds: (report, broken) => {
      const said = oneStabilityLine(report, broken, (name) => `physics "${name}" has strength `);
      const c = (JSON.parse(broken.skeletonText) as { constraints: Array<Record<string, unknown>> }).constraints.find((x) => x.type === 'physics');
      const at =
        c === undefined
          ? undefined
          : physicsStepStability(physicsValue(c, 'strength'), 1 / physicsValue(c, 'mass'), physicsValue(c, 'damping'), 1 / physicsValue(c, 'fps'));
      const onIt = at !== undefined && at.k === at.bound;
      return { held: said.held && onIt, read: `${said.read}; k ${onIt ? 'equals' : 'does NOT equal'} the bound` };
    },
  },
  {
    name: 'M103_physics_strength_key_past_the_stability_bound',
    origin:
      'the setup pose settles and an animation keys strength past the bound: each key is inside the strength row ' +
      '(>= 0), so only the joint reading of the key against the setup mass, damping and fps can name it (#1416)',
    expect: 'A23_PHYSICS_CONSTRAINT_EFFECTIVE',
    twin: {
      forge: (doc) => {
        const c = docConstraint(doc, 'physics');
        docAnimationConstraints(doc, 'shut_once').physics = [
          { name: c.name, timelines: [{ name: 'strength', keys: [{ time: 0.25, value: strengthOnTheStabilityBound(c) * (1 + 1e-6) }] }] },
        ];
      },
    },
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        const c = (j as any).constraints.find((x: any) => x.type === 'physics');
        (j as any).animations.shut_once.physics = { [c.name]: { strength: [{ time: 0.25, value: strengthOnTheStabilityBound(c) * (1 + 1e-6) }] } };
      }),
    }),
    holds: (report, broken) => {
      const c = (JSON.parse(broken.skeletonText) as { constraints: Array<Record<string, unknown>> }).constraints.find((x) => x.type === 'physics');
      if (c === undefined) return { held: false, read: 'the broken skeleton declares no physics constraint' };
      return oneStabilityLine(report, broken, (name) => `animation "shut_once" can pose physics "${name}" at strength `, {
        strength: strengthOnTheStabilityBound(c) * (1 + 1e-6),
        time: '0.250000',
      });
    },
  },
  {
    name: 'M103b_physics_strength_key_just_inside_the_stability_bound_is_accepted',
    origin:
      'the keyed near miss from below — one part in 10⁶, wider than the edge mutants\' because a key is stored as a ' +
      'float32 — so the keyed arm is shown to read the bound and not "any key above setup"',
    expect: null,
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        const c = (j as any).constraints.find((x: any) => x.type === 'physics');
        (j as any).animations.shut_once.physics = { [c.name]: { strength: [{ time: 0.25, value: strengthOnTheStabilityBound(c) * (1 - 1e-6) }] } };
      }),
    }),
  },
  // ─── damping 1, and strength held at 0 for a whole animation (issue #1422) ───
  //
  // Both were accepted before: 1 sat inside the damping row from #794, and a
  // strength key of 0 is accepted from #727 because a later key pulls the offset
  // back. [measured on the issue] two identical damping-1 links on one chain grow
  // linearly without limit, and an animation that keys strength 0 and nothing
  // else grows the offset linearly for as long as it plays.
  {
    name: 'M104_physics_damping_1_at_rest_is_refused',
    origin:
      'at 1 the decay damping^(60·step) is 1 at every rate, so the step\'s eigenvalues lie on the unit circle and nothing ' +
      'a push puts in ever dies out — inside the row from #794 until #1422',
    expect: 'A23_PHYSICS_CONSTRAINT_EFFECTIVE',
    twin: { forge: (doc) => void (docConstraint(doc, 'physics').damping = 1) },
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        (j as any).constraints.find((x: any) => x.type === 'physics').damping = 1;
      }),
    }),
    holds: (report) => a23LinesSay(report, ['physics "iris_settle" has damping 1; must be inside [0, 1)'], [dampingAt1Says()]),
  },
  {
    name: 'M104b_physics_damping_key_of_1_is_refused',
    origin: 'the same value keyed: a span at damping 1 never decays either, and the key arm reads the same row',
    expect: 'A23_PHYSICS_CONSTRAINT_EFFECTIVE',
    twin: {
      forge: (doc) => {
        const name = docConstraint(doc, 'physics').name;
        docAnimationConstraints(doc, 'shut_once').physics = [{ name, timelines: [{ name: 'damping', keys: [{ time: 0, value: 1 }] }] }];
      },
    },
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        const name = (j as any).constraints.find((x: any) => x.type === 'physics').name;
        (j as any).animations.shut_once.physics = { [name]: { damping: [{ time: 0, value: 1 }] } };
      }),
    }),
    holds: (report) =>
      a23LinesSay(report, ['animation "shut_once" physics "iris_settle" damping key at t=0.000000s is 1; must be inside [0, 1)'], [dampingAt1Says()]),
  },
  {
    name: 'M104c_physics_coupled_pair_at_damping_1_is_refused_once_per_link',
    origin:
      'the measured victim of #1422: two links on one chain, both at damping 1 and stepping alike, the parent\'s ' +
      'undamped swing driving the child at its own frequency — the offset grew 6.03e3 at 60 s to 6.09e4 at 600 s. ' +
      'Each link states the value, so each is named once, by its own name',
    expect: 'A23_PHYSICS_CONSTRAINT_EFFECTIVE',
    twin: {
      forge: (doc) => {
        const child = docConstraint(doc, 'physics');
        child.damping = 1;
        (doc.constraints as DocRecord[]).unshift({ ...child, name: 'iris_swing', bone: 'iris', damping: 1 });
      },
    },
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        const child = (j as any).constraints.find((x: any) => x.type === 'physics');
        child.damping = 1;
        (j as any).constraints.unshift({ ...child, name: 'iris_swing', bone: 'iris', damping: 1 });
      }),
    }),
    holds: (report) =>
      a23LinesSay(
        report,
        ['physics "iris_swing" has damping 1; must be inside [0, 1)', 'physics "iris_settle" has damping 1; must be inside [0, 1)'],
        [dampingAt1Says()],
      ),
  },
  {
    name: 'M104d_physics_damping_just_below_1_is_accepted',
    origin:
      'the near miss under the new end: 0.999999 decays, if slowly — its eigenvalues are inside the circle — and a ' +
      'clause that refused it would be refusing a number that settles',
    expect: null,
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        (j as any).constraints.find((x: any) => x.type === 'physics').damping = 0.999999;
      }),
    }),
  },
  {
    name: 'M104e_physics_damping_below_1_whose_decay_rounds_to_1_is_refused',
    origin:
      'the row reads the value and the step reads the decay: the largest double below 1 passes the row, and at a high ' +
      'enough rate the runtime\'s own damping ** (60 * step) is exactly 1 — the fault 1 is refused for, reached by rounding',
    expect: 'A23_PHYSICS_CONSTRAINT_EFFECTIVE',
    twin: { forge: (doc) => void Object.assign(docConstraint(doc, 'physics'), { damping: DAMPING_JUST_BELOW_1, fps: FPS_WHERE_THE_DECAY_ROUNDS_TO_1 }) },
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        Object.assign((j as any).constraints.find((x: any) => x.type === 'physics'), { damping: DAMPING_JUST_BELOW_1, fps: FPS_WHERE_THE_DECAY_ROUNDS_TO_1 });
      }),
    }),
    holds: (report) =>
      a23LinesSay(
        report,
        [`physics "iris_settle" has damping ${DAMPING_JUST_BELOW_1} at fps ${FPS_WHERE_THE_DECAY_ROUNDS_TO_1} — damping^(60·step) = 1 as the runtime forms it`],
        ['reached here by rounding'],
      ),
  },
  {
    name: 'M104f_physics_the_same_damping_one_fps_lower_is_accepted',
    origin: 'the rounding mutant\'s control: the same damping one rate lower, where the decay is still below 1',
    expect: null,
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        Object.assign((j as any).constraints.find((x: any) => x.type === 'physics'), { damping: DAMPING_JUST_BELOW_1, fps: FPS_WHERE_THE_DECAY_ROUNDS_TO_1 - 1 });
      }),
    }),
  },
  {
    name: 'M105_physics_strength_held_at_0_for_the_whole_animation',
    origin:
      'every key 0 from t=0 and nothing after to pull the offset back: [measured on #1422] the offset grew exactly ' +
      'linearly for the 600 s walk, and A10\'s walk of the animation\'s own length saw a finite number',
    expect: 'A23_PHYSICS_CONSTRAINT_EFFECTIVE',
    twin: {
      forge: (doc) => {
        const name = docConstraint(doc, 'physics').name;
        docAnimationConstraints(doc, 'shut_once').physics = [
          { name, timelines: [{ name: 'strength', keys: [{ time: 0, value: 0 }, { time: 0.4, value: 0 }] }] },
        ];
      },
    },
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        const name = (j as any).constraints.find((x: any) => x.type === 'physics').name;
        (j as any).animations.shut_once.physics = { [name]: { strength: [{ time: 0, value: 0 }, { time: 0.4, value: 0 }] } };
      }),
    }),
    holds: (report) =>
      a23LinesSay(report, ['animation "shut_once" poses physics "iris_settle" strength 0 at every time it plays'], ['nothing pulls it back', 'this animation has none']),
  },
  {
    name: 'M105b_physics_strength_key_of_0_with_a_later_key_above_0_is_accepted',
    origin: '#727\'s release, kept: a span at 0 and a later key that pulls the offset back',
    expect: null,
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        const name = (j as any).constraints.find((x: any) => x.type === 'physics').name;
        (j as any).animations.shut_once.physics = { [name]: { strength: [{ time: 0, value: 0 }, { time: 0.3, value: 100 }] } };
      }),
    }),
  },
  {
    name: 'M105c_physics_strength_keys_of_0_after_t_0_are_accepted',
    origin: 'before its first key a timeline poses the setup strength, which pulls the offset back on every play',
    expect: null,
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        const name = (j as any).constraints.find((x: any) => x.type === 'physics').name;
        (j as any).animations.shut_once.physics = { [name]: { strength: [{ time: 0.1, value: 0 }, { time: 0.4, value: 0 }] } };
      }),
    }),
  },
  {
    name: 'M105d_physics_strength_keys_of_0_joined_by_a_lifting_curve_are_accepted',
    origin: 'two keys of 0 whose Bézier rises above 0 between them pose a strength above 0 there, so the clause reads samples, not keys',
    expect: null,
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        const name = (j as any).constraints.find((x: any) => x.type === 'physics').name;
        (j as any).animations.shut_once.physics = {
          [name]: { strength: [{ time: 0, value: 0, curve: [0.1, 50, 0.3, 50] }, { time: 0.4, value: 0 }] },
        };
      }),
    }),
  },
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
  // ─── an ik constraint muted at rest that nothing switches on (issue #765) ──
  //
  // The overlay fixture declares no ik constraint, so one is forged onto it:
  // the first bone hanging off the root reaches for the root, at `mix` 0, and
  // no animation keys it. It loads clean and `IkConstraint.update` returns on
  // its first line every frame.
  {
    name: 'M75_an_ik_constraint_forged_at_mix_0_that_no_animation_keys',
    origin:
      'the constraint parses, sits in the update cache and moves nothing — and before issue #765 no assertion asked the ' +
      'muted-at-rest question of an ik constraint at all',
    expect: 'A47_IK_CONSTRAINT_NOT_MUTED_THROUGHOUT',
    twin: {
      forge: (doc) => {
        const bones = doc.bones as Array<{ name: string; parent?: string }>;
        const bone = bones.find((b) => b.parent === bones[0].name);
        if (bone === undefined) throw new Error('the document hangs no bone off its root');
        (doc.constraints as DocRecord[]).push({ kind: 'ik', name: 'forged_reach', declaredIn: 'rig', bones: [bone.name], target: bones[0].name, mix: 0 });
      },
    },
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        const bones = (j as any).bones;
        const bone = bones.find((b: any) => b.parent === bones[0].name);
        if (bone === undefined) throw new Error('the fixture hangs no bone off its root for the mutant to constrain');
        (j as any).constraints = [
          ...((j as any).constraints ?? []),
          { type: 'ik', name: 'forged_reach', bones: [bone.name], target: bones[0].name, mix: 0 },
        ];
      }),
    }),
  },
  // ─── an ik whose `bones` the solver cannot apply as drawn (issue #1205) ────
  //
  // Three breaks on one chain of the fixture, `[a, b, c]` (`ikProbeChain`), each
  // live at mix 1 so the mute clause stays silent and the shape clause is the
  // only A47 line: the three bones, which the runtime's update applies none of;
  // the pair `a, c`, whose solve leaves `b` out; and the pair `c, b`, whose
  // first bone is not above the second at all. The model side's reader refuses
  // each forged document by the constraint's name.
  {
    name: 'M99_an_ik_over_three_bones_moves_nothing',
    origin:
      'issue #1205: the runtime\'s ik update has a case for one bone and one for two, so a constraint over three is in the ' +
      'update cache and applies nothing — measured, every bone where the rig with no constraint has it, and green on both profiles',
    expect: 'A47_IK_CONSTRAINT_NOT_MUTED_THROUGHOUT',
    ...ikShapeBreak([{ name: 'forged_shape', pick: (chain) => [...chain] }]),
    holds: (report, broken) => {
      const chain = ikProbeChain((JSON.parse(broken.skeletonText) as { bones: Array<{ name: string; parent?: string }> }).bones);
      return oneA47Line(report, `ik constraint "forged_shape" names 3 bones ("${chain.join('", "')}"); the solver applies one or two`, 'moves nothing');
    },
  },
  {
    name: 'M99b_an_ik_pair_with_a_bone_between_solves_another_triangle',
    origin:
      'issue #1205: the two-bone solve places the second bone through the first\'s matrix from its own local offset, so a bone ' +
      'standing between them is left out — measured 18.95–22.25 off the target in every frame, green on both profiles',
    expect: 'A47_IK_CONSTRAINT_NOT_MUTED_THROUGHOUT',
    ...ikShapeBreak([{ name: 'forged_shape', pick: ([a, , c]) => [a, c] }]),
    holds: (report, broken) => {
      const [a, b, c] = ikProbeChain((JSON.parse(broken.skeletonText) as { bones: Array<{ name: string; parent?: string }> }).bones);
      return oneA47Line(report, `ik constraint "forged_shape": "${c}" is not a child of "${a}" ("${b}" stands between)`, 'so the two-bone solve is not of the chain drawn');
    },
  },
  {
    name: 'M99c_an_ik_pair_whose_first_bone_is_not_above_the_second_is_named_with_its_parent',
    origin: 'issue #1205: the same solve, over a pair whose first bone is the second\'s descendant rather than its ancestor',
    expect: 'A47_IK_CONSTRAINT_NOT_MUTED_THROUGHOUT',
    ...ikShapeBreak([{ name: 'forged_shape', pick: ([, b, c]) => [c, b] }]),
    holds: (report, broken) => {
      const [a, b, c] = ikProbeChain((JSON.parse(broken.skeletonText) as { bones: Array<{ name: string; parent?: string }> }).bones);
      return oneA47Line(report, `ik constraint "forged_shape": "${b}" is not a child of "${c}" ("${c}" is not above it; its parent is "${a}")`, 'so the two-bone solve is not of the chain drawn');
    },
  },
  {
    name: 'M99d_an_ik_over_one_bone_and_one_over_a_parent_and_its_child_are_accepted',
    origin:
      'issue #1205\'s positive control: the two shapes the solver applies as drawn, on the same chain the three breaks above use, ' +
      'live at mix 1 — a shape rule that refused them would refuse every ik in every corpus measured',
    expect: null,
    // The break only: it fails no moved assertion, so a twin would be one nothing runs (`VF03`).
    mutate: ikShapeBreak([
      { name: 'forged_one', pick: ([a]) => [a] },
      { name: 'forged_pair', pick: ([, b, c]) => [b, c] },
    ]).mutate,
    holds: (report) => {
      const passed = report.passed.includes('A47_IK_CONSTRAINT_NOT_MUTED_THROUGHOUT');
      return { held: passed, read: `A47 ${passed ? 'PASS' : 'did not pass'} over "forged_one" and "forged_pair"` };
    },
  },
  // ─── an overlay region moved onto the base plate's own page (issue #770) ───
  //
  // The base plate is exempt as a REGION, not as a page. Found structurally: the
  // base's page block is the one whose region's bounds are the skeleton's stage,
  // and the first other block's region is moved onto it at the page's origin —
  // over the plate's opaque texels. An exemption widened from "the plate the
  // rig names" to "whatever sits where the plate is" would pass it.
  {
    name: 'M77_an_overlay_region_moved_onto_the_base_plates_page_is_judged_by_its_own_texels',
    origin:
      'issue #770 carries the rig\'s own base plate to A19 by name; a name that exempted its page, or every opaque ' +
      'region, would certify an overlay that paints a solid rectangle over the plate',
    expect: 'A19_OVERLAY_PNGS_HAVE_ALPHA',
    mutate: (a) => {
      // The stage off the atlas (`stageOfAtlas`): since issue #907 the header carries the setup-pose bounding box.
      const stage = stageOfAtlas(a.atlasText);
      const blocks = a.atlasText.trimEnd().split('\n\n');
      const at = blocks.findIndex((block) => block.split('\n').includes(`bounds: 0, 0, ${stage.width}, ${stage.height}`));
      const other = blocks.findIndex((_, i) => i !== at);
      if (at < 0 || other < 0) throw new Error('the fixture atlas has no page holding a stage-sized region beside another page');
      // A page block is four header lines (path, size, filter, pma) and then its regions.
      const moved = blocks[other].split('\n').slice(4).join('\n');
      const rewritten = blocks
        .map((block, i) => (i === at ? `${block}\n${moved}` : block))
        .filter((_, i) => i !== other);
      return { ...a, atlasText: `${rewritten.join('\n\n')}\n` };
    },
    // The atlas edit, as the document's `pages` spell it (issue #1025, cut 4c-1).
    twin: ATLAS_EDIT_TWIN,
  },
  // The two ends of `damping`'s bound were inside it from issue #794 — 1 never
  // decays and 0 zeroes the velocity, both finite at every rate — so the two
  // breaks are the values just past them, and `M22` above stands past the top
  // by a margin rather than on it. #1422 moved 1 back out (`M104` stands on it);
  // these two still hold the values beyond either end.
  {
    name: 'M78_a_setup_damping_just_below_0_the_power_that_is_NaN_at_a_fractional_rate',
    origin:
      'a negative damping is a negative base under `60 * step`, NaN wherever `60 / fps` is not whole and a sign ' +
      'flip at 60 fps that can look like a jiggle settling (#748); widening the bound to take 0 must not take this',
    expect: 'A23_PHYSICS_CONSTRAINT_EFFECTIVE',
    twin: { forge: (doc) => void (docConstraint(doc, 'physics').damping = -0.0001) },
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        (j as any).constraints.find((x: any) => x.type === 'physics').damping = -0.0001;
      }),
    }),
  },
  {
    name: 'M79_a_setup_damping_just_above_1_multiplies_every_velocity_up',
    origin:
      'above 1 every velocity grows on every step at every rate; widening the bound to take 1 must not take a ' +
      'number just past it',
    expect: 'A23_PHYSICS_CONSTRAINT_EFFECTIVE',
    twin: { forge: (doc) => void (docConstraint(doc, 'physics').damping = 1.0001) },
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        (j as any).constraints.find((x: any) => x.type === 'physics').damping = 1.0001;
      }),
    }),
  },
  // ─── one frame of the series made larger than the attachment (issue #795) ──
  //
  // An edit the gate has to ACCEPT. The fixture's series is found structurally
  // — the first attachment carrying a `sequence` — and its second frame's
  // region has its original size doubled (the `offsets` line the atlas states,
  // or the bounds where it states none), so that frame no longer measures what
  // the attachment does. The runtime scales
  // it into the attachment's one size (`computeUVs`), which is the shape an
  // editor exports for a series that mixes image sizes.
  {
    name: 'M80_a_series_frame_whose_original_size_differs_from_the_attachment_is_a_skeleton_the_gate_accepts',
    origin:
      'issue #795: the compiler refused this shape as "a packed frame\'s rectangle is fixed" while the runtime draws it ' +
      'correctly — so no gate may refuse it either',
    expect: null,
    mutate: (a) => {
      let frame: string | null = null;
      for (const skin of (JSON.parse(a.skeletonText) as any).skins ?? []) {
        for (const entries of Object.values(skin.attachments ?? {}) as any[]) {
          for (const [placeholder, entry] of Object.entries(entries) as Array<[string, any]>) {
            if (frame !== null || entry.sequence === undefined || entry.sequence.count < 2) continue;
            const number = String((entry.sequence.start ?? 1) + 1);
            frame = `${entry.path ?? entry.name ?? placeholder}${'0'.repeat(Math.max(0, (entry.sequence.digits ?? 0) - number.length))}${number}`;
          }
        }
      }
      if (frame === null) throw new Error('the fixture carries no series of two or more frames for the mutant to resize');
      // The region's field lines are the ones after its name that carry a colon;
      // `offsets` is rewritten where the atlas states it and added where it does not.
      const lines = a.atlasText.split('\n');
      const at = lines.indexOf(frame);
      let end = at + 1;
      while (at >= 0 && end < lines.length && /^\s*\w+:/.test(lines[end])) end++;
      const fields = at < 0 ? [] : lines.slice(at + 1, end);
      const numbers = (key: string): number[] | null => {
        const line = fields.find((field) => new RegExp(`^\\s*${key}:`).test(field));
        return line === undefined ? null : line.slice(line.indexOf(':') + 1).split(',').map((v) => Number(v.trim()));
      };
      const bounds = numbers('bounds');
      if (bounds === null) throw new Error(`the fixture atlas carries no bounds line under region "${frame}"`);
      const [offsetX, offsetY, originalWidth, originalHeight] = numbers('offsets') ?? [0, 0, bounds[2], bounds[3]];
      const doubled = `offsets: ${offsetX}, ${offsetY}, ${originalWidth * 2}, ${originalHeight * 2}`;
      const kept = fields.filter((field) => !/^\s*offsets:/.test(field));
      const atlasText = [...lines.slice(0, at + 1), ...kept, doubled, ...lines.slice(end)].join('\n');
      // An accepted edit that edited nothing would pass for one the gate accepted.
      if (atlasText === a.atlasText) throw new Error(`resizing region "${frame}" left the atlas unchanged`);
      return { ...a, atlasText };
    },
  },
  // ─── an attachment filed under another key, its `name` carrying the region (issue #796) ───
  //
  // The pair is one edit with and without the `name`. A region whose key IS its
  // region name is moved to a new key: stating the old key as `name` is how a
  // rebuild writes an export whose attachment answers to a name that is not its
  // key, and `path` then defaults to that name, so the art is found (M82).
  // Dropping the `name` — what `ingest` + `compile` did to such an export before
  // #796 wrote the field — leaves `path` defaulting to the new KEY, which no
  // atlas has (M83). Found structurally: the first region with no `path` whose
  // key no animation mentions, so moving it repoints nothing but its slot.
  {
    name: 'M82_a_region_filed_under_another_key_with_its_name_stating_the_region_is_accepted',
    origin:
      'issue #796: `name` is the runtime\'s `Attachment.name` and what `path` defaults to, so a file stating it is ' +
      'one the gate must take — a gate that refused it would refuse every editor export whose names are not its keys',
    expect: null,
    mutate: (a) => ({ ...a, skeletonText: editJson(a.skeletonText, (j) => rekeyFirstRegion(j, true)) }),
  },
  {
    name: 'M83_the_same_region_with_its_name_dropped_asks_the_atlas_for_the_key',
    origin:
      'the branch point of issue #796: a stated name had no rig-spec field, so the rebuild wrote none, and with no ' +
      '`path` the parser asks the atlas for the placeholder — a region nobody packed',
    expect: 'A08_REGION_NAMES_MATCH_ATTACHMENTS',
    mutate: (a) => ({ ...a, skeletonText: editJson(a.skeletonText, (j) => rekeyFirstRegion(j, false)) }),
    // The same re-filing, in the document — its records and its slots' setup (issue #1025, cut 4c-1).
    twin: { forge: docRekeyFiledRegion },
  },
  // ─── a skeleton with no default skin, and the same with an empty one (issue #801) ───
  //
  // The editor's export of a rig whose art is all in named skins declares no
  // `default` skin (4.3.26, `skins` 3 → 2), and spine-core loads it with
  // `defaultSkin` null. So a file whose default skin is re-filed under a named
  // one is a file the gate must take (M84) — the whole rulebook then runs on a
  // skeleton with no default skin, which is the check that nothing in it reads
  // one positionally. M85 forges the empty `default` the branch point's
  // compiler wrote beside it: the runtime takes that spelling too, so the gate
  // must as well, and what tells the two apart is `diff`, not the gate.
  {
    name: 'M84_the_default_skin_refiled_under_a_named_skin_leaving_none_is_accepted',
    origin:
      'issue #801: the editor exports a multi-skin rig with no default skin, and `SkeletonData.defaultSkin` is then ' +
      'null — a rule that needed one would refuse every such export',
    expect: null,
    mutate: (a) => ({ ...a, skeletonText: editJson(a.skeletonText, (j) => refileDefaultSkinAsNamed(j, false)) }),
  },
  {
    name: 'M85_the_same_skeleton_with_an_empty_default_skin_forged_back_is_accepted',
    origin:
      'the branch point of issue #801 wrote an empty default skin into such a file on its own; the runtime loads ' +
      'both spellings alike, so the gate cannot be what refuses the extra skin',
    expect: null,
    mutate: (a) => ({ ...a, skeletonText: editJson(a.skeletonText, (j) => refileDefaultSkinAsNamed(j, true)) }),
  },
  // ─── a path's `lengths` against what the constraint reads (issue #804) ──────
  //
  // The overlay fixture carries no path, so one is forged onto it: a second
  // attachment under its first slot holding `PATH_TRACK`'s geometry, with `lengths` measured by the
  // transcription over the closed chain — derived, not typed — and then cut
  // back. The parser sizes the array `vertexCount / 3` and fills what the file
  // leaves out with 0, so the two cuts land on either side of the one entry
  // nothing reads.
  {
    name: 'M86_a_path_lengths_one_entry_short_of_what_the_constraint_reads',
    origin:
      'the parser fills a short array with zeros and the constraint then divides a position by a curve of length 0 — ' +
      'NaN in the pose and nothing at load; issue #804 moved the count rigc writes, and the floor under it must not move',
    expect: 'A33_VERTEX_ATTACHMENT_GEOMETRY',
    twin: {
      forge: (doc) => {
        const table = docSkinTable(doc);
        const slot = Object.keys(editorSlotKeyOrder(table))[0];
        const measured = runtimeCurveLengths(pathChainOf(PATH_TRACK.vertices, true)).map((n) => Math.fround(n));
        table[slot].forged_track = { kind: 'path', vertexCount: PATH_TRACK.vertexCount, vertices: { weighted: false, xy: PATH_TRACK.vertices }, lengths: measured.slice(0, measured.length - 2) };
      },
    },
    mutate: (a) => ({ ...a, skeletonText: editJson(a.skeletonText, (j) => forgeMeasuredPath(j, 2)) }),
  },
  {
    name: 'M87_an_open_paths_lengths_without_its_unread_wrap_around_entry_is_a_skeleton_the_gate_accepts',
    origin:
      'every rigc build before issue #804 wrote an open path this way, and the runtime reads nothing past the last ' +
      'curve — so a gate that refused it would refuse correct data the editor\'s count merely extends',
    expect: null,
    mutate: (a) => ({ ...a, skeletonText: editJson(a.skeletonText, (j) => forgeMeasuredPath(j, 1)) }),
  },
  // Issue #803 moved a leading blank line out of what `--atlas-in` emits and
  // renamed what A07 calls it; neither is licence for A07 to stop refusing one.
  // The runtime reads it as nothing, which is exactly why rigc's own text must
  // not carry it silently: these two keep the verdict while the sentences move.
  {
    name: 'M88_an_atlas_that_begins_with_a_blank_line',
    origin:
      'issue #803: a 3.8-era packer opens every atlas with one; rigc writes none, so a file that has one was written by ' +
      'something else — it is refused as a leading blank, not as a doubled one',
    expect: 'A07_ATLAS_TEXT_SHAPE',
    mutate: (a) => ({ ...a, atlasText: `\n${a.atlasText}` }),
  },
  {
    name: 'M89_an_atlas_with_two_blank_lines_between_two_page_blocks',
    origin:
      'issue #803: `--atlas-in` now collapses such a run into the one blank rigc writes, so a file that still has it ' +
      'was written by something else — and the runtime reading it the same is no reason for the gate to stop saying so',
    expect: 'A07_ATLAS_TEXT_SHAPE',
    mutate: (a) => {
      if (!a.atlasText.includes('\n\n')) throw new Error('the fixture atlas has one page block, and two are needed');
      return { ...a, atlasText: a.atlasText.replace('\n\n', '\n\n\n') };
    },
  },
  // ─── a world transform that is not finite at a finite position (issue #882) ─
  //
  // A10 read `worldX` and `worldY` alone, and each row below poses a bone whose
  // position stays finite while a term of its world matrix does not — so every
  // one was gated green on main, and `render` then refused the same file by the
  // bone. Each is planted in the EMITTED skeleton, after compile, because the
  // compiler now refuses a rig-spec number that is not finite by name (#881):
  // through the spec these would be the compiler's catch, and what is under
  // test is the gate on a file rigc did not write. The bone is found
  // structurally — a LEAF, the first bone with a parent that no bone hangs
  // from, because a child offset from a NaN matrix would take its own
  // position to NaN and the old loop would have caught the plant through it.
  {
    name: 'M94_a_leaf_bone_whose_setup_rotation_is_past_the_largest_double',
    origin:
      'rotation 1e309 in the setup pose: cos and sin of Infinity are NaN, so a, b, c and d are NaN while worldX and ' +
      'worldY stay the parent\'s finite numbers — the file loads, the old A10 passed it, render refused it (issue #882)',
    expect: 'A10_NO_NAN_AFTER_STEPPING',
    twin: SETUP_FROM_THE_BREAK,
    mutate: (a) => ({ ...a, skeletonText: plantOverflow(a.skeletonText, (_j, leaf) => { leaf.rotation = OVERFLOW_TOKEN; }) }),
    holds: (report, broken) => a10Is(report, `the setup pose: bone "${leafOf(broken)}" has a NaN; a world transform is finite`),
  },
  {
    name: 'M95_a_rotate_key_past_the_largest_double_on_a_leaf_bone',
    origin:
      'the same NaN matrix posed by a `rotate` key rather than the setup pose, which is a separate surface: a frame is ' +
      'posed after `state.apply`, so it is the key the frame shows (issue #882)',
    expect: 'A10_NO_NAN_AFTER_STEPPING',
    twin: boneTimelineFromTheBreak('rotate'),
    mutate: (a) => ({
      ...a,
      skeletonText: plantOverflow(a.skeletonText, (j, leaf) => {
        const animation = (j as any).animations[Object.keys((j as any).animations)[0]];
        animation.bones = animation.bones ?? {};
        animation.bones[leaf.name] = { ...(animation.bones[leaf.name] ?? {}), rotate: [{ time: 0, value: OVERFLOW_TOKEN }] };
      }),
    }),
    holds: (report, broken) => a10Names(report, `animation ${JSON.stringify(firstAnimationOf(broken))} frame 1 of `, `bone "${leafOf(broken)}" has a NaN`),
  },
  {
    // The smallest chain that does it is two bones: one bone's `a` is
    // cos · scaleX, which is finite for any finite scaleX, and a child's is the
    // product of the two. The factor is DERIVED — twice the square root of the
    // largest double, so the product is four times it — rather than a measured
    // literal; measured, 1e154 on both (the card's figure) leaves `a` at 1e308,
    // finite, and that is M96's case, not this one.
    name: 'M95b_a_scale_x_chain_whose_product_overflows_at_the_child',
    origin:
      'a parent and its leaf child each at a finite scaleX whose product passes the largest double: the child\'s a is ' +
      'Infinity and both positions stay finite, so the old A10 passed it (issue #882)',
    expect: 'A10_NO_NAN_AFTER_STEPPING',
    twin: SETUP_FROM_THE_BREAK,
    mutate: (a) => ({ ...a, skeletonText: plantScaleChain(a.skeletonText, 2 * Math.sqrt(Number.MAX_VALUE)) }),
    holds: (report, broken) =>
      a10Is(report, `the setup pose: bone "${leafOf(broken, true)}" has a Infinity; a world transform is finite`),
  },
  {
    // ⭐ Why A10 reads vertices at all: this bone is finite in all six terms and
    // its region is not. The factor is nine tenths of the square root of the
    // largest double, so the child's a is 0.81 of it — finite — and any corner
    // offset past 1/0.81 ≈ 1.23 px from the bone takes a vertex past it.
    name: 'M96_a_scale_x_chain_finite_at_the_bone_whose_vertices_overflow',
    origin:
      'the chain one step short of M95b: every bone term is finite, every corner of the leaf\'s region is not, and a ' +
      'bone-only read would pass the file the renderer refuses by its vertex (issue #882)',
    expect: 'A10_NO_NAN_AFTER_STEPPING',
    twin: SETUP_FROM_THE_BREAK,
    mutate: (a) => ({ ...a, skeletonText: plantScaleChain(a.skeletonText, 0.9 * Math.sqrt(Number.MAX_VALUE)) }),
    holds: (report) => a10Names(report, 'the setup pose: slot ', ' vertex ', 'Infinity; a posed vertex is finite'),
  },
  {
    // The positive control for M94–M96: large and finite is not refused.
    name: 'M96b_a_leaf_bone_at_rotation_359_999_and_scale_x_1e100_is_accepted',
    origin: 'every number here is finite and so is every posed term and vertex — A10 must not read big as broken (issue #882)',
    expect: null,
    mutate: (a) => ({
      ...a,
      skeletonText: plantOverflow(a.skeletonText, (_j, leaf) => {
        leaf.rotation = 359.999;
        leaf.scaleX = 1e100;
      }),
    }),
    holds: (report) => ({
      held: report.passed.includes('A10_NO_NAN_AFTER_STEPPING'),
      read: report.passed.includes('A10_NO_NAN_AFTER_STEPPING') ? 'A10 ran and held' : 'A10 did not run and hold',
    }),
  },
  // ─── the same plants on a skeleton with nothing to step (issue #902) ────────
  //
  // A10 skipped a skeleton with no animation outright, so each row below was
  // gated green on main and `render` was the first thing to refuse it. The
  // fixture is made static the way a foreign file is: the emitted `animations`
  // key is taken out, after compile, beside the plant. The spec still declares
  // its animations, so A09 fails as well on these — which is A09 measuring
  // what it is for, and not what these rows are about.
  //
  // 🔒 M97's sentence is compared WHOLE and is M94's, because the setup pose is
  // one surface whether or not anything is stepped after it — the two may not
  // say different things about the same bone. The stats line is the other half
  // of the reading: it is where a PASS row, which carries no detail, says that
  // the stepping clause had nothing to step.
  {
    name: 'M97_a_static_rigs_leaf_bone_whose_setup_rotation_is_past_the_largest_double',
    origin:
      'M94 on a skeleton with no animation: A10 skipped such a skeleton whole, so the gate printed SKIP and green under ' +
      'both profiles while `render` refused the file by the bone (issue #902)',
    expect: 'A10_NO_NAN_AFTER_STEPPING',
    mutate: (a) => ({
      ...a,
      skeletonText: plantOverflow(a.skeletonText, (j, leaf) => {
        delete j.animations;
        leaf.rotation = OVERFLOW_TOKEN;
      }),
    }),
    // A twin per code (issue #1025, cut 4c-5a): A09's, the animations gone; A10's, the setup value as the break states it.
    twin: { byCode: { A09_ANIMATION_DURATION_MATCHES_SPEC: ANIMATION_ROSTER_ONLY, A10_NO_NAN_AFTER_STEPPING: SETUP_FROM_THE_BREAK } },
    holds: (report, broken) =>
      a10SaysOnAStaticRig(report, `the setup pose: bone "${leafOf(broken)}" has a NaN; a world transform is finite`),
  },
  {
    // The two readings a stepped frame gets beyond the world-transform scan,
    // made on the setup pose when it is the only frame there is.
    name: 'M97b_a_static_rigs_leaf_bone_whose_setup_inherit_the_lookup_does_not_resolve',
    origin:
      'a setup `inherit` spelled "NOSCALE" loads as no mode, the bone\'s matrix stays 0 and finite, and on an animated ' +
      'rig A10 names it from the first stepped frame — on a static rig nothing did (issue #902)',
    expect: 'A10_NO_NAN_AFTER_STEPPING',
    mutate: (a) => ({
      ...a,
      skeletonText: plantOverflow(a.skeletonText, (j, leaf) => {
        delete j.animations;
        leaf.inherit = 'NOSCALE';
      }),
    }),
    // A twin per code (issue #1025, cut 4c-5a): A09's, the animations gone; A10's, the setup value as the break states it.
    twin: { byCode: { A09_ANIMATION_DURATION_MATCHES_SPEC: ANIMATION_ROSTER_ONLY, A10_NO_NAN_AFTER_STEPPING: SETUP_FROM_THE_BREAK } },
    holds: (report, broken) =>
      a10SaysOnAStaticRig(
        report,
        `the setup pose: bone "${leafOf(broken)}" poses inheritance mode undefined — its setup spells inherit "NOSCALE", `,
        false,
      ),
  },
  {
    name: 'M97c_a_static_rigs_slot_whose_setup_colour_is_not_hex',
    origin:
      '`Color.setFromString` stores whatever `parseInt` returns, so a colour of "zzzzzzzz" loads as NaN; on an animated ' +
      'rig A10 names the slot from the first stepped frame — on a static rig nothing did (issue #902)',
    expect: 'A10_NO_NAN_AFTER_STEPPING',
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        delete j.animations;
        (j.slots as Array<Record<string, unknown>>)[0].color = 'zzzzzzzz';
      }),
    }),
    // A twin per code (issue #1025, cut 4c-5a): A09's, the animations gone; A10's, the setup value as the break states it.
    twin: { byCode: { A09_ANIMATION_DURATION_MATCHES_SPEC: ANIMATION_ROSTER_ONLY, A10_NO_NAN_AFTER_STEPPING: SETUP_FROM_THE_BREAK } },
    holds: (report, broken) =>
      a10SaysOnAStaticRig(
        report,
        `the setup pose: slot "${(JSON.parse(broken.skeletonText) as { slots: Array<{ name: string }> }).slots[0].name}" colour is non-finite`,
      ),
  },
];
/* eslint-enable @typescript-eslint/no-explicit-any */

export { MUTANTS };
