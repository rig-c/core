import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { buildRootFor } from '../../support/build-roots.ts';
import { floorProbes } from '../../support/floor-probes.ts';
import { ingestFindingCodes, ruleRowOf, ROW_ANCHOR } from '../../support/guide-readers.ts';
import { readTallyHarnessSources, type TallyHarnessSources } from '../../support/harness-sources.ts';
import { raisedBy } from '../../support/plant-faults.ts';
import { probeDetail } from '../../support/report.ts';
import { ROOT } from '../../support/root.ts';
import { compile } from '../../../src/compile.ts';
import { type IngestFinding, ingest, IngestError, INGEST_GUTTERS } from '../../../src/ingest.ts';
import { type Say } from './round-trip.ts';
import type { RoundTrips } from './round-trip-cases.ts';

export function runStageAndFindings(say: Say, { candidates }: RoundTrips): void {
  // --- IG22–IG24: the two silences around the stage (issues #622, #626) ------
  //
  // Both live in `ingestHeader` and neither was WRONG — the rebuild carried the
  // right numbers both times. What was missing was the record, which is the only
  // thing an agent that cannot see the rig has:
  //
  //   IG22  an origin the source omitted     written as 0, with the note that says so
  //   IG23  a --stage beside a declared box  refused by name, both boxes in the message
  //   IG24  the stage-less case              still IG06's, read here rather than restated
  //
  // ⭐ Neither needs a planted defect: the unrepaired tree IS the red state for
  // both, and both were quoted failing before the repair. What IG23 does plant is
  // the OTHER side — the same flag on a header with no extent, which must still
  // reach `ingest` rather than be refused, because that is the one file the flag
  // is for (`FLAG_MEANINGS.stage`, issue #616).
  {
    // A round trip of the probe, built here so that the atlas the rebuild
    // resolves against sits where its page paths say it does — `ingestRoundTrip`
    // mutates the SPEC and this mutates the SOURCE, which is the one thing it
    // cannot be asked for.
    const probeCandidate = candidates.find((c) => c.name === 'ingest_probe')!;
    const originRoot = buildRootFor(probeCandidate.home, 'rigc-ingest-origin-');
    const originA = join(originRoot, 'A');
    const originB = join(originRoot, 'B');
    for (const dir of [originA, originB]) mkdirSync(dir, { recursive: true });
    const originBuild = compile({
      rigPath: probeCandidate.rigPath,
      motionPath: probeCandidate.motionPath,
      outDir: originA,
      manifestPath: probeCandidate.manifestPath,
      imagesDir: probeCandidate.imagesDir,
    });
    writeFileSync(join(originA, 'skeleton.atlas'), originBuild.atlasText);

    const omittedSource = JSON.parse(originBuild.skeletonText) as Record<string, unknown>;
    const omittedHeader = omittedSource.skeleton as Record<string, unknown>;
    const sourceBox = { x: omittedHeader.x, y: omittedHeader.y, width: omittedHeader.width, height: omittedHeader.height };
    // Half the case: a source that never stated an origin would make every
    // clause below vacuous, which is IG04's lesson about a plant with nothing
    // to delete.
    const statedOrigin = typeof omittedHeader.x === 'number' && typeof omittedHeader.y === 'number';
    delete omittedHeader.x;
    delete omittedHeader.y;
    const omitted = ingest(omittedSource, { name: 'p', art: 'none', source: 's.json', version: '0' });
    const originFindings = omitted.findings.filter((f) => f.code === 'HEADER_ORIGIN');
    const originSpec = omitted.rig.skeleton as Record<string, unknown> | undefined;
    writeFileSync(join(originRoot, 'rig.json'), `${JSON.stringify(omitted.rig, null, 2)}\n`);
    writeFileSync(join(originRoot, 'motion.json'), `${JSON.stringify(omitted.motion, null, 2)}\n`);
    const originRebuild = compile({
      rigPath: join(originRoot, 'rig.json'),
      motionPath: join(originRoot, 'motion.json'),
      outDir: originB,
      atlasInPath: join(originA, 'skeleton.atlas'),
    });
    const rebuiltHeader = ((JSON.parse(originRebuild.skeletonText) as Record<string, unknown>).skeleton ?? {}) as Record<
      string,
      unknown
    >;
    // The stage the rebuild states — the model's since issue #907, when the header became the setup-pose bounding box.
    const rebuiltBox = originRebuild.model.stage;
    const originProbes = [
      ...(statedOrigin ? [] : ['the probe\'s own build states no origin to omit, so this case cannot conclude anything']),
      ...(originFindings.length === 1 ? [] : [`${originFindings.length} HEADER_ORIGIN finding(s), not 1`]),
      ...(originFindings.every((f) => f.kind === 'lossy') ? [] : ['a HEADER_ORIGIN finding is not `lossy`']),
      ...(originFindings.every((f) => f.where.includes('x') && f.where.includes('y'))
        ? []
        : ['the finding does not name `skeleton.x`/`skeleton.y`']),
      ...(originSpec?.x === 0 && originSpec?.y === 0 ? [] : [`the rig spec states x=${originSpec?.x}, y=${originSpec?.y}, not 0,0`]),
      ...(JSON.stringify(rebuiltBox) === JSON.stringify({ ...sourceBox, x: 0, y: 0 })
        ? []
        : [`the rebuild's stage is ${JSON.stringify(rebuiltBox)}, not the source's box at an origin of 0,0`]),
      // The half the box comparison cannot see, and the one the finding is
      // about: the KEYS moved even though the numbers did not.
      ...('x' in rebuiltHeader && 'y' in rebuiltHeader && !('x' in omittedHeader) && !('y' in omittedHeader)
        ? []
        : ['the rebuild does not spell an origin the source omitted, so there is nothing for the finding to warn about']),
    ];
    say(
      'IG22_AN_OMITTED_ORIGIN_INSIDE_A_DECLARED_EXTENT_IS_WRITTEN_AS_ZERO_AND_SAID_OUT_LOUD',
      originProbes.length === 0,
      probeDetail(
        originProbes.length === 0,
        originProbes,
        `source header ${JSON.stringify(sourceBox)} with x/y deleted: ${originFindings.length} HEADER_ORIGIN ` +
          `finding, rig spec skeleton ${JSON.stringify(originSpec)}, rebuilt stage ${JSON.stringify(rebuiltBox)}` +
          `\n          ${originFindings[0]?.detail ?? '(no detail)'}`,
        (count) => `${count} thing(s) the omitted origin did not do:`,
      ),
      'issue #622. The rebuild was already right and that was the problem: `compile` writes `rig.skeleton?.x ?? 0` ' +
        'under the extent guard and `diff`\'s `bounds_box` reads the same omission the same way (issue #620), so the ' +
        'numbers agreed and no finding said where the 0 came from — the one header field whose journey left no ' +
        'trace. Writing it into the spec is a reading of the format rather than an invention, and the four ' +
        'measurements for that reading are in `stageFacts`; what the finding adds is the other half, which is ' +
        'measured right here: the rebuilt file SPELLS two fields the source omitted, so a foreign export with a ' +
        'stage at the origin is not byte-identical through the round trip and now says so',
    );

    // IG23 — two sources for one value. The refusal, and the boundary that keeps
    // it from swallowing the file the flag exists for.
    const declaredSource = JSON.parse(originBuild.skeletonText) as Record<string, unknown>;
    const declaredHeader = declaredSource.skeleton as Record<string, unknown>;
    const fileBox = { x: declaredHeader.x, y: declaredHeader.y, width: declaredHeader.width, height: declaredHeader.height };
    const flagBox = { x: 1, y: 2, width: 64, height: 48 };
    let refusal: unknown = null;
    try {
      ingest(declaredSource, { name: 'p', art: 'none', source: 's.json', version: '0', stage: flagBox });
    } catch (err) {
      refusal = err;
    }
    const refusalMessage = refusal instanceof Error ? refusal.message : '';
    // The whole box in one spelling, rather than four numbers that could each
    // have come from anywhere in the sentence: `0` is in every message.
    const spell = (box: Record<string, unknown>): string => [box.x, box.y, box.width, box.height].join(',');
    const namesBox = (box: Record<string, unknown>): boolean => refusalMessage.includes(spell(box));
    // The other side: a header with no extent is the file `--stage` is for, and
    // the refusal must not reach it. WHAT it records there is IG06's, not this
    // case's — see IG24.
    const statelessSource = JSON.parse(originBuild.skeletonText) as Record<string, unknown>;
    const statelessHeader = statelessSource.skeleton as Record<string, unknown>;
    delete statelessHeader.width;
    delete statelessHeader.height;
    let boundary: unknown = null;
    try {
      ingest(statelessSource, { name: 'p', art: 'none', source: 's.json', version: '0', stage: flagBox });
    } catch (err) {
      boundary = err;
    }
    const flagProbes = [
      ...(refusal instanceof IngestError ? [] : [`a --stage beside a declared box was not refused (${String(refusal)})`]),
      ...(namesBox(fileBox) ? [] : [`the refusal does not name the file's box as ${spell(fileBox)}`]),
      ...(namesBox(flagBox) ? [] : [`the refusal does not name the flag's box as ${spell(flagBox)}`]),
      ...(boundary === null ? [] : [`the same flag on a header with no extent was refused too: ${String(boundary)}`]),
    ];
    say(
      'IG23_A_SUPPLIED_STAGE_BESIDE_A_DECLARED_ONE_IS_REFUSED_BY_NAME_AND_NOWHERE_ELSE',
      flagProbes.length === 0,
      probeDetail(
        flagProbes.length === 0,
        flagProbes,
        `file box ${JSON.stringify(fileBox)} + --stage ${JSON.stringify(flagBox)}: refused, both boxes named; the ` +
          'same flag on a header with no extent is not refused\n          ' +
          refusalMessage,
        (count) => `${count} thing(s) the two boxes did not do:`,
      ),
      'issue #626. `ingestHeader` returned on a declared extent BEFORE it read `opts.stage`, so `--stage` on any of ' +
        'the twelve corpus exports wrote the file\'s box, said nothing and exited 0 — and a caller who meant to ' +
        'override a wrong box got the file\'s and believed they got theirs. Refused rather than recorded, for the ' +
        'reason ten lines above it in `cmdIngest` refuses `--images` with `--art none`: a flag that silently does ' +
        'nothing is worse than one that says why it cannot. The flag\'s own meaning is what makes this a ' +
        'contradiction rather than a preference — it is for a skeleton that declares none (#616) — so the second ' +
        'clause is the load-bearing one: the refusal must stop exactly at the extent',
    );

    // IG24 — the third state is IG06's, and this says so by reading it rather
    // than by taking the same measurement twice. The negative clause is the one
    // worth having: a second restatement anywhere in the selftest sources is
    // two gates that have to agree.
    const suiteSources = readTallyHarnessSources(ROOT);
    const IG06_NAME = 'IG06_A_SKELETON_WITH_NO_STAGE_IS_CARRIED_HALF_A_STAGE_IS_A_BLOCKER_AND_A_SUPPLIED_ONE_IS_A_JUDGEMENT';
    const readStageGate = (sources: TallyHarnessSources) => {
      const blocks = [...sources].flatMap(([path, text]) => {
        const start = /^[ \t]*\/\/ --- IG06:/m.exec(text)?.index ?? -1;
        const end = /^[ \t]*\/\/ --- IG07:/m.exec(text)?.index ?? -1;
        return start >= 0 && end > start ? [{ path, start, end, text }] : [];
      });
      const block = blocks.length === 1 ? blocks[0] : undefined;
      const NO_STAGE_READ = new RegExp(`code === ${"'NO_STAGE'"}`, 'g');
      const all = [...sources].flatMap(([path, text]) =>
        [...text.matchAll(NO_STAGE_READ)].map((match) => ({ path, at: match.index })),
      );
      return {
        block: block?.text.slice(block.start, block.end) ?? '',
        reads: all,
        outside: all.filter(({ path, at }) => block?.path !== path || at < block.start || at >= block.end),
      };
    };
    const { block: ig06Block, reads: stageReads, outside } = readStageGate(suiteSources);
    const moved = 'selftest/suites/ig-probe.ts';
    const igRunner = ['selftest.ts', ['// --- IG' + '06:', '  void finding;', '// --- IG' + '07:'].join('\n')] as const;
    const movedClean = readStageGate(new Map([igRunner, [moved, 'export {};']])).outside;
    const movedReads = readStageGate(new Map([
      igRunner,
      [moved, `const duplicate = finding.code === ${"'NO_STAGE'"};`],
    ])).outside;
    const movedHeld = movedClean.length === 0 && movedReads.length === 1 && movedReads[0].path === moved;
    const IG06_CLAUSES: ReadonlyArray<{ what: string; test: RegExp }> = [
      { what: 'the absence carried with no finding', test: /carriedFindings\.length === 0/ },
      { what: 'the blocker on half a stage', test: /kind === 'blocker'/ },
      { what: 'the judgement with one', test: /kind === 'judgement'/ },
      { what: 'a rig that HAS a stage recording neither', test: /blockerless/ },
    ];
    const ig06Probes = [
      ...(ig06Block === '' ? ['IG06\'s block could not be located, so this case cannot conclude anything'] : []),
      ...(ig06Block.includes(IG06_NAME) ? [] : ['IG06\'s block no longer holds the case name it prints']),
      ...(ig06Block === '' ? [] : IG06_CLAUSES.filter(({ test }) => !test.test(ig06Block)).map(({ what }) => `IG06 no longer reads ${what}`)),
      ...(outside.length === 0 ? [] : [`${outside.length} reading(s) of a NO_STAGE finding outside IG06: ${outside.map(({ path }) => path).join(', ')}`]),
      ...(movedHeld ? [] : ['a duplicate in a moved suite was not detected with the runner held fixed']),
    ];
    say(
      'IG24_THE_STAGE_LESS_CASE_IS_STILL_IG06S_AND_IS_STATED_ONCE',
      ig06Probes.length === 0,
      probeDetail(
        ig06Probes.length === 0,
        ig06Probes,
        `IG06's block (${ig06Block.length} characters) still reads all ${IG06_CLAUSES.length} of: ` +
          `${IG06_CLAUSES.map(({ what }) => what).join(', ')}; and all ${stageReads.length} reading(s) of a ` +
          'NO_STAGE finding in the selftest sources are inside it. The moved-source duplicate was named.',
        (count) => `${count} thing(s) about where the stage-less contract lives:`,
      ),
      'the third state of the stage was already gated and issues #622 and #626 must not have moved it. Read rather ' +
        'than repeated, for this file\'s own reason: a second copy of a three-sided measurement is two gates that ' +
        'have to agree, and the one that goes stale is the copy. The negative clause is what makes it a gate — ' +
        'IG23 deliberately measures only that the refusal does NOT reach a stage-less header, and says nothing ' +
        'about what is recorded there',
    );
  }

  // --- IG25/IG26: the finding codes, against the page that documents them ----
  //
  // The code is the one part of a finding line that is the same on every run —
  // `IngestFinding.code` says as much, *"so a table can count them and a doc can
  // name one"* — and no shipped document named twelve of them (issue #675), ten
  // of those blockers that decide the exit code. The repair is a table in
  // `docs/INGEST.md` §2.0; what makes it a table rather than a list somebody
  // typed is this pair:
  //
  //   IG25  the page and the module agree     read out of both, compared as sets
  //   IG26  it says so when they do not       a row removed, invented, flipped; the heading taken away
  //
  // ⚠️ **The card's own list was short and the shape of the miss is the lesson.**
  // Nineteen codes were extracted by a scan for quoted ones, and three `note(`
  // calls COMPOSE a code instead — so `PATH_TIMELINE`, `PHYSICS_TIMELINE`,
  // `SLIDER_TIMELINE`, `IK_KEY_FIELD` and `TRANSFORM_KEY_FIELD` were in neither
  // the source's list nor the page's, and one of the five is what `IG12` twelve
  // cases up is about. A control built on the same scan would have agreed with
  // itself, which is why `ingestFindingCodes` counts `note(` calls against the
  // sites it could read and `IG25` carries that as a floor.
  {
    const ingestSource = readFileSync(resolve(ROOT, 'src/ingest.ts'), 'utf8');
    const ingestPage = readFileSync(resolve(ROOT, INGEST_PAGE), 'utf8');
    const emitted = ingestFindingCodes(ingestSource);
    const stated = findingCodeRows(ingestPage);
    const disagreements = findingCodeFaults(emitted.codes, stated);
    const tableProbes = [
      ...disagreements,
      ...emitted.unresolved,
      ...floorProbes(
        [
          [emitted.sites, emitted.calls, `${emitted.sites} of ${emitted.calls} \`note(\` call(s) in src/ingest.ts were read`],
          [emitted.codes.size, 1, `${emitted.codes.size} code(s) came back from the module`],
          [stated === null ? 0 : stated.rows.size, 1, `${stated === null ? 0 : stated.rows.size} row(s) came back from the page`],
        ],
        'and a code the scan cannot see is absent from BOTH sides, which is the one failure comparing two sets ' +
          'is structurally unable to report',
      ),
    ];
    const tableHeld = tableProbes.length === 0;
    say(
      'IG25_EVERY_FINDING_CODE_THE_MODULE_EMITS_IS_A_ROW_ON_THE_PAGE_UNDER_THE_GUTTER_IT_PRINTS',
      tableHeld,
      probeDetail(
        tableHeld,
        tableProbes,
        `${emitted.codes.size} code(s) off ${emitted.sites} of ${emitted.calls} \`note(\` call(s), against ` +
          `${stated === null ? 0 : stated.rows.size} row(s) of ${INGEST_PAGE}: ` +
          `${[...emitted.codes].map(([code, kinds]) => `${code} ${[...kinds].map((kind) => INGEST_GUTTERS[kind]).sort().join('+')}`).sort().join(', ')}`,
        (count) => `${count} thing(s) the page and the module do not agree about:`,
      ),
      'the validator\'s messages are the UI and `ingest`\'s findings are the same surface — a code an agent reads ' +
        'and has to act on. Eighteen of the twenty-five were named in no shipped document at all, so the only ' +
        'reading of one was the sentence beside it, and the commonest code in a real run was among them. Twelve ' +
        'is the figure issue #675 carries, and the difference is the five composed codes its scan could not see ' +
        'plus the family. The comparison is two-way on purpose: a ' +
        'row for a code nothing emits is the same defect pointed the other way, and it is the one a rename ' +
        'produces. The gutter is compared too, because the gutter is what the exit code turns on',
    );

    // IG26 — the plants. Each is an edit to a COPY of the page text; the page on
    // disk is never written, so this needs no mutation window and cannot leave
    // a tree behind it.
    const sampleCode = [...emitted.codes.keys()].sort()[0] ?? '';
    const blockerCode = [...emitted.codes].sort().find(([, kinds]) => kinds.has('blocker'))?.[0] ?? '';
    const INVENTED = 'NO_SUCH_FINDING';
    const rowsOf = (doc: string): string[] => doc.split('\n');
    const withoutRow = (code: string): string =>
      rowsOf(ingestPage)
        .filter((line) => !ruleRowOf(line, code))
        .join('\n');
    const withInventedRow = (): string =>
      ingestPage.replace(
        new RegExp(`^(?=\\| ${ROW_ANCHOR}\`${sampleCode}\` \\|)`, 'm'),
        () => `| <a id="${INVENTED}"></a>\`${INVENTED}\` | \`BLOCK\` | 1 | planted | planted |\n`,
      );
    const withFlippedGutter = (code: string): string =>
      rowsOf(ingestPage)
        .map((line) =>
          ruleRowOf(line, code) ? line.replace(INGEST_GUTTERS.blocker, INGEST_GUTTERS.lossy) : line,
        )
        .join('\n');
    const faultsOf = (doc: string): string[] => findingCodeFaults(emitted.codes, findingCodeRows(doc));
    const removed = raisedBy(faultsOf(withoutRow(sampleCode)), { was: disagreements, at: `${sampleCode}:` });
    const invented = raisedBy(faultsOf(withInventedRow()), { was: disagreements, at: `${INVENTED}:` });
    const flipped = raisedBy(faultsOf(withFlippedGutter(blockerCode)), { was: disagreements, at: `${blockerCode}:` });
    const headless = raisedBy(faultsOf(ingestPage.replace(FINDING_TABLE_HEADING, '#### Something else')), {
      was: disagreements,
      at: INGEST_PAGE,
    });
    const plantProbes = [
      ...(sampleCode === '' || blockerCode === ''
        ? ['the module gave up no code to plant with, so none of the clauses below can conclude anything']
        : []),
      ...(emitted.codes.has(INVENTED) ? [`the module emits ${INVENTED}, so the invented row is not invented`] : []),
      ...(removed.length > 0 ? [] : [`${sampleCode}: a row taken out of the copy was NOT faulted`]),
      ...(invented.length > 0 ? [] : [`${INVENTED}: a row for a code nothing emits was NOT faulted`]),
      ...(flipped.length > 0 ? [] : [`${blockerCode}: a gutter cell flipped from a blocker to a loss was NOT faulted`]),
      ...(headless.length > 0 ? [] : [`${INGEST_PAGE}: the table's own heading taken away was NOT faulted`]),
    ];
    const plantsHeld = plantProbes.length === 0;
    say(
      'IG26_A_ROW_REMOVED_INVENTED_OR_FLIPPED_AND_A_MISSING_HEADING_ARE_EACH_NAMED',
      plantsHeld,
      probeDetail(
        plantsHeld,
        plantProbes,
        `4 plant(s) on a copy of ${INGEST_PAGE}, each faulted by name — ${removed[0] ?? ''}; ${invented[0] ?? ''}; ` +
          `${flipped[0] ?? ''}; ${headless[0] ?? ''}`,
        (count) => `${count} plant(s) the comparison did not report:`,
      ),
      'a table nobody has seen refused is a table nobody is holding to anything, and the three ways it can go ' +
        'wrong are not one clause: a row can be missing, a row can name something the source no longer emits, and ' +
        'a row can be there with the wrong gutter — which is the quiet one, because it changes what a reader ' +
        'believes about the exit code while the code count still reconciles. The fourth plant is the floor rather ' +
        'than a spelling: a heading that moved would leave both sets empty and every other clause vacuously true',
    );
  }
}

