import { type ProbeDirs } from '../../support/probe-refusal.ts';
import { writeProbeRig } from '../../support/probe-rig.ts';
import { PATH_RIG } from '../../support/rig-fixture-variants.ts';
import { join } from 'node:path';
import { writeFileSync } from 'node:fs';
import { compile, CompileError } from '../../../src/compile.ts';
import { posableFromText } from '../../../src/render.ts';
import { Skeleton, Physics, IkConstraint, type SkeletonData } from '@esotericsoftware/spine-core';
import { probeDetail } from '../../support/report.ts';
import { gateProbe } from '../../support/gate-probe.ts';
import { differingJsonPaths } from '../../support/ingest-json.ts';
import type { createContext } from './context.ts';

export function runSkinBones({ motion, say, near }: ReturnType<typeof createContext>): void {
  // --- PS161–PS164: one bone, two skins (issue #725) ------------------------
  //
  // `PS08` above poses the per-skin switch with the bone in exactly one skin,
  // which is all the rig spec used to allow. These four are the shape a
  // production rig has and the rig spec refused: two mutually exclusive variants
  // of one region, both activating the bone they share. The claims are posed
  // rather than asserted — `bone.active` and the constrained world rotation read
  // off spine-core after `setSkin` + `updateWorldTransform` — because "the file
  // loads" and "the bone is switched on" are different facts and only the second
  // one is what an author was promised.
  {
    /** `pauldron` and its IK under two skins instead of one, plus a skin that lists nothing. */
    const sharedSkins = {
      default: PATH_RIG.skins.default,
      armoured: { bones: ['pauldron'], ik: ['pauldron-ik'] },
      plated: { bones: ['pauldron'], ik: ['pauldron-ik'] },
      bare: {},
    };
    /** The same rig with the second variant listing nothing: the reference the diff below is taken against. */
    const loneSkins = { ...sharedSkins, plated: {} };
    /**
     * One build of `PATH_RIG` under other skins, as both the emitted text and
     * something posable.
     *
     * ⚠️ A refusal comes back as a value rather than out of the suite. Every rig
     * in this block was refused on the branch point, so an exception here would
     * make a red-first window print where the run STOPPED instead of which cases
     * went red — and the cases after it, in this suite and in every suite below,
     * would print nothing at all.
     */
    const skinnedBuild = (
      skins: Record<string, unknown>,
    ): { dirs: ProbeDirs; text: string; data: SkeletonData | null; refusal: string | null } => {
      const at = writeProbeRig({ ...PATH_RIG, skins });
      const motionPath = join(at.dir, 'probe.motion.json');
      writeFileSync(motionPath, `${JSON.stringify(motion, null, 2)}\n`);
      try {
        const built = compile({ rigPath: at.rigPath, motionPath, outDir: at.outDir, imagesDir: at.dir });
        return { dirs: at, text: built.skeletonText, data: posableFromText(built.skeletonText, built.atlasText, at.outDir).data, refusal: null };
      } catch (err) {
        return { dirs: at, text: '{"skins":[]}', data: null, refusal: err instanceof CompileError ? err.message : `NOT a CompileError: ${(err as Error).message}` };
      }
    };
    /** Every refusal among the builds a case needs, as probe rows. */
    const refusedRows = (...builds: Array<{ refusal: string | null }>): string[] =>
      builds.flatMap((b) => (b.refusal === null ? [] : [`a rig this case needs did not compile: ${b.refusal}`]));
    const sharedBuilt = skinnedBuild(sharedSkins);
    const loneBuilt = skinnedBuild(loneSkins);
    const sharedGate = sharedBuilt.refusal === null ? gateProbe(sharedBuilt.dirs, motion) : null;
    /** `skinName -> "bones=[…] ik=[…]"` off an emitted skeleton. */
    const listsOf = (text: string): Record<string, string> => {
      const skeleton = JSON.parse(text) as { skins: Array<{ name: string; bones?: string[]; ik?: string[] }> };
      return Object.fromEntries(
        skeleton.skins.map((s) => [s.name, `bones=[${(s.bones ?? []).join(', ')}] ik=[${(s.ik ?? []).join(', ')}]`]),
      );
    };
    const sharedLists = listsOf(sharedBuilt.text);
    const listProbes = [
      ...refusedRows(sharedBuilt),
      ...(sharedLists.armoured === 'bones=[pauldron] ik=[pauldron-ik]'
        ? []
        : [`skin "armoured" emitted ${sharedLists.armoured ?? '(absent)'}`]),
      ...(sharedLists.plated === 'bones=[pauldron] ik=[pauldron-ik]' ? [] : [`skin "plated" emitted ${sharedLists.plated ?? '(absent)'}`]),
      ...(sharedLists.bare === 'bones=[] ik=[]' ? [] : [`the skin that lists nothing emitted ${sharedLists.bare ?? '(absent)'}`]),
      ...(sharedGate === null || sharedGate.failures.length === 0
        ? []
        : [`the gate failed: ${sharedGate.failures.map((f) => `${f.assertion}: ${f.detail}`).join('; ')}`]),
      ...(sharedGate !== null && sharedGate.passed.includes('A38_SKIN_MEMBERS_ARE_SKIN_REQUIRED')
        ? []
        : ['A38_SKIN_MEMBERS_ARE_SKIN_REQUIRED did not run on the shared rig, so nothing gated the member lists']),
    ];
    const listHeld = listProbes.length === 0;
    say(
      'PS161_A_BONE_AND_A_CONSTRAINT_TWO_SKINS_SHARE_ARE_EMITTED_IN_BOTH_AND_THE_GATE_IS_GREEN',
      listHeld,
      probeDetail(
        listHeld,
        listProbes,
        `"armoured" ${JSON.stringify(sharedLists.armoured)}, "plated" ${JSON.stringify(sharedLists.plated)}, and the ` +
          `third skin ${JSON.stringify(sharedLists.bare)}; ${sharedGate?.passed.length ?? 0} assertion(s) passed and none failed`,
        (count) => `${count} thing(s) the shared build did not do:`,
      ),
      'the emitted lists rather than the exit code: a compiler that accepted the spec and wrote the bone under the ' +
        'first skin only would leave the second variant with a bone that never switches on, and every assertion ' +
        'here would still be green. A38 is named because it is the one rule that reads these lists',
    );

    /** `bone.active`, its constraint's, and what the bone poses to, under one worn skin. */
    const activationOf = (data: SkeletonData | null, skin: string | null): { active: boolean; ik: boolean; rotation: number } => {
      if (data === null) return { active: false, ik: false, rotation: 0 };
      const skeleton = new Skeleton(data);
      if (skin) skeleton.setSkin(skin);
      skeleton.setupPose();
      skeleton.update(0);
      skeleton.updateWorldTransform(Physics.reset);
      const bone = skeleton.bones.find((b) => b.data.name === 'pauldron')!;
      return {
        active: bone.active,
        ik: skeleton.findConstraint('pauldron-ik', IkConstraint)!.active,
        rotation: bone.appliedPose.getWorldRotationX(),
      };
    };
    const underA = activationOf(sharedBuilt.data, 'armoured');
    const underB = activationOf(sharedBuilt.data, 'plated');
    const underBare = activationOf(sharedBuilt.data, 'bare');
    const underNone = activationOf(sharedBuilt.data, null);
    const poseProbes = [
      ...refusedRows(sharedBuilt),
      ...(underA.active && underA.ik && near(underA.rotation, 90) ? [] : [`under "armoured": ${JSON.stringify(underA)}`]),
      ...(underB.active && underB.ik && near(underB.rotation, 90) ? [] : [`under "plated": ${JSON.stringify(underB)}`]),
      ...(!underBare.active && !underBare.ik && near(underBare.rotation, 0) ? [] : [`under the skin that lists nothing: ${JSON.stringify(underBare)}`]),
      ...(!underNone.active && !underNone.ik && near(underNone.rotation, 0) ? [] : [`with no skin set: ${JSON.stringify(underNone)}`]),
    ];
    const poseHeld = poseProbes.length === 0;
    say(
      'PS162_THE_SHARED_BONE_POSES_UNDER_EITHER_SKIN_AND_UNDER_NEITHER_OF_THE_OTHER_TWO',
      poseHeld,
      probeDetail(
        poseHeld,
        poseProbes,
        `pauldron active under "armoured" ${String(underA.active)} (${underA.rotation.toFixed(2)}°), under "plated" ` +
          `${String(underB.active)} (${underB.rotation.toFixed(2)}°), under the skin that lists nothing ` +
          `${String(underBare.active)} (${underBare.rotation.toFixed(2)}°), with no skin ${String(underNone.active)} ` +
          `(${underNone.rotation.toFixed(2)}°); its IK ${String(underA.ik)}/${String(underB.ik)}/${String(underBare.ik)}/${String(underNone.ik)}`,
        (count) => `${count} skin(s) the shared bone answered wrongly under:`,
      ),
      'the whole reason the rig spec\'s one-skin rule went: `Skeleton.updateCache` walks the WORN skin\'s bones and ' +
        'turns each one on, so a name in two lists is a bone active under either — which is what two mutually ' +
        'exclusive variants of one region mean. The rotation is read beside the flag because an active bone that ' +
        'its constraint no longer reaches would report `active` and pose at 0°',
    );

    const confined = differingJsonPaths(JSON.parse(loneBuilt.text), JSON.parse(sharedBuilt.text));
    const platedAt = (JSON.parse(sharedBuilt.text) as { skins: Array<{ name: string }> }).skins.findIndex(
      (s) => s.name === 'plated',
    );
    const wantedPaths = [`skins[${platedAt}].bones`, `skins[${platedAt}].ik`];
    const confinedProbes = [
      ...refusedRows(sharedBuilt, loneBuilt),
      ...(platedAt < 0 ? ['the emitted file has no skin called "plated", so there is nothing to confine the diff to'] : []),
      ...confined.filter((p) => !wantedPaths.some((w) => p.startsWith(`${w}:`))).map((p) => `a difference outside the shared skin's own lists: ${p}`),
      ...(wantedPaths.every((w) => confined.some((p) => p.startsWith(`${w}:`)))
        ? []
        : [`the two builds do not differ at ${wantedPaths.join(' and ')}, so the plant changed nothing`]),
      ...(loneBuilt.text === sharedBuilt.text ? ['the two builds are byte-identical, so the sharing is not in the file at all'] : []),
    ];
    const confinedHeld = confinedProbes.length === 0;
    say(
      'PS163_SHARING_A_NAME_CHANGES_THE_SECOND_SKINS_TWO_LISTS_AND_NOTHING_ELSE_IN_THE_FILE',
      confinedHeld,
      probeDetail(
        confinedHeld,
        confinedProbes,
        `${confined.length} differing field path(s) between the same rig with and without the second skin naming ` +
          `the bone, and both of them are the second skin's own lists: ${confined.join('; ')}`,
        (count) => `${count} thing(s) wrong with where the change landed:`,
      ),
      'a removal that widened what a member list means could have moved a byte anywhere in the emitted file — the ' +
        'skin order, the bone array, another skin\'s entry — and no case above would notice, because all of them ' +
        'read the shared skin. The reference is a build of the SAME rig in this run rather than a stored file, so ' +
        'it cannot go stale: the only authored difference between the two is the one list',
    );

    // ⚠️ The card asked whether a bone can be "active under both a skin and the
    // default skin". It cannot, and not because rigc forbids it: `updateCache`
    // reads `this.skin` and nothing else, so the default skin's own member lists
    // are consulted only while the default skin is the one being WORN. The
    // attachment fallback through `SkeletonData.defaultSkin` is `getAttachment`'s
    // and covers art alone. Measured here because it is now reachable — the pair
    // below was refused on the branch point — and because "list it in default so
    // it is always on" is the reading the sentence in §3.4.8 has to close.
    const defaultLong = { attachments: PATH_RIG.skins.default.attachments, bones: ['pauldron'], ik: ['pauldron-ik'] };
    const alsoDefault = skinnedBuild({
      default: defaultLong,
      armoured: { bones: ['pauldron'], ik: ['pauldron-ik'] },
      bare: {},
    });
    const onlyDefault = skinnedBuild({ default: defaultLong, armoured: {}, bare: {} });
    const bothDefault = activationOf(alsoDefault.data, 'default');
    const bothArmoured = activationOf(alsoDefault.data, 'armoured');
    const bothBare = activationOf(alsoDefault.data, 'bare');
    const onlyOnDefault = activationOf(onlyDefault.data, 'default');
    const onlyOnArmoured = activationOf(onlyDefault.data, 'armoured');
    const onlyOnNone = activationOf(onlyDefault.data, null);
    const unionProbes = [
      ...refusedRows(alsoDefault, onlyDefault),
      ...(bothDefault.active && bothArmoured.active ? [] : [`listed by both, the bone is ${String(bothDefault.active)}/${String(bothArmoured.active)} under "default"/"armoured"`]),
      ...(bothBare.active ? ['listed by both, the bone is still active under a third skin that lists nothing'] : []),
      ...(onlyOnDefault.active ? [] : ['listed only by "default", the bone is not active under "default" either']),
      ...(onlyOnArmoured.active ? ['listed only by "default", the bone stays active under "armoured" — the default skin IS a union'] : []),
      ...(onlyOnNone.active ? ['listed only by "default", the bone is active with no skin set at all'] : []),
    ];
    const unionHeld = unionProbes.length === 0;
    say(
      'PS164_THE_DEFAULT_SKINS_OWN_MEMBER_LISTS_APPLY_ONLY_WHILE_IT_IS_THE_SKIN_BEING_WORN',
      unionHeld,
      probeDetail(
        unionHeld,
        unionProbes,
        `listed by "default" AND "armoured": active ${String(bothDefault.active)}/${String(bothArmoured.active)}/` +
          `${String(bothBare.active)} under default/armoured/the skin that lists nothing. Listed by "default" alone: ` +
          `active ${String(onlyOnDefault.active)} under "default", ${String(onlyOnArmoured.active)} under "armoured" ` +
          `and ${String(onlyOnNone.active)} with no skin — so wearing another skin switches it OFF`,
        (count) => `${count} clause(s) of the worn-skin rule did not hold:`,
      ),
      'the question the card asked, answered by the runtime instead of by a guess: there is no union, so a bone the ' +
        '`default` skin lists is dead under every other skin, and the pair in one file is the only way to see it — ' +
        'the second half alone reads as an ordinary skin-owned bone. Both halves are needed because a union WOULD ' +
        'reproduce the first half exactly',
    );
  }
}
