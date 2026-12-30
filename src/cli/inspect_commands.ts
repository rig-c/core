import { textureScaleReading, textureScaleLines, TEXTURE_SCALE_FPS } from '../texture_scale.ts';
import { type InspectCompare, type InspectFrame, InspectError, inspectCandidate, INSPECT_DEFAULT_FPS, legendText, readBonePatterns, readShow, readTimes, readZoom } from '../inspect.ts';
import { readViewportBox, ViewportError } from '../viewportpin.ts';
import { loadCandidate, refuseUnchosen, throughPoser } from '../render_shared.ts';
import { realDir } from './run_stamp.ts';
import { ATLAS_ABSENT, modelTextBeside, readAnimationFlag, readPoserFlag, readSkeletonText, resolveDrawable, UsageError, writeJson } from './shared.ts';
import { existsSync, mkdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { readSkinFlag, posersAsked, readPositiveNumber } from './render_options.ts';

/** Warning-only reading, independent of build and of raster output. */
export function cmdTextureScale(flags: Record<string, string>): void {
  if (flags.candidate === undefined) throw new UsageError('texture-scale needs --candidate <dir | skeleton.json>');
  const fps = readPositiveNumber(flags, 'fps', TEXTURE_SCALE_FPS, 1);
  const { skeletonPath, atlasPath, atlasText } = resolveDrawable(flags.candidate, flags.atlas);
  if (flags.json !== undefined) {
    const target = realDir(flags.json);
    const within = relative(realpathSync(dirname(skeletonPath)), target);
    if (within === '' || (within !== '..' && !within.startsWith(`..${sep}`) && !isAbsolute(within))) {
      throw new UsageError('--json must name a report outside the candidate directory; texture-scale never writes into a build');
    }
    if (existsSync(target)) {
      let isReport = false;
      if (statSync(target).isFile()) {
        try { isReport = (JSON.parse(readFileSync(target, 'utf8')) as { spec?: unknown }).spec === 'rigc-texture-scale/1'; } catch { /* An existing non-report is never replaced. */ }
      }
      if (!isReport) throw new UsageError('--json target exists and is not a rigc-texture-scale/1 report; name a new file outside the candidate directory');
    }
  }
  const skeletonText = readSkeletonText(skeletonPath);
  const candidate = loadCandidate({ skeletonText, atlasText, atlasDir: dirname(atlasPath), label: skeletonPath },
    { skeleton: skeletonPath, atlas: atlasPath }, posersAsked(flags));
  readPoserFlag(flags);
  const skin = readSkinFlag(flags, [...candidate.facts.skins]);
  refuseUnchosen(candidate.choice);
  const read = throughPoser(candidate.choice, poser => textureScaleReading(poser, candidate.pages, skeletonText, fps, skin));
  console.log(`poser: ${read.note}`);
  for (const line of textureScaleLines(read.value.report)) console.log(line);
  if (flags.json !== undefined) writeJson(flags.json, read.value.report);
}

/** Where `inspect` writes when `--out` is not given, and the name it takes inside a directory `--out` names. */
export const DEFAULT_INSPECT_OUT = 'inspect.png';

/**
 * inspect — one moment of a build drawn for an agent to read, and the legend
 * that turns its pixels back into world units (issue #1357). The view is
 * `src/inspect.ts`'s; this reads the flags, loads the candidate the way
 * `render` loads it and writes the two files.
 */
export function cmdInspect(flags: Record<string, string>): void {
  if (flags.candidate === undefined) {
    throw new UsageError('inspect needs --candidate <dir | skeleton.json> — the directory `build --out` wrote');
  }
  if (flags.zoom !== undefined && flags.viewport !== undefined) {
    throw new InspectError('--zoom and --viewport both choose the box the picture is of; give one of them');
  }
  const { show, weightsBone } = readShow(flags.show);
  const include = readBonePatterns('bone', flags.bone);
  const exclude = readBonePatterns('hide-bone', flags['hide-bone']);
  const boneFilter = include === undefined && exclude === undefined ? undefined : { ...(include === undefined ? {} : { include }), ...(exclude === undefined ? {} : { exclude }) };
  const slotInclude = readBonePatterns('overlay-slot', flags['overlay-slot'], 'neck,hair_*');
  const slotExclude = readBonePatterns('hide-overlay-slot', flags['hide-overlay-slot'], 'neck,hair_*');
  const slotFilter =
    slotInclude === undefined && slotExclude === undefined
      ? undefined
      : { ...(slotInclude === undefined ? {} : { include: slotInclude }), ...(slotExclude === undefined ? {} : { exclude: slotExclude }) };
  const times = readTimes(flags.at);
  const fps = readPositiveNumber(flags, 'fps', INSPECT_DEFAULT_FPS, 1);
  const maxSide = readPositiveNumber(flags, 'max', 256, 16);
  let frame: InspectFrame = { kind: 'shot' };
  if (flags.zoom !== undefined) frame = { kind: 'zoom', ...readZoom(flags.zoom) };
  if (flags.viewport !== undefined) {
    try {
      frame = { kind: 'viewport', ...readViewportBox(flags.viewport) };
    } catch (err) {
      if (err instanceof ViewportError) throw new UsageError(err.message);
      throw err;
    }
  }
  const target = resolve(flags.out ?? DEFAULT_INSPECT_OUT);
  const out = existsSync(target) && statSync(target).isDirectory() ? join(target, DEFAULT_INSPECT_OUT) : target;
  if (!out.endsWith('.png')) throw new InspectError(`--out ${flags.out}: the picture is a PNG, so --out names a .png file (its legend is written beside it as .json)`);
  const legendPath = `${out.slice(0, -'.png'.length)}.json`;

  const { skeletonPath, atlasPath, atlasText } = resolveDrawable(flags.candidate, flags.atlas);
  const skeletonText = readSkeletonText(skeletonPath);
  console.log('rigc inspect');
  console.log(`  ..    skeleton ${skeletonPath}`);
  console.log(`  ..    atlas    ${atlasPath}${atlasText === null ? ` — not there (${ATLAS_ABSENT})` : ''}`);
  // `render`'s loading, in `render`'s order (issue #1014): the poser is chosen before anything is read off the candidate.
  const candidate = loadCandidate(
    { skeletonText, atlasText, atlasDir: dirname(atlasPath), label: skeletonPath },
    { skeleton: skeletonPath, atlas: atlasPath },
    posersAsked(flags),
  );
  const animation = readAnimationFlag(flags, [...candidate.facts.animations]) ?? null;
  readPoserFlag(flags);
  refuseUnchosen(candidate.choice);
  // `--compare`: the second build, loaded the way the first was — its own poser chosen by what it carries, and said.
  let compare: InspectCompare | undefined;
  if (flags.compare !== undefined) {
    const other = resolveDrawable(flags.compare, undefined);
    const otherText = readSkeletonText(other.skeletonPath);
    console.log(`  ..    compare  ${other.skeletonPath}`);
    const otherCandidate = loadCandidate(
      { skeletonText: otherText, atlasText: other.atlasText, atlasDir: dirname(other.atlasPath), label: other.skeletonPath },
      { skeleton: other.skeletonPath, atlas: other.atlasPath },
      posersAsked(flags),
    );
    refuseUnchosen(otherCandidate.choice);
    compare = { candidate: otherCandidate, texts: { skeletonText: otherText, modelText: modelTextBeside(other.skeletonPath, otherText) } };
  }
  const result = inspectCandidate(
    candidate,
    { skeletonText, modelText: modelTextBeside(skeletonPath, skeletonText) },
    {
      show,
      ...(weightsBone === undefined ? {} : { weightsBone }),
      ...(boneFilter === undefined ? {} : { boneFilter }),
      ...(slotFilter === undefined ? {} : { slotFilter }),
      dim: flags.dim !== undefined,
      animation,
      times,
      fps,
      skin: flags.skin,
      frame,
      maxSide,
    },
    {},
    compare,
  );
  const { legend } = result;
  console.log(`  ..    poser    ${compare === undefined ? '' : 'A: '}${result.poserNote}`);
  if (result.comparePoserNote !== undefined) console.log(`  ..    poser    B: ${result.comparePoserNote}`);
  const when = animation === null ? 'the setup pose' : `${animation} at ${legend.tiles.filter((t) => t.build !== 'B').map((t) => `${t.time.toFixed(4)}s (frame ${t.frame})`).join(', ')}, ${fps} fps grid`;
  console.log(`  ..    view     ${legend.show.join(',')}${legend.dim ? ' over dimmed art' : ''} — ${when}`);
  const v = legend.viewport;
  // Four places for reading; the legend carries every number exactly.
  const f = (n: number): string => String(Number(n.toFixed(4)));
  console.log(`  ..    box      world x ${f(v.minX)}..${f(v.maxX)}, y ${f(v.minY)}..${f(v.maxY)} at ${f(v.scale)} px per unit — ${legend.tiles.length} tile(s) of ${v.width}x${v.height}px (exact in the legend)`);
  for (const note of result.notes) console.log(`  ..    ${note}`);
  mkdirSync(dirname(out), { recursive: true });
  result.plate.writePng(out);
  writeFileSync(legendPath, legendText(legend));
  console.log(`rigc: wrote ${out}`);
  console.log(`rigc: wrote ${legendPath}`);
}
