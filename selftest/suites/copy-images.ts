import {
  existsSync,
  statSync,
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  cpSync,
  readFileSync,
  copyFileSync,
} from 'node:fs';
import { join, basename } from 'node:path';
import { harnessTemp } from '../support/harness-temp.ts';
import { optsForFixture, OVERLAY, type Options } from '../support/legacy-fixtures.ts';
import { writeProbePng, writeProbeRig } from '../support/probe-rig.ts';
import { reportCase, firstFew, probeDetail } from '../support/report.ts';
import { timelineMotion } from '../support/rig-fixture-variants.ts';
import { packAtlas, DEFAULT_PAGE_SIZE, DEFAULT_PADDING } from '../../src/atlas.ts';
import { compile, buildAtlasText } from '../../src/compile.ts';
import { copyAtlasPages } from '../../src/emit.ts';
import type { CompiledImage } from '../../src/types.ts';
import { readPlate } from '../../tools/plate.ts';

function runCopyImagesSuite(): number {
  console.log('\n── --copy-images: out becomes self-contained (issue #217) ──');
  let bad = 0;

  const opts = optsForFixture(OVERLAY);
  const result = compile(opts);

  // --- left alone, the default is exactly what it was ------------------------
  const stillEscapes = result.images.length > 0 && result.images.every((img) => img.page.startsWith('..'));
  bad += reportCase(
    'CPI01_DEFAULT_BUILD_STILL_POINTS_OUTSIDE_OUT',
    stillEscapes,
    // ⚠️ The clause is conditioned on the verdict's own reading (issue #638): it
    // used to assert "the same paths it always did" whatever the page beside it
    // said, so a build whose default had flipped printed the flipped path and
    // the sentence that it had not.
    `${result.images.length} page(s), e.g. "${result.images[0]?.page}" — ` +
      (stillEscapes
        ? '--copy-images is opt-in, so a build with no flag emits the same paths it always did'
        : result.images.length === 0
          ? 'the build emitted no page at all, so there is nothing here that could point outside --out'
          : `${result.images.filter((img) => !img.page.startsWith('..')).length} of them no longer point outside ` +
            '--out, so this is not the path a build with no flag always emitted'),
    'issue #217 IS this path; a fix that flipped it by default would silently change every existing build with ' +
      'no flag to say so',
  );

  // --- asked for, the directory is genuinely self-contained -------------------
  //
  // The atlas handed to the copy is the one that would be WRITTEN into that
  // directory, so its page names resolve against it — which is why the compile
  // is repeated with `outDir` set to it rather than the earlier text being
  // reused at a second address (issue #693).
  const selfContainedDir = join(OVERLAY.dir, 'spine_self_contained');
  const copied = copyAtlasPages(compile({ ...opts, outDir: selfContainedDir }).atlasText, selfContainedDir);
  const pageLines = copied.atlasText.split('\n').filter((l) => l.endsWith('.png'));
  // 🔸 `probeDetail` rather than `RD02`'s line (issue #498). Three independent
  // things are being asked of one directory — the atlas names basenames, the
  // files are there, and the count did not move — and a run can fail any
  // combination of them. What the sentence below used to print on the run it
  // exists for was "every page stat-ed there", on a directory with a page
  // missing from it: the stat is the whole claim of this control and the
  // clean sentence was the only place it was made.
  const notFlat = pageLines.filter((l) => l.includes('/') || l.includes('\\'));
  const notLanded = copied.pages.filter((p) => {
    const abs = join(selfContainedDir, p.to);
    return !existsSync(abs) || statSync(abs).size === 0;
  });
  const selfContainedProbes = [
    ...firstFew(
      notFlat.map((l) => `the rewritten atlas still names a path rather than a basename: ${JSON.stringify(l)}`),
      'page line(s)',
    ),
    ...firstFew(
      notLanded.map((p) => `${JSON.stringify(p.to)} is not a non-empty file in the output directory`),
      'page(s)',
    ),
    ...(pageLines.length === result.images.length
      ? []
      : [`the rewritten atlas names ${pageLines.length} page(s) where the build emitted ${result.images.length}`]),
    ...(copied.pages.length === result.images.length
      ? []
      : [`${copied.pages.length} page(s) were copied where the build emitted ${result.images.length}`]),
  ];
  const selfContained = selfContainedProbes.length === 0;
  bad += reportCase(
    'CPI02_COPY_IMAGES_MAKES_OUT_SELF_CONTAINED',
    selfContained,
    probeDetail(
      selfContained,
      selfContainedProbes,
      `${copied.pages.length} page(s) copied into ${selfContainedDir}; atlas re-read (${pageLines.join(', ')}) and ` +
        'every page stat-ed there',
    ),
    'zipping or committing --out alone loses every texture, because the emitted paths pointed at the source art ' +
      'rather than at the directory being handed off',
  );

  // --- a basename collision is disambiguated, deterministically ---------------
  const collideRoot = mkdtempSync(join(harnessTemp(), 'rigc-collide-'));
  const dirA = join(collideRoot, 'a');
  const dirB = join(collideRoot, 'b');
  mkdirSync(dirA, { recursive: true });
  mkdirSync(dirB, { recursive: true });
  writeProbePng(join(dirA, 'torso.png'), 4, 4, [220, 30, 30, 255]);
  writeProbePng(join(dirB, 'torso.png'), 4, 4, [30, 220, 30, 255]);
  // Two pages one directory up from the output, sharing a basename. Spelled as
  // an atlas rather than as an image list because the atlas is what the copy
  // reads (issue #693) — `buildAtlasText` writes the same one-page-per-part text
  // a default build would.
  const synthetic: CompiledImage[] = [
    { region: 'torso', page: '../a/torso.png', absPath: join(dirA, 'torso.png'), width: 4, height: 4, hasAlpha: false, isBase: false },
    { region: 'torso_alt', page: '../b/torso.png', absPath: join(dirB, 'torso.png'), width: 4, height: 4, hasAlpha: false, isBase: false },
  ];
  const syntheticAtlas = buildAtlasText(synthetic);
  const firstRun = copyAtlasPages(syntheticAtlas, join(collideRoot, 'out1'));
  // Same inputs, a different outDir: the mapping must not depend on what else
  // happened to be on disk already.
  const secondRun = copyAtlasPages(syntheticAtlas, join(collideRoot, 'out2'));
  const names = firstRun.pages.map((p) => p.to);
  const secondNames = secondRun.pages.map((p) => p.to);
  const disambiguated = names[0] === 'torso.png' && names[1] === 'torso-2.png';
  const deterministic = names.join(',') === secondNames.join(',');
  // 🔸 `probeDetail` rather than `RD02`'s line (issue #498). Two of the three
  // terms below reached the reader ONLY as clauses of the clean sentence, and
  // both of them are the kind that is asserted rather than shown: "identical on
  // a second run" and "neither file's pixels landed under the other's name" are
  // claims with no figure in them, so the FAIL they printed was the answer this
  // control wanted rather than the one it got. `names` is the one term that
  // does carry its own data, which is why a line here would repair a third of
  // it.
  //
  // ⚠️ The pixel read is REACHED only when the naming held, and deliberately —
  // reading `torso-2.png` when nothing was written under that name throws. So a
  // run that loses the naming gets one row naming the naming, and the row for a
  // comparison nobody could make is absent rather than invented.
  const pixelsUnderNames = disambiguated
    ? ([readPlate(join(collideRoot, 'out1', 'torso.png')).get(0, 0), readPlate(join(collideRoot, 'out1', 'torso-2.png')).get(0, 0)] as const)
    : null;
  const notMixedUp = pixelsUnderNames !== null && pixelsUnderNames[0][0] === 220 && pixelsUnderNames[1][1] === 220;
  const collisionProbes = [
    ...(disambiguated
      ? []
      : [`the collision resolved to ${JSON.stringify(names)} rather than ["torso.png","torso-2.png"]`]),
    ...(deterministic
      ? []
      : [`a second run over the same inputs resolved it to ${JSON.stringify(secondNames)} instead`]),
    ...(pixelsUnderNames === null || notMixedUp
      ? []
      : [
          `torso.png reads [${pixelsUnderNames[0].join(', ')}] and torso-2.png reads [${pixelsUnderNames[1].join(', ')}], ` +
            'where a/torso.png is red 220 and b/torso.png is green 220',
        ]),
  ];
  const collisionHeld = collisionProbes.length === 0;
  bad += reportCase(
    'CPI03_BASENAME_COLLISION_IS_DISAMBIGUATED_DETERMINISTICALLY',
    collisionHeld,
    probeDetail(
      collisionHeld,
      collisionProbes,
      `${JSON.stringify(names)}, identical on a second run over the same inputs, neither file's pixels landed under ` +
        "the other's name",
    ),
    "compile() already refuses two images sharing a region (== basename); this is the defence for the day that " +
      'invariant changes, plus a case-insensitive filesystem colliding two basenames the region check saw as distinct',
  );

  // --- skeleton.images says where the parts are (issue #370) ------------------
  //
  // The editor's import shows every attachment missing and its export prints
  // `Images path not found` when the header has no `images`; under --copy-images
  // the parts sit right beside skeleton.json. Five facts: the flag writes `./`;
  // the default writes the relative path to the directory the parts were read
  // from; neither depends on where the checkout is (two copies of one tree emit
  // one file, which is what keeps A18 a contract rather than a coincidence); a
  // declared path is carried through and overridden only by the flag that moved
  // the parts; and --atlas-in, which read no loose parts, writes nothing unless
  // the rig declared a path.
  const copyHeader = compile({ ...opts, copyImages: true }).skeleton.skeleton;
  bad += reportCase(
    'CPI04_COPY_IMAGES_POINTS_SKELETON_IMAGES_AT_OUT_ITSELF',
    copyHeader.images === `../${basename(opts.outDir)}/`,
    `skeleton.images = ${JSON.stringify(copyHeader.images)} for --out .../${basename(opts.outDir)}`,
    'the editor resolves images against the skeleton file and --copy-images puts the parts right beside it; measured ' +
      'on 4.3.23, a literal "./" is dropped to no path on import while a named directory is kept and every part ' +
      'found, so the directory is named from inside itself (issue #370)',
  );
  // The probe rig below keeps both of its PNGs in ONE directory, which the
  // generated fixtures deliberately do not (OVERLAY reads `plates/` and
  // `parts/`, so its header carries no `images` at all — CPI09 is that case).
  const oneDir = writeProbeRig();
  const oneDirMotion = join(oneDir.dir, 'probe.motion.json');
  const probeMotion = timelineMotion({
    duration: 1,
    loop: false,
    tracks: [{ bone: 'block', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 1, v: [10] }] }],
  });
  writeFileSync(oneDirMotion, `${JSON.stringify(probeMotion, null, 2)}\n`);
  const oneDirOpts: Options = { rigPath: oneDir.rigPath, motionPath: oneDirMotion, outDir: oneDir.outDir, imagesDir: oneDir.dir };
  const oneDirBuild = compile(oneDirOpts);
  const defaultHeader = oneDirBuild.skeleton.skeleton;
  bad += reportCase(
    'CPI05_THE_DEFAULT_WRITES_THE_RELATIVE_PATH_TO_THE_PARTS_DIRECTORY',
    defaultHeader.images === '../',
    `skeleton.images = ${JSON.stringify(defaultHeader.images)} — out is ${basename(oneDir.outDir)}/ under the directory ` +
      'both parts were read from',
    "the same fact the atlas's page names already state, derived the same way; a build that points at its own parts " +
      'is a build the editor can open',
  );
  const elsewhere = mkdtempSync(join(harnessTemp(), 'rigc-elsewhere-'));
  cpSync(oneDir.dir, elsewhere, { recursive: true });
  const moved = compile({
    rigPath: join(elsewhere, basename(oneDir.rigPath)),
    motionPath: join(elsewhere, basename(oneDirMotion)),
    outDir: join(elsewhere, basename(oneDir.outDir)),
    imagesDir: elsewhere,
  });
  bad += reportCase(
    'CPI06_THE_EMIT_IS_BYTE_IDENTICAL_FROM_A_SECOND_CHECKOUT_LOCATION',
    moved.skeletonText === oneDirBuild.skeletonText && moved.atlasText === oneDirBuild.atlasText,
    `the same tree copied to ${elsewhere}: skeleton ${moved.skeletonText === oneDirBuild.skeletonText ? 'identical' : 'DIFFERS'}, ` +
      `atlas ${moved.atlasText === oneDirBuild.atlasText ? 'identical' : 'DIFFERS'}, images ${JSON.stringify(moved.skeleton.skeleton.images)}`,
    'skeleton.images is a path, and a path that carried the absolute location of the checkout would make two builds ' +
      'of one tree two different files — A18 compares a second compile in the SAME place and cannot see that',
  );
  const declaredRigPath = join(OVERLAY.dir, 'declared_images.rig.json');
  const declaredRig = JSON.parse(readFileSync(OVERLAY.rigPath, 'utf8')) as { skeleton?: Record<string, unknown> };
  declaredRig.skeleton = { ...(declaredRig.skeleton ?? {}), images: 'parts/' };
  writeFileSync(declaredRigPath, `${JSON.stringify(declaredRig, null, 2)}\n`);
  // No `--images` override: the copy sits beside the original, so its own
  // `images` resolves where the original's does — and since the overlay rig
  // fills a slot from `parts/` itself (issue #729), an override naming the
  // fixture root would send that skin to a directory its art is not in.
  const declaredHeader = compile({ ...opts, rigPath: declaredRigPath }).skeleton.skeleton;
  const declaredThenCopied = compile({ ...opts, rigPath: declaredRigPath, copyImages: true }).skeleton.skeleton;
  bad += reportCase(
    'CPI07_A_DECLARED_IMAGES_PATH_IS_CARRIED_THROUGH_AND_OVERRIDDEN_ONLY_BY_THE_FLAG',
    declaredHeader.images === 'parts/' && declaredThenCopied.images === `../${basename(opts.outDir)}/`,
    `declared "parts/" emits ${JSON.stringify(declaredHeader.images)}; the same rig under --copy-images emits ` +
      `${JSON.stringify(declaredThenCopied.images)}`,
    'R1 says a declared field is emitted as written; the one thing that may override it is the flag that moved the ' +
      "parts, for the same reason that flag rewrites the atlas's page names",
  );
  const packDir = join(oneDir.dir, 'packed');
  mkdirSync(packDir, { recursive: true });
  const packedProbe = packAtlas(
    oneDirBuild.images.map((img) => ({ region: img.region, absPath: img.absPath, width: img.width, height: img.height })),
    { pageSize: DEFAULT_PAGE_SIZE, padding: DEFAULT_PADDING, pageStem: 'skeleton' },
  );
  for (const page of packedProbe.pages) page.plate.writePng(join(packDir, page.name));
  writeFileSync(join(packDir, 'skeleton.atlas'), packedProbe.atlasText);
  const viaAtlas = compile({ ...oneDirOpts, atlasInPath: join(packDir, 'skeleton.atlas') });
  bad += reportCase(
    'CPI08_ATLAS_IN_NAMES_THE_SAME_PARTS_DIRECTORY_AS_THE_LOOSE_BUILD',
    viaAtlas.skeleton.skeleton.images === '../' && viaAtlas.skeletonText === oneDirBuild.skeletonText,
    `skeleton.images = ${JSON.stringify(viaAtlas.skeleton.skeleton.images)} with the parts resolved against ` +
      `${packedProbe.pages.map((p) => p.name).join(', ')}; the skeleton is ` +
      `${viaAtlas.skeletonText === oneDirBuild.skeletonText ? 'byte-identical to' : 'DIFFERENT from'} the loose build`,
    'the pack changed where the PIXELS come from, not where the rig says its parts are; the skeleton has to stay ' +
      "byte-identical between the two builds (PK11), and the field is read from the spec's own paths for that reason",
  );
  const split = writeProbeRig({
    skins: {
      default: {
        block: { block: { image: 'a/block.png' } },
        marker: { marker: { image: 'b/marker.png' } },
      },
    },
  });
  mkdirSync(join(split.dir, 'a'), { recursive: true });
  mkdirSync(join(split.dir, 'b'), { recursive: true });
  copyFileSync(join(split.dir, 'block.png'), join(split.dir, 'a', 'block.png'));
  copyFileSync(join(split.dir, 'marker.png'), join(split.dir, 'b', 'marker.png'));
  const splitMotion = join(split.dir, 'probe.motion.json');
  writeFileSync(splitMotion, `${JSON.stringify(probeMotion, null, 2)}\n`);
  const splitHeader = compile({ rigPath: split.rigPath, motionPath: splitMotion, outDir: split.outDir, imagesDir: split.dir }).skeleton.skeleton;
  bad += reportCase(
    'CPI09_PARTS_IN_TWO_DIRECTORIES_WRITE_NO_SINGLE_PATH',
    splitHeader.images === undefined,
    `parts in a/ and b/: skeleton.images = ${JSON.stringify(splitHeader.images)}`,
    'the editor resolves every attachment name under ONE images directory, so no single path is true of parts in ' +
      'two; an absence is a fact and a common ancestor would be a guess the editor cannot use',
  );

  return bad;
}

export { runCopyImagesSuite };
