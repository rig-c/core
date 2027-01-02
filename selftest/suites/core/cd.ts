import { type CoreContext } from './context.ts';
import { type runCc } from './cc.ts';
import { type runClAfterCorpus } from './cl.ts';
import { createCdFixtures, type CdFixtures } from './cd/fixtures.ts';
import { runCdDeformCore } from './cd/deform-core.ts';
import { runCdRemainderProbes } from './cd/remainder-probes.ts';
import { runCdCensusAndSwitches } from './cd/census-and-switches.ts';
import { runCdIdentityCache } from './cd/identity-cache.ts';

export function runCd(
  cc: ReturnType<typeof runCc>,
  ctx: CoreContext,
  clAfter: ReturnType<typeof runClAfterCorpus>,
) {
  const fixtures: CdFixtures = createCdFixtures(ctx.unitLists);
  runCdDeformCore(cc, ctx, fixtures, clAfter.DENSE);
  const {
    blocksSkipped,
    remainderPair,
    cdModels,
    remainderCompare,
    remainderSpine,
    dec5,
    FORTY_IRR,
    randomMesh,
    randomDeformKeys,
    deformLengthOf,
  } = fixtures;
  return { blocksSkipped, remainderPair, cdModels, remainderCompare, remainderSpine, dec5, FORTY_IRR, randomMesh, randomDeformKeys, deformLengthOf };
}

export function runCdAfterCorpus(
  ctx: CoreContext,
  cd: ReturnType<typeof runCd>,
  clAfter: ReturnType<typeof runClAfterCorpus>,
  cc: ReturnType<typeof runCc>,
): void {
  runCdRemainderProbes(ctx, cd, clAfter, cc);
  runCdCensusAndSwitches(ctx, cd, clAfter, cc);
  runCdIdentityCache(ctx, cd);
}
