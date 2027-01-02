/**
 * Model-document-vs-runtime structure census for `tools/survey_hashes.ts` (issue #1019).
 */
import { CoreInputError, readModel } from '../../src/core/index.ts';
import { deformPosers, type DeformSurveyInput } from '../../src/deformmeasure.ts';
import type { SurveyAnimation, SurveyMesh, SurveyStructure } from '../../src/deformstructure.ts';
import { byCodeUnit, partWays, sameValue } from './format.ts';
import type { HookTally } from './types.ts';

/**
 * The reads a structure census counts, in the order its lines print them —
 * one per read the survey makes of the skeleton's structure
 * (`SurveyStructure` in `src/deformstructure.ts`).
 */
export const STRUCTURE_READS = [
  'animations.order', 'deforms.timeline', 'deforms.slot', 'deforms.placement', 'deforms.frames', 'deforms.vertices', 'deforms.curve',
  'mesh.name', 'mesh.triangles', 'mesh.worldVerticesLength', 'mesh.weighted', 'mesh.timelineSlots', 'mesh.record',
  'slotKeyTimes', 'sliders.order', 'sliders.fields', 'skins',
] as const;
export type StructureRead = (typeof STRUCTURE_READS)[number];

/**
 * What the model document STATES for the reads that are derivations, compared
 * to the runtime's value as it is — so the census can say which reads the
 * model holds verbatim and which the reader derives (the header of
 * `src/deformstructure.ts`). One count per rule.
 */
export const STRUCTURE_RAW = ['animations.order', 'deforms.frames', 'deforms.vertices', 'deforms.curve.bezier', 'sliders.duration'] as const;
export type StructureRaw = (typeof STRUCTURE_RAW)[number];

export interface StructureCensus {
  reads: Record<StructureRead, HookTally>;
  /** For each derivation: how many of its values the model's STATED value already equals. */
  raw: Record<StructureRaw, { equal: number; of: number }>;
  /** What the model reader or the runtime refused, when either did. */
  refused: string | null;
}

