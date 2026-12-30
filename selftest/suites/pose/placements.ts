import { poseDelta, poseWithin, poseSay, buildTwinPoseFixture, poseNearestEach } from './fixtures.ts';
import {
  type PoseCoarseGrid,
  estimatePose,
  COARSE_GRID,
  type PosePlacement,
  legibilityReading,
  repeatedPlaces,
  REPEAT_SCALE_RATIO,
  REPEAT_DISTANCE_SPANS,
  normaliseDegrees,
  ROTATION_FREE_TOLERANCE,
  DEFAULT_MAX_RESIDUAL,
  POSE_SPEC,
} from '../../../src/pose.ts';
import { runCli } from '../../support/run-cli.ts';
import { join, resolve } from 'node:path';
import { readFileSync, rmSync, existsSync } from 'node:fs';
import { ROOT } from '../../support/root.ts';
import { raisedBy } from '../../support/plant-faults.ts';
import { probeDetail } from '../../support/report.ts';
import { type Say, type preparePose } from './prepare-pose.ts';

export function placements(say: Say, poseFixture: ReturnType<typeof preparePose>): void {
  const { byName, want, report, fixture } = poseFixture;

  // --- the placements themselves -------------------------------------------
  {
    const singles: [string, string][] = [
      ['torso.png', 'torso'],
      ['head.png', 'head'],
      ['ball.png', 'ball'],
    ];
    const rows = singles.map(([file, slot]) => {
      const got = byName.get(file)?.placement;
      return { file, ok: got !== undefined && got !== null, delta: got ? poseDelta(got, want(slot)) : null };
    });
    const ok = rows.every((r) => r.ok && r.delta !== null && poseWithin(r.delta));
    say(
      'PO01_KNOWN_PLACEMENTS_ARE_READ_BACK_OUT_OF_THE_PICTURE',
      ok,
      rows.map((r) => `${r.file}: ${r.delta ? poseSay(r.delta) : 'no placement'}`).join('  ·  '),
      'the whole command is this claim; a `pose` that cannot recover a placement it was shown is a plausible-number generator',
    );
  }

  // --- two identical limbs --------------------------------------------------
  {
    const arm = byName.get('arm.png');
    const found = arm?.placement ? [arm.placement, ...arm.alternates] : [];
    const nearest = (slot: string): { translate: number; rotateDeg: number; scaleRatio: number } | null => {
      const t = want(slot);
      let best: { translate: number; rotateDeg: number; scaleRatio: number } | null = null;
      for (const p of found) {
        const d = poseDelta(p, t);
        if (best === null || d.translate < best.translate) best = d;
      }
      return best;
    };
    const left = nearest('arm_l');
    const right = nearest('arm_r');
    const ok =
      arm !== undefined &&
      arm.ambiguous &&
      arm.alternates.length >= 1 &&
      left !== null &&
      right !== null &&
      poseWithin(left) &&
      poseWithin(right);
    say(
      'PO02_TWO_IDENTICAL_LIMBS_COME_BACK_AS_TWO_PLACEMENTS',
      ok,
      arm === undefined
        ? 'arm.png is not in the report'
        : `ambiguous=${arm.ambiguous}, ${1 + arm.alternates.length} placement(s); ` +
          `arm_l ${left ? poseSay(left) : 'unmatched'}; arm_r ${right ? poseSay(right) : 'unmatched'}`,
      'picking one of two equally good optima silently is the failure this instrument was specified to refuse',
    );
  }

  // --- PO34–PO35: twins a fraction of a span apart (issue #1519) -------------
  {
    const twins = buildTwinPoseFixture({ distanceSpans: 0.6, apartDeg: 6 });
    // 🌱 The plant is the grid releases before 1.4.0 searched on — a quarter-span
    // stride and two cells of suppression, the pair of numbers that, put back
    // alone, made a pair of legs come back as one placement (issue #1517).
    const planted: PoseCoarseGrid = { strideFraction: 0.25, suppressionCells: 2, minimaPerScale: 5 };
    const read = (grid: PoseCoarseGrid) => {
      const part = estimatePose({ imagesDir: twins.parts, framePath: twins.framePath, coarseGrid: grid, coarsePolicy: grid === planted ? 'legacy-only' : 'short-support' }).parts[0];
      const found = part?.placement ? [part.placement, ...part.alternates] : [];
      const [a, b] = poseNearestEach(found, twins.truth);
      const held = part !== undefined && part.ambiguous && a !== null && b !== null && poseWithin(a) && poseWithin(b);
      const says =
        part === undefined
          ? 'leg.png is not in the report'
          : `ambiguous=${part.ambiguous}, ${found.length} placement(s); leg_a ${a ? poseSay(a) : 'unmatched'}; ` +
            `leg_b ${b ? poseSay(b) : 'unmatched'}`;
      return { part, held, says };
    };
    const tree = read(COARSE_GRID);
    const plant = read(planted);
    say(
      'PO34_TWINS_SIX_TENTHS_OF_A_SPAN_APART_COME_BACK_AS_TWO_PLACEMENTS',
      tree.held && !plant.held,
      `two copies of leg.png 0.6 span and 6° apart at one scale: ${tree.says}. With the coarse grid planted at ` +
        `stride ${planted.strideFraction} of the span and suppression ${planted.suppressionCells} cell(s) — the grid ` +
        `releases before 1.4.0 searched on: ${plant.says}${plant.held ? ' — the plant did NOT fire' : ''}`,
      'PO02\'s twins are a span and 70° apart, a shape the old grid already caught, so it passed while a pair of ' +
        'legs 0.6 span apart was printed as one confident placement with the other leg tens of pixels off (issue #1519)',
    );

    // ⭐ The reading has two branches for an ambiguity above the floor, and each
    // is held on a picture of its own shape AND on a forged alternate that must
    // move it to the other one — so neither branch passes by never being taken.
    const eyes = buildTwinPoseFixture({ distanceSpans: 1.6, apartDeg: 6, secondScale: 0.92 });
    const eyesPart = estimatePose({ imagesDir: eyes.parts, framePath: eyes.framePath }).parts[0];
    const ROUTE = 'MOTION.md §2.2 🔀';
    const WINDOW = 'tells the two apart';
    const branch = (reading: string): 'route' | 'window' | 'neither' =>
      reading.includes(ROUTE) && !reading.includes(WINDOW) ? 'route' : reading.includes(WINDOW) && !reading.includes(ROUTE) ? 'window' : 'neither';
    // 📍 Twins whose plate a half-turn maps onto itself (issue #1526): the
    // search's own turn polish keeps a second fit at a copy's own centre, which
    // put the nearest alternate 0 spans from the best and sent this shape to the
    // window sentence until the margin was grouped into places. One span apart,
    // between neighbours at 0.6 and 1.6 that read the same way.
    const turned = buildTwinPoseFixture({ distanceSpans: 1, apartDeg: 6, halfTurn: true });
    const turnedPart = estimatePose({ imagesDir: turned.parts, framePath: turned.framePath }).parts[0];
    const replant = (
      part: typeof eyesPart | undefined,
      forge: (best: PosePlacement, alt: PosePlacement) => PosePlacement,
      samePlaceSpans?: number,
    ): string => {
      if (part?.placement == null || part.legibility === null) return '';
      const best = part.placement;
      const span = Math.max(part.legibility.width, part.legibility.height) * best.scale;
      const forged = part.alternates.map((alt) => forge(best, alt));
      return legibilityReading(part.legibility, 'ambiguous', repeatedPlaces(best, forged, span, samePlaceSpans));
    };
    // 🔒 The one judge every shape and every plant goes through: a reading that
    // is not the branch its shape has is a fault named by what was read.
    type Branch = 'route' | 'window';
    const misread = (what: string, reading: string, want: Branch): string[] =>
      branch(reading) === want ? [] : [`${what}: read ${branch(reading)}, wanted ${want}`];
    const other = (b: Branch): Branch => (b === 'route' ? 'window' : 'route');
    const twinPart = tree.part;
    const twinReading = twinPart?.legibility?.reading ?? '';
    const eyesReading = eyesPart?.legibility?.reading ?? '';
    const turnedReading = turnedPart?.legibility?.reading ?? '';
    const cli = runCli(['pose', '--images', twins.parts, '--frame', twins.framePath, '--out', join(twins.dir, 'pose.json')]);
    const guide = readFileSync(resolve(ROOT, 'docs/AUTHORING.md'), 'utf8');
    // Each plant names the shape it forges and that shape's own branch; it is
    // caught when the judge, asked for that branch, names the OTHER one.
    const plants: [string, string, Branch][] = [
      [
        `the twins' alternate moved off the best's scale by twice the ${REPEAT_SCALE_RATIO} bar`,
        replant(twinPart, (best, alt) => ({ ...alt, scale: best.scale * (1 + 2 * REPEAT_SCALE_RATIO) })),
        'route',
      ],
      ["the twins' alternate moved onto the best's centre", replant(twinPart, (best, alt) => ({ ...alt, x: best.x, y: best.y })), 'route'],
      ["the far pair's alternate put at the best's scale", replant(eyesPart, (best, alt) => ({ ...alt, scale: best.scale })), 'window'],
      [
        'the turned twins with the grouping into places planted out (radius 0, the minimum over every alternate)',
        replant(turnedPart, (_best, alt) => alt, 0),
        'route',
      ],
    ];
    const probes: string[] = [];
    if (!(twinPart?.ambiguous ?? false) || twinPart?.legibility?.floor !== 'above') probes.push('the twins are not an ambiguity above the floor');
    probes.push(...misread('the twins', twinReading, 'route').map((f) => `${f}: ${JSON.stringify(twinReading)}`));
    if (!(cli.stdout.includes(twinReading) && twinReading !== '')) probes.push("the twins' reading is not on the console");
    if (!(guide.includes(twinReading) && twinReading !== '')) probes.push(`the twins' reading is not quoted in AUTHORING §11.5: ${JSON.stringify(twinReading)}`);
    if (!(eyesPart?.ambiguous ?? false) || eyesPart?.legibility?.floor !== 'above') probes.push('the far pair at two scales is not an ambiguity above the floor');
    probes.push(...misread('the far pair', eyesReading, 'window').map((f) => `${f}: ${JSON.stringify(eyesReading)}`));
    // The turned case is only this case if the margin really holds a turned fit
    // at a copy's own centre — read off what the search reported.
    const turnedFound = turnedPart?.placement ? [turnedPart.placement, ...turnedPart.alternates] : [];
    const turnedSpan = turnedPart?.legibility == null || turnedPart.placement === null ? 0 : turnedPart.legibility.span;
    const turnedPairs = turnedFound.flatMap((p, i) =>
      turnedFound
        .slice(i + 1)
        .filter((q) => Math.hypot(p.x - q.x, p.y - q.y) < REPEAT_DISTANCE_SPANS * turnedSpan && Math.abs(normaliseDegrees(p.rotationDeg - q.rotationDeg)) >= 45)
        .map((q) => `${p.rotationDeg.toFixed(1)}°/${q.rotationDeg.toFixed(1)}°`),
    );
    if (!(turnedPart?.ambiguous ?? false) || turnedPart?.legibility?.floor !== 'above') probes.push('the turned twins are not an ambiguity above the floor');
    if (turnedPairs.length === 0) probes.push(`the turned twins' margin holds no turned fit at one centre: ${turnedFound.length} placement(s)`);
    probes.push(...misread('the turned twins', turnedReading, 'route').map((f) => `${f}: ${JSON.stringify(turnedReading)}`));
    for (const [what, reading, shape] of plants) {
      if (raisedBy(misread(what, reading, shape), { at: `${what}: read ${other(shape)},` }).length === 0) {
        probes.push(`${what}: not caught — read ${branch(reading)} where the shape reads ${shape}`);
      }
    }
    const eyesFound = eyesPart?.placement ? [eyesPart.placement, ...eyesPart.alternates] : [];
    const eyesScales = eyesFound.map((p) => p.scale.toFixed(3)).join(' and ');
    const held = probes.length === 0;
    say(
      'PO35_AN_AMBIGUITY_OF_ONE_SIZE_IN_TWO_PLACES_NAMES_THE_UNORDERED_SET_AND_NOT_A_WINDOW',
      held,
      probeDetail(
        held,
        probes,
        `the twins read the 🔀 route, on the console and quoted in §11.5; the far pair at scales ${eyesScales} reads ` +
          `the window; the turned twins, ${turnedFound.length} placements with ${turnedPairs.length} turned pair(s) at ` +
          `one centre (${turnedPairs.join(', ')}), read the 🔀 route; planted — ` +
          `${plants.map(([what, reading]) => `${what}: ${branch(reading)}`).join('; ')}`,
      ),
      'a left/right pair cut from one drawing sits at one scale, so no --scale window separates it, and a --rotation ' +
        'window that "resolves" it does so by excluding one place — the sentence offering a window there sends the ' +
        'reader to the one remedy that picks the answer instead of reading it (issue #1519); and a turned fit the ' +
        'search keeps at a copy\'s own centre is not another place, or that remedy comes back for every part a ' +
        'half-turn maps onto itself (issue #1526)',
    );
    rmSync(twins.dir, { recursive: true, force: true });
    rmSync(eyes.dir, { recursive: true, force: true });
    rmSync(turned.dir, { recursive: true, force: true });
  }

  // --- rotation as a degree of freedom -------------------------------------
  {
    const ball = byName.get('ball.png');
    const others = report.parts.filter((p) => p.part !== 'ball.png' && p.part !== 'blank.png');
    const ok =
      ball !== undefined &&
      ball.rotationFree &&
      ball.rotationSelfSimilarity <= ROTATION_FREE_TOLERANCE &&
      others.every((p) => !p.rotationFree);
    say(
      'PO03_A_ROUND_PART_REPORTS_ROTATION_AS_FREE_AND_NOTHING_ELSE_DOES',
      ok,
      `ball self-residual ${ball?.rotationSelfSimilarity ?? 'n/a'} (tolerance ${ROTATION_FREE_TOLERANCE}); ` +
        `others: ${others.map((p) => `${p.part} ${p.rotationSelfSimilarity}`).join(', ')}`,
      'a ball has no rotation to get right; reporting one is a made-up number and refusing the part is worse',
    );
  }

  // --- the three refusals ---------------------------------------------------
  {
    const foreign = byName.get('foreign.png');
    const ok =
      foreign !== undefined &&
      foreign.refusal?.reason === 'no-match' &&
      foreign.refusal.detail.includes('foreign.png') &&
      // Still reported: a refusal here names why not to trust a number, it does
      // not hide it, and an agent that disagrees has to be able to read past it.
      foreign.placement !== null &&
      foreign.placement.residual > DEFAULT_MAX_RESIDUAL;
    say(
      'PO04_A_PART_THAT_IS_IN_NO_PICTURE_IS_REFUSED_BY_NAME',
      ok,
      foreign === undefined
        ? 'foreign.png is not in the report'
        : `${foreign.refusal?.reason ?? 'accepted'}: best residual ${foreign.placement?.residual ?? 'n/a'} against ${DEFAULT_MAX_RESIDUAL}`,
      'the alternative is a confident placement for a part that is not there, which is the one output an agent cannot detect',
    );
  }

  {
    const big = byName.get('toobig.png');
    const ok =
      big !== undefined &&
      big.refusal?.reason === 'larger-than-canvas' &&
      big.placement === null &&
      big.refusal.detail.includes('700x700');
    say(
      'PO05_A_PART_THE_CANVAS_CANNOT_HOLD_IS_REFUSED_BY_NAME',
      ok,
      big === undefined ? 'toobig.png is not in the report' : `${big.refusal?.reason ?? 'accepted'}: ${big.refusal?.detail ?? ''}`,
      'nothing was searched, so a placement here would be arithmetic about a case that does not exist',
    );
  }

  {
    const blank = byName.get('blank.png');
    const ok = blank !== undefined && blank.refusal?.reason === 'empty-part' && blank.placement === null;
    say(
      'PO06_A_PART_WITH_NO_MATERIAL_IS_REFUSED_BY_NAME',
      ok,
      blank === undefined ? 'blank.png is not in the report' : `${blank.refusal?.reason ?? 'accepted'}: ${blank.refusal?.detail ?? ''}`,
      'an all-transparent PNG divides by a zero footprint; the honest answer names the file',
    );
  }

  // --- occlusion ------------------------------------------------------------
  {
    const torso = byName.get('torso.png');
    const arm = byName.get('arm.png');
    const ok =
      torso?.placement != null &&
      arm?.placement != null &&
      poseWithin(poseDelta(torso.placement, want('torso'))) &&
      // The arms cover part of it, so its residual and its unexplained share are
      // both well above an unoccluded part's while the PLACEMENT is unmoved.
      torso.placement.unexplained > arm.placement.unexplained * 3 &&
      torso.placement.residual > arm.placement.residual * 2;
    say(
      'PO07_OCCLUSION_RAISES_THE_RESIDUAL_WITHOUT_MOVING_THE_PLACEMENT',
      ok,
      torso?.placement == null || arm?.placement == null
        ? 'torso.png or arm.png has no placement'
        : `torso residual ${torso.placement.residual} unexplained ${torso.placement.unexplained} at ` +
          `${poseSay(poseDelta(torso.placement, want('torso')))}; unoccluded arm ${arm.placement.residual}/${arm.placement.unexplained}`,
      'the documented caveat is exactly this pair of facts; if the residual did not move, the caveat is fiction, and if the placement did, the number is not a trust signal',
    );
  }

  // --- background detection -------------------------------------------------
  {
    const clear = estimatePose({ imagesDir: fixture.parts, framePath: fixture.clearPath });
    const clearByName = new Map(clear.parts.map((p) => [p.part, p]));
    const same = (['torso.png', 'head.png', 'ball.png'] as const).every((file) => {
      const a = byName.get(file)?.placement;
      const b = clearByName.get(file)?.placement;
      return a != null && b != null && Math.hypot(a.x - b.x, a.y - b.y) <= 0.5 && Math.abs(a.scale / b.scale - 1) <= 0.02;
    });
    const ok = clear.frame.background.kind === 'transparent' && report.frame.background.kind === 'colour' && same;
    say(
      'PO08_A_TRANSPARENT_GROUND_AND_A_FLAT_ONE_READ_THE_SAME',
      ok,
      `flat ground: ${report.frame.background.kind} ${JSON.stringify(report.frame.background.colour)}; ` +
        `knocked out: ${clear.frame.background.kind}; placements agree: ${same}`,
      'the objective needs to know where the picture has nothing in it; a ground it misreads turns the silhouette signal off silently',
    );
  }

  // --- the window the report says it searched -------------------------------
  //
  // ⚠️ Two halves, and the first one is deliberately NOT "a wrong window is
  // refused". It is not: a checkerboard shrunk to a third of its size still sits
  // inside the blob it came from and explains those pixels well enough to clear
  // the refusal threshold. That is the honest limit of a footprint-only objective
  // and the reason the window is a reported field rather than an implementation
  // detail — an agent that narrowed it wrongly can see that it did.
  {
    const wrong = estimatePose({ imagesDir: fixture.parts, framePath: fixture.framePath, scale: { min: 0.2, max: 0.4 } });
    const inside = wrong.parts.every(
      (p) => p.placement === null || (p.placement.scale >= 0.2 - 1e-9 && p.placement.scale <= 0.4 + 1e-9),
    );
    const stated = wrong.search.scale.min === 0.2 && wrong.search.scale.max === 0.4;
    const right = estimatePose({ imagesDir: fixture.parts, framePath: fixture.framePath, scale: { min: 1.1, max: 1.25 } });
    const rows = (['torso.png', 'head.png', 'ball.png'] as const).map((file) => {
      const got = right.parts.find((p) => p.part === file)?.placement ?? null;
      const slot = file.replace('.png', '');
      return { file, delta: got ? poseDelta(got, want(slot)) : null };
    });
    const recovered = rows.every((r) => r.delta !== null && poseWithin(r.delta));
    say(
      'PO09_THE_SEARCH_WINDOW_IS_A_PROMISE_THE_REPORT_KEEPS',
      inside && stated && recovered,
      `--scale 0.2,0.4: every reported scale inside it = ${inside}, report states it = ${stated}; ` +
        `--scale 1.1,1.25: ${rows.map((r) => `${r.file} ${r.delta ? poseSay(r.delta) : 'no placement'}`).join('  ·  ')}`,
      'a polish free to walk outside the ladder would report a scale nobody searched, and a narrowed window that stopped working would make the flag useless',
    );
  }

  // --- the command ----------------------------------------------------------
  {
    const out = join(fixture.dir, 'pose.json');
    const run = runCli(['pose', '--images', fixture.parts, '--frame', fixture.framePath, '--out', out]);
    let written: { spec?: string; parts?: unknown[] } | null = null;
    if (existsSync(out)) written = JSON.parse(readFileSync(out, 'utf8')) as { spec?: string; parts?: unknown[] };
    const help = runCli(['pose', '--help']);
    const missing = runCli(['pose', '--images', join(fixture.dir, 'nope'), '--frame', fixture.framePath]);
    const ok =
      run.status === 0 &&
      written?.spec === POSE_SPEC &&
      (written.parts?.length ?? 0) === 7 &&
      run.stdout.includes('AMBIG') &&
      run.stdout.includes('REFUSE') &&
      help.status === 0 &&
      help.stdout.includes('--frame') &&
      help.stdout.includes('--max-residual') &&
      missing.status === 2 &&
      missing.stderr.includes('no parts directory at');
    say(
      'PO10_THE_COMMAND_WRITES_ITS_REPORT_AND_REFUSES_A_BAD_PATH',
      ok,
      `pose exit=${String(run.status)} spec=${written?.spec ?? 'none'} parts=${written?.parts?.length ?? 0}; ` +
        `--help exit=${String(help.status)}; missing dir exit=${String(missing.status)} ` +
        `${JSON.stringify(missing.stderr.split('\n')[0])}`,
      'the JSON is the whole product — an agent reads it and never sees the table — and a mistyped directory must not read as an empty pose',
    );
  }

  // --- the same picture, read twice -----------------------------------------
  // The objective divides now (issue #306: the tap is premultiplied, so each
  // colour is weighted by its own material and the sum divided back out), and a
  // division is where a search picks up an order-of-summation dependence. The
  // report is what an agent writes a rig from, so "the same picture twice" has to
  // mean the same numbers and not the same numbers to a tolerance.
  {
    const twice = estimatePose({ imagesDir: fixture.parts, framePath: fixture.framePath });
    const first = JSON.stringify(report.parts);
    const second = JSON.stringify(twice.parts);
    say(
      'PO11_THE_SAME_PICTURE_READ_TWICE_REPORTS_THE_SAME_NUMBERS',
      first === second,
      `${report.parts.length} part(s) re-read from the same frame: ` +
        `${first === second ? 'byte-identical' : `DIFFERENT (${first.length} vs ${second.length} chars)`}`,
      'a placement an agent cannot reproduce is not a measurement, and `src/` is specified to hold no clock and ' +
        'no randomness — this is the assertion that says the arithmetic obeys that too',
    );
  }
}
