import { PASS_PLATE } from '../../../fixtures/public.ts';
import { type SeamPairReading, type SeamKindReading } from '../../../src/seam.ts';
import { SEAM_TURN, type SeamProbeBox, seamProbeRects, seamProbeShift, seamProbeFrames, type SeamReadings, seamPairOf, seamBoxInside } from './probe.ts';

/** SE01's reading: what moves together, and what does not move, stays closed — read on every frame, and on none open. */
export function seamClosedFaults(readings: SeamReadings, fps: number): string[] {
  const faults: string[] = [];
  for (const set of ['rest', 'rigid']) {
    const pair = seamPairOf(readings, set, 'skirt', 'leg');
    const n = seamProbeFrames(set, fps);
    if (pair === undefined) faults.push(`no reading of "skirt|leg" on "${set}"`);
    else if (pair.status !== 'read' || pair.banded !== n || pair.opens.length !== 0) faults.push(`"skirt|leg" on "${set}" reads ${JSON.stringify({ status: pair.status, banded: pair.banded, opens: pair.opens })}, required read on all ${n} frame(s) and open on none`);
  }
  for (const [set, list] of readings) {
    const pair = list.find((p) => p.a === 'leg_front' && p.b === 'leg');
    if (pair === undefined || pair.status !== 'read' || pair.opens.length !== 0) faults.push(`"leg_front|leg" on "${set}" reads ${JSON.stringify(pair && { status: pair.status, opens: pair.opens })} — one plate on one bone, which never opens`);
  }
  return faults;
}

/** SE02's reading: the skirt turned past its swing opens a gap on every frame, in the joint — inside the band's hull as both pieces carry it. */
export function seamTurnFaults(readings: SeamReadings, fps: number): string[] {
  const pair = seamPairOf(readings, 'turn', 'skirt', 'leg');
  if (pair === undefined) return ['no reading of "skirt|leg" on "turn"'];
  const faults: string[] = [];
  const n = seamProbeFrames('turn', fps);
  const got = pair.gap.frames.map((f) => f.index);
  if (got.length !== n) faults.push(`"skirt|leg" on "turn" opens a gap on [${got.join(', ')}], required every frame 0-${n - 1}: the skirt is held ${SEAM_TURN}° off the leg`);
  // The band's cell centres, carried by the leg (which does not move) and by the skirt (turned about the hip), bound the hull.
  const { band } = seamProbeRects();
  const c = Math.cos((SEAM_TURN * Math.PI) / 180);
  const s = Math.sin((SEAM_TURN * Math.PI) / 180);
  const corners = [
    [band[0] + 0.5, band[1] + 0.5],
    [band[2] - 0.5, band[1] + 0.5],
    [band[0] + 0.5, band[3] - 0.5],
    [band[2] - 0.5, band[3] - 0.5],
  ];
  const carried = [...corners, ...corners.map(([x, y]) => [c * x - s * (y - PASS_PLATE.hipY), PASS_PLATE.hipY + s * x + c * (y - PASS_PLATE.hipY)])];
  const hull: SeamProbeBox = [Math.min(...carried.map((p) => p[0])) - 0.5, Math.min(...carried.map((p) => p[1])) - 0.5, Math.max(...carried.map((p) => p[0])) + 0.5, Math.max(...carried.map((p) => p[1])) + 0.5];
  for (const f of pair.gap.frames) {
    // One texel to a unit, up to the rounding of the area ratio the texel is read off.
    if (!(f.px > 0) || Math.abs(f.cell - 1) > 1e-9) faults.push(`"turn" frame ${f.index} gap ${f.px} px at cell ${f.cell}, required some cells of one unit`);
    if (!seamBoxInside(f.box, hull)) faults.push(`"turn" frame ${f.index} gap box ${JSON.stringify(f.box)} reaches outside the band's hull ${JSON.stringify(hull)} — read outside the joint`);
  }
  return faults;
}

/** SE03's reading: the leg pulled out of the skirt opens a gap on every frame, where its top was, below the skirt's hem. */
export function seamApartFaults(readings: SeamReadings, fps: number): string[] {
  const pair = seamPairOf(readings, 'apart', 'skirt', 'leg');
  if (pair === undefined) return ['no reading of "skirt|leg" on "apart"'];
  const faults: string[] = [];
  const n = seamProbeFrames('apart', fps);
  const got = pair.gap.frames.map((f) => f.index);
  if (got.length !== n) faults.push(`"skirt|leg" on "apart" opens a gap on [${got.join(', ')}], required every frame 0-${n - 1}: the leg is held ${PASS_PLATE.leg.height} units down, out of the skirt`);
  const { skirt, leg } = seamProbeRects();
  const stub: SeamProbeBox = [leg[0], leg[1], leg[2], skirt[1]];
  for (const f of pair.gap.frames) {
    if (!(f.px > 0)) faults.push(`"apart" frame ${f.index} gap of ${f.px} px`);
    if (!seamBoxInside(f.box, stub)) faults.push(`"apart" frame ${f.index} gap box ${JSON.stringify(f.box)} is not inside ${JSON.stringify(stub)}, the leg's drawing below the hem where the skirt's view still finds it`);
  }
  return faults;
}

