import { rmSync } from 'node:fs';
import { writeModelRecordsProbe } from '../../support/model-fixtures.ts';
import { compile, CompileError } from '../../../src/compile.ts';
import { inEditorKeyOrder, withoutParserDefaults } from '../../../src/keyorder.ts';
import { type CompileResult } from '../../../src/types.ts';

/**
 * One top-level section of a skeleton, as the file carries it: `value` placed
 * under `key` in a holder, a deep copy through the two whole-object passes the
 * compiler applies, and its JSON text. The copy is what keeps the passes, which
 * run in place, off whatever the caller handed in.
 */
export function sectionAsFileText(key: 'slots' | 'skins' | 'constraints' | 'events', value: unknown): string {
  const holder: Record<string, unknown> = { [key]: structuredClone(value) };
  inEditorKeyOrder(withoutParserDefaults(holder));
  return JSON.stringify(holder[key]);
}

/** Compile the model-records probe; the refusal's message instead of a result when it is refused. */
export function compileModelRecordsProbe(anim: Record<string, unknown> = {}): { result: CompileResult | null; refusal: string } {
  const { dirs, motionPath } = writeModelRecordsProbe(anim);
  try {
    return { result: compile({ rigPath: dirs.rigPath, motionPath, outDir: dirs.outDir, imagesDir: dirs.dir }), refusal: '' };
  } catch (err) {
    return { result: null, refusal: err instanceof CompileError ? err.message : `not a CompileError: ${(err as Error).message}` };
  } finally {
    rmSync(dirs.dir, { recursive: true, force: true });
  }
}
