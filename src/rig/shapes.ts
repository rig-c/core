import { CompileError } from '../errors.ts';
import { isObj } from './object.ts';
import type { RigSkin } from './attachment-types.ts';
import type { RIG_KEYS } from './schema.ts';
import { dottedPath, refuseUnknownKeys } from '../keys.ts';
import { splitRigSkin, type RigSkinConstraintKey } from './skin.ts';

/**
 * The five constraint `type` names, and the shape each one's keys come from.
 *
 * `satisfies` over `RigSkinConstraintKey` is what makes the five exhaustive: a
 * sixth constraint type added to that union without an entry here is a type
 * error rather than a shape whose keys go unchecked.
 */
const CONSTRAINT_SHAPE: Record<string, keyof typeof RIG_KEYS> = {
  ik: 'RigIkConstraint',
  transform: 'RigTransformConstraint',
  path: 'RigPathConstraint',
  physics: 'RigPhysicsConstraint',
  slider: 'RigSliderConstraint',
} satisfies Record<RigSkinConstraintKey, keyof typeof RIG_KEYS>;

/** The attachment `type` names, and the shape each one's keys come from. */
const ATTACHMENT_SHAPE: Record<string, keyof typeof RIG_KEYS> = {
  region: 'RigRegionAttachment',
  mesh: 'RigMeshAttachment',
  linkedmesh: 'RigLinkedMeshAttachment',
  boundingbox: 'RigBoundingBoxAttachment',
  clipping: 'RigClippingAttachment',
  path: 'RigPathAttachment',
};

/**
 * The attachment kinds that carry a `sequence` — the three `readAttachment`
 * branches that call `readSequence` (`SkeletonJson.js:530`, `:561`; `mesh` and
 * `linkedmesh` share the second).
 */
export const SEQUENCE_ATTACHMENT_TYPES = ['region', 'mesh', 'linkedmesh'] as const;

/**
 * One attachment's `sequence` block, refused by name where the parser would read
 * it into a series that is not the one the spec states.
 *
 * Every refusal here is a silence measured on spine-core 4.3.13 (issue #729):
 *
 *   - no `count` — the parser's default is 0, and the attachment loads holding
 *     no region at all;
 *   - a `setup` at or past `count` — `Sequence.resolveIndex` clamps it to the
 *     last frame (`setup: 7` on a four-frame series showed frame 4), and a
 *     negative one indexes `regions[-1]`;
 *   - a fractional `count`, `start`, `digits` or `setup` — `start: 1.5` makes
 *     `Sequence.getPath` ask the atlas for `stem1.5`;
 *   - an `image` beside it — one file names one region, and the series names
 *     `count` of them;
 *   - a `generator` beside it — a generator traces one plate, and which frame it
 *     should trace is not something the spec says.
 */
