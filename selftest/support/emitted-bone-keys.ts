import type { CompileResult } from '../../src/types.ts';

/** The emitted value of one bone timeline's key, off the compiled skeleton. */
function emittedBoneKeys(result: CompileResult, animation: string, bone: string, timeline: string): Array<Record<string, unknown>> {
  const bones = (result.skeleton.animations[animation] as { bones?: Record<string, Record<string, Array<Record<string, unknown>>>> }).bones;
  return bones?.[bone]?.[timeline] ?? [];
}

export { emittedBoneKeys };
