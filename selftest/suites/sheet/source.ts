import { probeDetail } from '../../support/report.ts';
import { MODEL_DOCUMENT_FILE, spineFileSha256 } from '../../../src/model.ts';
import { sheetPackFaults } from '../../../src/sheet.ts';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ORIGIN, type SheetFixture, type PackFixture } from './fixture.ts';

export function checkSheetSource(say: (name: string, ok: boolean, detail: string, why: string) => void, fixture: SheetFixture, packs: PackFixture): void {
  const { stretchOut, stretchUntrimmed } = fixture;
  const { basePack, clonePack } = packs;

  // --- SH21: manifest.source records relative filenames and sha256 digests --
  {
    const probes: string[] = [];
    const wantSkelSha = spineFileSha256(readFileSync(join(stretchOut, 'skeleton.json')));
    const wantModelSha = spineFileSha256(readFileSync(join(stretchOut, MODEL_DOCUMENT_FILE)));
    const src = basePack.manifest.source;
    if (src?.skeleton?.file !== 'skeleton.json' || src.skeleton.sha256 !== wantSkelSha) {
      probes.push(`manifest.source.skeleton is ${JSON.stringify(src?.skeleton ?? null)}, expected {"file":"skeleton.json","sha256":${JSON.stringify(wantSkelSha)}}`);
    }
    if (src?.model?.file !== MODEL_DOCUMENT_FILE || src.model.sha256 !== wantModelSha) {
      probes.push(`manifest.source.model is ${JSON.stringify(src?.model ?? null)}, expected {"file":${JSON.stringify(MODEL_DOCUMENT_FILE)},"sha256":${JSON.stringify(wantModelSha)}}`);
    }

    // Plant a path in source.skeleton.file and a bad digest in source.model.sha256
    const mPath = clonePack();
    mPath.manifest.source.skeleton.file = 'sub/skeleton.json';
    const pathFaults = sheetPackFaults(mPath.pages, mPath.manifest, stretchUntrimmed).filter((f) =>
      f.includes('manifest.source.skeleton'),
    );
    if (pathFaults.length === 0) probes.push('planted path in manifest.source.skeleton.file went uncaught');

    const mBadSha = clonePack();
    if (mBadSha.manifest.source.model !== null) {
      mBadSha.manifest.source.model.sha256 = 'not-a-sha256';
    }
    const shaFaults = sheetPackFaults(mBadSha.pages, mBadSha.manifest, stretchUntrimmed).filter((f) =>
      f.includes('manifest.source.model'),
    );
    if (shaFaults.length === 0) probes.push('planted bad sha256 in manifest.source.model.sha256 went uncaught');

    const ok = probes.length === 0;
    say(
      'SH21_MANIFEST_SOURCE_RECORDS_RELATIVE_SKELETON_AND_MODEL_SHA256_AND_REFUSES_PATH_OR_BAD_DIGEST',
      ok,
      probeDetail(
        ok,
        probes,
        `manifest.source records relative filenames ("skeleton.json" sha256 ${wantSkelSha.slice(0, 12)}…, "${MODEL_DOCUMENT_FILE}" sha256 ${wantModelSha.slice(0, 12)}…) and refuses planted path ("${pathFaults[0] ?? ''}") or bad digest ("${shaFaults[0] ?? ''}")`,
      ),
      ORIGIN,
    );
  }
}
