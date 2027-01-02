import { HINGE_STEP, hingeLadder, hingeLadderStep, hingeWalkPhrase, searchHingeClause } from '../../../src/chainfit.ts';
import { compile } from '../../../src/compile.ts';
import { EDITOR_KEY_ORDER } from '../../../src/keyorder.ts';
import { DEFAULT_MAX_RESIDUAL, DEFAULT_SCALE_MAX, DEFAULT_SCALE_MIN, POSE_SPEC, placementWalls, poseLines, type PosePlacement, type PoseReport } from '../../../src/pose.ts';
import { floorProbes } from '../../support/floor-probes.ts';
import { gateProbe } from '../../support/gate-probe.ts';
import { ruleRowOf } from '../../support/guide-readers.ts';
import { compileHalvedMesh, halvedMeshPacks } from '../../support/halved-mesh-probes.ts';
import { ARTICULATED } from '../../support/legacy-fixtures.ts';
import { gateLooseAndPacked, manifestBaseAndOverlay, privateFixtureCopy, stagelessOptionsFor } from '../../support/loose-packed-probes.ts';
import { buildRootIn } from '../../support/omission-builds.ts';
import { raisedBy } from '../../support/plant-faults.ts';
import { writeProbeRig } from '../../support/probe-rig.ts';
import { firstFew, probeDetail } from '../../support/report.ts';
import { runCli } from '../../support/run-cli.ts';
import { validate } from '../../support/supplier-journal.ts';
import { writeSolidRgbaPng } from '../../support/typed-png-probes.ts';
import { gateStagelessSpecBackdrop } from './backdrop.ts';
import { type CurrencyContext } from './context.ts';
import { interfaceFieldsIn } from './spec-fields.ts';
import { readFileSync, rmSync } from 'node:fs';
import { basename, join } from 'node:path';

