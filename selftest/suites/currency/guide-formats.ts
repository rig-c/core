import { compile } from '../../../src/compile.ts';
import { diffSkeletons } from '../../../src/diff.ts';
import { SEQUENCE_MODES } from '../../../src/timelines.ts';
import { VALIDATE_PROFILES, type ValidateProfile } from '../../../src/validate.ts';
import { ATLAS_EDIT_TWIN, minimalWebp, packWithFirstPageReplaced } from '../../support/atlas-fixture-probes.ts';
import { doubleFirstAtlasPageSize, gateProbeAtlas, stretchFirstAtlasPageSize } from '../../support/atlas-page-probes.ts';
import { floorProbes } from '../../support/floor-probes.ts';
import { explainHalvedMesh, halvedMeshPacks } from '../../support/halved-mesh-probes.ts';
import { writeProbeRig } from '../../support/probe-rig.ts';
import { firstFew, probeDetail } from '../../support/report.ts';
import { runCli } from '../../support/run-cli.ts';
import { STATIC_MOTION } from '../../support/static-motion.ts';
import { threadedModel, validate } from '../../support/supplier-journal.ts';
import { trackedIn } from '../../support/tracked-paths.ts';
import { type CurrencyContext } from './context.ts';
import { SequenceMode, SequenceModeValues } from '@esotericsoftware/spine-core';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';

