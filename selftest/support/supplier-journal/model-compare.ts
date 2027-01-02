import { spineFileSha256, pagesOfAtlas } from '../../../src/model.ts';
import {
  reportLines,
  type ValidateInput,
  type ValidateReport,
} from '../../../src/validate.ts';
import {
  MOVED_ASSERTIONS,
  validateModel,
  type ModelReport,
  type ModelSupply,
} from '../../../src/assertions/model/index.ts';
import { A00_MODEL_READ, A00_MODEL_REGIONS_ON_PAGES } from '../../../src/assertions/model/parse.ts';
import {
  documentDurations,
  documentRig,
  modelGivenOf,
  type FactCut,
  type FamilyTally,
} from '../../../tools/verdict_gate.ts';
import { type DeclaredValue } from '../../../src/assertions/model/declared.ts';
import { type SlotKeyWalk } from '../../../src/assertions/model/region_joins.ts';
import { type DerivationTally } from '../../../tools/rig_facts.ts';
import { type BuildPlace } from './build-place.ts';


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

/** How a fault of the one walk opens (issue #1054): `the facts "<family>" (cut <cut>) differ …`, read back per cut by `walkFaults`. */
export const FACT_FAULT = 'the facts';

export {
  UNNAMED_CASE,
  MOVED_CODES,
  lineCode,
  linesOfCode,
  spineRefused,
  modelRefused,
  modelIsOfPair,
  declarationReaders,
  compareSuppliers,
  modelInputAndWithheld,
  modelInputOf,
  documentsOwnSlotKeyWalk,
  firstQuoted,
};
export type { SingleTwin, ModelTwin, TwinOutcome, SupplierSighting, SupplierMark, SupplierDelta };
