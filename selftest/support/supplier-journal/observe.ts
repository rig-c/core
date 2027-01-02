import { spineFileSha256 } from '../../../src/model.ts';
import {
  runtimeFacts,
  type ValidateInput,
  type ValidateReport,
} from '../../../src/validate.ts';
import { validateModel, type ModelSupply } from '../../../src/assertions/model/index.ts';
import { A00_MODEL_READ, A00_MODEL_REGIONS_ON_PAGES } from '../../../src/assertions/model/parse.ts';
import { modelSkinEntries } from '../../../src/assertions/model/skin_entries.ts';
import { type DeclaredValue } from '../../../src/assertions/model/declared.ts';
import { modelRegionJoinsWith } from '../../../src/assertions/model/region_joins.ts';
import {
  walkSpelling,
  compareFactFamilies,
  FACT_CUTS,
  type FactCut,
  type FamilyTally,
  sumPosedTallies,
  coreRefusalOf,
} from '../../../tools/verdict_gate.ts';
import { rigFactsDerivationsOf, sumTallies, type DerivationTally } from '../../../tools/rig_facts.ts';
import { readModel } from '../../../src/core/index.ts';
import {
  MOVED_CODES,
  linesOfCode,
  modelIsOfPair,
  compareSuppliers,
  modelInputOf,
  documentsOwnSlotKeyWalk,
  firstQuoted,
  FACT_FAULT,
  type ModelTwin,
  type TwinOutcome,
  type SupplierSighting,
} from './model-compare.ts';
import { familyBuildKey, buildPlaceOf } from './build-place.ts';

export interface SupplierCheckState {
  readonly plant: Partial<ModelSupply>;
  calls: number;
  withModel: number;
  own: number;
  compared: number;
  lines: number;
  bothRefused: number;
  beforeParse: number;
  beforeParseLines: number;
  linesByCode: Map<string, number>;
  measuredByCode: Map<string, number>;
  familyWalk: { builds: number; calls: number };
  families: Map<string, FamilyTally>;
  identicalByCut: Map<FactCut, number>;
  familyBuilt: Set<string>;
  joinsDocumentOrderDiffers: number;
  joinsMultiSkin: number;
  derivations: Map<string, DerivationTally>;
  afterEmit: number;
  firing: number;
  walks: { compared: number; equal: number; documentOrderDiffers: number };
  walked: Set<string>;
  faults: Array<{ case: string; fault: string }>;
  coreRefused: Array<{ case: string; code: string; why: string; route: string }>;
  twinOutcomes: TwinOutcome[];
  withheld: Array<{ case: string; withheld: DeclaredValue[]; codes: string[] }>;
  withoutModel: number;
  unthreaded: Array<{ case: string; codes: string[] }>;
  unwritable: string[];
  sightings: SupplierSighting[];
  faultBuild: Map<object, string>;
  keep<T extends { case: string }>(list: T[], record: Omit<T, 'case'>): T;
}

