import { Buffer } from 'node:buffer';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { readModel, underNoSkin, underSkin, type CompiledDocument } from '../../src/core/index.ts';
import { physicsClockStep, setupPoseIn, walkIn } from '../../src/core/raw.ts';
import { openTrack } from '../../src/core/track.ts';
import type { ModelBone } from '../../src/model.ts';
import { compileRuntime, RuntimePose, type RuntimeAnimation } from '../../src/runtime/index.ts';
import { LOCALS, WORLDS } from '../../src/runtime/model.ts';
import { probeModel, runtimePoserCases } from '../../tools/runtime_poser_cases.ts';
import { runtimeStage1Cases } from '../../tools/runtime_stage1_cases.ts';
import { runtimeStage2Cases } from '../../tools/runtime_stage2_cases.ts';
import { runtimeStage3Cases } from '../../tools/runtime_stage3_cases.ts';
import { codeOnly } from '../support/code-only.ts';
import { coreTreeProblems, specifiersOf, srcPopulation } from '../support/core-source-scan.ts';
import { harnessTemp } from '../support/harness-temp.ts';
import { firstFew, probeDetail, reportCase } from '../support/report.ts';
import { ROOT } from '../support/root.ts';
import { seededRandom } from '../support/seeded-draws.ts';

function mixedPhysicsScene(): { probes: string[]; detail: string } {
  const scene = [true, false].map((physics) => {
    const ik = { kind: 'ik', name: 'aim', bones: ['arm'], target: 'root', mix: 0.25 };
    const spring = { kind: 'physics', name: 'j', bone: 'spring', x: 1, y: 1, rotate: 0.7, fps: 120, wind: 0.4, gravity: 1.1, mix: 0 };
    const atlas = { width: 10, height: 10, offsetX: 0, offsetY: 0, originalWidth: 10, originalHeight: 10 };
    const text = probeModel({
      bones: [{ name: 'root', rotation: 13 }, { name: 'arm', parent: 'root', x: -5 }, { name: 'spring', parent: 'root', x: 7, y: 3, length: 20 }],
      slots: [{ name: 's', bone: 'spring', setup: 'p' }],
      attachments: { s: { p: { kind: 'region', width: 10, height: 10, atlas } } },
      constraints: physics ? [ik, spring] : [ik],
      events: [{ name: 'cue' }],
      animations: [{
        name: 'a', duration: 1,
        bones: [{ name: 'root', timelines: [{ name: 'rotate', keys: [{ time: 0, value: 0 }, { time: 1, value: 70 }] }] }],
        // The plain rig can still carry global physics keys with no targets.
        constraints: { ik: [], transform: [], path: [], slider: [], physics: [{ name: physics ? 'j' : '*', timelines: [
          { name: 'mix', keys: [{ time: 0, value: 0, curve: 'stepped' }, { time: 0.25, value: 1 }] },
          { name: 'reset', keys: [{ time: 0.5 }, { time: 0.875 }] },
        ] }] },
        events: [{ time: 0.25, name: 'cue' }, { time: 0.625, name: 'cue' }],
      }],
    });
    const model = compileRuntime(underSkin(readModel(text), 'default'));
    const pose = new RuntimePose(model, { clock: physicsClockStep });
    const baseline = new RuntimePose(model, { clock: physicsClockStep });
    // The unguarded physicsValues from main at 9c0fdc6e. Run it on a separate
    // pose so the reference uses local floating-point results and never the guard under test.
    baseline['physicsValues'] = function (this: RuntimePose, anim: RuntimeAnimation | null, t: number, resets: boolean): void {
      const cs = this.model.constraints;
      for (let k = 0; k < cs.length; k++) {
        const c = cs[k];
        if (c.kind !== 'physics') continue;
        const r = this['physicsRecords'][k]!;
        r.inertia = c.setup.inertia; r.strength = c.setup.strength; r.damping = c.setup.damping;
        r.massInverse = c.setup.massInverse; r.wind = c.setup.wind; r.gravity = c.setup.gravity; r.mix = c.setup.mix;
      }
      if (anim !== null) this['physicsTimelines'](anim.physics, t, 1, false, true, resets);
      if (resets) this['physicsLast'] = t;
    };
    return { physics, pose, baseline };
  });

  const probes: string[] = [];
  let frames = 0, bytes = 0, differentWorlds = 0;
  const fields = ['locals', 'world', 'light', 'dark', 'shown', 'drawOrder', 'vertices', 'deform'] as const;
  const asBytes = (values: Float64Array | Int32Array): Buffer => Buffer.from(values.buffer, values.byteOffset, values.byteLength);
  const clocks = (pose: RuntimePose, physics: boolean): Float64Array => new Float64Array([
    pose.trackTime, pose.time, pose.physicsTime, ...(physics ? [pose['physicsLast']] : []),
  ]);
  const frame = (label: string, apply: (pose: RuntimePose) => void): void => {
    frames++;
    for (const { physics, pose, baseline } of scene) {
      apply(pose); apply(baseline);
      pose.computeVertices(); baseline.computeVertices();
      const compare = (name: string, actual: Buffer, expected: Buffer): void => {
        bytes += expected.length;
        if (!actual.equals(expected)) probes.push(`${label}, ${physics ? 'physics' : 'no physics'}, ${name}: differs from main`);
      };
      for (const field of fields) compare(field, asBytes(pose[field]), asBytes(baseline[field]));
      compare(physics ? 'clocks and reset cursor' : 'clocks', asBytes(clocks(pose, physics)), asBytes(clocks(baseline, physics)));
      compare('events', Buffer.from(JSON.stringify(pose.events)), Buffer.from(JSON.stringify(baseline.events)));
    }
    if (!asBytes(scene[0].baseline.world).equals(asBytes(scene[1].baseline.world))) differentWorlds++;
  };

  frame('setup', (pose) => pose.setupPose('reset'));
  for (const { pose, baseline } of scene) { pose.setAnimation('a'); baseline.setAnimation('a'); }
  for (const [i, dt] of [0.125, 0.125, 0.125, 0.25].entries()) frame(`step ${i + 1}`, (pose) => pose.step(dt));
  frame('backward seek with physics', (pose) => pose.apply(0.375, 'update'));
  frame('wrap', (pose) => pose.step(0.5));
  frame('static seek', (pose) => pose.apply(0.75));
  frame('restore', (pose) => pose.restore('a', 2.375, 0.375));
  for (const [i, dt] of [0.125, 0.25, 0.375].entries()) frame(`restored step ${i + 1}`, (pose) => pose.step(dt));
  if (differentWorlds === 0) probes.push('the reference physics never moved either rig away from the other');
  return { probes, detail: `${frames} scene frames, two rigs, ${bytes} bytes against main; ${differentWorlds} frames with different physics and plain world transforms; setup, stepped clock, loop wrap, seeks and restore` };
}

