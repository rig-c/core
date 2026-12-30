import { CoreInputError, type CompiledDocument } from '../../src/core/index.ts';
import { sampleTime as coreSampleTime } from '../../src/core/animation.ts';
import { poseUvs, readUvSequences, shownAtSample, shownAtSetup, steppedUvsWhy, type UvReading, type UvSource } from '../../src/core/uvs.ts';
import { atlasRegionLookup, parseAtlasText } from '../../src/atlas.ts';
import { OracleInputError, type UvRow, type OracleOptions } from './document.ts';
import { roundOf } from './sampling.ts';

/**
 * What the core's `uvs` blocks read besides the model: the atlas text — the
 * build's `skeleton.atlas`, read by rigc's own reader — and the model text,
 * whose sequences `readUvSequences` reads (`readModel` keeps a series' count
 * only). `reading` is a plant's (`UvReading`); nothing else passes one.
 */
export function uvSourceOf(atlasText: string, modelText: string, reading?: UvReading): UvSource {
  let document: unknown;
  try {
    document = JSON.parse(modelText);
  } catch (err) {
    throw new OracleInputError(`the model document is not JSON — ${(err as Error).message}`);
  }
  let sequences;
  try {
    sequences = readUvSequences(document);
  } catch (err) {
    if (err instanceof CoreInputError) throw new OracleInputError(`dump --core: ${err.message}`);
    throw err;
  }
  return { lookup: atlasRegionLookup(parseAtlasText(atlasText)), sequences, ...(reading === undefined ? {} : { reading }) };
}

/** Why no `uvs` block is posed without an atlas — the entry point's `dump --core`. */
export const NO_ATLAS_WHY = 'no atlas was given (dump --core <model> --atlas <file>); the model carries no page layout — the page, x, y and rotate are the packer\'s (ModelAtlasRect in src/model.ts)';

/**
 * The core's `setup.uvs` and every sample's `uvs` (`src/core/uvs.ts`), or the
 * blocks left out with their reasons — the entry point's `dump --core`. A region
 * the atlas lacks is refused (`OracleInputError`, exit 2).
 */
export function coreUvs(
  doc: CompiledDocument,
  options: OracleOptions,
  uv: UvSource | null,
  setup: { slots: unknown[] | null; drawOrder: string[] | null },
  setupAbsent: ReadonlyArray<[string, string]>,
  sampled: { animations: Array<{ samples: Array<{ slots: unknown[] | null; drawOrder: string[] | null }> }>; absent: ReadonlyArray<[string, string]> },
): { setup: UvRow[] | null; samples: Array<Array<UvRow[] | null>>; absent: Array<[string, string]> } {
  const none = { setup: null, samples: [] };
  if (uv === null) return { ...none, absent: [['setup.uvs', NO_ATLAS_WHY], ['animations.uvs', NO_ATLAS_WHY]] };
  const stepWhy = options.physics === 'step' ? steppedUvsWhy(doc) : null;
  const slidersWithoutBones = (bones: string): string | null => (doc.constraints.some((c) => c.kind === 'slider') ? `${bones} is absent, and a slider's time — which can switch what a slot shows and its frame — is read off the bones` : null);
  const upstream = (absent: ReadonlyArray<[string, string]>, prefix: 'setup' | 'animations'): string | null => {
    const has = (block: string): boolean => absent.some((x) => x[0] === block);
    if (has(`${prefix}.slots`)) return `${prefix}.slots is absent, so what a slot shows is not posed`;
    if (has(`${prefix}.drawOrder`)) return `${prefix}.drawOrder is absent, and the rows are in the draw order`;
    return has(`${prefix}.bones`) ? slidersWithoutBones(`${prefix}.bones`) : null;
  };
  const posedRows = (shown: { shown: Parameters<typeof poseUvs>[1]; why: string[] }, order: readonly string[]): { rows: UvRow[] | null; why: string | null } => {
    if (shown.why.length > 0) return { rows: null, why: shown.why.join('; ') };
    try {
      return poseUvs(doc, shown.shown, order, uv, roundOf(options));
    } catch (err) {
      if (err instanceof CoreInputError) throw new OracleInputError(`dump --core: ${err.message}`);
      throw err;
    }
  };
  const absent: Array<[string, string]> = [];
  let setupRows: UvRow[] | null = null;
  const setupWhy = stepWhy ?? upstream(setupAbsent, 'setup');
  if (setupWhy === null && setup.drawOrder !== null) {
    const posed = posedRows(shownAtSetup(doc), setup.drawOrder);
    setupRows = posed.rows;
    if (posed.why !== null) absent.push(['setup.uvs', posed.why]);
  } else absent.push(['setup.uvs', setupWhy ?? 'setup.drawOrder is absent, and the rows are in the draw order']);
  const samples: Array<Array<UvRow[] | null>> = [];
  const sampleWhy = stepWhy ?? upstream(sampled.absent, 'animations');
  const whys: string[] = [];
  if (sampleWhy === null) {
    doc.animations.forEach((anim, ai) => {
      const out: Array<UvRow[] | null> = [];
      (sampled.animations[ai]?.samples ?? []).forEach((x, i) => {
        const t = coreSampleTime(options.phase, anim.timelines.duration, i, options.samples);
        const posed = x.drawOrder === null ? { rows: null, why: 'the sample\'s draw order is absent' } : posedRows(shownAtSample(doc, anim, t), x.drawOrder);
        if (posed.why !== null && !whys.includes(posed.why)) whys.push(posed.why);
        out.push(posed.rows);
      });
      samples.push(out);
    });
  }
  if (sampleWhy !== null) absent.push(['animations.uvs', sampleWhy]);
  else if (whys.length > 0) absent.push(['animations.uvs', whys.join('; ')]);
  return { setup: setupRows, samples, absent };
}
