import { ingestFindingCodes } from '../support/guide-readers.ts';
import { floorProbes } from '../support/floor-probes.ts';
import { probeDetail, reportCase } from '../support/report.ts';
import { raisedBy } from '../support/plant-faults.ts';
import { ROOT } from '../support/root.ts';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { findingLine } from '../../src/ingest.ts';
import { VOTE_RULES } from '../../src/ballot.ts';
import {
  allRuleRows,
  COMPILE_ERROR_SECTION,
  GUIDE_RULES,
  compileErrorLine,
  failLine,
  GUIDE_FILE,
  GUIDE_RULE_TABLES_ELSEWHERE,
  guideAnswer,
  guidePointer,
  guideSections,
  numberingFaults,
  type GuideSection,
} from '../../src/guide.ts';
import { ASSERTION_NAMES } from '../../src/validate.ts';
import { MODEL_PARSE_KIND } from '../../src/assertions/model/parse.ts';
import { compileGuideCensus } from './guide/compile-census.ts';
import {
  guideSectionOutputFaults,
  emittableRules,
  guideTextsAt,
  guideRowFaults,
  guideAnchorFaults,
  GUIDE_POINTER_WRITER,
  pointerBypasses,
  tsFilesUnder,
  caught,
} from './guide/ledger.ts';
import { runCompileControls } from './guide/compile-controls.ts';
import { runOutputControls } from './guide/output-controls.ts';
import { runBoundaryControls } from './guide/boundaries.ts';

// ---------------------------------------------------------------------------
// guide — the row a failure line names, one ledger, one pointer (issue #1397)
// ---------------------------------------------------------------------------

