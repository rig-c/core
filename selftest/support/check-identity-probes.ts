import { ROOT } from './root.ts';
import { harnessTemp } from './harness-temp.ts';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { compile } from '../../src/compile.ts';
import {
  BACKGROUND,
  FRAMES_SIDECAR,
  FRAMES_SPEC,
  framingViewport,
  posableFromText,
  renderFrame,
  sampleAnimation,
  type FramesSidecar,
} from '../../src/render.ts';


// ---------------------------------------------------------------------------
// the identity fixture: a shipped example measured against frames of itself
// ---------------------------------------------------------------------------
//
// ⭐ **Why a second fixture, when the rung-3 transcription is right there.** The
// identity run of the transcription reports a worst slot drift of 0.43 px — a
// figure already under the floor, so it cannot show a floor being broken. Every
// part of that shot is its own connected blob, so the component matcher answers
// most slots and the template matcher is barely reached. A figure with parts
// drawn over each other is what puts the correlation on the critical path, and
// `gallery/squash` is one that this repository ships, needs no corpus, and is
// the reproduction issue #678 was filed from.

/** The shipped example whose parts overlap — see above. */
const IDENTITY_EXAMPLE = resolve(ROOT, 'gallery/squash');
/** The rate the identity set is rendered and compared at. */
const IDENTITY_FPS = 12;

/** A compiled example, on disk where the CLI can also open it. */
interface ExampleBuild {
  skeletonText: string;
  atlasText: string;
  atlasDir: string;
}

/**
 * Compile a shipped example, optionally against a rewritten motion or rig spec.
 *
 * `example` defaults to `IDENTITY_EXAMPLE` so `C19`–`C24` read exactly as they
 * did; `C25`, `C26` and `C30` walk every example the tree has, and `C27` builds
 * one with its draw order rewritten. A rewritten rig is written to the temp
 * directory, so `imagesDir` points the parts back at the example — the edit is
 * to the spec and never to the art.
 */
function buildIdentityExample(
  motionText: string | null,
  example: string = IDENTITY_EXAMPLE,
  rigText?: string,
): ExampleBuild {
  const outDir = mkdtempSync(join(harnessTemp(), 'rigc-identity-'));
  let motionPath = join(example, 'motion.json');
  if (motionText !== null) {
    motionPath = join(outDir, 'motion.json');
    writeFileSync(motionPath, motionText);
  }
  let rigPath = join(example, 'rig.json');
  if (rigText !== undefined) {
    rigPath = join(outDir, 'rig.json');
    writeFileSync(rigPath, rigText);
  }
  const result = compile({
    rigPath,
    motionPath,
    outDir,
    ...(rigText === undefined ? {} : { imagesDir: join(example, 'parts') }),
  });
  // Written out as well as returned: `C24` opens this directory through the CLI,
  // and a candidate the CLI cannot open is a candidate the exit codes cannot be
  // measured on. The atlas resolves its pages relatively, so these two files are
  // the whole of what a reader of this directory needs.
  writeFileSync(join(outDir, 'skeleton.json'), result.skeletonText);
  writeFileSync(join(outDir, 'skeleton.atlas'), result.atlasText);
  return { skeletonText: result.skeletonText, atlasText: result.atlasText, atlasDir: outDir };
}

/**
 * Render a build's own frames, exactly as `rigc render` writes them.
 *
 * ⛔ The reference side of an identity run has to come from the build being
 * measured, or it is not an identity run. Nothing here is a second renderer:
 * `framingViewport`, `sampleAnimation` and `renderFrame` are the three calls
 * `cmdRender` makes, and the sidecar is the shape `FramesSidecar` declares.
 *
 * `only` renders one named animation instead of all of them. `C25`, `C26` and
 * `C30` walk seven examples and fourteen animations between them, and the
 * question they ask — *what does this instrument say when nothing moved?* — is
 * answered by each example's first set as completely as by all of them.
 */
function renderOwnFrames(build: ExampleBuild, fps: number, only?: string): string {
  const dir = mkdtempSync(join(harnessTemp(), 'rigc-identity-frames-'));
  const posable = posableFromText(build.skeletonText, build.atlasText, build.atlasDir);
  const viewport = framingViewport(posable.data, 256);
  if (viewport === null) throw new Error('the identity fixture posed no drawable attachment');
  const sets: FramesSidecar['sets'] = [];
  for (const animation of posable.data.animations) {
    if (only !== undefined && animation.name !== only) continue;
    const frames = sampleAnimation(posable.data, animation.name, fps);
    const setDir = join(dir, animation.name);
    mkdirSync(setDir, { recursive: true });
    for (let i = 0; i < frames.length; i++) {
      renderFrame(frames[i], posable.pages, viewport, BACKGROUND).writePng(
        join(setDir, `f${String(i).padStart(4, '0')}.png`),
      );
    }
    sets.push({
      dir: animation.name,
      animation: animation.name,
      fps,
      sampled: frames.length,
      written: frames.length,
      stride: 1,
      duration: frames[frames.length - 1].time,
    });
  }
  const sidecar: FramesSidecar = {
    spec: FRAMES_SPEC,
    background: BACKGROUND,
    viewport: {
      x: viewport.minX,
      y: viewport.minY,
      width: viewport.maxX - viewport.minX,
      height: viewport.maxY - viewport.minY,
      scale: viewport.scale,
      pixelWidth: viewport.width,
      pixelHeight: viewport.height,
    },
    sets,
  };
  writeFileSync(join(dir, FRAMES_SIDECAR), `${JSON.stringify(sidecar, null, 2)}\n`);
  return dir;
}

export { IDENTITY_EXAMPLE, IDENTITY_FPS, buildIdentityExample, renderOwnFrames };
