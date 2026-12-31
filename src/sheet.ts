/** Public surface for render --sheet. Every build verifies the pack before returning it. */
export {
  SHEET_FORMATS, DEFAULT_SHEET_FORMAT, SHEET_PAGE_STEM, SHEET_MANIFEST_FILE, SHEET_MANIFEST_SPEC,
  SHEET_PAGE_SIZE, SHEET_PADDING, SheetUsageError, SheetInvariantError,
  type SheetFormat, type SheetJsonFrameEntry, type SheetJsonHashDocument, type SheetManifestPage,
  type SheetManifestFrame, type SheetManifestSource, type SheetManifest, type SheetPackedPage,
  type SheetSetPack, type BuildSheetSetOptions,
} from './sheet/contract.ts';
export { sheetSourceOf, sheetRigNameOf, sheetNamespaceOf, sheetFrameKey } from './sheet/identity.ts';
export { trimTransparentFrame, sheetPivotOf, reconstructSheetFrame, type TrimmedFrame } from './sheet/pixels.ts';
export { sheetPackFaults, verifySheetPack } from './sheet/verify.ts';
export { buildSheetSet, sheetSidecarRecord } from './sheet/build.ts';
