import { mkdirSync, writeFileSync, readFileSync, existsSync, mkdtempSync, readdirSync } from 'node:fs';
import { join, basename } from 'node:path';
import { writeBoneRotation } from '../../support/bone-rotation.ts';
import { corpusExports } from '../../support/corpus-exports.ts';
import { INGEST_CORPUS_ROOT } from '../../support/corpus-root.ts';
import { harnessTemp } from '../../support/harness-temp.ts';
import { gateTextsOf } from '../../support/model-probes.ts';
import { packageVersion } from '../../support/package-version.ts';
import { probeDetail } from '../../support/report.ts';
import { validate } from '../../support/supplier-journal.ts';
import { compile, f32, headerBoxNumber } from '../../../src/compile.ts';
import {
  diffSkeletons,
  diffSkeletonValues,
  movedValueMeasures,
  movedMeasures,
  movedAgnosticMeasures,
  movedReportedMeasures,
  valueFigures,
  valueTolerance,
  VALUE_EMITTED_GRID,
} from '../../../src/diff.ts';
import { ingest } from '../../../src/ingest.ts';
import { modelDocument } from '../../../src/model.ts';
import type { CompileResult } from '../../../src/types.ts';
import { skeletonValues } from '../../../src/validate.ts';
import { spineSetupBounds, loadOracleData } from '../../../tools/pose_oracle.ts';
import { type Say } from './round-trip.ts';

