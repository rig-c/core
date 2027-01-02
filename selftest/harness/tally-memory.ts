import type { RunTally } from './run-tally.ts';
import { checkDurationAndRssControls } from './tally-memory/duration-and-rss-controls.ts';
import { checkRuntimeRowControls } from './tally-memory/runtime-row-controls.ts';
import { type ChildrenCeilingDeps, checkChildrenCeilingControls } from './tally-memory/children-ceiling-controls.ts';

export function checkTallyMemory(
  live: RunTally,
  say: (name: string, ok: boolean, detail: string, why: string) => void,
  deps: ChildrenCeilingDeps,
): void {
  checkDurationAndRssControls(live, say);
  checkRuntimeRowControls(live, say);
  checkChildrenCeilingControls(live, say, deps);
}
