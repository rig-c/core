import { skirtFixture, prerollFixture } from '../../fixtures/public.ts';
import { harnessTemp } from '../support/harness-temp.ts';
import { ARTICULATED } from '../support/legacy-fixtures.ts';
import { buildSpringLoopProbe } from '../support/physics-render-probes.ts';
import { reportCase, probeDetail } from '../support/report.ts';
import { runCli } from '../support/run-cli.ts';
import { isRenderRunRecord, RENDER_RUN_FILE } from '../../src/cli/run_stamp.ts';
import { environmentResponse, ENVIRONMENT_SPEC } from '../../src/environment.ts';
import { MODEL_DOCUMENT_FILE } from '../../src/model.ts';
import { type CoreRawWalk, corePoser, CORE_RAW_WALK, physicsClockStep, PHYSICS_CLOCK_LEAD } from '../../src/render_core.ts';
import { frameSetDir, prerollTimes, prerollStart } from '../../src/render_shared.ts';
import {
  PROTOCOL_FPS,
  type Poser,
  spinePoser,
  FRAMES_SIDECAR,
  type FramesSidecar,
  GEOMETRY_FILE,
  type GeometryFile,
  type Frame,
  sampleAnimation,
  framingViewport,
  FRAMING_FPS,
} from '../../src/render.ts';
import { SHEET_MANIFEST_FILE, type SheetManifest } from '../../src/sheet.ts';
import { readPlate, decodePng } from '../../tools/plate.ts';
import { loadOracleData } from '../../tools/pose_oracle.ts';
import { AnimationState } from '@esotericsoftware/spine-core';
import { createHash } from 'node:crypto';
import {
  mkdtempSync,
  readFileSync,
  mkdirSync,
  readdirSync,
  existsSync,
  writeFileSync,
  copyFileSync,
  rmSync,
} from 'node:fs';
import { join } from 'node:path';

/**
 * `render --preroll <n>` (issue #1684): the track set looping, `n` whole loops
 * walked and drawn by no frame, then the next loop recorded — the physics
 * carried across every wrap, as a player's looping track carries it, on both
 * render posers.
 *
 * Three subjects: the skirt fixture (`fixtures/public.ts`, six chains of five
 * links on physics, swayed from the hip on a 2 s `sway`), the spring probe of
 * LS05–LS06 (two links on a ±12° swing, one 4 s period from t = 0) and the
 * articulated fixture (three physics constraints over three animations).
 *
 * - PRE01 renders each through the core and `--poser spine` with `--preroll 2
 *   --geometry --sheet` and holds every file equal — frames.json, geometry.json
 *   and the sheet files byte for byte, every PNG by its pixels — and that each
 *   file records the pre-roll.
 * - PRE02 is the card's bar: on the skirt and the spring probe, after a pre-roll
 *   of 1 loop, every physics bone's frame-0-against-last-frame difference —
 *   its tip's distance and its rotation — is within that bone's own largest
 *   step between two adjacent frames of the loop; without the flag the same
 *   reading is red on both (the spring released from rest). Read off the
 *   `geometry.json` the CLI wrote, on both posers.
 * - PRE03 plants the rejected walks on the core's side and holds each red
 *   against spine-core: the loop flag ignored (a track that holds at its
 *   duration through the pre-roll), and the pre-roll dropped (the recorded loop
 *   walked from rest). The unplanted core is the positive control.
 * - PRE04: without the flag the render is the one it was — every walk the core
 *   is asked for holds (`loop` absent) and takes `count` steps, spine-core's
 *   track is set with `loop` false, and no file carries a `preroll` field; the
 *   gallery's bytes are held by `RH05` and `EH06` (`render_hashes`,
 *   `emit_hashes` `base --check`), which this change regenerates neither of.
 * - PRE05: every refusal by name, exit 2, nothing written; and `check` refuses a
 *   frame set drawn after a pre-roll as a reference.
 * - PRE06: on a loop that is no whole number of frames (1.03 s at 12 fps) with a
 *   stepped key, every frame's keyed bones after pre-rolls of 1 and 3 are the
 *   render from rest's to the bit on both posers — frame 0 at animation time 0
 *   — and the uniform grid of `preroll · count` steps this flag first landed
 *   with, planted on the core, is red at frame 0; and over a sweep of float64
 *   durations the walk `prerollTimes` lays out lands on `prerollStart` exactly,
 *   one float past every product that rounds short of the wrap.
 *
 * PRE07–PRE09 (issue #1687) take a fourth subject, the preroll probe
 * (`prerollFixture`): a four-link spring chain under loops of 8/3 s and 1.6 s,
 * which the posers read as the float32 just short of 32 frames at 12 fps and
 * 80 at 30, and just past 48 at 30. There the step onto the wrap is a frame
 * short (or a sliver past one) by `n · δ`, and moving the physics clock by it
 * dropped a physics step at the landing and started the loop recorded on a
 * fresh transient.
 *
 * - PRE07 is the card's bar: on the probe's stepped loops at pre-rolls of 2 and
 *   10, on both posers, the loop recorded is loop `n + 1` of a plain looping
 *   walk on the uniform grid — every keyed bone to the bit (the stepped keys
 *   sit 1/120 s from every frame, past any re-phase), and every spring's tip
 *   and rotation within what the plain walk moves by with its physics clock
 *   one more `PHYSICS_CLOCK_LEAD` ahead. That bound is the render's own
 *   resolution of physics time (issue #1380): a dropped or added physics step
 *   is 1/60 s, over 10⁵ leads at any clock this suite reaches. The eased loop's distance, which is the
 *   re-phase onto the wrap and not the clock, is printed as a reading.
 * - PRE08: after 10 loops, where the plain walk's own loop closes, the loop
 *   recorded closes its physics seam on both posers, every spring within its
 *   largest in-loop step — and the short landing, planted on the core, opens
 *   at least one.
 * - PRE09 plants the walk this card retires on the core — the physics clock
 *   moved by every step's own length, the step onto the wrap included — and
 *   holds PRE07's reading red on every (loop, pre-roll) pair, by name.
 */
