import { roundTripOnlyCodes } from '../../../src/assertions/emitted/index.ts';
import { ASSERTION_KIND } from '../../../src/assertions/kinds.ts';
import { MODEL_SIDE_CODES, MOVED_ASSERTIONS } from '../../../src/assertions/model/index.ts';
import { ASSERTION_NAMES, VALIDATE_PROFILES, assertionCountForProfile } from '../../../src/validate.ts';
import { codeOnly } from '../../support/code-only.ts';
import { specifiersOf } from '../../support/core-source-scan.ts';
import { CURRENCY_HEADER_LINES, literalPattern } from '../../support/doc-text.ts';
import { floorProbes } from '../../support/floor-probes.ts';
import { installedPathPattern } from '../../support/package-paths.ts';
import { raisedBy } from '../../support/plant-faults.ts';
import { probeDetail } from '../../support/report.ts';
import { runCli } from '../../support/run-cli.ts';
import { trackedFiles, trackedIn } from '../../support/tracked-paths.ts';
import { type CurrencyContext } from './context.ts';
import { modulesSrcReachesOutsideItself } from './package-boundaries.ts';
import { CURRENCY_DOCTRINE, DATED_RECORD_LEAD, DATED_RECORD_MARKER, readCurrencyDoc, type CurrencyDoc, type CurrencyTruth } from './readers.ts';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Number words the docs actually spell out, and nothing beyond them.
 *
 * Only the profile-exclusion sentence is written in words in this repository
 * ("**Fourteen** assertions do not run under `spine`"), and it was written in
 * words when it went stale — so the form has to read them. The list stops well
 * above the registry rather than trying to be a numeral parser.
 */
const CURRENCY_NUMERALS: Record<string, number> = {
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
  twenty: 20,
  'twenty-two': 22,
  'twenty-five': 25,
  thirty: 30,
  'thirty-one': 31,
  'thirty-five': 35,
  'thirty-six': 36,
  'thirty-nine': 39,
  forty: 40,
  'forty-one': 41,
};

/** A digit run that is a tally and not a reference: no `#`, `§`, `.` or word character in front of it. */
const CURRENCY_DIGITS = '(?<![\\d.§#\\w])(\\d+)';
/** The same, plus the spelled-out numerals above. */
const CURRENCY_NUMBER = `(?<![\\d.§#\\w])(\\d+|${Object.keys(CURRENCY_NUMERALS)
  .sort((a, b) => b.length - a.length)
  .join('|')})`;
/**
 * The profile split's own vocabulary, read off the RAW line.
 *
 * It gates the two loose forms. Raw rather than prose because `--profile` and
 * `rig-play` are nearly always written as inline code, which the prose pass
 * blanks — the subject is context, and only the NUMBER has to come from prose.
 */
const CURRENCY_SUBJECT = /rig-play|--profile\b|validity rules?|renderer(?:'s|s')? policy|archetype policy|renderer-policy/i;

/** One quantity the tool knows, and the shapes a doc states it in. */
interface CurrencyTally {
  quantity: string;
  truth: number;
  forms: Array<{
    /** Built per use: a `g` regex carries lastIndex, and these are shared across documents. */
    re: () => RegExp;
    /** Only read on a line whose raw text names the profile split. */
    gated?: boolean;
  }>;
}

function currencyTallies(truth: CurrencyTruth): CurrencyTally[] {
  return [
    {
      quantity: 'the assertion registry',
      truth: truth.total,
      // Digits only. "two assertions" in `docs/INGEST.md` is a count of what one
      // foreign file failed, not a count of the registry, and no doc here spells
      // the registry out in words.
      //
      // `all N` is admitted only with the registry's own noun behind it. Bare
      // `all N` was tried and dropped — "all 86 compared sets", "all 8 slots",
      // "all 1,244 tiles" — while `all N rules` has exactly one site in the
      // tree, and it is one #359 had to repair.
      forms: [
        { re: () => new RegExp(`${CURRENCY_DIGITS}\\s+(?:named\\s+)?assertions?\\b`, 'gi') },
        { re: () => new RegExp(`\\ball\\s+\\*{0,2}${CURRENCY_DIGITS}\\*{0,2}\\s+(?:rules?|assertions?)\\b`, 'gi') },
      ],
    },
    {
      quantity: 'the `spine` profile',
      truth: truth.spine,
      forms: [{ re: () => new RegExp(`${CURRENCY_NUMBER}\\s+validity\\s+(?:rules?|assertions?)`, 'gi') }],
    },
    // Issue #1183: what a core-entry report counts, which is not the registry —
    // the model side's own two parse rules are rows there. Each is read off the
    // live core report over the same fixture, never typed, and each form is the
    // phrase the documents state it in, on one line.
    {
      quantity: "the core entry's report",
      truth: truth.core.total,
      forms: [{ re: () => new RegExp(`${CURRENCY_DIGITS}\\s+on\\s+the\\s+core\\s+entry\\b`, 'gi') }],
    },
    {
      quantity: "the core entry's model side",
      truth: truth.core.modelSide,
      forms: [{ re: () => new RegExp(`${CURRENCY_DIGITS}\\s+rules?\\s+on\\s+the\\s+model\\s+side\\b`, 'gi') }],
    },
    {
      quantity: "the registry's assertions the model side runs",
      truth: truth.core.moved,
      forms: [{ re: () => new RegExp(`\\bthe\\s+${CURRENCY_DIGITS}\\s+(?:registry\\s+assertions\\s+)?the\\s+model\\s+side\\s+runs\\b`, 'gi') }],
    },
    {
      quantity: 'the rules restated over the emitted text',
      truth: truth.core.restated,
      forms: [{ re: () => new RegExp(`\\bthe\\s+${CURRENCY_DIGITS}\\s+restated\\s+over\\s+the\\s+emitted\\s+text\\b`, 'gi') }],
    },
    {
      quantity: 'renderer policy',
      truth: truth.rendererNames.length,
      forms: [
        {
          re: () =>
            new RegExp(
              `${CURRENCY_NUMBER}\\s+renderer(?:-policy)?\\s+(?:rules?|assertions?)` +
                `|renderer policy\\*{0,2}\\s*\\((\\d+)\\)` +
                `|${CURRENCY_NUMBER}\\s+renderer\\s+and\\s+\\d+\\s+archetype`,
              'gi',
            ),
        },
      ],
    },
    {
      quantity: 'archetype policy',
      truth: truth.archetypeNames.length,
      forms: [
        {
          re: () =>
            new RegExp(
              `${CURRENCY_NUMBER}\\s+archetype\\s+(?:rules?|assertions?)` +
                `|archetype policy\\*{0,2}\\s*\\((\\d+)\\)` +
                `|\\d+\\s+renderer\\s+and\\s+${CURRENCY_NUMBER}\\s+archetype`,
              'gi',
            ),
        },
      ],
    },
    {
      quantity: 'what `--profile spine` leaves out',
      truth: truth.excluded,
      forms: [
        { re: () => new RegExp(`\\bthe\\s+other\\s+\\*{0,2}${CURRENCY_NUMBER}\\b`, 'gi'), gated: true },
        {
          re: () =>
            new RegExp(
              `${CURRENCY_NUMBER}\\s+(?:assertions?|rules?)\\s+` +
                `(?:do\\s+not\\s+run|do\\s+not\\s+apply|that\\s+will\\s+not\\s+fire)`,
              'gi',
            ),
        },
      ],
    },
  ];
}

/**
 * The other shape a document states one of those quantities in: **`X` is N**,
 * where `X` is the expression a module exports and N the value it answers with
 * (issue #677).
 *
 * ⭐ **Why this form and not another phrasing of the same tally.** Every form in
 * `currencyTallies` reads a number beside a NOUN — "43 assertions", "28 validity
 * rules" — and this one reads a number beside the SYMBOL that produces it. That
 * is not a synonym: `docs/BENCHMARK.md` wrote *"`ASSERTION_NAMES.length` is 40
 * and `assertionCountForProfile('spine')` is 25"* in the paragraph explaining why
 * these two numbers are exported rather than written in prose, four lines under a
 * table that had them right, and the scan read eighteen tallies on that page and
 * stayed green one line away. A sentence that names the code it could have run is
 * the *last* place a stale figure should be able to sit.
 *
 * 🔒 **`identifier` is checked against the module, so "an exported symbol" is a
 * measurement rather than a spelling.** `CUR01` requires each one to be exported
 * by `src/validate.ts`; rename either export and this table goes red instead of
 * going quiet, which is the failure mode a table of strings otherwise has.
 *
 * ⚠️ Read off the RAW line, not off `prose`: the expression is written as inline
 * code and the prose pass blanks code spans, so the subject would be gone before
 * the number was reached. That is limb 2's and limb 3's argument — the subject is
 * markup, and only the number has to be running text.
 */
