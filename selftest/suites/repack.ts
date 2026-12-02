import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  mkdirSync,
  readFileSync,
  copyFileSync,
  writeFileSync,
  mkdtempSync,
  rmSync,
  existsSync,
  cpSync,
  readdirSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { buildBytes, bytesApart } from '../support/build-byte-probes.ts';
import { harnessTemp } from '../support/harness-temp.ts';
import { reportCase, probeDetail } from '../support/report.ts';
import { ROOT } from '../support/root.ts';
import { runCli } from '../support/run-cli.ts';
import { tempCensus, tempGrowth } from '../support/temp-observation.ts';
import { EVAL_ARGV_SLOT } from '../support/unit-eval-source.ts';
import { parseAtlasText, extractRegion, DEFAULT_PADDING } from '../../src/atlas.ts';
import { RUN_STAMP_FILE } from '../../src/cli/run_stamp.ts';
import { underNoSkin, readModel } from '../../src/core/index.ts';
import { poseRawSetup, poseRawAnimation } from '../../src/core/raw.ts';
import { MODEL_DOCUMENT_FILE, spineFileSha256, pagesOfAtlas } from '../../src/model.ts';
import {
  liftAtlas as repackLift,
  atlasRefusals as repackAtlasRefusals,
  regionDifferences as repackRegionDifferences,
  polygonOwnedTexels,
  documentDisagreements as repackDocumentDisagreements,
  REPACK_WORK_PREFIX,
} from '../../src/repack.ts';
import { Plate, readPlate } from '../../tools/plate.ts';

/** One `rigc repack` (or any `bun <argv>`) in a child of its own, with a private `TMPDIR` under `parent`, as a caller runs it: both streams, and what it left in `tmpdir()`. */
function repackRun(parent: string, label: string, argv: readonly string[]): { status: number | null; stdout: string; stderr: string; left: string[]; made: string | null } {
  const tmp = join(parent, `tmp-${label}`);
  mkdirSync(tmp, { recursive: true });
  const before = tempCensus(tmp);
  const result = spawnSync(process.execPath, [...argv], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, env: { ...process.env, TMPDIR: tmp } });
  const made = /^rigc repack: work directory (.+)$/m.exec(result.stderr)?.[1] ?? null;
  return { status: result.status, stdout: result.stdout, stderr: result.stderr, left: tempGrowth(before, tempCensus(tmp)), made };
}

/** A build's three kinds of file a consumer keeps — `skeleton.json`, `skeleton.atlas` and the pages — copied without its model document. */
function bareBuildCopy(from: string, to: string): string {
  mkdirSync(to, { recursive: true });
  const atlas = readFileSync(join(from, 'skeleton.atlas'), 'utf8');
  for (const name of ['skeleton.json', 'skeleton.atlas', ...parseAtlasText(atlas).pages.map((p) => p.name)]) copyFileSync(join(from, name), join(to, name));
  return to;
}



/** How many gate reports a run printed with nothing failed, against how many it printed. */
function gateReports(stdout: string): { green: number; all: number } {
  const all = [...stdout.matchAll(/assertions: \d+ measured \((\d+) passed, (\d+) failed\)/g)];
  return { green: all.filter((m) => m[2] === '0').length, all: all.length };
}

/**
 * The input atlas of `from` re-laid as a foreign packer lays one: every region
 * trimmed of its transparent border (`offsets:`) and turned a quarter
 * (`rotate: 90`) on one page — what `extractRegion` reads back, written by its
 * inverse at 90 — beside a copy of the skeleton. The shapes the corpus has and
 * rigc's own packer never writes, on a rig whose skeleton rigc wrote. With
 * `trim` false every region keeps its whole drawing and is only turned.
 */
function relaidTurnedTrimmed(from: string, to: string, trim = true): { turned: number; trimmed: number } {
  mkdirSync(to, { recursive: true });
  const parsed = parseAtlasText(readFileSync(join(from, 'skeleton.atlas'), 'utf8'));
  const parts: Array<{ name: string; plate: Plate; x0: number; y0: number; w: number; h: number }> = [];
  for (const page of parsed.pages) {
    const plate = readPlate(join(from, page.name));
    for (const region of page.regions) {
      const part = extractRegion(plate, region);
      let x0 = part.width;
      let y0 = part.height;
      let x1 = -1;
      let y1 = -1;
      for (let y = 0; y < part.height; y++) {
        for (let x = 0; x < part.width; x++) {
          if (part.data[(y * part.width + x) * 4 + 3] === 0) continue;
          x0 = Math.min(x0, x);
          y0 = Math.min(y0, y);
          x1 = Math.max(x1, x);
          y1 = Math.max(y1, y);
        }
      }
      if (!trim || x1 < 0) [x0, y0, x1, y1] = [0, 0, part.width - 1, part.height - 1];
      parts.push({ name: region.name.trim(), plate: part, x0, y0, w: x1 - x0 + 1, h: y1 - y0 + 1 });
    }
  }
  const gap = 2;
  const width = parts.reduce((sum, p) => sum + p.h + gap, gap);
  const height = Math.max(...parts.map((p) => p.w)) + 2 * gap;
  const page = new Plate(width, height);
  const lines = ['relaid.png', `size: ${width}, ${height}`, 'filter: Linear, Linear', 'pma: false'];
  let at = gap;
  let trimmed = 0;
  for (const p of parts) {
    // Kept pixel (x, y) of the drawing's trimmed rectangle sits at (X + y, Y + w - 1 - x) on a page turned 90.
    for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) page.set(at + y, gap + p.w - 1 - x, p.plate.get(p.x0 + x, p.y0 + y));
    if (p.w !== p.plate.width || p.h !== p.plate.height) trimmed++;
    lines.push(p.name, `bounds: ${at}, ${gap}, ${p.w}, ${p.h}`, `offsets: ${p.x0}, ${p.plate.height - p.y0 - p.h}, ${p.plate.width}, ${p.plate.height}`, 'rotate: 90');
    at += p.h + gap;
  }
  page.writePng(join(to, 'relaid.png'));
  writeFileSync(join(to, 'skeleton.atlas'), `${lines.join('\n')}\n`);
  copyFileSync(join(from, 'skeleton.json'), join(to, 'skeleton.json'));
  return { turned: parts.length, trimmed };
}

/** The `-e` program the plants run: `rigc repack` through the second entry's own dispatch, with a hook between the lift and the build. */
function repackPlantProgram(hook: string): string {
  return (
    "import { runCli } from './src/cli/shared.ts';" +
    "import { CORE_COMMAND_RUNS, CORE_ENTRY_RUNS, MODEL_AND_TEXT_GATE } from './src/cli/core_commands.ts';" +
    "import { cmdRepack } from './src/cli/repack.ts';" +
    "import { readdirSync, readFileSync, writeFileSync } from 'node:fs';" +
    "import { join } from 'node:path';" +
    "import { PNG_SIGNATURE, pngChunk, readPlate } from './tools/plate.ts';" +
    `const hook = ${hook};` +
    "runCli({ checkout: 'cli_core.ts', linksRuntime: false, runs: { ...CORE_COMMAND_RUNS, ...CORE_ENTRY_RUNS, repack: (a) => cmdRepack(a, MODEL_AND_TEXT_GATE, (dir) => hook(dir, readdirSync(dir).sort()[0])) } }, process.argv.slice(2));"
  );
}

