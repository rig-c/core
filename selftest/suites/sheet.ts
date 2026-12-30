import { harnessTemp } from '../support/harness-temp.ts';
import { reportCase } from '../support/report.ts';
import { ROOT } from '../support/root.ts';
import { runCli } from '../support/run-cli.ts';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { checkSheetRender } from './sheet/render.ts';
import { checkPackMutants } from './sheet/mutants.ts';
import { checkAlpha } from './sheet/alpha.ts';
import { checkSheetLimits } from './sheet/limits.ts';
import { checkGallery } from './sheet/gallery.ts';
import { checkSheetSource } from './sheet/source.ts';
import { checkReaders } from './sheet/readers.ts';
import { ORIGIN, buildSheetFixture, readPackFixture } from './sheet/fixture.ts';

function runSheetSuite(): number {
  console.log('\n── render --sheet: deterministic sprite sheets, shared JSON Hash & manifest (issue #1560) ──');
  let bad = 0;
  const say = (name: string, ok: boolean, detail: string, why: string): void => {
    bad += reportCase(name, ok, detail, why);
  };
  const work = mkdtempSync(join(harnessTemp(), 'rigc-sheet-'));
  try {
    const stretchOut = join(work, 'squash-build');
    const stretchBuild = runCli([
      'build',
      '--rig',
      join(ROOT, 'gallery', 'squash', 'rig.json'),
      '--motion',
      join(ROOT, 'gallery', 'squash', 'motion.json'),
      '--out',
      stretchOut,
    ]);
    if (stretchBuild.status !== 0) {
      say(
        'SH01_RENDER_SHEET_EMITS_JSON_HASH_AND_MANIFEST_UNDER_POT_AND_FREE',
        false,
        `gallery/squash did not build (exit ${String(stretchBuild.status)}): ${stretchBuild.stderr.trim()}`,
        ORIGIN,
      );
      return bad;
    }

    const fixture = buildSheetFixture(work, stretchOut);
    checkSheetRender(say, fixture);

    const packs = readPackFixture(fixture.potRenderDir);

    checkPackMutants(say, fixture, packs);
    checkAlpha(say);
    checkSheetLimits(say, fixture);
    checkGallery(say, fixture);
    checkSheetSource(say, fixture, packs);
    checkReaders(say, fixture);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
  return bad;
}

export { runSheetSuite };
