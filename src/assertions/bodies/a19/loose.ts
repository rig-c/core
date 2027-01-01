import type { Plate } from '../../../../tools/plate.ts';
import { colourTypeName, type PngInfo } from '../../../png.ts';
import { readAlpha } from './texels.ts';

/** The header can rule out alpha without a decode; otherwise the file's texels decide (#215, #777). */
export function looseAlpha(
  name: string,
  info: PngInfo,
  decode: () => Plate | null,
  exemption: string,
  fail: (detail: string) => void,
): void {
  // The header is the FAST NEGATIVE and only that (#215's rule, unchanged):
  // a colour type 0, 2 or 3 file with no tRNS chunk has nowhere to keep a
  // transparent texel, so it is refused without opening it.
  if (!info.hasTransparency) {
    fail(
      `part image "${name}" cannot be transparent anywhere: it is colour type ${info.colourType} ` +
        `(${colourTypeName(info.colourType)}) with no tRNS chunk, so it would paint a solid rectangle over ` +
        'whatever is drawn behind it. Re-export it with transparency — as RGBA, or as an indexed or greyscale ' +
        `PNG that keeps its tRNS chunk. ${exemption} This is renderer policy, and it belongs to --profile ` +
        'rig-play: the default --profile spine does not run this check.',
    );
    return;
  }
  const plate = decode();
  if (plate === null || readAlpha(plate, 0, 0, plate.width, plate.height) === null) return;
  const holds = info.hasAlpha
    ? `colour type ${info.colourType} (${colourTypeName(info.colourType)}) carries an alpha channel`
    : `colour type ${info.colourType} (${colourTypeName(info.colourType)}) carries a tRNS chunk`;
  fail(
    `part image "${name}" is opaque in every one of its ${plate.width}x${plate.height} texels, so it ` +
      `would paint a solid rectangle over whatever is drawn behind it: its file can hold transparency — ${holds} ` +
      '— and no texel uses it. Re-export the part with the transparency it is meant to have. ' +
      `${exemption} This is renderer policy, and it belongs to --profile rig-play: the default --profile ` +
      'spine does not run this check.',
  );
}
