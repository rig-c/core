import { differingJsonPaths } from '../../support/ingest-json.ts';
import { OVERLAY } from '../../support/legacy-fixtures.ts';
import { reportCase, probeDetail } from '../../support/report.ts';
import { compile, CompileError } from '../../../src/compile.ts';
import { writeFileSync, mkdirSync, copyFileSync } from 'node:fs';
import { join } from 'node:path';
import type { RigContext } from './context.ts';

export function checkTint(
  { dir }: RigContext,
): number {
  let bad = 0;
  // --- the two-colour tint, keyed over time (issue #690) ---------------------
  //
  // ⭐ **What was missing is exactly one timeline.** A slot's `dark` has been a
  // rig-spec field and an emitted slot key all along — the tolerance control
  // above adds one and requires it to reach the artifact — and the motion spec
  // had no way to move it. `SLOT_TRACKS` was `attachment` and `rgba`, so a track
  // spelled `rgba2` was refused with the sentence issue #650 built for a
  // misspelling, on a name that is a real slot timeline in the format.
  //
  // 🚨 **And the pair has a precondition the format does not state.** A
  // two-colour timeline poses `SlotPose.darkColor`, which `Slot`'s constructor
  // allocates only `if (data.setupPose.darkColor != null)`; `RGBA2Timeline`
  // writes into it unconditionally. So an `rgba2` timeline on a slot with no
  // `dark` is a file every parser loads and no runtime plays — measured here on
  // the emitted skeleton with the refusal removed: `TypeError: null is not an
  // object (evaluating 'dark.r = …')` on the first `state.apply`. That is the
  // silence this compiler converts into a name, and `RF60` is where it is seen
  // converted.
  {
    const tintDir = join(dir, 'twocolour');
    mkdirSync(join(tintDir, 'images'), { recursive: true });
    copyFileSync(join(OVERLAY.dir, 'parts', 'lens_l_shut.png'), join(tintDir, 'images', 'plain.png'));
    copyFileSync(join(OVERLAY.dir, 'parts', 'iris_open.png'), join(tintDir, 'images', 'trim.png'));
    const tintRigPath = join(tintDir, 'rig.json');
    // Three slots and three states of the precondition: two that declare a
    // `dark` — so a GROUP of them is a legal track — and one that does not. The
    // third is an empty slot, which costs no art and is the shape an author most
    // easily reaches by accident: a slot the rig declares and nothing fills.
    writeFileSync(
      tintRigPath,
      `${JSON.stringify(
        {
          spec: 'rigc-rig/1',
          name: 'twocolour',
          images: 'images',
          skeleton: { width: 256, height: 256 },
          bones: [{ name: 'root' }, { name: 'panel', parent: 'root', x: 0, y: 40 }],
          slots: [
            { name: 'panel', bone: 'panel', attachment: 'plain', dark: '204060' },
            { name: 'trim', bone: 'panel', attachment: 'trim', dark: '103020' },
            { name: 'bare', bone: 'panel', attachment: null },
          ],
          skins: { default: { panel: { plain: { image: 'plain.png' } }, trim: { trim: { image: 'trim.png' } } } },
        },
        null,
        2,
      )}\n`,
    );
    const tintMotionPath = join(tintDir, 'motion.json');
    const tintOpts = { rigPath: tintRigPath, motionPath: tintMotionPath, outDir: join(tintDir, 'build') };
    /** Compile the two-colour rig against a motion spec with the given tracks and groups. */
    const tintBuild = (
      tracks: Array<Record<string, unknown>>,
      groups?: Record<string, string[]>,
    ): { message: string | null; skeletonText: string | null } => {
      writeFileSync(
        tintMotionPath,
        `${JSON.stringify(
          {
            spec: 'rigc-motion/1',
            archetype: 'twocolour',
            cut: 'twocolour',
            easings: {},
            ...(groups === undefined ? {} : { groups }),
            animations:
              tracks.length === 0 ? {} : { flash: { duration: 0.5, loop: false, tracks } },
          },
          null,
          2,
        )}\n`,
      );
      try {
        return { message: null, skeletonText: compile(tintOpts).skeletonText };
      } catch (err) {
        return {
          message: err instanceof CompileError ? err.message : `NOT a CompileError: ${(err as Error).message}`,
          skeletonText: null,
        };
      }
    };
    /** One slot's emitted timelines in the probe animation. */
    const tintTimelines = (skeletonText: string | null, slot: string): Record<string, unknown[]> => {
      if (skeletonText === null) return {};
      const skeleton = JSON.parse(skeletonText) as {
        animations?: Record<string, { slots?: Record<string, Record<string, unknown[]>> }>;
      };
      return skeleton.animations?.flash?.slots?.[slot] ?? {};
    };
    // Channels chosen as exact fifths, so every one of them is a whole byte and
    // the expected hex below is the spec's own arithmetic rather than a rounding
    // this file would have to reproduce: 0.2 → 51 → `33`, 0.6 → 153 → `99`.
    const RGBA2_KEYS = [
      { t: 0, v: [1, 1, 1, 1, 0, 0, 0] },
      { t: 0.5, v: [1, 0.8, 0.6, 1, 1, 0.4, 0.2] },
    ];
    const RGBA2_EMITTED = [
      { time: 0, light: 'ffffffff', dark: '000000' },
      { time: 0.5, light: 'ffcc99ff', dark: 'ff6633' },
    ];
    const rgba2Track = (slot: string): Record<string, unknown> => ({ slot, property: 'rgba2', keys: RGBA2_KEYS });

    const quiet = tintBuild([]);
    const keyed = tintBuild([rgba2Track('panel')]);
    const movedPaths =
      quiet.skeletonText === null || keyed.skeletonText === null
        ? ['one of the two builds was refused, so there is nothing to compare']
        : differingJsonPaths(JSON.parse(quiet.skeletonText), JSON.parse(keyed.skeletonText));
    const strayPaths = movedPaths.filter((path) => !path.startsWith('animations'));
    bad += reportCase(
      'CONTROL_ADDING_AN_RGBA2_TRACK_MOVES_THE_ANIMATION_AND_NOTHING_ELSE',
      quiet.message === null && keyed.message === null && movedPaths.length > 0 && strayPaths.length === 0,
      quiet.message !== null || keyed.message !== null
        ? `the probe did not compile: ${quiet.message ?? keyed.message}`
        : `the same rig with and without the track differs at ${movedPaths.length} field path(s), all under ` +
          `\`animations\`: ${movedPaths.join('; ')}`,
      'the positive control, and it carries the claim the card puts on the whole landing: a rig that keys no ' +
        '`rgba2` emits what it always did. Here that is measured on ONE rig by adding the track and reading back ' +
        'what moved, which is the same question the gallery builds answer at the scale of a whole tree — and the ' +
        'cases below are worth nothing without it, because a probe that refused every spec it wrote would make ' +
        'every refusal pass',
    );

    const emitted = tintTimelines(keyed.skeletonText, 'panel').rgba2 ?? null;
    bad += reportCase(
      'RF57_an_rgba2_track_compiles_and_the_emitted_key_is_the_formats_light_and_dark_pair',
      keyed.message === null && JSON.stringify(emitted) === JSON.stringify(RGBA2_EMITTED),
      keyed.message === null
        ? `slots.panel.rgba2 = ${JSON.stringify(emitted)}`
        : `refused: ${keyed.message}`,
      'the shape is the whole of what an emitter can get wrong here and none of it throws: `SkeletonJson` reads ' +
        '`keyMap.light` and `keyMap.dark` by name, and a key spelled `color` — the neighbouring timeline\'s field ' +
        '— loads as `Color.fromString(undefined)`, which is four NaN channels and no error. Seven channels go in ' +
        'as two hex strings of four and three, because the format stores three dark channels and the fourth a ' +
        'shader reads there is the premultiply flag rather than a colour',
    );

    const sixChannels = tintBuild([{ slot: 'panel', property: 'rgba2', keys: [{ t: 0, v: [1, 1, 1, 1, 0, 0] }] }]);
    const shortRgbaHere = tintBuild([{ slot: 'panel', property: 'rgba', keys: [{ t: 0, v: [1, 1, 1] }] }]);
    bad += reportCase(
      'RF58_a_six_channel_rgba2_key_is_refused_by_its_own_arity_and_the_rgba_message_is_untouched',
      sixChannels.message !== null &&
        sixChannels.message.includes('rgba2 value needs 7 channels, got 6') &&
        !sixChannels.message.includes('rgba value needs 4 channels') &&
        shortRgbaHere.message !== null &&
        shortRgbaHere.message.includes('rgba value needs 4 channels, got 3'),
      `six channels: ${sixChannels.message ?? 'compiled'}\n          three on a real rgba: ${shortRgbaHere.message ?? 'compiled'}`,
      'six is the likeliest wrong answer, because the dark half looks like it should carry an alpha and the light ' +
        'half does. Both clauses are the case: a widening that reached the arity check by widening `rgbaHex` would ' +
        'have accepted seven AND told a three-channel `rgba` key it needed seven, and from the outside that reads ' +
        'as the same repair',
    );

    const unknownSlot = tintBuild([{ slot: 'panel', property: 'sequence', keys: [{ t: 0, v: [0, 0, 0, 0] }] }]);
    const unknownGroup = tintBuild([{ group: 'washes', property: 'tint', keys: [{ t: 0, v: [0, 0, 0, 0] }] }], {
      washes: ['panel', 'trim'],
    });
    const onABone = tintBuild([{ bone: 'panel', property: 'rgba2', keys: [{ t: 0, v: [1, 1, 1, 1, 0, 0, 0] }] }]);
    const widened = [
      { what: 'the slot refusal', message: unknownSlot.message, wants: '(it has: attachment, rgba, rgb, alpha, rgba2, rgb2)' },
      { what: 'the group refusal', message: unknownGroup.message, wants: 'a slot group has: attachment, rgba, rgb, alpha, rgba2, rgb2' },
      { what: 'the bone redirect', message: onABone.message, wants: '"rgba2" is a slot timeline — put the name in "slot"' },
    ];
    const notWidened = widened.filter(({ message, wants }) => message === null || !message.includes(wants));
    bad += reportCase(
      'RF59_every_refusal_that_prints_the_slot_list_prints_the_widened_one',
      notWidened.length === 0,
      probeDetail(
        notWidened.length === 0,
        notWidened.map(({ what, message, wants }) => `${what} does not say ${JSON.stringify(wants)}: ${message ?? 'it compiled'}`),
        widened.map(({ what, message }) => `${what}: ${message}`).join('\n          '),
        (count) => `${count} refusal(s) that did not move with the table:`,
      ),
      'three readings of one object. `SLOT_TRACKS` is printed by the slot refusal, by one third of the group ' +
        "refusal's three lists, and — as a membership test rather than a list — by the bone track's redirect, so a " +
        'widening that reached only the first would leave a group of slots and a misplaced bone track both told ' +
        'that `rgba2` is not a thing. The three lists in the group message are typed in `RF30`–`RF34`, which is ' +
        'what makes this case about the emitter rather than about itself',
    );

    const noDark = tintBuild([rgba2Track('bare')]);
    bad += reportCase(
      'RF60_an_rgba2_track_on_a_slot_with_no_setup_dark_is_refused_with_the_slot_named',
      noDark.message !== null &&
        noDark.message.includes('slot "bare" declares no setup "dark"') &&
        noDark.message.includes('applying this animation throws instead of tinting') &&
        !noDark.message.includes('has no timeline'),
      noDark.message ?? 'compiled — a timeline the runtime cannot pose went through',
      'the precondition the format does not state, and the reason it is a compile error rather than a gate ' +
        'clause: the file that results parses, and the fault is in the rig spec, which by gate time is gone. ' +
        'Measured with the refusal removed — the emitted skeleton loads, `SlotData.setupPose.darkColor` is null, ' +
        'and `state.apply` throws `TypeError: null is not an object` inside `RGBA2Timeline.apply1`. The negative ' +
        'clause keeps this from being answered with the property message, which would name a timeline the slot ' +
        'does have',
    );

    const grouped = tintBuild([{ group: 'washes', property: 'rgba2', keys: RGBA2_KEYS }], { washes: ['panel', 'trim'] });
    const groupedMembers = ['panel', 'trim'].map((slot) => ({
      slot,
      keys: tintTimelines(grouped.skeletonText, slot).rgba2 ?? null,
    }));
    bad += reportCase(
      'RF61_a_group_of_slots_keys_rgba2_and_every_member_gets_the_whole_timeline',
      grouped.message === null &&
        groupedMembers.every(({ keys }) => JSON.stringify(keys) === JSON.stringify(RGBA2_EMITTED)),
      grouped.message === null
        ? groupedMembers.map(({ slot, keys }) => `slots.${slot}.rgba2 = ${JSON.stringify(keys)}`).join('\n          ')
        : `refused: ${grouped.message}`,
      'a group is the form the card\'s own use has — a hit flash is keyed on every slot of a figure at once — and ' +
        'it is a different code path: `resolveMemberTrack` copies the keys per member and `compileTrack` is ' +
        'called once each, so a shape that worked on a lone slot could still write one member\'s keys to all of ' +
        'them. Both members are read, so passing on one of two is not a pass',
    );
  }

  return bad;
}
