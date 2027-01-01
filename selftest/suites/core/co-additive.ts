import { threeTipsRig } from '../../support/rig-fixture-variants.ts';
import { floorProbes } from '../../support/floor-probes.ts';
import { probeDetail } from '../../support/report.ts';
import { writeProbeRig } from '../../support/probe-rig.ts';
import { compileProbe } from '../../support/mesh-probe.ts';
import { threadedModel } from '../../support/supplier-journal.ts';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { AtlasAttachmentLoader, Property, SkeletonJson, TextureAtlas } from '@esotericsoftware/spine-core';
import { compile } from '../../../src/compile.ts';
import { ingest } from '../../../src/ingest.ts';
import {
  timelineAddBehaviour,
  rawConstraintTargets,
  timelineAddCells,
  unnamedPhysicsReach,
  unnamedPhysicsTimeline,
} from '../../../src/validate.ts';
import { unnamedReach } from '../../../src/assertions/model/constraints.ts';
import { encodePng } from '../../../tools/plate.ts';
import { readModel, type CompiledDocument } from '../../../src/core/index.ts';
import { type CorePhysicsRecord, PHYSICS_PARAMETERS, PHYSICS_TIMELINE_KINDS } from '../../../src/core/constraints_physics.ts';
import {
  ADDITIVE_MODE,
  additiveBehaviour,
  additiveCells,
  additiveSpelling,
  type AdditiveCell,
  type AdditiveMode,
} from '../../../src/core/additive.ts';
import { RUNTIME_TIMELINE, type RuntimeTimelineRow } from '../../../src/assertions/model/runtime_timelines.ts';
import { additiveViews, modelAnimationTimelines } from '../../../src/assertions/model/slider_composition.ts';
import { modelConstraintTargets } from '../../../src/assertions/model/constraint_targets.ts';
import { type CoreContext, dependencies } from './context.ts';
import { additiveBoundaryProbes } from './co-additive/boundaries.ts';

/**
 * A Spine skeleton reaching every timeline spelling a document's animation
 * can hold (`ADDITIVE_MODE`, `src/core/additive.ts`), one animation per
 * timeline, in three value variants: `live` keys away from the setup, `setup`
 * keys stating the setup values, `zero` keys stating the identity (0, scale 1,
 * white, nothing shown, no draw-order move). What the class depends on beside
 * the kind is built in: a skin-required bone `c` and the constraints gated on
 * it (an ik onto it and one over it, a transform sourced by it, a path whose
 * slot it carries, a slider dialled by it, a physics constraint on it with
 * every `…Global` flag on), a skin `alt` that activates it and a constraint
 * listed by it alone, a mesh shown only under `alt`, a mesh no skin shows at
 * setup, a weighted mesh, two linked meshes of one source (one playing its
 * timelines), a series, a Bézier segment on an adding kind, and a bone whose
 * setup `x` absorbs a key of 1.
 */