/** SE04's reading: the leg shifted shows its band past the skirt's side — a ghost of exactly that rectangle on every frame, and no gap. */
export function seamShiftFaults(readings: SeamReadings, fps: number): string[] {
  const pair = seamPairOf(readings, 'shift', 'skirt', 'leg_front');
  if (pair === undefined) return ['no reading of "skirt|leg_front" on "shift"'];
  const faults: string[] = [];
  const n = seamProbeFrames('shift', fps);
  const { skirt, band } = seamProbeRects();
  const want: SeamProbeBox = [band[0] + seamProbeShift(), band[1], skirt[0], band[3]];
  const px = (want[2] - want[0]) * (want[3] - want[1]);
  if (pair.gap.frames.length !== 0) faults.push(`"skirt|leg_front" on "shift" opens a gap on [${pair.gap.frames.map((f) => f.index).join(', ')}] — the leg covers everything between the band's two places`);
  if (pair.ghost.frames.length !== n) faults.push(`"skirt|leg_front" on "shift" shows a ghost on [${pair.ghost.frames.map((f) => f.index).join(', ')}], required every frame 0-${n - 1}`);
  for (const f of pair.ghost.frames) {
    if (f.px !== px) faults.push(`"shift" frame ${f.index} ghost ${f.px} px, the probe's numbers give ${px} — the band's part past the skirt's side`);
    if (f.box.some((v, i) => Math.abs(v - want[i]) > 1e-6)) faults.push(`"shift" frame ${f.index} ghost box ${JSON.stringify(f.box)}, the probe's numbers give ${JSON.stringify(want)}`);
  }
  if (pair.maxPx !== (pair.ghost.frames.length === 0 ? 0 : px) || JSON.stringify(pair.opens) !== JSON.stringify(pair.ghost.frames.map((f) => f.index))) faults.push(`"skirt|leg_front" on "shift" carries opens ${JSON.stringify(pair.opens)} and maxPx ${pair.maxPx}, not its ghost frames' and their most`);
  return faults;
}

/** Owner hits partition the union exactly, including its box, and retain the kind's sparse summaries. */
export function seamOwnerFaults(readings: SeamReadings): string[] {
  const faults: string[] = [];
  for (const [set, pairs] of readings) for (const p of pairs) {
    const where = `${set} ${p.a}|${p.b}`;
    for (const key of ['ghostA', 'ghostB'] as const) {
      const kind = p[key];
      const spans: SeamKindReading['spans'] = [];
      for (const f of kind.frames) {
        const union = p.ghost.frames.find((u) => u.index === f.index);
        if (union === undefined || f.time !== union.time || f.cell !== union.cell || f.px <= 0 || f.area !== f.px * f.cell * f.cell || !seamBoxInside(f.box, union.box)) faults.push(`${where} ${key} frame ${f.index}: invalid owner hit`);
        if (spans.length > 0 && f.index <= spans[spans.length - 1].frames[1]) faults.push(`${where} ${key}: hits not strictly ordered`);
        const previous = spans[spans.length - 1];
        if (previous !== undefined && previous.frames[1] + 1 === f.index) {
          previous.frames[1] = f.index;
          previous.times[1] = f.time;
          previous.maxPx = Math.max(previous.maxPx, f.px);
        } else spans.push({ frames: [f.index, f.index], times: [f.time, f.time], maxPx: f.px });
      }
      const peak = Math.max(0, ...kind.frames.map((f) => f.px));
      const firstPeak = kind.frames.find((f) => f.px === peak) ?? null;
      if (JSON.stringify(kind.spans) !== JSON.stringify(spans) || JSON.stringify(kind.worst) !== JSON.stringify(firstPeak)) faults.push(`${where} ${key}: spans or earliest worst differs from hits`);
    }
    for (const union of p.ghost.frames) {
      const owners = [p.ghostA, p.ghostB].flatMap((kind) => kind.frames.filter((f) => f.index === union.index));
      if (owners.reduce((n, f) => n + f.px, 0) !== union.px) faults.push(`${where} frame ${union.index}: owner counts do not sum to ghost`);
      if (owners.length > 0) {
        const box = [Math.min(...owners.map((f) => f.box[0])), Math.min(...owners.map((f) => f.box[1])), Math.max(...owners.map((f) => f.box[2])), Math.max(...owners.map((f) => f.box[3]))];
        if (JSON.stringify(box) !== JSON.stringify(union.box)) faults.push(`${where} frame ${union.index}: owner boxes do not bound ghost exactly`);
      }
    }
  }
  return faults;
}

