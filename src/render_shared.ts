/**
 * What a render is, whichever poser draws it — everything `./render.ts` held
 * that does not link spine-core (issue #1052, step 4e of #380).
 *
 * Moved unchanged: the frame-set contract (`frames.json`, the contact sheet),
 * the posing seam and its samplers, the candidate a render or a check loads
 * and its poser choice, the geometry export, texture substitution, the framing
 * and the rasteriser. `./render.ts` keeps what names the runtime — spine-core's
 * implementation of the seam, loading a Spine export, the atlas class — and
 * re-exports every name below that it exported before, so a dependant's import
 * resolves where it always did. See `./render.ts`'s header for what the
 * rasteriser draws and the conventions it owns; they are this file's now.
 *
 * ⭐ Where a function here reaches an input only the runtime can read — a
 * Spine export, `--poser spine`, a fallback the poser line names, a skeleton
 * spine-core already parsed — it asks the seam (`./spine_side.ts`) for the
 * Spine side rather than importing it. The local functions under *the Spine
 * side, through the seam* below carry the names the bodies always called, so
 * the bodies read as they did; `./render.ts` registers the implementations
 * when it is loaded. An entry that never loads it links nothing of the
 * runtime here, and such an input is refused by name (`SpineRuntimeError`).
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { type Plate, readPlate } from '../tools/plate.ts';
import { parseAtlasText } from './atlas.ts';
import { CoreInputError } from './core/index.ts';
import { environmentAt, type EnvironmentStep } from './environment.ts';
import { MODEL_DOCUMENT_FILE } from './model.ts';
import { coreDocumentFacts, corePoser, SlotSubsetError, subsetOver, type CoreDocumentFacts } from './render_core.ts';
import { atlasPagePath } from './render_shared/atlas-pages.ts';
import { rosterDifference, skeletonFacts, skeletonRosters, type SkeletonFacts } from './render_shared/candidate-facts.ts';
import { atlasAbsent, type CandidatePairError, pageRefusal, pairRefusal } from './render_shared/candidate-refusals.ts';
import {
  extendBox, type FramingBox, FRAMING_FPS, type FramingSets, ONE_SET_AT_A_TIME, rosterBehind,
  slotsOnUnposedBones, UnframeablePoseError, unframeableSentence,
} from './render_shared/framing.ts';
import {
  checkVertexPairs, frameWhere, GEOMETRY_COORDINATES, GEOMETRY_SPEC, GeometryError, type GeometryFile, type GeometryFrame,
  type NamedPose, nonFiniteSentence, refuseNonFinite, sidecarViewport,
} from './render_shared/geometry.ts';
import { SETUP_POSE_DIR } from './render_shared/naming.ts';
import type { AttachmentPose, Frame, PoseOptions, Viewport } from './render_shared/pose.ts';
import { type MakeCorePoser, type PoserChoice, PoserChoiceError, type PoserName, posersOver } from './render_shared/poser-choice.ts';
import type { DrawOptions, Posed, Poser, PoseSource, SkeletonData, SkinRoster } from './render_shared/poser.ts';
import { prerollStart, prerollTimes } from './render_shared/preroll.ts';
import { atlasPageNames, poserOf, requireSpineRuntime, spineFacts, spineSkeletonData } from './render_shared/spine.ts';
import { regionKey } from './render_shared/substitution.ts';
import { PAD, viewportFor } from './render_shared/viewport.ts';

export { atlasPagePath, atlasScales } from './render_shared/atlas-pages.ts';
export { skeletonFacts, type SkeletonFacts } from './render_shared/candidate-facts.ts';
export { CandidateAtlasError, CandidatePairError } from './render_shared/candidate-refusals.ts';
export { FRAMING_FPS, type FramingSets, ONE_SET_AT_A_TIME, slotsOnUnposedBones, UnframeablePoseError, unframeableSentence } from './render_shared/framing.ts';
export {
  GEOMETRY_COORDINATES, GEOMETRY_FILE, GEOMETRY_SPEC, type GeometryBone, GeometryError, type GeometryFile,
  type GeometryFrame, geometryText, sidecarViewport,
} from './render_shared/geometry.ts';
export { type MakeCorePoser, POSER_NAMES, type PoserChoice, PoserChoiceError, type PoserName, refuseUnchosen, throughPoser } from './render_shared/poser-choice.ts';
export type { AttachmentRest, DrawOptions, Posed, Poser, PoseSource, SkinRoster } from './render_shared/poser.ts';
export {
  SUBSTITUTE_PAGE, substituteTexture, type SubstituteRegion, type SubstitutionReader,
  type TextureSubstitution, textureSubstitutionFromText,
} from './render_shared/substitution.ts';

export * from './render_shared/naming.ts';
export * from './render_shared/manifest.ts';
export * from './render_shared/pose.ts';
export * from './render_shared/preroll.ts';
export * from './render_shared/viewport.ts';
export * from './render_shared/draw.ts';
export * from './render_shared/bounds.ts';

export { bilinear, bilinearChannels, blitPiece, type EmitPixel, rasteriseMesh, rasterisePiece, rasteriseQuad } from './render_shared/raster.ts';

/** `./render.ts`'s choice of posers over a skeleton it parsed itself (`candidatePosers`). */
export { choosePosers, pairRefusal, regionKey };

