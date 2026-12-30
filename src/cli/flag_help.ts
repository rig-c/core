import { DEFAULT_PACK_SHAPE, DEFAULT_PADDING, DEFAULT_PAGE_EDGES, DEFAULT_PAGE_SIZE } from '../atlas.ts';
import { BUILD_REPORT_SPEC } from '../assertions/report.ts';
import { BONEDIST_SPEC, IDENTITY_CORRESPONDENCE } from '../correspondence.ts';
import { ANCHOR_MAX_RESIDUAL, ANCHOR_MAX_UNEXPLAINED, DEFAULT_HINGE_MAX, DEFAULT_HINGE_MIN, DEFAULT_MIN_LEVER_PX, DEFAULT_MIN_VISIBLE, DEFAULT_PASSES } from '../chainfit.ts';
import { FOLDS_FILE } from '../folds.ts';
import { DRAWN_ALPHA, PASS_THROUGH_FILE, PASS_THROUGH_RUN } from '../passthrough.ts';
import { SEAM_FILE } from '../seam.ts';
import { OVERLAPS_FILE } from '../overlaps.ts';
import { DEFAULT_SHEET_FORMAT, SHEET_FORMATS, SHEET_MANIFEST_FILE, SHEET_MANIFEST_SPEC, SHEET_PADDING, SHEET_PAGE_SIZE } from '../sheet.ts';
import { DEFAULT_MAX_RESIDUAL, DEFAULT_SCALE_MAX, DEFAULT_SCALE_MIN } from '../pose.ts';
import { GEOMETRY_FILE } from '../render_shared.ts';
import { DEFAULT_SHOW, DIM_KEEP, ON_GRID_FRAMES, SHOW_SPELLINGS } from '../inspect.ts';

// ---------------------------------------------------------------------------
// choosing between results — vote
// ---------------------------------------------------------------------------
//
// ⭐ `preview` shows candidates and asks nothing; this shows two to four of them
// side by side, hides where each came from, and takes an answer back. The rest of this toolchain is instruments, and it
// should be — the vote opens only where the instruments have already run out.
// See `src/ballot.ts` for why the ballot is ordered compile-first-vote-last,
// why the labels are A and B, and why the record is hashes.
//
// Two modes on one command, because they share exactly one thing and it is the
// contract between them: the ballot manifest. Splitting them would document
// that format twice and let the halves drift.
//
//   rigc vote --candidate <a> --candidate <b> [--animation <n>] [--out ballot.html]
//   rigc vote --record <result.json> [--ballot ballot.html] [--ledger votes.jsonl] [--again]

export const DEFAULT_BALLOT = 'ballot.html';
export const DEFAULT_LEDGER = 'votes.jsonl';

// ---------------------------------------------------------------------------
// skills install — put the shipped skills where an agent host looks (issues #831, #1672)
// ---------------------------------------------------------------------------
//
// After `bun add -d @rig-c/core` (and sibling packages such as `@rig-c/parts` or
// `@rig-c/play`) the skills sit at `node_modules/@rig-c/*/skills/`, which no
// host reads. Codex, Gemini CLI and Antigravity all read
// `<workspace>/.agents/skills/<name>/`, so this links every `skills/<name>/` this
// package and every installed `@rig-c/*` or rig-c alias package ship into one
// directory — `.agents/skills` under the working directory unless `--dir` says
// otherwise.
//
// ⭐ The skills are found from `PACKAGE_ROOT/skills` and every `node_modules/@rig-c/*`
// and rig-c alias package reachable from the working directory's and `PACKAGE_ROOT`'s
// `node_modules` — never a loose `skills/` in the working directory itself. Two
// paths that resolve (`realpathSync`) to the same skill folder are deduplicated;
// two copies of the same product (`rig-c` ↔ `@rig-c/core`, `rig-<name>` ↔ `@rig-c/<name>`)
// choose the project's `node_modules` copy over the running package and the scoped
// package over the unscoped alias, printing which copy was chosen; two different
// products shipping the same skill name refuse the call naming both sources and
// write nothing.
//
// A RELATIVE symlink by default, so the directory survives the project being
// moved or cloned elsewhere and an upgrade of the package is seen with no second
// run. `--copy` writes the folder instead, for a host that does not follow a
// linked skill folder.
//
// 🔒 **An entry that is already there and is not what this command would write is
// refused by name, and then nothing at all is written.** The check runs over
// every skill before the first write, so a refusal never leaves half an install
// behind. The one entry that is NOT refused is the one this command would have
// made — a link that already resolves to the same skill folder, however it is
// spelled, or with `--copy` a folder whose files are byte for byte the package's
// — and a run over only those says it had nothing to do. No lifecycle script
// does this on install: a postinstall writing into a consumer's project root is
// refused as design, and Bun does not run a dependency's lifecycle scripts
// outside `trustedDependencies`, so half the installs would silently skip it.
// ---------------------------------------------------------------------------

