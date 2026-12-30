/**
 * rigc check — measure a candidate against reference **frames**, never against
 * the reference file.
 *
 * ## The hole this closes
 *
 * The gate is a *validity* gate. It parses the skeleton, steps every animation,
 * and refuses anything degenerate — and it has no opinion whatever about whether
 * the animation is the one in the frames. Three honest ladder runs produced zero
 * validator FAILs between them, and one of those runs shipped a build in which
 * **every easing in the file was reversed** and came back green. Both authors
 * closed the loop the same way, with a script they wrote themselves: pose the
 * candidate with `spine-core`, and compare it against what they had measured off
 * the pictures. This is that script, promoted, so the loop is
 *
 *   build → validate → check against frames → fix
 *
 * and the last step is a command rather than something each author reinvents.
 *
 * ## 🔒 The invariant: this never reads the answer
 *
 * `check` opens exactly two things — **the candidate** (its skeleton, its atlas
 * and the atlas pages) and **PNG frames** under `--frames`, plus the
 * `frames.json` sidecar beside them. It has no code path that names
 * `examples/`, an `export/` directory, a rung or a reference skeleton, and every
 * read on the reference side goes through `readFrameFile`, which refuses a path
 * that escapes `--frames` or that is neither a `.png` nor the sidecar.
 *
 * That is not fastidiousness. `docs/LADDER.md`'s honesty rule is the only thing
 * that makes a rung's number mean anything, and a fidelity tool that quietly
 * loaded the reference JSON would convert every future run from authoring into
 * transcription without anybody noticing — the exact failure that is hardest to
 * detect after the fact.
 *
 * ## What it measures
 *
 * Per animation, per frame:
 *
 * - **The framing** — where the candidate's drawn pixels sit against the
 *   reference's drawn pixels, as a scale ratio and a residual. It is reported
 *   first because it is upstream of everything else: get it wrong and every
 *   number below carries the error, disguised as motion (issue #34).
 * - **MAE over the union alpha** — the mean absolute RGB difference between the
 *   candidate composited over the frames' background and the reference frame,
 *   averaged over the pixels either side covers. Over the union rather than the
 *   whole frame because most of a frame is background on both sides, and
 *   averaging that in makes every number small and every difference between
 *   numbers smaller.
 * - **Per-frame change** — how much each side moved since **its own** previous
 *   frame, and whether those two agree. The only measure here that looks at a
 *   relation between two frames rather than at one, and the only one that can see
 *   a held pose that is not held or a one-frame event that never fired — see
 *   `FrameChange`.
 * - **Per-slot tracking** — where each of the candidate's own slots landed
 *   against the reference frame. This is the part an author acts on: MAE says
 *   *how wrong*, a slot's drift says *which part, which way, how far*.
 *
 * ⚠️ Both of the last two are bounded by what a picture can attribute, and
 * `src/slots.ts` owns that judgement: a slot the reference merged into a
 * neighbour is template-matched against its own pixels rather than guessed at,
 * and a slot nothing in its search radius matches comes back as **no match**
 * rather than as a number. A drift printed beside the wrong part is worse than a
 * blank, because it is actionable and wrong.
 */
import { resolve, relative, isAbsolute, basename, join, dirname } from 'node:path';
import { CheckError } from './check/error.ts';
import {
  FRAMES_SIDECAR,
  type FramesSidecar,
  FRAMES_SPEC,
  type PoserName,
  type MakeCorePoser,
  loadCandidate,
  textureSubstitutionFromText,
  refuseUnchosen,
  type PoseOptions,
  type FrameSet,
  BACKGROUND,
  PROTOCOL_FPS,
  throughPoser,
  nonFinitePoseOf,
  unframeableSentence,
  UnframeablePoseError,
  type Viewport,
  viewportOfSize,
  renderFrame,
  frameGeometry,
  type Poser,
  type Frame,
  sampleSetupPose,
  sampleAnimation,
  type TextureSubstitution,
  substituteTexture,
  SHEET_FILE,
  SHEET_GAP,
} from './render_shared.ts';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import type {
  FramingScope,
  CheckReport,
  Framing,
  FramingHow,
  FramingReport,
  DeclaredBoxProbe,
  AnimationCheck,
  FramingSource,
  PreparedSet,
  FramePair,
  FrameCheck,
  SheetCheck,
} from './check/types.ts';
import { type CheckPlates, WORST_FRAMES } from './check/plates.ts';
import type { Posable } from './render.ts';
import { type RGBA, type Plate, readPlate } from '../tools/plate.ts';
import {
  BACKGROUND_TOLERANCE,
  type FramingFit,
  fitFraming,
  fitDistance,
  shiftViewport,
  type ContentBox,
  ContrastHistogram,
  contentBoxOfPlate,
  type OffsetGain,
  OffsetScan,
  REFINE_RADIUS,
  isContent,
} from './framing.ts';
import {
  extentsOf,
  refinementOf,
  pairUpBoxes,
  COINCIDENT_PIXELS,
  frameCandidate,
  framingNotes,
  frameByDeclaredBox,
} from './check/framing.ts';
import { chainsOf, type BoneChain } from './chains.ts';
import { type ChainTally, checkOneFrame, chainChecks } from './check/measurement.ts';
import { frameChange } from './check/change.ts';
import { sheetGeometry, labelBox, validGridSize } from './check/sheet.ts';

export {
  componentField,
  componentsOf,
  driftBound,
  matchSlots,
  searchRadius,
  SUBPIXEL_CLAMP,
  type Component,
  type ComponentField,
  type MatchMethod,
  type SlotTrack,
} from './slots.ts';
export { chainsOf, chainBySlot, type BoneChain } from './chains.ts';
export type { BoxPair, ContentBox, FramingFit, OffsetGain } from './framing.ts';
export { CheckError } from './check/error.ts';
export type {
  FrameChange,
  TextureFloor,
  FrameCheck,
  ChainCheck,
  SheetCheck,
  AnimationCheck,
  Framing,
  FramingSource,
  FramingHow,
  DeclaredBoxProbe,
  FramingScope,
  FramingReport,
  FramingRefinement,
  Extent,
  TextureFromReport,
  CheckReport,
} from './check/types.ts';
export { COINCIDENT_PIXELS, EXTENT_SPREAD_REACH } from './check/framing.ts';
export { CHANGE_TOLERANCE, CHANGE_RATIO, CHANGE_EXCESS } from './check/change.ts';
export { sheetGeometry } from './check/sheet.ts';
export { OVERDRAW_RATIO, checkLines } from './check/report.ts';
export { WORST_FRAMES, framesToList, type ComparedPlates, CheckPlates } from './check/plates.ts';

// ---------------------------------------------------------------------------
// the reference side — frames only, and mechanically so
// ---------------------------------------------------------------------------

/**
 * The honesty invariant, as a function: this path is a frame under `--frames`.
 *
 * Every reference-side read in this module goes through it, which is what makes
 * "`check` reads only PNG frames" a property of the code rather than a claim in
 * a comment — a path that climbs out of the frames directory, or that is neither
 * a PNG nor the sidecar, throws with both paths named. It is exported so the
 * selftest can make it fire: an invariant nobody has seen refuse anything is not
 * an invariant.
 */
export function assertFrameReadable(framesRoot: string, path: string): void {
  const abs = resolve(path);
  const inside = relative(resolve(framesRoot), abs);
  if (inside === '' || inside.startsWith('..') || isAbsolute(inside)) {
    throw new CheckError(`${abs} is outside --frames ${resolve(framesRoot)}; check reads frames and nothing else`);
  }
  const name = basename(abs);
  if (!name.endsWith('.png') && name !== FRAMES_SIDECAR) {
    throw new CheckError(
      `${abs} is neither a .png frame nor ${FRAMES_SIDECAR}; check never reads a reference skeleton — see src/check.ts`,
    );
  }
}

function readFrameFile(framesRoot: string, path: string): Buffer {
  assertFrameReadable(framesRoot, path);
  return readFileSync(resolve(path));
}

/** Where a frames directory's sidecar is, and which of its sets `--frames` selected. */
interface Located {
  /** The skeleton root — where `frames.json` sits. */
  root: string;
  sidecar: FramesSidecar | null;
  /** Set directories to compare; empty means "every set in the sidecar". */
  only: string[];
}

/**
 * Resolve `--frames <dir>`: either a skeleton root holding the sidecar, or one
 * animation directory inside one.
 */
