import { floorProbes } from '../../support/floor-probes.ts';
import { emittedBoneKeys } from '../../support/emitted-bone-keys.ts';
import { gateTextsOf } from '../../support/model-probes.ts';
import type { ProbeDirs } from '../../support/probe-refusal.ts';
import { writeProbeRig } from '../../support/probe-rig.ts';
import { type reportCase, probeDetail } from '../../support/report.ts';
import { inheritChainRig, inheritChainMotion, INHERIT_CHAIN } from '../../support/rig-fixture-variants.ts';
import { validate } from '../../support/supplier-journal.ts';
import { compile } from '../../../src/compile.ts';
import { modelDocument } from '../../../src/model.ts';
import { resolveBoneInherit, RIG_BONE_INHERIT } from '../../../src/rig.ts';
import { type CompileResult } from '../../../src/types.ts';
import { SkeletonJson, AtlasAttachmentLoader, TextureAtlas, Skeleton, AnimationState, AnimationStateData, Physics, Inherit } from '@esotericsoftware/spine-core';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** The child's posed mode, in the table's spelling, and its world matrix at one time of `swap` — through spine-core. */
function poseInheritChild(skeletonText: string, atlasText: string, time: number): { mode: string; m: [number, number, number, number] } {
  const data = new SkeletonJson(new AtlasAttachmentLoader(new TextureAtlas(atlasText))).readSkeletonData(skeletonText);
  const skeleton = new Skeleton(data);
  const state = new AnimationState(new AnimationStateData(data));
  state.setAnimation(0, 'swap', false);
  skeleton.setupPose();
  skeleton.update(0);
  skeleton.updateWorldTransform(Physics.reset);
  state.update(time);
  state.apply(skeleton);
  skeleton.update(time);
  skeleton.updateWorldTransform(Physics.update);
  const pose = skeleton.findBone('lower')!.appliedPose;
  const named = Inherit[pose.inherit] as string | undefined;
  return { mode: (named === undefined ? undefined : resolveBoneInherit(named)) ?? String(pose.inherit), m: [pose.a, pose.b, pose.c, pose.d] };
}

