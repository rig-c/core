import { overlayFixture } from '../../../fixtures/public.ts';
import { validateEmittedText } from '../../../src/assertions/emitted/index.ts';
import { validateModel } from '../../../src/assertions/model/index.ts';
import { compile } from '../../../src/compile.ts';
import { modelDocument } from '../../../src/model.ts';
import { ASSERTION_NAMES, assertionCountForProfile } from '../../../src/validate.ts';
import { CURRENCY_HEADER_LINES, linesOutsideFences, literalPattern } from '../../support/doc-text.ts';
import { optsForFixture } from '../../support/legacy-fixtures.ts';
import { gateTextsOf } from '../../support/model-probes.ts';
import { relativeLinks } from '../../support/package-paths.ts';
import { validate } from '../../support/supplier-journal.ts';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

// ---------------------------------------------------------------------------
// the currency gate — a doc's claims ABOUT THE TOOL derive from the tool
// (issue #360)
// ---------------------------------------------------------------------------
//
// ⭐ **Why this suite exists.** Docs/record drift is the one defect class in this
// repository that keeps recurring and is found only when somebody deliberately
// audits: assertion tallies stated as 36 / 39 / 40 while the registry held 40, a
// superseded gate version in three places at once, `Worked case:` cells left at
// `—` for weeks after the case shipped. Every instance had the same shape — a
// number the tool knows, copied by hand into prose, and then not copied again.
//
// The mechanism follows the four working precedents in this file rather than
// inventing one: PKG02 derives the shipped set from `files`, CLI10/11 derive the
// flag contract from `--help`, LS03 derives a sampling verdict from the gallery's
// own motion specs, GM00 derives its table from the closed forms. **Derive, never
// enumerate.** So the values here come from `src/validate.ts`, from a live
// `validate()` report, from `docs/GATE.md`'s own header, from the gallery's
// motion specs and from the filesystem — and the docs are SCANNED for what they
// state, rather than a list of known claims being kept up to date beside them.
//
// 🚨 **The hard half was false positives, and it was settled by measurement
// rather than by taste.** A first pass matched a number near any of the
// registry's nouns; over these sixteen documents it produced 90-odd sites, most
// of them noise ("*one* rule", "the h*onesty* rule", `§4.2 Assertions`,
// `rigc: 13 assertion(s) failed`, "all 86 compared sets"). Three structural rules
// cut that to the claims, and each is a rule about MARKUP rather than about
// English:
//
//   1. **Fenced code and inline code spans are not prose.** A number inside them
//      is quoted tool output or a path, not a claim — the same skip `PKG02`'s
//      link reader already makes. The ONE limb that deliberately reads inside a
//      fence is the report-summary limb, and it is safe there precisely because
//      it matches `reportLines`'s own format string, which nothing else writes.
//   2. **A digit run preceded by `#`, `§`, `.` or a word character is a
//      reference, not a tally** — issue numbers, section numbers, `A20`.
//   3. **The two loose forms ("the other N") are gated on the line naming the
//      profile split.** Without the gate, "the other 309", "the other 7 reach it"
//      and "all 86 compared sets" all read as tallies. `all N` was tried under
//      the same gate and DROPPED: `--profile` appears on lines about sweeps too,
//      and it faulted twice on LADDER. What that costs is naming — a stale `all
//      39` is still refused by the registry limb one clause over — and what it
//      buys is a gate with no false positive in the tree.
//
// 📌 **The escape hatch is one marker and it is deliberately blunt.** A document
// whose statements are a dated snapshot rather than current state declares it in
// its own header, in one sentence the page SHOWS its reader — `DATED_RECORD_MARKER`
// below, which is where it is written and the only place it is written — and the
// whole file drops out of the scan. One document takes it today,
// `docs/SURVEY_2026-08-22.md`. CUR01 refuses a marker that does not sit beside an ISO
// date, refuses one on `README.md`, refuses a line that opens with the marker's
// lead and is then not the sentence, and floors the marked set at one so a marker
// that has stopped matching goes red rather than quiet. A line-level escape was
// designed and then **not shipped**: no line in the tree needed one, and an
// untested way to silence the gate is worse than no way.
//
// ⚠️ One document takes the marker today and CUR01 prints the marked set rather
// than capping it, so a second one would appear in that line and nothing would go
// red. That is a gap this comment records rather than closes: how many documents
// may be exempt is a decision and not a measurement.
//
// ⭐ **It was an HTML comment until issue #444**, and that was the same defect the
// gallery's two markers had (#442): it rendered to nothing, so the one page in
// this tree whose figures are deliberately NOT kept current carried no visible
// sign of it, while the machinery that knows sat one layer down. The line a
// reader reads IS the line this scanner parses — never a comment for the machine
// beside a sentence for the reader, which would be two copies of one fact
// installed by the gate against two copies of one fact. ⛔ The comment form is
// retired rather than deprecated, and the paragraph that had to explain it beside
// it went with it: a marker nobody can read needs a decoder, and one that renders
// does not.
//
// ⚠️ **What this gate does NOT read, stated so the next reader does not assume
// it does.** Recorded figures (`5.5550 px`, `1.0801×`, `0 of 124`) — their source
// is a bench run over a stored candidate, which is out of a self-contained
// selftest's reach, and LADDER's per-attempt records are dated by construction.
// Prose claims with no token in them (a provenance sentence, "not in the npm
// package"). Per-run report tallies (`26 PASS / 13 SKIP`) — those are per
// skeleton, so no registry number is the right answer for them. And phrasings
// outside the forms below: the per-form floor in CUR01 is what makes a form that
// has stopped matching loud instead of silent.

