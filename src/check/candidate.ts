import {
  type FrameSet,
  type PoseOptions,
  type PoserChoice,
  type SubstitutionReader,
  loadCandidate,
  nonFinitePoseOf,
  refuseUnchosen,
  textureSubstitutionFromText,
  throughPoser,
  unframeableSentence,
  UnframeablePoseError,
} from '../render_shared.ts';
import { CheckError } from './error.ts';
import type { CheckOptions } from './options.ts';
import { prepareSet } from './prepare.ts';

/** Why a candidate handed to `check` as text alone is posed through spine-core — there is no directory to find a model document in. */
const UNPLACED_CANDIDATE = 'the candidate was handed to check as text, with no path to find a skeleton.model.json beside';

export type ChooseReader = (choice: PoserChoice) => SubstitutionReader;

export function openCandidate(options: CheckOptions, chooseReader: ChooseReader, notes: string[]) {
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
    ? textureSubstitutionFromText(options.textureFrom.atlasText, options.textureFrom.atlasDir, chooseReader(choice))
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
  return { choice, facts, pages, substitution, poseOptions };
}

export function poseSets(
  options: CheckOptions,
  { choice, facts, poseOptions }: ReturnType<typeof openCandidate>,
  root: string,
  sets: FrameSet[],
) {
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
  return throughPoser(choice, (poser, roster) => {
    const sampled = sets.map((set) => prepareSet(root, set, poser, have, options.as, poseOptions));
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
}