export function checkInherit(say: (...args: Parameters<typeof reportCase>) => void): void {
  // --- GM08–GM11: the bone `inherit` track (issue #733) ---------------------
  //
  // The one bone track whose key is a NAME, over a two-bone chain whose parent
  // is turned and unevenly scaled (`INHERIT_CHAIN`). Everything is posed through
  // spine-core on the compiled file: what is claimed is what the runtime does
  // with what `build` wrote, not what the compiler meant.
  {
    const chainDirs = writeProbeRig(inheritChainRig());
    /** Compile the chain with these `inherit` keys; the refusal as text when there is one. */
    const buildChain = (keys: unknown[] | null, dirs: ProbeDirs = chainDirs): { result: CompileResult | null; refusal: string } => {
      const motionPath = join(dirs.dir, 'probe.motion.json');
      writeFileSync(motionPath, `${JSON.stringify(inheritChainMotion(keys), null, 2)}\n`);
      try {
        return { result: compile({ rigPath: dirs.rigPath, motionPath, outDir: dirs.outDir, imagesDir: dirs.dir }), refusal: '' };
      } catch (err) {
        return { result: null, refusal: (err as Error).message };
      }
    };
    /** The mode the FORMAT says is live at `time`: the last key at or before it, and the setup mode before the first. */
    const liveMode = (keys: Array<{ t: number; v: string }>, setup: string, time: number): string => {
      let held = setup;
      for (const key of keys) if (time >= key.t) held = key.v;
      return held;
    };
    const SAMPLES = [0.25, 0.5, 0.75, 1, 1.25];

    // GM08 — stepped: between two keys the earlier key's mode, before the first
    // the setup's. The two keys are neither the setup mode nor each other.
    const steppedKeys = [
      { t: 0.5, v: 'noScale' },
      { t: 1, v: 'onlyTranslation' },
    ];
    const stepped = buildChain(steppedKeys);
    const steppedResult = stepped.result;
    const steppedRows =
      steppedResult === null
        ? []
        : SAMPLES.map((t) => ({
            t,
            want: liveMode(steppedKeys, 'normal', t),
            got: poseInheritChild(steppedResult.skeletonText, steppedResult.atlasText, t).mode,
          }));
    const steppedProbes = [
      ...(steppedResult === null ? [`the chain with two inherit keys did not compile: ${stepped.refusal}`] : []),
      ...steppedRows
        .filter((row) => row.got !== row.want)
        .map((row) => `at t=${row.t} the child poses ${row.got}; the last key at or before it says ${row.want}`),
      ...floorProbes(
        [[steppedRows.filter((row) => !steppedKeys.some((key) => key.t === row.t)).length, 2, 'sample(s) fell between keys or before the first']],
        'a sample on every key would pass a timeline that interpolated',
      ),
    ];
    const steppedHeld = steppedProbes.length === 0;
    say(
      'GM08_AN_INHERIT_KEY_HOLDS_ITS_MODE_UNTIL_THE_NEXT_KEY_AND_THE_SETUP_MODE_RULES_BEFORE_THE_FIRST',
      steppedHeld,
      probeDetail(
        steppedHeld,
        steppedProbes,
        `keys ${steppedKeys.map((key) => `${key.v}@${key.t}`).join(', ')}, posed through spine-core: ` +
          steppedRows.map((row) => `t=${row.t} ${row.got}`).join(', '),
        (count) => `${count} sample(s) off the stepped rule:`,
      ),
      'issue #733: a bone\'s transform-inheritance mode could not be keyed at all, so `ingest` blocked on the one ' +
        'rig of the exam that keyed it. The format\'s rule is `InheritTimeline.apply` — the frame at or before the ' +
        'time, and the SETUP mode before the first frame — so the samples between keys are the ones that would ' +
        'expose a compiler that wrote an interpolated or an off-by-one timeline',
    );

    // GM09 — what each mode does to the world transform, measured against the
    // setup (normal) pose and against the mode's own closed form over the
    // chain's numbers: the parent's world P = R(parent)·S(parent), the child's
    // local L = R(child), and each mode is the part of P it keeps.
    type M2 = [number, number, number, number];
    const normal = buildChain(null);
    const normalM = normal.result === null ? null : poseInheritChild(normal.result.skeletonText, normal.result.atlasText, 0.5).m;
    const rot = (deg: number): M2 => {
      const r = (deg * Math.PI) / 180;
      return [Math.cos(r), -Math.sin(r), Math.sin(r), Math.cos(r)];
    };
    const mul = (x: M2, y: M2): M2 => [x[0] * y[0] + x[1] * y[2], x[0] * y[1] + x[1] * y[3], x[2] * y[0] + x[3] * y[2], x[2] * y[1] + x[3] * y[3]];
    const parentWorld = mul(rot(INHERIT_CHAIN.parentRotation), [INHERIT_CHAIN.parentScaleX, 0, 0, INHERIT_CHAIN.parentScaleY]);
    const childLocal = rot(INHERIT_CHAIN.childRotation);
    const carried = mul(parentWorld, [childLocal[0], 0, childLocal[2], 0]);
    const closedForm: Record<string, { m: M2; says: string }> = {
      normal: { m: mul(parentWorld, childLocal), says: 'P·L — all of the parent' },
      onlyTranslation: { m: childLocal, says: 'L — none of it but the position' },
      noRotationOrReflection: {
        m: mul(parentWorld, rot(INHERIT_CHAIN.childRotation - INHERIT_CHAIN.parentRotation)),
        says: "P·R(child − parent) — the parent's scale, its rotation taken back off",
      },
      noScale: { m: rot((Math.atan2(carried[2], carried[0]) * 180) / Math.PI), says: "a unit rotation along P·(own x axis) — the parent's rotation, no scale" },
      noScaleOrReflection: { m: rot((Math.atan2(carried[2], carried[0]) * 180) / Math.PI), says: "the same as noScale here: the parent reflects nothing" },
    };
    const EPS = 1e-6;
    const same = (x: readonly number[], y: readonly number[]): boolean => x.every((v, i) => Math.abs(v - y[i]) <= EPS);
    const modeRows = RIG_BONE_INHERIT.map((mode) => {
      const built = buildChain([{ t: 0, v: mode }]);
      return {
        mode,
        refusal: built.refusal,
        m: built.result === null ? null : poseInheritChild(built.result.skeletonText, built.result.atlasText, 0.5).m,
      };
    });
    const show = (m: readonly number[] | null): string => (m === null ? '(none)' : `[${m.map((v) => v.toFixed(4)).join(', ')}]`);
    const modeProbes = [
      ...(normalM === null ? [`the chain with no inherit track did not compile: ${normal.refusal}`] : []),
      ...modeRows.flatMap((row) => {
        if (row.m === null) return [`mode ${row.mode} did not compile: ${row.refusal}`];
        const out: string[] = [];
        if (normalM !== null && (row.mode === 'normal') !== same(row.m, normalM)) {
          out.push(`${row.mode} poses ${show(row.m)} and the setup-mode pose is ${show(normalM)} — only normal may equal it`);
        }
        const form = closedForm[row.mode];
        if (form === undefined) out.push(`mode ${row.mode} has no closed form here to be measured against`);
        else if (!same(row.m, form.m)) out.push(`${row.mode} poses ${show(row.m)}; ${form.says} is ${show(form.m)}`);
        return out;
      }),
    ];
    const modeHeld = modeProbes.length === 0;
    say(
      'GM09_EACH_KEYED_MODE_CHANGES_THE_WORLD_TRANSFORM_THE_WAY_THE_MODE_SAYS',
      modeHeld,
      probeDetail(
        modeHeld,
        modeProbes,
        `the child at t=0.5 under each keyed mode, parent at ${INHERIT_CHAIN.parentRotation}° scaled ` +
          `${INHERIT_CHAIN.parentScaleX}x${INHERIT_CHAIN.parentScaleY}: ` +
          modeRows.map((row) => `${row.mode} ${show(row.m)} = ${closedForm[row.mode]?.says ?? '?'}`).join('; ') +
          ` — setup-mode pose ${show(normalM)}`,
        (count) => `${count} mode(s) that did not pose what they say:`,
      ),
      'the card asked for the world transform to change "the way the mode says, measured through ' +
        '`updateWorldTransform`, not asserted" — so each mode is compared with the setup-mode pose AND with a ' +
        'closed form over the chain\'s own numbers: only `normal` may equal the setup pose, and each mode is the ' +
        'part of the parent\'s world it keeps. The parent is scaled UNEVENLY on purpose — a first draft of this ' +
        'control expected `noRotationOrReflection` to point where the child does, and the runtime measured 14.73° ' +
        'rather than 10°, because a non-uniform scale kept turns the axis it scales',
    );

    // GM10 — no key, no change: the setup mode is the child's for the whole
    // animation and the file carries no `inherit` timeline at all; and a keyed
    // child rests in its OWN setup mode before the first key, not in normal.
    const restingDirs = writeProbeRig(inheritChainRig('noRotationOrReflection'));
    const unkeyed = buildChain(null, restingDirs);
    const keyedLater = buildChain([{ t: 0.5, v: 'noScale' }], restingDirs);
    const inheritTimelinesIn = (text: string): number =>
      Object.values((JSON.parse(text) as { animations?: Record<string, { bones?: Record<string, Record<string, unknown>> }> }).animations ?? {})
        .flatMap((anim) => Object.values(anim.bones ?? {}))
        .filter((timelines) => 'inherit' in timelines).length;
    const unkeyedResult = unkeyed.result;
    const unkeyedModes = unkeyedResult === null ? [] : SAMPLES.map((t) => poseInheritChild(unkeyedResult.skeletonText, unkeyedResult.atlasText, t).mode);
    const unkeyedTimelines = unkeyedResult === null ? null : inheritTimelinesIn(unkeyedResult.skeletonText);
    const before = keyedLater.result === null ? null : poseInheritChild(keyedLater.result.skeletonText, keyedLater.result.atlasText, 0.25).mode;
    const after = keyedLater.result === null ? null : poseInheritChild(keyedLater.result.skeletonText, keyedLater.result.atlasText, 0.75).mode;
    const restingProbes = [
      ...(unkeyedResult === null ? [`the resting chain did not compile: ${unkeyed.refusal}`] : []),
      ...(keyedLater.result === null ? [`the resting chain with one key did not compile: ${keyedLater.refusal}`] : []),
      ...(unkeyedTimelines === null || unkeyedTimelines === 0 ? [] : [`the file with no inherit track carries ${unkeyedTimelines} inherit timeline(s)`]),
      ...unkeyedModes.flatMap((mode, i) =>
        mode === 'noRotationOrReflection' ? [] : [`with no key the child poses ${mode} at t=${SAMPLES[i]}, not its setup noRotationOrReflection`],
      ),
      ...(before === null || before === 'noRotationOrReflection' ? [] : [`before its first key the keyed child poses ${before}, not its setup noRotationOrReflection`]),
      ...(after === null || after === 'noScale' ? [] : [`after its key the keyed child poses ${after}, not noScale`]),
    ];
    const restingHeld = restingProbes.length === 0;
    say(
      'GM10_WITH_NO_KEY_THE_SETUP_MODE_HOLDS_AND_BEFORE_THE_FIRST_KEY_IT_IS_THE_SETUP_MODE_AND_NOT_NORMAL',
      restingHeld,
      probeDetail(
        restingHeld,
        restingProbes,
        `a child resting in noRotationOrReflection: with no inherit track the file carries ${unkeyedTimelines ?? '-'} ` +
          `inherit timeline(s) and poses [${unkeyedModes.join(', ')}] over t=${SAMPLES.join('/')}; keyed noScale at 0.5 ` +
          `it poses ${before} at 0.25 and ${after} at 0.75`,
        (count) => `${count} thing(s) the setup mode did not do:`,
      ),
      'the compiler never invents a value: no key must mean no timeline, and the runtime\'s "before the first ' +
        'frame" branch restores `bone.data.setupPose.inherit` — so a child resting in a non-normal mode is the ' +
        'case that separates the setup mode from the parser\'s default, which a normal-resting fixture cannot',
    );

    // GM11 — the key is written in the table's spelling and the format's shape,
    // and the gate passes it with A10 measured rather than skipped.
    const capital = buildChain([{ t: 0.5, v: 'NoScale' }]);
    const capitalResult = capital.result;
    const capitalKeys = capitalResult === null ? [] : emittedBoneKeys(capitalResult, 'swap', 'lower', 'inherit');
    const capitalGate =
      capitalResult === null
        ? null
        : validate({
            skeletonText: capitalResult.skeletonText,
            atlasText: capitalResult.atlasText,
            atlasDir: chainDirs.outDir,
            declaredDurations: capitalResult.declaredDurations,
            modelText: modelDocument(capitalResult.model, capitalResult.skeletonText, capitalResult.atlasText),
            reEmit: gateTextsOf(capitalResult),
            rig: capitalResult.rig,
            profile: 'spine',
          });
    const spellingProbes = [
      ...(capitalResult === null ? [`a key spelled NoScale did not compile: ${capital.refusal}`] : []),
      ...(JSON.stringify(capitalKeys) === JSON.stringify([{ time: 0.5, inherit: 'noScale' }])
        ? []
        : [`the emitted timeline is ${JSON.stringify(capitalKeys)}, not one { time, inherit: "noScale" } key`]),
      ...(capitalGate === null ? [] : capitalGate.failures.map((f) => `the gate refused it: ${f.assertion}: ${f.detail}`)),
      ...(capitalGate === null || capitalGate.passed.includes('A10_NO_NAN_AFTER_STEPPING') ? [] : ['A10 is not among the rules that ran and held']),
    ];
    const spellingHeld = spellingProbes.length === 0;
    say(
      'GM11_A_KEY_IS_WRITTEN_IN_THE_TABLES_SPELLING_AND_THE_FORMATS_SHAPE_AND_GATES_GREEN',
      spellingHeld,
      probeDetail(
        spellingHeld,
        spellingProbes,
        `a key spelled NoScale emits ${JSON.stringify(capitalKeys)}; the gate reports ${capitalGate?.failures.length ?? '-'} ` +
          `failure(s), A10 among the ${capitalGate?.passed.length ?? '-'} rule(s) that held`,
        (count) => `${count} thing(s) the emitted key did not do:`,
      ),
      'the runtime also reads `NoScale`, so refusing it would refuse a spelling that works; writing it verbatim ' +
        'would make the file depend on the one letter the lookup folds. The resolver\'s spelling is the editor\'s, ' +
        'which is also what keeps `ingest` → `build` byte-identical on an export (`IG63`)',
    );
  }
}
