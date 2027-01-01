import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readModel, underNoSkin } from '../../src/core/index.ts';
import { openTrack } from '../../src/core/track.ts';
import { poseRawSetup, type RawPose } from '../../src/core/raw.ts';
import { runtimeOfTexts } from '../core_gate.ts';
import { allocationPerFrame, probeModel, stepAgainstTrack } from '../runtime_poser_cases.ts';
import { key, runtimeCasesRoot, steps, type Say } from './shared.ts';

/** Local source/target constraints, read in document order, never through a track surrogate. */
export function localTransformProbe(localSource: boolean, localTarget: boolean, from = 'rotate', to = 'rotate', mode = 'normal', mix = 0.375, clamp = false, order = 'ordinary'): string {
  const properties: Record<string, unknown> = from === 'all' ? Object.fromEntries(['rotate', 'x', 'y', 'scaleX', 'scaleY', 'shearY'].map(p => [p, { offset: 0.125, to: { [p]: { offset: -0.75, scale: 0.7, max: 0.25 } } }])) : { [from]: { offset: 0.125, to: { [to]: { offset: -0.75, scale: 0.7, max: 0.25 } } } };
  const local = { kind: 'transform', name: 'local', source: order === 'self' ? 'a' : 'source', bones: order === 'duplicates' ? [...Array.from({ length: 20 }, () => 'a'), 'b'] : order === 'reverse' ? ['b', 'a'] : ['a', 'b'], localSource, localTarget, clamp,
    rotation: 13, x: -2, y: 3, scaleX: -0.2, scaleY: 0.3, shearY: -11,
    mixRotate: mix, mixX: mix, mixY: mix, mixScaleX: mix, mixScaleY: mix, mixShearY: mix, properties, ...(order.startsWith('zero-') ? { [order.slice(5)]: 0 } : {}) };
  // A world writer before the local reader forces source locals to be read back;
  // a world reader after it observes the changed target and its descendants.
  const writer = { kind: 'transform', name: 'writer', source: 'driver', bones: ['source'], properties: { rotate: { to: { rotate: {} } }, x: { to: { x: {} } } }, mixRotate: 0.3, mixX: 0.6 };
  const reader = { kind: 'transform', name: 'reader', source: 'tip', bones: ['reader'], properties: { x: { to: { x: {} } }, rotate: { to: { rotate: {} } } }, mixX: 0.6, mixRotate: 0.7 };
  return probeModel({ bones: [
    { name: 'root', x: -4, y: 3, rotation: 19, scaleX: -1.2, scaleY: 0.8, shearY: 7 },
    { name: 'driver', parent: 'root', x: 17, y: -9, rotation: 43 },
    { name: 'source', parent: 'root', x: 3, y: 7, rotation: -37, scaleX: -0.8, scaleY: 1.3, shearX: 4, shearY: -13 },
    { name: 'a', parent: 'root', x: -11, y: 5, rotation: 23, scaleX: -1.1, scaleY: 0.9, shearX: 3, shearY: 17, inheritMode: mode },
    { name: 'b', parent: 'a', x: 23, y: -7, rotation: -41, scaleX: 0.6, scaleY: -1.4, shearY: 9, inheritMode: mode },
    { name: 'tip', parent: 'b', x: 1234, y: -987 },
    { name: 'reader', parent: 'root', x: 29, y: 11, rotation: -7 },
  ], slots: [{ name: 's', bone: 'tip', setup: 'p' }], attachments: { s: { p: { kind: 'region', width: 13, height: 9, atlas: { width: 13, height: 9, offsetX: 0, offsetY: 0, originalWidth: 13, originalHeight: 9 } } } },
    constraints: order === 'swapped' ? [local, writer, reader] : [writer, local, reader],
    animations: [{ name: 'a', duration: 1, ...(order.startsWith('timeline-') ? { constraints: { ik: [], path: [], physics: [], slider: [], transform: [{ name: 'local', keys: [0.25, 0.6, 1].map((time, i) => ({ time, ...Object.fromEntries(['mixRotate', 'mixX', 'mixY', 'mixScaleX', 'mixScaleY', 'mixShearY'].map(p => [p, [0, 0.375, 1][i]])), ...(order === 'timeline-stepped' && i < 2 ? { curve: 'stepped' } : {}) })) }] } } : {}), bones: [{ name: 'driver', timelines: [{ name: 'rotate', keys: key(-17, 83) }, { name: 'translate', keys: [{ time: 0, x: 3, y: -4 }, { time: 1, x: -5, y: 8 }] }] }, { name: 'a', timelines: [{ name: 'shear', keys: [{ time: 0, x: -3, y: 7 }, { time: 1, x: 9, y: -11 }] }] }] }],
  });
}

