import { validate } from '../../support/supplier-journal.ts';
import { type Artifacts, editJson } from '../../support/artifact-edits.ts';

/** A string no emitted file carries, swapped for a literal JSON reads as Infinity (`1e309`). */
const OVERFLOW_TOKEN = '__rigc_overflow__';

type EmittedBone = { name: string; parent?: string } & Record<string, unknown>;

/**
 * The first bone with a parent that no bone hangs from — or, with `chained`,
 * the first such bone whose parent has a parent of its own, so a scale set on
 * both is a chain below the root.
 */
function leafBoneOf(bones: EmittedBone[], chained = false): EmittedBone {
  const leaf = bones.find(
    (b) =>
      b.parent !== undefined &&
      !bones.some((c) => c.parent === b.name) &&
      (!chained || bones.some((p) => p.name === b.parent && p.parent !== undefined)),
  );
  if (leaf === undefined) throw new Error(`the fixture has no leaf bone${chained ? ' under a non-root parent' : ''} to plant on`);
  return leaf;
}

/** The leaf a plant below edits, read back off the broken text. */
const leafOf = (a: Artifacts, chained = false): string =>
  leafBoneOf((JSON.parse(a.skeletonText) as { bones: EmittedBone[] }).bones, chained).name;

/** The first animation the emitted file declares. */
const firstAnimationOf = (a: Artifacts): string =>
  Object.keys((JSON.parse(a.skeletonText) as { animations: Record<string, unknown> }).animations)[0];

/** The emitted skeleton with `edit` applied to its first leaf bone, and every `OVERFLOW_TOKEN` written as `1e309`. */
function plantOverflow(text: string, edit: (j: Record<string, unknown>, leaf: EmittedBone) => void): string {
  return editJson(text, (j) => edit(j, leafBoneOf(j.bones as EmittedBone[]))).replaceAll(`"${OVERFLOW_TOKEN}"`, '1e309');
}

/** The emitted skeleton with `scaleX: factor` on a leaf bone and on its non-root parent. */
function plantScaleChain(text: string, factor: number): string {
  return editJson(text, (j) => {
    const bones = j.bones as EmittedBone[];
    const leaf = leafBoneOf(bones, true);
    leaf.scaleX = factor;
    const parent = bones.find((b) => b.name === leaf.parent);
    if (parent !== undefined) parent.scaleX = factor;
  });
}

/** Does an A10 failure carry every one of `parts`? The detail is the reading either way. */
function a10Names(report: ReturnType<typeof validate>, ...parts: string[]): { held: boolean; read: string } {
  const details = report.failures.filter((f) => f.assertion === 'A10_NO_NAN_AFTER_STEPPING').map((f) => f.detail);
  const held = details.some((d) => parts.every((p) => d.includes(p)));
  return { held, read: held ? `A10 names ${JSON.stringify(parts)}` : `A10 said ${JSON.stringify(details)}, not ${JSON.stringify(parts)}` };
}

/**
 * Is A10's one detail exactly `sentence` — or, with `whole: false`, does it open
 * with it? The prefix form is only for a sentence that goes on to quote the
 * runtime's own mode table, which is not a row's to restate. Issue #902 is why
 * M94 and M95b read this way rather than through `a10Names`: #902 moved where
 * the setup pose is posed, and "the sentence on an animated rig did not move"
 * is a claim only a whole-sentence comparison can hold.
 */
function a10Is(report: ReturnType<typeof validate>, sentence: string, whole = true): { held: boolean; read: string } {
  const details = report.failures.filter((f) => f.assertion === 'A10_NO_NAN_AFTER_STEPPING').map((f) => f.detail);
  const held = details.length === 1 && (whole ? details[0] === sentence : details[0].startsWith(sentence));
  return {
    held,
    read: held
      ? `A10 says ${JSON.stringify(sentence)}${whole ? ', whole' : ' …'}`
      : `A10 said ${JSON.stringify(details)}, not one detail ${whole ? 'reading' : 'opening'} ${JSON.stringify(sentence)}`,
  };
}

/**
 * `a10Is` on a static rig, and the stats line saying the stepping clause had
 * nothing to step (issue #902) — the half of the reading a PASS row, which
 * carries no detail, can only give there.
 */
function a10SaysOnAStaticRig(report: ReturnType<typeof validate>, sentence: string, whole = true): { held: boolean; read: string } {
  const said = a10Is(report, sentence, whole);
  const stepping = report.stats.nanStepping;
  return {
    held: said.held && stepping === 'skipped',
    read: `${said.read}; the stats line has nanStepping=${String(stepping)}${stepping === 'skipped' ? '' : ', not skipped'}`,
  };
}

export {
  OVERFLOW_TOKEN,
  leafOf,
  firstAnimationOf,
  plantOverflow,
  plantScaleChain,
  a10Names,
  a10Is,
  a10SaysOnAStaticRig,
};