export function runCorpusRebuilds(say: Say) {
  // --- IG16–IG21: the corpus half — twelve skeletons nobody here wrote -------
  //
  // ⭐ The strongest reference this file has, and the one every case above is
  // structurally unable to reach. `IG00` holds every rig THIS REPOSITORY builds
  // to byte identity, which is a real contract and a narrow one: each of those
  // skeletons came out of `src/emit.ts`, so what it proves is that the
  // decompiler inverts the emitter — including any habit the two share. The
  // twelve exports under `examples/` were written by the Spine editor. Nobody
  // here chose their field order, their float spellings, which constructs they
  // use, or how densely they are keyed.
  //
  // 🚨 So the contract here is `diff` at 1.000 and NOT byte identity, and that
  // is a property of the input rather than a weakening chosen for comfort. An
  // editor export's header carries `hash` and `audio`, which the rig spec has no
  // field for and which `ingest` reports as HEADER_BOOKKEEPING; its `spine`
  // string is the editor's own build, which a rebuild restates as the version
  // rigc links (HEADER_REDERIVED). A byte comparison would differ on those three
  // fields for all twelve files and would be measuring the header, not the round
  // trip. `diff` is what compares the rest, measure by measure and by name.
  //
  // ⚠️ Every ratio-bearing measure gates, INCLUDING the `(reported)` ones that
  // gate nowhere else in this tree. That is not an oversight of `docs/GATE.md`'s
  // *What never gates*: that rule is about grading a TRANSCRIPTION, where a
  // measure no reading of the frames could decide must not decide a rung. Here
  // the reference is the very file the specs were read from, so `mesh_edges`
  // moving is not a candidate's entitlement — it is an edge list the decompiler
  // lost, and this is the one suite in a position to say so.
  //
  // ⚠️ Fetched, not tracked. An absent `examples/` is a HOLE and never a pass,
  // the way `IG11` and the `diff`, `bonedist`, `check` and mesh suites report
  // one. ⚠️ Measured, because the card assumed otherwise: a run with no corpus
  // exits **0**, not 2 — `tallyFaults`' per-suite floor fires on a suite that
  // says it RAN and then prints nothing, and a suite that says it did not run
  // and prints a SKIP saying so is an accounted-for state. A fresh clone with no
  // corpus is a green run by design (CLAUDE.md *The selftest and its fixtures*),
  // and nothing here changes that.
  const corpus = corpusExports();
  /** Every export's source and rebuild, kept for IG73–IG75's text-level reading at the end of this suite. */
  const corpusRebuilds: Array<{ label: string; sourceText: string; skeletonText: string; packText: string; findings: string[] }> = [];
  /** Each rebuilt export's editor residual — the largest distance between the box the editor wrote and `getBounds` over the export (issue #907, `withRuntimeBox`). */
  const editorResiduals: Array<{ label: string; residual: number; box: number[]; sourceText: string; rebuildText: string }> = [];
  if (corpus.length === 0) {
    console.log(`  SKIP  IG16–IG21 did not run: no editor export under ${INGEST_CORPUS_ROOT}.`);
    console.log('          run `bun run fetch-examples` and re-run this suite.');
    console.log(
      '          ⚠️ This is a HOLE in this run, not a pass — not one skeleton written outside this repository ' +
        'was ingested, rebuilt or diffed here.',
    );
  } else {
    /** Every export a case line was actually printed for. `IG17` is what reads it. */
    const readExports: string[] = [];
    /** Measure id → how many exports compared something (`total > 0`) under it. `IG18`. */
    const exercised = new Map<string, number>();
    /** Every ratio-bearing measure id the report defines, in the order it defines them. */
    const gatingIds: string[] = [];
    /** The same for the `(reported)` ones, kept apart so IG18 states both without a literal. */
    const reportedIds: string[] = [];
    /** How much each export actually gave the ratio-bearing measures to compare. IG18's spread. */
    const density: Array<{ label: string; over: number; of: number }> = [];
    /** Value measure id → how many exports compared something under it, and over how many values. `IG19`. */
    const valueCoverage = new Map<string, { exports: number; values: number }>();
    /** Every value measure id, in the order `diffSkeletonValues` defines them. */
    const valueIds: string[] = [];
    /**
     * One rebuilt export kept whole, for the three mutants below to plant into.
     * The FIRST one whose rebuild carries a bone with a non-zero `rotation` and
     * a bone with none — both of which IG20 and IG21 need — so that which export
     * they run on is decided by what the corpus contains rather than by a name
     * written here (`fixtures/public.ts`'s rule, on somebody else's art).
     */
    let plant: { label: string; skeletonText: string; atlasText: string; sourceText: string; packText: string } | null = null;
    for (const entry of corpus) {
      const sourceText = readFileSync(entry.path, 'utf8');
      const source = JSON.parse(sourceText) as Record<string, unknown>;
      const decompiled = ingest(source, {
        name: entry.name,
        art: 'none',
        source: basename(entry.path),
        version: packageVersion(),
      });
      const blockers = decompiled.findings.filter((f) => f.kind === 'blocker');
      const root = mkdtempSync(join(harnessTemp(), `rigc-corpus-${entry.name}-`));
      const specDir = join(root, 'S');
      mkdirSync(specDir, { recursive: true });
      const rigPath = join(specDir, 'rig.json');
      const motionPath = join(specDir, 'motion.json');
      writeFileSync(rigPath, `${JSON.stringify(decompiled.rig, null, 2)}\n`);
      writeFileSync(motionPath, `${JSON.stringify(decompiled.motion, null, 2)}\n`);

      // Which pack is "the example's own" is decided by RESOLVING against each
      // one in turn, never by matching its filename against the skeleton's —
      // `docs/INGEST.md` §0.2 is a whole section on why that heuristic is wrong,
      // and `spineboy/export` is the directory that proves it: two atlases, and
      // `spineboy-run.atlas` packs only what one animation needs. A refusal is
      // kept per candidate so a run where NO pack resolves prints what each one
      // said instead of the last one.
      let built: CompileResult | null = null;
      let pack = '';
      /** The pack that resolved, by path: the value walk parses the SOURCE against it. */
      let packPath = '';
      const refusals: string[] = [];
      for (const [index, candidate] of entry.packs.entries()) {
        const outDir = join(root, `B${index}`);
        mkdirSync(outDir, { recursive: true });
        try {
          built = compile({ rigPath, motionPath, outDir, atlasInPath: candidate });
          pack = basename(candidate);
          packPath = candidate;
          // The gate the by-hand loop ran as `rigc build`: compiled twice, so
          // A18's determinism claim is made over floats nobody in this
          // repository chose, and judged under `spine` — the profile for foreign
          // data, since the other rulebook is this project's own renderer policy
          // (`docs/INGEST.md` §3.3).
          const verdict = validate({
            skeletonText: built.skeletonText,
            atlasText: built.atlasText,
            atlasDir: outDir,
            declaredDurations: built.declaredDurations,
            rig: built.rig,
            modelText: modelDocument(built.model, built.skeletonText, built.atlasText),
            reEmit: gateTextsOf(compile({ rigPath, motionPath, outDir: join(root, `R${index}`), atlasInPath: candidate })),
            profile: 'spine',
          });
          if (verdict.failures.length > 0) {
            // The FIRST failure and a count, never all of them: a pack that
            // covers none of the skeleton fails one assertion per attachment,
            // and fifty of those on one line is how a real message gets lost.
            refusals.push(
              `${basename(candidate)}: compiled, then failed ${verdict.failures.length} assertion(s), the first ` +
                `${verdict.failures[0].assertion}: ${verdict.failures[0].detail.slice(0, 160)}`,
            );
            built = null;
            pack = '';
            packPath = '';
            continue;
          }
          break;
        } catch (err) {
          refusals.push(`${basename(candidate)}: ${(err as Error).message.split('\n')[0].slice(0, 160)}`);
        }
      }
      /** The packs that did not cover it, by name. The reasons are the FAIL branch's business. */
      const declined = refusals.map((line) => line.slice(0, line.indexOf(':')));

      // Issue #907: the reference is the export with its header box replaced by
      // `getBounds` of the export on the header's grid (`withRuntimeBox`) — a rebuild's box
      // is computed, and the editor's is its own arithmetic.
      const boxed = built === null ? null : withRuntimeBox(entry.label, sourceText, readFileSync(packPath, 'utf8'));
      const referenceText = boxed === null ? sourceText : boxed.text;
      if (boxed !== null && built !== null) editorResiduals.push({ label: entry.label, residual: boxed.residual, box: boxed.box, sourceText, rebuildText: built.skeletonText });
      const report = built === null ? null : diffSkeletons(JSON.parse(built.skeletonText), JSON.parse(referenceText));
      // The value level (issue #615). `diff` above compares structure over raw
      // JSON; this compares the numbers inside it, with the format's defaults
      // taken from the parser rather than from a table here — `skeletonValues`
      // reads both sides through spine-core and `diffSkeletonValues` compares
      // what it returns, under a tolerance derived from rigc's own 1e-6 grid and
      // the runtime's float32 storage.
      //
      // 🚨 It GATES here, and nowhere else. `docs/GATE.md`'s *What never gates*
      // keeps it out of a ladder verdict, because no reading of a rung's frames
      // could decide a bone `length` or a constraint `mix` at rest. The corpus
      // is the case that rule does not cover, for the reason IG16 already gives
      // about `mesh_edges`: the reference IS the file the specs were read from,
      // so a value that moved is a decompiler loss and there is nothing for a
      // candidate to be entitled to.
      const valueMeasures =
        built === null
          ? []
          : diffSkeletonValues(
              skeletonValues(built.skeletonText, built.atlasText),
              skeletonValues(referenceText, readFileSync(packPath, 'utf8')),
            );
      const movedValues = movedValueMeasures(valueMeasures);
      const valuesCompared = valueMeasures.reduce((n, m) => n + m.total, 0);
      for (const m of valueMeasures) {
        if (!valueIds.includes(m.id)) valueIds.push(m.id);
        const held = valueCoverage.get(m.id) ?? { exports: 0, values: 0 };
        if (m.total > 0) held.exports++;
        held.values += m.total;
        valueCoverage.set(m.id, held);
      }
      if (built !== null) {
        corpusRebuilds.push({
          label: entry.label,
          sourceText: referenceText,
          skeletonText: built.skeletonText,
          packText: readFileSync(packPath, 'utf8'),
          findings: decompiled.findings.map((f) => f.code),
        });
      }
      if (built !== null && plant === null && plantable(built.skeletonText)) {
        plant = {
          label: entry.label,
          skeletonText: built.skeletonText,
          atlasText: built.atlasText,
          sourceText: referenceText,
          packText: readFileSync(packPath, 'utf8'),
        };
      }
      const gating = report === null ? [] : report.sections.flatMap((s) => [...s.measures, ...(s.nameAgnostic?.measures ?? [])]);
      const moved = report === null ? [] : [...movedMeasures(report), ...movedAgnosticMeasures(report)];
      const movedReported = report === null ? [] : movedReportedMeasures(report);
      const reported = report === null ? [] : [...report.sections.flatMap((s) => s.reported?.measures ?? []), ...report.header.measures];
      const substantive = gating.filter((m) => m.total > 0);
      for (const [into, measures] of [[gatingIds, gating], [reportedIds, reported]] as const) {
        for (const m of measures) {
          if (!into.includes(m.id)) into.push(m.id);
          if (m.total > 0) exercised.set(m.id, (exercised.get(m.id) ?? 0) + 1);
        }
      }
      if (report !== null) density.push({ label: entry.label, over: substantive.length, of: gating.length });
      const figures = report === null ? '' : report.sections.map((s) => `${s.name} ${s.ratio.toFixed(3)}`).join(' · ');
      say(
        `IG16_AN_EDITOR_EXPORT_REBUILDS_FROM_ITS_DECOMPILED_SPECS_AT_1_000_ON_EVERY_MEASURE[${entry.label}]`,
        blockers.length === 0 && built !== null && moved.length === 0 && movedReported.length === 0 && movedValues.length === 0,
        built === null
          ? `${decompiled.findings.length} finding(s), ${blockers.length} blocker(s)` +
              (blockers.length === 0 ? '' : `: ${blockers.map((f) => `${f.code} at ${f.where}`).join('; ')}`) +
              `; NO REBUILD — ${entry.packs.length} pack(s) beside the export, each refused: ${refusals.join(' | ')}`
          : `${decompiled.findings.length} finding(s), ${blockers.length} blocker(s)` +
              (blockers.length === 0 ? '' : `: ${blockers.map((f) => `${f.code} at ${f.where}`).join('; ')}`) +
              `; rebuilt green through ${pack} (${entry.packs.length} pack(s) beside the export` +
              (declined.length === 0 ? '' : `, ${declined.length} of which does not cover it: ${declined.join(', ')}`) +
              '); ' +
              `${gating.length - moved.length}/${gating.length} ratio-bearing measure(s) at 1.000, ` +
              `${substantive.length} of them over something; ${reported.length - movedReported.length}/${reported.length} ` +
              `reported measure(s) at 1.000; ${figures}` +
              `\n          values: ${valueMeasures.length - movedValues.length}/${valueMeasures.length} measure(s) at ` +
              `1.000 over ${valuesCompared} compared value(s); ${valueFigures(valueMeasures)}` +
              (moved.length === 0 ? '' : `\n          MOVED: ${moved.join(', ')}`) +
              (movedReported.length === 0 ? '' : `\n          MOVED (reported): ${movedReported.join(', ')}`) +
              (movedValues.length === 0
                ? ''
                : `\n          MOVED (values): ${valueMeasures
                    .filter((m) => m.ratio < 1)
                    .map((m) => `${m.id} ${m.matched}/${m.total} — ${m.note ?? 'no note'}`)
                    .join('\n          ')}`),
        'the measurement issue #594 was opened to write down, which until now lived in a pull request body and so, ' +
          'by this repository\'s own rule about a decision nobody wrote into the tree, had not happened. One line ' +
          'per export, naming the pack it resolved through and any blocker by code, so that a file the decompiler ' +
          'cannot yet carry reads as known-by-name rather than as noise. The count of measures that compared ' +
          'SOMETHING is printed beside the total because `diff` scores an empty comparison 1.000 by definition: on ' +
          'a rig with no mesh and no constraint a third of this line is vacuous, and IG18 is what holds the corpus ' +
          'as a whole to putting something in front of every measure. ⭐ The `values:` line is the half none of ' +
          'that reaches (issue #615): 1.000 on all 49 structural measures is silent about the numbers inside the ' +
          'structure, so a decompiler that halved every rotation or mirrored every vertex read green here until ' +
          'this line existed',
      );
      readExports.push(entry.label);
    }

    // --- IG97-IG98: the header box is computed, not carried (issue #907) -------
    //
    // Since #907 a rebuild's header is the setup-pose bounding box rigc computes
    // (`headerBounds` in `src/compile.ts`), and IG16 reads every export against
    // a copy whose box is `getBounds` of the export on the header's grid
    // (`withRuntimeBox`). IG97 holds that copy's box to the rebuild's header at
    // tolerance 0, export by export, and plants the smallest edit — one float32
    // step on the rebuild's `width` — that it must see. IG98 is why the copy
    // exists at all: against the editor's own numbers the rebuild's box reads
    // below 4/4, and if it ever read 4/4 on every export the substitution would
    // be hiding nothing and could go.
    {
      const headerBoxOf = (text: string): number[] => {
        const h = (JSON.parse(text) as { skeleton: Record<string, unknown> }).skeleton;
        return [h.x, h.y, h.width, h.height].map((v) => (typeof v === 'number' ? v : Number.NaN));
      };
      const nudged = (text: string): string => {
        const j = JSON.parse(text) as { skeleton: { width: number } };
        const step = new Float32Array([j.skeleton.width]);
        new Uint32Array(step.buffer)[0] += 1;
        j.skeleton.width = f32(step[0]);
        return JSON.stringify(j);
      };
      const off = editorResiduals.flatMap((r) => {
        const got = headerBoxOf(r.rebuildText);
        const at = got.findIndex((v, i) => v !== r.box[i]);
        return at < 0 ? [] : [`${r.label}: the rebuild's header ${['x', 'y', 'width', 'height'][at]} is ${got[at]}, getBounds of its source on the header's grid is ${r.box[at]}`];
      });
      const plantSeen = editorResiduals.length > 0 && editorResiduals.every((r) => headerBoxOf(nudged(r.rebuildText)).some((v, i) => v !== r.box[i]));
      const worst = editorResiduals.reduce((m, r) => (r.residual > m.residual ? r : m), { label: '(none)', residual: 0 });
      const ig97Probes = [
        ...(editorResiduals.length > 0 ? [] : ['no export rebuilt, so no header was compared']),
        ...off,
        ...(plantSeen ? [] : ['a rebuild whose width was moved by one float32 step still read as the source\'s box']),
      ];
      const ig97Held = ig97Probes.length === 0;
      say(
        'IG97_EVERY_REBUILDS_HEADER_BOX_IS_GETBOUNDS_OF_ITS_SOURCE_EXPORT_ON_THE_HEADERS_GRID',
        ig97Held,
        probeDetail(
          ig97Held,
          ig97Probes,
          `${editorResiduals.length} rebuild(s), each header's four numbers equal to spine-core's getBounds over the export it was read from, on the header's grid (headerBoxNumber); ` +
            `the planted rebuild (width one float32 step up) was told apart on all ${editorResiduals.length}; the editor's own box sat at most ${worst.residual.toPrecision(3)} from getBounds (${worst.label})`,
          (count) => `${count} header(s) not the source's box:`,
        ),
        'issue #907: the header is the setup-pose bounding box, computed by rigc and held to getBounds — so what a ' +
          'rebuild owes its source is the box OF the source, and that needs every drawn vertex to be the source\'s to ' +
          'the bit. The editor\'s numbers are not that box: they are its own arithmetic over the same skeleton',
      );
      const editorScores = editorResiduals.map((r) => {
        const report = diffSkeletons(JSON.parse(r.rebuildText), JSON.parse(r.sourceText));
        const m = report.header.measures.find((x) => x.id === 'skeleton.bounds_box');
        return { label: r.label, matched: m?.matched ?? -1, total: m?.total ?? -1 };
      });
      const below = editorScores.filter((e) => e.matched < e.total);
      const ig98Held = editorScores.length > 0 && below.length > 0 && editorScores.every((e) => e.total === 4);
      say(
        'IG98_AGAINST_THE_EDITORS_OWN_NUMBERS_A_REBUILDS_BOX_READS_BELOW_4_OF_4',
        ig98Held,
        `${below.length} of ${editorScores.length} rebuild(s) read \`bounds_box\` below 4/4 against the export as the editor wrote it: ` +
          editorScores.map((e) => `${e.label} ${e.matched}/${e.total}`).join(', '),
        'the reason IG16 reads a copy of each export with getBounds in its header rather than the export itself: the ' +
          'editor\'s box differs from getBounds by its arithmetic. Two-sided, because a substitution that hides nothing ' +
          'is a reading nobody needs — if every export ever read 4/4 here, the copy could go',
      );
    }

    // --- IG17: the positive control the card asked for ------------------------
    //
    // Derived from the directory at BOTH ends: `corpusExports` walks it, and this
    // walks it again and compares against the labels the loop actually printed a
    // line for. Two-sided, because the two failures are different — an export the
    // loop dropped (a `continue` on a shape nobody anticipated) and an export
    // measured twice (a directory walked once per pack, say) are the same count
    // apart in opposite directions, and only the multiset catches both.
    const onDisk: string[] = [];
    for (const example of readdirSync(INGEST_CORPUS_ROOT).sort()) {
      const dir = join(INGEST_CORPUS_ROOT, example, 'export');
      if (!existsSync(dir)) continue;
      for (const file of readdirSync(dir).sort()) if (file.endsWith('.json')) onDisk.push(`${example}/${file}`);
    }
    const missed = onDisk.filter((label) => !readExports.includes(label));
    const twice = readExports.filter((label, at) => readExports.indexOf(label) !== at);
    say(
      'IG17_EVERY_SKELETON_IN_THE_CORPUS_DIRECTORY_WAS_READ_AND_EACH_OF_THEM_EXACTLY_ONCE',
      onDisk.length > 0 && missed.length === 0 && twice.length === 0,
      `${onDisk.length} \`export/*.json\` file(s) under ${INGEST_CORPUS_ROOT}, ${readExports.length} case line(s) ` +
        `printed above` +
        (missed.length === 0 ? '' : `; NOT READ: ${missed.join(', ')}`) +
        (twice.length === 0 ? '' : `; READ TWICE: ${twice.join(', ')}`),
      'the control this half would be worthless without: every clause above is about the exports that WERE read, ' +
        'so a loop that quietly stopped at the first directory would print nothing but passes. The expected set is ' +
        'the directory rather than a number kept here, which is what makes `fetch-examples` adding a thirteenth ' +
        'export a thirteenth case line and not an edit to this file',
    );

    // --- IG18: what stops "1.000 on everything" from being vacuous ------------
    const defined = [...gatingIds, ...reportedIds];
    const never = defined.filter((id) => (exercised.get(id) ?? 0) === 0);
    const thin = defined.filter((id) => (exercised.get(id) ?? 0) < corpus.length);
    const ranked = [...density].sort((a, b) => a.over - b.over);
    const leanest = ranked[0];
    const densest = ranked[ranked.length - 1];
    say(
      'IG18_EVERY_MEASURE_THE_REPORT_DEFINES_IS_COMPARED_OVER_SOMETHING_BY_AT_LEAST_ONE_EXPORT',
      defined.length > 0 && density.length > 0 && never.length === 0,
      `${defined.length - never.length}/${defined.length} measure(s) the report defines ` +
        `(${gatingIds.length} ratio-bearing + ${reportedIds.length} reported) compared something on at least one ` +
        `export; ${thin.length} of them are vacuous on at least one` +
        (leanest === undefined || densest === undefined
          ? ''
          : `. The spread over this corpus: ${leanest.label} compared ${leanest.over} of ${leanest.of} ` +
            `ratio-bearing measure(s), ${densest.label} ${densest.over} of ${densest.of}`) +
        (never.length === 0 ? '' : `; VACUOUS ON EVERY EXPORT: ${never.join(', ')}`),
      '`diff` scores a comparison of nothing against nothing as 1.000 — `ratioOf` returns 1 when the total is 0 — ' +
        'so IG16\'s green is worth exactly what the corpus put in front of each measure, and on the leanest export ' +
        'a large minority of that line is vacuous by construction (no mesh, no constraint, no event). The spread is ' +
        'printed rather than described so that nobody has to keep it in step: this goes red the day the corpus ' +
        'stops carrying a construct, which is a different day from any measure breaking',
    );

    // --- IG19–IG21: the value level, and the three things it needs to be a gate
    //
    // ⭐ The card these three answer (issue #615) is what IG16's green did NOT
    // say. `diff` compares structure, so a decompiler that halved every
    // rotation, dropped every bone's `length` or mirrored every vertex read
    // **1.000 on all 49 measures** — and on an editor export nothing else was
    // watching, because `IG00`'s byte identity only holds for rigs rigc emitted.
    //
    // Three cases, because a value comparison can be wrong in three ways and
    // each of them looks like green:
    //
    //   IG19  it compared nothing            coverage, and a second parse of one file
    //   IG20  it cannot see a moved value    a planted loss, with the structure held at 1.000
    //   IG21  its tolerance admits anything  the two sides of the line, one grid step apart
    //
    // 🔒 IG21 is the one that keeps the other two honest. A tolerance is a claim
    // about what a gate will refuse, and a bound nobody has seen refuse
    // anything is a bound that could be a mile wide.
    const identity =
      plant === null
        ? []
        : diffSkeletonValues(skeletonValues(plant.sourceText, plant.packText), skeletonValues(plant.sourceText, plant.packText));
    const identityMoved = movedValueMeasures(identity);
    const identityOver = identity.reduce((n, m) => n + m.total, 0);
    const coveredNever = valueIds.filter((id) => (valueCoverage.get(id)?.exports ?? 0) === 0);
    const coveredThin = valueIds.filter((id) => (valueCoverage.get(id)?.exports ?? 0) < corpus.length);
    say(
      'IG19_EVERY_VALUE_MEASURE_COMPARED_SOMETHING_AND_A_SECOND_PARSE_OF_ONE_FILE_MOVES_NOTHING',
      valueIds.length > 0 && plant !== null && coveredNever.length === 0 && identityMoved.length === 0 && identityOver > 0,
      `${valueIds.length - coveredNever.length}/${valueIds.length} value measure(s) compared something on at least ` +
        `one export, ${coveredThin.length} of them vacuous on at least one; over the corpus ` +
        `${valueIds.map((id) => `${id.slice(id.indexOf('.') + 1)} ${valueCoverage.get(id)?.values ?? 0}`).join(' · ')}` +
        (plant === null
          ? '; NO EXPORT WAS PLANTABLE, so the identity control did not run'
          : `; and ${plant.label} parsed twice, independently, compares ${identityOver} value(s) at 1.000`) +
        (coveredNever.length === 0 ? '' : `; VACUOUS ON EVERY EXPORT: ${coveredNever.join(', ')}`) +
        (identityMoved.length === 0 ? '' : `; A SECOND PARSE MOVED: ${identityMoved.join(', ')}`),
      'IG18\'s argument, one level down, plus the control only this half needs. The coverage clause is the same ' +
        'one: a measure nothing put a value in front of is a 1.000 nobody earned. The identity clause is for the ' +
        'walk itself — two independent parses of ONE file must read the same values, which is what refuses a path ' +
        'built from anything the runtime numbers per process. `VertexAttachment.id` is exactly that, and it reaches ' +
        '`DeformTimeline.getPropertyIds()`, so a walk keyed on property ids leaves every deform timeline of the ' +
        'second parse unpaired — measured, before the key was changed to the resolved owner',
    );

    // IG20 — the plant the card asked for, made permanent. The mutation is
    // DERIVED from the rebuild (the first bone carrying a non-zero rotation),
    // never a name or a number written here: the corpus is somebody else's art
    // and a literal in it is what made this file unrunnable elsewhere once.
    const halved = plant === null ? null : halveFirstBoneRotation(plant.skeletonText);
    const halvedStructure = plant === null || halved === null ? null : diffSkeletons(JSON.parse(halved.text), JSON.parse(plant.sourceText));
    const halvedValues =
      plant === null || halved === null
        ? []
        : diffSkeletonValues(skeletonValues(halved.text, plant.atlasText), skeletonValues(plant.sourceText, plant.packText));
    const halvedStructureMoved =
      halvedStructure === null
        ? []
        : [...movedMeasures(halvedStructure), ...movedAgnosticMeasures(halvedStructure), ...movedReportedMeasures(halvedStructure)];
    const halvedValuesMoved = movedValueMeasures(halvedValues);
    const bonesNote = halvedValues.find((m) => m.id === 'values.bones')?.note ?? '(no note)';
    say(
      'IG20_A_DECOMPILER_THAT_HALVES_A_ROTATION_IS_CAUGHT_BY_NAME_WHILE_THE_STRUCTURE_STAYS_AT_1_000',
      halved !== null &&
        halvedStructureMoved.length === 0 &&
        halvedValuesMoved.join(',') === 'values.bones' &&
        bonesNote.includes(halved.bone),
      halved === null
        ? 'no export in this corpus rebuilt into a skeleton with a bone rotation to halve'
        : `${plant?.label}: bone "${halved.bone}" rotation ${halved.was} → ${halved.now}; structure moved ` +
          `[${halvedStructureMoved.join(', ')}], values moved [${halvedValuesMoved.join(', ')}]\n          ${bonesNote}`,
      'the whole of issue #615 in one case. The edit is invisible to every structural measure — same bones, same ' +
        'parents, same order, same timelines — so before this the twelve stayed green through it, and the report ' +
        'said 1.000 on all 49 measures over a rig posed differently from the one it was read from. ⚠️ The pair ' +
        'with `length` is worth knowing: DROPPING a length moves `bones.length_present`, because presence is ' +
        'structural — it is the MAGNITUDE that nothing was reading, which is why the plant moves a number rather ' +
        'than removing one',
    );

    // IG21 — the tolerance, from both sides, on a value the file does not state
    // at all. The edit is `k` steps of rigc's own 1e-6 grid, where `k` is the
    // smallest count the tolerance cannot admit at that magnitude: derived from
    // the two exported constants, so a wider tolerance moves the control with it
    // rather than leaving it asserting yesterday's bound.
    const admitted = Math.floor(valueTolerance(0) / VALUE_EMITTED_GRID);
    const refused = admitted + 1;
    const grid = plant === null ? null : boneWithNoRotation(plant.skeletonText);
    const measuredAt = (steps: number): { moved: string[]; note: string } => {
      if (plant === null || grid === null) return { moved: [], note: '(not run)' };
      const text = writeBoneRotation(plant.skeletonText, grid, steps * VALUE_EMITTED_GRID);
      const values = diffSkeletonValues(skeletonValues(text, plant.atlasText), skeletonValues(plant.sourceText, plant.packText));
      return { moved: movedValueMeasures(values), note: values.find((m) => m.id === 'values.bones')?.note ?? '(no note)' };
    };
    const under = measuredAt(admitted);
    const over = measuredAt(refused);
    say(
      'IG21_THE_TOLERANCE_ADMITS_THE_EMITTED_GRID_AND_REFUSES_THE_SMALLEST_STEP_ABOVE_IT',
      grid !== null && under.moved.length === 0 && over.moved.join(',') === 'values.bones' && over.note.includes(grid),
      grid === null
        ? 'no export in this corpus rebuilt into a skeleton with a bone that states no rotation'
        : `${plant?.label}: bone "${grid}" states no rotation, so the parser's own default is what it is compared ` +
          `against. ${admitted} grid step(s) of ${VALUE_EMITTED_GRID} moved [${under.moved.join(', ')}]; ` +
          `${refused} moved [${over.moved.join(', ')}]\n          ${over.note}`,
      'a tolerance is a claim about what a gate REFUSES, and one nobody has watched refuse anything could be a ' +
        'mile wide. Both terms of it are derived — rigc evaluates its closed-form models onto a 1e-6 grid ' +
        '(`onModelGrid`, the one absolute grid it still emits on since #716 made every other number its float\'s ' +
        'shortest name) and spine-core holds frames, curves and vertices in a Float32Array — so the step that must ' +
        'be admitted is the grid itself and the smallest one that must not be is the next. ⭐ It plants on a bone the file gives no rotation at all, which makes the case say a ' +
        'second thing: the value it is compared against is the parser\'s default, and no table here states it',
    );
  }

  return { corpus, corpusRebuilds };
}

