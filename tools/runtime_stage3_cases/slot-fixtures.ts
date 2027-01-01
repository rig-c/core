import { probeModel } from '../runtime_poser_cases.ts';

interface DrawOrderProbeOptions {
  readonly sliderMix?: number;
  readonly secondSliderMix?: number;
  readonly sliderFirstKeyTime?: number;
  readonly trackFirstKeyTime?: number;
}

export function drawOrderProbe(opts: DrawOrderProbeOptions = {}): string {
  const rect = { width: 16, height: 16, offsetX: 0, offsetY: 0, originalWidth: 16, originalHeight: 16 };
  const sliderMix = opts.sliderMix;
  const secondSliderMix = opts.secondSliderMix;
  const sFirst = opts.sliderFirstKeyTime ?? 0.25;
  const tFirst = opts.trackFirstKeyTime ?? 0.2;
  const constraints: Array<Record<string, unknown>> = [];
  if (sliderMix !== undefined) {
    constraints.push({
      kind: 'slider', name: 'sl1', animation: 'sliderOrder1', bone: 'dial1',
      property: 'rotate', local: true, from: 0, to: 0, scale: 0.01, mix: sliderMix, loop: false,
    });
  }
  if (secondSliderMix !== undefined) {
    constraints.push({
      kind: 'slider', name: 'sl2', animation: 'sliderOrder2', bone: 'dial2',
      property: 'rotate', local: true, from: 0, to: 0, scale: 0.01, mix: secondSliderMix, loop: false,
    });
  }
  return probeModel({
    bones: [
      { name: 'root' },
      { name: 'a', parent: 'root', x: 10, y: 5, rotation: 15 },
      { name: 'b', parent: 'a', x: 12, y: -4, rotation: -20 },
      { name: 'dial1', parent: 'root', rotation: 35 },
      { name: 'dial2', parent: 'root', rotation: 60 },
      { name: 'hidden', parent: 'root', skinRequired: true },
    ],
    slots: [
      { name: 's0', bone: 'a', setup: 'r0', color: 'ff8040ff', dark: '102030' },
      { name: 's1', bone: 'b', setup: 'm1', color: '40ff80cc', dark: '304050' },
      { name: 's2', bone: 'a', setup: 'w2', color: '8040ffff' },
      { name: 's3', bone: 'root', setup: null },
      { name: 's4', bone: 'b', setup: 'r4', dark: '051525' },
    ],
    attachments: {
      s0: { r0: { kind: 'region', x: 2, y: -3, rotation: 10, width: 16, height: 16, atlas: rect }, r0b: { kind: 'region', x: -4, y: 5, width: 12, height: 12, atlas: rect } },
      s1: { m1: { kind: 'mesh', uvs: [0, 0, 1, 0, 1, 1, 0, 1], triangles: [0, 1, 2, 2, 3, 0], vertices: { weighted: false, xy: [-6, -6, 6, -6, 6, 6, -6, 6] } } },
      s2: {
        w2: {
          kind: 'mesh', uvs: [0, 0, 1, 0, 0, 1], triangles: [0, 1, 2],
          vertices: {
            weighted: true,
            bindings: [
              [{ bone: 'a', x: -4, y: -2, weight: 0.6 }, { bone: 'b', x: 2, y: 3, weight: 0.4 }],
              [{ bone: 'a', x: 5, y: -1, weight: 0.25 }, { bone: 'b', x: -3, y: 4, weight: 0.75 }],
              [{ bone: 'b', x: 1, y: 6, weight: 1 }],
            ],
          },
        },
      },
      s3: { r3: { kind: 'region', width: 8, height: 8, atlas: rect } },
      s4: { r4: { kind: 'region', x: 1, y: 2, width: 10, height: 10, atlas: rect } },
    },
    constraints,
    animations: [
      {
        name: 'shuffle',
        duration: 1,
        bones: [
          { name: 'a', timelines: [{ name: 'rotate', keys: [{ time: 0, value: 0 }, { time: 0.5, value: 45 }, { time: 1, value: -15 }] }] },
          { name: 'dial1', timelines: [{ name: 'rotate', keys: [{ time: 0, value: 10 }, { time: 0.5, value: 55 }, { time: 1, value: 90 }] }] },
          { name: 'dial2', timelines: [{ name: 'rotate', keys: [{ time: 0, value: 80 }, { time: 0.5, value: 15 }, { time: 1, value: 75 }] }] },
        ],
        slots: [
          { name: 's0', timelines: [{ name: 'attachment', keys: [{ time: 0.15, name: 'r0b' }, { time: 0.65, name: 'r0' }] }] },
          { name: 's3', timelines: [{ name: 'attachment', keys: [{ time: 0.3, name: 'r3' }, { time: 0.75, name: null }] }] },
        ],
        attachments: [
          { name: 'default', slots: [{ name: 's1', attachments: [{ name: 'm1', deform: [{ time: 0, vertices: [1, -1, 2, 0, -1, 2, 0, -2] }, { time: 1, vertices: [-2, 1, 0, 3, 2, -1, 1, 1] }] }] }] },
        ],
        drawOrder: [
          { time: tFirst, offsets: [{ slot: 's0', offset: 3 }, { slot: 's4', offset: -3 }] },
          { time: 0.45, offsets: [{ slot: 's1', offset: 2 }, { slot: 's2', offset: -1 }] },
          { time: 0.7, offsets: [] },
          { time: 0.85, offsets: [{ slot: 's4', offset: -4 }, { slot: 's0', offset: 2 }] },
        ],
      },
      {
        name: 'sliderOrder1',
        duration: 1,
        drawOrder: [
          { time: sFirst, offsets: [{ slot: 's2', offset: 2 }, { slot: 's4', offset: -2 }] },
          { time: 0.6, offsets: [{ slot: 's0', offset: 4 }] },
        ],
      },
      {
        name: 'sliderOrder2',
        duration: 1,
        drawOrder: [
          { time: 0.4, offsets: [{ slot: 's1', offset: 3 }, { slot: 's4', offset: -4 }] },
          { time: 0.7, offsets: [] },
        ],
      },
    ],
  });
}

