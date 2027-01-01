// Reuse the reader's types without introducing a runtime import or a back edge to validate.ts.
import type { skeletonDataFromText } from '../deformmeasure.ts';
import type { posedNumbersOf } from '../render.ts';

export type LoadedData = ReturnType<typeof skeletonDataFromText>;
export type Skeleton = Parameters<typeof posedNumbersOf>[0];
export type Timeline = LoadedData['animations'][number]['timelines'][number];
export type SlotPose = Skeleton['slots'][number]['appliedPose'];
