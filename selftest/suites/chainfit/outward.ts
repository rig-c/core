import { type PosePlacementTruth } from '../../support/pose-fixture-helpers.ts';
import { probeDetail } from '../../support/report.ts';
import { runCli } from '../../support/run-cli.ts';
import { ChainFitError, type ChainFitReport, estimateChainFit, DEFAULT_MIN_VISIBLE, CHAINFIT_SPEC } from '../../../src/chainfit.ts';
import { estimatePose } from '../../../src/pose.ts';
import { type SpineSkeletonJson, type SpineRegionAttachment } from '../../../src/types.ts';
import { mkdirSync, writeFileSync, copyFileSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { type ChainFitFixture } from './fixture.ts';
import { CHAINFIT_TOLERANCE, chainFitDelta, chainFitSay, chainFitWithin, partOf } from './measurements.ts';

export function runOutward(fixture: ChainFitFixture, say: (name: string, ok: boolean, detail: string, why: string) => void): ChainFitReport {
  // Use numeric tokens directly. JSON.stringify would turn either infinity into null.
  {
    const faults: string[] = [];
    const candidatePath = join(fixture.dir, 'overflow.json');
    const original = readFileSync(join(fixture.candidate, 'skeleton.json'), 'utf8');
    for (const [target, token, expected] of [
      ['bone', '1e999', 'bone "root".scaleX is Infinity; expected a finite number'],
      ['region', '-1e999', 'slot "wing_l" attachment "wing_l".x is -Infinity; expected a finite number'],
      ['region', 'null', 'slot "wing_l" attachment "wing_l".x is null; expected a finite number'],
    ] as const) {
      const skel = JSON.parse(original) as SpineSkeletonJson;
      if (target === 'bone') Object.assign(skel.bones[0], { scaleX: 'TOKEN' });
      else Object.assign(skel.skins[0].attachments.wing_l.wing_l, { x: 'TOKEN' });
      writeFileSync(candidatePath, JSON.stringify(skel).replace('"TOKEN"', token));
      try {
        estimateChainFit({ candidatePath, imagesDir: fixture.parts, framePath: fixture.setupPath });
        faults.push(`accepted ${target} ${token}`);
      } catch (err) {
        if (!(err instanceof ChainFitError) || err.message !== expected) faults.push(String(err));
      }
    }
    say(
      'CF22_INVALID_SETUP_FIELDS_CANNOT_TAKE_DEFAULTS',
      faults.length === 0,
      faults.length ? faults.join(', ') : 'bone scale overflow, region offset overflow to -Infinity and explicit null refused by field',
      'a supplied transform must be finite before a chain can use its setup pose',
    );
  }
  const wantSetup = (slot: string): PosePlacementTruth => {
    const t = fixture.setupTruth.get(slot);
    if (!t) throw new Error(`internal: the fixture posed no slot "${slot}" at setup`);
    return t;
  };
  const wantPosed = (slot: string): PosePlacementTruth => {
    const t = fixture.posedTruth.get(slot);
    if (!t) throw new Error(`internal: the fixture posed no slot "${slot}"`);
    return t;
  };
  /**
   * The parts `pose` cannot answer on this frame, and therefore the ones the chain
   * has to buy: the arm straddles the trunk's edge, and the two wings are one
   * plate in two places, which `pose` is right to call ambiguous.
   */
  const BOUGHT = ['arm', 'wing_l', 'wing_r'];

  // --- the geometry, on its own ---------------------------------------------
  //
  // ⭐ The control the whole file rests on. One anchor is pinned to the trunk's
  // OWN truth and the hinge window is shut, so nothing is searched and nothing is
  // masked out of a search: what is left is the composition — bone offsets,
  // attachment offsets, the y flip and the units-per-pixel the anchor implies —
  // against the renderer's own posed quads. A sign error anywhere in it shows up
  // here as tens of pixels and nowhere else as anything at all.
  {
    const anchorPath = join(fixture.dir, 'anchor-setup.json');
    const base = estimatePose({
      imagesDir: fixture.parts,
      framePath: fixture.setupPath,
      parts: [join(fixture.parts, 'trunk.png')],
    });
    const truth = wantSetup('trunk');
    for (const part of base.parts) {
      if (part.part !== 'trunk.png' || part.placement === null) continue;
      part.placement = { ...part.placement, x: truth.x, y: truth.y, rotationDeg: truth.rotationDeg, scale: truth.scale, residual: 0, unexplained: 0 };
      part.refusal = null;
      part.ambiguous = false;
    }
    writeFileSync(anchorPath, `${JSON.stringify(base, null, 1)}\n`);

    const report = estimateChainFit({
      candidatePath: fixture.candidate,
      imagesDir: fixture.parts,
      framePath: fixture.setupPath,
      anchorPath,
      hinge: { minDeg: 0, maxDeg: 0 },
    });
    const rows = [...fixture.fileOfSlot.keys()].map((slot) => {
      const got = partOf(report, slot).placement;
      return { slot, delta: got === null ? null : chainFitDelta(got, wantSetup(slot)) };
    });
    const worst = rows.reduce((a, r) => Math.max(a, r.delta?.translate ?? Infinity), 0);
    const worstRot = rows.reduce((a, r) => Math.max(a, r.delta?.rotateDeg ?? Infinity), 0);
    say(
      'CF01_THE_CHAIN_COMPOSITION_REPRODUCES_THE_RENDERER',
      worst <= 0.02 && worstRot <= 0.02,
      `one anchor on trunk, hinge window shut: worst Δpos ${worst.toFixed(4)}px, worst Δrot ${worstRot.toFixed(4)}° over ` +
        `${rows.length} slots (${rows.map((r) => `${r.slot} ${r.delta ? chainFitSay(r.delta) : 'no placement'}`).join(' · ')})`,
      'every hinge below is measured through this composition, so a sign or a y-flip error here would be reported as a confident wrong pose everywhere else',
    );
  }

  // --- the instrument, on the posed frame -----------------------------------
  const posed = estimateChainFit({
    candidatePath: fixture.candidate,
    imagesDir: fixture.parts,
    framePath: fixture.posedPath,
  });
  const poseOnly = estimatePose({ imagesDir: fixture.parts, framePath: fixture.posedPath });

  {
    const readRow = (report: ChainFitReport, slot: string): {
      slot: string;
      role: string;
      depth: number;
      refusal: string | null;
      eligible: boolean | null;
      delta: { translate: number; rotateDeg: number } | null;
      hingeErr: number;
      visible: number;
      residual: number;
    } => {
      const part = partOf(report, slot);
      const hinge = part.placement?.hingeDeg ?? null;
      const truth = fixture.truthHinge.get(part.bone.name) ?? 0;
      return {
        slot,
        role: part.role,
        depth: part.bone.depth,
        refusal: part.refusal?.reason ?? null,
        eligible: part.anchorVerdict?.eligible ?? null,
        delta: part.placement === null ? null : chainFitDelta(part.placement, wantPosed(slot)),
        hingeErr: hinge === null ? Infinity : Math.abs(((hinge - truth + 540) % 360) - 180),
        visible: part.placement?.visibleShare ?? 0,
        residual: part.placement?.residual ?? 1,
      };
    };
    const good = (r: ReturnType<typeof readRow>): boolean =>
      r.role === 'chain' && r.refusal === null && r.delta !== null && chainFitWithin(r.delta) && r.hingeErr <= CHAINFIT_TOLERANCE.hingeDeg;
    const rows = BOUGHT.map((slot) => readRow(posed, slot));
    // Every one of these has to be a part the anchor pass declined, or the control
    // is measuring `pose` and reporting it as a chain fit.
    const declined = rows.every((r) => r.eligible === false);

    // ⭐ And one run anchored on the trunk ALONE, so nothing distal can anchor and
    // `hand` has to arrive two links out — the depth the walk exists for.
    const anchorPath = join(fixture.dir, 'anchor-posed.json');
    writeFileSync(
      anchorPath,
      `${JSON.stringify(
        estimatePose({ imagesDir: fixture.parts, framePath: fixture.posedPath, parts: [join(fixture.parts, 'trunk.png')] }),
        null,
        1,
      )}\n`,
    );
    const trunkOnly = estimateChainFit({
      candidatePath: fixture.candidate,
      imagesDir: fixture.parts,
      framePath: fixture.posedPath,
      anchorPath,
    });
    const deep = readRow(trunkOnly, 'hand');
    say(
      'CF02_A_PARTIALLY_OCCLUDED_CHILD_IS_RECOVERED_FROM_ITS_PARENT',
      rows.every(good) && declined && good(deep) && deep.depth === 2,
      rows
        .map(
          (r) =>
            `${r.slot} depth ${r.depth} ${r.delta ? chainFitSay(r.delta) : 'no placement'} Δhinge ` +
            `${r.hingeErr.toFixed(2)}° visible ${(r.visible * 100).toFixed(0)}% residual ${r.residual.toFixed(4)} ` +
            `(pose eligible=${String(r.eligible)})${r.refusal ? ` REFUSED ${r.refusal}` : ''}`,
        )
        .join('  ·  ') +
        `  ·  anchored on the trunk alone: hand depth ${deep.depth} ${deep.delta ? chainFitSay(deep.delta) : 'no placement'} ` +
        `Δhinge ${deep.hingeErr.toFixed(2)}° visible ${(deep.visible * 100).toFixed(0)}%`,
      'this is the whole claim — the parts pose refuses become readable by hanging them off a parent it does not refuse, however many links out they are',
    );
  }

  // --- the mask, measured against the instrument that does not have one ------
  //
  // 🚨 `pose` IS the negative control here, and a shipped one rather than a
  // switch added for the test: same objective, same frame, same art, occluders
  // left in the denominator. If masking bought nothing, the two would agree.
  {
    const rows = BOUGHT.map((slot) => {
      const mine = partOf(posed, slot).placement;
      const file = fixture.fileOfSlot.get(slot) ?? '';
      const theirs = poseOnly.parts.find((p) => p.part === file);
      return {
        slot,
        mine: mine?.residual ?? 1,
        visible: mine?.visibleShare ?? 0,
        theirs: theirs?.placement?.residual ?? 1,
        theirsUnexplained: theirs?.placement?.unexplained ?? 1,
        theirsRefused: theirs?.refusal !== null && theirs?.refusal !== undefined,
        theirsAmbiguous: theirs?.ambiguous ?? false,
      };
    });
    // The claim is directional and per part: with the occluder taken out of the
    // denominator every one of these reads better than it does with it left in.
    const better = rows.every((r) => r.mine < r.theirs);
    const partial = rows.every((r) => r.visible < 1);
    say(
      'CF03_THE_MASK_IS_LOAD_BEARING_AND_POSE_IS_THE_CONTROL',
      better && partial,
      rows
        .map(
          (r) =>
            `${r.slot} chainfit ${r.mine.toFixed(4)} on ${(r.visible * 100).toFixed(0)}% visible vs pose ` +
            `${r.theirs.toFixed(4)} (unexplained ${(r.theirsUnexplained * 100).toFixed(0)}%` +
            `${r.theirsRefused ? ', refused' : ''}${r.theirsAmbiguous ? ', ambiguous' : ''})`,
        )
        .join('  ·  '),
      'a residual that did not improve when the occluders left the denominator would mean the mask is not being applied',
    );
  }

  // --- the heavy-occlusion control ------------------------------------------
  //
  // ⚠️ Two outcomes are correct and the third is not. `buried` sits inside the
  // trunk's own footprint, so either the sliver that shows is enough to rank the
  // truth first, or it is not and the instrument says so by name and by number.
  // Reporting a confident wrong hinge is the failure this control exists for.
  {
    const part = partOf(posed, 'buried');
    const placement = part.placement;
    const delta = placement === null ? null : chainFitDelta(placement, wantPosed('buried'));
    const share = placement?.visibleShare ?? 0;
    const recovered = delta !== null && chainFitWithin(delta);
    const refusedByName =
      part.refusal?.reason === 'occluded' &&
      part.refusal.detail.includes(String(posed.search.minVisible)) &&
      part.refusal.detail.includes(`${(share * 100).toFixed(1)}%`) &&
      placement !== null;
    say(
      'CF04_A_HEAVY_OCCLUDER_RANKS_THE_TRUTH_FIRST_OR_REFUSES_BY_NAME',
      recovered || refusedByName,
      `buried is ${(share * 100).toFixed(1)}% visible (${placement?.scoredPixels ?? 0} px scored): ` +
        `${delta ? chainFitSay(delta) : 'no placement'}, refusal ${part.refusal?.reason ?? 'none'}; ` +
        `recovered=${recovered} refused-by-name=${refusedByName}. ${part.refusal?.detail ?? ''}`,
      'a sliver of a part is not a measurement of that part, and the one answer that must never come back is a confident wrong one',
    );
  }

  // --- one degree of freedom, proved by pinning it --------------------------
  //
  // 🚨 The deliberate break for the DOF claim. A four-degree-of-freedom search
  // cannot be pinned by one flag: if `--hinge 12,12` still moves a part's centre
  // or its scale, then something other than the hinge is being searched.
  {
    const pinned = estimateChainFit({
      candidatePath: fixture.candidate,
      imagesDir: fixture.parts,
      framePath: fixture.posedPath,
      hinge: { minDeg: 12, maxDeg: 12 },
    });
    const chain = pinned.parts.filter((p) => p.role === 'chain' && p.placement !== null);
    const allPinned = chain.every((p) => Math.abs((p.placement?.hingeDeg ?? 0) - 12) <= 1e-6 || p.placement?.hingeDeg === 0);
    const searched = chain.filter((p) => Math.abs((p.placement?.hingeDeg ?? 0) - 12) <= 1e-6);
    const anchorScale = partOf(pinned, 'trunk').placement?.scale ?? 0;
    const sameScale = chain.every((p) => Math.abs((p.placement?.scale ?? 0) / anchorScale - 1) <= 1e-6);
    const stated =
      pinned.search.hinge.minDeg === 12 &&
      pinned.search.hinge.maxDeg === 12 &&
      chain.every((p) => p.bone.window.hingeMinDeg === 12 && p.bone.window.hingeMaxDeg === 12);
    // ⚠️ The parenthetical this replaced said "(the rest were below the
    // visibility floor and kept the rig's own 0°)" unconditionally, and on the
    // green run there IS no rest: the line read "4 of 4 … (the rest were …)",
    // describing an empty set as though it were a population. Planted at
    // `--hinge 11,13` the same sentence read "0 of 4 … (the rest were below the
    // visibility floor …)" over four parts that all carried a placement and so
    // were above that floor by construction — false in both directions, on
    // green and on red (issue #519). The complement is a subtraction the case
    // already had, so it is stated rather than asserted.
    const unsearched = chain.filter((p) => !searched.includes(p));
    const cf05Probes = [
      ...(allPinned
        ? []
        : [
            `${unsearched.filter((p) => p.placement?.hingeDeg !== 0).length} chain part(s) report a hinge that is ` +
              `neither the pinned 12° nor the rig's own 0° — ${unsearched
                .filter((p) => p.placement?.hingeDeg !== 0)
                .map((p) => `${p.bone.name} ${(p.placement?.hingeDeg ?? 0).toFixed(4)}°`)
                .join(', ')} — so something other than the hinge was searched`,
          ]),
      ...(searched.length > 0 ? [] : ['not one chain part reported the pinned hinge, so the pin was never exercised']),
      ...(sameScale ? [] : [`a chain part's scale left the anchor's ${anchorScale.toFixed(5)}, which one degree of freedom cannot move`]),
      ...(stated ? [] : ['the window the search ran under is not the window the report restates per part']),
    ];
    const cf05Held = cf05Probes.length === 0;
    say(
      'CF05_ONLY_THE_HINGE_IS_SEARCHED_AND_THE_WINDOW_IS_A_PROMISE',
      cf05Held,
      probeDetail(
        cf05Held,
        cf05Probes,
        `--hinge 12,12: ${searched.length} of ${chain.length} chain part(s) report hinge 12° exactly and ` +
          `${unsearched.length} kept the rig's own 0°, every scale equal to the anchor's ${anchorScale.toFixed(5)} ` +
          `= ${sameScale}, window restated per part = ${stated}`,
      ),
      'the DOF reduction is the reason this instrument is affordable at all; a polish free to leave the window would report an answer nobody searched',
    );
  }

  // --- duplication, which the structure resolves ----------------------------
  {
    const wingFile = 'wing.png';
    const theirs = poseOnly.parts.find((p) => p.part === wingFile);
    const left = partOf(posed, 'wing_l');
    const right = partOf(posed, 'wing_r');
    const leftDelta = left.placement === null ? null : chainFitDelta(left.placement, wantPosed('wing_l'));
    const rightDelta = right.placement === null ? null : chainFitDelta(right.placement, wantPosed('wing_r'));
    const ok =
      (theirs?.ambiguous ?? false) &&
      !left.ambiguous &&
      !right.ambiguous &&
      leftDelta !== null &&
      rightDelta !== null &&
      chainFitWithin(leftDelta) &&
      chainFitWithin(rightDelta);
    say(
      'CF06_TWO_IDENTICAL_LIMBS_STOP_BEING_AMBIGUOUS_ONCE_THEY_HAVE_PIVOTS',
      ok,
      `pose on ${wingFile}: ambiguous=${theirs?.ambiguous ?? false} with ${theirs?.alternates.length ?? 0} alternate(s); ` +
        `chainfit wing_l ${leftDelta ? chainFitSay(leftDelta) : 'none'} ambiguous=${left.ambiguous}, ` +
        `wing_r ${rightDelta ? chainFitSay(rightDelta) : 'none'} ambiguous=${right.ambiguous}`,
      'one plate in two places is the ambiguity pose is right to report, and the thing a rig removes: two pivots, two arcs, one answer each',
    );
  }

  // --- the visibility floor, with the floor turned off ----------------------
  //
  // The break for CF04's refusal: with `--min-visible 0` the same sliver is
  // searched and answered, so the floor is what stops a number from being printed
  // rather than a coincidence of this fixture.
  {
    const open = estimateChainFit({
      candidatePath: fixture.candidate,
      imagesDir: fixture.parts,
      framePath: fixture.posedPath,
      minVisible: 0,
    });
    const closed = partOf(posed, 'buried');
    const opened = partOf(open, 'buried');
    const floorHeld = closed.refusal?.reason === 'occluded' || (closed.placement !== null && closed.placement.visibleShare >= posed.search.minVisible);
    const floorLifted = opened.refusal?.reason !== 'occluded';
    const stated = open.search.minVisible === 0 && posed.search.minVisible === DEFAULT_MIN_VISIBLE;
    say(
      'CF07_THE_VISIBILITY_FLOOR_IS_WHAT_REFUSES_AND_IT_IS_A_REPORTED_FIELD',
      floorHeld && floorLifted && stated,
      // ⚠️ `RD02`'s line rather than `probeDetail` (issue #498). Of the three
      // bound terms the sentence already carries the readings behind two, and
      // exactly one value went unread: `open.search.minVisible`, which reached
      // the line as the TYPED `0` of the flag that was asked for rather than
      // the floor the report says it searched at. Planted with `??` written as
      // `||` — the falsy-zero bug that swallows `--min-visible 0` — it printed
      // `--min-visible 0: refusal occluded` on a run that had searched at the
      // default. One missing value with correct siblings is a line, not a list.
      `default floor ${posed.search.minVisible} (shipped default ${DEFAULT_MIN_VISIBLE}): buried refusal ` +
        `${closed.refusal?.reason ?? 'none'} at ` +
        `${((closed.placement?.visibleShare ?? 0) * 100).toFixed(1)}% visible; asked for --min-visible 0 and the ` +
        `report states ${open.search.minVisible}: refusal ${opened.refusal?.reason ?? 'none'}`,
      'a floor nobody has seen lift is not a floor, and a caller who wants the sliver has to be able to ask for it',
    );
  }

  // --- no anchor, no answer -------------------------------------------------
  {
    const blank = estimateChainFit({
      candidatePath: fixture.candidate,
      imagesDir: fixture.parts,
      framePath: fixture.blankPath,
    });
    const every = blank.parts.every(
      (p) => p.refusal?.reason === 'no-anchor' && p.placement === null && p.role === 'unplaced' && p.refusal.detail.includes(p.bone.name),
    );
    const anchored = blank.anchor.anchored.length === 0;
    say(
      'CF08_WITH_NOTHING_TO_ANCHOR_ON_EVERY_PART_IS_REFUSED_BY_NAME',
      every && anchored,
      `a frame with nothing in it: ${blank.parts.length} part(s), all no-anchor = ${every}, anchors found ` +
        `${blank.anchor.anchored.length}; first detail ${JSON.stringify(blank.parts[0]?.refusal?.detail ?? '')}`,
      'a chain fit is only as good as its trunk, so "I had nothing to hang this on" has to be a named refusal and not a placement',
    );
  }

  // --- geometry this instrument does not model ------------------------------
  //
  // Forged rather than authored: rigc will not emit a sheared bone or a
  // non-uniform region, and those are exactly the shapes a foreign editor export
  // arrives with. Each has to be refused by name and by object.
  {
    const forgedDir = join(fixture.dir, 'forged');
    mkdirSync(forgedDir, { recursive: true });
    copyFileSync(join(fixture.candidate, 'skeleton.atlas'), join(forgedDir, 'skeleton.atlas'));
    const skel = JSON.parse(readFileSync(join(fixture.candidate, 'skeleton.json'), 'utf8')) as SpineSkeletonJson;
    for (const bone of skel.bones) if (bone.name === 'wing_r') bone.shearX = 12;
    const attachments = skel.skins[0].attachments;
    attachments.hand = { hand: { type: 'mesh', uvs: [0, 0, 1, 0, 1, 1], triangles: [0, 1, 2], vertices: [0, 0, 1, 0, 1, 1], hull: 3, width: 12, height: 12 } };
    const wingL = attachments.wing_l.wing_l as SpineRegionAttachment;
    wingL.path = 'not-a-file-in-the-parts-directory';
    writeFileSync(join(forgedDir, 'skeleton.json'), `${JSON.stringify(skel, null, 1)}\n`);

    const forged = estimateChainFit({
      candidatePath: forgedDir,
      imagesDir: fixture.parts,
      framePath: fixture.posedPath,
    });
    const sheared = forged.parts.find((p) => p.slot === 'wing_r');
    const missing = forged.parts.find((p) => p.slot === 'wing_l');
    const mesh = forged.caveats.some((c) => c.includes('"hand"') && c.includes('mesh'));
    const ok =
      sheared?.refusal?.reason === 'unsupported-geometry' &&
      sheared.refusal.detail.includes('shear') &&
      sheared.refusal.detail.includes('wing_r') &&
      sheared.placement === null &&
      missing?.refusal?.reason === 'no-part-image' &&
      missing.refusal.detail.includes('not-a-file-in-the-parts-directory') &&
      mesh;
    say(
      'CF09_GEOMETRY_THIS_CANNOT_COMPOSE_IS_REFUSED_BY_NAME_AND_BY_OBJECT',
      ok,
      `sheared bone: ${sheared?.refusal?.reason ?? 'none'} ${JSON.stringify(sheared?.refusal?.detail ?? '')}; ` +
        `missing image: ${missing?.refusal?.reason ?? 'none'}; mesh attachment named in caveats = ${mesh}`,
      'shear and a non-uniform scale are not similarities, so composing through them would put a plausible number on geometry this file does not model',
    );
  }

  // --- the command ----------------------------------------------------------
  {
    const out = join(fixture.dir, 'chainfit.json');
    const run = runCli([
      'chainfit',
      '--candidate',
      fixture.candidate,
      '--images',
      fixture.parts,
      '--frame',
      fixture.posedPath,
      '--out',
      out,
    ]);
    let written: { spec?: string; parts?: unknown[] } | null = null;
    if (existsSync(out)) written = JSON.parse(readFileSync(out, 'utf8')) as { spec?: string; parts?: unknown[] };
    const help = runCli(['chainfit', '--help']);
    const missing = runCli(['chainfit', '--candidate', join(fixture.dir, 'nope'), '--images', fixture.parts, '--frame', fixture.posedPath]);
    const clash = runCli([
      'chainfit',
      '--candidate',
      fixture.candidate,
      '--images',
      fixture.parts,
      '--frame',
      fixture.posedPath,
      '--anchor',
      join(fixture.dir, 'anchor-setup.json'),
      '--scale',
      '1,1',
    ]);
    const ok =
      run.status === 0 &&
      written?.spec === CHAINFIT_SPEC &&
      (written.parts?.length ?? 0) === 7 &&
      run.stdout.includes('ANCHOR') &&
      run.stdout.includes('CHAIN ') &&
      help.status === 0 &&
      help.stdout.includes('--hinge') &&
      help.stdout.includes('--min-visible') &&
      help.stdout.includes('--anchor') &&
      missing.status === 2 &&
      missing.stderr.includes('nothing at') &&
      clash.status === 2 &&
      clash.stderr.includes('--scale and --rotation size the internal anchor pass');
    say(
      'CF10_THE_COMMAND_WRITES_ITS_REPORT_AND_REFUSES_A_CONTRADICTION',
      ok,
      `chainfit exit=${String(run.status)} spec=${written?.spec ?? 'none'} parts=${written?.parts?.length ?? 0}; ` +
        `--help exit=${String(help.status)}; missing candidate exit=${String(missing.status)}; ` +
        `--anchor with --scale exit=${String(clash.status)} ${JSON.stringify(clash.stderr.split('\n')[0])}`,
      'the JSON is the whole product, and a flag pair that cannot both mean anything has to say so instead of quietly ignoring one of them',
    );
  }

  return posed;
}