function runRepackSuite(): number {
  console.log('\n── repack: a packed build repacked from its own output (issue #1169) ──');
  let bad = 0;
  const say = (name: string, ok: boolean, detail: string, why: string): void => {
    bad += reportCase(name, ok, detail, why);
  };
  const work = mkdtempSync(join(harnessTemp(), 'rigc-repack-suite-'));
  const runs: Array<{ label: string; left: string[] }> = [];
  const repack = (label: string, argv: readonly string[]): ReturnType<typeof repackRun> => {
    const run = repackRun(work, label, argv);
    runs.push({ label, left: run.left });
    return run;
  };
  const build = (rig: string, out: string): ReturnType<typeof runCli> =>
    runCli(['build', '--rig', join('gallery', rig, 'rig.json'), '--motion', join('gallery', rig, 'motion.json'), '--out', out, '--pack']);

  // The inputs: two gallery rigs built `--pack` under the defaults, as a consumer's build directory holds them.
  const nodIn = join(work, 'nod-in');
  const flexIn = join(work, 'flex-in');
  const builtNod = build('nod', nodIn);
  const builtFlex = build('flex', flexIn);
  if (builtNod.status !== 0 || builtFlex.status !== 0) {
    say('RPK01_A_REPACK_UNDER_THE_INPUTS_OWN_SETTINGS_GIVES_BACK_ITS_SKELETON_ATLAS_AND_PAGES_BYTE_FOR_BYTE', false, `the inputs did not build: nod exit ${builtNod.status}, flex exit ${builtFlex.status}: ${(builtNod.stderr + builtFlex.stderr).trim().slice(0, 300)}`, '');
    rmSync(work, { recursive: true, force: true });
    return bad;
  }
  const nodRegions = parseAtlasText(readFileSync(join(nodIn, 'skeleton.atlas'), 'utf8')).regions.map((r) => r.name.trim());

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

  // --- RPK03..RPK06: what cannot be lifted exactly, refused by name with nothing made ---
  const refusal = (label: string, input: string, wants: string[], extra: readonly string[] = []): string[] => {
    const out = join(work, `${label}-out`);
    const run = repack(label, ['cli.ts', 'repack', input, '--out', out, ...extra]);
    const probes: string[] = [];
    if (run.status !== 1) probes.push(`${label}: exit ${run.status}, not 1`);
    for (const want of wants) if (!run.stderr.includes(want)) probes.push(`${label}: stderr does not name ${JSON.stringify(want)}: ${JSON.stringify(run.stderr.trim().slice(0, 300))}`);
    if (!run.stderr.includes('nothing was written')) probes.push(`${label}: the refusal does not say nothing was written`);
    if (existsSync(out)) probes.push(`${label}: --out ${out} exists after the refusal`);
    if (run.made !== null) probes.push(`${label}: a work directory was made before the refusal (${run.made})`);
    return probes;
  };
  {
    const input = join(work, 'moved');
    cpSync(nodIn, input, { recursive: true });
    const atlasPath = join(input, 'skeleton.atlas');
    const text = readFileSync(atlasPath, 'utf8');
    const first = parseAtlasText(text).regions[0];
    const moved = text.replace(`bounds: ${first.x}, ${first.y},`, `bounds: ${first.x + 1}, ${first.y},`);
    writeFileSync(atlasPath, moved);
    const name = first.name.trim();
    const probes = moved === text ? ['the plant found no bounds line to move'] : refusal('moved', input, [`region "${name}" x: ${first.x + 1} in the atlas, ${first.x} in the document`, 'disagree']);
    const held = probes.length === 0;
    say(
      'RPK03_A_REGION_WHOSE_BOUNDS_MOVED_ONE_TEXEL_AGAINST_ITS_BUILDS_DOCUMENT_IS_REFUSED_BY_NAME',
      held,
      probeDetail(held, probes, `nod's first region "${name}" moved one texel right in the atlas text, beside the build's skeleton.model.json: refused naming the region, both values and the document, exit 1, nothing made`),
      'issue #1169: a lift by bounds that moved is still a plausible part, so the one record of where the build placed each region — the model document beside the pair — is what the atlas is held to',
    );
  }
  {
    const input = bareBuildCopy(nodIn, join(work, 'missing'));
    const pageName = parseAtlasText(readFileSync(join(input, 'skeleton.atlas'), 'utf8')).pages[0].name;
    rmSync(join(input, pageName));
    const probes = refusal('missing', input, [`page "${pageName}" is not on disk`]);
    const held = probes.length === 0;
    say(
      'RPK04_A_PAGE_THE_ATLAS_NAMES_AND_THE_DISK_DOES_NOT_HOLD_IS_REFUSED_BY_NAME',
      held,
      probeDetail(held, probes, `nod's ${pageName} removed from a copy of its three kinds of file: refused naming the page and the path, exit 1, nothing made`),
      'issue #1169: a lift with no page has no texels to read; refusing by name before anything is made is the whole difference from a script',
    );
  }
  {
    const input = bareBuildCopy(nodIn, join(work, 'twice'));
    const atlasPath = join(input, 'skeleton.atlas');
    const parsed = parseAtlasText(readFileSync(atlasPath, 'utf8'));
    const [a, b] = parsed.regions;
    const lines = parsed.lines.slice();
    const at = lines.indexOf(b.name);
    lines[at] = a.name;
    writeFileSync(atlasPath, lines.join('\n'));
    const probes = at < 0 ? ['the plant found no second region line'] : refusal('twice', input, [`region "${a.name.trim()}" is named twice`]);
    const held = probes.length === 0;
    say(
      'RPK05_A_REGION_THE_ATLAS_NAMES_TWICE_IS_REFUSED_BY_NAME',
      held,
      probeDetail(held, probes, `nod's second region renamed "${a.name.trim()}", the first's name: refused naming it, exit 1, nothing made`),
      'issue #1169: one part per name is how the lift hands parts to ingest --art loose, and the runtime draws the first of two regions alike — so the second has no part to become',
    );
  }
  {
    const input = bareBuildCopy(nodIn, join(work, 'scaled'));
    const atlasPath = join(input, 'skeleton.atlas');
    const text = readFileSync(atlasPath, 'utf8');
    const sizeLine = text.split('\n')[1];
    writeFileSync(atlasPath, text.replace(`${sizeLine}\n`, `${sizeLine}\nscale: 0.5\n`));
    const pma = bareBuildCopy(nodIn, join(work, 'pma'));
    writeFileSync(join(pma, 'skeleton.atlas'), text.replace('pma: false', 'pma: true'));
    const pageName = parseAtlasText(text).pages[0].name;
    const probes = [
      ...(sizeLine.startsWith('size:') ? refusal('scaled', input, [`page "${pageName}" states scale: 0.5`, 'rigc\'s packer writes every page at scale 1']) : [`the page's second line is ${JSON.stringify(sizeLine)}, not its size`]),
      ...refusal('pma', pma, [`page "${pageName}" states pma: true`, 'premultiplied']),
    ];
    const held = probes.length === 0;
    say(
      'RPK06_A_PAGE_SCALE_AND_PREMULTIPLIED_ALPHA_ARE_REFUSED_BY_THEIR_REASON',
      held,
      probeDetail(held, probes, `nod's page given scale: 0.5, and separately pma: true: each refused by the fact the repacked atlas would contradict — texels coarser than the drawings, and premultiplied texels read as straight — exit 1, nothing made`),
      'issue #1169: every editor export under examples/ packs at scale 0.4 or 0.5, and rigc\'s packer writes neither a scale nor premultiplied pages, so the shapes the corpus brings that the repacked atlas cannot state are refused rather than silently restated',
    );
  }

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

  // --- RPK13..RPK16: a skeleton the rebuild does not write byte for byte, accepted only by name ---
  // The pre-2.2.0 shape: the header box rewritten to the stage the build's own document states, and no document beside it.
  const oldHeader = bareBuildCopy(nodIn, join(work, 'old-header'));
  const stage = (JSON.parse(readFileSync(join(nodIn, MODEL_DOCUMENT_FILE), 'utf8')) as { stage: Record<string, number> }).stage;
  const builtHeader = (JSON.parse(readFileSync(join(nodIn, 'skeleton.json'), 'utf8')) as { skeleton: Record<string, number> }).skeleton;
  let oldText = readFileSync(join(oldHeader, 'skeleton.json'), 'utf8');
  for (const key of ['x', 'y', 'width', 'height']) oldText = oldText.replace(new RegExp(`("${key}": )[-0-9.e]+`), `$1${JSON.stringify(stage[key])}`);
  writeFileSync(join(oldHeader, 'skeleton.json'), oldText);
  // Derived, never typed: the paths where the stage and the setup-pose box disagree.
  const movedPaths = ['x', 'y', 'width', 'height'].filter((k) => stage[k] !== builtHeader[k]).map((k) => `skeleton.${k}: ${JSON.stringify(stage[k])} in the input, ${JSON.stringify(builtHeader[k])} in the rebuild`);
  {
    const out = join(work, 'old-header-out');
    const run = repack('old-header', ['cli.ts', 'repack', oldHeader, '--out', out]);
    const probes: string[] = [];
    if (movedPaths.length === 0) probes.push('the stage and the setup-pose box agree on this rig, so the plant moved nothing');
    if (run.status !== 1) probes.push(`exit ${run.status}, not 1`);
    if (!run.stderr.includes(`(b) skeleton.json: ${movedPaths.length} place(s) differ from the input`)) probes.push(`check (b) did not count ${movedPaths.length} place(s): ${JSON.stringify(run.stderr.trim().slice(0, 300))}`);
    for (const path of movedPaths) if (!run.stderr.includes(path)) probes.push(`the refusal does not name ${JSON.stringify(path)}`);
    if (!run.stderr.includes('--accept-skeleton-differences writes the rebuild anyway')) probes.push('the refusal does not name the flag that writes the rebuild');
    if (existsSync(out)) probes.push(`--out ${out} exists after the refusal`);
    const held = probes.length === 0;
    say(
      'RPK13_A_BUILD_WHOSE_HEADER_IS_ITS_STAGE_IS_REFUSED_BY_DEFAULT_NAMING_EVERY_PATH_AND_THE_FLAG',
      held,
      probeDetail(held, probes, `nod's header box rewritten to the stage its document states (${movedPaths.length} of the four fields move; no gallery rig's stage and setup-pose box differ in all four), document dropped — the shape of a build written before 2.2.0: refused, check (b) naming ${movedPaths.map((p) => p.split(':')[0]).join(', ')} with both values and --accept-skeleton-differences, exit 1, nothing written`),
      'issue #1169 field test: 34 of a consumer\'s 35 production builds, written before 2.2.0, were refused on exactly the four header fields; the refusal is honest and stays the default',
    );
  }
  {
    const out = join(work, 'old-header-accepted');
    const run = repack('old-header-accepted', ['cli.ts', 'repack', oldHeader, '--out', out, '--accept-skeleton-differences']);
    const probes: string[] = [];
    if (run.status !== 0) probes.push(`exit ${run.status}: ${run.stderr.trim().slice(-300)}`);
    else {
      if (!run.stdout.includes(`(b) skeleton.json: ${movedPaths.length} place(s) differ from the input, accepted by --accept-skeleton-differences`)) probes.push('check (b) does not say the differences were accepted, by the flag');
      for (const path of movedPaths) if (!run.stdout.includes(path)) probes.push(`the accepted line does not name ${JSON.stringify(path)}`);
      if (!run.stdout.includes(`stage  ${stage.width} x ${stage.height} at ${stage.x},${stage.y} — read from the skeleton's header box`)) probes.push('the stage line does not give the header box — the stage itself on this input');
      if (!run.stdout.includes(`(a) regions: ${nodRegions.length} of ${nodRegions.length} pixel-identical`)) probes.push('check (a) did not hold every region');
      if (gateReports(run.stdout).green !== 2) probes.push('the gate was not green twice');
      if (!readFileSync(join(out, 'skeleton.json')).equals(readFileSync(join(nodIn, 'skeleton.json')))) probes.push('the written skeleton.json is not the one this rigc builds from the rig (its header the setup-pose box)');
    }
    const held = probes.length === 0;
    say(
      'RPK14_WITH_THE_FLAG_THE_REBUILD_IS_WRITTEN_EVERY_DIFFERENCE_PRINTED_AND_ITS_HEADER_IS_THE_SETUP_POSE_BOX',
      held,
      probeDetail(held, probes, `the same input with --accept-skeleton-differences: written, check (b) printing all ${movedPaths.length} path(s) as accepted by the flag, the stage line reading ${stage.width} x ${stage.height} off the header, every region pixel-identical, the gate green twice, and the skeleton.json written byte for byte the one a build of the rig writes today — the setup-pose box in its header`),
      'issue #1169 field test: a silence is reachable only when it is asked for by name, and an accepted difference that is not shown would be the silence again',
    );
  }
  {
    const out = join(work, 'accepted-planted-out');
    const plant = '(dir, first) => { const p = readPlate(join(dir, first)); let i = 0; while (p.data[i + 3] === 0) i += 4; p.data[i] ^= 1; p.writePng(join(dir, first)); }';
    const run = repack('accepted-planted', ['-e', repackPlantProgram(plant), EVAL_ARGV_SLOT, 'repack', oldHeader, '--out', out, '--accept-skeleton-differences']);
    const probes: string[] = [];
    if (run.status !== 1) probes.push(`exit ${run.status}, not 1`);
    if (!/\(a\) 1 region\(s\) are not pixel-identical/.test(run.stderr)) probes.push(`check (a) did not refuse the flipped texel under the flag: ${JSON.stringify(run.stderr.trim().slice(0, 300))}`);
    if (!run.stdout.includes('accepted by --accept-skeleton-differences')) probes.push('check (b) was not reached as accepted, so this did not run (a) beside an acceptance');
    if (existsSync(out)) probes.push(`--out ${out} exists after the refusal`);
    const held = probes.length === 0;
    say(
      'RPK15_ACCEPTING_SKELETON_DIFFERENCES_DOES_NOT_LET_A_REGION_DIFFERENCE_THROUGH',
      held,
      probeDetail(held, probes, 'the pre-2.2.0 input with the flag and one texel flipped in a lifted part: (b) accepted the header, (a) refused the region, exit 1, nothing written'),
      'issue #1169 field test: the flag accepts where the skeleton differs and nothing else; check (a) and the gate hold exactly as without it',
    );
  }
  {
    const out = join(work, 'accept-needless');
    const run = repack('accept-needless', ['cli.ts', 'repack', nodIn, '--out', out, '--accept-skeleton-differences']);
    const probes: string[] = [];
    if (run.status !== 0) probes.push(`exit ${run.status}`);
    if (!run.stdout.includes('(b) skeleton.json: byte-identical to the input\'s — the pack owns none of it; --accept-skeleton-differences accepted nothing')) probes.push('the flag beside a skeleton that needs none passed without a word');
    const held = probes.length === 0;
    say(
      'RPK16_THE_FLAG_BESIDE_A_SKELETON_THAT_NEEDS_NONE_SAYS_IT_ACCEPTED_NOTHING',
      held,
      probeDetail(held, probes, 'gallery/nod as built, with the flag: written, and check (b) says the flag accepted nothing because the skeleton came back byte-identical'),
      'a flag that silently does nothing is worse than one that says why; refused before the work like --page-size without --pack it could not be, because whether it acts is known only after the rebuild, and refusing a green repack would write nothing for nothing',
    );
  }

  // --- RPK17..RPK19: a build that carries its stage as a bounding box (issue #1168), repacked from its three kinds of file ---
  const boxDir = join(work, 'stage-box');
  mkdirSync(boxDir, { recursive: true });
  const boxRig = JSON.parse(readFileSync(join('gallery', 'nod', 'rig.json'), 'utf8')) as { images?: string; skeleton?: Record<string, unknown>; bones: Array<{ name: string; parent?: string }>; slots: Array<Record<string, unknown>> };
  boxRig.images = resolve('gallery', 'nod', 'parts');
  boxRig.skeleton = { ...(boxRig.skeleton ?? {}), stageBox: { slot: 'stage', attachment: 'stage' } };
  // On the root, which is where build writes a stage box (the bone with no parent).
  boxRig.slots = [{ name: 'stage', bone: boxRig.bones.find((b) => b.parent === undefined)?.name ?? '', attachment: 'stage' }, ...boxRig.slots];
  writeFileSync(join(boxDir, 'rig.json'), `${JSON.stringify(boxRig, null, 2)}\n`);
  const boxBuilt = join(boxDir, 'built');
  const boxBuild = runCli(['build', '--rig', join(boxDir, 'rig.json'), '--motion', join('gallery', 'nod', 'motion.json'), '--out', boxBuilt, '--pack']);
  const declared = boxBuild.status === 0 ? (JSON.parse(readFileSync(join(boxBuilt, MODEL_DOCUMENT_FILE), 'utf8')) as { stage: Record<string, unknown> }).stage : null;
  const boxBare = boxBuild.status === 0 ? bareBuildCopy(boxBuilt, join(boxDir, 'bare')) : boxBuilt;
  const docStage = (dir: string): Record<string, unknown> | null => (existsSync(join(dir, MODEL_DOCUMENT_FILE)) ? (JSON.parse(readFileSync(join(dir, MODEL_DOCUMENT_FILE), 'utf8')) as { stage: Record<string, unknown> }).stage : null);
  const headerBox = boxBuild.status === 0 ? (JSON.parse(readFileSync(join(boxBuilt, 'skeleton.json'), 'utf8')) as { skeleton: Record<string, unknown> }).skeleton : {};
  {
    const out = join(work, 'stage-box-flag');
    const run = repack('stage-box-flag', ['cli.ts', 'repack', boxBare, '--out', out, '--stage-box', 'stage']);
    const probes: string[] = [];
    if (boxBuild.status !== 0 || declared === null) probes.push(`nod with a stage box did not build: ${boxBuild.stderr.trim().slice(-300)}`);
    else if (run.status !== 0) probes.push(`exit ${run.status}: ${run.stderr.trim().slice(-300)}`);
    else {
      if (!readFileSync(join(out, 'skeleton.json')).equals(readFileSync(join(boxBuilt, 'skeleton.json')))) probes.push('skeleton.json is not the input\'s bytes');
      if (JSON.stringify(docStage(out)) !== JSON.stringify(declared)) probes.push(`the rebuilt document's stage is ${JSON.stringify(docStage(out))}, not the declared ${JSON.stringify(declared)}`);
      if (!run.stdout.includes('read from the bounding box in slot "stage" (--stage-box)')) probes.push('the stage line does not say the stage was read from the slot\'s box');
    }
    const held = probes.length === 0;
    say(
      'RPK17_A_BUILD_CARRYING_A_STAGE_BOX_REPACKED_WITH_STAGE_BOX_KEEPS_ITS_DECLARED_STAGE_EXACTLY',
      held,
      probeDetail(held, probes, `gallery/nod built --pack with skeleton.stageBox in slot "stage", reduced to skeleton.json + atlas + page, repacked --stage-box stage: written, skeleton.json the input's bytes, the rebuilt skeleton.model.json's stage ${JSON.stringify(declared)} — the declared stage, carrying the box — and the stage line naming the slot`),
      'issue #1169 after #1168: the stage box is how a build carries its stage in the three files a consumer keeps, and repack reads it through ingest\'s own --stage-box',
    );
  }
  {
    const out = join(work, 'stage-box-no-flag');
    const run = repack('stage-box-no-flag', ['cli.ts', 'repack', boxBare, '--out', out]);
    const probes: string[] = [];
    if (run.status !== 0) probes.push(`exit ${run.status}: ${run.stderr.trim().slice(-300)}`);
    else {
      if (!readFileSync(join(out, 'skeleton.json')).equals(readFileSync(join(boxBuilt, 'skeleton.json')))) probes.push('skeleton.json is not the input\'s bytes');
      const got = docStage(out);
      const header = { x: headerBox.x, y: headerBox.y, width: headerBox.width, height: headerBox.height };
      if (JSON.stringify(got) !== JSON.stringify(header)) probes.push(`the rebuilt document's stage is ${JSON.stringify(got)}, not the header box ${JSON.stringify(header)} this case is about`);
      if (JSON.stringify(got) === JSON.stringify(declared)) probes.push('the stage came back as declared, so this input does not show what the flag is for');
      if (!run.stdout.includes("read from the skeleton's header box") || !run.stdout.includes('pass --stage-box <slot> to read it exactly')) probes.push('the stage line does not say the header box gave the stage and name --stage-box');
    }
    const held = probes.length === 0;
    say(
      'RPK18_WITHOUT_STAGE_BOX_THE_BOX_IS_TRANSCRIBED_THE_SKELETON_HOLDS_AND_THE_STAGE_LINE_SAYS_THE_HEADER_GAVE_THE_STAGE',
      held,
      probeDetail(held, probes, `the same input with no flag: written, skeleton.json the input's bytes (the box transcribed as an ordinary boundingbox attachment), and the rebuilt document's stage ${JSON.stringify(docStage(out))} — the header's setup-pose box, not the declared stage and no box — which the stage line names as the header's and points at --stage-box`),
      'issue #1169: check (b) cannot see the stage, because the stage is not in the skeleton\'s bytes either way; the stage line is the only place the difference shows, so it has to say which rule gave it',
    );
  }
  {
    const out = join(work, 'stage-box-wrong');
    const run = repack('stage-box-wrong', ['cli.ts', 'repack', boxBare, '--out', out, '--stage-box', 'torso']);
    const probes: string[] = [];
    if (run.status !== 2) probes.push(`exit ${run.status}, not 2`);
    if (!run.stderr.includes('rigc repack: ingest refused the skeleton: --stage-box torso:')) probes.push(`ingest's refusal did not reach the caller: ${JSON.stringify(run.stderr.trim().slice(0, 300))}`);
    if (!run.stderr.includes('nothing was written')) probes.push('the refusal does not say nothing was written');
    if (existsSync(out)) probes.push(`--out ${out} exists after the refusal`);
    const held = probes.length === 0;
    say(
      'RPK19_STAGE_BOX_NAMING_A_SLOT_THAT_IS_NOT_A_STAGE_BOX_IS_INGESTS_REFUSAL_WITH_NOTHING_WRITTEN',
      held,
      probeDetail(held, probes, '--stage-box torso on the same input: ingest\'s own refusal (the slot hangs on a bone that is not the root) printed after "rigc repack: ingest refused the skeleton:", exit 2, --out never made'),
      'issue #1169: repack does not restate ingest\'s stage-box rules; it hands the flag through and lets ingest\'s refusal speak',
    );
  }

  // --- RPK20..RPK25: --keep-pages, the model document for the pages already in place (issue #1339) ---
  // Every file of a directory by name and SHA-256, so "nothing but the document was written" is read off the disk.
  const digests = (dir: string): Map<string, string> => new Map(readdirSync(dir).sort().map((n) => [n, createHash('sha256').update(readFileSync(join(dir, n))).digest('hex')] as const));
  // Every pose the core gives a document: the setup pose, then every animation (by name) walked 60 steps of 1/20 s, as text — compared at tolerance 0.
  const corePoses = (modelText: string): string[] => {
    const view = underNoSkin(readModel(modelText));
    const steps = Array.from({ length: 60 }, () => 1 / 20);
    const out = [`setup ${JSON.stringify(poseRawSetup(view))}`];
    for (const name of view.animations.map((a) => a.name).sort()) poseRawAnimation(view, name, steps).forEach((p, i) => out.push(`${name}[${i}] ${JSON.stringify(p)}`));
    return out;
  };
  const firstApart = (a: readonly string[], b: readonly string[]): string | null => {
    if (a.length !== b.length) return `${a.length} pose(s) against ${b.length}`;
    const at = a.findIndex((line, i) => line !== b[i]);
    return at < 0 ? null : `pose ${a[at].split(' ')[0]} differs`;
  };
  const keep = (label: string, input: string, extra: readonly string[] = []): ReturnType<typeof repackRun> => repack(label, ['cli.ts', 'repack', input, '--out', input, '--keep-pages', ...extra]);
  const keptRows = [
    { row: 'nod', built: nodIn },
    { row: 'flex', built: flexIn },
  ];
  const kept = new Map<string, string>();
  {
    const probes: string[] = [];
    const said: string[] = [];
    for (const { row, built } of keptRows) {
      const input = bareBuildCopy(built, join(work, `${row}-kept`));
      const before = digests(input);
      const run = keep(`${row}-kept`, input);
      if (run.status !== 0) {
        probes.push(`${row}: exit ${run.status}: ${run.stderr.trim().slice(-400)}`);
        continue;
      }
      kept.set(row, input);
      const after = digests(input);
      const written = [...after.keys()].filter((n) => !before.has(n));
      if (written.join() !== MODEL_DOCUMENT_FILE) probes.push(`${row}: the run added [${written.join(', ')}], not ${MODEL_DOCUMENT_FILE} alone`);
      for (const [name, hash] of before) if (after.get(name) !== hash) probes.push(`${row}: ${name} changed (sha256 ${hash.slice(0, 12)} before, ${after.get(name)?.slice(0, 12) ?? 'gone'} after)`);
      const atlasText = readFileSync(join(input, 'skeleton.atlas'), 'utf8');
      const doc = JSON.parse(readFileSync(join(input, MODEL_DOCUMENT_FILE), 'utf8')) as { pages?: unknown; spine?: { sha256?: string } };
      const disagree = repackDocumentDisagreements(doc.pages, parseAtlasText(atlasText));
      if (disagree === null || disagree.lines.length > 0) probes.push(`${row}: documentDisagreements against the atlas: ${disagree === null ? 'no pages' : disagree.lines.slice(0, 3).join('; ')}`);
      if (JSON.stringify(doc.pages) !== JSON.stringify(pagesOfAtlas(atlasText))) probes.push(`${row}: the document's pages are not pagesOfAtlas of the atlas on disk`);
      if (doc.spine?.sha256 !== spineFileSha256(readFileSync(join(input, 'skeleton.json'), 'utf8'))) probes.push(`${row}: spine.sha256 does not name the skeleton.json on disk`);
      if (gateReports(run.stdout).all !== 1 || gateReports(run.stdout).green !== 1) probes.push(`${row}: ${gateReports(run.stdout).green} of ${gateReports(run.stdout).all} gate report(s) green, not 1 of 1`);
      for (const line of ['(a) pages: the document states the atlas\'s', '(b) skeleton.json: byte-identical to the input\'s — the document\'s spine.sha256 names the file on disk', '(c) gate: green']) {
        if (!run.stdout.includes(line)) probes.push(`${row}: stdout does not say ${JSON.stringify(line)}`);
      }
      if (/\.\.\s+lift\s/.test(run.stdout)) probes.push(`${row}: a lift line was printed — --keep-pages lifts nothing`);
      // The second entry writes the same document through its own gate.
      const core = bareBuildCopy(built, join(work, `${row}-kept-core`));
      const coreRun = repack(`${row}-kept-core`, ['cli_core.ts', 'repack', core, '--out', core, '--keep-pages']);
      if (coreRun.status !== 0) probes.push(`${row}: cli_core.ts exit ${coreRun.status}: ${coreRun.stderr.trim().slice(-300)}`);
      else if (!readFileSync(join(core, MODEL_DOCUMENT_FILE)).equals(readFileSync(join(input, MODEL_DOCUMENT_FILE)))) probes.push(`${row}: cli_core.ts wrote another ${MODEL_DOCUMENT_FILE} than cli.ts`);
      said.push(`${row} (${before.size} file(s) unchanged by hash, ${disagree?.regions ?? 0} region(s) agreeing)`);
    }
    const held = probes.length === 0;
    say(
      'RPK20_KEEP_PAGES_WRITES_THE_MODEL_DOCUMENT_ALONE_STATING_THE_ATLAS_AS_IT_STANDS_BESIDE_THE_SKELETON_ON_DISK',
      held,
      probeDetail(held, probes, `gallery ${said.join(' and ')} built --pack, reduced to the three kinds of file, then repack --keep-pages with --out the same directory: every file there before is the same bytes after (sha256), ${MODEL_DOCUMENT_FILE} is the one file added, its pages are pagesOfAtlas of the atlas on disk and documentDisagreements finds nothing, spine.sha256 names the skeleton.json beside it, one gate report green, and cli_core.ts writes the same document byte for byte`),
      'issue #1339: a consumer moving to a player that reads skeleton.model.json kept its old pages, and the document a repack wrote described other pages; what was wanted is the document for the pages already there',
    );
  }
  {
    const probes: string[] = [];
    const said: string[] = [];
    for (const { row, built } of keptRows) {
      const input = kept.get(row);
      if (input === undefined) {
        probes.push(`${row}: no kept document to pose (RPK20 did not write one)`);
        continue;
      }
      const ours = corePoses(readFileSync(join(input, MODEL_DOCUMENT_FILE), 'utf8'));
      const theirs = corePoses(readFileSync(join(built, MODEL_DOCUMENT_FILE), 'utf8'));
      const apart = firstApart(ours, theirs);
      if (apart !== null) probes.push(`${row}: ${apart}`);
      // Pixels from the untouched pages, read decoded rather than as PNG bytes (tools/render_hashes.ts says why).
      const frames = (dir: string, label: string): string => {
        const to = join(work, `${row}-render-${label}`);
        const r = spawnSync(process.execPath, ['cli.ts', 'render', '--candidate', dir, '--poser', 'core', '--fps', '6', '--max', '128', '--out', to], { cwd: ROOT, encoding: 'utf8' });
        if (r.status !== 0) probes.push(`${row}: render of ${label} exit ${r.status}: ${r.stderr.trim().slice(-300)}`);
        else if (!/^ {2}\.\. {4}poser {4}rigc core — /m.test(r.stdout)) probes.push(`${row}: render of ${label} does not say the core posed it`);
        return to;
      };
      const a = frames(built, 'build');
      const b = frames(input, 'kept');
      const pngs = (dir: string): string[] => (existsSync(dir) ? readdirSync(dir, { recursive: true }).map(String).filter((n) => n.endsWith('.png')).sort() : []);
      const names = pngs(a);
      if (names.length === 0) probes.push(`${row}: the build's render drew no frame`);
      if (names.join() !== pngs(b).join()) probes.push(`${row}: the two renders drew different frame sets (${names.length} against ${pngs(b).length})`);
      else {
        const differ = names.filter((n) => !Buffer.from(readPlate(join(a, n)).data).equals(Buffer.from(readPlate(join(b, n)).data)));
        if (differ.length > 0) probes.push(`${row}: ${differ.length} frame(s) draw other pixels, first ${differ[0]}`);
      }
      const stageOf = (dir: string): string => JSON.stringify((JSON.parse(readFileSync(join(dir, MODEL_DOCUMENT_FILE), 'utf8')) as { stage: unknown }).stage);
      said.push(`${row} ${ours.length} pose(s) and ${names.length} frame(s) (stage ${stageOf(input) === stageOf(built) ? 'equal' : `${stageOf(input)} kept, ${stageOf(built)} built`})`);
    }
    // With the stage carried as a box and read with --stage-box, the stage is the build's too, and so is every pose.
    const box = boxBuild.status === 0 ? bareBuildCopy(boxBuilt, join(work, 'stage-box-kept')) : null;
    if (box === null) probes.push('nod with a stage box did not build');
    else {
      const run = keep('stage-box-kept', box, ['--stage-box', 'stage']);
      if (run.status !== 0) probes.push(`stage-box: exit ${run.status}: ${run.stderr.trim().slice(-300)}`);
      else {
        const doc = JSON.parse(readFileSync(join(box, MODEL_DOCUMENT_FILE), 'utf8')) as { stage: unknown };
        if (JSON.stringify(doc.stage) !== JSON.stringify(declared)) probes.push(`stage-box: the kept document's stage is ${JSON.stringify(doc.stage)}, not the declared ${JSON.stringify(declared)}`);
        if (!run.stdout.includes('read from the bounding box in slot "stage" (--stage-box)')) probes.push('stage-box: the stage line does not name the slot');
        const apart = firstApart(corePoses(readFileSync(join(box, MODEL_DOCUMENT_FILE), 'utf8')), corePoses(readFileSync(join(boxBuilt, MODEL_DOCUMENT_FILE), 'utf8')));
        if (apart !== null) probes.push(`stage-box: ${apart}`);
        said.push(`nod with a stage box under --stage-box: stage ${JSON.stringify(declared)} as declared and every pose equal`);
      }
    }
    const held = probes.length === 0;
    say(
      'RPK21_THE_KEPT_DOCUMENT_POSES_THE_BUILDS_FRAMES_AT_TOLERANCE_0_AND_RENDER_DRAWS_THE_BUILDS_PIXELS_FROM_THE_UNTOUCHED_PAGES',
      held,
      probeDetail(held, probes, `readModel of the kept document and of the one build wrote, posed by poseRawSetup and poseRawAnimation (every animation, 60 steps of 1/20 s), text-equal pose for pose; render --poser core of the build and of the kept directory, every frame's decoded pixels equal: ${said.join('; ')} — without --stage-box the stage is the header box by repack's rules, by design, and neither the poses nor the frames read it`),
      'issue #1339\'s verification: the document written this way poses, through the core, the same frames as the document build wrote, and render draws the same pixels from the untouched pages',
    );
  }
  {
    // What the document is refused for, each by name, nothing written.
    const probes: string[] = [];
    const refused = (label: string, input: string, wants: readonly string[], status = 1, extra: readonly string[] = []): void => {
      const run = keep(label, input, extra);
      if (run.status !== status) probes.push(`${label}: exit ${run.status}, not ${status}: ${run.stderr.trim().slice(-200)}`);
      for (const want of wants) if (!run.stderr.includes(want)) probes.push(`${label}: stderr does not say ${JSON.stringify(want)}: ${JSON.stringify(run.stderr.trim().slice(0, 300))}`);
      // A usage refusal is made before anything is read; every other one says nothing was written.
      if (!run.stderr.includes('nothing was written') && !run.stderr.includes('repack --keep-pages takes no')) probes.push(`${label}: the refusal does not say nothing was written`);
    };
    const absentDocument = (label: string, dir: string): void => {
      if (existsSync(join(dir, MODEL_DOCUMENT_FILE))) probes.push(`${label}: ${MODEL_DOCUMENT_FILE} was written beside the refused input`);
    };
    const parsed = parseAtlasText(readFileSync(join(nodIn, 'skeleton.atlas'), 'utf8'));
    const first = parsed.regions[0].name.trim();
    // A region renamed in the atlas: the skeleton's attachment names a region the atlas no longer has.
    const renamed = bareBuildCopy(nodIn, join(work, 'kept-renamed'));
    const lines = readFileSync(join(renamed, 'skeleton.atlas'), 'utf8').split('\n');
    const at = lines.indexOf(parsed.regions[0].name);
    lines[at] = `${first}_renamed`;
    writeFileSync(join(renamed, 'skeleton.atlas'), lines.join('\n'));
    refused('kept-renamed', renamed, [`"${first}"`, 'does not have', `${first}_renamed`]);
    absentDocument('kept-renamed', renamed);
    // A skeleton the rebuild does not write byte for byte: no acceptance, and no document naming another skeleton.
    const edited = bareBuildCopy(nodIn, join(work, 'kept-edited'));
    const text = readFileSync(join(edited, 'skeleton.json'), 'utf8');
    const stripped = text.replace(/,\n\s*"images": "[^"]*"/, '');
    writeFileSync(join(edited, 'skeleton.json'), stripped);
    if (stripped === text) probes.push('kept-edited: the plant found no skeleton.images to drop');
    refused('kept-edited', edited, ['(b) skeleton.json: 1 place(s) differ from the input', 'skeleton.images: absent from the input', "spine.sha256 would name this rebuild, not the skeleton.json beside it"]);
    absentDocument('kept-edited', edited);
    refused('kept-accept', edited, ['repack --keep-pages takes no --accept-skeleton-differences', 'spine.sha256 names a skeleton other than the skeleton.json on disk'], 2, ['--accept-skeleton-differences']);
    // A page line the document has no field for, named; the same input with filter Linear, Linear is the accepted spelling.
    const nearest = bareBuildCopy(nodIn, join(work, 'kept-nearest'));
    const atlasText = readFileSync(join(nearest, 'skeleton.atlas'), 'utf8');
    writeFileSync(join(nearest, 'skeleton.atlas'), atlasText.replace('filter: Linear, Linear', 'filter: Nearest, Nearest'));
    refused('kept-nearest', nearest, [`page "${parsed.pages[0].name}" states filter: Nearest, Nearest`, 'samples every page bilinearly', 'cannot be stated by skeleton.model.json as it stands']);
    absentDocument('kept-nearest', nearest);
    const nine = bareBuildCopy(nodIn, join(work, 'kept-split'));
    writeFileSync(join(nine, 'skeleton.atlas'), atlasText.replace(`bounds: ${parsed.regions[0].x}, ${parsed.regions[0].y}, `, `split: 1, 1, 1, 1\nbounds: ${parsed.regions[0].x}, ${parsed.regions[0].y}, `));
    refused('kept-split', nine, [`region "${first}" on page "${parsed.pages[0].name}" states split: 1, 1, 1, 1, a line skeleton.model.json has no field for (a nine-patch region)`]);
    // An existing document in --out, never written over: the build's own directory, document and all.
    const before = readFileSync(join(nodIn, MODEL_DOCUMENT_FILE));
    refused('kept-existing', nodIn, [`already holds ${MODEL_DOCUMENT_FILE}`, 'never over one'], 2);
    if (!readFileSync(join(nodIn, MODEL_DOCUMENT_FILE)).equals(before)) probes.push('kept-existing: the existing document changed');
    // The packing flags say nothing here.
    refused('kept-padding', edited, ['repack --keep-pages takes no --padding: nothing is packed'], 2, ['--padding', '4']);
    const held = probes.length === 0;
    say(
      'RPK22_KEEP_PAGES_REFUSES_BY_NAME_A_RENAMED_REGION_A_SKELETON_THE_REBUILD_DIFFERS_FROM_A_LINE_THE_DOCUMENT_CANNOT_STATE_AND_AN_EXISTING_DOCUMENT',
      held,
      probeDetail(held, probes, `on copies of gallery/nod: "${first}" renamed in the atlas refused by the build against the atlas naming the region it lacks and the near miss; skeleton.images dropped from the skeleton refused by check (b) naming the path and why no acceptance is taken (--accept-skeleton-differences itself refused, exit 2); filter: Nearest, Nearest and a split: line each refused naming the page or region; a directory already holding ${MODEL_DOCUMENT_FILE} refused exit 2 and the document left as it was; --padding refused — each exit 1 or 2, no document written`),
      'issue #1339: a document beside a skeleton it does not describe, or stating less than the atlas says, is the silence; every refusal names what the document could not carry',
    );
  }
  {
    // A turned region is stated, not refused: the document has degrees and the core reads them (./core/uvs.ts).
    const input = join(work, 'kept-turned');
    const shape = relaidTurnedTrimmed(nodIn, input, false);
    const before = digests(input);
    const run = keep('kept-turned', input);
    const probes: string[] = [];
    if (run.status !== 0) probes.push(`turned: exit ${run.status}: ${run.stderr.trim().slice(0, 1200)}`);
    else {
      const atlasText = readFileSync(join(input, 'skeleton.atlas'), 'utf8');
      const doc = JSON.parse(readFileSync(join(input, MODEL_DOCUMENT_FILE), 'utf8')) as { pages?: Array<{ regions: Array<{ degrees: number }> }> };
      if (JSON.stringify(doc.pages) !== JSON.stringify(pagesOfAtlas(atlasText))) probes.push('turned: the document\'s pages are not pagesOfAtlas of the relaid atlas');
      const turned = (doc.pages?.flatMap((p) => p.regions) ?? []).filter((r) => r.degrees === 90).length;
      if (turned !== shape.turned || turned === 0) probes.push(`turned: the document states ${turned} region(s) at 90, not ${shape.turned}`);
      const after = digests(input);
      for (const [name, hash] of before) if (after.get(name) !== hash) probes.push(`turned: ${name} changed`);
      const clean = kept.get('nod');
      if (clean === undefined) probes.push('turned: no kept nod document to pose against');
      else {
        const apart = firstApart(corePoses(readFileSync(join(input, MODEL_DOCUMENT_FILE), 'utf8')), corePoses(readFileSync(join(clean, MODEL_DOCUMENT_FILE), 'utf8')));
        if (apart !== null) probes.push(`turned: against nod's kept document, ${apart}`);
      }
    }
    // Trimmed as well: the document could state it, but a trimmed region's quad is its kept rectangle, so the
    // setup-pose box in the header moves and check (b) refuses — on the header's fields and nowhere else.
    const trimmedIn = join(work, 'kept-trimmed');
    const trimmedShape = relaidTurnedTrimmed(nodIn, trimmedIn);
    const refusedRun = keep('kept-trimmed', trimmedIn);
    const paths = [...refusedRun.stderr.matchAll(/^ {4}(\S+): .* in the input, .* in the rebuild$/gm)].map((m) => m[1]);
    if (trimmedShape.trimmed === 0) probes.push('trimmed: no region was trimmed, so the case was not reached');
    if (refusedRun.status !== 1) probes.push(`trimmed: exit ${refusedRun.status}, not 1`);
    if (!refusedRun.stderr.includes('(b) skeleton.json:') || paths.length === 0) probes.push(`trimmed: check (b) did not name the paths: ${JSON.stringify(refusedRun.stderr.trim().slice(0, 400))}`);
    const offHeader = paths.filter((p) => !/^skeleton\.(x|y|width|height)$/.test(p));
    if (offHeader.length > 0) probes.push(`trimmed: check (b) named paths outside the header box: ${offHeader.join(', ')}`);
    if (refusedRun.stderr.includes('(a) pages:')) probes.push('trimmed: the document\'s pages were refused, so the trim was not stated');
    if (existsSync(join(trimmedIn, MODEL_DOCUMENT_FILE))) probes.push('trimmed: a document was written beside the refused input');
    const held = probes.length === 0;
    say(
      'RPK23_A_TURNED_REGION_IS_STATED_AND_A_TRIMMED_ONE_MOVES_ONLY_THE_HEADER_BOX_WHICH_CHECK_B_REFUSES',
      held,
      probeDetail(held, probes, `nod's ${shape.turned} region(s) laid turned 90, whole: accepted, the document's pages pagesOfAtlas of that atlas, every input file the same bytes and every pose equal to the document kept over nod's own pack; laid turned and ${trimmedShape.trimmed} trimmed with offsets: refused by check (b) on ${paths.join(', ')} alone — a trimmed region's quad is its kept rectangle, so the setup-pose box the header states moves — exit 1, no document written`),
      'issue #1339 asked for a rotated or trimmed region to be refused by name; the tree says otherwise — ModelPageRegion states degrees and offsets and ./core/uvs.ts reads both — and what a trim does change, the skeleton\'s header box, is check (b)\'s to name, measured rather than guessed',
    );
  }
  {
    // What the three files cannot show: a texel. Stated as the limit it is — the document written over an edited page is the same bytes.
    const probes: string[] = [];
    const input = bareBuildCopy(nodIn, join(work, 'kept-texel'));
    const page = parseAtlasText(readFileSync(join(input, 'skeleton.atlas'), 'utf8')).pages[0].name;
    const plate = readPlate(join(input, page));
    let i = 0;
    while (i < plate.data.length && plate.data[i + 3] === 0) i += 4;
    plate.data[i] ^= 1;
    plate.writePng(join(input, page));
    const run = keep('kept-texel', input);
    const clean = kept.get('nod');
    if (run.status !== 0) probes.push(`exit ${run.status}: ${run.stderr.trim().slice(-300)}`);
    else if (clean === undefined) probes.push('no clean kept document to compare with');
    else if (!readFileSync(join(input, MODEL_DOCUMENT_FILE)).equals(readFileSync(join(clean, MODEL_DOCUMENT_FILE)))) probes.push('the document over the edited page differs from the one over the clean page, so it records texels after all — the limit below is wrong');
    const help = runCli(['repack', '--help']);
    if (!help.stdout.includes('Nothing in the three files records a') || !help.stdout.includes('texel, so a page edited after its pack is not seen')) probes.push('repack --help does not state the limit');
    const held = probes.length === 0;
    say(
      'RPK24_A_TEXEL_EDITED_AFTER_THE_PACK_IS_NOT_SEEN_AND_THE_HELP_SAYS_SO',
      held,
      probeDetail(held, probes, `one colour bit of the first opaque texel of nod's ${page} flipped after the build: --keep-pages writes the same document bytes as over the clean page — nothing in the atlas or the skeleton records a texel, and the document states placement only — and repack --help states that limit`),
      'issue #1339: the brief asked for a page edited by one texel to be refused; no record of texels exists in the three files a consumer keeps, so the honest answer is the stated limit, held by a control that goes red the day the document starts recording texels',
    );
  }

  // --- RPK12: no directory left in tmpdir() on any exit path ---
  {
    const probes: string[] = [];
    const exits = (label: string, hook: string, status: number, word: string): void => {
      const run = repack(label, ['-e', repackPlantProgram(hook), EVAL_ARGV_SLOT, 'repack', nodIn, '--out', join(work, `${label}-out`)]);
      if (run.status !== status) probes.push(`${label}: exit ${run.status}, not ${status}`);
      if (run.made === null || !run.made.startsWith(join(work, `tmp-${label}`, REPACK_WORK_PREFIX))) probes.push(`${label}: named no ${REPACK_WORK_PREFIX}XXXXXX work directory in its tmpdir(), so it never reached the case`);
      if (!run.stderr.includes(word)) probes.push(`${label}: stderr does not say ${JSON.stringify(word)}`);
    };
    // A gate that goes red exits from inside `runBuild`, where no `finally` runs: a lifted part whose image data does not decode.
    exits('red-gate', "(dir, first) => { const b = readFileSync(join(dir, first)); writeFileSync(join(dir, first), Buffer.concat([Buffer.from(PNG_SIGNATURE), b.subarray(8, 33), Buffer.from(pngChunk('IDAT', new Uint8Array(64).fill(7))), Buffer.from(pngChunk('IEND', new Uint8Array(0)))])); }", 1, 'assertion(s) failed — nothing written');
    exits('throw', "() => { throw new Error('planted throw'); }", 1, 'planted throw');
    const census = repackRun(work, 'census', ['-e', `import { mkdtempSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path'; mkdtempSync(join(tmpdir(), ${JSON.stringify(REPACK_WORK_PREFIX)}));`]);
    const censusRead = census.status === 0 && census.left.join(', ') === `${REPACK_WORK_PREFIX} +1`;
    if (!censusRead) probes.push(`the census plant (a ${REPACK_WORK_PREFIX} directory made and never removed) read exit ${census.status} and ${census.left.join(', ') || 'nothing'}, so a skipped removal would not be seen`);
    const leaked = runs.filter((r) => r.left.length > 0).map((r) => `${r.label} left ${r.left.join(', ')}`);
    probes.push(...leaked);
    const made = runs.length;
    const held = probes.length === 0;
    say(
      'RPK12_A_REPACK_LEAVES_NO_DIRECTORY_IN_TMPDIR_ON_ANY_EXIT_PATH',
      held,
      probeDetail(held, probes, `every one of this suite's ${made} repack run(s), each in a private tmpdir() — green, refused before the work directory, refused by check (a) or (b) after it, a red gate exiting from inside runBuild, an uncaught throw — left 0 rigc-* entries; the census reads a planted directory nobody removed as ${REPACK_WORK_PREFIX} +1`),
      'issue #1169 (and #1137, #1140): a temporary directory nobody empties is a cost every later Bun start pays, and a gate that exits from inside runBuild runs no finally — the exit listener is what removes the directory there',
    );
  }

  rmSync(work, { recursive: true, force: true });
  return bad;
}

export { runRepackSuite };
