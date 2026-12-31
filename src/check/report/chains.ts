import type { CheckReport, AnimationCheck } from '../types.ts';
import { f2, finite } from './format.ts';

/** One drift, as the table says it: distance, slot, frame. */
function driftPhrase(drift: number, slot: string | null, frame: number): string {
  if (slot === null) return 'no slot attributable';
  return `${drift.toFixed(1)} px ${JSON.stringify(slot)} f${String(frame).padStart(4, '0')}`;
}

/** One set, broken down by chain — see `ChainCheck`. */
export function chainTable(anim: AnimationCheck): string[] {
  if (anim.chains.length === 0) return [];
  const out: string[] = [];
  out.push(
    `     chains     ${anim.chains.length} from the candidate's own bone tree — the roster is at the foot of the report`,
  );
  out.push(
    `       ${'chain'.padEnd(20)} ${'slots'.padStart(6)}   ${'worst slot drift'.padEnd(33)} ` +
      `${'mean'.padStart(8)}   ${'MAE in it'.padStart(9)}   ${'share'.padStart(6)}`,
  );
  // Derivation order rather than worst-first, so the same row is in the same place
  // in every set's table and a run can be read down a column.
  for (const chain of anim.chains) {
    const share = finite(`chain ${JSON.stringify(chain.chain)} percentage`, chain.maeShare * 100);
    const mean = chain.driftSamples === 0 ? '—' : `${chain.meanDrift.toFixed(1)} px`;
    out.push(
      `       ${chain.chain.padEnd(20)} ${`${chain.drewSlots}/${chain.slots}`.padStart(6)}   ` +
        `${driftPhrase(chain.worstDrift, chain.worstDriftSlot, chain.worstDriftFrame).padEnd(33)} ` +
        `${mean.padStart(8)}   ${f2(chain.mae).padStart(9)}   ${`${share.toFixed(1)}%`.padStart(6)}`,
    );
  }
  if (anim.unattributedError > 0 && anim.chainDenominator > 0) {
    const share = finite(`set ${JSON.stringify(anim.dir)} unattributed percentage`, (anim.unattributedError / anim.chainDenominator) * 100);
    out.push(
      `       ${'(unattributed)'.padEnd(20)} ${'—'.padStart(6)}   ${'—'.padEnd(33)} ${'—'.padStart(8)}   ` +
        `${'—'.padStart(9)}   ${`${share.toFixed(1)}%`.padStart(6)}`,
    );
  }
  out.push(
    "                ⤷ share is of this set's own difference over the REFERENCE's drawn pixels, split by nearest ink; " +
      '`MAE in it` is that same error per pixel. The rule, the denominator and what a 0 % row means are under ' +
      '"chains" at the foot of the report.',
  );
  return out;
}

