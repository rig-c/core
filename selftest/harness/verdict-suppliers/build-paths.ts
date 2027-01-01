import { floorProbes } from '../../support/floor-probes.ts';
import { firstFew, probeDetail } from '../../support/report.ts';
import { harnessTemp } from '../../support/harness-temp.ts';
import { writeProbeRig } from '../../support/probe-rig.ts';
import { staticMotionIn } from '../../support/static-motion.ts';
import { familyBuildKey, buildPlaceOf, SUPPLIERS } from '../../support/supplier-journal.ts';
import { firstPageLine } from '../fixture-mutants.ts';
import { buildRootIn } from '../../support/omission-builds.ts';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { basename, join } from 'node:path';
import { compile } from '../../../src/compile.ts';
import { modelDocument } from '../../../src/model.ts';
import type { Say } from './verdict-lines.ts';

// VF23: one set of inputs is one build of VF09's wherever its art was written, once it builds inside its own directory
// Two copies of the static probe stand for one probe written by two processes, each into a temp directory of its own —
// which is what a shard's fixtures are. Built inside their own directories (`buildRootIn`), they are one key of `VF09`'s;
// built from a temp directory beside the art, as the harness built before issue #1127, the same inputs are two.
export function checkFamilyBuildKeys(say: Say): void {
  const probes: string[] = [];
  const copies = [writeProbeRig(), writeProbeRig()];
  const keyOf = (outDir: string, rigPath: string, imagesDir: string): { key: string; atlasText: string } => {
    mkdirSync(outDir, { recursive: true });
    const built = compile({ rigPath, motionPath: staticMotionIn(imagesDir), outDir, imagesDir });
    return { key: familyBuildKey({ ...built, rig: built.rig }, modelDocument(built.model, built.skeletonText, built.atlasText)), atlasText: built.atlasText };
  };
  const inside = copies.map((dirs) => keyOf(join(buildRootIn(dirs.dir, 'rigc-vf23-'), 'spine'), dirs.rigPath, dirs.dir));
  const beside = copies.map((dirs) => keyOf(join(mkdtempSync(join(harnessTemp(), 'rigc-vf23-beside-')), 'spine'), dirs.rigPath, dirs.dir));
  const twice = [0, 1].map(() => keyOf(join(buildRootIn(copies[0].dir, 'rigc-vf23-twice-'), 'spine'), copies[0].rigPath, copies[0].dir));
  const distinct = (rows: ReadonlyArray<{ key: string }>): number => new Set(rows.map((row) => row.key)).size;
  const besidePage = firstPageLine(beside[0].atlasText);
  const insidePage = firstPageLine(inside[0].atlasText);
  if (distinct(inside) !== 1) probes.push(`the two copies built inside their own directories are ${distinct(inside)} key(s), not 1`);
  if (inside[0].atlasText !== inside[1].atlasText) probes.push('the two copies built inside their own directories wrote two atlas texts');
  if (distinct(twice) !== 1) probes.push(`one copy built into two directories under its own root is ${distinct(twice)} key(s), not 1`);
  if (distinct(beside) !== 2) probes.push(`the two copies built from a temp directory beside them are ${distinct(beside)} key(s), not 2, so nothing here shows the location moved the key`);
  if (!besidePage.includes(basename(copies[0].dir))) probes.push(`the beside build's page line ${JSON.stringify(besidePage)} does not name its copy's directory "${basename(copies[0].dir)}"`);
  const held = probes.length === 0;
  say(
    'VF23_ONE_SET_OF_INPUTS_IS_ONE_BUILD_OF_VF09S_WHEREVER_ITS_ART_WAS_WRITTEN',
    held,
    probeDetail(
      held,
      probes,
      `two copies of the static probe, each in a temp directory of its own as two processes write it: built inside their own directories, ${distinct(inside)} key and one atlas text (page ${JSON.stringify(insidePage)}); ` +
        `one copy built into two directories under its root, ${distinct(twice)} key; the same copies built from a temp directory beside them, ${distinct(beside)} keys, the page line naming the copy's directory`,
    ),
    "issue #1127: VF09 counts distinct builds by the texts it reads, and a page name is the art's path from the atlas — so a fixture built beside its own temp directory counted once per process that wrote it (407 in one process, 410 and 411 in two merges of the same tree). The key is held over two directories, and the old shape is built beside it to show the key can move",
  );
}

