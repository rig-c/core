import { ROOT } from './root.ts';
import { join } from 'node:path';
import { mkdirSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import { tempCensus, tempGrowth } from './temp-observation.ts';
import { spawnSync } from 'node:child_process';
import { recipesText } from '../../tools/emit_hashes.ts';

/**
 * One hand-shaped run of a tool that builds into a work directory (issue
 * #1140): no `--work` unless `argv` names one, and a private `TMPDIR` of its
 * own under `parent`, so what the run left in `tmpdir()` is read exactly —
 * nothing else writes there. `made` is the directory the tool named on stderr
 * (`… work directory <path>`), so a case is judged only once it is known to
 * have reached its `mkdtemp`: a run that refused before it would leave nothing
 * and prove nothing.
 */
function handShapedRun(parent: string, label: string, argv: readonly string[]): { status: number | null; stderr: string; tmp: string; left: string[]; made: string | null } {
  const tmp = join(parent, label);
  mkdirSync(tmp, { recursive: true });
  const before = tempCensus(tmp);
  const result = spawnSync(process.execPath, [...argv], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, env: { ...process.env, TMPDIR: tmp } });
  const made = /work directory (.+)$/m.exec(result.stderr)?.[1] ?? null;
  return { status: result.status, stderr: result.stderr, tmp, left: tempGrowth(before, tempCensus(tmp)), made };
}

/**
 * The inputs every work-directory case runs on, written under `dir`: a
 * recipes document whose one build refuses at once (a tool reads it, makes its
 * work directory, and runs one `rigc build` that exits 1 — the cheapest path
 * that reaches the `mkdtemp`, since every tool reads its recipes before it
 * makes the directory), and a root whose gallery holds one rig of that kind,
 * which a `base` run stages and refuses.
 */
function workDirInputs(dir: string): { recipes: string; plantRoot: string } {
  mkdirSync(dir, { recursive: true });
  const recipes = join(dir, 'refused-recipes.json');
  const build = ['build', '--rig', '{{work}}/absent/rig.json', '--motion', '{{work}}/absent/motion.json', '--out', '{{out}}'];
  writeFileSync(recipes, recipesText([{ name: 'refused', stage: [], commands: [build] }]));
  const plantRoot = join(dir, 'refused-root');
  const rig = join(plantRoot, 'gallery', 'refused');
  mkdirSync(rig, { recursive: true });
  writeFileSync(join(rig, 'rig.json'), '{}\n');
  writeFileSync(join(rig, 'motion.json'), '{}\n');
  writeFileSync(join(rig, 'README.md'), 'bun cli.ts build --rig gallery/refused/rig.json --motion gallery/refused/motion.json --out gallery/refused/build\n');
  return { recipes, plantRoot };
}

/**
 * What a work-directory case found wrong. `prefix` is the `mkdtemp` prefix the
 * run must have made its directory with (null for a run that must make none);
 * `left` is what it may leave, as `tempGrowth` spells it.
 */
function workDirProbes(label: string, run: ReturnType<typeof handShapedRun>, status: number, prefix: string | null, left: readonly string[] = []): string[] {
  const probes: string[] = [];
  if (run.status !== status) probes.push(`${label}: exit ${String(run.status)}, not ${status}: ${run.stderr.trim().split('\n').pop()?.slice(0, 200) ?? ''}`);
  if (prefix !== null && (run.made === null || !run.made.startsWith(join(run.tmp, prefix)))) {
    probes.push(`${label}: named no work directory ${prefix}XXXXXX in its tmpdir() on stderr, so it never reached the mkdtemp this case is about`);
  }
  if (prefix === null && run.made !== null) probes.push(`${label}: named a work directory it should not have made`);
  if (run.left.join(', ') !== left.join(', ')) probes.push(`${label} left ${run.left.join(', ') || 'nothing'} in its tmpdir(), not ${left.join(', ') || 'nothing'}`);
  return probes;
}

/**
 * The work-directory rule (issue #1140) held on one of the two hashes tools,
 * for `EH08` and `RH09`: hand-shaped runs, each in a private `TMPDIR`, on
 * every exit path a `finally` sees — exit 0, a red check (exit 1), a refusal
 * after the directory was made (exit 2), a throw nothing catches (exit 1) —
 * must leave 0 `rigc-*` entries; `--keep-work` leaves exactly the one it names;
 * `--keep-work` beside `--work` and a near-miss spelling are refused by name
 * with nothing made; and the plant — the helper opened and never closed, the
 * shape of a tool whose removal is skipped — is read by the prefix it leaves.
 */