export const CURRENCY_EXPORTED_SYMBOLS: ReadonlyArray<{
  /** The name `src/validate.ts` has to export for the row below to mean anything. */
  identifier: string;
  /** How a document spells the expression whose value it is stating. */
  spelling: string;
  /** The same quantity name `currencyTallies` uses, so a fault reads identically whichever limb caught it. */
  quantity: string;
  of: (truth: CurrencyTruth) => number;
}> = [
  {
    identifier: 'ASSERTION_NAMES',
    spelling: 'ASSERTION_NAMES.length',
    quantity: 'the assertion registry',
    of: (truth) => truth.total,
  },
  {
    identifier: 'assertionCountForProfile',
    spelling: "assertionCountForProfile('spine')",
    quantity: 'the `spine` profile',
    of: (truth) => truth.spine,
  },
];

/** What one document's currency scan found: the faults, and how many sites each limb read. */
export interface CurrencyScan {
  faults: string[];
  sites: Map<string, number>;
}

function emptyScan(): CurrencyScan {
  return { faults: [], sites: new Map() };
}

function mergeScan(into: CurrencyScan, from: CurrencyScan): void {
  into.faults.push(...from.faults);
  for (const [limb, n] of from.sites) into.sites.set(limb, (into.sites.get(limb) ?? 0) + n);
}

/**
 * Limb 1–3 of the assertion-tally class: the stated tallies, the stated rosters,
 * and the report summaries a transcript quotes.
 */
export function scanAssertionTallies(doc: CurrencyDoc, truth: CurrencyTruth): CurrencyScan {
  const scan = emptyScan();
  const count = (limb: string): void => {
    scan.sites.set(limb, (scan.sites.get(limb) ?? 0) + 1);
  };

  // --- limb 1: a tally stated in prose --------------------------------------
  if (!doc.dated) {
    const tallies = currencyTallies(truth);
    doc.prose.forEach((line, i) => {
      if (line === null) return;
      const gateOpen = CURRENCY_SUBJECT.test(doc.raw[i]);
      for (const tally of tallies) {
        for (const form of tally.forms) {
          if (form.gated === true && !gateOpen) continue;
          for (const found of line.matchAll(form.re())) {
            const token = found.slice(1).find((group) => group !== undefined) as string;
            const stated = /^\d+$/.test(token) ? Number(token) : CURRENCY_NUMERALS[token.toLowerCase()];
            count(`tally:${tally.quantity}`);
            if (stated !== tally.truth) {
              scan.faults.push(
                `${doc.path}:${i + 1}  "${found[0].trim()}" states ${stated}, and ${tally.quantity} holds ` +
                  `${tally.truth}`,
              );
            }
          }
        }
      }
    });
  }

  // --- limb 2: the profile table's own row ----------------------------------
  // ⭐ The one place `all N` is read without the registry's noun behind it, and
  // what makes it safe is a cell rather than a phrase: a table row one of whose
  // cells IS a profile name — from `VALIDATE_PROFILES`, so the tool decides
  // which names those are — is the profile table, and an `all N` in it is that
  // profile's own count. `docs/BENCHMARK.md`'s row read `| \`spine-html\` | all
  // 36 |`, which no line-shaped form reaches.
  if (!doc.dated) {
    const profiles = new Set<string>(VALIDATE_PROFILES);
    doc.raw.forEach((line, i) => {
      if (!line.trimStart().startsWith('|')) return;
      const cells = line
        .trim()
        .replace(/^\|/, '')
        .replace(/\|$/, '')
        .split('|')
        .map((cell) => cell.replace(/[`*]/g, '').trim());
      const named = cells.find((cell) => profiles.has(cell));
      if (named === undefined) return;
      for (const cell of cells) {
        const found = /\ball\s+(\d+)\b/.exec(cell);
        if (found === null) continue;
        count('profile row');
        if (Number(found[1]) !== truth.total) {
          scan.faults.push(
            `${doc.path}:${i + 1}  the \`${named}\` row says "all ${found[1]}", and the assertion registry ` +
              `holds ${truth.total}`,
          );
        }
      }
    });
  }

  // --- limb 3: a roster, by count AND by name -------------------------------
  // The count alone would have missed how `docs/INGEST.md` actually went stale:
  // its archetype row said (7) and listed seven rules, internally consistent and
  // one rule short of the registry. So the names are compared too, and the
  // missing one is named in the message.
  if (!doc.dated) {
    doc.raw.forEach((line, i) => {
      const row = /(renderer|archetype) policy\*{0,2}\s*\((\d+)\)/i.exec(line);
      if (row === null) return;
      const listed = [...line.matchAll(/\bA\d{2}_[A-Z\d_]+/g)].map((m) => m[0]).sort();
      if (listed.length === 0) return; // a mention of the phrase, not a roster
      const want = row[1].toLowerCase() === 'renderer' ? truth.rendererNames : truth.archetypeNames;
      count(`roster:${row[1].toLowerCase()}`);
      const missing = want.filter((name) => !listed.includes(name));
      const extra = listed.filter((name) => !want.includes(name));
      if (Number(row[2]) !== want.length || missing.length > 0 || extra.length > 0) {
        scan.faults.push(
          `${doc.path}:${i + 1}  the ${row[1].toLowerCase()}-policy roster says (${row[2]}) and lists ` +
            `${listed.length}; the validator excludes ${want.length}` +
            (missing.length > 0 ? `, missing ${missing.join(', ')}` : '') +
            (extra.length > 0 ? `, and names ${extra.join(', ')} which it does not exclude` : ''),
        );
      }
    });
  }

  // --- limb 4: a quoted report summary --------------------------------------
  // 🚨 The one limb that reads INSIDE a fence, and it is safe there for a reason
  // that does not generalise: the line it matches is `reportLines`'s own format
  // string, so nothing but a transcript of this tool can produce it. Load-bearing
  // rather than thorough — `docs/INGEST.md` §3.3's transcript is where the stale
  // roster was quoted back at the reader as if the tool had just printed it.
  // Dated documents included: this is the tool's output, not the doc's prose.
  doc.raw.forEach((line, i) => {
    const summary = /profile (\S+) — (\d+) renderer-policy and (\d+) archetype assertion\(s\) do not apply/.exec(line);
    if (summary === null) return;
    count('report summary');
    if (Number(summary[2]) !== truth.rendererNames.length || Number(summary[3]) !== truth.archetypeNames.length) {
      scan.faults.push(
        `${doc.path}:${i + 1}  a quoted report says ${summary[2]} renderer-policy and ${summary[3]} archetype ` +
          `do not apply under \`${summary[1]}\`; the validator's own report says ${truth.rendererNames.length} ` +
          `and ${truth.archetypeNames.length}`,
      );
    }
  });

  // --- limb 5: an exported symbol stated as a number -------------------------
  // The number is read where the symbol is: `` `X` is N ``, bold or plain,
  // because that is how the one site in the tree writes it. Nothing looser —
  // "is" with no backticked expression in front of it is a sentence about
  // anything at all, and the whole safety of reading a raw line here comes from
  // requiring the expression itself.
  if (!doc.dated) {
    doc.raw.forEach((line, i) => {
      for (const symbol of CURRENCY_EXPORTED_SYMBOLS) {
        const form = new RegExp(`\`${literalPattern(symbol.spelling)}\`\\s+is\\s+\\*{0,2}(\\d+)\\*{0,2}`, 'g');
        for (const found of line.matchAll(form)) {
          count('exported symbol');
          const stated = Number(found[1]);
          const truthOfIt = symbol.of(truth);
          if (stated !== truthOfIt) {
            scan.faults.push(
              `${doc.path}:${i + 1}  "${found[0].trim()}" states ${stated}, and ${symbol.quantity} holds ` +
                `${truthOfIt}`,
            );
          }
        }
      }
    });
  }

  return scan;
}

/**
 * The gate-version class: a sentence that says "current" has to name the version
 * `docs/GATE.md` declares.
 *
 * ⭐ **Why the trigger is the word and not the token.** `docs/LADDER.md` carries
 * sixty-odd gate-version tokens and all but one of them are history — a bump's
 * own entry, a supersession date, a re-inspection's proper name. Judging every
 * token would fault every one of them; judging none would miss the defect. What
 * separates them is not tense, which no reader of this file should be parsing,
 * but a phrase whose whole job is to assert currency: *the current gate*, *current
 * version*. Every version token on such a line is a claim about now.
 */
