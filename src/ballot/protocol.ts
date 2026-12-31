import type { PreviewPage } from '../preview.ts';

/** The `spec` field of a ballot manifest. */
export const BALLOT_SPEC = 'rigc-ballot/1';
/** The `spec` field of a vote result and of every ledger line. */
export const VOTE_SPEC = 'rigc-vote/1';
/** Domain separator for a candidate digest, so the hash says what it is a hash of. */
export const CANDIDATE_SPEC = 'rigc-candidate/1';

/** The `choice` that means "reviewed, and neither one wins". */
export const TIE = 'tie';

/**
 * The neutral names, in ballot order.
 *
 * Four is the ceiling because the page has to fit them side by side on one
 * screen — a comparison that needs scrolling is not a comparison — and two is
 * the floor because one candidate is not a vote, it is `rigc preview`.
 */
export const BALLOT_LABELS = ['A', 'B', 'C', 'D'] as const;
export const MIN_CANDIDATES = 2;
export const MAX_CANDIDATES = BALLOT_LABELS.length;

/**
 * Why a candidate won. Two codes, and the distinction is the actionable one:
 * `preferred` says the winner is better, `defect-in-others` says the rest are
 * broken — the second is a signal to look at what they share.
 */
export const WINNER_REASON_CODES = ['preferred', 'defect-in-others'] as const;

/**
 * Why nobody won. Four codes, and they are not synonyms:
 * `indistinguishable` — the voter could not see a difference at all;
 * `both-acceptable` — differences were visible and neither is better;
 * `both-unacceptable` — differences were visible and neither is good enough,
 *   which is the one that means *propose again* rather than *adopt either*;
 * `unsure` — the voter saw the difference and declined to judge it.
 */
export const TIE_REASON_CODES = ['indistinguishable', 'both-acceptable', 'both-unacceptable', 'unsure'] as const;

export type WinnerReasonCode = (typeof WINNER_REASON_CODES)[number];
export type TieReasonCode = (typeof TIE_REASON_CODES)[number];
export type ReasonCode = WinnerReasonCode | TieReasonCode;

/** What each code means, for the page's picker and for the docs. One sentence each. */
export const REASON_CODE_MEANINGS: Record<ReasonCode, string> = {
  preferred: 'this one simply looks better',
  'defect-in-others': 'the others have a visible defect',
  indistinguishable: 'tie — I could not see a difference',
  'both-acceptable': 'tie — different, and either would do',
  'both-unacceptable': 'tie — different, and neither is good enough (propose again)',
  unsure: 'tie — I can see the difference and cannot judge it',
};

/** One compiled candidate, as the caller hands it over. */
export interface BallotCandidateInput {
  /**
   * Where it came from. Recorded in the manifest so the mapping is auditable,
   * and **never rendered into the page** — see the header of `../ballot.ts`.
   */
  source: string;
  skeletonText: string;
  atlasText: string;
  pages: PreviewPage[];
}

export interface ManifestCandidate {
  /** `A`, `B`, `C` or `D` — the only name the page shows. */
  label: string;
  /** The one value that identifies this candidate anywhere. */
  digest: string;
  skeleton: string;
  atlas: string;
  pages: { name: string; sha256: string }[];
  /** The path→label mapping. In the file, never on the screen. */
  source: string;
}

export interface BallotManifest {
  spec: string;
  ballot: string;
  rigc: string;
  /** The one animation every candidate plays, or `null` for setup poses. */
  animation: string | null;
  candidates: ManifestCandidate[];
}

/** The id the embedded manifest is found under, in the page and in the parser. */
export const MANIFEST_ELEMENT_ID = 'rigc-ballot-manifest';

export interface BallotInput {
  candidates: BallotCandidateInput[];
  /** The animation every candidate plays, or `null` when none of them has one. */
  animation: string | null;
  /** rigc's own version, for the generated-by line and the ledger. */
  version: string;
}

/** Refused before anything is written — the caller's arguments, not the art. */
export class BallotError extends Error {}

/** What the page hands the human to save. Written by the browser, read here. */
export interface VoteResult {
  spec: string;
  ballot: string;
  animation: string | null;
  /** label → digest, exactly as the ballot listed them. */
  candidates: { label: string; digest: string }[];
  /** A label, or `tie`. */
  choice: string;
  reasonCode: string;
  /** Free text. May be empty; never absent. */
  reason: string;
  /** The voter's clock, ISO 8601. Provenance, never an input to a check. */
  at: string;
  /** Which Spine Web Player line drew the pixels that were judged. */
  player: string;
}

/**
 * One line of `votes.jsonl`.
 *
 * Key order is the declaration order and `JSON.stringify` preserves it, which
 * is what makes two ledgers diffable line by line.
 */
export interface LedgerLine {
  spec: string;
  /** 1-based, and equal to the line number. An append-only file's own check. */
  seq: number;
  ballot: string;
  at: string;
  animation: string | null;
  choice: string;
  /** The winning candidate's digest, or `null` for a tie. Labels are ballot-local; this is not. */
  winner: string | null;
  reasonCode: string;
  reason: string;
  /** Which candidates this vote compared — the reviewed set, as digests. */
  coverage: { label: string; digest: string }[];
  /** 1, or n>1 for a re-vote recorded with `--again`. */
  attempt: number;
  rigc: string;
}

/** A named refusal, in the shape the validator's failures already print in. */
export interface VoteRefusal {
  rule: string;
  detail: string;
}

/** Every rule `verifyResult` can refuse on, so callers can name them without matching prose. */
export const VOTE_RULES = [
  'V00_RESULT_IS_A_RIGC_VOTE',
  'V01_RESULT_NAMES_THIS_BALLOT',
  'V02_CANDIDATE_DIGESTS_ARE_THE_BALLOTS',
  'V03_BALLOT_ID_DERIVES_FROM_ITS_CANDIDATES',
  'V04_CHOICE_IS_ON_THE_BALLOT',
  'V05_REASON_CODE_FITS_THE_CHOICE',
  'V06_NOT_ALREADY_RECORDED',
] as const;
