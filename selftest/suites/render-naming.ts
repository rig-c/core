import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import {
  FrameSetDirError,
  SEGMENT_MAX,
  SETUP_POSE_DIR,
  frameSetDir,
  frameSetDirs,
  frameSetSuffix,
  pathSegment,
} from '../../src/render_shared.ts';
import { FRAMES_SIDECAR, type FramesSidecar, GEOMETRY_FILE, PROTOCOL_FPS } from '../../src/render.ts';
import { raisedBy } from '../support/plant-faults.ts';
import { probeDetail, reportCase } from '../support/report.ts';
import { runCli } from '../support/run-cli.ts';
import { writeProbeRig } from '../support/probe-rig.ts';
import { staticMotionIn, STATIC_MOTION } from '../support/static-motion.ts';
import { ANGLE_PROBE, buildAngleProbe } from './angle-range.ts';
import { ROOT } from '../support/root.ts';

// ---------------------------------------------------------------------------
// render-naming — what a render's directories and geometry.json are called, held to the code (issue #1414)
// ---------------------------------------------------------------------------

/** The guide's and `render --help`'s sentence on the set directories, as the naming function spells it — every fragment it must carry. */
/**
 * The rate rule as the help and the guide spell it over a placeholder: `frameSetDir` with its name left unmapped, since
 * `<anim>` stands for a name rather than being one (issue #1744 — the mapping would spell it `~003canim~003e`).
 */
const frameSetSpelling = (animation: string, fps: number): string => `${animation}${frameSetSuffix(fps)}`;

function fpsNamingFragments(name: (animation: string, fps: number) => string): string[] {
  const other = 24;
  return [
    `\`${name('<anim>', other).split(String(other)).join('<fps>')}/\``,
    `\`--fps ${other}\` writes \`${name('<anim>', other)}/\``,
    `the default ${PROTOCOL_FPS} writes \`${name('<anim>', PROTOCOL_FPS)}/\``,
  ];
}

/**
 * The setup-pose case of the `--out` sentence (issue #1524): the one set a rig
 * with no animation writes, named by the naming function over `SETUP_POSE_DIR`
 * at the default rate and at another, and the `animation: null` frames.json
 * records it with. Held at the two `--out` places only — the `--out` row and
 * AUTHORING's `--out` paragraph are where a reader of the render root looks.
 */
function setupNamingFragments(name: (animation: string, fps: number) => string): string[] {
  const other = 24;
  return [
    `\`${name(SETUP_POSE_DIR, PROTOCOL_FPS)}/\` at the default`,
    `\`${name(SETUP_POSE_DIR, other).split(String(other)).join('<fps>')}/\` at any other`,
    `\`--fps ${other}\` writes \`${name(SETUP_POSE_DIR, other)}/\``,
    '`animation: null`',
  ];
}

/** Each place's text against the setup-pose fragments, whitespace folded — `fpsNamingFaults`' shape, so a fault starts with its place's label. */
function setupNamingFaults(places: ReadonlyArray<readonly [string, string]>, name: (animation: string, fps: number) => string): string[] {
  const faults: string[] = [];
  for (const [label, text] of places) {
    const folded = text.replace(/\s+/g, ' ');
    for (const fragment of setupNamingFragments(name)) if (!folded.includes(fragment)) faults.push(`${label} does not say ${JSON.stringify(fragment)}`);
  }
  return faults;
}

/**
 * A render of a rig with no animation against what the `--out` row names
 * (issue #1524): the row says the setup-pose set's directory at this rate, the
 * root holds that directory and no other, and frames.json lists that one set
 * under `sets[].dir` with `animation: null`. Every fault starts with `label`.
 */
function setupSetFaults(label: string, row: string, root: string, fps: number): string[] {
  const faults: string[] = [];
  const want = frameSetDir(SETUP_POSE_DIR, fps);
  const fragment = fps === PROTOCOL_FPS ? setupNamingFragments(frameSetDir)[0] : setupNamingFragments(frameSetDir)[2];
  if (!row.replace(/\s+/g, ' ').includes(fragment)) faults.push(`${label}: the --out row does not name ${JSON.stringify(fragment)}, the directory a ${fps}-fps render of a rig with no animation writes`);
  const sidecarPath = join(root, FRAMES_SIDECAR);
  if (!existsSync(sidecarPath)) return [...faults, `${label}: wrote no ${FRAMES_SIDECAR}`];
  const sheet = JSON.parse(readFileSync(sidecarPath, 'utf8')) as FramesSidecar;
  const dirs = readdirSync(root).filter((f) => statSync(join(root, f)).isDirectory()).sort();
  if (JSON.stringify(dirs) !== JSON.stringify([want])) faults.push(`${label}: the root holds directories [${dirs.join(', ')}], the help names [${want}]`);
  const named = sheet.sets.map((set) => set.dir);
  if (JSON.stringify(named) !== JSON.stringify([want])) faults.push(`${label}: ${FRAMES_SIDECAR} sets[].dir is [${named.join(', ')}], the help names [${want}]`);
  for (const set of sheet.sets) if (set.animation !== null) faults.push(`${label}: ${FRAMES_SIDECAR} set "${set.dir}" records animation ${JSON.stringify(set.animation)}, the help names \`animation: null\``);
  return faults;
}

/**
 * docs/AUTHORING.md's two statements of where `render` writes (issue #1468): the render
 * paragraph of the CLI reference, from its bold lead to the next command's, and the
 * `render` row of the command table. Each is cut out by its own lead so a
 * sentence moved into the neighbouring paragraph does not count, and a lead that
 * is gone is returned as the fault rather than read as an empty, clean place.
 */
