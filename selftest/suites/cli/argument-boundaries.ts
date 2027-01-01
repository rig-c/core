import { COMMANDS, parseArgs, UsageError } from '../../../src/cli/shared.ts';
import { parseCli } from '../../../tools/pose_bench/options.ts';
import { probeDetail } from '../../support/report.ts';

type Say = (name: string, ok: boolean, detail: string, why: string) => void;

export function argumentBoundaryControls(say: Say): void {
  const faults: string[] = [];
  const repack = COMMANDS.find((doc) => doc.name === 'repack');
  if (!repack?.refuseUndeclaredFlags) faults.push('repack lost its flag refusal');
  else {
    for (const key of ['__proto__', 'constructor', 'toString']) {
      const parsed = parseArgs([`--${key}=value`]);
      if (!Object.hasOwn(parsed.flags, key) || parsed.flags[key] !== 'value' ||
          !Object.hasOwn(parsed.lists, key) || parsed.lists[key].length !== 1 || parsed.lists[key][0] !== 'value') {
        faults.push(`--${key} did not survive as an own key in both flag bags`);
      }
      const expected = `repack takes no --${key}; it takes --${repack.flags.join(', --')}`;
      try {
        repack.refuseUndeclaredFlags([key], repack.flags, parsed);
        faults.push(`repack accepted --${key}`);
      } catch (error) {
        if (!(error instanceof UsageError) || error.message !== expected) faults.push(`--${key} raised ${String(error)}, expected ${expected}`);
      }
    }
  }
  say(
    'CLI131_PROTOTYPE_NAMES_ARE_OWN_FLAGS_AND_NEVER_REPACK_HINTS',
    faults.length === 0,
    probeDetail(faults.length === 0, faults, 'both flag bags retain all three keys and repack prints the ordinary unknown-flag refusal'),
    'an inherited property in the refusal table can replace the diagnostic with a built-in function',
  );

  // Exercise the parser without opening assets, starting a worker or timing a frame.
  const invalid: [string[], string][] = [
    [['--frames', 'NaN'], '--frames: expected a positive safe integer, got "NaN"'],
    [['--frames', '3.5'], '--frames: expected a positive safe integer, got "3.5"'],
    [['--frames', '1e3'], '--frames: expected a positive safe integer, got "1e3"'],
    [['--frames', '9007199254740992'], '--frames: expected a positive safe integer, got "9007199254740992"'],
    [['--warmup', 'Infinity'], '--warmup: expected a non-negative safe integer, got "Infinity"'],
    [['--warmup', '-1'], '--warmup: expected a non-negative safe integer, got "-1"'],
    [['--repeat', '0'], '--repeat: expected a positive safe integer, got "0"'],
    [['--instances'], '--instances: invalid undefined'],
    [['--instances', '1,2junk'], '--instances: invalid "1,2junk"'],
    [['--instances', '1,,2'], '--instances: invalid "1,,2"'],
    [['--frames', '2', '--frames', '3'], '--frames: duplicate flag'],
    [['--bench-dir', '--json-out'], '--bench-dir: expected a path, got "--json-out"'],
    [['--json-out', ''], '--json-out: expected a path, got ""'],
  ];
  const benchFaults: string[] = [];
  for (const [args, expected] of invalid) {
    try {
      parseCli(args);
      benchFaults.push(`accepted ${JSON.stringify(args)}`);
    } catch (error) {
      if (!(error instanceof Error) || error.message !== expected) benchFaults.push(`${JSON.stringify(args)} raised ${String(error)}, expected ${expected}`);
    }
  }
  const valid = parseCli(['--instances', '1, 2', '--frames', '1', '--warmup', '0', '--json-out', '../results.json']);
  if (valid.instances.join(',') !== '1,2' || valid.frames !== 1 || valid.warmup !== 0 || valid.jsonOut !== '../results.json') {
    benchFaults.push(`changed valid arguments to ${JSON.stringify(valid)}`);
  }
  say(
    'CLI132_POSE_BENCH_REFUSES_INVALID_COUNTS_AND_PATHS_BEFORE_MEASUREMENT',
    benchFaults.length === 0,
    probeDetail(benchFaults.length === 0, benchFaults, `${invalid.length} exact refusals and a one-frame run with no warmup parsed`),
    'accepting a numeric prefix or overwriting an earlier flag changes the sample the caller asked to measure',
  );
}
