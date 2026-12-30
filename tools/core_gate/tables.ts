/**
 * ## The census
 *
 * One line per row: bones, the inherit modes the model states (a bone that
 * states none inherits `normal`), and how many bones state each field a
 * setup pose reads — `length`, `scaleX`, `scaleY`, `shearX`, `shearY`,
 * `skinRequired` — plus three conditions: a negative scale, a rotation of 360
 * degrees or more in magnitude, and a parent whose setup world matrix
 * reflects (determinant below 0 in the spine-core dump). A mode or field no
 * row whose `setup.bones` was compared reaches is printed as a HOLE: the gate
 * held nothing about it, and that is the finding.
 *
 * And one line per row for the slots (`SLOT_CENSUS_FIELDS`, issue #928): a
 * second skin, a setup placeholder several skins fill (and those that
 * disagree), a `null` setup attachment, a placeholder no skin fills, a stated
 * colour (and one of six digits), a dark colour (and one of eight digits), a
 * stated blend mode by the mode it reads (`blendNormal`, `blendAdditive`,
 * `blendMultiply`, `blendScreen`; a slot stating none reads `Normal` and is
 * judged on every compared row), a shown record whose name is not its
 * placeholder or whose path is not its name, each kind shown at setup, a slot
 * on an inactive bone, and a slider whose animation keys a slot. Each field no
 * row whose `setup.slots` was compared reaches is a HOLE. The blend mode is
 * the slot row's last cell since issue #933, so a stated one is judged like
 * every other field.
 *
 * And one line per row for the animations (`ANIMATION_CENSUS_FIELDS`, issue
 * #936): the timelines of each bone and slot kind, the keys by the curve that
 * leaves them, the gate's sample times before a timeline's first key and after
 * its last, a bone keyed by two timelines posing one channel, and — since
 * issue #955, which replaced the one `laterTimelines` HOLE — construct 4's
 * remainder per kind: deform timelines (weighted, on a path, on a clipping
 * polygon, played by a linked mesh; Bézier and stepped segments; partial
 * runs and keys with no run; in a slider's animation), sequence timelines,
 * draw-order timelines (restores; a slider's) and events (a payload stated),
 * each judged on the block it changes (`REMAINDER_CENSUS_BLOCKS`). A field no
 * row whose block was compared reaches is a HOLE. Then one `KIND` line per
 * timeline kind — deform, sequence, draw order, events — the rows carrying
 * it that are judged on its block, and those that stay SKIP.
 *
 * And one line per row for the constraints (`CONSTRAINT_CENSUS_FIELDS`, issue
 * #938): the ik and transform constraints and what each states, their
 * timelines, and the update order's two effects — a constraint reading a bone
 * an earlier one moved, and a world-space edit a later one re-poses — each a
 * HOLE when no row whose bones were compared reaches it; the physics
 * constraints and their timelines, and the slider's forms, flags, what its
 * animation keys and its timelines, likewise; the kinds
 * no cut poses yet (`later`) a HOLE however many rows declare one, and a
 * `NONE` line saying so when no kind is left to a later cut.
 *
 * And one line per row for the stepped phase (`STEPPED_CENSUS_FIELDS`, issue
 * #956): each component a physics constraint drives, each setting it states
 * off the parser's value, each timeline kind keyed, the timeline naming no
 * constraint, a `mix` of 0, two constraints on one bone, one physics bone
 * below another and a skin-required constraint — each a HOLE when no row
 * the stepped run judged IDENTICAL reaches it, which the core suite's `CK`
 * probes hold (it replaces issue #938's `physics.stepped` HOLE).
 *
 * And one line per row for the path constraints (`PATH_CENSUS_FIELDS`, issue
 * #938's second cut): every mode and setting the walk reads, the curve each
 * walks, a percent position past an open path's ends, which slot bone the
 * offset reads, a slot showing no path, a path after a constraint that moves
 * what it reads, and the three timelines — each a HOLE when no compared row
 * reaches it, which the core suite's `CP11` holds to a probe. Then one `KIND`
 * line per constraint kind: the rows declaring it that are judged and those
 * that stay SKIP.
 *
 * And one line per row for the attachments (`ATTACHMENT_CENSUS_FIELDS`, issue
 * #931), each a count of slots whose setup attachment has it: a weighted mesh,
 * a mesh bound to several bones, a mesh bound to a bone whose setup world
 * matrix reflects or shears (off the spine-core dump), a linked mesh, a
 * trimmed region, a region with non-unit scale or a rotation, a region under
 * a negative scale or a reflecting bone, a region with a sequence, a region
 * whose rectangle is `null`, a clipping polygon and one ending at a slot, a
 * bounding box and a path attachment. Each field no row whose block was
 * compared reaches is a HOLE; ⚠️ a bounding box and a path are HOLEs on every
 * corpus, since the oracle's dump writes no vertices for either, and a trim
 * is reached only from a pack that trims, which the public examples do not.
 */