function readmeRenderPlaces(readme: string): { places: Array<readonly [string, string]>; faults: string[] } {
  const places: Array<readonly [string, string]> = [];
  const faults: string[] = [];
  const lead = '**`render`** samples every animation';
  const at = readme.indexOf(lead);
  const end = at < 0 ? -1 : readme.indexOf('**`preview`**', at);
  if (at < 0 || end < 0) faults.push(`docs/AUTHORING.md has no render paragraph from ${JSON.stringify(lead)} to the **\`preview\`** one`);
  else places.push(['docs/AUTHORING.md render paragraph', readme.slice(at, end)]);
  const row = readme.split('\n').find((line) => line.startsWith('| `render --candidate <dir>` |'));
  if (row === undefined) faults.push('docs/AUTHORING.md\'s command table has no "| `render --candidate <dir>` |" row');
  else places.push(['docs/AUTHORING.md Commands row', row]);
  return { places, faults };
}

/** Each place's text against the fragments, whitespace folded so a wrapped line reads as one. */
function fpsNamingFaults(places: ReadonlyArray<readonly [string, string]>, name: (animation: string, fps: number) => string): string[] {
  const faults: string[] = [];
  for (const [label, text] of places) {
    const folded = text.replace(/\s+/g, ' ');
    for (const fragment of fpsNamingFragments(name)) if (!folded.includes(fragment)) faults.push(`${label} does not say ${JSON.stringify(fragment)}`);
  }
  return faults;
}

/**
 * `render --help`'s `--out` row (issue #1505): the line from `  --out <dir>` to
 * the next flag's, so the rule stated under `--fps` cannot stand in for it — a
 * reader of `--out` reads that row and no other. A row that is gone is the fault.
 */
function renderOutRow(help: string): { row: string | null; fault: string | null } {
  const row = help.split('\n').find((line) => line.startsWith('  --out <dir>')) ?? null;
  return row === null ? { row, fault: 'render --help has no "  --out <dir>" row' } : { row, fault: null };
}

/**
 * The per-set lines a render printed (`  ..    <name> N frame(s), … -> <dir>`)
 * against the root it wrote (issue #1505): every path a line ends in must be a
 * directory on disk and one of frames.json's `sets[].dir` under that root, and
 * every set frames.json names must have a line. The path is what the reader
 * copies, so it is held to the disk and the sidecar, never to the naming function.
 */
function setLineFaults(label: string, stdout: string, root: string, sheet: FramesSidecar): string[] {
  const faults: string[] = [];
  const printed = stdout
    .split('\n')
    .map((line) => /^ {2}\.\. {4}\S.* \d+ frame\(s\), .* -> (.+)$/.exec(line))
    .filter((m): m is RegExpExecArray => m !== null)
    .map((m) => resolve(m[1]));
  const sets = sheet.sets.map((set) => resolve(root, set.dir));
  if (printed.length === 0) faults.push(`${label}: printed no per-set line ending in "-> <dir>"`);
  for (const path of printed) {
    if (!existsSync(path)) faults.push(`${label}: a set line ends in "<out>/${relative(root, path)}", which is not on disk`);
    if (!sets.includes(path)) faults.push(`${label}: a set line ends in "<out>/${relative(root, path)}", which is none of ${FRAMES_SIDECAR}'s sets[].dir [${sheet.sets.map((set) => set.dir).join(', ')}]`);
  }
  for (const path of sets) if (!printed.includes(path)) faults.push(`${label}: ${FRAMES_SIDECAR} names set "${relative(root, path)}" and no set line ends in it`);
  return faults;
}

/** The key lists §8.2 states, read off its sentence: top level (with `?` for a key written only when set), a frame, `setup`, a bone, an attachment. */
function geometryKeysStated(guide: string): { top: Array<{ key: string; optional: boolean }>; frame: string[]; setup: string[]; bone: string[]; attachment: string[] } | string {
  const folded = guide.replace(/\s+/g, ' ');
  const at = folded.indexOf('**The keys, as the file writes them.**');
  if (at < 0) return '§8.2 has no "**The keys, as the file writes them.**" sentence';
  const sentence = folded.slice(at, folded.indexOf('Inside `setup` and each frame:', at));
  const clause = (from: string, to: string): string | null => {
    const i = sentence.indexOf(from);
    const j = sentence.indexOf(to, i + from.length);
    return i < 0 || j < 0 ? null : sentence.slice(i + from.length, j);
  };
  const top = clause('Top level: ', ' — ');
  const frame = clause('Each frame: ', ';');
  const setup = clause('and `setup`: ', '.');
  if (top === null || frame === null || setup === null) return `§8.2's keys sentence has no "Top level: … — ", "Each frame: …;" or "and \`setup\`: …." clause: ${JSON.stringify(sentence.slice(0, 200))}`;
  const spans = (text: string): Array<{ key: string; optional: boolean }> => [...text.matchAll(/`([A-Za-z]+)`(\?)?/g)].map((m) => ({ key: m[1], optional: m[2] === '?' }));
  const braces = (lead: string): string[] => {
    const i = folded.indexOf(lead);
    const m = i < 0 ? null : /`\{ ([^}]*) \}`/.exec(folded.slice(i));
    return m === null ? [] : m[1].split(',').map((k) => k.trim());
  };
  return {
    top: spans(top),
    frame: spans(frame).map((s) => s.key),
    setup: spans(setup).map((s) => s.key),
    bone: braces('- `bones` — every bone in declaration order:'),
    attachment: braces('- `attachments` — every slot showing a region or a mesh'),
  };
}

