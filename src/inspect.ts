/**
 * `rigc inspect` — a picture of a compiled build made for an agent to read,
 * and the legend that turns a pixel of it back into a number (issue #1357).
 *
 * ⭐ **The picture is a question about geometry, and the legend is its answer
 * key.** `render` draws what the rig looks like; this draws what the rig IS at
 * one moment — where each bone starts and ends, which way its axes point, where
 * the world's units fall, and the line a rig declares some bones to lie along —
 * over the same art on the same pixel grid. Without the legend the picture is
 * for a person: an agent that reads "the elbow is at pixel 412, 180" needs the
 * transform to say where that is in the rig spec, and every drawn bone's pixel
 * origin and tip to say which mark is which. So the legend states the transform
 * exactly, in both directions, and every mark the picture carries.
 *
 * 🔒 **It poses through what `render` poses the candidate with, and says
 * which.** The caller hands over the candidate `loadCandidate` read and runs
 * this through `throughPoser`, the seam `render` runs — so a rigc build is posed
 * by rigc's own core and an export by spine-core, a fallback is named, and the
 * art of a picture with nothing drawn over it is `render`'s frame at the same
 * time and the same `--max`, pixel for pixel (`IN09`).
 *
 * ⭐ **A time is a frame of `render`'s grid.** The poser steps one continuous
 * trajectory at `1/fps` (physics included), so the pose "at t" is the one
 * `render --fps <fps>` wrote as frame `t·fps`, and a time off that grid is
 * refused naming the two grid times either side rather than posed some other
 * way — a second recipe for one moment would be a second opinion about the pose.
 *
 * ⭐ **What a bone moves is read where it is written** (cut 2). Mesh edges and
 * hulls are the topology the poser's own rest table states (`Poser.rest`, the
 * table `render --geometry` writes), drawn through the posed vertices the frame
 * carries; a bone's weights are read off the build's `skeleton.json`, the file
 * both posers derive their skinning from, never re-derived from a pose.
 *
 * ⭐ **Two builds share one transform** (`--compare`). Both are posed at the
 * same times; the world box is the union of what each would be framed to (or
 * the one a viewport pins), so a mark that sits on a different pixel in the two
 * halves sits at a different place in the two rigs.
 *
 * ⭐ **Density is a measurement, never a verdict** (issue #1371). A part's
 * triangles over its posed area, against the figure's — the triangles and area
 * of every slot the pose shows, whatever a slot filter keeps. No bar, no
 * budget: `A13_MESH_BUDGET` is the one gate on counts, and this only says where
 * the triangles are.
 *
 * ⭐ **A fold is read, never judged** (issue #1383). `folds` fills each mesh
 * triangle that is turned over at the pose drawn — its world orientation the
 * opposite of the setup pose's — by `./folds.ts`, the reading `render --folds`
 * prints, so the picture and that line name the same triangles — and the same
 * box and area, which `--zoom folds` frames the picture to (issue #1386).
 *
 * Links nothing from the runtime: the poser is handed in.
 */
export {
  AXIS_PIXELS,
  type BoneFilter,
  DEFAULT_SHOW,
  DEFAULT_ZOOM_PAD_SHARE,
  DENSITY_RAMP,
  DIM_KEEP,
  FOLD_COLOUR,
  GRID_MIN_PIXELS,
  INSPECT_COLOURS,
  INSPECT_DEFAULT_FPS,
  INSPECT_SPEC,
  type InspectCompare,
  InspectError,
  type InspectFrame,
  type InspectLegend,
  type InspectPlant,
  type InspectRequest,
  type InspectResult,
  type InspectTexts,
  LABEL_TRIES,
  type LegendBone,
  type LegendDeclared,
  type LegendDensity,
  type LegendDensitySlot,
  type LegendFold,
  type LegendLabel,
  type LegendMesh,
  type LegendPoint,
  type LegendSlot,
  type LegendTile,
  ON_GRID_FRAMES,
  type PixelBox,
  SHOW_SPELLINGS,
  SHOW_WORDS,
  type ShowWord,
  type SlotFilter,
  WEIGHT_FLOOR,
  WEIGHT_RAMP,
} from './inspect/contract.ts';
export { globMatcher, readBonePatterns, readShow, readTimes, readZoom } from './inspect/query.ts';
export { type DeclaredAxis, boneLengths, declaredAxes } from './inspect/metadata.ts';
export { gridStep } from './inspect/drawing.ts';
export { type VertexWeights, edgesOf, weightsReader } from './inspect/mesh.ts';
export { densityColour, rampColour, trianglesArea } from './inspect/heat.ts';
export { ZOOM_FOLDS } from './inspect/zoom.ts';
export { inspectCandidate, legendText } from './inspect/view.ts';
