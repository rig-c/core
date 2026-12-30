import { mkdirSync, writeFileSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { floorProbes } from '../../support/floor-probes.ts';
import { harnessTemp } from '../../support/harness-temp.ts';
import { differingJsonPaths } from '../../support/ingest-json.ts';
import { packageVersion } from '../../support/package-version.ts';
import { writeProbeRig } from '../../support/probe-rig.ts';
import { probeDetail } from '../../support/report.ts';
import { inheritChainRig, inheritChainMotion } from '../../support/rig-fixture-variants.ts';
import { writeSeriesProbe, buildSeriesProbe, SERIES_COUNT } from '../../support/series-probe.ts';
import { validate } from '../../support/supplier-journal.ts';
import { compile } from '../../../src/compile.ts';
import { ingest, INGEST_VOCABULARY } from '../../../src/ingest.ts';
import { modelDocument } from '../../../src/model.ts';
import { CHANNELS_BY_KIND } from '../../../src/timelines.ts';
import { type Say } from './round-trip.ts';

export function runInheritAndSeries(say: Say): void {
  // --- IG63/IG64: the bone `inherit` timeline (issue #733) ------------------
  //
  // IG63 is the card's own shape on a generated file: a chain rigc builds, with
  // an `inherit` timeline written INTO the emitted file the way an editor would
  // — so the file is one the branch point could not have produced — then read,
  // rebuilt, and compared byte for byte against itself.
  {
    const chainDirs = writeProbeRig(inheritChainRig());
    const chainMotion = join(chainDirs.dir, 'probe.motion.json');
    writeFileSync(chainMotion, `${JSON.stringify(inheritChainMotion(null), null, 2)}\n`);
    const plainChain = compile({ rigPath: chainDirs.rigPath, motionPath: chainMotion, outDir: chainDirs.outDir, imagesDir: chainDirs.dir });
    const packDir = mkdtempSync(join(harnessTemp(), 'rigc-inherittrack-'));
    writeFileSync(join(packDir, 'skeleton.atlas'), plainChain.atlasText);
    const plantedKeys = [
      { time: 0.5, inherit: 'noScale' },
      { time: 1, inherit: 'onlyTranslation' },
    ];
    const forgedChain = JSON.parse(plainChain.skeletonText) as { animations: Record<string, { bones: Record<string, unknown> }> };
    forgedChain.animations.swap.bones.lower = { inherit: plantedKeys };
    const forgedText = `${JSON.stringify(forgedChain, null, 2)}\n`;
    const read = ingest(JSON.parse(forgedText), { name: 'static_probe', art: 'none', source: 'skeleton.json', version: packageVersion() });
    const specDir = join(packDir, 'S');
    mkdirSync(specDir, { recursive: true });
    writeFileSync(join(specDir, 'rig.json'), `${JSON.stringify(read.rig, null, 2)}\n`);
    writeFileSync(join(specDir, 'motion.json'), `${JSON.stringify(read.motion, null, 2)}\n`);
    let rebuiltText: string | null = null;
    let rebuildRefusal = '';
    try {
      rebuiltText = compile({
        rigPath: join(specDir, 'rig.json'),
        motionPath: join(specDir, 'motion.json'),
        outDir: join(packDir, 'B'),
        atlasInPath: join(packDir, 'skeleton.atlas'),
      }).skeletonText;
    } catch (err) {
      rebuildRefusal = (err as Error).message;
    }
    const carriedTrack = ((read.motion as unknown as { animations: Record<string, { tracks: Array<Record<string, unknown>> }> }).animations.swap?.tracks ?? []).find(
      (track) => track.bone === 'lower' && track.property === 'inherit',
    );
    const blockers = read.findings.filter((f) => f.kind === 'blocker');
    const tripProbes = [
      ...blockers.map((f) => `ingest recorded a blocker: ${f.code}: ${f.where} — ${f.detail}`),
      ...(carriedTrack === undefined ? ['the written motion spec has no inherit track on bone "lower"'] : []),
      ...(rebuiltText === null ? [`the decompiled specs did not build: ${rebuildRefusal}`] : []),
      ...(rebuiltText !== null && rebuiltText !== forgedText
        ? [`the rebuild differs from the file it was read from at ${differingJsonPaths(JSON.parse(forgedText), JSON.parse(rebuiltText)).join('; ')}`]
        : []),
      ...(plainChain.skeletonText === forgedText ? ['the planted file is the unplanted one, so this measured nothing'] : []),
    ];
    const tripHeld = tripProbes.length === 0;
    say(
      'IG63_A_FILE_KEYING_A_BONES_INHERIT_MODE_INGESTS_AND_REBUILDS_BYTE_FOR_BYTE',
      tripHeld,
      probeDetail(
        tripHeld,
        tripProbes,
        `an inherit timeline of ${plantedKeys.length} key(s) written into a built chain: ${blockers.length} blocker(s), ` +
          `carried as ${JSON.stringify(carriedTrack?.keys ?? null)}, and the rebuild is the file it was read from ` +
          `(${forgedText.length} B identical)`,
        (count) => `${count} thing(s) the round trip did not do:`,
      ),
      'issue #733: the one rig of the exam that keyed `inherit` ingested to one blocker, `BONE_TIMELINE`, and its ' +
        'rebuild played nothing there. The contract `ingest` states is byte identity, so the plant is written into ' +
        'the FILE rather than into a spec — a spec-side plant would have been built by the same compiler it checks',
    );

    // IG64 — no bone timeline the format has is one the motion spec lacks, on
    // either side of the tool, and neither side has one the format lacks.
    const catalogue = Object.keys(CHANNELS_BY_KIND.bone);
    const carried = [...INGEST_VOCABULARY.boneTracks];
    writeFileSync(
      chainMotion,
      `${JSON.stringify({ ...inheritChainMotion(null), animations: { swap: { duration: 1, loop: false, tracks: [{ bone: 'lower', property: 'wobble', keys: [{ t: 0, v: [0] }] }] } } }, null, 2)}\n`,
    );
    let listed = '';
    try {
      compile({ rigPath: chainDirs.rigPath, motionPath: chainMotion, outDir: chainDirs.outDir, imagesDir: chainDirs.dir });
    } catch (err) {
      listed = /\(it has: ([^)]*)\)/.exec((err as Error).message)?.[1] ?? '';
    }
    const compiled = listed.split(/,\s*/).filter(Boolean);
    const sides: Array<[string, string[]]> = [
      ['the compiler (the list its refusal prints)', compiled],
      ["ingest (`INGEST_VOCABULARY.boneTracks`)", carried],
    ];
    const vocabularyProbes = [
      ...sides.flatMap(([side, names]) => [
        ...catalogue.filter((name) => !names.includes(name)).map((name) => `${side} has no track for the format's bone timeline "${name}"`),
        ...names.filter((name) => !catalogue.includes(name)).map((name) => `${side} names "${name}", which the format's catalogue does not have`),
      ]),
      ...floorProbes([[compiled.length, 1, `${compiled.length} name(s) read off the compiler's refusal`]], 'a refusal the reader could not parse would make every clause above vacuous'),
    ];
    const vocabularyHeld = vocabularyProbes.length === 0;
    say(
      'IG64_EVERY_BONE_TIMELINE_THE_FORMAT_HAS_IS_A_TRACK_ON_BOTH_SIDES_OF_THE_TOOL',
      vocabularyHeld,
      probeDetail(
        vocabularyHeld,
        vocabularyProbes,
        `the format's bone catalogue (\`CHANNELS_BY_KIND.bone\` in src/timelines.ts) is [${catalogue.join(', ')}]; the ` +
          `compiler prints the same ${compiled.length} and ingest carries the same ${carried.length}, so the ` +
          '`BONE_TIMELINE` blocker is left with no timeline the runtime plays',
        (count) => `${count} name(s) the three lists disagree on:`,
      ),
      'the blocker\'s sentence names what the spec HAS, and it could name all of them while the format still had ' +
        'one more — which is exactly where it stood with `inherit`. The catalogue is the validator\'s, read off ' +
        '`SkeletonJson`\'s own switch, and it is compared against both halves of the tool rather than against a ' +
        'number, so the next timeline 4.x adds turns this red on whichever side forgot it',
    );
  }

  // --- IG65–IG67: a numbered series and the track that steps it (issue #729) --
  //
  // On the branch point the forged file below ingested to two blockers,
  // `ATTACHMENT_SEQUENCE` and `ATTACHMENT_TIMELINE`, and exited 1: the rebuild
  // drew the one region `path` names — which the atlas does not have — and
  // played nothing. What changed is that both are the ordinary carrying path;
  // IG67 is what says the two codes are still reachable, and by what.
  {
    const seriesIngest = { name: 'series_probe', art: 'loose' as const, source: 'skeleton.json', version: '0' };
    const seriesKeys = [{ t: 0, mode: 'loop', delay: 0.1 }, { t: 0.5, mode: 'pingpong', index: 1, delay: 0.1 }];
    const probe = writeSeriesProbe({ x: 3 }, seriesKeys);
    const source = buildSeriesProbe(probe).built;
    const read = source === null ? null : ingest(JSON.parse(source.skeletonText), seriesIngest);
    const rigEntry = (read?.rig as unknown as { skins?: Record<string, Record<string, Record<string, Record<string, unknown>>>> } | undefined)?.skins?.default?.glint?.glint;
    const motionTrack = (read?.motion as unknown as { animations?: Record<string, { sequence?: unknown[] }> } | undefined)?.animations?.spark?.sequence;
    const blocked = (read?.findings ?? []).filter((f) => f.code === 'ATTACHMENT_SEQUENCE' || f.code === 'ATTACHMENT_TIMELINE');
    const carriedProbes = [
      ...(source === null ? ['the series probe did not compile, so nothing was ingested'] : []),
      ...blocked.map((f) => `${f.kind} ${f.code} @ ${f.where}: ${f.detail}`),
      // As the FILE states them, and the file is the build's: it leaves out the
      // block's `start: 1` and the second key's `delay` (the first key's, the
      // parser's `lastDelay`) because the 4.3 parser reads both the same way
      // without them (issue #716) — so neither is in the specs either.
      ...(JSON.stringify(rigEntry) === JSON.stringify({ path: 'glint_', width: 16, height: 16, x: 3, sequence: { count: SERIES_COUNT, digits: 4 } })
        ? []
        : [`the rig spec's entry is ${JSON.stringify(rigEntry)}`]),
      ...(JSON.stringify(motionTrack) ===
      JSON.stringify([{ slot: 'glint', attachment: 'glint', keys: [seriesKeys[0], { t: 0.5, mode: 'pingpong', index: 1 }] }])
        ? []
        : [`the motion spec's sequence family is ${JSON.stringify(motionTrack)}`]),
    ];
    const carriedHeld = carriedProbes.length === 0;
    say(
      'IG65_A_SEQUENCE_BLOCK_AND_ITS_TIMELINE_ARE_CARRIED_AS_THE_FILE_STATES_THEM_WITH_NO_IMAGE',
      carriedHeld,
      probeDetail(
        carriedHeld,
        carriedProbes,
        `rig spec: ${JSON.stringify(rigEntry)}; motion spec: ${JSON.stringify(motionTrack)}; ` +
          `${read?.findings.length ?? 0} finding(s), none of them ATTACHMENT_SEQUENCE or ATTACHMENT_TIMELINE`,
        (count) => `${count} thing(s) the carry did not do:`,
      ),
      'no `image` on a loose route is the half a copy of the region branch would get wrong: `carryArt` names the ' +
        'PNG after the region the attachment resolves, and a series resolves `count` regions — `glint_.png` is a ' +
        'file nobody has, and the rig spec refuses an image beside a sequence by name. Each key field is carried ' +
        'only where the file wrote it, because each has a parser default the rebuild must not restate',
    );

    let rebuilt: string | null = null;
    let rebuildRefusal = '';
    let rebuildFailures: string[] = [];
    if (read !== null && source !== null) {
      const specDir = join(probe.dirs.dir, 'S');
      mkdirSync(specDir, { recursive: true });
      writeFileSync(join(specDir, 'rig.json'), `${JSON.stringify(read.rig, null, 2)}\n`);
      writeFileSync(join(specDir, 'motion.json'), `${JSON.stringify(read.motion, null, 2)}\n`);
      try {
        const outDir = join(probe.dirs.dir, 'B');
        const built = compile({ rigPath: join(specDir, 'rig.json'), motionPath: join(specDir, 'motion.json'), outDir, imagesDir: probe.dirs.dir });
        rebuilt = built.skeletonText;
        rebuildFailures = validate({
          skeletonText: built.skeletonText,
          atlasText: built.atlasText,
          atlasDir: outDir,
          declaredDurations: built.declaredDurations,
          modelText: modelDocument(built.model, built.skeletonText, built.atlasText),
          rig: built.rig,
          profile: 'spine',
        }).failures.map((f) => `${f.assertion}: ${f.detail}`);
      } catch (err) {
        rebuildRefusal = (err as Error).message;
      }
    }
    const tripProbes = [
      ...(rebuildRefusal ? [`the rebuild was refused: ${rebuildRefusal}`] : []),
      ...(rebuilt === null || source === null || rebuilt === source.skeletonText
        ? []
        : [`the rebuild differs at ${differingJsonPaths(JSON.parse(source.skeletonText), JSON.parse(rebuilt)).join('; ')}`]),
      ...rebuildFailures.map((failure) => `the rebuild is refused at the gate: ${failure}`),
      ...(rebuilt === null && !rebuildRefusal ? ['nothing was rebuilt'] : []),
    ];
    const tripHeld = tripProbes.length === 0;
    say(
      'IG66_A_SERIES_REBUILDS_FROM_WHAT_INGEST_READ_BYTE_FOR_BYTE_AND_GATES_GREEN',
      tripHeld,
      probeDetail(
        tripHeld,
        tripProbes,
        `${source?.skeletonText.length ?? 0} B out, ingested, rebuilt from the loose frames: byte for byte, 0 gate failure(s)`,
        (count) => `${count} thing(s) the round trip did not do:`,
      ),
      'the contract `IG00` holds every other rig to, on the construct this landing adds — and `IG00[overlay_probe]` ' +
        'is the same claim over `--atlas-in`, since that fixture carries the series too. Loose here, because the ' +
        'loose route is the one where a frame has to be FOUND by its name rather than handed over by a pack',
    );

    type Tree = { [key: string]: Tree } & Record<string, unknown>;
    const planted = JSON.parse(source?.skeletonText ?? '{}') as Tree & { skins?: Tree[] };
    const plantedBlock = planted.skins?.[0]?.attachments?.glint?.glint?.sequence;
    if (plantedBlock !== undefined) delete plantedBlock.count;
    const perAttachment = planted.animations?.spark?.attachments?.default?.glint?.glint;
    if (perAttachment !== undefined) perAttachment.sequnce = perAttachment.sequence;
    const plantedRead = source === null ? null : ingest(planted, seriesIngest);
    const sequenceBlock = plantedRead?.findings.find((f) => f.code === 'ATTACHMENT_SEQUENCE');
    const timelineBlock = plantedRead?.findings.find((f) => f.code === 'ATTACHMENT_TIMELINE');
    const reachProbes = [
      ...(sequenceBlock?.kind === 'blocker' && sequenceBlock.detail.includes('states no `count`, and `readSequence` reads 0')
        ? []
        : [`a block with no count: ${sequenceBlock ? `${sequenceBlock.kind} ${sequenceBlock.detail}` : 'no ATTACHMENT_SEQUENCE'}`]),
      ...(timelineBlock?.kind === 'blocker' &&
      timelineBlock.detail.includes('timeline "sequnce" is not an attachment timeline the format has')
        ? []
        : [`a timeline called "sequnce": ${timelineBlock ? `${timelineBlock.kind} ${timelineBlock.detail}` : 'no ATTACHMENT_TIMELINE'}`]),
    ];
    const reachHeld = reachProbes.length === 0;
    say(
      'IG67_BOTH_CODES_ARE_STILL_REACHED_BY_A_FILE_THE_RUNTIME_READS_AS_SOMETHING_ELSE',
      reachHeld,
      probeDetail(
        reachHeld,
        reachProbes,
        `${sequenceBlock?.code}: ${sequenceBlock?.detail}\n          ${timelineBlock?.code}: ${timelineBlock?.detail}`,
        (count) => `${count} code(s) that went unreached or unexplained:`,
      ),
      'retiring a code is a claim that nothing reaches it, and both are still reached — by measurement, not by ' +
        'keeping them: a block with no `count` loads a series of no region (`readSequence` reads 0), and ' +
        '`readAnimation` tests an attachment timeline for "deform" and "sequence" and ignores every other name, so ' +
        'a misspelt one plays nothing in any player. Each detail says which of those it is',
    );
  }
}
