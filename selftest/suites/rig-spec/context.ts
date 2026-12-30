import type { Options } from '../../support/legacy-fixtures.ts';
import type { CompileResult } from '../../../src/types.ts';

/** The pristine build and the single working copy used by the refusal controls. */
export interface RigContext {
  sourceText: string;
  rigPath: string;
  opts: Options;
  pristine: CompileResult;
  dir: string;
}
