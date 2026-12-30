import { readFileSync } from 'node:fs';
import { NAME } from './package.ts';

// ---------------------------------------------------------------------------
// The fixture, authored here because the package carries no art and no spec
// ---------------------------------------------------------------------------
//
// `gallery/`, `fixtures/` and `examples/` are outside `files`, so an installed
// package has nothing to build. What it does have is `tools/plate.ts`, which
// writes a PNG with a true size and a true alpha channel — the same choice
// `fixtures/public.ts` makes for the selftest, and the reason the plates below
// are checkerboards and capsules rather than anything anybody could mistake for
// art. No claim about seams, blending or appearance can come from them.
//
// The rig is the smallest one that makes the round trip non-trivial: a four-deep
// bone chain (root -> hip -> torso -> arm -> hand), three region attachments, one
// contour MESH built from a plate's own silhouette, and one animation whose two
// rotate timelines carry a named easing, so `A05_CURVE_ARRAY_LENGTH` reads a
// bezier rather than a constant. Every part carries transparent margin because
// `A19_OVERLAY_PNGS_HAVE_ALPHA` refuses an opaque overlay — the gate wrote this
// paragraph, not a preference.

export const PLATE_SOURCE = `import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { Plate, type RGBA } from '${NAME}/plate';

// \`fileURLToPath\` and not \`new URL(...).pathname\`: a URL's path is
// percent-encoded, so the gallery's own idiom writes into a directory literally
// named \`install%20smoke\` the moment the install path has a space in it. The
// unusual-path case is what found that, which is the whole reason it is a case.
const HERE = fileURLToPath(new URL('.', import.meta.url));
const OUT = join(HERE, 'parts');
mkdirSync(OUT, { recursive: true });

const INK: RGBA = [34, 38, 48, 255];
const PALE: RGBA = [214, 220, 232, 255];
const WARM: RGBA = [206, 132, 72, 255];

const stage = new Plate(256, 256);
for (let y = 0; y < 256; y += 32) {
  for (let x = 0; x < 256; x += 32) {
    const dark = (x / 32 + y / 32) % 2 === 0;
    stage.rect(x, y, 32, 32, dark ? [58, 64, 80, 255] : [78, 86, 106, 255]);
  }
}
stage.frame(0, 0, 256, 256, 2, PALE);
stage.textCentred('PLACEHOLDER', 128, 120, 2, PALE);
stage.writePng(join(OUT, 'stage.png'));

const torso = new Plate(48, 64);
torso.disc(24, 16, 16, PALE);
torso.disc(24, 48, 16, PALE);
torso.rect(8, 16, 32, 32, PALE);
torso.textCentred('TORSO', 24, 28, 1, INK);
torso.writePng(join(OUT, 'torso.png'));

const arm = new Plate(20, 48);
arm.disc(10, 10, 9, WARM);
arm.disc(10, 38, 9, WARM);
arm.rect(1, 10, 18, 28, WARM);
arm.writePng(join(OUT, 'arm.png'));

const flag = new Plate(56, 40);
flag.disc(18, 20, 15, WARM);
flag.disc(38, 20, 15, WARM);
flag.rect(18, 5, 20, 30, WARM);
flag.writePng(join(OUT, 'flag.png'));

console.log('RESOLVED ' + import.meta.resolve('${NAME}/plate'));
console.log('PLATES ' + OUT);
`;

