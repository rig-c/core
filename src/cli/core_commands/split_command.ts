import { relativeImagesPath } from '../../compile.ts';
import { splitMesh, SplitError, type SplitResult } from '../../meshsplit.ts';
import { parseMotionSpec } from '../../motion.ts';
import { parseRigSpec } from '../../rig.ts';
import { existsSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { spelledDir, spelledInput } from '../run_stamp.ts';
import { readJsonFile, UsageError, writeJson } from '../shared.ts';

export function prepareSplit(rigPath: string, motionPath: string, outDir: string) {
  for (const [flag, path] of [['rig', rigPath], ['motion', motionPath]] as const) {
    if (!existsSync(path) || !statSync(path).isFile()) throw new SplitError(`--${flag} ${path}: no file there`, 2);
  }
  if (existsSync(outDir) && (!statSync(outDir).isDirectory() || readdirSync(outDir).length > 0)) {
    throw new SplitError(
      `--out ${outDir} ${statSync(outDir).isDirectory() ? `holds ${readdirSync(outDir).length} entr${readdirSync(outDir).length === 1 ? 'y' : 'ies'}` : 'is a file'}; ` +
        'the proposal is written into an absent or empty directory only, so it never lands on top of a file — the specs it read included',
      2,
    );
  }
  const rig = parseRigSpec(readJsonFile(rigPath), rigPath);
  const motion = parseMotionSpec(readJsonFile(motionPath), motionPath);
  // The rig spec's `images` is relative to the rig file, and the proposal is written somewhere else: restate it from
  // there, so every `image` resolves to the file it resolved to before.
  const imagesDir = resolve(dirname(rigPath), rig.images ?? '.');
  const images = relativeImagesPath(outDir, imagesDir);
  console.log(`rigc split ${rigPath}`);
  console.log(`  ..    motion   ${motionPath}`);
  return { rig, motion, imagesDir, images };
}

export function writeSplitProposal(result: SplitResult, outDir: string, images: string, imagesDir: string): void {
  if (result.kind === 'whole') {
    console.log(`rigc split: ${result.line}`);
    return;
  }
  for (const line of result.lines) console.log(`  ..    ${line}`);
  console.log(`  ..    images   ${images}  (the rig spec's own, restated from ${outDir} — it resolves to ${imagesDir})`);
  mkdirSync(outDir, { recursive: true });
  writeJson(join(outDir, 'rig.json'), result.rig);
  writeJson(join(outDir, 'motion.json'), result.motion);
  writeJson(join(outDir, 'split.json'), result.record);
  console.log(`rigc: build it with  rigc build --rig ${join(outDir, 'rig.json')} --motion ${join(outDir, 'motion.json')} --out <dir>`);
}

/**
 * split — one authored mesh's pieces, proposed as one mesh each (issue #1414).
 *
 * Reads the two spec files and nothing else: a mesh of several pieces does not
 * compile, so there is no build to read. Writes the proposal — both specs and
 * `split.json` — into an `--out` that is absent or empty, which is the whole of
 * how it never overwrites anything: there is no in-place flag, because the
 * specs it read are the only statement of what the proposal must reproduce,
 * and a proposal nobody has built yet is not something to put over them.
 */
export function cmdSplit(flags: Record<string, string>): void {
  for (const flag of ['rig', 'motion', 'slot', 'out'] as const) {
    if (flags[flag] === undefined) throw new UsageError(`split needs --${flag}`);
  }
  // By the platform's link rule, as `build`'s are (issues #1773, #1775): `images` below is spelled from `outDir` to the rig file's
  // directory as a relative path.
  const rigPath = spelledInput(flags.rig, 'file');
  const motionPath = spelledInput(flags.motion, 'file');
  const outDir = spelledDir(flags.out);
  const { rig, motion, imagesDir, images } = prepareSplit(rigPath, motionPath, outDir);
  const result = splitMesh({ rig, motion, slot: flags.slot, ...(flags.attachment === undefined ? {} : { attachment: flags.attachment }), ...(flags.skin === undefined ? {} : { skin: flags.skin }), images });
  writeSplitProposal(result, outDir, images, imagesDir);
}
