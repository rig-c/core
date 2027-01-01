import { reportCase } from '../support/report.ts';
import { ROOT } from '../support/root.ts';
import { integerNamedBuilds } from '../support/integer-name-probes.ts';
import { firstPageLine } from './fixture-mutants.ts';
import { MOVED_ASSERTIONS } from '../../src/assertions/model/index.ts';
import { compileSupplierFixtures, cut4c5Builds, linkedMeshBuild } from './verdict-suppliers/fixture-builds.ts';
import { checkModelSideImports, checkValidatorRoster, checkRegistryOrder } from './verdict-suppliers/source-contracts.ts';
import { checkSliderCombinationVerdicts } from './verdict-suppliers/slider-combinations.ts';
import { checkOwnBuildVerdicts, checkAfterEmitTwins, checkVerdictInstrument } from './verdict-suppliers/verdict-lines.ts';
import { checkSupplierPlants, checkRigFacts, checkFamilyFloor } from './verdict-suppliers/fact-walk.ts';
import { checkSkinWalkOrder, checkIntegerNamedOrder, checkAnimationFileOrder } from './verdict-suppliers/file-order.ts';
import { checkModelParse, checkModelDeclarations } from './verdict-suppliers/model-document.ts';
import { checkPosedFacts, checkCut4c5Facts, checkSteppedPoses } from './verdict-suppliers/posed-facts.ts';
import { checkMissingAtlasPages, checkUnreadableAtlasPages, checkDamagedPngs } from './verdict-suppliers/atlas-pages.ts';
import { checkFamilyBuildKeys, checkRecordedBuildPaths } from './verdict-suppliers/build-paths.ts';

export function checkVerdictSuppliers(only: ReadonlySet<string> | null): number {
  console.log("\n── verdict suppliers: each moved assertion's lines over spine-core and over the model with the core (issue #1025) ──");
  let bad = 0;
  const say = (name: string, ok: boolean, detail: string, why: string): void => {
    bad += reportCase(name, ok, detail, why);
  };
  const root = ROOT;
  const codes = MOVED_ASSERTIONS.map((m) => m.code);

  // This suite's own calls, each made inside the case whose figure it feeds —
  // the supplier check attributes a call to the next case line printed — so no
  // figure below is read off nothing under `--only`: the three fixtures under
  // both profiles (VF02), one after-emit break with its twin (VF03), and a
  // three-skin probe whose skins the editor's comparator reorders (VF05).
  const fixtures = compileSupplierFixtures();
  const overlay = fixtures[0];
  const pageRenamed = firstPageLine(overlay.result.atlasText);
  // Issue #1034's probe: three builds whose names a JSON object lists out of the editor's order, gated in VF02's case so every
  // population after it — the lines (VF02), the skins' walk (VF05), the fact families (VF09, VF10) — reads them; VF11 reads them alone.
  const integerNamed = integerNamedBuilds();
  // Cut 4c-5's two subjects (issue #1025), compiled here so VF04 and VF14 read them under `--only` too: two sliders sharing a
  // property (gallery/look, whose later slider's timeline A40 poses), and a physics timeline naming no constraint (A34's reach).
  const cut4c5 = cut4c5Builds(root);
  // Issue #1054's one floor holds every family to a value in spine-core's answers, and no build above carries a linked mesh
  // (nor does any of the 19 recipes: the derivation "a link's geometry" read 0 of 0 there), so the suite builds one: a
  // weighted mesh and a link to it in the default skin, gated in VF02's case so the walk reads the links family.
  const linked = linkedMeshBuild();

  checkModelSideImports(say, root);
  checkSliderCombinationVerdicts(say, root);
  checkOwnBuildVerdicts(say, fixtures, integerNamed, linked, codes, only);
  checkAfterEmitTwins(say, overlay, pageRenamed);
  checkSupplierPlants(say, overlay, fixtures, cut4c5);
  checkSkinWalkOrder(say);
  checkModelParse(say, overlay, codes);
  checkVerdictInstrument(say, root, codes);
  checkValidatorRoster(say, root, codes);
  checkRigFacts(say, overlay);
  checkIntegerNamedOrder(say, integerNamed);
  checkAnimationFileOrder(say, integerNamed);
  checkPosedFacts(say, overlay, integerNamed);
  checkCut4c5Facts(say, cut4c5);
  checkSteppedPoses(say, overlay, integerNamed);
  // Last of the walk's controls, so its floor reads every call this suite makes (VF12's, VF13's and VF14's builds included).
  checkFamilyFloor(say);
  checkModelDeclarations(say, fixtures);
  checkRegistryOrder(say, root, fixtures);
  checkMissingAtlasPages(say, fixtures);
  checkUnreadableAtlasPages(say, fixtures);
  checkDamagedPngs(say, fixtures);
  checkFamilyBuildKeys(say);
  // Last in the suite, so it reads every build every suite before it fed the supplier check — the record VF09 counts.
  checkRecordedBuildPaths(say);

  return bad;
}
