import { FOLDS_FILE } from '../../folds.ts';
import { OVERLAPS_FILE } from '../../overlaps.ts';
import { DRAWN_ALPHA, PASS_THROUGH_FILE, PASS_THROUGH_RUN } from '../../passthrough.ts';
import { GEOMETRY_FILE } from '../../render_shared/geometry.ts';
import { SEAM_FILE } from '../../seam.ts';
import { DEFAULT_SHEET_FORMAT, SHEET_FORMATS, SHEET_MANIFEST_FILE, SHEET_MANIFEST_SPEC, SHEET_PADDING, SHEET_PAGE_SIZE } from '../../sheet.ts';

export const diagnosticMeanings = {
  geometry:
    `also write ${GEOMETRY_FILE} into each frame directory: per frame, every bone's world transform and every ` +
    "slot's region or mesh vertices in world units after skinning, plus each attachment's rest geometry — on the " +
    'frames\' own grid and viewport. Not with --slot/--hide: the geometry is the whole pose whatever is drawn',
  folds:
    `also read which mesh triangles fold — turn over against the setup pose — and write ${FOLDS_FILE} into each frame ` +
    'directory: per mesh, the frames with a folded triangle, the worst frame\'s count and which triangles, by index, ' +
    'with where they are (the world box of their posed vertices) and how big (their setup-pose area, and its share of the mesh\'s). ' +
    'One line per mesh that folds; a triangle degenerate or inverted at the setup pose is said once and never counted. ' +
    'A reading, not a gate. Not with --slot/--hide: it reads every mesh the pose shows',
  'pass-through':
    `also read where a cloth slot passes through a leg slot, for each <cloth>:<leg> pair, and write ${PASS_THROUGH_FILE} into ` +
    'each frame directory: the frames where the cloth draws over the leg and its drawn side lies inside the leg\'s drawn ' +
    `outline by ${PASS_THROUGH_RUN} steps or more — rows read in the cloth's setup pose from its hem's corner up, the run stepped in ` +
    'world units, one texel of the coarser drawing to a step — each with the depth and the world box. One line per pair, and one per frame that passes through. ' +
    'The order is the declaration: the first name must draw over the second for a frame to be read. A reading, not a gate. ' +
    'Each entry splits at the ":" where both sides are known slots (a name carrying "," cannot be addressed); an unknown slot, an ambiguous ":" split, a slot that draws on no frame, a malformed list and a pair named twice are refused by name. Not with --slot/--hide',
  overlaps:
    `also read which slot each frame drew over which, and write ${OVERLAPS_FILE} into each frame directory: per frame, every pair ` +
    `of slots where the slot drawn later covers pixels the earlier one drew (drawn at ${DRAWN_ALPHA} of 255 or more, on the frames' own ` +
    'pixels), with the pixel count and the pixel box. One OVERLAP line per pair that covers anything — the frames, and the most pixels ' +
    'and the frame of them — and one line counting the pairs that cover the same pixels on every frame (layering the motion does not move). ' +
    'Each frame with a moving pair also gets an outline plate, overlaps-f<NNNN>.png: every slot in a moving pair as its contour in its own ' +
    'colour, dashed where a slot drawn later covers it, named at its top. The render reports what was drawn; who should be in front is the ' +
    "author's, and the draw-order key in the motion spec is the remedy. A reading, not a gate. Not with --slot/--hide",
  parallax: 'read one named slider dial through the core poser on 9 evenly spaced values: parallax.json plus setup/extreme/diff/affine-residual heat-map parallax.png; geometry only, no assertion or pass threshold. A separate dial render mode; takes no animation, fps, other diagnostics, sheet, subset, environment, preroll or viewport flags',
  'extremes-only': 'write only extremes.json and readable extremes.png per set, with the same posed grid and bytes as --extremes; no ordinary frame PNGs, contact.png or frames.json. Implies --extremes; takes no --sheet, --sheet-format, --page-edges, --geometry, --folds, --pass-through, --seam, --seam-cells, --overlaps or --angle-range',
  extremes: 'also write extremes.json and a native six-panel extremes.png per set: setup, geometry-pair min/max and premultiplied RGBA diffs, with a legend. Per-channel extrema are recorded separately and valid channels survive geometry/image SKIPs; channel refusals are named separately. Still geometry reports SKIP; a reading, not a gate. Attachment identity/count changes record a named SKIP without changing render exit; supports --slot/--hide on both posers',
  'seam-cells': 'with --seam, include exact world-grid cells on gapOpen/gapCovered hits, with setupTop/setupUnder slots; absent by default',
  seam:
    `also read, for each <slot>:<slot> pair, where the two drawings stop meeting, and write ${SEAM_FILE} into each frame directory: ` +
    'per pair, the frames with a gap — background inside the carried overlap hull and a local sweep of the same setup band cell through both drawings — ' +
    'and the frames with a visible ghost after draw order — the band of one drawing showing where, from its partner\'s point of view, nothing was drawn at the setup pose — each with ' +
    `its cell count, area and world box. Cells are one texel of the coarser drawing, drawn at ${DRAWN_ALPHA} of 255 or more. One line per pair; a pair whose ` +
    'drawings share no cell at the setup pose is a SKIP. Raw gap measures swept support, not certified tearing. jointContact separately reports pair material connectivity: joined, separated, or unavailable with a reason; it does not infer anatomical joint intent or rule out local notches. exposureA/B count each named slot’s positive-alpha cells on otherwise empty skeleton background, even without a band or partner. A reading, not a gate: the exit status never moves. Each entry splits at the ":" where both sides are known slots (a name carrying "," cannot be addressed); an unknown slot, an ambiguous ":" split, a slot with itself, ' +
    'a slot that draws on no frame, a malformed list and a pair named twice in either order are refused by name. Not with --slot/--hide',
  'angle-range':
    'also read, for each <bone>:<relative-to> pair, the range of the first bone\'s world direction against the second\'s over each set\'s ' +
    'frames — its rotationX less the other\'s, followed from frame to frame so a sweep past ±180° reads as itself — and print one line per ' +
    'pair per set: the lowest and the highest angle in degrees, the span, and the frame each was first reached on. Read on the frames\' own ' +
    'grid, so a peak between two frames is not read. A reading, not a gate: nothing is written. Each entry splits at the ":" where both sides are known bones (a name carrying "," cannot be addressed); an unknown bone, an ambiguous ":" split, a bone against itself, ' +
    'a malformed list and a pair named twice are refused by name, and so is a bone with no direction on a frame (a world matrix of zero)',
  sheet:
    `also pack each rendered set's frames over a transparent [0, 0, 0, 0] canvas into deterministic RGBA8 sprite sheet page(s) ` +
    `(\`sheet.png\`, \`sheet2.png\`, …; max edge ${SHEET_PAGE_SIZE}, padding ${SHEET_PADDING} with clamped edge extrusion, trimmed to alpha > 0 ` +
    'with a 1x1 transparent sentinel for empty frames), a shared TexturePacker-style JSON-Hash table per page (`sheet.json`, `sheet2.json`, …; ' +
    `\`anchor\` at world (0, 0)), and \`${SHEET_MANIFEST_FILE}\` (\`${SHEET_MANIFEST_SPEC}\`) ` +
    'in each set directory; diagnostic `f####.png` and `contact.png` stay over opaque `BACKGROUND` unchanged',
  'sheet-format':
    `the table format \`render --sheet\` writes beside each sheet page (default \`${DEFAULT_SHEET_FORMAT}\`, verified against pixi.js@8.22.0 and phaser@3.90.0 by tools/sheet_readers.ts; known formats: ${SHEET_FORMATS.join(', ')}). ` +
    'Takes --sheet',
  'viewport-from':
    "draw on an earlier render's grid exactly — the box, the scale and the pixel size its frames.json records (the file, or the " +
    'directory `render --out` wrote it into) — so a world point lands on the same pixel in both renders. A slot that reaches past ' +
    'the box is named as under --viewport, and frames.json records the same under `pinned`. Not with --viewport, and not with --max: ' +
    'the file fixes the pixel size',
  environment:
    'the world the rig\'s physics answers, in time: a file { "spec": "rigc-environment/1", "steps": [{ "t": <seconds>, ' +
    '"wind"?: [x, y], "gravity"?: [x, y] }, …] }, x right and y down, each step holding from its t until the next and set ' +
    'before the step that poses the first frame at or after it, on either poser. Before the first step the world is the ' +
    'runtime\'s, wind [1, 0] and gravity [0, 1]. frames.json and geometry.json record it, and the framing reads it. A ' +
    'malformed file, a half no physics constraint answers, two steps on one frame and a step after every set\'s last frame ' +
    'are refused by name. An inspection of what the rig offers, not a scene',
  physics: 'pose with physics on (default) or off. Off suppresses every physics constraint after timeline application on both posers. frames.json records physicsMode off and check refuses that reference',
  'boundary-from': 'read visible whole-figure pixel-boundary displacement against an earlier render on the identical viewport and frame grid. Writes boundary.json, no threshold or pass verdict',
  'loop-seam': 'measure the exact loop wrap and write a per-set report and wrap PNG with no pass criterion',
  'loop-seam-bar': 'require at most this many pixels above the stated RGBA channel delta; takes --loop-seam-cap',
  'loop-seam-cap': 'maximum whole warm-up loops to try, starting at 0; takes --loop-seam-bar',
  preroll:
    'walk each set this many whole loops on a looping track before the loop recorded, drawn by no frame, the physics carried ' +
    'across every wrap as a player\'s looping track carries it — so a spring that converges is warm on the first frame. Frame i is the ' +
    'pose at track time (n·count + i)/fps, filed under index i and time i/fps; on either poser. frames.json, geometry.json and ' +
    'sheet-manifest.json record it, and the framing reads it. A value that is not a whole number of 1 or more, a walk past what a step ' +
    'list holds, a skeleton with no animation or no physics constraint, a set of 0 frames, and --environment or --parallax beside it ' +
    'are refused by name; check refuses such a frame set as a reference',
  poser:
    "`render`, `inspect` and `check`: which implementation poses the frames (on `check`, the candidate's) — `core` (rigc's own, reading the skeleton.model.json a " +
    'build writes beside the pair) or `spine` (spine-core). Default: `core` when that document and the atlas sit ' +
    "beside the skeleton and the skeleton is the one the document records (spine.sha256), `spine` otherwise and wherever the core refuses the input by name; the `poser` " +
    'line of the render or the check report says which and why. `--poser core` on an input that cannot carry it is refused by name. ' +
    "`explain`: which reads and poses the DEFORM block's survey — `core` (the model document the compile writes, spine-core untouched) or " +
    '`spine` (the Spine skeleton parsed and posed by spine-core); default `core`, and `spine` where the core refuses the document, which the block names',
};

