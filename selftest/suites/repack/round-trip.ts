import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildBytes, bytesApart } from '../../support/build-byte-probes.ts';
import { probeDetail } from '../../support/report.ts';
import { parseAtlasText, DEFAULT_PADDING } from '../../../src/atlas.ts';
import { RUN_STAMP_FILE } from '../../../src/cli/run_stamp.ts';
import { MODEL_DOCUMENT_FILE, spineFileSha256 } from '../../../src/model.ts';
import { liftAtlas as repackLift, atlasRefusals as repackAtlasRefusals, regionDifferences as repackRegionDifferences, polygonOwnedTexels } from '../../../src/repack.ts';
import { Plate } from '../../../tools/plate.ts';
import { gateReports, type RepackContext } from './fixtures.ts';

export function checkRoundTrip({ work, build, nodIn, flexIn, say, repack }: RepackContext, nodRegions: string[]): void {
  {
    const twin = join(work, 'stamp-comparison');
    const builtTwin = build('nod', twin);
    const differentStamps = builtTwin.status === 0 &&
      !readFileSync(join(nodIn, RUN_STAMP_FILE)).equals(readFileSync(join(twin, RUN_STAMP_FILE)));
    const expected = buildBytes(nodIn);
    const equal = builtTwin.status === 0 && bytesApart(expected, buildBytes(twin)).length === 0;
    const caught: string[] = [];
    for (const [name, bytes] of expected) {
      writeFileSync(join(twin, name), Buffer.concat([bytes, Buffer.from('planted difference')]));
      if (JSON.stringify(bytesApart(expected, buildBytes(twin))) === JSON.stringify([name])) caught.push(name);
      writeFileSync(join(twin, name), bytes);
    }
    say('RPK25_ONLY_THE_STAMP_IS_EXCLUDED_FROM_BUILD_BYTE_COMPARISONS', differentStamps && equal && expected.size > 0 && caught.length === expected.size,
      `two builds have different stamps=${differentStamps}, deterministic files compare equal=${equal}; ${caught.length}/${expected.size} other-file mutations refused by name`,
      'the clock receipt is outside determinism, and every other emitted byte remains inside it');
  }

  // --- RPK01: the round trip under the input's own settings -------------------
  {
    const out = join(work, 'nod-same');
    const run = repack('same', ['cli.ts', 'repack', nodIn, '--out', out]);
    const probes: string[] = [];
    if (run.status !== 0) probes.push(`exit ${run.status}: ${run.stderr.trim().slice(-400)}`);
    else {
      // The model document is the rebuild's own record — of a rig read back out of the skeleton — and is held to name this skeleton, not to be the input's bytes.
      const apart = bytesApart(buildBytes(nodIn), buildBytes(out)).filter((n) => n !== MODEL_DOCUMENT_FILE);
      if (apart.length > 0) probes.push(`the repacked build differs from the input in ${apart.join(', ')}`);
      const doc = JSON.parse(readFileSync(join(out, MODEL_DOCUMENT_FILE), 'utf8')) as { spine?: { sha256?: string } };
      if (doc.spine?.sha256 !== spineFileSha256(readFileSync(join(out, 'skeleton.json'), 'utf8'))) probes.push(`${MODEL_DOCUMENT_FILE} does not name the skeleton.json written beside it`);
      const gates = gateReports(run.stdout);
      if (gates.all !== 2 || gates.green !== 2) probes.push(`${gates.green} of ${gates.all} gate report(s) green, not 2 of 2 (the compile and the packed pair)`);
      for (const line of [`(a) regions: ${nodRegions.length} of ${nodRegions.length} pixel-identical`, '(b) skeleton.json: byte-identical', '(c) gate: green', 'byte-identical to the input\'s — these settings pack these regions as the input was packed']) {
        if (!run.stdout.includes(line)) probes.push(`stdout does not say ${JSON.stringify(line)}`);
      }
    }
    const held = probes.length === 0;
    say(
      'RPK01_A_REPACK_UNDER_THE_INPUTS_OWN_SETTINGS_GIVES_BACK_ITS_SKELETON_ATLAS_AND_PAGES_BYTE_FOR_BYTE',
      held,
      probeDetail(held, probes, `gallery/nod built --pack, repacked with the same settings: skeleton.json, skeleton.atlas and the page byte-identical to the input's (read back here, file by file), ${MODEL_DOCUMENT_FILE} the rebuild's own record naming that skeleton's digest, both gate reports green, and the three checks and the pages line printed`),
      'issue #1169: a consumer that keeps only the build output measured cut-by-bounds, ingest, build --pack lossless on 35 rigs by hand; the command is that route, and under the input\'s own settings it must give the input back',
    );
  }

  // --- RPK02: under free page edges and polygon packing, every region the page owns -----
  {
    const out = join(work, 'flex-free-polygon');
    const run = repack('free-polygon', ['cli.ts', 'repack', flexIn, '--out', out, '--page-edges', 'free', '--pack-shape', 'polygon']);
    const probes: string[] = [];
    let said = '';
    if (run.status !== 0) probes.push(`exit ${run.status}: ${run.stderr.trim().slice(-400)}`);
    else {
      const lift = (dir: string): Map<string, Plate> => repackLift(repackAtlasRefusals(parseAtlasText(readFileSync(join(dir, 'skeleton.atlas'), 'utf8')), dir).pages).parts;
      const before = lift(flexIn);
      const after = lift(out);
      const skeleton = readFileSync(join(out, 'skeleton.json'), 'utf8');
      const owned = repackRegionDifferences(before, after, polygonOwnedTexels(skeleton, before, DEFAULT_PADDING));
      const whole = repackRegionDifferences(before, after);
      if (owned.differences.length > 0) probes.push(...owned.differences);
      if (owned.byFootprint === 0) probes.push('no region was compared over a footprint, so this run never reached the polygon case');
      if (whole.differences.length === 0) probes.push('every region is identical over its whole rectangle too, so nothing here shows the footprint is what the comparison has to be held to');
      if (!readFileSync(join(flexIn, 'skeleton.json')).equals(Buffer.from(skeleton))) probes.push('skeleton.json is not the input\'s bytes');
      const gates = gateReports(run.stdout);
      if (gates.green !== 2 || gates.all !== 2) probes.push(`${gates.green} of ${gates.all} gate report(s) green`);
      said =
        `gallery/flex repacked --page-edges free --pack-shape polygon, lifted back here off both page sets: ${owned.identical} of ${before.size} regions identical over the texels the new page owns ` +
        `(${owned.byFootprint} only meshes draw, over their footprint), skeleton.json the input's bytes, both gate reports green — and ${whole.differences.length} region(s) NOT identical over the whole rectangle, ` +
        'the neighbour a polygon page places inside a mesh\'s rectangle by design, which is why the comparison is the footprint';
    }
    const held = probes.length === 0;
    say(
      'RPK02_A_REPACK_UNDER_FREE_POLYGON_KEEPS_EVERY_TEXEL_EACH_REGION_OWNS_AND_THE_SKELETON',
      held,
      probeDetail(held, probes, said),
      'issue #1169: under another pack the pages differ by design, so the guarantee is the regions and the skeleton; measured, a whole-rectangle comparison refuses every polygon repack of a rig whose meshes leave room in their rectangles',
    );
  }
}
