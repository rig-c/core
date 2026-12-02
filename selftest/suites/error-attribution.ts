import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { compile, CompileError } from '../../src/compile.ts';
import type { SpineSkeletonJson } from '../../src/types.ts';
import { writeProbeRig } from '../support/probe-rig.ts';
import { refusal } from '../support/probe-refusal.ts';
import { reportCase } from '../support/report.ts';

// ---------------------------------------------------------------------------
// error attribution — issue #219: which file, and where in it
// ---------------------------------------------------------------------------
//
// Two gaps, closed together because they share one shape: an error that names
// a file is more useful than one that does not, and with two input files (a
// rig spec and a motion spec) or one malformed one, "which" and "where" are
// exactly the information a reader is missing.

export function runErrorAttributionSuite(): number {
  console.log('\n── error attribution (issue #219) ──');
  let bad = 0;
  const say = (name: string, ok: boolean, detail: string, why: string): void => {
    bad += reportCase(name, ok, detail, why);
  };

  const dirs = writeProbeRig();
  const motionPath = join(dirs.dir, 'probe.motion.json');

  // E01: a fault in the motion spec's own content (an animation targeting a
  // bone the RIG does not declare) used to be reported with no path at all,
  // and the header above it named only the rig — the one file that is NOT at
  // fault here.
  {
    const message = refusal(dirs, {
      spec: 'rigc-motion/1',
      archetype: 'static_probe',
      cut: 'static_probe',
      easings: {},
      animations: {
        probe: {
          duration: 1,
          loop: false,
          tracks: [
            {
              bone: 'nonexistent_bone',
              property: 'translatey',
              keys: [
                { t: 0, v: 0 },
                { t: 1, v: 1 },
              ],
            },
          ],
        },
      },
    });
    say(
      'E01_A_MOTION_SPEC_FAULT_NAMES_THE_MOTION_FILE',
      message !== null && message.startsWith(motionPath) && message.includes('unknown bone "nonexistent_bone"'),
      message === null ? 'the compile went through — the broken track was accepted' : `refused with: ${message}`,
      'every "animation … bone … property" refusal named no file at all, and the one path the surrounding ' +
        'output DID print was the rig\'s — the wrong file whenever the fault is here',
    );
  }

  // E02: a motion file that fails to parse as JSON at all names the file (it
  // always did) but not where inside it the syntax broke.
  {
    const brokenPath = join(dirs.dir, 'probe.motion.broken.json');
    writeFileSync(brokenPath, '{\n  "spec": "rigc-motion/1",\n  archetype: "static_probe"\n}\n');
    let message: string | null = null;
    try {
      compile({ rigPath: dirs.rigPath, motionPath: brokenPath, outDir: dirs.outDir, imagesDir: dirs.dir });
    } catch (err) {
      message = err instanceof CompileError ? err.message : `NOT a CompileError: ${(err as Error).message}`;
    }
    say(
      'E02_A_JSON_PARSE_FAILURE_REPORTS_A_LINE_NUMBER',
      message !== null && message.includes(brokenPath) && /line 3, column \d+/.test(message),
      message === null ? 'the malformed JSON was somehow accepted' : `refused with: ${message}`,
      "the runtime's own JSON.parse names the fault (\"Property name must be a string literal\") and never a " +
        'position, so a reader knows which file broke and not where',
    );
  }

  // E03 / E04 / E05: a `setup` entry that is not an object (issue #293).
  //
  // ⭐ These slots declare no `attachment` in the RIG on purpose. That is the
  // only arrangement in which a `setup` entry is read at all: with an attachment
  // in both specs the "setup pose has one author" refusal fires first, and the
  // faulty entry is never reached. The issue was found the same way — by a probe
  // that needed to hide one slot at a time.
  {
    const setupDirs = writeProbeRig({
      slots: [
        { name: 'block', bone: 'block' },
        { name: 'marker', bone: 'block' },
      ],
    });
    const setupMotionPath = join(setupDirs.dir, 'probe.motion.json');
    const withBlockSetup = (entry: unknown): Record<string, unknown> => ({
      spec: 'rigc-motion/1',
      archetype: 'static_probe',
      cut: 'static_probe',
      easings: {},
      setup: { block: entry, marker: { attachment: 'marker' } },
      animations: {},
    });

    const nullEntry = refusal(setupDirs, withBlockSetup(null));
    say(
      'E03_A_NULL_SETUP_ENTRY_IS_REFUSED_BY_NAME',
      nullEntry !== null &&
        nullEntry.includes(setupMotionPath) &&
        nullEntry.includes('`setup."block"` is null') &&
        nullEntry.includes('{ "attachment": null }'),
      nullEntry === null ? 'the null entry compiled' : `refused with: ${nullEntry}`,
      '`{ "attachment": null }` is how AUTHORING §4.2 says to hide a slot, and `"slot": null` is the natural ' +
        'elision of a one-key object by a reader who has just read that `attachment` may be null. It used to ' +
        'reach `setup.attachment` and arrive as a raw TypeError with a stack trace (#293)',
    );

    const stringEntry = refusal(setupDirs, withBlockSetup('block'));
    say(
      'E04_A_SETUP_ENTRY_THAT_IS_AN_ATTACHMENT_NAME_IS_REFUSED_TOO',
      stringEntry !== null &&
        stringEntry.includes('`setup."block"` is the string "block"') &&
        stringEntry.includes('{ "attachment": "<name>" }'),
      stringEntry === null
        ? 'the bare attachment name compiled — and emitted a slot with no attachment at all'
        : `refused with: ${stringEntry}`,
      'the other way to elide the wrapper, and the reason the guard is "is an object" rather than "is not ' +
        'null": `.attachment` on a string is `undefined`, so this one compiled GREEN and silently HID the slot ' +
        '— the exact opposite of what was asked. A silent wrong is worse than a crash',
    );

    // Positive control. A guard on the entry's shape must not cost the shape the
    // documentation actually prescribes, and `attachment: null` has to keep
    // meaning "show nothing" rather than becoming an error by association.
    let hidden: string | null = null;
    let control: string | null = null;
    try {
      writeFileSync(setupMotionPath, `${JSON.stringify(withBlockSetup({ attachment: null }), null, 2)}\n`);
      const built = compile({
        rigPath: setupDirs.rigPath,
        motionPath: setupMotionPath,
        outDir: setupDirs.outDir,
        imagesDir: setupDirs.dir,
      });
      const slots = (JSON.parse(built.skeletonText) as SpineSkeletonJson).slots ?? [];
      const block = slots.find((s) => s.name === 'block');
      hidden = block === undefined ? 'no slot "block" was emitted' : JSON.stringify(block);
    } catch (err) {
      control = err instanceof CompileError ? err.message : `NOT a CompileError: ${(err as Error).message}`;
    }
    say(
      'E05_THE_DOCUMENTED_SPELLING_STILL_HIDES_THE_SLOT',
      control === null && hidden !== null && !hidden.includes('"attachment"'),
      control !== null ? `refused the documented spelling: ${control}` : `slot "block" emitted as ${hidden}`,
      'the two refusals above both point at `{ "attachment": null }`, so a run in which that had itself stopped ' +
        'working would be sending every reader somewhere no better than where they started',
    );
  }

  return bad;
}
