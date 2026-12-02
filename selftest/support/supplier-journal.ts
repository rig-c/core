import { realpathSync } from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { SYSTEM_TEMP, harnessTemp } from './harness-temp.ts';
import { modelDocument, spineFileSha256, pagesOfAtlas } from '../../src/model.ts';
import { type CompileResult } from '../../src/types.ts';
import {
  reportLines,
  runtimeFacts,
  validate as validateOverSpine,
  type ValidateInput,
  type ValidateReport,
} from '../../src/validate.ts';
import {
  MOVED_ASSERTIONS,
  validateModel,
  type ModelReport,
  type ModelSupply,
} from '../../src/assertions/model/index.ts';
import { A00_MODEL_READ, A00_MODEL_REGIONS_ON_PAGES } from '../../src/assertions/model/parse.ts';
import { modelSkinEntries } from '../../src/assertions/model/skin_entries.ts';
import {
  walkSpelling,
  compareFactFamilies,
  documentDurations,
  documentRig,
  FACT_CUTS,
  modelGivenOf,
  type FactCut,
  type FamilyTally,
  sumPosedTallies,
  coreRefusalOf,
} from '../../tools/verdict_gate.ts';
import { type DeclaredValue } from '../../src/assertions/model/declared.ts';
import { modelRegionJoinsWith, type SlotKeyWalk } from '../../src/assertions/model/region_joins.ts';
import { rigFactsDerivationsOf, sumTallies, type DerivationTally } from '../../tools/rig_facts.ts';
import { readModel } from '../../src/core/index.ts';

// ---------------------------------------------------------------------------
// the supplier check — every `validate` call is also a test of the model side (issue #1025)
// ---------------------------------------------------------------------------
//
// Step 4c of #380 writes each assertion once, against facts that two suppliers
// give it: spine-core's loaded objects (`validate()`) and the model document
// with rigc's core (`validateModel`). The gate is that the two print the same
// lines, in three populations, and the second and third are held HERE, on the
// calls this file already makes, so every existing mutant is a test of both
// suppliers without being rewritten:
//
//   * a call whose pair is the model's own output — the document's
//     `spine.sha256` is the skeleton's digest and its `pages` are the atlas's
//     — has the model side run beside it, and every moved assertion's lines
//     must be the same on both sides. A difference is a fault named by the case
//     the call was made for (the next case line printed, as `RunTally` reads
//     it), and the figures are counted off the run (`VF02`).
//   * a call whose pair was edited after the model was written — an after-emit
//     mutant — that FAILS a moved assertion must carry a twin: the same
//     wrongness forged into the model, handed to `validate` beside the call
//     (`validate(input, twin)`, or a `Mutant` row's `twin`), whose outcome the
//     run records as the identical line or the reader refusing the forged
//     document by the same object's name; or a stated reason no model field
//     can carry it (`encodingOnly`). One with neither is a fault (`VF03`). The
//     twin travels with the call rather than with the case because one case
//     can make several breaks (`S88` makes four), and a later cut declares one
//     by adding an argument where the break is made — the harness is not
//     touched.
//
// A call with no model in hand is counted and, where it fires a moved
// assertion on a file rigc wrote (no editor `hash` in its header), named: a
// firing nobody threaded a model to is a mutant neither population can see.

/** What a record's case reads until the case line that follows the call is printed. */
const UNNAMED_CASE = '(no case line followed the call)';

/**
 * What a twin is: the forge, applied to the call's model document in place, or
 * why no model can carry the wrongness. The forge is handed the call's two
 * texts as well (cut 4c-1): an edit to the ATLAS reaches the model through the
 * one derivation its `pages` section has (`ATLAS_EDIT_TWIN`), and a forge that
 * has to size something by the stage reads the stage the call's pair states —
 * the value the model side is given, not one the document holds.
 */
type SingleTwin = { forge: (doc: Record<string, unknown>, call: { skeletonText: string; atlasText: string }) => void } | { encodingOnly: string };
/**
 * A twin, or — where one break fails two moved assertions whose wrongness no
 * single document can carry at once — a twin per code (issue #1025, cut 4c-5:
 * `T16`'s empty ik key array is A34's, which the reader refuses by the
 * animation's name, and the timeline the runtime then never builds is A47's,
 * which a document carries by leaving the timeline out). A code the map does
 * not name has no twin.
 */
type ModelTwin = SingleTwin | { byCode: Readonly<Record<string, SingleTwin>> };

/** One recorded twin outcome. */
interface TwinOutcome {
  case: string;
  code: string;
  outcome: 'identical' | 'refused by name' | 'encoding-only' | 'not reproduced' | 'no twin';
  detail: string;
}

/** The codes of the moved assertions, the ones the two sides are held to. */
const MOVED_CODES: readonly string[] = MOVED_ASSERTIONS.map((m) => m.code);

/** A report line's code, as `caseName` reads a case line's name. */
const lineCode = (line: string): string | null => /^ {2}(?:PASS|SKIP|PROF|FAIL) {2}([A-Z0-9_]+)/.exec(line)?.[1] ?? null;

/** One code's lines in a report, as `reportLines` prints them. */
function linesOfCode(report: ValidateReport | ModelReport, code: string): string[] {
  return reportLines(report as ValidateReport).filter((line) => lineCode(line) === code);
}

/** Whether a report's parse refused its input: A00 on the runtime's side, either model-side rule on the model's. */
const spineRefused = (report: ValidateReport): boolean => report.failures.some((f) => f.assertion === 'A00_ROUNDTRIP_PARSE');
const modelRefused = (report: ModelReport): boolean => report.failures.some((f) => f.assertion === A00_MODEL_READ || f.assertion === A00_MODEL_REGIONS_ON_PAGES);

