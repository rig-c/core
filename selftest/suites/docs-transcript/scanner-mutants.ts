import {
  type GalleryBlock,
  transcriptIndent,
  transcriptAnchorField,
  galleryBlocks,
  TRANSCRIPT_PLANTS,
  DECLARATION_LEAD,
  transcriptWithoutItsAnchor,
  TRANSCRIPT_DECLARATION_LOOKBACK,
  TRANSCRIPT_DECLARATION,
} from '../../support/transcript-readers.ts';
import { type DocsQuoteScan } from './anchors.ts';
import { scanDocsQuotes } from './scan.ts';
import { raisedBy } from '../../support/plant-faults.ts';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { harnessTemp } from '../../support/harness-temp.ts';
import { spawnSync } from 'node:child_process';
import { docsQuoteWorkingCopy } from './commands.ts';
import { sealedSubtreeLead } from '../../support/doc-text.ts';
import { type Say, type collectTranscripts } from './collect-transcripts.ts';

/** Splice an edited block body back into the document text it came from. */
export function docsQuotePlant(text: string, block: GalleryBlock, edited: string[]): string {
  const raw = text.split('\n');
  return [...raw.slice(0, block.line), ...edited, ...raw.slice(block.line + block.lines.length)].join('\n');
}

/** The first `count` lines of a block that carry anything — what a comparison is keyed on. */
function docsQuoteKeyLines(lines: readonly string[], count: number): string {
  return lines
    .filter((line) => line.trim() !== '')
    .slice(0, count)
    .join('\n');
}


/**
 * Keep the block's ANCHOR and make its first line one no run prints.
 *
 * ⛔ The opposite requirement to the declaration-removal plant, and the reason
 * the fault rule can be said to be scoped rather than merely observed to be:
 * this leaves the block in the population, in the same anchor class, and takes
 * away the only thing that makes it comparable. Twelve blocks in `docs/` are in
 * exactly that state today — illustrations whose first line is theirs and not
 * the tool's — and if the rule reached them the gate's first act would be
 * demanding twelve document repairs, which is the outcome issue #468 refused.
 * So this plant has to leave the block UNREACHABLE and fault NOTHING.
 *
 * ⭐ Structural, no literal: the anchor is the first field, whatever it is, and
 * everything after it becomes a sentence rigc has no printer for. Both rules
 * read the first field only (`transcriptAnchorField`), and the head rule also
 * reads the indent of the line below, which this does not touch.
 */
function docsQuoteFirstLineAdrift(lines: readonly string[]): string[] | null {
  const first = lines.findIndex((line) => line.trim() !== '');
  if (first < 0) return null;
  const line = lines[first];
  const keep = transcriptIndent(line) + transcriptAnchorField(line).length;
  const next = [...lines];
  next[first] = `${line.slice(0, keep)}  a line this tool has no printer for`;
  return next;
}