/**
 * Why a slot subset cannot be drawn — `./render_core.ts` declares it, so the
 * spine-core poser and the core poser throw one class (issue #968).
 */
export { SlotSubsetError };

/**
 * Every page named, read from `atlasDir` by that name — the images a candidate
 * is drawn from, whichever poser draws it. A page that is not there is
 * `absent`'s refusal, handed the page's absolute path (issues #1033, #1042):
 * left to `readPlate`, it surfaced as an ENOENT and a stack. A page that is
 * there and is not a PNG says so itself (`readPlate`).
 */
function pagesAt(names: readonly string[], atlasDir: string, absent: (page: string) => Error): Map<string, Plate> {
  const pages = new Map<string, Plate>();
  for (const name of names) {
    const path = atlasPagePath(atlasDir, name);
    if (!existsSync(path)) throw absent(resolve(path));
    pages.set(name, readPlate(path));
  }
  return pages;
}

/** A candidate as `render` and `check` read it: the posers, the facts and the pages (issue #1014). */
export interface Candidate {
  choice: PoserChoice;
  facts: SkeletonFacts;
  pages: Map<string, Plate>;
}

/**
 * Load a candidate for `render` or `check`, choosing its poser FIRST (issue
 * #1014): a rigc build the core poses reads its facts off its model document
 * and its own JSON (`coreFacts`), its page images by the names the
 * document's `pages` gives (a `rigc-compiled/1` document's, by its atlas's)
 * and its skin roster off the document, and spine-core is never loaded for
 * it; `input.atlasText` is `null` where the atlas file is not there, which only
 * a `rigc-compiled/2` document the core poses is drawn without (issue #1020 —
 * anything else is refused, `CandidateAtlasError`); anything else — a Spine export,
 * `--poser spine`, a candidate handed over as text (`paths` null, `unplaced`
 * the reason) — is loaded through spine-core as `posableFromText` always
 * loaded it. The choice's spine-core poser stays unloaded until something
 * reads it, which on a rigc build is a fallback the poser line names.
 *
 * `--poser core` on an input that cannot carry it is NOT refused here: the
 * caller says it where it always has (`refuseUnchosen`), after the flags that
 * refuse before it.
 */
export function loadCandidate(
  input: { skeletonText: string; atlasText: string | null; atlasDir: string; label: string },
  paths: { skeleton: string; atlas: string } | null,
  forced: PoserName | undefined,
  options: { make?: MakeCorePoser; unplaced?: string } = {},
): Candidate {
  let data: SkeletonData | null = null;
  let choice: PoserChoice | null = null;
  // `null` is an atlas file that is not there (issue #1020): a candidate the core draws from its document needs none, and anything read through one is refused naming the file before the runtime is touched.
  const atlasText = (why: string): string => {
    if (input.atlasText === null) throw atlasAbsent(paths?.atlas ?? '(no atlas)', input.label, why);
    return input.atlasText;
  };
  // A pair the runtime cannot load — a skeleton.json or an atlas from another build beside this one's document — is
  // refused by name rather than surfacing the runtime's own throw and stack (issue #1033); `spineSkeletonData` is
  // where the catch is.
  // Under `--poser core` the runtime is loaded only for the facts the flags are checked against, and nothing would be
  // drawn through it: the refusal that is true there is the flag's, the one `refuseUnchosen` would have said next.
  const refusing = (refusal: CandidatePairError): Error =>
    forced === 'core' && choice !== null && choice.core === null ? new PoserChoiceError(`--poser core: ${choice.why}`) : refusal;
  const spineLoad = (text: string, why: string): SkeletonData =>
    spineSkeletonData(input.skeletonText, text, (runtime) => refusing(pairRefusal(input.label, paths, why, runtime)));
  const spineData = (): SkeletonData => {
    if (data === null) {
      const why = choice === null || choice.core !== null ? 'a fallback from the core poser' : choice.why;
      const text = atlasText(why);
      requireSpineRuntime(input.label, why);
      data = spineLoad(text, why);
    }
    return data;
  };
  const chosen =
    paths === null
      ? { choice: posersOver(forced, null, forced === 'spine' ? '--poser spine' : (options.unplaced ?? 'no path to find a model document beside'), spineData), document: null }
      : choosePosers(paths.skeleton, paths.atlas, input.atlasText, forced, spineData, options.make ?? corePoser);
  choice = chosen.choice;
  if (choice.core !== null && chosen.document !== null) {
    // A rigc-compiled/2 document names its pages; a /1 document is posed only with its atlas beside it, which names them (`choosePosers`).
    const named = chosen.document.pageNames;
    const names = named ?? parseAtlasText(atlasText(choice.why)).pages.map((page) => page.name);
    // A page the build names that is not here is a build moved away from where it was built (issue #1042): the
    // core accepted these files as one build, so the refusal does not say they are not one.
    const by = named === null || paths === null ? null : join(dirname(resolve(paths.skeleton)), MODEL_DOCUMENT_FILE);
    const reading = { by, draws: 'the core draws this build from it', refusedBuild: false };
    const accepted = choice.why;
    const pageDir = by === null ? input.atlasDir : dirname(by);
    const pages = pagesAt(names, pageDir, (page) => pageRefusal(page, paths, accepted, reading));
    return { choice, facts: coreFacts(input.skeletonText, input.atlasText, choice.core, chosen.document), pages };
  }
  const text = atlasText(choice.why);
  requireSpineRuntime(input.label, choice.why);
  // `posableFromText`'s two steps, in its order — every page the atlas declares, then the skeleton — each refusing
  // by name where the pair is not one: a page that is not there (`pageRefusal`), a skeleton the runtime cannot load
  // against the atlas (`spineLoad`). The directory is called "not one build" only where the core refused its files —
  // `--poser spine` never asked the core, and a build moved whole is one build whose pages are elsewhere.
  const reading = { by: null, draws: 'spine-core draws this pair through that atlas', refusedBuild: forced !== 'spine' };
  const why = choice.why;
  const pages = pagesAt(
    atlasPageNames(text),
    input.atlasDir,
    (page) => refusing(pageRefusal(page, paths, why, reading)),
  );
  data = spineLoad(text, choice.why);
  return { choice, facts: spineFacts(data, text), pages };
}