/** Whether `modelText` was written beside exactly this pair: its digest names the skeleton and its pages are the atlas's. */
function modelIsOfPair(modelText: string, skeletonText: string, atlasText: string): boolean {
  let doc: unknown;
  try {
    doc = JSON.parse(modelText);
  } catch {
    return false;
  }
  if (typeof doc !== 'object' || doc === null) return false;
  const stated = doc as { spine?: { sha256?: unknown }; pages?: unknown };
  if (stated.spine?.sha256 !== spineFileSha256(skeletonText)) return false;
  try {
    return JSON.stringify(pagesOfAtlas(atlasText)) === JSON.stringify(stated.pages);
  } catch {
    return false;
  }
}

/** What a sentinel plant throws, so the rules that read a declaration can be read off the lines they print (`declarationReaders`). */
const DECLARATION_SENTINEL = 'the selftest asked who reads this declaration';

/**
 * The moved assertions that read `what` on this call, read off the model
 * side's own run rather than listed: the supplier of that declaration planted
 * to throw a sentinel, and every code whose lines carry it (issue #1054). A
 * hand-kept list of the rules that read the rig info is how a rule moved over
 * it would go uncompared without anyone seeing.
 */
function declarationReaders(input: Parameters<typeof validateModel>[0], what: DeclaredValue): string[] {
  const sentinel = (): never => {
    throw new Error(DECLARATION_SENTINEL);
  };
  const report = validateModel(input, what === 'rig' ? { rigInfo: sentinel } : { declaredDurations: sentinel });
  return MOVED_CODES.filter((code) => linesOfCode(report, code).some((line) => line.includes(DECLARATION_SENTINEL)));
}

/**
 * The two sides over one call, compared: per moved assertion, the lines each
 * printed and whether they are the same, and the stats the model side set
 * against the runtime's. `supply` plants a model supplier (`VF04`); the
 * harness passes none.
 *
 * A call that withholds from `validate()` a declaration the document states
 * (`modelInputOf`'s `withheld`: a bare directory's missing rig info, or no
 * motion spec) asks the runtime a question the model side has no way to be
 * asked — the document states both on every spec (issue #1054) — so the rules
 * that read it are left out of that call's comparison, by name, and counted
 * (`excluded`); every other rule is compared as on any call.
 */
function compareSuppliers(input: ValidateInput, spine: ValidateReport, modelText: string, supply?: Partial<ModelSupply>): {
  model: ModelReport;
  refused: { spine: boolean; model: boolean };
  differing: Array<{ code: string; spine: string[]; model: string[] }>;
  lines: number;
  /** Lines of the rules that run before the parse (`beforeTheParse`), compared where both parses refused and the reader read the document. */
  beforeParseLines: number;
  /** The rules left out of this call's comparison because the call withheld a declaration they read, and what it withheld. */
  excluded: { withheld: DeclaredValue[]; codes: string[] };
} {
  const { input: modelInput, withheld } = modelInputAndWithheld(input, modelText);
  const model = validateModel(modelInput, supply);
  const refused = { spine: spineRefused(spine), model: modelRefused(model) };
  const excludedCodes = new Set(model.passed.includes(A00_MODEL_READ) ? withheld.flatMap((what) => declarationReaders(modelInput, what)) : []);
  const excluded = { withheld, codes: MOVED_CODES.filter((code) => excludedCodes.has(code)) };
  const differing: Array<{ code: string; spine: string[]; model: string[] }> = [];
  let lines = 0;
  let beforeParseLines = 0;
  if (refused.spine || refused.model) {
    // A rule both sides run before their parse (A08, issue #589) printed its lines on both, so they are compared even here (cut 4c-1).
    if (refused.spine && refused.model && model.passed.includes(A00_MODEL_READ)) {
      for (const { code } of MOVED_ASSERTIONS.filter((m) => m.beforeTheParse === true && !excludedCodes.has(m.code))) {
        const a = linesOfCode(spine, code);
        const b = linesOfCode(model, code);
        beforeParseLines += a.length;
        if (a.join('\n') !== b.join('\n')) differing.push({ code, spine: a, model: b });
      }
    }
    return { model, refused, differing, lines, beforeParseLines, excluded };
  }
  for (const code of MOVED_CODES) {
    if (excludedCodes.has(code)) continue;
    const a = linesOfCode(spine, code);
    const b = linesOfCode(model, code);
    lines += a.length;
    if (a.join('\n') !== b.join('\n')) differing.push({ code, spine: a, model: b });
  }
  for (const [key, value] of Object.entries(model.stats)) {
    // `rig` is the declaration's figure (issue #1114): the model side reads the document's archetype and `validate()` its
    // caller's, so a call that withheld the declaration has `rig=absent` on one side by construction — left out with the
    // rules that read it, as `excluded` leaves them out.
    if (key === 'rig' && withheld.includes('rig')) continue;
    lines++;
    if (spine.stats[key] !== value) differing.push({ code: `stats.${key}`, spine: [String(spine.stats[key])], model: [String(value)] });
  }
  return { model, refused, differing, lines, beforeParseLines, excluded };
}

/**
 * What the model side is handed for a call (issue #1025, cut 4c-1): the
 * document, the call's directory and profile, and what the document does not
 * hold, given off the call's own pair by the instrument's function
 * (`modelGivenOf`): for a `rigc-compiled/2` or `/1` document the stage its
 * skeleton header states and each atlas page's `pma`, and for a `/3` document,
 * which states both (issue #1026), nothing. A pair whose skeleton is not JSON
 * gives nothing, and the rules that need it refuse by name.
 *
 * The rig info and the declared durations are never handed over: every
 * document states both, and the model side refuses either given beside it
 * (issue #1054). Where the call hands `validate()` a declaration the document
 * states otherwise — a mutant that edits the rig info after the compile — the
 * call's declaration is written into the document's own section, so the two
 * sides read one statement; where the call withholds one (a bare directory, no
 * motion spec), it is named in `withheld` and `compareSuppliers` leaves the
 * rules that read it out of that call.
 */
