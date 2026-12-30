import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { historyTaint } from '../../src/core/constraints.ts';
import { CoreInputError, readModel, type CompiledDocument } from '../../src/core/index.ts';
import {
  ORACLE_RAW_SPEC,
  ORACLE_PHASES,
  type OraclePhase,
  ORACLE_PHYSICS,
  type OraclePhysics,
  ORACLE_DEFAULT_SAMPLES,
  ORACLE_DEFAULT_DT,
  ORACLE_DEFAULT_TOL,
  OracleInputError,
  type OracleOptions,
  type OracleDocument,
  dumpText,
} from './document.ts';
import { parseDt } from './sampling.ts';
import { viewOf } from './model.ts';
import { loadOracleData, dumpSkeleton } from './spine.ts';
import { coreDump } from './core.ts';
import { uvSourceOf } from './uvs.ts';
import { asOracleDocument } from './read.ts';
import { comparisonLines } from './report.ts';
import { compareDumps } from './compare.ts';
import { compareUnposed, historyLines } from './unposed.ts';

/** Where a dump's input is: a build directory, or a skeleton and its atlas. */
export function resolveDumpInput(paths: readonly string[]): { skeleton: string; atlas: string } {
  if (paths.length === 1) {
    const dir = paths[0];
    if (!existsSync(dir) || !statSync(dir).isDirectory()) {
      throw new OracleInputError(`dump: ${dir} is not a build directory (pass <build dir>, or <skeleton.json> <atlas>)`);
    }
    const skeleton = join(dir, 'skeleton.json');
    const atlas = join(dir, 'skeleton.atlas');
    const missing = [skeleton, atlas].filter((p) => !existsSync(p));
    if (missing.length > 0) {
      throw new OracleInputError(`dump: build directory ${dir} has no ${missing.map((p) => p.slice(dir.length + 1)).join(' and no ')} — rigc build writes both`);
    }
    return { skeleton, atlas };
  }
  if (paths.length === 2) {
    const missing = paths.filter((p) => !existsSync(p));
    if (missing.length > 0) throw new OracleInputError(`dump: no such file: ${missing.join(', ')}`);
    return { skeleton: paths[0], atlas: paths[1] };
  }
  throw new OracleInputError(`dump: expected <build dir> or <skeleton.json> <atlas>, got ${paths.length} path(s)`);
}

const USAGE = [
  'usage:',
  '  bun tools/pose_oracle.ts dump <build dir> --out <json> [--samples 9] [--phase grid|off|irr|dense] [--skin all|none|<name>] [--physics none|step] [--dt 1/60] [--raw]',
  '  bun tools/pose_oracle.ts dump <skeleton.json> <atlas> --out <json> [same flags]',
  '  bun tools/pose_oracle.ts dump --core <skeleton.model.json> [--atlas <atlas>] --out <json> [same flags]',
  '  bun tools/pose_oracle.ts compare <a.json> <b.json> [--tol-xy 1e-6] [--tol-m 1e-6]',
  '  bun tools/pose_oracle.ts unposed <build dir> [--samples 9] [--phase grid|off|irr|dense] [--skin all|none|<name>] [--physics none|step] [--dt 1/60]',
].join('\n');

function parseFlags(args: readonly string[], known: readonly string[], switches: readonly string[] = []): { positional: string[]; flags: Map<string, string> } {
  const positional: string[] = [];
  const flags = new Map<string, string>();
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (!arg.startsWith('--')) {
      positional.push(arg);
      continue;
    }
    // A switch takes no value (`--raw`, issue #966).
    if (switches.includes(arg)) {
      if (flags.has(arg)) throw new OracleInputError(`${arg} given twice`);
      flags.set(arg, 'true');
      continue;
    }
    if (!known.includes(arg)) throw new OracleInputError(`unknown flag ${arg}; this command takes ${[...known, ...switches].join(', ')}`);
    const value = args[i + 1];
    if (value === undefined || value.startsWith('--')) throw new OracleInputError(`${arg} needs a value`);
    if (flags.has(arg)) throw new OracleInputError(`${arg} given twice`);
    flags.set(arg, value);
    i++;
  }
  return { positional, flags };
}

