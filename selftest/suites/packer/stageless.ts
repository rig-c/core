import { packInputsOf } from '../../support/atlas-fixture-probes.ts';
import { stageFieldsOf } from '../../support/skeleton-probes.ts';
import { probeDetail } from '../../support/report.ts';
import { validate } from '../../support/supplier-journal.ts';
import { optsForFixture } from '../../support/legacy-fixtures.ts';
import { buildRootIn } from '../../support/omission-builds.ts';
import { mkdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { TextureAtlas } from '@esotericsoftware/spine-core';
import { compile } from '../../../src/compile.ts';
import { DEFAULT_PADDING, packAtlas, pageFootprint } from '../../../src/atlas.ts';
import { readPlate } from '../../../tools/plate.ts';
import { stagelessOptionsFor, manifestBaseAndOverlay, gateLooseAndPacked } from '../../support/loose-packed-probes.ts';
import { gateStagelessSpecBackdrop } from '../currency.ts';
import type { PackerContext } from './context.ts';
import type { checkRenderer } from './renderer.ts';

export function checkStageless(
  { ARTICULATED, say }: PackerContext,
  { gatePacked }: ReturnType<typeof checkRenderer>,
): void {
  // --- PK67: `--pack` never reads the stage (issue #714) -------------------
  //
  // The packer's inputs are a region name, a path and a size per part, so the
  // stage is not reachable from it at all. Measured on the articulated fixture,
  // whose crop is its stage: the same rig with the absence stated packs to the
  // same atlas and the same page bytes, and the packed pair gates green with no
  // box in its header.
  {
    const root = buildRootIn(ARTICULATED.dir, 'rigc-pack-stageless-');
    const stagedResult = compile(optsForFixture(ARTICULATED));
    const stagelessOpts = stagelessOptionsFor(ARTICULATED, root, 'packed');
    const stagelessResult = compile(stagelessOpts);
    const stagedPack = packAtlas(packInputsOf(stagedResult.images), { padding: DEFAULT_PADDING });
    const stagelessPack = packAtlas(packInputsOf(stagelessResult.images), { padding: DEFAULT_PADDING });
    for (const page of stagelessPack.pages) page.plate.writePng(join(stagelessOpts.outDir, page.name));
    const stagedPagesDir = join(root, 'staged-pages');
    mkdirSync(stagedPagesDir, { recursive: true });
    for (const page of stagedPack.pages) page.plate.writePng(join(stagedPagesDir, page.name));
    // Under `spine`: the question is validity. The same pack under `rig-play`
    // is PK68's: A19 used to refuse its opaque base plate here, because its one
    // reading of "base plate" was the image covering the stage (issue #770).
    const packGate = gatePacked(stagelessOpts.outDir, stagelessPack.atlasText, stagelessResult, 'spine');
    const packProbes = [
      ...(stageFieldsOf(stagedResult.skeletonText).length === 4
        ? []
        : ['the fixture\'s own build declares no stage, so the pack is not compared against a staged one']),
      ...(stageFieldsOf(stagelessResult.skeletonText).length === 0
        ? []
        : [`the stageless pack's header carries [${stageFieldsOf(stagelessResult.skeletonText).join(', ')}]`]),
      ...(stagelessPack.atlasText === stagedPack.atlasText ? [] : ['the packed atlas moved with the stage']),
      ...(stagelessPack.pages.length === stagedPack.pages.length ? [] : ['the page count moved with the stage']),
      ...stagelessPack.pages
        .filter((page) => !readFileSync(join(stagelessOpts.outDir, page.name)).equals(readFileSync(join(stagedPagesDir, page.name))))
        .map((page) => `page "${page.name}" differs from the staged pack's`),
      ...packGate.failures.map((f) => `${f.assertion}: ${f.detail.slice(0, 120)}`),
    ];
    const packHeld = packProbes.length === 0;
    say(
      'PK67_A_STAGELESS_RIG_PACKS_TO_THE_SAME_PAGES_AND_GATES_GREEN_WITH_NO_BOX',
      packHeld,
      probeDetail(
        packHeld,
        packProbes,
        `${stagelessPack.pages.length} page(s) and ${stagelessPack.placements.length} placement(s), atlas and page bytes ` +
          `identical to the staged pack's; the packed pair gated ${packGate.passed.length} assertion(s) with 0 ` +
          'failures under spine, header carrying none of x/y/width/height',
        (count) => `${count} thing(s) the stageless pack did not do:`,
      ),
      'issue #714 asks what `--pack` does without a stage, and the answer is structural — the packer never sees ' +
        'one — so it is measured as bytes rather than restated as a property of its signature',
    );
  }

  // --- PK68–PK69: the base plate a stageless pack is allowed (issue #770) ----
  //
  // PK67 gates its stageless pack under `spine` because under `rig-play` A19
  // refused the pack's opaque base plate: the only reading of "base plate" it
  // had was an image at least the stage's size, and the rig states no stage. A
  // cut manifest names the plate itself, so that build has an answer with no
  // box; a rig spec has no way to name one, so its build has none — and says so.
  {
    const { base } = manifestBaseAndOverlay(ARTICULATED);
    const baseRegion = basename(base.image, '.png');
    const root = buildRootIn(ARTICULATED.dir, 'rigc-pack-baseplate-');
    const stageless = gateLooseAndPacked(stagelessOptionsFor(ARTICULATED, root, 'stageless'), 'rig-play');
    const stagedOut = join(root, 'staged');
    mkdirSync(stagedOut, { recursive: true });
    const staged = gateLooseAndPacked({ ...optsForFixture(ARTICULATED), outDir: stagedOut }, 'rig-play');
    // The exemption is only worth anything if the plate really is opaque where
    // it was packed and really shares its page: otherwise this passes on
    // transparency, or on the file-level read, and measures nothing.
    const packedAtlas = new TextureAtlas(stageless.packedAtlas);
    const region = packedAtlas.findRegion(baseRegion);
    let clear = -1;
    let neighbours = 0;
    if (region) {
      const plate = readPlate(join(stageless.packedDir, region.page.name));
      const { width, height } = pageFootprint(region);
      clear = 0;
      for (let y = region.y; y < region.y + height; y++) {
        for (let x = region.x; x < region.x + width; x++) if (plate.get(x, y)[3] < 255) clear++;
      }
      neighbours = packedAtlas.regions.filter((other) => other.page === region.page && other !== region).length;
    }
    const failuresOf = (label: string, report: ReturnType<typeof validate>): string[] =>
      report.failures.map((f) => `${label}: ${f.assertion}: ${f.detail.slice(0, 140)}`);
    const probes = [
      ...(region ? [] : [`the pack has no region "${baseRegion}"`]),
      ...(clear === 0 ? [] : [`the base plate's packed rectangle has ${clear} texel(s) below full alpha, so it is not the opaque plate this case is about`]),
      ...(neighbours > 0 ? [] : ['the base plate is alone on its page, so the shared-page scan never ran']),
      ...failuresOf('stageless packed', stageless.packed),
      ...failuresOf('stageless loose', stageless.loose),
      ...failuresOf('staged packed', staged.packed),
      ...failuresOf('staged loose', staged.loose),
      ...(stageless.packed.passed.includes('A19_OVERLAY_PNGS_HAVE_ALPHA') ? [] : ['A19 did not pass on the stageless pack']),
    ];
    const held = probes.length === 0;
    say(
      'PK68_A_STAGELESS_MANIFEST_RIGS_PACK_EXEMPTS_THE_BASE_PLATE_IT_NAMES',
      held,
      probeDetail(
        held,
        probes,
        `"${baseRegion}" is opaque in all of its packed rectangle and shares its page with ${neighbours} other ` +
          'region(s); the stageless pack passes A19 under rig-play, and so do its loose build and both staged builds',
        (count) => `${count} thing(s) the stageless pack's gate did not do:`,
      ),
      'the manifest names its base plate — the part whose window is the crop — so "no stage" is not "no base plate" ' +
        'for this build, and the loose and packed routes must not disagree about the same plate',
    );
  }
  {
    const backdrop = gateStagelessSpecBackdrop();
    const packed = backdrop.packed.failures.find((f) => f.assertion === 'A19_OVERLAY_PNGS_HAVE_ALPHA')?.detail ?? '';
    const looseVerdict = backdrop.loose.passed.includes('A19_OVERLAY_PNGS_HAVE_ALPHA') ? 'passes' : 'does not pass';
    const missing = [
      packed === '' ? 'the packed build was not refused by A19' : null,
      packed === '' || packed.startsWith(`part "${backdrop.part}" is opaque`) ? null : `the refusal is not about "${backdrop.part}"`,
      /names no base plate/.test(packed) ? null : 'what is missing here (the build names no base plate)',
      /"skeleton" stage/.test(packed) ? null : 'the first remedy (a "skeleton" stage the plate covers)',
      /cut manifest/.test(packed) && /whose window is the crop/.test(packed)
        ? null
        : 'the second remedy (a cut manifest, whose base plate is the part whose window is the crop)',
      /nothing here qualifies/.test(packed) ? 'DROP the old sentence, which named no door' : null,
    ].filter((m): m is string => m !== null);
    say(
      'PK69_A_STAGELESS_SPEC_RIGS_OPAQUE_BACKDROP_IS_REFUSED_WITH_THE_TWO_WAYS_TO_DECIDE_IT',
      missing.length === 0,
      missing.length === 0
        ? `${packed} (the loose build of the same rig ${looseVerdict})`
        : `missing: ${missing.join('; ')} — got: ${packed}`,
      'a rig spec cannot name a base plate, so on a stageless one nothing decides it; the refusal stands, and it ' +
        'has to say what would decide it rather than that nothing does',
    );
  }
}