/**
 * A candidate's facts when the core poses it (issue #1020): what the model
 * document states, read from it — the bone tree and the slot list (the core
 * poser's own, which `rosterDifference` held to the Spine file's before the
 * core was chosen) and the slot subset's roster (`coreDocumentFacts`). Since
 * issue #1026 a `rigc-compiled/3` document states the rest too — the order
 * the animations and skins are listed in (the editor's, `editorOrder`),
 * whether a stage is declared (`stage`) and its pages' `scale:` lines — and
 * nothing is read off `skeleton.json` or the atlas. A `/2` or `/1` document
 * states none of those, so they are read where they were before: the orders
 * and the stage off the skeleton's own JSON, the scale lines off the atlas
 * (`null` with it gone) — and the poser line says so (`unstatedClause`).
 */
function coreFacts(skeletonText: string, atlasText: string | null, poser: Poser, document: CoreDocumentFacts): SkeletonFacts {
  const unstated = (): Pick<SkeletonFacts, 'atlasScales' | 'animations' | 'skins' | 'declaresStage'> => {
    const spine = skeletonFacts(skeletonText, atlasText);
    return { atlasScales: spine.atlasScales, animations: spine.animations, skins: spine.skins, declaresStage: spine.declaresStage };
  };
  const read = document.stated === null ? unstated() : { ...document.stated, atlasScales: document.stated.scales };
  return {
    atlasScales: read.atlasScales,
    animations: read.animations,
    skins: read.skins,
    declaresStage: read.declaresStage,
    bones: poser.bones,
    slots: poser.slots,
    subset: (opts, skin) => subsetOver(document.subset, opts, skin),
  };
}

// ---------------------------------------------------------------------------
// the posing seam (issue #965, step 3a of #380)
// ---------------------------------------------------------------------------
//
// ⭐ Everything this file reads off a posed skeleton goes through one
// interface, `Poser`, and the samplers below are written against it alone. The
// implementation behind it today is spine-core's (`spinePoser`, further down);
// the core-backed poser of issue #968 is a SECOND implementation of the same
// interface, handed to the same samplers, rather than a rewrite of them. What
// the interface fixes is exactly what a consumer of a posed frame reads:
//
// - the setup pose, under a skin or under none;
// - an animation's frames at `i/fps` for `i = 0..count`, one continuous
//   trajectory stepped once per frame (the stepping recipe is the
//   implementation's; the schedule — which `i`, what `count`, what time a
//   frame is filed under — is the sampler's, and stays here);
// - per posed frame: the pieces in draw order (world vertices, page UVs,
//   triangles, tint, dark, page, clip output), the bone snapshots, and every
//   slot's whole attachment geometry;
// - the rest table, and the names a geometry file and a slot subset read.
//
// The framing samples are not a fourth entry: `framingViewport` is the same
// animation entry at `FRAMING_FPS` with the clip off.
//
// 🔒 What stays spine-core's and outside the seam, deliberately: an export's
// atlas (`posableFromText`'s pages, and `substituteTexture`'s region lookup on
// anything spine-core poses — a rigc build the core poses reads both through
// rigc's own reader since issue #1020) and `posedNumbersOf`, which `validate.ts` calls on a spine-core
// skeleton it stepped itself (A10's runtime supplier), so the round trip keeps its spine-core
// entry whatever poses the renders.

