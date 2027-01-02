/**
 * Shared builders, allocation measurement, track comparison, and `--alloc` child for `tools/runtime_poser_cases.ts`.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { readModel, underNoSkin } from '../../src/core/index.ts';
import { openTrack } from '../../src/core/track.ts';
import { MODEL_DOCUMENT_FILE } from '../../src/model.ts';
import {
  compileRuntime,
  DRAW_NONE,
  RuntimePose,
  RuntimeRefusal,
  WORLDS,
  type RuntimeFeature,
  type RuntimeModel,
  type RuntimePlant,
} from '../../src/runtime/index.ts';
import { runtimeOfTexts, type RuntimeRow } from '../core_gate.ts';
import { galleryRecipe, runRecipe } from '../emit_hashes.ts';
import { populationProbe, type RuntimeCasesInput } from './probes.ts';

/** A built gallery rig, named as the gate names it. */
export interface Built {
  name: string;
  out: string;
}

export function buildGallery(root: string, work: string): { built: Built[]; problems: string[] } {
  const galleryRoot = join(root, 'gallery');
  const names = existsSync(galleryRoot) ? readdirSync(galleryRoot).sort().filter((n) => existsSync(join(galleryRoot, n, 'rig.json'))) : [];
  const built: Built[] = [];
  const problems: string[] = [];
  names.forEach((name, i) => {
    const dir = join(work, `g${i}`);
    mkdirSync(dir, { recursive: true });
    const run = runRecipe(galleryRecipe(root, name).recipe, dir, root);
    const out = join(dir, 'out');
    if (run.exits.some((e) => e !== 0) || !existsSync(join(out, MODEL_DOCUMENT_FILE))) problems.push(`gallery/${name} built with exits ${JSON.stringify(run.exits)}`);
    else built.push({ name: `gallery/${name}`, out });
  });
  if (names.length === 0) problems.push(`no gallery rig under ${galleryRoot}`);
  return { built, problems };
}

/** The probes' numbers compared, over every one of a population. */
export function population(n: number, seed: number, input: RuntimeCasesInput, plant: RuntimePlant = {}): { rows: RuntimeRow[]; texts: string[] } {
  const rnd = input.random(seed);
  const texts: string[] = [];
  const rows: RuntimeRow[] = [];
  for (let i = 0; i < n; i++) {
    const text = populationProbe(rnd);
    texts.push(text);
    rows.push(runtimeOfTexts(`probe ${i}`, text, '', plant));
  }
  return { rows, texts };
}

/**
 * The last bone no constraint reads or writes: its own setup rotation reaches its world
 * matrix whatever its mode, where a constrained bone's can be overwritten by
 * the constraint (a one-bone ik at mix 1 turns it to the target again).
 */
export function freeBone(doc: ReturnType<typeof readModel>): string {
  const named = new Set<string>();
  for (const c of doc.constraints) {
    const r = c.record;
    if (r === undefined) continue;
    if (r.kind === 'physics') named.add(r.bone);
    else if (r.kind === 'slider') {
      if (r.bone !== null) named.add(r.bone);
      for (const target of r.timelines.bones) named.add(target.name);
    } else {
      for (const bone of r.bones) named.add(bone);
      if (r.kind === 'ik') named.add(r.target);
      if (r.kind === 'transform') named.add(r.source);
    }
  }
  const free = doc.bones.filter((b) => b.parent !== undefined && !named.has(b.name) && !b.skinRequired);
  if (free.length === 0) throw new Error('freeBone: no unconstrained non-root bone exists in model');
  return free[free.length - 1].name;
}

/** The control's figures off a set of rows. */
export const sum = (rows: readonly RuntimeRow[], f: 'poses' | 'values'): number => rows.reduce((n, r) => n + r[f], 0);

