import { realpathSync } from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { SYSTEM_TEMP, harnessTemp } from '../harness-temp.ts';
import { spineFileSha256, pagesOfAtlas } from '../../../src/model.ts';
import { type ValidateInput } from '../../../src/validate.ts';

/**
 * `VF09`'s key for one build (issues #1054, #1127): its pair, its document and
 * the declarations its bodies were handed, each hashed — so two builds are one
 * build exactly when every text the walk reads is the same. `VF23` holds it
 * over two directories, which is why it is a function rather than a line.
 */
function familyBuildKey(input: Pick<ValidateInput, 'skeletonText' | 'atlasText' | 'rig' | 'declaredDurations'>, modelText: string): string {
  return [input.skeletonText, input.atlasText, modelText, JSON.stringify(input.rig ?? null), JSON.stringify(input.declaredDurations ?? null)].map(spineFileSha256).join(' ');
}

/** A path component a harness temp directory carries: a `rigc-…-` prefix and the six characters `mkdtemp` appends (issue #1127). */
const HARNESS_TEMP_COMPONENT = /^rigc-.+-[A-Za-z0-9]{6}$/;

/**
 * The directories a harness temp directory sits directly inside, each as given
 * and as resolved — macOS hands out `/var/…` and resolves it to `/private/var/…`:
 * this process's run root first (issue #1137), where every one of its own is
 * made, then the system temp directory, where a child's would be. The run root
 * has to come first: every pair now sits under it, so reading from the system
 * temp directory alone would give one root to every build and no climb from
 * one temp directory into another could be seen.
 */
function tempRoots(): string[] {
  const run = harnessTemp();
  return [...new Set([resolve(run), realpathSync(run), resolve(SYSTEM_TEMP), realpathSync(SYSTEM_TEMP)])];
}

/**
 * Where one recorded build's paths point (issue #1127, `TY36`): the paths it
 * spells that carry a harness temp directory's name or climb out of the temp
 * directory the pair sits in into another, each named; and how many of its
 * page and image paths reach art outside the system temp directory — the
 * checkout's gallery and corpus, which no build here writes into, counted
 * rather than faulted because their spelling is a function of the checkout's
 * path and the temp directory's, not of the process that built them.
 */
interface BuildPlace {
  faults: string[];
  checkout: number;
}

function buildPlaceOf(input: { skeletonText: string; atlasText: string; atlasDir: string }, modelText: string): BuildPlace {
  const faults: string[] = [];
  let checkout = 0;
  const tempRootOf = (path: string): string | null => {
    for (const temp of tempRoots()) {
      const from = relative(temp, path);
      if (from !== '' && !from.startsWith('..') && !isAbsolute(from)) return join(temp, from.split(/[\\/]/)[0]);
    }
    return null;
  };
  const pairRoot = tempRootOf(resolve(input.atlasDir));
  const strings = (text: string): string[] => {
    const out: string[] = [];
    const walk = (node: unknown): void => {
      if (typeof node === 'string') out.push(node);
      else if (Array.isArray(node)) node.forEach(walk);
      else if (typeof node === 'object' && node !== null) Object.values(node).forEach(walk);
    };
    try {
      walk(JSON.parse(text));
    } catch {
      // A forged pair that does not parse spells nothing this reading can name.
    }
    return out;
  };
  let pages: string[] = [];
  try {
    pages = pagesOfAtlas(input.atlasText).map((page) => page.name);
  } catch {
    pages = [];
  }
  let images: string[] = [];
  try {
    const header = (JSON.parse(input.skeletonText) as { skeleton?: { images?: unknown } }).skeleton;
    images = typeof header?.images === 'string' ? [header.images] : [];
  } catch {
    images = [];
  }
  const spelled: Array<[string, string]> = [
    ...pages.map((name): [string, string] => ['atlas page', name]),
    ...strings(input.skeletonText).map((value): [string, string] => ['skeleton string', value]),
    ...strings(modelText).map((value): [string, string] => ['document string', value]),
  ];
  for (const [where, value] of spelled) {
    const component = value.split(/[\\/]/).find((part) => HARNESS_TEMP_COMPONENT.test(part));
    if (component !== undefined) faults.push(`${where} ${JSON.stringify(value)} spells the temp directory "${component}"`);
  }
  for (const [where, value] of [...pages.map((name): [string, string] => ['atlas page', name]), ...images.map((path): [string, string] => ['skeleton.images', path])]) {
    if (isAbsolute(value)) continue;
    const landed = resolve(input.atlasDir, value);
    const root = tempRootOf(landed);
    if (root === null) checkout++;
    else if (pairRoot !== null && root !== pairRoot) faults.push(`${where} ${JSON.stringify(value)} climbs out of the pair's temp directory into another`);
  }
  return { faults, checkout };
}

export { familyBuildKey, buildPlaceOf };
export type { BuildPlace };
