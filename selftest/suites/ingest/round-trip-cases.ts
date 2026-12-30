import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { isIngestObject, differingJsonPaths } from '../../support/ingest-json.ts';
import { packageVersion } from '../../support/package-version.ts';
import { probeDetail } from '../../support/report.ts';
import { ROOT } from '../../support/root.ts';
import { type IngestFinding, ingest, INGEST_VOCABULARY } from '../../../src/ingest.ts';
import { PARSER_DEFAULTS, parserReading } from '../../../src/keyorder.ts';
import { type Say, type IngestTrip, atlasRegionBlocks, ingestCandidates, ingestRoundTrip } from './round-trip.ts';

/** Every construct one emitted skeleton carries, in `INGEST_VOCABULARY`'s own vocabulary. */
function ingestCensus(skeleton: Record<string, unknown>, into: Map<string, Set<string>>): void {
  const add = (family: string, value: string): void => {
    const seen = into.get(family) ?? new Set<string>();
    seen.add(value);
    into.set(family, seen);
  };
  const objectsOf = (node: unknown): Array<[string, Record<string, unknown>]> =>
    Object.entries(isIngestObject(node) ? node : {}).filter(
      (entry): entry is [string, Record<string, unknown>] => isIngestObject(entry[1]),
    );
  for (const skin of Array.isArray(skeleton.skins) ? skeleton.skins : []) {
    for (const [, perSlot] of objectsOf(isIngestObject(skin) ? skin.attachments : {})) {
      for (const [, att] of objectsOf(perSlot)) add('attachments', att.type === undefined ? 'region' : String(att.type));
    }
  }
  for (const constraint of Array.isArray(skeleton.constraints) ? skeleton.constraints : []) {
    if (isIngestObject(constraint)) add('constraints', String(constraint.type));
  }
  for (const [, animation] of objectsOf(skeleton.animations)) {
    for (const group of Object.keys(animation)) add('animationGroups', group);
    for (const [, timelines] of objectsOf(animation.bones)) for (const p of Object.keys(timelines)) add('boneTracks', p);
    for (const [, timelines] of objectsOf(animation.slots)) for (const p of Object.keys(timelines)) add('slotTracks', p);
    for (const family of ['path', 'physics', 'slider']) {
      for (const [, timelines] of objectsOf(animation[family])) for (const p of Object.keys(timelines)) add(family, p);
    }
  }
}

