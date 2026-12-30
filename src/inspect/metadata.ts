import { InspectError } from './contract.ts';

/** Each bone's `length` off the skeleton file — Spine's default is 0, which is what a file that states none means. */
export function boneLengths(skeletonText: string): Map<string, number> {
  const parsed = JSON.parse(skeletonText) as { bones?: Array<{ name?: unknown; length?: unknown }> };
  const out = new Map<string, number>();
  for (const bone of parsed.bones ?? []) {
    if (typeof bone.name !== 'string') continue;
    out.set(bone.name, typeof bone.length === 'number' ? bone.length : 0);
  }
  return out;
}

/** One `invariants.axes` entry, as the model document's `rig.axes` spells it. */
export interface DeclaredAxis {
  name: string;
  through: [string, string];
  bones: string[];
  tolerance: number;
}

/** `rig.axes` off the build's model document, or the refusal saying why `declared` has nothing to read. */
export function declaredAxes(modelText: string | undefined): DeclaredAxis[] {
  if (modelText === undefined) {
    throw new InspectError(
      '--show declared reads invariants.axes from the skeleton.model.json `build` writes beside a skeleton, and there is none ' +
        'here whose spine.sha256 is this skeleton\'s — a Spine export states no rig invariants',
    );
  }
  const doc = JSON.parse(modelText) as { rig?: { axes?: unknown } };
  const axes = doc.rig?.axes;
  if (!Array.isArray(axes)) {
    throw new InspectError(
      '--show declared reads rig.axes from the skeleton.model.json beside this skeleton, and that document states no rig.axes — ' +
        'it was written by a rigc older than invariants.axes; build it again',
    );
  }
  return axes as DeclaredAxis[];
}
