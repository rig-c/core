import { ROOT } from '../../support/root.ts';
import { mkdtempSync, existsSync, readFileSync, writeFileSync, rmSync, openSync, closeSync } from 'node:fs';
import { join, relative } from 'node:path';
import { harnessTemp } from '../../support/harness-temp.ts';
import { spawnSync } from 'node:child_process';
import { probeDetail } from '../../support/report.ts';
import { createHash } from 'node:crypto';
import { absentTree } from '../../support/entry-probes.ts';
import { COMMANDS } from '../../../src/cli/shared.ts';

/**
 * The non-blocking reader the CLI118–CLI120 controls run (issue #1493): a program written to the work directory and
 * run by this Bun, reading a JSON list of jobs. Each job runs `bun <argv>` with its stdout on the write end of a FIFO
 * that was opened `O_NONBLOCK` — the shape a harness that set `O_NONBLOCK` on its pipe hands a child, made without
 * `fcntl` (Bun has none): `mkfifo`, then `node:fs` opens both ends non-blocking — and reads 4 KB every 10 ms, so a
 * command that prints faster than that meets a full pipe. A `head` job instead reads a plain pipe until its first
 * chunk and closes it, as `| head -1` does. Each job's figures go to its `result` file.
 *
 * ⚠️ Each FIFO job is started through `perl`, which sets `O_NONBLOCK` on its stdout again and then `exec`s the
 * command. Measured: from Bun 1.4.3 a PARENT's `spawn` — `node:child_process` and `Bun.spawn` alike — hands the
 * child an inherited pipe put back into blocking mode, so under a 1.4.3 reader one raw 196,608-byte `writeSync`
 * came through whole from a 1.4.2 child and from a 1.4.3 child, where a 1.4.2 parent cut both to 8,192 bytes; with
 * the shim all four pairs are cut. That is what turned CLI119 red on CI (ubuntu, Bun 1.4.3). `perl` is on the
 * ubuntu runners and on macOS; without it every FIFO job reports the refusal by name, and CLI118 and CLI119 go red
 * rather than reading a blocking pipe as a pass.
 */
const NON_BLOCKING_READER = `
import { closeSync, constants, openSync, readFileSync, readSync, writeFileSync, writeSync } from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const shim = process.argv[1].replace(/reader\.mjs$/, 'nonblock.pl');
const perl = spawnSync('perl', ['-e', '1']);
const noPerl = perl.error !== undefined || perl.status !== 0 ? 'perl is not on PATH, so the non-blocking shim could not run and no non-blocking pipe was handed to the command' : null;
for (const job of JSON.parse(readFileSync(process.argv[2], 'utf8'))) {
  if (job.head) {
    const child = spawn(process.execPath, job.argv, { cwd: job.cwd, stdio: ['ignore', 'pipe', 'pipe'] });
    let first = 0;
    let stderr = '';
    child.stderr.on('data', (d) => { stderr += d; });
    child.stdout.on('data', (d) => { if (first === 0) { first = d.length; child.stdout.destroy(); } });
    const [code, signal] = await new Promise((done) => child.on('close', (c, s) => done([c, s])));
    writeFileSync(job.result, JSON.stringify({ code, signal, first, stderr }));
    continue;
  }
  if (noPerl !== null) {
    writeFileSync(job.result, JSON.stringify({ error: noPerl }));
    continue;
  }
  if (spawnSync('mkfifo', [job.fifo]).status !== 0) {
    writeFileSync(job.result, JSON.stringify({ error: 'mkfifo could not make a FIFO, so no non-blocking pipe was built' }));
    continue;
  }
  const r = openSync(job.fifo, constants.O_RDONLY | constants.O_NONBLOCK);
  const w = openSync(job.fifo, constants.O_WRONLY | constants.O_NONBLOCK);
  const out = openSync(job.out, 'w');
  const child = spawn('perl', [shim, process.execPath, ...job.argv], { cwd: job.cwd, stdio: ['ignore', w, 'ignore'] });
  closeSync(w);
  let exit = null;
  child.on('exit', (code, signal) => { exit = { code, signal }; });
  const buf = Buffer.alloc(4096);
  let eagain = 0;
  for (;;) {
    await sleep(10);
    let n = 0;
    try {
      n = readSync(r, buf, 0, buf.length, null);
    } catch (err) {
      if (err.code !== 'EAGAIN') throw err;
      eagain++;
      continue;
    }
    if (n > 0) writeSync(out, buf, 0, n);
    else if (exit !== null) break;
  }
  closeSync(r);
  closeSync(out);
  writeFileSync(job.result, JSON.stringify({ ...exit, eagain }));
}
`;