/** A sampler's `PoseOptions` as a draw walk reads them, the subset resolved once, on the first frame posed. */
function drawResolver(poser: Poser, opts: PoseOptions | undefined): () => DrawOptions {
  let draw: DrawOptions | undefined;
  return () => {
    draw ??= { subset: poser.subset(opts, opts?.skin), unclipped: opts?.unclipped === true, texture: opts?.texture === true };
    return draw;
  };
}

/** One frame off one posed moment, with what `opts` asked to record beside the pieces. */
function frameOf(index: number, time: number, posed: Posed, draw: DrawOptions, opts: PoseOptions | undefined): Frame {
  let channels: Pick<Frame, 'channels' | 'channelError'> = {};
  if (opts?.channels) {
    try {
      if (posed.channels === undefined) throw new Error('poser does not expose local channels');
      channels = { channels: posed.channels() };
    }
    catch (err) { channels = { channelError: `frame ${index}: local channel read failed: ${err instanceof Error ? err.message : String(err)}` }; }
  }
  return {
    index,
    time,
    pieces: posed.pieces(draw),
    ...channels,
    ...(opts?.bones ? { bones: posed.bones() } : {}),
    ...(opts?.geometry ? { attachments: opts.channels ? posed.attachments(true) : posed.attachments() } : {}),
    ...(opts?.physics ? { physics: posed.physics() } : {}),
  };
}

/**
 * Sample one animation at a fixed rate and collect the posed pieces per frame.
 *
 * Frame `i` is the pose at `i/fps`, for `i = 0..round(duration·fps)` — the
 * schedule is this function's; how a pose reaches `i/fps` is the poser's.
 */
export function sampleAnimation(source: PoseSource, name: string, fps: number, opts?: PoseOptions): Frame[] {
  const poser = poserOf(source);
  const animation = poser.animations.find((a) => a.name === name);
  if (!animation) {
    throw new Error(
      `no animation "${name}" in this skeleton; it has [${poser.animations.map((a) => a.name).join(', ') || 'none'}]`,
    );
  }
  if (!Number.isFinite(fps) || fps <= 0) throw new Error(`animation "${name}" fps is ${fps}, expected a finite positive rate`);
  const step = 1 / fps;
  if (!Number.isFinite(step)) throw new Error(`animation "${name}" fps is ${fps}, expected a finite frame interval`);
  const count = Math.round(animation.duration * fps);
  if (!Number.isSafeInteger(count) || animation.duration < 0 || count >= 2 ** 32 - 1) {
    throw new Error(`animation "${name}" duration ${animation.duration} at ${fps} fps gives ${count} steps, expected a non-negative duration and fewer than ${2 ** 32 - 1} steps`);
  }
  const draw = drawResolver(poser, opts);
  const frames: Frame[] = [];
  const preroll = opts?.preroll;
  if (preroll !== undefined) {
    // Refused by name at the CLI first (`readPrerollFlag`); here so no other caller walks a pre-roll nobody defined.
    if (!Number.isInteger(preroll) || preroll < 1) throw new Error(`preroll is ${String(preroll)}, not a whole number of loops at or above 1`);
    if (opts?.environment !== undefined) throw new Error('preroll and environment were both given: nothing settles which clock the schedule is read on under a pre-roll');
    // The track loops; every pose before track time `preroll · duration` is walked and drawn by no frame (issue #1684).
    const { times, first, clock } = prerollTimes(animation.duration, fps, preroll);
    const recorded = (i: number, posed: Posed): void => {
      if (i >= first) frames.push(frameOf(i - first, (i - first) * step, posed, draw(), opts));
    };
    poser.animation(name, opts?.skin, fps, times.length - 1, recorded, undefined, opts?.channels === true ? true : undefined, times, true, clock, opts?.physicsMode);
    return frames;
  }
  const visit = (i: number, posed: Posed): void => {
    frames.push(frameOf(i, i * step, posed, draw(), opts));
  };
  // Without an environment the call is the one it always was, so a poser that takes none is asked nothing new.
  if (opts?.physicsMode === 'off') poser.animation(name, opts.skin, fps, count, visit, opts.environment === undefined ? undefined : environmentAt(opts.environment, fps), opts.channels, undefined, undefined, undefined, 'off');
  else if (opts?.channels) poser.animation(name, opts.skin, fps, count, visit, opts.environment === undefined ? undefined : environmentAt(opts.environment, fps), true);
  else if (opts?.environment === undefined) poser.animation(name, opts?.skin, fps, count, visit);
  else poser.animation(name, opts.skin, fps, count, visit, environmentAt(opts.environment, fps));
  return frames;
}

