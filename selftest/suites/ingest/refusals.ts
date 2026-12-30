import { writeFileSync, readFileSync, existsSync, mkdtempSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { refusalOf } from '../../support/build-probes.ts';
import { harnessTemp } from '../../support/harness-temp.ts';
import { probeDetail } from '../../support/report.ts';
import { ROOT } from '../../support/root.ts';
import { runCli } from '../../support/run-cli.ts';
import { type IngestFinding, ingest, INGEST_VOCABULARY, INGEST_GUTTERS, IngestSpecRefused } from '../../../src/ingest.ts';
import { findingCodeRows, INGEST_PAGE } from './stage-and-findings.ts';
import { type Say } from './round-trip.ts';
import type { RoundTrips } from './round-trip-cases.ts';

export function runRefusals(say: Say, { probeTrip }: RoundTrips): void {
  // --- IG27/IG28: two blocker details brought to SLOT_TIMELINE's shape -------
  //
  // `SLOT_TIMELINE` names what a slot track may be — *"a slot track is attachment
  // or rgba and nothing else, so the rebuild plays nothing here"* — and its two
  // neighbours stopped at the object: *"timeline "x" is not in the motion spec"*,
  // *"group "x" is not one readAnimation reads"*. Object and value found, no
  // value required (issue #675). Both plants were a name the RUNTIME plays, which
  // is the half that made them worth a sentence: a reader who met one was
  // holding a file that works and a rebuild that would not.
  //
  // ⚠️ The bone half no longer can be. Its plant was `inherit`, the eleventh case
  // of the runtime's bone switch, and since issue #733 the motion spec carries
  // it — so there is no bone timeline left that the runtime plays and the spec
  // lacks, and the blocker is reachable only for a name the PARSER throws on
  // (`Invalid timeline type for a bone`), the same position #593 left
  // `PHYSICS_TIMELINE` in. What this still measures is the half that does not
  // depend on the plant: the sentence names every track the family admits.
  {
    const unplayedBoneTimeline = 'wobble';
    const forgedBone = JSON.parse(probeTrip.a.skeletonText) as Record<string, unknown>;
    const boneTimelines = ((forgedBone.animations as Record<string, Record<string, unknown>>).everything.bones ??
      {}) as Record<string, Record<string, unknown>>;
    const boneName = Object.keys(boneTimelines)[0] ?? '';
    if (boneName !== '') boneTimelines[boneName][unplayedBoneTimeline] = [{ time: 0, value: 1 }];
    const boneResult = ingest(forgedBone, { name: 'p', art: 'none', source: 's.json', version: '0' });
    const boneFindings = boneResult.findings.filter((f) => f.code === 'BONE_TIMELINE');
    const boneDetail = boneFindings[0]?.detail ?? '';
    const boneMissing = INGEST_VOCABULARY.boneTracks.filter((track) => !new RegExp(`\\b${track}\\b`).test(boneDetail));
    const boneProbes = [
      ...(boneName === '' ? ['the probe keys no bone timeline at all, so there is nowhere to plant one'] : []),
      ...(boneFindings.length === 1 ? [] : [`${boneFindings.length} BONE_TIMELINE finding(s), not 1`]),
      ...(boneFindings.every((f) => f.kind === 'blocker') ? [] : ['a BONE_TIMELINE finding is not a `blocker`']),
      ...(boneFindings.every((f) => f.where.includes(boneName) && f.where.includes(unplayedBoneTimeline))
        ? []
        : [`the finding's \`where\` does not name bone "${boneName}" and the timeline`]),
      ...(boneMissing.length === 0 ? [] : [`the detail does not name ${boneMissing.join(', ')} — the track(s) the family admits`]),
      ...(probeTrip.findings.some((f) => f.code === 'BONE_TIMELINE')
        ? ['the unplanted probe raises a BONE_TIMELINE of its own, so this plant proves nothing']
        : []),
    ];
    const boneHeld = boneProbes.length === 0;
    say(
      'IG27_A_BONE_TIMELINE_THE_SPEC_HAS_NO_TRACK_FOR_IS_REFUSED_WITH_THE_TRACKS_IT_DOES_HAVE',
      boneHeld,
      probeDetail(
        boneHeld,
        boneProbes,
        `a "${unplayedBoneTimeline}" timeline planted on bone "${boneName}": ${boneFindings.length} BONE_TIMELINE blocker at ` +
          `${boneFindings[0]?.where ?? '(nowhere)'}, naming all ${INGEST_VOCABULARY.boneTracks.length} bone ` +
          `track(s)\n          ${boneDetail}`,
        (count) => `${count} thing(s) the refusal did not do:`,
      ),
      'the plant was `inherit` until issue #733 carried it, because it was the eleventh case of the runtime\'s own ' +
        'bone switch and the motion spec had ten; now the spec has all eleven and a name nothing plays is the only ' +
        'one left to plant. The old sentence told the reader only that something was "not in the motion spec". ' +
        'What the family admits is the value REQUIRED, which is ' +
        'the third of a failure detail this one was missing — and it is read off `BONE_TRACKS` rather than typed, ' +
        'so a track added to the spec reaches the message without anybody editing it',
    );

    const forgedGroup = JSON.parse(probeTrip.a.skeletonText) as Record<string, unknown>;
    (forgedGroup.animations as Record<string, Record<string, unknown>>).everything.drawOrderFolder = [];
    const groupResult = ingest(forgedGroup, { name: 'p', art: 'none', source: 's.json', version: '0' });
    const groupFindings = groupResult.findings.filter((f) => f.code === 'ANIMATION_GROUP');
    const groupDetail = groupFindings[0]?.detail ?? '';
    const groupMissing = INGEST_VOCABULARY.animationGroups.filter((group) => !new RegExp(`\\b${group}\\b`).test(groupDetail));
    const groupProbes = [
      ...(groupFindings.length === 1 ? [] : [`${groupFindings.length} ANIMATION_GROUP finding(s), not 1`]),
      ...(groupFindings.every((f) => f.kind === 'blocker') ? [] : ['an ANIMATION_GROUP finding is not a `blocker`']),
      ...(groupDetail.includes('drawOrderFolder') ? [] : ['the detail does not name the group that was planted']),
      ...(groupMissing.length === 0 ? [] : [`the detail does not name ${groupMissing.join(', ')} — the group(s) the family admits`]),
      ...(/readAnimation/.test(groupDetail)
        ? ['the detail still claims the parser does not read the group, which is what made it wrong']
        : []),
      ...(probeTrip.findings.some((f) => f.code === 'ANIMATION_GROUP')
        ? ['the unplanted probe raises an ANIMATION_GROUP of its own, so this plant proves nothing']
        : []),
    ];
    const groupHeld = groupProbes.length === 0;
    say(
      'IG28_AN_ANIMATION_GROUP_THE_SPEC_CANNOT_CARRY_IS_REFUSED_WITH_THE_GROUPS_IT_DOES_CARRY',
      groupHeld,
      probeDetail(
        groupHeld,
        groupProbes,
        `a "drawOrderFolder" group planted on the probe's animation: ${groupFindings.length} ANIMATION_GROUP ` +
          `blocker, naming all ${INGEST_VOCABULARY.animationGroups.length} group(s) the spec carries` +
          `\n          ${groupDetail}`,
        (count) => `${count} thing(s) the refusal did not do:`,
      ),
      'the plant is the measurement that made this a defect rather than a thin sentence. The old detail said the ' +
        'group "is not one readAnimation reads" — and `SkeletonJson.readAnimation` reads `drawOrderFolder` and ' +
        'builds a `DrawOrderFolderTimeline` from it, so on the one group an export can realistically carry the ' +
        'sentence told an author the runtime ignores something it plays. The claim that survives is the one about ' +
        'the spec, and the clause refusing the old wording is what keeps it from coming back',
    );
  }

  // --- IG29–IG31: a name under two kinds, and the refusal that was silent ----
  //
  // Two halves of issue #692, both measured on the probe's own emitted skeleton
  // so neither needs the corpus:
  //
  //   IG29  a name under two kinds       carried, because Spine's namespace is per kind
  //   IG30  a spec the parser refuses    a coded BLOCK finding and a findings.json on disk
  //   IG31  what the refusal carries     the specs it was given, and the page that names the code
  //
  // 🚨 The second is the sharper one. `parseRigSpec` threw out through `ingest()`
  // itself, so the run exited 1 with no line, no code and **no `findings.json`
  // written at all** — the one exit in this command whose reason the finding
  // codes could not count, and the four production skeletons that took it were
  // read by a census as refused for no stated reason.
  {
    const forgedKinds = JSON.parse(probeTrip.a.skeletonText) as Record<string, unknown>;
    const kindList = forgedKinds.constraints as Array<Record<string, unknown>>;
    // The probe's transform constraint, given an IK chain of the same name — the
    // studio naming behind the card, where the chain and the transform
    // constraint that follows it are one name. Valid Spine: `findConstraint`
    // resolves by name AND type.
    const sharedName = String(kindList.find((c) => c.type === 'transform')?.name ?? '');
    kindList.push({ name: sharedName, type: 'ik', bones: ['spring'], target: 'aim' });
    const kindsRefusal = refusalOf(() => ingest(forgedKinds, { name: 'p', art: 'none', source: 's.json', version: '0' }));
    const kindsResult = kindsRefusal === null ? ingest(forgedKinds, { name: 'p', art: 'none', source: 's.json', version: '0' }) : null;
    const carried = (kindsResult?.rig.constraints ?? [])
      .filter((c) => c.name === sharedName)
      .map((c) => `${c.type} "${c.name}"`)
      .sort();
    const newBlockers = (kindsResult?.findings ?? [])
      .filter((f) => f.kind === 'blocker' && !probeTrip.findings.some((had) => had.code === f.code && had.where === f.where))
      .map((f) => `${f.code}: ${f.where}`);
    const kindsProbes = [
      ...(sharedName === '' ? ['the probe declares no transform constraint, so there is no name to share'] : []),
      ...(kindsRefusal === null ? [] : [`ingest refused the forged skeleton: ${kindsRefusal}`]),
      ...(carried.join(', ') === `ik "${sharedName}", transform "${sharedName}"`
        ? []
        : [`the written rig spec carries [${carried.join(', ')}] under that name, not one constraint of each kind`]),
      ...(newBlockers.length === 0 ? [] : [`the forgery raised ${newBlockers.length} new blocker(s): ${newBlockers.join('; ')}`]),
    ];
    const kindsHeld = kindsProbes.length === 0;
    say(
      'IG29_A_SKELETON_THAT_CARRIES_ONE_NAME_UNDER_TWO_KINDS_INGESTS_AND_THE_SPEC_HOLDS_BOTH',
      kindsHeld,
      probeDetail(
        kindsHeld,
        kindsProbes,
        `an ik constraint named "${sharedName}" planted beside the transform constraint of that name: the rig ` +
          `spec carries [${carried.join(', ')}] and the run raises no blocker it did not raise before`,
        (count) => `${count} thing(s) the decompiler did not do:`,
      ),
      'the shape that made the card, from the direction `ingest` meets it: the rig spec kept one namespace over ' +
        'the whole constraints array and the format keeps one per kind, so a skeleton the runtime plays had no ' +
        'spec at all — and the refusal arrived as a `CompileError` from the parser rather than as a finding. ' +
        'What is read is the WRITTEN spec, because a decompiler that carried one of the pair and dropped the ' +
        'other would exit 0 just as quietly',
    );

    // A shape the format holds and the rig spec cannot say: a constraint that is
    // `skinRequired` and that no skin lists. The runtime loads it — it is simply
    // inactive under every skin — and `parseRigSpec` refuses it by name, so it
    // is the plant this pair needs and it is not invented for the occasion.
    const forgedRefusal = JSON.parse(probeTrip.a.skeletonText) as Record<string, unknown>;
    const refusedConstraint = (forgedRefusal.constraints as Array<Record<string, unknown>>)[0];
    refusedConstraint.skin = true;
    let refusedFindings: IngestFinding[] = [];
    let refusedSpecs: { rig: unknown; motion: unknown } | null = null;
    let refusedThrown = 'nothing was thrown';
    try {
      ingest(forgedRefusal, { name: 'p', art: 'none', source: 's.json', version: '0' });
    } catch (err) {
      refusedThrown = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
      if (err instanceof IngestSpecRefused) {
        refusedFindings = err.findings;
        refusedSpecs = { rig: err.rig, motion: err.motion };
      }
    }
    const refusedCoded = refusedFindings.filter((f) => f.code === 'SPEC_REFUSED');
    // The same run through the CLI, because the file on disk is the half a
    // library call cannot reach and the half the census reads.
    const cliRoot = mkdtempSync(join(harnessTemp(), 'rigc-ingest-refused-'));
    const cliSkeleton = join(cliRoot, 'skeleton.json');
    writeFileSync(cliSkeleton, JSON.stringify(forgedRefusal));
    const cliOut = join(cliRoot, 'specs');
    const cliRun = runCli(['ingest', cliSkeleton, '--out', cliOut, '--art', 'none']);
    const writtenFindings = existsSync(join(cliOut, 'findings.json'))
      ? (JSON.parse(readFileSync(join(cliOut, 'findings.json'), 'utf8')) as IngestFinding[])
      : null;
    const refusedProbes = [
      ...(refusedCoded.length === 1 ? [] : [`${refusedCoded.length} SPEC_REFUSED finding(s) from the library call, not 1`]),
      ...(refusedCoded.every((f) => f.kind === 'blocker') ? [] : ['the SPEC_REFUSED finding is not a `blocker`']),
      ...(refusedCoded.some((f) => f.detail.includes(String(refusedConstraint.name)) && f.detail.includes('"skin": true'))
        ? []
        : [`the detail does not carry the parser's own sentence: ${JSON.stringify(refusedCoded[0]?.detail ?? refusedThrown)}`]),
      ...(cliRun.status === 1 ? [] : [`the CLI exited ${String(cliRun.status)}, not 1`]),
      ...(cliRun.stdout.includes(`${INGEST_GUTTERS.blocker} SPEC_REFUSED`) ? [] : ['the run printed no `BLOCK SPEC_REFUSED` line']),
      ...(writtenFindings === null
        ? ['no findings.json was written at all']
        : writtenFindings.some((f) => f.code === 'SPEC_REFUSED')
          ? []
          : ['findings.json was written and does not carry the code']),
      ...(probeTrip.findings.some((f) => f.code === 'SPEC_REFUSED')
        ? ['the unplanted probe raises a SPEC_REFUSED of its own, so this plant proves nothing']
        : []),
    ];
    const refusedHeld = refusedProbes.length === 0;
    say(
      'IG30_A_SPEC_THE_PARSERS_REFUSE_IS_A_CODED_BLOCKER_AND_A_FINDINGS_FILE_ON_DISK',
      refusedHeld,
      probeDetail(
        refusedHeld,
        refusedProbes,
        `\`"skin": true\` planted on constraint "${String(refusedConstraint.name)}": ${refusedCoded.length} ` +
          `SPEC_REFUSED blocker, CLI exit ${String(cliRun.status)}, ${writtenFindings?.length ?? 0} finding(s) in ` +
          `findings.json\n          ${refusedCoded[0]?.detail ?? refusedThrown}`,
        (count) => `${count} thing(s) the refusal did not do:`,
      ),
      'the branch point exited 1 here with no line, no code and no findings.json — the parser\'s `CompileError` ' +
        'was the run\'s last word, which is the one exit whose reason a census of finding codes cannot see. The ' +
        'CLI half is measured as well as the library one because the file on disk is what such a census reads, ' +
        'and a code raised in memory and never written would satisfy the library clause alone',
    );

    const rigWritten = existsSync(join(cliOut, 'rig.json'))
      ? (JSON.parse(readFileSync(join(cliOut, 'rig.json'), 'utf8')) as { constraints?: Array<Record<string, unknown>> })
      : null;
    const pageRow = findingCodeRows(readFileSync(resolve(ROOT, INGEST_PAGE), 'utf8'))?.rows.get('SPEC_REFUSED');
    const carriedProbes = [
      ...(refusedSpecs === null ? [`the refusal was not an IngestSpecRefused: ${refusedThrown}`] : []),
      ...(refusedFindings.length > 1 ? [] : ['the refusal carries only its own finding, so the run\'s earlier ones were lost']),
      ...(refusedFindings.at(-1)?.code === 'SPEC_REFUSED' ? [] : ['the coded finding is not the last thing the run recorded']),
      ...(rigWritten === null
        ? ['no rig.json was written beside the finding']
        : rigWritten.constraints?.some((c) => c.name === refusedConstraint.name && c.skin === true)
          ? []
          : ['the written rig spec is not the one the parser refused — it does not carry the planted flag']),
      ...(existsSync(join(cliOut, 'motion.json')) ? [] : ['no motion.json was written beside it']),
      ...(pageRow === undefined
        ? [`${INGEST_PAGE} has no SPEC_REFUSED row`]
        : pageRow.gutters.includes(INGEST_GUTTERS.blocker)
          ? []
          : [`${INGEST_PAGE}'s SPEC_REFUSED row names gutter(s) ${pageRow.gutters.join('/')} rather than BLOCK`]),
    ];
    const carriedHeld = carriedProbes.length === 0;
    say(
      'IG31_THE_REFUSAL_CARRIES_THE_SPECS_IT_WAS_GIVEN_AND_EVERYTHING_THE_RUN_HAD_FOUND',
      carriedHeld,
      probeDetail(
        carriedHeld,
        carriedProbes,
        `${refusedFindings.length} finding(s) came back with the refusal, SPEC_REFUSED last; rig.json and ` +
          `motion.json are on disk and rig.json is the file the parser refused; ${INGEST_PAGE} carries the row ` +
          `under ${pageRow?.gutters.join('/') ?? '(no row)'}`,
        (count) => `${count} thing(s) missing from the refused run:`,
      ),
      'what makes the page\'s sentence true — *"both specs are on disk either way"* — and what makes the finding ' +
        'readable: a code with no file beside it sends a reader back to a console line that has scrolled away. ' +
        'The earlier findings are checked because a refusal that carried only its own would throw away the ' +
        'LOSS and JUDGE lines the run had already earned. `IG25` compares the page and the module as sets; this ' +
        'reads the one row, because a gutter cell is what a reader believes about the exit code',
    );
  }
}
