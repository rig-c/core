import { MOVED_ASSERTIONS } from '../../src/assertions/model/index.ts';
import { sumTallies, type DerivationTally } from '../rig_facts.ts';
import { sumPosedTallies } from './ask.ts';
import { VERDICT_PROFILES, type PosedFactTally, type VerdictRow } from './types.ts';

function formatFactSection(
  rowName: string,
  cutLabel: string,
  tallies: readonly PosedFactTally[],
  posed: Map<string, PosedFactTally>,
  lines: string[],
): boolean {
  sumPosedTallies(posed, tallies);
  const diff = tallies.filter((t) => t.differing.length > 0);
  if (diff.length === 0) {
    lines.push(`  IDENTICAL  ${rowName}  ${cutLabel}'s facts: ${tallies.map((t) => `${t.family} ${t.equal}/${t.questions}`).join(', ')}`);
  } else {
    for (const t of diff) {
      const d = t.differing[0];
      lines.push(`  DIFFERING  ${rowName}  ${cutLabel}'s facts: ${t.family}: ${t.differing.length} question(s), the first ${d.question.slice(0, 200)}`);
      lines.push(`               spine-core: ${d.spine.slice(0, 400)}`);
      lines.push(`               model:      ${d.model.slice(0, 400)}`);
    }
  }
  for (const t of tallies) {
    for (const r of t.refused) {
      lines.push(`  REFUSED    ${rowName}  ${cutLabel}'s facts: ${t.family}: ${r.question.slice(0, 200)} — the core: ${r.why.slice(0, 300)}`);
    }
  }
  return diff.length > 0;
}

