import {
  ATLAS_EDIT_TWIN,
  PATH_TRACK,
  editorSlotKeyOrder,
  docSkinTable,
  editJson,
  pathChainOf,
  runtimeCurveLengths,
  type Mutant,
  stageOfAtlas,
  docConstraint,
  refileDefaultSkinAsNamed,
  rekeyFirstRegion,
  docRekeyFiledRegion,
  forgeMeasuredPath,
} from './dependencies.ts';

/* eslint-disable @typescript-eslint/no-explicit-any */
export const regionSkinAndPathMutants: Mutant[] = [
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
];
/* eslint-enable @typescript-eslint/no-explicit-any */
