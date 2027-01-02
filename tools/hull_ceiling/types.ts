/**
 * Shared types and constants for `tools/hull_ceiling.ts`.
 */
import type { AlphaMask } from '../../src/mesh.ts';

export const CEILING_SPEC = 'hull-ceiling/2';

/** A refusal about an input — the command exits 2 on it. */
export class CeilingInputError extends Error {}

export type Point = [number, number];

export type Json = Record<string, unknown>;

/** One attachment that samples the atlas, with the geometry it samples it through. */
export interface Sampler {
  kind: 'region' | 'mesh' | 'linked';
  regions: string[];
  by: ResolvedBy;
  /** The hull polygon in UV space, for a mesh or a linked mesh (its source's). */
  hullUv: Point[] | null;
}

/**
 * The concave reading of a region's alpha: a polygon's area, or the refusal
 * the tracer gave. A parameter so a control can plant a tracer that is wrong.
 */
export type ContourReader = (mask: AlphaMask) => { area: number; islands: number } | { refused: string };

/** How a region name was reached: the attachment's `path`, else its `name`, else its key — the runtime's order. */
export type ResolvedBy = 'path' | 'name' | 'key';

/**
 * The atlas region an attachment samples (a sequence's frames are numbered
 * after it): `path`, else the stated `name`, else the placeholder key — the
 * parser's rule, and the one `diff`'s `attachments.refs` reads
 * (`attachmentRefTokens` in src/diff.ts). A parameter so a control can plant
 * the rejected key-only reading.
 */
export type RegionResolver = (key: string, att: Record<string, unknown>) => { region: string; by: ResolvedBy };

/** How one packed region is sampled and what it measures. */
export interface RegionMeasure {
  name: string;
  /** The page it sits on, as the atlas names it, and that page's place in the atlas (1-based). */
  page: string;
  pageIndex: number;
  degrees: number;
  kind: 'region' | 'mesh';
  /** How the attachments sampling it reached its name, each spelling once, sorted. */
  resolvedBy: ResolvedBy[];
  rect: number;
  /** The mesh hull's area clipped to the rectangle; null on a region-kind region. */
  meshHull: number | null;
  /** Why a mesh-kind region is counted as its rectangle, or null. */
  meshFallback: 'self-intersecting' | 'hulls differ' | null;
  /** The art's texels plus every transparent texel it encloses, over every island (`silhouetteOf`). */
  silhouette: number;
  /** The tracer's reading of the same alpha: its outline's area and islands, or its refusal. */
  traced: { area: number; islands: number } | { refused: string };
  convex: number;
  /** Texels with alpha > 0 in the rectangle. */
  opaque: number;
  /** The same, inside the area that is drawn: the hull for a mesh-kind region, the whole rectangle for a region-kind one. */
  opaqueDrawn: number;
}

/** One page of a build's atlas: its size and how many of its texels have alpha > 0. */
export interface PageMeasure {
  name: string;
  width: number;
  height: number;
  opaque: number;
}

export interface CeilingRow {
  name: string;
  /** Who placed the rectangles the row measures. */
  packer: string;
  /** Null when the row was measured; otherwise why not. */
  refused: string | null;
  attachments: { region: number; mesh: number; linked: number };
  regions: { region: number; mesh: number; rotated: number };
  rect: number;
  hullMeshes: number;
  hullTraced: number;
  hullConvex: number;
  opaque: number;
  opaqueDrawn: number;
  /**
   * Counts behind the fallbacks: regions counted as their rectangle, and why —
   * `traceRefused` by the tracer's reason, and `refusedRect` the Σ rectangle
   * of those region-kind regions, which the traced column counts as kept.
   */
  fallbacks: { selfIntersecting: number; hullsDiffer: number; traceRefused: Record<string, number>; refusedRect: number };
  /** Regions the tracer traced as one island, whose outline area equalled the silhouette to the texel. */
  checked: number;
  /** Regions with a rectangle and no texel of alpha > 0, by the 1-based index of their page. */
  emptyRegions: Record<string, number>;
  /** Pages with no texel of alpha > 0 anywhere, by 1-based index. */
  emptyPages: number[];
  /** Σ rectangle of every region on the pages over the pages' area, and whose pages; null when not read. */
  covered: { value: number; of: string } | null;
  /** Every region and page, for `--json`. */
  measures: RegionMeasure[];
  pages: PageMeasure[];
}

export interface MeasureOptions {
  trace?: ContourReader;
  resolve?: RegionResolver;
}

export interface BuildMeasure {
  measures: RegionMeasure[];
  pages: PageMeasure[];
  attachments: CeilingRow['attachments'];
}

/**
 * What a region-kind region counts in the two converted columns: its traced
 * contour and its convex hull, or — where that conversion cannot be made —
 * its rectangle. A parameter so a control can plant the arithmetic it replaced.
 */
export type ConversionReading = (m: RegionMeasure) => { traced: number; convex: number };
