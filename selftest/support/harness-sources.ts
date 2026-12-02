import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { selftestSourcePaths } from '../../scripts/prepublish_gate.ts';

type TallyHarnessSources = ReadonlyMap<string, string>;

function readTallyHarnessSources(root: string, runner?: string): TallyHarnessSources {
  return new Map(selftestSourcePaths(root).map((rel) => [
    rel.replaceAll('\\', '/'),
    rel === 'selftest.ts' && runner !== undefined ? runner : readFileSync(join(root, rel), 'utf8'),
  ]));
}

export { readTallyHarnessSources };
export type { TallyHarnessSources };