function runRenderPrerollSuite(): number {
  console.log('\n── render --preroll: a looping track walked whole loops first, alike on both posers (issue #1684) ──');
  let bad = 0;
  const say = (name: string, ok: boolean, detail: string, why: string): void => {
    bad += reportCase(name, ok, detail, why);
  };
  const names = [
    'PRE01_A_PREROLL_RENDERS_THE_SAME_FRAMES_GEOMETRY_SHEET_AND_FRAMES_JSON_THROUGH_THE_CORE_AND_SPINE_CORE',
    'PRE02_AFTER_A_PREROLL_EVERY_PHYSICS_BONE_CLOSES_WITHIN_ITS_OWN_LARGEST_STEP_AND_FROM_REST_IT_DOES_NOT',
    'PRE03_EACH_REJECTED_WALK_PLANTED_ON_THE_CORE_IS_RED_AGAINST_SPINE_CORE',
    'PRE04_WITHOUT_THE_FLAG_EVERY_WALK_HOLDS_AND_NO_FILE_RECORDS_A_PREROLL',
    'PRE05_A_PREROLL_THE_RENDER_WOULD_NOT_WALK_IS_REFUSED_BY_NAME_AND_CHECK_REFUSES_ONE_AS_A_REFERENCE',
    'PRE06_ON_A_LOOP_OF_NO_WHOLE_FRAME_COUNT_FRAME_0_IS_ANIMATION_TIME_0_AND_THE_WALK_LANDS_ON_THE_WRAP',
    'PRE07_ON_A_LOOP_SHORT_OF_OR_PAST_WHOLE_FRAMES_THE_LOOP_RECORDED_IS_LOOP_N_PLUS_1_OF_THE_PLAIN_LOOPING_WALK',
    'PRE08_AFTER_TEN_LOOPS_THE_LOOP_RECORDED_CLOSES_ITS_PHYSICS_SEAM_AND_THE_SHORT_LANDING_DOES_NOT',
    'PRE09_THE_SHORT_LANDING_STEP_RESTORED_ON_THE_CORE_IS_RED_IN_PRE07S_READING_BY_NAME',
    'PRE10_THE_OFF_GRID_LOOP_SEAM_REPORT_BINDS_THE_EMITTED_RGBA_ON_BOTH_POSERS',
    'PRE11_THE_DECLARED_LOOP_SEAM_BAR_SELECTS_THE_FIRST_WARMUP_AND_REFUSES_AN_UNMET_CAP',
    'PRE12_A_ZERO_PHYSICS_LOOP_IS_MEASURED_ONCE_AND_EXPLICIT_PREROLL_STAYS_REFUSED',
    'PRE13_AN_ORDINARY_RENDER_WRITES_ONLY_THE_ORIGIN_MAIN_INVENTORY',
    'PRE14_A_ZERO_PERIOD_ANIMATION_REPORTS_A_NAMED_SKIP_WITHOUT_A_WRAP',
  ];
  const ORIGIN = 'issue #1684: a looping idle rendered from rest shows its physics starting from rest at every wrap; the render reaches the walk a player\'s looping track takes, and the export\'s walk has to be the core\'s';
  const LANDING = 'issue #1687: on a loop whose duration is a float32 a hair off a whole number of frames, the step onto the wrap moved the physics clock by its own short length, a physics step was dropped, and the loop recorded started a fresh transient instead of continuing the settled cycle';
  let noPhysicsBuild: string | undefined;
  const FPS = PROTOCOL_FPS;
  const PREROLL = 2;
  const bits = (x: unknown): string => JSON.stringify(x, (_k, v: unknown) => (typeof v === 'number' ? (Object.is(v, -0) ? '-0' : String(v)) : v));
  const work = mkdtempSync(join(harnessTemp(), 'rigc-render-preroll-'));
  try {
    // --- the subjects ----------------------------------------------------------
    type Subject = { label: string; out: string; core: (walk?: CoreRawWalk) => Poser; spine: () => Poser; physics: string[]; lengths: Map<string, number> };
    const problems: string[] = [];
    const subjects: Subject[] = [];
    const admit = (label: string, built: { out: string } | { why: string }): void => {
      if ('why' in built) {
        problems.push(built.why);
        return;
      }
      const out = built.out;
      const modelPath = join(out, MODEL_DOCUMENT_FILE);
      const modelText = readFileSync(modelPath, 'utf8');
      const atlasText = readFileSync(join(out, 'skeleton.atlas'), 'utf8');
      const skeletonPath = join(out, 'skeleton.json');
      const skeletonText = readFileSync(skeletonPath, 'utf8');
      const skeleton = { path: skeletonPath, bytes: readFileSync(skeletonPath) };
      const json = JSON.parse(skeletonText) as { bones: Array<{ name: string; length?: number }> };
      subjects.push({
        label,
        out,
        core: (walk) => corePoser(modelText, atlasText, modelPath, skeleton, undefined, walk === undefined ? {} : { walk }),
        spine: () => spinePoser(loadOracleData(skeletonText, atlasText, label)),
        physics: environmentResponse(skeletonText).declared.length === 0 ? [] : physicsBonesOf(skeletonText),
        lengths: new Map(json.bones.map((b) => [b.name, b.length ?? 0])),
      });
    };
    const skirt = skirtFixture();
    const skirtOut = join(work, 'skirt');
    const skirtBuilt = runCli(['build', '--rig', skirt.rigPath, '--motion', skirt.motionPath, '--images', skirt.imagesDir, '--out', skirtOut]);
    admit(`the ${skirt.rig} fixture`, skirtBuilt.status === 0 ? { out: skirtOut } : { why: `the ${skirt.rig} fixture did not build (exit ${String(skirtBuilt.status)}): ${skirtBuilt.stderr.trim().split('\n').slice(-1)[0] ?? ''}` });
    mkdirSync(join(work, 'spring'));
    admit('the spring probe', buildSpringLoopProbe(join(work, 'spring'), 0, 4));
    const articulatedOut = join(work, 'articulated');
    const articulated = runCli(['build', '--rig', ARTICULATED.rigPath, '--motion', ARTICULATED.motionPath, '--manifest', ARTICULATED.manifestPath, '--out', articulatedOut]);
    admit(`the ${ARTICULATED.rig} fixture`, articulated.status === 0 ? { out: articulatedOut } : { why: `the ${ARTICULATED.rig} fixture did not build (exit ${String(articulated.status)}): ${articulated.stderr.trim().split('\n').slice(-1)[0] ?? ''}` });
    if (problems.length > 0 || subjects.length < 3 || subjects.some((s) => s.physics.length === 0)) {
      for (const name of names) say(name, false, problems.join('; ') || `${subjects.length} subject(s) built, ${subjects.filter((s) => s.physics.length === 0).length} declaring no physics`, ORIGIN);
      return bad;
    }
    const [skirtSubject, springSubject] = subjects;
    const files = (root: string): string[] => {
      const out: string[] = [];
      const walk = (rel: string): void => {
        for (const entry of readdirSync(join(root, rel), { withFileTypes: true })) {
          const r = rel === '' ? entry.name : `${rel}/${entry.name}`;
          if (entry.isDirectory()) walk(r);
          else if (!isRenderRunRecord(r)) out.push(r);
        }
      };
      walk('');
      return out.sort();
    };

    // --- PRE01: through the CLI, the core and spine-core write the same files --------------------------------
    const renders = new Map<Subject, string>();
    {
      const probes: string[] = [];
      const rows: string[] = [];
      for (const s of subjects) {
        const coreDir = join(work, `${subjects.indexOf(s)}-preroll-core`);
        const spineDir = join(work, `${subjects.indexOf(s)}-preroll-spine`);
        const core = runCli(['render', '--candidate', s.out, '--geometry', '--sheet', '--preroll', String(PREROLL), '--out', coreDir]);
        const spine = runCli(['render', '--candidate', s.out, '--geometry', '--sheet', '--preroll', String(PREROLL), '--poser', 'spine', '--out', spineDir]);
        if (core.status !== 0 || spine.status !== 0) {
          probes.push(`${s.label}: the renders exited ${String(core.status)} (core) and ${String(spine.status)} (spine): ${(core.stderr + spine.stderr).trim().split('\n').slice(-1)[0] ?? ''}`);
          continue;
        }
        renders.set(s, coreDir);
        if (!/\bposer {4}rigc core\b/.test(core.stdout)) probes.push(`${s.label}: the default render did not pose through the core — ${core.stdout.split('\n').find((l) => l.includes('poser')) ?? 'no poser line'}`);
        if (!/\bposer {4}spine-core — --poser spine\b/.test(spine.stdout)) probes.push(`${s.label}: --poser spine did not pose through spine-core — ${spine.stdout.split('\n').find((l) => l.includes('poser')) ?? 'no poser line'}`);
        if (!new RegExp(`\\bpreroll {2}${PREROLL} loop\\(s\\) of each set walked on a looping track`).test(core.stdout)) probes.push(`${s.label}: the core render printed no preroll line for ${PREROLL} loop(s)`);
        const a = files(coreDir);
        const b = files(spineDir);
        if (bits(a) !== bits(b)) probes.push(`${s.label}: the two renders wrote different files: [${a.filter((f) => !b.includes(f)).join(', ')}] against [${b.filter((f) => !a.includes(f)).join(', ')}]`);
        let frames = 0;
        let differing = 0;
        for (const f of a.filter((x) => b.includes(x))) {
          const x = readFileSync(join(coreDir, f));
          const y = readFileSync(join(spineDir, f));
          if (/\/f\d{4}\.png$/.test(f)) frames++;
          if (x.equals(y)) continue;
          if (f.endsWith('.png') && Buffer.from(readPlate(join(coreDir, f)).data).equals(Buffer.from(readPlate(join(spineDir, f)).data))) continue;
          if (/\/f\d{4}\.png$/.test(f)) differing++;
          else probes.push(`${s.label}: ${f} differs between the core and spine-core`);
        }
        if (differing > 0) probes.push(`${s.label}: ${differing} of ${frames} frame(s) differ in their pixels between the core and spine-core`);
        const sidecar = JSON.parse(readFileSync(join(coreDir, FRAMES_SIDECAR), 'utf8')) as FramesSidecar;
        if (sidecar.preroll !== PREROLL) probes.push(`${s.label}: frames.json records preroll ${bits(sidecar.preroll)}, not ${PREROLL}`);
        for (const set of sidecar.sets) {
          const geometry = JSON.parse(readFileSync(join(coreDir, set.dir, GEOMETRY_FILE), 'utf8')) as GeometryFile;
          if (geometry.preroll !== PREROLL) probes.push(`${s.label} ${set.dir}: geometry.json records preroll ${bits(geometry.preroll)}, not ${PREROLL}`);
          const manifest = JSON.parse(readFileSync(join(coreDir, set.dir, SHEET_MANIFEST_FILE), 'utf8')) as SheetManifest;
          if (manifest.preroll !== PREROLL) probes.push(`${s.label} ${set.dir}: ${SHEET_MANIFEST_FILE} records preroll ${bits(manifest.preroll)}, not ${PREROLL}`);
          if (!manifest.namespace.endsWith(`/preroll=${PREROLL}`)) probes.push(`${s.label} ${set.dir}: the sheet's namespace ${JSON.stringify(manifest.namespace)} does not name the pre-roll, so its frame keys collide with the render from rest`);
        }
        rows.push(`${s.label}: ${sidecar.sets.length} set(s), ${frames} frame(s), ${differing} differing`);
      }
      const ok = probes.length === 0;
      say(names[0], ok, probeDetail(ok, probes.slice(0, 12), `${rows.join('; ')} — every PNG equal in its pixels, frames.json, geometry.json and the sheet files byte for byte, the default render posed by the core and the other by spine-core, each file recording preroll ${PREROLL}`), ORIGIN);
    }

    // --- PRE02: the card's bar, read off the geometry.json the CLI wrote -------------------------------------
    // Per physics bone: its tip — the origin plus `length` along its world x axis — and its world rotation. The bone's
    // own bound is its largest step between two adjacent frames of the loop recorded; the closure is frame 0 against the
    // last frame, which a loop repeats as its first.
    type Closure = { bone: string; tip: number; turn: number; tipStep: number; turnStep: number };
    const closures = (s: Subject, geometry: GeometryFile): Closure[] => {
      const read = (frame: GeometryFile['frames'][number], bone: string): { x: number; y: number; deg: number } => {
        const b = frame.bones.find((x) => x.name === bone);
        if (b === undefined) return { x: Number.NaN, y: Number.NaN, deg: Number.NaN };
        const length = s.lengths.get(bone) ?? 0;
        return { x: b.worldX + length * b.a, y: b.worldY + length * b.c, deg: (Math.atan2(b.c, b.a) * 180) / Math.PI };
      };
      const turnOf = (p: number, q: number): number => {
        const d = Math.abs(p - q) % 360;
        return d > 180 ? 360 - d : d;
      };
      return s.physics.map((bone) => {
        let tipStep = 0;
        let turnStep = 0;
        for (let i = 1; i < geometry.frames.length; i++) {
          const p = read(geometry.frames[i - 1], bone);
          const q = read(geometry.frames[i], bone);
          tipStep = Math.max(tipStep, Math.hypot(p.x - q.x, p.y - q.y));
          turnStep = Math.max(turnStep, turnOf(p.deg, q.deg));
        }
        const first = read(geometry.frames[0], bone);
        const last = read(geometry.frames[geometry.frames.length - 1], bone);
        return { bone, tip: Math.hypot(first.x - last.x, first.y - last.y), turn: turnOf(first.deg, last.deg), tipStep, turnStep };
      });
    };
    const open = (c: Closure): boolean => !(c.tip <= c.tipStep) || !(c.turn <= c.turnStep);
    const ratio = (c: Closure): number => Math.max(c.tip / c.tipStep, c.turn / c.turnStep);
    {
      const probes: string[] = [];
      const rows: string[] = [];
      const K = 1;
      for (const s of [skirtSubject, springSubject]) {
        const sets = s.core().animations.map((a) => a.name);
        for (const [poser, extra] of [['core', []], ['spine-core', ['--poser', 'spine']]] as const) {
          const warmDir = join(work, `rp02-${subjects.indexOf(s)}-${poser}-warm`);
          const coldDir = join(work, `rp02-${subjects.indexOf(s)}-${poser}-cold`);
          const warm = runCli(['render', '--candidate', s.out, '--geometry', '--preroll', String(K), ...extra, '--out', warmDir]);
          const cold = runCli(['render', '--candidate', s.out, '--geometry', ...extra, '--out', coldDir]);
          if (warm.status !== 0 || cold.status !== 0) {
            probes.push(`${s.label} on ${poser}: the renders exited ${String(warm.status)} (--preroll ${K}) and ${String(cold.status)} (no flag)`);
            continue;
          }
          for (const set of sets) {
            const warmRead = closures(s, JSON.parse(readFileSync(join(warmDir, frameSetDir(set, FPS), GEOMETRY_FILE), 'utf8')) as GeometryFile);
            const coldRead = closures(s, JSON.parse(readFileSync(join(coldDir, frameSetDir(set, FPS), GEOMETRY_FILE), 'utf8')) as GeometryFile);
            for (const c of warmRead.filter(open)) {
              probes.push(`${s.label} "${set}" on ${poser}, --preroll ${K}: bone "${c.bone}" ends ${c.tip.toFixed(4)} from its first tip (largest step ${c.tipStep.toFixed(4)}) and ${c.turn.toFixed(4)}° from its first rotation (largest step ${c.turnStep.toFixed(4)}°)`);
            }
            const coldOpen = coldRead.filter(open);
            if (coldOpen.length === 0) probes.push(`${s.label} "${set}" on ${poser}: without the flag every physics bone closed, so this reading cannot see a loop from rest`);
            const worstWarm = warmRead.reduce((a, b) => (ratio(b) > ratio(a) ? b : a));
            const worstCold = coldRead.reduce((a, b) => (ratio(b) > ratio(a) ? b : a));
            if (poser === 'core') {
              rows.push(
                `${s.label} "${set}" (${s.physics.length} physics bone(s)): after ${K} loop(s) the worst is "${worstWarm.bone}" at ${ratio(worstWarm).toFixed(4)} of its own largest step ` +
                  `(tip ${worstWarm.tip.toExponential(2)} against ${worstWarm.tipStep.toFixed(3)}, ${worstWarm.turn.toExponential(2)}° against ${worstWarm.turnStep.toFixed(3)}°); ` +
                  `from rest ${coldOpen.length} of ${s.physics.length} bone(s) end past it, the worst "${worstCold.bone}" at ${ratio(worstCold).toFixed(2)}×`,
              );
            }
          }
        }
      }
      const ok = probes.length === 0;
      say(
        names[1],
        ok,
        probeDetail(ok, probes.slice(0, 12), `${rows.join('; ')} — on both posers, read off geometry.json at ${FPS} fps (tip in world units)`),
        'issue #1684, the card\'s bar: after a pre-roll of k loops each physics bone\'s t0-against-t_end difference — tip and rotation — falls under that bone\'s largest in-loop step on a damped chain, and from rest it does not',
      );
    }

    // --- PRE03: each rejected walk, planted on the core, is red against spine-core ---------------------------
    {
      const probes: string[] = [];
      // By name: the two posers list a skeleton's animations in orders of their own.
      const sampled = (poser: Poser, preroll: number): Map<string, Frame[]> => new Map(poser.animations.map((a) => [a.name, sampleAnimation(poser, a.name, FPS, { bones: true, geometry: true, preroll })]));
      const flat = (f: Frame): string => bits([f.bones ?? null, f.attachments ?? null]);
      const firstDiffering = (a: Map<string, Frame[]>, b: Map<string, Frame[]>): number => {
        if (bits([...a.keys()].sort()) !== bits([...b.keys()].sort())) return 0;
        for (const [name, frames] of a) {
          const other = b.get(name) ?? [];
          const at = frames.findIndex((f, i) => other[i] === undefined || flat(f) !== flat(other[i]));
          if (at !== -1) return at;
        }
        return -1;
      };
      const PLANTS: Array<[string, (s: Subject) => CoreRawWalk]> = [
        ['the loop flag ignored on the core — a track that holds at its duration through the pre-roll', () => (doc, animation, steps, plant, visit, env) => CORE_RAW_WALK(doc, animation, steps, plant, visit, env)],
        [
          'the pre-roll dropped on the core — the loop recorded walked from rest',
          (s) => (doc, animation, steps, plant, visit, env, loop) => {
            const count = Math.round((s.core().animations.find((a) => a.name === animation)?.duration ?? 0) * FPS);
            const skip = steps.length - count;
            CORE_RAW_WALK(doc, animation, steps.slice(skip), plant, (pose, i) => visit(pose, i + skip), env, loop);
          },
        ],
      ];
      const red = PLANTS.map(() => 0);
      let poses = 0;
      for (const s of subjects) {
        const want = sampled(s.spine(), PREROLL);
        poses += [...want.values()].reduce((n, x) => n + x.length, 0);
        const at = firstDiffering(sampled(s.core(), PREROLL), want);
        if (at !== -1) probes.push(`${s.label}: the core differs from spine-core at frame ${at} under --preroll ${PREROLL}`);
        PLANTS.forEach(([, plant], p) => {
          if (firstDiffering(sampled(s.core(plant(s)), PREROLL), want) !== -1) red[p]++;
        });
      }
      PLANTS.forEach(([label], p) => {
        if (red[p] === 0) probes.push(`${label} posed spine-core's walk on all ${subjects.length} subject(s), so this control cannot tell it from the looping track`);
      });
      const ok = probes.length === 0;
      say(
        names[2],
        ok,
        probeDetail(ok, probes.slice(0, 12), `${subjects.length} subject(s), ${poses} pose(s) of the core equal to spine-core in every bone's world transform and every attachment's vertices under a pre-roll of ${PREROLL}; planted on the core's side, each red: ${PLANTS.map(([label], p) => `${label} on ${red[p]} of ${subjects.length}`).join('; ')}`),
        ORIGIN,
      );
    }

    // --- PRE04: without the flag, the walk is the one it always was ------------------------------------------
    {
      const probes: string[] = [];
      let walks = 0;
      let tracks = 0;
      for (const s of subjects) {
        // The core: every walk the sampler and the framing ask for, without the flag, holds and takes `count` steps.
        const asked: Array<{ animation: string; steps: number; loop: boolean | undefined; clock: boolean }> = [];
        const observing: CoreRawWalk = (doc, animation, steps, plant, visit, env, loop, clock) => {
          asked.push({ animation, steps: steps.length, loop, clock: clock !== undefined });
          CORE_RAW_WALK(doc, animation, steps, plant, visit, env, loop, clock);
        };
        const core = s.core(observing);
        for (const a of core.animations) sampleAnimation(core, a.name, FPS, { bones: true, geometry: true });
        framingViewport(core, 256);
        const durations = new Map(core.animations.map((a) => [a.name, a.duration]));
        for (const w of asked) {
          walks++;
          if (w.loop !== undefined) probes.push(`${s.label} "${w.animation}": a walk without the flag was asked loop ${String(w.loop)}`);
          if (w.clock) probes.push(`${s.label} "${w.animation}": a walk without the flag was handed a physics clock of its own (issue #1687)`);
          const d = durations.get(w.animation) ?? Number.NaN;
          if (w.steps !== Math.round(d * FPS) && w.steps !== Math.round(d * FRAMING_FPS)) probes.push(`${s.label} "${w.animation}": a walk without the flag took ${w.steps} step(s), not round(duration · fps)`);
        }
        // spine-core: every track the sampler sets without the flag is set not looping.
        const set = Object.getOwnPropertyDescriptor(AnimationState.prototype, 'setAnimation');
        const loops: unknown[] = [];
        try {
          Object.defineProperty(AnimationState.prototype, 'setAnimation', {
            value: function observed(this: AnimationState, ...args: Parameters<AnimationState['setAnimation']>) {
              loops.push(args[2]);
              return (set?.value as AnimationState['setAnimation']).apply(this, args);
            },
            configurable: true,
            writable: true,
          });
          const spine = s.spine();
          for (const a of spine.animations) sampleAnimation(spine, a.name, FPS, { bones: true });
        } finally {
          if (set !== undefined) Object.defineProperty(AnimationState.prototype, 'setAnimation', set);
        }
        tracks += loops.length;
        if (loops.length === 0 || loops.some((l) => l !== false)) probes.push(`${s.label}: spine-core's tracks were set with loop ${bits(loops)} without the flag`);
        // The CLI: no file of a render without the flag records a pre-roll.
        const bare = join(work, `rp04-${subjects.indexOf(s)}`);
        const r = runCli(['render', '--candidate', s.out, '--geometry', '--sheet', '--out', bare]);
        if (r.status !== 0) probes.push(`${s.label}: the render without the flag exited ${String(r.status)}`);
        else {
          if (/\bpreroll {2}/.test(r.stdout)) probes.push(`${s.label}: the render without the flag printed a preroll line`);
          for (const f of files(bare).filter((x) => x.endsWith('.json'))) {
            const parsed = JSON.parse(readFileSync(join(bare, f), 'utf8')) as Record<string, unknown>;
            if ('preroll' in parsed) probes.push(`${s.label}: ${f} records preroll ${bits(parsed.preroll)} on a render without the flag`);
            if (f.endsWith(SHEET_MANIFEST_FILE) && String(parsed.namespace).includes('preroll=')) probes.push(`${s.label}: ${f}'s namespace names a pre-roll`);
          }
        }
      }
      const ok = probes.length === 0;
      say(
        names[3],
        ok,
        probeDetail(ok, probes.slice(0, 12), `${walks} core walk(s) without the flag, every one held (loop absent), on the render's own physics clock (no clock handed in) and of round(duration · fps) steps; ${tracks} spine-core track(s), every one set not looping; no frames.json, geometry.json or ${SHEET_MANIFEST_FILE} without the flag records a preroll — the gallery's bytes are RH05's and EH06's`),
        'issue #1684: an absent flag is today\'s render, byte for byte — `render_hashes base --check` and `emit_hashes base --check` stay green with neither base regenerated',
      );
    }

    // --- PRE05: refusals by name, exit 2, nothing written ----------------------------------------------------
    {
      const probes: string[] = [];
      let checks = 0;
      const refusedWith = (what: string, candidate: string, args: string[], says: RegExp): void => {
        checks++;
        const out = join(work, `rp05-out-${checks}`);
        const r = runCli(['render', '--candidate', candidate, ...args, '--out', out]);
        if (r.status !== 2) probes.push(`${what}: exit ${String(r.status)}, not 2`);
        if (!says.test(r.stderr)) probes.push(`${what}: stderr does not say ${says} — ${r.stderr.trim().split('\n').slice(-1)[0] ?? ''}`);
        if (existsSync(out)) probes.push(`${what}: wrote ${out}`);
      };
      const at = skirtSubject.out;
      refusedWith('a negative count', at, ['--preroll', '-1'], /--preroll -1: negative — it takes how many whole loops/);
      refusedWith('a count that is not whole', at, ['--preroll', '1.5'], /--preroll 1\.5: not a whole number of loops — /);
      refusedWith('a count of 0', at, ['--preroll', '0'], /--preroll 0 walks no loop before the one recorded, which is the render from rest — leave --preroll out for it/);
      refusedWith('a value that is not a number', at, ['--preroll', 'two'], /--preroll "two": not a number — /);
      refusedWith('a walk past what a step list holds', at, ['--preroll', '1e12'], /--preroll 1000000000000: "sway" would walk \d+ steps at 12 fps, more than a walk's step list holds \(4294967295\)/);
      const schedule = join(work, 'rp05-schedule.json');
      writeFileSync(schedule, JSON.stringify({ spec: ENVIRONMENT_SPEC, steps: [{ t: 0, wind: [0, 0] }] }));
      refusedWith('an environment beside it', at, ['--preroll', '1', '--environment', schedule], /--preroll takes no --environment: a schedule's t could be read from the first frame recorded or from the first loop walked/);
      refusedWith('a parallax dial beside it', at, ['--preroll', '1', '--parallax', 'any'], /--parallax takes no --preroll/);
      // A set of 0 frames, a skeleton with no physics constraint and one with no animation: the spring probe's rig under a
      // 0.2 s loop at 1 fps with its spring, under a 1 s loop without one, and under no animation with its spring.
      const spring = { c0_spring: { bone: 'c0', rotate: 1, inertia: 0.5, strength: 60, damping: 0.8, mass: 1, mix: 1 } };
      const swing = (duration: number): Record<string, unknown> => ({ duration, loop: true, tracks: [{ bone: 'swing', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: duration, v: [12] }] }] });
      for (const [label, motion, args, says] of [
        ['a set of 0 frames', { physics: spring, animations: { short: swing(0.2) } }, ['--fps', '1'], /--preroll 1: "short" lasts 0\.2\d*s, which is 0 frames at 1 fps — a loop of it walks no step, so no pre-roll moves its physics/],
        ['a skeleton with no physics constraint', { animations: { loop: swing(1) } }, [], /--preroll 1: the skeleton declares no physics constraint, so nothing carries from one loop into the next/],
        ['a skeleton with no animation', { physics: spring, animations: {} }, [], /--preroll 1: the skeleton has no animation — its one frame is the setup pose, where nothing loops and no physics step runs/],
      ] as const) {
        const dir = join(work, `rp05-${label.replace(/\W+/g, '-')}`);
        mkdirSync(dir);
        const motionPath = join(dir, 'motion.json');
        writeFileSync(motionPath, JSON.stringify({ spec: 'rigc-motion/1', archetype: 'springloop', cut: 'springloop', easings: {}, ...motion }));
        const built = runCli(['build', '--rig', join(work, 'spring', 'rig.json'), '--motion', motionPath, '--out', join(dir, 'build')]);
        if (built.status !== 0) {
          checks++;
          probes.push(`${label}: the probe did not build (exit ${String(built.status)}): ${built.stderr.trim().split('\n').slice(-1)[0] ?? ''}`);
          continue;
        }
        if (label === 'a skeleton with no physics constraint') noPhysicsBuild = join(dir, 'build');
        refusedWith(label, join(dir, 'build'), ['--preroll', '1', ...args], says);
      }
      // The sampler's own backstops, for a caller that is not the CLI.
      const poser = skirtSubject.core();
      for (const [label, opts, says] of [
        ['the sampler handed a count that is not whole', { preroll: 1.5 }, /preroll is 1\.5, not a whole number of loops at or above 1/],
        ['the sampler handed a schedule beside it', { preroll: 1, environment: [{ t: 0, wind: [0, 0] as [number, number] }] }, /preroll and environment were both given/],
      ] as const) {
        checks++;
        let thrown = '';
        try {
          sampleAnimation(poser, 'sway', FPS, opts);
        } catch (err) {
          thrown = err instanceof Error ? err.message : String(err);
        }
        if (!says.test(thrown)) probes.push(`${label}: threw ${JSON.stringify(thrown)}, not ${says}`);
      }
      // check: a frame set drawn after a pre-roll is not a reference.
      const reference = renders.get(skirtSubject);
      let checkExit: number | null = null;
      if (reference === undefined) probes.push('PRE01 left no render after a pre-roll to hand check');
      else {
        const r = runCli(['check', '--candidate', skirtSubject.out, '--frames', reference]);
        checkExit = r.status;
        if (r.status === 0 || !/records that these frames were rendered after a pre-roll .* so the comparison would be a number about the difference between a warm loop and a cold one/.test(r.stderr)) {
          probes.push(`check on a frame set drawn after a pre-roll: exit ${String(r.status)} — ${r.stderr.trim().split('\n').slice(-1)[0] ?? r.stdout.trim().split('\n').slice(-1)[0] ?? ''}`);
        }
      }
      const ok = probes.length === 0;
      say(
        names[4],
        ok,
        probeDetail(ok, probes.slice(0, 12), `${checks} of ${checks} refusal(s) by name — a negative count, one not whole, 0, not a number, a walk past a step list, --environment and --parallax beside it, a set of 0 frames, a skeleton with no physics constraint and one with no animation on the CLI (exit 2, no --out written), and the sampler's two backstops — and check refusing a frame set drawn after a pre-roll as a reference by name, exit ${String(checkExit)}`),
        'issue #1684: a pre-roll the render would not walk prints a frame set from rest under a flag that says it is warm, so each is a named failure before anything is posed',
      );
    }

    // --- PRE06: a loop that is no whole number of frames records from animation time 0 -----------------------
    // The spring probe's rig under a 1.03 s loop (12.36 frames at 12 fps) whose `swing` key is stepped — 0 on the
    // first half of the loop, 12 on the second — so a keyed bone reads which half of the loop a pose sits in, to the
    // bit: frame 0 of a pre-roll is at animation time 0 only if its keyed bones are the render from rest's frame 0.
    {
      const probes: string[] = [];
      const rows: string[] = [];
      const DURATION = 1.03;
      const dir = join(work, 'rp06');
      mkdirSync(dir);
      const motionPath = join(dir, 'motion.json');
      const spring = { rotate: 1, inertia: 0.5, strength: 60, damping: 0.8, mass: 1, mix: 1 };
      writeFileSync(
        motionPath,
        JSON.stringify({
          spec: 'rigc-motion/1',
          archetype: 'springloop',
          cut: 'springloop',
          easings: {},
          physics: { c0_spring: { bone: 'c0', ...spring }, c1_spring: { bone: 'c1', ...spring } },
          animations: { step: { duration: DURATION, loop: true, tracks: [{ bone: 'swing', property: 'rotate', keys: [{ t: 0, v: [0], ease: 'stepped' }, { t: DURATION / 2, v: [12], ease: 'stepped' }, { t: DURATION, v: [12] }] }] } },
        }),
      );
      const out = join(dir, 'build');
      const built = runCli(['build', '--rig', join(work, 'spring', 'rig.json'), '--motion', motionPath, '--out', out]);
      if (built.status !== 0) probes.push(`the stepped probe did not build (exit ${String(built.status)}): ${built.stderr.trim().split('\n').slice(-1)[0] ?? ''}`);
      else {
        const modelPath = join(out, MODEL_DOCUMENT_FILE);
        const modelText = readFileSync(modelPath, 'utf8');
        const atlasText = readFileSync(join(out, 'skeleton.atlas'), 'utf8');
        const skeletonPath = join(out, 'skeleton.json');
        const skeletonText = readFileSync(skeletonPath, 'utf8');
        const skeletonRef = { path: skeletonPath, bytes: readFileSync(skeletonPath) };
        const core = (walk?: CoreRawWalk): Poser => corePoser(modelText, atlasText, modelPath, skeletonRef, undefined, walk === undefined ? {} : { walk });
        const spine = (): Poser => spinePoser(loadOracleData(skeletonText, atlasText, 'the stepped probe'));
        const json = JSON.parse(skeletonText) as { bones: Array<{ name: string; parent?: string }> };
        const driven = new Set(physicsBonesOf(skeletonText));
        for (const b of json.bones) if (b.parent !== undefined && driven.has(b.parent)) driven.add(b.name);
        const keyed = json.bones.map((b) => b.name).filter((n) => !driven.has(n));
        const duration = core().animations.find((a) => a.name === 'step')?.duration ?? Number.NaN;
        const count = Math.round(duration * FPS);
        if (Math.abs(count / FPS - duration) === 0) probes.push(`the stepped probe's loop, ${duration}s, is ${count} whole frames at ${FPS} fps, so it cannot see a pre-roll's phase`);
        const bonesOf = (f: Frame | undefined): string => bits((f?.bones ?? []).filter((b) => keyed.includes(b.name)));
        const sample = (poser: Poser, preroll?: number): Frame[] => sampleAnimation(poser, 'step', FPS, { bones: true, geometry: true, ...(preroll === undefined ? {} : { preroll }) });
        const flat = (f: Frame | undefined): string => bits([f?.bones ?? null, f?.attachments ?? null]);
        // The walk rejected, planted on the core: the uniform grid this flag first landed with — `preroll · count` steps
        // of 1/fps, then the loop.
        const uniform = (n: number): CoreRawWalk => (doc, animation, steps, plant, visit, env, loop) => {
          const first = steps.length - count;
          const skipped = n * count;
          CORE_RAW_WALK(doc, animation, new Array<number>(skipped + count).fill(1 / FPS), plant, (pose, i) => visit(pose, i - skipped + first), env, loop);
        };
        const cold = { core: sample(core()), spine: sample(spine()) };
        let uniformRed = 0;
        for (const n of [1, 3]) {
          // Both posers read a duration off float32 key times, so `n · duration` is a float and its looped time is 0.
          if ((n * duration) % duration !== 0) probes.push(`--preroll ${n}: ${n} · ${duration} is not a float on the wrap, so frame 0 cannot sit at animation time 0`);
          for (const [label, poser, from] of [['core', core(), cold.core], ['spine-core', spine(), cold.spine]] as const) {
            const warm = sample(poser, n);
            if (warm.length !== count + 1) probes.push(`--preroll ${n} on ${label}: ${warm.length} frame(s), not ${count + 1}`);
            const at = warm.findIndex((f, i) => bonesOf(f) !== bonesOf(from[i]));
            if (at !== -1) probes.push(`--preroll ${n} on ${label}: frame ${at}'s keyed bones [${keyed.join(', ')}] are not the render from rest's at animation time ${(at / FPS).toFixed(4)}s`);
            if (warm.some((f, i) => f.time !== i / FPS && f.time !== i * (1 / FPS))) probes.push(`--preroll ${n} on ${label}: a frame filed at a time that is not its index over ${FPS}`);
          }
          const want = sample(spine(), n);
          const got = sample(core(), n);
          const differing = got.findIndex((f, i) => flat(f) !== flat(want[i]));
          if (differing !== -1 || got.length !== want.length) probes.push(`--preroll ${n}: the core differs from spine-core at frame ${differing}`);
          const planted = sample(core(uniform(n)), n);
          if (bonesOf(planted[0]) !== bonesOf(cold.core[0])) uniformRed++;
          rows.push(`--preroll ${n}: ${count + 1} frame(s) of a ${duration}s loop (${(duration * FPS).toFixed(2)} frames at ${FPS} fps), every keyed bone of every frame the render from rest's to the bit on the core and on spine-core, every pose of the two equal`);
        }
        if (uniformRed !== 2) probes.push(`the uniform grid planted on the core was red on ${uniformRed} of 2 pre-rolls, so this control cannot see a misplaced phase`);
        rows.push(`the uniform grid of the first landing, planted on the core, red at frame 0 on ${uniformRed} of 2`);
      }
      // The walk's own arithmetic, over a sweep: adding up the steps of `prerollTimes` the way both posers do lands on
      // `prerollStart` exactly, whose looped time is the wrap or the float past it.
      let swept = 0;
      let moved = 0;
      let shortProducts = 0;
      for (const d of [DURATION, 2.667, 0.7, 1.1, 0.35, 5.003]) {
        for (const fps of [7, 12, 24, 30, 60]) {
          for (let n = 1; n <= 8; n++) {
            swept++;
            const { times, first } = prerollTimes(d, fps, n);
            let track = 0;
            for (let j = 1; j <= first; j++) track += times[j] - times[j - 1];
            const start = prerollStart(d, n);
            if (start !== n * d) moved++;
            if ((n * d) % d > d / 2) shortProducts++;
            const prior = new Float64Array([start]);
            new BigUint64Array(prior.buffer)[0] -= 1n;
            if (track !== start) probes.push(`${d}s at ${fps} fps, --preroll ${n}: the walk lands on ${track}, not ${start}`);
            else if (!(start % d < d / 2) || (start !== n * d && !(prior[0] % d > d / 2))) probes.push(`${d}s, --preroll ${n}: the walk starts at ${start}, whose looped time ${start % d} is not the wrap or the float just past it`);
            if (times.length - 1 - first !== Math.round(d * fps)) probes.push(`${d}s at ${fps} fps, --preroll ${n}: ${times.length - 1 - first} step(s) recorded, not round(duration · fps)`);
          }
        }
      }
      if (shortProducts === 0) probes.push(`no product in the sweep rounds short of the wrap, so it cannot see prerollStart move one past it`);
      if (moved !== shortProducts) probes.push(`prerollStart moved ${moved} start(s), where ${shortProducts} product(s) round short of the wrap`);
      rows.push(`the walk's arithmetic over ${swept} (duration, fps, pre-roll) triple(s) at float64 durations: every one lands on its start exactly, and the ${shortProducts} whose product \`n · duration\` rounds short of the wrap — the duration's loop end, not its start — start one float past it`);
      const ok = probes.length === 0;
      say(
        names[5],
        ok,
        probeDetail(ok, probes.slice(0, 12), rows.join('; ')),
        'issue #1684, PR review: a loop that is no whole number of frames walked by `preroll · count` uniform steps started the loop recorded at the wrong animation time while frame 0 was filed at time 0',
      );
    }

    // --- PRE07–PRE09: the landing on the wrap, on a loop that is no whole number of frames as the posers read it ------
    // The preroll probe (`prerollFixture`): its loops last 8/3 s and 1.6 s as written, which the posers read as the
    // float32 just below and just above a whole number of frames. A pre-roll's loop recorded is held to loop n + 1 of a
    // plain looping walk on the uniform grid — `Poser.animation` with no `times`, `(n + 1) · count` steps of 1/fps.
    {
      const probe = prerollFixture();
      const built = runCli(['build', '--rig', probe.rigPath, '--motion', probe.motionPath, '--images', probe.imagesDir, '--out', probe.outDir]);
      if (built.status !== 0) {
        for (const name of names.slice(6)) say(name, false, `the ${probe.rig} fixture did not build (exit ${String(built.status)}): ${built.stderr.trim().split('\n').slice(-1)[0] ?? ''}`, LANDING);
        return bad;
      }
      const modelPath = join(probe.outDir, MODEL_DOCUMENT_FILE);
      const modelText = readFileSync(modelPath, 'utf8');
      const atlasText = readFileSync(join(probe.outDir, 'skeleton.atlas'), 'utf8');
      const skeletonPath = join(probe.outDir, 'skeleton.json');
      const skeletonText = readFileSync(skeletonPath, 'utf8');
      const skeletonRef = { path: skeletonPath, bytes: readFileSync(skeletonPath) };
      const core = (walk?: CoreRawWalk): Poser => corePoser(modelText, atlasText, modelPath, skeletonRef, undefined, walk === undefined ? {} : { walk });
      const spine = (): Poser => spinePoser(loadOracleData(skeletonText, atlasText, `the ${probe.rig} fixture`));
      const json = JSON.parse(skeletonText) as { bones: Array<{ name: string; parent?: string; length?: number }> };
      const lengths = new Map(json.bones.map((b) => [b.name, b.length ?? 0]));
      const springs = physicsBonesOf(skeletonText);
      const driven = new Set(springs);
      for (const b of json.bones) if (b.parent !== undefined && driven.has(b.parent)) driven.add(b.name);
      const keyed = json.bones.map((b) => b.name).filter((n) => !driven.has(n));
      type Snap = NonNullable<Frame['bones']>;
      const read = (bones: Snap, bone: string): { x: number; y: number; deg: number } => {
        const b = bones.find((x) => x.name === bone);
        if (b === undefined) return { x: Number.NaN, y: Number.NaN, deg: Number.NaN };
        const length = lengths.get(bone) ?? 0;
        return { x: b.worldX + length * b.a, y: b.worldY + length * b.c, deg: (Math.atan2(b.c, b.a) * 180) / Math.PI };
      };
      const turnOf = (p: number, q: number): number => {
        const d = Math.abs(p - q) % 360;
        return d > 180 ? 360 - d : d;
      };
      const apart = (a: Snap, b: Snap, bone: string): { tip: number; turn: number } => {
        const p = read(a, bone);
        const q = read(b, bone);
        return { tip: Math.hypot(p.x - q.x, p.y - q.y), turn: turnOf(p.deg, q.deg) };
      };
      // Loop n + 1 of the plain looping walk: frames n · count to (n + 1) · count of the uniform grid, on a looping track.
      const plainLoop = (poser: Poser, name: string, fps: number, n: number, count: number): Snap[] => {
        const loop: Snap[] = [];
        poser.animation(name, undefined, fps, (n + 1) * count, (i, posed) => {
          if (i >= n * count) loop.push(posed.bones());
        }, undefined, undefined, undefined, true);
        return loop;
      };
      const recorded = (poser: Poser, name: string, fps: number, n: number): Snap[] => sampleAnimation(poser, name, fps, { bones: true, preroll: n }).map((f) => f.bones ?? []);
      // The yardstick: the same plain walk with its physics clock one more PHYSICS_CLOCK_LEAD ahead (issue #1380).
      const lead2: CoreRawWalk = (doc, animation, steps, plant, visit, env, loop) => CORE_RAW_WALK(doc, animation, steps, plant, visit, env, loop, (dt) => physicsClockStep(dt) + dt * PHYSICS_CLOCK_LEAD);
      // The walk this card retires, planted on the core: the physics clock moved by every step's own length, the short
      // step onto the wrap included — `clockSteps` dropped.
      const shortLanding: CoreRawWalk = (doc, animation, steps, plant, visit, env, loop) => CORE_RAW_WALK(doc, animation, steps, plant, visit, env, loop);
      const CASES: Array<{ name: string; fps: number; short: boolean }> = [
        { name: 'step', fps: FPS, short: true },
        { name: 'step', fps: 30, short: true },
        { name: 'step_over', fps: 30, short: false },
      ];
      const LOOPS = [2, 10];
      // At 13 fps the last ordinary breath frame is farther than a float32
      // rounding error from the wrap. Read the report against written bytes.
      {
        interface SeamRow { warmup: number; differingPixels: number; maxChannelDelta: number; pixelsAbove?: number }
        interface Report extends SeamRow {
          status: string;
          period: number;
          first: { path: string; sha256: string; time: number };
          wrap: { path: string; sha256: string; time: number };
          series: SeamRow[];
        }
        const fps = 13;
        const setDir = frameSetDir('breath', fps);
        const viewport = ['--viewport', '0,0,256,256', '--max', '128'];
        const period = core().animations.find((animation) => animation.name === 'breath')?.duration;
        const faults: string[] = [];
        const gateFaults: string[] = [];
        const figures = (a: Uint8Array, b: Uint8Array): [number, number] => {
          let count = 0;
          let largest = 0;
          for (let i = 0; i < a.length; i += 4) {
            const delta = Math.max(...[0, 1, 2, 3].map((offset) => Math.abs(a[i + offset] - b[i + offset])));
            if (delta > 0) count++;
            largest = Math.max(largest, delta);
          }
          return [count, largest];
        };
        const digest = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');
        const inspect = (report: Report, out: string, warmup: number): string[] => {
          const found: string[] = [];
          const first = readFileSync(join(out, report.first.path));
          const wrapBytes = readFileSync(join(out, report.wrap.path));
          const wrap = decodePng(wrapBytes);
          const decoded = decodePng(first);
          const grid = JSON.parse(readFileSync(join(out, 'frames.json'), 'utf8')) as FramesSidecar;
          const set = grid.sets[0];
          const last = decodePng(readFileSync(join(out, setDir, `f${String(set.written - 1).padStart(4, '0')}.png`)));
          if (report.period !== period || report.wrap.time !== period || report.first.time !== 0 || set.duration === period ||
              set.written !== Math.round(report.period * fps) + 1 || report.wrap.path !== `${setDir}/loop-wrap.png`) found.push('sample times or take grid');
          if (report.first.path !== `${setDir}/f0000.png` || report.first.sha256 !== digest(first) || report.wrap.sha256 !== digest(wrapBytes)) found.push('paths or hashes');
          if (decoded.width !== wrap.width || decoded.height !== wrap.height || bits(figures(decoded.data, wrap.data)) !== bits([report.differingPixels, report.maxChannelDelta])) found.push('decoded RGBA figures');
          if (warmup > 0 && figures(last.data, wrap.data)[0] === 0) found.push('the rounded warm last frame can stand in for the wrap');
          if (report.warmup !== warmup || !report.series.some((row) => row.warmup === warmup && row.differingPixels === report.differingPixels && row.maxChannelDelta === report.maxChannelDelta)) found.push('warm-up row');
          return found;
        };
        const sweep: Array<{ poser: string; series: SeamRow[] }> = [];
        for (const poser of ['core', 'spine']) {
          const render = (out: string, flags: string[]): ReturnType<typeof runCli> => runCli(['render', '--candidate', probe.outDir, '--animation', 'breath', '--fps', String(fps), ...viewport, '--poser', poser, '--out', out, ...flags]);
          const reportAt = (out: string): Report => JSON.parse(readFileSync(join(out, setDir, 'loop-seam.json'), 'utf8')) as Report;
          const series: SeamRow[] = [];
          for (let warmup = 0; warmup <= 4; warmup++) {
            const out = join(work, `seam-${poser}-${warmup}`);
            const result = render(out, ['--loop-seam', ...(warmup === 0 ? [] : ['--preroll', String(warmup)])]);
            if (result.status !== 0) {
              faults.push(`${poser} warm-up ${warmup}: ${result.status}, ${result.stderr.trim()}`);
              continue;
            }
            const report = reportAt(out);
            const readings = inspect(report, out, warmup);
            if (report.status !== 'unjudged' || report.series.length !== 1 || /^.*LOOP_SEAM.*PASS/im.test(result.stdout)) readings.push('undeclared bar was judged');
            if (!inspect({ ...report, wrap: { ...report.wrap, time: Math.round(report.period * fps) / fps, sha256: '0'.repeat(64) } }, out, warmup).includes('sample times or take grid') ||
                !inspect({ ...report, first: { ...report.first, sha256: '0'.repeat(64) } }, out, warmup).includes('paths or hashes')) readings.push('report mutant escaped');
            faults.push(...readings.map((reading) => `${poser}/${warmup}: ${reading}`));
            series.push(report.series[0]);
          }
          sweep.push({ poser, series });
          const allowed = series[1]?.differingPixels ?? -1;
          const bar = `0,${allowed}`;
          const cap = 4;
          const chosen = join(work, `seam-chosen-${poser}`);
          const accepted = render(chosen, ['--loop-seam-bar', bar, '--loop-seam-cap', String(cap)]);
          if (accepted.status !== 0) gateFaults.push(`${poser}: accepted render exited ${accepted.status}: ${accepted.stderr.trim()}`);
          else {
            const report = reportAt(chosen);
            const match = (r: Report): boolean => r.status === 'met' && r.warmup === 1 &&
              bits(r.series) === bits(series.slice(0, 2).map((row) => ({ ...row, pixelsAbove: row.differingPixels })));
            const check = runCli(['check', '--candidate', probe.outDir, '--frames', chosen]);
            if (check.status === 0 || !check.stderr.includes('selected by --loop-seam-bar')) gateFaults.push(`${poser}: check accepted selected warm frames`);
            if (!match(report) || match({ ...report, warmup: cap }) || inspect(report, chosen, 1).length > 0 ||
                !series.slice(2).some((row) => row.differingPixels <= allowed)) gateFaults.push(`${poser}: first of several passing counts was not selected`);
          }
          const rejected = join(work, `seam-rejected-${poser}`);
          const rejectedResult = render(rejected, ['--loop-seam-bar', '0,0', '--loop-seam-cap', String(cap)]);
          const seriesText = JSON.stringify(series.map((row) => ({ ...row, pixelsAbove: row.differingPixels })));
          const rejectedWithSeries = (result: typeof rejectedResult): boolean => result.status === 2 &&
            result.stderr.includes('LOOP_SEAM_BAR_UNMET') && result.stderr.includes(seriesText);
          if (!rejectedWithSeries(rejectedResult) || rejectedWithSeries({ ...rejectedResult, status: 0 }) || existsSync(rejected)) {
            gateFaults.push(`${poser}: unmet cap did not refuse with its measured series: ${rejectedResult.status}, ${rejectedResult.stderr.trim()}`);
          }
        }
        if (sweep.some(({ series }) => series.length !== 5) || bits(sweep[0].series) !== bits(sweep[1].series)) faults.push('series differ between posers');
        say(names[9], faults.length === 0, probeDetail(faults.length === 0, faults, `breath at ${fps} fps, period=${period}: ${JSON.stringify(sweep)}; mismatched wrap time and first hash rejected`), 'the exact wrap is a separate observation bound to the emitted first and wrap PNGs');
        say(names[10], gateFaults.length === 0, probeDetail(gateFaults.length === 0, gateFaults, 'both posers select loop 1 using its measured pixel count with cap 4; check refuses the warm take; 0,0 exits 2 with five measured rows; plants reporting the cap as the winner or returning exit 0 for an unmet bar are red'), 'the caller owns the bar and first satisfaction settles the search');
      }
      {
        const out = join(work, 'seam-no-physics-out');
        const rendered = noPhysicsBuild === undefined ? null : runCli(['render', '--candidate', noPhysicsBuild, '--max', '64', '--out', out, '--loop-seam-bar', '0,0', '--loop-seam-cap', '4']);
        const reports = rendered?.status === 0 ? files(out).filter((file) => file.endsWith('/loop-seam.json')).map((file) => JSON.parse(readFileSync(join(out, file), 'utf8')) as { warmup: number; status: string; differingPixels: number; maxChannelDelta: number; series: unknown[] }) : [];
        const unjudgedOut = join(work, 'seam-no-physics-unjudged');
        const unjudged = noPhysicsBuild === undefined ? null : runCli(['render', '--candidate', noPhysicsBuild, '--max', '64', '--out', unjudgedOut, '--loop-seam']);
        const observation = unjudged?.status === 0 ? JSON.parse(readFileSync(join(unjudgedOut, 'loop', 'loop-seam.json'), 'utf8')) as typeof reports[number] : null;
        const refused = noPhysicsBuild === undefined ? null : runCli(['render', '--candidate', noPhysicsBuild, '--out', out, '--preroll', '1']);
        const atRest = (r: typeof reports[number]): boolean => r.warmup === 0 && r.status === 'met' && r.differingPixels === 0 && r.series.length === 1;
        const ok = reports.length > 0 && reports.every(atRest) && !atRest({ ...reports[0], warmup: 1 }) &&
          observation?.status === 'unjudged' && bits(observation.series) === bits([{ warmup: 0, differingPixels: 0, maxChannelDelta: 0 }]) &&
          refused?.status === 2 && refused.stderr.includes('declares no physics constraint');
        say(names[11], ok, `judged=${rendered?.status}, unjudged=${unjudged?.status}, explicit preroll=${refused?.status}, judged series=${JSON.stringify(reports.map((row) => row.series))}, unjudged series=${JSON.stringify(observation?.series)}`, 'a no-physics candidate has no carried physics to warm');
      }
      {
        const fps = 13;
        const setDir = frameSetDir('breath', fps);
        const period = core().animations.find((animation) => animation.name === 'breath')?.duration ?? NaN;
        const ordinary = join(work, 'seam-ordinary');
        const optedIn = join(work, 'seam-opted-in');
        const args = ['render', '--candidate', probe.outDir, '--animation', 'breath', '--fps', String(fps), '--max', '64'];
        const baseline = ['frames.json', `${setDir}/contact.png`, ...Array.from({ length: Math.round(period * fps) + 1 }, (_, index) => `${setDir}/f${String(index).padStart(4, '0')}.png`)].sort();
        const matchesOrigin = (inventory: string[]): boolean => bits(inventory.toSorted()) === bits(baseline);
        const regular = runCli([...args, '--out', ordinary]);
        const observed = runCli([...args, '--out', optedIn, '--loop-seam']);
        const fromDisk = regular.status === 0 ? files(ordinary) : [];
        const receipt = regular.status === 0 ? JSON.parse(readFileSync(join(ordinary, RENDER_RUN_FILE), 'utf8')) as { outputs: { path: string }[] } : null;
        const extra = [`${setDir}/loop-seam.json`, `${setDir}/loop-wrap.png`];
        const sameTake = matchesOrigin(fromDisk) && observed.status === 0 && bits(files(optedIn)) === bits([...baseline, ...extra].sort()) &&
          baseline.every((path) => readFileSync(join(ordinary, path)).equals(readFileSync(join(optedIn, path))));
        if (sameTake) copyFileSync(join(optedIn, extra[0]), join(ordinary, extra[0]));
        const ok = sameTake && receipt !== null && matchesOrigin(receipt.outputs.map((row) => row.path)) && !matchesOrigin(files(ordinary));
        say(names[12], ok, `ordinary exit=${regular.status}, opt-in exit=${observed.status}, ${fromDisk.length} ordinary outputs, same take=${sameTake}; an unasked report fails the origin/main inventory reader`, 'the consumer explicitly requests a loop observation');
      }
      {
        const path = join(work, 'seam-still.json');
        writeFileSync(path, JSON.stringify({ ...JSON.parse(skeletonText) as Record<string, unknown>, animations: { still: {} } }));
        const out = join(work, 'seam-still');
        const result = runCli(['render', '--candidate', path, '--atlas', join(probe.outDir, 'skeleton.atlas'), '--animation', 'still', '--poser', 'spine', '--max', '64', '--loop-seam', '--out', out]);
        const report = result.status === 0 ? JSON.parse(readFileSync(join(out, 'still', 'loop-seam.json'), 'utf8')) as { period: number; code: string; status: string; wrap?: unknown } : null;
        const skipped = (row: NonNullable<typeof report>): boolean => row.period === 0 && row.status === 'skip' && row.code === 'LOOP_SEAM_UNAVAILABLE' && row.wrap === undefined;
        const ok = report !== null && skipped(report) && !skipped({ ...report, status: 'unjudged' }) &&
          /LOOP_SEAM_UNAVAILABLE.*SKIP/.test(result.stdout) && !existsSync(join(out, 'still', 'loop-wrap.png'));
        say(names[13], ok, `exit=${result.status}, report=${JSON.stringify(report)}, stderr=${result.stderr.trim()}`, 'an animation of period zero cannot supply a wrap observation');
      }
      // PRE07's reading, on one pair of posers — the unplanted pair, or the planted core against itself (PRE09).
      const landing = (posers: Array<[string, () => Poser]>): { probes: string[]; rows: string[]; compared: number } => {
        const probes: string[] = [];
        const rows: string[] = [];
        let compared = 0;
        for (const c of CASES) {
          const duration = core().animations.find((a) => a.name === c.name)?.duration ?? Number.NaN;
          const count = Math.round(duration * c.fps);
          const delta = count / c.fps - duration;
          if (!(c.short ? delta > 0 : delta < 0)) {
            probes.push(`"${c.name}" at ${c.fps} fps: ${duration}s is ${(duration * c.fps).toFixed(9)} frames, not just ${c.short ? 'short of' : 'past'} a whole ${count} — this case cannot see the landing it is for`);
            continue;
          }
          for (const n of LOOPS) {
            // The bound, per spring: what one more lead of the physics clock moves it by over the same loop, read on the core.
            const base = plainLoop(core(), c.name, c.fps, n, count);
            const ahead = plainLoop(core(lead2), c.name, c.fps, n, count);
            const bound = new Map(springs.map((bone) => {
              let tip = 0;
              let turn = 0;
              for (let i = 0; i <= count; i++) {
                const d = apart(base[i], ahead[i], bone);
                tip = Math.max(tip, d.tip);
                turn = Math.max(turn, d.turn);
              }
              return [bone, { tip, turn }];
            }));
            for (const [bone, b] of bound) if (!(b.tip > 0) || !(b.turn > 0)) probes.push(`"${c.name}" at ${c.fps} fps, ${n} loop(s): one more lead moved spring "${bone}" by ${b.tip} and ${b.turn}°, so the bound measures nothing`);
            let worst = { bone: '', ratio: 0, tip: 0, bound: 0 };
            for (const [label, make] of posers) {
              const plain = plainLoop(make(), c.name, c.fps, n, count);
              const warm = recorded(make(), c.name, c.fps, n);
              compared++;
              if (warm.length !== count + 1 || plain.length !== count + 1) {
                probes.push(`"${c.name}" at ${c.fps} fps, ${n} loop(s) on ${label}: ${warm.length} frame(s) recorded and ${plain.length} walked, not ${count + 1}`);
                continue;
              }
              const keyedAt = warm.findIndex((f, i) => bits(f.filter((b) => keyed.includes(b.name))) !== bits(plain[i].filter((b) => keyed.includes(b.name))));
              if (keyedAt !== -1) probes.push(`"${c.name}" at ${c.fps} fps, ${n} loop(s) on ${label}: frame ${keyedAt}'s keyed bones [${keyed.join(', ')}] are not the plain walk's to the bit, so a stepped key sits within the re-phase of a frame and the springs' inputs differ`);
              for (const bone of springs) {
                const b = bound.get(bone) ?? { tip: 0, turn: 0 };
                let far = { at: -1, tip: 0, turn: 0 };
                for (let i = 0; i <= count; i++) {
                  const d = apart(warm[i], plain[i], bone);
                  if (d.tip > far.tip || d.turn > far.turn) far = { at: i, tip: Math.max(far.tip, d.tip), turn: Math.max(far.turn, d.turn) };
                }
                if (!(far.tip <= b.tip) || !(far.turn <= b.turn)) {
                  probes.push(`"${c.name}" at ${c.fps} fps, --preroll ${n} on ${label}: spring "${bone}" is ${far.tip.toExponential(3)} from loop ${n + 1} of the plain looping walk and ${far.turn.toExponential(3)}° (frame ${far.at}), past what one more lead of the clock moves it, ${b.tip.toExponential(3)} and ${b.turn.toExponential(3)}°`);
                }
                const ratio = Math.max(far.tip / b.tip, far.turn / b.turn);
                if (ratio >= worst.ratio) worst = { bone, ratio, tip: far.tip, bound: b.tip };
              }
            }
            rows.push(`"${c.name}" ${c.fps} fps --preroll ${n} (${count} frames ${c.short ? 'short' : 'past'} by ${Math.abs(delta).toExponential(2)} s): worst "${worst.bone}" ${worst.tip.toExponential(2)} against one lead's ${worst.bound.toExponential(2)} (${worst.ratio.toExponential(1)} of it)`);
          }
        }
        return { probes, rows, compared };
      };

      // --- PRE07: the loop recorded is loop n + 1 of the plain looping walk -----------------------------------------
      {
        const { probes, rows, compared } = landing([['core', () => core()], ['spine-core', spine]]);
        // Where the duration is exactly `count / fps` the clock steps are the track's own, so an exact loop's pre-roll is
        // the walk it was; and over the probe's own two durations the step onto the wrap is the one that parts.
        let exact = 0;
        let parted = 0;
        for (const fps of [7, 12, 24, 30, 60]) {
          for (const count of [1, 6, 24, 36, 60, 90]) {
            for (const n of [1, 2, 3, 10]) {
              const d = Math.fround(count / fps);
              const { times, clock, first } = prerollTimes(d, fps, n);
              if (d !== count / fps) {
                if (clock[first - 1] !== times[first] - times[first - 1]) parted++;
                continue;
              }
              exact++;
              const moved = clock.findIndex((c, k) => c !== times[k + 1] - times[k]);
              if (moved !== -1) probes.push(`${d}s at ${fps} fps, --preroll ${n}: a duration of exactly ${count} frames moves its physics clock off the track at step ${moved}`);
            }
          }
        }
        if (exact === 0 || parted === 0) probes.push(`the sweep found ${exact} exact and ${parted} parted landing(s), so it cannot tell the two apart`);
        rows.push(`over ${exact} (duration, fps, pre-roll) triple(s) whose duration is exactly a whole number of frames, every physics clock step is the track's own; ${parted} landing(s) of the others part from it`);
        // A reading, not a bar: on the eased idle the re-phase n · δ moves the keyed bones, and the springs answer it.
        const reading: string[] = [];
        const duration = core().animations.find((a) => a.name === 'breath')?.duration ?? Number.NaN;
        const count = Math.round(duration * FPS);
        for (const n of LOOPS) {
          const plain = plainLoop(core(), 'breath', FPS, n, count);
          const warm = recorded(core(), 'breath', FPS, n);
          let tip = 0;
          for (let i = 0; i <= count && i < warm.length; i++) for (const bone of springs) tip = Math.max(tip, apart(warm[i], plain[i], bone).tip);
          reading.push(`${tip.toExponential(3)} at --preroll ${n}`);
        }
        const ok = probes.length === 0;
        say(
          names[6],
          ok,
          probeDetail(ok, probes.slice(0, 12), `${compared} comparison(s) of ${springs.length} spring(s) on the core and spine-core, every keyed bone the plain walk's to the bit: ${rows.join('; ')} — the bound per spring is the plain walk against itself with its physics clock one more PHYSICS_CLOCK_LEAD (${PHYSICS_CLOCK_LEAD}) ahead; on the eased "breath" (a reading) the springs sit ${reading.join(' and ')} off the plain walk, the re-phase onto the wrap`),
          LANDING,
        );
      }

      // --- PRE08: the loop recorded closes its physics seam ---------------------------------------------------------
      // Per spring: frame 0 against the last frame, tip and rotation, within that spring's own largest step between two
      // adjacent frames — after ten loops, where the plain walk's own loop closes (read beside it, or the bar is moot).
      {
        const probes: string[] = [];
        const rows: string[] = [];
        const N = 10;
        const seam = (loop: Snap[]): { bone: string; ratio: number }[] =>
          springs.map((bone) => {
            let tipStep = 0;
            let turnStep = 0;
            for (let i = 1; i < loop.length; i++) {
              const d = apart(loop[i - 1], loop[i], bone);
              tipStep = Math.max(tipStep, d.tip);
              turnStep = Math.max(turnStep, d.turn);
            }
            const d = apart(loop[0], loop[loop.length - 1], bone);
            return { bone, ratio: Math.max(d.tip / tipStep, d.turn / turnStep) };
          });
        const worstOf = (s: { bone: string; ratio: number }[]): { bone: string; ratio: number } => s.reduce((a, b) => (b.ratio > a.ratio || Number.isNaN(b.ratio) ? b : a));
        let shortOpen = 0;
        let sets = 0;
        for (const [name, fps] of [['breath', FPS], ['breath', 30], ['step', FPS], ['step', 30], ['step_over', 30]] as const) {
          sets++;
          const duration = core().animations.find((a) => a.name === name)?.duration ?? Number.NaN;
          const count = Math.round(duration * fps);
          const settled = worstOf(seam(plainLoop(core(), name, fps, N, count)));
          if (!(settled.ratio <= 1)) probes.push(`"${name}" at ${fps} fps: the plain walk's own loop ${N + 1} is open at "${settled.bone}" (${settled.ratio.toFixed(4)} of its step), so it has not settled and the seam cannot be read`);
          for (const [label, make] of [['core', () => core()], ['spine-core', spine]] as const) {
            const w = worstOf(seam(recorded(make(), name, fps, N)));
            if (!(w.ratio <= 1)) probes.push(`"${name}" at ${fps} fps, --preroll ${N} on ${label}: spring "${w.bone}" ends ${w.ratio.toFixed(4)} of its largest in-loop step from where it started`);
            if (label === 'core') rows.push(`"${name}" ${fps} fps: worst "${w.bone}" ${w.ratio.toFixed(4)} of its step (plain walk ${settled.ratio.toFixed(4)})`);
          }
          const planted = worstOf(seam(recorded(core(shortLanding), name, fps, N)));
          if (planted.ratio > 1) shortOpen++;
          rows.push(`short landing planted: "${planted.bone}" ${planted.ratio.toFixed(4)}`);
        }
        if (shortOpen === 0) probes.push(`the short landing planted on the core closed every seam of ${sets}, so this reading cannot see the landing knock a settled cycle off`);
        const ok = probes.length === 0;
        say(
          names[7],
          ok,
          probeDetail(ok, probes.slice(0, 12), `${sets} set(s) after ${N} loops, on the core and spine-core: ${rows.join('; ')} — the short landing planted on the core opens ${shortOpen} of ${sets}`),
          LANDING,
        );
      }

      // --- PRE09: the short landing restored on the core is red in PRE07's reading, by name -------------------------
      {
        const probes: string[] = [];
        const planted = landing([['the core with the short landing planted', () => core(shortLanding)]]);
        const cases = CASES.length * LOOPS.length;
        const red = planted.probes.filter((p) => / spring "/.test(p));
        const redCases = new Set(red.map((p) => p.slice(0, p.indexOf(' on '))));
        if (redCases.size !== cases) probes.push(`${redCases.size} of ${cases} (case, pre-roll) pair(s) red with the short landing planted, so PRE07 cannot see it on the rest: ${planted.rows.join('; ')}`);
        const ok = probes.length === 0;
        say(
          names[8],
          ok,
          probeDetail(ok, probes.slice(0, 12), `the physics clock moved by every step's own length, the step onto the wrap included, planted on the core: PRE07's reading red on ${redCases.size} of ${cases} (case, pre-roll) pair(s) by name, e.g. ${red[0] ?? 'none'}`),
          LANDING,
        );
      }
    }
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
  return bad;
}

/** The bones a Spine 4.3 skeleton's physics constraints drive, in declaration order, off its JSON. */
function physicsBonesOf(skeletonText: string): string[] {
  const json = JSON.parse(skeletonText) as { constraints?: Array<{ type?: string; bone?: string }> };
  const bones: string[] = [];
  for (const c of json.constraints ?? []) if (c.type === 'physics' && typeof c.bone === 'string' && !bones.includes(c.bone)) bones.push(c.bone);
  return bones;
}

export { runRenderPrerollSuite };