function checkRigSequence(att: Record<string, unknown>, who: string, where: string): void {
  const seq = att.sequence;
  const at = `${who} "sequence"`;
  if (!isObj(seq)) {
    throw new CompileError(
      `${where}: ${at} is ${JSON.stringify(seq) ?? String(seq)}, and a sequence is an object: ` +
        '`{ "count": <frames>, "start"?: <first number>, "digits"?: <zero padding>, "setup"?: <setup frame> }`', 'CE_RIG_SEQUENCE_OBJECT',
    );
  }
  const whole = (field: string, min: number): void => {
    const value = seq[field];
    if (value === undefined) return;
    // A number the file cannot carry is `refuseNumbersTheFileCannotCarry`'s,
    // one sentence for the whole family. This check runs inside the key scan,
    // before that walk, and printed a stated 1e309 as `null` (issue #881).
    if (typeof value === 'number' && !Number.isFinite(Math.fround(value))) return;
    if (typeof value !== 'number' || !Number.isInteger(value) || value < min) {
      throw new CompileError(
        `${where}: ${at}.${field} is ${JSON.stringify(value) ?? String(value)}; it is a whole number` +
          (min > 0 ? ` of at least ${min}` : min === 0 ? ' of at least 0' : '') +
          ' — `Sequence.getPath` writes `start + i` into the region name digit for digit, so a fraction names a ' +
          'region like `stem1.5` and a non-number names none', 'CE_RIG_SEQUENCE_INTEGER_FIELD',
      );
    }
  };
  if (seq.count === undefined) {
    throw new CompileError(
      `${where}: ${at} states no "count". The parser reads \`getValue(map, "count", 0)\` ` +
        '(`SkeletonJson.js:644`), so an omitted count is a series of NO frames: the attachment loads holding no ' +
        'region and draws nothing, without an error. State how many frames the series has.', 'CE_RIG_SEQUENCE_COUNT_REQUIRED',
    );
  }
  whole('count', 1);
  whole('start', 0);
  whole('digits', 0);
  whole('setup', 0);
  const count = seq.count as number;
  if (typeof seq.setup === 'number' && Number.isFinite(Math.fround(seq.setup)) && Number.isFinite(Math.fround(count)) && seq.setup >= count) {
    throw new CompileError(
      `${where}: ${at}.setup is ${seq.setup}, and a ${count}-frame series has frames 0 to ${count - 1}. ` +
        '`Sequence.resolveIndex` clamps an index at or past the end to the LAST frame (measured: `setup: 7` on ' +
        'four frames showed frame 4), so this would show a frame the spec does not name. `setup` is 0-based.', 'CE_RIG_SEQUENCE_SETUP_RANGE',
    );
  }
  for (const [field, why] of [
    ['image', 'an image names ONE region and a sequence names `count` of them — the frames are the regions ' +
      '`<path><number>`, and on the loose route each is the PNG of that name in the images directory'],
    ['generator', 'a generator traces one plate, and which frame of the series it should trace is not something ' +
      'the spec says — author the geometry, which every frame shares'],
  ] as const) {
    if (att[field] !== undefined) {
      throw new CompileError(`${where}: ${who} states "${field}" beside "sequence"; ${why}. Remove "${field}".`, 'CE_RIG_SEQUENCE_CONFLICTING_FIELD');
    }
  }
}

/**
 * Refuse every key of this rig spec that no schema row declares.
 *
 * ⭐ It walks the file rather than the emitter's route, and that is the whole
 * design. `compile` reaches an attachment only through a slot it is going to
 * draw and a `setup` entry only through a slot that has attachments, so a check
 * riding along with the emitter inherits its blind spots — which is how issue
 * #293's refusal sat green for three weeks on exactly the half-finished rigs it
 * was written for. Every node of the document is visited here, whether or not
 * anything downstream would have looked at it.
 *
 * A node that is not an object is left alone: its shape is somebody else's
 * refusal, and naming its keys would be a second opinion on a fault already
 * reported (see the note at the head of `parseMotionSpec`).
 */
