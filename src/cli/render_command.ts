import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { environmentResponse } from '../environment.ts';
import { MODEL_DOCUMENT_FILE } from '../model.ts';
import { FRAMES_SIDECAR, loadCandidate, PROTOCOL_FPS, refuseUnchosen } from '../render_shared.ts';
import { environmentRefusal, prerollRefusal, readAngleRangeFlag, readPassThroughFlag, readSeamFlag } from './render_limits.ts';
import { readSkinFlag, readSlotSubsetFlags, posersAsked, subsetFields, readPositiveNumber, readEnvironmentFlag, readPrerollFlag, readLoopSeamFlags, readFramesAtFlag, readGivenViewport } from './render_options.ts';
import { filesWrittenUnder, readRenderInputs, realDir, renderRunArgv, runStampPackage, writeRenderRunStamp } from './run_stamp.ts';
import { ATLAS_ABSENT, BOOLEAN_FLAGS, modelTextBeside, readAnimationFlag, readPageEdges, readPoserFlag, readSheetFormat, readSkeletonText, resolveDrawable, UsageError } from './shared.ts';
import { renderParallax } from './render_command/parallax.ts';
import { poseRender, refuseFrameSetDirectories } from './render_command/sample.ts';
import { writeBoundary, writeRender } from './render_command/write.ts';

