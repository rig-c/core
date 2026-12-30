import { harnessTemp } from '../support/harness-temp.ts';
import { reportCase } from '../support/report.ts';
import { ROOT } from '../support/root.ts';
import { existsSync, readdirSync, mkdtempSync, rmSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { runPopulationControls } from './deform-core/population.ts';
import { runEnvelopeControls } from './deform-core/envelopes.ts';
import { readGallery, runGalleryControls } from './deform-core/gallery.ts';
import { runStructureControls } from './deform-core/structure.ts';

/**
 * The deform survey through rigc's own core (issue #969): each hook of
 * `src/core/hooks.ts` held to spine-core at tolerance 0 on hand-written
 * populations, the survey and `explain`'s DEFORM block both ways identical on
 * the gallery's rows, plants in the model going red on exactly the rows that
 * read them, the source named, and `tools/survey_hashes.ts`'s document.
 * Reports a HOLE and returns the failures so far when `gallery/` is absent.
 */
function runDeformCoreSuite(): number | null {
  console.log('\n── deform-core: the deform survey poses through rigc\'s own core when the input carries a model document, each hook held to spine-core at tolerance 0 (issue #969) ──');
  let bad = 0;
  const say = (name: string, ok: boolean, detail: string, why: string): void => {
    bad += reportCase(name, ok, detail, why);
  };

  const population = runPopulationControls(say);
  runEnvelopeControls(say);

  // The gallery's rows, compiled in this process: what `explain` hands the survey.
  const galleryRoot = resolve(ROOT, 'gallery');
  const galleryNames = existsSync(galleryRoot) ? readdirSync(galleryRoot).sort().filter((n) => existsSync(join(galleryRoot, n, 'rig.json')) && existsSync(join(galleryRoot, n, 'motion.json'))) : [];
  if (galleryNames.length === 0) {
    console.log(`  SKIP  DM07–DM11 did not run: no gallery rig under ${galleryRoot}.`);
    console.log('          ⚠️ This is a HOLE in this run, not a pass — the survey was not held both ways on a built row.');
    return bad;
  }
  const work = mkdtempSync(join(harnessTemp(), 'rigc-deform-core-'));
  const gallery = readGallery(galleryNames, galleryRoot, work);
  runGalleryControls(gallery, galleryNames, work, say);
  runStructureControls(population, gallery, say);
  rmSync(work, { recursive: true, force: true });
  return bad;
}

export { runDeformCoreSuite };
