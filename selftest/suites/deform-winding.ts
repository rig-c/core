import { reportCase } from '../support/report.ts';
import { foldControls } from './deform-winding/fold-controls.ts';
import { interpolation } from './deform-winding/interpolation.ts';
import { sliderFrames } from './deform-winding/slider-frames.ts';
import { dialDiscovery } from './deform-winding/dial-discovery.ts';
import { dialDiagnostics } from './deform-winding/dial-diagnostics.ts';
import { reachSummary } from './deform-winding/reach-summary.ts';
import { skinSwitches } from './deform-winding/skin-switches.ts';
import { pathDeform } from './deform-winding/path-deform.ts';
import { runBoundaryControls } from './deform-winding/boundary.ts';

function runDeformWindingSuite(): number {
  let bad = 0;
  console.log('\n── deform winding, A39 (fixture: a 5x5 grid turned by its own closed form) ──');
  const say = (name: string, ok: boolean, detail: string, why: string): void => {
    bad += reportCase(name, ok, detail, why);
  };

  const foldCases = foldControls(say);
  interpolation(say, foldCases);
  const sliderCases = sliderFrames(say, foldCases);
  const discovery = dialDiscovery(say, sliderCases);
  const diagnostics = dialDiagnostics(say, discovery);
  reachSummary(say, discovery, diagnostics);
  skinSwitches(say, sliderCases);
  pathDeform(say, foldCases);
  runBoundaryControls(say);

  return bad;
}

export { runDeformWindingSuite };
