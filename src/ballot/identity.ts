import { createHash } from 'node:crypto';
import type { PreviewPage } from '../preview.ts';
import { BALLOT_SPEC, BallotError, CANDIDATE_SPEC, type ManifestCandidate } from './protocol.ts';
import { mismatch } from './fields.ts';

/** `sha256:<64 hex>`. Prefixed so the algorithm travels with the value. */
export function sha256(body: string | Uint8Array): string {
  const buffer = typeof body === 'string' ? Buffer.from(body, 'utf8') : Buffer.from(body);
  return `sha256:${createHash('sha256').update(buffer).digest('hex')}`;
}

/**
 * One hash over everything a candidate is made of.
 *
 * Pages are folded in **sorted by name** rather than in atlas order, so the
 * digest is a property of the artifact and not of the order this process
 * happened to read it in. The skeleton and the atlas are not sorted — there is
 * one of each, and their roles are fixed by position.
 *
 * ⚠️ The paths are not in it, on purpose. Two builds of the same rig into two
 * directories are the same candidate, and a directory renamed between the
 * ballot and the vote must not invalidate the vote.
 */
export function candidateDigest(skeletonText: string, atlasText: string, pages: PreviewPage[]): string {
  return digestFromHashes(candidateHashes(skeletonText, atlasText, pages));
}

type CandidateHashes = Pick<ManifestCandidate, 'skeleton' | 'atlas' | 'pages'>;

export function candidateHashes(skeletonText: string, atlasText: string, pages: PreviewPage[], path = 'candidate'): CandidateHashes {
  if (typeof skeletonText !== 'string') throw new BallotError(mismatch(`${path}.skeletonText`, skeletonText, 'a string'));
  if (typeof atlasText !== 'string') throw new BallotError(mismatch(`${path}.atlasText`, atlasText, 'a string'));
  if (!Array.isArray(pages)) throw new BallotError(mismatch(`${path}.pages`, pages, 'an array'));
  const hashes: CandidateHashes['pages'] = [];
  for (let i = 0; i < pages.length; i++) {
    const page = Object.hasOwn(pages, i) ? pages[i] : undefined;
    const name = page?.name;
    const bytes = page?.bytes;
    if (typeof name !== 'string') throw new BallotError(mismatch(`${path}.pages[${i}].name`, name, 'a string'));
    if (!(bytes instanceof Uint8Array) && !(ArrayBuffer.isView(bytes) && Object.prototype.toString.call(bytes) === '[object Uint8Array]')) {
      throw new BallotError(mismatch(`${path}.pages[${i}].bytes`, bytes, 'a Uint8Array'));
    }
    hashes.push({ name, sha256: sha256(bytes) });
  }
  return {
    skeleton: sha256(skeletonText),
    atlas: sha256(atlasText),
    pages: hashes,
  };
}

// The manifest preserves atlas order. Only the digest sorts its page rows.
export function digestFromHashes({ skeleton, atlas, pages }: CandidateHashes): string {
  const lines = [CANDIDATE_SPEC, skeleton, atlas];
  for (const page of [...pages].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
    lines.push(`${page.name} ${page.sha256}`);
  }
  return sha256(`${lines.join('\n')}\n`);
}

/**
 * The ballot's identity: a hash over the animation and the candidate digests
 * **in ballot order**, truncated to 16 hex characters.
 *
 * Order-sensitive, and that is the useful behaviour rather than an accident. A
 * second ballot over the same two candidates with the sides swapped is a
 * genuinely different question — it is how a run controls for the voter's bias
 * toward the left pane — so it gets its own id and its own ledger line instead
 * of colliding with the first as a duplicate.
 *
 * Truncated because this is a name a human copies into a filename, and 64 bits
 * of a content hash is far more than enough to keep one project's ballots
 * apart. Nothing security-bearing rests on it: the digests, not the id, are
 * what `verifyResult` checks a result against.
 */
export function ballotId(animation: string | null, digests: string[]): string {
  const body = `${BALLOT_SPEC}\n${animation ?? ''}\n${digests.join('\n')}\n`;
  return sha256(body).slice('sha256:'.length, 'sha256:'.length + 16);
}
