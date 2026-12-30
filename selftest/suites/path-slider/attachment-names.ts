import { type ProbeDirs } from '../../support/probe-refusal.ts';
import { writeProbeRig, writeOverlayProbePng } from '../../support/probe-rig.ts';
import { join } from 'node:path';
import { writeFileSync } from 'node:fs';
import { compile, CompileError } from '../../../src/compile.ts';
import { probeDetail } from '../../support/report.ts';
import { PROBE_BLOCK_ONLY_SKIN } from '../../support/timeline-pose-probes.ts';
import { validate } from '../../support/supplier-journal.ts';
import { STATIC_MOTION } from '../../support/static-motion.ts';
import { type Options } from '../../support/legacy-fixtures.ts';
import { modelDocument } from '../../../src/model.ts';
import { loadedAttachments } from '../../support/skeleton-probes.ts';
import { writeSeriesProbe, seriesFrame, SERIES_COUNT } from '../../support/series-probe.ts';
import type { createContext } from './context.ts';
import type { runSkins } from './skins.ts';
import type { runDefaultSkin } from './default-skin.ts';

export interface NamedBuild {
  skeletonText: string;
  atlasText: string;
  gate: ReturnType<typeof validate> | null;
  refused: string | null;
}

export function runNames(
  { say }: ReturnType<typeof createContext>,
  { FOUR_SKINS, markerFillers, skinEmit }: ReturnType<typeof runSkins>,
  { buildSkinTexts, threeSkinDirs, markerOf }: ReturnType<typeof runDefaultSkin>,
) {
  // --- PS173–PS178: an attachment's `name` is the spec's, never composed (#796) ---
  //
  // 🚨 **Measured on the branch point, through spine-core 4.3.13.** A rig spec
  // had no field for an attachment's own name, so a transcribed `name` was
  // respelled as `path` and the runtime answered to the placeholder instead; and
  // a placeholder several skins fill was renamed `<skin>/<placeholder>` in every
  // skin, which is a value the file never stated. Both were `slot.attachment.name`
  // moving under a green gate — the pose oracle saw it on two production rigs and
  // nothing in this tree did. The field now exists on every attachment type the
  // parser reads it for, `compile` writes it exactly when it is stated, and the
  // composition is gone.
  //
  // ⚠️ The premise the composition was built on is the third case here, measured
  // rather than argued: a linked mesh resolves its source by skin, slot and KEY
  // (`SkeletonJson.js:433`), so two skins' same-named meshes are never ambiguous
  // to the runtime.
  /** Compile a probe and gate it — or the message the compiler refused it with. */
  const namedBuild = (dirs: ProbeDirs, motionPath?: string): NamedBuild => {
    const motion = motionPath ?? join(dirs.dir, 'probe.motion.json');
    if (motionPath === undefined) writeFileSync(motion, `${JSON.stringify(STATIC_MOTION, null, 2)}\n`);
    const opts: Options = { rigPath: dirs.rigPath, motionPath: motion, outDir: dirs.outDir, imagesDir: dirs.dir };
    try {
      const built = compile(opts);
      return {
        skeletonText: built.skeletonText,
        atlasText: built.atlasText,
        gate: validate({
          skeletonText: built.skeletonText,
          atlasText: built.atlasText,
          atlasDir: opts.outDir,
          declaredDurations: built.declaredDurations,
          modelText: modelDocument(built.model, built.skeletonText, built.atlasText),
          rig: built.rig,
          profile: 'spine',
        }),
        refused: null,
      };
    } catch (err) {
      return {
        skeletonText: '',
        atlasText: '',
        gate: null,
        refused: err instanceof CompileError ? err.message : `NOT a CompileError: ${(err as Error).message}`,
      };
    }
  };
  /** `skin/slot/placeholder -> the emitted entry`, off the file as written. */
  const emittedEntries = (text: string): Map<string, Record<string, unknown>> => {
    const out = new Map<string, Record<string, unknown>>();
    if (text === '') return out;
    const file = JSON.parse(text) as { skins: Array<{ name: string; attachments: Record<string, Record<string, Record<string, unknown>>> }> };
    for (const skin of file.skins) {
      for (const [slot, table] of Object.entries(skin.attachments)) {
        for (const [placeholder, att] of Object.entries(table)) out.set(`${skin.name}/${slot}/${placeholder}`, att);
      }
    }
    return out;
  };
  /** A build's own refusal or red gate, as probe rows — every case below starts from a green build. */
  const buildRows = (build: NamedBuild, what: string): string[] => [
    ...(build.refused === null ? [] : [`${what} was refused: ${build.refused}`]),
    ...(build.gate === null ? [] : build.gate.failures.map((f) => `${what}: ${f.assertion}: ${f.detail}`)),
  ];
  const namedQuad = (image: string, x: number, extra: Record<string, unknown> = {}): Record<string, unknown> => ({
    type: 'mesh',
    image,
    uvs: [0, 0, 1, 0, 1, 1, 0, 1],
    triangles: [0, 1, 2, 0, 2, 3],
    vertices: [x, 0, x + 6, 0, x + 6, 6, x, 6],
    hull: 4,
    ...extra,
  });

  // -- PS173: a stated name, on every type that carries one -----------------
  /** What each entry of skin `dress` states as its name — the fixture's own table, read by the case. */
  const STATED_NAMES: Record<string, string> = {
    block: 'block-art',
    marker: 'badge',
    echo: 'echo-link',
    hull: 'hit-box',
    mask: 'window',
    rail: 'track',
  };
  const namedDirs = writeProbeRig({
    slots: Object.keys(STATED_NAMES).map((slot) => ({ name: slot, bone: 'block', attachment: slot })),
    skins: {
      default: {},
      dress: {
        // A region whose image is NOT named after its name: `path` is derived
        // from the image as always, so it is written.
        block: { block: { name: STATED_NAMES.block, image: 'block.png' } },
        // A mesh whose image IS named after its name: `path` defaults to the
        // name, so none is written and the region is still found.
        marker: { marker: namedQuad('badge.png', 0, { name: STATED_NAMES.marker }) },
        echo: { echo: { type: 'linkedmesh', name: STATED_NAMES.echo, image: 'marker.png', source: 'marker', slot: 'marker', skin: 'dress' } },
        hull: { hull: { type: 'boundingbox', name: STATED_NAMES.hull, vertexCount: 3, vertices: [0, 0, 8, 0, 8, 8] } },
        mask: { mask: { type: 'clipping', name: STATED_NAMES.mask, vertexCount: 3, vertices: [0, 0, 20, 0, 0, 20] } },
        rail: { rail: { type: 'path', name: STATED_NAMES.rail, vertexCount: 6, vertices: [0, 0, 4, 0, 8, 0, 12, 4, 16, 4, 20, 4] } },
      },
    },
  });
  writeOverlayProbePng(join(namedDirs.dir, 'badge.png'), 6, 6, [60, 160, 90, 255]);
  const statedRig = namedBuild(namedDirs);
  const namedEntries = emittedEntries(statedRig.skeletonText);
  const namedLoaded = statedRig.refused === null ? loadedAttachments(statedRig.skeletonText, statedRig.atlasText) : 'not built';
  const namedProbes = [
    ...buildRows(statedRig, 'the six-type rig'),
    ...(typeof namedLoaded === 'string' ? [`the runtime did not load it: ${namedLoaded}`] : []),
    ...Object.entries(STATED_NAMES).flatMap(([slot, name]) => {
      const at = `dress/${slot}/${slot}`;
      const entry = namedEntries.get(at);
      const loaded = typeof namedLoaded === 'string' ? undefined : namedLoaded.get(at);
      return [
        ...(entry === undefined ? [`${at} was not emitted`] : []),
        ...(entry !== undefined && entry.name !== name ? [`${at} is emitted with name ${JSON.stringify(entry.name ?? null)}, and the spec states ${JSON.stringify(name)}`] : []),
        ...(entry !== undefined && Object.keys(entry)[0] !== 'name' ? [`${at} writes its keys [${Object.keys(entry).join(', ')}], and \`name\` is the first key the editor writes`] : []),
        ...(loaded !== undefined && loaded.name !== name ? [`${at} loads named ${JSON.stringify(loaded.name)}, and the spec states ${JSON.stringify(name)}`] : []),
      ];
    }),
    ...(namedEntries.get('dress/block/block')?.path === 'block' ? [] : [`the region's image is "block.png" under name "${STATED_NAMES.block}", so its \`path\` is "block" — it was emitted ${JSON.stringify(namedEntries.get('dress/block/block')?.path ?? null)}`]),
    ...(namedEntries.get('dress/marker/marker')?.path === undefined ? [] : [`the mesh's image is named after its name, so no \`path\` is owed — it was emitted ${JSON.stringify(namedEntries.get('dress/marker/marker')?.path)}`]),
    ...(typeof namedLoaded === 'string' || namedLoaded.get('dress/marker/marker')?.region === STATED_NAMES.marker
      ? []
      : [`the mesh resolves region ${JSON.stringify(namedLoaded.get('dress/marker/marker')?.region ?? null)}, and a stated name with no \`path\` resolves the region the name spells`]),
    ...(typeof namedLoaded === 'string' || namedLoaded.get('dress/echo/echo')?.source === 'dress/marker/marker'
      ? []
      : [`the link binds ${JSON.stringify(namedLoaded.get('dress/echo/echo')?.source ?? null)}, and it names skin "dress" slot "marker" key "marker"`]),
  ];
  const namedHeld = namedProbes.length === 0;
  say(
    'PS173_A_STATED_NAME_IS_EMITTED_VERBATIM_FIRST_ON_EVERY_TYPE_AND_IS_THE_NAME_THE_RUNTIME_GIVES',
    namedHeld,
    probeDetail(
      namedHeld,
      namedProbes,
      `${Object.keys(STATED_NAMES).length} attachments — region, mesh, linked mesh, bounding box, clipping, path — ` +
        `each state a name and each loads under it: [${Object.values(STATED_NAMES).join(', ')}]; the region derives ` +
        '`path` "block" from its image, the mesh writes none and resolves region "badge", the link binds its own ' +
        `skin's mesh, and ${statedRig.gate?.passed.length ?? 0} assertion(s) are green`,
      (count) => `${count} thing(s) the stated names did not survive:`,
    ),
    '`name` is the one field of an attachment every branch of `readAttachment` reads, so it is stated on all six ' +
      'types the compiler emits rather than on the two that draw. The region/mesh pair is the half that matters to ' +
      'the art: `path` defaults to the NAME, so an image named after the name owes no `path` and one named ' +
      'otherwise owes one — the same rule `attachmentPath` applied against the placeholder before there was a name',
  );

  // -- PS174: several skins, one placeholder, no name -----------------------
  const fourBuild = namedBuild(writeProbeRig({ skins: FOUR_SKINS }));
  const fourEntries = emittedEntries(fourBuild.skeletonText);
  const fourLoaded = fourBuild.refused === null ? loadedAttachments(fourBuild.skeletonText, fourBuild.atlasText) : 'not built';
  const fourMarkers = [...fourEntries].filter(([at]) => at.endsWith('/marker/marker'));
  const fourXs = typeof fourLoaded === 'string' ? [] : fourMarkers.map(([at]) => fourLoaded.get(at)?.x ?? null);
  const fourProbes = [
    ...buildRows(fourBuild, 'the four-skin rig'),
    ...(typeof fourLoaded === 'string' ? [`the runtime did not load it: ${fourLoaded}`] : []),
    ...(fourMarkers.length === markerFillers ? [] : [`${fourMarkers.length} entr(ies) fill "marker" and the fixture has ${markerFillers} filler(s)`]),
    ...[...fourEntries].filter(([, att]) => 'name' in att).map(([at, att]) => `${at} is emitted with name ${JSON.stringify(att.name)}, which no spec stated`),
    ...(typeof fourLoaded === 'string'
      ? []
      : fourMarkers.filter(([at]) => fourLoaded.get(at)?.name !== 'marker').map(([at]) => `${at} loads named ${JSON.stringify(fourLoaded.get(at)?.name ?? null)}, not by its placeholder`)),
    ...(new Set(fourXs).size === fourMarkers.length ? [] : [`the ${fourMarkers.length} fillers load at x [${fourXs.join(', ')}], so they are not ${fourMarkers.length} attachments`]),
  ];
  const fourHeld = fourProbes.length === 0;
  say(
    'PS174_SEVERAL_SKINS_FILLING_ONE_PLACEHOLDER_WITH_NO_NAME_ARE_EMITTED_WITH_NONE_AND_ALL_ANSWER_TO_IT',
    fourHeld,
    probeDetail(
      fourHeld,
      fourProbes,
      `${fourMarkers.length} skin(s) fill slot "marker" under one placeholder, no entry anywhere carries a \`name\`, ` +
        `each loads named "marker", and they are ${new Set(fourXs).size} distinct attachments (x ${fourXs.join(', ')})`,
      (count) => `${count} thing(s) the emit invented or lost:`,
    ),
    'the #796 reading: an editor export states no `name` on a placeholder two named skins fill, the runtime names ' +
      'every one of them by the placeholder, and the rebuild used to rename them `<skin>/<placeholder>` — a value ' +
      'the file never stated, which `slot.attachment.name` shows a consumer. The last clause is what keeps "no ' +
      'name" from meaning "one attachment": the three still load as three',
  );

  // -- PS175: a linked mesh finds its source by skin, slot and key ----------
  const linkDirs = writeProbeRig({
    slots: [
      { name: 'block', bone: 'block', attachment: 'block' },
      { name: 'marker', bone: 'block', attachment: 'marker' },
      { name: 'echo', bone: 'block', attachment: 'echo' },
    ],
    skins: {
      default: { ...PROBE_BLOCK_ONLY_SKIN },
      base: {
        marker: { marker: namedQuad('marker.png', 0) },
        echo: { echo: { type: 'linkedmesh', image: 'marker.png', source: 'marker', slot: 'marker', skin: 'base' } },
      },
      alt: {
        marker: { marker: namedQuad('marker.png', 20) },
        echo: { echo: { type: 'linkedmesh', image: 'marker.png', source: 'marker', slot: 'marker', skin: 'alt' } },
      },
    },
  });
  const linkBuild = namedBuild(linkDirs);
  const linkLoaded = linkBuild.refused === null ? loadedAttachments(linkBuild.skeletonText, linkBuild.atlasText) : 'not built';
  // The same rig with one source given a NAME of its own and the link pointed at
  // that name: refused by the compiler, because the runtime would not find it.
  const byNameDirs = writeProbeRig({
    slots: [
      { name: 'block', bone: 'block', attachment: 'block' },
      { name: 'marker', bone: 'block', attachment: 'marker' },
      { name: 'echo', bone: 'block', attachment: 'echo' },
    ],
    skins: {
      default: { ...PROBE_BLOCK_ONLY_SKIN },
      alt: {
        marker: { marker: namedQuad('marker.png', 20, { name: 'alt-marker', path: 'marker' }) },
        echo: { echo: { type: 'linkedmesh', image: 'marker.png', source: 'alt-marker', slot: 'marker', skin: 'alt' } },
      },
    },
  });
  const byName = namedBuild(byNameDirs);
  const linkProbes = [
    ...buildRows(linkBuild, 'the two-skin link rig'),
    ...(typeof linkLoaded === 'string' ? [`the runtime did not load it: ${linkLoaded}`] : []),
    ...(typeof linkLoaded === 'string'
      ? []
      : (['base', 'alt'] as const).flatMap((skin) => {
          const link = linkLoaded.get(`${skin}/echo/echo`);
          const own = linkLoaded.get(`${skin}/marker/marker`);
          return [
            ...(link?.source === `${skin}/marker/marker` ? [] : [`skin "${skin}"'s link binds ${JSON.stringify(link?.source ?? null)}, not its own skin's "marker"`]),
            ...(own?.name === 'marker' ? [] : [`skin "${skin}"'s mesh loads named ${JSON.stringify(own?.name ?? null)}`]),
          ];
        })),
    ...(typeof linkLoaded !== 'string' && linkLoaded.get('base/marker/marker')?.vertices === linkLoaded.get('alt/marker/marker')?.vertices
      ? ['the two skins\' meshes load with the same vertices, so this rig cannot tell which one a link bound']
      : []),
    ...(byName.refused !== null && byName.refused.includes('"source" is "alt-marker"') && byName.refused.includes("not by the attachment's `name`")
      ? []
      : [`a link whose \`source\` spells its source's stated name was not refused by name: ${byName.refused ?? 'it compiled'}`]),
  ];
  const linkHeld = linkProbes.length === 0;
  say(
    'PS175_A_LINKED_MESH_BINDS_ITS_OWN_SKINS_SOURCE_BY_KEY_WHEN_TWO_SKINS_SHARE_THE_NAME',
    linkHeld,
    probeDetail(
      linkHeld,
      linkProbes,
      'skins "base" and "alt" each fill "marker" with a mesh of its own and no `name` — both load named "marker" — ' +
        'and each skin\'s link binds its own skin\'s mesh; a link pointed at a source\'s stated name instead of its ' +
        'key is refused with the key rule quoted',
      (count) => `${count} thing(s) the key-resolution reading did not survive:`,
    ),
    '#541 composed `<skin>/<placeholder>` on the reading that "a linked mesh resolves its parent by name", so two ' +
      'same-named meshes would be ambiguous to it. The runtime says otherwise: `skin.getAttachment(slotIndex, ' +
      'source)` (`SkeletonJson.js:433`) looks the source up by skin, slot and KEY, and a name plays no part — which ' +
      'is also why the compiler refuses a `source` that spells one',
  );

  // -- PS176: #567's remedy builds green as stated --------------------------
  const remedy = buildSkinTexts(threeSkinDirs(false));
  const namedDefaultDirs = writeProbeRig({
    skins: {
      default: { ...PROBE_BLOCK_ONLY_SKIN, marker: { marker: { image: 'marker.png', name: 'default-marker', path: 'marker' } } },
      zulu: { marker: { marker: { image: 'marker.png', x: 1 } } },
    },
  });
  const namedDefault = namedBuild(namedDefaultDirs);
  const remedyProbes = [
    ...(remedy.refused === null ? [] : [`the three fillers in named skins were refused: ${remedy.refused}`]),
    ...(remedy.gate === null ? [] : remedy.gate.failures.map((f) => `the remedy: ${f.assertion}: ${f.detail}`)),
    ...([['base', 'art_a'], ['zulu', 'art_b'], ['mike', 'art_c']] as const).flatMap(([skin, path]) => {
      const att = markerOf(remedy, skin);
      return att?.name === undefined && att?.path === path
        ? []
        : [`skin "${skin}" holds name=${JSON.stringify(att?.name ?? null)} path=${JSON.stringify(att?.path ?? null)}, and it has to hold no name over path "${path}"`];
    }),
    ...(markerOf(remedy, 'default') === undefined ? [] : ['the default skin holds an attachment under "marker"']),
    ...(namedDefault.refused !== null && namedDefault.refused.includes('filled by the "default" skin AND by skin "zulu"')
      ? []
      : [`a default-skin entry that STATES a name still shares the placeholder, and it was not refused: ${namedDefault.refused ?? 'it compiled'}`]),
  ];
  const remedyHeld = remedyProbes.length === 0;
  say(
    'PS176_THE_DEFAULT_CONTESTS_REMEDY_BUILDS_GREEN_WITH_NO_NAME_AND_A_STATED_NAME_DOES_NOT_LIFT_THE_REFUSAL',
    remedyHeld,
    probeDetail(
      remedyHeld,
      remedyProbes,
      `three named skins fill "marker" with no \`name\` over paths [${['base', 'zulu', 'mike'].map((skin) => markerOf(remedy, skin)?.path).join(', ')}] ` +
        `and ${remedy.gate?.passed.length ?? 0} assertion(s) are green; the default skin sharing the placeholder is ` +
        'still refused when its entry states a name',
      (count) => `${count} thing(s) the remedy or the refusal did not do:`,
    ),
    'a refusal whose remedy does not build is a dead end, so PS70 and this are one pair — and the second clause is ' +
      'the half #796 had to keep: round trip 7 measured a NAMED default-skin entry re-keyed by the editor, so the ' +
      'field that now lets a spec state a name must not become a way past the one shape the editor cannot hold',
  );

  // -- PS177: a name that is not a string -----------------------------------
  const numericName = skinEmit({ default: { ...PROBE_BLOCK_ONLY_SKIN }, dress: { marker: { marker: { image: 'marker.png', name: 7 } } } });
  const stringName = skinEmit({ default: { ...PROBE_BLOCK_ONLY_SKIN }, dress: { marker: { marker: { image: 'marker.png', name: '7' } } } });
  const stringNamed = typeof stringName === 'string' ? undefined : stringName.find((skin) => skin.name === 'dress')?.attachments.marker?.marker;
  say(
    'PS177_A_NAME_THAT_IS_NOT_A_STRING_IS_REFUSED_BY_THE_FIELD_AND_THE_VALUE',
    typeof numericName === 'string' &&
      // Since issue #890 the type walk names it, before the attachment reader reads it.
      numericName.includes('skin "dress" slot "marker" attachment "marker" name is a number 7; a string is required') &&
      stringNamed?.name === '7' &&
      stringNamed.path === 'marker',
    typeof numericName !== 'string'
      ? 'a numeric `name` compiled'
      : `refused with: ${numericName}; the same entry naming "7" ${stringNamed === undefined ? `was ALSO refused: ${String(stringName)}` : `emits name ${JSON.stringify(stringNamed.name)} path ${JSON.stringify(stringNamed.path ?? null)}`}`,
    'the field is written verbatim, so its type is the one thing the compiler has to hold: the parser would take a ' +
      'number as the name and then as the region `path` defaults to, and the miss would surface as a region nobody ' +
      'spelled. The string twin is the control — the same value quoted builds, and derives `path` from its image',
  );

  // -- PS178: a sequence with no `path` steps its stated name ---------------
  const namedSeries = writeSeriesProbe({ path: undefined, name: 'glint_' });
  const seriesBuild = namedBuild(namedSeries.dirs, namedSeries.motionPath);
  const seriesEntry = emittedEntries(seriesBuild.skeletonText).get('default/glint/glint');
  const seriesLoaded = seriesBuild.refused === null ? loadedAttachments(seriesBuild.skeletonText, seriesBuild.atlasText) : 'not built';
  const bareSeries = writeSeriesProbe({ path: undefined });
  const bareBuild = namedBuild(bareSeries.dirs, bareSeries.motionPath);
  const seriesProbes = [
    ...buildRows(seriesBuild, 'the named series'),
    ...(seriesEntry?.name === 'glint_' && seriesEntry.path === undefined
      ? []
      : [`the series is emitted name=${JSON.stringify(seriesEntry?.name ?? null)} path=${JSON.stringify(seriesEntry?.path ?? null)}`]),
    ...(typeof seriesLoaded !== 'string' && seriesLoaded.get('default/glint/glint')?.region === seriesFrame(0)
      ? []
      : [`frame 0 resolves ${JSON.stringify(typeof seriesLoaded === 'string' ? seriesLoaded : seriesLoaded.get('default/glint/glint')?.region ?? null)}, not "${seriesFrame(0)}"`]),
    ...(bareBuild.refused !== null && bareBuild.refused.includes('"glint0001"')
      ? []
      : [`the same series with neither \`path\` nor \`name\` steps the placeholder and must miss "glint0001": ${bareBuild.refused ?? 'it compiled'}`]),
  ];
  const seriesHeld = seriesProbes.length === 0;
  say(
    'PS178_A_SEQUENCE_WITH_NO_PATH_STEPS_ITS_STATED_NAME_AND_NOT_ITS_PLACEHOLDER',
    seriesHeld,
    probeDetail(
      seriesHeld,
      seriesProbes,
      `a ${SERIES_COUNT}-frame series stating name "glint_" and no \`path\` builds green and loads frame 0 as ` +
        `"${seriesFrame(0)}"; the same series stating neither steps "glint" and is refused naming "glint0001"`,
      (count) => `${count} thing(s) the series stem did not follow:`,
    ),
    'the frames are `path + number`, and `path` defaults to the NAME — so a stated name is the stem wherever no ' +
      '`path` is, and a compiler that still read the placeholder there would go looking for frames the atlas does ' +
      'not have. The bare twin is what shows the stem moved rather than happening to agree',
  );

  return { namedBuild, buildRows, namedQuad, emittedEntries };
}
