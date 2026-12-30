import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { MODEL_DOCUMENT_FILE, modelDocument } from '../../src/model.ts';
import { compile } from '../../src/compile.ts';
import { ingest } from '../../src/ingest.ts';
import { encodePng } from '../plate.ts';
import { type WalkPlant } from '../../src/core/walk.ts';
import { type BuiltRow } from './recipes.ts';
import { type WalkRow, walkBuilt } from './walk.ts';

/** The no-skin probes' one atlas page: a 20-pixel region per name. */
export const NOSKIN_PROBE_ATLAS = ['noskin.png', 'size: 128, 32', 'filter: Linear, Linear', ...['ra', 'rb', 'rc', 'rd', 're'].flatMap((n, i) => [n, `bounds: ${20 * i}, 0, 20, 20`]), ''].join('\n');

/** The three hand-written skeletons the no-skin run and walk read beside the corpus (`noSkinProbeSkeleton`). */
export const NOSKIN_PROBE_VARIANTS = ['no default skin', 'a default skin naming skin-required members', 'a plain default skin'] as const;
export type NoSkinVariant = (typeof NOSKIN_PROBE_VARIANTS)[number];

/**
 * A Spine skeleton for the no-skin rule (issue #1051), in three variants
 * that share every bone, constraint, slot and animation and differ in their
 * skins: no `default` skin at all; a `default` skin naming two skin-required
 * bones and two skin-required constraints; a `default` skin naming none.
 * It separates every question the rule answers: a skin-required bone no
 * constraint writes (`sf`), one a constraint that is not skin-required writes
 * (`sw`, written by ik `ikw` — issue #979's class), a skin-required parent of
 * a bone that is not (`sp` over `ch`) with a slot on each, a skin-required
 * bone below that one (`sd`), a skin-required ik (`iks`) and transform
 * (`tcs`) over bones that are not, and a second skin naming a different
 * subset; slots the default skin fills, slots only a named skin fills, and
 * one two named skins fill differently; an animation keying the bones, two
 * slot colours, an attachment and the draw order. The compiler refuses a
 * placeholder the default skin and a named one both fill, so in the two
 * variants with a default skin the default fills what the variant without
 * one leaves to the named skins.
 */
export function noSkinProbeSkeleton(variant: NoSkinVariant): Record<string, unknown> {
  const region = (path: string): Record<string, unknown> => ({ path, width: 20, height: 20 });
  const noDefault = variant === 'no default skin';
  const s1 = { name: 's1', bones: ['sf', 'sp'], ik: ['iks'], attachments: { s_s1: { rb: region('rb') }, s_both: { x: region('rb') }, ...(noDefault ? { s_sp: { rc: region('rc') }, s_ch: { rd: region('rd') }, s_sf: { re: region('re') } } : {}) } };
  const s2 = { name: 's2', bones: ['sd', 'sw'], transform: ['tcs'], attachments: { s_both: { x: region('re') }, ...(noDefault ? { s_def: { ra: region('ra'), rb: region('rb') } } : {}) } };
  const fills = { s_def: { ra: region('ra'), rb: region('rb') }, s_sp: { rc: region('rc') }, s_ch: { rd: region('rd') }, s_sf: { re: region('re') } };
  const skins = noDefault
    ? [s1, s2]
    : variant === 'a default skin naming skin-required members'
      ? [{ name: 'default', bones: ['sf', 'sp'], ik: ['iks'], transform: ['tcs'], attachments: fills }, s1, s2]
      : [{ name: 'default', attachments: fills }, s1, s2];
  const keys = (a: number, b: number): Array<Record<string, number>> => [{ time: 0, value: a }, { time: 1, value: b }];
  return {
    skeleton: { spine: '4.3.13' },
    bones: [
      { name: 'root' },
      { name: 'p', parent: 'root', x: 5, rotation: 10, length: 20 },
      { name: 'sf', parent: 'root', x: 20, rotation: 30, length: 10, skin: true },
      { name: 'sw', parent: 'p', x: 8, rotation: -40, length: 12, skin: true },
      { name: 'sp', parent: 'root', x: -15, rotation: 45, length: 15, skin: true },
      { name: 'ch', parent: 'sp', x: 7, rotation: 20, length: 9 },
      { name: 'sd', parent: 'ch', x: 3, rotation: 5, length: 4, skin: true },
      { name: 't', parent: 'root', x: 40, y: -20 },
      { name: 'q', parent: 'root', x: 12, y: 9, rotation: 70, length: 10 },
      { name: 'r', parent: 'root', x: -12, y: 4, rotation: -30, length: 10 },
    ],
    slots: [
      { name: 's_def', bone: 'p', attachment: 'ra' },
      { name: 's_s1', bone: 'p', attachment: 'rb' },
      { name: 's_both', bone: 'p', attachment: 'x' },
      { name: 's_sp', bone: 'sp', attachment: 'rc' },
      { name: 's_ch', bone: 'ch', attachment: 'rd' },
      { name: 's_sf', bone: 'sf', attachment: 're' },
    ],
    skins,
    constraints: [
      { type: 'ik', name: 'ikw', target: 't', bones: ['sw'] },
      { type: 'ik', name: 'iks', target: 't', bones: ['q'], skin: true },
      { type: 'transform', name: 'tcs', source: 't', bones: ['r'], skin: true, properties: { rotate: { to: { rotate: {} } }, x: { to: { x: {} } } }, mixRotate: 1, mixX: 0.5 },
    ],
    animations: {
      a: {
        bones: { p: { rotate: keys(0, 40) }, sf: { rotate: keys(0, 30) }, ch: { rotate: keys(0, -50) }, sp: { rotate: keys(0, 25) }, t: { translate: [{ time: 0, x: 0, y: 0 }, { time: 1, x: 10, y: 15 }] } },
        slots: { s_sp: { rgba: [{ time: 0, color: 'ffffffff' }, { time: 1, color: '80402010' }] }, s_def: { attachment: [{ time: 0.5, name: 'rb' }] }, s_ch: { rgba: [{ time: 0, color: 'ffffffff' }, { time: 1, color: '20408060' }] } },
        drawOrder: [{ time: 0.5, offsets: [{ slot: 's_sp', offset: -3 }] }],
      },
    },
  };
}