function scanGateVersion(doc: CurrencyDoc, truth: CurrencyTruth): CurrencyScan {
  const scan = emptyScan();
  if (doc.dated || truth.gateVersion === null) return scan;
  doc.prose.forEach((line, i) => {
    if (line === null || !/current gate|current version/i.test(line)) return;
    for (const found of line.matchAll(/\bv(\d+(?:\.\d+)*)\b/g)) {
      scan.sites.set('gate version', (scan.sites.get('gate version') ?? 0) + 1);
      if (`v${found[1]}` !== truth.gateVersion) {
        scan.faults.push(
          `${doc.path}:${i + 1}  names v${found[1]} as the current gate; docs/GATE.md's header declares ` +
            `${truth.gateVersion}`,
        );
      }
    }
  });
  return scan;
}

/**
 * The `Worked case` class: a cell either names an example that works that kind,
 * or is refused.
 *
 * Two failures, and the second is the one that recurred. A named directory that
 * does not exist — or exists and does not declare that kind — is a broken
 * pointer. A `—` for a kind the gallery *does* work is the defect that sat in
 * `docs/AUTHORING.md` for the whole gap between `gallery/nod` landing and the two
 * tables being told about it: the cell says "nobody has done this" and somebody
 * had. Both are answered by the gallery's own motion specs, so neither needs a
 * list kept by hand.
 */
function scanWorkedCases(doc: CurrencyDoc, truth: CurrencyTruth, root: string): CurrencyScan {
  const scan = emptyScan();
  if (doc.dated || truth.galleryKinds.size === 0) return scan;
  let column = -1;
  doc.prose.forEach((blanked, i) => {
    // Read the row from `raw`: a table cell's content is markup, and every cell
    // in these tables is backticked, which the prose pass blanks. The fence skip
    // still applies — `blanked === null` means this line is inside one.
    if (blanked === null) {
      column = -1;
      return;
    }
    const line = doc.raw[i];
    if (!line.trimStart().startsWith('|')) {
      column = -1;
      return;
    }
    const cells = line
      .trim()
      .replace(/^\|/, '')
      .replace(/\|$/, '')
      .split('|')
      .map((cell) => cell.trim());
    if (column === -1) {
      const at = cells.findIndex((cell) => /^\*{0,2}worked case\*{0,2}$/i.test(cell));
      if (at !== -1) column = at;
      return;
    }
    if (cells.every((cell) => /^:?-{2,}:?$/.test(cell))) return; // the alignment row
    if (cells.length <= column) return;
    const kind = cells[0].replace(/[`*]/g, '').trim();
    const cell = cells[column];
    const named = /gallery\/([a-z\d_-]+)/i.exec(cell);
    const works = truth.galleryKinds.get(kind) ?? [];
    scan.sites.set('worked case', (scan.sites.get('worked case') ?? 0) + 1);
    if (named !== null) {
      const path = `gallery/${named[1]}`;
      if (!existsSync(join(root, path))) {
        scan.faults.push(`${doc.path}:${i + 1}  \`${kind}\`'s worked case names ${path}, which is not in the tree`);
      } else if (!works.includes(path)) {
        scan.faults.push(
          `${doc.path}:${i + 1}  \`${kind}\`'s worked case names ${path}, whose motion spec declares no ` +
            `\`${kind}\`` +
            (works.length > 0 ? ` — ${works.join(', ')} does` : ''),
        );
      }
      return;
    }
    if (/^[—–-]$/.test(cell.replace(/[`*]/g, '').trim())) {
      if (works.length > 0) {
        scan.faults.push(
          `${doc.path}:${i + 1}  \`${kind}\`'s worked case is \`—\`, and ${works.join(', ')} works that kind`,
        );
      }
      return;
    }
    scan.faults.push(
      `${doc.path}:${i + 1}  \`${kind}\`'s worked case reads "${cell}", which is neither \`—\` nor a ` +
        `gallery/<example> path — the cell has to be one or the other for this check to mean anything`,
    );
  });
  return scan;
}

/**
 * Two closing classes, both exhaustive and neither needing prose at all.
 *
 * An `A??_NAME` a doc prints has to be a name the registry has: a rename or a
 * removal otherwise leaves a doc telling a reader to look for a rule that is not
 * there. And a `node_modules/rig-c/<path>` a doc prints has to be a path the
 * package ships — the same fact PKG02 checks about LINKS, asked about the paths
 * that are written as plain text and so are invisible to it. Both read `raw`,
 * fences included: a name in a transcript is still a name, and an installed path
 * in a shell example is exactly where a reader will type it.
 */
function scanNamedThings(doc: CurrencyDoc, shipsToo: (path: string) => boolean, packageName: string): CurrencyScan {
  const scan = emptyScan();
  // Issue #1183: a name is held to what a build report prints on either entry —
  // the registry, and the model side's own two parse rules `cli_core.ts build`
  // prints beside it — so the guide can give those two their rows.
  const known = new Set([...ASSERTION_NAMES, ...MODEL_SIDE_CODES]);
  doc.raw.forEach((line, i) => {
    for (const found of line.matchAll(/\bA\d{2}_[A-Z\d_]+/g)) {
      scan.sites.set('assertion name', (scan.sites.get('assertion name') ?? 0) + 1);
      if (!known.has(found[0])) {
        scan.faults.push(`${doc.path}:${i + 1}  names ${found[0]}, which the registry does not have and no build report prints`);
      }
    }
    for (const found of line.matchAll(installedPathPattern(packageName, '[A-Za-z\\d_./-]*'))) {
      const path = found[1].replace(/[.,)`]+$/, '').replace(/\/$/, '');
      scan.sites.set('installed path', (scan.sites.get('installed path') ?? 0) + 1);
      if (path !== '' && !shipsToo(path)) {
        scan.faults.push(
          `${doc.path}:${i + 1}  points an installed reader at ${found[0]}, and ${path} is not in \`files\``,
        );
      }
    }
  });
  return scan;
}

/**
 * The rows this gate was built from, transcribed as text and fed to the same
 * scanner (issue #360's red-first bar).
 *
 * ⭐ **Why the evidence lives here and not only in a pull request.** The scan is a
 * vocabulary of forms, and a form that stops matching goes silent rather than
 * red. CUR01's floors catch a form that stops matching *the tree*; this catches a
 * form that stops matching *the defect*. Every string below is a hunk from
 * [#359](https://github.com/rig-c/core/pull/359) or
 * [#357](https://github.com/rig-c/core/pull/357) as it stood before the repair,
 * paired with the repaired text, and the requirement is two-sided: the stale
 * spelling must fault and the current one must not. Delete a form and a row here
 * stops faulting; loosen one and a clean row starts.
 */