import { CORE_INHERIT_MODES } from '../../src/core/index.ts';
import {
  STEPPED_CENSUS_FIELDS,
  CENSUS_FIELDS,
  SLOT_CENSUS_FIELDS,
  ATTACHMENT_CENSUS_FIELDS,
  CONSTRAINT_CENSUS_FIELDS,
  PATH_CENSUS_FIELDS,
  ANIMATION_CENSUS_FIELDS,
  type GateRow,
} from './schema.ts';

/** The census as a markdown table, one row per recipe, then the totals. */
export function censusTable(rows: readonly GateRow[]): string[] {
  const head = ['row', 'setup.bones', 'bones', ...CORE_INHERIT_MODES, ...CENSUS_FIELDS];
  const out = [`| ${head.join(' | ')} |`, `| ${head.map((_h, i) => (i < 2 ? '---' : '---:')).join(' | ')} |`];
  const total: number[] = new Array<number>(head.length - 2).fill(0);
  for (const row of rows) {
    const c = row.census;
    const cells = c === null ? head.slice(2).map(() => '—') : [c.bones, ...CORE_INHERIT_MODES.map((m) => c.modes[m]), ...CENSUS_FIELDS.map((f) => c.fields[f])].map(String);
    if (c !== null) [c.bones, ...CORE_INHERIT_MODES.map((m) => c.modes[m]), ...CENSUS_FIELDS.map((f) => c.fields[f])].forEach((v, i) => (total[i] += v));
    out.push(`| ${row.name} | ${row.blocks?.['setup.bones'].verdict ?? row.verdict} | ${cells.join(' | ')} |`);
  }
  out.push(`| **all** | | ${total.join(' | ')} |`);
  return out;
}

/** The slots' census as a markdown table, one row per recipe, then the totals. */
export function slotCensusTable(rows: readonly GateRow[]): string[] {
  const head = ['row', 'setup.slots', 'slots', ...SLOT_CENSUS_FIELDS];
  const out = [`| ${head.join(' | ')} |`, `| ${head.map((_h, i) => (i < 2 ? '---' : '---:')).join(' | ')} |`];
  const total: number[] = new Array<number>(head.length - 2).fill(0);
  for (const row of rows) {
    const c = row.slotCensus;
    const values = c === null ? null : [c.slots, ...SLOT_CENSUS_FIELDS.map((f) => c[f])];
    if (values !== null) values.forEach((v, i) => (total[i] += v));
    out.push(`| ${row.name} | ${row.blocks?.['setup.slots'].verdict ?? row.verdict} | ${(values ?? head.slice(2).map(() => '—')).map(String).join(' | ')} |`);
  }
  out.push(`| **all** | | ${total.join(' | ')} |`);
  return out;
}

/** The animations' census as a markdown table, one row per recipe, then the totals. */
export function animationCensusTable(rows: readonly GateRow[]): string[] {
  const head = ['row', 'animations.bones', 'animations.slots', 'animations', ...ANIMATION_CENSUS_FIELDS];
  const out = [`| ${head.join(' | ')} |`, `| ${head.map((_h, i) => (i < 3 ? '---' : '---:')).join(' | ')} |`];
  const total: number[] = new Array<number>(head.length - 3).fill(0);
  for (const row of rows) {
    const c = row.animationCensus;
    const values = c === null ? null : [c.animations, ...ANIMATION_CENSUS_FIELDS.map((f) => c[f])];
    if (values !== null) values.forEach((v, i) => (total[i] += v));
    out.push(`| ${row.name} | ${row.blocks?.['animations.bones'].verdict ?? row.verdict} | ${row.blocks?.['animations.slots'].verdict ?? row.verdict} | ${(values ?? head.slice(3).map(() => '—')).map(String).join(' | ')} |`);
  }
  out.push(`| **all** | | | ${total.join(' | ')} |`);
  return out;
}

