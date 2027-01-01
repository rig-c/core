import { LEGACY_BONE_INHERIT_KEY, spineGeneration } from '../../../src/generation.ts';
import { PHYSICS_POSE_RULES, physicsBasisSays, physicsRuleFor } from '../../../src/timelines.ts';
import { ASSERTION_NAMES } from '../../../src/validate.ts';
import { editJson } from '../../support/artifact-edits.ts';
import { packWithFirstPageReplaced } from '../../support/atlas-fixture-probes.ts';
import { literalPattern } from '../../support/doc-text.ts';
import { floorProbes } from '../../support/floor-probes.ts';
import { ruleRowOf } from '../../support/guide-readers.ts';
import { harnessTemp } from '../../support/harness-temp.ts';
import { raisedBy } from '../../support/plant-faults.ts';
import { refusal } from '../../support/probe-refusal.ts';
import { writeProbeRig } from '../../support/probe-rig.ts';
import { probeDetail } from '../../support/report.ts';
import { PATH_MOVE, PATH_RIG, pathMotion } from '../../support/rig-fixture-variants.ts';
import { STATIC_MOTION } from '../../support/static-motion.ts';
import { threadedModel, validate } from '../../support/supplier-journal.ts';
import { rigSources, trackedFiles, trackedIn, typeSources } from '../../support/tracked-paths.ts';
import { type CurrencyContext } from './context.ts';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

