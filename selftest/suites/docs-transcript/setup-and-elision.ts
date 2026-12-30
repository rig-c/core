import { raisedBy } from '../../support/plant-faults.ts';
import { probeDetail } from '../../support/report.ts';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { harnessTemp } from '../../support/harness-temp.ts';
import { docsQuoteCommands } from './commands.ts';
import { docsQuoteOverlayPool, docsQuoteRunSetup } from './overlay.ts';
import { docsQuoteSameLine } from './windows.ts';
import { galleryBlocks } from '../../support/transcript-readers.ts';
import { docsQuotePlant, type scannerMutants } from './scanner-mutants.ts';
import { type Say, type collectTranscripts } from './collect-transcripts.ts';

export function setupAndElision(
  say: Say,
  rescans: ReturnType<typeof scannerMutants>,
  transcripts: ReturnType<typeof collectTranscripts>,
): void {
  const { rescan, withText } = rescans;
  const { scan, root, setupRan, overlaid, docs } = transcripts;

  // --- DQ06: a transcript no anchor rule reaches is COUNTED (issue #887) -----
  //
  // 🚨 The defect this card opened on: five `pose` blocks left the population
  // in silence, so they went stale at #719 with the summary line unmoved. The
  // plant is a page the tree does not hold, with the three shapes a transcript
  // can open on and still have no run laid against it — the `..` gutter, a bare
  // header, and a header with its report under it on a page that states no
  // command — and each has to come back by path and line with its reason, the
  // population has to grow by exactly the plants, and nothing may fault.
  const shapeProbes: string[] = [];
  const shapePage = 'docs/DQ06_PLANTED_PAGE.md';
  const shapeFences: Array<{ lines: string[]; reason: string; rule: 'shape' | 'header' }> = [
    { lines: ['  ..    search  scale 0.5–2 in 7 step(s)'], reason: 'the `..` gutter mark', rule: 'shape' },
    { lines: ['rigc pose'], reason: 'a report header, with no line of its report under it', rule: 'shape' },
    { lines: ['rigc pose', '  ..    frame   …/poseA.png  (160x200)'], reason: 'nothing in this repository prints it', rule: 'header' },
  ];
  const shapeText: string[] = ['# a page planted by DQ06', ''];
  const shapeAt: number[] = [];
  for (const fence of shapeFences) {
    shapeAt.push(shapeText.length + 1);
    shapeText.push('```', ...fence.lines, '```', '');
  }
  const shapeScan = rescan(withText(shapePage, shapeText.join('\n')));
  const shapeGrew = shapeScan.found - scan.found;
  if (shapeGrew !== shapeFences.length) {
    shapeProbes.push(`the population went ${scan.found} -> ${shapeScan.found}, where the ${shapeFences.length} planted fence(s) owe +${shapeFences.length}`);
  }
  shapeFences.forEach((fence, i) => {
    const where = `${shapePage}:${shapeAt[i]}`;
    const named = shapeScan.unreachable.find((entry) => entry.where === where);
    if (named === undefined) shapeProbes.push(`${where}: not named as unreachable — it left the population in silence`);
    else if (!named.why.includes(fence.reason)) shapeProbes.push(`${where}: named, but not for its reason ("${fence.reason}"): ${named.why.slice(0, 120)}`);
    else if (named.compared) shapeProbes.push(`${where}: named as COMPARED, and nothing on its page runs anything`);
  });
  const owedShape = shapeFences.filter((fence) => fence.rule === 'shape').length;
  const owedHeader = shapeFences.filter((fence) => fence.rule === 'header').length;
  if (shapeScan.byShape - scan.byShape !== owedShape || shapeScan.byHeader - scan.byHeader !== owedHeader) {
    shapeProbes.push(
      `the counts moved by shape ${shapeScan.byShape - scan.byShape} and header ${shapeScan.byHeader - scan.byHeader}, ` +
        `where the plants owe +${owedShape} and +${owedHeader}`,
    );
  }
  const shapeRaised = raisedBy(shapeScan.faults, { was: scan.faults });
  if (shapeRaised.length !== 0) shapeProbes.push(`the plants raised ${shapeRaised.length} fault(s), where a block nothing compared may raise none: ${shapeRaised[0].slice(0, 120)}`);
  // And the same page with the fences' opening lines made prose-shaped: none of
  // them is a transcript any more, so none may be counted — the rule has to be
  // a shape, not "every plain fence".
  const proseText = shapeText.map((line) => (line === 'rigc pose' || line.startsWith('  ..') ? `  prose ${line.trim()}` : line));
  const proseScan = rescan(withText(shapePage, proseText.join('\n')));
  if (proseScan.found !== scan.found) {
    shapeProbes.push(`with the opening lines made prose, the population went ${scan.found} -> ${proseScan.found}, where a fence no shape names owes nothing`);
  }
  const shapeHeld = shapeProbes.length === 0;
  say(
    'DQ06_A_TRANSCRIPT_NO_ANCHOR_RULE_REACHES_IS_COUNTED_AS_UNREACHABLE_BY_NAME',
    shapeHeld,
    probeDetail(
      shapeHeld,
      shapeProbes,
      `${shapeFences.length} fence(s) planted on a page the tree does not hold took the population ${scan.found} -> ` +
        `${shapeScan.found}, each named by path and line — ` +
        shapeFences.map((_, i) => `${shapePage}:${shapeAt[i]} (${shapeScan.unreachable.find((entry) => entry.where === `${shapePage}:${shapeAt[i]}`)?.why.slice(0, 60) ?? ''}…)`).join('; ') +
        ` — and faulting nothing; the same fences opening on prose took it nowhere. On the tree itself ` +
        `${scan.byShape} block(s) are counted by their shape alone: ` +
        (scan.unreachable
          .filter((entry) => entry.why.startsWith('it opens on '))
          .map((entry) => entry.where)
          .join(', ') || 'none'),
      (count) => `${count} of the shape plants did not come back as they must:`,
    ),
    'issue #887: a transcript that loses every anchor is the one departure this gate could not see, because it is ' +
      'compared against nothing and so has nothing to fault — five `pose` blocks went stale that way at #719 with ' +
      'the summary unmoved and their page not among the pages. Counting such a block buys no gate on it; what it ' +
      'buys is that the summary line can never again hide one, and the shape it is counted by is one only rigc\'s ' +
      'own output opens on, so an ordinary fence of prose is not swept in — which is the half the prose plant holds',
  );

  // --- DQ07: a setup fence runs, and cannot leave its directory (issue #887) --
  //
  // ⭐ Two-sided, on the runner's own functions and a directory of its own: a
  // setup that writes a file has to be what lets the next invocation read it —
  // the same page with the tag taken off reaches nothing — and every way a
  // statement could reach outside the round is refused by name, with the
  // round's parent measured afterwards so a refusal that was printed while the
  // write still happened cannot pass.
  const setupProbes: string[] = [];
  const setupCases: string[] = [];
  {
    const probe = mkdtempSync(join(harnessTemp(), 'rigc-docsquote-setup-'));
    try {
      const page = 'docs/DQ07_PLANTED_PAGE.md';
      const written = [
        '```bash setup',
        'mkdir -p probe && cd probe',
        "bun -e 'await Bun.write(\"probe.json\", \"{}\")'",
        '```',
        '',
        '```bash',
        'rigc validate probe.json',
        '```',
        '',
      ].join('\n');
      for (const [tagged, text] of [
        [true, written],
        [false, written.replace('```bash setup', '```bash')],
      ] as const) {
        const commands = docsQuoteCommands(page, text, root);
        const pool = docsQuoteOverlayPool(page, text, commands, probe, root, new Map(), new Set());
        const read = pool.runs.some((run) => run.lines.some((line) => line.includes('/probe/probe.json')));
        if (tagged && (!read || commands.some((command) => command.reason !== null))) {
          setupProbes.push(
            `the tagged setup wrote probe/probe.json and \`rigc validate probe.json\` ${read ? 'read it but was still counted out of reach' : 'did not read it'}: ` +
              `${commands.map((command) => command.reason ?? 'ran').join('; ')}`,
          );
        }
        if (!tagged && (read || !commands.some((command) => command.kind === 'absent'))) {
          setupProbes.push('with the `setup` tag taken off, the invocation was still reached — so the tag is not what runs a setup');
        }
        setupCases.push(tagged ? `tagged: ${pool.ran.length} statement(s) ran, the invocation read what they wrote` : 'untagged: nothing ran and the invocation fell out as absent');
      }
      // The third field is what the case line prints, because one statement
      // names the round's own absolute path and a detail must not carry one.
      const escapes: Array<[string, string, string]> = [
        ['mkdir -p ../escaped', '`../escaped`', 'a `mkdir` with `..`'],
        ['cp gallery/README.md /tmp/escaped.md', '`/tmp/escaped.md`', 'a `cp` to an absolute path'],
        ['cp gallery/README.md ~/escaped.md', '`~/escaped.md`', 'a `cp` into a home directory'],
        ['cd /', '`/`', 'a `cd` to the root'],
        [`bun -e 'await Bun.write("${join(probe, 'escaped.txt')}", "x")'`, 'its script names', 'a script writing an absolute path'],
        ["bun -e 'await Bun.write(\"../escaped.txt\", \"x\")'", 'its script names', 'a script writing through `..`'],
        ['rm -rf probe', 'not one of the four statements', 'an `rm`'],
      ];
      for (const [statement, named, label] of escapes) {
        const sandbox = mkdtempSync(join(probe, 'overlay-'));
        const before = readdirSync(probe).sort().join(',');
        const setup = docsQuoteRunSetup(page, ['```bash setup', statement, '```', ''].join('\n'), sandbox, root, new Set());
        const after = readdirSync(probe).sort().join(',');
        if (setup.refusals.length !== 1 || !setup.refusals[0].includes(named)) {
          setupProbes.push(`${label} — ${setup.refusals.length === 0 ? 'not refused' : `refused without naming ${named}: ${setup.refusals[0].slice(0, 120)}`}`);
        }
        if (after !== before) setupProbes.push(`${label} — something was written beside the round's directory: ${after}`);
        setupCases.push(`${label} refused`);
      }
    } finally {
      rmSync(probe, { recursive: true, force: true });
    }
  }
  const setupHeld = setupProbes.length === 0;
  say(
    'DQ07_A_SETUP_FENCE_WRITES_WHAT_THE_NEXT_INVOCATION_READS_AND_CANNOT_LEAVE_ITS_DIRECTORY',
    setupHeld,
    probeDetail(
      setupHeld,
      setupProbes,
      `${setupCases.join('; ')}. On the tree, ${setupRan.length} setup statement(s) ran in the overlay of ` +
        `${overlaid.size} page(s): ${[...overlaid].sort().join(', ')}`,
      (count) => `${count} of the setup plants did not answer:`,
    ),
    'issue #887: `docs/MOTION.md` §6 writes its plates and frames with `bun -e`, and `docs/INGEST.md` its loose part ' +
      'with `mkdir`/`cp`, so their `pose` transcripts read files no rigc invocation makes. The runner executes the ' +
      'four statements a setup fence may state itself, so no shell is in the loop and a green run cannot depend on a ' +
      'reader\'s, and it refuses every path that climbs out — which is the half that has to be seen firing, because a ' +
      'runner that executes a page\'s statements is the one place this suite could write outside its round',
  );

  // --- DQ08: an elided path matches a prefix, and only a prefix (issue #887) --
  //
  // 🔒 The relaxation is one rule and it is held from both sides: the pairs
  // below are the rule's own statement, and the plant is its near miss on the
  // tree — every verified block with an elided path past the lines its
  // comparison is keyed on gets one character changed right after the `…/`,
  // and it has to leave the verified set AND fault by name, which is what says
  // an elision cannot absorb a difference it does not stand for.
  const elisionProbes: string[] = [];
  const elisionPairs: Array<[string, string, boolean, string]> = [
    ['  ..    frame   …/a/b.png  (1x1)', '  ..    frame   /x/y/a/b.png  (1x1)', true, 'a whole absolute prefix'],
    ['…/a/b.png', '/a/b.png', true, 'the root alone'],
    ['…/a/b.png', 'a/b.png', false, 'a relative path, which no elision stands for'],
    ['…/a/b.png', '/x/a/b.pnh', false, 'one character past the elision'],
    ['…/a', '/x/a/b', false, 'a SUFFIX left off, which an elision may not take'],
    ['x…/a', 'x/y/a', false, 'an ellipsis inside a token, which is not an elision'],
    ['…/b c', '/a b/b c', false, 'a prefix with a space in it, which no token has'],
  ];
  for (const [page, tool, want, what] of elisionPairs) {
    if (docsQuoteSameLine(page, tool) !== want) elisionProbes.push(`"${page}" against "${tool}" (${what}) — ${want ? 'did not match' : 'matched'}`);
  }
  let elisionPlanted = 0;
  const elisionOn: string[] = [];
  for (const entry of scan.verified) {
    const file = entry.where.slice(0, entry.where.lastIndexOf(':'));
    const line = Number(entry.where.slice(entry.where.lastIndexOf(':') + 1));
    const text = docs.get(file) ?? '';
    const block = galleryBlocks(text).find((candidate) => candidate.line === line);
    if (block === undefined) continue;
    const keyed = entry.anchor === 'header' ? 2 : 1;
    // Past the keyed lines, so the plant leaves the block compared: the
    // elided line a header block is keyed on is the one DQ03's adrift plant
    // already answers for.
    const carrying = block.lines.map((one, i) => (one.trim() === '' ? -1 : i)).filter((i) => i >= 0);
    const at = carrying.slice(keyed).reverse().find((i) => /(?:^|\s)…\/./.test(block.lines[i])) ?? -1;
    if (at < 0) continue;
    const edited = [...block.lines];
    const elided = /(^|\s)…\/(?=.)/.exec(edited[at]);
    if (elided === null) continue;
    const cut = elided.index + elided[1].length + 2;
    const was = edited[at][cut];
    edited[at] = `${edited[at].slice(0, cut)}${was === 'x' ? 'y' : 'x'}${edited[at].slice(cut + 1)}`;
    elisionPlanted++;
    elisionOn.push(entry.where);
    const after = rescan(withText(file, docsQuotePlant(text, block, edited)));
    if (after.verified.some((candidate) => candidate.where === entry.where)) {
      elisionProbes.push(`${entry.where}: one character after the elision on line ${at + 1} changed, and the block still reproduces`);
    } else if (!after.faults.some((fault) => fault.startsWith(`${entry.where}  `))) {
      elisionProbes.push(`${entry.where}: one character after the elision on line ${at + 1} changed, and nothing faulted`);
    }
  }
  if (elisionPlanted === 0) elisionProbes.push('no verified block carries an elided path past its keyed lines, so the near miss was never planted');
  const elisionHeld = elisionProbes.length === 0;
  say(
    'DQ08_AN_ELIDED_PATH_MATCHES_AN_ABSOLUTE_PREFIX_AND_A_ONE_CHARACTER_MISS_AFTER_IT_FAULTS',
    elisionHeld,
    probeDetail(
      elisionHeld,
      elisionProbes,
      `${elisionPairs.length} pair(s) state the rule — ${elisionPairs.map(([, , want, what]) => `${want ? 'matches' : 'refuses'} ${what}`).join('; ')} — ` +
        `and the near miss was planted on ${elisionPlanted} verified block(s), each leaving the verified set and faulting: ${elisionOn.join(', ')}`,
      (count) => `${count} of the elision checks did not answer:`,
    ),
    'issue #887: `pose`, `render` and `build` print the absolute paths they resolved and a page can only write ' +
      '`…/`, so without this rule an exact comparison could never equal a block that states a path. The rule is ' +
      'the narrowest that lets those compare — a token-leading elision, standing for whole leading components of an ' +
      'absolute path — and the near miss is what keeps it from being a loosening: a character wrong after the ' +
      'elision is wrong',
  );
}