function additiveSeedSkeleton(variant: 'live' | 'zero' | 'setup'): Record<string, unknown> {
  const region = { width: 20, height: 20 };
  const quad = { uvs: [0, 0, 1, 0, 1, 1, 0, 1], triangles: [0, 1, 2, 0, 2, 3], hull: 4, width: 20, height: 20 };
  const unit = [0, 0, 20, 0, 20, 20, 0, 20];
  const path = { type: 'path', lengths: [60, 100], vertexCount: 6, vertices: [0, 0, 10, 0, 40, 10, 60, 10, 90, 0, 100, 0] };
  const z = variant === 'zero';
  const s = variant === 'setup';
  const k = (x0: Record<string, unknown>, x1: Record<string, unknown>): Array<Record<string, unknown>> => [{ time: 0, ...x0 }, { time: 1, ...x1 }];
  const num = (live0: number, live1: number, setup: number, zero = 0): [number, number] => (z ? [zero, zero] : s ? [setup, setup] : [live0, live1]);
  const n1 = (live0: number, live1: number, setup: number, zero = 0): Array<Record<string, unknown>> => {
    const [a, b] = num(live0, live1, setup, zero);
    return k({ value: a }, { value: b });
  };
  const xy = (setupX: number, setupY: number, zero = 0): Array<Record<string, unknown>> => {
    const [x0, x1] = num(3, 7, setupX, zero);
    const [y0, y1] = num(-2, 5, setupY, zero);
    return k({ x: x0, y: y0 }, { x: x1, y: y1 });
  };
  const col = (live: string, setup: string, zero: string): string => (z ? zero : s ? setup : live);
  const animations: Record<string, Record<string, unknown>> = { nothing: {} };
  for (const bone of ['a', 'c']) {
    animations[`bone.rotate.${bone}`] = { bones: { [bone]: { rotate: n1(10, 30, 0) } } };
    animations[`bone.translate.${bone}`] = { bones: { [bone]: { translate: xy(0, 0) } } };
    animations[`bone.translatex.${bone}`] = { bones: { [bone]: { translatex: n1(4, 9, 0) } } };
    animations[`bone.translatey.${bone}`] = { bones: { [bone]: { translatey: n1(4, 9, 0) } } };
    animations[`bone.scale.${bone}`] = { bones: { [bone]: { scale: xy(1, 1, 1) } } };
    animations[`bone.scalex.${bone}`] = { bones: { [bone]: { scalex: n1(2, 3, 1, 1) } } };
    animations[`bone.scaley.${bone}`] = { bones: { [bone]: { scaley: n1(2, 3, 1, 1) } } };
    animations[`bone.shear.${bone}`] = { bones: { [bone]: { shear: xy(0, 0) } } };
    animations[`bone.shearx.${bone}`] = { bones: { [bone]: { shearx: n1(4, 9, 0) } } };
    animations[`bone.sheary.${bone}`] = { bones: { [bone]: { sheary: n1(4, 9, 0) } } };
    animations[`bone.inherit.${bone}`] = { bones: { [bone]: { inherit: [{ time: 0, inherit: s || z ? 'normal' : 'noScale' }, { time: 1, inherit: s || z ? 'normal' : 'onlyTranslation' }] } } };
  }
  const setupAttachment: Record<string, string> = { sa: 'ra', sd: 'rb', sc: 'rc' };
  for (const slot of ['sa', 'sd', 'sc']) {
    animations[`slot.attachment.${slot}`] = { slots: { [slot]: { attachment: [{ time: 0, name: z ? null : s ? setupAttachment[slot] : slot === 'sa' ? 'rb' : null }, { time: 1, name: z ? null : setupAttachment[slot] }] } } };
    animations[`slot.rgba.${slot}`] = { slots: { [slot]: { rgba: k({ color: col('20406080', 'ff8040c0', 'ffffffff') }, { color: col('a0b0c0d0', 'ff8040c0', 'ffffffff') }) } } };
    animations[`slot.rgb.${slot}`] = { slots: { [slot]: { rgb: k({ color: col('204060', 'ff8040', 'ffffff') }, { color: col('a0b0c0', 'ff8040', 'ffffff') }) } } };
    animations[`slot.alpha.${slot}`] = { slots: { [slot]: { alpha: n1(0.25, 0.5, 0.75, 1) } } };
  }
  animations['slot.attachment.sk'] = { slots: { sk: { attachment: [{ time: 0, name: z ? null : 'mk' }] } } };
  animations['slot.rgba2.sd'] = { slots: { sd: { rgba2: k({ light: col('20406080', 'ffffffff', 'ffffffff'), dark: col('405060', '102030', '000000') }, { light: col('a0b0c0d0', 'ffffffff', 'ffffffff'), dark: col('708090', '102030', '000000') }) } } };
  animations['slot.rgb2.sd'] = { slots: { sd: { rgb2: k({ light: col('204060', 'ffffff', 'ffffff'), dark: col('405060', '102030', '000000') }, { light: col('a0b0c0', 'ffffff', 'ffffff'), dark: col('708090', '102030', '000000') }) } } };
  const ikKey = (mix: number): Record<string, unknown> => ({ mix: z ? 0 : s ? 0.5 : mix, softness: z || s ? 0 : 3, bendPositive: z || s, compress: false, stretch: false });
  for (const ik of ['ik1', 'ikc', 'ikonc', 'iktoc']) animations[`ik.${ik}`] = { ik: { [ik]: k(ikKey(0.2), ikKey(0.9)) } };
  const tfKey = (m: number): Record<string, unknown> =>
    s ? { mixRotate: 0.5, mixX: 0.25, mixY: 0.75, mixScaleX: 0.5, mixScaleY: 0.5, mixShearY: 0.5 } : Object.fromEntries(['mixRotate', 'mixX', 'mixY', 'mixScaleX', 'mixScaleY', 'mixShearY'].map((f) => [f, z ? 0 : m]));
  for (const tf of ['tf', 'tfc']) animations[`transform.${tf}`] = { transform: { [tf]: k(tfKey(0.1), tfKey(0.6)) } };
  for (const pc of ['pc', 'pcc']) {
    animations[`path.position.${pc}`] = { path: { [pc]: { position: n1(0.1, 0.6, 0.25) } } };
    animations[`path.spacing.${pc}`] = { path: { [pc]: { spacing: n1(1, 5, 2) } } };
  }
  const pathMix = (m: number): Record<string, unknown> => (z ? { mixRotate: 0, mixX: 0, mixY: 0 } : s ? { mixRotate: 0.5, mixX: 0.5, mixY: 0.5 } : { mixRotate: m, mixX: m, mixY: m });
  animations['path.mix.pc'] = { path: { pc: { mix: k(pathMix(0.1), pathMix(0.9)) } } };
  const physicsSetup: Record<string, number> = { inertia: 0.5, strength: 50, damping: 0.5, mass: 2, wind: 3, gravity: 4, mix: 0.5 };
  for (const [property, a, b] of [['inertia', 0.1, 0.9], ['strength', 10, 90], ['damping', 0.1, 0.9], ['mass', 1, 5], ['wind', 1, 9], ['gravity', 1, 9], ['mix', 0.1, 0.9]] as Array<[string, number, number]>) {
    animations[`physics.${property}.phy`] = { physics: { phy: { [property]: n1(a, b, physicsSetup[property], property === 'mass' ? 1 : 0) } } };
    animations[`physics.${property}.*`] = { physics: { '': { [property]: n1(a, b, physicsSetup[property], property === 'mass' ? 1 : 0) } } };
  }
  animations['physics.reset.phy'] = { physics: { phy: { reset: [{ time: 0 }, { time: 0.5 }] } } };
  animations['physics.reset.*'] = { physics: { '': { reset: [{ time: 0 }, { time: 0.5 }] } } };
  animations['slider.time.sl'] = { slider: { sl: { time: n1(0.1, 0.9, 0) } } };
  animations['slider.mix.sl'] = { slider: { sl: { mix: n1(0.1, 0.9, 1) } } };
  animations['slider.time.slc'] = { slider: { slc: { time: n1(0.1, 0.9, 0.25) } } };
  animations['slider.mix.slb'] = { slider: { slb: { mix: n1(0.1, 0.9, 1) } } };
  const offsets = (n: number, a: number): number[] => Array.from({ length: n }, (_v, i) => (z ? 0 : (i + 1) * a));
  animations['attachment.deform.sm.mm'] = { attachments: { default: { sm: { mm: { deform: [{ time: 0, offset: 0, vertices: offsets(8, 1) }, { time: 1, offset: 2, vertices: offsets(4, 2) }] } } } } };
  animations['attachment.deform.sm.mm2'] = { attachments: { default: { sm: { mm2: { deform: [{ time: 0, offset: 0, vertices: offsets(8, 1) }, { time: 1 }] } } } } };
  animations['attachment.deform.sw.mw'] = { attachments: { default: { sw: { mw: { deform: [{ time: 0, offset: 0, vertices: offsets(10, 1) }, { time: 1, vertices: offsets(10, 2) }] } } } } };
  animations['attachment.deform.alt.sk.mk'] = { attachments: { alt: { sk: { mk: { deform: [{ time: 0, offset: 0, vertices: offsets(8, 1) }, { time: 1 }] } } } } };
  animations['attachment.sequence.sq'] = { attachments: { default: { sq: { sq_: { sequence: [{ time: 0, mode: z || s ? 'hold' : 'loop', index: z || s ? 0 : 1, delay: 0.1 }, { time: 1, mode: 'hold', index: z || s ? 0 : 2 }] } } } } };
  animations.drawOrder = { drawOrder: [{ time: 0, offsets: z || s ? [] : [{ slot: 'sa', offset: 2 }] }, { time: 1 }] };
  animations.events = { events: [{ time: 0, name: 'ev' }, { time: 0.5, name: 'ev', int: 3 }] };
  animations['bone.rotate.a.curve'] = { bones: { a: { rotate: [{ time: 0, value: z || s ? 0 : 10, curve: [0.25, z || s ? 0 : 40, 0.75, z || s ? 0 : -5] }, { time: 1, value: z || s ? 0 : 30 }] } } };
  animations['bone.translatex.huge'] = { bones: { huge: { translatex: n1(1, 2, 0) } } };
  animations['bone.rotate.huge'] = { bones: { huge: { rotate: n1(1e-15, 2e-15, 0) } } };
  const allGlobal = Object.fromEntries(PHYSICS_PARAMETERS.map((p) => [`${p}Global`, true]));
  return {
    skeleton: { spine: '4.3.75', width: 100, height: 100 },
    bones: [
      { name: 'root' },
      { name: 'a', parent: 'root', x: 10, y: 5, rotation: 15, scaleX: 1.5, scaleY: 0.5, shearX: 3, shearY: 4, length: 30 },
      { name: 'b', parent: 'a', x: 30, rotation: -20, length: 50 },
      { name: 'c', parent: 'root', x: -10, skin: true },
      { name: 't', parent: 'root', x: 60, y: 40 },
      { name: 'p', parent: 'root', x: 5 },
      { name: 'ph', parent: 'root', x: 20, y: 20 },
      { name: 'dial', parent: 'root' },
      { name: 'huge', parent: 'root', x: 1e17, rotation: 3 },
    ],
    slots: [
      { name: 'sa', bone: 'a', attachment: 'ra', color: 'ff8040c0' },
      { name: 'sm', bone: 'b', attachment: 'mm' },
      { name: 'sw', bone: 'b', attachment: 'mw' },
      { name: 'sd', bone: 'a', attachment: 'rb', dark: '102030' },
      { name: 'sc', bone: 'c', attachment: 'rc' },
      { name: 'sp', bone: 'root', attachment: 'pp' },
      { name: 'sq', bone: 'a', attachment: 'sq_' },
      { name: 'sn', bone: 'a' },
      { name: 'sk', bone: 'a', attachment: 'mk' },
      { name: 'sl2', bone: 'b', attachment: 'lk' },
      { name: 'sl3', bone: 'b', attachment: 'lf' },
      { name: 'spc', bone: 'c', attachment: 'ppc' },
    ],
    skins: [
      {
        name: 'default',
        attachments: {
          sa: { ra: region, rb: region },
          sm: { mm: { type: 'mesh', ...quad, vertices: unit }, mm2: { type: 'mesh', ...quad, vertices: unit } },
          sw: { mw: { type: 'mesh', ...quad, vertices: [1, 1, 0, 0, 1, 1, 1, 20, 0, 1, 2, 1, 20, 20, 0.5, 2, 20, 20, 0.5, 1, 2, 0, 20, 1] } },
          sd: { rb: region },
          sc: { rc: region },
          sp: { pp: path },
          sq: { sq_: { ...region, sequence: { count: 3, start: 0, digits: 1 } } },
          sn: { rn: region },
          sl2: { lk: { type: 'linkedmesh', path: 'mm', source: 'mm', skin: 'default', slot: 'sm', timelines: true, width: 20, height: 20 } },
          sl3: { lf: { type: 'linkedmesh', path: 'mm', source: 'mm', skin: 'default', slot: 'sm', timelines: false, width: 20, height: 20 } },
          spc: { ppc: path },
        },
      },
      { name: 'alt', bones: ['c'], ik: ['ikc'], slider: ['slc'], attachments: { sk: { mk: { type: 'mesh', ...quad, vertices: [1, 1, 21, 1, 21, 21, 1, 21] } } } },
    ],
    constraints: [
      { type: 'ik', name: 'ik1', target: 't', bones: ['a', 'b'], mix: 0.5 },
      { type: 'ik', name: 'ikc', target: 't', bones: ['c'], skin: true },
      { type: 'ik', name: 'ikonc', target: 't', bones: ['c'] },
      { type: 'ik', name: 'iktoc', target: 'c', bones: ['b'] },
      {
        type: 'transform',
        name: 'tf',
        source: 't',
        bones: ['b'],
        properties: { rotate: { to: { rotate: { max: 100 } } }, x: { to: { x: { max: 100 } } }, y: { to: { y: { max: 100 } } }, scaleX: { to: { scaleX: {} } }, scaleY: { to: { scaleY: {} } }, shearY: { to: { shearY: { max: 100 } } } },
        mixRotate: 0.5,
        mixX: 0.25,
        mixY: 0.75,
        mixScaleX: 0.5,
        mixScaleY: 0.5,
        mixShearY: 0.5,
      },
      { type: 'path', name: 'pc', bones: ['p'], slot: 'sp', position: 0.25, spacing: 2, mixRotate: 0.5, mixX: 0.5, mixY: 0.5 },
      { type: 'physics', name: 'phy', bone: 'ph', x: 1, y: 1, rotate: 1, inertia: 0.5, strength: 50, damping: 0.5, mass: 2, wind: 3, gravity: 4, mix: 0.5 },
      { type: 'physics', name: 'phy2', bone: 'b', rotate: 1, inertia: 0.25, strength: 40, damping: 0.25, mass: 4, wind: 1, gravity: 2, mix: 0.75 },
      { type: 'physics', name: 'phyc', bone: 'c', rotate: 1, inertia: 0.25, strength: 40, damping: 0.25, mass: 4, wind: 1, gravity: 2, mix: 0.75, ...allGlobal },
      { type: 'slider', name: 'sl', animation: 'nothing', bone: 'dial', property: 'rotate', from: 0, scale: 0.1, max: 10, local: true },
      { type: 'slider', name: 'slc', animation: 'nothing', skin: true, time: 0.25 },
      { type: 'slider', name: 'slb', animation: 'nothing', bone: 'c', property: 'rotate', from: 0, scale: 0.1, max: 10, local: true },
      { type: 'transform', name: 'tfc', source: 'c', bones: ['p'], properties: { rotate: { to: { rotate: { max: 100 } } } }, mixRotate: 0.5 },
      { type: 'path', name: 'pcc', bones: ['t'], slot: 'spc', position: 0.25, spacing: 2, mixRotate: 0.5, mixX: 0.5, mixY: 0.5 },
    ],
    events: { ev: {} },
    animations,
  };
}

