import {
  ORACLE_RAW_SPEC,
  OracleInputError,
  type OraclePathAttachmentRow,
  ORACLE_BLOCKS,
  type OracleBlock,
  SAMPLE_BLOCKS,
  type OracleDocument,
  blockOf,
} from './document.ts';
import { type Metric, GRID_METRIC, RAW_METRIC, numDelta } from './metric.ts';
import { type OracleTolerance, type OracleRowReport, type OracleComparison, newRow } from './report.ts';
import { type PoseBlock, comparePose, compareEvents } from './pose.ts';

function listDiff(kind: string, a: readonly string[], b: readonly string[]): string[] {
  const out: string[] = [];
  const onlyA = a.filter((x) => !b.includes(x));
  const onlyB = b.filter((x) => !a.includes(x));
  if (onlyA.length > 0) out.push(`${kind} only in A: ${onlyA.map((x) => JSON.stringify(x)).join(', ')}`);
  if (onlyB.length > 0) out.push(`${kind} only in B: ${onlyB.map((x) => JSON.stringify(x)).join(', ')}`);
  if (out.length === 0 && (a.length !== b.length || a.some((name, i) => name !== b[i]))) out.push(`${kind} are the same names in a different order`);
  return out;
}

function paramDiffs(metric: Metric, kind: string, key: string, a: Record<string, unknown>, b: Record<string, unknown>, tolM: number): string[] {
  const out: string[] = [];
  const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])];
  for (const k of keys) {
    const va = a[k];
    const vb = b[k];
    if ((typeof va === 'number' || va === null) && (typeof vb === 'number' || vb === null)) {
      const d = numDelta(metric, va, vb);
      if (d === 'nonfinite' || d > tolM) out.push(`${kind} "${key}" ${k}: ${va} vs ${vb}`);
    } else if (k === 'lengths' && Array.isArray(va) && Array.isArray(vb) && va.length === vb.length) {
      // These are the only numeric arrays. JSON would collapse NaN and
      // infinities to null, and subtraction would coerce null to zero.
      let worst = 0;
      for (let i = 0; i < va.length; i++) {
        const d = numDelta(metric, va[i], vb[i]);
        if (d === 'nonfinite') {
          out.push(`${kind} "${key}" ${k}[${i}]: ${va[i]} vs ${vb[i]}`);
          break;
        }
        worst = Math.max(worst, d);
      }
      if (worst > tolM) out.push(`${kind} "${key}" ${k}: worst Δ ${metric.fmt(worst)}`);
    } else if (JSON.stringify(va) !== JSON.stringify(vb)) {
      out.push(`${kind} "${key}" ${k}: ${JSON.stringify(va)} vs ${JSON.stringify(vb)}`);
    }
  }
  return out;
}

/** Compare two `pose-oracle/4` documents — see tools/pose_oracle.ts. */
export function compareDumps(a: OracleDocument, b: OracleDocument, tol: OracleTolerance): OracleComparison {
  return compareSelected(a, b, tol);
}

/** The gate isolates a pose block while retaining the bone matrices that determine
 * which geometry is comparable. Document metadata and sample times still apply. */
