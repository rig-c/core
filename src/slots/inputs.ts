import type { RGBA } from '../../tools/plate.ts';
import { CheckError } from '../check/error.ts';
import type { Footprint } from '../render_shared.ts';
import type { Component, ComponentField } from './types.ts';

// A NaN in one RGB channel makes every background-distance comparison false.
// Use the same channel domain as the frame renderer, including fractional values.
export function checkBackground(where: string, background: RGBA): void {
  if (!Array.isArray(background) || background.length !== 4) {
    throw new CheckError(`${where} background is ${String(background)}, expected four RGBA channels`);
  }
  for (let i = 0; i < 4; i++) {
    const channel = background[i];
    if (!Number.isFinite(channel) || channel < 0 || channel > 255) {
      throw new CheckError(`${where} background[${i}] is ${channel}, expected a finite channel in 0..255`);
    }
  }
}

function checkGeometry(where: string, shape: Footprint | Component, candidate: boolean): void {
  if (shape === null || typeof shape !== 'object') {
    throw new CheckError(`${where} is ${String(shape)}, expected a pixel count, centroid and bounds`);
  }
  // A slot can accumulate fractional coverage from several pieces. Only the
  // reference labeller counts whole pixels, and only a candidate can be empty.
  const { pixels } = shape;
  if (candidate && pixels === 0) return;
  if (!Number.isFinite(pixels) || pixels <= 0 || (!candidate && !Number.isSafeInteger(pixels))) {
    const required = candidate ? 'a finite non-negative weight' : 'a positive integer';
    throw new CheckError(`${where}.pixels is ${pixels}, expected ${required}`);
  }
  for (const key of ['cx', 'cy', 'minX', 'minY', 'maxX', 'maxY'] as const) {
    if (!Number.isFinite(shape[key])) {
      throw new CheckError(`${where}.${key} is ${shape[key]}, expected a finite coordinate`);
    }
  }
  const width = shape.maxX - shape.minX;
  const height = shape.maxY - shape.minY;
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw new CheckError(`${where} bounds span ${width} by ${height}, expected finite positive spans for drawn pixels`);
  }
}

export function checkInputs(footprints: Map<string, Footprint>, field: ComponentField): void {
  const { width, height, labels, components } = field;
  const size = width * height;
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 0 || height < 0 || !Number.isSafeInteger(size)) {
    throw new CheckError(
      `reference field is ${width} by ${height}, expected non-negative safe integer dimensions and pixel count`,
    );
  }
  if (labels?.length !== size) {
    throw new CheckError(`reference field ${width} by ${height} has ${labels?.length} labels, expected ${size}`);
  }
  if (!Array.isArray(components)) {
    throw new CheckError(`reference components is ${String(components)}, expected an array`);
  }
  // Array iteration helpers skip holes, which would silently remove rivals.
  for (let i = 0; i < components.length; i++) {
    checkGeometry(`reference component[${i}]`, components[i], false);
  }
  for (const [slot, foot] of footprints) checkGeometry(`slot ${JSON.stringify(slot)} footprint`, foot, true);
}

// Validate the labels the occupancy pass actually reads, without another frame scan.
export function labelAt(field: ComponentField, x: number, y: number): number {
  const label = field.labels[y * field.width + x];
  if (!Number.isInteger(label) || label < -1 || label >= field.components.length) {
    throw new CheckError(
      `reference label at (${x}, ${y}) is ${label}, expected -1 or an index into ${field.components.length} component(s)`,
    );
  }
  return label;
}
