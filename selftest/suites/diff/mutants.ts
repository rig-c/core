import { mkdtempSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { compile, editorNamesInOrder } from '../../../src/compile.ts';
import { harnessTemp } from '../../support/harness-temp.ts';
import { ROOT } from '../../support/root.ts';

/**
 * The third fixture, and the only one with a slider in it (issue #1078): issue
 * #1040's probe, rebuilt from `gallery/look` — the gallery's one slider rig —
 * with its animations renamed `5, -a, 10, 2b, 01` the way #1040 renamed them.
 * None of the twelve editor exports declares a slider, so without it every case
 * about a slider's wiring would mutate nothing.
 *
 * ⚠️ The renaming is PLANTED in the built JSON rather than built, and it has to
 * be: since #1040 the compiler refuses a slider whose animation an editor import
 * would move off its index, which is exactly this probe (`PS191`). So this is the
 * build as rigc 2.0.0 wrote it, and the repointing D47 plants is the export the
 * editor wrote from it. #1040 also renamed five bones and declared five events
 * under the same names; neither reaches a slider's wiring, so neither is here.
 */
const DIFF_SLIDER_SOURCE = { rig: 'gallery/look/rig.json', motion: 'gallery/look/motion.json' };

/** `gallery/look`'s animations, renamed as #1040's probe named them, and the two copies it added. */
const DIFF_SLIDER_RENAMES: ReadonlyArray<{ name: string; from: string }> = [
  { name: '5', from: 'turn' },
  { name: '-a', from: 'tilt' },
  { name: '10', from: 'sweep' },
  { name: '2b', from: 'sweep' },
  { name: '01', from: 'tilt' },
];

/* eslint-disable @typescript-eslint/no-explicit-any */
/** #1040's probe as a skeleton's JSON text — see `DIFF_SLIDER_SOURCE` — and the atlas its build wrote. */
export function diffSliderProbe(): { text: string; atlasText: string } {
  const outDir = mkdtempSync(join(harnessTemp(), 'rigc-diff-slider-probe-'));
  const built = compile({
    rigPath: resolve(ROOT, DIFF_SLIDER_SOURCE.rig),
    motionPath: resolve(ROOT, DIFF_SLIDER_SOURCE.motion),
    outDir,
  });
  const j = JSON.parse(built.skeletonText) as any;
  const was = j.animations as Record<string, unknown>;
  const sliders = (j.constraints as any[]).filter((c) => c.type === 'slider');
  if (sliders.length !== 2) throw new Error(`gallery/look declares ${sliders.length} slider(s) where #1040's probe has two`);
  for (const r of DIFF_SLIDER_RENAMES) {
    if (was[r.from] === undefined) throw new Error(`gallery/look has no animation "${r.from}" to rename "${r.name}"`);
  }
  j.animations = Object.fromEntries(DIFF_SLIDER_RENAMES.map((r) => [r.name, structuredClone(was[r.from])]));
  // Each slider follows its animation to the FIRST name it was given, which is
  // #1040's `yaw -> "5"`, `tilt -> "-a"`.
  for (const s of sliders) {
    const to = DIFF_SLIDER_RENAMES.find((r) => r.from === s.animation);
    if (to === undefined) throw new Error(`slider "${s.name}" applies "${s.animation}", which the probe does not rename`);
    s.animation = to.name;
  }
  return { text: JSON.stringify(j), atlasText: built.atlasText };
}

/**
 * What the editor writes back for a slider: the animation at the slider's old
 * index once the object is re-sorted into the comparator's order (#1040's
 * measurement). Derived from the order the parsed file lists and the order
 * `editorNamesInOrder` emits, never typed — `"-a"` and `"2b"` are what this
 * returns on the probe, not what it was told.
 */
export function editorRepointedSliders(j: any): Array<{ name: string; was: string; now: string }> {
  const fileOrder = Object.keys(j.animations ?? {});
  const editorOrder = editorNamesInOrder(fileOrder, 'animations');
  return (j.constraints as any[])
    .filter((c) => c.type === 'slider' && typeof c.animation === 'string')
    .map((c) => ({ name: c.name as string, was: c.animation as string, now: editorOrder[fileOrder.indexOf(c.animation)] }))
    .filter((s) => s.now !== s.was);
}
/* eslint-enable @typescript-eslint/no-explicit-any */

/**
 * Which fixture a case mutates. `mesh` is `DIFF_MESH_FIXTURE`, `sliders` is
 * #1040's probe, `names` is `DIFF_NAMES_FIXTURE`; the default is `DIFF_FIXTURE`.
 */
export type DiffFixture = 'default' | 'mesh' | 'sliders' | 'names';

export interface DiffCase {
  name: string;
  why: string;
  /** Every NAME-MATCHED measure id this edit must move — exactly, no more and no fewer. */
  expect: string[];
  /**
   * The same, for the name-agnostic reports under `bones` and `slots`. Pinned
   * on every case rather than only the ones about naming: those figures are
   * what a reader is now shown beside the section mean, and a figure nothing
   * asserts on is a figure that can quietly stop moving.
   */
  expectAgnostic: string[];
  /**
   * The same again, for the `(reported)` measures. Pinned on every case for the
   * same reason and one more of its own: nothing gates on these, so a reported
   * figure that stopped moving would break no clause and fail no other control.
   */
  expectReported: string[];
  /** Which skeleton to mutate — `DIFF_FIXTURE` unless a case says otherwise. */
  fixture?: DiffFixture;
  mutate: (skeleton: Record<string, unknown>) => void;
  /**
   * The same edit, on the REFERENCE side, for the one class of case a one-sided
   * mutation cannot state (issue #620).
   *
   * Every case above this line asks *what does an edit to one file do to the
   * report*, and the untouched fixture is the answer's baseline. An omitted
   * `x`/`y` against a stage **at the origin** is a different question — it needs
   * a reference whose origin is `0`, and no fixture in the corpus has one: all
   * twelve exports under `examples/` state `x` and `y`, and all twelve are
   * nonzero. Optional, so the cases that do not name it are unchanged.
   */
  mutateReference?: (skeleton: Record<string, unknown>) => void;
  /**
   * What the moved measure's note must say, for a case whose finding is only
   * useful if the report NAMES it (issue #1078): the measure, and every phrase
   * its note has to carry — derived from the two skeletons, so a case states the
   * object and both values rather than a string typed beside it.
   */
  expectNote?: (candidate: Record<string, unknown>, reference: Record<string, unknown>) => { id: string; parts: string[] };
  /**
   * Every VALUE measure the edit must move, exactly (issue #1084), for a case
   * about a field the value walk reads. Both sides are parsed through
   * `skeletonValues` against the fixture's own atlas. Absent on a case that says
   * nothing about the value level, which is then not computed.
   */
  expectValues?: string[];
  /** What the moved value measure's note must say, as `expectNote` is for a structural one. */
  expectValueNote?: (candidate: Record<string, unknown>, reference: Record<string, unknown>) => { id: string; parts: string[] };
}

/* eslint-disable @typescript-eslint/no-explicit-any */
/** Rename every bone and slot, and every reference to one, leaving the shape alone. */
export function renameEverything(j: any): void {
  const boneName = (n: string): string => `b_${n}`;
  const slotName = (n: string): string => `s_${n}`;
  for (const b of j.bones) {
    if (b.parent !== undefined) b.parent = boneName(b.parent);
    b.name = boneName(b.name);
  }
  for (const s of j.slots) {
    s.bone = boneName(s.bone);
    s.name = slotName(s.name);
  }
  for (const skin of j.skins) {
    skin.attachments = Object.fromEntries(
      Object.entries(skin.attachments).map(([slot, atts]) => [slotName(slot), atts]),
    );
  }
  for (const anim of Object.values(j.animations) as any[]) {
    if (anim.bones) anim.bones = Object.fromEntries(Object.entries(anim.bones).map(([n, t]) => [boneName(n), t]));
    if (anim.slots) anim.slots = Object.fromEntries(Object.entries(anim.slots).map(([n, t]) => [slotName(n), t]));
  }
}

/** The first animation a fixture declares, refusing a fixture with none. */
export function theFirstAnimationOf(j: any): any {
  const names = Object.keys(j.animations ?? {});
  if (names.length === 0) throw new Error('fixture carries no animation — the case would prove nothing');
  return j.animations[names[0]];
}

/**
 * A linked mesh beside the fixture's first mesh, linked to its `n`th mesh (D69):
 * in the first mesh's slot, keyed `linked`, drawing the first mesh's own region
 * whatever its source, and naming the source's slot when that is another one.
 */
export function linkMeshTo(j: any, n: number): void {
  const meshes: Array<{ slot: string; key: string; att: any }> = [];
  for (const [slot, table] of Object.entries(j.skins[0].attachments) as Array<[string, any]>) {
    for (const [key, att] of Object.entries(table) as Array<[string, any]>) if (att.type === 'mesh') meshes.push({ slot, key, att });
  }
  if (meshes.length < 2) throw new Error(`fixture has ${meshes.length} mesh(es) where linking one to another needs two`);
  const [first] = meshes;
  const source = meshes[n];
  j.skins[0].attachments[first.slot].linked = {
    type: 'linkedmesh',
    source: source.key,
    path: first.att.path ?? first.key,
    ...(source.slot === first.slot ? {} : { slot: source.slot }),
  };
}

/**
 * The single animation of a one-shot fixture, refusing anything else.
 *
 * The refusal is the case's own precondition: a fixture that grew a second
 * animation would stop pairing by position, the block the three cases above
 * measure would stop being emitted, and each of them would pass while asserting
 * that nothing moved.
 */
export function theOneShotOf(j: any): any {
  const names = Object.keys(j.animations ?? {});
  if (names.length !== 1) {
    throw new Error(`fixture carries ${names.length} animation(s) where pairing by position needs exactly one`);
  }
  return j.animations[names[0]];
}

/** Every keyed object under a node, found by carrying a `time` rather than by path. */
export function timedKeysOf(node: any): any[] {
  const out: any[] = [];
  const walk = (v: any): void => {
    if (Array.isArray(v)) {
      for (const x of v) walk(x);
      return;
    }
    if (v === null || typeof v !== 'object') return;
    if (typeof v.time === 'number') out.push(v);
    for (const x of Object.values(v)) walk(x);
  };
  walk(node);
  return out;
}
/* eslint-enable @typescript-eslint/no-explicit-any */
