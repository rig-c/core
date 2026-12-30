import { mkdirSync, writeFileSync, readFileSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { floorProbes } from '../../support/floor-probes.ts';
import { harnessTemp } from '../../support/harness-temp.ts';
import { differingJsonPaths } from '../../support/ingest-json.ts';
import { type IngestCandidate } from '../../support/ingest-probe.ts';
import { packageVersion } from '../../support/package-version.ts';
import { writeProbePng } from '../../support/probe-rig.ts';
import { probeDetail } from '../../support/report.ts';
import { PATH_LENGTH_OPEN_VERTICES, PATH_RIDE_CONSTRAINT } from '../../support/rig-fixture-variants.ts';
import { type LoadedAttachment, loadedAttachments } from '../../support/skeleton-probes.ts';
import { STATIC_MOTION } from '../../support/static-motion.ts';
import { compile } from '../../../src/compile.ts';
import { skeletonDataFromText } from '../../../src/deformmeasure.ts';
import { type IngestFinding, ingest } from '../../../src/ingest.ts';
import { type Say, ingestRoundTrip } from './round-trip.ts';
import type { RoundTrips } from './round-trip-cases.ts';
import type { CorpusRebuilds } from './corpus-rebuilds.ts';

export function runAttachmentNames(say: Say, { trips }: RoundTrips, { corpus }: CorpusRebuilds): void {
  // --- IG86–IG89: an attachment's `name` is carried, not lost (issue #796) -----
  //
  // 🚨 **Measured on the branch point, on forged exports and on two production
  // rigs.** The rig spec had no field for an attachment's own name, so `ingest`
  // dropped every one: a stated name on a placeholder one skin fills was kept
  // only as `path` (#742) and the runtime answered to the placeholder, and a
  // contested placeholder was renamed `<skin>/<placeholder>` by the compiler
  // (#541) whatever the source said — both reported as `ATTACHMENT_NAME`, a
  // loss by construction. The field exists now, `ingest` carries it verbatim,
  // and the code is gone with the loss it named.
  //
  // 🌱 The plant is DATA: every `name` deleted out of the decompiled spec before
  // the rebuild, which is the branch point's spec reproduced inside the run.
  {
    const nameDir = mkdtempSync(join(harnessTemp(), 'rigc-attachment-name-'));
    writeProbePng(join(nameDir, 'block.png'), 12, 8, [40, 60, 90, 255]);
    writeProbePng(join(nameDir, 'panel.png'), 10, 10, [90, 40, 60, 255]);
    writeProbePng(join(nameDir, 'plate.png'), 10, 10, [30, 120, 40, 255]);
    writeProbePng(join(nameDir, 'echo.png'), 6, 6, [180, 70, 50, 255]);

    const quad = (image: string, x: number): Record<string, unknown> => ({
      type: 'mesh',
      image,
      uvs: [0, 0, 1, 0, 1, 1, 0, 1],
      triangles: [0, 1, 2, 0, 2, 3],
      vertices: [x, 0, x + 10, 0, x + 10, 10, x, 10],
      hull: 4,
    });
    /** Write one rig spec and its static motion into this block's art directory, as a round-trip candidate. */
    const candidateOf = (name: string, slots: Array<Record<string, unknown>>, skins: Record<string, unknown>): IngestCandidate => {
      const rigPath = join(nameDir, `${name}.rig.json`);
      const motionPath = join(nameDir, `${name}.motion.json`);
      writeFileSync(
        rigPath,
        `${JSON.stringify(
          {
            spec: 'rigc-rig/1',
            name,
            skeleton: { width: 64, height: 64 },
            bones: [{ name: 'root' }, { name: 'pin', parent: 'root', length: 12 }],
            slots,
            skins,
          },
          null,
          2,
        )}\n`,
      );
      writeFileSync(motionPath, `${JSON.stringify({ ...STATIC_MOTION, archetype: name, cut: name }, null, 2)}\n`);
      return { name, rigPath, motionPath, imagesDir: nameDir, home: nameDir };
    };
    /** Compile a candidate on its own, for a forge to start from. */
    const emitOf = (candidate: IngestCandidate): { skeletonText: string; atlasText: string } => {
      const outDir = join(nameDir, `${candidate.name}-emit`);
      mkdirSync(outDir, { recursive: true });
      const built = compile({ rigPath: candidate.rigPath, motionPath: candidate.motionPath, outDir, imagesDir: nameDir });
      return { skeletonText: built.skeletonText, atlasText: built.atlasText };
    };

    type SkinFile = { skins: Array<{ name: string; attachments: Record<string, Record<string, Record<string, unknown>>> }> };
    /**
     * An emitted skeleton rewritten into the shape an editor export has: every
     * entry `nameFor` answers for STATES that name — as its first key, where the
     * editor writes it — and no `path`, with the pack re-keyed to the region the
     * name now resolves (`path = getValue(map, "path", name)`), so the forged
     * pair is one the runtime loads. Nothing is invented about the art: the
     * region each entry resolved before the rewrite is read off the file by the
     * parser's own `path ?? name ?? placeholder`, and it is that line of the pack
     * that is renamed.
     */
    const forgeNames = (
      source: { skeletonText: string; atlasText: string },
      nameFor: (skin: string, placeholder: string) => string | undefined,
    ): { skeletonText: string; atlasText: string; forged: number } => {
      const file = JSON.parse(source.skeletonText) as SkinFile;
      let atlasText = source.atlasText;
      let forged = 0;
      for (const skin of file.skins) {
        for (const perSlot of Object.values(skin.attachments)) {
          for (const [placeholder, att] of Object.entries(perSlot)) {
            const name = nameFor(skin.name, placeholder);
            if (name === undefined) continue;
            forged++;
            const kind = att.type === undefined ? 'region' : String(att.type);
            const drawn = kind === 'region' || kind === 'mesh' || kind === 'linkedmesh';
            const was = typeof att.path === 'string' ? att.path : typeof att.name === 'string' ? att.name : placeholder;
            const { path: _path, name: _name, ...rest } = att;
            perSlot[placeholder] = drawn ? { name, ...rest } : { name, ...att };
            if (drawn && was !== name) atlasText = atlasText.replace(new RegExp(`^${was}$`, 'm'), name);
          }
        }
      }
      return { skeletonText: `${JSON.stringify(file, null, 2)}\n`, atlasText, forged };
    };
    /** Every `name` the decompiled spec states, deleted — the branch point's spec, as data. */
    const dropNames = (rig: Record<string, unknown>): number => {
      let removed = 0;
      for (const skin of Object.values((rig.skins ?? {}) as Record<string, Record<string, unknown>>)) {
        const table = (skin.attachments ?? skin) as Record<string, Record<string, Record<string, unknown>>>;
        for (const perSlot of Object.values(table)) {
          if (typeof perSlot !== 'object' || perSlot === null) continue;
          for (const att of Object.values(perSlot)) {
            if (typeof att !== 'object' || att === null || att.name === undefined) continue;
            delete att.name;
            removed++;
          }
        }
      }
      return removed;
    };
    /** `ingest --art none` of a forged file, then the rebuild against its own pack, with an optional plant. */
    const rebuild = (
      label: string,
      forged: { skeletonText: string; atlasText: string },
      plant?: (rig: Record<string, unknown>) => number,
    ): { findings: IngestFinding[]; rig: Record<string, unknown>; skeletonText: string; atlasText: string; refusal: string | null; planted: number } => {
      const got = ingest(JSON.parse(forged.skeletonText), { name: label, art: 'none', source: 'skeleton.json', version: '0' });
      const rig = got.rig as unknown as Record<string, unknown>;
      const planted = plant === undefined ? 0 : plant(rig);
      const specDir = join(nameDir, `${label}-${plant === undefined ? 'kept' : 'plant'}`);
      mkdirSync(join(specDir, 'out'), { recursive: true });
      writeFileSync(join(specDir, 'in.atlas'), forged.atlasText);
      writeFileSync(join(specDir, 'rig.json'), `${JSON.stringify(rig, null, 2)}\n`);
      writeFileSync(join(specDir, 'motion.json'), `${JSON.stringify(got.motion, null, 2)}\n`);
      try {
        const built = compile({
          rigPath: join(specDir, 'rig.json'),
          motionPath: join(specDir, 'motion.json'),
          outDir: join(specDir, 'out'),
          atlasInPath: join(specDir, 'in.atlas'),
        });
        return { findings: got.findings, rig, skeletonText: built.skeletonText, atlasText: built.atlasText, refusal: null, planted };
      } catch (err) {
        return { findings: got.findings, rig, skeletonText: '', atlasText: '', refusal: (err as Error).message, planted };
      }
    };
    /** `skin/slot/placeholder -> what the decompiled spec states for it`. */
    const specEntries = (rig: Record<string, unknown>): Map<string, Record<string, unknown>> => {
      const out = new Map<string, Record<string, unknown>>();
      for (const [skin, entry] of Object.entries((rig.skins ?? {}) as Record<string, Record<string, unknown>>)) {
        const table = (entry.attachments ?? entry) as Record<string, Record<string, Record<string, unknown>>>;
        for (const [slot, perSlot] of Object.entries(table)) {
          if (typeof perSlot !== 'object' || perSlot === null || Array.isArray(perSlot)) continue;
          for (const [placeholder, att] of Object.entries(perSlot)) {
            if (typeof att === 'object' && att !== null) out.set(`${skin}/${slot}/${placeholder}`, att);
          }
        }
      }
      return out;
    };
    /** Every row on which two loads disagree about a name, a region or a link's source. */
    const loadRows = (
      got: Map<string, LoadedAttachment> | string,
      want: Map<string, LoadedAttachment> | string,
      whose: string,
    ): string[] => {
      if (typeof want === 'string') return [`the source: ${want}`];
      if (typeof got === 'string') return [`${whose}: ${got}`];
      return [...want].flatMap(([at, w]) => {
        const g = got.get(at);
        if (g === undefined) return [`${whose} has no "${at}"`];
        return (['name', 'region', 'source'] as const)
          .filter((field) => g[field] !== w[field])
          .map((field) => `${whose} loads "${at}" ${field} ${JSON.stringify(g[field])} where the source loads ${JSON.stringify(w[field])}`);
      });
    };

    const skinSlots = [
      { name: 'block', bone: 'pin', attachment: 'block' },
      { name: 'panel', bone: 'root', attachment: 'panel' },
      { name: 'echo', bone: 'root', attachment: 'echo' },
    ];
    const skinTable = {
      default: { block: { block: { image: 'block.png' } } },
      base: {
        panel: { panel: quad('panel.png', 0) },
        echo: { echo: { type: 'linkedmesh', image: 'echo.png', source: 'panel', slot: 'panel', skin: 'base' } },
      },
      alt: { panel: { panel: quad('plate.png', 20) } },
    };
    const skinned = candidateOf('attachment_names', skinSlots, skinTable);
    /** How many entries the NAMED skins hold — read off the fixture, never counted by hand. */
    const namedSkinEntries = Object.entries(skinTable)
      .filter(([skin]) => skin !== 'default')
      .flatMap(([, table]) => Object.values(table).flatMap((perSlot) => Object.keys(perSlot))).length;
    const skinnedEmit = emitOf(skinned);

    // -- IG86: a stated name ≠ its key, contested and not ---------------------
    const statedFor = (skin: string, placeholder: string): string | undefined => (skin === 'default' ? undefined : `art_${skin}_${placeholder}`);
    const stated = forgeNames(skinnedEmit, statedFor);
    const statedBuilt = rebuild('attachment_names', stated);
    const statedPlanted = rebuild('attachment_names', stated, dropNames);
    const statedSpec = specEntries(statedBuilt.rig);
    const sourceLoaded = loadedAttachments(stated.skeletonText, stated.atlasText);
    const plantLoaded = statedPlanted.refusal === null ? loadedAttachments(statedPlanted.skeletonText, statedPlanted.atlasText) : statedPlanted.refusal;
    const statedProbes = [
      ...(stated.forged === namedSkinEntries && namedSkinEntries > 0
        ? []
        : [`the forge stated ${stated.forged} name(s), and the probe has ${namedSkinEntries} named-skin entr(ies)`]),
      ...[...statedSpec].flatMap(([at, att]) => {
        const [skin, , placeholder] = at.split('/');
        const want = statedFor(skin, placeholder);
        return [
          ...(att.name === want ? [] : [`the spec writes "${at}" with name ${JSON.stringify(att.name ?? null)} and the source states ${JSON.stringify(want ?? null)}`]),
          ...(att.path === undefined ? [] : [`the spec writes "${at}" with path ${JSON.stringify(att.path)}, which the source never stated`]),
        ];
      }),
      ...statedBuilt.findings.filter((f) => f.code === 'ATTACHMENT_NAME').map((f) => `an ATTACHMENT_NAME line is still raised: ${f.where} — ${f.detail}`),
      ...(statedBuilt.refusal === null ? [] : [`the rebuild was refused: ${statedBuilt.refusal}`]),
      ...(statedBuilt.refusal === null ? loadRows(loadedAttachments(statedBuilt.skeletonText, statedBuilt.atlasText), sourceLoaded, 'the rebuild') : []),
      ...(statedBuilt.skeletonText === stated.skeletonText
        ? []
        : [`the rebuild moves ${differingJsonPaths(JSON.parse(stated.skeletonText), JSON.parse(statedBuilt.skeletonText || '{}')).length} field path(s) of the source`]),
      ...(statedPlanted.planted === namedSkinEntries ? [] : [`the plant deleted ${statedPlanted.planted} name(s), so it is not the branch point's spec`]),
      ...(typeof plantLoaded === 'string' || loadRows(plantLoaded, sourceLoaded, 'the plant').length > 0
        ? []
        : ['the plant that drops every carried name rebuilt to the same loaded names and regions, so this control cannot fail']),
    ];
    const statedHeld = statedProbes.length === 0;
    say(
      'IG86_A_STATED_NAME_IS_CARRIED_VERBATIM_CONTESTED_OR_NOT_AND_THE_REBUILD_LOADS_THE_SOURCES_NAMES',
      statedHeld,
      probeDetail(
        statedHeld,
        statedProbes,
        `${stated.forged} named-skin entr(ies) — a contested mesh in two skins and an uncontested link — state names ` +
          'that are not their keys and no `path`: the spec carries each `name` verbatim and writes no `path`, no ' +
          `ATTACHMENT_NAME line is raised, the rebuild is the source's ${stated.skeletonText.length} B byte for byte ` +
          `and loads its names, regions and link, and dropping the ${statedPlanted.planted} carried name(s) ` +
          `${statedPlanted.refusal === null ? 'rebuilds to a load that differs' : 'is refused by the compiler'}`,
        (count) => `${count} thing(s) the name did not survive:`,
      ),
      'both shapes the branch point lost, in one file: a name on a placeholder one skin fills (kept only as `path`, ' +
        'the runtime answering to the key) and a name on a contested placeholder (renamed `<skin>/<placeholder>`). ' +
        'The loaded names are the clause that matters, because `Attachment.name` is what a consumer reads — and the ' +
        'plant is the branch point\'s spec put back as data, so what goes red here is the loss itself',
    );

    // -- IG87: a name equal to its key is carried exactly as the source has it --
    const echoing = forgeNames(skinnedEmit, (_skin, placeholder) => placeholder);
    const echoingBuilt = rebuild('attachment_names_echo', echoing);
    const plainBuilt = rebuild('attachment_names_plain', skinnedEmit);
    const echoingSpec = specEntries(echoingBuilt.rig);
    const plainSpec = specEntries(plainBuilt.rig);
    let exportAttachments = 0;
    let exportNamed = 0;
    for (const entry of corpus) {
      const file = JSON.parse(readFileSync(entry.path, 'utf8')) as Partial<SkinFile>;
      for (const skin of file.skins ?? []) {
        for (const perSlot of Object.values(skin.attachments ?? {})) {
          for (const att of Object.values(perSlot)) {
            exportAttachments++;
            if ('name' in att) exportNamed++;
          }
        }
      }
    }
    const echoProbes = [
      ...[...echoingSpec].filter(([at, att]) => att.name !== at.split('/')[2]).map(([at, att]) => `the spec writes "${at}" with name ${JSON.stringify(att.name ?? null)}, and the source states its key`),
      ...(echoingBuilt.skeletonText === echoing.skeletonText ? [] : [`a name equal to its key does not rebuild the source byte for byte: ${echoingBuilt.refusal ?? `${differingJsonPaths(JSON.parse(echoing.skeletonText), JSON.parse(echoingBuilt.skeletonText)).length} path(s) moved`}`]),
      ...[...plainSpec].filter(([, att]) => 'name' in att).map(([at, att]) => `the spec writes "${at}" with name ${JSON.stringify(att.name)}, and the source states none`),
      ...(plainBuilt.skeletonText === skinnedEmit.skeletonText ? [] : [`a source stating no name does not rebuild byte for byte: ${plainBuilt.refusal ?? 'the text moved'}`]),
      ...(exportNamed === 0 ? [] : [`${exportNamed} of the ${exportAttachments} export attachment(s) state a name, so the corpus can now say which spelling the editor uses`]),
    ];
    const echoHeld = echoProbes.length === 0;
    say(
      'IG87_A_NAME_EQUAL_TO_ITS_KEY_IS_WRITTEN_EXACTLY_WHERE_THE_SOURCE_WRITES_ONE',
      echoHeld,
      probeDetail(
        echoHeld,
        echoProbes,
        `${echoing.forged} entr(ies) stating their own key as \`name\` carry it and rebuild byte for byte, and the ` +
          `unforged emit carries none and rebuilds byte for byte; ${
            corpus.length === 0
              ? 'no editor export is on disk, so the corpus half was not read'
              : `${exportNamed} of the ${exportAttachments} attachment(s) across ${corpus.length} editor export(s) state a \`name\` at all`
          }`,
        (count) => `${count} thing(s) the source's own spelling did not survive:`,
      ),
      'the rule is decided by the source and not by a normal form, because the twelve exports cannot decide it: none ' +
        'of their attachments states a name, equal to its key or not, so there is no editor spelling to normalise ' +
        'towards — and a rebuild is held to the text it was read from. The last clause turns red the day an export ' +
        'does state one, which is the day the corpus can say more',
    );

    // -- IG88: a rigc build stating names on all six types round-trips ----------
    const sixSlots = [
      { name: 'block', bone: 'pin', attachment: 'block' },
      { name: 'panel', bone: 'root', attachment: 'panel' },
      { name: 'echo', bone: 'root', attachment: 'echo' },
      { name: 'hull', bone: 'root', attachment: 'hull' },
      { name: 'mask', bone: 'root', attachment: 'mask' },
      { name: 'rail', bone: 'root', attachment: 'rail' },
    ];
    const sixNames = { block: 'plate-a', panel: 'panel', echo: 'echo-link', hull: 'hit-box', mask: 'window', rail: 'track' };
    const sixCandidate = candidateOf('attachment_names_six', sixSlots, {
      default: {},
      base: {
        block: { block: { name: sixNames.block, image: 'plate.png' } },
        panel: { panel: { ...quad('panel.png', 0), name: sixNames.panel } },
        echo: { echo: { type: 'linkedmesh', name: sixNames.echo, image: 'echo.png', source: 'panel', slot: 'panel', skin: 'base' } },
        hull: { hull: { type: 'boundingbox', name: sixNames.hull, vertexCount: 3, vertices: [0, 0, 8, 0, 8, 8] } },
        mask: { mask: { type: 'clipping', name: sixNames.mask, vertexCount: 3, vertices: [0, 0, 20, 0, 0, 20] } },
        rail: { rail: { type: 'path', name: sixNames.rail, vertexCount: 6, vertices: [0, 0, 4, 0, 8, 0, 12, 4, 16, 4, 20, 4] } },
      },
    });
    const sixTrips = (['none', 'loose'] as const).map((art) => {
      try {
        return { art, trip: ingestRoundTrip(sixCandidate, art), refusal: null };
      } catch (err) {
        return { art, trip: null, refusal: (err as Error).message };
      }
    });
    const sixProbes = sixTrips.flatMap(({ art, trip, refusal }) => {
      if (trip === null) return [`--art ${art}: ${refusal ?? 'the round trip was skipped'}`];
      const spec = specEntries(trip.rig);
      return [
        ...(trip.a.skeletonText === trip.b.skeletonText
          ? []
          : [`--art ${art}: ${differingJsonPaths(JSON.parse(trip.a.skeletonText), JSON.parse(trip.b.skeletonText)).join('; ')}`]),
        ...(art === 'none' && trip.a.atlasText !== trip.b.atlasText ? ['--art none: the rebuilt atlas differs'] : []),
        ...Object.entries(sixNames)
          .filter(([slot, name]) => spec.get(`base/${slot}/${slot}`)?.name !== name)
          .map(([slot, name]) => `--art ${art}: the spec writes "base/${slot}/${slot}" with name ${JSON.stringify(spec.get(`base/${slot}/${slot}`)?.name ?? null)}, not ${JSON.stringify(name)}`),
        ...trip.findings.filter((f) => f.kind === 'blocker').map((f) => `--art ${art}: a blocker: ${f.code} ${f.where}`),
      ];
    });
    const sixHeld = sixProbes.length === 0;
    say(
      'IG88_A_BUILD_STATING_A_NAME_ON_EVERY_TYPE_INGESTS_AND_REBUILDS_BYTE_FOR_BYTE',
      sixHeld,
      probeDetail(
        sixHeld,
        sixProbes,
        `a skin stating a name on a region, a mesh (its own key), a linked mesh, a bounding box, a clipping mask and ` +
          `a path round-trips under --art none and --art loose: skeleton ${sixTrips[0].trip?.a.skeletonText.length ?? 0} B ` +
          'identical each time, every name carried, no blocker',
        (count) => `${count} thing(s) the round trip did not hold:`,
      ),
      'the contract the suite is built on, asked of the new field on every type that has it — and of the mesh whose ' +
        'name is its own key, which is the spelling a normalising decompiler would drop. `--art loose` is the half ' +
        'that reads the name as art: the loose PNG is named after the region the attachment resolves, which with no ' +
        '`path` is its name',
    );

    // -- IG89: the production shape — two skins, one placeholder, a link each ---
    const production = candidateOf(
      'attachment_names_shared',
      [
        { name: 'panel', bone: 'root', attachment: 'panel' },
        { name: 'echo', bone: 'root', attachment: 'echo' },
      ],
      {
        default: {},
        base: {
          panel: { panel: quad('panel.png', 0) },
          echo: { echo: { type: 'linkedmesh', image: 'echo.png', source: 'panel', slot: 'panel', skin: 'base' } },
        },
        alt: {
          panel: { panel: quad('plate.png', 20) },
          echo: { echo: { type: 'linkedmesh', image: 'echo.png', source: 'panel', slot: 'panel', skin: 'alt' } },
        },
      },
    );
    const productionTrip = ingestRoundTrip(production, 'none');
    const productionLoaded = productionTrip === null ? 'skipped' : loadedAttachments(productionTrip.b.skeletonText, productionTrip.b.atlasText);
    const productionProbes = [
      ...(productionTrip === null ? ['the round trip was skipped'] : []),
      ...(productionTrip !== null && productionTrip.a.skeletonText !== productionTrip.b.skeletonText
        ? [`${differingJsonPaths(JSON.parse(productionTrip.a.skeletonText), JSON.parse(productionTrip.b.skeletonText)).join('; ')}`]
        : []),
      ...(productionTrip === null ? [] : [...specEntries(productionTrip.rig)].filter(([, att]) => 'name' in att).map(([at]) => `the spec writes a name on "${at}", and the file states none`)),
      ...(productionTrip === null ? [] : productionTrip.findings.filter((f) => f.code.includes('NAME')).map((f) => `a name finding: ${f.code} ${f.where}`)),
      ...(typeof productionLoaded === 'string'
        ? [`the rebuild did not load: ${productionLoaded}`]
        : (['base', 'alt'] as const).flatMap((skin) => [
            ...(productionLoaded.get(`${skin}/panel/panel`)?.name === 'panel' ? [] : [`skin "${skin}"'s mesh loads named ${JSON.stringify(productionLoaded.get(`${skin}/panel/panel`)?.name ?? null)}`]),
            ...(productionLoaded.get(`${skin}/echo/echo`)?.source === `${skin}/panel/panel` ? [] : [`skin "${skin}"'s link binds ${JSON.stringify(productionLoaded.get(`${skin}/echo/echo`)?.source ?? null)}`]),
          ])),
    ];
    const productionHeld = productionProbes.length === 0;
    say(
      'IG89_TWO_SKINS_SHARING_A_PLACEHOLDER_AND_A_LINK_EACH_INGEST_AND_REBUILD_WITH_NO_NAME_ANYWHERE',
      productionHeld,
      probeDetail(
        productionHeld,
        productionProbes,
        `two named skins fill "panel" with a mesh each and "echo" with a link to their own mesh, no \`name\` anywhere: ` +
          `the spec states none, the rebuild is the file's ${productionTrip?.a.skeletonText.length ?? 0} B byte for byte, ` +
          'both meshes load named "panel" and each link binds its own skin\'s',
        (count) => `${count} thing(s) the shared placeholder did not survive:`,
      ),
      'the shape the editor exported on the production rig #796 was found on, and the one the branch point renamed ' +
        'in both skins. It is also the shape #541 claimed the editor could not hold because a link resolves by name; ' +
        'what holds it together is the link\'s `skin`, which the round trip carries and this case reads back',
    );

    // -- IG90–IG91: the default skin is carried as the export states it (issue #801) --
    //
    // 🔬 The 4.3.26 editor exports a rig whose `default` skin is empty with NO
    // `default` at all (`skins` 3 → 2). `ingest` already wrote what the file
    // stated — no key — and it was `compile` that put one back, empty, so the
    // rebuild read `attachments.skins 1/2` against the export it came from. The
    // forge below is that export: a build of the three-skin shape with the empty
    // `default` entry taken out, which is exactly the editor's edit.
    //
    // 🌱 The plant is DATA, and it is the branch point's emit reproduced inside
    // the run: `"default": {}` written into the decompiled spec, which is the one
    // skin the old compiler added on its own.
    const defaultSkinShape = candidateOf('default_skin_empty', [{ name: 'panel', bone: 'root', attachment: 'panel' }], {
      default: {},
      base: { panel: { panel: quad('panel.png', 0) } },
      alt: { panel: { panel: quad('plate.png', 20) } },
    });
    const withEmptyDefault = emitOf(defaultSkinShape);
    const emptyDefaultFile = JSON.parse(withEmptyDefault.skeletonText) as SkinFile;
    const exportedNoDefault = {
      ...withEmptyDefault,
      skeletonText: `${JSON.stringify({ ...emptyDefaultFile, skins: emptyDefaultFile.skins.filter((skin) => skin.name !== 'default') }, null, 2)}\n`,
    };
    const canonical = (text: string): string => (text === '' ? '' : JSON.stringify(JSON.parse(text)));
    const skinNamesOf = (text: string): string[] => (text === '' ? [] : (JSON.parse(text) as SkinFile).skins.map((skin) => skin.name));
    const plantDefault = (rig: Record<string, unknown>): number => {
      rig.skins = { default: {}, ...((rig.skins ?? {}) as Record<string, unknown>) };
      return 1;
    };
    const noDefaultTrip = rebuild('default_skin_absent', exportedNoDefault);
    const noDefaultPlant = rebuild('default_skin_absent', exportedNoDefault, plantDefault);
    const noDefaultRows = [
      ...(noDefaultTrip.refusal === null ? [] : [`the rebuild was refused: ${noDefaultTrip.refusal}`]),
      ...(Object.keys((noDefaultTrip.rig.skins ?? {}) as object).includes('default') ? ['the decompiled spec states a "default" skin, and the export declares none'] : []),
      ...noDefaultTrip.findings.filter((f) => f.where.includes('skin') || f.code.includes('SKIN')).map((f) => `a skin finding: ${f.code} ${f.where}`),
      ...(canonical(noDefaultTrip.skeletonText) === canonical(exportedNoDefault.skeletonText)
        ? []
        : [`the rebuild is not the export's canonical text: ${differingJsonPaths(JSON.parse(exportedNoDefault.skeletonText), JSON.parse(noDefaultTrip.skeletonText || '{}')).join('; ')}`]),
    ];
    // The plant must be seen: the same comparison, on a spec with the old emit's
    // skin written back, has to come out unequal and say it is the skins array.
    const plantSeen =
      noDefaultPlant.refusal === null &&
      noDefaultPlant.planted === 1 &&
      canonical(noDefaultPlant.skeletonText) !== canonical(exportedNoDefault.skeletonText) &&
      skinNamesOf(noDefaultPlant.skeletonText).includes('default');
    const noDefaultHeld = noDefaultRows.length === 0 && plantSeen;
    say(
      'IG90_AN_EXPORT_WITH_NO_DEFAULT_SKIN_INGESTS_TO_A_SPEC_WITH_NONE_AND_REBUILDS_TO_ITS_CANONICAL_TEXT',
      noDefaultHeld,
      probeDetail(
        noDefaultHeld,
        [...noDefaultRows, ...(plantSeen ? [] : [`the planted "default": {} did not move the rebuild off the export (skins [${skinNamesOf(noDefaultPlant.skeletonText).join(', ')}])`])],
        `an export declaring skins [${skinNamesOf(exportedNoDefault.skeletonText).join(', ')}] ingests to a spec stating ` +
          `[${Object.keys((noDefaultTrip.rig.skins ?? {}) as object).join(', ')}] with no skin finding, and the rebuild is its ` +
          `${canonical(exportedNoDefault.skeletonText).length} B canonical text; the planted empty default rebuilds ` +
          `[${skinNamesOf(noDefaultPlant.skeletonText).join(', ')}] and is told apart`,
        (count) => `${count} thing(s) the absent default skin did not survive:`,
      ),
      'the card\'s measurement as a control: nothing is lost on the way in, so there is no finding to print, and the ' +
        'rebuild writes no skin the export does not declare. The plant is the branch point\'s compiler, as data',
    );

    // -- IG91: an export that DOES declare an empty default keeps it ------------
    const emptyDefaultTrip = rebuild('default_skin_kept', withEmptyDefault);
    const keptRows = [
      ...(emptyDefaultTrip.refusal === null ? [] : [`the rebuild was refused: ${emptyDefaultTrip.refusal}`]),
      ...(JSON.stringify(((emptyDefaultTrip.rig.skins ?? {}) as Record<string, unknown>).default) === '{}'
        ? []
        : [`the decompiled spec states default ${JSON.stringify(((emptyDefaultTrip.rig.skins ?? {}) as Record<string, unknown>).default ?? null)}, and the file declares an empty one`]),
      ...(canonical(emptyDefaultTrip.skeletonText) === canonical(withEmptyDefault.skeletonText)
        ? []
        : [`the rebuild is not the file's canonical text: ${differingJsonPaths(JSON.parse(withEmptyDefault.skeletonText), JSON.parse(emptyDefaultTrip.skeletonText || '{}')).join('; ')}`]),
    ];
    const keptHeld = keptRows.length === 0;
    say(
      'IG91_AN_EXPORT_DECLARING_AN_EMPTY_DEFAULT_SKIN_KEEPS_IT_THROUGH_INGEST_AND_REBUILD',
      keptHeld,
      probeDetail(
        keptHeld,
        keptRows,
        `a file declaring skins [${skinNamesOf(withEmptyDefault.skeletonText).join(', ')}] with "default" empty ingests to ` +
          '`"default": {}` and rebuilds to its canonical text',
        (count) => `${count} thing(s) the stated empty default did not survive:`,
      ),
      'IG90\'s twin, and the half that rules out "drop an empty default" as the fix: the JSON can state one, a file ' +
        'that does is the record, and a rebuild that dropped it would be the same defect in the other direction',
    );

    // -- IG94–IG96: a path's `lengths` is carried, not re-measured (#804) -------
    //
    // 🚨 **Measured on the branch point.** `ingest` dropped every path's
    // `lengths` as `LOSS PATH_LENGTHS` and the rebuild re-measured it — on two
    // production 4.1 rigs with `constantSpeed: false` paths that moved every
    // bone downstream of them, because the editor's number is its measurement
    // of a pose rigc does not reproduce. The array is carried verbatim now and
    // the code is gone with the loss it named.
    //
    // 🌱 The forged export states numbers the geometry does not measure — rigc's
    // own emit with every entry moved 1 % and rounded to a quarter, which a
    // float32 holds exactly — so a rebuild that re-measured would say so. The
    // plant is DATA: the same spec with `lengths` deleted, which is the branch
    // point's spec reproduced inside the run.
    const lengthsDir = mkdtempSync(join(harnessTemp(), 'rigc-path-lengths-'));
    const lengthsRigPath = join(lengthsDir, 'path_lengths.rig.json');
    const lengthsMotionPath = join(lengthsDir, 'path_lengths.motion.json');
    writeFileSync(
      lengthsRigPath,
      `${JSON.stringify(
        {
          spec: 'rigc-rig/1',
          name: 'path_lengths',
          skeleton: { width: 64, height: 64 },
          bones: [
            { name: 'root' },
            { name: 'near', parent: 'root', x: 30, y: -20, rotation: 15 },
            { name: 'far', parent: 'root', x: -40, y: 60, rotation: 40, scaleX: 2, scaleY: 1.5 },
            { name: 'rider', parent: 'root', length: 20 },
          ],
          slots: [{ name: 'track', bone: 'root', attachment: 'track' }],
          skins: {
            default: {
              track: {
                track: {
                  type: 'path',
                  vertexCount: PATH_LENGTH_OPEN_VERTICES.length / 2,
                  weights: Array.from({ length: PATH_LENGTH_OPEN_VERTICES.length / 2 }, (_, i) => [
                    { bone: 'near', x: PATH_LENGTH_OPEN_VERTICES[2 * i] * 0.5, y: PATH_LENGTH_OPEN_VERTICES[2 * i + 1] * 0.5, weight: 0.5 },
                    { bone: 'far', x: PATH_LENGTH_OPEN_VERTICES[2 * i] * 0.25, y: PATH_LENGTH_OPEN_VERTICES[2 * i + 1] * 0.25, weight: 0.5 },
                  ]),
                },
              },
            },
          },
          constraints: [PATH_RIDE_CONSTRAINT],
        },
        null,
        2,
      )}\n`,
    );
    writeFileSync(lengthsMotionPath, `${JSON.stringify({ ...STATIC_MOTION, archetype: 'path_lengths', cut: 'path_lengths' }, null, 2)}\n`);
    const lengthsA = join(lengthsDir, 'A');
    mkdirSync(lengthsA, { recursive: true });
    const lengthsSource = compile({ rigPath: lengthsRigPath, motionPath: lengthsMotionPath, outDir: lengthsA, imagesDir: lengthsDir });
    type PathFile = { skins: Array<{ name: string; attachments: Record<string, Record<string, Record<string, unknown>>> }> };
    const trackOf = (file: PathFile): Record<string, unknown> => file.skins.find((s) => s.name === 'default')!.attachments.track.track;
    const measuredLengths = trackOf(JSON.parse(lengthsSource.skeletonText) as PathFile).lengths as number[];
    /** Ingest a forged export, optionally edit the spec, and rebuild it. */
    const lengthsTrip = (
      exported: PathFile,
      label: string,
      edit?: (rig: Record<string, unknown>) => void,
    ): { findings: IngestFinding[]; spec: Record<string, unknown> | undefined; rebuilt: PathFile | null; refusal: string | null } => {
      const got = ingest(exported as unknown as Record<string, unknown>, { name: 'path_lengths', art: 'none', source: 'skeleton.json', version: packageVersion() });
      const rig = got.rig as unknown as Record<string, unknown>;
      edit?.(rig);
      const specDir = join(lengthsDir, `${label}-spec`);
      const outDir = join(lengthsDir, `${label}-B`);
      mkdirSync(specDir, { recursive: true });
      mkdirSync(outDir, { recursive: true });
      writeFileSync(join(specDir, 'rig.json'), `${JSON.stringify(rig, null, 2)}\n`);
      writeFileSync(join(specDir, 'motion.json'), `${JSON.stringify(got.motion, null, 2)}\n`);
      const spec = specEntries(rig).get('default/track/track');
      try {
        const built = compile({
          rigPath: join(specDir, 'rig.json'),
          motionPath: join(specDir, 'motion.json'),
          outDir,
          // No `--atlas-in`: the rig draws nothing, so its pack declares no
          // region and the flag refuses an empty one.
          imagesDir: lengthsDir,
        });
        return { findings: got.findings, spec, rebuilt: JSON.parse(built.skeletonText) as PathFile, refusal: null };
      } catch (err) {
        return { findings: got.findings, spec, rebuilt: null, refusal: (err as Error).message };
      }
    };

    // -- IG94: a stated array is written into the spec verbatim ---------------
    const forged = JSON.parse(lengthsSource.skeletonText) as PathFile;
    const forgedLengths = measuredLengths.map((n) => Math.round(n * 1.01 * 4) / 4);
    trackOf(forged).lengths = forgedLengths;
    const carried = lengthsTrip(forged, 'carried');
    const planted = lengthsTrip(forged, 'planted', (rig) => {
      const entry = specEntries(rig).get('default/track/track');
      if (entry !== undefined) delete entry.lengths;
    });
    const plantedRebuilt = planted.rebuilt === null ? null : (trackOf(planted.rebuilt).lengths as number[]);
    const carriedProbes = [
      ...(carried.refusal === null ? [] : [`the rebuild was refused: ${carried.refusal}`]),
      ...(JSON.stringify(carried.spec?.lengths) === JSON.stringify(forgedLengths)
        ? []
        : [`the export states lengths ${JSON.stringify(forgedLengths)} and the spec writes ${JSON.stringify(carried.spec?.lengths ?? null)}`]),
      ...(carried.rebuilt === null
        ? []
        : differingJsonPaths(forged, carried.rebuilt).map((path) => `the rebuild differs from the export at ${path}`)),
      ...carried.findings.filter((f) => f.code.includes('LENGTHS')).map((f) => `a lengths finding: ${f.kind} ${f.code} ${f.where}`),
      // The plant: the branch point's spec, `lengths` deleted, re-measures —
      // so a rebuild equal to the export above was not a coincidence.
      ...(plantedRebuilt !== null && JSON.stringify(plantedRebuilt) !== JSON.stringify(forgedLengths) && JSON.stringify(plantedRebuilt) === JSON.stringify(measuredLengths)
        ? []
        : [`with lengths deleted from the spec the rebuild emits ${JSON.stringify(plantedRebuilt)}, which is not rigc's own measurement ${JSON.stringify(measuredLengths)} apart from the export's — the case cannot tell a carry from a re-measure`]),
    ];
    const carriedHeld = carriedProbes.length === 0;
    say(
      'IG94_A_PATHS_STATED_LENGTHS_IS_WRITTEN_INTO_THE_SPEC_VERBATIM_AND_THE_REBUILD_IS_THE_EXPORT',
      carriedHeld,
      probeDetail(
        carriedHeld,
        carriedProbes,
        `an export stating ${JSON.stringify(forgedLengths)} on a weighted open path — numbers its geometry does not ` +
          `measure — ingests with them in the spec and no lengths finding, and rebuilds canonically equal to the ` +
          `export; the same spec with the array deleted rebuilds ${JSON.stringify(plantedRebuilt)} instead`,
        (count) => `${count} thing(s) the stated array did not survive:`,
      ),
      'the file is the record of what was measured. An editor export\'s `lengths` is the editor\'s measurement of the ' +
        'pose the first update hands the path constraint, constraints applied, and rigc does not pose — so the only ' +
        'rebuild that is its export on this field is one that carries the array',
    );

    // -- IG95: an export that omits the array rebuilds with a measured one ----
    const omitted = JSON.parse(lengthsSource.skeletonText) as PathFile;
    delete trackOf(omitted).lengths;
    const omittedTrip = lengthsTrip(omitted, 'omitted');
    const omittedRebuilt = omittedTrip.rebuilt === null ? null : (trackOf(omittedTrip.rebuilt).lengths as number[] | undefined);
    let parserOnSource = 'loaded';
    try {
      skeletonDataFromText(JSON.stringify(omitted), lengthsSource.atlasText);
    } catch (err) {
      parserOnSource = `${(err as Error).constructor.name}: ${(err as Error).message}`;
    }
    const omittedProbes = [
      ...(omittedTrip.refusal === null ? [] : [`the rebuild was refused: ${omittedTrip.refusal}`]),
      ...(omittedTrip.spec !== undefined && !('lengths' in omittedTrip.spec) ? [] : ['the spec states a lengths the export did not']),
      ...(omittedRebuilt !== undefined && omittedRebuilt !== null && omittedRebuilt.length === PATH_LENGTH_OPEN_VERTICES.length / 6
        ? []
        : [`the rebuild carries ${JSON.stringify(omittedRebuilt ?? null)}, where the parser sizes ${PATH_LENGTH_OPEN_VERTICES.length / 6} entries`]),
      ...(JSON.stringify(omittedRebuilt) === JSON.stringify(measuredLengths)
        ? []
        : [`the rebuild measures ${JSON.stringify(omittedRebuilt)} where a build of the same geometry measures ${JSON.stringify(measuredLengths)}`]),
    ];
    const omittedHeld = omittedProbes.length === 0;
    say(
      'IG95_AN_EXPORT_WHOSE_PATH_OMITS_LENGTHS_REBUILDS_WITH_THE_MEASURED_ARRAY_AT_THE_PARSERS_COUNT',
      omittedHeld,
      probeDetail(
        omittedHeld,
        omittedProbes,
        `a path with no \`lengths\` ingests with none in the spec and rebuilds with ${JSON.stringify(omittedRebuilt)}, ` +
          `vertexCount / 3 entries measured as a build of the same geometry measures them. The source itself: ${parserOnSource}`,
        (count) => `${count} thing(s) the omitted array did not become:`,
      ),
      'none of the twelve public exports carries a path, so the shape is generated. It is not one an editor writes — ' +
        'the parser dereferences `map.lengths.length` unconditionally, and the line above says what it does with the ' +
        'source — but a hand-edited file is, and the rebuild of one has to be a file the parser loads',
    );

    // -- IG96: no round trip in this run reports or loses a path's lengths ----
    let pathsSeen = 0;
    const tripProbes: string[] = [];
    for (const [name, trip] of trips) {
      for (const finding of trip.findings) {
        if (finding.code.includes('LENGTHS')) tripProbes.push(`${name}: ${finding.kind} ${finding.code} ${finding.where}`);
      }
      const source = JSON.parse(trip.a.skeletonText) as PathFile;
      const rebuilt = JSON.parse(trip.b.skeletonText) as PathFile;
      const spec = specEntries(trip.rig);
      for (const skin of source.skins) {
        for (const [slot, table] of Object.entries(skin.attachments)) {
          for (const [key, att] of Object.entries(table)) {
            if (att.type !== 'path') continue;
            pathsSeen++;
            const at = `${skin.name}/${slot}/${key}`;
            const stated = spec.get(at)?.lengths;
            const back = rebuilt.skins.find((s) => s.name === skin.name)?.attachments[slot]?.[key]?.lengths;
            if (JSON.stringify(stated) !== JSON.stringify(att.lengths)) {
              tripProbes.push(`${name}: ${at} states ${JSON.stringify(att.lengths)} and the spec writes ${JSON.stringify(stated ?? null)}`);
            }
            if (JSON.stringify(back) !== JSON.stringify(att.lengths)) {
              tripProbes.push(`${name}: ${at} rebuilds ${JSON.stringify(back ?? null)} from ${JSON.stringify(att.lengths)}`);
            }
          }
        }
      }
    }
    tripProbes.push(...floorProbes([[pathsSeen, 1, `${pathsSeen} path attachment(s) across ${trips.size} round trip(s)`]], 'so nothing here read a path'));
    const tripsHeld = tripProbes.length === 0;
    say(
      'IG96_EVERY_ROUND_TRIPS_PATH_CARRIES_ITS_SOURCES_LENGTHS_INTO_THE_SPEC_AND_BACK_AND_NONE_REPORTS_A_LOSS',
      tripsHeld,
      probeDetail(
        tripsHeld,
        tripProbes,
        `${pathsSeen} path attachment(s) across ${trips.size} round trip(s): each spec states its source's lengths, ` +
          'each rebuild carries them, and no trip reports a lengths finding',
        (count) => `${count} thing(s) a round trip did not carry:`,
      ),
      'the reading `IG07` carried two-sided until #804 — *a path\'s lengths are re-measured* — inverted: the finding ' +
        'is gone with the loss it named, and a trip that reported it or dropped the array would be the branch point ' +
        'coming back',
    );
  }
}
