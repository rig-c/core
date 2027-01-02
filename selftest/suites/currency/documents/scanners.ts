import { roundTripOnlyCodes } from '../../../../src/assertions/emitted/index.ts';
import { ASSERTION_KIND } from '../../../../src/assertions/kinds.ts';
import { MODEL_SIDE_CODES, MOVED_ASSERTIONS } from '../../../../src/assertions/model/index.ts';
import { ASSERTION_NAMES, VALIDATE_PROFILES, assertionCountForProfile } from '../../../../src/validate.ts';
import { literalPattern } from '../../../support/doc-text.ts';
import { installedPathPattern } from '../../../support/package-paths.ts';
import { type CurrencyDoc, type CurrencyTruth } from '../readers.ts';
import { existsSync } from 'node:fs';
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

export function emptyScan(): CurrencyScan {
  return { faults: [], sites: new Map() };
}

export function mergeScan(into: CurrencyScan, from: CurrencyScan): void {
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
export function scanGateVersion(doc: CurrencyDoc, truth: CurrencyTruth): CurrencyScan {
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
export function scanWorkedCases(doc: CurrencyDoc, truth: CurrencyTruth, root: string): CurrencyScan {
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
export function scanNamedThings(doc: CurrencyDoc, shipsToo: (path: string) => boolean, packageName: string): CurrencyScan {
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
export const CURRENCY_RED_FIRST: Array<{ row: string; stale: string; clean: string }> = [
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
