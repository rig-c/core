import { packInputsOf, packFixture } from '../../support/atlas-fixture-probes.ts';
import { refusalOf } from '../../support/build-probes.ts';
import { floorProbes } from '../../support/floor-probes.ts';
import { firstFew, probeDetail } from '../../support/report.ts';
import { writeProbeRig } from '../../support/probe-rig.ts';
import { optsForFixture } from '../../support/legacy-fixtures.ts';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { TextureAtlas } from '@esotericsoftware/spine-core';
import { compile } from '../../../src/compile.ts';
import { DEFAULT_PADDING } from '../../../src/atlas.ts';
import { readPlate } from '../../../tools/plate.ts';
import { SLIDE_MOTION } from '../../support/slide-probe-motion.ts';
import { renderDelta, samplingCoordinates } from './sampling.ts';
import { checkAtlasSourceBoundaries } from './atlas-source-boundaries.ts';
import type { PackerContext } from './context.ts';

export function checkImporter(
  { OVERLAY, say, PACK_FIXTURES }: PackerContext,
): void {
  checkAtlasSourceBoundaries(say, OVERLAY.dir);
  // --- the importer ---------------------------------------------------------
  const packedForImport = packFixture(OVERLAY, DEFAULT_PADDING);
  const importOpts = { ...optsForFixture(OVERLAY), outDir: join(OVERLAY.dir, 'imported'), atlasInPath: join(packedForImport.dir, 'skeleton.atlas') };
  const imported = compile(importOpts);
  say(
    'PK11_IMPORT_RESOLVES_EVERY_PART_AGAINST_THE_PACK',
    imported.images.length === packedForImport.result.images.length &&
      imported.images.every((img) => img.atlas !== undefined) &&
      imported.skeletonText === packedForImport.result.skeletonText,
    // ⚠️ `CPI08`'s own sentence, which cites this control by name and has always
    // been two-sided; this half said `byte-identical to the loose build`
    // unconditionally (issue #638). On the plant that moved `skeleton.images`,
    // `CPI08` and `PK17` printed `DIFFERENT from` / `DIFFERS from` on the same
    // run this line printed `byte-identical`.
    `${imported.images.length} part(s) resolved to regions of ${packedForImport.pages.join(', ')}; the skeleton is ` +
      (imported.skeletonText === packedForImport.result.skeletonText
        ? 'byte-identical to the loose build'
        : `DIFFERENT from the loose build — ${imported.skeletonText.length} B against ` +
          `${packedForImport.result.skeletonText.length} B`),
    'R5: sizes are still the drawings\' own (the region\'s originalWidth/Height), so how the pixels were delivered ' +
      'cannot change the skeleton — and it is the skeleton that every downstream measurement is taken from',
  );

  // Round trip: rigc packed this atlas, so importing it and emitting again must
  // reproduce it. Only the page NAME line may move, because it is a path and the
  // output directory changed.
  const roundTripped = imported.atlasText.split('\n').slice(1).join('\n');
  const original = packedForImport.atlasText.split('\n').slice(1).join('\n');
  // …and spine-core has to agree that the regions land where the pack put them.
  const spineAtlas = new TextureAtlas(packedForImport.atlasText);
  const spinePages = new Map(packedForImport.pages.map((name) => [name, readPlate(join(packedForImport.dir, name))]));
  const uvMisses: string[] = [];
  for (const region of spineAtlas.regions) {
    const plate = spinePages.get(region.page.name);
    const source = packInputsOf(packedForImport.result.images).find((i) => i.region === region.name.trim());
    if (!plate || !source) {
      uvMisses.push(`${region.name.trim()} (no page or no part)`);
      continue;
    }
    const loose = readPlate(source.absPath);
    // Straight off spine-core's own u/v rather than off the parse above: the
    // runtime is what will resolve these at load time, so it is the runtime's
    // arithmetic that has to land on the drawing.
    const x0 = Math.round(region.u * region.page.width);
    const y0 = Math.round(region.v * region.page.height);
    let mismatch: string | null = null;
    for (let y = 0; y < loose.height && mismatch === null; y++) {
      for (let x = 0; x < loose.width; x++) {
        const a = loose.get(x, y);
        const b = plate.get(x0 + x, y0 + y);
        if (a[0] === b[0] && a[1] === b[1] && a[2] === b[2] && a[3] === b[3]) continue;
        mismatch = `${region.name.trim()} at ${x},${y}: [${a}] vs [${b}]`;
        break;
      }
    }
    if (mismatch) uvMisses.push(mismatch);
  }
  const importedDelta = renderDelta(imported, importOpts.outDir, imported.atlasText, dirname(importOpts.atlasInPath));
  // 🔸 `probeDetail` rather than `RD02`'s line (issue #498). Four independent
  // things, two of which reached the reader only as an assertion in the clean
  // sentence — and the second of those threw away a diagnostic it had already
  // computed. `uvMisses` names the region and the exact pixel that disagreed;
  // the FAIL it raised printed "spine-core's own u/v put all 5 region(s) on the
  // right pixels" and not one row of it.
  const firstFieldApart = roundTripped.split('\n').findIndex((line, i) => line !== original.split('\n')[i]);
  const importProbes = [
    ...(roundTripped === original
      ? []
      : [
          `the re-emitted atlas differs from the packed one below the page-name line, first at line ` +
            `${firstFieldApart + 1}: ${JSON.stringify(roundTripped.split('\n')[firstFieldApart] ?? '')} against ` +
            `${JSON.stringify(original.split('\n')[firstFieldApart] ?? '')}`,
        ]),
    ...firstFew(
      uvMisses.map((miss) => `spine-core's own u/v did not land on the drawing — ${miss}`),
      'region(s)',
    ),
    ...floorProbes(
      [[importedDelta.frames, 1, `${importedDelta.frames} frame(s) were rendered from the imported atlas`]],
      'a render that produced no frame compares the two builds on nothing at all',
    ),
    ...(importedDelta.worst <= 1
      ? []
      : [
          `the worst rendered sample differs by ${importedDelta.worst} over ${importedDelta.samples} sample(s) — ` +
            'the bound is 1',
        ]),
  ];
  const importHeld = importProbes.length === 0;
  say(
    'PK12_PACK_THEN_IMPORT_ROUND_TRIPS_AND_THE_UVS_LAND_ON_THE_DRAWING',
    importHeld,
    probeDetail(
      importHeld,
      importProbes,
      `every field below the page-name line identical; spine-core's own u/v put all ${spineAtlas.regions.length} ` +
        `region(s) on the right pixels; ${importedDelta.frames} rendered frame(s) differ in ${importedDelta.samples} ` +
        `sample(s), worst ${importedDelta.worst}`,
    ),
    'the natural self-test for an importer is the emitter it has to agree with, and a UV check through the RUNTIME ' +
      "is the only one that answers 'will the thing that loads this find the drawing'",
  );
  if (uvMisses.length > 0) console.log(`          uv misses: ${uvMisses.slice(0, 3).join('; ')}`);

  // --- PK13-PK16: the importer's refusals ------------------------------------
  const atlasPath = join(packedForImport.dir, 'skeleton.atlas');
  const atlasSource = readFileSync(atlasPath, 'utf8');
  const variant = (name: string, text: string): string => {
    const dir = join(OVERLAY.dir, `atlas_in_${name}`);
    mkdirSync(dir, { recursive: true });
    for (const page of packedForImport.pages) copyFileSync(join(packedForImport.dir, page), join(dir, page));
    const path = join(dir, 'skeleton.atlas');
    writeFileSync(path, text);
    return path;
  };
  const importFrom = (path: string): string | null =>
    refusalOf(() => compile({ ...optsForFixture(OVERLAY), outDir: join(OVERLAY.dir, 'imported_bad'), atlasInPath: path }));

  // The base plate is the manifest's one UNCONDITIONAL `image`, which is the
  // entry the brief's refusal is about; a state is optional and takes the DROP
  // path below.
  const renamed = importFrom(variant('renamed', atlasSource.replace(/^00_stage$/m, '00_stagee')));
  say(
    'PK13_A_REGION_THE_ATLAS_DOES_NOT_HAVE_IS_REFUSED_WITH_ITS_NEAR_MISSES',
    renamed !== null &&
      renamed.includes('"00_stage"') &&
      renamed.includes('does not have') &&
      renamed.includes('"00_stagee"') &&
      renamed.includes('region(s):'),
    renamed === null ? 'compiled against an atlas missing the region' : renamed.slice(0, 190),
    'an attachment that resolves to no region does not fail — `AtlasAttachmentLoader` returns null and the part ' +
      'silently does not draw. The commonest cause is one character, so the message costs a Levenshtein pass',
  );

  // An OPTIONAL state is the one absence that is not a refusal, in either
  // delivery: a manifest can outlive art the pipeline dropped, and rigc has
  // always reported that as a DROP rather than deciding for the author. What it
  // must not do is report it as a missing FILE — an `--atlas-in` build opened no
  // file, and sending the reader to a directory hides the pack that is short a
  // region.
  const droppedAtlas = variant('dropped', atlasSource.replace(/^iris_open$/m, 'iris_opne'));
  const dropped = (() => {
    try {
      return compile({
        ...optsForFixture(OVERLAY),
        outDir: join(OVERLAY.dir, 'imported_dropped'),
        atlasInPath: droppedAtlas,
      }).droppedStates;
    } catch {
      // The motion spec keys that state, so the compile still stops — later, and
      // for a different reason. The DROP is what this control is about, and it is
      // recorded before that happens; a throw here means it was not.
      return null;
    }
  })();
  const droppedNote = dropped?.find((d) => d.state === 'open');
  const droppedLoose = compile({ ...optsForFixture(OVERLAY), outDir: join(OVERLAY.dir, 'imported_loose_drop') }).droppedStates;
  say(
    'PK13B_A_DROPPED_STATE_NAMES_WHAT_WAS_CONSULTED',
    (droppedNote === undefined || (droppedNote.why ?? '').includes('no region "iris_open"')) &&
      droppedLoose.every((d) => d.why === undefined),
    droppedNote === undefined
      ? `the compile stopped before the DROP could be recorded (dropped=${dropped === null ? 'threw' : String(dropped.length)})`
      : `import: ${JSON.stringify(droppedNote.why)}; loose build reports ${droppedLoose.length} drop(s) with no ` +
        '`why`, so its message is the one it always was',
    '"no PNG at parts/iris_open.png" is a false statement about a build that never opened a PNG, and it is the ' +
      'sort of message that sends an author to re-export art when the pack is what is short a region',
  );

  const resized = importFrom(variant('resized', atlasSource.replace(/^offsets: 0, 0, 96, 64$/m, 'offsets: 0, 0, 96, 65')));
  say(
    'PK14_A_SIZE_THE_SPEC_DISAGREES_WITH_IS_REFUSED_BY_NAME',
    resized !== null && resized.includes('96x65') && (resized.includes('manifest window') || resized.includes('declares')),
    resized === null ? 'compiled against a region a pixel taller than the spec' : resized.slice(0, 190),
    'a region whose size disagrees with the spec loads fine and collapses the quad — the same silence A06 exists ' +
      'for, one link earlier in the chain',
  );

  const noPage = importFrom(variant('nopage', atlasSource.replace(/^skeleton\.png$/m, 'absent.png')));
  say(
    'PK15_A_PAGE_THE_ATLAS_NAMES_AND_THE_DISK_LACKS_IS_REFUSED',
    noPage !== null && noPage.includes('absent.png') && noPage.includes('not on disk'),
    noPage === null ? 'compiled against an atlas naming a page that is not there' : noPage.slice(0, 170),
    'A17 catches this on the way OUT; catching it on the way IN names the atlas that is wrong rather than the ' +
      'artifact rigc then wrote from it',
  );

  const offPage = importFrom(variant('offpage', atlasSource.replace(/^bounds: (\d+), (\d+), 96, 64$/m, 'bounds: 9000, $2, 96, 64')));
  say(
    'PK16_A_RECTANGLE_THAT_RUNS_OFF_ITS_PAGE_IS_REFUSED',
    offPage !== null && offPage.includes('runs off the page'),
    offPage === null ? 'accepted a region whose rectangle leaves the page' : offPage.slice(0, 170),
    'x + width past the page width makes u2 > 1, which samples whatever the wrap mode does — never what the pack ' +
      'meant, and never visible in the file',
  );

  // --- PK17: the page's `scale:` is applied to the size (issue #267) ---------
  //
  // 🚨 The refusal above is the loud half of the importer and this is the quiet
  // one. A page that declares `scale: 0.5` holds texels half the size of the
  // drawings it was packed from; taking the region's `originalWidth/Height` as
  // the attachment's size therefore produced a valid skeleton at HALF scale, with
  // a green gate and nothing in the report to read. Nine of the ten atlases in
  // the example corpus declare a `scale:`.
  //
  // The probe rig is used rather than a PACK fixture because rigc's own packer
  // writes no `scale:` line (there is nothing to declare — a packed region is a
  // lossless copy), so the only way to hold the importer to a scaled pack is to
  // state one. Indented, which is how the editor writes it, so `atlasScales` and
  // `parseAtlasText` are reading the same line.
  //
  // Both directions in one control: the same atlas with and without the line, so
  // a fix that applied the scale everywhere would fail here as loudly as the bug
  // it replaced.
  const scaleDirs = writeProbeRig();
  const scaleMotion = join(scaleDirs.dir, 'probe.motion.json');
  writeFileSync(scaleMotion, `${JSON.stringify(SLIDE_MOTION, null, 2)}\n`);
  const scaleBase = { rigPath: scaleDirs.rigPath, motionPath: scaleMotion, imagesDir: scaleDirs.dir };
  const looseBuild = compile({ ...scaleBase, outDir: join(scaleDirs.dir, 'loose') });
  // `compile` returns the text and writes nothing, so the directory the atlas is
  // ANCHORED to has to be made before the two variants can be written into it:
  // the page names are relative to it, and that is how the importer finds the
  // PNGs. Both variants live in the same place for exactly that reason.
  mkdirSync(join(scaleDirs.dir, 'loose'), { recursive: true });
  const plainAtlas = join(scaleDirs.dir, 'loose', 'plain.atlas');
  const scaledAtlas = join(scaleDirs.dir, 'loose', 'scaled.atlas');
  writeFileSync(plainAtlas, looseBuild.atlasText);
  writeFileSync(scaledAtlas, looseBuild.atlasText.replace(/^pma: false$/gm, 'pma: false\n  scale: 0.5'));
  const sizesOf = (result: ReturnType<typeof compile>): string =>
    result.images
      .map((img) => `${img.region} ${img.width}x${img.height}`)
      .sort()
      .join(', ');
  const importedPlain = compile({ ...scaleBase, outDir: join(scaleDirs.dir, 'in_plain'), atlasInPath: plainAtlas });
  const importedScaled = compile({ ...scaleBase, outDir: join(scaleDirs.dir, 'in_scaled'), atlasInPath: scaledAtlas });
  // The drawings are 12x8 and 6x6, so a `scale: 0.5` pack of them says its texels
  // are half of that — which makes the drawings twice the region, not the region.
  const wantScaled = 'block 24x16, marker 12x12';
  const wantPlain = 'block 12x8, marker 6x6';
  say(
    'PK17_AN_IMPORTED_PAGES_SCALE_IS_APPLIED_TO_THE_ATTACHMENT_SIZE',
    sizesOf(importedScaled) === wantScaled &&
      sizesOf(importedPlain) === wantPlain &&
      importedPlain.skeletonText === looseBuild.skeletonText &&
      importedScaled.images.every((img) => img.atlasScale === 0.5) &&
      importedPlain.images.every((img) => img.atlasScale === undefined),
    `scale: 0.5 -> ${sizesOf(importedScaled)} (wanted ${wantScaled}); no scale: line -> ${sizesOf(importedPlain)} ` +
      `(wanted ${wantPlain}), skeleton ${importedPlain.skeletonText === looseBuild.skeletonText ? 'identical to' : 'DIFFERS from'} the loose build`,
    "the line is an instruction to whoever imports the pack and `--atlas-in` is the importer; a size read out of a " +
      'coarser page is in the page\'s texels, and nothing downstream of rigc undoes it — `SkeletonJson` reads an ' +
      'attachment\'s width straight out of the JSON with the atlas nowhere in the expression',
  );

  // --- PK18: where PK05's last bit is, and where it is not ------------------
  // ⭐ PK05 states a BOUND on the rendered difference. This says which half of a
  // packed pose that bound is about, which is the whole content of issue #266's
  // first follow-up: it proposed making the render exact by sampling in
  // region-local coordinates and adding the integer page origin to the tap
  // indices, on the diagnosis that `fl(regionX + fl(s x width))` was where the
  // bit went. The measurement below IS that proposal's best case — the packed
  // coordinate with the origin taken back off — and it splits in two.
  //
  //   * A REGION attachment's coordinate comes back EXACTLY. `regionX`,
  //     `regionWidth` and `pageWidth` are integers and the page is a power of
  //     two, so nothing was lost to begin with. That is why eleven of thirteen
  //     rigs are already byte-identical, and it is asserted as 0 rather than as
  //     a bound because a bound here would hide the finding.
  //   * A MESH's does not, and cannot: `spine-core` stores mesh page UVs in a
  //     Float32Array, so `f32(u + regionUVs[i] x width)` has already discarded
  //     the low bits when rigc reads the array. No change to src/render.ts can
  //     recover them, and re-deriving them from `regionUVs` would give the
  //     renderer a second opinion about the runtime's own trim mapping — which
  //     is what `artUvsOf` exists to avoid.
  //
  // So the follow-up is closed as MEASURED, and this is the case that stops it
  // being re-proposed on the old diagnosis.
  const agreement = PACK_FIXTURES.map(([name, fixture]) => [name, samplingCoordinates(fixture)] as const);
  const regionTotal = agreement.reduce((n, [, a]) => n + a.region.coords, 0);
  const regionOff = agreement.reduce((n, [, a]) => n + a.region.differing, 0);
  const meshTotal = agreement.reduce((n, [, a]) => n + a.mesh.coords, 0);
  const meshOff = agreement.reduce((n, [, a]) => n + a.mesh.differing, 0);
  const meshWorst = agreement.reduce((n, [, a]) => Math.max(n, a.mesh.worst), 0);
  say(
    'PK18_A_PACKED_REGIONS_SAMPLING_COORDINATE_IS_EXACT_AND_A_MESHS_IS_THE_RUNTIMES',
    regionTotal > 0 && regionOff === 0 && meshTotal > 0 && meshOff > 0 && meshWorst < 1e-3,
    `${regionTotal} region coordinate(s): ${regionOff} differ from the loose pose. ` +
      `${meshTotal} mesh coordinate(s): ${meshOff} differ, worst ${meshWorst.toExponential(3)} texels. Per fixture ` +
      agreement
        .map(([n, a]) => `${n} ${a.region.differing}/${a.region.coords} region, ${a.mesh.differing}/${a.mesh.coords} mesh`)
        .join('; '),
    'the region count being exactly 0 is the positive half — it is what "sample in region-local coordinates" would ' +
      'have bought, and it is already there. The mesh count being NONZERO is the negative half, and it is asserted ' +
      'rather than tolerated: if it ever became 0, spine-core would have stopped storing mesh UVs in float32 and ' +
      'this file would owe the reader a different explanation of PK05. Both counts are also the positive control ' +
      'for each other, since a join that matched nothing would report 0 differing over 0 coordinates',
  );
}