function zeroTransformMixCases(say: Say): void {
  const channels = [
    ['mixRotate', 'rotate'], ['mixX', 'x'], ['mixY', 'y'],
    ['mixScaleX', 'scaleX'], ['mixScaleY', 'scaleY'], ['mixShearY', 'shearY'],
  ] as const;
  const fixture = {
    bones: [
      { name: 'root', rotation: 13 },
      { name: 'driver', parent: 'root', x: 17, y: -9, rotation: 43, scaleX: 1.5, scaleY: 0.75, shearY: 11 },
      { name: 'target', parent: 'root', x: -4, y: 7, rotation: -23, scaleX: 0.75, scaleY: 1.25, shearY: -3 },
    ],
    slots: [{ name: 's', bone: 'target', setup: 'p' }],
    attachments: { s: { p: { kind: 'region', width: 13, height: 9, atlas: { width: 13, height: 9, offsetX: 0, offsetY: 0, originalWidth: 13, originalHeight: 9 } } } },
  };
  const properties = Object.fromEntries(channels.map(([, property]) => [property, { to: { [property]: {} } }]));
  const mixes = (value: number, only?: typeof channels[number][0]): Record<string, number> =>
    Object.fromEntries(channels.map(([name]) => [name, only === undefined || only === name ? value : 0]));
  const targetCells = (raw: RawPose): number[] => {
    const b = raw.bones.find(({ name }) => name === 'target')!;
    return [b.a, b.b, b.c, b.d, b.worldX, b.worldY];
  };
  const neutral = targetCells(poseRawSetup(underNoSkin(readModel(probeModel(fixture)))));
  const dt = 0.125;
  const deltas = Array<number>(7).fill(dt);
  type MixKey = { time: number } & Record<string, number>;
  const check = (label: string, setup: Record<string, number>, keys: MixKey[], activeAt: (t: number) => boolean): string[] => {
    const text = probeModel({ ...fixture,
      constraints: [{ kind: 'transform', name: 'mix', source: 'driver', bones: ['target'], localSource: true, localTarget: true, properties, ...setup }],
      animations: [{ name: 'a', duration: 1,
        bones: [{ name: 'driver', timelines: [{ name: 'rotate', keys: key(0, 10) }] }],
        constraints: { ik: [], path: [], physics: [], slider: [], transform: keys.length === 0 ? [] : [{ name: 'mix', keys }] },
      }],
    });
    const live = stepAgainstTrack(text, 'a', deltas);
    if (live.first !== null) return [`${label}: ${live.first}`];
    if (live.poses !== deltas.length + 1 || live.values === 0) return [`${label}: only ${live.poses} poses and ${live.values} values compared`];

    // The oracle must show the active samples moving the target, and the zero
    // samples returning it to the constraint-free pose.
    const track = openTrack(underNoSkin(readModel(text)), 'a', { loop: true, reset: 'animation' });
    const problems: string[] = [];
    const frames = [track.first, ...deltas.map(delta => track.step(delta))];
    for (const [index, raw] of frames.entries()) {
      const time = index * dt;
      if (raw.animationTime !== time) problems.push(`${label}: oracle sampled ${raw.animationTime}, expected ${time}`);
      const moved = targetCells(raw).some((value, i) => !Object.is(value, neutral[i]));
      if (moved !== activeAt(time)) problems.push(`${label} at ${time}: oracle target ${moved ? 'moved' : 'held setup'}`);
    }
    return problems;
  };

  const pulse = [0, 0.25, 0.5, 0.75, 1].map(time => ({ time, ...mixes(time === 0.5 ? 0.375 : 0) }));
  say('RP57_TRANSFORM_MIX_ZERO_ACTIVE_ZERO_ON_ONE_TRACK_MATCHES_ORACLE',
    check('keyed mix', mixes(0), pulse, t => t > 0.25 && t < 0.75),
    `${deltas.length + 1} live poses match the oracle, including interpolated samples and zero mixes on either side`);

  const single = channels.flatMap(([name]) => [0.375, -0.375].flatMap(value => check(`${name}=${value}`, mixes(value, name), [], () => true)));
  say('RP58_EACH_SINGLE_NONZERO_TRANSFORM_MIX_MATCHES_ORACLE', single,
    `${channels.length} channels, positive and negative in isolation, ${deltas.length + 1} live poses per fixture match the oracle`);
}

