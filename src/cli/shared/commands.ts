import { DEFAULT_PADDING, DEFAULT_PAGE_EDGES, DEFAULT_PAGE_SIZE } from '../../atlas.ts';
import { MAX_CANDIDATES, MIN_CANDIDATES } from '../../ballot.ts';
import { IDENTITY_CORRESPONDENCE } from '../../correspondence.ts';
import { INSPECT_DEFAULT_FPS, InspectError } from '../../inspect.ts';
import { RUNG_IDS } from '../../ladder.ts';
import { DEFAULT_SCALE_MAX, DEFAULT_SCALE_MIN } from '../../pose.ts';
import { frameSetDir, frameSetSuffix, FRAMES_SIDECAR, PROTOCOL_FPS, SETUP_POSE_DIR } from '../../render_shared.ts';
import { SHEET_PADDING, SHEET_PAGE_SIZE } from '../../sheet.ts';
import { type parseArgs, UsageError } from '../args.ts';
import { DEFAULT_BALLOT, DEFAULT_LEDGER, DEFAULT_SKILLS_DIR } from '../flag_help.ts';
import { DEFAULT_CHAINFIT_OUT, DEFAULT_POSE_OUT, readChainFitInputs, requireBallotCandidates, requireSkillsInstall } from './input-readers.ts';

// ---------------------------------------------------------------------------
// usage / per-command help
// ---------------------------------------------------------------------------

/**
 * A command whose body differs by entry (issue #1060): the body the entry that
 * links none of spine-core runs under the same name, as that entry's page
 * documents it. `runtime.for` still says what the full entry's body runs
 * through the runtime for, and the full entry's page is the command's own
 * fields, unchanged; the second entry's page takes `usage`, `flags` (the
 * command's own where this states none) and `notes` from here
 * (`entryCommands`). Registered by `../core_commands.ts`'s `CORE_ENTRY_RUNS`,
 * which only the second entry registers — `RC26` holds each body to the
 * closure of the module that registers it.
 */
interface CoreBody {
  usage: string[];
  flags?: string[];
  notes: string[];
}

