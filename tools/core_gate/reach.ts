import { CORE_CONSTRAINT_KINDS, CORE_INHERIT_MODES } from '../../src/core/index.ts';
import { ADMITTED_CONSTRAINT_KINDS } from '../../src/core/constraints.ts';
import {
  STEPPED_CENSUS_FIELDS,
  CENSUS_FIELDS,
  SLOT_CENSUS_FIELDS,
  ATTACHMENT_CENSUS_FIELDS,
  CONSTRAINT_CENSUS_FIELDS,
  PATH_CENSUS_FIELDS,
  type GateBlock,
  ANIMATION_CENSUS_FIELDS,
  REMAINDER_CENSUS_BLOCKS,
  type GateRow,
  CLIPPED_CENSUS_FIELDS,
  UV_CENSUS_FIELDS,
} from './schema.ts';

/**
 * Each animation census field the compared rows reach — a bone field on a row
 * whose `animations.bones` was compared, a slot field on one whose
 * `animations.slots` was, a field of construct 4's remainder on one whose
 * block (`REMAINDER_CENSUS_BLOCKS`) was — and the HOLEs: what no compared row
 * reaches. Since issue #955 no timeline kind is left to a later construct.
 */
export function animationReachLines(rows: readonly GateRow[]): string[] {
  const out: string[] = [];
  for (const f of ANIMATION_CENSUS_FIELDS) {
    const block: GateBlock = REMAINDER_CENSUS_BLOCKS[f] ?? (f.startsWith('slot.') ? 'animations.slots' : 'animations.bones');
    const compared = comparedOn(rows, block);
    const on = compared.filter((r) => (r.animationCensus?.[f] ?? 0) > 0).map((r) => r.name);
    const anywhere = rows.filter((r) => (r.animationCensus?.[f] ?? 0) > 0).map((r) => r.name);
    const where = f in REMAINDER_CENSUS_BLOCKS ? ` (judged on ${block})` : '';
    out.push(on.length > 0 ? `  REACH animations ${f}: ${on.length} compared row(s)${where}` : `  HOLE  animations ${f}: no compared row reaches it${where}${anywhere.length > 0 ? ` (only ${anywhere.join(', ')}, which the core skips)` : ''}`);
  }
  return out;
}

/**
 * Per timeline kind of construct 4's remainder (issue #955) — deform,
 * sequence, draw order, events — the rows carrying one that are judged on
 * the block it changes, with their verdict, and those left SKIP, named: the
 * kind is admitted where every row carrying it reads IDENTICAL.
 */
export function timelineKindLines(rows: readonly GateRow[]): string[] {
  const out: string[] = [];
  for (const kind of ['deform', 'sequence', 'drawOrder', 'events'] as const) {
    const block = REMAINDER_CENSUS_BLOCKS[kind];
    const carrying = rows.filter((r) => (r.animationCensus?.[kind] ?? 0) > 0);
    const judged = carrying.filter((r) => r.blocks !== null && r.blocks[block].verdict !== 'SKIP');
    const skipped = carrying.filter((r) => !judged.includes(r));
    out.push(`  KIND  ${kind} (${block}): ${judged.length} row(s) judged${judged.length > 0 ? ` (${judged.map((r) => `${r.name} ${r.blocks?.[block].verdict}`).join(', ')})` : ''}; ${skipped.length} SKIP${skipped.length > 0 ? ` (${skipped.map((r) => r.name).join(', ')})` : ''}`);
  }
  return out;
}

/** The rows whose `block` was compared — IDENTICAL or DIFF on it. */
function comparedOn(rows: readonly GateRow[], block: GateBlock): GateRow[] {
  return rows.filter((r) => r.blocks !== null && r.blocks[block].verdict !== 'SKIP');
}

