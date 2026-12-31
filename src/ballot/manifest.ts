import {
  BALLOT_LABELS, BALLOT_SPEC, BallotError, MANIFEST_ELEMENT_ID, MAX_CANDIDATES, MIN_CANDIDATES,
  type BallotInput, type BallotManifest, type ManifestCandidate,
} from './protocol.ts';
import { ballotId, candidateHashes, digestFromHashes } from './identity.ts';
import { coverageProblem, isDigest, mismatch, own, show } from './fields.ts';

/** The manifest for a set of candidates, digests and id included. */
export function ballotManifest(input: BallotInput): BallotManifest {
  if (!Array.isArray(input?.candidates)) throw new BallotError(mismatch('ballot.candidates', input?.candidates, 'an array'));
  if (input.candidates.length < MIN_CANDIDATES || input.candidates.length > MAX_CANDIDATES) {
    throw new BallotError(
      `a ballot needs ${MIN_CANDIDATES}–${MAX_CANDIDATES} candidates and this one has ${input.candidates.length}` +
        (input.candidates.length < MIN_CANDIDATES ? ' — one candidate on its own is `rigc preview`' : ''),
    );
  }
  if (input.animation !== null && typeof input.animation !== 'string') {
    throw new BallotError(mismatch('ballot.animation', input.animation, 'a string or null'));
  }
  if (typeof input.version !== 'string') throw new BallotError(mismatch('ballot.version', input.version, 'a string'));
  const candidates: ManifestCandidate[] = [];
  for (let i = 0; i < input.candidates.length; i++) {
    const path = `ballot.candidates[${i}]`;
    const candidate = input.candidates[i];
    if (!Object.hasOwn(input.candidates, i) || candidate == null) {
      throw new BallotError(mismatch(path, own(input.candidates, i), 'a candidate object'));
    }
    if (typeof candidate.source !== 'string') throw new BallotError(mismatch(`${path}.source`, candidate.source, 'a string'));
    const hashes = candidateHashes(candidate.skeletonText, candidate.atlasText, candidate.pages, path);
    candidates.push({ label: BALLOT_LABELS[i], digest: digestFromHashes(hashes), ...hashes, source: candidate.source });
  }
  return {
    spec: BALLOT_SPEC,
    ballot: ballotId(
      input.animation,
      candidates.map((c) => c.digest),
    ),
    rigc: input.version,
    animation: input.animation,
    candidates,
  };
}

// Validate the recorded component hashes against each candidate digest. The
// ballot id itself is checked by V03 so a changed id still gets its rule line.
export function manifestProblem(manifest: BallotManifest): string | null {
  const spec = own(manifest, 'spec');
  if (spec !== BALLOT_SPEC) return mismatch('spec', spec, show(BALLOT_SPEC));
  for (const key of ['ballot', 'rigc']) {
    const value = own(manifest, key);
    if (typeof value !== 'string') return mismatch(key, value, 'a string');
  }
  const animation = own(manifest, 'animation');
  if (animation !== null && typeof animation !== 'string') return mismatch('animation', animation, 'a string or null');
  const problem = coverageProblem(own(manifest, 'candidates'), 'candidates');
  if (problem) return problem;
  for (let i = 0; i < manifest.candidates.length; i++) {
    const candidate = manifest.candidates[i];
    const path = `candidates[${i}]`;
    const source = own(candidate, 'source');
    if (typeof source !== 'string') return mismatch(`${path}.source`, source, 'a string');
    for (const key of ['skeleton', 'atlas']) {
      const hash = own(candidate, key);
      if (!isDigest(hash)) return mismatch(`${path}.${key}`, hash, 'sha256:<64 lowercase hex digits>');
    }
    const pages = own(candidate, 'pages');
    if (!Array.isArray(pages)) return mismatch(`${path}.pages`, pages, 'an array');
    for (let j = 0; j < pages.length; j++) {
      const page = own(pages, j);
      const name = own(page, 'name');
      if (typeof name !== 'string') return mismatch(`${path}.pages[${j}].name`, name, 'a string');
      const hash = own(page, 'sha256');
      if (!isDigest(hash)) return mismatch(`${path}.pages[${j}].sha256`, hash, 'sha256:<64 lowercase hex digits>');
    }
    const derived = digestFromHashes(candidate);
    if (derived !== candidate.digest) return mismatch(`${path}.digest`, candidate.digest, show(derived));
  }
  return null;
}

/**
 * Read a manifest back out of a generated page.
 *
 * The ballot file is its own record — there is no sidecar to lose and no
 * database to be out of step with it — so `--record` reads the question out of
 * the same file the human answered.
 */
export function readBallotManifest(html: string, path: string): BallotManifest {
  const found = new RegExp(
    `<script type="application/json" id="${MANIFEST_ELEMENT_ID}">([\\s\\S]*?)</script>`,
  ).exec(html);
  if (!found) {
    throw new BallotError(
      `${path} carries no <script id="${MANIFEST_ELEMENT_ID}"> — it is not a ballot written by \`rigc vote\``,
    );
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(found[1]);
  } catch (err) {
    throw new BallotError(`${path}: its embedded manifest is not JSON — ${(err as Error).message}`);
  }
  const manifest = parsed as BallotManifest;
  if (typeof manifest !== 'object' || manifest === null || manifest.spec !== BALLOT_SPEC) {
    throw new BallotError(
      `${path}: its embedded manifest says spec ${JSON.stringify((manifest as { spec?: unknown })?.spec)}, not ${JSON.stringify(BALLOT_SPEC)}`,
    );
  }
  const problem = manifestProblem(manifest);
  if (problem) throw new BallotError(`${path}: embedded manifest ${problem}`);
  return manifest;
}
