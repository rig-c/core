import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expandShippedSet, packageNameOf } from '../../support/package-paths.ts';
import { ROOT } from '../../support/root.ts';
import { currencyDocs, currencyTruth } from './readers.ts';

export function currencyContext(say: (name: string, ok: boolean, detail: string, why: string) => void) {
  const root = ROOT;
  const packageName = packageNameOf(root);
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { files?: string[] };
  const allowlist = pkg.files ?? [];
  const { shipped, unreadable } = expandShippedSet(root, allowlist);
  const shipsToo = (path: string): boolean =>
    shipped.has(path) || [...shipped].some((file) => file.startsWith(`${path}/`));
  const docs = currencyDocs(root, shipped);
  const truth = currencyTruth(root);
  return { say, root, packageName, allowlist, shipped, unreadable, shipsToo, docs, truth };
}

export type CurrencyContext = ReturnType<typeof currencyContext>;
