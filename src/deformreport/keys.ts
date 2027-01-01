import { unreachableWhy } from '../deformsurvey/dials/diagnostics.ts';
import type { DeformExtreme, DeformKeyMeasure } from '../deformsurvey/types.ts';
import type { CompileResult } from '../types.ts';

/**
 * One extreme, as `x0.637306 tri 0`, or an em dash when no triangle on the key
 * could carry the quantity.
 *
 * A dash rather than `x1.000000`: a key over a mesh whose every triangle is a
 * hair has no ratio and no map, and printing the identity there would report a
 * measurement that was never taken — this repository's favourite false green.
 */
function deformExtreme(extreme: DeformExtreme | null): string {
  return extreme === null ? '—'.padEnd(9) : `x${extreme.value.toFixed(6)} tri ${extreme.triangle}`;
}

/**
 * Does this compiled `transform` report belong to this loaded key?
 *
 * The compiler records the emitted time as the float's shortest name
 * (issue #716). The reader stores it as float32, so a key written `0.62`
 * arrives as `0.6200000047683716`. Round the report's time to that same
 * grid. A one-step tolerance also matches an adjacent key and can give an
 * authored table the transform description of its neighbour.
 */
function sameKeyTime(emitted: number, loaded: number): boolean {
  return Number.isFinite(loaded) && Math.fround(emitted) === loaded;
}

export function appendDeformKeys(
  out: string[],
  keys: readonly DeformKeyMeasure[],
  deformTransforms: CompileResult['deformTransforms'],
  exempt: ReadonlySet<string>,
): void {
  for (const key of keys) {
    const model = deformTransforms.find(
      (g) =>
        g.animation === key.animation &&
        g.skin === key.skin &&
        g.slot === key.slot &&
        g.attachment === key.placeholder &&
        sameKeyTime(g.time, key.time),
    );
    // A stated model is quoted rather than reduced to its results: `yaw
    // radius=170 degrees=12` is what a reviewer checks the ratios against, and an
    // authored table says so instead of saying nothing, because "no model here"
    // is itself the thing a reader of a wrong ratio needs to know.
    const states = model === undefined ? 'authored table' : `transform ${model.kind}  ${model.stated}`;
    out.push(
      `  DEFORM  ${key.animation}  ${key.skin}/${key.slot}/${key.placeholder}  key ${key.key}  ` +
        `t=${key.time.toFixed(6)}  ${states}`,
    );
    // 🔒 The frame, on every key, because the derivation is shared with A39 and
    // this block is where a reader finds out which one it was (issue #407). A
    // track frame says so in three words; a slider frame names the dial value
    // its own mapping inverts this time to, which is the number an author sets.
    out.push(
      `          frame      ${key.reach.label}` +
        (key.dial === null
          ? ''
          : `, dial ${key.dial.value.toFixed(6)}` +
            // ⚠️ `reach.drive` names the field when it is NOT the one `property`
            // names, which happens under `local: false` on a rotated parent — a
            // bare figure there would read as a value of the wrong field (#419).
            (key.reach.local || key.dial.driven === key.dial.value
              ? ''
              : ` (bone local ${key.reach.drive === null ? '' : `${key.reach.drive} `}${key.dial.driven.toFixed(6)})`) +
            ` -> t=${key.dial.applied.toFixed(6)}`),
    );
    // A key at a time no dial selects: the figures below are the frame the
    // runtime DOES land on, which is some other time's geometry, so the line
    // that says so comes before them and the gate reads none of them.
    if (key.dial?.unreachable === true) {
      out.push(
        `          unreachable A39 gates nothing here: ${unreachableWhy(key)}. Every figure below is that other ` +
          "frame's, not this key's",
      );
    }
    // ⚠️ An exemption nobody can see is how a gate comes to look kept while
    // checking nothing (issue #401). A key the gate passed over because the mesh
    // draws no pixels there says so on its own line, in the survey's own words,
    // whether or not it folds.
    if (key.draw.blank !== null) {
      out.push(
        `          skipped    A39 reads no winding off this key: ${key.draw.blank} — a triangle that draws no ` +
          'pixels cannot draw them backwards',
      );
    }
    // And when the slot shows something else, the figures below would be a
    // second falsehood rather than a caveat: the runtime applies no deform to a
    // slot that is not showing the mesh (`DeformTimeline.applyToSlot`), so every
    // figure would be the identity and `moved 0` would read as "this key is the
    // setup pose" — which is exactly what the key is NOT.
    if (!key.draw.showsThisMesh) {
      out.push(
        `          ..         the slot shows ${key.draw.shown === null ? 'no attachment' : `"${key.draw.shown}"`} ` +
          'here, so the runtime applied no deform and there is no posed geometry to measure' +
          (key.draw.blank === null
            ? ' — but the mesh IS drawn in another slot this deform reaches (timelineSlots), so nothing here is exempt'
            : ''),
      );
      continue;
    }
    // A key that moves nothing gets one line and no figures. `{ "t": 2.2 }` with
    // no run is the format's own way of writing "back to the setup pose" (§4.11),
    // and its geometry is bit-identical to the cleared pose it would be measured
    // against — so `x1.000000` there is the definition and not a measurement, and
    // four lines of it on every loop's opening and closing key is the noise that
    // stops the block being read. It is still counted in the rollup below,
    // because A39 measures it too.
    if (key.moved === 0) {
      out.push(
        `          moved      0 of ${key.vertices} vertices — this key IS the setup pose, so every ` +
          `figure is the identity (${key.triangles} triangles, all kept)`,
      );
      continue;
    }
    out.push(
      `          moved      ${key.moved} of ${key.vertices} vertices, ` +
        `worst ${key.maxDisplacement.toFixed(4)}px at v${key.maxDisplacementVertex}`,
    );
    out.push(
      `          area       min ${deformExtreme(key.areaRatioMin)}   max ${deformExtreme(key.areaRatioMax)}   ` +
        `(${key.triangles} triangles, ${key.degenerate} with no area at the cleared pose, band ${key.band.toFixed(6)}px²)`,
    );
    out.push(
      `          stretch    max ${deformExtreme(key.stretchMax)}   min ${deformExtreme(key.stretchMin)}`,
    );
    // The marker has to know about the exemption, or it says the false half of
    // the truth on the one build where it matters: a declared fold IS a fold and
    // A39 does not refuse it — it SKIPs the slot entirely.
    const exempted = exempt.has(key.slot);
    const fold = key.reversed.length
      ? key.draw.blank !== null
        ? '  <- a fold, and nothing gates it: this key draws no pixels (see above)'
        : exempted
          ? '  <- a fold, and A39 does not gate it — see below'
          : '  <- a fold: A39 refuses this key by name'
      : '';
    out.push(
      `          winding    ${key.triangles - key.reversed.length} of ${key.triangles} kept, ` +
        `${key.collapsed} collapsed${fold}`,
    );
    if (exempted) {
      out.push(
        `          ..         A39 is exempt on "${key.slot}" (invariants.deformMayFold), so nothing here is gated`,
      );
    }
  }
}
