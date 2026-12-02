import { OVERLAY } from './legacy-fixtures.ts';
import { ROOT } from './root.ts';
import { runCli } from './run-cli.ts';
import { mkdirSync, copyFileSync, writeFileSync, cpSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

/**
 * LS05–LS06 (issue #1380): a render's physics clock never ends a frame on a
 * physics step's tie, and a looping spring closes.
 *
 * The probe is built here, not borrowed: a swing bone keyed ±12° on a 4 s
 * period from t = 0 (eased half-swings, so the drive is periodic from the first
 * frame), a two-link chain under it with a `rotate` spring on each link, and 8 s
 * of animation — 4 s of lead-in, in which the spring's transient from the reset
 * decays (`damping` 0.8 per 1/60 s step: 0.8^240 after 4 s), then one period.
 * Every rate the card names divides it into whole frames, so frame `4·fps` is
 * loop time 0 and frame `8·fps` loop time 4 exactly.
 *
 * Which frames tie is arithmetic on the clock alone — the rig only decides
 * whether anybody can see it — so one probe is enough at every rate: the old
 * schedule, the physics clock moved by the frame step itself, mis-steps at
 * frames 16, 5, 2, 5 and 5 of 12, 20, 24, 30 and 60 fps on this probe as on the
 * trailer (issue #1380), within its first 1.4 s.
 */
/**
 * The spring probe LS05–LS06 measure and CO53–CO55 step through the live
 * tracks (issues #1380, #1396), built into `dir` (the header above says what
 * it is): the build's directory, or why it did not build.
 */
function buildSpringLoopProbe(dir: string, lead: number, period: number): { out: string } | { why: string } {
  mkdirSync(join(dir, 'images'));
  copyFileSync(join(OVERLAY.dir, 'parts', 'lens_l_shut.png'), join(dir, 'images', 'tip.png'));
  writeFileSync(
    join(dir, 'rig.json'),
    `${JSON.stringify({
      spec: 'rigc-rig/1',
      name: 'springloop',
      images: 'images',
      skeleton: { width: 256, height: 256 },
      bones: [
        { name: 'root' },
        { name: 'swing', parent: 'root', x: 128, y: 220 },
        { name: 'c0', parent: 'swing', rotation: -90, length: 60 },
        { name: 'c1', parent: 'c0', x: 60, length: 60 },
      ],
      slots: [{ name: 'tip', bone: 'c1', attachment: 'tip' }],
      skins: { default: { tip: { tip: { image: 'tip.png', x: 30 } } } },
    })}\n`,
  );
  const halfSwings = (lead + period) / (period / 2);
  const keys = Array.from({ length: halfSwings + 1 }, (_, k) => ({ t: (k * period) / 2, v: [k % 2 === 0 ? 12 : -12], ...(k < halfSwings ? { ease: 'swing' } : {}) }));
  const spring = { rotate: 1, inertia: 0.5, strength: 60, damping: 0.8, mass: 1, mix: 1 };
  writeFileSync(
    join(dir, 'motion.json'),
    `${JSON.stringify({
      spec: 'rigc-motion/1',
      archetype: 'springloop',
      cut: 'springloop',
      easings: { swing: [0.36, 0, 0.64, 1] },
      physics: { c0_spring: { bone: 'c0', ...spring }, c1_spring: { bone: 'c1', ...spring } },
      animations: { loop: { duration: lead + period, loop: true, tracks: [{ bone: 'swing', property: 'rotate', keys }] } },
    })}\n`,
  );
  const out = join(dir, 'build');
  const built = runCli(['build', '--rig', join(dir, 'rig.json'), '--motion', join(dir, 'motion.json'), '--out', out]);
  if (built.status !== 0) return { why: `the spring probe did not build (exit ${String(built.status)}): ${built.stderr.trim().split('\n').slice(-1)[0] ?? ''}` };
  return { out };
}

/**
 * The wind probe CO56–CO57 step (issue #1416), built into `dir`: a swing bone
 * keyed ±15° under five physics constraints, one per branch of the step — `x`
 * and `y` together, `rotate` alone (and a second `rotate` link below it),
 * `scaleX` alone, `rotate` with `scaleX`, and
 * `shearX` with `rotate` — every one stating a `wind` and a `gravity`, under a
 * `referenceScale` of 50 so the factor the step weighs them by is not the
 * parser's 100. The build's directory, or why it did not build.
 */
function buildWindProbe(dir: string): { out: string } | { why: string } {
  mkdirSync(join(dir, 'images'));
  copyFileSync(join(OVERLAY.dir, 'parts', 'lens_l_shut.png'), join(dir, 'images', 'tip.png'));
  writeFileSync(
    join(dir, 'rig.json'),
    `${JSON.stringify({
      spec: 'rigc-rig/1',
      name: 'windprobe',
      images: 'images',
      skeleton: { width: 256, height: 256, referenceScale: 50 },
      bones: [
        { name: 'root' },
        { name: 'swing', parent: 'root', x: 128, y: 200 },
        { name: 'xy', parent: 'swing', x: 20, rotation: -80, length: 40 },
        { name: 'rot', parent: 'swing', rotation: -90, length: 60 },
        { name: 'rot2', parent: 'rot', x: 60, length: 40 },
        { name: 'scl', parent: 'swing', rotation: -60, length: 50 },
        { name: 'rs', parent: 'swing', rotation: -120, length: 50 },
        { name: 'sh', parent: 'swing', rotation: -30, length: 50 },
      ],
      slots: [{ name: 'tip', bone: 'rot2', attachment: 'tip' }],
      skins: { default: { tip: { tip: { image: 'tip.png', x: 20 } } } },
    })}\n`,
  );
  const keys = Array.from({ length: 5 }, (_, k) => ({ t: k, v: [k % 2 === 0 ? 15 : -15], ...(k < 4 ? { ease: 'swing' } : {}) }));
  writeFileSync(
    join(dir, 'motion.json'),
    `${JSON.stringify({
      spec: 'rigc-motion/1',
      archetype: 'windprobe',
      cut: 'windprobe',
      easings: { swing: [0.36, 0, 0.64, 1] },
      physics: {
        p_xy: { bone: 'xy', x: 1, y: 1, inertia: 0.5, strength: 40, damping: 0.9, mass: 1, wind: 2, gravity: 3 },
        p_rot: { bone: 'rot', rotate: 1, inertia: 0.5, strength: 60, damping: 0.85, mass: 1, wind: 30, gravity: 40 },
        p_rot2: { bone: 'rot2', rotate: 1, inertia: 0.5, strength: 50, damping: 0.85, mass: 1, wind: 30, gravity: 30 },
        p_scl: { bone: 'scl', scaleX: 1, inertia: 0.5, strength: 80, damping: 0.8, mass: 1, wind: 5, gravity: 4 },
        p_rs: { bone: 'rs', rotate: 1, scaleX: 1, inertia: 0.5, strength: 70, damping: 0.85, mass: 1, wind: 20, gravity: 10 },
        p_sh: { bone: 'sh', shearX: 1, rotate: 0.5, inertia: 0.5, strength: 60, damping: 0.85, mass: 1, wind: 25, gravity: 15 },
      },
      animations: {
        loop: {
          duration: 4,
          loop: true,
          // No physics timeline: the live tracks over several animations mix none (issue #1336), and this probe is walked through both entries.
          tracks: [{ bone: 'swing', property: 'rotate', keys }],
        },
      },
    })}\n`,
  );
  const out = join(dir, 'build');
  const built = runCli(['build', '--rig', join(dir, 'rig.json'), '--motion', join(dir, 'motion.json'), '--out', out]);
  if (built.status !== 0) return { why: `the wind probe did not build (exit ${String(built.status)}): ${built.stderr.trim().split('\n').slice(-1)[0] ?? ''}` };
  return { out };
}

/**
 * gallery/look rebuilt with its one physics constraint (`whip`) answering the
 * environment — `wind` 25 and `gravity` 30 added to its tuning row, nothing
 * else changed — since the gallery's own states neither, and a constraint
 * whose `wind` and `gravity` are 0 is moved by no environment: the
 * environment's half of CO56 on the gallery's physics rig would hold nothing
 * there. The build's directory, or why it did not build.
 */
function buildRespondingLook(dir: string): { out: string } | { why: string } {
  const look = resolve(ROOT, 'gallery', 'look');
  cpSync(look, join(dir, 'look'), { recursive: true, filter: (from) => !/[\\/](build|render|preview\.html)$/.test(from) });
  const motionPath = join(dir, 'look', 'motion.json');
  const motion = JSON.parse(readFileSync(motionPath, 'utf8')) as { physics: Record<string, Record<string, unknown>> };
  if (motion.physics.whip === undefined) return { why: 'gallery/look/motion.json no longer declares the physics constraint "whip" this control adds a response to' };
  motion.physics.whip = { ...motion.physics.whip, wind: 25, gravity: 30 };
  writeFileSync(motionPath, `${JSON.stringify(motion, null, 2)}\n`);
  const out = join(dir, 'look', 'build');
  const built = runCli(['build', '--rig', join(dir, 'look', 'rig.json'), '--motion', motionPath, '--out', out]);
  if (built.status !== 0) return { why: `gallery/look with a responding whip did not build (exit ${String(built.status)}): ${built.stderr.trim().split('\n').slice(-1)[0] ?? ''}` };
  return { out };
}

export { buildRespondingLook, buildSpringLoopProbe, buildWindProbe };
