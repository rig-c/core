import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { buildBytes, bytesApart } from '../../support/build-byte-probes.ts';
import { probeDetail } from '../../support/report.ts';
import { EVAL_ARGV_SLOT } from '../../support/unit-eval-source.ts';
import { MODEL_DOCUMENT_FILE } from '../../../src/model.ts';
import { bareBuildCopy, gateReports, relaidTurnedTrimmed, repackPlantProgram, type RepackContext } from './fixtures.ts';

export function checkLossless({ work, repack, nodIn, say }: RepackContext, nodRegions: string[]): void {
  // --- RPK07: the lossless check itself, seen failing before anything is written ---
  {
    const out = join(work, 'planted-out');
    const plant = '(dir, first) => { const p = readPlate(join(dir, first)); let i = 0; while (p.data[i + 3] === 0) i += 4; p.data[i] ^= 1; p.writePng(join(dir, first)); }';
    const run = repack('planted', ['-e', repackPlantProgram(plant), EVAL_ARGV_SLOT, 'repack', nodIn, '--out', out]);
    const firstPart = [...nodRegions].sort()[0];
    const probes: string[] = [];
    if (run.status !== 1) probes.push(`exit ${run.status}, not 1: ${run.stderr.trim().slice(-300)}`);
    if (!run.stderr.includes('the repack lost something')) probes.push('the refusal does not say the repack lost something');
    if (!new RegExp(`region "${firstPart}": texel \\d+,\\d+ is [\\d,]+ off the input's pages and [\\d,]+ off the repacked ones`).test(run.stderr)) probes.push(`check (a) did not name region "${firstPart}" and the texel apart: ${JSON.stringify(run.stderr.trim().slice(0, 400))}`);
    if (gateReports(run.stdout).green !== 2) probes.push('the gate was not green on the planted build, so this did not isolate check (a)');
    if (existsSync(out)) probes.push(`--out ${out} exists after the refusal`);
    const held = probes.length === 0;
    say(
      'RPK07_ONE_TEXEL_ALTERED_IN_A_LIFTED_PART_BEFORE_THE_PACK_IS_REFUSED_BY_CHECK_A_WITH_NOTHING_WRITTEN',
      held,
      probeDetail(held, probes, `one colour bit of the first opaque texel of "${firstPart}" flipped between the lift and the build: both gate reports green, check (a) names the region and the texel apart with both values, exit 1, --out never made`),
      'issue #1169: the gate cannot see a part that changed — it is valid art — so a repack that is written on the gate alone would carry the change; this is the check the command adds over the gate',
    );
  }

  // --- RPK08: check (b), a skeleton the rebuild does not write byte for byte ---
  {
    const input = bareBuildCopy(nodIn, join(work, 'no-images'));
    const skeletonPath = join(input, 'skeleton.json');
    const text = readFileSync(skeletonPath, 'utf8');
    const stripped = text.replace(/,\n\s*"images": "[^"]*"/, '');
    writeFileSync(skeletonPath, stripped);
    const out = join(work, 'no-images-out');
    const run = repack('no-images', ['cli.ts', 'repack', input, '--out', out]);
    const probes: string[] = [];
    if (stripped === text) probes.push('the plant found no skeleton.images to drop');
    if (run.status !== 1) probes.push(`exit ${run.status}, not 1`);
    if (!/\(b\) skeleton\.json: \d+ place\(s\) differ from the input, which the pack does not own/.test(run.stderr) || !run.stderr.includes('skeleton.images: absent from the input')) probes.push(`check (b) did not name skeleton.images: ${JSON.stringify(run.stderr.trim().slice(0, 400))}`);
    if (existsSync(out)) probes.push(`--out ${out} exists after the refusal`);
    const held = probes.length === 0;
    say(
      'RPK08_A_SKELETON_THE_REBUILD_DOES_NOT_WRITE_BYTE_FOR_BYTE_IS_REFUSED_NAMING_THE_PATH',
      held,
      probeDetail(held, probes, 'nod\'s skeleton.json with skeleton.images taken out: the rebuild writes one (the lift directory, which is where its parts are), and check (b) names skeleton.images with both values, exit 1, nothing written'),
      'issue #1169: a repack is entitled to change nothing in the skeleton — attachments name regions and the atlas alone says where they sit — so any difference is something other than the pack, and is named rather than written',
    );
  }

  // --- RPK09: the shapes rigc never writes and the corpus does — turned and trimmed — accepted and exact ---
  {
    const input = join(work, 'relaid');
    const shape = relaidTurnedTrimmed(nodIn, input);
    const out = join(work, 'relaid-out');
    const run = repack('relaid', ['cli.ts', 'repack', input, '--out', out]);
    const probes: string[] = [];
    if (run.status !== 0) probes.push(`exit ${run.status}: ${run.stderr.trim().slice(-400)}`);
    else {
      if (!run.stdout.includes(`${shape.turned} turned on its page, ${shape.trimmed} trimmed of whitespace`)) probes.push(`the lift line does not read ${shape.turned} turned and ${shape.trimmed} trimmed`);
      if (!run.stdout.includes(`(a) regions: ${nodRegions.length} of ${nodRegions.length} pixel-identical`)) probes.push('check (a) did not hold every region');
      if (!readFileSync(join(out, 'skeleton.json')).equals(readFileSync(join(nodIn, 'skeleton.json')))) probes.push('skeleton.json is not the input\'s');
      const apart = bytesApart(buildBytes(nodIn), buildBytes(out)).filter((n) => n !== MODEL_DOCUMENT_FILE);
      if (apart.length > 0) probes.push(`repacked under the defaults, the turned and trimmed input does not come back as the build it was laid from: ${apart.join(', ')} differ`);
    }
    if (shape.trimmed === 0) probes.push('no region was trimmed, so the offsets case was not reached');
    const held = probes.length === 0;
    say(
      'RPK09_TURNED_AND_TRIMMED_REGIONS_ARE_LIFTED_EXACTLY_AND_COME_BACK_AS_THE_BUILD_THEY_WERE_LAID_FROM',
      held,
      probeDetail(held, probes, `nod's ${shape.turned} region(s) laid on one page turned 90 and ${shape.trimmed} trimmed of their transparent border with offsets: accepted, every region pixel-identical, and the repack under the defaults is the original build's skeleton, atlas and page byte for byte`),
      'issue #1169: rotated and whitespace-stripped regions occur in the editor exports and never in a rigc pack; the lift reads them as the drawing the runtime draws (PKR02 holds that mapping to spine-core), so they are accepted rather than refused',
    );
  }

  // --- RPK10: the flags build --pack takes and no other, and an --out it will not write into ---
  {
    const probes: string[] = [];
    const usage = (label: string, argv: readonly string[], want: string, status: number): void => {
      const run = repack(label, ['cli.ts', 'repack', ...argv]);
      if (run.status !== status) probes.push(`${label}: exit ${run.status}, not ${status}`);
      if (!run.stderr.includes(want)) probes.push(`${label}: stderr does not say ${JSON.stringify(want)}: ${JSON.stringify(run.stderr.trim().slice(0, 200))}`);
      if (run.made !== null) probes.push(`${label}: made a work directory`);
    };
    usage('rig', [nodIn, '--out', join(work, 'x'), '--rig', 'r.json'], 'repack takes no --rig: repack reads the rig back out of the skeleton', 2);
    usage('atlas-in', [nodIn, '--out', join(work, 'x'), '--atlas-in', 'a.atlas'], 'repack takes no --atlas-in', 2);
    usage('bogus', [nodIn, '--out', join(work, 'x'), '--bogus', '1'], 'repack takes no --bogus; it takes --out, --atlas', 2);
    usage('edges', [nodIn, '--out', join(work, 'x'), '--page-edges', 'round'], '--page-edges "round"; known values: pot, free', 2);
    usage('no-out', [nodIn], 'repack needs --out <dir>', 2);
    usage('not-empty', [nodIn, '--out', nodIn], 'is not empty', 2);
    const held = probes.length === 0;
    say(
      'RPK10_REPACK_TAKES_THE_PACKING_FLAGS_AND_REFUSES_EVERY_OTHER_AND_A_NON_EMPTY_OUT_BY_NAME',
      held,
      probeDetail(held, probes, '--rig and --atlas-in refused with the reason repack does not take them, an unknown flag refused listing the flags it takes, a misspelled --page-edges refused by readPageEdges, no --out and --out the input directory (not empty) refused — each exit 2, no work directory made'),
      'issue #1169: the packing flags are build --pack\'s and nothing else; a flag that is silently ignored, and an --out holding an earlier pack\'s page, are both answers nobody asked for',
    );
  }

  // --- RPK11: the second entry writes the same build ---
  {
    const out = join(work, 'core-same');
    const run = repack('core', ['cli_core.ts', 'repack', nodIn, '--out', out]);
    const probes: string[] = [];
    if (run.status !== 0) probes.push(`exit ${run.status}: ${run.stderr.trim().slice(-300)}`);
    else {
      const apart = bytesApart(buildBytes(join(work, 'nod-same')), buildBytes(out));
      if (apart.length > 0) probes.push(`cli_core.ts repack wrote ${apart.join(', ')} differently from cli.ts repack`);
      if (!run.stdout.includes('not run: A00_ROUNDTRIP_PARSE')) probes.push('the core gate\'s line naming what it did not run is missing');
    }
    const held = probes.length === 0;
    say(
      'RPK11_THE_ENTRY_THAT_LINKS_NO_SPINE_CORE_REPACKS_TO_THE_SAME_FILES_THROUGH_ITS_OWN_GATE',
      held,
      probeDetail(held, probes, 'cli_core.ts repack of the same input wrote the four files cli.ts repack wrote, byte for byte, through build\'s gate on that entry (A00 named as not run)'),
      'issue #1169: build --pack is on both entries, so repack is too; the install runs cli_core.ts wherever spine-core is not installed beside the package',
    );
  }
}
