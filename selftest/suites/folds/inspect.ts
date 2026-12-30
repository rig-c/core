import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { type MeshFolds } from '../../../src/folds.ts';
import { FOLD_COLOUR, InspectError, type InspectRequest, inspectCandidate } from '../../../src/inspect.ts';
import { GEOMETRY_FILE, type GeometryFile } from '../../../src/render.ts';
import { probeDetail } from '../../support/report.ts';
import { runCli } from '../../support/run-cli.ts';
import { inspectBuildView } from '../inspect.ts';
import { FOLD_PROBE, foldProbeS, foldProbeTriangle0, foldProbeSheetAreas } from './probe.ts';
import { readFoldProbe } from './readings.ts';

/**
 * How near a posed number has to come to the probe's formula: a millionth of
 * the probe's side. The core poses the setup pose through its bones' transforms,
 * and the fold probe's rest table comes back off whole numbers by ~2e-8 of the
 * side (the probe's v2 posed at x = 19.99999953) — the formula is exact and the
 * pose is not, so the reading is held to the formula within this and to the
 * posed doubles exactly.
 */
const FOLD_PROBE_TOLERANCE = FOLD_PROBE.side * 1e-6;

/** The bounds of some points, `[minX, minY, maxX, maxY]`. */
function boxOf(points: ReadonlyArray<[number, number]>): [number, number, number, number] {
  return [Math.min(...points.map((p) => p[0])), Math.min(...points.map((p) => p[1])), Math.max(...points.map((p) => p[0])), Math.max(...points.map((p) => p[1]))];
}

/**
 * FO10's reading: every folded frame of `sheet` states triangle 0's box — the
 * same doubles as the vertices `geometry.json` holds for that frame, and the
 * probe's formula to `FOLD_PROBE_TOLERANCE` — and its setup-pose area and share.
 */
function foldExtentFaults(meshes: readonly MeshFolds[], geometry: GeometryFile | null, fps: number): string[] {
  const sheet = meshes.find((m) => m.slot === 'sheet');
  if (sheet === undefined) return ['the reading lists no mesh "sheet"'];
  const faults: string[] = [];
  const { folded: area, mesh } = foldProbeSheetAreas();
  const near = (got: number, required: number, scale: number): boolean => Math.abs(got - required) <= FOLD_PROBE_TOLERANCE * scale;
  if (!near(sheet.area, mesh, FOLD_PROBE.side)) faults.push(`"sheet" area ${sheet.area}, required its setup-pose area ${mesh}`);
  if (sheet.frames.length === 0) faults.push('"sheet" folds on no frame — nothing to read a box from');
  const rest = geometry?.rest.find((r) => r.slot === 'sheet');
  for (const f of sheet.frames) {
    const formula = boxOf(foldProbeTriangle0(f.index / fps));
    if (f.box.some((g, i) => !near(g, formula[i], 1))) faults.push(`"sheet" frame ${f.index} box ${JSON.stringify(f.box)}, the probe's numbers put triangle 0 in ${JSON.stringify(formula)}`);
    const posed = geometry?.frames[f.index]?.attachments?.find((a) => a.slot === 'sheet')?.vertices;
    if (rest !== undefined && posed !== undefined) {
      const exact = boxOf(
        [0, 1, 2].map((k): [number, number] => {
          const v = rest.triangles[k];
          return [posed[2 * v], posed[2 * v + 1]];
        }),
      );
      if (JSON.stringify(f.box) !== JSON.stringify(exact)) faults.push(`"sheet" frame ${f.index} box ${JSON.stringify(f.box)} is not the bounds of triangle 0's posed vertices ${JSON.stringify(exact)}`);
    }
    if (!near(f.area, area, FOLD_PROBE.side) || !near(f.share, area / mesh, 1 / FOLD_PROBE.side)) faults.push(`"sheet" frame ${f.index} area ${f.area} share ${f.share}, required triangle 0's setup-pose area ${area} and ${area}/${mesh}`);
  }
  if (sheet.worst !== null && JSON.stringify(sheet.worst) !== JSON.stringify(sheet.frames.find((f) => f.index === sheet.worst?.index))) faults.push('"sheet" worst does not carry its frame\'s box and area');
  return faults;
}

