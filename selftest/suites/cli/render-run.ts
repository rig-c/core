import { ROOT } from '../../support/root.ts';
import { mkdtempSync, existsSync, readFileSync, writeFileSync, mkdirSync, rmSync, cpSync, readdirSync, symlinkSync, statSync } from 'node:fs';
import { join, isAbsolute, relative, sep } from 'node:path';
import { harnessTemp } from '../../support/harness-temp.ts';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { RUN_STAMP_FILE, RENDER_RUN_FILE, filesWrittenUnder, isRenderRunRecord, RENDER_RUN_TEMP_FILE, LINK_RULE } from '../../../src/cli/run_stamp.ts';
import { absentTree, runEntryIn } from '../../support/entry-probes.ts';
import { filesUnder as renderHashedFiles } from '../../../tools/render_hashes.ts';

/**
 * `render`'s receipt (issue #1770): `render-run.json`, `rigc-run/2`, through both real entries. Its promise is that the
 * recorded `argv`, run from the output directory with the same package version, renders the same bytes — so the
 * control does exactly that, and reads the result through `render_hashes`' own file list, which must leave the
 * receipt out.
 */
function renderRunControls(say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  const work = mkdtempSync(join(harnessTemp(), 'rigc-render-run-'));
  const fixture = join(work, 'fixture');
  cpSync(join(ROOT, 'gallery', 'nod'), fixture, { recursive: true });
  const digest = (file: string): string => createHash('sha256').update(readFileSync(file)).digest('hex');
  interface RenderStamp {
    spec: string; package: { name: string; version: string }; command: string; argv: string[];
    started_at: string; finished_at: string;
    inputs: Array<{ role: string; path: string; sha256: string }>;
    outputs: Array<{ path: string; sha256: string }>;
  }
  const KEYS = 'spec,package,command,argv,started_at,finished_at,inputs,outputs';
  const epoch = '1762560000';
  const fixedIso = '2025-11-08T00:00:00.000Z';
  const nextIso = '2025-11-08T00:00:01.000Z';
  const unsetEnv = { ...process.env };
  delete unsetEnv.SOURCE_DATE_EPOCH;
  const version = (JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { version: string }).version;
  const buildIn = (entry: string, out: string, env = unsetEnv) => spawnSync(process.execPath, [entry, 'build', '--rig', join(fixture, 'rig.json'), '--motion', join(fixture, 'motion.json'), '--out', out], { cwd: ROOT, encoding: 'utf8', env });
  const built = buildIn('cli.ts', join(work, 'build'));
  if (built.status !== 0) {
    say('RR01_RENDER_WRITES_ONE_RIGC_RUN_2_RECORD', false, `the fixture build exited ${String(built.status)}: ${built.stderr.slice(-300)}`, 'nothing to render');
    rmSync(work, { recursive: true, force: true });
    return;
  }
  const read = (out: string): RenderStamp | null => existsSync(join(out, RENDER_RUN_FILE)) ? JSON.parse(readFileSync(join(out, RENDER_RUN_FILE), 'utf8')) as RenderStamp : null;
  const audit = (stamp: RenderStamp | null, out: string): string[] => {
    if (stamp === null) return ['record missing on green'];
    const faults: string[] = [];
    if (stamp.spec !== 'rigc-run/2' || stamp.package.name !== '@rig-c/core' || stamp.package.version !== version || stamp.command !== 'render') faults.push('identity');
    if (Object.keys(stamp).join(',') !== KEYS) faults.push('key order');
    if (!Array.isArray(stamp.argv) || stamp.argv.some((token) => typeof token !== 'string' || isAbsolute(token))) faults.push('argv');
    for (const row of [...(stamp.inputs ?? []), ...(stamp.outputs ?? [])]) {
      if (isAbsolute(row.path) || row.path.includes('\\') || !existsSync(join(out, row.path)) || digest(join(out, row.path)) !== row.sha256) faults.push(`path/hash ${row.path}`);
    }
    const files = filesWrittenUnder(out).map((file) => relative(out, file).split(sep).join('/')).filter((file) => !isRenderRunRecord(file)).sort();
    if (JSON.stringify((stamp.outputs ?? []).map((row) => row.path)) !== JSON.stringify(files)) faults.push('output inventory');
    return faults;
  };
  const renderIn = (root: string, entry: string, args: string[], cwd: string, sourceDateEpoch?: string): ReturnType<typeof runEntryIn> => {
    const env = sourceDateEpoch === undefined ? unsetEnv : { ...unsetEnv, SOURCE_DATE_EPOCH: sourceDateEpoch };
    const { status, stdout, stderr } = spawnSync(process.execPath, [join(root, entry), 'render', ...args], { cwd, encoding: 'utf8', env, maxBuffer: 64 * 1024 * 1024 });
    return { status, stdout, stderr };
  };
  const contents = (dir: string): string => JSON.stringify(renderHashedFiles(dir).map((file) => [file, digest(join(dir, file))]));
  const text = (dir: string): string => readFileSync(join(dir, RENDER_RUN_FILE), 'utf8');
  const timeless = (receipt: string): string => receipt.replace(/^  "(started_at|finished_at)": "[^"]*",$/gm, '  "$1": "T",');
  const at = (stamp: RenderStamp | null, iso: string): boolean => stamp?.started_at === iso && stamp.finished_at === iso;
  const validTimes = (stamp: RenderStamp | null): boolean => stamp !== null && [stamp.started_at, stamp.finished_at].every(
    (value) => typeof value === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value) &&
      Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value,
  );
  const badEpoch = '01';
  const refusedEpoch = (result: ReturnType<typeof runEntryIn>, out: string, diagnostic: string): boolean =>
    result.status === 1 && diagnostic.includes('CE_RUN_STAMP_EPOCH') && result.stderr === diagnostic && !existsSync(out);
  for (const entry of ['cli.ts', 'cli_core.ts']) {
    // The candidate relative to the working directory, the output absolute: both must come back relative to the output.
    const out = join(work, `${entry}-a`);
    const args = ['--candidate', 'build', '--max', '64', '--geometry', '--out', out];
    const first = renderIn(ROOT, entry, args, work, epoch);
    const stamp = read(out);
    const faults = audit(stamp, out);
    const argvSaid = JSON.stringify(stamp?.argv ?? null);
    const argvExpected = JSON.stringify(['--candidate', '../build', '--max', '64', '--geometry', '--out', '.']);
    say('RR01_RENDER_WRITES_ONE_RIGC_RUN_2_RECORD', first.status === 0 && faults.length === 0 && argvSaid === argvExpected,
      `${entry}: exit=${String(first.status)}, faults=${faults.join(',') || 'none'}, argv=${argvSaid}, inputs=${stamp?.inputs.map((row) => row.role).join(',') ?? '-'}, ${stamp?.outputs.length ?? 0} outputs`,
      'the receipt names the tokens the render received, every path relative to the output directory, and every byte it wrote');
    if (stamp === null) continue;
    // A planted reader fault for each claim RR01 makes, so the audit is seen refusing them.
    const noArgv: Record<string, unknown> = { ...stamp };
    delete noArgv.argv;
    const absoluteArgv = { ...stamp, argv: [...stamp.argv.slice(0, 1), join(work, 'build'), ...stamp.argv.slice(2)] };
    const wrongHash = structuredClone(stamp); wrongHash.outputs[0].sha256 = '0'.repeat(64);
    say('RR02_THE_RECORD_READER_REJECTS_PLANTED_FAILURES',
      audit(noArgv as unknown as RenderStamp, out).includes('key order') && audit(absoluteArgv, out).includes('argv') && audit(wrongHash, out).some((f) => f.startsWith('path/hash')) && audit(null, out).includes('record missing on green'),
      `${entry}: argv removed, an absolute token, a wrong hash and no record`, 'a reader must be observed refusing every claimed failure');
    // The promise itself: the recorded argv, run from the output directory of a copy, renders the same bytes.
    const copy = join(work, `${entry}-b`);
    mkdirSync(copy);
    cpSync(join(out, RENDER_RUN_FILE), join(copy, RENDER_RUN_FILE));
    const again = renderIn(ROOT, entry, stamp.argv, copy, epoch);
    const second = read(copy);
    const sameBytes = renderHashedFiles(out).length > 0 && contents(out) === contents(copy);
    const fixedText = text(out);
    const sameRecord = second !== null && fixedText === text(copy);
    say('RR03_THE_RECORDED_ARGV_RUN_FROM_THE_OUTPUT_DIRECTORY_RENDERS_THE_SAME_BYTES', again.status === 0 && sameBytes && sameRecord,
      `${entry}: exit=${String(again.status)}, ${renderHashedFiles(out).length} compared file(s) identical=${sameBytes}, records byte-identical=${sameRecord}`,
      'what the record promises: the same package version, run from the output directory with those tokens, writes every compared artefact again byte for byte');
    const changed = renderIn(ROOT, entry, args, work, '1762560001');
    const changedStamp = read(out);
    const otherBytesSame = changedStamp !== null && timeless(text(out)) === timeless(fixedText);
    say('RR14_SOURCE_DATE_EPOCH_FIXES_ONLY_THE_TWO_TIMES',
      first.status === 0 && again.status === 0 && sameRecord && at(stamp, fixedIso) && changed.status === 0 && at(changedStamp, nextIso) && otherBytesSame,
      `${entry}: exits=${first.status}/${again.status}/${changed.status}, same epoch byte-identical=${sameRecord}, changed epoch times=${changedStamp?.started_at}/${changedStamp?.finished_at}, other bytes identical=${otherBytesSame}`,
      'two renders at the same epoch reproduce the whole receipt, and one second later changes only the two times');
    const wall = renderIn(ROOT, entry, args, work);
    const wallStamp = read(out);
    const wallShape = wallStamp !== null && timeless(text(out)) === timeless(fixedText);
    const badStart = { ...stamp, started_at: fixedIso.replace('.000', '') };
    const badFinish = { ...stamp, finished_at: fixedIso.replace('Z', '+00:00') };
    say('RR15_FIXED_AND_UNSET_TIMES_KEEP_THE_CONSUMER_ISO_FORMAT',
      wall.status === 0 && audit(wallStamp, out).length === 0 && wallShape && validTimes(wallStamp) && validTimes(stamp) &&
        !validTimes(badStart) && !validTimes(badFinish),
      `${entry}: unset exit=${wall.status}, fixed ISO=${validTimes(stamp)}, unset ISO=${validTimes(wallStamp)}, other bytes identical=${wallShape}, malformed start/finish rejected=${!validTimes(badStart) && !validTimes(badFinish)}`,
      'Create reads canonical UTC millisecond timestamps in both fields, with or without a fixed epoch');
    const badOut = join(work, `bad-epoch-${entry}`);
    const badArgs = ['--candidate', 'build', '--max', '32', '--out', badOut];
    const badBuild = buildIn(entry, badOut, { ...unsetEnv, SOURCE_DATE_EPOCH: badEpoch });
    const badRender = renderIn(ROOT, entry, badArgs, work, badEpoch);
    const kept = text(out);
    const refusedOver = renderIn(ROOT, entry, args, work, badEpoch);
    say('RR16_BAD_EPOCH_REFUSES_LIKE_BUILD_BEFORE_THE_FIRST_WRITE',
      badBuild.status === 1 && refusedEpoch(badRender, badOut, badBuild.stderr) &&
        refusedOver.status === 1 && refusedOver.stderr === badBuild.stderr && text(out) === kept,
      `${entry}: build/render exits=${badBuild.status}/${badRender.status}, same diagnostic=${badRender.stderr === badBuild.stderr}, fresh output absent=${!existsSync(badOut)}, existing record kept=${text(out) === kept}`,
      'a malformed epoch has the same named refusal as build and stops before the render creates or removes output');
    // The receipt is outside the compared set: render_hashes' file list leaves it out while it is on disk.
    const listed = renderHashedFiles(out);
    say('RR04_THE_RECORD_IS_OUTSIDE_THE_RENDER_HASHES_SET', existsSync(join(out, RENDER_RUN_FILE)) && !listed.includes(RENDER_RUN_FILE) && listed.includes('frames.json'),
      `${entry}: ${listed.length} file(s) listed, ${RENDER_RUN_FILE} on disk=${existsSync(join(out, RENDER_RUN_FILE))} and listed=${listed.includes(RENDER_RUN_FILE)}, frames.json listed=${listed.includes('frames.json')}`,
      'the record holds wall-clock times, so a byte comparison that read it would fail two identical renders');
    // A usage error stops before the first write and keeps the earlier record; another mode writes its own.
    const before = readFileSync(join(out, RENDER_RUN_FILE), 'utf8');
    const usage = renderIn(ROOT, entry, ['--candidate', 'build', '--animation', 'no-such-animation', '--out', out], work);
    say('RR05_A_USAGE_ERROR_KEEPS_THE_EARLIER_RECORD', usage.status === 2 && readFileSync(join(out, RENDER_RUN_FILE), 'utf8') === before,
      `${entry}: exit=${String(usage.status)}, earlier record kept byte for byte=${readFileSync(join(out, RENDER_RUN_FILE), 'utf8') === before}`,
      'a refused render writes nothing, so the directory still describes the render that wrote it');
    const only = join(work, `${entry}-extremes-only`);
    const extremes = renderIn(ROOT, entry, ['--candidate', 'build', '--max', '64', '--extremes-only', '--out', only], work, epoch);
    const onlyStamp = read(only);
    const onlyFaults = audit(onlyStamp, only);
    say('RR06_EVERY_MODE_WRITES_ONE_RECORD_OF_ITS_OWN_OUTPUTS', extremes.status === 0 && onlyFaults.length === 0 && at(onlyStamp, fixedIso) && (onlyStamp?.outputs.every((row) => /\/extremes\.(json|png)$/.test(row.path)) ?? false),
      `${entry} --extremes-only: exit=${String(extremes.status)}, faults=${onlyFaults.join(',') || 'none'}, ${onlyStamp?.outputs.length ?? 0} output(s)`,
      'an observation-only render writes no frames.json and is still one invocation with one receipt');
  }

  // Review finding (a): an animation whose frame-set directory spells the record's name or its temporary one, in any
  // case, is refused before anything is written — the rename after the frames would otherwise fail on the directory.
  // The near miss beside them renders, so the refusal is the reserved names and nothing wider.
  for (const [name, refused] of [['render-run.json', true], ['Render-Run.JSON.tmp', true], ['render-run.jsonx', false]] as const) {
    const motionPath = join(fixture, 'motion.json');
    const motion = JSON.parse(readFileSync(motionPath, 'utf8')) as { animations: Record<string, unknown> };
    const animations: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(motion.animations)) animations[key === 'bow' ? name : key] = value;
    const renamedMotion = join(work, `motion-${name}.json`);
    writeFileSync(renamedMotion, JSON.stringify({ ...motion, animations }));
    const renamedBuild = join(work, `build-${name}`);
    const rebuilt = spawnSync(process.execPath, ['cli.ts', 'build', '--rig', join(fixture, 'rig.json'), '--motion', renamedMotion, '--out', renamedBuild], { cwd: ROOT, encoding: 'utf8', env: unsetEnv });
    for (const entry of ['cli.ts', 'cli_core.ts']) {
      const out = join(work, `named-${entry}-${name}`);
      const run = renderIn(ROOT, entry, ['--candidate', renamedBuild, '--max', '32', '--out', out], work);
      const named = run.stderr.includes(`animation ${JSON.stringify(name)} maps to the frame-set directory`) && run.stderr.includes(RENDER_RUN_FILE);
      const held = rebuilt.status === 0 && (refused ? run.status === 2 && named && !existsSync(out) : run.status === 0 && audit(read(out), out).length === 0);
      say('RR09_A_SET_DIRECTORY_ON_THE_RECORD_NAME_IS_REFUSED_BEFORE_ANY_WRITE', held,
        `${entry} animation ${JSON.stringify(name)}: build exit=${String(rebuilt.status)}, render exit=${String(run.status)}, ${refused ? `refusal names it=${named}, --out absent=${!existsSync(out)}` : `rendered with a sound record=${run.status === 0 && audit(read(out), out).length === 0}`}`,
        'a finished render must not fail over its receipt: the collision is caught where the set directories are named, before any frame is written');
    }
  }

  // Review finding (b): a --candidate naming a linked skeleton.json keeps the link's name, so the rerun reads the
  // atlas and model beside the link. The target sits alone, so a record that followed the link replays to exit 2.
  {
    const target = join(work, 'link-target');
    const linked = join(work, 'linked');
    mkdirSync(target);
    mkdirSync(linked);
    cpSync(join(work, 'build', 'skeleton.json'), join(target, 'skeleton.json'));
    for (const file of readdirSync(join(work, 'build'))) {
      if (file !== 'skeleton.json' && file !== RUN_STAMP_FILE && statSync(join(work, 'build', file)).isFile()) cpSync(join(work, 'build', file), join(linked, file));
    }
    symlinkSync(join('..', 'link-target', 'skeleton.json'), join(linked, 'skeleton.json'), 'file');
    for (const entry of ['cli.ts', 'cli_core.ts']) {
      const out = join(work, `linked-${entry}-a`);
      const first = renderIn(ROOT, entry, ['--candidate', join('linked', 'skeleton.json'), '--max', '64', '--out', out], work);
      const stamp = read(out);
      const copy = join(work, `linked-${entry}-b`);
      mkdirSync(copy);
      const again = stamp === null ? null : renderIn(ROOT, entry, stamp.argv, copy);
      const same = again !== null && renderHashedFiles(out).length > 0 && contents(out) === contents(copy);
      say('RR10_A_LINKED_SKELETON_FILE_REPLAYS_BESIDE_THE_LINK', first.status === 0 && stamp?.argv[1] === '../linked/skeleton.json' && again?.status === 0 && same,
        `${entry}: exit=${String(first.status)}, --candidate recorded as ${JSON.stringify(stamp?.argv[1] ?? null)}, replay exit=${String(again?.status ?? null)}, ${renderHashedFiles(out).length} compared file(s) identical=${same}`,
        'the link names the directory the atlas and model are read from; following it to its target would replay a render the record does not describe');
    }
  }

  // Planted in a source copy: the writer without argv must fail the key-order check, and a path with no relative
  // spelling (another volume) is written as given rather than refusing the render.
  const plantTree = absentTree(join(work, 'plant-tree'));
  rmSync(join(plantTree, 'node_modules'), { recursive: true });
  symlinkSync(join(ROOT, 'node_modules'), join(plantTree, 'node_modules'), 'dir');
  const modulePath = join(plantTree, 'src', 'cli', 'run_stamp.ts');
  const source = readFileSync(modulePath, 'utf8');
  const argvLine = '    argv: [...argv],\n';
  const noArgvApplied = source.split(argvLine).length === 2;
  writeFileSync(modulePath, source.replace(argvLine, ''));
  const mutantOut = join(work, 'mutant-no-argv');
  const mutant = renderIn(plantTree, 'cli_core.ts', ['--candidate', 'build', '--max', '64', '--out', mutantOut], work);
  const mutantFaults = audit(read(mutantOut), mutantOut);
  say('RR07_A_WRITER_WITHOUT_ARGV_FAILS_THE_KEY_ORDER_CHECK', noArgvApplied && mutant.status === 0 && mutantFaults.includes('key order'),
    `mutant applied=${noArgvApplied}, exit=${String(mutant.status)}, faults=${mutantFaults.join(',') || 'none'}`,
    'the mutant the field exists for: a record that lost argv is refused by name, not read as a pass');
  const relativeLine = '  const rel = relative(spelledDir(outRoot), spelledKeepingName(path));';
  const volumeApplied = source.split(relativeLine).length === 2;
  writeFileSync(modulePath, source.replace(relativeLine, "  const rel = path === 'build' ? resolve('planted-other-volume') : relative(spelledDir(outRoot), spelledKeepingName(path));"));
  const volumeOut = join(work, 'volume');
  const volume = renderIn(plantTree, 'cli_core.ts', ['--candidate', 'build', '--max', '64', '--out', volumeOut], work);
  const volumeArgv = read(volumeOut)?.argv ?? [];
  say('RR08_A_PATH_WITH_NO_RELATIVE_SPELLING_IS_WRITTEN_AS_GIVEN', volumeApplied && volume.status === 0 && volumeArgv[1] === 'build',
    `plant applied=${volumeApplied}, exit=${String(volume.status)}, argv=${JSON.stringify(volumeArgv)}`,
    'a receipt never refuses the render it records: with no path from the output directory, the token stays as the caller gave it');

  // A render killed between the record's write and its rename leaves the temporary file (issue #1772): the next render
  // into the same --out removes it and writes a sound record. The plant takes the removal out and sees the render fail.
  const leftoverRender = (root: string, entry: string, out: string): { status: number | null; faults: string[]; left: boolean } => {
    mkdirSync(out);
    writeFileSync(join(out, RENDER_RUN_TEMP_FILE), 'left by a killed render');
    const run = renderIn(root, entry, ['--candidate', 'build', '--max', '32', '--out', out], work);
    return { status: run.status, faults: audit(read(out), out), left: existsSync(join(out, RENDER_RUN_TEMP_FILE)) };
  };
  for (const entry of ['cli.ts', 'cli_core.ts']) {
    const r = leftoverRender(ROOT, entry, join(work, `leftover-${entry}`));
    say('RR11_A_LEFTOVER_TEMPORARY_RECORD_DOES_NOT_FAIL_THE_RENDER', r.status === 0 && r.faults.length === 0 && !r.left,
      `${entry}: exit=${String(r.status)}, faults=${r.faults.join(',') || 'none'}, temporary left=${r.left}`,
      'the record is written after every frame, so a leftover of an earlier killed render must not fail a finished render over its receipt');
  }
  const removalLine = '  rmSync(temporary, { force: true });\n  try {\n';
  const removalApplied = source.split(removalLine).length === 2;
  writeFileSync(modulePath, source.replace(removalLine, '  try {\n'));
  const unremoved = leftoverRender(plantTree, 'cli_core.ts', join(work, 'leftover-planted'));
  say('RR12_THE_LEFTOVER_REMOVAL_TAKEN_OUT_FAILS_RR11', removalApplied && unremoved.status !== 0 && unremoved.faults.includes('record missing on green'),
    `plant applied=${removalApplied}, exit=${String(unremoved.status)}, faults=${unremoved.faults.join(',') || 'none'}`,
    'the control must be seen failing on the fault it was written for, or a pass says nothing');
  writeFileSync(modulePath, source);

  // Restore the 3.9.1 render clock in the copy. The same render succeeds but
  // loses both fixed times and accepts malformed input.
  const commandPath = join(plantTree, 'src', 'cli', 'core_commands.ts');
  const commands = readFileSync(commandPath, 'utf8');
  const fixedClock = 'now: runStampClock(sourceDateEpoch, now)';
  const clockPlant = commands.split(fixedClock).length === 2;
  writeFileSync(commandPath, commands.replace(fixedClock, 'now'));
  const clockOut = join(work, 'clock-plant');
  const clockArgs = ['--candidate', 'build', '--max', '32', '--out', clockOut];
  const pinned = renderIn(ROOT, 'cli_core.ts', clockArgs, work, epoch);
  const pinnedText = pinned.status === 0 && read(clockOut) !== null ? text(clockOut) : null;
  const old = renderIn(plantTree, 'cli_core.ts', clockArgs, work, epoch);
  const oldStamp = read(clockOut);
  const oldOtherBytesMatch = pinnedText !== null && oldStamp !== null && timeless(text(clockOut)) === timeless(pinnedText);
  const clockBad = join(work, 'clock-plant-bad');
  const badBuild = buildIn('cli_core.ts', clockBad, { ...unsetEnv, SOURCE_DATE_EPOCH: badEpoch });
  const oldBad = renderIn(plantTree, 'cli_core.ts', ['--candidate', 'build', '--max', '32', '--out', clockBad], work, badEpoch);
  say('RR17_RESTORING_THE_OLD_CLOCK_BREAKS_EPOCH_PINNING_AND_REFUSAL',
    clockPlant && pinned.status === 0 && old.status === 0 && validTimes(oldStamp) && oldOtherBytesMatch && !at(oldStamp, fixedIso) &&
      badBuild.status === 1 && oldBad.status === 0 && read(clockBad) !== null && !refusedEpoch(oldBad, clockBad, badBuild.stderr),
    `plant applied=${clockPlant}, pinned/old exits=${pinned.status}/${old.status}, 3.9.1 clock path keeps other bytes=${oldOtherBytesMatch}, old malformed exit=${oldBad.status}`,
    'the old clock fails the fixed-time assertion and writes a record where the new refusal leaves no directory');

  // `--out` named through a link shallower than its target (issues #1770, #1775): the recorded argv replayed from a
  // sibling directory named through the same link renders the same bytes under this host's own link rule.
  {
    const outDeep = join(work, 'out-real', 'deep');
    mkdirSync(outDeep, { recursive: true });
    const outLink = join(work, 'out-link');
    symlinkSync(outDeep, outLink, 'dir');
    for (const entry of ['cli.ts', 'cli_core.ts']) {
      const out = join(outLink, `${entry}-a`);
      const first = renderIn(ROOT, entry, ['--candidate', 'build', '--max', '64', '--geometry', '--out', out], work, epoch);
      const stamp = read(out);
      const base = LINK_RULE === 'as-spelled' ? out : join(outDeep, `${entry}-a`);
      const faults = audit(stamp, base);
      const copy = join(outLink, `${entry}-b`);
      mkdirSync(copy);
      const again = stamp === null ? null : renderIn(ROOT, entry, stamp.argv, copy, epoch);
      const sameBytes = renderHashedFiles(out).length > 0 && contents(out) === contents(copy);
      const sameRecord = stamp !== null && read(copy) !== null && text(out) === text(copy);
      say('RR13_A_RECORD_THROUGH_A_LINKED_OUT_REPLAYS_UNDER_THE_HOST_RULE', first.status === 0 && faults.length === 0 && at(stamp, fixedIso) && again?.status === 0 && sameBytes && sameRecord,
        `${entry} (${LINK_RULE}): exit=${String(first.status)}, faults=${faults.join(',') || 'none'}, replay exit=${String(again?.status ?? null)}, identical=${sameBytes}, records equal=${sameRecord}`,
        'a render receipt written through a linked --out must replay from that --out under this platform\'s link rule');
      if (stamp === null) continue;
      const badCopy = join(outLink, `${entry}-bad-replay`);
      mkdirSync(badCopy);
      const badArgv = [...stamp.argv];
      badArgv[badArgv.indexOf('--candidate') + 1] = 'missing-candidate';
      const refused = renderIn(ROOT, entry, badArgv, badCopy, epoch);
      say('RR18_REPLAY_REJECTS_A_PLANTED_BAD_CANDIDATE_PATH',
        refused.status === 2 && refused.stderr.includes('missing-candidate') && read(badCopy) === null,
        `${entry} (${LINK_RULE}): planted replay exit=${refused.status}, receipt absent=${read(badCopy) === null}`,
        'the linked replay control must see a wrong candidate spelling fail before it writes a record');
    }
  }
  rmSync(work, { recursive: true, force: true });
}

export { renderRunControls };
