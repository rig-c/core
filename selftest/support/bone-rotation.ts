/** IG21's edit: state a rotation on a bone that had none. */
function writeBoneRotation(skeletonText: string, boneName: string, rotation: number): string {
  const parsed = JSON.parse(skeletonText) as Record<string, unknown>;
  const bones = Array.isArray(parsed.bones) ? (parsed.bones as Array<Record<string, unknown>>) : [];
  for (const bone of bones) {
    if (bone.name !== boneName) continue;
    bone.rotation = rotation;
    return JSON.stringify(parsed);
  }
  throw new Error(`internal: no bone named ${boneName}`);
}

export { writeBoneRotation };
