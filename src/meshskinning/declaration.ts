/** The facade supplies the mesh error constructor's throwing path without linking the mesh barrel here. */
export type Refuse = (code: string, message: string) => never;

export function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/** A value as a message names it: JSON, except a non-finite number, which JSON would print as null. */
export function shown(value: unknown): string {
  return typeof value === 'number' ? String(value) : JSON.stringify(value);
}

export function isPoint(value: unknown): value is [number, number] {
  return Array.isArray(value) && value.length === 2 && isFiniteNumber(value[0]) && isFiniteNumber(value[1]);
}

/** Required declaration fields are stated on the record itself. */
function stated(record: Record<string, unknown>, key: string): unknown {
  return Object.hasOwn(record, key) ? record[key] : undefined;
}

function checkDeform(refuse: Refuse, who: string, deform: unknown): void {
  if (!Array.isArray(deform)) refuse('REDUCE_INPUT_MISSING', `${who}: skinning.deform is ${shown(deform)}; required the deform timelines keyed on the attachment or its linked meshes (empty when none)`);
  for (const [i, timeline] of deform.entries()) {
    const at = `skinning.deform[${i}]`;
    if (!isObject(timeline)) refuse('REDUCE_INPUT_MISSING', `${who}: ${at} is not { animation, attachment, keys: [{ time, kind }] }; required a DeformTimelineInput`);
    const animation = stated(timeline, 'animation');
    const keys = stated(timeline, 'keys');
    if (typeof animation !== 'string' || animation === '' || !Array.isArray(keys)) {
      refuse('REDUCE_INPUT_MISSING', `${who}: ${at} is not { animation, attachment, keys: [{ time, kind }] }; required a DeformTimelineInput with a non-empty animation name and a key list`);
    }
    const ref = stated(timeline, 'attachment');
    if (!isObject(ref)) {
      refuse('REDUCE_INPUT_MISSING', `${who}: ${at}.attachment is ${shown(ref)}; required { skin, slot, attachment }`);
    }
    for (const key of ['skin', 'slot', 'attachment'] as const) {
      const name = stated(ref, key);
      if (key === 'skin' ? !(name === null || typeof name === 'string') : typeof name !== 'string' || name === '') {
        const required = key === 'skin' ? 'a skin name or null' : 'a non-empty name';
        refuse('REDUCE_INPUT_MISSING', `${who}: ${at}.attachment.${key} is ${shown(name)}; required ${required}`);
      }
    }
    for (const [j, key] of keys.entries()) {
      if (!isObject(key) || typeof stated(key, 'kind') !== 'string' || !isFiniteNumber(stated(key, 'time'))) {
        refuse('REDUCE_INPUT_MISSING', `${who}: ${at}.keys[${j}] is ${shown(key)}; required a key with a finite time and a kind`);
      }
    }
  }
}

export function checkDeclaration(refuse: Refuse, who: string, skinning: unknown): void {
  if (skinning === undefined || skinning === null) return;
  const shape = '{ source: { id, mesh }, envelope: { reference, bones }, maxResidual, deform }';
  if (!isObject(skinning)) refuse('REDUCE_INPUT_MISSING', `${who}: skinning is ${shown(skinning)}; required ${shape}, null, or the field left out`);
  const source = skinning.source;
  if (!isObject(source)) refuse('REDUCE_INPUT_MISSING', `${who}: skinning.source is ${shown(source)}; required { id, mesh } — the original supplied mesh and the caller's id for it`);
  if (typeof source.id !== 'string' || source.id === '') refuse('REDUCE_INPUT_MISSING', `${who}: skinning.source.id is ${shown(source.id)}; required a non-empty string naming the source`);
  const mesh = source.mesh;
  if (!isObject(mesh) || !Array.isArray(mesh.points) || !Array.isArray(mesh.uvs) || !Array.isArray(mesh.triangles)) {
    refuse('REDUCE_INPUT_MISSING', `${who}: skinning.source.mesh is not { points, uvs, triangles, hull, weights } with three arrays; required a SourceMesh`);
  }
  // Array length includes holes. Visit them too, before the digest or a carrier can read them.
  for (const [i, p] of mesh.points.entries()) {
    if (!isPoint(p)) refuse('REDUCE_INPUT_MISSING', `${who}: skinning.source.mesh.points[${i}] is ${shown(p)}; required a pair of finite numbers`);
  }
  if (mesh.uvs.length !== 2 * mesh.points.length) {
    refuse('REDUCE_INPUT_MISSING', `${who}: skinning.source.mesh.uvs holds ${mesh.uvs.length} numbers for ${mesh.points.length} points; required one finite u, v pair per point (${2 * mesh.points.length})`);
  }
  const badUv = mesh.uvs.findIndex((u: unknown) => !isFiniteNumber(u));
  if (badUv >= 0) refuse('REDUCE_INPUT_MISSING', `${who}: skinning.source.mesh.uvs[${badUv}] is ${shown(mesh.uvs[badUv])}; required a finite coordinate`);
  const vertexCount = mesh.points.length;
  if (mesh.triangles.length % 3 !== 0 || mesh.triangles.findIndex((t: unknown) => !Number.isInteger(t) || (t as number) < 0 || (t as number) >= vertexCount) !== -1) {
    refuse('REDUCE_INPUT_MISSING', `${who}: skinning.source.mesh.triangles is not a list of vertex index triples into ${mesh.points.length} points; required that`);
  }
  if (!Number.isInteger(mesh.hull) || (mesh.hull as number) < 3 || (mesh.hull as number) > mesh.points.length) {
    refuse('REDUCE_INPUT_MISSING', `${who}: skinning.source.mesh.hull is ${shown(mesh.hull)}; required the whole number of hull vertices, 3 to ${mesh.points.length}`);
  }
  if (mesh.weights !== null) {
    if (!Array.isArray(mesh.weights) || mesh.weights.length !== mesh.points.length) {
      refuse('REDUCE_INPUT_MISSING', `${who}: skinning.source.mesh.weights is not one binding list per point (${mesh.points.length}); required that, or null for an unweighted mesh`);
    }
    for (const [i, vertex] of mesh.weights.entries()) {
      if (!Array.isArray(vertex) || vertex.findIndex((b: unknown) => !isObject(b) || typeof b.bone !== 'string' || !isFiniteNumber(b.weight) || b.weight < 0) !== -1) {
        refuse('REDUCE_INPUT_MISSING', `${who}: skinning.source.mesh.weights[${i}] is not a list of { bone, weight } with finite shares, 0 or more; required that`);
      }
    }
  }
  validateEnvelopeAndBound(refuse, who, 'skinning', stated(skinning, 'envelope'), stated(skinning, 'maxResidual'));
  checkDeform(refuse, who, stated(skinning, 'deform'));
}