export function locateFrames(framesDir: string): Located {
  const dir = resolve(framesDir);
  if (!existsSync(dir)) throw new CheckError(`no frames directory at ${dir}`);
  if (existsSync(join(dir, FRAMES_SIDECAR))) {
    return { root: dir, sidecar: readSidecar(dir), only: [] };
  }
  const parent = dirname(dir);
  if (existsSync(join(parent, FRAMES_SIDECAR))) {
    const sidecar = readSidecar(parent);
    const name = basename(dir);
    if (sidecar && sidecar.sets.some((s) => s.dir === name)) {
      return { root: parent, sidecar, only: [name] };
    }
  }
  return { root: dir, sidecar: null, only: [] };
}

function readSidecar(root: string): FramesSidecar | null {
  const raw = readFrameFile(root, join(root, FRAMES_SIDECAR)).toString('utf8');
  const parsed: unknown = JSON.parse(raw);
  if (typeof parsed !== 'object' || parsed === null) return null;
  // Before the spec, because it is the more specific answer: a `check --out`
  // directory carries this build's own spec, and what is wrong with it is not
  // its version but what it is a picture OF — see `COMPARISON_FIELD`.
  if (Object.prototype.hasOwnProperty.call(parsed, COMPARISON_FIELD)) {
    throw new CheckError(
      `${join(root, FRAMES_SIDECAR)} carries ${JSON.stringify(COMPARISON_FIELD)}: it was written by \`rigc check ` +
        '--out`, and a check\'s pictures are a comparison, not a reference frame set — each one holds a reference ' +
        'pane, but the file is four panes and a table. Point --frames at the frames that comparison was made ' +
        `against, which its ${JSON.stringify(COMPARISON_FIELD)}.frames names.`,
    );
  }
  const sidecar = parsed as FramesSidecar;
  if (sidecar.spec !== FRAMES_SPEC) {
    throw new CheckError(
      `${join(root, FRAMES_SIDECAR)} declares spec ${JSON.stringify(sidecar.spec)}; this build reads ${FRAMES_SPEC}`,
    );
  }
  return sidecar;
}

/** The `f0000.png` frames in a directory, by index, in index order. */
function framesOnDisk(root: string, dir: string): Array<{ index: number; file: string }> {
  const abs = join(root, dir);
  if (!existsSync(abs)) throw new CheckError(`no frame directory at ${abs}`);
  const out: Array<{ index: number; file: string }> = [];
  for (const name of readdirSync(abs)) {
    const m = /^f(\d+)\.png$/.exec(name);
    if (!m) continue;
    out.push({ index: Number(m[1]), file: join(abs, name) });
  }
  out.sort((a, b) => a.index - b.index);
  return out;
}

export interface CheckOptions {
  skeletonText: string;
  /**
   * The candidate's atlas, or `null` when there is no file (issue #1020): a
   * rigc build the core poses from a `rigc-compiled/2` document is drawn
   * without one, and anything else is refused naming the file
   * (`CandidateAtlasError`).
   */
  atlasText: string | null;
  /** Where the atlas's page paths resolve from. */
  atlasDir: string;
  framesDir: string;
  /** Labels for the report; the texts above are what is actually read. */
  labels?: { skeleton: string; atlas: string };
  /** Only used when there is no sidecar to take the rate from. */
  fps?: number;
  /**
   * Pin the candidate's world box `x,y,width,height` instead of deriving it.
   *
   * Two uses, and the second is the one an authoring loop wants. It is the escape
   * hatch when the derivation cannot work — a candidate deliberately missing a
   * part has a different content box by construction, and pinning lets the rest
   * of the shot still be measured. And it is the way to hold the framing FIXED
   * across builds: the framing line is still reported, so a pinned run separates
   * "my keys moved" from "my framing moved" without either hiding the other.
   */
  viewport?: { x: number; y: number; width: number; height: number };
  /** Play this candidate animation against the frames, when the names differ. */
  as?: string;
  /**
   * Pose the candidate under this skin — see `PoseOptions.skin` (issue #571).
   *
   * Absent sets no skin, which resolves every slot through the default skin
   * alone: on a multi-skin rig that draws none of the art the named skins carry,
   * and a `check` of it compares blank against blank and reads 0.0000. A name
   * the candidate does not declare is refused with the ones it does, and the
   * reference frames' own recorded skin is checked against this — see the
   * `referenceSkin` field of `CheckReport` for what an absent record means.
   */
  skin?: string;
  /**
   * Fit one framing per frame set, or one across every set compared.
   *
   * Defaults to `per-shot`. See `FramingScope` for what the choice costs and why
   * this is the default; it has no effect when only one set is compared, and none
   * when `viewport` pins the box (a pin is a claim about the candidate's own
   * coordinates, and those do not change between shots).
   */
  framing?: FramingScope;
  /**
   * Also measure the run through **this atlas's texels**, keeping the candidate's
   * own geometry, and attribute the difference — see `TextureFloor`.
   *
   * ⚠️ Not the same thing as pointing `atlasText` at another atlas, which loads
   * the skeleton against it and moves the geometry too (issue #199). Nothing about
   * the graded figures changes when this is set: the framing is decided, and every
   * existing measure taken, from the candidate's own atlas exactly as before, and
   * this adds a second render per compared frame beside them.
   */
  textureFrom?: { atlasText: string; atlasDir: string; label: string };
  /**
   * Keep the rasters behind the frames the report will list, for `--out` — see
   * `CheckPlates`. Nothing about the report changes when this is set: it is filled
   * in beside the comparison, from the plates the comparison was computed on.
   */
  plates?: CheckPlates;
  /**
   * The files `skeletonText` and `atlasText` were read from — what chooses the
   * candidate's poser, exactly as `render` chooses its own (`candidatePosers`,
   * issue #968): rigc's core when the `skeleton.model.json` beside the skeleton
   * records these skeleton bytes, spine-core otherwise. They must be the files
   * the texts came from; `cli.ts` reads both from them. Absent, the candidate
   * is posed through spine-core and the report says why.
   */
  candidatePaths?: { skeleton: string; atlas: string };
  /** `--poser`: force one implementation — see `candidatePosers`. `core` on an input that cannot carry it throws `PoserChoiceError`. */
  poser?: PoserName;
  /**
   * What builds the core poser — `candidatePosers`' own `make`. The suite's
   * `CH01` passes a planted copy, and nothing else passes any.
   */
  makeCorePoser?: MakeCorePoser;
}

/** Why a candidate handed to `check` as text alone is posed through spine-core — there is no directory to find a model document in. */
const UNPLACED_CANDIDATE = 'the candidate was handed to check as text, with no path to find a skeleton.model.json beside';

// ---------------------------------------------------------------------------

/**
 * Compare a candidate against a set of reference frames.
 *
 * ## 🧭 Why the candidate is framed by its own pixels
 *
 * The obvious move — render the candidate into the world box the sidecar
 * records — is wrong, and wrong in a way that reads as a catastrophic failure
 * rather than as a mistake: on rung 3's honest candidate it reports MAE 146/255,
 * because that candidate put its origin on the pendulum's pivot and the
 * reference put its own somewhere else entirely. **A candidate is authored in
 * its own coordinate system, and under the ladder's honesty rule it could not be
 * authored in any other** — the reference's origin is in the file the author is
 * not allowed to open.
 *
 * So the candidate is framed by its own content. What changed (issue #34) is what
 * "content" means. It used to be the union of the **posed quad corners**, and a
 * region attachment's quad extends past its own artwork wherever the art is
 * transparent, so an outermost corner routinely sat where no pixel was. Combined
 * with a mapping that read only `minX`, `maxY` and the long side, that let one
 * corner of one quad in one frame set the scale for a whole run: rung 5's first
 * correct build reported **MAE 39.00 instead of 4.35** on a box 0.93 % narrow, and
 * rung 4 watched a rotation the pixels cannot see move the reported MAE from 27.6
 * to 84.9 by swinging one corner in and out of the box.
 *
 * Now both sides are measured the same way, **on drawn pixels**:
 *
 * 1. render the candidate at the frames' own rate and grid, and take the content
 *    box of what it actually draws (`src/framing.ts`);
 * 2. take the reference's content box off the PNGs with the same predicate;
 * 3. fit the similarity transform — uniform scale plus translation, least squares
 *    over **both** width and height — that carries one onto the other, and render
 *    through it. No single corner can set the scale, and an invisible margin
 *    cannot move it at all.
 *
 * The pass repeats until the correction is the identity, because the correction
 * changes the pixels it was measured on.
 *
 * ⚠️ What this is still not blind to: a candidate that is missing a part, or has
 * an extra one, genuinely has a different content box, and one uniform scale
 * cannot make two different shapes agree. That is no longer silently spent on the
 * framing — it is reported as the fit's **residual** and its aspect error, which
 * is the number to read before reading a drift. `--viewport` pins the box outright
 * when even that is not enough.
 */
