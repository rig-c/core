import { prerollFixture } from '../../../fixtures/public.ts';
import { harnessTemp } from '../../support/harness-temp.ts';
import { writeProbeRig } from '../../support/probe-rig.ts';
import { probeDetail } from '../../support/report.ts';
import { runCli } from '../../support/run-cli.ts';
import {
  PROTOCOL_FPS,
  type FramesSidecar,
  FRAMES_SIDECAR,
  SHEET_FILE,
  loadCandidate,
  framingViewport,
  throughPoser,
  type Frame,
  renderFrame,
  BACKGROUND,
} from '../../../src/render.ts';
import { readPlate } from '../../../tools/plate.ts';
import { copyFileSync, writeFileSync, existsSync, readFileSync, mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { frameFiles } from './frame-files.ts';

export function runFramesAtCases(say: (name: string, ok: boolean, detail: string, why: string) => void, dirs: ReturnType<typeof writeProbeRig>, build: ReturnType<typeof runCli>): void {
  // --- issue #1831: render --frames-at <i,j,…> ------------------------------
  const framesAtWork = mkdtempSync(join(harnessTemp(), 'rigc-frames-at-'));
  const prerollProbe = prerollFixture();
  try {
    // 1. Build preroll_probe (physics-driven 4-link spring chain, 3 animations:
    //    `step` 33 frames last=32, `step_over` 20 frames last=19, `breath` 33 frames last=32 at 12 fps)
    const prerollOut = join(framesAtWork, 'preroll-spine');
    const prerollBuild = runCli([
      'build',
      '--rig', prerollProbe.rigPath,
      '--motion', prerollProbe.motionPath,
      '--images', prerollProbe.imagesDir,
      '--out', prerollOut,
    ]);

    // R18: Byte identity, full framing box, contact.png omitted, and frames.json sets[].frames
    {
      const probes: string[] = [];
      let summary = 'preroll_probe or slide probe did not build';
      if (build.status !== 0 || prerollBuild.status !== 0) {
        probes.push(`builds exited slide=${String(build.status)} preroll=${String(prerollBuild.status)}`);
      } else {
        // Test on slide (0,12 and unsorted 12,0) across both posers, plus short 2-frame take disambiguation
        for (const [label, poserArgs] of [['core', [] as string[]], ['spine', ['--poser', 'spine']]] as const) {
          const fullDir = join(framesAtWork, `slide-full-${label}`);
          const selDir = join(framesAtWork, `slide-sel-${label}`);
          const revDir = join(framesAtWork, `slide-rev-${label}`);
          const fullRun = runCli(['render', '--candidate', dirs.outDir, '--animation', 'slide', ...poserArgs, '--out', fullDir]);
          const selRun = runCli(['render', '--candidate', dirs.outDir, '--animation', 'slide', '--frames-at', '0,12', ...poserArgs, '--out', selDir]);
          const revRun = runCli(['render', '--candidate', dirs.outDir, '--animation', 'slide', '--frames-at', '12,0', ...poserArgs, '--out', revDir]);
          if (fullRun.status !== 0 || selRun.status !== 0 || revRun.status !== 0) {
            probes.push(`${label}: exits full=${String(fullRun.status)} sel=${String(selRun.status)} rev=${String(revRun.status)}`);
            continue;
          }
          const selFiles = frameFiles(join(selDir, 'slide'));
          if (JSON.stringify(selFiles) !== JSON.stringify(['f0000.png', 'f0012.png'])) {
            probes.push(`${label}: selected directory holds ${JSON.stringify(selFiles)}, expected ["f0000.png","f0012.png"]`);
          }
          if (existsSync(join(selDir, 'slide', SHEET_FILE))) {
            probes.push(`${label}: ${SHEET_FILE} was written under --frames-at`);
          }
          if (selRun.stdout.includes(SHEET_FILE)) {
            probes.push(`${label}: stdout mentioned ${SHEET_FILE} under --frames-at`);
          }
          for (const f of ['f0000.png', 'f0012.png']) {
            const fullBytes = readFileSync(join(fullDir, 'slide', f));
            const selBytes = readFileSync(join(selDir, 'slide', f));
            const revBytes = readFileSync(join(revDir, 'slide', f));
            if (!selBytes.equals(fullBytes)) probes.push(`${label}: ${f} bytes under --frames-at 0,12 differ from full render`);
            if (!revBytes.equals(fullBytes)) probes.push(`${label}: ${f} bytes under --frames-at 12,0 differ from full render`);
          }
          const fullSidecarText = readFileSync(join(fullDir, FRAMES_SIDECAR), 'utf8');
          const selSidecarText = readFileSync(join(selDir, FRAMES_SIDECAR), 'utf8');
          const revSidecarText = readFileSync(join(revDir, FRAMES_SIDECAR), 'utf8');
          if (selSidecarText !== revSidecarText) {
            probes.push(`${label}: --frames-at 12,0 wrote a different frames.json from --frames-at 0,12`);
          }
          const fullSidecar = JSON.parse(fullSidecarText) as FramesSidecar;
          const selSidecar = JSON.parse(selSidecarText) as FramesSidecar;
          if (JSON.stringify(selSidecar.viewport) !== JSON.stringify(fullSidecar.viewport)) {
            probes.push(`${label}: viewport moved under --frames-at: ${JSON.stringify(selSidecar.viewport)} vs ${JSON.stringify(fullSidecar.viewport)}`);
          }
          if ('frames' in fullSidecar.sets[0]) {
            probes.push(`${label}: full render's frames.json carries sets[0].frames`);
          }
          const set0 = selSidecar.sets[0];
          if (
            set0.sampled !== 13 ||
            set0.written !== 2 ||
            set0.duration !== fullSidecar.sets[0].duration ||
            JSON.stringify(set0.frames) !== JSON.stringify([{ index: 0, time: 0 }, { index: 12, time: 1 }])
          ) {
            probes.push(`${label}: sets[0] under --frames-at is ${JSON.stringify(set0)}`);
          }
          // Stripping `frames` and restoring `written = sampled` must reproduce the full render's sidecar byte for byte
          const restored: FramesSidecar = {
            ...selSidecar,
            sets: selSidecar.sets.map(({ frames: _frames, ...rest }) => ({ ...rest, written: rest.sampled })),
          };
          if (`${JSON.stringify(restored, null, 2)}\n` !== fullSidecarText) {
            probes.push(`${label}: stripping sets[].frames and restoring written did not reproduce full frames.json byte for byte`);
          }
        }

        // Short 2-frame take: `--frames-at 0,1` vs full render of a 2-frame take must remain distinguishable in frames.json
        const shortRig = writeProbeRig();
        try {
          const shortMotionPath = join(shortRig.dir, 'short.motion.json');
          writeFileSync(
            shortMotionPath,
            `${JSON.stringify(
              {
                spec: 'rigc-motion/1',
                archetype: 'static_probe',
                cut: 'static_probe',
                easings: {},
                animations: {
                  hop: {
                    duration: 1 / PROTOCOL_FPS,
                    loop: false,
                    tracks: [{ bone: 'block', property: 'translatex', keys: [{ t: 0, v: [0] }, { t: 1 / PROTOCOL_FPS, v: [12] }] }],
                  },
                },
              },
              null,
              2,
            )}\n`,
          );
          const shortBuild = runCli(['build', '--rig', shortRig.rigPath, '--motion', shortMotionPath, '--images', shortRig.dir, '--out', shortRig.outDir]);
          if (shortBuild.status !== 0) {
            probes.push(`short 2-frame probe failed to build (exit ${String(shortBuild.status)})`);
          } else {
            const shortFull = join(framesAtWork, 'short-full');
            const shortSel = join(framesAtWork, 'short-sel');
            const rFull = runCli(['render', '--candidate', shortRig.outDir, '--out', shortFull]);
            const rSel = runCli(['render', '--candidate', shortRig.outDir, '--frames-at', '0,1', '--out', shortSel]);
            if (rFull.status !== 0 || rSel.status !== 0) {
              probes.push(`short 2-frame render exited full=${String(rFull.status)} sel=${String(rSel.status)}`);
            } else {
              const sFull = JSON.parse(readFileSync(join(shortFull, FRAMES_SIDECAR), 'utf8')) as FramesSidecar;
              const sSel = JSON.parse(readFileSync(join(shortSel, FRAMES_SIDECAR), 'utf8')) as FramesSidecar;
              if (sFull.sets[0].frames !== undefined) probes.push('short full render unexpectedly wrote sets[0].frames');
              if (JSON.stringify(sSel.sets[0].frames) !== JSON.stringify([{ index: 0, time: 0 }, { index: 1, time: 1 / PROTOCOL_FPS }])) {
                probes.push(`short --frames-at 0,1 sets[0].frames is ${JSON.stringify(sSel.sets[0].frames)}`);
              }
            }
          }
        } finally {
          rmSync(shortRig.dir, { recursive: true, force: true });
        }

        summary =
          'slide on core and spine: f0000.png and f0012.png byte-identical to the full render, viewport identical, ' +
          'contact.png omitted, sets[0] records sampled=13 written=2 frames=[{index:0,time:0},{index:12,time:1}], ' +
          '--frames-at 12,0 matches 0,12 byte for byte, and a 2-frame take with --frames-at 0,1 is distinguished from an unselected 2-frame take by sets[0].frames';
      }
      const ok = probes.length === 0;
      say(
        'R18_FRAMES_AT_WRITES_ONLY_SELECTED_PNGS_BYTE_IDENTICAL_WITH_FULL_FRAMING_AND_SIDECAR',
        ok,
        probeDetail(ok, probes, summary),
        'issue #1831 bars 1 & 2: a consumer reading endpoints must get the exact full-render PNG bytes and framing box without rasterising intermediate frames or contact.png',
      );
    }

    // R19: Bar 3 — physics-driven probe (`preroll_probe`): full pose schedule steps every frame;
    // planted sparse walk (posing only selected times) goes RED.
    {
      const probes: string[] = [];
      const readings: string[] = [];
      if (prerollBuild.status !== 0) {
        probes.push(`preroll_probe failed to build: ${prerollBuild.stderr.trim()}`);
      } else {
        const skeletonPath = join(prerollOut, 'skeleton.json');
        const atlasPath = join(prerollOut, 'skeleton.atlas');
        const skeletonText = readFileSync(skeletonPath, 'utf8');
        const atlasText = readFileSync(atlasPath, 'utf8');

        for (const [label, forced, poserArgs] of [
          ['core', 'core' as const, [] as string[]],
          ['spine', 'spine' as const, ['--poser', 'spine']],
        ] as const) {
          const fullDir = join(framesAtWork, `preroll-full-${label}`);
          const selDir = join(framesAtWork, `preroll-sel-${label}`);
          // Select 0, 16, 32 on `step` and `breath` (33 frames each, last=32) — run per animation and on `step_over` (0, 10, 19)
          const fullRun = runCli(['render', '--candidate', prerollOut, ...poserArgs, '--out', fullDir]);
          if (fullRun.status !== 0) {
            probes.push(`${label}: full render of preroll_probe exited ${String(fullRun.status)}`);
            continue;
          }
          const fullSidecar = JSON.parse(readFileSync(join(fullDir, FRAMES_SIDECAR), 'utf8')) as FramesSidecar;
          const candidate = loadCandidate(
            { skeletonText, atlasText, atlasDir: prerollOut, label: skeletonPath },
            { skeleton: skeletonPath, atlas: atlasPath },
            forced,
          );

          for (const [anim, picks] of [
            ['step', [0, 16, 32]],
            ['breath', [0, 16, 32]],
            ['step_over', [0, 10, 19]],
          ] as const) {
            const animSelDir = join(selDir, anim);
            const selRun = runCli([
              'render',
              '--candidate', prerollOut,
              '--animation', anim,
              '--frames-at', picks.join(','),
              ...poserArgs,
              '--out', animSelDir,
            ]);
            if (selRun.status !== 0) {
              probes.push(`${label} ${anim}: --frames-at ${picks.join(',')} exited ${String(selRun.status)}: ${selRun.stderr.trim()}`);
              continue;
            }
            const selSidecar = JSON.parse(readFileSync(join(animSelDir, FRAMES_SIDECAR), 'utf8')) as FramesSidecar;
            if (JSON.stringify(selSidecar.viewport) !== JSON.stringify(fullSidecar.viewport)) {
              probes.push(`${label} ${anim}: viewport differs from full multi-set render`);
            }
            for (const idx of picks) {
              const name = `f${String(idx).padStart(4, '0')}.png`;
              const fullBytes = readFileSync(join(fullDir, anim, name));
              const selBytes = readFileSync(join(animSelDir, anim, name));
              if (!selBytes.equals(fullBytes)) {
                probes.push(`${label} ${anim} ${name}: selected PNG bytes differ from full render`);
              }
            }

            // Planted failure: pose ONLY the selected times `picks.map(i => i / PROTOCOL_FPS)` instead of stepping every frame
            const plantedDiffs = throughPoser(candidate.choice, (poser, roster) => {
              const vp = framingViewport(poser, 256, undefined, roster);
              if (vp === null) return -1;
              const sparseTimes = picks.map((i) => i / PROTOCOL_FPS);
              const sparseFrames: Frame[] = [];
              poser.animation(
                anim,
                undefined,
                PROTOCOL_FPS,
                sparseTimes.length - 1,
                (k, posed) => {
                  sparseFrames.push({
                    index: picks[k],
                    time: sparseTimes[k],
                    pieces: posed.pieces({ subset: undefined, unclipped: false, texture: false }),
                  });
                },
                undefined,
                undefined,
                sparseTimes,
              );
              let diffPixels = 0;
              for (let k = 1; k < picks.length; k++) {
                const idx = picks[k];
                const fullPlate = readPlate(join(fullDir, anim, `f${String(idx).padStart(4, '0')}.png`));
                const sparsePlate = renderFrame(sparseFrames[k], candidate.pages, vp, BACKGROUND);
                for (let p = 0; p < fullPlate.data.length; p += 4) {
                  if (
                    fullPlate.data[p] !== sparsePlate.data[p] ||
                    fullPlate.data[p + 1] !== sparsePlate.data[p + 1] ||
                    fullPlate.data[p + 2] !== sparsePlate.data[p + 2] ||
                    fullPlate.data[p + 3] !== sparsePlate.data[p + 3]
                  ) {
                    diffPixels++;
                  }
                }
              }
              return diffPixels;
            }).value;
            if (plantedDiffs <= 0) {
              probes.push(`${label} ${anim}: planted sparse pose schedule differed on ${plantedDiffs} pixel(s) — plant failed to go RED`);
            } else if (label === 'core') {
              readings.push(`${anim} [${picks.join(',')}]: byte-identical, sparse plant red on ${plantedDiffs} px`);
            }
          }
        }
      }
      const ok = probes.length === 0;
      say(
        'R19_FRAMES_AT_STEPS_THE_FULL_PHYSICS_POSE_SCHEDULE_AND_PLANTED_SPARSE_WALK_IS_RED',
        ok,
        probeDetail(ok, probes, `preroll_probe on core and spine — ${readings.join('; ')}`),
        'issue #1831 bar 3: spring physics depends on every intermediate step; posing only selected times misses the swing history and draws the wrong frame N',
      );
    }

    // R20–R24: Bar 4 — one control per refusal (exit 2, nothing written)
    // R20: Out of range (single animation, multi-animation where valid for one and past last of another, negative, and static setup)
    {
      const probes: string[] = [];
      if (prerollBuild.status !== 0 || build.status !== 0) {
        probes.push('prerequisite probes did not build');
      } else {
        // Multi-animation on preroll_probe: `step` has last=32, `step_over` has last=19. Index 25 is valid for `step` and past `step_over`'s last (19).
        const multiOut = join(framesAtWork, 'refuse-multi-range');
        const multi = runCli(['render', '--candidate', prerollOut, '--frames-at', '0,25', '--out', multiOut]);
        if (multi.status !== 2) probes.push(`multi-animation out-of-range exited ${String(multi.status)}, expected 2`);
        if (!multi.stderr.includes('"step_over"') || !multi.stderr.includes('25') || !multi.stderr.includes('19')) {
          probes.push(`multi-animation refusal did not name set "step_over", index 25 and last index 19: ${JSON.stringify(multi.stderr.trim())}`);
        }
        if (existsSync(multiOut)) probes.push(`multi-animation refusal wrote ${multiOut}`);

        // Single animation out of range: `slide` has 13 frames, last=12
        const singleOut = join(framesAtWork, 'refuse-single-range');
        const single = runCli(['render', '--candidate', dirs.outDir, '--animation', 'slide', '--frames-at', '0,13', '--out', singleOut]);
        if (single.status !== 2) probes.push(`single-animation out-of-range exited ${String(single.status)}, expected 2`);
        if (!single.stderr.includes('"slide"') || !single.stderr.includes('13') || !single.stderr.includes('12')) {
          probes.push(`single-animation refusal did not name "slide", index 13 and last index 12: ${JSON.stringify(single.stderr.trim())}`);
        }
        if (existsSync(singleOut)) probes.push(`single-animation refusal wrote ${singleOut}`);

        // Negative index: -1 on `slide` (last=12)
        const negOut = join(framesAtWork, 'refuse-neg-range');
        const neg = runCli(['render', '--candidate', dirs.outDir, '--animation', 'slide', '--frames-at', '-1,0', '--out', negOut]);
        if (neg.status !== 2 || !neg.stderr.includes('-1') || !neg.stderr.includes('12') || existsSync(negOut)) {
          probes.push(`negative index refusal: exit=${String(neg.status)} wrote=${existsSync(negOut)} stderr=${JSON.stringify(neg.stderr.trim())}`);
        }
      }
      const ok = probes.length === 0;
      say(
        'R20_FRAMES_AT_REFUSES_OUT_OF_RANGE_BY_NAME_INCLUDING_MULTI_ANIMATION_TAKES',
        ok,
        probeDetail(ok, probes, 'exit 2 and nothing written: index 25 across preroll_probe names "step_over", 25 and last index 19; index 13 and -1 on "slide" name 13/-1 and last index 12'),
        'issue #1831 bar 4: an index past any rendered set\'s end must fail by naming the set, the index and that set\'s last index before anything is written',
      );
    }

    // R21: Duplicate index refusal
    {
      const probes: string[] = [];
      const dupOut = join(framesAtWork, 'refuse-dup');
      const dup = runCli(['render', '--candidate', dirs.outDir, '--frames-at', '0,4,0', '--out', dupOut]);
      if (dup.status !== 2) probes.push(`duplicate exited ${String(dup.status)}, expected 2`);
      if (!dup.stderr.includes('duplicate') || !dup.stderr.includes('0')) {
        probes.push(`duplicate stderr did not name duplicate index 0: ${JSON.stringify(dup.stderr.trim())}`);
      }
      if (existsSync(dupOut)) probes.push(`duplicate refusal wrote ${dupOut}`);
      const ok = probes.length === 0;
      say(
        'R21_FRAMES_AT_REFUSES_DUPLICATE_INDICES_BY_NAME',
        ok,
        probeDetail(ok, probes, `exit 2, nothing written: ${JSON.stringify(dup.stderr.split('\n')[0])}`),
        'issue #1831 bar 4: duplicate indices in --frames-at are refused by name rather than silently deduplicated',
      );
    }

    // R22: Non-integer refusal
    {
      const probes: string[] = [];
      for (const badToken of ['1.5', 'abc', '1e2']) {
        const badOut = join(framesAtWork, `refuse-nonint-${badToken}`);
        const res = runCli(['render', '--candidate', dirs.outDir, '--frames-at', `0,${badToken}`, '--out', badOut]);
        if (res.status !== 2 || !res.stderr.includes(badToken) || !res.stderr.includes('not an integer') || existsSync(badOut)) {
          probes.push(`token ${JSON.stringify(badToken)}: exit=${String(res.status)} wrote=${existsSync(badOut)} stderr=${JSON.stringify(res.stderr.trim())}`);
        }
      }
      const ok = probes.length === 0;
      say(
        'R22_FRAMES_AT_REFUSES_NON_INTEGER_INDICES_BY_NAME',
        ok,
        probeDetail(ok, probes, 'exit 2 and nothing written on "0,1.5", "0,abc" and "0,1e2", each naming the non-integer token'),
        'issue #1831 bar 4: --frames-at accepts integer frame indices only and refuses fractional, non-numeric or scientific spellings by name',
      );
    }

    // R23: Empty list and empty entry refusal
    {
      const probes: string[] = [];
      for (const [label, raw] of [['empty', ''], ['whitespace', '   '], ['trailing-comma', '0,'], ['leading-comma', ',0']] as const) {
        const emptyOut = join(framesAtWork, `refuse-empty-${label}`);
        const res = runCli(['render', '--candidate', dirs.outDir, `--frames-at=${raw}`, '--out', emptyOut]);
        if (res.status !== 2 || !res.stderr.includes('empty') || existsSync(emptyOut)) {
          probes.push(`${label} (${JSON.stringify(raw)}): exit=${String(res.status)} wrote=${existsSync(emptyOut)} stderr=${JSON.stringify(res.stderr.trim())}`);
        }
      }
      const ok = probes.length === 0;
      say(
        'R23_FRAMES_AT_REFUSES_EMPTY_LIST_AND_EMPTY_ENTRIES_BY_NAME',
        ok,
        probeDetail(ok, probes, 'exit 2 and nothing written on "", "   ", "0," and ",0", each naming the empty list or entry'),
        'issue #1831 bar 4: an empty --frames-at list or blank comma-separated entry is refused by name',
      );
    }

    // R24: --geometry (and whole-set output flags) combined with --frames-at refusal
    {
      const probes: string[] = [];
      for (const extra of [['--geometry'], ['--sheet'], ['--folds'], ['--extremes-only'], ['--loop-seam'], ['--parallax', 'none']] as const) {
        const comboOut = join(framesAtWork, `refuse-combo-${extra[0].slice(2)}`);
        const res = runCli(['render', '--candidate', dirs.outDir, '--frames-at', '0,12', ...extra, '--out', comboOut]);
        if (res.status !== 2 || !res.stderr.includes('frames-at') || !res.stderr.includes(extra[0]) || existsSync(comboOut)) {
          probes.push(`${extra[0]}: exit=${String(res.status)} wrote=${existsSync(comboOut)} stderr=${JSON.stringify(res.stderr.trim())}`);
        }
      }
      const ok = probes.length === 0;
      say(
        'R24_FRAMES_AT_REFUSES_GEOMETRY_AND_WHOLE_SET_EXPORT_FLAGS_BY_NAME',
        ok,
        probeDetail(ok, probes, 'exit 2 and nothing written when --frames-at is combined with --geometry, --sheet, --folds, --extremes-only, --loop-seam or --parallax'),
        'issue #1831 bar 4: whole-set exports are refused by name beside --frames-at rather than silently truncated or rasterising unselected frames',
      );
    }

    // R25: `check` reads a `--frames-at` selection directory by original frame index (does not mis-pair f0012 with frame 1)
    {
      const probes: string[] = [];
      const selRefDir = join(framesAtWork, 'check-sel-ref');
      const selRender = runCli(['render', '--candidate', dirs.outDir, '--animation', 'slide', '--frames-at', '0,12', '--out', selRefDir]);
      const reportJson = join(framesAtWork, 'check-sel.json');
      if (selRender.status !== 0) {
        probes.push(`selection render exited ${String(selRender.status)}`);
      } else {
        const chk = runCli(['check', '--candidate', dirs.outDir, '--frames', selRefDir, '--all-frames', '--json', reportJson]);
        if (chk.status !== 0) {
          probes.push(`check against selection directory exited ${String(chk.status)}: ${chk.stderr.trim()}`);
        } else {
          const parsed = JSON.parse(readFileSync(reportJson, 'utf8')) as {
            animations: Array<{
              compared: number;
              meanMae: number;
              worstMae: number;
              changePairs: number;
              sheet: unknown;
              frames: Array<{ index: number; mae: number }>;
            }>;
          };
          const anim0 = parsed.animations[0];
          const indices = anim0?.frames.map((f) => f.index) ?? [];
          if (
            anim0 === undefined ||
            anim0.compared !== 2 ||
            JSON.stringify(indices) !== JSON.stringify([0, 12]) ||
            anim0.worstMae !== 0 ||
            anim0.changePairs !== 0 ||
            anim0.sheet !== null
          ) {
            probes.push(`check report on selection was ${JSON.stringify(anim0)}`);
          }

          // Negative control: if f0012.png were paired with frame 1 (simulated by copying f0012.png to f0001.png), MAE is strictly positive
          const mispairedDir = join(framesAtWork, 'check-mispaired');
          mkdirSync(join(mispairedDir, 'slide'), { recursive: true });
          copyFileSync(join(selRefDir, FRAMES_SIDECAR), join(mispairedDir, FRAMES_SIDECAR));
          copyFileSync(join(selRefDir, 'slide', 'f0000.png'), join(mispairedDir, 'slide', 'f0000.png'));
          copyFileSync(join(selRefDir, 'slide', 'f0012.png'), join(mispairedDir, 'slide', 'f0001.png'));
          const badJson = join(framesAtWork, 'check-mispaired.json');
          const badChk = runCli(['check', '--candidate', dirs.outDir, '--frames', mispairedDir, '--all-frames', '--json', badJson]);
          const badParsed = badChk.status === 0
            ? (JSON.parse(readFileSync(badJson, 'utf8')) as {
                animations: Array<{ meanMae: number; frames: Array<{ index: number; mae: number }> }>;
              })
            : null;
          const badFrame1 = badParsed?.animations[0]?.frames.find((f) => f.index === 1);
          if (badParsed === null || badFrame1 === undefined || !(badParsed.animations[0].meanMae > 50) || !(badFrame1.mae > 50)) {
            probes.push(`mispaired control did not separate frame 12 from frame 1: ${JSON.stringify(badParsed)}`);
          }
        }
      }
      const ok = probes.length === 0;
      say(
        'R25_CHECK_READS_A_SELECTION_RENDER_AT_ORIGINAL_INDICES_WITHOUT_MISPAIRING',
        ok,
        probeDetail(ok, probes, 'check on slide --frames-at 0,12 compares indices [0, 12] at worstMae=0.0000 with sheet=null and changePairs=0; pairing f0012 at index 1 raises meanMae > 50 and frame 1 mae > 50'),
        'issue #1831 handoff check: check pairs reference PNGs by parsed f####.png index against the candidate\'s full pose schedule, never by array position',
      );
    }
  } finally {
    rmSync(framesAtWork, { recursive: true, force: true });
    rmSync(prerollProbe.dir, { recursive: true, force: true });
  }
}
