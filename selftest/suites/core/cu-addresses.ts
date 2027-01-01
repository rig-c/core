import { Sequence } from '@esotericsoftware/spine-core';
import { regionNamesOf } from '../../../src/assertions/model/parse.ts';
import { CoreInputError, type CompiledDocument, type CoreAttachment } from '../../../src/core/index.ts';
import { drawnRegions, readUvSequences, type UvLookup, type UvSequence } from '../../../src/core/uvs.ts';
import type { ShownGeometry } from '../../../src/core/vertices.ts';
import type { CoreContext } from './context.ts';

type Skin = { name: string; attachments: Record<string, Record<string, CoreAttachment & { sequence?: UvSequence }>> };

const lookup: UvLookup = (name) => ({
  page: { name, width: 8, height: 8 },
  region: { x: 0, y: 0, width: 1, height: 1, originalWidth: 1, originalHeight: 1, offsetX: 0, offsetY: 0, degrees: 0 },
});
const geometry = { kind: 'region', region: { width: 1, height: 1, atlas: null } } as const;

function documentOf(skins: Skin[]): CompiledDocument {
  return {
    spec: 'rigc-compiled/1', skin: 'all', referenceScale: 1, bones: [], slots: [],
    skins: skins.map((skin) => ({ ...skin, bones: [], constraints: { ik: [], transform: [], path: [], physics: [], slider: [] } })),
    constraints: [], animations: [], spine: { sha256: '' }, pages: null, stated: null,
  };
}

function shown(skin: string, slot: string, placeholder: string): ShownGeometry {
  return { skin, slot, placeholder, name: placeholder, bone: 'root', geometry };
}

function runtimeNames(path: string, { count, start, digits }: UvSequence): string[] {
  const sequence = new Sequence(count, true);
  sequence.start = start;
  sequence.digits = digits;
  return Array.from({ length: count }, (_, frame) => sequence.getPath(path, frame));
}

export function runCuAddresses(say: CoreContext['say']): void {
  const first = { count: 2, start: 3, digits: 0, setup: 0 };
  const second = { count: 2, start: 9, digits: 2, setup: 1 };
  const region = { kind: 'region', geometry } as const;
  const skins: Skin[] = [
    { name: 'a/b', attachments: { c: { 'd/e': { ...region, path: 'first', sequence: first } } } },
    { name: 'a', attachments: { 'b/c': { 'd/e': { ...region, path: 'second', sequence: second } }, b: { 'c/d/e': { ...region, path: 'plain' } } } },
  ];
  const doc = documentOf(skins);
  const sequences = readUvSequences({ skins });
  const records = [shown('a/b', 'c', 'd/e'), shown('a', 'b/c', 'd/e'), shown('a', 'b', 'c/d/e')];
  const expected = [runtimeNames('first', first), runtimeNames('second', second), ['plain']];
  const drawn = drawnRegions(doc, records, records.map((row) => row.slot), { lookup, sequences }).drawn?.map((row) => row.region);
  const resolved = regionNamesOf({ doc, json: { skins } }).map((row) => row.names);
  const legacy = [...sequences];
  const customMap = new Map([['a/b/c/d/e', first]]);
  const custom = drawnRegions(doc, records.slice(0, 1), ['c'], { lookup, sequences: customMap }).drawn?.[0]?.region;
  say('CU07_SLASH_NAMES_KEEP_SEQUENCE_AND_NON_SEQUENCE_ADDRESSES_DISTINCT',
    JSON.stringify(drawn) === JSON.stringify([expected[0][first.setup], expected[1][second.setup], 'plain']) &&
    JSON.stringify(resolved) === JSON.stringify(expected) &&
    JSON.stringify(legacy) === JSON.stringify([['a/b/c/d/e', second]]) && custom === expected[0][0],
    JSON.stringify({ drawn, resolved, legacy, custom }),
    'Drawing and model-region checks use the full skin, slot and placeholder tuple. The legacy Map view and caller-supplied joined keys still read as before.');

  const own = documentOf([{ name: 's', attachments: { ['__proto__']: { constructor: { ...region, path: 'own' } } } }]);
  const ownDraw = drawnRegions(own, [shown('s', '__proto__', 'constructor')], ['__proto__'], { lookup, sequences: new Map() });
  const inherited = Object.create({ constructor: { ...region, path: 'inherited' } }) as Record<string, CoreAttachment>;
  const forged = documentOf([{ name: 's', attachments: { ['__proto__']: inherited } }]);
  const expectedRefusal = 'slot "__proto__": skin "s" files no record under placeholder "constructor" (readModel refuses it first)';
  let refusal = '';
  try {
    drawnRegions(forged, [shown('s', '__proto__', 'constructor')], ['__proto__'], { lookup, sequences: new Map() });
  } catch (err) {
    refusal = err instanceof CoreInputError ? err.message : String(err);
  }
  say('CU08_UV_RECORD_NAMES_DO_NOT_RESOLVE_THROUGH_A_PROTOTYPE',
    ownDraw.drawn?.[0]?.region === 'own' && refusal === expectedRefusal,
    JSON.stringify({ own: ownDraw.drawn?.[0]?.region, refusal }),
    'The draw resolves declared keys including prototype spellings, and refuses a placeholder supplied only by a prototype.');
}