/** Every row's lines, then the verdict line; `ok` is the exit-0 reading, `empty` the exit-2 one. */
export function verdictLines(rows: readonly VerdictRow[]): { lines: string[]; ok: boolean; empty: boolean; refusedByCore: number } {
  const lines: string[] = [];
  let cells = 0;
  let differing = 0;
  const refusedByCore = new Map<string, number>();
  let walks = 0;
  let walksDiffering = 0;
  let facts = 0;
  let factsDiffering = 0;
  let factRows = 0;
  let factRowsDiffering = 0;
  const derivations = new Map<string, DerivationTally>();
  const posed = new Map<string, PosedFactTally>();
  let posedRows = 0;
  let posedRowsDiffering = 0;
  let cut4c5Rows = 0;
  let cut4c5RowsDiffering = 0;
  let steppedRows = 0;
  let steppedRowsDiffering = 0;
  for (const row of rows) {
    if (row.refused !== null) {
      lines.push(`  REFUSED    ${row.name} — ${row.refused}`);
      continue;
    }
    for (const cell of row.cells) {
      cells++;
      if (cell.identical) lines.push(`  IDENTICAL  ${row.name}  ${cell.code} [${cell.profile}]  ${cell.spine.length} line(s)`);
      else if (cell.refused !== undefined) {
        refusedByCore.set(cell.refused.route, (refusedByCore.get(cell.refused.route) ?? 0) + 1);
        lines.push(`  REFUSED    ${row.name}  ${cell.code} [${cell.profile}] — the core refused it by name, ${cell.refused.route}: ${cell.refused.why.slice(0, 300)}`);
        lines.push(`               spine-core: ${JSON.stringify(cell.spine)}`);
      } else {
        differing++;
        lines.push(`  DIFFERING  ${row.name}  ${cell.code} [${cell.profile}]`);
        lines.push(`               spine-core: ${JSON.stringify(cell.spine)}`);
        lines.push(`               model:      ${JSON.stringify(cell.model)}`);
      }
    }
    if (row.walk !== null) {
      walks++;
      if (row.walk.identical) lines.push(`  IDENTICAL  ${row.name}  the skins' walk`);
      else {
        walksDiffering++;
        lines.push(`  DIFFERING  ${row.name}  the skins' walk`);
        lines.push(`               spine-core: ${row.walk.spine.slice(0, 400)}`);
        lines.push(`               model:      ${row.walk.model.slice(0, 400)}`);
      }
    }
    for (const fact of row.facts ?? []) {
      facts++;
      if (fact.identical) lines.push(`  IDENTICAL  ${row.name}  the facts: ${fact.family}`);
      else {
        factsDiffering++;
        lines.push(`  DIFFERING  ${row.name}  the facts: ${fact.family}`);
        lines.push(`               spine-core: ${fact.spine.slice(0, 400)}`);
        lines.push(`               model:      ${fact.model.slice(0, 400)}`);
      }
    }
    if (row.rigFacts !== undefined && row.rigFacts !== null) {
      factRows++;
      sumTallies(derivations, row.rigFacts.derivations);
      if (row.rigFacts.differing.length === 0) lines.push(`  IDENTICAL  ${row.name}  cut 4c-2's facts`);
      else {
        factRowsDiffering++;
        for (const d of row.rigFacts.differing) {
          lines.push(`  DIFFERING  ${row.name}  cut 4c-2's facts: ${d.family}`);
          lines.push(`               spine-core: ${d.spine.slice(0, 400)}`);
          lines.push(`               model:      ${d.model.slice(0, 400)}`);
        }
      }
    }
    if (row.posedFacts !== undefined && row.posedFacts !== null) {
      posedRows++;
      if (formatFactSection(row.name, 'cut 4c-3', row.posedFacts, posed, lines)) posedRowsDiffering++;
    }
    if (row.cut4c5Facts !== undefined && row.cut4c5Facts !== null) {
      cut4c5Rows++;
      if (formatFactSection(row.name, 'cut 4c-5', row.cut4c5Facts, posed, lines)) cut4c5RowsDiffering++;
    }
    if (row.steppedFacts !== undefined && row.steppedFacts !== null) {
      steppedRows++;
      if (formatFactSection(row.name, 'cut 4c-5a', row.steppedFacts, posed, lines)) steppedRowsDiffering++;
    }
  }
  const refused = rows.filter((r) => r.refused !== null).length;
  const empty = cells === 0;
  const refusedCells = [...refusedByCore.values()].reduce((x, y) => x + y, 0);
  const ok =
    !empty &&
    differing === 0 &&
    walksDiffering === 0 &&
    factsDiffering === 0 &&
    factRowsDiffering === 0 &&
    posedRowsDiffering === 0 &&
    cut4c5RowsDiffering === 0 &&
    steppedRowsDiffering === 0;
  for (const row of derivations.values()) {
    lines.push(
      `  DERIVED    ${row.derivation} — ${row.equal} of ${row.values} equal the runtime's${row.statedAlone === null ? '' : `, the stated number alone ${row.statedAlone}`}`,
    );
  }
  for (const t of posed.values()) {
    lines.push(
      `  POSED      ${t.family} — ${t.equal} of ${t.questions} question(s) answered alike, ${t.values} number(s) in spine-core's answers, ${t.refused.length} refused by the core by name, ${t.differing.length} differing`,
    );
  }
  lines.push(
    `${empty ? 'NOTHING COMPARED' : !ok ? 'DIFFERING' : refusedCells > 0 ? 'IDENTICAL BUT FOR REFUSALS BY NAME' : 'IDENTICAL'} — ${rows.length} recipe(s), ${refused} refused; ` +
      `${cells} line set(s) compared (${MOVED_ASSERTIONS.length} moved assertion(s) × ${VERDICT_PROFILES.length} profile(s)), ${cells - differing - refusedCells} identical, ${differing} differing` +
      `${refusedCells > 0 ? `, ${refusedCells} refused by the core by name (${[...refusedByCore].map(([route, n]) => `${n} × ${route}`).join('; ')})` : ''}; ` +
      `${walks} skins' walk(s) compared, ${walks - walksDiffering} identical, ${walksDiffering} differing; ` +
      `${facts} fact family reading(s) compared, ${facts - factsDiffering} identical, ${factsDiffering} differing; ` +
      `${factRows} build(s)' cut 4c-2 facts compared, ${factRows - factRowsDiffering} identical, ${factRowsDiffering} differing; ` +
      `${posedRows} build(s)' cut 4c-3 facts compared, ${posedRows - posedRowsDiffering} identical, ${posedRowsDiffering} differing; ` +
      `${cut4c5Rows} build(s)' cut 4c-5 facts compared, ${cut4c5Rows - cut4c5RowsDiffering} identical, ${cut4c5RowsDiffering} differing; ` +
      `${steppedRows} build(s)' cut 4c-5a facts compared, ${steppedRows - steppedRowsDiffering} identical, ${steppedRowsDiffering} differing`,
  );
  return { lines, ok, empty, refusedByCore: refusedCells };
}
