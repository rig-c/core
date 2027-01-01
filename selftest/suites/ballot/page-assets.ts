import { runInNewContext } from 'node:vm';
import { BallotError, buildBallot, type BallotCandidateInput } from '../../../src/ballot.ts';
import { probeDetail, reportCase } from '../../support/report.ts';

export function runBallotPageAssets(): number {
  const makeCandidate = (pages: BallotCandidateInput['pages']): BallotCandidateInput => ({
    source: 'probe.json',
    skeletonText: '{}',
    atlasText: pages.map(({ name }) => `${name}\nsize: 1,1\nfilter: Linear,Linear\n`).join('\n'),
    pages,
  });
  const ballotWith = (pages: BallotCandidateInput['pages']) => buildBallot({
    candidates: [makeCandidate([]), makeCandidate(pages)], animation: null, version: 'probe',
  });
  const page = (name: string, value: number) => ({ name, bytes: Uint8Array.of(value) });
  const refusal = (pages: BallotCandidateInput['pages'], expected: string): string[] => {
    try {
      ballotWith(pages);
      return [`wrote the ballot; expected ${expected}`];
    } catch (err) {
      return err instanceof BallotError && err.message === expected ? [] : [`${String(err)}; expected ${expected}`];
    }
  };

  const reserved = ['__proto__', 'skeleton.json', 'skeleton.atlas'];
  const reservedFaults = reserved.flatMap((name) => refusal([page(name, 1)],
    `BALLOT_PAGE_KEY_COLLISION: ballot.candidates[1].pages[0].name ${JSON.stringify(name)} is reserved by the embedded player config; required an atlas page name that can hold its own image`));
  const reservedHeld = reservedFaults.length === 0;
  const reservedBad = reportCase(
    'B35_BALLOT_PAGE_KEYS_MUST_SURVIVE_PLAYER_CONFIG',
    reservedHeld,
    probeDetail(reservedHeld, reservedFaults, `${reserved.join(', ')} each refused by candidate, page and name`),
    'A page key must carry its own URI without erasing the candidate skeleton or atlas.',
  );

  const conflict = refusal([page('repeat.png', 1), page('repeat.png', 2)],
    'BALLOT_PAGE_KEY_COLLISION: ballot.candidates[1].pages[1].name "repeat.png" repeats an atlas page name with different bytes; required identical bytes for a shared page name');
  const conflictHeld = conflict.length === 0;
  const conflictBad = reportCase(
    'B36_ONE_BALLOT_PAGE_KEY_CANNOT_EMBED_DIFFERENT_BYTES',
    conflictHeld,
    probeDetail(conflictHeld, conflict, 'the second repeat.png was refused by name and index'),
    'The manifest can distinguish both hashes while the player can retrieve only one URI for that name.',
  );

  const repeatedName = 'constructor';
  const sameFaults: string[] = [];
  try {
    const { html, manifest } = ballotWith([page(repeatedName, 1), page(repeatedName, 1)]);
    const rows = manifest.candidates[1].pages;
    if (rows.length !== 2 || rows.some(({ name }) => name !== repeatedName) || rows[0].sha256 !== rows[1].sha256) {
      sameFaults.push(`the manifest should retain both identical page rows, got ${JSON.stringify(rows)}`);
    }
    const expression = /  var configs = (.*);\n/.exec(html)?.[1];
    if (expression === undefined) throw new Error('the player config is missing');
    // Evaluate the same literal the browser assigns to configs. A JSON parser
    // would give "__proto__" different own-key semantics.
    const configs = runInNewContext(`(${expression})`) as Array<{ rawDataURIs: Record<string, string> }>;
    const images = Object.entries(configs[1].rawDataURIs).filter(([, uri]) => uri.startsWith('data:image/png;'));
    if (images.length !== 1 || images[0][0] !== repeatedName || images[0][1] !== 'data:image/png;base64,AQ==') {
      sameFaults.push(`expected one own constructor image holding byte 1, got ${JSON.stringify(images)}`);
    }
  } catch (err) {
    sameFaults.push(String(err));
  }
  const sameHeld = sameFaults.length === 0;
  return reservedBad + conflictBad + reportCase(
    'B37_EQUAL_SAME_NAME_PAGES_CAN_SHARE_ONE_BALLOT_IMAGE',
    sameHeld,
    probeDetail(sameHeld, sameFaults, 'constructor retained two manifest rows and one own image URI'),
    'Repeated atlas entries may refer to the same file, including a filename that shadows the inherited constructor.',
  );
}
