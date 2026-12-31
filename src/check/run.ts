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

import { resolve } from 'node:path';
import { chainsOf } from '../chains.ts';
import { alignSets } from './alignment.ts';
import { type ChooseReader, openCandidate, poseSets } from './candidate.ts';
import { checkOneSet } from './compare.ts';
import { wholeFrames, readFrames } from './frames.ts';
import { checkOptions } from './inputs.ts';
import type { CheckOptions } from './options.ts';
import { framingOfViewport } from './prepare.ts';
import type { AnimationCheck, CheckReport } from './types.ts';

export function runCheck(options: CheckOptions, chooseReader: ChooseReader): CheckReport {
  const located = wholeFrames(options);
  checkOptions(options, located.sidecar);
  const notes: string[] = [];
  const candidate = openCandidate(options, chooseReader, notes);
  const { facts, substitution } = candidate;
  const frames = readFrames(options, located, facts.animations.length > 0, notes);
  const { root, background, referenceSkin, referenceViewport } = frames;
  const posing = poseSets(options, candidate, root, frames.sets);
  const prepared = posing.value;
  const { scope, framings, topViewport, topHow, topFit, topProbe, sharedFraming } =
    alignSets(options, candidate, frames, prepared, notes);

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
        root,
        prepared[i],
        candidate,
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
    framesRoot: root,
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