// Keep flag reads in the CLI facade so CLI127 can follow the flag bag from the registry.
function readRenderOptions(flags: Record<string, string>) {
  if (flags.candidate === undefined) {
    throw new UsageError('needs --candidate <dir | skeleton.json> — the directory `build --out` wrote');
  }
  const { skeletonPath, atlasPath, atlasText } = resolveDrawable(flags.candidate, flags.atlas);
  const atlasDir = dirname(atlasPath);
  const fps = readPositiveNumber(flags, 'fps', PROTOCOL_FPS, 1);
  // Read before anything is read off the candidate, so a malformed schedule is refused before a line is printed.
  const environment = readEnvironmentFlag(flags);
  // The pre-roll (issue #1684), read and refused as early, and refused beside a schedule: under a pre-roll a schedule's
  // `t` could be read on the recording's clock or on the walk's, the two give different physics, and nothing settles it.
  const preroll = readPrerollFlag(flags);
  const framesAt = readFramesAtFlag(flags);
  const loopSearch = readLoopSeamFlags(flags);
  const wantsLoopSeam = flags['loop-seam'] !== undefined || loopSearch !== undefined;
  if (flags.physics !== undefined && flags.physics !== 'on' && flags.physics !== 'off') throw new UsageError(`--physics ${JSON.stringify(flags.physics)}: required on or off`);
  const physicsMode = flags.physics === 'off' ? 'off' as const : undefined;
  if (preroll !== undefined && environment !== undefined) {
    throw new UsageError(
      `--preroll takes no --environment: a schedule's t could be read from the first frame recorded or from the first loop walked, ` +
        'and the two put the physics in different worlds while it warms. Render with one of them',
    );
  }
  const maxSide = readPositiveNumber(flags, 'max', 256, 16);
  // A box given rather than fitted (issue #1414), read before a line is printed, so a malformed one is refused first.
  const given = readGivenViewport(flags);
  const extremesOnly = flags['extremes-only'] !== undefined;
  if (extremesOnly) {
    for (const flag of ['frames-at', 'sheet', 'sheet-format', 'page-edges', 'geometry', 'folds', 'pass-through', 'seam', 'seam-cells', 'overlaps', 'angle-range', 'boundary-from', 'loop-seam']) {
      if (flags[flag] !== undefined) {
        throw new UsageError(`--extremes-only takes no --${flag}: it writes only extremes.json and, when readable, extremes.png. Drop --${flag}, or use --extremes for ordinary frames and additional outputs`);
      }
    }
  }
  if (framesAt !== undefined) {
    for (const flag of ['geometry', 'folds', 'extremes', 'extremes-only', 'pass-through', 'seam', 'seam-cells', 'overlaps', 'angle-range', 'sheet', 'sheet-format', 'page-edges', 'loop-seam', 'loop-seam-bar', 'loop-seam-cap']) {
      if (flags[flag] !== undefined) {
        throw new UsageError(
          `--frames-at takes no --${flag}: a frame selection rasterises and writes only the named PNGs while --${flag} ` +
            `writes or reads a whole-set artifact. Drop --${flag} for the selected frames, or drop --frames-at for the full set`,
        );
      }
    }
  }
  const wantsSheet = flags.sheet !== undefined;
  if (flags['sheet-format'] !== undefined && !wantsSheet) {
    throw new UsageError('--sheet-format takes --sheet: pass --sheet alongside --sheet-format <format>, or drop --sheet-format');
  }
  if (flags['page-edges'] !== undefined && !wantsSheet) {
    throw new UsageError(
      '--page-edges on render takes --sheet: without --sheet, render writes loose f####.png frames and contact.png, ' +
        'which have no packed atlas pages. Pass --sheet or drop --page-edges',
    );
  }
  const sheetFormat = wantsSheet ? readSheetFormat(flags) : undefined;
  const sheetPageEdges = wantsSheet ? readPageEdges(flags) : undefined;
  const outRoot = resolve(flags.out ?? 'render');
  if (flags['boundary-from'] !== undefined && realDir(flags['boundary-from']) === realDir(outRoot)) throw new UsageError('--boundary-from must name an earlier render directory different from --out');
  const geometry = flags.geometry !== undefined;
  const extremes = extremesOnly || flags.extremes !== undefined;
  // The fold reading (issue #1383) is its own flag rather than a part of --geometry, so a caller that asked for
  // neither, or for --geometry alone, gets the bytes it always got: geometry.json is the pose, and a reading derived
  // from it is a second file beside it, written only when asked for.
  const folds = flags.folds !== undefined;
  // Refused together rather than one of them ignored (issue #864). The export
  // records every slot's whole geometry, because a subset is a statement about
  // which pixels are DRAWN and the pose is the same whatever a picture leaves
  // out — so a geometry.json beside a subset's frames would describe slots
  // those frames do not draw, and one that dropped them would stop being the
  // pose. The whole-rig run writes the same file either way.
  if (geometry) {
    for (const flag of ['slot', 'hide'] as const) {
      if (flags[flag] !== undefined) {
        throw new UsageError(
          `--geometry takes no --${flag}: it records every slot's whole geometry, which a subset of the drawn slots ` +
            `does not change. Run \`rigc render --geometry\` on the whole rig for the file, and --${flag} ` +
            `${flags[flag]} without --geometry for the pictures — both land on the same grid`,
        );
      }
    }
  }
  // The pass-through reading (issue #1413) is its own flag for --folds' reason: without it, every file is the bytes it was.
  const passThrough = flags['pass-through'];
  // The same refusal for the same reason: the reading is of every mesh the pose shows, whatever a picture leaves out.
  if (folds) {
    for (const flag of ['slot', 'hide'] as const) {
      if (flags[flag] !== undefined) {
        throw new UsageError(
          `--folds takes no --${flag}: it reads every mesh the pose shows, which a subset of the drawn slots does not ` +
            `change. Run \`rigc render --folds\` on the whole rig for the reading, and --${flag} ${flags[flag]} ` +
            'without --folds for the pictures — both land on the same grid',
        );
      }
    }
  }

  // And for the pass-through reading: it reads the two slots as the frame draws them, and a subset changes which draw.
  if (passThrough !== undefined) {
    for (const flag of ['slot', 'hide'] as const) {
      if (flags[flag] !== undefined) {
        throw new UsageError(
          `--pass-through takes no --${flag}: it reads the cloth and the leg as the whole rig draws them, which a subset of the ` +
            `drawn slots would change. Run \`rigc render --pass-through\` on the whole rig for the reading, and --${flag} ${flags[flag]} ` +
            'without --pass-through for the pictures — both land on the same grid',
        );
      }
    }
  }

  // The overlap reading (issue #1480) is its own flag for --folds' reason, and refused beside a subset for
  // --pass-through's: who covers whom is a fact of every slot the rig draws, and a subset drops some of them — a slot
  // left out covers nothing, so the pairs it is in would vanish and the reading would describe a picture of part of the rig.
  const overlaps = flags.overlaps !== undefined;
  if (overlaps) {
    for (const flag of ['slot', 'hide'] as const) {
      if (flags[flag] !== undefined) {
        throw new UsageError(
          `--overlaps takes no --${flag}: it reads which slot covers which as the whole rig draws them, and a subset of the ` +
            `drawn slots would drop the pairs the slots left out are in. Run \`rigc render --overlaps\` on the whole rig for the reading, and --${flag} ${flags[flag]} ` +
            'without --overlaps for the pictures — both land on the same grid',
        );
      }
    }
  }

  // The seam reading (issue #1456) is its own flag for --folds' reason, and refused beside a subset for --pass-through's:
  // it reads the two slots as the whole rig draws them.
  const seam = flags.seam;
  const seamCells = flags['seam-cells'] !== undefined;
  if (seamCells && seam === undefined) throw new UsageError('--seam-cells needs --seam <slot>:<slot>[,…]; no pair was supplied');
  if (seam !== undefined) {
    for (const flag of ['slot', 'hide'] as const) {
      if (flags[flag] !== undefined) {
        throw new UsageError(
          `--seam takes no --${flag}: it reads the two slots as the whole rig draws them, which a subset of the drawn slots ` +
            `would change. Run \`rigc render --seam\` on the whole rig for the reading, and --${flag} ${flags[flag]} ` +
            'without --seam for the pictures — both land on the same grid',
        );
      }
    }
  }
  return {
    skeletonPath, atlasPath, atlasText, atlasDir, fps, environment, preroll, framesAt, loopSearch, wantsLoopSeam,
    physicsMode, maxSide, given, extremesOnly, wantsSheet, sheetFormat, sheetPageEdges, outRoot,
    geometry, extremes, folds, passThrough, overlaps, seam, seamCells,
  };
}