/** The bytes the collector-off heap grew by per frame, over a batch, in a child process — the allocation control's instrument. */
export function allocationPerFrame(root: string, model: string, animation: string, plant: 'none' | 'object'): { bytes: number | null; said: string } {
  const run = Bun.spawnSync(['bun', join(root, 'tools', 'runtime_poser_cases.ts'), '--alloc', model, animation, plant], { env: { ...process.env, BUN_JSC_useGC: '0' } });
  if (run.exitCode !== 0) {
    return { bytes: null, said: `the child exited ${run.exitCode}: ${run.stderr.toString().trim().slice(0, 300)}` };
  }
  const out = run.stdout.toString().trim().split('\n').pop() ?? '';
  try {
    const read = JSON.parse(out) as { bytesPerFrame: unknown; frames: unknown };
    if (typeof read.bytesPerFrame !== 'number' || !Number.isFinite(read.bytesPerFrame)) {
      return { bytes: null, said: `the child reported non-finite bytesPerFrame: ${JSON.stringify(read.bytesPerFrame)}` };
    }
    return { bytes: read.bytesPerFrame, said: `${read.bytesPerFrame} B/frame, the least of three batches of ${String(read.frames)} frames` };
  } catch {
    return { bytes: null, said: `the child exited ${run.exitCode}: ${run.stderr.toString().trim().slice(0, 300)}` };
  }
}

/** Every pose of a looping walk, the runtime's `step` against the core's live track (`openTrack`), every bone's world, every slot's colour and every drawn vertex by `Object.is`. */
export function stepAgainstTrack(text: string, animation: string, steps: readonly number[]): { first: string | null; poses: number; values: number } {
  const view = underNoSkin(readModel(text));
  const runtime = compileRuntime(view);
  const pose = new RuntimePose(runtime);
  pose.setAnimation(animation);
  pose.apply(0, 'reset', 0);
  const track = openTrack(view, animation, { loop: true, reset: 'animation' });
  let values = 0;
  let poses = 0;
  const same = (a: number, b: number): boolean => Object.is(a, b);
  const check = (raw: ReturnType<typeof track.step>, at: string): string | null => {
    poses++;
    if (!Object.is(raw.animationTime, pose.time)) return `${at}: the track's animation time ${raw.animationTime}, the runtime's ${pose.time}`;
    pose.computeVertices();
    for (let i = 0; i < raw.bones.length; i++) {
      const b = raw.bones[i];
      const o = i * WORLDS;
      const mine = [pose.world[o], pose.world[o + 1], pose.world[o + 2], pose.world[o + 3], pose.world[o + 4], pose.world[o + 5]];
      const theirs = [b.a, b.b, b.c, b.d, b.worldX, b.worldY];
      for (let k = 0; k < 6; k++) {
        values++;
        if (!same(mine[k], theirs[k])) return `${at}: bone "${b.name}" ${'abcdXY'[k]}: the track ${theirs[k]}, the runtime ${mine[k]}`;
      }
    }
    for (let s = 0; s < raw.slots.length; s++) {
      const row = raw.slots[s];
      const o = s * 4;
      for (let c = 0; c < 4; c++) {
        values++;
        const got = pose.light[o + c] === 0 ? 0 : pose.light[o + c];
        if (!same(got, row[2 + c] as number)) return `${at}: slot "${row[0]}" light[${c}]: the track ${row[2 + c]}, the runtime ${got}`;
      }
      const dark = row[6];
      if (dark !== null) {
        const d = s * 3;
        for (let c = 0; c < 3; c++) {
          values++;
          const got = pose.dark[d + c] === 0 ? 0 : pose.dark[d + c];
          if (!same(got, dark[c] as number)) return `${at}: slot "${row[0]}" dark[${c}]: the track ${dark[c]}, the runtime ${got}`;
        }
      }
    }
    for (let i = 0; i < raw.drawOrder.length; i++) {
      values++;
      const got = runtime.slots[pose.drawOrder[i]]?.name;
      if (got !== raw.drawOrder[i]) return `${at}: drawOrder[${i}]: the track "${raw.drawOrder[i]}", the runtime "${String(got)}"`;
    }
    const drawnOrder: number[] = [];
    for (let i = 0; i < pose.drawOrder.length; i++) {
      const s = pose.drawOrder[i];
      const shown = pose.shown[s];
      if (shown >= 0 && runtime.attachments[shown].draw !== DRAW_NONE) drawnOrder.push(s);
    }
    if (drawnOrder.length !== raw.drawn.length) return `${at}: drawn count ${raw.drawn.length} on the track, ${drawnOrder.length} in the runtime`;
    for (let i = 0; i < raw.drawn.length; i++) {
      const d = raw.drawn[i];
      const s = drawnOrder[i];
      if (runtime.slots[s].name !== d.slot) return `${at}: drawn[${i}] slot "${d.slot}" on the track, "${runtime.slots[s].name}" in the runtime`;
      const at2 = runtime.attachments[pose.shown[s]];
      if (at2 === undefined || at2.name !== d.attachment) return `${at}: slot "${d.slot}" draws "${d.attachment}" on the track and ${at2 === undefined ? 'nothing' : `"${at2.name}"`} in the runtime`;
      for (let k = 0; k < d.vertices.length; k++) {
        values++;
        if (!same(d.vertices[k], pose.vertices[at2.offset + k])) return `${at}: slot "${d.slot}" vertex ${k}: the track ${d.vertices[k]}, the runtime ${pose.vertices[at2.offset + k]}`;
      }
    }
    return null;
  };
  let first = check(track.first, 'pose 0');
  for (let i = 0; i < steps.length && first === null; i++) {
    const raw = track.step(steps[i]);
    pose.step(steps[i]);
    first = check(raw, `step ${i + 1} (dt ${steps[i]})`);
  }
  return { first, poses, values };
}

