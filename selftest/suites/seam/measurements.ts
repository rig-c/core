import { PASS_PLATE } from '../../../fixtures/public.ts';
import { seamListFaults } from '../../../fixtures/seam_list_controls.ts';
import { probeDetail } from '../../support/report.ts';
import { runCli } from '../../support/run-cli.ts';
import { PROTOCOL_FPS, posableFromText, spinePoser, sampleAnimation } from '../../../src/render.ts';
import { seamsOf, SEAM_FILE, carry } from '../../../src/seam.ts';
import { Plate } from '../../../tools/plate.ts';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { SEAM_TURN, seamProbeShift, seamProbeFrames } from './probe.ts';
import { seamClosedFaults, seamTurnFaults, seamApartFaults, seamShiftFaults, seamSkipFaults, seamGapPartitionFaults } from './faults.ts';
import { readSeamProbe } from './readings.ts';

export function runMeasurementControls(reading: ReturnType<typeof readSeamProbe>, say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  const { fps, work, pre, built, dir, skipped, sets, fileOf, cli, cliSkip, lines, clean, cleanSkip } = reading;
  {
    const faults = [...pre, ...[...cli.values(), ...cliSkip.values()].flatMap((pairs) => pairs.flatMap(seamGapPartitionFaults))];
    const ok = faults.length === 0;
    say('SE28_EVERY_PUBLIC_PROBE_GAP_IS_EXACTLY_PARTITIONED', ok, probeDetail(ok, faults, 'all sampled public-probe sets, including closed and no-band SKIP pairs, retain exact gap partitions and summaries'), 'issue #1556: sparse coverage hits partition the unchanged gap on every frame');
  }
  {
    // Issue #1568: the portable 96x128 contact fixtures (upper 64, lower 64, white 512 at t = 1) and stationary carry(q) = q.
    const faults: string[] = [];
    const body = new Plate(34, 82);
    for (let y = 1; y < 81; y++) for (let x = 1; x < 33; x++) body.set(x, y, [40, 100, 180, 255]);
    body.writePng(join(work, 'contact_topwear.png'));
    const skeleton = JSON.stringify({
      skeleton: { spine: '4.3.13', width: 96, height: 128 },
      bones: [{ name: 'root' }, { name: 'chest', parent: 'root', x: 0, y: 0 }, { name: 'sleeve_r0', parent: 'chest', x: 64, y: 104 }],
      slots: [{ name: 'topwear', bone: 'chest', attachment: 'topwear' }, { name: 'upperarm_r', bone: 'sleeve_r0', attachment: 'upperarm_r' }],
      skins: [{ name: 'default', attachments: { topwear: { topwear: { x: 40, y: 72, width: 34, height: 82 } }, upperarm_r: { upperarm_r: { x: -2, y: -32, width: 22, height: 66 } } } }],
      animations: { hold: { bones: { sleeve_r0: { translate: [{ time: 0 }, { time: 1 }] } } }, open: { bones: { sleeve_r0: { translate: [{ time: 0 }, { time: 1, x: 12 }] } } } },
    });
    for (const [variant, y0, y1, wantOpen] of [['upper', 1, 9, 64], ['lower', 57, 65, 64], ['white', 1, 65, 512]] as const) {
      const arm = new Plate(22, 66);
      for (let y = 1; y < 65; y++) for (let x = 1; x < 21; x++) if (x >= 9 || (y >= y0 && y < y1)) arm.set(x, y, [255, 255, 255, 255]);
      const armFile = `contact_arm_${variant}.png`;
      arm.writePng(join(work, armFile));
      const atlas = `contact_topwear.png\nsize: 34,82\nfilter: Linear,Linear\ntopwear\nbounds: 0,0,34,82\n\n${armFile}\nsize: 22,66\nfilter: Linear,Linear\nupperarm_r\nbounds: 0,0,22,66\n`;
      const posable = posableFromText(skeleton, atlas, work), poser = spinePoser(posable.data);
      const openFrames = sampleAnimation(poser, 'open', PROTOCOL_FPS, { geometry: true });
      const rest = poser.rest(undefined, openFrames.map((f) => f.attachments ?? []));
      const openPair = seamsOf([{ a: 'topwear', b: 'upperarm_r' }], rest, openFrames.map((f) => ({ ...f, attachments: f.attachments ?? [] })), posable.pages)[0];
      const holdFrames = sampleAnimation(poser, 'hold', PROTOCOL_FPS, { geometry: true });
      const holdPair = seamsOf([{ a: 'topwear', b: 'upperarm_r' }], rest, holdFrames.map((f) => ({ ...f, attachments: f.attachments ?? [] })), posable.pages)[0];
      faults.push(...seamGapPartitionFaults(openPair), ...seamGapPartitionFaults(holdPair));
      if (holdPair.opens.length !== 0 || openPair.ghost.frames.length !== 0 || openPair.gapCovered.frames.length !== 0) faults.push(`${variant}: unexpected hold opens or ghost/covered hits`);
      const t1 = openPair.gapOpen.frames.find((f) => f.index === 12);
      if (t1?.px !== wantOpen) faults.push(`${variant} open t=1 gapOpen reads ${t1?.px ?? 0} px, required ${wantOpen}`);
      if (variant === 'upper') {
        const topwearRest = rest.find((r) => r.slot === 'topwear')!.vertices;
        const cell = t1?.cell ?? (1 - 3 * Number.EPSILON);
        const minX = (Math.floor(Math.min(topwearRest[0], topwearRest[2]) / cell) - 1) * cell;
        const maxY = (Math.ceil(Math.max(topwearRest[1], topwearRest[3]) / cell) + 1) * cell;
        for (let px = 31; px <= 34; px++) {
          const qx = minX + (px + 0.5) * cell, qy = maxY - (17 + 0.5) * cell;
          const carried = carry([0, 1, 2, 2, 3, 0], topwearRest, topwearRest, 1, qx, qy);
          if (carried === null || carried[0] !== qx || carried[1] !== qy) faults.push(`stationary carry(${qx}, ${qy}) returned ${JSON.stringify(carried)}, required exact [${qx}, ${qy}]`);
        }
      }
    }
    const ok = faults.length === 0;
    say('SE29_STATIONARY_AND_TRANSLATED_CARRY_READS_THE_PORTABLE_CONTACT_FIXTURES_EXACTLY', ok, probeDetail(ok, faults, 'portable contact fixtures read 64/64/512 open GAP cells at t = 1 with 0 on hold, and stationary carry(q) = q is exact on every band cell'), 'issue #1568: carry must apply vertex displacements from (qx, qy) so stationary and translated pieces do not drift the carried hull');
  }

  // SE01 — the positive control: what does not move, and what moves together, reads closed on every frame.
  {
    const probes = pre.length > 0 ? [...pre] : seamClosedFaults(cli, fps);
    if (pre.length === 0 && !lines.some((l) => l.includes(`seam     "rest": seam "skirt" | "leg" stays closed on all ${seamProbeFrames('rest', fps)} frame(s) read`))) probes.push('no line says "skirt" | "leg" stays closed on "rest"');
    const ok = probes.length === 0;
    say(
      'SE01_A_SEAM_AT_REST_OR_MOVED_WHOLE_STAYS_CLOSED',
      ok,
      probeDetail(ok, probes, `"skirt|leg" on "rest" and on "rigid" — the root turning every slot ${SEAM_TURN}° and back — and "leg_front|leg" on every set read on every frame and open on none`),
      'issue #1456 Bar 1: a pair that stays closed reports 0 frames; a reading that compared the frame with the setup pose in the world would read a limb that swings whole as torn',
    );
  }

  // SE02 — a segment turned past its range opens a gap on every frame, over the joint.
  {
    const probes = pre.length > 0 ? [...pre] : seamTurnFaults(cli, fps);
    if (pre.length === 0 && !lines.some((l) => /seam {5}"turn": seam "skirt" \| "leg" opens on \d+ of \d+ frame\(s\) read .* gap on \d+ frame\(s\)/.test(l))) probes.push('no line says "skirt" | "leg" opens a gap on "turn"');
    const ok = probes.length === 0;
    say(
      'SE02_A_SEGMENT_TURNED_PAST_ITS_RANGE_OPENS_A_GAP_OVER_THE_JOINT',
      ok,
      probeDetail(ok, probes, `"turn" holds the skirt ${SEAM_TURN}° off the leg: a gap on every frame, each box inside the band's hull as the leg and the turned skirt carry it — derived from the probe's numbers, not read off a run`),
      'issue #1456 Bar 1: a mutant that rotates one segment 40° past its range reports gap frames with a box over the joint',
    );
  }

  // SE03 — a joint pulled apart opens a gap where the two still overlapped.
  {
    const probes = pre.length > 0 ? [...pre] : seamApartFaults(cli, fps);
    const ok = probes.length === 0;
    say(
      'SE03_A_JOINT_PULLED_APART_OPENS_A_GAP',
      ok,
      probeDetail(ok, probes, `"apart" holds the leg ${PASS_PLATE.leg.height} units down, out of the skirt: a gap on every frame, inside the leg's drawing below the skirt's hem`),
      'issue #1456: background appearing between two pieces pulled apart is the plainest tear; it is read from either piece\'s view, so the one that still finds the overlap there names it',
    );
  }

  // SE04 — the band shifted clear of its partner shows a ghost of exactly the part that cleared.
  {
    const probes = pre.length > 0 ? [...pre] : seamShiftFaults(cli, fps);
    const ok = probes.length === 0;
    say(
      'SE04_A_SHIFTED_BAND_SHOWS_A_GHOST_AND_NO_GAP',
      ok,
      probeDetail(ok, probes, `"shift" moves the leg ${seamProbeShift()} units: a ghost on every frame of exactly the band's part past the skirt's side — its cell count and box from the probe's numbers — and no gap`),
      'issue #1456 Bar 1: a mutant that shifts the overlap band reports ghost frames',
    );
  }

  // SE05 — no shared band is a SKIP, by name, never a pass.
  {
    const probes = pre.length > 0 ? [...pre] : seamSkipFaults(cliSkip, fps);
    if (pre.length === 0 && !(skipped?.stdout ?? '').includes('seam "skirt" | "leg": SKIP — the two drawings share no cell at the setup pose')) probes.push('no line says SKIP for "skirt" | "leg" with the leg beside the skirt');
    const ok = probes.length === 0;
    say(
      'SE05_TWO_DRAWINGS_THAT_NEVER_MEET_ARE_A_SKIP',
      ok,
      probeDetail(ok, probes, 'the probe with its leg moved beside the skirt: "skirt|leg" is skip on every set — both draw on every frame and share no cell — and its line says SKIP and why'),
      'CLAUDE.md: an assertion with nothing to measure reports SKIP, never a pass — a pair that never met cannot be said to have stayed closed',
    );
  }

  // SE06 — one reading on both posers, and the library's over a second poser's frames.
  {
    const probes = [...pre];
    if (pre.length === 0) {
      for (const set of sets) {
        if (JSON.stringify(clean.get(set)) !== JSON.stringify(cli.get(set))) probes.push(`"${set}": seamsOf over spine-core's poses is not render --seam's ${SEAM_FILE}, posed by the core`);
        const spineFile = join(dir('spine-poser'), set, SEAM_FILE);
        if (!existsSync(spineFile) || !readFileSync(spineFile).equals(readFileSync(join(dir('seam'), set, SEAM_FILE)))) probes.push(`"${set}": render --seam --poser spine wrote a ${SEAM_FILE} that is not the core's bytes`);
        if (JSON.stringify(cleanSkip.get(set)) !== JSON.stringify(cliSkip.get(set))) probes.push(`"${set}": seamsOf over spine-core's poses of the SKIP rig is not render --seam's ${SEAM_FILE}`);
      }
    }
    const ok = probes.length === 0;
    say(
      'SE06_THE_READING_IS_ONE_ON_BOTH_POSERS',
      ok,
      probeDetail(ok, probes, `every set's ${SEAM_FILE}: the core's render, --poser spine's render and seamsOf over spine-core's frames and rest table read the same, byte for byte`),
      'issue #1456 Bar 2: the figures come from the posed vertices and the atlas alpha, which both posers hand over — two answers would be a reading of the poser',
    );
  }

  {
    const faults = [...pre];
    let hits = 0;
    for (const set of sets) {
      const a = fileOf(dir('listed'), set), b = fileOf(dir('listed-again'), set);
      if (a === null || b === null) { faults.push(`${set}: missing listed sidecar`); continue; }
      if (!readFileSync(join(dir('listed'), set, SEAM_FILE)).equals(readFileSync(join(dir('listed-again'), set, SEAM_FILE)))) faults.push(`${set}: listed render bytes differ`);
      for (const pair of a.pairs) {
        faults.push(...seamListFaults(pair));
        hits += pair.gapOpen.frames.length + pair.gapCovered.frames.length;
      }
    }
    if (hits === 0) faults.push('no nonempty gap hits tested');
    say('SE57_RENDERED_LISTS_EQUAL_COUNTS_ON_EVERY_FRAME', faults.length === 0, probeDetail(faults.length === 0, faults, `${sets.length} sets, ${hits} partition hits checked; two flagged renders byte-identical`), 'issue #1695 bars 1 and 4: all rendered partition hits have exact sorted lists');
    const refused = runCli(['render', '--candidate', built, '--seam-cells', '--out', dir('list-refused')]);
    say('SE58_LIST_FLAG_REQUIRES_A_PAIR', refused.status === 2 && refused.stderr.includes('--seam-cells needs --seam') && !existsSync(dir('list-refused')), `exit ${refused.status}: ${refused.stderr.trim()}`, 'a detail flag without a pair is refused before output');
  }
}