function tolerance(flag: string, text: string | undefined): number {
  if (text === undefined) return ORACLE_DEFAULT_TOL;
  const v = Number(text);
  if (!Number.isFinite(v) || v < 0) throw new OracleInputError(`${flag} ${JSON.stringify(text)} is not a non-negative number`);
  return v;
}

/** Parse the dump flags into options, refusing every bad value by name. */
export function dumpOptions(flags: Map<string, string>): OracleOptions {
  const phase = flags.get('--phase') ?? 'grid';
  if (!(ORACLE_PHASES as readonly string[]).includes(phase)) throw new OracleInputError(`--phase ${JSON.stringify(phase)} is not one of ${ORACLE_PHASES.join(', ')}`);
  const samplesText = flags.get('--samples') ?? String(ORACLE_DEFAULT_SAMPLES);
  const samples = Number(samplesText);
  if (!Number.isSafeInteger(samples) || samples < 1) throw new OracleInputError(`--samples ${JSON.stringify(samplesText)} is not a whole number of at least 1`);
  const physics = flags.get('--physics') ?? 'none';
  if (!(ORACLE_PHYSICS as readonly string[]).includes(physics)) throw new OracleInputError(`--physics ${JSON.stringify(physics)} is not one of ${ORACLE_PHYSICS.join(', ')}`);
  if (physics === 'none' && flags.has('--dt')) throw new OracleInputError('--dt is the stepping interval and --physics none steps nothing; pass --physics step or drop --dt');
  const dt = physics === 'step' ? parseDt(flags.get('--dt') ?? ORACLE_DEFAULT_DT) : null;
  const options: OracleOptions = { phase: phase as OraclePhase, samples, skin: flags.get('--skin') ?? 'all', physics: physics as OraclePhysics, dt };
  if (flags.has('--raw')) options.raw = true;
  return options;
}

