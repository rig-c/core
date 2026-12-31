import { appendFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { type BallotCandidateInput, type BallotInput, buildBallot, ledgerLineText, parseLedger, readBallotManifest, resultFilename, TIE, verifyResult, VOTE_RULES } from '../../ballot.ts';
import { failLine } from '../../guide.ts';
import { PLAYER_LINE, type PreviewPage } from '../../preview.ts';
import { atlasPageNames } from '../../render.ts';
import { atlasPagePath } from '../../render_shared.ts';
import { DEFAULT_BALLOT, DEFAULT_LEDGER, readJsonFile, readVersion, requireBallotCandidates, resolveBuild, spinePairOf, UsageError } from '../shared.ts';
import { skeletonAnimationNames } from './candidate_animations.ts';

/** Load one candidate off disk in the shape a ballot needs. */
function loadBallotCandidate(target: string): { candidate: BallotCandidateInput; animations: string[] } {
  const { skeletonPath, atlasPath } = spinePairOf(resolveBuild(target, undefined));
  const skeletonText = readFileSync(skeletonPath, 'utf8');
  const atlasText = readFileSync(atlasPath, 'utf8');
  const atlasDir = dirname(atlasPath);
  const pages: PreviewPage[] = atlasPageNames(atlasText).map((name) => {
    const path = atlasPagePath(atlasDir, name);
    if (!existsSync(path)) {
      throw new UsageError(
        `the atlas declares page "${name}", which resolves to ${path} and is not there — ` +
          'a page a ballot cannot embed is a page the player could not have loaded either',
      );
    }
    return { name, bytes: readFileSync(path) };
  });
  return {
    candidate: { source: skeletonPath, skeletonText, atlasText, pages },
    animations: skeletonAnimationNames(skeletonText, skeletonPath),
  };
}

/**
 * The one animation every candidate plays.
 *
 * ⚠️ Refused rather than resolved per candidate. Two panes running two
 * different animations look like a comparison and are not one, and a voter has
 * no way to see that it happened — the labels are `A` and `B`, which is the
 * whole point, so nothing on the screen would say so.
 */
function commonAnimation(
  flags: Record<string, string>,
  loaded: { animations: string[] }[],
): string | null {
  const asked = flags.animation;
  if (asked === undefined) {
    const first = loaded[0].animations[0];
    if (first === undefined) {
      const withAny = loaded.findIndex((l) => l.animations.length > 0);
      if (withAny !== -1) {
        throw new UsageError(
          `candidate ${withAny + 1} has animations [${loaded[withAny].animations.join(', ')}] and candidate 1 has none — ` +
            'a ballot plays one animation in every pane, so there is nothing to compare here',
        );
      }
      return null;
    }
    const missing = loaded.findIndex((l) => !l.animations.includes(first));
    if (missing !== -1) {
      throw new UsageError(
        `the default animation is candidate 1's first, ${JSON.stringify(first)}, and candidate ${missing + 1} does not ` +
          `have it (it has [${loaded[missing].animations.join(', ') || 'none'}]); name one they share with --animation`,
      );
    }
    return first;
  }
  const missing = loaded.findIndex((l) => !l.animations.includes(asked));
  if (missing !== -1) {
    throw new UsageError(
      `no animation ${JSON.stringify(asked)} in candidate ${missing + 1}; it has ` +
        `[${loaded[missing].animations.join(', ') || 'none'}]`,
    );
  }
  return asked;
}

/** vote (ballot mode) — write the page a human opens. */
function cmdVoteBallot(flags: Record<string, string>, candidates: string[]): void {
  requireBallotCandidates(candidates.length);

  const loaded = candidates.map((target) => loadBallotCandidate(target));
  const animation = commonAnimation(flags, loaded);

  const target = resolve(flags.out ?? DEFAULT_BALLOT);
  const out = existsSync(target) && statSync(target).isDirectory() ? join(target, DEFAULT_BALLOT) : target;

  const input: BallotInput = {
    candidates: loaded.map((l) => l.candidate),
    animation,
    version: readVersion(),
  };
  const { html, manifest } = buildBallot(input);

  console.log('rigc vote');
  console.log(`  ..    ballot    ${manifest.ballot}`);
  console.log(`  ..    animation ${animation === null ? '(none — the setup pose)' : animation}`);
  for (let i = 0; i < manifest.candidates.length; i++) {
    const entry = manifest.candidates[i];
    const bytes = loaded[i].candidate.pages.reduce((n, p) => n + p.bytes.length, 0);
    console.log(
      `  ..    ${entry.label}         ${entry.digest.slice(0, 'sha256:'.length + 12)}…  ` +
        `${entry.pages.length} page(s), ${(bytes / 1024).toFixed(1)} KiB  <- ${entry.source}`,
    );
  }
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, html);
  console.log(
    `  ..    the page shows ${manifest.candidates.map((c) => c.label).join('/')} and nothing else — the paths above are ` +
      'in its manifest, never on the screen',
  );
  console.log(
    `  ..    embedded every candidate's skeleton, atlas and page(s) as data URIs; the player itself loads from ` +
      `unpkg (@${PLAYER_LINE}), so the first open needs a network`,
  );
  console.log(`rigc: wrote ${out}  (${(html.length / 1024).toFixed(1)} KiB — open it in a browser)`);
  console.log(
    `rigc: then record the saved vote with  rigc vote --record ${resultFilename(manifest.ballot)} --ballot ${out}`,
  );
}