export function checkAgainstFrames(options: CheckOptions): CheckReport {
  const located = locateFrames(options.framesDir);
  // A frame set `render --slot`/`--hide` wrote is a picture of PART of a rig
  // (issue #835), and it is refused before anything is posed. The clause is the
  // skin mismatch's below, one step stronger: there two skins are two pictures
  // of one rig, here the reference is not a picture of a whole rig at all, so a
  // whole candidate compared against it would print a real figure about art the
  // reference leaves out. No flag makes that comparable — a warning would still
  // print the figure — so there is no remedy here but the reference's own.
  const subsetKey = located.sidecar?.slots !== undefined ? 'slots' : located.sidecar?.hidden !== undefined ? 'hidden' : null;
  if (subsetKey !== null) {
    const recorded = located.sidecar?.[subsetKey];
    throw new CheckError(
      `--frames ${options.framesDir} records a slot subset (${subsetKey}: ${
        Array.isArray(recorded) ? recorded.join(', ') : JSON.stringify(recorded)
      }) in ${FRAMES_SIDECAR}; a partial render is not a reference set — render the reference without --slot/--hide`,
    );
  }
  const notes: string[] = [];

  // Which implementation poses the candidate (issue #968), chosen once for the
  // whole run — every set, the setup pose and the non-finite sentence — so no
  // two figures in one report can come from two posers: `candidatePaths` over
  // the candidate's files, as `render` chooses, and spine-core alone when it
  // was handed texts only. Chosen BEFORE anything is read off the candidate
  // (issue #1014), so a rigc build the core poses reads its names, its stage,
  // its bone tree and its pages without loading spine-core.
  const { choice, facts, pages } = loadCandidate(
    { skeletonText: options.skeletonText, atlasText: options.atlasText, atlasDir: options.atlasDir, label: options.labels?.skeleton ?? 'the candidate' },
    options.candidatePaths ?? null,
    options.poser,
    { ...(options.makeCorePoser === undefined ? {} : { make: options.makeCorePoser }), unplaced: UNPLACED_CANDIDATE },
  );
  const posable: Pick<Posable, 'pages'> = { pages };
  // A candidate that declares no stage is framed exactly as one that does,
  // because no framing here reads a stage: the world box is fitted from what the
  // candidate draws. Said on the one candidate where a reader can ask what box
  // stood in for the absent one (issue #714) — `SkeletonJson` copies the header
  // fields across unconditionally (`SkeletonJson.js:70-73`), so an omitted
  // extent is `undefined` there, not 0, and the header says the same.
  if (!facts.declaresStage) {
    notes.push(
      'the candidate declares no stage (no `skeleton.width`/`height`), and nothing stands in for one: its world ' +
        'box is fitted from the pixels it draws, as it is for every candidate, so the absence moves no figure below.',
    );
  }
  // The substitution is loaded before anything is posed, because posing has to
  // record each piece's original-art UVs for it and that is the one thing about
  // this measure that cannot be added afterwards — see `PieceTexture`.
  //
  // Read by rigc's own atlas reader when the core poses the candidate, and by
  // spine-core's when the runtime does (issue #1020, `SubstitutionReader`): a
  // rigc build's `--texture-from` reads nothing through the runtime, and an
  // export's reading is the one it always had.
  const substitution = options.textureFrom
    ? textureSubstitutionFromText(options.textureFrom.atlasText, options.textureFrom.atlasDir, choice.core === null ? 'spine' : 'rigc')
    : null;
  // The skin is refused here rather than deeper in the sampler, for the reason
  // every miss in this project is refused where the names are: the skeleton is
  // open on this line and the alternatives can be listed.
  if (options.skin !== undefined && !facts.skins.includes(options.skin)) {
    throw new CheckError(
      `the candidate declares no skin ${JSON.stringify(options.skin)}; it declares [${
        facts.skins.join(', ') || 'none'
      }]`,
    );
  }
  // `--poser core` on an input that cannot carry it is refused here, before
  // anything is posed.
  refuseUnchosen(choice);
  const poseOptions: PoseOptions | undefined =
    substitution || options.skin !== undefined
      ? { ...(substitution ? { texture: true } : {}), ...(options.skin === undefined ? {} : { skin: options.skin }) }
      : undefined;
  let background: RGBA;
  let sets: FrameSet[];
  let pixelWidth: number;
  let pixelHeight: number;
  let referenceViewport: Framing | null = null;

  if (located.sidecar) {
    const s = located.sidecar;
    background = s.background;
    pixelWidth = s.viewport.pixelWidth;
    pixelHeight = s.viewport.pixelHeight;
    referenceViewport = { ...s.viewport };
    sets = located.only.length > 0 ? s.sets.filter((set) => located.only.includes(set.dir)) : s.sets;
    if (options.fps !== undefined && sets.some((set) => set.fps !== options.fps)) {
      throw new CheckError(
        `--fps ${options.fps} disagrees with ${FRAMES_SIDECAR}, which records ` +
          `${[...new Set(sets.map((set) => set.fps))].join(', ')} fps. The frames' own rate is the one they were ` +
          'rendered at; drop --fps, or point --frames at the set you meant',
      );
    }
  } else {
    // No sidecar: the pixel grid comes from the frames themselves, the rate from
    // --fps, and the background from this build's default — and the report says
    // so rather than letting a default look like a measurement.
    const dir = basename(located.root);
    const parent = dirname(located.root);
    const disk = framesOnDisk(parent, dir);
    if (disk.length === 0) throw new CheckError(`no f####.png frames in ${located.root}`);
    const first = readPlateFrom(located.root, disk[0].file);
    pixelWidth = first.width;
    pixelHeight = first.height;
    background = BACKGROUND;
    const fps = options.fps ?? PROTOCOL_FPS;
    const animation = dir.replace(/@\d+(\.\d+)?fps$/, '');
    sets = [
      {
        dir,
        animation: facts.animations.length === 0 ? null : animation,
        fps,
        sampled: disk[disk.length - 1].index + 1,
        written: disk.length,
        stride: 1,
        duration: disk[disk.length - 1].index / fps,
      },
    ];
    // Two sources write a set like this, and they need opposite advice (issue
    // #842): a rigc render older than the sidecar is fixed by rendering it again,
    // while a foreign player's frames predate nothing and no rigc tool renders
    // their source — what they need is the three things the sidecar would have
    // said, supplied by whoever made them.
    notes.push(
      `no ${FRAMES_SIDECAR} at ${located.root} or beside it. The rate is ` +
        `--fps ${fps}${options.fps === undefined ? ' (the protocol default, not a measurement of these frames)' : ''} ` +
        `and the background is this build's default, ${BACKGROUND.join(', ')}; neither is read from the frames. ` +
        'A set with no sidecar is one of two things. A rigc render older than the sidecar: re-render it with ' +
        '`rigc render` (bench/render_reference.ts for an editor export) and both become facts about the frames. ' +
        `A foreign source — a Live2D, Unity or video player: render it onto an opaque background of ` +
        `${BACKGROUND.join(', ')}, pass --fps at the rate it was rendered, and name the directory after the ` +
        'candidate animation it shows, or pass --as <that animation>.',
    );
    // The set root is the animation directory itself here, so reads resolve
    // against its parent the way a sidecar layout does.
    located.root = parent;
    located.only = [dir];
  }

  if (sets.length === 0) throw new CheckError(`no frame set to compare in ${options.framesDir}`);

  // --- the skin the frames were rendered under, against the one asked for ----
  //
  // ⭐ The asymmetry is the honest part (issue #571). A sidecar that RECORDS a
  // skin is a claim, and a claim that disagrees is refused by name; a sidecar
  // that records none is making no claim at all — it either set no skin or was
  // written before the field existed, and those are the same bytes — so the run
  // proceeds and says out loud that nothing checked it. Inventing a refusal out
  // of an absent field would refuse every frame set in this repository.
  const referenceSkin = located.sidecar?.skin ?? null;
  if (referenceSkin !== null && referenceSkin !== options.skin) {
    throw new CheckError(
      `${FRAMES_SIDECAR} records that these frames were rendered under skin ${JSON.stringify(referenceSkin)}, and ` +
        `this run poses the candidate ${
          options.skin === undefined
            ? 'under no skin at all (the default skin alone)'
            : `under skin ${JSON.stringify(options.skin)}`
        }. Two skins are two different pictures of one rig, so the comparison would be a number about the ` +
        `difference between them. Pass --skin ${JSON.stringify(referenceSkin)}, or render the reference frames ` +
        `${options.skin === undefined ? 'with no --skin' : `with --skin ${JSON.stringify(options.skin)}`}.`,
    );
  }
  // A frame set drawn under `render --environment` (issue #1416) is a picture of the rig in a world `check` does not
  // pose: it poses the candidate under the runtime's own wind and gravity, so the score would be a number about the
  // difference between two worlds. Refused by name, as a subset is, rather than scored.
  const referenceEnvironment = located.sidecar?.environment;
  if (referenceEnvironment !== undefined) {
    throw new CheckError(
      `${FRAMES_SIDECAR} records that these frames were rendered under an environment schedule (\`rigc render ` +
        `--environment\`, ${Array.isArray(referenceEnvironment) ? referenceEnvironment.length : 0} step(s)), and check poses the candidate ` +
        "under none — the runtime's own wind [1, 0] and gravity [0, 1] — so the comparison would be a number about the " +
        'difference between two worlds. Render the reference frames without --environment.',
    );
  }
  if (located.sidecar?.physicsMode === 'off') {
    throw new CheckError('frames.json records physicsMode off, while check poses the candidate with physics on. Render the reference with --physics on.');
  }
  // A frame set drawn after a pre-roll (`render --preroll`, issue #1684) shows the physics warm; check poses the
  // candidate from rest, so the score would be a number about the difference between a warm loop and a cold one.
  const searchedPreroll = located.sidecar?.sets?.find((set) => set.preroll !== undefined && (located.only.length === 0 || located.only.includes(set.dir)));
  if (searchedPreroll !== undefined) {
    throw new CheckError(`${FRAMES_SIDECAR} records that ${JSON.stringify(searchedPreroll.dir)} was rendered after ${searchedPreroll.preroll} warm-up loop(s) selected by --loop-seam-bar. Render the reference from rest.`);
  }
  const referencePreroll = located.sidecar?.preroll;
  if (referencePreroll !== undefined) {
    throw new CheckError(
      `${FRAMES_SIDECAR} records that these frames were rendered after a pre-roll (\`rigc render --preroll ${String(referencePreroll)}\`: ` +
        'that many loops walked on a looping track before the loop recorded, the physics carried), and check poses the candidate ' +
        'from rest — so the comparison would be a number about the difference between a warm loop and a cold one. ' +
        'Render the reference frames without --preroll.',
    );
  }
  if (referenceSkin === null && options.skin !== undefined) {
    notes.push(
      `the candidate is posed under skin ${JSON.stringify(options.skin)} and the reference frames record no skin ` +
        `at all, so nothing here could check that they are the same picture. A frame set rendered by \`rigc ` +
        `render --skin\` since #571 carries the name in ${FRAMES_SIDECAR} and this run would have compared it.`,
    );
  }

  // Pose every set once. Its frames are wanted twice — to frame the candidate and
  // to compare it — and posing twice is both slower and a chance for the framing
  // and the comparison to disagree about what they measured.
  //
  // Posed through the chosen poser, and ALL of it inside one `throughPoser`
  // call: a core refusal partway (`CoreInputError` — a concave clip, a
  // non-finite vertex) re-poses every set on spine-core rather than leaving a
  // report whose sets were posed by two implementations. The animation roster
  // a set is checked against is the skeleton's, in its own order, whichever
  // poser runs — the model document lists the spec's order, and a refusal that
  // listed the names in another order would be a byte of the report that
  // depends on the poser.
  const have = [...facts.animations];
  const posing = throughPoser(choice, (poser, roster) => {
    const sampled = sets.map((set) => prepareSet(located.root, set, poser, have, options.as, poseOptions));
    // 🔒 A pose that is not finite is refused before anything measures it (issue
    // #873), in the words `render` and the geometry export use for it. Measured
    // on a planted bone at x=1e309 before this: an overflowing root read "posed no
    // drawable attachment", one at -1e309 "drew no pixel", and one at +1e309 or a
    // rotation at 1e309 exited 0 with MAE 1.00 — the part missing from every
    // frame, and nothing said why.
    const posedSets = sampled.filter((p) => p.missing === null);
    const overflow = posedSets.some((p) =>
      p.frames.some((frame) => frame.pieces.some((piece) => piece.world.some((value) => !Number.isFinite(value)))),
    );
    if (overflow) {
      const found = nonFinitePoseOf(
        poser,
        options.skin,
        posedSets.map((p) => ({ animation: p.candidateAnimation, fps: p.set.fps })),
      );
      if (found === null) {
        throw new Error('a drawn piece of the candidate is not finite and no bone or vertex of its pose is — the two were posed differently');
      }
      throw new CheckError(`the candidate is posed to a number that is not finite, so no frame of it can be compared: ${found}`);
    }
    // 🔒 A candidate whose every drawn vertex sits at one point is refused in
    // `render`'s own sentence (issue #997), not measured. Measured before this on
    // a rig whose one drawn slot hangs from a bone only a non-default skin poses:
    // "the candidate drew no pixel in any frame that was compared" — true, and
    // silent on the reason, which is a skin the run did not pose.
    const unframeable = unframeableSentence(
      posedSets.map((p) => p.frames),
      poser.slots,
      options.skin,
      roster,
    );
    if (unframeable !== null) throw new UnframeablePoseError(unframeable);
    return sampled;
  });
  const prepared = posing.value;
  const pairs = prepared.flatMap((p) => p.pairs);
  if (pairs.length === 0) {
    notes.push('no reference frame has a candidate frame at the same index — nothing below was measured');
  }

  const maxSide = Math.max(pixelWidth, pixelHeight);
  // One edge level for both sides, read off the reference frames — see
  // `EDGE_FRACTION`. A handful of frames is enough: the level is a property of the
  // palette, not of a pose, and reading every frame twice to learn it is waste.
  const level = pairs.length === 0 ? BACKGROUND_TOLERANCE : edgeLevelOf(located.root, pairs, background);
  // Without a sidecar the background is an assumption, and it is an assumption
  // about a COLOUR: the box and the union alpha are found against it with alpha
  // unread. So a reference that is not opaque is refused rather than scored
  // (issue #842). Measured on gallery/look's `turn` with its background made
  // transparent and the candidate pinned by --viewport to the box the frames were
  // drawn in — where the same set over the assumed grey reads MAE 0.00 exactly —
  // it read 32.90 on every one of the 24 frames, which is the transparent area's
  // share of the frame times its distance from the grey: a figure about the
  // background, not the rig, and no framing moves it. A frame set WITH a sidecar
  // is `render`'s, which composites onto the colour it records, so it is not asked.
  const translucent: TranslucentFrame[] | null = located.sidecar ? null : [];
  const referenceBoxes =
    pairs.length === 0
      ? []
      : referenceContentBoxes(located.root, pairs, background, level, pixelWidth, pixelHeight, translucent);
  if (translucent !== null && translucent.length > 0) {
    const first = translucent[0];
    const shown = translucent.slice(0, TRANSLUCENT_NAMED).map((t) => basename(t.file));
    throw new CheckError(
      `--frames ${options.framesDir} has no ${FRAMES_SIDECAR}, and ${translucent.length} of its ${pairs.length} ` +
        `compared reference frame(s) are not opaque (${shown.join(', ')}${
          translucent.length > shown.length ? `, and ${translucent.length - shown.length} more` : ''
        }): ${basename(first.file)} has alpha ${first.alpha} at (${first.x}, ${first.y}), where every pixel must ` +
        `be 255. Without a sidecar the frames are read against the background colour ${BACKGROUND.join(', ')} ` +
        'with alpha unread, so a pixel that is not opaque counts by its colour bytes alone: a transparent ' +
        'background counts as drawn and puts the figure over the whole frame, a number about the transparent ' +
        'area and not the rig, which --viewport does not change. Render the frames onto an opaque background of ' +
        `${BACKGROUND.join(', ')}.`,
    );
  }

  const scope: FramingScope = options.framing ?? 'per-shot';
  const slices = sliceBySet(prepared, referenceBoxes);
  /** One per prepared set, in `prepared` order. */
  const framings: SetFraming[] = [];
  let topViewport: Viewport | null = null;
  let topHow: FramingHow | null = null;
  let topFit: FramingReport | null = null;
  let topProbe: DeclaredBoxProbe | null = null;
  let sharedFraming: FramingReport | null = null;

  const reportFor = (fit: FramingFit, at: Viewport, over: Omit<FramingReport, 'units' | 'fit'>): FramingReport => ({
    ...over,
    fit,
    units: extentsOf(fit, at.scale, referenceViewport),
  });

  if (options.viewport) {
    // A pin is a claim about the CANDIDATE's own coordinates, and those do not
    // change between shots — so one box covers the run whatever the scope. The
    // per-set fits below are free: every frame is measured in that one box once,
    // and splitting the result per set costs nothing.
    const v = options.viewport;
    const pinned = viewportOfSize(v.x, v.y, v.width, v.height, maxSide / Math.max(v.width, v.height), pixelWidth, pixelHeight);
    notes.push(
      `the candidate's world box was pinned by --viewport ${v.x},${v.y},${v.width},${v.height} rather than derived ` +
        "from its own pixels — that is a claim about the candidate's coordinates, and nothing here checks it. The " +
        'framing line below is still measured, so it says what the pin cost.',
    );
    const pinnedShape = { passes: 1, settled: false, source: 'pinned' as const, cycled: false, applied: false };
    // A pin is one claim for the whole run, so the refined pass is measured over
    // the run as a whole — and never applied, for the same reason the fit is not.
    const refinement = refinementOf(scanOffsets(located.root, prepared, posable.pages, pinned, background), 'pinned');
    const perSet = prepared.map((p, i) =>
      pairUpBoxes([p], posable.pages, pinned, background, level, slices[i]),
    );
    for (const boxes of perSet) {
      const fit = boxes.length === 0 ? null : fitFraming(boxes);
      framings.push({
        viewport: pinned,
        how: 'viewport-flag',
        fit:
          fit === null
            ? null
            : reportFor(fit, pinned, { ...pinnedShape, agrees: fitDistance(fit) <= COINCIDENT_PIXELS, refinement }),
        notes: [],
        // A pin overrides the declared box outright, so there is no probe to
        // report: nothing was measured about whether that box applies here.
        declaredBox: null,
      });
    }
    const all = perSet.flat();
    topViewport = pinned;
    topHow = 'viewport-flag';
    if (all.length > 0) {
      const fit = fitFraming(all);
      topFit = reportFor(fit, pinned, { ...pinnedShape, agrees: fitDistance(fit) <= COINCIDENT_PIXELS, refinement });
    }
  } else if (referenceBoxes.every((b) => b === null)) {
    throw new CheckError(
      `no reference frame could be compared, so there is nothing to frame against${nothingToFrameWhy(
        prepared,
        [...facts.animations],
        options.as,
        located.sidecar !== null,
      )}`,
    );
  } else if (scope === 'shared' || prepared.length === 1) {
    const framed = frameCandidate(
      prepared,
      posable.pages,
      referenceBoxes,
      background,
      level,
      pixelWidth,
      pixelHeight,
      referenceViewport,
    );
    // One box for the run, so one refined pass over every frame in it: a single
    // shared framing that each set nudged its own way would not be a shared one.
    const refinement = refinementOf(
      scanOffsets(located.root, prepared, posable.pages, framed.viewport, background),
      framed.report.source,
    );
    const viewport =
      refinement !== null && refinement.applied
        ? shiftViewport(framed.viewport, refinement.dx, refinement.dy, pixelWidth, pixelHeight)
        : framed.viewport;
    const fit = {
      ...framed.report,
      units: extentsOf(framed.report.fit, framed.viewport.scale, referenceViewport),
      refinement,
    };
    const how = HOW_BY_SOURCE[framed.report.source];
    for (let i = 0; i < prepared.length; i++) {
      framings.push({ viewport, how, fit, notes: [], declaredBox: framed.probe });
    }
    topViewport = viewport;
    topHow = how;
    topFit = fit;
    topProbe = framed.probe;
    notes.push(...framingNotes(framed.report, framed.probe));
    if (prepared.length > 1) {
      notes.push(
        `one framing was fitted across all ${prepared.length} frame set(s) (--framing shared). Its absolute numbers ` +
          'are not comparable with a per-shot run, and one badly-fitted set moves every other set in it.',
      );
    }
  } else {
    // Per shot: the DECLARED BOX is decided per set, and every set that does not
    // qualify for it is measured in the one shared framing.
    //
    // ## Why the split falls exactly there, and not "fit each set on its own"
    //
    // The obvious reading of issue #100 is that each set should get its own fitted
    // framing. It was written that way and measured, and it is worse — on the
    // spineboy rung, per-set fitting reads `hit` **92.36** against the shared
    // fit's 60.59 and `shoot@30fps` **101.94** against 42.98 (a two-frame set,
    // framed 24 % off). The reason is `fitFraming`'s own: it registers **extent**,
    // and extent is not alignment, so on a shot whose silhouette genuinely differs
    // the chain has a local minimum of the correction that is not a minimum of the
    // difference. More frames constrain that; one shot's worth does not.
    //
    // What actually produced the good column in that run is the other half — the
    // box `frames.json` records, which is not an estimate of anything and has no
    // floor. Over the union it was refused, because ONE badly-fitted shot put the
    // pooled correction over `COINCIDENT_PIXELS` and the whole root fell back to a
    // fit. Per set, the four sets that ARE in the frames' coordinates take it and
    // read exactly what pinning by hand reads: `idle` **18.77** against 41.59,
    // `walk` 32.00 against 45.33.
    //
    // So a set is framed by the frames' own box when its OWN pixels land there,
    // and by the shared fit otherwise. Every set is then at least as well framed
    // as a whole-root run framed it, and four of spineboy's sixteen much better.
    const shared = frameCandidate(
      prepared,
      posable.pages,
      referenceBoxes,
      background,
      level,
      pixelWidth,
      pixelHeight,
      referenceViewport,
    );
    const sharedShape: SetFraming = {
      viewport: shared.viewport,
      how: HOW_BY_SOURCE[shared.report.source],
      fit: { ...shared.report, units: extentsOf(shared.report.fit, shared.viewport.scale, referenceViewport) },
      notes: [],
      declaredBox: shared.probe,
    };
    sharedFraming = sharedShape.fit;
    topProbe = shared.probe;
    let own = 0;
    for (let i = 0; i < prepared.length; i++) {
      const p = prepared[i];
      const probed =
        p.pairs.length === 0
          ? { framed: null, probe: null }
          : frameByDeclaredBox(
              [p],
              posable.pages,
              slices[i],
              background,
              level,
              pixelWidth,
              pixelHeight,
              referenceViewport,
            );
      const declared = probed.framed;
      const chosen: SetFraming = declared
        ? {
            viewport: declared.viewport,
            how: HOW_BY_SOURCE[declared.report.source],
            fit: {
              ...declared.report,
              units: extentsOf(declared.report.fit, declared.viewport.scale, referenceViewport),
            },
            notes: framingNotes(declared.report, probed.probe),
            declaredBox: probed.probe,
          }
        : { ...sharedShape, notes: framingNotes(shared.report, probed.probe), declaredBox: probed.probe };
      if (declared) own++;
      // Per set, because the constant this pass removes is per set: issue #146
      // measured spineboy's `death` wanting (−1, +1) and its `jump` (0, −1) in the
      // same run and the same shared box. That is not the per-set *fitting* this
      // scope rejects — the offset is measured against the MAE itself, where one
      // shot's frames constrain the answer completely.
      framings.push(refined(located.root, [p], posable.pages, chosen, background, pixelWidth, pixelHeight));
    }
    notes.push(
      `the framing was decided per frame set: ${own} of ${prepared.length} set(s) were measured in ` +
        `${FRAMES_SIDECAR}'s own box because their own pixels land there, and the rest in the one shared framing on ` +
        'the "shared box" line. A set framed by the frames\' own box cannot be moved by any other set. --framing ' +
        'shared measures every set in the shared framing instead, which is a different measurement and not ' +
        'comparable with this one.',
    );
  }

  // The candidate's own decomposition, derived once and used by every set — see
  // `src/chains.ts`. Reading the CANDIDATE's tree is what keeps this on the right
  // side of the honesty rule: the reference is still nothing but pixels.
  const chains = chainsOf(
    facts.bones.map(({ name, parent }) => ({ name, parent })),
    facts.slots.map(({ name, bone }) => ({ name, bone })),
  );
  const chainOfSlot = new Map<string, number>();
  chains.forEach((chain, index) => {
    for (const slot of chain.slots) chainOfSlot.set(slot, index);
  });

  const animations: AnimationCheck[] = [];
  const unmatched = new Set<string>();
  for (let i = 0; i < prepared.length; i++) {
    const f = framings[i];
    animations.push(
      checkOneSet(
        located.root,
        prepared[i],
        posable,
        f,
        background,
        chains,
        chainOfSlot,
        substitution,
        unmatched,
        options.plates ?? null,
      ),
    );
  }

  // The candidate's `scale:` lines as its facts read them: off its atlas, or —
  // a build posed from a `rigc-compiled/3` document — off the pages the
  // document states (issue #1026), so a build drawn with its atlas gone reports
  // them as it does with the atlas there. `null` when neither was read (issue
  // #1020): a `/2` or `/1` document states where each region sits and not the
  // `scale:` line, so with its atlas gone the report says the line was not read
  // rather than that none was declared.
  const candidateScales = facts.atlasScales === null ? null : [...facts.atlasScales];
  if (substitution === null) {
    // ⭐ Named at the top of every report rather than only when it is measured.
    // Issue #171's finding was not that the floor was mis-measured; it was that
    // nothing in the report said the figures had one — so a reader could take a
    // texture difference for rig error twice over, on two rungs, before anybody
    // noticed the atlas.
    notes.push(
      'part of every MAE below is TEXTURE, not animation, and it is not attributed here. The frames were rendered ' +
        "through the reference's own atlas; this candidate samples its own" +
        `${
          candidateScales === null
            ? ' (its atlas is not beside it, so whether that declares a scale: line is not read — the model document does not state one)'
            : candidateScales.length > 0
              ? ` (declared at scale: ${[...new Set(candidateScales)].join(', ')})`
              : ''
        }` +
        ', and if the two were packed at different scales every edge of every part is filtered from a different ' +
        'source in every frame. That difference is a constant no key can move and is invisible to the content box, ' +
        'the fit residual and the whole-pixel refinement. Pass --texture-from <the atlas the frames were rendered ' +
        "through> to measure it: the candidate's own geometry is kept and only the texels are swapped, so the run " +
        'reports the floor and what sits above it beside the figure of record.',
    );
  } else if (options.textureFrom) {
    notes.push(
      `the texture floor below was measured against ${options.textureFrom.label} — the candidate's own geometry ` +
        'through that atlas\'s texels. It is a DIAGNOSTIC and not a better number: the artifact ships its own ' +
        'atlas, so the MAE is still the figure of record and the floor is the account of where part of it went.',
    );
  }

  return {
    candidate: {
      skeleton: options.labels?.skeleton ?? '(in memory)',
      atlas: options.labels?.atlas ?? '(in memory)',
    },
    poser: { name: posing.poser, note: posing.note },
    framesDir: resolve(options.framesDir),
    framesRoot: located.root,
    skin: options.skin ?? null,
    referenceSkin,
    framingScope: scope,
    framing: topHow,
    viewport: topViewport === null ? null : framingOfViewport(topViewport),
    framingFit: topFit,
    declaredBox: topProbe,
    sharedFraming,
    referenceViewport,
    background,
    chains,
    animations,
    textureFrom:
      substitution === null || !options.textureFrom
        ? null
        : {
            atlas: options.textureFrom.label,
            scales: substitution.scales,
            candidateScales,
            unmatched: [...unmatched].sort(),
          },
    notes,
  };
}

