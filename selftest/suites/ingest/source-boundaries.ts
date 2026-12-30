import { ingest, IngestSpecRefused } from '../../../src/ingest.ts';
import type { Say } from './round-trip.ts';

export function runSourceBoundaries(say: Say): void {
  const opts = { name: 'boundaries', art: 'none' as const, source: 'skeleton.json', version: '0' };
  const driven = { name: 'spring', type: 'physics', bone: 'arm', x: 1 };
  const inert = { ...driven, x: 0 };
  const source = {
    skeleton: { spine: '4.3' },
    bones: [{ name: 'root' }, { name: 'arm', parent: 'root' }],
    slots: [{ name: 'tip', bone: 'arm' }],
    constraints: [driven],
  };
  const read = (wave: unknown) => ingest({ ...source, animations: { wave } }, opts);
  const clean = read({
    bones: { arm: { rotate: [{}] } },
    slots: { tip: { attachment: [{}] } },
    physics: { spring: { strength: [{ value: 2 }] } },
  });
  const tracks = clean.motion.animations.wave.tracks;
  const carried = !clean.findings.some(f => f.kind === 'blocker')
    && tracks.map(track => track.property).join(',') === 'rotate,attachment,strength'
    && tracks.every(track => track.keys.length === 1 && track.keys[0].t === 0);
  say('IG104_DECLARED_TIMELINE_TARGETS_AND_EMPTY_KEY_OBJECTS_SURVIVE', carried,
    JSON.stringify({ tracks, findings: clean.findings.filter(f => f.kind === 'blocker') }),
    'An empty key object states the defaults. A missing key object cannot make that claim.');

  const badShapes: string[] = [];
  for (const [wave, path, expected] of [
    [null, 'animations.wave', 'object'],
    [{ bones: { arm: { rotate: { time: 1 } } } }, 'wave.bones.arm.rotate', 'array'],
    [{ bones: { arm: { rotate: [null] } } }, 'wave.bones.arm.rotate[0]', 'object'],
    [{ events: true }, 'wave.events', 'array'],
  ] as const) {
    const blocks = read(wave).findings.filter(f => f.kind === 'blocker');
    if (blocks.length !== 1 || blocks[0].code !== 'TIMELINE_FIELD' || blocks[0].where !== path || !blocks[0].detail.includes(expected)) {
      badShapes.push(`${path} expected ${expected}, got ${JSON.stringify(blocks)}`);
    }
  }
  say('IG105_MALFORMED_TIMELINES_CANNOT_DISAPPEAR_OR_GAIN_DEFAULT_KEYS', !badShapes.length,
    badShapes.join('\n') || 'A null animation, non-array rotate and events, and null rotate key each name their path and required shape.',
    'The object and array readers skip malformed entries, and an empty object would turn null into a real key.');

  const missing: string[] = [];
  for (const [wave, path, target] of [
    [{ bones: { lost: { rotate: [{}] } } }, 'wave.bones.lost', 'bone'],
    [{ slots: { lost: { attachment: [{}] } } }, 'wave.slots.lost', 'slot'],
    [{ physics: { lost: { mix: [{}] } } }, 'wave.physics.lost', 'physics'],
    [{ ik: { spring: [{ mix: 1 }] } }, 'wave.ik.spring', 'ik'],
  ] as const) {
    const blocks = read(wave).findings.filter(f => f.kind === 'blocker');
    if (blocks.length !== 1 || blocks[0].code !== 'TIMELINE_FIELD' || blocks[0].where !== path || !blocks[0].detail.includes(target)) {
      missing.push(`${path} expected ${target}, got ${JSON.stringify(blocks)}`);
    }
  }
  say('IG106_TIMELINE_TARGETS_RESOLVE_IN_THEIR_OWN_NAMESPACE', !missing.length,
    missing.join('\n') || 'Unknown bone, slot and physics names and an IK track on a physics name each raised a named blocker.',
    'The motion parser sees the motion spec alone. A name of the wrong kind cannot resolve on the rig.');

  const omissions: string[] = [];
  const omitted = ingest({ ...source, constraints: [inert] }, opts);
  if (omitted.rig.constraints?.length || omitted.findings.some(f => f.kind === 'blocker')
    || !omitted.findings.some(f => f.code === 'PHYSICS_DRIVES_NOTHING' && f.kind === 'lossy')) {
    omissions.push('a single inert constraint should still be omitted with its loss');
  }
  const typo = ingest({ ...source, constraints: [{ ...inert, rotat: 1 }] }, opts);
  if (!typo.findings.some(f => f.code === 'CONSTRAINT_FIELD' && f.kind === 'blocker'
    && f.where.includes('spring') && f.detail.includes('rotat'))) omissions.push('an inert constraint hid an unknown component');
  for (const constraints of [[driven, inert], [inert, driven], [inert, inert], [{ ...inert, x: -Infinity }]]) {
    try {
      ingest({ ...source, constraints }, opts);
      omissions.push('an ambiguous or non-finite constraint escaped the parser');
    } catch (err) {
      if (!(err instanceof IngestSpecRefused)) throw err;
      const raw = err.rig.constraints;
      if (!Array.isArray(raw) || raw.length !== constraints.length
        || !err.findings.some(f => f.kind === 'blocker' && f.code === 'SPEC_REFUSED')
        || err.findings.some(f => f.code === 'PHYSICS_DRIVES_NOTHING')
        || (constraints.length === 2 && !err.message.includes('two physics constraints are called "spring"'))) omissions.push(err.message);
    }
  }
  say('IG107_INERT_PHYSICS_CANNOT_HIDE_DUPLICATES_OR_NONFINITE_VALUES', !omissions.length,
    omissions.join('\n') || 'A single inert constraint was omitted, its misspelled field was blocked, and three duplicate pairs and a non-finite component reached the parser.',
    'Dropping every constraint with an inert name could erase a driven constraint along with its namesake.');

  const badNames: string[] = [];
  for (const property of ['constructor', '__proto__']) {
    const timeline = read({ bones: { arm: { [property]: [{}] } } });
    const family = read({ physics: { spring: { [property]: [{}] } } });
    const constraint = ingest({ ...source, constraints: [{ type: property, name: 'spring' }] }, opts);
    if (!timeline.findings.some(f => f.kind === 'blocker' && f.code === 'BONE_TIMELINE' && f.where.includes(property))
      || !family.findings.some(f => f.kind === 'blocker' && f.code === 'PHYSICS_TIMELINE' && f.where.includes(property))
      || !constraint.findings.some(f => f.kind === 'blocker' && f.code === 'CONSTRAINT_TYPE' && f.detail.includes(property))) {
      badNames.push(property);
    }
  }
  say('IG108_INHERITED_PROPERTY_NAMES_ARE_NOT_TIMELINE_OR_CONSTRAINT_TYPES', !badNames.length,
    badNames.join(', ') || 'constructor and __proto__ both received BONE_TIMELINE, PHYSICS_TIMELINE and CONSTRAINT_TYPE.',
    'An inherited member of a lookup table cannot supply a field list or a track shape.');
}
