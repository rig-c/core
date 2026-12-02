import { existsSync, mkdirSync, mkdtempSync, readdirSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { compile } from '../../src/compile.ts';
import { harnessTemp } from './harness-temp.ts';
import { OVERLAY, ARTICULATED, CONTAINED, optsForFixture, type Options } from './legacy-fixtures.ts';
import { ROOT } from './root.ts';

/**
 * A fresh directory for a build to land in, made INSIDE the directory its art
 * lives in (issue #1127) — `<artDir>/<prefix>XXXXXX` — so a build of a fixture
 * or a probe never spells another temp directory's name.
 *
 * ⭐ Why it has to be inside, measured rather than tidy: a page name is the art's
 * path seen from the atlas file (`relative(outDir, …)` in `src/compile.ts`), and
 * so are `skeleton.images` and the model document's `pages`. A build whose
 * output directory sat in a temp directory of its own, beside the art's, wrote
 * `../../rigc-fixtures-XXXXXX/…` into all three — a name chosen at random by
 * whichever process made the directory. `VF09` keys a build on those texts, so
 * one set of inputs counted once per directory it was built from. From inside,
 * the spelling is `../../plates/x.png` wherever the fixture root is — the way
 * `tools/emit_hashes.ts` stages a recipe.
 *
 * 🔒 The prefix is a NAME, never a path: one carrying a separator could put the
 * root anywhere, and is refused by name before anything is made (`TY37`).
 */
function buildRootIn(artDir: string, prefix: string): string {
  if (prefix === '' || /[\\/]/.test(prefix)) {
    throw new Error(`buildRootIn: the prefix ${JSON.stringify(prefix)} is not a plain directory name, so the build root it makes need not be inside ${artDir}`);
  }
  return mkdtempSync(join(artDir, prefix));
}

/** One emitted skeleton the omission controls load: a label, its text and the atlas it resolves against. */
interface OmissionBuild {
  label: string;
  skeletonText: string;
  atlasText: string;
}

/** The in-tree builds, compiled once per run: the three fixtures and every gallery example. */
let omissionBuildsHeld: OmissionBuild[] | null = null;

/**
 * The builds the omission controls read: every in-tree rig this repository can
 * compile with no corpus — the three generated fixtures and every gallery
 * example `galleryExampleNames` finds. Compiled once and kept, because `S101`
 * to `S103` and `IG82` all read them.
 */
function omissionBuilds(): OmissionBuild[] {
  if (omissionBuildsHeld !== null) return omissionBuildsHeld;
  const root = mkdtempSync(join(harnessTemp(), 'rigc-omitdefaults-'));
  const galleryRoot = resolve(ROOT, 'gallery');
  // A fixture builds inside its own directory (`buildRootIn`, issue #1127); a gallery example's art is the checkout's, which
  // no build here writes into, so it builds under the one temp root and its page names spell the checkout's path.
  const sources: Array<{ label: string; opts: Omit<Options, 'outDir'>; artDir: string | null }> = [
    // Labelled by directory: two of the three fixtures share a rig `name`.
    ...[OVERLAY, ARTICULATED, CONTAINED].map((fixture) => ({ label: basename(fixture.dir), opts: optsForFixture(fixture), artDir: fixture.dir })),
    ...galleryExampleNames(galleryRoot).map((name) => ({
      label: `gallery/${name}`,
      opts: { rigPath: join(galleryRoot, name, 'rig.json'), motionPath: join(galleryRoot, name, 'motion.json') },
      artDir: null,
    })),
  ];
  omissionBuildsHeld = sources.map(({ label, opts, artDir }, i) => {
    const outDir = join(artDir === null ? root : buildRootIn(artDir, 'rigc-omitdefaults-'), String(i));
    mkdirSync(outDir, { recursive: true });
    const built = compile({ ...opts, outDir });
    return { label, skeletonText: built.skeletonText, atlasText: built.atlasText };
  });
  return omissionBuildsHeld;
}

/**
 * The gallery examples this run compiles and gates, derived once and read twice.
 *
 * 🔒 `runGallerySuite` and `CUR13`/`CUR14` below have to answer the same
 * question — *which examples does this repository have?* — and issue #520 is
 * what two answers cost. `README.md`'s table was a second, hand-kept copy of
 * this set and went one row short: `gallery/look`, the only example that stars a
 * `slider`, was compiled and gated by every run and named by the front page in
 * no row at all. One function, so the comparison below is against the set rather
 * than against a paraphrase of it.
 */
function galleryExampleNames(galleryRoot: string): string[] {
  if (!existsSync(galleryRoot)) return [];
  return readdirSync(galleryRoot)
    .filter(
      (name) => existsSync(join(galleryRoot, name, 'rig.json')) && existsSync(join(galleryRoot, name, 'motion.json')),
    )
    .sort();
}

export { buildRootIn, galleryExampleNames, omissionBuilds };
export type { OmissionBuild };