/** `unposed <build dir>`: spine-core twice (sequential and fresh) and the core, in memory, signed. See unposed.ts for the comparison rules. Returns the exit code. */
function unposedCommand(rest: readonly string[], print: (line: string) => void): number {
  const { positional, flags } = parseFlags(rest, ['--samples', '--phase', '--skin', '--physics', '--dt']);
  if (positional.length !== 1) throw new OracleInputError(`unposed: expected <build dir>, got ${positional.length} path(s)`);
  const input = resolveDumpInput(positional);
  const modelPath = join(positional[0], 'skeleton.model.json');
  if (!existsSync(modelPath)) throw new OracleInputError(`unposed: build directory ${positional[0]} has no skeleton.model.json — rigc build writes it beside skeleton.json`);
  const options: OracleOptions = { ...dumpOptions(flags), signed: true };
  const data = loadOracleData(readFileSync(input.skeleton, 'utf8'), readFileSync(input.atlas, 'utf8'), input.skeleton);
  let model: CompiledDocument;
  try {
    model = readModel(readFileSync(modelPath, 'utf8'), modelPath);
  } catch (err) {
    if (err instanceof CoreInputError) throw new OracleInputError(err.message);
    throw err;
  }
  const sequential = dumpSkeleton(data, options);
  // The fresh reading is taken under --physics none: under the step a pass carries the one before it by design, and the core walks the same steps.
  const fresh = options.physics === 'none' ? dumpSkeleton(data, { ...options, fresh: true }) : null;
  // Under the step, a differing bone-sample is HISTORY only by the taint of a writer into an inactive bone (`historyTaint` in src/core/constraints.ts) — the core's own walk, not a measurement.
  let taint: Map<string, string> | null = null;
  if (fresh === null) {
    let view: CompiledDocument;
    try {
      view = viewOf(model, options.skin);
    } catch (err) {
      if (err instanceof CoreInputError) throw new OracleInputError(`unposed: ${err.message}`);
      throw err;
    }
    taint = new Map([...historyTaint(view).tainted].map(([bone, w]) => [bone, `${w.kind}/${w.name} on inactive ${w.inactive}`]));
  }
  const c = compareUnposed(sequential, coreDump(model, options), fresh, taint);
  if (c.boneSamples + c.history + c.taintHistory === 0) throw new OracleInputError(`unposed: no bone of ${positional[0]} is unposed under --skin ${options.skin} in either pose — nothing to compare, which is not a pass`);
  print(`pose_oracle unposed A=spine-core B=core ${positional[0]} (skin ${options.skin}, ${options.phase}, ${options.samples} sample(s), physics ${options.physics}${fresh === null ? '; no fresh reading under the step, so a bone-sample is classed HISTORY only by the taint of a writer into an inactive bone, never by measurement' : ''})`);
  const activeAtSetup = new Set((sequential.setup.bones ?? []).filter((r) => r[7] === 1).map((r) => r[0]));
  for (const line of historyLines(data, c, activeAtSetup)) print(`  ${line}`);
  for (const [writer, w] of c.taintByWriter) print(`  HISTORY (by the writer's taint; no fresh reading under the step) ${writer}: ${w.poses.size} of ${c.poses} samples (bones ${[...w.bones].map((b) => `"${b}"`).join(', ')})`);
  for (const line of c.readings) print(`  ${line}`);
  for (const f of c.findings.slice(0, 20)) print(`  ${f}`);
  if (c.findings.length > 20) print(`  … ${c.findings.length - 20} more`);
  const history = `${c.history} HISTORY bone-sample(s) by measurement and ${c.taintHistory} by a writer's taint (the step), compared with nothing`;
  print(
    c.findings.length === 0
      ? `IDENTICAL — ${c.boneSamples} unposed bone-sample(s) over ${c.poses} pose(s), every number equal by Object.is (signed zeros included); ${history}`
      : `DIFF — ${c.boneSamples - c.exact} of ${c.boneSamples} unposed bone-sample(s) differ where the runtime's two readings agree; ${history}; first: ${c.findings[0]}`,
  );
  return c.findings.length === 0 ? 0 : 1;
}

