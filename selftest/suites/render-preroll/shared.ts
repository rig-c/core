import { isRenderRunRecord } from '../../../src/cli/run_stamp.ts';
import { type CoreRawWalk } from '../../../src/render_core.ts';
import { PROTOCOL_FPS, type Poser } from '../../../src/render.ts';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';

export type Say = (name: string, ok: boolean, detail: string, why: string) => void;
export type Subject = { label: string; out: string; core: (walk?: CoreRawWalk) => Poser; spine: () => Poser; physics: string[]; lengths: Map<string, number> };

export const names = [
  'PRE01_A_PREROLL_RENDERS_THE_SAME_FRAMES_GEOMETRY_SHEET_AND_FRAMES_JSON_THROUGH_THE_CORE_AND_SPINE_CORE',
  'PRE02_AFTER_A_PREROLL_EVERY_PHYSICS_BONE_CLOSES_WITHIN_ITS_OWN_LARGEST_STEP_AND_FROM_REST_IT_DOES_NOT',
  'PRE03_EACH_REJECTED_WALK_PLANTED_ON_THE_CORE_IS_RED_AGAINST_SPINE_CORE',
  'PRE04_WITHOUT_THE_FLAG_EVERY_WALK_HOLDS_AND_NO_FILE_RECORDS_A_PREROLL',
  'PRE05_A_PREROLL_THE_RENDER_WOULD_NOT_WALK_IS_REFUSED_BY_NAME_AND_CHECK_REFUSES_ONE_AS_A_REFERENCE',
  'PRE06_ON_A_LOOP_OF_NO_WHOLE_FRAME_COUNT_FRAME_0_IS_ANIMATION_TIME_0_AND_THE_WALK_LANDS_ON_THE_WRAP',
  'PRE07_ON_A_LOOP_SHORT_OF_OR_PAST_WHOLE_FRAMES_THE_LOOP_RECORDED_IS_LOOP_N_PLUS_1_OF_THE_PLAIN_LOOPING_WALK',
  'PRE08_AFTER_TEN_LOOPS_THE_LOOP_RECORDED_CLOSES_ITS_PHYSICS_SEAM_AND_THE_SHORT_LANDING_DOES_NOT',
  'PRE09_THE_SHORT_LANDING_STEP_RESTORED_ON_THE_CORE_IS_RED_IN_PRE07S_READING_BY_NAME',
  'PRE10_THE_OFF_GRID_LOOP_SEAM_REPORT_BINDS_THE_EMITTED_RGBA_ON_BOTH_POSERS',
  'PRE11_THE_DECLARED_LOOP_SEAM_BAR_SELECTS_THE_FIRST_WARMUP_AND_REFUSES_AN_UNMET_CAP',
  'PRE12_A_ZERO_PHYSICS_LOOP_IS_MEASURED_ONCE_AND_EXPLICIT_PREROLL_STAYS_REFUSED',
  'PRE13_AN_ORDINARY_RENDER_WRITES_ONLY_THE_ORIGIN_MAIN_INVENTORY',
  'PRE14_A_ZERO_PERIOD_ANIMATION_REPORTS_A_NAMED_SKIP_WITHOUT_A_WRAP',
];
export const ORIGIN = 'issue #1684: a looping idle rendered from rest shows its physics starting from rest at every wrap; the render reaches the walk a player\'s looping track takes, and the export\'s walk has to be the core\'s';
export const LANDING = 'issue #1687: on a loop whose duration is a float32 a hair off a whole number of frames, the step onto the wrap moved the physics clock by its own short length, a physics step was dropped, and the loop recorded started a fresh transient instead of continuing the settled cycle';
export const FPS = PROTOCOL_FPS;
export const PREROLL = 2;
export const bits = (x: unknown): string => JSON.stringify(x, (_k, v: unknown) => (typeof v === 'number' ? (Object.is(v, -0) ? '-0' : String(v)) : v));

export const files = (root: string): string[] => {
  const out: string[] = [];
  const walk = (rel: string): void => {
    for (const entry of readdirSync(join(root, rel), { withFileTypes: true })) {
      const r = rel === '' ? entry.name : `${rel}/${entry.name}`;
      if (entry.isDirectory()) walk(r);
      else if (!isRenderRunRecord(r)) out.push(r);
    }
  };
  walk('');
  return out.sort();
};

/** The bones a Spine 4.3 skeleton's physics constraints drive, in declaration order, off its JSON. */
export function physicsBonesOf(skeletonText: string): string[] {
  const json = JSON.parse(skeletonText) as { constraints?: Array<{ type?: string; bone?: string }> };
  const bones: string[] = [];
  for (const c of json.constraints ?? []) if (c.type === 'physics' && typeof c.bone === 'string' && !bones.includes(c.bone)) bones.push(c.bone);
  return bones;
}
