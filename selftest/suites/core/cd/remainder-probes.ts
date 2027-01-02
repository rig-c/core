import { probeDetail } from '../../../support/report.ts';
import { seededRandom } from '../../../support/seeded-draws.ts';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MODEL_DOCUMENT_FILE } from '../../../../src/model.ts';
import { compareDumps, coreDump, uvSourceOf, type OracleOptions } from '../../../../tools/pose_oracle.ts';
import { readModel } from '../../../../src/core/index.ts';
import { keyIndexAt, type TimelinePlant } from '../../../../src/core/animation.ts';
import { GATE_BLOCKS, gateBuilt, type AnimationCensusField, type BuiltRow, type GateBlock } from '../../../../tools/core_gate.ts';
import { SEQUENCE_MODES as CORE_SEQUENCE_MODES, deformAt, sequenceFrameAt } from '../../../../src/core/deform.ts';
import { drawOrderAt } from '../../../../src/core/draw_order.ts';
import { eventsFired, type CoreEventRow } from '../../../../src/core/events.ts';
import { type CoreContext, type Obj, type RAtt, type RSpec } from '../context.ts';
import { type runCc } from '../cc.ts';
import { type runClAfterCorpus } from '../cl.ts';
import { type CdFixtures } from './fixtures.ts';

export function runCdRemainderProbes(
  { parent, say, unit, built, rows }: CoreContext,
  { remainderPair, cdModels, remainderCompare, blocksSkipped, remainderSpine }: Pick<CdFixtures, 'remainderPair' | 'cdModels' | 'remainderCompare' | 'blocksSkipped' | 'remainderSpine'>,
  { DENSE, GRID9 }: ReturnType<typeof runClAfterCorpus>,
  { pickOf }: ReturnType<typeof runCc>,
): void {
  // --- CD07: a deformed clipping polygon, a linked mesh playing its source's deform or not, and a deform keyed on an attachment not shown pose as spine-core does --
  if (parent) {
    const probes: string[] = [];
    const tri = [0, 0, 30, 0, 0, 30];
    const keys = [{ time: 0, vertices: [1, 2, 3, 4] }, { time: 1, offset: 2, vertices: [-5, 6, 7] }];
    const cases: Array<[string, RSpec]> = [
      ['a deformed clipping polygon ending at a slot', {
        bones: [{ name: 'root' }, { name: 'b', parent: 'root', rotation: 30, scaleX: -1.5 }], slots: [{ name: 'c', bone: 'b', attachment: 'k' }, { name: 's', bone: 'root', attachment: 'm' }],
        skins: { default: { c: { k: { kind: 'clipping', xy: tri, end: 's' } }, s: { m: { kind: 'mesh', xy: tri } } } },
        anims: { a: { deform: [{ slot: 'c', attachment: 'k', keys }] } },
      }],
      ['a linked mesh playing its source\'s deform, and one that does not', {
        bones: [{ name: 'root' }, { name: 'b', parent: 'root', rotation: -20 }], slots: [{ name: 's', bone: 'b', attachment: 'l' }, { name: 't', bone: 'root', attachment: 'n' }],
        skins: { default: { s: { m: { kind: 'mesh', xy: tri }, l: { kind: 'linkedmesh', source: 'm' } }, t: { m2: { kind: 'mesh', xy: tri }, n: { kind: 'linkedmesh', source: 'm2', timelines: false } } } },
        anims: { a: { deform: [{ slot: 's', attachment: 'm', keys }, { slot: 't', attachment: 'm2', keys }] } },
      }],
      ['linked meshes sourced from another slot, moved with their source', {
        bones: [{ name: 'root' }, { name: 'b', parent: 'root', rotation: 15 }], slots: [{ name: 'y', bone: 'root', attachment: 'm' }, { name: 'x', bone: 'b', attachment: 'l' }, { name: 'z', bone: 'root', attachment: 'k' }],
        skins: { default: { y: { m: { kind: 'mesh', xy: tri } }, x: { l: { kind: 'linkedmesh', source: 'm', slot: 'y' } }, z: { k: { kind: 'linkedmesh', source: 'm', slot: 'y' } } } },
        anims: { a: { deform: [{ slot: 'y', attachment: 'm', keys }] } },
      }],
      ['a linked mesh moved while the slot the timeline names shows another mesh, then nothing', {
        bones: [{ name: 'root' }], slots: [{ name: 'y', bone: 'root', attachment: 'o' }, { name: 'x', bone: 'root', attachment: 'l' }],
        skins: { default: { y: { m: { kind: 'mesh', xy: tri }, o: { kind: 'mesh', xy: [5, 5, 6, 5, 5, 6] } }, x: { l: { kind: 'linkedmesh', source: 'm', slot: 'y' } } } },
        anims: { a: { slots: { y: { attachment: [{ time: 0.5, name: null }] } }, deform: [{ slot: 'y', attachment: 'm', keys }] } },
      }],
      ['a weighted linked mesh', {
        bones: [{ name: 'root' }, { name: 'b', parent: 'root', rotation: 40, x: 3 }], slots: [{ name: 's', bone: 'root', attachment: 'l' }],
        skins: { default: { s: { m: { kind: 'mesh', weighted: [[{ bone: 'b', x: 1, y: 2, w: 1 }], [{ bone: 'b', x: 5, y: 2, w: 0.5 }, { bone: 'root', x: 4, y: 4, w: 0.5 }], [{ bone: 'root', x: 0, y: 9, w: 1 }]] }, l: { kind: 'linkedmesh', source: 'm' } } } },
        anims: { a: { deform: [{ slot: 's', attachment: 'm', keys: [{ time: 0, vertices: [1, 2, 3, 4, 5, 6, 7, 8] }, { time: 1 }] }] } },
      }],
      ['a deform keyed on an attachment the slot switches to and away from', {
        bones: [{ name: 'root' }], slots: [{ name: 's', bone: 'root', attachment: 'm' }],
        skins: { default: { s: { m: { kind: 'mesh', xy: tri }, m2: { kind: 'mesh', xy: [1, 1, 20, 1, 1, 20] } } } },
        anims: { a: { slots: { s: { attachment: [{ time: 0.3, name: 'm2' }, { time: 0.7, name: 'm' }] } }, deform: [{ slot: 's', attachment: 'm2', keys }] } },
      }],
    ];
    let samples = 0;
    for (const [label, spec] of cases) {
      const pair = remainderPair(spec);
      cdModels.push(pair.model);
      const c = remainderCompare(pair, DENSE);
      samples += c.rows.reduce((n, r) => n + r.vertices, 0);
      if (!c.identical || blocksSkipped(c).length > 0) probes.push(`${label}: ${blocksSkipped(c).join('; ') || c.first}`);
      const bare = remainderPair({ ...spec, anims: { a: { ...spec.anims.a, deform: [] } } });
      if (JSON.stringify(coreDump(readModel(bare.model), DENSE).animations) === JSON.stringify(coreDump(readModel(pair.model), DENSE).animations)) probes.push(`${label}: the same skeleton without its deform posed alike, so the probe held nothing`);
    }
    const ok = probes.length === 0;
    say(
      'CD07_A_DEFORMED_CLIP_A_LINKED_MESH_AND_A_DEFORM_ON_AN_ATTACHMENT_NOT_SHOWN_POSE_AS_SPINE_CORE_DOES',
      ok,
      probeDetail(ok, probes, `${cases.length} hand-written skeletons exact at 200 dense samples, tolerance 0 (${samples} vertex-samples): a deformed clipping polygon on a reflected bone (the clips), a linked mesh with timelines true moved by its source's deform beside one with timelines false left alone, two sourced from another slot moved with it, one moved while the slot the timeline names shows another mesh and then nothing, a weighted linked mesh, and a deform on an attachment the slot shows only between two attachment keys; each without its deform poses otherwise`),
      'issue #955: a deform timeline moves every slot showing the keyed record, or a linked mesh playing that record\'s timelines, whichever slot the timeline is filed under — measured here, where "the slot it names" was the first reading and missed; the rows no corpus reaches are read here (the census\'s deformClipping and deformLinked)',
    );
  }

  // --- CD08: a sequence steps its frames by mode, index and delay as spine-core does, and the step without its epsilon misses --
  if (parent) {
    const probes: string[] = [];
    const rnd = seededRandom(9558);
    const pick = pickOf(rnd);
    let exact = 0;
    let noEpsilon = 0;
    let shifted = 0;
    const N = 40;
    let samples = 0;
    for (let i = 0; i < N; i++) {
      const count = 1 + Math.floor(rnd() * 6);
      // Delays built to put the quotient within a few millionths of a whole step on the grid's times.
      const delay = pick([0.1, 0.05, 0.02, 0.04]) * (1 + pick([0, 1e-6, -1e-6, 3e-6, -3e-6, 8e-6, -8e-6, 1.5e-5, -1.5e-5]));
      const keys: Obj[] = [{ time: Math.round(rnd() * 30) / 100, mode: pick(CORE_SEQUENCE_MODES), index: Math.floor(rnd() * count), delay }];
      if (rnd() < 0.5) keys.push({ time: 1 + Math.round(rnd() * 30) / 100, ...(rnd() < 0.5 ? { mode: pick(CORE_SEQUENCE_MODES) } : {}), ...(rnd() < 0.5 ? { index: Math.floor(rnd() * count) } : {}), ...(rnd() < 0.5 ? { delay: pick([0.1, 0.05]) } : {}) });
      const setup = rnd() < 0.5 ? Math.floor(rnd() * count) : undefined;
      const pair = remainderPair({
        bones: [{ name: 'root' }, { name: 'b', parent: 'root', rotation: 25 }],
        slots: [{ name: 's', bone: 'b', attachment: 'r' }],
        skins: { default: { s: { r: { kind: 'region', path: 'seq', frames: count, ...(setup === undefined ? {} : { setup }) } } } },
        anims: { a: { sequence: [{ slot: 's', attachment: 'r', keys }], bones: { root: { rotate: [{ time: 0, value: 0 }, { time: 2, value: 0 }] } } } },
      });
      if (i < 3) cdModels.push(pair.model);
      const grid: OracleOptions = { phase: 'grid', samples: 201, skin: 'all', physics: 'none', dt: null };
      const c = remainderCompare(pair, grid);
      samples += c.rows.reduce((n, r) => n + r.samples, 0);
      if (c.identical && blocksSkipped(c).length === 0) exact++;
      else if (probes.length < 3) probes.push(`probe ${i} (count ${count}, ${JSON.stringify(keys)}): ${blocksSkipped(c).join('; ') || c.first}`);
      const floorOnly = remainderCompare(pair, grid, { sequence: (k, n, t) => {
        const f = sequenceFrameAt(k, n, t);
        const j = keyIndexAt(k, t);
        if (f === null || k[j].mode === 'hold' || k[j].delay <= 0) return f;
        return sequenceFrameAt([{ ...k[j], delay: 0, index: k[j].index + Math.floor((t - k[j].time) / k[j].delay) }], n, t);
      } });
      if (!floorOnly.identical) noEpsilon++;
      if (count > 1 && !remainderCompare(pair, grid, { sequence: (k, n, t) => { const f = sequenceFrameAt(k, n, t); return f === null ? null : (f + 1) % n; } }).identical) shifted++;
    }
    // A slider steps the series at setup, at any mix but 0.
    const slid = remainderPair({
      bones: [{ name: 'root' }], slots: [{ name: 's', bone: 'root', attachment: 'r' }, { name: 't', bone: 'root', attachment: 'q' }],
      skins: { default: { s: { r: { kind: 'region', path: 'seq', frames: 5 } }, t: { q: { kind: 'region', path: 'two', frames: 3, setup: 2 } } } },
      constraints: [{ type: 'slider', name: 'sl', animation: 'sa', time: 0.5, mix: -1 }],
      anims: { sa: { sequence: [{ slot: 's', attachment: 'r', keys: [{ time: 0.3, mode: 'hold', index: 3 }] }, { slot: 't', attachment: 'q', keys: [{ time: 0.6, index: 0 }] }] }, a: { sequence: [{ slot: 's', attachment: 'r', keys: [{ time: 0, mode: 'loop', delay: 0.1 }] }] } },
    });
    cdModels.push(slid.model);
    const slidC = remainderCompare(slid, GRID9);
    if (!slidC.identical || blocksSkipped(slidC).length > 0) probes.push(`a slider stepping a series at setup: ${blocksSkipped(slidC).join('; ') || slidC.first}`);
    if (noEpsilon === 0) probes.push('the step without its epsilon read IDENTICAL on every probe, so the population held nothing about it');
    if (shifted === 0) probes.push('a frame index shifted one read IDENTICAL on every probe');
    const ok = exact === N && probes.length === 0;
    say(
      'CD08_A_SEQUENCE_STEPS_ITS_FRAMES_BY_MODE_INDEX_AND_DELAY_AS_SPINE_CORE_DOES_AND_THE_STEP_WITHOUT_ITS_EPSILON_MISSES',
      ok,
      probeDetail(ok, probes, `${exact} of ${N} random series of one to six frames exact at tolerance 0 over 201 grid samples each (${samples} samples) — every mode, keys stating and omitting mode, index and delay, a setup frame stated and not, delays within 1.5e-5 of a whole step; the floor without its 0.00001 missed on ${noEpsilon}, a frame index shifted one on ${shifted}; a slider stepping two series at setup at mix −1, one of them before its key, exact`),
      'issue #955: a region\'s series shows its setup frame until a key, then index + floor((t − time)/delay + 0.00001) through the mode (src/core/deform.ts: 0 of 74,041 samples missed; no epsilon 440). No public row keys a sequence, so this probe is the construct\'s reading',
    );
  }

  // --- CD09: the draw order at a sample — a key's moves over the setup order, a restore, a slider's key — as spine-core does --
  if (parent) {
    const probes: string[] = [];
    const rnd = seededRandom(9559);
    let exact = 0;
    const N = 40;
    let samples = 0;
    for (let i = 0; i < N; i++) {
      const n = 3 + Math.floor(rnd() * 6);
      const slots = Array.from({ length: n }, (_v, k) => ({ name: `s${k}`, bone: 'root', attachment: 'm' }));
      const keys: Array<{ time: number; offsets?: Array<{ slot: string; offset: number }> }> = [];
      let t = Math.round(rnd() * 30) / 100;
      for (let k = 0; k < 1 + Math.floor(rnd() * 4); k++) {
        if (rnd() < 0.2) keys.push({ time: t });
        else {
          // One to three moves landing on distinct places inside the slots.
          const moved = Array.from({ length: n }, (_v, q) => q).sort(() => rnd() - 0.5).slice(0, 1 + Math.floor(rnd() * Math.min(3, n)));
          const landing = Array.from({ length: n }, (_v, q) => q).sort(() => rnd() - 0.5).slice(0, moved.length);
          keys.push({ time: t, offsets: moved.map((q, j) => ({ slot: `s${q}`, offset: landing[j] - q })) });
        }
        t += Math.round((0.1 + rnd() * 0.5) * 100) / 100;
      }
      const pair = remainderPair({ bones: [{ name: 'root' }], slots, skins: { default: Object.fromEntries(slots.map((s) => [s.name, { m: { kind: 'mesh', xy: [0, 0, 1, 0, 0, 1] } as RAtt }])) }, anims: { a: { drawOrder: keys, bones: { root: { rotate: [{ time: 0, value: 0 }, { time: t, value: 0 }] } } } } });
      if (i < 3) cdModels.push(pair.model);
      const c = remainderCompare(pair, { phase: 'irr', samples: 30, skin: 'all', physics: 'none', dt: null });
      samples += c.rows.reduce((q, r) => q + r.samples, 0);
      if (c.identical && blocksSkipped(c).length === 0) exact++;
      else if (probes.length < 3) probes.push(`probe ${i}: ${blocksSkipped(c).join('; ') || c.first}`);
    }
    // A slider's key after the sample's, at setup and at a sample; before its key it writes nothing.
    const slotsS = ['a', 'b', 'c', 'd'].map((name) => ({ name, bone: 'root' }));
    for (const [label, time] of [['a slider past its key', 0.5], ['a slider before its key', 0.1]] as const) {
      const pair = remainderPair({
        bones: [{ name: 'root' }], slots: slotsS, skins: { default: {} },
        constraints: [{ type: 'slider', name: 'sl', animation: 'sa', time, mix: 0.25 }],
        anims: { sa: { drawOrder: [{ time: 0.3, offsets: [{ slot: 'a', offset: 3 }] }] }, a: { drawOrder: [{ time: 0, offsets: [{ slot: 'd', offset: -2 }] }, { time: 0.5 }, { time: 1, offsets: [{ slot: 'b', offset: 1 }] }] } },
      });
      cdModels.push(pair.model);
      const c = remainderCompare(pair, GRID9);
      if (!c.identical || blocksSkipped(c).length > 0) probes.push(`${label}: ${blocksSkipped(c).join('; ') || c.first}`);
    }
    const swapped = remainderCompare(remainderPair({ bones: [{ name: 'root' }], slots: slotsS, skins: { default: {} }, anims: { a: { drawOrder: [{ time: 0, offsets: [{ slot: 'd', offset: -3 }] }] } } }), GRID9, { drawOrder: (count, k, t) => {
      const o = drawOrderAt(count, k, t);
      return o === null ? null : [o[1], o[0], ...o.slice(2)];
    } });
    if (swapped.identical) probes.push('two slots swapped in a draw-order key read IDENTICAL');
    const ok = exact === N && probes.length === 0;
    say(
      'CD09_THE_DRAW_ORDER_AT_A_SAMPLE_IS_A_KEYS_MOVES_OVER_THE_SETUP_ORDER_AND_A_SLIDERS_KEY_AFTER_IT_AS_SPINE_CORE_DOES',
      ok,
      probeDetail(ok, probes, `${exact} of ${N} random draw-order timelines exact at tolerance 0 over 30 samples (${samples} samples) — three to eight slots, one to four keys, one to three moves each held by the model in reverse of the file's slot order, restores among them; a slider at mix 0.25 past and before its key, over a sample's own keys, exact; two slots swapped in a key read DIFF`),
      'issue #955: a key\'s moves permute the SETUP order, the rest filling in setup order, a key with no moves restoring it (src/core/draw_order.ts: 0 of 3,600 samples missed); a slider applies its key after the sample\'s at any mix but 0',
    );
  }

  // --- CD10: the events a sample lists are the keys in (previous t, t], each field the key's, else the definition's, else the parser's --
  if (parent) {
    const probes: string[] = [];
    const events: Record<string, Obj> = { e: { int: 7, float: 1.5, string: 'hi' }, g: {}, au: { audio: 'x.ogg', volume: 0.5, balance: -0.2, int: 3, float: 0.1000065 } };
    const cases: Array<[string, Obj[], OracleOptions]> = [
      ['payloads defaulted and overridden, a string of "" and none', [{ time: 0, name: 'e' }, { time: 0.5, name: 'g' }, { time: 0.5, name: 'e', int: -2, string: '' }, { time: 1, name: 'au', float: 0.25 }], GRID9],
      ['keys on sample times and between them, a float32 time', [{ time: 0.1, name: 'g' }, { time: 0.25, name: 'e' }, { time: 0.3, name: 'au' }, { time: 0.75, name: 'g', string: 'x' }], { phase: 'grid', samples: 5, skin: 'all', physics: 'none', dt: null }],
      ['an animation of duration 0', [{ time: 0, name: 'e' }, { time: 0, name: 'g' }], GRID9],
      ['a double float not float32', [{ time: 0.5, name: 'au' }, { time: 0.6, name: 'g', float: 0.1000065 }], { phase: 'irr', samples: 7, skin: 'all', physics: 'none', dt: null }],
    ];
    let rowsFired = 0;
    for (const [label, keys, options] of cases) {
      const pair = remainderPair({ bones: [{ name: 'root' }], slots: [], skins: { default: {} }, events, anims: { a: { events: keys } } });
      cdModels.push(pair.model);
      const spine = remainderSpine(pair, options);
      rowsFired += spine.animations[0].samples.reduce((n, x) => n + x.events.length, 0);
      const c = compareDumps(spine, coreDump(readModel(pair.model), options, {}, uvSourceOf(pair.atlas, pair.model)), { xy: 0, m: 0 });
      if (!c.identical || blocksSkipped(c).length > 0) probes.push(`${label}: ${blocksSkipped(c).join('; ') || c.first}`);
    }
    // The measured facts the header states, read off spine-core directly.
    const fired = remainderSpine(remainderPair({ bones: [{ name: 'root' }], slots: [], skins: { default: {} }, events, anims: { a: { events: [{ time: 0.1, name: 'g' }, { time: 1, name: 'au' }] } } }), { phase: 'grid', samples: 11, skin: 'all', physics: 'none', dt: null });
    const at = (t: number): string => JSON.stringify(fired.animations[0].samples.find((x) => x.t === t)?.events ?? null);
    if (at(0.1) !== '[]' || at(0.2) !== '[["g",0.1,0,0,""]]') probes.push(`an event keyed at 0.1 fired ${at(0.1)} at 0.1 and ${at(0.2)} at 0.2, not at the sample after its float32 time with a string of ""`);
    if (at(1) !== '[["au",1,3,0.100007,""]]') probes.push(`the audio event fired ${at(1)}, not its definition's int 3 and double float 0.100007`);
    const ok = probes.length === 0;
    say(
      'CD10_A_SAMPLE_LISTS_THE_EVENTS_KEYED_IN_THE_PREVIOUS_TO_ITS_TIME_EACH_FIELD_THE_KEYS_OR_THE_DEFINITIONS',
      ok,
      probeDetail(ok, probes, `${cases.length} hand-written animations exact at tolerance 0, ${rowsFired} event rows fired by spine-core — payloads defaulted and overridden, two keys at one time in key order, keys on and between sample times, an animation of duration 0, a double float; an event keyed at 0.1 fired at the sample after 0.1 with string "", the definition's float read as a double`),
      'issue #955: the rows are [name, time, int, float, string] for the keys in (previous t, t], the first interval opening at −1, key times float32, each field the key\'s, else the definition\'s, else 0, 0, "" (src/core/events.ts)',
    );
  }

  // --- CD11: a vertex offset scaled, a frame index shifted, two slots swapped and an event's int moved, each in a copy of the core, turn exactly the rows using them red --
  unit('CD11', () => {
    const probes: string[] = [];
    const judged = built.filter((b) => rows.some((r) => r.name === b.name && r.blocks !== null));
    const uses = (b: BuiltRow, field: AnimationCensusField): boolean => {
      if ((rows.find((r) => r.name === b.name)?.animationCensus?.[field] ?? 0) === 0) return false;
      if (field !== 'deform') return true;
      // A scaled offset moves only a row whose deform keys carry a number other than 0 (sack-pro keys one empty key: the setup geometry).
      const doc = readModel(readFileSync(join(b.out, MODEL_DOCUMENT_FILE), 'utf8'));
      return doc.animations.some((a) => a.timelines.attachments.some((t) => (t.deform ?? []).some((k) => k.vertices.some((v) => v !== 0))));
    };
    const plants: Array<[string, TimelinePlant, AnimationCensusField, GateBlock]> = [
      ['a vertex offset scaled by 1.5', { deform: (v, keys, t) => deformAt(v, keys.map((k) => ({ ...k, vertices: k.vertices.map((x) => x * 1.5) })), t) }, 'deform', 'animations.attachments'],
      ['a frame index shifted one', { sequence: (keys, n, t) => { const f = sequenceFrameAt(keys, n, t); return f === null ? null : (f + 1) % n; } }, 'sequenceRegion', 'animations.attachments'],
      ['two slots swapped in a draw-order key', { drawOrder: (count, keys, t) => { const o = drawOrderAt(count, keys, t); return o === null ? null : [o[1], o[0], ...o.slice(2)]; } }, 'drawOrder', 'animations.drawOrder'],
      ['every fired event\'s int moved by one', { events: (keys, last, t) => eventsFired(keys, last, t).map((e): CoreEventRow => [e[0], e[1], e[2] + 1, e[3], e[4]]) }, 'events', 'animations.events'],
    ];
    const reached: string[] = [];
    for (const [label, plant, field, block] of plants) {
      const using = judged.filter((b) => uses(b, field)).map((b) => b.name);
      const red = gateBuilt(judged, plant);
      const turned = red.filter((r) => r.blocks?.[block].verdict === 'DIFF').map((r) => r.name);
      const others = red.filter((r) => GATE_BLOCKS.some((x) => x !== block && r.blocks?.[x].verdict === 'DIFF' && !(field === 'deform' && x === 'setup.attachments'))).map((r) => r.name);
      if (JSON.stringify(turned) !== JSON.stringify(using)) probes.push(`${label} turned [${turned.join(', ')}] red on ${block}; the rows using it are [${using.join(', ')}]`);
      if (others.length > 0) probes.push(`${label} turned another block red on [${others.join(', ')}]`);
      reached.push(using.length === 0 ? `${label}: no row uses it (a HOLE, CD08's probe reads it red)` : `${label} ${turned.length}/${judged.length}`);
    }
    const ok = probes.length === 0;
    say(
      'CD11_A_SCALED_OFFSET_A_SHIFTED_FRAME_A_SWAP_AND_A_MOVED_INT_IN_A_COPY_OF_THE_CORE_TURN_EXACTLY_THE_ROWS_USING_THEM_RED',
      ok,
      probeDetail(ok, probes, `each plant passed as a copy, never in src/: ${reached.join('; ')} — exactly the rows keying the kind, on the block it changes and no other`),
      'issue #955\'s positive control, one plant per kind: a gate nobody has seen fail is not a gate. A plant reddening a row that does not key the kind would be reading something else, and one reddening none would show the gate reads nothing',
    );
  });

}