/** The stated key lists against two written files — one with every optional key unset, one with every one set. */
function geometryKeysFaults(stated: ReturnType<typeof geometryKeysStated>, plain: Record<string, unknown>, full: Record<string, unknown>): string[] {
  if (typeof stated === 'string') return [stated];
  const faults: string[] = [];
  const same = (label: string, want: readonly string[], got: readonly string[]): void => {
    if (JSON.stringify(want) !== JSON.stringify(got)) faults.push(`${label}: the guide says [${want.join(', ')}], the file is written with [${got.join(', ')}]`);
  };
  same('top level, nothing optional set', stated.top.filter((k) => !k.optional).map((k) => k.key), Object.keys(plain));
  same('top level, every optional key set', stated.top.map((k) => k.key), Object.keys(full));
  const frames = plain.frames as Array<Record<string, unknown>>;
  const first = frames[0] ?? {};
  same('a frame', stated.frame, Object.keys(first));
  same('setup', stated.setup, Object.keys(plain.setup as Record<string, unknown>));
  same('a bone', stated.bone, Object.keys(((first.bones as unknown[]) ?? [])[0] ?? {}));
  same('an attachment', stated.attachment, Object.keys(((first.attachments as unknown[]) ?? [])[0] ?? {}));
  return faults;
}

/**
 * The probe rig with one rotation per name in `names`, keyed as the names are given (issue #1744): a name a folder
 * cannot hold and a pair one case-insensitive filesystem would make one folder of are both legal animation names.
 */
function buildNamedProbe(names: readonly string[]): { outDir: string; work: string; built: string[] } {
  const dirs = writeProbeRig();
  const motionPath = join(dirs.dir, 'named.motion.json');
  const animations = Object.fromEntries(
    names.map((name, i) => [name, { duration: 0.5, loop: false, tracks: [{ bone: 'block', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 0.5, v: [10 * (i + 1)] }] }] }]),
  );
  writeFileSync(motionPath, `${JSON.stringify({ ...STATIC_MOTION, animations }, null, 2)}\n`);
  const build = runCli(['build', '--rig', dirs.rigPath, '--motion', motionPath, '--images', dirs.dir, '--out', dirs.outDir]);
  const built = build.status === 0 ? [] : [`the named probe [${names.map((n) => JSON.stringify(n)).join(', ')}] did not build (exit ${String(build.status)}): ${(build.stdout + build.stderr).trim().slice(-400)}`];
  return { outDir: dirs.outDir, work: dirs.dir, built };
}

/**
 * A render root against the directory each animation is expected under (issue #1744): the directories on disk are
 * exactly those, `frames.json`'s `sets[].dir` names each with its animation unmapped — or, for `--extremes-only`, no
 * `frames.json` and an `extremes.json` in each. Held to `expect`, so a naming function the disk is not is named.
 */
function namedSetFaults(label: string, root: string, animations: readonly string[], expect: (animation: string) => string, extremesOnly: boolean): string[] {
  const faults: string[] = [];
  if (!existsSync(root)) return [`${label}: wrote no ${root}`];
  const want = animations.map(expect);
  const dirs = readdirSync(root).filter((f) => statSync(join(root, f)).isDirectory()).sort();
  if (JSON.stringify(dirs) !== JSON.stringify([...want].sort())) faults.push(`${label}: the root holds directories [${dirs.join(', ')}], expected [${[...want].sort().join(', ')}]`);
  const sidecarPath = join(root, FRAMES_SIDECAR);
  if (extremesOnly) {
    if (existsSync(sidecarPath)) faults.push(`${label}: --extremes-only wrote ${FRAMES_SIDECAR}`);
    for (const dir of want) if (!existsSync(join(root, dir, 'extremes.json'))) faults.push(`${label}: no ${dir}/extremes.json`);
    return faults;
  }
  if (!existsSync(sidecarPath)) return [...faults, `${label}: wrote no ${FRAMES_SIDECAR}`];
  const sheet = JSON.parse(readFileSync(sidecarPath, 'utf8')) as FramesSidecar;
  animations.forEach((animation, i) => {
    const set = sheet.sets.find((s) => s.animation === animation);
    if (set === undefined) faults.push(`${label}: ${FRAMES_SIDECAR} has no set for animation ${JSON.stringify(animation)}`);
    else if (set.dir !== want[i]) faults.push(`${label}: ${FRAMES_SIDECAR} names animation ${JSON.stringify(animation)} under sets[].dir ${JSON.stringify(set.dir)}, expected ${JSON.stringify(want[i])}`);
  });
  return faults;
}

/** A render that must have been refused before writing (issue #1744): a nonzero exit, every word in `says` in its stderr, and no root on disk. */
function refusedRenderFaults(label: string, run: { status: number | null; stderr: string } | null, root: string, says: readonly string[]): string[] {
  if (run === null) return [`${label}: did not run`];
  const faults: string[] = [];
  if (run.status === 0) faults.push(`${label}: exited 0`);
  for (const word of says) if (!run.stderr.includes(word)) faults.push(`${label}: stderr does not say ${JSON.stringify(word)}: ${run.stderr.trim().slice(0, 300)}`);
  if (existsSync(root)) faults.push(`${label}: wrote ${root} although refused`);
  return faults;
}

/**
 * The mapping's table (issue #1744), copied from `@rig-c/parts`' statement of `diagnosticSegment` (rig-c/parts#1364)
 * and widened: [name, suffix, the segment]. The first rows are safe names, which map to themselves byte for byte.
 */
const SEGMENT_TABLE: ReadonlyArray<readonly [string, string, string]> = [
  ['idle', '', 'idle'],
  ['idle', '@24fps', 'idle@24fps'],
  ['VANE_HALF', '', 'VANE_HALF'],
  ['a.b-c+d@e_0', '', 'a.b-c+d@e_0'],
  ['console', '', 'console'],
  ['a:turn', '', 'a~003aturn'],
  ['a:turn', '@24fps', 'a~003aturn@24fps'],
  ['..', '', '.~002e'],
  ['tail.', '', 'tail~002e'],
  ['con.txt', '', '~0063on.txt'],
  ['con.', '', 'con~002e'],
  ['COM1', '', '~0043OM1'],
  ['~', '', '~007e'],
  ['a b ', '', 'a~0020b~0020'],
  ['a/b\\c', '', 'a~002fb~005cc'],
  ['\u{1F600}', '', '~d83d~de00'],
  ['é', '', '~00e9'],
];

