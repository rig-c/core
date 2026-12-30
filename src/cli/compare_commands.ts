import { checkLines, CheckPlates } from '../check.ts';
import { writeCheckPictures } from '../checkpics.ts';
import { type DiffAnimationPair, diffLines, diffSkeletons } from '../diff.ts';
import { FRAMES_SIDECAR } from '../render_shared.ts';
import { resolveBuild, readJsonFile, runCheck, UsageError, writeJson } from './shared.ts';
import { existsSync, statSync } from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';

/**
 * `--as <candidate>=<reference>`, one pair per occurrence.
 *
 * ⚠️ Spelled with a pair where `check --as <name>` takes one name, and the
 * difference is in what the two commands have on the other side. `check`
 * measures against a rendered frame SET, which already carries the reference
 * animation's name in its own directory, so one name closes the gap. `diff` has
 * two skeletons and either may have its own vocabulary, so one name says which
 * shot on which side and leaves the other unanswered. The direction — candidate
 * first — is the one `bonedist`'s correspondence file already writes its
 * `animations` map in.
 *
 * Every refusal here is a UsageError because every one of them is about the
 * flag's own value, and each names what it read: a value with no `=`, an empty
 * side, a name repeated on either side, and a name no animation on that side
 * answers to. ⛔ The last of those is a refusal rather than a dropped pair for
 * the reason a miss is refused by name everywhere else in this tool — a typo
 * that quietly measured less would be a report about a pairing the caller did
 * not ask for.
 */
function readAnimationPairs(values: string[], candidate: unknown, reference: unknown): DiffAnimationPair[] {
  const animationsOf = (root: unknown): string[] => {
    const anims = (root as { animations?: unknown } | null)?.animations;
    return typeof anims === 'object' && anims !== null && !Array.isArray(anims) ? Object.keys(anims) : [];
  };
  const have = { candidate: animationsOf(candidate), reference: animationsOf(reference) };
  const pairs: DiffAnimationPair[] = [];
  for (const value of values) {
    const at = value.indexOf('=');
    if (at < 0) {
      throw new UsageError(
        `--as ${JSON.stringify(value)} is not a pair. It takes <candidate>=<reference> — two animation names joined ` +
          'by `=`, because diff compares two skeletons and either may have its own name for the shot. The candidate ' +
          `has [${have.candidate.join(', ') || 'none'}] and the reference has [${have.reference.join(', ') || 'none'}].`,
      );
    }
    const pair = { candidate: value.slice(0, at), reference: value.slice(at + 1) };
    if (pair.candidate === '' || pair.reference === '') {
      throw new UsageError(
        `--as ${JSON.stringify(value)} leaves the ${pair.candidate === '' ? 'candidate' : 'reference'} side empty; ` +
          'it takes <candidate>=<reference>, a name on each side',
      );
    }
    for (const side of ['candidate', 'reference'] as const) {
      if (!have[side].includes(pair[side])) {
        throw new UsageError(
          `--as ${JSON.stringify(value)} names no ${side} animation: the ${side} has ` +
            `[${have[side].join(', ') || 'none'}] and not ${JSON.stringify(pair[side])}`,
        );
      }
      if (pairs.some((p) => p[side] === pair[side])) {
        throw new UsageError(
          `--as pairs the ${side} animation ${JSON.stringify(pair[side])} twice; each animation may be in one pair, ` +
            'or the block would compare one shot against two',
        );
      }
    }
    pairs.push(pair);
  }
  return pairs;
}

