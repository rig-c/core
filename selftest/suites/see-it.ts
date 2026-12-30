import { floorProbes } from '../support/floor-probes.ts';
import { harnessTemp } from '../support/harness-temp.ts';
import { writeProbeRig } from '../support/probe-rig.ts';
import { reportCase, firstFew, probeDetail } from '../support/report.ts';
import { runCli } from '../support/run-cli.ts';
import { SLIDE_MOTION } from '../support/slide-probe-motion.ts';
import { writeTypedPng, writeGreyAlphaPng } from '../support/typed-png-probes.ts';
import { SKELETON_KEY, ATLAS_KEY } from '../../src/preview.ts';
import { PROTOCOL_FPS, type FramesSidecar, FRAMES_SIDECAR, SHEET_FILE, atlasPageNames } from '../../src/render.ts';
import { readPlate, PNG_SIGNATURE, pngChunk, decodePng } from '../../tools/plate.ts';
import { writeFileSync, existsSync, readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { frameFiles } from './see-it/frame-files.ts';
import { runSkinCases } from './see-it/skins.ts';
import { runClipCases } from './see-it/clipping.ts';
import { runSeamCases } from './see-it/poser-seam.ts';
import { runFramesAtCases } from './see-it/frames-at.ts';

function runSeeItSuite(): number {
  console.log('\n── seeing the result: render + preview (issues #216, #226) ──');
  let bad = 0;
  const say = (name: string, ok: boolean, detail: string, why: string): void => {
    bad += reportCase(name, ok, detail, why);
  };

  // --- the artifact, built through the CLI on deliberately mixed colour types ---
  const dirs = writeProbeRig();
  writeTypedPng(join(dirs.dir, 'block.png'), 12, 8, { colourType: 3, trns: true });
  const motionPath = join(dirs.dir, 'probe.motion.json');
  writeFileSync(motionPath, `${JSON.stringify(SLIDE_MOTION, null, 2)}\n`);
  const build = runCli([
    'build',
    '--rig', dirs.rigPath,
    '--motion', motionPath,
    '--images', dirs.dir,
    '--out', dirs.outDir,
  ]);
  say(
    'R04_INDEXED_ART_BUILDS_AND_THEN_RENDERS',
    build.status === 0,
    `build exit=${String(build.status)} on a rig whose block.png is colour type 3 + tRNS`,
    'issue #226: the gate accepts this art since #215, and the renderer read it through a decoder that did not',
  );

  const framesDir = join(dirs.dir, 'frames');
  const render = runCli(['render', '--candidate', dirs.outDir, '--animation', 'slide', '--out', framesDir]);
  const set = join(framesDir, 'slide');
  const files = render.status === 0 && existsSync(set) ? frameFiles(set) : [];
  say(
    'R01_RENDER_WRITES_THE_SAMPLED_FRAME_SERIES',
    render.status === 0 && files.length === 13,
    render.status === 0
      ? `${files.length} frame(s) in ${set} (1.000s at ${PROTOCOL_FPS} fps samples to 13)`
      : `render exit=${String(render.status)}: ${render.stderr.split('\n')[0]}`,
    'the frame series is the cheapest possible answer to "did I get what I authored", and #226 sat on its path',
  );

  // The sidecar is what makes the directory a frame SET, so the pictures are
  // measured against IT rather than against a number this file repeats.
  let sidecar: FramesSidecar | null = null;
  if (existsSync(join(framesDir, FRAMES_SIDECAR))) {
    sidecar = JSON.parse(readFileSync(join(framesDir, FRAMES_SIDECAR), 'utf8')) as FramesSidecar;
  }
  const plates = files.map((f) => readPlate(join(set, f)));
  const expected = sidecar ? [sidecar.viewport.pixelWidth, sidecar.viewport.pixelHeight] : [0, 0];
  // ⚠️ `expected` is the DECLARED size, so a detail that prints it is printing the
  // sidecar back rather than the pictures. The probe rows below carry what each
  // plate measured, which is the half the old sentence could not say (issue #498).
  let sizeProbes: string[];
  let sizeClean: string;
  if (sidecar === null) {
    sizeProbes = [`no ${FRAMES_SIDECAR} beside the frames, so nothing declares a size to hold a picture to`];
    sizeClean = 'unreachable while there is no sidecar: the row above names that instead';
  } else {
    sizeProbes = [
      ...floorProbes(
        [[plates.length, 1, `${plates.length} frame(s) were read off disk and measured`]],
        'so the comparison below ran over no pictures at all and a set could agree with its own box off nothing',
      ),
      ...firstFew(
        plates.flatMap((plate, i) =>
          plate.width === expected[0] && plate.height === expected[1]
            ? []
            : [`${files[i]} measures ${plate.width}x${plate.height} and the sidecar declares ${expected[0]}x${expected[1]}`],
        ),
        'frame(s)',
      ),
      ...(sidecar.sets.length === 1
        ? sidecar.sets[0].sampled === files.length
          ? []
          : [`the sidecar declares ${sidecar.sets[0].sampled} frame(s) sampled and ${files.length} are on disk`]
        : [
            `the sidecar declares ${sidecar.sets.length} set(s) where this reads one, so the sampled count has no ` +
              'single set to come off',
          ]),
    ];
    sizeClean =
      `${files.length} frame(s), every one MEASURED at ${expected[0]}x${expected[1]} — the size the sidecar's one ` +
      `set declares, whose sampled count is the same ${files.length}`;
  }
  const sizeHeld = sizeProbes.length === 0;
  say(
    'R02_EVERY_FRAME_IS_THE_SIZE_THE_SIDECAR_DECLARES',
    sizeHeld,
    probeDetail(sizeHeld, sizeProbes, sizeClean),
    'a frame set whose pictures are not the size its own box says is unreadable by `check` and by a human with a ' +
      'ruler. ⚠️ The detail is a probe list because the figure it used to print was the sidecar\'s own: measured, a ' +
      'plate at the wrong size took this FAIL and printed "N frame(s) at WxH" where WxH was the DECLARED size — the ' +
      'answer the control wanted, handed back with nothing in the sentence having measured a plate (issue #498)',
  );

  // Motion, not merely files: 13 identical pictures is what a renderer that never
  // advanced the pose would also write, and it would pass every count above.
  let moved = 0;
  if (plates.length > 1) {
    for (let i = 0; i < plates[0].data.length; i++) moved += Math.abs(plates[0].data[i] - plates[plates.length - 1].data[i]);
  }
  say(
    'R03_THE_FRAMES_ACTUALLY_MOVE',
    moved > 0 && existsSync(join(set, SHEET_FILE)),
    `|f0000 − f${String(files.length - 1).padStart(4, '0')}| = ${moved} across the plate, and ${SHEET_FILE} is beside them`,
    'a series of identical stills passes every count a frame set has; only comparing two of them can tell',
  );

  // The decoder itself, at the level the fix lives: one control per colour type
  // `tools/plate.ts` could not write and therefore never met until #226.
  const probe = mkdtempSync(join(harnessTemp(), 'rigc-decode-'));
  writeTypedPng(join(probe, 'indexed.png'), 8, 4, { colourType: 3, trns: true });
  writeTypedPng(join(probe, 'grey.png'), 8, 4, { colourType: 0, trns: true });
  // 8x8 rather than 8x4: `writeGreyAlphaPng` makes a two-pixel transparent border,
  // and at height 4 there is no interior left for the opaque half of the control.
  writeGreyAlphaPng(join(probe, 'greyalpha.png'), 8, 8);
  const indexed = readPlate(join(probe, 'indexed.png'));
  const grey = readPlate(join(probe, 'grey.png'));
  const greyAlpha = readPlate(join(probe, 'greyalpha.png'));
  // The fixtures put palette entry 0 (and greyscale 30) on the "off" squares and
  // declare exactly those invisible, so the checkerboard's two halves are the two
  // alpha answers — a decoder that ignored tRNS would return 255 everywhere.
  const expansions =
    indexed.get(0, 0)[3] === 255 &&
    indexed.get(4, 0)[3] === 0 &&
    indexed.get(0, 0).slice(0, 3).join() === '220,210,200' &&
    grey.get(0, 0)[3] === 255 &&
    grey.get(4, 0)[3] === 0 &&
    grey.get(0, 0).slice(0, 3).join() === '220,220,220' &&
    greyAlpha.get(0, 0)[3] === 0 &&
    greyAlpha.get(4, 4)[3] === 255;
  say(
    'R05_DECODE_EXPANDS_PALETTES_AND_GREYSCALE_TO_RGBA',
    expansions,
    `indexed ${JSON.stringify(indexed.get(0, 0))}/${JSON.stringify(indexed.get(4, 0))}, ` +
      `greyscale ${JSON.stringify(grey.get(0, 0))}/${JSON.stringify(grey.get(4, 0))}, ` +
      `greyscale+alpha ${JSON.stringify(greyAlpha.get(0, 0))}/${JSON.stringify(greyAlpha.get(4, 4))}`,
    'every one of these threw `unsupported colour type` before #226, and the gate had been accepting them since #215',
  );

  // A colour type that is not one still has to be refused: the fix must not have
  // replaced a false refusal with a decoder that reads anything it is handed.
  let refused = '';
  try {
    const ihdr = new Uint8Array(13);
    new DataView(ihdr.buffer).setUint32(0, 1);
    new DataView(ihdr.buffer).setUint32(4, 1);
    ihdr[8] = 8;
    ihdr[9] = 5; // not a PNG colour type at all
    const bytes = [PNG_SIGNATURE, pngChunk('IHDR', ihdr), pngChunk('IEND', new Uint8Array(0))];
    const flat = new Uint8Array(bytes.reduce((n, b) => n + b.length, 0));
    let at = 0;
    for (const b of bytes) {
      flat.set(b, at);
      at += b.length;
    }
    decodePng(flat);
  } catch (err) {
    refused = (err as Error).message;
  }
  say(
    'R06_A_COLOUR_TYPE_THAT_IS_NOT_ONE_IS_STILL_REFUSED',
    /unsupported colour type 5/.test(refused),
    refused || 'colour type 5 decoded without complaint',
    'widening a decoder is only a fix while the things it must not read still fail loudly',
  );

  // --- preview: one file, everything in it, and the player referenced not copied
  const html = join(dirs.dir, 'preview.html');
  const preview = runCli(['preview', '--candidate', dirs.outDir, '--out', html]);
  const page = preview.status === 0 && existsSync(html) ? readFileSync(html, 'utf8') : '';
  // Read through `existsSync` rather than straight: a build that failed above must
  // leave this suite reporting FAIL lines, not dying on an ENOENT — a crash here
  // would take every case after it with it and print no verdict at all.
  const readIfThere = (path: string): string => (existsSync(path) ? readFileSync(path, 'utf8') : '');
  const atlasText = readIfThere(join(dirs.outDir, 'skeleton.atlas'));
  const skeletonText = readIfThere(join(dirs.outDir, 'skeleton.json'));
  const pageNames = atlasText === '' ? [] : atlasPageNames(atlasText);
  const pageCount = pageNames.length;
  const imageUris = page.split('data:image/png;base64,').length - 1;
  const carries = (mime: string, body: string): boolean =>
    page.includes(`data:${mime};base64,${Buffer.from(body, 'utf8').toString('base64')}`);
  // "byte for byte" is a CLAIM, and the old detail made it in the branch a run
  // that had just refuted it reached: only `preview.status` picked the branch, so
  // a page missing the atlas printed the sentence saying it was in there (#498).
  //
  // The page count is bound rather than written twice: the row states the bound
  // beside the value found, and a bound spelled once cannot drift from itself.
  const SPILLED_PAGES = 2;
  const embedProbes = [
    ...(preview.status === 0 ? [] : [`preview exit=${String(preview.status)}: ${preview.stderr.split('\n')[0]}`]),
    ...(skeletonText === ''
      ? ['no skeleton.json was written beside the candidate, so there is nothing on disk to find in the page']
      : carries('application/json', skeletonText)
        ? []
        : ['the skeleton.json on disk is NOT in the page as an application/json data URI, so what it embeds is not ' +
            'this artifact byte for byte']),
    ...(carries('text/plain', atlasText)
      ? []
      : ['the skeleton.atlas on disk is NOT in the page as a text/plain data URI, so what it embeds is not this ' +
          'artifact byte for byte']),
    ...(imageUris === pageCount
      ? []
      : [`${imageUris} image data URI(s) are in the page against ${pageCount} page(s) the atlas names`]),
    ...(pageCount === SPILLED_PAGES
      ? []
      : [`${pageCount} atlas page(s) came off the built candidate where this fixture spills onto ${SPILLED_PAGES}, ` +
          'so the count above would be agreeing with a number that had itself moved']),
  ];
  const embedHeld = embedProbes.length === 0;
  say(
    'P01_PREVIEW_EMBEDS_THE_WHOLE_ARTIFACT',
    embedHeld,
    probeDetail(
      embedHeld,
      embedProbes,
      `skeleton and atlas embedded byte for byte, ${imageUris} image data URI(s) for ${pageCount} atlas page(s)`,
    ),
    'a preview missing one page is a file that opens and draws the wrong picture — the failure this command exists to catch',
  );

  // The keys are what the player asks for, so they are as load-bearing as the
  // bytes: a page embedded under a name nothing requests is not embedded.
  // 🚨 This detail had no branch at all, so it printed the same sentence on both
  // verdicts — and the sentence was the WANTED key list, spelled from the names
  // the atlas declares rather than from anything found in the page. A run with
  // the atlas key missing printed `"skeleton.atlas"` as one of the keys (#498).
  const keyProbes = [
    ...floorProbes(
      [[pageCount, 1, `${pageCount} page name(s) came off the atlas to look for`]],
      'so "every page name is a key" would be true of a page carrying no page keys whatsoever',
    ),
    ...firstFew(
      pageNames
        .filter((name) => !page.includes(JSON.stringify(name).slice(1, -1)))
        .map((name) => `the atlas names page "${name}" and the page carries no key spelling it`),
      'page name(s)',
    ),
    ...(page.includes(SKELETON_KEY)
      ? []
      : [`the page carries no "${SKELETON_KEY}" key, which is the name the player asks the skeleton for`]),
    ...(page.includes(ATLAS_KEY)
      ? []
      : [`the page carries no "${ATLAS_KEY}" key, which is the name the player asks the atlas for`]),
  ];
  const keyHeld = keyProbes.length === 0;
  say(
    'P02_THE_EMBEDDED_KEYS_ARE_THE_NAMES_THE_PLAYER_ASKS_FOR',
    keyHeld,
    probeDetail(
      keyHeld,
      keyProbes,
      `the page carries a rawDataURIs key for each of ${JSON.stringify([SKELETON_KEY, ATLAS_KEY, ...pageNames])}`,
    ),
    "`config.atlas` has no directory part, so the player asks for each page under the name the ATLAS spells — not its basename",
  );

  // ⚖️ The licence line, as a machine check rather than as a note somebody has to
  // remember: the player is referenced by URL and nothing Esoteric owns is copied
  // into the page. A vendored player would be hundreds of kilobytes of it.
  const referenced = /<script src="https:\/\/unpkg\.com\/@esotericsoftware\/spine-player@[^"]+"><\/script>/.test(page);
  // ⚠️ The half this control is named for — NEVER VENDORED — was the half the old
  // detail did not mention, and it had no branch either: a page with a player
  // copied into it FAILED and printed "player loaded by <script src>" (#498).
  const playerProbes = [
    ...(referenced
      ? []
      : ['no <script src="https://unpkg.com/@esotericsoftware/spine-player@…"> in the page, so the player is not ' +
          'referenced by URL']),
    ...(page.includes('SpinePlayer = class')
      ? [`the page carries \`SpinePlayer = class\`, so a player is VENDORED into these ${(page.length / 1024).toFixed(1)} KiB`]
      : []),
    ...(page.includes('spine-runtimes-license')
      ? []
      : ['the page does not name the Spine Runtimes licence']),
  ];
  const playerHeld = playerProbes.length === 0;
  say(
    'P03_THE_PLAYER_IS_REFERENCED_AND_NEVER_VENDORED',
    playerHeld,
    probeDetail(
      playerHeld,
      playerProbes,
      `player loaded by <script src>, page is ${(page.length / 1024).toFixed(1)} KiB with no player copied into it, ` +
        'and it names the Spine Runtimes licence',
    ),
    'NOTICE.md: the Spine Runtimes are Esoteric Software\'s and rigc redistributes none of them',
  );

  // --- both commands are discoverable, which is half of shipping them ----------
  const renderHelp = runCli(['render', '--help']);
  const previewHelp = runCli(['preview', '--help']);
  const topLevel = runCli([]);
  // 🔸 `probeDetail` rather than `RD02`'s line (issue #498). Seven terms and
  // the sentence carried two exit codes and then a claim — *"both named in the
  // bare-invocation usage"* — which IS one of the terms, with the two phrases
  // each `--help` is read for named nowhere at all. Planted with the bare
  // invocation writing its usage to stdout instead of stderr, it printed
  // `render --help ok, preview --help ok, both named in the bare-invocation
  // usage` on a run where NEITHER was named there.
  const discoverable = [
    ...(renderHelp.status === 0 ? [] : [`\`render --help\` exited ${String(renderHelp.status)}, not 0`]),
    ...(renderHelp.stdout.includes('--animation') ? [] : ['`render --help` does not spell `--animation`']),
    ...(renderHelp.stdout.includes('frame series') ? [] : ['`render --help` does not say what it writes — no "frame series" in it']),
    ...(previewHelp.status === 0 ? [] : [`\`preview --help\` exited ${String(previewHelp.status)}, not 0`]),
    ...(previewHelp.stdout.includes('.html') ? [] : ['`preview --help` does not name the `.html` it writes']),
    ...(topLevel.stderr.includes('rigc render') ? [] : ['the bare-invocation usage does not name `rigc render`']),
    ...(topLevel.stderr.includes('rigc preview') ? [] : ['the bare-invocation usage does not name `rigc preview`']),
  ];
  const discoverableHeld = discoverable.length === 0;
  say(
    'P04_BOTH_COMMANDS_ARE_IN_THE_HELP',
    discoverableHeld,
    probeDetail(
      discoverableHeld,
      discoverable,
      `render --help ${renderHelp.status === 0 ? 'ok' : 'FAILED'}, preview --help ${previewHelp.status === 0 ? 'ok' : 'FAILED'}, ` +
        'both named in the bare-invocation usage',
      (count) => `${count} way(s) the two commands are not discoverable:`,
    ),
    'issue #216 is a discoverability failure as much as a capability one — the renderer already existed and no command exposed it',
  );

  // An animation this skeleton does not have must be refused BY NAME, with the
  // ones it does have listed: the flag is the one place a typo is silent.
  const wrong = runCli(['render', '--candidate', dirs.outDir, '--animation', 'nope', '--out', framesDir]);
  say(
    'P05_AN_UNKNOWN_ANIMATION_IS_REFUSED_AND_THE_REAL_ONES_LISTED',
    wrong.status === 2 && /no animation "nope"/.test(wrong.stderr) && /slide/.test(wrong.stderr),
    `exit=${String(wrong.status)} stderr=${JSON.stringify(wrong.stderr.split('\n')[0])}`,
    'silently rendering every animation because one name was misspelled is a report about the wrong shot',
  );

  runSkinCases(say);
  const clips = runClipCases(say);
  runSeamCases(say, dirs, build);
  for (const probe of clips) rmSync(probe.dir, { recursive: true, force: true });
  runFramesAtCases(say, dirs, build);

  return bad;
}

export { runSeeItSuite };
