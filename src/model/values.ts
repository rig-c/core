import { CompileError } from '../errors.ts';

/** A value the document writes: what `JSON.stringify` reproduces exactly. */
export type DocValue = string | number | boolean | null | DocValue[] | { [key: string]: DocValue };

/**
 * `record`'s fields in `keys`' order, each only when present (`undefined` is
 * absent, as `JSON.stringify` reads it). A field `keys` does not list is
 * refused by name rather than dropped: a field added to a model record without
 * a place in the document would otherwise vanish from it in silence.
 */
function setOwnKey(out: { [key: string]: DocValue }, key: string, value: DocValue): void {
  if (key === '__proto__') {
    Object.defineProperty(out, key, { value, enumerable: true, writable: true, configurable: true });
    return;
  }
  out[key] = value;
}

export function ordered(record: object, keys: readonly string[], where: string, value: (key: string, v: unknown) => DocValue = (_k, v) => plain(v, `${where}.${_k}`)): { [key: string]: DocValue } {
  const own = record as Record<string, unknown>;
  for (const key of Object.keys(own)) {
    if (!keys.includes(key)) {
      throw new CompileError(`internal: the model document has no place for field "${key}" of ${where}; it writes [${keys.join(', ')}]`, 'CE_MODEL_INTERNAL_FIELD_UNREPRESENTABLE');
    }
  }
  const out: { [key: string]: DocValue } = {};
  for (const key of keys) {
    if (!Object.hasOwn(own, key) || own[key] === undefined) continue;
    setOwnKey(out, key, value(key, own[key]));
  }
  return out;
}

/**
 * A value the model holds, as the document writes it: objects in their own
 * key order, arrays in theirs. A number JSON cannot carry exactly is refused
 * by its path — `-0` (written `0`), `NaN` and the infinities (written `null`)
 * — and so are `undefined` inside an array (written `null`), a `Map` or `Set`
 * (written `{}`), and anything that is not plain data. Each of those would
 * make the document state a value the model does not hold.
 */
export function plain(value: unknown, where: string): DocValue {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new CompileError(`internal: the model document cannot carry ${value} at ${where}; JSON writes it as null`, 'CE_MODEL_INTERNAL_NONFINITE_NUMBER');
    if (Object.is(value, -0)) throw new CompileError(`internal: the model document cannot carry -0 at ${where}; JSON writes it as 0`, 'CE_MODEL_INTERNAL_NEGATIVE_ZERO');
    return value;
  }
  if (Array.isArray(value)) {
    return Array.from(value, (item, i) => {
      if (item === undefined) throw new CompileError(`internal: the model document cannot carry undefined at ${where}[${i}]; JSON writes it as null`, 'CE_MODEL_INTERNAL_UNDEFINED_ELEMENT');
      return plain(item, `${where}[${i}]`);
    });
  }
  if (typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    const out: { [key: string]: DocValue } = {};
    for (const [key, item] of Object.entries(value)) {
      if (item !== undefined) setOwnKey(out, key, plain(item, `${where}.${key}`));
    }
    return out;
  }
  throw new CompileError(`internal: the model document cannot carry ${Object.prototype.toString.call(value)} at ${where}; it writes plain data only`, 'CE_MODEL_INTERNAL_NONPLAIN_VALUE');
}

/** A `Map` as the array of its entries in the map's order, each `{ name, … }`. */
export function named<V>(map: ReadonlyMap<string, V>, where: string, entry: (value: V, at: string) => { [key: string]: DocValue }): DocValue[] {
  return [...map].map(([name, value]) => ({ name, ...entry(value, `${where}["${name}"]`) }));
}