export function localTransformCases(say: Say): void {
  const groups: Array<[string, boolean, boolean]> = [['local-source', true, false], ['local-target', false, true], ['local-both', true, true]];
  const props = ['rotate', 'x', 'y', 'scaleX', 'scaleY', 'shearY'];
  const all: Array<[string, string]> = [];
  for (const [label, source, target] of groups) {
    const problems: string[] = [];
    let fixtures = 0, identical = 0, poses = 0, values = 0, walked = 0;
    const check = (name: string, text: string): void => {
      fixtures++; all.push([name, text]);
      const row = runtimeOfTexts(name, text, ''); poses += row.poses; values += row.values;
      if (row.verdict !== 'IDENTICAL' && problems.length < 5) problems.push(`${name}: ${row.verdict}: ${row.why}`);
      // Irregular looping steps are held directly to the live oracle, including signed zero.
      if (row.verdict === 'IDENTICAL') {
        identical++;
        const live = stepAgainstTrack(text, 'a', steps); walked += live.poses; values += live.values;
        if (live.first !== null && problems.length < 5) problems.push(`${name}: ${live.first}`);
      }
    };
    for (const from of props) for (const to of props) check(`${label}/${from}->${to}`, localTransformProbe(source, target, from, to));
    for (const mode of target ? ['normal', 'onlyTranslation', 'noRotationOrReflection', 'noScale', 'noScaleOrReflection'] : ['normal', 'onlyTranslation', 'noRotationOrReflection']) {
      for (const mix of [0.375, 1, -0.25, 1.25]) for (const clamp of [false, true]) check(`${label}/${mode}/${mix}/clamp=${clamp}`, localTransformProbe(source, target, 'all', 'all', mode, mix, clamp));
    }
    for (const order of ['self', 'reverse', 'swapped', 'duplicates', 'timeline-linear', 'timeline-stepped', ...['mixRotate', 'mixX', 'mixY', 'mixScaleX', 'mixScaleY', 'mixShearY'].map(p => `zero-${p}`)]) check(`${label}/${order}`, localTransformProbe(source, target, 'all', 'all', 'normal', 0.6, false, order));
    say(`RP${38 + groups.findIndex(g => g[0] === label)}_${label.toUpperCase().replaceAll('-', '_')}_MATCHES_ORACLE_AT_ZERO`, problems, `${identical}/${fixtures} fixtures IDENTICAL; ${poses} none/step sampled poses, ${walked} looping live poses (setup included), ${values} Object.is cells; six properties and cross-mappings, offsets, clamp, reflected/sheared frames, inherit modes and ordered readers/writers`);
  }
  {
    const problems: string[] = []; let red = 0;
    for (const [name, text] of all) {
      const row = runtimeOfTexts(name, text, '', { omitLocalTransform: true });
      if (row.verdict === 'DIFF') red++;
      else if (problems.length < 5) problems.push(`${name}: omission read ${row.verdict}: ${row.why}`);
    }
    say('RP41_OMITTED_LOCAL_TRANSFORM_MAKES_EVERY_FIXTURE_RED', problems, `${red}/${all.length} fixtures DIFF with local-transform omitted; unplanted counterparts measured above`);
  }
  {
    const problems: string[] = [], details: string[] = [];
    const work = mkdtempSync(join(tmpdir(), 'runtime-stage6-'));
    try {
      for (const [label, source, target] of groups) {
        const file = join(work, `${label}.model.json`);
        writeFileSync(file, localTransformProbe(source, target, 'all', 'all'));
        const clean = allocationPerFrame(runtimeCasesRoot, file, 'a', 'none');
        const planted = allocationPerFrame(runtimeCasesRoot, file, 'a', 'object');
        details.push(`${label}: ${clean.said}; object plant ${planted.said}`);
        if (clean.bytes !== 0) problems.push(`${label}: ${clean.said}`);
        if (planted.bytes === null || planted.bytes < 16) problems.push(`${label} plant: ${planted.said}`);
      }
    } finally { rmSync(work, { recursive: true, force: true }); }
    say('RP42_LOCAL_TRANSFORMS_STEADY_STATE_ZERO_ALLOCATION', problems, details.join('; '));
  }
  zeroTransformMixCases(say);
}
