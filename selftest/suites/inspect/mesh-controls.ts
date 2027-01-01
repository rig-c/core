import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import {
  INSPECT_COLOURS,
  type InspectLegend,
  type InspectPlant,
  type InspectRequest,
  inspectCandidate,
  legendText,
} from '../../../src/inspect.ts';
import { BACKGROUND, SHEET_GAP } from '../../../src/render.ts';
import { Plate, readPlate } from '../../../tools/plate.ts';
import { probeDetail, reportCase } from '../../support/report.ts';
import { runCli } from '../../support/run-cli.ts';
import { INSPECT_PROBE, type InspectProbe, inspectProbeRequest } from './probe.ts';
import {
  INSPECT_MESH_PROBE,
  INSPECT_MESH_BONES,
  writeInspectMeshProbe,
  inspectView2,
  meshPixel,
  glyphInk,
  inkIn,
  inspectMeshFaults,
  inspectHullFaults,
  inspectWeightFaults,
  inspectSlotFaults,
  inspectMovedFaults,
  inspectFoldFaults,
  inspectAvoidFaults,
  inspectFilterFaults,
  inkSet,
  inspectSlotFilterFaults,
} from './mesh.ts';
import {
  writeInspectDensityProbe,
  offBy,
  densityProbeExpected,
  inspectDensityFaults,
  inspectDensityFilterFaults,
} from './density.ts';
import { weightLookupControls } from './weight-lookup.ts';

