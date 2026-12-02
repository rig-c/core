import { writeSeriesProbe, SERIES_COUNT } from '../support/series-probe.ts';
import { probeDetail, reportCase } from '../support/report.ts';
import { codeOnly } from '../support/code-only.ts';
import { specifiersOf } from '../support/core-source-scan.ts';
import { type ProbeDirs } from './selftest/support/probe-refusal.ts';
import { runCli } from '../support/run-cli.ts';
import { ROOT } from '../support/root.ts';
import { harnessTemp } from '../support/harness-temp.ts';
import { writeProbeRig } from '../support/probe-rig.ts';
import { withoutPages, withoutStated } from '../support/emit-hash-helpers.ts';
import { CONTAINED } from '../support/legacy-fixtures.ts';
import { buildRootIn } from '../support/omission-builds.ts';
import { isRenderRunRecord, RUN_STAMP_FILE } from '../../src/cli/run_stamp.ts';
import { overlapsFileOf, overlapsOf, overlapsText } from '../../src/overlaps.ts';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { deflateSync } from 'node:zlib';
import { Physics, Skeleton } from '@esotericsoftware/spine-core';
import { checkAgainstFrames, checkLines, CheckPlates, COMPARISON_FIELD, type CheckReport } from '../../src/check.ts';
import { writeCheckPictures } from '../../src/checkpics.ts';
import { MODEL_DOCUMENT_FILE } from '../../src/model.ts';
import { parseAtlasText } from '../../src/atlas.ts';
import {
  BACKGROUND,
  FRAMES_SIDECAR,
  FRAMING_FPS,
  framingViewport,
  geometryFileOf,
  geometryText,
  loadPosable,
  PROTOCOL_FPS,
  renderFrame,
  sampleAll,
  sampleAnimation,
  sampleSetupPose,
  candidatePosers,
  PoserChoiceError,
  contactSheet,
  SHEET_TILE,
  throughPoser,
  substituteTexture,
  textureSubstitutionFromText,
  type BoneSnapshot,
  type Frame,
  type FramesSidecar,
  type Posed,
  type Poser,
} from '../../src/render.ts';
import { ASSERTION_NAMES, reportLines, validate as validateOverSpine, type ValidateProfile, type ValidateReport } from '../../src/validate.ts';
import { MOVED_ASSERTIONS } from '../../src/assertions/model/index.ts';
import { decodePng, Plate, PNG_SIGNATURE, pngChunk, readPlate } from '../../tools/plate.ts';
import { galleryRecipe, recipesText } from '../../tools/emit_hashes.ts';
import {
  compareRenderHashes,
  readRenderHashes,
  RENDER_BASE_COMMAND,
  RENDER_BASE_FILE,
  pixelHash,
  RENDER_HASHES_SPEC,
  renderHashesText,
  type RenderFile,
  type RenderHashesDocument,
} from '../../tools/render_hashes.ts';
import { CoreInputError, readModel, underSkin } from '../../src/core/index.ts';
import { clipThrough, clipTriangles } from '../../src/core/clipping.ts';
import { CORE_RAW_WALK, corePoser, type CorePoserPlants, type CoreRawWalk, type PieceArrays, physicsClockStep } from '../../src/render_core.ts';
import type { FramingSets, MakeCorePoser } from './src/render_shared.ts';
import { eventsFired } from '../../src/core/events.ts';
import { meshPageUvs, regionPageUvs } from '../../src/core/uvs.ts';
import { poseRawAnimationEach, poseRawSetup, type RawPose } from '../../src/core/raw.ts';
import { commandHelp, COMMANDS, entryCommands, gatedOnWriteSentence } from '../../src/cli/shared.ts';
import { CORE_COMMAND_RUNS, CORE_ENTRY_RUNS } from '../../src/cli/core_commands.ts';
import { roundTripOnlyCodes, SKIP_NO_ROUND_TRIP, validateEmittedText } from '../../src/assertions/emitted/index.ts';
import { SPINE_COMMAND_RUNS } from '../../src/cli/spine_commands.ts';
import { POSING_RUNTIME_TAIL, SPINE_SIDE_ABSENT, SPINE_SIDE_ROUTE, SURVEY_RUNTIME_TAIL } from '../../src/spine_side.ts';
import { deformBlockOf } from '../../tools/survey_hashes.ts';
import { CLIP_PROBE_POLYGON } from '../support/clip-preview-probes.ts';
import { SLIDE_MOTION } from '../support/slide-probe-motion.ts';
import { entryPopulation } from './currency.ts';
import { workDirInputs, workDirCases, type SpecBone, editSpecBones } from '../support/hash-fixtures.ts';
import { absentTree, runEntryIn } from '../support/entry-probes.ts';

interface ParallelUnit {
  argv: readonly string[];
  cwd: string;
  maxBuffer?: number;
}

type UnitResult = ReturnType<typeof runRenderHashes>;
type RunInParallel = (units: readonly ParallelUnit[], jobs?: number) => UnitResult[];

// ---------------------------------------------------------------------------
// the render-identity instrument: tools/render_hashes.ts (issue #965, step 3a of #380)
// ---------------------------------------------------------------------------

/** The render-hashes command in a child process, as a caller runs it. */
// --- RC: the core poser behind the render's seam (issue #968, step 3d of #380) ---

/**
 * Everything one poser draws and writes for one built skeleton, as digests by
 * name: the framing box, every frame's pixels and every contact sheet at the
 * protocol rate, each set's geometry file and bone snapshots, the setup pose
 * drawn over the same box, and the texture-carrying pieces of the setup pose
 * and of the first animation — the surface `rigc render` and `check` read.
 */
function posedDigests(poser: Poser, pages: Map<string, Plate>, skin: string | undefined, maxSide = 256): Map<string, string> {
  const out = new Map<string, string>();
  const sha = (bytes: Uint8Array | string): string => createHash('sha256').update(bytes).digest('hex');
  const opts = skin === undefined ? undefined : { skin };
  const viewport = framingViewport(poser, maxSide, opts);
  out.set('framing', JSON.stringify(viewport));
  if (viewport === null) return out;
  const sets = sampleAll(poser, PROTOCOL_FPS, { ...opts, bones: true, geometry: true });
  for (const [name, frames] of sets) {
    frames.forEach((frame, i) => out.set(`${name}/f${i}`, sha(renderFrame(frame, pages, viewport, BACKGROUND).data)));
    if (frames.length > 1) out.set(`${name}/sheet`, sha(contactSheet(frames, pages, viewport, SHEET_TILE).data));
    const animation = poser.animations.length === 0 ? null : name;
    out.set(`${name}/geometry`, sha(geometryText(geometryFileOf(poser, animation, PROTOCOL_FPS, frames, viewport, skin))));
    out.set(`${name}/bones`, sha(JSON.stringify(frames.map((f) => f.bones ?? null))));
    // The overlap reading (issue #1480 Bar 4): who covers whom, read off the pieces this poser drew, so the two posers agree pair for pair.
    out.set(`${name}/overlaps`, sha(overlapsText(overlapsFileOf(animation, PROTOCOL_FPS, skin, overlapsOf(frames, pages, viewport)))));
  }
  out.set('setup', sha(renderFrame(sampleSetupPose(poser, opts)[0], pages, viewport, BACKGROUND).data));
  const plain = (frames: Frame[]): string =>
    JSON.stringify(frames.map((f) => f.pieces.map((p) => ({ ...p, uvs: Array.from(p.uvs), ...(p.kind === 'mesh' ? { triangles: Array.from(p.triangles) } : {}) }))));
  out.set('texture/setup', sha(plain(sampleSetupPose(poser, { ...opts, texture: true }))));
  // By name, not by position: the core lists the model's animation order and spine-core the file's (the editor's), which differ on five gallery rows.
  const first = poser.animations.map((a) => a.name).sort()[0];
  if (first !== undefined) out.set(`texture/${first}`, sha(plain(sampleAnimation(poser, first, PROTOCOL_FPS, { ...opts, texture: true }))));
  return out;
}

/** The names two digest maps disagree on, first `limit` of them. */
function digestDifferences(a: Map<string, string>, b: Map<string, string>, limit = 6): string[] {
  const keys = [...new Set([...a.keys(), ...b.keys()])];
  return keys.filter((k) => a.get(k) !== b.get(k)).slice(0, limit);
}

/** A core poser whose every posed moment moves vertex 0 of its first piece `dx` world units right — `RC02`'s plant. */
function shiftedCorePoser(dx: number): (modelText: string, atlasText: string, where: string, skeleton: { path: string; bytes: Uint8Array }) => Poser {
  return (modelText, atlasText, where, skeleton) => {
    const core = corePoser(modelText, atlasText, where, skeleton);
    const shift = (posed: Posed): Posed => ({
      ...posed,
      pieces: (draw) => posed.pieces(draw).map((piece, i) => (i === 0 ? { ...piece, world: piece.world.map((v, k) => (k === 0 ? v + dx : v)) } : piece)),
    });
    return {
      ...core,
      setup: (skin) => shift(core.setup(skin)),
      animation: (name, skin, fps, count, visit) => core.animation(name, skin, fps, count, (i, posed) => visit(i, shift(posed))),
    };
  };
}

/**
 * `RC08`'s probe (issue #964): a textured 96×72 region and two markers under a
 * clip on its own bone, ending at `marker`, the block sliding and turning and the
 * mask turning across one second. The art varies in every channel from texel to
 * texel, with a periodic alpha, so a UV a few float32 steps off moves a pixel.
 */
function writeClipPixelProbe(polygon: number[], flags: { inverse?: boolean; convex?: boolean; rotation?: number; scale?: number } = {}): { dir: string; outDir: string; status: number | null; stderr: string } {
  const dir = mkdtempSync(join(harnessTemp(), 'rigc-clip-pixels-'));
  const art = (name: string, w: number, h: number, seed: number): void => {
    const plate = new Plate(w, h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        plate.set(x, y, [
          Math.round(127 + 120 * Math.sin(x * 0.37 + y * 0.11 + seed)),
          Math.round(127 + 120 * Math.sin(x * 0.13 - y * 0.29 + 2 * seed)),
          (x * 7 + y * 13 + seed * 50) % 256,
          (x + y) % 17 === 0 ? 120 : 255,
        ]);
      }
    }
    plate.set(0, 0, [0, 0, 0, 0]);
    plate.writePng(join(dir, name));
  };
  art('block.png', 96, 72, 1);
  art('marker.png', 40, 40, 2);
  const clip: Record<string, unknown> = { type: 'clipping', vertexCount: polygon.length / 2, vertices: polygon, end: 'marker', ...(flags.inverse === true ? { inverse: true } : {}), ...(flags.convex === true ? { convex: true } : {}) };
  const rigPath = join(dir, 'probe.rig.json');
  const motionPath = join(dir, 'probe.motion.json');
  writeFileSync(rigPath, `${JSON.stringify({
    spec: 'rigc-rig/1', name: 'clip_probe', skeleton: { width: 160, height: 160 },
    bones: [{ name: 'root' }, { name: 'mask', parent: 'root', x: 0, y: 0, length: 10, rotation: flags.rotation ?? 0, scaleX: flags.scale ?? 1, scaleY: flags.scale ?? 1 }, { name: 'block', parent: 'root', x: 0, y: 0, length: 12 }],
    slots: [{ name: 'mask', bone: 'mask', attachment: 'mask' }, { name: 'block', bone: 'block', attachment: 'block' }, { name: 'marker', bone: 'block', attachment: 'marker' }, { name: 'after', bone: 'root', attachment: 'after' }],
    skins: { default: { block: { block: { image: 'block.png' } }, marker: { marker: { image: 'marker.png', x: 20, y: 10 } }, after: { after: { image: 'marker.png', x: -50, y: -50 } }, mask: { mask: clip } } },
  }, null, 2)}\n`);
  writeFileSync(motionPath, `${JSON.stringify({
    spec: 'rigc-motion/1', archetype: 'clip_probe', cut: 'clip_probe', easings: {},
    animations: { slide: { duration: 1, loop: false, tracks: [
      { bone: 'block', property: 'translatex', keys: [{ t: 0, v: [-30] }, { t: 1, v: [30] }] },
      { bone: 'block', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 1, v: [75] }] },
      { bone: 'mask', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 1, v: [-40] }] },
    ] } },
  }, null, 2)}\n`);
  const outDir = join(dir, 'spine');
  const build = runCli(['build', '--rig', rigPath, '--motion', motionPath, '--images', dir, '--out', outDir, '--copy-images']);
  return { dir, outDir, status: build.status, stderr: build.stderr };
}

/** The probe rig with a clipping slot over `block` whose polygon is `polygon` — `RC04`'s, built through the CLI. */
function writePolygonClipProbe(polygon: number[]): { dirs: ProbeDirs; status: number | null; stderr: string } {
  const dirs = writeProbeRig({
    slots: [
      { name: 'mask', bone: 'block', attachment: 'mask' },
      { name: 'block', bone: 'block', attachment: 'block' },
      { name: 'marker', bone: 'block', attachment: 'marker' },
    ],
    skins: {
      default: {
        block: { block: { image: 'block.png' } },
        marker: { marker: { image: 'marker.png' } },
        mask: { mask: { type: 'clipping', vertexCount: polygon.length / 2, vertices: polygon, end: 'block' } },
      },
    },
  });
  const motionPath = join(dirs.dir, 'probe.motion.json');
  writeFileSync(motionPath, `${JSON.stringify(SLIDE_MOTION, null, 2)}\n`);
  const build = runCli(['build', '--rig', dirs.rigPath, '--motion', motionPath, '--images', dirs.dir, '--out', dirs.outDir, '--copy-images']);
  return { dirs, status: build.status, stderr: build.stderr };
}

/** A render's `poser` line, without its gutter — what `rigc render` said posed it. */
function poserLine(stdout: string): string {
  return stdout.split('\n').find((l) => l.startsWith('  ..    poser    '))?.slice('  ..    poser    '.length) ?? '(no poser line)';
}

/** Where the guide's `--poser` row opens its list of fallback reasons, and where the list ends (issue #996). */
const POSER_REASONS_OPEN = 'in one of these words: ';
const POSER_REASONS_CLOSE = '. Any other refusal';

/**
 * The `--poser` row of the guide's flag table, read as `RC09` reads it: the
 * list between `POSER_REASONS_OPEN` and `POSER_REASONS_CLOSE`, one item per
 * ` · `, each item's reason its FIRST code span (the parenthesis after it may
 * carry spans of its own); and the catch-all — the first code span after
 * "Any other refusal". `problem` names what could not be read, so a row that
 * stopped matching its own phrasing is a fault rather than an empty list.
 */
function poserRowReasons(guide: string): { row: string; items: string[]; reasons: string[]; other: string | null; problem: string | null } {
  const row = guide.split('\n').find((l) => l.startsWith('| `--poser` |')) ?? '';
  const open = row.indexOf(POSER_REASONS_OPEN);
  const close = row.indexOf(POSER_REASONS_CLOSE, open);
  if (row === '') return { row, items: [], reasons: [], other: null, problem: 'the guide has no `--poser` row' };
  if (open < 0 || close < 0) return { row, items: [], reasons: [], other: null, problem: `the \`--poser\` row carries no ${JSON.stringify(POSER_REASONS_OPEN)} … ${JSON.stringify(POSER_REASONS_CLOSE)} list` };
  const items = row.slice(open + POSER_REASONS_OPEN.length, close).split(' · ');
  const reasons = items.map((item) => /`([^`]+)`/.exec(item)?.[1] ?? '');
  const other = /Any other refusal[^`]*`([^`]+)`/.exec(row.slice(close))?.[1] ?? null;
  const empty = items.filter((_, i) => reasons[i] === '');
  return { row, items, reasons, other, problem: empty.length > 0 ? `list item(s) with no code span: ${empty.map((x) => JSON.stringify(x.slice(0, 40))).join(', ')}` : null };
}

/**
 * `RC09`'s comparison: every probe's printed line carries at least one reason
 * the row lists, every reason the row lists is carried by at least one probe's
 * line, and the catch-all probe's line carries the catch-all and no listed
 * reason (it is "any other" only if none of the list names it).
 */
function poserReasonFaults(reasons: readonly string[], other: string | null, printed: ReadonlyArray<{ label: string; line: string }>, catchAll: { label: string; line: string }): string[] {
  const faults: string[] = [];
  for (const p of printed) {
    if (!reasons.some((r) => p.line.includes(r))) faults.push(`the ${p.label} probe printed ${JSON.stringify(p.line.slice(0, 160))}, and the row lists none of its words`);
  }
  for (const r of reasons) {
    if (!printed.some((p) => p.line.includes(r))) faults.push(`the row lists ${JSON.stringify(r)}, and no probe printed it`);
  }
  if (other === null) faults.push('the row names no catch-all after "Any other refusal"');
  else if (!catchAll.line.includes(other)) faults.push(`the ${catchAll.label} probe printed ${JSON.stringify(catchAll.line.slice(0, 160))}, which does not carry the catch-all ${JSON.stringify(other)}`);
  const listed = reasons.filter((r) => catchAll.line.includes(r));
  if (listed.length > 0) faults.push(`the ${catchAll.label} probe's line carries the listed reason(s) ${listed.map((r) => JSON.stringify(r)).join(', ')}, so it is not "any other"`);
  return faults;
}

/** Every file under `dir` but a render's receipt, and its bytes' digest, by relative path — two render directories compared file by file. */
function dirDigests(dir: string): Map<string, string> {
  const out = new Map<string, string>();
  const walk = (at: string): void => {
    if (!existsSync(at)) return;
    for (const entry of readdirSync(at, { withFileTypes: true }).sort((x, y) => (x.name < y.name ? -1 : x.name > y.name ? 1 : 0))) {
      const full = join(at, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (!isRenderRunRecord(full.slice(dir.length + 1))) out.set(full.slice(dir.length + 1), createHash('sha256').update(readFileSync(full)).digest('hex'));
    }
  };
  walk(dir);
  return out;
}

/**
 * Every name a module under `root` imports from spine-core by value — `src/`,
 * `tools/` and `cli.ts` — which is every export the stub of `RC11` has to stand
 * in for: a module importing a name the stub does not export fails to link,
 * and would read as a runtime access it is not.
 */
function spineCoreImportNames(root: string): string[] {
  const names = new Set<string>();
  const read = (path: string): void => {
    for (const m of readFileSync(path, 'utf8').matchAll(/import\s*\{([^}]*)\}\s*from\s*'@esotericsoftware\/spine-core'/g)) {
      for (const part of m[1].split(',')) {
        const name = part.trim().split(/\s+as\s+/)[0].trim();
        if (name !== '' && !name.startsWith('type ')) names.add(name);
      }
    }
  };
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) walk(join(dir, entry.name));
      else if (entry.name.endsWith('.ts')) read(join(dir, entry.name));
    }
  };
  for (const dir of ['src', 'tools']) walk(join(root, dir));
  read(join(root, 'cli.ts'));
  return [...names].sort();
}

/**
 * The spine-core stub of `RC11` (issue #1014): a module-resolution hook — a Bun
 * preload whose plugin registers `@esotericsoftware/spine-core` as a module of
 * its own — whose every export is a stub that throws `SPINE_CORE_LOADED:
 * <name><access>` on ANY access: a property read, a call, a construction, an
 * `instanceof` against it. Importing it costs nothing; touching it is fatal and
 * named. Nothing is written into a `node_modules`: the hook stands in front of
 * the real package for the one process it is preloaded into.
 */
function writeSpineCoreStub(dir: string, names: readonly string[]): string {
  const path = join(dir, 'spine-core-stub.ts');
  writeFileSync(
    path,
    [
      "import { plugin } from 'bun';",
      `const NAMES: string[] = ${JSON.stringify(names)};`,
      'const stub = (name: string): unknown => {',
      '  const touched = (how: string): never => {',
      '    throw new Error(`SPINE_CORE_LOADED: ${name}${how}`);',
      '  };',
      '  return new Proxy(function () {}, {',
      '    get: (_t, p) => touched(`.${String(p)}`),',
      "    apply: () => touched('()'),",
      "    construct: () => touched(' (new)'),",
      '    has: (_t, p) => touched(` has ${String(p)}`),',
      '    set: (_t, p) => touched(` set ${String(p)}`),',
      "    ownKeys: () => touched(' ownKeys'),",
      "    getPrototypeOf: () => touched(' getPrototypeOf'),",
      '  });',
      '};',
      'plugin({',
      "  name: 'rigc-selftest-spine-core-stub',",
      '  setup(build) {',
      "    build.module('@esotericsoftware/spine-core', () => ({ exports: Object.fromEntries(NAMES.map((n) => [n, stub(n)])), loader: 'object' }));",
      '  },',
      '});',
      '',
    ].join('\n'),
  );
  return path;
}

