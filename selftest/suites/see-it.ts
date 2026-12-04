import { prerollFixture } from '../../fixtures/public.ts';
import { writeClipProbe, type ClipProbe } from '../support/clip-preview-probes.ts';
import { floorProbes } from '../support/floor-probes.ts';
import { harnessTemp } from '../support/harness-temp.ts';
import { writeProbeRig } from '../support/probe-rig.ts';
import { reportCase, firstFew, probeDetail } from '../support/report.ts';
import { ROOT } from '../support/root.ts';
import { runCli } from '../support/run-cli.ts';
import { SLIDE_MOTION } from '../support/slide-probe-motion.ts';
import { writeTypedPng, writeGreyAlphaPng } from '../support/typed-png-probes.ts';
import { SKELETON_KEY, ATLAS_KEY } from '../../src/preview.ts';
import {
  PROTOCOL_FPS,
  type FramesSidecar,
  FRAMES_SIDECAR,
  SHEET_FILE,
  atlasPageNames,
  loadCandidate,
  loadPosable,
  sampleSetupPose,
  framingViewport,
  throughPoser,
  unionBounds,
  spinePoser,
  type Poser,
  type Posed,
  sampleAll,
  type Frame,
  renderFrame,
  BACKGROUND,
  geometryText,
  geometryFileOf,
  projector,
} from '../../src/render.ts';
import { readPlate, PNG_SIGNATURE, pngChunk, decodePng } from '../../tools/plate.ts';
import { Skeleton, Physics, ClippingAttachment } from '@esotericsoftware/spine-core';
import { copyFileSync, readdirSync, writeFileSync, existsSync, readFileSync, mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

/** Every `f####.png` in a frame directory, in index order. */
function frameFiles(dir: string): string[] {
  return readdirSync(dir)
    .filter((f) => /^f\d{4}\.png$/.test(f))
    .sort();
}

/**
 * The functions on the generic side of `src/render.ts`'s posing seam (issue
 * #965): everything that samples, frames or exports a pose through `Poser`.
 */
const SEAM_GENERIC = ['sampleAnimation', 'sampleSetupPose', 'sampleAll', 'framingViewport', 'geometryFileOf', 'nonFinitePoseOf', 'drawResolver', 'frameOf'] as const;

/**
 * Which of `SEAM_GENERIC` names an identifier render.ts imports from
 * spine-core (read off `importing`, `src/render.ts`), read off `text` — since
 * issue #1052 `src/render_shared.ts`, where the samplers moved and which links
 * nothing of the runtime; a function the text no longer declares is a fault
 * too, so a rename cannot empty the scan.
 */
function seamLeaks(importing: string, text: string): { names: string[]; faults: string[] } {
  const block = /import\s*\{([^}]*)\}\s*from\s*'@esotericsoftware\/spine-core'/.exec(importing)?.[1] ?? '';
  const names = block
    .split(',')
    .map((entry) => entry.trim().replace(/^type\s+/, ''))
    .filter((name) => /^\w+$/.test(name));
  const faults: string[] = [];
  for (const fn of SEAM_GENERIC) {
    const at = text.search(new RegExp(`\\nfunction ${fn}\\(|\\nexport function ${fn}\\(`));
    if (at < 0) {
      faults.push(`render_shared.ts declares no function ${fn}`);
      continue;
    }
    const end = text.indexOf('\n}\n', at);
    const body = text.slice(at, end < 0 ? text.length : end).split('\n').filter((line) => !/^\s*(\/\/|\*|\/\*\*)/.test(line)).join('\n');
    const hit = names.filter((name) => new RegExp(`\\b${name}\\b`).test(body));
    if (hit.length > 0) faults.push(`${fn} names ${hit.join(', ')} from spine-core`);
  }
  return { names, faults };
}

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

  // --- R10-R12: which skin is being looked at — issue #571 -------------------
  //
  // 🚨 `render` posed a skeleton and never set a skin, so it drew the DEFAULT
  // skin and nothing else — and `check`, which compares `render`'s frames, drew
  // the default skin on both sides. On a rig whose named skins carry the
  // contested art that is a comparison of blank against blank, and the ninth
  // editor round trip read exactly that: `check` 0.0000 on a rig where the whole
  // construct under test lives in the named skins. The zero was true and empty
  // at once, which is the shape this repository exists to convert into a name.
  //
  // ⭐ The fixture is two named skins filling ONE slot with the same art at two
  // places, plus a slot the DEFAULT skin fills that neither of them touches. It
  // is built that way so both halves of the claim are measurable on it and
  // neither is a number written here: what the skins disagree about must differ
  // between the two renders, and what they share must not. (#567 is why the
  // shared entry is in the default skin rather than in both named ones: a
  // placeholder the default skin and a named skin both fill is refused.)
  const SKIN_PROBE_SKINS: Record<string, Record<string, Record<string, Record<string, unknown>>>> = {
    default: { block: { block: { image: 'block.png' } } },
    left: { marker: { marker: { image: 'marker.png', x: -20 } } },
    right: { marker: { marker: { image: 'marker.png', x: 20 } } },
  };
  /** Everything below is derived off the table above, never off the names in it. */
  const namedSkins = Object.keys(SKIN_PROBE_SKINS).filter((name) => name !== 'default');
  const slotsOfSkin = (name: string): string[] => Object.keys(SKIN_PROBE_SKINS[name] ?? {});
  /** Slots more than one NAMED skin fills — what two renders must disagree about. */
  const contestedSlots = [...new Set(namedSkins.flatMap(slotsOfSkin))].filter(
    (slot) => namedSkins.filter((name) => slotsOfSkin(name).includes(slot)).length > 1,
  );
  /** Slots only the DEFAULT skin fills — what two renders must agree about. */
  const sharedSlots = slotsOfSkin('default').filter((slot) => !namedSkins.some((n) => slotsOfSkin(n).includes(slot)));

  const skinDirs = writeProbeRig({ skins: SKIN_PROBE_SKINS });
  const skinMotion = join(skinDirs.dir, 'probe.motion.json');
  writeFileSync(skinMotion, `${JSON.stringify(SLIDE_MOTION, null, 2)}\n`);
  const skinBuild = runCli([
    'build',
    '--rig', skinDirs.rigPath,
    '--motion', skinMotion,
    '--images', skinDirs.dir,
    '--out', skinDirs.outDir,
    '--copy-images',
  ]);
  const skinPosable =
    skinBuild.status === 0 && existsSync(join(skinDirs.outDir, 'skeleton.json'))
      ? loadPosable(join(skinDirs.outDir, 'skeleton.json'), join(skinDirs.outDir, 'skeleton.atlas'), skinDirs.outDir)
      : null;
  /** `slot -> its posed world vertices`, for one skin or for no skin at all. */
  const posedUnder = (skin: string | undefined): Map<string, string> => {
    const out = new Map<string, string>();
    if (skinPosable === null) return out;
    for (const piece of sampleSetupPose(skinPosable.data, skin === undefined ? undefined : { skin })[0].pieces) {
      out.set(piece.slot, piece.world.map((n) => n.toFixed(4)).join(','));
    }
    return out;
  };
  const noSkin = posedUnder(undefined);
  const perSkin = new Map(namedSkins.map((name) => [name, posedUnder(name)]));
  const [skinA, skinB] = namedSkins;
  const geometryProbes = [
    ...(skinBuild.status === 0 && skinPosable !== null
      ? []
      : [`the two-skin fixture did not build: exit=${String(skinBuild.status)} ${skinBuild.stderr.split('\n')[0]}`]),
    ...floorProbes(
      [
        [contestedSlots.length, 1, `${contestedSlots.length} slot(s) are filled by more than one named skin`],
        [sharedSlots.length, 1, `${sharedSlots.length} slot(s) are filled by the default skin alone`],
        [namedSkins.length, 2, `${namedSkins.length} named skin(s) are in the fixture`],
      ],
      'so the comparison below would be true of a fixture that cannot tell the two skins apart at all',
    ),
    // The reproduction, pinned: with no skin the contested slot draws NOTHING.
    // Not a defect — it is what the default skin honestly holds — but it is the
    // reason the flag has to exist, so it is measured rather than remembered.
    ...contestedSlots.flatMap((slot) =>
      noSkin.has(slot)
        ? [`slot "${slot}" draws with no skin set, and the fixture puts its art in named skins only`]
        : [],
    ),
    // What the skins disagree about has to differ.
    ...contestedSlots.flatMap((slot) => {
      const a = perSkin.get(skinA)?.get(slot);
      const b = perSkin.get(skinB)?.get(slot);
      if (a === undefined || b === undefined) {
        return [`slot "${slot}" draws under ${a === undefined ? skinA : skinB} not at all, so the two cannot differ`];
      }
      return a === b ? [`slot "${slot}" poses identically under "${skinA}" and "${skinB}" — no skin was applied`] : [];
    }),
    // And what they share must not.
    ...sharedSlots.flatMap((slot) => {
      const a = perSkin.get(skinA)?.get(slot);
      const b = perSkin.get(skinB)?.get(slot);
      if (a === undefined || b === undefined) {
        return [`slot "${slot}" is the default skin's and vanished under ${a === undefined ? skinA : skinB}`];
      }
      return a === b ? [] : [`slot "${slot}" is filled by the default skin alone and yet poses differently under the two skins`];
    }),
  ];
  const geometryHeld = geometryProbes.length === 0;
  say(
    'R10_A_SKIN_CHANGES_WHAT_IT_FILLS_AND_LEAVES_WHAT_IT_SHARES_ALONE',
    geometryHeld,
    probeDetail(
      geometryHeld,
      geometryProbes,
      `with no skin set ${noSkin.size} of the fixture's ${skinPosable?.data.slots.length ?? 0} slot(s) draw; under ` +
        `each of [${namedSkins.join(', ')}] ${perSkin.get(skinA)?.size ?? 0} do. The ${contestedSlots.length} ` +
        `contested slot([${contestedSlots.join(', ')}]) draws nothing without a skin and poses differently under ` +
        `the two; the ${sharedSlots.length} shared slot([${sharedSlots.join(', ')}]) poses identically under both`,
    ),
    'the skin is the difference between a picture of this rig and a picture of a different one, and until #571 ' +
      'nothing in this tool could ask for either. Both halves are needed: a "skin" that redrew everything would ' +
      'satisfy the first clause and be a different bug',
  );

  // The CLI path, and the metadata that stops a silent mis-comparison. `check`
  // reads the skin back off frames.json, so a candidate posed under one skin and
  // frames rendered under another is a REFUSAL rather than a number.
  const framesA = join(skinDirs.dir, 'frames-a');
  const renderA = runCli(['render', '--candidate', skinDirs.outDir, '--skin', skinA, '--out', framesA]);
  const sidecarA: FramesSidecar | null = existsSync(join(framesA, FRAMES_SIDECAR))
    ? (JSON.parse(readFileSync(join(framesA, FRAMES_SIDECAR), 'utf8')) as FramesSidecar)
    : null;
  const checkJson = join(skinDirs.dir, 'check-a.json');
  const checkA = runCli([
    'check', '--candidate', skinDirs.outDir, '--frames', framesA, '--skin', skinA, '--json', checkJson,
  ]);
  const checkReport: { skin?: unknown; referenceSkin?: unknown } | null =
    existsSync(checkJson) ? (JSON.parse(readFileSync(checkJson, 'utf8')) as { skin?: unknown }) : null;
  const crossed = runCli(['check', '--candidate', skinDirs.outDir, '--frames', framesA, '--skin', skinB]);
  const silent = runCli(['check', '--candidate', skinDirs.outDir, '--frames', framesA]);
  const carriedProbes = [
    ...(renderA.status === 0 ? [] : [`render --skin ${skinA} exited ${String(renderA.status)}: ${renderA.stderr.split('\n')[0]}`]),
    ...(sidecarA?.skin === skinA
      ? []
      : [`${FRAMES_SIDECAR} records skin ${JSON.stringify(sidecarA?.skin ?? null)} where the render asked for ${JSON.stringify(skinA)}`]),
    ...(checkA.status === 0 ? [] : [`check --skin ${skinA} exited ${String(checkA.status)}: ${checkA.stderr.split('\n')[0]}`]),
    ...(new RegExp(`skin\\s+candidate ${skinA}\\s+frames ${skinA}`).test(checkA.stdout)
      ? []
      : ['the check report header does not name the skin on both sides']),
    ...(checkReport?.skin === skinA && checkReport?.referenceSkin === skinA
      ? []
      : [
          `check.json says skin=${JSON.stringify(checkReport?.skin ?? null)} referenceSkin=` +
            `${JSON.stringify(checkReport?.referenceSkin ?? null)}, and both should be ${JSON.stringify(skinA)}`,
        ]),
    ...(crossed.status === 1 && crossed.stderr.includes(skinA) && crossed.stderr.includes(skinB)
      ? []
      : [
          `a ${skinB} candidate against ${skinA} frames exited ${String(crossed.status)} and its message names ` +
            `${[skinA, skinB].filter((n) => crossed.stderr.includes(n)).length}/2 of the two skins`,
        ]),
    ...(silent.status === 1 && silent.stderr.includes(skinA)
      ? []
      : [`a candidate posed under NO skin against ${skinA} frames exited ${String(silent.status)} instead of refusing`]),
  ];
  const carriedHeld = carriedProbes.length === 0;
  say(
    'R11_CHECK_CARRIES_THE_SKIN_AND_REFUSES_A_COMPARISON_ACROSS_TWO',
    carriedHeld,
    probeDetail(
      carriedHeld,
      carriedProbes,
      `render --skin ${skinA} wrote "${sidecarA?.skin}" into ${FRAMES_SIDECAR}; check --skin ${skinA} agreed ` +
        `(exit=${String(checkA.status)}, report skin=${JSON.stringify(checkReport?.skin)} referenceSkin=` +
        `${JSON.stringify(checkReport?.referenceSkin)}); --skin ${skinB} against those frames exited ` +
        `${String(crossed.status)} naming both, and no --skin at all exited ${String(silent.status)}`,
    ),
    'a figure whose subject is unstated is not a figure. The refusals are the half that cannot be got by reading ' +
      'the report: a skin-A candidate scored against skin-B frames produces a perfectly well-formed MAE about the ' +
      'difference between two skins, and nothing in it looks wrong',
  );

  // A skin the skeleton does not declare is a typo, and a typo that renders is a
  // report about a rig nobody asked for. Both commands refuse by name, and both
  // list what would have worked — `render` as a usage error, `check` as a check
  // error, which is the exit each of them already uses for its own kind of miss.
  const declaredNames = Object.keys(SKIN_PROBE_SKINS);
  const badRender = runCli(['render', '--candidate', skinDirs.outDir, '--skin', 'nope', '--out', join(skinDirs.dir, 'frames-nope')]);
  const badCheck = runCli(['check', '--candidate', skinDirs.outDir, '--frames', framesA, '--skin', 'nope']);
  const namesIn = (text: string): string[] => declaredNames.filter((name) => new RegExp(`\\b${name}\\b`).test(text));
  const refusalProbes = [
    ...(badRender.status === 2 && /no skin "nope"/.test(badRender.stderr)
      ? []
      : [`render --skin nope exited ${String(badRender.status)} saying ${JSON.stringify(badRender.stderr.split('\n')[0].slice(0, 120))}`]),
    ...(namesIn(badRender.stderr).length === declaredNames.length
      ? []
      : [
          `render's refusal names ${namesIn(badRender.stderr).length} of the ${declaredNames.length} declared ` +
            `skin(s) — [${namesIn(badRender.stderr).join(', ')}]`,
        ]),
    ...(badCheck.status === 1 && /no skin "nope"/.test(badCheck.stderr)
      ? []
      : [`check --skin nope exited ${String(badCheck.status)} saying ${JSON.stringify(badCheck.stderr.split('\n')[0].slice(0, 120))}`]),
    ...(namesIn(badCheck.stderr).length === declaredNames.length
      ? []
      : [
          `check's refusal names ${namesIn(badCheck.stderr).length} of the ${declaredNames.length} declared ` +
            `skin(s) — [${namesIn(badCheck.stderr).join(', ')}]`,
        ]),
    ...(existsSync(join(skinDirs.dir, 'frames-nope'))
      ? ['render wrote a frame directory for a skin the skeleton does not declare']
      : []),
  ];
  const refusalHeld = refusalProbes.length === 0;
  say(
    'R12_AN_UNDECLARED_SKIN_IS_REFUSED_BY_NAME_WITH_THE_DECLARED_ONES',
    refusalHeld,
    probeDetail(
      refusalHeld,
      refusalProbes,
      `render exit=${String(badRender.status)} and check exit=${String(badCheck.status)} on --skin nope, each ` +
        `naming all ${declaredNames.length} declared skin(s) [${declaredNames.join(', ')}], and no frame directory ` +
        'was written',
    ),
    "everything in a rig spec resolves by name and a miss is refused by name. spine-core's own by-name setter " +
      'throws `Skin not found: <name>` and lists nothing, which tells an author their name is wrong and not one ' +
      'that would have worked',
  );

  // --- R13-R15: a clipping attachment masks what it clips (issue #844) ------
  //
  // `piecesOf` skipped a clipping attachment as "draws no pixel", so every slot
  // it clips drew whole: a blink read as irises over closed lids, and `check`
  // blamed the rig for it. Everything below is counted off rendered pixels and
  // the clip's own posed polygon, which spine-core computes — never off the
  // numbers in the fixture table, which only choose a polygon smaller than both
  // parts so each of them has pixels to lose.
  const clipped = writeClipProbe('clipped');
  const bare = writeClipProbe('bare');
  const ended = writeClipProbe('ended');
  const clipBuilds = [clipped, bare, ended].flatMap((probe) =>
    probe.posable === null ? [`the "${probe.variant}" clip fixture did not build: ${probe.buildError}`] : [],
  );

  // R13 — inside the clip, nothing of the clipped slot is drawn outside the polygon.
  const clippedBlock = clipSlotPixels(clipped, 'block');
  const bareBlock = clipSlotPixels(bare, 'block');
  const maskProbes = [
    ...clipBuilds,
    ...(clippedBlock.outside === 0
      ? []
      : [`slot "block" draws ${clippedBlock.outside} px outside the clip polygon with the clip on — the clip was not applied`]),
    ...floorProbes(
      [
        [clippedBlock.inside, 1, `slot "block" draws ${clippedBlock.inside} px inside the polygon with the clip on`],
        [bareBlock.outside, 1, `slot "block" draws ${bareBlock.outside} px outside the polygon with the clip removed`],
      ],
      'so a clip that erased the whole slot, or a fixture whose part never reached past the polygon, would read as a ' +
        'working mask',
    ),
  ];
  const maskHeld = maskProbes.length === 0;
  say(
    'R13_A_CLIP_REMOVES_EVERY_PIXEL_OF_ITS_SLOT_OUTSIDE_THE_POLYGON',
    maskHeld,
    probeDetail(
      maskHeld,
      maskProbes,
      `slot "block" under the clip draws ${clippedBlock.inside} px inside its posed polygon and 0 outside it; the ` +
        `same skeleton with the clip removed draws ${bareBlock.outside} px outside it`,
      (count) => `${count} thing(s) the clip did not do:`,
    ),
    'issue #844: the runtime removes these pixels and the rasteriser drew them, so every figure `check` took over a ' +
      'masked slot was a figure about pixels no player shows — and it was silent',
  );

  // R14 — the clip ends AT its end slot: that slot is clipped, the next one is not.
  const endedMarker = clipSlotPixels(ended, 'marker');
  const bareMarker = clipSlotPixels(bare, 'marker');
  const endedBlock = clipSlotPixels(ended, 'block');
  const endProbes = [
    ...clipBuilds,
    ...(endedMarker.outside === 0
      ? []
      : [`the end slot "marker" draws ${endedMarker.outside} px outside the polygon — the clip ended before it`]),
    ...floorProbes(
      [[bareMarker.outside, 1, `slot "marker" draws ${bareMarker.outside} px outside the polygon with the clip removed`]],
      'so the end slot being clipped would be true of a part the polygon never cut',
    ),
    ...(endedBlock.pixels !== null && endedBlock.pixels.equals(bareBlock.pixels ?? Buffer.alloc(0))
      ? []
      : [
          `slot "block", drawn after the end slot, renders ${endedBlock.pixels === null ? 'nothing' : 'a different frame'} ` +
            `from the same slot with no clip at all (${endedBlock.outside} px outside the polygon against ` +
            `${bareBlock.outside})`,
        ]),
  ];
  const endHeld = endProbes.length === 0;
  say(
    'R14_THE_CLIP_ENDS_AT_ITS_END_SLOT_AND_THE_SLOT_AFTER_IT_IS_DRAWN_WHOLE',
    endHeld,
    probeDetail(
      endHeld,
      endProbes,
      `with the clip ending at "marker", "marker" draws 0 px outside the polygon (${bareMarker.outside} without the ` +
        'clip) and "block", drawn after it, is byte-identical to the frame of a skeleton with no clip',
      (count) => `${count} thing(s) the end slot did wrong:`,
    ),
    'spine-webgl ends a clip with `clipEnd(slot)` AFTER drawing each slot, so the end slot is inside the mask and the ' +
      'one after it is not; a clip that ran on, or stopped one slot short, is the same silence R13 exists for',
  );

  // R15 — the framing box counts what the clip removes.
  const framingOf = (probe: ClipProbe): string =>
    probe.posable === null ? 'none' : JSON.stringify(framingViewport(probe.posable.data, 256));
  const boxOf = (probe: ClipProbe): string =>
    probe.posable === null ? 'none' : JSON.stringify(unionBounds([sampleSetupPose(probe.posable.data)]));
  const framingProbes = [
    ...clipBuilds,
    ...(framingOf(clipped) === framingOf(bare)
      ? []
      : [`the clipped skeleton frames to ${framingOf(clipped)} and the same one unclipped to ${framingOf(bare)}`]),
    // The sensitivity half: the drawn geometry has to shrink, or equal framings
    // would be true of a clip that never cut anything the box could see.
    ...(boxOf(clipped) !== boxOf(bare)
      ? []
      : ['the clipped pieces span the same box as the unclipped ones, so equal framings prove nothing about the clip']),
  ];
  const framingHeld = framingProbes.length === 0;
  say(
    'R15_A_CLIP_MOVES_NO_PIXEL_OF_THE_FRAMING',
    framingHeld,
    probeDetail(
      framingHeld,
      framingProbes,
      `clipped and unclipped skeletons frame to the same viewport ${framingOf(clipped)}, while their drawn pieces ` +
        `span ${boxOf(clipped)} against ${boxOf(bare)}`,
      (count) => `${count} way(s) the clip reached the framing:`,
    ),
    'the viewport is a property of the shot, like the one `--slot`/`--hide` keep: framed on clipped geometry, adding ' +
      'or keying a mask would move every pixel it leaves drawn and strand every frames.json already written for the rig',
  );

  // --- R16–R17: the posing seam (issue #965, step 3a of #380) ---------------
  //
  // Every sampler poses through `Poser`, so the core-backed poser of #968 can
  // be handed to them as a second implementation. R16 holds that the samplers
  // draw what the poser hands them and nothing else — a relay changes no byte,
  // a poser that moves its pieces moves exactly those — and R17 that the
  // samplers' own bodies name nothing from spine-core, which is what "behind
  // one interface" means in text.
  const seamProbes: string[] = [];
  let seamDetail = 'the probe rig did not build';
  if (build.status !== 0) seamProbes.push(`the probe rig did not build (exit ${String(build.status)}), so no poser was measured`);
  else {
    const seamPosable = loadPosable(join(dirs.outDir, 'skeleton.json'), join(dirs.outDir, 'skeleton.atlas'), dirs.outDir);
    const spine = spinePoser(seamPosable.data);
    const relay: Poser = { ...spine };
    const shift = (posed: Posed): Posed => ({
      ...posed,
      pieces: (draw) => posed.pieces(draw).map((piece) => ({ ...piece, world: piece.world.map((v, i) => (i % 2 === 0 ? v + 1 : v)) })),
    });
    const shifted: Poser = {
      ...spine,
      setup: (skin) => shift(spine.setup(skin)),
      animation: (name, skin, fps, count, visit) => spine.animation(name, skin, fps, count, (i, posed) => visit(i, shift(posed))),
    };
    const plainBox = framingViewport(seamPosable.data, 256);
    if (plainBox === null) seamProbes.push('the probe rig framed to nothing');
    else {
      const sampling = { bones: true, geometry: true };
      const plain = sampleAll(seamPosable.data, PROTOCOL_FPS, sampling);
      const relayed = sampleAll(relay, PROTOCOL_FPS, sampling);
      const moved = sampleAll(shifted, PROTOCOL_FPS, sampling);
      const pngs = (sets: Map<string, Frame[]>): Buffer[] =>
        [...sets.values()].flat().map((frame) => Buffer.from(renderFrame(frame, seamPosable.pages, plainBox, BACKGROUND).data));
      const [plainPngs, relayPngs, movedPngs] = [pngs(plain), pngs(relayed), pngs(moved)];
      const geometryOf = (source: Poser | typeof seamPosable.data, sets: Map<string, Frame[]>): string =>
        [...sets].map(([name, frames]) => geometryText(geometryFileOf(source, name, PROTOCOL_FPS, frames, plainBox, undefined))).join('');
      if (JSON.stringify(framingViewport(relay, 256)) !== JSON.stringify(plainBox)) seamProbes.push('a relaying poser framed to a different box');
      if (plainPngs.length === 0) seamProbes.push('the probe rig sampled no frame');
      if (relayPngs.length !== plainPngs.length || relayPngs.some((b, i) => !b.equals(plainPngs[i]))) seamProbes.push('a relaying poser drew a frame that differs from the spine-core path');
      if (geometryOf(relay, relayed) !== geometryOf(seamPosable.data, plain)) seamProbes.push('a relaying poser wrote a geometry file that differs from the spine-core path');
      const movedFrames = movedPngs.filter((b, i) => !b.equals(plainPngs[i])).length;
      if (movedFrames !== plainPngs.length) seamProbes.push(`a poser moving every piece one world unit right changed ${movedFrames} of ${plainPngs.length} frame(s)`);
      const plainUnion = unionBounds(plain.values());
      const movedUnion = unionBounds(moved.values());
      if (movedUnion.minX !== plainUnion.minX + 1 || movedUnion.maxX !== plainUnion.maxX + 1 || movedUnion.minY !== plainUnion.minY || movedUnion.maxY !== plainUnion.maxY) {
        seamProbes.push(`the moved poser's pieces span ${JSON.stringify(movedUnion)} against ${JSON.stringify(plainUnion)}; x should move by exactly one and y not at all`);
      }
      if (geometryOf(shifted, moved) !== geometryOf(seamPosable.data, plain)) seamProbes.push('moving the pieces moved the geometry file too, which reads attachments, not pieces');
      seamDetail =
        `${plainPngs.length} frame(s) of the probe rig: a poser relaying spine-core's draws every frame, the framing box and the ` +
        `geometry file byte-identical to the SkeletonData path; one moving every piece one world unit right changes ` +
        `${movedFrames} of ${plainPngs.length} frame(s) and moves the pieces' box by exactly (1, 0) while the geometry file, ` +
        'read off the attachments, stays byte-identical';
    }
  }
  const seamHeld = seamProbes.length === 0;
  say(
    'R16_THE_SAMPLERS_DRAW_WHAT_THE_POSER_HANDS_THEM_AND_NOTHING_ELSE',
    seamHeld,
    probeDetail(seamHeld, seamProbes, seamDetail),
    'issue #965: step 3 of #380 swaps the runtime behind render.ts, and the swap is only a second implementation of ' +
      'one interface if every sampler reads the pose through it. A relay changing no byte is the half that shows the ' +
      'seam costs nothing; a planted poser changing exactly its own pieces is the half that shows the samplers ' +
      'cannot be reading around it',
  );

  const renderText = readFileSync(join(ROOT, 'src', 'render.ts'), 'utf8');
  const sharedText = readFileSync(join(ROOT, 'src', 'render_shared.ts'), 'utf8');
  const cleanScan = seamLeaks(renderText, sharedText);
  const plantedScan = seamLeaks(
    renderText,
    sharedText.replace(/(export function sampleAnimation\([^)]*\)[^{]*\{\n)/, '$1  new Skeleton(poserOf(source) as unknown as SkeletonData);\n'),
  );
  const leakProbes = [
    ...cleanScan.faults,
    ...(cleanScan.names.length > 0 ? [] : ['no spine-core name was read off render.ts\'s import, so the scan looked for nothing']),
    ...(plantedScan.faults.some((f) => f.includes('sampleAnimation') && f.includes('Skeleton'))
      ? []
      : [`a \`new Skeleton(...)\` planted in sampleAnimation's body was read as ${JSON.stringify(plantedScan.faults)}`]),
  ];
  const leakHeld = leakProbes.length === 0;
  say(
    'R17_THE_SAMPLERS_BODIES_NAME_NOTHING_FROM_SPINE_CORE',
    leakHeld,
    probeDetail(
      leakHeld,
      leakProbes,
      `${SEAM_GENERIC.length} function(s) on the generic side of the seam (${SEAM_GENERIC.join(', ')}) name none of the ` +
        `${cleanScan.names.length} identifier(s) render.ts imports from spine-core; a \`new Skeleton(...)\` planted in ` +
        `sampleAnimation's body is named as ${JSON.stringify(plantedScan.faults[0] ?? '')}`,
    ),
    'issue #965: the seam is only a seam while the samplers cannot reach past it. A spine-core call added to a ' +
      'sampler would work, render the same bytes, and leave #968 a rewrite instead of a second implementation — ' +
      'silent in every other control, so it is named here',
  );
  for (const probe of [clipped, bare, ended]) rmSync(probe.dir, { recursive: true, force: true });

  // --- issue #1831: render --frames-at <i,j,…> ------------------------------
  const framesAtWork = mkdtempSync(join(harnessTemp(), 'rigc-frames-at-'));
  const prerollProbe = prerollFixture();
  try {
    // 1. Build preroll_probe (physics-driven 4-link spring chain, 3 animations:
    //    `step` 33 frames last=32, `step_over` 20 frames last=19, `breath` 33 frames last=32 at 12 fps)
    const prerollOut = join(framesAtWork, 'preroll-spine');
    const prerollBuild = runCli([
      'build',
      '--rig', prerollProbe.rigPath,
      '--motion', prerollProbe.motionPath,
      '--images', prerollProbe.imagesDir,
      '--out', prerollOut,
    ]);

    // R18: Byte identity, full framing box, contact.png omitted, and frames.json sets[].frames
    {
      const probes: string[] = [];
      let summary = 'preroll_probe or slide probe did not build';
      if (build.status !== 0 || prerollBuild.status !== 0) {
        probes.push(`builds exited slide=${String(build.status)} preroll=${String(prerollBuild.status)}`);
      } else {
        // Test on slide (0,12 and unsorted 12,0) across both posers, plus short 2-frame take disambiguation
        for (const [label, poserArgs] of [['core', [] as string[]], ['spine', ['--poser', 'spine']]] as const) {
          const fullDir = join(framesAtWork, `slide-full-${label}`);
          const selDir = join(framesAtWork, `slide-sel-${label}`);
          const revDir = join(framesAtWork, `slide-rev-${label}`);
          const fullRun = runCli(['render', '--candidate', dirs.outDir, '--animation', 'slide', ...poserArgs, '--out', fullDir]);
          const selRun = runCli(['render', '--candidate', dirs.outDir, '--animation', 'slide', '--frames-at', '0,12', ...poserArgs, '--out', selDir]);
          const revRun = runCli(['render', '--candidate', dirs.outDir, '--animation', 'slide', '--frames-at', '12,0', ...poserArgs, '--out', revDir]);
          if (fullRun.status !== 0 || selRun.status !== 0 || revRun.status !== 0) {
            probes.push(`${label}: exits full=${String(fullRun.status)} sel=${String(selRun.status)} rev=${String(revRun.status)}`);
            continue;
          }
          const selFiles = frameFiles(join(selDir, 'slide'));
          if (JSON.stringify(selFiles) !== JSON.stringify(['f0000.png', 'f0012.png'])) {
            probes.push(`${label}: selected directory holds ${JSON.stringify(selFiles)}, expected ["f0000.png","f0012.png"]`);
          }
          if (existsSync(join(selDir, 'slide', SHEET_FILE))) {
            probes.push(`${label}: ${SHEET_FILE} was written under --frames-at`);
          }
          if (selRun.stdout.includes(SHEET_FILE)) {
            probes.push(`${label}: stdout mentioned ${SHEET_FILE} under --frames-at`);
          }
          for (const f of ['f0000.png', 'f0012.png']) {
            const fullBytes = readFileSync(join(fullDir, 'slide', f));
            const selBytes = readFileSync(join(selDir, 'slide', f));
            const revBytes = readFileSync(join(revDir, 'slide', f));
            if (!selBytes.equals(fullBytes)) probes.push(`${label}: ${f} bytes under --frames-at 0,12 differ from full render`);
            if (!revBytes.equals(fullBytes)) probes.push(`${label}: ${f} bytes under --frames-at 12,0 differ from full render`);
          }
          const fullSidecarText = readFileSync(join(fullDir, FRAMES_SIDECAR), 'utf8');
          const selSidecarText = readFileSync(join(selDir, FRAMES_SIDECAR), 'utf8');
          const revSidecarText = readFileSync(join(revDir, FRAMES_SIDECAR), 'utf8');
          if (selSidecarText !== revSidecarText) {
            probes.push(`${label}: --frames-at 12,0 wrote a different frames.json from --frames-at 0,12`);
          }
          const fullSidecar = JSON.parse(fullSidecarText) as FramesSidecar;
          const selSidecar = JSON.parse(selSidecarText) as FramesSidecar;
          if (JSON.stringify(selSidecar.viewport) !== JSON.stringify(fullSidecar.viewport)) {
            probes.push(`${label}: viewport moved under --frames-at: ${JSON.stringify(selSidecar.viewport)} vs ${JSON.stringify(fullSidecar.viewport)}`);
          }
          if ('frames' in fullSidecar.sets[0]) {
            probes.push(`${label}: full render's frames.json carries sets[0].frames`);
          }
          const set0 = selSidecar.sets[0];
          if (
            set0.sampled !== 13 ||
            set0.written !== 2 ||
            set0.duration !== fullSidecar.sets[0].duration ||
            JSON.stringify(set0.frames) !== JSON.stringify([{ index: 0, time: 0 }, { index: 12, time: 1 }])
          ) {
            probes.push(`${label}: sets[0] under --frames-at is ${JSON.stringify(set0)}`);
          }
          // Stripping `frames` and restoring `written = sampled` must reproduce the full render's sidecar byte for byte
          const restored: FramesSidecar = {
            ...selSidecar,
            sets: selSidecar.sets.map(({ frames: _frames, ...rest }) => ({ ...rest, written: rest.sampled })),
          };
          if (`${JSON.stringify(restored, null, 2)}\n` !== fullSidecarText) {
            probes.push(`${label}: stripping sets[].frames and restoring written did not reproduce full frames.json byte for byte`);
          }
        }

        // Short 2-frame take: `--frames-at 0,1` vs full render of a 2-frame take must remain distinguishable in frames.json
        const shortRig = writeProbeRig();
        try {
          const shortMotionPath = join(shortRig.dir, 'short.motion.json');
          writeFileSync(
            shortMotionPath,
            `${JSON.stringify(
              {
                spec: 'rigc-motion/1',
                archetype: 'static_probe',
                cut: 'static_probe',
                easings: {},
                animations: {
                  hop: {
                    duration: 1 / PROTOCOL_FPS,
                    loop: false,
                    tracks: [{ bone: 'block', property: 'translatex', keys: [{ t: 0, v: [0] }, { t: 1 / PROTOCOL_FPS, v: [12] }] }],
                  },
                },
              },
              null,
              2,
            )}\n`,
          );
          const shortBuild = runCli(['build', '--rig', shortRig.rigPath, '--motion', shortMotionPath, '--images', shortRig.dir, '--out', shortRig.outDir]);
          if (shortBuild.status !== 0) {
            probes.push(`short 2-frame probe failed to build (exit ${String(shortBuild.status)})`);
          } else {
            const shortFull = join(framesAtWork, 'short-full');
            const shortSel = join(framesAtWork, 'short-sel');
            const rFull = runCli(['render', '--candidate', shortRig.outDir, '--out', shortFull]);
            const rSel = runCli(['render', '--candidate', shortRig.outDir, '--frames-at', '0,1', '--out', shortSel]);
            if (rFull.status !== 0 || rSel.status !== 0) {
              probes.push(`short 2-frame render exited full=${String(rFull.status)} sel=${String(rSel.status)}`);
            } else {
              const sFull = JSON.parse(readFileSync(join(shortFull, FRAMES_SIDECAR), 'utf8')) as FramesSidecar;
              const sSel = JSON.parse(readFileSync(join(shortSel, FRAMES_SIDECAR), 'utf8')) as FramesSidecar;
              if (sFull.sets[0].frames !== undefined) probes.push('short full render unexpectedly wrote sets[0].frames');
              if (JSON.stringify(sSel.sets[0].frames) !== JSON.stringify([{ index: 0, time: 0 }, { index: 1, time: 1 / PROTOCOL_FPS }])) {
                probes.push(`short --frames-at 0,1 sets[0].frames is ${JSON.stringify(sSel.sets[0].frames)}`);
              }
            }
          }
        } finally {
          rmSync(shortRig.dir, { recursive: true, force: true });
        }

        summary =
          'slide on core and spine: f0000.png and f0012.png byte-identical to the full render, viewport identical, ' +
          'contact.png omitted, sets[0] records sampled=13 written=2 frames=[{index:0,time:0},{index:12,time:1}], ' +
          '--frames-at 12,0 matches 0,12 byte for byte, and a 2-frame take with --frames-at 0,1 is distinguished from an unselected 2-frame take by sets[0].frames';
      }
      const ok = probes.length === 0;
      say(
        'R18_FRAMES_AT_WRITES_ONLY_SELECTED_PNGS_BYTE_IDENTICAL_WITH_FULL_FRAMING_AND_SIDECAR',
        ok,
        probeDetail(ok, probes, summary),
        'issue #1831 bars 1 & 2: a consumer reading endpoints must get the exact full-render PNG bytes and framing box without rasterising intermediate frames or contact.png',
      );
    }

    // R19: Bar 3 — physics-driven probe (`preroll_probe`): full pose schedule steps every frame;
    // planted sparse walk (posing only selected times) goes RED.
    {
      const probes: string[] = [];
      const readings: string[] = [];
      if (prerollBuild.status !== 0) {
        probes.push(`preroll_probe failed to build: ${prerollBuild.stderr.trim()}`);
      } else {
        const skeletonPath = join(prerollOut, 'skeleton.json');
        const atlasPath = join(prerollOut, 'skeleton.atlas');
        const skeletonText = readFileSync(skeletonPath, 'utf8');
        const atlasText = readFileSync(atlasPath, 'utf8');

        for (const [label, forced, poserArgs] of [
          ['core', 'core' as const, [] as string[]],
          ['spine', 'spine' as const, ['--poser', 'spine']],
        ] as const) {
          const fullDir = join(framesAtWork, `preroll-full-${label}`);
          const selDir = join(framesAtWork, `preroll-sel-${label}`);
          // Select 0, 16, 32 on `step` and `breath` (33 frames each, last=32) — run per animation and on `step_over` (0, 10, 19)
          const fullRun = runCli(['render', '--candidate', prerollOut, ...poserArgs, '--out', fullDir]);
          if (fullRun.status !== 0) {
            probes.push(`${label}: full render of preroll_probe exited ${String(fullRun.status)}`);
            continue;
          }
          const fullSidecar = JSON.parse(readFileSync(join(fullDir, FRAMES_SIDECAR), 'utf8')) as FramesSidecar;
          const candidate = loadCandidate(
            { skeletonText, atlasText, atlasDir: prerollOut, label: skeletonPath },
            { skeleton: skeletonPath, atlas: atlasPath },
            forced,
          );

          for (const [anim, picks] of [
            ['step', [0, 16, 32]],
            ['breath', [0, 16, 32]],
            ['step_over', [0, 10, 19]],
          ] as const) {
            const animSelDir = join(selDir, anim);
            const selRun = runCli([
              'render',
              '--candidate', prerollOut,
              '--animation', anim,
              '--frames-at', picks.join(','),
              ...poserArgs,
              '--out', animSelDir,
            ]);
            if (selRun.status !== 0) {
              probes.push(`${label} ${anim}: --frames-at ${picks.join(',')} exited ${String(selRun.status)}: ${selRun.stderr.trim()}`);
              continue;
            }
            const selSidecar = JSON.parse(readFileSync(join(animSelDir, FRAMES_SIDECAR), 'utf8')) as FramesSidecar;
            if (JSON.stringify(selSidecar.viewport) !== JSON.stringify(fullSidecar.viewport)) {
              probes.push(`${label} ${anim}: viewport differs from full multi-set render`);
            }
            for (const idx of picks) {
              const name = `f${String(idx).padStart(4, '0')}.png`;
              const fullBytes = readFileSync(join(fullDir, anim, name));
              const selBytes = readFileSync(join(animSelDir, anim, name));
              if (!selBytes.equals(fullBytes)) {
                probes.push(`${label} ${anim} ${name}: selected PNG bytes differ from full render`);
              }
            }

            // Planted failure: pose ONLY the selected times `picks.map(i => i / PROTOCOL_FPS)` instead of stepping every frame
            const plantedDiffs = throughPoser(candidate.choice, (poser, roster) => {
              const vp = framingViewport(poser, 256, undefined, roster);
              if (vp === null) return -1;
              const sparseTimes = picks.map((i) => i / PROTOCOL_FPS);
              const sparseFrames: Frame[] = [];
              poser.animation(
                anim,
                undefined,
                PROTOCOL_FPS,
                sparseTimes.length - 1,
                (k, posed) => {
                  sparseFrames.push({
                    index: picks[k],
                    time: sparseTimes[k],
                    pieces: posed.pieces({ subset: undefined, unclipped: false, texture: false }),
                  });
                },
                undefined,
                undefined,
                sparseTimes,
              );
              let diffPixels = 0;
              for (let k = 1; k < picks.length; k++) {
                const idx = picks[k];
                const fullPlate = readPlate(join(fullDir, anim, `f${String(idx).padStart(4, '0')}.png`));
                const sparsePlate = renderFrame(sparseFrames[k], candidate.pages, vp, BACKGROUND);
                for (let p = 0; p < fullPlate.data.length; p += 4) {
                  if (
                    fullPlate.data[p] !== sparsePlate.data[p] ||
                    fullPlate.data[p + 1] !== sparsePlate.data[p + 1] ||
                    fullPlate.data[p + 2] !== sparsePlate.data[p + 2] ||
                    fullPlate.data[p + 3] !== sparsePlate.data[p + 3]
                  ) {
                    diffPixels++;
                  }
                }
              }
              return diffPixels;
            }).value;
            if (plantedDiffs <= 0) {
              probes.push(`${label} ${anim}: planted sparse pose schedule differed on ${plantedDiffs} pixel(s) — plant failed to go RED`);
            } else if (label === 'core') {
              readings.push(`${anim} [${picks.join(',')}]: byte-identical, sparse plant red on ${plantedDiffs} px`);
            }
          }
        }
      }
      const ok = probes.length === 0;
      say(
        'R19_FRAMES_AT_STEPS_THE_FULL_PHYSICS_POSE_SCHEDULE_AND_PLANTED_SPARSE_WALK_IS_RED',
        ok,
        probeDetail(ok, probes, `preroll_probe on core and spine — ${readings.join('; ')}`),
        'issue #1831 bar 3: spring physics depends on every intermediate step; posing only selected times misses the swing history and draws the wrong frame N',
      );
    }

    // R20–R24: Bar 4 — one control per refusal (exit 2, nothing written)
    // R20: Out of range (single animation, multi-animation where valid for one and past last of another, negative, and static setup)
    {
      const probes: string[] = [];
      if (prerollBuild.status !== 0 || build.status !== 0) {
        probes.push('prerequisite probes did not build');
      } else {
        // Multi-animation on preroll_probe: `step` has last=32, `step_over` has last=19. Index 25 is valid for `step` and past `step_over`'s last (19).
        const multiOut = join(framesAtWork, 'refuse-multi-range');
        const multi = runCli(['render', '--candidate', prerollOut, '--frames-at', '0,25', '--out', multiOut]);
        if (multi.status !== 2) probes.push(`multi-animation out-of-range exited ${String(multi.status)}, expected 2`);
        if (!multi.stderr.includes('"step_over"') || !multi.stderr.includes('25') || !multi.stderr.includes('19')) {
          probes.push(`multi-animation refusal did not name set "step_over", index 25 and last index 19: ${JSON.stringify(multi.stderr.trim())}`);
        }
        if (existsSync(multiOut)) probes.push(`multi-animation refusal wrote ${multiOut}`);

        // Single animation out of range: `slide` has 13 frames, last=12
        const singleOut = join(framesAtWork, 'refuse-single-range');
        const single = runCli(['render', '--candidate', dirs.outDir, '--animation', 'slide', '--frames-at', '0,13', '--out', singleOut]);
        if (single.status !== 2) probes.push(`single-animation out-of-range exited ${String(single.status)}, expected 2`);
        if (!single.stderr.includes('"slide"') || !single.stderr.includes('13') || !single.stderr.includes('12')) {
          probes.push(`single-animation refusal did not name "slide", index 13 and last index 12: ${JSON.stringify(single.stderr.trim())}`);
        }
        if (existsSync(singleOut)) probes.push(`single-animation refusal wrote ${singleOut}`);

        // Negative index: -1 on `slide` (last=12)
        const negOut = join(framesAtWork, 'refuse-neg-range');
        const neg = runCli(['render', '--candidate', dirs.outDir, '--animation', 'slide', '--frames-at', '-1,0', '--out', negOut]);
        if (neg.status !== 2 || !neg.stderr.includes('-1') || !neg.stderr.includes('12') || existsSync(negOut)) {
          probes.push(`negative index refusal: exit=${String(neg.status)} wrote=${existsSync(negOut)} stderr=${JSON.stringify(neg.stderr.trim())}`);
        }
      }
      const ok = probes.length === 0;
      say(
        'R20_FRAMES_AT_REFUSES_OUT_OF_RANGE_BY_NAME_INCLUDING_MULTI_ANIMATION_TAKES',
        ok,
        probeDetail(ok, probes, 'exit 2 and nothing written: index 25 across preroll_probe names "step_over", 25 and last index 19; index 13 and -1 on "slide" name 13/-1 and last index 12'),
        'issue #1831 bar 4: an index past any rendered set\'s end must fail by naming the set, the index and that set\'s last index before anything is written',
      );
    }

    // R21: Duplicate index refusal
    {
      const probes: string[] = [];
      const dupOut = join(framesAtWork, 'refuse-dup');
      const dup = runCli(['render', '--candidate', dirs.outDir, '--frames-at', '0,4,0', '--out', dupOut]);
      if (dup.status !== 2) probes.push(`duplicate exited ${String(dup.status)}, expected 2`);
      if (!dup.stderr.includes('duplicate') || !dup.stderr.includes('0')) {
        probes.push(`duplicate stderr did not name duplicate index 0: ${JSON.stringify(dup.stderr.trim())}`);
      }
      if (existsSync(dupOut)) probes.push(`duplicate refusal wrote ${dupOut}`);
      const ok = probes.length === 0;
      say(
        'R21_FRAMES_AT_REFUSES_DUPLICATE_INDICES_BY_NAME',
        ok,
        probeDetail(ok, probes, `exit 2, nothing written: ${JSON.stringify(dup.stderr.split('\n')[0])}`),
        'issue #1831 bar 4: duplicate indices in --frames-at are refused by name rather than silently deduplicated',
      );
    }

    // R22: Non-integer refusal
    {
      const probes: string[] = [];
      for (const badToken of ['1.5', 'abc', '1e2']) {
        const badOut = join(framesAtWork, `refuse-nonint-${badToken}`);
        const res = runCli(['render', '--candidate', dirs.outDir, '--frames-at', `0,${badToken}`, '--out', badOut]);
        if (res.status !== 2 || !res.stderr.includes(badToken) || !res.stderr.includes('not an integer') || existsSync(badOut)) {
          probes.push(`token ${JSON.stringify(badToken)}: exit=${String(res.status)} wrote=${existsSync(badOut)} stderr=${JSON.stringify(res.stderr.trim())}`);
        }
      }
      const ok = probes.length === 0;
      say(
        'R22_FRAMES_AT_REFUSES_NON_INTEGER_INDICES_BY_NAME',
        ok,
        probeDetail(ok, probes, 'exit 2 and nothing written on "0,1.5", "0,abc" and "0,1e2", each naming the non-integer token'),
        'issue #1831 bar 4: --frames-at accepts integer frame indices only and refuses fractional, non-numeric or scientific spellings by name',
      );
    }

    // R23: Empty list and empty entry refusal
    {
      const probes: string[] = [];
      for (const [label, raw] of [['empty', ''], ['whitespace', '   '], ['trailing-comma', '0,'], ['leading-comma', ',0']] as const) {
        const emptyOut = join(framesAtWork, `refuse-empty-${label}`);
        const res = runCli(['render', '--candidate', dirs.outDir, `--frames-at=${raw}`, '--out', emptyOut]);
        if (res.status !== 2 || !res.stderr.includes('empty') || existsSync(emptyOut)) {
          probes.push(`${label} (${JSON.stringify(raw)}): exit=${String(res.status)} wrote=${existsSync(emptyOut)} stderr=${JSON.stringify(res.stderr.trim())}`);
        }
      }
      const ok = probes.length === 0;
      say(
        'R23_FRAMES_AT_REFUSES_EMPTY_LIST_AND_EMPTY_ENTRIES_BY_NAME',
        ok,
        probeDetail(ok, probes, 'exit 2 and nothing written on "", "   ", "0," and ",0", each naming the empty list or entry'),
        'issue #1831 bar 4: an empty --frames-at list or blank comma-separated entry is refused by name',
      );
    }

    // R24: --geometry (and whole-set output flags) combined with --frames-at refusal
    {
      const probes: string[] = [];
      for (const extra of [['--geometry'], ['--sheet'], ['--folds'], ['--extremes-only'], ['--loop-seam'], ['--parallax', 'none']] as const) {
        const comboOut = join(framesAtWork, `refuse-combo-${extra[0].slice(2)}`);
        const res = runCli(['render', '--candidate', dirs.outDir, '--frames-at', '0,12', ...extra, '--out', comboOut]);
        if (res.status !== 2 || !res.stderr.includes('frames-at') || !res.stderr.includes(extra[0]) || existsSync(comboOut)) {
          probes.push(`${extra[0]}: exit=${String(res.status)} wrote=${existsSync(comboOut)} stderr=${JSON.stringify(res.stderr.trim())}`);
        }
      }
      const ok = probes.length === 0;
      say(
        'R24_FRAMES_AT_REFUSES_GEOMETRY_AND_WHOLE_SET_EXPORT_FLAGS_BY_NAME',
        ok,
        probeDetail(ok, probes, 'exit 2 and nothing written when --frames-at is combined with --geometry, --sheet, --folds, --extremes-only, --loop-seam or --parallax'),
        'issue #1831 bar 4: whole-set exports are refused by name beside --frames-at rather than silently truncated or rasterising unselected frames',
      );
    }

    // R25: `check` reads a `--frames-at` selection directory by original frame index (does not mis-pair f0012 with frame 1)
    {
      const probes: string[] = [];
      const selRefDir = join(framesAtWork, 'check-sel-ref');
      const selRender = runCli(['render', '--candidate', dirs.outDir, '--animation', 'slide', '--frames-at', '0,12', '--out', selRefDir]);
      const reportJson = join(framesAtWork, 'check-sel.json');
      if (selRender.status !== 0) {
        probes.push(`selection render exited ${String(selRender.status)}`);
      } else {
        const chk = runCli(['check', '--candidate', dirs.outDir, '--frames', selRefDir, '--all-frames', '--json', reportJson]);
        if (chk.status !== 0) {
          probes.push(`check against selection directory exited ${String(chk.status)}: ${chk.stderr.trim()}`);
        } else {
          const parsed = JSON.parse(readFileSync(reportJson, 'utf8')) as {
            animations: Array<{
              compared: number;
              meanMae: number;
              worstMae: number;
              changePairs: number;
              sheet: unknown;
              frames: Array<{ index: number; mae: number }>;
            }>;
          };
          const anim0 = parsed.animations[0];
          const indices = anim0?.frames.map((f) => f.index) ?? [];
          if (
            anim0 === undefined ||
            anim0.compared !== 2 ||
            JSON.stringify(indices) !== JSON.stringify([0, 12]) ||
            anim0.worstMae !== 0 ||
            anim0.changePairs !== 0 ||
            anim0.sheet !== null
          ) {
            probes.push(`check report on selection was ${JSON.stringify(anim0)}`);
          }

          // Negative control: if f0012.png were paired with frame 1 (simulated by copying f0012.png to f0001.png), MAE is strictly positive
          const mispairedDir = join(framesAtWork, 'check-mispaired');
          mkdirSync(join(mispairedDir, 'slide'), { recursive: true });
          copyFileSync(join(selRefDir, FRAMES_SIDECAR), join(mispairedDir, FRAMES_SIDECAR));
          copyFileSync(join(selRefDir, 'slide', 'f0000.png'), join(mispairedDir, 'slide', 'f0000.png'));
          copyFileSync(join(selRefDir, 'slide', 'f0012.png'), join(mispairedDir, 'slide', 'f0001.png'));
          const badJson = join(framesAtWork, 'check-mispaired.json');
          const badChk = runCli(['check', '--candidate', dirs.outDir, '--frames', mispairedDir, '--all-frames', '--json', badJson]);
          const badParsed = badChk.status === 0
            ? (JSON.parse(readFileSync(badJson, 'utf8')) as {
                animations: Array<{ meanMae: number; frames: Array<{ index: number; mae: number }> }>;
              })
            : null;
          const badFrame1 = badParsed?.animations[0]?.frames.find((f) => f.index === 1);
          if (badParsed === null || badFrame1 === undefined || !(badParsed.animations[0].meanMae > 50) || !(badFrame1.mae > 50)) {
            probes.push(`mispaired control did not separate frame 12 from frame 1: ${JSON.stringify(badParsed)}`);
          }
        }
      }
      const ok = probes.length === 0;
      say(
        'R25_CHECK_READS_A_SELECTION_RENDER_AT_ORIGINAL_INDICES_WITHOUT_MISPAIRING',
        ok,
        probeDetail(ok, probes, 'check on slide --frames-at 0,12 compares indices [0, 12] at worstMae=0.0000 with sheet=null and changePairs=0; pairing f0012 at index 1 raises meanMae > 50 and frame 1 mae > 50'),
        'issue #1831 handoff check: check pairs reference PNGs by parsed f####.png index against the candidate\'s full pose schedule, never by array position',
      );
    }
  } finally {
    rmSync(framesAtWork, { recursive: true, force: true });
    rmSync(prerollProbe.dir, { recursive: true, force: true });
  }

  return bad;
}