/**
 * The envelope and the bound of a residual declaration, refused `REDUCE_INPUT_MISSING` naming the path under `at` —
 * `skinning` on a measurement, `targets.skinning` on a reduction (issue #1295), so the two refuse one value in the
 * same words.
 */
function validateEnvelopeAndBound(refuse: Refuse, who: string, at: string, envelope: unknown, bound: unknown): void {
  const bones = isObject(envelope) ? stated(envelope, 'bones') : undefined;
  if (!isObject(envelope) || !Array.isArray(bones)) refuse('REDUCE_INPUT_MISSING', `${who}: ${at}.envelope is ${shown(envelope)}; required { reference, bones: [{ bone, linear, pivot, translation }] }`);
  const reference = stated(envelope, 'reference');
  if (typeof reference !== 'string' || reference === '') refuse('REDUCE_INPUT_MISSING', `${who}: ${at}.envelope.reference is ${shown(reference)}; required a non-empty bone name — the slot's bone (Q4)`);
  const seen = new Set<string>();
  for (const [i, entry] of bones.entries()) {
    const entryAt = `${at}.envelope.bones[${i}]`;
    const bone = isObject(entry) ? stated(entry, 'bone') : undefined;
    if (!isObject(entry) || typeof bone !== 'string' || bone === '') refuse('REDUCE_INPUT_MISSING', `${who}: ${entryAt} is ${shown(entry)}; required { bone: a non-empty name, linear, pivot, translation }`);
    if (bone === reference) refuse('REDUCE_INPUT_MISSING', `${who}: ${entryAt}.bone is "${bone}", the envelope's reference; required every bone but the reference — the reference's own terms are 0 by definition`);
    if (seen.has(bone)) refuse('REDUCE_INPUT_MISSING', `${who}: ${entryAt}.bone "${bone}" is declared twice; required one entry per bone`);
    seen.add(bone);
    const linear = stated(entry, 'linear');
    const pivot = stated(entry, 'pivot');
    const translation = stated(entry, 'translation');
    if (!isFiniteNumber(linear) || linear < 0) refuse('REDUCE_INPUT_MISSING', `${who}: ${entryAt}.linear is ${shown(linear)}; required a finite number, 0 or more (εk ≥ ‖Ak − A0‖, dimensionless)`);
    if (!isPoint(pivot)) refuse('REDUCE_INPUT_MISSING', `${who}: ${entryAt}.pivot is ${shown(pivot)}; required a pair of finite drawing px`);
    if (!isFiniteNumber(translation) || translation < 0) refuse('REDUCE_INPUT_MISSING', `${who}: ${entryAt}.translation is ${shown(translation)}; required a finite number of drawing px, 0 or more`);
  }
  if (bound === undefined) refuse('REDUCE_INPUT_MISSING', `${who}: ${at}.maxResidual is missing; required a finite number of drawing px, 0 or more, or null (declared absent: measured, reported undeclared) — no field has a default`);
  if (bound !== null && (!isFiniteNumber(bound) || bound < 0)) refuse('REDUCE_INPUT_MISSING', `${who}: ${at}.maxResidual is ${shown(bound)}; required a finite number of drawing px, 0 or more, or null`);
}

export function checkTarget(refuse: Refuse, who: string, value: unknown): void {
  if (value === undefined || value === null) return;
  if (!isObject(value)) {
    refuse('REDUCE_INPUT_MISSING', `${who}: targets.skinning is ${shown(value)}; required { envelope: { reference, bones }, maxResidual }, null, or the field left out — the source it is measured against is the reduction's own source`);
  }
  validateEnvelopeAndBound(refuse, who, 'targets.skinning', stated(value, 'envelope'), stated(value, 'maxResidual'));
}