export function runInspectCut2(cut1: InspectProbe): number {
  let bad = 0;
  const say = (name: string, ok: boolean, detail: string, why: string): void => {
    bad += reportCase(name, ok, detail, why);
  };
  weightLookupControls(say);
  const probe = writeInspectMeshProbe(INSPECT_MESH_PROBE.idle.y);
  const moved = writeInspectMeshProbe(INSPECT_MESH_PROBE.idle.movedY);
  const built = [...probe.built, ...moved.built];
  const outPng = (name: string): string => join(probe.work, `${name}.png`);
  const boxFlag = ['--viewport', `${INSPECT_PROBE.box.x},${INSPECT_PROBE.box.y},${INSPECT_PROBE.box.width},${INSPECT_PROBE.box.height}`, '--max', String(INSPECT_PROBE.max)];
  const legendOf = (png: string): InspectLegend => JSON.parse(readFileSync(png.replace(/\.png$/, '.json'), 'utf8')) as InspectLegend;
  /** One CLI run over the mesh probe in the probe box, read back as the picture and the legend — or the probe lines saying why not. */
  const viewOf = (name: string, args: string[]): { plate: Plate; legend: InspectLegend; stdout: string } | string => {
    if (built.length > 0) return built.join('; ');
    const run = runCli(['inspect', '--candidate', probe.outDir, ...boxFlag, ...args, '--out', outPng(name)]);
    if (run.status !== 0) return `inspect ${args.join(' ')} exited ${String(run.status)}: ${run.stderr.trim().slice(0, 300)}`;
    return { plate: readPlate(outPng(name)), legend: legendOf(outPng(name)), stdout: run.stdout };
  };
  const held = (probes: string[]): boolean => probes.length === 0;
  const control = (name: string, args: string[], read: (plate: Plate, legend: InspectLegend, stdout: string) => string[], clean: string, why: string): void => {
    const got = viewOf(name.slice(0, 4), args);
    const probes = typeof got === 'string' ? [got] : read(got.plate, got.legend, got.stdout);
    say(name, held(probes), probeDetail(held(probes), probes, clean), why);
  };
  const skeletonSlots = (): string[] => (JSON.parse(readFileSync(join(probe.outDir, 'skeleton.json'), 'utf8')) as { slots: Array<{ name: string }> }).slots.map((s) => s.name);

  control(
    'IN16_MESH_EDGES_ARE_DRAWN_THROUGH_THE_VERTEX_PIXELS_THE_LEGEND_STATES',
    ['--show', 'mesh'],
    inspectMeshFaults,
    'the strip\'s legend entry is the spec\'s mesh — 6 vertices, 4 triangles, hull 6, 9 edges — every vertex at the world point the spec states and the pixel the probe box puts it at, each vertex pixel in the mesh colour, every edge\'s midpoint within a pixel of it, and the region "tag" undrawn',
    'issue #1357: the mesh view answers "what is the triangulation here", so its marks sit on the vertices the legend names or the legend is not their key',
  );
  control(
    'IN17_THE_HULL_IS_THE_OUTLINE_AND_NOT_THE_INSIDE_EDGES',
    ['--show', 'mesh,hull'],
    inspectHullFaults,
    'the six hull edges in the hull colour at their midpoints; the three inside edges in the mesh colour and not the hull\'s',
    'issue #1357: a hull is vertices 0..hull−1 in order and back — drawn over every edge it would say nothing the mesh view does not',
  );
  control(
    'IN18_THE_WEIGHT_HEAT_AT_A_VERTEX_IS_THE_RAMP_AT_THAT_VERTEXS_WEIGHT',
    ['--show', 'weights:a'],
    inspectWeightFaults,
    `the legend's weights for "a" are the spec's [${INSPECT_MESH_PROBE.weightA.join(', ')}] and the region's [0, 0, 0, 0]; each vertex pixel is the ramp at its weight — the stops themselves at 1 and 0.5, the background at 0 — and the bottom edge a quarter along the ramp at 0.875, interpolated here from the stated stops`,
    'issue #1357: "what does this bone move" is read off the heat, so the colour at a vertex is that vertex\'s weight through the ramp the legend states, read off skeleton.json rather than re-derived from a pose',
  );
  {
    const probes: string[] = [];
    if (built.length > 0) probes.push(...built);
    else {
      for (const [args, fragments] of [
        [['--show', 'weights:elbow'], [`--show weights:elbow: no bone of that name; the bones are [${INSPECT_MESH_BONES.join(', ')}]`]],
        [['--show', 'weights'], ['--show "weights" needs the bone whose weights it paints: weights:<bone>']],
        [['--show', 'weights:'], ['--show "weights:" needs the bone']],
      ] as Array<[string[], string[]]>) {
        const out = outPng(`w-refused-${args[1].length}`);
        const run = runCli(['inspect', '--candidate', probe.outDir, ...boxFlag, ...args, '--out', out]);
        const missing = fragments.filter((f) => !run.stderr.includes(f));
        if (run.status !== 2 || missing.length > 0) probes.push(`${args.join(' ')}: exit ${String(run.status)}, missing ${JSON.stringify(missing)} from: ${run.stderr.trim().split('\n')[0]}`);
        if (existsSync(out)) probes.push(`${args.join(' ')}: refused and still wrote ${out}`);
      }
      const idle = viewOf('weights-idle', ['--show', 'weights:idle']);
      if (typeof idle === 'string') probes.push(idle);
      else {
        if (!idle.stdout.includes('weights: bone "idle" weights no vertex of any region or mesh shows here — nothing painted')) probes.push(`weights:idle printed no line saying it painted nothing: ${idle.stdout.trim().split('\n').slice(-4).join(' | ')}`);
        let painted = 0;
        for (let y = 0; y < idle.plate.height; y++) for (let x = 0; x < idle.plate.width; x++) if (idle.plate.get(x, y).join() !== BACKGROUND.join()) painted++;
        if (painted !== 0) probes.push(`weights:idle painted ${painted} pixel(s); a bone that weights nothing draws nothing`);
      }
    }
    say(
      'IN19_AN_UNKNOWN_WEIGHTS_BONE_IS_REFUSED_BY_NAME_AND_ONE_THAT_WEIGHTS_NOTHING_SAYS_SO',
      held(probes),
      probeDetail(held(probes), probes, 'weights:elbow refused naming the eight bones, weights and weights: refused asking for one — each exit 2 writing nothing; weights:idle exit 0, no pixel painted and a line saying so'),
      'issue #1357: a bone the build lacks is a miss named with its roster; a bone that moves nothing is an answer, and an empty picture with no sentence would read as a fault in the tool',
    );
  }
  {
    const probes: string[] = [];
    const declared = built.length > 0 ? [] : skeletonSlots();
    const setup = viewOf('slots-setup', ['--show', 'slots']);
    if (typeof setup === 'string') probes.push(setup);
    else probes.push(...inspectSlotFaults(setup.plate, setup.legend, declared).map((f) => `setup: ${f}`));
    // The key at 0.5 s moves strip one place later. On render's 12 fps grid it first shows on frame 7: six steps of
    // 1/12 s reach 0.49999999999999994 s, short of the key, in both posers (render --geometry records the same), so
    // frame 5 is held to the declared order and frame 7 to the swap.
    const swapped = [...declared].reverse();
    for (const [t, want] of [[5 / 12, declared], [7 / 12, swapped]] as Array<[number, string[]]>) {
      const run = viewOf(`slots-${t}`, ['--show', 'slots', '--animation', 'swap', '--at', String(t)]);
      if (typeof run === 'string') probes.push(run);
      else probes.push(...inspectSlotFaults(run.plate, run.legend, want).map((f) => `swap at ${t}s: ${f}`));
    }
    say(
      'IN20_SLOT_NUMBERS_ARE_THE_SKELETONS_DRAW_ORDER_AT_THE_POSE_DRAWN',
      held(probes),
      probeDetail(held(probes), probes, `at the setup pose the order is skeleton.json's slots array [${declared.join(', ')}]; on swap at frame 5 the same, and at frame 7 — the first its 0.5 s key shows on — strip one place later, [${swapped.join(', ')}]; each number drawn in the font in its box`),
      'issue #1357: "which is drawn over which" is the draw order at the moment drawn, so a drawOrder key is read where the pose put it, not off the setup list',
    );
  }
  {
    const probes: string[] = [];
    const self = built.length > 0 ? null : runCli(['inspect', '--candidate', probe.outDir, '--compare', probe.outDir, ...boxFlag, '--show', 'bones,names,mesh,slots', '--out', outPng('self')]);
    if (self === null) probes.push(...built);
    else if (self.status !== 0) probes.push(`inspect --compare itself exited ${String(self.status)}: ${self.stderr.trim().slice(0, 300)}`);
    else {
      const plate = readPlate(outPng('self'));
      const legend = legendOf(outPng('self'));
      const [ta, tb] = legend.tiles;
      if (legend.builds?.length !== 2 || legend.builds[0].skeletonSha256 !== legend.builds[1].skeletonSha256) probes.push(`legend: builds ${JSON.stringify(legend.builds)}, required two of one skeleton`);
      if (!self.stdout.includes('poser    A: rigc core') || !self.stdout.includes('poser    B: rigc core')) probes.push('the run did not name the poser of each half');
      const w = legend.viewport.width;
      if (ta === undefined || tb === undefined || tb.box.x !== ta.box.x + w + SHEET_GAP || tb.box.y !== ta.box.y) probes.push(`legend: halves at (${ta?.box.x}, ${ta?.box.y}) and (${tb?.box.x}, ${tb?.box.y}), required side by side ${SHEET_GAP} px apart`);
      else {
        if (JSON.stringify({ ...ta.transform, x0: 0 }) !== JSON.stringify({ ...tb.transform, x0: 0 })) probes.push('legend: the halves state different transforms');
        if (ta.label?.text !== 'A core' || tb.label?.text !== 'B core') probes.push(`legend: half labels ${JSON.stringify(ta.label?.text)} and ${JSON.stringify(tb.label?.text)}, required "A core" and "B core"`);
        let differ = 0;
        for (let y = 0; y < ta.box.height; y++) {
          for (let x = 0; x < ta.box.width; x++) {
            const lb = ta.label?.box;
            if (lb !== undefined && x + ta.box.x >= lb.x && x + ta.box.x < lb.x + lb.width && y + ta.box.y >= lb.y && y + ta.box.y < lb.y + lb.height) continue;
            if (plate.get(ta.box.x + x, ta.box.y + y).join() !== plate.get(tb.box.x + x, tb.box.y + y).join()) differ++;
          }
        }
        if (differ !== 0) probes.push(`picture: a build beside itself differs in ${differ} pixel(s) outside the half labels`);
      }
    }
    say(
      'IN21_A_BUILD_COMPARED_WITH_ITSELF_IS_TWO_IDENTICAL_HALVES_ON_ONE_TRANSFORM',
      held(probes),
      probeDetail(held(probes), probes, 'bones, names, mesh and slots of the mesh probe beside itself: two halves side by side on one transform, labelled "A core" and "B core", one skeleton sha256 twice, every pixel outside the two labels equal, and the poser of each named on its own line'),
      'issue #1357: the positive control under every compare — a difference between the halves is a difference between the builds only if two copies of one build show none',
    );
  }
  control(
    'IN22_A_ONE_BONE_CHANGE_DIFFERS_EXACTLY_WHERE_THAT_BONE_IS',
    ['--compare', moved.outDir, '--show', 'bones'],
    inspectMovedFaults,
    `the mesh probe beside its copy with idle lowered ${INSPECT_MESH_PROBE.idle.y - INSPECT_MESH_PROBE.idle.movedY} units: one transform; every bone at one world origin in both halves but idle, which is ${INSPECT_MESH_PROBE.idle.movedY - INSPECT_MESH_PROBE.idle.y} in y off; the halves differ, and only within 2 px of idle's origin in either`,
    'issue #1357: "did this change move anything" is answered by the two halves differing where the change is and nowhere else — on one grid, or a whole half would differ for the framing alone',
  );
  {
    const probes: string[] = [];
    const refusals: Array<[string[], string[]]> = [
      [['--zoom', 'bone:knot'], ['the --compare build: --zoom "bone:knot": no bone or slot of that name. Bones: [root, arm, fore, pin]']],
      [['--animation', 'swap', '--at', '0'], ['the --compare build: no animation "swap" in this skeleton; it has [wave]']],
      [['--show', 'weights:a'], ['the --compare build: --show weights:a: no bone of that name; the bones are [root, arm, fore, pin]']],
      [['--bone', 'knot*'], ['the --compare build: --bone "knot*" matches no bone; the bones are [root, arm, fore, pin]']],
    ];
    for (const [i, [args, fragments]] of refusals.entries()) {
      if (built.length > 0 || cut1.built.length > 0) {
        probes.push(...built, ...cut1.built);
        break;
      }
      const out = outPng(`c-refused-${i}`);
      const run = runCli(['inspect', '--candidate', probe.outDir, '--compare', cut1.outDir, ...(args.includes('--zoom') ? [] : boxFlag), ...args, '--out', out]);
      const missing = fragments.filter((f) => !run.stderr.includes(f));
      if (run.status !== 2 || missing.length > 0) probes.push(`${args.join(' ')}: exit ${String(run.status)}, missing ${JSON.stringify(missing)} from: ${run.stderr.trim().split('\n')[0]}`);
      if (existsSync(out)) probes.push(`${args.join(' ')}: refused and still wrote ${out}`);
    }
    say(
      'IN23_TWO_BUILDS_THAT_CANNOT_SHARE_A_VIEW_ARE_REFUSED_NAMING_WHICH_AND_WHY',
      held(probes),
      probeDetail(held(probes), probes, `${refusals.length} refusals of the mesh probe beside the cut-1 probe — a zoom bone, an animation, a weights bone and a --bone pattern the second build lacks — each exit 2, naming the --compare build and its roster, writing nothing`),
      'issue #1357: a compare is one view of two builds, so a name only one of them has is refused naming the one that lacks it — never a picture with half of it framed on nothing',
    );
  }
  control(
    'IN24_BONES_ON_ONE_PIXEL_ARE_ONE_LABEL_AND_THE_LEGEND_KEEPS_EVERY_BONE',
    ['--show', 'names'],
    inspectFoldFaults,
    'knot, knot_a and knot_b, three bones on one origin pixel, are one label "knot +2" whose legend entry lists all three, every one of them drawn in the legend\'s bones, and the label\'s box holds the text\'s ink exactly',
    'issue #1357 (HQ, reading cut 1\'s trailer picture): three names stacked under one origin made the head unreadable; one label per pixel is what a reader can take in, and the legend is where the rest stay',
  );
  control(
    'IN25_A_LABEL_THAT_WOULD_OVERPRINT_ANOTHER_IS_MOVED_WITH_A_LEADER',
    ['--show', 'names'],
    inspectAvoidFaults,
    'near\'s label begins 6 px right of knot\'s on the same row and would overprint it: it is moved, no two labels crowd each other, and a leader joins it to its origin',
    'issue #1357 (HQ): labels of different origins overprinted horizontally on the trailer\'s fringe chains; moving the later one down, in declaration order, is deterministic and keeps every label readable',
  );
  {
    const probes: string[] = [];
    const hidden = viewOf('filter-hide', ['--show', 'bones,names', '--hide-bone', 'knot_*']);
    if (typeof hidden === 'string') probes.push(hidden);
    else probes.push(...inspectFilterFaults(hidden.plate, hidden.legend));
    const only = viewOf('filter-only', ['--show', 'bones', '--bone', 'knot*']);
    if (typeof only === 'string') probes.push(only);
    else {
      const tile = only.legend.tiles[0];
      const drawnNames = (tile?.bones ?? []).filter((b) => b.undrawn === null).map((b) => b.name);
      if (drawnNames.join() !== 'knot,knot_a,knot_b') probes.push(`--bone knot*: drew [${drawnNames.join(', ')}], required [knot, knot_a, knot_b]`);
      const [ax, ay] = meshPixel(0, 0).map(Math.floor);
      if (inkIn(only.plate, { x: ax - 1, y: ay - 1, width: 3, height: 3 }, INSPECT_COLOURS.origin.rgba) !== 0) probes.push('--bone knot*: bone a\'s origin mark is drawn');
      const a = tile?.bones.find((b) => b.name === 'a');
      if (a?.undrawn !== 'not matched by --bone knot*') probes.push(`--bone knot*: a undrawn ${JSON.stringify(a?.undrawn)}`);
    }
    if (built.length === 0) {
      const out = outPng('filter-refused');
      const run = runCli(['inspect', '--candidate', probe.outDir, ...boxFlag, '--bone', 'zz*', '--out', out]);
      const want = `--bone "zz*" matches no bone; the bones are [${INSPECT_MESH_BONES.join(', ')}]`;
      if (run.status !== 2 || !run.stderr.includes(want)) probes.push(`--bone zz*: exit ${String(run.status)}: ${run.stderr.trim().split('\n')[0]}`);
      if (existsSync(out)) probes.push(`--bone zz*: refused and still wrote ${out}`);
    }
    say(
      'IN26_THE_BONE_FILTER_DRAWS_WHAT_ITS_GLOBS_SAY_AND_REFUSES_ONE_THAT_MATCHES_NOTHING',
      held(probes),
      probeDetail(held(probes), probes, "--hide-bone 'knot_*' leaves the two children out by name and knot's label is its own; --bone 'knot*' draws those three and no other mark, the rest undrawn naming the pattern; --bone 'zz*' refused naming the eight bones, exit 2, nothing written"),
      'issue #1357 (HQ): a picture of eighty bones is read a chain at a time; a pattern that matches nothing is a typo, refused with the roster rather than an empty picture',
    );
  }
  {
    const probes = [...built];
    const args = ['--compare', moved.outDir, ...boxFlag, '--show', 'art,weights:b,mesh,hull,slots,bones,names', '--animation', 'swap', '--at', '0,0.5'];
    const runs = built.length === 0 ? ['det2-a', 'det2-b'].map((n) => runCli(['inspect', '--candidate', probe.outDir, ...args, '--out', outPng(n)])) : [];
    const filtered = built.length === 0 ? runCli(['inspect', '--candidate', probe.outDir, ...args, '--hide-bone', 'knot', '--out', outPng('det2-f')]) : null;
    for (const r of [...runs, ...(filtered === null ? [] : [filtered])]) if (r.status !== 0) probes.push(`inspect exited ${String(r.status)}: ${r.stderr.trim().slice(0, 300)}`);
    if (probes.length === 0) {
      for (const ext of ['.png', '.json']) {
        if (!readFileSync(outPng('det2-a').replace('.png', ext)).equals(readFileSync(outPng('det2-b').replace('.png', ext)))) probes.push(`two runs wrote different ${ext} bytes`);
      }
      if (readFileSync(outPng('det2-a')).equals(readFileSync(outPng('det2-f')))) probes.push('--hide-bone knot wrote the same picture, so the comparison above could not tell two pictures apart');
    }
    say(
      'IN27_TWO_RUNS_OF_A_COMPARE_OF_EVERY_NEW_VIEW_WRITE_THE_SAME_BYTES',
      held(probes),
      probeDetail(held(probes), probes, 'two processes over a compare of every cut-2 view at two times: PNG and legend byte-identical; a third with --hide-bone knot differs'),
      'issue #1357: determinism held as A18 holds a build — labels are placed in declaration order, never in an order a map or a hash chooses',
    );
  }

  // IN28–IN35 — the mutants: each planted defect red by name, under the control that exists to see it.
  if (built.length === 0) {
    const box = { kind: 'viewport' as const, x: INSPECT_PROBE.box.x, y: INSPECT_PROBE.box.y, width: INSPECT_PROBE.box.width, height: INSPECT_PROBE.box.height };
    const base = (over: Partial<InspectRequest>): InspectRequest => inspectProbeRequest({ frame: box, ...over });
    const mutants: Array<[string, InspectPlant, Partial<InspectRequest>, (r: ReturnType<typeof inspectCandidate>) => string[], string, string?]> = [
      ['IN28_MESH_EDGES_ONE_PIXEL_OFF_THEIR_VERTICES_ARE_RED', { meshShift: [1, 0] }, { show: ['mesh'] }, (r) => inspectMeshFaults(r.plate, r.legend), 'IN16\'s reading'],
      ['IN29_A_HULL_DRAWN_AS_EVERY_EDGE_IS_RED', { hullAllEdges: true }, { show: ['mesh', 'hull'] }, (r) => inspectHullFaults(r.plate, r.legend), 'IN17\'s reading'],
      ['IN30_THE_WRONG_BONES_WEIGHTS_ARE_RED', { weightsOf: 'b' }, { show: ['weights'], weightsBone: 'a' }, (r) => inspectWeightFaults(r.plate, r.legend), 'IN18\'s reading'],
      ['IN31_SLOTS_NUMBERED_AGAINST_THE_DRAW_ORDER_ARE_RED', { slotsReversed: true }, { show: ['slots'] }, (r) => inspectSlotFaults(r.plate, r.legend, skeletonSlots()), 'IN20\'s reading'],
      ['IN32_A_COMPARE_THAT_DRAWS_THE_FIRST_BUILD_TWICE_IS_RED', { compareFirstTwice: true }, { show: ['bones'] }, (r) => inspectMovedFaults(r.plate, r.legend), 'IN22\'s reading', moved.outDir],
      ['IN33_NAMES_NOT_FOLDED_ON_A_SHARED_PIXEL_ARE_RED', { noFold: true }, { show: ['names'] }, (r) => inspectFoldFaults(r.plate, r.legend), 'IN24\'s reading'],
      ['IN34_LABELS_LEFT_OVERPRINTING_EACH_OTHER_ARE_RED', { noAvoid: true }, { show: ['names'] }, (r) => inspectAvoidFaults(r.plate, r.legend), 'IN25\'s reading'],
      ['IN35_A_BONE_FILTER_IGNORED_IS_RED', { ignoreFilter: true }, { show: ['bones', 'names'], boneFilter: { exclude: ['knot_*'] } }, (r) => inspectFilterFaults(r.plate, r.legend), 'IN26\'s reading'],
    ];
    // The same readings over the same requests with nothing planted are clean — or a red mutant would prove nothing.
    for (const [name, plant, over, read, by, compareDir] of mutants) {
      const clean = read(inspectView2(probe.outDir, base(over), {}, compareDir));
      const planted = read(inspectView2(probe.outDir, base(over), plant, compareDir));
      say(
        name,
        clean.length === 0 && planted.length > 0,
        clean.length > 0 ? `the unplanted run is already red: ${clean[0]}` : planted.length === 0 ? `${JSON.stringify(plant)} planted and ${by} found nothing` : `${JSON.stringify(plant)} planted: ${by} names it — ${planted[0]}; the same request unplanted reads clean`,
        'issue #1357: a control nobody has seen fail is not a control — each defect cut 2 can make is planted in the view and caught by name',
      );
    }
  } else {
    say('IN28_MUTANTS', false, `the mesh probe did not build, so no mutant ran: ${built.join('; ')}`, '');
  }

  // IN36–IN40 — the slot filter (issue #1363): `--overlay-slot` / `--hide-overlay-slot` over the per-slot views.
  {
    const patched = writeInspectMeshProbe(INSPECT_MESH_PROBE.idle.y, true);
    const prereq = [...built, ...patched.built];
    const slotsOf = (dir: string): string[] => (JSON.parse(readFileSync(join(dir, 'skeleton.json'), 'utf8')) as { slots: Array<{ name: string }> }).slots.map((s) => s.name);
    const viewP = (name: string, args: string[]): { plate: Plate; legend: InspectLegend; stdout: string } | string => {
      if (prereq.length > 0) return prereq.join('; ');
      const run = runCli(['inspect', '--candidate', patched.outDir, ...boxFlag, ...args, '--out', outPng(name)]);
      if (run.status !== 0) return `inspect ${args.join(' ')} exited ${String(run.status)}: ${run.stderr.trim().slice(0, 300)}`;
      return { plate: readPlate(outPng(name)), legend: legendOf(outPng(name)), stdout: run.stdout };
    };
    const mesh = INSPECT_COLOURS.mesh.rgba;
    const pixelAt = (p: [number, number]): [number, number] => {
      const [x, y] = meshPixel(...p);
      return [Math.floor(x), Math.floor(y)];
    };
    {
      const probes: string[] = [];
      let counts = '';
      const alone = viewOf('sf-alone', ['--show', 'mesh']);
      const full = viewP('sf-full', ['--show', 'mesh']);
      const kept = viewP('sf-keep', ['--show', 'mesh', '--overlay-slot', 'strip']);
      for (const v of [alone, full, kept]) if (typeof v === 'string') probes.push(v);
      if (typeof alone !== 'string' && typeof full !== 'string' && typeof kept !== 'string') {
        probes.push(...inspectSlotFilterFaults(kept.plate, kept.legend, alone));
        const fullInk = inkSet(full.plate, mesh).size;
        const keptInk = inkSet(kept.plate, mesh).size;
        counts = `${keptInk} of the unfiltered ${fullInk}`;
        if (fullInk <= keptInk) probes.push(`the unfiltered picture draws ${fullInk} mesh-colour pixels, the filtered ${keptInk} — the patch drew nothing to leave out`);
        if (full.legend.slotFilter !== undefined) probes.push('the unfiltered legend states a slotFilter');
      }
      // weights: the tag is a region on b, painted for b unfiltered; the filter keeping the strip leaves it unpainted.
      const [tx, ty] = pixelAt([20, INSPECT_MESH_PROBE.tagY]);
      const heatAll = viewP('sf-heat-all', ['--show', 'weights:b']);
      const heatKept = viewP('sf-heat-keep', ['--show', 'weights:b', '--overlay-slot', 'strip']);
      if (typeof heatAll === 'string') probes.push(heatAll);
      else if (heatAll.plate.get(tx, ty).join() === BACKGROUND.join()) probes.push('weights:b unfiltered leaves the tag unpainted, so its absence below would prove nothing');
      if (typeof heatKept === 'string') probes.push(heatKept);
      else {
        if (heatKept.plate.get(tx, ty).join() !== BACKGROUND.join()) probes.push(`weights:b --overlay-slot strip paints the tag at (${tx}, ${ty})`);
        if ((heatKept.legend.tiles[0]?.meshes ?? []).map((m) => m.slot).join() !== 'strip') probes.push('weights:b --overlay-slot strip: meshes[] is not [strip]');
      }
      // slots: a glob, and a kept slot keeps its place in the whole draw order.
      const numbered = viewP('sf-slots', ['--show', 'slots', '--overlay-slot', 'pa*']);
      if (typeof numbered === 'string') probes.push(numbered);
      else {
        const place = slotsOf(patched.outDir).indexOf('patch');
        const slots = numbered.legend.tiles[0]?.slots ?? [];
        if (slots.length !== 1 || slots[0].slot !== 'patch' || slots[0].order !== place) probes.push(`--overlay-slot pa*: slots[] ${JSON.stringify(slots.map((s) => [s.slot, s.order]))}, required [["patch",${place}]]`);
        else {
          const ink = inkSet(numbered.plate, INSPECT_COLOURS.slot.rgba).size;
          const want = glyphInk(String(place));
          if (inkIn(numbered.plate, slots[0].box, INSPECT_COLOURS.slot.rgba) !== want || ink !== want) probes.push(`--overlay-slot pa*: ${ink} slot-colour pixels in the picture, the one number "${place}" in its box is ${want}`);
        }
      }
      say(
        'IN36_THE_SLOT_FILTER_DRAWS_ONLY_THE_SLOTS_ITS_GLOBS_KEEP',
        held(probes),
        probeDetail(held(probes), probes, `--show mesh --overlay-slot strip over the probe with a patch crossing the strip: meshes[] is [strip], that entry is the strip of the probe without the patch, and the mesh-colour pixels are exactly that probe's, pixel for pixel (${counts}); weights:b leaves unpainted the tag region it paints unfiltered; --overlay-slot 'pa*' numbers the patch alone, at its place in the whole draw order; slotFilter states the patterns`),
        'issue #1363: where slots stack, "does this part\'s edge follow that bone" has no pixel to read until the part is drawn alone — and the art stays whole, being what the edge is read against',
      );
    }
    {
      const probes: string[] = [];
      const full = viewP('sf-full2', ['--show', 'mesh']);
      const kept = viewP('sf-keep2', ['--show', 'mesh', '--overlay-slot', 'strip']);
      const hidden = viewP('sf-hide', ['--show', 'mesh', '--hide-overlay-slot', 'strip']);
      const both = viewP('sf-both', ['--show', 'mesh', '--overlay-slot', '*', '--hide-overlay-slot', 'strip']);
      for (const v of [full, kept, hidden, both]) if (typeof v === 'string') probes.push(v);
      if (typeof full !== 'string' && typeof kept !== 'string' && typeof hidden !== 'string' && typeof both !== 'string') {
        const listed = (hidden.legend.tiles[0]?.meshes ?? []).map((m) => m.slot);
        const others = slotsOf(patched.outDir).filter((s) => s !== 'strip');
        if (listed.join() !== others.join()) probes.push(`legend: meshes[] lists [${listed.join(', ')}], the complement of strip is [${others.join(', ')}]`);
        if (JSON.stringify(hidden.legend.slotFilter) !== JSON.stringify({ include: null, exclude: ['strip'] })) probes.push(`legend: slotFilter ${JSON.stringify(hidden.legend.slotFilter)}`);
        for (const [v, p] of INSPECT_MESH_PROBE.strip.entries()) {
          const [x, y] = pixelAt(p);
          if (hidden.plate.get(x, y).join() === mesh.join()) probes.push(`picture: strip vertex ${v}'s pixel (${x}, ${y}) is in the mesh colour with the strip hidden`);
        }
        for (const [v, p] of INSPECT_MESH_PROBE.patch.entries()) {
          const [x, y] = pixelAt(p);
          if (hidden.plate.get(x, y).join() !== mesh.join()) probes.push(`picture: patch vertex ${v}'s pixel (${x}, ${y}) is not in the mesh colour`);
        }
        const all = inkSet(full.plate, mesh);
        const union = new Set([...inkSet(kept.plate, mesh), ...inkSet(hidden.plate, mesh)]);
        const off = [...all].filter((k) => !union.has(k)).length + [...union].filter((k) => !all.has(k)).length;
        if (off !== 0) probes.push(`picture: the kept and the hidden pictures' mesh pixels together differ from the unfiltered picture's in ${off} pixel(s)`);
        if (!readFileSync(outPng('sf-hide')).equals(readFileSync(outPng('sf-both')))) probes.push("--overlay-slot '*' --hide-overlay-slot strip wrote a different picture from --hide-overlay-slot strip");
      }
      say(
        'IN37_THE_HIDDEN_SLOTS_ARE_THE_COMPLEMENT',
        held(probes),
        probeDetail(held(probes), probes, "--hide-overlay-slot strip lists every other slot, draws no strip vertex and every patch vertex; the kept and the hidden pictures' mesh pixels together are the unfiltered picture's exactly; --overlay-slot '*' before it draws the same bytes"),
        'issue #1363: the two flags are one statement each way round, so each draws what the other leaves out and nothing else',
      );
    }
    {
      const probes: string[] = [...prereq, ...cut1.built];
      if (probes.length === 0) {
        const slots = slotsOf(patched.outDir).join(', ');
        const refusals: Array<[string[], string]> = [
          [['--overlay-slot', 'zz*'], `--overlay-slot "zz*" matches no slot; the slots are [${slots}]`],
          [['--hide-overlay-slot', 'strip,neck'], `--hide-overlay-slot "neck" matches no slot; the slots are [${slots}]`],
          [['--overlay-slot', 'strip,'], '--overlay-slot "strip,": an empty pattern'],
          [['--overlay-slot', 'strip', '--compare', cut1.outDir], `the --compare build: --overlay-slot "strip" matches no slot; the slots are [${slotsOf(cut1.outDir).join(', ')}]`],
        ];
        for (const [i, [args, want]] of refusals.entries()) {
          const out = outPng(`sf-refused-${i}`);
          const run = runCli(['inspect', '--candidate', patched.outDir, ...boxFlag, '--show', 'mesh', ...args, '--out', out]);
          if (run.status !== 2 || !run.stderr.includes(want)) probes.push(`${args.join(' ')}: exit ${String(run.status)}, wanted "${want}" in: ${run.stderr.trim().split('\n')[0]}`);
          if (existsSync(out)) probes.push(`${args.join(' ')}: refused and still wrote ${out}`);
        }
      }
      say(
        'IN38_A_SLOT_PATTERN_THAT_MATCHES_NOTHING_IS_REFUSED_NAMING_THE_SLOTS',
        held(probes),
        probeDetail(held(probes), probes, '--overlay-slot zz*, --hide-overlay-slot strip,neck (the one pattern of two that misses), an empty pattern, and a pattern the --compare build lacks: each exit 2, the miss named with the slots there are (the second build\'s under "the --compare build:"), nothing written'),
        'issue #1363: a slot pattern that matches nothing is a typo; refused with the roster, rather than a picture with nothing drawn on it that reads as "this part has no mesh"',
      );
    }
    {
      // ⚠️ What this holds: with no slot flag the views are what a filter keeping every slot draws, and the legend
      // gains no field. The picture cut 2 wrote BEFORE this change is not in this tree to compare against; that half
      // was measured by hand at the landing (the PR carries it), and IN27 holds the no-flag run to itself across processes.
      const probes = [...prereq];
      const args = ['--compare', moved.outDir, ...boxFlag, '--show', 'art,weights:b,mesh,hull,slots,bones,names', '--animation', 'swap', '--at', '0,0.5'];
      if (probes.length === 0) {
        const plain = runCli(['inspect', '--candidate', patched.outDir, ...args, '--out', outPng('sf-plain')]);
        const every = runCli(['inspect', '--candidate', patched.outDir, ...args, '--overlay-slot', '*', '--out', outPng('sf-every')]);
        for (const r of [plain, every]) if (r.status !== 0) probes.push(`inspect exited ${String(r.status)}: ${r.stderr.trim().slice(0, 300)}`);
        if (probes.length === 0) {
          if (!readFileSync(outPng('sf-plain')).equals(readFileSync(outPng('sf-every')))) probes.push("--overlay-slot '*' wrote a different PNG from no slot flag");
          const a = legendOf(outPng('sf-plain'));
          const b = legendOf(outPng('sf-every'));
          if ('slotFilter' in a) probes.push('the legend with no slot flag states a slotFilter');
          if (JSON.stringify(b.slotFilter) !== JSON.stringify({ include: ['*'], exclude: null })) probes.push(`--overlay-slot '*': slotFilter ${JSON.stringify(b.slotFilter)}`);
          delete b.slotFilter;
          if (legendText(a) !== legendText(b)) probes.push("--overlay-slot '*' wrote a legend that differs from no slot flag's beyond slotFilter");
        }
      }
      say(
        'IN39_NO_SLOT_FLAG_DRAWS_WHAT_A_FILTER_KEEPING_EVERY_SLOT_DRAWS',
        held(probes),
        probeDetail(held(probes), probes, "a compare of every per-slot view at two times over the patch probe, with no slot flag and with --overlay-slot '*': one PNG byte for byte, one legend once slotFilter is set aside, and no slotFilter field without the flag"),
        'issue #1363: the filter is opt-in — a run that names none draws what a filter keeping everything draws, and states no filter',
      );
    }
    if (prereq.length === 0) {
      const box = { kind: 'viewport' as const, x: INSPECT_PROBE.box.x, y: INSPECT_PROBE.box.y, width: INSPECT_PROBE.box.width, height: INSPECT_PROBE.box.height };
      const request = inspectProbeRequest({ frame: box, show: ['mesh'], slotFilter: { include: ['strip'] } });
      const alone = inspectView2(probe.outDir, inspectProbeRequest({ frame: box, show: ['mesh'] }));
      const unplanted = inspectView2(patched.outDir, request);
      const clean = inspectSlotFilterFaults(unplanted.plate, unplanted.legend, alone);
      const plantedView = inspectView2(patched.outDir, request, { ignoreSlotFilter: true });
      const planted = inspectSlotFilterFaults(plantedView.plate, plantedView.legend, alone);
      say(
        'IN40_A_SLOT_FILTER_IGNORED_IS_RED',
        clean.length === 0 && planted.length > 0,
        clean.length > 0 ? `the unplanted run is already red: ${clean[0]}` : planted.length === 0 ? '{"ignoreSlotFilter":true} planted and IN36\'s reading found nothing' : `{"ignoreSlotFilter":true} planted: IN36's reading names it — ${planted[0]}; the same request unplanted reads clean`,
        'issue #1363: a control nobody has seen fail is not a control — a filter that checks its patterns and then draws every slot anyway is planted and caught by name',
      );
    } else {
      say('IN40_A_SLOT_FILTER_IGNORED_IS_RED', false, `a probe did not build, so the mutant did not run: ${prereq.join('; ')}`, '');
    }
    // IN41–IN48 — density (issue #1371): a measurement read against probes whose ratio is known by construction.
    {
      const dense = writeInspectDensityProbe();
      const flat = writeInspectDensityProbe(true);
      const densePre = [...dense.built];
      const viewD = (dir: string, pre: string[], name: string, args: string[]): { plate: Plate; legend: InspectLegend; stdout: string } | string => {
        if (pre.length > 0) return pre.join('; ');
        const run = runCli(['inspect', '--candidate', dir, ...boxFlag, ...args, '--out', outPng(name)]);
        if (run.status !== 0) return `inspect ${args.join(' ')} exited ${String(run.status)}: ${run.stderr.trim().slice(0, 300)}`;
        return { plate: readPlate(outPng(name)), legend: legendOf(outPng(name)), stdout: run.stdout };
      };
      const want = densityProbeExpected();
      {
        const got = viewD(dense.outDir, densePre, 'dn-probe', ['--show', 'density']);
        const probes = typeof got === 'string' ? [got] : inspectDensityFaults(got.plate, got.legend);
        say(
          'IN41_A_PARTS_DENSITY_IS_ITS_TRIANGLES_OVER_ITS_POSED_AREA_AGAINST_THE_FIGURES',
          held(probes),
          probeDetail(held(probes), probes, `--show density over two meshes of chosen geometry: the figure 9 triangles over ${want.p + want.q} world units²; p, 8 triangles over ${want.p}, reads ${want.ratioP} and q, 1 over ${want.q} (its box ${2 * want.q}), reads ${want.ratioQ} — each the probe's numbers within its float noise; p weighted to [p, q], q unweighted to its slot's [q]; each part painted the stops' log2 colour at its ratio, p's on every one of the pixel centres its square holds and nowhere else`),
          'issue #1371: whether the triangles are where the motion is cannot be read off a count — a part\'s density against the figure\'s is the relative number an author asks for',
        );
      }
      {
        const probes: string[] = [];
        const got = viewOf('dn-region', ['--show', 'density']);
        if (typeof got === 'string') probes.push(got);
        else {
          const marker = readPlate(join(probe.work, 'marker.png'));
          const { strip } = INSPECT_MESH_PROBE;
          const stripArea = (Math.max(...strip.map((v) => v[0])) - Math.min(...strip.map((v) => v[0]))) * (Math.max(...strip.map((v) => v[1])) - Math.min(...strip.map((v) => v[1])));
          const tagArea = marker.width * marker.height;
          const d = got.legend.tiles[0]?.density;
          const tag = d?.slots.find((r) => r.slot === 'tag');
          const st = d?.slots.find((r) => r.slot === 'strip');
          const figure = (4 + 2) / (stripArea + tagArea);
          if (d === undefined || tag === undefined || st === undefined) probes.push('legend: no density row for the strip or the tag');
          else {
            if (tag.kind !== 'region' || tag.vertices !== 4 || tag.triangles !== 2 || tag.hull !== null) probes.push(`legend: the tag is ${tag.kind} ${tag.vertices}v ${tag.triangles}t hull ${String(tag.hull)}, required region 4v 2t hull null`);
            if (offBy(tag.area, tagArea)) probes.push(`legend: the tag's area ${tag.area}, its quad is ${marker.width} x ${marker.height} = ${tagArea}`);
            if (tag.boneNames.join() !== 'b') probes.push(`legend: the tag is weighted to [${tag.boneNames.join(', ')}], a region moves whole with its slot's [b]`);
            if (offBy(st.area, stripArea) || st.boneNames.join() !== 'a,b') probes.push(`legend: the strip's area ${st.area} on [${st.boneNames.join(', ')}], required ${stripArea} on [a, b]`);
            if (d.figure.triangles !== 6 || offBy(d.figure.area, stripArea + tagArea)) probes.push(`legend: figure ${d.figure.triangles} over ${d.figure.area}, required 6 over ${stripArea + tagArea}`);
            if (offBy(tag.ratio, 2 / tagArea / figure)) probes.push(`legend: the tag's ratio ${String(tag.ratio)}, required ${2 / tagArea / figure}`);
            if (offBy(st.ratio, 4 / stripArea / figure)) probes.push(`legend: the strip's ratio ${String(st.ratio)}, required ${4 / stripArea / figure}`);
          }
        }
        say(
          'IN42_A_REGION_IS_TWO_TRIANGLES_OVER_ITS_QUAD',
          held(probes),
          probeDetail(held(probes), probes, "--show density over the mesh probe: the tag region reads 4 vertices, 2 triangles, no hull, an area of its image's width x height and its slot's one bone; the strip its 40 x 10; the figure 6 triangles over their sum, each ratio from those numbers"),
          'issue #1371: a region draws two triangles like any mesh, so it is in the figure as two triangles over its quad — leaving it out would make every mesh look sparser than the art it sits among',
        );
      }
      {
        const probes: string[] = [];
        const all = viewP('dn-all', ['--show', 'density']);
        const kept = viewP('dn-keep', ['--show', 'density', '--overlay-slot', 'strip']);
        for (const v of [all, kept]) if (typeof v === 'string') probes.push(v);
        if (typeof all !== 'string' && typeof kept !== 'string') probes.push(...inspectDensityFilterFaults(kept, all));
        say(
          'IN43_THE_SLOT_FILTER_PICKS_THE_ROWS_AND_NEVER_THE_FIGURE',
          held(probes),
          probeDetail(held(probes), probes, '--show density --overlay-slot strip over the patch probe: the figure is the unfiltered one over all 3 slots, byte for byte, the rows are [strip] with the unfiltered strip row, and the tag the unfiltered run paints is left unpainted'),
          'issue #1371: the ratio is against the figure — a filter that shrank the figure to what it draws would make a part read as 1x of itself',
        );
      }
      {
        const probes: string[] = [];
        const views = 'art,mesh,hull,slots,bones,names';
        const plain = viewOf('dn-plain', ['--show', views]);
        const withD = viewOf('dn-with', ['--show', `art,density,${views.slice('art,'.length)}`]);
        for (const v of [plain, withD]) if (typeof v === 'string') probes.push(v);
        let changed = 0;
        if (typeof plain !== 'string' && typeof withD !== 'string') {
          if ('density' in plain.legend || (plain.legend.tiles[0] !== undefined && 'density' in plain.legend.tiles[0])) probes.push('the legend with no density word states a density');
          if (plain.stdout.includes('density')) probes.push('the run with no density word prints a density line');
          const a = JSON.parse(legendText(plain.legend)) as InspectLegend;
          const b = JSON.parse(legendText(withD.legend)) as InspectLegend;
          delete b.density;
          for (const t of b.tiles) delete t.density;
          b.show = b.show.filter((w) => w !== 'density');
          if (legendText(a) !== legendText(b)) probes.push('the legend with density differs from the one without beyond show and density');
          const painted = new Set((withD.legend.tiles[0]?.density?.slots ?? []).map((r) => (r.rgba ?? []).join()));
          for (let y = 0; y < plain.plate.height; y++) {
            for (let x = 0; x < plain.plate.width; x++) {
              if (plain.plate.get(x, y).join() === withD.plate.get(x, y).join()) continue;
              changed++;
              if (!painted.has(withD.plate.get(x, y).join()) && probes.length < 8) probes.push(`picture: (${x}, ${y}) differs and holds ${withD.plate.get(x, y).join(',')}, no part's density colour`);
            }
          }
          if (changed === 0) probes.push('density changed no pixel, so nothing here shows it leaves the rest alone');
        }
        say(
          'IN44_DENSITY_ADDS_ITS_FILL_AND_ITS_ROWS_AND_MOVES_NOTHING_ELSE',
          held(probes),
          probeDetail(held(probes), probes, `every existing per-slot and bone view over the mesh probe, with and without density: no density field or line without the word; the legends equal once show and density are set aside; the ${changed} pixels that differ each hold a part's density colour`),
          'issue #1371: the view is opt-in — a picture that does not ask for it is the picture it was (the bytes before this change were measured by hand at the landing; the tree does not hold them)',
        );
      }
      {
        const probes: string[] = [];
        const got = viewD(flat.outDir, flat.built, 'dn-flat', ['--show', 'density']);
        if (typeof got === 'string') probes.push(got);
        else {
          const d = got.legend.tiles[0]?.density;
          const row = d?.slots.find((r) => r.slot === 'flat');
          if (d === undefined || row === undefined) probes.push('legend: no row for the flat slot');
          else {
            if (row.area !== 0 || row.trianglesPerArea !== null || row.ratio !== null || row.rgba !== null || row.why === null) probes.push(`legend: the flat row ${JSON.stringify({ area: row.area, trianglesPerArea: row.trianglesPerArea, ratio: row.ratio, rgba: row.rgba, why: row.why })}, required area 0, nulls and a why`);
            if (d.figure.triangles !== 11 || offBy(d.figure.area, want.p + want.q)) probes.push(`legend: figure ${d.figure.triangles} over ${d.figure.area}, required 11 (the flat region's 2 counted) over ${want.p + want.q}`);
            if (!got.stdout.includes('density: no ratio for "flat"')) probes.push('the run does not say the flat slot has no ratio');
          }
        }
        say(
          'IN45_A_PART_WITH_NO_AREA_HAS_NO_RATIO_AND_SAYS_WHY',
          held(probes),
          probeDetail(held(probes), probes, 'a region on a bone scaled to 0 on x: area 0, triangles per area and ratio null with why, unpainted, said on a line of its own; its 2 triangles still in the figure, which covers no more area'),
          'issue #1371: a density over no area is not a number, and the compiler never invents one — the slot says why rather than reading as infinitely dense or as 0',
        );
      }
      // IN46–IN49 — the mutants, each red by name under the reading that exists to see it.
      if (densePre.length === 0 && prereq.length === 0) {
        const box = { kind: 'viewport' as const, x: INSPECT_PROBE.box.x, y: INSPECT_PROBE.box.y, width: INSPECT_PROBE.box.width, height: INSPECT_PROBE.box.height };
        const req = (over: Partial<InspectRequest>): InspectRequest => inspectProbeRequest({ frame: box, show: ['density'], ...over });
        const allView = inspectView2(patched.outDir, req({}));
        const mutants: Array<[string, InspectPlant, (plant: InspectPlant) => string[], string]> = [
          ['IN46_AREA_TAKEN_AS_THE_BOX_IS_RED', { densityAreaOfBox: true }, (pl) => { const r = inspectView2(dense.outDir, req({}), pl); return inspectDensityFaults(r.plate, r.legend); }, "IN41's reading"],
          ['IN47_A_RATIO_UPSIDE_DOWN_IS_RED', { densityRatioInverted: true }, (pl) => { const r = inspectView2(dense.outDir, req({}), pl); return inspectDensityFaults(r.plate, r.legend); }, "IN41's reading"],
          ['IN48_A_LINEAR_RAMP_WHERE_LOG_IS_STATED_IS_RED', { densityLinearRamp: true }, (pl) => { const r = inspectView2(dense.outDir, req({}), pl); return inspectDensityFaults(r.plate, r.legend); }, "IN41's reading"],
          ['IN49_TOTALS_OVER_THE_FILTERED_SLOTS_ONLY_ARE_RED', { densityTotalsFiltered: true }, (pl) => inspectDensityFilterFaults(inspectView2(patched.outDir, req({ slotFilter: { include: ['strip'] } }), pl), allView), "IN43's reading"],
        ];
        for (const [name, plant, read, by] of mutants) {
          const clean = read({});
          const planted = read(plant);
          say(
            name,
            clean.length === 0 && planted.length > 0,
            clean.length > 0 ? `the unplanted run is already red: ${clean[0]}` : planted.length === 0 ? `${JSON.stringify(plant)} planted and ${by} found nothing` : `${JSON.stringify(plant)} planted: ${by} names it — ${planted[0]}; the same request unplanted reads clean`,
            'issue #1371: a control nobody has seen fail is not a control — each way the density can be wrong is planted and caught by name',
          );
        }
      } else {
        say('IN46_MUTANTS', false, `a probe did not build, so no mutant ran: ${[...densePre, ...prereq].join('; ')}`, '');
      }
      rmSync(dense.work, { recursive: true, force: true });
      rmSync(flat.work, { recursive: true, force: true });
    }
    rmSync(patched.work, { recursive: true, force: true });
  }
  rmSync(probe.work, { recursive: true, force: true });
  rmSync(moved.work, { recursive: true, force: true });
  return bad;
}
