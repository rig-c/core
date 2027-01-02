import { probeDetail } from '../../../support/report.ts';
import {
  animationCensusOf,
  animationReachLines,
  REMAINDER_CENSUS_BLOCKS,
  type AnimationCensusField,
} from '../../../../tools/core_gate.ts';
import { readModel } from '../../../../src/core/index.ts';
import { coreDump } from '../../../../tools/pose_oracle.ts';
import { type CoreContext, type RAnim, type RAtt, type RKeyed, type RSpec } from '../context.ts';
import { type runCc } from '../cc.ts';
import { type runClAfterCorpus } from '../cl.ts';
import { type CdFixtures } from './fixtures.ts';

export function runCdCensusAndSwitches(
  { parent, say, rows }: CoreContext,
  { remainderPair, cdModels, remainderCompare, blocksSkipped, remainderSpine }: Pick<CdFixtures, 'remainderPair' | 'cdModels' | 'remainderCompare' | 'blocksSkipped' | 'remainderSpine'>,
  { GRID9 }: ReturnType<typeof runClAfterCorpus>,
  { ONE_SAMPLE }: ReturnType<typeof runCc>,
): void {
  // --- CD12: the remainder's census counts a hand-made document as computed by hand, and each field no row reaches is a HOLE a probe reaches --
  if (parent) {
    const probes: string[] = [];
    const pair = remainderPair({
      bones: [{ name: 'root' }, { name: 'b', parent: 'root' }],
      slots: [{ name: 's', bone: 'root', attachment: 'm' }, { name: 'w', bone: 'root', attachment: 'x' }, { name: 'c', bone: 'root', attachment: 'k' }, { name: 'r', bone: 'root', attachment: 'q' }, { name: 'l', bone: 'root', attachment: 'lm' }],
      skins: { default: { s: { m: { kind: 'mesh', xy: [0, 0, 1, 0, 0, 1] } }, w: { x: { kind: 'mesh', weighted: [[{ bone: 'b', x: 0, y: 0, w: 1 }], [{ bone: 'b', x: 1, y: 0, w: 1 }], [{ bone: 'b', x: 0, y: 1, w: 1 }]] } }, c: { k: { kind: 'clipping', xy: [0, 0, 1, 0, 0, 1] } }, r: { q: { kind: 'region', path: 'seq', frames: 3 } }, l: { src: { kind: 'mesh', xy: [0, 0, 1, 0, 0, 1] }, lm: { kind: 'linkedmesh', source: 'src' } } } },
      events: { e: { int: 1 }, g: {} },
      constraints: [{ type: 'slider', name: 'sl', animation: 'sa', time: 0.5 }],
      anims: {
        a: {
          deform: [
            { slot: 's', attachment: 'm', keys: [{ time: 0, vertices: [1, 1, 1, 1, 1, 1], curve: [0.2, 0.1, 0.4, 0.9] }, { time: 1, offset: 2, vertices: [2] }, { time: 2 }] },
            { slot: 'w', attachment: 'x', keys: [{ time: 0, vertices: [1, 1], curve: 'stepped' }, { time: 1, vertices: [1, 1, 1, 1, 1, 1] }] },
            { slot: 'c', attachment: 'k', keys: [{ time: 0 }] },
            { slot: 'l', attachment: 'src', keys: [{ time: 0, vertices: [3, 3] }] },
          ],
          sequence: [{ slot: 'r', attachment: 'q', keys: [{ time: 0, mode: 'loop', delay: 0.1 }] }],
          drawOrder: [{ time: 0, offsets: [{ slot: 's', offset: 1 }] }, { time: 1 }],
          events: [{ time: 0, name: 'e' }, { time: 1, name: 'g', string: 'x' }],
        },
        sa: { deform: [{ slot: 's', attachment: 'm', keys: [{ time: 0, vertices: [1] }] }], sequence: [{ slot: 'r', attachment: 'q', keys: [{ time: 0, index: 1 }] }], drawOrder: [{ time: 0 }] },
      },
    });
    // Not pushed onto cdModels: this document is counted, not compared, and the HOLE coverage below reads the compared probes alone.
    const census = animationCensusOf(pair.model, GRID9);
    // By hand: five deform timelines (four in "a", one in the slider's "sa"), one weighted, one on a clipping polygon, one on a linked mesh's source;
    // one Bézier and one stepped segment; partial runs: the offset one of "a"'s s, the short one of w, the short one of l's source, "sa"'s one number — four;
    // keys with no run: s's last and the clip's — two; "sa" is a slider's animation: its deform, its sequence and its draw order.
    const want: Partial<Record<AnimationCensusField, number>> = {
      deform: 5, deformWeighted: 1, deformPath: 0, deformClipping: 1, deformLinked: 1, deformBezier: 1, deformStepped: 1, deformPartialRun: 4, deformEmptyKey: 2, deformSlider: 1,
      sequence: 2, sequenceRegion: 2, sequenceSlider: 1, drawOrder: 2, drawOrderEmpty: 2, drawOrderSlider: 1, events: 1, eventPayload: 2,
    };
    for (const [field, n] of Object.entries(want)) if (census[field as AnimationCensusField] !== n) probes.push(`${field} counted ${census[field as AnimationCensusField]}, not ${n}`);
    // The fields no compared row reaches are HOLEs; every one is reached by this suite's CD probes.
    const holes = animationReachLines(rows).filter((l) => l.startsWith('  HOLE')).map((l) => /animations (\S+):/.exec(l)?.[1] ?? l).filter((f) => f in REMAINDER_CENSUS_BLOCKS);
    const reachedByProbes = new Set(cdModels.flatMap((m) => Object.keys(REMAINDER_CENSUS_BLOCKS).filter((f) => (animationCensusOf(m, GRID9)[f as AnimationCensusField] ?? 0) > 0)));
    // deformPath is CP12's: its deformed path is read there.
    const uncovered = holes.filter((f) => f !== 'deformPath' && !reachedByProbes.has(f));
    if (uncovered.length > 0) probes.push(`no compared row and no CD probe reaches ${uncovered.join(', ')}`);
    const ok = probes.length === 0;
    say(
      'CD12_THE_REMAINDERS_CENSUS_COUNTS_A_HAND_MADE_DOCUMENT_AS_COMPUTED_BY_HAND_AND_EVERY_HOLE_IS_A_PROBES',
      ok,
      probeDetail(ok, probes, `${Object.keys(want).length} fields of a document keying every kind counted as by hand; ${holes.length} HOLE(s) over the compared rows — ${holes.join(', ')} — each reached by a CD probe at tolerance 0 (deformPath by CP12's deformed path)`),
      'issue #955: the laterTimelines HOLE is replaced by a census per kind, and a census that miscounts turns a HOLE into a REACH in silence — held on a document whose every count is computed by hand',
    );
    for (const line of animationReachLines(rows)) if (line.startsWith('  HOLE') && holes.some((h) => line.includes(`animations ${h}:`))) console.log(`          ⚠️ HOLE:${line.slice('  HOLE'.length)}`);
  }

  // --- CD13: what the core cannot pose exactly is left out by name --
  if (parent) {
    const probes: string[] = [];
    const tri: RAtt = { kind: 'mesh', xy: [0, 0, 1, 0, 0, 1] };
    const absences: Array<[string, RSpec, string, string]> = [
      ['a deform on a placeholder two skins fill', {
        bones: [{ name: 'root' }], slots: [{ name: 's', bone: 'root', attachment: 'm' }], skins: { default: { s: { m: tri } }, other: { s: { m: tri } } },
        anims: { a: { deform: [{ slot: 's', attachment: 'm', keys: [{ time: 0, vertices: [1, 1] }] }] } },
      }, 'animations.attachments', 'slot "s" shows placeholder "m", which skins "default", "other" fill'],
    ];
    for (const [label, spec, block, expected] of absences) {
      const pair = remainderPair(spec);
      const core = coreDump(readModel(pair.model, label), GRID9);
      const why = core.absent?.find((x) => x[0] === block)?.[1] ?? '';
      if (!why.includes(expected)) probes.push(`${label}: ${block} ${why === '' ? 'posed' : `left out as "${why.slice(0, 200)}"`}, not naming ${JSON.stringify(expected)}`);
      const c = remainderCompare(pair, GRID9);
      if (!c.skipped.some((x) => x.startsWith(`${block}:`))) probes.push(`${label}: compare did not SKIP ${block}`);
    }
    // A slider deforming a curve a path constraint walks leaves the bones out (src/core/constraints_slider.ts).
    const walked = coreDump(readModel(remainderPair({
      bones: [{ name: 'root' }, { name: 'b', parent: 'root', length: 5 }], slots: [{ name: 'p', bone: 'root', attachment: 'k' }],
      skins: { default: { p: { k: { kind: 'path', xy: [0, 0, 10, 0, 20, 0, 30, 0, 40, 0, 50, 0], lengths: [50, 100] } } } },
      constraints: [{ type: 'path', name: 'pc', bones: ['b'], slot: 'p' }, { type: 'slider', name: 'sl', animation: 'sa', time: 0.5 }],
      anims: { sa: { deform: [{ slot: 'p', attachment: 'k', keys: [{ time: 0, vertices: [1, 2] }] }] } },
    }).model, 'the walked-path probe'), GRID9);
    const walkedWhy = walked.absent?.find((x) => x[0] === 'setup.bones')?.[1] ?? '';
    if (!walkedWhy.includes('which deforms walked path attachment(s) "default/p/k"')) probes.push(`a slider deforming a walked path: setup.bones ${walkedWhy === '' ? 'posed' : `left out as "${walkedWhy.slice(0, 200)}"`}`);
    const ok = probes.length === 0;
    say(
      'CD13_WHAT_THE_CORE_CANNOT_POSE_EXACTLY_IS_LEFT_OUT_BY_NAME',
      ok,
      probeDetail(ok, probes, `${absences.length + 1} documents each left out naming why — a deform on a placeholder two skins fill (which record --skin all shows is the file's skin order), a slider deforming a curve a path walks (unmeasured) — and compare SKIPs the block by name`),
      'issue #955: where the model does not hold what decides the pose, or the case was not measured, the block is SKIP by name, never a guess',
    );
  }

  // --- CD14: a slider switching a slot to another attachment clears the deform and the frame the sample set, and naming the one shown keeps them --
  if (parent) {
    const probes: string[] = [];
    const m: RAtt = { kind: 'mesh', xy: [0, 0, 1, 0, 0, 1] };
    const n: RAtt = { kind: 'mesh', xy: [10, 10, 11, 10, 10, 11] };
    const deformOf = (att: string, v: number[]): RKeyed[] => [{ slot: 's', attachment: att, keys: [{ time: 0, vertices: v }] }];
    const toN = { s: { attachment: [{ time: 0, name: 'n' }] } };
    const meshCase = (sa: RAnim, a: RAnim): RSpec => ({ bones: [{ name: 'root' }], slots: [{ name: 's', bone: 'root', attachment: 'm' }], skins: { default: { s: { m, n } } }, constraints: [{ type: 'slider', name: 'sl', animation: 'sa', time: 0.5 }], anims: { sa, a } });
    const seriesCase = (sa: RAnim, a: RAnim): RSpec => ({
      bones: [{ name: 'root' }], slots: [{ name: 's', bone: 'root', attachment: 'r' }], skins: { default: { s: { r: { kind: 'region', path: 'a', frames: 4, setup: 1 }, q: { kind: 'region', path: 'b', frames: 4, setup: 2 } } } },
      constraints: [{ type: 'slider', name: 'sl', animation: 'sa', time: 0.5 }], anims: { sa, a },
    });
    const stepOf = (att: string, index: number): RKeyed[] => [{ slot: 's', attachment: att, keys: [{ time: 0, index }] }];
    const toQ = { s: { attachment: [{ time: 0, name: 'q' }] } };
    // Each case with the sample's row spine-core gave: the attachment shown and its first vertex (a mesh) or its frame (a series).
    const cases: Array<[string, RSpec, string]> = [
      ['m to n over a sample deforming m', meshCase({ slots: toN }, { deform: deformOf('m', [100, 100]) }), 'n 10,10'],
      ['m to n over a sample deforming n (it found m shown)', meshCase({ slots: toN }, { deform: deformOf('n', [100, 100]) }), 'n 10,10'],
      ['naming m over a sample deforming m keeps it', meshCase({ slots: { s: { attachment: [{ time: 0, name: 'm' }] } } }, { deform: deformOf('m', [100, 100]) }), 'm 99.999998,100'],
      ['m to n, then the slider\'s own deform of n', meshCase({ slots: toN, deform: deformOf('n', [7, 7]) }, { deform: deformOf('m', [100, 100]) }), 'n 17,17'],
      ['r to q over a sample stepping r', seriesCase({ slots: toQ }, { sequence: stepOf('r', 3) }), 'q frame 2'],
      ['naming r over a sample stepping r keeps it', seriesCase({ slots: { s: { attachment: [{ time: 0, name: 'r' }] } } }, { sequence: stepOf('r', 3) }), 'r frame 3'],
      ['r to q, then the slider\'s own step of q', seriesCase({ slots: toQ, sequence: stepOf('q', 0) }, { sequence: stepOf('r', 3) }), 'q frame 0'],
    ];
    for (const [label, spec, expected] of cases) {
      const pair = remainderPair(spec);
      cdModels.push(pair.model);
      const d = remainderSpine(pair, ONE_SAMPLE);
      const row = d.animations.find((x) => x.name === 'a')?.samples[0].attachments[0];
      const v = (row?.[3] ?? []) as number[];
      const read = row === undefined ? 'none' : spec.skins.default.s[row[1]]?.kind === 'region' ? `${row[1]} frame ${Math.round(v[4] - v[0]) - 1}` : `${row[1]} ${v[0]},${v[1]}`;
      if (read !== expected) probes.push(`${label}: spine-core's sample read ${read}, not the measured ${expected}`);
      const c = remainderCompare(pair, ONE_SAMPLE);
      if (!c.identical || blocksSkipped(c).length > 0) probes.push(`${label}: the core ${blocksSkipped(c).join('; ') || c.first}`);
    }
    const ok = probes.length === 0;
    say(
      'CD14_A_SLIDER_SWITCHING_A_SLOT_CLEARS_THE_DEFORM_AND_THE_FRAME_THE_SAMPLE_SET_AND_NAMING_THE_ONE_SHOWN_KEEPS_THEM',
      ok,
      probeDetail(ok, probes, `${cases.length} hand-written switches, each spine-core's row as measured and the core exact at tolerance 0 at setup and at the sample: a switch to another mesh or series drew it undeformed at its setup frame — even over a sample keying the one switched to — naming the one shown kept the sample's deform and frame, and the slider's own keys after its switch applied`),
      'issue #955: the sample\'s deform and sequence timelines are matched against what the slot shows after the sample\'s own switches, and a slider switching the slot to another attachment clears them (src/core/deform.ts, *A switch*). The first reading — every timeline matched against the slot\'s final attachment — posed the second case deformed, which spine-core does not',
    );
  }


}
