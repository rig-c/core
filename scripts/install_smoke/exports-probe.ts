import { NAME } from './package.ts';
import { withinTolerance } from './probe-numbers.ts';
import { childFailureJson, childExit } from './child.ts';

/**
 * Imports the package the way a dependant does, from the install directory,
 * calls one symbol through every route that reaches a module, and reads every
 * symbol `OBSERVED_SYMBOLS` lists through its named entry. Run with
 * `without-runtime` (phase three) it only imports each observed entry and
 * holds it to its `needsRuntime`.
 *
 * It prints `EXPORT_BAD <specifier>: <what>` for each failure, so the harness
 * can name the subpath rather than the script, and `EXPORT_COUNTS …` once.
 *
 * ⚠️ The every-path sweep asks Bun and not Node, deliberately: Bun is the
 * runtime rigc runs on, and it is the one whose extension probing made
 * `rig-c/tools/plate` (no `.ts`) resolve before the map existed. Node's
 * `import.meta.resolve` does not look at the disk for a path with no pattern
 * match, so a Node answer here would pass a specifier nothing can load.
 */
export const EXPORTS_CHILD_FAILURES_FILE = 'exports-probe-child-failures.jsonl';
export const EXPORTS_PROBE_SOURCE = `import { appendFileSync, existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const withinTolerance = ${withinTolerance.toString()};
const HERE = fileURLToPath(new URL('.', import.meta.url));
const ROOT = realpathSync(join(HERE, 'node_modules', '${NAME}'));
const plan = JSON.parse(readFileSync(join(HERE, 'exports_probe.json'), 'utf8'));
const bad = [];
const said = (spec, what) => bad.push(spec + ': ' + what);

const childFailureJson = ${childFailureJson.toString()};
const childExit = ${childExit.toString()};
const runChild = (command, args, cwd) => {
  const ran = spawnSync(command, args, { cwd, encoding: 'utf8' });
  const failure = childFailureJson(ran, command, args, cwd ?? process.cwd(), 'exports_probe.mjs');
  if (failure !== null) appendFileSync(join(HERE, '${EXPORTS_CHILD_FAILURES_FILE}'), failure + '\\n');
  return ran;
};

const where = (spec) => {
  try {
    const url = import.meta.resolve(spec);
    const path = fileURLToPath(url);
    return existsSync(path) ? realpathSync(path) : 'MISSING ' + path;
  } catch (e) {
    return 'THROW ' + (e && e.message ? e.message : String(e));
  }
};
const lands = (spec, file) => {
  const got = where(spec);
  const want = join(ROOT, file);
  if (got !== want) said(spec, 'resolved to ' + got + ' and ' + file + ' in the install was required');
  return got === want;
};
const load = async (spec) => {
  try {
    return await import(spec);
  } catch (e) {
    said(spec, 'import threw ' + (e && e.message ? e.message : String(e)));
    return null;
  }
};

// 0. With the runtime taken away (phase three): every entry a dependant imports
// either loads, or — where it is stated to need the runtime — refuses naming it.
// Both directions, so a stale statement is as red as a broken entry.
// An entry with two rows of observations is still one entry: imported once, counted once.
const entries = [...new Map(plan.symbols.map((row) => [row.entry, row])).values()];
if (process.argv[2] === 'without-runtime') {
  let loaded = 0;
  let refused = 0;
  for (const row of entries) {
    const spec = '${NAME}' + row.entry.slice(1);
    let threw = null;
    try {
      await import(spec);
    } catch (e) {
      threw = e && e.message ? e.message : String(e);
    }
    if (!row.needsRuntime) {
      if (threw === null) loaded += 1;
      else said(spec, 'import without ' + plan.runtime + ' threw ' + threw + ', and this entry is stated to need nothing installed beside the package');
    } else if (threw === null) {
      said(spec, 'imported without ' + plan.runtime + ', and this entry is stated to need it installed beside the package, so the statement is stale');
    } else if (!threw.includes(plan.runtime)) {
      said(spec, 'import without ' + plan.runtime + ' threw ' + threw + ', which does not name the runtime this entry is stated to need');
    } else {
      refused += 1;
    }
  }
  for (const line of bad) console.log('EXPORT_BAD ' + line);
  console.log('EXPORT_COUNTS without ' + plan.runtime + ': ' + loaded + ' entr(ies) loaded, ' + refused + ' refused naming it');
  process.exit(bad.length === 0 ? 0 : 1);
}

// 1. Every exact entry, and no unlisted entry (issue #1668).
for (const [key, file] of Object.entries(plan.named)) lands('${NAME}' + key.slice(1), file);
const installedMap = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).exports || {};
for (const key of new Set([...Object.keys(installedMap), ...Object.keys(plan.named)])) {
  if (!(key in plan.named) || installedMap[key] !== './' + plan.named[key]) said('${NAME}' + key.slice(1), 'SMOKE_EXACT_EXPORT_MAP: unexpected or missing export ' + key);
}
const refuses = (spec) => {
  try {
    import.meta.resolve(spec);
    said(spec, 'SMOKE_PRIVATE_PATH_NOT_EXPORTED: private path resolved');
    return false;
  } catch (e) {
    if (!String(e && e.message).includes('${NAME}') || !['ERR_PACKAGE_PATH_NOT_EXPORTED', 'MODULE_NOT_FOUND', 'ERR_MODULE_NOT_FOUND'].includes(e.code)) {
      said(spec, 'private path failed without its name and a module-resolution error: ' + String(e));
      return false;
    }
    return true;
  }
};
for (const spec of Object.keys(plan.deep)) refuses(spec);

// 2. One symbol through each route. The expected values are facts of the
// format or of the definition, never a measurement of this package: the IEND
// chunk is the same twelve bytes in every PNG there is, and cropToSpineY is
// height minus y by definition.
const IEND = [0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82];
const plates = [];
for (const spec of ['${NAME}/plate']) {
  const m = await load(spec);
  if (m === null) continue;
  plates.push(m);
  const chunk = typeof m.pngChunk === 'function' ? Array.from(m.pngChunk('IEND', new Uint8Array(0))) : null;
  if (chunk === null || chunk.join(',') !== IEND.join(',')) said(spec, 'pngChunk("IEND", 0 bytes) gave ' + JSON.stringify(chunk) + ' and the PNG IEND chunk was required');
  if (!(m.PNG_SIGNATURE instanceof Uint8Array) || m.PNG_SIGNATURE[1] !== 0x50) said(spec, 'PNG_SIGNATURE is not the PNG signature');
  const png = m.encodePng(1, 1, new Uint8Array([1, 2, 3, 4]));
  const back = Array.from(m.decodePng(png).data);
  if (back.join(',') !== '1,2,3,4') said(spec, 'encodePng then decodePng of one RGBA pixel 1,2,3,4 came back ' + back.join(','));
}
const Plate = plates[0] ? plates[0].Plate : null;
for (const spec of ['${NAME}/font5x7']) {
  const m = await load(spec);
  if (m === null || Plate === null) continue;
  const w = m.textWidth('RIGC', 1);
  const plate = new Plate(w, m.GLYPH_H);
  let lit = 0;
  let outside = 0;
  m.drawText('RIGC', 0, 0, 1, (x, y) => {
    lit += 1;
    if (x < 0 || y < 0 || x >= w || y >= m.GLYPH_H) outside += 1;
    plate.blend(x, y, [255, 255, 255, 255]);
  });
  let opaque = 0;
  for (let i = 3; i < plate.data.length; i += 4) if (plate.data[i] === 255) opaque += 1;
  if (lit === 0 || outside !== 0 || opaque !== lit) {
    said(spec, 'drawText("RIGC") onto a ' + w + 'x' + m.GLYPH_H + ' plate plotted ' + lit + ' pixel(s), ' + outside + ' outside it, ' + opaque + ' opaque; a lit, in-bounds, one-to-one drawing was required');
  }
}
for (const spec of ['${NAME}/transform']) {
  const m = await load(spec);
  if (m === null) continue;
  const y = m.cropToSpineY(10, 64);
  if (y !== 64 - 10) said(spec, 'cropToSpineY(10, 64) gave ' + y + ' and 64 - 10 was required');
  const local = m.toBoneLocal({ a: 1, b: 0, c: 0, d: 1, worldX: 3, worldY: 4, worldRotation: 0 }, 5, 7);
  if (local[0] !== 5 - 3 || local[1] !== 7 - 4) said(spec, 'toBoneLocal on an unrotated bone at (3, 4) gave ' + JSON.stringify(local) + ' for (5, 7) and [2, 3] was required');
}
const pkg = await load('${NAME}/package.json');
const version = pkg && pkg.default ? pkg.default.version : undefined;
if (pkg !== null && (pkg.default === undefined || pkg.default.name !== '${NAME}')) said('${NAME}/package.json', 'does not import as a JSON module named ${NAME}');
// The CLI is RESOLVED and spawned rather than imported: importing it runs it,
// and spawning the resolved file is what a dependant that gates through rigc does.
for (const spec of ['${NAME}/cli']) {
  const file = where(spec);
  if (!file.startsWith(ROOT)) continue;
  const ran = runChild(process.execPath, [file, '--version']);
  const out = (ran.stdout || '').trim();
  if (ran.status !== 0 || out !== version) said(spec, 'bun <resolved> --version ' + childExit(ran) + ' printing ' + JSON.stringify(out) + ' and ' + JSON.stringify(version) + ' was required');
}

// Exact document and executable entries retained by #1668: read or spawn them.
const licence = where('${NAME}/LICENSE');
if (!licence.startsWith(ROOT) || !readFileSync(licence, 'utf8').includes('MIT License')) said('${NAME}/LICENSE', 'the installed MIT licence text was required');
const launcher = where('${NAME}/bin/rigc');
if (launcher.startsWith(ROOT)) {
  const ran = runChild('node', [launcher, '--version']);
  if (ran.status !== 0 || (ran.stdout || '').trim() !== version) said('${NAME}/bin/rigc', 'resolved launcher --version ' + childExit(ran) + ', expected version ' + JSON.stringify(version) + ': ' + (ran.stderr || ''));
}
const probe = await load('${NAME}/tools/png_probe');
if (probe !== null && plates[0]) {
  const pixel = probe.decodePng(Buffer.from(plates[0].encodePng(1, 1, new Uint8Array([1, 2, 3, 4]))));
  if (pixel.width !== 1 || pixel.height !== 1 || pixel.data.join(',') !== '1,2,3,4') said('${NAME}/tools/png_probe', 'decodePng did not read the generated RGBA pixel');
}

// 2b. Every symbol a dependant was observed importing (issue #1167), through
// the named entry it is promised by, read as present with the kind it has
// today. Types are not here: they do not exist at run time.
let held = 0;
let listed = 0;
for (const row of plan.symbols) {
  const spec = '${NAME}' + row.entry.slice(1);
  const m = await load(spec);
  for (const [name, kind] of Object.entries(row.values)) {
    listed += 1;
    if (m === null) {
      said(spec, 'symbol ' + name + ' could not be read because the entry did not import (observed in ' + row.observed + ')');
      continue;
    }
    const v = m[name];
    const got = v === undefined ? 'missing' : typeof v === 'function' ? 'function' : 'constant';
    if (got === kind) held += 1;
    else said(spec, 'symbol ' + name + ' is ' + (got === 'missing' ? 'not exported' : 'a ' + got) + ' and a ' + kind + ' was required (observed in ' + row.observed + ')');
  }
}

// 2c. The calls behind the symbols a dependant was observed CALLING (issue
// #1212): present and callable is not the contract a caller relies on. Each
// call is the smallest input that tells a working function from a stub, and
// its expected value is a fact of the definition or of this smoke's own
// fixture, never a reading of this package: the rig is the fixture the build
// above accepted, a 4x4 square on the pixel-corner lattice has a boundary of
// 16 unit cracks enclosing 16 pixels, a rectangle has two triangles, and a
// mesh over half of a fully opaque mask covers half its art and nothing
// outside it. The error classes are read ACROSS the package boundary: the
// CompileError a dependant imports from ${NAME}/errors has to be the class
// the installed parser throws, or a refusal caught by its class is missed.
const why = (e) => (e && e.message ? e.message : String(e));
const callable = (m, name) => m !== null && typeof m[name] === 'function';
let calls = 0;
const call = (spec, what, body) => {
  calls += 1;
  try {
    body();
  } catch (e) {
    said(spec, what + ' threw ' + why(e));
  }
};
const errorsM = await load('${NAME}/errors');
const rigM = await load('${NAME}/rig');
const meshM = await load('${NAME}/mesh');
const CompileErrorClass = callable(errorsM, 'CompileError') ? errorsM.CompileError : null;
if (CompileErrorClass !== null) {
  call('${NAME}/errors', 'new CompileError("probe")', () => {
    const made = new CompileErrorClass('probe');
    if (!(made instanceof Error) || !(made instanceof CompileErrorClass) || made.message !== 'probe') said('${NAME}/errors', 'new CompileError("probe") is not an Error and a CompileError carrying the message "probe"');
  });
}
if (rigM !== null) {
  if (rigM.RIG_SPEC_VERSION !== plan.rig.spec) said('${NAME}/rig', 'RIG_SPEC_VERSION is ' + JSON.stringify(rigM.RIG_SPEC_VERSION) + ' and ' + JSON.stringify(plan.rig.spec) + ', the spec string of the fixture the build above accepted, was required');
  const table = rigM.RIG_KEYS;
  const missingFrom = (shape, keys) => keys.filter((k) => !(table && Array.isArray(table[shape]) && table[shape].includes(k)));
  const unlisted = [...missingFrom('RigSpec', Object.keys(plan.rig)).map((k) => 'RigSpec.' + k), ...missingFrom('RigBone', [...new Set(plan.rig.bones.flatMap((b) => Object.keys(b)))]).map((k) => 'RigBone.' + k)];
  if (unlisted.length > 0) said('${NAME}/rig', 'RIG_KEYS does not list ' + unlisted.join(', ') + ', which the fixture the build above accepted writes');
  if (callable(rigM, 'parseRigSpec')) {
    call('${NAME}/rig', 'parseRigSpec on the fixture rig', () => {
      const parsed = rigM.parseRigSpec(plan.rig, 'probe');
      const names = (parsed && Array.isArray(parsed.bones) ? parsed.bones : []).map((b) => b.name).join(',');
      const want = plan.rig.bones.map((b) => b.name).join(',');
      if (names !== want) said('${NAME}/rig', 'parseRigSpec on the fixture rig read bones ' + JSON.stringify(names) + ' and ' + JSON.stringify(want) + ' was required');
    });
    calls += 1;
    let refusal = null;
    try {
      rigM.parseRigSpec({ ...plan.rig, bones: [...plan.rig.bones, { name: 'probe_stray', parent: 'probe_nobody' }] }, 'probe');
    } catch (e) {
      refusal = e;
    }
    const stray = 'parseRigSpec on the fixture rig plus a bone whose parent "probe_nobody" is not declared';
    if (refusal === null) said('${NAME}/rig', stray + ' accepted it, and a refusal naming the parent was required');
    else if (CompileErrorClass !== null && !(refusal instanceof CompileErrorClass)) said('${NAME}/rig', stray + ' threw ' + (refusal && refusal.constructor ? refusal.constructor.name : typeof refusal) + ' "' + why(refusal) + '", which is not an instance of CompileError as ${NAME}/errors exports it, so a dependant catching the refusal by its class misses it');
    else if (!why(refusal).includes('probe_nobody')) said('${NAME}/rig', stray + ' refused it without naming "probe_nobody": ' + why(refusal));
  }
  const kinds = rigM.RIG_SKIN_CONSTRAINT_KEYS;
  if (!Array.isArray(kinds) || kinds.length === 0 || kinds.some((k) => typeof k !== 'string')) said('${NAME}/rig', 'RIG_SKIN_CONSTRAINT_KEYS is ' + JSON.stringify(kinds) + ' and a non-empty list of constraint kinds was required');
  else if (callable(rigM, 'splitRigSkin')) {
    call('${NAME}/rig', "splitRigSkin on the fixture's short-form default skin", () => {
      const parts = rigM.splitRigSkin(plan.rig.skins.default, 'probe');
      if (!parts || parts.explicit !== false || parts.attachments !== plan.rig.skins.default) said('${NAME}/rig', "splitRigSkin on the fixture's short-form default skin gave explicit " + (parts && parts.explicit) + ' and other attachments than it was given; the short form handed back as the attachments was required');
    });
    for (const kind of kinds) {
      call('${NAME}/rig', 'splitRigSkin on a long-form skin listing bone probe_bone and ' + kind + ' probe_member', () => {
        const parts = rigM.splitRigSkin({ bones: ['probe_bone'], [kind]: ['probe_member'] }, 'probe');
        const got = parts && parts.constraints ? parts.constraints[kind] : undefined;
        if (!parts || parts.explicit !== true || JSON.stringify(parts.bones) !== '["probe_bone"]' || JSON.stringify(got) !== '["probe_member"]') said('${NAME}/rig', 'splitRigSkin on a long-form skin listing bone probe_bone and ' + kind + ' probe_member gave ' + JSON.stringify(parts) + ', so the RIG_SKIN_CONSTRAINT_KEYS entry ' + JSON.stringify(kind) + ' is not a key a skin lists its members under');
      });
    }
  }
}
if (meshM !== null) {
  if (callable(meshM, 'traceAlphaOutline') && callable(meshM, 'signedArea')) {
    call('${NAME}/mesh', 'traceAlphaOutline on a 4x4 square with one clear pixel inside', () => {
      const side = 6;
      const alpha = new Uint8Array(side * side);
      for (let y = 1; y < 5; y++) for (let x = 1; x < 5; x++) alpha[y * side + x] = 255;
      alpha[2 * side + 2] = 0;
      const t = meshM.traceAlphaOutline({ width: side, height: side, alpha }, 128);
      const area = Math.abs(meshM.signedArea(t.outline));
      if (t.outline.length !== 16 || area !== 16 || t.artPixels !== 15 || t.islands !== 1 || t.holePixels !== 1) {
        said('${NAME}/mesh', 'traceAlphaOutline on a 4x4 square with one clear pixel inside gave ' + t.outline.length + ' vertices enclosing ' + area + ' px, ' + t.artPixels + ' art px, ' + t.islands + ' island(s) and holePixels ' + t.holePixels + '; the 16 unit cracks of its boundary enclosing its 16 px, 15 art px, 1 island and holePixels 1 were required');
      }
    });
  }
  if (callable(meshM, 'earClip') && callable(meshM, 'measureAuthoredMeshFit')) {
    call('${NAME}/mesh', 'earClip then measureAuthoredMeshFit on the left half of a 4x4 opaque mask', () => {
      const half = [[0, 0], [2, 0], [2, 4], [0, 4]];
      const tri = meshM.earClip(half);
      if (!Array.isArray(tri) || tri.length !== 6 || new Set(tri).size !== 4 || tri.some((i) => !Number.isInteger(i) || i < 0 || i > 3)) said('${NAME}/mesh', 'earClip on a rectangle gave ' + JSON.stringify(tri) + ' and two triangles over its four vertices were required');
      const fit = meshM.measureAuthoredMeshFit({ width: 4, height: 4, alpha: new Uint8Array(16).fill(255) }, 128, half, tri);
      if (!fit || fit.artPixels !== 16 || fit.coveredArt !== 8 || fit.coverage !== 0.5 || fit.overshoot !== 0) said('${NAME}/mesh', 'measureAuthoredMeshFit of a mesh over the left half of a 4x4 opaque mask gave ' + JSON.stringify(fit) + ' and artPixels 16, coveredArt 8, coverage 0.5, overshoot 0 were required');
    });
  }
  if (callable(meshM, 'earClip') && callable(meshM, 'MeshError')) {
    calls += 1;
    let refusal = null;
    try {
      meshM.earClip([[0, 0], [1, 1], [2, 2]]);
    } catch (e) {
      refusal = e;
    }
    if (!(refusal instanceof meshM.MeshError)) said('${NAME}/mesh', 'earClip on three collinear points ' + (refusal === null ? 'returned triangles' : 'threw ' + why(refusal)) + ', and a MeshError as ${NAME}/mesh exports it was required');
  }
}

// #1450: use this install's public functions and a real gated CLI build of
// an authored 12px plate. Only its central 4x4 cell holds art, so there are
// four lattice vertices. Two vertical spans at x=0 and x=12 give the first
// vertex (4,4) distances 4 and 8. The smooth pulls at radius16 are 27/32 and
// 1/2, so the six-decimal shares are 0.627907 and 0.372093.
if (meshM !== null && Plate !== null && ['buildSegmentsLattice', 'segmentDistance', 'influenceShares'].every((n) => callable(meshM, n))) {
  call('${NAME}/mesh', 'segments preflight against an actual compiler build', () => {
    const dir = join(HERE, 'segments-preflight');
    mkdirSync(join(dir, 'parts'), { recursive: true });
    const plate = new Plate(12, 12);
    plate.rect(4, 4, 4, 4, [200, 100, 50, 255]);
    plate.writePng(join(dir, 'parts', 'probe.png'));
    const decoded = plates[0].decodePng(readFileSync(join(dir, 'parts', 'probe.png')));
    const alpha = new Uint8Array(12 * 12);
    for (let i = 0; i < alpha.length; i++) alpha[i] = decoded.data[4 * i + 3];
    const lattice = meshM.buildSegmentsLattice({ mask: { width: 12, height: 12, alpha }, threshold: 128, cell: 4 });
    const influence = { radius: 16, across: true, max: 2, shape: 'smooth' };
    const spans = [{ bone: 0, entry: 0, a: [0, 0], b: [0, -12] }, { bone: 1, entry: 1, a: [12, 0], b: [12, -12] }];
    const rig = {
      spec: 'rigc-rig/1', name: 'segments_preflight', images: 'parts',
      skeleton: { x: 0, y: -12, width: 12, height: 12 },
      invariants: { meshSlots: 1, meshTriangles: 2 }, // One kept square, two triangles.
      bones: [{ name: 'root' }, { name: 'left', parent: 'root', length: 12 }, { name: 'right', parent: 'root', x: 12, length: 12 }],
      slots: [{ name: 'probe', bone: 'root', attachment: 'probe' }],
      skins: { default: { probe: { probe: { type: 'mesh', image: 'probe.png', generator: {
        kind: 'segments', cell: 4, alpha: 128, anchor: [0, 0], influence,
        bones: [{ bone: 'left', from: [0, 0], to: [0, 12] }, { bone: 'right', from: [12, 0], to: [12, 12] }],
      } } } } },
    };
    const motion = { spec: 'rigc-motion/1', archetype: 'segments_preflight', cut: 'segments-preflight', easings: {}, animations: { probe: { duration: 0, tracks: [] } } };
    writeFileSync(join(dir, 'rig.json'), JSON.stringify(rig));
    writeFileSync(join(dir, 'motion.json'), JSON.stringify(motion));
    const launcher = join(ROOT, 'bin', 'rigc.cjs');
    // Official installed launcher, whose native Node interpreter is on PATH.
    const built = runChild('node', [launcher, 'build', '--rig', 'rig.json', '--motion', 'motion.json', '--out', 'build'], dir);
    if (built.status !== 0) throw Error('installed rigc build ' + childExit(built) + ': ' + JSON.stringify({ stdout: built.stdout, stderr: built.stderr }));
    const model = JSON.parse(readFileSync(join(dir, 'build', 'skeleton.model.json'), 'utf8'));
    const mesh = model.skins.find((s) => s.name === 'default').attachments.probe.probe;
    const bindings = mesh.vertices.bindings;
    if (lattice.points.length !== 4 || bindings.length !== lattice.points.length) said('${NAME}/mesh', 'buildSegmentsLattice returned ' + lattice.points.length + ' vertices, compiler wrote ' + bindings.length + ', and the one authored art cell requires four');
    let maxShareError = 0;
    lattice.points.forEach(([x, y], i) => {
      const shares = meshM.influenceShares([x, -y], spans, influence);
      if (!('weights' in shares) || shares.weights.length !== 2 || !bindings[i] || bindings[i].length !== 2) throw Error('influenceShares/compiler must both bind the two reachable spans at vertex ' + i);
      for (const w of shares.weights) {
        const emitted = bindings[i].find((b) => b.bone === ['left', 'right'][w.control]);
        if (!emitted) throw Error('influenceShares control ' + w.control + ' is absent from compiler vertex ' + i);
        maxShareError = Math.max(maxShareError, Math.abs(w.weight - emitted.weight));
      }
    });
    if (!(maxShareError <= 1e-12)) said('${NAME}/mesh', 'influenceShares differs from actual compiler bindings by ' + maxShareError + ', at most 1e-12 required');
    const first = meshM.influenceShares([4, -4], spans, influence);
    if (!('weights' in first) || first.weights.length !== 2 || !withinTolerance(first.weights[0].weight, 0.627907, 1e-12) || !withinTolerance(first.weights[1].weight, 0.372093, 1e-12)) said('${NAME}/mesh', 'influenceShares does not give the authored 4px/8px smooth-pull shares 0.627907/0.372093');
    const distance = meshM.segmentDistance([4, -4], spans[0].a, spans[0].b);
    const unreached = JSON.parse(JSON.stringify(rig));
    unreached.skins.default.probe.probe.generator.influence.radius = distance;
    writeFileSync(join(dir, 'unreached.json'), JSON.stringify(unreached));
    const refused = runChild('node', [launcher, 'build', '--rig', 'unreached.json', '--motion', 'motion.json', '--out', 'unreached-build'], dir);
    const detail = (refused.stdout || '') + (refused.stderr || '');
    const nearest = /nearest is "left" at ([0-9.]+)/.exec(detail);
    if (distance !== 4 || refused.status === null || refused.status === 0 || !detail.includes('CE_COMPILE_SEGMENTS_VERTEX_UNREACHED') || nearest === null || !withinTolerance(Number(nearest[1]), distance, 1e-12)) said('${NAME}/mesh', 'segmentDistance=' + distance + '; expected the actual compiler refusal at the authored 4px distance, and the build ' + childExit(refused) + ': ' + detail);
    if (existsSync(join(dir, 'unreached-build', 'skeleton.model.json'))) said('${NAME}/mesh', 'unreached segments build emitted a model after refusing');
    console.log('SEGMENTS_PREFLIGHT vertices ' + lattice.points.length + ', max compiler share difference ' + maxShareError + ', nearest compiler distance ' + (nearest ? nearest[1] : 'MISSING') + ', public distance ' + distance);
  });
}

// 3. Every shipped path outside the exact map must be inaccessible by package subpath.
let privatePaths = 0;
let privateBare = 0;
for (const path of plan.paths) {
  if (!Object.hasOwn(plan.named, './' + path) && refuses('${NAME}/' + path)) privatePaths += 1;
  const m = /^(.*)\\.(ts|mjs|cjs)$/.exec(path);
  if (m !== null && !Object.hasOwn(plan.named, './' + m[1]) && refuses('${NAME}/' + m[1])) privateBare += 1;
}
for (const line of bad) console.log('EXPORT_BAD ' + line);
console.log('EXPORT_COUNTS named ' + Object.keys(plan.named).length + ', observed symbols ' + held + '/' + listed + ' held across ' + entries.length + ' entries, ' + calls + ' call(s) checked from the install, private full paths refused ' + privatePaths + ', private extensionless paths refused ' + privateBare);
process.exit(bad.length === 0 ? 0 : 1);
`;