function workDirCases(tool: 'emit_hashes' | 'render_hashes', parent: string, inputs: { recipes: string; plantRoot: string }): { probes: string[]; said: string } {
  const script = `tools/${tool}.ts`;
  const runPrefix = `rigc-${tool.replace('_', '-')}-`;
  const basePrefix = `${runPrefix}base-`;
  const probes: string[] = [];
  const run = (label: string, args: readonly string[]): ReturnType<typeof handShapedRun> => handShapedRun(parent, label, [script, ...args]);
  const runArgs = (out: string): string[] => ['run', '--recipes', inputs.recipes, '--out', out];
  probes.push(...workDirProbes('run, exit 0', run('green', runArgs(join(parent, 'green.json'))), 0, runPrefix));
  probes.push(...workDirProbes('base --check, red', run('red', ['base', '--check', '--root', inputs.plantRoot, '--file', join(parent, 'absent-base.json')]), 1, basePrefix));
  const refused = run('refused', ['base', '--root', inputs.plantRoot, '--file', join(parent, 'absent-base.json')]);
  probes.push(...workDirProbes('base, refused after the directory was made', refused, 2, basePrefix));
  if (!refused.stderr.includes('pass --keep-work to read it')) probes.push('base, refused: the refusal points at logs beside the work directory and does not say it is removed or how to keep it');
  probes.push(...workDirProbes('run, an uncaught throw', run('throw', runArgs(join(parent, 'absent-dir', 'out.json'))), 1, runPrefix));
  const kept = run('kept', [...runArgs(join(parent, 'kept.json')), '--keep-work']);
  probes.push(...workDirProbes('run --keep-work', kept, 0, runPrefix, [`${runPrefix} +1`]));
  if (kept.made !== null && !kept.stderr.includes(`${tool}: --keep-work kept the work directory ${kept.made}`)) probes.push('run --keep-work: stderr does not name the directory it kept');
  const named = join(parent, 'named-work');
  const both = run('both', [...runArgs(join(parent, 'both.json')), '--keep-work', '--work', named]);
  probes.push(...workDirProbes('run --keep-work --work', both, 2, null));
  if (!both.stderr.includes('--keep-work beside --work')) probes.push(`run --keep-work --work: stderr ${JSON.stringify(both.stderr.trim().slice(0, 200))} does not refuse the pair by name`);
  if (existsSync(named)) probes.push('run --keep-work --work: the named work directory was made by a refused run');
  const spelled = run('spelled', [...runArgs(join(parent, 'spelled.json')), '--keep-work=1']);
  probes.push(...workDirProbes('run --keep-work=1', spelled, 2, null));
  if (!spelled.stderr.includes('"--keep-work=1" is not --keep-work')) probes.push('run --keep-work=1: not refused by name');
  // The plant: the helper's directory opened and never closed, in a process of its own.
  const plant = handShapedRun(parent, 'plant', ['-e', `import { WorkDirectory } from './tools/work_dir.ts'; new WorkDirectory('plant').open(undefined, false, ${JSON.stringify(runPrefix)}, (m) => new Error(m));`]);
  const plantRead = plant.status === 0 && plant.left.join(', ') === `${runPrefix} +1`;
  if (!plantRead) probes.push(`the plant (a directory opened and never removed) read exit ${String(plant.status)} and ${plant.left.join(', ') || 'nothing'}, not ${runPrefix} +1 — the census would not see a skipped removal`);
  return {
    probes,
    said:
      `${tool}, run by hand in private tmpdir()s: exit 0, a red base --check (exit 1), a base refused after its directory was made (exit 2) and an uncaught throw (exit 1) each named their ${runPrefix}/${basePrefix} directory and left 0 rigc-* entries; ` +
      `--keep-work left exactly ${runPrefix} +1 and named it on stderr; --keep-work beside --work and --keep-work=1 were refused by name with nothing made; the plant, a directory opened and never removed, is read as ${runPrefix} +1`,
  };
}

/**
 * The bones of a rig spec, parsed. Only the fields the plants below touch are
 * typed; the rest of the spec is carried through `JSON.stringify` untouched.
 */
type SpecBone = { name: string; parent?: string; x?: number };

function editSpecBones(path: string, edit: (bones: SpecBone[]) => string): string {
  const spec = JSON.parse(readFileSync(path, 'utf8')) as { bones: SpecBone[] };
  const what = edit(spec.bones);
  writeFileSync(path, `${JSON.stringify(spec, null, 2)}\n`);
  return what;
}

export { editSpecBones, handShapedRun, workDirCases, workDirInputs, workDirProbes };
export type { SpecBone };
