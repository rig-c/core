import { spawnSync } from 'node:child_process';

/** Allow larger stdout/stderr than Node's 1 MiB default for verbose editor/render runs. */
const MAX_BUFFER_BYTES = 64 * 1024 * 1024;

export interface Ran {
  status: number | null;
  stdout: string;
  stderr: string;
  /** The bound fired: the call is not a result, it is a hang. */
  timedOut: boolean;
}

export interface RigcCommand {
  cmd: string;
  prefix: string[];
  how: string;
}

/**
 * The lines of a rigc report worth putting in the round-trip table: its verdict,
 * and anything that failed.
 */
export function verdictLines(out: string): string[] {
  const trimmed = out.trim();
  if (trimmed === '') return [];
  const lines = trimmed.split('\n');
  const kept = lines.filter((l) => /^\s*(FAIL|rigc:)/.test(l) || /\bexit=\d/.test(l));
  const last = lines[lines.length - 1];
  if (kept.length === 0 && last !== undefined) return [last];
  return kept.slice(-6);
}

/**
 * The indices of the lines in one stream of editor output that carry the
 * licence holder, and nothing else (issue #1082).
 */
export function licenceLines(lines: readonly string[]): Set<number> {
  const withheld = new Set<number>();
  for (let i = 0; i < lines.length; i++) {
    const header = /^[ \t]*Licensed to:(.*)$/.exec(lines[i]);
    if (header === null) continue;
    withheld.add(i);
    if (header[1].trim() !== '') continue;
    if (i + 2 < lines.length && lines[i + 2].includes('@')) {
      withheld.add(i + 1);
      withheld.add(i + 2);
      i += 2;
    }
  }
  return withheld;
}

/**
 * Everything the editor printed on a step that did not do what it was for,
 * with licence-holder lines withheld (issues #541, #1082).
 */
export function editorSaid(ran: Ran): string[] {
  const lines: string[] = [];
  for (const [stream, text] of [
    ['stdout', ran.stdout],
    ['stderr', ran.stderr],
  ] as const) {
    const body = text.replace(/\s+$/, '');
    if (body === '') continue;
    lines.push(`  the editor's ${stream}:`);
    const printed = body.split('\n');
    const withheld = licenceLines(printed);
    for (let i = 0; i < printed.length; i++) {
      if (!withheld.has(i)) {
        lines.push(`    | ${printed[i]}`);
        continue;
      }
      let span = 1;
      while (withheld.has(i + span)) span++;
      lines.push(`    ~ ${span} line(s) withheld here: the editor's licence block names the licence holder (issue #1082)`);
      i += span - 1;
    }
  }
  if (lines.length === 0) lines.push('  the editor printed nothing on stdout or stderr');
  return lines;
}

/** The line a rigc child REFUSED on, out of the stream it printed it on. */
export function refusalLines(text: string): string[] {
  return text.split('\n').filter((line) => /^rigc\b[^\n]*:/.test(line));
}

/** What one rigc child said, under the step that ran it (issue #621). */
export function rigcSaid(what: string, ran: Ran): string[] {
  const said = [
    ...refusalLines(ran.stderr),
    ...ran.stdout.split('\n').filter((line) => /^\s*FAIL/.test(line)),
  ];
  if (said.length === 0) {
    said.push(...ran.stderr.replace(/\s+$/, '').split('\n').filter((line) => line !== '').slice(-6));
  }
  const head = `  ${what}  exit=${String(ran.status)}${ran.timedOut ? '  TIMED OUT' : ''}`;
  if (said.length === 0) return [head, '    | it printed nothing on stdout or stderr'];
  return [head, ...said.map((line) => `    | ${line.trimEnd()}`)];
}

/** The clause `rigc render` refuses on when the skeleton draws nothing. */
const NOTHING_TO_DRAW = 'posed no drawable attachment in any animation or in its setup pose';

/** `cli.ts` exits 2 on a `UsageError`, which is what that refusal is. */
const RIGC_USAGE_EXIT = 2;

/** Did this `render` call refuse because there was nothing to draw? (issue #621) */
export function nothingToDraw(ran: Ran): boolean {
  return !ran.timedOut && ran.status === RIGC_USAGE_EXIT && ran.stderr.includes(NOTHING_TO_DRAW);
}

/** Step 5's verdict when NEITHER side draws (issue #621). */
export const NOTHING_MEASURED =
  'neither side draws a frame, so the check is not measured; `diff` and `validate` carry this rig';

export function run(cmd: string, args: string[], timeoutS: number): Ran {
  const r = spawnSync(cmd, args, {
    encoding: 'utf8',
    timeout: timeoutS * 1000,
    maxBuffer: MAX_BUFFER_BYTES,
  });
  const errCode = (r.error as NodeJS.ErrnoException | undefined)?.code;
  const timedOut = errCode === 'ETIMEDOUT';
  let stderr = r.stderr ?? '';
  if (r.error !== undefined && !timedOut) {
    const note = `spawn error (${errCode ?? r.error.name}): ${r.error.message}`;
    stderr = stderr === '' ? note : `${stderr.replace(/\s+$/, '')}\n${note}\n`;
  } else if (r.signal !== null && !timedOut) {
    const note = `terminated by signal ${r.signal}`;
    stderr = stderr === '' ? note : `${stderr.replace(/\s+$/, '')}\n${note}\n`;
  }
  return {
    status: r.status,
    stdout: r.stdout ?? '',
    stderr,
    timedOut,
  };
}
