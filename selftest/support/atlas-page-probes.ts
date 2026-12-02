import type { Options } from './legacy-fixtures.ts';
import type { ProbeDirs } from './probe-refusal.ts';
import { type ModelTwin, validate, threadedModel } from './supplier-journal.ts';
import { compile } from '../../src/compile.ts';
import type { ValidateProfile } from '../../src/validate.ts';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Compile the probe, then break the emitted ATLAS and gate that.
 *
 * The sibling of `gateProbeArtifacts`, which breaks the skeleton instead, and it
 * exists because only the atlas can reach one particular state: a skeleton that
 * is perfectly well-formed JSON beside an atlas the loader refuses, so that
 * `A00_ROUNDTRIP_PARSE` throws and every rule downstream of it is handed
 * nothing. That is the state issue #568 records, and it cannot be produced by
 * editing the skeleton — a skeleton broken enough to throw is also broken enough
 * for several other assertions to have a real opinion about.
 */
function gateProbeAtlas(
  dirs: ProbeDirs,
  motion: Record<string, unknown>,
  mutate: (atlasText: string) => string,
  profile: ValidateProfile = 'spine',
  twin?: ModelTwin,
): ReturnType<typeof validate> {
  const motionPath = join(dirs.dir, 'probe.motion.json');
  writeFileSync(motionPath, `${JSON.stringify(motion, null, 2)}\n`);
  const opts: Options = { rigPath: dirs.rigPath, motionPath, outDir: dirs.outDir, imagesDir: dirs.dir };
  const result = compile(opts);
  return validate({
    skeletonText: result.skeletonText,
    atlasText: mutate(result.atlasText),
    atlasDir: opts.outDir,
    declaredDurations: result.declaredDurations,
    modelText: threadedModel(result, result.atlasText),
    rig: result.rig,
    profile,
  }, twin);
}

/**
 * Double the first page's declared `size:`, reading both numbers off the line.
 *
 * The defect `A06_ATLAS_PAGE_SIZE_MATCHES_PNG` exists for, planted without a
 * literal: the page still names a real PNG, and what it claims about that PNG is
 * now false by a factor the line itself supplied.
 */
function doubleFirstAtlasPageSize(atlasText: string): string {
  const lines = atlasText.replace(/\n$/, '').split('\n');
  const at = lines.findIndex((line) => line.startsWith('size:'));
  const [width, height] = lines[at].slice('size:'.length).split(',').map((n) => Number(n.trim()));
  lines[at] = `size: ${width * 2}, ${height * 2}`;
  return `${lines.join('\n')}\n`;
}

/**
 * The same plant with the two axes stretched by DIFFERENT whole factors.
 *
 * Its sibling above is the case `A06_ATLAS_PAGE_SIZE_MATCHES_PNG` can offer a
 * repair for — one ratio is what a `scale:` line states — and this is the case it
 * cannot, because the header carries one number and this page needs two. Both
 * factors are applied to numbers the line itself supplied, so neither is a
 * measurement written down here.
 */
function stretchFirstAtlasPageSize(atlasText: string): string {
  const lines = atlasText.replace(/\n$/, '').split('\n');
  const at = lines.findIndex((line) => line.startsWith('size:'));
  const [width, height] = lines[at].slice('size:'.length).split(',').map((n) => Number(n.trim()));
  lines[at] = `size: ${width * 2}, ${height * 3}`;
  return `${lines.join('\n')}\n`;
}

export { doubleFirstAtlasPageSize, gateProbeAtlas, stretchFirstAtlasPageSize };
