import { docsQuoteReachFloors } from './scan.ts';
import { galleryBlocks, transcriptWithoutItsAnchor } from '../../support/transcript-readers.ts';
import { docsQuotePlant, type scannerMutants } from './scanner-mutants.ts';
import { docsAnchorRules } from './anchors.ts';
import { raisedBy } from '../../support/plant-faults.ts';
import { probeDetail } from '../../support/report.ts';
import { type Say, type collectTranscripts } from './collect-transcripts.ts';

export function reachFloors(
  say: Say,
  transcripts: ReturnType<typeof collectTranscripts>,
  rescans: ReturnType<typeof scannerMutants>,
): void {
  const { scan, docs } = transcripts;
  const { rescan } = rescans;

  // --- DQ04: the reach floors, seen firing and seen staying quiet ------------
  //
  // 🔒 **The floor `DQ03` keeps handing its silent plants to had never been
  // watched fire** (issue #510). `DQ01`'s reach clause is the only thing that
  // sees a block whose first line drifted out of the scan, and while it was one
  // number over a sum nothing had ever driven it below its bound — the bound
  // was three blocks under the run by the time anybody re-took it, so the plant
  // `DQ03` makes on every verified block could never have reached it.
  //
  // ⭐ **The plant is the whole of one rule's reach at once**, because that is
  // what the row claims: not that some number of blocks survives, but that this
  // ANCHOR RULE still reaches one. Exactly one row has to fire and it has to
  // name the rule, which is also what says the other rules' blocks were not
  // taken down with it.
  //
  // ⚠️ **And the half that states the cost.** Where a rule reaches more than one
  // block, unanchoring ONE of them has to leave every row quiet — the floor is
  // a bound and a bound with spares under it cannot see a single departure.
  // That is measured here rather than admitted in prose, so the day a tighter
  // instrument arrives this clause is what it has to contradict. The instrument
  // it wants is a comparison against another revision, which a suite that runs
  // from a fresh clone with no arguments cannot have — see the removal check in
  // `.github/workflows/squash-text.yml`.
  const reachProbes: string[] = [];
  const standing = docsQuoteReachFloors(scan);
  const reachedBy = (rule: string): string[] => [
    ...scan.verified.filter((entry) => entry.anchor === rule).map((entry) => entry.where),
    ...scan.holes.filter((entry) => entry.anchor === rule).map((entry) => entry.where),
  ];
  /** Take the anchor off each of these blocks, and say how many it could be taken off. */
  const unanchored = (wheres: readonly string[]): { edited: Map<string, string>; done: number } => {
    const edited = new Map(docs);
    let done = 0;
    for (const where of wheres) {
      const file = where.slice(0, where.lastIndexOf(':'));
      const line = Number(where.slice(where.lastIndexOf(':') + 1));
      const text = edited.get(file) ?? '';
      const block = galleryBlocks(text).find((candidate) => candidate.line === line);
      if (block === undefined) continue;
      const next = transcriptWithoutItsAnchor(block.lines);
      if (next === null) continue;
      edited.set(file, docsQuotePlant(text, block, next));
      done++;
    }
    return { edited, done };
  };
  const reachCases: string[] = [];
  for (const rule of docsAnchorRules()) {
    const blocks = reachedBy(rule);
    const whole = unanchored(blocks);
    // 🔒 Whether the plant EXISTS, bound rather than branched, because it is a
    // precondition and not the clause that decides the row below it: that row
    // is decided by what the plant raised and by nothing else. ⚠️ `RB04` reads
    // every early exit above a row as the row's guard and cannot tell those two
    // apart — it faulted this case on `blocks.length === 0` while the row was
    // already asking `raisedBy` — so the shape is worth recording rather than
    // arguing with: a precondition that answers "is there a plant" belongs in a
    // name, and the question "did MY plant fire" belongs in the `if`.
    const plantable = blocks.length > 0 && whole.done === blocks.length;
    if (!plantable) {
      reachProbes.push(
        `${rule}: ${blocks.length} block(s) are reached and the anchor could be taken off ${whole.done} of them, ` +
          'so this plant was never made',
      );
      continue;
    }
    // 🔒 Both marks, which is what `raisedBy` asks for from a plant that changes
    // the POPULATION: the subtraction keeps a row that was already standing from
    // counting as this plant's, and the attribution keeps another rule's row —
    // which this plant may not cause and the case would otherwise accept — from
    // standing in for the one being tested.
    const raised = raisedBy(docsQuoteReachFloors(rescan(whole.edited)), { was: standing, at: `the ${rule} anchor` });
    if (raised.length === 0) {
      reachProbes.push(
        `${rule}: all ${blocks.length} block(s) it reaches were unanchored and its floor row did not fire`,
      );
    }
    reachCases.push(`${rule} ${blocks.length}->0 fires`);
    if (blocks.length < 2) continue;
    const one = unanchored(blocks.slice(0, 1));
    const early = raisedBy(docsQuoteReachFloors(rescan(one.edited)), { was: standing });
    if (early.length > 0) {
      reachProbes.push(
        `${rule}: one of ${blocks.length} block(s) was unanchored and ${early.length} floor row(s) fired — a bound ` +
          `with ${blocks.length - 1} block(s) of room under it cannot have seen that, so something else is ` +
          `deciding this row: ${early[0].slice(0, 120)}`,
      );
    }
    reachCases.push(`${rule} ${blocks.length}->${blocks.length - 1} quiet`);
  }
  const reachHeld = reachProbes.length === 0;
  say(
    'DQ04_THE_REACH_FLOOR_OF_EVERY_ANCHOR_RULE_FIRES_WHEN_THAT_RULE_REACHES_NOTHING',
    reachHeld,
    probeDetail(
      reachHeld,
      reachProbes,
      `${standing.length} floor row(s) stand on the unplanted tree, and over ${docsAnchorRules().length} anchor ` +
        `rule(s): ${reachCases.join('; ')} — where each rule's whole reach unanchored fires its own row and ` +
        'nobody else\'s, and one block short of that fires nothing',
      (count) => `${count} of the reach floors did not answer their plant:`,
    ),
    'a floor nothing has driven below its bound is a sentence, not a gate — and this one was exactly that for as ' +
      'long as it was a number over a sum, because the number sat three blocks under the run and the plants ' +
      '`DQ03` already makes could never reach it. Stating the bound per anchor rule is what makes it plantable: ' +
      'the claim is that the rule reaches SOMETHING, so taking its whole reach away is a plant the tree can ' +
      'actually be put into. ⚠️ The quiet half is not a formality and it is not a boast: it measures what a ' +
      'bound cannot do, so a rule with spare blocks under it hides a single departure and this case says so in ' +
      'the same breath as the firing half',
  );
}