export const RIG_SPEC = {
  spec: 'rigc-rig/1',
  name: 'install_smoke',
  note: 'Authored by scripts/install_smoke.ts into an install directory. Synthetic plates; no claim about appearance comes from it.',
  images: 'parts',
  skeleton: { x: 0, y: 0, width: 256, height: 256 },
  invariants: { meshSlots: 1, meshTriangles: 96 },
  bones: [
    { name: 'root' },
    { name: 'hip', parent: 'root', x: 128, y: 64 },
    { name: 'torso', parent: 'hip', x: 0, y: 0, length: 64 },
    { name: 'arm', parent: 'torso', x: 0, y: 56, rotation: -20, length: 48 },
    { name: 'hand', parent: 'arm', x: 48, y: 0, length: 28 },
  ],
  slots: [
    { name: 'stage', bone: 'root', attachment: 'stage' },
    { name: 'torso', bone: 'torso', attachment: 'torso' },
    { name: 'arm', bone: 'arm', attachment: 'arm' },
    { name: 'flag', bone: 'hand', attachment: 'flag' },
  ],
  skins: {
    default: {
      stage: { stage: { image: 'stage.png', x: 128, y: 128 } },
      torso: { torso: { image: 'torso.png', y: 32 } },
      arm: { arm: { image: 'arm.png', x: 24, rotation: 90 } },
      flag: {
        flag: {
          type: 'mesh',
          image: 'flag.png',
          generator: { kind: 'contour', tolerance: 0.9, margin: 1.2, maxVertices: 96, alpha: 60 },
        },
      },
    },
  },
};

export const MOTION_SPEC = {
  spec: 'rigc-motion/1',
  archetype: 'install_smoke',
  cut: 'install-smoke',
  easings: { settle: [0.28, 0, 0.36, 1] },
  animations: {
    wave: {
      duration: 1,
      loop: true,
      note: 'Two rotate timelines under a named easing, so the emitted curve arrays are beziers and not a pair of constants.',
      tracks: [
        {
          bone: 'arm',
          property: 'rotate',
          keys: [
            { t: 0, v: [0], ease: 'settle' },
            { t: 0.5, v: [18], ease: 'settle' },
            { t: 1, v: [0] },
          ],
        },
        {
          bone: 'hand',
          property: 'rotate',
          keys: [
            { t: 0, v: [0], ease: 'settle' },
            { t: 0.5, v: [-12], ease: 'settle' },
            { t: 1, v: [0] },
          ],
        },
      ],
    },
  },
};

/**
 * The plates the generator writes, and the size each one has to come back at.
 *
 * Read off the PNG header rather than off the file existing: a zero-byte file is
 * a file, and "the plate has a true size and a true alpha channel" is the only
 * thing that makes the build's measurements mean anything.
 */
export const PLATES: Array<{ file: string; width: number; height: number }> = [
  { file: 'stage.png', width: 256, height: 256 },
  { file: 'torso.png', width: 48, height: 64 },
  { file: 'arm.png', width: 20, height: 48 },
  { file: 'flag.png', width: 56, height: 40 },
];

/**
 * The assertions this fixture makes the validator run, each named for the
 * feature that guarantees it.
 *
 * ⚠️ Not a count and not the whole list — a total would be a hand-kept number
 * that moves with every new rule, and "no FAIL line" is satisfied by a build
 * that asserted nothing at all. These six are the ones the fixture was built to
 * reach, so a run that does not print them measured something else.
 */
export const REQUIRED_ASSERTIONS: Array<[string, string]> = [
  ['A00_ROUNDTRIP_PARSE', 'the round trip through the installed @esotericsoftware/spine-core, which is the dependency under test'],
  ['A04_MESH_TRIANGLES_AND_ENCODING', 'the contour mesh on slot "flag"'],
  ['A05_CURVE_ARRAY_LENGTH', "the two rotate timelines' named easing, emitted as bezier curve arrays"],
  ['A06_ATLAS_PAGE_SIZE_MATCHES_PNG', 'the packed page, whose PNG the validator re-reads off disk'],
  ['A17_ATLAS_PAGE_FILES_EXIST', 'the atlas written beside the skeleton'],
  ['A18_DETERMINISTIC_EMIT', 'the second, independent compile the build runs to compare byte for byte'],
];

/** Width, height and colour type out of a PNG's first 26 bytes, or null if those bytes are not a PNG header. */
export function pngHeader(path: string): { width: number; height: number; colourType: number } | null {
  const buf = readFileSync(path);
  if (buf.length < 26) return null;
  const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  for (let i = 0; i < SIGNATURE.length; i++) if (buf[i] !== SIGNATURE[i]) return null;
  if (buf.toString('latin1', 12, 16) !== 'IHDR') return null;
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20), colourType: buf[25] };
}