/** One doc on the reader's path, with its prose separated from its markup. */
export interface CurrencyDoc {
  path: string;
  /**
   * How it reaches a reader: inside the npm package, one hop off the landing
   * page, or the doctrine — which neither of those reaches and which is named
   * here instead (`CURRENCY_DOCTRINE`).
   */
  tier: 'shipped' | 'landing' | 'doctrine';
  /** Every line, verbatim. Transcripts and code live here and only here. */
  raw: string[];
  /**
   * The same lines with fenced blocks replaced by `null` and inline code spans
   * blanked to spaces of equal length — so column offsets still line up with
   * `raw`, and a claim is only ever read out of running text.
   */
  prose: (string | null)[];
  /** Declared a dated snapshot by `DATED_RECORD_MARKER` in its header. */
  dated: boolean;
  /** A header line that opens with the marker's lead and is then not the marker, verbatim. */
  misdeclared: string | null;
  /** The ISO date its header carries, if any — a `dated` marker without one is refused. */
  headerDate: string | null;
}

/**
 * The sentence a dated record shows its reader, which is the string this scan
 * matches — one string, as in #442, never a comment beside a sentence.
 *
 * The lead is what makes a line a marker AT ALL; the rest is fixed. So a line that
 * opens with the lead and then says something else is an author who meant to
 * declare a dated record and mis-spelled it, and CUR01 faults on it by name rather
 * than reading the file as undeclared — the one outcome that would be worse than
 * having no marker, because it is the escape hatch silently not taken on the one
 * document whose figures are known to be stale.
 *
 * ⚠️ There is deliberately no field in it, and the date is deliberately NOT one.
 * The page already carries its date in its own prose, so interpolating it here
 * would be a second copy of exactly the kind this scan exists to refuse; the
 * marker points at that date instead, and the ISO-date clause below goes on
 * requiring it to be there.
 */
export const DATED_RECORD_LEAD = '**A dated record:**';
const DATED_RECORD_REST =
  ' what this page states was measured on the date it carries and is not kept current, so the ' +
  "selftest's currency gate leaves its figures alone.";
export const DATED_RECORD_MARKER = `${DATED_RECORD_LEAD}${DATED_RECORD_REST}`;
/** The lead, and whatever an author put after it — which has to be `DATED_RECORD_REST` and nothing else. */
const DATED_RECORD_LINE = new RegExp(`^${literalPattern(DATED_RECORD_LEAD)}(.*?)[ \\t]*$`);



/**
 * The criterion for a file being TEXT, spelled once: its whole content decodes
 * as UTF-8. Not a list, not an extension, not `.gitattributes` — `CUR11`'s
 * header carries the measurement that rejected each of those.
 */
export function readsAsText(bytes: Uint8Array): boolean {
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return true;
  } catch {
    return false;
  }
}