export type CorpusRebuilds = ReturnType<typeof runCorpusRebuilds>;

/**
 * Whether a rebuilt export can carry IG20's and IG21's plants: one bone with a
 * non-zero `rotation` to halve, and one with none, so that the tolerance case
 * lands on a field the file does not state.
 */
function plantable(skeletonText: string): boolean {
  const bones = boneList(skeletonText);
  return bones.some((b) => typeof b.rotation === 'number' && b.rotation !== 0) && bones.some((b) => b.rotation === undefined);
}

/** The `bones` array of a skeleton file, as plain records. */
function boneList(skeletonText: string): Array<Record<string, unknown>> {
  const parsed = JSON.parse(skeletonText) as Record<string, unknown>;
  const bones = parsed.bones;
  return Array.isArray(bones) ? (bones.filter((b) => typeof b === 'object' && b !== null) as Array<Record<string, unknown>>) : [];
}

/** IG20's edit: the first bone with a non-zero rotation, halved. `null` when there is none. */
function halveFirstBoneRotation(skeletonText: string): { text: string; bone: string; was: number; now: number } | null {
  const parsed = JSON.parse(skeletonText) as Record<string, unknown>;
  const bones = Array.isArray(parsed.bones) ? (parsed.bones as Array<Record<string, unknown>>) : [];
  for (const bone of bones) {
    const was = bone.rotation;
    if (typeof was !== 'number' || was === 0) continue;
    bone.rotation = was / 2;
    return { text: JSON.stringify(parsed), bone: String(bone.name), was, now: was / 2 };
  }
  return null;
}

