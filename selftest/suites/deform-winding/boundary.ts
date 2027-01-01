import { CoreInputError } from '../../../src/core/index.ts';
import { skeletonDataFromText, surveyDeformKeys } from '../../../src/deformmeasure.ts';
import { runDialBoundaryControls } from './dial-boundary.ts';
import type { Say } from './fold-controls.ts';

const atlas = 'page.png\nsize: 16,16\npaper\nbounds: 0,0,16,16\n';

function surveyTriangle(placeholder: string, offset: string) {
  const skeleton = JSON.stringify({
    skeleton: { spine: '4.3.0' },
    bones: [{ name: 'root' }],
    slots: [{ name: 'slot', bone: 'root', attachment: placeholder }],
    skins: [{ name: 'suit', attachments: { slot: {
      [placeholder]: {
        type: 'mesh', name: 'leaf', path: 'paper', hull: 3,
        uvs: [0, 0, 1, 0, 0, 1], vertices: [0, 0, 8, 0, 0, 8], triangles: [0, 1, 2],
      },
    } } }],
    animations: { turn: { attachments: { suit: { slot: {
      [placeholder]: { deform: [{ offset: 5, vertices: ['OFFSET'] }] },
    } } } } },
  }).replace('"OFFSET"', offset);
  return surveyDeformKeys(skeletonDataFromText(skeleton, atlas));
}

export function runBoundaryControls(say: Say): void {
  const placement = ['constructor', '__proto__'].map((placeholder) => {
    const { keys } = surveyTriangle(placeholder, '-16');
    const key = keys[0];
    const reversal = key?.reversed[0];
    const ok = keys.length === 1 && key !== undefined && key.placeholder === placeholder && key.attachment === 'leaf' &&
      key.skin === 'suit' && key.draw.under === 'suit' && key.draw.showsThisMesh && key.draw.blank === null &&
      key.reversed.length === 1 && reversal?.before === 32 && reversal.after === -32;
    return { placeholder, ok, actual: { placeholder: key?.placeholder, attachment: key?.attachment, skin: key?.skin,
      draw: key?.draw, reversals: key?.reversed, keys: keys.length } };
  });
  say(
    'DW82_SHADOWING_PLACEHOLDERS_NAME_THE_FOLDING_MESH_IN_ITS_OWN_SKIN',
    placement.every((row) => row.ok),
    placement.map((row) => `${row.placeholder}: ${JSON.stringify(row.actual)}`).join(' | '),
    'spine-core stores __proto__ as the slot dictionary prototype, so its enumeration returned the mesh under timelineAttachment',
  );

  const expected = 'mesh "leaf" at 0s has non-finite deformed coordinate 4: -Infinity';
  const refused = ['1e39', '1e400'].map((offset) => {
    try {
      const key = surveyTriangle('leaf', offset).keys[0];
      return { offset, ok: false, detail: `survey returned band ${key?.band} with ${key?.degenerate} degenerate triangle(s)` };
    } catch (error) {
      return { offset, ok: error instanceof CoreInputError && error.message === expected, detail: String(error) };
    }
  });
  say(
    'DW83_NON_FINITE_DEFORMED_COORDINATES_ARE_REFUSED_BEFORE_AREA_MEASUREMENT',
    refused.every((row) => row.ok),
    refused.map((row) => `${row.offset}: ${row.detail}`).join(' | '),
    'a finite double outside Float32 and a JSON exponent yielding Infinity both produced an infinite area band and hid the winding',
  );
  runDialBoundaryControls(say, atlas);
}
