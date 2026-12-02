import { writeProbeRig } from '../support/probe-rig.ts';
import { reportCase, probeDetail } from '../support/report.ts';
import { gateProbe } from '../support/gate-probe.ts';
import { refusal, type ProbeDirs } from '../support/probe-refusal.ts';
import { gateProbeArtifacts } from '../support/probe-build.ts';
import type { CompileResult, SpineSkeletonJson, SpineSlot } from '../../src/types.ts';
import { join } from 'node:path';
import { writeFileSync, readFileSync } from 'node:fs';
import { compile } from '../../src/compile.ts';
import { docDropSlot } from '../support/document-timeline-probes.ts';
import { stepProbe } from '../support/stepped-probe.ts';
import { PROTOCOL_FPS } from '../../src/render.ts';

// ---------------------------------------------------------------------------
// draw-order timelines
// ---------------------------------------------------------------------------
//
// The probe rig emits two slots, `block` (index 0) and `marker` (index 1), which
// is the smallest skeleton in which a draw-order key can be both right and
// wrong. Nothing in the owning project's fixtures keys draw order, so without
// this suite the emitter would ship with no negative control at all.
//
// Three of the four breaks below load with no error in Spine's own parser, and
// the fourth does not load at ALL — see A31's comment in `src/validate.ts`.

/** `block` moves one place later; `marker` therefore moves one place earlier. */
function drawOrderMotion(offsets: Array<{ slot: string; offset: number }>): Record<string, unknown> {
  return {
    spec: 'rigc-motion/1',
    archetype: 'static_probe',
    cut: 'static_probe',
    easings: {},
    animations: {
      swap: {
        duration: 1,
        loop: false,
        drawOrder: [{ t: 0 }, { t: 0.5, offsets }, { t: 1 }],
        tracks: [],
      },
    },
  };
}

const LEGAL_SWAP = drawOrderMotion([{ slot: 'block', offset: 1 }]);

/** The first `offsets` array in the emitted skeleton, for a mutant to break. */
function firstOffsets(skeleton: Record<string, unknown>): Array<Record<string, unknown>> {
  const animations = skeleton.animations as Record<string, { drawOrder?: Array<Record<string, unknown>> }>;
  const keys = animations.swap.drawOrder;
  if (!keys) throw new Error('the probe emitted no drawOrder timeline');
  return keys[1].offsets as Array<Record<string, unknown>>;
}

