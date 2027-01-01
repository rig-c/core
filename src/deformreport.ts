/**
 * The `DEFORM` report block `rigc explain` prints (issue #316), as a function of
 * the deform survey alone (issue #969): moved out of `cli.ts` whole, so that a
 * control can render it off a survey taken through either poser — spine-core
 * over the Spine skeleton, rigc's own core over the model document — and hold
 * the two blocks to each other. `cli.ts`'s `deformReportLines` states why the
 * block is a report and not an assertion, and what it deliberately leaves out.
 */
import type { CompileResult } from './types.ts';
import type { DeformSurvey } from './deformsurvey/types.ts';
import { appendDeformKeys } from './deformreport/keys.ts';
import { appendDeformRollups } from './deformreport/rollups.ts';
import { appendDeformFolds } from './deformreport/spans.ts';

/** The block, off `survey` — `cli.ts`'s `deformReportLines` says what each line is and why. */
export function deformReportBlock(survey: DeformSurvey, deformTransforms: CompileResult['deformTransforms'], exempt: ReadonlySet<string>): string[] {
  if (survey.timelines === 0) return [];
  const out: string[] = ['', 'deform  (what each key does to the geometry — figures with names, never a bar; issue #316)'];
  // A survey that fell back from the reader it was meant to use says so where it is read (issue #1019): the
  // figures are the same survey either way, and a fallback nobody can see is a second opinion nobody asked for.
  if (survey.source.why !== null) out.push(`  ..    read and posed through ${survey.source.used}: ${survey.source.why}`);
  // The legend costs six lines and is worth them exactly once — on a report that
  // has figures in it. A bounding box or a clipping polygon deformed and nothing
  // else gets the reason it has no figures and no essay about them.
  if (survey.keys.length) {
    out.push(
      '  ..    every key measured at its OWN time against the same pose with the deform CLEARED, so the',
      '  ..    denominator is 1.000 by definition and a NEGATIVE area ratio IS a reversed triangle',
      '  ..    the FRAME is on each key line: on a track, or the slider that applies the animation with the',
      '  ..    dial value its mapping was inverted to — a slider picks the time, so the key\'s time IS it',
      '  ..    stretch is the two singular values of the map from the cleared triangle to the deformed one —',
      '  ..    the worst stretch and the worst squash the drawing takes there; their product is |area ratio|',
      '  ..    coverage is NOT here: it is rasterised from the uvs, which no deform moves, so the figure on',
      '  ..    the `meshes` line below is already the deformed one',
    );
  }
  if (survey.notAMesh.length) {
    out.push(`  ..    ${survey.notAMesh.join(', ')} deform an attachment with no triangles — nothing to measure`);
  }
  appendDeformKeys(out, survey.keys, deformTransforms, exempt);
  appendDeformFolds(out, survey.spans, exempt);
  appendDeformRollups(out, survey);
  // ⚠️ And the spans that were NOT scanned, once, because a scan that did not
  // run has to be distinguishable from one that ran and found nothing — the same
  // rule the line above keeps, on the other side of it (issue #407).
  if (survey.spansNotScanned) {
    out.push(
      `  ..      ${survey.spansNotScanned} span(s) NOT scanned: one of the two keys bounding each is at a time no ` +
        'dial selects, so the interpolation between them is between two poses of some other time',
    );
  }
  return out;
}