export function compareSelected(a: OracleDocument, b: OracleDocument, tol: OracleTolerance, selected?: OracleBlock): OracleComparison {
  if (a.spec !== b.spec) throw new OracleInputError(`the two documents are ${a.spec} (A) and ${b.spec} (B): a --raw dump compares only with a --raw dump`);
  const raw = a.spec === ORACLE_RAW_SPEC;
  if (raw && (tol.xy !== 0 || tol.m !== 0)) throw new OracleInputError(`two --raw documents compare at tolerance 0 in ulps; --tol-xy ${tol.xy} / --tol-m ${tol.m} would widen it`);
  const metric = raw ? RAW_METRIC : GRID_METRIC;
  const oa = JSON.stringify(a.options);
  const ob = JSON.stringify(b.options);
  if (oa !== ob) throw new OracleInputError(`the two documents were posed under different options: A ${oa} vs B ${ob}`);
  // Absence first: a block one side leaves out is a SKIP by name, and one
  // neither side carries is no comparison at all.
  const skipped: string[] = [];
  const carried = new Set<OracleBlock>();
  for (const block of ORACLE_BLOCKS) {
    // A sample block is compared only where both documents carry animations; otherwise the `animations` line speaks for it.
    if ((SAMPLE_BLOCKS as readonly string[]).includes(block) && (a.animations === null || b.animations === null)) continue;
    const na = blockOf(a, block) === null;
    const nb = blockOf(b, block) === null;
    if (na && nb) {
      throw new OracleInputError(`${block} is absent from both documents (A posed by ${a.dumper}, B by ${b.dumper}), so there is nothing to compare it with`);
    }
    if (!na && !nb) {
      if (selected === undefined || block === selected || !(block.startsWith('setup.') || block.startsWith('animations.'))) {
        carried.add(block);
      }
      continue;
    }
    const side = na ? a : b;
    const why = side.absent?.find((x) => x[0] === block)?.[1];
    skipped.push(`${block}: not produced by ${side.dumper}${why === undefined ? '' : ` — ${why}`}`);
  }
  const has = (block: OracleBlock): boolean => carried.has(block);
  const tolXy = tol.xy * metric.scale;
  const tolM = tol.m * metric.scale;
  if (!Number.isFinite(tolXy) || tolXy < 0 || !Number.isFinite(tolM) || tolM < 0) {
    throw new OracleInputError(`invalid comparison tolerance: --tol-xy ${tol.xy} / --tol-m ${tol.m}`);
  }
  const aSlots = a.slots ?? [];
  const bSlots = b.slots ?? [];
  const slotBones = new Map((a.slots ?? bSlots).map((s) => [s[0], s[1]]));
  const bSlotBones = new Map(bSlots.map((s) => [s[0], s[1]]));
  const document: string[] = [
    ...(has('bones') ? listDiff('bones', a.bones ?? [], b.bones ?? []) : []),
    ...(has('slots') ? listDiff('slots', aSlots.map((s) => s[0]), bSlots.map((s) => s[0])) : []),
    ...(has('slots')
      ? aSlots.flatMap(([slot, bone]) => {
          const other = bSlotBones.get(slot);
          return other === undefined || other === bone ? [] : [`slot "${slot}" is on bone "${bone}" in A and "${other}" in B`];
        })
      : []),
    ...(has('skins') ? listDiff('skins', [...(a.skins ?? [])].sort(), [...(b.skins ?? [])].sort()) : []),
    ...(has('animations') ? listDiff('animations', (a.animations ?? []).map((x) => x.name).sort(), (b.animations ?? []).map((x) => x.name).sort()) : []),
    ...(has('constraints') ? listDiff('constraints', (a.constraints ?? []).map((c) => `${c[0]} ${c[1]}`), (b.constraints ?? []).map((c) => `${c[0]} ${c[1]}`)) : []),
  ];
  const byName = <T extends { name: string }>(l: T[]): Map<string, T> => new Map(l.map((x) => [x.name, x]));
  const aPhysics = has('physics') ? (a.physics ?? []) : [];
  const bPhysics = has('physics') ? (b.physics ?? []) : [];
  const pb = byName(bPhysics);
  for (const p of aPhysics) {
    const q = pb.get(p.name);
    if (q === undefined) document.push(`physics constraint "${p.name}" only in A`);
    else document.push(...paramDiffs(metric, 'physics constraint', p.name, p as unknown as Record<string, unknown>, q as unknown as Record<string, unknown>, tolM));
  }
  for (const q of bPhysics) if (!aPhysics.some((p) => p.name === q.name)) document.push(`physics constraint "${q.name}" only in B`);
  const aPaths = has('paths') ? (a.paths ?? []) : [];
  const bPaths = has('paths') ? (b.paths ?? []) : [];
  const qb = byName(bPaths);
  for (const p of aPaths) {
    const q = qb.get(p.name);
    if (q === undefined) document.push(`path constraint "${p.name}" only in A`);
    else document.push(...paramDiffs(metric, 'path constraint', p.name, p as unknown as Record<string, unknown>, q as unknown as Record<string, unknown>, tolM));
  }
  for (const q of bPaths) if (!aPaths.some((p) => p.name === q.name)) document.push(`path constraint "${q.name}" only in B`);
  const aPa = has('pathAttachments') ? (a.pathAttachments ?? []) : [];
  const bPa = has('pathAttachments') ? (b.pathAttachments ?? []) : [];
  const paKey = (x: OraclePathAttachmentRow): string => `${x.skin}/${x.slot}/${x.placeholder}`;
  const paId = (x: OraclePathAttachmentRow): string => JSON.stringify([x.skin, x.slot, x.placeholder]);
  const paa = new Set(aPa.map(paId));
  const pab = new Map(bPa.map((x) => [paId(x), x]));
  for (const p of aPa) {
    const q = pab.get(paId(p));
    if (q === undefined) document.push(`path attachment "${paKey(p)}" only in A`);
    else document.push(...paramDiffs(metric, 'path attachment', paKey(p), p as unknown as Record<string, unknown>, q as unknown as Record<string, unknown>, tolM));
  }
  for (const q of bPa) if (!paa.has(paId(q))) document.push(`path attachment "${paKey(q)}" only in B`);

  const rows: OracleRowReport[] = [];
  const setupCarry = new Set<PoseBlock>((['bones', 'slots', 'drawOrder', 'attachments', 'clips', 'clipped', 'uvs'] as const).filter((k) => has(`setup.${k}`)));
  if (setupCarry.size > 0) {
    const setupRow = newRow('(setup)');
    comparePose(metric, setupRow, null, a.setup, b.setup, tolXy, tolM, slotBones, setupCarry);
    rows.push(setupRow);
  }
  const animB = byName(has('animations') ? (b.animations ?? []) : []);
  const sampleCarry = new Set<PoseBlock>((['bones', 'slots', 'drawOrder', 'attachments', 'clips', 'clipped', 'uvs'] as const).filter((k) => has(`animations.${k}`)));
  for (const anim of has('animations') ? (a.animations ?? []) : []) {
    const other = animB.get(anim.name);
    if (other === undefined) continue;
    const row = newRow(anim.name);
    const dd = numDelta(metric, anim.duration, other.duration);
    if (dd === 'nonfinite' || dd > tolM) {
      row.mismatches.duration = 1;
      row.findings.push(`animation "${anim.name}": duration ${anim.duration} vs ${other.duration}`);
    }
    if (anim.samples.length !== other.samples.length) {
      row.mismatches.samples = 1;
      row.findings.push(`animation "${anim.name}": ${anim.samples.length} samples vs ${other.samples.length}`);
    }
    const count = Math.min(anim.samples.length, other.samples.length);
    for (let i = 0; i < count; i++) {
      const sa = anim.samples[i];
      const sb = other.samples[i];
      const dt = numDelta(metric, sa.t, sb.t);
      if (dt === 'nonfinite' || dt > tolM) {
        row.mismatches.time = (row.mismatches.time ?? 0) + 1;
        row.findings.push(`animation "${anim.name}" sample ${i}: t=${sa.t} vs ${sb.t}`);
      }
      comparePose(metric, row, sa.t, sa, sb, tolXy, tolM, slotBones, sampleCarry);
      if (has('animations.events')) compareEvents(metric, row, sa.t, sa.events ?? [], sb.events ?? [], tolM);
    }
    rows.push(row);
  }
  const all = [...document, ...rows.flatMap((x) => x.findings)];
  return {
    raw: metric.raw,
    identical: all.length === 0,
    skipped,
    rows,
    document,
    first: all[0] ?? null,
    worstXy: Math.max(0, ...rows.map((x) => x.worstXy.d)) / metric.scale,
    worstM: Math.max(0, ...rows.map((x) => x.worstM.d)) / metric.scale,
    worstVertex: Math.max(0, ...rows.map((x) => x.worstVertex.d)) / metric.scale,
    excluded: rows.reduce((s, x) => s + x.excluded, 0),
    boneSamples: rows.reduce((s, x) => s + x.boneSamples, 0),
  };
}
