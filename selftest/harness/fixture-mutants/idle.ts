import { type Artifacts, editJson } from '../../support/artifact-edits.ts';

/**
 * What A15 should report a declared idle as costing, read off the skeleton TEXT
 * rather than the loaded data A15 reads (issue #855): which of `keyed` drive a
 * mesh, how many mesh attachments they drive, and how many vertices those hold.
 *
 * A mesh's drivers are its slot's bone and every bone its weights name; its
 * vertex count is `uvs.length / 2`, which the file states whatever the vertex
 * encoding. The weight walk is the file's own: when `vertices` is longer than
 * `uvs` each vertex is `count` followed by `count` runs of (bone, x, y, weight).
 */
function idleMeshCost(skeletonText: string, keyed: string[]): { bones: string[]; meshes: number; vertices: number } {
  const j = JSON.parse(skeletonText) as {
    bones: Array<{ name: string }>;
    slots: Array<{ name: string; bone: string }>;
    skins: Array<{ attachments?: Record<string, Record<string, { type?: string; uvs?: number[]; vertices?: number[] }>> }>;
  };
  const slotBone = new Map(j.slots.map((slot) => [slot.name, slot.bone]));
  const want = new Set(keyed);
  const driving = new Set<string>();
  let meshes = 0;
  let vertices = 0;
  for (const skin of j.skins) {
    for (const [slot, table] of Object.entries(skin.attachments ?? {})) {
      for (const att of Object.values(table)) {
        if (att.type !== 'mesh' || !att.uvs || !att.vertices) continue;
        const drivers = new Set<string>([slotBone.get(slot) ?? '']);
        if (att.vertices.length > att.uvs.length) {
          for (let i = 0; i < att.vertices.length; ) {
            const count = att.vertices[i++];
            for (let n = 0; n < count; n++, i += 4) drivers.add(j.bones[att.vertices[i]].name);
          }
        }
        const hit = [...drivers].filter((name) => want.has(name));
        if (hit.length === 0) continue;
        for (const name of hit) driving.add(name);
        meshes++;
        vertices += att.uvs.length / 2;
      }
    }
  }
  return { bones: keyed.filter((name) => driving.has(name)), meshes, vertices };
}

/** The why every A15 declaration row below declares. */
const IDLE_DRIVES_WHY = 'a painting rig: the idle sways every layer on purpose';

/** The overlay probe's idle keying its iris mesh's slot bone AND its control bone — two bones that drive a mesh. */
/** The `bones` group `keyIrisInIdle` gives `idle` — one value, so M91's twin keys what its break keys (issue #1025, cut 4c-1). */
const IRIS_IDLE_BONES: Record<string, Record<string, unknown[]>> = {
  iris: { rotate: [{ time: 0, value: 0 }, { time: 1, value: 4 }] },
  iris_aperture: { scale: [{ time: 0, x: 1, y: 1 }] },
};
const keyIrisInIdle = (a: Artifacts): Artifacts => ({
  ...a,
  skeletonText: editJson(a.skeletonText, (j) => {
    const idle = (j.animations as Record<string, Record<string, unknown>>).idle;
    idle.bones = structuredClone(IRIS_IDLE_BONES);
  }),
});

export { idleMeshCost, IDLE_DRIVES_WHY, IRIS_IDLE_BONES, keyIrisInIdle };
