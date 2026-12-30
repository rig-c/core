import { EVERY_GLOBAL_PHYSICS } from '../motion.ts';
import type { Reports } from './contract.ts';
import { constraintGroup } from './constraint-tracks.ts';
import { arrEntries, obj, objEntries, type JsonObject } from './json.ts';
import { ANIMATION_GROUPS, IK_KEY_DEFAULTS, TRANSFORM_KEY_DEFAULTS } from './timeline-keys.ts';
import { easing, ingestTracks } from './tracks.ts';

/** One animation. Inverts step 5 of `compile()` — the whole timeline half. */
export function ingestAnimation(
  animName: string,
  anim: JsonObject,
  root: JsonObject,
  report: Reports,
  inert: ReadonlyMap<string, unknown>,
  omitted: (constraint: string, property: string, lastKey: number) => void,
): JsonObject {
  let maxT = 0;
  const seeT = (t: number): void => {
    if (t > maxT) maxT = t;
  };
  const timeOf = (key: JsonObject): number => {
    const t = typeof key.time === 'number' ? key.time : 0;
    seeT(t);
    return t;
  };

  const { tracks, carriedPhysics, unreached } = ingestTracks(animName, anim, root, report, inert, omitted, timeOf);
  const ik = constraintGroup('ik', animName, anim, root, IK_KEY_DEFAULTS, seeT, report);
  const transform = constraintGroup('transform', animName, anim, root, TRANSFORM_KEY_DEFAULTS, seeT, report);

  // deform — `attachments.<skin>.<slot>.<attachment>.<timeline>`.
  // Inverts `compileDeformTrack`, whose emitted key is `{time, offset?, vertices?}`
  // and whose `offset` is omitted at 0 (the parser's default).
  const deform: JsonObject[] = [];
  // sequence — the other attachment timeline, inverting `compileSequenceTrack`:
  // `{time, mode?, index?, delay?}` with each field written only where the file
  // wrote it, because each has a parser default (`"hold"`, 0, the previous
  // key's delay) and restating one would be a rebuild saying more than the file.
  const sequence: JsonObject[] = [];
  for (const [skinName, perSkin] of objEntries(anim.attachments)) {
    for (const [slot, perSlot] of objEntries(perSkin)) {
      for (const [attachment, timelines] of objEntries(perSlot)) {
        for (const [property, keys] of arrEntries(timelines)) {
          const where = `animation "${animName}" ${skinName}/${slot}/${attachment}`;
          if (property === 'sequence') {
            const entry: JsonObject = {
              slot,
              attachment,
              keys: keys.map((raw) => {
                const key = obj(raw);
                const out: JsonObject = { t: timeOf(key) };
                for (const field of ['mode', 'index', 'delay']) if (key[field] !== undefined) out[field] = key[field];
                return out;
              }),
            };
            if (skinName !== 'default') entry.skin = skinName;
            sequence.push(entry);
            continue;
          }
          if (property !== 'deform') {
            // Reached only by a name OUTSIDE the format: `readAnimation` tests
            // an attachment timeline for "deform" and "sequence" and reads
            // nothing else (`SkeletonJson.js:1147-1201`), so no player plays it.
            report.attachmentTimeline(
              where,
              `timeline "${property}" is not an attachment timeline the format has — the runtime's reader tests for ` +
                '"deform" and "sequence" and ignores anything else, and those two are what the motion spec carries',
            );
            continue;
          }
          const entry: JsonObject = {
            slot,
            attachment,
            keys: keys.map((raw) => {
              const key = obj(raw);
              const out: JsonObject = { t: timeOf(key) };
              if (key.offset !== undefined) out.offset = key.offset;
              if (key.vertices !== undefined) out.vertices = key.vertices;
              easing(key, out);
              return out;
            }),
          };
          // `skin` is absent for the default skin, which is the spec's own
          // spelling (`MotionDeformTrack.skin`: absent = "default").
          if (skinName !== 'default') entry.skin = skinName;
          deform.push(entry);
        }
      }
    }
  }

  // drawOrder — inverts `compileDrawOrder`. A key with no `offsets` restores the
  // setup order; that is the parser's own encoding and the spec spells it the
  // same way, so an absent array stays absent.
  let drawOrder: JsonObject[] | undefined;
  if (Array.isArray(anim.drawOrder)) {
    drawOrder = anim.drawOrder.map((raw) => {
      const key = obj(raw);
      const out: JsonObject = { t: timeOf(key) };
      if (Array.isArray(key.offsets)) {
        out.offsets = key.offsets.map((o) => ({ slot: obj(o).slot, offset: obj(o).offset }));
      }
      return out;
    });
  }

  // events — inverts `compileEvents`. The payload fields are written only where
  // the firing overrides the declared event's own, which is what the file holds.
  let events: JsonObject[] | undefined;
  if (Array.isArray(anim.events)) {
    events = anim.events.map((raw) => {
      const key = obj(raw);
      const out: JsonObject = { t: timeOf(key), name: key.name };
      for (const field of ['int', 'float', 'string', 'volume', 'balance']) {
        if (key[field] !== undefined) out[field] = key[field];
      }
      return out;
    });
  }

  for (const { property, lastKey } of unreached) {
    const flag = `${property}Global`;
    report.physicsGlobalReachesNothing(
      `animation "${animName}" physics "" ${property}`,
      'names no constraint, so the runtime writes it into every physics constraint ' +
        (property === 'reset' ? 'the skeleton has' : `declaring "${flag}"`) +
        ', and the rebuild carries ' +
        (carriedPhysics.length === 0
          ? 'no physics constraint'
          : `none that does (${carriedPhysics.map((one) => `"${String(one.name)}"`).join(', ')})`) +
        ` — it moves nothing, and \`build\` would refuse its \`"physics": "${EVERY_GLOBAL_PHYSICS}"\` track by name. ` +
        'The motion spec omits it' +
        (lastKey > maxT
          ? `, and an animation's duration is the last key it has left, so the rebuilt animation ends at ${maxT}s rather than ${lastKey}s`
          : '; the rebuild differs from the source by exactly this no-op'),
    );
  }

  for (const group of Object.keys(anim)) {
    if (ANIMATION_GROUPS.includes(group)) continue;
    report.animationGroup(
      `animation "${animName}"`,
      `group "${group}" has no home in the motion spec — an animation group is ${ANIMATION_GROUPS.join(', ')} and ` +
        'nothing else, so the rebuild carries nothing from it',
    );
  }

  // 🚨 There is no duration in skeleton JSON. The largest key time is the only
  // derivable answer and it is what a runtime plays to; it is WRONG for an
  // animation that holds its last pose past its last key, and nothing in the
  // file distinguishes the two. Recorded per animation rather than hidden.
  report.duration(
    `animation "${animName}"`,
    `skeleton JSON carries no duration; the largest key time (${maxT}) is used, which is what a runtime plays to. ` +
      'An animation meant to hold past its last key needs the real number stated by hand',
  );

  const out: JsonObject = { duration: maxT, tracks };
  if (ik.length) out.ik = ik;
  if (transform.length) out.transform = transform;
  if (deform.length) out.deform = deform;
  if (sequence.length) out.sequence = sequence;
  if (drawOrder !== undefined) out.drawOrder = drawOrder;
  if (events !== undefined) out.events = events;
  return out;
}
