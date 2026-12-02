import { CompileError } from '../../src/compile.ts';
import { modelDocument, type CompiledModel } from '../../src/model.ts';
import { type CompileResult } from '../../src/types.ts';
import { CoreInputError, readModel } from '../../src/core/index.ts';

/** What `readModel` refuses `text` with, or '' when it reads it. */
function coreRefusal(text: string): string {
  try {
    readModel(text);
    return '';
  } catch (err) {
    return err instanceof CoreInputError ? err.message : `not a CoreInputError: ${(err as Error).message}`;
  }
}

/**
 * A compile's three texts as `A18` compares them — the Spine pair and the
 * model document `build` writes beside it (issue #922).
 */
function gateTextsOf(result: CompileResult): { skeletonText: string; atlasText: string; modelText: string } {
  return { skeletonText: result.skeletonText, atlasText: result.atlasText, modelText: modelDocument(result.model, result.skeletonText, result.atlasText) };
}

/** What `modelDocument` refuses `model` with, or '' when it writes it. */
function modelDocumentRefusal(model: CompiledModel): string {
  try {
    // The Spine and atlas texts only feed the digest and the pages; what is refused is the model's.
    modelDocument(model, '', '');
    return '';
  } catch (err) {
    return err instanceof CompileError ? err.message : `not a CompileError: ${(err as Error).message}`;
  }
}

export { coreRefusal, gateTextsOf, modelDocumentRefusal };