function modelInputAndWithheld(input: ValidateInput, modelText: string): { input: Parameters<typeof validateModel>[0]; withheld: DeclaredValue[] } {
  let given: ReturnType<typeof modelGivenOf>;
  try {
    // Nothing for a rigc-compiled/3 document, which states both itself (issue #1026); the pair's own for a /2 or /1 one.
    given = modelGivenOf(modelText, input.skeletonText, input.atlasText);
  } catch {
    given = undefined;
  }
  const withheld: DeclaredValue[] = [];
  let text = modelText;
  const rig = documentRig(modelText);
  const durations = documentDurations(modelText);
  const restate = (edit: (doc: Record<string, unknown>) => void): void => {
    const doc = JSON.parse(text) as Record<string, unknown>;
    edit(doc);
    text = `${JSON.stringify(doc, null, 2)}\n`;
  };
  if (input.rig === undefined) withheld.push('rig');
  else if (rig !== undefined && JSON.stringify(input.rig) !== JSON.stringify(rig)) restate((doc) => void (doc.rig = input.rig));
  if (input.declaredDurations === undefined) withheld.push('declaredDurations');
  else if (durations !== undefined && JSON.stringify(input.declaredDurations) !== JSON.stringify(durations)) {
    const stated = input.declaredDurations;
    // A duration is restated on the animation the document holds; a call declaring another roster has no document to say it in.
    if (Object.keys(stated).sort().join('\u0000') !== Object.keys(durations).sort().join('\u0000')) withheld.push('declaredDurations');
    else restate((doc) => {
      for (const anim of doc.animations as Array<{ name: string; duration: number }>) anim.duration = stated[anim.name];
    });
  }
  return { input: { modelText: text, atlasDir: input.atlasDir, profile: input.profile, given }, withheld };
}

/** `modelInputAndWithheld`'s input alone — what every caller but the comparison itself hands the model side. */
function modelInputOf(input: ValidateInput, modelText: string): Parameters<typeof validateModel>[0] {
  return modelInputAndWithheld(input, modelText).input;
}

/** The document's skins and each skin's slot keys as the document itself lists them — what a walk restating no order would read (`VF09`, `VF11`). */
const documentsOwnSlotKeyWalk: SlotKeyWalk = (skins) => skins.map((skin) => ({ skin, slots: typeof skin.attachments === 'object' && skin.attachments !== null ? Object.keys(skin.attachments) : [] }));

/** The first double-quoted name in a sentence — the object a FAIL line is about (`region "x"`, `animation "x"`, `page "x"`). */
const firstQuoted = (sentence: string): string | null => /"([^"]*)"/.exec(sentence)?.[1] ?? null;

/**
 * A build the supplier check walked for the first time in its process, and what
 * that walk added (issue #1116) — `null` where the walk added nothing (no
 * runtime facts, or no family answered). What the merge needs to add a build
 * two shards both walked exactly once.
 */
type SupplierSighting =
  | { kind: 'walk'; key: string; walk: { equal: boolean; documentOrderDiffers: boolean } | null }
  | {
      kind: 'family';
      key: string;
      /** Where the build's paths point, read at its first sighting (issue #1127, `TY36`). */
      place: BuildPlace;
      family: { walked: FamilyTally[]; identical: FactCut[]; derivations: DerivationTally[] | null; multiSkin: boolean; documentOrderDiffers: boolean } | null;
    };

/** Where a supplier check stood before a suite (`journalMark`). */
interface SupplierMark {
  counts: Record<string, number>;
  linesByCode: Map<string, number>;
  measuredByCode: Map<string, number>;
  lengths: number[];
}

/** One suite's share of a supplier check, as a shard's document carries it to the merge (`journalSince`, `journalApply`). */
interface SupplierDelta {
  counts: Record<string, number>;
  linesByCode: Array<[string, number]>;
  measuredByCode: Array<[string, number]>;
  faults: Array<{ case: string; fault: string; build?: string }>;
  coreRefused: Array<{ case: string; code: string; why: string; route: string }>;
  twinOutcomes: TwinOutcome[];
  withheld: Array<{ case: string; withheld: DeclaredValue[]; codes: string[] }>;
  unthreaded: Array<{ case: string; codes: string[] }>;
  unwritable: string[];
  sightings: SupplierSighting[];
}

/**
 * `VF09`'s key for one build (issues #1054, #1127): its pair, its document and
 * the declarations its bodies were handed, each hashed — so two builds are one
 * build exactly when every text the walk reads is the same. `VF23` holds it
 * over two directories, which is why it is a function rather than a line.
 */
function familyBuildKey(input: Pick<ValidateInput, 'skeletonText' | 'atlasText' | 'rig' | 'declaredDurations'>, modelText: string): string {
  return [input.skeletonText, input.atlasText, modelText, JSON.stringify(input.rig ?? null), JSON.stringify(input.declaredDurations ?? null)].map(spineFileSha256).join(' ');
}

/** A path component a harness temp directory carries: a `rigc-…-` prefix and the six characters `mkdtemp` appends (issue #1127). */
const HARNESS_TEMP_COMPONENT = /^rigc-.+-[A-Za-z0-9]{6}$/;

/**
 * The directories a harness temp directory sits directly inside, each as given
 * and as resolved — macOS hands out `/var/…` and resolves it to `/private/var/…`:
 * this process's run root first (issue #1137), where every one of its own is
 * made, then the system temp directory, where a child's would be. The run root
 * has to come first: every pair now sits under it, so reading from the system
 * temp directory alone would give one root to every build and no climb from
 * one temp directory into another could be seen.
 */
function tempRoots(): string[] {
  const run = harnessTemp();
  return [...new Set([resolve(run), realpathSync(run), resolve(SYSTEM_TEMP), realpathSync(SYSTEM_TEMP)])];
}

