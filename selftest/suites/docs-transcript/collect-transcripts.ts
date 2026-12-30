import { ROOT } from '../../support/root.ts';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import {
  docsQuoteWorkingCopy,
  docsQuoteCommands,
  docsQuoteLooksLikePath,
  docsQuoteIgnored,
  docsQuotePool,
} from './commands.ts';
import {
  transcriptRunsFor,
  TRANSCRIPT_GUTTER,
  transcriptRecordHeads,
  galleryBlocks,
  type TranscriptRun,
} from '../../support/transcript-readers.ts';
import { harnessTemp } from '../../support/harness-temp.ts';
import { type DocsQuoteCommand } from './anchors.ts';
import { docsQuoteIsSetup, docsQuoteSetupWords, docsQuoteOverlayPool } from './overlay.ts';
import { scanDocsQuotes } from './scan.ts';
import { sealedSubtrees } from '../../support/doc-text.ts';

export type Say = (name: string, ok: boolean, detail: string, why: string) => void;

export function collectTranscripts() {
  const root = ROOT;
  const listed = spawnSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'buffer', maxBuffer: 256 * 1024 * 1024 });
  const treeFault =
    listed.error !== undefined || listed.status !== 0
      ? `git could not list the tracked files (${listed.error?.message ?? `exit ${String(listed.status)}: ${listed.stderr.toString('utf8').trim()}`})`
      : null;
  const docs = new Map<string, string>();
  if (treeFault === null) {
    for (const path of listed.stdout.toString('utf8').split('\u0000')) {
      if (path.endsWith('.md') && !path.startsWith('gallery/') && existsSync(join(root, path))) {
        docs.set(path, readFileSync(join(root, path), 'utf8'));
      }
    }
  }

  // Bracket everything that runs a subprocess: nothing this suite does may
  // reach the checkout, and that is measured rather than asserted.
  const copyBefore = docsQuoteWorkingCopy(root);

  // --- the vocabulary, from runs of the gallery's own stated commands -------
  const galleryRoot = join(root, 'gallery');
  const vocabulary = new Set<string>();
  const heads = new Set<string>();
  let galleryRuns = 0;
  let galleryExamples = 0;
  if (existsSync(galleryRoot)) {
    for (const example of readdirSync(galleryRoot).sort()) {
      const readmePath = join(galleryRoot, example, 'README.md');
      if (!existsSync(readmePath) || !existsSync(join(galleryRoot, example, 'rig.json'))) continue;
      const readme = readFileSync(readmePath, 'utf8');
      if (!new RegExp(`bun cli\\.ts build[^\\n]*--rig gallery/${example}/rig\\.json`).test(readme)) continue;
      galleryExamples++;
      const runs = transcriptRunsFor(example, readme, mkdtempSync(join(harnessTemp(), `rigc-docsquote-${example}-`)));
      galleryRuns += runs.length;
      for (const run of runs) {
        for (const line of run.lines) {
          const tag = TRANSCRIPT_GUTTER.exec(line);
          if (tag !== null) vocabulary.add(tag[1]);
        }
        for (const head of transcriptRecordHeads(run.lines)) heads.add(head);
      }
    }
  }

  // --- each document's own pool ---------------------------------------------
  const commandsBy = new Map<string, DocsQuoteCommand[]>();
  const absent = new Set<string>();
  // A page with a setup fence is run in an overlay (issue #887), where a path
  // absent from the checkout may be one its setup writes — so EVERY absent path
  // its commands name is asked about, not only the first, because the first
  // may turn out to exist once the setup has run.
  const overlaid = new Set([...docs].filter(([, text]) => galleryBlocks(text).some((block) => docsQuoteIsSetup(block.info))).map(([file]) => file));
  for (const [file, text] of docs) {
    const commands = docsQuoteCommands(file, text, root);
    for (const command of commands) if (command.kind === 'absent' && command.reason !== null) absent.add(command.reason);
    if (overlaid.has(file)) {
      for (const word of docsQuoteSetupWords(text)) if (!existsSync(join(root, word))) absent.add(word);
      for (const command of commands) {
        for (const word of command.argv.slice(1)) {
          if (word.startsWith('-') || /^[/~]|[<>'"…]/.test(word) || !docsQuoteLooksLikePath(word)) continue;
          if (!existsSync(join(root, word))) absent.add(word);
        }
      }
    }
    commandsBy.set(file, commands);
  }
  const asked = docsQuoteIgnored([...absent], root);
  for (const commands of commandsBy.values()) {
    for (const command of commands) {
      if (command.kind !== 'absent' || command.reason === null) continue;
      const path = command.reason;
      command.hole = asked.ignored.has(path);
      command.kind = command.hole ? 'untracked' : 'absent';
      command.reason = command.hole
        ? `it reads \`${path}\`, which this repository generates or fetches rather than tracking`
        : `it reads \`${path}\`, which the repository does not carry`;
    }
  }

  const roundDir = mkdtempSync(join(harnessTemp(), 'rigc-docsquote-round-'));
  const memo = new Map<string, { run: TranscriptRun; out: string | null }>();
  const runsBy = new Map<string, TranscriptRun[]>();
  const setupRefusals: string[] = [];
  const setupRan: string[] = [];
  for (const [file, commands] of commandsBy) {
    if (!overlaid.has(file)) {
      runsBy.set(file, docsQuotePool(commands, roundDir, memo));
      continue;
    }
    const pool = docsQuoteOverlayPool(file, docs.get(file) ?? '', commands, roundDir, root, memo, asked.ignored);
    runsBy.set(file, pool.runs);
    setupRefusals.push(...pool.refusals);
    setupRan.push(...pool.ran);
  }

  const copyAfter = docsQuoteWorkingCopy(root);

  const scan = scanDocsQuotes(docs, vocabulary, heads, commandsBy, runsBy);
  const stated = [...commandsBy.values()].reduce((n, commands) => n + commands.length, 0);
  const outOfReach = [...commandsBy.values()].flat().filter((command) => command.reason !== null);
  // By KIND rather than one sentence each: most of the invocations this tree
  // states fall out of it, and spelling them all out here would bury the
  // per-block reasons the floor exists for. A kind that stops being taken shows
  // up as a zero, which is the property a list of sentences would not have had
  // either. ⚠️ The count that stood in this sentence was wrong under both
  // readings it could have had — the run prints one figure with the corpus and
  // a larger one without — so the claim is kept and the number is the run's.
  const byKind = new Map<string, number>();
  for (const command of outOfReach) byKind.set(command.kind ?? '?', (byKind.get(command.kind ?? '?') ?? 0) + 1);
  // The ones that could have changed a verdict are named, and those are the
  // ones on a page that holds an anchored block.
  const pages = [...docs.keys()].filter((file) =>
    [...scan.verified, ...scan.declared, ...scan.holes, ...scan.unreachable].some((entry) => entry.where.startsWith(`${file}:`)),
  );
  const reachable = scan.verified.length + scan.holes.length;
  const sealed = sealedSubtrees(docs);

  return {
    treeFault,
    asked,
    setupRefusals,
    copyBefore,
    copyAfter,
    scan,
    docs,
    galleryExamples,
    galleryRuns,
    vocabulary,
    heads,
    stated,
    memo,
    sealed,
    setupRan,
    overlaid,
    outOfReach,
    byKind,
    pages,
    reachable,
    commandsBy,
    runsBy,
    root,
    listed,
  };
}
