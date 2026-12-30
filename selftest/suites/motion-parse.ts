import { everySpec } from '../support/authoring-spec-scan.ts';
import { harnessTemp } from '../support/harness-temp.ts';
import { reportCase } from '../support/report.ts';
import { ROOT } from '../support/root.ts';
import { parseMotionSpec } from '../../src/motion.ts';
import { mkdtempSync, mkdirSync, writeFileSync, symlinkSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { motionProbes } from './motion-parse/probes.ts';
import { checkEnvelope } from './motion-parse/envelope.ts';
import { checkAnimationFields } from './motion-parse/animation.ts';
import { checkTimelineValues } from './motion-parse/values.ts';
import { checkTrackModes } from './motion-parse/tracks.ts';
import { checkPhysicsKeys } from './motion-parse/physics.ts';

/**
 * The motion half, which is what this walk was written for. The rig half
 * (`"rigc-rig/1"`) is the corpus control issue #545 added to `runRigSuite`, and
 * it reads the same walk rather than a second one — the two formats live in one
 * tree and "committed to this repository" means the same thing for both.
 */
function everyMotionSpec(dir: string, out: string[] = []): string[] {
  return everySpec(dir, '"rigc-motion/1"', out);
}

/**
 * Returns what the summary line quotes: the failure count, how many cases ran,
 * and how many motion specs the corpus control parsed — counted here rather than
 * written into the summary by hand, which is how the summary came to say 37 while
 * the walk found 38 (2026-09-04).
 */
function runMotionParseSuite(): { failures: number; cases: number; specs: number } {
  console.log('\n── the motion spec\'s own parse (issue #307) ──');
  let bad = 0;
  let cases = 0;
  let corpus = 0;
  const say = (name: string, ok: boolean, detail: string, why: string): void => {
    cases += 1;
    bad += reportCase(name, ok, detail, why);
  };

  const probes = motionProbes(say);
  checkEnvelope(probes);
  checkAnimationFields(probes);
  checkTimelineValues(probes);

  // --- the walk itself -------------------------------------------------------
  //
  // MP30 reads whatever is on disk under the repository root, so what the walk
  // skips is part of what MP30 measures — and a walk that throws takes every
  // later case down with it, which is the shape that hit on 2026-09-04.
  {
    const root = mkdtempSync(join(harnessTemp(), 'rigc-motion-walk-'));
    const spec = JSON.stringify({ format: 'rigc-motion/1' });
    mkdirSync(join(root, 'kept'));
    writeFileSync(join(root, 'kept', 'a.motion.json'), spec);
    mkdirSync(join(root, 'scratch'));
    writeFileSync(join(root, 'scratch', 'b.motion.json'), spec);
    mkdirSync(join(root, '.tooling'));
    writeFileSync(join(root, '.tooling', 'c.motion.json'), spec);
    symlinkSync(join(root, 'nowhere.json'), join(root, 'dangling.json'));
    let found: string[] | null = null;
    let threw = '';
    try {
      found = everyMotionSpec(root);
    } catch (err) {
      threw = (err as Error).message;
    }
    say(
      'MP31_THE_CORPUS_WALK_SKIPS_LOCAL_ONLY_TREES_AND_DANGLING_LINKS',
      found !== null && found.length === 1 && found[0] === join(root, 'kept', 'a.motion.json'),
      threw
        ? `the walk threw: ${threw}`
        : `found ${found?.length ?? 0} spec(s): ${(found ?? []).map((p) => relative(root, p)).join(', ') || 'none'}`,
      '`scratch/` is the gitignored preservation area and a dot-directory is somebody\'s tooling — neither is ' +
        '"committed to this repository", which is what MP30 claims to read. And a preserved tree can carry a ' +
        'symlink whose target did not travel with it: `statSync` threw ENOENT on exactly such a link under ' +
        'scratch/films-src, and the whole suite exited 1 on a file no assertion was reading (2026-09-04)',
    );
  }

  // --- positive controls ----------------------------------------------------
  //
  // A parse is only worth having if it costs the format nothing, so the last two
  // cases are the whole corpus and the docs' own examples.
  {
    const specs = everyMotionSpec(ROOT);
    corpus = specs.length;
    const failures: string[] = [];
    for (const path of specs) {
      try {
        parseMotionSpec(JSON.parse(readFileSync(path, 'utf8')), path);
      } catch (err) {
        failures.push(`${relative(ROOT, path)}: ${(err as Error).message}`);
      }
    }
    say(
      'MP30_EVERY_MOTION_SPEC_IN_THIS_REPOSITORY_PARSES_CLEAN',
      specs.length > 0 && failures.length === 0,
      specs.length === 0
        ? 'found no motion specs at all, which is not a pass'
        : `${specs.length} spec(s) parsed${failures.length ? `, ${failures.length} refused: ${failures[0]}` : ''}`,
      'a shape gate is only worth having if it costs the format nothing, and the gallery, the transcriptions ' +
        'and every benchmark run are the format as it is actually written. This case is what caught the `loop` ' +
        'mistake in MP21 — 20 of these files would have been refused by a parser that read the type literally',
    );
  }

  checkTrackModes(probes);
  checkPhysicsKeys(probes);
  return { failures: bad, cases, specs: corpus };
}

export { runMotionParseSuite };
