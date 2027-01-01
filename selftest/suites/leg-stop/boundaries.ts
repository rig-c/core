import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CompileError } from '../../../src/errors.ts';
import { parseRigSpec, type RigSpec, type RigStop } from '../../../src/rig.ts';
import { expandStops } from '../../../src/stop.ts';
import { raisedBy } from '../../support/plant-faults.ts';
import { probeDetail } from '../../support/report.ts';
import { ROOT } from '../../support/root.ts';
import { trackedFiles } from '../../support/tracked-paths.ts';

type Say = (name: string, ok: boolean, detail: string, why: string) => void;

/** LG36 — every degree the stop prints goes through the one formatter, even after the split. */
export function runStopFigureControl(say: Say): void {
  const sources = trackedFiles(ROOT).filter((file) =>
    file === 'src/stop.ts' || (file.startsWith('src/stop/') && file.endsWith('.ts')));
  const probes: string[] = [];
  const degreeSites = (source: string): { held: number; raw: string[] } => {
    const raw: string[] = [];
    let held = 0;
    for (const m of source.matchAll(/\$\{((?:[^{}]|\{[^{}]*\})*)\}°/g)) {
      if (/^stopFigure\(/.test(m[1]) || m[1] === 'BOUND') held++;
      else raw.push(m[0]);
    }
    return { held, raw };
  };
  const plantFrom = "${stopFigure(off, 'reading')}°";
  const plantAt = '${off}°';
  let held = 0;
  let planted = false;
  for (const file of sources) {
    const text = readFileSync(join(ROOT, file), 'utf8');
    const live = degreeSites(text);
    held += live.held;
    for (const site of live.raw) probes.push(`${file} prints ${site} without the helper`);
    if (text.includes(plantFrom)) {
      planted = true;
      const changed = degreeSites(text.replace(plantFrom, plantAt));
      if (raisedBy(changed.raw, { at: plantAt, was: live.raw }).length !== 1) probes.push(`${file}: a planted ${plantAt} was not caught`);
    }
  }
  if (held === 0) probes.push('the stop sources printed no degree through stopFigure — the scan read nothing');
  if (!planted) probes.push(`no ${plantFrom} to plant on`);
  const ok = probes.length === 0;
  say(
    'LG36_EVERY_DEGREE_A_STOP_PRINTS_GOES_THROUGH_ONE_HELPER',
    ok,
    probeDetail(ok, probes, `${held} degree interpolation(s) in ${sources.length} stop sources, every one stopFigure(…) or BOUND; ${plantAt} planted is caught`),
    'issue #1463 Bar 1: one number format for the stops refusals, held by the source rather than by a reading of it',
  );
}

/** A stopped link along +x at the origin and a leg at the same origin in setup. */
function stopRig(at: RigStop['at'], range: Pick<RigStop, 'inward' | 'outward' | 'lower'> = { inward: -5, outward: 0 }): RigSpec {
  const stop: RigStop = { chain: 'arm', links: ['link'], against: 'leg', at, ...range };
  const rig: RigSpec = {
    spec: 'rigc-rig/1', name: 'stop_boundary', skeleton: { width: 16, height: 16 },
    bones: [{ name: 'root' }, { name: 'link', parent: 'root' }, { name: 'leg', parent: 'root' }],
    slots: [], skins: {},
    constraints: [{ name: 'swing', type: 'physics', bone: 'link', rotate: 1, mix: 1 }],
    stops: [stop],
  };
  if (range.lower !== undefined) {
    stop.links.push('tip');
    rig.bones.push({ name: 'tip', parent: 'link_d' });
    rig.constraints?.push({ name: 'swing_tip', type: 'physics', bone: 'tip', rotate: 1, mix: 1 });
  }
  return rig;
}

export function runStopBoundaryControls(say: Say): void {
  const where = 'stop boundary probe';
  const check = (probes: string[], route: () => RigSpec, code: string, message: string): void => {
    try {
      route();
      probes.push(`accepted input requiring ${code}: ${message}`);
    } catch (error) {
      if (!(error instanceof CompileError && error.code === code && error.message.includes(message))) {
        probes.push(`required ${code}: ${message}; got ${String(error)}`);
      }
    }
  };

  {
    const probes: string[] = [];
    for (const expand of [expandStops, parseRigSpec]) {
      const control = expand(stopRig([0, 2]), where);
      if (control.bones.find((bone) => bone.name === 'arm_stop')?.rotation !== 90) probes.push(`${expand.name}: the off-line point did not generate a frame at 90°`);
      for (const x of [2, -2]) {
        check(probes, () => expand(stopRig([x, 0]), where), 'CE_STOP_POINT_ON_LINK_LINE', `"at" [${x}, 0] on "leg" lies on "link"'s own line`);
      }
    }
    const ok = probes.length === 0;
    say(
      'LG37_BOTH_DIRECTIONS_ALONG_THE_LINK_LINE_ARE_REFUSED',
      ok,
      probeDetail(ok, probes, 'on both entry points the off-line point aims the frame at 90°, and points along +x and −x both lack an inward side'),
      'issue #2008: an aim opposite the first link could expand successfully with an arbitrary inward sign',
    );
  }

  {
    const probes: string[] = [];
    const sparse = new Array<number>(2);
    sparse[1] = 2;
    check(probes, () => expandStops(stopRig(sparse as [number, number]), where), 'CE_STOP_AT_PAIR', '"at" [null,2]; it is [x, y]');
    for (const [rig, field] of [
      [stopRig([NaN, 2]), 'at[0] is NaN'],
      [stopRig([1, Infinity]), 'at[1] is Infinity'],
      [stopRig([0, 1e39]), 'at[1] is 1e+39'],
      [stopRig([0, 2], { inward: NaN, outward: 0 }), 'inward is NaN'],
      [stopRig([0, 2], { inward: -5, outward: 0, lower: { inward: -Infinity, outward: 0 } }), 'lower.inward is -Infinity'],
    ] as const) {
      check(probes, () => expandStops(rig, where), 'CE_KEYS_NUMBER_FLOAT32_FINITE', `stop "arm" ${field}; a number in this file is finite at float32 precision`);
    }
    const ok = probes.length === 0;
    say(
      'LG38_DIRECT_EXPANSION_REFUSES_SPARSE_AND_NONFINITE_STOP_NUMBERS',
      ok,
      probeDetail(ok, probes, 'a sparse point gets its shape refusal; NaN, infinity and finite-double overflow get the existing float32 refusal naming the coordinate or range end'),
      'issue #2008: the public expansion entry is callable without the rig parser’s shape and number checks',
    );
  }
}
