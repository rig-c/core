import type { ArtFitBounds, AttachmentRef, SourceFrame } from '../contract.ts';

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

export const pair = (p: readonly [number, number]): Json => [p[0], p[1]];

export const attachmentJson = (a: AttachmentRef): Json => ({ skin: a.skin, slot: a.slot, attachment: a.attachment });

export const fitJson = (f: ArtFitBounds | null): Json => (f === null ? null : { minCoverage: f.minCoverage, maxOvershoot: f.maxOvershoot, maxUndercut: f.maxUndercut });

export const frameJson = (f: SourceFrame): Json => ({ space: f.space, width: f.width, height: f.height, pageScale: f.pageScale, conversion: f.conversion });