function runGuideSuite(): number {
  console.log('\n── the guide: one ledger, the row a line names, and the pointer to it (issue #1397) ──');
  let bad = 0;
  const say = (name: string, ok: boolean, detail: string, why: string): void => {
    bad += reportCase(name, ok, detail, why);
  };
  const root = ROOT;
  const texts = guideTextsAt(root);
  const rows = allRuleRows(texts);
  const compileSources = tsFilesUnder(root, 'src').map((path) => ({ path, text: readFileSync(join(root, path), 'utf8') }));
  const compileCensus = compileGuideCensus(compileSources);
  const rules = emittableRules(readFileSync(join(root, 'src/ingest.ts'), 'utf8'), compileCensus.sites);
  console.log(`COMPILE_SOURCE_CODES ${JSON.stringify([...new Set(compileCensus.sites.flatMap((site) => site.code === null ? [] : [site.code]))].sort())}`);
  console.log(`COMPILE_GUIDE_ROWS ${JSON.stringify(rows.filter((row) => row.rule.startsWith('CE_')).map((row) => row.rule).sort())}`);
  console.log(`COMPILE_SOURCE_SITES ${compileCensus.sites.length}, coded ${compileCensus.sites.filter((site) => site.code !== null).length}, relayed ${compileCensus.sites.filter((site) => site.relay).length}`);

  // GD01 — the gate: every rule the source can emit has exactly one row, and no row names a rule it cannot.
  {
    const live = guideRowFaults(rules, rows);
    const probes = [
      ...live,
      ...floorProbes(
        [
          [rules.size, ASSERTION_NAMES.length + VOTE_RULES.length + 20, `${rules.size} rule(s) were read off the source`],
          [rows.length, rules.size, `${rows.length} rule row(s) were read off the guide and ${GUIDE_RULE_TABLES_ELSEWHERE.map((t) => t.file).join(', ')}`],
          [rows.filter((row) => row.file !== GUIDE_FILE).length, 20, `${rows.filter((row) => row.file !== GUIDE_FILE).length} row(s) were read off the finding-code table`],
        ],
        'so a reader matched less than the tables hold, and two lists that agree about nothing agree',
      ),
    ];
    const cases: string[] = [];
    const first = rows.find((row) => row.file === GUIDE_FILE);
    const vote = rows.find((row) => row.rule === VOTE_RULES[0]);
    if (first === undefined || vote === undefined) probes.push('the guide has no assertion row or no vote row to plant on, so no plant was made');
    else {
      const removed = texts.guide.split('\n').filter((_, k) => k + 1 !== first.line).join('\n');
      caught('a row removed', raisedBy(guideRowFaults(rules, allRuleRows({ ...texts, guide: removed })), { was: live }), first.rule, cases, probes);
      const PHANTOM = 'A99_PHANTOM_PLANTED_BY_GD01';
      const phantom = texts.guide.replace(first.text, () => `${first.text}\n${first.text.replaceAll(first.rule, PHANTOM)}`);
      caught('a phantom row added', raisedBy(guideRowFaults(rules, allRuleRows({ ...texts, guide: phantom })), { was: live }), PHANTOM, cases, probes);
      const doubled = texts.guide.replace(first.text, () => `${first.text}\n${vote.text}`);
      caught('a second row for a rule that has one', raisedBy(guideRowFaults(rules, allRuleRows({ ...texts, guide: doubled })), { was: live }), vote.rule, cases, probes);
    }
    const held = probes.length === 0;
    const where = [...new Set(rows.map((row) => row.file))].map((file) => `${rows.filter((row) => row.file === file).length} in ${file}`).join(', ');
    say(
      'GD01_EVERY_RULE_A_LINE_CAN_NAME_HAS_EXACTLY_ONE_ROW_AND_EVERY_ROW_NAMES_ONE',
      held,
      probeDetail(
        held,
        probes,
        `${rules.size} rule(s) a line can name — ${ASSERTION_NAMES.length} assertion(s), ${Object.keys(MODEL_PARSE_KIND).length} model-side parse rule(s), ` +
          `${VOTE_RULES.length} vote refusal(s), ${GUIDE_RULES.length} guide refusal(s), ` +
          `${ingestFindingCodes(readFileSync(join(root, 'src/ingest.ts'), 'utf8')).codes.size} ingest finding code(s), ${new Set(compileCensus.sites.flatMap((site) => site.code === null ? [] : [site.code])).size} compile refusal code(s) — ` +
          `each with exactly one of the ${rows.length} rule row(s) (${where}); over ${cases.length} plant(s): ${cases.join('; ')}`,
        (count) => `${count} way(s) the rule rows and the rules disagree:`,
      ),
      'issue #1397: the guide is the only map from a named failure to the file that has to change, and the pointer on every line is a promise that a row is there — the seven vote refusals had none, and two assertions had two',
    );
  }

  // GD02 — one writer: no module writes a coded failure line except through `failLine` / `findingLine`.
  {
    const sources = [...tsFilesUnder(root, 'src'), 'cli.ts', 'cli_core.ts'].map((path) => ({ path, text: readFileSync(join(root, path), 'utf8') }));
    const live = pointerBypasses(sources);
    const callers = (name: string): number =>
      sources.reduce((n, { path, text }) => n + (path === GUIDE_POINTER_WRITER ? 0 : [...text.matchAll(new RegExp(`(?<!function )\\b${name}\\(`, 'g'))].length), 0);
    const probes = [
      ...live,
      ...floorProbes(
        [
          [sources.length, 50, `${sources.length} module(s) were read`],
          [callers('failLine'), 2, `${callers('failLine')} call(s) of failLine — the gate's report and vote --record`],
          [callers('findingLine'), 2, `${callers('findingLine')} call(s) of findingLine — ingest and repack`],
          [callers('compileErrorLine'), 1, `${callers('compileErrorLine')} call(s) of compileErrorLine — the CLI's refusal chain`],
        ],
        'so the scan did not read the modules that print these lines',
      ),
    ];
    const cases: string[] = [];
    const plantOn = (path: string, line: string, mark: string): void => {
      const planted = sources.map((s) => (s.path === path ? { path, text: `${s.text}\n${line}\n` } : s));
      const at = `${path}:${sources.find((s) => s.path === path)!.text.split('\n').length + 1}`;
      caught(mark, raisedBy(pointerBypasses(planted), { was: live }), at, cases, probes);
    };
    plantOn('src/cli/spine_commands.ts', "console.error(`  FAIL  ${'V00'}: planted`);", 'a FAIL line written by hand');
    plantOn('src/guide/answer.ts', "console.error(`  FAIL  ${'V00'}: planted`);", 'a FAIL line in a sibling of the writer');
    plantOn('src/cli/core_commands.ts', 'console.error(`rigc compile error: ${String(1)}`);', 'a compile error line written by hand');
    plantOn('src/cli/repack/rebuild.ts', "lines.push(`  ${INGEST_GUTTERS.blocker.padEnd(5)} X`); const y = INGEST_GUTTERS['blocker'].padEnd(5);", 'a finding line written by hand');
    const held = probes.length === 0;
    say(
      'GD02_EVERY_LINE_THAT_NAMES_A_RULE_IS_WRITTEN_BY_THE_ONE_POINTER_WRITER',
      held,
      probeDetail(
        held,
        probes,
        `${sources.length} module(s) under src/ and the two entries: no FAIL line, finding line or compile error line written by hand; failLine called ${callers('failLine')} time(s), ` +
          `findingLine ${callers('findingLine')}, compileErrorLine ${callers('compileErrorLine')}; over ${cases.length} plant(s): ${cases.join('; ')}`,
        (count) => `${count} line writer(s) that bypass the pointer:`,
      ),
      'issue #1397: "one function writes it" is what makes every line carry the same pointer; a second writer is a line without one',
    );
  }

  // GD03 — the pointer is the shared form, and every rule it can name resolves through `guide` to one row.
  {
    const probes: string[] = [];
    const FORM = ' (see rigc guide A20_MESH_WEIGHTS_COHERENT)';
    if (guidePointer('A20_MESH_WEIGHTS_COHERENT') !== FORM) probes.push(`the pointer reads ${JSON.stringify(guidePointer('A20_MESH_WEIGHTS_COHERENT'))}, where the shared form is ${JSON.stringify(FORM)}`);
    const fail = failLine('A20_MESH_WEIGHTS_COHERENT', 'mesh "x" vertex 12 weights sum to 0.9000');
    if (fail !== `  FAIL  A20_MESH_WEIGHTS_COHERENT: mesh "x" vertex 12 weights sum to 0.9000${FORM}`) probes.push(`a FAIL line reads ${JSON.stringify(fail)}`);
    const finding = findingLine({ code: 'DURATION', where: 'animation "idle"', detail: 'planted', kind: 'judgement' });
    if (finding !== '  JUDGE DURATION: animation "idle" — planted (see rigc guide DURATION)') probes.push(`a finding line reads ${JSON.stringify(finding)}`);
    const compiled = compileErrorLine('rig.json: a rig spec needs a "name"');
    if (compiled !== 'rigc compile error: rig.json: a rig spec needs a "name" (see rigc guide §5.1)') probes.push(`a compile error line reads ${JSON.stringify(compiled)}`);
    const codedCompile = compileErrorLine('rig.json: a rig spec needs a "name"', 'CE_RIG_NAME_REQUIRED');
    if (codedCompile !== 'rigc compile error: rig.json: a rig spec needs a "name" (see rigc guide CE_RIG_NAME_REQUIRED)') probes.push(`coded compile error line reads ${JSON.stringify(codedCompile)}`);
    const section = guideAnswer(COMPILE_ERROR_SECTION, texts);
    if (!section.ok) probes.push(`the section a compile error points at, ${COMPILE_ERROR_SECTION}, is refused: ${section.rule}: ${section.detail}`);
    // Every rule, and one member of each family, through the command's own reader.
    const asked = [...rules.keys()].map((rule) => (rule.includes('<') ? rule.replace(/<[A-Z]+>/g, 'POINT') : rule));
    let resolved = 0;
    for (const rule of asked) {
      const answer = guideAnswer(rule, texts);
      if (!answer.ok) probes.push(`${rule}: guide refuses it — ${answer.rule}: ${answer.detail}`);
      else resolved++;
    }
    const cases: string[] = [];
    const first = rows.find((row) => row.file === GUIDE_FILE);
    if (first !== undefined) {
      const removed = { ...texts, guide: texts.guide.split('\n').filter((_, k) => k + 1 !== first.line).join('\n') };
      const answer = guideAnswer(first.rule, removed);
      if (answer.ok) probes.push(`with ${first.rule}'s row removed, guide still answered it — the pointer would lead nowhere and say nothing`);
      else cases.push(`${first.rule}'s row removed -> refused by ${answer.rule}: ${answer.detail.slice(0, 120)}…`);
    }
    const held = probes.length === 0 && resolved === asked.length;
    say(
      'GD03_THE_POINTER_IS_THE_SHARED_FORM_AND_EVERY_RULE_IT_CAN_NAME_RESOLVES',
      held,
      probeDetail(
        held,
        probes,
        `the pointer is ${JSON.stringify(FORM)} for A20, on a FAIL line and on a finding line alike, and a compile error's ends ` +
          `" (see rigc guide ${COMPILE_ERROR_SECTION})", which guide prints; ${resolved} of ${asked.length} rule(s) ` +
          `(a family asked as its POINT member) answered by guide over the shipped texts; ${cases.join('; ')}`,
        (count) => `${count} way(s) the pointer is not the form, or leads nowhere:`,
      ),
      'issue #1397 and rig-c/parts#343: the form is shared with rig-parts word for word — "that text, that spacing, nothing else" — and a pointer that resolves to no row is a line that lies',
    );
  }

  // GD04 — the numbers the guide writes on its ### and #### headings are the positions §<n>.<m> and §<n>.<m>.<k> count.
  {
    const live = numberingFaults(texts.guide);
    const sections = guideSections(texts.guide);
    const subs = sections.filter((s) => s.heading.level === 3);
    const subsubs = sections.filter((s) => s.heading.level === 4);
    const numbered = (list: readonly GuideSection[]): number => list.filter((s) => /^\d/.test(s.heading.title)).length;
    const probes = [
      ...live,
      ...floorProbes(
        [
          [subs.length, 40, `${subs.length} ### heading(s) were counted`],
          [subsubs.length, 10, `${subsubs.length} #### heading(s) were counted`],
        ],
        'so the heading reader matched less than the guide holds',
      ),
    ];
    const cases: string[] = [];
    const lines = texts.guide.split('\n');
    const at = (address: string): GuideSection | undefined => sections.find((s) => s.address === address);
    const swap = (a: GuideSection, b: GuideSection, level: string): string =>
      lines
        .map((line, k) =>
          k + 1 === a.heading.line
            ? line.replace(`${level} ${a.address} `, `${level} ${b.address} `)
            : k + 1 === b.heading.line
              ? line.replace(`${level} ${b.address} `, `${level} ${a.address} `)
              : line,
        )
        .join('\n');
    const five2 = at('5.2');
    const five3 = at('5.3');
    const eleven1 = at('4.11.1');
    const eleven2 = at('4.11.2');
    const lettered = lines.findIndex((line) => /^##### 10\.6b /.test(line));
    if (five2 === undefined || five3 === undefined || eleven1 === undefined || eleven2 === undefined || lettered < 0) {
      probes.push('the guide has no §5.2/§5.3, no §4.11.1/§4.11.2 or no ##### 10.6b to plant on, so no plant was made');
    } else {
      caught('§5.2 and §5.3 written in each other\'s place', raisedBy(numberingFaults(swap(five2, five3, '###')), { was: live }), `${GUIDE_FILE}:${five2.heading.line} "### 5.3 `, cases, probes);
      caught('§4.11.1 and §4.11.2 written in each other\'s place', raisedBy(numberingFaults(swap(eleven1, eleven2, '####')), { was: live }), `${GUIDE_FILE}:${eleven1.heading.line} "#### 4.11.2 `, cases, probes);
      const raised = lines.map((line, k) => (k === lettered ? line.slice(1) : line));
      caught('a lettered heading raised back to ####', raisedBy(numberingFaults(raised.join('\n')), { was: live }), `${GUIDE_FILE}:${lettered + 1} "#### 10.6b `, cases, probes);
    }
    const held = probes.length === 0;
    say(
      'GD04_EVERY_NUMBERED_HEADING_SITS_WHERE_GUIDE_COUNTS_IT',
      held,
      probeDetail(
        held,
        probes,
        `${subs.length} ### heading(s) (${numbered(subs)} numbered) and ${subsubs.length} #### heading(s) (${numbered(subsubs)} numbered) under ` +
          `${sections.filter((s) => s.heading.level === 2).length} numbered chapter(s), each number the one §<n>.<m> or §<n>.<m>.<k> counts it at; ` +
          `over ${cases.length} plant(s): ${cases.join('; ')}`,
        (count) => `${count} heading(s) whose written number is not where guide counts them:`,
      ),
      'HQ\'s rulings on rig-c/parts#343: §<n>.<m> is the m-th ### under ## <n>. and §<n>.<m>.<k> the k-th #### under that, counted when it is read — so a number written on a heading has to be that count, or `rigc guide §4.6` prints a heading that says 4.5.1',
    );
  }

  // GD05 — the web anchor at the start of every rule row's first cell, the rule name verbatim.
  {
    const live = guideAnchorFaults(rows);
    const probes = [...live];
    const cases: string[] = [];
    const first = rows.find((row) => row.file === GUIDE_FILE);
    const id = first?.anchor ?? null;
    if (first === undefined || id === null) probes.push('the guide has no anchored row to plant on, so no plant was made');
    else {
      const bare = texts.guide.replace(first.text, () => first.text.replace(`<a id="${id}"></a>`, ''));
      caught('an anchor taken off', raisedBy(guideAnchorFaults(allRuleRows({ ...texts, guide: bare })), { was: live }), `${first.rule}: ${GUIDE_FILE}:${first.line} has no`, cases, probes);
      const wrong = texts.guide.replace(first.text, () => first.text.replace(`<a id="${id}"></a>`, `<a id="${id.toLowerCase()}"></a>`));
      caught('an anchor not spelled as its rule', raisedBy(guideAnchorFaults(allRuleRows({ ...texts, guide: wrong })), { was: live }), `${first.rule}: ${GUIDE_FILE}:${first.line} opens with`, cases, probes);
    }
    const held = probes.length === 0;
    say(
      'GD05_EVERY_RULE_ROW_OPENS_WITH_ITS_OWN_ANCHOR',
      held,
      probeDetail(
        held,
        probes,
        `${rows.length} rule row(s), each opening with <a id="<RULE>"></a> for its own rule, no id used twice in one file; over ${cases.length} plant(s): ${cases.join('; ')}`,
        (count) => `${count} row(s) a link cannot land on:`,
      ),
      'issue #1397 change 4: a link to AUTHORING.md#<RULE> on github.com lands on the row only if the row carries the id',
    );
  }

  // GD06 — the command, as an agent runs it, on each kind of name and through both entries.
  {
    const probes: string[] = [];
    const cases: string[] = [];
    const run = (entry: string, args: string[]): { status: number | null; stdout: string; stderr: string } => {
      const r = spawnSync(process.execPath, [entry, 'guide', ...args], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
      return { status: r.status, stdout: r.stdout, stderr: r.stderr };
    };
    const rowText = (rule: string): string => rows.find((row) => row.rule === rule)?.text ?? `(no row for ${rule})`;
    const ingestRule = [...rules.keys()].find((rule) => rows.some((row) => row.rule === rule && row.file !== GUIDE_FILE)) ?? '';
    const sectionOutput = (address: string, all = false) => (out: string): string | null => {
      const faults = guideSectionOutputFaults(texts.guide, address, out, all);
      return faults.length === 0 ? null : faults.join('; ');
    };
    const expectations: Array<{ what: string; args: string[]; status: number; out: (stdout: string, stderr: string) => string | null }> = [
      { what: 'a compile code', args: ['CE_RIG_NAME_REQUIRED'], status: 0, out: (o) => (o.startsWith(`${GUIDE_FILE} §5.1.`) && o.includes(rowText('CE_RIG_NAME_REQUIRED')) ? null : 'not its one compile row under its positional slice') },
      { what: 'an unknown compile code', args: ['CE_RIG_NAME_REQUIRE'], status: 1, out: (o, e) => (o === '' && e.startsWith('FAIL  GUIDE_RULE_KNOWN:') && e.includes('the nearest: CE_RIG_NAME_REQUIRED, ') && e.endsWith(' (see rigc guide GUIDE_RULE_KNOWN)\n') ? null : 'not the unknown-code refusal with real nearest names') },
      { what: 'an assertion', args: ['A20_MESH_WEIGHTS_COHERENT'], status: 0, out: (o) => (o.startsWith(`${GUIDE_FILE} §5.2, line `) && o.includes(rowText('A20_MESH_WEIGHTS_COHERENT')) ? null : 'not its §5.2 row under the file and section') },
      { what: 'a vote refusal', args: [VOTE_RULES[0]], status: 0, out: (o) => (o.includes(rowText(VOTE_RULES[0])) ? null : 'not its row') },
      { what: 'an ingest finding code', args: [ingestRule], status: 0, out: (o) => (o.startsWith('docs/INGEST.md, line ') && o.includes(rowText(ingestRule)) ? null : 'not its row from docs/INGEST.md, naming that file') },
      { what: 'a family member', args: ['ATTACHMENT_POINT'], status: 0, out: (o) => (o.includes('the row for the family ATTACHMENT_<TYPE>') ? null : 'not the family row, said as one') },
      { what: 'a section', args: ['§5'], status: 0, out: sectionOutput('5') },
      { what: 'a ### listing its ####', args: ['§4.5'], status: 0, out: sectionOutput('4.5') },
      { what: 'the compile parent index within the byte cap', args: ['§5.1'], status: 0, out: (o) => new TextEncoder().encode(o).length > 30000 ? '§5.1 printed more than 30000 UTF-8 bytes' : sectionOutput('5.1')(o) },
      { what: 'all compile groups', args: ['§5.1', '--all'], status: 0, out: sectionOutput('5.1', true) },
      { what: '--all before the section', args: ['--all', '§5.1'], status: 0, out: sectionOutput('5.1', true) },
      { what: 'all chapter subsections', args: ['§5', '--all'], status: 0, out: sectionOutput('5', true) },
      { what: 'all #### bodies', args: ['§4.5', '--all'], status: 0, out: sectionOutput('4.5', true) },
      { what: 'a compile leaf', args: ['§5.1.1'], status: 0, out: sectionOutput('5.1.1') },
      { what: 'a compile leaf with --all', args: ['§5.1.1', '--all'], status: 0, out: sectionOutput('5.1.1', true) },
      { what: '--all with a rule', args: ['CE_RIG_NAME_REQUIRED', '--all'], status: 2, out: (o, e) => o === '' && e.startsWith('rigc: guide --all takes a §section,') && e.includes('omit --all to read its row') ? null : 'not the section-only --all usage refusal' },
      { what: 'an unknown guide flag', args: ['§5.1', '--al'], status: 2, out: (o, e) => o === '' && e.includes('--al') ? null : 'not a usage refusal naming --al' },
      { what: 'a ####', args: ['§4.5.1'], status: 0, out: (o) => (/^docs\/AUTHORING\.md §4\.5\.1 "4\.5\.1 [^"]*", lines /.test(o) && o.includes('\n#### 4.5.1 ') && !o.includes('\n#### 4.5.2 ') ? null : 'not §4.5.1 alone') },
      { what: 'a subsection', args: ['§5.2'], status: 0, out: (o) => (o.includes('\n### 5.2 Assertions') && !o.includes('\n### 5.3 ') ? null : 'not §5.2 alone') },
      {
        what: 'an unknown rule',
        args: ['A20_MESH_WEIGHT_COHERENT'],
        status: 1,
        out: (o, e) =>
          o === '' && /^FAIL {2}GUIDE_RULE_KNOWN: "A20_MESH_WEIGHT_COHERENT" — no row in docs\/AUTHORING\.md or docs\/INGEST\.md names it; the nearest: A20_MESH_WEIGHTS_COHERENT, [A-Z0-9_]+, [A-Z0-9_]+ \(see rigc guide GUIDE_RULE_KNOWN\)\n$/.test(e)
            ? null
            : 'not the GUIDE_RULE_KNOWN refusal with the three nearest real names, the right one first',
      },
      {
        what: 'an unknown section',
        args: ['§5.9'],
        status: 1,
        out: (o, e) =>
          o === '' && /^FAIL {2}GUIDE_SECTION_KNOWN: "§5\.9" — no such section; the deepest that exists is §5 "5\. Reading a failure", whose sections are: §5\.1, §5\.2, (§5\.\d, )*§5\.\d \(see rigc guide GUIDE_SECTION_KNOWN\)\n$/.test(e)
            ? null
            : 'not the GUIDE_SECTION_KNOWN refusal naming §5 and its sections',
      },
    ];
    for (const entry of ['cli.ts', 'cli_core.ts']) {
      for (const want of expectations) {
        const r = run(entry, want.args);
        const wrong = r.status !== want.status ? `exit ${String(r.status)}, not ${want.status}` : want.out(r.stdout, r.stderr);
        if (wrong !== null) probes.push(`${entry} guide ${want.args.join(' ')} (${want.what}): ${wrong} — ${JSON.stringify((r.stdout || r.stderr).slice(0, 200))}`);
        else if (entry === 'cli.ts') cases.push(`${want.what} -> exit ${want.status}`);
      }
    }
    const held = probes.length === 0;
    say(
      'GD06_GUIDE_ANSWERS_EVERY_KIND_OF_NAME_FROM_THE_SHIPPED_FILES_ON_BOTH_ENTRIES',
      held,
      probeDetail(
        held,
        probes,
        `rigc guide through cli.ts and cli_core.ts: ${cases.join('; ')}`,
        (count) => `${count} answer(s) that are not the shared form:`,
      ),
      'issue #1397 changes 1, 2 and 7, and the form on rig-c/parts#343: a rule\'s row under its heading, a section, the file a finding code is read from, and a refusal by name with the nearest real names, exit 1',
    );
  }

  // GD07 — every shipped skill says, before its first section, that a failure line ends with the command to run first.
  {
    const skills = readdirSync(join(root, 'skills'), { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && existsSync(join(root, 'skills', entry.name, 'SKILL.md')))
      .map((entry) => `skills/${entry.name}/SKILL.md`)
      .sort();
    const missing = (text: string): boolean => {
      const body = text.split('\n## ')[0];
      return !body.includes('(see rigc guide <RULE>)') || !body.includes('Run that command first') || !body.includes('CE_') || !body.includes('§5.1.<k>') || !body.includes('30,000') || !body.includes('subsection index') || !body.includes('--all') || !body.includes('A leaf prints its full text either way');
    };
    const probes = [
      ...skills.filter((path) => missing(readFileSync(join(root, path), 'utf8'))).map((path) => `${path} does not say, before its first ## section, that a failure line ends with \`(see rigc guide <RULE>)\` and to run that command first`),
      ...floorProbes([[skills.length, 1, `${skills.length} shipped skill(s) were read`]], 'so the skills/ directory was not read'),
    ];
    const cases: string[] = [];
    if (skills.length > 0) {
      const text = readFileSync(join(root, skills[0]), 'utf8');
      if (missing(text.replace('Run that command first', 'Run it'))) cases.push(`${skills[0]} with the instruction reworded -> faulted`);
      else probes.push(`${skills[0]} with the instruction reworded was ` + 'not ' + 'caught');
      if (missing(text.replaceAll('--all', '--everything'))) cases.push(`${skills[0]} with --all reworded -> faulted`);
      else probes.push(`${skills[0]} with --all reworded was ` + 'not ' + 'caught');
    }
    const held = probes.length === 0;
    say(
      'GD07_EVERY_SHIPPED_SKILL_SAYS_TO_RUN_THE_POINTER_FIRST_BEFORE_ITS_FIRST_SECTION',
      held,
      probeDetail(held, probes, `${skills.length} skill(s) (${skills.join(', ')}) each say it before their first section; ${cases.join('; ')}`, (count) => `${count} skill(s) that do not:`),
      'issue #1397 change 6: an agent loads a skill before it meets its first failure, and the skill is where it learns that the line carries the command',
    );
  }

  runCompileControls(say, texts, rows, rules, compileSources, compileCensus);
  runOutputControls(say);
  runBoundaryControls(say);
  return bad;
}

export { runGuideSuite };
