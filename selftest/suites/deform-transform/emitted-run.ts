import type { CompileResult } from '../../../src/types.ts';

/**
 * The emitted deform run of one key, read off the compiled skeleton.
 *
 * Read from the artifact rather than from the report `explain` prints, because
 * "the report agrees with the file" is exactly the claim under test.
 */
export function emittedDeformRun(result: CompileResult, animation: string, slot: string, key: number): number[] {
  const attachments = (result.skeleton.animations[animation] as { attachments?: Record<string, Record<string, Record<string, { deform: Array<{ vertices?: number[] }> }>>> })
    .attachments!;
  return attachments.default[slot][slot].deform[key].vertices ?? [];
}