/** The default `--dir`, resolved against the caller's working directory. */
export const DEFAULT_SKILLS_DIR = '.agents/skills';

/**
 * One meaning per flag name, shared by every command that takes it — the
 * single place this project states what a flag means. AUTHORING.md §0 quotes
 * this table for `build`'s `--rig`/`--motion`/`--out`/`--images`/`--manifest`/
 * `--profile`; if the two ever disagree, this is the one the code runs.
 */
export const FLAG_MEANINGS: Record<string, string> = {
  rig: 'the rig spec — skeleton structure',
  motion: 'the motion spec — time',
  out: 'directory for skeleton.json + skeleton.atlas (and, from build, skeleton.model.json); atlas page paths and skeleton.images are written relative to it',
  images: "override the rig spec's own images directory (relative to your working directory)",
  manifest: 'a cut manifest, for a rig with measured art behind it; a foreign skeleton has none',
  'copy-images':
    'also copy every referenced page PNG into --out and rewrite the atlas to the copies, so the directory is ' +
    'self-contained enough to zip or commit on its own, and point skeleton.images at --out itself so the editor finds ' +
    'the parts beside the skeleton on import (default: page paths still point at the source art)',
  pack: 'arrange every part PNG onto shared atlas page(s) written into --out as real PNGs, instead of one page ' +
    'per part. Lossless: every region is a byte-for-byte copy and nothing is resampled, trimmed or rotated ' +
    '(default: one part, one page, pointing at the source art)',
  'page-size': `largest page edge, --pack only (default ${DEFAULT_PAGE_SIZE}); pages are powers of two and the ` +
    'one written is the smallest that holds the pack, spilling to more pages only when the set will not fit',
  padding: `gutter each region reserves on every side, --pack only (default ${DEFAULT_PADDING}); it is filled by ` +
    "extending the region's own edge pixels outwards, which is what stops a neighbour bleeding in",
  'page-edges': `what a page's edges may be, --pack only (default ${DEFAULT_PAGE_EDGES}): pot is a power of two on ` +
    'both; free tries every width from the widest part up, takes the height the placement needs and keeps ' +
    'the least area — a smaller page, at the cost of region attachments sampling within 1 LSB of the loose ' +
    'build rather than exactly',
  'pack-shape': `what two packed rectangles may share, --pack only (default ${DEFAULT_PACK_SHAPE}): rect keeps every ` +
    'region\'s cell apart; polygon packs a region that only meshes draw by its emitted hull, so a neighbour may ' +
    'sit inside its rectangle where the hull is not, with the padding kept between footprints (so a mesh\'s ' +
    'rectangle is its own bytes only where it can be sampled) — a region attachment stays its rectangle',
  'atlas-in':
    'resolve every part against the regions of this pre-packed .atlas instead of against loose PNGs — region ' +
    'geometry (bounds/offsets/rotate) is read from the file and the atlas is re-emitted into --out, re-anchored',
  cut: 'look up a named cut in --cuts <cuts.json>, instead of --rig/--motion/--out',
  cuts: 'the cuts.json --cut names',
  profile:
    'which rulebook to check against (default: spine) — spine = valid Spine 4.3 that any runtime plays ' +
    "correctly; rig-play = also this project's renderer/archetype policy",
  atlas: "the candidate's atlas, when it is not beside the skeleton",
  reference: 'the reference skeleton to pose beside the candidate — a directory or a skeleton.json path',
  'reference-atlas': "the reference's atlas, when it is not beside the reference skeleton",
  bones: `a bone correspondence — { "spec": "${BONEDIST_SPEC}", "bones": { "<candidate bone>": "<reference bone>" }, ` +
    '"animations"?: { … } } — or `identity` to state that the two skeletons use the same names. An INPUT, never ' +
    'derived: a candidate is entitled to its own vocabulary, so a mapping worked out here would be a guess reported ' +
    'as a measurement',
  'all-bones': 'print every bone pair, not just the worst by position',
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
  'lever-fold':
    '`explain` only: also read, on the turn lines\' walk, the steps where a physics constraint that drives scaleX has its inertia lever ' +
    'divide by less than this fraction (above 0, at most 1) of the divisor it takes at the setup pose — the bone\'s length times its world x-axis ' +
    'length, less scaleLag × shown on a drive that does not rotate — and the steps where the scale factor it applies moves by more than the ' +
    'bone\'s setup scale in one step: each line the constraint, the steps, the extreme value and its step. No default: without it the reading ' +
    'is not taken, and says so; a value that is not such a fraction is refused by name. A reading, not a gate',
  'texture-from':
    "also measure this run through this atlas's texels, keeping the candidate's own geometry, and report how much " +
    'of the MAE is texture resampling rather than the rig — pass the atlas the reference frames were rendered ' +
    'through. ⚠️ NOT --atlas: that one names the candidate\'s own atlas and loading a foreign one there re-seats ' +
    'every region attachment on its packing, so a rotated or trimmed pack moves the geometry too',
  candidate: 'a compiled skeleton: a directory holding skeleton.json + skeleton.atlas, or a skeleton.json path',
  frames: 'a rendered reference frame set (a skeleton root, or one animation directory)',
  fps: 'frame rate, only for a frame set with no frames.json sidecar',
  viewport: "pin the candidate's world box, y up, instead of fitting it",
  framing: 'fit each frame set on its own (default) or once across all of them',
  as: 'the candidate animation to play, when it is named differently from the frame set',
  'all-frames': 'print every frame, not just the worst by MAE',
  json: 'also write the whole report to this path',
  frame: 'one pose frame — a picture of the pose to read the part placements out of',
  scale: `the scale window to search, as frame pixels per part pixel (default \`${DEFAULT_SCALE_MIN},${DEFAULT_SCALE_MAX}\`)`,
  rotation: 'the rotation window to search, in screen degrees (default `-180,180`, a full turn)',
  'max-residual':
    `above this residual a placement is refused by name instead of reported flat (default ${DEFAULT_MAX_RESIDUAL}); ` +
    'it is a reporting threshold, not a pass bar',
  anchor:
    'a `rigc pose` report for THIS frame, whose confident placements become the anchors the chains hang off ' +
    '(default: run that pass internally over exactly the parts the candidate draws)',
  hinge:
    `the window each child bone's local rotation is searched over, in Spine degrees about its setup value ` +
    `(default \`${DEFAULT_HINGE_MIN},${DEFAULT_HINGE_MAX}\`, a full turn — one degree of freedom is cheap enough not ` +
    'to risk a window that does not contain the truth)',
  stretch:
    'also search a uniform scale on every bone, over this ratio either way (e.g. 1.25). Without it the stretch ' +
    "degree of freedom is searched only where the candidate's own animations key a `scale` timeline, because a rig " +
    'that never scales a bone is a rig saying that bone does not stretch',
  'min-visible':
    `below this share of a part surviving the parts drawn over it, the placement is refused by name instead of ` +
    `reported flat (default ${DEFAULT_MIN_VISIBLE}); the best one found is still printed, and it is a reporting ` +
    'threshold, not a pass bar',
  passes:
    `how many times the occluder masks are rebuilt from the answers and the fit rerun (default ${DEFAULT_PASSES}); ` +
    "pass 1 freezes each part's visible set where the RIG predicts it, later passes where the last one landed",
  'anchor-residual':
    `the residual a \`pose\` placement must be within to anchor a chain (default ${ANCHOR_MAX_RESIDUAL}, with ` +
    `unexplained ≤ ${ANCHOR_MAX_UNEXPLAINED} and unambiguous — the 2026-09-03 measurement run's own clean-frame criterion)`,
  'inward-lever':
    `how far apart, in frame pixels, two anchored descendants have to sit before the rotation they determine is ` +
    `printed (default ${DEFAULT_MIN_LEVER_PX}); below it the bone is refused \`no-bracket\` naming the measured ` +
    'lever, because an angle read across a short lever turns a half-pixel anchor error into several degrees',
  animation: 'which animation to show; the default is every one for `render` and the first for `preview`',
  attachment:
    "the placeholder the mesh is filed under in its slot, as the rig spec's skin names it. Absent, the slot's one " +
    'authored mesh in that skin; a slot holding none or several is refused naming them',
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
  show:
    `what \`inspect\` draws, comma-separated, from [${SHOW_SPELLINGS.join(', ')}] (default \`${DEFAULT_SHOW.join(',')}\`): art = the ` +
    "build's own frame; grid = lines at whole multiples of a step in world units, labelled; density = each region and mesh " +
    "filled by its triangles per world unit² over the figure's, on a log ramp centred on 1x that the legend states, with the " +
    "figure's totals over every slot and each slot's row in the legend; weights:<bone> = that bone's " +
    'weight over every region and mesh it moves, as a heat on a ramp the legend states; folds = each mesh triangle turned ' +
    "over against the setup pose at the pose drawn, filled, and named by index in the legend (render --folds reads the same); mesh = each mesh's triangle edges; " +
    "hull = each mesh's hull outline; declared = each invariants.axes " +
    "line through its two bones' origins, its held bones drawn in their own colour; bones = each bone from origin to tip, " +
    'a bone of length 0 marked as one; axes = each bone\'s world x and y axes; slots = each slot\'s place in the posed ' +
    'draw order; names = the bones\' names, one label per pixel (bones sharing an origin pixel are "first +N"). Any other word ' +
    'is refused naming these',
  dim: `fade the art toward white (each channel keeps ${DIM_KEEP} of its distance from white), so what is drawn over it reads`,
  at:
    `the times of --animation to draw, in seconds, comma-separated — one is a picture, several a sheet of tiles on one ` +
    `grid in the order given. Each must be a frame of the --fps grid render draws the animation on (within ` +
    `${ON_GRID_FRAMES} of a frame), and is refused naming the frames either side otherwise; without --animation the ` +
    'picture is the setup pose and --at is refused',
  zoom:
    'frame the picture to one bone (origin to tip) or one slot (its attachment\'s vertices) over every time drawn, padded ' +
    'by <pad> world units on every side (default: a quarter of the box\'s longer side). A name that is both a bone and a ' +
    'slot is refused until written bone:<name> or slot:<name>; a name that is neither lists both rosters. `folds` frames it to ' +
    'every folded triangle of every mesh --overlay-slot keeps, at the times drawn — refused, naming the frames that do fold, ' +
    'when none is folded there. Not with --viewport',
  bone:
    "draw only the bones these globs match (`*` any run of characters, `?` one, the whole name; comma-separated) — on `inspect`, " +
    "for bones, axes and names; every bone stays in the legend, a left-out one saying why in `undrawn`. A pattern that matches no " +
    'bone is refused naming the bones there are',
  'hide-bone':
    "draw none of the bones these globs match — `--bone` the other way round, applied after it, so `--bone 'bang_*' " +
    "--hide-bone '*_ctl'` is the fringe chains without their control bones",
  'overlay-slot':
    "draw the per-slot views — mesh, hull, weights:<bone>, density and slots — only for the slots these globs match (`*` any run of " +
    "characters, `?` one, the whole name; comma-separated); the art is every slot's still, since it is what the geometry is read " +
    "against. Not `--slot`: that flag draws a subset of the art on `render`, by exact name. The legend's meshes[], slots[] and " +
    "density rows list only the slots kept — the figure's density totals stay over every slot —, a slot number stays its place in " +
    'the whole draw order, and a pattern that matches no slot is refused naming the slots there are',
  'hide-overlay-slot':
    "draw none of the per-slot views for the slots these globs match — `--overlay-slot` the other way round, applied after it, " +
    "so `--overlay-slot 'hair_*' --hide-overlay-slot hair_back` is the hair but its back layer",
  compare:
    'a second build to draw beside --candidate, the same view at the same times on one world box and one transform — the union ' +
    'of both framings unless --zoom or --viewport pins it — each half labelled with its build and the poser that posed it. A ' +
    'name, animation or skin the second build lacks is refused naming it',
  record: 'a saved vote to check against its ballot and append to the ledger, instead of writing a ballot',
  ballot: `the ballot the --record'd vote answers (default \`${DEFAULT_BALLOT}\`); its embedded manifest is what the vote is checked against`,
  ledger: `the append-only JSONL the vote lands in (default \`${DEFAULT_LEDGER}\`)`,
  again: 'record a second vote on a ballot the ledger already has; without it, a repeat is refused rather than doubled',
  all: 'guide §section only: include its subsection bodies; without it, a section with subsections prints its heading, own prose and subsection index; a leaf prints its full text either way',
  dir:
    `the directory to install into, resolved against your working directory (default \`${DEFAULT_SKILLS_DIR}\`, the ` +
    'workspace directory Codex, Gemini CLI and Antigravity read skills from)',
  copy:
    'copy each skill folder instead of linking it, for a host that does not follow a linked skill folder. A copy ' +
    'is not reached by an upgrade of the package, and one that is no longer the package\'s bytes is refused by name ' +
    'on the next run — remove it and run again (default: a relative symlink, which an upgrade reaches with no ' +
    'second run)',
  name: "the rig spec's own name, which the motion spec's archetype must match (default: the skeleton file's basename)",
  art: 'how the written spec reaches the art, which a skeleton does not encode: `loose` names an image per ' +
    "attachment, measured out of the rig spec's own images directory (--images writes it; without it, `build " +
    '--images <dir>` on every rebuild), `none` states width/height only for `build --atlas-in <pack>` to ' +
    'resolve (default: loose)',
  stage:
    'the setup bounding box — `skeleton.x,y,width,height` — to ADD to a skeleton that declares none. It cannot be ' +
    'derived: posing the rig gives the ANIMATED extent, which is a different number from the setup box, so this ' +
    "is the caller's value, and without it the absence is carried: the spec states `\"width\": null, \"height\": " +
    'null` and the rebuild declares no stage either. ⚠️ An editor export MAY ' +
    'carry none; every editor export measured for this project carries one and ingest reads it straight through, ' +
    'so the flag is for a file that really has none rather than for editor exports as a class. ⛔ Beside a ' +
    'skeleton that already declares a box it is REFUSED rather than ignored: two sources for one value, and the ' +
    'file is the record of what was measured',
  'accept-skeleton-differences':
    'write the repack even where the rebuilt skeleton.json differs from the input\'s, and print every differing path ' +
    'with both values (default: refused naming them). It says only where the two differ, never why — a build written ' +
    'before 2.2.0, whose header box was the stage, differs in those four fields and nowhere else. Region identity and ' +
    'the gate hold exactly as without it; beside an input that needs none, the check line says it accepted nothing',
  'keep-pages':
    'write skeleton.model.json alone, for the atlas and pages as they stand: nothing is lifted or packed, the build ' +
    'resolves every part against the input atlas (build --atlas-in) and the document states that atlas\'s pages and ' +
    'regions field for field, its spine.sha256 the skeleton.json beside them. Written only when the rebuilt skeleton is ' +
    'byte-identical to the input\'s and the gate is green; --out may be the build\'s own directory and must not already ' +
    'hold skeleton.model.json (refused by name, never written over). A page or region line the document has no field ' +
    'for is refused naming it. Takes none of the packing flags, nor --accept-skeleton-differences',
  'stage-box':
    'the slot whose bounding box carries the stage — what `build` writes for a rig that asks for one ' +
    '(`skeleton.stageBox`). Its four corners are read as the rebuild\'s stage in place of the header\'s box, which ' +
    'is the setup-pose bounding box, and the rebuilt spec asks for the same box rather than transcribing it. Only a ' +
    'box `build` could write back is read: anything else in that slot is refused by name, and without the flag no ' +
    'slot is read as the stage because of its name',
  report:
    `also write the gate's report as a JSON document (\`${BUILD_REPORT_SPEC}\`) to this file: every gate's PASS, SKIP and FAIL rows, ` +
    'its summary figures and stats, the supplier that judged it, and every pack line\'s figures — written when the command ' +
    'writes --out and when a gate is red, before the exit. A file already at the path is removed first, so any other ending ' +
    '(a compile error, a repack refused) leaves none rather than an earlier run\'s. Never inside --out, refused by name. ' +
    'The lines printed are the same with it and without it',
  help: "show this command's flags and exit",
};

