import type { ShardSpec } from './run-tally.ts';
import type { RunUnits } from './unit-probe.ts';
import { createShardMiniature, type ShardSay } from './tally-shards/miniature.ts';
import { checkShardMergeControls } from './tally-shards/merge-controls.ts';
import { checkChildrenBaseControls } from './tally-shards/children-base-controls.ts';
import { checkJobsAndDealControls } from './tally-shards/jobs-and-deal-controls.ts';
import { checkReceiptAndRootControls } from './tally-shards/receipt-and-root-controls.ts';

export function checkTallyShards(
  say: ShardSay,
  { JOBS, parseShardSpec, parseJobs, inParallel }: {
    JOBS: number;
    parseShardSpec(value: string): ShardSpec | string;
    parseJobs(value: string): number | string;
    inParallel: RunUnits;
  },
): void {
  const m = createShardMiniature(JOBS);
  checkShardMergeControls(say, m, parseShardSpec);
  checkChildrenBaseControls(say, m);
  checkJobsAndDealControls(say, m, { parseJobs, inParallel });
  checkReceiptAndRootControls(say, m);
}
