import {
  ATLAS_EDIT_TWIN,
  docRepathTwin,
  BLANK_LINE_LAYOUT_ONLY,
  docSlotTimelines,
  docKeys,
  editJson,
  type Mutant,
  firstRegionName,
} from './dependencies.ts';

/* eslint-disable @typescript-eslint/no-explicit-any */
export const basicFormatMutants: Mutant[] = [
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
];
/* eslint-enable @typescript-eslint/no-explicit-any */