/** `bun --preload <stub> cli.ts <args>` from `root` — the CLI with spine-core stubbed (`writeSpineCoreStub`). */
function runCliStubbed(stub: string, root: string, args: string[]): { status: number | null; stdout: string; stderr: string } {
  const result = spawnSync(process.execPath, ['--preload', stub, 'cli.ts', ...args], { cwd: root, encoding: 'utf8' });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

/** The output a `render_hashes.ts` run may hand back, sequential or through `inParallel`. */
const RENDER_HASHES_MAX_BUFFER = 64 * 1024 * 1024;

function runRenderHashes(args: string[]): { status: number | null; stdout: string; stderr: string } {
  const result = spawnSync(process.execPath, ['tools/render_hashes.ts', ...args], { cwd: ROOT, encoding: 'utf8', maxBuffer: RENDER_HASHES_MAX_BUFFER });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

/**
 * `tools/render_hashes.ts` held the way `emit_hashes` is: two gallery rigs
 * rendered twice, one bone moved, one build refused, the refusals, and the
 * tracked gallery base. Returns null — a HOLE — when `gallery/` has fewer than
 * two rigs.
 *
 * 💰 Cost: five runs over two gallery rigs (each a build, a `render
 * --geometry` and the in-process extras), and three `base` runs over the
 * gallery's seven for RH04 and RH05, and RC11–RC14's CLI runs on the
 * smallest gallery build (eleven over the tree and six over three planted
 * copies for RC11–RC12; eleven over the tree and five over three planted
 * copies for RC13–RC14, with the in-process substitution of every gallery
 * row's first and middle frames through both atlas readers; three over two
 * planted copies for RC17; ten over the tree and eight over four planted
 * copies for RC18–RC19; twelve over the tree and seventeen over five planted
 * copies for RC20–RC23); and RH09's eight hand-shaped runs (issue #1140),
 * none building more than one recipe that refuses, so none renders. The
 * corpus's nineteen rows are never run here; that is PR and CI-artifact
 * material.
 */
export function runRenderHashesSuite(inParallel: RunInParallel, JOBS: number): number | null {
  console.log('\n── render-hashes: every render of every build hashed, and two runs compared (issue #965) ──');
  const galleryRoot = resolve(ROOT, 'gallery');
  const pair = existsSync(galleryRoot)
    ? readdirSync(galleryRoot)
        .sort()
        .filter((name) => existsSync(join(galleryRoot, name, 'rig.json')))
        .slice(0, 2)
    : [];
  if (pair.length < 2) {
    console.log(`  SKIP  RH01–RH08, RC01–RC23 and CH01–CH03 did not run: fewer than two gallery rigs under ${galleryRoot}.`);
    console.log('          ⚠️ This is a HOLE in this run, not a pass — no render was hashed, so render identity across runs was not measured.');
    return null;
  }
  let bad = 0;
  const say = (name: string, ok: boolean, detail: string, why: string): void => {
    bad += reportCase(name, ok, detail, why);
  };
  const work = mkdtempSync(join(harnessTemp(), 'rigc-render-hashes-selftest-'));
  const recipes = pair.map((name) => galleryRecipe(ROOT, name).recipe);
  const recipesPath = join(work, 'recipes.json');
  writeFileSync(recipesPath, recipesText(recipes));
  const runArgs = (label: string, workDir: string, root?: string): string[] => [
    'run', '--recipes', recipesPath, '--out', join(work, `${label}.json`), '--work', workDir, ...(root === undefined ? [] : ['--root', root]),
  ];
  const runRead = (label: string, run: ReturnType<typeof runRenderHashes>): { run: ReturnType<typeof runRenderHashes>; out: string; doc: RenderHashesDocument | null } => {
    const out = join(work, `${label}.json`);
    let doc: RenderHashesDocument | null = null;
    try {
      doc = existsSync(out) ? readRenderHashes(out) : null;
    } catch {
      doc = null;
    }
    return { run, out, doc };
  };
  const plantRoot = (label: string): string => {
    const root = join(work, `${label}-root`);
    for (const name of pair) cpSync(join(galleryRoot, name), join(root, 'gallery', name), { recursive: true });
    return root;
  };
  /** A spec edit made before the runs, and the probe its control prints if it could not be made — in the place the control printed it. */
  const plantBones = (path: string, edit: (bones: SpecBone[]) => string): { what: string; failed: string | null } => {
    try {
      return { what: editSpecBones(path, edit), failed: null };
    } catch (err) {
      return { what: '', failed: `the plant could not be made: ${(err as Error).message}` };
    }
  };
  const moveLastX = (bones: SpecBone[]): string => {
    const bone = [...bones].reverse().find((x) => typeof x.x === 'number');
    if (bone === undefined) return '';
    bone.x = (bone.x as number) + 1;
    return `bone "${bone.name}" x ${bone.x - 1} → ${bone.x}`;
  };
  const trackedBase = resolve(ROOT, RENDER_BASE_FILE);

  // ⚡ The eight `render_hashes.ts` runs RH01–RH06 read (issue #1128) — four
  // `run`s over the pair and four `base` runs over the gallery's seven, the
  // bulk of this suite's time — each with its own work directory and its own
  // output, none reading what another writes. Their inputs are prepared first
  // (the plants are copies under `work`), the runs go through `inParallel`,
  // and the controls below read the results in the order they always printed.
  // `--jobs 1` runs them one after another before RH01, which is the only
  // thing it changes: when they ran, never what a control saw.
  const movedRoot = plantRoot('moved');
  const movedPlant = plantBones(join(movedRoot, 'gallery', pair[1], 'rig.json'), moveLastX);
  const refusedRoot = plantRoot('refused');
  const refusedPlant = plantBones(join(refusedRoot, 'gallery', pair[0], 'rig.json'), (bones) => {
    const bone = [...bones].reverse().find((x) => typeof x.parent === 'string');
    if (bone === undefined) return '';
    bone.parent = '__render_hashes_no_such_bone';
    return `bone "${bone.name}"'s parent renamed to a bone that does not exist`;
  });
  const freshBase = join(work, 'fresh-base.json');
  const editedBase = join(work, 'hand-edited-base.json');
  if (existsSync(trackedBase)) writeFileSync(editedBase, readFileSync(trackedBase, 'utf8').replace('{\n  "spec"', '{\n "spec"'));
  const baseMovedRoot = join(work, 'base-moved-root');
  const builtInGallery = /[\\/]gallery[\\/][^\\/]+[\\/](build|render|preview\.html)$/;
  cpSync(galleryRoot, join(baseMovedRoot, 'gallery'), { recursive: true, filter: (from) => !builtInGallery.test(from) });
  const baseMovedPlant = plantBones(join(baseMovedRoot, 'gallery', pair[1], 'rig.json'), moveLastX);
  const hashesUnit = (args: string[]): ParallelUnit => ({ argv: [process.execPath, 'tools/render_hashes.ts', ...args], cwd: ROOT, maxBuffer: RENDER_HASHES_MAX_BUFFER });
  // Longest first — the four `base` runs render seven recipes each, the four
  // `run`s two — so the last lane to finish is not a seven-recipe run started late.
  const [wroteRun, checkRun, handRun, baseMovedRun, aRun, bRun, movedRun, refusedRun] = inParallel([
    hashesUnit(['base', '--file', freshBase, '--work', join(work, 'wf')]),
    hashesUnit(['base', '--check', '--work', join(work, 'wk')]),
    hashesUnit(['base', '--check', '--file', editedBase, '--work', join(work, 'wh')]),
    hashesUnit(['base', '--check', '--root', baseMovedRoot, '--work', join(work, 'wbm')]),
    hashesUnit(runArgs('a', join(work, 'wa'))),
    hashesUnit(runArgs('b', join(work, 'w', 'one', 'level', 'deeper', 'wb'))),
    hashesUnit(runArgs('moved', join(work, 'wm'), movedRoot)),
    hashesUnit(runArgs('refused', join(work, 'wr'), refusedRoot)),
  ]);

  // --- RH01: two runs of one recipe set, at two work depths, are byte-identical --
  const a = runRead('a', aRun);
  const b = runRead('b', bRun);
  {
    const probes: string[] = [];
    for (const [label, r] of [['A', a], ['B', b]] as const) {
      if (r.run.status !== 0) probes.push(`run ${label} exited ${r.run.status}: ${r.run.stderr.trim().slice(0, 200)}`);
      if (r.doc === null) probes.push(`run ${label} wrote no readable ${RENDER_HASHES_SPEC} document`);
      for (const row of r.doc?.recipes ?? []) {
        if (row.renderExit !== 0) probes.push(`run ${label}: ${row.name} rendered with exit ${String(row.renderExit)}`);
        if (row.framing === null) probes.push(`run ${label}: ${row.name} recorded no framing box`);
        for (const want of ['render/frames.json', 'extra/setup.png', 'extra/bones/setup-pose.jsonl']) {
          if (!row.files.some((f) => f.path === want)) probes.push(`run ${label}: ${row.name} hashed no ${want}`);
        }
        for (const suffix of ['/geometry.json', '/f0000.png']) {
          if (!row.files.some((f) => f.path.startsWith('render/') && f.path.endsWith(suffix))) probes.push(`run ${label}: ${row.name} hashed no render/…${suffix}`);
        }
      }
    }
    if (a.doc !== null && b.doc !== null && !readFileSync(a.out).equals(readFileSync(b.out))) probes.push('the two documents differ in their bytes');
    const same = runRenderHashes(['compare', a.out, b.out]);
    const last = same.stdout.trim().split('\n').pop() ?? '';
    if (same.status !== 0 || !last.startsWith('IDENTICAL')) probes.push(`compare of the twins exited ${same.status}: ${JSON.stringify(last)}`);
    const files = a.doc?.recipes.reduce((n, r) => n + r.files.length, 0) ?? 0;
    const held = probes.length === 0;
    say(
      'RH01_TWO_RUNS_OF_ONE_RECIPE_SET_AT_TWO_WORK_DEPTHS_RENDER_BYTE_IDENTICAL',
      held,
      probeDetail(
        held,
        probes,
        `${pair.map((n) => `gallery/${n}`).join(' and ')} built and rendered twice, the second work directory four levels ` +
          `deeper: ${existsSync(a.out) ? statSync(a.out).size : 0}-byte documents equal to the byte over ${files} hashed ` +
          `file(s) — frames, sheets, geometry, the sidecar, the setup pose and the bone snapshots — and compare reads ${JSON.stringify(last)}`,
      ),
      'the instrument stands on this: a render that moved between two runs of one commit would make every DIFF across ' +
        'two commits a statement about the run. Step 3 of #380 is gated by it',
    );
  }

  // --- RH02: one bone moved in a spec copy is the one row compare names --
  {
    const probes: string[] = [];
    const target = pair[1];
    const what = movedPlant.what;
    if (movedPlant.failed !== null) probes.push(movedPlant.failed);
    if (what === '') probes.push(`gallery/${target}/rig.json has no bone with a numeric x to move`);
    const moved = runRead('moved', movedRun);
    const run = runRenderHashes(['compare', a.out, moved.out]);
    let named: string[] = [];
    let geometry = 0;
    if (moved.run.status !== 0) probes.push(`the planted run exited ${moved.run.status}: ${moved.run.stderr.trim().slice(0, 200)}`);
    if (run.status !== 1) probes.push(`compare exited ${run.status} over the plant, not 1`);
    if (a.doc !== null && moved.doc !== null) {
      const c = compareRenderHashes(a.doc, moved.doc);
      named = c.differ.map((d) => d.name);
      if (named.length !== 1 || named[0] !== `gallery/${target}`) probes.push(`compare named [${named.join(', ')}], not gallery/${target} alone`);
      const findings = c.differ.flatMap((d) => d.findings);
      geometry = findings.filter((f) => /^render\/.*\/geometry\.json differs:/.test(f)).length;
      if (geometry === 0) probes.push(`no geometry.json is named among ${JSON.stringify(findings.slice(0, 6))}`);
      if (!run.stdout.includes(`DIFF  gallery/${target}`)) probes.push('the printed report does not carry the row\'s DIFF line');
    } else probes.push('a document to compare is missing');
    const held = probes.length === 0;
    say(
      'RH02_ONE_BONE_MOVED_IN_A_SPEC_COPY_IS_THE_ONE_ROW_COMPARE_NAMES',
      held,
      probeDetail(held, probes, `${what} in a copy of gallery/${target}/rig.json, run under --root: compare exits 1 naming ${named.join(', ')} alone, ${geometry} geometry file(s) among what moved`),
      'the smallest edit a refactor could make by mistake, and the row an agent needs to act on it; the twin row staying ' +
        'IDENTICAL is the half that keeps the verdict from passing by making everything noisy',
    );
  }

  // --- RH03: a refused build is its exit code, no render, named against its green twin --
  {
    const probes: string[] = [];
    const target = pair[0];
    const what = refusedPlant.what;
    if (refusedPlant.failed !== null) probes.push(refusedPlant.failed);
    const refused = runRead('refused', refusedRun);
    const row = refused.doc?.recipes.find((r) => r.name === `gallery/${target}`);
    if (refused.run.status !== 0) probes.push(`the run exited ${refused.run.status} over a refusing recipe; a refusal is data, not a failed run`);
    if (row === undefined) probes.push(`the planted document has no row for gallery/${target} — the refusal was dropped`);
    else {
      if (!row.exits.some((e) => e !== 0)) probes.push(`gallery/${target} recorded build exits ${JSON.stringify(row.exits)}; it was planted to refuse`);
      if (row.renderExit !== null || row.framing !== null || row.files.length !== 0) probes.push(`a refused build still recorded render exit ${String(row.renderExit)} and ${row.files.length} file(s)`);
    }
    if (a.doc !== null && refused.doc !== null) {
      const c = compareRenderHashes(a.doc, refused.doc);
      const findings = c.differ.flatMap((d) => d.findings);
      if (c.differ.length !== 1 || c.differ[0].name !== `gallery/${target}`) probes.push(`compare named [${c.differ.map((d) => d.name).join(', ')}], not gallery/${target} alone`);
      for (const want of ['build exit codes [0] in A', 'render exit 0 in A, null in B', 'render/frames.json only in A']) {
        if (!findings.some((f) => f.startsWith(want))) probes.push(`no finding starts ${JSON.stringify(want)}`);
      }
    }
    const held = probes.length === 0;
    say(
      'RH03_A_REFUSED_BUILD_IS_RECORDED_UNRENDERED_AND_NAMED_AGAINST_ITS_GREEN_TWIN',
      held,
      probeDetail(held, probes, `${what} in a copy of gallery/${target}/rig.json: the run exits 0 and records the refusal with no render and no file; compare names the build's exit codes, the render that did not run and every file only the green twin wrote`),
      'a refactor that makes a green row refuse is the loudest regression there is, and an instrument that skipped it ' +
        'would read it as a smaller corpus',
    );
  }

  // --- RH04: a bad input exits 2, by name, and writes nothing --
  {
    const probes: string[] = [];
    const out = join(work, 'bad-input-out.json');
    const emitDoc = join(work, 'emit-doc.json');
    writeFileSync(emitDoc, '{"spec":"emit-hashes/1","recipes":[]}\n');
    const otherRender = join(work, 'other-render.json');
    const otherSet = join(work, 'other-set.json');
    if (a.doc !== null) {
      const copy = JSON.parse(readFileSync(a.out, 'utf8')) as RenderHashesDocument;
      writeFileSync(otherRender, renderHashesText({ ...copy, render: [...copy.render, '--fps', '24'] }));
      copy.recipes[0].commands[0] = [...copy.recipes[0].commands[0], '--profile', 'rig-play'];
      writeFileSync(otherSet, renderHashesText(copy));
    }
    const full = join(work, 'full');
    mkdirSync(full, { recursive: true });
    writeFileSync(join(full, 'left-over'), '');
    const cases: Array<[string, string[], string]> = [
      ['a file that does not exist', ['compare', join(work, 'absent.json'), a.out], 'no such file'],
      ['a document that is not a render-hashes document', ['compare', emitDoc, a.out], `not ${JSON.stringify(RENDER_HASHES_SPEC)}`],
      ['two documents from two different renders', ['compare', a.out, otherRender], 'ran different renders'],
      ['one name standing for two builds', ['compare', a.out, otherSet], 'different recipe sets'],
      ['a work directory that is not fresh', ['run', '--recipes', recipesPath, '--out', out, '--work', full], 'is not empty'],
      ['an unknown command', ['hash'], 'unknown command "hash"'],
    ];
    for (const [label, args, expect] of cases) {
      const run = runRenderHashes(args);
      if (run.status !== 2) probes.push(`${label}: exit ${run.status}, not 2`);
      if (!run.stderr.includes(expect)) probes.push(`${label}: stderr ${JSON.stringify(run.stderr.trim().slice(0, 200))} does not say ${JSON.stringify(expect)}`);
      if (existsSync(out)) {
        probes.push(`${label}: ${basename(out)} was written by a refused run`);
        rmSync(out);
      }
    }
    const held = probes.length === 0;
    say(
      'RH04_A_BAD_INPUT_EXITS_2_BY_NAME_AND_WRITES_NOTHING',
      held,
      probeDetail(held, probes, `${cases.length} refusals, each exit 2 with its sentence and no document written: ${cases.map(([l]) => l).join('; ')}`),
      'exit 2 is the third answer — not IDENTICAL, not DIFF, but "these cannot be compared"; two documents from two ' +
        'different render commands would otherwise read DIFF on every frame and blame the commit',
    );
  }

  const staleLines = (run: ReturnType<typeof runRenderHashes>): string[] => run.stdout.split('\n').filter((l) => l.startsWith('  DIFF') || l.startsWith('  ONLY') || l.startsWith('STALE') || l.startsWith('          '));

  // --- RH05: the tracked base is what `base` writes on this tree, PNGs only --
  {
    const probes: string[] = [];
    const fresh = freshBase;
    const wrote = wroteRun;
    if (wrote.status !== 0) probes.push(`\`${RENDER_BASE_COMMAND} --file …\` exited ${wrote.status}: ${wrote.stderr.trim().slice(0, 300)}`);
    if (!existsSync(trackedBase)) probes.push(`there is no ${RENDER_BASE_FILE}; write it with \`${RENDER_BASE_COMMAND}\``);
    else if (existsSync(fresh) && !readFileSync(fresh).equals(readFileSync(trackedBase))) probes.push(`${RENDER_BASE_FILE} is not byte-identical to a fresh \`${RENDER_BASE_COMMAND}\` on this tree`);
    const doc = existsSync(fresh) ? readRenderHashes(fresh) : null;
    const notPng = doc?.recipes.flatMap((r) => r.files.filter((f) => !f.path.endsWith('.png')).map((f) => `${r.name} ${f.path}`)) ?? [];
    if (notPng.length > 0) probes.push(`the base holds ${notPng.length} file(s) that are not PNGs, e.g. ${notPng[0]} — those carry full doubles off libm`);
    const notPixels = doc?.recipes.flatMap((r) => r.files.filter((f) => f.pixels === undefined || f.sha256 !== undefined || f.size !== undefined).map((f) => `${r.name} ${f.path}`)) ?? [];
    if (notPixels.length > 0) probes.push(`${notPixels.length} base entr(ies) carry file bytes or no pixel hash, e.g. ${notPixels[0]} — the PNG encoder's bytes differ between macOS and Linux (PR #972)`);
    if (doc?.recipes.some((r) => r.framing !== null)) probes.push('the base records a framing box, whose numbers carry full doubles off libm');
    const check = checkRun;
    const verdict = check.stdout.trim().split('\n').pop() ?? '';
    if (check.status !== 0 || !verdict.startsWith('CURRENT')) probes.push(`\`${RENDER_BASE_COMMAND} --check\` exited ${check.status}: ${staleLines(check).join(' | ') || JSON.stringify(verdict)}`);
    const edited = editedBase;
    const hand = handRun;
    if (hand.status !== 1 || !hand.stdout.includes('but not in its bytes') || !staleLines(hand).some((l) => l.startsWith('STALE') && l.includes(`\`${RENDER_BASE_COMMAND} --file ${edited}\``))) {
      probes.push(`a hand-edited copy of the base exited ${hand.status} and printed ${JSON.stringify(staleLines(hand))}, not a STALE naming its bytes and the command`);
    }
    const held = probes.length === 0;
    say(
      'RH05_THE_TRACKED_RENDER_BASE_IS_BYTE_IDENTICAL_TO_WHAT_BASE_WRITES_AND_HOLDS_PIXEL_HASHES_ONLY',
      held,
      probeDetail(
        held,
        probes,
        `${RENDER_BASE_FILE}, ${existsSync(trackedBase) ? statSync(trackedBase).size : 0} bytes over ${doc?.recipes.length ?? 0} gallery row(s) and ` +
          `${doc?.recipes.reduce((n, r) => n + r.files.length, 0) ?? 0} PNG pixel hash(es) with no file bytes and no framing box, equals a fresh \`${RENDER_BASE_COMMAND}\` to the byte and ` +
          `\`--check\` reads ${verdict.split(' ')[0] || 'nothing'}; a copy re-indented by one space reads STALE with exit 1 naming its bytes and the command`,
      ),
      'issue #965: the base CI checks on every run is the half of a render a second machine can be held to — the PNGs\' ' +
        'pixels, which a one-ulp change of every libm result moved by no byte, where every geometry file, sidecar, bone ' +
        'snapshot and framing box moved; and pixels rather than file bytes, because the first Linux run read every gallery ' +
        'PNG\'s bytes differently from the macOS base (PR #972). Written by one command and never by hand, so the file\'s ' +
        'own bytes are the criterion',
    );
  }

  // --- RH06: a gallery render moved on purpose is named with the row and the command --
  {
    const probes: string[] = [];
    const target = pair[1];
    const what = baseMovedPlant.what;
    if (baseMovedPlant.failed !== null) probes.push(baseMovedPlant.failed);
    const check = baseMovedRun;
    const lines = staleLines(check);
    const rows = lines.filter((l) => l.startsWith('  DIFF') || l.startsWith('  ONLY'));
    if (check.status !== 1) probes.push(`\`--check\` over the moved copy exited ${check.status}, not 1: ${check.stderr.trim().slice(0, 200)}`);
    if (rows.length !== 1 || rows[0] !== `  DIFF  gallery/${target}`) probes.push(`the rows named are ${JSON.stringify(rows)}, not gallery/${target} alone`);
    if (!lines.some((l) => /^\s+render\/.*\.png differs:/.test(l))) probes.push('no line names a PNG that moved');
    const last = lines[lines.length - 1] ?? '';
    if (!last.startsWith(`STALE — ${RENDER_BASE_FILE} `) || !last.includes(`\`${RENDER_BASE_COMMAND}\``)) probes.push(`the verdict ${JSON.stringify(last)} does not name ${RENDER_BASE_FILE} and \`${RENDER_BASE_COMMAND}\``);
    const held = probes.length === 0;
    say(
      'RH06_A_GALLERY_RENDER_MOVED_ON_PURPOSE_IS_NAMED_WITH_THE_ROW_AND_THE_REGENERATION_COMMAND',
      held,
      probeDetail(held, probes, `${what} in a copy of the gallery, checked under --root: exit 1, DIFF naming gallery/${target} alone with the PNGs that moved, and a verdict naming ${RENDER_BASE_FILE} and \`${RENDER_BASE_COMMAND}\``),
      'a change that moves a gallery render on purpose is legitimate and must still go red until the base is regenerated ' +
        'in the same change, and the red has to carry the row, the file and the one command',
    );
  }

  // --- RH07: a re-encoded PNG is the same render; a moved pixel is not --
  {
    const probes: string[] = [];
    let figures = '';
    const row = a.doc?.recipes.find((r) => r.files.some((f) => f.path.endsWith('.png')));
    const file = row?.files.find((f) => f.path.endsWith('.png'));
    const onDisk = row === undefined || file === undefined ? null : join(work, 'wa', String(a.doc?.recipes.indexOf(row) ?? 0), file.path);
    if (a.doc === null || row === undefined || file === undefined || onDisk === null || !existsSync(onDisk)) probes.push('run A left no PNG on disk to re-encode');
    else {
      const bytes = readFileSync(onDisk);
      const plate = decodePng(bytes);
      const stride = plate.width * 4 + 1;
      const raw = new Uint8Array(plate.height * stride);
      for (let y = 0; y < plate.height; y++) raw.set(plate.data.subarray(y * plate.width * 4, (y + 1) * plate.width * 4), y * stride + 1);
      const ihdr = new Uint8Array(13);
      new DataView(ihdr.buffer).setUint32(0, plate.width);
      new DataView(ihdr.buffer).setUint32(4, plate.height);
      ihdr[8] = 8;
      ihdr[9] = 6;
      const levelOne = Buffer.concat([PNG_SIGNATURE, pngChunk('IHDR', ihdr), pngChunk('IDAT', new Uint8Array(deflateSync(raw, { level: 1 }))), pngChunk('IEND', new Uint8Array(0))].map((c) => Buffer.from(c)));
      const moved = new Plate(plate.width, plate.height);
      moved.data.set(plate.data);
      moved.data[0] = (moved.data[0] + 1) & 255;
      const reencoded = join(work, 'reencoded.png');
      const movedPath = join(work, 'moved.png');
      writeFileSync(reencoded, levelOne);
      moved.writePng(movedPath);
      const [p0, p1, p2] = [pixelHash(bytes), pixelHash(levelOne), pixelHash(readFileSync(movedPath))];
      if (levelOne.equals(bytes)) probes.push('the level-1 re-encoding wrote the same bytes, so it measured nothing');
      if (p1.sha256 !== p0.sha256) probes.push('re-encoding at deflate level 1 changed the pixel hash');
      if (p2.sha256 === p0.sha256) probes.push('one red channel moved by one left the pixel hash unchanged');
      // The same two plants through `compare`: a document whose PNG bytes differ and pixels agree, and one whose pixels differ.
      const doc = a.doc;
      const plant = (label: string, edit: (f: RenderFile) => RenderFile): { status: number | null; out: string } => {
        const path = join(work, `${label}.json`);
        writeFileSync(path, renderHashesText({ ...doc, recipes: doc.recipes.map((r) => (r.name !== row.name ? r : { ...r, files: r.files.map((f) => (f.path === file.path ? edit(f) : f)) })) }));
        const run = runRenderHashes(['compare', a.out, path]);
        return { status: run.status, out: run.stdout };
      };
      const encoded = plant('encoded', (f) => ({ ...f, size: levelOne.length, sha256: createHash('sha256').update(levelOne).digest('hex'), pixels: p1 }));
      const pixelled = plant('pixelled', (f) => ({ ...f, pixels: p2 }));
      const encodedLast = encoded.out.trim().split('\n').pop() ?? '';
      if (encoded.status !== 0 || !encodedLast.startsWith('IDENTICAL IN PIXELS') || !encoded.out.includes(`  BYTES  ${row.name}`) || !encoded.out.includes(`${file.path}: bytes differ`)) {
        probes.push(`the re-encoded document read exit ${String(encoded.status)} ${JSON.stringify(encodedLast)}, not IDENTICAL IN PIXELS naming ${file.path}`);
      }
      if (pixelled.status !== 1 || !pixelled.out.includes(`${file.path} differs: pixels`)) probes.push(`the moved-pixel document read exit ${String(pixelled.status)}, not a DIFF naming ${file.path}'s pixels`);
      figures =
        `${row.name} ${file.path}: ${bytes.length} bytes at deflate level 9 and ${levelOne.length} at level 1, pixel hash ${p0.sha256.slice(0, 12)} for both; ` +
        `one red channel +1 hashes ${p2.sha256.slice(0, 12)}. Through compare: the re-encoded document reads IDENTICAL IN PIXELS with exit 0 naming the file under BYTES, the moved pixel a DIFF with exit 1`;
    }
    const held = probes.length === 0;
    say(
      'RH07_A_REENCODED_PNG_IS_THE_SAME_RENDER_AND_A_MOVED_PIXEL_IS_NOT',
      held,
      probeDetail(held, probes, figures),
      'PR #972: the first Linux run read every gallery PNG\'s bytes differently from the macOS base on an unmoved renderer. ' +
        'A render is its pixels, so the pixel hash has to be blind to the encoder and sighted for one channel of one ' +
        'pixel, and an encoder-only difference is its own named verdict rather than a DIFF or a silent pass',
    );
  }

  // --- RH08: this suite's units hand back at any --jobs what --jobs 1 does (issue #1128) --
  // The eight runs above went through `inParallel` at this run's --jobs; the
  // controls read only what came back, so the log is the same text at any
  // --jobs exactly when every unit's result is. Held here on five cheap
  // `render_hashes.ts` units of the same kind — three compares, a refusal and
  // an unknown command, each answering differently — run sequentially and at
  // max(2, --jobs): the same status, stdout and stderr, unit for unit, in the
  // units' order. The whole log at --jobs 1, 2 and 4 is the PR's measurement;
  // a second full pass of this suite here would double its cost to say it.
  {
    const probes: string[] = [];
    const parallel = Math.max(2, JOBS);
    const units = [
      ['compare', a.out, b.out],
      ['compare', a.out, join(work, 'moved.json')],
      ['compare', a.out, join(work, 'refused.json')],
      ['compare', join(work, 'absent.json'), a.out],
      ['hash'],
    ].map((args) => hashesUnit(args));
    const one = inParallel(units, 1);
    const many = inParallel(units, parallel);
    const statuses = one.map((r) => String(r.status)).join(' ');
    one.forEach((r, k) => {
      const m = many[k];
      if (m === undefined || m.status !== r.status || m.stdout !== r.stdout || m.stderr !== r.stderr) {
        probes.push(`unit ${k} (${units[k].argv.slice(2, 3).join(' ')}): --jobs 1 read exit ${String(r.status)} over ${r.stdout.length}+${r.stderr.length} character(s), --jobs ${parallel} exit ${String(m?.status)} over ${m?.stdout.length ?? 0}+${m?.stderr.length ?? 0}`);
      }
    });
    if (new Set(one.map((r) => `${r.status}|${r.stdout}|${r.stderr}`)).size !== units.length) probes.push('two of the units answered alike, so an order swapped between them would not be seen');
    const held = probes.length === 0;
    say(
      'RH08_THE_RENDER_HASHES_UNITS_HAND_BACK_AT_ANY_JOBS_WHAT_JOBS_1_HANDS_BACK_IN_THE_UNITS_ORDER',
      held,
      probeDetail(held, probes, `${units.length} render_hashes.ts unit(s), each answering differently (exits ${statuses}), run one after another and max(2, --jobs) at a time: the same status, stdout and stderr, unit for unit, in order`),
      'issue #1128: the units run at --jobs at once and the controls print after every one has finished, so the log is the same text ' +
        'at any --jobs exactly when each unit hands back what it handed back alone, in its own place',
    );
  }

  // --- RH09: render_hashes run by hand removes the work directory it made (issue #1140) --
  // Every run here builds one recipe that refuses, so none renders: the gallery
  // is rendered by the eight units above and nowhere else.
  {
    const parent = join(work, 'rh09');
    const { probes, said } = workDirCases('render_hashes', parent, workDirInputs(join(parent, 'inputs')));
    const held = probes.length === 0;
    say(
      'RH09_RENDER_HASHES_RUN_BY_HAND_REMOVES_THE_WORK_DIRECTORY_IT_MADE_ON_EVERY_EXIT_PATH_UNLESS_KEEP_WORK',
      held,
      probeDetail(held, probes, said),
      'issue #1140: `bun tools/render_hashes.ts base --check`, run by hand without --work, left a 19 MB staged copy of the ' +
        'gallery and its renders under tmpdir() every time; the units above all pass --work, so nothing here saw it',
    );
  }

  // --- RC01–RC05: the core poser behind the seam (issue #968, step 3d of #380) --
  //
  // `rigc render` poses a rigc build through rigc's own core (`src/render_core.ts`)
  // and a Spine export through spine-core, choosing by what the input carries and
  // saying which on its `poser` line. RC01 holds the core poser to spine-core's
  // on every gallery row, every file a render writes and every piece `check`
  // reads; RC02 plants one vertex in a copy of it and reads red on exactly the
  // rows that pose through it; RC03 holds the `poser` line and `--poser`'s
  // refusals; RC04 a self-crossing clip, which the core refuses by name and the render
  // falls back from, named, beside a convex one it cuts through the core; RC08 the
  // concave and inverse clips the core draws, pixel for pixel (issue #964); RC05
  // a numbered series, a HOLE on the public corpus, drawn through the core.
  const coreDigests = new Map<string, Map<string, string>>();
  const spineDigests = new Map<string, Map<string, string>>();
  const galleryBuilds: Array<{ name: string; out: string }> = [];
  {
    const probes: string[] = [];
    const freshPath = join(work, 'fresh-base.json');
    const rows = existsSync(freshPath) ? readRenderHashes(freshPath).recipes : [];
    const width = String(rows.length).length;
    let frames = 0;
    let skinned = '';
    rows.forEach((row, i) => {
      const out = join(work, 'wf', String(i).padStart(width, '0'), 'out');
      const skeleton = join(out, 'skeleton.json');
      const atlas = join(out, 'skeleton.atlas');
      if (!existsSync(skeleton)) {
        probes.push(`${row.name}: no build at ${out}`);
        return;
      }
      galleryBuilds.push({ name: row.name, out });
      const { data, pages } = loadPosable(skeleton, atlas, out);
      const choice = candidatePosers(data, skeleton, atlas, undefined);
      if (choice.core === null) {
        probes.push(`${row.name}: the core poser was not chosen — ${choice.why}`);
        return;
      }
      const core = posedDigests(choice.core, pages, undefined);
      const spine = posedDigests(choice.spine, pages, undefined);
      coreDigests.set(row.name, core);
      spineDigests.set(row.name, spine);
      frames += [...core.keys()].filter((k) => /\/f\d+$/.test(k)).length;
      const diff = digestDifferences(core, spine);
      if (diff.length > 0 || core.size !== spine.size) probes.push(`${row.name}: the core and spine-core posers differ on ${diff.join(', ') || `the roster (${core.size} against ${spine.size})`}`);
      // `--skin`, once: the named default skin through `underSkin` against `setSkin`.
      const skin = data.defaultSkin?.name;
      if (i === 0 && skin !== undefined) {
        const named = digestDifferences(posedDigests(choice.core, pages, skin), posedDigests(choice.spine, pages, skin));
        if (named.length > 0) probes.push(`${row.name} under skin "${skin}": the posers differ on ${named.join(', ')}`);
        skinned = `${row.name} again under skin "${skin}"`;
      }
    });
    if (rows.length === 0) probes.push('RH05 built no gallery row, so nothing was rendered both ways');
    const held = probes.length === 0;
    say(
      'RC01_EVERY_GALLERY_ROW_POSES_THROUGH_THE_CORE_IDENTICAL_TO_SPINE_CORE_IN_EVERY_FILE_AND_PIECE',
      held,
      probeDetail(
        held,
        probes,
        `${coreDigests.size} gallery row(s), each built by RH05 and chosen for the core by its skeleton.model.json, drawn through the core poser and ` +
          `through spine-core: the framing box, ${frames} frame(s)' pixels, every contact sheet, geometry file and bone snapshot set, the setup ` +
          `pose, and the texture-carrying pieces of the setup and of the animation first by name identical on both — and ${skinned || 'no row under a named skin'}`,
      ),
      'issue #968: step 3 of #380 switches the render to the core, and the gate is the same renders, bit-identical — ' +
        'a poser that drew one pixel differently would move every check score measured through it',
    );
  }

  {
    const probes: string[] = [];
    const reds: string[] = [];
    let blind = '';
    for (const { name, out } of galleryBuilds) {
      const skeleton = join(out, 'skeleton.json');
      const atlas = join(out, 'skeleton.atlas');
      const { data, pages } = loadPosable(skeleton, atlas, out);
      const box = framingViewport(data, 256);
      if (box === null) {
        probes.push(`${name} framed to nothing`);
        continue;
      }
      const planted = candidatePosers(data, skeleton, atlas, undefined, shiftedCorePoser(3 / box.scale));
      const theirs = coreDigests.get(name);
      const moved = planted.core === null || theirs === undefined ? [] : digestDifferences(posedDigests(planted.core, pages, undefined), theirs, 1000);
      if (moved.length === 0) probes.push(`${name}: the planted core poser drew what the core poser draws`);
      else reds.push(`${name} (${moved.length})`);
    }
    // A build with its model document taken away poses through spine-core, which the plant cannot reach.
    const first = galleryBuilds[0];
    if (first !== undefined) {
      // A sibling of the build, so the atlas's relative page paths still resolve.
      const copy = join(dirname(first.out), 'rc02-no-model');
      cpSync(first.out, copy, { recursive: true });
      rmSync(join(copy, MODEL_DOCUMENT_FILE));
      const { data, pages } = loadPosable(join(copy, 'skeleton.json'), join(copy, 'skeleton.atlas'), copy);
      const planted = candidatePosers(data, join(copy, 'skeleton.json'), join(copy, 'skeleton.atlas'), undefined, shiftedCorePoser(1000));
      const spine = spineDigests.get(first.name);
      if (planted.core !== null) probes.push(`${first.name} without its ${MODEL_DOCUMENT_FILE} still chose the core poser`);
      else if (spine !== undefined) {
        const drawn = throughPoser(planted, (poser) => posedDigests(poser, pages, undefined));
        const differ = digestDifferences(drawn.value, spine);
        if (drawn.poser !== 'spine' || differ.length > 0) probes.push(`${first.name} without its model document drew through ${drawn.poser} and differs on ${differ.join(', ') || 'nothing'}`);
        else blind = `${first.name} with its ${MODEL_DOCUMENT_FILE} removed poses through spine-core and stays identical under the plant`;
      }
    }
    const held = probes.length === 0 && reds.length === galleryBuilds.length && blind !== '';
    say(
      'RC02_ONE_VERTEX_PLANTED_IN_A_COPY_OF_THE_CORE_POSER_IS_RED_ON_EXACTLY_THE_ROWS_THAT_POSE_THROUGH_IT',
      held,
      probeDetail(
        held,
        probes,
        `vertex 0 of the first piece of every posed moment moved three pixels right in a copy of the core poser: red on ${reds.length} of ` +
          `${galleryBuilds.length} gallery row(s) — ${reds.join(', ')} digest(s) moved — and ${blind}`,
      ),
      'RC01 reads identical, which a poser that was never consulted would read too; the plant is what shows the renders ' +
        'go through the core, and the row without a model document what shows the choice routes by the input',
    );
  }

  {
    const probes: string[] = [];
    const seen: string[] = [];
    const first = galleryBuilds[0];
    if (first === undefined) probes.push('no gallery build to render');
    else {
      const render = (candidate: string, label: string, extra: string[] = []): { run: ReturnType<typeof runCli>; dir: string } => {
        const dir = join(work, `rc03-${label}`);
        return { run: runCli(['render', '--candidate', candidate, '--out', dir, ...extra]), dir };
      };
      const auto = render(first.out, 'auto');
      const autoLine = poserLine(auto.run.stdout);
      if (auto.run.status !== 0 || autoLine !== `rigc core — ${join(first.out, MODEL_DOCUMENT_FILE)}`) probes.push(`a rigc build rendered with exit ${auto.run.status} and poser line ${JSON.stringify(autoLine)}`);
      const spine = render(first.out, 'spine', ['--poser', 'spine']);
      const spineLine = poserLine(spine.run.stdout);
      if (spine.run.status !== 0 || spineLine !== 'spine-core — --poser spine') probes.push(`--poser spine rendered with exit ${spine.run.status} and poser line ${JSON.stringify(spineLine)}`);
      const differ = digestDifferences(dirDigests(auto.dir), dirDigests(spine.dir));
      if (differ.length > 0 || dirDigests(auto.dir).size === 0) probes.push(`the core render and the --poser spine render differ on ${differ.join(', ') || 'nothing — and wrote nothing'}`);
      seen.push(JSON.stringify(autoLine.split(' — ')[0]), JSON.stringify(spineLine));
      const bare = join(dirname(first.out), 'rc03-no-model');
      cpSync(first.out, bare, { recursive: true });
      rmSync(join(bare, MODEL_DOCUMENT_FILE));
      const fallback = render(bare, 'bare');
      const bareLine = poserLine(fallback.run.stdout);
      if (fallback.run.status !== 0 || !bareLine.startsWith(`spine-core — no ${MODEL_DOCUMENT_FILE} beside `)) probes.push(`a build without its model document rendered with exit ${fallback.run.status} and poser line ${JSON.stringify(bareLine)}`);
      seen.push(JSON.stringify(bareLine.split(' beside ')[0]));
      const forced = render(bare, 'forced', ['--poser', 'core']);
      if (forced.run.status !== 2 || !forced.run.stderr.includes(`rigc render: --poser core: no ${MODEL_DOCUMENT_FILE} beside `) || existsSync(forced.dir)) {
        probes.push(`--poser core on a build without its model document exited ${forced.run.status}, wrote ${existsSync(forced.dir) ? 'a directory' : 'nothing'} and said ${JSON.stringify(forced.run.stderr.trim().split('\n')[0])}`);
      }
      const bogus = render(first.out, 'bogus', ['--poser', 'bogus']);
      if (bogus.run.status !== 2 || !bogus.run.stderr.includes('--poser "bogus": known posers are core, spine')) probes.push(`--poser bogus exited ${bogus.run.status}: ${JSON.stringify(bogus.run.stderr.trim().split('\n')[0])}`);
      // A model document from another build: its rosters are not the skeleton's.
      const stale = join(dirname(first.out), 'rc03-stale');
      cpSync(first.out, stale, { recursive: true });
      const modelPath = join(stale, MODEL_DOCUMENT_FILE);
      const model = JSON.parse(readFileSync(modelPath, 'utf8')) as { animations: Array<{ name: string }>; editorOrder?: { animations: string[] } };
      if (model.animations.length > 0) {
        // A document consistent in itself (issue #1026: its editor order names the renamed animation too), and another build's.
        const was = model.animations[0].name;
        model.animations[0].name = `${was}-renamed`;
        if (model.editorOrder !== undefined) model.editorOrder.animations = model.editorOrder.animations.map((n) => (n === was ? `${was}-renamed` : n));
        writeFileSync(modelPath, `${JSON.stringify(model, null, 2)}\n`);
        const staleRun = render(stale, 'stale');
        const staleLine = poserLine(staleRun.run.stdout);
        if (staleRun.run.status !== 0 || !staleLine.includes('does not describe') || !staleLine.includes('the animations (names or durations) differ')) probes.push(`a model document from another build rendered with poser line ${JSON.stringify(staleLine)}`);
        else seen.push(JSON.stringify(`…${staleLine.slice(staleLine.indexOf(': the animations'))}`));
      }
      const forcedFirst = forced.run.stderr.trim().split('\n')[0];
      seen.push(`--poser core there: exit 2 "${forcedFirst.slice(0, forcedFirst.indexOf(' beside ') < 0 ? 60 : forcedFirst.indexOf(' beside '))} …"`);
    }
    const held = probes.length === 0;
    say(
      'RC03_THE_RENDER_NAMES_ITS_POSER_AND_WHY_AND_POSER_CORE_ON_AN_INPUT_THAT_CANNOT_CARRY_IT_IS_REFUSED',
      held,
      probeDetail(held, probes, `poser lines read ${seen.join(', ')}; the core render and --poser spine write byte-identical directories; --poser bogus refused naming the posers`),
      'issue #968: two posers behind one seam are two opinions about one pose, so which one drew a frame set has to be ' +
        'said where the run is read — a fallback nobody can see is the silent second opinion the seam exists to prevent',
    );
  }

  {
    const probes: string[] = [];
    let figures = '';
    // A bowtie: edges 0 and 2 cross. The core draws a concave or inverse clip since issue #964 (RC08), and refuses one that is not simple.
    const concave = writePolygonClipProbe([-2, -2, 2, 2, 2, -2, -2, 2]);
    const convex = writePolygonClipProbe(CLIP_PROBE_POLYGON);
    for (const [label, probe] of [['self-crossing', concave], ['convex', convex]] as const) {
      if (probe.status !== 0) probes.push(`the ${label} clip probe did not build: ${probe.stderr.trim().split('\n')[0]}`);
    }
    if (probes.length === 0) {
      const run = (outDir: string, label: string, extra: string[] = []): { run: ReturnType<typeof runCli>; dir: string } => {
        const dir = join(work, `rc04-${label}`);
        return { run: runCli(['render', '--candidate', outDir, '--geometry', '--out', dir, ...extra]), dir };
      };
      const auto = run(concave.dirs.outDir, 'concave');
      const line = poserLine(auto.run.stdout);
      if (auto.run.status !== 0 || !line.startsWith('spine-core — the core refused this input: ') || !line.includes('slot "mask" starts clip "mask"') || !line.includes('cross or touch')) {
        probes.push(`the self-crossing clip rendered with exit ${auto.run.status} and poser line ${JSON.stringify(line)}`);
      }
      const spine = run(concave.dirs.outDir, 'concave-spine', ['--poser', 'spine']);
      const differ = digestDifferences(dirDigests(auto.dir), dirDigests(spine.dir));
      if (differ.length > 0) probes.push(`the fallback render and --poser spine differ on ${differ.join(', ')}`);
      const forced = run(concave.dirs.outDir, 'concave-core', ['--poser', 'core']);
      if (forced.run.status !== 2 || !forced.run.stderr.includes('--poser core: the core refused this input: ') || !forced.run.stderr.includes('slot "mask"') || existsSync(forced.dir)) {
        probes.push(`--poser core on the self-crossing clip exited ${forced.run.status} and said ${JSON.stringify(forced.run.stderr.trim().split('\n')[0])}`);
      }
      const cut = run(convex.dirs.outDir, 'convex');
      const cutSpine = run(convex.dirs.outDir, 'convex-spine', ['--poser', 'spine']);
      const cutLine = poserLine(cut.run.stdout);
      const cutDiffer = digestDifferences(dirDigests(cut.dir), dirDigests(cutSpine.dir));
      if (cut.run.status !== 0 || !cutLine.startsWith('rigc core — ') || cutDiffer.length > 0) probes.push(`the convex clip rendered through ${JSON.stringify(cutLine)} and differs from spine-core on ${cutDiffer.join(', ') || 'nothing'}`);
      // The convex clip does cut: a render with the clip slot hidden still clips, so compare against a probe's `block` drawn whole.
      const posable = loadPosable(join(convex.dirs.outDir, 'skeleton.json'), join(convex.dirs.outDir, 'skeleton.atlas'), convex.dirs.outDir);
      const core = candidatePosers(posable.data, join(convex.dirs.outDir, 'skeleton.json'), join(convex.dirs.outDir, 'skeleton.atlas'), undefined).core;
      const pieces = core === null ? [] : sampleSetupPose(core)[0].pieces;
      const block = pieces.find((p) => p.slot === 'block');
      if (block === undefined || block.kind !== 'mesh') probes.push(`the convex clip left "block" as ${block?.kind ?? 'nothing'} through the core, not the cut mesh the clipper returns`);
      figures =
        `a bowtie clip (edges 0 and 2 cross) renders through spine-core with the poser line ${JSON.stringify(line.slice(0, line.indexOf(', and ') < 0 ? 80 : line.indexOf(', and ')))}…, ` +
        `byte-identical to --poser spine, and --poser core on it exits 2 naming slot "mask"; the square clip cuts "block" into ${block?.kind === 'mesh' ? block.triangles.length / 3 : 0} ` +
        'triangle(s) through the core, every file identical to spine-core';
    }
    for (const probe of [concave, convex]) rmSync(probe.dirs.dir, { recursive: true, force: true });
    const held = probes.length === 0;
    say(
      'RC04_A_SELF_CROSSING_CLIP_IS_REFUSED_BY_THE_CORE_BY_NAME_AND_THE_RENDER_FALLS_BACK_SAYING_SO',
      held,
      probeDetail(held, probes, figures),
      'issue #964: the core draws a concave or inverse clip through a decomposition of its own (RC08), but the runtime\'s ' +
        'coverage of a polygon that is not simple is its own triangulation\'s — a self-overlapping fan read an area that is ' +
        'neither its even-odd nor its non-zero fill. The core refuses it rather than guess, and a render must neither draw a ' +
        'guessed clip nor fall back without saying so',
    );
  }

  {
    const probes: string[] = [];
    let figures = '';
    const first = galleryBuilds[0];
    if (first === undefined) probes.push('no gallery build to edit');
    else {
      // A sibling of the build, so the atlas's relative page paths still resolve; the model is copied unedited.
      const edited = join(dirname(first.out), 'rc06-edited');
      cpSync(first.out, edited, { recursive: true });
      const skeletonPath = join(edited, 'skeleton.json');
      const skeleton = JSON.parse(readFileSync(skeletonPath, 'utf8')) as { bones: Array<Record<string, unknown>> };
      const bone = skeleton.bones.find((b) => b.parent !== undefined) ?? skeleton.bones[0];
      bone.x = (typeof bone.x === 'number' ? bone.x : 0) + 7;
      writeFileSync(skeletonPath, JSON.stringify(skeleton, null, 2));
      const found = createHash('sha256').update(readFileSync(skeletonPath)).digest('hex');
      const recorded = (JSON.parse(readFileSync(join(edited, MODEL_DOCUMENT_FILE), 'utf8')) as { spine: { sha256: string } }).spine.sha256;
      const render = (label: string, extra: string[] = []): { run: ReturnType<typeof runCli>; dir: string } => {
        const dir = join(work, `rc06-${label}`);
        return { run: runCli(['render', '--candidate', edited, '--out', dir, ...extra]), dir };
      };
      const auto = render('auto');
      const line = poserLine(auto.run.stdout);
      if (auto.run.status !== 0 || !line.startsWith('spine-core — the core refused ') || !line.includes(`is not the skeleton.json`) || !line.includes(found) || !line.includes(recorded)) {
        probes.push(`an edited skeleton.json beside its build's document rendered with exit ${auto.run.status} and poser line ${JSON.stringify(line)}`);
      }
      const spine = render('spine', ['--poser', 'spine']);
      const differ = digestDifferences(dirDigests(auto.dir), dirDigests(spine.dir));
      if (differ.length > 0) probes.push(`the fallback and --poser spine differ on ${differ.join(', ')}`);
      const unedited = join(work, 'rc06-unedited');
      runCli(['render', '--candidate', first.out, '--out', unedited]);
      if (digestDifferences(dirDigests(auto.dir), dirDigests(unedited)).length === 0) probes.push(`bone "${String(bone.name)}" moved 7 units and the frames did not move, so the fallback was not shown to draw the edited file`);
      const forced = render('core', ['--poser', 'core']);
      if (forced.run.status !== 2 || !forced.run.stderr.includes('--poser core: the core refused ') || !forced.run.stderr.includes('is not the skeleton.json') || existsSync(forced.dir)) {
        probes.push(`--poser core on the edited pair exited ${forced.run.status} and said ${JSON.stringify(forced.run.stderr.trim().split('\n')[0])}`);
      }
      figures =
        `bone "${String(bone.name)}" x +7 in a copy of ${first.name}'s skeleton.json, its ${MODEL_DOCUMENT_FILE} unedited: the file hashes to ${found.slice(0, 12)}… where the document records ${recorded.slice(0, 12)}…, ` +
        'the render poses it through spine-core naming both digests, byte-identical to --poser spine and moved from the unedited build\'s frames, and --poser core exits 2 by name';
    }
    const held = probes.length === 0;
    say(
      'RC06_A_SKELETON_JSON_EDITED_AFTER_THE_BUILD_IS_POSED_THROUGH_SPINE_CORE_NAMING_THE_DIGESTS',
      held,
      probeDetail(held, probes, figures),
      'issue #968: the pair and the document are one build output, and the render drew an edited Spine file from the document it was built with — the build\'s rig, exit 0, where RF89/RF91/RF93 expect the file\'s own refusal. The digest is the binding and the fallback is named',
    );
  }

  {
    // RC07 — a bone the posed skin leaves unposed: `arm` skin-required and named by no skin the render poses,
    // `hand` below it (not skin-required, so the runtime's flag reads it active), and a two-bone ik over both
    // that writes into their zero matrices. Measured: spine-core leaves `hand`'s b and d at -0 (rotationY
    // -179.99999734), the core at +0 (rotationY 0) until issue #979, which applies an ik naming an inactive bone
    // from the frame a fresh skeleton holds; a one-bone ik on `hand` left spine-core's at zeros and the core's at
    // NaN until the same issue. Both now agree to the sign of every zero, and the -0 is still there for the seam to
    // replace: it writes every unposed bone as the zero transform (`inactiveBoneSnapshot`).
    const probes: string[] = [];
    let figures = '';
    const makeProbe = (label: string, ik: string[]): { dirs: ProbeDirs; status: number | null; stderr: string } => {
      const dirs = writeProbeRig({
        bones: [
          { name: 'root' },
          { name: 'mid', parent: 'root', x: 3, length: 5 },
          { name: 'tgt', parent: 'root', x: 20, y: 9 },
          { name: 'arm', parent: 'mid', x: 10, y: 4, rotation: 30, length: 8, skin: true },
          { name: 'hand', parent: 'arm', x: 8, length: 4 },
        ],
        slots: [{ name: 'block', bone: 'root', attachment: 'block' }, { name: 'marker', bone: 'hand', attachment: 'marker' }],
        skins: { default: { block: { block: { image: 'block.png' } } }, extra: { attachments: { marker: { marker: { image: 'marker.png' } } }, bones: ['arm'] } },
        constraints: [{ type: 'ik', name: `ik-${label}`, bones: ik, target: 'tgt' }],
      });
      const motionPath = join(dirs.dir, 'probe.motion.json');
      writeFileSync(motionPath, `${JSON.stringify({ spec: 'rigc-motion/1', archetype: 'static_probe', cut: 'static_probe', easings: {}, animations: { spin: { duration: 1, loop: false, tracks: [{ bone: 'tgt', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 1, v: [170] }] }] } } }, null, 2)}\n`);
      const build = runCli(['build', '--rig', dirs.rigPath, '--motion', motionPath, '--images', dirs.dir, '--out', dirs.outDir, '--copy-images']);
      return { dirs, status: build.status, stderr: build.stderr };
    };
    const zero = (b: BoneSnapshot | undefined): boolean => b !== undefined && [b.a, b.b, b.c, b.d, b.worldX, b.worldY, b.rotationX, b.rotationY, b.scaleX, b.scaleY].every((v) => Object.is(v, 0));
    const read: string[] = [];
    for (const [label, ik] of [['two-bone', ['arm', 'hand']], ['one-bone', ['hand']]] as const) {
      const probe = makeProbe(label, [...ik]);
      if (probe.status !== 0) {
        probes.push(`the ${label} probe did not build: ${probe.stderr.trim().split('\n')[0]}`);
        continue;
      }
      const out = probe.dirs.outDir;
      const { data } = loadPosable(join(out, 'skeleton.json'), join(out, 'skeleton.atlas'), out);
      const choice = candidatePosers(data, join(out, 'skeleton.json'), join(out, 'skeleton.atlas'), undefined);
      if (choice.core === null) {
        probes.push(`the ${label} probe did not choose the core: ${choice.why}`);
        continue;
      }
      // What each runtime holds for `hand` under no skin, before the seam's rule: the reason it exists.
      const sk = new Skeleton(data);
      sk.setupPose();
      sk.update(0);
      sk.updateWorldTransform(Physics.reset);
      const spineHand = sk.findBone('hand')?.appliedPose;
      const coreHand = poseRawSetup(underSkin(readModel(readFileSync(join(out, MODEL_DOCUMENT_FILE), 'utf8')), 'default')).bones.find((b) => b.name === 'hand');
      const sign = (v: number | undefined): string => (v === undefined ? '?' : Object.is(v, -0) ? '-0' : String(v));
      const held = `spine-core b ${sign(spineHand?.b)}, core b ${sign(coreHand?.b)}`;
      const agree = spineHand !== undefined && coreHand !== undefined && [spineHand.a, spineHand.b, spineHand.c, spineHand.d].every((v, i) => Object.is(v, [coreHand.a, coreHand.b, coreHand.c, coreHand.d][i]));
      // Since issue #979 both probes' runtimes agree on a fresh skeleton, the sign of every zero included; the two-bone probe still leaves a -0 in hand's b, which the snapshot would read as rotationY -179.99999734 — the value the seam's zero snapshot exists to replace.
      if (!agree) probes.push(`the ${label} probe's runtimes differ on hand's matrix (${held}) — issue #979 made them agree`);
      if (label === 'two-bone' && !Object.is(spineHand?.b, -0)) probes.push(`the two-bone probe left hand's b at ${sign(spineHand?.b)}, not -0, so the zero snapshot has nothing to replace`);
      const bones = (poser: Poser): Array<BoneSnapshot[] | null> => sampleAnimation(poser, 'spin', PROTOCOL_FPS, { bones: true }).map((f) => f.bones ?? null);
      const a = bones(choice.core);
      const b = bones(choice.spine);
      if (JSON.stringify(a.map((f) => f?.map((x) => [x.name, ...Object.values(x).slice(1).map((v) => (Object.is(v, -0) ? '-0' : v))]))) !== JSON.stringify(b.map((f) => f?.map((x) => [x.name, ...Object.values(x).slice(1).map((v) => (Object.is(v, -0) ? '-0' : v))])))) {
        probes.push(`the ${label} probe's bone snapshots differ between the posers`);
      }
      if (!a.every((f) => zero(f?.find((x) => x.name === 'hand')) && zero(f?.find((x) => x.name === 'arm')))) probes.push(`the ${label} probe's unposed bones are not the zero snapshot in every frame`);
      if (a.every((f) => zero(f?.find((x) => x.name === 'mid')))) probes.push(`the ${label} probe's posed bone "mid" was zeroed too`);
      const auto = runCli(['render', '--candidate', out, '--geometry', '--out', join(work, `rc07-${label}`)]);
      const spine = runCli(['render', '--candidate', out, '--geometry', '--out', join(work, `rc07-${label}-spine`), '--poser', 'spine']);
      const line = poserLine(auto.stdout);
      const differ = digestDifferences(dirDigests(join(work, `rc07-${label}`)), dirDigests(join(work, `rc07-${label}-spine`)));
      if (auto.status !== 0 || spine.status !== 0 || !line.startsWith('rigc core — ') || differ.length > 0) probes.push(`the ${label} probe rendered with exits ${auto.status}/${spine.status}, poser line ${JSON.stringify(line)}, differing on ${differ.join(', ') || 'nothing'}`);
      read.push(`${label} ik (${held})`);
      rmSync(probe.dirs.dir, { recursive: true, force: true });
    }
    figures =
      `a skin-required "arm" no posed skin names and its child "hand" (flagged active, never posed), under ${read.join('; ')} — both probes' runtimes agreeing to the sign of every zero since issue #979, the two-bone probe's -0 left for the seam to replace: both posers write the zero snapshot for ` +
      'the two unposed bones in every frame and the posed ones as posed, and `render --geometry` through the core is byte-identical to --poser spine';
    const held = probes.length === 0 && read.length === 2;
    say(
      'RC07_A_BONE_THE_POSED_SKIN_LEAVES_UNPOSED_IS_THE_ZERO_SNAPSHOT_IN_BOTH_POSERS',
      held,
      probeDetail(held, probes, figures),
      'issue #968, the private corpus: two rigs read 508 bone rotations of 179.99999734 through spine-core and 0 through the core, every pixel equal — the sign of a zero in an unposed bone\'s matrix, which a constraint over it wrote. A value neither runtime poses is defined by the seam, not relayed from one of them. Issue #979 made both iks agree on a fresh skeleton; the two-bone ik names an inactive bone, and sample after sample what the runtime writes there depends on the pass before, which the snapshot does not relay',
    );
  }

  {
    // RC08 — issue #964: the concave and inverse clips the core draws, pixel for pixel. Each probe is posed through the core and through
    // spine-core and drawn at two sizes: every frame, sheet, geometry file and bone set identical. The rasteriser samples a clipped
    // triangle at its SOURCE triangle's affine UV (`Mesh.source`), so the core's decomposition and the runtime's draw the same pixels.
    // The plant: the core poser with region 0 of each clip's plan dropped, red on every probe the core decomposes.
    const probes: string[] = [];
    let figures = '';
    const notch = [-30, -30, 30, -30, 30, 30, 0, 0, -30, 30];
    const star = [0, 40, 9, 12, 38, 12, 15, -5, 24, -38, 0, -16, -24, -38, -15, -5, -38, 12, -9, 12];
    const cases: Array<[string, number[], { inverse?: boolean; convex?: boolean; rotation?: number; scale?: number }, boolean]> = [
      ['a notched square', notch, {}, true],
      ['the notch turned 33° and scaled 1.37', notch, { rotation: 33, scale: 1.37 }, true],
      ['an L turned −71° and scaled 0.63', [-30, -30, 30, -30, 30, 0, 0, 0, 0, 30, -30, 30], { rotation: -71, scale: 0.63 }, true],
      ['a ten-point star turned 17.5° and scaled 1.9', star, { rotation: 17.5, scale: 1.9 }, true],
      ['a concave polygon with a collinear vertex', [-30, -30, 0, -30, 30, -30, 30, 30, 0, 0, -30, 30], {}, true],
      ['an inverse notch turned 29° and scaled 0.8', notch, { inverse: true, rotation: 29, scale: 0.8 }, true],
      ['a notch under convex: true', notch, { convex: true }, false],
      ['a convex square with a repeated vertex', [-30, -30, 30, -30, 30, -30, 30, 30, -30, 30], {}, false],
    ];
    const dropped = (modelText: string, atlasText: string, where: string, skeleton: { path: string; bytes: Uint8Array }): Poser =>
      corePoser(modelText, atlasText, where, skeleton, (shape, v, t, uv) => clipThrough(shape, v, t, uv, clipTriangles, { dropRegion: 0 }));
    let frames = 0;
    let red = 0;
    let decomposed = 0;
    let unmapped = 0;
    for (const [label, polygon, flags, cutsIntoPieces] of cases) {
      const probe = writeClipPixelProbe(polygon, flags);
      try {
        if (probe.status !== 0) {
          probes.push(`${label}: the probe did not build: ${probe.stderr.trim().split('\n')[0]}`);
          continue;
        }
        const skeleton = join(probe.outDir, 'skeleton.json');
        const atlas = join(probe.outDir, 'skeleton.atlas');
        const { data, pages } = loadPosable(skeleton, atlas, probe.outDir);
        const choice = candidatePosers(data, skeleton, atlas, undefined);
        if (choice.core === null) {
          probes.push(`${label}: the core poser was not chosen — ${choice.why}`);
          continue;
        }
        // The texture-carrying piece LISTS differ by construction (each side's own decomposition); what they draw is compared as pixels,
        // re-seated on the probe's own atlas through the drawing's coordinates (`substituteTexture`, the source map's art UVs included).
        const substitution = textureSubstitutionFromText(readFileSync(atlas, 'utf8'), probe.outDir);
        const withSubstitute = new Map([...pages, ...substitution.pages]);
        const substituted = (poser: Poser, side: number): string[] => {
          const viewport = framingViewport(poser, side);
          if (viewport === null) return ['no viewport'];
          return sampleAnimation(poser, 'slide', PROTOCOL_FPS, { texture: true }).map((f) =>
            createHash('sha256').update(renderFrame(substituteTexture(f, substitution).frame, withSubstitute, viewport, BACKGROUND).data).digest('hex'),
          );
        };
        for (const side of [128, 700]) {
          const core = posedDigests(choice.core, pages, undefined, side);
          const spine = posedDigests(choice.spine, pages, undefined, side);
          frames += [...core.keys()].filter((k) => /\/f\d+$/.test(k)).length;
          const diff = digestDifferences(core, spine).filter((k) => !k.startsWith('texture/'));
          if (diff.length > 0 || core.size !== spine.size) probes.push(`${label} at ${side} px: the core and spine-core renders differ on ${diff.join(', ') || 'the roster'}`);
          const a = substituted(choice.core, side);
          const b = substituted(choice.spine, side);
          const moved = a.filter((h, i) => h !== b[i]).length;
          if (moved > 0 || a.length !== b.length) probes.push(`${label} at ${side} px: ${moved} of ${a.length} texture-substituted frame(s) differ between the posers`);
        }
        if (label === 'a notched square') {
          // The second plant: the source map stripped from both posers' pieces — each clipped triangle sampled at its own float32 corners, the
          // rasteriser before issue #964's decision. The two decompositions must then show, or the probe could not see what the source map fixes.
          const stripped = (poser: Poser): Poser => {
            const strip = (posed: Posed): Posed => ({ ...posed, pieces: (draw) => posed.pieces(draw).map((p) => (p.kind === 'mesh' ? { ...p, source: undefined } : p)) });
            return { ...poser, setup: (skin) => strip(poser.setup(skin)), animation: (name, skin, fps, count, visit) => poser.animation(name, skin, fps, count, (i, posed) => visit(i, strip(posed))) };
          };
          const without = digestDifferences(posedDigests(stripped(choice.core), pages, undefined, 700), posedDigests(stripped(choice.spine), pages, undefined, 700), 99).filter((k) => /\/f\d+$/.test(k));
          if (without.length === 0) probes.push(`${label}: with the source map stripped from both posers the renders still read identical, so the probe cannot see the decomposition`);
          else unmapped = without.length;
        }
        if (cutsIntoPieces) {
          decomposed++;
          const planted = candidatePosers(data, skeleton, atlas, undefined, dropped).core;
          if (planted === null) probes.push(`${label}: the planted core poser was not chosen`);
          else if (digestDifferences(posedDigests(planted, pages, undefined, 128), posedDigests(choice.spine, pages, undefined, 128)).length > 0) red++;
          else probes.push(`${label}: region 0 of the plan dropped and the render read identical, so the probe held nothing`);
        }
      } catch (err) {
        probes.push(`${label}: ${(err as Error).message}`);
      } finally {
        rmSync(probe.dir, { recursive: true, force: true });
      }
    }
    figures =
      `${cases.length} clip probes (${cases.map((c) => c[0]).join('; ')}), each posed through the core and through spine-core at 128 and 700 px: ` +
      `${frames} frames and every sheet, geometry file, bone set and setup pose identical, and every frame re-seated through the texture substitution identical; region 0 of the plan dropped red on ${red} of the ${decomposed} the core decomposes; the source map stripped from both posers' pieces red on ${unmapped} frame(s) of the notched square at 700 px`;
    const held = probes.length === 0;
    say(
      'RC08_A_CONCAVE_OR_INVERSE_CLIP_DRAWS_THROUGH_THE_CORE_PIXEL_IDENTICAL_TO_SPINE_CORE_AND_A_DROPPED_PIECE_IS_RED',
      held,
      probeDetail(held, probes, figures),
      'issue #964: the runtime\'s triangle list under a concave or inverse clip is its own decomposition and is not reproduced. The render samples a ' +
        'clipped triangle at its source triangle\'s affine UV, so any decomposition that covers the same area draws the same pixels — ' +
        'measured before that change at up to 50 pixels one level off per frame set, and the reference itself moved as much when the same polygon was spelled from another vertex',
    );
  }

  {
    // RC42–RC44 — issue #1180: what a render holds is bounded by the rig, not by how much of it is posed. Each is a COUNT the tree
    // reads off the posers it builds, never a resident size (a shared machine's resident size is not a reading). RC42: no animation's
    // framing frames are read once the next animation is sampled, so the framing holds one set at a time; the plant hands it every set
    // at once (the walk before #1180). RC43: posing every frame a second time through one core poser adds no page-UV or triangle
    // array to what its pieces hold — they are the rig's, not the frames'; the plant copies both into every piece (before #1180). RC44: the
    // core poser's walk is never more than one pose ahead of the frame being drawn; the plant posts the whole series first (before
    // #1180). Every plant leaves every digest RC01 read unmoved — which is why the counts, and not the pixels, are what can see them.
    const probes42: string[] = [];
    const probes43: string[] = [];
    const probes44: string[] = [];
    const read42: string[] = [];
    const read43: string[] = [];
    const read44: string[] = [];
    const holdEverySet: FramingSets = (sample, animations) => animations.map(sample);
    /** `poser` with every piece's world vertices counted when read after the set they belong to was released — the next animation sampled. */
    const releasing = (poser: Poser): { poser: Poser; lateReads: () => number } => {
      let generation = 0;
      let late = 0;
      const watched = (world: number[], born: number): number[] =>
        new Proxy(world, {
          get(target, key, receiver) {
            if (generation !== born && typeof key === 'string' && (key === 'length' || /^\d+$/.test(key))) late++;
            return Reflect.get(target, key, receiver) as unknown;
          },
        });
      const wrap = (posed: Posed, born: number): Posed => ({ ...posed, pieces: (draw) => posed.pieces(draw).map((p) => ({ ...p, world: watched(p.world, born) })) });
      return {
        poser: {
          ...poser,
          setup: (skin) => wrap(poser.setup(skin), ++generation),
          animation: (name, skin, fps, count, visit) => {
            const born = ++generation;
            poser.animation(name, skin, fps, count, (i, posed) => visit(i, wrap(posed, born)));
          },
        },
        lateReads: () => late,
      };
    };
    /** The core poser's pieces as they were before #1180: both arrays computed or copied afresh for every piece. */
    const freshArrays = (): PieceArrays => ({
      uvs: (found) => (found.art === null ? regionPageUvs(found.found.region, found.found.page) : meshPageUvs(found.found.region, found.found.page, found.art)),
      triangles: (drawn) => [...drawn.triangles],
    });
    /** A walk counted: how many poses it has posed (one `events` reading per pose of a walk that does not loop) ahead of the frame drawn. */
    const counted = (inner: CoreRawWalk, ahead: { most: number }): CoreRawWalk => (doc, animation, steps, plant, visit) => {
      let walked = 0;
      inner(doc, animation, steps, { ...plant, events: (keys, last, t, round) => {
        walked++;
        return eventsFired(keys, last, t, round);
      } }, (pose, i) => {
        ahead.most = Math.max(ahead.most, walked - i);
        visit(pose, i);
      });
    };
    // The series posted whole before the first frame is drawn, under the render's own physics clock (issue #1380), so the plant differs from the tree in what it holds and in nothing it poses.
    const postedFirst: CoreRawWalk = (doc, animation, steps, plant, visit) => {
      const series: RawPose[] = [];
      poseRawAnimationEach(doc, animation, steps, plant, 'animation', (pose) => series.push(pose), physicsClockStep);
      series.forEach((pose, i) => visit(pose, i));
    };
    /** Distinct arrays of one piece field over every frame of `sets`, and the pieces holding one. */
    const arrayCount = (sets: Iterable<Frame[]>, field: 'uvs' | 'triangles'): { pieces: number; arrays: number } => {
      const arrays = new Set<unknown>();
      let pieces = 0;
      for (const frames of sets) {
        for (const frame of frames) {
          for (const p of frame.pieces) {
            const held = field === 'uvs' ? p.uvs : p.kind === 'mesh' ? p.triangles : undefined;
            if (held === undefined) continue;
            pieces++;
            arrays.add(held);
          }
        }
      }
      return { pieces, arrays: arrays.size };
    };
    for (const { name, out } of galleryBuilds) {
      try {
        const skeleton = join(out, 'skeleton.json');
        const atlas = join(out, 'skeleton.atlas');
        const { data, pages } = loadPosable(skeleton, atlas, out);
        const choice = candidatePosers(data, skeleton, atlas, undefined);
        if (choice.core === null) {
          probes42.push(`${name}: the core poser was not chosen — ${choice.why}`);
          continue;
        }
        const reference = coreDigests.get(name);
        if (choice.core.animations.length >= 2) {
          for (const [label, poser] of [['the core', choice.core], ['spine-core', choice.spine]] as const) {
            const roster = choice.rosterOf(poser);
            const plain = JSON.stringify(framingViewport(poser, 256, undefined, roster));
            const tree = releasing(poser);
            const kept = JSON.stringify(framingViewport(tree.poser, 256, undefined, roster));
            const plant = releasing(poser);
            const held = JSON.stringify(framingViewport(plant.poser, 256, undefined, roster, holdEverySet));
            if (kept !== plain || held !== plain) probes42.push(`${name} through ${label}: the framing moved — ${plain} plain, ${kept} counted, ${held} under the plant`);
            if (tree.lateReads() !== 0) probes42.push(`${name} through ${label}: ${tree.lateReads()} read(s) of a frame set after the next animation was sampled`);
            if (plant.lateReads() === 0) probes42.push(`${name} through ${label}: every set held at once (the plant) read nothing late, so the count cannot see the release`);
            else read42.push(`${name} via ${label} ${tree.lateReads()} late, plant ${plant.lateReads()}`);
          }
        }
        const make = (plants: CorePoserPlants): MakeCorePoser => (modelText, atlasText, where, sk) => corePoser(modelText, atlasText, where, sk, clipThrough, plants);
        const fresh = candidatePosers(data, skeleton, atlas, undefined, make({ arrays: freshArrays })).core;
        if (fresh === null) {
          probes43.push(`${name}: the planted core poser was not chosen`);
          continue;
        }
        // One pass is a render's frames and its framing's; the second poses the same frames again through the same poser. What a
        // second pass adds is what posing more adds — nothing, when the arrays are the rig's; a pass's worth, when they are the frames'.
        const pass = (poser: Poser): Frame[][] => [...sampleAll(poser, PROTOCOL_FPS).values(), ...poser.animations.map((a) => sampleAnimation(poser, a.name, FRAMING_FPS, { unclipped: true }))];
        const treeOnce = pass(choice.core);
        const treeTwice = [...treeOnce, ...pass(choice.core)];
        const freshOnce = pass(fresh);
        const freshTwice = [...freshOnce, ...pass(fresh)];
        for (const field of ['uvs', 'triangles'] as const) {
          const once = arrayCount(treeOnce, field);
          const twice = arrayCount(treeTwice, field);
          const plantOnce = arrayCount(freshOnce, field);
          const plantTwice = arrayCount(freshTwice, field);
          if (once.pieces === 0) continue;
          if (twice.arrays !== once.arrays) probes43.push(`${name}: posing the frames a second time took the ${field} arrays from ${once.arrays} to ${twice.arrays}`);
          if (plantTwice.arrays <= plantOnce.arrays) probes43.push(`${name}: a fresh ${field} array in every piece (the plant) counted ${plantOnce.arrays} then ${plantTwice.arrays}, so the count cannot see it`);
          else read43.push(`${name} ${field} ${once.arrays} array(s) over ${once.pieces} piece(s) and ${twice.arrays} after a second pass, plant ${plantOnce.arrays} then ${plantTwice.arrays}`);
        }
        const freshDigests = posedDigests(fresh, pages, undefined);
        if (reference === undefined || digestDifferences(reference, freshDigests).length > 0) probes43.push(`${name}: fresh arrays moved ${reference === undefined ? 'a render RC01 did not read' : digestDifferences(reference, freshDigests).join(', ')}`);
        const tree44 = { most: 0 };
        const plant44 = { most: 0 };
        const walkedTree = candidatePosers(data, skeleton, atlas, undefined, make({ walk: counted(CORE_RAW_WALK, tree44) })).core;
        const walkedPlant = candidatePosers(data, skeleton, atlas, undefined, make({ walk: counted(postedFirst, plant44) })).core;
        if (walkedTree === null || walkedPlant === null) {
          probes44.push(`${name}: a counted core poser was not chosen`);
          continue;
        }
        const treeDigests = posedDigests(walkedTree, pages, undefined);
        const plantDigests = posedDigests(walkedPlant, pages, undefined);
        for (const [label, digests] of [['the counted walk', treeDigests], ['the posted-first walk', plantDigests]] as const) {
          const moved = reference === undefined ? ['a render RC01 did not read'] : digestDifferences(reference, digests);
          if (moved.length > 0) probes44.push(`${name}: ${label} moved ${moved.join(', ')}`);
        }
        if (tree44.most !== 1) probes44.push(`${name}: the walk was ${tree44.most} pose(s) ahead of the frame drawn, not 1`);
        if (plant44.most <= 1) probes44.push(`${name}: the series posted first (the plant) was ${plant44.most} pose(s) ahead, so the count cannot see it`);
        else read44.push(`${name} ${tree44.most} ahead, plant ${plant44.most}`);
      } catch (err) {
        probes42.push(`${name}: ${(err as Error).message}`);
      }
    }
    if (read42.length === 0) probes42.push('no gallery build with two animations was framed');
    if (read43.length === 0) probes43.push('no gallery build was counted');
    if (read44.length === 0) probes44.push('no gallery build was walked');
    const held42 = probes42.length === 0;
    say(
      'RC42_THE_FRAMING_READS_NO_ANIMATION_S_FRAMES_ONCE_THE_NEXT_IS_SAMPLED_AND_HOLDING_EVERY_SET_IS_RED',
      held42,
      probeDetail(held42, probes42, `the framing of every gallery build with two or more animations, through both posers, the same viewport counted and planted: ${read42.join('; ')}`),
      'issue #1180: the framing held every animation at 60 fps at once — on the production rig the core poser rendered highest, 961 MiB of retained heap ' +
        'at its high-water against 293 under spine-core. A box is a minimum and a maximum, so each set is read whole and released',
    );
    const held43 = probes43.length === 0;
    say(
      'RC43_THE_CORE_POSER_S_PIECES_HOLD_NO_NEW_UV_OR_TRIANGLE_ARRAY_WHEN_MORE_FRAMES_ARE_POSED_AND_A_COPY_PER_PIECE_IS_RED',
      held43,
      probeDetail(held43, probes43, `every gallery build, every animation at the protocol rate and the framing rate, posed twice through one poser: ${read43.join('; ')}; every render digest RC01 read unmoved under the plant`),
      'issue #1180: a fresh copy of both arrays in every piece of every frame was 535 MiB of the production rig\'s framing heap, where spine-core\'s ' +
        'pieces hold the attachment\'s own arrays; the count is the bound, since the pixels are the same either way',
    );
    const held44 = probes44.length === 0;
    say(
      'RC44_THE_CORE_POSER_S_WALK_IS_ONE_POSE_AHEAD_OF_THE_FRAME_DRAWN_AND_POSTING_THE_SERIES_FIRST_IS_RED',
      held44,
      probeDetail(held44, probes44, `every gallery build, every animation: ${read44.join('; ')}; every render digest RC01 read unmoved under both walks`),
      'issue #1180: the walk posed an animation\'s whole series before the first frame was drawn — 153 MiB retained for the longest animation of the ' +
        'production rig at the framing rate; drawn as posed, one pose is held',
    );
  }

  {
    const probes: string[] = [];
    let figures = '';
    const series = writeSeriesProbe();
    const build = runCli(['build', '--rig', series.dirs.rigPath, '--motion', series.motionPath, '--images', series.dirs.dir, '--out', series.dirs.outDir, '--copy-images']);
    if (build.status !== 0) probes.push(`the series probe did not build: ${build.stderr.trim().split('\n')[0]}`);
    else {
      const core = runCli(['render', '--candidate', series.dirs.outDir, '--geometry', '--out', join(work, 'rc05-core')]);
      runCli(['render', '--candidate', series.dirs.outDir, '--geometry', '--out', join(work, 'rc05-spine'), '--poser', 'spine']);
      const line = poserLine(core.stdout);
      const a = dirDigests(join(work, 'rc05-core'));
      const differ = digestDifferences(a, dirDigests(join(work, 'rc05-spine')));
      if (core.status !== 0 || !line.startsWith('rigc core — ')) probes.push(`the series probe rendered with exit ${core.status} and poser line ${JSON.stringify(line)}`);
      if (differ.length > 0) probes.push(`the core and spine-core renders of the series differ on ${differ.join(', ')}`);
      const frames = [...a.keys()].filter((k) => k.endsWith('.png') && !k.endsWith('contact.png'));
      const distinct = new Set(frames.map((k) => a.get(k))).size;
      if (distinct < SERIES_COUNT) probes.push(`the series drew ${distinct} distinct frame(s), fewer than its ${SERIES_COUNT} images — the frames did not step`);
      figures = `a ${SERIES_COUNT}-frame series keyed to loop: ${frames.length} frame(s), ${distinct} distinct pictures, every file identical through the core and spine-core`;
    }
    rmSync(series.dirs.dir, { recursive: true, force: true });
    const held = probes.length === 0;
    say(
      'RC05_A_NUMBERED_SERIES_DRAWS_THROUGH_THE_CORE_FRAME_FOR_FRAME_AS_SPINE_CORE_DRAWS_IT',
      held,
      probeDetail(held, probes, figures),
      'issue #967 left a sequence a HOLE on the public corpus (no row carries one); the render reads each frame\'s region ' +
        'and page off it, so the probe is what puts that path under the gate',
    );
  }
  // --- RC09: the guide's `--poser` row lists the reasons the probes print, and no other (issue #996) --
  //
  // The reasons a render falls back to spine-core are composed from dozens of
  // `CoreInputError` sites whose words are built deeper still, with no
  // enumeration behind them — deriving the set from the code would be a table
  // kept by hand in a parser's clothes. So the probes are the set: one input
  // per reason, rendered through the CLI, the `poser` line read off it (off the
  // `--poser core` refusal where the auto path cannot print it), and the row
  // held to them both ways — a probe whose line the row names nothing of is
  // red, and so is a reason the row lists that no probe printed.
  {
    const probes: string[] = [];
    let figures = '';
    const guide = readFileSync(join(ROOT, 'docs', 'AUTHORING.md'), 'utf8');
    const read = poserRowReasons(guide);
    if (read.problem !== null) probes.push(read.problem);
    const base = writeProbeRig();
    const motionPath = join(base.dir, 'probe.motion.json');
    writeFileSync(motionPath, `${JSON.stringify(SLIDE_MOTION, null, 2)}\n`);
    const built = runCli(['build', '--rig', base.rigPath, '--motion', motionPath, '--images', base.dir, '--out', base.outDir, '--copy-images']);
    const extra: ProbeDirs[] = [];
    /** A rig over the base probe's art, built beside it, or null with the refusal recorded. */
    const buildOver = (label: string, rig: Record<string, unknown>, motion: unknown = SLIDE_MOTION): string | null => {
      const dirs = writeProbeRig(rig);
      extra.push(dirs);
      const m = join(dirs.dir, 'probe.motion.json');
      writeFileSync(m, `${JSON.stringify(motion, null, 2)}\n`);
      const b = runCli(['build', '--rig', dirs.rigPath, '--motion', m, '--images', dirs.dir, '--out', dirs.outDir, '--copy-images']);
      if (b.status !== 0) {
        probes.push(`the ${label} probe did not build: ${b.stderr.trim().split('\n')[0]}`);
        return null;
      }
      return dirs.outDir;
    };
    /** A copy of the base build beside it, `edit` applied to the copy. */
    const copyOf = (label: string, edit: (dir: string) => void): string => {
      const dir = join(base.dir, `rc09-${label}`);
      cpSync(base.outDir, dir, { recursive: true });
      edit(dir);
      return dir;
    };
    const printed: Array<{ label: string; line: string }> = [];
    const drawnByCore: string[] = [];
    let catchAll = { label: 'unreadable-document', line: '(not rendered)' };
    const renderLine = (label: string, candidate: string, args: string[] = []): string => {
      const out = join(work, `rc09-${label}`);
      const run = runCli(['render', '--candidate', candidate, '--out', out, ...args]);
      const line = poserLine(run.stdout);
      if (run.status !== 0 || !line.startsWith('spine-core — ')) probes.push(`the ${label} probe rendered with exit ${run.status} and poser line ${JSON.stringify(line)}${run.status === 0 ? '' : `: ${run.stderr.trim().split('\n')[0]}`}`);
      return line;
    };
    if (built.status !== 0) probes.push(`the base probe did not build: ${built.stderr.trim().split('\n')[0]}`);
    else {
      const bare = copyOf('no-model', (dir) => rmSync(join(dir, MODEL_DOCUMENT_FILE)));
      printed.push({ label: 'no-model-document', line: renderLine('no-model', bare) });
      const away = join(base.dir, 'rc09-atlas-away');
      mkdirSync(away, { recursive: true });
      for (const f of readdirSync(base.outDir)) if (f === 'skeleton.atlas' || f.endsWith('.png')) cpSync(join(base.outDir, f), join(away, f));
      printed.push({ label: 'atlas-elsewhere', line: renderLine('atlas-away', join(base.outDir, 'skeleton.json'), ['--atlas', join(away, 'skeleton.atlas')]) });
      const stale = copyOf('stale', (dir) => {
        const model = JSON.parse(readFileSync(join(dir, MODEL_DOCUMENT_FILE), 'utf8')) as { animations: Array<{ name: string }>; editorOrder?: { animations: string[] } };
        // A document consistent in itself (issue #1026: its editor order names the renamed animation too), and another build's.
        const was = model.animations[0].name;
        model.animations[0].name = `${was}-renamed`;
        if (model.editorOrder !== undefined) model.editorOrder.animations = model.editorOrder.animations.map((n) => (n === was ? `${was}-renamed` : n));
        writeFileSync(join(dir, MODEL_DOCUMENT_FILE), `${JSON.stringify(model, null, 2)}\n`);
      });
      printed.push({ label: 'another-build', line: renderLine('stale', stale) });
      const edited = copyOf('edited', (dir) => {
        const skeleton = JSON.parse(readFileSync(join(dir, 'skeleton.json'), 'utf8')) as { bones: Array<Record<string, unknown>> };
        skeleton.bones[skeleton.bones.length - 1].x = 7;
        writeFileSync(join(dir, 'skeleton.json'), JSON.stringify(skeleton, null, 2));
      });
      printed.push({ label: 'edited-skeleton', line: renderLine('edited', edited) });
      const crossing = writePolygonClipProbe([-2, -2, 2, 2, 2, -2, -2, 2]);
      extra.push(crossing.dirs);
      if (crossing.status !== 0) probes.push(`the self-crossing clip probe did not build: ${crossing.stderr.trim().split('\n')[0]}`);
      else printed.push({ label: 'self-crossing-clip', line: renderLine('crossing', crossing.dirs.outDir) });
      // Issue #1051: the two inputs whose reasons the row listed until the core posed them — a default skin naming a skin-required
      // bone, and skins with no default one — are drawn by the core now, so they are held to that rather than listed: the first's
      // poser line is the core's, and the second stops at "there is nothing to draw" under the auto path and under --poser core alike.
      const named = buildOver('default-skin-names', {
        bones: [{ name: 'root' }, { name: 'block', parent: 'root', x: 0, y: 0, length: 12 }, { name: 'extra', parent: 'root', x: 3, length: 4, skin: true }],
        skins: { default: { attachments: { block: { block: { image: 'block.png' } }, marker: { marker: { image: 'marker.png' } } }, bones: ['extra'] } },
      });
      if (named !== null) {
        const run = runCli(['render', '--candidate', named, '--out', join(work, 'rc09-default-names')]);
        const line = poserLine(run.stdout);
        if (run.status !== 0 || !line.startsWith('rigc core — ')) probes.push(`the default-skin-names probe rendered with exit ${run.status} and poser line ${JSON.stringify(line)}, not through the core (issue #1051)`);
        else drawnByCore.push('a default skin naming a skin-required bone: rigc core');
      }
      const skinless = buildOver('no-default-skin', { skins: { patch: { block: { block: { image: 'block.png' } }, marker: { marker: { image: 'marker.png' } } } } });
      if (skinless !== null) {
        for (const args of [[], ['--poser', 'core']]) {
          const out = join(work, `rc09-no-default${args.length}`);
          const run = runCli(['render', '--candidate', skinless, '--out', out, ...args]);
          if (run.status !== 2 || !run.stderr.includes('there is nothing to draw') || existsSync(out)) probes.push(`the no-default-skin probe ${args.join(' ') || '(auto)'} rendered with exit ${run.status}, not "there is nothing to draw": ${JSON.stringify(run.stderr.trim().split('\n')[0])}`);
        }
        drawnByCore.push('skins and no default one: "there is nothing to draw" under the auto path and --poser core alike');
      }
      // CC15's shape through the CLI: transform "w" writes into the inactive "arm", transform "r" reads "hand" below it onto the posed "leaf".
      const leak = buildOver(
        'history-leak',
        {
          bones: [
            { name: 'root' }, { name: 'block', parent: 'root', x: 0, y: 0, length: 12 }, { name: 'mid', parent: 'root', x: 3, rotation: 10 },
            { name: 't', parent: 'root', x: 30, y: 20, rotation: 15 }, { name: 'leaf', parent: 'root', x: -6, y: 5, rotation: 20, length: 6 },
            { name: 'arm', parent: 'mid', x: 10, y: 4, rotation: 30, length: 8, skin: true }, { name: 'hand', parent: 'arm', x: 8, y: -1, rotation: -25, length: 4 },
          ],
          slots: [{ name: 'block', bone: 'leaf', attachment: 'block' }, { name: 'marker', bone: 'block', attachment: 'marker' }],
          constraints: [
            { type: 'transform', name: 'w', bones: ['arm'], source: 't', mixX: 0.5, mixY: 0.5, properties: { x: { to: { x: {} } }, y: { to: { y: {} } } } },
            { type: 'transform', name: 'r', bones: ['leaf'], source: 'hand', mixX: 1, mixY: 1, mixRotate: 1, properties: { x: { to: { x: {} } }, y: { to: { y: {} } }, rotate: { to: { rotate: {} } } } },
          ],
          skins: { default: { block: { block: { image: 'block.png' } }, marker: { marker: { image: 'marker.png' } } }, extra: { bones: ['arm'], attachments: {} } },
        },
        {
          ...SLIDE_MOTION,
          animations: {
            a: {
              duration: 1, loop: false,
              tracks: [
                { bone: 't', property: 'translatex', keys: [{ t: 0, v: [0] }, { t: 1, v: [-40] }] },
                { bone: 'mid', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 1, v: [-150] }] },
              ],
            },
          },
        },
      );
      if (leak !== null) printed.push({ label: 'history-dependent-read', line: renderLine('leak', leak) });
      printed.push({ label: '--poser spine', line: renderLine('forced-spine', base.outDir, ['--poser', 'spine']) });
      const unreadable = copyOf('unreadable', (dir) => writeFileSync(join(dir, MODEL_DOCUMENT_FILE), '{ not json'));
      catchAll = { label: 'unreadable-document', line: renderLine('unreadable', unreadable) };
    }
    const faults = poserReasonFaults(read.reasons, read.other, printed, catchAll);
    probes.push(...faults);
    // Planted, each way. Every listed item dropped from the row in turn must turn it red; and the row's retired
    // clause — the core refusing a clip "that is not strictly convex" — added back as an item must turn it red too.
    const withItems = (items: string[]): string => {
      const open = read.row.indexOf(POSER_REASONS_OPEN) + POSER_REASONS_OPEN.length;
      const close = read.row.indexOf(POSER_REASONS_CLOSE, open);
      return guide.replace(read.row, `${read.row.slice(0, open)}${items.join(' · ')}${read.row.slice(close)}`);
    };
    const quiet: string[] = [];
    read.items.forEach((_, i) => {
      const planted = poserRowReasons(withItems(read.items.filter((__, j) => j !== i)));
      if (poserReasonFaults(planted.reasons, planted.other, printed, catchAll).length === 0) quiet.push(JSON.stringify(read.reasons[i]));
    });
    if (quiet.length > 0) probes.push(`the row with ${quiet.join(', ')} dropped still held — a probe's line matches another listed reason, so the item is not held`);
    const retired = poserRowReasons(withItems([...read.items, '`is not strictly convex` (a clip polygon the core used to refuse)']));
    const retiredFaults = poserReasonFaults(retired.reasons, retired.other, printed, catchAll);
    if (retiredFaults.length === 0) probes.push('the row with the retired "is not strictly convex" added back still held');
    figures =
      `${printed.length} probe(s) rendered through the CLI, each falling back to spine-core, and the two inputs issue #1051 took off the list held to the core (${drawnByCore.join('; ')}), ` +
      `against the row's ${read.reasons.length} listed reason(s) [${read.reasons.join(' | ')}] and its catch-all ${JSON.stringify(read.other)}, which the unreadable document's line carries alone; ` +
      `planted: each of the ${read.items.length} item(s) dropped in turn is red, and the retired "is not strictly convex" added back is red (${retiredFaults[0] ?? ''})`;
    rmSync(base.dir, { recursive: true, force: true });
    for (const dirs of extra) rmSync(dirs.dir, { recursive: true, force: true });
    const held = probes.length === 0;
    say(
      'RC09_THE_GUIDES_POSER_ROW_LISTS_EVERY_FALLBACK_REASON_A_PROBE_PRINTS_AND_NO_OTHER',
      held,
      probeDetail(held, probes, figures),
      'issue #996: the row said the core refuses "a clip polygon that is not strictly convex or an inverse clip" for as long as ' +
        'it took #982 to draw both, and left out three refusals the render prints — one stale sentence found by reading, where ' +
        'the only list that cannot go stale is one read off the lines themselves',
    );
  }

  // --- RC10: a build drawn with its atlas removed (issue #1016) --
  //
  // Every gallery row RH05 built, its `skeleton.atlas` moved away for the run:
  // the core poser handed no atlas text and the page images loaded by the names
  // the document's `pages` states draws every file RC01 digested through the
  // core with the atlas present. Two plants on the first row: the document with
  // its pages dropped (a `/1` document) is refused by name where there is no
  // atlas, and posed through the atlas as before where there is; one region's
  // `x` moved in the document moves the picture where there is no atlas, and
  // beside the atlas is refused naming the region, the render falling back to
  // spine-core rather than drawing it.
  {
    const probes: string[] = [];
    let figures = '';
    let frames = 0;
    let rows = 0;
    const modelOf = (out: string): string => readFileSync(join(out, MODEL_DOCUMENT_FILE), 'utf8');
    const skeletonOf = (out: string): { path: string; bytes: Uint8Array } => ({ path: join(out, 'skeleton.json'), bytes: readFileSync(join(out, 'skeleton.json')) });
    const pagesOf = (out: string, modelText: string): Map<string, Plate> => new Map((readModel(modelText).pages ?? []).map((page) => [page.name, readPlate(join(out, page.name))] as const));
    const refusalOf = (run: () => unknown): string => {
      try {
        run();
        return '';
      } catch (err) {
        return err instanceof CoreInputError ? err.message : `not a CoreInputError: ${(err as Error).message}`;
      }
    };
    let dropped = '';
    let moved = '';
    for (const [i, { name, out }] of galleryBuilds.entries()) {
      const atlasPath = join(out, 'skeleton.atlas');
      const away = join(out, 'skeleton.atlas.away');
      const withAtlas = coreDigests.get(name);
      if (withAtlas === undefined) {
        probes.push(`${name}: RC01 holds no core digests for it`);
        continue;
      }
      copyFileSync(atlasPath, away);
      rmSync(atlasPath);
      try {
        const modelText = modelOf(out);
        let digests = new Map<string, string>();
        const refused = refusalOf(() => {
          digests = posedDigests(corePoser(modelText, '', join(out, MODEL_DOCUMENT_FILE), skeletonOf(out)), pagesOf(out, modelText), undefined);
        });
        if (refused !== '') probes.push(`${name}: with the atlas removed the core refused it — ${refused}`);
        const diff = digestDifferences(digests, withAtlas);
        if (diff.length > 0 || digests.size !== withAtlas.size) probes.push(`${name}: drawn with the atlas removed, it differs on ${diff.join(', ') || `the roster (${digests.size} against ${withAtlas.size})`}`);
        rows += 1;
        frames += [...digests.keys()].filter((k) => /\/f\d+$/.test(k)).length;
        if (i === 0) {
          // The row's own document as rigc-compiled/1 (`withoutPages`: since issue #1026 its stage, editor order and page flags go too, which /1 does not have).
          const unpaged = withoutPages(modelText) ?? '';
          dropped = refusalOf(() => corePoser(unpaged, '', join(out, MODEL_DOCUMENT_FILE), skeletonOf(out)));
          if (!dropped.includes('rigc-compiled/1') || !dropped.includes('pages section') || !dropped.includes('no atlas was given')) probes.push(`${name}: a document with its pages dropped and no atlas read ${JSON.stringify(dropped)}, not the by-name refusal`);
          const shifted = JSON.parse(modelText) as { pages: Array<{ regions: Array<{ x: number }> }> };
          shifted.pages[0].regions[0].x += 1;
          const shiftedText = `${JSON.stringify(shifted, null, 2)}\n`;
          let shiftedDigests = new Map<string, string>();
          const shiftRefused = refusalOf(() => {
            shiftedDigests = posedDigests(corePoser(shiftedText, '', join(out, MODEL_DOCUMENT_FILE), skeletonOf(out)), pagesOf(out, shiftedText), undefined);
          });
          if (shiftRefused !== '') probes.push(`${name}: one region's x moved, drawn with no atlas, was refused — ${shiftRefused}`);
          const movedKeys = digestDifferences(shiftedDigests, withAtlas, 1000);
          if (!movedKeys.some((k) => /\/f\d+$/.test(k))) probes.push(`${name}: one region's x moved in the document, drawn with no atlas, moved no frame — the pages were not what was drawn from`);
          moved = `${movedKeys.length} digest(s) moved with no atlas`;
        }
      } finally {
        copyFileSync(away, atlasPath);
        rmSync(away);
      }
      if (i === 0) {
        // The same two plants beside the atlas, through the render's own choice.
        const { data, pages } = loadPosable(join(out, 'skeleton.json'), atlasPath, out);
        const swap = (edit: (text: string) => string) => (modelText: string, atlasText: string, where: string, skeleton: { path: string; bytes: Uint8Array }): Poser => corePoser(edit(modelText), atlasText, where, skeleton);
        const unpage = (text: string): string => withoutPages(text) ?? '';
        const v1 = candidatePosers(data, join(out, 'skeleton.json'), atlasPath, undefined, swap(unpage));
        if (v1.core === null) probes.push(`${name}: a /1 document beside its atlas was not posed by the core — ${v1.why}`);
        else {
          const diff = digestDifferences(posedDigests(v1.core, pages, undefined), withAtlas);
          if (diff.length > 0) probes.push(`${name}: a /1 document drawn through its atlas differs on ${diff.join(', ')}`);
        }
        const shift = (text: string): string => {
          const doc = JSON.parse(text) as { pages: Array<{ name: string; regions: Array<{ name: string; x: number }> }> };
          doc.pages[0].regions[0].x += 1;
          return `${JSON.stringify(doc, null, 2)}\n`;
        };
        const beside = candidatePosers(data, join(out, 'skeleton.json'), atlasPath, undefined, swap(shift));
        const region = JSON.stringify(readModel(modelOf(out)).pages?.[0]?.regions[0]?.name ?? '');
        if (beside.core !== null || !beside.why.includes('is not the one it was written beside') || !beside.why.includes(`region ${region}: x is`)) probes.push(`${name}: a moved x beside the atlas read core ${beside.core === null ? 'refused' : 'chosen'} — ${beside.why}`);
        const throughSpine = throughPoser(beside, () => 0);
        if (throughSpine.poser !== 'spine') probes.push(`${name}: the moved x was drawn through ${throughSpine.poser}, not spine-core`);
        const said = (text: string, from: string): string => text.slice(Math.max(0, text.indexOf(from)), Math.max(0, text.indexOf(from)) + 170);
        figures = `; on ${name}: a document with its pages dropped (\`rigc-compiled/1\`) and no atlas is refused — "…${said(dropped, 'is a rigc-compiled/1')}…" — and beside its atlas is posed through it, identical; one region's x moved by 1 in \`pages\` drawn with no atlas moves the picture (${moved}), and beside the atlas is refused — "…${said(beside.why, 'is not the one')}…" — and drawn by spine-core`;
      }
    }
    if (rows === 0) probes.push('RC01 left no gallery build to draw without its atlas');
    const held = probes.length === 0;
    say(
      'RC10_A_BUILD_DRAWS_WITH_ITS_ATLAS_REMOVED_PIXEL_IDENTICAL_AND_A_DOCUMENT_WITHOUT_PAGES_IS_REFUSED_BY_NAME',
      held,
      probeDetail(held, probes, `${rows} gallery row(s), each with skeleton.atlas moved away, drawn by the core from \`pages\` alone with the page images loaded by the names it states: the framing box, ${frames} frame(s)' pixels, every contact sheet, geometry file and bone snapshot set, the setup pose and the texture-carrying pieces identical to RC01's core digests with the atlas present${figures}`),
      'issue #1016: the model document is the build\'s own record and the core its reader, and the one thing the core still took from a file in another format was where the pixels are. A placement the core read and drew wrong would be a wrong picture rather than a refusal, so the plants are a moved number and a missing section',
    );
  }
  // --- CH01–CH03: `check` poses its candidate through `render`'s poser choice (issue #968's follow-up) --
  //
  // `rigc check` chooses the candidate's poser exactly as `render` does
  // (`candidatePosers` over the candidate's files, one choice per run) and names
  // it on a `poser` line, in `check.json`'s `poser` and in the pictures'
  // `frames.json`. CH01 holds a check through the core to the same check
  // through spine-core on every gallery row — every report line but the poser
  // line, the whole `check.json` but its `poser`, and every picture — and plants
  // a copy of the core poser that drops one drawn piece, red on every row;
  // CH02 holds the poser named, and an edited `skeleton.json` beside its
  // unedited document falling back to spine-core naming both digests; CH03 a
  // candidate with no model document, and one handed over as text, through
  // spine-core by name.
  {
    const probes: string[] = [];
    const reds: string[] = [];
    let figures = '';
    /** One in-process check of `out` against `frames`, its pictures written to `pics`: the report, its lines, its JSON, and every picture's digest. */
    const checkOnce = (
      out: string,
      frames: string,
      pics: string,
      poser: 'core' | 'spine',
      make?: (modelText: string, atlasText: string, where: string, skeleton: { path: string; bytes: Uint8Array }) => Poser,
    ): { report: CheckReport; lines: string[]; json: string; pictures: Map<string, string>; sidecar: string } => {
      const skeleton = join(out, 'skeleton.json');
      const atlas = join(out, 'skeleton.atlas');
      const plates = new CheckPlates({ allFrames: false });
      const report = checkAgainstFrames({
        skeletonText: readFileSync(skeleton, 'utf8'),
        atlasText: readFileSync(atlas, 'utf8'),
        atlasDir: out,
        framesDir: frames,
        labels: { skeleton, atlas },
        candidatePaths: { skeleton, atlas },
        poser,
        plates,
        ...(make === undefined ? {} : { makeCorePoser: make }),
      });
      writeCheckPictures(pics, report, plates, { allFrames: false });
      const pictures = dirDigests(pics);
      const sidecarPath = join(pics, FRAMES_SIDECAR);
      const sidecar = existsSync(sidecarPath) ? readFileSync(sidecarPath, 'utf8') : '';
      pictures.delete(FRAMES_SIDECAR);
      return { report, lines: checkLines(report), json: `${JSON.stringify(report, null, 2)}\n`, pictures, sidecar };
    };
    /** Where two checks of one row differ, the poser they name set aside — `[]` when the two are the same check. */
    const checkDifferences = (a: ReturnType<typeof checkOnce>, b: ReturnType<typeof checkOnce>): string[] => {
      const out: string[] = [];
      const unnamed = (lines: string[]): string[] => lines.filter((l) => !l.startsWith('  poser      '));
      const la = unnamed(a.lines);
      const lb = unnamed(b.lines);
      const line = la.findIndex((l, i) => l !== lb[i]);
      if (line >= 0 || la.length !== lb.length) out.push(`report line ${line < 0 ? Math.min(la.length, lb.length) : line}: ${JSON.stringify(la[line] ?? '(none)')} against ${JSON.stringify(lb[line] ?? '(none)')}`);
      const withoutPoser = (json: string): string => {
        const value = JSON.parse(json) as Record<string, unknown>;
        delete value.poser;
        return JSON.stringify(value);
      };
      if (withoutPoser(a.json) !== withoutPoser(b.json)) out.push('check.json');
      const sidecarWithoutPoser = (text: string): string => {
        if (text === '') return '';
        const value = JSON.parse(text) as Record<string, Record<string, unknown>>;
        delete value[COMPARISON_FIELD].poser;
        return JSON.stringify(value);
      };
      if (sidecarWithoutPoser(a.sidecar) !== sidecarWithoutPoser(b.sidecar)) out.push(`the pictures' ${FRAMES_SIDECAR}`);
      const pictures = digestDifferences(a.pictures, b.pictures);
      if (pictures.length > 0) out.push(`picture(s) ${pictures.join(', ')}`);
      return out;
    };
    /** A copy of the core poser whose every posed moment drops its first drawn piece. */
    const droppedPiece = (modelText: string, atlasText: string, where: string, skeleton: { path: string; bytes: Uint8Array }): Poser => {
      const core = corePoser(modelText, atlasText, where, skeleton);
      const drop = (posed: Posed): Posed => ({ ...posed, pieces: (draw) => posed.pieces(draw).slice(1) });
      return {
        ...core,
        setup: (skin) => drop(core.setup(skin)),
        animation: (name, skin, fps, count, visit) => core.animation(name, skin, fps, count, (i, posed) => visit(i, drop(posed))),
      };
    };
    let compared = 0;
    let lines = 0;
    let pictures = 0;
    for (const { name, out } of galleryBuilds) {
      const rendered = join(dirname(out), 'render');
      if (!existsSync(join(rendered, FRAMES_SIDECAR))) {
        probes.push(`${name}: no rendered frame set at ${rendered}`);
        continue;
      }
      // Every set of the row's own render, kept to its first and middle frame and no contact sheet — a set may
      // ship any subset of its frames — because a whole gallery render checked three ways costs minutes a row.
      const frames = join(dirname(out), 'ch01-frames');
      mkdirSync(frames, { recursive: true });
      cpSync(join(rendered, FRAMES_SIDECAR), join(frames, FRAMES_SIDECAR));
      for (const set of (JSON.parse(readFileSync(join(rendered, FRAMES_SIDECAR), 'utf8')) as FramesSidecar).sets) {
        const pngs = readdirSync(join(rendered, set.dir)).filter((f) => /^f\d{4}\.png$/.test(f)).sort();
        mkdirSync(join(frames, set.dir), { recursive: true });
        for (const png of new Set([pngs[0], pngs[Math.floor(pngs.length / 2)]])) cpSync(join(rendered, set.dir, png), join(frames, set.dir, png));
      }
      const pics = (label: string): string => join(dirname(out), `ch01-${label}`);
      const core = checkOnce(out, frames, pics('core'), 'core');
      const spine = checkOnce(out, frames, pics('spine'), 'spine');
      if (core.report.poser.name !== 'core') probes.push(`${name}: --poser core was posed through ${core.report.poser.name}: ${core.report.poser.note}`);
      if (spine.report.poser.name !== 'spine') probes.push(`${name}: --poser spine was posed through ${spine.report.poser.name}`);
      const differ = checkDifferences(core, spine);
      if (differ.length > 0) probes.push(`${name}: the check through the core and through spine-core differ on ${differ.join('; ')}`);
      if (core.pictures.size === 0) probes.push(`${name}: the check wrote no picture, so the pictures were compared on nothing`);
      compared += core.report.animations.reduce((n, a) => n + a.compared, 0);
      lines += core.lines.length;
      pictures += core.pictures.size;
      const planted = checkOnce(out, frames, pics('planted'), 'core', droppedPiece);
      const moved = checkDifferences(planted, spine);
      if (moved.length === 0) probes.push(`${name}: a core poser dropping one piece of every frame checked the same as spine-core`);
      else reds.push(name);
    }
    if (galleryBuilds.length === 0) probes.push('RH05 built no gallery row, so no check was run both ways');
    figures =
      `${galleryBuilds.length} gallery row(s), each checked against the first and middle frame of every set of its own render, through the core and through spine-core: ${compared} compared frame(s), ` +
      `${lines} report line(s) and ${pictures} picture(s) identical but the poser line, check.json identical but its poser; a core poser dropping the first ` +
      `drawn piece of every frame is red on ${reds.length} of ${galleryBuilds.length} (${reds.join(', ')})`;
    const held = probes.length === 0 && reds.length === galleryBuilds.length;
    say(
      'CH01_CHECK_THROUGH_THE_CORE_IS_THE_CHECK_THROUGH_SPINE_CORE_ON_EVERY_GALLERY_ROW',
      held,
      probeDetail(held, probes, figures),
      'issue #968: check scores a candidate by drawing it, so a poser that drew one pixel differently would move every figure it ' +
        'reports; the plant is what shows the check goes through the core at all',
    );
  }

  {
    const probes: string[] = [];
    let figures = '';
    const first = galleryBuilds[0];
    if (first === undefined) probes.push('no gallery build to check');
    else {
      // CH01's reduced copy of the row's render — the first and middle frame of every set.
      const frames = join(dirname(first.out), 'ch01-frames');
      const check = (candidate: string, label: string, extra: string[] = []): { run: ReturnType<typeof runCli>; json: string; pics: string } => {
        const json = join(work, `ch02-${label}.json`);
        const pics = join(work, `ch02-${label}-pictures`);
        return { run: runCli(['check', '--candidate', candidate, '--frames', frames, '--json', json, '--out', pics, ...extra]), json, pics };
      };
      const named = (stdout: string): string => stdout.split('\n').find((l) => l.startsWith('  poser      '))?.slice('  poser      '.length) ?? '(no poser line)';
      const recorded = (run: { json: string; pics: string }): string => {
        const report = existsSync(run.json) ? (JSON.parse(readFileSync(run.json, 'utf8')) as { poser?: { name?: string } }) : {};
        const sidecar = join(run.pics, FRAMES_SIDECAR);
        const pictures = existsSync(sidecar) ? (JSON.parse(readFileSync(sidecar, 'utf8')) as Record<string, { poser?: { name?: string } }>) : {};
        return `${report.poser?.name ?? '(none)'}/${pictures[COMPARISON_FIELD]?.poser?.name ?? '(none)'}`;
      };
      const auto = check(first.out, 'auto');
      const autoLine = named(auto.run.stdout);
      if (auto.run.status !== 0 || autoLine !== `rigc core — ${join(first.out, MODEL_DOCUMENT_FILE)}` || recorded(auto) !== 'core/core') {
        probes.push(`a rigc build checked with exit ${auto.run.status}, poser line ${JSON.stringify(autoLine)} and ${recorded(auto)} in check.json/the pictures' ${FRAMES_SIDECAR}`);
      }
      // The build's skeleton.json edited after the build, its model document unedited (RC06's plant).
      const edited = join(dirname(first.out), 'ch02-edited');
      cpSync(first.out, edited, { recursive: true });
      const skeletonPath = join(edited, 'skeleton.json');
      const skeleton = JSON.parse(readFileSync(skeletonPath, 'utf8')) as { bones: Array<Record<string, unknown>> };
      const bone = skeleton.bones.find((b) => b.parent !== undefined) ?? skeleton.bones[0];
      bone.x = (typeof bone.x === 'number' ? bone.x : 0) + 7;
      writeFileSync(skeletonPath, JSON.stringify(skeleton, null, 2));
      const found = createHash('sha256').update(readFileSync(skeletonPath)).digest('hex');
      const digest = (JSON.parse(readFileSync(join(edited, MODEL_DOCUMENT_FILE), 'utf8')) as { spine: { sha256: string } }).spine.sha256;
      const fallback = check(edited, 'edited');
      const line = named(fallback.run.stdout);
      if (fallback.run.status !== 0 || !line.startsWith('spine-core — the core refused ') || !line.includes('is not the skeleton.json') || !line.includes(found) || !line.includes(digest) || recorded(fallback) !== 'spine/spine') {
        probes.push(`an edited skeleton.json beside its build's document checked with exit ${fallback.run.status}, poser line ${JSON.stringify(line)} and ${recorded(fallback)}`);
      }
      const spine = check(edited, 'edited-spine', ['--poser', 'spine']);
      const unnamed = (stdout: string): string => stdout.split('\n').filter((l) => !l.startsWith('  poser      ') && !l.startsWith('rigc: wrote ') && !l.includes(' -> ')).join('\n');
      if (spine.run.status !== 0 || unnamed(spine.run.stdout) !== unnamed(fallback.run.stdout)) probes.push('the fallback check and --poser spine on the edited pair print different reports');
      const scored = (json: string): string => (existsSync(json) ? JSON.stringify((JSON.parse(readFileSync(json, 'utf8')) as { animations: unknown }).animations) : '');
      if (scored(fallback.json) === '' || scored(fallback.json) === scored(auto.json)) probes.push(`bone "${String(bone.name)}" moved 7 units and the report did not move, so the fallback was not shown to check the edited file`);
      const forced = check(edited, 'edited-core', ['--poser', 'core']);
      if (forced.run.status !== 2 || !forced.run.stderr.includes('rigc check: --poser core: the core refused ') || !forced.run.stderr.includes('is not the skeleton.json') || existsSync(forced.json) || existsSync(forced.pics)) {
        probes.push(`--poser core on the edited pair exited ${forced.run.status}, wrote ${existsSync(forced.json) || existsSync(forced.pics) ? 'output' : 'nothing'} and said ${JSON.stringify(forced.run.stderr.trim().split('\n')[0])}`);
      }
      figures =
        `${first.name} checks with the poser line "rigc core — …/${MODEL_DOCUMENT_FILE}" and poser "core" in check.json and the pictures' ${FRAMES_SIDECAR}; ` +
        `bone "${String(bone.name)}" x +7 in a copy of its skeleton.json (hashing to ${found.slice(0, 12)}… where the document records ${digest.slice(0, 12)}…) checks through spine-core naming both digests, ` +
        'its figures moved from the unedited build\'s and equal to --poser spine\'s, and --poser core exits 2 by name, nothing written';
    }
    const held = probes.length === 0;
    say(
      'CH02_THE_CHECK_NAMES_ITS_POSER_AND_AN_EDITED_SKELETON_FALLS_BACK_TO_SPINE_CORE_NAMING_THE_DIGESTS',
      held,
      probeDetail(held, probes, figures),
      'issue #968: two posers behind one seam are two opinions about one pose, so which one a check was scored through has to be ' +
        'said where the report is read; and an edited Spine file is checked as the file, not as the build\'s document',
    );
  }

  {
    const probes: string[] = [];
    let figures = '';
    const first = galleryBuilds[0];
    if (first === undefined) probes.push('no gallery build to check');
    else {
      // CH01's reduced copy of the row's render — the first and middle frame of every set.
      const frames = join(dirname(first.out), 'ch01-frames');
      const bare = join(dirname(first.out), 'ch03-no-model');
      cpSync(first.out, bare, { recursive: true });
      rmSync(join(bare, MODEL_DOCUMENT_FILE));
      const named = (stdout: string): string => stdout.split('\n').find((l) => l.startsWith('  poser      '))?.slice('  poser      '.length) ?? '(no poser line)';
      const plain = runCli(['check', '--candidate', bare, '--frames', frames]);
      const line = named(plain.stdout);
      if (plain.status !== 0 || !line.startsWith(`spine-core — no ${MODEL_DOCUMENT_FILE} beside `)) probes.push(`a candidate with no model document checked with exit ${plain.status} and poser line ${JSON.stringify(line)}`);
      const forced = runCli(['check', '--candidate', bare, '--frames', frames, '--poser', 'core']);
      if (forced.status !== 2 || !forced.stderr.includes(`rigc check: --poser core: no ${MODEL_DOCUMENT_FILE} beside `)) probes.push(`--poser core with no model document exited ${forced.status}: ${JSON.stringify(forced.stderr.trim().split('\n')[0])}`);
      const bogus = runCli(['check', '--candidate', first.out, '--frames', frames, '--poser', 'bogus']);
      if (bogus.status !== 2 || !bogus.stderr.includes('--poser "bogus": known posers are core, spine')) probes.push(`check --poser bogus exited ${bogus.status}: ${JSON.stringify(bogus.stderr.trim().split('\n')[0])}`);
      // Handed over as text: no directory to look for a model document in.
      const texts = {
        skeletonText: readFileSync(join(first.out, 'skeleton.json'), 'utf8'),
        atlasText: readFileSync(join(first.out, 'skeleton.atlas'), 'utf8'),
        atlasDir: first.out,
        framesDir: frames,
      };
      const inMemory = checkAgainstFrames(texts);
      if (inMemory.poser.name !== 'spine' || !inMemory.poser.note.startsWith('spine-core — the candidate was handed to check as text')) probes.push(`a candidate handed over as text was posed through ${JSON.stringify(inMemory.poser)}`);
      let refused = '';
      try {
        checkAgainstFrames({ ...texts, poser: 'core' });
      } catch (err) {
        if (err instanceof PoserChoiceError) refused = err.message;
        else throw err;
      }
      if (!refused.startsWith('--poser core: the candidate was handed to check as text')) probes.push(`poser: 'core' on a candidate handed over as text was not refused by name (${JSON.stringify(refused)})`);
      figures =
        `a copy of ${first.name} without its ${MODEL_DOCUMENT_FILE} checks with ${JSON.stringify(line.split(' beside ')[0])} and --poser core there exits 2 by name; ` +
        `--poser bogus exits 2 naming the posers; a candidate handed to checkAgainstFrames as text reads ${JSON.stringify(inMemory.poser.note.slice(0, 60))}…, and poser 'core' on it throws PoserChoiceError`;
    }
    const held = probes.length === 0;
    say(
      'CH03_A_CANDIDATE_WITH_NO_MODEL_DOCUMENT_CHECKS_THROUGH_SPINE_CORE_BY_NAME',
      held,
      probeDetail(held, probes, figures),
      'issue #968: a Spine export carries no document for the core to pose, so it is checked through spine-core — and said, ' +
        'because a fallback nobody can see is the silent second opinion the seam exists to prevent',
    );
  }

  // --- RC11–RC12: a rigc build the core poses reads nothing through spine-core (issue #1014) --
  //
  // `render`, `render --geometry` and `check` on a rigc build pose it through
  // the core, and since #1014 they also read everything else — the names their
  // flags are checked against, the subset and skin rosters, the stage, the
  // bone tree, the pages — without spine-core. RC11 runs them under a
  // module-resolution hook that makes every access to the runtime throw by
  // name (`writeSpineCoreStub`), on the cheapest gallery build RC01 drew, and
  // holds each to the unstubbed run: exit 0, the same stdout, every file the
  // same bytes; `--version` with no access at load; and the same commands on a
  // Spine export (that build with its model document taken away) and `--poser
  // spine` refused by name, the runtime named as what they need. RC12 plants
  // three faults in a copy of the tree — an access at load, a core-path read
  // through spine-core, and the export's sentence taken away — and reads
  // RC11's own probes red on each.
  {
    const probes: string[] = [];
    let figures = '';
    type Step = 'load' | 'render' | 'geometry' | 'check' | 'export' | 'spine';
    const ALL: ReadonlySet<Step> = new Set<Step>(['load', 'render', 'geometry', 'check', 'export', 'spine']);
    const names = spineCoreImportNames(ROOT);
    const stub = writeSpineCoreStub(work, names);
    // The cheapest row by its skeleton's bytes — chosen by measurement, so no gallery name is written here.
    const row = [...galleryBuilds].sort((x, y) => statSync(join(x.out, 'skeleton.json')).size - statSync(join(y.out, 'skeleton.json')).size || (x.name < y.name ? -1 : 1))[0];
    const exportDir = row === undefined ? '' : join(dirname(row.out), 'rc10-export');
    const sentence = (skeleton: string, why: string): string => `${skeleton} is posed through spine-core (${why}), and the runtime could not be used: SPINE_CORE_LOADED`;
    const NEEDS = 'spine-core is what poses a Spine export, --poser spine and a fallback the poser line names';
    /** The commands RC11 holds, by step; `dir` is where the run writes. */
    const commands = (out: string, frames: string): Record<'render' | 'geometry' | 'check', (dir: string) => string[]> => ({
      render: (dir) => ['render', '--candidate', out, '--max', '96', '--out', dir],
      geometry: (dir) => ['render', '--candidate', out, '--geometry', '--max', '96', '--out', dir],
      check: (dir) => ['check', '--candidate', out, '--frames', frames, '--json', join(dir, 'check.json')],
    });
    /** One unstubbed run of each command, the twin each stubbed run is held to. */
    const plain = new Map<string, { status: number | null; stdout: string; dir: string; files: Map<string, string> }>();
    /** What a stubbed run that failed says: the stub's own `SPINE_CORE_LOADED: <name>…` token where it reached one, else its first line. */
    const touched = (stderr: string): string =>
      /SPINE_CORE_LOADED: [A-Za-z]\w*(?:\.\w+)*(?: \(new\)|\(\))?/.exec(stderr)?.[0] ?? JSON.stringify(stderr.trim().split('\n')[0]?.slice(0, 200) ?? '');
    /** RC11's probes over the tree at `root`, for the steps asked: empty is the tree green. */
    const readStubbed = (root: string, label: string, steps: ReadonlySet<Step>): string[] => {
      const out: string[] = [];
      if (row === undefined) return ['no gallery build to run'];
      const frames = existsSync(join(dirname(row.out), 'ch01-frames', FRAMES_SIDECAR)) ? join(dirname(row.out), 'ch01-frames') : join(dirname(row.out), 'render');
      if (steps.has('load')) {
        const version = runCliStubbed(stub, root, ['--version']);
        const twin = runCli(['--version']);
        if (version.status !== 0 || version.stdout !== twin.stdout) out.push(`${label}: --version exited ${version.status} — ${touched(version.stderr)}`);
      }
      const cmds = commands(row.out, frames);
      for (const step of ['render', 'geometry', 'check'] as const) {
        if (!steps.has(step)) continue;
        let twin = plain.get(step);
        if (twin === undefined) {
          const dir = join(work, `rc10-plain-${step}`);
          const run = runCli(cmds[step](dir));
          twin = { status: run.status, stdout: run.stdout.split(dir).join('<out>'), dir, files: dirDigests(dir) };
          plain.set(step, twin);
        }
        const dir = join(work, `rc10-${label}-${step}`);
        const run = runCliStubbed(stub, root, cmds[step](dir));
        const files = dirDigests(dir);
        const differ = digestDifferences(files, twin.files);
        if (twin.status !== 0 || twin.files.size === 0) out.push(`${label}: the unstubbed ${step} exited ${twin.status} and wrote ${twin.files.size} file(s)`);
        else if (run.status !== 0) out.push(`${label}: ${step} under the stub exited ${run.status} — ${touched(run.stderr)}`);
        else if (run.stdout.split(dir).join('<out>') !== twin.stdout) out.push(`${label}: ${step} under the stub printed other lines than the unstubbed run`);
        else if (differ.length > 0 || files.size !== twin.files.size) out.push(`${label}: ${step} under the stub wrote other files than the unstubbed run: ${differ.join(', ') || `${files.size} against ${twin.files.size}`}`);
      }
      if (steps.has('export')) {
        if (!existsSync(exportDir)) {
          cpSync(row.out, exportDir, { recursive: true });
          rmSync(join(exportDir, MODEL_DOCUMENT_FILE));
        }
        const skeleton = join(exportDir, 'skeleton.json');
        const want = sentence(skeleton, `no ${MODEL_DOCUMENT_FILE} beside ${skeleton} — a Spine export, not a rigc build`);
        for (const [cmd, args] of [['render', ['render', '--candidate', exportDir, '--out', join(work, `rc10-${label}-export`)]], ['check', ['check', '--candidate', exportDir, '--frames', frames]]] as const) {
          const run = runCliStubbed(stub, root, [...args]);
          const said = run.stderr.trim().split('\n')[0] ?? '';
          if (run.status !== 1 || !said.startsWith(`rigc ${cmd}: ${want}`) || !said.includes(NEEDS)) out.push(`${label}: ${cmd} of a Spine export under the stub exited ${run.status} saying ${JSON.stringify(said.slice(0, 200))}, not the runtime named as what an export needs`);
        }
        if (existsSync(join(work, `rc10-${label}-export`))) out.push(`${label}: the refused export render wrote ${join(work, `rc10-${label}-export`)}`);
      }
      if (steps.has('spine')) {
        const run = runCliStubbed(stub, root, ['render', '--candidate', row.out, '--poser', 'spine', '--out', join(work, `rc10-${label}-spine`)]);
        const said = run.stderr.trim().split('\n')[0] ?? '';
        if (run.status !== 1 || !said.startsWith(`rigc render: ${sentence(join(row.out, 'skeleton.json'), '--poser spine')}`)) out.push(`${label}: --poser spine under the stub exited ${run.status} saying ${JSON.stringify(said.slice(0, 200))}`);
      }
      return out;
    };
    probes.push(...readStubbed(ROOT, 'tree', ALL));
    if (row !== undefined) {
      figures =
        `${row.name}, the smallest gallery build by its skeleton's bytes, under a preload hook stubbing all ${names.length} spine-core name(s) the tree imports: ` +
        `--version, render, render --geometry and check exit 0 with the unstubbed run's lines and ${[...plain.values()].reduce((n, t) => n + t.files.size, 0)} file(s) to the byte; ` +
        'render and check of that build with its model document taken away, and render --poser spine, exit 1 naming the input and the runtime as what it needs';
    }
    const held = probes.length === 0;
    say(
      'RC11_A_RIGC_BUILD_RENDERS_AND_CHECKS_WITH_SPINE_CORE_STUBBED_AND_AN_EXPORT_IS_REFUSED_NAMING_THE_RUNTIME',
      held,
      probeDetail(held, probes, figures),
      'issue #1014: the core poser was independent of the runtime in its module (CO04) and not in the commands — every render ' +
        'and check of a rigc build loaded the pair through spine-core before choosing the poser, and seven reads of it at module ' +
        'load reached the runtime on every command. Only a run with the runtime made unusable can show what a command reaches',
    );

    // RC12 — each plant in its own copy of the tree (src/, cli.ts, package.json, the two tools src/ imports; node_modules linked, never written).
    const plantTree = (label: string, file: string, from: string, to: string): { root: string; occurrences: number } => {
      const root = join(work, `rc11-${label}`);
      mkdirSync(join(root, 'tools'), { recursive: true });
      cpSync(join(ROOT, 'src'), join(root, 'src'), { recursive: true });
      for (const f of ['cli.ts', 'package.json', join('tools', 'plate.ts'), join('tools', 'font5x7.ts')]) cpSync(join(ROOT, f), join(root, f));
      symlinkSync(join(ROOT, 'node_modules'), join(root, 'node_modules'), 'dir');
      const text = readFileSync(join(root, file), 'utf8');
      const occurrences = text.split(from).length - 1;
      writeFileSync(join(root, file), text.split(from).join(to));
      return { root, occurrences };
    };
    const plantProbes: string[] = [];
    const reds: string[] = [];
    const plants: Array<{ label: string; file: string; from: string; to: string; steps: Step[]; expect: string }> = [
      {
        label: 'eager',
        file: join('src', 'validate.ts'),
        from: 'export function physicsTimelineNames(): Record<number, string> {',
        to: 'export const PLANTED_EAGER_ACCESS = Property.physicsConstraintMass;\nexport function physicsTimelineNames(): Record<number, string> {',
        steps: ['load', 'render'],
        expect: 'SPINE_CORE_LOADED: Property.physicsConstraintMass',
      },
      {
        label: 'core-read',
        file: join('src', 'render_shared.ts'),
        // Since issue #1020 the core path's facts are `coreFacts`' (the document's, and the skeleton's own JSON for what it does not state); #1026 gave both readers the atlas text, for its scale lines.
        from: 'return { choice, facts: coreFacts(input.skeletonText, input.atlasText, choice.core, chosen.document),',
        to: 'return { choice, facts: spineFacts(spineData(), input.atlasText),',
        steps: ['render'],
        expect: 'SPINE_CORE_LOADED',
      },
      {
        label: 'no-sentence',
        file: join('src', 'render.ts'),
        from: '    void TextureAtlas.prototype;\n',
        to: '',
        steps: ['export'],
        expect: 'not the runtime named as what an export needs',
      },
    ];
    for (const plant of plants) {
      const { root, occurrences } = plantTree(plant.label, plant.file, plant.from, plant.to);
      if (occurrences !== 1) {
        plantProbes.push(`the ${plant.label} plant found ${occurrences} occurrence(s) of its line in ${plant.file}, not 1`);
        continue;
      }
      const read = readStubbed(root, plant.label, new Set(plant.steps));
      if (read.length === 0) plantProbes.push(`the ${plant.label} plant (${plant.file}) left RC11's ${plant.steps.join(', ')} green`);
      else if (!read.some((p) => p.includes(plant.expect))) plantProbes.push(`the ${plant.label} plant read red for another reason: ${read[0].slice(0, 200)}`);
      else reds.push(`${plant.label} (${plant.steps.join(', ')}: ${read.length} probe(s))`);
    }
    const plantsHeld = plantProbes.length === 0 && reds.length === plants.length;
    say(
      'RC12_AN_ACCESS_AT_LOAD_A_CORE_PATH_READ_THROUGH_SPINE_CORE_OR_A_MISSING_EXPORT_SENTENCE_TURNS_RC11_RED',
      plantsHeld,
      probeDetail(
        plantsHeld,
        plantProbes,
        `in copies of the tree: one Property read added to src/validate.ts at module load, the core path's facts read through spine-core in src/render_shared.ts, ` +
          `and the runtime probe that names the export's need removed — RC11's probes red on each: ${reds.join('; ')}`,
      ),
      'RC11 reads green on a tree that never touches the runtime and on a stub that touches nothing alike; the plants are what show the stub ' +
        'sees an access at load, a read on the core path and an export refused without its sentence',
    );

    // --- RC13–RC14: a rigc build renders and checks with its skeleton.atlas gone (issue #1020) --
    //
    // RC10 drew a build without its atlas through a driver; the commands still
    // refused one before any posing. RC13 runs them, under RC11's stub, on
    // RC11's row with `skeleton.atlas` moved away: `render`, `render
    // --geometry` and `check` exit 0, every file the unstubbed run with the
    // atlas wrote is written to the byte, the stdout the same but the atlas line
    // (which says the file is not there), and `check`'s figures the same.
    // `check --texture-from` reads the foreign atlas through rigc's reader with
    // the atlas present and absent, its figures the unstubbed run's; and in
    // process, on every gallery row, the frames substituted through rigc's
    // reader and through spine-core's are drawn pixel for pixel alike. A
    // `rigc-compiled/1` document — the row's own with `pages` dropped — names on
    // the poser line that its placement is read from the atlas, and without one
    // is refused naming the file, exit 2, nothing written. RC14 plants the core
    // path opening the atlas again, the `/1` clause dropped, and the
    // substitution routed back through the runtime, and reads RC13 red on each.
    //
    // Since issue #1026 the row's document is `rigc-compiled/3` and states the
    // pages' `scale:` lines, so `check` with the atlas gone prints the texture
    // note it prints with it; the `v2` step turns the document `/2` — which
    // states neither the scale lines nor the orders and stage — and holds the
    // poser line to naming the files it reads them from, and `check` with the
    // atlas gone to saying the scale line was not read (#1020's behaviour).
    type AtlaslessStep = 'render' | 'geometry' | 'check' | 'texture' | 'v1' | 'v2';
    const ATLASLESS: ReadonlySet<AtlaslessStep> = new Set<AtlaslessStep>(['render', 'geometry', 'check', 'texture', 'v1', 'v2']);
    const figuresOf = (path: string): string => (existsSync(path) ? JSON.stringify((JSON.parse(readFileSync(path, 'utf8')) as { animations: unknown }).animations) : '(no check.json)');
    // The lines an atlas-less run may print otherwise: the atlas line (render's and check's spelling), and check's texture
    // note, whose clause about the candidate's own `scale:` line says it was not read rather than that none was declared.
    const ATLAS_LINES = ['  ..    atlas    ', '  atlas      '];
    const TEXTURE_NOTE = '  ⚠️ part of every MAE below is TEXTURE';
    const atlasLine = (stdout: string): string => stdout.split('\n').find((l) => ATLAS_LINES.some((p) => l.startsWith(p))) ?? '(no atlas line)';
    const withoutAtlasLine = (stdout: string): string => stdout.split('\n').filter((l) => !ATLAS_LINES.some((p) => l.startsWith(p)) && !l.startsWith(TEXTURE_NOTE)).join('\n');
    let textureTwin: { status: number | null; json: string } | null = null;
    /** RC13's probes over the tree at `root`, for the steps asked: empty is the tree green. */
    const readAtlasless = (root: string, label: string, steps: ReadonlySet<AtlaslessStep>): string[] => {
      const out: string[] = [];
      if (row === undefined) return ['no gallery build to run'];
      const frames = existsSync(join(dirname(row.out), 'ch01-frames', FRAMES_SIDECAR)) ? join(dirname(row.out), 'ch01-frames') : join(dirname(row.out), 'render');
      const atlasPath = join(row.out, 'skeleton.atlas');
      const modelPath = join(row.out, MODEL_DOCUMENT_FILE);
      // The foreign atlas `--texture-from` reads: a copy of the row's own, beside it so its page paths resolve.
      const foreign = join(row.out, 'rc13-texture-from.atlas');
      if (!existsSync(foreign)) copyFileSync(atlasPath, foreign);
      const textureArgs = (dir: string): string[] => ['check', '--candidate', row.out, '--frames', frames, '--texture-from', foreign, '--json', join(dir, 'check.json')];
      if (steps.has('texture') && textureTwin === null) {
        const dir = join(work, 'rc13-plain-texture');
        const run = runCli(textureArgs(dir));
        textureTwin = { status: run.status, json: join(dir, 'check.json') };
      }
      const cmds = commands(row.out, frames);
      const unpaged = (text: string): string => withoutPages(text) ?? '';
      const unstated = (text: string): string => withoutStated(text) ?? '';
      const skeletonPath = join(row.out, 'skeleton.json');
      const modelText = readFileSync(modelPath, 'utf8');
      // With the atlas there: the substitution under the stub, and a /1 document posed through the atlas, saying so.
      if (steps.has('texture')) {
        const dir = join(work, `rc13-${label}-texture-present`);
        const run = runCliStubbed(stub, root, textureArgs(dir));
        if (textureTwin === null || textureTwin.status !== 0) out.push(`${label}: the unstubbed check --texture-from exited ${textureTwin?.status}`);
        else if (run.status !== 0) out.push(`${label}: check --texture-from under the stub, the atlas present, exited ${run.status} — ${touched(run.stderr)}`);
        else if (readFileSync(join(dir, 'check.json'), 'utf8') !== readFileSync(textureTwin.json, 'utf8')) out.push(`${label}: check --texture-from under the stub wrote another check.json than the unstubbed run`);
      }
      if (steps.has('v1')) {
        writeFileSync(modelPath, unpaged(modelText));
        try {
          const dir = join(work, `rc13-${label}-v1-present`);
          const run = runCliStubbed(stub, root, cmds.render(dir));
          const line = run.stdout.split('\n').find((l) => l.startsWith('  ..    poser    ')) ?? '(no poser line)';
          const want =
            `  ..    poser    rigc core — ${modelPath} — a rigc-compiled/1 document, which does not state where each region sits on its page: that is read from ${atlasPath}; ` +
            `nor the order its skins and animations are listed in or its stage, read from ${skeletonPath}, or its pages' scale: lines, read from ${atlasPath}`;
          const twin = plain.get('render');
          if (run.status !== 0) out.push(`${label}: a rigc-compiled/1 document beside its atlas rendered under the stub with exit ${run.status} — ${touched(run.stderr)}`);
          else if (line !== want) out.push(`${label}: a rigc-compiled/1 document beside its atlas printed the poser line ${JSON.stringify(line)}, not one naming the atlas its placement is read from`);
          else if (twin !== undefined && digestDifferences(dirDigests(dir), twin.files).length > 0) out.push(`${label}: a rigc-compiled/1 document drawn through its atlas wrote other files than the /2 document: ${digestDifferences(dirDigests(dir), twin.files).join(', ')}`);
        } finally {
          writeFileSync(modelPath, modelText);
        }
      }
      if (steps.has('v2')) {
        writeFileSync(modelPath, unstated(modelText));
        try {
          const dir = join(work, `rc13-${label}-v2-present`);
          const run = runCliStubbed(stub, root, cmds.render(dir));
          const line = run.stdout.split('\n').find((l) => l.startsWith('  ..    poser    ')) ?? '(no poser line)';
          const want = `  ..    poser    rigc core — ${modelPath} — a rigc-compiled/2 document, which does not state the order its skins and animations are listed in or its stage, read from ${skeletonPath}, or its pages' scale: lines, read from ${atlasPath}`;
          const twin = plain.get('render');
          if (run.status !== 0) out.push(`${label}: a rigc-compiled/2 document beside its atlas rendered under the stub with exit ${run.status} — ${touched(run.stderr)}`);
          else if (line !== want) out.push(`${label}: a rigc-compiled/2 document beside its atlas printed the poser line ${JSON.stringify(line)}, not one naming the files its orders, stage and scale lines are read from`);
          else if (twin !== undefined && digestDifferences(dirDigests(dir), twin.files).length > 0) out.push(`${label}: a rigc-compiled/2 document wrote other files than the /3 document: ${digestDifferences(dirDigests(dir), twin.files).join(', ')}`);
        } finally {
          writeFileSync(modelPath, modelText);
        }
      }
      // Without it.
      const away = join(row.out, 'skeleton.atlas.rc13');
      copyFileSync(atlasPath, away);
      rmSync(atlasPath);
      try {
        for (const step of ['render', 'geometry', 'check'] as const) {
          if (!steps.has(step)) continue;
          const twin = plain.get(step);
          const dir = join(work, `rc13-${label}-${step}`);
          const run = runCliStubbed(stub, root, cmds[step](dir));
          if (twin === undefined || twin.status !== 0) {
            out.push(`${label}: RC11 left no green unstubbed ${step} to hold the atlas-less run to`);
            continue;
          }
          if (run.status !== 0) {
            out.push(`${label}: ${step} under the stub, the atlas removed, exited ${run.status} — ${touched(run.stderr)}`);
            continue;
          }
          const stdout = run.stdout.split(dir).join('<out>');
          if (withoutAtlasLine(stdout) !== withoutAtlasLine(twin.stdout)) out.push(`${label}: ${step} with the atlas removed printed other lines than with it, besides the atlas line`);
          else if (!atlasLine(stdout).includes(`${atlasPath} — not there`)) out.push(`${label}: ${step} with the atlas removed printed the atlas line ${JSON.stringify(atlasLine(stdout))}, which does not say the file is not there`);
          if (step === 'check') {
            // Issue #1026: the document states the pages' scale: lines, so the note is the one the run with the atlas printed.
            const note = stdout.split('\n').find((l) => l.startsWith(TEXTURE_NOTE)) ?? '';
            const twinNote = twin.stdout.split('\n').find((l) => l.startsWith(TEXTURE_NOTE)) ?? '(no note)';
            if (note !== twinNote) out.push(`${label}: check with the atlas removed printed the texture note ${JSON.stringify(note.slice(0, 200))}, not the one the run with the atlas printed — the document states the scale: lines`);
            if (figuresOf(join(dir, 'check.json')) !== figuresOf(join(twin.dir, 'check.json'))) out.push(`${label}: check with the atlas removed scored other figures than with it`);
          } else {
            const files = dirDigests(dir);
            const differ = digestDifferences(files, twin.files);
            if (differ.length > 0 || files.size !== twin.files.size) out.push(`${label}: ${step} with the atlas removed wrote other files than with it: ${differ.join(', ') || `${files.size} against ${twin.files.size}`}`);
          }
        }
        if (steps.has('texture')) {
          const dir = join(work, `rc13-${label}-texture-absent`);
          const run = runCliStubbed(stub, root, textureArgs(dir));
          if (run.status !== 0) out.push(`${label}: check --texture-from under the stub, the atlas removed, exited ${run.status} — ${touched(run.stderr)}`);
          else if (textureTwin !== null && figuresOf(join(dir, 'check.json')) !== figuresOf(textureTwin.json)) out.push(`${label}: check --texture-from with the atlas removed scored other figures than with it`);
        }
        if (steps.has('v2')) {
          writeFileSync(modelPath, unstated(modelText));
          try {
            const dir = join(work, `rc13-${label}-v2-check-absent`);
            const run = runCliStubbed(stub, root, cmds.check(dir));
            const note = run.stdout.split('\n').find((l) => l.startsWith(TEXTURE_NOTE)) ?? '';
            const twin = plain.get('check');
            if (run.status !== 0) out.push(`${label}: check of a rigc-compiled/2 document with the atlas removed exited ${run.status} — ${touched(run.stderr)}`);
            else if (!note.includes('its atlas is not beside it, so whether that declares a scale: line is not read')) out.push(`${label}: check of a rigc-compiled/2 document with the atlas removed printed the texture note ${JSON.stringify(note.slice(0, 200))}, which does not say the candidate's scale: line was not read`);
            else if (twin !== undefined && figuresOf(join(dir, 'check.json')) !== figuresOf(join(twin.dir, 'check.json'))) out.push(`${label}: check of a rigc-compiled/2 document with the atlas removed scored other figures`);
          } finally {
            writeFileSync(modelPath, modelText);
          }
        }
        if (steps.has('v1')) {
          writeFileSync(modelPath, unpaged(modelText));
          try {
            const dir = join(work, `rc13-${label}-v1-absent`);
            const run = runCliStubbed(stub, root, cmds.render(dir));
            const said = run.stderr.trim().split('\n')[0] ?? '';
            if (run.status !== 2 || !said.startsWith(`rigc render: nothing at ${atlasPath}: `) || !said.includes('is a rigc-compiled/1 document')) out.push(`${label}: a rigc-compiled/1 document with no atlas rendered with exit ${run.status} saying ${JSON.stringify(said.slice(0, 200))}, not refused naming the file`);
            if (existsSync(dir)) out.push(`${label}: the refused rigc-compiled/1 render wrote ${dir}`);
          } finally {
            writeFileSync(modelPath, modelText);
          }
        }
      } finally {
        copyFileSync(away, atlasPath);
        rmSync(away);
      }
      return out;
    };
    {
      const probes = readAtlasless(ROOT, 'tree', ATLASLESS);
      // In process, every gallery row: the frames substituted through rigc's reader are spine-core's, pixel for pixel — the
      // first and middle frame of every animation, the row's own atlas standing in, every piece substituted.
      let substituted = 0;
      let pieces = 0;
      for (const { name, out } of galleryBuilds) {
        const modelText = readFileSync(join(out, MODEL_DOCUMENT_FILE), 'utf8');
        const atlasText = readFileSync(join(out, 'skeleton.atlas'), 'utf8');
        const poser = corePoser(modelText, '', join(out, MODEL_DOCUMENT_FILE));
        const own = new Map((readModel(modelText).pages ?? []).map((page) => [page.name, readPlate(join(out, page.name))] as const));
        const viewport = framingViewport(poser, 96);
        if (viewport === null) {
          probes.push(`${name}: framed nothing`);
          continue;
        }
        const readers = { rigc: textureSubstitutionFromText(atlasText, out, 'rigc'), spine: textureSubstitutionFromText(atlasText, out, 'spine') };
        for (const animation of poser.animations) {
          const frames = sampleAnimation(poser, animation.name, PROTOCOL_FPS, { texture: true });
          for (const frame of new Set([frames[0], frames[Math.floor(frames.length / 2)]])) {
            const drawn = (['rigc', 'spine'] as const).map((reader) => {
              const swapped = substituteTexture(frame, readers[reader]);
              if (swapped.unmatched.length > 0) probes.push(`${name} ${animation.name} f${frame.index}: ${reader} left ${swapped.unmatched.join(', ')} unsubstituted`);
              return createHash('sha256').update(renderFrame(swapped.frame, new Map([...own, ...readers[reader].pages]), viewport, BACKGROUND).data).digest('hex');
            });
            if (drawn[0] !== drawn[1]) probes.push(`${name} ${animation.name} f${frame.index}: substituted through rigc's reader and spine-core's, the pixels differ`);
            substituted += 1;
            pieces += frame.pieces.length;
          }
        }
      }
      if (substituted === 0) probes.push('no frame was substituted, so the two readers were compared on nothing');
      const held = probes.length === 0;
      say(
        'RC13_A_BUILD_RENDERS_AND_CHECKS_WITH_ITS_ATLAS_REMOVED_UNDER_THE_STUB_AND_TEXTURE_FROM_READS_NO_RUNTIME',
        held,
        probeDetail(
          held,
          probes,
          `${row?.name ?? '(none)'} with skeleton.atlas moved away, under RC11's stub: render, render --geometry and check exit 0, every file the unstubbed run with the atlas wrote to the byte, ` +
            "the same lines but the atlas line (which says the file is not there) — check's texture note included, its scale: lines stated by the rigc-compiled/3 document — and check's figures the same; check --texture-from exits 0 under the stub with the atlas present (check.json byte for byte) and removed (the same figures); " +
            'its model document turned rigc-compiled/2 renders beside the atlas naming on the poser line the skeleton and atlas its orders, stage and scale lines are read from, the same files, and with the atlas gone checks saying the scale: line was not read, the same figures; ' +
            'turned rigc-compiled/1 it renders beside the atlas naming it on the poser line, the same files, and without it is refused naming the file, exit 2, nothing written; ' +
            `in process, ${substituted} frame(s) (${pieces} piece(s)) over ${galleryBuilds.length} gallery row(s) substituted through rigc's atlas reader and spine-core's draw pixel for pixel alike`,
        ),
        "issue #1020: #1016 put each region's place on its page into the document and the core drew from it, and the commands still refused a build " +
          'without its atlas before any posing — the independence was the driver\'s, not the tool\'s. Only a run with the file gone and the runtime unusable shows what a command reaches',
      );
    }
    // RC14 — each plant in its own copy of the tree, read through RC13's probes.
    {
      const plantProbes14: string[] = [];
      const reds14: string[] = [];
      const plants14: Array<{ label: string; file: string; from: string; to: string; steps: AtlaslessStep[]; expect: string }> = [
        {
          label: 'reopen',
          file: join('src', 'cli', 'shared.ts'),
          from: '      return { skeletonPath, atlasPath, atlasText: null };',
          to: "      return { skeletonPath, atlasPath, atlasText: readFileSync(atlasPath, 'utf8') };",
          steps: ['render'],
          expect: 'the atlas removed, exited',
        },
        {
          label: 'no-v1-clause',
          file: join('src', 'render_shared.ts'),
          from: '          document.pageNames === null\n',
          to: "          document.pageNames === 'planted'\n",
          steps: ['v1'],
          expect: 'not one naming the atlas its placement is read from',
        },
        {
          label: 'texture-through-runtime',
          file: join('src', 'check.ts'),
          from: "choice.core === null ? 'spine' : 'rigc'",
          to: "'spine'",
          steps: ['texture'],
          expect: 'SPINE_CORE_LOADED',
        },
      ];
      for (const plant of plants14) {
        const { root, occurrences } = plantTree(`rc14-${plant.label}`, plant.file, plant.from, plant.to);
        if (occurrences !== 1) {
          plantProbes14.push(`the ${plant.label} plant found ${occurrences} occurrence(s) of its line in ${plant.file}, not 1`);
          continue;
        }
        const read = readAtlasless(root, plant.label, new Set(plant.steps));
        if (read.length === 0) plantProbes14.push(`the ${plant.label} plant (${plant.file}) left RC13's ${plant.steps.join(', ')} green`);
        else if (!read.some((p) => p.includes(plant.expect))) plantProbes14.push(`the ${plant.label} plant read red for another reason: ${read[0].slice(0, 200)}`);
        else reds14.push(`${plant.label} (${plant.steps.join(', ')}: ${read.length} probe(s))`);
      }
      const held14 = plantProbes14.length === 0 && reds14.length === plants14.length;
      say(
        'RC14_THE_ATLAS_REOPENED_THE_V1_CLAUSE_DROPPED_OR_TEXTURE_FROM_THROUGH_THE_RUNTIME_TURNS_RC13_RED',
        held14,
        probeDetail(
          held14,
          plantProbes14,
          'in copies of the tree: src/cli/shared.ts reading the build\'s atlas file again where it is not there, the poser line\'s rigc-compiled/1 clause dropped in src/render_shared.ts, ' +
            `and src/check.ts handing --texture-from to spine-core's reader on a build the core poses — RC13's probes red on each: ${reds14.join('; ')}`,
        ),
        'RC13 reads green on a command that never looks for the atlas and on one that quietly reads it alike when the file is there; the plants are what show ' +
          'its absence is what the probe measures, the /1 clause is read, and the substitution is held to the runtime\'s absence',
      );
    }
    // RC17 (issue #1026) — the same way, for what a rigc-compiled/3 document states: the core path reading the orders, the stage and
    // the scale lines off the files although the document states them, and the poser line's rigc-compiled/2 clause dropped.
    {
      const plantProbes17: string[] = [];
      const reds17: string[] = [];
      const plants17: Array<{ label: string; file: string; from: string; to: string; steps: AtlaslessStep[]; expect: string }> = [
        {
          label: 'stated-ignored',
          file: join('src', 'render_shared.ts'),
          from: '  const read = document.stated === null ? unstated() :',
          to: '  const read = true ? unstated() :',
          steps: ['check'],
          expect: 'not the one the run with the atlas printed',
        },
        {
          label: 'no-v2-clause',
          file: join('src', 'render_shared.ts'),
          from: '            : document.stated === null\n',
          to: "            : document.stated === 'planted'\n",
          steps: ['v2'],
          expect: 'not one naming the files its orders, stage and scale lines are read from',
        },
      ];
      for (const plant of plants17) {
        const { root, occurrences } = plantTree(`rc17-${plant.label}`, plant.file, plant.from, plant.to);
        if (occurrences !== 1) {
          plantProbes17.push(`the ${plant.label} plant found ${occurrences} occurrence(s) of its line in ${plant.file}, not 1`);
          continue;
        }
        const read = readAtlasless(root, plant.label, new Set(plant.steps));
        if (read.length === 0) plantProbes17.push(`the ${plant.label} plant (${plant.file}) left RC13's ${plant.steps.join(', ')} green`);
        else if (!read.some((p) => p.includes(plant.expect))) plantProbes17.push(`the ${plant.label} plant read red for another reason: ${read[0].slice(0, 200)}`);
        else reds17.push(`${plant.label} (${plant.steps.join(', ')}: ${read.length} probe(s))`);
      }
      const held17 = plantProbes17.length === 0 && reds17.length === plants17.length;
      say(
        'RC17_A_STATED_FACT_READ_OFF_THE_FILES_OR_THE_V2_POSER_CLAUSE_DROPPED_TURNS_RC13_RED',
        held17,
        probeDetail(
          held17,
          plantProbes17,
          'in copies of the tree: src/render_shared.ts reading the orders, the stage and the scale lines off skeleton.json and the atlas although the rigc-compiled/3 document states them, ' +
            `and the poser line's rigc-compiled/2 clause dropped — RC13's probes red on each: ${reds17.join('; ')}`,
        ),
        'issue #1026: a reader that kept reading the Spine files would print the same bytes wherever they are there, so only the atlas gone shows the document is what is read; ' +
          'and a /2 document reads them off the files, which the poser line has to say, as #1020 made it say it for a /1 document\'s placement',
      );
    }

    // --- RC18–RC19: a directory whose files are not one build is refused by name where the runtime cannot load it (issue #1033) --
    //
    // RC11's row with another gallery build's `skeleton.json` beside its own
    // model document and atlas: the core refuses it by the digest, the fallback
    // hands the pair to spine-core, and the runtime stops at the first region the
    // atlas does not have — which surfaced as the runtime's own throw and a
    // stack, exit 1. RC18 holds `render`, `render --geometry`, `check` and
    // `bench --frames` on that pair to the refusal: exit 2, the first line naming
    // the skeleton, the atlas, the poser line's reason with both digests, the
    // runtime's own message (measured here, in process, off the same pair), and
    // that the directory is not one build; no stack, nothing written. The same
    // for another build's atlas beside this build's skeleton and document, an
    // export beside an atlas it was not exported with, and `--poser core`, which
    // is that flag's refusal. The pairs that DO load keep today's poser line to
    // the byte: the row's skeleton re-indented, and another build's document
    // beside the row's pair. And the realistic swapped atlas — one whose page
    // paths, relative to the build it came from, do not resolve here — died on
    // the first page's ENOENT the same way; it is refused naming that page. The donor is chosen by measurement — the first
    // other build, in name order, whose skeleton the runtime does not load
    // against the row's atlas — so no gallery name is written here. RC19 plants
    // the catch removed, the exit mapping removed and the `--poser core` clause
    // dropped (and the page check removed), each in a copy of the tree, and reads RC18's probes red on each.
    {
      type SwapStep = 'skeleton' | 'bench' | 'atlas' | 'page' | 'export' | 'core' | 'loads';
      const SWAPPED: ReadonlySet<SwapStep> = new Set<SwapStep>(['skeleton', 'bench', 'atlas', 'page', 'export', 'core', 'loads']);
      const runAt = (root: string, args: string[]): { status: number | null; stdout: string; stderr: string } => {
        const result = spawnSync(process.execPath, ['cli.ts', ...args], { cwd: root, encoding: 'utf8' });
        return { status: result.status, stdout: result.stdout, stderr: result.stderr };
      };
      const sha = (path: string): string => createHash('sha256').update(readFileSync(path)).digest('hex');
      const runtimeSays = (skeleton: string, atlas: string, dir: string): string | null => {
        try {
          loadPosable(skeleton, atlas, dir);
          return null;
        } catch (err) {
          return err instanceof Error ? err.message : String(err);
        }
      };
      const setupProbes: string[] = [];
      let donor: { name: string; out: string; says: string } | null = null;
      let atlasSays: string | null = null;
      let absentPage = '';
      const base = row === undefined ? '' : dirname(row.out);
      // The swapped-atlas pair sits beside the DONOR's build, so the donor atlas's relative page paths resolve and the
      // runtime meets the regions; the page case puts the same atlas two levels down, where they cannot (measured below).
      const dirs = {
        skeleton: join(base, 'rc18-skeleton'),
        atlas: '',
        page: join(base, 'rc18-page', 'elsewhere'),
        export: join(base, 'rc18-export'),
        indented: join(base, 'rc18-indented'),
        model: join(base, 'rc18-model'),
      };
      if (row === undefined) setupProbes.push('no gallery build to swap');
      else {
        for (const other of [...galleryBuilds].sort((x, y) => (x.name < y.name ? -1 : x.name > y.name ? 1 : 0))) {
          if (other.out === row.out) continue;
          const says = runtimeSays(join(other.out, 'skeleton.json'), join(row.out, 'skeleton.atlas'), row.out);
          if (says !== null) {
            donor = { name: other.name, out: other.out, says };
            break;
          }
        }
        if (donor === null) setupProbes.push(`no other gallery build's skeleton.json fails to load against ${row.name}'s atlas, so there is no swapped pair to refuse`);
        else {
          // Each a sibling of the row's build, so every atlas's relative page paths resolve as they do beside it.
          const copy = (dir: string, files: Record<string, string>): void => {
            rmSync(dir, { recursive: true, force: true });
            mkdirSync(dir, { recursive: true });
            for (const [name, from] of Object.entries(files)) copyFileSync(from, join(dir, name));
          };
          const own = (name: string): string => join(row.out, name);
          const theirs = (name: string): string => join(donor === null ? row.out : donor.out, name);
          copy(dirs.skeleton, { 'skeleton.json': theirs('skeleton.json'), 'skeleton.atlas': own('skeleton.atlas'), [MODEL_DOCUMENT_FILE]: own(MODEL_DOCUMENT_FILE) });
          dirs.atlas = join(dirname(donor.out), 'rc18-atlas');
          copy(dirs.atlas, { 'skeleton.json': own('skeleton.json'), 'skeleton.atlas': theirs('skeleton.atlas'), [MODEL_DOCUMENT_FILE]: own(MODEL_DOCUMENT_FILE) });
          copy(dirs.page, { 'skeleton.json': own('skeleton.json'), 'skeleton.atlas': theirs('skeleton.atlas'), [MODEL_DOCUMENT_FILE]: own(MODEL_DOCUMENT_FILE) });
          const firstPage = parseAtlasText(readFileSync(theirs('skeleton.atlas'), 'utf8')).pages[0]?.name ?? '';
          absentPage = resolve(dirs.page, firstPage);
          if (firstPage === '' || existsSync(absentPage)) setupProbes.push(`${donor.name}'s first page resolves from ${dirs.page} (${absentPage}), so the page case has no page missing`);
          copy(dirs.export, { 'skeleton.json': theirs('skeleton.json'), 'skeleton.atlas': own('skeleton.atlas') });
          copy(dirs.indented, { 'skeleton.atlas': own('skeleton.atlas'), [MODEL_DOCUMENT_FILE]: own(MODEL_DOCUMENT_FILE) });
          writeFileSync(join(dirs.indented, 'skeleton.json'), `${JSON.stringify(JSON.parse(readFileSync(own('skeleton.json'), 'utf8')), null, 1)}\n`);
          copy(dirs.model, { 'skeleton.json': own('skeleton.json'), 'skeleton.atlas': own('skeleton.atlas'), [MODEL_DOCUMENT_FILE]: theirs(MODEL_DOCUMENT_FILE) });
          atlasSays = runtimeSays(join(dirs.atlas, 'skeleton.json'), join(dirs.atlas, 'skeleton.atlas'), dirs.atlas);
          if (atlasSays === null) setupProbes.push(`${row.name}'s skeleton loads against ${donor.name}'s atlas, so the swapped-atlas pair has nothing to refuse`);
        }
      }
      const recordedIn = (modelPath: string): string => (JSON.parse(readFileSync(modelPath, 'utf8')) as { spine: { sha256: string } }).spine.sha256;
      /** Today's poser line for a skeleton.json that is not the one the document records — held to the byte. */
      const digestLine = (dir: string): string => {
        const model = join(dir, MODEL_DOCUMENT_FILE);
        const skeleton = join(dir, 'skeleton.json');
        return (
          `spine-core — the core refused ${model}: ${skeleton} is not the skeleton.json ${model} was written beside: its sha256 is ${sha(skeleton)}, ` +
          `the document records ${recordedIn(model)} — the Spine file was edited or replaced after the build, and the core would draw the build's rig instead of it`
        );
      };
      const stacked = (text: string): boolean => /\n\s+at \S+ \(/.test(text);
      /** RC18's probes over the tree at `root`, for the steps asked: empty is the tree green. */
      const readSwapped = (root: string, label: string, steps: ReadonlySet<SwapStep>): string[] => {
        const out: string[] = [...setupProbes];
        if (row === undefined || donor === null || out.length > 0) return out;
        const frames = existsSync(join(base, 'ch01-frames', FRAMES_SIDECAR)) ? join(base, 'ch01-frames') : join(base, 'render');
        /** One refused run: exit 2, the first stderr line `want` (prefix) carrying every `parts`, no stack, nothing at `wrote`. */
        const refused = (name: string, args: string[], wrote: string, want: string, parts: readonly string[]): void => {
          const run = runAt(root, args);
          const said = run.stderr.trim().split('\n').find((l) => l.startsWith('rigc ')) ?? run.stderr.trim().split('\n')[0] ?? '';
          const missing = parts.filter((p) => !said.includes(p));
          if (run.status !== 2) out.push(`${label}: ${name} exited ${run.status}, not 2 — ${JSON.stringify(said.slice(0, 200))}`);
          else if (!said.startsWith(want)) out.push(`${label}: ${name} said ${JSON.stringify(said.slice(0, 240))}, not ${JSON.stringify(want.slice(0, 120))}…`);
          else if (missing.length > 0) out.push(`${label}: ${name}'s refusal does not carry ${missing.map((p) => JSON.stringify(p.slice(0, 80))).join(', ')}`);
          if (stacked(run.stderr)) out.push(`${label}: ${name} printed a stack`);
          if (existsSync(wrote)) out.push(`${label}: ${name} wrote ${wrote}`);
        };
        const pairSays = (dir: string, why: string, runtime: string): { want: (cmd: string) => string; parts: string[] } => ({
          want: (cmd) => `rigc ${cmd}: ${join(dir, 'skeleton.json')} does not load against ${join(dir, 'skeleton.atlas')}: spine-core draws this pair (${why}`,
          parts: [`and could not resolve it — ${JSON.stringify(runtime)}. `, `${dir} is not one build: `],
        });
        if (steps.has('skeleton') || steps.has('bench')) {
          const model = join(dirs.skeleton, MODEL_DOCUMENT_FILE);
          const says = pairSays(dirs.skeleton, `the core refused ${model}: ${join(dirs.skeleton, 'skeleton.json')} is not the skeleton.json ${model} was written beside: `, donor.says);
          const digests = [sha(join(dirs.skeleton, 'skeleton.json')), recordedIn(model)];
          const at = (step: string): string => join(work, `rc18-${label}-${step}`);
          const runs: Array<[string, string, string[], string]> = steps.has('skeleton')
            ? [
                ['render', 'render', ['render', '--candidate', dirs.skeleton, '--out', at('render')], at('render')],
                ['render --geometry', 'render', ['render', '--candidate', dirs.skeleton, '--geometry', '--out', at('geometry')], at('geometry')],
                ['check', 'check', ['check', '--candidate', dirs.skeleton, '--frames', frames, '--json', join(at('check'), 'check.json')], at('check')],
              ]
            : [];
          if (steps.has('bench')) runs.push(['bench --frames', 'bench', ['bench', '3', '--candidate', dirs.skeleton, '--frames', frames, '--json', join(at('bench'), 'bench.json')], at('bench')]);
          for (const [name, cmd, args, wrote] of runs) refused(`${name} of another build's skeleton.json`, args, wrote, says.want(cmd), [...says.parts, ...digests]);
        }
        if (steps.has('atlas') && atlasSays !== null) {
          const model = join(dirs.atlas, MODEL_DOCUMENT_FILE);
          const says = pairSays(dirs.atlas, `the core refused ${model}: the atlas beside ${model} is not the one it was written beside: `, atlasSays);
          refused("render of another build's atlas", ['render', '--candidate', dirs.atlas, '--out', join(work, `rc18-${label}-atlas`)], join(work, `rc18-${label}-atlas`), says.want('render'), says.parts);
        }
        if (steps.has('page')) {
          const model = join(dirs.page, MODEL_DOCUMENT_FILE);
          refused(
            "render of another build's atlas whose pages are not here",
            ['render', '--candidate', dirs.page, '--out', join(work, `rc18-${label}-page`)],
            join(work, `rc18-${label}-page`),
            `rigc render: nothing at ${absentPage}: ${join(dirs.page, 'skeleton.atlas')} names it as a page, and spine-core draws this pair through that atlas (the core refused ${model}: the atlas beside ${model} is not the one it was written beside: `,
            ["so an atlas copied from another build's directory names pages that are not here. ", `${dirs.page} is not one build: `],
          );
        }
        if (steps.has('export')) {
          const skeleton = join(dirs.export, 'skeleton.json');
          refused(
            'render of an export beside an atlas it was not exported with',
            ['render', '--candidate', dirs.export, '--out', join(work, `rc18-${label}-export`)],
            join(work, `rc18-${label}-export`),
            `rigc render: ${skeleton} does not load against ${join(dirs.export, 'skeleton.atlas')}: spine-core draws this pair (no ${MODEL_DOCUMENT_FILE} beside ${skeleton} — a Spine export, not a rigc build)`,
            [`and could not resolve it — ${JSON.stringify(donor.says)}. `, 'The skeleton and the atlas are not one pair: '],
          );
        }
        if (steps.has('core')) {
          const model = join(dirs.skeleton, MODEL_DOCUMENT_FILE);
          refused(
            "render --poser core of another build's skeleton.json",
            ['render', '--candidate', dirs.skeleton, '--poser', 'core', '--out', join(work, `rc18-${label}-core`)],
            join(work, `rc18-${label}-core`),
            `rigc render: --poser core: the core refused ${model}: ${join(dirs.skeleton, 'skeleton.json')} is not the skeleton.json ${model} was written beside: `,
            [sha(join(dirs.skeleton, 'skeleton.json')), recordedIn(model)],
          );
        }
        if (steps.has('loads')) {
          for (const [what, dir] of [['the row\'s own skeleton.json re-indented', dirs.indented], ['another build\'s model document beside the row\'s pair', dirs.model]] as const) {
            const run = runAt(root, ['render', '--candidate', dir, '--out', join(work, `rc18-${label}-${basename(dir)}`)]);
            const line = poserLine(run.stdout);
            if (run.status !== 0 || line !== digestLine(dir)) out.push(`${label}: ${what} rendered with exit ${run.status} and poser line ${JSON.stringify(line.slice(0, 240))}, not today's line — ${JSON.stringify(run.stderr.trim().split('\n')[0]?.slice(0, 160) ?? '')}`);
          }
        }
        return out;
      };
      {
        const probes = readSwapped(ROOT, 'tree', SWAPPED);
        const held = probes.length === 0;
        say(
          'RC18_A_DIRECTORY_WHOSE_FILES_ARE_NOT_ONE_BUILD_IS_REFUSED_BY_NAME_WHERE_THE_RUNTIME_CANNOT_LOAD_IT',
          held,
          probeDetail(
            held,
            probes,
            `${row?.name ?? '(none)'} with ${donor?.name ?? '(none)'}'s skeleton.json beside its own document and atlas, the runtime saying ${JSON.stringify(donor?.says ?? '')}: ` +
              'render, render --geometry, check and bench --frames exit 2 naming the skeleton, the atlas, both digests, the runtime\'s words and that the directory is not one build — no stack, nothing written; ' +
              `${donor?.name ?? '(none)'}'s atlas beside the row's skeleton and document (the runtime: ${JSON.stringify(atlasSays ?? '')}) and an export beside an atlas it was not exported with are refused the same way, ` +
              "the same atlas where its pages do not resolve is refused naming the first page that is not there, and --poser core is that flag's refusal; " +
              "the row's skeleton re-indented and another build's document beside the row's pair still render, with today's poser line to the byte",
          ),
          'issue #1033: the digest refused another build\'s skeleton.json and the fallback handed it to spine-core, which threw at the first region the atlas lacks — exit 1 and a stack, ' +
            'where every other way a candidate is not one build is said by name. Only the swapped files run through the command show what it says',
        );
      }
      // RC19 — each plant in its own copy of the tree (RC12's `plantTree`), read through RC18's probes. `bench` needs the
      // ladder's corpus, which a copy of the tree does not carry, so the plants read the other commands.
      {
        const plantProbes19: string[] = [];
        const reds19: string[] = [];
        const plants19: Array<{ label: string; file: string; from: string; to: string; steps: SwapStep[]; expect: string }> = [
          {
            label: 'no-catch',
            file: join('src', 'render.ts'),
            from: '    throw refuse(err instanceof Error ? err.message : String(err));\n',
            to: '    throw err;\n',
            steps: ['skeleton'],
            expect: 'exited 1, not 2',
          },
          {
            label: 'no-exit',
            file: join('src', 'cli', 'shared.ts'),
            from: '  if (err instanceof CandidatePairError) {\n',
            to: '  if (err instanceof CandidatePairError && command === "planted") {\n',
            steps: ['skeleton'],
            expect: 'printed a stack',
          },
          {
            label: 'no-page-check',
            file: join('src', 'render_shared.ts'),
            from: '    if (!existsSync(path)) throw absent(resolve(path));\n',
            to: '    if (path === "planted") throw absent(resolve(path));\n',
            steps: ['page'],
            expect: 'exited 1, not 2',
          },
          {
            label: 'no-core-clause',
            file: join('src', 'render_shared.ts'),
            from: "    forced === 'core' && choice !== null && choice.core === null ? new PoserChoiceError(",
            to: "    forced === 'planted' && choice !== null && choice.core === null ? new PoserChoiceError(",
            steps: ['core'],
            expect: 'said "rigc render: ',
          },
        ];
        for (const plant of plants19) {
          const { root, occurrences } = plantTree(`rc19-${plant.label}`, plant.file, plant.from, plant.to);
          if (occurrences !== 1) {
            plantProbes19.push(`the ${plant.label} plant found ${occurrences} occurrence(s) of its line in ${plant.file}, not 1`);
            continue;
          }
          const read = readSwapped(root, plant.label, new Set(plant.steps));
          if (read.length === 0) plantProbes19.push(`the ${plant.label} plant (${plant.file}) left RC18's ${plant.steps.join(', ')} green`);
          else if (!read.some((p) => p.includes(plant.expect))) plantProbes19.push(`the ${plant.label} plant read red for another reason: ${read[0].slice(0, 200)}`);
          else reds19.push(`${plant.label} (${plant.steps.join(', ')}: ${read.length} probe(s))`);
        }
        const held19 = plantProbes19.length === 0 && reds19.length === plants19.length;
        say(
          'RC19_THE_CATCH_REMOVED_THE_EXIT_MAPPING_REMOVED_THE_PAGE_CHECK_REMOVED_OR_THE_POSER_CORE_CLAUSE_DROPPED_TURNS_RC18_RED',
          held19,
          probeDetail(
            held19,
            plantProbes19,
            "in copies of the tree: src/render.ts rethrowing the runtime's error where the pair does not load, src/cli/shared.ts no longer mapping the refusal to exit 2, src/render_shared.ts no longer looking for a page before reading it, " +
              `and --poser core's clause dropped so the pair refusal speaks for the flag — RC18's probes red on each: ${reds19.join('; ')}`,
          ),
          'RC18 reads a refusal off the command; the plants are what show it is the catch that makes it one, the mapping that makes it exit 2 with no stack, the page check that names the page, ' +
            'and the clause that keeps --poser core saying the flag\'s refusal rather than a fallback it never draws',
        );
      }
      // --- RC20–RC23: bonedist's pairs, a build moved away from its pages, a skeleton that is not JSON (issue #1042) --
      //
      // `bonedist` loaded both sides through `loadPosable`, which RC18's refusal
      // left unguarded: RC18's swapped skeleton died there with the runtime's
      // throw and a stack, exit 1, on the candidate side and on the reference
      // side alike, and so did `bench --bones`, which runs it. RC20 holds both
      // sides and `bench --bones` to the same refusal by name (`spine-core poses
      // this pair`, the side named, exit 2, no stack, nothing written) — and a
      // build moved two directories down, whose pages do not resolve there, to
      // the same figures as the build in place: `bonedist` samples no pixel and
      // no longer opens a page. RC21 holds `render`, `check` and `render --poser
      // spine` on that moved build to the page's refusal — it died on the core's
      // own page read with an ENOENT and a stack, and `--poser spine` called the
      // directory "not one build", which of a build moved whole is false. RC22
      // holds `render`, `check`, `bench` and `bonedist` on a skeleton that is not
      // JSON to `cannot read <path>`, as `diff`, `preview`, `vote` and `ingest`
      // already said it. RC23 plants each guard out in a copy of the tree and
      // reads RC20–RC22's probes red on each.
      {
        // `bench` is `bench --bones` on the swapped skeleton and `benchJson` plain `bench` on the skeleton that is not JSON: both read on the tree only.
        type Step1042 = 'bonedist' | 'bench' | 'moved' | 'json' | 'benchJson';
        const movedRoot = join(base, 'rc20-moved');
        const moved = join(movedRoot, 'x', 'y');
        const notJson = join(base, 'rc20-json');
        const setup1042: string[] = [];
        let movedPage = '';
        if (row !== undefined) {
          rmSync(movedRoot, { recursive: true, force: true });
          mkdirSync(moved, { recursive: true });
          for (const name of ['skeleton.json', 'skeleton.atlas', MODEL_DOCUMENT_FILE]) copyFileSync(join(row.out, name), join(moved, name));
          const first = parseAtlasText(readFileSync(join(row.out, 'skeleton.atlas'), 'utf8')).pages[0]?.name ?? '';
          movedPage = resolve(moved, first);
          if (first === '' || existsSync(movedPage)) setup1042.push(`${row.name}'s first page resolves from ${moved} (${movedPage}), so the moved build has no page missing`);
          rmSync(notJson, { recursive: true, force: true });
          mkdirSync(notJson, { recursive: true });
          copyFileSync(join(row.out, 'skeleton.atlas'), join(notJson, 'skeleton.atlas'));
          copyFileSync(join(row.out, MODEL_DOCUMENT_FILE), join(notJson, MODEL_DOCUMENT_FILE));
          writeFileSync(join(notJson, 'skeleton.json'), 'not json {\n');
        }
        /** RC20–RC22's probes over the tree at `root`, for the steps asked: empty is the tree green. */
        const read1042 = (root: string, label: string, steps: ReadonlySet<Step1042>): string[] => {
          const out: string[] = [...setupProbes, ...setup1042];
          if (row === undefined || donor === null || out.length > 0) return out;
          const frames = existsSync(join(base, 'ch01-frames', FRAMES_SIDECAR)) ? join(base, 'ch01-frames') : join(base, 'render');
          const at = (step: string): string => join(work, `rc20-${label}-${step}`);
          /** One refused run: exit 2, the first `rigc` line starting `want` and carrying every `parts` and none of `absent`, no stack, nothing at `wrote`. */
          const refused = (name: string, args: string[], wrote: string, want: string, parts: readonly string[], absent: readonly string[] = []): void => {
            const run = runAt(root, args);
            const said = run.stderr.trim().split('\n').find((l) => l.startsWith('rigc')) ?? run.stderr.trim().split('\n')[0] ?? '';
            const missing = parts.filter((p) => !said.includes(p));
            const present = absent.filter((p) => said.includes(p));
            if (run.status !== 2) out.push(`${label}: ${name} exited ${run.status}, not 2 — ${JSON.stringify(said.slice(0, 200))}`);
            else if (!said.startsWith(want)) out.push(`${label}: ${name} said ${JSON.stringify(said.slice(0, 260))}, not ${JSON.stringify(want.slice(0, 160))}…`);
            else if (missing.length > 0) out.push(`${label}: ${name}'s refusal does not carry ${missing.map((p) => JSON.stringify(p.slice(0, 80))).join(', ')}`);
            if (present.length > 0) out.push(`${label}: ${name} says ${present.map((p) => JSON.stringify(p)).join(', ')}`);
            if (stacked(run.stderr)) out.push(`${label}: ${name} printed a stack`);
            if (existsSync(wrote)) out.push(`${label}: ${name} wrote ${wrote}`);
          };
          const poses = (dir: string, side: 'candidate' | 'reference', cmd: string): string =>
            `rigc ${cmd}: ${join(dir, 'skeleton.json')} does not load against ${join(dir, 'skeleton.atlas')}: spine-core poses this pair (bonedist's ${side}: `;
          const runtime = `and could not resolve it — ${JSON.stringify(donor.says)}. `;
          if (steps.has('bonedist')) {
            refused(
              "bonedist of another build's skeleton.json as the candidate",
              ['bonedist', '--candidate', dirs.skeleton, '--reference', row.out, '--bones', 'identity', '--json', join(at('bd-candidate'), 'bonedist.json')],
              at('bd-candidate'),
              poses(dirs.skeleton, 'candidate', 'bonedist'),
              [runtime, `${dirs.skeleton} is not one build: `],
            );
            refused(
              'bonedist of an export beside an atlas it was not exported with as the reference',
              ['bonedist', '--candidate', row.out, '--reference', dirs.export, '--bones', 'identity', '--json', join(at('bd-reference'), 'bonedist.json')],
              at('bd-reference'),
              poses(dirs.export, 'reference', 'bonedist'),
              [runtime, 'The skeleton and the atlas are not one pair: '],
            );
            // The moved build measures what the build in place measures: the same report, its own paths aside.
            const inPlace = runAt(root, ['bonedist', '--candidate', row.out, '--reference', row.out, '--bones', 'identity', '--all-bones']);
            const away = runAt(root, ['bonedist', '--candidate', moved, '--reference', row.out, '--bones', 'identity', '--all-bones']);
            if (inPlace.status !== 0) out.push(`${label}: bonedist of ${row.name} against itself exited ${inPlace.status} — ${JSON.stringify(inPlace.stderr.trim().split('\n')[0] ?? '')}`);
            else if (away.status !== 0) out.push(`${label}: bonedist of a build moved away from its pages exited ${away.status}, not 0 — ${JSON.stringify(away.stderr.trim().split('\n')[0]?.slice(0, 200) ?? '')}`);
            else if (away.stdout.split(moved).join(row.out) !== inPlace.stdout) out.push(`${label}: bonedist of a build moved away from its pages printed another report than the build in place`);
          }
          if (steps.has('bench')) {
            refused(
              "bench --bones of another build's skeleton.json",
              ['bench', '3', '--candidate', dirs.skeleton, '--bones', 'identity', '--json', join(at('bench'), 'bench.json')],
              at('bench'),
              poses(dirs.skeleton, 'candidate', 'bench'),
              [runtime, `${dirs.skeleton} is not one build: `],
            );
          }
          if (steps.has('moved')) {
            const model = join(moved, MODEL_DOCUMENT_FILE);
            const away = 'so a build moved or copied away from the directory it was built in names pages that are not here — ';
            const core = (cmd: string): string =>
              `rigc ${cmd}: nothing at ${movedPage}: ${model} names it as a page, and the core draws this build from it. A page path is relative to the build's directory, ${away}`;
            refused('render of a build moved away from its pages', ['render', '--candidate', moved, '--out', at('moved-render')], at('moved-render'), core('render'), ['--copy-images'], ['is not one build']);
            refused(
              'check of a build moved away from its pages',
              ['check', '--candidate', moved, '--frames', frames, '--json', join(at('moved-check'), 'check.json')],
              at('moved-check'),
              core('check'),
              ['--copy-images'],
              ['is not one build'],
            );
            refused(
              'render --poser spine of a build moved away from its pages',
              ['render', '--candidate', moved, '--poser', 'spine', '--out', at('moved-spine')],
              at('moved-spine'),
              `rigc render: nothing at ${movedPage}: ${join(moved, 'skeleton.atlas')} names it as a page, and spine-core draws this pair through that atlas (--poser spine). A page path is relative to the atlas's own directory`,
              [`, ${away}`],
              ['is not one build'],
            );
          }
          if (steps.has('json')) {
            const want = `rigc: cannot read ${join(notJson, 'skeleton.json')}: `;
            const runs: Array<[string, string[], string]> = [
              ['render', ['render', '--candidate', notJson, '--out', at('json-render')], at('json-render')],
              ['check', ['check', '--candidate', notJson, '--frames', frames, '--json', join(at('json-check'), 'check.json')], at('json-check')],
              ['bonedist', ['bonedist', '--candidate', notJson, '--reference', row.out, '--bones', 'identity', '--json', join(at('json-bonedist'), 'bonedist.json')], at('json-bonedist')],
            ];
            if (steps.has('benchJson')) runs.push(['bench', ['bench', '3', '--candidate', notJson, '--json', join(at('json-bench'), 'bench.json')], at('json-bench')]);
            for (const [cmd, args, wrote] of runs) refused(`${cmd} of a skeleton.json that is not JSON`, args, wrote, want, ['(line 1, column 1)']);
          }
          return out;
        };
        {
          const probes = read1042(ROOT, 'tree', new Set<Step1042>(['bonedist', 'bench']));
          const held = probes.length === 0;
          say(
            'RC20_BONEDIST_REFUSES_A_PAIR_IT_CANNOT_POSE_BY_NAME_ON_EITHER_SIDE_AND_MEASURES_A_BUILD_WHOSE_PAGES_ARE_ELSEWHERE',
            held,
            probeDetail(
              held,
              probes,
              `${row?.name ?? '(none)'} with ${donor?.name ?? '(none)'}'s skeleton.json as bonedist's candidate, an export beside an atlas it was not exported with as its reference, and bench --bones on the first: ` +
                "exit 2 naming the side, both files, the runtime's words and whether the directory is one build — no stack, nothing written; " +
                `${row?.name ?? '(none)'} moved two directories down, where its pages do not resolve, measured by bonedist to the same report as in place`,
            ),
            'issue #1042: bonedist loaded both sides through the loader RC18 left unguarded, so the pair render refuses by name died there with the runtime\'s throw and a stack — ' +
              'and it read page images no figure of it samples, so a build whose pages are elsewhere died on an ENOENT for nothing it measures',
          );
        }
        {
          const probes = read1042(ROOT, 'tree', new Set<Step1042>(['moved']));
          const held = probes.length === 0;
          say(
            'RC21_A_BUILD_MOVED_AWAY_FROM_ITS_PAGES_IS_REFUSED_NAMING_THE_PAGE_ON_EITHER_POSER_AND_NOT_CALLED_ANOTHER_BUILDS',
            held,
            probeDetail(
              held,
              probes,
              `${row?.name ?? '(none)'}'s three files two directories down: render and check name the first page that is not there, the model document that names it and the remedy, ` +
                'render --poser spine the atlas that names it — exit 2, no stack, nothing written, and neither says the directory is not one build',
            ),
            'issue #1042: the core read a moved build\'s pages with no check, so it died on readPlate\'s ENOENT and a stack; and the page refusal #1033 added called any directory with a model document ' +
              '"not one build", which under --poser spine — where the core was never asked — is false of a build moved whole',
          );
        }
        {
          const probes = read1042(ROOT, 'tree', new Set<Step1042>(['json', 'benchJson']));
          const held = probes.length === 0;
          say(
            'RC22_A_SKELETON_THAT_IS_NOT_JSON_IS_REFUSED_NAMING_THE_FILE_BY_RENDER_CHECK_BENCH_AND_BONEDIST',
            held,
            probeDetail(held, probes, 'render, check, bench and bonedist of a skeleton.json that is not JSON: exit 2, `rigc: cannot read <path>: …(line 1, column 1)`, no stack, nothing written'),
            'issue #1042: those four parsed the skeleton inside a loader and died on the SyntaxError and a stack, where diff, preview, vote and ingest already refused the same file by name',
          );
        }
        // RC23 — each guard planted out in its own copy of the tree (RC12's `plantTree`), read through RC20–RC22's probes. `bench` is read on the tree only, as RC19 reads it.
        {
          const plantProbes23: string[] = [];
          const reds23: string[] = [];
          const plants23: Array<{ label: string; file: string; from: string; to: string; steps: Step1042[]; expect: string }> = [
            {
              label: 'bonedist-catch',
              file: join('src', 'render.ts'),
              from: "(runtime) => pairRefusal(skeletonPath, paths, why, runtime, 'poses'));",
              to: '(runtime) => new Error(runtime));',
              steps: ['bonedist'],
              expect: 'exited 1, not 2',
            },
            {
              label: 'bonedist-pages',
              file: join('src', 'render.ts'),
              from: 'export function loadPosedSkeleton(skeletonPath: string, atlasPath: string, why: string): SkeletonData {\n',
              to: 'export function loadPosedSkeleton(skeletonPath: string, atlasPath: string, why: string): SkeletonData {\n  loadPosable(skeletonPath, atlasPath, dirname(atlasPath));\n',
              steps: ['bonedist'],
              expect: 'exited 1, not 0',
            },
            {
              label: 'page-check',
              file: join('src', 'render_shared.ts'),
              from: '    if (!existsSync(path)) throw absent(resolve(path));\n',
              to: '    if (path === "planted") throw absent(resolve(path));\n',
              steps: ['moved'],
              expect: 'exited 1, not 2',
            },
            {
              label: 'one-build-guess',
              file: join('src', 'render_shared.ts'),
              from: "refusedBuild: forced !== 'spine' }",
              to: 'refusedBuild: true }',
              steps: ['moved'],
              expect: 'says "is not one build"',
            },
            {
              label: 'json',
              file: join('src', 'cli', 'shared.ts'),
              from: '  parseJsonNamed(text, path);\n  return text;\n',
              to: '  return text;\n',
              steps: ['json'],
              expect: 'exited 1, not 2',
            },
          ];
          for (const plant of plants23) {
            const { root, occurrences } = plantTree(`rc23-${plant.label}`, plant.file, plant.from, plant.to);
            if (occurrences !== 1) {
              plantProbes23.push(`the ${plant.label} plant found ${occurrences} occurrence(s) of its line in ${plant.file}, not 1`);
              continue;
            }
            const read = read1042(root, plant.label, new Set(plant.steps));
            if (read.length === 0) plantProbes23.push(`the ${plant.label} plant (${plant.file}) left RC20–RC22's ${plant.steps.join(', ')} green`);
            else if (!read.some((p) => p.includes(plant.expect))) plantProbes23.push(`the ${plant.label} plant read red for another reason: ${read[0].slice(0, 200)}`);
            else reds23.push(`${plant.label} (${plant.steps.join(', ')}: ${read.length} probe(s))`);
          }
          const held23 = plantProbes23.length === 0 && reds23.length === plants23.length;
          say(
            'RC23_BONEDISTS_CATCH_OR_PAGE_FREE_LOAD_THE_PAGE_CHECK_THE_ONE_BUILD_CLAUSE_OR_THE_JSON_REFUSAL_PLANTED_OUT_TURNS_RC20_TO_RC22_RED',
            held23,
            probeDetail(
              held23,
              plantProbes23,
              "in copies of the tree: bonedist's refusal replaced by the runtime's own error, bonedist reading the page images again, the page check removed, " +
                `the "not one build" clause said whatever the poser, and the CLI's JSON refusal removed — RC20–RC22's probes red on each: ${reds23.join('; ')}`,
            ),
            'RC20–RC22 read refusals and a figure off the commands; the plants are what show it is each guard that makes them, and not something the commands happen to do',
          );
        }
      }
    }
  }

  // --- RC15–RC16: `explain` on a rigc build reads and poses its deform survey without spine-core (issue #1019) --
  //
  // The survey `explain`'s DEFORM block prints was posed through the core since
  // #969 and still read the skeleton's structure through spine-core, so
  // `explain` on a rigc build died under RC11's stub at the parse. RC15 runs
  // `explain` on every gallery build under the same hook: exit 0 and the
  // unstubbed run's stdout, line for line, and `--poser core` alike; `--poser
  // spine` — the reader and poser the flag asks for — refused naming the
  // runtime as what it needs, in the sentence RC11 holds `render` to. ⚠️ No
  // `explain` input is an export: it compiles a rig spec, so what it surveys
  // always carries the model document, and the runtime's reasons are the flag
  // and a fallback the block names. RC16 plants three faults in copies of the
  // tree and reads RC15's own probes red on each.
  {
    const probes: string[] = [];
    type Step = 'rows' | 'core' | 'spine';
    const dir = join(work, 'rc15');
    mkdirSync(dir, { recursive: true });
    const names = spineCoreImportNames(ROOT);
    const stub = writeSpineCoreStub(dir, names);
    const rigs = galleryBuilds
      .map((b) => ({ name: b.name, rig: join(ROOT, b.name, 'rig.json'), motion: join(ROOT, b.name, 'motion.json') }))
      .filter((r) => existsSync(r.rig) && existsSync(r.motion));
    const args = (r: (typeof rigs)[number], out: string, extra: readonly string[] = []): string[] => ['explain', '--rig', r.rig, '--motion', r.motion, '--out', out, ...extra];
    const touched = (stderr: string): string =>
      /SPINE_CORE_LOADED: [A-Za-z]\w*(?:\.\w+)*(?: \(new\)|\(\))?/.exec(stderr)?.[0] ?? JSON.stringify(stderr.trim().split('\n')[0]?.slice(0, 200) ?? '');
    const NEEDS = 'a rigc build the core poses reads nothing through it';
    /** The unstubbed twin of each row's run, its out directory written as `<out>`. */
    const plain = new Map<string, { status: number | null; stdout: string }>();
    let blocks = 0;
    /** RC15's probes over the tree at `root`, for the steps asked: empty is the tree green. */
    const readStubbed = (root: string, label: string, steps: ReadonlySet<Step>): string[] => {
      const out: string[] = [];
      if (rigs.length === 0) return ['no gallery rig to explain'];
      const twinOf = (r: (typeof rigs)[number]): { status: number | null; stdout: string } => {
        let twin = plain.get(r.name);
        if (twin === undefined) {
          const at = join(dir, `plain-${plain.size}`);
          const run = runCli(args(r, at));
          twin = { status: run.status, stdout: run.stdout.split(at).join('<out>') };
          plain.set(r.name, twin);
        }
        return twin;
      };
      const held = (r: (typeof rigs)[number], step: string, extra: readonly string[]): void => {
        const twin = twinOf(r);
        const at = join(dir, `${label}-${step}-${r.name.replace(/\W/g, '-')}`);
        const run = runCliStubbed(stub, root, args(r, at, extra));
        if (twin.status !== 0) out.push(`${label}: the unstubbed explain of ${r.name} exited ${twin.status}`);
        else if (run.status !== 0) out.push(`${label}: explain${extra.length > 0 ? ` ${extra.join(' ')}` : ''} of ${r.name} under the stub exited ${run.status} — ${touched(run.stderr)}`);
        else if (run.stdout.split(at).join('<out>') !== twin.stdout) out.push(`${label}: explain${extra.length > 0 ? ` ${extra.join(' ')}` : ''} of ${r.name} under the stub printed other lines than the unstubbed run`);
      };
      if (steps.has('rows')) for (const r of rigs) held(r, 'rows', []);
      // The flag's two readings, on the first row whose report carries a DEFORM block — measured off the unstubbed run.
      const deforming = rigs.find((r) => deformBlockOf(twinOf(r).stdout).length > 0);
      blocks = rigs.filter((r) => deformBlockOf(twinOf(r).stdout).length > 0).length;
      if (deforming === undefined) out.push(`${label}: no gallery rig's explain prints a DEFORM block, so the survey was not read`);
      else {
        if (steps.has('core')) held(deforming, 'core', ['--poser', 'core']);
        if (steps.has('spine')) {
          const run = runCliStubbed(stub, root, args(deforming, join(dir, `${label}-spine`), ['--poser', 'spine']));
          const said = run.stderr.trim().split('\n')[0] ?? '';
          const want = `rigc explain: the deform survey of ${deforming.rig} is posed through spine-core (--poser spine), and the runtime could not be used: SPINE_CORE_LOADED`;
          if (run.status !== 1 || !said.startsWith(want) || !said.includes(NEEDS)) out.push(`${label}: explain --poser spine under the stub exited ${run.status} saying ${JSON.stringify(said.slice(0, 200))}, not the runtime named as what --poser spine needs`);
        }
      }
      return out;
    };
    probes.push(...readStubbed(ROOT, 'tree', new Set<Step>(['rows', 'core', 'spine'])));
    const held = probes.length === 0;
    say(
      'RC15_EXPLAIN_ON_A_RIGC_BUILD_SURVEYS_ITS_DEFORM_KEYS_WITH_SPINE_CORE_STUBBED_AND_POSER_SPINE_IS_REFUSED_NAMING_THE_RUNTIME',
      held,
      probeDetail(
        held,
        probes,
        `every gallery rig (${rigs.length}, ${blocks} printing a DEFORM block) explained under a preload hook stubbing all ${names.length} spine-core name(s) the tree imports: ` +
          'exit 0 with the unstubbed run\'s lines, and --poser core alike on the first with a block; --poser spine there exits 1 naming the survey, the flag and the runtime as what it needs',
      ),
      'issue #1019: the deform survey was posed through the core and read the skeleton through spine-core, so `explain` of a rigc build still parsed the pair ' +
        'through the runtime at the survey\'s parse (RC11\'s census); only a run with the runtime made unusable shows what the command reaches',
    );

    // RC16 — each plant in its own copy of the tree (src/, cli.ts, package.json, the two tools src/ imports; node_modules linked, never written).
    const plantTree = (label: string, file: string, from: string, to: string): { root: string; occurrences: number } => {
      const root = join(work, `rc16-${label}`);
      mkdirSync(join(root, 'tools'), { recursive: true });
      cpSync(join(ROOT, 'src'), join(root, 'src'), { recursive: true });
      for (const f of ['cli.ts', 'package.json', join('tools', 'plate.ts'), join('tools', 'font5x7.ts')]) cpSync(join(ROOT, f), join(root, f));
      symlinkSync(join(ROOT, 'node_modules'), join(root, 'node_modules'), 'dir');
      const text = readFileSync(join(root, file), 'utf8');
      const occurrences = text.split(from).length - 1;
      writeFileSync(join(root, file), text.split(from).join(to));
      return { root, occurrences };
    };
    const plantProbes: string[] = [];
    const reds: string[] = [];
    const plants: Array<{ label: string; file: string; from: string; to: string; steps: Step[]; expect: string }> = [
      {
        label: 'slider-read',
        // Since issue #1052 the model path is `src/deformbuild.ts`'s and reaches spine-core's reader only through the seam, so the read is routed there.
        file: join('src', 'deformbuild.ts'),
        from: '    return surveyOfModel(doc, exempt);\n',
        to: "    spineSurveyFor(label, 'a planted structure read').throughSpine(label, 'a planted structure read', input, exempt);\n    return surveyOfModel(doc, exempt);\n",
        steps: ['rows'],
        expect: 'SPINE_CORE_LOADED',
      },
      {
        label: 'default-spine',
        file: join('src', 'cli', 'core_commands.ts'),
        from: "poser === undefined ? 'auto' :",
        to: "poser === undefined ? 'spine-core' :",
        steps: ['rows'],
        expect: 'SPINE_CORE_LOADED',
      },
      {
        label: 'no-sentence',
        file: join('src', 'deformmeasure.ts'),
        from: '    void TextureAtlas.prototype;\n',
        to: '',
        steps: ['spine'],
        expect: 'not the runtime named as what --poser spine needs',
      },
    ];
    for (const plant of plants) {
      const { root, occurrences } = plantTree(plant.label, plant.file, plant.from, plant.to);
      if (occurrences !== 1) {
        plantProbes.push(`the ${plant.label} plant found ${occurrences} occurrence(s) of its line in ${plant.file}, not 1`);
        continue;
      }
      const read = readStubbed(root, plant.label, new Set(plant.steps));
      if (read.length === 0) plantProbes.push(`the ${plant.label} plant (${plant.file}) left RC15's ${plant.steps.join(', ')} green`);
      else if (!read.some((p) => p.includes(plant.expect))) plantProbes.push(`the ${plant.label} plant read red for another reason: ${read[0].slice(0, 200)}`);
      else reds.push(`${plant.label} (${plant.steps.join(', ')}: ${read.length} probe(s))`);
    }
    const plantsHeld = plantProbes.length === 0 && reds.length === plants.length;
    say(
      'RC16_A_STRUCTURE_READ_ROUTED_THROUGH_SPINE_CORE_A_DEFAULT_THROUGH_IT_OR_A_MISSING_SENTENCE_TURNS_RC15_RED',
      plantsHeld,
      probeDetail(
        plantsHeld,
        plantProbes,
        `in copies of the tree: the survey's model path routed back through spine-core's reader in src/deformbuild.ts, explain's survey defaulted to spine-core in src/cli/core_commands.ts, ` +
          `and the runtime probe that names what --poser spine needs removed — RC15's probes red on each: ${reds.join('; ')}`,
      ),
      'RC15 reads green on a tree whose explain never touches the runtime and on a stub that touches nothing alike; the plants are what show the stub ' +
        'sees one structure read on the core path, a default that is not the core, and a refusal without its sentence',
    );
  }

  // --- RC24–RC26: an entry that links nothing of spine-core (issue #1052) --
  //
  // RC11 makes the runtime unusable and shows what a command REACHES; it cannot
  // show what an entry LINKS, because the stub is a module the loader finds. So
  // RC24 builds the state the package is in when it is not installed — a copy
  // of what a checkout runs, with an `node_modules` of its own that holds
  // nothing (`absentTree`), never a write into a real one — and runs the second
  // entry there on the cheapest gallery build RC11 drew: `--help`, `--version`,
  // and `render`, `render --geometry`, `check`, `explain`, `pose` and `chainfit`,
  // each held to `cli.ts` in this tree (exit 0, the same lines, every file the
  // same bytes); an export, `--poser spine`, a fallback and a runtime command
  // refused by name. Its positive control is the full entry in the same copy,
  // which must fail to link naming the package — the proof the copy is the
  // absent state at all. RC25 reads the same fact off the disk without running
  // anything: the second entry's static closure, and the chain into a module
  // that imports the runtime where there is one. RC26 holds each command's
  // `runtime` mark to the closure of the module that registers its body.
  //
  // 💰 Cost: `pose` and `chainfit` are held on a narrowed search (two parts, a
  // scale and rotation window, `--anchor`, one pass) — the default search over
  // every part runs 13–40 s per entry on a gallery frame, and the PR of #1052
  // carries those runs in full. Everything else runs as a user types it.
  {
    const row = [...galleryBuilds].sort((x, y) => statSync(join(x.out, 'skeleton.json')).size - statSync(join(y.out, 'skeleton.json')).size || (x.name < y.name ? -1 : 1))[0];
    const spec = row === undefined ? '' : join(ROOT, row.name);
    const probes24: string[] = [];
    let figures24 = '';
    let held25 = false;
    let detail25 = '';
    const probes25: string[] = [];
    if (row === undefined || !existsSync(join(spec, 'rig.json')) || !existsSync(join(spec, 'parts'))) {
      probes24.push(`no gallery build with its spec beside it to run (${row?.name ?? 'none'})`);
    } else {
      const tree = absentTree(join(work, 'rc24-tree'));
      const full = runCli(['--version']);
      // The positive control: the absent state is real only if the full entry cannot link in it.
      const control = runEntryIn(tree, 'cli.ts', ['--version'], work);
      if (control.status !== 1 || !control.stderr.includes("Cannot find module '@esotericsoftware/spine-core'")) {
        probes24.push(`the copy is not the absent state: cli.ts --version there exited ${control.status} — ${JSON.stringify(control.stderr.trim().split('\n')[0] ?? '')}`);
      }
      const version = runEntryIn(tree, 'cli_core.ts', ['--version'], work);
      if (version.status !== 0 || version.stdout !== full.stdout) probes24.push(`cli_core.ts --version exited ${version.status} printing ${JSON.stringify(version.stdout.trim())}, not ${JSON.stringify(full.stdout.trim())} — ${JSON.stringify(version.stderr.trim().split('\n')[0] ?? '')}`);
      // --help: the commands whose `runtime` is false, every usage line of each, and none of any other.
      const help = runEntryIn(tree, 'cli_core.ts', ['--help'], work);
      const runs = entryCommands(false);
      // The commands the entry does not run: since issue #1060 `build` has a body in both, documented by its own lines here (RC32).
      const others = COMMANDS.filter((doc) => !runs.some((run) => run.name === doc.name));
      if (help.status !== 0) probes24.push(`cli_core.ts --help exited ${help.status}`);
      for (const doc of runs) for (const line of doc.usage) if (!help.stdout.includes(`  ${line}\n`)) probes24.push(`cli_core.ts --help leaves out ${doc.name}'s usage line ${JSON.stringify(line.slice(0, 60))}`);
      for (const doc of others) for (const line of doc.usage) if (help.stdout.includes(`  ${line}\n`)) probes24.push(`cli_core.ts --help prints ${doc.name}'s usage line, a command it does not run`);
      if (help.stdout.includes('--profile spine|rig-play:')) probes24.push('cli_core.ts --help prints the --profile paragraph, about commands it does not run');
      // The commands, each in both entries; `dir` stands for where the run writes.
      const parts = join(spec, 'parts');
      const two = join(work, 'rc24-two-parts');
      mkdirSync(two, { recursive: true });
      // The two smallest part images by their bytes — chosen by measurement, so no part is named here.
      for (const name of readdirSync(parts).filter((f) => f.endsWith('.png')).sort((x, y) => statSync(join(parts, x)).size - statSync(join(parts, y)).size || (x < y ? -1 : 1)).slice(0, 2)) cpSync(join(parts, name), join(two, name));
      const ref = join(work, 'rc24-reference');
      const refRun = runCli(['render', '--candidate', row.out, '--out', ref]);
      const firstSet = existsSync(ref) ? readdirSync(ref).filter((f) => statSync(join(ref, f)).isDirectory()).sort()[0] : undefined;
      const frame = firstSet === undefined ? '' : join(ref, firstSet, 'f0000.png');
      if (refRun.status !== 0 || !existsSync(frame)) probes24.push(`the reference render cli.ts drew for check, pose and chainfit exited ${refRun.status} with no ${frame || 'frame set'}`);
      const anchor = join(work, 'rc24-anchor.json');
      const cases: Array<{ name: string; args: (dir: string) => string[] }> = [
        { name: 'render', args: (dir) => ['render', '--candidate', row.out, '--max', '96', '--out', dir] },
        { name: 'render --geometry', args: (dir) => ['render', '--candidate', row.out, '--geometry', '--max', '96', '--out', dir] },
        { name: 'check', args: (dir) => ['check', '--candidate', row.out, '--frames', ref, '--json', join(dir, 'check.json')] },
        { name: 'explain', args: (dir) => ['explain', '--rig', join(spec, 'rig.json'), '--motion', join(spec, 'motion.json'), '--images', parts, '--out', dir] },
        { name: 'pose', args: (dir) => ['pose', '--images', two, '--frame', frame, '--scale', '0.45,0.6', '--rotation', '-20,20', '--out', join(dir, 'pose.json')] },
        { name: 'chainfit', args: (dir) => ['chainfit', '--candidate', row.out, '--images', parts, '--frame', frame, '--anchor', anchor, '--hinge', '-10,10', '--passes', '1', '--out', join(dir, 'chainfit.json')] },
      ];
      let files = 0;
      // ⚡ Issue #1128: each case's two runs write into their own directories and
      // read only what is already on disk — except `chainfit`, whose --anchor is
      // the pose the `pose` case's cli.ts run wrote. So every case but chainfit
      // runs through `inParallel`, the anchor is copied, then chainfit's pair
      // does; the loop below reads them in the order it always ran them.
      const caseDir = (side: 'full' | 'core', i: number): string => join(work, `rc24-${side}-${i}`);
      for (const i of cases.keys()) {
        mkdirSync(caseDir('full', i), { recursive: true });
        mkdirSync(caseDir('core', i), { recursive: true });
      }
      const pairUnits = (i: number): ParallelUnit[] => [
        { argv: [process.execPath, 'cli.ts', ...cases[i].args(caseDir('full', i))], cwd: ROOT },
        { argv: [process.execPath, join(tree, 'cli_core.ts'), ...cases[i].args(caseDir('core', i))], cwd: work, maxBuffer: 64 * 1024 * 1024 },
      ];
      const caseRuns = new Map<number, UnitResult[]>();
      const before = [...cases.keys()].filter((i) => cases[i].name !== 'chainfit');
      const firstRuns = inParallel(before.flatMap(pairUnits));
      before.forEach((i, k) => caseRuns.set(i, firstRuns.slice(2 * k, 2 * k + 2)));
      const poseAt = cases.findIndex((c) => c.name === 'pose');
      if (poseAt >= 0 && existsSync(join(caseDir('full', poseAt), 'pose.json'))) cpSync(join(caseDir('full', poseAt), 'pose.json'), anchor);
      const after = [...cases.keys()].filter((i) => cases[i].name === 'chainfit');
      const lastRuns = inParallel(after.flatMap(pairUnits));
      after.forEach((i, k) => caseRuns.set(i, lastRuns.slice(2 * k, 2 * k + 2)));
      for (const [i, c] of cases.entries()) {
        const a = caseDir('full', i);
        const b = caseDir('core', i);
        const pair = caseRuns.get(i);
        if (pair === undefined || pair.length !== 2) throw new Error(`RC24: case ${c.name} was handed to no batch`);
        const [twin, run] = pair;
        const fa = dirDigests(a);
        const fb = dirDigests(b);
        const differ = digestDifferences(fb, fa);
        files += fb.size;
        if (twin.status !== 0) probes24.push(`${c.name}: cli.ts exited ${twin.status} — ${JSON.stringify(twin.stderr.trim().split('\n')[0] ?? '')}`);
        else if (run.status !== 0) probes24.push(`${c.name}: cli_core.ts with the package absent exited ${run.status} — ${JSON.stringify(run.stderr.trim().split('\n')[0] ?? '')}`);
        else if (run.stdout.split(b).join('<out>') !== twin.stdout.split(a).join('<out>')) probes24.push(`${c.name}: cli_core.ts printed other lines than cli.ts`);
        else if (differ.length > 0 || fa.size !== fb.size) probes24.push(`${c.name}: cli_core.ts wrote other files than cli.ts: ${differ.join(', ') || `${fb.size} against ${fa.size}`}`);
      }
      // The refusals: an export (the build with its model document taken away), --poser spine, a fallback (the skeleton edited after the
      // build, so the core refuses the pair and the poser line would name spine-core), and a command whose body is the runtime's.
      const exportDir = join(work, 'rc24-export');
      cpSync(row.out, exportDir, { recursive: true });
      rmSync(join(exportDir, MODEL_DOCUMENT_FILE));
      const editedDir = join(work, 'rc24-edited');
      cpSync(row.out, editedDir, { recursive: true });
      writeFileSync(join(editedDir, 'skeleton.json'), `${readFileSync(join(editedDir, 'skeleton.json'), 'utf8')}\n`);
      const absentReason = `and the runtime could not be used: ${SPINE_SIDE_ABSENT}.`;
      const exportSkeleton = join(exportDir, 'skeleton.json');
      const refusals: Array<{ name: string; args: string[]; starts: string; wrote: string }> = [
        { name: 'render of a Spine export', args: ['render', '--candidate', exportDir, '--out', join(work, 'rc24-r-export')], starts: `rigc render: ${exportSkeleton} is posed through spine-core (no ${MODEL_DOCUMENT_FILE} beside ${exportSkeleton} — a Spine export, not a rigc build), ${absentReason}`, wrote: join(work, 'rc24-r-export') },
        { name: 'render --poser spine', args: ['render', '--candidate', row.out, '--poser', 'spine', '--out', join(work, 'rc24-r-spine')], starts: `rigc render: ${join(row.out, 'skeleton.json')} is posed through spine-core (--poser spine), ${absentReason}`, wrote: join(work, 'rc24-r-spine') },
        { name: 'render of an edited skeleton (a fallback)', args: ['render', '--candidate', editedDir, '--out', join(work, 'rc24-r-edited')], starts: `rigc render: ${join(editedDir, 'skeleton.json')} is posed through spine-core (the core refused `, wrote: join(work, 'rc24-r-edited') },
        // `validate` rather than `build`, which the entry runs since issue #1060 (RC33): a command whose only body is the runtime's.
        { name: 'validate', args: ['validate', row.out], starts: 'rigc validate: `validate` runs through spine-core (', wrote: join(work, 'rc24-r-validate') },
      ];
      for (const r of refusals) {
        const run = runEntryIn(tree, 'cli_core.ts', r.args, work);
        const said = run.stderr.trim().split('\n')[0] ?? '';
        if (run.status !== 1 || !said.startsWith(r.starts)) probes24.push(`${r.name}: cli_core.ts exited ${run.status} saying ${JSON.stringify(said.slice(0, 240))}, not the refusal naming the runtime as absent`);
        if (!said.includes(SPINE_SIDE_ABSENT)) probes24.push(`${r.name}: the refusal does not name the runtime as absent: ${JSON.stringify(said.slice(0, 240))}`);
        if (existsSync(r.wrote)) probes24.push(`${r.name}: the refused run wrote ${r.wrote}`);
      }
      figures24 =
        `${row.name}, the smallest gallery build by its skeleton's bytes, in a copy of src/, cli.ts, cli_core.ts, package.json and the two tools src/ imports ` +
        `beside an empty node_modules — where cli.ts --version fails naming '@esotericsoftware/spine-core': cli_core.ts --version and --help (${runs.length} command(s), every usage line of each and none of the other ${others.length}) exit 0, ` +
        `and ${cases.map((c) => c.name).join(', ')} exit 0 with cli.ts's lines and ${files} file(s) to the byte; ` +
        `${refusals.map((r) => r.name).join(', ')} exit 1 naming the runtime as not installed in this entry`;
      // The plant: a static import of the module that links the runtime, added to the module whose bodies the entry registers.
      const planted = absentTree(join(work, 'rc24-planted'), { file: join('src', 'cli', 'core_commands.ts'), line: "import '../render.ts';\n" });
      const plantRun = runEntryIn(planted, 'cli_core.ts', ['--version'], work);
      if (plantRun.status === 0) probes24.push('a static import of src/render.ts planted in src/cli/core_commands.ts left cli_core.ts --version exiting 0 with the package absent');
      else if (!plantRun.stderr.includes("Cannot find module '@esotericsoftware/spine-core'")) probes24.push(`the planted import read red for another reason: ${JSON.stringify(plantRun.stderr.trim().split('\n')[0] ?? '')}`);
      // RC25 — the second entry's static closure, off the disk.
      const population = entryPopulation(ROOT);
      const live = entryClosure(population, 'cli_core.ts');
      const fullClosure = entryClosure(population, 'cli.ts');
      probes25.push(...live.linkers.map((l) => `cli_core.ts reaches ${l.module}, which imports spine-core: ${l.chain.join(' > ')}`));
      const linkersSeen = fullClosure.linkers.map((l) => l.module).sort();
      if (linkersSeen.length < 3) probes25.push(`the walk found ${linkersSeen.length} module(s) importing spine-core from cli.ts [${linkersSeen.join(', ')}], so it cannot be trusted to find one from cli_core.ts`);
      const plants25: Array<{ label: string; file: string; line: string; fires: boolean }> = [
        { label: 'a static import of src/render.ts in the command module', file: 'src/cli/core_commands.ts', line: "import '../render.ts';\n", fires: true },
        { label: 'a value import of src/render.ts in the renderer the core path draws with', file: 'src/render_shared.ts', line: "import { atlasPageNames as planted } from './render.ts';\n", fires: true },
        { label: 'a type-only import of src/render.ts', file: 'src/render_shared.ts', line: "import type { Posable as Planted } from './render.ts';\n", fires: false },
        { label: 'the runtime named in a comment', file: 'src/cli/shared.ts', line: "// not '@esotericsoftware/spine-core'\n", fires: false },
      ];
      const chains: string[] = [];
      for (const p of plants25) {
        const doctored = new Map(population);
        doctored.set(p.file, `${p.line}${population.get(p.file) ?? ''}`);
        const found = entryClosure(doctored, 'cli_core.ts').linkers;
        if (p.fires && found.length === 0) probes25.push(`${p.label} (${p.file}) was not found in cli_core.ts's closure`);
        else if (!p.fires && found.length > 0) probes25.push(`${p.label} (${p.file}) was read as linking the runtime: ${found[0].chain.join(' > ')}`);
        else if (p.fires) chains.push(found[0].chain.join(' > '));
      }
      held25 = probes25.length === 0;
      detail25 =
        `cli_core.ts's static closure, read off the disk: ${live.modules.length} module(s), none importing spine-core as a value; cli.ts's reaches the ${linkersSeen.length} that do [${linkersSeen.join(', ')}]; ` +
        `a planted import is named by its chain (${chains.join('; ')}), and a type-only import and a comment are not`;
    }
    const held24 = probes24.length === 0;
    say(
      'RC24_THE_SECOND_ENTRY_RUNS_THE_CORE_COMMANDS_WITH_THE_PACKAGE_ABSENT_AS_CLI_TS_RUNS_THEM_AND_REFUSES_THE_REST_BY_NAME',
      held24,
      probeDetail(held24, probes24, figures24),
      'issue #1052: every command, --help included, exited 1 with Cannot find module when the package was absent, although render, check, explain, pose and chainfit on a ' +
        'rigc build execute nothing of it (#1024, #1027) — what stopped them was linking. Only a run where the package is not there shows what an entry links, and the ' +
        'planted import of src/render.ts is what shows the run would see one',
    );
    say(
      'RC25_THE_SECOND_ENTRYS_STATIC_CLOSURE_HOLDS_NO_MODULE_THAT_IMPORTS_SPINE_CORE',
      held25,
      probeDetail(held25, probes25, detail25),
      'issue #1052: RC24 says that the entry links; this says what it links, without running it, and names the chain where a module that imports the runtime is reached — ' +
        'the reading a refactor needs, since the run only says "Cannot find module" from wherever the loader first met it',
    );
    // RC26 — each command's `runtime` mark against the closure of the module that registers its body.
    {
      const population = entryPopulation(ROOT);
      const live = runtimeMarkFaults(COMMANDS, population);
      const probes26 = [...live.faults];
      const flip = (name: string, to: false | { for: string }): typeof COMMANDS => COMMANDS.map((doc) => (doc.name === name ? { ...doc, runtime: to } : doc));
      const spineSide = COMMANDS.find((doc) => doc.runtime !== false)?.name;
      const coreSide = COMMANDS.find((doc) => doc.runtime === false)?.name;
      const doctored = new Map(population);
      doctored.set('src/cli/core_commands.ts', `import { validate as planted } from '../validate.ts';\n${population.get('src/cli/core_commands.ts') ?? ''}`);
      const plants26: Array<[string, string[]]> = [
        [`${spineSide} marked runtime: false`, spineSide === undefined ? [] : runtimeMarkFaults(flip(spineSide, false), population).faults],
        [`${coreSide} marked as needing the runtime`, coreSide === undefined ? [] : runtimeMarkFaults(flip(coreSide, { for: 'a planted need' }), population).faults],
        // Issue #1060: the second body taken out of the table while its module still registers it.
        [`${live.both[0]} stating no second body`, live.both[0] === undefined ? [] : runtimeMarkFaults(flip(live.both[0], { for: 'a planted need' }), population).faults],
        ['the module of the unmarked bodies importing the round trip', runtimeMarkFaults(COMMANDS, doctored).faults],
      ];
      for (const [label, faults] of plants26) if (faults.length === 0) probes26.push(`${label}: no fault`);
      const spineFormat = COMMANDS.filter((doc) => doc.spineFormat && doc.runtime === false).map((doc) => doc.name);
      const held26 = probes26.length === 0;
      say(
        'RC26_EVERY_COMMANDS_RUNTIME_MARK_IS_WHAT_THE_MODULE_REGISTERING_ITS_BODY_LINKS',
        held26,
        probeDetail(
          held26,
          probes26,
          `${COMMANDS.length} command(s): ${live.core.length} marked runtime: false and registered by a module whose closure imports no spine-core [${live.core.join(', ')}], ` +
            `${live.spine.length} marked with what they need it for and registered by one whose closure does [${live.spine.join(', ')}]; Spine's without being the runtime's: [${spineFormat.join(', ')}]; ` +
            `with a second body in the entry that links none of it, registered by a module whose closure imports none: [${live.both.join(', ')}]; ` +
            `${plants26.map(([label, faults]) => `${label} is ${faults.length} fault(s)`).join(', ')}`,
        ),
        'issue #1052: the second entry runs the commands marked runtime: false, and its --help prints them — a mark nobody derives would be the list typed beside the code ' +
          'that the card refuses, so the mark is held to the import graph both ways: a command marked free whose body links the runtime, and one marked bound whose body links none',
      );
    }
  }

  // --- RC27–RC32: one statement of a build, and the second entry's build (issues #1046, #1060) --
  //
  // RC27 holds the one statement of a build (`resolveBuild` in src/cli/shared.ts): every command that takes one
  // refuses a directory holding no skeleton.json, and a path with nothing at it, by the same `nothing at <path>`,
  // exit 2, no stack, nothing written — #1046's ENOENT on `validate` and the EISDIR on `diff` were the two that read
  // the path unguarded — and the plant is that guard taken out. RC28 holds the round trip's rules restated over the
  // emitted text to the round trip's own lines, on a gallery build and on a mutant per rule; RC29 the second entry's
  // build to cli.ts's, file for file, plain, --copy-images and --pack, with A00 a SKIP naming spine-core; RC30 its
  // writing nothing on red; RC31 the command table's two bodies of `build`; RC32 the absent state's pipeline over
  // what that build wrote.
  {
    const row1060 = [...galleryBuilds].sort((x, y) => statSync(join(x.out, 'skeleton.json')).size - statSync(join(y.out, 'skeleton.json')).size || (x.name < y.name ? -1 : 1))[0];
    const spec1060 = row1060 === undefined ? '' : join(ROOT, row1060.name);
    const ready = row1060 !== undefined && existsSync(join(spec1060, 'rig.json')) && existsSync(join(spec1060, 'parts'));
    const probes: Record<string, string[]> = { RC27: [], RC28: [], RC29: [], RC30: [], RC31: [], RC32: [], RC33: [], RC34: [], RC35: [], RC36: [], RC37: [], RC38: [], RC39: [], RC40: [], RC41: [] };
    const figures: Record<string, string> = { RC27: '', RC28: '', RC29: '', RC30: '', RC31: '', RC32: '', RC33: '', RC34: '', RC35: '', RC36: '', RC37: '', RC38: '', RC39: '', RC40: '', RC41: '' };
    const firstErr = (r: { stderr: string }): string => r.stderr.split('\n').find((l) => l.trim() !== '') ?? '';
    const stacked = (r: { stderr: string }): boolean => /^\s+at \S/m.test(r.stderr);
    if (!ready) {
      for (const key of Object.keys(probes)) probes[key].push(`no gallery build with its spec beside it to run (${row1060?.name ?? 'none'})`);
    } else {
      const parts = join(spec1060, 'parts');
      const tree = absentTree(join(work, 'rc27-tree'));
      const buildArgs = (out: string, extra: string[] = []): string[] => ['build', '--rig', join(spec1060, 'rig.json'), '--motion', join(spec1060, 'motion.json'), '--images', parts, '--out', out, ...extra];
      const fullOut = join(work, 'rc27-full');
      const coreOut = join(work, 'rc27-core');
      const fullRun = runCli(buildArgs(fullOut));
      const coreRun = runEntryIn(tree, 'cli_core.ts', buildArgs(coreOut), work);
      const built = fullRun.status === 0 && coreRun.status === 0;
      if (!built) for (const key of Object.keys(probes)) probes[key].push(`the two builds exited ${fullRun.status} (cli.ts) and ${coreRun.status} (cli_core.ts, the package absent) — ${JSON.stringify(firstErr(coreRun).slice(0, 200))}`);
      const frames = join(work, 'rc27-frames');
      const framesRun = built ? runCli(['render', '--candidate', fullOut, '--max', '96', '--out', frames]) : null;
      const firstSet = existsSync(frames) ? readdirSync(frames).filter((f) => statSync(join(frames, f)).isDirectory()).sort()[0] : undefined;
      const frame = join(frames, firstSet ?? 'none', 'f0000.png');
      if (built && (framesRun?.status !== 0 || !existsSync(frame))) for (const key of Object.keys(probes)) probes[key].push(`the reference render of the full build exited ${framesRun?.status}`);

      if (built) {
        // RC27 — the one statement of a build, on every command that takes one.
        const empty = join(work, 'rc27-empty');
        mkdirSync(empty, { recursive: true });
        const documentOnly = join(work, 'rc27-document-only');
        mkdirSync(documentOnly, { recursive: true });
        cpSync(join(fullOut, MODEL_DOCUMENT_FILE), join(documentOnly, MODEL_DOCUMENT_FILE));
        const absent = join(work, 'rc27-absent', 'out');
        const corpus = existsSync(join(ROOT, 'examples', '3-timing-and-spacing', 'export'));
        const takes: Array<{ name: string; args: (x: string, o: string) => string[] }> = [
          { name: 'validate', args: (x) => ['validate', x] },
          { name: 'render', args: (x, o) => ['render', '--candidate', x, '--out', o] },
          { name: 'render --geometry', args: (x, o) => ['render', '--candidate', x, '--geometry', '--out', o] },
          { name: 'check', args: (x, o) => ['check', '--candidate', x, '--frames', frames, '--json', join(o, 'check.json')] },
          { name: 'chainfit', args: (x, o) => ['chainfit', '--candidate', x, '--images', parts, '--frame', frame, '--out', join(o, 'chainfit.json')] },
          ...(corpus ? [{ name: 'bench', args: (x: string) => ['bench', '3', '--candidate', x] }] : []),
          { name: 'bonedist', args: (x, o) => ['bonedist', '--candidate', x, '--reference', fullOut, '--bones', 'identity', '--json', join(o, 'b.json')] },
          { name: 'preview', args: (x, o) => ['preview', '--candidate', x, '--out', join(o, 'p.html')] },
          { name: 'vote', args: (x, o) => ['vote', '--candidate', x, '--candidate', fullOut, '--out', join(o, 'b.html')] },
          { name: 'diff', args: (x, o) => ['diff', x, join(fullOut, 'skeleton.json'), '--json', join(o, 'd.json')] },
        ];
        const states = [
          ['an empty directory', empty, join(empty, 'skeleton.json')],
          ['a directory holding the model document alone', documentOnly, join(documentOnly, 'skeleton.json')],
          ['a path with nothing at it', absent, absent],
        ] as const;
        let refused27 = 0;
        // ⚡ Issue #1128: the 30 refusals are independent — each its own --out, each
        // expected to write nothing, none reading another's — so they run through
        // `inParallel` and are read below in the order the loop always read them.
        const runs27 = inParallel(
          takes.flatMap((c, i) => states.map(([, x], k) => ({ argv: [process.execPath, 'cli.ts', ...c.args(x, join(work, `rc27-o-${i}-${k}`))], cwd: ROOT }))),
        );
        for (const [i, c] of takes.entries()) {
          for (const [k, [state, , said]] of states.entries()) {
            const o = join(work, `rc27-o-${i}-${k}`);
            const r = runs27[i * states.length + k];
            if (r.status !== 2 || firstErr(r) !== `rigc: nothing at ${said}` || stacked(r)) probes.RC27.push(`${c.name} on ${state} exited ${r.status} saying ${JSON.stringify(firstErr(r).slice(0, 160))}${stacked(r) ? ' with a stack' : ''}, not "rigc: nothing at ${said}"`);
            else if (existsSync(o)) probes.RC27.push(`${c.name} on ${state} wrote ${o}`);
            else refused27++;
          }
        }
        // The plant: the statement's guard on a skeleton that is not there, taken out — validate goes back to the ENOENT #1046 filed.
        const planted = absentTree(join(work, 'rc27-planted'));
        rmSync(join(planted, 'node_modules'), { recursive: true, force: true });
        symlinkSync(join(ROOT, 'node_modules'), join(planted, 'node_modules'), 'dir');
        const guard = '  if (!existsSync(skeletonPath)) throw new UsageError(`nothing at ${skeletonPath}`);\n';
        const sharedText = readFileSync(join(planted, 'src', 'cli', 'shared.ts'), 'utf8');
        if (sharedText.split(guard).length !== 2) probes.RC27.push('the plant found its guard line not exactly once in src/cli/shared.ts');
        writeFileSync(join(planted, 'src', 'cli', 'shared.ts'), sharedText.split(guard).join(''));
        const plantedRun = runEntryIn(planted, 'cli.ts', ['validate', empty], work);
        if (plantedRun.status === 2 && firstErr(plantedRun) === `rigc: nothing at ${join(empty, 'skeleton.json')}`) probes.RC27.push('with the guard planted out, validate on an empty directory still refused by name — the probe does not see the guard');
        figures.RC27 =
          `${takes.length} command(s) taking a build [${takes.map((c) => c.name).join(', ')}]${corpus ? '' : ' (bench left out: no example corpus)'}: ${refused27} of ${takes.length * states.length} runs on an empty directory, ` +
          'a directory holding the model document alone and a path with nothing at it exit 2 saying "nothing at <path>", no stack, nothing written; ' +
          `the guard planted out, validate on the empty directory exits ${plantedRun.status}${stacked(plantedRun) ? ' with a stack' : ''}`;

        // RC28 — the round trip's rules restated over the emitted text print the round trip's lines.
        const restated = roundTripOnlyCodes().filter((code) => code !== 'A00_ROUNDTRIP_PARSE');
        const linesOf = (report: { passed: string[]; failures: Array<{ assertion: string; detail: string }>; skipped: Array<{ assertion: string; reason: string }>; profileSkipped: Array<{ assertion: string; kind: 'renderer' | 'archetype' }>; profile: ValidateProfile; stats: Record<string, number | string> }, code: string): string[] =>
          reportLines(report as ValidateReport).filter((line) => new RegExp(`^ {2}(PASS|SKIP|PROF|FAIL) {2}${code}\\b`).test(line));
        const skeletonText = readFileSync(join(fullOut, 'skeleton.json'), 'utf8');
        const atlasText = readFileSync(join(fullOut, 'skeleton.atlas'), 'utf8');
        const modelText = readFileSync(join(fullOut, MODEL_DOCUMENT_FILE), 'utf8');
        const pairOf = (texts: { skeletonText: string; atlasText: string; second?: { skeletonText: string; atlasText: string; modelText: string } }): { spine: ValidateReport; text: ReturnType<typeof validateEmittedText> } => ({
          spine: validateOverSpine({ skeletonText: texts.skeletonText, atlasText: texts.atlasText, atlasDir: fullOut, profile: 'spine', modelText, ...(texts.second === undefined ? {} : { reEmit: texts.second }) }),
          text: validateEmittedText({ skeletonText: texts.skeletonText, atlasText: texts.atlasText, modelText, profile: 'spine', ...(texts.second === undefined ? {} : { reEmit: texts.second }) }),
        });
        const same = { skeletonText, atlasText, modelText };
        const clean = pairOf({ skeletonText, atlasText, second: same });
        for (const code of restated) {
          if (JSON.stringify(linesOf(clean.spine, code)) !== JSON.stringify(linesOf(clean.text, code))) probes.RC28.push(`${code} on ${row1060.name}: the round trip printed ${JSON.stringify(linesOf(clean.spine, code))} and the restated rule ${JSON.stringify(linesOf(clean.text, code))}`);
        }
        const a00 = clean.text.skipped.find((x) => x.assertion === 'A00_ROUNDTRIP_PARSE');
        if (a00?.reason !== SKIP_NO_ROUND_TRIP || clean.text.passed.includes('A00_ROUNDTRIP_PARSE')) probes.RC28.push(`A00 on the restated side read ${JSON.stringify(a00 ?? clean.text.passed.filter((c) => c.startsWith('A00')))}, not a SKIP naming spine-core`);
        const accounted = new Set([...MOVED_ASSERTIONS.map((m) => m.code), ...roundTripOnlyCodes()]);
        if (accounted.size !== ASSERTION_NAMES.length) probes.RC28.push(`the model side and the restated rules account for ${accounted.size} of ${ASSERTION_NAMES.length} assertions`);
        const skeleton = JSON.parse(skeletonText) as Record<string, unknown>;
        const edited = (edit: (root: Record<string, unknown>) => void): string => {
          const copy = JSON.parse(skeletonText) as Record<string, unknown>;
          edit(copy);
          return `${JSON.stringify(copy, null, 2)}\n`;
        };
        const firstAnimation = Object.keys((skeleton.animations as Record<string, unknown> | undefined) ?? {})[0];
        const firstSlot = ((skeleton.slots as Array<{ name: string }> | undefined) ?? [])[0]?.name;
        const mutants: Array<{ code: string; label: string; texts: { skeletonText: string; atlasText: string; second?: { skeletonText: string; atlasText: string; modelText: string } } }> = [
          { code: 'A07_ATLAS_TEXT_SHAPE', label: 'a blank line before the atlas', texts: { skeletonText, atlasText: `\n${atlasText}` } },
          { code: 'A07_ATLAS_TEXT_SHAPE', label: 'a blank line after the atlas', texts: { skeletonText, atlasText: `${atlasText}\n\n` } },
          { code: 'A16_SKELETON_VERSION_4_3', label: 'a 4.2 label', texts: { skeletonText: edited((r) => void ((r.skeleton as Record<string, unknown>).spine = '4.2.43')), atlasText } },
          { code: 'A01_NO_LEGACY_TOPLEVEL_CONSTRAINT_ARRAYS', label: 'a top-level ik array', texts: { skeletonText: edited((r) => void (r.ik = [])), atlasText } },
          { code: 'A02_NO_BONE_TRANSFORM_KEY', label: "a bone's transform key", texts: { skeletonText: edited((r) => void ((r.bones as Array<Record<string, unknown>>)[0].transform = 'normal')), atlasText } },
          ...(firstAnimation === undefined || firstSlot === undefined
            ? []
            : [
                { code: 'A31_DRAW_ORDER_OFFSETS_RESOLVE', label: 'a draw-order offset past the slots', texts: { skeletonText: edited((r) => void ((r.animations as Record<string, Record<string, unknown>>)[firstAnimation].drawOrder = [{ offsets: [{ slot: firstSlot, offset: 1000 }] }])), atlasText } },
                { code: 'A05_CURVE_ARRAY_LENGTH', label: 'a rotate curve one number short', texts: { skeletonText: edited((r) => void ((r.animations as Record<string, Record<string, unknown>>)[firstAnimation].bones = { [String((r.bones as Array<{ name: string }>)[0].name)]: { rotate: [{ time: 0, curve: [0, 0, 1] }, { time: 1 }] } })), atlasText } },
                { code: 'A35_DEFORM_KEYS_FIT_THE_ATTACHMENT', label: 'a deform key on an attachment the skin does not have', texts: { skeletonText: edited((r) => void ((r.animations as Record<string, Record<string, unknown>>)[firstAnimation].attachments = { default: { [firstSlot]: { rc28_absent: { deform: [{ time: 0, vertices: [1, 2] }] } } } })), atlasText } },
              ]),
          // A weighted mesh whose two blended vertices list bones 0 and 1 in opposite orders (issue #1407).
          ...(firstSlot === undefined
            ? []
            : [
                {
                  code: 'A52_WEIGHTED_VERTICES_SHARE_ONE_BONE_ORDER',
                  label: 'a weighted mesh whose two vertices list two bones in opposite orders',
                  texts: {
                    skeletonText: edited((r) => {
                      const skin = (r.skins as Array<{ attachments: Record<string, Record<string, unknown>> }>)[0];
                      skin.attachments[firstSlot] = {
                        ...skin.attachments[firstSlot],
                        rc28_order: { type: 'mesh', uvs: [0, 0, 1, 0, 0, 1], triangles: [0, 1, 2], hull: 3, vertices: [2, 0, 0, 0, 0.5, 1, 0, 0, 0.5, 2, 1, 1, 0, 0.5, 0, 1, 0, 0.5, 1, 0, 0, 1, 1] },
                      };
                    }),
                    atlasText,
                  },
                },
              ]),
          { code: 'A18_DETERMINISTIC_EMIT', label: 'a second compile whose skeleton.json differs', texts: { skeletonText, atlasText, second: { ...same, skeletonText: `${skeletonText}\n` } } },
          { code: 'A18_DETERMINISTIC_EMIT', label: 'a second compile whose document differs', texts: { skeletonText, atlasText, second: { ...same, modelText: modelText.replace('"spec"', '"spec" ') } } },
        ];
        const fired: string[] = [];
        for (const m of mutants) {
          const run = pairOf(m.texts);
          const a = linesOf(run.spine, m.code);
          const b = linesOf(run.text, m.code);
          if (!a.some((line) => line.startsWith('  FAIL  '))) probes.RC28.push(`${m.label}: the round trip did not fail ${m.code} (${JSON.stringify(a)}), so the mutant measures nothing`);
          else if (JSON.stringify(a) !== JSON.stringify(b)) probes.RC28.push(`${m.label}: the round trip printed ${JSON.stringify(a)} and the restated rule ${JSON.stringify(b)}`);
          else fired.push(m.code);
        }
        const missed = restated.filter((code) => !fired.includes(code));
        if (missed.length > 0) probes.RC28.push(`no mutant fired ${missed.join(', ')}`);
        figures.RC28 =
          `the ${restated.length} rule(s) the model side does not run and the round trip's text bears [${restated.join(', ')}], restated over the emitted text: ` +
          `${row1060.name}'s lines the round trip's, and ${fired.length} of ${mutants.length} mutant(s) failing the same code in the same words on both; A00 a SKIP naming spine-core; ` +
          `${MOVED_ASSERTIONS.length} on the model side and ${roundTripOnlyCodes().length} here account for all ${ASSERTION_NAMES.length}`;

        // RC29 — the second entry's build writes what cli.ts build writes, the package absent.
        const variants: Array<{ label: string; extra: string[] }> = [
          { label: 'plain', extra: [] },
          { label: '--copy-images', extra: ['--copy-images'] },
          { label: '--pack', extra: ['--pack'] },
        ];
        const same29: string[] = [];
        for (const v of variants) {
          // One basename for both: under --copy-images `skeleton.images` is spelled from --out's own name (`../<out>/`).
          const a = join(work, `rc29-full-${v.label}`, 'out');
          const b = join(work, `rc29-core-${v.label}`, 'out');
          const ra = runCli(buildArgs(a, v.extra));
          const rb = runEntryIn(tree, 'cli_core.ts', buildArgs(b, v.extra), work);
          const da = dirDigests(a);
          const db = dirDigests(b);
          const namesMatch = JSON.stringify([...da.keys()].sort()) === JSON.stringify([...db.keys()].sort());
          const stampsPresent = da.has(RUN_STAMP_FILE) && db.has(RUN_STAMP_FILE);
          da.delete(RUN_STAMP_FILE);
          db.delete(RUN_STAMP_FILE);
          const differ = digestDifferences(db, da);
          if (ra.status !== 0 || rb.status !== 0) probes.RC29.push(`${v.label}: cli.ts exited ${ra.status} and cli_core.ts ${rb.status} — ${JSON.stringify(firstErr(rb).slice(0, 200))}`);
          else if (!namesMatch || !stampsPresent || differ.length > 0 || da.size !== db.size || !db.has('skeleton.json') || !db.has('skeleton.atlas') || !db.has(MODEL_DOCUMENT_FILE)) probes.RC29.push(`${v.label}: cli_core.ts wrote other files than cli.ts: ${differ.join(', ') || `${db.size} against ${da.size}`}`);
          else if (!rb.stdout.includes(`  SKIP  A00_ROUNDTRIP_PARSE: ${SKIP_NO_ROUND_TRIP}`) || /^ {2}PASS {2}A00_ROUNDTRIP_PARSE$/m.test(rb.stdout) || !rb.stdout.includes('not run: A00_ROUNDTRIP_PARSE')) probes.RC29.push(`${v.label}: the second entry's report does not name A00 as not run here`);
          else same29.push(`${v.label} ${db.size} deterministic file(s), both stamps present`);
        }
        figures.RC29 = `${row1060.name}, cli_core.ts build with the package absent against cli.ts build, the same flags: ${same29.join(', ')} to the byte; its report says A00_ROUNDTRIP_PARSE did not run here and SKIPs it naming spine-core`;

        // RC30 — the second entry's build writes nothing on red, with cli.ts's refusal.
        const meshRow = galleryBuilds.find((g) => {
          const rig = JSON.parse(readFileSync(join(ROOT, g.name, 'rig.json'), 'utf8')) as { invariants?: { meshTriangles?: number } };
          const doc = JSON.parse(readFileSync(join(g.out, MODEL_DOCUMENT_FILE), 'utf8')) as { meshes?: unknown[] };
          return typeof rig.invariants?.meshTriangles === 'number' && (doc.meshes?.length ?? 0) > 0 && existsSync(join(ROOT, g.name, 'parts'));
        });
        if (meshRow === undefined) probes.RC30.push('no gallery rig declares a mesh budget and carries a mesh to plant a red on');
        else {
          const redSpec = join(work, 'rc30-spec');
          cpSync(join(ROOT, meshRow.name), redSpec, { recursive: true });
          const rig = JSON.parse(readFileSync(join(redSpec, 'rig.json'), 'utf8')) as { invariants: { meshTriangles: number } };
          rig.invariants.meshTriangles = 1;
          writeFileSync(join(redSpec, 'rig.json'), `${JSON.stringify(rig, null, 2)}\n`);
          const red = (entry: 'cli.ts' | 'cli_core.ts'): { r: ReturnType<typeof runCli>; out: string } => {
            const out = join(work, `rc30-red-${entry}`);
            const args = ['build', '--rig', join(redSpec, 'rig.json'), '--motion', join(redSpec, 'motion.json'), '--images', join(redSpec, 'parts'), '--out', out, '--profile', 'rig-play'];
            return { r: entry === 'cli.ts' ? runCli(args) : runEntryIn(tree, entry, args, work), out };
          };
          const redFull = red('cli.ts');
          const redCore = red('cli_core.ts');
          const a13 = (r: { stdout: string }): string[] => r.stdout.split('\n').filter((l) => l.startsWith('  FAIL  A13_MESH_BUDGET'));
          for (const [entry, run] of [['cli.ts', redFull], ['cli_core.ts', redCore]] as const) {
            if (run.r.status !== 1 || !run.r.stderr.includes('assertion(s) failed — nothing written') || existsSync(run.out)) probes.RC30.push(`${entry} on a rig over its budget exited ${run.r.status}, ${existsSync(run.out) ? 'and wrote its --out' : 'wrote nothing'}: ${JSON.stringify(firstErr(run.r).slice(0, 160))}`);
          }
          if (a13(redCore.r).length === 0 || JSON.stringify(a13(redCore.r)) !== JSON.stringify(a13(redFull.r))) probes.RC30.push(`the A13 lines differ: ${JSON.stringify(a13(redFull.r))} against ${JSON.stringify(a13(redCore.r))}`);
          figures.RC30 = `${meshRow.name} with its mesh budget planted to 1 triangle, --profile rig-play: both entries exit 1, write nothing, and print the same ${a13(redCore.r).length} A13 line(s) — "${(a13(redCore.r)[0] ?? '').trim().slice(0, 100)}"`;
        }

        // RC31 — one name, two bodies: the command table says which entry runs which, and each page says so.
        const fullBuildDoc = COMMANDS.find((d) => d.name === 'build');
        const core31 = fullBuildDoc === undefined || fullBuildDoc.runtime === false ? undefined : fullBuildDoc.runtime.core;
        if (core31 === undefined || !entryCommands(false).some((d) => d.name === 'build')) probes.RC31.push('the second entry runs no build, or the table states no second body for it');
        else {
          const help = runEntryIn(tree, 'cli_core.ts', ['--help'], work);
          for (const line of core31.usage) if (!help.stdout.includes(`  ${line}\n`)) probes.RC31.push(`cli_core.ts --help leaves out ${JSON.stringify(line.slice(0, 60))}`);
          if (!core31.usage[0].includes('gated without spine-core')) probes.RC31.push("the second body's first usage line does not say how it is gated");
          const buildHelp = runEntryIn(tree, 'cli_core.ts', ['build', '--help'], work);
          if (buildHelp.status !== 0 || !core31.notes.every((line) => buildHelp.stdout.includes(line)) || !buildHelp.stdout.includes('A00_ROUNDTRIP_PARSE')) probes.RC31.push(`cli_core.ts build --help exited ${buildHelp.status} without the second body's notes naming what does not run`);
          const fullHelp = runCli(['build', '--help']);
          if (fullHelp.stdout !== `${commandHelp('build')}\n` || core31.notes.some((line) => fullHelp.stdout.includes(line))) probes.RC31.push("cli.ts build --help is not the command's own page, or carries the second body's notes");
          if (runCli(['--help']).stdout.includes(core31.usage[0])) probes.RC31.push("cli.ts --help prints the second body's usage line");
          figures.RC31 = `build: cli.ts's page is the command's own (${fullBuildDoc?.usage.length} usage line(s), no second-body note); cli_core.ts --help prints the second body's ${core31.usage.length} line(s), the first saying how it is gated, and build --help its ${core31.notes.length} line(s) of notes naming A00_ROUNDTRIP_PARSE as not run`;
        }

        // RC32 — the absent state: build, then every command that reads what it wrote, each held to cli.ts on cli.ts's build.
        const anchor = join(work, 'rc32-anchor.json');
        const two = join(work, 'rc32-two-parts');
        mkdirSync(two, { recursive: true });
        for (const name of readdirSync(parts).filter((f) => f.endsWith('.png')).sort((x, y) => statSync(join(parts, x)).size - statSync(join(parts, y)).size || (x < y ? -1 : 1)).slice(0, 2)) cpSync(join(parts, name), join(two, name));
        const pipe: Array<{ name: string; args: (build: string, dir: string) => string[] }> = [
          { name: 'render', args: (build, dir) => ['render', '--candidate', build, '--max', '96', '--out', dir] },
          { name: 'render --geometry', args: (build, dir) => ['render', '--candidate', build, '--geometry', '--max', '96', '--out', dir] },
          { name: 'check', args: (build, dir) => ['check', '--candidate', build, '--frames', frames, '--json', join(dir, 'check.json')] },
          { name: 'explain', args: (_build, dir) => ['explain', '--rig', join(spec1060, 'rig.json'), '--motion', join(spec1060, 'motion.json'), '--images', parts, '--out', dir] },
          { name: 'pose', args: (_build, dir) => ['pose', '--images', two, '--frame', frame, '--scale', '0.45,0.6', '--rotation', '-20,20', '--out', join(dir, 'pose.json')] },
          { name: 'chainfit', args: (build, dir) => ['chainfit', '--candidate', build, '--images', parts, '--frame', frame, '--anchor', anchor, '--hinge', '-10,10', '--passes', '1', '--out', join(dir, 'chainfit.json')] },
        ];
        let files32 = 0;
        for (const [i, p] of pipe.entries()) {
          const a = join(work, `rc32-full-${i}`);
          const b = join(work, `rc32-core-${i}`);
          mkdirSync(a, { recursive: true });
          mkdirSync(b, { recursive: true });
          const ra = runCli(p.args(fullOut, a));
          const rb = runEntryIn(tree, 'cli_core.ts', p.args(coreOut, b), work);
          if (p.name === 'pose' && existsSync(join(a, 'pose.json'))) cpSync(join(a, 'pose.json'), anchor);
          // The candidate's own path is in what check and chainfit write; every other byte is held.
          const spelled = (dir: string, build: string): Map<string, string> => {
            const out = new Map<string, string>();
            for (const [rel, digest] of dirDigests(dir)) {
              out.set(rel, rel.endsWith('.json') ? createHash('sha256').update(readFileSync(join(dir, rel), 'utf8').split(build).join('<build>').split(dir).join('<out>')).digest('hex') : digest);
            }
            return out;
          };
          const differ = digestDifferences(spelled(b, coreOut), spelled(a, fullOut));
          files32 += dirDigests(b).size;
          if (ra.status !== 0 || rb.status !== 0) probes.RC32.push(`${p.name}: cli.ts exited ${ra.status} on its build and cli_core.ts ${rb.status} on its own — ${JSON.stringify(firstErr(rb).slice(0, 200))}`);
          else if (differ.length > 0) probes.RC32.push(`${p.name}: cli_core.ts wrote other files of its build than cli.ts of its own: ${differ.join(', ')}`);
          else if (rb.stdout.split(coreOut).join('<build>').split(b).join('<out>') !== ra.stdout.split(fullOut).join('<build>').split(a).join('<out>')) probes.RC32.push(`${p.name}: cli_core.ts printed other lines of its build than cli.ts of its own`);
        }
        figures.RC32 =
          `in a copy of the tree beside an empty node_modules: cli_core.ts build of ${row1060.name}, then ${pipe.map((p) => p.name).join(', ')} on what it wrote, exit 0 — ` +
          `the lines and ${files32} file(s) cli.ts prints and writes of cli.ts's build of the same spec, the two builds' paths spelled alike`;

        // RC33–RC35 — the install route (issue #1079). On an install, bin/rigc.cjs runs cli_core.ts wherever the runtime does
        // not resolve, so a sentence that entry prints naming `cli.ts` is read by somebody with no clone; #1072 made each such
        // sentence name the install route too, and RC33 is what holds it. The population is derived, never listed: --help and
        // the bare invocation, `<command> --help` for every command the table gives this entry (entryCommands(false)), the
        // refusal of every command it does not, the build's report (coreRun above: A00's SKIP and the `not run:` line), and the
        // three inputs the posing and survey seams refuse (RC24's). The unit is the printed sentence, not the line: a help
        // page's prose is wrapped, and `build --help` ends its route sentence on a line holding only "`bun cli.ts`.".
        const ROUTE = /@esotericsoftware\/spine-core is (?:not )?installed beside the package/;
        const NAMES_CLI = /\bcli\.ts\b/;
        /** The sentences of a printed text: an indented line is a unit of its own (a usage line, a report line), consecutive unindented lines are one wrapped paragraph. */
        const sentencesOf = (text: string): string[] => {
          const units: string[] = [];
          let prose: string[] = [];
          const flush = (): void => {
            if (prose.length > 0) units.push(prose.join(' '));
            prose = [];
          };
          for (const line of text.split('\n')) {
            if (line.trim() === '') flush();
            else if (/^\s/.test(line)) {
              flush();
              units.push(line.trim());
            } else prose.push(line.trim());
          }
          flush();
          return units.flatMap((unit) => unit.split(/(?<=\.)\s+(?=[A-Z`(])/));
        };
        const seamArgs = (root: string): Array<{ label: string; args: string[] }> => {
          const exportDir = join(root, '..', `${basename(root)}-export`);
          if (!existsSync(exportDir)) {
            cpSync(coreOut, exportDir, { recursive: true });
            rmSync(join(exportDir, MODEL_DOCUMENT_FILE));
          }
          return [
            { label: 'render --poser spine', args: ['render', '--candidate', coreOut, '--poser', 'spine', '--out', join(root, '..', `${basename(root)}-r-spine`)] },
            { label: 'render of a Spine export', args: ['render', '--candidate', exportDir, '--out', join(root, '..', `${basename(root)}-r-export`)] },
            { label: 'explain --poser spine', args: ['explain', '--rig', join(spec1060, 'rig.json'), '--motion', join(spec1060, 'motion.json'), '--images', parts, '--poser', 'spine', '--out', join(root, '..', `${basename(root)}-e-spine`)] },
          ];
        };
        type Reading = 'help' | 'refusal' | 'seam';
        /** RC33 over the entry at `root` with the package absent: every sentence naming cli.ts without the route, and what was read. */
        const routeFaults = (
          root: string,
          readings: ReadonlySet<Reading>,
          report: string | null,
        ): { faults: string[]; texts: number; sentences: number; naming: number; read: Array<{ label: string; sentence: string }> } => {
          const texts: Array<{ label: string; text: string }> = [];
          const runs = entryCommands(false);
          if (readings.has('help')) {
            for (const [label, args] of [['--help', ['--help']], ['the bare invocation', []], ...runs.map((doc) => [`${doc.name} --help`, [doc.name, '--help']])] as Array<[string, string[]]>) {
              const r = runEntryIn(root, 'cli_core.ts', args, work);
              texts.push({ label, text: `${r.stdout}\n${r.stderr}` });
            }
          }
          if (readings.has('refusal')) {
            for (const doc of COMMANDS.filter((d) => !runs.some((run) => run.name === d.name))) {
              const r = runEntryIn(root, 'cli_core.ts', [doc.name], work);
              texts.push({ label: `the refusal of ${doc.name}`, text: r.stderr });
              // Issue #1097: a command that re-runs the gate is refused on a rigc build with one sentence more, read here too (RC37).
              if (doc.runtime !== false && doc.runtime.rerunsTheGate === true) {
                const g = runEntryIn(root, 'cli_core.ts', [doc.name, coreOut], work);
                texts.push({ label: `the refusal of ${doc.name} on a rigc build`, text: g.stderr });
              }
            }
          }
          if (readings.has('seam')) {
            for (const s of seamArgs(root)) {
              const r = runEntryIn(root, 'cli_core.ts', s.args, work);
              texts.push({ label: s.label, text: r.stderr });
            }
          }
          if (report !== null) texts.push({ label: "build's report", text: report });
          const faults: string[] = [];
          let sentences = 0;
          let naming = 0;
          const read: Array<{ label: string; sentence: string }> = [];
          for (const t of texts) {
            for (const sentence of sentencesOf(t.text)) {
              sentences++;
              read.push({ label: t.label, sentence });
              if (!NAMES_CLI.test(sentence)) continue;
              naming++;
              if (!ROUTE.test(sentence)) faults.push(`${t.label}: names cli.ts and not the install route — ${JSON.stringify(sentence.slice(0, 240))}`);
            }
          }
          return { faults, texts: texts.length, sentences, naming, read };
        };
        const live33 = routeFaults(tree, new Set<Reading>(['help', 'refusal', 'seam']), `${coreRun.stdout}\n${coreRun.stderr}`);
        probes.RC33.push(...live33.faults);
        // The positive half: a walk that met no sentence naming cli.ts would hold the invariant over nothing.
        const reportNaming = sentencesOf(coreRun.stdout).filter((s) => NAMES_CLI.test(s)).length;
        if (live33.naming === 0 || reportNaming < 2) probes.RC33.push(`the walk met ${live33.naming} sentence(s) naming cli.ts, ${reportNaming} of them in the build's report (A00's SKIP and the not-run line are two), so it measures nothing`);
        figures.RC33 =
          `${live33.texts} printed text(s) of cli_core.ts with the package absent — --help, the bare invocation, ${entryCommands(false).length} command page(s) by entryCommands(false), ` +
          `${COMMANDS.length - entryCommands(false).length} refusal(s) of the commands it does not run and ${COMMANDS.filter((d) => d.runtime !== false && d.runtime.rerunsTheGate === true).length} of one that re-runs the gate on a rigc build, the three seam refusals and ${row1060.name}'s build report — ` +
          `${live33.sentences} sentence(s), ${live33.naming} naming cli.ts, each naming the install route too`;

        // RC34 — the seam's tail: the route where the entry links none of the runtime, and not where the runtime is there and failed.
        const seamFaults = (absentRoot: string | null, presentRoot: string | null, stub: string): string[] => {
          const out: string[] = [];
          if (absentRoot !== null) {
            for (const s of seamArgs(absentRoot)) {
              const r = runEntryIn(absentRoot, 'cli_core.ts', s.args, work);
              const said = r.stderr.trim().split('\n')[0] ?? '';
              const tail = s.label.startsWith('explain') ? SURVEY_RUNTIME_TAIL : POSING_RUNTIME_TAIL;
              if (r.status !== 1 || !said.includes(`${SPINE_SIDE_ABSENT}. ${tail}`)) out.push(`absent, ${s.label}: exited ${r.status} saying ${JSON.stringify(said.slice(0, 200))}, not the absent side's refusal`);
              else if (!said.endsWith(`${tail}; ${SPINE_SIDE_ROUTE}`) || !ROUTE.test(said)) out.push(`absent, ${s.label}: the refusal does not end on the install route — ${JSON.stringify(said.slice(-200))}`);
            }
          }
          if (presentRoot !== null) {
            for (const s of seamArgs(join(work, 'rc34-present'))) {
              const r = runCliStubbed(stub, presentRoot, s.args);
              const said = r.stderr.trim().split('\n')[0] ?? '';
              const tail = s.label.startsWith('explain') ? SURVEY_RUNTIME_TAIL : POSING_RUNTIME_TAIL;
              if (r.status !== 1 || !said.includes('and the runtime could not be used: SPINE_CORE_LOADED') || !said.includes(tail)) out.push(`present and failing, ${s.label}: exited ${r.status} saying ${JSON.stringify(said.slice(0, 200))}, not the runtime's own failure`);
              else if (ROUTE.test(said) || said.includes(SPINE_SIDE_ROUTE)) out.push(`present and failing, ${s.label}: the refusal names the install route, and the runtime is installed — ${JSON.stringify(said.slice(-200))}`);
            }
          }
          return out;
        };
        const stub34 = writeSpineCoreStub(work, spineCoreImportNames(ROOT));
        probes.RC34.push(...seamFaults(tree, ROOT, stub34));
        figures.RC34 =
          `${seamArgs(tree).map((s) => s.label).join(', ')} on ${row1060.name}: with the package absent each exits 1 ending on the install route; under RC11's stub ` +
          "(the runtime there, every access throwing) each exits 1 on the runtime's own failure with the same tail and no route";

        // RC35 — the plants, each in its own copy.
        const reds35: string[] = [];
        const copyWith = (label: string, linked: boolean, file: string, from: string, to: string): string | null => {
          const root = absentTree(join(work, `rc35-${label}`));
          if (linked) {
            rmSync(join(root, 'node_modules'), { recursive: true, force: true });
            symlinkSync(join(ROOT, 'node_modules'), join(root, 'node_modules'), 'dir');
          }
          const text = readFileSync(join(root, file), 'utf8');
          const n = text.split(from).length - 1;
          if (n !== 1) {
            probes.RC35.push(`the ${label} plant found its text ${n} time(s) in ${file}, not once`);
            return null;
          }
          writeFileSync(join(root, file), text.split(from).join(to));
          return root;
        };
        // (a) The refusal of a command the entry does not run, reworded to `bun cli.ts <command>` alone.
        const reworded = copyWith('reworded', false, join('src', 'cli', 'shared.ts'), 'installed, \\`rigc ${doc.name}\\` once @esotericsoftware/spine-core is installed beside the package; from a source checkout, ', '');
        if (reworded !== null) {
          const read = routeFaults(reworded, new Set<Reading>(['refusal']), null);
          if (read.faults.length === 0) probes.RC35.push('the refusal reworded to `bun cli.ts <command>` alone left RC33 green');
          else if (!read.faults[0].startsWith('the refusal of ')) probes.RC35.push(`the reworded refusal read red for another reason: ${read.faults[0].slice(0, 200)}`);
          else reds35.push(`reworded refusal: RC33 red on ${read.faults.length} sentence(s), the first "${read.faults[0].slice(0, 90)}…"`);
        }
        // (b) The absent side's tail without the route — RC33 cannot see it (the tail then names no cli.ts), RC34 has to.
        const routeless = copyWith('routeless', false, join('src', 'spine_side.ts'), '`${POSING_RUNTIME_TAIL}; ${SPINE_SIDE_ROUTE}`', 'POSING_RUNTIME_TAIL');
        if (routeless !== null) {
          const blind = routeFaults(routeless, new Set<Reading>(['seam']), null).faults.length;
          const read = seamFaults(routeless, null, stub34);
          if (read.length === 0) probes.RC35.push("the absent side's posing tail without the route left RC34 green");
          else if (!read.every((p) => p.includes('does not end on the install route'))) probes.RC35.push(`the routeless tail read red for another reason: ${read[0].slice(0, 200)}`);
          else reds35.push(`routeless absent tail: RC34 red on ${read.length} input(s), RC33 on ${blind}`);
        }
        // (c) The route added where the runtime is linked and failed to load.
        const misplaced = copyWith(
          'misplaced',
          true,
          join('src', 'render.ts'),
          '(err as Error).message, POSING_RUNTIME_TAIL));',
          "(err as Error).message, `${POSING_RUNTIME_TAIL}; the entry that links it runs them — installed, the same \\`rigc\\` once @esotericsoftware/spine-core is installed beside the package`));",
        );
        if (misplaced !== null) {
          const read = seamFaults(null, misplaced, stub34);
          if (read.length === 0) probes.RC35.push('the route added to the present-and-failing posing refusal left RC34 green');
          else if (!read.every((p) => p.includes('names the install route'))) probes.RC35.push(`the misplaced route read red for another reason: ${read[0].slice(0, 200)}`);
          else reds35.push(`route on the present-and-failing side: RC34 red on ${read.length} input(s)`);
        }
        if (reds35.length !== 3 && probes.RC35.length === 0) probes.RC35.push(`${reds35.length} of 3 plants read red`);
        figures.RC35 = `in copies of the tree: ${reds35.join('; ')}`;

        // RC36–RC38 — the refusal of `validate` on a rigc build says that build already ran the gate (issue #1097). A consumer
        // read the refusal as a gate the install could not run (#1095). RC36 holds the sentence to the directory: on the build
        // cli_core.ts wrote above, as the positional, as its skeleton.json and with the consumer's own `--profile spine`, the
        // refusal is the one an export gets with gatedOnWriteSentence inserted after its first sentence and nothing else moved;
        // on that build with its model document taken away, and with no target at all, it is the export's, word for word.
        // RC37 holds RC33's walk to the new sentence: the walk read it whole as one sentence. RC38 plants each of three
        // faults in its own copy and reads which control turns red.
        const gatedFaults = (root: string): { faults: string[]; shapes: number } => {
          const out: string[] = [];
          const exportDir = join(root, '..', `${basename(root)}-rc36-export`);
          if (!existsSync(exportDir)) {
            cpSync(coreOut, exportDir, { recursive: true });
            rmSync(join(exportDir, MODEL_DOCUMENT_FILE));
          }
          const lineOf = (args: string[]): { status: number | null; line: string } => {
            const r = runEntryIn(root, 'cli_core.ts', args, work);
            return { status: r.status, line: firstErr(r) };
          };
          const plain = lineOf(['validate', exportDir]);
          const head = `rigc validate: \`validate\` runs through spine-core (`;
          const seam = `${SPINE_SIDE_ABSENT}. `;
          if (plain.status !== 1 || !plain.line.startsWith(head) || plain.line.split(seam).length !== 2) {
            out.push(`validate on a Spine export exited ${plain.status} saying ${JSON.stringify(plain.line.slice(0, 200))}, not the runtime refusal`);
            return { faults: out, shapes: 0 };
          }
          const bare = lineOf(['validate']);
          if (bare.line !== plain.line) out.push(`validate with no target printed ${JSON.stringify(bare.line.slice(0, 200))}, not the export's refusal`);
          if (plain.line.includes(`has ${MODEL_DOCUMENT_FILE} beside it`)) out.push(`validate on a Spine export says it is a rigc build: ${JSON.stringify(plain.line.slice(0, 400))}`);
          const skeleton = join(coreOut, 'skeleton.json');
          const shapes: Array<[string, string[]]> = [
            ['the build directory', ['validate', coreOut]],
            ['its skeleton.json', ['validate', skeleton]],
            ['the build directory with --profile spine', ['validate', coreOut, '--profile', 'spine']],
          ];
          for (const [label, args] of shapes) {
            const got = lineOf(args);
            const want = plain.line.split(seam).join(`${seam}${gatedOnWriteSentence(skeleton)} `);
            if (got.status !== 1 || got.line !== want) out.push(`validate on ${label} exited ${got.status} saying ${JSON.stringify(got.line.slice(0, 600))}, not the export's refusal with the gated-on-write sentence after its first`);
          }
          return { faults: out, shapes: shapes.length + 2 };
        };
        const live36 = gatedFaults(tree);
        probes.RC36.push(...live36.faults);
        figures.RC36 =
          `${row1060.name} as cli_core.ts built it, the package absent: validate on ${live36.shapes - 2} spelling(s) of the build exits 1 with the gated-on-write sentence ` +
          'between the refusal\'s first sentence and the install route and nothing else moved; on the build with its model document removed, and with no target, it is the refusal it was';

        const wanted = gatedOnWriteSentence(join(coreOut, 'skeleton.json'));
        const met = live33.read.filter((r) => r.sentence === wanted);
        if (met.length !== 1) probes.RC37.push(`RC33's walk read the gated-on-write sentence ${met.length} time(s) as a whole sentence, not once`);
        else {
          const at = live33.read.indexOf(met[0]);
          const next = live33.read[at + 1];
          if (next === undefined || next.label !== met[0].label || !NAMES_CLI.test(next.sentence) || !ROUTE.test(next.sentence)) {
            probes.RC37.push(`the sentence after the gated-on-write one in ${met[0].label} is ${JSON.stringify(next?.sentence.slice(0, 200) ?? 'none')}, not the install route`);
          }
          figures.RC37 = `RC33's walk read ${met[0].label} and met the gated-on-write sentence whole, once, followed in the same refusal by the sentence naming cli.ts and the install route`;
        }

        const reds38: string[] = [];
        const shared = join('src', 'cli', 'shared.ts');
        // (a) The sentence keyed on the wrong condition — on an export, not on a build.
        const inverted = copyWith('gated-inverted', false, shared, 'build.modelPath === null ? null : gatedOnWriteSentence', 'build.modelPath !== null ? null : gatedOnWriteSentence');
        if (inverted !== null) {
          const read = gatedFaults(inverted).faults;
          if (read.length === 0) probes.RC38.push('the sentence keyed on an export rather than a build left RC36 green');
          else reds38.push(`inverted condition: RC36 red on ${read.length} probe(s)`);
        }
        // (b) The table's mark taken off `validate` — the sentence never prints.
        const unmarked = copyWith('gated-unmarked', false, shared, ', rerunsTheGate: true }', ' }');
        if (unmarked !== null) {
          const read = gatedFaults(unmarked).faults;
          if (read.length === 0) probes.RC38.push("validate's rerunsTheGate mark taken away left RC36 green");
          else if (!read.every((p) => p.startsWith('validate on '))) probes.RC38.push(`the unmarked table read red for another reason: ${read[0].slice(0, 200)}`);
          else reds38.push(`mark removed: RC36 red on ${read.length} spelling(s)`);
        }
        // (c) The new sentence sending its reader to `bun cli.ts validate` with no install route.
        const routeless38 = copyWith('gated-routeless', false, shared, "'with A00_ROUNDTRIP_PARSE alone reported as a SKIP.'", "'with A00_ROUNDTRIP_PARSE alone reported as a SKIP, which `bun cli.ts validate` runs.'");
        if (routeless38 !== null) {
          const read = routeFaults(routeless38, new Set<Reading>(['refusal']), null).faults;
          if (read.length === 0) probes.RC38.push('the gated-on-write sentence naming cli.ts without the route left RC33 green');
          else if (!read.every((p) => p.startsWith('the refusal of validate on a rigc build: '))) probes.RC38.push(`the routeless sentence read red elsewhere: ${read[0].slice(0, 200)}`);
          else reds38.push(`sentence naming cli.ts without the route: RC33 red on ${read.length} sentence(s), "${read[0].slice(0, 90)}…"`);
        }
        if (reds38.length !== 3 && probes.RC38.length === 0) probes.RC38.push(`${reds38.length} of 3 plants read red`);
        figures.RC38 = `in copies of the tree: ${reds38.join('; ')}`;

        // RC39–RC41 — the figures line (issue #1114). A consumer building with the published package read the build's closing
        // `..` line as the summary of what was written, and on the entry without spine-core it carried the four constraint
        // counts alone. RC39 holds the two entries' figures lines on every gallery build to the same keys, in the same order,
        // with the same values — profile included, since both entries read it off the one `--profile` argument. RC40 plants
        // a key dropped from the core side's stats, and the old merge order, each in its own copy, and reads RC39's
        // comparison name the fault. RC41 is the consumer's case: a build with no constraint at all (the contained probe,
        // physicsConstraints=0) under the profile that runs its archetype rules, whose figures follow `rig` and `profile`.
        const figuresOf = (stdout: string): Array<Array<[string, string]>> =>
          stdout
            .split('\n')
            .filter((line) => /^ {2}\.\. {4}[A-Za-z]\w*=/.test(line))
            .map((line) => line.slice('  ..    '.length).split(' ').map((pair): [string, string] => [pair.slice(0, pair.indexOf('=')), pair.slice(pair.indexOf('=') + 1)]));
        const figuresFaults = (label: string, full: string, core: string): string[] => {
          const a = figuresOf(full);
          const b = figuresOf(core);
          if (a.length === 0) return [`${label}: cli.ts build printed no figures line, so there is nothing to compare`];
          if (a.length !== b.length) return [`${label}: cli.ts build printed ${a.length} figures line(s) and cli_core.ts ${b.length}`];
          const out: string[] = [];
          a.forEach((lineA, i) => {
            const keysA = lineA.map(([k]) => k);
            const keysB = b[i].map(([k]) => k);
            const valueB = new Map(b[i]);
            const missing = lineA.filter(([k]) => !valueB.has(k));
            const extra = keysB.filter((k) => !keysA.includes(k));
            if (missing.length > 0) out.push(`${label}: cli_core.ts's figures line has no ${missing.map(([k, v]) => `${k} (cli.ts: ${k}=${v})`).join(', ')}`);
            if (extra.length > 0) out.push(`${label}: cli_core.ts's figures line has ${extra.join(', ')}, which cli.ts's does not`);
            for (const [k, v] of lineA) if (valueB.has(k) && valueB.get(k) !== v) out.push(`${label}: ${k}=${v} on cli.ts and ${k}=${String(valueB.get(k))} on cli_core.ts`);
            if (missing.length === 0 && extra.length === 0 && keysA.join(' ') !== keysB.join(' ')) out.push(`${label}: the same keys in another order — cli.ts [${keysA.join(' ')}], cli_core.ts [${keysB.join(' ')}]`);
          });
          return out;
        };
        const fullOf = (name: string, out: string): ReturnType<typeof runCli> =>
          runCli(['build', '--rig', join(ROOT, name, 'rig.json'), '--motion', join(ROOT, name, 'motion.json'), '--images', join(ROOT, name, 'parts'), '--out', out]);
        const coreOf = (root: string, name: string, out: string): ReturnType<typeof runCli> =>
          runEntryIn(root, 'cli_core.ts', ['build', '--rig', join(ROOT, name, 'rig.json'), '--motion', join(ROOT, name, 'motion.json'), '--images', join(ROOT, name, 'parts'), '--out', out], work);
        const rows39 = [...galleryBuilds].filter((g) => existsSync(join(ROOT, g.name, 'rig.json')) && existsSync(join(ROOT, g.name, 'parts'))).sort((x, y) => (x.name < y.name ? -1 : 1));
        const keys39: number[] = [];
        for (const [i, g] of rows39.entries()) {
          const pairRun = g.name === row1060.name ? { full: fullRun, core: coreRun } : { full: fullOf(g.name, join(work, `rc39-full-${i}`)), core: coreOf(tree, g.name, join(work, `rc39-core-${i}`)) };
          if (pairRun.full.status !== 0 || pairRun.core.status !== 0) {
            probes.RC39.push(`${g.name}: cli.ts exited ${pairRun.full.status} and cli_core.ts ${pairRun.core.status} — ${JSON.stringify(firstErr(pairRun.core).slice(0, 200))}`);
            continue;
          }
          probes.RC39.push(...figuresFaults(g.name, pairRun.full.stdout, pairRun.core.stdout));
          keys39.push(figuresOf(pairRun.core.stdout)[0]?.length ?? 0);
        }
        if (keys39.length === 0) probes.RC39.push('no gallery build with its spec and parts beside it was compared');
        figures.RC39 =
          `${keys39.length} gallery build(s) [${rows39.map((g) => g.name).join(', ')}], each by both entries with the package absent for cli_core.ts: ` +
          `the figures line the same keys in the same order with the same values, ${Math.min(...keys39)} to ${Math.max(...keys39)} key(s) per line, profile included`;

        const reds40: string[] = [];
        const plants40: Array<{ label: string; file: string; from: string; to: string; names: string }> = [
          { label: 'version dropped from the emitted side', file: join('src', 'assertions', 'emitted', 'index.ts'), from: '  stats.version = ', to: '  void ', names: 'has no version' },
          { label: 'the model side merged first', file: join('src', 'cli', 'core_commands.ts'), from: 'stats: { ...text.stats, ...model.stats },', to: 'stats: { ...model.stats, ...text.stats },', names: 'the same keys in another order' },
        ];
        for (const [i, plant] of plants40.entries()) {
          const root = absentTree(join(work, `rc40-${i}`));
          const text = readFileSync(join(root, plant.file), 'utf8');
          const n = text.split(plant.from).length - 1;
          if (n !== 1) {
            probes.RC40.push(`the plant "${plant.label}" found its text ${n} time(s) in ${plant.file}, not once`);
            continue;
          }
          writeFileSync(join(root, plant.file), text.split(plant.from).join(plant.to));
          const planted = coreOf(root, row1060.name, join(work, `rc40-core-${i}`));
          const read = planted.status === 0 ? figuresFaults(row1060.name, fullRun.stdout, planted.stdout) : [`cli_core.ts exited ${planted.status}`];
          if (read.length === 0) probes.RC40.push(`the plant "${plant.label}" left RC39's comparison green`);
          else if (!read.some((fault) => fault.includes(plant.names))) probes.RC40.push(`the plant "${plant.label}" read red for another reason: ${read[0].slice(0, 200)}`);
          else reds40.push(`${plant.label}: RC39 red on "${read.find((fault) => fault.includes(plant.names))?.slice(0, 120)}"`);
        }
        if (reds40.length !== plants40.length && probes.RC40.length === 0) probes.RC40.push(`${reds40.length} of ${plants40.length} plants read red`);
        figures.RC40 = `in copies of the tree, ${row1060.name} built by cli_core.ts against cli.ts's: ${reds40.join('; ')}`;

        const containedArgs = (out: string): string[] => ['build', '--rig', CONTAINED.rigPath, '--motion', CONTAINED.motionPath, '--manifest', CONTAINED.manifestPath, '--profile', 'rig-play', '--out', out];
        // Built inside the fixture's own directory (issue #1127), so neither entry's pages spell a temp directory.
        const rc41Root = buildRootIn(CONTAINED.dir, 'rigc-rc41-');
        const fullBare = runCli(containedArgs(join(rc41Root, 'rc41-full')));
        const coreBare = runEntryIn(tree, 'cli_core.ts', containedArgs(join(rc41Root, 'rc41-core')), work);
        const bareLine = figuresOf(coreBare.stdout)[0] ?? [];
        const bareKeys = bareLine.map(([k]) => k);
        if (fullBare.status !== 0 || coreBare.status !== 0) probes.RC41.push(`${CONTAINED.rig} (contained cut): cli.ts exited ${fullBare.status} and cli_core.ts ${coreBare.status} — ${JSON.stringify(firstErr(coreBare).slice(0, 200))}`);
        else {
          const constraintCounts = bareKeys.filter((k) => /Constraints$|TimelineKeys$|SharedTargets$/.test(k));
          if (new Map(bareLine).get('physicsConstraints') !== '0') probes.RC41.push(`the contained probe's cli_core.ts line reads physicsConstraints=${String(new Map(bareLine).get('physicsConstraints'))}, not 0 — it is not the build with no constraints`);
          if (bareKeys.length <= constraintCounts.length) probes.RC41.push(`cli_core.ts's figures line on the contained probe is the constraint counts alone: [${bareKeys.join(' ')}]`);
          probes.RC41.push(...figuresFaults(`${CONTAINED.rig} (contained cut)`, fullBare.stdout, coreBare.stdout));
        }
        figures.RC41 = `the contained probe (no constraints), --profile rig-play, by both entries: cli_core.ts prints [${bareKeys.join(' ')}], cli.ts's line key for key`;
      }
    }
    const cases: Array<[string, string, string]> = [
      ['RC27', 'RC27_EVERY_COMMAND_TAKING_A_BUILD_REFUSES_A_PATH_HOLDING_NONE_BY_ONE_STATEMENT', 'issue #1046: validate on a directory holding no skeleton.json died on an ENOENT and a stack, and diff on a directory on an EISDIR; the refusal comes from the one function that states what a build is, so a command added later cannot read the path unguarded. The plant is the guard #1046 is about, taken out'],
      ['RC28', 'RC28_THE_ROUND_TRIPS_RULES_RESTATED_OVER_THE_EMITTED_TEXT_PRINT_ITS_LINES_AND_A00_SKIPS_BY_NAME', 'issue #1060: the build a user runs links no spine-core, so the rules only the round trip ran must run over the text the emitter wrote — each is the round trip\'s clause word for word, which only a comparison on the same texts and the same mutants shows; the parse itself has no second reader, and its SKIP names it'],
      ['RC29', 'RC29_THE_SECOND_ENTRYS_BUILD_WRITES_WHAT_CLI_TS_BUILD_WRITES_PLAIN_COPIED_AND_PACKED', 'issue #1060: one package, and the entry a user runs is the one without the runtime — its build is the product\'s, so it is the same build only if every file is the same bytes, under every flag that changes what is written'],
      ['RC30', 'RC30_THE_SECOND_ENTRYS_BUILD_WRITES_NOTHING_ON_RED_WITH_CLI_TSS_REFUSAL', 'emit only after green is the doctrine on every entry, and a gate that went red on one entry and green on the other would be two products'],
      ['RC31', 'RC31_ONE_COMMAND_NAME_TWO_BODIES_EACH_PAGE_SAYS_HOW_ITS_BUILD_IS_GATED', 'issue #1060: runtime: false | { for } said which entry runs a command; a command whose body differs by entry needs the table to say so, cli.ts\'s page must stay the page it was, and the second page has to say which rules did not run'],
      ['RC32', 'RC32_THE_ABSENT_STATE_BUILDS_AND_EVERY_COMMAND_READS_WHAT_IT_WROTE_AS_CLI_TS_READS_ITS_OWN', 'issue #1060: the build is the start of the loop; the commands after it have to read what it wrote exactly as they read cli.ts\'s, with the package absent, or the entry a user runs is a different tool'],
      ['RC33', 'RC33_EVERY_SENTENCE_THE_SECOND_ENTRY_PRINTS_NAMING_CLI_TS_NAMES_THE_INSTALL_ROUTE', 'issue #1079: on an install the second entry is what `rigc` runs without the runtime, and a sentence sending its reader to `bun cli.ts` alone gives somebody with no clone nothing to do; #1072 fixed seven such sentences by hand, and only a walk over everything the entry prints, derived from the command table, keeps the next one from landing green'],
      ['RC34', 'RC34_THE_SEAMS_TAIL_NAMES_THE_ROUTE_WHERE_THE_RUNTIME_IS_ABSENT_AND_NOT_WHERE_IT_FAILED', 'issue #1079: render --poser spine, an export and explain --poser spine on an install said the runtime could not be used and stopped there; the same tail is printed when the runtime is installed and fails to load, where "install it" is the wrong sentence, so the route is held on one side and its absence on the other'],
      ['RC35', 'RC35_A_REFUSAL_REWORDED_TO_CLI_TS_ALONE_OR_THE_ROUTE_ON_THE_WRONG_SIDE_OF_THE_SEAM_TURNS_RC33_OR_RC34_RED', 'RC33 and RC34 read green on a tree that names the route everywhere and on a walk that reads nothing alike; the plants are what show each sees the sentence it is about'],
      ['RC36', 'RC36_VALIDATE_REFUSED_ON_A_RIGC_BUILD_SAYS_THE_BUILD_RAN_THE_GATE_AND_ON_AN_EXPORT_SAYS_WHAT_IT_SAID', 'issue #1097: a consumer ran validate after every build, met the refusal on the entry without spine-core and read it as a gate the install could not run (#1095), because the refusal said only what validate needs; the one fact that ends the question is in the directory, and an export, which carries no record, keeps the sentence it had'],
      ['RC37', 'RC37_RC33S_WALK_READS_THE_GATED_ON_WRITE_SENTENCE_WHOLE_BEFORE_THE_INSTALL_ROUTE', 'issue #1097: RC33 holds every sentence the entry prints to the install route, so a sentence added to a refusal is in its population only if the walk reads a refusal that carries it — and reads it as one sentence, not split on a path'],
      ['RC38', 'RC38_THE_SENTENCE_ON_AN_EXPORT_THE_MARK_REMOVED_OR_CLI_TS_WITHOUT_THE_ROUTE_TURNS_RC36_OR_RC33_RED', 'RC36 and RC37 read green on a tree that prints the sentence nowhere if they read nothing; the plants show each sees the fault it is about'],
      ['RC39', 'RC39_BOTH_ENTRIES_PRINT_ONE_FIGURES_LINE_THE_SAME_KEYS_IN_THE_SAME_ORDER_WITH_THE_SAME_VALUES', 'issue #1114: the closing figures line is what a consumer without the runtime reads as the summary of what the build wrote, and on that entry it carried four constraint counts where cli.ts prints pages, regions, bones, slots, animations and the version — every one of them readable from what the entry already parses, so the line differing is a fault, and only a comparison of the two lines on the same builds shows it'],
      ['RC40', 'RC40_A_KEY_DROPPED_FROM_THE_CORE_SIDES_STATS_OR_THE_OLD_MERGE_ORDER_TURNS_RC39_RED_BY_NAME', 'RC39 reads green on two lines that print nothing if it reads nothing; the plants are a figure dropped and the merge order this issue changed, and each must be named by what it broke'],
      ['RC41', 'RC41_A_BUILD_WITH_NO_CONSTRAINTS_PRINTS_THE_WHOLE_FIGURES_LINE_ON_THE_CORE_ENTRY', 'issue #1114: the consumer\'s build had no constraint, so the core entry\'s line was physicsConstraints=0 alone; the build with nothing for the constraint rules to count is the case the report was about, under the profile whose archetype rules write figures after rig and profile'],
    ];
    for (const [key, code, why] of cases) {
      const held = probes[key].length === 0;
      say(code, held, probeDetail(held, probes[key], figures[key]), why);
    }
  }

  rmSync(work, { recursive: true, force: true });
  return bad;
}

// ---------------------------------------------------------------------------
// an entry with the package absent (issue #1052) — RC24–RC26's instruments
// ---------------------------------------------------------------------------




/**
 * The static closure of `entry` over `population`: every module it reaches by
 * a value import, re-export or side-effect import (comments are not code; an
 * `import type` links nothing and is not followed), and each reached module
 * that imports `@esotericsoftware/spine-core` as a value, with the shortest
 * chain of modules that reaches it.
 */
function entryClosure(population: ReadonlyMap<string, string>, entry: string): { modules: string[]; linkers: Array<{ module: string; chain: string[] }> } {
  const via = new Map<string, string | null>([[entry, null]]);
  const queue = [entry];
  const linkers: Array<{ module: string; chain: string[] }> = [];
  const chainOf = (module: string): string[] => {
    const chain: string[] = [];
    for (let at: string | null = module; at !== null; at = via.get(at) ?? null) chain.unshift(at);
    return chain;
  };
  while (queue.length > 0) {
    const rel = queue.shift() as string;
    const text = population.get(rel);
    if (text === undefined) continue;
    for (const { spec, typeOnly } of specifiersOf(codeOnly(text))) {
      if (typeOnly) continue;
      if (/^@esotericsoftware\/spine-core(\/|$)/.test(spec)) {
        if (!linkers.some((l) => l.module === rel)) linkers.push({ module: rel, chain: [...chainOf(rel), spec] });
        continue;
      }
      if (!spec.startsWith('.')) continue;
      const target = join(dirname(rel), spec).split('\\').join('/');
      if (!via.has(target)) {
        via.set(target, rel);
        queue.push(target);
      }
    }
  }
  return { modules: [...via.keys()].filter((m) => population.has(m)).sort(), linkers };
}

/**
 * Each command's `runtime` mark held to the import graph: the module that
 * registers its body (`CORE_COMMAND_RUNS` in `src/cli/core_commands.ts`,
 * `SPINE_COMMAND_RUNS` in `src/cli/spine_commands.ts`) and whether that
 * module's closure reaches spine-core. A command marked `false` whose module
 * reaches it, one marked with a need whose module reaches none, and one no
 * module (or both) registers are faults, each named.
 */
function runtimeMarkFaults(
  docs: ReadonlyArray<{ name: string; runtime: false | { for: string; core?: unknown } }>,
  population: ReadonlyMap<string, string>,
): { faults: string[]; core: string[]; spine: string[]; both: string[] } {
  const registrars: Array<[string, Readonly<Record<string, unknown>>]> = [
    ['src/cli/core_commands.ts', CORE_COMMAND_RUNS],
    ['src/cli/spine_commands.ts', SPINE_COMMAND_RUNS],
  ];
  const reach = new Map(registrars.map(([module]) => [module, entryClosure(population, module).linkers] as const));
  const faults: string[] = [];
  const core: string[] = [];
  const spine: string[] = [];
  // A command with a body of its own in the entry that links none of the runtime (`runtime.core`, issue #1060) is
  // registered there by `CORE_ENTRY_RUNS`, whose module is the core one: marked and registered, both or neither.
  const both: string[] = [];
  const coreModuleLinks = reach.get('src/cli/core_commands.ts') ?? [];
  for (const doc of docs) {
    const marked = doc.runtime !== false && doc.runtime.core !== undefined;
    const registered = Object.prototype.hasOwnProperty.call(CORE_ENTRY_RUNS, doc.name);
    if (marked !== registered) faults.push(`${doc.name} ${marked ? 'states a second body and CORE_ENTRY_RUNS registers none' : 'is registered by CORE_ENTRY_RUNS and states no second body'}`);
    else if (marked && coreModuleLinks.length > 0) faults.push(`${doc.name}'s second body is registered by src/cli/core_commands.ts, which reaches spine-core: ${coreModuleLinks[0].chain.join(' > ')}`);
    else if (marked) both.push(doc.name);
  }
  for (const doc of docs) {
    const by = registrars.filter(([, runs]) => Object.prototype.hasOwnProperty.call(runs, doc.name)).map(([module]) => module);
    if (by.length !== 1) {
      faults.push(`${doc.name} is registered by ${by.length} module(s) [${by.join(', ')}], not one`);
      continue;
    }
    const linkers = reach.get(by[0]) ?? [];
    if (doc.runtime === false && linkers.length > 0) faults.push(`${doc.name} is marked runtime: false and ${by[0]} reaches spine-core: ${linkers[0].chain.join(' > ')}`);
    else if (doc.runtime !== false && linkers.length === 0) faults.push(`${doc.name} is marked as needing spine-core (${doc.runtime.for}) and ${by[0]} links none of it, so an entry without the runtime refuses it for nothing`);
    else (doc.runtime === false ? core : spine).push(doc.name);
  }
  return { faults, core, spine, both };
}