export interface CommandDoc {
  name: string;
  /** One or more invocation forms, each already spelling the command name. */
  usage: string[];
  /** Flag names (into FLAG_MEANINGS/FLAG_VALUES), in display order. `--help` is appended automatically. */
  flags: string[];
  /** Preserve a command's existing diagnostic for flags outside its declaration. A return uses the shared refusal. */
  refuseUndeclaredFlags?: (names: readonly string[], declared: readonly string[], args: ReturnType<typeof parseArgs>) => void;
  /** One clause the shared refusal ends with for an undeclared flag, by flag name: where the thing asked for is done. */
  undeclaredFlagHints?: Readonly<Record<string, string>>;
  /**
   * Per-command wording for a flag whose value or meaning genuinely differs here.
   *
   * ⚠️ The default above it — one meaning per flag name, everywhere — is the rule
   * and this is the named exception to it, not a second table. What earns an entry
   * is the criterion rather than a headcount: the flag is **shared with another
   * command**, and it means something different in this one. Examples, and not an
   * inventory: `--out` is a directory of artifacts to `build`, a directory of specs
   * to `ingest`, a directory of pictures to
   * `render` and one file to `preview` and `vote`; `--fps` is the rate a frame set
   * was RECORDED at to `check`, which reads it off a sidecar, and the rate to
   * SAMPLE at to `render`, which is choosing it; `--candidate` is one artifact
   * everywhere except `vote`, which is the one command that takes several and is
   * the reason there is a ballot at all. Writing any of them as one sentence
   * covering every command would leave every command's own help less true.
   *
   * ⛔ The other side of the criterion, which is the one that keeps this from
   * becoming the second table it says it is not: a flag no other command takes has
   * nothing to differ FROM, so its wording belongs in `FLAG_MEANINGS` /
   * `FLAG_VALUES` in `../flag_help.ts` and an entry here for it buys only a second place to look.
   * Both halves are read off `--help` by `CLI71` in `selftest.ts`, which is why
   * this sentence no longer counts anything: it said *"three"* where #605 counted
   * nine, and nothing had ever compared the two.
   */
  overrides?: Record<string, { value?: string; meaning?: string }>;
  /**
   * Lines printed under the flag table: what this command's own figures mean.
   *
   * ⚠️ Not a second place to describe a flag. It exists for what is true of the
   * **command** and of no flag it takes — and the case that earned it is issue
   * #678: `pose` and `chainfit` each say *"it is a reporting threshold, not a
   * pass bar"* on the flag that carries their threshold, and `check` has no such
   * flag, so its page said nothing at all about whether any of its figures is a
   * bar to beat. An agent reading `slot drift worst 3.7 px` off a correct rig had
   * no page to consult and no exit code to read it in.
   */
  notes?: string[];
  /**
   * What the command's body reaches of spine-core, as data (issue #1052):
   * `false` when nothing — it runs in an entry that links none of the runtime
   * (`cli_core.ts`) — and otherwise what it runs through the runtime for,
   * which is what that entry says when it refuses the command. ⚠️ Not a
   * claim anybody keeps by hand: `RC26` in `selftest.ts` derives it from the
   * import graph of the module whose bodies register the command, and a
   * mark that disagrees with the graph is red by name.
   *
   * `rerunsTheGate` marks a command whose body re-runs the gate `build` ran
   * before it wrote (`validate`): refused by the entry that links none of the
   * runtime and pointed at a rigc build, its refusal says that gate already
   * ran (`gatedOnWrite`, issue #1097).
   */
  runtime: false | { for: string; core?: CoreBody; rerunsTheGate?: true };
  /**
   * Whether the command exists for the Spine format — reads, writes, compares
   * or embeds Spine skeleton data as the whole of what it does with it — so
   * the commands that are Spine's without being the runtime's (`ingest`,
   * `diff`) can be moved to another side in one place.
   */
  spineFormat: boolean;
  /** The command's delegate owns its flags and help. */
  delegateFlags?: true;
  /**
   * A command whose body is another package's bin (issue #1457): the dispatch
   * hands it every argument after the name untouched — nothing is parsed as a
   * flag, `--help` included, so its page is the delegate's own — and the
   * delegate's exit code is the command's. `flags` is empty for that reason:
   * rigc documents no flag of a program it does not own. A control that reads
   * a command's flag table off `--help` reads it off the commands without this.
   *
   * `bareTarget` and `subcommands` (issue #1486): a first argument that is none
   * of `subcommands` and does not start with `-` is a target, handed over as
   * `<bareTarget> <target> …` — the one rewrite the launcher makes.
   */
  delegate?: { package: string; bin: string; bareTarget?: string; subcommands?: readonly string[] };
}

const ATTACHMENT_SETS_HINT = 'attachment sets are applied by the player (@rig-c/play, setSets), and a sheet for a set is rendered there';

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

