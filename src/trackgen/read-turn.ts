import { CompileError } from '../errors.ts';
import { TRACK_DERIVE_KINDS, TRACK_DERIVE_PROJECTIONS, type TrackDeriveKind, type TrackDeriveReport } from './contract.ts';
import { num } from './depth.ts';

export function readTurn(derive: unknown, property: string, where: string) {
  if (derive === null || typeof derive !== 'object' || Array.isArray(derive)) {
    throw new CompileError(`${where}: "derive" is ${JSON.stringify(derive)}; it is an object with a "kind"`, 'CE_TRACK_DERIVE_OBJECT');
  }
  const kind = (derive as { kind?: unknown }).kind;
  if (typeof kind !== 'string' || !(TRACK_DERIVE_KINDS as readonly string[]).includes(kind)) {
    throw new CompileError(
      `${where}: "derive" has kind ${JSON.stringify(kind)}; this spec evaluates ${TRACK_DERIVE_KINDS.join(', ')}. ` +
        'A model that is none of those is still authorable as a per-member "v" map, or as one track per member.', 'CE_TRACK_DERIVE_KIND',
    );
  }
  const turn = derive as {
    degrees?: unknown;
    depth?: unknown;
    about?: unknown;
    carried?: unknown;
    narrowing?: unknown;
  };
  const projections = TRACK_DERIVE_PROJECTIONS[kind as TrackDeriveKind];
  const projection: TrackDeriveReport['projection'] =
    property === projections.shift ? 'shift' : property === projections.foreshorten ? 'foreshorten' : refuseProperty(kind, property, where);

  const degrees = num(turn.degrees, 'degrees', where);
  const about = turn.about === undefined ? 0 : num(turn.about, 'about', where);
  // `carried` is subtracted from a depth, and the foreshortening does not read a
  // depth difference at all — it reads the member's own angle off the axis. So a
  // `carried` here changes nothing, and a parameter that changes nothing is a
  // reader's false lead about which model produced the numbers.
  if (projection === 'foreshorten' && turn.carried !== undefined) {
    throw new CompileError(
      `${where}: derive ${kind} states carried=${JSON.stringify(turn.carried)} on a "${property}" track, and the ` +
        'foreshortening reads no depth difference — it is cos(α − t)/cos α, where α is the member\'s own angle off the ' +
        `axis. "carried" belongs on the "${projections.shift}" track, whose shared shift is the thing it names.`, 'CE_TRACK_CARRIED_PROJECTION',
    );
  }
  if (projection === 'foreshorten' && turn.narrowing !== undefined) {
    throw new CompileError(
      `${where}: derive ${kind} states narrowing=${JSON.stringify(turn.narrowing)} on a "${property}" track, and a ` +
        `"${property}" track IS the foreshortening — its whole output is cos(α − t)/cos α. "narrowing" belongs on the ` +
        `"${projections.shift}" track, where it drops (${projections.coordinate}−about)·(cos t − 1) from the displacement; ` +
        `to turn without narrowing the plate's scale, omit the "${property}" track.`, 'CE_TRACK_NARROWING_PROJECTION',
    );
  }
  const carried = turn.carried === undefined ? 0 : num(turn.carried, 'carried', where);
  const narrowing = turn.narrowing !== false;

  return {
    kind: kind as TrackDeriveKind,
    projections,
    projection,
    degrees,
    depth: turn.depth,
    about,
    carried,
    narrowing,
    statesAbout: turn.about !== undefined,
    statesCarried: turn.carried !== undefined,
  };
}

/**
 * The property refusal, as its own function so the message can list both
 * projections rather than only the one that missed.
 */
function refuseProperty(kind: string, property: string, where: string): never {
  const p = TRACK_DERIVE_PROJECTIONS[kind as TrackDeriveKind];
  throw new CompileError(
    `${where}: derive ${kind} has no projection onto "${property}". It projects onto "${p.shift}" (the displacement, ` +
      `FACE §3) and "${p.foreshorten}" (the narrowing, FACE §5), and onto nothing else — a turn about one axis moves ` +
      `nothing along it, so a paired "translate"/"scale" would need a second channel this model does not state. ` +
      'State the axis, or write the values as a per-member "v" map.', 'CE_TRACK_PROPERTY_PROJECTION',
  );
}
