import { docSlotTimelines, docKeys } from '../../support/document-timeline-probes.ts';
import { gateProbe } from '../../support/gate-probe.ts';
import { gateProbeArtifacts } from '../../support/probe-build.ts';
import { refusal, type ProbeDirs } from '../../support/probe-refusal.ts';
import { writeProbeRig } from '../../support/probe-rig.ts';
import { probeDetail } from '../../support/report.ts';
import { STATIC_MOTION } from '../../support/static-motion.ts';
import type { validate } from '../../support/supplier-journal.ts';
import { compile } from '../../../src/compile.ts';
import { posableFromText } from '../../../src/render.ts';
import { SLOT_COLOR_CHANNELS, CHANNELS_BY_KIND } from '../../../src/timelines.ts';
import { SKIP_NO_SEPARABLE_COLOR } from '../../../src/validate.ts';
import {
  Skeleton,
  AnimationState,
  AnimationStateData,
  Property,
  RGBATimeline,
  RGBTimeline,
  AlphaTimeline,
  RGBA2Timeline,
  RGB2Timeline,
} from '@esotericsoftware/spine-core';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { StaticRigCaseReporter } from './static-pose.ts';

function runSeparableColourCases(say: StaticRigCaseReporter): void {
  // --- S82-S89: the separable colour timelines (issue #730) ------------------
  //
  // ⭐ The format has five slot colour timelines and the motion spec spelled two
  // of them: an `rgb` and an `alpha` with their own key times, and an `rgb2`,
  // were each a `SLOT_TIMELINE` blocker in `ingest` and a compile refusal in a
  // spec. They are not spellings of `rgba`. Each poses a SUBSET of the slot's
  // colour and leaves the rest where it was, so folding an `rgb` and an `alpha`
  // into one `rgba` states each channel at the other's key times — a value
  // nobody keyed — and a lone `alpha` has no `rgba` spelling at all.
  //
  // ⚠️ The rig gives both slots a setup colour whose alpha is not 1, and the
  // expected setup channels are read off those two strings rather than typed,
  // because "leaves the alpha alone" is only visible against an alpha that is
  // not the default. The key values are exact fifths, so every hex channel is a
  // whole byte and the arithmetic below is the spec's.
  const SEPARABLE = 'A45_SEPARABLE_COLOR_TIMELINES_OWN_THEIR_CHANNELS_AND_POSE_AS_WRITTEN';
  const TINT = 'A43_TWO_COLOR_TINT_LOADS_AND_POSES_AS_WRITTEN';
  const BLOCK_COLOR = 'ffffff99';
  const MARKER_COLOR = 'ffffffcc';
  const separableSlots = (markerDark: boolean): Record<string, unknown> => ({
    slots: [
      { name: 'block', bone: 'block', attachment: 'block', color: BLOCK_COLOR },
      { name: 'marker', bone: 'block', attachment: 'marker', color: MARKER_COLOR, ...(markerDark ? { dark: '204060' } : {}) },
    ],
  });
  const separableRig = writeProbeRig(separableSlots(true));
  const hexChannels = (hex: string): number[] =>
    Array.from({ length: hex.length / 2 }, (_, i) => Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16) / 255);
  const blockSetup = hexChannels(BLOCK_COLOR);
  const markerSetup = hexChannels(MARKER_COLOR);
  const rgbTrack = { slot: 'block', property: 'rgb', keys: [{ t: 0, v: [1, 1, 1], ease: 'soft' }, { t: 1, v: [0.2, 0.4, 0.6] }] };
  const alphaTrack = { slot: 'block', property: 'alpha', keys: [{ t: 0.5, v: [1] }, { t: 1.5, v: [0.2] }] };
  const rgb2Track = {
    slot: 'marker',
    property: 'rgb2',
    keys: [{ t: 0, v: [1, 1, 1, 0, 0, 0], ease: 'soft' }, { t: 1, v: [0.8, 0.6, 0.4, 0.2, 0.4, 0.6] }],
  };
  // The duration is the last key's, read off the tracks, because `compile`
  // refuses a declared duration its keys do not reach.
  const separableMotion = (tracks: Array<{ keys: Array<{ t: number }> }>): Record<string, unknown> => ({
    ...STATIC_MOTION,
    easings: { soft: [0.42, 0, 0.58, 1] },
    animations: { split: { duration: Math.max(...tracks.flatMap((track) => track.keys.map((k) => k.t))), loop: false, tracks } },
  });
  const emitSeparable = (dirs: ProbeDirs, motion: Record<string, unknown>): ReturnType<typeof compile> => {
    const motionPath = join(dirs.dir, 'probe.motion.json');
    writeFileSync(motionPath, `${JSON.stringify(motion, null, 2)}\n`);
    return compile({ rigPath: dirs.rigPath, motionPath, outDir: dirs.outDir, imagesDir: dirs.dir });
  };
  const emittedSlot = (result: ReturnType<typeof compile>, slot: string): Record<string, Array<Record<string, unknown>>> => {
    const skeleton = JSON.parse(result.skeletonText) as {
      animations?: Record<string, { slots?: Record<string, Record<string, Array<Record<string, unknown>>>> }>;
    };
    return skeleton.animations?.split?.slots?.[slot] ?? {};
  };
  /** The loaded animation's timelines on one slot, by class, as spine-core built them. */
  const loadedOn = (result: ReturnType<typeof compile>, slot: string): string[] => {
    const data = posableFromText(result.skeletonText, result.atlasText, separableRig.outDir).data;
    const index = data.findSlot(slot)?.index ?? -1;
    return (data.findAnimation('split')?.timelines ?? [])
      .filter((t) => (t as unknown as { slotIndex?: number }).slotIndex === index)
      .map((t) => t.constructor.name);
  };
  /** The animation alone on track 0, stepped to one time, as a player poses it. */
  const posedAt = (
    result: ReturnType<typeof compile>,
    slot: string,
    time: number,
  ): { light: number[]; dark: number[] | null } => {
    const data = posableFromText(result.skeletonText, result.atlasText, separableRig.outDir).data;
    const skeleton = new Skeleton(data);
    const state = new AnimationState(new AnimationStateData(data));
    state.setAnimation(0, 'split', false);
    skeleton.setupPose();
    state.update(time);
    state.apply(skeleton);
    const pose = skeleton.findSlot(slot)!.appliedPose;
    return {
      light: [pose.color.r, pose.color.g, pose.color.b, pose.color.a],
      dark: pose.darkColor ? [pose.darkColor.r, pose.darkColor.g, pose.darkColor.b] : null,
    };
  };
  const shown = (c: readonly number[] | null): string => (c === null ? 'none' : `(${c.map((n) => n.toFixed(4)).join(', ')})`);
  const same = (a: readonly number[] | null, b: readonly number[]): boolean =>
    a !== null && a.length === b.length && a.every((n, i) => Math.abs(n - b[i]) <= 1 / 510);
  const detailsOf = (report: ReturnType<typeof validate>, assertion: string): string[] =>
    report.failures.filter((f) => f.assertion === assertion).map((f) => f.detail);

  const allThree = separableMotion([rgbTrack, alphaTrack, rgb2Track]);
  const correct = gateProbe(separableRig, allThree);
  say(
    'S82_A_RIG_KEYING_RGB_ALPHA_AND_RGB2_IS_GREEN_AND_BOTH_COLOUR_RULES_MEASURED_IT',
    correct.failures.length === 0 && correct.passed.includes(SEPARABLE) && correct.passed.includes(TINT),
    correct.failures.length === 0
      ? `A45 ${correct.passed.includes(SEPARABLE) ? 'ran and held' : 'did NOT run'} and A43 ` +
        `${correct.passed.includes(TINT) ? 'ran and held' : 'did NOT run'} on a rig keying rgb and alpha on one slot ` +
        `and rgb2 on another; ${correct.passed.length} assertion(s) passed, ${correct.skipped.length} skipped`
      : `[${correct.failures.map((f) => `${f.assertion}: ${f.detail}`).join('; ')}]`,
    'the positive control the plants below are worth nothing without, and the first rig in this file to key any ' +
      'of the three: a green here is also the statement that `rgb` and `alpha` on ONE slot — the card\'s own ' +
      'shape, two timelines on their own key times — reach the gate without any rule objecting to the pair',
  );

  const split = emitSeparable(separableRig, allThree);
  const block = emittedSlot(split, 'block');
  const blockClasses = loadedOn(split, 'block');
  const rgbKeys = block.rgb ?? [];
  // t=0 is an rgb key and lies before the alpha's first key; t=1.5 is an
  // alpha key and lies past the rgb's last. Each is a time only one of the
  // two timelines keys, which is where "leaves the other channel alone" is
  // visible at all.
  const atRgbKey = posedAt(split, 'block', rgbTrack.keys[0].t);
  const atAlphaKey = posedAt(split, 'block', alphaTrack.keys[1].t);
  const rgbProbes = [
    ...(Object.keys(block).join(',') === 'rgb,alpha' ? [] : [`slot "block" emitted [${Object.keys(block).join(', ')}], and the spec keys rgb then alpha`]),
    ...(rgbKeys.length === rgbTrack.keys.length && rgbKeys.every((k) => typeof k.color === 'string' && /^[0-9a-f]{6}$/.test(k.color))
      ? []
      : [`the rgb keys are ${JSON.stringify(rgbKeys)} — an rgb key is \`color\` in six hex digits`]),
    ...(Array.isArray(rgbKeys[0]?.curve) && (rgbKeys[0].curve as unknown[]).length === 4 * 3
      ? []
      : [`the eased rgb key carries curve ${JSON.stringify(rgbKeys[0]?.curve)}, and three channels take twelve numbers`]),
    ...(blockClasses.includes('RGBTimeline') && !blockClasses.includes('RGBATimeline')
      ? []
      : [`spine-core loaded [${blockClasses.join(', ')}] for slot "block"`]),
    ...(same(atRgbKey.light.slice(0, 3), rgbTrack.keys[0].v) ? [] : [`at the rgb key t=${rgbTrack.keys[0].t} rgb is ${shown(atRgbKey.light.slice(0, 3))}`]),
    ...(same([atRgbKey.light[3]], [blockSetup[3]])
      ? []
      : [`at t=${rgbTrack.keys[0].t}, before the alpha's first key, alpha is ${shown([atRgbKey.light[3]])} and not the setup's ${shown([blockSetup[3]])}`]),
    ...(same(atAlphaKey.light.slice(0, 3), rgbTrack.keys[1].v)
      ? []
      : [`at the alpha key t=${alphaTrack.keys[1].t}, past the rgb's last key, rgb is ${shown(atAlphaKey.light.slice(0, 3))}`]),
  ];
  const rgbHeld = rgbProbes.length === 0;
  say(
    'S83_AN_RGB_TRACK_IS_EMITTED_AS_ITSELF_AND_LEAVES_THE_ALPHA_TO_THE_TIMELINE_THAT_KEYS_IT',
    rgbHeld,
    probeDetail(
      rgbHeld,
      rgbProbes,
      `slot "block" emitted [${Object.keys(block).join(', ')}], loaded as [${blockClasses.join(', ')}]; posed at ` +
        `t=${rgbTrack.keys[0].t} ${shown(atRgbKey.light)} with the setup alpha ${shown([blockSetup[3]])} standing, and at ` +
        `t=${alphaTrack.keys[1].t} ${shown(atAlphaKey.light)} with the rgb held at its last key`,
      (count) => `${count} thing(s) the rgb track did not do:`,
    ),
    'the card\'s shape exactly: the two channels on two timelines with their own key times. An emitter that ' +
      'folded them into one `rgba` would have to write an alpha at t=0 and an rgb at t=1.5, which are values ' +
      'nobody keyed — and the first of those is the setup alpha only by accident of this spec. The loaded class ' +
      'is read here rather than at the gate because against the linked parser it cannot come out any other way',
  );

  const alone = emitSeparable(separableRig, separableMotion([alphaTrack]));
  const aloneKeys = emittedSlot(alone, 'block').alpha ?? [];
  const aloneClasses = loadedOn(alone, 'block');
  const beforeAlpha = posedAt(alone, 'block', 0);
  const atLastAlpha = posedAt(alone, 'block', alphaTrack.keys[1].t);
  const aloneProbes = [
    ...(aloneKeys.length === alphaTrack.keys.length &&
    aloneKeys.every((k, i) => k.value === alphaTrack.keys[i].v[0] && k.color === undefined)
      ? []
      : [`the alpha keys are ${JSON.stringify(aloneKeys)} — an alpha key is a number in \`value\``]),
    ...(Object.keys(emittedSlot(alone, 'block')).join(',') === 'alpha' ? [] : ['the slot emitted a timeline besides the alpha']),
    ...(aloneClasses.join(',') === 'AlphaTimeline' ? [] : [`spine-core loaded [${aloneClasses.join(', ')}] for slot "block"`]),
    ...(same(beforeAlpha.light, blockSetup) ? [] : [`at t=0, before the first key, the colour is ${shown(beforeAlpha.light)}`]),
    ...(same([atLastAlpha.light[3]], alphaTrack.keys[1].v) ? [] : [`at the last key the alpha is ${shown([atLastAlpha.light[3]])}`]),
    ...(same(atLastAlpha.light.slice(0, 3), blockSetup.slice(0, 3))
      ? []
      : [`at the last key the rgb is ${shown(atLastAlpha.light.slice(0, 3))}, and nothing keys it`]),
  ];
  const aloneHeld = aloneProbes.length === 0;
  say(
    'S84_AN_ALPHA_KEYED_ALONE_IS_ONE_NUMBER_PER_KEY_AND_POSES_NOTHING_ELSE',
    aloneHeld,
    probeDetail(
      aloneHeld,
      aloneProbes,
      `emitted ${JSON.stringify(aloneKeys)}, loaded as [${aloneClasses.join(', ')}]; posed ${shown(beforeAlpha.light)} ` +
        `before its first key and ${shown(atLastAlpha.light)} at its last, the rgb at the setup's ` +
        `${shown(blockSetup.slice(0, 3))} throughout`,
      (count) => `${count} thing(s) the alpha track did not do:`,
    ),
    'the timeline with no `rgba` spelling at all: an `rgba` key poses the light rgb too, so a fade written that ' +
      'way pins the colour of whatever else tints the slot. It is also the one colour shape stored as a number ' +
      'rather than a byte, which is why the keys are compared to the spec\'s own `v` and not to a hex',
  );

  const marker = emittedSlot(split, 'marker');
  const markerKeys = marker.rgb2 ?? [];
  const markerClasses = loadedOn(split, 'marker');
  const atTint = posedAt(split, 'marker', rgb2Track.keys[1].t);
  const tintProbes = [
    ...(Object.keys(marker).join(',') === 'rgb2' ? [] : [`slot "marker" emitted [${Object.keys(marker).join(', ')}]`]),
    ...(markerKeys.every((k) => /^[0-9a-f]{6}$/.test(String(k.light)) && /^[0-9a-f]{6}$/.test(String(k.dark)))
      ? []
      : [`the rgb2 keys are ${JSON.stringify(markerKeys)} — light and dark are six hex digits each`]),
    ...(Array.isArray(markerKeys[0]?.curve) && (markerKeys[0].curve as unknown[]).length === 4 * 6
      ? []
      : [`the eased rgb2 key carries curve ${JSON.stringify(markerKeys[0]?.curve)}, and six channels take 24 numbers`]),
    ...(markerClasses.join(',') === 'RGB2Timeline' ? [] : [`spine-core loaded [${markerClasses.join(', ')}] for slot "marker"`]),
    ...(same(atTint.light.slice(0, 3), rgb2Track.keys[1].v.slice(0, 3)) ? [] : [`the light rgb posed ${shown(atTint.light.slice(0, 3))}`]),
    ...(same(atTint.dark, rgb2Track.keys[1].v.slice(3, 6)) ? [] : [`the dark colour posed ${shown(atTint.dark)}`]),
    ...(same([atTint.light[3]], [markerSetup[3]])
      ? []
      : [`the light alpha posed ${shown([atTint.light[3]])}, and an rgb2 leaves the setup's ${shown([markerSetup[3]])}`]),
  ];
  const tintHeld = tintProbes.length === 0;
  say(
    'S85_AN_RGB2_TRACK_ON_A_SLOT_WITH_A_DARK_IS_EMITTED_AS_ITSELF_AND_LEAVES_THE_LIGHT_ALPHA',
    tintHeld,
    probeDetail(
      tintHeld,
      tintProbes,
      `slot "marker" emitted rgb2 ${JSON.stringify(markerKeys.map((k) => ({ light: k.light, dark: k.dark })))}, loaded as ` +
        `[${markerClasses.join(', ')}]; posed at t=${rgb2Track.keys[1].t} light ${shown(atTint.light)}, dark ${shown(atTint.dark)}`,
      (count) => `${count} thing(s) the rgb2 track did not do:`,
    ),
    'the two-colour tint with the light alpha left out, and the alpha is the half worth a clause: `rgba2` would ' +
      'have to state one, and the setup\'s is not 1 here precisely so that a folded emission would show',
  );

  const darkless = writeProbeRig(separableSlots(false));
  const darklessRefusal = refusal(darkless, separableMotion([rgb2Track]));
  const orphan = gateProbeArtifacts(
    separableRig,
    separableMotion([rgb2Track]),
    (skeleton) => {
      for (const slot of (skeleton.slots ?? []) as Array<Record<string, unknown>>) delete slot.dark;
    },
    'spine',
    // Every slot's `dark` taken out of the document too (issue #1025, cut 4c-3).
    { forge: (doc) => { for (const slot of doc.slots as Array<Record<string, unknown>>) delete slot.dark; } },
  );
  const orphanDetails = detailsOf(orphan, TINT);
  const orphanProbes = [
    ...(darklessRefusal !== null &&
    darklessRefusal.includes('slot "marker" declares no setup "dark"') &&
    darklessRefusal.includes('an "rgb2" timeline poses a slot\'s dark colour') &&
    darklessRefusal.includes('key "rgb" if only the light colour moves')
      ? []
      : [`the compile ${darklessRefusal === null ? 'went through' : `was refused with: ${darklessRefusal}`}`]),
    ...(orphanDetails.some((d) => d.includes('slot "marker" rgb2: slot "marker" declares no setup "dark"') && d.includes('or key "rgb"'))
      ? []
      : [`A43 did not name the forged pairing: [${orphanDetails.join('; ')}]`]),
    ...(orphanDetails.every((d) => !d.startsWith('threw:')) ? [] : ['A43 threw instead of reporting']),
  ];
  const orphanHeld = orphanProbes.length === 0;
  say(
    'S86_AN_RGB2_TRACK_ON_A_SLOT_WITH_NO_DARK_IS_REFUSED_AT_COMPILE_AND_NAMED_AT_THE_GATE',
    orphanHeld,
    probeDetail(
      orphanHeld,
      orphanProbes,
      `compile: ${darklessRefusal}\n          gate: ${orphanDetails.join('; ')}`,
      (count) => `${count} thing(s) the refusal did not do:`,
    ),
    'measured before the refusal was written, on a forged file: it loads, `setupPose.darkColor` is null, and ' +
      '`state.apply` throws `TypeError: null is not an object (evaluating \'dark.r = …\')` inside ' +
      '`RGB2Timeline.apply1` — the same crash in the consumer\'s process `rgba2` was refused for (#690), so the same ' +
      'refusal, with the light-only sibling named as the way out',
  );

  const overlapping = refusal(
    separableRig,
    separableMotion([{ slot: 'block', property: 'rgba', keys: [{ t: 0, v: [1, 1, 1, 1] }, { t: 1, v: [0.2, 0.4, 0.6, 1] }] }, alphaTrack]),
  );
  const darkTwice = refusal(separableRig, separableMotion([{ ...rgb2Track, property: 'rgba2', keys: rgb2Track.keys.map((k) => ({ ...k, v: [...k.v.slice(0, 3), 1, ...k.v.slice(3)] })) }, rgb2Track]));
  const overlapProbes = [
    ...(overlapping !== null && overlapping.includes('tracks "rgba" and "alpha" both key the slot\'s alpha')
      ? []
      : [`rgba beside alpha ${overlapping === null ? 'COMPILED' : `was refused with: ${overlapping}`}`]),
    ...(overlapping !== null && overlapping.includes('slot "block"') ? [] : ['the refusal does not name the slot']),
    ...(darkTwice !== null && darkTwice.includes('tracks "rgba2" and "rgb2" both key the slot\'s light rgb and dark colour')
      ? []
      : [`rgba2 beside rgb2 ${darkTwice === null ? 'COMPILED' : `was refused with: ${darkTwice}`}`]),
    ...(correct.failures.length === 0 ? [] : ['the pair that shares no channel — rgb beside alpha — is not green, so this refusal proves nothing']),
  ];
  const overlapHeld = overlapProbes.length === 0;
  say(
    'S87_TWO_TRACKS_OF_ONE_SLOT_THAT_POSE_A_SHARED_CHANNEL_ARE_REFUSED_WITH_BOTH_NAMED',
    overlapHeld,
    probeDetail(overlapHeld, overlapProbes, `${overlapping}\n          ${darkTwice}`, (count) => `${count} thing(s) the refusal did not do:`),
    'the pair the claim check cannot see — `rgba` and `alpha` are two properties — and the one the new tracks make ' +
      'reachable: each colour timeline poses its channels at every time, setup value included, so the later ' +
      'overwrites the earlier everywhere and one track\'s keys are read by nothing. `S82` is the other side: `rgb` ' +
      'beside `alpha` and `rgb2` beside nothing share no channel and are green',
  );

  // The converter defect the card names, forged into the emitted file: the
  // `rgb` timeline rewritten as `rgba` carrying the SETUP alpha — read off the
  // emitted slot, so the plant states no number of its own — once before the
  // `alpha` it kept and once after, because which of the two survives is the
  // file order and a rule that saw only one order would be half a rule.
  const setupAlphaHex = BLOCK_COLOR.slice(6, 8);
  // The eased key's twelve-number curve goes with it: a converter that widened
  // the colour would widen the curve too, and leaving a three-channel curve on
  // a four-channel key would put `A05` in this report for a reason that is not
  // the plant's.
  const asRgbaKey = (k: Record<string, unknown>): Record<string, unknown> => {
    const key: Record<string, unknown> = { ...k, color: `${String(k.color)}${setupAlphaHex}` };
    delete key.curve;
    return key;
  };
  const asRgba = (order: 'before' | 'after') =>
    gateProbeArtifacts(
      separableRig,
      allThree,
      (skeleton) => {
        const slots = (skeleton.animations as Record<string, { slots: Record<string, Record<string, unknown>> }>).split.slots;
        const rgb = (slots.block?.rgb ?? []) as Array<Record<string, unknown>>;
        const rgba = rgb.map((k) => asRgbaKey(k));
        slots.block = order === 'before' ? { rgba, alpha: slots.block.alpha } : { alpha: slots.block.alpha, rgba };
      },
      'spine',
      // The same rewrite in the document's timelines, in the same order (issue #1025).
      {
        forge: (doc) => {
          const timelines = docSlotTimelines(doc, 'split', 'block');
          const rgba = { name: 'rgba', keys: docKeys(timelines, 'rgb').map((k) => asRgbaKey(k)) };
          const alpha = { name: 'alpha', keys: docKeys(timelines, 'alpha') };
          timelines.splice(0, timelines.length, ...(order === 'before' ? [rgba, alpha] : [alpha, rgba]));
        },
      },
    );
  const before = detailsOf(asRgba('before'), SEPARABLE);
  const after = detailsOf(asRgba('after'), SEPARABLE);
  const lone = gateProbeArtifacts(separableRig, separableMotion([rgbTrack]), (skeleton) => {
    const slots = (skeleton.animations as Record<string, { slots: Record<string, Record<string, unknown>> }>).split.slots;
    const rgb = (slots.block?.rgb ?? []) as Array<Record<string, unknown>>;
    slots.block = { rgba: rgb.map((k) => asRgbaKey(k)) };
  });
  const loneSkip = lone.skipped.find((s) => s.assertion === SEPARABLE);
  const nanKey = gateProbeArtifacts(
    separableRig,
    allThree,
    (skeleton) => {
      const slots = (skeleton.animations as Record<string, { slots: Record<string, Record<string, Array<Record<string, unknown>>>> }>).split.slots;
      const key = slots.block?.rgb?.[1];
      if (key !== undefined) key.color = 'zz6699';
    },
    'spine',
    { forge: (doc) => void (docKeys(docSlotTimelines(doc, 'split', 'block'), 'rgb')[1].color = 'zz6699') },
  );
  const nanDetails = detailsOf(nanKey, SEPARABLE);
  const repeated = gateProbeArtifacts(
    separableRig,
    allThree,
    (skeleton) => {
      const slots = (skeleton.animations as Record<string, { slots: Record<string, Record<string, Array<Record<string, unknown>>>> }>).split.slots;
      const keys = slots.block?.alpha ?? [];
      if (keys.length > 0) keys.push({ ...keys[keys.length - 1], value: keys[0].value });
    },
    'spine',
    {
      forge: (doc) => {
        const keys = docKeys(docSlotTimelines(doc, 'split', 'block'), 'alpha');
        keys.push({ ...keys[keys.length - 1], value: keys[0].value });
      },
    },
  );
  const repeatedDetails = detailsOf(repeated, SEPARABLE);
  const mutantProbes = [
    ...(before.some((d) => d.includes('"rgba" and "alpha" both key the alpha') && d.includes('so "alpha", which the file states last, overwrites "rgba"'))
      ? []
      : [`rgba written before the alpha: [${before.join('; ') || 'A45 did not fail'}]`]),
    ...(after.some((d) => d.includes('"alpha" and "rgba" both key the alpha') && d.includes('so "rgba", which the file states last, overwrites "alpha"'))
      ? []
      : [`rgba written after the alpha: [${after.join('; ') || 'A45 did not fail'}]`]),
    ...(loneSkip !== undefined && loneSkip.reason === SKIP_NO_SEPARABLE_COLOR && lone.failures.length === 0
      ? []
      : [`the lone rgb written as rgba is ${loneSkip ? `skipped for "${loneSkip.reason}"` : 'not skipped'} with ${lone.failures.length} failure(s)`]),
    ...(nanDetails.some((d) => d.includes('slot "block" rgb (t=1)') && d.includes('"zz6699"') && d.includes('NaN'))
      ? []
      : [`a key colour the parser reads as NaN: [${nanDetails.join('; ') || 'A45 did not fail'}]`]),
    ...(repeatedDetails.some((d) => d.includes('slot "block" alpha (t=1.5)') && d.includes('alpha posed'))
      ? []
      : [`a key whose time the next key repeats: [${repeatedDetails.join('; ') || 'A45 did not fail'}]`]),
  ];
  const mutantHeld = mutantProbes.length === 0;
  say(
    'S88_AN_RGB_WRITTEN_AS_RGBA_BESIDE_THE_ALPHA_IT_KEPT_IS_RED_AT_THE_GATE_IN_EITHER_ORDER',
    mutantHeld,
    probeDetail(
      mutantHeld,
      mutantProbes,
      `${before[0]}\n          ${after[0]}\n          ${nanDetails[0]}\n          ${repeatedDetails[0]}\n          ` +
        `the lone rgb written as rgba: skipped — ${loneSkip?.reason}`,
      (count) => `${count} thing(s) A45 did not see:`,
    ),
    'the gate half of the card\'s mutant, and the SKIP is the half that says what it cannot be: an `rgb` alone ' +
      'rewritten as `rgba` with the setup alpha IS a correct `rgba`, which an author holding the alpha would also ' +
      'write, so nothing reading the file can call it wrong — the difference shows only under another track that ' +
      'moves the alpha, which is the consumer\'s composing. Beside the alpha it kept, it is a channel keyed twice, ' +
      'and that loads in silence in both orders. The last two plants are the pose clause: a colour that is not ' +
      'hex loads as NaN, and a key whose time another key repeats is read by nothing',
  );

  // The channel table the compiler and A45 share, held to the runtime that
  // is its only authority. `SLOT_COLOR_CHANNELS` is typed in `timelines.ts`
  // because the compiler links no runtime; the ids come from constructing
  // each class, which is the one reading that is not a restatement.
  const idNames: Record<string, string> = { [Property.rgb]: 'rgb', [Property.alpha]: 'alpha', [Property.rgb2]: 'dark' };
  const classes: Record<string, new (frames: number, bezier: number, slot: number) => { getPropertyIds(): string[] }> = {
    rgba: RGBATimeline,
    rgb: RGBTimeline,
    alpha: AlphaTimeline,
    rgba2: RGBA2Timeline,
    rgb2: RGB2Timeline,
  };
  const tableProbes = [
    ...Object.entries(classes).flatMap(([name, Timeline]) => {
      const runtime = new Timeline(1, 0, 0)
        .getPropertyIds()
        .map((id) => idNames[id.split('|')[0]] ?? `unknown id ${id}`)
        .sort()
        .join(', ');
      const table = [...(SLOT_COLOR_CHANNELS[name] ?? [])].sort().join(', ');
      return runtime === table ? [] : [`"${name}": the runtime poses [${runtime}] and the table says [${table}]`];
    }),
    ...Object.keys(SLOT_COLOR_CHANNELS)
      .filter((name) => !(name in classes))
      .map((name) => `the table names "${name}", which is no colour timeline this control constructs`),
    ...Object.keys(CHANNELS_BY_KIND.slot)
      .filter((name) => name !== 'attachment' && !(name in SLOT_COLOR_CHANNELS))
      .map((name) => `the format's slot timeline "${name}" is not in the table`),
  ];
  const tableHeld = tableProbes.length === 0;
  say(
    'S89_THE_CHANNEL_TABLE_THE_COMPILER_AND_A45_SHARE_IS_THE_RUNTIMES_OWN_PROPERTY_IDS',
    tableHeld,
    probeDetail(
      tableHeld,
      tableProbes,
      Object.entries(SLOT_COLOR_CHANNELS)
        .map(([name, channels]) => `${name} → ${channels.join('+')}`)
        .join(', '),
      (count) => `${count} row(s) the runtime contradicts:`,
    ),
    'one table decides two refusals — the compile error for two tracks sharing a channel and A45\'s clause for ' +
      'the same pair in a foreign file — so it has to be the runtime\'s fact and not a reading of it. The format ' +
      'side is checked too: a sixth colour timeline added to the catalogue and not to this table would be a pair ' +
      'neither refusal could see',
  );
}

export { runSeparableColourCases };