function sameFloatBytes(actual: Float64Array, expected: Float64Array): boolean {
  const bytes = new Uint8Array(actual.buffer, actual.byteOffset, actual.byteLength);
  const want = new Uint8Array(expected.buffer, expected.byteOffset, expected.byteLength);
  return bytes.length === want.length && bytes.every((value, i) => value === want[i]);
}

function deformResetCases(say: (name: string, probes: string[], detail: string) => void): void {
  const source = {
    kind: 'mesh', uvs: [0, 0, 1, 0, 0, 1], triangles: [0, 1, 2],
    vertices: { weighted: false, xy: [1, 2, 11, 2, 1, 12] },
  };
  const other = { ...source, vertices: { weighted: false, xy: [20, 2, 30, 2, 20, 12] } };
  const bones = [{ name: 'root' }];
  const meshSlot = { name: 'mesh', bone: 'root', setup: 'source' };
  const deformAt = (time: number) => [{ name: 'default', slots: [{ name: 'mesh', attachments: [{ name: 'source', deform: [{ time, vertices: [3, -1] }] }] }] }];
  const deform = deformAt(0);
  // The key shifts the first setup vertex from (1, 2) to (4, 1).
  const held = new Float64Array([4, 1, 11, 2, 1, 12]);
  const switchAt = (keys: Array<{ time: number; name: string }>) => [
    { name: 'mesh', timelines: [{ name: 'attachment', keys }] },
  ];
  const doc = underNoSkin(readModel(probeModel({
    bones,
    slots: [meshSlot, { name: 'link', bone: 'root', setup: 'linked' }],
    attachments: {
      mesh: { source, other },
      link: { linked: { kind: 'linkedmesh', skin: 'default', slot: 'mesh', source: 'source', timelines: true } },
    },
    animations: [
      { name: 'walk', duration: 1, bones: [{ name: 'root', timelines: [{ name: 'translatex', keys: [{ time: 0, value: 0 }, { time: 1, value: 8 }] }] }] },
      { name: 'bend', duration: 1, attachments: deform, slots: switchAt([{ time: 0, name: 'source' }, { time: 0.5, name: 'other' }]) },
      { name: 'late-bend', duration: 1, attachments: deformAt(0.5) },
      { name: 'swap', duration: 1, slots: switchAt([{ time: 0, name: 'other' }]) },
    ],
  })));
  const model = compileRuntime(doc);
  const sequence = [
    { name: 'walk', time: 0.25, mesh: 'source', deformed: [] },
    { name: 'bend', time: 0.25, mesh: 'source', deformed: ['source', 'linked'] },
    { name: 'walk', time: 0.25, mesh: 'source', deformed: [] },
    { name: 'walk', time: 0.5, mesh: 'source', deformed: [] },
    { name: 'bend', time: 0.25, mesh: 'source', deformed: ['source', 'linked'] },
    { name: 'bend', time: 0.75, mesh: 'other', deformed: ['linked'] },
    { name: 'bend', time: 0.25, mesh: 'source', deformed: ['source', 'linked'] },
  ];
  const transitions: string[] = [];
  if (model.deformCount !== 3 * held.length || model.animation('walk').deforms.length !== 0) transitions.push('expected three deform ranges and no walk deform timelines');
  for (const [end, frame] of sequence.entries()) {
    // Replay each prefix so the raw-byte read happens only after the transition under test.
    const pose = new RuntimePose(model);
    let current = '';
    for (let i = 0; i <= end; i++) {
      const { name, time } = sequence[i];
      if (name !== current) {
        pose.setAnimation(name);
        current = name;
      }
      pose.apply(time);
      pose.computeVertices();
    }
    const where = `frame ${end + 1} ${frame.name}@${frame.time}`;
    const shown = Array.from(pose.shown, index => model.attachments[index]?.placeholder);
    if (shown[0] !== frame.mesh || shown[1] !== 'linked') transitions.push(`${where}: shown ${shown.join(', ')}, expected ${frame.mesh}, linked`);
    const expected = new Float64Array(model.deformCount);
    for (const at of model.attachments) if (frame.deformed.includes(at.placeholder)) expected.set(held, at.deformOffset);
    if (!sameFloatBytes(pose.deform, expected)) transitions.push(`${where}: raw deform bytes differ`);

    const oracle = openTrack(doc, frame.name, { loop: false, reset: 'animation' }).step(frame.time);
    if (oracle.drawn.length !== 2) transitions.push(`${where}: oracle drew ${oracle.drawn.length} rows, expected 2`);
    for (const draw of oracle.drawn) {
      const slot = model.slots.findIndex(s => s.name === draw.slot);
      const at = model.attachments[pose.shown[slot]];
      if (!at || at.name !== draw.attachment || !sameFloatBytes(pose.vertices.subarray(at.offset, at.offset + at.count), Float64Array.from(draw.vertices))) {
        transitions.push(`${where}: ${draw.slot}/${draw.attachment} vertex bytes differ from the oracle`);
      }
    }
  }
  say('RP60_DEFORM_RESET_PRESERVES_BYTES_ACROSS_WALK_AND_LINKED_SWITCHES', transitions,
    `issue #1835: ${sequence.length} frames with walk → deform → walk → deform, attachment switches in both directions and an inheriting linked mesh; full deform buffer against expected bytes and both live vertex rows against the raw oracle at every frame`);

  const borrowed = new RuntimePose(model);
  borrowed.setAnimation('walk');
  borrowed.apply(0.25);
  const raw = borrowed.deform;
  const alias = new Float64Array(raw.buffer, raw.byteOffset, raw.length);
  alias[0] = -0;
  alias[1] = 19;
  borrowed.apply(0.5);
  const aliasProbes: string[] = [];
  const zero = new Float64Array(model.deformCount);
  if (!sameFloatBytes(alias, zero)) aliasProbes.push('walk did not clear caller-written -0 and 19 in the original buffer');
  borrowed.setupPose();
  borrowed.setAnimation('walk');
  alias[0] = 23;
  borrowed.apply(0.75);
  if (!sameFloatBytes(alias, zero)) aliasProbes.push('walk after setup and animation selection did not clear the original alias without borrowing again');
  if (borrowed.deform !== raw) aliasProbes.push('deform buffer identity changed');
  if (!(Object.getOwnPropertyDescriptor(borrowed, 'deform') === undefined)) aliasProbes.push('deform is an own property');
  say('RP61_WALK_CLEARS_BYTES_WRITTEN_THROUGH_A_BORROWED_DEFORM_BUFFER', aliasProbes,
    'issue #1835: write through a Float64Array alias between deform-free frames, including after setup and animation selection with no fresh borrow; every byte returns to +0 in the same buffer, with no own deform property');

  const sliderNames = ['write', 'hide', 'show'];
  const sliderModel = compileRuntime(underNoSkin(readModel(probeModel({
    bones,
    slots: [meshSlot],
    attachments: { mesh: { source, other } },
    constraints: sliderNames.map(name => ({ kind: 'slider', name, animation: name, time: 0, mix: 1 })),
    animations: [
      { name: 'write', duration: 1, attachments: deform },
      { name: 'hide', duration: 1, slots: switchAt([{ time: 0, name: 'other' }]) },
      { name: 'show', duration: 1, slots: switchAt([{ time: 0, name: 'source' }]) },
      { name: 'walk', duration: 1, constraints: { ik: [], transform: [], path: [], physics: [], slider: sliderNames.map(name => ({
        name, timelines: [{ name: 'mix', keys: [{ time: 0, value: 1, curve: 'stepped' }, { time: 0.5, value: 0 }] }],
      })) } },
    ],
  }))));
  const slider = new RuntimePose(sliderModel);
  slider.setAnimation('walk');
  slider.apply(0.25);
  slider.computeVertices();
  const sliderSource = sliderModel.attachments[sliderModel.slots[0].setupAttachment];
  const drawn = slider.vertices.slice(sliderSource.offset, sliderSource.offset + sliderSource.count);
  // Inspect a parallel pose so borrowing the buffer cannot affect the tested reset.
  const witness = new RuntimePose(sliderModel);
  witness.setAnimation('walk');
  witness.apply(0.25);
  const written = witness.deform.subarray(sliderSource.deformOffset, sliderSource.deformOffset + held.length);
  const sliderProbes: string[] = [];
  if (slider.shown[0] !== sliderModel.slots[0].setupAttachment || !sameFloatBytes(written, held)) sliderProbes.push('sliders did not leave deform bytes on the re-selected source mesh');
  slider.apply(0.75);
  slider.computeVertices();
  const after = slider.vertices.subarray(sliderSource.offset, sliderSource.offset + sliderSource.count);
  if (slider.shown[0] !== sliderModel.slots[0].setupAttachment || !sameFloatBytes(drawn, after)) sliderProbes.push('expected the setup mesh and identical vertices before and after the sliders turn off');
  if (!sameFloatBytes(slider.deform, new Float64Array(sliderModel.deformCount))) sliderProbes.push('slider deform bytes survived into the zero-mix walk frame');
  say('RP62_WALK_CLEARS_SLIDER_DEFORM_BYTES_AFTER_ATTACHMENT_FLAGS_CLEAR', sliderProbes,
    'issue #1835: one slider writes deform and two others switch away and back, leaving raw bytes with no active deform; next frame disables all sliders and must clear those bytes');

  // Borrow only the witness's buffer so it takes the old every-frame reset path.
  const unexposed = new RuntimePose(model);
  const alwaysReset = new RuntimePose(model);
  const witnessBytes = alwaysReset.deform;
  for (const pose of [unexposed, alwaysReset]) {
    pose.setAnimation('walk');
    pose.apply(0);
    pose.computeVertices();
  }
  const frames = [
    { name: 'walk', time: 0.25, fills: 0 },
    { name: 'late-bend', time: 0.25, fills: 0 },
    { name: 'late-bend', time: 0.75, fills: 1 },
    { name: 'walk', time: 0.25, fills: 1 },
    { name: 'walk', time: 0.5, fills: 0 },
    { name: 'swap', time: 0.25, fills: 1 },
    { name: 'swap', time: 0.5, fills: 0 },
    { name: 'walk', time: 0.5, fills: 1 },
    { name: 'walk', time: 0.75, fills: 0 },
    { name: 'walk', time: 0.75, fills: 1, shown: -1 },
  ];
  const fillProbes: string[] = [];
  const prototype = Float64Array.prototype;
  const fill = prototype.fill;
  const descriptor = Object.getOwnPropertyDescriptor(prototype, 'fill');
  let fills = 0;
  Object.defineProperty(prototype, 'fill', {
    configurable: true,
    value(this: Float64Array, value: number, start?: number, end?: number): Float64Array {
      if (this.length === model.deformCount) fills++;
      return fill.call(this, value, start, end);
    },
  });
  try {
    let current = 'walk';
    for (const frame of frames) {
      if (frame.name !== current) {
        unexposed.setAnimation(frame.name);
        alwaysReset.setAnimation(frame.name);
        current = frame.name;
      }
      if (frame.shown !== undefined) {
        unexposed.shown[0] = frame.shown;
        alwaysReset.shown[0] = frame.shown;
      }
      alwaysReset.apply(frame.time);
      alwaysReset.computeVertices();
      fills = 0;
      unexposed.apply(frame.time);
      unexposed.computeVertices();
      const where = `${frame.name}@${frame.time}`;
      if (fills !== frame.fills) fillProbes.push(`${where}: ${fills} deform fills, expected ${frame.fills}`);
      if (unexposed.shown.some((at, slot) => at !== alwaysReset.shown[slot]) ||
          !sameFloatBytes(unexposed.world, alwaysReset.world) || !sameFloatBytes(unexposed.vertices, alwaysReset.vertices)) {
        fillProbes.push(`${where}: attachments, world or vertex bytes differ from the every-frame reset`);
      }
    }
  } finally {
    if (descriptor === undefined) Reflect.deleteProperty(prototype, 'fill');
    else Object.defineProperty(prototype, 'fill', descriptor);
  }
  if (!sameFloatBytes(unexposed.deform, witnessBytes)) fillProbes.push('final raw deform bytes differ from the every-frame reset');
  say('RP63_UNEXPOSED_POSE_SKIPS_DEFORM_FILLS_ONLY_WHEN_UNNEEDED', fillProbes,
    `issue #1835: ${frames.length} frames with scoped Float64Array.fill counting and byte parity against an always-reset pose; skips before a deform key and on stable attachments, resets after a caller edit to shown`);
}