/** One line per chain across every set, plus the roster the names refer to. */
export function chainFoot(report: CheckReport): string[] {
  if (report.chains.length === 0) return [];
  const out: string[] = [];
  out.push('  ── chains ──');
  out.push(
    "  Cut from the CANDIDATE's own bone tree at every branch point: a chain runs from a root or a fork down to the",
  );
  out.push(
    '  next fork, a single-bone chain that is itself a fork folds into its parent, and each is named after the first',
  );
  out.push(
    '  bone in it that carries a slot. The reference is still nothing but pixels — this is your figure decomposed,',
  );
  out.push('  not the reference’s, which is what keeps it inside the ladder’s honesty rule.');
  out.push('');
  out.push("  MAE share divides the difference over the REFERENCE's own drawn pixels — the denominator from the MAE");
  out.push('  line above, which nothing you draw can grow — and splits it by giving each of those pixels to the chain');
  out.push('  whose ink is NEAREST it. So the shares are a partition and add to the whole, and no chain can look');
  out.push('  better by drawing more: growing its ink only pulls more of the reference’s pixels, and their error,');
  out.push('  into it. `MAE in it` is the same error per pixel it took, and it is the column that separates a chain');
  out.push('  that is WRONG from one that is merely large — a head and its features cover a lot of a figure and can');
  out.push('  carry a third of the error at a below-average figure per pixel.');
  out.push('');
  out.push('  ⚠️ Two things the split cannot do, both of which show rather than hide. Reference ink further from your');
  out.push('  ink than the part’s own size is left `(unattributed)` instead of blamed on a neighbour, so a part that');
  out.push('  has left its place stops being charged to whatever is next to it. And a chain that draws NOTHING seeds');
  out.push('  nothing and reads 0 % — which is why the slots column is beside the share: 0 % on 0 slots drawn is the');
  out.push('  loudest row here, not the quietest.');
  out.push(`    ${'chain'.padEnd(20)} ${'bones'.padEnd(57)} slots`);
  for (const chain of report.chains) {
    out.push(
      `    ${chain.name.padEnd(20)} ${chain.bones.join(', ').padEnd(57)} ` +
        `${chain.slots.length === 0 ? '(draws nothing)' : chain.slots.join(', ')}`,
    );
  }
  const rows = chainRollup(report);
  if (rows.length === 0) return out;
  out.push('');
  out.push(
    `    ${'chain'.padEnd(20)} ${'worst slot drift across every set'.padEnd(56)} ` +
      `${'mean'.padStart(8)}   ${'MAE in it'.padStart(9)}   ${'share'.padStart(6)}`,
  );
  for (const row of rows) {
    const where = row.set === null ? '' : ` in ${row.set}/f${String(row.frame).padStart(4, '0')}`;
    const worst =
      row.slot === null ? 'no slot attributable in any set' : `${row.drift.toFixed(1)} px ${JSON.stringify(row.slot)}${where}`;
    const path = `chain ${JSON.stringify(row.chain)}`;
    const mae = finite(path + ' MAE', row.pixels === 0 ? 0 : row.error / row.pixels);
    const share = finite(path + ' percentage', row.share * 100);
    const mean = row.samples === 0 ? '—' : `${row.mean.toFixed(1)} px`;
    out.push(
      `    ${row.chain.padEnd(20)} ${worst.padEnd(56)} ${mean.padStart(8)}   ` +
        `${mae.toFixed(2).padStart(9)}   ` +
        `${`${share.toFixed(1)}%`.padStart(6)}`,
    );
  }
  out.push('');
  return out;
}

interface ChainRollup {
  chain: string;
  drift: number;
  slot: string | null;
  set: string | null;
  frame: number;
  mean: number;
  samples: number;
  error: number;
  pixels: number;
  share: number;
}

/**
 * Each chain's worst reading anywhere in the run, worst share first.
 *
 * Worst-first here and derivation order in the per-set tables, deliberately: this
 * is the line a run’s README quotes, so it is ranked by what to fix, while a table
 * printed once per set is ranked so the sets line up.
 */
function chainRollup(report: CheckReport): ChainRollup[] {
  const rows = new Map<string, ChainRollup>();
  let denominator = 0;
  for (const anim of report.animations) {
    if (anim.compared === 0) continue;
    denominator = finite('chain denominator total', denominator + anim.chainDenominator);
    for (const chain of anim.chains) {
      const row = rows.get(chain.chain) ?? {
        chain: chain.chain,
        drift: 0,
        slot: null,
        set: null,
        frame: -1,
        mean: 0,
        samples: 0,
        error: 0,
        pixels: 0,
        share: 0,
      };
      if (chain.worstDriftSlot !== null && chain.worstDrift > row.drift) {
        row.drift = chain.worstDrift;
        row.slot = chain.worstDriftSlot;
        row.set = anim.dir;
        row.frame = chain.worstDriftFrame;
      }
      row.mean = row.mean * row.samples + chain.meanDrift * chain.driftSamples;
      row.samples += chain.driftSamples;
      row.mean = row.samples === 0 ? 0 : row.mean / row.samples;
      row.error += chain.error;
      row.pixels += chain.referencePixels;
      const path = `chain ${JSON.stringify(chain.chain)}`;
      finite(path + ' samples', row.samples);
      finite(path + ' mean drift', row.mean);
      finite(path + ' total error', row.error);
      finite(path + ' reference pixels', row.pixels);
      rows.set(chain.chain, row);
    }
  }
  const out = [...rows.values()];
  for (const row of out) row.share = denominator === 0 ? 0 : row.error / denominator;
  return out.sort((a, b) => b.share - a.share);
}
