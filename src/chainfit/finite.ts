import { ChainFitError, type ChainFitPlacement } from './contract.ts';

// JSON.parse accepts exponents such as 1e999. Only an omitted field can take a setup default.
export function requireFiniteFields<T extends object>(where: string, source: T, fields: readonly (keyof T)[]): void {
  for (const field of fields) {
    const value = source[field];
    if (value !== undefined && !Number.isFinite(value)) {
      throw new ChainFitError(`${where}.${String(field)} is ${String(value)}; expected a finite number`);
    }
  }
}

export function requireFinitePlacement(where: string, placement: ChainFitPlacement): void {
  for (const [field, value] of Object.entries(placement)) {
    if (typeof value === 'number' && !Number.isFinite(value)) {
      throw new ChainFitError(`${where}.${field} is ${value}; expected a finite number`);
    }
  }
  requireFiniteFields(`${where}.bbox`, placement.bbox, ['x', 'y', 'width', 'height']);
}
