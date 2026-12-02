/**
 * The rows of a floor table: one row per floor that did not hold, and nothing
 * at all when every one of them did.
 *
 * `[value, floor, said]`, where `said` names what that step of the derivation
 * produced and `because` is the one sentence saying what a floor falling short
 * MEANS for the control. `DQ01`'s inline table, lifted (issue #496) — the same
 * `value >= floor` in the same direction, and the lift drops the
 * `as Array<[number, number, string]>` that table needed, because a typed
 * parameter is what gives the literal its tuple shape.
 *
 * 🔒 One row per floor and never one on their sum, which is `GT01`'s own rule:
 * a total that still clears its floor is exactly how one step that went to zero
 * stays hidden.
 */
function floorProbes(rows: ReadonlyArray<readonly [number, number, string]>, because: string): string[] {
  return rows.flatMap(([value, floor, said]) =>
    value >= floor ? [] : [`${said} — the floor is ${floor}, ${because}`],
  );
}

export { floorProbes };