export function observeSupplierCall(state: SupplierCheckState, input: ValidateInput, spine: ValidateReport, twin: ModelTwin | undefined): void {
    state.calls++;
    const firing = MOVED_CODES.filter((code) => spine.failures.some((f) => f.assertion === code));
    if (input.modelText === undefined) {
      state.withoutModel++;
      if (twin !== undefined) state.keep(state.faults, { fault: 'a twin was declared beside a call with no model in hand, so there is no document to forge it into' });
      if (firing.length > 0 && rigcWrote(input.skeletonText)) state.keep(state.unthreaded, { codes: firing });
      return;
    }
    state.withModel++;
    const modelText = input.modelText;
    if (modelIsOfPair(modelText, input.skeletonText, input.atlasText)) {
      state.own++;
      if (twin !== undefined) state.keep(state.faults, { fault: 'a twin was declared beside a call whose pair is its model\'s own build, so there is no break for it to be the twin of' });
      const compared = compareSuppliers(input, spine, modelText, state.plant);
      if (compared.excluded.withheld.length > 0) state.keep(state.withheld, compared.excluded);
      if (compared.refused.spine && compared.refused.model) {
        state.bothRefused++;
        if (compared.beforeParseLines > 0) state.beforeParse++;
        state.beforeParseLines += compared.beforeParseLines;
        for (const d of compared.differing) state.keep(state.faults, { fault: `${d.code} differs where both parses refused — spine-core: ${JSON.stringify(d.spine)}; model: ${JSON.stringify(d.model)}` });
      }
      else if (compared.refused.spine !== compared.refused.model) {
        const said = compared.refused.spine
          ? `A00_ROUNDTRIP_PARSE refused the pair and the model side read the document: ${spine.failures.find((f) => f.assertion === 'A00_ROUNDTRIP_PARSE')?.detail}`
          : `the model side refused its own build's document and the round trip loaded the pair: ${compared.model.failures.map((f) => `${f.assertion}: ${f.detail}`).join('; ')}`;
        state.keep(state.faults, { fault: said });
      } else {
        state.compared++;
        state.lines += compared.lines;
        for (const code of MOVED_CODES) {
          const own = linesOfCode(spine, code);
          state.linesByCode.set(code, (state.linesByCode.get(code) ?? 0) + own.length);
          if (own.some((line) => /^ {2}(PASS|FAIL) /.test(line))) state.measuredByCode.set(code, (state.measuredByCode.get(code) ?? 0) + 1);
        }
        for (const d of compared.differing) {
          // A model-side line that is the core refusing the build by name (a `CoreInputError` its body threw) is that route's
          // line, which cannot be made identical (cut 4c-5a): counted and named by VF02, never folded into the identical lines.
          const refusal = coreRefusal(input, modelText, d.code, d.model);
          if (refusal !== null) state.keep(state.coreRefused, { code: d.code, why: refusal.why, route: refusal.route });
          else state.keep(state.faults, { fault: `${d.code} differs — spine-core: ${JSON.stringify(d.spine)}; model: ${JSON.stringify(d.model)}` });
        }
        compareWalks(state, input, modelText);
        walkFamiliesOf(state, input, modelText);
      }
      return;
    }
    state.afterEmit++;
    if (firing.length === 0) {
      // A twin beside a break that fails nothing the model side runs is a declaration nothing reads.
      if (twin !== undefined) state.keep(state.faults, { fault: 'a twin was declared beside a break that fails no moved assertion, so nothing ran it' });
      return;
    }
    state.firing++;
    const outcomes = settleTwin(input, spine, modelText, firing, twin);
    for (const outcome of outcomes) state.keep(state.twinOutcomes, outcome);
  }

  /**
   * The core's sentence where the model side's lines of `code` are one FAIL
   * whose detail is a throw, and the body, run again over the same document,
   * throws a `CoreInputError` — a refusal by name. `null` for anything else,
   * so a plain error or a wrong value stays a fault.
   */
function coreRefusal(input: ValidateInput, modelText: string, code: string, model: readonly string[]): { why: string; route: string } | null {
    const modelInput = modelInputOf(input, modelText);
    return coreRefusalOf(code, model, modelInput.modelText, modelInput);
  }

  /** A file rigc wrote: one whose header carries no editor `hash` — every after-emit edit in this run is of one (census §4). */
function rigcWrote(skeletonText: string): boolean {
    try {
      const header = (JSON.parse(skeletonText) as { skeleton?: Record<string, unknown> }).skeleton;
      return header !== undefined && !('hash' in header);
    } catch {
      return false;
    }
  }

  /** The order measurement: on a build of more than one skin, the skins' entries walked by both suppliers, name and size, in order. */