/** IG21's bone: the first that states no rotation, so the parser's default is the reference. */
function boneWithNoRotation(skeletonText: string): string | null {
  for (const bone of boneList(skeletonText)) if (bone.rotation === undefined) return String(bone.name);
  return null;
}

/**
 * An editor export with its header's box replaced by the box rigc writes for
 * it (issue #907): spine-core's `getBounds` over the export itself — no skin
 * set, `Physics.none`, no clipper (`spineSetupBounds`) — on the header's grid (`headerBoxNumber`),
 * spelled in place of the four numbers the editor wrote, every other byte the
 * export's. The corpus suite diffs a rebuild against THIS, because since #907
 * a rebuild's header is not carried from its source but computed, and the
 * editor's own box is its own arithmetic: on the twelve examples it sits up to
 * 0.0071 units from `getBounds` over the same file (`residual`, the largest of
 * the four distances). Diffing against the editor's numbers would measure the
 * editor's arithmetic, not the round trip; diffing against `getBounds` of the
 * SOURCE holds the rebuild's header to the box of the file it was read from,
 * at tolerance 0 — which is a strictly stronger reading than "carried", since
 * it needs every vertex the rebuild draws to be the source's to the bit.
 *
 * Refused by name when the export states no box, or a field outside the one
 * spelling every example uses (`"x": <number>` inside the header block): a
 * substitution that silently did nothing would put the editor's numbers back.
 */
