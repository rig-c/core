import { CompileError } from '../errors.ts';
import type { Rounder, TrackDeriveMember, TrackDeriveMemberValue, TrackDeriveReport } from './contract.ts';
import { depthOf } from './depth.ts';
import { readTurn } from './read-turn.ts';

export function evaluateTurn(
  derive: unknown,
  property: string,
  members: readonly TrackDeriveMember[],
  round: Rounder,
  where: string,
): TrackDeriveReport {
  const turn = readTurn(derive, property, where);
  const { kind, projections, projection, degrees, about, carried, narrowing } = turn;

  const rad = (degrees * Math.PI) / 180;
  const cosMinus1 = Math.cos(rad) - 1;
  const sin = Math.sin(rad);

  const values: TrackDeriveMemberValue[] = [];
  for (const member of members) {
    const depth = depthOf(turn.depth, member.name, members, where, kind);
    const u = member.at - about;
    if (projection === 'shift') {
      values.push({ member: member.name, at: u, depth, value: round((narrowing ? u * cosMinus1 : 0) - (depth - carried) * sin) });
      continue;
    }
    // A part behind the axis has no patch of front surface to foreshorten, and
    // `atan2(u, z)` there is an angle measured round the back — so the closed
    // form would silently evaluate a different model. Refused by name, which is
    // also FACE §2's "derive the sign from the draw order" as a check.
    if (depth <= 0) {
      throw new CompileError(
        `${where}: derive ${kind} projects onto "${property}" and member "${member.name}" states depth ${depth}. ` +
          'Foreshortening is cos(α − t)/cos α with α = atan2(coordinate, depth), which needs the part to be IN FRONT ' +
          'of the axis; at or behind it there is no front surface to narrow. A part behind the axis still takes the ' +
          `"${projections.shift}" projection, where a negative depth is exactly what swings it the other way.`, 'CE_TRACK_FORESHORTEN_DEPTH',
      );
    }
    const alpha = Math.atan2(u, depth);
    const scale = Math.cos(alpha - rad) / Math.cos(alpha);
    if (scale <= 0) {
      throw new CompileError(
        `${where}: derive ${kind} turns member "${member.name}" (${projections.coordinate}=${u}, depth=${depth}) past ` +
          `its own edge: α = ${round(alpha)} rad and the turn is ${round(rad)} rad, so cos(α − t) is ` +
          `${round(Math.cos(alpha - rad))} and the scale would be ${round(scale)}. A scale at or below 0 mirrors the ` +
          'drawing rather than narrowing it. The part has turned edge-on — the turn is past what this construction ' +
          'carries, and FACE §8 is the page that picks a construction from the angle.', 'CE_TRACK_FORESHORTEN_EDGE_ON',
      );
    }
    const value = round(scale);
    if (scale > 0 && value === 0) {
      throw new CompileError(
        `${where}: derive ${kind} on "${property}" gives member "${member.name}" a positive scale ${scale} that rounds to 0. ` +
          'A zero scale collapses the drawing. Reduce the turn or use a construction that carries it.',
        'CE_TRACK_FORESHORTEN_ZERO_GRID',
      );
    }
    values.push({ member: member.name, at: u, depth, value });
  }

  const c = projections.coordinate;
  const stated =
    `degrees=${degrees}` +
    (projection === 'shift' && turn.statesCarried ? ` carried=${carried}` : '') +
    (turn.statesAbout ? ` about=${about}` : '') +
    (projection === 'shift' && !narrowing ? ' narrowing=false' : '');
  const formula =
    projection === 'shift'
      ? narrowing
        ? `d${c} = (${c}−about)·(cos t − 1) − (depth − carried)·sin t`
        : `d${c} = −(depth − carried)·sin t`
      : `scale${c.toUpperCase()} = cos(α − t) / cos α,   α = atan2(${c}−about, depth)`;
  const derived =
    projection === 'shift'
      ? [
          `t = ${round(rad)} rad`,
          ...(narrowing ? [`cos t − 1 = ${round(cosMinus1)}`] : []),
          `sin t = ${round(sin)}`,
          `shift the parent carries = −carried·sin t = ${round(-carried * sin)}`,
        ]
      : [`t = ${round(rad)} rad`, `cos t = ${round(Math.cos(rad))}, which is the value on the axis (α = 0)`];


  return { kind, projection, stated, formula, derived, members: values };
}
