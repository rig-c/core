export { RunTally, UNIT_PEAKS_TAKEN } from './run-tally/tally.ts';
export type { GivenDocument, RunState, ShardDocument, ShardSpec } from './run-tally/shard-format.ts';
export {
  SHARDS_BASE_PATH,
  SHARDS_BASE_SPEC,
  readShardsBase,
  shardPlan,
  shardOwner,
  type ShardsBase,
} from './run-tally/shard-plan.ts';
export {
  mergedTallyDocument,
  readShardDocuments,
  selftestSource,
  shardDocument,
  shardsBaseText,
} from './run-tally/shard-documents.ts';
export { MergeRefusal, MergeReplay, mergeRefusals, replayFaults } from './run-tally/merge-replay.ts';
export { mergedCeilingFaults, mergedRunLine, originDurationFaults, wallSoFar } from './run-tally/run-resources.ts';
export {
  childrenFiguresOf,
  childrenFiguresText,
  sortedFigures,
  writtenChildren,
  mergedChildrenBase,
  type ChildrenBaseWrite,
  type ChildrenWrite,
} from './run-tally/children-base.ts';
export { onlyRefusal, partialVerdict, shardVerdict } from './run-tally/verdicts.ts';
