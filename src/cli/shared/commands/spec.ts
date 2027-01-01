import type { CommandDoc } from './contract.ts';

export const SPEC_COMMANDS: CommandDoc[] = [
  {
    name: 'explain',
    runtime: false,
    spineFormat: false,
    usage: [
      'rigc explain --rig <path> --motion <path> --out <dir> [--manifest <path>] [--images <dir>] [--poser core|spine]   (it never gates, and writes nothing)',
      'rigc explain … --atlas-in <skeleton.atlas>                  (resolve the parts against a pack somebody already made, as build does)',
      'rigc explain --cut <name> --cuts <cuts.json>',
      'rigc explain … --lever-fold <fraction>                     (also name the steps a scaleX lever divides by a collapsed length)',
    ],
    flags: ['rig', 'motion', 'out', 'manifest', 'images', 'atlas-in', 'cut', 'cuts', 'poser', 'lever-fold'],
    notes: [
      'this line said "the same arguments as build, minus --profile" and was false in both',
      'directions (issue #697): --atlas-in was not listed here, so the one flag that lets this',
      'command read what `ingest --art none` writes was reachable and undocumented, while',
      '--pack, --page-size, --padding, --page-edges, --pack-shape and --copy-images are build\'s and do nothing here —',
      'they decide what is WRITTEN, and this command writes nothing. What it takes is listed',
      'above, and that is now the whole of it.',
    ],
  },
  {
    name: 'validate',
    runtime: { for: 'the gate it re-runs is the round trip through it', rerunsTheGate: true },
    spineFormat: true,
    usage: [
      'rigc validate <dir | skeleton.json> [--atlas <path>] [--profile spine|rig-play]',
      'rigc validate --cut <name> --cuts <cuts.json>   (also re-derives declared durations)',
    ],
    flags: ['atlas', 'profile', 'cut', 'cuts', 'rig', 'motion', 'out', 'manifest', 'images', 'atlas-in'],
  },
  {
    name: 'ingest',
    runtime: false,
    spineFormat: true,
    usage: ['rigc ingest <skeleton.json> --out <dir> [--name <n>] [--art loose|none] [--images <dir>] [--stage x,y,w,h] [--stage-box <slot>]'],
    flags: ['out', 'name', 'art', 'images', 'stage', 'stage-box'],
    overrides: {
      out: {
        value: '<dir>',
        meaning: 'directory to write rig.json, motion.json and findings.json into — the two specs that rebuild this skeleton',
      },
      images: {
        value: '<dir>',
        meaning:
          "WRITE the rig spec's own images directory, spelled relative to --out, so the rebuild is a plain `build " +
          '--rig … --motion … --out …` with no flag. ⚠️ The opposite direction from `build --images`, which ' +
          'OVERRIDES that field: this one fills it in. Without it the field is left out and every `image` resolves ' +
          'against --out itself. Refused together with --art none, which writes no `image` for it to be the base of',
      },
    },
  },
  {
    name: 'split',
    runtime: false,
    spineFormat: false,
    usage: ['rigc split --rig <path> --motion <path> --slot <name> [--attachment <name>] [--skin <name>] --out <dir>'],
    flags: ['rig', 'motion', 'slot', 'attachment', 'skin', 'out'],
    overrides: {
      out: {
        value: '<dir>',
        meaning:
          'directory to write the proposal into — rig.json and motion.json, the two specs with the mesh split, and ' +
          'split.json, where every original vertex and triangle went. Absent or empty, and refused otherwise: the ' +
          "proposal never lands on top of a file, the author's own specs included",
      },
      slot: {
        value: '<name>',
        meaning: 'the slot whose mesh to split, as the rig spec declares it. A name it does not declare is refused with every one it does',
      },
      skin: {
        meaning:
          'the skin the mesh is filed under in the rig spec (default: default). A name the rig spec does not declare ' +
          'is refused with the ones it does',
      },
    },
    notes: [
      'split reads the two specs — not a build: a mesh of several pieces does not build —',
      'and finds the pieces of one authored mesh: triangles that share a vertex are one piece.',
      'A mesh of one piece is said so on one line, exit 0, and nothing is written. Otherwise it',
      'writes one mesh per piece: piece 1 (the piece whose first triangle is listed first) stays',
      'in the slot, piece k gets a new slot <slot>_<k> on the same bone, after it in the draw',
      "order, under the same placeholder. Each piece carries the original's uvs and weights (or",
      'vertices) unchanged and its triangles renumbered — outline first where the hull rule',
      'needs it — and every deform key is re-sliced to the new indices; colour and attachment',
      'tracks on the slot are copied to the new slots. Nothing is invented: a deform index the',
      'original run did not cover is written 0, which is what the parser held there. What the',
      'split cannot carry is refused by name, exit 1 (docs/AUTHORING.md §3.4.11 lists it); a',
      'name the specs do not have is refused with the names they do, exit 2. Nothing is ever',
      'written over the specs it read: build the proposal, look at it, then adopt it.',
    ],
  },
];
