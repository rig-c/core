import { probeDetail } from '../../../support/report.ts';
import { coreRefusal } from '../../../support/model-probes.ts';
import { seededRandom } from '../../../support/seeded-draws.ts';
import { poseSetup, readModel } from '../../../../src/core/index.ts';
import { deformAt, sequenceFrameAt } from '../../../../src/core/deform.ts';
import { type CoreContext, type Obj, type RAnim, type RAtt, type RSpec } from '../context.ts';
import { type runCc } from '../cc.ts';
import { type runClAfterCorpus } from '../cl.ts';
import { type CdFixtures } from './fixtures.ts';

export function runCdDeformCore(
  { pickOf }: ReturnType<typeof runCc>,
  { parent, say }: CoreContext,
  {
    remainderPair,
    remainderCompare,
    blocksSkipped,
    cdModels,
    dec5,
    FORTY_IRR,
    randomMesh,
    randomDeformKeys,
    deformLengthOf,
    deformEndOne,
    deformDoubleSum,
    deformWeightedAsPositions,
  }: CdFixtures,
  DENSE: ReturnType<typeof runClAfterCorpus>['DENSE'],
): void {
  // --- CD01: readModel reads the attachment, draw-order and event timelines and refuses each plant by name --
  if (parent) {
    const probes: string[] = [];
    const base: RSpec = {
      bones: [{ name: 'root' }],
      slots: [{ name: 's', bone: 'root', attachment: 'm' }, { name: 'r', bone: 'root', attachment: 'q' }, { name: 'o', bone: 'root' }],
      skins: { default: { s: { m: { kind: 'mesh', xy: [0, 0, 4, 0, 4, 4] } }, r: { q: { kind: 'region', path: 'seq', frames: 3 } } } },
      events: { e: { int: 1 } },
      anims: { a: { deform: [{ slot: 's', attachment: 'm', keys: [{ time: 0, offset: 2, vertices: [1, 2] }, { time: 1 }] }], sequence: [{ slot: 'r', attachment: 'q', keys: [{ time: 0, mode: 'loop', index: 2, delay: 0.1 }] }], drawOrder: [{ time: 0, offsets: [{ slot: 's', offset: 2 }] }, { time: 1 }], events: [{ time: 0, name: 'e' }, { time: 0, name: 'e', string: 'x' }] } },
    };
    const pair = remainderPair(base);
    const read = coreRefusal(pair.model);
    if (read !== '') probes.push(`the base document was refused: ${read}`);
    type Doc = { animations: Array<{ attachments: Array<{ name: string; slots: Array<{ name: string; attachments: Array<Obj> }> }>; drawOrder: Obj[]; events: Obj[] }>; skins: Array<{ attachments: Record<string, Record<string, Obj>> }>; events: Obj[] };
    const plant = (edit: (d: Doc) => void): string => {
      const d = JSON.parse(pair.model) as Doc;
      edit(d);
      return JSON.stringify(d);
    };
    const att = (d: Doc, slot: string): Obj => d.animations[0].attachments[0].slots.find((s) => s.name === slot)?.attachments[0] as Obj;
    const plants: Array<[string, string, string]> = [
      ['a deform on a region', plant((d) => (att(d, 'r').deform = [{ time: 0 }])), 'a deform keys the vertices of a mesh, bounding box, clipping or path attachment, and this one is a region'],
      ['a run past the end', plant((d) => (att(d, 's').deform = [{ time: 0, offset: 5, vertices: [1, 2] }])), 'the run starts at 5 and is 2 long, past the 6 numbers'],
      ['an offset with no run', plant((d) => (att(d, 's').deform = [{ time: 0, offset: 1 }])), 'offset 1 with no vertices'],
      ['a deform curve of two channels', plant((d) => (att(d, 's').deform = [{ time: 0, curve: [0, 0, 1, 1, 0, 0, 1, 1] }, { time: 1 }])), 'not "stepped" nor 4 finite numbers'],
      ['an attachment no skin files', plant((d) => (att(d, 's').name = 'nothing')), 'skin "default" files no attachment "nothing" under slot "s"'],
      ['a sequence on a mesh with no series', plant((d) => (att(d, 's').sequence = [{ time: 0 }])), 'this mesh carries no sequence'],
      ['an index past the series', plant((d) => (att(d, 'r').sequence = [{ time: 0, index: 3 }])), 'index is 3, not a frame of the series\' 3'],
      ['a mode no runtime names', plant((d) => (att(d, 'r').sequence = [{ time: 0, mode: 'bounce' }])), 'mode is "bounce", none of hold, once, loop'],
      ['a negative delay', plant((d) => (att(d, 'r').sequence = [{ time: 0, delay: -0.1 }])), 'delay is -0.1, not a finite number of seconds at or above 0'],
      ['a draw-order slot unknown', plant((d) => (d.animations[0].drawOrder = [{ time: 0, offsets: [{ slot: 'x', offset: 1 }] }])), '"x" is not a slot of this document'],
      ['a slot moved twice', plant((d) => (d.animations[0].drawOrder = [{ time: 0, offsets: [{ slot: 's', offset: 1 }, { slot: 's', offset: 2 }] }])), 'slot "s" is moved twice in one key'],
      ['a move outside the slots', plant((d) => (d.animations[0].drawOrder = [{ time: 0, offsets: [{ slot: 's', offset: 3 }] }])), 'lands at 3, outside the 3 slots'],
      ['two moves on one place', plant((d) => (d.animations[0].drawOrder = [{ time: 0, offsets: [{ slot: 's', offset: 1 }, { slot: 'r', offset: 0 }] }])), 'where slot "s" lands too'],
      ['draw-order times that do not increase', plant((d) => (d.animations[0].drawOrder = [{ time: 1 }, { time: 1 }])), 'is not after the key before it'],
      ['an undeclared event', plant((d) => (d.animations[0].events = [{ time: 0, name: 'nope' }])), 'event "nope" is not declared in the document\'s events'],
      ['event times going backwards', plant((d) => (d.animations[0].events = [{ time: 1, name: 'e' }, { time: 0.5, name: 'e' }])), 'is before the key before it'],
      ['an event int that is not whole', plant((d) => (d.events = [{ name: 'e', int: 1.5 }])), 'int is 1.5, not a whole number'],
      ['a linked mesh stating no timelines flag', plant((d) => (d.skins[0].attachments.o = { l: { kind: 'linkedmesh', source: 'm', skin: 'default', slot: 'o', width: 4, height: 4 } })), 'timelines is absent, not a boolean'],
    ];
    for (const [label, text, expected] of plants) {
      const refusal = coreRefusal(text);
      if (!refusal.includes(expected)) probes.push(`${label}: ${refusal === '' ? 'read' : `refused as "${refusal.slice(0, 200)}"`}, not naming ${JSON.stringify(expected)}`);
    }
    const ok = probes.length === 0;
    say(
      'CD01_READ_MODEL_READS_THE_ATTACHMENT_DRAW_ORDER_AND_EVENT_TIMELINES_AND_REFUSES_EACH_PLANT_BY_NAME',
      ok,
      probeDetail(ok, probes, `a document keying a partial deform run, a looping sequence, a draw-order move and a restore, two events at one time read; ${plants.length} plants each refused naming its path — a deform on a region, a run past the array, an offset with no run, a two-channel deform curve, an attachment no skin files, a sequence on a record with no series, an index past it, an unknown mode, a negative delay, a draw-order slot unknown, moved twice, moved outside, two moves on one place, times not increasing, an undeclared event, event times going backwards, a fractional int, a linked mesh with no timelines flag`),
      'issue #955: the core reads construct 4\'s remainder field by field and refuses by name what the writer does not write or the runtime reads only by accident, rather than posing a guess',
    );
  }

  // --- CD02: the deform Bézier runs its recurrence to 0.99999999, a bone channel's to its key — each on a population, each rejected reading missing --
  if (parent) {
    const probes: string[] = [];
    const rnd = seededRandom(9551);
    const D = dec5(rnd);
    // One slot per curve, a 10⁵-unit run, so a percent a float32 step off is a vertex a grid step off.
    const curves = Array.from({ length: 60 }, () => {
      const t0 = D(0, 0.4);
      const t1 = t0 + D(0.3, 1);
      const u = [rnd(), rnd()].sort((a, b) => a - b);
      return { t0, t1, c: [Math.round((t0 + (t1 - t0) * u[0]) * 1e5) / 1e5, D(-0.5, 1.5), Math.round((t0 + (t1 - t0) * u[1]) * 1e5) / 1e5, D(-0.5, 1.5)] };
    });
    // The u³ curve: its point at u = 0.6 is 0.216 exactly, whose float32 neighbours lie 9.3e-9 below and 5.6e-9 above — the far end decides which.
    curves.push({ t0: 0, t1: 1, c: [1 / 3, 0, 2 / 3, 0] });
    const pair = remainderPair({
      bones: [{ name: 'root' }],
      slots: curves.map((_c, i) => ({ name: `s${i}`, bone: 'root', attachment: 'm' })),
      skins: { default: Object.fromEntries(curves.map((_c, i) => [`s${i}`, { m: { kind: 'mesh', xy: [0, 0, 0, 0, 0, 0] } as RAtt }])) },
      anims: { a: { deform: curves.map((c, i) => ({ slot: `s${i}`, attachment: 'm', keys: [{ time: c.t0, vertices: [0, 0], curve: c.c }, { time: c.t1, vertices: [100000, 0] }] })) } },
    });
    cdModels.push(pair.model);
    const exact = remainderCompare(pair, DENSE);
    if (!exact.identical || blocksSkipped(exact).length > 0) probes.push(`${curves.length} curves at 200 dense samples: ${blocksSkipped(exact).join('; ') || exact.first}`);
    const endOne = remainderCompare(pair, DENSE, { deform: deformEndOne });
    const endOneOver = endOne.rows.reduce((n, r) => n + r.verticesOver, 0);
    if (endOne.identical) probes.push('the recurrence run to 1 read IDENTICAL too, so the population held nothing about the far end');
    // The same u³ handles on a bone channel (scalex 0 → 1, a child 10⁵ out): the bone reads the far end 1 — construct 4's rule, unchanged.
    const bonePair = remainderPair({
      bones: [{ name: 'root' }, { name: 'p', parent: 'root' }, { name: 'amp', parent: 'p', x: 100000 }], slots: [], skins: { default: {} },
      anims: { a: { bones: { p: { scalex: [{ time: 0, value: 0, curve: [1 / 3, 0, 2 / 3, 0] }, { time: 1, value: 1 }] } } } },
    });
    const bone = remainderCompare(bonePair, DENSE);
    if (!bone.identical) probes.push(`the u³ curve on a bone channel: ${bone.first}`);
    const ok = probes.length === 0;
    say(
      'CD02_THE_DEFORM_BEZIER_RUNS_ITS_RECURRENCE_TO_0_99999999_AND_THE_READING_OF_1_MISSES',
      ok,
      probeDetail(ok, probes, `${curves.length} deform curves (${curves.length - 1} random and the u³ curve) exact at 200 dense samples, tolerance 0, a 10⁵-unit run each; run to 1 instead, ${endOneOver} attachment-sample(s) over; the u³ handles on a bone's scalex exact with construct 4's far end, the key`),
      'issue #955: a deform key\'s curve is one channel from 0 to 1, shaped as a bone channel\'s with one measured difference — its recurrence runs to 0.99999999 (src/core/deform.ts, 126 curves read point by point: 1 of 1,134 points missed, one whose piece held too few samples to fit; the far end 1 missed 64). The corpus holds it too: with the far end 1, spineboy-pro\'s hoverboard and gallery/flex read DIFF at 200 dense samples (CD06)',
    );
  }

  // --- CD03: an unweighted deform population poses as spine-core does, and the double sum misses --
  if (parent) {
    const probes: string[] = [];
    const rnd = seededRandom(9553);
    const D = dec5(rnd);
    let exact = 0;
    let doubleMissed = 0;
    let vertexSamples = 0;
    const N = 40;
    for (let i = 0; i < N; i++) {
      const mesh = randomMesh(rnd, 4 + Math.floor(rnd() * 3), false, []);
      const pair = remainderPair({
        bones: [{ name: 'root' }, { name: 'b', parent: 'root', rotation: D(-180, 180), scaleX: D(0.3, 2), scaleY: D(-2, 2), shearX: D(-30, 30), x: D(-20, 20), y: D(-20, 20) }],
        slots: [{ name: 's', bone: 'b', attachment: 'm' }],
        skins: { default: { s: { m: mesh } } },
        anims: { a: { deform: [{ slot: 's', attachment: 'm', keys: randomDeformKeys(rnd, deformLengthOf(mesh)) }] } },
      });
      if (i < 3) cdModels.push(pair.model);
      const c = remainderCompare(pair, FORTY_IRR);
      vertexSamples += c.rows.reduce((n, r) => n + r.vertices, 0);
      if (c.identical && blocksSkipped(c).length === 0) exact++;
      else if (probes.length < 3) probes.push(`probe ${i}: ${blocksSkipped(c).join('; ') || c.first}`);
      if (!remainderCompare(pair, FORTY_IRR, { deform: deformDoubleSum }).identical) doubleMissed++;
    }
    if (doubleMissed === 0) probes.push('the double sum read IDENTICAL on every probe, so the population held nothing about the float32 sum');
    const ok = exact === N && probes.length === 0;
    say(
      'CD03_AN_UNWEIGHTED_DEFORM_POPULATION_POSES_AS_SPINE_CORE_DOES_AND_THE_DOUBLE_SUM_MISSES',
      ok,
      probeDetail(ok, probes, `${exact} of ${N} random unweighted meshes exact at tolerance 0 over 40 samples (${vertexSamples} vertex-samples) — runs whole, short and offset, keys with no run, linear, stepped and Bézier segments, on a rotated, scaled, sheared bone; the key held as the double sum rather than its float32 missed on ${doubleMissed} of ${N}`),
      'issue #955: an unweighted key is held as positions, each fround(fround(setup) + fround(offset)), lerped in double (src/core/deform.ts: 0 of 800 samples missed; the double sum 788)',
    );
  }

  // --- CD04: a weighted deform population poses as spine-core does, and a key held as positions misses --
  if (parent) {
    const probes: string[] = [];
    const rnd = seededRandom(9554);
    const D = dec5(rnd);
    let exact = 0;
    let positionsMissed = 0;
    let vertexSamples = 0;
    const N = 40;
    for (let i = 0; i < N; i++) {
      const bones: Obj[] = [
        { name: 'root' }, { name: 'b0', parent: 'root', rotation: D(-180, 180), scaleX: D(0.3, 2), x: D(-20, 20), y: D(-20, 20) },
        { name: 'b1', parent: 'b0', rotation: D(-180, 180), scaleY: D(-2, 2), shearX: D(-30, 30), x: D(-20, 20) }, { name: 'b2', parent: 'root', rotation: D(-180, 180), x: D(-20, 20) },
      ];
      const mesh = randomMesh(rnd, 3 + Math.floor(rnd() * 3), true, ['b0', 'b1', 'b2']);
      const pair = remainderPair({
        bones, slots: [{ name: 's', bone: 'root', attachment: 'm' }], skins: { default: { s: { m: mesh } } },
        anims: { a: { deform: [{ slot: 's', attachment: 'm', keys: randomDeformKeys(rnd, deformLengthOf(mesh)) }], bones: { b1: { rotate: [{ time: 0, value: 0 }, { time: 2, value: D(-90, 90) }] } } } },
      });
      if (i < 3) cdModels.push(pair.model);
      const c = remainderCompare(pair, FORTY_IRR);
      vertexSamples += c.rows.reduce((n, r) => n + r.vertices, 0);
      if (c.identical && blocksSkipped(c).length === 0) exact++;
      else if (probes.length < 3) probes.push(`probe ${i}: ${blocksSkipped(c).join('; ') || c.first}`);
      if (!remainderCompare(pair, FORTY_IRR, { deform: deformWeightedAsPositions }).identical) positionsMissed++;
    }
    if (positionsMissed === 0) probes.push('holding a weighted key as float32 positions read IDENTICAL on every probe, so the population held nothing about the offsets');
    const ok = exact === N && probes.length === 0;
    say(
      'CD04_A_WEIGHTED_DEFORM_POPULATION_POSES_AS_SPINE_CORE_DOES_AND_A_KEY_HELD_AS_POSITIONS_MISSES',
      ok,
      probeDetail(ok, probes, `${exact} of ${N} random meshes weighted over one to three of three bones (one of them animated) exact at tolerance 0 over 40 samples (${vertexSamples} vertex-samples); each weighted key held as float32 positions instead of offsets missed on ${positionsMissed} of ${N}`),
      'issue #955: a weighted key is held as offsets, fround(offset), added to each binding\'s float32 coordinate when the world vertices are computed (src/core/deform.ts: 0 of 1,600 samples missed; the float32 sum held as a position 1,555)',
    );
  }

  // --- CD05: a slider's deform blends from the current deform, additive and not, at setup and at a sample, as spine-core does --
  if (parent) {
    const probes: string[] = [];
    const rnd = seededRandom(9555);
    const D = dec5(rnd);
    const pick = pickOf(rnd);
    let exact = 0;
    let setupFromSetup = 0;
    const N = 60;
    for (let i = 0; i < N; i++) {
      const weighted = rnd() < 0.5;
      const mesh = randomMesh(rnd, 4, weighted, ['b']);
      const length = deformLengthOf(mesh);
      const own = rnd() < 0.6;
      const slider: Obj = { type: 'slider', name: 'sl', animation: 'sa', time: D(0, 1.5), mix: pick([1, 0.5, D(-1, 2)]), additive: rnd() < 0.5 };
      const pair = remainderPair({
        bones: [{ name: 'root' }, { name: 'b', parent: 'root', rotation: D(-180, 180), scaleX: D(0.3, 2), x: D(-20, 20) }],
        slots: [{ name: 's', bone: weighted ? 'root' : 'b', attachment: 'm' }],
        skins: { default: { s: { m: mesh } } },
        constraints: [slider],
        anims: {
          sa: { deform: [{ slot: 's', attachment: 'm', keys: [{ time: 0.2, vertices: Array.from({ length }, () => D(-30, 30)) }, { time: 1.2, vertices: Array.from({ length }, () => D(-30, 30)) }] }] },
          a: own ? { deform: [{ slot: 's', attachment: 'm', keys: [{ time: 0, vertices: Array.from({ length }, () => D(-30, 30)) }, { time: 1, vertices: Array.from({ length }, () => D(-30, 30)) }] }] } : { bones: { root: { rotate: [{ time: 0, value: 0 }, { time: 1, value: 0 }] } } },
        },
      });
      if (i < 3) cdModels.push(pair.model);
      const c = remainderCompare(pair, { phase: 'irr', samples: 5, skin: 'all', physics: 'none', dt: null });
      if (c.identical && blocksSkipped(c).length === 0) exact++;
      else if (probes.length < 3) probes.push(`probe ${i} (${weighted ? 'weighted' : 'unweighted'}, ${JSON.stringify(slider)}): ${blocksSkipped(c).join('; ') || c.first}`);
      // The rejected reading: a non-additive slider blending from the setup geometry rather than from the sample's deform.
      if (own && slider.additive === false) {
        const fromSetup = remainderCompare(pair, { phase: 'irr', samples: 5, skin: 'all', physics: 'none', dt: null }, {
          deform: (v, keys, t) => (keys.length === 2 && keys[0].time === Math.fround(0.2) ? deformAt(v, keys, t) : null),
        });
        if (!fromSetup.identical) setupFromSetup++;
      }
    }
    if (setupFromSetup === 0) probes.push('dropping the sample\'s own deform read IDENTICAL on every probe keying one, so the population held nothing about the current deform');
    const ok = exact === N && probes.length === 0;
    say(
      'CD05_A_SLIDERS_DEFORM_BLENDS_FROM_THE_CURRENT_DEFORM_ADDITIVE_AND_NOT_AS_SPINE_CORE_DOES',
      ok,
      probeDetail(ok, probes, `${exact} of ${N} random rigs exact at tolerance 0 at setup and five samples — weighted and not, additive and not, mix 1, 0.5 and in [−1, 2], a slider time before, between and past its keys, with and without a deform in the sample's own animation; the sample's deform dropped under a non-additive slider missed on ${setupFromSetup}`),
      'issue #955: a slider applies its animation\'s deforms after the sample\'s own, from the current deform — current + (target − current)·mix, additive current + (target − setup)·mix, nothing before its first key (src/core/deform.ts: 0 of 300 samples missed)',
    );
  }

  // Hand-written model inputs reach the reader and setup poser without the author's float32 checks.
  if (parent) {
    const large = Math.fround(3e38);
    const model = (anims: RSpec['anims'], constraints?: RSpec['constraints']): string => remainderPair({
      bones: [{ name: 'root', x: 2 }],
      slots: [{ name: 's', bone: 'root', attachment: 'm' }, { name: 'r', bone: 'root', attachment: 'r' }],
      skins: { default: { s: { m: { kind: 'mesh', xy: [large, 10, 1, 0, 0, 1] } }, r: { r: { kind: 'region', frames: 3 } } } },
      anims, constraints,
    }).model;
    const deform = (...keys: Obj[]): RAnim => ({ deform: [{ slot: 's', attachment: 'm', keys }] });
    const sequence = (...keys: Obj[]): RAnim => ({ sequence: [{ slot: 'r', attachment: 'r', keys }] });
    const late = 1 + 2 ** -23;
    const tiny = 2 ** -149;
    const cases: Array<[string, RAnim, string, string]> = [
      ['time overflow', deform({ time: 1e39 }), '"default/s/m".deform[0]', 'time 1e+39 stores as Infinity'],
      ['collapsed key times', deform({ time: 1, vertices: [1] }, { time: 1 + 2 ** -26 }), '"default/s/m".deform[1]', "expected a float32 time after the previous key's 1"],
      ['offset overflow', deform({ time: 0, offset: 1, vertices: [1e39] }), '"default/s/m".deform[0].vertices[0]', 'offset 1e+39 stores as Infinity'],
      ['position overflow', deform({ time: 0, vertices: [large] }), '"default/s/m".deform[0].vertices[0]', 'stores as Infinity, expected a finite float32 position'],
      ['nonfinite curve sample', deform({ time: 0, curve: [0.25, 1e100, 0.75, 1e100] }, { time: 1 }), '"default/s/m".deform[0].curve', 'Bézier sample 1 value stores as Infinity'],
      ['zero-width first curve piece', deform({ time: 1, curve: [1, 0, 1, 1] }, { time: late }), '"default/s/m".deform[0].curve', 'first Bézier sample and key both store at 1'],
      ['sequence delay overflow', sequence({ time: 0, mode: 'loop', delay: 1e39 }), '"default/r/r".sequence[0]', 'delay 1e+39 stores as Infinity'],
      ['sequence delay underflow', sequence({ time: 0, mode: 'loop', delay: Number.MIN_VALUE }), '"default/r/r".sequence[0]', 'delay 5e-324 stores as 0 for "loop"'],
      ['inherited sequence delay underflow', sequence({ time: 0, delay: Number.MIN_VALUE }, { time: 1, mode: 'loop' }), '"default/r/r".sequence[1]', 'inherited delay 5e-324 stores as 0 for "loop"'],
    ];
    const probes: string[] = [];
    for (const [label, a, where, expected] of cases) {
      const read = coreRefusal(model({ a }));
      if (!read.includes(where) || !read.includes(expected)) probes.push(`${label}: ${read || 'read'}`);
    }
    const valid = model({
      a: deform({ time: 1, offset: 1, vertices: [0.25] }, { time: late }),
      b: sequence({ time: 0, mode: 'hold', delay: 0, index: 2 }, { time: 1, mode: 'loop', delay: tiny, index: 1 }),
    });
    const validRefusal = coreRefusal(valid);
    if (validRefusal !== '') probes.push(`valid document: ${validRefusal}`);
    else {
      const doc = readModel(valid);
      const a = doc.animations[0].timelines.attachments[0].deform;
      const b = doc.animations[1].timelines.attachments[0].sequence;
      const g = doc.skins[0].attachments.s.m.geometry;
      if (g?.kind !== 'mesh' || a === null || deformAt(g.vertices, a, 1)?.[1] !== 10.25 || deformAt(g.vertices, a, late)?.[1] !== 10) probes.push('the valid odd run and setup key did not pose');
      if (b === null || sequenceFrameAt(b, 3, 0) !== 2 || sequenceFrameAt(b, 3, 1) !== 1 || b[1].delay !== tiny) probes.push('the valid hold and subnormal delay did not read');
    }
    const poseCases: Array<[RAnim, Obj, string, string]> = [
      [deform({ time: 0, offset: 1, vertices: [2] }), { time: 0, mix: Number.MAX_VALUE }, 'slider deform coordinate 1', 'produce Infinity, expected a finite coordinate'],
      [sequence({ time: 0, mode: 'loop', delay: 0.25 }), { time: Number.MAX_VALUE }, 'sequence key 0 at 0', 'produce frame NaN, expected a finite frame index'],
      [deform({ time: 0, offset: 1, vertices: [1] }, { time: 1 }), { bone: 'root', property: 'x', local: true, loop: true, scale: Number.MAX_VALUE }, 'slider "drive" at slot "s"', 'application time is NaN'],
    ];
    for (const [a, slider, where, expected] of poseCases) {
      const doc = readModel(model({ a }, [{ type: 'slider', name: 'drive', animation: 'a', ...slider }]));
      let refusal = '';
      try {
        poseSetup(doc);
      } catch (err) {
        refusal = err instanceof Error ? err.message : String(err);
      }
      if (!refusal.includes(where) || !refusal.includes(expected)) probes.push(`${where}: ${refusal || 'posed'}`);
    }
    const ok = probes.length === 0;
    say(
      'CD16_ATTACHMENT_TIMELINES_REFUSE_UNREPRESENTABLE_NUMBERS_BY_NAME',
      ok,
      probeDetail(ok, probes, `${cases.length} model plants and ${poseCases.length} setup pose plants refused naming their values; an odd run, setup key, zero-delay hold and positive subnormal delay posed`),
      'issue #1972: finite stated numbers can collapse or overflow on storage or evaluation; the model reader and attachment poser name the failed key or coordinate',
    );
  }

}
