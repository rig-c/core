import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { LINK_GEOMETRY_IS_ENCODING } from '../../support/build-probes.ts';
import { buildRootFor } from '../../support/build-roots.ts';
import { differingJsonPaths } from '../../support/ingest-json.ts';
import { writeProbeRig } from '../../support/probe-rig.ts';
import { probeDetail } from '../../support/report.ts';
import { PATH_RIG, pathMotion, PATH_MOVE } from '../../support/rig-fixture-variants.ts';
import { validate, threadedModel } from '../../support/supplier-journal.ts';
import { compile, CompileError } from '../../../src/compile.ts';
import { ingest } from '../../../src/ingest.ts';
import { type Say, type IngestTrip, ingestRoundTrip } from './round-trip.ts';
import type { RoundTrips } from './round-trip-cases.ts';

export function runLinkGeometryAndSkins(say: Say, { probeTrip, candidates }: RoundTrips): void {
  // --- IG46–IG48: geometry on a link, dropped and SAID (issue #710) ----------
  //
  // The rig spec has no home for it — `buildRigLinkedMesh` refuses geometry on a
  // link by name — so a decompiler must drop it. What it must not do is drop it
  // in silence, which is what it did until this landing: measured on the branch
  // point, the forged file below and the clean one produced BYTE-IDENTICAL specs
  // and identical findings, so nothing anywhere said the round trip had
  // normalised somebody's file.
  {
    /**
     * The geometry keys the FORMAT carries on a mesh — stated here so that the
     * two modules under test are held against a third party rather than against
     * each other.
     */
    const geometryKeys = ['uvs', 'triangles', 'vertices', 'hull', 'edges'];
    const forgedSource = JSON.parse(probeTrip.a.skeletonText) as Record<string, unknown>;
    const forgedSkins = forgedSource.skins as Array<{
      name: string;
      attachments: Record<string, Record<string, Record<string, unknown>>>;
    }>;
    const forgedTable = forgedSkins.find((skin) => skin.name === 'default')!.attachments;
    const forgedLink = forgedTable.panel_echo?.panel_echo ?? {};
    const forgedMesh = forgedTable.panel?.panel ?? {};
    // Copied from the SOURCE rather than invented: the file is then internally
    // consistent and the keys are still read by nothing, which is the case a
    // rule comparing two shapes would miss.
    const planted = geometryKeys.filter((key) => forgedMesh[key] !== undefined);
    for (const key of planted) forgedLink[key] = forgedMesh[key];
    const forgedResult = ingest(forgedSource, { name: 'ingest_probe', art: 'none', source: 'skeleton.json', version: '0' });
    const lossFindings = forgedResult.findings.filter((f) => f.code === 'ATTACHMENT_LINK_GEOMETRY');
    const lossDetail = lossFindings[0]?.detail ?? '';
    const lossProbes = [
      ...(lossFindings.length === 1 ? [] : [`${lossFindings.length} ATTACHMENT_LINK_GEOMETRY finding(s), and the plant makes one link lossy`]),
      ...(lossFindings[0]?.kind === 'lossy' ? [] : [`the finding is \`${lossFindings[0]?.kind ?? 'absent'}\`, and a normalisation the rebuild can carry is not a blocker`]),
      ...(lossFindings[0]?.where === 'skin "default" slot "panel_echo" attachment "panel_echo"'
        ? []
        : [`the finding names ${JSON.stringify(lossFindings[0]?.where ?? '')} rather than the link the plant edited`]),
      ...(planted.length === 0 ? ['the probe\'s own mesh states none of the format\'s geometry keys, so this plant is empty'] : []),
      ...(planted.every((key) => lossDetail.includes(`\`${key}\``)) ? [] : ['the detail does not name every key it dropped']),
      ...(geometryKeys.filter((key) => !planted.includes(key)).filter((key) => lossDetail.includes(`\`${key}\``)).length === 0
        ? []
        : ['the detail names a key the plant did not write']),
      ...(lossDetail.includes('the geometry of "panel"') ? [] : ['the detail does not say whose geometry the attachment draws instead']),
      ...(probeTrip.findings.some((f) => f.code === 'ATTACHMENT_LINK_GEOMETRY')
        ? ['the UNPLANTED probe raises it too, so this plant proves nothing']
        : []),
    ];
    const lossHeld = lossProbes.length === 0;
    say(
      'IG46_GEOMETRY_ON_A_LINK_IS_A_CODED_LOSS_NAMING_EVERY_KEY_IT_DROPPED',
      lossHeld,
      probeDetail(
        lossHeld,
        lossProbes,
        `${lossFindings[0]?.kind ?? 'no'} ATTACHMENT_LINK_GEOMETRY @ ${lossFindings[0]?.where ?? '—'}: ${lossDetail}\n` +
          `          the plant copied ${planted.length} of the format's ${geometryKeys.length} geometry keys onto the ` +
          `link, which is what the probe's own mesh states: [${planted.join(', ')}]`,
        (count) => `${count} thing(s) the finding does not do:`,
      ),
      'a `LOSS` and deliberately not a `BLOCK`: the rebuild is not missing anything the runtime was drawing — it ' +
        'is missing keys the runtime never read — so exit 0 is the honest code and the line is the whole product. ' +
        'The last clause is the one that makes the rest a measurement: the same probe without the plant carries a ' +
        'link already, so a finding raised on every link would satisfy every clause above',
    );

    const cleanResult = ingest(JSON.parse(probeTrip.a.skeletonText), {
      name: 'ingest_probe',
      art: 'none',
      source: 'skeleton.json',
      version: '0',
    });
    const rebuiltDir = buildRootFor(candidates.find((c) => c.name === 'ingest_probe')?.home, 'rigc-linkgeom-');
    const rebuiltRigPath = join(rebuiltDir, 'rig.json');
    const rebuiltMotionPath = join(rebuiltDir, 'motion.json');
    writeFileSync(rebuiltRigPath, `${JSON.stringify(forgedResult.rig, null, 2)}\n`);
    writeFileSync(rebuiltMotionPath, `${JSON.stringify(forgedResult.motion, null, 2)}\n`);
    let rebuiltLink: Record<string, unknown> | null = null;
    let rebuildLine = 'the decompiled spec did not compile';
    try {
      const rebuilt = compile({
        rigPath: rebuiltRigPath,
        motionPath: rebuiltMotionPath,
        outDir: join(rebuiltDir, 'spine'),
        atlasInPath: join(probeTrip.aDir, 'skeleton.atlas'),
      });
      const rebuiltSkins = (JSON.parse(rebuilt.skeletonText) as Record<string, unknown>).skins as Array<{
        name: string;
        attachments: Record<string, Record<string, Record<string, unknown>>>;
      }>;
      rebuiltLink = rebuiltSkins.find((skin) => skin.name === 'default')?.attachments.panel_echo?.panel_echo ?? null;
      rebuildLine = `the rebuilt link states [${Object.keys(rebuiltLink ?? {}).sort().join(', ')}]`;
    } catch (err) {
      rebuildLine = `refused: ${(err as Error).message}`;
    }
    const specsMatch = JSON.stringify(forgedResult.rig) === JSON.stringify(cleanResult.rig);
    const rebuildProbes = [
      ...(specsMatch ? [] : ['the spec read off the forged file differs from the spec read off the clean one, so the drop is not exactly the normalisation the finding claims']),
      ...(rebuiltLink === null ? ['the decompiled spec did not rebuild the link at all'] : []),
      ...(rebuiltLink === null ? [] : planted.filter((key) => rebuiltLink![key] !== undefined).map((key) => `the rebuilt link carries \`${key}\`, which the rig spec refuses on a link`)),
      ...(forgedResult.findings.some((f) => f.code === 'SPEC_REFUSED') ? ['rigc\'s own parser refused the decompiled spec'] : []),
    ];
    const rebuildHeld = rebuildProbes.length === 0;
    say(
      'IG47_THE_DECOMPILED_SPEC_STILL_PARSES_AND_REBUILDS_THE_MESH_THE_RUNTIME_WAS_DRAWING',
      rebuildHeld,
      probeDetail(
        rebuildHeld,
        rebuildProbes,
        `${rebuildLine}; the spec read off the forged file is ${specsMatch ? 'identical to' : 'DIFFERENT from'} the ` +
          'spec read off the clean one',
        (count) => `${count} thing(s) the round trip did not do:`,
      ),
      'the other half of the finding, and the half that says what "dropped" means. Carrying the keys through would ' +
        'write a spec `build` refuses by name, so the only question left is whether what comes out is the file the ' +
        'runtime was ALREADY drawing — which is what the identity against the clean file measures, rather than ' +
        'asserting it from the code that did the dropping',
    );

    const gated = validate({
      skeletonText: `${JSON.stringify(forgedSource, null, 2)}\n`,
      atlasText: probeTrip.a.atlasText,
      atlasDir: probeTrip.aDir,
      declaredDurations: probeTrip.a.declaredDurations,
      modelText: threadedModel(probeTrip.a, probeTrip.a.atlasText),
      rig: probeTrip.a.rig,
      profile: 'spine',
    }, LINK_GEOMETRY_IS_ENCODING);
    const gateDetail =
      gated.failures.find((f) => f.assertion === 'A44_LINKED_MESH_STATES_NO_GEOMETRY_OF_ITS_OWN')?.detail ?? '';
    const named = (detail: string, quote: (key: string) => string): string[] =>
      geometryKeys.filter((key) => detail.includes(quote(key)));
    const gateKeys = named(gateDetail, (key) => `"${key}"`);
    const lossKeys = named(lossDetail, (key) => `\`${key}\``);
    const agreeProbes = [
      ...(gateKeys.length === planted.length ? [] : [`the gate names [${gateKeys.join(', ')}] of the ${planted.length} key(s) the plant wrote`]),
      ...(lossKeys.length === planted.length ? [] : [`the finding names [${lossKeys.join(', ')}] of the ${planted.length} key(s) the plant wrote`]),
      ...(JSON.stringify(gateKeys) === JSON.stringify(lossKeys) ? [] : ['the two modules name different key sets']),
    ];
    const agreeHeld = agreeProbes.length === 0;
    say(
      'IG48_THE_GATE_AND_THE_DECOMPILER_NAME_THE_SAME_DEAD_KEYS_ON_ONE_FILE',
      agreeHeld,
      probeDetail(
        agreeHeld,
        agreeProbes,
        `both name [${gateKeys.join(', ')}] on the same forged skeleton, and the plant wrote [${planted.join(', ')}]`,
        (count) => `${count} disagreement(s) between the two readers of one file:`,
      ),
      '⚠️ `src/validate.ts` and `src/ingest.ts` each carry their OWN list of the keys the `source` branch does ' +
        'not reach, because the first links spine-core and the second must not — importing one into the other ' +
        'would pull the runtime into every `ingest`. So nothing in the tree held them equal, which is a hand-kept ' +
        'pair of lists and the shape this repository refuses. This holds them equal by a RUN rather than by a ' +
        'shared constant: one file through both readers, the two key sets compared against each other and both ' +
        'against what the plant wrote, so a list that loses a key goes red on the module that lost it',
    );
  }

  // --- IG49–IG50: a bone two skins activate, through the round trip (#725) ---
  //
  // `ingest` always carried the member lists — `SKIN_LISTS` is derived from
  // `RIG_KEYS.RigSkinEntry`, so it has no opinion about what is in them — and on
  // the branch point that was the defect: it wrote a spec faithfully and then
  // rigc's OWN parser refused it, so the run ended `BLOCK SPEC_REFUSED` and the
  // rebuild never happened. The source here is a rig the compiler now writes,
  // which is the honest subject: the decompiler is asked about a file the tool
  // itself emits, not about a shape forged for the occasion.
  {
    const sharedSkins = {
      default: PATH_RIG.skins.default,
      armoured: { bones: ['pauldron'], ik: ['pauldron-ik'] },
      plated: { bones: ['pauldron'], ik: ['pauldron-ik'] },
    };
    const sharedDirs = writeProbeRig({ ...PATH_RIG, skins: sharedSkins });
    const sharedMotionPath = join(sharedDirs.dir, 'shared.motion.json');
    writeFileSync(sharedMotionPath, `${JSON.stringify(pathMotion(PATH_MOVE), null, 2)}\n`);
    // ⚠️ The round trip's FIRST step is a compile of the shared rig, which the
    // branch point refused — so the call is guarded and the refusal becomes a
    // probe row. An exception here would take the rest of this suite and every
    // suite after it with it, and a red-first window would show where the run
    // stopped instead of which cases went red.
    let sharedTrip: IngestTrip | null = null;
    let tripRefusal: string | null = null;
    try {
      sharedTrip = ingestRoundTrip(
        { name: 'sharedskin', rigPath: sharedDirs.rigPath, motionPath: sharedMotionPath, imagesDir: sharedDirs.dir, home: sharedDirs.dir },
        'none',
      );
    } catch (err) {
      tripRefusal = err instanceof CompileError ? err.message : `NOT a CompileError: ${(err as Error).message}`;
    }
    const tripRows = sharedTrip === null ? [`the round trip did not run: ${tripRefusal ?? 'it was skipped'}`] : [];
    /** `skinName -> "bones=[…] ik=[…]"`, off a skin array in either spelling. */
    const sourceLists = (text: string): Record<string, string> => {
      const skeleton = JSON.parse(text) as { skins: Array<{ name: string; bones?: string[]; ik?: string[] }> };
      return Object.fromEntries(
        skeleton.skins.map((s) => [s.name, `bones=[${(s.bones ?? []).join(', ')}] ik=[${(s.ik ?? []).join(', ')}]`]),
      );
    };
    const specLists = (rig: Record<string, unknown>): Record<string, string> =>
      Object.fromEntries(
        Object.entries((rig.skins ?? {}) as Record<string, Record<string, unknown>>).map(([name, skin]) => [
          name,
          `bones=[${((skin.bones ?? []) as string[]).join(', ')}] ik=[${((skin.ik ?? []) as string[]).join(', ')}]`,
        ]),
      );
    const fromFile = sharedTrip === null ? {} : sourceLists(sharedTrip.a.skeletonText);
    const fromSpec = sharedTrip === null ? {} : specLists(sharedTrip.rig);
    const shared = Object.entries(fromFile).filter(([, lists]) => lists.includes('pauldron'));
    const refusedFindings = (sharedTrip?.findings ?? []).filter((f) => f.code === 'SPEC_REFUSED');
    const writeProbes = [
      ...tripRows,
      ...(shared.length === 2 ? [] : [`${shared.length} skin(s) in the source name the bone, and this case needs two`]),
      ...shared
        .filter(([name, lists]) => fromSpec[name] !== lists)
        .map(([name, lists]) => `the spec writes skin "${name}" as ${fromSpec[name] ?? '(absent)'} and the file says ${lists}`),
      ...refusedFindings.map((f) => `SPEC_REFUSED: ${f.detail}`),
      ...(sharedTrip?.findings ?? []).filter((f) => f.kind === 'blocker').map((f) => `a blocker remains: ${f.code} ${f.where}`),
    ];
    const writeHeld = writeProbes.length === 0;
    say(
      'IG49_THE_DECOMPILED_SPEC_CARRIES_A_MEMBER_LIST_TWO_SKINS_SHARE_AND_RIGCS_OWN_PARSER_TAKES_IT',
      writeHeld,
      probeDetail(
        writeHeld,
        writeProbes,
        `the source's two variants read ${shared.map(([name, lists]) => `"${name}" ${lists}`).join(' and ')}, the ` +
          `written rig spec says the same of both, and ${sharedTrip?.findings.length ?? 0} finding(s) came back with no ` +
          'SPEC_REFUSED among them',
        (count) => `${count} thing(s) the decompiled spec did not do:`,
      ),
      'the card\'s own blocker, and the reason it is worth a case of its own: the decompiler was never wrong here — ' +
        'it wrote both lists — and the round trip still ended in `BLOCK SPEC_REFUSED` because `parseRigSpec` ' +
        'refused what `ingest` had faithfully written. So the clause that matters is the absence of that finding ' +
        'beside the lists, not either one alone',
    );

    const rebuiltLists = sharedTrip === null ? {} : sourceLists(sharedTrip.b.skeletonText);
    const identical = sharedTrip !== null && sharedTrip.a.skeletonText === sharedTrip.b.skeletonText;
    const paths = sharedTrip === null ? [] : differingJsonPaths(JSON.parse(sharedTrip.a.skeletonText), JSON.parse(sharedTrip.b.skeletonText));
    const rebuildProbes = [
      ...tripRows,
      ...(identical ? [] : [`${paths.length} differing field path(s): ${paths.join('; ')}`]),
      ...(sharedTrip !== null && sharedTrip.a.atlasText === sharedTrip.b.atlasText ? [] : ['the rebuilt atlas differs']),
      ...shared
        .filter(([name, lists]) => rebuiltLists[name] !== lists)
        .map(([name, lists]) => `the rebuild emits skin "${name}" as ${rebuiltLists[name] ?? '(absent)'} and the source says ${lists}`),
    ];
    const rebuildHeld = rebuildProbes.length === 0;
    say(
      'IG50_THE_REBUILD_PUTS_THE_SHARED_NAME_BACK_IN_BOTH_SKINS_AND_THE_FILE_IS_THE_ONE_IT_WAS_READ_FROM',
      rebuildHeld,
      probeDetail(
        rebuildHeld,
        rebuildProbes,
        `skeleton.json ${sharedTrip?.a.skeletonText.length ?? 0} B identical, skeleton.atlas identical, 0 differing field ` +
          `paths, and the two variants come back as ${shared.map(([name]) => `"${name}" ${rebuiltLists[name]}`).join(' and ')}`,
        (count) => `${count} thing(s) the rebuild lost:`,
      ),
      'byte identity is the contract this suite is built on, and the member lists are read back beside it because ' +
        'identity alone would also be satisfied by a rebuild that dropped the lists from BOTH files — the source ' +
        'is one rigc emitted, so a drop on the emit side would move the reference with the measurement',
    );
  }
}
