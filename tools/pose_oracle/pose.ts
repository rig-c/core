import {
  ORACLE_EPS_DET,
  type Num,
  type BoneRow,
  type AttachmentRow,
  type ClipRow,
  type ClippedRow,
  type UvRow,
  type EventRow,
  type OracleDocumentPose,
} from './document.ts';
import { type Metric, numDelta } from './metric.ts';
import { type OracleRowReport } from './report.ts';

const at = (row: string, t: Num): string => (row === '(setup)' ? 'the setup pose' : `animation "${row}" t=${t ?? 'null'}`);

/** Bones excluded at one sample: `|det| < ε` in either pose, and their descendants. */
export function illConditioned(a: BoneRow[], b: Map<string, BoneRow>): Set<string> {
  const bad = new Set<string>();
  const det = (row: BoneRow): number | null =>
    row[3] === null || row[4] === null || row[5] === null || row[6] === null ? null : row[3] * row[6] - row[4] * row[5];
  for (const row of a) {
    const other = b.get(row[0]);
    const da = det(row);
    const db = other === undefined ? null : det(other);
    if ((da !== null && Math.abs(da) < ORACLE_EPS_DET) || (db !== null && Math.abs(db) < ORACLE_EPS_DET)) bad.add(row[0]);
  }
  if (bad.size === 0) return bad;
  // Bones are listed parent-before-child, so one pass carries the exclusion down.
  for (const row of a) if (row[8] !== null && bad.has(row[8])) bad.add(row[0]);
  return bad;
}

/** The pose blocks a comparison reads; a setup pose one side leaves partly absent passes fewer. */
export type PoseBlock = 'bones' | 'slots' | 'drawOrder' | 'attachments' | 'clips' | 'clipped' | 'uvs';
const EVERY_POSE_BLOCK: ReadonlySet<PoseBlock> = new Set<PoseBlock>(['bones', 'slots', 'drawOrder', 'attachments', 'clips', 'clipped', 'uvs']);

