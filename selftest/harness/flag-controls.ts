import { probeDetail } from '../support/report.ts';
import { harnessTemp } from '../support/harness-temp.ts';
import { STALE_ROOT_AGE_HOURS } from '../support/stale-roots.ts';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from '../support/root.ts';
import type { HarnessFlag, readHarnessArguments } from './arguments.ts';

export function checkHarnessFlags(
  HARNESS_FLAGS: readonly HarnessFlag[],
  readers: ReturnType<typeof readHarnessArguments>,
  say: (name: string, ok: boolean, detail: string, why: string) => void,
): void {
  const { flagTableText, HELP_HEADER, unclaimedArguments, unclaimedLine } = readers;
  // --- TY45: an argument no reader claims is refused by name before anything is made or swept (issue #1174) --
  // Each child is a whole selftest process in an empty TMPDIR of its own holding
  // one planted root older than the sweep's age: a refusal, or --help, must leave
  // it there (no sweep ran), make no root of its own and print no suite line.
  // 🔒 Every child carries `--only draw-order`, the cheapest suite, so a claim
  // pass that lets an argument through costs that child a second instead of
  // starting a whole run — on 2026-10-04 a plant started one on a shared
  // machine. Each plant runs one edited copy of this file beside a copy of
  // selftest/ and links to the rest of the tree. The arities and the near-miss
  // rule are held without a process; CONTRIBUTING.md's table is held to the
  // text `--help` prints.
  {
    const probes: string[] = [];
    const read: string[] = [];
    const ONLY_CHEAPEST = ['--only', 'draw-order'];
    const SUITE_LINE = 'CONTROL_A_DRAW_ORDER_TIMELINE_IS_GREEN';
    const STALE = 'rigc-selftest-ty45st';
    const ageMs = STALE_ROOT_AGE_HOURS * 3600 * 1000;
    const childEnv = (temp: string): Record<string, string> => {
      const env: Record<string, string> = {};
      for (const [key, value] of Object.entries(process.env)) if (value !== undefined && key !== 'RIGC_KEEP_TEMP') env[key] = value;
      return { ...env, TMPDIR: temp, RIGC_JOBS: '' };
    };
    interface Ty45Run {
      status: number | null;
      stdout: string;
      stderr: string;
      /** `rigc-selftest-*` roots in the child's TMPDIR other than the planted stale one. */
      roots: string[];
      /** Whether the planted stale root is still there — false once a sweep ran. */
      staleKept: boolean;
    }
    const runChild = (cwd: string, args: readonly string[]): Ty45Run => {
      const temp = mkdtempSync(join(harnessTemp(), 'rigc-ty45-'));
      mkdirSync(join(temp, STALE));
      const at = new Date(Date.now() - ageMs - 3600 * 1000);
      utimesSync(join(temp, STALE), at, at);
      const run = spawnSync(process.execPath, ['selftest.ts', ...args], { cwd, encoding: 'utf8', env: childEnv(temp), maxBuffer: 64 * 1024 * 1024 });
      const roots = readdirSync(temp).filter((name) => name.startsWith('rigc-selftest-') && name !== STALE);
      return { status: run.status, stdout: run.stdout, stderr: run.stderr, roots, staleKept: existsSync(join(temp, STALE)) };
    };
    const table = flagTableText();
    const helpText = `${HELP_HEADER}\n${table}\n`;
    // What is wrong with a child that should have been refused for `named` saying `words`; empty when nothing is.
    const refusalFaults = (run: Ty45Run, named: string, words: string): string[] => {
      const faults: string[] = [];
      if (run.status !== 2) faults.push(`exit ${String(run.status)}, not 2`);
      if (run.stdout.includes(SUITE_LINE)) faults.push('it printed the draw-order suite line');
      else if (run.stdout !== '') faults.push(`it printed ${JSON.stringify(run.stdout.slice(0, 120))} on stdout`);
      const line = run.stderr.split('\n').find((text) => text.includes(named)) ?? null;
      if (line === null || !line.includes(words)) faults.push(`its stderr named ${named} as ${JSON.stringify(line)}, not with "${words}"`);
      if (!run.stderr.includes(table)) faults.push('its stderr does not carry the table');
      if (run.roots.length > 0) faults.push(`it made [${run.roots.join(', ')}]`);
      if (!run.staleKept) faults.push('the stale root was swept, so the sweep ran before the refusal');
      return faults;
    };
    const helpFaults = (run: Ty45Run): string[] => {
      const faults: string[] = [];
      if (run.status !== 0) faults.push(`exit ${String(run.status)}, not 0`);
      if (run.stdout.includes(SUITE_LINE)) faults.push('it printed the draw-order suite line');
      else if (run.stdout !== helpText) faults.push(`its stdout is ${JSON.stringify(run.stdout.slice(0, 120))}, not the table`);
      if (run.stderr !== '') faults.push(`it wrote ${JSON.stringify(run.stderr.slice(0, 120))} on stderr`);
      if (run.roots.length > 0) faults.push(`it made [${run.roots.join(', ')}]`);
      if (!run.staleKept) faults.push('the stale root was swept');
      return faults;
    };
    const POSITIVE = [...ONLY_CHEAPEST, '--jobs', '1'];
    const positiveFaults = (run: Ty45Run): string[] =>
      run.status === 2 && run.stdout.includes(SUITE_LINE) ? [] : [`exit ${String(run.status)} without the draw-order suite line: ${JSON.stringify(run.stderr.trim().split('\n')[0]?.slice(0, 200) ?? '')}`];
    const REFUSALS: ReadonlyArray<readonly [string, readonly string[], string, string]> = [
      ['an unknown flag', [...ONLY_CHEAPEST, '--ty45-bogus'], 'argument 3, "--ty45-bogus",', 'is not an argument this harness takes'],
      ['a near miss of a real flag', [...ONLY_CHEAPEST, '--job', '1'], 'argument 3, "--job",', 'one edit from --jobs'],
      ['a stray positional', ['ty45-stray', ...ONLY_CHEAPEST], 'argument 1, "ty45-stray",', 'is not an argument this harness takes'],
    ];
    // The live tree.
    for (const [how, args, named, words] of REFUSALS) {
      const faults = refusalFaults(runChild(ROOT, args), named, words);
      if (faults.length > 0) probes.push(`${how} (${args.join(' ')}): ${faults.join('; ')}`);
      else read.push(`${how} -> exit 2 naming ${named.replace(/,$/, '')}`);
    }
    for (const spelling of ['--help', '-h']) {
      const faults = helpFaults(runChild(ROOT, [...ONLY_CHEAPEST, spelling]));
      if (faults.length > 0) probes.push(`${spelling}: ${faults.join('; ')}`);
      else read.push(`${spelling} -> the table on stdout, exit 0`);
    }
    {
      const faults = positiveFaults(runChild(ROOT, POSITIVE));
      if (faults.length > 0) probes.push(`the positive control (${POSITIVE.join(' ')}): ${faults.join('; ')}`);
      else read.push(`${POSITIVE.join(' ')} ran its suite`);
    }
    // Without a process: the arities, a repeat, and the near-miss rule's refusal to choose.
    for (const [argv, want] of [
      [['--merge', 'a.json', 'b.json', '--shards-base', '--memory-base-children', 'c.json'], ''],
      [['--merge', 'a.json', '--shards-base', 'x.json', 'y.json'], '5:y.json'],
      [['--unit', 'a.json', 'b.json', 'c.json'], '4:c.json'],
      [['--cuts', '--looks-like-a-flag'], ''],
      [['--memory-base', 'extra'], '2:extra'],
      [['--memory-base', '--memory-base'], '2:--memory-base(repeated)'],
    ] as const) {
      const got = unclaimedArguments(argv).map((entry) => `${entry.at}:${entry.argument}${entry.repeated ? '(repeated)' : ''}`).join(',');
      if (got !== want) probes.push(`${JSON.stringify(argv)} left ${JSON.stringify(got)} unclaimed, not ${JSON.stringify(want)}`);
    }
    {
      const twin: HarnessFlag[] = ['--abc', '--abd'].map((spelling) => ({ spelling, values: '', arity: 'none', environment: '', passedBy: 'caller', meaning: '' }));
      const both = unclaimedLine({ at: 1, argument: '--ab', repeated: false }, twin);
      // `--abcx` is one insertion from --abc and two edits from --abd; `--ab` is one deletion from each.
      const one = unclaimedLine({ at: 1, argument: '--abcx', repeated: false }, twin);
      if (both.includes('one edit')) probes.push(`an argument one edit from two rows was given one: ${JSON.stringify(both)}`);
      if (!one.endsWith('one edit from --abc')) probes.push(`an argument one edit from exactly one row was not given it: ${JSON.stringify(one)}`);
    }
    // CONTRIBUTING.md's copy, held to the text; the plant is the same file with one row's meaning edited.
    const MARKER = '<!-- selftest.ts flagTableText(): TY45 holds this block to `bun selftest.ts --help` -->';
    const contributingDrift = (text: string): string | null => {
      const at = text.indexOf(MARKER);
      if (at === -1) return `it has no line ${JSON.stringify(MARKER)}`;
      const block = /^```text\n([\s\S]*?)\n```$/m.exec(text.slice(at + MARKER.length));
      if (block === null) return 'no ```text block follows its marker';
      if (block[1] === table) return null;
      const theirs = block[1].split('\n');
      const ours = table.split('\n');
      const k = ours.findIndex((line, j) => theirs[j] !== line);
      const where = k === -1 ? ours.length : k;
      return `its line ${where + 1} reads ${JSON.stringify(theirs[where] ?? null)} where the table prints ${JSON.stringify(ours[where] ?? null)}`;
    };
    {
      const contributing = readFileSync(join(ROOT, 'CONTRIBUTING.md'), 'utf8');
      const drift = contributingDrift(contributing);
      if (drift !== null) probes.push(`CONTRIBUTING.md's flag table drifted from flagTableText(): ${drift}`);
      else read.push(`CONTRIBUTING.md lists the ${HARNESS_FLAGS.length} rows as --help prints them`);
      const jobsRow = table.split('\n').find((line) => line.trimStart().startsWith('--jobs ')) ?? '';
      const planted = contributingDrift(contributing.replace(jobsRow, `${jobsRow} (planted)`));
      if (jobsRow === '' || planted === null || !planted.includes('(planted)')) probes.push(`a CONTRIBUTING.md whose --jobs row was edited read as ${JSON.stringify(planted)}`);
      else read.push(`its plant is read: ${planted.replace(/"[^"]*\(planted\)"/, '"…(planted)"').slice(0, 80)}…`);
    }
    // Copy the moved suite sources beside the edited runner so their relative imports start here.
    const source = readFileSync(join(ROOT, 'selftest.ts'), 'utf8');
    const plantRun = (name: string, edit: (text: string) => string | null, args: readonly string[]): Ty45Run | string => {
      const edited = edit(source);
      if (edited === null || edited === source) return `the plant "${name}" found nothing to edit`;
      const dir = mkdtempSync(join(harnessTemp(), `rigc-ty45-${name}-`));
      const links: string[] = [];
      try {
        for (const entry of readdirSync(ROOT).sort()) {
          if (entry === 'selftest.ts' || entry === 'selftest' || entry === '.git') continue;
          symlinkSync(join(ROOT, entry), join(dir, entry));
          links.push(join(dir, entry));
        }
        cpSync(join(ROOT, 'selftest'), join(dir, 'selftest'), { recursive: true });
        writeFileSync(join(dir, 'selftest.ts'), edited);
        return runChild(dir, args);
      } finally {
        // The links go before the root does, so nothing removing it ever walks into the tree.
        for (const link of links) rmSync(link, { force: true });
      }
    };
    // The needles are assembled, so this control's own text is not a second match.
    const once = (text: string, needle: string, replacement: string): string | null => (text.split(needle).length === 2 ? text.replace(needle, replacement) : null);
    {
      const claim = ['const unclaimed', 'unclaimedArguments(argv);'].join(' = ');
      const run = plantRun('lets-through', (text) => once(text, claim, 'const unclaimed: UnclaimedArgument[] = [];'), REFUSALS[0][1]);
      const faults = typeof run === 'string' ? [run] : refusalFaults(run, REFUSALS[0][2], REFUSALS[0][3]);
      if (!faults.includes('it printed the draw-order suite line')) probes.push(`a claim pass that claims everything was read as [${faults.join('; ') || 'nothing'}]`);
      else read.push('a claim pass that claims everything is read: the child printed the draw-order suite line');
    }
    for (const [name, edit, words] of [
      ['row-dropped', (text: string): string | null => {
        const row = /^ {2}\{ spelling: '--jobs', .*\n/m.exec(text);
        return row === null ? null : once(text, row[0], '');
      }, 'a reader reads --jobs, which HARNESS_FLAGS has no row for'],
      ['row-unread', (text: string): string | null =>
        once(text, ['const HARNESS_FLAGS: readonly HarnessFlag[]', '[\n'].join(' = '), `${['const HARNESS_FLAGS: readonly HarnessFlag[]', '[\n'].join(' = ')}  { spelling: '--ty45-unread', values: '', arity: 'none', environment: '', passedBy: 'caller', meaning: '' },\n`),
        'HARNESS_FLAGS has a row no reader reads: --ty45-unread'],
    ] as const) {
      const run = plantRun(name, edit, POSITIVE);
      const faults = typeof run === 'string' ? [run] : positiveFaults(run);
      const said = typeof run === 'string' ? '' : run.stderr;
      if (faults.length === 0 || !said.includes(words)) probes.push(`the plant "${name}" was read as [${faults.join('; ') || 'a green positive control'}] saying ${JSON.stringify(said.trim().split('\n')[0] ?? '')}`);
      else read.push(`the plant "${name}" fails the positive control: ${words}`);
    }
    const held = probes.length === 0;
    say(
      'TY45_AN_ARGUMENT_NO_READER_CLAIMS_IS_REFUSED_BY_NAME_BEFORE_ANYTHING_IS_MADE_OR_SWEPT_AND_HELP_PRINTS_THE_TABLE',
      held,
      probeDetail(held, probes, `each child under --only draw-order in a tmpdir() holding one stale root: ${read.join('; ')}`),
      'issue #1174: `bun selftest.ts --help` started a whole one-process run on a shared machine, because an argument no reader ' +
        'claimed was ignored and ignoring it meant "run everything"; every argument is now claimed by one table or refused by name',
    );
  }
}
