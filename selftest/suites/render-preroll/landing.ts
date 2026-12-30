import { prerollFixture } from '../../../fixtures/public.ts';
import { probeDetail } from '../../support/report.ts';
import { runCli } from '../../support/run-cli.ts';
import { RENDER_RUN_FILE } from '../../../src/cli/run_stamp.ts';
import { MODEL_DOCUMENT_FILE } from '../../../src/model.ts';
import { type CoreRawWalk, corePoser, CORE_RAW_WALK, physicsClockStep, PHYSICS_CLOCK_LEAD } from '../../../src/render_core.ts';
import { frameSetDir, prerollTimes } from '../../../src/render_shared.ts';
import { type Poser, spinePoser, type FramesSidecar, type Frame, sampleAnimation } from '../../../src/render.ts';
import { decodePng } from '../../../tools/plate.ts';
import { loadOracleData } from '../../../tools/pose_oracle.ts';
import { createHash } from 'node:crypto';
import { readFileSync, existsSync, writeFileSync, copyFileSync } from 'node:fs';
import { join } from 'node:path';
import { type Say, names, LANDING, FPS, bits, files, physicsBonesOf } from './shared.ts';

export function runLandingControls(say: Say, work: string, noPhysicsBuild: string | undefined): void {
  // --- PRE07–PRE09: the landing on the wrap, on a loop that is no whole number of frames as the posers read it ------
  // The preroll probe (`prerollFixture`): its loops last 8/3 s and 1.6 s as written, which the posers read as the
  // float32 just below and just above a whole number of frames. A pre-roll's loop recorded is held to loop n + 1 of a
  // plain looping walk on the uniform grid — `Poser.animation` with no `times`, `(n + 1) · count` steps of 1/fps.
  {
    const probe = prerollFixture();
    const built = runCli(['build', '--rig', probe.rigPath, '--motion', probe.motionPath, '--images', probe.imagesDir, '--out', probe.outDir]);
    if (built.status !== 0) {
      for (const name of names.slice(6)) say(name, false, `the ${probe.rig} fixture did not build (exit ${String(built.status)}): ${built.stderr.trim().split('\n').slice(-1)[0] ?? ''}`, LANDING);
      return;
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
}
