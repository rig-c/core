import { gateProbe } from '../support/gate-probe.ts';
import { writeProbeRig } from '../support/probe-rig.ts';
import { reportCase } from '../support/report.ts';
import { STATIC_MOTION } from '../support/static-motion.ts';
import { runStaticPoseCases } from './static-rig/static-pose.ts';
import { runRoundTripReportCases, runMissingSubjectCases, runPageSizeCases } from './static-rig/validation-report.ts';
import { runStageDeclarationCases, runStageCropCases } from './static-rig/stage.ts';
import { runPagelessAtlasCases, runAtlasBlankLineCases } from './static-rig/atlas-layout.ts';
import { runTwoColourTintCases } from './static-rig/two-colour-tint.ts';
import { runLinkedMeshCases } from './static-rig/linked-mesh.ts';
import { runSeparableColourCases } from './static-rig/separable-colour.ts';
import { runStoredKeyTimeCases } from './static-rig/stored-key-times.ts';
import { runFloat32EmissionCases } from './static-rig/float32-emission.ts';
import { runEditorObjectKeyOrderCases, runEditorMeshAndSkinKeyOrderCases } from './static-rig/editor-key-order.ts';
import { runParserDefaultCases } from './static-rig/parser-defaults.ts';
import { runPolygonEncodingCases } from './static-rig/polygon-encoding.ts';

function runStaticRigSuite(): number {
  const dirs = writeProbeRig();
  let bad = 0;
  console.log('\n── static rigs (self-contained: this suite writes its own art) ──');

  const report = gateProbe(dirs, STATIC_MOTION);
  const say = (name: string, ok: boolean, detail: string, why: string): void => {
    bad += reportCase(name, ok, detail, why);
  };

  // Keep the phases in verdict order and pass the original probe reports to the atlas controls.
  const policy = runStaticPoseCases(dirs, report, say);
  runRoundTripReportCases(dirs, say);
  runStageDeclarationCases(say);
  runMissingSubjectCases(dirs, say);
  runPagelessAtlasCases(report, policy, say);
  runTwoColourTintCases(dirs, say);
  runLinkedMeshCases(say);
  runPageSizeCases(dirs, say);
  runSeparableColourCases(say);
  runStageCropCases(say);
  runStoredKeyTimeCases(say);
  runFloat32EmissionCases(say);
  runPolygonEncodingCases(say);
  runEditorObjectKeyOrderCases(say);
  runParserDefaultCases(say);
  runEditorMeshAndSkinKeyOrderCases(say);
  runAtlasBlankLineCases(say);
  return bad;
}

export { runStaticRigSuite };
