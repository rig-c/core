import { buildContourRig, CONTOUR_ATTACHMENT } from '../support/contour-probes.ts';
import { reportCase } from '../support/report.ts';
import { validate, threadedModel } from '../support/supplier-journal.ts';
import { checkAuthoredMeshAndWinding } from './contour-mesh/authored-mesh.ts';
import { checkContourArtifact, checkContourDeterminism } from './contour-mesh/contour-artifact.ts';
import { checkDepthSheet } from './contour-mesh/depth-sheet.ts';
import { checkFieldConvergence } from './contour-mesh/field-convergence.ts';
import { checkGeneratorBudget, checkPlacementAndRefusals } from './contour-mesh/generator-placement.ts';
import { checkGrid } from './contour-mesh/grid.ts';
import { checkSilhouettePinch } from './contour-mesh/pinch.ts';
import { checkScaledPages } from './contour-mesh/scaled-pages.ts';
import { checkSoftMask } from './contour-mesh/soft-mask.ts';
import { checkTurnCeilings } from './contour-mesh/turn-ceiling.ts';

function runContourMeshSuite(): number {
  let bad = 0;
  console.log('\n── contour meshes and the rig-spec generator path (self-contained) ──');
  const say = (name: string, ok: boolean, detail: string, why: string): void => {
    bad += reportCase(name, ok, detail, why);
  };

  const build = buildContourRig(CONTOUR_ATTACHMENT);
  const gate = validate({
    skeletonText: build.result.skeletonText,
    atlasText: build.result.atlasText,
    atlasDir: build.opts.outDir,
    declaredDurations: build.result.declaredDurations,
    modelText: threadedModel(build.result, build.result.atlasText),
    rig: build.result.rig,
    profile: 'rig-play',
  });
  const emitted = build.result.meshes[0];
  say(
    'CT00_CONTROL_A_CONTOUR_MESH_COMPILES_AND_GATES_GREEN',
    gate.failures.length === 0 &&
      gate.passed.includes('A21_MESH_RIM_PINNED') &&
      emitted?.kind === 'contour' &&
      emitted.triangles > 0,
    gate.failures.length === 0
      ? `${gate.passed.length} assertions ran under the renderer profile; slot "${emitted?.slot}" is a ` +
          `${emitted?.kind} of ${emitted?.vertices} vertices / ${emitted?.triangles} triangles, and ` +
          `A21_MESH_RIM_PINNED ${gate.passed.includes('A21_MESH_RIM_PINNED') ? 'ran' : 'did NOT run'}`
      : `[${gate.failures.map((f) => `${f.assertion}: ${f.detail}`).join('; ')}]`,
    'the generator used to be a NotImplementedError naming itself; everything below would be vacuous without this',
  );
  if (gate.failures.length > 0 || !emitted) {
    // Issue #533 removed a hardcoded count of unrun controls. The tally uses
    // the cases that actually printed, so report the skip and return the
    // failures observed so far.
    console.log(
      '  SKIP  CT_EVERY_CONTROL_BELOW_CT00  (the contour rig did not gate green, so nothing below it had a mesh, ' +
        'a triangulation or an artifact to measure)',
    );
    return bad;
  }

  checkContourArtifact(say, build);
  const { ring, ribbon } = checkPlacementAndRefusals(say);
  checkSilhouettePinch(say);
  checkDepthSheet(say);
  checkSoftMask(say);
  checkTurnCeilings(say);
  const gridBuild = checkGrid(say);
  checkFieldConvergence(say);
  checkContourDeterminism(say, build);
  checkAuthoredMeshAndWinding(say, { build, gridBuild, ring, ribbon });
  checkGeneratorBudget(say);
  checkScaledPages(say);

  return bad;
}

export { runContourMeshSuite };
