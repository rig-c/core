/**
 * Core-vs-spine-core hook census for `tools/survey_hashes.ts`.
 */
import { DIAL_BONE_FIELDS } from '../../src/core/hooks.ts';
import { CoreInputError } from '../../src/core/index.ts';
import { deformPosers, type DeformSurveyInput, type ShownReading, type SurveyPose } from '../../src/deformmeasure.ts';
import type { SurveyDeformTimeline, SurveyMesh } from '../../src/deformstructure.ts';
import { partWays, sameValue } from './format.ts';
import type { HookTally } from './types.ts';

/** The hooks a census counts, in the order its lines print them. */
export const HOOKS = [
  'jump.under', 'jump.shown', 'jump.rows.posed', 'jump.float32.posed', 'jump.rows.cleared', 'jump.float32.cleared', 'jump.rows.replaced', 'jump.float32.replaced',
  'dial.base', 'dial.read', 'dial.applied', 'dial.time.applied', 'dial.under', 'dial.shown', 'dial.float32.posed', 'dial.float32.cleared',
] as const;
export type Hook = (typeof HOOKS)[number];

export interface HookCensus {
  hooks: Record<Hook, HookTally>;
  /** The core's refusal, when it refused the build — every call is then off. */
  refused: string | null;
}

const SHOWN_FIELDS = ['shown', 'showsThisMesh', 'slotAlpha', 'attachmentAlpha', 'alpha'] as const;

/** The census of one build's three texts (the header's `hooks`). */
export function hookCensus(input: DeformSurveyInput & { modelText: string }): HookCensus {
  const hooks = Object.fromEntries(HOOKS.map((h) => [h, { exact: 0, calls: 0, first: null }])) as Record<Hook, HookTally>;
  const tally = (hook: Hook, where: string, a: unknown, b: unknown): void => {
    const t = hooks[hook];
    t.calls++;
    if (sameValue(a, b)) t.exact++;
    else t.first ??= `${where}: spine-core ${partWays(a, b)} from the core`;
  };
  try {
    const { data, structure, spine, core } = deformPosers(input);
    /** The two poses read alike: the skin, and each (slot, mesh)'s shown reading and world vertices — as the survey reads them, then replaced. */
    const poses = (kind: 'jump' | 'dial', where: string, a: SurveyPose, b: SurveyPose, meshes: ReadonlyArray<{ slotIndex: number; attachment: SurveyMesh; keys: ReadonlyArray<ArrayLike<number>> }>): void => {
      tally(kind === 'jump' ? 'jump.under' : 'dial.under', where, a.under(), b.under());
      for (const { slotIndex, attachment, keys } of meshes) {
        const at = `${where} slot #${slotIndex} mesh "${attachment.name}"`;
        for (const s of [slotIndex, ...attachment.timelineSlots]) {
          const ra: ShownReading = a.shownAt(s, attachment);
          const rb: ShownReading = b.shownAt(s, attachment);
          for (const f of SHOWN_FIELDS) tally(kind === 'jump' ? 'jump.shown' : 'dial.shown', `${at} on slot #${s} ${f}`, ra[f], rb[f]);
        }
        if (kind === 'jump') tally('jump.rows.posed', at, a.rows(slotIndex, attachment, 'posed'), b.rows(slotIndex, attachment, 'posed'));
        tally(kind === 'jump' ? 'jump.float32.posed' : 'dial.float32.posed', at, a.deformed(slotIndex, attachment), b.deformed(slotIndex, attachment));
        if (kind === 'jump') tally('jump.rows.cleared', at, a.rows(slotIndex, attachment, 'cleared'), b.rows(slotIndex, attachment, 'cleared'));
        tally(kind === 'jump' ? 'jump.float32.cleared' : 'dial.float32.cleared', at, a.plain(slotIndex, attachment), b.plain(slotIndex, attachment));
        if (kind !== 'jump') continue;
        keys.forEach((v, k) => {
          tally('jump.rows.replaced', `${at} key ${k}`, a.rows(slotIndex, attachment, v), b.rows(slotIndex, attachment, v));
          tally('jump.float32.replaced', `${at} key ${k}`, a.withDeform(slotIndex, attachment, v), b.withDeform(slotIndex, attachment, v));
        });
      }
    };
    const deformed = (animation: string): Array<{ slotIndex: number; attachment: SurveyMesh; keys: ReadonlyArray<ArrayLike<number>>; timeline: SurveyDeformTimeline }> =>
      (structure.animations.find((a) => a.name === animation)?.deforms ?? []).flatMap((tl) => {
        const mesh = tl.mesh;
        if (mesh === null || mesh.triangles.length < 3) return [];
        const keys = Array.from({ length: tl.frames.length }, (_v, k) => tl.vertices(k) ?? []);
        return [{ slotIndex: tl.slotIndex, attachment: mesh, keys, timeline: tl }];
      });
    for (const anim of structure.animations) {
      for (const m of deformed(anim.name)) {
        const skin = m.timeline.placement().holder;
        const frames = Array.from(m.timeline.frames);
        const duration = data.findAnimation(anim.name)?.duration ?? 0;
        const times = [...frames, ...frames.slice(1).map((t, i) => (frames[i] + t) / 2), duration + 0.25];
        for (const t of times) {
          const where = `"${anim.name}" at ${t}`;
          poses('jump', where, spine.track(skin, anim.name, t), core.track(skin, anim.name, t), [m]);
        }
      }
    }
    for (const c of structure.sliders) {
      const meshes = deformed(c.animation);
      for (const skin of structure.skins) {
        const where = `slider "${c.name}" under skin "${skin.name}"`;
        const a = spine.dial(skin, c);
        const b = core.dial(skin, c);
        if (a === null || b === null) {
          tally('dial.applied', where, a === null ? 'no dial' : 'a dial', b === null ? 'no dial' : 'a dial');
          continue;
        }
        const probe = (field: (typeof DIAL_BONE_FIELDS)[number] | null, u: number): void => {
          const at = `${where} ${field ?? 'time'} ${u}`;
          const ra = a.at(field, u);
          const rb = b.at(field, u);
          if (field !== null) tally('dial.read', at, ra.read, rb.read);
          tally(field === null ? 'dial.time.applied' : 'dial.applied', at, ra.applied, rb.applied);
        };
        if (a.hasBone) {
          for (const field of DIAL_BONE_FIELDS) {
            const base = a.base(field);
            tally('dial.base', `${where} ${field}`, base, b.base(field));
            const step = field === 'scaleX' || field === 'scaleY' ? 0.25 : 1;
            for (const u of [base, base + step, base - 2.5, base + 37.125, base * -1.5 + 0.3]) probe(field, u);
            poses('dial', `${where} ${field}`, a.pose(), b.pose(), meshes);
          }
        } else {
          const d = c.duration;
          for (const t of [-0.5, 0, 0.3, d / 2, d, d + 1]) probe(null, t);
          poses('dial', `${where} time`, a.pose(), b.pose(), meshes);
        }
      }
    }
    return { hooks, refused: null };
  } catch (err) {
    if (!(err instanceof CoreInputError)) throw err;
    return { hooks, refused: err.message };
  }
}