/** The census of one build's three texts: every read off the runtime's parse and off the model document, held at tolerance 0. */
export function structureCensus(input: DeformSurveyInput & { modelText: string }): StructureCensus {
  const reads = Object.fromEntries(STRUCTURE_READS.map((r) => [r, { exact: 0, calls: 0, first: null }])) as Record<StructureRead, HookTally>;
  const raw = Object.fromEntries(STRUCTURE_RAW.map((r) => [r, { equal: 0, of: 0 }])) as Record<StructureRaw, { equal: number; of: number }>;
  const tally = (read: StructureRead, where: string, a: unknown, b: unknown): void => {
    const t = reads[read];
    t.calls++;
    if (sameValue(a, b)) t.exact++;
    else t.first ??= `${where}: spine-core ${partWays(a, b)} from the model`;
  };
  const rawTally = (rule: StructureRaw, same: boolean): void => {
    raw[rule].of++;
    if (same) raw[rule].equal++;
  };
  try {
    const { structure: rt, model } = deformPosers(input);
    const doc = readModel(input.modelText);
    const names = (s: SurveyStructure): string[] => s.animations.map((a) => a.name);
    tally('animations.order', 'the animations', names(rt).join('\n'), names(model).join('\n'));
    rawTally('animations.order', doc.animations.map((a) => a.name).join('\n') === names(rt).join('\n'));
    tally('skins', 'the skins', rt.skins.map((k) => `${k.name}×${rt.skinsNamed(k.name)}`).join('\n'), model.skins.map((k) => `${k.name}×${model.skinsNamed(k.name)}`).join('\n'));
    const slotIndexIn = (s: SurveyStructure, name: string): number => {
      for (let i = 0; ; i++) {
        const n = s.slotName(i);
        if (n === name) return i;
        if (n === `#${i}`) return -1;
      }
    };
    const meshesSeen = new Set<SurveyMesh>();
    for (const ra of rt.animations) {
      const ma = model.animations.find((a) => a.name === ra.name);
      if (ma === undefined) continue;
      tally('deforms.timeline', `"${ra.name}"'s deform timelines`, ra.deforms.length, ma.deforms.length);
      ra.deforms.forEach((rd, i) => {
        const md = ma.deforms[i];
        if (md === undefined) return;
        const where = `"${ra.name}" deform ${i}`;
        tally('deforms.slot', where, rt.slotName(rd.slotIndex), model.slotName(md.slotIndex));
        const rp = rd.placement();
        const mp = md.placement();
        tally('deforms.placement', where, `${rp.skin}/${rp.placeholder}/${rp.holder?.name ?? '(none)'}`, `${mp.skin}/${mp.placeholder}/${mp.holder?.name ?? '(none)'}`);
        tally('deforms.frames', where, Array.from(rd.frames), Array.from(md.frames));
        const stated = doc.animations.find((a) => a.name === ra.name)?.timelines.attachments.find((t) => t.skin === mp.skin && t.slot === model.slotName(md.slotIndex) && t.attachment === mp.placeholder)?.deform ?? [];
        Array.from(rd.frames).forEach((f, k) => rawTally('deforms.frames', stated[k] !== undefined && Object.is(stated[k].stated, f)));
        for (let k = 0; k < rd.frames.length; k++) {
          const rv = rd.vertices(k);
          const mv = md.vertices(k);
          tally('deforms.vertices', `${where} key ${k}`, rv === undefined ? null : Array.from(rv), mv === undefined ? null : Array.from(mv));
          const key = stated[k];
          rawTally('deforms.vertices', key !== undefined && rv !== undefined && key.offset === 0 && key.vertices.length === rv.length && key.vertices.every((v, j) => Object.is(v, rv[j])));
        }
        for (let k = 0; k + 1 < rd.frames.length; k++) {
          const rc = rd.curve(k);
          const mc = md.curve(k);
          tally('deforms.curve', `${where} span ${k}`, rc.kind === 'bezier' ? Array.from(rc.points) : rc.kind, mc.kind === 'bezier' ? Array.from(mc.points) : mc.kind);
          if (rc.kind === 'bezier') {
            const c = stated[k]?.curve;
            rawTally('deforms.curve.bezier', Array.isArray(c) && c.length === rc.points.length && c.every((v, j) => Object.is(v, rc.points[j])));
          }
        }
        const rm = rd.mesh;
        const mm = md.mesh;
        if ((rm === null) !== (mm === null)) {
          tally('mesh.name', where, rm === null ? 'not a mesh' : 'a mesh', mm === null ? 'not a mesh' : 'a mesh');
          return;
        }
        if (rm === null || mm === null || meshesSeen.has(rm)) return;
        meshesSeen.add(rm);
        tally('mesh.name', where, rm.name, mm.name);
        tally('mesh.triangles', where, Array.from(rm.triangles), Array.from(mm.triangles));
        tally('mesh.worldVerticesLength', where, rm.worldVerticesLength, mm.worldVerticesLength);
        tally('mesh.weighted', where, rm.weighted, mm.weighted);
        // A set — the survey asks only whether one of them draws the mesh, and their key times — named, so two orders of slots compare.
        const slotSet = (s: SurveyStructure, list: readonly number[]): string => [...new Set(list.map((i) => s.slotName(i)))].sort(byCodeUnit).join('\n');
        tally('mesh.timelineSlots', where, slotSet(rt, rm.timelineSlots.filter((i) => i !== rd.slotIndex)), slotSet(model, mm.timelineSlots.filter((i) => i !== md.slotIndex)));
        tally('mesh.record', where, JSON.stringify(rm.record), JSON.stringify(mm.record));
        // The times the slots it reaches can change visibility at — read as a set, as the survey's split reads them.
        const reached = [rd.slotIndex, ...rm.timelineSlots].map((i) => rt.slotName(i));
        const times = (s: SurveyStructure, a: SurveyAnimation): string =>
          [...new Set(a.slotKeyTimes(new Set(reached.map((n) => slotIndexIn(s, n)))))].sort((x, y) => x - y).join(',');
        tally('slotKeyTimes', where, times(rt, ra), times(model, ma));
      });
    }
    tally('sliders.order', 'the sliders', rt.sliders.map((s) => s.name).join('\n'), model.sliders.map((s) => s.name).join('\n'));
    for (const rs of rt.sliders) {
      const ms = model.sliders.find((s) => s.name === rs.name);
      if (ms === undefined) continue;
      // A bone-less slider's dial is its time, so the survey reads none of its mapping — and the two readings part there: the
      // runtime sets no property and leaves `scale` at 0 where the document states the parser's 1 (measured, issue #1019).
      const fields = rs.bone === null ? (['mix', 'animation', 'bone', 'local', 'loop'] as const) : (['mix', 'animation', 'bone', 'local', 'stated', 'from', 'to', 'scale', 'loop'] as const);
      for (const f of fields) tally('sliders.fields', `slider "${rs.name}" ${f}`, rs[f], ms[f]);
      if (rs.animation !== '') {
        tally('sliders.fields', `slider "${rs.name}" duration`, rs.duration, ms.duration);
        const declared = doc.animations.find((a) => a.name === rs.animation)?.timelines.declared;
        rawTally('sliders.duration', declared !== undefined && Object.is(declared, rs.duration));
      }
    }
    return { reads, raw, refused: null };
  } catch (err) {
    if (!(err instanceof CoreInputError)) throw err;
    return { reads, raw, refused: err.message };
  }
}

