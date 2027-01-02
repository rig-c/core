import { spawnSync } from 'node:child_process';
import {
  type ChildrenBaseWrite,
  type ChildrenWrite,
  type GivenDocument,
  childrenFiguresText,
  mergedChildrenBase,
  sortedFigures,
  writtenChildren,
} from '../run-tally.ts';
import {
  type ChildrenFigures,
  MEMORY_BASE_SPEC,
  type MemoryBase,
  type MemoryBaseEntry,
  type MemoryBaseRow,
  type SuiteChildren,
  bunLineOf,
  memoryRowOf,
  memoryRuntimeName,
  parseMemoryBase,
} from '../tally-resources.ts';
import { probeDetail } from '../../support/report.ts';
import { ROOT } from '../../support/root.ts';
import type { ShardMiniature, ShardSay } from './miniature.ts';

export function checkChildrenBaseControls(say: ShardSay, m: ShardMiniature): void {
  const { miniature, shardsOf } = m;
  // --- TY41: the merge writes each suite's children's figure off the documents it read, and a red merge writes nothing (#1144, #1166) --
  //
  // `--memory-base-children` writes what `mergedChildrenBase` hands back, after
  // `main`'s every exit. The miniature's shards carry forged children's peaks
  // in their records — the field a live shard's `rss` carries — and the run's
  // figures have to be each suite's largest over the documents; the written
  // ones every tracked figure kept and the other suites' added (issue #1166;
  // `TY43` holds the writer's every case), at the `--jobs` they state, with
  // the entry's parent half and every other platform as the base held them.
  // The plant is a red shard: the same documents with `beta` failing, and the
  // same forged to claim exit 2 over the failure (`TY30`'s forgery).
  {
    const PLATFORM = 'zeta';
    const PEAKS: Record<string, SuiteChildren> = {
      alpha: { highWater: 300, unit: 'unit a' },
      beta: { highWater: 700, unit: 'unit b' },
      gamma: { highWater: 500, unit: 'unit c' },
      delta: { highWater: 650, unit: 'unit d' },
    };
    const forge = (given: GivenDocument[], peaks: Record<string, SuiteChildren>, jobsOf: (i: number) => number = () => 2, platform = PLATFORM): GivenDocument[] =>
      given.map((g) => ({
        ...g,
        doc: {
          ...g.doc,
          platform,
          jobs: jobsOf(g.doc.shard.i),
          run: g.doc.run.map((r) => (peaks[r.block.key] === undefined ? r : { ...r, rss: { ...r.rss, children: peaks[r.block.key] } })),
        },
      }));
    // Issue #1490: the row is this Bun's line's, as the shards' documents state it; `other` is another platform's.
    const entry: MemoryBaseEntry = { highWater: 2000, suites: 6, bun: Bun.version, children: { jobs: 2, suites: { beta: 100 } } };
    const other: MemoryBaseEntry = { highWater: 9, suites: 1, bun: '1.0.0' };
    const rowOf = (platform: string, e: MemoryBaseEntry): MemoryBaseRow => ({ platform, bunLine: bunLineOf(e.bun) ?? e.bun, entry: e });
    const base: MemoryBase = { spec: MEMORY_BASE_SPEC, rows: [rowOf(PLATFORM, entry), rowOf('eta', other)] };
    const otherLine: MemoryBaseEntry = { ...entry, bun: '0.9.0' };
    const write = (given: GivenDocument[], over: MemoryBase | null = base, platform = PLATFORM): ChildrenBaseWrite | string => {
      const merged = miniature({ given });
      if (merged.tally.replay === null) return 'the miniature replayed nothing';
      return mergedChildrenBase(merged.tally, merged.tally.replay, over, platform, 2);
    };
    const probes: string[] = [];
    // The positive control: the write is each suite's max over the documents, read off them here independently.
    const given = forge(shardsOf(3), PEAKS);
    const docFigures: Record<string, number> = {};
    for (const g of given) {
      for (const r of g.doc.run) {
        if (r.rss.children !== undefined) docFigures[r.block.key] = Math.max(docFigures[r.block.key] ?? 0, r.rss.children.highWater);
      }
    }
    const docMax = Math.max(...Object.values(docFigures));
    const tracked = entry.children?.suites ?? {};
    const green = write(given);
    let greenWords = 'nothing';
    if (typeof green === 'string') probes.push(`a green merge of three shards was refused: ${green}`);
    else {
      const parsed = parseMemoryBase(green.text);
      const got = memoryRowOf(parsed, PLATFORM, Bun.version);
      // Issue #1166: the run's figures are each suite's largest over the documents; the written ones every tracked figure kept and the rest added.
      const want = JSON.stringify({ jobs: 2, suites: sortedFigures({ ...docFigures, ...tracked }) });
      if (JSON.stringify(sortedFigures(green.run)) !== JSON.stringify(sortedFigures(docFigures))) {
        probes.push(`the merge read this run's children's figures as ${JSON.stringify(green.run)} where each suite's largest over the documents is ${JSON.stringify(docFigures)}`);
      }
      if (JSON.stringify(got?.children ?? null) !== want) {
        probes.push(`the merge wrote children ${JSON.stringify(got?.children ?? null)} where the tracked ${JSON.stringify(tracked)} kept over the documents' ${JSON.stringify(docFigures)} is ${want}`);
      }
      if (got?.highWater !== entry.highWater || got.suites !== entry.suites || got.bun !== entry.bun) {
        probes.push(`the merge moved the parent's half: ${JSON.stringify(got)} where the base held ${JSON.stringify(entry)}`);
      }
      const eta = memoryRowOf(parsed, 'eta', other.bun);
      if (JSON.stringify(eta) !== JSON.stringify(other) || parsed.rows.length !== 2) probes.push(`the merge moved another platform's row: ${JSON.stringify(parsed.rows)}`);
      if (!green.from.includes('"unit b"') || !green.from.includes('shard 2/3')) probes.push(`the write names its child as ${green.from}, not "unit b" in shard 2/3`);
      greenWords = `children ${childrenFiguresText(got?.children?.suites ?? {})} at --jobs ${got?.children?.jobs} (${green.said}), the run's largest child ${green.from}, the parent's ${got?.highWater} MB kept`;
    }
    // A shard that measured no child may have run at another --jobs: only the processes whose children entered the figure must agree.
    const quiet = write(forge(shardsOf(3), { alpha: PEAKS.alpha, beta: PEAKS.beta }, (i) => (i === 3 ? 4 : 2)));
    if (typeof quiet === 'string') probes.push(`a shard that measured no child, at another --jobs, refused the write: ${quiet}`);
    // The plant and every refusal: each must write nothing, by name.
    const forgedExit = forge(shardsOf(3, 'beta'), PEAKS);
    forgedExit[1] = { ...forgedExit[1], doc: { ...forgedExit[1].doc, exit: 2 } };
    const refusals: Array<[string, ChildrenBaseWrite | string, string]> = [
      ['a red shard (beta failing in shard 2/3)', write(forge(shardsOf(3, 'beta'), PEAKS)), 'the merged run is red — 1 failure(s)'],
      ['the red shard forged to exit 2', write(forgedExit), 'shard 2/3 exited 2'],
      ['shards at two --jobs', write(forge(shardsOf(3), PEAKS, (i) => (i === 3 ? 4 : 2))), 'shard 3/3 at 4'],
      ['a platform with no row', write(given, { spec: MEMORY_BASE_SPEC, rows: [rowOf('eta', other)] }), `holds no ${memoryRuntimeName(PLATFORM, Bun.version)} row`],
      ['a row of another Bun line only (issue #1490)', write(given, { spec: MEMORY_BASE_SPEC, rows: [rowOf(PLATFORM, otherLine), rowOf('eta', other)] }), `holds no ${memoryRuntimeName(PLATFORM, Bun.version)} row`],
      ['shards of another platform', write(given, base, 'eta'), `shard 1/3 ran on ${memoryRuntimeName(PLATFORM, Bun.version)}`],
      [
        'shards of another Bun line (issue #1490)',
        write(given.map((g, i) => (i === 0 ? { ...g, doc: { ...g.doc, bun: '0.9.0' } } : g))),
        `shard 1/3 ran on ${memoryRuntimeName(PLATFORM, '0.9.0')}`,
      ],
      ['no child measured', write(forge(shardsOf(3), {})), "measured a child's peak"],
    ];
    const read: string[] = [];
    for (const [what, got, words] of refusals) {
      if (typeof got !== 'string') probes.push(`${what}: the merge wrote children ${JSON.stringify(got.entry.children)} rather than nothing`);
      else if (!got.includes(words) || !got.includes('so nothing is written')) probes.push(`${what}: refused as ${JSON.stringify(got)}, not by "${words}"`);
      else read.push(`${what} -> ${got}`);
    }
    // The doors, before any suite: the flag without --merge, given twice, and --memory-base under --merge pointing at it.
    const NO_SUITE = 'ty41-no-such-suite';
    const doors: string[] = [];
    for (const [how, args, words] of [
      ['no --merge', ['--only', NO_SUITE, '--memory-base-children', 'x.json'], 'selftest: --memory-base-children writes the children\'s half of the memory base off a merged run\'s shard documents; it needs --merge'],
      ['given twice', ['--merge', 'ty41-absent.json', '--memory-base-children', 'a.json', '--memory-base-children', 'b.json'], 'selftest: --memory-base-children was given twice'],
      ['--memory-base under --merge', ['--merge', 'ty41-absent.json', '--memory-base'], "selftest: --merge reads the shards' documents and cannot be given with --memory-base — a merge writes only the children's half of the memory base, with --memory-base-children"],
    ] as const) {
      const run = spawnSync(process.execPath, ['selftest.ts', ...args], { cwd: ROOT, encoding: 'utf8', env: { ...process.env, RIGC_JOBS: '', RIGC_SHARD: '', RIGC_TALLY_OUT: '' } });
      const said = run.stderr.trim().split('\n')[0] ?? '';
      if (run.status !== 2 || !said.startsWith(words) || run.stdout.includes('──')) {
        probes.push(`${how}: exit ${String(run.status)} saying ${JSON.stringify(said.slice(0, 200))}${run.stdout.includes('──') ? ', after walking the registry' : ''}`);
      } else doors.push(`${how} -> exit 2`);
    }
    const held = probes.length === 0;
    say(
      'TY41_THE_MERGE_WRITES_EACH_SUITES_CHILDREN_FIGURE_AS_ITS_MAX_OVER_THE_DOCUMENTS_KEEPING_EVERY_TRACKED_ONE_AND_A_RED_MERGE_WRITES_NOTHING',
      held,
      probeDetail(
        held,
        probes,
        `over three shards carrying forged children's peaks the merge wrote ${greenWords}, the documents' figures being ${childrenFiguresText(docFigures)} (largest ${docMax} MB) and the tracked ${childrenFiguresText(tracked)}; ` +
          `a shard with no child at another --jobs does not refuse it; and each of these writes nothing: ${read.join('; ')}; at the door: ${doors.join(', ')}`,
      ),
      "issue #1144: CI runs the full selftest only as shards and a merge, and the merge refused --memory-base, so Linux's children's figure " +
        "had no writer and TY40 read SKIP on every CI run; a child's peak is its own process's, so the max over the shards is the run's",
    );
  }

  // --- TY43: a writer keeps every tracked children's figure, and moving one is a spelling of its own (#1151, #1166) --
  //
  // Both writers hand their figures to `writtenChildren`; the clauses below are
  // one reading of it, run over the real function and over two plants — the
  // ratchet of #1151 (it raises a tracked figure on a higher reading, which is
  // how noise moved the linux figure three times in a day) and the writer
  // before #1151 (it writes the run's figures, lower or not) — so every clause
  // has been seen to fire. The figures are forged: `core` 587 and `packer`
  // 389 MB at --jobs 4 are the linux figures as tracked, 650/380 and 506/300
  // readings above and below them, `run-tally` 23 MB a suite the base lacks.
  // Then the merge's own write over the miniature's documents, and the doors.
  {
    type Writer = (tracked: ChildrenFigures | undefined, run: Readonly<Record<string, number>>, jobs: number, reset: boolean) => ChildrenWrite | string;
    const TRACKED: ChildrenFigures = { jobs: 4, suites: { core: 587, packer: 389 } };
    const HIGHER = { core: 650, packer: 380 };
    const LOWER = { core: 506, packer: 300 };
    const clauses = (writer: Writer): string[] => {
      const out: string[] = [];
      const expect = (what: string, got: ChildrenWrite | string, children: ChildrenFigures | undefined, words: string): void => {
        if (typeof got === 'string') out.push(`${what}: refused as ${JSON.stringify(got)} rather than written`);
        else if (JSON.stringify(got.children) !== JSON.stringify(children) || !got.said.startsWith(words)) {
          out.push(`${what}: wrote ${JSON.stringify(got.children ?? null)} saying ${JSON.stringify(got.said)}, where ${JSON.stringify(children ?? null)} saying "${words}…" is the rule`);
        }
      };
      expect('a higher reading without --reset-children-base', writer(TRACKED, HIGHER, 4, false), TRACKED, 'kept core 587 MB (this run 650 MB), packer 389 MB (this run 380 MB) at --jobs 4');
      expect('a lower reading without --reset-children-base', writer(TRACKED, LOWER, 4, false), TRACKED, 'kept core 587 MB (this run 506 MB), packer 389 MB (this run 300 MB) at --jobs 4');
      expect('a suite the base holds no figure for', writer(TRACKED, { ...HIGHER, 'run-tally': 23 }, 4, false), { jobs: 4, suites: { core: 587, packer: 389, 'run-tally': 23 } }, 'kept core 587 MB (this run 650 MB), packer 389 MB (this run 380 MB) at --jobs 4; added run-tally 23 MB');
      expect('a tracked suite this run did not measure', writer(TRACKED, { core: 600 }, 4, false), TRACKED, 'kept core 587 MB (this run 600 MB), packer 389 MB (this run none)');
      expect('a lower reading with --reset-children-base', writer(TRACKED, LOWER, 4, true), { jobs: 4, suites: LOWER }, 'reset core 587 → 506 MB, packer 389 → 300 MB at --jobs 4 (--reset-children-base)');
      expect('a higher reading with --reset-children-base', writer(TRACKED, { ...HIGHER, 'run-tally': 23 }, 4, true), { jobs: 4, suites: { ...HIGHER, 'run-tally': 23 } }, 'reset core 587 → 650 MB, packer 389 → 380 MB, run-tally none → 23 MB');
      expect('no tracked figures', writer(undefined, LOWER, 4, false), { jobs: 4, suites: LOWER }, 'wrote core 506 MB, packer 300 MB at --jobs 4');
      expect('no child measured (--jobs 1)', writer(TRACKED, {}, 1, false), TRACKED, 'kept core 587 MB, packer 389 MB at --jobs 4');
      expect('no child measured with --reset-children-base', writer(TRACKED, {}, 1, true), undefined, 'dropped core 587 MB, packer 389 MB');
      expect('another --jobs with --reset-children-base', writer(TRACKED, { core: 870 }, 2, true), { jobs: 2, suites: { core: 870 } }, 'replaced core 587 MB, packer 389 MB at --jobs 4 → core 870 MB at --jobs 2');
      const elsewhere = writer(TRACKED, { core: 870 }, 2, false);
      if (typeof elsewhere !== 'string' || !elsewhere.includes('read at --jobs 4') || !elsewhere.includes('give --reset-children-base')) {
        out.push(`a figure read at another --jobs without --reset-children-base: ${typeof elsewhere === 'string' ? `refused as ${JSON.stringify(elsewhere)}` : `wrote ${JSON.stringify(elsewhere.children ?? null)}`}, not refused naming both --jobs and the spelling`);
      }
      return out;
    };
    const probes = clauses(writtenChildren).map((p) => `the writer: ${p}`);
    // The plants: each must be read, by the clause it breaks.
    const plants: Array<[string, Writer, string]> = [
      [
        "the ratchet of #1151, which raises a tracked figure on a higher reading",
        (t, run, jobs) => {
          const suites: Record<string, number> = { ...(t?.suites ?? {}) };
          for (const [suite, figure] of Object.entries(run)) suites[suite] = Math.max(suites[suite] ?? 0, figure);
          return { children: { jobs, suites: sortedFigures(suites) }, said: `raised to ${childrenFiguresText(suites)}` };
        },
        'a higher reading without --reset-children-base',
      ],
      [
        "the writer before #1151, which writes the run's figures lower or not",
        (_t, run, jobs) => ({ children: Object.keys(run).length === 0 ? undefined : { jobs, suites: sortedFigures(run) }, said: `wrote ${childrenFiguresText(run)}` }),
        'a lower reading without --reset-children-base',
      ],
    ];
    const plantsRead: string[] = [];
    for (const [what, writer, clause] of plants) {
      const caught = clauses(writer).find((p) => p.startsWith(`${clause}:`));
      if (caught === undefined) probes.push(`the plant "${what}" was not read by the clause "${clause}"`);
      else plantsRead.push(`${what} -> ${caught}`);
    }
    // The merge's own write: a tracked figure above the documents' reading and one below are both kept, and the spelling moves it.
    const merged = miniature({
      given: shardsOf(3).map((g) => ({
        ...g,
        doc: { ...g.doc, platform: 'zeta', jobs: 2, run: g.doc.run.map((r) => (r.block.key === 'beta' ? { ...r, rss: { ...r.rss, children: { highWater: 700, unit: 'unit b' } } } : r)) },
      })),
    });
    const mergeWords: string[] = [];
    if (merged.tally.replay === null) probes.push('the miniature replayed nothing');
    else {
      const replay = merged.tally.replay;
      const baseAt = (figure: number): MemoryBase => ({
        spec: MEMORY_BASE_SPEC,
        rows: [{ platform: 'zeta', bunLine: bunLineOf(Bun.version) ?? Bun.version, entry: { highWater: 2000, suites: 6, bun: Bun.version, children: { jobs: 2, suites: { beta: figure } } } }],
      });
      for (const [what, tracked, reset, want, words] of [
        ['tracked 900 MB over a run of 700 MB', 900, false, 900, 'kept beta 900 MB (this run 700 MB)'],
        ['tracked 500 MB under a run of 700 MB', 500, false, 500, 'kept beta 500 MB (this run 700 MB)'],
        ['tracked 900 MB with --reset-children-base', 900, true, 700, 'reset beta 900 → 700 MB'],
        ['tracked 500 MB with --reset-children-base', 500, true, 700, 'reset beta 500 → 700 MB'],
      ] as const) {
        const got = mergedChildrenBase(merged.tally, replay, baseAt(tracked), 'zeta', 2, reset);
        if (typeof got === 'string') probes.push(`the merge, ${what}: refused as ${JSON.stringify(got)}`);
        else {
          const written = memoryRowOf(parseMemoryBase(got.text), 'zeta', Bun.version)?.children;
          if (written?.suites.beta !== want || got.run.beta !== 700 || !got.said.startsWith(words)) {
            probes.push(`the merge, ${what}: wrote ${JSON.stringify(written ?? null)} over a run of ${JSON.stringify(got.run)} saying ${JSON.stringify(got.said)}, where beta ${want} MB saying "${words}…" is the rule`);
          } else mergeWords.push(`${what} -> ${written.suites.beta} MB (${got.said})`);
        }
      }
    }
    // The doors, before any suite: the spelling without a writer, beside --merge alone, and given twice.
    const NO_SUITE = 'ty43-no-such-suite';
    const needs = "selftest: --reset-children-base lets a writer of the children's memory base move a tracked figure";
    const doors: string[] = [];
    for (const [how, args, words] of [
      ['without a writer', ['--only', NO_SUITE, '--reset-children-base'], needs],
      ['under --merge without --memory-base-children', ['--merge', 'ty43-absent.json', '--reset-children-base'], needs],
      ['given twice', ['--merge', 'ty43-absent.json', '--memory-base-children', 'a.json', '--reset-children-base', '--reset-children-base'], 'selftest: --reset-children-base was given twice'],
    ] as const) {
      const run = spawnSync(process.execPath, ['selftest.ts', ...args], { cwd: ROOT, encoding: 'utf8', env: { ...process.env, RIGC_JOBS: '', RIGC_SHARD: '', RIGC_TALLY_OUT: '' } });
      const said = run.stderr.trim().split('\n')[0] ?? '';
      if (run.status !== 2 || !said.startsWith(words) || run.stdout.includes('──')) {
        probes.push(`${how}: exit ${String(run.status)} saying ${JSON.stringify(said.slice(0, 200))}${run.stdout.includes('──') ? ', after walking the registry' : ''}`);
      } else doors.push(`${how} -> exit 2`);
    }
    const held = probes.length === 0;
    say(
      'TY43_A_WRITER_OF_THE_CHILDRENS_BASE_KEEPS_EVERY_TRACKED_FIGURE_AND_MOVES_ONE_ONLY_WITH_RESET_CHILDREN_BASE',
      held,
      probeDetail(
        held,
        probes,
        `over a tracked core 587 MB, packer 389 MB at --jobs 4 the writer kept both against higher and lower readings and a tracked suite left unmeasured, ` +
          'added a suite the base lacked, moved them up and down only with --reset-children-base, refused a figure read at --jobs 2 without the spelling ' +
          `and replaced the tracked figures with it given the spelling; the plants were read — ${plantsRead.join('; ')}; ` +
          `the merge: ${mergeWords.join('; ')}; at the door: ${doors.join(', ')}`,
      ),
      "issue #1151: one run's largest child is not the figure — CI read 506 to 720 MB on the same code — and a writer that took the run's figure as measured " +
        "let one low run tighten TY40's bound into a red main from noise; issue #1166: the ratchet that replaced it moved the linux figure on noise three times in a day, " +
        'each a hand commit, and walked the bound to the top of the noise',
    );
  }

}
