import { DEFAULT_PACK_SHAPE, DEFAULT_PADDING, DEFAULT_PAGE_EDGES, DEFAULT_PAGE_SIZE } from '../../atlas.ts';
import { BUILD_REPORT_SPEC } from '../../assertions/report.ts';
import { ANCHOR_MAX_RESIDUAL, ANCHOR_MAX_UNEXPLAINED, DEFAULT_HINGE_MAX, DEFAULT_HINGE_MIN, DEFAULT_MIN_LEVER_PX, DEFAULT_MIN_VISIBLE, DEFAULT_PASSES } from '../../chainfit.ts';
import { BONEDIST_SPEC } from '../../correspondence.ts';
import { DEFAULT_MAX_RESIDUAL, DEFAULT_SCALE_MAX, DEFAULT_SCALE_MIN } from '../../pose.ts';
import { DEFAULT_BALLOT, DEFAULT_LEDGER, DEFAULT_SKILLS_DIR } from './defaults.ts';

export const inputMeanings = {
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
};

export const fitMeanings = {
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
};

export const toolMeanings = {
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