function runtimePoseOwnShape(): string[] {
  // Frozen browser key order from the issue #1835 structural measurement.
  const expectedKeys = [
    'trackTime', 'time', 'fired', 'eventTime', 'current', 'pathSegmentEnds', 'w',
    'physicsTime', 'physicsLast', 'physicsPhase', 'physicsReady', 'environment',
    'model', 'clipping', 'clock', 'hasPhysics', 'physicsStates', 'physicsRecords',
    'sliderTime', 'sliderMix', 'sliderAt', 'physicsScope', 'locals', 'world', 'light', 'dark',
    'shown', 'previousShown', 'hasAttachmentTimeline', 'drawOrder', 'vertices',
    'deformBuffer', 'deformExposed', 'deformWritten', 'deformReset', 'deformed', 'cursors',
    'ikMix', 'ikSoftness', 'ikFlags', 'mixes', 'pathValues', 'pathSlotSign', 'pathSpaces',
    'pathLengths', 'pathPositions', 'pathWorldPts', 'pathChain', 'pathCurveEnds',
    'changed', 'inWorld', 'changedMark', 'inWorldMark', 'below', 'visit',
  ];
  const model = compileRuntime(underNoSkin(readModel(probeModel({
    bones: [{ name: 'root' }],
    animations: [{ name: 'walk', duration: 1, bones: [{ name: 'root', timelines: [{ name: 'translatex', keys: [{ time: 0, value: 0 }, { time: 1, value: 8 }] }] }] }],
  }))));
  const fresh = new RuntimePose(model);
  const shapeProbes: string[] = [];
  const checkShape = (phase: string): void => {
    const actual = Reflect.ownKeys(fresh);
    const mismatch = expectedKeys.findIndex((key, i) => actual[i] !== key);
    if (mismatch === -1 && actual.length === expectedKeys.length) return;
    const index = mismatch === -1 ? expectedKeys.length : mismatch;
    shapeProbes.push(`${phase}: found ${actual.length} own keys, expected ${expectedKeys.length}; key at index ${index}: found ${String(actual[index])}, expected ${String(expectedKeys[index])}`);
  };
  checkShape('after construction');
  fresh.setAnimation('walk');
  fresh.apply(0.25);
  checkShape('after first apply');
  return shapeProbes;
}

