import {
  type DocsQuoteCommand,
  type DocsQuoteScan,
  docsQuoteHeaderAnchored,
  docsQuoteTranscriptShape,
  type DocsQuoteBlock,
  docsAnchorRules,
} from './anchors.ts';
import {
  type TranscriptRun,
  galleryBlocks,
  transcriptBody,
  TRANSCRIPT_BLOCK_TAG,
  transcriptHeadAnchored,
  TRANSCRIPT_SECTION_RULE,
  nearestPrintedLine,
  DECLARATION_LEAD,
} from '../../support/transcript-readers.ts';
import { sealedSubtrees, TRANSCRIPT_REASON_MIN } from '../../support/doc-text.ts';
import { docsQuoteWindow } from './windows.ts';
import { floorProbes } from '../../support/floor-probes.ts';

/**
 * Every block, and its verdict — the whole of what `DQ01` reports and `DQ02`
 * and `DQ03` read.
 *
 * Takes the pool rather than making one, so the plants below rescan seventy
 * times and add not one subprocess.
 */
export function scanDocsQuotes(
  docs: Map<string, string>,
  vocabulary: Set<string>,
  heads: Set<string>,
  commandsBy: Map<string, DocsQuoteCommand[]>,
  runsBy: Map<string, TranscriptRun[]>,
): DocsQuoteScan {
  const scan: DocsQuoteScan = {
    found: 0,
    byTag: 0,
    byHead: 0,
    byRule: 0,
    byHeader: 0,
    byDeclared: 0,
    byShape: 0,
    verified: [],
    declared: [],
    holes: [],
    unreachable: [],
    excluded: [],
    faults: [],
  };
  const sealed = sealedSubtrees(docs);
  scan.faults.push(...sealed.faults);
  for (const [file, text] of docs) {
    if (file.startsWith('gallery/')) continue;
    const commands = commandsBy.get(file) ?? [];
    const runs = runsBy.get(file) ?? [];
    // A HOLE is a document whose pool is empty BECAUSE the tree does not carry
    // what its commands read — never a document whose commands simply failed.
    const hole = runs.length === 0 && commands.some((command) => command.hole);
    for (const block of galleryBlocks(text)) {
      if (block.info !== '') continue;
      const body = transcriptBody(block.lines);
      if (body.length === 0) continue;
      const tag = TRANSCRIPT_BLOCK_TAG.exec(body[0]);
      const byTag = tag !== null && vocabulary.has(tag[1]);
      const byHead = !byTag && transcriptHeadAnchored(body, heads);
      const byRule = !byTag && !byHead && TRANSCRIPT_SECTION_RULE.test(body[0]);
      const byHeader = !byTag && !byHead && !byRule && docsQuoteHeaderAnchored(body);
      const shape =
        !byTag && !byHead && !byRule && !byHeader && block.declared === null ? docsQuoteTranscriptShape(body) : null;
      if (!byTag && !byHead && !byRule && !byHeader && block.declared === null && shape === null) continue;
      const at = `${file}:${block.line}`;
      const seal = sealed.prefixes.find((entry) => entry.prefix !== '' && file.startsWith(entry.prefix));
      if (seal !== undefined) {
        scan.excluded.push({ where: at, sealedBy: seal.where });
        continue;
      }
      scan.found++;
      // 🔒 Counted and never compared (issue #887): no rule anchored it, so
      // laying a run against it would be anchoring on its content. What it may
      // not do any more is leave the population in silence.
      if (shape !== null) {
        scan.byShape++;
        scan.unreachable.push({
          where: at,
          why:
            `it opens on ${shape}, and no anchor rule reaches it — no tag, record head, section rule or report ` +
            'header this gate knows names its first line, so no run was laid against it',
          compared: false,
        });
        continue;
      }
      const anchor: DocsQuoteBlock['anchor'] = byTag
        ? 'tag'
        : byHead
          ? 'head'
          : byRule
            ? 'rule'
            : byHeader
              ? 'header'
              : 'declared';
      if (byTag) scan.byTag++;
      else if (byHead) scan.byHead++;
      else if (byRule) scan.byRule++;
      else if (byHeader) scan.byHeader++;
      else scan.byDeclared++;

      const best = docsQuoteWindow(body, runs);
      const reproduces = best !== null && best.shared === body.length;
      // 🔒 **The one value that decides both the printed reason and the fault**,
      // because the fault rule below may reach exactly the blocks this run
      // COMPARED and no others. A block whose first line no run prints was never
      // compared — nothing was measured against it, so "it does not reproduce"
      // is not a finding about the block, it is a statement about the pool — and
      // faulting those would demand a repair of twelve illustrations on the
      // gate's first act, which is the outcome issue #468 spent a whole card
      // refusing. ⭐ Deriving the reason FROM this object rather than beside it
      // is what stops the scope drifting: there is no second expression to
      // disagree with, so a block the report calls "printed by no command" can
      // never be one the fault list names.
      // 🔒 **Sliced from where the two lines FIRST differ, for the reason the
      // `nearestPrintedLine` branch below already carries and this one did
      // not.** Two prefixes of a fixed width name the divergence only while it
      // falls inside them: every `bench` section-mean line in `docs/LADDER.md`
      // is past a hundred characters, so a one-digit drift in it printed the
      // SAME sixty-four characters twice and left a reader with a line number
      // and nothing else (issue #538). Measured on a planted `animations=0.936`
      // → `0.937` before this was written.
      // 🔒 **A report header says which verb printed the block and nothing
      // about which RUN** (issue #887), so for a block the header rule found,
      // "a stated command prints its first line" means the line under the
      // header. Measured before this clause existed: `docs/INGEST.md`'s
      // `rigc diff` block — whose own command reads a directory no stated
      // command writes — was compared against the page's OTHER `diff`,
      // diverged on the candidate path at line 2, and faulted as a stale quote
      // it is not.
      const comparedFrom = anchor === 'header' ? 2 : 1;
      const divergence =
        !reproduces && runs.length > 0 && best !== null && best.shared >= comparedFrom
          ? ((): { command: string; at: number; of: number; agree: number; page: string; tool: string } => {
              const page = body[best.shared].trim();
              const tool = best.window[best.shared].trim();
              let agree = 0;
              while (agree < page.length && agree < tool.length && page[agree] === tool[agree]) agree++;
              return {
                command: best.command,
                at: best.shared + 1,
                of: body.length,
                agree,
                page: page.slice(agree, agree + 64),
                tool: tool.slice(agree, agree + 64),
              };
            })()
          : null;
      if (block.declared !== null) {
        if (block.declared.length < TRANSCRIPT_REASON_MIN) {
          scan.faults.push(
            `${at}  declares itself a transcript no run reproduces and gives no reason for it ` +
              `("${block.declared}"): a marker is an as-of annotation, so it has to say as of what`,
          );
        } else if (reproduces) {
          scan.faults.push(
            `${at}  is declared unreproducible ("${block.declared}") and \`${best?.command ?? ''}\` prints it ` +
              'verbatim — a declaration is the escape for a block the tool cannot print, not a way to stop ' +
              'checking one it can',
          );
        } else {
          scan.declared.push({ where: at, reason: block.declared, compared: divergence !== null });
        }
        continue;
      }
      if (reproduces) {
        scan.verified.push({ where: at, command: best?.command ?? '', lines: body.length, anchor });
        continue;
      }
      if (hole) {
        scan.holes.push({
          where: at,
          anchor,
          why:
            `no command \`${file}\` states could run here — ` +
            commands
              .filter((command) => command.hole)
              .map((command) => `\`${command.text.slice(0, 60)}\`: ${command.reason ?? ''}`)
              .join('; '),
        });
        continue;
      }
      const near = runs.length === 0 ? null : nearestPrintedLine(body[0].trimStart(), runs);
      const why =
        divergence !== null
          ? `line ${divergence.at} of ${divergence.of} agrees for ${divergence.agree} character(s), and then ` +
            `the page reads "${divergence.page}" where \`${divergence.command.slice(0, 44)}\` prints ` +
            `"${divergence.tool}"`
          : runs.length === 0
            ? `no command \`${file}\` states can be run here, so nothing in this repository prints it`
            : `its first line is printed by no command this page states` +
              (near === null
                ? `: "${body[0].trim().slice(0, 96)}"`
                : (():
                    string => {
                    // 🔒 Where they FIRST differ, not the first 72 characters
                    // of each. The nearest line usually shares a long prefix
                    // — `MESH  head  authored 25 vertices …` against the same
                    // line with one figure moved — so two truncations print
                    // the same text and name nothing. The first `MESH` plant
                    // below produced exactly that before this branch existed.
                    const want = body[0].trim();
                    let shared = 0;
                    while (shared < want.length && shared < near.line.length && want[shared] === near.line[shared]) shared++;
                    return (
                      `; the closest \`${near.command.slice(0, 44)}\` prints agrees for ${shared} character(s), ` +
                      `and then the page reads "${want.slice(shared, shared + 60)}" where the tool prints ` +
                      `"${near.line.slice(shared, shared + 60)}"`
                    );
                  })());
      // 🔒 **`GT02`'s rule, and the whole of what scopes it is the line above.**
      // Anchored, compared and diverging, with no declaration ⇒ a fault. The
      // block still goes into `unreachable` beside it, because the fault says
      // the tree is wrong and the coverage line says what this run measured, and
      // those are two different reports of one fact rather than two facts.
      if (divergence !== null) {
        scan.faults.push(
          `${at}  ${why} — and no \`${DECLARATION_LEAD}\` line stands above the fence. A block whose first ` +
            'line a stated command DOES print was compared, so a divergence in it is either a stale quote to ' +
            're-take from the run or an abridgement to declare, and it may not be neither',
        );
      }
      scan.unreachable.push({ where: at, why, compared: divergence !== null });
    }
  }
  // 🔒 The seal's own floor, raised here rather than beside the call so a
  // rescan sees it: a marker that excludes nothing is a fault, not a no-op.
  // Without it the line would go on reading as an exclusion long after the
  // thing it excluded had moved, which is the shape every marker in this family
  // is floored against.
  for (const entry of sealed.prefixes) {
    if (entry.prefix === '') {
      scan.faults.push(
        `${entry.where}  seals the directory it sits in, and that is the repository root — a marker takes a ` +
          'SUBTREE out of this gate, never the whole tree',
      );
      continue;
    }
    if (scan.excluded.some((block) => block.sealedBy === entry.where)) continue;
    scan.faults.push(
      `${entry.where}  seals \`${entry.prefix}\` and no anchored block is in it, so the marker excludes nothing ` +
        'and would go on reading as an exclusion after the thing it excluded had gone',
    );
  }
  return scan;
}

