import { CORE_DUMPER, CoreInputError, poseSetup, type CompiledDocument } from '../../src/core/index.ts';
import { poseAnimations, type TimelinePlant } from '../../src/core/animation.ts';
import { freshStepContext, poseSteppedAnimations } from '../../src/core/constraints_physics.ts';
import { type UvSource } from '../../src/core/uvs.ts';
import {
  ORACLE_SPEC,
  ORACLE_RAW_SPEC,
  OracleInputError,
  type OracleDocumentAnimation,
  type OracleOptions,
  ORACLE_BLOCKS,
  type OracleBlock,
  type OracleDocument,
} from './document.ts';
import { checkSampling, roundOf } from './sampling.ts';
import { type SkinViewOf, viewOf, modelRosters } from './model.ts';
import { coreUvs } from './uvs.ts';

/**
 * The second dumper: a `rigc-compiled/1` document posed by rigc's own core
 * (`src/core/index.ts`) into the same shape — see the entry point's *`dump --core`*.
 * `options.skin` is `none`, `all` or a skin of the document (`underSkin`, issue
 * #932); a skin it does not declare is refused by name, as the spine-core
 * dump refuses it.
 */
export function coreDump(model: CompiledDocument, options: OracleOptions, plant: TimelinePlant = {}, uv: UvSource | null = null, view: SkinViewOf = viewOf): OracleDocument {
  let doc: CompiledDocument;
  try {
    doc = view(model, options.skin);
  } catch (err) {
    if (err instanceof CoreInputError) throw new OracleInputError(`dump --core: ${err.message}`);
    throw err;
  }
  const stepped = options.physics === 'step';
  checkSampling(options, 'dump --core: ');
  // `--raw` (issue #966): the core writes its rows' doubles unrounded.
  const round = roundOf(options);
  if (options.raw === true || options.signed === true) plant = { ...plant, round };
  const posed = stepped ? poseSetup(doc, plant, freshStepContext(plant.physicsStep)) : poseSetup(doc, plant);
  const { setup } = posed;
  const sampled = stepped ? poseSteppedAnimations(doc, options.phase, options.samples, options.dt as number, plant) : poseAnimations(doc, options.phase, options.samples, plant);
  const uvs = coreUvs(doc, options, uv, setup, posed.absent, sampled);
  const leftOut = new Set([...sampled.absent, ...uvs.absent].map((x) => x[0]));
  const absent = [...posed.absent, ...sampled.absent, ...uvs.absent].sort((x, y) => ORACLE_BLOCKS.indexOf(x[0] as OracleBlock) - ORACLE_BLOCKS.indexOf(y[0] as OracleBlock));
  const animations: OracleDocumentAnimation[] = sampled.animations.map((a, ai) => ({
    name: a.name,
    duration: a.duration,
    samples: a.samples.map((x, si) => ({
      t: x.t,
      events: x.events,
      bones: leftOut.has('animations.bones') ? null : x.bones,
      slots: leftOut.has('animations.slots') ? null : x.slots,
      drawOrder: leftOut.has('animations.drawOrder') ? null : x.drawOrder,
      attachments: leftOut.has('animations.attachments') ? null : x.attachments,
      clips: leftOut.has('animations.clips') ? null : x.clips,
      clipped: leftOut.has('animations.clipped') ? null : x.clipped,
      uvs: leftOut.has('animations.uvs') ? null : (uvs.samples[ai]?.[si] ?? null),
    })),
  }));
  return {
    spec: options.raw === true ? ORACLE_RAW_SPEC : ORACLE_SPEC,
    dumper: CORE_DUMPER,
    source: { spine: null, hash: null },
    options: { phase: options.phase, samples: options.samples, skin: options.skin, physics: options.physics, dt: stepped ? options.dt : null },
    absent,
    ...modelRosters(doc, round),
    setup: { ...setup, uvs: uvs.setup },
    animations,
  };
}