export function runRoundTripCases(say: Say) {
  const candidates = ingestCandidates();
  const trips = new Map<string, IngestTrip>();
  const census = new Map<string, Set<string>>();

  // --- the two halves, one line per rig per half ----------------------------
  const looseSkipped: string[] = [];
  for (const candidate of candidates) {
    const trip = ingestRoundTrip(candidate, 'none');
    if (trip === null) throw new Error(`internal: the atlas-in round trip is never skipped (${candidate.name})`);
    trips.set(candidate.name, trip);
    ingestCensus(JSON.parse(trip.a.skeletonText) as Record<string, unknown>, census);
    const paths = differingJsonPaths(JSON.parse(trip.a.skeletonText), JSON.parse(trip.b.skeletonText));
    const identical = trip.a.skeletonText === trip.b.skeletonText;
    const atlasIdentical = trip.a.atlasText === trip.b.atlasText;
    const blockers = trip.findings.filter((f) => f.kind === 'blocker');
    say(
      `IG00_THE_REBUILT_SKELETON_IS_THE_FILE_IT_WAS_READ_FROM[${candidate.name}]`,
      identical && atlasIdentical && blockers.length === 0,
      identical && atlasIdentical
        ? `skeleton.json ${trip.a.skeletonText.length} B identical, skeleton.atlas identical, 0 differing field ` +
            `paths; ${trip.findings.length} finding(s), ${blockers.length} blocker(s)`
        : `${paths.length} differing field path(s)${atlasIdentical ? '' : ', and the atlas differs'}` +
            (blockers.length > 0 ? `, ${blockers.length} blocker(s): ${blockers.map((f) => f.code).join(', ')}` : '') +
            (paths.length > 0 ? `\n          ${paths.join('\n          ')}` : ''),
      'the contract, and the only reference in this repository that rigc did not write: the second build is held ' +
        'to the FILE the decompiler read, not to an assertion about it. `--art none` + `--atlas-in` here, so the ' +
        'rebuild resolves every attachment against the very pack the first build emitted',
    );
  }
  const looseTrips = new Map<string, IngestTrip>();
  for (const candidate of candidates) {
    const trip = ingestRoundTrip(candidate, 'loose');
    if (trip === null) {
      looseSkipped.push(candidate.name);
      continue;
    }
    looseTrips.set(candidate.name, trip);
    const identical = trip.a.skeletonText === trip.b.skeletonText;
    const blocks = { a: atlasRegionBlocks(trip.a.atlasText), b: atlasRegionBlocks(trip.b.atlasText) };
    const sameRegions = JSON.stringify(blocks.a) === JSON.stringify(blocks.b);
    const paths = differingJsonPaths(JSON.parse(trip.a.skeletonText), JSON.parse(trip.b.skeletonText));
    say(
      `IG01_A_LOOSE_REBUILD_REPRODUCES_THE_SKELETON_AND_THE_ATLASES_REGIONS[${candidate.name}]`,
      identical && sameRegions,
      identical && sameRegions
        ? `skeleton.json identical; ${blocks.a.length} atlas region block(s) equal as a multiset` +
            `${trip.a.atlasText === trip.b.atlasText ? ' (and in the same order)' : ' (in a different order — see IG02)'}`
        : `skeleton ${identical ? 'identical' : `differs at ${paths.join('; ')}`}; atlas regions ` +
            `${sameRegions ? 'equal' : `NOT equal (${blocks.a.length} vs ${blocks.b.length} block(s))`}`,
      'the other code path, and the one `--atlas-in` cannot reach: here the atlas is rebuilt from PNGs found by ' +
        'the name `ingest` derived for each attachment, so a wrong `path`/`image` inversion points at a region ' +
        'that is not there instead of being handed the right one',
    );
  }

  // --- IG02: page order, which is the one thing the skeleton does not hold ---
  const measured = [...looseTrips.entries()];
  const permuted = measured.filter(([, trip]) => trip.a.atlasText !== trip.b.atlasText);
  // ⚠️ The count of rebuilds that came back UNEQUAL, rather than the boolean it
  // used to be: `every` hands back a term with no value behind it, and the
  // sentence below then stated "every one equal as a multiset" on the one run
  // where they were not (issue #498). Planted by giving `ingest` a second
  // placeholder the first one's image, the old line read `10 loose rebuild(s):
  // every one equal as a multiset of region blocks, 5 of them in a DIFFERENT
  // page order (…)` while three of the ten differed by a whole block.
  const differing = measured.filter(
    ([, trip]) => JSON.stringify(atlasRegionBlocks(trip.a.atlasText)) !== JSON.stringify(atlasRegionBlocks(trip.b.atlasText)),
  );
  say(
    'IG02_THE_ATLASES_PAGE_ORDER_IS_THE_ONE_THING_A_DECOMPILED_SPEC_CANNOT_KNOW',
    measured.length > 0 && differing.length === 0 && permuted.length > 0,
    `${measured.length} loose rebuild(s), ${measured.length - differing.length} of them equal as a multiset of ` +
      `region blocks and the floor is all ${measured.length}` +
      (differing.length === 0 ? '' : ` — NOT equal on ${differing.map(([name]) => name).join(', ')}`) +
      `; ${permuted.length} of them in a DIFFERENT page order (${permuted.map(([name]) => name).join(', ')})`,
    'this is why the contract says "as a multiset" for the atlas and "byte for byte" for the skeleton, and the ' +
      'asymmetry is measured rather than assumed: `build` collects images in the order the rig spec\'s skins table ' +
      'names slots, a decompiled spec names them in the order the EMITTED skeleton does, and that order is in no ' +
      'field of the file. The permuted count is the positive control — if every rebuild happened to come back in ' +
      'the same order, "equal as a multiset" would be an untested weakening',
  );

  // --- IG03: is every branch `ingest` has exercised by a rig somebody builds --
  const uncovered: string[] = [];
  for (const [family, vocabulary] of Object.entries(INGEST_VOCABULARY)) {
    const seen = census.get(family) ?? new Set<string>();
    for (const word of vocabulary) if (!seen.has(word)) uncovered.push(`${family}.${word}`);
  }
  const covered = [...census.values()].reduce((total, set) => total + set.size, 0);
  say(
    'IG03_EVERY_CONSTRUCT_INGEST_HAS_A_BRANCH_FOR_IS_EXERCISED_BY_A_RIG_IN_THIS_RUN',
    candidates.length > 0 && covered > 0 && uncovered.length === 0,
    `${candidates.length} rig(s) round-tripped, ${covered} construct(s) of ${Object.values(INGEST_VOCABULARY).flat().length} ` +
      `in the module's own vocabulary exercised` +
      (uncovered.length === 0 ? '' : `; NOT reached: ${uncovered.join(', ')}`) +
      (looseSkipped.length === 0
        ? ''
        : `. The loose half left out ${looseSkipped.join(', ')}: their parts come from more than one directory, ` +
          'so the original wrote no `skeleton.images` and a single-directory rebuild would write one'),
    'a decompiler branch no rig reaches is a branch nobody has seen work, which is this file\'s own definition of ' +
      'not a gate. The vocabulary comes from `src/ingest.ts` and the census from the emitted skeletons, so neither ' +
      'side is a list kept by hand — and the coverage probe exists because the measurement said the tree\'s own ' +
      'rigs reach neither a bounding box, a clipping polygon, a transform constraint, a second skin, a drawOrder ' +
      'or events timeline, a shear on any axis, nor a physics, slider or path-mix timeline',
  );

  // --- IG04 / IG05: the mutants — a decompiler that drops something ----------
  const probe = candidates.find((c) => c.name === 'ingest_probe')!;
  const droppedField = ingestRoundTrip(probe, 'none', (rig) => {
    let dropped = 0;
    for (const bone of (rig.bones as Array<Record<string, unknown>>) ?? []) {
      if (bone.length === undefined) continue;
      delete bone.length;
      dropped++;
    }
    return dropped;
  })!;
  const fieldPaths = differingJsonPaths(JSON.parse(droppedField.a.skeletonText), JSON.parse(droppedField.b.skeletonText));
  say(
    'IG04_A_DECOMPILER_THAT_DROPS_A_BONE_FIELD_IS_CAUGHT_AND_THE_FIELD_IS_NAMED',
    droppedField.mutations > 0 &&
      droppedField.a.skeletonText !== droppedField.b.skeletonText &&
      fieldPaths.some((path) => path.includes('length')),
    `${droppedField.mutations} bone "length" field(s) removed from the decompiled rig spec; the rebuild differs at ` +
      `${fieldPaths.length} path(s): ${fieldPaths.join('; ')}`,
    'red-first, and the mutation count is half the case: a plant with nothing to delete passes while checking ' +
      'nothing. ⚠️ The brief for this suite proposed dropping `inherit`, and that mutant is VACUOUS on this tree — ' +
      'no rig in it declares one, so the plant would have removed 0 fields and the round trip would have come ' +
      'back identical, green. `length` is a field the probe actually carries',
  );
  const droppedFamily = ingestRoundTrip(probe, 'none', (_rig, motion) => {
    let dropped = 0;
    for (const animation of Object.values((motion.animations as Record<string, Record<string, unknown>>) ?? {})) {
      if (animation.transform === undefined) continue;
      delete animation.transform;
      dropped++;
    }
    return dropped;
  })!;
  const familyA = JSON.parse(droppedFamily.a.skeletonText) as Record<string, unknown>;
  const familyB = JSON.parse(droppedFamily.b.skeletonText) as Record<string, unknown>;
  const lostGroups = Object.entries((familyA.animations ?? {}) as Record<string, Record<string, unknown>>).filter(
    ([name, animation]) =>
      animation.transform !== undefined &&
      ((familyB.animations as Record<string, Record<string, unknown>>)[name]?.transform === undefined),
  );
  say(
    'IG05_A_DECOMPILER_THAT_DROPS_A_TIMELINE_FAMILY_IS_CAUGHT',
    droppedFamily.mutations > 0 && lostGroups.length === droppedFamily.mutations,
    `${droppedFamily.mutations} transform timeline group(s) removed from the decompiled motion spec; the rebuilt ` +
      `skeleton is missing ${lostGroups.length} of them (${lostGroups.map(([name]) => name).join(', ')})`,
    'the other shape a decompiler fails in, and the one a field-by-field walk finds hardest to shout about: not a ' +
      'wrong value but a whole group that is simply not there. It is caught here for the same reason the parser ' +
      'cannot catch it — an animation with one fewer timeline loads perfectly',
  );

  // --- IG06: the stage, which is the one value that is not in a skeleton -----
  //
  // Four states, and #714 moved one of them: a header with NONE of the four
  // fields — the shape issue #714 counts on 48 of 48 production exports — is
  // carried as the absence it is (`"width": null, "height": null`) with no
  // finding, where it used to be a blocker that only a caller's number could
  // clear. Half a stage (an origin with no extent) is still the blocker, because
  // the rig spec cannot hold it; a supplied one is still the judgement.
  const bareSource = JSON.parse(trips.get('ingest_probe')!.a.skeletonText) as Record<string, unknown>;
  const bareHeader = bareSource.skeleton as Record<string, unknown>;
  const boxStated = ['x', 'y', 'width', 'height'].filter((field) => typeof bareHeader[field] === 'number');
  for (const field of ['x', 'y', 'width', 'height']) delete bareHeader[field];
  const stripped = JSON.parse(trips.get('ingest_probe')!.a.skeletonText) as Record<string, unknown>;
  const header = stripped.skeleton as Record<string, unknown>;
  delete header.width;
  delete header.height;
  const carried = ingest(bareSource, { name: 'p', art: 'none', source: 's.json', version: '0' });
  const withoutStage = ingest(stripped, { name: 'p', art: 'none', source: 's.json', version: '0' });
  const supplied = { x: 1, y: 2, width: 64, height: 48 };
  const withStage = ingest(bareSource, { name: 'p', art: 'none', source: 's.json', version: '0', stage: supplied });
  const blockerless = trips.get('ingest_probe')!.findings.filter((f) => f.code === 'NO_STAGE');
  const carriedFindings = carried.findings.filter((f) => f.code === 'NO_STAGE');
  const carriedHeader = (carried.rig.skeleton ?? {}) as Record<string, unknown>;
  const refused = withoutStage.findings.filter((f) => f.code === 'NO_STAGE' && f.kind === 'blocker');
  const judged = withStage.findings.filter((f) => f.code === 'NO_STAGE' && f.kind === 'judgement');
  const wrote = withStage.rig.skeleton as Record<string, unknown> | undefined;
  const wroteWithout = (withoutStage.rig.skeleton as Record<string, unknown> | undefined)?.width;
  // 🔸 `probeDetail` rather than `RD02`'s line (issue #498). Two of the seven
  // terms went unread, and the sharper of them reaches the reader as the flat
  // prose *"and no width written"* — which is the claim, not a reading of it.
  // Planted by stripping only `height` from the header, so the blocker still
  // fires and `width` survives into the rig, it printed `no --stage: 1 NO_STAGE
  // blocker and no width written` on the run where one was.
  const stageProbes = [
    ...(boxStated.length === 4
      ? []
      : [`the probe's own build states ${boxStated.length} of the four stage fields, so no state below is a reading of anything`]),
    ...(carriedFindings.length === 0
      ? []
      : [`a header with no stage field at all raised ${carriedFindings.length} NO_STAGE finding(s) — ` +
          `${carriedFindings.map((f) => `${f.kind}: ${f.detail.slice(0, 80)}`).join('; ')} — and is owed none`]),
    ...(carriedHeader.width === null && carriedHeader.height === null
      ? []
      : [`a header with no stage field at all was written as width ${JSON.stringify(carriedHeader.width)}, height ` +
          `${JSON.stringify(carriedHeader.height)} rather than the stated absence, null and null`]),
    ...('x' in carriedHeader || 'y' in carriedHeader
      ? [`the carried absence also wrote an origin: ${JSON.stringify(carriedHeader)}`]
      : []),
    ...(refused.length === 1 ? [] : [`an origin with no extent raised ${refused.length} NO_STAGE blocker(s), and this skeleton wants exactly 1`]),
    ...(refused.every((f) => f.detail.includes('"x"') && f.detail.includes('"y"'))
      ? []
      : [`the half-stage blocker does not name the fields the header states: ${refused.map((f) => f.detail.slice(0, 100)).join('; ')}`]),
    ...(wroteWithout === undefined
      ? []
      : [`an origin with no extent still wrote a stage into the rig: width ${JSON.stringify(wroteWithout)} — a refusal writes nothing plausible`]),
    ...(judged.length === 1 ? [] : [`--stage raised ${judged.length} NO_STAGE judgement(s), and this skeleton wants exactly 1`]),
    ...(withStage.findings.every((f) => f.kind !== 'blocker')
      ? []
      : [`--stage still left ${withStage.findings.filter((f) => f.kind === 'blocker').length} blocker(s): ` +
          `${withStage.findings.filter((f) => f.kind === 'blocker').map((f) => f.code).join(', ')}`]),
    ...(wrote?.width === supplied.width
      ? []
      : [`--stage width ${supplied.width} reached the header as ${JSON.stringify(wrote?.width)}`]),
    ...(wrote?.x === supplied.x ? [] : [`--stage x ${supplied.x} reached the header as ${JSON.stringify(wrote?.x)}`]),
    ...(blockerless.length === 0
      ? []
      : [`a skeleton that HAS a stage raised ${blockerless.length} NO_STAGE finding(s), and it is owed none`]),
  ];
  const stageHeld = stageProbes.length === 0;
  say(
    'IG06_A_SKELETON_WITH_NO_STAGE_IS_CARRIED_HALF_A_STAGE_IS_A_BLOCKER_AND_A_SUPPLIED_ONE_IS_A_JUDGEMENT',
    stageHeld,
    probeDetail(
      stageHeld,
      stageProbes,
      `no stage field at all: ${carriedFindings.length} NO_STAGE finding(s), rig skeleton ` +
        `${JSON.stringify(carriedHeader)}. An origin with no extent: ${refused.length} NO_STAGE blocker and no ` +
        `width written. --stage ${JSON.stringify(supplied)}: ${judged.length} NO_STAGE judgement, header ` +
        `${JSON.stringify(wrote)}. A skeleton that HAS a stage: ${blockerless.length} NO_STAGE finding(s)`,
      (count) => `${count} of the four states the stage is read in did not hold:`,
    ),
    'the one value a decompiler cannot read out of a skeleton. Until #714 its absence was a blocker, so the only ' +
      'road through a stageless file was a caller\'s number — the invention this module exists to refuse, moved ' +
      'one flag earlier. The absence is a claim the rig spec can state (#578), so it is carried and nothing is ' +
      'recorded: nothing was lost and nobody decided. Four-sided because two of the states are traps: an origin ' +
      'with no extent looks like "no stage" and is not something the spec can hold, and a supplied box recorded ' +
      'as anything but a JUDGEMENT is the whole difference between a transcription and an invention',
  );

  // --- IG07: the other judgement ------------------------------------------
  const probeTrip = trips.get('ingest_probe')!;
  const durations = probeTrip.findings.filter((f) => f.code === 'DURATION');
  const probeAnimations = Object.keys(
    ((JSON.parse(probeTrip.a.skeletonText) as Record<string, unknown>).animations ?? {}) as Record<string, unknown>,
  );
  const declared = Object.entries((probeTrip.motion.animations ?? {}) as Record<string, { duration: number }>);
  const largestKeyTime = (animation: unknown): number => {
    let max = 0;
    const walk = (node: unknown): void => {
      if (Array.isArray(node)) {
        for (const item of node) walk(item);
        return;
      }
      if (!isIngestObject(node)) return;
      if (typeof node.time === 'number' && node.time > max) max = node.time;
      for (const value of Object.values(node)) walk(value);
    };
    walk(animation);
    return max;
  };
  const sourceAnimations = ((JSON.parse(probeTrip.a.skeletonText) as Record<string, unknown>).animations ?? {}) as Record<
    string,
    unknown
  >;
  const wrongDuration = declared.filter(([name, animation]) => animation.duration !== largestKeyTime(sourceAnimations[name]));
  // 🔸 `probeDetail` rather than `RD02`'s line (issue #498): the clean sentence
  // asserts its terms outright, so each has to be read. ⚠️ This control carried a
  // second half until issue #804 — *a path's lengths are re-measured*, held
  // two-sided on `PATH_LENGTHS` — and that finding is gone with the loss it
  // named: a stated `lengths` is carried now. `IG96` holds the new reading.
  const ingestJudgements = [
    ...(durations.length === probeAnimations.length
      ? []
      : [`${durations.length} DURATION judgement(s) over ${probeAnimations.length} animation(s) — one each is what a transcription owes`]),
    ...(durations.every((f) => f.kind === 'judgement')
      ? []
      : [`${durations.filter((f) => f.kind !== 'judgement').length} DURATION finding(s) are not judgements: ` +
          `${[...new Set(durations.map((f) => f.kind))].join(', ')}`]),
    ...(wrongDuration.length === 0
      ? []
      : [`${wrongDuration.length} declared duration(s) are not the largest key time: ` +
          `${wrongDuration.map(([name, animation]) => `${name} states ${animation.duration}, largest key ${largestKeyTime(sourceAnimations[name])}`).join('; ')}`]),
  ];
  const ingestJudged = ingestJudgements.length === 0;
  say(
    'IG07_THE_DURATION_IS_THE_LARGEST_KEY_TIME_AND_SAYS_SO',
    ingestJudged,
    probeDetail(
      ingestJudged,
      ingestJudgements,
      `${durations.length} DURATION judgement(s) over ${probeAnimations.length} animation(s), all equal to the ` +
        'largest key time',
      (count) => `${count} of the duration's readings did not hold:`,
    ),
    'skeleton JSON has no duration field at all, so the largest key time is the only derivable answer AND it is ' +
      'wrong for an animation that holds past its last key — which is exactly the shape of thing that has to be ' +
      'reported rather than chosen',
  );

  // --- IG08: constructs the spec cannot hold, refused BY NAME ----------------
  const planted = JSON.parse(probeTrip.a.skeletonText) as Record<string, unknown>;
  const skins = planted.skins as Array<Record<string, unknown>>;
  const blockAttachments = (skins[0].attachments as Record<string, Record<string, unknown>>).block;
  blockAttachments.tip = { type: 'point', x: 1, y: 2 };
  // A sequence with no `count`. Since issue #729 a well-formed block is carried,
  // so the plant is the one shape the rig spec still cannot say: the parser
  // reads the omitted count as 0 and the attachment loads holding no region.
  (blockAttachments.block as Record<string, unknown>).sequence = { start: 1 };
  // ⚠️ An attachment `name` was planted here as `ATTACHMENT_NAME` until issue
  // #796: the rig spec had no field for one, so it was dropped. It has one now
  // and `ingest` carries it verbatim, so there is no loss left to plant and the
  // code is gone — `IG86` is the carry measured instead.
  // The two header fields the editor writes and the rig spec has no room for.
  const plantedHeader = planted.skeleton as Record<string, unknown>;
  plantedHeader.hash = 'Kx9plantedhash';
  plantedHeader.audio = 'audio/';
  (planted.bones as Array<Record<string, unknown>>)[0].transform = 'onlyTranslation';
  (planted.slots as Array<Record<string, unknown>>)[0].attachment2 = 'block';
  const plantedConstraints = planted.constraints as Array<Record<string, unknown>>;
  plantedConstraints[0].uniform = true;
  plantedConstraints.push({ name: 'gravity_well', type: 'gravity' });
  const plantedAnimation = (planted.animations as Record<string, Record<string, unknown>>).everything;
  plantedAnimation.audio = {};
  // A slot timeline outside the format. It was `rgb` until issue #730 made the
  // motion spec carry all six the format has, so the only name that can still
  // reach `SLOT_TIMELINE` is one the runtime's reader throws on — `sequence` is
  // the likeliest, being an ATTACHMENT timeline written one level too high.
  ((plantedAnimation.slots ??= {}) as Record<string, Record<string, unknown>>).block = { sequence: [{ time: 0, color: 'ffffff' }] };
  (plantedAnimation.bones as Record<string, Record<string, unknown>>).block.translatez = [{ time: 0, value: 1 }];
  const plantedResult = ingest(planted, { name: 'p', art: 'none', source: 's.json', version: '0' });
  // Code AND kind, because the kind is what the exit code turns on: a construct
  // the rebuild will be missing has to be a `blocker`, and one the skeleton
  // states that rigc re-derives has to be `lossy`. Reporting the second as the
  // first would make every editor export exit non-zero for nothing.
  // ⚠️ `ATTACHMENT_LINKEDMESH` stood at the head of this list until issue #691,
  // planted as `{ type: 'linkedmesh', parent: 'block', skin: 'default' }` — the
  // 4.2 spelling, which 4.3 does not read at all. It is gone rather than
  // repaired because the construct is no longer a blocker: `IG38`–`IG40` measure
  // it being CARRIED, which is the stronger claim, and `IG39` is what keeps the
  // family's remaining member refused by name.
  const expected: Array<[string, IngestFinding['kind']]> = [
    ['ATTACHMENT_POINT', 'blocker'],
    ['ATTACHMENT_SEQUENCE', 'blocker'],
    ['BONE_FIELD', 'blocker'],
    ['SLOT_FIELD', 'blocker'],
    ['CONSTRAINT_FIELD', 'blocker'],
    ['CONSTRAINT_TYPE', 'blocker'],
    ['ANIMATION_GROUP', 'blocker'],
    ['SLOT_TIMELINE', 'blocker'],
    ['BONE_TIMELINE', 'blocker'],
    ['HEADER_BOOKKEEPING', 'lossy'],
  ];
  const missed = expected.filter(([code, kind]) => !plantedResult.findings.some((f) => f.code === code && f.kind === kind));
  const cleanCodes = new Set(probeTrip.findings.map((f) => f.code));
  const spurious = expected.filter(([code]) => cleanCodes.has(code));
  // ⚠️ `RD02`'s line rather than `probeDetail` (issue #498). One term of three
  // went unread — that every finding carries a sentence and a place — and the
  // other two already have a clause each. Planted with every ingest finding's
  // `where` emptied, the old detail printed `12 construct(s) planted in a real
  // skeleton, 12 reported under the code and kind they are owed; the unplanted
  // skeleton raises 0 of them`: complete, true, and silent about the third of
  // the control's own title that fell — `CUR01`'s shape (#633). The reading is
  // spelled INLINE so the sweep can see the repair.
  const mute = plantedResult.findings.filter((f) => !(f.detail.length > 30 && f.where.length > 0));
  say(
    'IG08_A_CONSTRUCT_THE_SPEC_CANNOT_HOLD_IS_A_FINDING_WITH_A_CODE_A_KIND_AND_A_SENTENCE',
    missed.length === 0 && spurious.length === 0 && mute.length === 0,
    `${expected.length} construct(s) planted in a real skeleton, ${expected.length - missed.length} reported under ` +
      'the code and kind they are owed' +
      (missed.length === 0 ? '' : ` — MISSED ${missed.map(([code, kind]) => `${code}/${kind}`).join(', ')}`) +
      `; the unplanted skeleton raises ${spurious.length} of them; ${
        mute.length === 0
          ? `all ${plantedResult.findings.length} carry a sentence and a place`
          : `${mute.length} of ${plantedResult.findings.length} carry no sentence or no place: ` +
            `${mute.map((f) => `${f.code} where=${JSON.stringify(f.where)} detail=${f.detail.length} char(s)`).join(', ')}`
      }`,
    'the product of a decompiler is its refusals: a construct approximated is a rig that gates green and is not ' +
      'the one that was read. Each is planted into an emitted skeleton rather than a hand-written stub, so the ' +
      'finding has to survive a file that is correct in every other respect — and the clean run is the other ' +
      'side, because a decompiler that reported all twelve on everything would pass the first clause alone',
  );

  // --- IG09: the note, which is the only thing no gate can catch -------------
  const noteRig = String((probeTrip.rig as { note?: unknown }).note ?? '');
  const noteMotion = String((probeTrip.motion as { note?: unknown }).note ?? '');
  const clock = /\d{4}-\d{2}-\d{2}|\d{1,2}:\d{2}:\d{2}|GMT|UTC/;
  const twice = [0, 1].map(() =>
    JSON.stringify(ingest(JSON.parse(probeTrip.a.skeletonText), { name: 'p', art: 'none', source: 's.json', version: '9.9.9' })),
  );
  say(
    'IG09_THE_PROVENANCE_NOTE_SAYS_DECOMPILED_NAMES_ITS_SOURCE_AND_CARRIES_NO_CLOCK',
    [noteRig, noteMotion].every(
      (note) => note.includes('DECOMPILED') && note.includes('skeleton.json') && note.includes(packageVersion()) && !clock.test(note),
    ) && twice[0] === twice[1],
    `rig note ${noteRig.length} B, motion note ${noteMotion.length} B, both naming the source and ${packageVersion()}, ` +
      `neither matching ${String(clock)}; two ingests of one skeleton are ${twice[0] === twice[1] ? 'byte-identical' : 'DIFFERENT'}`,
    'a decompiled spec is indistinguishable from an authored one by inspection and every gate in this tree calls ' +
      'it green, because it IS green — so the note is the one statement nothing can check for you, which is why ' +
      '`ingest` writes it rather than leaving it to the caller. The clock clause is not tidiness: `A18` compares ' +
      'two independent compiles byte for byte, and a dated note would break the first rebuild from the spec',
  );

  // --- IG10: the six physics timelines, both ways (issue #593) ---------------
  //
  // `IG00` already holds `ingest_probe` to byte identity and the probe now keys
  // all eight physics timelines, so a decompiler that dropped one would be red
  // there. This names the half that identity cannot: WHICH timelines came back,
  // and with which numbers. The distinction is the one `IG03` is built on — a
  // rebuild is identical either when the inversion worked or when both sides
  // are missing the same thing, and only reading the motion spec tells them
  // apart.
  const probeEmitted = JSON.parse(probeTrip.a.skeletonText) as Record<string, unknown>;
  const probeWobble = (((probeEmitted.animations as Record<string, Record<string, unknown>>).everything?.physics ??
    {}) as Record<string, Record<string, Array<Record<string, unknown>>>>).wobble ?? {};
  const probePhysicsTracks = (
    ((probeTrip.motion.animations ?? {}) as Record<string, { tracks?: Array<Record<string, unknown>> }>).everything?.tracks ?? []
  ).filter((track) => track.physics === 'wobble');
  const decompiledValues = new Map(probePhysicsTracks.map((track) => [String(track.property), track.keys]));
  const physicsRoundTripWrong = Object.entries(probeWobble).flatMap(([property, keys]) => {
    const decompiled = decompiledValues.get(property) as Array<{ v?: unknown }> | undefined;
    if (decompiled === undefined) return [`${property}: no track in the decompiled motion spec`];
    if (decompiled.length !== keys.length) return [`${property}: ${decompiled.length} key(s) against ${keys.length}`];
    // A value the emitter left out is the parser's default for the key's kind
    // (issue #716), which is what `ingest` fills it with; `reset` has no row
    // and no value, and is `null`.
    const row = PARSER_DEFAULTS[`physics ${property} key`];
    const valueOf = (key: Record<string, unknown>): unknown =>
      key.value !== undefined ? key.value : row === undefined ? undefined : parserReading(row, { object: key, previous: () => null }, 'value');
    const mismatch = keys.filter((key, i) => JSON.stringify(decompiled[i].v) !== JSON.stringify(valueOf(key) === undefined ? null : [valueOf(key)]));
    return mismatch.length === 0 ? [] : [`${property}: ${mismatch.length} key(s) differ`];
  });
  const physicsBlockers = probeTrip.findings.filter((f) => f.kind === 'blocker');
  say(
    'IG10_EVERY_PHYSICS_TIMELINE_THE_PROBE_KEYS_COMES_BACK_AS_A_TRACK_WITH_ITS_OWN_VALUES',
    Object.keys(probeWobble).length === INGEST_VOCABULARY.physics.length &&
      physicsRoundTripWrong.length === 0 &&
      physicsBlockers.length === 0 &&
      probeTrip.a.skeletonText === probeTrip.b.skeletonText,
    `${Object.keys(probeWobble).length} emitted physics timeline(s) (${Object.keys(probeWobble).join(', ')}) against ` +
      `${INGEST_VOCABULARY.physics.length} in the module's vocabulary; ${probePhysicsTracks.length} decompiled track(s)` +
      (physicsRoundTripWrong.length === 0 ? ', every key equal' : `; WRONG: ${physicsRoundTripWrong.join('; ')}`) +
      `; ${physicsBlockers.length} blocker(s); the rebuild is ` +
      `${probeTrip.a.skeletonText === probeTrip.b.skeletonText ? 'byte-identical' : 'DIFFERENT'}`,
    'the inversion of a value track is positional — the spec\'s `v` is an array in field order — so a table that ' +
      'gained the six names and not their shapes would decompile `wind` into a track with an empty `v` and rebuild ' +
      'a file that differs only where the numbers were. Read off the EMITTED skeleton rather than off a list here, ' +
      'so a timeline the probe stops keying takes the vocabulary count with it instead of passing',
  );

  // --- IG11: the corpus export that made the card (issue #593) ---------------
  //
  // Not a gate — `examples/` is fetched, so this is a HOLE and never a pass
  // when it is absent. It is here because it is the only measurement in this
  // file made against a skeleton nobody in this repository wrote: six physics
  // timeline names across six animations, five of which the motion spec could
  // not state at all — 69 refusals in one file — which is a shape no probe
  // would have been built to carry.
  if (!existsSync(PHYSICS_CORPUS_EXPORT)) {
    console.log(`  SKIP  IG11 did not run: ${PHYSICS_CORPUS_EXPORT} is not on disk.`);
    console.log('          run `bun run fetch-examples` and re-run this suite.');
    console.log('          ⚠️ This is a HOLE in this run, not a pass — no editor export was ingested here.');
  } else {
    const corpus = ingest(JSON.parse(readFileSync(PHYSICS_CORPUS_EXPORT, 'utf8')) as Record<string, unknown>, {
      name: 'corpus',
      art: 'none',
      source: PHYSICS_CORPUS_EXPORT,
      version: packageVersion(),
    });
    const corpusBlockers = corpus.findings.filter((f) => f.kind === 'blocker');
    const corpusPhysics = corpus.findings.filter((f) => f.code === 'PHYSICS_TIMELINE');
    const keyed = new Set<string>();
    for (const animation of Object.values(
      ((JSON.parse(readFileSync(PHYSICS_CORPUS_EXPORT, 'utf8')) as Record<string, unknown>).animations ?? {}) as Record<
        string,
        Record<string, unknown>
      >,
    )) {
      for (const timelines of Object.values((animation.physics ?? {}) as Record<string, Record<string, unknown>>)) {
        for (const name of Object.keys(timelines)) keyed.add(name);
      }
    }
    say(
      'IG11_THE_EDITOR_EXPORT_THAT_KEYS_SIX_PHYSICS_TIMELINES_INGESTS_WITH_NO_BLOCKER',
      corpusBlockers.length === 0 && corpusPhysics.length === 0 && keyed.size >= 6,
      `${keyed.size} distinct physics timeline name(s) keyed in the source (${[...keyed].sort().join(', ')}); ` +
        `${corpus.findings.length} finding(s), ${corpusBlockers.length} blocker(s), ` +
        `${corpusPhysics.length} PHYSICS_TIMELINE` +
        (corpusBlockers.length === 0 ? '' : `: ${corpusBlockers.map((f) => `${f.code} at ${f.where}`).join('; ')}`),
      'the card was opened by this file refusing to transcribe, and a repair that did not move this number would ' +
        'be a table that grew and a decompiler that did not. The keyed-name count is the other side: a corpus ' +
        'that stopped keying physics at all would satisfy "no blocker" while measuring nothing',
    );
  }

  // --- IG12: the blocker that is left, and that it is still reachable --------
  const plantedTimeline = JSON.parse(probeTrip.a.skeletonText) as Record<string, unknown>;
  const plantedPhysics = ((plantedTimeline.animations as Record<string, Record<string, unknown>>).everything.physics ??
    {}) as Record<string, Record<string, unknown>>;
  plantedPhysics.wobble.stiffness = [{ time: 0, value: 1 }];
  const plantedResult2 = ingest(plantedTimeline, { name: 'p', art: 'none', source: 's.json', version: '0' });
  const stillBlocked = plantedResult2.findings.filter((f) => f.code === 'PHYSICS_TIMELINE' && f.kind === 'blocker');
  say(
    'IG12_A_PHYSICS_TIMELINE_NAME_THE_PARSER_ITSELF_DROPS_IS_STILL_A_BLOCKER_BY_NAME',
    stillBlocked.length === 1 &&
      stillBlocked[0].where.includes('stiffness') &&
      probeTrip.findings.every((f) => f.code !== 'PHYSICS_TIMELINE'),
    `a "stiffness" timeline planted under physics "wobble": ${stillBlocked.length} PHYSICS_TIMELINE blocker` +
      (stillBlocked.length === 1 ? ` at ${stillBlocked[0].where}` : '') +
      `; the unplanted probe raises ${probeTrip.findings.filter((f) => f.code === 'PHYSICS_TIMELINE').length}`,
    'with the table complete against `SkeletonJson`\'s switch, this code path is reachable only for a name the ' +
      'PARSER falls through too (`:1094`) — so the question the repair had to answer is whether it had become an ' +
      'unreachable branch, which this file calls not a gate. It has not: `ingest`\'s contract is byte identity, ' +
      'and a name nothing reads is still a name the rebuild does not write. Two-sided, because a decompiler that ' +
      'reported the blocker on every physics timeline would pass the first clause alone',
  );

  return { candidates, trips, probe, probeTrip };
}

export type RoundTrips = ReturnType<typeof runRoundTripCases>;

/**
 * The one public example export that keys physics timelines — five of the six
 * value tracks, over six animations (`docs/SURVEY_2026-08-22.md` §3.2).
 *
 * Fetched, not tracked, which is why `IG11` reports a HOLE rather than a pass
 * when it is absent: it is the only skeleton this file measures against that
 * nobody in this repository wrote.
 */
const PHYSICS_CORPUS_EXPORT = resolve(ROOT, 'examples/7-anticipation/export/sack-pro.json');
