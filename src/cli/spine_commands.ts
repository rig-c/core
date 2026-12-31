/**
 * Command registration and public handlers for the CLI entry that links
 * spine-core. The command modules hold the implementations. `cli_core.ts`
 * uses its own registrations and keeps this facade outside its import graph.
 */
import { BoneDistError } from '../bonedist.ts';
import { assertionCountForProfile } from '../validate.ts';
import { cmdRepack } from './repack.ts';
import { type CliRefusal, type CommandRun } from './shared.ts';
import { cmdBench } from './spine_commands/bench.ts';
import { cmdBoneDist } from './spine_commands/bonedist.ts';
import { cmdPreview } from './spine_commands/preview.ts';
import { cmdBuild, cmdValidate, ROUND_TRIP_GATE } from './spine_commands/round_trip.ts';
import { cmdVote } from './spine_commands/vote.ts';

export { cmdBuild, cmdValidate, cmdPreview, cmdVote, cmdBench, cmdBoneDist };

/**
 * The bodies of every command whose `runtime` is not `false` (`COMMANDS`), by
 * name — what only `cli.ts` registers, beside `./core_commands.ts`'s.
 */
export const SPINE_COMMAND_RUNS: Readonly<Record<string, CommandRun>> = {
  build: ({ flags, now, sourceDateEpoch }) => cmdBuild(flags, now, sourceDateEpoch),
  repack: (args) => cmdRepack(args, ROUND_TRIP_GATE),
  validate: ({ flags, positional }) => cmdValidate(flags, positional),
  bench: ({ flags, positional }) => cmdBench(flags, positional),
  bonedist: ({ flags }) => cmdBoneDist(flags),
  preview: ({ flags, lists }) => cmdPreview(flags, lists.candidate ?? []),
  vote: ({ flags, lists }) => cmdVote(flags, lists.candidate ?? []),
};

/** `bonedist`'s refusal, whose class lives in the module that poses through spine-core (`CliEntry.refusals`). */
export const SPINE_COMMAND_REFUSALS: readonly CliRefusal[] = [
  { is: (err) => err instanceof BoneDistError, prefix: 'rigc bonedist error: ', status: 1 },
];

/** Each profile's rule count — the validator's, which the usage's `--profile` paragraph states. */
export const PROFILE_RULES = (profile: 'spine' | 'rig-play'): number => assertionCountForProfile(profile);
