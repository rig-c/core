import { ORACLE_DEFAULT_DT } from '../pose_oracle.ts';
import { GATE_BLOCKS, type GateBlock, type GateVerdict, type BlockVerdict, type GateRow } from './schema.ts';

/**
 * The raw census (issue #966): per block, the rows exact, off and skipped
 * under the merged run, the worst distance in ulps with its row, and the names
 * of rows that differ. The stepped and per-skin summaries follow.
 */
export function rawCensusLines(rows: readonly GateRow[]): string[] {
  const out: string[] = ['', 'raw census (full doubles, tolerance 0; worst in ulps over the bones\' matrix and origin and every vertex):'];
  for (const block of GATE_BLOCKS) {
    const judged = rows.filter((r) => r.blocks !== null);
    const exact = judged.filter((r) => r.blocks?.[block].verdict === 'IDENTICAL');
    const off = judged.filter((r) => r.blocks?.[block].verdict === 'DIFF');
    const skip = judged.filter((r) => r.blocks?.[block].verdict === 'SKIP');
    let worst = 0;
    let at = '';
    for (const r of judged) {
      const w = r.blocks?.[block].worst ?? 0;
      if (w > worst) {
        worst = w;
        at = r.name;
      }
    }
    out.push(`  RAW   ${block}: ${exact.length} exact, ${off.length} off, ${skip.length} SKIP; worst ${worst} ulp${at === '' ? '' : ` (${at})`}${off.length === 0 ? '' : ` — off: ${off.map((r) => r.name).join(', ')}`}`);
  }
  const stepped = rows.filter((r) => r.stepped !== undefined);
  const sOff = stepped.filter((r) => r.stepped?.verdict === 'DIFF');
  out.push(`  RAW   stepped (--physics step --dt ${ORACLE_DEFAULT_DT}): ${stepped.filter((r) => r.stepped?.verdict === 'IDENTICAL').length} exact, ${sOff.length} off, ${stepped.filter((r) => r.stepped?.verdict === 'SKIP').length} SKIP${sOff.length === 0 ? '' : ` — off: ${sOff.map((r) => r.name).join(', ')}`}`);
  const runs = rows.flatMap((r) => (r.perSkin ?? []).map((k) => ({ row: r.name, k })));
  out.push(`  RAW   per skin: ${runs.length} run(s), ${runs.filter((x) => x.k.verdict === 'IDENTICAL').length} exact, ${runs.filter((x) => x.k.verdict === 'DIFF').length} off, ${runs.filter((x) => x.k.verdict === 'SKIP').length} SKIP`);
  return out;
}

/** The verdict line. */
export function gateVerdict(rows: readonly GateRow[]): { ok: boolean; line: string } {
  const count = (v: GateVerdict): number => rows.filter((r) => r.verdict === v).length;
  const on = (block: GateBlock, v: BlockVerdict): number => rows.filter((r) => r.blocks?.[block].verdict === v).length;
  const stepped = (v: BlockVerdict): number => rows.filter((r) => r.stepped?.verdict === v).length;
  const several = rows.filter((r) => (r.perSkin?.length ?? 0) > 0);
  const runs = several.flatMap((r) => r.perSkin ?? []);
  const skin = (v: BlockVerdict): number => runs.filter((k) => k.verdict === v).length;
  const skinStepped = (v: BlockVerdict): number => runs.filter((k) => k.stepped.verdict === v).length;
  const blockDiff = [...rows, ...runs].some((r) => GATE_BLOCKS.some((b) => r.blocks?.[b].verdict === 'DIFF'));
  const ok = !blockDiff && count('DIFF') === 0 && count('REFUSED') === 0 && stepped('DIFF') === 0 && skin('DIFF') === 0 && skinStepped('DIFF') === 0;
  return {
    ok,
    line:
      `${ok ? 'GREEN' : 'RED'} — ${rows.length} row(s): ` +
      GATE_BLOCKS.map((b) => `${b} ${on(b, 'IDENTICAL')} IDENTICAL, ${on(b, 'SKIP')} SKIP, ${on(b, 'DIFF')} DIFF`).join('; ') +
      `; ${count('REFUSED')} REFUSED; stepped (--physics step --dt ${ORACLE_DEFAULT_DT}) bones ${stepped('IDENTICAL')} IDENTICAL, ${stepped('SKIP')} SKIP, ${stepped('DIFF')} DIFF` +
      `; per skin (--skin <name>): ${several.length} row(s) declaring several skins, ${runs.length} skin run(s) ${skin('IDENTICAL')} IDENTICAL, ${skin('SKIP')} SKIP, ${skin('DIFF')} DIFF, stepped ${skinStepped('IDENTICAL')} IDENTICAL, ${skinStepped('SKIP')} SKIP, ${skinStepped('DIFF')} DIFF`,
  };
}
