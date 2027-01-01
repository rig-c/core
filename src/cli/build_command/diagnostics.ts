import { pageRectangle } from '../build_pack.ts';
import { meshDepthNote, meshInfluenceNote, meshFit, meshBudget } from '../mesh_report.ts';
import { droppedStateReason, headerBoundsOf, type CompileOptions } from '../../compile.ts';
import { type CompileResult, type DroppedState } from '../../types.ts';

/** Six decimal places: display error <=0.5e-6 per scalar; cells/counts remain integers. */
export function printAlphaClips(result: Pick<CompileResult, 'alphaClips'>): void {
  for (const clip of result.alphaClips ?? []) console.log(
    `  CLIP  ${clip.target} from=${clip.source} alpha=${clip.alpha} tolerance=${clip.tolerance} drawing-px ` +
    `vertices=${clip.vertices}/${clip.maxVertices} traced=${clip.tracedVertices} simplified=${clip.simplifiedVertices} ` +
    `coverage=${clip.coverage.toFixed(6)} (${clip.coveredArt}/${clip.artPixels}) ` +
    `falsePositive=${clip.falsePositive} falseNegative=${clip.falseNegative} ` +
    `maxTraceDeviation=${clip.maxTraceDeviation.toFixed(6)}drawing-px ` +
    `maxBindingDeviation=${clip.maxBindingDeviationWorld.toFixed(6)}world-units overshoot=${clip.overshoot.toFixed(6)}drawing-px`,
  );
}

/** The lines a build opens on: the cut, then its two input files. */
export function printBuildHeader(label: string, opts: CompileOptions): void {
  console.log(`rigc build ${label}`);
  // Named explicitly and on their own lines rather than folded into the header
  // above: with two input files, a header that names only one of them (the rig,
  // historically) reads as though it were the one at fault whenever the error
  // that follows actually comes from the other.
  console.log(`  ..    rig    ${opts.rigPath}`);
  console.log(`  ..    motion ${opts.motionPath}`);
}

/** What a compile measured, as `build` reports it before its gate: the parts, the dropped states, the absent parts, the meshes, the physics. */
export function printCompiled(opts: CompileOptions, result: Pick<CompileResult, 'images' | 'droppedStates' | 'absentParts' | 'meshes' | 'rig' | 'physics' | 'alphaClips'>): void {
  if (opts.atlasInPath !== undefined) console.log(`  ..    atlas-in ${opts.atlasInPath}`);
  console.log(`  ..    ${result.images.length} part page(s):`);
  for (const img of result.images) {
    // An imported part says where on the page it came from, because "resolved
    // against a region" is the claim `--atlas-in` makes and a line that only
    // repeated the page filename would look identical for all of them. A page
    // that declares a `scale:` also says so and shows the texels it was read
    // from: the size on the left is the DRAWING's and the rectangle is the
    // pack's, and issue #267 is the report that printed the second as the first.
    //
    // `pageRectangle` closes the line's last silence (issue #718), and it is
    // placed LAST rather than beside the turn it follows from, which is where
    // the card put it. The two clauses collide nowhere else, and the collision
    // is real: `scale 0.5 (373x106 texels)` is itself a size, so
    // `rotate 90, occupies 106x373 scale 0.5 (…)` reads as though the footprint
    // were the scaled quantity. As a trailing clause of the whole location
    // phrase it is unambiguous with a `scale:` line and identical to the card's
    // wording without one, which is every pack that has no `scale:` to state.
    const where =
      img.atlas === undefined
        ? img.page
        : `${img.page} @ ${img.atlas.x},${img.atlas.y}${img.atlas.degrees ? ` rotate ${img.atlas.degrees}` : ''}` +
          (img.atlasScale === undefined
            ? ''
            : ` scale ${img.atlasScale} (${img.atlas.originalWidth}x${img.atlas.originalHeight} texels)`) +
          pageRectangle(img.atlas);
    console.log(`  ..      ${img.region.padEnd(24)} ${img.width}x${img.height}  <- ${where}`);
  }
  for (const d of result.droppedStates) console.log(dropLine(d));
  // "The optional slots are optional" is a claim about this code path, so this
  // code path says which ones it left out rather than being silently right.
  for (const a of result.absentParts) {
    console.log(`  ABSENT ${a.slot}: ${a.why} — slot not emitted`);
  }
  printAlphaClips(result);
  for (const m of result.meshes) {
    console.log(
      `  MESH  ${m.slot.padEnd(12)} ${m.kind.padEnd(8)} ${m.vertices} vertices / ${m.triangles} triangles  ` +
        `${meshBudget(result.rig)}  bones=[${m.bones.join(', ')}]  attachments=[${m.attachments.join(', ')}]${meshFit(m)}` +
        meshDepthNote(m) +
        meshInfluenceNote(m),
    );
  }
  for (const ph of result.physics) {
    console.log(
      `  PHYS  ${ph.name.padEnd(12)} bone=${ph.bone.padEnd(14)} components=[${ph.components.join(', ')}] ` +
        `mix=${ph.mix}${ph.drivesMesh ? '  <- drives a mesh: its canvas re-rasterises while the spring settles' : ''}`,
    );
  }
}

/**
 * The line `build` prints when the rig declares a stage and the header carries
 * no setup-pose bounding box (issue #907): why — nothing drawn, a region with
 * no atlas rectangle, or a setup pose rigc's core leaves out
 * (`headerBoundsOf`). Silent where the box is written, or where the rig
 * declares no stage, which asked for no box.
 */
export function printHeaderBox(result: CompileResult): void {
  if (result.model.stage === null || typeof result.skeleton.skeleton.width === 'number') return;
  const { why } = headerBoundsOf(result.model, result.atlasText);
  if (why !== null) console.log(`  ..    header  no setup-pose bounding box — ${why}`);
}

/**
 * One `DROP` line, written once because two outcomes print it.
 *
 * A build that succeeds prints it in its report; a build that REFUSES prints it
 * under the refusal (issue #671), and the two have to be the same line or the
 * failing run would be quoting a different fact from the one the green run
 * shows. What it names — a file or a region — is `droppedStateReason`'s, in the
 * compiler, beside the code that decided which of the two was consulted.
 */
export function dropLine(dropped: DroppedState): string {
  return `  DROP  ${dropped.slot}/${dropped.state}: ${droppedStateReason(dropped)} (state not emitted)`;
}
