import { existsSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { readModel } from '../../src/core/index.ts';
import { MODEL_DOCUMENT_FILE } from '../../src/model.ts';
import { HashesInputError, readRecipes, TREE_ROOT, treeRecipes } from '../emit_hashes.ts';
import { readKeepWork, WorkDirectory } from '../work_dir.ts';
import { GATE_BLOCKS } from './schema.ts';
import { buildRecipes } from './recipes.ts';
import { gateBuilt } from './gate.ts';
import {
  censusTable,
  slotCensusTable,
  animationCensusTable,
  attachmentCensusTable,
  constraintCensusTable,
  pathCensusTable,
  steppedCensusTable,
} from './tables.ts';
import {
  animationReachLines,
  timelineKindLines,
  slotReachLines,
  attachmentReachLines,
  constraintReachLines,
  constraintKindLines,
  reachLines,
  pathReachLines,
  steppedReachLines,
  skinReachLines,
  clippedReachLines,
  uvReachLines,
} from './reach.ts';
import { rawCensusLines, gateVerdict } from './verdict.ts';
import { walkProbes, walkBuilt, walkLines } from './walk.ts';
import { noSkinProbeBuilds, noSkinWalkProbes } from './no-skin-probes.ts';
import { noSkinBuilt, noSkinLines } from './no-skin.ts';
import { boundsBuilt, boundsLines } from './bounds.ts';
import { runtimeBuilt, runtimeLines } from './runtime.ts';
import { sliderPhysicsWalkRows, sliderPhysicsSteppedLines } from './slider-physics.ts';

/** A refusal about an input — the command exits 2 on it. */
export class GateInputError extends Error {}

function parseFlags(args: readonly string[], known: readonly string[], switches: readonly string[] = []): Map<string, string> {
  const flags = new Map<string, string>();
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    // A switch takes no value (`--raw`, issue #966).
    if (switches.includes(arg)) {
      if (flags.has(arg)) throw new GateInputError(`${arg} given twice`);
      flags.set(arg, 'true');
      continue;
    }
    if (!known.includes(arg)) throw new GateInputError(`unknown argument ${arg}; this command takes ${known.join(', ')}`);
    const value = args[i + 1];
    if (value === undefined || value.startsWith('--')) throw new GateInputError(`${arg} needs a value`);
    if (flags.has(arg)) throw new GateInputError(`${arg} given twice`);
    flags.set(arg, value);
    i++;
  }
  return flags;
}