/**
 * Where one recorded build's paths point (issue #1127, `TY36`): the paths it
 * spells that carry a harness temp directory's name or climb out of the temp
 * directory the pair sits in into another, each named; and how many of its
 * page and image paths reach art outside the system temp directory — the
 * checkout's gallery and corpus, which no build here writes into, counted
 * rather than faulted because their spelling is a function of the checkout's
 * path and the temp directory's, not of the process that built them.
 */
interface BuildPlace {
  faults: string[];
  checkout: number;
}

function buildPlaceOf(input: { skeletonText: string; atlasText: string; atlasDir: string }, modelText: string): BuildPlace {
  const faults: string[] = [];
  let checkout = 0;
  const tempRootOf = (path: string): string | null => {
    for (const temp of tempRoots()) {
      const from = relative(temp, path);
      if (from !== '' && !from.startsWith('..') && !isAbsolute(from)) return join(temp, from.split(/[\\/]/)[0]);
    }
    return null;
  };
  const pairRoot = tempRootOf(resolve(input.atlasDir));
  const strings = (text: string): string[] => {
    const out: string[] = [];
    const walk = (node: unknown): void => {
      if (typeof node === 'string') out.push(node);
      else if (Array.isArray(node)) node.forEach(walk);
      else if (typeof node === 'object' && node !== null) Object.values(node).forEach(walk);
    };
    try {
      walk(JSON.parse(text));
    } catch {
      // A forged pair that does not parse spells nothing this reading can name.
    }
    return out;
  };
  let pages: string[] = [];
  try {
    pages = pagesOfAtlas(input.atlasText).map((page) => page.name);
  } catch {
    pages = [];
  }
  let images: string[] = [];
  try {
    const header = (JSON.parse(input.skeletonText) as { skeleton?: { images?: unknown } }).skeleton;
    images = typeof header?.images === 'string' ? [header.images] : [];
  } catch {
    images = [];
  }
  const spelled: Array<[string, string]> = [
    ...pages.map((name): [string, string] => ['atlas page', name]),
    ...strings(input.skeletonText).map((value): [string, string] => ['skeleton string', value]),
    ...strings(modelText).map((value): [string, string] => ['document string', value]),
  ];
  for (const [where, value] of spelled) {
    const component = value.split(/[\\/]/).find((part) => HARNESS_TEMP_COMPONENT.test(part));
    if (component !== undefined) faults.push(`${where} ${JSON.stringify(value)} spells the temp directory "${component}"`);
  }
  for (const [where, value] of [...pages.map((name): [string, string] => ['atlas page', name]), ...images.map((path): [string, string] => ['skeleton.images', path])]) {
    if (isAbsolute(value)) continue;
    const landed = resolve(input.atlasDir, value);
    const root = tempRootOf(landed);
    if (root === null) checkout++;
    else if (pairRoot !== null && root !== pairRoot) faults.push(`${where} ${JSON.stringify(value)} climbs out of the pair's temp directory into another`);
  }
  return { faults, checkout };
}

class SupplierCheck {
  /** `plant` replaces a model supplier on every comparison this check makes — `VF04`'s plants; the run's check passes none. */
  constructor(private readonly plant: Partial<ModelSupply> = {}) {}

  /** Every `validate` call this run made. */
  calls = 0;
  /** Calls with a model document in hand. */
  withModel = 0;
  /** Of those, calls whose pair is the model's own output — population 2. */
  own = 0;
  /** Own calls on which both sides read their input and the lines were compared. */
  compared = 0;
  /** Lines compared over those calls, stats values included. */
  lines = 0;
  /** Own calls on which both sides refused their input (A00 and a model-side parse rule). */
  bothRefused = 0;
  /** Of those, calls on which a rule that runs before the parse printed lines on both sides and they were compared, and how many lines. */
  beforeParse = 0;
  beforeParseLines = 0;
  /** Lines compared per moved assertion over the own calls, so an assertion compared on none is named (`VF02`'s floor). */
  linesByCode = new Map<string, number>();
  /** Calls on which a moved assertion measured something — a PASS or FAIL line rather than SKIP or PROF — per assertion. */
  measuredByCode = new Map<string, number>();
  /**
   * The one walk (issue #1054, `compareFactFamilies` in `tools/verdict_gate.ts`):
   * every fact family of every cut asked on each distinct own build and the
   * declarations its bodies were handed — how many builds, how many calls they
   * stood for, how many builds every family of a cut answered alike, and each
   * family's tally summed with its cut. `VF09` holds the one floor over every
   * family; each cut's control prints its own figure off these.
   */
  familyWalk = { builds: 0, calls: 0 };
  families = new Map<string, FamilyTally>();
  identicalByCut = new Map<FactCut, number>();
  private familyBuilt = new Set<string>();
  /** On multi-skin builds, how many would join their regions in another order had the document been walked in its own skin and slot-key order (`VF09`). */
  joinsDocumentOrderDiffers = 0;
  joinsMultiSkin = 0;
  /** Each derivation's tally summed over the walk's builds (`VF10`, `tools/rig_facts.ts`). */
  derivations = new Map<string, DerivationTally>();
  /** Calls whose pair was edited after the model was written. */
  afterEmit = 0;
  /** Of those, calls that FAIL a moved assertion — population 3. */
  firing = 0;
  /**
   * Multi-skin builds (distinct pairs, over the own calls) on which the two walks
   * of the skins were compared fact by fact, how many agreed, and on how many a walk of the document in its own
   * skin order would have disagreed — the measurement that says the emitter's
   * order is the one that matters.
   */
  walks = { compared: 0, equal: 0, documentOrderDiffers: 0 };
  private walked = new Set<string>();
  /** Faults, each attributed to the case it was found in. */
  faults: Array<{ case: string; fault: string }> = [];
  /**
   * Lines that differ because the core refused the build by name — the body
   * on the model side threw a `CoreInputError` (cut 4c-5a: A10's walk over a
   * construct the core leaves out, or a document with no default skin) — each
   * with the code and the core's sentence (`VF02`).
   */
  coreRefused: Array<{ case: string; code: string; why: string; route: string }> = [];
  twinOutcomes: TwinOutcome[] = [];
  /**
   * Own calls that withheld from `validate()` a declaration the document
   * states (issue #1054): what they withheld, and the rules left out of their
   * comparison because they read it (`compareSuppliers`).
   */
  withheld: Array<{ case: string; withheld: DeclaredValue[]; codes: string[] }> = [];
  /** Calls with no model in hand, and those of them that fired a moved assertion on a file rigc wrote. */
  withoutModel = 0;
  unthreaded: Array<{ case: string; codes: string[] }> = [];
  /** Compiles whose model document the writer refused, so no model could be threaded to their call. */
  unwritable: string[] = [];
  /** Records made since the last case line, whose `case` that line will name. */
  private awaiting: Array<{ case: string }> = [];

