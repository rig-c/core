/** Shared key, type, enum and numeric checks for the rig, motion and manifest readers. */
export { dottedPath, nameDistance, nearMisses, refuseUnknownKeys } from './keys/names.ts';
export { FLOAT32_MAX, refuseNumbersTheFileCannotCarry } from './keys/numbers.ts';
export {
  SPEC_VALUE_TYPES,
  type ShapeVisit,
  type SpecEnumRule,
  type SpecEnumTable,
  type SpecTypeRow,
  type SpecValueType,
} from './keys/spec-types.ts';
export { CHECKED_SPEC_VALUE_TYPES, refuseValuesOfTheWrongType } from './keys/value-types.ts';
export { refuseValuesOutsideTheirSet } from './keys/enums.ts';