// The current spelling of each row is read off the registry, not typed: these rows stood as literals and every
// assertion that landed or left turned their clean half into a stale figure (issue #1196 retired A41 and four of them
// faulted at once). The stale half stays a literal, because it is the text a repair once replaced — and when a
// registry change makes an old stale figure true again (issue #1404 took the excluded count back to 14, which was
// the README row's stale figure), the row takes the hunk that change itself repaired, so it is still a real one.
const REGISTRY_ALL = ASSERTION_NAMES.length;
const REGISTRY_SPINE = assertionCountForProfile('spine');
const REGISTRY_RENDERER = ASSERTION_NAMES.filter((name) => ASSERTION_KIND[name] === 'renderer').length;
const REGISTRY_ARCHETYPE = ASSERTION_NAMES.filter((name) => ASSERTION_KIND[name] === 'archetype').length;
/** The excluded count as INGEST §3.3 spells it, read off the scanner's own number words — a count it cannot spell is a thrown error, not a guess. */
const REGISTRY_EXCLUDED_WORD = ((): string => {
  const word = Object.keys(CURRENCY_NUMERALS).find((w) => CURRENCY_NUMERALS[w] === REGISTRY_ALL - REGISTRY_SPINE);
  if (word === undefined) throw new Error(`CURRENCY_NUMERALS has no word for ${REGISTRY_ALL - REGISTRY_SPINE}, the count INGEST §3.3 spells`);
  return word[0].toUpperCase() + word.slice(1);
})();
const CURRENCY_RED_FIRST: Array<{ row: string; stale: string; clean: string }> = [
  {
    row: 'README: the profile paragraph (#359; the stale hunk is #1404\'s)',
    stale:
      'adds all 51: the other 16 are one renderer\'s policy and one canvas budget\'s, and they\n' +
      'fire on perfectly correct editor-produced Spine data.\n',
    clean:
      `adds all ${REGISTRY_ALL}: the other ${REGISTRY_ALL - REGISTRY_SPINE} are one renderer's policy and one canvas budget's, and they\n` +
      'fire on perfectly correct editor-produced Spine data.\n',
  },
  {
    row: 'README: the benchmark-dossier row (#359)',
    stale: 'the run viewer, the 36 named assertions with their profiles, and the selftest\n',
    clean: `the run viewer, the ${REGISTRY_ALL} named assertions with their profiles, and the selftest\n`,
  },
  {
    row: 'AUTHORING: the `--profile` row (#359)',
    stale: '| `--profile` | `spine` = the 22 validity rules (**the default**) · `rig-play` = all 36, opt-in |\n',
    clean: `| \`--profile\` | \`spine\` = the ${REGISTRY_SPINE} validity rules (**the default**) · \`rig-play\` = all ${REGISTRY_ALL}, opt-in |\n`,
  },
  {
    row: 'BENCHMARK: the profiles paragraph (#359)',
    stale: 'Not all 36 rules are about Spine. Some are about **rig-play**, the renderer this\n',
    clean: `Not all ${REGISTRY_ALL} rules are about Spine. Some are about **rig-play**, the renderer this\n`,
  },
  {
    row: 'BENCHMARK: the profile table\'s own row (#359)',
    stale:
      '| Profile | Runs | For |\n| --- | --- | --- |\n' +
      '| `rig-play` | all 36 | Opt-in. Is this a rig *this* project can ship? |\n',
    clean:
      '| Profile | Runs | For |\n| --- | --- | --- |\n' +
      `| \`rig-play\` | all ${REGISTRY_ALL} — those ${REGISTRY_SPINE} plus ${REGISTRY_RENDERER} renderer and ${REGISTRY_ARCHETYPE} archetype | Opt-in. Is this a rig it can ship? |\n`,
  },
  {
    row: 'INGEST §3.3: the profile-exclusion sentence and its roster (#360, found on the current tree)',
    stale:
      '**Fourteen assertions do not run under `spine`, and they come back `PROF`, not\n' +
      '`SKIP`:**\n' +
      '\n' +
      '| Excluded as | Rules |\n' +
      '| --- | --- |\n' +
      '| **archetype policy** (7) | `A21_MESH_RIM_PINNED`, `A24_AXIS_SPACE_STROKE`, `A25_DETACHED_BONE_PARENTAGE`,' +
      ' `A26_SLOT_DRAW_ORDER`, `A28_RIBBON_ROWS_SHARE_WEIGHTS`, `A29_STROKE_WITHIN_CONTACT_DEPTH`,' +
      ' `A30_STROKE_WITHIN_CAP_CONTAINMENT` |\n',
    clean:
      `**${REGISTRY_EXCLUDED_WORD} assertions do not run under \`spine\`, and they come back \`PROF\`, not\n` +
      '`SKIP`:**\n' +
      '\n' +
      '| Excluded as | Rules |\n' +
      '| --- | --- |\n' +
      `| **archetype policy** (${REGISTRY_ARCHETYPE}) | ${ASSERTION_NAMES.filter((name) => ASSERTION_KIND[name] === 'archetype').map((name) => `\`${name}\``).join(', ')} |\n`,
  },
  {
    row: 'INGEST §3.3: the quoted report summary inside a fence (#360, found on the current tree)',
    stale: '```\n  ..    profile spine — 7 renderer-policy and 7 archetype assertion(s) do not apply\n```\n',
    clean: `\`\`\`\n  ..    profile spine — ${REGISTRY_RENDERER} renderer-policy and ${REGISTRY_ARCHETYPE} archetype assertion(s) do not apply\n\`\`\`\n`,
  },
  {
    row: 'README + LADDER: the certification line\'s gate version (#359)',
    stale: 'graduation exam are cleared and hold under the current gate, **v2.3**, every clause PASS or SKIP:\n',
    clean: 'graduation exam are cleared and hold under the current gate, **v2.4**, every clause PASS or SKIP:\n',
  },
  {
    row: 'BENCHMARK: the live-ledger pointer\'s gate version (#360, found on the current tree)',
    stale: 'the numbered thresholds of the current gate (**gate v2.3**, stated in [docs/GATE.md](x)) that decide one\n',
    clean: 'the numbered thresholds of the current gate (**gate v2.4**, stated in [docs/GATE.md](x)) that decide one\n',
  },
  {
    row: 'AUTHORING §4.11.1: the `pitch` worked case (#357)',
    stale: '| `kind` | Reads | Worked case |\n| --- | --- | --- |\n| `pitch` | each member\'s setup `y` | — |\n',
    clean:
      '| `kind` | Reads | Worked case |\n| --- | --- | --- |\n' +
      '| `pitch` | each member\'s setup `y` | `gallery/nod` |\n',
  },
  {
    row: 'AUTHORING §4.5.1: the `pitch` and `wave` worked cases (#357)',
    stale:
      '| `kind` | Parameters | Worked case |\n| --- | --- | --- |\n' +
      '| `pitch` | the same | — |\n| `wave` | `amplitude`, `wavelength`, `phase` | — |\n',
    clean:
      '| `kind` | Parameters | Worked case |\n| --- | --- | --- |\n' +
      '| `pitch` | the same | `gallery/nod` |\n| `wave` | `amplitude`, `wavelength`, `phase` | `gallery/nod` |\n',
  },
  // Issue #1183's two figures, stale as a reader of the registry would write
  // them and clean as the core report prints them. Not a hunk of a repair, as
  // the rows above are — these sentences are new — so the figures are derived
  // from the same lists the truth is: a registry that grows moves both spellings.
  {
    row: "README: the core entry's summary total (#1183)",
    stale: `  SKIP elsewhere — so its summary totals ${ASSERTION_NAMES.length} on the core entry.\n`,
    clean: `  SKIP elsewhere — so its summary totals ${new Set([...MODEL_SIDE_CODES, ...roundTripOnlyCodes()]).size} on the core entry.\n`,
  },
  {
    row: "README: the core entry's model-side count (#1183)",
    stale: `  and its last line counts ${MOVED_ASSERTIONS.length} rules on the model side.\n`,
    clean: `  and its last line counts ${MODEL_SIDE_CODES.length} rules on the model side.\n`,
  },
];