function compareWalks(state: SupplierCheckState, input: ValidateInput, modelText: string): void {
    const doc = JSON.parse(modelText) as { skins?: unknown[] };
    if (!Array.isArray(doc.skins) || doc.skins.length < 2) return;
    // One reading per build: a build gated under both profiles, or twice by one case, is one compile.
    const build = `${spineFileSha256(input.skeletonText)} ${spineFileSha256(input.atlasText)}`;
    if (state.walked.has(build)) return;
    state.walked.add(build);
    const sighting: SupplierSighting = { kind: 'walk', key: build, walk: null };
    state.sightings.push(sighting);
    const runtime = runtimeFacts(input.skeletonText, input.atlasText);
    if (runtime === null) return;
    const model = modelSkinEntries({ doc: readModel(modelText), json: doc as Record<string, unknown> });
    const spell = walkSpelling;
    state.walks.compared++;
    // What the document's own order would have printed — the walk the census measured unequal on 3 of 52.
    const read = { doc: readModel(modelText), json: doc as Record<string, unknown> };
    const documentOrderDiffers = spell(modelSkinEntries(read, (skins) => [...skins])) !== spell(runtime.skinEntries);
    if (documentOrderDiffers) state.walks.documentOrderDiffers++;
    const equal = spell(runtime.skinEntries) === spell(model);
    sighting.walk = { equal, documentOrderDiffers };
    if (equal) state.walks.equal++;
    else state.faultBuild.set(state.keep(state.faults, { fault: `the skins walk in another order on the two sides — spine-core ${spell(runtime.skinEntries).slice(0, 240)}; model ${spell(model).slice(0, 240)}` }), build);
  }

  /**
   * Every fact family of every cut over one build and the declarations its
   * bodies were handed, through the one walk (issue #1054): once per distinct
   * build, every call counted. A family answered otherwise is a fault named
   * with its cut; a whole family (cuts 4c-1 and 4c-2) the core refused is one
   * too, since nothing but a refusal by name could stand in for its answer.
   */
function walkFamiliesOf(state: SupplierCheckState, input: ValidateInput, modelText: string): void {
    state.familyWalk.calls++;
    const build = familyBuildKey(input, modelText);
    if (state.familyBuilt.has(build)) return;
    state.familyBuilt.add(build);
    const sighting: SupplierSighting = { kind: 'family', key: build, place: buildPlaceOf(input, modelText), family: null };
    state.sightings.push(sighting);
    const walked = compareFactFamilies(input.skeletonText, input.atlasText, modelText, { rig: input.rig, declaredDurations: input.declaredDurations }, state.plant);
    if (walked === null) return;
    state.familyWalk.builds++;
    sumPosedTallies(state.families, walked);
    const identical: FactCut[] = [];
    for (const cut of FACT_CUTS) {
      const ofCut = walked.filter((t) => t.cut === cut);
      if (ofCut.length > 0 && ofCut.every((t) => t.differing.length === 0)) {
        state.identicalByCut.set(cut, (state.identicalByCut.get(cut) ?? 0) + 1);
        identical.push(cut);
      }
    }
    const raised = (fault: string): void => void state.faultBuild.set(state.keep(state.faults, { fault }), build);
    for (const t of walked) {
      for (const d of t.differing) raised(`${FACT_FAULT} "${t.family}" (cut ${t.cut}) differ at ${d.question.slice(0, 160)} — spine-core ${d.spine.slice(0, 240)}; model ${d.model.slice(0, 240)}`);
      if (t.cut === '4c-1' || t.cut === '4c-2') for (const r of t.refused) raised(`${FACT_FAULT} "${t.family}" (cut ${t.cut}) differ: the core refused the model side's reading by name — ${r.why.slice(0, 240)}`);
    }
    const derivations = rigFactsDerivationsOf(input.skeletonText, input.atlasText, modelText);
    if (derivations !== null) sumTallies(state.derivations, derivations);
    // What the document's own skin and slot-key order would have joined — the measurement that says the emitter's order is the one that matters.
    const doc = JSON.parse(modelText) as { skins?: unknown[] };
    let multiSkin = false;
    let documentOrderDiffers = false;
    if (Array.isArray(doc.skins) && doc.skins.length > 1) {
      multiSkin = true;
      state.joinsMultiSkin++;
      const read = { doc: readModel(modelText), json: doc as Record<string, unknown> };
      const own = JSON.stringify(modelRegionJoinsWith(read, documentsOwnSlotKeyWalk));
      documentOrderDiffers = own !== JSON.stringify(modelRegionJoinsWith(read));
      if (documentOrderDiffers) state.joinsDocumentOrderDiffers++;
    }
    sighting.family = { walked, identical, derivations, multiSkin, documentOrderDiffers };
  }

function settleTwin(input: ValidateInput, spine: ValidateReport, modelText: string, firing: string[], whole: ModelTwin | undefined): Array<Omit<TwinOutcome, 'case'>> {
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


