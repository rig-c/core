import { type RunTally, UNIT_PEAKS_TAKEN } from '../run-tally.ts';
import {
  CHILDREN_MARGIN,
  DURATION_LINE,
  MEMORY_BASE_PATH,
  MEMORY_BASE_SPEC,
  MEMORY_BASE_SPEC_V1,
  type MemoryBaseEntry,
  type SuiteChildrenHeld,
  type SuiteRss,
  type UnitPeak,
  TY40_PLANT_LIMIT_MB,
  TY40_PLANT_OVER_MB,
  childrenBound,
  childrenCeiling,
  childrenHeldText,
  durationFaults,
  durationLine,
  megabytes,
  memoryBaseText,
  memoryHoleLines,
  memoryRowHole,
  memoryRowOf,
  memoryRuntimeName,
  parseMemoryBase,
  printedMemory,
  readMemoryBase,
  suiteChildren,
} from '../tally-resources.ts';
import type { SuiteBlock } from '../tally-cases.ts';
import { probeDetail } from '../../support/report.ts';
import { ROOT } from '../../support/root.ts';
import {
  type AllocateUnitSpec,
  type AllocateUnitValue,
  type ParallelUnit,
  type RunUnits,
  type UnitCalibration,
  type UnitFootprint,
  type UnitResult,
  footprintOf,
} from '../unit-probe.ts';

type MemorySay = (name: string, ok: boolean, detail: string, why: string) => void;

export interface ChildrenCeilingDeps {
  JOBS: number;
  unitValues(specs: readonly AllocateUnitSpec[], jobs: number): unknown[];
  maxRssScale(rawMaxRss: number, rssBytes: number): 1 | 1024 | null;
  PROCESS_RESOURCE_USAGE: (() => { maxRSS: number }) | null;
  UNIT_DRIVER: string;
  inParallel: RunUnits;
  CALIBRATION_BYTES: number;
  spawnMaxRssScale(calibration: UnitCalibration | undefined): { scale: 1 | 1024 | null; why: string };
}

