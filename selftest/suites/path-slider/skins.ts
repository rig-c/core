import { type ProbeDirs, refusal } from '../../support/probe-refusal.ts';
import { writeProbeRig, writeProbePng } from '../../support/probe-rig.ts';
import { join, dirname } from 'node:path';
import { writeFileSync, mkdirSync } from 'node:fs';
import { compile, CompileError } from '../../../src/compile.ts';
import { probeDetail } from '../../support/report.ts';
import { PROBE_BLOCK_ONLY_SKIN } from '../../support/timeline-pose-probes.ts';
import { validate } from '../../support/supplier-journal.ts';
import { STATIC_MOTION } from '../../support/static-motion.ts';
import type { RGBA } from '../../../tools/plate.ts';
import { type Options } from '../../support/legacy-fixtures.ts';
import { parseAtlasText } from '../../../src/atlas.ts';
import { modelDocument } from '../../../src/model.ts';
import { PROBE_DEFAULT_SKIN } from './slider-pair.ts';
import type { createContext } from './context.ts';

export interface EmittedSkin {
  name: string;
  // `width`/`height` are here for #555's controls and they are the load-bearing
  // pair there: they are the size rigc MEASURED off the PNG this attachment
  // named, so reading them says which file was opened for it.
  attachments: Record<string, Record<string, { name?: string; path?: string; width?: number; height?: number }>>;
}

