import { PARSER_DEFAULTS, parserReading } from '../keyorder.ts';
import { type CompileResult } from '../types.ts';

/**
 * One line per mesh kind on this cut, printed above the table.
 *
 * A legend rather than a heading: the heading used to describe the ring tier
 * unconditionally, so a build whose only mesh was a ribbon or a contour got a
 * sentence about a rim ring and a seam it does not have.
 */
export const MESH_KIND_NOTES: Record<CompileResult['meshes'][number]['kind'], string> = {
  ring: 'ring      rim ring pinned on the window edge, seam ring pinned on the mask contour, aperture moves',
  ribbon: 'ribbon    entry row pinned, rows share their weights so the strip lengthens without widening',
  contour: 'contour   the art\'s own silhouette, every vertex pinned to the slot bone (geometry, not a deformation)',
  grid: 'grid      a lattice over the part window at stated column and row positions, every vertex pinned to the slot bone',
  segments: 'segments  a lattice over the part\'s alpha, every vertex weighted by distance to the bone segments it names',
  authored: 'authored  geometry rigc did not build; it assumes nothing about the topology',
};

/**
 * The `MEMBER` report block — a group track's per-member values, side by side
 * (issue #295).
 *
 * ## Why side by side is the whole point
 *
 * The complaint that filed #295 was not the line count. `gallery/portrait`'s
 * held yaw put six sibling bones' `translatex` in six separate tracks, and the
 * reason that is bad is that **nobody can see a wrong sign in a column that is
 * eighty lines from its neighbours.** FACE §3 makes the same argument from the
 * other side: a residual is 1–6 units where a total is 30–40, and the split is
 * *an auditing decision before it is a rigging one*. So the report's job is to
 * put the numbers in the arrangement the audit needs — one row per member, one
 * block per key — which is exactly the arrangement the emitted format cannot
 * have, because Spine keys one bone per timeline.
 *
 * ## It quotes; it does not re-derive
 *
 * The same rule as the `DEFORM` block. Every value here is the one the compiler
 * **emitted**, carried on `result.trackDerivations`, so the block and the
 * artifact cannot disagree. `derived` and `formula` are the model's own strings
 * from `src/trackgen.ts`, so the block names the closed form the spec stated
 * rather than a second reading of it.
 *
 * ## What it deliberately does not print
 *
 * **Tracks whose members all share one value** — the ordinary `groups` entry.
 * There is one number there and the timelines above already show it on every
 * member; a table of six identical rows would be a tautology, and the block
 * exists to make a *difference* visible. `look_l`/`look_r` in the worked example
 * are exactly that case and they are right to be absent from here.
 *
 * **`stagger`.** A per-member time offset is printed as it always was — on each
 * member's own timeline, where the shifted key times are. Repeating it here
 * would put one lag in two places.
 */
export function memberReportLines(result: CompileResult): string[] {
  if (result.trackDerivations.length === 0) return [];
  const out: string[] = [
    '',
    'group members  (the per-member values of one track, side by side — issue #295)',
    '  ..    a row per member and a block per key, because a wrong sign is visible in a column of six and',
    '  ..    invisible in six tracks. Values are the EMITTED ones, so this and the artifact cannot disagree',
    '  ..    a group whose members all share one value is not here: there is one number and the timelines',
    '  ..    above already carry it. `stagger` is not here either — the shifted key times are on those timelines',
  ];
  for (const entry of result.trackDerivations) {
    const states =
      entry.model === null
        ? 'stated per member'
        : `derive ${entry.model.kind}  ${entry.model.stated}  -> ${entry.model.projection === 'shift' ? 'the displacement' : 'the narrowing'}`;
    out.push(
      `  MEMBER  ${entry.animation}  ${entry.targetKind} "${entry.target}".${entry.property}  ` +
        `t=${entry.time.toFixed(6)}  ${entry.members.length} member(s)  ${states}`,
    );
    if (entry.model !== null) {
      out.push(`          ${entry.model.formula}`);
      for (const line of entry.model.derived) out.push(`            ${line}`);
    }
    const width = Math.max(6, ...entry.members.map((m) => m.member.length));
    for (let i = 0; i < entry.members.length; i++) {
      const m = entry.members[i];
      const value = Array.isArray(m.value) ? m.value.join(', ') : JSON.stringify(m.value);
      // The model's own row carries the two inputs that produced the value — the
      // coordinate it read off the rig and the depth the spec stated — because
      // "5.513" alone is a number a reader can only take on trust, and `−62` and
      // `150` beside it are a claim they can check.
      const from = entry.model === null ? '' : `  <- ${entry.model.members[i].at >= 0 ? ' ' : ''}${entry.model.members[i].at} at depth ${entry.model.members[i].depth}`;
      out.push(`            ${m.member.padEnd(width)}  ${value.padStart(12)}${from}`);
    }
  }
  return out;
}