/** Sample the separate wrap observation without inserting a step into the take. */
export function sampleLoopWrap(poser: Poser, name: string, duration: number, fps: number, warmup: number, opts?: PoseOptions): Frame {
  const { times, first, clock } = prerollTimes(duration, fps, warmup);
  const end = prerollStart(duration, warmup + 1);
  if (times.length > first + 1 && times[times.length - 1] >= end) {
    times.pop();
    clock.pop();
  }
  // Advance the physics to the corresponding point of the recorded grid.
  // The track itself advances to the period boundary, even off that grid.
  const gridSteps = times.length - 1 - first;
  clock.push((Math.round(duration * fps) - gridSteps) / fps);
  const prior = times[times.length - 1];
  times.push(end);
  let wrap: Frame | undefined;
  const last = times.length - 1;
  // A schedule accompanies only the cold observation. The intermediate poses
  // still use the take's grid; the last step sees the world at the exact wrap.
  const schedule = opts?.environment;
  const onGrid = schedule === undefined ? undefined : environmentAt(schedule, fps);
  const atWrap = schedule?.find((step) => step.t > prior && step.t <= end);
  const environment = onGrid === undefined ? undefined : (i: number) => i === last ? atWrap : onGrid(i);
  poser.animation(name, opts?.skin, fps, last, (i, posed) => {
    if (i === last) wrap = frameOf(i, duration, posed, drawResolver(poser, opts)(), opts);
  }, environment, undefined, times, true, clock, opts?.physicsMode);
  if (wrap === undefined) throw new Error(`LOOP_SEAM_UNAVAILABLE: ${JSON.stringify(name)} did not pose its wrap`);
  return wrap;
}

/**
 * The setup pose as a single frame — what a skeleton with **no animation at all**
 * looks like.
 *
 * ⭐ Not a degenerate case to be tolerated: a static rig is a deliverable. The
 * ladder's first rung ships one (`1-weight-and-mass`'s second export), and its
 * whole content is the setup pose.
 */
export function sampleSetupPose(source: PoseSource, opts?: PoseOptions): Frame[] {
  const poser = poserOf(source);
  const posed = opts?.physicsMode === 'off' ? poser.setup(opts.skin, opts.channels, 'off') : opts?.channels ? poser.setup(opts.skin, true) : poser.setup(opts?.skin);
  return [frameOf(0, 0, posed, drawResolver(poser, opts)(), opts)];
}

/**
 * Every animation of one skeleton at one rate, keyed by the name its frames are
 * filed under. A skeleton with no animation at all contributes its setup pose
 * under `SETUP_POSE_DIR`.
 */
export function sampleAll(source: PoseSource, fps: number, opts?: PoseOptions): Map<string, Frame[]> {
  const poser = poserOf(source);
  const out = new Map<string, Frame[]>();
  if (poser.animations.length === 0) out.set(SETUP_POSE_DIR, sampleSetupPose(poser, opts));
  else for (const animation of poser.animations) out.set(animation.name, sampleAnimation(poser, animation.name, fps, opts));
  return out;
}

/**
 * The choice `candidatePosers` and `loadCandidate` share, refusing nothing:
 * the core poser when `skeleton.model.json` sits beside the skeleton, the
 * skeleton's bytes hash to the digest the document records (`spine.sha256`:
 * it is the file that build wrote, not one edited after it), the atlas is the
 * one beside it too, the core reads both and the document's rosters are the
 * skeleton's — read off the skeleton's own JSON (`skeletonRosters`), so
 * choosing loads nothing through spine-core (issue #1014).
 */
