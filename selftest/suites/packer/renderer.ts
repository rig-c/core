import { ATLAS_EDIT_TWIN, packInputsOf, packFixture } from '../../support/atlas-fixture-probes.ts';
import { writeProbeRig } from '../../support/probe-rig.ts';
import { threadedModel, validate, type ModelTwin } from '../../support/supplier-journal.ts';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { compile } from '../../../src/compile.ts';
import { type CompileResult } from '../../../src/types.ts';
import { DEFAULT_PADDING, packAtlas, parseAtlasText } from '../../../src/atlas.ts';
import { readPngInfo } from '../../../src/png.ts';
import { type ValidateProfile } from '../../../src/validate.ts';
import { SLIDE_MOTION } from '../../support/slide-probe-motion.ts';
import { writeOpaqueProbeArt } from '../../support/packer-probe-art.ts';
import type { PackerContext } from './context.ts';

export function checkRenderer(
  { ARTICULATED, say }: PackerContext,
) {
  // --- PK19..PK22: a pack under the RENDERER's rulebook ---------------------
  // ⭐ Issue #266's second follow-up. `--pack --profile spine-html` was a named
  // CLI refusal because A06's coverage clause was "one part per page" flat, so
  // the one artifact shape that exercises shared-page sampling could never be
  // gated by the rules that own the renderer. The clause is now "one part per
  // page OR a tiling page" and these four cases are what that is worth: one
  // positive control, two ways a foreign tiling is refused, and the one that
  // keeps the relaxation from quietly hollowing out a neighbouring assertion.
  const gatePacked = (
    dir: string,
    atlasText: string,
    result: CompileResult,
    // The renderer's own rulebook is what PK19-PK22 are about, so it stays the
    // default; PK58 onwards name a profile because the clause they measure is
    // validity and has to hold under both (#694).
    profile: ValidateProfile = 'rig-play',
    // The atlas edit's model-side twin (issue #1025, cut 4c-1), declared by each call that breaks a moved assertion.
    twin?: ModelTwin,
  ): ReturnType<typeof validate> =>
    validate({
      skeletonText: result.skeletonText,
      atlasText,
      atlasDir: dir,
      declaredDurations: result.declaredDurations,
      modelText: threadedModel(result, result.atlasText),
      rig: result.rig,
      profile,
    }, twin);
  /** Rewrite one region's `bounds:` line, structurally — no measured literal. */
  const withBounds = (atlasText: string, region: string, x: number, y: number, w: number, h: number): string => {
    const lines = atlasText.split('\n');
    const at = lines.findIndex((line) => line.trim() === region);
    const bounds = lines.findIndex((line, i) => i > at && line.trim().startsWith('bounds:'));
    lines[bounds] = `bounds: ${x}, ${y}, ${w}, ${h}`;
    return lines.join('\n');
  };
  const htmlPack = packFixture(ARTICULATED, DEFAULT_PADDING);
  const htmlReport = gatePacked(htmlPack.dir, htmlPack.atlasText, htmlPack.result);
  const packedRegions = parseAtlasText(htmlPack.atlasText).pages[0].regions;
  say(
    'PK19_A_PACKED_ATLAS_GATES_GREEN_UNDER_THE_RENDERER_PROFILE',
    htmlReport.failures.length === 0 && packedRegions.length > 1 && htmlPack.pages.length >= 1,
    `${packedRegions.length} region(s) on ${htmlPack.pages.length} shared page(s): ${htmlReport.passed.length} ` +
      `assertion(s) ran, ${htmlReport.skipped.length} skipped, ${htmlReport.failures.length} failed` +
      (htmlReport.failures.length ? ` — ${htmlReport.failures.map((f) => f.assertion).join(', ')}` : ''),
    'the positive control for the relaxation, and the region count is what makes it one: a page with a single ' +
      'full-page region would pass under the OLD clause too and prove nothing about a pack',
  );
  const overlapped = withBounds(
    htmlPack.atlasText,
    packedRegions[1].name.trim(),
    packedRegions[0].x,
    packedRegions[0].y,
    packedRegions[1].width,
    packedRegions[1].height,
  );
  const overlapReport = gatePacked(htmlPack.dir, overlapped, htmlPack.result, 'rig-play', ATLAS_EDIT_TWIN);
  say(
    'PK20_TWO_REGIONS_OVER_THE_SAME_TEXELS_ARE_REFUSED_BY_NAME',
    overlapReport.failures.some(
      (f) =>
        f.assertion === 'A49_PACKED_FOOTPRINTS_DO_NOT_OVERLAP' &&
        f.detail.includes('overlap') &&
        f.detail.includes(packedRegions[0].name.trim()) &&
        f.detail.includes(packedRegions[1].name.trim()),
    ),
    `"${packedRegions[1].name.trim()}" moved onto "${packedRegions[0].name.trim()}"'s corner: ` +
      (overlapReport.failures.find((f) => f.assertion === 'A49_PACKED_FOOTPRINTS_DO_NOT_OVERLAP')?.detail.slice(0, 150) ??
        'A49 did not fire'),
    'a tiling page is the alternative the clause now accepts, so what "tiling" excludes has to be a named ' +
      'failure — two rectangles over the same texels load clean and draw one drawing inside another. Both names ' +
      'are required in the message because the repair needs the pair. Since issue #1099 the clause is A49\'s, ' +
      'and a rectangle\'s footprint is the rectangle, so this pair is refused there as it was by A06',
  );
  const runsOff = withBounds(
    htmlPack.atlasText,
    packedRegions[0].name.trim(),
    parseAtlasText(htmlPack.atlasText).pages[0].width - packedRegions[0].width + 1,
    packedRegions[0].y,
    packedRegions[0].width,
    packedRegions[0].height,
  );
  const offReport = gatePacked(htmlPack.dir, runsOff, htmlPack.result, 'rig-play', ATLAS_EDIT_TWIN);
  say(
    'PK21_A_REGION_THAT_RUNS_OFF_ITS_SHARED_PAGE_IS_REFUSED_BY_NAME',
    offReport.failures.some(
      (f) =>
        f.assertion === 'A06_ATLAS_PAGE_SIZE_MATCHES_PNG' &&
        f.detail.includes('runs off its page') &&
        f.detail.includes(packedRegions[0].name.trim()),
    ),
    `"${packedRegions[0].name.trim()}" pushed one texel past the page's right edge: ` +
      (offReport.failures.find((f) => f.assertion === 'A06_ATLAS_PAGE_SIZE_MATCHES_PNG')?.detail.slice(0, 150) ??
        'A06 did not fire'),
    'the other half of what the full-page clause used to guarantee for free. One texel past the edge is the ' +
      'smallest possible break, and it is derived from the page width rather than written down',
  );

  // PK22 is the case that keeps the relaxation honest, and it is not about A06.
  // A packed page's own FILE all but always declares transparency, because the
  // gutter is transparent — so A19's page-level question is answered by the
  // packing itself and would have become a pass that measures nothing the moment
  // packs became gateable here. The probe rig's two parts are rewritten fully
  // OPAQUE, so on a shared page A19 has to name each of them.
  const opaqueDirs = writeProbeRig();
  writeOpaqueProbeArt(opaqueDirs);
  writeFileSync(join(opaqueDirs.dir, 'probe.motion.json'), `${JSON.stringify(SLIDE_MOTION, null, 2)}\n`);
  const opaqueResult = compile({
    rigPath: opaqueDirs.rigPath,
    motionPath: join(opaqueDirs.dir, 'probe.motion.json'),
    outDir: opaqueDirs.outDir,
    imagesDir: opaqueDirs.dir,
  });
  const opaquePack = packAtlas(packInputsOf(opaqueResult.images), {});
  const opaqueDir = join(opaqueDirs.dir, 'packed');
  mkdirSync(opaqueDir, { recursive: true });
  for (const page of opaquePack.pages) page.plate.writePng(join(opaqueDir, page.name));
  const opaqueReport = gatePacked(opaqueDir, opaquePack.atlasText, opaqueResult, 'rig-play', ATLAS_EDIT_TWIN);
  const pageDeclaresAlpha = readPngInfo(join(opaqueDir, opaquePack.pages[0].name)).hasTransparency;
  const named = opaqueResult.images.map((img) => img.region);
  const alphaFailures = opaqueReport.failures.filter((f) => f.assertion === 'A19_OVERLAY_PNGS_HAVE_ALPHA');
  say(
    'PK22_AN_OPAQUE_PART_ON_A_SHARED_PAGE_IS_STILL_NAMED',
    pageDeclaresAlpha &&
      alphaFailures.length === named.length &&
      named.every((region) => alphaFailures.some((f) => f.detail.includes(`"${region}"`))),
    `the packed page itself ${pageDeclaresAlpha ? 'DOES' : 'does not'} declare transparency (the gutter), and A19 ` +
      `named ${alphaFailures.length} of ${named.length} opaque part(s)` +
      (alphaFailures.length ? `: ${alphaFailures.map((f) => f.detail.slice(0, 60)).join(' | ')}` : ''),
    'the vacuity control for the relaxation. The first clause is the red-first half stated as a fact rather than ' +
      'a mutant: the page-level question A19 used to ask is answered "yes" by the packing, so had it kept asking ' +
      'it, this case would report a green gate over two solid rectangles. Counting the failures against the part ' +
      'count is what stops one name standing in for both',
  );

  return { withBounds, gatePacked, htmlPack, packedRegions, overlapped };
}