export const frameMeanings = {
  skin:
    'pose under this skin, by the name the skeleton declares. Without it NO skin is set — every slot resolves ' +
    'through the default skin alone, so a slot whose art lives only in a named skin draws nothing. A name the ' +
    'skeleton does not declare is refused with the ones it does. `render` records the skin in frames.json and ' +
    '`check` reads it back, so a skin-A candidate is not scored against skin-B frames in silence',
  slot:
    'draw only these slots, comma-separated, in the skeleton\'s draw order, on the SAME grid as the whole rig: the ' +
    'viewport is still fitted to every slot, so this frame overlays the full one pixel for pixel. A name the ' +
    'skeleton does not declare is refused with every one it does; a slot whose art lives only under another skin ' +
    'is refused naming that skin. frames.json records the subset, and `check` refuses such a set as a reference',
  hide:
    'draw every slot but these, comma-separated — `--slot` the other way round, on the same grid, recorded and ' +
    'refused the same way. Not with `--slot`: the two are one statement',
  max: 'longest side of a rendered frame, in pixels (default 256)',
  'frames-at':
    'rasterise and write only these 0-based frame indices on the --fps grid, comma-separated (e.g. `0,24`), under ' +
    'their original `f####.png` names and times. The framing box is still fitted over every animation at 60 fps and ' +
    "the pose schedule still steps every frame from 0 through the take's end (physics, constraints and sliders " +
    "advance as in the full render), so each written PNG is byte-identical to the full render's frame at that index. " +
    "contact.png is not written under a selection; frames.json keeps each set's full-take `sampled` and `duration`, " +
    'sets `written` to the selected count, and lists `sets[].frames` (`[{ index, time }, …]`). Refused by name on an ' +
    'empty list, non-integer, duplicate, an index out of range for any rendered set (naming the set, index and last ' +
    'index), or alongside whole-set reading/sheet flags (--geometry, --folds, --extremes, --sheet, …)',
};
