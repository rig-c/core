import { parseAtlasText } from '../../atlas.ts';
import { type CompileOptions } from '../../compile.ts';
import { CoreInputError } from '../../core/index.ts';
import { surveyOfBuild } from '../../deformbuild.ts';
import { deformReportBlock } from '../../deformreport.ts';
import { type DeformSurvey, type DeformSurveySource } from '../../deformsurvey.ts';
import { modelDocument } from '../../model.ts';
import { attachmentRegionJoins } from '../../region_joins.ts';
import { type CompileResult } from '../../types.ts';
import { ExplainError, PAGE_GRID_UNLOCATED } from '../shared.ts';

/**
 * The `DEFORM` report block — what each deform key does to the geometry, per key
 * and then per animation (issue #316).
 *
 * ## Why this is a report and not an assertion
 *
 * Because a 3× stretch is a real thing to author, for the same reason issue #277
 * settled mesh coverage as a printed figure on authored geometry rather than a
 * bar. The one deformed-geometry fault that has no legitimate counter-example is
 * the fold, and that one already IS an assertion —
 * `A39_DEFORM_KEEPS_TRIANGLE_WINDING`. What this block adds is **the approach to
 * that wall**: FACE §4.2's table of ratios down to the fold at 31.37° was
 * measured by rendering seven variants of `gallery/portrait` and looking at them,
 * and `0.637` was a number an author derived from the closed form rather than one
 * the tool printed.
 *
 * ## It quotes; it does not re-derive
 *
 * - the reversal and collapse counts are the **survey's**, which is A39's own
 *   survey ([`src/deformmeasure.ts`](src/deformmeasure.ts)) — one measurement,
 *   two readers, so the block and the gate cannot disagree about a fold;
 * - 🔒 and so is **the frame each key was posed in** (issue #407), which every
 *   `DEFORM` line now names: `on a track`, or the slider that applies the
 *   animation and the dial value its own mapping had to be inverted to. The
 *   derivation moved and the report had to move with it — a block that went on
 *   printing the same figures under a changed meaning would be worse than the
 *   red it replaced;
 * - a key's model is the **compiler's** `transform` report (§4.11.1), so the
 *   block names the same `kind` and parameters the spec stated;
 * - the fold ANGLE is nowhere here. It is A39's, derived at run time from the
 *   grid, and a second copy of it printed beside a ratio would be a number that
 *   goes stale when somebody moves a column;
 * - and a key the gate read **no winding** off — because the slot draws no pixels
 *   of the mesh at that key's own time (issue #401) — says so on a `skipped` line
 *   with the survey's own sentence, and is kept out of the rollup's counts,
 *   because that line ends by claiming A39 reads the same two;
 * - the **spans** between the keys are the survey's too (issue #403). A `BETWEEN`
 *   line appears wherever the closed form found a fold at a time no key lands
 *   on, whether the gate refuses it or passes it over because nothing is drawn
 *   there — and a `spans` line says how many were scanned even when nothing was
 *   found, because a scan that ran and found nothing has to be distinguishable
 *   from a scan that never ran.
 *
 * ## And what it deliberately does not print
 *
 * **Deformed coverage**, which #296 asked for. The coverage figure is rasterised
 * from the attachment's **uvs** against the part's alpha, and a deform moves
 * positions and never uvs — so it is identical at every key by construction, and
 * a `coverage 100.00% (setup 100.00%)` line would be a tautology wearing a
 * measurement's clothes. The header line says so and points at `meshes`, because
 * an author who came here asking whether their deform broke the coverage
 * deserves the answer rather than a silence. What does move is the stretch.
 */
export function deformReportLines(result: CompileResult, exempt: ReadonlySet<string>, source: 'auto' | DeformSurveySource, label: string): string[] {
  // Read and posed through rigc's own core over the model document the build carries (issues #969, #1019) —
  // spine-core is not touched — and through spine-core under `--poser spine` or when the core refuses the
  // document, which the block then names; `tools/survey_hashes.ts` holds the two to one block. The block
  // itself is `deformReportBlock` (`src/deformreport.ts`), so a control renders it off either reader's survey.
  const input = { skeletonText: result.skeletonText, atlasText: result.atlasText, modelText: modelDocument(result.model, result.skeletonText, result.atlasText), label: `the deform survey of ${label}` };
  let survey: DeformSurvey;
  try {
    survey = surveyOfBuild(input, new Set(), source);
  } catch (err) {
    // `--poser core` on a build the core refuses: a refusal of the invocation, as `render` and `check` give it.
    if (source === 'model' && err instanceof CoreInputError) throw new ExplainError(`--poser core: the core refused to pose the deform survey's model document — ${err.message}`);
    throw err;
  }
  return deformReportBlock(survey, result.deformTransforms, exempt);
}