function withRuntimeBox(label: string, sourceText: string, packText: string): { text: string; box: number[]; residual: number } {
  const bounds = spineSetupBounds(loadOracleData(sourceText, packText, label));
  if (bounds === null) throw new Error(`${label}: spine-core bounded nothing, so there is no box to put in the header`);
  const box = bounds.map(headerBoxNumber);
  const open = sourceText.indexOf('"skeleton"');
  const close = sourceText.indexOf('}', open);
  if (open < 0 || close < 0) throw new Error(`${label}: no "skeleton" header block to substitute in`);
  let head = sourceText.slice(open, close);
  const header = (JSON.parse(sourceText) as { skeleton: Record<string, unknown> }).skeleton;
  let residual = 0;
  (['x', 'y', 'width', 'height'] as const).forEach((key, i) => {
    const pattern = new RegExp(`("${key}":\\s*)(-?[0-9][0-9.eE+-]*)`);
    if (typeof header[key] !== 'number' || !pattern.test(head)) throw new Error(`${label}: the header does not state "${key}" as a number, so the substitution has nothing to replace`);
    residual = Math.max(residual, Math.abs((header[key] as number) - bounds[i]));
    head = head.replace(pattern, (_m, lead: string) => `${lead}${JSON.stringify(box[i])}`);
  });
  return { text: sourceText.slice(0, open) + head + sourceText.slice(close), box, residual };
}