/** The attachments' census as a markdown table, one row per recipe, then the totals. */
export function attachmentCensusTable(rows: readonly GateRow[]): string[] {
  const head = ['row', 'setup.attachments', 'setup.clips', ...ATTACHMENT_CENSUS_FIELDS];
  const out = [`| ${head.join(' | ')} |`, `| ${head.map((_h, i) => (i < 3 ? '---' : '---:')).join(' | ')} |`];
  const total: number[] = new Array<number>(ATTACHMENT_CENSUS_FIELDS.length).fill(0);
  for (const row of rows) {
    const c = row.attachmentCensus;
    const values = c === null ? null : ATTACHMENT_CENSUS_FIELDS.map((f) => c[f]);
    if (values !== null) values.forEach((v, i) => (total[i] += v));
    out.push(`| ${row.name} | ${row.blocks?.['setup.attachments'].verdict ?? row.verdict} | ${row.blocks?.['setup.clips'].verdict ?? row.verdict} | ${(values ?? ATTACHMENT_CENSUS_FIELDS.map(() => '—')).map(String).join(' | ')} |`);
  }
  out.push(`| **all** | | | ${total.join(' | ')} |`);
  return out;
}

/** The constraints' census as a markdown table, one row per recipe, then the totals. */
export function constraintCensusTable(rows: readonly GateRow[]): string[] {
  const head = ['row', 'setup.bones', 'animations.bones', ...CONSTRAINT_CENSUS_FIELDS];
  const out = [`| ${head.join(' | ')} |`, `| ${head.map((_h, i) => (i < 3 ? '---' : '---:')).join(' | ')} |`];
  const total: number[] = new Array<number>(CONSTRAINT_CENSUS_FIELDS.length).fill(0);
  for (const row of rows) {
    const c = row.constraintCensus;
    const values = c === null ? null : CONSTRAINT_CENSUS_FIELDS.map((f) => c[f]);
    if (values !== null) values.forEach((v, i) => (total[i] += v));
    out.push(`| ${row.name} | ${row.blocks?.['setup.bones'].verdict ?? row.verdict} | ${row.blocks?.['animations.bones'].verdict ?? row.verdict} | ${(values ?? CONSTRAINT_CENSUS_FIELDS.map(() => '—')).map(String).join(' | ')} |`);
  }
  out.push(`| **all** | | | ${total.join(' | ')} |`);
  return out;
}

/** The path constraints' census as a markdown table, one row per recipe, then the totals. */
export function pathCensusTable(rows: readonly GateRow[]): string[] {
  const head = ['row', 'setup.bones', 'animations.bones', ...PATH_CENSUS_FIELDS];
  const out = [`| ${head.join(' | ')} |`, `| ${head.map((_h, i) => (i < 3 ? '---' : '---:')).join(' | ')} |`];
  const total: number[] = new Array<number>(PATH_CENSUS_FIELDS.length).fill(0);
  for (const row of rows) {
    const c = row.pathCensus;
    const values = c === null ? null : PATH_CENSUS_FIELDS.map((f) => c[f]);
    if (values !== null) values.forEach((v, i) => (total[i] += v));
    out.push(`| ${row.name} | ${row.blocks?.['setup.bones'].verdict ?? row.verdict} | ${row.blocks?.['animations.bones'].verdict ?? row.verdict} | ${(values ?? PATH_CENSUS_FIELDS.map(() => '—')).map(String).join(' | ')} |`);
  }
  out.push(`| **all** | | | ${total.join(' | ')} |`);
  return out;
}

/** The stepped census as a markdown table, one row per recipe, then the totals. */
export function steppedCensusTable(rows: readonly GateRow[]): string[] {
  const head = ['row', 'stepped', ...STEPPED_CENSUS_FIELDS];
  const out = [`| ${head.join(' | ')} |`, `| ${head.map((_h, i) => (i < 2 ? '---' : '---:')).join(' | ')} |`];
  const total: number[] = new Array<number>(STEPPED_CENSUS_FIELDS.length).fill(0);
  for (const row of rows) {
    const c = row.stepped?.census ?? null;
    const values = c === null ? null : STEPPED_CENSUS_FIELDS.map((f) => c[f]);
    if (values !== null) values.forEach((v, i) => (total[i] += v));
    out.push(`| ${row.name} | ${row.stepped?.verdict ?? row.verdict} | ${(values ?? STEPPED_CENSUS_FIELDS.map(() => '—')).map(String).join(' | ')} |`);
  }
  out.push(`| **all** | | ${total.join(' | ')} |`);
  return out;
}
