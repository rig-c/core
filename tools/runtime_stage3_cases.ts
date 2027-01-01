/** Runtime poser controls from stage three through clipping, against the unchanged oracle. */
import { runtimeStage9Cases } from './runtime_stage9_cases.ts';
import { additiveTransformCases } from './runtime_stage3_cases/additive-transform.ts';
import { localTransformCases } from './runtime_stage3_cases/local-transform.ts';
import { noScaleWorldCases } from './runtime_stage3_cases/no-scale-world.ts';
import { pathCases } from './runtime_stage3_cases/path.ts';
import { physicsSliderCases } from './runtime_stage3_cases/physics-slider.ts';
import type { Say } from './runtime_stage3_cases/shared.ts';
import { slotTimelineCases } from './runtime_stage3_cases/slot-timelines.ts';

export { additiveTransformFixtures, additiveTransformProbe } from './runtime_stage3_cases/additive-transform.ts';
export { localTransformProbe } from './runtime_stage3_cases/local-transform.ts';
export { noScaleWorldProbe } from './runtime_stage3_cases/no-scale-world.ts';
export { pathProbe } from './runtime_stage3_cases/path.ts';
export { duplicateSliderCases, duplicateSliderProbe, physicsProbe } from './runtime_stage3_cases/physics-slider.ts';

export function runtimeStage3Cases(say: Say): void {
  physicsSliderCases(say);
  pathCases(say);
  slotTimelineCases(say);
  runtimeStage6Cases(say);
}

export function runtimeStage6Cases(say: Say): void {
  localTransformCases(say);
  runtimeStage7Cases(say);
}

export function runtimeStage7Cases(say: Say): void {
  noScaleWorldCases(say);
  runtimeStage8Cases(say);
}

export function runtimeStage8Cases(say: Say): void {
  additiveTransformCases(say);
  runtimeStage9Cases(say);
}

if (import.meta.main) {
  let bad = 0;
  runtimeStage3Cases((name, problems, detail) => { console.log(JSON.stringify({ name, problems, detail })); bad += problems.length; });
  process.exit(bad === 0 ? 0 : 1);
}