/**
 * One slot of a clip fixture drawn alone at its setup pose, on the whole rig's
 * grid, and its drawn pixels split by the clip's POSED polygon — which spine-core
 * computes off the skeleton, so the split is measured rather than restated from
 * `CLIP_PROBE_POLYGON`. A pixel counts as outside only when its centre is outside
 * the polygon by more than a millionth of a pixel: a centre on the boundary is the
 * rasteriser's fill rule to decide, not a leak.
 */
function clipSlotPixels(probe: ClipProbe, slot: string): { inside: number; outside: number; pixels: Buffer | null } {
  if (probe.posable === null) return { inside: 0, outside: 0, pixels: null };
  const { data, pages } = probe.posable;
  const viewport = framingViewport(data, 256);
  if (viewport === null) return { inside: 0, outside: 0, pixels: null };
  const plate = renderFrame(sampleSetupPose(data, { slots: [slot] })[0], pages, viewport, BACKGROUND);

  const skeleton = new Skeleton(data);
  skeleton.setupPose();
  skeleton.update(0);
  skeleton.updateWorldTransform(Physics.reset);
  const maskSlot = skeleton.findSlot('mask');
  const clip = data.defaultSkin?.getAttachment(data.findSlot('mask')?.index ?? -1, 'mask');
  if (maskSlot === null || !(clip instanceof ClippingAttachment)) return { inside: 0, outside: 0, pixels: null };
  const world = new Array<number>(clip.worldVerticesLength).fill(0);
  clip.computeWorldVertices(skeleton, maskSlot, 0, clip.worldVerticesLength, world, 0, 2);
  const project = projector(viewport);
  const polygon: Array<[number, number]> = [];
  for (let i = 0; i < world.length; i += 2) polygon.push(project(world[i], world[i + 1]));

  const edgeDistance = (px: number, py: number): number => {
    let best = Infinity;
    for (let i = 0; i < polygon.length; i++) {
      const [ax, ay] = polygon[i];
      const [bx, by] = polygon[(i + 1) % polygon.length];
      const t = Math.max(0, Math.min(1, ((px - ax) * (bx - ax) + (py - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2)));
      best = Math.min(best, Math.hypot(px - (ax + t * (bx - ax)), py - (ay + t * (by - ay))));
    }
    return best;
  };
  const contains = (px: number, py: number): boolean => {
    let odd = false;
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
      const [xi, yi] = polygon[i];
      const [xj, yj] = polygon[j];
      if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) odd = !odd;
    }
    return odd;
  };
  let inside = 0;
  let outside = 0;
  for (let y = 0; y < plate.height; y++) {
    for (let x = 0; x < plate.width; x++) {
      const [r, g, b, a] = plate.get(x, y);
      if (r === BACKGROUND[0] && g === BACKGROUND[1] && b === BACKGROUND[2] && a === BACKGROUND[3]) continue;
      if (contains(x + 0.5, y + 0.5) || edgeDistance(x + 0.5, y + 0.5) <= 1e-6) inside++;
      else outside++;
    }
  }
  return { inside, outside, pixels: Buffer.from(plate.data) };
}

export { runSeeItSuite };