/** The command; returns the exit code. */
export function gateMain(argv: readonly string[], print: (line: string) => void = console.log, warn: (line: string) => void = console.error): number {
  const scope = new WorkDirectory('core_gate');
  try {
    const { argv: args, keep } = readKeepWork(argv, ['--raw', '--walk'], (m) => new GateInputError(m));
    const flags = parseFlags(args, ['--recipes', '--root', '--work'], ['--raw', '--walk']);
    const raw = flags.has('--raw');
    const walk = flags.has('--walk');
    if (raw && walk) throw new GateInputError('--raw and --walk are two runs: --walk compares full doubles already, at tolerance 0');
    const root = resolve(flags.get('--root') ?? TREE_ROOT);
    if (!existsSync(root) || !statSync(root).isDirectory()) throw new GateInputError(`--root ${root} is not a directory`);
    const named = flags.get('--recipes');
    const recipes = named === undefined ? treeRecipes(root, warn) : readRecipes(named);
    if (recipes.length === 0) throw new GateInputError('no recipes to run');
    const workFlag = flags.get('--work');
    const work = scope.open(workFlag, keep, 'rigc-core-gate-', (m) => new GateInputError(m));
    warn(`core_gate: ${recipes.length} recipe(s), work directory ${work}`);
    if (walk) {
      const walked = walkLines([...walkBuilt(buildRecipes(recipes, work, root, warn)), ...walkProbes(), ...noSkinWalkProbes(join(work, 'noskin-probes'))]);
      for (const line of walked.lines) print(line);
      // The slider-physics probes (issue #1049), their own block after the corpus's verdict, which they do not move.
      const sliders = walkLines(sliderPhysicsWalkRows());
      for (const line of sliders.lines) print(line.startsWith('WALK ') ? `SLIDER PHYSICS PROBES ${line} (issue #1049)` : line);
      return walked.ok && sliders.ok ? 0 : 1;
    }
    const built = buildRecipes(recipes, work, root, warn);
    const rows = gateBuilt(built, {}, undefined, raw);
    for (const row of rows) {
      const blocks = row.blocks === null ? '' : ` [${GATE_BLOCKS.map((b) => `${b} ${row.blocks?.[b].verdict}`).join(', ')}]`;
      print(
        `  ${row.verdict.padEnd(9)} ${row.name}${blocks}: ${row.boneSamples} bone-sample(s), ${row.slotRows} slot row(s) and ${row.attachmentRows} attachment row(s) of ${row.vertices} vertices compared, worst Δxy ${raw ? `${row.worstXy} ulp` : row.worstXy.toFixed(6)}, worst Δabcd ${raw ? `${row.worstM} ulp` : row.worstM.toFixed(6)}` +
          (row.why === null ? '' : ` — ${row.why}`),
      );
      for (const a of row.animations) print(`              animation ${JSON.stringify(a.name)}: bones ${a.bones}, slots ${a.slots}, drawOrder ${a.drawOrder}, attachments ${a.attachments}, clips ${a.clips}, clipped ${a.clipped}, uvs ${a.uvs}, events ${a.events}${a.why === null ? '' : ` — ${a.why}`}`);
      for (const k of row.perSkin ?? []) {
        print(`              skin ${JSON.stringify(k.skin)}: ${k.verdict} [${GATE_BLOCKS.map((b) => `${b} ${k.blocks[b].verdict}`).join(', ')}], stepped bones ${k.stepped.verdict}${k.why === null ? '' : ` — ${k.why}`}${k.stepped.why === null ? '' : ` — stepped: ${k.stepped.why}`}`);
      }
      const st = row.stepped;
      if (st !== undefined && ((row.constraintCensus?.physics ?? 0) > 0 || st.verdict !== 'IDENTICAL')) {
        print(`              stepped (--physics step, dt ${st.dt} in both documents): bones ${st.verdict}, ${st.boneSamples} bone-sample(s)${st.why === null ? '' : ` — ${st.why}`}`);
        for (const a of st.steps) print(`                steps between samples, ${JSON.stringify(a.animation)}: [${a.counts.join(', ')}] (${a.counts.reduce((x, y) => x + y, 0)} in all)`);
      }
    }
    print('');
    for (const line of censusTable(rows)) print(line);
    print('');
    for (const line of slotCensusTable(rows)) print(line);
    print('');
    for (const line of attachmentCensusTable(rows)) print(line);
    print('');
    for (const line of animationCensusTable(rows)) print(line);
    print('');
    for (const line of constraintCensusTable(rows)) print(line);
    print('');
    for (const line of pathCensusTable(rows)) print(line);
    print('');
    for (const line of steppedCensusTable(rows)) print(line);
    print('');
    for (const line of reachLines(rows)) print(line);
    for (const line of slotReachLines(rows)) print(line);
    for (const line of attachmentReachLines(rows)) print(line);
    for (const line of animationReachLines(rows)) print(line);
    for (const line of constraintReachLines(rows)) print(line);
    for (const line of pathReachLines(rows)) print(line);
    for (const line of steppedReachLines(rows)) print(line);
    for (const line of clippedReachLines(rows)) print(line);
    for (const line of uvReachLines(rows)) print(line);
    for (const line of skinReachLines(rows)) print(line);
    const kinds = new Map<string, string[]>();
    for (const [i, row] of rows.entries()) {
      // Refused chains can leave partial output. Never reopen it for a census.
      if (row.verdict === 'REFUSED') continue;
      const path = join(built[i].out, MODEL_DOCUMENT_FILE);
      kinds.set(row.name, readModel(readFileSync(path, 'utf8')).constraints.map((c) => c.kind));
    }
    for (const line of constraintKindLines(rows, kinds)) print(line);
    for (const line of timelineKindLines(rows)) print(line);
    // --- #966 raw: begin ---
    if (raw) for (const line of rawCensusLines(rows)) print(line);
    // --- #966 raw: end ---
    // Issue #1051: the rows posed with no skin set — the corpus's in the class, and the probes.
    const noSkin = noSkinLines(noSkinBuilt(built, noSkinProbeBuilds(join(work, 'noskin-probes')), raw));
    for (const line of noSkin.lines) print(line);
    // Issue #907: the header's setup-pose bounding box, rigc's core against spine-core's getBounds.
    const bounds = boundsLines(boundsBuilt(built));
    for (const line of bounds.lines) print(line);
    // Issue #1591: the third dumper, the runtime poser, against the oracle at tolerance 0.
    const runtime = runtimeLines(runtimeBuilt(built));
    for (const line of runtime.lines) print(line);
    const verdict = gateVerdict(rows);
    print(raw ? `RAW (full doubles, tolerance 0, worst in ulps) ${verdict.line}` : verdict.line);
    // The slider-physics probes (issue #1049), their own block after the corpus's verdict, which they do not move.
    const probes = sliderPhysicsSteppedLines(raw);
    for (const line of probes.lines) print(line);
    return verdict.ok && noSkin.ok && bounds.ok && runtime.ok && probes.ok ? 0 : 1;
  } catch (err) {
    if (err instanceof GateInputError || err instanceof HashesInputError) {
      warn(`core_gate: ${err.message}`);
      return 2;
    }
    throw err;
  } finally {
    scope.close(warn);
  }
}