/** vote (record mode) — check one saved vote and append it to the ledger. */
function cmdVoteRecord(flags: Record<string, string>): void {
  for (const key of ['candidate', 'out'] as const) {
    if (flags[key] !== undefined) {
      throw new UsageError(`--record and --${key} are the two halves of this command; run them one at a time`);
    }
  }
  const resultPath = resolve(flags.record);
  const ballotPath = resolve(flags.ballot ?? DEFAULT_BALLOT);
  const ledgerPath = resolve(flags.ledger ?? DEFAULT_LEDGER);
  for (const [what, path] of [
    ['result', resultPath],
    ['ballot', ballotPath],
  ] as const) {
    if (!existsSync(path)) {
      throw new UsageError(
        `no ${what} file at ${path}` + (what === 'ballot' ? ' — name the page this vote came from with --ballot' : ''),
      );
    }
  }

  console.log('rigc vote --record');
  console.log(`  ..    result ${resultPath}`);
  console.log(`  ..    ballot ${ballotPath}`);
  console.log(`  ..    ledger ${ledgerPath}`);

  const manifest = readBallotManifest(readFileSync(ballotPath, 'utf8'), ballotPath);
  const result = readJsonFile(resultPath);
  const existing = existsSync(ledgerPath) ? parseLedger(readFileSync(ledgerPath, 'utf8'), ledgerPath) : [];
  const attempts = existing.filter((l) => l.ballot === manifest.ballot).length;
  const again = flags.again !== undefined;

  const { refusals, line } = verifyResult(manifest, result, { attempts, again });
  if (line === null) {
    for (const refusal of refusals) console.error(failLine(refusal.rule, refusal.detail));
    console.error(`rigc: ${refusals.length} refusal(s) — nothing appended to ${ledgerPath}`);
    process.exit(1);
  }
  for (const rule of VOTE_RULES) console.log(`  PASS  ${rule}`);

  line.seq = existing.length + 1;
  mkdirSync(dirname(ledgerPath), { recursive: true });
  appendFileSync(ledgerPath, ledgerLineText(line));
  console.log(
    `  ..    ${line.choice === TIE ? 'tie' : `winner ${line.choice} = ${line.winner}`}, ` +
      `reason code ${line.reasonCode}${line.attempt > 1 ? `, attempt ${line.attempt}` : ''}`,
  );
  console.log(
    `  ..    coverage ${line.coverage.length} candidate(s): ` +
      line.coverage.map((c) => `${c.label}=${c.digest.slice(0, 'sha256:'.length + 12)}…`).join(' '),
  );
  console.log(`rigc: appended line ${line.seq} to ${ledgerPath}`);
}

export function cmdVote(flags: Record<string, string>, candidates: string[]): void {
  if (flags.record !== undefined) cmdVoteRecord(flags);
  else cmdVoteBallot(flags, candidates);
}