/** The command; returns the exit code. */
export function oracleMain(argv: readonly string[], print: (line: string) => void = console.log, warn: (line: string) => void = console.error): number {
  const [command, ...rest] = argv;
  try {
    if (command === 'dump') {
      const { positional, flags } = parseFlags(rest, ['--out', '--samples', '--phase', '--skin', '--physics', '--dt', '--core', '--atlas'], ['--raw']);
      const out = flags.get('--out');
      if (out === undefined) throw new OracleInputError('dump: --out <json> is required');
      const options = dumpOptions(flags);
      const core = flags.get('--core');
      const atlasFlag = flags.get('--atlas');
      // The spine-core dump reads its atlas as the second path; --atlas is the core's, which reads no page layout off the model.
      if (atlasFlag !== undefined && core === undefined) throw new OracleInputError('--atlas is the core dump\'s (dump --core <model> --atlas <file>); the spine-core dump takes its atlas as the second path, <skeleton.json> <atlas>');
      if (atlasFlag !== undefined && !existsSync(atlasFlag)) throw new OracleInputError(`dump --core: --atlas ${atlasFlag}: no such file`);
      if (core !== undefined) {
        if (positional.length > 0) throw new OracleInputError(`dump --core takes the model document and no other path, got ${positional.join(' ')}`);
        if (!existsSync(core)) throw new OracleInputError(`dump --core: no such file ${core}`);
        let model: CompiledDocument;
        try {
          model = readModel(readFileSync(core, 'utf8'), core);
        } catch (err) {
          if (err instanceof CoreInputError) throw new OracleInputError(err.message);
          throw err;
        }
        const dump = coreDump(model, options, {}, atlasFlag === undefined ? null : uvSourceOf(readFileSync(atlasFlag, 'utf8'), readFileSync(core, 'utf8')));
        writeFileSync(out, dumpText(dump));
        print(
          `pose_oracle: the core posed ${core}: ${model.bones.length} bones, setup.bones ${dump.setup.bones === null ? 'ABSENT' : 'posed'}, ` +
            `${model.slots.length} slots, setup.slots ${dump.setup.slots === null ? 'ABSENT' : 'posed'}, ` +
            `setup.attachments ${dump.setup.attachments === null ? 'ABSENT' : `${dump.setup.attachments.length} posed`}, setup.clips ${dump.setup.clips === null ? 'ABSENT' : `${dump.setup.clips.length} posed`}, setup.clipped ${dump.setup.clipped === null ? 'ABSENT' : `${dump.setup.clipped.length} posed`}; ` +
            `${model.animations.length} animation(s) × ${options.samples} sample(s), animations.bones ${(dump.absent ?? []).some((x) => x[0] === 'animations.bones') ? 'ABSENT' : 'posed'}, ` +
            `animations.slots ${(dump.absent ?? []).some((x) => x[0] === 'animations.slots') ? 'ABSENT' : 'posed'}, ` +
            `setup.uvs ${dump.setup.uvs === null ? 'ABSENT' : `${dump.setup.uvs.length} posed`}, animations.uvs ${(dump.absent ?? []).some((x) => x[0] === 'animations.uvs') ? 'ABSENT' : 'posed'}; ` +
            `absent: ${(dump.absent ?? []).map((x) => x[0]).join(', ')} → ${out}`,
        );
        return 0;
      }
      const input = resolveDumpInput(positional);
      const data = loadOracleData(readFileSync(input.skeleton, 'utf8'), readFileSync(input.atlas, 'utf8'), input.skeleton);
      const dump = dumpSkeleton(data, options);
      writeFileSync(out, dumpText(dump));
      print(
        `pose_oracle: posed ${input.skeleton} (${options.phase}, ${options.samples} sample(s), skin ${options.skin}, physics ${options.physics}): ` +
          `${dump.bones.length} bones, ${dump.slots.length} slots, ${dump.animations.length} animation(s) → ${out}`,
      );
      return 0;
    }
    if (command === 'unposed') return unposedCommand(rest, print);
    if (command === 'compare') {
      const { positional, flags } = parseFlags(rest, ['--tol-xy', '--tol-m']);
      if (positional.length !== 2) throw new OracleInputError(`compare: expected <a.json> <b.json>, got ${positional.length} path(s)`);
      const read = (path: string): OracleDocument => {
        if (!existsSync(path)) throw new OracleInputError(`compare: no such file ${path}`);
        let value: unknown;
        try {
          value = JSON.parse(readFileSync(path, 'utf8'));
        } catch (err) {
          throw new OracleInputError(`${path}: not JSON — ${(err as Error).message}`);
        }
        return asOracleDocument(value, path);
      };
      const a = read(positional[0]);
      const b = read(positional[1]);
      // Two --raw documents compare at tolerance 0 (issue #966): a tolerance flag on them is refused by compareDumps, and none given means 0, not the grid's default.
      const rawPair = a.spec === ORACLE_RAW_SPEC && b.spec === ORACLE_RAW_SPEC;
      const c = compareDumps(a, b, rawPair && !flags.has('--tol-xy') && !flags.has('--tol-m') ? { xy: 0, m: 0 } : { xy: tolerance('--tol-xy', flags.get('--tol-xy')), m: tolerance('--tol-m', flags.get('--tol-m')) });
      print(`pose_oracle compare A=${positional[0]} B=${positional[1]}`);
      for (const line of comparisonLines(c)) print(line);
      return c.identical ? 0 : 1;
    }
    throw new OracleInputError(command === undefined ? 'no command' : `unknown command ${JSON.stringify(command)}`);
  } catch (err) {
    if (err instanceof OracleInputError) {
      warn(`pose_oracle: ${err.message}`);
      if (err.message.startsWith('no command') || err.message.startsWith('unknown command')) warn(USAGE);
      return 2;
    }
    throw err;
  }
}
