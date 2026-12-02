import { samplingOf, exactDecimal, landingRates, maxSideOf } from '../../gallery/loop_seam.ts';
import { harnessTemp } from '../support/harness-temp.ts';
import { buildSpringLoopProbe } from '../support/physics-render-probes.ts';
import { probeDetail, reportCase } from '../support/report.ts';
import { ROOT } from '../support/root.ts';
import { stepPhysics, physicsState } from '../../src/core/constraints_physics.ts';
import { readModel } from '../../src/core/index.ts';
import { poseRawAnimationEach } from '../../src/core/raw.ts';
import { MODEL_DOCUMENT_FILE } from '../../src/model.ts';
import { noSkinView, physicsClockStep, PHYSICS_CLOCK_LEAD, type CoreRawWalk, corePoser } from '../../src/render_core.ts';
import { type Poser, loadPosable, spinePoser, viewportFor, PROTOCOL_FPS } from '../../src/render.ts';
import { mkdtempSync, readFileSync, rmSync, existsSync, readdirSync } from 'node:fs';
import { join, resolve, basename } from 'node:path';

function physicsClockCases(say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  const RATES = [12, 20, 24, 30, 60];
  const lead = 4;
  const period = 4;
  const springs = ['c0', 'c1'];
  const dir = mkdtempSync(join(harnessTemp(), 'rigc-physics-clock-'));
  try {
    const probe = buildSpringLoopProbe(dir, lead, period);
    if ('why' in probe) {
      say('LS05_EVERY_RENDER_FRAME_TAKES_THE_PHYSICS_STEPS_EXACT_ARITHMETIC_GIVES_AND_THE_FRAME_CLOCK_IS_RED_ON_THE_TIES', false, probe.why, 'issue #1380');
      say('LS06_A_LOOPING_SPRING_RENDERS_CONTINUOUS_IN_ITS_CLOCK_AND_CLOSES_AND_THE_FRAME_CLOCK_IS_RED_BY_FRAME_AND_BONE', false, probe.why, 'issue #1380');
      return;
    }
    const out = probe.out;
    const modelText = readFileSync(join(out, MODEL_DOCUMENT_FILE), 'utf8');
    const atlasText = readFileSync(join(out, 'skeleton.atlas'), 'utf8');
    const doc = noSkinView(readModel(modelText, MODEL_DOCUMENT_FILE));

    // --- LS05: the mechanism, read off each constraint's own state ---
    // Per frame `i` and constraint, the whole steps the update took against floor(i·f/F) − floor((i−1)·f/F), f the
    // constraint's fps and F the frame rate — what exact arithmetic takes. `clock` undefined is the old schedule.
    const misSteps = (fps: number, clock: ((dt: number) => number) | undefined): { updates: number; wrong: string[] } => {
      let frame = 0;
      let updates = 0;
      const wrong: string[] = [];
      const count = Math.round((lead + period) * fps);
      const recorder = (...args: Parameters<typeof stepPhysics>): boolean => {
        const [r, , , ctx] = args;
        const s = physicsState(ctx, r.name);
        const owed = s.remaining + Math.max(ctx.time - s.lastTime, 0);
        const moved = stepPhysics(...args);
        if (ctx.phase === 'update' && frame >= 1) {
          const f = Math.round(1 / r.step);
          const taken = Math.round((owed - s.remaining) / r.step);
          const exact = Math.floor((frame * f) / fps) - Math.floor(((frame - 1) * f) / fps);
          updates++;
          if (taken !== exact) wrong.push(`${r.name} (bone ${r.bone}) at frame ${frame} took ${taken} step(s) where exact arithmetic takes ${exact}`);
        }
        return moved;
      };
      poseRawAnimationEach(doc, 'loop', new Array<number>(count).fill(1 / fps), { physicsStep: recorder }, 'animation', (_pose, i) => { frame = i + 1; }, clock);
      return { updates, wrong };
    };
    const mechanism: string[] = [];
    const planted: string[] = [];
    let updates = 0;
    for (const fps of RATES) {
      const render = misSteps(fps, physicsClockStep);
      updates += render.updates;
      if (render.updates === 0) mechanism.push(`${fps} fps: no physics update was read`);
      mechanism.push(...render.wrong.slice(0, 2).map((w) => `${fps} fps: ${w}`));
      const old = misSteps(fps, undefined);
      planted.push(old.wrong.length === 0 ? `${fps} fps: NOTHING — the frame clock read no tie` : `${fps} fps: ${old.wrong.length} update(s), first ${old.wrong[0]}`);
    }
    const plantSilent = planted.filter((p) => p.includes('NOTHING'));
    const mechanismHeld = mechanism.length === 0 && plantSilent.length === 0;
    say(
      'LS05_EVERY_RENDER_FRAME_TAKES_THE_PHYSICS_STEPS_EXACT_ARITHMETIC_GIVES_AND_THE_FRAME_CLOCK_IS_RED_ON_THE_TIES',
      mechanismHeld,
      probeDetail(
        mechanismHeld,
        [...mechanism, ...plantSilent.map((p) => `the planted frame clock at ${p}`)],
        `${updates} constraint update(s) of the spring probe at ${RATES.join(', ')} fps through the render's clock (PHYSICS_CLOCK_LEAD ${PHYSICS_CLOCK_LEAD}): every one took the whole steps exact arithmetic takes. ` +
          `The physics clock moved by the frame step itself — the schedule before issue #1380 — is red at every rate:\n          ${planted.join('\n          ')}`,
      ),
      'issue #1380: a frame lasting a whole number of physics steps leaves zero time in exact arithmetic and a few ulps either side of it in doubles, so which ' +
        'way a frame falls is rounding, and the spring is drawn a frame late or on time by it — a jump on one frame, and a loop whose two ends sit in different ' +
        'regimes. This reads the constraint\'s own step count, which is the mechanism and not a symptom of it, so it holds on any rig and at any rate',
    );

    // --- LS06: the observable, through both render posers ---
    // A bone's reading is its origin and a point 60 units (one link) out along its x axis. The tolerance is per rate and
    // bone: 1e-3 of the median frame step of that point over the walk. A tie moves a spring by a frame of its own
    // deflection — the worst spring reading per rate on this probe moved 0.63 to 3.1 units against medians of 0.2 to 2.3 — and the render's own
    // residuals under the nudge and across the seam stayed under 1.3e-6 — so the line sits orders from both.
    type Reading = Map<string, [number, number, number, number]>;
    const walkLeading = (gain: number): CoreRawWalk => (d, animation, steps, plant, visit) => poseRawAnimationEach(d, animation, steps, plant, 'animation', visit, (dt) => dt + dt * gain);
    const poseWith = (poser: Poser, fps: number): Reading[] => {
      const frames: Reading[] = [];
      poser.animation('loop', undefined, fps, Math.round((lead + period) * fps), (_i, posed) => {
        frames.push(new Map(posed.bones().map((b) => [b.name, [b.worldX, b.worldY, b.worldX + 60 * b.a, b.worldY + 60 * b.c]])));
      });
      return frames;
    };
    const apart = (p: readonly number[], q: readonly number[]): number => Math.max(Math.hypot(p[0] - q[0], p[1] - q[1]), Math.hypot(p[2] - q[2], p[3] - q[3]));
    const spineData = loadPosable(join(out, 'skeleton.json'), join(out, 'skeleton.atlas'), out).data;
    const core = (walk?: CoreRawWalk): Poser => corePoser(modelText, atlasText, undefined, undefined, undefined, walk === undefined ? {} : { walk });
    const observed: string[] = [];
    const redByFrame: string[] = [];
    const seamRed: number[] = [];
    let worstContinuity = 0;
    let worstSeam = 0;
    let worstKeyedSeam = 0;
    let frames = 0;
    for (const fps of RATES) {
      const render = poseWith(core(), fps);
      const spine = poseWith(spinePoser(spineData), fps);
      const nudged = poseWith(core(walkLeading(2 * PHYSICS_CLOCK_LEAD)), fps);
      const old = poseWith(core(walkLeading(0)), fps);
      const oldNudged = poseWith(core(walkLeading(PHYSICS_CLOCK_LEAD)), fps);
      frames += render.length;
      const at0 = Math.round(lead * fps);
      const at1 = Math.round((lead + period) * fps);
      render.forEach((reading, i) => {
        for (const [name, value] of reading) {
          const theirs = spine[i]?.get(name);
          if (theirs === undefined || theirs.some((v, k) => v !== value[k])) observed.push(`${fps} fps frame ${i} bone "${name}": the core poser and spine-core differ`);
        }
      });
      worstKeyedSeam = Math.max(worstKeyedSeam, apart(render[at0].get('swing') ?? [], render[at1].get('swing') ?? []));
      let worstRed = { d: 0, text: '' };
      let overTolerance = 0;
      for (const bone of springs) {
        const steps = render.slice(1).map((m, i) => apart(m.get(bone) ?? [], render[i].get(bone) ?? [])).sort((x, y) => x - y);
        const tolerance = 1e-3 * steps[Math.floor(steps.length / 2)];
        render.forEach((m, i) => {
          const d = apart(m.get(bone) ?? [], nudged[i].get(bone) ?? []);
          worstContinuity = Math.max(worstContinuity, d / tolerance);
          if (d > tolerance) observed.push(`${fps} fps frame ${i} bone "${bone}": moved ${d.toExponential(2)} when the clock moved by 2^-30 of a frame (tolerance ${tolerance.toExponential(2)})`);
        });
        const seam = apart(render[at0].get(bone) ?? [], render[at1].get(bone) ?? []);
        worstSeam = Math.max(worstSeam, seam / tolerance);
        if (seam > tolerance) observed.push(`${fps} fps bone "${bone}": loop time 0 (frame ${at0}) and loop time ${period} (frame ${at1}) are ${seam.toExponential(2)} apart (tolerance ${tolerance.toExponential(2)})`);
        old.forEach((m, i) => {
          const d = apart(m.get(bone) ?? [], oldNudged[i].get(bone) ?? []);
          if (d > tolerance) overTolerance++;
          if (d > tolerance && d / tolerance > worstRed.d) worstRed = { d: d / tolerance, text: `frame ${i}, bone "${bone}", ${d.toExponential(2)} against ${tolerance.toExponential(2)}` };
        });
        if (apart(old[at0].get(bone) ?? [], old[at1].get(bone) ?? []) > tolerance && !seamRed.includes(fps)) seamRed.push(fps);
      }
      redByFrame.push(overTolerance === 0 ? `${fps} fps: NOTHING — the frame clock moved no spring by more than its tolerance` : `${fps} fps: ${overTolerance} spring reading(s) over tolerance, the worst ${worstRed.text}`);
    }
    const observedSilent = redByFrame.filter((p) => p.includes('NOTHING'));
    const observedHeld = observed.length === 0 && observedSilent.length === 0;
    say(
      'LS06_A_LOOPING_SPRING_RENDERS_CONTINUOUS_IN_ITS_CLOCK_AND_CLOSES_AND_THE_FRAME_CLOCK_IS_RED_BY_FRAME_AND_BONE',
      observedHeld,
      probeDetail(
        observedHeld,
        [...observed.slice(0, 8), ...observedSilent.map((p) => `the planted frame clock at ${p}`)],
        `${frames} frame(s) of the spring probe at ${RATES.join(', ')} fps through both render posers, identical at tolerance 0; on the springs ${springs.join(' and ')}, ` +
          `moving the physics clock by another 2^-30 of a frame moved no frame by more than ${worstContinuity.toFixed(4)} of its tolerance, and loop time 0 against loop time ${period} ` +
          `came to ${worstSeam.toFixed(4)} of it (the keyed swing bone: ${worstKeyedSeam.toExponential(2)}). ` +
          `The frame clock, planted in the core poser's walk, moves by whole frames under the same nudge — per rate, the worst frame and bone:\n          ${redByFrame.join('\n          ')}\n` +
          `          and leaves the loop open at ${seamRed.length === 0 ? 'no rate' : `${seamRed.join(', ')} fps`}, the rates whose two loop ends it puts in different regimes`,
      ),
      'issue #1380: what the card asks of the render — no jump on a constrained bone and a loop that closes at 12, 20, 24, 30 and 60 fps. The jump is read as a ' +
        'discontinuity in the clock rather than as a frame step k times the median: on this probe the eased keys alone put a frame at 17x its spring\'s median ' +
        'second difference at 60 fps after the fix, while a tie at 24 fps put one at only 1.95x before it, so no k separates them; moving the clock by a ' +
        'quantity far below any frame is the test only a tie fails',
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function runLoopSeamSuite(): number {
  let bad = 0;
  console.log('\n── the loop-seam tool: sampling clause (issue #337) ──');
  const say = (name: string, ok: boolean, detail: string, why: string): void => {
    bad += reportCase(name, ok, detail, why);
  };

  // --- LS01: the four rows of #337's own table ------------------------------
  // Two land and two do not, which is what makes this a control rather than a
  // restatement: a `samplingOf` that returned `lands: true` unconditionally —
  // the assumption the tool shipped with — fails on rows 2 and 4.
  const rows: { animation: string; duration: number; fps: number; lastTime: number; lands: boolean }[] = [
    { animation: 'portrait/idle', duration: 3.2, fps: 25, lastTime: 3.2, lands: true },
    { animation: 'portrait/idle', duration: 3.2, fps: 12, lastTime: 38 / 12, lands: false },
    { animation: 'portrait/turn', duration: 2.2, fps: 25, lastTime: 2.2, lands: true },
    { animation: 'portrait/gaze', duration: 1.5, fps: 25, lastTime: 1.52, lands: false },
  ];
  const wrong = rows.filter((row) => {
    const got = samplingOf(row.duration, row.fps);
    return got.lands !== row.lands || Math.abs(got.lastTime - row.lastTime) > 1e-9;
  });
  say(
    'LS01_THE_LAST_SAMPLE_IS_AT_THE_DURATION_ONLY_WHEN_THE_PRODUCT_IS_WHOLE',
    wrong.length === 0 && rows.filter((r) => r.lands).length === 2,
    `${rows.length} row(s) of issue #337's table: ${wrong.length} disagree with samplingOf` +
      (wrong.length === 0 ? '' : ` (${wrong.map((r) => `${r.animation}@${r.fps}`).join(', ')})`),
    'the tool asserted this unconditionally in its own header, and the assertion is conditional. Two rows land ' +
      'and two do not, so an unconditional answer of either kind fails half the table',
  );

  // --- LS02: the refusal names rates, and names them exactly ----------------
  // Through the decimal's own digits rather than the double: `3.2` is not
  // representable, so `3.2 * 15 === 48` is a fact about IEEE rounding. In lowest
  // terms `d = n / q` makes the landing rates structural — the multiples of `q`.
  const reduced = exactDecimal('3.2');
  const wave = landingRates('2.4', 12);
  const gaze = landingRates('1.5', 25);
  const whole = landingRates('4', 12);
  say(
    'LS02_THE_RATES_THAT_LAND_ARE_THE_MULTIPLES_OF_THE_REDUCED_DENOMINATOR',
    reduced?.numerator === 16 &&
      reduced?.denominator === 5 &&
      wave?.every === 5 &&
      wave?.nextAtOrAbove === 15 &&
      gaze?.every === 2 &&
      gaze?.nextAtOrAbove === 26 &&
      whole?.every === 1 &&
      samplingOf(2.4, 15).lands &&
      samplingOf(1.5, 26).lands,
    // ⚠️ `RD02`'s line rather than `probeDetail` (issue #498). Two of the nine
    // terms went unread and both are `samplingOf(…).lands` — booleans with no
    // figures to compare, and the seven readings already on the line are
    // correct, so a list would rewrite seven right branches to repair two.
    // Planted with `samplingOf` summing where it subtracts, the old line
    // printed every figure above and was TRUE in all of them: the two readings
    // that fell were simply not on it, which is `CUR01`'s silence and not a
    // false sentence.
    `3.2 reduces to ${reduced?.numerator}/${reduced?.denominator}; 2.4 lands on multiples of ${wave?.every} ` +
      `(first at or above 12 fps: ${wave?.nextAtOrAbove}), 1.5 on multiples of ${gaze?.every} ` +
      // ⚠️ `on every integer rate` was printed whatever the multiple in its own
      // parentheses said (issue #638) — the operand refuting the clause four
      // words after it, which was `PS58`'s shape (that case retired with #796).
      `(first at or above 25 fps: ${gaze?.nextAtOrAbove}), 4 on ` +
      `${whole?.every === 1 ? 'every integer rate' : `multiples of ${String(whole?.every)} and NOT every integer rate`} ` +
      `(${whole?.every}); ` +
      `samplingOf lands=${String(samplingOf(2.4, 15).lands)} at 2.4/15 and lands=${String(samplingOf(1.5, 26).lands)} at 1.5/26`,
    'a refusal that only said "this rate does not work" would leave the reader searching. The two rates it ' +
      'names here are the ones the gallery now measures `wave` and `gaze` at, and samplingOf confirms both land',
  );

  // --- LS04: the scale the report names is derivable from the frames ---------
  // `loop_seam.ts` says which `--max` a set was rendered at so a reading is
  // never quoted without its scale (issue #336), and it derives that from the
  // frames rather than from a flag record — there is none to read. What makes
  // the derivation exact is `viewportFor`'s own convention: the scale is chosen
  // so the LONG world side maps to `maxSide`, and rounding that side returns
  // `maxSide` itself. A framing that fitted the box INSIDE the square instead
  // would leave both sides short and this line would start lying quietly.
  const boxes: Array<[number, number, number, number]> = [
    [-35.2, -35.2, 675.2, 915.2], // gallery/portrait's own box, wider than tall in y
    [0, 0, 1000, 10], // extreme landscape
    [0, 0, 10, 1000], // extreme portrait
    [-7.5, 3.25, 7.5, 18.25], // square, and off the origin
  ];
  const sides = [16, 288, 640, 1782];
  const offBy: string[] = [];
  for (const [minX, minY, maxX, maxY] of boxes) {
    for (const side of sides) {
      const v = viewportFor(minX, minY, maxX, maxY, side);
      if (maxSideOf(v.width, v.height) !== side) {
        offBy.push(`${maxX - minX}x${maxY - minY} at --max ${side} drew ${v.width}x${v.height}`);
      }
    }
  }
  say(
    'LS04_THE_LONG_PIXEL_SIDE_OF_A_FRAME_SET_IS_THE_MAX_IT_WAS_RENDERED_AT',
    offBy.length === 0,
    `${boxes.length} world box(es) x ${sides.length} scale(s): ${offBy.length} whose long pixel side is not the ` +
      `--max asked for` + (offBy.length === 0 ? '' : ` (${offBy.join('; ')})`),
    'a seam reading is scale-relative and the report has to name the scale, so it reads the --max back off the ' +
      'frames. That is only honest while the framing convention holds — the extreme landscape and portrait boxes ' +
      'are where a fit-inside convention would differ from a long-side one',
  );

  // --- LS05–LS06: a render's physics clock and a looping spring (issue #1380) ---
  physicsClockCases(say);

  // --- LS03: every invocation the gallery ships is one the tool will take ----
  // The case that would have caught #337. A README's own pixel figures are its
  // to own; whether the command it hands a stranger is a measurement at all is
  // not, because the answer is arithmetic that lives here.
  const galleryRoot = resolve(ROOT, 'gallery');
  if (!existsSync(galleryRoot)) {
    console.log('  INFO  no gallery/ directory, so no shipped invocation was checked in this run.');
    return bad;
  }
  const examples = readdirSync(galleryRoot)
    .filter((name) => existsSync(join(galleryRoot, name, 'README.md')) && existsSync(join(galleryRoot, name, 'motion.json')))
    .sort();
  const invocations: { where: string; set: string; fps: number; stated: string | undefined; declared: number | null }[] =
    [];
  for (const example of examples) {
    const readme = join(galleryRoot, example, 'README.md');
    const motion: unknown = JSON.parse(readFileSync(join(galleryRoot, example, 'motion.json'), 'utf8'));
    const declaredOf = (name: string): number | null => {
      const table = (motion as { animations?: Record<string, { duration?: unknown }> }).animations;
      const duration = table?.[name]?.duration;
      return typeof duration === 'number' ? duration : null;
    };
    const text = readFileSync(readme, 'utf8');
    // `--duration` may be spelled either way, and a placeholder line in the
    // index (`<animation>`) is documentation rather than an invocation.
    const pattern = /bun gallery\/loop_seam\.ts\s+(\S+)(?:\s+--duration[= ]+(\S+))?/g;
    for (let m = pattern.exec(text); m !== null; m = pattern.exec(text)) {
      if (m[1].includes('<')) continue;
      const set = basename(m[1]);
      const at = set.indexOf('@');
      const animation = at === -1 ? set : set.slice(0, at);
      const rate = at === -1 ? PROTOCOL_FPS : Number(set.slice(at + 1).replace(/fps$/, ''));
      invocations.push({
        where: `${example}/README.md`,
        set,
        fps: rate,
        stated: m[2],
        declared: declaredOf(animation),
      });
    }
  }
  const faults = invocations.flatMap((inv) => {
    if (inv.declared === null) return [`${inv.where}: ${inv.set} names no animation this example's motion.json declares`];
    if (inv.stated === undefined) return [`${inv.where}: ${inv.set} passes no --duration, so its reading is unverified`];
    if (Math.abs(Number(inv.stated) - inv.declared) > 1e-9) {
      return [`${inv.where}: ${inv.set} states --duration ${inv.stated}, but motion.json declares ${inv.declared}`];
    }
    if (!samplingOf(inv.declared, inv.fps).lands) {
      const rates = landingRates(inv.stated, inv.fps);
      return [
        `${inv.where}: ${inv.set} is ${inv.declared}s at ${inv.fps} fps, and ${inv.declared} x ${inv.fps} = ` +
          `${inv.declared * inv.fps} is not whole, so its last frame is not the wrap point — render it at ` +
          `${rates ? rates.nextAtOrAbove : 'a rate that lands'} fps instead`,
      ];
    }
    return [];
  });
  say(
    'LS03_EVERY_SHIPPED_LOOP_SEAM_INVOCATION_IS_A_MEASUREMENT_THE_TOOL_WILL_TAKE',
    faults.length === 0 && invocations.length > 0,
    `${invocations.length} invocation(s) across ${examples.length} example README(s): ${faults.length} the tool ` +
      `would refuse or take unverified` + (faults.length === 0 ? '' : `\n          ${faults.join('\n          ')}`),
    'red-first: on the READMEs as they shipped this counted 5 invocations and faulted all 5 — none passed a ' +
      'duration at all — and one of them (portrait/gaze@25fps, 1.5s at 25 fps) was at a rate that does not ' +
      'land, so its published 0 / 255 was luck. The invocation count is the positive control: a scan that ' +
      'matched nothing would pass this while checking nothing',
  );
  return bad;
}

export { runLoopSeamSuite };
