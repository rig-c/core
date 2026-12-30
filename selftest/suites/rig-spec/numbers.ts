import { writeJsonAsAuthored } from '../../support/authored-json.ts';
import { harnessTemp } from '../../support/harness-temp.ts';
import { ARTICULATED } from '../../support/legacy-fixtures.ts';
import { gateTextsOf } from '../../support/model-probes.ts';
import { reportCase } from '../../support/report.ts';
import { runCli } from '../../support/run-cli.ts';
import { validate } from '../../support/supplier-journal.ts';
import { compile, CompileError } from '../../../src/compile.ts';
import { FLOAT32_MAX } from '../../../src/keys.ts';
import { modelDocument } from '../../../src/model.ts';
import { parseRigSpec } from '../../../src/rig.ts';
import { readFileSync, mkdtempSync, existsSync, readdirSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import type { RigContext } from './context.ts';

export function checkNumbers(
  { sourceText, rigPath, opts }: RigContext,
): number {
  let bad = 0;
  // --- numbers the file cannot carry, off the rig spec's own route (issue #881)
  //
  // RF94–RF98 above are the refusal on each surface. These are what a row in
  // `RIG_MUTANTS` cannot say: the NaN only a library caller can hand in, the
  // legal edge that must still build (and build twice alike), the CLI writing
  // nothing, and the same walk over the two other files whose numbers reach
  // the skeleton. They are cases rather than rows because the manifest and
  // motion ones are not broken rig specs, and the summary counts rows as that.
  {
    const MARK = 'a number in this file is finite at float32 precision';
    const refusalOf = (fn: () => unknown): string => {
      try {
        fn();
        return '';
      } catch (err) {
        return err instanceof CompileError ? err.message : `NOT a CompileError: ${(err as Error).message}`;
      }
    };
    const edited = (edit: (rig: { bones: Array<Record<string, unknown>> } & Record<string, unknown>) => void) => {
      const rig = JSON.parse(sourceText) as { bones: Array<Record<string, unknown>> } & Record<string, unknown>;
      edit(rig);
      return rig;
    };
    const rootOf = (rig: { bones: Array<Record<string, unknown>> }): Record<string, unknown> => {
      const root = rig.bones.find((b) => b.name === 'root');
      if (root === undefined) throw new Error(`${ARTICULATED.rig} declares no bone "root"`);
      return root;
    };

    // (c) JSON cannot spell NaN, so a file cannot carry one — the library can.
    const nanSaid = refusalOf(() => parseRigSpec(edited((rig) => { rootOf(rig).x = Number.NaN; }), 'api-rig'));
    bad += reportCase(
      'RF99_A_NAN_HANDED_TO_THE_LIBRARY_IS_REFUSED_BY_THE_BONE_AND_THE_FIELD',
      nanSaid.startsWith(`api-rig: bone "root" x is NaN; ${MARK}`),
      nanSaid === '' ? 'parseRigSpec accepted a bone at x = NaN' : `refused with: ${nanSaid}`,
      'JSON has no NaN, so no rig spec FILE can state one; `parseRigSpec` is exported and takes an object, and an ' +
        'object can — so the walk is the parser\'s, not the file reader\'s',
    );

    // (d)+(e) the legal edge: the largest float32 and a negative zero build, pass the gate, and build alike twice.
    {
      const edge = edited((rig) => {
        rootOf(rig).x = FLOAT32_MAX;
        rootOf(rig).rotation = -0;
      });
      writeJsonAsAuthored(rigPath, edge);
      const spelled = readFileSync(rigPath, 'utf8');
      let message = '';
      let report: ReturnType<typeof validate> | null = null;
      let emitted: unknown;
      try {
        const first = compile({ ...opts, rigPath });
        const second = compile({ ...opts, rigPath });
        emitted = (JSON.parse(first.skeletonText) as { bones: Array<Record<string, unknown>> }).bones.find((b) => b.name === 'root')?.x;
        report = validate({
          skeletonText: first.skeletonText,
          atlasText: first.atlasText,
          atlasDir: opts.outDir,
          declaredDurations: first.declaredDurations,
          rig: first.rig,
          profile: 'rig-play',
          modelText: modelDocument(first.model, first.skeletonText, first.atlasText),
          reEmit: gateTextsOf(second),
        });
      } catch (err) {
        message = (err as Error).message;
      }
      const probes: string[] = [];
      if (!spelled.includes('"rotation": -0') || !spelled.includes(`"x": ${String(FLOAT32_MAX)}`)) {
        probes.push('the harness did not write -0 and the largest float32 as literals');
      }
      if (message !== '') probes.push(`the legal edge was refused: ${message}`);
      if (report !== null && report.failures.length > 0) {
        probes.push(`the gate failed it: ${[...new Set(report.failures.map((f) => f.assertion))].join(', ')}`);
      }
      if (report !== null && !report.passed.includes('A18_DETERMINISTIC_EMIT')) probes.push('A18 did not pass on two compiles of it');
      if (typeof emitted !== 'number' || Math.fround(emitted) !== FLOAT32_MAX) probes.push(`root x was emitted as ${JSON.stringify(emitted)}, which is not the largest float32`);
      bad += reportCase(
        'RF100_THE_LARGEST_FLOAT32_AND_A_NEGATIVE_ZERO_STILL_BUILD_GREEN_AND_BUILD_ALIKE_TWICE',
        probes.length === 0,
        probes.length === 0
          ? `root x ${String(FLOAT32_MAX)} and rotation -0: compiled, gate green, A18 passed, x emitted as ${JSON.stringify(emitted)}`
          : probes.join('; '),
        'the positive control for RF94–RF98: a rule that refused every large number would print the same sentences, ' +
          'and 3.4028234663852886e38 is the last double that is still a number once the file rounds it to a float32',
      );
    }

    // (3) nothing is written: the CLI's `build` refuses before it writes a file.
    {
      const work = mkdtempSync(join(harnessTemp(), 'rigc-finite-'));
      const planted = join(work, 'planted.rig.json');
      writeJsonAsAuthored(planted, edited((rig) => { rootOf(rig).x = Infinity; }));
      const out = join(work, 'out');
      const run = runCli(['build', '--rig', planted, '--motion', opts.motionPath, '--manifest', opts.manifestPath ?? '', '--out', out]);
      const written = existsSync(out) ? readdirSync(out) : [];
      const probes: string[] = [];
      if (run.status === 0) probes.push('build exited 0');
      if (!run.stderr.includes(`bone "root" x is Infinity; ${MARK}`)) probes.push(`build said ${JSON.stringify(run.stderr.trim().split('\n').slice(-2).join(' | '))}`);
      if (written.length > 0) probes.push(`build wrote ${written.length} file(s) into --out: ${written.slice(0, 3).join(', ')}`);
      bad += reportCase(
        'RF101_A_BUILD_REFUSED_FOR_A_NUMBER_THE_FILE_CANNOT_CARRY_WRITES_NOTHING',
        probes.length === 0,
        probes.length === 0 ? `exit ${String(run.status)}, the bone named on stderr, --out ${existsSync(out) ? 'empty' : 'never created'}` : probes.join('; '),
        'emit only after green: a skeleton with "x": null on disk outlives the console line that refused it',
      );
    }

    // The manifest and the motion spec: the same walk over the other two files whose numbers are emitted.
    {
      const manifestPath = opts.manifestPath;
      const work = mkdtempSync(join(harnessTemp(), 'rigc-finite-inputs-'));
      let manifestSaid = 'the fixture has no manifest';
      if (manifestPath !== undefined) {
        const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as { crop: Record<string, unknown> };
        manifest.crop.h = Infinity;
        // Beside the original, so every plate path in it still resolves.
        const planted = join(dirname(manifestPath), 'finite_probe.manifest.json');
        writeJsonAsAuthored(planted, manifest);
        manifestSaid = refusalOf(() => compile({ ...opts, manifestPath: planted }));
        rmSync(planted);
        bad += reportCase(
          'RF102_A_MANIFEST_NUMBER_THE_FILE_CANNOT_CARRY_IS_REFUSED_BY_ITS_PATH',
          manifestSaid.startsWith(`${planted}: crop.h is Infinity; ${MARK}`),
          manifestSaid === '' ? 'a manifest crop of height 1e309 compiled' : `refused with: ${manifestSaid}`,
          'issue #881, measured before the change: `crop.h: 1e309` built with `"height": null` in the skeleton header ' +
            'and was caught only through A20 on this probe\'s weighted meshes — a rig without them would have gone green',
        );
      }
      const motion = JSON.parse(readFileSync(opts.motionPath, 'utf8')) as {
        animations: Record<string, { tracks: Array<{ keys: Array<{ v?: unknown[] }> }> }>;
      };
      const [animation, anim] = Object.entries(motion.animations)[0] ?? [];
      const key = anim?.tracks[0]?.keys.findIndex((k) => Array.isArray(k.v) && typeof k.v[0] === 'number') ?? -1;
      const motionAt = (value: number): string => {
        const edit = JSON.parse(JSON.stringify(motion)) as typeof motion;
        const values = edit.animations[animation ?? '']?.tracks[0]?.keys[key]?.v;
        if (values === undefined) return 'the probe motion has no numeric key to plant';
        values[0] = value;
        const planted = join(work, 'planted.motion.json');
        writeJsonAsAuthored(planted, edit);
        return refusalOf(() => compile({ ...opts, motionPath: planted }));
      };
      const overflow = motionAt(1e308);
      const infinite = motionAt(Infinity);
      const at = `\`animations.${animation ?? ''}.tracks[0].keys[${key}].v[0]\``;
      // A field `parseMotionSpec` checks itself keeps that check's sentence: the walk runs after it.
      const physics = Object.entries((motion as { physics?: Record<string, Record<string, unknown>> }).physics ?? {})[0];
      let tuned = 'the probe motion has no physics entry to plant';
      if (physics !== undefined) {
        const edit = JSON.parse(JSON.stringify(motion)) as { physics: Record<string, Record<string, unknown>> };
        edit.physics[physics[0]].strength = Infinity;
        const planted = join(work, 'physics.motion.json');
        writeJsonAsAuthored(planted, edit);
        tuned = refusalOf(() => compile({ ...opts, motionPath: planted }));
      }
      bad += reportCase(
        'RF103_A_MOTION_NUMBER_THE_FILE_CANNOT_CARRY_IS_REFUSED_BY_ITS_PATH_AND_A_CHECKED_FIELD_KEEPS_ITS_SENTENCE',
        overflow.includes(`${at} is 1e+308; ${MARK}`) &&
          infinite.includes(`${at} is Infinity; ${MARK}`) &&
          tuned.includes('every tuning field of a physics constraint is a finite number') &&
          !tuned.includes(MARK),
        `key at 1e308: ${overflow === '' ? 'compiled' : overflow} | key at 1e309: ${infinite === '' ? 'compiled' : infinite} | ` +
          `physics strength at 1e309: ${tuned === '' ? 'compiled' : tuned}`,
        'issue #881, measured before the change: a motion key at 1e308 built green with a `null` in it, and one at ' +
          '1e309 was refused only later, by the timeline compiler — the walk runs after every field check ' +
          '`parseMotionSpec` makes, so a checked field such as a physics tuning number keeps its own sentence',
      );
    }
  }

  return bad;
}
