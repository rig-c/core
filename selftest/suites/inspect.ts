import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import {
  AXIS_PIXELS,
  GRID_MIN_PIXELS,
  InspectError,
  gridStep,
  weightsReader,
  INSPECT_COLOURS,
  type InspectLegend,
  type InspectPlant,
  type InspectRequest,
  inspectCandidate,
} from '../../src/inspect.ts';
import { type FramesSidecar, type GeometryFile, PROTOCOL_FPS, SHEET_GAP } from '../../src/render.ts';
import { readPlate } from '../../tools/plate.ts';
import { probeDetail, reportCase } from '../support/report.ts';
import { runCli } from '../support/run-cli.ts';
import {
  INSPECT_PROBE,
  inspectProbeWorld,
  inspectProbePixel,
  writeInspectProbe,
  inspectProbeRequest,
  inspectBuildView,
  inspectLegendFaults,
  inspectPictureFaults,
  inspectGridFaults,
} from './inspect/probe.ts';
import { runInspectCut2 } from './inspect/mesh-controls.ts';
import { tileControls } from './inspect/tile-controls.ts';

function runInspectSuite(): number {
  console.log('\n── inspect: a picture for an agent to read, and the legend that puts its pixels back in world units (issue #1357) ──');
  let bad = 0;
  const say = (name: string, ok: boolean, detail: string, why: string): void => {
    bad += reportCase(name, ok, detail, why);
  };
  {
    const faults: string[] = [];
    for (const scale of [NaN, Infinity, -Infinity, 0, -1, Number.MIN_VALUE]) {
      try {
        faults.push(`scale ${scale} returned ${gridStep(scale)}`);
      } catch (err) {
        if (!(err instanceof InspectError) || !err.message.includes(`grid scale ${scale}`)) faults.push(String(err));
      }
    }
    if (gridStep(GRID_MIN_PIXELS) !== 1) faults.push('a unit grid was lost');
    const read = (vertices: unknown[]) => weightsReader(JSON.stringify({
      bones: [{ name: 'root' }], slots: [{ name: 's', bone: 'root' }],
      skins: [{ name: 'default', attachments: { s: { m: { type: 'mesh', uvs: [0, 0], vertices } } } }],
    }), undefined)('s', 'm');
    const valid = [1, 0, 0, 0, 1];
    if (JSON.stringify(read(valid)) !== JSON.stringify([[['root', 1]]])) faults.push('a complete influence was lost');
    const plants: [unknown[], string][] = [
      [[0], 'influence count 0'], [valid.slice(0, -1), 'needs 4'], [[...valid, 7], 'found 6'],
      [[1, null, 0, 0, 1], 'bone index null'], [[1, 0, 0, 0, null], 'weight null'],
    ];
    for (const [vertices, why] of plants) {
      const got = read(vertices);
      if (typeof got !== 'string' || !got.includes('slot "s" attachment "m"') || !got.includes(why)) faults.push(`${why}: ${JSON.stringify(got)}`);
    }
    say('IN50_GRID_AND_WEIGHT_RUN_BOUNDARIES', faults.length === 0, faults.join('; ') || 'unit grid and complete influence retained, six scales and five malformed runs refused', 'A grid must advance and a weight run must account for every value.');
  }
  const probe = writeInspectProbe();
  tileControls(probe.work, say);
  {
    const faults = [...probe.built];
    if (faults.length === 0) {
      for (const value of [NaN, Infinity, -Infinity, -1]) {
        for (const flag of ['--at', '--fps']) {
          try {
            inspectBuildView(probe.outDir, inspectProbeRequest({ animation: 'wave', times: [flag === '--at' ? value : 0], fps: flag === '--fps' ? value : 12 }));
            faults.push(`${flag} accepted ${value}`);
          } catch (err) {
            if (!(err instanceof InspectError) || !err.message.includes(`${flag} ${value} for "wave"`)) faults.push(String(err));
          }
        }
      }
    }
    say('IN51_DIRECT_FRAME_INPUTS', faults.length === 0, faults.join('; ') || 'four invalid times and rates refused by name', 'Direct callers reach the frame grid without the CLI flag readers.');
  }
  const outPng = (name: string): string => join(probe.work, `${name}.png`);
  const inspect = (args: string[]): ReturnType<typeof runCli> => runCli(['inspect', '--candidate', probe.outDir, ...args]);
  const boxFlag = ['--viewport', `${INSPECT_PROBE.box.x},${INSPECT_PROBE.box.y},${INSPECT_PROBE.box.width},${INSPECT_PROBE.box.height}`, '--max', String(INSPECT_PROBE.max)];
  const legendOf = (png: string): InspectLegend => JSON.parse(readFileSync(png.replace(/\.png$/, '.json'), 'utf8')) as InspectLegend;

  // IN01 — the legend puts every bone where the spec's numbers do, through the transform it states.
  const cliSetup = probe.built.length === 0 ? inspect([...boxFlag, '--show', 'bones', '--out', outPng('setup')]) : null;
  const setupPlate = cliSetup?.status === 0 ? readPlate(outPng('setup')) : null;
  const setupLegend = cliSetup?.status === 0 ? legendOf(outPng('setup')) : null;
  {
    const probes = [...probe.built];
    if (cliSetup !== null && cliSetup.status !== 0) probes.push(`inspect exited ${String(cliSetup.status)}: ${cliSetup.stderr.trim().slice(0, 300)}`);
    if (setupLegend !== null) {
      probes.push(...inspectLegendFaults(setupLegend));
      const t = setupLegend.tiles[0].transform;
      if (t.scale !== 2 || t.minX !== INSPECT_PROBE.box.x || t.maxY !== INSPECT_PROBE.box.y + INSPECT_PROBE.box.height) probes.push(`legend: transform ${JSON.stringify(t)}, the box states scale 2, minX -20.25, maxY 39.75`);
      if (!cliSetup?.stdout.includes('poser    rigc core')) probes.push('the poser line does not say the core posed this build');
    }
    const held = probes.length === 0;
    say(
      'IN01_THE_LEGEND_PUTS_EVERY_BONE_WHERE_THE_SPEC_DOES_THROUGH_THE_TRANSFORM_IT_STATES',
      held,
      probeDetail(held, probes, `4 bones (one of length 0, one turned 90°) over the box ${INSPECT_PROBE.box.x},${INSPECT_PROBE.box.y} ${INSPECT_PROBE.box.width}x${INSPECT_PROBE.box.height} at --max ${INSPECT_PROBE.max}: every origin and tip within 1e-5 world units of the spec's chain and within 1e-4 px of (x + 20.25)·2, (39.75 − y)·2, computed here; posed by the core and said so`),
      'issue #1357: the legend is what turns a pixel read off the picture back into a spec number, so it is held to numbers written by hand from the spec rather than to the run that drew it',
    );
  }

  // IN02 — the picture draws each mark on the pixel the legend names.
  {
    const probes: string[] = [];
    if (setupPlate === null || setupLegend === null) probes.push('no setup picture to read (IN01 says why)');
    else probes.push(...inspectPictureFaults(setupPlate, setupLegend));
    const held = probes.length === 0;
    say(
      'IN02_EVERY_BONE_MARK_IS_DRAWN_ON_THE_PIXEL_THE_LEGEND_NAMES',
      held,
      probeDetail(held, probes, 'every drawn bone: a filled 3x3 origin of 9 pixels and a hollow 3x3 tip of 8, or a hollow 5x5 square of 16 around a bone of length 0, each centred on the floor of the legend\'s pixel — read by exact colour, counted'),
      'issue #1357: a legend that disagrees with its own picture sends a position read off one into the other, which is the silence this command exists to remove',
    );
  }

  // IN03 — --zoom frames the bone or slot it names, padded by what it says.
  {
    const probes: string[] = [];
    const cases: Array<[string, string, [number, number, number, number], 'stated' | 'default']> = [
      // fore runs (50, 10) to (50, 30): a box 0 x 20, padded by 5 on every side — stated, then the default quarter of 20.
      ['fore:5', 'fore', [45, 5, 55, 35], 'stated'],
      ['fore', 'fore', [45, 5, 55, 35], 'default'],
      // marker's region is 6 x 6 at fore's origin, turned with it: 47..53 x 7..13, padded by a quarter of 6.
      ['slot:marker', 'marker', [45.5, 5.5, 54.5, 14.5], 'default'],
    ];
    for (const [flag, name, want, padFrom] of cases) {
      if (probe.built.length > 0) break;
      const run = inspect(['--zoom', flag, '--max', '120', '--out', outPng(`zoom-${name}`)]);
      if (run.status !== 0) {
        probes.push(`--zoom ${flag}: exit ${String(run.status)}: ${run.stderr.trim().slice(0, 300)}`);
        continue;
      }
      const legend = legendOf(outPng(`zoom-${name}`));
      const v = legend.viewport;
      const got = [v.minX, v.minY, v.maxX, v.maxY];
      if (got.some((n, i) => Math.abs(n - want[i]) > 1e-5)) probes.push(`--zoom ${flag}: the box is [${got.join(', ')}], required [${want.join(', ')}]`);
      const f = legend.framing;
      const named = f.kind === 'zoom' ? (f.bone ?? f.slot) : undefined;
      if (f.kind !== 'zoom' || named !== name || f.padFrom !== padFrom) probes.push(`--zoom ${flag}: framing ${JSON.stringify(f)}, required the ${name} zoom with its pad ${padFrom}`);
    }
    const held = probes.length === 0;
    say(
      'IN03_ZOOM_FRAMES_THE_BONE_OR_SLOT_IT_NAMES_PADDED_AS_STATED',
      held,
      probeDetail(held, probes, '--zoom fore:5 and --zoom fore frame [45, 5, 55, 35] (fore from (50, 10) to (50, 30), padded by 5 stated and by the default quarter of its 20), --zoom slot:marker frames [45.5, 5.5, 54.5, 14.5] — boxes written here from the spec'),
      'issue #1357: a zoom on the wrong thing is a picture of the right size about something else, so the box is held to the named object\'s own numbers',
    );
  }

  // IN04 — a sheet's tiles: one per time, in order, on one grid, each the pose render --geometry records for that frame.
  {
    const probes = [...probe.built];
    const times = [0, 0.5, 1];
    const run = probe.built.length === 0 ? inspect([...boxFlag, '--animation', 'wave', '--at', times.join(','), '--out', outPng('sheet')]) : null;
    const render = probe.built.length === 0 ? runCli(['render', '--candidate', probe.outDir, '--animation', 'wave', '--geometry', '--out', join(probe.work, 'render')]) : null;
    if (run !== null && run.status !== 0) probes.push(`inspect exited ${String(run.status)}: ${run.stderr.trim().slice(0, 300)}`);
    if (render !== null && render.status !== 0) probes.push(`render exited ${String(render.status)}: ${render.stderr.trim().slice(0, 300)}`);
    if (run?.status === 0 && render?.status === 0) {
      const legend = legendOf(outPng('sheet'));
      const plate = readPlate(outPng('sheet'));
      const geometry = JSON.parse(readFileSync(join(probe.work, 'render', 'wave', 'geometry.json'), 'utf8')) as GeometryFile;
      const w = legend.viewport.width;
      const h = legend.viewport.height;
      if (legend.tiles.length !== times.length) probes.push(`${legend.tiles.length} tile(s) for ${times.length} time(s)`);
      if (plate.width !== times.length * (w + SHEET_GAP) + SHEET_GAP || plate.height !== h + 2 * SHEET_GAP) probes.push(`the sheet is ${plate.width}x${plate.height}, required ${times.length * (w + SHEET_GAP) + SHEET_GAP}x${h + 2 * SHEET_GAP}`);
      legend.tiles.forEach((tile, i) => {
        const frame = Math.round(times[i] * PROTOCOL_FPS);
        if (tile.frame !== frame || tile.time !== frame / PROTOCOL_FPS) probes.push(`tile ${i}: frame ${tile.frame} at ${tile.time}s, required frame ${frame}`);
        if (tile.box.x !== SHEET_GAP + i * (w + SHEET_GAP) || tile.box.y !== SHEET_GAP) probes.push(`tile ${i}: at (${tile.box.x}, ${tile.box.y}), required (${SHEET_GAP + i * (w + SHEET_GAP)}, ${SHEET_GAP})`);
        const posed = geometry.frames[frame];
        for (const bone of tile.bones) {
          const g = posed?.bones.find((b) => b.name === bone.name);
          if (g === undefined || g.worldX !== bone.origin.world[0] || g.worldY !== bone.origin.world[1]) {
            probes.push(`tile ${i}: bone "${bone.name}" origin (${bone.origin.world.join(', ')}), render --geometry frame ${frame} has (${g?.worldX}, ${g?.worldY})`);
          }
          const px = tile.box.x + (bone.origin.world[0] - INSPECT_PROBE.box.x) * 2;
          const py = tile.box.y + (INSPECT_PROBE.box.y + INSPECT_PROBE.box.height - bone.origin.world[1]) * 2;
          if (Math.abs(bone.origin.pixel[0] - px) > 1e-9 || Math.abs(bone.origin.pixel[1] - py) > 1e-9) probes.push(`tile ${i}: bone "${bone.name}" origin pixel (${bone.origin.pixel.join(', ')}), its tile's transform puts it at (${px}, ${py})`);
        }
      });
      // fore turns 90° more by the last tile: its tip ends at arm's origin side, (50 − 20, 10).
      const last = legend.tiles[2]?.bones.find((b) => b.name === 'fore');
      if (last === undefined || Math.abs(last.tip.world[0] - 30) > 1e-4 || Math.abs(last.tip.world[1] - 10) > 1e-4) probes.push(`tile 2: fore's tip at (${last?.tip.world.join(', ')}), the key turns it to (30, 10)`);
      probes.push(...inspectPictureFaults(plate, legend));
    }
    const held = probes.length === 0;
    say(
      'IN04_A_SHEET_HAS_ONE_TILE_PER_TIME_ON_ONE_GRID_EACH_THE_POSE_RENDER_RECORDS',
      held,
      probeDetail(held, probes, `--at ${times.join(',')} of "wave": ${times.length} tiles left to right with a ${SHEET_GAP} px rule, frames 0, 6 and 12 of the 12 fps grid; every bone origin equal to render --geometry's world numbers for that frame, at its tile's own transform, every mark on its pixel; fore's tip turned to (30, 10) by the last`),
      'issue #1357: a time is a frame of render\'s grid, so the tile is held to what render records for that frame rather than to a second posing of the moment',
    );
  }

  // IN05 — refusals by name, each listing what exists; exit 2 and nothing written.
  {
    const probes = [...probe.built];
    const refusals: Array<[string[], string[]]> = [
      [['--zoom', 'elbow'], ['no bone or slot of that name. Bones: [root, arm, fore, pin]; slots: [arm, marker]']],
      [['--zoom', 'arm'], ['names both a bone and a slot; say which with --zoom bone:arm or --zoom slot:arm']],
      [['--zoom', 'pin'], ['is one point', '--zoom pin:<pad>']],
      [['--animation', 'jump', '--at', '0'], ['no animation "jump" in this skeleton; it has [wave]']],
      [['--show', 'bones,skin'], ['"skin" is not a view inspect draws; it draws [art, grid, density, weights:<bone>, folds, mesh, hull, declared, bones, axes, slots, names]']],
      [['--hide', 'arm'], ['inspect takes no --hide; it takes --candidate']],
      [['--animation', 'wave', '--at', '0.3'], ['not on the 12 fps frame grid', '3 (0.2500s) and 4 (0.3333s)']],
      [['--animation', 'wave', '--at', '2'], ['past the end of "wave": it lasts 1s']],
      [['--at', '0.5'], ['--at needs --animation <name>']],
      [['--animation', 'wave'], ['--animation wave needs --at']],
      [['--skin', 'night'], ['no skin "night" in this skeleton; it declares [default]']],
      [['--zoom', 'fore', '--viewport', '0,0,10,10'], ['--zoom and --viewport both choose the box']],
    ];
    for (const [args, fragments] of refusals) {
      if (probe.built.length > 0) break;
      const out = outPng(`refused-${refusals.findIndex((r) => r[0] === args)}`);
      const run = inspect([...args, '--out', out]);
      const missing = fragments.filter((f) => !run.stderr.includes(f));
      if (run.status !== 2 || missing.length > 0) probes.push(`${args.join(' ')}: exit ${String(run.status)}, missing ${JSON.stringify(missing)} from: ${run.stderr.trim().split('\n')[0]}`);
      if (existsSync(out)) probes.push(`${args.join(' ')}: refused and still wrote ${out}`);
    }
    // A build with no model document beside it is posed by spine-core, says so — and `declared`, which reads that document, is refused.
    if (probe.built.length === 0) {
      const spine = runCli(['inspect', '--candidate', probe.bareDir, ...boxFlag, '--out', outPng('spine')]);
      if (spine.status !== 0 || !spine.stdout.includes('poser    spine-core')) probes.push(`the export-shaped build: exit ${String(spine.status)}, poser line ${JSON.stringify(spine.stdout.split('\n').find((l) => l.includes('poser')))}`);
      else probes.push(...inspectLegendFaults(legendOf(outPng('spine'))));
      const declared = runCli(['inspect', '--candidate', probe.bareDir, '--show', 'declared', '--out', outPng('spine-declared')]);
      if (declared.status !== 2 || !declared.stderr.includes('reads invariants.axes from the skeleton.model.json')) probes.push(`--show declared with no model document: exit ${String(declared.status)}: ${declared.stderr.trim().split('\n')[0]}`);
    }
    const held = probes.length === 0;
    say(
      'IN05_EVERY_REFUSAL_NAMES_WHAT_EXISTS_EXITS_2_AND_WRITES_NOTHING',
      held,
      probeDetail(held, probes, `${refusals.length} refusals — an unknown bone or slot, a name that is both, a zoom on one point, an unknown animation, skin, view word and flag, a time off the 12 fps grid and one past the end, --at without --animation and the reverse, two boxes — each exit 2 naming what exists and leaving no file; the same rig with no model document posed by spine-core, said so, its legend held as IN01's, and --show declared refused naming the document it reads`),
      'issue #1357: the messages are the interface, so a miss names the roster it missed, and a view inspect does not draw is an unknown word like any other — a message promising a later cut is a claim that rots',
    );
  }

  // IN06 — the grid: a step in world units, lines at its multiples.
  {
    const probes = [...probe.built];
    const run = probe.built.length === 0 ? inspect([...boxFlag, '--show', 'grid', '--out', outPng('grid')]) : null;
    if (run !== null && run.status !== 0) probes.push(`inspect exited ${String(run.status)}: ${run.stderr.trim().slice(0, 300)}`);
    if (run?.status === 0) probes.push(...inspectGridFaults(readPlate(outPng('grid')), legendOf(outPng('grid'))));
    const held = probes.length === 0;
    say(
      'IN06_THE_GRID_IS_IN_WORLD_UNITS_AT_WHOLE_MULTIPLES_OF_ITS_STEP',
      held,
      probeDetail(held, probes, `at 2 px per unit the step is 20 world units (the first 1/2/5 x 10^n at least ${GRID_MIN_PIXELS} px apart, derived here), x lines at 0, 20, 40 and 60, each one column of grid colour with background either side`),
      'issue #1357: "where in rig units is this point" is answered by counting grid lines, so the lines have to be world units and the legend has to say which',
    );
  }

  // IN07 — axes: each bone's world x and y axes, AXIS_PIXELS long at a scale of 1.
  {
    const probes = [...probe.built];
    const run = probe.built.length === 0 ? inspect([...boxFlag, '--show', 'axes', '--out', outPng('axes')]) : null;
    if (run !== null && run.status !== 0) probes.push(`inspect exited ${String(run.status)}: ${run.stderr.trim().slice(0, 300)}`);
    if (run?.status === 0) {
      const legend = legendOf(outPng('axes'));
      const plate = readPlate(outPng('axes'));
      const unit = AXIS_PIXELS / 2;
      // arm points along +x; fore is turned 90°, so its x axis points up and its y axis to −x.
      const want: Record<string, { x: [number, number]; y: [number, number] }> = {
        arm: { x: [20 + unit, 10], y: [20, 10 + unit] },
        fore: { x: [50, 10 + unit], y: [50 - unit, 10] },
      };
      for (const [name, ends] of Object.entries(want)) {
        const bone = legend.tiles[0].bones.find((b) => b.name === name);
        for (const axis of ['x', 'y'] as const) {
          const got = bone?.axes?.[axis];
          const [wx, wy] = ends[axis];
          if (got === undefined || Math.abs(got.world[0] - wx) > 1e-5 || Math.abs(got.world[1] - wy) > 1e-5) {
            probes.push(`bone "${name}" ${axis} axis ends at ${JSON.stringify(got?.world)}, required (${wx}, ${wy})`);
            continue;
          }
          const [ox, oy] = inspectProbePixel(...inspectProbeWorld().get(name)!.origin);
          const [ex, ey] = inspectProbePixel(wx, wy);
          const mid = plate.get(Math.floor((ox + ex) / 2), Math.floor((oy + ey) / 2));
          const colourWant = INSPECT_COLOURS[axis === 'x' ? 'axisX' : 'axisY'].rgba;
          if (mid.join() !== colourWant.join()) probes.push(`bone "${name}" ${axis} axis: its midpoint pixel is ${mid.join(',')}, not ${colourWant.join(',')}`);
        }
      }
    }
    const held = probes.length === 0;
    say(
      'IN07_AXES_POINT_ALONG_EACH_BONES_WORLD_X_AND_Y',
      held,
      probeDetail(held, probes, `arm's x axis to (${20 + AXIS_PIXELS / 2}, 10) and y to (20, ${10 + AXIS_PIXELS / 2}); fore, turned 90°, x up to (50, ${10 + AXIS_PIXELS / 2}) and y to (${50 - AXIS_PIXELS / 2}, 10) — ${AXIS_PIXELS} px at 2 px per unit — each midpoint drawn in its axis's colour`),
      'issue #1357: "which way does this bone squash" is its y axis, which is not the page\'s y once a bone is turned — the blink that squashed along the page did exactly that',
    );
  }

  // IN08 — declared: the invariants.axes line through its two bones' origins, the held bone's angle as A51 reads it.
  {
    const probes = [...probe.built];
    const run = probe.built.length === 0 ? inspect([...boxFlag, '--show', 'declared', '--out', outPng('declared')]) : null;
    if (run !== null && run.status !== 0) probes.push(`inspect exited ${String(run.status)}: ${run.stderr.trim().slice(0, 300)}`);
    if (run?.status === 0) {
      const legend = legendOf(outPng('declared'));
      const plate = readPlate(outPng('declared'));
      const entry = legend.tiles[0].declared?.[0];
      if (entry === undefined || entry.name !== 'reach' || entry.degrees === null || Math.abs(entry.degrees) > 1e-6) probes.push(`declared: ${JSON.stringify(entry)}, required "reach" at 0° (arm (20, 10) to fore (50, 10))`);
      const armEntry = entry?.bones.find((b) => b.name === 'arm');
      if (armEntry === undefined || armEntry.off === null || armEntry.off > 1e-6) probes.push(`declared: arm ${JSON.stringify(armEntry)}, required 0° off its line`);
      // The line runs across the whole tile: every column of the row arm's origin is on.
      const row = Math.floor(inspectProbePixel(20, 10)[1]);
      const want = INSPECT_COLOURS.declared.rgba.join();
      const off = [...Array(plate.width).keys()].filter((x) => plate.get(x, row).join() !== want);
      if (off.length > 0) probes.push(`declared: row ${row} is not the line's colour at ${off.length} of ${plate.width} column(s), first ${off[0]}`);
    }
    const held = probes.length === 0;
    say(
      'IN08_DECLARED_DRAWS_THE_AXIS_LINE_ACROSS_THE_TILE_AND_STATES_EACH_HELD_BONE_AS_A51_READS_IT',
      held,
      probeDetail(held, probes, 'invariants.axes "reach" through arm (20, 10) and fore (50, 10): 0° in the legend, arm 0° off it, and row 59 drawn in the line\'s colour across all 200 columns'),
      'issue #1357: "is this axis declared and held" — the line A51 holds the bones to, drawn where the picture can be read against it',
    );
  }

  // IN09 — the art is render's frame: same poser, same framing, same pixels.
  {
    const probes = [...probe.built];
    const run = probe.built.length === 0 ? inspect(['--show', 'art', '--max', '64', '--animation', 'wave', '--at', '0.5', '--out', outPng('art')]) : null;
    const render = probe.built.length === 0 ? runCli(['render', '--candidate', probe.outDir, '--animation', 'wave', '--max', '64', '--out', join(probe.work, 'render64')]) : null;
    if (run !== null && run.status !== 0) probes.push(`inspect exited ${String(run.status)}: ${run.stderr.trim().slice(0, 300)}`);
    if (render !== null && render.status !== 0) probes.push(`render exited ${String(render.status)}: ${render.stderr.trim().slice(0, 300)}`);
    if (run?.status === 0 && render?.status === 0) {
      const mine = readPlate(outPng('art'));
      const theirs = readPlate(join(probe.work, 'render64', 'wave', 'f0006.png'));
      const sidecar = JSON.parse(readFileSync(join(probe.work, 'render64', 'frames.json'), 'utf8')) as FramesSidecar;
      const v = legendOf(outPng('art')).viewport;
      if (mine.width !== theirs.width || mine.height !== theirs.height) probes.push(`inspect drew ${mine.width}x${mine.height}, render ${theirs.width}x${theirs.height}`);
      else if (!Buffer.from(mine.data).equals(Buffer.from(theirs.data))) probes.push('the pixels differ from render\'s frame 6');
      if (sidecar.viewport.x !== v.minX || sidecar.viewport.y !== v.minY || sidecar.viewport.scale !== v.scale) probes.push(`the box differs: frames.json ${JSON.stringify(sidecar.viewport)}, legend ${JSON.stringify(v)}`);
    }
    const held = probes.length === 0;
    say(
      'IN09_WITH_NOTHING_DRAWN_OVER_IT_THE_ART_IS_RENDERS_FRAME_PIXEL_FOR_PIXEL',
      held,
      probeDetail(held, probes, 'inspect --show art --at 0.5 --max 64 against render --max 64\'s wave/f0006.png: the same size, every decoded pixel equal, and the legend\'s world box frames.json\'s'),
      'issue #1357: inspect poses through what render poses with and frames as render frames, so its art is render\'s frame — the positive control under every overlay',
    );
  }

  // IN10 — determinism: two runs of every view are one byte sequence; a third with one flag changed is not.
  {
    const probes = [...probe.built];
    const args = [...boxFlag, '--show', 'art,grid,declared,bones,axes,names', '--animation', 'wave', '--at', '0,0.25,1'];
    const runs = probe.built.length === 0 ? ['det-a', 'det-b'].map((n) => inspect([...args, '--out', outPng(n)])) : [];
    const dimmed = probe.built.length === 0 ? inspect([...args, '--dim', '--out', outPng('det-dim')]) : null;
    for (const r of [...runs, ...(dimmed === null ? [] : [dimmed])]) if (r.status !== 0) probes.push(`inspect exited ${String(r.status)}: ${r.stderr.trim().slice(0, 300)}`);
    if (probes.length === 0) {
      for (const ext of ['.png', '.json']) {
        const a = readFileSync(outPng('det-a').replace('.png', ext));
        const b = readFileSync(outPng('det-b').replace('.png', ext));
        if (!a.equals(b)) probes.push(`two runs wrote different ${ext} bytes`);
      }
      if (readFileSync(outPng('det-a')).equals(readFileSync(outPng('det-dim')))) probes.push('--dim wrote the same picture, so the comparison above could not tell two pictures apart');
    }
    const held = probes.length === 0;
    say(
      'IN10_TWO_RUNS_OF_EVERY_VIEW_WRITE_THE_SAME_BYTES',
      held,
      probeDetail(held, probes, 'two separate processes over every view on a three-tile sheet: the PNG and the legend byte-identical; a third with --dim differs, so the comparison sees a change'),
      'issue #1357: the same build and flags write the same bytes, held the way A18 holds a build — a second, independent run compared byte for byte',
    );
  }

  // IN11–IN15 — the mutants: each planted defect red by name, under the control that exists to see it.
  if (probe.built.length === 0) {
    const mutants: Array<[string, InspectPlant, Partial<InspectRequest>, (r: ReturnType<typeof inspectCandidate>) => string[], string]> = [
      ['IN11_A_MARK_ONE_PIXEL_OFF_THE_LEGEND_IS_RED', { overlayShift: [1, 0] }, {}, (r) => inspectPictureFaults(r.plate, r.legend), 'IN02\'s reading'],
      ['IN12_A_LEGEND_THAT_DISAGREES_WITH_ITS_PICTURE_IS_RED', { legendShift: [0, 1] }, {}, (r) => [...inspectLegendFaults(r.legend), ...inspectPictureFaults(r.plate, r.legend)], 'IN01\'s and IN02\'s readings'],
      ['IN13_A_GRID_IN_PIXELS_RATHER_THAN_WORLD_UNITS_IS_RED', { gridInPixels: true }, { show: ['grid'] }, (r) => inspectGridFaults(r.plate, r.legend), 'IN06\'s reading'],
      ['IN14_A_Y_AXIS_NOT_TURNED_OVER_IS_RED', { unflipped: true }, {}, (r) => inspectLegendFaults(r.legend), 'IN01\'s reading'],
      [
        'IN15_A_ZOOM_ON_THE_WRONG_BONE_IS_RED',
        { zoomBone: 'bone:arm' },
        { frame: { kind: 'zoom', target: 'fore', pad: 5 }, maxSide: 120 },
        (r) => {
          const v = r.legend.viewport;
          const got = [v.minX, v.minY, v.maxX, v.maxY];
          return got.some((n, i) => Math.abs(n - [45, 5, 55, 35][i]) > 1e-5) ? [`--zoom fore:5 framed [${got.join(', ')}], required [45, 5, 55, 35]`] : [];
        },
        'IN03\'s reading',
      ],
    ];
    // The same readings over the same requests with nothing planted are clean — or a red mutant would prove nothing.
    for (const [name, plant, over, read, by] of mutants) {
      const clean = read(inspectBuildView(probe.outDir, inspectProbeRequest(over)));
      const planted = read(inspectBuildView(probe.outDir, inspectProbeRequest(over), plant));
      say(
        name,
        clean.length === 0 && planted.length > 0,
        clean.length > 0 ? `the unplanted run is already red: ${clean[0]}` : planted.length === 0 ? `${JSON.stringify(plant)} planted and ${by} found nothing` : `${JSON.stringify(plant)} planted: ${by} names it — ${planted[0]}; the same request unplanted reads clean`,
        'issue #1357: a control nobody has seen fail is not a control — each defect the card names is planted in the view and caught by name',
      );
    }
  } else {
    say('IN11_MUTANTS', false, `the probe did not build, so no mutant ran: ${probe.built.join('; ')}`, '');
  }

  bad += runInspectCut2(probe);
  rmSync(probe.work, { recursive: true, force: true });
  return bad;
}

export { runInspectSuite, inspectBuildView };