export function checkGuideRules({ say, root }: CurrencyContext): void {
  // --- CUR95: the interval the docs state for `damping` is the row's (#794) --
  //
  // The guide quotes `damping`'s bound in more than one section, and the row it
  // quotes moved from `(0, 1)` to `[0, 1]` with #794 and to `[0, 1)` with #1422.
  // A quote left behind states a bound the tool does not hold: the closed one
  // tells an author that 1 is accepted, which #1422 measured resonating.
  {
    const docPaths = ['README.md', ...trackedIn(root, 'docs', (name) => name.endsWith('.md'))];
    const dampingDocs = docPaths.map((path) => [path, readFileSync(join(root, path), 'utf8')] as const);
    const QUOTED = /`damping`[^.|;]{0,40}?`?([[(]0, ?1[\])])/g;
    const scanDampingBound = (texts: ReadonlyArray<readonly [string, string]>, states: string): { faults: string[]; quotes: number } => {
      const want = /[[(]0, ?1[\])]/.exec(states)?.[0] ?? null;
      const faults: string[] = want === null ? [`the \`damping\` row states ${JSON.stringify(states)}, which carries no interval to quote`] : [];
      let quotes = 0;
      for (const [path, text] of texts) {
        text.split('\n').forEach((line, i) => {
          for (const m of line.matchAll(QUOTED)) {
            quotes++;
            if (m[1] !== want) faults.push(`${path}:${i + 1} states \`damping\` inside ${m[1]} and the row states ${want}`);
          }
        });
      }
      return { faults, quotes };
    };
    const row = physicsRuleFor('damping');
    const states = row?.states ?? '(no damping row)';
    const standing = scanDampingBound(dampingDocs, states);
    const probes = [...standing.faults, ...floorProbes([[standing.quotes, 1, `${standing.quotes} quote(s) of damping's interval found`]], 'so no doc was read')];
    let note = '';
    if (probes.length === 0) {
      const rowRaised = raisedBy(scanDampingBound(dampingDocs, states.includes('[') ? 'inside (0, 1)' : 'inside [0, 1]').faults, { was: standing.faults });
      // The guide's first quote put back to an interval the row does not state — the closed one #1422 left, or the
      // half-open one where the row states another.
      const stale = states.includes('[0, 1)') ? '[0, 1]' : '[0, 1)';
      const reverted = dampingDocs.map(([path, text]) =>
        [path, path === 'docs/AUTHORING.md' ? text.replace(/(`damping`[^.|;]{0,40}?`?)[[(]0, ?1[\])]/, `$1${stale}`) : text] as const,
      );
      const quoteRaised = raisedBy(scanDampingBound(reverted, states).faults, { was: standing.faults });
      if (rowRaised.length !== standing.quotes) probes.push(`the row's interval exchanged raised ${rowRaised.length} fault(s) and this control requires one per quote, ${standing.quotes}`);
      if (quoteRaised.length !== 1) probes.push(`the guide's first quote reverted raised ${quoteRaised.length} fault(s) and this control requires one`);
      if (rowRaised.length === standing.quotes && quoteRaised.length === 1) note = `the row exchanged: "${rowRaised[0]}"; a quote reverted: "${quoteRaised[0]}"`;
    }
    const held = probes.length === 0;
    say(
      'CUR95_EVERY_INTERVAL_THE_DOCS_STATE_FOR_DAMPING_IS_THE_ONE_ITS_BOUND_ROW_STATES',
      held,
      probeDetail(
        held,
        probes,
        `${standing.quotes} quote(s) of \`damping\`'s interval across README.md and docs/, each ${JSON.stringify(states)}'s — and ${note}`,
      ),
      'the bound is one row read by the compiler and by A23, and the guide is the only other place an author learns it: ' +
        'a quote that kept an interval after the row moved is a guide stating a bound the tool does not hold, either way',
    );
  }

  const sources = trackedFiles(root);
  const modulesOf = (name: 'compile' | 'validate') => sources.filter((path) =>
    path === `src/${name}.ts` || (path.startsWith(`src/${name}/`) && path.endsWith('.ts')));
  // --- CUR97: the retired sequence-size refusal is quoted nowhere (#795) ---
  //
  // The compiler no longer compares a series' stated size with its frames, so
  // the refusal's sentence and the guide's "refused, as it is for one region"
  // would each tell an author to change a correct spec. Held both ways: the
  // tree carries neither, and either one planted back into the guide is named.
  {
    const RETIRED = [
      "a packed frame's rectangle is fixed",
      'a stated size that disagrees with a packed frame is refused',
    ];
    const scanned = ['docs/AUTHORING.md', 'README.md', ...modulesOf('compile'), ...rigSources(root)];
    const texts = scanned.map((path) => [path, readFileSync(join(root, path), 'utf8').replace(/\s+/g, ' ')] as const);
    const scanRetired = (population: ReadonlyArray<readonly [string, string]>): string[] =>
      population.flatMap(([path, text]) => RETIRED.filter((sentence) => text.includes(sentence)).map((sentence) => `${path} still says "${sentence}"`));
    const standing = scanRetired(texts);
    const plantProbes = RETIRED.flatMap((sentence) => {
      const planted = scanRetired(texts.map(([path, text]) => [path, path === 'docs/AUTHORING.md' ? `${text} ${sentence}` : text] as const));
      return planted.length === standing.length + 1 ? [] : [`"${sentence}" planted into the guide raised ${planted.length - standing.length} fault(s), and one is required`];
    });
    const retiredProbes = [...standing, ...plantProbes];
    say(
      'CUR97_THE_RETIRED_SEQUENCE_SIZE_REFUSAL_IS_QUOTED_NOWHERE',
      retiredProbes.length === 0,
      probeDetail(
        retiredProbes.length === 0,
        retiredProbes,
        `${RETIRED.length} retired sentence(s) absent from ${scanned.join(', ')}, and each planted into the guide is named`,
      ),
      'a sentence the compiler no longer raises, left in the guide, is an instruction to break a correct spec — the ' +
        'series the editor exports with its setup frame\'s size — and nothing else in the run reads the guide for it',
    );
  }

  // --- CUR100: the guide's physics basis table is the rows' own (#798) -----
  //
  // §4.4 states, per bounded field, the two intervals and the basis of every
  // way out. All of it is read off `PHYSICS_POSE_RULES` here — the table's
  // fields, intervals, kinds and sentences — so no literal in this control can
  // agree with a stale guide on its own. The plants break the DATA: each arm's
  // kind flipped in a copy of the rows, and one kind in the guide reverted.
  {
    type BoundRow = (typeof PHYSICS_POSE_RULES)[number];
    type BoundArm = BoundRow['basis'][number];
    const guideText = readFileSync(join(root, 'docs/AUTHORING.md'), 'utf8');
    const HEADER = '| field | at rest | on a key | basis |';
    const cellOf = (arm: BoundArm): string => `${arm.kind}: ${arm.kind === 'arithmetic' ? physicsBasisSays(arm) : arm.does}`;
    const scanBasisTable = (text: string, rows: readonly BoundRow[]): { faults: string[]; rows: number } => {
      const lines = text.split('\n');
      const start = lines.findIndex((line) => line.trim() === HEADER);
      if (start < 0) return { faults: [`docs/AUTHORING.md has no table headed "${HEADER}"`], rows: 0 };
      const body: Array<{ at: number; cells: string[] }> = [];
      for (let i = start + 2; i < lines.length && lines[i].trim().startsWith('|'); i++) {
        body.push({ at: i + 1, cells: lines[i].trim().slice(1, -1).split(' | ').map((cell) => cell.trim()) });
      }
      const faults: string[] = [];
      for (const rule of rows) {
        const mine = body.filter((row) => row.cells[0] === `\`${rule.timeline}\``);
        if (mine.length !== 1) {
          faults.push(`the table has ${mine.length} line(s) for \`${rule.timeline}\`, and one is required`);
          continue;
        }
        const [, rest, key, basis] = mine[0].cells;
        const where = `docs/AUTHORING.md:${mine[0].at}`;
        if (rest !== `\`${rule.states}\``) faults.push(`${where} states ${rule.timeline} at rest as ${rest} and the row states \`${rule.states}\``);
        if (key !== `\`${rule.statesKeyed}\``) faults.push(`${where} states ${rule.timeline} on a key as ${key} and the row states \`${rule.statesKeyed}\``);
        for (const arm of rule.basis) {
          if (!(basis ?? '').includes(cellOf(arm))) faults.push(`${where} does not state ${rule.timeline}'s ${arm.kind} way out at ${arm.witness.value} as the row does`);
        }
        const labels = (basis ?? '').match(/\b(arithmetic|behavioural): /g)?.length ?? 0;
        if (labels !== rule.basis.length) faults.push(`${where} states ${labels} basis(es) for ${rule.timeline} and the row has ${rule.basis.length}`);
      }
      for (const row of body) {
        if (!rows.some((rule) => row.cells[0] === `\`${rule.timeline}\``)) faults.push(`docs/AUTHORING.md:${row.at} states a bound for ${row.cells[0]}, which no row bounds`);
      }
      return { faults, rows: body.length };
    };
    const standing = scanBasisTable(guideText, PHYSICS_POSE_RULES);
    const armCount = PHYSICS_POSE_RULES.reduce((sum, rule) => sum + rule.basis.length, 0);
    const probes = [...standing.faults, ...floorProbes([[standing.rows, PHYSICS_POSE_RULES.length, `${standing.rows} table line(s) read`]], 'one per bounded field')];
    let note = '';
    if (probes.length === 0) {
      const flips = PHYSICS_POSE_RULES.flatMap((rule, r) =>
        rule.basis.map((arm) => {
          const other: BoundArm =
            arm.kind === 'arithmetic'
              ? { kind: 'behavioural', when: arm.when, witness: arm.witness, does: arm.expression }
              : { kind: 'arithmetic', when: arm.when, witness: arm.witness, expression: arm.does, lines: '' };
          const rows = PHYSICS_POSE_RULES.map((one, i) => (i === r ? { ...one, basis: one.basis.map((a) => (a === arm ? other : a)) } : one));
          return raisedBy(scanBasisTable(guideText, rows).faults, { was: standing.faults }).length;
        }),
      );
      const reverted = guideText.replace(/(\| `[a-z]+` \| `[^`]+` \| `[^`]+` \| )behavioural: /, '$1arithmetic: ');
      const quoteRaised = raisedBy(scanBasisTable(reverted, PHYSICS_POSE_RULES).faults, { was: standing.faults });
      if (!flips.every((n) => n === 1) || flips.length !== armCount) probes.push(`flipping each of the ${armCount} arm(s)' kind raised ${flips.join(', ')} fault(s), and one each is required`);
      if (quoteRaised.length !== 1) probes.push(`the guide's first behavioural basis reverted to arithmetic raised ${quoteRaised.length} fault(s) and this control requires one`);
      if (probes.length === 0) note = `each of the ${armCount} arm(s) flipped in the rows raises one fault; a kind reverted in the guide: "${quoteRaised[0]}"`;
    }
    const held = probes.length === 0;
    say(
      'CUR100_EVERY_BOUND_AND_BASIS_THE_GUIDE_STATES_FOR_THE_FOUR_PHYSICS_FIELDS_IS_ITS_ROWS',
      held,
      probeDetail(
        held,
        probes,
        `${standing.rows} line(s) of §4.4's basis table, ${armCount} way(s) out, each field's intervals and every basis sentence the rows' own — and ${note}`,
      ),
      'the basis table is where an author learns whether a refusal is the runtime or rigc, and it is the rows\' text ' +
        'verbatim: a kind changed in the rows and not in the guide is a guide telling the author the runtime cannot ' +
        'take a value it plays, which is the sentence #798 removed from `src/types.ts`',
    );
  }

  // --- CUR101: the retired physics-bound sentences are said nowhere (#798) --
  //
  // Each of these told an author that a value the runtime runs finitely is one
  // it cannot use, or that a mirrored constraint is muted. Held both ways: the
  // tree carries none, and each planted back into the guide is named.
  {
    const RETIRED = [
      "they are the runtime's, not a policy",
      'a keyed physics value the runtime cannot use',
      'an infinite inverse mass — the constraint stops moving',
      'keys its mix above 0; it is muted —',
    ];
    const scanned = ['README.md', ...typeSources(root), 'src/timelines.ts', ...modulesOf('validate'), ...trackedIn(root, 'docs', (name) => name.endsWith('.md'))];
    const texts = scanned.map((path) => [path, readFileSync(join(root, path), 'utf8').replace(/\s+\*?\s*/g, ' ')] as const);
    const scanRetired = (population: ReadonlyArray<readonly [string, string]>): string[] =>
      population.flatMap(([path, text]) => RETIRED.filter((sentence) => text.includes(sentence)).map((sentence) => `${path} still says "${sentence}"`));
    const standing = scanRetired(texts);
    const plantProbes = RETIRED.flatMap((sentence) => {
      const planted = scanRetired(texts.map(([path, text]) => [path, path === 'docs/AUTHORING.md' ? `${text} ${sentence}` : text] as const));
      return planted.length === standing.length + 1 ? [] : [`"${sentence}" planted into the guide raised ${planted.length - standing.length} fault(s), and one is required`];
    });
    const retiredProbes = [...standing, ...plantProbes];
    say(
      'CUR101_THE_RETIRED_PHYSICS_BOUND_SENTENCES_ARE_SAID_NOWHERE',
      retiredProbes.length === 0,
      probeDetail(
        retiredProbes.length === 0,
        retiredProbes,
        `${RETIRED.length} retired sentence(s) absent from ${scanned.length} file(s), and each planted into the guide is named`,
      ),
      'three of them called a value the runtime plays one it cannot use, and the fourth told a constraint moving its ' +
        'bone against the jiggle that it is muted; each is the reason an author would take a correct refusal for a ' +
        'wrong one, or a wrong one for correct',
    );
  }

  // --- CUR102: the retired `lengths` sentences are quoted nowhere (#804) ------
  //
  // A path's `lengths` was refused when authored, dropped by `ingest` as a loss
  // and re-measured, and a comment claimed the re-measure matched the editor to
  // the digit. All three are gone from the code; a sentence left in the guide
  // would tell an author to delete an export's own array. Held both ways, as
  // `CUR97` is: the tree carries none, and each planted into the guide is named.
  {
    const RETIRED = [
      '"lengths" is not authored',
      'rigc RE-MEASURES it',
      'which rigc re-measures',
      'reproduces every digit the editor printed',
    ];
    const scanned = ['docs/AUTHORING.md', 'docs/INGEST.md', 'docs/SPEC_COVERAGE.md', 'README.md', ...modulesOf('compile'), ...rigSources(root), 'src/ingest.ts', ...typeSources(root)];
    const texts = scanned.map((path) => [path, readFileSync(join(root, path), 'utf8').replace(/\s*\*\s+/g, ' ').replace(/\s+/g, ' ')] as const);
    const scanRetired = (population: ReadonlyArray<readonly [string, string]>): string[] =>
      population.flatMap(([path, text]) => RETIRED.filter((sentence) => text.includes(sentence)).map((sentence) => `${path} still says "${sentence}"`));
    const standing = scanRetired(texts);
    const plantProbes = RETIRED.flatMap((sentence) => {
      const planted = scanRetired(texts.map(([path, text]) => [path, path === 'docs/AUTHORING.md' ? `${text} ${sentence}` : text] as const));
      return planted.length === standing.length + 1 ? [] : [`"${sentence}" planted into the guide raised ${planted.length - standing.length} fault(s), and one is required`];
    });
    const retiredProbes = [...standing, ...plantProbes];
    say(
      'CUR102_THE_RETIRED_PATH_LENGTHS_SENTENCES_ARE_QUOTED_NOWHERE',
      retiredProbes.length === 0,
      probeDetail(
        retiredProbes.length === 0,
        retiredProbes,
        `${RETIRED.length} retired sentence(s) absent from ${scanned.join(', ')}, and each planted into the guide is named`,
      ),
      'each is an instruction the tool no longer follows — delete a stated array, expect it dropped, trust a ' +
        're-measure to match the editor — and the guide is the only interface an author has to the difference',
    );
  }

  // --- CUR103: the count refusal the guide quotes is the one the compiler raises (#804)
  //
  // The guide quotes the wrong-count refusal twice — in the path table's
  // `lengths` row and in the refusal index — with its counts written as `N` and
  // `M`. Each quote, counts and digits blanked and cut at every `…`, is compared
  // with what this build raises for two entries on a nine-vertex open path, and
  // a plant exchanges the verb the sentence turns on.
  {
    const guide = readFileSync(join(root, 'docs/AUTHORING.md'), 'utf8');
    const track = PATH_RIG.skins.default.attachments.track.track;
    const raised = refusal(
      writeProbeRig({
        ...PATH_RIG,
        skins: {
          ...PATH_RIG.skins,
          default: { attachments: { ...PATH_RIG.skins.default.attachments, track: { track: { ...track, lengths: [90, 180] } } } },
        },
      }),
      pathMotion(PATH_MOVE),
    );
    const shape = (text: string): string => text.replace(/\b[NM]\b/g, '#').replace(/\d+/g, '#').replace(/\s+/g, ' ').trim();
    const pieces = (quote: string): string[] => quote.split('…').map(shape).filter((piece) => piece.length > 0);
    const quotes = [...guide.matchAll(/`("lengths" has N entry\(ies\) where the parser sizes M[^`]*)`/g)].map((m) => m[1]);
    const shaped = raised === null ? '' : shape(raised);
    const missingOf = (quote: string): string[] => pieces(quote).filter((piece) => !shaped.includes(piece));
    const probes = [
      ...(raised === null ? ['two entries on a nine-vertex open path compiled'] : []),
      ...quotes.flatMap((quote) => missingOf(quote).map((piece) => `the guide quotes "${piece}" and the compiler raises "${raised}"`)),
      ...floorProbes([[quotes.length, 2, `${quotes.length} quote(s) of the count refusal in the guide`]], 'so the guide was not read'),
      ...quotes.flatMap((quote) =>
        missingOf(quote.replace('the parser sizes', 'the parser allocates')).length === 1
          ? []
          : [`the verb exchanged in "${quote}" raised ${missingOf(quote.replace('the parser sizes', 'the parser allocates')).length} missing piece(s), and one is required`],
      ),
    ];
    const held = probes.length === 0;
    say(
      'CUR103_THE_COUNT_REFUSAL_THE_GUIDE_QUOTES_FOR_A_STATED_LENGTHS_IS_THE_ONE_THE_COMPILER_RAISES',
      held,
      probeDetail(held, probes, `${quotes.length} quote(s), each a clause of: ${raised}`),
      'the message is the UI: the guide\'s quote is what an author searches for when the build stops, and the ' +
        'row beside it is the remedy. A quote the compiler does not raise is a remedy nobody reaches',
    );
  }

  // --- CUR104: the guide's A07 row quotes the three blank-line sentences A07 prints (#803, #810) ---
  //
  // The sentences are read off the validator, not typed here: a pack gated once
  // with a leading blank line, once with a trailing one, and once with a doubled
  // one between two page blocks, and each detail's `line N: ` stripped. The row
  // is the one an agent holding any of those refusals is sent to, so it must
  // tell the three apart in the words the gate uses. Held both ways: each
  // sentence cut from the row is named.
  {
    const A07 = 'A07_ATLAS_TEXT_SHAPE';
    const pack = packWithFirstPageReplaced((png) => png);
    const saidOf = (atlasText: string): string[] =>
      validate({
        skeletonText: pack.result.skeletonText,
        atlasText,
        atlasDir: pack.dir,
        declaredDurations: pack.result.declaredDurations,
        modelText: threadedModel(pack.result, pack.atlasText),
        rig: pack.result.rig,
        profile: 'spine',
      })
        .failures.filter((f) => f.assertion === A07)
        .map((f) => f.detail.replace(/^line \d+: /, ''));
    const lines = pack.atlasText.replace(/\n$/, '').split('\n');
    const sentences = [
      ...saidOf(`\n${pack.atlasText}`),
      ...saidOf(`${pack.atlasText}\n`),
      // the pack's one page block twice, with two blank lines between them
      ...saidOf([...lines, '', '', ...lines].join('\n') + '\n').filter((said) => said === 'consecutive blank lines'),
    ];
    const guide = readFileSync(join(root, 'docs/AUTHORING.md'), 'utf8');
    const rowOf = (text: string): string => text.split('\n').find((line) => ruleRowOf(line, A07)) ?? '';
    const missingFrom = (row: string): string[] => sentences.filter((said) => !row.includes(said)).map((said) => `the A07 row does not quote "${said}"`);
    const standing = missingFrom(rowOf(guide));
    const plantProbes = sentences.flatMap((said) => {
      const planted = missingFrom(rowOf(guide).split(said).join(''));
      return planted.length === standing.length + 1 ? [] : [`"${said}" cut from the row raised ${planted.length - standing.length} fault(s), and one is required`];
    });
    const probes = [
      ...(sentences.length === 3 ? [] : [`the validator printed ${sentences.length} blank-line sentence(s) over the three forgeries, and three are expected: [${sentences.join('; ')}]`]),
      ...(rowOf(guide) === '' ? ['docs/AUTHORING.md has no A07 row'] : []),
      ...standing,
      ...plantProbes,
    ];
    rmSync(pack.dir, { recursive: true, force: true });
    say(
      'CUR104_THE_GUIDES_A07_ROW_QUOTES_EVERY_BLANK_LINE_SENTENCE_THE_GATE_PRINTS',
      probes.length === 0,
      probeDetail(probes.length === 0, probes, `the A07 row quotes ${sentences.map((said) => `"${said}"`).join(' and ')}, and each cut from it is named`),
      'the three sentences name three different repairs — delete a leading blank, a trailing one, or one of a doubled ' +
        'pair mid-file — and the row ' +
        'is where an agent holding one of them looks up which it has',
    );
  }

  // --- CUR105: every name and verdict GENERATIONS.md quotes is the tree's (#706) ---
  //
  // The page quotes four kinds of thing from the code, and each is read off the
  // page and compared with the code rather than typed here: its export table
  // against what `src/generation.ts` exports (one set, compared whole), its
  // version table against what `spineGeneration` answers for each string, every
  // `GENERATION_*` code against the codes `src/ingest.ts` raises, and every
  // assertion name against the registry. Held both ways: one misspelling planted
  // into a copy of the page per kind, and each raises exactly one fault.
  {
    const page = readFileSync(join(root, 'docs/GENERATIONS.md'), 'utf8');
    const moduleSource = readFileSync(join(root, 'src/generation.ts'), 'utf8');
    const ingestSource = readFileSync(join(root, 'src/ingest.ts'), 'utf8');
    const exported = [...moduleSource.matchAll(/^export (?:type|const|function) (\w+)/gm)].map((m) => m[1]).sort();
    const raisedCodes = new Set([...ingestSource.matchAll(/'(GENERATION_[A-Z_]+)'/g)].map((m) => m[1]));
    const tableAfter = (text: string, header: string): string[] => {
      const lines = text.split('\n');
      const at = lines.indexOf(header);
      if (at < 0) return [];
      const rows: string[] = [];
      for (let k = at + 2; k < lines.length && lines[k].startsWith('|'); k++) rows.push(lines[k]);
      return rows;
    };
    const EXPORT_HEADER = '| export | what it is |';
    const VERSION_HEADER = '| `skeleton.spine` | generation |';
    const faultsOf = (text: string): string[] => {
      const listed = tableAfter(text, EXPORT_HEADER).flatMap((row) => /^\| `(\w+)` \|/.exec(row)?.[1] ?? []).sort();
      const vectors = tableAfter(text, VERSION_HEADER).flatMap((row) => {
        const m = /^\| `([^`]+)` \| `([^`]+)` \|$/.exec(row);
        return m === null ? [] : [[m[1], m[2]] as const];
      });
      const codes = [...new Set([...text.matchAll(/\bGENERATION_[A-Z_]+\b/g)].map((m) => m[0]))];
      const assertions = [...new Set([...text.matchAll(/\bA\d\d_[A-Z0-9_]+\b/g)].map((m) => m[0]))];
      return [
        ...(listed.join(',') === exported.join(',') ? [] : [`the export table lists [${listed.join(', ')}] and src/generation.ts exports [${exported.join(', ')}]`]),
        ...vectors.flatMap(([version, stated]) => {
          const read = String(spineGeneration(version));
          return read === stated ? [] : [`the page reads ${JSON.stringify(version)} as ${stated} and spineGeneration reads it as ${read}`];
        }),
        ...codes.filter((code) => !raisedCodes.has(code)).map((code) => `the page quotes ${code} and src/ingest.ts raises no such code`),
        ...assertions.filter((name) => !ASSERTION_NAMES.includes(name)).map((name) => `the page quotes ${name} and the registry has no such assertion`),
        ...floorProbes(
          [
            [listed.length, 1, `${listed.length} export row(s) read`],
            [vectors.length, 9, `${vectors.length} version row(s) read`],
            [codes.length, 2, `${codes.length} GENERATION_* code(s) quoted`],
            [assertions.length, 1, `${assertions.length} assertion name(s) quoted`],
          ],
          'so the page was not read the way this control reads it',
        ),
      ];
    };
    const standing = faultsOf(page);
    const firstOf = (pattern: RegExp): string => pattern.exec(page)?.[0] ?? '';
    const PLANTS: ReadonlyArray<readonly [string, string, string]> = [
      ['an export name misspelled in the export table', firstOf(/^\| `\w+` \| /m), firstOf(/^\| `\w+` \| /m).replace(/` \| $/, 'S` | ')],
      ['a version read as another generation', firstOf(/^\| `[^`]+` \| `4\.3` \|$/m), firstOf(/^\| `[^`]+` \| `4\.3` \|$/m).replace('`4.3`', '`4.2`')],
      ['a GENERATION_* code misspelled', firstOf(/\bGENERATION_[A-Z_]+\b/), `${firstOf(/\bGENERATION_[A-Z_]+\b/)}S`],
      ['an assertion name misspelled', firstOf(/\bA\d\d_[A-Z0-9_]+\b/), `${firstOf(/\bA\d\d_[A-Z0-9_]+\b/)}S`],
    ];
    const plantProbes = PLANTS.flatMap(([what, from, to]) => {
      if (from === '') return [`${what}: nothing on the page to plant into`];
      const raised = faultsOf(page.replace(from, to)).length - standing.length;
      return raised === 1 ? [] : [`${what} raised ${raised} fault(s), and one is required`];
    });
    const probes = [...standing, ...plantProbes];
    say(
      'CUR105_EVERY_NAME_AND_VERDICT_THE_GENERATIONS_PAGE_QUOTES_IS_THE_TREES',
      probes.length === 0,
      probeDetail(
        probes.length === 0,
        probes,
        `docs/GENERATIONS.md quotes ${exported.length} export(s), ${tableAfter(page, VERSION_HEADER).length} version verdict(s), ` +
          `${[...raisedCodes].length} ingest code(s) and its assertion names as the tree has them, and each of ${PLANTS.length} plants is named`,
      ),
      'the page is the policy an agent reads before it hands rigc a file from another generation; a name it quotes ' +
        'that the code does not carry is a search that finds nothing, and a verdict it states that the reader does ' +
        'not give is a generation handed to the wrong runtime',
    );
  }

  // --- CUR106: the guide's A02 row quotes the sentence A02 prints (#814) ---
  //
  // The sentence is read off the validator, not typed here: the pack's own
  // emit with its last bone given the legacy key, gated, and the bone's name in
  // the detail put back to the row's `…`. The row is the one an agent holding
  // the refusal is sent to, and the sentence is where the generations that
  // spelled the key are stated, so the row must say what the gate says. Held
  // both ways: the sentence cut from the row is named.
  {
    const A02 = 'A02_NO_BONE_TRANSFORM_KEY';
    const pack = packWithFirstPageReplaced((png) => png);
    const skeletonText = editJson(pack.result.skeletonText, (j) => {
      const bones = j.bones as Array<Record<string, unknown>>;
      bones[bones.length - 1][LEGACY_BONE_INHERIT_KEY] = 'noScale';
    });
    const sentences = validate({
      skeletonText,
      atlasText: pack.atlasText,
      atlasDir: pack.dir,
      declaredDurations: pack.result.declaredDurations,
      modelText: threadedModel(pack.result, pack.atlasText),
      rig: pack.result.rig,
      profile: 'spine',
    })
      .failures.filter((f) => f.assertion === A02)
      .map((f) => f.detail.replace(/^bone "[^"]*"/, 'bone "…"'));
    const guide = readFileSync(join(root, 'docs/AUTHORING.md'), 'utf8');
    const rowOf = (text: string): string => text.split('\n').find((line) => ruleRowOf(line, A02)) ?? '';
    const missingFrom = (row: string): string[] => sentences.filter((said) => !row.includes(said)).map((said) => `the A02 row does not quote "${said}"`);
    const standing = missingFrom(rowOf(guide));
    const plantProbes = sentences.flatMap((said) => {
      const planted = missingFrom(rowOf(guide).split(said).join(''));
      return planted.length === standing.length + 1 ? [] : [`"${said}" cut from the row raised ${planted.length - standing.length} fault(s), and one is required`];
    });
    const probes = [
      ...(sentences.length === 1 ? [] : [`the validator printed ${sentences.length} A02 sentence(s) over one forged bone, and one is expected: [${sentences.join('; ')}]`]),
      ...(rowOf(guide) === '' ? ['docs/AUTHORING.md has no A02 row'] : []),
      ...standing,
      ...plantProbes,
    ];
    rmSync(pack.dir, { recursive: true, force: true });
    say(
      'CUR106_THE_GUIDES_A02_ROW_QUOTES_THE_SENTENCE_THE_GATE_PRINTS',
      probes.length === 0,
      probeDetail(probes.length === 0, probes, `the A02 row quotes ${sentences.map((said) => `"${said}"`).join(' and ')}, and the sentence cut from it is named`),
      'the sentence is where the generations that spelled the key are stated; a row that says something else sends ' +
        'the agent holding the refusal to a different claim about which file it has',
    );
  }

  // --- CUR107: the guide's quotes of the deferred-point refusal are the one the compiler raises (#823)
  //
  // The guide quotes the `point` refusal in the refusal index and in §6's table,
  // each cut at `…`. The sentence is read off the compiler — a probe rig whose
  // one marker attachment is a point — and every piece of every quote has to be
  // a clause of it. Held both ways: each quote with one word exchanged is named.
  {
    const guide = readFileSync(join(root, 'docs/AUTHORING.md'), 'utf8');
    const probe = writeProbeRig({
      skins: { default: { block: { block: { image: 'block.png' } }, marker: { marker: { type: 'point' } } } },
    });
    const raised = refusal(probe, STATIC_MOTION);
    rmSync(probe.dir, { recursive: true, force: true });
    const shape = (text: string): string => text.replace(/\s+/g, ' ').trim();
    const shaped = raised === null ? '' : shape(raised);
    const pieces = (quote: string): string[] => quote.split('…').map(shape).filter((piece) => piece.length > 0);
    const missingOf = (quote: string): string[] => pieces(quote).filter((piece) => !shaped.includes(piece));
    const quotes = [...guide.matchAll(/`(this attachment is a "point"[^`]*)`/g)].map((m) => m[1]);
    const exchanged = (quote: string): string => quote.replace('this attachment', 'that attachment');
    const probes = [
      ...(raised === null ? ['a rig spec with a point attachment compiled'] : []),
      ...quotes.flatMap((quote) => missingOf(quote).map((piece) => `the guide quotes "${piece}" and the compiler raises "${raised}"`)),
      ...floorProbes([[quotes.length, 1, `${quotes.length} quote(s) of the point refusal in the guide`]], 'so the guide was not read'),
      ...quotes.flatMap((quote) =>
        missingOf(exchanged(quote)).length === missingOf(quote).length + 1
          ? []
          : [`one word exchanged in "${quote}" raised ${missingOf(exchanged(quote)).length - missingOf(quote).length} missing piece(s), and one is required`],
      ),
    ];
    const held = probes.length === 0;
    say(
      'CUR107_THE_GUIDES_QUOTES_OF_THE_DEFERRED_POINT_REFUSAL_ARE_THE_ONE_THE_COMPILER_RAISES',
      held,
      probeDetail(held, probes, `${quotes.length} quote(s), each a clause of: ${raised}`),
      'the quote is what an author holding the refusal searches the guide for, and the row beside it is where the ' +
        'deferral is explained; a quote the compiler does not raise is an explanation nobody reaches',
    );
  }

  // --- CUR110: every part pointer into the format reference or the survey resolves (#823)
  //
  // The format reference and the dated survey were one page, and a pointer
  // written against the one page names a part by number. After the split a
  // pointer at the reference's name for a part the survey holds is a reader sent
  // to a heading that is not there — the refusal for a deferred point attachment
  // did exactly that. Every `.ts` and `.md` git tracks at the root and directly
  // under `src/`, `docs/`, `bench/` and `tools/` is read, each pointer is resolved
  // against the headings of the page it names (`## Part N`, `### N.M`), and a
  // miss is one fault per part, naming every file that cites it. Held both ways:
  // a cited heading deleted from a copy of the reference, and a pointer at the
  // reference's name for a part only the survey has, each raise exactly one —
  // and that pointer raises one from a staged file and none from an untracked
  // one beside it (#827).
  {
    const PAGES = { SPEC_COVERAGE: 'docs/SPEC_COVERAGE.md', 'SURVEY_2026-08-22': 'docs/SURVEY_2026-08-22.md' } as const;
    type PageName = keyof typeof PAGES;
    const headingsOf = (text: string): Set<string> =>
      new Set(
        text.split('\n').flatMap((line) => {
          const part = /^## Part (\d+)\b/.exec(line);
          if (part) return [part[1]];
          const sub = /^### (\d+)\.(\d+) /.exec(line);
          return sub ? [`${sub[1]}.${sub[2]}`] : [];
        }),
      );
    // The population is what git tracks, not what sits in the directory (#827):
    // a squad's untracked `PR_BODY.md` describing the part it moved is not a
    // pointer a reader of the tree can follow.
    const populationOf = (at: string): string[] => [
      ...['.', 'src', 'docs', 'bench', 'tools'].flatMap((dir) => trackedIn(at, dir, (name) => /\.(ts|md)$/.test(name))),
      ...trackedFiles(at).filter((path) => path.startsWith('selftest/') && path.endsWith('.ts')).sort(),
    ];
    const population = populationOf(root);
    const normal = (text: string): string =>
      text
        .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
        .replace(/`/g, '')
        .replace(/\s*\*\s+/g, ' ')
        .replace(/\s+/g, ' ');
    const POINTER = /\b(SPEC_COVERAGE|SURVEY_2026-08-22)(?:\.md)? (?:[Pp]arts?|§) ?(\d+)(?:[-.](\d+))?((?: and \d+[-.]\d+)*)/g;
    const citedIn = (texts: ReadonlyArray<readonly [string, string]>): Map<string, Set<string>> => {
      const cited = new Map<string, Set<string>>();
      for (const [path, text] of texts) {
        for (const m of normal(text).matchAll(POINTER)) {
          const keys = [m[3] === undefined ? m[2] : `${m[2]}.${m[3]}`, ...[...m[4].matchAll(/(\d+)[-.](\d+)/g)].map((k) => `${k[1]}.${k[2]}`)];
          for (const key of keys) {
            const id = `${m[1]} ${key}`;
            if (!cited.has(id)) cited.set(id, new Set());
            cited.get(id)?.add(path);
          }
        }
      }
      return cited;
    };
    const faultsOf = (texts: ReadonlyArray<readonly [string, string]>, pages: Record<PageName, string>): string[] => {
      const headings = { SPEC_COVERAGE: headingsOf(pages.SPEC_COVERAGE), 'SURVEY_2026-08-22': headingsOf(pages['SURVEY_2026-08-22']) };
      return [...citedIn(texts)].flatMap(([id, paths]) => {
        const [page, key] = id.split(' ') as [PageName, string];
        return headings[page].has(key)
          ? []
          : [`${page} part ${key.replace('.', '-')} is cited in ${[...paths].sort().join(', ')}, and ${PAGES[page]} has no heading for it`];
      });
    };
    const texts = population.map((path) => [path, readFileSync(join(root, path), 'utf8')] as const);
    const pages = {
      SPEC_COVERAGE: readFileSync(join(root, PAGES.SPEC_COVERAGE), 'utf8'),
      'SURVEY_2026-08-22': existsSync(join(root, PAGES['SURVEY_2026-08-22'])) ? readFileSync(join(root, PAGES['SURVEY_2026-08-22']), 'utf8') : '',
    };
    const cited = citedIn(texts);
    const standing = faultsOf(texts, pages);
    const citedOn = (page: PageName): string[] => [...cited.keys()].filter((id) => id.startsWith(`${page} `)).map((id) => id.split(' ')[1]);
    // Plant one: the first heading the reference is cited for, deleted from a copy of it.
    const firstCited = citedOn('SPEC_COVERAGE').find((key) => headingsOf(pages.SPEC_COVERAGE).has(key));
    const headingLine = (key: string): RegExp => (key.includes('.') ? new RegExp(`^### ${literalPattern(key)} .*$`, 'm') : new RegExp(`^## Part ${key}\\b.*$`, 'm'));
    const cutRaised =
      firstCited === undefined ? null : faultsOf(texts, { ...pages, SPEC_COVERAGE: pages.SPEC_COVERAGE.replace(headingLine(firstCited), '') }).length - standing.length;
    // Plant two: the reference's name on a part only the survey has, appended to the first scanned file.
    const movedOnly = [...headingsOf(pages['SURVEY_2026-08-22'])].find((key) => key.includes('.') && !headingsOf(pages.SPEC_COVERAGE).has(key));
    const misnamedRaised =
      movedOnly === undefined
        ? null
        : faultsOf(
            texts.map(([path, text], k) => [path, k === 0 ? `${text}\nSPEC_COVERAGE part ${movedOnly.replace('.', '-')}\n` : text] as const),
            pages,
          ).length - standing.length;
    // Plants three and four: that pointer written into two files of a throwaway
    // repository, one of them staged and the other not. The staged one raises
    // exactly one fault and the untracked one none — and the untracked file is
    // on disk, where a directory walk would have read it, so the plant that
    // must stay silent is not silent for want of a file.
    const repo = mkdtempSync(join(harnessTemp(), 'rigc-part-pointer-population-'));
    let trackedRaised: number | null = null;
    let untrackedRaised: number | null = null;
    let movedRaised: number | null = null;
    if (movedOnly !== undefined) {
      const pointer = `SPEC_COVERAGE part ${movedOnly.replace('.', '-')}\n`;
      const isolated = ['-c', `core.excludesFile=${join(repo, 'no-such-global-excludes')}`];
      writeFileSync(join(repo, 'tracked.md'), pointer);
      writeFileSync(join(repo, 'untracked.md'), pointer);
      const moved = 'selftest/suites/pointer-probe.ts';
      mkdirSync(dirname(join(repo, moved)), { recursive: true });
      const runner = 'selftest.ts';
      const runnerText = `import './${moved}';\n`;
      writeFileSync(join(repo, runner), runnerText);
      writeFileSync(join(repo, moved), 'export {};\n');
      const staged =
        spawnSync('git', [...isolated, 'init', '-q'], { cwd: repo }).status === 0 &&
        spawnSync('git', [...isolated, 'add', '-f', '--', 'tracked.md', runner, moved], { cwd: repo }).status === 0;
      if (staged && readdirSync(repo).includes('untracked.md')) {
        const readPopulation = () => populationOf(repo).map((path) => [path, readFileSync(join(repo, path), 'utf8')] as const);
        const planted = readPopulation();
        // A fault lists every citing file, so a file is named by membership of that list, not by a substring of it.
        const citers = (fault: string): string[] => (/ is cited in (.*), and \S+ has no heading for it$/.exec(fault)?.[1] ?? '').split(', ');
        const naming = (path: string, texts: ReadonlyArray<readonly [string, string]>): number =>
          faultsOf(texts, pages).filter((fault) => citers(fault).includes(path)).length;
        trackedRaised = naming('tracked.md', planted);
        untrackedRaised = naming('untracked.md', planted);
        writeFileSync(join(repo, moved), `// ${pointer}`);
        if (readFileSync(join(repo, runner), 'utf8') === runnerText && naming(moved, planted) === 0) {
          movedRaised = naming(moved, readPopulation());
        }
      }
    }
    rmSync(repo, { recursive: true, force: true });
    const plants: ReadonlyArray<readonly [string, number | null, number]> = [
      [`deleting the heading of cited part ${String(firstCited)} from a copy of ${PAGES.SPEC_COVERAGE}`, cutRaised, 1],
      [`a pointer at ${PAGES.SPEC_COVERAGE} for the survey's part ${String(movedOnly)}`, misnamedRaised, 1],
      ['that pointer in a file git tracks', trackedRaised, 1],
      ['that pointer in a tracked moved suite, with the runner fixed', movedRaised, 1],
      ['that pointer in a file git does not track, on disk beside it', untrackedRaised, 0],
    ];
    const probes = [
      ...standing,
      ...floorProbes(
        [
          [population.length, 1, `${population.length} file(s) read`],
          [citedOn('SPEC_COVERAGE').length, 1, `${citedOn('SPEC_COVERAGE').length} part(s) of ${PAGES.SPEC_COVERAGE} cited`],
          [citedOn('SURVEY_2026-08-22').length, 1, `${citedOn('SURVEY_2026-08-22').length} part(s) of ${PAGES['SURVEY_2026-08-22']} cited`],
          [headingsOf(pages['SURVEY_2026-08-22']).size, 1, `${headingsOf(pages['SURVEY_2026-08-22']).size} heading(s) read off ${PAGES['SURVEY_2026-08-22']}`],
        ],
        'so the pointers were not read the way this control reads them',
      ),
      ...plants.flatMap(([what, raised, required]) =>
        raised === required ? [] : [`${what} raised ${String(raised)} fault(s), and ${required === 1 ? 'one is' : 'none is'} required`],
      ),
    ];
    const held = probes.length === 0;
    say(
      'CUR110_EVERY_PART_POINTER_INTO_THE_FORMAT_REFERENCE_OR_THE_SURVEY_NAMES_A_HEADING_IT_HAS',
      held,
      probeDetail(
        held,
        probes,
        `${cited.size} cited part(s) across ${population.length} file(s) resolve — ` +
          `${citedOn('SPEC_COVERAGE').sort().join(', ')} on ${PAGES.SPEC_COVERAGE}, ` +
          `${citedOn('SURVEY_2026-08-22').sort().join(', ')} on ${PAGES['SURVEY_2026-08-22']} — and each of ${plants.length} plants is named`,
      ),
      'a refusal and a comment send their reader to a part by number; a number the page it names does not have is ' +
        'a pointer that resolves to nothing, and the reader cannot tell a moved part from a mistyped one',
    );
  }
}