// TY36: no build this run recorded spells a harness temp directory, or climbs out of its pair's (issue #1127)
export function checkRecordedBuildPaths(say: Say): void {
  const probes: string[] = [];
  const recorded = SUPPLIERS.recordedPlaces();
  const faulted = recorded.filter((row) => row.place.faults.length > 0);
  const fromCheckout = recorded.filter((row) => row.place.checkout > 0).length;
  probes.push(...firstFew(faulted.flatMap((row) => row.place.faults.map((fault) => `build ${row.key.slice(0, 16)}: ${fault}`)), 'path(s)'));
  // The plant: the static probe built from a sibling temp directory, the way the harness built a fixture before #1127.
  const planted = writeProbeRig();
  const siblingOut = join(mkdtempSync(join(harnessTemp(), 'rigc-ty36-sibling-')), 'spine');
  mkdirSync(siblingOut, { recursive: true });
  const plantedBuild = compile({ rigPath: planted.rigPath, motionPath: staticMotionIn(planted.dir), outDir: siblingOut, imagesDir: planted.dir });
  const plantedPlace = buildPlaceOf({ ...plantedBuild, atlasDir: siblingOut }, modelDocument(plantedBuild.model, plantedBuild.skeletonText, plantedBuild.atlasText));
  const named = plantedPlace.faults.filter((fault) => fault.includes(`"${basename(planted.dir)}"`));
  const climbed = plantedPlace.faults.filter((fault) => fault.includes("climbs out of the pair's temp directory"));
  if (named.length === 0) probes.push(`the plant built from a sibling temp directory was not named by its directory "${basename(planted.dir)}": [${plantedPlace.faults.join('; ') || 'nothing'}]`);
  if (climbed.length === 0) probes.push(`the plant's pages were not read as climbing out of its pair's temp directory: [${plantedPlace.faults.join('; ') || 'nothing'}]`);
  // The tolerance: the same probe built inside its own directory reads clean.
  const ownOut = join(buildRootIn(planted.dir, 'rigc-ty36-own-'), 'spine');
  mkdirSync(ownOut, { recursive: true });
  const ownBuild = compile({ rigPath: planted.rigPath, motionPath: staticMotionIn(planted.dir), outDir: ownOut, imagesDir: planted.dir });
  const ownPlace = buildPlaceOf({ ...ownBuild, atlasDir: ownOut }, modelDocument(ownBuild.model, ownBuild.skeletonText, ownBuild.atlasText));
  if (ownPlace.faults.length > 0) probes.push(`the same probe built inside its own directory was named: ${ownPlace.faults.join('; ')}`);
  probes.push(...floorProbes([[recorded.length - fromCheckout, 1, `${recorded.length - fromCheckout} recorded build(s) read art this run wrote`]], 'so nothing here read a build the harness placed'));
  const held = probes.length === 0;
  say(
    'TY36_NO_RECORDED_BUILD_SPELLS_A_HARNESS_TEMP_DIRECTORY_OR_CLIMBS_OUT_OF_ITS_PAIRS',
    held,
    probeDetail(
      held,
      probes,
      `${recorded.length} distinct build(s) the supplier check recorded — the builds VF09 counts — read for a path component of a harness temp directory in their page names, skeleton and document, ` +
        `and for a page or images path that leaves the pair's temp directory for another: none; ${fromCheckout} of them read art from the checkout (the gallery and the corpus, which no build writes into, so their paths spell the checkout's location — the same in every process on one machine); ` +
        `the probe built from a sibling temp directory is named by its directory and as climbing out (${plantedPlace.faults.length} path(s)), and built inside its own directory reads clean`,
      (count) => `${count} thing(s) the recorded builds' paths did:`,
    ),
    "issue #1127: a build placed beside its art's temp directory wrote that directory's name into its page names, its skeleton.images and its document, so VF09's count of distinct builds moved with the process that counted it; every build site now lands inside its art's directory, and this reads every recorded build for the name",
  );
}
