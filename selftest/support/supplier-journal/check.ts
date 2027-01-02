import {
  type ValidateInput,
  type ValidateReport,
} from '../../../src/validate.ts';
import { type ModelSupply } from '../../../src/assertions/model/index.ts';
import { type DeclaredValue } from '../../../src/assertions/model/declared.ts';
import {
  type FactCut,
  type FamilyTally,
  sumPosedTallies,
} from '../../../tools/verdict_gate.ts';
import { sumTallies, type DerivationTally } from '../../../tools/rig_facts.ts';
import {
  UNNAMED_CASE,
  type ModelTwin,
  type TwinOutcome,
  type SupplierSighting,
  type SupplierMark,
  type SupplierDelta,
} from './model-compare.ts';
import { type BuildPlace } from './build-place.ts';
import { observeSupplierCall } from './observe.ts';

class SupplierCheck {
  /** `plant` replaces a model supplier on every comparison this check makes — `VF04`'s plants; the run's check passes none. */
  constructor(readonly plant: Partial<ModelSupply> = {}) {}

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
  familyBuilt = new Set<string>();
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
  walked = new Set<string>();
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
  keep<T extends { case: string }>(list: T[], record: Omit<T, 'case'>): T {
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
  sightings: SupplierSighting[] = [];
  /** Every distinct build this check recorded, first sightings only and in run order, with where its paths point (issue #1127, `TY36`). */
  recordedPlaces(): Array<{ key: string; place: BuildPlace }> {
    return this.sightings.flatMap((sighting) => (sighting.kind === 'family' ? [{ key: sighting.key, place: sighting.place }] : []));
  }

  /** The faults a first sighting raised, by the build it was the first sighting of. */
  faultBuild = new Map<object, string>();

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
    observeSupplierCall(this, input, spine, twin);
  }
}

export { SupplierCheck };