  /** Name every record kept since the last case line after the case line just printed. */
  caseLine(name: string): void {
    for (const record of this.awaiting) record.case = name;
    this.awaiting = [];
  }

  /** A record, kept now — so a figure read before the case line counts it — and named by the case line that follows. */
  private keep<T extends { case: string }>(list: T[], record: Omit<T, 'case'>): T {
    const kept = { ...record, case: UNNAMED_CASE } as T;
    list.push(kept);
    this.awaiting.push(kept);
    return kept;
  }

  /**
   * Every distinct build this check walked, in the order it first saw each, with
   * what that first sighting added (issue #1116). Nothing here reads it in a
   * one-process run; a shard hands it to the merge, which is how the merge adds
   * a build two shards both walked ONCE, as one process would have — the
   * per-build figures (`walks`, `familyWalk.builds`, `families`, `derivations`,
   * the joins) and the faults a first sighting raised are a fact about distinct
   * builds, and a sum of two shards' would count a shared build twice.
   */
  private sightings: SupplierSighting[] = [];
  /** Every distinct build this check recorded, first sightings only and in run order, with where its paths point (issue #1127, `TY36`). */
  recordedPlaces(): Array<{ key: string; place: BuildPlace }> {
    return this.sightings.flatMap((sighting) => (sighting.kind === 'family' ? [{ key: sighting.key, place: sighting.place }] : []));
  }

  /** The faults a first sighting raised, by the build it was the first sighting of. */
  private faultBuild = new Map<object, string>();

  /**
   * Every field this class holds, by how a shard's record carries it. A field
   * added to the class and not here makes `journalMark` throw by name: a field
   * the record does not carry is a figure the merge would silently lose.
   */
  private static readonly JOURNAL_FIELDS: Record<string, 'per call' | 'per build' | 'journal'> = {
    plant: 'journal', awaiting: 'journal', sightings: 'journal', faultBuild: 'journal',
    calls: 'per call', withModel: 'per call', own: 'per call', compared: 'per call', lines: 'per call',
    bothRefused: 'per call', beforeParse: 'per call', beforeParseLines: 'per call', linesByCode: 'per call',
    measuredByCode: 'per call', afterEmit: 'per call', firing: 'per call', withoutModel: 'per call',
    faults: 'per call', coreRefused: 'per call', twinOutcomes: 'per call', withheld: 'per call', unthreaded: 'per call',
    unwritable: 'per call',
    familyWalk: 'per build', families: 'per build', identicalByCut: 'per build', familyBuilt: 'per build',
    joinsDocumentOrderDiffers: 'per build', joinsMultiSkin: 'per build', derivations: 'per build', walks: 'per build',
    walked: 'per build',
  };

  /** Where this check stands now, for `journalSince` to read one suite's share off (issue #1116). */
  journalMark(): SupplierMark {
    const unknown = Object.keys(this).filter((key) => !(key in SupplierCheck.JOURNAL_FIELDS));
    if (unknown.length > 0) {
      throw new Error(`SupplierCheck holds ${unknown.map((k) => `"${k}"`).join(', ')}, which a shard's record does not carry — add each to JOURNAL_FIELDS and to journalSince/journalApply`);
    }
    return {
      counts: this.perCallCounts(),
      linesByCode: new Map(this.linesByCode),
      measuredByCode: new Map(this.measuredByCode),
      lengths: [this.faults.length, this.coreRefused.length, this.twinOutcomes.length, this.withheld.length, this.unthreaded.length, this.unwritable.length, this.sightings.length],
    };
  }

  /** The per-call counters, by name. */
  private perCallCounts(): Record<string, number> {
    return {
      calls: this.calls, withModel: this.withModel, own: this.own, compared: this.compared, lines: this.lines,
      bothRefused: this.bothRefused, beforeParse: this.beforeParse, beforeParseLines: this.beforeParseLines,
      afterEmit: this.afterEmit, firing: this.firing, withoutModel: this.withoutModel, familyWalkCalls: this.familyWalk.calls,
    };
  }

  /**
   * What this check gained since `mark`: the per-call figures as differences and
   * slices, and the builds first seen since, each with what it added. The
   * records are the live objects, so a case line printed after the suite still
   * names them before the shard writes its document.
   */
  journalSince(mark: SupplierMark): SupplierDelta {
    const now = this.perCallCounts();
    const counts: Record<string, number> = {};
    for (const [key, value] of Object.entries(now)) counts[key] = value - (mark.counts[key] ?? 0);
    const mapDelta = (live: Map<string, number>, was: Map<string, number>): Array<[string, number]> =>
      [...live].map(([k, v]): [string, number] => [k, v - (was.get(k) ?? 0)]).filter(([, v]) => v !== 0);
    const [f, c, t, w, u, x, s] = mark.lengths;
    return {
      counts,
      linesByCode: mapDelta(this.linesByCode, mark.linesByCode),
      measuredByCode: mapDelta(this.measuredByCode, mark.measuredByCode),
      faults: this.faults.slice(f).map((record) => {
        const build = this.faultBuild.get(record);
        return build === undefined ? record : { ...record, build };
      }),
      coreRefused: this.coreRefused.slice(c),
      twinOutcomes: this.twinOutcomes.slice(t),
      withheld: this.withheld.slice(w),
      unthreaded: this.unthreaded.slice(u),
      unwritable: this.unwritable.slice(x),
      sightings: this.sightings.slice(s),
    };
  }