/**
 * The seeded skeleton in each variant, built the way a foreign file is: read
 * by `ingest`, rebuilt by `compile` against the seed's own pack — so the
 * Spine pair and the model document are one build's two outputs. Each with the
 * pair loaded by spine-core and the document read.
 */
function additiveSeedBuilds(work: string): Array<{ variant: string; data: ReturnType<SkeletonJson['readSkeletonData']>; read: { doc: CompiledDocument; json: Record<string, unknown> } }> {
  const { ADDITIVE_SEED_ATLAS } = dependencies;
  const pack = join(work, 'pack');
  mkdirSync(pack, { recursive: true });
  writeFileSync(join(pack, 'seed.atlas'), ADDITIVE_SEED_ATLAS);
  writeFileSync(join(pack, 'seed.png'), encodePng(256, 256, new Uint8Array(256 * 256 * 4).fill(128)));
  return (['live', 'zero', 'setup'] as const).map((variant) => {
    const dir = join(work, variant);
    mkdirSync(dir, { recursive: true });
    try {
      const specs = ingest(additiveSeedSkeleton(variant), { name: 'additive_seed', art: 'none', source: 'seed.json', version: '0' });
      writeFileSync(join(dir, 'rig.json'), `${JSON.stringify(specs.rig, null, 2)}\n`);
      writeFileSync(join(dir, 'motion.json'), `${JSON.stringify(specs.motion, null, 2)}\n`);
      const built = compile({ rigPath: join(dir, 'rig.json'), motionPath: join(dir, 'motion.json'), outDir: join(dir, 'out'), atlasInPath: join(pack, 'seed.atlas') });
      const modelText = threadedModel(built, built.atlasText) ?? '';
      return {
        variant,
        data: new SkeletonJson(new AtlasAttachmentLoader(new TextureAtlas(built.atlasText))).readSkeletonData(JSON.parse(built.skeletonText)),
        read: { doc: readModel(modelText), json: JSON.parse(modelText) as Record<string, unknown> },
      };
    } catch (err) {
      throw new Error(`the seeded ${variant} skeleton did not rebuild: ${(err as Error).message}`);
    }
  });
}