export function visitRigShapes(
  raw: Record<string, unknown>,
  where: string,
  keys: typeof RIG_KEYS,
  generatorShape: (gen: Record<string, unknown>, who: string) => keyof typeof RIG_KEYS,
) {
  const visits: Array<{ node: Record<string, unknown>; shape: keyof typeof RIG_KEYS; path: Array<string | number> }> = [];
  const at = (node: unknown, shape: keyof typeof RIG_KEYS, what: string, path: Array<string | number>): void => {
    if (!isObj(node)) return;
    refuseUnknownKeys(node, keys[shape], where, what);
    visits.push({ node, shape, path });
  };

  at(raw, 'RigSpec', 'this rig spec', []);
  at(raw.skeleton, 'RigSkeletonHeader', '"skeleton"', ['skeleton']);
  if (isObj(raw.skeleton)) at(raw.skeleton.stageBox, 'RigStageBox', 'skeleton.stageBox', ['skeleton', 'stageBox']);

  for (const [i, bone] of (Array.isArray(raw.bones) ? raw.bones : []).entries()) {
    const who = isObj(bone) && typeof bone.name === 'string' ? `bone "${bone.name}"` : `bones[${i}]`;
    at(bone, 'RigBone', who, ['bones', i]);
    if (isObj(bone)) at(bone.from, 'RigBoneFrom', `${who}'s "from"`, ['bones', i, 'from']);
  }

  for (const [i, slot] of (Array.isArray(raw.slots) ? raw.slots : []).entries()) {
    at(slot, 'RigSlot', isObj(slot) && typeof slot.name === 'string' ? `slot "${slot.name}"` : `slots[${i}]`, ['slots', i]);
  }

  for (const [i, constraint] of (Array.isArray(raw.constraints) ? raw.constraints : []).entries()) {
    if (!isObj(constraint)) continue;
    const named = typeof constraint.name === 'string' ? `constraint "${constraint.name}"` : `constraints[${i}]`;
    const type = String(constraint.type);
    // An unknown `type` is `buildRigConstraint`'s refusal and names the five
    // that exist; there is no key set to check it against and no honest one to
    // guess, so it goes past here to the message that can say something.
    if (!Object.hasOwn(CONSTRAINT_SHAPE, type)) continue;
    at(constraint, CONSTRAINT_SHAPE[type], `${named} (${type})`, ['constraints', i]);
    for (const [from, entry] of Object.entries(isObj(constraint.properties) ? constraint.properties : {})) {
      at(entry, 'RigTransformProperty', `${named} properties."${from}"`, ['constraints', i, 'properties', from]);
      if (!isObj(entry)) continue;
      for (const [to, driven] of Object.entries(isObj(entry.to) ? entry.to : {})) {
        at(driven, 'RigTransformTo', `${named} properties."${from}".to."${to}"`, ['constraints', i, 'properties', from, 'to', to]);
      }
    }
  }

  for (const [name, event] of Object.entries(isObj(raw.events) ? raw.events : {})) {
    at(event, 'RigEvent', `event "${name}"`, ['events', name]);
  }

  for (const [i, stop] of (Array.isArray(raw.stops) ? raw.stops : []).entries()) {
    const who = isObj(stop) && typeof stop.chain === 'string' ? `stop "${stop.chain}"` : `stops[${i}]`;
    at(stop, 'RigStop', who, ['stops', i]);
    if (isObj(stop)) at(stop.lower, 'RigStopLower', `${who}'s "lower"`, ['stops', i, 'lower']);
  }

  if (isObj(raw.invariants)) {
    at(raw.invariants, 'RigInvariants', '"invariants"', ['invariants']);
    for (const [i, rule] of (Array.isArray(raw.invariants.detached) ? raw.invariants.detached : []).entries()) {
      at(rule, 'RigDetachedRule', `invariants.detached[${i}]`, ['invariants', 'detached', i]);
    }
    for (const [i, rule] of (Array.isArray(raw.invariants.deformMayFold) ? raw.invariants.deformMayFold : []).entries()) {
      at(rule, 'RigDeformFoldExemption', `invariants.deformMayFold[${i}]`, ['invariants', 'deformMayFold', i]);
    }
    for (const [i, rule] of (Array.isArray(raw.invariants.consumerDrivenMix) ? raw.invariants.consumerDrivenMix : []).entries()) {
      at(rule, 'RigConsumerDrivenMix', `invariants.consumerDrivenMix[${i}]`, ['invariants', 'consumerDrivenMix', i]);
    }
    at(raw.invariants.idleDrivesMeshes, 'RigIdleDrivesMeshes', 'invariants.idleDrivesMeshes', ['invariants', 'idleDrivesMeshes']);
    for (const [i, rule] of (Array.isArray(raw.invariants.axes) ? raw.invariants.axes : []).entries()) {
      at(rule, 'RigAxis', `invariants.axes[${i}]`, ['invariants', 'axes', i]);
    }
  }

  for (const [skinName, skin] of Object.entries(isObj(raw.skins) ? raw.skins : {})) {
    if (!isObj(skin)) continue;
    // The long form's own key check is `splitRigSkin`'s and it already names the
    // likeliest cause (a slot left outside `attachments`), so it is reused
    // rather than restated — one refusal per fault.
    const parts = splitRigSkin(skin as RigSkin, `${where}: skin "${skinName}"`);
    // The long form's own lists are typed too; `splitRigSkin` has just refused
    // a key outside them, so the row's keys are the node's keys.
    if (parts.explicit) visits.push({ node: skin, shape: 'RigSkinEntry', path: ['skins', skinName] });
    const base: Array<string | number> = parts.explicit ? ['skins', skinName, 'attachments'] : ['skins', skinName];
    for (const [slot, placeholders] of Object.entries(parts.attachments)) {
      if (!isObj(placeholders)) continue;
      for (const [placeholder, att] of Object.entries(placeholders)) {
        const attachmentLabel = `skin "${skinName}" slot "${slot}" attachment "${placeholder}"`;
        if (!isObj(att)) {
          throw new CompileError(
            `${where}: ${attachmentLabel} is ${JSON.stringify(att) ?? String(att)}; an attachment must be an object`, 'CE_RIG_ATTACHMENT_OBJECT',
          );
        }
        // `type` absent means `region` — the parser's own default (`:539`).
        // A mesh carrying `source` is a LINKED mesh — `type: "mesh"` and
        // `type: "linkedmesh"` share one parser branch and the `source` key is
        // what decides (`:568-569`, `:582`; SPEC_COVERAGE part 1-6). So its keys
        // are checked against the LINK's shape whichever of the two spellings it
        // used: against a mesh's the fault came out as *2 keys this compiler does
        // not read: "source", "skin" … fix the spelling or remove it*, where
        // removing `source` is what unmakes the linked mesh. Until issue #691
        // this branch skipped the check entirely, because the construct had no
        // key set of its own to check against.
        const stated = att.type === undefined ? 'region' : String(att.type);
        const type = stated === 'mesh' && att.source !== undefined ? 'linkedmesh' : stated;
        if (!Object.hasOwn(ATTACHMENT_SHAPE, type)) continue;
        // Before the key check, so a `sequence` on a kind that has no texture is
        // named as that — "a key this compiler does not read … fix the spelling"
        // would send the author hunting for a typo in a word spelled right.
        if (att.sequence !== undefined && !(SEQUENCE_ATTACHMENT_TYPES as readonly string[]).includes(type)) {
          throw new CompileError(
            `${where}: ${attachmentLabel} is a ${type} and states a "sequence". A sequence is a numbered series of atlas ` +
              `regions, and only the ${SEQUENCE_ATTACHMENT_TYPES.length} kinds that draw a region carry one — ` +
              `${SEQUENCE_ATTACHMENT_TYPES.join(', ')} (\`readAttachment\` calls \`readSequence\` in exactly those ` +
              `branches, \`SkeletonJson.js:530\` and \`:561\`); on a ${type} the parser never reads the key, so the ` +
              'series would be dropped in silence. Remove it, or put it on a region or a mesh.', 'CE_RIG_SEQUENCE_ATTACHMENT_KIND',
          );
        }
        const here = [...base, slot, placeholder];
        at(att, ATTACHMENT_SHAPE[type], `${attachmentLabel} (${type})`, here);
        if (type === 'clipping') at(att.alphaClip, 'RigAlphaClip', `${attachmentLabel} alphaClip`, [...here, 'alphaClip']);
        if (att.sequence !== undefined) {
          at(att.sequence, 'RigSequence', `${attachmentLabel} "sequence"`, [...here, 'sequence']);
          checkRigSequence(att, attachmentLabel, where);
        }
        for (const [i, vertex] of (Array.isArray(att.weights) ? att.weights : []).entries()) {
          for (const [j, binding] of (Array.isArray(vertex) ? vertex : []).entries()) {
            at(binding, 'RigMeshBinding', `${attachmentLabel} weights[${i}][${j}]`, [...here, 'weights', i, j]);
          }
        }
        at(att.depth, 'RigDepthMap', `${attachmentLabel} depth`, [...here, 'depth']);
        if (!isObj(att.generator)) continue;
        const gen = att.generator;
        const genShape = generatorShape(gen, attachmentLabel);
        at(gen, genShape, `${attachmentLabel} generator (${String(gen.kind)})`, [...here, 'generator']);
        at(gen.bias, 'RigMeshBias', `${attachmentLabel} generator.bias`, [...here, 'generator', 'bias']);
        at(gen.depth, 'RigDepthMap', `${attachmentLabel} generator.depth`, [...here, 'generator', 'depth']);
        at(gen.soft, 'RigSoftRegion', `${attachmentLabel} generator.soft`, [...here, 'generator', 'soft']);
        at(gen.falloff, 'RigSegmentsFalloff', `${attachmentLabel} generator.falloff`, [...here, 'generator', 'falloff']);
        at(gen.influence, 'RigSegmentsInfluence', `${attachmentLabel} generator.influence`, [...here, 'generator', 'influence']);
        for (const [i, entry] of (Array.isArray(gen.bones) ? gen.bones : []).entries()) {
          at(entry, 'RigSegmentSpan', `${attachmentLabel} generator.bones[${i}]`, [...here, 'generator', 'bones', i]);
        }
      }
    }
  }
  return visits;
}


