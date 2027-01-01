import { IDENTITY_CORRESPONDENCE } from '../../../correspondence.ts';
import { RUNG_IDS } from '../../../ladder.ts';
import { PROTOCOL_FPS } from '../../../render_shared.ts';
import type { CommandDoc } from './contract.ts';

export const COMPARISON_COMMANDS: CommandDoc[] = [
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
];
