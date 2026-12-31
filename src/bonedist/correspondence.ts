import { BONEDIST_SPEC } from '../correspondence.ts';
import { BoneDistError } from './report.ts';

/**
 * Which candidate bone is which reference bone, and which shot is which shot.
 *
 * ⭐ An **input**. A candidate is entitled to its own vocabulary
 * (`docs/LADDER.md`, the honesty rule), so any mapping this file worked out for
 * itself would be a guess dressed as a measurement — and a wrong guess reads as
 * a rig that poses wrongly, which is the one conclusion a stage-3 figure is for.
 */
export interface Correspondence {
  /** Where it came from: a path, or `identity`. Printed with every figure. */
  source: string;
  /** candidate bone name -> reference bone name. */
  bones: Map<string, string>;
  /** candidate animation name -> reference animation name, or null for by-name. */
  animations: Map<string, string> | null;
}

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function stringMap(v: unknown, what: string, path: string): Map<string, string> {
  if (!isObj(v)) throw new BoneDistError(`${path}: \`${what}\` must be an object of "candidate": "reference" pairs`);
  const out = new Map<string, string>();
  for (const [from, to] of Object.entries(v)) {
    if (typeof to !== 'string') {
      throw new BoneDistError(`${path}: \`${what}.${from}\` must be a string naming a reference ${what.slice(0, -1)}`);
    }
    out.set(from, to);
  }
  return out;
}

// Both identity's Map and the frame lookup by name would silently lose a
// second declaration. Different candidates may still name the same target.
export function uniqueBoneNames(names: string[], side: 'candidate' | 'reference'): Set<string> {
  const seen = new Set<string>();
  for (const name of names) {
    if (seen.has(name)) throw new BoneDistError(`${side}: duplicate bone "${name}", expected a unique name for each bone`);
    seen.add(name);
  }
  return seen;
}

export function parseCorrespondence(source: string, text: string): Correspondence {
  const parsed: unknown = JSON.parse(text);
  if (!isObj(parsed)) throw new BoneDistError(`${source}: expected a JSON object`);
  if (parsed.spec !== undefined && parsed.spec !== BONEDIST_SPEC) {
    throw new BoneDistError(`${source}: \`spec\` is ${JSON.stringify(parsed.spec)}, expected ${JSON.stringify(BONEDIST_SPEC)}`);
  }
  if (parsed.bones === undefined) {
    throw new BoneDistError(
      `${source}: no \`bones\` — a correspondence file states { "spec": "${BONEDIST_SPEC}", "bones": { "<candidate bone>": ` +
        '"<reference bone>" }, "animations"?: { "<candidate animation>": "<reference animation>" } }',
    );
  }
  return {
    source,
    bones: stringMap(parsed.bones, 'bones', source),
    animations: parsed.animations === undefined ? null : stringMap(parsed.animations, 'animations', source),
  };
}

export interface Pair {
  candidate: string;
  reference: string;
}

export function pairBones(correspondence: Correspondence, candidateBoneNames: string[], referenceBoneNames: Set<string>) {
  // A pair only counts when both ends exist. The rest is reported by name: a
  // correspondence naming a bone neither rig declares is a defect in the input,
  // and silently dropping it would let a figure be read over half a rig.
  const candidateSet = new Set(candidateBoneNames);
  const pairs: Pair[] = [];
  const candidateUnmatched: string[] = [];
  for (const [from, to] of correspondence.bones) {
    if (!candidateSet.has(from) || !referenceBoneNames.has(to)) {
      candidateUnmatched.push(referenceBoneNames.has(to) ? `${from} (no such candidate bone)` : `${from} -> ${to} (no such reference bone)`);
      continue;
    }
    pairs.push({ candidate: from, reference: to });
  }
  const paired = new Set(pairs.map((p) => p.reference));
  const referenceUnpaired = [...referenceBoneNames].filter((n) => !paired.has(n));
  return { pairs, candidateUnmatched, referenceUnpaired };
}

export function pairAnimations(correspondence: Correspondence, candidateAnimations: string[], referenceAnimations: Set<string>) {
  const shots: Pair[] = [];
  const candidateAnimationsUnmatched: string[] = [];
  for (const name of candidateAnimations) {
    const want = correspondence.animations?.get(name) ?? name;
    if (referenceAnimations.has(want)) shots.push({ candidate: name, reference: want });
    else candidateAnimationsUnmatched.push(correspondence.animations?.has(name) ? `${name} -> ${want}` : name);
  }
  const pairedShots = new Set(shots.map((s) => s.reference));
  const referenceAnimationsUnpaired = [...referenceAnimations].filter((n) => !pairedShots.has(n));
  return { shots, candidateAnimationsUnmatched, referenceAnimationsUnpaired };
}