export function readCurrencyDoc(path: string, tier: CurrencyDoc['tier'], text: string): CurrencyDoc {
  const raw = text.split('\n');
  const prose = linesOutsideFences(raw).map((line) =>
    line === null ? null : line.replace(/(`+)(?:(?!\1)[\s\S])*?\1/g, (span) => ' '.repeat(span.length)),
  );
  const header = raw.slice(0, CURRENCY_HEADER_LINES);
  const date = /\b(\d{4}-\d{2}-\d{2})\b/.exec(header.join('\n'));
  let dated = false;
  let misdeclared: string | null = null;
  for (const line of header) {
    const opened = DATED_RECORD_LINE.exec(line);
    if (opened === null) continue;
    if (opened[1] === DATED_RECORD_REST) dated = true;
    else if (misdeclared === null) misdeclared = line;
  }
  return {
    path,
    tier,
    raw,
    prose,
    dated,
    misdeclared,
    headerDate: date === null ? null : date[1],
  };
}

/**
 * The one document neither derived tier can reach, and the one this scan most
 * needs (issue #677).
 *
 * `CLAUDE.md` is not in `files` and the README linked it nowhere, so for the whole
 * life of this gate the document that most insists a claim be derived was the one
 * document whose own figures were kept by hand — and one of them had gone stale
 * (`CLAUDE.md`'s halves clause, stating 6 identity controls and 9 measures over a
 * suite the run prints 22 case lines for).
 *
 * 🔑 **Named here rather than reached through a link.** README now carries one, so
 * the landing tier would find it — and that is exactly why the name is written
 * here as well: a tier that depends on a link puts the doctrine back out of the
 * scan the day somebody rearranges the front page, silently, which is the shape
 * of failure this whole suite exists to refuse. The tier is set before the README
 * pass so the link can be added or dropped without moving what this scan reads.
 */
export const CURRENCY_DOCTRINE = 'CLAUDE.md';

/**
 * The documents a reader actually reads, derived in two tiers plus one name.
 *
 * **shipped** is what npm installs — the `files` allowlist expanded, plus the
 * three files npm ships whatever the allowlist says. **landing** is what the
 * README sends a reader to in one hop, which is how `docs/BENCHMARK.md`,
 * `docs/LADDER.md` and `docs/GATE.md` are read even though none of them is in the
 * package. Both halves are derived: the second reads README's own links, absolute
 * `github.com/rig-c/core/blob/main/…` ones included, because #332 established
 * that a link OUT of the package to repository material is spelled absolute — so
 * a scan that read only relative links would find none of the landing set. The
 * third is **doctrine**, one file, spelled at `CURRENCY_DOCTRINE` above; a run in
 * which it is missing is a `CUR01` fault rather than a throw.
 */
export function currencyDocs(root: string, shipped: Set<string>): CurrencyDoc[] {
  const found = new Map<string, CurrencyDoc['tier']>();
  for (const file of shipped) if (file.endsWith('.md')) found.set(file, 'shipped');
  if (existsSync(join(root, CURRENCY_DOCTRINE))) found.set(CURRENCY_DOCTRINE, 'doctrine');
  const readme = readFileSync(join(root, 'README.md'), 'utf8');
  const targets = [
    ...[...readme.matchAll(/https:\/\/github\.com\/rig-c\/core\/(?:blob|tree)\/main\/([A-Za-z\d_./-]+)/g)].map(
      (m) => m[1],
    ),
    ...relativeLinks(root, 'README.md')
      .map((link) => link.resolved)
      .filter((path): path is string => path !== null),
  ];
  for (const target of targets) {
    if (!target.endsWith('.md') || found.has(target) || !existsSync(join(root, target))) continue;
    found.set(target, 'landing');
  }
  return [...found]
    .sort((a, b) => (a[0] < b[0] ? -1 : 1))
    .map(([path, tier]) => readCurrencyDoc(path, tier, readFileSync(join(root, path), 'utf8')));
}

/** Everything the tool itself answers, so no number below is written by hand. */
export interface CurrencyTruth {
  /** `ASSERTION_NAMES.length` — the registry. */
  total: number;
  /** `assertionCountForProfile('spine')` — the validity rules. */
  spine: number;
  /** The rest: what `--profile spine` leaves out. */
  excluded: number;
  /** The `renderer` half of that, read off a live report rather than off a table. */
  rendererNames: string[];
  /** The `archetype` half. `A39` joined it after `docs/INGEST.md` wrote its roster down. */
  archetypeNames: string[];
  /** How many assertions the live report actually reached — the floor for the two above. */
  reached: number;
  /**
   * The core entry's report over the same fixture (issue #1183), counted off the
   * two halves `cli_core.ts build` prints — the model side's report and the
   * emitted text's — the way its own summary counts them: every code with a row.
   */
  core: {
    /** The summary's `<N>`: every code either half printed a row for. */
    total: number;
    /** The rules the model side ran — its last line's first figure. */
    modelSide: number;
    /** The registry's assertions among them (`MOVED_ASSERTIONS`). */
    moved: number;
    /** The round trip's rules restated over the emitted text and run there — the A00 SKIP left out, as the last line leaves it out. */
    restated: number;
    /** Every code the core report printed, sorted. */
    codes: string[];
  };
  /** `docs/GATE.md`'s own header, e.g. `v2.4`. */
  gateVersion: string | null;
  /** kind → the gallery examples whose motion spec declares it. */
  galleryKinds: Map<string, string[]>;
}

/**
 * Read the tool for every number this suite compares against.
 *
 * ⭐ The per-kind counts come from a **live `validate()` report** rather than from
 * an exported table, for two reasons. It needs no new export — and more to the
 * point, `reportLines` derives the summary a doc quotes from exactly this array,
 * so the check and the claim are reading the same thing. `reached` is the floor:
 * profile exclusion is decided by kind before an assertion's body runs, so the
 * split is the registry's split *provided every assertion was reached at all*.
 */
export function currencyTruth(root: string): CurrencyTruth {
  const fixture = overlayFixture();
  const built = compile(optsForFixture(fixture));
  const report = validate({
    skeletonText: built.skeletonText,
    atlasText: built.atlasText,
    atlasDir: fixture.outDir,
    declaredDurations: built.declaredDurations,
    rig: built.rig,
    modelText: modelDocument(built.model, built.skeletonText, built.atlasText),
    reEmit: gateTextsOf(built),
    profile: 'spine',
  });
  const reached = new Set([
    ...report.passed,
    ...report.skipped.map((s) => s.assertion),
    ...report.failures.map((f) => f.assertion),
    ...report.profileSkipped.map((p) => p.assertion),
  ]);
  // The core entry's two halves over the same build, as `MODEL_AND_TEXT_GATE` runs them.
  const coreModelText = modelDocument(built.model, built.skeletonText, built.atlasText);
  const codesOf = (r: { passed: string[]; failures: Array<{ assertion: string }>; skipped: Array<{ assertion: string }>; profileSkipped: Array<{ assertion: string }> }): Set<string> =>
    new Set([...r.passed, ...r.failures.map((f) => f.assertion), ...r.skipped.map((s) => s.assertion), ...r.profileSkipped.map((p) => p.assertion)]);
  const coreModel = codesOf(validateModel({ modelText: coreModelText, atlasDir: fixture.outDir, profile: 'spine' }));
  const coreText = validateEmittedText({ skeletonText: built.skeletonText, atlasText: built.atlasText, modelText: coreModelText, reEmit: gateTextsOf(built), profile: 'spine' });
  const coreTextCodes = codesOf(coreText);
  const notRunHere = coreText.skipped.filter((s) => s.assertion === 'A00_ROUNDTRIP_PARSE').length;
  const coreCodes = [...new Set([...coreModel, ...coreTextCodes])].sort();
  const gate = /^Current version: \*\*gate (v\d+(?:\.\d+)*)\*\*/m.exec(
    existsSync(join(root, 'docs/GATE.md')) ? readFileSync(join(root, 'docs/GATE.md'), 'utf8') : '',
  );
  const galleryKinds = new Map<string, string[]>();
  const galleryRoot = join(root, 'gallery');
  if (existsSync(galleryRoot)) {
    for (const name of readdirSync(galleryRoot).sort()) {
      const motion = join(galleryRoot, name, 'motion.json');
      if (!existsSync(motion)) continue;
      const kinds = new Set<string>();
      // Both namespaces at once: a track's `derive` and a deform key's
      // `transform` name their models out of one vocabulary, and the two
      // AUTHORING tables that carry a Worked case column are one of each. The
      // union is deliberately permissive on WHICH of the two an example uses —
      // what it is exact about is whether any example works that kind at all,
      // which is the question a `—` cell answers wrongly.
      const walk = (node: unknown): void => {
        if (Array.isArray(node)) {
          for (const item of node) walk(item);
          return;
        }
        if (node === null || typeof node !== 'object') return;
        for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
          if ((key === 'derive' || key === 'transform') && value !== null && typeof value === 'object') {
            const kind = (value as { kind?: unknown }).kind;
            if (typeof kind === 'string') kinds.add(kind);
          }
          walk(value);
        }
      };
      walk(JSON.parse(readFileSync(motion, 'utf8')) as unknown);
      for (const kind of kinds) {
        galleryKinds.set(kind, [...(galleryKinds.get(kind) ?? []), `gallery/${name}`].sort());
      }
    }
  }
  return {
    total: ASSERTION_NAMES.length,
    spine: assertionCountForProfile('spine'),
    excluded: ASSERTION_NAMES.length - assertionCountForProfile('spine'),
    rendererNames: report.profileSkipped.filter((p) => p.kind === 'renderer').map((p) => p.assertion).sort(),
    archetypeNames: report.profileSkipped.filter((p) => p.kind === 'archetype').map((p) => p.assertion).sort(),
    reached: reached.size,
    core: {
      total: coreCodes.length,
      modelSide: coreModel.size,
      moved: [...coreModel].filter((code) => ASSERTION_NAMES.includes(code)).length,
      restated: coreTextCodes.size - notRunHere,
      codes: coreCodes,
    },
    gateVersion: gate === null ? null : gate[1],
    galleryKinds,
  };
}