export function scannerMutants(say: Say, transcripts: ReturnType<typeof collectTranscripts>) {
  const { vocabulary, heads, commandsBy, runsBy, docs, scan, sealed, pages } = transcripts;

  // --- DQ03: the scanner against the ways a quoted transcript goes stale ----
  //
  // Red-first, `GT03`'s shape, on every block `DQ02` verifies rather than on one
  // chosen by hand. Three plants have to take a block OUT of the verified set
  // and name where it diverged; two have to FAULT; and the last has to fault
  // NOTHING, because a block that stops being anchored does not go red, it goes
  // quiet — which is the whole of what `DQ01`'s floor is for.
  //
  // 🔒 **Since issue #482 the fault rule needs its own pair, and the pair is the
  // whole of what makes "class B only" a claim rather than a hope.**
  //
  //  - **Taking a declaration off a COMPARED block has to go red** — that is the
  //    rule firing, and it is the one direction a declaration that quietly
  //    stopped being needed would hide. Taking one off a block this run could
  //    not reach has to change nothing, and the two are told apart by the flag
  //    the scan already carries rather than by a list here.
  //  - **A first line adrift has to stay quiet.** The block keeps its anchor and
  //    its place in the population and loses only its comparability, which is
  //    the state twelve `docs/` blocks are in for real. If the rule reached
  //    them the gate would open by demanding twelve document repairs.
  //  - And the three content plants get a clause they did not have: **a plant
  //    that leaves the first line alone cannot have cost the block its anchor**,
  //    so the scan compared it and the divergence has to be a fault. That test
  //    reads the plant's own edit rather than the scanner's verdict, which is
  //    what keeps it from being the check agreeing with itself.
  const misses: string[] = [];
  let planted = 0;
  let silenced = 0;
  let unplantable = 0;
  let adrift = 0;
  let pulled = 0;
  const rescan = (edited: Map<string, string>): DocsQuoteScan =>
    scanDocsQuotes(edited, vocabulary, heads, commandsBy, runsBy);
  const withText = (file: string, text: string): Map<string, string> => {
    const edited = new Map(docs);
    edited.set(file, text);
    return edited;
  };
  for (const entry of scan.verified) {
    const file = entry.where.slice(0, entry.where.lastIndexOf(':'));
    const line = Number(entry.where.slice(entry.where.lastIndexOf(':') + 1));
    const text = docs.get(file) ?? '';
    const block = galleryBlocks(text).find((candidate) => candidate.line === line);
    if (block === undefined) {
      misses.push(`${entry.where}: the verified block could not be found again to plant on`);
      continue;
    }
    for (const { name, plant } of TRANSCRIPT_PLANTS) {
      const edited = plant(block.lines);
      if (edited === null) continue;
      planted++;
      const after = rescan(withText(file, docsQuotePlant(text, block, edited)));
      const stillVerified = after.verified.some((candidate) => candidate.where === entry.where);
      const named = after.unreachable.find((candidate) => candidate.where === entry.where);
      if (stillVerified || named === undefined) {
        misses.push(
          `${entry.where}: ${name} — ${stillVerified ? 'still verified' : 'left the verified set without being named as unreachable'}`,
        );
      }
      // 🔒 Read off the PLANT rather than off the scan: an edit that did not
      // touch the first line left both anchor rules exactly as they were, so
      // this block was compared and the fault rule owes it a fault by name.
      // ⚠️ For a block the header rule found, the lines a comparison is keyed on
      // are the header AND the line under it (issue #887), so "left alone"
      // means both of them: dropping the line under a header takes the block
      // out of the compared set, which is the scope that rule is built with.
      const keyed = entry.anchor === 'header' ? 2 : 1;
      if (docsQuoteKeyLines(edited, keyed) === docsQuoteKeyLines(block.lines, keyed)) {
        if (!after.faults.some((fault) => fault.startsWith(`${entry.where}  `))) {
          misses.push(
            `${entry.where}: ${name} — the first line was left alone, so the block kept its anchor and was ` +
              'compared, and the divergence did not fault',
          );
        }
      }
    }
    // The anchor is kept and the comparability is taken away: unreachable, and
    // silent. This is the state the twelve illustrations are in.
    const wandered = docsQuoteFirstLineAdrift(block.lines);
    if (wandered === null) {
      misses.push(`${entry.where}: the block had no line to send its first one adrift`);
    } else {
      planted++;
      adrift++;
      const after = rescan(withText(file, docsQuotePlant(text, block, wandered)));
      const named = after.unreachable.find((candidate) => candidate.where === entry.where);
      // ⚠️ Against the unplanted scan's faults, not against zero. The claim is
      // about what THIS EDIT raises, and the two are the same number only on a
      // clean tree: measured on a run where one declaration had been pulled by
      // hand, an absolute clause reported all six of these plants broken when
      // every one of them had behaved.
      const raised = after.faults.filter((fault) => !scan.faults.includes(fault));
      if (after.found !== scan.found || named === undefined || raised.length !== 0) {
        misses.push(
          `${entry.where}: its first line sent adrift — the population went ${scan.found} -> ${after.found}, ` +
            `the block was ${named === undefined ? 'not named as unreachable' : 'named as unreachable'}, and ` +
            `${raised.length} new fault(s) were raised where none may be${raised.length === 0 ? '' : `: ${raised[0].slice(0, 120)}`}`,
        );
      }
    }
    // The declaration is not a way to switch the gate off.
    for (const [name, marker] of [
      ['declared while still reproducing', `${DECLARATION_LEAD} lifted out of a run that does not print it`],
      ['declared with no reason', DECLARATION_LEAD],
    ] as const) {
      const lines = text.split('\n');
      lines.splice(line - 1, 0, marker);
      planted++;
      const out = rescan(withText(file, lines.join('\n')));
      // ⚠️ Did THIS BLOCK fault — not "did anything fault" (issue #491). This
      // rescan covers every tracked page, so one stale block or one bad marker
      // anywhere in the tree satisfied the absolute form whatever the marker
      // did. Measured with both markers replaced by a blank line and a
      // sealed-subtree marker planted over the repository root to leave one
      // standing fault: the absolute form printed PASS over twelve markers
      // that faulted nothing, and this form names all twelve.
      //
      // 🔒 Attribution rather than subtracting the unplanted faults, because
      // the marker goes in ABOVE the fence: everything below it in this page
      // answers to a different line, so a standing fault there comes back as a
      // different string and a subtraction reads it as newly raised. The
      // block's own name moves by exactly the one line inserted.
      if (raisedBy(out.faults, { at: `${file}:${line + 1}  ` }).length === 0) {
        misses.push(`${entry.where}: ${name} — not faulted`);
      }
    }
    // And the silent one: no anchor, no candidate, no fault — only the floor.
    const unanchored = transcriptWithoutItsAnchor(block.lines);
    if (unanchored === null) {
      unplantable++;
      continue;
    }
    const after = rescan(withText(file, docsQuotePlant(text, block, unanchored)));
    // ⚠️ Against the unplanted scan's faults, not against zero — issue #486,
    // the same correction the adrift plant above already carries. "Quiet" is a
    // claim about what THIS EDIT raises, and a fault standing anywhere else in
    // the tree is not this plant's doing; the two are the same number only
    // while the whole suite is green, which is the one run this clause is not
    // for. Measured on a doubly-planted run — a sealed marker planted over the
    // repository root in `CONTRIBUTING.md` to leave one standing fault, and
    // then this plant on top of it: the absolute form reported
    // `6 unanchored block(s) did not drop out of the scan cleanly` when all six
    // had gone quiet, and this form reports none.
    const raisedByPlant = after.faults.filter((fault) => !scan.faults.includes(fault));
    if (after.found !== scan.found - 1 || raisedByPlant.length !== 0) silenced++;
  }

  // --- the declaration, taken off the blocks that carry one ------------------
  //
  // 🔒 The fault rule's own red-first, from the direction a real regression
  // comes from: somebody re-takes a quote, the marker above it stops being
  // true, and nothing in the tree notices. Two-sided on the flag the scan
  // carries — a declaration over a COMPARED block is holding a fault down and
  // has to go red when it goes; one over a block this run cannot reach is
  // holding nothing and has to change nothing.
  //
  // ⚠️ Deleting a line moves the fence up one, so the block answers to a
  // different name in the rescan. Computed rather than assumed: reading the old
  // name back would find nothing and pass this by reporting a miss it could not
  // explain.
  for (const entry of scan.declared) {
    const file = entry.where.slice(0, entry.where.lastIndexOf(':'));
    const line = Number(entry.where.slice(entry.where.lastIndexOf(':') + 1));
    const lines = (docs.get(file) ?? '').split('\n');
    let marker = -1;
    for (let k = line - 2; k >= 0 && k >= line - 2 - TRANSCRIPT_DECLARATION_LOOKBACK; k--) {
      if (TRANSCRIPT_DECLARATION.test(lines[k])) {
        marker = k;
        break;
      }
    }
    if (marker < 0) {
      misses.push(`${entry.where}: the declaration this block is declared by could not be found again to take off`);
      continue;
    }
    planted++;
    pulled++;
    const moved = `${file}:${line - 1}`;
    const after = rescan(withText(file, [...lines.slice(0, marker), ...lines.slice(marker + 1)].join('\n')));
    const faulted = after.faults.filter((fault) => fault.startsWith(`${moved}  `));
    if (entry.compared && faulted.length === 0) {
      misses.push(
        `${entry.where}: its declaration taken off — the block was compared against a run and diverges, so it ` +
          `must fault as ${moved}, and ${after.faults.length} fault(s) were raised naming none of it`,
      );
    }
    if (!entry.compared && faulted.length > 0) {
      misses.push(
        `${entry.where}: its declaration taken off — nothing here compared this block, so taking the marker off ` +
          `may change no verdict, and it faulted: ${faulted[0].slice(0, 120)}`,
      );
    }
  }

  // --- the working-copy bracket, shown firing somewhere it is safe to fire --
  //
  // ⭐ Two-sided on a throwaway repository, because the one place this clause
  // must never be demonstrated is the repository it protects: a probe that
  // proved the guard by dirtying the checkout would be the defect committed by
  // the check against it. Same function, same git, a directory nothing else
  // reads.
  {
    const probe = mkdtempSync(join(harnessTemp(), 'rigc-docsquote-probe-'));
    try {
      writeFileSync(join(probe, 'kept.txt'), 'a file the round leaves alone\n');
      spawnSync('git', ['init', '-q', probe], { encoding: 'utf8' });
      const clean = docsQuoteWorkingCopy(probe);
      planted++;
      if (docsQuoteWorkingCopy(probe) !== clean) {
        misses.push('the working-copy bracket reported a change over a directory nothing touched');
      }
      writeFileSync(join(probe, 'written-by-a-command.json'), '{}\n');
      planted++;
      if (docsQuoteWorkingCopy(probe) === clean) {
        misses.push('the working-copy bracket did not see a file a command wrote, so it would not see one here either');
      }
    } finally {
      rmSync(probe, { recursive: true, force: true });
    }
  }

  // --- and the sealed marker, held to the same bar ---------------------------
  //
  // ⭐ Two-sided, because the marker's danger is the opposite of a declaration's:
  // a declaration that stops being read makes a gate louder, and a SEAL that
  // stops being read makes it demand a repair #181 forbids — while a seal that
  // reads too widely makes it quiet. So: taking the marker off has to bring
  // exactly the excluded blocks back into the population and fault nothing;
  // stripping its reason has to fault; and moving it to a directory with no
  // anchored block in it has to fault as excluding nothing.
  const sealPlants: string[] = [];
  for (const entry of sealed.prefixes) {
    const file = entry.where.slice(0, entry.where.lastIndexOf(':'));
    const at = Number(entry.where.slice(entry.where.lastIndexOf(':') + 1));
    const text = docs.get(file) ?? '';
    const lines = text.split('\n');
    const mine = scan.excluded.filter((block) => block.sealedBy === entry.where).length;

    const removed = [...lines];
    removed.splice(at - 1, 1);
    planted++;
    const without = rescan(withText(file, removed.join('\n')));
    // ⚠️ Against the unplanted scan's faults, not against zero — issue #486,
    // and here the absolute form printed its own contradiction. On the
    // doubly-planted run above, with one standing fault in the tree, this
    // clause filed the real marker as a miss whose own sentence said the plant
    // had behaved: `taken off, the population moved from 22 to 23 where 23 was
    // the whole of what it sealed, and 1 fault(s) were raised`. The one fault
    // was the standing one, which this edit neither raised nor could have.
    const raisedByRemoval = raisedBy(without.faults, { was: scan.faults });
    if (without.found !== scan.found + mine || raisedByRemoval.length !== 0) {
      sealPlants.push(
        `${entry.where}: taken off, the population moved from ${scan.found} to ${without.found} where ` +
          `${scan.found + mine} was the whole of what it sealed, and ${raisedByRemoval.length} new fault(s) were raised`,
      );
    }

    const unreasoned = [...lines];
    unreasoned[at - 1] = sealedSubtreeLead();
    planted++;
    const bare = rescan(withText(file, unreasoned.join('\n')));
    // ⚠️ Did THIS MARKER fault — issue #491, the empty-seal clause below
    // already asks it this way. Stripping the reason rewrites one line in
    // place, so the marker keeps its name and the claim can be made about the
    // marker rather than about the tree.
    //
    // 🔒 And the unplanted faults come off as well, which the first run of the
    // repaired form is what found: a marker that is ALREADY faulting at its own
    // name satisfies attribution alone whatever this edit did, so a name is not
    // enough where the object being planted on can carry a fault of its own.
    // Nothing moves here, so subtracting by string is exact.
    if (raisedBy(bare.faults, { was: scan.faults, at: `${entry.where}  ` }).length === 0) {
      sealPlants.push(`${entry.where}: its reason stripped — not faulted`);
    }

    const buried = [...lines];
    buried.splice(at - 1, 1);
    buried.push(lines[at - 1]);
    planted++;
    const sunk = rescan(withText(file, buried.join('\n')));
    // ⚠️ Did THIS MARKER fault, at the line it was moved to — issue #491, and
    // here the absolute form was the worst of the three: moving the marker
    // UNSEALS its subtree, so every block it was holding out of the population
    // comes back and may fault on its own account. Those are the faults that
    // satisfied the old clause, and they are the ones that have nothing to do
    // with what this plant is about. The marker is lifted out and pushed onto
    // the end, so it answers to the last line of the page.
    const sunkAt = `${file}:${lines.length}`;
    if (raisedBy(sunk.faults, { was: scan.faults, at: `${sunkAt}  ` }).length === 0) {
      sealPlants.push(`${entry.where}: moved out of the header — not faulted`);
    }
  }
  // A marker over a directory this gate finds nothing in has to fault, and the
  // page it is planted on is picked off the run rather than named here: the
  // longest tracked page with no anchored block in it.
  {
    // ⚠️ The candidate is chosen by the marker's own reach — the DIRECTORY the
    // page sits in — and not by the page (issue #567). A marker seals
    // `dirname(path)` and everything below it, so the fault it has to raise is
    // "this PREFIX holds no anchored block"; picking the longest page that holds
    // none put the plant on `docs/SPEC_COVERAGE.md`, whose directory holds
    // several, and a legitimate marker faults nothing. The clause then reported
    // the plant as a miss — which is the honest direction, but it only reported
    // it because one page in another directory grew past it that day. A plant
    // whose validity depends on a length comparison is a plant that can stop
    // being one in silence.
    const sealsNothing = (file: string): boolean => {
      const dir = dirname(file);
      const prefix = dir === '.' ? '' : `${dir}/`;
      // The root is its own fault (a marker may not seal the whole tree), so a
      // page at the root can never be this plant's page.
      if (prefix === '') return false;
      return ![...pages, ...scan.excluded.map((block) => block.where)].some((where) => where.startsWith(prefix));
    };
    const idle = [...docs.keys()]
      .filter(sealsNothing)
      .sort((a, b) => (docs.get(b)?.length ?? 0) - (docs.get(a)?.length ?? 0))[0];
    planted++;
    if (idle === undefined) {
      sealPlants.push('no page without an anchored block was found, so the empty-seal clause was never exercised');
    } else {
      const lines = (docs.get(idle) ?? '').split('\n');
      // Immediately under the page's first line, which is where the marker's
      // own name comes from below: nothing standing can move ONTO that line,
      // because a splice here pushes everything at it downward.
      const below = 1;
      lines.splice(below, 0, `${sealedSubtreeLead()} a subtree with nothing in it, planted to watch the floor fire.`);
      const after = rescan(withText(idle, lines.join('\n')));
      // ⚠️ At the MARKER's name and against the unplanted scan (issue #506).
      // This read `startsWith(idle)` and nothing else, so it asked whether the
      // page faulted rather than whether the marker did — and a page carrying a
      // fault of its own answered yes whatever the plant did. The comment
      // beside the seal plants above already claimed this clause asked the
      // stronger question; it asked it of the file.
      const fired = raisedBy(after.faults, { was: scan.faults, at: `${idle}:${below + 1}  ` });
      if (fired.length === 0) sealPlants.push(`${idle}: a marker over a subtree with no anchored block — not faulted`);
    }
  }

  // 🚨 The floor is DERIVED and it is a probe, not a conjunct — both halves of
  // that were paid for on the run this was written. A literal `planted >= 30`
  // was correct with the corpus on disk and red without it, because a block
  // that becomes a HOLE takes its five plants with it; and because the clause
  // sat in the verdict's boolean while the detail's ternary read only `misses`,
  // the FAIL printed the sentence that says everything is fine. That is the
  // CUR09/TY12 shape exactly, twice caught before and now a third time, so the
  // rule is the one that catch produced: a floor belongs in the probe list the
  // detail prints, and its number comes off the run.
  //
  // Two plants per verified block are unconditional (a figure bumped and a
  // suffix appended — dropping an interior line needs three lines), two more
  // are the declaration pair, one is the first line sent adrift, one belongs to
  // each declared block, three belong to each sealed marker, and three stand
  // alone: the empty seal and the working copy's two sides.
  const floor = scan.verified.length * 5 + scan.declared.length + sealed.prefixes.length * 3 + 3;
  const probes = [
    ...misses,
    ...sealPlants,
    ...(silenced === 0 ? [] : [`${silenced} unanchored block(s) did not drop out of the scan cleanly`]),
    ...(unplantable === 0 ? [] : [`${unplantable} verified block(s) had no anchor letter to take off`]),
    ...(adrift === scan.verified.length
      ? []
      : [
          `${adrift} of ${scan.verified.length} verified block(s) had their first line sent adrift, so the plant ` +
            'that has to keep the fault rule off the illustrations was not applied to all of them',
        ]),
    // 🔒 Not a floor on the number of declarations — that would go red the day
    // somebody re-takes a quote and needs one fewer, which is the tree getting
    // better. What has to hold is that each one that EXISTS was planted on.
    ...(pulled === scan.declared.length
      ? []
      : [
          `${pulled} of ${scan.declared.length} declared block(s) had their declaration taken off, so a marker ` +
            'this run trusts was never shown to be holding anything',
        ]),
    ...(planted >= floor
      ? []
      : [
          `only ${planted} edit(s) were planted where ${floor} is what ${scan.verified.length} verified ` +
            `block(s), ${scan.declared.length} declared block(s) and ${sealed.prefixes.length} sealed marker(s) ` +
            'owe, so a plant stopped being applied rather than stopped being caught',
        ]),
    ...(scan.verified.length > 1 ? [] : ['one block or none is verified, which is not a population to plant on']),
  ];
  say(
    'DQ03_THE_SCANNER_FAULTS_EVERY_WAY_A_QUOTED_DOCS_TRANSCRIPT_GOES_STALE',
    probes.length === 0,
    probes.length === 0
      ? `${planted} planted edit(s) over the ${scan.verified.length} verified block(s), the ` +
        `${scan.declared.length} declared block(s) and the ${sealed.prefixes.length} sealed marker(s) — a ` +
        'figure bumped, an interior line dropped, a suffix appended, each taking its block out of the verified ' +
        'set and naming the line it diverged at, and each of those that left the first line alone also ' +
        'FAULTING, because a block that kept its anchor was compared; a reproducing block declared away and a ' +
        'declaration with no reason, each faulted; the declaration taken off each of the ' +
        `${scan.declared.filter((entry) => entry.compared).length} compared declared block(s), faulting by ` +
        `name every time, and off the ${scan.declared.filter((entry) => !entry.compared).length} this run ` +
        'cannot reach, faulting nothing; a marker with its reason stripped, a marker moved out of its header ' +
        'and a marker over a subtree holding no anchored block, each faulted; the marker taken off entirely, ' +
        `bringing exactly its ${scan.excluded.length} sealed block(s) back into the population and faulting ` +
        'nothing; the working-copy bracket shown to see a file a command wrote and to stay quiet over a ' +
        'directory nothing touched, on a throwaway repository rather than on this one; the first line sent ' +
        `ADRIFT on all ${adrift}, leaving each anchored, unreachable and faulting NOTHING, which is the state ` +
        `the ${scan.unreachable.filter((entry) => !entry.compared).length} illustrations are in and the whole ` +
        'of what scopes the fault rule; and ' +
        `taking the ANCHOR off a first line faulted NOTHING on all ${scan.verified.length}, dropping each ` +
        `silently out of the scan, which is what DQ01's floor is for`
      : `${probes.length} of ${planted} planted edit(s) did not do what they must:\n          ` +
        probes.join('\n          '),
    'a scanner is a vocabulary of shapes and a shape that stops matching goes silent, not red — and this gate ' +
      'has more ways to go silent than the gallery one, because its population is anchored across pages and its ' +
      'pool is bounded by what the tree carries. The three content plants have to name where the block ' +
      'diverged, since "this block is stale" is not a detail anybody can act on; the two declaration plants ' +
      'keep the marker from becoming a bypass; and the seal plants are two-sided in the direction that matters, ' +
      'because a seal that reads too widely silences the gate and one that stops being read makes it demand a ' +
      'repair issue #181 forbids. ⭐ The fault rule issue #482 added is held by a pair rather than by a ' +
      'sentence: taking a declaration off a COMPARED block goes red, sending a first line adrift goes quiet, ' +
      'and it is the second of those that says the rule stops at the blocks a run actually measured against — ' +
      'a rule that reached the rest would open by demanding a repair of every illustration in the guide. ' +
      '⚠️ The plant floor is a probe rather than a conjunct, and derived rather than ' +
      'typed: written as a literal it was correct with the corpus on disk and red without it, and written into ' +
      'the verdict\'s boolean alone it made the FAIL print the sentence that says every plant behaved',
  );

  return { rescan, withText };
}
