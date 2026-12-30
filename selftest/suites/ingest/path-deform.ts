import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildRootFor } from '../../support/build-roots.ts';
import { differingJsonPaths } from '../../support/ingest-json.ts';
import { packageVersion } from '../../support/package-version.ts';
import { probeDetail, firstFew } from '../../support/report.ts';
import { compile } from '../../../src/compile.ts';
import {
  diffSkeletons,
  diffSkeletonValues,
  movedValueMeasures,
  movedMeasures,
  movedAgnosticMeasures,
} from '../../../src/diff.ts';
import { type IngestFinding, ingest } from '../../../src/ingest.ts';
import type { CompileResult } from '../../../src/types.ts';
import { skeletonValues } from '../../../src/validate.ts';
import { type Say } from './round-trip.ts';
import type { RoundTrips } from './round-trip-cases.ts';

export function runPathDeform(say: Say, { candidates, probeTrip }: RoundTrips): void {
  // --- a deform keyed on a PATH attachment, forged (issue #696) -------------
  //
  // ⭐ Forged rather than built from a spec, and that is the whole point: until
  // this landing rigc could not WRITE such a file, so the only skeleton that
  // could exercise the reader was one produced by hand. The construct is
  // ordinary Spine 4.3 — `PathAttachment extends VertexAttachment`
  // (`attachments/PathAttachment.js:34`), and `SkeletonJson`'s deform branch
  // builds a `DeformTimeline` from `attachment.vertices` with no test of the
  // attachment's type at all — and four skeletons of a production corpus carry
  // one. The probe already has the path (`track`) and the constraint that rides
  // it, so what is added here is the timeline and nothing else.
  const forgedPath = JSON.parse(probeTrip.a.skeletonText) as Record<string, unknown>;
  const PATH_DEFORM_OFFSET = 4;
  const PATH_DEFORM_RUN = [0, 40, 0, 40];
  const forgedTimeline = {
    default: {
      // The first key is `{}`, as the editor writes it: its `time` is 0, the
      // value the parser reads in its absence, and since issue #716 the
      // emitter leaves it out too — so a forgery that spelled it would be a
      // file no rebuild reproduces, for a reason that is not the deform.
      track: { track: { deform: [{}, { time: 1, offset: PATH_DEFORM_OFFSET, vertices: PATH_DEFORM_RUN }] } },
    },
  };
  // ⚠️ Inserted where the group BELONGS and not appended, which is a property of
  // the file rather than of this fixture: `readAnimation`'s reading order puts
  // `attachments` after the constraint groups and before `drawOrder`, and the
  // editor writes it there too (`spineboy-pro`'s `hoverboard` is `slots, bones,
  // transform, attachments`). Appended last, the forgery holds the same values
  // in different bytes — measured, and it fails IG33 while every structural
  // measure reads 1.000, which is exactly the difference a byte comparison is
  // here to catch and a field walk cannot see.
  const AFTER_ATTACHMENTS = ['drawOrder', 'events'];
  const forgedAnimation = (forgedPath.animations as Record<string, Record<string, unknown>>).everything;
  const orderedAnimation: Record<string, unknown> = {};
  for (const [group, value] of Object.entries(forgedAnimation)) {
    if (orderedAnimation.attachments === undefined && AFTER_ATTACHMENTS.includes(group)) {
      orderedAnimation.attachments = forgedTimeline;
    }
    orderedAnimation[group] = value;
  }
  if (orderedAnimation.attachments === undefined) orderedAnimation.attachments = forgedTimeline;
  (forgedPath.animations as Record<string, Record<string, unknown>>).everything = orderedAnimation;
  const forgedPathText = `${JSON.stringify(forgedPath, null, 2)}\n`;
  /** Ingest the forged file and rebuild it against the pack the probe emitted. */
  const rebuildForged = (
    mutate?: (motion: Record<string, unknown>) => number,
  ): { findings: IngestFinding[]; motion: Record<string, unknown>; built: CompileResult | null; refusal: string; edits: number } => {
    const root = buildRootFor(candidates.find((c) => c.name === 'ingest_probe')?.home, 'rigc-ingest-pathdeform-');
    const specDir = join(root, 'S');
    const outDir = join(root, 'B');
    for (const dir of [specDir, outDir]) mkdirSync(dir, { recursive: true });
    const atlasPath = join(root, 'skeleton.atlas');
    writeFileSync(atlasPath, probeTrip.a.atlasText);
    const decompiled = ingest(JSON.parse(forgedPathText), {
      name: 'ingest_probe',
      art: 'none',
      source: 'skeleton.json',
      version: packageVersion(),
    });
    const motion = decompiled.motion as unknown as Record<string, unknown>;
    const edits = mutate === undefined ? 0 : mutate(motion);
    writeFileSync(join(specDir, 'rig.json'), `${JSON.stringify(decompiled.rig, null, 2)}\n`);
    writeFileSync(join(specDir, 'motion.json'), `${JSON.stringify(motion, null, 2)}\n`);
    try {
      const built = compile({
        rigPath: join(specDir, 'rig.json'),
        motionPath: join(specDir, 'motion.json'),
        outDir,
        atlasInPath: atlasPath,
      });
      return { findings: decompiled.findings, motion, built, refusal: '', edits };
    } catch (err) {
      return { findings: decompiled.findings, motion, built: null, refusal: (err as Error).message, edits };
    }
  };

  const pathTrip = rebuildForged();
  const pathTrack = ((pathTrip.motion.animations as Record<string, Record<string, unknown>>).everything.deform ??
    []) as Array<Record<string, unknown>>;
  const pathEntry = pathTrack.find((entry) => entry.slot === 'track');
  const pathKeysRead = (pathEntry?.keys ?? []) as Array<Record<string, unknown>>;
  const newBlockers = pathTrip.findings.filter(
    (f) => f.kind === 'blocker' && !probeTrip.findings.some((was) => was.code === f.code && was.where === f.where),
  );
  const ig32Probes = [
    ...firstFew(
      newBlockers.map((f) => `${f.code} at ${f.where}: ${f.detail.slice(0, 160)}`),
      'blocker(s) the forged timeline added',
    ),
    ...(pathEntry === undefined ? ['the decompiled motion spec carries no deform track on slot "track"'] : []),
    ...(pathKeysRead.length === 2 ? [] : [`the decompiled track has ${pathKeysRead.length} key(s) rather than 2`]),
    ...(pathKeysRead[1]?.offset === PATH_DEFORM_OFFSET ? [] : ['the run\'s start index did not survive the read']),
    ...(JSON.stringify(pathKeysRead[1]?.vertices) === JSON.stringify(PATH_DEFORM_RUN)
      ? []
      : [`the run came back as ${JSON.stringify(pathKeysRead[1]?.vertices)} and not ${JSON.stringify(PATH_DEFORM_RUN)}`]),
  ];
  const ig32Held = ig32Probes.length === 0;
  say(
    'IG32_A_FORGED_PATH_DEFORM_IS_READ_INTO_THE_MOTION_SPEC_WITH_ITS_START_AND_ITS_RUN',
    ig32Held,
    probeDetail(
      ig32Held,
      ig32Probes,
      `${JSON.stringify(pathEntry)} — ${pathTrip.findings.length} finding(s), none of them a blocker this timeline ` +
        'added',
    ),
    'the reader was never the half that refused a path deform, which is worth stating in a case rather than in a ' +
      'sentence: `ingest` carried this timeline before #696 exactly as it carries a mesh\'s, and the refusal was ' +
      'in the REBUILD — so a decompiled spec could be written to disk and then not compile',
  );

  const rebuiltPathText = pathTrip.built?.skeletonText ?? '';
  const pathStructure = pathTrip.built === null ? null : diffSkeletons(JSON.parse(rebuiltPathText), JSON.parse(forgedPathText));
  const pathValues =
    pathTrip.built === null
      ? []
      : diffSkeletonValues(
          skeletonValues(rebuiltPathText, pathTrip.built.atlasText),
          skeletonValues(forgedPathText, probeTrip.a.atlasText),
        );
  const pathMovedStructure = pathStructure === null ? ['(nothing built)'] : [...movedMeasures(pathStructure), ...movedAgnosticMeasures(pathStructure)];
  const pathMovedValues = movedValueMeasures(pathValues);
  const pathValuesCompared = pathValues.reduce((n, m) => n + m.total, 0);
  const deformMeasure = pathStructure?.sections
    .flatMap((s) => s.measures)
    .find((m) => m.id === 'animations.deform');
  const ig33Probes = [
    ...(pathTrip.built === null ? [`the rebuild was refused: ${pathTrip.refusal.split(': ').slice(1).join(': ')}`] : []),
    ...(pathTrip.built !== null && rebuiltPathText !== forgedPathText
      ? [
          // ⚠️ Two sentences, because an empty path list is a finding and not an
          // absence: a field walk compares key SETS, so a rebuild that moved a
          // group to another place in the object differs in bytes and in no
          // path at all. Saying "is not the forged file:" and then nothing is
          // how this case first read, and it named nothing an author could act on.
          ((paths) =>
            paths.length > 0
              ? `the rebuilt skeleton is not the forged file: ${paths.join('; ')}`
              : 'the rebuilt skeleton holds every value the forged file holds and not the same bytes, so what ' +
                'moved is the order of the keys or the spacing between them')(
            differingJsonPaths(JSON.parse(rebuiltPathText), JSON.parse(forgedPathText)),
          ),
        ]
      : []),
    ...(pathMovedStructure.length === 0 ? [] : [`structural measure(s) below 1.000: ${pathMovedStructure.join(', ')}`]),
    ...(pathMovedValues.length === 0 ? [] : [`value measure(s) below 1.000: ${pathMovedValues.join(', ')}`]),
    ...(pathValuesCompared > 0 ? [] : ['the value walk compared nothing at all, so its 1.000 is vacuous']),
  ];
  const ig33Held = ig33Probes.length === 0;
  say(
    'IG33_THE_REBUILD_OF_A_FORGED_PATH_DEFORM_IS_THE_FILE_IT_WAS_READ_FROM',
    ig33Held,
    probeDetail(
      ig33Held,
      ig33Probes,
      `skeleton.json ${rebuiltPathText.length} B identical; every structural measure 1.000 with ` +
        `${deformMeasure?.matched}/${deformMeasure?.total} on \`animations.deform\`, and ` +
        `${pathValuesCompared} value(s) compared at 1.000`,
    ),
    'the same contract IG00 holds every rig in this run to, asked of the one construct rigc could not emit — and ' +
      'held to the FILE rather than to an assertion about it, which is what makes the deform run\'s start index ' +
      'and its numbers a measurement rather than a claim',
  );

  const droppedPath = rebuildForged((motion) => {
    const animations = motion.animations as Record<string, Record<string, unknown>>;
    let dropped = 0;
    for (const animation of Object.values(animations)) {
      const tracks = animation.deform;
      if (!Array.isArray(tracks)) continue;
      const kept = (tracks as Array<Record<string, unknown>>).filter((entry) => entry.slot !== 'track');
      if (kept.length === tracks.length) continue;
      dropped += tracks.length - kept.length;
      if (kept.length === 0) delete animation.deform;
      else animation.deform = kept;
    }
    return dropped;
  });
  const droppedPaths =
    droppedPath.built === null ? [] : differingJsonPaths(JSON.parse(droppedPath.built.skeletonText), JSON.parse(forgedPathText));
  const ig34Probes = [
    ...(droppedPath.edits > 0 ? [] : ['the plant had no path deform to remove, so it checks nothing']),
    ...(droppedPath.built === null ? [`the planted rebuild was refused rather than measured: ${droppedPath.refusal}`] : []),
    ...(droppedPath.built !== null && droppedPath.built.skeletonText === forgedPathText
      ? ['the rebuild came back identical with the timeline removed, so IG33 would pass on a decompiler that drops it']
      : []),
    ...(droppedPaths.some((path) => path.includes('attachments'))
      ? []
      : [`the difference is not on an attachments timeline: ${droppedPaths.join('; ') || '(none)'}`]),
  ];
  const ig34Held = ig34Probes.length === 0;
  say(
    'IG34_A_DECOMPILER_THAT_DROPS_THE_PATH_DEFORM_IS_CAUGHT_AND_THE_TIMELINE_IS_NAMED',
    ig34Held,
    probeDetail(
      ig34Held,
      ig34Probes,
      `${droppedPath.edits} deform track(s) removed from the decompiled motion spec; the rebuild differs at ` +
        `${droppedPaths.length} path(s): ${droppedPaths.join('; ')}`,
    ),
    'IG33 is a byte comparison and a byte comparison passes for two reasons — the timeline came back, or nothing ' +
      'about it was ever written. This is which: the plant deletes the track from the decompiled spec and the ' +
      'rebuild has to notice. The edit count is half the case, for IG04\'s reason: a plant with nothing to delete ' +
      'is green and checks nothing',
  );
}
