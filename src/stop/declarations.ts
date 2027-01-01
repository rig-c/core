import { CompileError } from '../errors.ts';
import { dottedPath, refuseNumbersTheFileCannotCarry } from '../keys.ts';
import type { RigConstraint } from '../rig/constraint-types.ts';
import { isObj } from '../rig/object.ts';
import type { RigBone } from '../rig/setup-types.ts';
import { stopFigure } from './bounds.ts';
import { stopNames, type ReadStop, type StopRange } from './types.ts';

/** Read the authored fields and resolve the swinging links and point's parent. */
export function readStops(declared: readonly unknown[], authored: ReadonlyMap<string, RigBone>, where: string): ReadStop[] {
  const stops: ReadStop[] = [];
  const stoppedBy = new Map<string, string>();
  for (const [i, entry] of declared.entries()) {
    if (!isObj(entry)) throw new CompileError(`${where}: stops[${i}] is ${JSON.stringify(entry)}; a stop is an object`, 'CE_STOP_DECLARATION_OBJECT');
    const chain = entry.chain;
    if (typeof chain !== 'string' || chain.length === 0) {
      throw new CompileError(`${where}: stops[${i}] needs a "chain" — the name its point, frame and aim are called after ("<chain>_touch", "<chain>_stop", "<chain>_stop_aim")`, 'CE_STOP_CHAIN_NAME_REQUIRED');
    }
    const who = `${where}: stop "${chain}"`;
    const links: unknown = entry.links;
    if (!Array.isArray(links) || links.length === 0 || !links.every((l): l is string => typeof l === 'string')) {
      throw new CompileError(`${who} states "links" ${JSON.stringify(links) ?? 'absent'}; it is the chain's swinging links, root first — a non-empty array of bone names`, 'CE_STOP_LINKS_ARRAY');
    }
    for (const [k, link] of links.entries()) {
      const bone = authored.get(link);
      if (bone === undefined) throw new CompileError(`${who}: links[${k}] names bone "${link}", which this rig does not declare`, 'CE_STOP_LINK_UNKNOWN');
      const other = stoppedBy.get(link);
      if (other !== undefined) {
        throw new CompileError(
          `${who}: links[${k}] "${link}" is already stopped by stop "${other}" — one drawn link "${link}_d" and one clamp "${link}_clamp" per link, so a link is stopped once`, 'CE_STOP_LINK_ALREADY_STOPPED',
        );
      }
      stoppedBy.set(link, chain);
      if (bone.from !== undefined) {
        throw new CompileError(`${who}: links[${k}] "${link}" takes its place from the manifest ("from"), and a stop copies the link's stated x, y and rotation onto its drawn link — state them`, 'CE_STOP_LINK_MANIFEST_POSITION');
      }
      if (bone.parent === undefined) {
        throw new CompileError(`${who}: links[${k}] "${link}" is the skeleton's root, and a stop hangs its frame and its drawn link where the link hangs — a link has a parent`, 'CE_STOP_LINK_ROOT');
      }
    }
    const against = entry.against;
    if (typeof against !== 'string' || against.length === 0) {
      throw new CompileError(`${who} needs "against" — the bone the point rides on, the leg the chain is held off`, 'CE_STOP_AGAINST_REQUIRED');
    }
    if (!authored.has(against)) throw new CompileError(`${who}: "against" names bone "${against}", which this rig does not declare`, 'CE_STOP_AGAINST_UNKNOWN');
    const at: unknown = entry.at;
    if (at === undefined) {
      throw new CompileError(`${who} states no "at" — the point on "${against}" the frame aims at, [x, y] in "${against}"'s local space; the compiler places no point of its own`, 'CE_STOP_AT_REQUIRED');
    }
    if (!Array.isArray(at) || at.length !== 2 || typeof at[0] !== 'number' || typeof at[1] !== 'number') {
      throw new CompileError(`${who} states "at" ${JSON.stringify(at)}; it is [x, y], two numbers in "${against}"'s local space`, 'CE_STOP_AT_PAIR');
    }
    // The public expandStops entry may be called without parseRigSpec's number check.
    const stopPlace = `stop ${JSON.stringify(chain)}`;
    refuseNumbersTheFileCannotCarry({ at }, where, (path) => `${stopPlace} ${dottedPath(path)}`);
    const range = (node: Record<string, unknown>, field: string): StopRange => {
      const out: StopRange = { inward: 0, outward: 0 };
      for (const end of ['inward', 'outward'] as const) {
        const v = node[end];
        if (typeof v !== 'number') {
          throw new CompileError(
            `${who} states no "${field}${end}" — degrees from the link's rest angle, counted positive away from "${against}"; the range is [inward, outward], and the compiler states neither end for you`, 'CE_STOP_RANGE_END_REQUIRED',
          );
        }
        out[end] = v;
      }
      refuseNumbersTheFileCannotCarry(out, where, (path) => `${stopPlace} ${field}${dottedPath(path)}`);
      if (out.inward > out.outward) {
        throw new CompileError(
          `${who}: "${field}inward" ${stopFigure(out.inward, 'stated')} is greater than "${field}outward" ${stopFigure(out.outward, 'stated')} — the range is [inward, outward] in degrees counted positive away from "${against}", and this one holds no angle`, 'CE_STOP_RANGE_REVERSED',
        );
      }
      return out;
    };
    const first = range(entry, '');
    const lowerRaw = entry.lower;
    let lower: StopRange | null = null;
    if (links.length > 1) {
      if (!isObj(lowerRaw)) {
        throw new CompileError(`${who} states no "lower" — the range [inward, outward] each link below the first may turn through off its own rest bend; the chain has ${links.length - 1} of them`, 'CE_STOP_LOWER_REQUIRED');
      }
      lower = range(lowerRaw, 'lower.');
    } else if (lowerRaw !== undefined) {
      throw new CompileError(`${who} states "lower" and its chain has one link — there is no link below the first for it to hold`, 'CE_STOP_LOWER_WITH_ONE_LINK');
    }
    stops.push({ who, chain, links, against, at: [at[0], at[1]], inward: first.inward, outward: first.outward, lower, names: stopNames(chain, links) });
  }
  return stops;
}