/**
 * The floor on what a run REACHED — one row per anchor rule, never one on their
 * sum (issue #510).
 *
 * 🔒 **Why a bound and not a figure.** A block that stops reproducing while it
 * keeps its anchor faults in `DQ02` by name. What leaves silently is a block
 * whose own FIRST LINE drifts: it loses its anchor, nothing is laid against it,
 * and it falls out of this scan without a word. That departure is seen by a
 * floor or by nothing, and a floor written as a number is the one thing it
 * cannot be — the number would have to come off the run it bounds, which is the
 * check agreeing with itself, and a hand-kept one drifts under the tree the way
 * this comment's own predecessor did. So what is stated is a claim about the
 * population instead: **each anchor rule still reaches something.**
 *
 * ⭐ **`verified + hole` and never `verified` alone**, which is the clause that
 * makes a corpus-less machine honest rather than lenient. A missing corpus moves
 * a block between those two lists and changes neither its anchor nor this
 * count. ⚠️ Measured rather than assumed, because the two are NOT the same
 * population: on a run with the corpus every reachable block reproduces, and on
 * one without it the section-rule row reaches exactly one block and that block
 * is a HOLE — so the same rows over `verified` alone would report a rule
 * reaching nothing on a fresh clone, and the tightest floor here would be the
 * first to be lowered until it caught nothing.
 *
 * ⚠️ **What this narrows and what it still cannot see.** One floor on the sum
 * could be held by any block arriving anywhere; these are held only by a block
 * arriving under the SAME rule. That is narrower and it is not closed: a rule
 * reaching several blocks still hides one of them leaving. Closing it needs a
 * comparison against something that is not this run, which nothing in the tree
 * supplies — see the removal check in `.github/workflows/squash-text.yml`, which is that
 * comparison for a neighbouring population and lives outside the suite for
 * exactly the reason it cannot be built inside one.
 */
export function docsQuoteReachFloors(scan: DocsQuoteScan): string[] {
  return floorProbes(
    docsAnchorRules().map((rule) => {
      const reproduced = scan.verified.filter((entry) => entry.anchor === rule).length;
      const holes = scan.holes.filter((entry) => entry.anchor === rule).length;
      return [
        reproduced + holes,
        1,
        `the ${rule} anchor reaches ${reproduced + holes} block(s) — ${reproduced} reproducing and ${holes} a HOLE`,
      ] as const;
    }),
    'so this rule found blocks and a run could be laid against none of them, which is the state a block leaving ' +
      'the scan silently arrives at',
  );
}
