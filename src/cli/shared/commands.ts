import type { CommandDoc } from './commands/contract.ts';
import { BUILD_COMMANDS } from './commands/build.ts';
import { SPEC_COMMANDS } from './commands/spec.ts';
import { COMPARISON_COMMANDS } from './commands/comparison.ts';
import { VISUAL_COMMANDS } from './commands/visual.ts';
import { FIT_COMMANDS } from './commands/fit.ts';
import { TOOLS_COMMANDS } from './commands/tools.ts';

export type { CommandDoc } from './commands/contract.ts';

// Group order is the display order of both entries.
export const COMMANDS: CommandDoc[] = [
  ...BUILD_COMMANDS,
  ...SPEC_COMMANDS,
  ...COMPARISON_COMMANDS,
  ...VISUAL_COMMANDS,
  ...FIT_COMMANDS,
  ...TOOLS_COMMANDS,
];

/** Every command's name, in the order the usage lists them — what the full entry dispatches over. */
export const KNOWN_COMMANDS = COMMANDS.map((c) => c.name);

/**
 * The commands an entry runs, as its page documents them: every documented
 * one, or — linking nothing of the runtime — those whose `runtime` is `false`
 * and those with a body of their own there (`runtime.core`, issue #1060),
 * documented by that body.
 */
export function entryCommands(linksRuntime: boolean): CommandDoc[] {
  if (linksRuntime) return COMMANDS;
  return COMMANDS.flatMap((doc): CommandDoc[] => {
    if (doc.runtime === false) return [doc];
    const core = doc.runtime.core;
    return core === undefined ? [] : [{ ...doc, usage: core.usage, flags: core.flags ?? doc.flags, notes: core.notes }];
  });
}