/** Check generated names before evaluating any stop's geometry. */
export function checkStopNames(stops: readonly ReadStop[], authored: ReadonlyMap<string, RigBone>, constraints: readonly RigConstraint[]): void {
  const generatedBones = new Map<string, string>();
  const generatedConstraints = new Map<string, string>();
  const authoredConstraints = new Set(constraints.filter(isObj).map((c) => `${String(c.type)} ${String(c.name)}`));
  for (const stop of stops) {
    const { names } = stop;
    const lowerDrawn = names.drawn.slice(1);
    for (const name of [names.frame, names.rel, names.drawn[0], ...lowerDrawn, names.point]) {
      if (authored.has(name)) throw new CompileError(`${stop.who} generates bone "${name}", which this rig already declares — rename the bone, or the stop's "chain"`, 'CE_STOP_GENERATED_BONE_DECLARED');
      const by = generatedBones.get(name);
      if (by !== undefined) throw new CompileError(`${stop.who} generates bone "${name}", which stop "${by}" generates too — rename one "chain"`, 'CE_STOP_GENERATED_BONE_COLLISION');
      generatedBones.set(name, stop.chain);
    }
    for (const [type, name] of [['ik', names.aim], ['transform', names.copy], ...names.clamp.map((c) => ['transform', c] as const)] as const) {
      const key = `${type} ${name}`;
      if (authoredConstraints.has(key)) throw new CompileError(`${stop.who} generates ${type} constraint "${name}", which this rig already declares — rename the constraint, or the stop's "chain"`, 'CE_STOP_GENERATED_CONSTRAINT_DECLARED');
      const by = generatedConstraints.get(key);
      if (by !== undefined) throw new CompileError(`${stop.who} generates ${type} constraint "${name}", which stop "${by}" generates too — rename one "chain"`, 'CE_STOP_GENERATED_CONSTRAINT_COLLISION');
      generatedConstraints.set(key, stop.chain);
    }
  }
}