/** Reversing the actual input pair must exchange complete owner readings; the derived strip anchors their names. */
export function seamOwnerSwapFaults(forward: SeamReadings, reverse: SeamReadings, fps: number): string[] {
  const faults = [...seamOwnerFaults(forward), ...seamOwnerFaults(reverse), ...seamShiftFaults(forward, fps)];
  const empty: SeamKindReading = { frames: [], spans: [], worst: null };
  for (const [set, pairs] of forward) for (const p of pairs) {
    const q = seamPairOf(reverse, set, p.b, p.a);
    if (q === undefined) { faults.push(`${set}: no reversed ${p.b}|${p.a}`); continue; }
    for (const key of ['gap', 'ghost', 'drawn', 'banded', 'status', 'opens', 'maxPx'] as const) {
      if (JSON.stringify(p[key]) !== JSON.stringify(q[key])) faults.push(`${set} ${p.a}|${p.b}: reversal changed ${key}`);
    }
    if (JSON.stringify(p.ghostA) !== JSON.stringify(q.ghostB) || JSON.stringify(p.ghostB) !== JSON.stringify(q.ghostA)) faults.push(`${set} ${p.a}|${p.b}: reversal did not exchange owners`);
    if (set === 'shift' && p.a === 'skirt' && p.b === 'leg_front' && (JSON.stringify(p.ghostA) !== JSON.stringify(empty) || JSON.stringify(p.ghostB) !== JSON.stringify(p.ghost))) faults.push('shift: the visible derived strip is drawn by leg_front/B only');
  }
  return faults;
}

/** SE05's reading: two drawings that share no cell at the setup pose are a SKIP on every set — nothing measured, never a pass. */
export function seamSkipFaults(readings: SeamReadings, fps: number): string[] {
  const faults: string[] = [];
  if (readings.size === 0) faults.push('no set read');
  for (const [set, list] of readings) {
    const pair = list.find((p) => p.a === 'skirt' && p.b === 'leg');
    const n = seamProbeFrames(set, fps);
    if (pair === undefined || pair.status !== 'skip' || pair.drawn !== n || pair.banded !== 0 || pair.opens.length !== 0) {
      faults.push(`"skirt|leg" on "${set}" with the leg beside the skirt reads ${JSON.stringify(pair && { status: pair.status, drawn: pair.drawn, banded: pair.banded })}, required skip — both draw on all ${n} frame(s), and share no cell`);
    }
  }
  return faults;
}

/** Each new kind retains sparse hits/summaries and the two kinds bound the unchanged gap exactly. */
export function seamGapPartitionFaults(p: SeamPairReading): string[] {
  const faults: string[] = [];
  for (const kind of [p.gapOpen, p.gapCovered]) {
    let worst: typeof kind.worst = null;
    const spans: typeof kind.spans = [];
    for (const f of kind.frames) {
      const u = p.gap.frames.find((hit) => hit.index === f.index);
      if (u === undefined || f.px <= 0 || f.time !== u.time || f.cell !== u.cell || f.area !== f.px * f.cell * f.cell || !seamBoxInside(f.box, u.box)) faults.push(`frame ${f.index}: bad gap partition hit`);
      if (worst === null || f.px > worst.px) worst = f;
      const last = spans[spans.length - 1];
      if (last !== undefined && f.index <= last.frames[1]) faults.push('gap partition hits not ordered');
      if (last !== undefined && last.frames[1] + 1 === f.index) {
        last.frames[1] = f.index; last.times[1] = f.time; last.maxPx = Math.max(last.maxPx, f.px);
      } else spans.push({ frames: [f.index, f.index], times: [f.time, f.time], maxPx: f.px });
    }
    if (JSON.stringify(kind.worst) !== JSON.stringify(worst) || JSON.stringify(kind.spans) !== JSON.stringify(spans)) faults.push('gap partition summaries differ from hits');
  }
  for (const u of p.gap.frames) {
    const hits = [p.gapOpen, p.gapCovered].flatMap((kind) => kind.frames.filter((f) => f.index === u.index));
    if (hits.reduce((n, f) => n + f.px, 0) !== u.px) faults.push(`frame ${u.index}: gap partitions do not sum`);
    if (hits.length > 0 && JSON.stringify([Math.min(...hits.map((f) => f.box[0])), Math.min(...hits.map((f) => f.box[1])), Math.max(...hits.map((f) => f.box[2])), Math.max(...hits.map((f) => f.box[3]))]) !== JSON.stringify(u.box)) faults.push(`frame ${u.index}: gap partition boxes do not bound union`);
  }
  return faults;
}
