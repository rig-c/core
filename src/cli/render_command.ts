import { framesAtRefusal, WALK_STEPS_HELD, prerollRefusal, environmentRefusal, readPassThroughFlag, readSeamFlag, readAngleRangeFlag } from './render_limits.ts';
import { overlapsRecord, PHYSICS_NONE_LINE, physicsSteppedOf, physicsLine } from './render_report.ts';
import { boundaryComparison } from '../boundary.ts';
import { sampleParallax, parallaxPlate } from '../parallax_render.ts';
import { extremesOf, extremesText, extremesPlate, extremesLine, extremesRefusal } from '../extremes.ts';
import { CoreInputError } from '../core/index.ts';
import { MODEL_DOCUMENT_FILE } from '../model.ts';
import { FOLDS_FILE, foldLine, foldsFileOf, foldsOf, foldsText, setupFaultLine } from '../folds.ts';
import { AngleRangeError, angleRangeLine, type AngleRangeReading, angleRangesOf } from '../anglerange.ts';
import { outsideLine, outsideViewport, pinnedRecord } from '../viewportpin.ts';
import { PASS_THROUGH_FILE, passFrameLine, passSummaryLine, passThroughFileOf, passThroughOf, passThroughText, PassThroughError } from '../passthrough.ts';
import { encodePng, type Plate } from '../../tools/plate.ts';
import { LOOP_SEAM_FILE, LOOP_WRAP_FILE, loopSampleFile, loopSeamPixels } from '../render_loop_seam.ts';
import { OVERLAPS_FILE, OverlapError, overlapLine, overlapPlate, overlapsFileOf, overlapsOf, overlapsPlateFile, overlapsText, plateParticipants, staticLine } from '../overlaps.ts';
import { buildSheetSet, SHEET_MANIFEST_FILE, type SheetSetPack, SheetUsageError, sheetRigNameOf, sheetSidecarRecord, sheetSourceOf } from '../sheet.ts';
import { SEAM_FILE, seamFileOf, seamLine, SeamError, seamsOf, seamText, setupCellReader } from '../seam.ts';
import { environmentResponse } from '../environment.ts';
import { BACKGROUND, contactSheet, type Frame, FRAMES_SIDECAR, FRAMES_SPEC, frameSetDir, FrameSetDirError, frameSetDirs, type FrameSet, type FramesSidecar, framingViewport, GEOMETRY_FILE, geometryFileOf, geometryText, loadCandidate, prerollStart, prerollWarmPoints, PROTOCOL_FPS, refuseUnchosen, renderFrame, sampleAll, sampleAnimation, sampleLoopWrap, sampleSetupPose, SETUP_POSE_DIR, SHEET_FILE, SHEET_TILE, sidecarViewport, throughPoser, type Viewport, viewportFor } from '../render_shared.ts';
import { filesWrittenUnder, frameSetDirOnRecord, readRenderInputs, realDir, RENDER_RUN_FILE, RENDER_RUN_TEMP_FILE, renderRunArgv, runStampPackage, writeRenderRunStamp } from './run_stamp.ts';
import { ATLAS_ABSENT, BOOLEAN_FLAGS, modelTextBeside, readAnimationFlag, readPageEdges, readPoserFlag, readSheetFormat, readSkeletonText, resolveDrawable, STAGELESS_FRAMING, UsageError } from './shared.ts';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { readSkinFlag, readSlotSubsetFlags, posersAsked, subsetFields, readPositiveNumber, readEnvironmentFlag, readPrerollFlag, readLoopSeamFlags, readFramesAtFlag, readGivenViewport } from './render_options.ts';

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
    let result: ReturnType<typeof sampleParallax>;
    try { result = sampleParallax(modelText, atlasText ?? '', flags.parallax, selectedSkin); }
    catch (error) {
      if (error instanceof CoreInputError) throw new UsageError(error.message);
      throw error;
    }
    let picture: Plate | null = null;
    try {
      picture = parallaxPlate(result, pages, maxSide);
      if (picture !== null) result.reading.picture = { status: 'READ', reason: 'setup, dial extremes, diff and affine residual heat maps', file: 'parallax.png' };
    } catch (error) { result.reading.picture.reason = `picture unavailable: ${error instanceof Error ? error.message : String(error)}`; }
    mkdirSync(outRoot, { recursive: true });
    rmSync(join(outRoot, RENDER_RUN_FILE), { force: true });
    writeFileSync(join(outRoot, 'parallax.json'), JSON.stringify(result.reading, null, 2) + '\n');
    if (picture !== null) picture.writePng(join(outRoot, 'parallax.png'));
    else rmSync(join(outRoot, 'parallax.png'), { force: true });
    stampRun([join(outRoot, 'parallax.json'), ...(picture === null ? [] : [join(outRoot, 'parallax.png')])]);
    console.log(`  ..    poser core — named dial ${JSON.stringify(flags.parallax)}, independent reset poses`);
    console.log(`  ..    PARALLAX ${JSON.stringify(flags.parallax)} ${result.reading.status}: ${result.reading.reason} -> ${outRoot}`);
    for (const sample of result.reading.samples) {
      for (const mesh of sample.meshes) console.log(`  ..    PARALLAX ${JSON.stringify(mesh.slot + '/' + mesh.attachment)} dial=${sample.value} affine=${mesh.affine.ratio ?? 'SKIP'} homography=${mesh.homography.ratio ?? 'SKIP'}`);
    }
    return;
  }
  const only = readAnimationFlag(flags, [...facts.animations]);
  // Every set's directory, refused as one scope before anything is posed or written (issue #1744): a name that maps to
  // no directory, or two that one case-insensitive filesystem would make one folder of, is named here and nowhere later.
  const setNames = only !== undefined ? [only] : facts.animations.length > 0 ? [...facts.animations] : [SETUP_POSE_DIR];
  let setDirs: string[];
  try {
    setDirs = frameSetDirs(setNames, fps);
  } catch (err) {
    if (err instanceof FrameSetDirError) throw new UsageError(err.message);
    throw err;
  }
  // The receipt's own names at the root of --out (issue #1770): a set directory spelled like one, in any case, would
  // have its frames written and then fail the record's rename. Refused here, before anything is written.
  const onRecord = frameSetDirOnRecord(setDirs);
  if (onRecord !== undefined) {
    throw new UsageError(
      `animation ${JSON.stringify(setNames[setDirs.indexOf(onRecord)])} maps to the frame-set directory ${JSON.stringify(onRecord)}, which spells, ignoring case, ` +
        `the render receipt ${RENDER_RUN_FILE} or its temporary name ${RENDER_RUN_TEMP_FILE} beside the sets — rename the animation, or render the others with --animation <name>`,
    );
  }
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
  // Not annotated `PoseOptions`: that name is `src/pose.ts`'s in this file, and
  // `src/render.ts` has one of its own. The inferred shape is the render one.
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

  // Everything is posed before anything is written, so a core refusal partway
  // re-poses the whole input on spine-core rather than leaving half of a frame
  // set drawn by each.
  const posed = throughPoser(choice, (poser, roster) => {
    // A schedule this candidate would not draw is refused before anything is posed, off the durations of the poser that
    // poses it (issue #1416) — a fallback re-runs this with the other poser's, which the core holds equal.
    if (environment !== undefined) {
      const drawn = poser.animations.filter((a) => only === undefined || a.name === only);
      const refusal = environmentRefusal(flags.environment, environment.steps, skeletonText, fps, drawn);
      if (refusal !== null) throw new UsageError(refusal);
    }
    // A pre-roll this candidate would not walk is refused off the same durations, for the same reason (issue #1684).
    if (preroll !== undefined) {
      const refusal = prerollRefusal(preroll, fps, poser.animations.filter((a) => only === undefined || a.name === only), physicsDeclared);
      if (refusal !== null) throw new UsageError(refusal);
    }
    if (framesAt !== undefined) {
      const targetSets =
        poser.animations.length === 0
          ? [{ name: SETUP_POSE_DIR, animation: null, last: 0 }]
          : poser.animations
              .filter((a) => only === undefined || a.name === only)
              .map((a) => ({ name: a.name, animation: a.name, last: Math.round(a.duration * fps) }));
      const refusal = framesAtRefusal(framesAt, fps, targetSets);
      if (refusal !== null) throw new UsageError(refusal);
    }
    // `null` is a skeleton that posed no vertex at all. One that posed a vertex
    // it cannot frame — Infinity or NaN — is thrown from the framing as a
    // `GeometryError` naming the number (issue #873), and one whose every vertex
    // sits at one point — every drawn bone unposed by the skin, or collapsed — as
    // an `UnframeablePoseError` (issue #997); neither reaches this. The roster is what
    // lets the second name the skins that pose a bone, whichever poser draws.
    const fitted = framingViewport(poser, maxSide, pose, roster);
    if (!fitted) {
      throw new UsageError(
        `${skeletonPath} posed no drawable attachment in any animation or in its setup pose${
          skin === undefined ? '' : ` under skin ${JSON.stringify(skin)}`
        } — there is nothing to draw`,
      );
    }
    // ⭐ A given box replaces the fitted one, and the framing still runs: it is what refuses a pose with nothing to draw,
    // one that is not finite and one with no extent, and a box given over such a pose would draw it in silence.
    const viewport =
      given === undefined
        ? fitted
        : given.by === '--viewport'
          ? viewportFor(given.box.x, given.box.y, given.box.x + given.box.width, given.box.y + given.box.height, maxSide)
          : given.viewport;

    // `sampleAll` covers the skeleton with no animation at all, which files its one
    // setup-pose frame under the reserved name. Narrowing to one animation reuses
    // the same sampler rather than a second path through it.
    //
    // `--geometry` rides on the SAME call (issue #864): the bones and the whole
    // attachments are read off the skeleton at the step that drew each frame, so
    // the export's grid is this frame set's by construction.
    // The bones ride along for --geometry and --angle-range, the whole attachments for --geometry and the two readings off them.
    const wantsBones = geometry || anglePairs !== undefined;
    const wantsGeometry = extremes || geometry || folds || passPairs !== undefined || seamPairs !== undefined;
    // The physics constraints each frame's step stepped ride along whenever the rig declares one (issue #1467): the
    // `physics:` line and frames.json's `physics` field are read off them.
    const sampling = {
      ...pose,
      ...(extremes ? { channels: true } : {}),
      ...(wantsBones ? { bones: true } : {}),
      ...(wantsGeometry ? { geometry: true } : {}),
      ...(physicsDeclared.length > 0 ? { physics: true } : {}),
    };
    const sampled: Map<string, Frame[]> =
      only === undefined
        ? sampleAll(poser, fps, sampling)
        : new Map([[only, sampleAnimation(poser, only, fps, sampling)]]);
    if (framesAt !== undefined) {
      const refusal = framesAtRefusal(
        framesAt,
        fps,
        [...sampled.entries()].map(([name, setFrames]) => ({
          name,
          animation: name === SETUP_POSE_DIR && facts.animations.length === 0 ? null : name,
          last: setFrames.length - 1,
        })),
      );
      if (refusal !== null) throw new UsageError(refusal);
    }
    const seamSamples = new Map<string, {
      text: string;
      first?: Uint8Array;
      wrap?: Uint8Array;
      selectedPreroll?: number;
    }>();
    if (wantsLoopSeam) {
      const viewportRecord = sidecarViewport(viewport);
      for (const [name, frames] of sampled) {
        const period = poser.animations.find((animation) => animation.name === name)?.duration;
        const identity = { spec: 'rigc-loop-seam/1', animation: period === undefined ? null : name, period: period ?? null, fps, viewport: viewportRecord };
        if (period === undefined || period <= 0) {
          const reason = period === undefined ? 'the skeleton has no animation' : 'the animation has no positive period';
          if (loopSearch !== undefined) throw new UsageError(`LOOP_SEAM_UNAVAILABLE: ${JSON.stringify(name)}: ${reason}`);
          seamSamples.set(name, { text: JSON.stringify({ ...identity, status: 'skip', code: 'LOOP_SEAM_UNAVAILABLE', reason }, null, 2) });
          continue;
        }
        const from = preroll ?? 0;
        const cap = loopSearch === undefined ? from : physicsDeclared.length === 0 || physicsMode === 'off' ? 0 : loopSearch.cap;
        const gridEnd = (cap + 1) * period * fps;
        const steps = gridEnd >= WALK_STEPS_HELD
          ? Math.ceil(gridEnd)
          : prerollWarmPoints(prerollStart(period, cap), fps) + Math.round(period * fps) + 1;
        if (steps >= WALK_STEPS_HELD) throw new UsageError(`LOOP_SEAM_UNAVAILABLE: ${JSON.stringify(name)} would walk ${steps} steps at ${fps} fps, more than the step list holds`);
        const series: Array<{ warmup: number } & ReturnType<typeof loopSeamPixels>> = [];
        for (let warmup = from; warmup <= cap; warmup++) {
          const take = warmup === from ? frames : sampleAnimation(poser, name, fps, { ...sampling, preroll: warmup });
          const first = renderFrame(take[0], pages, viewport, BACKGROUND);
          const sample = sampleLoopWrap(poser, name, period, fps, warmup, pose);
          const wrap = renderFrame(sample, pages, viewport, BACKGROUND);
          const figures = loopSeamPixels(first, wrap, loopSearch?.bar);
          series.push({ warmup, ...figures });
          if (loopSearch !== undefined && (figures.pixelsAbove ?? Infinity) > loopSearch.bar.pixelsAbove) continue;

          const firstBytes = encodePng(first.width, first.height, first.data);
          const wrapBytes = encodePng(wrap.width, wrap.height, wrap.data);
          const setDir = frameSetDir(name, fps);
          const report = {
            ...identity,
            status: loopSearch === undefined ? 'unjudged' : 'met',
            warmup,
            ...(loopSearch === undefined ? {} : { bar: loopSearch.bar, cap: loopSearch.cap }),
            first: { time: 0, ...loopSampleFile(`${setDir}/f0000.png`, firstBytes) },
            wrap: { time: period, encoding: 'png', ...loopSampleFile(`${setDir}/${LOOP_WRAP_FILE}`, wrapBytes) },
            ...figures,
            series,
          };
          sampled.set(name, take);
          seamSamples.set(name, {
            text: JSON.stringify(report, null, 2),
            first: firstBytes,
            wrap: wrapBytes,
            selectedPreroll: loopSearch !== undefined && warmup > 0 ? warmup : undefined,
          });
          break;
        }
        if (!seamSamples.has(name)) {
          throw new UsageError(`LOOP_SEAM_BAR_UNMET: ${JSON.stringify(name)} at ${fps} fps, bar ${JSON.stringify(loopSearch?.bar)}, cap ${cap}, series ${JSON.stringify(series)}`);
        }
      }
    }
    const extremeReadings = new Map<string, { reading: ReturnType<typeof extremesOf>; plate: Plate | null }>();
    if (extremes) {
      // Setup is an optional observation too: a failed extra read cannot turn a drawable set into a gate failure.
      let setup: Frame | undefined;
      let setupFailure: string | undefined;
      for (const [name, frames] of sampled) {
        let reading: ReturnType<typeof extremesOf> | undefined;
        try {
          reading = extremesOf(name === SETUP_POSE_DIR && facts.animations.length === 0 ? null : name, fps, frames, pose);
          let plate: Plate | null = null;
          if (reading.geometryPair !== null) {
            if (setupFailure !== undefined) throw new Error(setupFailure);
            if (setup === undefined) {
              try {
                setup = sampleSetupPose(poser, pose)[0];
                if (setup === undefined) throw new Error('setup pose sample is absent');
              } catch (err) {
                setupFailure = `setup pose observation failed: ${err instanceof Error ? err.message : String(err)}`;
                throw new Error(setupFailure);
              }
            }
            plate = extremesPlate(reading, setup, frames, pages, viewport);
          }
          extremeReadings.set(name, { reading, plate });
        } catch (err) {
          const refused = extremesRefusal(name === SETUP_POSE_DIR && facts.animations.length === 0 ? null : name, fps, frames, err instanceof Error ? err.message : String(err), reading);
          extremeReadings.set(name, { reading: refused, plate: null });
        }
      }
    }
    // Every file's text before the first write, so a refused number leaves the
    // output directory as it was rather than half of a frame set behind it.
    const geometryTexts = new Map<string, string>();
    if (geometry) {
      for (const [name, frames] of sampled) {
        const animation = name === SETUP_POSE_DIR && facts.animations.length === 0 ? null : name;
        geometryTexts.set(name, geometryText(geometryFileOf(poser, animation, fps, frames, viewport, skin, environment?.steps, preroll ?? seamSamples.get(name)?.selectedPreroll, physicsMode)));
      }
    }
    // The fold reading, off the very attachments the frames were drawn from, against the rest table the geometry
    // export writes — one per set, every mesh any of its frames shows.
    const foldReadings = new Map<string, ReturnType<typeof foldsFileOf>>();
    if (folds) {
      for (const [name, frames] of sampled) {
        const animation = name === SETUP_POSE_DIR && facts.animations.length === 0 ? null : name;
        const shown = frames.map((frame) => frame.attachments ?? []);
        const read = frames.map((frame) => ({ index: frame.index, time: frame.time, attachments: frame.attachments ?? [] }));
        foldReadings.set(name, foldsFileOf(animation, fps, skin, foldsOf(poser.rest(skin, shown), read)));
      }
    }
    // The pass-through reading, off the very pieces the frames are drawn from, in their draw order — one per set, every
    // pair the flag names. A pair whose slot draws on no frame of any set drawn is refused rather than read as 0.
    const passReadings = new Map<string, ReturnType<typeof passThroughFileOf>>();
    if (passPairs !== undefined) {
      const draws = new Set<string>();
      for (const frames of sampled.values()) for (const frame of frames) for (const piece of frame.pieces) draws.add(piece.slot);
      for (const pair of passPairs) {
        for (const slot of [pair.cloth, pair.leg]) {
          if (!draws.has(slot)) {
            throw new UsageError(
              `--pass-through: slot ${JSON.stringify(slot)} draws on no frame of [${[...sampled.keys()].join(', ')}]${skin === undefined ? '' : ` under skin ${JSON.stringify(skin)}`} ` +
                '— it shows no region or mesh there, so it has no drawn outline to read',
            );
          }
        }
      }
      for (const [name, frames] of sampled) {
        const animation = name === SETUP_POSE_DIR && facts.animations.length === 0 ? null : name;
        const shown = frames.map((frame) => frame.attachments ?? []);
        const read = frames.map((frame) => ({ index: frame.index, time: frame.time, pieces: frame.pieces, attachments: frame.attachments ?? [] }));
        try {
          passReadings.set(name, passThroughFileOf(animation, fps, skin, passThroughOf(passPairs, poser.rest(skin, shown), read, pages)));
        } catch (err) {
          if (err instanceof PassThroughError) throw new UsageError(`--pass-through, ${JSON.stringify(name)}: ${err.message}`);
          throw err;
        }
      }
    }
    // The seam reading, off the very pieces the frames are drawn from — one per set, every pair the flag names. A pair
    // whose slot draws on no frame of any set drawn is refused, as --pass-through refuses it, rather than read as a SKIP.
    const seamReadings = new Map<string, ReturnType<typeof seamFileOf>>();
    if (seamPairs !== undefined) {
      const cells = seamCells ? setupCellReader(() => sampleSetupPose(poser, { skin })[0].pieces, pages) : undefined;
      const draws = new Set<string>();
      for (const frames of sampled.values()) for (const frame of frames) for (const piece of frame.pieces) draws.add(piece.slot);
      for (const pair of seamPairs) {
        for (const slot of [pair.a, pair.b]) {
          if (!draws.has(slot)) {
            throw new UsageError(
              `--seam: slot ${JSON.stringify(slot)} draws on no frame of [${[...sampled.keys()].join(', ')}]${skin === undefined ? '' : ` under skin ${JSON.stringify(skin)}`} ` +
                '— it shows no region or mesh there, so it has no drawing to read a seam of',
            );
          }
        }
      }
      for (const [name, frames] of sampled) {
        const animation = name === SETUP_POSE_DIR && facts.animations.length === 0 ? null : name;
        const shown = frames.map((frame) => frame.attachments ?? []);
        const read = frames.map((frame) => ({ index: frame.index, time: frame.time, pieces: frame.pieces, attachments: frame.attachments ?? [] }));
        try {
          seamReadings.set(name, seamFileOf(animation, fps, skin, seamsOf(seamPairs, poser.rest(skin, shown), read, pages, {}, { cells })));
        } catch (err) {
          if (err instanceof SeamError) throw new UsageError(`--seam, ${JSON.stringify(name)}: ${err.message}`);
          throw err;
        }
      }
    }
    // The angle reading, off the very bones the frames were posed with — one per set, every pair the flag names.
    const angleReadings = new Map<string, AngleRangeReading[]>();
    if (anglePairs !== undefined) {
      for (const [name, frames] of sampled) {
        const read = frames.map((frame) => ({ index: frame.index, time: frame.time, bones: frame.bones ?? [] }));
        try {
          angleReadings.set(name, angleRangesOf(anglePairs, read, JSON.stringify(name)));
        } catch (err) {
          if (err instanceof AngleRangeError) throw new UsageError(err.message);
          throw err;
        }
      }
    }
    // The overlap reading, off the very pieces the frames are drawn from, in their draw order, on the frames' own
    // viewport — one per set — and its outline plates, drawn here so a refusal leaves nothing written.
    const overlapReadings = new Map<string, { file: ReturnType<typeof overlapsFileOf>; plates: Map<number, Plate> }>();
    if (overlaps) {
      for (const [name, frames] of sampled) {
        const animation = name === SETUP_POSE_DIR && facts.animations.length === 0 ? null : name;
        try {
          const reading = overlapsOf(frames, pages, viewport);
          const participants = plateParticipants(reading.pairs);
          const plates = new Map<number, Plate>();
          for (const index of reading.plated.keys()) {
            const plate = overlapPlate(reading, index, participants, viewport);
            if (plate !== null) plates.set(index, plate);
          }
          overlapReadings.set(name, { file: overlapsFileOf(animation, fps, skin, reading), plates });
        } catch (err) {
          if (err instanceof OverlapError) throw new UsageError(`--overlaps, ${JSON.stringify(name)}: ${err.message}`);
          throw err;
        }
      }
    }
    const sheetPacks = new Map<string, SheetSetPack>();
    if (wantsSheet) {
      const modelDocText = modelTextBeside(skeletonPath, skeletonText) ?? null;
      const rigName = sheetRigNameOf(skeletonPath, modelDocText, skeletonText);
      const source = sheetSourceOf(skeletonPath, skeletonText, modelDocText);
      const pinned = given === undefined ? undefined : pinnedRecord(given.by, outsideViewport(sampled, viewport));
      for (const [name, frames] of sampled) {
        const animation = name === SETUP_POSE_DIR && facts.animations.length === 0 ? null : name;
        const setName = frameSetDir(name, fps);
        try {
          sheetPacks.set(
            name,
            buildSheetSet({
              rigName,
              setName,
              animation,
              fps,
              maxSide,
              viewport,
              frames,
              atlasPages: pages,
              source,
              format: sheetFormat,
              pageEdges: sheetPageEdges,
              skin,
              subset,
              environment: environment?.steps,
              preroll: preroll ?? seamSamples.get(name)?.selectedPreroll,
              physicsMode,
              pinned,
            }),
          );
        } catch (err) {
          if (err instanceof SheetUsageError) throw new UsageError(err.message);
          throw err;
        }
      }
    }
    return { viewport, fitted, sampled, seamSamples, extremeReadings, geometryTexts, foldReadings, passReadings, seamReadings, angleReadings, overlapReadings, sheetPacks };
  });
  const { viewport, fitted, sampled, seamSamples, extremeReadings, geometryTexts, foldReadings, passReadings, seamReadings, angleReadings, overlapReadings, sheetPacks } = posed.value;
  console.log(`  ..    poser    ${posed.note}`);
  if (environment !== undefined) {
    const response = environmentResponse(skeletonText);
    console.log(
      `  ..    world    ${environment.steps.length} step(s) from ${environment.path} (x right, y down; the runtime's wind [1, 0] and gravity [0, 1] before the first) — ` +
        `wind answered by ${response.wind.join(', ') || 'none'}; gravity by ${response.gravity.join(', ') || 'none'}`,
    );
  }
  if (preroll !== undefined) {
    console.log(
      `  ..    preroll  ${preroll} loop(s) of each set walked on a looping track before the loop recorded, drawn by no frame — ` +
        'the physics carried across every wrap, as a player\'s looping track carries it',
    );
  }
  console.log(`  ..    ${viewport.width}x${viewport.height}px at ${fps} fps, ${sampled.size} set(s) -> ${outRoot}`);
  // Whether physics ran (issue #1467): said once for a rig with nothing to step, and per set below for one with.
  if (physicsDeclared.length === 0) console.log(`  ..    ${PHYSICS_NONE_LINE}`);
  if (!facts.declaresStage) console.log(`  ..    ${STAGELESS_FRAMING.render}`);
  // A given box (issue #1414): said with the box it replaced, and every slot it leaves part of out, by set and frame.
  const outside = given === undefined ? [] : outsideViewport(sampled, viewport);
  if (given !== undefined) {
    const f = (n: number): string => String(Number(n.toFixed(4)));
    const box = (v: Viewport): string => `world x ${f(v.minX)}..${f(v.maxX)}, y ${f(v.minY)}..${f(v.maxY)}`;
    console.log(
      `  ..    viewport given by ${given.by}${given.by === '--viewport-from' ? ` ${given.path}` : ''}: ${box(viewport)} at ${f(viewport.scale)} px per unit, y up ` +
        `(fitted, the box would be ${box(fitted)}) — ${outside.length === 0 ? 'every drawn piece of every frame is inside it' : `${outside.length} slot(s) reach past it, named below`}`,
    );
    for (const reading of outside) console.log(`  ..    outside  ${outsideLine(reading, fps)}`);
  }

  mkdirSync(outRoot, { recursive: true });
  // An earlier receipt cannot describe this render: removed before the first write, so a render that stops leaves none.
  rmSync(join(outRoot, RENDER_RUN_FILE), { force: true });
  // A prior observation cannot describe the new frames, including an observation-only render.
  rmSync(join(outRoot, 'boundary.json'), { force: true });
  if (extremesOnly) {
    // Reuse the same posed grid and plates; selecting extremes needs no ordinary pixels.
    // Clear only the selected sets, just as the ordinary render does. No frames.json
    // is written: this output is an observation, not a frame set consumable by check.
    for (const [name, extreme] of extremeReadings) {
      const dir = join(outRoot, frameSetDir(name, fps));
      if (existsSync(dir)) rmSync(dir, { recursive: true });
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'extremes.json'), extremesText(extreme.reading));
      if (extreme.plate !== null) extreme.plate.writePng(join(dir, 'extremes.png'));
      console.log(`  ..    ${extremesLine(extreme.reading)}`);
    }
    // A prior ordinary render's index would falsely advertise now-removed frames.
    rmSync(join(outRoot, FRAMES_SIDECAR), { force: true });
    stampRun([...extremeReadings.keys()].flatMap((name) => filesWrittenUnder(join(outRoot, frameSetDir(name, fps)))));
    return;
  }
  const sets: FrameSet[] = [];
  // A mesh's setup faults are a property of the mesh, not of an animation: said once, the first time a set shows it.
  const faultsSaid = new Set<string>();
  for (const [name, frames] of sampled) {
    // Same naming as a reference render: the protocol rate says nothing, any
    // other rate says itself, so two rates of one animation sit side by side.
    const dirName = frameSetDir(name, fps);
    const dir = join(outRoot, dirName);
    // Cleared rather than written over: a shorter animation would otherwise leave
    // the tail of a longer previous run on disk, and stale frames in a frame set
    // are indistinguishable from real ones.
    if (existsSync(dir)) rmSync(dir, { recursive: true });
    mkdirSync(dir, { recursive: true });
    const seamSample = seamSamples.get(name);
    const indicesToWrite = framesAt ?? frames.map((_, idx) => idx);
    for (const i of indicesToWrite) {
      const frame = frames[i];
      const file = join(dir, `f${String(frame.index).padStart(4, '0')}.png`);
      if (frame.index === 0 && seamSample?.first !== undefined) writeFileSync(file, seamSample.first);
      else renderFrame(frame, pages, viewport, BACKGROUND).writePng(file);
    }
    if (seamSample !== undefined) {
      if (seamSample.wrap !== undefined) writeFileSync(join(dir, LOOP_WRAP_FILE), seamSample.wrap);
      else console.log(`  ..    LOOP_SEAM_UNAVAILABLE: ${JSON.stringify(name)} SKIP (see ${LOOP_SEAM_FILE})`);
      writeFileSync(join(dir, LOOP_SEAM_FILE), `${seamSample.text}\n`);
    }
    // One frame has nothing to compare itself against, so it gets no sheet — it
    // would be the same picture with a border and a "0" on it. Under `--frames-at`
    // the sheet is likewise omitted (issue #1831): `check` reads `contact.png`
    // as a full `sampled`-tile grid whenever fewer stills sit on disk.
    const sheet = framesAt === undefined && frames.length > 1;
    if (sheet) contactSheet(frames, pages, viewport, SHEET_TILE).writePng(join(dir, SHEET_FILE));
    const geometryOut = geometryTexts.get(name);
    if (geometryOut !== undefined) writeFileSync(join(dir, GEOMETRY_FILE), geometryOut);
    const foldReading = foldReadings.get(name);
    if (foldReading !== undefined) writeFileSync(join(dir, FOLDS_FILE), foldsText(foldReading));
    const passReading = passReadings.get(name);
    if (passReading !== undefined) writeFileSync(join(dir, PASS_THROUGH_FILE), passThroughText(passReading));
    const extreme = extremeReadings.get(name);
    if (extreme !== undefined) {
      writeFileSync(join(dir, 'extremes.json'), extremesText(extreme.reading));
      if (extreme.plate === null) rmSync(join(dir, 'extremes.png'), { force: true });
      else extreme.plate.writePng(join(dir, 'extremes.png'));
      console.log(`  ..    ${extremesLine(extreme.reading)}`);
    }
    const seamReading = seamReadings.get(name);
    if (seamReading !== undefined) writeFileSync(join(dir, SEAM_FILE), seamText(seamReading));
    const overlapReading = overlapReadings.get(name);
    if (overlapReading !== undefined) {
      writeFileSync(join(dir, OVERLAPS_FILE), overlapsText(overlapReading.file));
      for (const [index, plate] of overlapReading.plates) plate.writePng(join(dir, overlapsPlateFile(index)));
    }
    const sheetPack = sheetPacks.get(name);
    if (sheetPack !== undefined) {
      for (const page of sheetPack.pages) {
        page.plate.writePng(join(dir, page.image));
        writeFileSync(join(dir, page.table), page.jsonText);
      }
      writeFileSync(join(dir, SHEET_MANIFEST_FILE), sheetPack.manifestText);
    }
    const duration = frames[frames.length - 1].time;
    const physics = physicsDeclared.length === 0 ? undefined : physicsSteppedOf(frames, fps);
    const selectedFrames =
      framesAt === undefined
        ? undefined
        : framesAt.map((i) => ({ index: frames[i].index, time: frames[i].time }));
    sets.push({
      dir: dirName,
      animation: name === SETUP_POSE_DIR && facts.animations.length === 0 ? null : name,
      fps,
      sampled: frames.length,
      written: selectedFrames === undefined ? frames.length : selectedFrames.length,
      stride: 1,
      duration,
      ...(selectedFrames === undefined ? {} : { frames: selectedFrames }),
      ...(seamSample?.selectedPreroll === undefined ? {} : { preroll: seamSample.selectedPreroll }),
      ...(physics === undefined ? {} : { physics: { stepped: physics.stepped.length, fps } }),
      ...(overlapReading === undefined ? {} : { overlaps: overlapsRecord(overlapReading.file, overlapReading.plates.size) }),
      ...(sheetPack === undefined ? {} : { sheet: sheetSidecarRecord(sheetPack) }),
    });
    const how = frames.length === 1 ? 'a single pose' : `${duration.toFixed(3)}s`;
    const countSaid = selectedFrames === undefined ? `${frames.length} frame(s)` : `${selectedFrames.length} of ${frames.length} frame(s)`;
    const folding = foldReading?.meshes.filter((m) => m.worst !== null).length ?? 0;
    const foldNote = foldReading === undefined ? '' : ` + ${FOLDS_FILE} (${folding} of ${foldReading.meshes.length} mesh(es) fold)`;
    const passing = passReading?.pairs.filter((p) => p.frames.length > 0).length ?? 0;
    const passNote = passReading === undefined ? '' : ` + ${PASS_THROUGH_FILE} (${passing} of ${passReading.pairs.length} pair(s) pass through)`;
    const opening = seamReading?.pairs.filter((p) => p.opens.length > 0).length ?? 0;
    const seamNote = seamReading === undefined ? '' : ` + ${SEAM_FILE} (${opening} of ${seamReading.pairs.length} pair(s) open)`;
    const overlapNote =
      overlapReading === undefined
        ? ''
        : ` + ${OVERLAPS_FILE} (${overlapReading.file.pairs.filter((p) => p.varies).length} moving pair(s), ${overlapReading.plates.size} outline plate(s))`;
    const sheetNote =
      sheetPack === undefined
        ? ''
        : ` + ${sheetPack.pages.map((p) => `${p.image} + ${p.table}`).join(' + ')} + ${SHEET_MANIFEST_FILE} (${sheetPack.pages.length} page(s), ${sheetPack.pageEdges})`;
    const extras = `${sheet ? ` + ${SHEET_FILE}` : ''}${sheetNote}${geometryOut === undefined ? '' : ` + ${GEOMETRY_FILE}`}${foldNote}${passNote}${seamNote}${overlapNote}`;
    console.log(`  ..    ${name.padEnd(16)} ${countSaid}, ${how}${extras} -> ${dir}`);
    if (physics !== undefined) console.log(`  ..    ${physicsLine(physics.stepped, physicsDeclared, fps, frames.length, physicsMode)}`);
    for (const mesh of foldReading?.meshes ?? []) {
      const key = `${mesh.slot}\u0000${mesh.attachment}`;
      const fault = faultsSaid.has(key) ? null : setupFaultLine(mesh);
      faultsSaid.add(key);
      if (fault !== null) console.log(`  ..    setup    ${fault}`);
      const line = foldLine(foldReading?.animation ?? null, fps, mesh);
      if (line !== null) console.log(`  ..    folds    ${line}`);
    }
    for (const pair of passReading?.pairs ?? []) {
      console.log(`  ..    pass     ${passSummaryLine(passReading?.animation ?? null, fps, pair)}`);
      for (const frame of pair.frames) console.log(`  ..    pass     ${passFrameLine(passReading?.animation ?? null, pair, frame)}`);
    }
    for (const pair of seamReading?.pairs ?? []) console.log(`  ..    seam     ${seamLine(seamReading?.animation ?? null, fps, pair)}`);
    if (overlapReading !== undefined) {
      const still = staticLine(overlapReading.file.animation, overlapReading.file.pairs);
      if (still !== null) console.log(`  ..    overlap  ${still}`);
      for (const pair of overlapReading.file.pairs) if (pair.varies) console.log(`  ..    overlap  ${overlapLine(overlapReading.file.animation, pair)}`);
    }
    for (const reading of angleReadings.get(name) ?? []) {
      console.log(`  ..    angle    ${angleRangeLine(name === SETUP_POSE_DIR && facts.animations.length === 0 ? null : name, fps, reading)}`);
    }
  }

  // The sidecar is what makes this a frame SET rather than a pile of pictures:
  // the world box every frame is a picture of, so a distance measured in pixels
  // converts back to the units the rig is authored in — and so `rigc check` can
  // render something else into the same grid later.
  const sidecar: FramesSidecar = {
    spec: FRAMES_SPEC,
    // Written only when a skin was asked for: absent says "no skin was set",
    // which is both what this run did and what every frame set written before
    // #571 did. See `FramesSidecar.skin`.
    ...(skin === undefined ? {} : { skin }),
    // Written only when a subset was asked for, for the same reason: a render of
    // every slot says nothing and stays the bytes it always was (issue #835).
    ...subsetFields(subset),
    // Written only when a schedule was given (issue #1416): a render without one says nothing and stays the bytes it was.
    ...(environment === undefined ? {} : { environment: environment.steps }),
    // Written only when a pre-roll was asked for (issue #1684), for the same reason.
    ...(preroll === undefined ? {} : { preroll }),
    ...(physicsMode === undefined ? {} : { physicsMode }),
    // Written only when the box was given (issue #1414): a fitted render says nothing and stays the bytes it was.
    ...(given === undefined ? {} : { pinned: pinnedRecord(given.by, outside) }),
    background: BACKGROUND,
    // The one spelling `geometry.json` repeats, so the two files cannot state
    // two boxes for one grid.
    viewport: sidecarViewport(viewport),
    sets: [...sets].sort((a, b) => a.dir.localeCompare(b.dir)),
  };
  writeFileSync(join(outRoot, FRAMES_SIDECAR), `${JSON.stringify(sidecar, null, 2)}\n`);
  console.log(`rigc: wrote ${join(outRoot, FRAMES_SIDECAR)}`);
  if (flags['boundary-from'] !== undefined) {
    const reading = boundaryComparison(resolve(flags['boundary-from']), outRoot, sidecar);
    writeFileSync(join(outRoot, 'boundary.json'), `${JSON.stringify(reading, null, 2)}\n`);
    const detail = 'reason' in reading ? reading.reason : `max ${String(reading.maxPixels)} L-infinity px over ${reading.frames.length} frame(s)`;
    console.log(`  ..    boundary ${reading.status}: ${detail}`);
    console.log(`rigc: wrote ${join(outRoot, 'boundary.json')}`);
  }
  stampRun([
    ...sets.flatMap((set) => filesWrittenUnder(join(outRoot, set.dir))),
    join(outRoot, FRAMES_SIDECAR),
    ...(flags['boundary-from'] === undefined ? [] : [join(outRoot, 'boundary.json')]),
  ]);
}
