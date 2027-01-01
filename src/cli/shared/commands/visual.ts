import { DEFAULT_PAGE_EDGES } from '../../../atlas.ts';
import { INSPECT_DEFAULT_FPS, InspectError } from '../../../inspect.ts';
import { frameSetDir, frameSetSuffix, FRAMES_SIDECAR, PROTOCOL_FPS, SETUP_POSE_DIR } from '../../../render_shared.ts';
import { SHEET_PADDING, SHEET_PAGE_SIZE } from '../../../sheet.ts';
import { UsageError } from '../../args.ts';
import type { CommandDoc } from './contract.ts';

const ATTACHMENT_SETS_HINT = 'attachment sets are applied by the player (@rig-c/play, setSets), and a sheet for a set is rendered there';

export const VISUAL_COMMANDS: CommandDoc[] = [
  {
    name: 'render',
    runtime: false,
    spineFormat: false,
    usage: [
      'rigc render --candidate <dir | skeleton.json> [--animation <name>] [--skin <name>] [--fps 12] [--max 256] [--geometry] [--folds] [--extremes | --extremes-only] [--poser core|spine] [--out render/]',
      'rigc render … --frames-at <i[,j…]>   (write only selected f####.png frames, with the full run\'s framing and pose schedule)',
      'rigc render … --slot <name[,name…]> | --hide <name[,name…]>   (a subset of the slots, on the whole rig\'s grid)',
      'rigc render … --environment <schedule.json>   (the wind and gravity the physics answers, in time)',
      'rigc render … --preroll <n>   (n whole loops walked on a looping track first, so the loop recorded has its physics warm)',
      'rigc render … --pass-through <cloth>:<leg>[,…]   (the frames where a cloth drawn over a leg passes through it)',
      'rigc render … --seam <slot>:<slot>[,…]   (joint gaps, visible ghosts and each named slot’s background exposure)',
      'rigc render … --parallax <dial>   (geometry reading on the named dial, model/core only)',
      'rigc render … --overlaps   (which slot each frame drew over which, by name, with an outline plate)',
      'rigc render … --angle-range <bone>:<relative-to>[,…]   (how far a bone turns against another, per animation)',
      'rigc render … --viewport <x,y,w,h> | --viewport-from <frames.json>   (a box given, not fitted: two renders on one pixel grid)',
      'rigc render … --sheet [--sheet-format json-hash] [--page-edges pot|free]   (deterministic sprite sheets + JSON hash table + sheet-manifest.json per set)',
    ],
    flags: ['candidate', 'atlas', 'animation', 'skin', 'slot', 'hide', 'fps', 'max', 'frames-at', 'viewport', 'viewport-from', 'geometry', 'folds', 'extremes', 'extremes-only', 'parallax', 'pass-through', 'seam', 'seam-cells', 'overlaps', 'angle-range', 'sheet', 'sheet-format', 'page-edges', 'environment', 'preroll', 'loop-seam', 'loop-seam-bar', 'loop-seam-cap', 'physics', 'boundary-from', 'poser', 'out'],
    undeclaredFlagHints: { set: ATTACHMENT_SETS_HINT, sets: ATTACHMENT_SETS_HINT },
    overrides: {
      'page-edges': {
        meaning:
          `what each sprite sheet page's edges may be, --sheet only (default ${DEFAULT_PAGE_EDGES}, max edge ${SHEET_PAGE_SIZE}, padding ${SHEET_PADDING}): ` +
          'pot is a power of two on both; free chooses the smallest-area rectangle up to the max edge that holds the trimmed frames',
      },
      out: {
        value: '<dir>',
        meaning:
          'directory to write the frame series into (default `render/`). Each render set is a directory under it, named by the rate (see --fps): one per animation, ' +
          `\`<anim>${frameSetSuffix(PROTOCOL_FPS)}/\` at the default, \`<anim>${frameSetSuffix(24).split('24').join('<fps>')}/\` at any other — ` +
          `\`--fps 24\` writes \`<anim>${frameSetSuffix(24)}/\`, and the default ${PROTOCOL_FPS} writes \`<anim>${frameSetSuffix(PROTOCOL_FPS)}/\`; ` +
          'a name a folder cannot hold is spelled as one — each character outside `[A-Za-z0-9_@+.-]`, and a final `.`, becomes `~` and four hex digits, ' +
          `so \`a:turn\` writes \`${frameSetDir('a:turn', PROTOCOL_FPS)}/\` — and two names one case-insensitive filesystem would make one folder of, ` +
          'such as `Idle` and `idle`, are refused by name before anything is written; ' +
          `a rig with no animation writes one setup-pose set, \`${frameSetDir(SETUP_POSE_DIR, PROTOCOL_FPS)}/\` at the default and ` +
          `\`${frameSetDir(SETUP_POSE_DIR, 24).split('24').join('<fps>')}/\` at any other — \`--fps 24\` writes \`${frameSetDir(SETUP_POSE_DIR, 24)}/\` — ` +
          `which ${FRAMES_SIDECAR} records with \`animation: null\`. ` +
          `The line printed for each set ends in the directory it wrote, and ${FRAMES_SIDECAR} beside the sets names each under \`sets[].dir\` — ` +
          'read the folder from there rather than rebuilding it from the animation\'s name',
      },
      fps: {
        meaning:
          `frames per second to sample the animation at (default ${PROTOCOL_FPS}). A set drawn at any rate but the default is written to ` +
          '`<anim>@<fps>fps/` rather than `<anim>/`, so two rates sit side by side: `--fps 24` writes `<anim>@24fps/`, and the default 12 writes `<anim>/`',
      },
      viewport: {
        meaning:
          'draw every frame over this world box, y up — x,y its bottom-left corner, the numbers frames.json\'s `viewport` records — ' +
          'instead of the box fitted to the rig; its pixel size follows from --max. A slot that reaches past the box is named by set and ' +
          'frame, with how far and on which side: what lies past it is not drawn, since each frame is the box. frames.json records that ' +
          'the box was given, and those slots, under `pinned`. Not with --viewport-from',
      },
    },
  },
  {
    name: 'texture-scale',
    runtime: false,
    spineFormat: false,
    usage: ['rigc texture-scale --candidate <dir | skeleton.json> [--skin <name>] [--fps 60] [--poser core|spine] [--json <out>]'],
    flags: ['candidate', 'atlas', 'skin', 'fps', 'poser', 'json'],
    refuseUndeclaredFlags(names) {
      throw new UsageError(`texture-scale takes no --${names.join(', --')}; use texture-scale --help`);
    },
    overrides: {
      fps: { meaning: 'sample setup and every animation at this rate (default 60), also including float32 key times, key-interval midpoints and endpoints; reports sampled minima, never continuous extrema' },
      json: { meaning: 'write the report outside the candidate directory; an existing file is replaced only if it is a rigc-texture-scale/1 report' },
    },
    notes: ['REGION_TEXTURE_MINIFIED is a warning only: smallest singular value of texture-pixel to world map < 0.5. Names the region, texture size and sampled minimum with animation/time. Skips unselected, transparent and fully clipped regions; no occlusion or consumer camera test. Never changes a build. See docs/AUTHORING.md, Texture scale.'],
  },
  {
    name: 'inspect',
    runtime: false,
    spineFormat: false,
    usage: [
      'rigc inspect --candidate <dir | skeleton.json> [--show art,bones,…] [--dim] [--max 256] [--poser core|spine] [--out inspect.png]   (the setup pose)',
      'rigc inspect … --animation <name> --at <s[,s…]> [--fps 12] [--skin <name>]   (one time, or a sheet of several on one grid)',
      'rigc inspect … --zoom <bone|slot|folds>[:<pad>] | --viewport <x,y,w,h>   (a box, in world units)',
      "rigc inspect … --bone 'bang_*' --hide-bone '*_ctl'   (which bones bones, axes and names draw)",
      'rigc inspect … --overlay-slot neck --hide-overlay-slot <glob>   (which slots mesh, hull, weights, density, folds and slots draw; the art stays whole)',
      'rigc inspect … --compare <dir | skeleton.json>   (a second build beside the first, on one transform)',
    ],
    flags: ['candidate', 'atlas', 'show', 'dim', 'animation', 'at', 'fps', 'skin', 'zoom', 'viewport', 'bone', 'hide-bone', 'overlay-slot', 'hide-overlay-slot', 'compare', 'max', 'poser', 'out'],
    refuseUndeclaredFlags(names, declared) {
      throw new InspectError(`inspect takes no --${names.join(', --')}; it takes --${declared.join(', --')}`);
    },
    overrides: {
      animation: { meaning: 'the animation --at reads its times from (default: the setup pose, with no --at)' },
      fps: { meaning: `the frame grid --at is read on, which is the grid \`render --fps\` draws (default ${INSPECT_DEFAULT_FPS})` },
      viewport: { meaning: 'frame the picture to this world box, y up — x,y its bottom-left corner — instead of render\'s framing of the whole rig' },
      out: {
        value: '<file.png>',
        meaning:
          'the picture to write (default `inspect.png`; a directory means that name in it), and beside it the legend, the same ' +
          'path with .json for .png: the world-to-pixel transform both ways, what each colour means, and every bone\'s origin ' +
          'and tip in world units and in pixels',
      },
    },
    notes: [
      'inspect draws one moment of the build for an agent to read, and its legend says',
      'where every mark is in world units and in pixels. It poses through the poser',
      'render would pose the candidate with, and the poser line says which. Without',
      '--zoom or --viewport the picture is framed as render frames the build, so its',
      'art is render\'s frame at the same time and --max. Nothing in it is a score.',
    ],
  },
  {
    name: 'preview',
    runtime: { for: "its gate line is the round trip's, and it names the pages it embeds through spine-core's atlas reader" },
    spineFormat: true,
    usage: ['rigc preview --candidate <dir | skeleton.json> [--candidate <another> …] [--animation <name>] [--out preview.html]'],
    flags: ['candidate', 'atlas', 'animation', 'out'],
    refuseUndeclaredFlags(names, _declared, { flags }) {
      for (const flag of ['slot', 'hide']) {
        if (names.includes(flag)) {
          throw new UsageError(
            `preview takes no --${flag}: the Spine Web Player draws what the skeleton draws. A subset of the slots is ` +
              `\`rigc render --${flag} ${flags[flag]}\`, on the whole rig's grid`,
          );
        }
      }
    },
    overrides: {
      candidate: {
        value: '<dir|skeleton.json>',
        meaning:
          'a compiled skeleton: a directory holding skeleton.json + skeleton.atlas, or a skeleton.json path. Repeat it ' +
          'for one page with a pane per candidate, in the order given; the same skeleton twice is refused. Each ' +
          'header carries the line `rigc validate <dir>` prints for that candidate, measured when the page is written',
      },
      atlas: { meaning: "the candidate's atlas, when it is not beside the skeleton — one candidate only" },
      animation: {
        meaning:
          "the animation to start on (default: each candidate's own first). With several candidates every one of " +
          'them must have it, or the run is refused naming the one that does not',
      },
      out: {
        value: '<file>',
        meaning: 'the .html file to write (default `preview.html`); a directory means "the default name in here"',
      },
    },
  },
];
