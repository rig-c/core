import { builtinModules } from 'node:module';
import { NAME } from './package.ts';
import { withinTolerance, boneRow } from './probe-numbers.ts';

/**
 * The two steps that read `rig-c/core` from the install with the runtime taken
 * away (issue #1275), and the names their faults carry.
 *
 * - `core-pose` imports the entry under Bun and poses the build's model
 *   document: `readModel`, then `poseRawSetup`.
 * - `core-browser` bundles `import { readModel, poseRawSetup } from 'rig-c/core'`
 *   for a browser with vite (library mode, one entry, no node polyfills), and
 *   then runs THE BUNDLE under Bun with `globalThis.document` undefined on the
 *   same document — and holds every bone it poses to the direct import's, bit
 *   for bit, since one bundle that drops a branch would pose differently.
 *
 * 🚨 Zero `node:` strings in the bundle is necessary and NOT sufficient, measured
 * before this was written: vite replaces a node builtin it meets in a browser
 * build with an empty module and prints a warning, so a core module importing
 * `node:fs` bundled to 0 `node:` strings and exit 0 — even with the import
 * called on `readModel`'s path. So the config this step writes carries a
 * resolver that REFUSES any builtin by name (`NODE_MODULE_REACHED`), the
 * warning is a fault too, and the string count is held beside them. The
 * `import-node-in-core` plant goes red at this step and nowhere else.
 */
export const CORE_POSE_STEP = 'core-pose';
export const CORE_POSE_CASE = 'SMOKE_CORE_POSES_FROM_AN_INSTALL_WITH_NO_SPINE_CORE';
export const CORE_BROWSER_STEP = 'core-browser';
export const CORE_BROWSER_CASE = 'SMOKE_CORE_BUNDLES_FOR_A_BROWSER_WITH_NO_NODE_MODULE';

/** The fixture bone whose world matrix both steps print: the last of the chain, under a rotated parent, so the matrix is not the identity. */
export const CORE_PROBE_BONE = 'hand';
/** Where the bundle lands, beside `--out` and never in it. */
export const CORE_BUNDLE_DIR = 'core-bundle';
export const CORE_BUNDLE_FILE = 'core.js';
/** The vite resolver's refusal, which the step reads off the build's output. */
export const NODE_REFUSAL = 'NODE_MODULE_REACHED';

/**
 * Imports `rig-c/core` — directly from the install (`direct`), or through the
 * browser bundle vite wrote (`bundle`) — and poses the fixture's setup pose.
 * Prints `CORE_BAD <what>` per failure, then `CORE_MATRIX` (the probe bone)
 * and `CORE_BONES` (every bone's matrix and origin, for the comparison of the
 * two runs). Every expected figure is the fixture's: its bone names in order,
 * and a determinant of 1, since no bone of the fixture is scaled.
 */
