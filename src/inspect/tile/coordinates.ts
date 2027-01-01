import type { Plate, RGBA } from '../../../tools/plate.ts';
import type { Viewport } from '../../render_shared.ts';
import type { InspectPlant, InspectRequest, LegendBone, LegendPoint, LegendTile, PixelBox } from '../contract.ts';

export interface TilePlace {
  x0: number;
  y0: number;
  viewport: Viewport;
  sheet: boolean;
  compare: boolean;
  weightsBone: string | undefined;
  /** The picture's first tile — the one whose notes are printed, so a sheet says a thing once. */
  first: boolean;
}

export interface TileDrawing {
  tile: Plate;
  legendTile: LegendTile;
  request: InspectRequest;
  plant: InspectPlant;
  place: TilePlace;
  toPixel(wx: number, wy: number): [number, number];
  project(wx: number, wy: number, subject: string): [number, number];
  point(wx: number, wy: number, subject: string): LegendPoint;
  toPicture(box: PixelBox): PixelBox;
  tx(px: number): number;
  ty(py: number): number;
  at(p: [number, number]): [number, number];
  drawLine(from: [number, number], to: [number, number], rgba: RGBA, subject: string): void;
}

export interface DrawnBone {
  bone: LegendBone;
  o: [number, number];
  t: [number, number];
}