export function checkGuideGeometry({ say, root }: CurrencyContext): void {
  // --- CUR72–CUR73: what the guide teaches about a `scale:` page's units is what rigc prints (#762)
  //
  // `CUR67`'s question asked of the two sentences #762 changed: §0.2 quotes the
  // fit line a `scale:` page prints, and §4's depth table quotes the refusal a
  // texel-sized sheet gets there. Each quote is compared — digits and quoted
  // names blanked, cut at every `…` — against what this build prints for the
  // same fixture, and a plant exchanges the word each one turns on.
  {
    const guidePath = 'docs/AUTHORING.md';
    const guide = readFileSync(join(root, guidePath), 'utf8');
    const packs = halvedMeshPacks();
    const shape = (text: string): string =>
      text
        .replace(/^[ \t]*#+ ?/gm, ' ')
        .replace(/"[^"]*"/g, '""')
        .replace(/\d+(\.\d+)?/g, '#')
        .replace(/\s+/g, ' ')
        .trim();
    const pieces = (quote: string | null): string[] =>
      quote === null
        ? []
        : quote
            .split('…')
            .map((piece) => shape(piece))
            .filter((piece) => piece.length > 0);
    const compare = (
      name: string,
      printed: string | null,
      quoteOf: (text: string) => string | null,
      plant: readonly [string, string],
      floor: number,
      where: string,
      why: string,
    ): void => {
      const taught = pieces(quoteOf(guide));
      const shaped = printed === null ? '' : printed.split('\n').map(shape).join('\n');
      const missing = taught.filter((piece) => !shaped.includes(piece));
      // Planted inside the quote itself, so the exchange cannot land on the same words elsewhere on the page.
      const quote = quoteOf(guide);
      const planted = pieces(quote === null ? null : quote.replace(plant[0], plant[1]));
      const plantedMissing = planted.filter((piece) => !shaped.includes(piece));
      const probes = [
        ...(typeof packs === 'string' ? [`the fixture was not built: ${packs}`] : []),
        ...(printed === null ? ['the build printed nothing to compare against'] : []),
        ...firstFew(
          missing.map((piece) => `${guidePath} ${where} quotes a clause rigc does not print: ${JSON.stringify(piece.slice(0, 110))}`),
          'clause(s)',
        ),
        ...(plantedMissing.length > missing.length
          ? []
          : [`the quote with ${JSON.stringify(plant[0])} exchanged is faulted no more often than the real one, so this reader is not reading the words`]),
        ...floorProbes([[taught.length, floor, `${taught.length} piece(s) of the quote were read`]], 'a reader that found fewer is comparing part of the quote'),
      ];
      const held = probes.length === 0;
      say(
        name,
        held,
        probeDetail(
          held,
          probes,
          `${taught.length} piece(s) of ${where}'s quote, digits and quoted names blanked, are clauses of what this build ` +
            `prints; the quote with ${JSON.stringify(plant[0])} exchanged is faulted`,
          (count) => `${count} clause(s) the page teaches that rigc does not print:`,
        ),
        why,
      );
    };

    // CUR72 — §0.2's `scale:` fit line.
    const fitPrinted =
      typeof packs === 'string'
        ? null
        : runCli([
            'explain', '--rig', packs.rigs.fan, '--motion', packs.motionPath, '--images', packs.parts,
            '--atlas-in', packs.honest, '--out', join(packs.dir, 'explain-doc'),
          ]).stdout;
    compare(
      'CUR72_THE_SCALE_PAGE_FIT_LINE_THE_GUIDE_QUOTES_IS_THE_LINE_EXPLAIN_PRINTS',
      fitPrinted,
      (text) => /```bash\n((?:#.*\n)*?#[^\n]*measured on the page's texels at scale:[^\n]*\n(?:#.*\n)*?)```/.exec(text)?.[1] ?? null,
      ["the drawing's pixels, measured", "the page's texels, measured"],
      1,
      '§0.2',
      'the section is where an author learns which unit the figure is in, and a quote that names the wrong grid ' +
        'is the defect #762 removed, restated in prose',
    );

    // CUR73 — §4's depth-table row for a texel-sized sheet on a `scale:` page.
    let refusal: string | null = null;
    if (typeof packs !== 'string') {
      try {
        compile({
          rigPath: packs.rigs.texelSheet,
          motionPath: packs.motionPath,
          outDir: join(packs.dir, 'refusal-doc'),
          imagesDir: packs.parts,
          atlasInPath: packs.honest,
        });
      } catch (err) {
        refusal = err instanceof Error ? err.message : String(err);
      }
    }
    compare(
      'CUR73_THE_SCALE_PAGE_SHEET_REFUSAL_THE_GUIDE_QUOTES_IS_THE_ONE_THE_COMPILER_RAISES',
      refusal,
      (text) => /^\| a sheet at the page's texel size, on a page that declares a `scale:` \| `([^`]*)`/m.exec(text)?.[1] ?? null,
      ['the part is a', 'the part is the'],
      2,
      '§4 (depth table)',
      'the table is the guide\'s index of refusals, and the row for this one is where an author finds out that ' +
        'the sheet is the art\'s size on a `scale:` page — a row quoting the texel-sized answer would send them to ' +
        'resample the file the compiler asks them to keep',
    );
    if (typeof packs !== 'string') rmSync(packs.dir, { recursive: true, force: true });
  }

  // --- CUR74–CUR75: the base-plate sentence the pages quote is the one A19 prints (issue #770)
  //
  // Every `*"…"*` quote in an `A19` table row is held to the refusal a
  // stageless rig-spec build prints for its opaque backdrop — the sentence that
  // says what would decide which image is the base plate. A quote reworded
  // on the page, or a sentence reworded in the rule, is red here.
  {
    const backdrop = gateStagelessSpecBackdrop();
    const live = backdrop.packed.failures.find((f) => f.assertion === 'A19_OVERLAY_PNGS_HAVE_ALPHA')?.detail ?? '';
    const quotesIn = (text: string): string[] =>
      text
        .split('\n')
        .filter((line) => ruleRowOf(line, 'A19_OVERLAY_PNGS_HAVE_ALPHA'))
        .flatMap((line) => [...line.matchAll(/\*"([^"]+)"\*/g)].map((m) => m[1]));
    const cases: Array<[string, string]> = [
      ['CUR74_THE_BASE_PLATE_SENTENCE_THE_GUIDE_QUOTES_IS_THE_ONE_A19_PRINTS', 'docs/AUTHORING.md'],
      ['CUR75_THE_BASE_PLATE_SENTENCE_THE_BENCHMARK_PAGE_QUOTES_IS_THE_ONE_A19_PRINTS', 'docs/BENCHMARK.md'],
    ];
    for (const [name, path] of cases) {
      const text = readFileSync(join(root, path), 'utf8');
      const quotes = quotesIn(text);
      const missing = quotes.filter((quote) => !live.includes(quote));
      const planted = quotesIn(text.replace(/(\| (?:<a id="[^"]*"><\/a>)?`A19_OVERLAY_PNGS_HAVE_ALPHA` \|[^\n]*?\*")(\S+)/, '$1RENAMED'));
      const plantedMissing = planted.filter((quote) => !live.includes(quote));
      const probes = [
        ...(live === '' ? ['the stageless rig-spec backdrop printed no A19 refusal, so nothing was compared'] : []),
        ...(quotes.length > 0 ? [] : [`no \`*"…"*\` quote stands in an A19 row of ${path}`]),
        ...missing.map((quote) => `${path} quotes a clause A19 does not print: ${JSON.stringify(quote.slice(0, 110))}`),
        ...(plantedMissing.length > missing.length ? [] : ['the same rows with a quote reworded are faulted no more often, so this reader is not reading the quote']),
      ];
      const held = probes.length === 0;
      say(
        name,
        held,
        probeDetail(
          held,
          probes,
          `${quotes.length} quote(s) in ${path}'s A19 rows are clauses of the sentence A19 prints for a stageless ` +
            'rig-spec backdrop; the same rows with a quote reworded are faulted',
          (count) => `${count} thing(s) the page's A19 quotes did not hold:`,
        ),
        'the page is where an author learns what would decide the base plate, and a quote the rule no longer ' +
          'prints sends them after a remedy the refusal does not name',
      );
    }
  }

  // --- CUR80–CUR81: the accepted-on-a-wall mark the guide teaches is the one `pose` prints (issue #737)
  //
  // Both read off the module: the console fragment comes out of `poseLines` over
  // a one-part report whose `walls` came out of `placementWalls`, at the default
  // ceiling, and the field row's keys are the keys that function returns. The
  // page is where an author learns which words mark a held value; a paraphrase
  // reads correct and sends nobody to the right line.
  {
    const guideFile = 'docs/AUTHORING.md';
    const guideText = readFileSync(join(root, guideFile), 'utf8');
    const guideLines = guideText.split('\n');
    const window = { min: DEFAULT_SCALE_MIN, max: DEFAULT_SCALE_MAX };
    const fullTurn = { min: -180, max: 180, wraps: true };
    const walls = placementWalls(DEFAULT_SCALE_MAX, 0, window, fullTurn, false);
    const onCeiling: PosePlacement = {
      x: 0,
      y: 0,
      rotationDeg: 0,
      scale: DEFAULT_SCALE_MAX,
      residual: 0,
      unexplained: 0,
      offCanvas: 0,
      footprint: 0,
      bbox: { x: 0, y: 0, width: 0, height: 0 },
    };
    const oneHeld: PoseReport = {
      spec: POSE_SPEC,
      space: '',
      images: '',
      frame: { path: '', width: 0, height: 0, background: { kind: 'unknown', colour: null, borderShare: 0, materialShare: 0 } },
      search: {
        scale: { min: window.min, max: window.max, steps: 0 },
        rotation: { minDeg: -180, maxDeg: 180, stepDeg: 0, steps: 0, degrees: [] },
        coarse: { frameLongSide: 0, partSpan: 0, strideFraction: 0, framePyramid: 0 },
        maxResidual: DEFAULT_MAX_RESIDUAL,
        ambiguity: { absolute: 0, relative: 0 },
      },
      caveats: [],
      parts: [
        {
          part: 'held.png',
          path: '',
          width: 0,
          height: 0,
          refusal: null,
          placement: onCeiling,
          walls,
          alternates: [],
          ambiguous: false,
          rotationFree: false,
          rotationSelfSimilarity: 1,
          coarse: null,
          legibility: null,
          notes: [],
        },
      ],
    };
    const printed = poseLines(oneHeld).find((row) => row.includes('held.png')) ?? '';
    const from = printed.indexOf('scale=');
    const to = printed.indexOf('  residual=');
    const fragment = from >= 0 && to > from ? printed.slice(from, to) : '';

    // CUR80: the console fragment.
    {
      const scan = (lines: readonly string[]): string[] =>
        fragment === '' || lines.some((line) => line.includes(fragment))
          ? []
          : [`${guideFile} does not quote the fragment an accepted placement on the default ceiling prints: ${JSON.stringify(fragment)}`];
      const standing = scan(guideLines);
      const probes = [...standing];
      if (fragment === '') probes.push(`\`poseLines\` printed no scale field for a placement on the ceiling: ${JSON.stringify(printed)}`);
      if (walls.length !== 1) probes.push(`\`placementWalls\` found ${walls.length} wall(s) for a scale on the default ceiling`);
      const at = guideLines.findIndex((line) => fragment !== '' && line.includes(fragment));
      let note = '';
      if (at >= 0) {
        const plant = (what: string, line: string): void => {
          const planted = [...guideLines];
          planted[at] = line;
          if (raisedBy(scan(planted), { was: standing }).length === 0) probes.push(`${what} was not caught`);
          else note = `${note}${note === '' ? '' : ' · '}${what} is faulted`;
        };
        plant('the wall named as the floor instead of the ceiling', guideLines[at].replace('(the ceiling of', '(the floor of'));
        plant('the clause dropped from the quoted line', guideLines[at].replace(/ \(the ceiling of --scale [^)]*\)/, ''));
      }
      const held = probes.length === 0;
      say(
        'CUR80_THE_ACCEPTED_WALL_CLAUSE_THE_GUIDE_QUOTES_IS_THE_ONE_POSE_PRINTS',
        held,
        probeDetail(
          held,
          probes,
          `${guideFile} §11.4 quotes ${JSON.stringify(fragment)}, which \`poseLines\` prints for a placement ` +
            `\`placementWalls\` puts on the default ceiling — and ${note}`,
        ),
        'the clause is how an author tells a value the window held from one the picture gave, so the page has to ' +
          'teach the words the report actually prints',
      );
    }

    // CUR81: the field row names every key of a wall.
    {
      const keys = walls.length > 0 ? Object.keys(walls[0]) : [];
      const rowOf = (lines: readonly string[]): string => lines.find((line) => line.startsWith('| `walls` |')) ?? '';
      const scan = (lines: readonly string[]): string[] => {
        const row = rowOf(lines);
        if (row === '') return [`${guideFile} §11.3 has no \`walls\` row`];
        return keys.filter((key) => !row.includes(`\`${key}\``)).map((key) => `${guideFile}'s \`walls\` row does not name the key \`${key}\``);
      };
      const standing = scan(guideLines);
      const probes = [...standing];
      if (keys.length === 0) probes.push('`placementWalls` returned no wall to read keys off');
      const at = guideLines.findIndex((line) => line.startsWith('| `walls` |'));
      if (at >= 0) {
        const planted = [...guideLines];
        planted[at] = planted[at].split(`\`${keys[1] ?? keys[0] ?? 'edge'}\``).join('`side`');
        if (raisedBy(scan(planted), { was: standing }).length === 0) probes.push('a row with one key renamed was not caught');
      }
      const held = probes.length === 0;
      say(
        'CUR81_THE_WALLS_ROW_THE_GUIDE_CARRIES_NAMES_EVERY_KEY_A_WALL_HAS',
        held,
        probeDetail(
          held,
          probes,
          `${guideFile} §11.3's \`walls\` row names ${keys.map((k) => `\`${k}\``).join(', ')}, the keys \`placementWalls\` ` +
            'returns — and the same row with one key renamed is faulted',
        ),
        'the JSON is what an agent reads, so a field row that names a key the report does not carry is a field ' +
          'nobody can find',
      );
    }
  }

  // --- CUR82: the hinge step the guide teaches is the one the ladder produces (issue #738)
  //
  // `CUR47`'s question asked of §12.4. The page calls `HINGE_STEP` a ceiling and
  // quotes one window's `search` clause and the note beside it; the clause is
  // rebuilt here by `searchHingeClause` over `hingeLadder` of the window the
  // PAGE names, and the note by `hingeWalkPhrase` of that ladder's step — so the
  // page is compared against what the module would print rather than against a
  // copy of it made on the day it was written.
  {
    const guidePath = 'docs/AUTHORING.md';
    const guideRaw = readFileSync(join(root, guidePath), 'utf8').split('\n');
    const CEILING = /The hinge step `(-?[\d.]+)°` is a \*\*ceiling\*\*/;
    const QUOTED = /`--hinge (-?[\d.]+),(-?[\d.]+)` prints `([^`]+)`/;
    const NOTED = /note says it was searched `([^`]+)`/;
    const scanGuide = (lines: readonly string[]): string[] => {
      const faults: string[] = [];
      const text = lines.join('\n').replace(/\s+/g, ' ');
      const ceiling = CEILING.exec(text);
      if (ceiling === null) {
        faults.push(`${guidePath} no longer calls the hinge step a ceiling, so nothing here reads it`);
      } else if (Number(ceiling[1]) !== HINGE_STEP) {
        faults.push(`${guidePath} calls ${ceiling[1]}° the ceiling on the hinge step and the module answers ${HINGE_STEP}`);
      }
      const quoted = QUOTED.exec(text);
      if (quoted === null) {
        faults.push(`${guidePath} quotes no \`search\` clause for a named --hinge window, so the step it teaches is unchecked`);
        return faults;
      }
      const minDeg = Number(quoted[1]);
      const maxDeg = Number(quoted[2]);
      const rungs = hingeLadder(minDeg, maxDeg);
      const stepDeg = hingeLadderStep(rungs);
      const built = searchHingeClause({ minDeg, maxDeg, stepDeg, steps: rungs.length });
      if (quoted[3] !== built) {
        faults.push(`${guidePath} teaches ${JSON.stringify(quoted[3])} for --hinge ${minDeg},${maxDeg} and this build prints ${JSON.stringify(built)}`);
      }
      const noted = NOTED.exec(text);
      const phrase = hingeWalkPhrase(stepDeg);
      if (noted === null) faults.push(`${guidePath} no longer quotes the note a chain part carries, so its step is unchecked`);
      else if (noted[1] !== phrase) {
        faults.push(`${guidePath} says a chain part's note reads ${JSON.stringify(noted[1])} and this build writes ${JSON.stringify(phrase)}`);
      }
      return faults;
    };
    const standing = scanGuide(guideRaw);
    const probes = [...standing];
    const at = guideRaw.findIndex((line) => CEILING.test(line));
    let note = '';
    if (at < 0) probes.push(`${guidePath} carries no line calling the hinge step a ceiling, and the plants need one`);
    else if (standing.length === 0) {
      const one = (what: string, line: string): void => {
        const raised = raisedBy(scanGuide(guideRaw.map((was, i) => (i === at ? line : was))), { was: standing });
        if (raised.length !== 1) {
          probes.push(
            `${what} was faulted ${raised.length} time(s) and this control requires one` +
              (raised.length === 0 ? '' : `: ${raised.join('; ')}`),
          );
        } else note = `${note}${note === '' ? '' : ' · '}${what}: "${raised[0]}"`;
      };
      one('the ceiling raised by a degree', guideRaw[at].replace(`\`${HINGE_STEP}°\` is a`, `\`${HINGE_STEP + 1}°\` is a`));
      one('the quoted step replaced by the constant it is a ceiling on', guideRaw[at].replace(/step ([\d.]+)° \(/, `step ${HINGE_STEP}° (`));
      one('the quoted note replaced by the constant', guideRaw[at].replace(/searched `in [\d.]+° steps`/, `searched \`in ${HINGE_STEP}° steps\``));
    }
    const held = probes.length === 0;
    say(
      'CUR82_THE_HINGE_STEP_THE_GUIDE_TEACHES_IS_THE_ONE_THE_LADDER_PRODUCES',
      held,
      probeDetail(
        held,
        probes,
        `${guidePath} calls ${HINGE_STEP}° a ceiling on the hinge step and quotes one window's \`search\` clause and ` +
          `note, which this build reproduces — and ${note}`,
      ),
      'the page is where an author learns what the `search` line promises; quoting the constant as the step ' +
        'teaches the string the report used to print over a ladder it did not walk',
    );
  }

  // --- CUR83-CUR84: the editor's key order, as the tree states it (#716) ----
  //
  // `src/keyorder.ts`'s `EDITOR_KEY_ORDER` is the one table; the guide prints
  // it and `src/types.ts`'s interfaces declare their fields in it. Both are
  // read here against the table, never against a copy of it.
  {
    const guidePath = 'docs/AUTHORING.md';
    const guideRaw = readFileSync(join(root, guidePath), 'utf8').split('\n');
    const HEAD = '| Kind | Keys, in the order the editor writes them |';
    const scanGuide = (lines: readonly string[]): string[] => {
      const at = lines.indexOf(HEAD);
      if (at < 0) return [`${guidePath} carries no table headed ${JSON.stringify(HEAD)}, so the order it teaches is unchecked`];
      const printed: Array<[string, string[]]> = [];
      for (let i = at + 2; i < lines.length && lines[i].startsWith('|'); i++) {
        const cells = lines[i].split('|').slice(1, -1).map((cell) => cell.trim());
        const kind = /^`([^`]+)`$/.exec(cells[0] ?? '')?.[1] ?? `(unreadable row ${i + 1})`;
        printed.push([kind, [...(cells[1] ?? '').matchAll(/`([^`]+)`/g)].map((m) => m[1])]);
      }
      const faults: string[] = [];
      const table = Object.entries(EDITOR_KEY_ORDER);
      for (const [kind, keys] of printed) {
        const row = EDITOR_KEY_ORDER[kind];
        if (row === undefined) faults.push(`${guidePath} prints a row for "${kind}", which the table does not have`);
        else if (row.join(',') !== keys.join(',')) faults.push(`${guidePath} prints "${kind}" as ${keys.join(', ')} and the table says ${row.join(', ')}`);
      }
      for (const [kind] of table) if (!printed.some(([k]) => k === kind)) faults.push(`${guidePath} prints no row for "${kind}"`);
      const inOrder = printed.map(([k]) => k).filter((k) => EDITOR_KEY_ORDER[k] !== undefined);
      const want = table.map(([k]) => k).filter((k) => inOrder.includes(k));
      if (inOrder.join(',') !== want.join(',')) faults.push(`${guidePath} prints the rows in another order than the table holds them`);
      return faults;
    };
    const standing = scanGuide(guideRaw);
    const probes = [...standing];
    const head = guideRaw.indexOf(HEAD);
    let note = '';
    // The plant needs a table it can read; where there is none, the standing
    // faults already say why.
    if (head >= 0 && standing.length === 0) {
      const first = head + 2;
      const cells = guideRaw[first].split('|');
      const keys = [...cells[2].matchAll(/`([^`]+)`/g)].map((m) => m[1]);
      const swapped = [keys[1], keys[0], ...keys.slice(2)].map((k) => `\`${k}\``).join(', ');
      const planted = guideRaw.map((line, i) => (i === first ? [...cells.slice(0, 2), ` ${swapped} `, ...cells.slice(3)].join('|') : line));
      const raised = raisedBy(scanGuide(planted), { was: standing });
      if (keys.length < 2) probes.push(`${guidePath}'s first row prints fewer than two keys, so swapping two measures nothing`);
      else if (raised.length !== 1) probes.push(`the first row's first two keys swapped raised ${raised.length} fault(s) and this control requires one`);
      else note = `the first row's first two keys swapped: "${raised[0]}"`;
    }
    const held = probes.length === 0;
    say(
      'CUR83_THE_KEY_ORDER_THE_GUIDE_PRINTS_IS_THE_TABLE_THE_EMITTER_APPLIES',
      held,
      probeDetail(
        held,
        probes,
        `${guidePath} prints ${Object.keys(EDITOR_KEY_ORDER).length} row(s), each the table's own in the table's ` +
          `order — and ${note}`,
      ),
      'the guide is what an agent reads to know what a rebuild will look like beside an export, and a row copied ' +
        'by hand is the one that is stale the day a row changes',
    );
  }
  {
    const typesPath = 'src/types/spine.ts';
    const typesText = readFileSync(join(root, typesPath), 'utf8');
    /** Each interface that declares a kind's fields, and the kind. */
    const DECLARED: ReadonlyArray<readonly [string, string]> = [
      ['SpineSkeletonJson', 'top level'],
      ['SpineBone', 'bone'],
      ['SpineSlot', 'slot'],
      ['SpineRegionAttachment', 'region attachment'],
      ['SpineMeshAttachment', 'mesh attachment'],
      ['SpineBoundingBoxAttachment', 'boundingbox attachment'],
      ['SpineClippingAttachment', 'clipping attachment'],
    ];
    const scanTypes = (text: string): string[] => {
      const faults: string[] = [];
      for (const [name, kind] of DECLARED) {
        const fields = interfaceFieldsIn(text, name);
        const row = EDITOR_KEY_ORDER[kind];
        if (fields === null) faults.push(`${typesPath} declares no interface ${name}`);
        else if (row === undefined) faults.push(`the table has no row "${kind}" for ${name}`);
        else {
          const listed = fields.filter((f) => row.includes(f));
          const want = row.filter((k) => listed.includes(k));
          if (listed.length < 2) faults.push(`${name} declares ${listed.length} field(s) its row orders, so its order says nothing`);
          else if (listed.join(',') !== want.join(',')) faults.push(`${name} declares ${listed.join(', ')} and the "${kind}" row orders them ${want.join(', ')}`);
        }
      }
      const alias = /export type SpineConstraint = \{([^}]*)\}/.exec(text);
      const aliasFields = alias === null ? [] : [...alias[1].matchAll(/(\w+)\??\s*:/g)].map((m) => m[1]);
      const constraintRows = Object.keys(EDITOR_KEY_ORDER).filter((kind) => kind.endsWith(' constraint'));
      if (alias === null) faults.push(`${typesPath} declares no SpineConstraint type`);
      for (const kind of constraintRows) {
        const row = EDITOR_KEY_ORDER[kind];
        const want = row.filter((k) => aliasFields.includes(k));
        const listed = aliasFields.filter((f) => row.includes(f));
        if (listed.join(',') !== want.join(',')) faults.push(`SpineConstraint declares ${listed.join(', ')} and the "${kind}" row orders them ${want.join(', ')}`);
      }
      return faults;
    };
    const standing = scanTypes(typesText);
    const probes = [...standing];
    let note = '';
    if (standing.length === 0) {
      // The plant is the text this file carried until #716: a bone's rotation
      // after its y, which is what the constructor wrote and the editor does not.
      const bone = /export interface SpineBone \{[\s\S]*?\n\}/.exec(typesText)?.[0] ?? '';
      const rotation = /\n {2}\/\*\*[^\n]*\*\/\n {2}rotation\?: number;|\n {2}rotation\?: number;/.exec(bone)?.[0] ?? '';
      const moved = rotation === '' ? '' : bone.replace(rotation, '').replace('\n  y?: number;', `\n  y?: number;${rotation}`);
      const raised = moved === '' || moved === bone ? [] : raisedBy(scanTypes(typesText.replace(bone, moved)), { was: standing });
      if (raised.length !== 1) probes.push(`SpineBone's rotation moved after y raised ${raised.length} fault(s) and this control requires one`);
      else note = `SpineBone's rotation moved after y: "${raised[0]}"`;
    }
    const held = probes.length === 0;
    say(
      'CUR84_THE_SPINE_INTERFACES_DECLARE_THEIR_FIELDS_IN_THE_ORDER_THE_TABLE_EMITS_THEM',
      held,
      probeDetail(
        held,
        probes,
        `${DECLARED.length} interface(s) and SpineConstraint, each declaring the fields its row orders in that ` +
          `row's order — and ${note}`,
      ),
      'this file said for two releases that its field order was rigc\'s and not the editor\'s, and that changing ' +
        'it would say nothing; #716 changed the emitted order, and a declaration left behind would teach the old ' +
        'one to the next constructor written against it',
    );
  }

  // --- CUR85-CUR86: the consumer-driven sentences the guide quotes (issue #784)
  //
  // The two texts an agent meets when a muted constraint is the question — the
  // SKIP a declared one earns and the third door a refusal offers — are read
  // off the validator's own report on a generated rig, never typed here, and
  // the guide is held to carry them: `CUR85` the §5.2 rows' SKIP, `CUR86` the
  // door in the rows and the §4.12 quote whole. Each is planted on a copy of
  // the page and has to be faulted.
  {
    const guidePath = 'docs/AUTHORING.md';
    const guideText = readFileSync(join(root, guidePath), 'utf8');
    const flat = (text: string): string => text.replace(/\s+/g, ' ');
    const bones = [
      { name: 'root' },
      { name: 'block', parent: 'root', x: 0, y: 0, length: 12 },
      { name: 'upper', parent: 'root', x: 0, y: 0, length: 20 },
      { name: 'goal', parent: 'root', x: 10, y: 30 },
      { name: 'follower', parent: 'root', x: 40, y: 0, length: 20 },
      { name: 'source', parent: 'root', x: 60, y: 0, rotation: 45, length: 20 },
    ];
    const constraintsOf = {
      ik: { name: 'reach', type: 'ik', bones: ['upper'], target: 'goal', mix: 0 },
      transform: { name: 'follow', type: 'transform', bones: ['follower'], source: 'source', properties: { rotate: { to: { rotate: {} } } }, mixRotate: 0 },
    } as const;
    const motion = {
      spec: 'rigc-motion/1',
      archetype: 'static_probe',
      cut: 'static_probe',
      easings: {},
      animations: { move: { duration: 1, loop: false, tracks: [{ bone: 'goal', property: 'translate', keys: [{ t: 0, v: [10, 30] }, { t: 1, v: [30, 10] }] }] } },
    };
    const gateOf = (kind: 'ik' | 'transform', declared: boolean): ReturnType<typeof validate> => {
      const constraint = constraintsOf[kind];
      const dirs = writeProbeRig({
        bones,
        constraints: [constraint],
        ...(declared ? { invariants: { consumerDrivenMix: [{ constraint: constraint.name, type: kind, why: 'read off the gate' }] } } : {}),
      });
      try {
        return gateProbe(dirs, motion);
      } catch {
        // A rig the compiler refuses has nothing to quote, and the row says so rather than ending the suite.
        return { failures: [], passed: [], skipped: [], profileSkipped: [], profile: 'spine', stats: {} };
      }
    };
    const assertionOf = { ik: 'A47_IK_CONSTRAINT_NOT_MUTED_THROUGHOUT', transform: 'A48_TRANSFORM_CONSTRAINT_NOT_MUTED_THROUGHOUT' } as const;
    const said = (['ik', 'transform'] as const).map((kind) => {
      const assertion = assertionOf[kind];
      const name = constraintsOf[kind].name;
      const refusal = gateOf(kind, false).failures.find((f) => f.assertion === assertion)?.detail ?? '';
      const reason = gateOf(kind, true).skipped.find((s) => s.assertion === assertion)?.reason ?? '';
      const at = refusal.indexOf(', or declare');
      return {
        kind,
        assertion,
        refusal,
        // The row speaks of a constraint "C", so the name is the one thing substituted.
        door: at < 0 ? '' : refusal.slice(at + 2).split(`"${name}"`).join('"C"'),
        skip: reason.includes(' — ') ? reason.slice(0, reason.indexOf(' — ')) : '',
      };
    });
    const rowOf = (text: string, assertion: string): string => text.split('\n').find((line) => ruleRowOf(line, assertion)) ?? '';

    // CUR85: the SKIP a declared constraint earns, in its §5.2 row.
    {
      const scan = (text: string): string[] =>
        said.flatMap(({ assertion, skip }) =>
          skip !== '' && rowOf(text, assertion).includes(skip) ? [] : [`${guidePath}'s ${assertion} row does not quote the SKIP it prints: ${JSON.stringify(skip)}`],
        );
      const standing = scan(guideText);
      const probes = [...standing, ...said.filter((s) => s.skip === '').map((s) => `${s.assertion} printed no consumer-driven SKIP to read`)];
      let note = '';
      for (const { assertion, skip } of said) {
        const row = rowOf(guideText, assertion);
        const planted = guideText.replace(row, row.replace(skip, skip.replace('is declared', 'is marked')));
        const raised = raisedBy(scan(planted), { was: standing });
        if (raised.length !== 1) probes.push(`${assertion}'s row with its SKIP reworded was faulted ${raised.length} time(s), not once`);
        else note = `${note}${note === '' ? '' : ' · '}${raised[0]}`;
      }
      const held = probes.length === 0;
      say(
        'CUR85_THE_GUIDE_ROWS_QUOTE_THE_SKIP_A_CONSUMER_DRIVEN_CONSTRAINT_EARNS',
        held,
        probeDetail(held, probes, `${said.map((s) => `${s.assertion}: "${s.skip}"`).join(' · ')} — and, planted: ${note}`),
        'the SKIP is what a build prints over a declared constraint, so the row that explains the rule has to teach ' +
          'the words the run prints — or an agent reading a SKIP cannot find which declaration produced it',
      );
    }

    // CUR86: the third door, in both rows and in the §4.12 quote.
    {
      const scan = (text: string): string[] => {
        const faults = said.flatMap(({ assertion, door }) =>
          door !== '' && rowOf(text, assertion).includes(door) ? [] : [`${guidePath}'s ${assertion} row does not offer the third door as the refusal does: ${JSON.stringify(door)}`],
        );
        const ik = said[0].refusal;
        if (ik === '' || !flat(text).includes(flat(ik))) faults.push(`${guidePath} §4.12 does not quote the ik refusal as this build prints it: ${JSON.stringify(ik)}`);
        return faults;
      };
      const standing = scan(guideText);
      const probes = [...standing, ...said.filter((s) => s.door === '').map((s) => `${s.assertion} printed no third door to read`)];
      let note = '';
      const plant = (what: string, text: string): void => {
        const raised = raisedBy(scan(text), { was: standing });
        if (raised.length === 0) probes.push(`${what} was not faulted`);
        else note = `${note}${note === '' ? '' : ' · '}${what}: ${raised.length} fault(s)`;
      };
      const ikRow = rowOf(guideText, said[0].assertion);
      plant('the ik row with its third door dropped', guideText.replace(ikRow, ikRow.replace(`, ${said[0].door}`, '')));
      plant('the §4.12 quote with its third door dropped', guideText.replace('or key its mix above 0 in an animation, or declare that the consumer drives\nits mix', 'or key its mix above 0 in an animation'));
      const held = probes.length === 0;
      say(
        'CUR86_THE_GUIDE_OFFERS_THE_THIRD_DOOR_AS_THE_REFUSAL_PRINTS_IT',
        held,
        probeDetail(held, probes, `both rows and the §4.12 quote carry the refusal's third door as printed — and, planted: ${note}`),
        'the third door is a spelling an agent has to type, so the page that teaches it has to carry it the way the ' +
          'refusal prints it; a door the guide words differently is one nobody can copy',
      );
    }
  }

  // --- CUR89–CUR90: the loose route's texel sentence the pages quote is the one A19 prints (issue #777)
  //
  // The clauses are read off a live refusal — the articulated rig, stageless,
  // its first plain overlay rewritten as RGBA at full alpha in every texel —
  // and each page's A19 row has to carry both, verbatim, as code spans.
  // CUR74–CUR75 hold the row's `*"…"*` quotes to the base-plate sentence; these
  // are a second sentence and are quoted the way #705's already is.
  {
    const fromManifest = manifestBaseAndOverlay(ARTICULATED);
    const overlayName = basename(fromManifest.overlay.image, '.png');
    const copy = privateFixtureCopy(ARTICULATED, 'rigc-loosequote-');
    writeSolidRgbaPng(join(copy.dir, fromManifest.overlay.image), fromManifest.overlay.w, fromManifest.overlay.h, null);
    const gated = gateLooseAndPacked(
      stagelessOptionsFor(copy, buildRootIn(copy.dir, 'rigc-loosequote-out-'), 'loose'),
      'rig-play',
    );
    const live =
      gated.loose.failures.find(
        (f) => f.assertion === 'A19_OVERLAY_PNGS_HAVE_ALPHA' && new RegExp(`^part image "(?:[^"]*/)?${overlayName}\\.png" `).test(f.detail),
      )?.detail ?? '';
    const clauses = [
      /is opaque in every one of its \d+x\d+ texels/.exec(live)?.[0],
      /its file can hold transparency — .*? — and no texel uses it/.exec(live)?.[0],
    ].filter((clause): clause is string => clause !== undefined);
    /** Every A19 table row on the page, joined — the guide carries two, the base-plate table's and §5.2's. */
    const rowOf = (text: string): string =>
      text
        .split('\n')
        .filter((line) => ruleRowOf(line, 'A19_OVERLAY_PNGS_HAVE_ALPHA'))
        .join('\n');
    const absent = (row: string): string[] => clauses.filter((clause) => !row.includes(`\`${clause}\``));
    const cases: Array<[string, string]> = [
      ['CUR89_THE_LOOSE_TEXEL_SENTENCE_THE_GUIDE_QUOTES_IS_THE_ONE_A19_PRINTS', 'docs/AUTHORING.md'],
      ['CUR90_THE_LOOSE_TEXEL_SENTENCE_THE_BENCHMARK_PAGE_QUOTES_IS_THE_ONE_A19_PRINTS', 'docs/BENCHMARK.md'],
    ];
    for (const [name, path] of cases) {
      const row = rowOf(readFileSync(join(root, path), 'utf8'));
      const missing = absent(row);
      const planted = absent(row.replaceAll('and no texel uses it`', 'and no texel uses them`'));
      const probes = [
        ...(live === '' ? [`the loose build did not refuse "${overlayName}", so nothing was compared`] : []),
        ...(row === '' ? [`${path} has no A19 table row`] : []),
        ...missing.map((clause) => `${path}'s A19 row does not quote a clause A19 prints: ${JSON.stringify(clause)}`),
        ...(planted.length > missing.length ? [] : ['the same row with its last clause reworded is faulted no more often, so this reader is not reading the quote']),
        ...floorProbes([[clauses.length, 2, `${clauses.length} clause(s) were read off the live refusal`]], 'a reader that found fewer is comparing part of the sentence'),
      ];
      const held = probes.length === 0;
      say(
        name,
        held,
        probeDetail(
          held,
          probes,
          `${path}'s A19 row quotes ${clauses.map((clause) => JSON.stringify(clause)).join(' and ')}, which the loose ` +
            `route prints for "${overlayName}" at full alpha; the row with a clause reworded is faulted`,
          (count) => `${count} thing(s) the page's loose-route quote did not hold:`,
        ),
        'the page is where an author learns that saving as RGBA is not the repair, and a quote the rule does not ' +
          'print teaches a sentence nobody will meet',
      );
    }
  }

  // --- CUR91–CUR92: the contour refusal the guide quotes for a `scale:` page is the one the compiler raises (#779)
  //
  // §0.2 quotes the whole refusal a `scale: 0.5` page raises for the suite's
  // contour spec, and §3.4's refusal table quotes the clause of it that says
  // which unit the figure is in. Each quote — digits and quoted names blanked,
  // cut at every `…` — is compared against what this build raises on the same
  // fixture, and a plant exchanges the word the unit clause turns on.
  {
    const guidePath = 'docs/AUTHORING.md';
    const guide = readFileSync(join(root, guidePath), 'utf8');
    const packs = halvedMeshPacks();
    const refused = typeof packs === 'string' ? null : compileHalvedMesh(packs, packs.rigs.traced, packs.parts, packs.honest);
    const raised = typeof refused === 'string' ? `rigc compile error: ${refused}` : null;
    const shape = (text: string): string =>
      text
        .replace(/^[ \t]*#+ ?/gm, ' ')
        .replace(/"[^"]*"/g, '""')
        .replace(/\d+(\.\d+)?/g, '#')
        .replace(/\s+/g, ' ')
        .trim();
    const pieces = (quote: string | null): string[] =>
      quote === null
        ? []
        : quote
            .split('…')
            .map((piece) => shape(piece))
            .filter((piece) => piece.length > 0);
    const cases: Array<[string, string, (text: string) => string | null, number, string]> = [
      [
        'CUR91_THE_SCALE_PAGE_CONTOUR_REFUSAL_THE_GUIDE_QUOTES_IN_SECTION_0_2_IS_THE_ONE_THE_COMPILER_RAISES',
        '§0.2',
        (text) => /```bash\n(# rigc compile error:[^\n]*the outline crosses itself[^\n]*\n(?:#.*\n)*?)```/.exec(text)?.[1] ?? null,
        1,
        'the section is where an author learns that a contour\'s distances are the drawing\'s pixels on a `scale:` ' +
          'page, and the quote is the sentence they will meet there — a quote naming the texels as the unit is the ' +
          'reading #779 removed, restated in prose',
      ],
      [
        'CUR92_THE_SCALE_PAGE_ROW_OF_THE_CONTOUR_REFUSAL_TABLE_IS_A_CLAUSE_OF_THE_COMPILERS_REFUSAL',
        '§3.4 (contour refusal table)',
        (text) => /^\| any of the three above, on a packed page that declares a `scale:` \| `([^`]*)`/m.exec(text)?.[1] ?? null,
        1,
        'the table is the guide\'s index of contour refusals, and this row is where an author finds which unit the ' +
          'figure on a `scale:` page is in',
      ],
    ];
    for (const [name, where, quoteOf, floor, why] of cases) {
      const quote = quoteOf(guide);
      const taught = pieces(quote);
      const shaped = raised === null ? '' : shape(raised);
      const missing = taught.filter((piece) => !shaped.includes(piece));
      const planted = pieces(quote === null ? null : quote.replace('applied as', 'measured as'));
      const plantedMissing = planted.filter((piece) => !shaped.includes(piece));
      const probes = [
        ...(typeof packs === 'string' ? [`the fixture was not built: ${packs}`] : []),
        ...(raised === null ? ['the `scale:` page built the contour, so there is no refusal to compare against'] : []),
        ...(quote === null ? [`${guidePath} ${where} carries no quote of the refusal`] : []),
        ...firstFew(
          missing.map((piece) => `${guidePath} ${where} quotes a clause rigc does not raise: ${JSON.stringify(piece.slice(0, 110))}`),
          'clause(s)',
        ),
        ...(plantedMissing.length > missing.length
          ? []
          : ['the quote with "applied as" exchanged is faulted no more often than the real one, so this reader is not reading the words']),
        ...floorProbes([[taught.length, floor, `${taught.length} piece(s) of the quote were read`]], 'a reader that found none compared nothing'),
      ];
      const held = probes.length === 0;
      say(
        name,
        held,
        probeDetail(
          held,
          probes,
          `${taught.length} piece(s) of ${where}'s quote, digits and quoted names blanked, are clauses of the refusal the ` +
            '`scale:` page raises; the quote with "applied as" exchanged is faulted',
          (count) => `${count} clause(s) the page teaches that rigc does not raise:`,
        ),
        why,
      );
    }
    if (typeof packs !== 'string') rmSync(packs.dir, { recursive: true, force: true });
  }
}