export const CORE_PROBE_SOURCE = `import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const withinTolerance = ${withinTolerance.toString()};
const boneRow = ${boneRow.toString()};
const HERE = fileURLToPath(new URL('.', import.meta.url));
const plan = JSON.parse(readFileSync(join(HERE, 'core_probe.json'), 'utf8'));
const mode = process.argv[2];
const bad = [];
const said = (what) => bad.push(what);
const why = (e) => (e && e.message ? e.message : String(e));
if (existsSync(join(HERE, 'node_modules', ...plan.runtime.split('/')))) said(plan.runtime + ' is installed in this directory, and this pose is the one an install without it runs');
let core = null;
if (mode === 'bundle') {
  if (typeof globalThis.document !== 'undefined') said('globalThis.document is defined in this run, and the bundle is held to running without one');
  try {
    core = (await import(pathToFileURL(join(HERE, plan.bundle)).href)).core;
  } catch (e) {
    said('importing the bundle ' + plan.bundle + ' threw ' + why(e));
  }
} else {
  try {
    const at = fileURLToPath(import.meta.resolve('${NAME}/core'));
    if (!at.startsWith(join(HERE, 'node_modules'))) said('${NAME}/core resolved to ' + at + ', which is not under this install');
    core = await import('${NAME}/core');
  } catch (e) {
    said('${NAME}/core: import threw ' + why(e));
  }
}
if (core && (typeof core.readModel !== 'function' || typeof core.poseRawSetup !== 'function')) {
  said((mode === 'bundle' ? 'the bundle' : '${NAME}/core') + ' hands over readModel ' + typeof core.readModel + ' and poseRawSetup ' + typeof core.poseRawSetup + ', and two functions were required');
  core = null;
}
if (core) {
  try {
    if (!Object.is(core.f32(-1897.40625), -1897.4062) || !Object.is(core.f32(-0), 0)) {
      said('f32 must choose the even last digit at a decimal tie and return positive zero for negative zero');
    }
  } catch (e) {
    said('f32 on a decimal tie and negative zero threw ' + why(e));
  }
  const text = readFileSync(join(HERE, plan.model), 'utf8');
  try {
    const view = core.readModel(text);
    const pose = core.poseRawSetup(view);
    const selected = pose.drawn.find((row) => row.kind === 'mesh');
    if (!selected) said('named setup probe reached no mesh');
    else {
      const mesh = core.readSetupMesh(view, { slot: selected.slot, attachment: selected.attachment });
      const same = (a, b) => a.length === b.length && a.every((value, i) => Object.is(value, b[i]));
      if (!same(mesh.vertices, selected.vertices) || !same(mesh.triangles, selected.triangles) || mesh.hull !== selected.hull) said('readSetupMesh differs from the installed raw setup mesh');
      mesh.vertices.fill(123); mesh.triangles.reverse();
      const again = core.readSetupMesh(view, { slot: selected.slot, attachment: selected.attachment });
      if (!same(again.vertices, selected.vertices) || !same(again.triangles, selected.triangles)) said('readSetupMesh exposes shared mutable arrays');
      console.log('CORE_SETUP_MESH ' + selected.slot + ' ' + selected.vertices.length / 2 + ' vertices');
      const input = JSON.parse(text);
      const slider = { kind: 'slider', declaredIn: 'rig', name: 'smoke-dial', animation: input.animations[0].name };
      const dialView = core.readModel(JSON.stringify({ ...input, constraints: [...input.constraints, slider] }));
      const dial = core.poseSlider(dialView, slider.name, 0);
      if (dial.appliedTime !== 0 || dial.pose.trackTime !== 0 || !dial.pose.drawn.some((row) => row.slot === selected.slot)) said('poseSlider at setup time did not return the installed fixture geometry');
      const slotBone = input.slots.find((slot) => slot.name === selected.slot).bone;
      const definition = { kind: 'mesh', vertices: { weighted: true, bindings: [
        [{ bone: slotBone, x: 0, y: 0, weight: 1 }], [{ bone: slotBone, x: 3, y: 0, weight: 1 }], [{ bone: slotBone, x: 0, y: 4, weight: 1 }],
      ] }, uvs: [0, 0, 1, 0, 0, 1], triangles: [0, 1, 2], hull: 3 };
      const rekey = (value) => Array.isArray(value) ? value.map(rekey) : value !== null && typeof value === 'object'
        ? Object.fromEntries(Object.entries(value).reverse().map(([key, child]) => [key, rekey(child)])) : value;
      input.skins.find((skin) => skin.name === 'default').attachments[selected.slot].order_probe = definition;
      input.skins.push({ name: 'order_probe', bones: [], constraints: {}, attachments: { [selected.slot]: { order_probe: rekey(definition) } } });
      if (input.editorOrder) input.editorOrder.skins.push({ name: 'order_probe', slots: [selected.slot] });
      const allView = core.readModel(JSON.stringify(input));
      const target = { slot: selected.slot, attachment: 'order_probe' };
      const allMesh = core.readSetupMesh(allView, target);
      const namedMesh = core.readSetupMesh(allView, { ...target, skin: 'default' });
      if (allMesh.skin !== 'default' || !same(allMesh.vertices, namedMesh.vertices) || !same(allMesh.triangles, namedMesh.triangles) || allMesh.hull !== namedMesh.hull) said('object key order changed the installed named setup mesh');
      for (const change of ['binding value', 'triangle order']) {
        const changed = JSON.parse(JSON.stringify(input));
        const other = changed.skins.find((skin) => skin.name === 'order_probe').attachments[selected.slot].order_probe;
        if (change === 'binding value') other.vertices.bindings[0][0].x += 1;
        else other.triangles.reverse();
        let refusal = null;
        try { core.readSetupMesh(core.readModel(JSON.stringify(changed)), target); } catch (e) { refusal = e; }
        if (refusal === null || !why(refusal).includes('attachment "order_probe"') || !why(refusal).includes('skins [default, order_probe]') || !why(refusal).includes('choose a named skin')) said(change + ' lost the installed named all-skin refusal');
      }
      console.log('CORE_SETUP_EQUIVALENCE object keys accepted; binding value and triangle order refused');
    }
    // A runtime-free installed live fixture; both imported and browser-bundled entries.
    const liveInput = {
      spec: 'rigc-compiled/1', referenceScale: 100, bones: [{ name: 'root' }], slots: [],
      skins: [{ name: 'default', bones: [], constraints: {}, attachments: {} }],
      constraints: [{ kind: 'physics', name: 'spring', declaredIn: 'rig', bone: 'root', x: 1 }], events: [],
      animations: [{ name: 'move', duration: 1, bones: [{ name: 'root', timelines: [{ name: 'translate', keys: [{ time: 0, x: 0, y: 0 }, { time: 1, x: 20, y: 0 }] }] }], slots: [],
        constraints: { ik: [], transform: [], path: [], physics: [], slider: [] }, attachments: [], drawOrder: [], events: [] }],
      images: [], pageGrids: [], droppedStates: [], absentParts: [], meshBones: {}, meshes: {}, physics: [], deformTransforms: [], trackDerivations: [], rig: {}, spine: { sha256: '0'.repeat(64) },
    };
    const liveDoc = core.readModel(JSON.stringify(liveInput));
    const liveSource = JSON.stringify(liveDoc);
    const fields = ['strength', 'damping', 'inertia', 'wind', 'gravity', 'mix'];
    for (const kind of ['single', 'composed']) {
      const live = kind === 'single' ? core.openTrack(liveDoc, 'move', { loop: true, reset: 'animation' }) : core.openTracks(liveDoc, { reset: 'animation' });
      if (kind === 'composed') {
        if (live.readPhysicsParameters('spring').effective !== null) said('physics read invented values before start');
        live.setAnimation(0, 'move', { loop: true, mixDuration: 0 });
        live.start();
      }
      const original = live.readPhysicsParameters('spring');
      if (original.override !== null || !original.effective || fields.some((field) => !Number.isFinite(original.effective[field]))) said('physics initial six values unavailable after pose 0');
      for (const field of fields) {
        live.setPhysicsParameters('spring', { [field]: 0.25 });
        live.step(0.05);
        const changed = live.readPhysicsParameters('spring');
        if (changed.override[field] !== 0.25 || changed.effective[field] !== 0.25) said(kind + ' physics did not set/read ' + field);
        live.clearPhysicsParameters('spring');
        live.step(0.05);
        const cleared = live.readPhysicsParameters('spring');
        if (cleared.override !== null || JSON.stringify(cleared.effective) !== JSON.stringify(original.effective)) said(kind + ' physics did not clear ' + field);
      }
      let refusal = null;
      try { live.setPhysicsParameters('spring', { wind: 8, damping: Infinity }); } catch (e) { refusal = e; }
      if (!(refusal instanceof core.CoreInputError) || !why(refusal).includes('spring') || !why(refusal).includes('damping') || live.readPhysicsParameters('spring').override !== null) said(kind + ' physics did not atomically refuse a nonfinite patch');
    }
    if (JSON.stringify(liveDoc) !== liveSource) said('live physics modified its source document');
    console.log('CORE_PHYSICS_PARAMETERS single/composed six fields set/read/clear; atomic refusal; source unchanged');
    const names = pose.bones.map((b) => b.name);
    if (names.join(',') !== plan.bones.join(',')) said('poseRawSetup posed the bones ' + JSON.stringify(names) + ', and the fixture declares ' + JSON.stringify(plan.bones));
    const bone = pose.bones.find((b) => b.name === plan.bone);
    if (!bone) said('poseRawSetup posed no bone ' + JSON.stringify(plan.bone));
    else {
      const m = { bone: bone.name, a: bone.a, b: bone.b, c: bone.c, d: bone.d, worldX: bone.worldX, worldY: bone.worldY };
      const det = bone.a * bone.d - bone.b * bone.c;
      if (![m.a, m.b, m.c, m.d, m.worldX, m.worldY].every(Number.isFinite)) said('the world matrix of ' + plan.bone + ' is ' + JSON.stringify(m) + ', and six finite numbers were required');
      else if (!withinTolerance(det, 1, 1e-9)) said('the world matrix of ' + plan.bone + ' has determinant ' + det + ', and 1 was required: no bone of the fixture is scaled');
      console.log('CORE_MATRIX ' + JSON.stringify(m));
    }
    const rows = pose.bones.map((b) => boneRow(b.name, [b.a, b.b, b.c, b.d, b.worldX, b.worldY]));
    console.log('CORE_BONES [' + rows.join(',') + ']');
  } catch (e) {
    said('readModel then poseRawSetup on ' + plan.model + ' threw ' + why(e));
  }
  if (mode !== 'bundle') {
    // Issue #1540: call the installed public entry, with no runtime beside it.
    // The types row records the promise; these calls hold its runtime behavior.
    try {
      const doc = core.readModel(text);
      const animation = doc.animations[0].name;
      const contexts = [];
      const adjust = (_locals, ctx) => contexts.push(ctx);
      const single = core.openTrack(doc, animation, { loop: true, reset: 'animation', adjust });
      single.step(0.5);
      const wantSingle = [{ trackTime: 0, animation, globalTime: 0 }, { trackTime: 0.5, animation, globalTime: 0.5 }];
      if (JSON.stringify(contexts) !== JSON.stringify(wantSingle)) said('LocalAdjust single-track context: ' + JSON.stringify(contexts));
      contexts.length = 0;
      const tracks = core.openTracks(doc, { reset: 'animation', adjust });
      tracks.setAnimation(0, animation, { loop: true, mixDuration: 0 });
      tracks.start(); tracks.step(0.5);
      tracks.setAnimation(0, animation, { loop: true, mixDuration: 0.25 }); tracks.step(0);
      if (contexts.length !== 3 || JSON.stringify(contexts[2]) !== JSON.stringify({ trackTime: 0, animation, globalTime: 0.5 })) said('LocalAdjust replacement context: ' + JSON.stringify(contexts));
      const unary = core.openTrack(doc, animation, { loop: true, reset: 'animation', adjust: (locals) => { locals.bone(doc.bones[0].name).rotation += 7; } });
      const binary = core.openTrack(doc, animation, { loop: true, reset: 'animation', adjust: (locals, _ctx) => { locals.bone(doc.bones[0].name).rotation += 7; } });
      if (JSON.stringify(unary.first) !== JSON.stringify(binary.first) || JSON.stringify(unary.step(0.5)) !== JSON.stringify(binary.step(0.5))) said('LocalAdjust unary pose bytes differ');
    } catch (e) {
      said('LocalAdjust evaluation context from the install threw ' + why(e));
    }
    let refusal = null;
    try {
      core.readModel('{}');
    } catch (e) {
      refusal = e;
    }
    if (refusal === null || typeof core.CoreInputError !== 'function' || !(refusal instanceof core.CoreInputError)) said('readModel("{}") ' + (refusal === null ? 'returned a document' : 'threw ' + why(refusal) + ', not the CoreInputError ${NAME}/core exports') + ', and a refusal a dependant can catch by that class was required');
  }
}
for (const line of bad) console.log('CORE_BAD ' + line);
process.exit(bad.length === 0 && core !== null ? 0 : 1);
`;