function choosePosers(
  skeletonPath: string,
  atlasPath: string,
  /** The atlas file's text, or `null` when there is no file at `atlasPath` (issue #1020). */
  atlasText: string | null,
  forced: PoserName | undefined,
  spineData: () => SkeletonData,
  make: MakeCorePoser,
): { choice: PoserChoice; document: CoreDocumentFacts | null } {
  const dir = dirname(resolve(skeletonPath));
  const modelPath = join(dir, MODEL_DOCUMENT_FILE);
  let core: { poser: Poser; roster: SkinRoster } | null = null;
  let document: CoreDocumentFacts | null = null;
  let why: string;
  if (forced === 'spine') why = '--poser spine';
  else if (!existsSync(modelPath)) why = `no ${MODEL_DOCUMENT_FILE} beside ${resolve(skeletonPath)} — a Spine export, not a rigc build`;
  else if (dirname(resolve(atlasPath)) !== dir) {
    why =
      `the atlas ${resolve(atlasPath)} is not beside ${modelPath}: the document's region trims are its own build's ` +
      "atlas's, and the core would pose them against another one's pages";
  } else {
    try {
      const modelText = readFileSync(modelPath, 'utf8');
      const bytes = readFileSync(skeletonPath);
      // No atlas is `''`: a rigc-compiled/2 document draws from its own `pages`, and a /1 document is refused by name (`placementOf`). An atlas that is there is held to the document's `pages` (#1016) and refused, naming the first difference, when it is not the one the build wrote.
      const candidate = make(modelText, atlasText ?? '', modelPath, { path: resolve(skeletonPath), bytes });
      const rosters = skeletonRosters(bytes.toString('utf8'));
      const differs = rosterDifference(candidate, rosters);
      if (differs === null) {
        document = coreDocumentFacts(modelText, modelPath, rosters.skins);
        core = { poser: candidate, roster: document.roster };
        // The poser line names where the placement came from when it is not the document's own (issue #1020): a /1 document states none, and the core reads it from the atlas beside it.
        // And, since issue #1026, where the orders, the stage and the scale lines came from when the document does not state them: a /2 or /1 document's are read off the files beside it.
        const unstated = document.stated === null ? unstatedClause(resolve(skeletonPath), atlasText === null ? null : resolve(atlasPath)) : '';
        why =
          document.pageNames === null
            ? `${modelPath} — a ${document.spec} document, which does not state where each region sits on its page: that is read from ${resolve(atlasPath)}; nor ${unstated}`
            : document.stated === null
              ? `${modelPath} — a ${document.spec} document, which does not state ${unstated}`
              : modelPath;
      } else why = `${modelPath} does not describe ${resolve(skeletonPath)}: ${differs}`;
    } catch (err) {
      if (!(err instanceof CoreInputError)) throw err;
      // The reader names the document itself (`readModel`'s `where`), so a message that already starts with its path is not given it twice.
      why = `the core refused ${err.message.startsWith(`${modelPath}: `) ? err.message : `${modelPath}: ${err.message}`}`;
    }
  }
  return { choice: posersOver(forced, core, why, spineData), document: core === null ? null : document };
}

/**
 * What a `rigc-compiled/2` or `/1` document does not state and a render or a
 * check reads off the files beside it instead (issue #1026), as the poser line
 * says it: the order the skeleton lists its skins and animations in and its
 * stage, off `skeleton`, and its pages' `scale:` lines, off `atlas` — or not
 * at all where no atlas is beside it (issue #1020).
 */
function unstatedClause(skeleton: string, atlas: string | null): string {
  return (
    `the order its skins and animations are listed in or its stage, read from ${skeleton}, ` +
    `or its pages' scale: lines, ${atlas === null ? 'not read — no atlas is beside it' : `read from ${atlas}`}`
  );
}

/**
 * The geometry file for one frame set — `frames` exactly as a sampler returned
 * them with `{ bones: true, geometry: true }`, which is what makes its grid the
 * frame set's own.
 *
 * Refused by `GeometryError`, naming the frame, the slot, the attachment and the
 * vertex (or the bone), when any number in it is not finite.
 */
export function geometryFileOf(
  source: PoseSource,
  animation: string | null,
  fps: number,
  frames: Frame[],
  viewport: Viewport,
  skin: string | undefined,
  environment?: EnvironmentStep[],
  preroll?: number,
  physicsMode?: 'off',
): GeometryFile {
  const geometryFrame = (frame: Frame, where: string): Omit<GeometryFrame, 'index' | 'time'> => {
    if (frame.bones === undefined || frame.attachments === undefined) {
      throw new Error(`${where} was sampled without { bones: true, geometry: true }; the geometry export needs both`);
    }
    // Reject malformed coordinate runs before rest() tries to resolve their attachments.
    checkVertexPairs(where, frame.attachments);
    return {
      bones: frame.bones.map(({ name, a, b, c, d, worldX, worldY }) => ({ name, a, b, c, d, worldX, worldY })),
      attachments: frame.attachments,
    };
  };
  const posed = Array.from(frames, (frame, i) => {
    if (!frame) throw new GeometryError(`geometry frames[${i}] is ${frame}, expected a sampled frame`);
    return { index: frame.index, time: frame.time, ...geometryFrame(frame, `frame ${frame.index}`) };
  });
  const poser = poserOf(source);
  const setupFrame = sampleSetupPose(poser, { ...(skin === undefined ? {} : { skin }), bones: true, geometry: true, ...(physicsMode === undefined ? {} : { physicsMode }) })[0];
  const setup = geometryFrame(setupFrame, 'the setup pose');
  const file: GeometryFile = {
    spec: GEOMETRY_SPEC,
    coordinates: GEOMETRY_COORDINATES,
    animation,
    ...(skin === undefined ? {} : { skin }),
    ...(environment === undefined ? {} : { environment }),
    ...(preroll === undefined ? {} : { preroll }),
    ...(physicsMode === undefined ? {} : { physicsMode }),
    fps,
    viewport: sidecarViewport(viewport),
    bones: poser.bones.map(({ name, parent }) => ({ name, parent })),
    slots: poser.slots.map(({ name, bone }) => ({ name, bone })),
    rest: poser.rest(skin, [setup.attachments, ...posed.map((frame) => frame.attachments)]),
    setup,
    frames: posed,
  };
  refuseNonFinite(file);
  return file;
}