/** The framing one prepared set was measured in. */
interface SetFraming {
  viewport: Viewport;
  how: FramingHow;
  fit: FramingReport | null;
  notes: string[];
  /**
   * What the declared-box probe measured for this set, taken or not — see
   * `DeclaredBoxProbe`. `null` when there was no box to probe (no sidecar) or
   * nothing to probe it with (`--viewport`, or a set with no compared frame).
   */
  declaredBox: DeclaredBoxProbe | null;
}

/** `FramingSource` said in the report's own words. */
const HOW_BY_SOURCE: Record<FramingSource, FramingHow> = {
  derived: 'candidate-pixels',
  declared: 'frames-viewport',
  pinned: 'viewport-flag',
};

/**
 * `referenceBoxes` cut into one array per prepared set, in `prepared` order.
 *
 * The array is built by `prepared.flatMap((p) => p.pairs)`, so this is the inverse
 * of that flatten and nothing else. It exists because a per-shot framing measures
 * one set at a time and `frameCandidate` indexes its boxes the flat way.
 */
function sliceBySet(prepared: PreparedSet[], referenceBoxes: Array<ContentBox | null>): Array<Array<ContentBox | null>> {
  const out: Array<Array<ContentBox | null>> = [];
  let at = 0;
  for (const p of prepared) {
    out.push(referenceBoxes.slice(at, at + p.pairs.length));
    at += p.pairs.length;
  }
  return out;
}

