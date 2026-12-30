import { floorProbes } from '../support/floor-probes.ts';
import { probeDetail, reportCase } from '../support/report.ts';
import { raisedBy } from '../support/plant-faults.ts';
import { ROOT } from '../support/root.ts';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { scanDocScripts, verifiedDocScripts } from './doc-script/scanner.ts';
import {
  runDocScriptRound,
  judgeDocScripts,
  docWithBlankedLine,
  scriptWithoutItsWrite,
  scriptWritingInstead,
} from './doc-script/round.ts';
import { checkRenumbering } from './doc-script/renumbering.ts';

// ---------------------------------------------------------------------------
// the scripts a document STATES still do what the page says (issue #477)
// ---------------------------------------------------------------------------
//
// ⭐ **Why this suite exists, and why it is not the transcript gate one surface
// over.** `GT01`–`GT06` hold what a page QUOTES to what the tool prints, and
// `CUR01`–`CUR11` hold what a page SAYS ABOUT the tool to the tool. Neither of
// them runs a page's own scripts, and `LS03` — which reads a gallery README's
// invocations — does not either, because a `bun -e` snippet is not a rigc
// invocation. So the tree had an instrument for a doc's output and one for a
// doc's claims, and nothing that ran a doc's commands.
//
// 🚨 It cost a week. `docs/FACE.md` §9.2 states three builds of
// `gallery/portrait`, two of them driven by a `bun -e` script that writes a
// variant motion spec. Script (a) built its deform run as one row of five shifts
// repeated five times — the mesh's own column order, correct while the vertex
// list was row-major. [#375](https://github.com/rig-c/core/issues/375)
// renumbered that list along its outline walk on 2026-09-04 and the script went
// on writing the same five values at the same POSITIONS in a list where a
// position no longer meant a column. A `vertices` run is positional by format,
// so scattered shifts are a perfectly legal deform: the build stayed green,
// nothing on the page moved, and the section spent a week demonstrating
// something other than what it says (#471).
//
// ⭐ **A stale figure shows up at one site; a broken command shows up at every
// figure it feeds.** That one script fed §9.2's comparison table and §9.3's
// `check` row, and the two stayed consistent with each other while diverging
// from the tool — which is why comparing a transcript against one of them is a
// weak signal and running the command is a strong one.
//
// **What this asks, and it is deliberately the cheaper question.** Not *are the
// figures current* — that is #468's business and #474's clause covers the fenced
// half of it — but **does the command still do what the page says it does?** The
// claims it checks are verdicts: `A39_DEFORM_KEEPS_TRIANGLE_WINDING` PASS on one
// build and FAIL on another, and the emit rule under them, `refused, and nothing
// written`. Not one figure is read.
//
// ⚠️ **The reach of that, measured rather than implied, because the limit is the
// first thing a later reader will need.** Reproducing the broken script (a)
// verbatim and running this gate's own comparison: `A35 PASS`, `A39 PASS`, exit
// 0, artifact written — **exactly what the page states for it**, so this suite
// does NOT catch the 2026-09-04 defect it was written after. What it does catch
// is the 2026-09-03 one, which is the same class the other way up: both scripts
// had gone silent, build (b) came back green where the page says FAIL, and this
// suite reports that on the same run. ⇒ A verdict claim is falsifiable exactly
// where the page's own verdict differs from the build the script would produce
// if it did nothing at all — for (b) it does, for (a) it does not. Closing (a)
// needs a figure or a render, and both are a different cost class.
//
// **How the population is derived, one clause at a time and never a list.** The
// universe is `git ls-files` filtered to markdown — the repository's own answer
// to what is in the tree, so no document is left out by a judgement made here.
// Inside it, a script is a `bun -e '…'` statement of a fenced block. Everything
// that narrows it from there is a property of the script, and every script that
// falls out carries the reason it fell, printed by `DS01`:
//
//  1. it reads a path the repository does not carry — the boundary #429 and #441
//     both drew, and the reason `gallery/nod`'s third script is out: it reads
//     `gallery/nod/build/skeleton.json`, which is generated and gitignored;
//  2. it writes no file under a name the page spells, which is what a script
//     that only prints figures looks like, and what a base64 art-writer looks
//     like too (`Bun.write(p, …)` names nothing);
//  3. no rigc command in its fence reads what it writes — one fence is one
//     runnable unit, and a page whose next step is "save this JSON block under
//     this name" is stating an authoring step rather than a command;
//  4. its product is not somewhere this runner can redirect, or its command
//     carries shell quoting this runner does not parse;
//  5. the fence gives it no `(x)` label, or no table of its own page opens a
//     column on that label, or that column states no assertion verdict.
//
// ⚠️ **The population is thin, and it is stated rather than hidden** — `DS01`
// prints the counts it derives on every run (documents, fences, scripts, and
// which of them are verified), its floor is what makes it loud if it goes
// thinner, and the reasons above are what a later reader needs in order to
// widen it deliberately. 🔸 A hand-kept restatement of those counts stood here
// and had drifted from the run; it is deleted rather than retyped, for the
// reason issue #634 gives and #617 landed against in the file header.
//
// **How a claim is read, and why it is a verdict and never a figure.** A fence
// labels a script `# (a) …`; a table on the same page opens a column on `(a)`;
// a row of that table whose first cell names exactly one assertion states that
// assertion's verdict in every column. So the claim is `A39 PASS` for the build
// script (a) feeds and `A39 FAIL` for script (b)'s, and it is compared against
// the run's own gutter line — the same `  PASS  A39_…` the tool prints for
// everybody. 🔒 A row whose cell carries digits contributes nothing: the reader
// takes `PASS` or `FAIL` and stops, which is what keeps this from drifting into
// #468 with extra steps.
//
// ⚠️ **Every path a document hardcodes under `/tmp/` is redirected into the
// round's own directory**, and a script that writes anywhere else is out of
// reach rather than run. §9.2 states `/tmp/swapped.motion.json`: two runs of
// `bun run selftest` at once would share it and one would read the other's file.
// Nothing is written into the repository, and nothing survives the round.
//
// **What is NOT in scope, stated so the boundary reads as chosen.** §9.2's good
// build is not run here: its stated command renders 57 frames and writes both
// its artifacts INTO the repository, and the same build is already gated by
// `GALLERY_EXAMPLE_IS_GREEN[portrait/rig-play]` — which the page itself says,
// leaving the tally to the tool. §9.3's `check` row needs
// `gallery/portrait/render/`, generated and gitignored, and a gate that renders
// per run is a different cost class. Both of those are the `good` column and the
// unmapped columns `DS01` counts.
//
// ⚠️ **Cost, measured rather than guessed.** One round is every verified script
// followed by every command that reads one — 4 subprocesses today — and there
// are four rounds: the tree's own, one per script with its write dropped, and
// one with the products rotated. **Sixteen runs, 1.6–2.8 s of wall clock** over
// five measurements, depending on what else the machine is doing. The two cheap
// plants cost nothing at all: a flipped verdict and a removed label are re-read
// off the outcomes already taken.

