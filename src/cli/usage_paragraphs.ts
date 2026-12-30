import { DEFAULT_SKILLS_DIR } from './flag_help.ts';

/**
 * The usage's paragraphs under the invocation lines, each with the commands it
 * is about (issue #1052): an entry prints a paragraph only when every command
 * it names is one the entry runs, so `cli_core.ts`'s page says nothing about a
 * command it does not have, and `cli.ts`'s — which runs every one — is the
 * page it always was, byte for byte. The `--cuts` paragraph is about a flag
 * rather than a command, and is printed wherever a command takes it. The
 * `--profile` paragraph states each profile's rule count, which only the
 * validator knows (`CliEntry.profileRules`).
 */
export const USAGE_PARAGRAPHS: ReadonlyArray<{ about: readonly string[] | { flag: string }; lines: (rules: (profile: 'spine' | 'rig-play') => number) => string[] }> = [
  {
    about: ['build', 'validate', 'bench'],
    lines: (rules) => [
      'build, validate and bench take --profile spine|rig-play:',
      '  spine       is this valid Spine 4.3 that any runtime plays correctly?',
      `              THE DEFAULT — ${rules('spine')} rules, and the question the output answers when`,
      '              you import it into the Spine editor.',
      '  rig-play    the above, plus this project\'s renderer and archetype policy:',
      `              all ${rules('rig-play')} rules, opt-in. Those extra ` +
        `${rules('rig-play') - rules('spine')} fire on real, correct,`,
      '              editor-produced Spine data, so they are somebody\'s policy rather',
      '              than anybody\'s validity.',
      '',
      'Every report names the profile that judged it and lists, on PROF lines, the',
      'rules that profile left out.',
    ],
  },
  {
    about: ['repack'],
    lines: () => [
      'repack takes a packed build whose parts were not kept — skeleton.json, skeleton.atlas and',
      'the pages — and packs it again under build --pack\'s packing flags, so a packer',
      'improvement reaches a build without its parts:',
      '  rigc repack build/ --out build.free/ --page-edges free --pack-shape polygon',
      'It writes only after every region is shown pixel-identical, the skeleton byte-identical',
      'and the gate green, and refuses by name an atlas it cannot lift exactly. See',
      '`rigc repack --help`.',
    ],
  },
  {
    about: ['check'],
    lines: () => [
      'check renders the candidate onto the reference frames\' own pixel grid, fitting it',
      'there by its own drawn pixels, and compares. It reads the frames and never the',
      'reference skeleton, so it belongs INSIDE an authoring loop — the validator cannot',
      'see a wrong animation and this can. See `rigc check --help` for its flags.',
    ],
  },
  {
    about: ['render', 'preview'],
    lines: () => [
      'render and preview are how you LOOK at a build, and they need no reference at all:',
      '  rigc render  --candidate <the dir build --out wrote>    PNG frames + a contact sheet',
      '  rigc preview --candidate <the same dir>                 one .html file that plays it',
      'A rig with its head off its torso passes the gate and steps cleanly — the offsets',
      'are the ones you asked for — so looking is the only thing that catches it. render',
      'draws with rigc\'s own rasteriser; preview embeds the artifact in a page that plays',
      'it in the official Spine Web Player, which is also the interop proof.',
    ],
  },
  {
    about: ['ingest'],
    lines: () => [
      'ingest runs build backwards: it reads a Spine 4.3 skeleton.json and writes the rig',
      'spec and motion spec that rebuild it, so an existing skeleton becomes a starting',
      'point instead of something to retype:',
      '  rigc ingest hero.json --out specs/ --images parts/         rig.json + motion.json',
      'The contract is an equality, not a rulebook: build(ingest(x)) is x, byte for byte.',
      'It reads the skeleton and nothing else — no .spine project, no binary .skel, no',
      'atlas — so how the spec reaches the art is the caller\'s (--art) and is not guessed.',
      'A setup stage the skeleton states is read; one it does not state is carried as',
      'absent, and --stage is how a caller adds a box to such a file — beside a box the',
      'file states, the flag is refused rather than ignored. --images <dir> WRITES the rig',
      'spec\'s own images directory, relative to --out, so the rebuild needs no flag.',
      'Everything the spec format cannot hold is printed as a named finding and',
      'exits non-zero, with both files still written, because a spec plus a list of what',
      'is missing from it beats no spec at all.',
    ],
  },
  {
    about: ['split'],
    lines: () => [
      "split answers the refusal a mesh of several pieces meets at compile — the triangles'",
      'outline is not one closed loop — with one mesh per piece, its uvs, weights, triangles',
      'and deform keys renumbered, written beside the specs and never over them:',
      '  rigc split --rig rig.json --motion motion.json --slot legs --out split/',
      'Build what it wrote. See `rigc split --help`.',
    ],
  },
  {
    about: ['pose'],
    lines: () => [
      'pose runs the other way round from everything above: it reads a picture you already',
      'have — one key pose — and reports where each loose part PNG sits in it (x, y, rotation,',
      'scale) so an agent can state those poses in a spec by construction:',
      '  rigc pose --images parts/ --frame poseA.png       pose.json, one entry per part',
      'It grades nothing and no pass bar attaches to its numbers. The residual is a trust',
      'signal, and where two placements are equally good it reports BOTH rather than picking —',
      'two identical limbs look exactly like that. A part that matches nowhere, a part the',
      'canvas cannot contain and a part whose rotation is a free degree of freedom are each',
      'named as such. See `rigc pose --help`.',
    ],
  },
  {
    about: ['pose', 'chainfit'],
    lines: () => [
      'chainfit reads the half of that picture pose refuses. It is the same question with',
      'one more input — the candidate rig — and that input buys two things: draw order, so',
      'the pixels another part covers are EXCLUDED from a part\'s residual instead of',
      'charged to it, and hierarchy, so a child of a placed bone is searched over one hinge',
      'instead of four degrees of freedom:',
      '  rigc chainfit --candidate build/ --images parts/ --frame poseA.png',
      'Every residual is over the part\'s VISIBLE pixels and comes with the `visibleShare` it',
      'was computed on, so a mostly-hidden answer carries its own uncertainty. It grades',
      'nothing either: a part too far behind the others is refused by the visibility floor,',
      'a limb with no trusted part on it or above it is refused `no-anchor`, and two hinge',
      'answers that explain the picture equally well are both reported. See',
      '`rigc chainfit --help`.',
    ],
  },
  {
    about: ['preview', 'vote'],
    lines: () => [
      'vote is the same page with two to four builds in it and an answer coming back:',
      '  rigc vote --candidate <build A> --candidate <build B>   ballot.html, panes labelled A and B',
      '  rigc vote --record vote-<id>.json --ballot ballot.html  check it, append it to votes.jsonl',
      'Reach for it where the instruments have run out — a choice with no reference behind',
      'it, two fits that measure the same. The panes carry no paths, a tie is a recorded',
      'answer rather than a missing one, and a result whose hashes are not the ballot\'s is',
      'refused by name instead of appended.',
    ],
  },
  {
    about: ['skills'],
    lines: () => [
      'skills install puts the agent skills this package and every installed @rig-c/* or',
      'alias package ship where an agent host looks for them, since none reads node_modules:',
      `  rigc skills install               relative links in ${DEFAULT_SKILLS_DIR}, which Codex, Gemini CLI`,
      '                                    and Antigravity read; --copy writes the folders instead',
      'Two copies of the same product choose the project copy first and the scoped package',
      'over the alias; an entry already there that this command did not make, or a duplicate',
      'skill name across two different products, is refused by name and nothing is written.',
      'See `rigc skills --help`.',
    ],
  },
  {
    about: { flag: 'cuts' },
    lines: () => [
      'a cuts.json is { "<name>": { "rig": "...", "motion": "...", "out": "...",',
      '                             "manifest": "..." (optional) } }, with every path',
      'resolved relative to the cuts.json file itself.',

    ],
  },
];
