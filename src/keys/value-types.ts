import { CompileError } from '../errors.ts';
import { SPEC_VALUE_TYPES, type ShapeVisit, type SpecTypeRow, type SpecValueType } from './spec-types.ts';

/** What a JSON value is, in the words the type refusal uses: `a string "5"`, `an array [1]`, `null`. */
function typeFound(value: unknown): string {
  if (value === null) return 'null';
  const kind = Array.isArray(value) ? 'array' : typeof value === 'object' ? 'object' : typeof value;
  const shown = JSON.stringify(value) ?? String(value);
  return `${/^[aeiou]/.test(kind) ? 'an' : 'a'} ${kind} ${shown.length > 60 ? `${shown.slice(0, 57)}...` : shown}`;
}

/** A checked type as the refusal requires it: `a number`, `an array of numbers`, `a string or null`. */
const REQUIRED: Record<string, string> = {
  number: 'a number',
  string: 'a string',
  boolean: 'a boolean (true or false)',
  'number | null': 'a number or null',
  'string | null': 'a string or null',
  'number[]': 'an array of numbers',
  'number[] | null': 'an array of numbers, or null',
  'string[]': 'an array of strings',
  'number[][]': 'an array of arrays of numbers',
  'map of number[]': 'an object whose every value is an array of numbers',
  'map of string[]': 'an object whose every value is an array of strings',
  'map of string | null': 'an object whose every value is a string or null',
};

/** The types `refuseValuesOfTheWrongType` checks — every one `REQUIRED` can word. */
export const CHECKED_SPEC_VALUE_TYPES: readonly SpecValueType[] = SPEC_VALUE_TYPES.filter((t) => REQUIRED[t] !== undefined);

/**
 * The first place under `value` that is not of `type`, and what was required
 * there — or `null` when it is. An element fault names its own index, so an
 * array of numbers with a string in slot 3 is refused at `[3]` rather than as
 * a whole array.
 */
function wrongTypeAt(
  value: unknown,
  type: SpecValueType,
): { tail: Array<string | number>; value: unknown; required: string } | null {
  const is = (v: unknown, t: SpecValueType): boolean => {
    switch (t) {
      case 'number':
        return typeof v === 'number';
      case 'string':
        return typeof v === 'string';
      case 'boolean':
        return typeof v === 'boolean';
      case 'number | null':
        return v === null || typeof v === 'number';
      case 'string | null':
        return v === null || typeof v === 'string';
      default:
        return true;
    }
  };
  const fault = (tail: Array<string | number>, v: unknown, t: SpecValueType) => ({ tail, value: v, required: REQUIRED[t] });
  const list = (v: unknown, element: SpecValueType, whole: SpecValueType, tail: Array<string | number>) => {
    if (!Array.isArray(v)) return fault(tail, v, whole);
    // A caller can replace entries() or put a value behind a hole on the prototype.
    for (let i = 0; i < v.length; i++) {
      const item: unknown = Object.hasOwn(v, i) ? v[i] : undefined;
      if (!is(item, element)) return fault([...tail, i], item, element);
    }
    return null;
  };
  const map = (v: unknown, each: SpecValueType, whole: SpecValueType) => {
    if (v === null || typeof v !== 'object' || Array.isArray(v)) return fault([], v, whole);
    const record = v as Record<string, unknown>;
    for (const key of Object.keys(record)) {
      const inner = wrongTypeAt(record[key], each);
      if (inner !== null) return { ...inner, tail: [key, ...inner.tail] };
    }
    return null;
  };
  switch (type) {
    case 'number':
    case 'string':
    case 'boolean':
    case 'number | null':
    case 'string | null':
      return is(value, type) ? null : fault([], value, type);
    case 'number[]':
      return list(value, 'number', type, []);
    case 'number[] | null':
      return value === null ? null : list(value, 'number', type, []);
    case 'string[]':
      return list(value, 'string', type, []);
    case 'number[][]': {
      if (!Array.isArray(value)) return fault([], value, type);
      for (let i = 0; i < value.length; i++) {
        const inner = list(Object.hasOwn(value, i) ? value[i] : undefined, 'number', 'number[]', [i]);
        if (inner !== null) return inner;
      }
      return null;
    }
    case 'map of number[]':
      return map(value, 'number[]', type);
    case 'map of string[]':
      return map(value, 'string[]', type);
    case 'map of string | null':
      return map(value, 'string | null', type);
    default:
      return null;
  }
}

/**
 * Refuse the first value in an input file whose JSON type is not the one its
 * field holds (issue #890).
 *
 * 🚨 The defect this closes was a green build, and it sat directly under the
 * rule #881 wrote. A number that is not a number is coerced by the arithmetic
 * that reads it before any rule sees a number at all: measured on the root bone
 * of the generated probes, `"x": "5"` built as `5`, `"rotation": "90"` as `90`,
 * `"x": true` as `1`, `"x": [1]` as `1` and `"x": "NaN"` as `null`, every one
 * green. The compiler was writing a value the spec never stated, or one it
 * guessed.
 *
 * ⭐ It walks the nodes the key scan visited, not the emitter's route, and it
 * reads the type table that sits beside the key table — so a key cannot be
 * admitted by the scan and untyped here (a selftest control holds the two
 * tables equal, and so does `satisfies` over the key table's own type). The
 * refusal names the field, the value found and the type required:
 * `bone "hip" x is a string "5"; a number is required`.
 *
 * 🔒 The report order is fixed — visits in the scan's order, keys in the
 * document's order, arrays by index — so the refusal names the same value on
 * every run.
 *
 * ⚠️ A JSON `null` is a value, not an absence. It is accepted only where the
 * field's type says `null` (a slot's setup `attachment`, a stage stated absent);
 * everywhere else it is refused as `null`, because the readers downstream
 * treated it as whatever `null` coerces to in the arithmetic they happened to do
 * — measured, a bone's `"rotation": null` built green with its bytes moved.
 */
export function refuseValuesOfTheWrongType(
  visits: readonly ShapeVisit[],
  types: Readonly<Record<string, SpecTypeRow>>,
  where: string,
): void {
  for (const visit of visits) {
    const row = types[visit.shape];
    if (row === undefined) throw new Error(`no type row for shape ${visit.shape} (a key scan visited a shape the type table does not have)`);
    for (const key of Object.keys(visit.node)) {
      const type = row[key];
      // An unknown key is the key scan's refusal and it has already run; a
      // shape without a scan (the cut manifest) tolerates keys it does not
      // read, and this walk does not change what a shape accepts.
      if (type === undefined) continue;
      const wrong = wrongTypeAt(visit.node[key], type);
      if (wrong === null) continue;
      throw new CompileError(
        `${where}: ${visit.name([key, ...wrong.tail])} is ${typeFound(wrong.value)}; ${wrong.required} is required`, 'CE_KEYS_FIELD_VALUE_TYPE',
      );
    }
  }
}
