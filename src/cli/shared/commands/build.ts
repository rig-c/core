import { DEFAULT_PADDING, DEFAULT_PAGE_SIZE } from '../../../atlas.ts';
import { UsageError } from '../../args.ts';
import type { CommandDoc } from './contract.ts';

const REPACK_BUILD_FLAG_REFUSALS: Readonly<Record<string, string>> = {
  rig: 'repack reads the rig back out of the skeleton (ingest); it takes no rig spec',
  motion: 'repack reads the motion back out of the skeleton (ingest); it takes no motion spec',
  manifest: 'repack lifts the parts off the pages; it takes no cut manifest',
  images: 'repack lifts the parts off the pages the atlas names; it takes no parts directory',
  'copy-images': 'repack always writes self-contained pages into --out, which is what packing is',
  pack: 'repack always packs; the flag would say nothing',
  'atlas-in': 'repack MAKES a new pack out of the regions of the old one; --atlas-in would keep the old pack — pass the build itself, and --keep-pages to keep its pack',
  cut: 'repack takes a build directory, not a cut',
  cuts: 'repack takes a build directory, not a cuts table',
};

export const BUILD_COMMANDS: CommandDoc[] = [
  {
    name: 'build',
    runtime: {
      for: 'the gate round-trips every build through it before anything is written',
      core: {
        usage: [
          'rigc build --rig <path> --motion <path> --out <dir> [--manifest <path>] [--images <dir>] [--profile spine|rig-play] [--copy-images] [--report <file>]   (the same files the round-tripped build writes; gated without spine-core — see build --help)',
          `rigc build … --pack [--page-size ${DEFAULT_PAGE_SIZE}] [--padding ${DEFAULT_PADDING}] [--page-edges pot|free] [--pack-shape rect|polygon]   (parts onto shared pages, written into --out)`,
          'rigc build … --atlas-in <skeleton.atlas>                    (resolve the parts against a pack somebody already made)',
          'rigc build --cut <name> --cuts <cuts.json>',
        ],
        notes: [
          'this entry\'s build writes what the entry that links spine-core writes — skeleton.json,',
          'skeleton.atlas, skeleton.model.json and the pages --pack or --copy-images put in',
          '--out — by the same body, and only when no assertion fails. Its gate is not the round',
          'trip through spine-core, which this entry links none of. What runs instead: the model',
          'side over the document (every assertion moved off the round trip), and the round',
          'trip\'s own rules restated over the text the emitter wrote — A01, A02, A05, A07, A16,',
          'A31, A35, A52, and A18 over a second, independent compile\'s skeleton, atlas and document.',
          'What does not run is A00_ROUNDTRIP_PARSE, spine-core\'s parse: it reports SKIP naming',
          'spine-core. The report\'s last line says which ran here and which did not. A00 runs',
          'in build and validate on the entry that links spine-core: installed, the same `rigc`',
          'runs that entry once @esotericsoftware/spine-core is installed beside the package',
          '(`rigc --version` names the entry that ran); from a source checkout, it is',
          '`bun cli.ts`.',
        ],
      },
    },
    spineFormat: true,
    usage: [
      'rigc build --rig <path> --motion <path> --out <dir> [--manifest <path>] [--images <dir>] [--profile spine|rig-play] [--copy-images] [--report <file>]',
      `rigc build … --pack [--page-size ${DEFAULT_PAGE_SIZE}] [--padding ${DEFAULT_PADDING}] [--page-edges pot|free] [--pack-shape rect|polygon]   (parts onto shared pages, written into --out)`,
      'rigc build … --atlas-in <skeleton.atlas>                    (resolve the parts against a pack somebody already made)',
      'rigc build --cut <name> --cuts <cuts.json>',
    ],
    flags: [
      'rig',
      'motion',
      'out',
      'manifest',
      'images',
      'copy-images',
      'pack',
      'page-size',
      'padding',
      'page-edges',
      'pack-shape',
      'atlas-in',
      'cut',
      'cuts',
      'profile',
      'report',
    ],
  },
  {
    name: 'repack',
    runtime: {
      for: 'the rebuild it writes is gated by build\'s gate, which round-trips it through spine-core',
      core: {
        usage: [
          `rigc repack <dir | skeleton.json> --out <dir> [--atlas <path>] [--page-size ${DEFAULT_PAGE_SIZE}] [--padding ${DEFAULT_PADDING}] [--page-edges pot|free] [--pack-shape rect|polygon] [--profile spine|rig-play] [--stage x,y,w,h] [--stage-box <slot>] [--accept-skeleton-differences] [--report <file>]   (gated without spine-core — see repack --help)`,
          `rigc repack <dir | skeleton.json> --out <dir> --keep-pages [--atlas <path>] [--profile spine|rig-play] [--stage x,y,w,h] [--stage-box <slot>] [--report <file>]   (skeleton.model.json alone, pages kept)`,
        ],
        notes: [
          'a packed build repacked from its own output — skeleton.json, skeleton.atlas and the',
          'pages: every region lifted off its page, the skeleton read back (ingest --art loose),',
          'and build --pack over the lifted parts, in a work directory under the system temp',
          'directory that is removed when the command ends. Nothing reaches --out until three',
          'things are shown, each on its own line: (a) every region lifted off the new pages is',
          'pixel-identical, by name, to the same region off the input\'s (under --pack-shape',
          'polygon, a region only meshes draw over the footprint the page keeps as its own); (b) the rebuilt',
          'skeleton.json is byte-identical to the input\'s — the pack owns the atlas and the pages',
          'and none of the skeleton; (c) the gate is green. On this entry that gate is build\'s',
          'here: the model side over the document and the round trip\'s own rules restated over',
          'the emitted text, A00_ROUNDTRIP_PARSE a SKIP naming spine-core. An atlas the lift',
          'cannot read exactly is refused by name before anything is made: docs/AUTHORING.md',
          '§0.4 lists what is accepted and what is refused, and why. --keep-pages writes',
          'skeleton.model.json alone, for the atlas and pages as they stand (see repack --help).',
        ],
      },
    },
    spineFormat: true,
    usage: [
      `rigc repack <dir | skeleton.json> --out <dir> [--atlas <path>] [--page-size ${DEFAULT_PAGE_SIZE}] [--padding ${DEFAULT_PADDING}] [--page-edges pot|free] [--pack-shape rect|polygon] [--profile spine|rig-play] [--stage x,y,w,h] [--stage-box <slot>] [--accept-skeleton-differences] [--report <file>]`,
          `rigc repack <dir | skeleton.json> --out <dir> --keep-pages [--atlas <path>] [--profile spine|rig-play] [--stage x,y,w,h] [--stage-box <slot>] [--report <file>]   (skeleton.model.json alone, pages kept)`,
    ],
    flags: ['out', 'atlas', 'page-size', 'padding', 'page-edges', 'pack-shape', 'profile', 'stage', 'stage-box', 'accept-skeleton-differences', 'keep-pages', 'report'],
    refuseUndeclaredFlags(names, declared) {
      const [name] = [...names].sort();
      if (Object.hasOwn(REPACK_BUILD_FLAG_REFUSALS, name)) {
        throw new UsageError(`repack takes no --${name}: ${REPACK_BUILD_FLAG_REFUSALS[name]}`);
      }
      throw new UsageError(`repack takes no --${name}; it takes --${declared.join(', --')}`);
    },
    overrides: {
      out: {
        value: '<dir>',
        meaning:
          'the directory the repacked build is written into — skeleton.json, skeleton.atlas, skeleton.model.json and the ' +
          'pages, exactly what build --pack writes — absent or empty, and refused otherwise: a page an earlier pack wrote ' +
          'and this one does not would stay beside the new atlas with nothing naming it. Written only after the three checks',
      },
      atlas: { meaning: "the build's atlas, when it is not skeleton.atlas beside the skeleton (a skeleton.json path with several .atlas files beside it needs it)" },
    },
    notes: [
      'a packed build repacked from its own output — skeleton.json, skeleton.atlas and the',
      'pages: every region lifted off its page, the skeleton read back (ingest --art loose),',
      'and build --pack over the lifted parts with the packing flags above, which mean what',
      'they mean to build --pack (repack always packs). The work runs in a directory under the',
      'system temp directory that is removed when the command ends. Nothing reaches --out until',
      'three things are shown, each on its own line: (a) every region lifted off the new pages',
      'is pixel-identical, by name, to the same region off the input\'s (under --pack-shape',
      'polygon, a region only meshes draw over the footprint the page keeps as its own); (b) the rebuilt',
      'skeleton.json is byte-identical to the input\'s — the pack owns the atlas and the pages',
      'and none of the skeleton (--accept-skeleton-differences writes a rebuild that differs,',
      'every differing path printed); (c) build\'s gate is green. Under the settings the input was',
      'packed with, a line says the atlas and pages came back byte-identical; under others the',
      'pages differ by design and (a) is the guarantee. An atlas the lift cannot read exactly',
      '— a page scale, premultiplied alpha, a region named twice, a region off its page, a page',
      'that is missing — is refused by name before anything is made: docs/AUTHORING.md §0.4',
      'lists what is accepted and what is refused, and why. The stage line says which stage the',
      'rebuild declared and where it was read (--stage, the skeleton.model.json beside the',
      'pair, or the header\'s box).',
      '--keep-pages writes skeleton.model.json alone, for the atlas and pages as they stand (a',
      'player that reads the document beside pages already shipped): the same read, the same',
      'ingest and stage rules, then build --atlas-in over the input atlas, which writes no page.',
      '(a) the document states the atlas\'s pages and regions field for field; (b) the rebuilt',
      'skeleton.json is byte-identical to the input\'s, so spine.sha256 names the file on disk',
      '(no acceptance: a digest of another skeleton is the document it must not write); (c) the',
      'gate is green. A turned, trimmed, scaled or premultiplied page is stated as it is; a line',
      'the document has no field for is refused by name. Nothing in the three files records a',
      'texel, so a page edited after its pack is not seen: the document states placement only.',
    ],
  },
];