function browserPoseShapeProbes(): string[] {
  const work = mkdtempSync(join(harnessTemp(), 'rigc-runtime-pose-shape-'));
  try {
    // Match the browser bundle's assignment-based class field initialization.
    const config = join(work, 'tsconfig.json');
    writeFileSync(config, JSON.stringify({ compilerOptions: { target: 'ESNext', useDefineForClassFields: false } }));
    const child = spawnSync(process.execPath, ['--tsconfig-override', config, join(ROOT, 'selftest', 'suites', 'runtime-poser.ts'), '--rp64-own-shape'], { encoding: 'utf8' });
    if (child.status === 0) return [];
    const detail = child.stderr?.trim();
    return detail ? detail.split('\n') : [child.error?.message ?? `shape probe exited ${child.signal ?? child.status}`];
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

function timelineTransitionModel(): CompiledDocument {
  const badge = (x: number) => ({
    kind: 'region', x, y: -1.25, rotation: 12, width: 8, height: 6,
    atlas: { width: 8, height: 6, originalWidth: 8, originalHeight: 6, offsetX: 0, offsetY: 0 },
  });
  return readModel(probeModel({
    bones: [
      { name: 'root', y: 3.5, rotation: 7 },
      { name: 'carrier', parent: 'root', x: 2.5, y: -3, scaleX: -1.25, scaleY: 0.75, shearY: 9 },
      { name: 'follower', parent: 'root', x: 3, y: 1, length: 14, rotation: 11 },
      { name: 'marker', parent: 'follower', x: 9, y: 4, rotation: -13 },
      { name: 'accent', parent: 'marker', x: 3.25, y: -2, skinRequired: true },
    ],
    slots: [{ name: 'path', bone: 'root', setup: 'curve' }, { name: 'badge', bone: 'marker', setup: 'mark' }],
    attachments: {
      path: { curve: {
        kind: 'path', closed: false, constantSpeed: true, vertexCount: 6, lengths: [42.5, 91.25],
        vertices: { weighted: false, xy: [-15, -5, 0, 0, 15, 8, 35, 22, 55, 18, 75, -6] },
      } },
      badge: { mark: badge(2) },
    },
    skins: [{ name: 'alt', bones: ['accent'], constraints: {}, attachments: { badge: { mark: badge(-4) } } }],
    constraints: [
      { kind: 'path', name: 'follow', bones: ['follower'], slot: 'path', positionMode: 'percent', spacingMode: 'length',
        rotateMode: 'chainScale', position: 0.15, spacing: 2.5, mixRotate: 0.85, mixX: 0.9, mixY: 0.75 },
      { kind: 'transform', name: 'mark', source: 'carrier', bones: ['marker'], localSource: true, localTarget: true,
        mixX: 0.5, properties: { x: { to: { x: { offset: 5 } } } } },
    ],
    animations: [
      { name: 'walk', duration: 1, bones: [{ name: 'carrier', timelines: [
        { name: 'translatex', keys: [
          { time: 0.25, value: 3.125, curve: [0.31, 6.25, 0.47, -1.625] },
          { time: 0.5, value: -4.375, curve: 'stepped' }, { time: 0.75, value: 7.125 }, { time: 1, value: 1.75 },
        ] },
        { name: 'scale', keys: [
          { time: 0.375, x: -0.625, y: -1.25 }, { time: 0.625, x: 1.375, y: 0.75, curve: 'stepped' },
          { time: 0.75, x: 0, y: 1.125 }, { time: 1, x: -1.125, y: -0.625 },
        ] },
      ] }], constraints: {
        ik: [], physics: [], slider: [],
        transform: [{ name: 'mark', keys: [
          { time: 0.25, mixX: 0.875 }, { time: 0.625, mixX: 0, curve: 'stepped' }, { time: 0.875, mixX: 0.75 },
        ] }],
        path: [{ name: 'follow', timelines: [
          { name: 'position', keys: [
            { time: 0.25, value: 0.2, curve: [0.33, 0.25, 0.52, 0.78] },
            { time: 0.625, value: 0.82, curve: 'stepped' }, { time: 0.875, value: 0.41 },
          ] },
          { name: 'spacing', keys: [{ time: 0.375, value: 1.125 }, { time: 0.875, value: 6.75 }] },
          { name: 'mix', keys: [
            { time: 0.25, mixRotate: 0.6, mixX: 0.85, mixY: 0.45 },
            { time: 0.625, mixRotate: 0, mixX: 0, mixY: 0, curve: 'stepped' },
            { time: 0.875, mixRotate: 0.9, mixX: 1, mixY: 0.75 },
          ] },
        ] }],
      } },
      { name: 'plain', duration: 1 },
      { name: 'linear', duration: 6, bones: [{ name: 'root', timelines: [
        { name: 'translatex', keys: [{ time: 0, value: 0, curve: 'linear' }, { time: 6, value: 1 }] },
      ] }] },
    ],
  }));
}

function timelineTransitionCases(): { probes: string[]; detail: string } {
  const doc = timelineTransitionModel();
  let view = underSkin(doc, 'default');
  let pose = new RuntimePose(compileRuntime(view));
  let animation = 'walk';
  let frames = 0, cells = 0;
  const probes: string[] = [];
  const check = (label: string, time: number, track: number, setup = false): void => {
    let locals: readonly ModelBone[] = [];
    const oracle = { readLocals: (bones: readonly ModelBone[]) => { locals = bones; } };
    // The base core scans keys from the start and solves a fresh pose. It reads
    // no runtime cursor, pose buffer, or clock. The fixture has no physics.
    const mode = { loop: false, keep: true };
    const expected = setup
      ? setupPoseIn(view, oracle, mode)
      : walkIn(view, animation, [time], oracle, 'animation', mode)[1];
    frames++;
    const show = (value: unknown): string => Object.is(value, -0) ? '-0' : String(value);
    const same = (field: string, actual: unknown, base: unknown): void => {
      cells++;
      if (!Object.is(actual, base)) probes.push(`${label} t=${time}: ${field} runtime ${show(actual)}, base ${show(base)}`);
    };
    same('animation time', pose.time, time);
    same('track time', pose.trackTime, track);
    same('local bone count', locals.length, expected.bones.length);
    for (const [i, bone] of expected.bones.entries()) {
      same(`bone ${i} name`, pose.model.boneNames[i], bone.name);
      same(`${bone.name} active`, pose.model.active[i], Number(bone.active));
      const local = locals[i];
      if (local !== undefined) {
        same(`local ${i} name`, local.name, bone.name);
        const fields = ['x', 'y', 'rotation', 'scaleX', 'scaleY', 'shearX', 'shearY'] as const;
        for (const [j, field] of fields.entries()) {
          same(`${bone.name} local ${field}`, pose.locals[i * LOCALS + j], local[field] ?? (field === 'scaleX' || field === 'scaleY' ? 1 : 0));
        }
      }
      const fields = ['a', 'b', 'c', 'd', 'worldX', 'worldY'] as const;
      for (const [j, field] of fields.entries()) same(`${bone.name} world ${field}`, pose.world[i * WORLDS + j], bone[field]);
    }
    pose.computeVertices();
    const badge = expected.drawn.find(draw => draw.slot === 'badge');
    const slot = pose.model.slots.findIndex(slot => slot.name === 'badge');
    const attachment = pose.model.attachments[pose.shown[slot]];
    if (badge === undefined || attachment === undefined) {
      probes.push(`${label} t=${time}: badge missing from runtime or base`);
    } else {
      same('badge attachment', attachment.name, badge.attachment);
      same('badge coordinate count', attachment.count, badge.vertices.length);
      for (const [i, value] of badge.vertices.entries()) same(`badge coordinate ${i}`, pose.vertices[attachment.offset + i], value);
    }
  };

  pose.setupPose();
  check('initial setup', 0, 0, true);
  pose.setAnimation(animation);
  for (const t of [0, 0.25, 0.40625, 0.5625, 0.625, 0.75, 0.9375, 0.40625, 0.125]) {
    pose.apply(t);
    check('forward then backward seek', t, 0);
  }
  pose.step(0.9375);
  check('last segment before wrap', 0.9375, 0.9375);
  pose.step(0.1875);
  check('wrap before first key', 0.125, 1.125);
  pose.step(0.375);
  check('continue through late keys', 0.5, 1.5);
  for (const skin of ['alt', 'default']) {
    const { trackTime, time } = pose;
    view = underSkin(doc, skin);
    pose = new RuntimePose(compileRuntime(view));
    pose.restore(animation, trackTime, time);
    check(`restore ${skin} skin`, 0.5, 1.5);
    pose.apply(0.125);
    check(`backward seek in ${skin} skin`, 0.125, 1.5);
    pose.apply(0.5);
    check(`return to keyed pose in ${skin} skin`, 0.5, 1.5);
  }
  pose.setupPose();
  check('setup after constrained animation', 0, 1.5, true);
  pose.setAnimation(animation);
  pose.apply(0.9375);
  check('restart after setup', 0.9375, 0);
  animation = 'plain';
  pose.setAnimation(animation);
  pose.apply(0.5);
  check('change to unkeyed animation', 0.5, 0);
  animation = 'linear';
  pose.setAnimation(animation);
  pose.apply(6);
  check('linear last key', 6, 0);
  // 5 / 6 and 5 * (1 / 6) differ by one ULP at setup x = +0.
  pose.apply(5);
  check('linear backward seek', 5, 0);
  return {
    probes,
    detail: `${frames} ordered poses / ${cells} exact comparisons of clocks, bone locals and world transforms, and drawn badge vertices; late keys, signed scale including -0, keyed path and transform mixes, wrap, seek, setup, animation and skin changes`,
  };
}

// ---------------------------------------------------------------------------
// the runtime poser (issue #1591)
// ---------------------------------------------------------------------------
function runRuntimePoserSuite(): number {
  console.log('\n── the runtime poser: a production in-place poser held equal to the oracle at tolerance 0 by core_gate\'s third dumper (issue #1591) ──');
  let bad = 0;
  const why = 'issue #1591: the runtime poser is a second implementation of every construct it covers, so it is held to the oracle at tolerance 0 rather than trusted, and every construct it does not cover is refused by name';
  const say = (name: string, probes: string[], detail: string): void => {
    bad += reportCase(name, probes.length === 0, probeDetail(probes.length === 0, probes, detail), why);
  };
  const mixed = mixedPhysicsScene();
  say('RP59_MIXED_PHYSICS_SCENE_MATCHES_MAIN_THROUGH_STEP_AND_SEEK', mixed.probes, mixed.detail);
  const root = ROOT;
  const work = mkdtempSync(join(harnessTemp(), 'rigc-runtime-poser-'));
  try {
    runtimeStage1Cases(say);
    runtimeStage2Cases(say);
    runtimeStage3Cases(say);
    runtimePoserCases(say, { root, work, random: seededRandom });
  } finally {
    rmSync(work, { recursive: true, force: true });
  }

  // --- RP10: src/runtime/ links nothing from spine-core and nothing impure, and the oracle does not import it --
  {
    const population = srcPopulation(root);
    const probes = coreTreeProblems(population, 'src/runtime/');
    const files = [...population.keys()].filter((p) => p.startsWith('src/runtime/'));
    const base = population.get('src/runtime/model.ts') ?? '';
    const plants: Array<[string, string]> = [
      ['a value import of the runtime package', `${base}\nimport { Skeleton } from '@esotericsoftware/spine-core';\n`],
      ['a type import of the runtime package', `${base}\nimport type { Skeleton } from '@esotericsoftware/spine-core';\n`],
      ['a clock', `${base}\nconst at = performance.now();\n`],
      ['a module outside src/', `${base}\nimport { r } from '../../tools/pose_oracle.ts';\n`],
      ['a src module that links the runtime package', `${base}\nimport { validate } from '../validate.ts';\n`],
    ];
    for (const [label, text] of plants) {
      const planted = new Map(population);
      planted.set('src/runtime/model.ts', text);
      if (coreTreeProblems(planted, 'src/runtime/').length <= probes.length) probes.push(`${label}, planted in src/runtime/model.ts, raised nothing`);
    }
    // The oracle is the reference: no file under src/core/ reaches the runtime poser, so the two are not checking each other's assumptions.
    const oracleImports = (pop: ReadonlyMap<string, string>): string[] => [...pop].filter(([p]) => p.startsWith('src/core/')).flatMap(([p, text]) => specifiersOf(codeOnly(text)).filter(({ spec }) => spec.startsWith('.') && join(dirname(p), spec).split('\\').join('/').startsWith('src/runtime/')).map(({ spec }) => `${p} imports "${spec}"`));
    probes.push(...oracleImports(population));
    const reached = new Map(population);
    reached.set('src/core/raw.ts', `${population.get('src/core/raw.ts') ?? ''}\nimport { RuntimePose } from '../runtime/index.ts';\n`);
    if (oracleImports(reached).length === 0) probes.push('an import of the runtime poser planted in src/core/raw.ts was not seen');
    say(
      'RP10_SRC_RUNTIME_LINKS_NOTHING_FROM_SPINE_CORE_NOTHING_IMPURE_AND_THE_ORACLE_DOES_NOT_IMPORT_IT',
      probes,
      `${files.length} file(s) under src/runtime/ and the src/ modules they reach by value: no import of the runtime package, as a value or a type, no child process, network, file system or clock, nothing outside src/; ${plants.length} plants each raise a problem; no file under src/core/ imports src/runtime/, and one planted there is seen`,
    );
  }
  deformResetCases(say);
  say('RP64_RUNTIME_POSE_OWN_KEYS_KEEP_EXACT_ORDER_THROUGH_FIRST_APPLY', browserPoseShapeProbes(),
    'issue #1835: 55 ordered own keys immediately after construction and after the first walk apply, with the browser bundle’s class field initialization');
  {
    const { probes, detail } = timelineTransitionCases();
    bad += reportCase(
      'RP57_ORDERED_TIMELINE_TRANSITIONS_MATCH_BASE_ORACLE_BIT_FOR_BIT',
      probes.length === 0,
      probeDetail(probes.length === 0, firstFew(probes, 'differences'), detail, () => `${probes.length} differences from the base core poser`),
      'issue #1841: the same runtime pose must agree bit for bit with a fresh base core pose through ordered timeline and state changes',
    );
  }
  return bad;
}

if (import.meta.main && process.argv[2] === '--rp64-own-shape') {
  const probes = runtimePoseOwnShape();
  if (probes.length > 0) {
    console.error(probes.join('\n'));
    process.exitCode = 1;
  }
}

export { runRuntimePoserSuite };