export const COMMANDS: CommandDoc[] = [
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
  {
    name: 'diff',
    runtime: false,
    spineFormat: true,
    usage: ['rigc diff <candidate.json> <reference.json> [--as <candidate>=<reference>]… [--json <out>]'],
    flags: ['as', 'json'],
    overrides: {
      as: {
        value: '<candidate>=<reference>',
        meaning:
          'pair a candidate animation with a reference one, so the name-agnostic `animations` block can be ' +
          'measured over shots the two files call different things. Repeatable, one pair each. An INPUT and never ' +
          'derived: two skeletons cannot say which of their shots are the same shot. Without it the block appears ' +
          'only when each side has exactly one animation, which pairs by position, and is otherwise absent rather ' +
          'than guessed',
      },
    },
    notes: [
      'the `animations` block reads two figures once something has paired the shots, exactly as',
      '`bones` and `slots` do: name-matched, where `names` lives, and name-agnostic over the pair.',
      'A candidate that followed a brief withholding the animation name reads `count` 1/1 and 0.000',
      'on every other name-matched measure — including `duration` and `key_counts` it may have got',
      'exactly right — so read the pair and not the section mean.',
    ],
  },
  {
    name: 'check',
    runtime: false,
    spineFormat: false,
    usage: ['rigc check --candidate <dir | skeleton.json> --frames <dir> [flags]'],
    flags: ['candidate', 'frames', 'atlas', 'texture-from', 'fps', 'viewport', 'framing', 'as', 'skin', 'poser', 'all-frames', 'json', 'out'],
    overrides: {
      skin: {
        meaning:
          'pose the CANDIDATE under this skin, by the name it declares. Without it no skin is set and the ' +
          'default skin alone is compared, which for a multi-skin rig is a comparison that can see none of the ' +
          'contested art. The frames are checked back: a set whose frames.json records a different skin is ' +
          'REFUSED by name, and one that records none says so in the report rather than pretending to agree',
      },
      out: {
        value: '<dir>',
        meaning:
          'also write the PICTURE each listed frame\'s figures came from, as <dir>/<set>/f####.png: reference, ' +
          'candidate, difference and overlay side by side at the comparison grid\'s native size, with the table\'s ' +
          'figures burned in and one row per slot under them, beside a frames.json that says what they are pictures ' +
          'of. The frames are the ones the table lists, so --all-frames writes every compared one. Each <dir>/<set>/ ' +
          'is cleared first; a file at <dir>, or a directory that is or holds --frames, is refused. See ' +
          'docs/AUTHORING.md §9.2.1',
      },
    },
    notes: [
      'every figure here is a reporting threshold, not a pass bar. Nothing in this report',
      'grades, no number has to beat anything, and the exit code says only whether the',
      'comparison could be MADE: 0 when it ran — including the build with every easing',
      'reversed, which is the defect this command exists for — 1 when it could not (frames',
      'that are not there, a skin the frames do not record, a candidate that will not load),',
      '2 on the flags.',
      '',
      'So read a figure against a floor you measured yourself: render the first green build',
      'and keep its frames, then check every later build against them. The identity run of',
      'that pair is the floor, and it is not zero — docs/AUTHORING.md §9.2 states it, what',
      'it comes from, and which column separates a wrong curve from a moved key.',
    ],
  },
  {
    name: 'bench',
    runtime: { for: 'the gate runs before anything is measured, and --bones poses the rung\'s reference skeletons through it' },
    spineFormat: false,
    usage: [`rigc bench <${RUNG_IDS.join(' | ')}> --candidate <dir | skeleton.json> [--frames <dir>] [flags]`],
    flags: ['candidate', 'atlas', 'frames', 'profile', 'bones', 'all-frames', 'all-bones', 'json', 'texture-from', 'fps', 'viewport', 'framing', 'as', 'skin', 'poser'],
    notes: ['The comparison options apply to --frames. --fps sets the rate for a reference set without a frames.json sidecar.'],
    overrides: {
      poser: { meaning: 'which implementation poses the candidate for --frames (core or spine); defaults and fallbacks are the same as in check --help' },
      bones: {
        meaning:
          'also run the stage-3 per-frame bone world-transform distance against each of the rung\'s reference ' +
          `skeletons, with this correspondence (or \`identity\`), at ${PROTOCOL_FPS} fps. Reports; gates nothing — ` +
          'for another sampling rate call `rigc bonedist` directly, where --fps means only that',
      },
    },
  },
  {
    name: 'bonedist',
    runtime: { for: 'it poses both skeletons through it, by design' },
    spineFormat: false,
    usage: [
      `rigc bonedist --candidate <dir | skeleton.json> --reference <dir | skeleton.json> --bones <path | ${IDENTITY_CORRESPONDENCE}> [--fps ${PROTOCOL_FPS}] [--all-bones] [--json <out>]`,
    ],
    flags: ['candidate', 'atlas', 'reference', 'reference-atlas', 'bones', 'fps', 'all-bones', 'json'],
    overrides: {
      fps: { meaning: `the rate both skeletons are sampled at, from t=0 over their own durations (default ${PROTOCOL_FPS})` },
    },
  },
  {
    name: 'render',
    runtime: false,
    spineFormat: false,
    usage: [
      'rigc render --candidate <dir | skeleton.json> [--animation <name>] [--skin <name>] [--fps 12] [--max 256] [--geometry] [--folds] [--extremes | --extremes-only] [--poser core|spine] [--out render/]',
      'rigc render … --frames-at <i[,j…]>   (write only selected f####.png frames, with the full run\'s framing and pose schedule)',
      'rigc render … --slot <name[,name…]> | --hide <name[,name…]>   (a subset of the slots, on the whole rig\'s grid)',
      'rigc render … --environment <schedule.json>   (the wind and gravity the physics answers, in time)',
      'rigc render … --preroll <n>   (n whole loops walked on a looping track first, so the loop recorded has its physics warm)',
      'rigc render … --pass-through <cloth>:<leg>[,…]   (the frames where a cloth drawn over a leg passes through it)',
      'rigc render … --seam <slot>:<slot>[,…]   (joint gaps, visible ghosts and each named slot’s background exposure)',
      'rigc render … --parallax <dial>   (geometry reading on the named dial, model/core only)',
      'rigc render … --overlaps   (which slot each frame drew over which, by name, with an outline plate)',
      'rigc render … --angle-range <bone>:<relative-to>[,…]   (how far a bone turns against another, per animation)',
      'rigc render … --viewport <x,y,w,h> | --viewport-from <frames.json>   (a box given, not fitted: two renders on one pixel grid)',
      'rigc render … --sheet [--sheet-format json-hash] [--page-edges pot|free]   (deterministic sprite sheets + JSON hash table + sheet-manifest.json per set)',
    ],
    flags: ['candidate', 'atlas', 'animation', 'skin', 'slot', 'hide', 'fps', 'max', 'frames-at', 'viewport', 'viewport-from', 'geometry', 'folds', 'extremes', 'extremes-only', 'parallax', 'pass-through', 'seam', 'seam-cells', 'overlaps', 'angle-range', 'sheet', 'sheet-format', 'page-edges', 'environment', 'preroll', 'loop-seam', 'loop-seam-bar', 'loop-seam-cap', 'physics', 'boundary-from', 'poser', 'out'],
    undeclaredFlagHints: { set: ATTACHMENT_SETS_HINT, sets: ATTACHMENT_SETS_HINT },
    overrides: {
      'page-edges': {
        meaning:
          `what each sprite sheet page's edges may be, --sheet only (default ${DEFAULT_PAGE_EDGES}, max edge ${SHEET_PAGE_SIZE}, padding ${SHEET_PADDING}): ` +
          'pot is a power of two on both; free chooses the smallest-area rectangle up to the max edge that holds the trimmed frames',
      },
      out: {
        value: '<dir>',
        meaning:
          'directory to write the frame series into (default `render/`). Each render set is a directory under it, named by the rate (see --fps): one per animation, ' +
          `\`<anim>${frameSetSuffix(PROTOCOL_FPS)}/\` at the default, \`<anim>${frameSetSuffix(24).split('24').join('<fps>')}/\` at any other — ` +
          `\`--fps 24\` writes \`<anim>${frameSetSuffix(24)}/\`, and the default ${PROTOCOL_FPS} writes \`<anim>${frameSetSuffix(PROTOCOL_FPS)}/\`; ` +
          'a name a folder cannot hold is spelled as one — each character outside `[A-Za-z0-9_@+.-]`, and a final `.`, becomes `~` and four hex digits, ' +
          `so \`a:turn\` writes \`${frameSetDir('a:turn', PROTOCOL_FPS)}/\` — and two names one case-insensitive filesystem would make one folder of, ` +
          'such as `Idle` and `idle`, are refused by name before anything is written; ' +
          `a rig with no animation writes one setup-pose set, \`${frameSetDir(SETUP_POSE_DIR, PROTOCOL_FPS)}/\` at the default and ` +
          `\`${frameSetDir(SETUP_POSE_DIR, 24).split('24').join('<fps>')}/\` at any other — \`--fps 24\` writes \`${frameSetDir(SETUP_POSE_DIR, 24)}/\` — ` +
          `which ${FRAMES_SIDECAR} records with \`animation: null\`. ` +
          `The line printed for each set ends in the directory it wrote, and ${FRAMES_SIDECAR} beside the sets names each under \`sets[].dir\` — ` +
          'read the folder from there rather than rebuilding it from the animation\'s name',
      },
      fps: {
        meaning:
          `frames per second to sample the animation at (default ${PROTOCOL_FPS}). A set drawn at any rate but the default is written to ` +
          '`<anim>@<fps>fps/` rather than `<anim>/`, so two rates sit side by side: `--fps 24` writes `<anim>@24fps/`, and the default 12 writes `<anim>/`',
      },
      viewport: {
        meaning:
          'draw every frame over this world box, y up — x,y its bottom-left corner, the numbers frames.json\'s `viewport` records — ' +
          'instead of the box fitted to the rig; its pixel size follows from --max. A slot that reaches past the box is named by set and ' +
          'frame, with how far and on which side: what lies past it is not drawn, since each frame is the box. frames.json records that ' +
          'the box was given, and those slots, under `pinned`. Not with --viewport-from',
      },
    },
  },
  {
    name: 'texture-scale',
    runtime: false,
    spineFormat: false,
    usage: ['rigc texture-scale --candidate <dir | skeleton.json> [--skin <name>] [--fps 60] [--poser core|spine] [--json <out>]'],
    flags: ['candidate', 'atlas', 'skin', 'fps', 'poser', 'json'],
    refuseUndeclaredFlags(names) {
      throw new UsageError(`texture-scale takes no --${names.join(', --')}; use texture-scale --help`);
    },
    overrides: {
      fps: { meaning: 'sample setup and every animation at this rate (default 60), also including float32 key times, key-interval midpoints and endpoints; reports sampled minima, never continuous extrema' },
      json: { meaning: 'write the report outside the candidate directory; an existing file is replaced only if it is a rigc-texture-scale/1 report' },
    },
    notes: ['REGION_TEXTURE_MINIFIED is a warning only: smallest singular value of texture-pixel to world map < 0.5. Names the region, texture size and sampled minimum with animation/time. Skips unselected, transparent and fully clipped regions; no occlusion or consumer camera test. Never changes a build. See docs/AUTHORING.md, Texture scale.'],
  },
  {
    name: 'inspect',
    runtime: false,
    spineFormat: false,
    usage: [
      'rigc inspect --candidate <dir | skeleton.json> [--show art,bones,…] [--dim] [--max 256] [--poser core|spine] [--out inspect.png]   (the setup pose)',
      'rigc inspect … --animation <name> --at <s[,s…]> [--fps 12] [--skin <name>]   (one time, or a sheet of several on one grid)',
      'rigc inspect … --zoom <bone|slot|folds>[:<pad>] | --viewport <x,y,w,h>   (a box, in world units)',
      "rigc inspect … --bone 'bang_*' --hide-bone '*_ctl'   (which bones bones, axes and names draw)",
      'rigc inspect … --overlay-slot neck --hide-overlay-slot <glob>   (which slots mesh, hull, weights, density, folds and slots draw; the art stays whole)',
      'rigc inspect … --compare <dir | skeleton.json>   (a second build beside the first, on one transform)',
    ],
    flags: ['candidate', 'atlas', 'show', 'dim', 'animation', 'at', 'fps', 'skin', 'zoom', 'viewport', 'bone', 'hide-bone', 'overlay-slot', 'hide-overlay-slot', 'compare', 'max', 'poser', 'out'],
    refuseUndeclaredFlags(names, declared) {
      throw new InspectError(`inspect takes no --${names.join(', --')}; it takes --${declared.join(', --')}`);
    },
    overrides: {
      animation: { meaning: 'the animation --at reads its times from (default: the setup pose, with no --at)' },
      fps: { meaning: `the frame grid --at is read on, which is the grid \`render --fps\` draws (default ${INSPECT_DEFAULT_FPS})` },
      viewport: { meaning: 'frame the picture to this world box, y up — x,y its bottom-left corner — instead of render\'s framing of the whole rig' },
      out: {
        value: '<file.png>',
        meaning:
          'the picture to write (default `inspect.png`; a directory means that name in it), and beside it the legend, the same ' +
          'path with .json for .png: the world-to-pixel transform both ways, what each colour means, and every bone\'s origin ' +
          'and tip in world units and in pixels',
      },
    },
    notes: [
      'inspect draws one moment of the build for an agent to read, and its legend says',
      'where every mark is in world units and in pixels. It poses through the poser',
      'render would pose the candidate with, and the poser line says which. Without',
      '--zoom or --viewport the picture is framed as render frames the build, so its',
      'art is render\'s frame at the same time and --max. Nothing in it is a score.',
    ],
  },
  {
    name: 'preview',
    runtime: { for: "its gate line is the round trip's, and it names the pages it embeds through spine-core's atlas reader" },
    spineFormat: true,
    usage: ['rigc preview --candidate <dir | skeleton.json> [--candidate <another> …] [--animation <name>] [--out preview.html]'],
    flags: ['candidate', 'atlas', 'animation', 'out'],
    refuseUndeclaredFlags(names, _declared, { flags }) {
      for (const flag of ['slot', 'hide']) {
        if (names.includes(flag)) {
          throw new UsageError(
            `preview takes no --${flag}: the Spine Web Player draws what the skeleton draws. A subset of the slots is ` +
              `\`rigc render --${flag} ${flags[flag]}\`, on the whole rig's grid`,
          );
        }
      }
    },
    overrides: {
      candidate: {
        value: '<dir|skeleton.json>',
        meaning:
          'a compiled skeleton: a directory holding skeleton.json + skeleton.atlas, or a skeleton.json path. Repeat it ' +
          'for one page with a pane per candidate, in the order given; the same skeleton twice is refused. Each ' +
          'header carries the line `rigc validate <dir>` prints for that candidate, measured when the page is written',
      },
      atlas: { meaning: "the candidate's atlas, when it is not beside the skeleton — one candidate only" },
      animation: {
        meaning:
          "the animation to start on (default: each candidate's own first). With several candidates every one of " +
          'them must have it, or the run is refused naming the one that does not',
      },
      out: {
        value: '<file>',
        meaning: 'the .html file to write (default `preview.html`); a directory means "the default name in here"',
      },
    },
  },
  {
    name: 'pose',
    runtime: false,
    spineFormat: false,
    usage: [
      `rigc pose --images <dir> --frame <path> [--scale ${DEFAULT_SCALE_MIN},${DEFAULT_SCALE_MAX}] [--rotation -180,180] [--out ${DEFAULT_POSE_OUT}]`,
    ],
    flags: ['images', 'frame', 'scale', 'rotation', 'max-residual', 'out'],
    overrides: {
      images: { value: '<dir>', meaning: 'the loose part PNGs to place; every `.png` in it is a part, in name order' },
      out: {
        value: '<file>',
        meaning: `the .json report to write (default \`${DEFAULT_POSE_OUT}\`); a directory means "the default name in here"`,
      },
    },
  },
  {
    name: 'chainfit',
    runtime: false,
    spineFormat: false,
    usage: [
      `rigc chainfit --candidate <dir | skeleton.json> --images <dir> --frame <path> [--anchor pose.json] [--out ${DEFAULT_CHAINFIT_OUT}]`,
    ],
    flags: [
      'candidate',
      'images',
      'frame',
      'anchor',
      'hinge',
      'stretch',
      'min-visible',
      'max-residual',
      'passes',
      'anchor-residual',
      'inward-lever',
      'scale',
      'rotation',
      'out',
    ],
    refuseUndeclaredFlags(names, _declared, { flags }) {
      if (!names.includes('atlas')) return;
      readChainFitInputs(flags);
      throw new UsageError(
        'chainfit reads no atlas: the part art comes from --images, one PNG per attachment image name, and the ' +
          'skeleton is all it needs of the candidate. Drop --atlas',
      );
    },
    overrides: {
      images: {
        value: '<dir>',
        meaning:
          "where each attachment's image name resolves to a loose PNG. ⚠️ NOT a part list the way `pose --images` " +
          'is one — the candidate decides what the parts are, so extra PNGs in here are simply unused and a name ' +
          'the directory lacks is refused by name',
      },
      scale: {
        meaning:
          'the scale window the INTERNAL anchor pass searches, as frame pixels per part pixel (default ' +
          `\`${DEFAULT_SCALE_MIN},${DEFAULT_SCALE_MAX}\`). Refused together with --anchor, which means there is no internal pass`,
      },
      rotation: {
        meaning:
          'the rotation window the INTERNAL anchor pass searches, in screen degrees (default `-180,180`). Refused ' +
          'together with --anchor — the chains\' own window is --hinge',
      },
      out: {
        value: '<file>',
        meaning: `the .json report to write (default \`${DEFAULT_CHAINFIT_OUT}\`); a directory means "the default name in here"`,
      },
    },
  },
  {
    name: 'vote',
    runtime: { for: "it names each candidate's pages through spine-core's atlas reader, as preview does" },
    spineFormat: true,
    usage: [
      `rigc vote --candidate <dir | skeleton.json> --candidate <…> [--candidate …] [--animation <name>] [--out ${DEFAULT_BALLOT}]`,
      `rigc vote --record <result.json> [--ballot ${DEFAULT_BALLOT}] [--ledger ${DEFAULT_LEDGER}] [--again]`,
    ],
    flags: ['candidate', 'animation', 'out', 'record', 'ballot', 'ledger', 'again'],
    refuseUndeclaredFlags(names, _declared, { flags, lists }) {
      if (!names.includes('atlas') || flags.record !== undefined) return;
      requireBallotCandidates(lists.candidate?.length ?? 0);
      throw new UsageError(
        "--atlas names one atlas and a ballot has several candidates; each one's atlas has to sit beside its skeleton",
      );
    },
    overrides: {
      candidate: {
        value: '<dir|skeleton.json>',
        meaning: `repeat it ${MIN_CANDIDATES}–${MAX_CANDIDATES} times — one compiled artifact per pane, labelled A, B, C, D in the order given`,
      },
      animation: {
        meaning:
          'the one animation every pane plays (default: the first of candidate A). A candidate that does not have ' +
          'it is refused — two panes playing two animations is not a comparison',
      },
      out: {
        value: '<file>',
        meaning: `the .html ballot to write (default \`${DEFAULT_BALLOT}\`); a directory means "the default name in here"`,
      },
    },
  },
  {
    name: 'guide',
    runtime: false,
    spineFormat: false,
    usage: [
      'rigc guide <RULE>             (the guide\'s row for the rule a failure line names — the line ends with this command)',
      'rigc guide §<n> | §<n>.<m> | §<n>.<m>.<k> [--all]    (a section\'s own prose and subsection index; --all includes their bodies)',
    ],
    flags: ['all'],
    refuseUndeclaredFlags(names) {
      throw new UsageError(`guide takes only --all, and ${names.map((f) => `--${f}`).join(', ')} was given — name one rule or one §section`);
    },
    notes: [
      'guide reads the docs/AUTHORING.md this command ships with, at the moment it runs, and',
      'prints a slice of it — the row(s) whose first cell names the rule, each under the',
      'file, section and heading it sits in, or a section\'s heading, own prose and child index.',
      '§<n> is ## <n>., §<n>.<m> the m-th ### under it, §<n>.<m>.<k> the k-th #### under that.',
      '--all includes the subsection bodies; a leaf prints its full text either way. The',
      'header and index sizes describe full ledger spans. --all with a rule is refused.',
      'An ingest finding',
      'code\'s row lives in docs/INGEST.md\'s finding-code table, and its answer names that',
      'file. A name the guide does not have is refused with the nearest real names, exit 1.',
    ],
  },
  {
    name: 'skills',
    runtime: false,
    spineFormat: false,
    usage: [`rigc skills install [--dir ${DEFAULT_SKILLS_DIR}] [--copy]   (every skill this package and any installed rig-c package ship, where an agent host looks)`],
    flags: ['dir', 'copy'],
    refuseUndeclaredFlags(names, declared, { positional }) {
      requireSkillsInstall(positional);
      throw new UsageError(
        `skills install takes ${declared.map((flag) => `--${flag}`).join(' and ')}; ` +
          `${names.map((flag) => `--${flag}`).join(', ')} is not one of them`,
      );
    },
    notes: [
      'scans the skills/ directory of the package this command runs from and every',
      'node_modules/@rig-c/*/skills/<name>/SKILL.md and rig-c alias package (resolving by',
      'realpathSync into @rig-c/* or declaring a github.com/rig-c/ repository in',
      'package.json, never by directory name alone) reachable',
      'from the project\'s node_modules (never a loose skills/ in the working directory),',
      'reporting which package each skill came from. An alias or symlink that resolves',
      '(realpathSync) to the same skill folder is deduplicated; two copies of the same',
      'product (rig-c ↔ @rig-c/core, rig-<name> ↔ @rig-c/<name>) choose the project\'s',
      'node_modules copy first and the scoped package over the alias, printing which copy',
      'was chosen; two different products shipping the same skill name refuse the call',
      'naming both sources and write nothing. Each skill becomes <dir>/<name>: a relative',
      'symlink into that folder, or with --copy a copy of it (use `bunx @rig-c/core skills',
      'install --copy` in a project without @rig-c/core installed so no link points into a',
      'temporary .bunx cache). An entry already there that is not a link to the same folder',
      '— or, with --copy, not the same bytes — is refused by name, exit 1, and nothing is',
      'written; a run over only what this command made has nothing to do and exits 0. Codex,',
      'Gemini CLI and Antigravity read',
      `<workspace>/${DEFAULT_SKILLS_DIR}; Claude Code installs the plugin instead (README,`,
      '"Install it into your agent").',
    ],
  },
  {
    name: 'review',
    runtime: false,
    spineFormat: false,
    delegateFlags: true,
    // rig-review's own first words: every one of them, `--help`, `-h` and `--` (rig-review's way to its legacy bare
    // form) pass through; anything else first is a build directory, handed over as `open <dir>` (issue #1486).
    delegate: { package: '@rig-c/review', bin: 'rig-review', bareTarget: 'open', subcommands: ['open', 'check', 'feedback', 'control', 'strip', 'compare'] },
    usage: [
      "rigc review <dir> [--reference <video>] [--animation <name>] [--compare <dir>]   (rig-review open <dir> …: prints a loopback URL to give a person)",
      "rigc review open|check|feedback|control|strip|compare|--help …   (@rig-c/review's rig-review, installed beside: every argument handed over untouched, its stdout and exit code returned; rigc never installs it)",
    ],
    flags: [],
  },
];

/** Every command's name, in the order the usage lists them — what the full entry dispatches over. */
export const KNOWN_COMMANDS = COMMANDS.map((c) => c.name);

/**
 * The commands an entry runs, as its page documents them: every documented
 * one, or — linking nothing of the runtime — those whose `runtime` is `false`
 * and those with a body of their own there (`runtime.core`, issue #1060),
 * documented by that body.
 */
export function entryCommands(linksRuntime: boolean): CommandDoc[] {
  if (linksRuntime) return COMMANDS;
  return COMMANDS.flatMap((doc): CommandDoc[] => {
    if (doc.runtime === false) return [doc];
    const core = doc.runtime.core;
    return core === undefined ? [] : [{ ...doc, usage: core.usage, flags: core.flags ?? doc.flags, notes: core.notes }];
  });
}
