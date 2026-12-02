import { withoutStated } from './emit-hash-helpers.ts';
import { harnessTemp } from './harness-temp.ts';
import { buildRootIn } from './omission-builds.ts';
import { writeProbeRig } from './probe-rig.ts';
import { ROOT } from './root.ts';
import { STATIC_MOTION } from './static-motion.ts';
import { PROBE_BLOCK_ONLY_SKIN } from './timeline-pose-probes.ts';
import { compile } from '../../src/compile.ts';
import { modelDocument } from '../../src/model.ts';
import type { CompileResult } from '../../src/types.ts';
import { existsSync, mkdtempSync, readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';

/**
 * The names issue #1034 measured: two that a JSON object lists first because
 * they are array indices (`5`, `10`) and three it does not (`-a`, `2b`, `01`),
 * in an order neither the editor's comparator nor an object returns.
 */
const INTEGER_LIKE_NAMES = ['5', '-a', '10', '2b', '01'] as const;

/**
 * The walk probe's event declarations as its rig spec's TEXT spells them
 * (issue #1039): in an order that is neither the comparator's nor an object's,
 * two with audio — so the spec's own reading, not the probe, is what puts
 * them in the file's order.
 */
const INTEGER_NAMED_EVENTS_TEXT = '{ "-a": { "audio": "a.wav" }, "2b": {}, "5": {}, "01": {}, "10": { "audio": "b.wav" } }';

/** One build of the integer-named probe (`integerNamedBuilds`): what it carries, how it was built, and its texts at `/3` and taken back to `/2`. */
interface IntegerNamedBuild {
  name: string;
  /** Which of the file's orders the build puts integer-like names into. */
  carries: string;
  outDir: string;
  /** The rig spec's text as the build wrote it — read, since issue #1039, for the order it spells the events in. */
  rigText: string;
  result: CompileResult;
  v3: string;
  v2: string;
}

/**
 * The probe of issue #1034: three builds whose names put the Spine file's
 * object-key order and the editor's comparator apart, so a reader that
 * restates an order rather than reading the file's reads another one.
 *
 * - **`gallery/nod` renamed**: the slots `ear_l`, `ear_r`, `head`, `eye_l`,
 *   `eye_r` as `INTEGER_LIKE_NAMES` — a skin's slot keys, and an animation's
 *   deform timelines filed under them — and its animations `idle`, `bow`,
 *   `idle`, `idle`, `idle` under the same five names.
 * - **`gallery/walk` renamed**: its walk under the five names, and its ik
 *   constraint `leg_b_ik` as `5`, so each animation's `ik` group keys a name
 *   the file lists first; since issue #1039 also five of its bones
 *   (`foot_f`, `foot_b`, `hip`, `chest`, `tail` as `-a`, `5`, `2b`, `10`,
 *   `01`), so an animation's `bones` group keys them out of the document's
 *   order, and five events declared in the rig spec's text as
 *   `INTEGER_NAMED_EVENTS_TEXT` spells them and fired by every animation.
 * - **a static probe whose skins are `default` and the five names**, each
 *   filling the marker with one of two sizes of art in turn: the skins, an
 *   array, whose order the measurement says is the comparator's.
 *
 * Built from the gallery's specs, renamed in memory and written to a temp
 * directory; `null` when `gallery/` is absent, which the callers name as a
 * HOLE. A build that throws is returned as its refusal, for the caller to name;
 * `dirs` are the caller's to remove once it is done reading the builds.
 */
function integerNamedBuilds(): { builds: IntegerNamedBuild[]; refused: string[]; dirs: string[] } | null {
  const galleryRoot = resolve(ROOT, 'gallery');
  if (!['nod', 'walk'].every((name) => existsSync(join(galleryRoot, name, 'rig.json')))) return null;
  const dir = mkdtempSync(join(harnessTemp(), 'rigc-integer-named-'));
  const builds: IntegerNamedBuild[] = [];
  const refused: string[] = [];
  type Spec = Record<string, unknown>;
  const read = (name: string, file: string): Spec => JSON.parse(readFileSync(join(galleryRoot, name, file), 'utf8')) as Spec;
  const build = (name: string, carries: string, rig: Spec, motion: Spec, imagesDir?: string, rigText: (text: string) => string = (text) => text, base = dir): void => {
    const at = join(base, name.replace(/\W+/g, '_'));
    mkdirSync(at, { recursive: true });
    const specText = rigText(`${JSON.stringify(rig, null, 2)}\n`);
    writeFileSync(join(at, 'rig.json'), specText);
    writeFileSync(join(at, 'motion.json'), `${JSON.stringify(motion, null, 2)}\n`);
    const outDir = join(at, 'out');
    try {
      const result = compile({ rigPath: join(at, 'rig.json'), motionPath: join(at, 'motion.json'), outDir, ...(imagesDir === undefined ? {} : { imagesDir }) });
      const v3 = modelDocument(result.model, result.skeletonText, result.atlasText);
      const v2 = withoutStated(v3);
      if (v2 === null) refused.push(`${name}: its document could not be taken back to rigc-compiled/2`);
      else builds.push({ name, carries, outDir, rigText: specText, result, v3, v2 });
    } catch (err) {
      refused.push(`${name}: ${(err as Error).message.slice(0, 200)}`);
    }
  };
  const [n5, nA, n10, n2b, n01] = INTEGER_LIKE_NAMES;
  // gallery/nod: five slots and the animations renamed.
  {
    const rename: Record<string, string> = { ear_l: n5, ear_r: nA, head: n10, eye_l: n2b, eye_r: n01 };
    const rig = read('nod', 'rig.json');
    const motion = read('nod', 'motion.json');
    rig.images = join(galleryRoot, 'nod', String(rig.images));
    for (const slot of rig.slots as Array<{ name: string }>) slot.name = rename[slot.name] ?? slot.name;
    const skins = rig.skins as Record<string, Spec>;
    skins.default = Object.fromEntries(Object.entries(skins.default).map(([slot, table]) => [rename[slot] ?? slot, table]));
    const visit = (v: unknown): void => {
      if (Array.isArray(v)) v.forEach(visit);
      else if (typeof v === 'object' && v !== null) {
        const o = v as Spec;
        if (typeof o.slot === 'string') o.slot = rename[o.slot] ?? o.slot;
        Object.values(o).forEach(visit);
      }
    };
    const animations = motion.animations as Spec;
    visit(animations);
    motion.animations = { [n5]: animations.idle, [nA]: animations.bow, [n10]: animations.idle, [n2b]: animations.idle, [n01]: animations.idle };
    build('gallery/nod renamed', "a skin's slot keys, an animation's deform timelines, the animations", rig, motion);
  }
  // gallery/walk: the animations, one ik constraint, five bones and five events renamed (the bones and events: issue #1039).
  {
    // Five bones the walk keys, renamed wherever the specs name them: its tracks key them `-a, 5, 2b, 10, …, 01`, an order a
    // JSON object does not keep. Each old name is a bone's alone in these specs (no slot, attachment or image is called so).
    const bones: Record<string, string> = { foot_f: nA, foot_b: n5, hip: n2b, chest: n10, tail: n01 };
    const renamed = (v: unknown): unknown => {
      if (typeof v === 'string') return bones[v] ?? v;
      if (Array.isArray(v)) return v.map(renamed);
      if (typeof v === 'object' && v !== null) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === 'note' ? x : renamed(x)]));
      return v;
    };
    const rig = renamed(read('walk', 'rig.json')) as Spec;
    const motion = renamed(read('walk', 'motion.json')) as Spec;
    rig.images = join(galleryRoot, 'walk', String(rig.images));
    for (const c of rig.constraints as Array<{ name: string }>) if (c.name === 'leg_b_ik') c.name = n5;
    const walk = (motion.animations as Spec).walk as { ik?: Array<{ constraint: string }>; events?: unknown[] };
    for (const track of walk.ik ?? []) if (track.constraint === 'leg_b_ik') track.constraint = n5;
    // The events fired out of every order the probe tells apart, two of them carrying audio, so each key's audio is looked up by name.
    walk.events = [{ t: 0, name: n2b }, { t: 0.1, name: nA, volume: 0.5 }, { t: 0.2, name: n10, balance: 0.25 }, { t: 0.3, name: n5 }, { t: 0.4, name: n01 }];
    motion.animations = Object.fromEntries(INTEGER_LIKE_NAMES.map((n) => [n, walk]));
    build('gallery/walk renamed', 'the animations, an animation\'s ik group, its bone timelines, the events', rig, motion, undefined, (text) => text.replace(/\n}\n$/, `,\n  "events": ${INTEGER_NAMED_EVENTS_TEXT}\n}\n`));
  }
  // A static probe whose skins carry the five names.
  {
    // Two sizes of art, alternating over the names, so a walk in another skin order spells other sizes (VF05's probe does the same).
    const art = (i: number): string => (i % 2 === 0 ? 'block.png' : 'marker.png');
    const probe = writeProbeRig({ skins: { default: { ...PROBE_BLOCK_ONLY_SKIN }, ...Object.fromEntries(INTEGER_LIKE_NAMES.map((n, i) => [n, { marker: { marker: { image: art(i) } } }])) } });
    const rig = JSON.parse(readFileSync(probe.rigPath, 'utf8')) as Spec;
    // Built inside the probe's own directory (issue #1127): from a temp root beside it, every page name spelled the probe's.
    build('the skins probe', 'the skins', rig, STATIC_MOTION, probe.dir, undefined, buildRootIn(probe.dir, 'rigc-integer-named-'));
    return { builds, refused, dirs: [dir, probe.dir] };
  }
}

export { INTEGER_LIKE_NAMES, integerNamedBuilds };
