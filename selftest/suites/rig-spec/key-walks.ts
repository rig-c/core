import { parseRigSpec, RIG_SPEC_VERSION, CompileError } from '../../../src/rig.ts';
import { reportCase } from '../../support/report.ts';

/** The object API must inspect an array's own elements, including holes. */
export function checkKeyWalks(): number {
  const rig = { spec: RIG_SPEC_VERSION, name: 'probe', bones: [{ name: 'root' }], slots: [] };
  const withMesh = (fields: Record<string, unknown>) => ({
    ...rig,
    slots: [{ name: 'part', bone: 'root' }],
    skins: { default: { part: { image: { type: 'mesh', ...fields } } } },
  });
  const refusal = (raw: unknown): { code: string | undefined; message: string } => {
    try {
      parseRigSpec(raw, 'api-rig');
      return { code: undefined, message: 'parseRigSpec accepted the rig' };
    } catch (error) {
      return {
        code: error instanceof CompileError ? error.code : undefined,
        message: error instanceof Error ? error.message : String(error),
      };
    }
  };
  const emptyEntries = () => new Array<unknown>().entries();
  const holeOver = (inherited: unknown) => Object.setPrototypeOf(new Array<unknown>(1), [inherited]);
  const nonFinite = [{ name: 'root', x: NaN }];
  const malformed = ['2'];
  const hull = [malformed];
  const probe = 'api-rig: skin "default" slot "part" attachment "image"';
  const cases = [
    {
      name: 'RF_KEYS_FINITE_WALK_IGNORES_SHADOWED_FOREACH',
      plain: { ...rig, bones: nonFinite },
      shadowed: { ...rig, bones: Object.assign([...nonFinite], { forEach: () => undefined }) },
      code: 'CE_KEYS_NUMBER_FLOAT32_FINITE',
      messageStart: 'api-rig: bone "root" x is NaN; a number in this file is finite at float32 precision',
    },
    {
      name: 'RF_KEYS_TYPE_WALK_IGNORES_SHADOWED_LIST_ENTRIES',
      plain: withMesh({ vertices: malformed }),
      shadowed: withMesh({ vertices: Object.assign([...malformed], { entries: emptyEntries }) }),
      code: 'CE_KEYS_FIELD_VALUE_TYPE',
      messageStart: `${probe} vertices[0] is a string "2"; a number is required`,
    },
    {
      name: 'RF_KEYS_TYPE_WALK_IGNORES_SHADOWED_NESTED_LIST_ENTRIES',
      plain: withMesh({ generator: { kind: 'ring', hull } }),
      shadowed: withMesh({ generator: { kind: 'ring', hull: Object.assign([...hull], { entries: emptyEntries }) } }),
      code: 'CE_KEYS_FIELD_VALUE_TYPE',
      messageStart: `${probe} generator.hull[0][0] is a string "2"; a number is required`,
    },
    {
      name: 'RF_KEYS_TYPE_WALK_REFUSES_INHERITED_VERTEX',
      plain: withMesh({ vertices: new Array<number>(1) }),
      shadowed: withMesh({ vertices: holeOver(3) }),
      code: 'CE_KEYS_FIELD_VALUE_TYPE',
      messageStart: `${probe} vertices[0] is an undefined undefined; a number is required`,
    },
    {
      name: 'RF_KEYS_TYPE_WALK_REFUSES_INHERITED_HULL_ROW',
      plain: withMesh({ generator: { kind: 'ring', hull: new Array<number[]>(1) } }),
      shadowed: withMesh({ generator: { kind: 'ring', hull: holeOver([1, 2]) } }),
      code: 'CE_KEYS_FIELD_VALUE_TYPE',
      messageStart: `${probe} generator.hull[0] is an undefined undefined; an array of numbers is required`,
    },
  ];
  let bad = 0;
  for (const { name, plain, shadowed, code, messageStart } of cases) {
    const control = refusal(plain);
    const planted = refusal(shadowed);
    bad += reportCase(
      name,
      control.code === code && control.message.startsWith(messageStart) &&
        planted.code === code && planted.message === control.message,
      `plain array: ${control.message} | altered array: ${planted.message}`,
      'a replacement method or an inherited element must leave the refusal on the same data intact',
    );
  }
  return bad;
}