interface DarkColourProbeOptions {
  readonly timelineKind: 'rgba2' | 'rgb2';
  readonly curveKind: 'linear' | 'stepped' | 'bezier';
  readonly firstKeyTime: number;
  readonly sliderMix?: number;
  readonly overlap?: boolean;
}

export function darkColourProbe(opts: DarkColourProbeOptions): string {
  const rect = { width: 14, height: 14, offsetX: 0, offsetY: 0, originalWidth: 14, originalHeight: 14 };
  const channels = opts.timelineKind === 'rgba2' ? 7 : 6;
  const curve0 = opts.curveKind === 'stepped'
    ? 'stepped'
    : opts.curveKind === 'bezier'
      ? Array.from({ length: channels * 4 }, (_, i) => (i % 4 === 0 ? 0.25 : i % 4 === 2 ? 0.75 : i % 2 === 1 ? -0.35 : 1.35))
      : undefined;
  const keys = opts.timelineKind === 'rgba2'
    ? [
        { time: opts.firstKeyTime, light: '204080cc', dark: '103050', ...(curve0 !== undefined ? { curve: curve0 } : {}) },
        { time: 0.65, light: 'e0a03066', dark: '90c0f0' },
        { time: 0.95, light: '40c070ff', dark: 'f04020' },
      ]
    : [
        { time: opts.firstKeyTime, light: '306090', dark: '153555', ...(curve0 !== undefined ? { curve: curve0 } : {}) },
        { time: 0.65, light: 'd08040', dark: '85b5e5' },
        { time: 0.95, light: '50b060', dark: 'e03010' },
      ];
  const slot0Timelines: Array<Record<string, unknown>> = [{ name: opts.timelineKind, keys }];
  if (opts.overlap) {
    slot0Timelines.push(
      opts.timelineKind === 'rgb2'
        ? { name: 'alpha', keys: [{ time: 0.1, value: 0.35 }, { time: 0.8, value: 0.9 }] }
        : { name: 'rgb2', keys: [{ time: 0.5, light: 'ff2040', dark: '084888' }, { time: 0.9, light: '20ff80', dark: '884808' }] },
    );
  }
  const constraints: Array<Record<string, unknown>> = opts.sliderMix === undefined
    ? []
    : [{
        kind: 'slider', name: 'tintSlider', animation: 'sliderTint', bone: 'dial',
        property: 'rotate', local: true, from: 0, to: 0, scale: 0.01, mix: opts.sliderMix, loop: false,
      }];
  return probeModel({
    bones: [
      { name: 'root' },
      { name: 'a', parent: 'root', x: 8, y: -3, rotation: 12 },
      { name: 'dial', parent: 'root', rotation: 45 },
      { name: 'off', parent: 'root', skinRequired: true },
    ],
    slots: [
      { name: 's0', bone: 'a', setup: 'r0', color: 'c08040d0', dark: '224466' },
      { name: 's1', bone: 'a', setup: 'r1', color: '80c0ffaa', dark: '553311' },
      { name: 's2', bone: 'root', setup: 'r2', color: 'ffffff80' },
      { name: 'sOff', bone: 'off', setup: 'rOff', color: 'ff00ffFF', dark: '112233' },
    ],
    attachments: {
      s0: { r0: { kind: 'region', width: 14, height: 14, atlas: rect } },
      s1: { r1: { kind: 'region', width: 14, height: 14, atlas: rect } },
      s2: { r2: { kind: 'region', width: 14, height: 14, atlas: rect } },
      sOff: { rOff: { kind: 'region', width: 14, height: 14, atlas: rect } },
    },
    constraints,
    animations: [
      {
        name: 'tint',
        duration: 1,
        bones: [
          { name: 'a', timelines: [{ name: 'rotate', keys: [{ time: 0, value: 0 }, { time: 1, value: 30 }] }] },
          { name: 'dial', timelines: [{ name: 'rotate', keys: [{ time: 0, value: 10 }, { time: 0.5, value: 55 }, { time: 1, value: 95 }] }] },
        ],
        slots: [
          { name: 's0', timelines: slot0Timelines },
          { name: 's1', timelines: [{ name: opts.timelineKind === 'rgba2' ? 'rgb2' : 'rgba2', keys: opts.timelineKind === 'rgba2' ? [{ time: 0, light: '105090', dark: '604020' }, { time: 1, light: '905010', dark: '204060' }] : [{ time: 0, light: '105090aa', dark: '604020' }, { time: 1, light: '905010ff', dark: '204060' }] }] },
          { name: 's2', timelines: [{ name: 'rgba', keys: [{ time: 0, color: '4080c0ff' }, { time: 1, color: 'c0804040' }] }] },
          { name: 'sOff', timelines: [{ name: 'rgba2', keys: [{ time: 0, light: '00ff00ff', dark: 'ffffff' }] }] },
        ],
        drawOrder: [{ time: 0.35, offsets: [{ slot: 's0', offset: 2 }] }],
      },
      {
        name: 'sliderTint',
        duration: 1,
        slots: [
          {
            name: 's0',
            timelines: [
              {
                name: opts.timelineKind,
                keys: opts.timelineKind === 'rgba2'
                  ? [{ time: 0.25, light: 'ff102080', dark: '0585f5' }, { time: 0.85, light: '10ff40ff', dark: 'f58505' }]
                  : [{ time: 0.25, light: 'ff1020', dark: '0585f5' }, { time: 0.85, light: '10ff40', dark: 'f58505' }],
              },
            ],
          },
          {
            name: 's1',
            timelines: [
              { name: 'rgb2', keys: [{ time: 0.15, light: '8020f0', dark: '129abc' }, { time: 0.9, light: '20f080', dark: 'cba921' }] },
            ],
          },
        ],
      },
    ],
  });
}