  /**
   * One suite's share, read back into this check in the order the one-process
   * run would have made it (issue #1116). A build this check has already seen
   * adds nothing and its faults are dropped — that sighting was not the first
   * in the run order, so in one process it would have been a repeat.
   */
  journalApply(delta: SupplierDelta): void {
    this.calls += delta.counts.calls ?? 0;
    this.withModel += delta.counts.withModel ?? 0;
    this.own += delta.counts.own ?? 0;
    this.compared += delta.counts.compared ?? 0;
    this.lines += delta.counts.lines ?? 0;
    this.bothRefused += delta.counts.bothRefused ?? 0;
    this.beforeParse += delta.counts.beforeParse ?? 0;
    this.beforeParseLines += delta.counts.beforeParseLines ?? 0;
    this.afterEmit += delta.counts.afterEmit ?? 0;
    this.firing += delta.counts.firing ?? 0;
    this.withoutModel += delta.counts.withoutModel ?? 0;
    this.familyWalk.calls += delta.counts.familyWalkCalls ?? 0;
    for (const [k, v] of delta.linesByCode) this.linesByCode.set(k, (this.linesByCode.get(k) ?? 0) + v);
    for (const [k, v] of delta.measuredByCode) this.measuredByCode.set(k, (this.measuredByCode.get(k) ?? 0) + v);
    const repeats = new Set<string>();
    for (const sighting of delta.sightings) {
      const seen = sighting.kind === 'walk' ? this.walked : this.familyBuilt;
      if (seen.has(sighting.key)) {
        repeats.add(sighting.key);
        continue;
      }
      seen.add(sighting.key);
      this.sightings.push(sighting);
      if (sighting.kind === 'walk') {
        if (sighting.walk === null) continue;
        this.walks.compared++;
        if (sighting.walk.documentOrderDiffers) this.walks.documentOrderDiffers++;
        if (sighting.walk.equal) this.walks.equal++;
        continue;
      }
      const added = sighting.family;
      if (added === null) continue;
      this.familyWalk.builds++;
      sumPosedTallies(this.families, added.walked);
      for (const cut of added.identical) this.identicalByCut.set(cut, (this.identicalByCut.get(cut) ?? 0) + 1);
      if (added.derivations !== null) sumTallies(this.derivations, added.derivations);
      if (added.multiSkin) this.joinsMultiSkin++;
      if (added.documentOrderDiffers) this.joinsDocumentOrderDiffers++;
    }
    for (const record of delta.faults) {
      if (record.build !== undefined && repeats.has(record.build)) continue;
      const kept = { case: record.case, fault: record.fault };
      this.faults.push(kept);
      if (record.build !== undefined) this.faultBuild.set(kept, record.build);
    }
    this.coreRefused.push(...delta.coreRefused);
    this.twinOutcomes.push(...delta.twinOutcomes);
    this.withheld.push(...delta.withheld);
    this.unthreaded.push(...delta.unthreaded);
    this.unwritable.push(...delta.unwritable);
  }

  observe(input: ValidateInput, spine: ValidateReport, twin: ModelTwin | undefined): void {
    this.calls++;
    const firing = MOVED_CODES.filter((code) => spine.failures.some((f) => f.assertion === code));
    if (input.modelText === undefined) {
      this.withoutModel++;
      if (twin !== undefined) this.keep(this.faults, { fault: 'a twin was declared beside a call with no model in hand, so there is no document to forge it into' });
      if (firing.length > 0 && this.rigcWrote(input.skeletonText)) this.keep(this.unthreaded, { codes: firing });
      return;
    }
    this.withModel++;
    const modelText = input.modelText;
    if (modelIsOfPair(modelText, input.skeletonText, input.atlasText)) {
      this.own++;
      if (twin !== undefined) this.keep(this.faults, { fault: 'a twin was declared beside a call whose pair is its model\'s own build, so there is no break for it to be the twin of' });
      const compared = compareSuppliers(input, spine, modelText, this.plant);
      if (compared.excluded.withheld.length > 0) this.keep(this.withheld, compared.excluded);
      if (compared.refused.spine && compared.refused.model) {
        this.bothRefused++;
        if (compared.beforeParseLines > 0) this.beforeParse++;
        this.beforeParseLines += compared.beforeParseLines;
        for (const d of compared.differing) this.keep(this.faults, { fault: `${d.code} differs where both parses refused — spine-core: ${JSON.stringify(d.spine)}; model: ${JSON.stringify(d.model)}` });
      }
      else if (compared.refused.spine !== compared.refused.model) {
        const said = compared.refused.spine
          ? `A00_ROUNDTRIP_PARSE refused the pair and the model side read the document: ${spine.failures.find((f) => f.assertion === 'A00_ROUNDTRIP_PARSE')?.detail}`
          : `the model side refused its own build's document and the round trip loaded the pair: ${compared.model.failures.map((f) => `${f.assertion}: ${f.detail}`).join('; ')}`;
        this.keep(this.faults, { fault: said });
      } else {
        this.compared++;
        this.lines += compared.lines;
        for (const code of MOVED_CODES) {
          const own = linesOfCode(spine, code);
          this.linesByCode.set(code, (this.linesByCode.get(code) ?? 0) + own.length);
          if (own.some((line) => /^ {2}(PASS|FAIL) /.test(line))) this.measuredByCode.set(code, (this.measuredByCode.get(code) ?? 0) + 1);
        }
        for (const d of compared.differing) {
          // A model-side line that is the core refusing the build by name (a `CoreInputError` its body threw) is that route's
          // line, which cannot be made identical (cut 4c-5a): counted and named by VF02, never folded into the identical lines.
          const refusal = this.coreRefusal(input, modelText, d.code, d.model);
          if (refusal !== null) this.keep(this.coreRefused, { code: d.code, why: refusal.why, route: refusal.route });
          else this.keep(this.faults, { fault: `${d.code} differs — spine-core: ${JSON.stringify(d.spine)}; model: ${JSON.stringify(d.model)}` });
        }
        this.compareWalks(input, modelText);
        this.walkFamiliesOf(input, modelText);
      }
      return;
    }
    this.afterEmit++;
    if (firing.length === 0) {
      // A twin beside a break that fails nothing the model side runs is a declaration nothing reads.
      if (twin !== undefined) this.keep(this.faults, { fault: 'a twin was declared beside a break that fails no moved assertion, so nothing ran it' });
      return;
    }
    this.firing++;
    const outcomes = this.settleTwin(input, spine, modelText, firing, twin);
    for (const outcome of outcomes) this.keep(this.twinOutcomes, outcome);
  }