/**
 * A hand-written Spine skeleton built the way a foreign file is — read by
 * `ingest`, rebuilt by `compile` against `atlas` (one page of mid-grey) — so
 * the Spine pair and the model document are one build's two outputs, written
 * into `<dir>/out` as `build` writes them. A refusal on the way is the row's
 * REFUSED, by name.
 */
export function buildSpineSkeleton(name: string, skeleton: unknown, atlas: string, dir: string): BuiltRow {
  const pack = join(dir, 'pack');
  const out = join(dir, 'out');
  mkdirSync(pack, { recursive: true });
  mkdirSync(out, { recursive: true });
  const page = atlas.split('\n')[0];
  const size = /^size: (\d+), (\d+)$/m.exec(atlas);
  const [w, h] = size === null ? [1, 1] : [Number(size[1]), Number(size[2])];
  const grey = encodePng(w, h, new Uint8Array(w * h * 4).fill(128));
  writeFileSync(join(pack, 'probe.atlas'), atlas);
  writeFileSync(join(pack, page), grey);
  try {
    const specs = ingest(skeleton, { name: 'noskin_probe', art: 'none', source: `${name}.json`, version: '0' });
    writeFileSync(join(dir, 'rig.json'), `${JSON.stringify(specs.rig, null, 2)}\n`);
    writeFileSync(join(dir, 'motion.json'), `${JSON.stringify(specs.motion, null, 2)}\n`);
    const built = compile({ rigPath: join(dir, 'rig.json'), motionPath: join(dir, 'motion.json'), outDir: out, atlasInPath: join(pack, 'probe.atlas') });
    writeFileSync(join(out, 'skeleton.json'), built.skeletonText);
    writeFileSync(join(out, 'skeleton.atlas'), built.atlasText);
    writeFileSync(join(out, MODEL_DOCUMENT_FILE), modelDocument(built.model, built.skeletonText, built.atlasText));
    for (const line of built.atlasText.split('\n')) if (line.endsWith('.png')) writeFileSync(join(out, line), grey);
    return { name, out, exits: [0] };
  } catch (err) {
    writeFileSync(join(dir, 'refused.txt'), `${(err as Error).message}\n`);
    return { name, out, exits: [1] };
  }
}

/** The three no-skin probes built under `dir`, each a row named `probe/no skin, …`. */
export function noSkinProbeBuilds(dir: string): BuiltRow[] {
  return NOSKIN_PROBE_VARIANTS.map((variant, i) => buildSpineSkeleton(`probe/no skin, ${variant}`, noSkinProbeSkeleton(variant), NOSKIN_PROBE_ATLAS, join(dir, `noskin-${i}`)));
}

/** The no-skin probes walked (`--walk`): A10's walk is posed with no skin set, so each probe is a row as it stands. */
export function noSkinWalkProbes(dir: string, walkPlant: WalkPlant = {}): WalkRow[] {
  return walkBuilt(noSkinProbeBuilds(dir), walkPlant);
}
