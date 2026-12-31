import {
  TIE, VOTE_SPEC,
  type BallotManifest, type LedgerLine, type VoteRefusal, type VoteResult,
} from './protocol.ts';
import { ballotId } from './identity.ts';
import { mismatch, own, reasonCodes, show } from './fields.ts';
import { manifestProblem } from './manifest.ts';

/**
 * Check a result against the ballot it claims to answer.
 *
 * Every refusal is named, because the caller of this is an agent and "invalid
 * vote" is not something an agent can act on. The rules are ordered so the
 * earliest failure is the most fundamental one, and they **all** run: a result
 * with three things wrong with it says so in one pass rather than over three.
 */
export function verifyResult(
  manifest: BallotManifest,
  raw: unknown,
  recorded: { attempts: number; again: boolean },
): { refusals: VoteRefusal[]; line: LedgerLine | null } {
  const refusals: VoteRefusal[] = [];
  const refuse = (rule: string, detail: string): void => {
    refusals.push({ rule, detail });
  };

  const spec = own(raw, 'spec');
  if (spec !== VOTE_SPEC || Array.isArray(raw)) {
    refuse('V00_RESULT_IS_A_RIGC_VOTE', Array.isArray(raw)
      ? mismatch('result', raw, 'a JSON object')
      : mismatch('result.spec', spec, show(VOTE_SPEC)));
    return { refusals, line: null };
  }
  for (const key of ['ballot', 'choice', 'reasonCode', 'reason', 'at']) {
    const value = own(raw, key);
    if (typeof value !== 'string') {
      refuse('V00_RESULT_IS_A_RIGC_VOTE', mismatch(`result.${key}`, value, 'a string'));
      return { refusals, line: null };
    }
  }
  const rows = own(raw, 'candidates');
  if (!Array.isArray(rows)) {
    refuse('V00_RESULT_IS_A_RIGC_VOTE', mismatch('result.candidates', rows, 'an array'));
    return { refusals, line: null };
  }
  const vote = raw as VoteResult;
  const problem = manifestProblem(manifest);
  if (problem) {
    refuse('V03_BALLOT_ID_DERIVES_FROM_ITS_CANDIDATES', `manifest ${problem}`);
    return { refusals, line: null };
  }

  if (vote.ballot !== manifest.ballot) {
    refuse(
      'V01_RESULT_NAMES_THIS_BALLOT',
      `the result answers ballot ${JSON.stringify(vote.ballot)} and this ballot is ${JSON.stringify(manifest.ballot)} — ` +
        'point --ballot at the file this vote came from',
    );
  } else if (Object.hasOwn(vote, 'animation') && vote.animation !== manifest.animation) {
    refuse('V01_RESULT_NAMES_THIS_BALLOT', mismatch('result.animation', vote.animation, show(manifest.animation)));
  }

  // String interpolation would accept a singleton array containing the real digest.
  if (rows.length !== manifest.candidates.length) {
    refuse('V02_CANDIDATE_DIGESTS_ARE_THE_BALLOTS',
      `the result lists ${rows.length} candidate(s) and the ballot has ${manifest.candidates.length}`);
  } else {
    for (let i = 0; i < rows.length; i++) {
      const row = own(rows, i);
      const expected = manifest.candidates[i];
      const label = own(row, 'label');
      const digest = own(row, 'digest');
      if (label !== expected.label || digest !== expected.digest) {
        const field = `result.candidates[${i}]`;
        refuse('V02_CANDIDATE_DIGESTS_ARE_THE_BALLOTS', label !== expected.label
          ? mismatch(`${field}.label`, label, show(expected.label))
          : mismatch(`${field}.digest`, digest, show(expected.digest)));
        break;
      }
    }
  }

  const derived = ballotId(
    manifest.animation,
    manifest.candidates.map((c) => c.digest),
  );
  if (derived !== manifest.ballot) {
    refuse(
      'V03_BALLOT_ID_DERIVES_FROM_ITS_CANDIDATES',
      `the ballot calls itself ${JSON.stringify(manifest.ballot)} but its own candidate digests hash to ` +
        `${JSON.stringify(derived)} — the ballot file has been edited since it was written`,
    );
  }

  const labels = manifest.candidates.map((c) => c.label);
  const isTie = vote.choice === TIE;
  const winner = manifest.candidates.find((c) => c.label === vote.choice) ?? null;
  if (!isTie && winner === null) {
    refuse(
      'V04_CHOICE_IS_ON_THE_BALLOT',
      `choice ${JSON.stringify(vote.choice)} is neither ${JSON.stringify(TIE)} nor one of [${labels.join(', ')}]`,
    );
  }

  const allowed = reasonCodes(vote.choice);
  if (!allowed.includes(vote.reasonCode)) {
    refuse(
      'V05_REASON_CODE_FITS_THE_CHOICE',
      `choice ${JSON.stringify(vote.choice)} takes a reason code from [${allowed.join(', ')}], and the result says ` +
        `${JSON.stringify(vote.reasonCode)}`,
    );
  }

  if (!Number.isSafeInteger(recorded.attempts) || recorded.attempts < 0 || recorded.attempts >= Number.MAX_SAFE_INTEGER) {
    refuse('V06_NOT_ALREADY_RECORDED', mismatch('recorded.attempts', recorded.attempts,
      `an integer from 0 to ${Number.MAX_SAFE_INTEGER - 1}`));
  } else if (typeof recorded.again !== 'boolean') {
    refuse('V06_NOT_ALREADY_RECORDED', mismatch('recorded.again', recorded.again, 'a boolean'));
  } else if (recorded.attempts > 0 && !recorded.again) {
    refuse(
      'V06_NOT_ALREADY_RECORDED',
      `ballot ${manifest.ballot} is already in the ledger ${recorded.attempts} time(s) — pass --again to record ` +
        'a deliberate re-vote, or point --ledger at a different file',
    );
  }

  if (refusals.length > 0) return { refusals, line: null };
  return {
    refusals,
    line: {
      spec: VOTE_SPEC,
      seq: 0, // the caller sets this from the ledger it is appending to
      ballot: manifest.ballot,
      at: vote.at,
      animation: manifest.animation,
      choice: vote.choice,
      winner: winner === null ? null : winner.digest,
      reasonCode: vote.reasonCode,
      reason: vote.reason,
      coverage: manifest.candidates.map((c) => ({ label: c.label, digest: c.digest })),
      attempt: recorded.attempts + 1,
      rigc: manifest.rigc,
    },
  };
}