/** Each slot field the rows whose `setup.slots` was compared reach, and the HOLEs. */
export function slotReachLines(rows: readonly GateRow[]): string[] {
  const compared = comparedOn(rows, 'setup.slots');
  const out: string[] = [];
  for (const f of SLOT_CENSUS_FIELDS) {
    const on = compared.filter((r) => (r.slotCensus?.[f] ?? 0) > 0).map((r) => r.name);
    const anywhere = rows.filter((r) => (r.slotCensus?.[f] ?? 0) > 0).map((r) => r.name);
    out.push(on.length > 0 ? `  REACH slots ${f}: ${on.length} compared row(s)` : `  HOLE  slots ${f}: no compared row reaches it${anywhere.length > 0 ? ` (only ${anywhere.join(', ')}, which the core skips)` : ''}`);
  }
  return out;
}

/**
 * Each attachment field the rows whose block was compared reach, and the
 * HOLEs (issue #931): the clipping fields against `setup.clips`, the rest
 * against `setup.attachments`. A bounding box and a path attachment are HOLEs
 * however many rows show one — the oracle's dump writes no vertices for
 * either — and a `null` rectangle is never compared: the core leaves the block
 * out by name.
 */
export function attachmentReachLines(rows: readonly GateRow[]): string[] {
  const out: string[] = [];
  for (const f of ATTACHMENT_CENSUS_FIELDS) {
    const block: GateBlock = f === 'clipping' || f === 'clipEnd' ? 'setup.clips' : 'setup.attachments';
    const on = comparedOn(rows, block).filter((r) => (r.attachmentCensus?.[f] ?? 0) > 0).map((r) => r.name);
    const anywhere = rows.filter((r) => (r.attachmentCensus?.[f] ?? 0) > 0).map((r) => r.name);
    const elsewhere = anywhere.length > 0 ? ` (shown on ${anywhere.join(', ')})` : '';
    if (f === 'boundingbox' || f === 'path') out.push(`  HOLE  attachments ${f}: the oracle's dump writes no vertices for it, so none was judged${elsewhere}`);
    else if (f === 'nullAtlas') out.push(on.length > 0 ? `  REACH attachments ${f}: ${on.length} compared row(s)` : `  HOLE  attachments ${f}: no compared row carries one — the core leaves the block out by name where one is shown${elsewhere}`);
    else if (f === 'trimmedRegion' && on.length === 0) out.push(`  HOLE  attachments ${f}: no compared row reaches it — only a pack that trims does (a private corpus under --recipes)${elsewhere}`);
    else out.push(on.length > 0 ? `  REACH attachments ${f}: ${on.length} compared row(s)` : `  HOLE  attachments ${f}: no compared row reaches it${anywhere.length > 0 ? ` (only ${anywhere.join(', ')}, which the core skips)` : ''}`);
  }
  return out;
}

/**
 * Each constraint field the compared rows reach — a timeline field on a row
 * whose `animations.bones` was compared, every other on one whose
 * `setup.bones` was — and the HOLEs; `later` is a HOLE however many rows carry
 * one, since no cut judges those kinds yet, and when no kind is left to a
 * later cut it is a `NONE` line saying so. The stepped phase has its own
 * census since issue #956 (`steppedReachLines`).
 */
export function constraintReachLines(rows: readonly GateRow[]): string[] {
  const out: string[] = [];
  for (const f of CONSTRAINT_CENSUS_FIELDS) {
    const block: GateBlock = f.includes('timeline') ? 'animations.bones' : 'setup.bones';
    const on = comparedOn(rows, block).filter((r) => (r.constraintCensus?.[f] ?? 0) > 0).map((r) => r.name);
    const anywhere = rows.filter((r) => (r.constraintCensus?.[f] ?? 0) > 0).map((r) => r.name);
    if (f === 'later') {
      const laterKinds = CORE_CONSTRAINT_KINDS.filter((k) => !ADMITTED_CONSTRAINT_KINDS.includes(k));
      out.push(laterKinds.length === 0 ? `  NONE  constraints ${f}: no constraint kind is left to a later cut — ${ADMITTED_CONSTRAINT_KINDS.join(', ')} are all posed` : `  HOLE  constraints ${f}: ${anywhere.length} row(s) declare a ${laterKinds.join(', ')} constraint; those are later cuts and none was judged`);
    }
    else out.push(on.length > 0 ? `  REACH constraints ${f}: ${on.length} compared row(s)` : `  HOLE  constraints ${f}: no compared row reaches it${anywhere.length > 0 ? ` (only ${anywhere.join(', ')}, which the core skips)` : ''}`);
  }
  return out;
}

