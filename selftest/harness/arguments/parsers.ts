import { type ShardSpec } from '../run-tally.ts';

/**
 * `--shard`'s value read as `i/n`, or the refusal naming what is wrong with it.
 * Pure, so `TY27` can hold every refusal by name without starting a process.
 *
 * ⚠️ Read strictly, for `readOnlyList`'s reason: `0/3`, `4/3`, `1/0`, `1.5/3`,
 * `+1/3`, `1/3/2` and ` 1/3` are each a caller who meant something, and a
 * generous reading would decide which suites a shard covers by guessing.
 */
export function parseShardSpec(value: string): ShardSpec | string {
  const match = /^([1-9]\d*)\/([1-9]\d*)$/.exec(value);
  if (match === null) {
    return `--shard ${JSON.stringify(value)} is not <i>/<n> with i and n whole numbers from 1, e.g. --shard 2/3`;
  }
  const i = Number(match[1]);
  const n = Number(match[2]);
  if (i > n) return `--shard ${value} names shard ${i} of ${n}; a shard's i runs from 1 to n`;
  return { i, n };
}

/**
 * `--jobs`'s value read as a whole number from 1, or the refusal naming what is
 * wrong with it (issue #1128). Pure, so `TY32` holds every refusal by name.
 * Read strictly for `parseShardSpec`'s reason: `0`, `-1`, `x`, `1.5`, `+2` and
 * ` 2` are each a caller who meant something a generous reading would guess.
 */
export function parseJobs(value: string): number | string {
  if (!/^[1-9]\d*$/.test(value)) return `--jobs ${JSON.stringify(value)} is not a whole number of concurrent units from 1, e.g. --jobs 2`;
  return Number(value);
}

/**
 * `--keep-temp` (or `RIGC_KEEP_TEMP=1`) read strictly (issue #1137): `true` to
 * keep this process's temp root, `false` for the default, or the refusal naming
 * the spelling — `parseJobs`' reason: `--keep-temp=1`, `--keep-temps`,
 * `RIGC_KEEP_TEMP=yes` are each a caller who meant something, and a generous
 * reading would decide by guessing whether the run cleans up. Pure, so `TY39`
 * holds every refusal by name without starting a process.
 */
export function parseKeepTemp(argv: readonly string[], fromEnvironment: string | undefined): boolean | string {
  const spelled = argv.filter((arg) => /^--keep[-_]?temp/i.test(arg));
  for (const arg of spelled) if (arg !== '--keep-temp') return `${JSON.stringify(arg)} is not --keep-temp, which is spelled exactly so and takes no value`;
  if (spelled.length > 1) return '--keep-temp was given twice';
  if (fromEnvironment !== undefined && fromEnvironment !== '' && fromEnvironment !== '1') {
    return `RIGC_KEEP_TEMP=${JSON.stringify(fromEnvironment)} is not 1; set it to 1 to keep this run's temp root, or leave it unset`;
  }
  return spelled.length === 1 || fromEnvironment === '1';
}