/** The one file vite bundles: the player calls, through the entry, by its bare name. */
export const BROWSER_ENTRY_SOURCE = `import { readModel, poseRawSetup, readSetupMesh, poseSlider, openTrack, openTracks, CoreInputError, f32 } from '${NAME}/core';
export const core = { readModel, poseRawSetup, readSetupMesh, poseSlider, openTrack, openTracks, CoreInputError, f32 };
`;

/**
 * The vite config the browser step writes into the install: library mode, one
 * entry, ES output, the browser platform vite builds for by default — and a
 * resolver that refuses every node builtin by name, with or without the
 * `node:` prefix, rather than letting vite stub it (see above).
 */
export function browserConfigSource(): string {
  const builtins = JSON.stringify([...new Set(builtinModules.map((m) => m.replace(/^node:/, '')))].sort());
  return `const BUILTINS = new Set(${builtins});
export default {
  logLevel: 'info',
  plugins: [
    {
      name: 'rigc-smoke-refuses-node-builtins',
      enforce: 'pre',
      resolveId(id, importer) {
        const bare = id.startsWith('node:') ? id.slice(5) : id;
        if (id.startsWith('node:') || BUILTINS.has(bare) || BUILTINS.has(bare.split('/')[0])) {
          this.error('${NODE_REFUSAL} ' + id + ' imported by ' + importer + ' — a browser has no node module, and this bundle takes none');
        }
        return null;
      },
    },
  ],
  build: {
    lib: { entry: 'browser_entry.mjs', formats: ['es'], fileName: () => '${CORE_BUNDLE_FILE}' },
    outDir: '${CORE_BUNDLE_DIR}',
    emptyOutDir: true,
  },
};
`;
}