/**
 * Refuse a compiled pair whose art `explain` cannot pose through, by name.
 *
 * 🚨 `explain` poses the rig — `deformReportLines` measures what each deform key
 * did — and spine-core's reading of the pair resolves EVERY attachment against
 * the atlas, whether or not anything deforms it. (Since issue #1019 a build's
 * survey is read off its model document and posed by the core, which resolves
 * nothing against the atlas; spine-core reads it under `--poser spine` and on a
 * fallback, and this refusal is unchanged and comes before either.) On the specs
 * `ingest --art none` writes there is nothing to resolve against: the entries
 * state a size and name no `image`, so the compile atlases nothing, and the load
 * threw the runtime's own `Region not found in atlas: rear-upper-arm (attachment:
 * rear-upper-arm)` with a spine-core stack trace under it and exit 1 (measured on
 * `examples/spineboy/export/spineboy-ess.json`, issue #697). That is the tool
 * telling an agent about its own internals instead of about the rig, on the one
 * input `docs/INGEST.md` §2.0 documents as the route through a foreign skeleton.
 *
 * ⭐ Both halves of the join are rigc's own readers rather than a second opinion
 * on somebody else's format: the walk is `attachmentRegionJoins`, which `PS127`
 * measures against the loader's own `findRegion` calls, and the region names come
 * from `parseAtlasText`, which is what `--atlas-in` already resolves against.
 * Names are compared EXACTLY — as `A08` compares them and as `findRegion`
 * matches them — so a padded region name is a miss on both sides.
 *
 * ⚠️ What it deliberately does not do is catch the pose. A blanket `try` around
 * `skeletonDataFromText` would convert any exception the runtime raises into a
 * sentence claiming the cause is missing art, and a rigc defect reported under
 * somebody else's name is the doctrine's second bullet inverted. This refuses
 * the case it can NAME, before a line of the report is printed, and leaves
 * anything else to arrive as itself.
 */
function refuseUnposableArt(result: CompileResult, opts: CompileOptions): void {
  const regionNames = parseAtlasText(result.atlasText).pages.flatMap((page) => page.regions.map((region) => region.name));
  const have = new Set(regionNames);
  const misses: Array<{ at: string; attachment: string; lookup: string }> = [];
  let lookups = 0;
  for (const join of attachmentRegionJoins(JSON.parse(result.skeletonText))) {
    // A `sequence` this walk will not guess at names no region it can check, and
    // `A08` passes over it for the same reason.
    if (join.lookups === null) continue;
    for (const lookup of join.lookups) {
      lookups++;
      if (!have.has(lookup)) {
        misses.push({
          at: `skin "${join.skin}" slot "${join.slot}" placeholder "${join.placeholder}"`,
          attachment: join.name,
          lookup,
        });
      }
    }
  }
  if (misses.length === 0) return;
  const first = misses[0];
  // Reported because it was measured, and absent where there is none — `A08`'s
  // own near-miss clause, in `A08`'s own words.
  const near = regionNames.find((region) => region.trim().toLowerCase() === first.lookup.toLowerCase());
  const has =
    regionNames.length === 0
      ? 'it declares no region at all'
      : `it declares ${regionNames.length} region(s) and none of them is that${
          near === undefined ? '' : `, though it does have ${JSON.stringify(near)}`
        }`;
  const remedy =
    opts.atlasInPath === undefined
      ? 'Art reaches a compile two ways and this run took neither: `--atlas-in <pack.atlas>` resolves the parts ' +
        'against a pack somebody already made, and an "image" per attachment resolves them as loose PNGs under ' +
        '`--images <dir>` — a spec that states a size and names no image is what `ingest --art none` writes, and ' +
        '`--atlas-in` is what reads it'
      : `Either the spec's region name or ${opts.atlasInPath} is the one that moved: fix the name, or point ` +
        '`--atlas-in` at the pack that has it';
  throw new ExplainError(
    `${first.at}: attachment ${JSON.stringify(first.attachment)} wants region ${JSON.stringify(first.lookup)}, ` +
      `which this build's atlas does not have (${has}). \`explain\` poses the rig to measure its deform keys and a ` +
      `pose resolves every attachment against the atlas, so there is nothing to pose it against. ${remedy}. ` +
      `${misses.length} of ${lookups} attachment lookup(s) here resolve to no region.`,
  );
}

export function checkExplainArt(result: CompileResult, opts: CompileOptions): void {
  // Before a line of the report, rather than at the pose two hundred lines in:
  // the blocks that need the art — DEFORM, meshes, dropped states — all sit
  // BELOW the pose, so a run that printed the bone and timeline dump and then
  // refused would be a report missing everything the missing art decides, with
  // the sentence saying so scrolled off the top. It is the invocation that has
  // to change, so it is refused before the report it cannot finish (issue #697).
  refuseUnposableArt(result, opts);
  // 📐 **A page whose file is not its declared size is said where the report
  // starts, and nothing is refused for it** (issue #750). `explain` never
  // gates, so on such a pack nothing stood between the region lift and the
  // figures it fed: the mesh block printed a fit taken off another part of the
  // page. The pack still compiles — a runtime draws it, and most of this report
  // (bones, slots, timelines) reads no texel at all — so the page is named
  // here, once, with the ratio `A06` refuses it by, and every figure that WOULD
  // have been taken off its texels is withheld on its own line and says so.
  // `build` prints no such line: `A06` is its statement of the same fact.
  for (const grid of result.pageGrids) {
    console.log(
      `  ..    ${grid.said}: every figure below taken off this page's texels is withheld, and says so where it ` +
        `would have stood. ${PAGE_GRID_UNLOCATED}`,
    );
  }
}
