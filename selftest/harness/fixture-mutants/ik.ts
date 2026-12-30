import { validate } from '../../support/supplier-journal.ts';
import { type DocRecord } from '../../support/document-skin-probes.ts';
import { editJson } from '../../support/artifact-edits.ts';
import { type Mutant } from '../../support/legacy-fixture-rows.ts';

/**
 * Issue #1205's probe chain: the first three bones `[a, b, c]` where `c` is a
 * child of `b`, `b` of `a`, and `a` is not the root — spine-core throws posing
 * an ik whose first bone is the root, which would be a different refusal.
 * Found structurally, so a fixture edit moves the probe rather than breaking it.
 */
function ikProbeChain(bones: ReadonlyArray<{ name: string; parent?: string }>): [string, string, string] {
  for (const c of bones) {
    const b = bones.find((x) => x.name === c.parent);
    const a = bones.find((x) => x.name === b?.parent);
    if (b !== undefined && a !== undefined && a.parent !== undefined) return [a.name, b.name, c.name];
  }
  throw new Error('the fixture holds no chain of three bones below its root');
}

/**
 * One break of issue #1205: ik constraints over `pick(chain)` reaching for the
 * root at mix 1 — live, so the mute clause has nothing to say — forged into
 * the Spine file and, as the twin, into the model document.
 */
function ikShapeBreak(constraints: ReadonlyArray<{ name: string; pick: (chain: [string, string, string]) => string[] }>): Pick<Mutant, 'twin' | 'mutate'> {
  const forged = (bones: ReadonlyArray<{ name: string; parent?: string }>): Array<{ name: string; bones: string[]; target: string }> =>
    constraints.map((c) => ({ name: c.name, bones: c.pick(ikProbeChain(bones)), target: bones[0].name }));
  return {
    twin: {
      forge: (doc) => {
        for (const c of forged(doc.bones as Array<{ name: string; parent?: string }>)) (doc.constraints as DocRecord[]).push({ kind: 'ik', declaredIn: 'rig', ...c, mix: 1 });
      },
    },
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        const list = (Array.isArray(j.constraints) ? j.constraints : []) as unknown[];
        j.constraints = [...list, ...forged(j.bones as Array<{ name: string; parent?: string }>).map((c) => ({ type: 'ik', ...c, mix: 1 }))];
      }),
    }),
  };
}

/** A47's lines on a report, and whether exactly one of them opens with `head` and carries `tail`. */
function oneA47Line(report: ReturnType<typeof validate>, head: string, tail: string): { held: boolean; read: string } {
  const lines = report.failures.filter((f) => f.assertion === 'A47_IK_CONSTRAINT_NOT_MUTED_THROUGHOUT').map((f) => f.detail);
  return {
    held: lines.length === 1 && lines[0].startsWith(head) && lines[0].includes(tail),
    read: `${lines.length} A47 line(s)${lines.length ? `: ${lines.join(' | ')}` : ''}`,
  };
}

export { ikProbeChain, ikShapeBreak, oneA47Line };
