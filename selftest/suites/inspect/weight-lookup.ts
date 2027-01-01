import { weightsReader } from '../../../src/inspect.ts';

export function weightLookupControls(say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  const one = { type: 'mesh', uvs: [0, 0], vertices: [0, 0] };
  const two = { type: 'mesh', uvs: [0, 0, 1, 1], vertices: [0, 0, 1, 1] };
  const slotNames = ['fallback', 'renamed', 'direct', 'linked', 'missing', 'constructor', '__proto__'];
  const read = weightsReader(JSON.stringify({
    bones: [{ name: 'root' }],
    slots: slotNames.map((name) => ({ name, bone: 'root' })),
    skins: [
      {
        name: 'selected',
        attachments: {
          fallback: { other: {} },
          renamed: { encoded: { ...two, name: 'constructor' } },
          direct: { ['__proto__']: two, constructor: two, alias: { ...one, name: 'constructor' } },
          linked: { edge: { type: 'linkedmesh', parent: 'constructor', skin: 'selected' }, encoded: { ...two, name: 'constructor' } },
          missing: { other: {} },
        },
      },
      {
        name: 'default',
        attachments: {
          fallback: { constructor: one, encoded: { ...two, name: '__proto__' } },
          renamed: { constructor: one },
          constructor: { constructor: one },
          ['__proto__']: { ['__proto__']: two },
        },
      },
    ],
  }), 'selected');
  const cases = [
    ['fallback', 'constructor', 1],
    ['fallback', '__proto__', 2],
    ['renamed', 'constructor', 2],
    ['direct', 'constructor', 2],
    ['direct', '__proto__', 2],
    ['linked', 'edge', 2],
    ['constructor', 'constructor', 1],
    ['__proto__', '__proto__', 2],
    ['missing', '__proto__', null],
  ] as const;
  const faults: string[] = [];
  for (const [slot, attachment, expected] of cases) {
    const obtained = read(slot, attachment);
    const want = expected === null
      ? `slot "${slot}" attachment "${attachment}": skeleton.json has no such attachment under skin "selected" or "default"`
      : Array.from({ length: expected }, () => [['root', 1]]);
    if (JSON.stringify(obtained) !== JSON.stringify(want)) {
      faults.push(`${slot}/${attachment}: expected ${JSON.stringify(want)}, got ${JSON.stringify(obtained)}`);
    }
  }
  say(
    'IN52_WEIGHTS_RESOLVE_OWN_SLOT_AND_ATTACHMENT_NAMES_BEFORE_SKIN_FALLBACK',
    faults.length === 0,
    faults.length === 0 ? `${cases.length} direct, renamed, linked, fallback and missing attachment cases agree` : faults.join('\n          '),
    'an inherited slot or attachment can replace the mesh with a four-vertex region in the weights and density readings',
  );
}