/**
 * Where a skeleton's pose is not finite, as the sentence the geometry export
 * refuses on — or `null` when every bone and vertex of it is finite.
 *
 * Each set is sampled at its own rate, with its bones and whole attachments —
 * `animation: null` is the setup pose alone — so the frame it names is a frame of
 * the caller's own grid. It samples again rather than taking the caller's
 * frames, because a caller that only draws sampled no bones; it is run only
 * once the caller has found a number that is not finite, so a finite pose never
 * pays for it.
 */
export function nonFinitePoseOf(
  source: PoseSource,
  skin: string | undefined,
  sets: ReadonlyArray<{ animation: string | null; fps: number }>,
): string | null {
  const poser = poserOf(source);
  const opts: PoseOptions = { ...(skin === undefined ? {} : { skin }), bones: true, geometry: true };
  // Every attachment list the frames showed, for the rest table's roster.
  const shown: AttachmentPose[][] = [];
  const named = (frame: Frame, where: string): NamedPose => {
    if (frame.bones === undefined || frame.attachments === undefined) {
      throw new Error(`${where} was sampled without { bones: true, geometry: true }`);
    }
    shown.push(frame.attachments);
    return { where, attachments: frame.attachments, bones: frame.bones };
  };
  const setup = named(sampleSetupPose(poser, opts)[0], 'the setup pose');
  const frames = sets.flatMap(({ animation, fps }) =>
    animation === null
      ? []
      : sampleAnimation(poser, animation, fps, opts).map((frame) =>
          named(frame, frameWhere(animation, frame.index, frame.time, fps)),
        ),
  );
  // Not read unless the setup pose and every frame are finite: `restOf` poses
  // what they show, and would be posing the same overflow a third time.
  const found = nonFiniteSentence(setup, frames, []);
  if (found !== null) return found;
  return nonFiniteSentence({ attachments: [], bones: [] }, [], poser.rest(skin, shown));
}

/**
 * The viewport a skeleton is framed to: its union box at `FRAMING_FPS`, padded,
 * scaled so the long side is `maxSide` pixels.
 *
 * Measuring the box densely and once makes the framing a property of the SHOT,
 * so every rate of one skeleton lands on the same pixels.
 *
 * `null` means the skeleton posed no vertex at all — nothing to draw. A pose
 * holding a vertex at Infinity or NaN is refused by a `GeometryError` naming the
 * bone or vertex and its value (issue #873), never answered `null`. A pose whose
 * every vertex sits at one point is refused by an `UnframeablePoseError`
 * (`unframeableSentence`, issue #997), never framed at a scale of Infinity.
 *
 * The box is over the slots that POSE (issue #1000): a drawn slot whose bone
 * the skin leaves unposed (`slotsOnUnposedBones`) draws no pixel — both posers
 * put it through the zero matrix — so its vertices at the origin are not part
 * of the shot, and counting them framed every frame of a rig that carries one
 * to a point nothing is drawn at (256x94 where the posed slot alone gives
 * 256x55). When every drawn slot is such a slot there is no posed box at all,
 * and that is #997's refusal, never an empty or invented one.
 *
 * `roster` is the skin roster behind a `Poser` source (`skinRosterOf`) — what
 * says which bones the skin leaves unposed, and lets the refusal name the skins
 * that pose one. Spine data as the source is its own. A bare `Poser` with no
 * roster cannot tell an unposed bone from a posed one, so every drawn slot
 * counts there; every CLI caller passes the roster, so both posers frame alike.
 *
 * ⭐ One animation's frames at a time (issue #1180). The box is a minimum and
 * a maximum per axis, which no order of reading changes, so each animation's
 * frames are read into a box per slot and released before the next animation
 * is sampled; the box over the slots that pose is the union of theirs. Held
 * all at once — every animation at 60 fps — they were the largest single
 * holder of a render's heap: on the production rig whose core-poser render
 * peaked highest, 961 MiB retained at the framing's high-water under the core
 * poser and 293 MiB under spine-core's. `RC42` reads that no animation's
 * frames are read once the next one is sampled; `sets` is a plant's way in.
 */
