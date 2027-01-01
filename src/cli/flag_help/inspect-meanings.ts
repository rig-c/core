import { DIM_KEEP } from '../../inspect/paint.ts';
import { DEFAULT_SHOW, ON_GRID_FRAMES, SHOW_SPELLINGS } from '../../inspect/request.ts';

export const inspectMeanings = {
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
};