export function runSkins({ say }: ReturnType<typeof createContext>) {
  // --- skins: one placeholder, several attachments, and the array's order ----
  //
  // 🚨 Issue #541, and it was read as two defects that were one symptom. A
  // four-skin rig built green, parsed in spine-core, and the Spine editor refused
  // the import outright; #541 read that as "several attachments named `patch`,
  // and a linked mesh resolves its parent BY NAME", and #552 composed
  // `<skin>/<placeholder>` for it. ⚠️ Issue #796 measured both halves false: a
  // link resolves its source by skin, slot and KEY (`PS175`), the editor imports
  // same-named attachments across named skins, and what the rig had was a
  // DEFAULT skin filling the contested placeholder — refused on its own
  // measurement since #567 (`PS70`). The composition is gone (`PS174`). With the
  // import unblocked, the export answered the other question the wrong way:
  // `default, zulu, mike, alpha` came back `default, alpha, mike, zulu`, which
  // makes `skins` the first array measured NOT preserved.
  /** The probe rig with these skins, emitted — or the message it was refused with. */
  const skinEmit = (skins: Record<string, unknown>): EmittedSkin[] | string => {
    const probe = writeProbeRig({ skins });
    const motionPath = join(probe.dir, 'probe.motion.json');
    writeFileSync(motionPath, `${JSON.stringify(STATIC_MOTION, null, 2)}\n`);
    try {
      const text = compile({
        rigPath: probe.rigPath,
        motionPath,
        outDir: probe.outDir,
        imagesDir: probe.dir,
      }).skeletonText;
      return (JSON.parse(text) as { skins: EmittedSkin[] }).skins;
    } catch (err) {
      return err instanceof CompileError ? err.message : `NOT a CompileError: ${(err as Error).message}`;
    }
  };
  /** `skin/slot/placeholder -> the name the emit gives that attachment`. */
  const namesOf = (skins: EmittedSkin[]): Map<string, string> => {
    const out = new Map<string, string>();
    for (const skin of skins) {
      for (const [slot, table] of Object.entries(skin.attachments)) {
        for (const [placeholder, att] of Object.entries(table)) {
          out.set(`${skin.name}/${slot}/${placeholder}`, att.name ?? placeholder);
        }
      }
    }
    return out;
  };
  /** Every attachment name a slot holds more than once — the editor's objection. */
  const sharedNames = (skins: EmittedSkin[]): string[] => {
    const perSlot = new Map<string, string[]>();
    for (const skin of skins) {
      for (const [slot, table] of Object.entries(skin.attachments)) {
        for (const [placeholder, att] of Object.entries(table)) {
          perSlot.set(slot, [...(perSlot.get(slot) ?? []), att.name ?? placeholder]);
        }
      }
    }
    const shared: string[] = [];
    for (const [slot, names] of perSlot) {
      for (const name of new Set(names)) {
        const held = names.filter((n) => n === name).length;
        if (held > 1) shared.push(`${slot}: "${name}" x${held}`);
      }
    }
    return shared;
  };
  /** One skin filling `marker` with art shifted by `x`, so the entries differ. */
  const markerSkin = (x: number): Record<string, unknown> => ({ marker: { marker: { image: 'marker.png', x } } });
  // ⚠️ The default skin holds `block` only, and that is a change issue #567 made
  // to a fixture rather than a change of what it measures. It used to fill
  // `marker` beside the other three, which is now REFUSED: the editor holds no
  // placeholder that the default skin and a named skin both fill. The four skin
  // NAMES are kept exactly, because `PS59`-`PS61` measure the editor's skin
  // ORDER on these four and a fifth skin would retire that measurement; what the
  // fixture loses is a default-skin filler, and `PS70` is where that shape lives
  // now — as a refusal.
  const FOUR_SKINS = {
    default: { ...PROBE_BLOCK_ONLY_SKIN },
    zulu: markerSkin(1),
    mike: markerSkin(2),
    alpha: markerSkin(3),
  };
  /** How many skins of that table fill `marker` — derived, never counted by hand. */
  const markerFillers = Object.values(FOUR_SKINS).filter((skin) => 'marker' in skin).length;

  const four = skinEmit(FOUR_SKINS);
  const distinct = skinEmit({
    default: { ...PROBE_DEFAULT_SKIN },
    zulu: { marker: { fancy: { image: 'marker.png', x: 1 } } },
  });
  const distinctNames = typeof distinct === 'string' ? new Map<string, string>() : namesOf(distinct);
  say(
    'PS56_TWO_SKINS_THAT_SHARE_NO_PLACEHOLDER_ARE_EMITTED_UNCHANGED',
    typeof distinct !== 'string' &&
      [...distinctNames.values()].every((name) => !name.includes('/')) &&
      distinctNames.get('default/marker/marker') === 'marker' &&
      distinctNames.get('zulu/marker/fancy') === 'fancy' &&
      sharedNames(distinct).length === 0,
    typeof distinct === 'string'
      ? `refused: ${distinct}`
      : `two skins fill slot "marker" under the placeholders [${[...distinctNames]
          .filter(([s]) => s.includes('/marker/'))
          .map(([s]) => s.split('/')[2])
          .join(', ')}] and the emitted names are [${[...distinctNames].filter(([s]) => s.includes('/marker/')).map(([, n]) => n).join(', ')}]`,
    'the rule is about a NAME that two attachments answer to, not about a rig having more than one skin — a ' +
      'multi-skin rig whose skins disagree about the placeholder was never ambiguous and must not be rewritten',
  );

  // --- the order the array is written in ------------------------------------
  const skinOrderOf = (skins: EmittedSkin[] | string): string[] =>
    typeof skins === 'string' ? [] : skins.map((s) => s.name);
  const measuredSkins = skinOrderOf(four);
  const declaredSkins = Object.keys(FOUR_SKINS);
  /**
   * What a re-sort of the skins array does to a reference that holds an INDEX
   * into it — `skins[readInt()]` for an attachment timeline, `skins[skinIndex]`
   * for a linked mesh. A row means the reference comes back pointing at another
   * skin; no rows means the order is a fixed point.
   */
  const repointedBySkinSort = (order: string[]): string[] => {
    const pinned = order.filter((n) => n === 'default');
    const sorted = [...pinned, ...order.filter((n) => n !== 'default').sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))];
    return order.map((name, i) => ({ name, becomes: sorted[i] })).filter((r) => r.becomes !== r.name).map((r) => `[${order.indexOf(r.name)}] "${r.name}" -> "${r.becomes}"`);
  };
  say(
    'PS59_THE_EMITTED_SKIN_ORDER_IS_WHAT_THE_EDITOR_RETURNED_AND_A_FIXED_POINT_OF_ITS_SORT',
    JSON.stringify(measuredSkins) === JSON.stringify(['default', 'alpha', 'mike', 'zulu']) &&
      repointedBySkinSort(measuredSkins).length === 0 &&
      JSON.stringify(declaredSkins) !== JSON.stringify(measuredSkins),
    `the rig declares [${declaredSkins.join(', ')}] and the emit writes [${measuredSkins.join(', ')}]; ` +
      `${repointedBySkinSort(measuredSkins).length} ordinal(s) would move under the editor's own re-sort`,
    'these are the four skin names the editor was measured on (#541): built `default, zulu, mike, alpha`, exported ' +
      '`default, alpha, mike, zulu`. The third clause stops the case being vacuous — a rig declared in the emitted ' +
      'order would pass it without the emitter doing anything',
  );
  say(
    'PS60_IN_DECLARATION_ORDER_THE_SAME_SORT_REPOINTS_AN_ORDINAL',
    repointedBySkinSort(declaredSkins).length > 0 && declaredSkins.length === measuredSkins.length,
    `keyed [${declaredSkins.join(', ')}] — which is what rigc emitted until #541 — the sort moves ` +
      `${repointedBySkinSort(declaredSkins).length} of ${declaredSkins.length} skin(s) off their index: ` +
      repointedBySkinSort(declaredSkins).join('; '),
    'the silent half over the same reader: a detector that fires on everything is no better than one that fires ' +
      'on nothing, and PS59 is this rig in the order it now ships. ⚠️ The count is read off the fixture rather ' +
      'than stated — this case named "three of the four" on the way in and the fixture says two, because `mike` ' +
      'sits at index 2 in both orders and only the ends swap',
  );

  const pinnedFirst = skinEmit({ default: { ...PROBE_BLOCK_ONLY_SKIN }, aardvark: markerSkin(1) });
  say(
    'PS61_DEFAULT_IS_PINNED_AND_NOT_SORTED',
    JSON.stringify(skinOrderOf(pinnedFirst)) === JSON.stringify(['default', 'aardvark']),
    `[default, aardvark] is emitted [${skinOrderOf(pinnedFirst).join(', ')}], where any comparator that sorted ` +
      'the whole array would put "aardvark" first',
    'the pinning is separable only by a name that sorts before "default" — `alpha` in #541\'s rig did exactly ' +
      'that, and came back second. `PS172` is the same fact off the stored round trips, on names a digit and a ' +
      'capital put below "default" rather than a letter',
  );

  // --- the ART behind a contested placeholder (issue #555) ------------------
  //
  // 🚨 The other half of #541's rig, and the half that made that rig unbuildable
  // whichever way #541 was fixed. The compiler's gather loop deduplicated a
  // slot's PLACEHOLDER list, and the call that measures a PNG and puts it in the
  // atlas stood behind that `continue` — so a placeholder two skins fill reached
  // the atlas with the FIRST skin's art and every later skin's file was never
  // opened. Every control above is green over it because #552's fixtures make
  // their four attachments differ in GEOMETRY rather than in art: until these
  // cases, nothing in this tree had ever pointed two skins at two files.

  interface ArtBuild {
    skins: EmittedSkin[];
    /** Every region the emitted atlas declares, by name, with the size it states. */
    regions: Array<{ name: string; size: string }>;
    gate: ReturnType<typeof validate> | null;
    refused: string | null;
  }

  /**
   * A probe rig whose two skins fill ONE placeholder, each from the file it
   * names — written to disk at the size it is given, so a measurement can tell
   * the two apart.
   *
   * ⚠️ Both fillers are NAMED skins (`base` and `zulu`). The first of them was
   * the default skin until issue #567, which refuses a placeholder the default
   * skin shares with a named one; moving that entry into a named skin is the
   * refusal's own remedy and changes nothing this helper measures — two skins,
   * two files, two regions, each attachment drawing its own.
   */
  const artRig = (a: string, b: string, aSize: [number, number], bSize: [number, number]): ProbeDirs => {
    const dirs = writeProbeRig({
      skins: {
        default: { ...PROBE_BLOCK_ONLY_SKIN },
        base: { marker: { marker: { image: a } } },
        zulu: { marker: { marker: { image: b } } },
      },
    });
    const plates: Array<[string, [number, number], RGBA]> = [
      [a, aSize, [200, 90, 60, 255]],
      [b, bSize, [60, 90, 200, 255]],
    ];
    for (const [rel, [w, h], colour] of plates) {
      mkdirSync(dirname(join(dirs.dir, rel)), { recursive: true });
      writeProbePng(join(dirs.dir, rel), w, h, colour);
    }
    return dirs;
  };

  /** Compile one of those rigs and read back the atlas, the skins and the gate. */
  const artBuild = (dirs: ProbeDirs): ArtBuild => {
    const motionPath = join(dirs.dir, 'probe.motion.json');
    writeFileSync(motionPath, `${JSON.stringify(STATIC_MOTION, null, 2)}\n`);
    const opts: Options = { rigPath: dirs.rigPath, motionPath, outDir: dirs.outDir, imagesDir: dirs.dir };
    try {
      const result = compile(opts);
      return {
        skins: (JSON.parse(result.skeletonText) as { skins: EmittedSkin[] }).skins,
        regions: parseAtlasText(result.atlasText).pages.flatMap((page) =>
          page.regions.map((r) => ({ name: r.name.trim(), size: `${r.width}x${r.height}` })),
        ),
        gate: validate({
          skeletonText: result.skeletonText,
          atlasText: result.atlasText,
          atlasDir: opts.outDir,
          declaredDurations: result.declaredDurations,
          modelText: modelDocument(result.model, result.skeletonText, result.atlasText),
          rig: result.rig,
          profile: 'spine',
        }),
        refused: null,
      };
    } catch (err) {
      return {
        skins: [],
        regions: [],
        gate: null,
        refused: err instanceof CompileError ? err.message : `NOT a CompileError: ${(err as Error).message}`,
      };
    }
  };

  /** `skin/placeholder -> the attachment slot "marker" holds for it`. */
  const markerAttachments = (build: ArtBuild): Map<string, EmittedSkin['attachments'][string][string]> =>
    new Map(
      build.skins.flatMap((skin) =>
        Object.entries(skin.attachments.marker ?? {}).map(
          ([placeholder, att]) => [`${skin.name}/${placeholder}`, att] as const,
        ),
      ),
    );

  const twoFiles = artBuild(artRig('art_a.png', 'art_b.png', [14, 9], [22, 11]));
  const twoFileRegions = new Map(twoFiles.regions.map((r) => [r.name, r.size]));
  const twoFileAtts = markerAttachments(twoFiles);
  const twoFileProbes: string[] = [];
  if (twoFiles.refused !== null) {
    twoFileProbes.push(`the rig was refused: ${twoFiles.refused}`);
  } else {
    // The atlas half: both files measured, each under its own region name.
    for (const [region, size] of [
      ['art_a', '14x9'],
      ['art_b', '22x11'],
    ] as const) {
      const held = twoFileRegions.get(region);
      if (held !== size) {
        twoFileProbes.push(
          `the emitted atlas holds region "${region}" as ${held ?? 'NO SUCH REGION'} and it has to hold it as ` +
            `${size}, the size of the PNG that skin's attachment names`,
        );
      }
    }
    // The skeleton half: each attachment draws the region it named, at the size
    // that was measured off ITS file rather than off the other skin's.
    //
    // ⚠️ The `name` column is `undefined` on both rows: the spec states no name,
    // so the emit writes none and the runtime names each attachment by its
    // placeholder (issue #796). It said `base/marker` and `zulu/marker` until
    // then — the composed names — and is kept as a column so that a name the
    // emit invented would be a row here rather than a field nothing reads.
    for (const [key, name, path, size] of [
      ['base/marker', undefined, 'art_a', '14x9'],
      ['zulu/marker', undefined, 'art_b', '22x11'],
    ] as const) {
      const att = twoFileAtts.get(key);
      const found =
        att === undefined
          ? 'no such attachment'
          : `name=${JSON.stringify(att.name ?? null)} path="${att.path}" ${att.width}x${att.height}`;
      if (att === undefined || att.name !== name || att.path !== path || `${att.width}x${att.height}` !== size) {
        twoFileProbes.push(
          `slot "marker" holds ${found} for ${key}, and it has to hold name=${JSON.stringify(name ?? null)} ` +
            `path="${path}" ${size}`,
        );
      }
    }
    if (twoFiles.gate === null || twoFiles.gate.failures.length > 0) {
      twoFileProbes.push(
        `the gate said ${twoFiles.gate?.failures.map((f) => `${f.assertion}: ${f.detail}`).join('; ') ?? 'nothing at all'}`,
      );
    } else if (!twoFiles.gate.passed.includes('A00_ROUNDTRIP_PARSE')) {
      twoFileProbes.push('A00_ROUNDTRIP_PARSE did not run, so nothing read the emitted skeleton back through the parser');
    }
  }
  const twoFilesHeld = twoFileProbes.length === 0;
  say(
    'PS63_EACH_SKIN_FILLING_ONE_PLACEHOLDER_BRINGS_ITS_OWN_ART_TO_THE_ATLAS',
    twoFilesHeld,
    probeDetail(
      twoFilesHeld,
      twoFileProbes,
      `two skins fill slot "marker" under the one placeholder "marker" from two files; the atlas holds ` +
        `[${twoFiles.regions.map((r) => `${r.name} ${r.size}`).join(', ')}] and the slot holds ` +
        `base/marker path="${twoFileAtts.get('base/marker')?.path}" ` +
        `${twoFileAtts.get('base/marker')?.width}x${twoFileAtts.get('base/marker')?.height} beside ` +
        `zulu/marker path="${twoFileAtts.get('zulu/marker')?.path}" ` +
        `${twoFileAtts.get('zulu/marker')?.width}x${twoFileAtts.get('zulu/marker')?.height}, with ` +
        `${twoFiles.gate?.passed.length} assertion(s) green including A00_ROUNDTRIP_PARSE`,
    ),
    'this rig could not be built at all before #555, and which of two wrong answers an author met depended only on ' +
      'whether they had written `width`/`height` by hand: without them the compile refused with `a region needs ' +
      'width and height — give them, or give an "image" and rigc will measure the PNG`, the sentence telling an ' +
      'author to give the image they gave; with them it built a skeleton A00 then refused with `Region not found ' +
      'in atlas`. Both sizes are read off the EMITTED attachments rather than off the spec, so the case cannot ' +
      'pass on a rig that stated them, and both are read off the atlas too, so it cannot pass on a skeleton whose ' +
      'numbers no page backs',
  );

  // The dedup that survives, and the one that was removed, stated together —
  // because "measure every attachment" and "one region per file" are the two
  // halves of one rule and a control that watched only the first would go green
  // on a compiler that atlased the same PNG four times under four names.
  const oneFile = artBuild(artRig('art_a.png', 'art_a.png', [14, 9], [14, 9]));
  const fourSkinsOneFile = artBuild(writeProbeRig({ skins: FOUR_SKINS }));
  const regionsNamed = (build: ArtBuild, name: string): number => build.regions.filter((r) => r.name === name).length;
  const perFileProbes: string[] = [];
  for (const [what, build, region, held] of [
    ['two skins naming one file', oneFile, 'art_a', 1],
    ['four skins naming one file', fourSkinsOneFile, 'marker', 1],
    ['two skins naming two files', twoFiles, 'art_a', 1],
    ['two skins naming two files', twoFiles, 'art_b', 1],
  ] as const) {
    if (build.refused !== null) perFileProbes.push(`${what} was refused: ${build.refused}`);
    else if (regionsNamed(build, region) !== held) {
      perFileProbes.push(
        `${what} put region "${region}" in the atlas ${regionsNamed(build, region)} time(s), and one file is one region`,
      );
    }
  }
  const oneFileAtts = markerAttachments(oneFile);
  if (
    oneFile.refused === null &&
    (oneFileAtts.get('base/marker')?.path !== 'art_a' || oneFileAtts.get('zulu/marker')?.path !== 'art_a')
  ) {
    perFileProbes.push(
      `two skins naming one file resolve to [${[...oneFileAtts].map(([k, a]) => `${k} path="${a.path}"`).join(', ')}] ` +
        'and both have to resolve to the one region that file made',
    );
  }
  const perFileHeld = perFileProbes.length === 0;
  say(
    'PS64_THE_ATLAS_HOLDS_ONE_REGION_PER_FILE_NOT_ONE_PER_PLACEHOLDER',
    perFileHeld,
    probeDetail(
      perFileHeld,
      perFileProbes,
      `four skins naming one file make ${regionsNamed(fourSkinsOneFile, 'marker')} region ("marker"), two skins ` +
        `naming one file make ${regionsNamed(oneFile, 'art_a')} and both resolve to it, and two skins naming two ` +
        `files make ${regionsNamed(twoFiles, 'art_a') + regionsNamed(twoFiles, 'art_b')} — the atlases are ` +
        `[${fourSkinsOneFile.regions.map((r) => r.name).join(', ')}] and [${twoFiles.regions.map((r) => r.name).join(', ')}]`,
    ),
    'the repair moves the measurement out from behind a `continue` that was deduplicating something else, and the ' +
      'hazard in doing that is the opposite defect: `addImage` refuses any repeat of a region name, so a compiler ' +
      'that simply called it per attachment would refuse `PS174`\'s four-skin rig — which is every existing skin ' +
      'fixture in this file — with `duplicate region name "marker"`. The dedup that had to stay is by FILE, and ' +
      'these are the two sides of it measured in one place',
  );

  // Two files, one basename. The region name IS the basename, so one of the two
  // must lose it — and losing it silently is the same defect wearing a different
  // hat: measured before the refusal existed, this rig gated GREEN with `zulu`
  // drawing `default`'s pixels.
  const sharedBasename = artBuild(artRig('a/patch.png', 'b/patch.png', [14, 9], [22, 11]));
  const apartBasename = artBuild(artRig('a/patch.png', 'b/patch_b.png', [14, 9], [22, 11]));
  const collisionProbes: string[] = [];
  if (sharedBasename.refused === null) {
    collisionProbes.push(
      `two files that would both be region "patch" compiled, and slot "marker" came back as ` +
        `[${[...markerAttachments(sharedBasename)].map(([k, a]) => `${k} path="${a.path}" ${a.width}x${a.height}`).join(', ')}]`,
    );
  } else {
    for (const phrase of [
      'skin "zulu" slot "marker" attachment "marker"',
      '"b/patch.png"',
      'region "patch"',
      'a/patch.png',
      'two different files',
    ]) {
      if (!sharedBasename.refused.includes(phrase)) {
        collisionProbes.push(`the refusal does not say ${JSON.stringify(phrase)}: ${sharedBasename.refused}`);
      }
    }
  }
  if (apartBasename.refused !== null) {
    collisionProbes.push(`the same two files with different basenames were ALSO refused: ${apartBasename.refused}`);
  } else if (regionsNamed(apartBasename, 'patch') !== 1 || regionsNamed(apartBasename, 'patch_b') !== 1) {
    collisionProbes.push(
      `the same two files with different basenames made [${apartBasename.regions.map((r) => r.name).join(', ')}], ` +
        'which is not one region each',
    );
  }
  const collisionHeld = collisionProbes.length === 0;
  say(
    'PS65_TWO_FILES_THAT_WOULD_BE_ONE_REGION_ARE_REFUSED_AND_BOTH_ARE_NAMED',
    collisionHeld,
    probeDetail(
      collisionHeld,
      collisionProbes,
      `"a/patch.png" and "b/patch.png" are refused with: ${sharedBasename.refused} — and the same pair spelled ` +
        `"a/patch.png" and "b/patch_b.png" compiles to [${apartBasename.regions.map((r) => r.name).join(', ')}]`,
    ),
    'a region is named by its PNG\'s basename, so two files in two directories can want one name and only one can ' +
      'have it. Before the refusal existed this rig GATED GREEN — 15 assertions, no failures — with the second ' +
      'skin drawing the first\'s pixels at the first\'s size, which is the loudest form of the silence this tool ' +
      'exists to convert into a named failure. The second half is what stops this being a rule against ' +
      'directories: one character apart, the same two files build',
  );

  // The message, held to the one thing it must never do.
  const noImageAtAll = writeProbeRig({ skins: { default: { ...PROBE_DEFAULT_SKIN, marker: { marker: { x: 3 } } } } });
  const noImageRefusal = refusal(noImageAtAll, STATIC_MOTION);
  const notOnDisk = writeProbeRig({ skins: { default: { ...PROBE_DEFAULT_SKIN, marker: { marker: { image: 'gone.png' } } } } });
  const notOnDiskRefusal = refusal(notOnDisk, STATIC_MOTION);
  const GAVE_NO_IMAGE = 'give an "image" and rigc will measure the PNG';
  const messageProbes: string[] = [];
  for (const [what, message, mustSay] of [
    ['an attachment that names no image and no size', noImageRefusal, ['a region needs width and height', GAVE_NO_IMAGE]],
    ['an attachment whose image is not on disk', notOnDiskRefusal, ['"gone.png"', 'is not on disk at']],
    ['an attachment whose image cannot hold its region name', sharedBasename.refused, ['b/patch.png', 'a/patch.png']],
  ] as Array<[string, string | null, string[]]>) {
    if (message === null) {
      messageProbes.push(`${what} was not refused at all`);
      continue;
    }
    for (const phrase of mustSay) {
      if (!message.includes(phrase)) messageProbes.push(`${what} was refused without saying ${JSON.stringify(phrase)}: ${message}`);
    }
    // The negative: the remedy sentence may only be printed to an author who has
    // NOT given an image. It is the first row's own text, so the row above is
    // what stops this from being satisfied by deleting the sentence.
    if (mustSay.includes(GAVE_NO_IMAGE)) continue;
    if (message.includes(GAVE_NO_IMAGE)) {
      messageProbes.push(`${what} was told to give an image it had already given: ${message}`);
    }
  }
  const messageHeld = messageProbes.length === 0;
  say(
    'PS66_ONLY_AN_ATTACHMENT_THAT_GAVE_NO_IMAGE_IS_TOLD_TO_GIVE_ONE',
    messageHeld,
    probeDetail(
      messageHeld,
      messageProbes,
      `the three refusals an author can reach for art that will not be in the atlas are: "${noImageRefusal}", ` +
        `"${notOnDiskRefusal}", and the two-files-one-region refusal above — and of those only the first, which ` +
        'is the one whose attachment named no image, carries the sentence asking for one',
    ),
    'this is the defect #555 was filed on, stated as a rule rather than as one case: the compiler dropped a value ' +
      'the spec had written and then refused the spec for not writing it. The two-sided shape is the whole point — ' +
      'deleting the remedy sentence would satisfy a one-sided check and make the message worse for the author it ' +
      'was written for, so the first row requires it exactly where it is true. ⚠️ A fourth refusal exists and no ' +
      'rig can reach it: an attachment whose image was never atlased at all, which after #555 means rigc skipped a ' +
      'measurement rather than the spec omitting one. It says so in those words, and the only thing that produces ' +
      'it is planting the defect back',
  );

  return { skinEmit, markerSkin, skinOrderOf, FOUR_SKINS, markerFillers };
}