  /**
   * The core's sentence where the model side's lines of `code` are one FAIL
   * whose detail is a throw, and the body, run again over the same document,
   * throws a `CoreInputError` — a refusal by name. `null` for anything else,
   * so a plain error or a wrong value stays a fault.
   */
  private coreRefusal(input: ValidateInput, modelText: string, code: string, model: readonly string[]): { why: string; route: string } | null {
    const modelInput = modelInputOf(input, modelText);
    return coreRefusalOf(code, model, modelInput.modelText, modelInput);
  }

  /** A file rigc wrote: one whose header carries no editor `hash` — every after-emit edit in this run is of one (census §4). */
  private rigcWrote(skeletonText: string): boolean {
    try {
      const header = (JSON.parse(skeletonText) as { skeleton?: Record<string, unknown> }).skeleton;
      return header !== undefined && !('hash' in header);
    } catch {
      return false;
    }
  }

  /** The order measurement: on a build of more than one skin, the skins' entries walked by both suppliers, name and size, in order. */
  private compareWalks(input: ValidateInput, modelText: string): void {
    const doc = JSON.parse(modelText) as { skins?: unknown[] };
    if (!Array.isArray(doc.skins) || doc.skins.length < 2) return;
    // One reading per build: a build gated under both profiles, or twice by one case, is one compile.
    const build = `${spineFileSha256(input.skeletonText)} ${spineFileSha256(input.atlasText)}`;
    if (this.walked.has(build)) return;
    this.walked.add(build);
    const sighting: SupplierSighting = { kind: 'walk', key: build, walk: null };
    this.sightings.push(sighting);
    const runtime = runtimeFacts(input.skeletonText, input.atlasText);
    if (runtime === null) return;
    const model = modelSkinEntries({ doc: readModel(modelText), json: doc as Record<string, unknown> });
    const spell = walkSpelling;
    this.walks.compared++;
    // What the document's own order would have printed — the walk the census measured unequal on 3 of 52.
    const read = { doc: readModel(modelText), json: doc as Record<string, unknown> };
    const documentOrderDiffers = spell(modelSkinEntries(read, (skins) => [...skins])) !== spell(runtime.skinEntries);
    if (documentOrderDiffers) this.walks.documentOrderDiffers++;
    const equal = spell(runtime.skinEntries) === spell(model);
    sighting.walk = { equal, documentOrderDiffers };
    if (equal) this.walks.equal++;
    else this.faultBuild.set(this.keep(this.faults, { fault: `the skins walk in another order on the two sides — spine-core ${spell(runtime.skinEntries).slice(0, 240)}; model ${spell(model).slice(0, 240)}` }), build);
  }

  /**
   * Every fact family of every cut over one build and the declarations its
   * bodies were handed, through the one walk (issue #1054): once per distinct
   * build, every call counted. A family answered otherwise is a fault named
   * with its cut; a whole family (cuts 4c-1 and 4c-2) the core refused is one
   * too, since nothing but a refusal by name could stand in for its answer.
   */
  private walkFamiliesOf(input: ValidateInput, modelText: string): void {
    this.familyWalk.calls++;
    const build = familyBuildKey(input, modelText);
    if (this.familyBuilt.has(build)) return;
    this.familyBuilt.add(build);
    const sighting: SupplierSighting = { kind: 'family', key: build, place: buildPlaceOf(input, modelText), family: null };
    this.sightings.push(sighting);
    const walked = compareFactFamilies(input.skeletonText, input.atlasText, modelText, { rig: input.rig, declaredDurations: input.declaredDurations }, this.plant);
    if (walked === null) return;
    this.familyWalk.builds++;
    sumPosedTallies(this.families, walked);
    const identical: FactCut[] = [];
    for (const cut of FACT_CUTS) {
      const ofCut = walked.filter((t) => t.cut === cut);
      if (ofCut.length > 0 && ofCut.every((t) => t.differing.length === 0)) {
        this.identicalByCut.set(cut, (this.identicalByCut.get(cut) ?? 0) + 1);
        identical.push(cut);
      }
    }
    const raised = (fault: string): void => void this.faultBuild.set(this.keep(this.faults, { fault }), build);
    for (const t of walked) {
      for (const d of t.differing) raised(`${FACT_FAULT} "${t.family}" (cut ${t.cut}) differ at ${d.question.slice(0, 160)} — spine-core ${d.spine.slice(0, 240)}; model ${d.model.slice(0, 240)}`);
      if (t.cut === '4c-1' || t.cut === '4c-2') for (const r of t.refused) raised(`${FACT_FAULT} "${t.family}" (cut ${t.cut}) differ: the core refused the model side's reading by name — ${r.why.slice(0, 240)}`);
    }
    const derivations = rigFactsDerivationsOf(input.skeletonText, input.atlasText, modelText);
    if (derivations !== null) sumTallies(this.derivations, derivations);
    // What the document's own skin and slot-key order would have joined — the measurement that says the emitter's order is the one that matters.
    const doc = JSON.parse(modelText) as { skins?: unknown[] };
    let multiSkin = false;
    let documentOrderDiffers = false;
    if (Array.isArray(doc.skins) && doc.skins.length > 1) {
      multiSkin = true;
      this.joinsMultiSkin++;
      const read = { doc: readModel(modelText), json: doc as Record<string, unknown> };
      const own = JSON.stringify(modelRegionJoinsWith(read, documentsOwnSlotKeyWalk));
      documentOrderDiffers = own !== JSON.stringify(modelRegionJoinsWith(read));
      if (documentOrderDiffers) this.joinsDocumentOrderDiffers++;
    }
    sighting.family = { walked, identical, derivations, multiSkin, documentOrderDiffers };
  }

