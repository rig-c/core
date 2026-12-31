import { BallotError, TIE, VOTE_SPEC, type LedgerLine } from './protocol.ts';
import { ballotId } from './identity.ts';
import { coverageProblem, mismatch, reasonCodes, show } from './fields.ts';

/** One ledger line as the text that goes on disk, newline included. */
export function ledgerLineText(line: LedgerLine): string {
  return `${JSON.stringify(line)}\n`;
}

// seq counts all records. attempt counts only earlier records for this ballot plus one.
function lineProblem(line: LedgerLine, seq: number, attempts: ReadonlyMap<string, number>): string | null {
  if (line === null || typeof line !== 'object' || Array.isArray(line)) return mismatch('line', line, 'a JSON object');
  if (line.spec !== VOTE_SPEC) return mismatch('spec', line.spec, show(VOTE_SPEC));
  for (const key of ['ballot', 'at', 'choice', 'reasonCode', 'reason', 'rigc'] as const) {
    if (typeof line[key] !== 'string') return mismatch(key, line[key], 'a string');
  }
  if (line.seq !== seq) return mismatch('seq', line.seq, String(seq));
  const attempt = (attempts.get(line.ballot) ?? 0) + 1;
  if (line.attempt !== attempt) return mismatch('attempt', line.attempt, String(attempt));
  if (line.animation !== null && typeof line.animation !== 'string') return mismatch('animation', line.animation, 'a string or null');
  const problem = coverageProblem(line.coverage, 'coverage');
  if (problem) return problem;
  const derived = ballotId(line.animation, line.coverage.map(c => c.digest));
  if (line.ballot !== derived) return mismatch('ballot', line.ballot, show(derived));
  const winner = line.choice === TIE ? null : line.coverage.find(c => c.label === line.choice)?.digest;
  if (winner === undefined) return mismatch('choice', line.choice, [TIE, ...line.coverage.map(c => c.label)].join(' or '));
  if (line.winner !== winner) return mismatch('winner', line.winner, show(winner));
  const allowed = reasonCodes(line.choice);
  if (!allowed.includes(line.reasonCode)) return mismatch('reasonCode', line.reasonCode, allowed.join(' or '));
  return null;
}

/**
 * Read a ledger back.
 *
 * A line that is not a vote is an error rather than a line to skip: a ledger
 * whose reader quietly drops what it does not understand cannot be the record
 * of anything, and the coverage figure computed over it would be wrong in the
 * safe-looking direction.
 */
export function parseLedger(text: string, path: string): LedgerLine[] {
  const lines: LedgerLine[] = [];
  const attempts = new Map<string, number>();
  const raw = text.split('\n');
  for (let i = 0; i < raw.length; i++) {
    if (raw[i].trim() === '') continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw[i]);
    } catch (err) {
      throw new BallotError(`${path}:${i + 1} is not JSON — ${(err as Error).message}`);
    }
    const line = parsed as LedgerLine;
    const problem = lineProblem(line, lines.length + 1, attempts);
    if (problem) throw new BallotError(`${path}:${i + 1} is not a ${VOTE_SPEC} line — ${problem}`);
    attempts.set(line.ballot, line.attempt);
    lines.push(line);
  }
  return lines;
}
