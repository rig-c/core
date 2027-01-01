import { CompileError } from '../errors.ts';
import type { RigBone } from '../rig/setup-types.ts';
import type { ReadStop } from './types.ts';

/** Parents in the expanded tree, including the names a later stop can reuse. */
export function stopParents(stops: readonly ReadStop[], authored: ReadonlyMap<string, RigBone>): Map<string, string | undefined> {
  const parentOf = new Map<string, string | undefined>();
  for (const [name, bone] of authored) parentOf.set(name, bone.parent);
  for (const stop of stops) {
    const { names, links } = stop;
    parentOf.set(names.frame, authored.get(links[0])?.parent);
    parentOf.set(names.rel, names.frame);
    parentOf.set(names.drawn[0], names.frame);
    for (let k = 1; k < links.length; k++) parentOf.set(names.drawn[k], authored.get(links[k])?.parent);
    parentOf.set(names.point, stop.against);
  }
  return parentOf;
}

function ancestry(parentOf: ReadonlyMap<string, string | undefined>, name: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (let at = parentOf.get(name); at !== undefined && !seen.has(at); at = parentOf.get(at)) {
    seen.add(at);
    out.push(at);
  }
  return out;
}

export function checkStopAncestry(stops: readonly ReadStop[], parentOf: ReadonlyMap<string, string | undefined>): void {
  for (const stop of stops) {
    const { names, links } = stop;
    for (let k = 1; k < links.length; k++) {
      if (!ancestry(parentOf, links[k]).includes(names.drawn[k - 1])) {
        throw new CompileError(
          `${stop.who}: links[${k}] "${links[k]}" does not hang below "${names.drawn[k - 1]}", the drawn link of links[${k - 1}] — a chain's next link hangs from the drawn link above it, so the clamp that holds that one carries this one; parent it there`, 'CE_STOP_LINK_PARENT_CHAIN',
        );
      }
    }
    const held = new Set([names.frame, names.rel, ...names.drawn, ...links]);
    const under = [stop.against, ...ancestry(parentOf, stop.against)].find((b) => held.has(b));
    if (under !== undefined) {
      throw new CompileError(`${stop.who}: "against" "${stop.against}" hangs below "${under}", which the stop moves — the point would swing with the chain it holds off; name the leg`, 'CE_STOP_AGAINST_MOVES_WITH_STOP');
    }
  }
}

export function stopSetupBones(stop: ReadStop, parentOf: ReadonlyMap<string, string | undefined>, known: (name: string) => RigBone | undefined): RigBone[] {
  const { links, who } = stop;
  // The bones the angles are read through, root first: the first link's
  // ancestry and the leg's, each parent before its child.
  const chain: RigBone[] = [];
  const listed = new Set<string>();
  for (const tip of [links[0], stop.against]) {
    for (const name of [...ancestry(parentOf, tip).reverse(), tip]) {
      if (listed.has(name)) continue;
      const bone = known(name);
      if (bone === undefined) {
        throw new CompileError(`${who}: "${tip}" hangs below "${name}", which a later stop generates — declare that stop first, so its angles are known when this one is read`, 'CE_STOP_DEPENDENCY_ORDER');
      }
      if (bone.from !== undefined) {
        throw new CompileError(`${who}: "${name}" takes its place from the manifest ("from"), and a stop's angles are read off the setup pose this rig spec states — state its x, y and rotation`, 'CE_STOP_ANCESTOR_MANIFEST_POSITION');
      }
      listed.add(name);
      chain.push(bone);
    }
  }
  return chain;
}

export function checkLowerParents(stop: ReadStop, parentOf: ReadonlyMap<string, string | undefined>, authored: ReadonlyMap<string, RigBone>): void {
  const { names, links, who } = stop;
  for (let k = 1; k < links.length; k++) {
    for (let at = authored.get(links[k])?.parent; at !== undefined && at !== names.drawn[k - 1]; at = parentOf.get(at)) {
      const bone = authored.get(at);
      if (bone === undefined) break;
      const plain = (bone.scaleX ?? 1) === (bone.scaleY ?? 1) && (bone.scaleX ?? 1) > 0 && (bone.shearX ?? 0) === 0 && (bone.shearY ?? 0) === 0 && (bone.inherit ?? 'normal') === 'normal';
      if (!plain) {
        throw new CompileError(
          `${who}: "${at}", between links[${k}] "${links[k]}" and the drawn link above it, is scaled unevenly, sheared, reflected or inherits other than normally — a lower clamp reads the link's turn in its parent, and inward is a turn's sense`, 'CE_STOP_LOWER_PARENT_TRANSFORM',
        );
      }
    }
  }
}
