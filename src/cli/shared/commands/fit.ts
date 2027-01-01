import { DEFAULT_SCALE_MAX, DEFAULT_SCALE_MIN } from '../../../pose.ts';
import { UsageError } from '../../args.ts';
import { DEFAULT_CHAINFIT_OUT, DEFAULT_POSE_OUT, readChainFitInputs } from '../input-readers.ts';
import type { CommandDoc } from './contract.ts';

export const FIT_COMMANDS: CommandDoc[] = [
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
];
