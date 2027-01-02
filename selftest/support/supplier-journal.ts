import { modelDocument } from '../../src/model.ts';
import { type CompileResult } from '../../src/types.ts';
import {
  validate as validateOverSpine,
  type ValidateInput,
  type ValidateReport,
} from '../../src/validate.ts';
import {
  UNNAMED_CASE,
  MOVED_CODES,
  linesOfCode,
  declarationReaders,
  modelInputOf,
  FACT_FAULT,
  type SingleTwin,
  type ModelTwin,
  type TwinOutcome,
  type SupplierMark,
  type SupplierDelta,
} from './supplier-journal/model-compare.ts';
import { familyBuildKey, buildPlaceOf } from './supplier-journal/build-place.ts';
import { SupplierCheck } from './supplier-journal/check.ts';

/** The run's supplier check. `validate` below feeds it; `main` attributes its findings to case lines; `runVerdictSuppliersSuite` reads it. */
let SUPPLIERS: SupplierCheck;

function initializeSupplierJournal(): void {
  SUPPLIERS = new SupplierCheck();
}

/**
 * The model document a call with a compile behind it is handed (issue #1025):
 * `modelDocument` over the compile's model and skeleton and the atlas the build
 * wrote (the compile's, or the pack's). A document the writer refuses is
 * counted and named by `VF02` rather than thrown, so threading the model can
 * move no case's verdict; `validate()` reads `modelText` only beside `reEmit`.
 */
function threadedModel(result: Pick<CompileResult, 'model' | 'skeletonText'>, atlasText: string): string | undefined {
  try {
    return modelDocument(result.model, result.skeletonText, atlasText);
  } catch (err) {
    SUPPLIERS.unwritable.push((err as Error).message);
    return undefined;
  }
}


/**
 * `validate()`, with the supplier check beside every call (the section
 * header). The report is the runtime's and is returned untouched: nothing a
 * case reads moves.
 */
function validate(input: ValidateInput, twin?: ModelTwin): ValidateReport {
  const report = validateOverSpine(input);
  SUPPLIERS.observe(input, report, twin);
  return report;
}

export {
  UNNAMED_CASE,
  MOVED_CODES,
  linesOfCode,
  declarationReaders,
  modelInputOf,
  familyBuildKey,
  buildPlaceOf,
  SupplierCheck,
  FACT_FAULT,
  SUPPLIERS,
  threadedModel,
  validate,
  initializeSupplierJournal,
};
export type { SingleTwin, ModelTwin, TwinOutcome, SupplierMark, SupplierDelta };