export function runInspectControls(reading: ReturnType<typeof readFoldProbe>, say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  const { fps, probe, pre, bendFile, lines, geometryFile, fromGeometry, want } = reading;
  // FO08 — inspect --show folds fills the folded triangle at the pose drawn and lists it; FO09 — filling every triangle is red.
  {
    // The first folded frame: there triangle 0 is a sliver beside triangle 1, so both centres are read.
    const at = want[0];
    const box = { kind: 'viewport' as const, x: -10, y: FOLD_PROBE.oddY - 10, width: 4 * FOLD_PROBE.side, height: 4 * FOLD_PROBE.side };
    const request = (time: number): InspectRequest => ({
      show: ['folds'],
      dim: false,
      animation: 'bend',
      times: [time],
      fps,
      skin: undefined,
      frame: box,
      maxSide: 4 * FOLD_PROBE.side * 4,
    });
    const viewFaults = (view: ReturnType<typeof inspectCandidate>, folds: boolean): string[] => {
      const faults: string[] = [];
      const tile = view.legend.tiles[0];
      const entries = tile?.folds ?? [];
      const sheet = entries.find((e) => e.slot === 'sheet');
      const odd = entries.find((e) => e.slot === 'odd');
      if (folds && JSON.stringify(sheet?.folded) !== '[0]') faults.push(`legend: "sheet" folded ${JSON.stringify(sheet?.folded)} at frame ${tile?.frame}, required [0]`);
      if (!folds && sheet !== undefined) faults.push(`legend: "sheet" listed at frame ${tile?.frame}, where nothing of it is folded`);
      if (JSON.stringify(odd === undefined ? null : { folded: odd.folded, degenerate: odd.degenerate, inverted: odd.inverted }) !== JSON.stringify({ folded: [], degenerate: [3], inverted: [2] })) faults.push(`legend: "odd" ${JSON.stringify(odd)}, required folded [] degenerate [3] inverted [2]`);
      if (entries.some((e) => e.slot === 'still')) faults.push('legend: "still" listed, which never folds');
      if (JSON.stringify(view.legend.folds?.rgba) !== JSON.stringify(FOLD_COLOUR.rgba)) faults.push(`legend: folds.rgba ${JSON.stringify(view.legend.folds?.rgba)}, required ${JSON.stringify(FOLD_COLOUR.rgba)}`);
      // Pixels at each sheet triangle's centroid, posed from the probe's numbers and projected through the legend's own transform.
      if (tile !== undefined) {
        const s = foldProbeS(tile.time);
        const { side, lift } = FOLD_PROBE;
        const v: Array<[number, number]> = [[0, 0], [side + lift.x * s, lift.y * s], [side, side], [-side, side]];
        const centre = (ids: number[]): [number, number] => [ids.reduce((n, i) => n + v[i][0], 0) / 3, ids.reduce((n, i) => n + v[i][1], 0) / 3];
        const { minX, maxY, scale, x0, y0 } = tile.transform;
        const colourAt = ([wx, wy]: [number, number]): string => view.plate.get(Math.floor(x0 + (wx - minX) * scale), Math.floor(y0 + (maxY - wy) * scale)).join();
        const red = FOLD_COLOUR.rgba.join();
        if ((colourAt(centre([0, 1, 2])) === red) !== folds) faults.push(`picture: triangle 0's centre is ${colourAt(centre([0, 1, 2]))} at frame ${tile.frame}, ${folds ? 'required' : 'and must not be'} ${red}`);
        // Triangle 1's centre is read only where the folded triangle 0 does not lie over it — at the deepest bend it does.
        const [cx, cy] = centre([0, 2, 3]);
        const side3 = (p: [number, number], q: [number, number]): number => (q[0] - p[0]) * (cy - p[1]) - (q[1] - p[1]) * (cx - p[0]);
        const signs = [side3(v[0], v[1]), side3(v[1], v[2]), side3(v[2], v[0])];
        const underZero = signs.every((n) => n > 0) || signs.every((n) => n < 0);
        if (underZero && folds) faults.push(`probe: at frame ${tile.frame} the folded triangle 0 lies over triangle 1's centre, so the frame cannot show triangle 1 left unfilled`);
        if (!underZero && colourAt([cx, cy]) === red) faults.push(`picture: triangle 1's centre is filled at frame ${tile.frame}, which is never folded`);
      }
      return faults;
    };
    const probes = [...pre];
    let clean: string[] = [];
    let planted: string[] = [];
    if (pre.length === 0) {
      probes.push(...viewFaults(inspectBuildView(probe.outDir, request(at / fps)), true));
      probes.push(...viewFaults(inspectBuildView(probe.outDir, request(0)), false));
      const run = runCli(['inspect', '--candidate', probe.outDir, '--show', 'art', '--max', '64', '--out', join(probe.work, 'no-folds.png')]);
      const legend = run.status === 0 ? readFileSync(join(probe.work, 'no-folds.json'), 'utf8') : '';
      if (run.status !== 0) probes.push(`inspect --show art exited ${String(run.status)}`);
      else if (legend.includes('"folds"') || legend.includes(String(FOLD_COLOUR.rgba))) probes.push('the legend with no folds word states folds');
      clean = viewFaults(inspectBuildView(probe.outDir, request(0)), false);
      planted = viewFaults(inspectBuildView(probe.outDir, request(0), { foldsFillAll: true }), false);
    }
    const ok = probes.length === 0;
    say(
      'FO08_INSPECT_FILLS_THE_FOLDED_TRIANGLE_AT_THE_POSE_DRAWN_AND_LISTS_IT',
      ok,
      probeDetail(ok, probes, `--show folds at frame ${at}: "sheet" triangle 0 listed and its centre filled ${FOLD_COLOUR.rgba.join(',')}, triangle 1 not; at frame 0 neither, and "sheet" not listed; "odd"'s setup faults listed at both, "still" at neither; a legend without the word states no folds`),
      'issue #1383: the picture is where an agent looks at a fold, and it must name the triangles render --folds names',
    );
    say(
      'FO09_A_FOLDS_VIEW_THAT_FILLS_EVERY_TRIANGLE_IS_RED',
      pre.length === 0 && clean.length === 0 && planted.length > 0,
      pre.length > 0 ? `the probe did not build: ${pre[0]}` : clean.length > 0 ? `the unplanted view is already red: ${clean[0]}` : planted.length === 0 ? '{"foldsFillAll":true} planted and FO08\'s reading found nothing' : `{"foldsFillAll":true} planted: FO08's reading names it — ${planted[0]}; unplanted it reads clean`,
      'issue #1383: a fill that does not depend on the reading would pass a legend-only control',
    );
  }

  // FO10 — every folded frame says where (the folded triangle's posed box) and how big (its setup-pose area and share).
  const extentFaults = (meshes: readonly MeshFolds[]): string[] => foldExtentFaults(meshes, geometryFile, fps);
  {
    const probes = [...pre];
    if (bendFile !== null) {
      probes.push(...extentFaults(bendFile.meshes));
      const line = lines.find((l) => l.includes('folds    "bend": mesh "sheet"'));
      // The worst frame is the first folded one. Its printed box is rounded outward to hundredths: it has to hold the
      // exact box the file states and be no more than a hundredth wider on any side.
      const exact = bendFile.meshes.find((m) => m.slot === 'sheet')?.worst?.box ?? null;
      const { folded: area, mesh } = foldProbeSheetAreas();
      const tail = `setup-pose area ${area.toFixed(2)} units² = ${((100 * area) / mesh).toPrecision(3)}% of the mesh's`;
      const printed = /\[0\] in world box x \[(-?[\d.]+), (-?[\d.]+)\] y \[(-?[\d.]+), (-?[\d.]+)\] \([\d.]+ × [\d.]+\), (.*?);/.exec(line ?? '');
      if (line === undefined) probes.push('render --folds printed no folds line for "bend" mesh "sheet"');
      else if (printed === null || exact === null) probes.push(`the line ${JSON.stringify(line.trim())} states no world box after the worst frame's triangles`);
      else {
        const [px0, px1, py0, py1] = printed.slice(1, 5).map(Number);
        const holds = px0 <= exact[0] && py0 <= exact[1] && px1 >= exact[2] && py1 >= exact[3];
        const snug = exact[0] - px0 <= 0.01 && exact[1] - py0 <= 0.01 && px1 - exact[2] <= 0.01 && py1 - exact[3] <= 0.01;
        if (!holds || !snug) probes.push(`the printed box [${px0}, ${py0}, ${px1}, ${py1}] does not hold the file's ${JSON.stringify(exact)} within a hundredth outward`);
        if (printed[5] !== tail) probes.push(`the line says ${JSON.stringify(printed[5])}, the probe's numbers ${JSON.stringify(tail)}`);
      }
    }
    const ok = probes.length === 0;
    const { folded: area, mesh } = foldProbeSheetAreas();
    say(
      'FO10_A_FOLDED_FRAME_STATES_ITS_BOX_AND_ITS_SETUP_POSE_AREA',
      ok,
      probeDetail(ok, probes, `"sheet" on each of frames [${want.join(', ')}]: box = the bounds of triangle 0's three vertices as posed there — the same doubles ${GEOMETRY_FILE} holds, and the probe's formula to side·1e-6 — never reaching v3 at x = −${FOLD_PROBE.side}; area ${area} = side²/2 and share ${area}/${mesh} of the mesh's setup-pose area on every frame; the printed line carries the worst frame's box and area`),
      'issue #1386: a triangle index and a frame do not say where the fold is or how big — three slivers and three skirt panels read the same as counts',
    );
  }

  // FO11 — inspect --zoom folds frames the picture to the folded triangles' box, padded; with nothing folded it refuses, naming the frames that fold.
  const pad = 2;
  const deepest = FOLD_PROBE.duration / 2;
  const zoomRequest = (times: number[], over?: string[]): InspectRequest => ({
    show: ['folds'],
    dim: false,
    animation: 'bend',
    times,
    fps,
    skin: undefined,
    frame: { kind: 'zoom', target: 'folds', pad },
    maxSide: 64,
    ...(over === undefined ? {} : { slotFilter: { include: over } }),
  });
  const zoomFaults = (view: ReturnType<typeof inspectCandidate>): string[] => {
    const faults: string[] = [];
    // The union over the two tiles, from the probe's numbers: the first folded frame and the deepest bend.
    const boxes = [boxOf(foldProbeTriangle0(want[0] / fps)), boxOf(foldProbeTriangle0(deepest))];
    const required = [
      Math.min(...boxes.map((b) => b[0])) - pad,
      Math.min(...boxes.map((b) => b[1])) - pad,
      Math.max(...boxes.map((b) => b[2])) + pad,
      Math.max(...boxes.map((b) => b[3])) + pad,
    ];
    const { minX, minY, maxX, maxY } = view.legend.viewport;
    const got = [minX, minY, maxX, maxY];
    if (got.some((g, i) => Math.abs(g - required[i]) > FOLD_PROBE_TOLERANCE)) faults.push(`viewport ${JSON.stringify(got)}, required the folded triangle's box over both times padded by ${pad}: ${JSON.stringify(required)}`);
    const framing = view.legend.framing;
    if (framing.kind !== 'zoom' || framing.folds === undefined || framing.pad !== pad || framing.padFrom !== 'stated') faults.push(`framing ${JSON.stringify(framing)}, required zoom with folds and pad ${pad} stated`);
    const { folded: area, mesh } = foldProbeSheetAreas();
    for (const [k, tile] of view.legend.tiles.entries()) {
      const sheet = (tile.folds ?? []).find((f) => f.slot === 'sheet');
      const box = boxOf(foldProbeTriangle0(tile.time));
      if (sheet === undefined || sheet.box === null) faults.push(`tile ${k}: legend folds[] has no box for "sheet"`);
      else if (
        sheet.box.some((g, i) => Math.abs(g - box[i]) > FOLD_PROBE_TOLERANCE) ||
        Math.abs(sheet.area - area) > FOLD_PROBE_TOLERANCE * FOLD_PROBE.side ||
        Math.abs(sheet.share - area / mesh) > FOLD_PROBE_TOLERANCE / FOLD_PROBE.side
      ) {
        faults.push(`tile ${k}: "sheet" box ${JSON.stringify(sheet.box)} area ${sheet.area} share ${sheet.share}, required ${JSON.stringify(box)}, ${area}, ${area / mesh}`);
      }
      const odd = (tile.folds ?? []).find((f) => f.slot === 'odd');
      if (odd !== undefined && (odd.box !== null || odd.area !== 0 || odd.share !== 0)) faults.push(`tile ${k}: "odd", which has no fold, states box ${JSON.stringify(odd.box)} area ${odd.area}`);
    }
    return faults;
  };
  const refusal = (request: InspectRequest): string => {
    try {
      inspectBuildView(probe.outDir, request);
      return '';
    } catch (err) {
      if (err instanceof InspectError) return err.message;
      throw err;
    }
  };
  {
    const probes = [...pre];
    const runs = `[${want[0]}-${want[want.length - 1]}]`;
    if (pre.length === 0) {
      probes.push(...zoomFaults(inspectBuildView(probe.outDir, zoomRequest([want[0] / fps, deepest]))));
      const none = refusal(zoomRequest([0]));
      if (none === '') probes.push('--zoom folds at t=0, where nothing is folded, drew a picture');
      else if (!none.includes(`"sheet" on frame(s) ${runs}`) || none.includes('"still"') || none.includes('"odd"')) probes.push(`the refusal at t=0 ${JSON.stringify(none)} does not name "sheet" on frames ${runs} alone`);
      const kept = refusal(zoomRequest([want[0] / fps], ['still']));
      if (kept === '') probes.push('--zoom folds --overlay-slot still at a folded time drew a picture — the filter leaves no mesh that folds');
      else if (!kept.includes('no mesh the filter keeps folds on any frame')) probes.push(`the refusal with --overlay-slot still ${JSON.stringify(kept)} does not say no kept mesh folds on any frame`);
    }
    const ok = probes.length === 0;
    say(
      'FO11_ZOOM_FOLDS_FRAMES_THE_FOLDED_TRIANGLES_AND_REFUSES_WHERE_NONE_IS',
      ok,
      probeDetail(ok, probes, `--zoom folds:${pad} at frame ${want[0]} and t=${deepest}s: the viewport is triangle 0's box over both poses, from the probe's numbers, padded by ${pad}, and each tile's folds[] states its own box, area and share; at t=0 refused naming "sheet" on frames ${runs}; with --overlay-slot still refused, no kept mesh folding`),
      'issue #1386: the author should not have to script a box out of triangles[] and meshes[] to look at what the tool just named',
    );
  }

  // FO12–FO13 — each planted wrong extent goes red, by the control that reads it.
  for (const [code, plant] of [
    ['FO12_A_BOX_OF_THE_WHOLE_MESH_IS_RED', { boxWholeMesh: true }],
    ['FO13_AN_AREA_TAKEN_AT_THE_POSE_NOT_THE_SETUP_POSE_IS_RED', { areaPosed: true }],
  ] as const) {
    const clean = pre.length > 0 ? pre : extentFaults(fromGeometry());
    const planted = pre.length > 0 ? [] : extentFaults(fromGeometry(plant));
    say(
      code,
      clean.length === 0 && planted.length > 0,
      clean.length > 0 ? `the unplanted reading is already red: ${clean[0]}` : planted.length === 0 ? `${JSON.stringify(plant)} planted and FO10's reading found nothing` : `${JSON.stringify(plant)} planted: FO10's reading names it — ${planted[0]}; unplanted it reads clean`,
      'issue #1386: a box or an area that is plausible and wrong is planted and caught by name',
    );
  }
  // FO14 — the zoom's box built from the whole mesh is red.
  {
    const clean = pre.length > 0 ? pre : zoomFaults(inspectBuildView(probe.outDir, zoomRequest([want[0] / fps, deepest])));
    const planted = pre.length > 0 ? [] : zoomFaults(inspectBuildView(probe.outDir, zoomRequest([want[0] / fps, deepest]), { foldPlant: { boxWholeMesh: true } }));
    say(
      'FO14_A_ZOOM_TO_THE_WHOLE_MESH_IS_RED',
      clean.length === 0 && planted.length > 0,
      clean.length > 0 ? `the unplanted view is already red: ${clean[0]}` : planted.length === 0 ? '{"foldPlant":{"boxWholeMesh":true}} planted and FO11\'s reading found nothing' : `{"foldPlant":{"boxWholeMesh":true}} planted: FO11's reading names it — ${planted[0]}; unplanted it reads clean`,
      'issue #1386: --zoom slot:<mesh> already frames the whole mesh; a folds zoom that does the same frames nothing new',
    );
  }
}
