/**
 * The type a field of an input file holds — the vocabulary of the per-shape
 * type tables (`RIG_TYPES` in [`rig.ts`](../rig.ts), `MOTION_TYPES` in
 * [`motion.ts`](../motion.ts), `MANIFEST_TYPES` in [`types.ts`](../types.ts)).
 *
 * The first twelve are **checked** by `refuseValuesOfTheWrongType`. The last
 * six are named so that every key has a type, and are deliberately not checked
 * here, because each already has an owner that says more than a type could:
 *
 *   - `object`, `object[]`, `object[][]`, `map of object` — a nested shape. Its
 *     own keys are typed in its own row, and whether the container is the right
 *     kind of container is the refusal of the reader that walks it (a rig spec's
 *     `"bones"` that is not an array is *a rig spec needs a non-empty "bones"
 *     array*);
 *   - `enum` — a closed set of names. Every `enum` row has an entry in the
 *     shape's enum table (`RIG_ENUMS`, `MOTION_ENUMS`, `MANIFEST_ENUMS`, typed by
 *     `SpecEnumTable`), which either states the set — and
 *     `refuseValuesOutsideTheirSet` refuses a value outside it — or names the
 *     reader that refuses it where it reads it, with the names that exist listed
 *     (a slot's `blend`, a constraint's `type`);
 *   - `mixed` — a union of kinds whose owner decides by the value (`MotionKey.v`
 *     is numbers on `rotate`, a name on `attachment`, a member map on a group).
 */
export const SPEC_VALUE_TYPES = [
  'number',
  'string',
  'boolean',
  'number | null',
  'string | null',
  'number[]',
  'number[] | null',
  'string[]',
  'number[][]',
  'map of number[]',
  'map of string[]',
  'map of string | null',
  'object',
  'object[]',
  'object[][]',
  'map of object',
  'enum',
  'mixed',
] as const;

export type SpecValueType = (typeof SPEC_VALUE_TYPES)[number];

/** A shape's keys and the type each one holds. */
export type SpecTypeRow = Readonly<Record<string, SpecValueType>>;

/** One node of an input file that a key scan visited, as the type walk needs it. */
export interface ShapeVisit {
  node: Record<string, unknown>;
  /** The row of the type table this node's keys are typed by. */
  shape: string;
  /** The words a refusal uses for a path below this node — `x`, `weights[3][1]`, `color[2]`. */
  name: (tail: ReadonlyArray<string | number>) => string;
}

/**
 * Who refuses a value outside an `enum` row's closed set (issue #900).
 *
 *   - `set` — the names the row accepts, refused from one place by
 *     `refuseValuesOutsideTheirSet`; `readAs` is what the readers did with any
 *     other value before the set was stated, which the refusal says, because
 *     "one of" alone does not tell an author that the build they had was wrong;
 *   - `owner` — the function that reads the value and refuses one outside its
 *     set by name there, listing the names that exist. It keeps its own sentence,
 *     which often says more than a set can (a first letter whose case is free, a
 *     row chosen by the value itself).
 */
export type SpecEnumRule = { readonly set: readonly string[]; readonly readAs: string } | { readonly owner: string };

/** The keys of a type row whose type is `enum`. */
type EnumKeysOf<R> = { [K in keyof R]: R[K] extends 'enum' ? K : never }[keyof R];

/**
 * A type table's enum table: one entry per `enum` row, and nothing else.
 *
 * 🔒 `satisfies SpecEnumTable<typeof X_TYPES>` is what makes a fourth unowned
 * enum a type error rather than a row nobody holds: a shape with an `enum` row
 * must appear, with exactly its `enum` keys, and a key of another type cannot.
 * A selftest control holds the same claim at runtime and reads each `owner`'s
 * body for the key it is said to own.
 */
export type SpecEnumTable<T extends Readonly<Record<string, SpecTypeRow>>> = {
  readonly [S in keyof T as [EnumKeysOf<T[S]>] extends [never] ? never : S]: { readonly [K in EnumKeysOf<T[S]>]: SpecEnumRule };
};