export function framingViewport(
  source: PoseSource,
  maxSide: number,
  opts?: PoseOptions,
  rosterGiven?: SkinRoster,
  sets: FramingSets = ONE_SET_AT_A_TIME,
): Viewport | null {
  const poser = poserOf(source);
  // The skin belongs here as much as in the frames: the union box is over the
  // attachments that POSE, and two skins fill a slot with art of different sizes
  // in different places. Framing one skin's shot with another skin's box would
  // put the difference between two skins into every measurement taken in it.
  //
  // ⭐ A slot subset is the opposite case, and is taken off (issue #835): what
  // `--slot`/`--hide` leave out still counts toward the box, so a frame with a
  // part hidden lands on the pixel grid of the frame with it and the two overlay.
  // A subset framed to its own extent would move every pixel it kept.
  //
  // A clip is taken off for the same reason (issue #844): what it removes still
  // counts toward the box, so adding or keying a mask moves no pixel it leaves
  // drawn — see `PoseOptions.unclipped`.
  // Neither the bone snapshots nor the geometry export frame anything, and
  // both would be taken at `FRAMING_FPS` for every animation only to be dropped.
  const { slots: _drawn, hidden: _hidden, bones: _bones, geometry: _geometry, ...whole } = opts ?? {};
  const framed: PoseOptions = { ...whole, unclipped: true };
  const sample = (animation: string | null): Frame[] =>
    animation === null ? sampleSetupPose(poser, framed) : sampleAnimation(poser, animation, FRAMING_FPS, framed);
  const animations: Array<string | null> = poser.animations.length === 0 ? [null] : poser.animations.map((a) => a.name);
  // Per slot, in the order a slot first drew: the box over its vertices and whether it drew one. Min and max select, so the
  // union over any grouping of the same vertices is the same four numbers — NaN and the sign of a zero included.
  const bySlot = new Map<string, { box: FramingBox; drew: boolean }>();
  for (const frames of sets(sample, animations)) {
    for (const frame of frames) {
      for (const piece of frame.pieces) {
        let slot = bySlot.get(piece.slot);
        if (slot === undefined) {
          slot = { box: { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity }, drew: false };
          bySlot.set(piece.slot, slot);
        }
        if (piece.world.length > 0) slot.drew = true;
        extendBox(slot.box, piece.world);
      }
    }
  }
  // ⚠️ Two different reasons a box is not finite, told apart here and nowhere
  // else (issue #873). A skeleton that posed no vertex at all has nothing to
  // draw, and that is `null`. One that posed a vertex at Infinity or NaN has a
  // drawable attachment in a place no box can hold — so it is refused by the
  // bone or vertex and its value, in the geometry export's own sentence. Before
  // this, the first case's `null` covered both, and a single overflowing bone
  // among finite ones reached neither: its box was finite on one side, and
  // `render` wrote a NaN-by-NaN frame set with exit 0.
  if (![...bySlot.values()].some((slot) => slot.drew)) return null;
  // ⭐ The box is over the slots that pose (issue #1000). A drawn slot on a bone
  // the skin leaves unposed is taken off — it draws no pixel — unless nothing
  // else drew, in which case every slot is kept so the pose reaches #997's
  // refusal below exactly as it did before this: the same inputs, the same
  // sentence, never an empty box framed to something.
  const roster = rosterBehind(source, rosterGiven);
  const offBox = slotsOnUnposedBones(poser.slots, framed.skin, roster);
  const posed = [...bySlot].filter(([name]) => !offBox.has(name));
  const posedOnly = posed.some(([, slot]) => slot.drew);
  const box: FramingBox = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const [, slot] of posedOnly ? posed : [...bySlot]) {
    box.minX = Math.min(box.minX, slot.box.minX);
    box.maxX = Math.max(box.maxX, slot.box.maxX);
    box.minY = Math.min(box.minY, slot.box.minY);
    box.maxY = Math.max(box.maxY, slot.box.maxY);
  }
  if (![box.minX, box.minY, box.maxX, box.maxY].every(Number.isFinite)) {
    const found = nonFinitePoseOf(
      poser,
      framed.skin,
      poser.animations.length === 0
        ? [{ animation: null, fps: FRAMING_FPS }]
        : poser.animations.map((a) => ({ animation: a.name, fps: FRAMING_FPS })),
    );
    // Reaching here with nothing found would mean the pieces and the whole
    // attachments disagree about one pose — a defect here, said as one.
    if (found === null) {
      throw new Error(
        `the framing box is not finite (${box.minX}, ${box.minY}, ${box.maxX}, ${box.maxY}) and no bone or ` +
          'vertex of the pose is — the drawn pieces and the attachments were posed differently',
      );
    }
    throw new GeometryError(found);
  }
  // A finite box over one point (issue #997): every drawn slot on a bone the
  // skin leaves unposed, or every vertex collapsed. Framed, it is a scale of
  // Infinity and a frame of NaN by NaN pixels, written as 0x0 with exit 0.
  // Only a box with no extent can be refused, and only then are the frames
  // sampled again to be read whole — by the sentence's one derivation.
  if (box.maxX - box.minX === 0 && box.maxY - box.minY === 0) {
    const whole = animations.map(sample);
    const boxed = posedOnly ? whole.map((frames) => frames.map((frame) => ({ ...frame, pieces: frame.pieces.filter((piece) => !offBox.has(piece.slot)) }))) : whole;
    const unframeable = unframeableSentence(boxed, poser.slots, framed.skin, roster);
    if (unframeable !== null) throw new UnframeablePoseError(unframeable);
  }
  const pad = Math.max(box.maxX - box.minX, box.maxY - box.minY) * PAD;
  return viewportFor(box.minX - pad, box.minY - pad, box.maxX + pad, box.maxY + pad, maxSide);
}