export function cmdDiff(flags: Record<string, string>, lists: Record<string, string[]>, positional: string[]): void {
  const [candidate, reference] = positional;
  if (!candidate || !reference) throw new UsageError('diff takes two paths: <candidate.json> <reference.json>');
  // A file is read as the JSON it is; a directory is a build, and its skeleton is what is compared — through the one
  // statement of a build (issue #1046), which refuses a directory holding none. A directory used to reach the JSON
  // reader and die on an EISDIR and a stack.
  const skeletonAt = (path: string): string => {
    const at = resolve(path);
    if (existsSync(at) && statSync(at).isDirectory()) return resolveBuild(at, undefined).skeletonPath;
    if (!existsSync(at)) throw new UsageError(`nothing at ${at}`);
    return at;
  };
  const candidatePath = skeletonAt(candidate);
  const referencePath = skeletonAt(reference);
  const candidateJson = readJsonFile(candidatePath);
  const referenceJson = readJsonFile(referencePath);
  const animationPairs = readAnimationPairs(lists.as ?? [], candidateJson, referenceJson);
  const report = diffSkeletons(candidateJson, referenceJson, { animationPairs });
  console.log('rigc diff');
  for (const line of diffLines(report, { candidate: candidatePath, reference: referencePath })) console.log(line);
  if (flags.json !== undefined) {
    // ⚠️ `...report` carries its OWN `candidate` and `reference` — the raw
    // per-side counts. Spelling the paths under those two names put them on
    // the losing side of the spread, so the written report named neither file
    // it compared. The paths get their own keys.
    writeJson(flags.json, { candidatePath, referencePath, ...report });
  }
}

/**
 * `check --out <dir>`, refused before anything is compared when it cannot be
 * written — see `src/checkpics.ts` for what goes there.
 *
 * Two refusals and no others. A **file** at the path is not a directory of
 * pictures, and saying so beats the `ENOTDIR` a write would throw after the
 * whole comparison had run. And a directory that **is `--frames` or holds it**
 * is refused because `<out>/<set>/` is cleared and `<out>/frames.json` written,
 * as `render` does to its own: there, that is the reference set being deleted by
 * the command that reads it — `check --frames render --out render` would clear
 * `render/heavy` and put a picture sidecar where the frames' own was. A fresh
 * path, and an existing directory anywhere else, are written to.
 */
function readCheckOut(outFlag: string, framesFlag: string): string {
  const out = resolve(outFlag);
  if (existsSync(out) && !statSync(out).isDirectory()) {
    throw new UsageError(`check: --out ${out} is a file; it names a directory`);
  }
  const frames = resolve(framesFlag);
  const within = relative(out, frames);
  if (within === '' || (!within.startsWith('..') && !isAbsolute(within))) {
    throw new UsageError(
      `check: --out ${out} ${within === '' ? 'is' : 'holds'} --frames ${frames}; the pictures would be written ` +
        'over the frames they are pictures of (each set directory under --out is cleared first) — name a directory ' +
        'outside it',
    );
  }
  return out;
}

export function cmdCheck(flags: Record<string, string>): void {
  if (flags.candidate === undefined) throw new UsageError('check needs --candidate <dir | skeleton.json>');
  if (flags.frames === undefined) throw new UsageError('check needs --frames <dir> — a rendered reference frame set');
  const out = flags.out === undefined ? null : readCheckOut(flags.out, flags.frames);
  const allFrames = flags['all-frames'] !== undefined;
  // Only asked for when there is somewhere to put the pictures: without --out
  // nothing is kept, and the run is the run it was before --out existed.
  const plates = out === null ? undefined : new CheckPlates({ allFrames });
  const report = runCheck(flags.candidate, flags.atlas, flags.frames, flags, plates);
  console.log('rigc check');
  for (const line of checkLines(report, { allFrames })) console.log(line);
  if (flags.json !== undefined) writeJson(flags.json, report);
  if (out !== null && plates !== undefined) {
    for (const set of writeCheckPictures(out, report, plates, { allFrames })) {
      const which = set.frames.length === 0 ? 'nothing compared' : set.every ? 'every compared frame' : 'the frames worth reading';
      console.log(`  ..    ${set.dir.padEnd(16)} ${set.frames.length} picture(s), ${which} -> ${set.path}`);
    }
    console.log(`rigc: wrote ${join(out, FRAMES_SIDECAR)}`);
  }
}
