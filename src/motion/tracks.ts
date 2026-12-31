import { isObj, needArray, needObj, needString, optFinite, optString, refuse, type MotionReader } from './fields.ts';
import { parseKey } from './key.ts';

/**
 * The six fields that pick a track's target family. Listed here as well as in
 * `compile`'s `resolveTargets` because the two ask different questions of it:
 * this one asks whether each is a string, that one asks whether exactly one is
 * present and what it resolves to.
 */
const TARGET_FIELDS = ['slot', 'group', 'bone', 'physics', 'path', 'slider'] as const;

/** The two animation-level constraint families, which share one entry shape. */
const CONSTRAINT_GROUPS = ['ik', 'transform'] as const;

/** A deform key's `transform` kinds, and the shape each one's keys come from. */
const DEFORM_TRANSFORM_SHAPE = new Map<string, 'DeformTurn' | 'DeformAffine' | 'DeformWave' | 'DeformBend'>([
  ['yaw', 'DeformTurn'],
  ['pitch', 'DeformTurn'],
  ['affine', 'DeformAffine'],
  ['wave', 'DeformWave'],
  ['bend', 'DeformBend'],
]);

export function parseTracks(anim: Record<string, unknown>, reader: MotionReader, at: string): void {
  parseValueTracks(anim.tracks, reader, at);
  for (const group of CONSTRAINT_GROUPS) parseConstraintTracks(anim[group], reader, at, group);
  parseDeform(anim.deform, reader, at);
}

function parseValueTracks(raw: unknown, reader: MotionReader, at: string): void {
  const { where, known } = reader;
  const tracks = needArray(raw, where, `${at}.tracks`, 'it is an array of `{ <target>, property, keys }` tracks (write `[]` for an animation whose timelines are all in the families beside it)');
  for (const [i, entry] of tracks.entries()) {
    const key = `${at}.tracks[${i}]`;
    const track = needObj(entry, where, key, 'a track is an object naming one target, one property and its keys');
    known(track, 'MotionTrack', key);
    needString(track.property, where, `${key}.property`, 'a track states the property it keys — the table is AUTHORING §4.4');
    for (const field of TARGET_FIELDS) {
      const target = track[field];
      const hint = `a track's "${field}" is the name of the ${field === 'slot' || field === 'bone' ? field : `${field} it targets`}`;
      optString(target, where, `${key}.${field}`, hint);
      // A group supplied by Object.prototype would reach the member loop as a non-array.
      if (field === 'group' && typeof target === 'string' && reader.groups && target in reader.groups && !Object.hasOwn(reader.groups, target)) {
        refuse(where, `${key}.group`, target, hint);
      }
    }
    if (track.physics === '') {
      refuse(
        where,
        `${key}.physics`,
        track.physics,
        'the empty name is how a skeleton file spells a physics timeline that names no constraint, and a motion ' +
          `spec spells that "${reader.globalPhysics}" — it drives every physics constraint that declares the keyed ` +
          'property global (`"strengthGlobal": true` for `strength`). Name one constraint, or write ' +
          `"${reader.globalPhysics}"`,
      );
    }
    optFinite(track.lag, where, `${key}.lag`, '"lag" is seconds added to every key time of this track, so a finite number — a string is CONCATENATED onto each time and a boolean adds 1');
    optFinite(track.stagger, where, `${key}.stagger`, '"stagger" is the extra per-member delay inside a group, in seconds, so a finite number');
    const keys = needArray(track.keys, where, `${key}.keys`, 'it is an array of `{ t, v }` keys');
    for (const [j, k] of keys.entries()) {
      const at = `${key}.keys[${j}]`;
      const parsed = parseKey(k, reader, at, 'a key is an object of `{ t, v, … }`', 'MotionKey');
      // `derive` states a generator's parameters rather than a value, and its
      // shape lives with the evaluator (`src/trackgen.ts`). `yaw` and `pitch`
      // are one interface — they differ in which coordinate they read, not in
      // what they carry — so there is no dispatch to do here, and whether the
      // kind is one of the two stays `evaluateTrackDerive`'s refusal.
      known(parsed.derive, 'TrackDeriveTurn', `${at}.derive`);
    }
  }
}

function parseConstraintTracks(raw: unknown, reader: MotionReader, at: string, group: (typeof CONSTRAINT_GROUPS)[number]): void {
  const { where, known } = reader;
  if (raw === undefined) return;
  const entries = needArray(raw, where, `${at}.${group}`, `it is an array of \`{ "constraint": "<name>", "keys": [...] }\` entries — one per ${group} constraint`);
  for (const [i, entry] of entries.entries()) {
    const key = `${at}.${group}[${i}]`;
    const track = needObj(entry, where, key, `${group === 'ik' ? 'an ik' : 'a transform'} timeline is an object of \`{ constraint, keys }\``);
    known(track, group === 'ik' ? 'MotionIkTrack' : 'MotionTransformTrack', key);
    needString(track.constraint, where, `${key}.constraint`, `4.3 writes this group as \`${group}.<constraint>\`, so the constraint name is the only target there is`);
    const keys = needArray(track.keys, where, `${key}.keys`, 'it is an array of keys, each naming the same set of mix fields');
    for (const [j, k] of keys.entries()) {
      parseKey(
        k,
        reader,
        `${key}.keys[${j}]`,
        `a ${group} key is an object of \`{ t, … }\``,
        group === 'ik' ? 'MotionIkKey' : 'MotionTransformKey',
      );
    }
  }
}

function parseDeform(raw: unknown, reader: MotionReader, at: string): void {
  const { where, known } = reader;
  if (raw === undefined) return;
  const entries = needArray(raw, where, `${at}.deform`, 'it is an array of `{ slot, attachment, keys }` entries — one per skin/slot/attachment triple');
  for (const [i, entry] of entries.entries()) {
    const key = `${at}.deform[${i}]`;
    const track = needObj(entry, where, key, 'a deform timeline is an object of `{ skin?, slot, attachment, keys }`');
    known(track, 'MotionDeformTrack', key);
    optString(track.skin, where, `${key}.skin`, 'it names the skin the attachment lives in; absent means "default"');
    needString(track.slot, where, `${key}.slot`, 'a deform timeline keys one attachment of one slot, named here');
    needString(track.attachment, where, `${key}.attachment`, "it is the attachment's placeholder name inside that skin and slot");
    const keys = needArray(track.keys, where, `${key}.keys`, 'it is an array of keys, each a sparse edit of the setup geometry');
    for (const [j, k] of keys.entries()) {
      const at = `${key}.keys[${j}]`;
      const parsed = parseKey(k, reader, at, 'a deform key is an object of `{ t, vertices? | transform? }`', 'MotionDeformKey');
      // `transform` is five kinds sharing one field name, and they share almost
      // nothing else: `wave` carries `wavelength` and `bend` carries `power`, so
      // checking either against the union's flattened keys would accept both on
      // both. An unrecognised `kind` is `evaluateDeformTransform`'s refusal,
      // which names the five.
      if (isObj(parsed.transform)) {
        const kind = parsed.transform.kind;
        const shape = typeof kind === 'string' ? DEFORM_TRANSFORM_SHAPE.get(kind) : undefined;
        if (shape !== undefined) known(parsed.transform, shape, `${at}.transform`);
        // The envelope is one shape under all five kinds (issue #1413); which
        // of its two forms it states, and whether the fields agree, is
        // `evaluateDeformEnvelope`'s to say.
        known(parsed.transform.envelope, 'DeformEnvelope', `${at}.transform.envelope`);
      }
    }
  }
}
