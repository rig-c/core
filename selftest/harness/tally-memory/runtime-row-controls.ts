import type { RunTally } from '../run-tally.ts';
import {
  CHILDREN_MARGIN,
  MEMORY_BASE_PATH,
  MEMORY_BASE_SPEC,
  MEMORY_BASE_SPEC_V2,
  MEMORY_MARGIN,
  type MemoryBase,
  type MemoryBaseRow,
  type SuiteRss,
  bunLineOf,
  childrenBound,
  childrenCeiling,
  memoryBaseText,
  memoryCeiling,
  memoryHoleLines,
  memoryRowHole,
  memoryRowName,
  memoryRowOf,
  memoryRuntimeName,
  parseMemoryBase,
  readMemoryBase,
  ty26Verdict,
} from '../tally-resources.ts';
import { probeDetail } from '../../support/report.ts';
import { ROOT } from '../../support/root.ts';

type MemorySay = (name: string, ok: boolean, detail: string, why: string) => void;

export function checkRuntimeRowControls(live: RunTally, say: MemorySay): void {
  // --- TY26: this run is under its platform's ceiling so far ---------------
  //
  // The live half. The whole run's high-water is held at its end, after the tables
  // (`memoryCeiling` in `main`); here the high-water every suite so far has
  // printed is held to the same bound, so a run that is already over says so
  // inside the suite that measures the run. No row for this platform and
  // this Bun's line (issue #1490) is a SKIP and a HOLE naming the command
  // that writes one, never a pass and never a FAIL.
  {
    const base = readMemoryBase(ROOT);
    const sofar = Math.max(0, ...[...live.printedRss.values()].map((r) => r.after));
    const verdict = ty26Verdict(base, process.platform, Bun.version, sofar);
    if (verdict.hole !== null) {
      for (const line of memoryHoleLines('TY26_THIS_RUN_IS_UNDER_ITS_PLATFORMS_MEMORY_CEILING', verdict.hole, `this run's high-water is ${sofar} MB so far`)) console.log(line);
    } else {
      const { entry, bound } = verdict;
      const ty26Probes = verdict.probes;
      const ty26Held = ty26Probes.length === 0;
      say(
        'TY26_THIS_RUN_IS_UNDER_ITS_PLATFORMS_MEMORY_CEILING',
        ty26Held,
        probeDetail(
          ty26Held,
          ty26Probes,
          `the ${memoryRuntimeName(process.platform, Bun.version)} row (this run's Bun is ${Bun.version}) holds a base high-water of ${entry.highWater} MB over ${entry.suites} suite(s) on bun ${entry.bun}, so the bound is ${bound} MB ` +
            `(× ${MEMORY_MARGIN}); the high-water every suite so far printed is ${sofar} MB, and the whole run's is held to the same bound after the tables`,
        ),
        'issue #1121: a per-suite bound would bound the order suites run in, since a suite grows the resident set only past ' +
          'the mark an earlier one left; the final figure is that mark whichever suite set it',
      );
    }
  }

  // --- TY47–TY49: the memory base is a runtime's, row by row (issue #1490) --
  //
  // On linux the same tree peaked at 1,870 MB on Bun 1.2.0 (then the declared
  // minimum) against a 1,853 MB bound written on 1.4.2, whose own nine runs
  // of one day read 1,451–1,699 MB: red on the runtime alone. So a row is one
  // platform's AND one Bun release line's, and `TY26`, `TY40` and the ceiling
  // after the tables hold a run to the row of its own runtime. The three
  // controls drive that selection under planted runtimes through the same
  // functions the live run calls (`ty26Verdict`, `memoryRowOf`,
  // `memoryRowHole`, `memoryCeiling`, `childrenCeiling`, `memoryBaseText`,
  // `parseMemoryBase`), over a planted base of rows no real runtime has.
  {
    const PLANT = 'ty47-platform';
    const rowAt = (platform: string, bun: string, highWater: number, core?: number): MemoryBaseRow => ({
      platform,
      bunLine: bunLineOf(bun) ?? bun,
      entry: { highWater, suites: 9, bun, ...(core === undefined ? {} : { children: { jobs: 4, suites: { core } } }) },
    });
    const planted: MemoryBase = { spec: MEMORY_BASE_SPEC, rows: [rowAt(PLANT, '1.2.0', 1500, 900), rowAt(PLANT, '1.4.2', 1000, 600), rowAt('ty47-other', '1.4.2', 100, 50)] };
    const parentRun = (mb: number): Map<string, SuiteRss> => new Map([['ty47-suite', { after: mb, delta: mb }]]);
    const childRun = (mb: number): Map<string, SuiteRss> => new Map([['core', { after: 0, delta: 0, children: { highWater: mb, unit: 'ty47 child' } }]]);

    // TY47 (a): a peak one MB over the selected row's bound fires on that runtime, at the bound it does not, and the other line's bound is not the one read.
    {
      const probes: string[] = [];
      const read: string[] = [];
      for (const [bun, other] of [
        ['1.4.2', '1.2.0'],
        ['1.2.0', '1.4.2'],
      ] as const) {
        const runtime = memoryRuntimeName(PLANT, bun);
        const row = memoryRowOf(planted, PLANT, bun);
        const otherRow = memoryRowOf(planted, PLANT, other);
        if (row === undefined || otherRow === undefined) {
          probes.push(`the planted ${runtime} row was not selected`);
          continue;
        }
        const bound = Math.floor(row.highWater * MEMORY_MARGIN);
        const over = ty26Verdict(planted, PLANT, bun, bound + 1);
        const at = ty26Verdict(planted, PLANT, bun, bound);
        if (over.hole !== null || over.probes.length !== 1 || !over.probes[0].includes(`${bound + 1} MB`) || !over.probes[0].includes(`${runtime} bound of ${bound} MB`)) {
          probes.push(`a high-water of ${bound + 1} MB under bun ${bun}, one over the ${runtime} bound of ${bound} MB, reads ${JSON.stringify(over)}`);
        }
        if (at.hole !== null || at.probes.length !== 0) probes.push(`a high-water at the ${runtime} bound of ${bound} MB reads ${JSON.stringify(at)}`);
        // The other line's bound, crossed: on this runtime it is no verdict of its own unless it crosses this row's too.
        const otherBound = Math.floor(otherRow.highWater * MEMORY_MARGIN);
        const crossed = ty26Verdict(planted, PLANT, bun, otherBound + 1);
        const wantOver = otherBound + 1 > bound;
        if (crossed.hole !== null || (crossed.probes.length > 0) !== wantOver) {
          probes.push(`${otherBound + 1} MB, one over the ${memoryRuntimeName(PLANT, other)} bound, under bun ${bun} reads ${JSON.stringify(crossed)} where the ${runtime} bound of ${bound} MB makes it ${wantOver ? 'over' : 'held'}`);
        }
        // The ceiling after the tables and the children's, through the row the same selection hands them.
        const final = memoryCeiling(parentRun(bound + 1), row, runtime);
        if (final.verdict !== 'over' || !final.faults[0]?.includes(`${runtime} bound of ${bound} MB`)) probes.push(`the whole run's ceiling over ${bound + 1} MB under bun ${bun} reads ${final.verdict}: ${final.faults.join('; ')}`);
        const figure = row.children?.suites.core ?? 0;
        const childBound = childrenBound(figure);
        const child = childrenCeiling(childRun(childBound + 1), row, runtime);
        const childAt = childrenCeiling(childRun(childBound), row, runtime);
        if (child.verdict !== 'over' || !child.faults[0]?.includes(`${runtime} bound of ${childBound} MB`)) probes.push(`a core child of ${childBound + 1} MB under bun ${bun} reads ${child.verdict}: ${child.faults.join('; ')}`);
        if (childAt.verdict !== 'held') probes.push(`a core child at the ${runtime} bound of ${childBound} MB reads ${childAt.verdict}`);
        read.push(`${runtime}: ${bound + 1} MB is named over ${bound} (${row.highWater} × ${MEMORY_MARGIN}) and ${bound} is not, a core child of ${childBound + 1} MB over ${childBound} (${figure} × ${CHILDREN_MARGIN}), ${otherBound + 1} MB ${wantOver ? 'over' : 'held'}`);
      }
      const held = probes.length === 0;
      say(
        'TY47_A_PLANTED_PEAK_OVER_ITS_RUNTIMES_ROW_IS_NAMED_UNDER_THAT_RUNTIME_AND_ANOTHER_LINES_BOUND_IS_NOT_READ',
        held,
        probeDetail(held, probes, `over a planted base of two Bun lines of one platform: ${read.join('; ')}`),
        'issue #1490: with the base keyed by runtime, the bound a run is held to is chosen before it is read, so a selection that fell to the wrong row or to none ' +
          'would turn a gate into a SKIP everywhere; the plant is the growth the rule claims to see, on each line',
      );
    }

    // TY48 (b): a runtime with no row is the HOLE — a SKIP gutter and the sentence naming the runtime and the command — never a pass and never a FAIL, whatever the figure.
    {
      const probes: string[] = [];
      const name = 'TY48_A_RUNTIME_WITH_NO_ROW_IS_A_SKIP_AND_A_HOLE_NAMING_IT_AND_THE_WRITER_NEVER_A_PASS_OR_A_FAIL';
      const huge = 1_000_000;
      const holes: Array<[string, MemoryBase | null, string, string, readonly string[]]> = [
        ['a Bun line with no row', planted, PLANT, '9.9.0', [`none for ${memoryRowName(PLANT, '9.9')}`, "this run's Bun is 9.9.0", `holds rows for ${memoryRowName(PLANT, '1.2')}, ${memoryRowName(PLANT, '1.4')}`]],
        ['a platform with no row', planted, 'ty48-nowhere', '1.4.2', [`none for ${memoryRowName('ty48-nowhere', '1.4')}`]],
        ['no base file', null, PLANT, '1.4.2', [`there is no ${MEMORY_BASE_PATH}`]],
        ['a version with no major.minor', planted, PLANT, 'canary', ['bun canary, a version with no major.minor']],
      ];
      const read: string[] = [];
      for (const [what, base, platform, bun, wants] of holes) {
        const verdict = ty26Verdict(base, platform, bun, huge);
        if (verdict.hole === null) {
          probes.push(`${what} (${memoryRuntimeName(platform, bun)}) is held to a row: ${JSON.stringify(verdict)}`);
          continue;
        }
        const missing = [...wants, '`bun selftest.ts --memory-base`'].filter((w) => !verdict.hole?.includes(w));
        if (missing.length > 0) probes.push(`${what}: the HOLE ${JSON.stringify(verdict.hole)} does not say ${missing.map((w) => JSON.stringify(w)).join(', ')}`);
        if (memoryRowHole(base, platform, bun) !== verdict.hole) probes.push(`${what}: TY26's HOLE and TY40's differ`);
        const lines = memoryHoleLines(name, verdict.hole);
        const gutters = lines.map((line) => /^ {2}(PASS|FAIL|SKIP) {2}/.exec(line)?.[1] ?? null);
        if (gutters[0] !== 'SKIP' || gutters[1] !== null || !lines[1].startsWith('          ⚠️ HOLE: ')) probes.push(`${what}: the lines print gutters ${JSON.stringify(gutters)}: ${JSON.stringify(lines)}`);
        const row = memoryRowOf(base, platform, bun);
        const final = memoryCeiling(parentRun(huge), row, memoryRuntimeName(platform, bun));
        const child = childrenCeiling(childRun(huge), row, memoryRuntimeName(platform, bun));
        if (final.verdict !== 'no base' || final.faults.length > 0 || child.verdict !== 'no base' || child.faults.length > 0) {
          probes.push(`${what}: the ceilings after the tables read ${final.verdict} and ${child.verdict} over ${huge} MB, where they are no verdict`);
        }
        read.push(`${what} -> ${verdict.hole.slice(0, verdict.hole.indexOf(' — '))}`);
      }
      // The other side: a runtime that has its row is no HOLE.
      if (memoryRowHole(planted, PLANT, '1.4.2') !== null) probes.push(`${memoryRuntimeName(PLANT, '1.4.2')} has its row and still reads a HOLE`);
      const held = probes.length === 0;
      say(
        name,
        held,
        probeDetail(held, probes, `under ${huge} MB, each of these is a SKIP line and a HOLE line, and the ceilings after the tables no verdict: ${read.join('; ')}; a runtime with its row is no HOLE`),
        'issue #1490: on Bun 1.2.0 (then the declared minimum), TY26 and TY40 were red against a base written on 1.4.2 — a gate nobody can keep there; ' +
          'with no row for the runtime the honest verdict is that nothing was measured, which a PASS would hide and a FAIL would blame on the tree',
      );
    }

    // TY49 (c): the row is the Bun's major.minor, not its full version — 1.4.9 is held to the 1.4 row, 1.40.1 to 1.40's, 1.5.0 to none — and only the writer makes it.
    {
      const probes: string[] = [];
      const lines: MemoryBase = { spec: MEMORY_BASE_SPEC, rows: [rowAt(PLANT, '1.3.11', 300), rowAt(PLANT, '1.4.2', 1000), rowAt(PLANT, '1.40.0', 5000)] };
      for (const [bun, want] of [
        ['1.4.9', 1000],
        ['1.4.2', 1000],
        ['1.4.0-canary.3+abc', 1000],
        ['1.40.1', 5000],
        ['1.3.11', 300],
        ['1.5.0', null],
        ['1', null],
      ] as const) {
        const got = memoryRowOf(lines, PLANT, bun)?.highWater ?? null;
        if (got !== want) probes.push(`bun ${bun} selects the row holding ${String(got)} MB where the ${want === null ? 'rule is none' : `row of its line holds ${want} MB`}`);
      }
      // The writer replaces the row of the written Bun's line — a 1.4.9 run's row is the 1.4 row, not a new one — and keeps the rest, in line order.
      const rewritten = parseMemoryBase(memoryBaseText(lines, PLANT, { highWater: 1111, suites: 9, bun: '1.4.9' }));
      const shape = rewritten.rows.map((row) => `${row.bunLine}:${row.entry.highWater}:${row.entry.bun}`).join(', ');
      if (shape !== '1.3:300:1.3.11, 1.4:1111:1.4.9, 1.40:5000:1.40.0') probes.push(`a 1.4.9 run's row, written over the planted rows, reads ${shape}`);
      // The reader refuses a row whose line is not its own Bun's (typed, not written) and two rows of one line.
      const refusals: Array<[string, string, string]> = [
        ['a typed bunLine', JSON.stringify({ spec: MEMORY_BASE_SPEC, rows: [{ platform: PLANT, bunLine: '1.5', highWater: 9, suites: 1, bun: '1.4.2' }] }), 'so this row was typed'],
        ['two rows of one line', JSON.stringify({ spec: MEMORY_BASE_SPEC, rows: [1, 2].map((n) => ({ platform: PLANT, bunLine: '1.4', highWater: 9, suites: 1, bun: `1.4.${n}` })) }), `holds two rows for ${memoryRowName(PLANT, '1.4')}`],
        ['a row with no major.minor', JSON.stringify({ spec: MEMORY_BASE_SPEC, rows: [{ platform: PLANT, bunLine: '1.4', highWater: 9, suites: 1, bun: 'x' }] }), 'states no Bun version with a major.minor'],
      ];
      const refused: string[] = [];
      for (const [what, text, words] of refusals) {
        try {
          parseMemoryBase(text);
          probes.push(`${what} was read`);
        } catch (err) {
          if ((err as Error).message.includes(words)) refused.push(what);
          else probes.push(`${what} was refused as ${JSON.stringify((err as Error).message)}, not by "${words}"`);
        }
      }
      // A `/2` document, keyed by platform alone, reads as one row per entry of its own Bun's line, and the writer writes it back as `/3`.
      const v2 = JSON.stringify({ spec: MEMORY_BASE_SPEC_V2, platforms: { [PLANT]: { highWater: 1000, suites: 9, bun: '1.4.2' }, 'ty49-other': { highWater: 50, suites: 9, bun: '1.3.11' } } });
      const migrated = parseMemoryBase(v2);
      const back = parseMemoryBase(memoryBaseText(migrated, PLANT, { highWater: 1000, suites: 9, bun: '1.4.2' }));
      const migratedShape = back.rows.map((row) => `${memoryRowName(row.platform, row.bunLine)}:${row.entry.highWater}`).join(', ');
      if (back.spec !== MEMORY_BASE_SPEC || migratedShape !== `${memoryRowName(PLANT, '1.4')}:1000, ${memoryRowName('ty49-other', '1.3')}:50`) {
        probes.push(`a ${MEMORY_BASE_SPEC_V2} document reads and writes back as ${back.spec} ${migratedShape}`);
      }
      const held = probes.length === 0;
      say(
        'TY49_A_RUNS_ROW_IS_ITS_BUNS_MAJOR_MINOR_NOT_ITS_FULL_VERSION_AND_ONLY_THE_WRITER_KEYS_ONE',
        held,
        probeDetail(
          held,
          probes,
          `over rows of bun 1.3, 1.4 and 1.40: 1.4.9, 1.4.2 and a 1.4 canary select 1.4's, 1.40.1 selects 1.40's, 1.3.11 1.3's, and 1.5.0 and "1" none; ` +
            `a 1.4.9 run's write replaces the 1.4 row and keeps the rest in line order (${shape}); the reader refuses ${refused.join(', ')}; ` +
            `a ${MEMORY_BASE_SPEC_V2} document reads as rows of its entries' own lines and writes back as ${MEMORY_BASE_SPEC} (${migratedShape})`,
        ),
        'issue #1490: keyed by the full version, every patch release would be a row nobody has written and the control a SKIP on it; ' +
          'keyed by the platform alone, the declared minimum was red on the runtime; and a key typed by hand would go stale like any hand-kept table',
      );
    }
  }

}