/** The page whose §2.0 documents what `ingest` prints, read by `IG25` and planted on by `IG26`. */
const INGEST_PAGE = 'docs/INGEST.md';

/** The heading the finding-code table sits under, which is also the fence `IG26` takes away. */
const FINDING_TABLE_HEADING = '#### Every finding code';

/**
 * The finding-code rows a page states: the code, the gutters its cell names and
 * the exit it claims. `null` where the section itself is not there, which is a
 * floor the caller reports rather than an empty table it would read as agreement.
 */
function findingCodeRows(
  doc: string,
): { rows: Map<string, { gutters: string[]; exit: string }>; repeated: string[] } | null {
  const at = doc.indexOf(FINDING_TABLE_HEADING);
  if (at < 0) return null;
  const rest = doc.slice(at + FINDING_TABLE_HEADING.length);
  const ends = rest.search(/\n#{1,4} /);
  const section = ends < 0 ? rest : rest.slice(0, ends);
  const rows = new Map<string, { gutters: string[]; exit: string }>();
  const repeated: string[] = [];
  for (const match of section.matchAll(/^\| (?:<a id="[^"]*"><\/a>)?`([A-Z_<>]+)` \|([^|]*)\|([^|]*)\|/gm)) {
    const code = match[1];
    if (rows.has(code)) {
      repeated.push(code);
      continue;
    }
    rows.set(code, {
      gutters: Object.values(INGEST_GUTTERS)
        .filter((gutter) => match[2].includes(gutter))
        .sort(),
      exit: match[3].replace(/[`\s]/g, ''),
    });
  }
  return { rows, repeated };
}

/**
 * What the page and the module disagree about, one row per disagreement.
 *
 * Both directions, because they are different defects: a code with no row is a
 * finding an agent can only read from the sentence beside it, and a row for a
 * code nothing emits is what a rename leaves behind. The gutter is compared as
 * well, and the exit derived from it rather than read twice — a cell claiming
 * exit 0 under a blocker is the quiet one, since the code count still reconciles.
 */
function findingCodeFaults(
  codes: ReadonlyMap<string, ReadonlySet<IngestFinding['kind']>>,
  stated: { rows: Map<string, { gutters: string[]; exit: string }>; repeated: string[] } | null,
): string[] {
  if (stated === null) {
    return [`${INGEST_PAGE}: no section headed "${FINDING_TABLE_HEADING}", so there is no table to compare against`];
  }
  const faults: string[] = [];
  for (const code of stated.repeated) faults.push(`${code}: the table states it on more than one row`);
  for (const code of [...codes.keys()].sort()) {
    const row = stated.rows.get(code);
    if (row === undefined) {
      faults.push(`${code}: \`src/ingest.ts\` emits it and the table has no row for it`);
      continue;
    }
    const gutters = [...(codes.get(code) ?? [])].map((kind) => INGEST_GUTTERS[kind]).sort();
    if (row.gutters.join(' ') !== gutters.join(' ')) {
      faults.push(
        `${code}: the table's gutter cell names ${row.gutters.join(' ') || 'nothing'} where the source records ` +
          `${gutters.join(' ')}`,
      );
    }
    const exit = gutters.includes(INGEST_GUTTERS.blocker) ? '1' : '0';
    if (row.exit !== exit) faults.push(`${code}: the table states exit ${row.exit} where a ${gutters.join('/')} gutter means ${exit}`);
  }
  for (const code of [...stated.rows.keys()].sort()) {
    if (!codes.has(code)) faults.push(`${code}: the table has a row and no \`note(\` in \`src/ingest.ts\` emits it`);
  }
  return faults;
}

export { findingCodeRows, INGEST_PAGE };
