import { floorProbes } from '../../support/floor-probes.ts';
import { probeDetail } from '../../support/report.ts';
import {
  TOPLEVEL_CONSTRAINT_ARRAYS,
  PHYSICS_FIELDS_WHOSE_DEFAULT_MOVED,
  SPINE_GENERATIONS,
  spineGeneration,
} from '../../../src/generation.ts';
import { type IngestFinding, ingest } from '../../../src/ingest.ts';
import { type Say } from './round-trip.ts';
import type { RoundTrips } from './round-trip-cases.ts';

export function runGeneration(say: Say, { probeTrip }: RoundTrips): void {
  // --- IG41/IG42/IG43: the generation, before a field of the file is read ---
  //
  // 🚨 **Measured on the branch point, and the shape is the card's own.** The
  // probe's emit with its three constraints moved into the top-level `path` /
  // `physics` / `slider` arrays 4.2 kept them in, and one bone's `inherit`
  // spelled `transform`, ingested here: the rig spec came back with **0
  // constraints**, **no finding named them**, and the only blocker was
  // `BONE_FIELD` — about the bone key, not about the file. Reproduced on
  // `gallery/ride` (one `path` constraint, gone, 0 findings). The 3.8 spelling
  // was quieter still: one `LOSS HEADER_REDERIVED` line and exit 0.
  //
  // ⇒ So the code is about the GENERATION and the detail carries what a 4.3
  // reader loses on THIS file. One code with the generation in the sentence
  // rather than `GENERATION_<3.8|4.0|4.1|4.2>`, and the reason is `IG25` two
  // cases up: it derives its table by reading `note(` calls for a code matching
  // `[A-Z_]+`, and the page's rows are matched with `[A-Z_<>]+`. A composed code
  // would read `GENERATION_3.8` at runtime — digits and a dot, matched by
  // neither — so the call would be a `note(` the scan cannot resolve, `sites`
  // would fall below `calls`, and `IG25`'s own floor would go red for a code
  // that is invisible on both sides of the comparison it makes.
  {
    const PROBE_SPINE = String(
      ((JSON.parse(probeTrip.a.skeletonText) as { skeleton?: { spine?: unknown } }).skeleton ?? {}).spine ?? '',
    );

    /**
     * The probe's own emit rewritten into the shape a pre-4.3 export has: the
     * header's version, every constraint moved out of `constraints` into the
     * top-level array of its own kind (#706 row 1), and one bone's `inherit`
     * spelled 4.0/4.1's `transform` (row 6).
     *
     * ⚠️ Nothing is invented and nothing is deleted: `inertia` and `damping` are
     * left exactly as the compiler wrote them, so row 4's count is the file's
     * own. Every expected number below is read back off the forged file rather
     * than typed — a literal here would be this suite agreeing with itself.
     */
    const forge = (version: string, park: boolean): Record<string, unknown> => {
      const file = JSON.parse(probeTrip.a.skeletonText) as Record<string, unknown>;
      (file.skeleton as Record<string, unknown>).spine = version;
      if (!park) return file;
      for (const one of (file.constraints as Array<Record<string, unknown>> | undefined) ?? []) {
        const kind = String(one.type);
        const rest: Record<string, unknown> = { ...one };
        delete rest.type;
        const parked = (file[kind] as Array<Record<string, unknown>> | undefined) ?? [];
        parked.push(rest);
        file[kind] = parked;
      }
      delete file.constraints;
      const bones = file.bones as Array<Record<string, unknown>>;
      const renamed = bones[bones.length - 1];
      renamed.transform = renamed.inherit ?? 'noRotationOrReflection';
      delete renamed.inherit;
      return file;
    };
    const parkedIn = (file: Record<string, unknown>): Array<readonly [string, number]> =>
      TOPLEVEL_CONSTRAINT_ARRAYS.map(
        (kind) => [kind, Array.isArray(file[kind]) ? (file[kind] as unknown[]).length : 0] as const,
      ).filter(([, count]) => count > 0);
    const renamedIn = (file: Record<string, unknown>): string[] =>
      (file.bones as Array<Record<string, unknown>>).filter((bone) => bone.transform !== undefined).map((bone) => String(bone.name));
    const omittingIn = (file: Record<string, unknown>): Array<readonly [string, number]> => {
      const physics = (Array.isArray(file.physics) ? (file.physics as Array<Record<string, unknown>>) : []).concat(
        (Array.isArray(file.constraints) ? (file.constraints as Array<Record<string, unknown>>) : []).filter(
          (one) => one.type === 'physics',
        ),
      );
      return PHYSICS_FIELDS_WHOSE_DEFAULT_MOVED.map(
        (field) => [field, physics.filter((one) => one[field] === undefined).length] as const,
      ).filter(([, count]) => count > 0);
    };
    const ingestForged = (file: Record<string, unknown>): IngestFinding[] =>
      ingest(file, { name: 'p', art: 'none', source: 's.json', version: '0' }).findings;

    // IG41 — four pre-4.3 labels, each blocked by name with its own counts.
    const OLDER: ReadonlyArray<readonly [string, string]> = [
      ['3.8.99', '3.8'],
      ['4.0.33', '4.0'],
      ['4.0-from-4.1.24', '4.0'],
      ['4.2.43', '4.2'],
    ];
    const olderProbes: string[] = [];
    let olderDetail = '';
    let olderCounts = '';
    for (const [version, generation] of OLDER) {
      const file = forge(version, true);
      const findings = ingestForged(file);
      const found = findings.filter((f) => f.code === 'GENERATION_UNSUPPORTED');
      const detail = found[0]?.detail ?? '';
      const parked = parkedIn(file);
      const renamed = renamedIn(file);
      const omitting = omittingIn(file);
      const at = `${JSON.stringify(version)}:`;
      if (olderDetail === '') {
        olderDetail = detail;
        olderCounts =
          `${parked.map(([kind, count]) => `${kind} ${count}`).join(', ')}; ` +
          `bone(s) carrying transform: ${renamed.join(', ')}; ` +
          `${omitting.map(([field, count]) => `${count} omit ${field}`).join(', ') || 'no omitted physics default'}`;
      }
      olderProbes.push(
        ...(found.length === 1 ? [] : [`${at} ${found.length} GENERATION_UNSUPPORTED finding(s), not 1`]),
        ...(found.every((f) => f.kind === 'blocker') ? [] : [`${at} the finding is not a \`blocker\``]),
        ...(found.every((f) => f.where === 'skeleton.spine') ? [] : [`${at} the finding's \`where\` is not skeleton.spine`]),
        ...(detail.includes(JSON.stringify(version)) ? [] : [`${at} the detail does not quote the version string it read`]),
        ...(detail.includes(`Spine ${generation}`) ? [] : [`${at} the detail does not name the generation ${generation}`]),
        ...parked
          .filter(([kind, count]) => !detail.includes(`${kind} ${count}`))
          .map(([kind, count]) => `${at} the detail does not count the ${count} constraint(s) parked in "${kind}"`),
        ...renamed.filter((bone) => !detail.includes(bone)).map((bone) => `${at} the detail does not name bone "${bone}"`),
        ...omitting
          .filter(([field, count]) => !detail.includes(`${count} omit "${field}"`))
          .map(([field, count]) => `${at} the detail does not count the ${count} physics constraint(s) omitting "${field}"`),
        ...(findings.some((f) => f.code === 'GENERATION_UNKNOWN') ? [`${at} it ALSO raised GENERATION_UNKNOWN`] : []),
        ...floorProbes(
          [
            [parked.reduce((total, [, count]) => total + count, 0), 1, `${at} ${parked.length} top-level array(s) were planted`],
            [renamed.length, 1, `${at} ${renamed.length} bone(s) carry "transform"`],
            [omitting.reduce((total, [, count]) => total + count, 0), 1, `${at} ${omitting.length} physics default(s) are omitted`],
          ],
          'a forgery with nothing in it would let the detail say nothing and still satisfy every clause above',
        ),
      );
    }
    const olderHeld = olderProbes.length === 0;
    say(
      'IG41_A_PRE_4_3_FILE_IS_BLOCKED_BY_ITS_GENERATION_WITH_WHAT_THIS_READER_LOSES_COUNTED_ON_IT',
      olderHeld,
      probeDetail(
        olderHeld,
        olderProbes,
        `${OLDER.length} pre-4.3 label(s) — ${OLDER.map(([version, generation]) => `${version} (${generation})`).join(', ')} — ` +
          `each one blocker naming its generation and the file's own counts (${olderCounts})\n          ${olderDetail}`,
        (count) => `${count} thing(s) the blocker did not do:`,
      ),
      'the acceptance issue #706 states is that a pre-4.3 input ends in a loud coded refusal or in a read that ' +
        "applies that generation's defaults, and never in a silent drop. This is the first half; the second is " +
        'item 2 and the detail says so rather than implying the file was read. The counts are the whole of why ' +
        'the finding is worth reading — "this is 4.2 data" is a label, and "3 constraints are in arrays this ' +
        'reader does not open, one bone carries the key 4.3 renamed, one physics constraint omits a default whose ' +
        'value moved" is what the file will actually cost',
    );

    // IG42 — a string no generation matches, and a header that states none.
    const unknownFile = forge('5.0.1', true);
    const unknownFindings = ingestForged(unknownFile);
    const absentFile = forge('5.0.1', true);
    delete (absentFile.skeleton as Record<string, unknown>).spine;
    const absentFindings = ingestForged(absentFile);
    const unknownFound = unknownFindings.filter((f) => f.code === 'GENERATION_UNKNOWN');
    const absentFound = absentFindings.filter((f) => f.code === 'GENERATION_UNKNOWN');
    const unknownProbes = [
      ...(unknownFound.length === 1 ? [] : [`"5.0.1": ${unknownFound.length} GENERATION_UNKNOWN finding(s), not 1`]),
      ...(absentFound.length === 1 ? [] : [`an absent skeleton.spine: ${absentFound.length} GENERATION_UNKNOWN finding(s), not 1`]),
      ...([...unknownFound, ...absentFound].every((f) => f.kind === 'blocker') ? [] : ['a GENERATION_UNKNOWN finding is not a `blocker`']),
      ...(unknownFound[0]?.detail.includes('"5.0.1"') ? [] : ['the detail does not quote the string it could not read']),
      ...(absentFound[0]?.detail.includes('no `skeleton.spine`') ? [] : ['the detail does not say the field is absent']),
      ...SPINE_GENERATIONS.filter((generation) => !(unknownFound[0]?.detail ?? '').includes(generation)).map(
        (generation) => `the detail does not name ${generation} among the generations it knows`,
      ),
      ...([...unknownFindings, ...absentFindings].some((f) => f.code === 'GENERATION_UNSUPPORTED')
        ? ['a string no generation matches was ALSO reported as an unsupported generation, which would be a guess']
        : []),
    ];
    const unknownHeld = unknownProbes.length === 0;
    say(
      'IG42_A_VERSION_NO_GENERATION_MATCHES_AND_A_HEADER_THAT_STATES_NONE_ARE_THEIR_OWN_BLOCKER',
      unknownHeld,
      probeDetail(
        unknownHeld,
        unknownProbes,
        `"5.0.1" and an absent skeleton.spine each raise one GENERATION_UNKNOWN blocker and no ` +
          `GENERATION_UNSUPPORTED\n          ${unknownFound[0]?.detail ?? ''}`,
        (count) => `${count} thing(s) the unknown blocker did not do:`,
      ),
      'the two codes are not one code with a hole in it: an unsupported generation is a file this reader can say ' +
        'something ABOUT, and an unknown one is a file it cannot, so rounding the second into the first would be ' +
        'the guess #706 policy 1 refuses. A header that states no version at all is the same question — the data ' +
        'has to state its generation, and one that does not has not stated it',
    );

    // IG43 — the negative control, and it is the version string alone.
    const relabelled = forge(PROBE_SPINE, true);
    const relabelledFindings = ingestForged(relabelled);
    const relabelledGeneration = relabelledFindings.filter((f) => f.code.startsWith('GENERATION_'));
    const cleanGeneration = probeTrip.findings.filter((f) => f.code.startsWith('GENERATION_'));
    const negativeProbes = [
      ...(PROBE_SPINE === '' ? ["the probe's own emit states no version, so there is nothing to put back"] : []),
      ...(relabelledGeneration.length === 0
        ? []
        : [`the same file with this reader's own label still raises ${relabelledGeneration.map((f) => f.code).join(', ')}`]),
      ...(cleanGeneration.length === 0
        ? []
        : [`the unplanted probe raises ${cleanGeneration.map((f) => f.code).join(', ')}, so nothing above proves anything`]),
      ...(spineGeneration(PROBE_SPINE) === null ? [`the probe's own label ${JSON.stringify(PROBE_SPINE)} reads as no generation`] : []),
    ];
    const negativeHeld = negativeProbes.length === 0;
    say(
      'IG43_THE_SAME_FORGED_FILE_UNDER_THIS_READERS_OWN_LABEL_RAISES_NO_GENERATION_FINDING',
      negativeHeld,
      probeDetail(
        negativeHeld,
        negativeProbes,
        `the 4.2-shaped forgery with only its version put back to ${JSON.stringify(PROBE_SPINE)} raises 0 ` +
          `GENERATION_* finding(s), and so does the unplanted probe (${probeTrip.findings.length} finding(s), none of them here)`,
      ),
      'the one thing that separates this blocker from a check on the arrays is the version string, so the control ' +
        'changes the version string and nothing else — the constraints are still parked in the same file. ⚠️ Which ' +
        'is also what it does NOT claim: a file that LABELS itself 4.3 and parks its constraints anyway is read ' +
        'with them dropped and no finding, and this case deliberately asserts nothing about that, because a clause ' +
        'holding that hole open would go red the day somebody closes it',
    );
  }
}