/**
 * render — the frame series, drawn by the same rasteriser `check` measures with.
 *
 * The framing is measured across EVERY animation at `FRAMING_FPS` and not across
 * the one being written, which is `src/render.ts`'s own invariant: the viewport is
 * a property of the shot, so two animations of one rig — and the same animation at
 * two rates — land on one pixel grid and stay comparable.
 */
export function cmdRender(flags: Record<string, string>, record?: { raw: readonly string[]; now: () => string }): void {
  // The receipt's clock and producer, read first like `build`'s (issue #1770); an in-process call passes no clock and writes none.
  const startedAt = record?.now();
  const pkg = record === undefined ? undefined : runStampPackage();
  const {
    skeletonPath, atlasPath, atlasText, atlasDir, fps, environment, preroll, framesAt, loopSearch, wantsLoopSeam,
    physicsMode, maxSide, given, extremesOnly, wantsSheet, sheetFormat, sheetPageEdges, outRoot,
    geometry, extremes, folds, passThrough, overlaps, seam, seamCells,
  } = readRenderOptions(flags);

  console.log('rigc render');
  console.log(`  ..    skeleton ${skeletonPath}`);
  console.log(`  ..    atlas    ${atlasPath}${atlasText === null ? ` — not there (${ATLAS_ABSENT})` : ''}`);
  // Which implementation of the posing seam draws this (issue #968), chosen
  // before anything is read off the candidate (issue #1014): a rigc build the
  // core poses — `skeleton.model.json` beside the pair — reads its names, its
  // subset roster and its pages without loading spine-core at all, and with a
  // rigc-compiled/2 document without its atlas either (issue #1020).
  const skeletonText = readSkeletonText(skeletonPath);
  // What this render reads, hashed before it poses anything (issue #1770). Atlas pages and an earlier render's frames
  // are pictures and are not bound, as `build`'s receipt binds no image.
  const modelBeside = join(dirname(skeletonPath), MODEL_DOCUMENT_FILE);
  const boundarySidecar = flags['boundary-from'] === undefined ? undefined : join(resolve(flags['boundary-from']), FRAMES_SIDECAR);
  const runInputs = record === undefined ? [] : readRenderInputs([
    { role: 'skeleton', path: skeletonPath },
    ...(atlasText === null ? [] : [{ role: 'atlas' as const, path: atlasPath }]),
    ...(existsSync(modelBeside) ? [{ role: 'model' as const, path: modelBeside }] : []),
    ...(environment === undefined ? [] : [{ role: 'environment' as const, path: environment.path }]),
    ...(given?.by === '--viewport-from' ? [{ role: 'viewport' as const, path: given.path }] : []),
    ...(boundarySidecar !== undefined && existsSync(boundarySidecar) ? [{ role: 'boundary' as const, path: boundarySidecar }] : []),
  ]);
  // One record per invocation, at the root of --out, written after the last output of whichever mode ran.
  const stampRun = (outputs: readonly string[]): void => {
    if (record === undefined || startedAt === undefined || pkg === undefined) return;
    writeRenderRunStamp(outRoot, renderRunArgv(record.raw, outRoot, BOOLEAN_FLAGS), runInputs, outputs, pkg, startedAt, record.now);
  };
  const { choice, facts, pages } = loadCandidate(
    { skeletonText, atlasText, atlasDir, label: skeletonPath },
    { skeleton: skeletonPath, atlas: atlasPath },
    posersAsked(flags),
  );
  if (flags.parallax !== undefined) {
    for (const flag of ['animation', 'fps', 'frames-at', 'slot', 'hide', 'geometry', 'folds', 'extremes', 'extremes-only', 'pass-through', 'seam', 'seam-cells', 'overlaps', 'angle-range', 'sheet', 'sheet-format', 'page-edges', 'environment', 'preroll', 'loop-seam', 'physics', 'boundary-from', 'viewport', 'viewport-from']) {
      if (flags[flag] !== undefined) throw new UsageError(`--parallax takes no --${flag}: it samples one named dial on its own 9-value grid; drop --${flag} or run ordinary render separately`);
    }
    if (flags.poser !== undefined && flags.poser !== 'core') throw new UsageError('--parallax requires --poser core: it reads only a rigc compiled model');
    const modelText = modelTextBeside(skeletonPath, skeletonText);
    if (modelText === undefined || choice.core === null) throw new UsageError('--parallax requires a matching skeleton.model.json and the core poser; rebuild the candidate and keep its model beside skeleton.json');
    const selectedSkin = readSkinFlag(flags, [...facts.skins]);
    renderParallax({ modelText, atlasText, readDial: () => flags.parallax, selectedSkin, pages, maxSide, outRoot, stampRun });
    return;
  }
  const only = readAnimationFlag(flags, [...facts.animations]);
  refuseFrameSetDirectories(facts, only, fps);
  const skin = readSkinFlag(flags, [...facts.skins]);
  const subset = readSlotSubsetFlags(flags, facts, skin);
  // The physics constraints the skeleton declares, off the Spine file both posers read (issue #1467).
  const physicsDeclared = environmentResponse(skeletonText).declared;
  const passPairs = readPassThroughFlag(passThrough, facts);
  const seamPairs = readSeamFlag(seam, facts);
  // The angle reading (issue #1414) reads bones, which a subset of the drawn slots does not change, so it takes --slot/--hide.
  const anglePairs = readAngleRangeFlag(flags['angle-range'], facts);
  // One object, so the framing and the frames cannot be posed under two
  // different skins — which would frame one shot with another shot's box.
  // The subset rides on the same object and `framingViewport` takes it off, so
  // the frames draw the subset and the box is still the whole rig's.
  // The environment rides on the same object for the same reason (issue #1416): the framing reads it, so the box holds
  // what the frames under it draw.
  // The pre-roll rides on it for the environment's reason (issue #1684): it changes the pose, so the framing reads it.
  const pose =
    skin === undefined && subset === undefined && environment === undefined && preroll === undefined && physicsMode === undefined
      ? undefined
      : {
          ...(skin === undefined ? {} : { skin }),
          ...subsetFields(subset),
          ...(environment === undefined ? {} : { environment: environment.steps }),
          ...(preroll === undefined ? {} : { preroll }),
          ...(physicsMode === undefined ? {} : { physicsMode }),
        };
  if (skin !== undefined) console.log(`  ..    skin     ${skin}`);
  if (subset !== undefined) console.log(`  ..    ${subset.mode.padEnd(8)} ${subset.names.join(', ')}`);
  if (environment !== undefined && facts.animations.length === 0) {
    throw new UsageError(environmentRefusal(flags.environment, environment.steps, skeletonText, fps, []) ?? '');
  }
  if (loopSearch !== undefined && facts.animations.length === 0) throw new UsageError('LOOP_SEAM_UNAVAILABLE: the skeleton has no animation');
  if (preroll !== undefined && facts.animations.length === 0) throw new UsageError(prerollRefusal(preroll, fps, [], physicsDeclared) ?? '');

  // Rigc's own core when the candidate is a rigc build, and spine-core
  // otherwise, or where the core refuses the input by name. Never silently:
  // the `poser` line below says which, and why. `--poser` is refused here, where
  // it always was: a spelling there is no poser for, then `core` on an input
  // that cannot carry it.
  readPoserFlag(flags);
  refuseUnchosen(choice);

  const posed = poseRender({
    choice, facts, pages, skeletonPath, skeletonText, fps, maxSide, only, skin, subset, pose, given,
    environment, readEnvironmentName: () => flags.environment, preroll, physicsDeclared, physicsMode, framesAt,
    wantsLoopSeam, loopSearch, observations: { extremes, geometry, folds, passPairs, seamPairs, seamCells, anglePairs, overlaps },
    wantsSheet, sheetFormat, sheetPageEdges,
  });
  const written = writeRender({
    posed, skeletonText, facts, pages, fps, outRoot, physicsDeclared, physicsMode, given, environment,
    preroll, extremesOnly, skin, subset, framesAt, stampRun,
  });
  if (written === undefined) return;
  const { sets, sidecar } = written;
  if (flags['boundary-from'] !== undefined) writeBoundary(flags['boundary-from'], outRoot, sidecar);
  stampRun([
    ...sets.flatMap((set) => filesWrittenUnder(join(outRoot, set.dir))),
    join(outRoot, FRAMES_SIDECAR),
    ...(flags['boundary-from'] === undefined ? [] : [join(outRoot, 'boundary.json')]),
  ]);
}