/**
 * CLI118–CLI121: every command's stdout through a non-blocking pipe and a closed one (issue #1493).
 *
 * On a stdout whose pipe is non-blocking, Bun's `console.log` met `EAGAIN` once the pipe was full and dropped the
 * rest with exit 0, on 1.2.0 and 1.4.2: `explain` on `gallery/look` kept 19,874 of 98,134 bytes through this
 * reader on 1.4.2 and 23,872–27,968 on 1.2.0 (macOS, measured), 80,776 of 98,260 on 1.4.2 (linux). Bun 1.4.3
 * delivers the same unrouted tree whole through the same reader on the same machine (measured), so the baseline
 * cut is a fact about a Bun and CLI121 states it per Bun. `runCli` now routes `console.log` through `writeWhole`
 * (`src/cli/write_whole.ts`), and these controls read every page the table documents, on both entries, through
 * the reader; CLI119 proves the reader sees a cut on every Bun with a writer that cannot survive a full pipe.
 */
function nonBlockingStdoutControls(say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  const work = mkdtempSync(join(harnessTemp(), 'rigc-nonblocking-'));
  const reader = join(work, 'reader.mjs');
  writeFileSync(reader, NON_BLOCKING_READER);
  // The shim: stdout set O_NONBLOCK again in the child, then the command — see NON_BLOCKING_READER for why.
  writeFileSync(join(work, 'nonblock.pl'), "use Fcntl;\nmy $fl = fcntl(STDOUT, F_GETFL, 0) or die \"F_GETFL: $!\";\nfcntl(STDOUT, F_SETFL, $fl | O_NONBLOCK) or die \"F_SETFL: $!\";\nexec @ARGV or die \"exec: $!\";\n");
  const sha = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex').slice(0, 12);
  const LARGE = 64 * 1024;
  const explainLook = ['explain', '--rig', join(ROOT, 'gallery', 'look', 'rig.json'), '--motion', join(ROOT, 'gallery', 'look', 'motion.json'), '--out', join(work, 'explain-out')];
  const large = [['guide', '§5', '--all'], explainLook];
  const invocations = [['--help'], ['--version'], ['help'], ...COMMANDS.map((doc) => [doc.name, '--help']), ...large];
  type Reading = { label: string; file: Buffer; fileStatus: number | null; piped: Buffer; result: { code?: number | null; signal?: string | null; eagain?: number; error?: string } };
  let jobSeq = 0;
  /** An argument as a label shows it: a path under the repository relative to it. */
  const shown = (arg: string): string => (arg.startsWith(ROOT) ? relative(ROOT, arg) : arg);
  /** Each invocation of `entry` in `root` written to a file, then through the non-blocking reader. */
  const read = (root: string, entry: string, list: readonly string[][]): Reading[] => {
    const jobs = list.map((args) => {
      const id = jobSeq++;
      return { label: `${entry} ${args.slice(0, 3).map(shown).join(' ')}`, args, argv: [join(root, entry), ...args], cwd: ROOT, fifo: join(work, `p${id}`), out: join(work, `nb${id}.out`), result: join(work, `nb${id}.json`), file: join(work, `f${id}.out`) };
    });
    const fileStatus = jobs.map((job) => {
      const fd = openSync(job.file, 'w');
      try {
        return spawnSync(process.execPath, job.argv, { cwd: job.cwd, stdio: ['ignore', fd, 'ignore'] }).status;
      } finally {
        closeSync(fd);
      }
    });
    const list_ = join(work, `jobs${jobSeq}.json`);
    writeFileSync(list_, JSON.stringify(jobs));
    const ran = spawnSync(process.execPath, [reader, list_], { cwd: work, encoding: 'utf8' });
    if (ran.status !== 0) throw new Error(`the non-blocking reader exited ${String(ran.status)}: ${ran.stderr.slice(0, 400)}`);
    return jobs.map((job, i) => ({
      label: job.label,
      file: readFileSync(job.file),
      fileStatus: fileStatus[i],
      piped: existsSync(job.out) ? readFileSync(job.out) : Buffer.alloc(0),
      result: JSON.parse(readFileSync(job.result, 'utf8')) as Reading['result'],
    }));
  };
  const apart = (r: Reading): string | null =>
    r.result.error !== undefined
      ? r.result.error
      : !r.piped.equals(r.file)
        ? `${r.piped.length} of ${r.file.length} byte(s) (${sha(r.piped)} vs ${sha(r.file)})`
        : r.result.code !== r.fileStatus
          ? `exit ${String(r.result.code)} through the pipe and ${String(r.fileStatus)} to a file`
          : null;

  // CLI118 — the live tree: every page, both entries, byte-identical to the file and the same exit.
  {
    const faults: string[] = [];
    const notes: string[] = [];
    for (const entry of ['cli.ts', 'cli_core.ts']) {
      const readings = read(ROOT, entry, invocations);
      for (const r of readings) {
        const why = apart(r);
        if (why !== null) faults.push(`${r.label}: ${why}`);
      }
      // Not vacuous: the large pages are larger than a pipe holds, and the reader met a full pipe on them.
      for (const r of readings.slice(-large.length)) {
        if (r.file.length <= LARGE) faults.push(`${r.label}: ${r.file.length} byte(s) to a file — not past ${LARGE}, so no pipe filled`);
        if ((r.result.eagain ?? 0) === 0 && r.result.error === undefined) faults.push(`${r.label}: the reader never found the pipe empty, so it never read at the writer's pace`);
      }
      notes.push(`${entry}: ${readings.length} page(s) whole, ${readings.slice(-large.length).map((r) => `${r.label.split(' ')[1]} ${r.file.length} B`).join(', ')}`);
    }
    say(
      'CLI118_EVERY_COMMAND_DELIVERS_ITS_WHOLE_STDOUT_THROUGH_A_NON_BLOCKING_PIPE_ON_BOTH_ENTRIES',
      faults.length === 0,
      probeDetail(faults.length === 0, faults, `${notes.join('; ')} — the usage, --version, help and the ${COMMANDS.length} command(s) of the table each --help, guide §5 --all and explain on gallery/look; through a FIFO opened O_NONBLOCK read 4 KB every 10 ms, the same bytes and exit as to a file`, (count) => `${count} page(s) cut or changed:`),
      'issue #1493: console.log on a non-blocking stdout stopped near 64 KiB with exit 0 on Bun 1.2.0 and 1.4.2 (1.4.3 delivers it whole, measured) — a truncated guide or explain reads as a whole one',
    );
  }

  // CLI119 — the reader must be able to see a cut, on every Bun and with no timing to win: a child writes
  // 196,608 bytes with ONE raw writeSync, and one write larger than the pipe is short at the kernel — 65,536 on
  // linux, 8,192 on macOS — because the reader cannot drain inside a syscall. The same bytes through writeWhole
  // are the positive half. A plant inside the tree is not timing-free, measured twice: one writeSync per line
  // fills a 64 KiB pipe only when the writer outruns the 4 KB / 10 ms drain, and explain computes between its
  // lines; one writeSync at exit came through whole on Bun 1.4.3, which flushes stdout blocking at exit.
  // CLI121 — the baseline this card was filed on: console.log unrouted. Cut on Bun 1.2.0 and 1.4.2; Bun 1.4.3's
  // console.log survives the same non-blocking pipe (measured under a 1.4.2 parent, child 1.4.3: whole), so there
  // the plant cannot be seen to cut and the control says so by name rather than passing.
  {
    const faults119: string[] = [];
    const burst = join(work, 'burst.ts');
    writeFileSync(
      burst,
      [
        "import { writeSync } from 'node:fs';",
        `import { writeWhole } from ${JSON.stringify(join(ROOT, 'src', 'cli', 'write_whole.ts'))};`,
        "const text = `${Array.from({ length: 4096 }, (_, i) => String(i).padStart(47, '0')).join('\\n')}\\n`;",
        "if (process.argv[2] === 'whole') writeWhole(1, text);",
        'else writeSync(1, text);',
        '',
      ].join('\n'),
    );
    const [raw, whole] = read(work, 'burst.ts', [['raw'], ['whole']]);
    const rawWhy = apart(raw);
    if (raw.file.length !== 196608) faults119.push(`the burst wrote ${raw.file.length} byte(s) to a file, not 196608`);
    if (rawWhy === null) faults119.push(`one raw writeSync of ${raw.file.length} byte(s) came through whole — the reader cannot see a cut`);
    const wholeWhy = apart(whole);
    if (wholeWhy !== null) faults119.push(`the same bytes through writeWhole: ${wholeWhy}`);
    say(
      'CLI119_ONE_RAW_WRITESYNC_LARGER_THAN_THE_PIPE_IS_CUT_SHORT_BY_THE_SAME_READER_AND_WRITEWHOLE_IS_NOT',
      faults119.length === 0,
      probeDetail(faults119.length === 0, faults119, `one raw writeSync of 196608 bytes: ${rawWhy ?? 'whole'}; the same bytes through writeWhole: whole, exit 0`),
      'a reader that never fills is a blocking pipe by another name: CLI118 is only a reading if a writer that cannot survive a full pipe fails it — one raw write larger than a non-blocking FIFO is short at the kernel on every Bun, with no timing to win',
    );
  }
  {
    const root = absentTree(join(work, 'plant'));
    const file = join(root, 'src', 'cli', 'shared', 'dispatch.ts');
    const genuine = '  routeConsoleLogThroughWriteWhole();\n';
    const text = readFileSync(file, 'utf8');
    const n = text.split(genuine).length - 1;
    const planted = (line: string): Reading => {
      writeFileSync(file, text.split(genuine).join(line));
      const [r] = read(root, 'cli_core.ts', [explainLook]);
      return r;
    };
    if (n !== 1) say('CLI121_THE_UNROUTED_CONSOLE_LOG_OF_THIS_BUN_IS_CUT_SHORT_BY_THE_SAME_READER', false, `the plant found its text ${n} time(s) in src/cli/shared/dispatch.ts, not once`, 'issue #1493 was filed on this cut');
    if (n === 1) {
      const r = planted('');
      const why = apart(r);
      const name = 'CLI121_THE_UNROUTED_CONSOLE_LOG_OF_THIS_BUN_IS_CUT_SHORT_BY_THE_SAME_READER';
      if (why === null) {
        console.log(`  SKIP  ${name}  (Bun ${Bun.version}'s own console.log, unrouted, survived the non-blocking pipe: ${r.label} came through whole, ${r.file.length} of ${r.file.length} byte(s), so the cut this card was filed on cannot be seen on this Bun)`);
        console.log(`          ⚠️ This is a HOLE in this run, not a pass — the pipe is non-blocking (CLI119 cut a raw write through it in this run); Bun 1.2.0 and 1.4.2 cut console.log (explain on gallery/look to 80,776 of 98,260 bytes on 1.4.2, linux, this reader), and Bun 1.4.3 queues it instead, measured. On this Bun the route is held by CLI118 and the reader by CLI119.`);
      } else {
        say(name, true, `caught: ${r.label} with console.log unrouted: ${why}`, 'issue #1493 was filed on this cut: console.log on a non-blocking stdout stopped near the pipe\'s capacity with exit 0 on Bun 1.2.0 and 1.4.2');
      }
    }
  }

  // CLI120 — `| head -1`: the reader closes after its first chunk, and a large page exits 0 with nothing on stderr.
  {
    const faults: string[] = [];
    const jobs = (['cli.ts', 'cli_core.ts'] as const).flatMap((entry) =>
      large.map((args, i) => ({ head: true, label: `${entry} ${args.slice(0, 3).map(shown).join(' ')}`, argv: [join(ROOT, entry), ...args], cwd: ROOT, result: join(work, `head-${entry}-${i}.json`) })),
    );
    const list_ = join(work, 'head.json');
    writeFileSync(list_, JSON.stringify(jobs));
    const ran = spawnSync(process.execPath, [reader, list_], { cwd: work, encoding: 'utf8' });
    if (ran.status !== 0) faults.push(`the reader exited ${String(ran.status)}: ${ran.stderr.slice(0, 400)}`);
    else {
      for (const job of jobs) {
        const r = JSON.parse(readFileSync(job.result, 'utf8')) as { code: number | null; signal: string | null; first: number; stderr: string };
        if (r.code !== 0 || r.signal !== null || r.stderr !== '' || r.first === 0) faults.push(`${job.label}: exit ${String(r.code)}${r.signal === null ? '' : ` by ${r.signal}`}, ${r.first} byte(s) read before the close, stderr ${JSON.stringify(r.stderr.slice(0, 160))}`);
      }
    }
    say(
      'CLI120_A_READER_THAT_CLOSES_AFTER_ITS_FIRST_CHUNK_LEAVES_EXIT_0_AND_NO_ERROR_LINE',
      faults.length === 0,
      probeDetail(faults.length === 0, faults, `${jobs.map((j) => j.label).join(', ')}: exit 0, nothing on stderr, after the reader closed its end`, (count) => `${count} run(s) that did not stop quietly:`),
      'issue #1487 ruled EPIPE a quiet stop — `rigc guide §5 --all | head -1` has what it asked for',
    );
  }
  rmSync(work, { recursive: true, force: true });
}

export { nonBlockingStdoutControls };