/** `map` against the table, and against the two refusals: an empty name, and a segment one past `SEGMENT_MAX` with its suffix. */
function segmentFaults(map: (name: string, suffix: string) => string): string[] {
  const faults: string[] = [];
  const attempt = (name: string, suffix: string): { got: string } | { refused: string } => {
    try {
      return { got: map(name, suffix) };
    } catch (err) {
      if (err instanceof FrameSetDirError) return { refused: err.message };
      throw err;
    }
  };
  for (const [name, suffix, want] of SEGMENT_TABLE) {
    const read = attempt(name, suffix);
    if ('refused' in read) faults.push(`${JSON.stringify(name)} + ${JSON.stringify(suffix)} was refused: ${read.refused}`);
    else if (read.got !== want) faults.push(`${JSON.stringify(name)} + ${JSON.stringify(suffix)} maps to ${JSON.stringify(read.got)}, the table says ${JSON.stringify(want)}`);
  }
  const fits = 'x'.repeat(SEGMENT_MAX - '@24fps'.length);
  const fitRead = attempt(fits, '@24fps');
  if ('refused' in fitRead) faults.push(`a segment of exactly ${SEGMENT_MAX} characters was refused: ${fitRead.refused}`);
  for (const [name, suffix, says] of [['', '', '""'], [`${fits}x`, '@24fps', String(SEGMENT_MAX + 1)]] as const) {
    const read = attempt(name, suffix);
    if (!('refused' in read)) faults.push(`${name.length === 0 ? 'an empty name' : `a segment of ${SEGMENT_MAX + 1} characters`} was not refused (mapped to ${JSON.stringify(read.got.slice(0, 40))})`);
    else if (!read.refused.includes(says)) faults.push(`the refusal of ${name.length === 0 ? 'an empty name' : `a segment of ${SEGMENT_MAX + 1} characters`} does not say ${says}: ${read.refused}`);
  }
  return faults;
}

/** Every frame-set directory the tracked render-hash base names: a safe name already, so the mapping must leave each as it is. */
function renderHashBaseSetDirs(): string[] | string {
  const path = join(ROOT, 'tools/render_hashes.base.json');
  if (!existsSync(path)) return `no ${path}`;
  const base = JSON.parse(readFileSync(path, 'utf8')) as { recipes?: Array<{ files?: Array<{ path: string }> }> };
  const dirs = new Set<string>();
  for (const recipe of base.recipes ?? []) for (const file of recipe.files ?? []) {
    const parts = file.path.split('/');
    if (parts.length > 2) dirs.add(parts[1]);
  }
  return dirs.size === 0 ? `${path} names no frame-set directory` : [...dirs].sort();
}