  private settleTwin(input: ValidateInput, spine: ValidateReport, modelText: string, firing: string[], whole: ModelTwin | undefined): Array<Omit<TwinOutcome, 'case'>> {
    const out: Array<Omit<TwinOutcome, 'case'>> = [];
    for (const code of firing) {
      const spineLines = linesOfCode(spine, code);
      const twin = whole === undefined || !('byCode' in whole) ? whole : whole.byCode[code];
      if (twin === undefined) {
        out.push({ code, outcome: 'no twin', detail: spineLines[spineLines.length - 1] ?? '' });
        continue;
      }
      if ('encodingOnly' in twin) {
        out.push({ code, outcome: 'encoding-only', detail: twin.encodingOnly });
        continue;
      }
      const doc = JSON.parse(modelText) as Record<string, unknown>;
      try {
        twin.forge(doc, { skeletonText: input.skeletonText, atlasText: input.atlasText });
      } catch (err) {
        out.push({ code, outcome: 'not reproduced', detail: `the twin's forge threw on the call's document: ${(err as Error).message}` });
        continue;
      }
      const model = validateModel(modelInputOf(input, `${JSON.stringify(doc, null, 2)}\n`));
      const modelLines = linesOfCode(model, code);
      if (modelLines.join('\n') === spineLines.join('\n')) {
        out.push({ code, outcome: 'identical', detail: spineLines.find((l) => l.startsWith('  FAIL')) ?? '' });
        continue;
      }
      // A line that is spine-core's own throw names no object — A10's `threw:` over an apply that crashed (cut 4c-5a) — so the object is the
      // break's subject as the call's other failing lines name it, the first that names one; with none, nothing can be matched.
      const own = spine.failures.find((f) => f.assertion === code)?.detail ?? '';
      const object = firstQuoted(own) ?? (own.startsWith('threw: ') ? spine.failures.map((f) => firstQuoted(f.detail)).find((name) => name !== null) ?? null : null);
      const refusal = model.failures.find((f) => f.assertion === A00_MODEL_READ || f.assertion === A00_MODEL_REGIONS_ON_PAGES);
      if (refusal !== undefined && object !== null && refusal.detail.includes(`"${object}"`)) {
        out.push({ code, outcome: 'refused by name', detail: `"${object}" — ${refusal.assertion}: ${refusal.detail.slice(0, 200)}` });
        continue;
      }
      out.push({
        code,
        outcome: 'not reproduced',
        detail: `spine-core ${JSON.stringify(spineLines)}; the twin ${refusal === undefined ? JSON.stringify(modelLines) : `refused without naming ${JSON.stringify(object)}: ${refusal.detail.slice(0, 200)}`}`,
      });
    }
    return out;
  }
}

/** How a fault of the one walk opens (issue #1054): `the facts "<family>" (cut <cut>) differ …`, read back per cut by `walkFaults`. */
const FACT_FAULT = 'the facts';

/** The run's supplier check. `validate` below feeds it; `main` attributes its findings to case lines; `runVerdictSuppliersSuite` reads it. */
let SUPPLIERS: SupplierCheck;

function initializeSupplierJournal(): void {
  SUPPLIERS = new SupplierCheck();
}

/**
 * The model document a call with a compile behind it is handed (issue #1025):
 * `modelDocument` over the compile's model and skeleton and the atlas the build
 * wrote (the compile's, or the pack's). A document the writer refuses is
 * counted and named by `VF02` rather than thrown, so threading the model can
 * move no case's verdict; `validate()` reads `modelText` only beside `reEmit`.
 */
function threadedModel(result: Pick<CompileResult, 'model' | 'skeletonText'>, atlasText: string): string | undefined {
  try {
    return modelDocument(result.model, result.skeletonText, atlasText);
  } catch (err) {
    SUPPLIERS.unwritable.push((err as Error).message);
    return undefined;
  }
}


/**
 * `validate()`, with the supplier check beside every call (the section
 * header). The report is the runtime's and is returned untouched: nothing a
 * case reads moves.
 */
function validate(input: ValidateInput, twin?: ModelTwin): ValidateReport {
  const report = validateOverSpine(input);
  SUPPLIERS.observe(input, report, twin);
  return report;
}

export {
  UNNAMED_CASE,
  MOVED_CODES,
  linesOfCode,
  declarationReaders,
  modelInputOf,
  familyBuildKey,
  buildPlaceOf,
  SupplierCheck,
  FACT_FAULT,
  SUPPLIERS,
  threadedModel,
  validate,
  initializeSupplierJournal,
};
export type { SingleTwin, ModelTwin, TwinOutcome, SupplierMark, SupplierDelta };