/** The `<value>` a flag takes, for its column in a command's flag table. Absent for a boolean switch. */
export const FLAG_VALUES: Record<string, string> = {
  rig: '<path>',
  motion: '<path>',
  out: '<dir>',
  images: '<dir>',
  manifest: '<path>',
  cut: '<name>',
  cuts: '<path>',
  profile: 'spine|rig-play',
  atlas: '<path>',
  'atlas-in': '<file.atlas>',
  'page-size': '<px>',
  padding: '<px>',
  'page-edges': 'pot|free',
  'pack-shape': 'rect|polygon',
  'texture-from': '<path>',
  poser: 'core|spine',
  environment: '<schedule.json>',
  physics: '<on|off>',
  'boundary-from': '<dir>',
  preroll: '<n>',
  'loop-seam-bar': '<channel-delta,pixels>',
  'loop-seam-cap': '<loops>',
  'pass-through': '<cloth>:<leg>[,<cloth>:<leg>…]',
  seam: '<slot>:<slot>[,<slot>:<slot>…]',
  'angle-range': '<bone>:<relative-to>[,…]',
  parallax: '<dial>',
  'sheet-format': 'json-hash',
  'viewport-from': '<frames.json|dir>',
  reference: '<dir|skeleton.json>',
  'reference-atlas': '<path>',
  bones: `<correspondence.json|${IDENTITY_CORRESPONDENCE}>`,
  candidate: '<dir|skeleton.json>',
  frames: '<dir>',
  fps: '<n>',
  viewport: '<x,y,w,h>',
  framing: 'per-shot|shared',
  as: '<name>',
  json: '<out>',
  frame: '<path>',
  scale: '<min,max>',
  rotation: '<min,max>',
  'max-residual': '<0..1>',
  'lever-fold': '<fraction>',
  anchor: '<pose.json>',
  hinge: '<min,max>',
  stretch: '<ratio>',
  'min-visible': '<0..1>',
  passes: '<n>',
  'anchor-residual': '<0..1>',
  'inward-lever': '<px>',
  animation: '<name>',
  attachment: '<name>',
  skin: '<name>',
  slot: '<name[,name…]>',
  hide: '<name[,name…]>',
  max: '<px>',
  'frames-at': '<i[,j…]>',
  show: '<view[,view…]>',
  at: '<s[,s…]>',
  zoom: '<name|folds>[:<pad>]',
  bone: '<glob[,glob…]>',
  'hide-bone': '<glob[,glob…]>',
  'overlay-slot': '<glob[,glob…]>',
  'hide-overlay-slot': '<glob[,glob…]>',
  compare: '<dir|skeleton.json>',
  record: '<result.json>',
  ballot: '<ballot.html>',
  ledger: '<votes.jsonl>',
  name: '<n>',
  art: 'loose|none',
  stage: '<x,y,w,h>',
  'stage-box': '<slot>',
  dir: '<path>',
  report: '<file>',
};
