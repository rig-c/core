/**
 * How a plant's own fault is told apart from every other fault in the list.
 * At least one of the two is required, which is what makes the bare question
 * unwritable rather than merely discouraged: `{}` is assignable to neither
 * member, so `bun run typecheck` is the gate that refuses it.
 */
type PlantMark = { was: readonly string[]; at?: string } | { was?: readonly string[]; at: string };

/**
 * What a plant RAISED, as against what was already standing — the one question
 * every red-first clause in this file is asking, spelled once (issue #506).
 *
 * 🚨 **What it exists to make unwritable is a fault list compared against a
 * constant.** `rescan(planted).faults.length === 0` asks *did ANYTHING fault*
 * where the clause means *did MY plant fault*, so a fault standing anywhere
 * else decides it, and the clause stops testing its plant on exactly the run it
 * exists for: the one where the suite is not already green. Two sweeps found
 * that shape by what it LOOKS like and both under-counted — one swept for
 * `=== 0` while both of its own subjects were `!== 0` (issue #486), the other
 * named ten quiet sites where there were fourteen (issue #491) — which is the
 * general failure of defining a population by the token a defect happened to be
 * written with.
 *
 * ⭐ **The two ways of naming a plant's own fault are not interchangeable**, and
 * which one a site needs is decided by measurement rather than taste:
 *
 *  - `was` subtracts a baseline BY STRING. Exact where the plant rewrites in
 *    place and the judge is scoped to the object planted on; wrong the moment
 *    the plant MOVES LINES, because every fault below it comes back carrying a
 *    different line number and a subtraction reads it as newly raised.
 *  - `at` attributes to a name — the block, marker or page the plant is about,
 *    computed where the plant left it. Right across a move; wrong on its own
 *    wherever the object planted on can carry a fault of ITS OWN, because a
 *    fault already standing at that name satisfies it whatever the plant did.
 *
 * ⇒ Both together is what a plant that changes the POPULATION needs: moving a
 * seal marker UNSEALS its subtree, so every block it was holding out comes back
 * and may fault on its own account, and those are noise by construction.
 *
 * ⚠️ An `at` that is the empty string attributes NOTHING rather than
 * everything. A prefix every fault starts with is the bare comparison wearing
 * this helper's name, and the direction matters: returning the whole list there
 * would make the caller's clause pass, which is the quiet failure again, while
 * returning none makes it report the miss it is written to report.
 */
export function raisedBy(after: readonly string[], plant: PlantMark): string[] {
  const at = plant.at;
  const was = plant.was;
  return after.filter(
    (fault) => (at === undefined || (at !== '' && fault.startsWith(at))) && (was === undefined || !was.includes(fault)),
  );
}