/**
 * A rig-spec path in the words the other refusals in this file use for it:
 * `bone "hip" x`, `constraint "aim" mixRotate`, `skin "default" slot "tail"
 * attachment "tail" weights[0][1].x`, `event "step" float`. Anything else is
 * the dotted path, which names every number exactly.
 */
export function rigPlace(raw: Record<string, unknown>): (path: ReadonlyArray<string | number>) => string {
  const named = (list: unknown, i: number, kind: string, plural: string): string => {
    const node = Array.isArray(list) ? list[i] : undefined;
    return isObj(node) && typeof node.name === 'string' ? `${kind} ${JSON.stringify(node.name)}` : `${plural}[${i}]`;
  };
  const rest = (path: ReadonlyArray<string | number>): string => {
    const tail = dottedPath(path);
    return tail === '' ? '' : ` ${tail}`;
  };
  return (path) => {
    const [head, second] = path;
    if (typeof second === 'number') {
      if (head === 'bones') return `${named(raw.bones, second, 'bone', 'bones')}${rest(path.slice(2))}`;
      if (head === 'slots') return `${named(raw.slots, second, 'slot', 'slots')}${rest(path.slice(2))}`;
      if (head === 'constraints') return `${named(raw.constraints, second, 'constraint', 'constraints')}${rest(path.slice(2))}`;
      if (head === 'stops') {
        const node = Array.isArray(raw.stops) ? raw.stops[second] : undefined;
        const who = isObj(node) && typeof node.chain === 'string' ? `stop ${JSON.stringify(node.chain)}` : `stops[${second}]`;
        return `${who}${rest(path.slice(2))}`;
      }
    }
    if (head === 'events' && typeof second === 'string') return `event ${JSON.stringify(second)}${rest(path.slice(2))}`;
    if (head === 'skins' && typeof second === 'string') {
      const inner = path[2] === 'attachments' ? path.slice(3) : path.slice(2);
      const [slot, attachment] = inner;
      if (typeof slot === 'string' && typeof attachment === 'string') {
        return `skin ${JSON.stringify(second)} slot ${JSON.stringify(slot)} attachment ${JSON.stringify(attachment)}${rest(inner.slice(2))}`;
      }
      return `skin ${JSON.stringify(second)}${rest(path.slice(2))}`;
    }
    return dottedPath(path);
  };
}