function runRenderNamingSuite(): number {
  console.log('\n── render-naming: the set directories and geometry.json\'s keys, as the code writes them (issue #1414) ──');
  let bad = 0;
  const say = (name: string, ok: boolean, detail: string, why: string): void => {
    bad += reportCase(name, ok, detail, why);
  };
  const guide = readFileSync(join(ROOT, 'docs/AUTHORING.md'), 'utf8');
  const help = runCli(['render', '--help']);
  const probe = buildAngleProbe(ANGLE_PROBE.inertia.low);
  const pre = [...probe.built];
  if (help.status !== 0) pre.push(`render --help exited ${String(help.status)}`);
  const render = (out: string, extra: string[]): ReturnType<typeof runCli> | null => (pre.length > 0 ? null : runCli(['render', '--candidate', probe.outDir, '--max', '32', ...extra, '--out', join(probe.work, out)]));
  const environmentPath = join(probe.work, 'environment.json');
  writeFileSync(environmentPath, `${JSON.stringify({ spec: 'rigc-environment/1', steps: [{ t: 0.5, wind: [2, 0] }] })}\n`);
  const at24 = render('r_24', ['--fps', '24']);
  const atDefault = render('r_default', ['--geometry']);
  const full = render('r_full', ['--geometry', '--skin', 'default', '--environment', environmentPath]);
  for (const [name, run] of [['--fps 24', at24], ['--geometry', atDefault], ['--geometry --skin --environment', full]] as const) {
    if (pre.length === 0 && (run === null || run.status !== 0)) pre.push(`render ${name} exited ${String(run?.status)}: ${(run?.stderr ?? '').trim().slice(0, 300)}`);
  }
  const readmeRender = readmeRenderPlaces(guide);
  pre.push(...readmeRender.faults);
  const outRow = renderOutRow(help.stdout);
  if (outRow.fault !== null) pre.push(outRow.fault);
  const guideOutLead = 'Three commands take `--out`';
  const guideOutAt = guide.indexOf(guideOutLead);
  const guideOutEnd = guideOutAt < 0 ? -1 : guide.indexOf('`guide` reads this page', guideOutAt);
  if (guideOutAt < 0 || guideOutEnd < 0) pre.push(`docs/AUTHORING.md has no paragraph from ${JSON.stringify(guideOutLead)} to "\`guide\` reads this page"`);
  const places: ReadonlyArray<readonly [string, string]> = [
    ['render --help', help.stdout],
    ['render --help --out row', outRow.row ?? ''],
    ['docs/AUTHORING.md', guide],
    ['docs/AUTHORING.md --out sentence', guideOutAt < 0 || guideOutEnd < 0 ? '' : guide.slice(guideOutAt, guideOutEnd)],
    ...readmeRender.places,
  ];
  const outPlaces = places.filter(([label]) => label === 'render --help --out row' || label === 'docs/AUTHORING.md --out sentence');
  const setupPlantSaid: string[] = [];
  const planted = (animation: string, fps: number): string => (fps === PROTOCOL_FPS ? animation : `${animation}_${fps}fps`);

  // RN01 — item 4: the sentence is in both places, held to the naming function, and the directories on disk are its.
  {
    const probes = pre.length > 0 ? [...pre] : [...fpsNamingFaults(places, frameSetSpelling), ...setupNamingFaults(outPlaces, frameSetDir)];
    if (pre.length === 0) {
      // The plant: each --out place with the setup-pose clause's directories cut, named by that place.
      for (const [label, text] of outPlaces) {
        const without = setupNamingFragments(frameSetDir)
          .slice(0, 3)
          .reduce((t, fragment) => t.split(fragment).join(''), text.replace(/\s+/g, ' '));
        const raised = raisedBy(setupNamingFaults([[label, without]], frameSetDir), { at: label, was: setupNamingFaults(outPlaces, frameSetDir) });
        if (raised.length === 0) probes.push(`${label} with the setup-pose case dropped read clean`);
        else setupPlantSaid.push(raised[0]);
      }
      for (const [root, fps] of [['r_24', 24], ['r_default', PROTOCOL_FPS]] as const) {
        const sheet = JSON.parse(readFileSync(join(probe.work, root, FRAMES_SIDECAR), 'utf8')) as FramesSidecar;
        for (const set of ['turn', 'spin']) {
          const want = frameSetDir(set, fps);
          if (want !== frameSetSpelling(set, fps)) probes.push(`frameSetDir(${JSON.stringify(set)}, ${fps}) is ${JSON.stringify(want)}, and the sentence spells ${JSON.stringify(frameSetSpelling(set, fps))}`);
          if (!sheet.sets.some((s) => s.dir === want) || !existsSync(join(probe.work, root, want))) probes.push(`render at ${fps} fps wrote no "${want}" set for "${set}" (frames.json sets [${sheet.sets.map((s) => s.dir).join(', ')}])`);
        }
      }
    }
    const ok = probes.length === 0;
    say(
      'RN01_THE_FPS_DIRECTORY_SENTENCE_IS_THE_NAMING_FUNCTIONS',
      ok,
      probeDetail(
        ok,
        probes,
        `${places.map(([label]) => label).join(', ')} each say ${fpsNamingFragments(frameSetSpelling).join(', ')} — every fragment derived from frameSetSuffix, the rate rule frameSetDir appends — and a render at 24 fps and at the default writes the directories it names; ` +
          `${outPlaces.map(([label]) => label).join(' and ')} also say the setup-pose case ${setupNamingFragments(frameSetDir).join(', ')}, and with its directories dropped each is named: ${setupPlantSaid.join('; ')}`,
      ),
      'issue #1414 item 4: `--fps 24` wrote `dance@24fps/` and nothing a reader could open said so; a sentence held to the function cannot drift from it — and issue #1468: README.md described `<animation>/` at every rate, so its two places are held to the same function — and issue #1524: a rig with no animation writes `setup/`, which the --out row and paragraph described as "each animation"',
    );
  }

  // RN02 — a naming function the sentence does not describe is named in both places.
  {
    const cleanFaults = pre.length > 0 ? pre : fpsNamingFaults(places, frameSetSpelling);
    const faults = pre.length > 0 ? [] : fpsNamingFaults(places, planted);
    say(
      'RN02_A_NAMING_FUNCTION_THE_SENTENCE_DOES_NOT_DESCRIBE_IS_RED',
      cleanFaults.length === 0 && faults.length >= places.length,
      cleanFaults.length > 0 ? `the sentence is already red: ${cleanFaults[0]}` : faults.length < places.length ? `a planted \`<anim>_<fps>fps\` naming was named in ${faults.length} place(s), required both` : `a planted \`<anim>_<fps>fps\` naming: ${faults.length} fault(s), the first ${faults[0]}`,
      'issue #1414: a doc check nobody has seen fail is not a check',
    );
  }

  // RN03 — item 5: §8.2 names geometry.json's keys as written, read off two written files.
  const readGeometry = (root: string): Record<string, unknown> | null => {
    const path = join(probe.work, root, 'turn', GEOMETRY_FILE);
    return existsSync(path) ? (JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>) : null;
  };
  const plainFile = pre.length > 0 ? null : readGeometry('r_default');
  const fullFile = pre.length > 0 ? null : readGeometry('r_full');
  const stated = geometryKeysStated(guide);
  {
    const probes = [...pre];
    if (pre.length === 0) {
      if (plainFile === null || fullFile === null) probes.push('a render --geometry wrote no geometry.json for "turn"');
      else probes.push(...geometryKeysFaults(stated, plainFile, fullFile));
    }
    const ok = probes.length === 0;
    say(
      'RN03_THE_GUIDE_NAMES_GEOMETRY_JSONS_KEYS_AS_WRITTEN',
      ok,
      probeDetail(ok, probes, `§8.2's keys sentence and its two brace lists against two written files: top level [${typeof stated === 'string' ? '?' : stated.top.map((k) => `${k.key}${k.optional ? '?' : ''}`).join(', ')}] in order — the optional keys absent from a plain --geometry render and present under --skin and --environment — and a frame's, setup's, a bone's and an attachment's keys as the file writes them`),
      'issue #1414 item 5: a reader looked for a frame\'s pieces under `slots`, the rig spec\'s word, and the file writes them under `attachments`; the sentence that names the keys is read against a file, so the two cannot drift',
    );
  }

  // RN04 — a sentence that names the frame's pieces `slots`, and a file written with a key the sentence lacks, each go red.
  {
    const cleanFaults = pre.length > 0 ? pre : plainFile === null || fullFile === null ? ['no file'] : geometryKeysFaults(stated, plainFile, fullFile);
    const wrongWord = pre.length > 0 || plainFile === null || fullFile === null ? [] : geometryKeysFaults(geometryKeysStated(guide.replace('Each frame: `index`, `time`, `bones`, `attachments`', 'Each frame: `index`, `time`, `bones`, `slots`')), plainFile, fullFile);
    const extraKey =
      pre.length > 0 || plainFile === null || fullFile === null
        ? []
        : geometryKeysFaults(stated, { ...plainFile, frames: (plainFile.frames as Array<Record<string, unknown>>).map((f) => ({ ...f, pieces: [] })) }, fullFile);
    say(
      'RN04_A_STALE_KEY_SENTENCE_OR_AN_UNNAMED_KEY_IS_RED',
      cleanFaults.length === 0 && wrongWord.length > 0 && extraKey.length > 0,
      cleanFaults.length > 0
        ? `the unplanted reading is already red: ${cleanFaults[0]}`
        : wrongWord.length === 0
          ? 'the sentence planted with `slots` for a frame\'s `attachments` read clean'
          : extraKey.length === 0
            ? 'a file planted with a frame key `pieces` the sentence does not name read clean'
            : `\`slots\` planted for \`attachments\`: ${wrongWord[0]}; a frame key \`pieces\` planted in the file: ${extraKey[0]}`,
      'issue #1414: the polisher\'s own wrong word is the plant — the check has to name it',
    );
  }

  // RN05 — issues #1468/#1648: AUTHORING.md with the sentence taken out of either place is red, by that place's name.
  {
    const cleanFaults = pre.length > 0 ? pre : fpsNamingFaults(readmeRender.places, frameSetSpelling);
    const fragment = fpsNamingFragments(frameSetSpelling)[0];
    const misses: string[] = [];
    for (const [label, text] of readmeRender.places) {
      const without = text.replace(/\s+/g, ' ').split(fragment).join('');
      const named = fpsNamingFaults([[label, without]], frameSetSpelling);
      if (!named.some((f) => f.startsWith(label))) misses.push(`${label} with ${fragment} removed read clean`);
    }
    const cut = readmeRenderPlaces(guide.replace('**`render`** samples every animation', '**`render`** draws every animation'));
    if (cut.faults.length === 0) misses.push('an AUTHORING.md whose render paragraph lost its lead was still read as a place');
    say(
      'RN05_AUTHORING_WITHOUT_THE_FPS_DIRECTORY_SENTENCE_IS_RED',
      cleanFaults.length === 0 && misses.length === 0 && readmeRender.places.length === 2,
      cleanFaults.length > 0
        ? `the unplanted AUTHORING.md is already red: ${cleanFaults[0]}`
        : misses.length > 0
          ? misses[0]
          : `${fragment} removed from each of ${readmeRender.places.map(([label]) => label).join(' and ')} is named by that place, and a paragraph whose lead is gone is a fault rather than an empty place`,
      'issue #1468: a doc check nobody has seen fail is not a check — the sentence gone is the plausible regression, and a place that silently stopped being found would pass on nothing',
    );
  }

  // RN06 — issue #1505: the `--out` row with the 24-fps directory spelled another way is red, by the row's name.
  {
    const cleanFaults = pre.length > 0 ? pre : fpsNamingFaults([['render --help --out row', outRow.row ?? '']], frameSetSpelling);
    const at = frameSetSpelling('<anim>', 24);
    const alteredRow = (outRow.row ?? '').split(at).join(`<anim>_24fps`);
    const named = pre.length > 0 ? [] : fpsNamingFaults([['render --help --out row', alteredRow]], frameSetSpelling);
    const fired = named.filter((f) => f.startsWith('render --help --out row'));
    say(
      'RN06_AN_OUT_ROW_THAT_MISNAMES_THE_SET_DIRECTORY_IS_RED',
      cleanFaults.length === 0 && alteredRow !== outRow.row && fired.length > 0,
      cleanFaults.length > 0
        ? `the unplanted --out row is already red: ${cleanFaults[0]}`
        : alteredRow === outRow.row
          ? `the --out row carries no ${JSON.stringify(at)} for the plant to alter`
          : fired.length === 0
            ? `the --out row with ${JSON.stringify(at)} spelled \`<anim>_24fps\` read clean`
            : `the --out row with ${JSON.stringify(at)} spelled \`<anim>_24fps\`: ${fired[0]}`,
      'issue #1505: an examinee read `--out` and not `--fps`, so the row it read is held on its own — and a hold nobody has seen fail is not a hold',
    );
  }

  // RN07 — issue #1505: the path each per-set line ends in is the directory on disk and frames.json's sets[].dir, at 24 fps and at the default.
  {
    const probes = [...pre];
    let plantedFaults: string[] = [];
    if (pre.length === 0) {
      for (const [root, run] of [['r_24', at24], ['r_default', atDefault]] as const) {
        const rootDir = join(probe.work, root);
        const sheet = JSON.parse(readFileSync(join(rootDir, FRAMES_SIDECAR), 'utf8')) as FramesSidecar;
        probes.push(...setLineFaults(`render --out ${root}`, run?.stdout ?? '', rootDir, sheet));
        if (root === 'r_24') plantedFaults = setLineFaults(`render --out ${root} (planted)`, (run?.stdout ?? '').split('@24fps').join(''), rootDir, sheet);
      }
      if (plantedFaults.length === 0) probes.push('the 24-fps render\'s stdout with "@24fps" cut from every line read clean');
    }
    const ok = probes.length === 0;
    say(
      'RN07_EACH_SET_LINE_ENDS_IN_THE_DIRECTORY_IT_WROTE',
      ok,
      probeDetail(ok, probes, `every per-set line of a render at 24 fps and at the default ends in a directory on disk that ${FRAMES_SIDECAR} names under sets[].dir, every set has its line, and the 24-fps lines with "@24fps" cut are red: ${plantedFaults[0] ?? ''}`),
      'issue #1505: an examinee kept reading `dance/` after `--fps 24` wrote `dance@24fps/`; the path a line prints is what a reader copies, so it is held to the disk and the sidecar',
    );
  }

  // RN08 — issue #1524: a rig with no animation, rendered at the default and at 24 fps, writes the one set the --out row names.
  {
    const probes = [...pre];
    const said: string[] = [];
    if (pre.length === 0) {
      const dirs = writeProbeRig();
      const build = runCli(['build', '--rig', dirs.rigPath, '--motion', staticMotionIn(dirs.dir), '--images', dirs.dir, '--out', dirs.outDir]);
      if (build.status !== 0) probes.push(`the static probe did not build (exit ${String(build.status)}): ${(build.stdout + build.stderr).trim().slice(-300)}`);
      else {
        const row = outRow.row ?? '';
        for (const [root, fps] of [['s_default', PROTOCOL_FPS], ['s_24', 24]] as const) {
          const rootDir = join(dirs.dir, root);
          const run = runCli(['render', '--candidate', dirs.outDir, '--max', '32', ...(fps === PROTOCOL_FPS ? [] : ['--fps', String(fps)]), '--out', rootDir]);
          if (run.status !== 0) {
            probes.push(`render of the static probe at ${fps} fps exited ${String(run.status)}: ${run.stderr.trim().slice(0, 300)}`);
            continue;
          }
          const label = `static probe at ${fps} fps`;
          probes.push(...setupSetFaults(label, row, rootDir, fps));
          if (fps !== PROTOCOL_FPS) {
            // The plant: the row's 24-fps setup directory spelled another way.
            const at = frameSetDir(SETUP_POSE_DIR, fps);
            const altered = row.split(at).join(`${SETUP_POSE_DIR}_${fps}fps`);
            const plantLabel = `${label} (planted)`;
            const raised = raisedBy(setupSetFaults(plantLabel, altered, rootDir, fps), { at: plantLabel, was: setupSetFaults(plantLabel, row, rootDir, fps) });
            if (altered === row) probes.push(`the --out row carries no ${JSON.stringify(at)} for the plant to alter`);
            else if (raised.length === 0) probes.push(`the --out row with ${JSON.stringify(at)} spelled \`${SETUP_POSE_DIR}_${fps}fps\` read clean`);
            else said.push(raised[0]);
          }
        }
      }
    }
    const ok = probes.length === 0;
    say(
      'RN08_A_RIG_WITH_NO_ANIMATION_WRITES_THE_SET_THE_OUT_ROW_NAMES',
      ok,
      probeDetail(ok, probes, `a rig with no animation rendered at the default and at 24 fps writes one directory each, ${frameSetDir(SETUP_POSE_DIR, PROTOCOL_FPS)}/ and ${frameSetDir(SETUP_POSE_DIR, 24)}/, which ${FRAMES_SIDECAR} lists alone under sets[].dir with animation null and the --out row names; the row with the 24-fps directory misspelled is named: ${said.join('; ')}`),
      'issue #1524: `sampleAll` writes one setup-pose set for a rig with no animation, and the --out row said only "each animation" — so the folder it wrote was one the help never named',
    );
  }

  // RN09 — issue #1744: an animation named with a ':' renders, at the default and at 24 fps and under --extremes-only,
  // into the mapped folder, and frames.json names it; a naming function that leaves the name raw is red.
  const named = ['a:turn', 'idle'];
  const namedProbe = buildNamedProbe(named);
  const namedRender = (out: string, extra: string[]): ReturnType<typeof runCli> | null =>
    namedProbe.built.length > 0 ? null : runCli(['render', '--candidate', namedProbe.outDir, '--max', '32', ...extra, '--out', join(namedProbe.work, out)]);
  {
    const probes = [...namedProbe.built];
    let rawSaid: string[] = [];
    if (probes.length === 0) {
      for (const [root, fps, extra] of [['n_default', PROTOCOL_FPS, []], ['n_24', 24, ['--fps', '24']], ['n_extremes', PROTOCOL_FPS, ['--extremes-only']]] as const) {
        const run = namedRender(root, [...extra]);
        if (run === null || run.status !== 0) {
          probes.push(`render ${extra.join(' ')} exited ${String(run?.status)}: ${(run?.stderr ?? '').trim().slice(0, 300)}`);
          continue;
        }
        const rootDir = join(namedProbe.work, root);
        const extremesOnly = root === 'n_extremes';
        probes.push(...namedSetFaults(`render --out ${root}`, rootDir, named, (a) => frameSetDir(a, fps), extremesOnly));
        if (!extremesOnly) probes.push(...setLineFaults(`render --out ${root}`, run.stdout, rootDir, JSON.parse(readFileSync(join(rootDir, FRAMES_SIDECAR), 'utf8')) as FramesSidecar));
        if (root === 'n_24') rawSaid = namedSetFaults(`render --out ${root} (raw-name plant)`, rootDir, named, (a) => frameSetSpelling(a, fps), false);
      }
      if (frameSetDir('a:turn', PROTOCOL_FPS) !== 'a~003aturn') probes.push(`frameSetDir("a:turn", ${PROTOCOL_FPS}) is ${JSON.stringify(frameSetDir('a:turn', PROTOCOL_FPS))}, the mapping says "a~003aturn"`);
      if (rawSaid.length === 0) probes.push('the 24-fps root read against the raw animation names read clean');
    }
    const ok = probes.length === 0;
    say(
      'RN09_A_NAME_A_FOLDER_CANNOT_HOLD_RENDERS_INTO_ITS_MAPPED_FOLDER',
      ok,
      probeDetail(
        ok,
        probes,
        `animations ${named.map((n) => JSON.stringify(n)).join(' and ')} render at ${PROTOCOL_FPS} and 24 fps into [${named.map((n) => frameSetDir(n, 24)).join(', ')}] at 24, which ${FRAMES_SIDECAR} names under sets[].dir and each set line ends in, ` +
          `and --extremes-only writes extremes.json into the same folders; read against the raw names the root is red: ${rawSaid[0] ?? ''}`,
      ),
      'issue #1744: `a:turn` was written as a folder `a:turn`, which Windows refuses — the name is mapped, never the render refused, and a reader follows sets[].dir',
    );
  }

  // RN10 — issue #1744: two animations whose names differ only in case are refused by name, with nothing written, for
  // frame sets and for --extremes-only alike; one of them alone renders. A refusal check that reads a written root clean is red.
  {
    const pair = ['Idle', 'idle'];
    const pairProbe = buildNamedProbe(pair);
    const probes = [...pairProbe.built];
    let plantSaid: string[] = [];
    if (probes.length === 0) {
      const says = ['"Idle"', '"idle"', 'case-insensitive'];
      for (const [root, extra] of [['c_default', []], ['c_24', ['--fps', '24']], ['c_extremes', ['--extremes-only']]] as const) {
        const rootDir = join(pairProbe.work, root);
        const run = runCli(['render', '--candidate', pairProbe.outDir, '--max', '32', ...extra, '--out', rootDir]);
        probes.push(...refusedRenderFaults(`render ${extra.join(' ') || '(default)'} of [Idle, idle]`, run, rootDir, root === 'c_24' ? [...says, '"idle@24fps"'] : says));
      }
      const oneRoot = join(pairProbe.work, 'c_one');
      const one = runCli(['render', '--candidate', pairProbe.outDir, '--max', '32', '--animation', 'Idle', '--out', oneRoot]);
      if (one.status !== 0) probes.push(`render --animation Idle exited ${String(one.status)}: ${one.stderr.trim().slice(0, 300)}`);
      else probes.push(...namedSetFaults('render --animation Idle', oneRoot, ['Idle'], (a) => frameSetDir(a, PROTOCOL_FPS), false));
      plantSaid = refusedRenderFaults('the plant: a root that rendered', one, oneRoot, says);
      if (plantSaid.length === 0) probes.push('a render that exited 0 and wrote its root read as refused');
      try {
        frameSetDirs(pair, PROTOCOL_FPS);
        probes.push('frameSetDirs(["Idle", "idle"]) returned rather than refusing');
      } catch (err) {
        if (!(err instanceof FrameSetDirError)) throw err;
      }
    }
    const ok = probes.length === 0;
    say(
      'RN10_A_CASE_ONLY_PAIR_IS_REFUSED_BY_NAME_BEFORE_ANYTHING_IS_WRITTEN',
      ok,
      probeDetail(ok, probes, `animations "Idle" and "idle" are refused at ${PROTOCOL_FPS} fps, at 24 and under --extremes-only, naming both and the folder they share, with no root written; --animation Idle alone renders into Idle/; a root that rendered is red against the refusal: ${plantSaid[0] ?? ''}`),
      'issue #1744: on a case-insensitive filesystem the two shared one folder and the second set cleared the first — the mapping does not case-fold, so the pair is refused rather than renamed apart, as parts refuses it',
    );
  }

  // RN11 — issue #1744: the mapping is parts' table, a safe name maps to itself, every folder the tracked render-hash
  // base names is unchanged, and three planted mappings — none, case-folding, a final dot kept — are each red.
  {
    const probes = segmentFaults(pathSegment);
    const baseDirs = renderHashBaseSetDirs();
    if (typeof baseDirs === 'string') probes.push(baseDirs);
    else for (const dir of baseDirs) if (pathSegment(dir) !== dir) probes.push(`render-hash base folder ${JSON.stringify(dir)} maps to ${JSON.stringify(pathSegment(dir))}`);
    const plants: ReadonlyArray<readonly [string, (name: string, suffix: string) => string]> = [
      ['no mapping', (name, suffix) => name + suffix],
      ['case-folding', (name, suffix) => pathSegment(name.toLowerCase(), suffix)],
      ['a final dot kept', (name, suffix) => (name.endsWith('.') ? pathSegment(name.slice(0, -1)) + '.' + suffix : pathSegment(name, suffix))],
    ];
    const plantSaid: string[] = [];
    for (const [label, map] of plants) {
      const said = segmentFaults(map);
      if (said.length === 0) probes.push(`the ${label} plant read clean`);
      else plantSaid.push(`${label}: ${said[0]}`);
    }
    const ok = probes.length === 0;
    say(
      'RN11_THE_MAPPING_IS_PARTS_AND_A_SAFE_NAME_IS_UNCHANGED',
      ok,
      probeDetail(
        ok,
        probes,
        `${SEGMENT_TABLE.length} rows and both refusals (an empty name, ${SEGMENT_MAX + 1} characters) as the table says; ${typeof baseDirs === 'string' ? 0 : baseDirs.length} render-hash base folders map to themselves; ` +
          `the plants are each red — ${plantSaid.join('; ')}`,
      ),
      'issue #1744: the mapping is the one @rig-c/parts ships, so the two never spell one name two ways — and a name that is already safe keeps its folder byte for byte, so no existing render moves',
    );
  }

  return bad;
}

export { runRenderNamingSuite };
