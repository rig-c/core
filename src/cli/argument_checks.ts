import { BOOLEAN_FLAGS, UsageError } from './args.ts';

// These flags resolve a path. An empty string would select the working directory.
// Other flags have their own grammars and diagnostics (including --frames-at).
const PATH_FLAGS = new Set([
  'rig', 'motion', 'out', 'images', 'manifest', 'cuts', 'atlas', 'atlas-in', 'texture-from',
  'environment', 'boundary-from', 'viewport-from', 'reference', 'reference-atlas', 'candidate',
  'frames', 'json', 'frame', 'anchor', 'compare', 'record', 'ballot', 'ledger', 'dir', 'report',
]);

/** Check every occurrence before a handler can open a file, including earlier candidates in a ballot. */
export function checkFlagValues(command: string, lists: Record<string, string[]>): void {
  for (const [name, values] of Object.entries(lists)) {
    for (const value of values) {
      if (BOOLEAN_FLAGS.has(name) && value !== 'true' && value !== '1') {
        throw new UsageError(`${command} --${name} is a switch, got ${JSON.stringify(value)} — use --${name} alone or omit it`);
      }
      if (PATH_FLAGS.has(name) && (value === '' || value.includes('\0'))) {
        throw new UsageError(`${command} --${name} needs a non-empty path without NUL, got ${JSON.stringify(value)}`);
      }
    }
  }
}

// Commands with their own arity refusals keep their wording.
export function checkPositionals(command: string, positional: string[], derived: boolean): void {
  if (['skills', 'guide', 'repack'].includes(command)) return;
  const limit = command === 'diff' ? 2
    : command === 'ingest' || command === 'bench' || (command === 'validate' && !derived) ? 1 : 0;
  if (positional.length > limit) {
    throw new UsageError(`${command} takes at most ${limit} positional argument(s), got ${JSON.stringify(positional)}`);
  }
}
