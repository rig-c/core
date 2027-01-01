import { keyIndexAt } from '../animation/curves.ts';
import { constraintInactiveWhy } from '../constraints/activity.ts';
import { TRANSFORM_MIXES, TRANSFORM_PROPERTIES, type CoreConstraintRecord } from '../constraints/records.ts';
import { physicsActive, type CorePhysicsRecord } from '../constraints_physics/records.ts';
import { EVERY_GLOBAL_PHYSICS, unnamedPhysicsTargets } from '../constraints_physics/timelines.ts';
import type { AdditiveTimeline } from './catalogue.ts';
import { addField, blendMoves, channelsAt, type CellProbe } from './samples.ts';

type ConstraintTimeline = Extract<AdditiveTimeline, { constraint: string }>;

/**
 * A constraint's timelines follow the solver's activity rule except for a
 * slider. Its timelines still write when the dial bone is inactive, as
 * measured under a view that lacks that skin-required bone.
 */
function applies(record: CoreConstraintRecord, active: ReadonlySet<string>): boolean {
  if (record.kind === 'physics') return physicsActive(record, active);
  const why = constraintInactiveWhy(record, active);
  return why === null || (record.kind === 'slider' && why !== 'skin');
}

function recordsOf(probe: CellProbe, t: ConstraintTimeline): CoreConstraintRecord[] {
  const { constraints } = probe.doc;
  if (t.group === 'physics' && t.constraint === EVERY_GLOBAL_PHYSICS) {
    return unnamedPhysicsTargets(
      constraints.flatMap((c): CorePhysicsRecord[] => (c.record?.kind === 'physics' ? [c.record] : [])),
      t.word,
      (r) => physicsActive(r, probe.active),
    );
  }
  const record = constraints.find((c) => c.kind === t.group && c.name === t.constraint)?.record;
  return record !== undefined && applies(record, probe.active) ? [record] : [];
}

/** The keyed fields this timeline moves, with their setup values. */
function constraintFields(t: ConstraintTimeline, r: CoreConstraintRecord): Array<{ field: string; setup: number; channel: number }> {
  if (t.group === 'transform' && r.kind === 'transform') return TRANSFORM_PROPERTIES.map((p, channel) => ({ field: TRANSFORM_MIXES[p], setup: r.mixes[p], channel }));
  if (t.group === 'path' && r.kind === 'path') {
    if (t.word === 'position') return [{ field: 'position', setup: r.position, channel: 0 }];
    if (t.word === 'mix') return [{ field: 'mixRotate', setup: r.mixRotate, channel: 0 }, { field: 'mixX', setup: r.mixX, channel: 1 }, { field: 'mixY', setup: r.mixY, channel: 2 }];
    return [{ field: 'spacing', setup: r.spacing, channel: 0 }];
  }
  if (t.group === 'physics' && r.kind === 'physics' && t.word !== 'reset') {
    if (t.word === 'mass') return [{ field: 'massInverse', setup: r.massInverse, channel: 0 }];
    return [{ field: t.word, setup: r[t.word], channel: 0 }];
  }
  if (t.group === 'slider' && r.kind === 'slider') return [{ field: t.word, setup: r[t.word], channel: 0 }];
  if (t.group === 'ik' && r.kind === 'ik') return [{ field: 'mix', setup: r.mix, channel: 0 }, { field: 'softness', setup: r.softness, channel: 1 }];
  return [];
}

export function probeConstraint(probe: CellProbe, t: ConstraintTimeline): void {
  for (const r of recordsOf(probe, t)) {
    // A kind that writes with no field to compare moves the pose wherever it applies. Only a plant makes reset one.
    if (t.group === 'physics' && t.word === 'reset' && probe.mode === 'writes') probe.wrote = true;
    const fields = constraintFields(t, r);
    for (const time of probe.times) {
      const values = channelsAt(t.keys, time);
      for (const { field, setup, channel } of fields) {
        const current = setup + probe.shift;
        const value = values[channel];
        if (probe.mode === 'adds') addField(probe, `constraint:${r.name}.${field}`, time, current, value);
        // A mass is keyed as a mass and posed as its inverse.
        else if (field === 'massInverse') {
          const mass = 1 / current;
          if (String(1 / (mass + (value - mass))) !== String(current)) probe.wrote = true;
        } else if (blendMoves(current, value)) probe.wrote = true;
      }
      // The displaced pose moved the bend direction; the setup pose holds the setup flags.
      if (t.group === 'ik' && r.kind === 'ik') {
        const i = keyIndexAt(t.keys, time);
        const flags = i < 0 ? undefined : t.keys[i].flags;
        if (flags !== undefined && (probe.state === 'displaced' || flags.bendPositive !== r.bendPositive || flags.compress !== r.compress || flags.stretch !== r.stretch)) probe.wrote = true;
      }
    }
  }
}