/**
 * One seeded Spine skeleton for the no-skin rule (issue #1051, `CO29`): seven
 * bones in a random tree under `root`, each skin-required with probability
 * 0.45, and a target `t`; up to two one-bone iks and a transform onto random
 * bones from `t`, each skin-required at even odds; one to three named skins,
 * each naming a random half of the skin-required bones and listing some of the
 * skin-required constraints; under `mode` `none` no default skin, under
 * `plain` a default skin naming nothing, under `members` one naming some
 * skin-required bones and constraints. Six slots on random bones, each
 * placeholder (and a second one an attachment key switches to) filled by the
 * default skin or by one to three named skins with different regions — never
 * both, which the compiler refuses — and one animation keying two bones' and
 * the target's channels, a slot colour, an attachment and the draw order.
 */
export function noSkinSeedSkeleton(rnd: () => number, mode: 'none' | 'plain' | 'members'): Record<string, unknown> {
  type Obj = Record<string, unknown>;
  const R = (lo: number, hi: number): number => Math.round((lo + rnd() * (hi - lo)) * 100) / 100;
  const pick = <T,>(l: readonly T[]): T => l[Math.floor(rnd() * l.length)];
  const subset = <T,>(l: readonly T[], p: number): T[] => l.filter(() => rnd() < p);
  const listOf = (k: Obj, key: string): string[] => (k[key] ??= []) as string[];
  const bones: Obj[] = [{ name: 'root' }, { name: 't', parent: 'root', x: R(-50, 50), y: R(-50, 50) }];
  const names: string[] = [];
  for (let j = 1; j <= 7; j++) {
    const b: Obj = { name: `b${j}`, parent: pick(['root', ...names]), x: R(-30, 30), y: R(-30, 30), rotation: R(-180, 180), length: R(4, 30) };
    if (rnd() < 0.45) b.skin = true;
    bones.push(b);
    names.push(b.name as string);
  }
  if (!bones.some((b) => b.skin === true)) bones[2].skin = true;
  const required = bones.filter((b) => b.skin === true).map((b) => b.name as string);
  const constraints: Obj[] = [];
  for (let k = 0, n = Math.floor(rnd() * 3); k < n; k++) constraints.push({ type: 'ik', name: `ik${k}`, target: 't', bones: [pick(names)], mix: pick([1, R(0, 1)]), ...(rnd() < 0.5 ? { skin: true } : {}) });
  if (rnd() < 0.6) constraints.push({ type: 'transform', name: 'tc', source: 't', bones: [pick(names)], properties: { rotate: { to: { rotate: {} } }, x: { to: { x: {} } } }, mixRotate: R(0, 1), mixX: R(0, 1), ...(rnd() < 0.5 ? { skin: true } : {}) });
  const gated = constraints.filter((c) => c.skin === true);
  const named: Obj[] = Array.from({ length: 1 + Math.floor(rnd() * 3) }, (_v, i) => ({ name: `s${i + 1}`, bones: subset(required, 0.5), attachments: {} }));
  const fallback: Obj | null = mode === 'none' ? null : { name: 'default', attachments: {} };
  if (fallback !== null && mode === 'members') {
    fallback.bones = subset(required, 0.5);
    for (const c of gated) if (rnd() < 0.6) listOf(fallback, c.type as string).push(c.name as string);
    if ((fallback.bones as string[]).length === 0 && !gated.some((c) => listOf(fallback, c.type as string).includes(c.name as string))) (fallback.bones as string[]).push(required[0]);
  }
  for (const c of gated) if (rnd() < 0.7 || !named.some((k) => listOf(k, c.type as string).includes(c.name as string))) listOf(pick(named), c.type as string).push(c.name as string);
  // The compiler refuses a skin-required bone no skin names (it is never active), so each is named somewhere.
  for (const b of required) if (![...named, ...(fallback === null ? [] : [fallback])].some((k) => listOf(k, 'bones').includes(b))) listOf(pick(named), 'bones').push(b);
  const slots: Obj[] = [];
  let region = 0;
  const regionAttachment = (): Obj => ({ path: `r${region++ % 10}`, width: 20, height: 20 });
  for (let i = 0; i < 6; i++) {
    const slot: Obj = { name: `sl${i}`, bone: pick(['root', ...names]), attachment: `p${i}` };
    if (rnd() < 0.3) slot.color = pick(['ff8040c0', '80ff40ff']);
    slots.push(slot);
    const fillers = fallback !== null && rnd() < 0.5 ? [fallback] : subset(named, 0.6);
    if (fillers.length === 0) fillers.push(pick(named));
    for (const k of fillers) (k.attachments as Obj)[`sl${i}`] = { [`p${i}`]: regionAttachment(), [`q${i}`]: regionAttachment() };
  }
  const keyed = [{ time: 0, value: R(-60, 60) }, { time: R(0.3, 1.5), value: R(-60, 60) }];
  const animation: Obj = {
    bones: Object.fromEntries([...[...new Set([pick(names), pick(names)])].map((b): [string, Obj] => [b, { rotate: keyed }]), ['t', { translate: [{ time: 0, x: 0, y: 0 }, { time: 1, x: R(-20, 20), y: R(-20, 20) }] }]]),
    slots: Object.fromEntries([...new Set([pick(slots).name as string, pick(slots).name as string])].map((sl, i) => [sl, i === 0 ? { rgba: [{ time: 0, color: 'ffffffff' }, { time: 1, color: '40608090' }] } : { attachment: [{ time: 0.5, name: `q${sl.slice(2)}` }] }])),
    drawOrder: [{ time: 0.4, offsets: [{ slot: pick(slots.slice(3)).name, offset: -2 }] }],
  };
  return { skeleton: { spine: '4.3.13' }, bones, slots, skins: [...(fallback === null ? [] : [fallback]), ...named], constraints, animations: { a: animation } };
}