/**
 * The header the `scale` rows carry, because the figure beside them lies without
 * it.
 *
 * ⛔ Three things it has to say, and each one is a way the number is wrong if
 * taken at face value:
 *   - it is the key's OWN factor. A nonuniform parent shears its children, so
 *     the drawn area is not this product;
 *   - a key that moved only one axis has no product to state, and gets none
 *     rather than an invented 1 on the other;
 *   - a uniform scale has a product too, and it is a zoom rather than a squash.
 */
export const SCALE_PRODUCT_NOTE =
  '..  x·y is the key\'s own local area factor: ~1.00 is the volume kept, and it is a READING, never a rule — ' +
  'a nonuniform parent shears this, and a uniform scale has a product without being a squash';

/**
 * `x·y` for a `scale` key that states both, and nothing otherwise.
 *
 * ⭐ Why it is here at all: `explain` ALREADY prints this reading for the other
 * spelling of squash and stretch. A `transform: affine` deform key reports
 * `area x1.020800`, which is exactly its own `0.88 × 1.16` — so the author who
 * reaches for the advanced spelling is told whether the volume held and the
 * author who reaches for the cheap one is not, while `docs/MOTION.md` §7 points
 * a first candidate at the cheap one on purpose. That asymmetry is the defect;
 * this is not a new kind of number (issue #377).
 *
 * 🔒 A reading and never an assertion. `deformReportLines` states the test a
 * geometric figure has to pass to become a gate — no legitimate counter-example
 * — and this fails it in quantity: a shadow, a zoom, a cartoon squash that
 * gains mass on purpose. Volume preservation is a style commitment no spec can
 * declare, so a bar here would be one consumer's house style failing correct
 * foreign data. There is no honest SKIP either: an absent declaration is not
 * "nothing to measure", it is "no way to know what was meant".
 */
/**
 * An emitted key as the 4.3 parser reads it: every field its kind's
 * `PARSER_DEFAULTS` row lists and the key leaves out, at the row's value, then
 * the key's own fields. The emitter leaves a field at its parser default out
 * (issue #716), so a report that reads the file needs the row to say what the
 * runtime reads there — and reads it from the one table the emitter used.
 */
export function asParsed(kind: string, key: Record<string, unknown>): Record<string, unknown> {
  const row = PARSER_DEFAULTS[kind];
  if (row === undefined) return key;
  const site = { object: key, previous: () => null };
  const filled: Record<string, unknown> = {};
  for (const field of Object.keys(row)) {
    const value = parserReading(row, site, field);
    if (value !== undefined) filled[field] = value;
  }
  return { ...filled, ...key };
}

/** An emitted key's time as the parser reads it — `0` where the key leaves it out. */
export function keyTimeOf(kind: string, key: Record<string, unknown>): unknown {
  return asParsed(kind, key).time;
}

export function scaleProduct(timelineName: string, key: Record<string, unknown>): string {
  if (timelineName !== 'scale') return '';
  const x = key.x;
  const y = key.y;
  // Both axes, or nothing: a key that moved one axis has no area factor, and
  // defaulting the other to 1 would invent the very number being reported.
  if (typeof x !== 'number' || typeof y !== 'number') return '';
  return `  x·y=${(x * y).toFixed(4)}`;
}
