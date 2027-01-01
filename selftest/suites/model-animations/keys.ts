import { probeDetail } from '../../support/report.ts';
import { ANIMATIONS_PROBE_IDLE } from '../../support/model-fixtures.ts';
import { emitAnimation } from '../../../src/emit_spine.ts';
import { type SpineSkeletonJson } from '../../../src/types.ts';
import { modelKey, modelAnimation, IK_FLAGS_AT_DEFAULT, compileAnimationsProbe, type AnimationProbe } from './probe.ts';
import { checkAttachmentTargets } from './attachment-targets.ts';

export function checkKeys(say: (name: string, ok: boolean, detail: string, why: string) => void, probe: AnimationProbe): void {
  const { everyModel, everyFile, setupIndex } = probe;
  // --- MA05: an ik key's flags in effect, and the ones the file carries --------
  {
    const probes: string[] = [];
    const ikModel = everyModel?.constraints.ik.get('ikc') ?? [];
    const ikFile = ((everyFile?.ik ?? {}) as Record<string, Array<Record<string, unknown>>>).ikc ?? [];
    const flagsOf = (key: Record<string, unknown> | undefined): string =>
      JSON.stringify(Object.fromEntries(Object.keys(IK_FLAGS_AT_DEFAULT).filter((flag) => key !== undefined && flag in key).map((flag) => [flag, key?.[flag]])));
    // Measured at the base commit on this probe: `ikc` declares bendPositive
    // false, compress true, stretch true, and a key stating none of them wrote
    // all three.
    const silent = '{"bendPositive":false,"compress":true,"stretch":true}';
    if (ikModel.length !== 2 || ikModel.some((key) => flagsOf(key) !== silent)) probes.push(`the model's silent ik keys hold ${ikModel.map(flagsOf).join(', ')}`);
    if (ikFile.length !== 2 || ikFile.some((key) => flagsOf(key) !== silent)) probes.push(`the file's silent ik keys carry ${ikFile.map(flagsOf).join(', ')}`);
    const own = compileAnimationsProbe({
      idle: ANIMATIONS_PROBE_IDLE,
      own: { duration: 1, tracks: [], ik: [{ constraint: 'ikc', keys: [{ t: 0, mix: 1, bendPositive: true, compress: false }, { t: 1, mix: 0.5, bendPositive: true, compress: false }] }] },
    });
    const ownModel = own.result?.model.animations.get('own')?.constraints.ik.get('ikc') ?? [];
    const ownFile = own.result === null ? [] : (((JSON.parse(own.result.skeletonText) as SpineSkeletonJson).animations.own?.ik ?? {}) as Record<string, Array<Record<string, unknown>>>).ikc ?? [];
    if (own.result === null) probes.push(`the stated-flags probe did not compile: ${own.refusal}`);
    if (ownModel.some((key) => flagsOf(key) !== '{"bendPositive":true,"compress":false,"stretch":true}')) probes.push(`keys stating bendPositive true, compress false hold ${ownModel.map(flagsOf).join(', ')}`);
    if (ownFile.length !== 2 || ownFile.some((key) => flagsOf(key) !== '{"stretch":true}')) probes.push(`keys stating bendPositive true, compress false write ${ownFile.map(flagsOf).join(', ')}`);
    const quiet = JSON.stringify(emitAnimation(modelAnimation({ constraints: { ...modelAnimation().constraints, ik: new Map([['q', [modelKey(1, { mix: 0.5, ...IK_FLAGS_AT_DEFAULT })]]]) } }), setupIndex).ik);
    if (quiet !== '{"q":[{"time":1,"mix":0.5}]}') probes.push(`a key holding the three flags at their defaults writes ${quiet}`);
    const held = probes.length === 0;
    say(
      'MA05_AN_IK_KEY_HOLDS_THE_FLAGS_IN_EFFECT_AND_THE_FILE_CARRIES_THE_CONSTRAINTS_WHERE_THE_KEY_IS_SILENT',
      held,
      probeDetail(held, probes, `under "ikc" (bendPositive false, compress true, stretch true) a key stating no flag holds and writes ${silent}; keys stating bendPositive true, compress false hold all three and write {"stretch":true}; a key holding the three defaults writes none`),
      'issue #921, census §2.1 fifth bullet and issue #273: the 4.3 parser reads the flags per key without inheriting the constraint\'s, so the model\'s key holds the flag in effect and the emitter writes the ones off the per-key default — the bytes the restatement wrote, measured at the base on this probe',
    );
  }

  // --- MA06: a named easing over a hold is `stepped` ------------------------
  {
    const probes: string[] = [];
    const aModel = everyModel?.bones.get('a')?.get('rotate')?.[0];
    const bModel = everyModel?.bones.get('b')?.get('rotate')?.[0];
    const bonesFile = (everyFile?.bones ?? {}) as Record<string, Record<string, Array<Record<string, unknown>>>>;
    const aFile = bonesFile.a?.rotate?.[0];
    const bFile = bonesFile.b?.rotate?.[0];
    if (aModel?.curve !== 'stepped' || aFile?.curve !== 'stepped') probes.push(`a held segment eased by "glide" holds ${JSON.stringify(aModel?.curve)} and writes ${JSON.stringify(aFile?.curve)}`);
    if (!Array.isArray(bModel?.curve) || bModel.curve.length !== 4 || JSON.stringify(bFile?.curve) !== JSON.stringify(bModel.curve)) probes.push(`a moving segment eased by "glide" holds ${JSON.stringify(bModel?.curve)} and writes ${JSON.stringify(bFile?.curve)}`);
    const held = probes.length === 0;
    say(
      'MA06_A_NAMED_EASING_OVER_A_HOLD_IS_HELD_AND_WRITTEN_STEPPED',
      held,
      probeDetail(held, probes, `bone "a" 5 -> 5 under "glide" holds and writes "stepped"; bone "b" 0 -> 10 holds four absolute control points, ${JSON.stringify(bModel?.curve)}, and writes the same`),
      'issue #921 and #369: `stepped` is the format\'s word for a hold and the model keeps it because its one consumer reads the same word; a curve is absolute control points, as `bezierForChannel` computes them',
    );
  }
  checkAttachmentTargets(say);
}
