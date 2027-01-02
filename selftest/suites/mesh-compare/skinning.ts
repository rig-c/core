import type { compareContext } from './strip.ts';
import type { runRamp } from './ramp.ts';
import { createSkinningHelpers } from './skinning/helpers.ts';
import { runResidualChecks } from './skinning/residual-checks.ts';
import { runRefusalAndCarry } from './skinning/refusal-and-carry.ts';

export function runSkinning(context: ReturnType<typeof compareContext>, ramp: ReturnType<typeof runRamp>) {
  const helpers = createSkinningHelpers(context, ramp);
  context.unit('MQ116-MQ133', () => {
    runResidualChecks(context, ramp, helpers);
    runRefusalAndCarry(context, helpers);
  });
  const { skEnvelope, skVariants, skSaid, skCompare, SK_IDENTITY_TOLERANCE, skPruned } = helpers;
  return { skEnvelope, skVariants, skSaid, skCompare, SK_IDENTITY_TOLERANCE, skPruned };
}
