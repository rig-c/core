import { buildRootFor } from '../../support/build-roots.ts';
import { ROOT } from '../../support/root.ts';
import { threadedModel } from '../../support/supplier-journal.ts';
import { compile } from '../../../src/compile.ts';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const CHECK_TRANSCRIPTION = resolve(ROOT, 'bench/transcriptions/3-timing-and-spacing');
const CHECK_FRAMES = resolve(ROOT, 'bench/reference/3-timing-and-spacing');
const CHECK_IMAGES = resolve(ROOT, 'examples/3-timing-and-spacing/images');

/** Compile the rung-3 transcription, optionally against a rewritten motion spec. */
function compileTranscription(
  motionText: string | null,
  imagesDir = CHECK_IMAGES,
): { skeletonText: string; atlasText: string; atlasDir: string; modelText: string | undefined } {
  // Art this run wrote (`padImagesSideways`) builds inside its own directory (issue #1127); the corpus's art is the checkout's,
  // which no build here writes into.
  const outDir = buildRootFor(imagesDir === CHECK_IMAGES ? undefined : imagesDir, 'rigc-check-');
  let motionPath = join(CHECK_TRANSCRIPTION, '3-timing-and-spacing-ess.motion.json');
  if (motionText !== null) {
    motionPath = join(outDir, 'rewritten.motion.json');
    writeFileSync(motionPath, motionText);
  }
  const result = compile({
    rigPath: join(CHECK_TRANSCRIPTION, '3-timing-and-spacing-ess.rig.json'),
    motionPath,
    outDir,
    imagesDir,
  });
  // The build's model document rides along for the supplier check (issue #1025); `checkAgainstFrames` reads no such field.
  return { skeletonText: result.skeletonText, atlasText: result.atlasText, atlasDir: outDir, modelText: threadedModel(result, result.atlasText) };
}

type TranscriptionBuild = ReturnType<typeof compileTranscription>;

/**
 * The world box `frames.json` records for the rung-3 frames.
 *
 * The suite may read it; `check` reading it is the point of C05. It is what
 * `--viewport` would be handed by an author following
 * `docs/AUTHORING.md` §9's second case, and C05 asserts that
 * the tool now reaches the same place without being told.
 */
function sidecarViewport(): { x: number; y: number; width: number; height: number } {
  const sidecar: unknown = JSON.parse(readFileSync(join(CHECK_FRAMES, 'frames.json'), 'utf8'));
  const { x, y, width, height } = (sidecar as { viewport: { x: number; y: number; width: number; height: number } })
    .viewport;
  return { x, y, width, height };
}

/**
 * The same skeleton with ONE chain moved, by moving the bone it hangs from.
 *
 * The fixture's two drawn parts sit on two bones under one root, which
 * `src/chains.ts` cuts into two chains — so moving one bone moves exactly one
 * chain and leaves the other where it was. That is the shape C10 needs: an error
 * with a known owner, in a report that has to name the owner and not its
 * neighbour.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
function offsetOneChain(skeletonText: string, boneName: string, dx: number, dy: number): string {
  const skeleton = JSON.parse(skeletonText);
  let found = false;
  for (const bone of skeleton.bones as any[]) {
    if (bone.name !== boneName) continue;
    bone.x = (bone.x ?? 0) + dx;
    bone.y = (bone.y ?? 0) + dy;
    found = true;
  }
  if (!found) throw new Error(`selftest: no bone "${boneName}" to offset`);
  return `${JSON.stringify(skeleton, null, 2)}\n`;
}
/* eslint-enable @typescript-eslint/no-explicit-any */

export { CHECK_TRANSCRIPTION, CHECK_FRAMES, CHECK_IMAGES, compileTranscription, offsetOneChain, sidecarViewport, type TranscriptionBuild };
