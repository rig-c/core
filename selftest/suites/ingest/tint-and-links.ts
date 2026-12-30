import { writeFileSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { harnessTemp } from '../../support/harness-temp.ts';
import { isIngestObject, differingJsonPaths } from '../../support/ingest-json.ts';
import { writeProbePng } from '../../support/probe-rig.ts';
import { probeDetail } from '../../support/report.ts';
import { STATIC_MOTION } from '../../support/static-motion.ts';
import { compile } from '../../../src/compile.ts';
import { ingest, INGEST_VOCABULARY, UNSPELT_SLOT_TRACKS } from '../../../src/ingest.ts';
import { CHANNELS_BY_KIND } from '../../../src/timelines.ts';
import { type Say } from './round-trip.ts';
import type { RoundTrips } from './round-trip-cases.ts';

export function runTintAndLinks(say: Say, { probeTrip }: RoundTrips): void {
  // --- IG35-IG37: the two-colour tint, carried rather than blocked (#690) ----
  //
  // ⭐ `SLOT_TIMELINE` fired **433 times over six skeletons** of the production
  // corpus the 1.0 exam feeds rigc, and the corpus census counted exactly 433
  // `rgba2` timelines — one for one, so the blocker WAS the feature. What closes
  // it is one branch beside `rgba`'s, and the two cases below are the two
  // directions that branch can be wrong in: it can fail to carry what it now
  // claims, and it can swallow the three timelines still unspelt.
  //
  // 🔒 The probe rig itself is where the construct lives, not a forgery, and that
  // is deliberate for `IG03`'s reason: a decompiler branch no rig reaches is a
  // branch nobody has seen work. So `rgba2` is authored into
  // `INGEST_PROBE_MOTION` and the whole suite round-trips it — which also makes
  // `IG00[ingest_probe]` a statement about this timeline.
  {
    const slotTracksOf = (motion: Record<string, unknown>, slot: string): Array<Record<string, unknown>> => {
      const animations = (motion.animations ?? {}) as Record<string, { tracks?: Array<Record<string, unknown>> }>;
      return (animations.everything?.tracks ?? []).filter((t) => t.slot === slot);
    };
    const carried = slotTracksOf(probeTrip.motion as unknown as Record<string, unknown>, 'marker').find(
      (t) => t.property === 'rgba2',
    );
    const carriedKeys = (carried?.keys ?? []) as Array<{ t?: number; v?: number[] }>;
    const darkSlot = ((probeTrip.rig as unknown as { slots?: Array<Record<string, unknown>> }).slots ?? []).find(
      (slot) => slot.name === 'marker',
    );
    const carryProbes = [
      ...(probeTrip.findings.some((f) => f.code === 'SLOT_TIMELINE')
        ? [`the probe still raises ${probeTrip.findings.filter((f) => f.code === 'SLOT_TIMELINE').length} SLOT_TIMELINE blocker(s)`]
        : []),
      ...(carried === undefined ? ['the decompiled motion spec carries no `rgba2` track on slot "marker"'] : []),
      ...(carriedKeys.length === 2 ? [] : [`the track came back with ${carriedKeys.length} key(s), and the probe authors 2`]),
      ...(carriedKeys.every((key) => Array.isArray(key.v) && key.v.length === 7)
        ? []
        : [`a key came back with ${JSON.stringify(carriedKeys.map((k) => (Array.isArray(k.v) ? k.v.length : null)))} channel(s), and an rgba2 key is 7`]),
      ...(darkSlot?.dark === '204060' ? [] : [`the slot's setup dark came back as ${JSON.stringify(darkSlot?.dark)}`]),
    ];
    const carryHeld = carryProbes.length === 0;
    say(
      'IG35_AN_RGBA2_TIMELINE_IS_CARRIED_INTO_THE_MOTION_SPEC_INSTEAD_OF_BLOCKING',
      carryHeld,
      probeDetail(
        carryHeld,
        carryProbes,
        `slot "marker" came back with dark ${JSON.stringify(darkSlot?.dark)} and an rgba2 track of ` +
          `${carriedKeys.length} key(s), 7 channels each: ${JSON.stringify(carriedKeys)}`,
        (count) => `${count} thing(s) the decompiler did not carry:`,
      ),
      'both halves of the tint, because either alone is unusable: the setup `dark` was already carried by ' +
        '`SLOT_FIELDS` and had nothing to move it, and a timeline without it is a file the runtime throws on. The ' +
        'channels are counted rather than compared to a literal here — what they ARE is `IG37`\'s question, ' +
        'against the file rather than against a number typed beside it',
    );

    // 🔒 The plants are the format's own leftovers AND one name outside the
    // format, and the second is not decoration: since issue #730 carried `rgb`,
    // `alpha` and `rgb2` the leftovers are none — `UNSPELT_SLOT_TRACKS` is
    // measured empty — so a name the runtime's reader throws on is all that can
    // still reach the branch. Its sentence must say that, and must not end in a
    // "remaining" list with nothing in it.
    const OUTSIDE_THE_FORMAT = 'sequence';
    const stillBlocked = [...UNSPELT_SLOT_TRACKS, OUTSIDE_THE_FORMAT].map((property) => {
      const forged = JSON.parse(probeTrip.a.skeletonText) as Record<string, unknown>;
      const animations = forged.animations as Record<string, Record<string, unknown>>;
      const slots = (animations.everything.slots ??= {}) as Record<string, Record<string, unknown>>;
      (slots.block ??= {})[property] = [{ time: 0, color: 'ffffff' }];
      const findings = ingest(forged, { name: 'p', art: 'none', source: 's.json', version: '0' }).findings.filter(
        (f) => f.code === 'SLOT_TIMELINE',
      );
      return { property, findings };
    });
    const blockProbes = [
      ...(OUTSIDE_THE_FORMAT in CHANNELS_BY_KIND.slot ? [`"${OUTSIDE_THE_FORMAT}" is a slot timeline of the format, so it plants nothing outside it`] : []),
      ...stillBlocked.flatMap(({ property, findings }) => {
        const detail = findings[0]?.detail ?? '';
        const inFormat = property in CHANNELS_BY_KIND.slot;
        return [
          ...(findings.length === 1 && findings[0].kind === 'blocker'
            ? []
            : [`"${property}" raised ${findings.length} SLOT_TIMELINE blocker(s), and this plant wants exactly 1`]),
          ...(detail.includes(`timeline "${property}"`) ? [] : [`the blocker for "${property}" does not name it`]),
          ...(INGEST_VOCABULARY.slotTracks.every((track) => new RegExp(`\\b${track}\\b`).test(detail))
            ? []
            : [`the blocker for "${property}" does not name the track(s) the spec does carry`]),
          ...(detail.includes(inFormat ? 'is in the format' : 'is not a slot timeline the format has')
            ? []
            : [`the blocker for "${property}" says it is ${inFormat ? 'outside' : 'inside'} the format, and it is ${inFormat ? 'in' : 'not'}`]),
          ...(UNSPELT_SLOT_TRACKS.length === 0
            ? detail.includes('remaining')
              ? [`the blocker for "${property}" prints a "remaining" list with nothing left to name`]
              : []
            : UNSPELT_SLOT_TRACKS.every((other) => new RegExp(`\\b${other}\\b`).test(detail))
              ? []
              : [`the blocker for "${property}" does not name the format's remaining slot timelines`]),
        ];
      }),
    ];
    const blockHeld = blockProbes.length === 0;
    say(
      'IG36_A_SLOT_TIMELINE_THE_SPEC_HAS_NO_TRACK_FOR_IS_STILL_BLOCKED_AND_NAMES_ONLY_THE_LISTS_THAT_HOLD_SOMETHING',
      blockHeld,
      probeDetail(
        blockHeld,
        blockProbes,
        `the format has ${UNSPELT_SLOT_TRACKS.length} slot timeline(s) the spec lacks ` +
          `[${UNSPELT_SLOT_TRACKS.join(', ')}]; ${stillBlocked.length} plant(s) — ` +
          `${stillBlocked.map((s) => s.property).join(', ')} — each one SLOT_TIMELINE blocker naming the spec's list` +
          `\n          ${stillBlocked[stillBlocked.length - 1]?.findings[0]?.detail ?? ''}`,
        (count) => `${count} thing(s) the remaining blockers did not do:`,
      ),
      'the negative side: a widening that widened by removing the branch would carry any slot timeline into a spec ' +
        'that cannot hold it, and a rebuild would play nothing there in silence. Both lists are read off the tables ' +
        '— `SLOT_TRACKS` and `CHANNELS_BY_KIND.slot` — because this row of `docs/INGEST.md` named `rgba2` among the ' +
        'timelines nobody carries for as long as that was true, and went on naming it afterwards',
    );


    const rgba2Of = (skeletonText: string): unknown[] => {
      const skeleton = JSON.parse(skeletonText) as {
        animations?: Record<string, { slots?: Record<string, Record<string, unknown[]>> }>;
      };
      return skeleton.animations?.everything?.slots?.marker?.rgba2 ?? [];
    };
    const before = rgba2Of(probeTrip.a.skeletonText);
    const after = rgba2Of(probeTrip.b.skeletonText);
    const identityProbes = [
      ...(before.length === 2 ? [] : [`the first build emitted ${before.length} rgba2 key(s), and the probe authors 2`]),
      ...(JSON.stringify(before) === JSON.stringify(after)
        ? []
        : [`the rebuild emitted ${JSON.stringify(after)} where the first build emitted ${JSON.stringify(before)}`]),
      ...(before.some((key) => isIngestObject(key) && typeof key.curve === 'object')
        ? []
        : ['neither key carries a curve array, so the 28-number path went unmeasured']),
    ];
    const identityHeld = identityProbes.length === 0;
    say(
      'IG37_A_TWO_COLOUR_TIMELINE_SURVIVES_BUILD_INGEST_BUILD_KEY_FOR_KEY',
      identityHeld,
      probeDetail(
        identityHeld,
        identityProbes,
        `slots.marker.rgba2 is the same ${before.length} key(s) on both sides of the round trip: ${JSON.stringify(before)}`,
        (count) => `${count} thing(s) the round trip did not preserve:`,
      ),
      'the contract `IG00` states over the whole file, isolated onto the construct this landing adds — and the ' +
        'curve clause is why it is worth stating separately. An `rgba2` key eases over **seven** channels, so its ' +
        'raw curve is 28 numbers where `rgba`\'s is 16; a decompiler that read the array back at the wrong width, ' +
        'or an emitter that wrote it at the wrong one, produces a file that loads and interpolates through NaN. ' +
        'The probe\'s first key carries a named easing for exactly that reason',
    );
  }

  // --- IG38–IG40: the linked mesh, carried rather than blocked (issue #691) --
  {
    const probeSkins = (probeTrip.rig as { skins: Record<string, Record<string, Record<string, Record<string, unknown>>>> }).skins;
    const carried = probeSkins.default?.panel_echo?.panel_echo ?? {};
    const linkBlockers = probeTrip.findings.filter((f) => f.code === 'ATTACHMENT_LINKEDMESH');
    // The same skeleton with the two non-default keys taken off the link: a
    // rebuild that wrote them anyway would be stating more than the file did.
    const bare = JSON.parse(probeTrip.a.skeletonText) as Record<string, unknown>;
    const bareSkins = bare.skins as Array<{ name: string; attachments: Record<string, Record<string, Record<string, unknown>>> }>;
    const bareLink = bareSkins.find((skin) => skin.name === 'default')?.attachments.panel_echo?.panel_echo;
    if (bareLink) {
      delete bareLink.slot;
      delete bareLink.timelines;
      bareLink.source = 'panel_echo';
    }
    const bareRig = ingest(bare, { name: 'p', art: 'none', source: 's.json', version: '0' }).rig as {
      skins: Record<string, Record<string, Record<string, Record<string, unknown>>>>;
    };
    const bareCarried = bareRig.skins.default?.panel_echo?.panel_echo ?? {};
    const carriedKeys = Object.keys(carried).sort().join(', ');
    say(
      'IG38_A_LINKED_MESH_IS_CARRIED_WITH_THE_FIELDS_THE_FILE_STATES_AND_NO_OTHERS',
      linkBlockers.length === 0 &&
        carried.type === 'linkedmesh' &&
        carried.source === 'panel' &&
        carried.slot === 'panel' &&
        carried.timelines === false &&
        carried.skin === undefined &&
        bareCarried.type === 'linkedmesh' &&
        bareCarried.slot === undefined &&
        bareCarried.timelines === undefined,
      `${linkBlockers.length} ATTACHMENT_LINKEDMESH blocker(s); the rebuilt link states [${carriedKeys}], and with ` +
        `\`slot\` and \`timelines\` taken off the source file it states [${Object.keys(bareCarried).sort().join(', ')}]`,
      '`slot`, `skin` and `timelines` each have a parser default — this attachment\'s slot, the default skin, ' +
        'true — so a decompiler that wrote one the source omitted would be inventing a value, and one that ' +
        'dropped one the source stated would move the link to another slot or another skin in silence. Both ' +
        'directions are read, because a writer that emitted nothing would pass the second clause alone',
    );

    const pointOnly = JSON.parse(probeTrip.a.skeletonText) as Record<string, unknown>;
    const pointSkins = pointOnly.skins as Array<{ name: string; attachments: Record<string, Record<string, unknown>> }>;
    pointSkins.find((skin) => skin.name === 'default')!.attachments.marker = { marker: { type: 'point', x: 1, y: 2 } };
    const pointFindings = ingest(pointOnly, { name: 'p', art: 'none', source: 's.json', version: '0' }).findings.filter(
      (f) => f.code === 'ATTACHMENT_POINT',
    );
    const pointDetail = pointFindings[0]?.detail ?? '';
    say(
      'IG39_POINT_IS_THE_ONE_DEFERRED_ATTACHMENT_LEFT_AND_THE_BLOCKER_SAYS_SO',
      pointFindings.length === 1 &&
        pointFindings[0].kind === 'blocker' &&
        pointDetail.includes('point is the one deferred type left') &&
        INGEST_VOCABULARY.attachments.includes('linkedmesh') &&
        !INGEST_VOCABULARY.attachments.includes('point') &&
        INGEST_VOCABULARY.attachments.every((type) => pointDetail.includes(type)),
      pointFindings.length === 0
        ? 'a `point` attachment was carried, and the rig spec has no field that could hold one'
        : `${pointDetail}\n          the module carries [${INGEST_VOCABULARY.attachments.join(', ')}]`,
      'the family row is composed from the type it found, so it is the sentence that has to name what is LEFT — ' +
        'and the list it names is the module\'s own, read here rather than typed, because a blocker claiming to ' +
        'emit something it does not is the one failure a set comparison cannot show you. ⚠️ Nothing in this tree ' +
        'holds `ATTACHMENT_TYPES` equal to `src/compile.ts`\'s `EMITTED_ATTACHMENT_TYPES`: that constant is not ' +
        'exported, and `IG03` asks the adjacent question instead — is every word here reached by a rig somebody ' +
        'builds',
    );

    // The card's own shape: one mesh, two links, two skins — which the coverage
    // probe does not carry, because its link is in the default skin beside its
    // source. `skin` is therefore STATED on both, and a rebuild that dropped it
    // would resolve them against the default skin instead.
    const twoSkinDir = mkdtempSync(join(harnessTemp(), 'rigc-linkskins-'));
    writeProbePng(join(twoSkinDir, 'block.png'), 12, 8, [40, 60, 90, 255]);
    writeProbePng(join(twoSkinDir, 'marker.png'), 6, 6, [180, 70, 50, 255]);
    const twoSkinRigPath = join(twoSkinDir, 'probe.rig.json');
    writeFileSync(
      twoSkinRigPath,
      `${JSON.stringify(
        {
          spec: 'rigc-rig/1',
          name: 'link_skins',
          skeleton: { width: 64, height: 64 },
          bones: [{ name: 'root' }, { name: 'block', parent: 'root', length: 12 }],
          slots: [
            { name: 'block', bone: 'block', attachment: 'block' },
            { name: 'echo', bone: 'root', attachment: 'echo' },
          ],
          skins: {
            base: {
              block: {
                block: {
                  type: 'mesh',
                  image: 'block.png',
                  uvs: [0, 0, 1, 0, 1, 1, 0, 1],
                  triangles: [0, 1, 2, 0, 2, 3],
                  vertices: [0, 0, 12, 0, 12, 8, 0, 8],
                  hull: 4,
                },
              },
              echo: { echo: { type: 'linkedmesh', image: 'marker.png', source: 'block', slot: 'block', skin: 'base' } },
            },
            alt: {
              echo: { echo: { type: 'linkedmesh', image: 'marker.png', source: 'block', slot: 'block', skin: 'base', timelines: false } },
            },
          },
        },
        null,
        2,
      )}\n`,
    );
    const twoSkinMotionPath = join(twoSkinDir, 'probe.motion.json');
    writeFileSync(twoSkinMotionPath, `${JSON.stringify({ ...STATIC_MOTION, archetype: 'link_skins', cut: 'link_skins' }, null, 2)}\n`);
    let twoSkinLine = 'the two-skin rig did not compile';
    let twoSkinHeld = false;
    try {
      const first = compile({
        rigPath: twoSkinRigPath,
        motionPath: twoSkinMotionPath,
        outDir: join(twoSkinDir, 'spine'),
        imagesDir: twoSkinDir,
      });
      const decompiled = ingest(JSON.parse(first.skeletonText) as Record<string, unknown>, {
        name: 'link_skins',
        art: 'loose',
        source: 'skeleton.json',
        version: '0',
      });
      const rebuiltRig = join(twoSkinDir, 'rebuilt.rig.json');
      const rebuiltMotion = join(twoSkinDir, 'rebuilt.motion.json');
      writeFileSync(rebuiltRig, `${JSON.stringify(decompiled.rig, null, 2)}\n`);
      writeFileSync(rebuiltMotion, `${JSON.stringify(decompiled.motion, null, 2)}\n`);
      const second = compile({
        rigPath: rebuiltRig,
        motionPath: rebuiltMotion,
        outDir: join(twoSkinDir, 'spine2'),
        imagesDir: twoSkinDir,
      });
      const identical = first.skeletonText === second.skeletonText;
      const blockers = decompiled.findings.filter((f) => f.kind === 'blocker');
      twoSkinHeld = identical && blockers.length === 0;
      twoSkinLine = identical
        ? `one mesh and two links across two skins: ${first.skeletonText.length} B out and back, byte for byte, ` +
          `with ${blockers.length} blocker(s)`
        : `${differingJsonPaths(JSON.parse(first.skeletonText), JSON.parse(second.skeletonText)).join('; ')}`;
    } catch (err) {
      twoSkinLine = `refused: ${(err as Error).message}`;
    }
    say(
      'IG40_ONE_MESH_AND_TWO_LINKS_ACROSS_TWO_SKINS_REBUILD_BYTE_FOR_BYTE',
      twoSkinHeld,
      twoSkinLine,
      'the shape the type exists for and the one `IG00`\'s probe cannot reach, because that probe\'s link sits in ' +
        'the default skin beside its source and so states no `skin` at all. Here both links state one, and a ' +
        'rebuild that dropped it would resolve them against the default skin — a different mesh, or none, with ' +
        'the gate green either way',
    );
  }
}