export function checkChildrenCeilingControls(live: RunTally, say: MemorySay, deps: ChildrenCeilingDeps): void {
  const { JOBS, unitValues, maxRssScale, PROCESS_RESOURCE_USAGE, UNIT_DRIVER, inParallel, CALIBRATION_BYTES, spawnMaxRssScale } = deps;
  // --- TY40: each suite's children are held under that suite's own figure, and a planted child is named (#1143, #1166) --
  //
  // `TY26` reads this process; since #1129 and #1136 the heaviest work runs in
  // `--unit` children it cannot see. The live half holds each suite so far
  // that measured a child to that suite's tracked figure × `CHILDREN_MARGIN`
  // (issue #1166: one figure per suite, written only by a writer, moved only by
  // `--reset-children-base`). The plant runs the run's own path —
  // `unitValues` → `inParallel` → the driver — over `TY40`'s scratch unit
  // kind: one unit holding a stated amount beside one holding nothing, read as
  // children of the suite with the largest figure. The ceiling has to name the
  // planted unit, with its figure and its suite, by the label the suite line
  // would print.
  //
  // 🎯 The plant is sized AT the growth the rule claims to see: the heaviest
  // suite's bound plus `TY40_PLANT_OVER_MB`, the smallest whole MB over it —
  // not a margin past it. Then each tracked suite's figure is replayed through
  // `childrenCeiling` itself: a child one MB over its bound is named by suite,
  // one at its bound is not, and a suite the base holds no figure for is
  // listed as held to nothing rather than dropped.
  //
  // 🔒 The plant is sized from the BASE ENTRY alone, and bounded by
  // `TY40_PLANT_LIMIT_MB`. With no figures it does not run and the control is
  // a SKIP that says so. PR #1145 sized it off the run's own children's
  // reading, and on Linux that reading was 1,024x the truth: the plant asked
  // for hundreds of GB, `Buffer.alloc` threw, and the merge job on main died
  // of the control (issue #1143). A refused allocation and a unit that did not
  // complete are both read as the plant's fault.
  //
  // ⚠️ Their peaks are taken back out of `UNIT_PEAKS_TAKEN` once read: the
  // plant's child is deliberate, and left in it would become `run-tally`'s
  // own children's high-water — the reading the plant exists to test.
  //
  // 🔍 A reading of the plant below what the plant held is not a verdict on
  // the tree (issue #1185). The driver's figure is a resident-set high-water,
  // and under memory pressure macOS compresses the plant's pages out of the
  // resident set as it writes them: holding 1,397 MB the plant read 610–1,217
  // MB beside a sibling holding 8–16 GB, while `/usr/bin/footprint` counted
  // 1,410. Such a run did not register the plant, so whether the rule names
  // it cannot be concluded: a SKIP that states the figure held, the figure
  // read, the platform and what the unit read of its own footprint — never a
  // FAIL of the tree, never a PASS. Everything else here keeps running and
  // keeps failing. The verdict is held both ways on every run by forged
  // readings through the same judgement: one byte under what was held is that
  // SKIP, what was held is named.
  {
    const probes: string[] = [];
    let plantWords = '';
    let plantUnread: string | null = null;
    let unitWord = 'not read here: no plant child ran';
    const name = 'TY40_THE_RUNS_CHILDREN_ARE_UNDER_ITS_PLATFORMS_CHILDREN_CEILING_AND_A_PLANTED_UNIT_IS_NAMED_BY_ITS_FIGURE';
    const skipLine = (reason: string): string => `  SKIP  ${name}: ${reason}`;
    const jobs = Math.max(2, JOBS);
    const base = readMemoryBase(ROOT);
    // Issue #1490: this runtime's row — its platform's and its Bun line's — or the HOLE, never another runtime's figures.
    const entry = memoryRowOf(base, process.platform, Bun.version);
    const rowHole = memoryRowHole(base, process.platform, Bun.version);
    const children = entry?.children;
    const unreadV1 = base?.unreadV1?.includes(memoryRuntimeName(process.platform, Bun.version)) === true;
    const taken = UNIT_PEAKS_TAKEN.length;
    const peakOf = (label: string): UnitPeak | undefined => UNIT_PEAKS_TAKEN.slice(taken).find((p) => p.label === label);
    const suiteOf = (peaks: UnitPeak[]): SuiteRss => {
      const r: SuiteRss = { after: 0, delta: 0 };
      const c = suiteChildren(peaks);
      if (c !== undefined) r.children = c;
      return r;
    };
    // The suite with the largest figure (the first by name on a tie): the plant is read as its child.
    const heaviest =
      children === undefined
        ? undefined
        : Object.keys(children.suites)
            .sort()
            .reduce<string | undefined>((top, suite) => (top === undefined || children.suites[suite] > children.suites[top] ? suite : top), undefined);
    const boundsWords =
      children === undefined
        ? ''
        : Object.keys(children.suites)
            .sort()
            .map((suite) => `${suite} ${children.suites[suite]} → ${childrenBound(children.suites[suite])} MB`)
            .join(', ');
    if (entry === undefined || children === undefined || heaviest === undefined) {
      plantWords =
        `the plant did not run: it is sized from the ${memoryRuntimeName(process.platform, Bun.version)} row's children's figures alone, and ${MEMORY_BASE_PATH} holds none` +
        (unreadV1 ? ` it reads — its ${process.platform} entry carries a ${MEMORY_BASE_SPEC_V1} figure, one per platform, where ${MEMORY_BASE_SPEC} holds one per suite` : '');
    } else {
      const plantFigure = children.suites[heaviest];
      const ceiling = childrenBound(plantFigure);
      const plantMegabytes = ceiling + TY40_PLANT_OVER_MB;
      const plantLabel = `TY40 plant holding ${plantMegabytes} MB`;
      const besideLabel = 'TY40 beside the plant holding 0 MB';
      // The rule over every tracked figure, through `childrenCeiling` itself: one MB over a suite's bound is named by suite, its bound is not.
      const forged = (suite: string, highWater: number): Map<string, SuiteRss> => new Map([[suite, { after: 0, delta: 0, children: { highWater, unit: `forged ${suite} child` } }]]);
      for (const suite of Object.keys(children.suites).sort()) {
        const bound = childrenBound(children.suites[suite]);
        const over = childrenCeiling(forged(suite, bound + 1), entry, 'plant');
        const at = childrenCeiling(forged(suite, bound), entry, 'plant');
        if (over.verdict !== 'over' || over.faults.length !== 1 || !over.faults[0].includes(`"${suite}"`) || !over.faults[0].includes(`${bound + 1} MB`) || !over.faults[0].includes(`bound of ${bound} MB`)) {
          probes.push(`a "${suite}" child of ${bound + 1} MB, one over its bound of ${bound} MB, is not named by suite and figure: ${over.verdict} ${over.faults.join('; ')}`);
        }
        if (at.verdict !== 'held') probes.push(`a "${suite}" child at its bound of ${bound} MB reads ${at.verdict}: ${at.faults.join('; ')}`);
      }
      const unheldSuite = 'ty40-no-figure';
      const unheld = childrenCeiling(forged(unheldSuite, ceiling + 1), entry, 'plant');
      if (unheld.verdict !== 'held' || unheld.faults.length > 0 || unheld.suites.length !== 1 || unheld.suites[0].bound !== null || unheld.suites[0].suite !== unheldSuite) {
        probes.push(`a suite the base holds no figure for reads ${unheld.verdict} with ${JSON.stringify(unheld.suites)}, where it is listed with no bound and no fault`);
      }
      if (plantMegabytes > TY40_PLANT_LIMIT_MB) {
        probes.push(
          `the plant would hold ${plantMegabytes} MB (the ${process.platform} "${heaviest}" bound of ${ceiling} MB + ${TY40_PLANT_OVER_MB}), over its limit of ${TY40_PLANT_LIMIT_MB} MB, ` +
            "so it was not run — that suite's children's figure has outgrown what a plant may ask a runner for; raise the limit with its reason or lower the children",
        );
      } else {
        try {
          const values = unitValues(
            [
              { kind: 'ty40-allocate', megabytes: plantMegabytes, label: plantLabel },
              { kind: 'ty40-allocate', megabytes: 0, label: besideLabel },
            ],
            jobs,
          ) as AllocateUnitValue[];
          const refused = values.flatMap((v, k) => (v.refused === undefined ? [] : [`${k === 0 ? plantLabel : besideLabel}: ${v.refused}`]));
          const plant = peakOf(plantLabel);
          const beside = peakOf(besideLabel);
          if (refused.length > 0) {
            probes.push(`the plant could not allocate what it states — ${refused.join('; ')}`);
          } else if (plant === undefined || beside === undefined) {
            probes.push(`the driver handed back no peak for ${plant === undefined ? 'the planted unit' : 'the unit beside it'}`);
          } else {
            unitWord = plant.scale === 1 ? 'bytes' : 'KiB';
            const cleanRun = new Map([[heaviest, suiteOf([beside])], ['ty40-idle', suiteOf([])]]);
            const plantedRun = new Map([[heaviest, suiteOf([beside, plant])]]);
            const clean = childrenCeiling(cleanRun, entry, 'plant');
            const noBase = childrenCeiling(plantedRun, { highWater: entry.highWater, suites: entry.suites, bun: entry.bun }, 'plant');
            const noChildren = childrenCeiling(new Map([['ty40-idle', suiteOf([])]]), entry, 'plant');
            if (clean.verdict !== 'held') probes.push(`the unit holding nothing, held to the ${process.platform} "${heaviest}" figure, read ${clean.verdict}: ${clean.faults.join('; ')}`);
            // Issue #1185: what the plant held is what its unit reports writing (one byte per 4 KiB), never the figure it was asked for.
            const heldBytes = values[0].touched * 4096;
            const mb = (bytes: number): string => `${megabytes(bytes)} MB (${bytes} bytes)`;
            const unresidentWords = (u: UnitFootprint | undefined): string =>
              u === undefined
                ? "the unit's own resident set after its writes was not below them, so it took no reading that counts compressed pages"
                : u.footprintBytes !== null
                  ? `the unit's own resident set after its writes was ${mb(u.rssBytes)}, and its phys_footprint, which counts compressed and swapped pages, ${mb(u.footprintBytes)}` +
                    (u.peakBytes === null ? '' : `, peak ${mb(u.peakBytes)}`) +
                    ' (/usr/bin/footprint, read by the unit)'
                  : `the unit's own resident set after its writes was ${mb(u.rssBytes)}, and ${u.why}`;
            // The judgement on one reading of the plant: unread when its peak is below what it held, else named — or the faults saying why not.
            const judgePlant = (p: UnitPeak, value: AllocateUnitValue): { unread: string | null; named: string; faults: string[] } => {
              if (p.peakBytes < value.touched * 4096) {
                return {
                  unread:
                    `the plant held ${mb(value.touched * 4096)} and the driver read its peak as ${mb(p.peakBytes)} through Bun.spawn's maxRSS on ${process.platform} — ` +
                    `below what it held, so the reading did not register the plant and whether a "${heaviest}" child one MB over its bound of ${ceiling} MB is named ` +
                    'cannot be concluded on this run (issue #1185, measured on macOS: under memory pressure the compressor takes written pages out of the resident set, which is all maxRSS counts); ' +
                    unresidentWords(value.unresident),
                  named: '',
                  faults: [],
                };
              }
              const run = childrenCeiling(new Map([[heaviest, suiteOf([beside, p])]]), entry, 'plant');
              const named = run.verdict === 'over' && run.faults.length === 1 && run.faults[0].includes(`"${plantLabel}"`) && run.faults[0].includes(`"${heaviest}"`) && run.faults[0].includes(`${megabytes(p.peakBytes)} MB`);
              return {
                unread: null,
                named: run.faults[0] ?? 'nothing',
                faults: named ? [] : [`the unit holding ${plantMegabytes} MB (peak ${megabytes(p.peakBytes)} MB, "${heaviest}" bound ${ceiling} MB) is not named by unit, suite and figure: ${run.verdict} ${run.faults.join('; ')}`],
              };
            };
            const real = judgePlant(plant, values[0]);
            if (heldBytes !== plantMegabytes * 1024 * 1024) probes.push(`the plant's unit reports writing ${mb(heldBytes)} where it was asked for ${plantMegabytes} MB`);
            if (real.unread === null) probes.push(...real.faults);
            else plantUnread = real.unread;
            // The verdict held both ways, through the same judgement, on every run: a peak one byte under what was held is the SKIP; a peak at it is named.
            const forgedSkip = (peakBytes: number, value: AllocateUnitValue, wants: readonly string[], what: string): string => {
              const forged = judgePlant({ ...plant, peakBytes }, value);
              const line = forged.unread === null ? null : skipLine(forged.unread);
              if (line === null || !line.startsWith(`  SKIP  ${name}: `) || !wants.every((w) => line.includes(w))) {
                probes.push(`${what} is not the SKIP naming ${wants.map((w) => JSON.stringify(w)).join(', ')}: ${line ?? `read as ${forged.faults.length === 0 ? 'named' : forged.faults.join('; ')}`}`);
                return '';
              }
              return line;
            };
            const plainValue: AllocateUnitValue = { megabytes: values[0].megabytes, touched: values[0].touched };
            const oneUnder = forgedSkip(heldBytes - 1, plainValue, [`held ${mb(heldBytes)}`, `as ${mb(heldBytes - 1)}`, `on ${process.platform}`], 'a peak one byte under what the plant held');
            const compressedLike: AllocateUnitValue = { ...plainValue, unresident: { rssBytes: beside.peakBytes, footprintBytes: heldBytes + beside.peakBytes, peakBytes: heldBytes + beside.peakBytes, why: '' } };
            forgedSkip(beside.peakBytes, compressedLike, [`held ${mb(heldBytes)}`, `as ${mb(beside.peakBytes)}`, `phys_footprint, which counts compressed and swapped pages, ${mb(heldBytes + beside.peakBytes)}`], 'a peak at the unit beside it with a footprint at what was held');
            const atHeld = judgePlant({ ...plant, peakBytes: heldBytes }, plainValue);
            if (atHeld.unread !== null || atHeld.faults.length > 0) probes.push(`a peak at what the plant held, ${mb(heldBytes)}, is not named: ${atHeld.unread ?? atHeld.faults.join('; ')}`);
            const footprintTable: ReadonlyArray<readonly [string, number | null, number | null]> = [
              ['    phys_footprint: 1410 MB\n    phys_footprint_peak: 1410 MB\n', 1410 * 1024 * 1024, 1410 * 1024 * 1024],
              ['    phys_footprint: 1328 KB\n    phys_footprint_peak: 1.5 GB\n', 1328 * 1024, Math.round(1.5 * 1024 * 1024 * 1024)],
              ['    phys_footprint_peak: 1410 MB\n', null, 1410 * 1024 * 1024],
              ['nothing it reads\n', null, null],
            ];
            for (const [text, footprintBytes, peakBytes] of footprintTable) {
              const got = footprintOf(text);
              if (got.footprintBytes !== footprintBytes || got.peakBytes !== peakBytes) probes.push(`footprintOf(${JSON.stringify(text)}) reads ${JSON.stringify(got)} where it is ${JSON.stringify({ footprintBytes, peakBytes })}`);
            }
            if (noBase.verdict !== 'no base' || noBase.faults.length > 0) probes.push(`an entry with no children's figures reads ${noBase.verdict}, where it is no verdict at all`);
            if (noChildren.verdict !== 'no children' || noChildren.faults.length > 0) probes.push(`a run that measured no child reads ${noChildren.verdict}, where it is no verdict at all`);
            // The line states the figure and the unit, and reads back as what was measured; one that drops them is named.
            const plantedRss = plantedRun.get(heaviest) ?? { after: 0, delta: 0 };
            const line = durationLine('ty40-planted', 2, 0.1, plantedRss);
            const read = DURATION_LINE.exec(line);
            const readBack = read === null ? null : printedMemory(read);
            if (readBack?.children?.highWater !== megabytes(plant.peakBytes) || readBack.children.unit !== plantLabel) {
              probes.push(`the suite line ${JSON.stringify(line)} reads back as ${JSON.stringify(readBack?.children ?? null)}`);
            }
            const block: SuiteBlock = { key: 'ty40-planted', ran: true, controls: 2, quiet: 0, headers: 1, fails: 0, returned: 0, names: [] };
            const dropped = durationFaults([block], new Map([['ty40-planted', 0.1]]), new Map([['ty40-planted', 0.1]]), 1, new Map([['ty40-planted', plantedRss]]), new Map([['ty40-planted', { after: 0, delta: 0 }]]));
            if (!dropped.some((fault) => fault.includes('printed no children') && fault.includes(plantLabel))) {
              probes.push(`a line that dropped the children's figure was not named: ${dropped.join('; ') || 'no fault'}`);
            }
            const kept = parseMemoryBase(memoryBaseText({ spec: MEMORY_BASE_SPEC, rows: [{ platform: 'zeta', bunLine: '1.0', entry: { highWater: 9, suites: 1, bun: '1.0.0' } }] }, 'alpha', entry));
            const keptRow = (platform: string): MemoryBaseEntry | undefined => kept.rows.find((row) => row.platform === platform)?.entry;
            if (JSON.stringify(keptRow('alpha')?.children) !== JSON.stringify(children) || keptRow('zeta')?.children !== undefined || kept.spec !== MEMORY_BASE_SPEC) {
              probes.push(`writing the children's figures for one platform did not keep them, or touched another's: ${JSON.stringify(kept)}`);
            }
            const restWords =
              "each tracked suite's child one MB over its bound is named and one at it is not, " +
              "a suite with no figure is listed as held to nothing, an entry with no children's figures and a run with no child give no verdict, " +
              "the suite line carries the unit and its figure and one that drops them is named, and writing one platform's figures keeps every other platform's";
            const sizedWords =
              `sized from the base alone at the growth the rule names (the "${heaviest}" figure ${plantFigure} MB × ${CHILDREN_MARGIN} = ${ceiling} MB, ` +
              `+ ${TY40_PLANT_OVER_MB}, under its limit of ${TY40_PLANT_LIMIT_MB} MB)`;
            plantWords =
              real.unread !== null
                ? `${real.unread}; the plant was ${sizedWords}, and the rest of this control ran: ${restWords}`
                : `the plant held — ${sizedWords}, the unit holding ${plantMegabytes} MB ` +
                  `beside one holding nothing (${megabytes(beside.peakBytes)} MB) peaks at ${megabytes(plant.peakBytes)} MB through the driver at --jobs ${jobs} and is named over the bound ` +
                  `of ${ceiling} MB — ${real.named} — while ${restWords}; a peak at what the plant held is named and one a byte under it is not a verdict (issue #1185) — ` +
                  `forged, it reads ${JSON.stringify(oneUnder.trim())}`;
          }
        } catch (err) {
          probes.push(`the plant's units did not complete, so the plant is at fault rather than the run: ${(err as Error).message.slice(0, 400)}`);
        } finally {
          UNIT_PEAKS_TAKEN.length = taken;
        }
      }
    }
    const scaleProbes = [
      [294748160, 294404096, 1],
      [287840, 294404096, 1024],
      [21725184, 21741568, 1],
      [1, 1e9, null],
      [0, 1e8, null],
    ] as const;
    for (const [raw, rss, want] of scaleProbes) {
      if (maxRssScale(raw, rss) !== want) probes.push(`maxRssScale(${raw}, ${rss}) reads ${String(maxRssScale(raw, rss))} where it is ${String(want)}`);
    }
    // Issue #1482: on a Bun with no `process.resourceUsage` this process's own maxRSS cannot be read, and this
    // control is a SKIP naming that rather than a pass over the rest.
    const ownUnread = PROCESS_RESOURCE_USAGE === null ? `process.resourceUsage is absent on Bun ${Bun.version}, so this process's own maxRSS unit was not read` : null;
    if (PROCESS_RESOURCE_USAGE !== null) {
      const ownRaw = PROCESS_RESOURCE_USAGE().maxRSS;
      const ownScale = maxRssScale(ownRaw, process.memoryUsage().rss);
      if (ownScale === null) probes.push(`this process's maxRSS ${ownRaw} beside its rss ${process.memoryUsage().rss} bytes reads as neither bytes nor KiB`);
    }
    // The live half: every suite so far that measured a child, under its own figure.
    const sofar = childrenCeiling(live.printedRss, entry, memoryRuntimeName(process.platform, Bun.version));
    probes.push(...sofar.faults);
    const unheldSoFar = sofar.verdict === 'held' ? sofar.suites.filter((s) => s.bound === null) : [];
    const soFarWords = (suites: readonly SuiteChildrenHeld[]): string => suites.map((s) => `"${s.suite}" ${s.highWater} MB ("${s.unit}")`).join(', ');
    const sofarSkips = sofar.verdict === 'no base' || sofar.verdict === 'no children' || unheldSoFar.length > 0;
    if (probes.length === 0 && rowHole !== null) {
      // Issue #1490: no row for this runtime — the HOLE, before any other reason this control could not conclude.
      for (const line of memoryHoleLines(name, rowHole, `${ownUnread === null ? '' : `${ownUnread}; `}${plantWords || 'no plant was read'}`)) console.log(line);
    } else if (probes.length === 0 && ownUnread !== null) {
      console.log(`  SKIP  ${name}: ${ownUnread} — a HOLE in this run, not a pass; the rest of this control ran and found nothing: ${plantWords || 'no plant was read'}`);
    } else if (probes.length === 0 && !sofarSkips && plantUnread !== null) {
      console.log(
        skipLine(
          `${plantWords}; each suite so far that measured a child is under its own bound: ${childrenHeldText(sofar.suites, process.platform) || 'none'}, ` +
            `and the whole run's are held the same way after the tables; Bun.spawn's maxRSS reads in ${unitWord} on ${process.platform}`,
        ),
      );
    } else if (probes.length === 0 && sofarSkips) {
      console.log(
        `  SKIP  ${name}: ` +
          (sofar.verdict === 'no base'
            ? `${MEMORY_BASE_PATH} holds no children's figures for ${process.platform}` +
              (unreadV1 ? ` that this selftest reads — its entry carries a ${MEMORY_BASE_SPEC_V1} figure, one per platform, where ${MEMORY_BASE_SPEC} holds one per suite (issue #1166)` : '') +
              `, so this run's children${sofar.suites.length === 0 ? '' : ` (so far ${soFarWords(sofar.suites)})`} are held to nothing — ` +
              'write them with `bun selftest.ts --memory-base` on a green one-process full run at --jobs 2 or more, or `bun selftest.ts --merge <file>… --memory-base-children [<file>]` over a green run\'s shard documents'
            : sofar.verdict === 'no children'
              ? `no suite before this one measured a child's peak (--jobs ${JOBS}${JOBS === 1 ? ': the sequential path reads none' : ''}), so the ${process.platform} children's bounds (${boundsWords}) are held over nothing`
              : `${soFarWords(unheldSoFar)} measured a child and the ${process.platform} base holds no figure for ${unheldSoFar.length === 1 ? 'that suite' : 'those suites'}, so ${unheldSoFar.length === 1 ? 'it is' : 'they are'} held to nothing ` +
                `(held: ${childrenHeldText(sofar.suites.filter((s) => s.bound !== null), process.platform) || 'none'}) — a writer adds a suite's figure when the base holds none: ` +
                "commit the linux one from the merge's selftest-memory-base artifact, or write darwin's with `bun selftest.ts --memory-base`") +
          `; ${plantWords}; Bun.spawn's maxRSS reads in ${unitWord} on ${process.platform}`,
      );
    } else {
      const held = probes.length === 0;
      say(
        name,
        held,
        probeDetail(
          held,
          probes,
          `the ${process.platform} base's children's figures at --jobs ${children?.jobs ?? '?'} × ${CHILDREN_MARGIN} are the bounds ${boundsWords || '?'}; ` +
            `each suite so far that measured a child is under its own: ${childrenHeldText(sofar.suites, process.platform) || 'none'}, ` +
            `and the whole run's are held the same way after the tables; ${plantWords}; Bun.spawn's maxRSS reads in ${unitWord} on ${process.platform}`,
        ),
        "issue #1143: the ceiling read one process while the heaviest work ran in --unit children it could not see (core's workers near 1 GB each), " +
          "so a unit that doubled its memory passed every control and a CI shard would die of the runner's limit with no line naming the unit; " +
          "issue #1166: one figure per platform, ratcheted to the noise's top, let a packer child grow 167 % before anything named it",
      );
    }
  }

  // --- TY42: a known child reads its known size through the driver, and a driver reporting a wrong scale is named (#1143) --
  //
  // The control that was missing when PR #1145 merged: nothing held a child
  // whose size is KNOWN, so a figure 1,024x the truth printed on Linux and
  // the only control that could have judged it was a SKIP there. A `bun -e`
  // child that allocates and touches 256 MiB runs through the real path —
  // `inParallel`, the driver, its calibration child, the normalisation — and
  // its peak has to read inside [256 MiB, 1 GiB) on every platform: never
  // below what it touched, and under four times it, which no `bun -e` load
  // reaches (darwin, measured: 294,535,168 bytes). The plants are drivers
  // that report the unit's figure ×1,024 and ÷1,024 — the two ways a scale
  // read through the wrong API goes wrong — each read by name with the
  // figure, and a calibration that reads neither unit leaves the peak
  // unread rather than guessed. No base is read, so it runs everywhere.
  {
    const probes: string[] = [];
    const mib = 1024 * 1024;
    const low = 256 * mib;
    const high = 1024 * mib;
    const known = 'TY42 child holding 256 MiB';
    const idle = 'TY42 child holding nothing';
    const hold = (n: number): string =>
      `const b = Buffer.alloc(${n} * 1024 * 1024); let t = 0; for (let i = 0; i < b.length; i += 4096) { b[i] = 1; t += b[i]; } if (t !== Math.ceil(b.length / 4096)) process.exit(3);`;
    const units: ParallelUnit[] = [
      { argv: [process.execPath, '-e', hold(256)], cwd: ROOT, label: known },
      { argv: [process.execPath, '-e', hold(0)], cwd: ROOT, label: idle },
    ];
    const figure = (bytes: number): string => `${bytes} bytes (${(bytes / mib).toFixed(1)} MiB)`;
    // What the known child read, or `null` when it read inside the window.
    const knownFault = (results: readonly UnitResult[], driver: string): string | null => {
      const r = results[0];
      if (r === undefined) return `${driver}: no result for "${known}"`;
      if (r.status !== 0) return `${driver}: "${known}" exited ${String(r.status)}: ${r.stderr.trim().slice(0, 200)}`;
      if (r.peakBytes === null) return `${driver}: "${known}" read no peak (scale ${String(r.scale)})`;
      if (r.peakBytes < low || r.peakBytes >= high) return `${driver}: "${known}" read ${figure(r.peakBytes)} at scale ${String(r.scale)}, outside [256 MiB, 1 GiB)`;
      return null;
    };
    const planted = (from: string, to: string): string => {
      const source = UNIT_DRIVER.split(from).join(to);
      if (source === UNIT_DRIVER) probes.push(`the plant replacing ${JSON.stringify(from)} changed nothing in the driver, so it plants nothing`);
      return source;
    };
    const unitRead = 'maxRss: usage === undefined ? null : Number(usage.maxRSS)';
    const calibrationRead = 'maxRss: child.exitCode === 0 && usage !== undefined ? Number(usage.maxRSS) : null';
    const taken = UNIT_PEAKS_TAKEN.length;
    let realWords = '';
    const plantWords: string[] = [];
    try {
      const real = inParallel(units, Math.max(2, JOBS));
      const realFault = knownFault(real, 'the driver');
      if (realFault !== null) probes.push(realFault);
      const r = real[0];
      const c = r?.calibration ?? null;
      if (c === null) probes.push('the driver handed back no calibration');
      if (real[1]?.status !== 0) probes.push(`"${idle}" exited ${String(real[1]?.status)}`);
      realWords =
        `"${known}" read ${r?.peakBytes === null || r?.peakBytes === undefined ? 'nothing' : figure(r.peakBytes)} at scale ${String(r?.scale)} through the driver, ` +
        `its calibration child holding ${c?.bytes ?? '?'} bytes reported maxRSS ${String(c?.maxRss ?? '?')} in ${c === null ? '?' : c.ms.toFixed(1)} ms`;
      for (const [name, to] of [
        ['×1,024', `${unitRead} * 1024`],
        ['÷1,024', `${unitRead} / 1024`],
      ] as const) {
        const fault = knownFault(inParallel(units, 2, planted(unitRead, to)), `the driver reporting ${name}`);
        if (fault === null || !fault.includes(`"${known}"`) || !fault.includes(' bytes (')) {
          probes.push(`the driver reporting the unit's figure ${name} was not read by name and figure: ${fault ?? 'it read inside the window'}`);
        } else {
          plantWords.push(fault);
        }
      }
      const unread = inParallel(units, 2, planted(calibrationRead, `${calibrationRead.replace(' : null', ' * 64 : null')}`));
      const unreadFault = knownFault(unread, 'the driver whose calibration reads 64x');
      if (unread.some((u) => u.peakBytes !== null || u.scale !== null) || unreadFault === null || !unreadFault.includes('read no peak')) {
        probes.push(`a calibration reading neither unit was not left unread: ${unread.map((u) => `peak ${String(u.peakBytes)} scale ${String(u.scale)}`).join(', ')}`);
      } else {
        plantWords.push(unreadFault);
      }
    } catch (err) {
      probes.push(`the known child's batch did not complete: ${(err as Error).message.slice(0, 400)}`);
    } finally {
      UNIT_PEAKS_TAKEN.length = taken;
    }
    const table: ReadonlyArray<readonly [UnitCalibration | undefined, 1 | 1024 | null]> = [
      [{ bytes: CALIBRATION_BYTES, maxRss: 93175808, exit: 0, ms: 0 }, 1],
      [{ bytes: CALIBRATION_BYTES, maxRss: 90992, exit: 0, ms: 0 }, 1024],
      [{ bytes: CALIBRATION_BYTES, maxRss: CALIBRATION_BYTES / 2, exit: 0, ms: 0 }, null],
      [{ bytes: CALIBRATION_BYTES, maxRss: CALIBRATION_BYTES * 64, exit: 0, ms: 0 }, null],
      [{ bytes: CALIBRATION_BYTES, maxRss: 1, exit: 0, ms: 0 }, null],
      [{ bytes: CALIBRATION_BYTES, maxRss: null, exit: 3, ms: 0 }, null],
      [undefined, null],
    ];
    for (const [calibration, want] of table) {
      const got = spawnMaxRssScale(calibration).scale;
      if (got !== want) probes.push(`spawnMaxRssScale(${JSON.stringify(calibration ?? null)}) reads ${String(got)} where it is ${String(want)}`);
    }
    const held = probes.length === 0;
    say(
      'TY42_A_KNOWN_256_MIB_CHILD_READS_INSIDE_256_MIB_TO_1_GIB_AND_A_DRIVER_REPORTING_A_WRONG_SCALE_IS_NAMED_BY_ITS_FIGURE',
      held,
      probeDetail(held, probes, `${realWords}; planted — ${plantWords.join('; ')}; the calibration's windows read bytes, KiB and the five readings that are neither`),
      "issue #1143: PR #1145 read a child's maxRSS scale off the driver's own Node reading (KiB on Linux) and applied it to Bun.spawn's (bytes there), " +
        'so CI printed core children high-water 736924 MB, and the one control that could judge it was a SKIP — this one needs no base and runs everywhere',
    );
  }
}
