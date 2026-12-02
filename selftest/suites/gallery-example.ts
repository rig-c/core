import { harnessTemp } from '../support/harness-temp.ts';
import { gateTextsOf } from '../support/model-probes.ts';
import { galleryExampleNames } from '../support/omission-builds.ts';
import { ROOT } from '../support/root.ts';
import { validate } from '../support/supplier-journal.ts';
import { compile } from '../../src/compile.ts';
import { modelDocument } from '../../src/model.ts';
import { VALIDATE_PROFILES } from '../../src/validate.ts';
import { existsSync, mkdtempSync } from 'node:fs';
import { resolve, join } from 'node:path';

/**
 * Every example in `gallery/` compiles and gates green.
 *
 * ⭐ One check, and it is not a duplicate of the suites above. Those are
 * fixtures: shapes chosen to make one claim exact, written by the same hand that
 * wrote the compiler, and none of them is a rig anybody would ship. The gallery
 * is the other kind of coverage — complete rigs over real art, whose whole job
 * is to be copied by a stranger. A gallery example that stopped compiling would
 * be a broken tutorial, and nothing else in this file would notice.
 *
 * What it does NOT do is grade the animation, look at a frame, or re-render
 * anything: the examples' own READMEs carry the commands and the numbers, and a
 * pixel check here would be a second copy of a claim that lives there. This is
 * the compile-and-gate floor, run under the **default `spine` profile** — the
 * one the READMEs tell a reader to use, so a green here means "the commands in
 * that README still work".
 *
 * The gallery ships in git and not in the npm `files` list, so a run against an
 * installed package has no `gallery/` to look at. Absent is INFO, not FAIL.
 */
function runGallerySuite(): { failures: number; examples: number } {
  console.log('\n── gallery examples (complete rigs over real art) ──');
  const root = resolve(ROOT, 'gallery');
  if (!existsSync(root)) {
    console.log('  INFO  no gallery/ directory, so no example was compiled in this run.');
    return { failures: 0, examples: 0 };
  }
  // 🔒 Shared with `CUR13`, which holds every index table in the tree to this
  // very set. Two copies of the criterion would be two answers to *which
  // examples does this repository have*, and issue #520 is what the second
  // answer cost.
  const names = galleryExampleNames(root);
  if (names.length === 0) {
    console.log('  INFO  gallery/ holds no directory with both a rig.json and a motion.json.');
    return { failures: 0, examples: 0 };
  }
  let bad = 0;
  for (const name of names) {
    const dir = join(root, name);
    const outDir = mkdtempSync(join(harnessTemp(), `rigc-gallery-${name}-`));
    const opts = { rigPath: join(dir, 'rig.json'), motionPath: join(dir, 'motion.json'), outDir };
    try {
      const result = compile(opts);
      // Once more, so A18's determinism claim means something over real art:
      // the fixtures' numbers are all round and an example's are not. Compiled
      // once and read by both profiles below — the texts do not depend on which
      // rulebook judges them.
      const reEmit = gateTextsOf(compile(opts));
      // 🚨 Both profiles, since 2026-09-03. Under `spine` every archetype rule
      // reads PROF, so a gallery gated only there exercises none of them — and
      // the gallery is the only place in this repository with a deform timeline
      // over real geometry, which is exactly what `A39` reads. Each README that
      // claims its example gates green under both is also now checked rather
      // than believed.
      for (const profile of VALIDATE_PROFILES) {
        const report = validate({
          skeletonText: result.skeletonText,
          atlasText: result.atlasText,
          atlasDir: outDir,
          declaredDurations: result.declaredDurations,
          rig: result.rig,
          modelText: modelDocument(result.model, result.skeletonText, result.atlasText),
          reEmit,
          profile,
        });
        if (report.failures.length === 0) {
          const skips = report.skipped.length ? `, ${report.skipped.length} skipped` : '';
          console.log(
            `  PASS  GALLERY_EXAMPLE_IS_GREEN[${name}/${profile}]  (${report.passed.length} assertions ran${skips}; ` +
              `${Object.keys(result.declaredDurations).length} animation(s))`,
          );
        } else {
          bad++;
          console.log(`  FAIL  GALLERY_EXAMPLE_IS_GREEN[${name}/${profile}]`);
          for (const f of report.failures) console.log(`          ${f.assertion}: ${f.detail}`);
        }
      }
    } catch (err) {
      bad++;
      console.log(`  FAIL  GALLERY_EXAMPLE_IS_GREEN[${name}]: ${(err as Error).message}`);
    }
  }
  return { failures: bad, examples: names.length };
}

export { runGallerySuite };
