import { CompileError } from '../errors.ts';
import type { TrackDeriveMember } from './contract.ts';

/**
 * One member's depth, from either shape of the field.
 *
 * A depth table names the members it keys. A scalar is allowed for one member
 * only: a number for several members is the shared value `groups` already keys
 * with a plain `v` (issue #295).
 */
export function depthOf(
  depth: unknown,
  member: string,
  members: readonly TrackDeriveMember[],
  where: string,
  kind: string,
): number {
  if (typeof depth === 'number') {
    if (members.length !== 1) {
      throw new CompileError(
        `${where}: derive ${kind} states one depth ${depth} for ${members.length} members ` +
          `(${members.map((m) => m.name).join(', ')}). One number for every member is the shared value a plain "v" ` +
          'already keys — state a depth per member, as { "member": z, … }.', 'CE_TRACK_GROUP_SHARED_DEPTH',
      );
    }
    return num(depth, 'depth', where);
  }
  if (depth === null || typeof depth !== 'object' || Array.isArray(depth)) {
    throw new CompileError(
      `${where}: derive ${kind} has depth ${JSON.stringify(depth)}; it is a number on a bone track and ` +
        '{ "member": z, … } on a group track', 'CE_TRACK_DEPTH_SHAPE',
    );
  }
  const table = depth as Record<string, unknown>;
  const stated = Object.keys(table);
  const known = new Set(members.map((m) => m.name));
  for (const name of stated) {
    if (!known.has(name)) {
      throw new CompileError(
        `${where}: derive ${kind} states a depth for "${name}", which this track does not key ` +
          `(its members are: ${members.map((m) => m.name).join(', ')})`, 'CE_TRACK_DEPTH_MEMBER_UNKNOWN',
      );
    }
  }
  if (!Object.hasOwn(table, member)) {
    throw new CompileError(
      `${where}: derive ${kind} states no depth for member "${member}" ` +
        `(it states: ${stated.length ? stated.join(', ') : 'nothing'}). ` +
        'A depth is refused rather than defaulted: a member silently at depth 0 would be keyed with a DIFFERENT ' +
        'model from the ones beside it, and that is exactly the error a table of six is written to make visible.', 'CE_TRACK_DEPTH_MEMBER_REQUIRED',
    );
  }
  return num(table[member], `depth.${member}`, where);
}

/** One required finite number, refused by field name rather than compiled as a NaN. */
export function num(value: unknown, field: string, where: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new CompileError(`${where}: derive field "${field}" is ${JSON.stringify(value)}; it is a finite number the spec has to state`, 'CE_TRACK_FIELD_NUMBER_FINITE');
  }
  return value;
}