/** The census's lines: one per read with values, one per derivation, and the verdict. */
export function structureLines(rows: ReadonlyArray<{ name: string; census: StructureCensus | null }>): { lines: string[]; exact: boolean } {
  const lines: string[] = [];
  const total = Object.fromEntries(STRUCTURE_READS.map((r) => [r, { exact: 0, calls: 0, first: null }])) as Record<StructureRead, HookTally>;
  const raw = Object.fromEntries(STRUCTURE_RAW.map((r) => [r, { equal: 0, of: 0 }])) as Record<StructureRaw, { equal: number; of: number }>;
  let refused = 0;
  for (const r of rows) {
    if (r.census === null) continue;
    if (r.census.refused !== null) {
      refused++;
      lines.push(`  REFUSED  ${r.name}: ${r.census.refused}`);
    }
    for (const k of STRUCTURE_READS) {
      const t = r.census.reads[k];
      total[k].exact += t.exact;
      total[k].calls += t.calls;
      if (t.first !== null) {
        total[k].first ??= `${r.name}: ${t.first}`;
        lines.push(`  OFF  ${r.name}  ${k}: ${t.exact} equal of ${t.calls} — first ${t.first}`);
      }
    }
    for (const k of STRUCTURE_RAW) {
      raw[k].equal += r.census.raw[k].equal;
      raw[k].of += r.census.raw[k].of;
    }
  }
  for (const k of STRUCTURE_READS) lines.push(`  READ  ${k}: ${total[k].exact} equal of ${total[k].calls}`);
  for (const k of STRUCTURE_RAW) lines.push(`  STATED  ${k}: the model's stated value is the runtime's on ${raw[k].equal} of ${raw[k].of}`);
  const exact = refused === 0 && STRUCTURE_READS.every((k) => total[k].exact === total[k].calls);
  const counted = rows.filter((r) => r.census !== null).length;
  lines.push(`STRUCTURE (tolerance 0) ${exact ? 'EXACT' : 'OFF'} — ${counted} row(s) built, ${refused} refused; ${STRUCTURE_READS.map((k) => `${k} ${total[k].exact}/${total[k].calls}`).join(', ')}`);
  return { lines, exact };
}
