import { readerProperties } from './fixture.ts';

/** One row of the table `docs/AUTHORING.md` §3.5.2.1 states. */
export interface ReaderRow {
  line: number;
  property: string;
  local: boolean;
  reader: string;
  /** `null` = the cell says `none`. */
  floor: number | null;
  ceiling: number | null;
}

/**
 * Parse the table out of the shipped guide.
 *
 * The row form is fixed and narrow on purpose: five cells, the first one of the
 * six property names in backticks and the second `true` or `false` in backticks.
 * A table that stops matching that form yields zero rows, which RD01 refuses.
 */
export function readerTableRows(text: string): { rows: ReaderRow[]; faults: string[] } {
  const rows: ReaderRow[] = [];
  const faults: string[] = [];
  const props = new Set(readerProperties());
  const bare = (cell: string): string => cell.replace(/[`*]/g, '').trim();
  text.split('\n').forEach((line, i) => {
    if (!line.trimStart().startsWith('|')) return;
    const cells = line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
    if (cells.length !== 5) return;
    const property = bare(cells[0]);
    const flag = bare(cells[1]);
    if (!props.has(property) || (flag !== 'true' && flag !== 'false')) return;
    const at = `docs/AUTHORING.md:${i + 1}`;
    // `` `FromScaleX`, world `` — the class and the branch, cross-checked here.
    const reads = /^`(From[A-Za-z]+)`,\s*(world|local)$/.exec(cells[2].trim());
    if (reads === null) {
      faults.push(`${at}  the "Reads" cell is ${JSON.stringify(cells[2])}; wanted \`FromX\`, world|local`);
      return;
    }
    if (reads[2] !== (flag === 'true' ? 'local' : 'world')) {
      faults.push(`${at}  the "Reads" cell says ${reads[2]} and the \`"local"\` cell says ${flag}`);
      return;
    }
    // `none`, or a backticked number followed by `reached` / `approached`.
    const bound = (cell: string, which: string): { value: number | null } | null => {
      if (bare(cell) === 'none') return { value: null };
      const found = /^`(-?[\d.]+)`,\s*(reached|approached)$/.exec(cell.trim());
      if (found === null) {
        faults.push(
          `${at}  the ${which} cell is ${JSON.stringify(cell)}; wanted \`none\` or \`<number>\`, reached|approached`,
        );
        return null;
      }
      return { value: Number(found[1]) };
    };
    const floor = bound(cells[3], 'floor');
    const ceiling = bound(cells[4], 'ceiling');
    if (floor === null || ceiling === null) return;
    rows.push({ line: i + 1, property, local: flag === 'true', reader: reads[1], floor: floor.value, ceiling: ceiling.value });
  });
  return { rows, faults };
}