export function checkGuideFormats({ say, root }: CurrencyContext): void {
  // --- CUR49-CUR50: the two pages that document `diff`, against the code -----
  //
  // ⭐ `docs/AUTHORING.md` §9 is `check` and not `diff`; the two documents below
  // are where `diff` is written down, which is measured rather than assumed —
  // the page's own heading says *"Checking against the frames — `rigc check`"*.
  //
  // 🔒 Everything compared here is READ OFF THE TOOL: the measure names come
  // from a report this file builds, and the flag's value spelling comes from
  // `diff --help`, which is the page an agent actually meets. Nothing on either
  // side of the comparison is typed here, so a rename in `src/diff.ts` that no
  // document followed is what goes red — and the plant is a measure name the
  // tool does not emit, which must be faulted on both pages.
  {
    const oneShot = (name: string): Record<string, unknown> => ({ animations: { [name]: {} } });
    const paired = diffSkeletons(oneShot('candidate shot'), oneShot('reference shot'));
    const block = paired.sections.find((s) => s.name === 'animations')?.nameAgnostic;
    const prefix = 'animations.agnostic.';
    const tails = (block?.measures ?? []).map((m) => m.id.slice(prefix.length));
    const helpRow = /^ {2}(--as)((?: \S+)?) {2,}\S/.exec(
      runCli(['diff', '--help']).stdout.split('\n').find((line) => line.startsWith('  --as ')) ?? '',
    );
    const flagValue = helpRow?.[2].trim() ?? '';
    const heading = 'animations (name-agnostic)';

    /** What a page has to carry, faulted term by term. */
    const audit = (page: string, text: string, names: readonly string[]): string[] => [
      ...names.filter((tail) => !text.includes(`\`${tail}\``)).map((tail) => `${page} spells no \`${tail}\``),
      ...(text.includes('--as') ? [] : [`${page} never names the \`--as\` flag`]),
      ...(flagValue !== '' && text.includes(flagValue) ? [] : [`${page} does not spell --as's value as \`${flagValue}\``]),
      ...(text.includes(heading) ? [] : [`${page} never shows the block's own heading, "${heading}"`]),
    ];
    const ready = tails.length > 0 && flagValue !== '';
    const planted = [...tails.slice(0, -1), `${tails[tails.length - 1] ?? ''}_under_another_name`];

    for (const [name, page] of [
      ['CUR49_THE_BENCHMARK_PAGE_NAMES_THE_PAIRED_BLOCK_AND_ITS_FLAG_AS_THE_CODE_SPELLS_THEM', 'docs/BENCHMARK.md'],
      ['CUR50_THE_INGEST_PAGE_NAMES_THE_PAIRED_BLOCK_AND_ITS_FLAG_AS_THE_CODE_SPELLS_THEM', 'docs/INGEST.md'],
    ] as const) {
      const text = readFileSync(join(root, page), 'utf8');
      const standing = audit(page, text, tails);
      const raised = audit(page, text, planted).filter((fault) => !standing.includes(fault));
      const probes = [
        ...(ready ? [] : [`the report carried ${tails.length} measure name(s) and --help gave the value "${flagValue}" — nothing to compare`]),
        ...standing,
        ...(raised.length === 1
          ? []
          : [`a measure name the tool does not emit was faulted ${raised.length} time(s) on this page, and this control requires exactly one`]),
      ];
      const held = probes.length === 0;
      say(
        name,
        held,
        probeDetail(
          held,
          probes,
          `${page} spells all ${tails.length} of \`${prefix}*\` (${tails.join(', ')}), the flag \`--as ` +
            `${flagValue}\` as \`diff --help\` prints it, and the block's heading "${heading}"; a name the tool ` +
            'does not emit is faulted once',
          (count) => `${count} term(s) of this page did not hold:`,
        ),
        'the two pages here are where `diff` is documented — AUTHORING §9 is `check` — and a measure an agent ' +
          'cannot find under the name the report prints is a measure it cannot act on, which for a tool whose ' +
          'messages are its UI is the same as not having it',
      );
    }
  }

  // --- CUR51-CUR52: the guide's rule for the emitted name order (issue #728) --
  //
  // 🔒 Both sides are read rather than typed. The KINDS come off the compiler's
  // own union, and the ORDERS the page teaches come off the stored round trips:
  // R10 states the rule as "`x` before `y`", and every one of those pairs has to
  // be a pair some probe returned in that order. A page that teaches a rule the
  // oracle contradicts is the failure this pair exists for, and it is the one
  // shape a reader of either file alone cannot see.
  {
    const guide = 'docs/AUTHORING.md';
    const guideText = readFileSync(join(root, guide), 'utf8');
    const ruleBlock = (text: string): string => {
      const from = text.indexOf('**R10 — ');
      const to = text.indexOf('**R12 — ', from);
      return from < 0 || to < 0 ? '' : text.slice(from, to);
    };

    const kindsDeclared = (
      readFileSync(join(root, 'src/compile/editor-name-order.ts'), 'utf8').match(/kind:\s*((?:'[a-z]+'\s*\|\s*)*'[a-z]+')/) ?? ['', '']
    )[1]
      .split('|')
      .map((kind) => kind.trim().replace(/'/g, ''))
      .filter(Boolean)
      .sort();
    /** Which of a kind list the failure map and R10 between them spell as code. */
    const kindsTaught = (kinds: readonly string[], text: string): string[] =>
      kinds.filter((kind) => text.includes(`\`${kind}\``));
    const mapRows = guideText
      .split('\n')
      .filter((line) => line.includes('have no one order'))
      .join('\n');
    const taughtIn = `${ruleBlock(guideText)}\n${mapRows}`;
    const missingKinds = kindsDeclared.filter((kind) => !kindsTaught(kindsDeclared, taughtIn).includes(kind));
    const plantedKind = 'sibling';
    const kindProbes = [
      ...(kindsDeclared.length > 0 ? [] : ['`src/compile/editor-name-order.ts` declares no refusal kinds this reader can find']),
      ...(mapRows === '' ? [`${guide} carries no §5.1 row for the order refusal, so the map sends nobody anywhere`] : []),
      ...missingKinds.map((kind) => `${guide} never spells \`${kind}\`, which the compiler declares and a refusal prints`),
      ...(kindsTaught([plantedKind], taughtIn).length === 0
        ? []
        : [`${guide} spells \`${plantedKind}\`, which the compiler does not declare — this control cannot tell a real kind from a planted one`]),
      ...(kindsTaught([...kindsDeclared, plantedKind], taughtIn).length === kindsDeclared.length
        ? []
        : ['the reader found a kind the compiler does not declare, so it is not reading the union']),
    ];
    const kindsHeld = kindProbes.length === 0;
    say(
      'CUR51_THE_REFUSAL_KINDS_THE_GUIDE_TEACHES_ARE_THE_ONES_THE_COMPILER_DECLARES',
      kindsHeld,
      probeDetail(
        kindsHeld,
        kindProbes,
        `the compiler declares ${kindsDeclared.length} kind(s) (${kindsDeclared.join(', ')}) and ${guide} spells ` +
          `every one of them across R10 and its §5.1 row(s); a kind it does not declare (\`${plantedKind}\`) is ` +
          'not on the page',
        (count) => `${count} clause(s) of the kind vocabulary did not hold:`,
      ),
      'the kind in brackets is the only part of that refusal an author navigates by — it is what tells them which ' +
        'of the three repairs to take — so a page that teaches a kind the compiler stopped printing, or omits one ' +
        'it prints, sends the reader to a row that does not exist. Both sides are read: the union off the source, ' +
        'the spellings off the page',
    );

    interface TaughtPair {
      a: string;
      b: string;
    }
    const pairsTaught = (text: string): TaughtPair[] =>
      [...ruleBlock(text).matchAll(/`([^`]+)` before `([^`]+)`/g)].map((hit) => ({ a: hit[1], b: hit[2] }));
    interface OracleList {
      at: string;
      names: string[];
    }
    const oracle: OracleList[] = [];
    const oracleFaults: string[] = [];
    for (const which of [1, 2, 3, 4, 5]) {
      const at = `fixtures/editor-order/probe${which}.out.json`;
      try {
        const text = readFileSync(join(root, at), 'utf8');
        const parsed = JSON.parse(text) as { skins: Array<{ name: string }> };
        const from = text.indexOf('"animations"');
        const body = from < 0 ? '' : text.slice(text.indexOf('{', from) + 1);
        oracle.push({ at: `${at} skins`, names: parsed.skins.map((skin) => skin.name) });
        oracle.push({
          at: `${at} animations`,
          names: [...body.matchAll(/"((?:[^"\\]|\\.)*)"\s*:\s*\{\s*\}/g)].map((hit) => JSON.parse(`"${hit[1]}"`) as string),
        });
      } catch (err) {
        oracleFaults.push(`${at}: ${(err as Error).message}`);
      }
    }
    /** Every pair the page teaches that no stored output returned in that order. */
    const unsupported = (pairs: TaughtPair[]): string[] =>
      pairs
        .filter(
          (pair) =>
            !oracle.some(
              (list) =>
                list.names.includes(pair.a) &&
                list.names.includes(pair.b) &&
                list.names.indexOf(pair.a) < list.names.indexOf(pair.b),
            ),
        )
        .map((pair) => `${guide} teaches "${pair.a}" before "${pair.b}", which no stored round trip returned`);
    const taught = pairsTaught(guideText);
    const standingPairs = unsupported(taught);
    const swapped = taught.length === 0 ? [] : unsupported([{ a: taught[0].b, b: taught[0].a }]);
    const pairProbes = [
      ...oracleFaults,
      ...standingPairs,
      ...(taught.length > 0 ? [] : [`${guide} states R10's rule with no "\`x\` before \`y\`" pair in it, so nothing here is checkable`]),
      ...(oracle.length > 0 ? [] : ['no stored output was read, so every pair on the page would pass unmeasured']),
      ...(swapped.length === 1
        ? []
        : [`the first taught pair read backwards was faulted ${swapped.length} time(s) and this control requires one`]),
    ];
    const pairsHeld = pairProbes.length === 0;
    say(
      'CUR52_EVERY_ORDER_THE_GUIDES_RULE_TEACHES_IS_ONE_A_STORED_ROUND_TRIP_RETURNED',
      pairsHeld,
      probeDetail(
        pairsHeld,
        pairProbes,
        `R10 states its rule with ${taught.length} pair(s) of names and every one of them is a pair one of the ` +
          `${oracle.length} stored list(s) returned in that order; the first of them read backwards is faulted once`,
        (count) => `${count} order(s) the guide teaches that the oracle does not:`,
      ),
      '⭐ this is the clause that makes R10 a reading of the files rather than a paraphrase of them. The page is ' +
        'where an author meets the rule, and every example it gives is now derived: renaming a probe, reordering ' +
        'one, or mistyping an example on the page are all one fault here. The plant is the page\'s own first ' +
        'example reversed, so a reader that matched nothing would go red rather than agree',
    );
  }

  // --- CUR57/CUR58: the page-grid refusal, against the page that teaches it ---
  //
  // ⭐ The same currency question `CUR47`/`CUR48` ask of `pose`'s two sentences,
  // on the one `A06` prints for a page whose image is not the size the atlas
  // declares for it (issue #715). That message is unusual among this tool's
  // refusals in that it hands over a REPAIR — a `size:`/`scale:` pair the author
  // is meant to write — so a guide that taught a different one would be sending
  // a reader to rewrite a pack into a second broken state.
  //
  // 🔑 Neither case types a phrase or a number. `CUR57` blanks every digit and
  // every quoted name out of both the live refusal and the block the guide
  // quotes, and asks whether what is left of the guide is what the rule says;
  // `CUR58` reads the profile column off the §5.2 row and compares it against
  // which profiles actually refuse the plant.
  {
    const guidePath = 'docs/AUTHORING.md';
    const guide = readFileSync(join(root, guidePath), 'utf8');
    const A06 = 'A06_ATLAS_PAGE_SIZE_MATCHES_PNG';
    const dirs = writeProbeRig();
    const refusalUnder = (profile: ValidateProfile, mutate: (text: string) => string): string | null =>
      gateProbeAtlas(dirs, STATIC_MOTION, mutate, profile, ATLAS_EDIT_TWIN).failures.find((f) => f.assertion === A06)?.detail ?? null;
    const uniformSaid = refusalUnder('spine', doubleFirstAtlasPageSize);
    refusalUnder('spine', stretchFirstAtlasPageSize);

    // --- CUR57: the sentences the guide quotes are the sentences it prints ----
    {
      /** A sentence with every digit and every quoted name blanked, and its wrapping taken out. */
      const shape = (text: string): string =>
        text
          .replace(/"[^"]*"/g, '""')
          .replace(/\d+/g, '#')
          .replace(/^[ \t]*#+ ?/gm, ' ')
          .replace(/\s+/g, ' ')
          .trim();
      /** The fenced block in §0.2 that quotes this refusal, cut at the ellipsis the page uses. */
      const quoted = (text: string): string[] => {
        const block = /```bash\n((?:#.*\n)*?#[^\n]*A06_ATLAS_PAGE_SIZE_MATCHES_PNG[\s\S]*?)```/.exec(text);
        if (block === null) return [];
        return block[1]
          .split('…')
          .map((piece) => shape(piece))
          .filter((piece) => piece.length > 0);
      };
      const taught = quoted(guide);
      const live = uniformSaid === null ? '' : shape(uniformSaid);
      const missing = taught.filter((piece) => !live.includes(piece.replace(/^FAIL [A-Z#_]+: /, '')));
      const plantedGuide = guide.replace('multiply every `bounds`/`offsets` on this page by', 'divide every `bounds`/`offsets` on this page by');
      const plantedPieces = quoted(plantedGuide);
      const plantedMissing = plantedPieces.filter((piece) => !live.includes(piece.replace(/^FAIL [A-Z#_]+: /, '')));
      const quoteProbes = [
        ...(uniformSaid === null ? [`the rule printed no ${A06} failure on a page declaring twice its own file, so nothing was compared`] : []),
        ...firstFew(
          missing.map((piece) => `${guidePath} §0.2 quotes a clause the rule does not print: ${JSON.stringify(piece.slice(0, 110))}`),
          'clause(s)',
        ),
        ...(plantedMissing.length > missing.length
          ? []
          : ['the same block with its repair verb exchanged is faulted no more often than the real one, so this reader is not reading the verb']),
        ...floorProbes(
          [[taught.length, 2, `${taught.length} piece(s) of the quoted block were read`]],
          'a block that quoted nothing, or only the assertion name, would make this pass over the page rather than over the sentence',
        ),
      ];
      const quoteHeld = quoteProbes.length === 0;
      say(
        'CUR57_THE_PAGE_GRID_REFUSAL_THE_GUIDE_QUOTES_IS_THE_ONE_THE_RULE_PRINTS',
        quoteHeld,
        probeDetail(
          quoteHeld,
          quoteProbes,
          `${taught.length} piece(s) of §0.2's quoted refusal, every digit and quoted name blanked, are clauses of ` +
            `the ${String(uniformSaid?.length ?? 0)}-character sentence this build prints for a page declaring ` +
            'twice its own file; the same block with its repair verb exchanged is faulted',
          (count) => `${count} clause(s) the page teaches that the rule does not print:`,
        ),
        'this refusal is the only one in the tool that hands the author a header to WRITE, so the page quoting a ' +
          'different one is worse than the page quoting none — the reader has been given a repair to carry out. ' +
          'Blanking the digits is what lets the page keep its own 4096/2048 example while the sentence around it ' +
          'is compared against the live one',
      );
    }

    // --- CUR58: the profile column, against the profiles that refuse it -------
    {
      const row = /\| (?:<a id="[^"]*"><\/a>)?`A06_ATLAS_PAGE_SIZE_MATCHES_PNG` \| ([^|]+?) \|/.exec(guide);
      const refusing = VALIDATE_PROFILES.filter((profile) => refusalUnder(profile, doubleFirstAtlasPageSize) !== null);
      const oracle = refusing.length === VALIDATE_PROFILES.length ? 'both' : refusing.join(' and ');
      const said = row === null ? null : row[1].trim();
      const profileProbes = [
        ...(said === null ? [`${guidePath} §5.2 has no row for ${A06}, so the profile it teaches was not read`] : []),
        ...(said !== null && said.split(' ')[0] === oracle
          ? []
          : [`${guidePath} §5.2 files ${A06} under ${JSON.stringify(said ?? '')} and the plant is refused under ${oracle}`]),
        ...floorProbes(
          [[refusing.length, 1, `${refusing.length} profile(s) refused the plant`]],
          'a plant no profile refuses would let any word at all stand in that column',
        ),
      ];
      const profileHeld = profileProbes.length === 0;
      say(
        'CUR58_THE_PROFILE_THE_GUIDE_FILES_THE_PAGE_GRID_CLAUSE_UNDER_IS_THE_ONE_THAT_REFUSES_IT',
        profileHeld,
        probeDetail(
          profileHeld,
          profileProbes,
          `a page declaring twice its own file is refused under ${oracle} of the ${VALIDATE_PROFILES.length} ` +
            `profile(s) (${VALIDATE_PROFILES.join(', ')}), and §5.2 files ${A06} under ${JSON.stringify(said ?? '')}`,
        ),
        'the column is how an author decides whether a refusal is about their file or about somebody\'s renderer, ' +
          'and this clause is the one a card argued should move across that line. It did not, and the page has to ' +
          'say which side it is on for the same reason the message does — read off the reports rather than off ' +
          'the sentence that argued it',
      );
    }
  }

  // --- CUR61/CUR62: the page that is not a PNG, against the page that teaches it
  //
  // `CUR57`'s question asked of the refusal issue #732 added: the sentence §0.2
  // quotes is compared, digits, quoted names and absolute paths blanked, against
  // the one `A06` prints for a forged WebP page; and the formats the guide says
  // the reader names are read off the reader's own sentence for a file in none
  // of them, which lists what it would have named. Neither case types a format.
  {
    const guidePath = 'docs/AUTHORING.md';
    const guide = readFileSync(join(root, guidePath), 'utf8');
    const A06 = 'A06_ATLAS_PAGE_SIZE_MATCHES_PNG';
    const gateOn = (pack: ReturnType<typeof packWithFirstPageReplaced>): string | null =>
      validate({
        skeletonText: pack.result.skeletonText,
        atlasText: pack.atlasText,
        atlasDir: pack.dir,
        declaredDurations: pack.result.declaredDurations,
        modelText: threadedModel(pack.result, pack.atlasText),
        rig: pack.result.rig,
        profile: 'spine',
      }).failures.find((f) => f.assertion === A06)?.detail ?? null;
    const webpPack = packWithFirstPageReplaced((_png, page) => minimalWebp(page.width, page.height));
    // Bytes that open no format at all, so the sentence falls through to the list it would have named.
    const unknownPack = packWithFirstPageReplaced(() => new Uint8Array(Buffer.from('not-a-page')));
    const webpSaid = gateOn(webpPack);
    const unknownSaid = gateOn(unknownPack);

    // --- CUR61: the refusal the guide quotes is the refusal the rule prints ---
    {
      const shape = (text: string): string =>
        text
          .replace(/^[ \t]*#+ ?/gm, ' ')
          .replace(/(^|\s)\/\S+/g, '$1/')
          .replace(/"[^"]*"/g, '""')
          .replace(/\d+/g, '#')
          .replace(/\s+/g, ' ')
          .trim();
      const quoted = (text: string): string[] => {
        const block = /```bash\n((?:#.*\n)*?#[^\n]*A06_ATLAS_PAGE_SIZE_MATCHES_PNG[^\n]*cannot be read as PNG[\s\S]*?)```/.exec(text);
        if (block === null) return [];
        return block[1]
          .split('…')
          .map((piece) => shape(piece))
          .filter((piece) => piece.length > 0);
      };
      const live = webpSaid === null ? '' : shape(webpSaid);
      const taught = quoted(guide);
      const missing = taught.filter((piece) => !live.includes(piece.replace(/^FAIL [A-Z#_]+: /, '')));
      const planted = quoted(guide.replace('is a WebP image (a RIFF/WEBP container', 'is a JPEG image (a RIFF/WEBP container'));
      const plantedMissing = planted.filter((piece) => !live.includes(piece.replace(/^FAIL [A-Z#_]+: /, '')));
      const quoteProbes = [
        ...(webpSaid === null ? [`the rule printed no ${A06} failure on a WebP page, so nothing was compared`] : []),
        ...firstFew(
          missing.map((piece) => `${guidePath} §0.2 quotes a clause the rule does not print: ${JSON.stringify(piece.slice(0, 110))}`),
          'clause(s)',
        ),
        ...(plantedMissing.length > missing.length
          ? []
          : ['the same block with its format exchanged is faulted no more often than the real one, so this reader is not reading the format']),
        ...floorProbes(
          [[taught.length, 2, `${taught.length} piece(s) of the quoted block were read`]],
          'a block that quoted nothing, or only the assertion name, would make this pass over the page rather than over the sentence',
        ),
      ];
      const quoteHeld = quoteProbes.length === 0;
      say(
        'CUR61_THE_NOT_A_PNG_REFUSAL_THE_GUIDE_QUOTES_IS_THE_ONE_THE_RULE_PRINTS',
        quoteHeld,
        probeDetail(
          quoteHeld,
          quoteProbes,
          `${taught.length} piece(s) of §0.2's quoted refusal, digits, quoted names and paths blanked, are clauses ` +
            `of the ${String(webpSaid?.length ?? 0)}-character sentence this build prints for a WebP page; the same ` +
            'block with its format exchanged is faulted',
          (count) => `${count} clause(s) the page teaches that the rule does not print:`,
        ),
        'the page is where an author who was handed a foreign pack learns what the refusal will look like, and a ' +
          'quoted sentence the rule no longer prints teaches them to look for the wrong line',
      );
    }

    // --- CUR62: the formats the guide says are named are the ones the reader names
    {
      const liveList = unknownSaid === null ? null : /it names ([^)]*?) when it meets them/.exec(unknownSaid);
      const named = liveList === null ? [] : liveList[1].split(/,\s*/).map((name) => name.trim()).filter(Boolean);
      const row = /\| (?:<a id="[^"]*"><\/a>)?`A06_ATLAS_PAGE_SIZE_MATCHES_PNG` \|[^\n]*?one of ([^\n]*?) by its signature/.exec(guide);
      const listOf = (text: string): string[] => text.split(/,\s*/).map((name) => name.trim()).filter(Boolean);
      const taught = row === null ? [] : listOf(row[1]);
      const plantedRow = row === null ? [] : listOf(row[1].replace(/,\s*[^,]+$/, ''));
      const differ = (a: readonly string[], b: readonly string[]): boolean => [...a].sort().join('|') !== [...b].sort().join('|');
      const formatProbes = [
        ...(unknownSaid === null ? [`the rule printed no ${A06} failure on a file in no format, so the reader's list was not read`] : []),
        ...(liveList === null && unknownSaid !== null ? [`the refusal for a file in no format lists nothing it would have named: ${unknownSaid.slice(0, 160)}`] : []),
        ...(row === null ? [`${guidePath} §5.2's ${A06} row lists no format it names by signature`] : []),
        ...(differ(taught, named) ? [`${guidePath} §5.2 teaches [${taught.join(', ')}] and the reader names [${named.join(', ')}]`] : []),
        ...(differ(plantedRow, named) ? [] : ['the row with its last format dropped still agrees with the reader, so this is not reading the list']),
        ...floorProbes([[named.length, 2, `${named.length} format(s) read off the reader's sentence`]], 'one format is the card\'s example, not a table'),
      ];
      const formatHeld = formatProbes.length === 0;
      say(
        'CUR62_THE_FORMATS_THE_GUIDE_SAYS_ARE_NAMED_ARE_THE_ONES_THE_READER_NAMES',
        formatHeld,
        probeDetail(
          formatHeld,
          formatProbes,
          `§5.2's ${A06} row and the reader's own sentence for a file in no format both name ` +
            `[${named.join(', ')}]; the row with its last format dropped is faulted`,
        ),
        'a format added to the reader and not to the page is one an author is told rigc does not recognise; the ' +
          'list is read off the sentence the reader prints for a file in none of them, so the page is compared ' +
          'against what the code does rather than against a copy of it',
      );
    }
    for (const pack of [webpPack, unknownPack]) rmSync(pack.dir, { recursive: true, force: true });
  }

  // --- CUR65/CUR66: the five inheritance modes, in the two places the guide lists them (issue #733)
  //
  // The guide states the modes twice — the setup field (§3.2) and the track
  // (§4.4) — and the compiler states them once, in the sentence both refusals
  // print. Each copy is held to that sentence rather than to the table in
  // `src/rig.ts`, so what is compared is what an author is told.
  {
    const guidePath = 'docs/AUTHORING.md';
    const guide = readFileSync(join(root, guidePath), 'utf8');
    const probe = writeProbeRig();
    const probeMotion = join(probe.dir, 'probe.motion.json');
    writeFileSync(
      probeMotion,
      `${JSON.stringify({ spec: 'rigc-motion/1', archetype: 'static_probe', cut: 'static_probe', easings: {}, animations: { move: { duration: 1, loop: false, tracks: [{ bone: 'block', property: 'inherit', keys: [{ t: 0, v: 'wobble' }] }] } } }, null, 2)}\n`,
    );
    let said = '';
    try {
      compile({ rigPath: probe.rigPath, motionPath: probeMotion, outDir: probe.outDir, imagesDir: probe.dir });
    } catch (err) {
      said = (err as Error).message;
    }
    const live = (/known: ([^—]*?) —/.exec(said)?.[1] ?? '').split(/,\s*/).map((mode) => mode.trim()).filter(Boolean);
    const ticked = (text: string): string[] => [...text.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
    const differ = (a: readonly string[], b: readonly string[]): boolean => [...a].sort().join('|') !== [...b].sort().join('|');
    const rows: Array<[string, string, string, RegExp]> = [
      [
        'CUR65_THE_MODES_THE_GUIDES_INHERIT_TRACK_ROW_TEACHES_ARE_THE_ONES_THE_REFUSAL_PRINTS',
        '§4.4',
        'the `bone` / `inherit` track row',
        /^\| `bone` \| `inherit` \| a mode name, not an array: ([^\n]*?) —/m,
      ],
      [
        'CUR66_THE_MODES_THE_GUIDES_SETUP_INHERIT_ROW_TEACHES_ARE_THE_ONES_THE_REFUSAL_PRINTS',
        '§3.2',
        "the bone field table's `inherit` row",
        /^\| `inherit` \| ((?:`[^`]+`(?: · )?)+)\./m,
      ],
    ];
    for (const [name, section, what, pattern] of rows) {
      const row = pattern.exec(guide);
      const taught = row === null ? [] : ticked(row[1]);
      const planted = row === null ? [] : ticked(row[1]).slice(0, -1);
      const probes = [
        ...(live.length === 0 ? [`the refusal for an unknown mode lists no modes: ${said || 'the probe compiled'}`] : []),
        ...(row === null ? [`${guidePath} ${section} has no ${what} listing the modes`] : []),
        ...(differ(taught, live) ? [`${guidePath} ${section} teaches [${taught.join(', ')}] and the refusal prints [${live.join(', ')}]`] : []),
        ...(differ(planted, live) ? [] : ['the row with its last mode dropped still agrees with the refusal, so this is not reading the list']),
        ...floorProbes([[live.length, 2, `${live.length} mode(s) read off the refusal`]], 'one mode is an example, not a table'),
      ];
      const held = probes.length === 0;
      say(
        name,
        held,
        probeDetail(
          held,
          probes,
          `${section}'s ${what} and the compiler's own refusal of an unknown mode both name [${live.join(', ')}]; the row ` +
            'with its last mode dropped is faulted',
        ),
        'one resolver reads the setup field and the key, and prints one list when it refuses — so the page has two ' +
          'copies of it and each is a place an author learns the vocabulary. A copy that dropped one is an author ' +
          'told a mode does not exist; read off the sentence, the page is compared against the code rather than a copy',
      );
    }
  }

  // --- CUR67: the withheld lines the guide quotes are the ones `explain` prints (#750)
  //
  // `CUR61`'s question asked of the report rather than of the gate: §0.2 quotes
  // what `explain` prints on a pack whose page is not its declared size, and the
  // quote is compared — digits and quoted names blanked — against what this
  // build prints for the half-resolution fixture. The plant exchanges the one
  // word the section turns on.
  {
    const guidePath = 'docs/AUTHORING.md';
    const guide = readFileSync(join(root, guidePath), 'utf8');
    const packs = halvedMeshPacks();
    const live = typeof packs === 'string' ? null : explainHalvedMesh(packs, packs.rigs.measured, packs.half);
    const shape = (text: string): string =>
      text
        .replace(/^[ \t]*#+ ?/gm, ' ')
        .replace(/"[^"]*"/g, '""')
        .replace(/\d+/g, '#')
        .replace(/\s+/g, ' ')
        .trim();
    const quoted = (text: string): string[] => {
      const block = /```bash\n((?:#.*\n)*?#[^\n]*taken off this page's texels is withheld[\s\S]*?)```/.exec(text);
      if (block === null) return [];
      return block[1]
        .split('…')
        .map((piece) => shape(piece))
        .filter((piece) => piece.length > 0);
    };
    // Shaped a line at a time: a quote left open on one line of a report would otherwise pair with the next
    // line's and blank everything between them.
    const printed = live === null ? '' : live.stdout.split('\n').map(shape).join('\n');
    const taught = quoted(guide);
    const missing = taught.filter((piece) => !printed.includes(piece));
    const planted = quoted(guide.replace('fit not measured: page', 'fit not refused: page'));
    const plantedMissing = planted.filter((piece) => !printed.includes(piece));
    const probes = [
      ...(typeof packs === 'string' ? [`the fixture was not built: ${packs}`] : []),
      ...(live !== null && live.status !== 0 ? [`explain exited ${String(live.status)} on the half-resolution pack`] : []),
      ...firstFew(
        missing.map((piece) => `${guidePath} §0.2 quotes a clause explain does not print: ${JSON.stringify(piece.slice(0, 110))}`),
        'clause(s)',
      ),
      ...(plantedMissing.length > missing.length
        ? []
        : ['the same block with its verb exchanged is faulted no more often than the real one, so this reader is not reading the words']),
      ...floorProbes(
        [[taught.length, 3, `${taught.length} piece(s) of the quoted block were read`]],
        'the block quotes the page line, a withheld fit and a withheld count, and a reader that found fewer is ' +
          'comparing part of the quote',
      ),
    ];
    const held = probes.length === 0;
    say(
      'CUR67_THE_WITHHELD_FIGURES_THE_GUIDE_QUOTES_ARE_THE_LINES_EXPLAIN_PRINTS',
      held,
      probeDetail(
        held,
        probes,
        `${taught.length} piece(s) of §0.2's quoted explain lines, digits and quoted names blanked, are clauses of ` +
          'what this build prints for the half-resolution fixture; the same block with its verb exchanged is faulted',
        (count) => `${count} clause(s) the page teaches that explain does not print:`,
      ),
      'the page is where an author learns what a withheld figure looks like, and a quote the report no longer ' +
        'prints teaches them to look for a number that is not coming',
    );
    if (typeof packs !== 'string') rmSync(packs.dir, { recursive: true, force: true });
  }

  // --- CUR70–CUR71: the seven sequence modes are one list (issue #729) -------
  //
  // The motion parser, `A46` and `ingest` all read a mode against
  // `SEQUENCE_MODES`, and the compiler links no runtime, so nothing but these
  // two can say the list is the runtime's and the only one.
  {
    const runtime = SequenceModeValues.map((value) => SequenceMode[value]);
    const planted = [...SEQUENCE_MODES].reverse();
    const sameList = (a: readonly string[]): boolean => JSON.stringify(a) === JSON.stringify(runtime);
    say(
      'CUR70_THE_SEQUENCE_MODES_RIGC_READS_ARE_THE_RUNTIMES_ENUM_IN_ITS_ORDER',
      sameList(SEQUENCE_MODES) && !sameList(planted) && runtime.length > 1,
      `SEQUENCE_MODES = [${SEQUENCE_MODES.join(', ')}]; spine-core's SequenceModeValues read through SequenceMode = ` +
        `[${runtime.join(', ')}]; the list reversed ${sameList(planted) ? 'ALSO matches' : 'does not'}`,
      'a mode the list lacks is one the parser refuses and every runtime plays; a mode it has that the runtime ' +
        'lacks is one rigc emits and every runtime reads as "hold" — the silence the list exists to refuse. The ' +
        'order is the enum\'s because the mode bits are its ordinal (`mode | (index << 4)`), and the reversed ' +
        'plant is what says the comparison reads order and not only membership',
    );

    // Every other spelling of the seven in `src/`: the one mode no other word
    // shares, so a second table would have to spell it.
    const spelledIn = trackedIn(root, 'src', (file) => file.endsWith('.ts'))
      .map((path) => basename(path))
      .filter((file) => readFileSync(join(root, 'src', file), 'utf8').includes("'pingpongReverse'"));
    const plantedTree = [...spelledIn, 'compile.ts'];
    const oneList = (files: readonly string[]): boolean => files.length === 1 && files[0] === 'timelines.ts';
    say(
      'CUR71_THE_SEQUENCE_MODES_ARE_SPELT_IN_ONE_MODULE_OF_SRC',
      oneList(spelledIn) && !oneList(plantedTree),
      `the quoted name 'pingpongReverse' occurs in ${spelledIn.length} module(s) of src/: ${spelledIn.join(', ') || 'none'}; ` +
        `a tree with a second table in compile.ts ${oneList(plantedTree) ? 'ALSO passes' : 'is faulted'}`,
      'four readers of one list, and the failure a second copy invites is the one CUR70 cannot see: CUR70 holds ' +
        'the SHARED list to the runtime, so a reader that kept its own would drift in silence. `pingpongReverse` ' +
        'is the name to scan for because no other word in the format contains it, and zero occurrences — the ' +
        'list moved or renamed — is as red as two',
    );
  }
}