/** The census's lines: one per hook with calls, and the verdict. */
export function hookLines(rows: ReadonlyArray<{ name: string; census: HookCensus | null }>): { lines: string[]; exact: boolean } {
  const lines: string[] = [];
  const total = Object.fromEntries(HOOKS.map((h) => [h, { exact: 0, calls: 0, first: null }])) as Record<Hook, HookTally>;
  let refused = 0;
  for (const r of rows) {
    if (r.census === null) continue;
    if (r.census.refused !== null) {
      refused++;
      lines.push(`  REFUSED  ${r.name}: ${r.census.refused}`);
    }
    for (const h of HOOKS) {
      const t = r.census.hooks[h];
      total[h].exact += t.exact;
      total[h].calls += t.calls;
      if (t.first !== null) {
        total[h].first ??= `${r.name}: ${t.first}`;
        lines.push(`  OFF  ${r.name}  ${h}: ${t.exact} exact of ${t.calls} — first ${t.first}`);
      }
    }
  }
  for (const h of HOOKS) lines.push(`  HOOK  ${h}: ${total[h].exact} exact of ${total[h].calls}`);
  const exact = refused === 0 && HOOKS.every((h) => total[h].exact === total[h].calls);
  const counted = rows.filter((r) => r.census !== null).length;
  lines.push(`HOOKS (tolerance 0) ${exact ? 'EXACT' : 'OFF'} — ${counted} row(s) built, ${refused} refused by the core; ${HOOKS.map((h) => `${h} ${total[h].exact}/${total[h].calls}`).join(', ')}`);
  return { lines, exact };
}