/**
 * Per constraint kind, the rows now judged — every block compared on a row
 * declaring the kind — and those that stay SKIP, named (issue #938: the
 * seven constrained rows turned green one kind at a time).
 */
export function constraintKindLines(rows: readonly GateRow[], kinds: ReadonlyMap<string, readonly string[]>): string[] {
  const out: string[] = [];
  for (const kind of ['ik', 'transform', 'path', 'physics', 'slider']) {
    const declaring = rows.filter((r) => (kinds.get(r.name) ?? []).includes(kind));
    const judged = declaring.filter((r) => r.blocks !== null && r.blocks['setup.bones'].verdict !== 'SKIP');
    const skipped = declaring.filter((r) => !judged.includes(r));
    out.push(`  KIND  ${kind}: ${judged.length} row(s) judged${judged.length > 0 ? ` (${judged.map((r) => `${r.name} ${r.blocks?.['setup.bones'].verdict}`).join(', ')})` : ''}; ${skipped.length} SKIP${skipped.length > 0 ? ` (${skipped.map((r) => r.name).join(', ')})` : ''}`);
  }
  return out;
}

/** Each mode and field the compared rows reach, and the HOLEs — what no compared row reaches. */
export function reachLines(rows: readonly GateRow[]): string[] {
  const compared = comparedOn(rows, 'setup.bones');
  const out: string[] = [];
  for (const m of CORE_INHERIT_MODES) {
    const on = compared.filter((r) => (r.census?.modes[m] ?? 0) > 0).map((r) => r.name);
    const anywhere = rows.filter((r) => (r.census?.modes[m] ?? 0) > 0).map((r) => r.name);
    out.push(on.length > 0 ? `  REACH inherit ${m}: ${on.length} compared row(s)` : `  HOLE  inherit ${m}: no compared row states it${anywhere.length > 0 ? ` (only ${anywhere.join(', ')}, which the core skips)` : ''}`);
  }
  for (const f of CENSUS_FIELDS) {
    const on = compared.filter((r) => (r.census?.fields[f] ?? 0) > 0).map((r) => r.name);
    const anywhere = rows.filter((r) => (r.census?.fields[f] ?? 0) > 0).map((r) => r.name);
    out.push(on.length > 0 ? `  REACH ${f}: ${on.length} compared row(s)` : `  HOLE  ${f}: no compared row reaches it${anywhere.length > 0 ? ` (only ${anywhere.join(', ')}, which the core skips)` : ''}`);
  }
  return out;
}

/**
 * Each path field the compared rows reach — a timeline field on a row whose
 * `animations.bones` was compared, every other on one whose `setup.bones` was
 * — and the HOLEs, each covered by the core suite's `CP` probes.
 */
export function pathReachLines(rows: readonly GateRow[]): string[] {
  const out: string[] = [];
  for (const f of PATH_CENSUS_FIELDS) {
    const block: GateBlock = f.includes('timeline') ? 'animations.bones' : 'setup.bones';
    const on = comparedOn(rows, block).filter((r) => (r.pathCensus?.[f] ?? 0) > 0).map((r) => r.name);
    const anywhere = rows.filter((r) => (r.pathCensus?.[f] ?? 0) > 0).map((r) => r.name);
    out.push(on.length > 0 ? `  REACH paths ${f}: ${on.length} compared row(s)` : `  HOLE  paths ${f}: no compared row reaches it${anywhere.length > 0 ? ` (only ${anywhere.join(', ')}, which the core skips)` : ''}`);
  }
  return out;
}

/**
 * Each stepped field a row judged IDENTICAL under the step reaches, and the
 * HOLEs — what no such row reaches, each covered by the core suite's `CK`
 * probes (issue #956; it replaces the `physics.stepped` HOLE of issue #938).
 */
