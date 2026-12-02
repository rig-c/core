import { mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { harnessTemp } from './harness-temp.ts';
import { buildRootIn } from './omission-builds.ts';

/**
 * `buildRootIn(home, prefix)` where the art has a home this run made, and a temp directory of its own where it has none —
 * the art is the checkout's (a gallery example, the corpus), which no build here writes into.
 */
function buildRootFor(home: string | undefined, prefix: string): string {
  return home === undefined ? mkdtempSync(join(harnessTemp(), prefix)) : buildRootIn(home, prefix);
}

export { buildRootFor };
