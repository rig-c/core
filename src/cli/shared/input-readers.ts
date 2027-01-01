import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { MAX_CANDIDATES, MIN_CANDIDATES } from '../../ballot.ts';
import { checkAgainstFrames, type CheckOptions, type CheckPlates, type CheckReport } from '../../check.ts';
import { POSER_NAMES, type PoserName } from '../../render_shared.ts';
import { readViewportBox, ViewportError } from '../../viewportpin.ts';
import { UsageError } from '../args.ts';
import { DEFAULT_SKILLS_DIR } from '../flag_help.ts';
import { ATLAS_ABSENT, readSkeletonText, resolveDrawable } from './build-files.ts';

/**
 * check — how close does the candidate LOOK to the reference frames?
 *
 * ⭐ The gate cannot see a wrong animation. It parses, it steps, it refuses the
 * degenerate — and a rig whose easings are all reversed passes it green, which is
 * not a hypothetical: ladder rung 1's first honest run shipped exactly that build
 * and the validator was structurally incapable of noticing. `diff` cannot see it
 * either, because it compares structure and a reversed curve is the same curve
 * count. The only thing that can is a picture, so this renders the candidate into
 * the reference's own frame and compares pixels.
 *
 * 🔒 It never reads the reference skeleton — see `src/check.ts`. That is what
 * keeps it usable **inside** an authoring loop rather than at the finish line the
 * way `bench` is: an author may run it as often as they like without their run
 * stopping being an authoring run.
 *
 * There is no pass mark, for the same reason `diff` has none.
 */
function readCheckFlags(
  flags: Record<string, string>,
): Pick<CheckOptions, 'fps' | 'viewport' | 'as' | 'framing' | 'textureFrom' | 'skin'> {
  const out: Pick<CheckOptions, 'fps' | 'viewport' | 'as' | 'framing' | 'textureFrom' | 'skin'> = {};
  if (flags.framing !== undefined) {
    if (flags.framing !== 'per-shot' && flags.framing !== 'shared') {
      throw new UsageError('--framing takes per-shot (the default) or shared');
    }
    out.framing = flags.framing;
  }
  if (flags.fps !== undefined) {
    const fps = Number(flags.fps);
    if (!Number.isFinite(fps) || fps <= 0) throw new UsageError('--fps must be a positive number');
    out.fps = fps;
  }
  if (flags.viewport !== undefined) {
    try {
      out.viewport = readViewportBox(flags.viewport);
    } catch (err) {
      if (err instanceof ViewportError) throw new UsageError(err.message);
      throw err;
    }
  }
  if (flags.as !== undefined) out.as = flags.as;
  // The name is not checked against the candidate here: `check` owns that
  // refusal, because it is the side that has the skeleton open and can list the
  // skins it declares. `render` checks its own for the same reason.
  if (flags.skin !== undefined) out.skin = flags.skin;
  if (flags['texture-from'] !== undefined) {
    const path = resolve(flags['texture-from']);
    if (!existsSync(path)) {
      throw new UsageError(
        `--texture-from ${path} is not a file. It takes the ATLAS the reference frames were rendered through — the ` +
          "example's own .atlas — so check can measure how much of the MAE is texture resampling.",
      );
    }
    out.textureFrom = { atlasText: readFileSync(path, 'utf8'), atlasDir: dirname(path), label: flags['texture-from'] };
  }
  return out;
}

export function runCheck(
  candidate: string,
  atlasFlag: string | undefined,
  framesDir: string,
  flags: Record<string, string>,
  plates?: CheckPlates,
): CheckReport {
  const { skeletonPath, atlasPath, atlasText } = resolveDrawable(candidate, atlasFlag);
  // The poser is `render`'s choice, over the same two files (issue #968): the
  // paths are what `candidatePosers` looks beside for `skeleton.model.json`.
  const poser = readPoserFlag(flags);
  return checkAgainstFrames({
    skeletonText: readSkeletonText(skeletonPath),
    atlasText,
    atlasDir: dirname(atlasPath),
    framesDir,
    labels: { skeleton: skeletonPath, atlas: atlasText === null ? `${atlasPath} — not there (${ATLAS_ABSENT})` : atlasPath },
    candidatePaths: { skeleton: skeletonPath, atlas: atlasPath },
    ...(poser === undefined ? {} : { poser }),
    ...readCheckFlags(flags),
    ...(plates === undefined ? {} : { plates }),
  });
}

/** `--animation`, checked against what the skeleton actually carries. */
export function readAnimationFlag(flags: Record<string, string>, available: string[]): string | undefined {
  const name = flags.animation;
  if (name === undefined) return undefined;
  if (!available.includes(name)) {
    throw new UsageError(
      `no animation ${JSON.stringify(name)} in this skeleton; it has [${available.join(', ') || 'none'}]`,
    );
  }
  return name;
}