function runDrawOrderSuite(): number {
  const dirs = writeProbeRig();
  let bad = 0;
  console.log('\n── draw-order timelines (self-contained) ──');
  const say = (name: string, ok: boolean, detail: string, why: string): void => {
    bad += reportCase(name, ok, detail, why);
  };

  const green = gateProbe(dirs, LEGAL_SWAP);
  say(
    'CONTROL_A_DRAW_ORDER_TIMELINE_IS_GREEN',
    green.failures.length === 0 && green.passed.includes('A31_DRAW_ORDER_OFFSETS_RESOLVE'),
    green.failures.length === 0
      ? `A31_DRAW_ORDER_OFFSETS_RESOLVE ${
          green.passed.includes('A31_DRAW_ORDER_OFFSETS_RESOLVE') ? 'ran and held' : 'did NOT run'
        } on a legal swap-and-restore`
      : `[${green.failures.map((f) => `${f.assertion}: ${f.detail}`).join('; ')}]`,
    'without a positive control a suite of breaks cannot tell a working gate from one that fails everything',
  );

  // --- the compiler refuses, by name ---------------------------------------
  for (const [name, motion, expect, why] of [
    [
      'O01_offset_leaves_the_slot_array',
      drawOrderMotion([{ slot: 'block', offset: 4 }]),
      'outside the 2 emitted slots',
      'the parser writes past the end, leaves a −1 hole, and fills it from unchanged[-1] — undefined, silently',
    ],
    [
      'O02_one_slot_offset_twice_in_one_key',
      drawOrderMotion([
        { slot: 'block', offset: 1 },
        { slot: 'block', offset: 0 },
      ]),
      'is offset twice in one key',
      'two writes at one cursor position: the second wins and the first move is simply lost',
    ],
    [
      'O03_offsets_a_slot_the_rig_does_not_emit',
      drawOrderMotion([{ slot: 'nowhere', offset: 1 }]),
      'is not one this rig emits',
      'SkeletonJson.ts:1345 throws `Draw order slot not found` — but in the consumer process, which is late',
    ],
  ] as Array<[string, Record<string, unknown>, string, string]>) {
    const message = refusal(dirs, motion);
    say(
      name,
      message !== null && message.includes(expect),
      message === null ? 'the compile went through — the broken timeline was emitted' : `refused with: ${message}`,
      why,
    );
  }

  // --- the validator catches the same shapes in a foreign artifact ----------
  const outOfRange = gateProbeArtifacts(
    dirs,
    LEGAL_SWAP,
    (skeleton) => {
      firstOffsets(skeleton)[0].offset = 5;
    },
    'spine',
    // The same offset in the document (issue #1025, cut 4c-5a): A10 fires on the break too, where spine-core's apply throws.
    { forge: (doc) => void (((doc.animations as Array<{ name: string; drawOrder: Array<{ offsets: Array<Record<string, unknown>> }> }>).find((a) => a.name === 'swap')?.drawOrder[1].offsets[0] ?? {}).offset = 5) },
  );
  say(
    'O04_A31_catches_an_out_of_range_offset',
    outOfRange.failures.some((f) => f.assertion === 'A31_DRAW_ORDER_OFFSETS_RESOLVE'),
    outOfRange.failures.find((f) => f.assertion === 'A31_DRAW_ORDER_OFFSETS_RESOLVE')?.detail ??
      'A31 accepted an offset that lands outside the slot array',
    'a hand-written or foreign skeleton never went through the compiler, so the gate must find this from the file',
  );

  // Descending slot order does not load WRONG — it does not load. The round trip
  // must therefore be refused rather than attempted, or this control hangs the
  // suite that is supposed to prove the gate works.
  const descending = gateProbeArtifacts(dirs, LEGAL_SWAP, (skeleton) => {
    firstOffsets(skeleton).length = 0;
    firstOffsets(skeleton).push({ slot: 'marker', offset: -1 }, { slot: 'block', offset: 1 });
  });
  const a00 = descending.failures.find((f) => f.assertion === 'A00_ROUNDTRIP_PARSE');
  say(
    'O05_A31_catches_descending_offsets_before_the_parser_hangs',
    descending.failures.some((f) => f.assertion === 'A31_DRAW_ORDER_OFFSETS_RESOLVE') &&
      a00 !== undefined &&
      a00.detail.includes('not attempted'),
    a00 ? `A31 named it and A00 reported: ${a00.detail}` : 'A00 was attempted anyway — this run got lucky, not correct',
    'readDrawOrder walks a forward-only cursor, so an earlier slot after a later one spins until the process dies',
  );

  const curved = gateProbeArtifacts(dirs, LEGAL_SWAP, (skeleton) => {
    const animations = skeleton.animations as Record<string, { drawOrder?: Array<Record<string, unknown>> }>;
    animations.swap.drawOrder![1].curve = [0, 0, 1, 1];
  });
  say(
    'O06_A05_reaches_the_draw_order_group',
    curved.failures.some((f) => f.assertion === 'A05_CURVE_ARRAY_LENGTH'),
    curved.failures.find((f) => f.assertion === 'A05_CURVE_ARRAY_LENGTH')?.detail ??
      'A05 did not walk the drawOrder group — its curve arrays are unchecked',
    'a draw order is stepped by nature; the parser ignores a stray curve rather than rejecting it',
  );

  // --- the slot nothing fills, and the index it holds (issue #575) ----------
  //
  // Everything above this line is about an offset counted against the slot
  // array. #575 is about the array itself: a slot no skin filled was DROPPED
  // rather than emitted, so the array a `drawOrder` key counts against was a
  // slot shorter than the rig's own table, and nothing said so. Two production
  // exports declaring 53 and 61 slots built green at 51 and 57.
  //
  // The probe gets a third slot between the two it already has, filled by
  // nothing, which is the smallest rig in which the drop can be seen: it moves
  // `marker` from index 2 to index 1 and takes `offset: 2` — a move to the
  // bottom of the rig's own three-slot table — out of range on the way.
  const wide = writeProbeRig({
    slots: [
      { name: 'block', bone: 'block', attachment: 'block' },
      { name: 'ghost', bone: 'block', attachment: null },
      { name: 'marker', bone: 'block', attachment: 'marker' },
    ],
  });
  /** Compile one motion against a probe rig and hand back what was emitted. */
  const buildProbe = (at: ProbeDirs, motion: Record<string, unknown>): CompileResult => {
    const motionPath = join(at.dir, 'probe.motion.json');
    writeFileSync(motionPath, `${JSON.stringify(motion, null, 2)}\n`);
    return compile({ rigPath: at.rigPath, motionPath, outDir: at.outDir, imagesDir: at.dir });
  };
  // Read back rather than restated: the declared table is the rig file's own,
  // so the comparison below is between two derivations of one list and there is
  // no third copy here for the tree to drift away from.
  const declaredSlots = (
    JSON.parse(readFileSync(wide.rigPath, 'utf8')) as { slots: Array<{ name: string }> }
  ).slots.map((s) => s.name);
  const wideBuild = buildProbe(wide, LEGAL_SWAP);
  const wideSlots = (JSON.parse(wideBuild.skeletonText) as SpineSkeletonJson).slots;
  const wideGate = gateProbe(wide, LEGAL_SWAP);
  const emptySlot = wideSlots.find((s) => s.name === 'ghost');
  // The drop, re-planted: the array the compiler used to emit for this very rig.
  const replanted = wideSlots.filter((s) => s.name !== 'ghost');
  const indexIn = (slots: SpineSlot[], name: string): number => slots.findIndex((s) => s.name === name);
  const emission = [
    ...(wideSlots.map((s) => s.name).join(', ') === declaredSlots.join(', ')
      ? []
      : [
          `the rig declares [${declaredSlots.join(', ')}] and the build emitted ` +
            `[${wideSlots.map((s) => s.name).join(', ')}]`,
        ]),
    ...(emptySlot !== undefined && emptySlot.attachment === undefined
      ? []
      : [
          emptySlot === undefined
            ? 'the slot no skin fills is not in the emitted array at all'
            : `the slot no skin fills carries attachment ${JSON.stringify(emptySlot.attachment)}; an empty slot is ` +
              'written with no `attachment` key at all, which is how `SkeletonJson` spells "shows nothing"',
        ]),
    ...(wideGate.failures.length === 0 && wideGate.passed.includes('A00_ROUNDTRIP_PARSE')
      ? []
      : [
          wideGate.failures.length === 0
            ? 'A00_ROUNDTRIP_PARSE did not run, so nothing read the empty slot back through the official parser'
            : `the gate went red on it: [${wideGate.failures.map((f) => `${f.assertion}: ${f.detail}`).join('; ')}]`,
        ]),
    // The plant. A control that only measured the build would read the same on
    // a compiler that had never stopped dropping the slot, because it would be
    // comparing the drop against a table it also derived from the drop.
    ...(indexIn(replanted, 'marker') < indexIn(wideSlots, 'marker')
      ? []
      : [
          `re-planting the drop leaves "marker" at index ${indexIn(replanted, 'marker')}, which is where the ` +
            `emitted array already puts it (${indexIn(wideSlots, 'marker')}) — this probe cannot tell the two apart`,
        ]),
  ];
  say(
    'O25_A_SLOT_NO_SKIN_FILLS_IS_EMITTED_IN_ITS_DECLARED_PLACE',
    emission.length === 0,
    probeDetail(
      emission.length === 0,
      emission,
      `the rig's ${declaredSlots.length} declared slot(s) came back as ${wideSlots.length}, in order, with "ghost" ` +
        'carrying no `attachment` key and the gate green through A00_ROUNDTRIP_PARSE; with the drop re-planted the ' +
        `array is [${replanted.map((s) => s.name).join(', ')}] and "marker" moves from index ` +
        `${indexIn(wideSlots, 'marker')} to ${indexIn(replanted, 'marker')}`,
    ),
    "an empty slot is legal Spine data — `SkeletonJson`'s slot reader takes `attachment` with a null default, and " +
      '34 of the 52 slots of the official spineboy-pro export omit the key — so dropping one is not a smaller ' +
      'file, it is a different rig: every slot below it moves up one index, which is what a `drawOrder` key\'s ' +
      'offsets and an index-keyed consumer both count against',
  );

  // ⚠️ `rig-play` and not the default: A26 is an ARCHETYPE assertion, so under
  // `spine` it does not execute at all and a control reading "no A26 failure"
  // off that run would be reading an assertion that never ran.
  const dropped = gateProbeArtifacts(
    wide,
    LEGAL_SWAP,
    (skeleton) => {
      const slots = skeleton.slots as Array<{ name: string }>;
      slots.splice(
        slots.findIndex((s) => s.name === 'ghost'),
        1,
      );
    },
    'rig-play',
    { forge: (doc) => docDropSlot(doc, 'ghost') },
  );
  const droppedDetail = dropped.failures.find((f) => f.assertion === 'A26_SLOT_DRAW_ORDER')?.detail ?? null;
  say(
    'O26_A26_NAMES_A_SLOT_THE_RIG_DECLARES_AND_THE_SKELETON_DROPS',
    droppedDetail !== null && droppedDetail.includes('"ghost"'),
    droppedDetail === null
      ? 'A26_SLOT_DRAW_ORDER accepted a skeleton a slot shorter than the table it is checked against'
      : `A26_SLOT_DRAW_ORDER: ${droppedDetail}`,
    'A26 accepted any SUBSEQUENCE of the rig\'s table until #575, which is why the drop it was meant to catch ' +
      'passed through it: the gate had been written around the compiler\'s own behaviour, so a build 2 slots short ' +
      'of its spec was green by construction. A licence this wide is not a gate, and the half that closes it has ' +
      'to be seen firing',
  );

  const reordered = gateProbeArtifacts(
    wide,
    LEGAL_SWAP,
    (skeleton) => {
      const slots = skeleton.slots as Array<{ name: string }>;
      const from = slots.findIndex((s) => s.name === 'marker');
      slots.splice(slots.findIndex((s) => s.name === 'ghost'), 0, slots.splice(from, 1)[0]);
    },
    'rig-play',
    { forge: (doc) => {
      const slots = doc.slots as Array<{ name: string }>;
      const from = slots.findIndex((s) => s.name === 'marker');
      slots.splice(slots.findIndex((s) => s.name === 'ghost'), 0, slots.splice(from, 1)[0]);
    } },
  );
  const reorderedDetail = reordered.failures.find((f) => f.assertion === 'A26_SLOT_DRAW_ORDER')?.detail ?? null;
  const frames = stepProbe(wide, LEGAL_SWAP, 'swap', PROTOCOL_FPS);
  const drawn = [...new Set(frames.flatMap((frame) => frame.pieces.map((piece) => piece.slot)))].sort();
  const filled = wideSlots.filter((s) => s.attachment !== undefined).map((s) => s.name).sort();
  const standing = [
    ...(reorderedDetail !== null && /out of order/.test(reorderedDetail)
      ? []
      : [
          reorderedDetail === null
            ? 'A26_SLOT_DRAW_ORDER let a reordered slot array through — the completeness half has swallowed the ' +
              'order half, which is the whole of what this assertion used to be'
            : `A26_SLOT_DRAW_ORDER reported "${reorderedDetail}" on a reordered array, which is the missing-slot ` +
              'half answering for the order half',
        ]),
    ...(drawn.join(', ') === filled.join(', ')
      ? []
      : [`the posed frames drew [${drawn.join(', ')}] where the filled slots are [${filled.join(', ')}]`]),
  ];
  say(
    'O27_THE_ORDER_HALF_STILL_FIRES_AND_THE_EMPTY_SLOT_DRAWS_NOTHING',
    standing.length === 0,
    probeDetail(
      standing.length === 0,
      standing,
      `moving "marker" above "ghost" is refused as an ORDER fault — "${reorderedDetail}" — and stepping the ` +
        `animation through spine-core draws [${drawn.join(', ')}], which is exactly the slot(s) something fills`,
    ),
    'two halves of one assertion are two ways for one to answer for the other, and an empty slot that raised an ' +
      'error in the renderer would make "emit it rather than drop it" a repair that moved the failure downstream ' +
      'instead of removing it',
  );
  return bad;
}

export { runDrawOrderSuite };