/** A rendering viewport as the report states it. */
function framingOfViewport(v: Viewport): Framing {
  return {
    x: v.minX,
    y: v.minY,
    width: v.maxX - v.minX,
    height: v.maxY - v.minY,
    scale: v.scale,
    pixelWidth: v.width,
    pixelHeight: v.height,
  };
}

function readPlateFrom(root: string, file: string): Plate {
  readFrameFile(root, file); // the guard; readPlate does the decoding
  return readPlate(file);
}

/** How many reference frames the edge level is estimated from. */
const LEVEL_SAMPLES = 8;

/** The edge threshold both sides are measured with — see `EDGE_FRACTION`. */
function edgeLevelOf(root: string, pairs: FramePair[], background: RGBA): number {
  const histogram = new ContrastHistogram();
  const step = Math.max(1, Math.ceil(pairs.length / LEVEL_SAMPLES));
  for (let i = 0; i < pairs.length; i += step) histogram.add(readPlateFrom(root, pairs[i].file), background);
  return histogram.level();
}

/** How many translucent reference frames the refusal names before it counts the rest. */
const TRANSLUCENT_NAMED = 3;

/** The first pixel of a reference frame that is not fully opaque — see `referenceContentBoxes`. */
interface TranslucentFrame {
  file: string;
  x: number;
  y: number;
  alpha: number;
}

