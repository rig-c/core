export type JsonObject = Record<string, unknown>;

export function isObj(v: unknown): v is JsonObject {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** The array at `v`, or an empty one. An absent collection is not a fault here. */
export function arr(v: unknown): unknown[] {
  return Array.isArray(v) ? v : [];
}

/** The object at `v`, or an empty one. */
export function obj(v: unknown): JsonObject {
  return isObj(v) ? v : {};
}

/** `Object.entries` over the OBJECT-valued entries of `v`, in file order. */
export function objEntries(v: unknown): Array<[string, JsonObject]> {
  return Object.entries(obj(v)).filter((entry): entry is [string, JsonObject] => isObj(entry[1]));
}

/** `Object.entries` over the ARRAY-valued entries of `v`, in file order. */
export function arrEntries(v: unknown): Array<[string, unknown[]]> {
  return Object.entries(obj(v)).filter((entry): entry is [string, unknown[]] => Array.isArray(entry[1]));
}

/** The numbers at `v`, or undefined. A mixed array is not a number array. */
export function numbers(v: unknown): number[] | undefined {
  if (!Array.isArray(v)) return undefined;
  return v.every((n) => typeof n === 'number') ? (v as number[]) : undefined;
}

export function nameOf(v: unknown): string {
  return isObj(v) && typeof v.name === 'string' ? v.name : '';
}