export function runCoAdditive(
  { unit, work, say, parent }: CoreContext,
): void {


  // --- CO27: the core's additive probe is the runtime's, cell by cell, on a seeded population --
  //
  // Issue #1025, cut 4c-5: A40 asks what a timeline does when applied twice with
  // `add`, and the runtime answers by posing (`timelineAddBehaviour`). The
  // class turned out to be a computation, not a table (`src/core/additive/probe.ts`): the kind decides what an application can do, and the target's
  // activity under each skin, whether a deform's record is shown and whether
  // the added value is 0 decide what it does. So the core poses the same probe
  // over the document, and this holds it to the runtime's: every timeline of a
  // seeded skeleton reaching every spelling, in three value variants, rebuilt
  // through `ingest` and `compile` so both sides read one build — every cell's
  // letter (each skin, each start state), every field an adding kind moved at
  // every time at tolerance 0, and the class, which is also held to
  // `timelineAddBehaviour`'s own early-exit answer. Plants: one row of the table
  // flipped per class, each turning red only timelines of that row.
  //
  // Issue #1054: the table split in two — the mode, the core's, keyed by the
  // document's words (`ADDITIVE_MODE`), and what the runtime calls each
  // spelling, the validator's (`RUNTIME_TIMELINE`). Both are held here, row by
  // row: the class and the registered properties of every seeded timeline
  // against the object spine-core loaded, the two tables' spellings against
  // each other, and a row of the runtime's table misspelled turns red only that
  // row's timelines.
  // A small fixture also holds exact attachment addresses, own mode rows and empty timelines.
  unit('CO27', () => {
    const probes = additiveBoundaryProbes();
    let builds: ReturnType<typeof additiveSeedBuilds> = [];
    try {
      builds = additiveSeedBuilds(join(work, 'co27'));
    } catch (err) {
      probes.push((err as Error).message);
    }
    type Timed = { label: string; spelling: string; runtime: string; cells: Map<string, string>; values: Set<string>; mine: (modes?: Readonly<Record<string, AdditiveMode>>) => AdditiveCell[]; words: (table: Readonly<Record<string, RuntimeTimelineRow>>) => string | null };
    const timed: Timed[] = [];
    const bySpelling = new Map<string, Map<string, number>>();
    let valuesCompared = 0;
    let views = 0;
    for (const b of builds) {
      const additive = additiveViews(b.read.doc);
      views = Math.max(views, additive.length);
      for (const anim of b.data.animations) {
        if (anim.name === 'nothing') continue;
        const model = modelAnimationTimelines(b.read, anim.name);
        if (model.length !== anim.timelines.length) {
          probes.push(`${b.variant} "${anim.name}": spine-core loads ${anim.timelines.length} timeline(s), the model side walks ${model.length}`);
          continue;
        }
        anim.timelines.forEach((timeline, i) => {
          const label = `${b.variant} "${anim.name}"[${i}] ${timeline.constructor.name}`;
          const core = model[i].core;
          const spelling = additiveSpelling(core);
          if (model[i].fact.runtimeClass !== timeline.constructor.name) probes.push(`${label}: the table calls "${spelling}" a ${model[i].fact.runtimeClass}`);
          // The runtime's words for the row, held against the loaded timeline: its class, and the property each id registers with the index it carries.
          const loadedIds = timeline.propertyIds.map((id) => {
            const [property, index] = id.split('|');
            return `${Property[Number(property)] ?? property}${index === undefined ? '' : `|${index}`}`;
          });
          const factIds = model[i].fact.properties.map((p) => p.id.split('|').slice(0, 2).join('|'));
          if (factIds.join(' ') !== loadedIds.join(' ')) probes.push(`${label}: spine-core registers [${loadedIds.join(' ')}], the model side's facts [${factIds.join(' ')}]`);
          const words = (table: Readonly<Record<string, RuntimeTimelineRow>>): string | null => {
            const row = table[spelling];
            if (row === undefined) return `the runtime's table has no row "${spelling}"`;
            if (row.runtimeClass !== timeline.constructor.name) return `the runtime's table calls "${spelling}" a ${row.runtimeClass}, spine-core loads a ${timeline.constructor.name}`;
            const named = loadedIds.map((id) => id.split('|')[0]);
            if (row.properties.join(' ') !== named.join(' ')) return `the runtime's table registers [${row.properties.join(' ')}] for "${spelling}", spine-core [${named.join(' ')}]`;
            if ((row.address === 'none') !== loadedIds.every((id) => !id.includes('|'))) return `the runtime's table addresses "${spelling}" by ${row.address}, spine-core's ids read [${loadedIds.join(' ')}]`;
            return null;
          };
          const wordsSaid = words(RUNTIME_TIMELINE);
          if (wordsSaid !== null) probes.push(`${label}: ${wordsSaid}`);
          const runtimeCells = timelineAddCells(b.data, timeline);
          const fromCells = runtimeCells.some((c) => c.letter === 'A') ? 'accumulates' : runtimeCells.some((c) => c.letter === 'W') ? 'overwrites' : 'inert';
          const official = timelineAddBehaviour(b.data, timeline);
          if (official !== fromCells) probes.push(`${label}: timelineAddBehaviour reads ${official} and its cells read ${fromCells}`);
          const mine = (modes?: Readonly<Record<string, AdditiveMode>>): AdditiveCell[] => additiveCells(additive, core, modes === undefined ? {} : { modes });
          const cells = mine();
          const runtimeLetters = new Map(runtimeCells.map((c) => [`${c.view}/${c.state}`, c.letter] as const));
          const coreLetters = new Map(cells.map((c) => [`${c.view}/${c.state}`, c.letter] as const));
          const spelled = (m: Map<string, string>): string => [...m].map(([cell, letter]) => `${cell}:${letter}`).sort().join(' ');
          if (spelled(runtimeLetters) !== spelled(coreLetters)) probes.push(`${label}: spine-core's cells [${spelled(runtimeLetters)}], the core's [${spelled(coreLetters)}]`);
          if (additiveBehaviour(cells) !== official) probes.push(`${label}: spine-core reads ${official}, the core ${additiveBehaviour(cells)}`);
          const runtimeValues = new Set<string>();
          if (ADDITIVE_MODE[spelling] === 'adds') {
            for (const c of runtimeCells) for (const x of c.changed) runtimeValues.add(`${c.view}/${c.state} ${x.field} t=${x.t}: ${x.before} > ${x.once} > ${x.twice}`);
            const coreValues = new Set(cells.flatMap((c) => c.values.filter((x) => x.before !== x.once || x.once !== x.twice).map((x) => `${c.view}/${c.state} ${x.field} t=${x.t}: ${x.before} > ${x.once} > ${x.twice}`)));
            valuesCompared += runtimeValues.size;
            const missing = [...runtimeValues].filter((x) => !coreValues.has(x));
            const extra = [...coreValues].filter((x) => !runtimeValues.has(x));
            if (missing.length > 0 || extra.length > 0) probes.push(`${label}: ${missing.length} value(s) spine-core moved the core did not (${missing.slice(0, 2).join('; ')}), ${extra.length} the core moved spine-core did not (${extra.slice(0, 2).join('; ')})`);
          }
          const seen = bySpelling.get(spelling) ?? new Map<string, number>();
          seen.set(official, (seen.get(official) ?? 0) + 1);
          bySpelling.set(spelling, seen);
          timed.push({ label, spelling, runtime: spelled(runtimeLetters), cells: runtimeLetters, values: runtimeValues, mine, words });
        });
      }
    }
    // The floors: every row reached, every class reached, every view, and a value compared.
    const unreached = Object.keys(ADDITIVE_MODE).filter((spelling) => !bySpelling.has(spelling));
    // The two halves of the table name one set of spellings, in one order.
    if (Object.keys(ADDITIVE_MODE).join(' / ') !== Object.keys(RUNTIME_TIMELINE).join(' / ')) probes.push(`the core's modes are keyed [${Object.keys(ADDITIVE_MODE).join(', ')}] and the runtime's words [${Object.keys(RUNTIME_TIMELINE).join(', ')}]`);
    if (unreached.length > 0) probes.push(`no seeded timeline is a "${unreached.join('", "')}" — the table's row(s) are held by nothing`);
    const classes = new Set([...bySpelling.values()].flatMap((m) => [...m.keys()]));
    for (const cls of ['accumulates', 'overwrites', 'inert']) if (!classes.has(cls)) probes.push(`no seeded timeline reads ${cls}`);
    probes.push(...floorProbes([[views, 3, `${views} view(s) posed`], [valuesCompared, 1, `${valuesCompared} value(s) compared`]], 'a population that posed less than it states measured less than it claims'));
    // The plants: one row per class read as another class, each turning red only timelines of that row.
    const flipped = (spelling: string, mode: AdditiveMode): Readonly<Record<string, AdditiveMode>> => ({ ...ADDITIVE_MODE, [spelling]: mode });
    const plants: Array<[string, string, AdditiveMode]> = [
      ['a rotate read as writing outright', 'bone rotate', 'writes'],
      ['an ik read as writing nothing', 'ik', 'writes nothing'],
      ['an event timeline read as writing outright', 'events', 'writes'],
    ];
    const planted: string[] = [];
    for (const [label, spelling, mode] of plants) {
      const red = timed.filter((t) => {
        const cells = t.mine(flipped(spelling, mode));
        return [...t.cells].some(([cell, letter]) => cells.find((c) => `${c.view}/${c.state}` === cell)?.letter !== letter);
      });
      const strays = red.filter((t) => t.spelling !== spelling);
      if (red.length === 0) probes.push(`${label}: no timeline turned red, so the comparison cannot see the row`);
      else if (strays.length > 0) probes.push(`${label}: ${strays.length} timeline(s) of other rows turned red too, the first ${strays[0].label}`);
      else planted.push(`${label} → ${red.length} "${spelling}" timeline(s)`);
    }
    // The runtime's table's plants: one row's class misspelled and one row's properties reversed, each red only on that row's timelines.
    const wordPlants: Array<[string, string, (r: RuntimeTimelineRow) => RuntimeTimelineRow]> = [
      ['a rotate called by another class', 'bone rotate', (r) => ({ ...r, runtimeClass: `${r.runtimeClass}Data` })],
      ['an rgba registering its properties in reverse', 'slot rgba', (r) => ({ ...r, properties: [...r.properties].reverse() })],
    ];
    for (const [label, spelling, edit] of wordPlants) {
      const table = { ...RUNTIME_TIMELINE, [spelling]: edit(RUNTIME_TIMELINE[spelling]) };
      const red = timed.filter((t) => t.words(table) !== null);
      const strays = red.filter((t) => t.spelling !== spelling);
      if (red.length === 0) probes.push(`${label}: no timeline turned red, so the comparison cannot see the runtime's row`);
      else if (strays.length > 0) probes.push(`${label}: ${strays.length} timeline(s) of other rows turned red too, the first ${strays[0].label}`);
      else planted.push(`${label} → ${red.length} "${spelling}" timeline(s)`);
    }
    const oneClass = [...bySpelling].filter(([, m]) => m.size === 1).length;
    const several = [...bySpelling].filter(([, m]) => m.size > 1).map(([spelling, m]) => `${spelling} (${[...m].map(([cls, n]) => `${cls} ${n}`).join(', ')})`);
    const ok = probes.length === 0;
    say(
      'CO27_THE_CORES_ADDITIVE_PROBE_READS_EVERY_CELL_AND_EVERY_ADDED_VALUE_AS_SPINE_CORE_DOES_ON_A_SEEDED_POPULATION',
      ok,
      probeDetail(
        ok,
        probes,
        `${timed.length} timeline(s) of ${builds.length} seeded build(s) (every one of the table's ${Object.keys(ADDITIVE_MODE).length} spellings, under ${views} view(s) × 2 start states): every cell's letter and class as spine-core's probe reads it, ${valuesCompared} added value(s) equal at tolerance 0, and each row's runtime class, registered properties and address (\`RUNTIME_TIMELINE\`, the validator's since issue #1054) as the loaded timeline states them; ` +
          `${oneClass} spelling(s) read one class on every timeline and ${several.length} more than one — ${several.join('; ')}; each plant turns red only its own row's timelines: ${planted.join('; ')}`,
      ),
      'issue #1025, cut 4c-5: A40 needs what each timeline does when applied additively, which only the runtime\'s probe answered; measured, it is not a function of the kind alone, so the core computes it from the document and is held cell by cell to the runtime it replaces',
    );
  });

  // --- CO28: whom a physics timeline naming no constraint reaches, the core's reading against the runtime's --
  //
  // Issue #1025, cut 4c-5: A34's physics branch asks it of the parser's own
  // timeline for the name (`unnamedPhysicsTimeline`, `unnamedPhysicsReach`);
  // the model side asks the core (`unnamedReach`, through `posedPhysics`).
  // #1036 measured the two alike on 3 of 3 timelines its population reached.
  // This asks every name the parser's physics branch reads — each of the seven
  // values `physicsRuleFor` judges and `reset` — and one it skips, over three
  // physics constraints flagged four ways: none global, every value global on
  // the first, the values spread across the three, and every value global on
  // every one. Plants: a value read off its neighbour's flag, and `reset`
  // reading a flag.
  if (parent) {
    const probes: string[] = [];
    const flagSets: Array<[string, Array<Record<string, boolean>>]> = [
      ['none global', [{}, {}, {}]],
      ['every value global on the first', [Object.fromEntries(PHYSICS_PARAMETERS.map((p) => [`${p}Global`, true])), {}, {}]],
      ['the values spread across the three', [0, 1, 2].map((i) => Object.fromEntries(PHYSICS_PARAMETERS.filter((_p, k) => k % 3 === i).map((p) => [`${p}Global`, true])))],
      ['every value global on every one', [0, 1, 2].map(() => Object.fromEntries(PHYSICS_PARAMETERS.map((p) => [`${p}Global`, true])))],
    ];
    const names = [...PHYSICS_TIMELINE_KINDS, 'velocity'];
    let asked = 0;
    let reachedSome = 0;
    let reachedNone = 0;
    const plantOff = { neighbour: 0, resetFlag: 0 };
    for (const [label, flags] of flagSets) {
      const rig = threeTipsRig([]);
      const dirs = writeProbeRig({ ...rig, constraints: (rig.constraints as Array<Record<string, unknown>>).map((c, i) => ({ ...c, ...flags[i] })) });
      let built: ReturnType<typeof compile>;
      try {
        built = compileProbe(dirs);
      } catch (err) {
        probes.push(`${label}: the rig did not compile — ${(err as Error).message}`);
        continue;
      }
      const raw = JSON.parse(built.skeletonText) as Record<string, unknown>;
      const rawPhysics = (raw.constraints as Array<Record<string, unknown>>).filter((c) => c.type === 'physics');
      const modelText = threadedModel(built, built.atlasText) ?? '';
      const read = { doc: readModel(modelText), json: JSON.parse(modelText) as Record<string, unknown> };
      const model = modelConstraintTargets(read);
      const runtimeFacts = rawConstraintTargets(raw);
      const records = read.doc.constraints.flatMap((c): CorePhysicsRecord[] => (c.record?.kind === 'physics' ? [c.record] : []));
      for (const name of names) {
        asked++;
        const timeline = unnamedPhysicsTimeline(name);
        const spine = timeline === null ? null : unnamedPhysicsReach(timeline, rawPhysics).map((c) => String(c.name));
        const core = model.reach(name);
        const viaFacts = runtimeFacts.reach(name);
        const spelled = (r: { reached: readonly string[] } | readonly string[] | null): string => (r === null ? 'no timeline' : JSON.stringify('reached' in r ? r.reached : r));
        if (spelled(spine) !== spelled(core)) probes.push(`${label}, "${name}": spine-core reaches ${spelled(spine)}, the core ${spelled(core)}`);
        if (spelled(viaFacts) !== spelled(spine)) probes.push(`${label}, "${name}": the runtime's facts answer ${spelled(viaFacts)}, its probe ${spelled(spine)}`);
        if (spine !== null && spine.length > 0) reachedSome++;
        if (spine !== null && spine.length === 0) reachedNone++;
        const kind = PHYSICS_TIMELINE_KINDS.find((k) => k === name);
        if (kind === undefined || spine === null) continue;
        // The plants: the flag of the next value along, and a reset reading the `mix` flag.
        const neighbour = kind === 'reset' ? kind : PHYSICS_PARAMETERS[(PHYSICS_PARAMETERS.indexOf(kind) + 1) % PHYSICS_PARAMETERS.length];
        const asNeighbour = records.filter((r) => unnamedReach(records, neighbour).has(r.name)).map((r) => r.name);
        if (kind !== 'reset' && JSON.stringify(asNeighbour) !== JSON.stringify(spine)) plantOff.neighbour++;
        const resetAsMix = records.filter((r) => unnamedReach(records, 'mix').has(r.name)).map((r) => r.name);
        if (kind === 'reset' && JSON.stringify(resetAsMix) !== JSON.stringify(spine)) plantOff.resetFlag++;
      }
    }
    if (plantOff.neighbour === 0) probes.push('a value read off its neighbour\'s flag reached what spine-core reaches on every row, so the comparison cannot see which flag is read');
    if (plantOff.resetFlag === 0) probes.push('a reset reading the mix flag reached what spine-core reaches on every row, so the comparison cannot see that a reset reads none');
    probes.push(...floorProbes([[asked, flagSets.length * names.length, `${asked} name(s) asked`], [reachedSome, 1, `${reachedSome} reaching some constraint`], [reachedNone, 1, `${reachedNone} reaching none`]], 'a population that asked fewer than it states measured less than it claims'));
    const ok = probes.length === 0;
    say(
      'CO28_A_PHYSICS_TIMELINE_NAMING_NO_CONSTRAINT_REACHES_IN_THE_CORE_WHAT_IT_REACHES_IN_SPINE_CORE_FOR_EVERY_NAME',
      ok,
      probeDetail(ok, probes, `${asked} question(s) — ${names.length} name(s) (the ${PHYSICS_TIMELINE_KINDS.length} the parser's physics branch reads and one it skips) × ${flagSets.length} flag set(s) over three constraints: the core's reach is spine-core's on every one, ${reachedSome} reaching some constraint and ${reachedNone} none, and the runtime's facts answer as its probe; a value read off its neighbour's flag read ${plantOff.neighbour} off, a reset reading the mix flag ${plantOff.resetFlag}`),
      'issue #1025, cut 4c-5: A34 moves whole once its physics branch has the core\'s answer, and #1036 had held that answer on the three timelines its population reached; every row of physicsRuleFor, both the reaching and the empty case, is asked here',
    );
  }
}