/** The first pixel whose alpha is not 255, in row order, or null when the frame is opaque. */
function firstTranslucentPixel(plate: Plate): { x: number; y: number; alpha: number } | null {
  for (let i = 3; i < plate.data.length; i += 4) {
    if (plate.data[i] !== 255) {
      const at = (i - 3) / 4;
      return { x: at % plate.width, y: Math.floor(at / plate.width), alpha: plate.data[i] };
    }
  }
  return null;
}

/**
 * Each reference frame's own content box, and a check that they are one grid.
 *
 * `translucent`, when given, collects every frame that is not fully opaque. The
 * content box and the union alpha are found against the background COLOUR and
 * alpha is never read (`backgroundDistance`), so a transparent pixel is drawn to
 * both of them whatever its colour bytes say. It is collected here rather than in
 * a pass of its own because this is where every compared frame is already
 * decoded, and a frame that is not compared cannot move a figure.
 */
function referenceContentBoxes(
  root: string,
  pairs: FramePair[],
  background: RGBA,
  level: number,
  pixelWidth: number,
  pixelHeight: number,
  translucent: TranslucentFrame[] | null,
): Array<ContentBox | null> {
  return pairs.map((pair) => {
    const plate = readPlateFrom(root, pair.file);
    if (plate.width !== pixelWidth || plate.height !== pixelHeight) {
      throw new CheckError(
        `${pair.file} is ${plate.width}x${plate.height} but the viewport says ${pixelWidth}x${pixelHeight}; ` +
          'the frames and the sidecar disagree about their own size',
      );
    }
    if (translucent !== null) {
      const at = firstTranslucentPixel(plate);
      if (at !== null) translucent.push({ file: pair.file, ...at });
    }
    return contentBoxOfPlate(plate, background, level);
  });
}

// ---------------------------------------------------------------------------
// the MAE-refined final pass — see `FramingRefinement`
// ---------------------------------------------------------------------------

/**
 * The reference-denominator MAE of these sets at every whole-pixel offset in a
 * ±`REFINE_RADIUS` window, in the box they were framed in.
 *
 * One render per frame, whatever the window's size: `OffsetScan` owns why that is
 * exact for whole pixels. The reference plates are read again here and again by
 * `checkOneSet`; decoding a PNG twice is cheaper than holding a set's frames in
 * memory, which on the ladder's largest set is a quarter of a gigabyte.
 */
