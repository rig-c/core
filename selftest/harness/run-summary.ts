import { type RunTally } from './run-tally.ts';
import { buildSummaryPreamble } from './run-summary/preamble.ts';
import { summaryBodyPartA } from './run-summary/body-a.ts';
import { summaryBodyPartB } from './run-summary/body-b.ts';

export interface GreenSummaryArgs {
  tally: RunTally;
  breaks: number;
  tolerances: number;
  diffBad: number | null;
  checkBad: number | null;
  boneDistBad: number | null;
  meshRungBad: number | null;
  meshCheckBad: number | null;
  launcherBad: number | null;
  motion: { cases: number; specs: number };
  docsQuotes: { holes: number };
  atlasReaderBad: number | null;
  emitHashesBad: number | null;
  renderHashesBad: number | null;
  modelBones: { gateHole: boolean };
  modelVertices: { gateHole: boolean };
  modelRecords: { gateHole: boolean };
  modelAnimations: { gateHole: boolean };
  modelDocumentRun: { gateHole: boolean };
  gallery: { examples: number };
  cuts: { cuts: number };
}

export function printGreenSummary({
  tally,
  breaks,
  tolerances,
  diffBad,
  checkBad,
  boneDistBad,
  meshRungBad,
  meshCheckBad,
  launcherBad,
  motion,
  docsQuotes,
  atlasReaderBad,
  emitHashesBad,
  renderHashesBad,
  modelBones,
  modelVertices,
  modelRecords,
  modelAnimations,
  modelDocumentRun,
  gallery,
  cuts,
}: GreenSummaryArgs): void {
  const n = (key: string): number => tally.countOf(key);
  const preamble = buildSummaryPreamble(n, {
    diffBad,
    checkBad,
    boneDistBad,
    meshRungBad,
    meshCheckBad,
    launcherBad,
    docsQuotes,
  });
  console.log(
    summaryBodyPartA(n, { breaks, tolerances, motion, meshRung: preamble.meshRung }) +
      summaryBodyPartB(n, {
        preamble,
        atlasReaderBad,
        emitHashesBad,
        renderHashesBad,
        modelBones,
        modelVertices,
        modelRecords,
        modelAnimations,
        modelDocumentRun,
        gallery,
        cuts,
      }),
  );

// end summary
}