/** A model that compiles, or its refusal's features; an animation's refusal read through `animation(name)`. */
export function refusalOf(text: string, options: { ignore?: readonly 'events'[] } = {}): { model: RuntimeModel | null; features: RuntimeFeature[]; message: string } {
  try {
    return { model: compileRuntime(readModel(text), options), features: [], message: '' };
  } catch (err) {
    if (err instanceof RuntimeRefusal) return { model: null, features: err.missing.map((m) => m.feature), message: err.message };
    throw err;
  }
}

/** `--alloc <model> <animation> none|object`: the allocation control's child (`allocationPerFrame`). */
export function allocChild(argv: readonly string[]): number {
  const [model, animation, plant] = argv;
  if (plant !== 'none' && plant !== 'object') {
    console.error(`allocChild: expected plant "none" or "object", got ${JSON.stringify(plant)}`);
    return 2;
  }
  const view = underNoSkin(readModel(readFileSync(model, 'utf8'), model));
  const runtime = compileRuntime(view);
  const pose = new RuntimePose(runtime);
  pose.setAnimation(animation);
  pose.apply(0);
  let sink: unknown = null;
  const firstPhysics = runtime.constraints.find((c) => c.kind === 'physics');
  const scope = runtime.hasPath && firstPhysics !== undefined ? [firstPhysics.name] : undefined;
  const frame = (f: number): void => {
    if (scope !== undefined) {
      pose.physicsTranslate(0.01, -0.01, scope);
      pose.physicsRotate(0, 0, 0.05, scope);
    }
    pose.step(1 / 60);
    pose.computeVertices();
    if (plant === 'object') sink = { f, x: pose.world[0] };
  };
  for (let f = 0; f < 3000; f++) frame(f);
  // The least of three batches: a one-off growth of the heap's own (measured: 16 KiB once in a batch, on a loaded machine) lands in one batch, an allocation per frame in every one.
  const frames = 4000;
  let least = Infinity;
  for (let batch = 0; batch < 3; batch++) {
    const before = process.memoryUsage().heapUsed;
    for (let f = 0; f < frames; f++) frame(f);
    least = Math.min(least, (process.memoryUsage().heapUsed - before) / frames);
  }
  void sink;
  console.log(JSON.stringify({ bytesPerFrame: least, frames }));
  return 0;
}
