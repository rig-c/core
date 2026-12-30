import type { Chord, ChordsFor, LineRun, Run } from './state.ts';

// ---------------------------------------------------------------------------
// named lines (issue #1326, docs/MESH_REDUCTION.md §11)
// ---------------------------------------------------------------------------

/**
 * The input's lines as the steps read them, or null when `lines` was left out. An open line's two ends and every
 * vertex two lines list — a crossing or the end of a shared run — are added to the protected vertices: an end has one
 * neighbour on the line, so no chord can stand for it, and removing a shared vertex would make two chains disagree
 * about where they meet. Every other line vertex stays a candidate, held by the steps to its line.
 */
export function lineRunOf(run: Run): LineRun | null {
  const declared = run.input.lines;
  if (declared === undefined) return null;
  const of = new Map<number, number[]>();
  const at = declared.map((line, li) => {
    const here = new Map<number, number>();
    line.vertices.forEach((v, k) => {
      here.set(v, k);
      const list = of.get(v);
      if (list === undefined) of.set(v, [li]);
      else list.push(li);
    });
    return here;
  });
  for (const line of declared) {
    if (!line.closed) {
      run.protectedVertices.add(line.vertices[0]);
      run.protectedVertices.add(line.vertices[line.vertices.length - 1]);
    }
  }
  if (run.plant !== 'line-crossings-unkept') for (const [v, list] of of) if (list.length > 1) run.protectedVertices.add(v);
  return { lines: declared, of, at };
}

/** The lines an operation removing `vertices` touches — those listing any of them — ascending, which is declared order. */
export function touchedLines(run: Run, vertices: readonly number[]): number[] {
  const out = new Set<number>();
  for (const v of vertices) for (const li of run.lines!.of.get(v) ?? []) out.add(li);
  return [...out].sort((a, b) => a - b);
}

/** What a line asks before its row: a closed line keeps three vertices and an open one its ends. Null when the operation leaves both. */
export function lineStructure(run: Run, vertices: readonly number[], touched: readonly number[]): string | null {
  const { work } = run;
  for (const li of touched) {
    const line = run.lines!.lines[li];
    const kept = line.vertices.filter((v) => work.alive[v] && !vertices.includes(v)).length;
    if (line.closed && kept < 3) return `line "${line.name}": removing ${vertices.join(', ')} would leave ${kept} of its vertices kept; required at least 3 on a closed line`;
    if (!line.closed && (vertices.includes(line.vertices[0]) || vertices.includes(line.vertices[line.vertices.length - 1]))) {
      return `line "${line.name}": removing ${vertices.join(', ')} would remove an end of the open line; required both ends kept`;
    }
  }
  return null;
}

/**
 * The chords a removal must keep (`ChordsFor`), or null when no declared line is touched or a plant takes the chords
 * away: for each line listing `v`, its kept neighbours before and after `v` in listed order (wrapping on a closed
 * line), skipping what the operation has already removed. A side with no kept neighbour — an open line's end — has
 * no chord.
 */
export function chordsForRun(run: Run, vertices: readonly number[]): ChordsFor {
  if (run.lines === null || run.plant === 'line-chord-unconstrained' || run.plant === 'line-join-unchecked') return null;
  if (!vertices.some((v) => run.lines!.of.has(v))) return null;
  const { work } = run;
  const lines = run.lines;
  return (v, gone) => {
    const out: Chord[] = [];
    for (const li of lines.of.get(v) ?? []) {
      const line = lines.lines[li];
      const list = line.vertices;
      const k = lines.at[li].get(v)!;
      const keptAt = (i: number): boolean => work.alive[list[i]] && !gone.has(list[i]) && list[i] !== v;
      let a = -1;
      let c = -1;
      for (let step = 1; step < list.length; step++) {
        const i = k - step;
        if (i < 0 && !line.closed) break;
        const j = (i + list.length) % list.length;
        if (keptAt(j)) {
          a = list[j];
          break;
        }
      }
      for (let step = 1; step < list.length; step++) {
        const i = k + step;
        if (i >= list.length && !line.closed) break;
        const j = i % list.length;
        if (keptAt(j)) {
          c = list[j];
          break;
        }
      }
      if (a !== -1 && c !== -1 && a !== c) out.push({ a, c, line: line.name });
    }
    return out;
  };
}
