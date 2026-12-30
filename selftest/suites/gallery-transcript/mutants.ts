import { raisedBy } from '../../support/plant-faults.ts';
import {
  DECLARATION_LEAD,
  TRANSCRIPT_DECLARATION_LOOKBACK,
  transcriptRecordHeads,
  REFUSAL_RECIPE,
  galleryBlocks,
  type TranscriptRun,
  TRANSCRIPT_PLANTS,
  transcriptWithoutItsAnchor,
} from '../../support/transcript-readers.ts';
import { type TranscriptScan, scanGalleryTranscripts } from './scanner.ts';
import { plantIntoReadme } from './bounds.ts';
import { type Gallery } from './population.ts';

export function checkTranscriptMutants(gallery: Gallery): void {
  const { pools, readmes, headsBy, scans, vocabulary, refusal, verified, say } = gallery;

  // --- GT03: the scanner against the ways a transcript goes stale -----------
  //
  // Red-first, on every block GT02 verifies rather than on one chosen by hand,
  // and two-sided: the planted spelling must fault and the tree's own must not
  // (GT02 is that half). The last plant is the one that motivates GT01 — take
  // the ANCHOR off a block's first line and the block does not fault, it
  // silently stops being a block at all. ⭐ Since #422 that plant runs over both
  // anchor rules with one edit, because both anchor on the first line's first
  // field: it flips the case of that field's first letter, which un-tags a
  // gutter record and un-names a record head alike.
  const misses: string[] = [];
  let planted = 0;
  let silenced = 0;
  let unplantable = 0;
  let unrecipe = 0;
  for (const [example, runs] of pools) {
    const readme = readmes.get(example) ?? '';
    const heads = headsBy.get(example) ?? new Set<string>();
    const verifiedHere = new Map(
      (scans.get(example)?.verified ?? []).map((v) => [v.where, v.anchor] as const),
    );
    const rescan = (text: string): TranscriptScan =>
      scanGalleryTranscripts(`gallery/${example}/README.md`, text, runs, vocabulary, heads, refusal);
    // ⚠️ Did THIS BLOCK fault — not "did anything fault" (issue #491). A fault
    // standing anywhere else in the same README satisfies a bare
    // `faults.length === 0` whatever the plant did, so a clause written that
    // way stops testing its plant the moment the example goes stale, which is
    // the one run it exists for. Measured with every plant in this loop
    // replaced by a no-op and one block the runs do not print appended to each
    // README: the absolute form printed PASS over 94 plants that faulted
    // nothing, and this form names all 94.
    //
    // 🔒 Attribution rather than the subtraction issue #486 used four lines
    // down, and the reason is a measurement rather than a preference: three of
    // these four plants MOVE LINES — the interior-line plant takes one out of
    // the block, and both declaration markers put one in above the fence — so
    // a fault standing lower in the file comes back with a different line
    // number in it and a string subtraction reads it as newly raised. Every
    // fault this scanner emits opens with the block's own name and two spaces,
    // which is what makes the stronger claim available at all.
    const faultedAt = (text: string, at: number): boolean =>
      raisedBy(rescan(text).faults, { at: `gallery/${example}/README.md:${at}  ` }).length > 0;
    for (const block of galleryBlocks(readme)) {
      const anchor = verifiedHere.get(`gallery/${example}/README.md:${block.line}`);
      if (anchor === undefined) continue;
      for (const { name, plant } of TRANSCRIPT_PLANTS) {
        const edited = plant(block.lines);
        if (edited === null) continue;
        planted++;
        // The plant replaces the block's body, so the fence it is named by has
        // not moved.
        if (!faultedAt(plantIntoReadme(readme, block, edited), block.line)) {
          misses.push(`gallery/${example}/README.md:${block.line}: ${name} — not faulted`);
        }
      }
      // The declaration is not a way to switch the gate off. ⚠️ Both markers go
      // in ABOVE the fence, so the block answers to one line further down in
      // the rescan — computed for the reason the declaration-removal plant in
      // the docs suite computes its own: reading the old name back would find
      // nothing and report a miss it could not explain.
      const declaredOnly = plantIntoReadme(readme, block, block.lines);
      const declaredLines = declaredOnly.split('\n');
      declaredLines.splice(block.line - 1, 0, `${DECLARATION_LEAD} lifted out of a run that does not print it`);
      planted++;
      if (!faultedAt(declaredLines.join('\n'), block.line + 1)) {
        misses.push(`gallery/${example}/README.md:${block.line}: declared while still reproducing — not faulted`);
      }
      // A marker with nothing after the colon is not a declaration.
      const emptyLines = declaredOnly.split('\n');
      emptyLines.splice(block.line - 1, 0, DECLARATION_LEAD);
      planted++;
      if (!faultedAt(emptyLines.join('\n'), block.line + 1)) {
        misses.push(`gallery/${example}/README.md:${block.line}: declared with no reason — not faulted`);
      }

      // 🚨 The last plant differs by anchor rule, and the difference is the whole
      // reason issue #429 exists. Take the anchor off a TAG- or HEAD-anchored
      // block and it goes quiet — no fault, one fewer block, only GT01's floor
      // between that and a clean tree. Take the RECIPE off a refusal block and it
      // must NOT go quiet: the trap reads it as a refusal quote with nothing
      // behind it and faults. That is the clause that keeps the recipe from being
      // an opt-in, and it is planted on every refusal block rather than argued.
      if (anchor === 'recipe') {
        const withoutRecipe = readme
          .split('\n')
          .filter((line, i) => !(i < block.line - 1 && i >= block.line - 1 - TRANSCRIPT_DECLARATION_LOOKBACK && REFUSAL_RECIPE.test(line)))
          .join('\n');
        planted++;
        // Taking the recipe off deletes whole lines above the fence, so the
        // block moves UP by however many came off — counted rather than assumed
        // at one, because the lookback window can hold more than one.
        const lifted = readme.split('\n').length - withoutRecipe.split('\n').length;
        if (withoutRecipe === readme) {
          unrecipe++;
        } else if (!faultedAt(withoutRecipe, block.line - lifted)) {
          misses.push(`gallery/${example}/README.md:${block.line}: its recipe removed — not faulted by the trap`);
        }
        continue;
      }
      // And the silent one: no anchor, no candidate, no fault — only the floor.
      const unanchored = transcriptWithoutItsAnchor(block.lines);
      if (unanchored === null) {
        unplantable++;
        continue;
      }
      const after = rescan(plantIntoReadme(readme, block, unanchored));
      const scan = scans.get(example);
      // ⚠️ Against this README's unplanted faults, not against zero — issue
      // #486, the third of four sites that had the same one line. "Quiet" is a
      // claim about what THIS EDIT raises; a block elsewhere in the same README
      // that had already gone stale is not this plant's doing, and the two are
      // the same number only while the example is green. This rescan is scoped
      // to one README rather than to the tree, so the standing fault has to be
      // in the same file — which five clauses in this very loop can put there.
      // Measured on a doubly-planted run — a copy of `look`'s `MESH head` block
      // appended to its own README one interior line short, leaving one standing
      // fault, and then this plant on top of it: the absolute form counted all
      // 14 of `look`'s unanchored plants as noisy when every one had gone quiet,
      // and this form counts none.
      const raisedByPlant = after.faults.filter((fault) => !(scan?.faults ?? []).includes(fault));
      if (scan === undefined || after.found !== scan.found - 1 || raisedByPlant.length !== 0) silenced++;
    }
  }

  // ⭐ `unplantable` is the one clause above that this gallery cannot make fire,
  // so it gets a mutant rather than standing as a line that is always true.
  //
  // It counts a verified block whose anchor field has no letter to flip — the
  // negative plant would then be a silent no-op, and a plant that does nothing is
  // a control that checks nothing. Measured: all 281 record heads the runs print
  // today name themselves with a field that has a letter in it, so no README in
  // this tree can reach the branch. That is exactly the shape `TC04` was DELETED
  // for — a control that passed the mutant it existed to catch — and the
  // difference here is that the branch is reachable by data the report could
  // plausibly grow (a record named by a number, beside the `t=0.6` it already
  // prints), not merely by an edit to this file. So it is exercised on a
  // synthetic report, through the same functions the real loop calls: a run that
  // prints one record named `12.5`, and a README quoting it.
  //
  // Two-sided, because a probe that only showed `null` would also be satisfied by
  // a helper that returned `null` for everything: the same block with a letter in
  // its anchor field has to come back plantable.
  const synthetic = (name: string): { body: string[]; scan: TranscriptScan } => {
    const body = [`  ${name}  a record this report names without a letter`, '        one line of detail under it'];
    const runs: TranscriptRun[] = [{ command: 'a synthetic run', lines: ['', ...body, ''], status: 0 }];
    return {
      body,
      // No gutter vocabulary at all, so only rule 2 can anchor this and a pass
      // cannot be the tag rule quietly standing in for it.
      scan: scanGalleryTranscripts(
        'synthetic',
        ['```', ...body, '```'].join('\n'),
        runs,
        new Set<string>(),
        transcriptRecordHeads(runs[0].lines),
        refusal,
      ),
    };
  };
  const letterless = synthetic('12.5');
  const lettered = synthetic('v12.5');
  const built = (probe: { scan: TranscriptScan }): boolean =>
    probe.scan.verified.length === 1 && probe.scan.byHead === 1 && probe.scan.faults.length === 0;
  const counterProbes = [
    ...(built(letterless) && built(lettered)
      ? []
      : ['the synthetic probes did not build a verified head-anchored block, so they say nothing about the counter']),
    ...(transcriptWithoutItsAnchor(letterless.body) === null
      ? []
      : ['a verified block whose anchor field has no letter was still plantable, so `unplantable` is a clause that cannot fire']),
    ...(transcriptWithoutItsAnchor(lettered.body) !== null
      ? []
      : ['the same block with a letter in its anchor field was NOT plantable, so the counter would swallow every block']),
  ];

  // 🚨 Every floor is a PROBE and not a conjunct — `DQ01`'s clause, applied
  // backwards to the control that predates it (issue #493). Four of the seven
  // terms of the old verdict were read by the detail's ternary and three were
  // not: `planted >= 78`, `silenced === 0` and the population floor lived in
  // the boolean alone, so a run failing on any of those three printed the
  // sentence saying every plant behaved. ⭐ Note where the old FAIL branch had
  // a clause for `silenced` and it still could not print: the parenthetical
  // existed, and the ternary that selects that branch did not read the counter,
  // so the one run it was written for never reached it. Measured on #486's
  // doubly-planted run, where which conjunct had failed had to be DERIVED from
  // the clean sentence's own figures rather than read off the line.
  //
  // ⛔ Nothing here is a new assertion or a relaxed one: the rows below are the
  // same seven terms, with the same thresholds, in a list the detail reads.
  const probes = [
    ...misses,
    ...counterProbes,
    ...(silenced === 0
      ? []
      : [
          `${silenced} of the unanchored plant(s) did not drop out cleanly — the block stayed in the scan, or ` +
            'the plant raised a fault its own README was not already carrying',
        ]),
    ...(unplantable === 0 ? [] : [`${unplantable} verified block(s) had no anchor letter to take off`]),
    ...(unrecipe === 0 ? [] : [`${unrecipe} refusal block(s) had no recipe line the plant could find`]),
    ...(planted >= 78
      ? []
      : [
          `only ${planted} edit(s) were planted over ${verified.length} verified block(s), where 78 is the floor, ` +
            'so a plant stopped being APPLIED rather than stopped being caught',
        ]),
    ...(verified.length > 0 ? [] : ['not one block is verified, which is not a population to plant on']),
  ];

  say(
    'GT03_THE_SCANNER_FAULTS_EVERY_WAY_A_QUOTED_TRANSCRIPT_GOES_STALE',
    probes.length === 0,
    probes.length === 0
      ? `${planted} planted edit(s) over the ${verified.length} verified block(s) — a figure bumped, an interior ` +
        'line dropped, a suffix appended, a reproducing block declared away, and a declaration with no reason — ' +
        'each faulted; and taking the anchor off a first line — the gutter tag on ' +
        `${verified.filter((v) => v.anchor === 'tag').length} of them, the record head's own name on ` +
        `${verified.filter((v) => v.anchor === 'head').length} — faulted NOTHING on those ` +
        `${verified.filter((v) => v.anchor !== 'recipe').length}, dropping each silently out of the scan, which is ` +
        "what GT01's floors are for; while taking the RECIPE off each of the " +
        `${verified.filter((v) => v.anchor === 'recipe').length} refusal block(s) faulted every time, which is the ` +
        'opposite behaviour and the reason the recipe is not an opt-in; and the guard that says every one of them ' +
        'actually RECEIVED that plant is itself shown to fire, on a synthetic record this gallery cannot produce — ' +
        'one named `12.5`, with no letter in it to take off'
      : `${planted} edit(s) were planted and ${probes.length} check(s) over them did not hold:\n          ` +
        probes.join('\n          '),
    'a scanner is a vocabulary of shapes and a shape that stops matching goes silent, not red. #412 was a line ' +
      'and a suffix; a figure moving is the same defect a third way, and the declaration has to be refused on a ' +
      'block that reproduces or it becomes the bypass. #422 added a second anchor rule and this is what holds it ' +
      'to the same bar: the new rule has to go quiet in exactly the way the old one does, never louder and never ' +
      'more forgiving. #429 added a third that must do the opposite — a refusal quote whose recipe is gone is ' +
      'still recognisably a refusal quote, so the trap has to catch it rather than let it drop. ⚠️ Every floor ' +
      'here is a row in one list rather than a conjunct of the verdict, for the reason issue #493 names: the ' +
      'clean sentence below says taking the anchor off faulted NOTHING, and while `silenced` sat in the ' +
      "boolean alone that was the sentence a run failing on `silenced` printed — the detail lying on precisely " +
      'the run it exists for',
  );
}