function runDocScriptSuite(): number {
  console.log('\n── the scripts a shipped document STATES, run (issue #477) ──');
  let bad = 0;
  const say = (name: string, ok: boolean, detail: string, why: string): void => {
    bad += reportCase(name, ok, detail, why);
  };

  const root = ROOT;
  // The universe is the repository's own answer to what is in the tree. A skip
  // list here would be the hand-kept population this whole suite is arranged to
  // avoid, and `git ls-files` needs none: what is untracked or ignored — the
  // corpus, `node_modules`, a private symlink — is simply not in it.
  const listed = spawnSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'buffer', maxBuffer: 256 * 1024 * 1024 });
  const treeFault =
    listed.error !== undefined || listed.status !== 0
      ? `git could not list the tracked files (${listed.error?.message ?? `exit ${String(listed.status)}: ${listed.stderr.toString('utf8').trim()}`})`
      : null;
  const docs = new Map<string, string>();
  if (treeFault === null) {
    for (const path of listed.stdout.toString('utf8').split('\u0000')) {
      if (path.endsWith('.md') && existsSync(join(root, path))) docs.set(path, readFileSync(join(root, path), 'utf8'));
    }
  }

  const scan = scanDocScripts(docs, root);
  const verified = verifiedDocScripts(scan);
  const outcomes = runDocScriptRound(verified, new Map(), root);
  const faults = judgeDocScripts(verified, scan.claims, outcomes);

  // --- DS01: the derivation floor, asserted before anything about content ---
  //
  // 🔒 Every end of this can come back empty and none of them goes red on its
  // own: a document that stops fencing its script, a fence that stops stating
  // the command beside it, a table renamed or reflowed, a label dropped, an
  // assertion renamed. Each of those takes a script out of the scan and leaves
  // `DS02` passing over nothing at all, which is the one failure a runner like
  // this cannot afford. ⭐ The floors are one per step and never one on their
  // sum, for `GT01`'s reason: a total that still clears its floor is exactly how
  // one step that went to zero stays hidden.
  //
  // ⚠️ `files >= 50` is a SMOKE floor against an observed 108, not a measured
  // bound — it is there to catch the listing coming back empty, which is what a
  // missing `git` looks like. Do not read it as a budget.
  const assertions = new Set(scan.claims.map((claim) => claim.assertion));
  const unreached = [...assertions].filter(
    (name) => ![...outcomes.values()].some((outcome) => outcome.verdicts.has(name)),
  );
  const products = new Set(verified.flatMap((script) => script.writes));
  const chained = verified.filter((script) => script.reads.some((path) => products.has(path)));
  // 🚨 Every floor is a PROBE and not a conjunct — `DQ01`'s clause, applied to
  // the second untouched twin (issue #496). Nine terms stood in this verdict
  // and the detail's ternary read ONE, `derivation`.
  //
  // ⭐ As in `GT01`, and worth the same precision: the sentence below is not a
  // false one. It interpolates all eight floored quantities, so a FAIL carried
  // every VALUE and no BOUND — the reader was told what the scan found and not
  // which floor it had stopped clearing. What moves is the bound, onto the row
  // for the step that went.
  //
  // ⛔ Nothing here is a new assertion or a relaxed one: the rows are the same
  // nine terms with the same thresholds, in one list the detail reads.
  const derivation = [
    ...(treeFault === null ? [] : [treeFault]),
    ...scan.faults,
    ...unreached.map(
      (name) =>
        `a table states a verdict for \`${name}\`, and not one of the runs prints that name — so the row is prose ` +
        'rather than a claim about this tool',
    ),
    ...chained.map(
      (script) =>
        `${script.where} reads another verified script's product, so running the scripts of a round before its ` +
        'commands is no longer the order the page states',
    ),
    ...floorProbes(
      [
        [scan.files, 50, `${scan.files} tracked markdown file(s) were read`],
        [scan.stating.length, 4, `${scan.stating.length} of them state a script`],
        [scan.fences, 5, `${scan.fences} fence(s) came off those pages`],
        [scan.scripts.length, 7, `${scan.scripts.length} script(s) came out of those fences`],
        [scan.tables, 1, `${scan.tables} table(s) of stated verdicts were found`],
        [scan.claims.length, 4, `${scan.claims.length} stated verdict(s) came off those tables`],
        [assertions.size, 2, `${assertions.size} distinct assertion(s) are named by them`],
        [verified.length, 2, `${verified.length} script(s) are verified and run here`],
      ],
      'so one STEP of this derivation came back thinner than it has ever been, and `DS02` below would be reporting ' +
        'a clean tree over less than it used to read',
    ),
  ];
  const reasons = scan.scripts.filter((script) => script.reason !== null);
  const held = derivation.length === 0;
  say(
    'DS01_THE_DOC_SCRIPT_SCAN_READ_THE_DOCUMENTS_THE_SCRIPTS_AND_THE_VERDICTS_STATED_FOR_THEM',
    held,
    probeDetail(
      held,
      derivation,
      `${scan.files} tracked markdown file(s) read, ${scan.stating.length} of which state a script ` +
        `(${scan.stating.join(', ')}); ${scan.fences} fence(s), ${scan.scripts.length} script(s), of which ` +
        `${verified.length} are run here and ${reasons.length} are out of reach — ` +
        `${reasons.map((script) => `${script.where} (${script.reason ?? ''})`).join('; ')}. The ${verified.length} ` +
        `verified: ${verified.map((script) => `${script.where} \`(${script.label ?? ''})\``).join(', ')}, holding ` +
        `${scan.claims.length} stated verdict(s) over ${assertions.size} assertion(s) ` +
        `{${[...assertions].sort().join(' ')}} off ${scan.tables} table(s), whose other ${scan.unmapped} column(s) ` +
        'no script of this population feeds',
    ),
    'a scanner is a vocabulary of shapes and a shape that stops matching goes quiet, not red. Five separate ' +
      'derivations stand between a document and a claim here — the fence, the script, the command that reads its ' +
      'product, the label, and the table column that opens on that label — and any one of them emptying leaves ' +
      'the check below reporting a clean tree over nothing. The out-of-reach set is printed rather than counted ' +
      'because it is the part a later reader has to widen deliberately: the scripts this tree states are a thin ' +
      'population and only a few of them are runnable, and the honest response to that is to say which ones are ' +
      'out of reach and why, not to stretch the grammar until the number looks better. ⚠️ Three cardinals stood ' +
      'in this sentence and two of them had drifted from the population the sentence above derives on every run, ' +
      'so they are deleted rather than retyped (issue #634) — and the cardinal that stood in "all eight figures" ' +
      'below went with them, for the same reason. ⚠️ Every floor here is a row in that same list rather than a conjunct of ' +
      'the verdict, for issue #493\'s reason: the sentence above is the one a run failing on a floor used to ' +
      'print, and it carries every figure without carrying one of the floors they are held to',
  );

  // --- DS02: the claims themselves ------------------------------------------
  //
  // The positive half is load-bearing exactly as `GT02`'s is: a check that only
  // reported disagreements would pass a runner that had stopped running
  // anything, so what each command was and what it printed is named here.
  say(
    'DS02_EVERY_SCRIPT_A_DOCUMENT_STATES_STILL_GETS_THE_VERDICT_ITS_PAGE_GIVES_IT',
    faults.length === 0 && verified.length > 0,
    faults.length > 0
      ? `${faults.length} disagreement(s) between a page and a run:\n          ${faults.join('\n          ')}`
      : verified.length === 0
        ? 'not one script was verified, so this line would be a pass over nothing at all'
        : `${verified.length} script(s) ran to the end and the ${verified.length} command(s) they feed reported ` +
          `${scan.claims.length} stated verdict(s) unchanged — ` +
          verified
            .map((script) => {
              const outcome = outcomes.get(script.where);
              const mine = scan.claims.filter((claim) => claim.file === script.file && claim.label === script.label);
              return (
                `\`(${script.label ?? ''})\` ${mine.map((claim) => `${claim.assertion} ${claim.verdict}`).join(', ')}, ` +
                `exit ${String(outcome?.status)} and ` +
                `${outcome?.wrote === true ? `wrote \`${script.out ?? ''}\`` : 'nothing written'}`
              );
            })
            .join('; '),
    'the two rows of §9.2\'s table this reads are claims the page makes in WORDS — one build passes A39 and one ' +
      'is refused by it — so no figure is compared and none has to be. That is the whole difference between this ' +
      'and the transcript gate: a stale figure shows up at one site, and a broken command shows up at every ' +
      'figure it feeds. Script (a) fed §9.2\'s table AND §9.3\'s `check` row for a week while agreeing with ' +
      'neither the tool nor itself, and nothing in the tree ran it',
  );

  // --- DS03: the runner against the ways a stated script stops matching -----
  //
  // Red-first, on every verified script rather than on one chosen by hand, and
  // four-sided. Two plants are free — they are re-read off the outcomes already
  // taken — and two cost a round each.
  //
  // ⭐ The label plant is the one that motivates `DS01`: take a script's label
  // off and it does not go red, it stops being a script this suite knows about.
  // That has to fault NOTHING and drop exactly one, which is the shape `GT03`
  // holds its own anchor plant to.
  const misses: string[] = [];
  let planted = 0;
  let silenced = 0;

  for (let i = 0; i < scan.claims.length; i++) {
    const flipped = scan.claims.map((claim, at) =>
      at === i ? { ...claim, verdict: (claim.verdict === 'PASS' ? 'FAIL' : 'PASS') as 'PASS' | 'FAIL' } : claim,
    );
    planted++;
    // ⚠️ Against what the unplanted run already judges, not against zero —
    // issue #491, and the inverse of the correction the label plant below
    // carries. A page this run already disagrees with leaves a fault standing
    // whatever this flip does, so the absolute form reports the flip as caught
    // without testing it. Measured with every flip replaced by a no-op and
    // every verdict in the tree flipped to leave one standing disagreement per
    // page: the absolute form printed PASS over four flips that changed
    // nothing, and this form names all four. Spelled through `raisedBy` since
    // issue #506, which is the same subtraction with the question in front of
    // it rather than behind.
    if (raisedBy(judgeDocScripts(verified, flipped, outcomes), { was: faults }).length === 0) {
      misses.push(`${scan.claims[i].where}: ${scan.claims[i].assertion} for \`(${scan.claims[i].label})\` flipped — not faulted`);
    }
  }

  for (const script of verified) {
    const edited = new Map(docs);
    const before = docs.get(script.file) ?? '';
    const after = docWithBlankedLine(before, script.labelLine ?? 0);
    planted++;
    if (after === before) {
      misses.push(`${script.where}: its label line could not be taken off, so the plant changed nothing`);
      continue;
    }
    edited.set(script.file, after);
    const again = scanDocScripts(edited, root);
    const left = verifiedDocScripts(again);
    // ⚠️ Against what the unplanted run already judges, not against zero —
    // issue #486, the fourth of four sites, and one layer up: the list here is
    // a JUDGEMENT rather than a scan's `faults`, and the shape is the same
    // because `faults` above is that same judgement over the unplanted tree.
    // Taking a label off has to raise nothing NEW; a verdict a page was already
    // wrong about is not something this plant did. Measured on a doubly-planted
    // run — every verdict `docs/FACE.md` states for
    // `A35_DEFORM_KEYS_FIT_THE_ATTACHMENT` flipped, leaving the page
    // disagreeing with the run, and then this plant on top of it: the absolute
    // form reported `(and 2 unlabelled script(s) did not drop out cleanly)` on
    // both scripts when both had dropped out cleanly, and this form reports
    // neither.
    const raisedByPlant = judgeDocScripts(left, again.claims, outcomes).filter((fault) => !faults.includes(fault));
    if (
      raisedByPlant.length !== 0 ||
      left.length !== verified.length - 1 ||
      again.scripts.length !== scan.scripts.length
    ) {
      silenced++;
    }
  }

  for (const script of verified) {
    const edited = scriptWithoutItsWrite(script.source);
    planted++;
    if (edited === script.source) {
      misses.push(`${script.where}: it has no \`Bun.write\` line to take off, so the plant changed nothing`);
      continue;
    }
    const round = runDocScriptRound(verified, new Map([[script.where, edited]]), root);
    // ⚠️ Against the unplanted judgement, not against zero — issue #491. The
    // judge here is scoped to one script, and so is the standing fault it can
    // be satisfied by: a page already wrong about the verdicts of THIS script
    // leaves this clause reporting nothing whatever the edit did. `faults` is
    // that same judgement over the whole verified set, and because the judge
    // walks scripts independently, what it holds for this one is exactly the
    // baseline to take off.
    if (raisedBy(judgeDocScripts([script], scan.claims, round), { was: faults }).length === 0) {
      misses.push(`${script.where}: its write dropped — not faulted`);
    }
  }

  {
    const edits = new Map<string, string>();
    for (let i = 0; i < verified.length; i++) {
      const mine = verified[i];
      const theirs = verified[(i + 1) % verified.length].writes[0];
      const edited = scriptWritingInstead(mine, theirs);
      planted++;
      if (edited === mine.source) {
        misses.push(`${mine.where}: its product could not be rotated to \`${theirs}\`, so the plant changed nothing`);
        continue;
      }
      edits.set(mine.where, edited);
    }
    if (edits.size === verified.length) {
      const round = runDocScriptRound(verified, edits, root);
      for (const script of verified) {
        // Against the unplanted judgement, for the reason the write plant above
        // gives — issue #491.
        if (raisedBy(judgeDocScripts([script], scan.claims, round), { was: faults }).length === 0) {
          misses.push(`${script.where}: the products rotated — not faulted`);
        }
      }
    }
  }

  // 🚨 The floors are rows in this list and not conjuncts of the verdict, for
  // `DQ01`'s reason and issue #493's measurement: the clean sentence below says
  // the label plant "faulted nothing on all N of them", and with `planted >= 8`
  // in the boolean alone that was the sentence a run short of its plants
  // printed. ⛔ Same four terms, same thresholds — only the detail changes.
  const probes = [
    ...misses,
    ...(silenced === 0 ? [] : [`${silenced} unlabelled script(s) did not drop out cleanly`]),
    ...(planted >= 8
      ? []
      : [
          `only ${planted} edit(s) were planted over ${verified.length} verified script(s), where 8 is the floor, ` +
            'so a plant stopped being APPLIED rather than stopped being caught',
        ]),
    ...(verified.length > 0 ? [] : ['not one script is verified, which is not a population to plant on']),
  ];
  say(
    'DS03_THE_RUNNER_FAULTS_EVERY_WAY_A_STATED_SCRIPT_STOPS_DOING_WHAT_ITS_PAGE_SAYS',
    probes.length === 0,
    probes.length === 0
      ? `${planted} planted edit(s) over ${verified.length} verified script(s) and ${scan.claims.length} stated ` +
        'verdict(s) — every verdict flipped in turn, every script\'s write dropped, and the products rotated so ' +
        'each build reads what its neighbour wrote — each faulted by name; and taking a script\'s LABEL off ' +
        `faulted nothing on all ${verified.length} of them, dropping each silently out of the verified set while ` +
        `all ${scan.scripts.length} script(s) are still found, which is what DS01's floor is for`
      : `${planted} edit(s) were planted and ${probes.length} check(s) over them did not hold:\n          ` +
        probes.join('\n          '),
    'a runner that reports clean while running nothing is the failure this whole family is written against, so ' +
      'the plants are two kinds on purpose. The flipped verdict and the rotated products break the COMPARISON and ' +
      'the SCRIPT respectively, and both have to be loud. The dropped write is the shape the 2026-09-03 defect ' +
      'had — a script that quietly stopped producing anything — and the label plant is the opposite requirement: ' +
      'it must go quiet, because a script that stops being labelled stops being one this suite can hold to ' +
      'anything, and only a floor can see that — which is why the floor that says the plant RAN is a row here ' +
      'rather than a conjunct nothing prints',
  );
  checkRenumbering(root, verified, say);

  return bad;
}

export { runDocScriptSuite };