function scanOffsets(
  root: string,
  prepared: PreparedSet[],
  pages: Map<string, Plate>,
  viewport: Viewport,
  background: RGBA,
): OffsetGain | null {
  const scan = new OffsetScan(REFINE_RADIUS);
  for (const p of prepared) {
    for (const pair of p.pairs) {
      scan.add(
        renderFrame(pair.frame, pages, viewport, background),
        frameGeometry(pair.frame, pages, viewport).coverage,
        readPlateFrom(root, pair.file),
        background,
      );
    }
  }
  return scan.best();
}

/** One set's framing with the refined pass run over it, and applied if it may be. */
function refined(
  root: string,
  prepared: PreparedSet[],
  pages: Map<string, Plate>,
  framing: SetFraming,
  background: RGBA,
  pixelWidth: number,
  pixelHeight: number,
): SetFraming {
  if (framing.fit === null) return framing;
  const refinement = refinementOf(
    scanOffsets(root, prepared, pages, framing.viewport, background),
    framing.fit.source,
  );
  const viewport =
    refinement !== null && refinement.applied
      ? shiftViewport(framing.viewport, refinement.dx, refinement.dy, pixelWidth, pixelHeight)
      : framing.viewport;
  return { ...framing, viewport, fit: { ...framing.fit, refinement } };
}

function prepareSet(
  root: string,
  set: FrameSet,
  poser: Poser,
  /** The skeleton's animation names in its own order — see the call. */
  have: readonly string[],
  as: string | undefined,
  poseOptions: PoseOptions | undefined,
): PreparedSet {
  const notes: string[] = [];
  const wanted = as ?? set.animation;
  const disk = framesOnDisk(root, set.dir);

  if (wanted !== null && !have.includes(wanted)) {
    return {
      set,
      candidateAnimation: null,
      candidateFrames: 0,
      referenceFrames: disk.length,
      pairs: [],
      frames: [],
      notes: [],
      missing:
        `the candidate has no animation called ${JSON.stringify(wanted)} — it has [${have.join(', ') || 'none'}]. ` +
        'Nothing was compared for this set; name the candidate animation with --as <name> if it is called ' +
        'something else.',
    };
  }

  let candidateFrames: Frame[];
  let candidateAnimation: string | null;
  if (wanted === null) {
    if (have.length > 0) {
      notes.push(
        `these frames are a setup pose (the skeleton that made them has no animation), but the candidate has ` +
          `[${have.join(', ')}] — the setup pose is what was compared`,
      );
    }
    candidateFrames = sampleSetupPose(poser, poseOptions);
    candidateAnimation = null;
  } else {
    candidateFrames = sampleAnimation(poser, wanted, set.fps, poseOptions);
    candidateAnimation = wanted;
  }

  if (candidateFrames.length !== set.sampled) {
    notes.push(
      `the candidate samples to ${candidateFrames.length} frame(s) at ${set.fps} fps where the reference sampled ` +
        `${set.sampled} — the two animations do not last the same time, and only the frames both have were compared`,
    );
  }

  const byIndex = new Map<number, Frame>();
  for (const frame of candidateFrames) byIndex.set(frame.index, frame);
  const pairs: FramePair[] = [];
  for (const { index, file } of disk) {
    const frame = byIndex.get(index);
    if (frame) pairs.push({ index, file, frame });
  }
  if (pairs.length === 0 && disk.length > 0) {
    notes.push(`none of the ${disk.length} reference frame(s) has a candidate frame at the same index`);
  }
  return {
    set,
    candidateAnimation,
    candidateFrames: candidateFrames.length,
    referenceFrames: disk.length,
    pairs,
    frames: candidateFrames,
    notes,
    missing: null,
  };
}

/**
 * What the "nothing to frame against" refusal adds when the sets can say why.
 *
 * The one reason a whole run has no reference box that a reader can act on is a
 * name that matched no candidate animation, and `prepareSet` already composed
 * that per set — then the refusal fired before any set was reported, so the one
 * sentence that named the fix never reached the reader (issue #842). This says
 * where each name came from, because the fix differs: a directory name is
 * renamed or overridden, an `--as` is corrected. Empty when every set matched,
 * so the refusal's other causes keep the sentence they had.
 */
function nothingToFrameWhy(
  prepared: PreparedSet[],
  have: string[],
  as: string | undefined,
  sidecar: boolean,
): string {
  const unmatched = prepared.filter((p) => p.missing !== null);
  if (unmatched.length === 0) return '';
  const declared = `it declares [${have.join(', ') || 'none'}]`;
  if (as !== undefined) {
    return (
      `: --as ${JSON.stringify(as)} names no animation of the candidate — ${declared}. --as takes one candidate ` +
      'animation name, the one these frames show'
    );
  }
  const tried = unmatched.map((p) => {
    const name = JSON.stringify(p.set.animation);
    if (sidecar) return `${name} (what ${FRAMES_SIDECAR} records for set ${JSON.stringify(p.set.dir)})`;
    return p.set.dir === p.set.animation
      ? `${name} (the directory's own name)`
      : `${name} (the directory ${JSON.stringify(p.set.dir)}, its @fps suffix dropped)`;
  });
  return (
    `: the frames were matched to a candidate animation by name, and the candidate has no animation called ` +
    `${tried.join(', ')} — ${declared}. Pass --as <name> with the one these frames show, or name the ` +
    'directory after it'
  );
}

