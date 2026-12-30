import { NAME } from './package.ts';
import { withinTolerance } from './probe-numbers.ts';

/**
 * The step the comparison from the install is recorded under, and the name its
 * fault carries — the contract's `MQ45` (docs/MESH_REDUCTION.md, *Stage A
 * controls*): `rig-c/meshcompare` imports and compares from an install
 * with no spine-core in it.
 */
export const MESHCOMPARE_STEP = 'meshcompare';
export const MESHCOMPARE_CASE = 'SMOKE_MESHCOMPARE_COMPARES_FROM_AN_INSTALL_WITH_NO_SPINE_CORE';

/**
 * How far the planted candidate moves one vertex, in the attachment's own
 * units. A planted value, not a measurement: the fixture's bone chain carries
 * no scale, so a rigid pose keeps every length, and the vertex's own UV — a
 * hull sample — reads exactly this at every frame.
 */
export const MESHCOMPARE_MOVED = 2;

/**
 * `MQ45` (issue #1230), run from the install with the runtime taken away. It
 * imports `rig-c/meshcompare` — the entry P2 says needs nothing beside the
 * package — and compares the flag mesh of the build this smoke just wrote:
 *
 * - the reference against ITSELF under another id, which has to read 0 at
 *   every frame (MQ00's motion half, from the install) and be `accepted` —
 *   the flag mesh is `contour`-generated, and until issue #1236 no comparison
 *   over such a build could be, because the generator wound its triangles
 *   clockwise in Spine world;
 * - the reference against the same document with one hull vertex moved
 *   `MESHCOMPARE_MOVED` units — the same rig with its mesh changed, which is
 *   inside the comparison's allowlist — which has to read that distance at
 *   that vertex's UV at every frame;
 * - two candidates under one id, which has to be refused as an instance of the
 *   `MeshReductionError` that `rig-c/mesh` exports, so a dependant catching
 *   the refusal by its class across the package boundary catches it.
 *
 * The report has to say `operation: 'compare'` and `poser: { kind: 'core' }`
 * at the installed version. Every expected figure is the fixture's or the
 * plant's — the art samples are the plate's opaque pixels counted here, the
 * hull is the document's — never a reading of this package. The two
 * comparisons are timed here, outside the report (which never carries a time).
 */