export function comparePose(
  metric: Metric,
  row: OracleRowReport,
  t: Num,
  pa: OracleDocumentPose,
  pb: OracleDocumentPose,
  tolXy: number,
  tolM: number,
  slotBones: Map<string, string>,
  carry: ReadonlySet<PoseBlock> = EVERY_POSE_BLOCK,
): void {
  const where = at(row.name, t);
  const note = (kind: string, text: string): void => {
    row.mismatches[kind] = (row.mismatches[kind] ?? 0) + 1;
    row.findings.push(`${where}: ${text}`);
  };
  // A block not carried is compared as empty on both sides, which is nothing.
  const take = <T>(block: PoseBlock, l: T[] | null): T[] => (carry.has(block) && l !== null ? l : []);
  const a = { bones: take('bones', pa.bones), slots: take('slots', pa.slots), drawOrder: take('drawOrder', pa.drawOrder), attachments: take('attachments', pa.attachments), clips: take('clips', pa.clips), clipped: take('clipped', pa.clipped), uvs: take('uvs', pa.uvs) };
  const b = { bones: take('bones', pb.bones), slots: take('slots', pb.slots), drawOrder: take('drawOrder', pb.drawOrder), attachments: take('attachments', pb.attachments), clips: take('clips', pb.clips), clipped: take('clipped', pb.clipped), uvs: take('uvs', pb.uvs) };
  row.samples++;
  const bBones = new Map(b.bones.map((x) => [x[0], x]));
  // Selecting geometry alone still needs both poses to identify collapsed
  // bones. Count excluded bone samples only when judging the bones themselves.
  const geometryOnly = !carry.has('bones') && (carry.has('attachments') || carry.has('clips') || carry.has('clipped'));
  const excluded = geometryOnly && pa.bones !== null && pb.bones !== null
    ? illConditioned(pa.bones, new Map(pb.bones.map((x) => [x[0], x])))
    : illConditioned(a.bones, bBones);
  if (carry.has('bones')) row.excluded += excluded.size;
  for (const bone of a.bones) {
    const other = bBones.get(bone[0]);
    if (other === undefined) {
      note('roster', `bone "${bone[0]}" is in A's pose and not in B's`);
      continue;
    }
    if (bone[7] !== other[7]) note('active', `bone "${bone[0]}" active ${bone[7]} vs ${other[7]}`);
    if (bone[8] !== other[8]) note('parent', `bone "${bone[0]}" parent ${JSON.stringify(bone[8])} vs ${JSON.stringify(other[8])}`);
    if (excluded.has(bone[0])) continue;
    row.boneSamples++;
    let dxy = 0;
    let dm = 0;
    let nonFinite = false;
    for (let i = 1; i <= 6; i++) {
      const d = numDelta(metric, bone[i] as Num, other[i] as Num);
      if (d === 'nonfinite') {
        nonFinite = true;
        continue;
      }
      if (i <= 2) dxy = Math.max(dxy, d);
      else dm = Math.max(dm, d);
    }
    if (nonFinite) note('nonFinite', `bone "${bone[0]}" has a non-finite term in A or B`);
    if (dxy === 0 && dm === 0 && !nonFinite) row.exact++;
    if (dxy > row.worstXy.d) row.worstXy = { d: dxy, what: `bone "${bone[0]}" at ${where}` };
    if (dm > row.worstM.d) row.worstM = { d: dm, what: `bone "${bone[0]}" at ${where}` };
    if (dxy > tolXy || dm > tolM) {
      row.over++;
      row.findings.push(
        `${where}: bone "${bone[0]}" Δxy ${metric.fmt(dxy)} Δabcd ${metric.fmt(dm)} — A [${bone.slice(1, 7).join(', ')}] B [${other.slice(1, 7).join(', ')}]`,
      );
    }
  }
  for (const bone of b.bones) if (!a.bones.some((x) => x[0] === bone[0])) note('roster', `bone "${bone[0]}" is in B's pose and not in A's`);

  const bSlots = new Map(b.slots.map((x) => [x[0], x]));
  for (const slot of a.slots) {
    const other = bSlots.get(slot[0]);
    if (other === undefined) {
      note('roster', `slot "${slot[0]}" is in A's pose and not in B's`);
      continue;
    }
    if (slot[1] !== other[1]) note('attachment', `slot "${slot[0]}" shows ${JSON.stringify(slot[1])} vs ${JSON.stringify(other[1])}`);
    if (slot[7] !== other[7]) note('path', `slot "${slot[0]}" region path ${JSON.stringify(slot[7])} vs ${JSON.stringify(other[7])}`);
    if (slot[8] !== other[8]) note('blend', `slot "${slot[0]}" blend ${JSON.stringify(slot[8])} vs ${JSON.stringify(other[8])}`);
    let dc = 0;
    for (let i = 2; i <= 5; i++) {
      const d = numDelta(metric, slot[i] as Num, other[i] as Num);
      dc = d === 'nonfinite' ? Infinity : Math.max(dc, d);
    }
    if (dc > tolM) note('colour', `slot "${slot[0]}" colour Δ ${Number.isFinite(dc) ? metric.fmt(dc) : 'non-finite'}`);
    const da = slot[6];
    const db = other[6];
    if ((da === null) !== (db === null)) note('dark', `slot "${slot[0]}" dark colour ${da === null ? 'absent' : 'present'} vs ${db === null ? 'absent' : 'present'}`);
    else if (da !== null && db !== null) {
      const d = Math.max(...[0, 1, 2].map((i) => {
        const x = numDelta(metric, da[i], db[i]);
        return x === 'nonfinite' ? Infinity : x;
      }));
      if (d > tolM) note('dark', `slot "${slot[0]}" dark colour Δ ${Number.isFinite(d) ? metric.fmt(d) : 'non-finite'}`);
    }
  }
  for (const slot of b.slots) if (!a.slots.some((x) => x[0] === slot[0])) note('roster', `slot "${slot[0]}" is in B's pose and not in A's`);

  const firstSlot = a.drawOrder.findIndex((s, k) => s !== b.drawOrder[k]);
  if (firstSlot !== -1 || a.drawOrder.length !== b.drawOrder.length) {
    const i = firstSlot === -1 ? a.drawOrder.length : firstSlot;
    note('drawOrder', `draw order differs from position ${i}: A ${JSON.stringify(a.drawOrder[i] ?? null)} vs B ${JSON.stringify(b.drawOrder[i] ?? null)}`);
  }

  // A slash may occur in either name. Keep the familiar label for
  // diagnostics and match the actual pair without a delimiter collision.
  const id = (x: AttachmentRow | ClipRow | UvRow): string => JSON.stringify([x[0], x[1]]);
  const geometry = (kind: 'attachment' | 'clip', la: Array<AttachmentRow | ClipRow>, lb: Array<AttachmentRow | ClipRow>, boneOf: (slot: string) => string | null): void => {
    const key = (x: AttachmentRow | ClipRow): string => `${x[0]}/${x[1]}`;
    const mb = new Map(lb.map((x) => [id(x), x]));
    for (const x of la) {
      const y = mb.get(id(x));
      if (y === undefined) {
        note(`${kind}Roster`, `${kind} "${key(x)}" is drawn in A and not in B`);
        continue;
      }
      if (x[2] !== y[2]) note(kind === 'attachment' ? 'kind' : 'clipEnd', `${kind} "${key(x)}" ${kind === 'attachment' ? 'kind' : 'end slot'} ${JSON.stringify(x[2])} vs ${JSON.stringify(y[2])}`);
      const bone = boneOf(x[0]);
      if (bone !== null && excluded.has(bone)) continue;
      const va = x[3];
      const vb = y[3];
      if (va.length !== vb.length) {
        note('vertexCount', `${kind} "${key(x)}" has ${va.length / 2} vertices in A and ${vb.length / 2} in B`);
        continue;
      }
      let worst = 0;
      let worstAt = -1;
      let nonFinite = false;
      for (let i = 0; i < va.length; i++) {
        const d = numDelta(metric, va[i], vb[i]);
        if (d === 'nonfinite') {
          nonFinite = true;
          continue;
        }
        if (d > worst) {
          worst = d;
          worstAt = i >> 1;
        }
      }
      row.vertices += va.length / 2;
      if (nonFinite) note('nonFinite', `${kind} "${key(x)}" has a non-finite vertex in A or B`);
      if (worst > row.worstVertex.d) row.worstVertex = { d: worst, what: `${kind} "${key(x)}" vertex ${worstAt} at ${where}` };
      if (worst > tolXy) {
        row.verticesOver++;
        row.findings.push(`${where}: ${kind} "${key(x)}" vertex ${worstAt} moved ${metric.fmt(worst)}`);
      }
    }
    const ma = new Set(la.map(id));
    for (const y of lb) if (!ma.has(id(y))) note(`${kind}Roster`, `${kind} "${key(y)}" is drawn in B and not in A`);
  };
  // A slot whose bone is excluded draws geometry the rule does not compare.
  geometry('attachment', a.attachments, b.attachments, (slot) => slotBones.get(slot) ?? null);
  geometry('clip', a.clips, b.clips, (slot) => slotBones.get(slot) ?? null);

  // The triangles drawn under a clip (issue #964): the rows in draw order, the clipper's return value and triangle list exact, vertices within --tol-xy and UVs within --tol-m.
  const ckey = (x: ClippedRow): string => `${x[0]}/${x[1]}`;
  if (a.clipped.length !== b.clipped.length || a.clipped.some((x, i) => x[0] !== b.clipped[i][0] || x[1] !== b.clipped[i][1])) {
    note('clippedRoster', `the slots drawn under a clip are [${a.clipped.map(ckey).join(', ')}] in A and [${b.clipped.map(ckey).join(', ')}] in B`);
  } else {
    a.clipped.forEach((x, i) => {
      const y = b.clipped[i];
      const bone = slotBones.get(x[0]) ?? null;
      if (bone !== null && excluded.has(bone)) return;
      if (x[2] !== y[2]) note('clippedFlag', `clipped "${ckey(x)}": the clipper returned ${x[2]} in A and ${y[2]} in B`);
      if (x[5].join(',') !== y[5].join(',')) note('clippedTriangles', `clipped "${ckey(x)}": ${x[5].length / 3} triangle(s) in A and ${y[5].length / 3} in B${x[5].length === y[5].length ? ', indexed differently' : ''}`);
      if (x[3].length !== y[3].length || x[4].length !== y[4].length) {
        note('clippedCount', `clipped "${ckey(x)}" has ${x[3].length / 2} vertices in A and ${y[3].length / 2} in B`);
        return;
      }
      let worst = 0;
      let worstAt = -1;
      let worstUv = 0;
      for (let k = 0; k < x[3].length; k++) {
        const d = numDelta(metric, x[3][k], y[3][k]);
        const du = numDelta(metric, x[4][k], y[4][k]);
        if (d === 'nonfinite' || du === 'nonfinite') {
          note('nonFinite', `clipped "${ckey(x)}" has a non-finite number in A or B`);
          return;
        }
        if (d > worst) {
          worst = d;
          worstAt = k >> 1;
        }
        worstUv = Math.max(worstUv, du);
      }
      row.vertices += x[3].length / 2;
      if (worst > row.worstVertex.d) row.worstVertex = { d: worst, what: `clipped "${ckey(x)}" vertex ${worstAt} at ${where}` };
      if (worst > tolXy) {
        row.verticesOver++;
        row.findings.push(`${where}: clipped "${ckey(x)}" vertex ${worstAt} moved ${metric.fmt(worst)}`);
      }
      if (worstUv > tolM) note('clippedUv', `clipped "${ckey(x)}" UV Δ ${metric.fmt(worstUv)}`);
    });
  }

  // Each drawn attachment's page and page UVs (issue #967): matched by slot and attachment, as the attachments are — their order is the draw order's, which that block judges; the page and the count exact, every UV within --tol-m. Not excused by the ill-conditioned rule: a UV reads no bone.
  const ukey = (x: UvRow): string => `${x[0]}/${x[1]}`;
  const ub = new Map(b.uvs.map((x) => [id(x), x]));
  for (const x of a.uvs) {
    const y = ub.get(id(x));
    if (y === undefined) {
      note('uvRoster', `uvs "${ukey(x)}" is drawn in A and not in B`);
      continue;
    }
    if (x[2] !== y[2]) note('uvPage', `uvs "${ukey(x)}": page ${JSON.stringify(x[2])} in A and ${JSON.stringify(y[2])} in B`);
    if (x[3].length !== y[3].length) {
      note('uvCount', `uvs "${ukey(x)}" has ${x[3].length / 2} UV pair(s) in A and ${y[3].length / 2} in B`);
      continue;
    }
    let worst = 0;
    let worstAt = -1;
    let nonFinite = false;
    for (let k = 0; k < x[3].length; k++) {
      const d = numDelta(metric, x[3][k], y[3][k]);
      if (d === 'nonfinite') {
        nonFinite = true;
        continue;
      }
      if (d > worst) {
        worst = d;
        worstAt = k;
      }
    }
    if (nonFinite) note('nonFinite', `uvs "${ukey(x)}" has a non-finite UV in A or B`);
    if (worst > tolM) note('uv', `uvs "${ukey(x)}" ${worstAt % 2 === 0 ? 'u' : 'v'} of pair ${worstAt >> 1} Δ ${metric.fmt(worst)} — A ${x[3][worstAt]} B ${y[3][worstAt]}`);
  }
  const ua = new Set(a.uvs.map(id));
  for (const y of b.uvs) if (!ua.has(id(y))) note('uvRoster', `uvs "${ukey(y)}" is drawn in B and not in A`);
}

export function compareEvents(metric: Metric, row: OracleRowReport, t: Num, a: EventRow[], b: EventRow[], tolM: number): void {
  const where = at(row.name, t);
  const same =
    a.length === b.length &&
    a.every((e, i) => {
      const f = b[i];
      const dt = numDelta(metric, e[1], f[1]);
      const df = numDelta(metric, e[3], f[3]);
      return e[0] === f[0] && e[2] === f[2] && e[4] === f[4] && dt !== 'nonfinite' && dt <= tolM && df !== 'nonfinite' && df <= tolM;
    });
  if (same) return;
  row.mismatches.event = (row.mismatches.event ?? 0) + 1;
  const show = (l: EventRow[]): string => (l.length === 0 ? 'none' : l.map((e) => `${e[0]}@${e[1]}(${e[2]}, ${e[3]}, ${JSON.stringify(e[4])})`).join(' '));
  row.findings.push(`${where}: events fired A ${show(a)} vs B ${show(b)}`);
}