export function checkDocuments({ say, root, packageName, allowlist, unreadable, shipsToo, docs, truth }: CurrencyContext): void {
  const scan = emptyScan();
  for (const doc of docs) {
    mergeScan(scan, scanAssertionTallies(doc, truth));
    mergeScan(scan, scanGateVersion(doc, truth));
    mergeScan(scan, scanWorkedCases(doc, truth, root));
    mergeScan(scan, scanNamedThings(doc, shipsToo, packageName));
  }
  const sitesOf = (limb: string): number => scan.sites.get(limb) ?? 0;
  const tallySites = [...scan.sites].filter(([limb]) => limb.startsWith('tally:'));

  // --- CUR01: the derivation floor ------------------------------------------
  // PKG01's argument, one class over. Every step here can come back empty — a
  // `files` array read as absent, a landing scan that resolves nothing, a form
  // that no longer matches its own phrasing, a gallery with no motion specs, a
  // GATE.md header that moved — and each of those makes a case below pass while
  // reading nothing.
  const markedWithoutDate = docs.filter((doc) => doc.dated && doc.headerDate === null);
  const markedReadme = docs.filter((doc) => doc.dated && doc.path === 'README.md');
  const thinForms = tallySites.filter(([, n]) => n === 0);
  const marked = docs.filter((doc) => doc.dated);
  const misdeclared = docs.filter((doc) => doc.misdeclared !== null);
  // 🔸 `floorProbes` inside `probeDetail` rather than `RD02`'s line (issue
  // #498). Nine of the twenty-four terms are the derivation floors and the
  // detail's selector read none of them, and the shape of the miss is the one
  // this control exists for: `sitesOf` reads a Map, so a limb that matched
  // NOTHING has no entry to print and drops out of `Sites read:` altogether.
  // Planted with the installed-path form spelled `spine-rigd`, the old sentence
  // printed a full, true-looking report with `installed path` simply absent —
  // silent about the only failure the control is built to catch. Nine floors is
  // exactly what `floorProbes` is for, and the branches that already existed
  // become rows rather than a chain in which only the first one prints.
  //
  // ⚠️ `> 0` is written `>= 1` in the table: these are counts off a Map, so the
  // two are the same condition and `floorProbes` states a floor.
  const currencyProbes = [
    ...(misdeclared.length > 0
      ? [
          `a header line opens with the dated-record marker's lead and is then not the marker: ` +
            `${misdeclared.map((doc) => `${doc.path} reads "${doc.misdeclared}"`).join('; ')}. It is ` +
            `"${DATED_RECORD_MARKER}" and nothing else, so a near miss is an escape hatch an author meant to take ` +
            'and did not — which is worse than a file that never asked for one',
        ]
      : []),
    ...(marked.length === 0
      ? [
          'not one document carries the dated-record marker and one is supposed to: either the sentence moved ' +
            'in the tree and not here, or the escape hatch has stopped being taken and a page whose figures are ' +
            'known to be stale is now being read as current',
        ]
      : []),
    ...(unreadable.length > 0 ? [`\`files\` entries this scan could not expand: ${unreadable.join('; ')}`] : []),
    ...(markedWithoutDate.length > 0
      ? [
          `dated-record marker with no ISO date in its first ${CURRENCY_HEADER_LINES} lines: ` +
            `${markedWithoutDate.map((doc) => doc.path).join(', ')} — a marker is an as-of annotation, so it has ` +
            'to say as of when',
        ]
      : []),
    ...(markedReadme.length > 0
      ? ['README.md carries the dated-record marker, which would take the landing page itself out of the scan']
      : []),
    ...(truth.reached !== truth.total
      ? [
          `the live report reached ${truth.reached} of ${truth.total} assertions, so its profile split is not ` +
            "the registry's split and no tally below can be trusted",
        ]
      : []),
    ...(thinForms.length > 0
      ? [`these tally forms matched nothing at all: ${thinForms.map(([limb]) => limb).join(', ')}`]
      : []),
    ...(docs.some((doc) => doc.path === 'README.md') ? [] : ['README.md is not among the documents this scan read']),
    ...(docs.some((doc) => doc.path === CURRENCY_DOCTRINE)
      ? []
      : [
          `${CURRENCY_DOCTRINE} is not among the documents this scan read — the doctrine is reached by name rather ` +
            'than by a tier, so its absence here is a file that moved and a scan that went on printing a count',
        ]),
    ...CURRENCY_EXPORTED_SYMBOLS.filter(
      (symbol) =>
        !new RegExp(`export\\s+(?:async\\s+)?(?:const|let|function|class)\\s+${literalPattern(symbol.identifier)}\\b`).test(
          readFileSync(join(root, 'src/validate.ts'), 'utf8'),
        ),
    ).map(
      (symbol) =>
        `\`${symbol.spelling}\` is read as a statement of ${symbol.quantity} and src/validate.ts exports no ` +
        `\`${symbol.identifier}\` — the form would go on matching a spelling nothing produces`,
    ),
    ...(docs.filter((doc) => doc.tier === 'shipped').length >= allowlist.filter((e) => e.endsWith('.md')).length
      ? []
      : [
          `${docs.filter((doc) => doc.tier === 'shipped').length} shipped doc(s) read against ` +
            `${allowlist.filter((e) => e.endsWith('.md')).length} \`.md\` entr(ies) in \`files\` — the scan is short of the allowlist`,
        ]),
    ...(docs.filter((doc) => doc.tier === 'landing').length > 0
      ? []
      : ['no document one hop off README was reached, so the landing tier read nothing']),
    ...(truth.total > 0 ? [] : ['the assertion registry answered 0 assertions, so every tally below compares against nothing']),
    // Issue #1183: the core report's figures are read off a live run, and that run is held to the lists it derives from.
    ...(truth.core.modelSide === MODEL_SIDE_CODES.length && truth.core.total === new Set([...MODEL_SIDE_CODES, ...roundTripOnlyCodes()]).size
      ? []
      : [
          `the live core report printed ${truth.core.modelSide} code(s) on the model side and ${truth.core.total} in all, where MODEL_SIDE_CODES holds ` +
            `${MODEL_SIDE_CODES.length} and the round trip's own rules ${roundTripOnlyCodes().length} more — the report reached something other than the lists`,
        ]),
    ...(truth.spine > 0 ? [] : ['the `spine` profile answered 0 assertions']),
    ...(truth.excluded === truth.rendererNames.length + truth.archetypeNames.length
      ? []
      : [
          `the profile excludes ${truth.excluded} where the roster names ` +
            `${truth.rendererNames.length} renderer + ${truth.archetypeNames.length} archetype`,
        ]),
    ...(truth.gateVersion !== null ? [] : ['docs/GATE.md gave up no gate version, so CUR03 compares against nothing']),
    ...(truth.galleryKinds.size > 0 ? [] : ['the gallery answered 0 worked kinds']),
    ...floorProbes(
      [
        [tallySites.length, 5, `${tallySites.length} tally form(s) are being scanned for`],
        [sitesOf('profile row'), 1, `${sitesOf('profile row')} profile row(s) were read`],
        [sitesOf('roster:renderer'), 1, `${sitesOf('roster:renderer')} renderer roster(s) were read`],
        [sitesOf('roster:archetype'), 1, `${sitesOf('roster:archetype')} archetype roster(s) were read`],
        [sitesOf('report summary'), 1, `${sitesOf('report summary')} report summary/summaries were read`],
        [sitesOf('gate version'), 2, `${sitesOf('gate version')} gate-version site(s) were read`],
        [sitesOf('worked case'), 5, `${sitesOf('worked case')} worked case(s) were read`],
        [sitesOf('assertion name'), 100, `${sitesOf('assertion name')} assertion name(s) were read`],
        [sitesOf('installed path'), 3, `${sitesOf('installed path')} installed path(s) were read`],
        [sitesOf('exported symbol'), 2, `${sitesOf('exported symbol')} exported-symbol claim(s) were read`],
      ],
      'and a form that has stopped matching its own phrasing leaves the case it feeds printing PASS over zero sites',
    ),
  ];
  const currencyHeld = currencyProbes.length === 0;
  say(
    'CUR01_THE_CURRENCY_SCAN_READ_THE_DOCS_THE_TOOL_AND_THE_GALLERY',
    currencyHeld,
    probeDetail(
      currencyHeld,
      currencyProbes,
      `${docs.length} doc(s) read — ${docs.filter((d) => d.tier === 'shipped').length} shipped, ` +
        `${docs.filter((d) => d.tier === 'landing').length} one hop off README, ` +
        `${docs.filter((d) => d.tier === 'doctrine').length} doctrine; ` +
        `${marked.length} declared a dated record (${marked.map((d) => `${d.path} @ ${d.headerDate}`).join(', ') || 'none'}). ` +
        `The tool answers: registry ${truth.total}, \`spine\` ${truth.spine}, excluded ${truth.excluded} ` +
        `(${truth.rendererNames.length} renderer + ${truth.archetypeNames.length} archetype, off a live ` +
        `report that reached all ${truth.reached}), gate ${truth.gateVersion} from docs/GATE.md, ` +
        `${truth.galleryKinds.size} gallery-worked kind(s) ` +
        `(${[...truth.galleryKinds].map(([k, v]) => `${k}→${v.join('+')}`).join(', ')}). Sites read: ` +
        `${[...scan.sites].map(([limb, n]) => `${limb} ${n}`).join(', ')}`,
      (count) => `${count} step(s) of the derivation did not hold:`,
    ),
    'every value this suite compares against is derived and every site is found by a scan, so both ends can come ' +
      'back empty. A form that stops matching its own phrasing is the quiet one: the case it feeds goes on ' +
      'printing PASS over zero sites. The floors are what make that loud — the marker is one of them, because a ' +
      'sentence that has stopped matching would take the one dated document back into the scan, or, the other ' +
      'way round, leave a near miss reading as a page that never claimed to be dated',
  );

  // --- CUR02: the assertion tallies -----------------------------------------
  const tallyFaults = scan.faults.filter((f) => /holds \d+$|roster says|a quoted report says/.test(f));
  say(
    'CUR02_A_STATED_ASSERTION_TALLY_IS_THE_ONE_THE_VALIDATOR_HOLDS',
    tallyFaults.length === 0,
    tallyFaults.length === 0
      ? `${tallySites.reduce((n, [, v]) => n + v, 0)} stated tall(ies), ${sitesOf('profile row')} profile-table row(s), ` +
        `${sitesOf('roster:renderer') + sitesOf('roster:archetype')} roster row(s) and ` +
        `${sitesOf('report summary')} quoted report summar(ies) all agree with the validator ` +
        `(registry ${truth.total}, \`spine\` ${truth.spine}, ${truth.rendererNames.length} renderer + ` +
        `${truth.archetypeNames.length} archetype excluded)`
      : `${tallyFaults.length} stale tall(ies):\n          ${tallyFaults.join('\n          ')}`,
    'the class that recurred most: 36 / 39 / 40 for one registry, 22 / 25 for one profile, 14 / 15 for what it ' +
      'leaves out, in six documents at once. `src/validate.ts` exports the first two precisely so nobody has to ' +
      'quote them, and the per-kind split comes off a live report — the same array `reportLines` builds the ' +
      'summary a transcript quotes from',
  );

  // --- CUR03: the gate version ----------------------------------------------
  const versionFaults = scan.faults.filter((f) => f.includes('as the current gate'));
  say(
    'CUR03_A_CURRENT_GATE_CLAIM_NAMES_THE_VERSION_GATE_MD_DECLARES',
    versionFaults.length === 0,
    versionFaults.length === 0
      ? `${sitesOf('gate version')} version token(s) on a line asserting currency, all ${truth.gateVersion} — the ` +
        'version docs/GATE.md\'s own header declares'
      : `${versionFaults.length} superseded gate version(s) asserted as current:\n          ` +
        versionFaults.join('\n          '),
    'the bump lands in GATE.md and the sentences that quote it are elsewhere, so a bump repairs them one at a ' +
      'time and forgets one. #359 found three at once and left a fourth; this reads GATE.md\'s header instead. ' +
      'Dated references to a superseded version stay — the trigger is a phrase claiming currency, not the token',
  );

  // --- CUR04: the worked cases ----------------------------------------------
  const workedFaults = scan.faults.filter((f) => f.includes("'s worked case"));
  say(
    'CUR04_A_WORKED_CASE_CELL_NAMES_A_GALLERY_EXAMPLE_THAT_WORKS_THAT_KIND',
    workedFaults.length === 0,
    workedFaults.length === 0
      ? `${sitesOf('worked case')} Worked case cell(s) checked against the gallery's own motion specs; every named ` +
        'example exists and declares the kind of the row it sits in, and no cell is `—` for a kind the gallery works'
      : `${workedFaults.length} Worked case cell(s) out of date:\n          ${workedFaults.join('\n          ')}`,
    'a `—` means "nobody has done this yet", so it goes false the day an example does it — and it did, for the ' +
      'whole gap between gallery/nod landing and #357 telling the two tables about it. The answer is in the ' +
      'gallery\'s motion specs, which is what LS03 reads too',
  );

  // --- CUR05/06: the names and the installed paths ---------------------------
  const namedFaults = scan.faults.filter(
    (f) => f.includes('which the registry does not have') || f.includes('is not in `files`'),
  );
  say(
    'CUR05_AN_ASSERTION_AND_AN_INSTALLED_PATH_A_DOC_NAMES_BOTH_EXIST',
    namedFaults.length === 0,
    namedFaults.length === 0
      ? `${sitesOf('assertion name')} A??_NAME mention(s) all in the registry of ${truth.total} or among the model side's own ` +
        `${MODEL_SIDE_CODES.length - MOVED_ASSERTIONS.length} parse rule(s) a core-entry report prints, and ` +
        `${sitesOf('installed path')} node_modules/${packageName}/ path(s) all in \`files\``
      : `${namedFaults.length} name(s) that resolve to nothing:\n          ${namedFaults.join('\n          ')}`,
    'the cheap half of the same rule, and exhaustive rather than sampled: a renamed assertion leaves every doc ' +
      'that named it pointing at a rule the reader cannot find, and an installed path is the one place PKG02 ' +
      'cannot look, because it is written as plain text rather than as a link',
  );

  // --- CUR06: the scanner against the rows it was built from ----------------
  const probeFaults: string[] = [];
  for (const probe of CURRENCY_RED_FIRST) {
    const stale = emptyScan();
    const staleDoc = readCurrencyDoc('probe.md', 'shipped', probe.stale);
    mergeScan(stale, scanAssertionTallies(staleDoc, truth));
    mergeScan(stale, scanGateVersion(staleDoc, truth));
    mergeScan(stale, scanWorkedCases(staleDoc, truth, root));
    const clean = emptyScan();
    const cleanDoc = readCurrencyDoc('probe.md', 'shipped', probe.clean);
    mergeScan(clean, scanAssertionTallies(cleanDoc, truth));
    mergeScan(clean, scanGateVersion(cleanDoc, truth));
    mergeScan(clean, scanWorkedCases(cleanDoc, truth, root));
    // ⚠️ Against the REPAIRED spelling's own faults, not against zero (issue
    // #506). The two documents differ in one row and are read against the same
    // live truth, so a fault with nothing to do with the stale spelling — a
    // worked case whose command changed, say — stands in both, and the
    // absolute form reads it as this probe's doing and stops testing the probe
    // on exactly the run that matters. The clause below is what pins the
    // baseline to nothing, which is why the subtraction is the identity today
    // and changes what this case measures on no green run.
    if (raisedBy(stale.faults, { was: clean.faults }).length === 0) {
      probeFaults.push(`${probe.row}: the stale spelling was NOT faulted`);
    }
    if (clean.faults.length > 0) {
      probeFaults.push(`${probe.row}: the REPAIRED spelling faulted — ${clean.faults.join('; ')}`);
    }
  }
  // --- CUR08: the counts the CLI's own help prints --------------------------
  //
  // `README.md` states the profile split and this gate holds it there. The HELP
  // stated it too, in a usage string no gate read, and so it kept **20 / 36 /
  // 14** from before `A36`–`A39` landed while the tool ran 25 / 40 / 15 (issue
  // #373). A literal in a usage string is a hand-maintained tally like any
  // other, and the help is the surface an agent meets FIRST.
  //
  // 🚨 The reference is a live report's own PROF lines, not
  // `assertionCountForProfile`. The help calls that function now, so comparing
  // the two would be the code agreeing with itself — the shape of check this
  // repository keeps catching itself writing. A `spine`-profile report reaches
  // every assertion in the registry and names each one it excluded, which
  // yields all three numbers with the counting function nowhere in the path.
  {
    const help = runCli(['--help']).stdout;
    const seen = (re: RegExp): number | null => {
      const m = re.exec(help);
      return m ? Number(m[1]) : null;
    };
    const printedDefault = seen(/THE DEFAULT — (\d+) rules/);
    const printedAll = seen(/all (\d+) rules, opt-in/);
    const printedExtra = seen(/Those extra (\d+) fire on real/);
    // Independent of the counting function, by construction.
    const wantAll = truth.reached;
    const wantExtra = truth.rendererNames.length + truth.archetypeNames.length;
    const wantDefault = wantAll - wantExtra;
    const rows: Array<[string, number | null, number]> = [
      ['THE DEFAULT — N rules', printedDefault, wantDefault],
      ['all N rules, opt-in', printedAll, wantAll],
      ['Those extra N', printedExtra, wantExtra],
    ];
    // A `null` here is a row whose wording moved out from under the pattern,
    // and it counts as WRONG rather than as absent — a scan that stops matching
    // goes silent, which is the one failure a tally gate cannot afford.
    const wrong = rows.filter(([, got, want]) => got !== want);
    say(
      'CUR08_THE_PROFILE_COUNTS_IN_THE_CLI_HELP_ARE_THE_TOOLS_OWN',
      wrong.length === 0 && wantAll > 0 && wantExtra > 0,
      wrong.length === 0
        ? `\`rigc --help\` prints ${printedDefault} / ${printedAll} / ${printedExtra}, and a live spine-profile ` +
          `report reached ${wantAll} assertion(s) and excluded ${truth.rendererNames.length} renderer + ` +
          `${truth.archetypeNames.length} archetype`
        : wrong.map(([row, got, want]) => `"${row}" printed ${got ?? '(no match)'} and the tool has ${want}`).join('; '),
      'the help is the first surface an agent meets and the only one that had no gate, so it kept 20 / 36 / 14 ' +
        'through two assertions landing and a profile split moving (#373)',
    );
  }

  // --- CUR07: the module boundary CLAUDE.md names, against the tree ---------
  //
  // The same defect one surface over, and it is the surface the doctrine cares
  // about most. `CLAUDE.md`'s *Conventions* names the files allowed to link
  // spine-core "because an unnamed exception is how a rule erodes" — and then
  // went stale in exactly that way: `src/deformmeasure.ts` began posing meshes
  // through the runtime (#296, #316) and the sentence still said **Two**
  // (issue #379). Nothing read it, so nothing said so for two weeks.
  //
  // 🔒 The clause that MATTERS is the negative one. `src/compile.ts` staying off
  // the list is what keeps the compiler and the gate from checking each other's
  // assumptions, and until now no test asserted it at all.
  {
    const WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
    // A VALUE import, which is what "links the runtime" means: a type-only
    // import compiles to nothing and cannot pose anything.
    const linkers: string[] = [];
    // Extracted modules cannot depend on the runtime, even through a type.
    const leaves = trackedFiles(root).filter((f) => /^src\/(render|types|core|model|deformsurvey|validate)\/.*\.ts$/.test(f));
    const importsRuntime = (text: string): boolean => specifiersOf(codeOnly(text)).some(({ spec }) =>
      spec === '@esotericsoftware/spine-core' || spec.startsWith('@esotericsoftware/spine-core/'));
    const leaks = leaves.filter((rel) => importsRuntime(readFileSync(join(root, rel), 'utf8')));
    const candidates = ['cli.ts', ...trackedIn(root, 'src', (f) => f.endsWith('.ts'))];
    for (const rel of candidates) {
      const text = readFileSync(join(root, rel), 'utf8');
      const importsIt = [...text.matchAll(/import\s+(type\s+)?\{[^}]*\}\s*from\s*'@esotericsoftware\/spine-core'/g)];
      if (importsIt.some((m) => m[1] === undefined)) linkers.push(rel);
    }
    linkers.sort();

    const claudeMd = readFileSync(join(root, 'CLAUDE.md'), 'utf8');
    // Bullets, so the rule stays ordinary prose rather than becoming a table
    // maintained for a test's benefit.
    const bullet = claudeMd
      .split(/\n- /)
      .map((b) => b.replace(/\s+/g, ' '))
      .find((b) => /files link spine-core/.test(b));
    const stated = bullet === undefined ? [] : [...bullet.matchAll(/`(src\/[\w.]+\.ts|cli\.ts)`/g)].map((m) => m[1]);
    const countWord = bullet?.match(/\*\*(\w+)\*\* files link spine-core/)?.[1]?.toLowerCase();
    // `src/compile.ts` is named in that bullet as a PROHIBITION, not as one of
    // the linkers, so it is the one name the comparison must not read as a
    // claim. Naming it here is naming the invariant, which is the point.
    const FORBIDDEN = 'src/compile.ts';
    const claimed = [...new Set(stated.filter((f) => f !== FORBIDDEN))].sort();

    const faults: string[] = [];
    for (const rel of leaks) faults.push(`${rel} imports the runtime outside its adapter`);
    if (!importsRuntime("import type { Skeleton } from '@esotericsoftware/spine-core';")) faults.push('a planted runtime type import escaped the scan');
    if (bullet === undefined) faults.push('CLAUDE.md has no bullet stating which files link spine-core');
    if (countWord !== WORDS[linkers.length]) {
      faults.push(`the bullet says "${countWord ?? '(none)'}" and the tree has ${linkers.length} (${WORDS[linkers.length] ?? linkers.length})`);
    }
    for (const f of linkers) if (!claimed.includes(f)) faults.push(`${f} links spine-core and the doctrine does not name it`);
    for (const f of claimed) if (!linkers.includes(f)) faults.push(`the doctrine names ${f} as a linker and it does not link spine-core`);
    if (linkers.includes(FORBIDDEN)) faults.push(`🔒 ${FORBIDDEN} LINKS THE RUNTIME — the compiler and the gate must not check each other's assumptions`);

    say(
      'CUR07_THE_FILES_CLAUDE_MD_ALLOWS_TO_LINK_SPINE_CORE_ARE_THE_FILES_THAT_DO',
      faults.length === 0 && linkers.length > 0 && claimed.length > 0,
      faults.length === 0
        ? `${linkers.length} file(s) link the runtime as values — ${linkers.join(', ')} — and the doctrine names ` +
          `exactly those, as "${countWord}". ${FORBIDDEN} is not among them, which is the clause that matters`
        : faults.join('; '),
      'the rule says an unnamed exception is how a rule erodes, and then eroded that way itself (#379): a third ' +
        'file began posing through the runtime and the sentence still said Two. A rule about drift that nothing ' +
        'derives is a comment',
    );
  }

  // --- CUR128: no `Math.hypot` where a length can reach a byte (issue #1377) ---
  //
  // Bun 1.4.2's `Math.hypot` returned 34.27192399143071 on macOS and
  // 34.27192399143072 on Linux for one bit-identical input (rig-c/parts#276),
  // and the probe of #1377 found 1,804 of the gallery's own (dx, dy) pairs on
  // which the two platforms disagree; `Math.sqrt(dx * dx + dy * dy)` agreed on
  // every one, because IEEE 754 requires `*`, `+` and `sqrt` to round correctly
  // and requires nothing of `hypot`. `A18` compiles twice on ONE machine, so it
  // cannot see this. Every call in `src/` became `hypot2` (`src/numeric.ts`).
  //
  // 🔒 The population is read from the tree, not listed: every tracked module
  // under `src/`, every module `src/` imports from outside itself, and the two
  // entries. A module that joins any of those joins the scan. Comments are
  // blanked first, because the tree's own comments name `Math.hypot` to say why
  // it is not used, and a gate that faulted the reason would be deleted.
  {
    const HYPOT = /\bMath\s*(?:\.\s*hypot\b|\[\s*['"`]hypot['"`]\s*\])|\{[^{}]*\bhypot\b[^{}]*\}\s*=\s*Math\b/g;
    const DECLARES = /^(?:export\s+)?(?:default\s+)?(?:async\s+)?(?:function\*?\s+|const\s+|let\s+|class\s+)([A-Za-z_$][\w$]*)/;
    const population = [
      ...trackedFiles(root).filter((rel) => rel.startsWith('src/') && rel.endsWith('.ts')),
      ...modulesSrcReachesOutsideItself(root),
      'cli.ts',
      'cli_core.ts',
      // The rule's one home, named because the plants below write into it.
      'src/numeric.ts',
    ].filter((rel) => existsSync(join(root, rel)));
    const texts = new Map<string, string>([...new Set(population)].sort().map((rel) => [rel, readFileSync(join(root, rel), 'utf8')]));
    /** Each call as `file:line symbol`, the symbol being the top-level declaration it sits in. */
    const hypotCalls = (files: ReadonlyMap<string, string>): string[] => {
      const found: string[] = [];
      for (const [rel, text] of files) {
        // Blanked to the same length line by line, so a line number read off the code is the file's.
        const code = text.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' ')).replace(/\/\/[^\n]*/g, (c) => ' '.repeat(c.length));
        const lines = code.split('\n');
        let symbol = '(top level)';
        lines.forEach((line, i) => {
          const declared = DECLARES.exec(line);
          if (declared !== null) symbol = declared[1];
          for (const m of line.matchAll(HYPOT)) found.push(`${rel}:${i + 1} ${symbol} calls ${m[0].replace(/\s+/g, ' ')}`);
        });
      }
      return found;
    };
    const standing = hypotCalls(texts);
    const edit = (rel: string, from: string, to: string): Map<string, string> | null => {
      const text = texts.get(rel);
      if (text === undefined || text.split(from).length !== 2) return null;
      return new Map(texts).set(rel, text.replace(from, to));
    };
    const reached = modulesSrcReachesOutsideItself(root).find((rel) => rel.startsWith('tools/')) ?? '';
    const plants: Array<{ what: string; files: Map<string, string> | null; at: string; quiet?: boolean }> = [
      {
        what: 'a call inside segmentDistance in src/mesh.ts',
        files: edit('src/mesh.ts', '  return Math.sqrt(dx * dx + dy * dy);\n}', '  return Math.hypot(dx, dy);\n}'),
        at: 'src/mesh.ts:',
      },
      {
        what: 'a call in a module src/ reaches outside itself',
        files: reached === '' ? null : new Map(texts).set(reached, `${texts.get(reached) ?? ''}\nexport const planted = (dx: number, dy: number): number => Math.hypot(dx, dy);\n`),
        at: `${reached}:`,
      },
      {
        what: 'hypot destructured off Math in src/numeric.ts',
        files: new Map(texts).set('src/numeric.ts', `const { hypot } = Math;\n${texts.get('src/numeric.ts') ?? ''}`),
        at: 'src/numeric.ts:',
      },
      {
        what: 'Math.hypot named in a comment and a block comment',
        files: new Map(texts).set('src/numeric.ts', `// Math.hypot(dx, dy)\n/* Math.hypot */\n${texts.get('src/numeric.ts') ?? ''}`),
        at: 'src/numeric.ts:',
        quiet: true,
      },
    ];
    const probes: string[] = [];
    const cases: string[] = [];
    for (const plant of plants) {
      if (plant.files === null) {
        probes.push(`"${plant.what}": the edit found nothing to change, so this plant was never made`);
        continue;
      }
      const raised = raisedBy(hypotCalls(plant.files), { at: plant.at, was: standing });
      if (plant.quiet === true) {
        if (raised.length > 0) probes.push(`"${plant.what}" is not a call and ${raised.length} fault(s) fired: ${raised[0]}`);
        cases.push(`${plant.what} -> quiet`);
        continue;
      }
      if (raised.length === 0) probes.push(`"${plant.what}" was planted and this gate did not fire`);
      cases.push(`${plant.what} -> ${raised.join('; ')}`);
    }
    const scanned = [...texts.keys()];
    const outside = scanned.filter((rel) => !rel.startsWith('src/'));
    const held = standing.length === 0 && probes.length === 0 && texts.has('src/numeric.ts') && reached !== '';
    say(
      'CUR128_NO_MATH_HYPOT_IN_SRC_OR_WHAT_IT_IMPORTS_SO_A_LENGTH_HAS_ONE_ANSWER_ON_EVERY_PLATFORM',
      held,
      probeDetail(
        held,
        [
          ...standing.map((call) => `${call} — use hypot2 from src/numeric.ts, whose bits are the same on every platform`),
          ...probes,
          ...(texts.has('src/numeric.ts') ? [] : ['src/numeric.ts is not tracked or not read, so the one home of the rule is missing']),
          ...(reached === '' ? ['src/ reaches no module under tools/, so the plant outside src/ was never made'] : []),
        ],
        `${scanned.length} module(s) scanned with comments blanked — every tracked one under src/ and ${outside.join(', ')} — ` +
          `and none calls Math.hypot; over ${cases.length} plant(s): ${cases.join('; ')}`,
      ),
      'issue #1377: Math.hypot is not required to round correctly and Bun 1.4.2 rounds it differently on macOS and Linux ' +
        '(rig-c/parts#276); A18 compares two compiles on one machine and cannot see a byte that moves between two',
    );
  }

  say(
    'CUR06_THE_SCANNER_STILL_FAULTS_THE_ROWS_THIS_GATE_WAS_BUILT_FROM',
    probeFaults.length === 0 && CURRENCY_RED_FIRST.length >= 11,
    probeFaults.length === 0
      ? `${CURRENCY_RED_FIRST.length} row(s) from #357, #359 and this tree, each faulted in its stale spelling and ` +
        'clean in its repaired one'
      : `${probeFaults.length} of ${CURRENCY_RED_FIRST.length} row(s) no longer behave:\n          ` +
        probeFaults.join('\n          '),
    'a scan is a vocabulary of forms and a form that stops matching goes silent, not red. CUR01\'s floors catch a ' +
      'form that stops matching the TREE; this catches one that stops matching the DEFECT. Both directions are ' +
      'required, because a form loose enough to fault the repair is not a gate either',
  );

  // --- CUR09: the marker a reader can see (issue #444) ----------------------
  //
  // 🔒 The whole of this case is the one-string rule, held to on the surface
  // CUR01 depends on. The escape hatch used to be an HTML comment, so the one
  // page in this tree whose figures are deliberately NOT kept current showed a
  // reader nothing at all — the claim on the page and the machinery that exempts
  // it were two different objects, one of them invisible. #442 settled the shape
  // for the gallery's two markers and this is the same argument on the third.
  //
  // Every probe goes through `readCurrencyDoc` rather than through a copy of its
  // rule, so a change to the parser reaches them; and every one is two-sided,
  // because a reader that declared nothing would satisfy every refusal below on
  // its own — the shape `ERT05` exists for.
  {
    const at = (body: string[]): CurrencyDoc => readCurrencyDoc('probe.md', 'landing', body.join('\n'));
    const dated = (line: string): CurrencyDoc => at(['# probe', '', 'Research note, 2026-08-22.', '', line]);
    const RETIRED_COMMENT = '<!-- currency: dated-record -->';
    const nearMiss = `${DATED_RECORD_LEAD} a page that has not been re-measured.`;
    const belowHeader = at(['# probe', 'Research note, 2026-08-22.', ...Array(CURRENCY_HEADER_LINES).fill(''), DATED_RECORD_MARKER]);
    const undated = at(['# probe', '', DATED_RECORD_MARKER]);
    const shown = docs.filter((doc) => doc.dated && doc.raw.slice(0, CURRENCY_HEADER_LINES).includes(DATED_RECORD_MARKER));
    const inProse = docs.filter(
      (doc) => doc.dated && doc.prose.slice(0, CURRENCY_HEADER_LINES).includes(DATED_RECORD_MARKER),
    );
    const probes = [
      // ① the form that parses is the sentence, and it is not also a near miss.
      ...(dated(DATED_RECORD_MARKER).dated ? [] : ['the marker sentence did not declare a dated record']),
      ...(dated(DATED_RECORD_MARKER).misdeclared === null ? [] : ['the marker sentence was reported as a near miss too']),
      // ② exactly one form. The comment it replaced is retired, not deprecated,
      //    and a sentence hidden inside a comment is the same defect returning.
      ...(dated(RETIRED_COMMENT).dated ? ['the retired HTML comment still declares a dated record'] : []),
      ...(dated(RETIRED_COMMENT).misdeclared === null ? [] : ['the retired comment was reported as a near miss rather than as nothing']),
      ...(dated(`<!-- ${DATED_RECORD_MARKER} -->`).dated
        ? ['the marker declared a dated record from inside an HTML comment, where no reader would see it']
        : []),
      // ③ a near miss is a FAULT by name, never silence: an author who opened
      //    with the lead meant to take the escape hatch.
      ...(dated(nearMiss).misdeclared === nearMiss ? [] : ['a line opening with the lead and then not the sentence was not reported as a near miss']),
      ...(dated(nearMiss).dated ? ['a line opening with the lead and then not the sentence declared a dated record anyway'] : []),
      ...(dated(DATED_RECORD_LEAD).misdeclared === DATED_RECORD_LEAD ? [] : ['the lead with nothing after it was not reported as a near miss']),
      // ④ the header bound, both ways.
      ...(belowHeader.dated ? [`the marker declared a dated record from below the ${CURRENCY_HEADER_LINES}-line header bound`] : []),
      // ⑤ the ISO-date clause CUR01 refuses on, seen to reach the state it refuses.
      ...(undated.dated && undated.headerDate === null ? [] : ['a marked page with no ISO date in its header did not reach the state CUR01 refuses']),
      ...(dated(DATED_RECORD_MARKER).headerDate === null ? ['a marked page WITH an ISO date in its header read as having none'] : []),
      // ⑥ and the tree itself: the string is in the file, on a line that renders.
      //    The floor is a probe rather than a bare conjunct in the verdict, because
      //    a case whose detail says everything is fine while the gutter says FAIL
      //    names nothing — measured by running the mutant, which printed exactly that.
      ...(marked.length >= 1
        ? []
        : ['no document in the tree carries the marker, so every clause above was checked against synthetic text only']),
      ...(shown.length === marked.length ? [] : ['a document declared a dated record without carrying the sentence verbatim']),
      ...(inProse.length === marked.length ? [] : ['the marker line does not survive into the running text, so a reader does not see it']),
    ];
    say(
      'CUR09_THE_DATED_RECORD_MARKER_IS_THE_SENTENCE_THE_PAGE_SHOWS',
      probes.length === 0,
      probes.length === 0
        ? `the sentence parses and the retired comment does not; a line that opens with the lead and then is not ` +
          `the sentence is reported by name rather than read as undeclared, and so is the lead alone; the same ` +
          `sentence inside an HTML comment or below the ${CURRENCY_HEADER_LINES}-line header bound declares ` +
          `nothing; a marked page with no ISO date reaches the state CUR01 refuses and one with a date does ` +
          `not; and all ${marked.length} marked document(s) carry the sentence verbatim, on a line the running ` +
          'text keeps'
        : probes.join('\n          '),
      'the marker is the only thing on the page that says how the claim is kept true, so hiding it in a comment ' +
        'left the reader with a claim and no provenance while the machinery sat one layer down — #442 exactly, ' +
        'one suite over. What this case has to prove is that making it visible did not buy a second accepted ' +
        'spelling: the retired comment declares nothing, and the sentence wrapped back into a comment declares ' +
        'nothing either. The near-miss clauses are the other half, because the worst outcome is not a malformed ' +
        'marker but a malformed marker read as a page that never asked to be exempt',
    );
  }
}