export const MESHCOMPARE_PROBE_SOURCE = `import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const withinTolerance = ${withinTolerance.toString()};
const HERE = fileURLToPath(new URL('.', import.meta.url));
const plan = JSON.parse(readFileSync(join(HERE, 'meshcompare_probe.json'), 'utf8'));
const bad = [];
const said = (what) => bad.push(what);
const why = (e) => (e && e.message ? e.message : String(e));
const load = async (spec) => {
  try {
    return await import(spec);
  } catch (e) {
    said(spec + ': import threw ' + why(e));
    return null;
  }
};
if (existsSync(join(HERE, 'node_modules', ...plan.runtime.split('/')))) said(plan.runtime + ' is installed in this directory, and this comparison is the one an install without it runs');
const mc = await load('${NAME}/meshcompare');
const mesh = await load('${NAME}/mesh');
const plate = await load('${NAME}/plate');
const pkg = await load('${NAME}/package.json');
const version = pkg && pkg.default ? pkg.default.version : undefined;
let summary = null;
if (mc !== null && plate !== null && typeof mc.compareMeshesInMotion === 'function') {
  const model = readFileSync(join(HERE, plan.model), 'utf8');
  const doc = JSON.parse(model);
  const skin = (doc.skins || []).find((k) => k.name === 'default');
  const att = skin && skin.attachments && skin.attachments[plan.slot] ? skin.attachments[plan.slot][plan.attachment] : undefined;
  const png = plate.decodePng(readFileSync(join(HERE, plan.plate)));
  const alpha = new Uint8Array(png.width * png.height);
  let art = 0;
  for (let i = 0; i < alpha.length; i++) {
    alpha[i] = png.data[i * 4 + 3];
    if (alpha[i] >= 1) art += 1;
  }
  // Vertex 0 is moved in the frame that carries it: its own x in the attachment's space when the mesh is unweighted,
  // its one binding's x when it is bound to a single bone — either way one rigid frame, so the distance it moves is
  // the distance it reads. A vertex shared between bones would move by a weighted sum of rotations, and is refused.
  const v = att && att.vertices;
  const single = v && v.weighted === true && Array.isArray(v.bindings) && v.bindings[0] && v.bindings[0].length === 1 && v.bindings[0][0].weight === 1;
  if (att === undefined || !v || (v.weighted !== false && !single) || typeof att.hull !== 'number' || att.hull < 1) {
    said('the build has no mesh at ' + plan.slot + '/' + plan.attachment + ' whose hull vertex 0 is carried by one rigid frame, and the planted candidate moves that vertex');
  } else {
    const moved = JSON.parse(model);
    const mv = moved.skins.find((k) => k.name === 'default').attachments[plan.slot][plan.attachment].vertices;
    if (mv.weighted) mv.bindings[0][0].x += plan.moved;
    else mv.xy[0] += plan.moved;
    const movedText = JSON.stringify(moved, null, 2) + '\\n';
    const fit = { minCoverage: 0, maxOvershoot: png.width, maxUndercut: png.width };
    const input = (candidates, bound) => ({
      reference: { id: 'reference', model },
      candidates,
      attachments: [
        {
          attachment: { skin: null, slot: plan.slot, attachment: plan.attachment },
          art: { mask: { width: png.width, height: png.height, alpha }, threshold: 1, frame: { space: 'part-local-drawing-px-y-down', width: png.width, height: png.height, pageScale: 1, conversion: 'texels = px * pageScale' } },
          finalThreshold: 1,
          minArtSamples: 1,
          regions: [],
        },
      ],
      referenceArtFit: fit,
      candidateArtFit: fit,
      schedule: { frames: ['setup', { animation: plan.animation, fps: plan.fps }], phases: ['grid', 'irr'], physics: { mode: 'none' }, selection: [] },
      bounds: { maxLocalDeformation: bound },
      motionRequired: true,
      perFrame: true,
    });
    const timed = (candidates, bound) => {
      const t0 = performance.now();
      try {
        const report = mc.compareMeshesInMotion(input(candidates, bound));
        return { report, ms: performance.now() - t0 };
      } catch (e) {
        said('compareMeshesInMotion with candidate(s) ' + candidates.map((c) => c.id).join(', ') + ' threw ' + why(e));
        return null;
      }
    };
    const local = (c) => (c && c.motion ? c.motion.rows.find((r) => r.code === 'MQ_LOCAL_DEFORMATION' && r.object.region === null) : undefined);
    const perFrame = (c) => (c && c.perFrame ? c.perFrame.filter((p) => p.code === 'MQ_LOCAL_DEFORMATION') : []);
    const self = timed([{ id: 'itself', model }], 0);
    const plant = timed([{ id: 'moved', model: movedText }], plan.moved);
    if (typeof mc.prepareMotionReference !== 'function' || typeof mc.comparePreparedMotion !== 'function') {
      said('the installed meshcompare entry has no prepared-reference pair');
    } else if (self !== null && plant !== null) {
      const bound = input([], 0);
      const { candidates: _unused, ...reference } = bound;
      try {
        const handle = mc.prepareMotionReference(reference);
        const preparedSelf = mc.comparePreparedMotion(handle, input([{ id: 'itself', model }], 0));
        if (JSON.stringify(preparedSelf) !== JSON.stringify(self.report)) said('the installed prepared self report differs from the one-shot report');
      } catch (e) { said('the installed prepared comparison threw ' + why(e)); }
    }
    if (self !== null) {
      const r = self.report;
      if (r.operation !== 'compare') said('the report has operation ' + JSON.stringify(r.operation) + ', and "compare" was required');
      if (!r.poser || r.poser.kind !== 'core' || r.poser.rigcVersion !== version) said('the report names the poser ' + JSON.stringify(r.poser) + ', and kind "core" at the installed version ' + JSON.stringify(version) + ' was required');
      const c = r.candidates[0];
      const frames = c.motion ? c.motion.schedule.walked.length : 0;
      const values = perFrame(c);
      const row = local(c);
      if (frames === 0 || values.length !== frames || values.some((p) => p.value !== 0)) said('the reference against itself reads ' + JSON.stringify(values.map((p) => p.value)) + ' over ' + frames + ' frame(s), and 0 at every frame was required');
      if (!row || !row.sampling || row.sampling.count !== art + att.hull || !row.art || row.art.samples !== art) said('the local-deformation row samples ' + JSON.stringify(row && row.sampling) + ' with ' + JSON.stringify(row && row.art && row.art.samples) + ' art sample(s); the plate has ' + art + ' opaque pixel(s) and the mesh ' + att.hull + ' hull UV(s), and that domain was required');
      // #1236: the flag mesh is contour-generated, and a comparison over such a build was never accepted — the generator
      // emitted clockwise in Spine world and MQ_ORIENTATION read every triangle as flipped. Against itself it is accepted.
      const orientation = c.geometry ? c.geometry.rows.find((g) => g.code === 'MQ_ORIENTATION') : undefined;
      if (c.accepted !== true) said('the reference against itself is not accepted (geometry ' + (c.geometry ? c.geometry.verdict : 'absent') + ', motion ' + (c.motion ? c.motion.verdict : 'absent') + ', MQ_ORIENTATION ' + JSON.stringify(orientation && { state: orientation.state, value: orientation.value, at: orientation.worst && orientation.worst.at }) + '), and accepted === true was required');
      summary = { frames, samples: art + att.hull, selfMs: self.ms, accepted: c.accepted };
    }
    if (plant !== null) {
      const c = plant.report.candidates[0];
      const values = perFrame(c);
      const row = local(c);
      const off = values.filter((p) => !withinTolerance(p.value, plan.moved, 1e-6));
      if (values.length === 0 || off.length > 0) said('hull vertex 0 moved ' + plan.moved + ' unit(s) reads ' + off.map((p) => p.value + ' at ' + p.frame).join(', ') + ', and ' + plan.moved + ' at every frame was required (no bone of the fixture is scaled)');
      if (!row || !withinTolerance(row.value, plan.moved, 1e-6) || row.worst === null || row.worst.at.vertex !== 0 || row.state !== 'pass') said('the moved candidate has the row ' + JSON.stringify(row && { state: row.state, value: row.value, at: row.worst && row.worst.at }) + ', and its worst at vertex 0, at its bound, was required');
      if (summary !== null) summary.moved = { value: row ? row.value : null, ms: plant.ms };
    }
    let refusal = null;
    try {
      mc.compareMeshesInMotion(input([{ id: 'twin', model }, { id: 'twin', model }], 0));
    } catch (e) {
      refusal = e;
    }
    if (refusal === null) said('two candidates with the id "twin" were compared, and a refusal naming both was required');
    else if (mesh === null || typeof mesh.MeshReductionError !== 'function' || !(refusal instanceof mesh.MeshReductionError)) said('the duplicate-id refusal (' + why(refusal) + ') is not an instance of the MeshReductionError ${NAME}/mesh exports, so a dependant catching it by its class misses it');
    else if (refusal.code !== 'COMPARE_INPUT_MISSING' || !why(refusal).includes('candidates[0]') || !why(refusal).includes('candidates[1]')) said('the duplicate-id refusal is ' + refusal.code + ' (' + why(refusal) + '), and COMPARE_INPUT_MISSING naming candidates[0] and candidates[1] was required');
  }
} else if (mc !== null) {
  said('${NAME}/meshcompare exports no compareMeshesInMotion function');
}
for (const line of bad) console.log('MESHCOMPARE_BAD ' + line);
if (bad.length === 0 && summary !== null && summary.moved !== undefined) {
  console.log('MESHCOMPARE_COUNTS ' + summary.frames + ' frames x ' + summary.samples + ' samples through the core poser at ' + version + '; itself 0 at every frame and accepted ' + summary.accepted + ', hull vertex 0 moved ' + plan.moved + ' reads ' + summary.moved.value + ' at every frame; a duplicate id refused as the MeshReductionError of ${NAME}/mesh; one comparison of one candidate took ' + summary.selfMs.toFixed(1) + ' ms (itself) and ' + summary.moved.ms.toFixed(1) + ' ms (moved) of wall time, both builds posed and both art fits measured');
}
process.exit(bad.length === 0 && summary !== null ? 0 : 1);
`;
