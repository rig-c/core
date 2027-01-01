export const RIG_STAGES = ['timeline', 'world', 'constraints', 'geometry', 'readout', 'frame'] as const;
export type RigStage = (typeof RIG_STAGES)[number];

export const SPINE_STAGES = ['timeline', 'world', 'geometry'] as const;
export type SpineStage = (typeof SPINE_STAGES)[number];

export const MAPPED_GROUPS = ['timeline', 'world+constraints', 'geometry+readout+frame', 'total'] as const;
export type MappedGroup = (typeof MAPPED_GROUPS)[number];

export type InterleaveMode = 'frame' | 'batch';
export type BenchCard = 'vs-spine' | 'core#1580' | 'play#199' | 'self';
export type SkeletonName = 'spineboy' | 'raptor';

export const DT = 1 / 60;