/**
 * `--poser` as spelled, checked against the posers there are — shared by
 * `render` and `check`. On `render` it is read where its refusal has always
 * stood, after the candidate's own flags; the candidate is loaded before that
 * with the spelling as given (`posersAsked`), so a rigc build the core poses
 * is chosen without loading spine-core (issue #1014).
 */
export function readPoserFlag(flags: Record<string, string>): PoserName | undefined {
  const raw = flags.poser;
  const forced = POSER_NAMES.find((name) => name === raw);
  if (raw !== undefined && forced === undefined) {
    throw new UsageError(`--poser ${JSON.stringify(raw)}: known posers are ${POSER_NAMES.join(', ')}`);
  }
  return forced;
}

// ---------------------------------------------------------------------------
// reading a given condition — pose
// ---------------------------------------------------------------------------
//
// ⭐ Every other command here takes a spec and looks at what came out. This one
// runs the other way: it takes a PICTURE the user already has — a key pose — and
// reads spec coordinates out of it, so an agent can state those poses in a rig and
// a motion by construction and spend its loops on the part nobody can measure, the
// movement between them.
//
// 🚫 It grades nothing, and the distinction is load-bearing rather than modest.
// `check` and `bench` compare a build against a reference and their numbers mean
// "how close"; a pose frame is not a reference, it is an INPUT, and once the spec
// states it there is nothing left to be close to. So the residual here is a trust
// signal — how much of the frame this placement actually explains — and the only
// threshold in `src/pose.ts` is the one that decides whether to print an answer at
// all, which the caller can move.
//
//   rigc pose --images parts/ --frame poseA.png [--out pose.json]

export const DEFAULT_POSE_OUT = 'pose.json';

// ---------------------------------------------------------------------------
// reading the half a picture hides — chainfit
// ---------------------------------------------------------------------------
//
// ⭐ `pose` above reads a picture with nothing but the loose parts, and refuses
// the parts another part is drawn over — a residual measured through an occluder
// rises AT the correct placement, so the honest answer is a refusal. This reads
// those, and the whole difference is that it is also given the CANDIDATE: with a
// draw order the covered pixels can be excluded from a part's objective instead
// of charged to it, and with a hierarchy a child of a placed bone has one degree
// of freedom — the hinge about its own pivot — where `pose` has four.
//
// 🚫 Same phase and the same framing as `pose`: it reads a given condition into
// spec coordinates and grades nothing. Every residual is a trust signal, every
// threshold is reported, and `visibleShare` is how much of the part the number
// was even computed on.
//
//   rigc chainfit --candidate <dir> --images <dir> --frame poseA.png [--anchor pose.json]

export const DEFAULT_CHAINFIT_OUT = 'chainfit.json';

export function requireSkillsInstall(positional: string[]): void {
  const [sub, ...extra] = positional;
  if (sub === undefined) {
    throw new UsageError(
      'skills takes a subcommand: install — `rigc skills install` links every skill this ' +
        `package and any installed @rig-c/* or alias package ship into ${DEFAULT_SKILLS_DIR}`,
    );
  }
  if (sub !== 'install') throw new UsageError(`unknown skills subcommand: ${sub} (rigc skills offers install)`);
  if (extra.length > 0) {
    throw new UsageError(
      `skills install takes no positional argument, and ${JSON.stringify(extra[0])} was given — the directory is --dir <path>`,
    );
  }
}

export function readChainFitInputs(flags: Record<string, string>): { candidate: string; images: string; frame: string } {
  const { candidate, images, frame } = flags;
  if (candidate === undefined) {
    throw new UsageError('chainfit needs --candidate <dir | skeleton.json> — the compiled rig to read the frame through');
  }
  if (images === undefined) {
    throw new UsageError("chainfit needs --images <dir> — where the candidate's attachment image names resolve to PNGs");
  }
  if (frame === undefined) throw new UsageError('chainfit needs --frame <path> — one pose frame to read the placements out of');
  return { candidate, images, frame };
}

export function requireBallotCandidates(count: number): void {
  if (count === 0) {
    throw new UsageError(
      'vote takes either 2–4 --candidate <dir | skeleton.json> to write a ballot, or --record <result.json> to ' +
        'record one that came back',
    );
  }
  if (count < MIN_CANDIDATES) {
    throw new UsageError(
      `a ballot needs ${MIN_CANDIDATES}–${MAX_CANDIDATES} --candidate <dir | skeleton.json>, and ${count} ` +
        'was given — one candidate on its own is `rigc preview`',
    );
  }
  if (count > MAX_CANDIDATES) {
    throw new UsageError(
      `${count} candidates were given and a ballot holds at most ${MAX_CANDIDATES} — they go side by side ` +
        'on one screen, and a comparison that needs scrolling is not a comparison',
    );
  }
}
