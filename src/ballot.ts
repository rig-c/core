/**
 * The ballot — two to four compiled candidates side by side in Esoteric
 * Software's own web player, and the machine-checkable record of which one a
 * human picked.
 *
 * ⭐ Why this exists. Instruments decide most things and they should: `validate`
 * answers "is this valid Spine", `check` answers "does it match these frames",
 * `diff` answers "how far is it from that reference". What none of them can
 * answer is the residue — a choice with no reference behind it, a pose fit with
 * two local optima that measure the same, a key density that is a matter of
 * taste. Those either stall a run or get settled by the author's guess. This is
 * the deliberate human gate for exactly that residue (issue #151).
 *
 * ## Compile first, vote last
 *
 * A candidate reaches this page only because it already compiled and passed the
 * gate — `--candidate` takes the directory `build --out` wrote, the same input
 * `check`, `bench`, `render` and `preview` take, and `build` writes nothing
 * until every assertion is green. So the human is never asked to read JSON, a
 * diff or a spec: the only thing on the page is playable pixels. Everything a
 * machine could have decided has been decided before the file is written.
 *
 * ## Why the labels are A and B and nothing else
 *
 * A voter who can see that candidate B came out of `experiments/new-idea/` is
 * not comparing pictures any more. The page therefore names the candidates
 * `A`, `B`, `C`, `D` and shows no path, no directory and no file size anywhere
 * on screen. The path→label mapping is not *hidden* — it is in the manifest
 * embedded in the same file, because the record has to be auditable — it is
 * simply never rendered.
 *
 * ## Why the record is hashes and not paths
 *
 * `A` means nothing outside one ballot: the next ballot's `A` is a different
 * rig, and a path means nothing at all once the directory is rebuilt. So every
 * candidate carries a **digest** over its skeleton, its atlas and every page,
 * the ballot id derives from those digests, and the vote that comes back is
 * checked against them. A result whose digests are not this ballot's is refused
 * by name rather than appended to the ledger — see `verifyResult`.
 *
 * ## A tie is an outcome, not a gap
 *
 * The ledger distinguishes three states and only three: a ballot with a winner,
 * a ballot the human looked at and declared a tie, and a ballot nobody opened.
 * The middle one is a **recorded** outcome and it is the one that is easy to
 * lose — an interface that offers "pick one" and nothing else turns "these are
 * indistinguishable" into an unanswered question. `both-unacceptable` is the
 * reason code that earns the whole enumeration: it is the tie that means
 * *propose again*, and it is invisible if ties are not recorded.
 *
 * ## The player is referenced, never vendored
 *
 * Identical to [`preview.ts`](preview.ts) and deliberately so: the `<script>`
 * and `<link>` point at unpkg, nothing Esoteric Software owns is copied into
 * this repository, into the published package or into the generated file, and
 * what the file *does* contain is the user's own art. See
 * [NOTICE.md](../NOTICE.md); the posture there covers this command unchanged.
 */
export {
  BALLOT_SPEC, VOTE_SPEC, CANDIDATE_SPEC, TIE, BALLOT_LABELS, MIN_CANDIDATES, MAX_CANDIDATES,
  WINNER_REASON_CODES, TIE_REASON_CODES, REASON_CODE_MEANINGS, MANIFEST_ELEMENT_ID, BallotError, VOTE_RULES,
  type WinnerReasonCode, type TieReasonCode, type ReasonCode, type BallotCandidateInput,
  type ManifestCandidate, type BallotManifest, type BallotInput, type VoteResult, type LedgerLine, type VoteRefusal,
} from './ballot/protocol.ts';
export { sha256, candidateDigest, ballotId } from './ballot/identity.ts';
export { ballotManifest, readBallotManifest } from './ballot/manifest.ts';
export { resultFilename, buildBallot } from './ballot/page.ts';
export { verifyResult } from './ballot/result.ts';
export { ledgerLineText, parseLedger } from './ballot/ledger.ts';