export function steppedReachLines(rows: readonly GateRow[]): string[] {
  const out: string[] = [];
  for (const f of STEPPED_CENSUS_FIELDS) {
    const on = rows.filter((r) => r.stepped?.verdict === 'IDENTICAL' && r.stepped.census[f] > 0).map((r) => r.name);
    const anywhere = rows.filter((r) => (r.stepped?.census[f] ?? 0) > 0).map((r) => r.name);
    out.push(on.length > 0 ? `  REACH stepped ${f}: ${on.length} compared row(s)` : `  HOLE  stepped ${f}: no compared row reaches it${anywhere.length > 0 ? ` (only ${anywhere.join(', ')}, which the stepped run does not judge IDENTICAL)` : ''}`);
  }
  return out;
}

/**
 * Which rows the per-skin runs judged (issue #932): each row declaring
 * several skins, with its skins, or a HOLE when none does — the merged run
 * then speaks for every row, and the core suite's `CN` probes are the only
 * reading of the per-skin rule.
 */
export function skinReachLines(rows: readonly GateRow[]): string[] {
  const several = rows.filter((r) => (r.perSkin?.length ?? 0) > 0);
  if (several.length === 0) return ['  HOLE  per skin: no row declares several skins, so no per-skin run judged anything (each row\'s one skin is its merged view)'];
  return several.map((r) => `  REACH per skin: ${r.name} — ${(r.perSkin ?? []).map((k) => `${k.skin} ${k.verdict}`).join(', ')}`);
}

/**
 * One line per row drawing under a clip. A field is reached only when
 * both the setup and animation clipping blocks are IDENTICAL.
 */
export function clippedReachLines(rows: readonly GateRow[]): string[] {
  const out: string[] = [];
  for (const r of rows) {
    const c = r.clippedCensus;
    if (c === undefined || c.drawn === 0) continue;
    out.push(`  CLIP  ${r.name}: ${CLIPPED_CENSUS_FIELDS.map((f) => `${f} ${c[f]}`).join(', ')} — setup.clipped ${r.blocks?.['setup.clipped'].verdict}, animations.clipped ${r.blocks?.['animations.clipped'].verdict}`);
  }
  const judged = rows.filter((r) => r.blocks !== null && r.blocks['setup.clipped'].verdict === 'IDENTICAL' && r.blocks['animations.clipped'].verdict === 'IDENTICAL');
  for (const f of CLIPPED_CENSUS_FIELDS) {
    const on = judged.filter((r) => (r.clippedCensus?.[f] ?? 0) > 0).map((r) => r.name);
    out.push(on.length > 0 ? `  REACH clipped ${f}: ${on.join(', ')}` : `  HOLE  clipped ${f}: no compared row reaches it — the core suite's CL probes are its only reading`);
  }
  return out;
}

/** One line per UV census. A field is reached only when both UV blocks are IDENTICAL. */
export function uvReachLines(rows: readonly GateRow[]): string[] {
  const out: string[] = [];
  for (const r of rows) {
    const c = r.uvCensus;
    if (c === undefined) continue;
    out.push(`  UVS   ${r.name}: ${UV_CENSUS_FIELDS.map((f) => `${f} ${c[f]}`).join(', ')} — setup.uvs ${r.blocks?.['setup.uvs'].verdict}, animations.uvs ${r.blocks?.['animations.uvs'].verdict}`);
  }
  const judged = rows.filter((r) => r.blocks !== null && r.blocks['setup.uvs'].verdict === 'IDENTICAL' && r.blocks['animations.uvs'].verdict === 'IDENTICAL');
  for (const f of UV_CENSUS_FIELDS) {
    const on = judged.filter((r) => (r.uvCensus?.[f] ?? 0) > 0).map((r) => r.name);
    out.push(on.length > 0 ? `  REACH uvs ${f}: ${on.join(', ')}` : `  HOLE  uvs ${f}: no compared row reaches it — the core suite's CU probes are its only reading`);
  }
  return out;
}