function checkOneSet(
  root: string,
  prepared: PreparedSet,
  posable: Pick<Posable, 'pages'>,
  framing: SetFraming,
  background: RGBA,
  chains: BoneChain[],
  /** Slot name → its index in `chains`. */
  chainOfSlot: Map<string, number>,
  /** The texture-only substitution to attribute against, when one was asked for. */
  substitution: TextureSubstitution | null,
  /** Region names it could not reach, unioned across every set by the caller. */
  unmatched: Set<string>,
  /** Where to keep the rasters of the frames the report will list — `null` keeps none. */
  plates: CheckPlates | null,
): AnimationCheck {
  const { set } = prepared;
  const viewport = framing.viewport;
  const blank: AnimationCheck = {
    dir: set.dir,
    animation: set.animation,
    candidateAnimation: prepared.candidateAnimation,
    fps: set.fps,
    referenceFrames: prepared.referenceFrames,
    candidateFrames: prepared.candidateFrames,
    compared: 0,
    meanMae: 0,
    meanMaeReference: 0,
    drawnRatio: 1,
    meanMaeFrame: 0,
    textureFloor: null,
    worstMae: 0,
    worstMaeFrame: -1,
    worstDrift: 0,
    worstDriftFrame: -1,
    worstDriftSlot: null,
    framesWithoutDrift: 0,
    changePairs: 0,
    changeDisagreements: 0,
    worstChangeFrame: -1,
    chains: [],
    chainDenominator: 0,
    unattributedError: 0,
    frames: [],
    viewport: framingOfViewport(viewport),
    framing: framing.how,
    framingFit: framing.fit,
    declaredBox: framing.declaredBox,
    sheet: null,
    notes: prepared.missing ? [prepared.missing] : [...framing.notes, ...prepared.notes],
  };
  if (prepared.missing !== null || prepared.pairs.length === 0) return blank;

  const frames: FrameCheck[] = [];
  let maeSum = 0;
  let maeReferenceSum = 0;
  let drawnRatioSum = 0;
  let maeFrameSum = 0;
  let worstMae = 0;
  let worstMaeFrame = -1;
  let worstDrift = 0;
  let worstDriftFrame = -1;
  let worstDriftSlot: string | null = null;
  let framesWithoutDrift = 0;
  let changePairs = 0;
  let changeDisagreements = 0;
  let worstChangeFrame = -1;
  let worstChangeGap = 0;
  // The previous frame's two plates, kept so each side can be compared against
  // ITSELF a frame earlier. Both are already rendered or read for this frame, so
  // holding one frame of each costs one extra plate and no extra work.
  let previous: { index: number; candidate: Plate; reference: Plate } | null = null;
  const tally: ChainTally = {
    error: new Array<number>(chains.length).fill(0),
    pixels: new Array<number>(chains.length).fill(0),
    unattributed: 0,
    total: 0,
  };

  // One page map for the substituted render, holding both sides: a piece whose
  // region the substituting atlas does not have keeps its own page, and a page
  // that happens to share a filename with one of the candidate's cannot shadow it
  // because `substituteTexture` prefixes every name it writes.
  const floorPages = substitution === null ? null : new Map([...posable.pages, ...substitution.pages]);
  const floorSum = { floor: 0, aboveFloor: 0, floorReference: 0, aboveFloorReference: 0 };
  plates?.begin(set.dir, prepared.pairs.length);

  for (const { index, file, frame } of prepared.pairs) {
    const reference = readPlateFrom(root, file);
    const rendered = renderFrame(frame, posable.pages, viewport, background);
    let floorPlate: Plate | null = null;
    if (substitution !== null && floorPages !== null) {
      const swapped = substituteTexture(frame, substitution);
      for (const name of swapped.unmatched) unmatched.add(name);
      floorPlate = renderFrame(swapped.frame, floorPages, viewport, background);
    }
    const { check, coverage } = checkOneFrame(
      index,
      file,
      frame,
      posable.pages,
      viewport,
      background,
      reference,
      rendered,
      chainOfSlot,
      tally,
      floorPlate,
    );
    check.change = previous && previous.index === index - 1 ? frameChange(previous, rendered, reference) : null;
    previous = { index, candidate: rendered, reference };
    // After the change is known, because whether a frame will be listed depends
    // on it — see `CheckPlates.offer`.
    plates?.offer(set.dir, check, { reference, candidate: rendered, coverage });
    frames.push(check);
    maeSum += check.mae;
    maeReferenceSum += check.maeReference;
    if (check.textureFloor !== null) {
      floorSum.floor += check.textureFloor.floor;
      floorSum.aboveFloor += check.textureFloor.aboveFloor;
      floorSum.floorReference += check.textureFloor.floorReference;
      floorSum.aboveFloorReference += check.textureFloor.aboveFloorReference;
    }
    drawnRatioSum += check.referencePixels === 0 ? 1 : check.candidatePixels / check.referencePixels;
    maeFrameSum += check.maeFrame;
    if (check.attributed === 0) framesWithoutDrift++;
    if (check.change) {
      changePairs++;
      if (check.change.verdict !== 'agrees') {
        changeDisagreements++;
        const gap = Math.abs(check.change.candidate - check.change.reference);
        if (gap > worstChangeGap) {
          worstChangeGap = gap;
          worstChangeFrame = index;
        }
      }
    }
    if (check.mae > worstMae) {
      worstMae = check.mae;
      worstMaeFrame = index;
    }
    if (check.worstDrift !== null && check.worstDrift > worstDrift) {
      worstDrift = check.worstDrift;
      worstDriftFrame = index;
      worstDriftSlot = check.worstSlot;
    }
  }

  // The frames the set does not commit as files, against the sheet that holds
  // them — see `SheetCheck`. After the frame loop, because it is measured in the
  // box that loop was measured in.
  const sheet = checkAgainstSheet(root, prepared, posable, viewport, background);

  return {
    ...blank,
    compared: frames.length,
    sheet: sheet.sheet,
    chains: chainChecks(chains, frames, tally),
    chainDenominator: tally.total,
    unattributedError: tally.unattributed,
    meanMae: maeSum / frames.length,
    meanMaeReference: maeReferenceSum / frames.length,
    drawnRatio: drawnRatioSum / frames.length,
    meanMaeFrame: maeFrameSum / frames.length,
    textureFloor:
      substitution === null
        ? null
        : {
            floor: floorSum.floor / frames.length,
            aboveFloor: floorSum.aboveFloor / frames.length,
            floorReference: floorSum.floorReference / frames.length,
            aboveFloorReference: floorSum.aboveFloorReference / frames.length,
          },
    worstMae,
    worstMaeFrame,
    worstDrift,
    worstDriftFrame,
    worstDriftSlot,
    framesWithoutDrift,
    changePairs,
    changeDisagreements,
    worstChangeFrame,
    frames,
    notes: [...framing.notes, ...prepared.notes, ...sheet.notes],
  };
}

/**
 * One frame set against its contact sheet, tile by tile.
 *
 * The candidate is rendered into the SAME world box the set was framed in, at the
 * sheet's own scale — so a set framed by `frames.json`'s own box is compared here
 * with no correction at all, and a set framed by a fit carries that fit (which,
 * for a stills-plus-sheet set, was measured on the stills). The report says which.
 */
function checkAgainstSheet(
  root: string,
  prepared: PreparedSet,
  posable: Pick<Posable, 'pages'>,
  viewport: Viewport,
  background: RGBA,
): { sheet: SheetCheck | null; notes: string[] } {
  const { set } = prepared;
  const file = join(root, set.dir, SHEET_FILE);
  if (!existsSync(file)) return { sheet: null, notes: [] };
  const onDisk = framesOnDisk(root, set.dir).length;
  if (!validGridSize(set.sampled, viewport.width, viewport.height)) {
    return {
      sheet: null,
      notes: [
        `${file} cannot be compared: found sampled=${set.sampled}, frame ${viewport.width}x${viewport.height} px. ` +
          'The tile count and both frame dimensions must be positive safe integers. Re-render the reference set.',
      ],
    };
  }
  // Every sampled frame already has a file of its own: the sheet is the same
  // pictures again, smaller, and measuring them twice would just report the
  // resampling.
  if (onDisk >= set.sampled) return { sheet: null, notes: [] };
  if (prepared.frames.length === 0) return { sheet: null, notes: [] };

  const plate = readPlateFrom(root, file);
  const geometry = sheetGeometry(plate, set.sampled, viewport.width, viewport.height);
  if (geometry === null) {
    return {
      sheet: null,
      notes: [
        `${file} is ${plate.width}x${plate.height} px, which is not a grid of ${set.sampled} tile(s) at the ` +
          `${viewport.width}x${viewport.height} aspect of these frames — so the whole shot was NOT compared, only ` +
          `the ${onDisk} still(s) on disk. Re-render the set with bench/render_reference.ts if the sheet is stale.`,
      ],
    };
  }

  const { columns, tileWidth, tileHeight, tileScale } = geometry;
  const tileViewport = viewportOfSize(
    viewport.minX,
    viewport.minY,
    viewport.maxX - viewport.minX,
    viewport.maxY - viewport.minY,
    viewport.scale * tileScale,
    tileWidth,
    tileHeight,
  );
  const compared = Math.min(set.sampled, prepared.frames.length);
  let maeSum = 0;
  let maeReferenceSum = 0;
  let worstMae = 0;
  let worstTile = -1;
  const per: Array<{ index: number; mae: number }> = [];
  for (let index = 0; index < compared; index++) {
    const frame = prepared.frames[index];
    const rendered = renderFrame(frame, posable.pages, tileViewport, background);
    const ox = SHEET_GAP + (index % columns) * (tileWidth + SHEET_GAP);
    const oy = SHEET_GAP + Math.floor(index / columns) * (tileHeight + SHEET_GAP);
    const label = labelBox(index);
    let union = 0;
    let referencePixels = 0;
    let sum = 0;
    for (let y = 0; y < tileHeight; y++) {
      for (let x = 0; x < tileWidth; x++) {
        if (y < label.height && x < label.width) continue;
        const sx = ox + x;
        const sy = oy + y;
        if (sx >= plate.width || sy >= plate.height) continue;
        const inReference = isContent(plate, sx, sy, background);
        const inCandidate = isContent(rendered, x, y, background);
        if (inReference) referencePixels++;
        if (!inReference && !inCandidate) continue;
        const a = rendered.get(x, y);
        const b = plate.get(sx, sy);
        union++;
        sum += (Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2])) / 3;
      }
    }
    const mae = union === 0 ? 0 : sum / union;
    maeSum += mae;
    maeReferenceSum += referencePixels === 0 ? 0 : sum / referencePixels;
    per.push({ index, mae });
    if (mae > worstMae) {
      worstMae = mae;
      worstTile = index;
    }
  }
  per.sort((a, b) => b.mae - a.mae);
  return {
    sheet: {
      file,
      columns,
      tileWidth,
      tileHeight,
      tileScale,
      tiles: set.sampled,
      compared,
      meanMae: compared === 0 ? 0 : maeSum / compared,
      meanMaeReference: compared === 0 ? 0 : maeReferenceSum / compared,
      worstMae,
      worstTile,
      worst: per.slice(0, WORST_FRAMES),
    },
    notes: [],
  };
}

/**
 * The field of a `frames.json` that says the directory is `check --out`'s
 * pictures and not a frame set — see `src/checkpics.ts`. `check --frames`
 * refuses a sidecar carrying it, by this name.
 */
export const COMPARISON_FIELD = 'comparison';
