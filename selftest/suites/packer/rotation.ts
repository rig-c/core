import { ATLAS_EDIT_TWIN, packInputsOf, runtimePageRect } from '../../support/atlas-fixture-probes.ts';
import { buildContourRig, CONTOUR_ATTACHMENT, CONTOUR_W, CONTOUR_H } from '../../support/contour-probes.ts';
import { emittedMeshes } from '../../support/mesh-geometry-probes.ts';
import { floorProbes } from '../../support/floor-probes.ts';
import { firstFew, probeDetail } from '../../support/report.ts';
import { writeProbeRig } from '../../support/probe-rig.ts';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { TextureAtlas } from '@esotericsoftware/spine-core';
import { compile } from '../../../src/compile.ts';
import { extractRegion, parseAtlasText } from '../../../src/atlas.ts';
import { Plate, readPlate } from '../../../tools/plate.ts';
import { SLIDE_MOTION } from '../../support/slide-probe-motion.ts';
import { writeOpaqueProbeArt, turnedPack } from '../../support/packer-probe-art.ts';
import { samePlate, plateTurned, TURNS } from './turns.ts';
import type { PackerContext } from './context.ts';
import type { checkArrangement } from './arrangement.ts';
import type { checkRenderer } from './renderer.ts';

export function checkRotation(
  { say }: PackerContext,
  { overlayCompile }: ReturnType<typeof checkArrangement>,
  { withBounds, gatePacked }: ReturnType<typeof checkRenderer>,
) {
  // --- PK29-PK31: a pack that TURNS a region (issue #570) ---------------------
  //
  // `extractRegion` refused a rotated region until this issue, on the argument
  // that spine-core holds three irreconcilable opinions about where such a
  // region's texels are. It holds one — `MeshAttachment.computeUVs`, which is
  // also the routine `substituteTexture` already goes through — and two places
  // that do not implement it for every rotation. So the reader transcribes that
  // one, and these three controls are the measurement the argument was standing
  // in for: the bytes come back, the generator that reads them is unmoved, and
  // the figure the card was filed about gets printed instead of raising a
  // refusal inside a measurement.
  const turnParts = packInputsOf(overlayCompile.images);
  const symmetric = turnParts
    .map((part) => ({
      region: part.region,
      plate: readPlate(part.absPath),
    }))
    .map((p) => ({ region: p.region, under: [90, 180, 270].filter((d) => samePlate(plateTurned(p.plate, d), p.plate)) }))
    .filter((p) => p.under.length > 0);
  const liftWrong: string[] = [];
  let liftRegions = 0;
  for (const degrees of TURNS) {
    const pack = turnedPack(turnParts, degrees);
    const parsed = parseAtlasText(readFileSync(pack.atlasPath, 'utf8'));
    const page = readPlate(join(pack.dir, pack.pageName));
    for (const region of parsed.regions) {
      const part = turnParts.find((p) => p.region === region.name.trim());
      if (!part) {
        liftWrong.push(`rotate ${degrees}: "${region.name.trim()}" is on the page and not in the fixture`);
        continue;
      }
      liftRegions++;
      const source = readPlate(part.absPath);
      // A reader that hands back a refusal instead of a drawing is this
      // control's other failure mode and not a crash: it is what the reader did
      // until issue #570, and a run that aborted here would report the reason
      // in a stack trace rather than on the case line.
      let lifted: Plate;
      try {
        lifted = extractRegion(page, region);
      } catch (err) {
        liftWrong.push(`rotate ${degrees}: "${region.name.trim()}" was not lifted at all — ${(err as Error).message}`);
        continue;
      }
      if (lifted.width !== source.width || lifted.height !== source.height) {
        liftWrong.push(
          `rotate ${degrees}: "${region.name.trim()}" lifted ${lifted.width}x${lifted.height} against the ` +
            `${source.width}x${source.height} drawing`,
        );
        continue;
      }
      const at = source.data.findIndex((v, k) => v !== lifted.data[k]);
      if (at >= 0) {
        liftWrong.push(`rotate ${degrees}: "${region.name.trim()}" byte ${at} is ${lifted.data[at]}, the drawing's is ${source.data[at]}`);
      }
    }
  }
  const liftProbes = [
    ...firstFew(liftWrong, 'lift(s)'),
    ...(symmetric.length === 0
      ? []
      : [
          `${symmetric.map((p) => `"${p.region}" is unchanged by a turn of ${p.under.join('/')}`).join('; ')} — a ` +
            'part that survives its own rotation cannot tell a right lift from a wrong one, so the byte comparison ' +
            'above would pass on a reader that turned it the other way',
        ]),
    ...floorProbes(
      [[liftRegions, turnParts.length * TURNS.length, `${liftRegions} region(s) were lifted`]],
      'a run that lifted nothing compared nothing',
    ),
  ];
  const liftHeld = liftProbes.length === 0;
  say(
    'PK29_EVERY_TURN_THE_RUNTIME_DISTINGUISHES_LIFTS_THE_DRAWING_BACK_BYTE_FOR_BYTE',
    liftHeld,
    probeDetail(
      liftHeld,
      liftProbes,
      `${turnParts.length} trimmed part(s) laid out at each of rotate: ${TURNS.join(', ')} — ${liftRegions} lift(s) ` +
        'in all, every one byte-identical to the loose PNG, and no part is its own rotation at any of the three turns',
    ),
    'the claim the refusal was standing in for. `MeshAttachment.computeUVs` states where a region\'s texels are ' +
      'for all four rotations and `extractRegion` is now its inverse, so the proof is byte-identity and not a ' +
      'tolerance. The asymmetry clause is what stops it being vacuous: a checkerboard that happened to be its own ' +
      'half-turn would pass the comparison under a reader that read the turn backwards',
  );

  // PK30 is the card's own case. An authored mesh naming an `image` is MEASURED
  // against that art and never refused (issue #277), and the measurement went
  // through `extractRegion` — so on a pack that turned the region, a function
  // whose doc comment opens "a measurement, never a refusal" ended the build.
  const authoredQuad: Record<string, unknown> = {
    type: 'mesh',
    image: 'blob.png',
    // The left 55% of the window, so the figure is strictly inside 0..1 and the
    // blob's bitten right side is outside the triangles: a quad over all of it
    // would read 100% at every rotation and measure nothing.
    uvs: [0, 0, 0.55, 0, 0.55, 1, 0, 1],
    vertices: [
      -CONTOUR_W / 2,
      CONTOUR_H / 2,
      -CONTOUR_W / 2 + 0.55 * CONTOUR_W,
      CONTOUR_H / 2,
      -CONTOUR_W / 2 + 0.55 * CONTOUR_W,
      -CONTOUR_H / 2,
      -CONTOUR_W / 2,
      -CONTOUR_H / 2,
    ],
    triangles: [0, 3, 2, 0, 2, 1],
  };
  const authored = buildContourRig(authoredQuad);
  const authoredParts = [{ region: 'blob', absPath: authored.artPath }];
  const looseFit = authored.result.meshes.find((m) => m.slot === 'blob');
  const fitAt = (degrees: number, label: number): { coverage?: number; overshoot?: number } | string => {
    const pack = turnedPack(authoredParts, degrees, label, authored.dir);
    try {
      const built = compile({
        ...authored.opts,
        outDir: join(authored.dir, `spine_a${degrees}_${label}`),
        atlasInPath: pack.atlasPath,
      });
      const mesh = built.meshes.find((m) => m.slot === 'blob');
      return mesh === undefined ? 'the build emitted no mesh for "blob"' : { coverage: mesh.coverage, overshoot: mesh.overshoot };
    } catch (err) {
      return `REFUSED: ${(err as Error).message}`;
    }
  };
  const fitRead = TURNS.map((degrees) => [degrees, fitAt(degrees, degrees)] as const);
  // The negative leg: pixels turned one way, `rotate:` claiming another. A reader
  // that ignored the line would print the same figure for these as for the
  // honest packs above, and the control could not tell the two apart.
  const misread = ([[90, 270], [270, 90], [0, 180]] as const).map(([turn, label]) => [turn, label, fitAt(turn, label)] as const);
  const figureOf = (r: { coverage?: number; overshoot?: number } | string): string =>
    typeof r === 'string' ? r : `covers ${((r.coverage ?? 0) * 100).toFixed(2)}%, reaching ${r.overshoot?.toFixed(4) ?? '?'}px past it`;
  const agrees = (r: { coverage?: number; overshoot?: number } | string): boolean =>
    typeof r !== 'string' && r.coverage === looseFit?.coverage && r.overshoot === looseFit?.overshoot;
  const fitProbes = [
    ...(looseFit?.coverage === undefined
      ? ['the loose build reported no fit figure at all, so there is nothing for the turned builds to reproduce']
      : looseFit.coverage <= 0 || looseFit.coverage >= 1
        ? [`the loose build covers ${(looseFit.coverage * 100).toFixed(2)}% — a figure at either end cannot discriminate`]
        : []),
    ...firstFew(
      fitRead.filter(([, r]) => !agrees(r)).map(([degrees, r]) => `rotate ${degrees} read ${figureOf(r)} where the loose build reads ${figureOf({ coverage: looseFit?.coverage, overshoot: looseFit?.overshoot })}`),
      'turn(s)',
    ),
    ...firstFew(
      misread.filter(([, , r]) => agrees(r)).map(([turn, label]) => `a pack turned ${turn} and labelled rotate: ${label} read the loose figure, so the label was not read`),
      'mislabelled pack(s)',
    ),
  ];
  const fitHeld = fitProbes.length === 0;
  say(
    'PK30_AN_AUTHORED_MESH_OVER_A_TURNED_REGION_IS_MEASURED_RATHER_THAN_REFUSED',
    fitHeld,
    probeDetail(
      fitHeld,
      fitProbes,
      `the loose build ${figureOf({ coverage: looseFit?.coverage, overshoot: looseFit?.overshoot })}, and so does the ` +
        `same rig through --atlas-in at each of rotate: ${TURNS.join(', ')}; the three packs whose rotate: line ` +
        `disagrees with their own pixels read ${misread.map(([t, l, r]) => `${t}→${l} ${figureOf(r)}`).join(', ')}`,
    ),
    'the defect issue #570 was filed on: `measureAuthoredFit` promises a figure and never a refusal, and three ' +
      'frames down it called a reader that refused a turned region — so on a foreign pack, where turning is the ' +
      'norm, the promise ended the build. Reproducing the loose figure EXACTLY is the assertion; the mislabelled ' +
      'packs are what make it one, since a figure that ignored the turn would be equally exact and equally wrong',
  );

  // PK31 is the other caller — the one whose refusal was correct where it lived.
  // A `contour` traces the art's alpha, so it is the case where a wrong lift
  // would move real geometry rather than one printed number.
  const contourLoose = buildContourRig(CONTOUR_ATTACHMENT);
  const contourParts = [{ region: 'blob', absPath: contourLoose.artPath }];
  const contourApart: string[] = [];
  for (const degrees of TURNS) {
    const pack = turnedPack(contourParts, degrees, degrees, contourLoose.dir);
    let turnedText: string;
    try {
      turnedText = compile({
        ...contourLoose.opts,
        outDir: join(contourLoose.dir, `spine_c${degrees}`),
        atlasInPath: pack.atlasPath,
      }).skeletonText;
    } catch (err) {
      contourApart.push(`rotate ${degrees}: REFUSED ${(err as Error).message}`);
      continue;
    }
    if (turnedText === contourLoose.result.skeletonText) continue;
    const mine = turnedText.split('\n');
    const theirs = contourLoose.result.skeletonText.split('\n');
    const at = mine.findIndex((line, i) => line !== theirs[i]);
    contourApart.push(`rotate ${degrees}: the skeleton differs first at line ${at + 1}: ${JSON.stringify(mine[at] ?? '')} against ${JSON.stringify(theirs[at] ?? '')}`);
  }
  const contourMesh = emittedMeshes(contourLoose.result.skeletonText).find((m) => m.slot === 'blob');
  const contourProbes = [
    ...firstFew(contourApart, 'turn(s)'),
    ...floorProbes(
      [[contourMesh?.vertexCount ?? 0, 4, `the traced contour has ${contourMesh?.vertexCount ?? 0} vertices`]],
      'a contour of three vertices or fewer is not a silhouette anybody traced',
    ),
  ];
  const contourHeld = contourProbes.length === 0;
  say(
    'PK31_A_GENERATOR_THAT_MEASURES_PIXELS_TRACES_THE_SAME_ART_THROUGH_A_TURNED_PACK',
    contourHeld,
    probeDetail(
      contourHeld,
      contourProbes,
      `the ${contourMesh?.vertexCount ?? 0}-vertex contour traced off the loose PNG is emitted byte for byte by a ` +
        `build through --atlas-in at each of rotate: ${TURNS.join(', ')} — the whole skeleton, not the mesh alone`,
    ),
    'the refusal was right for THIS caller and that is what made it plausible: a contour is geometry rigc asserts ' +
      'about somebody\'s art, so a lift that turned the drawing the wrong way would emit a wrong silhouette under ' +
      'a green gate. The claim is therefore the strongest available one — how the art was delivered changes not ' +
      'one byte of the artifact — rather than a tolerance on the traced outline',
  );

  // --- PK56-PK57: the rectangle a turned region occupies ON ITS PAGE (#579) ---
  //
  // `bounds:` states the kept rectangle in the DRAWING's orientation, so a region
  // a packer turned a quarter covers `height x width` of the page. Two readers in
  // `src/validate.ts` transposed at 90 and NOT at 270, under a comment reading
  // "spine-core transposes a region's extent at 90 and not at 270 when it derives
  // the UVs, so the rectangle ON THE PAGE follows the same rule". The premise is
  // about `u2`/`v2`, which `MeshAttachment.computeUVs` never reads for an atlas
  // region; the page rectangle is a different quantity and is transposed at both
  // quarter turns. All four readers of it now call `pageFootprint`.
  //
  // ⭐ The two cases are the two things that rectangle is USED for, and only one
  // of them is what the card assumed. PK56 is the rectangle the overlap clause
  // PRINTS beside a failure — A06's until issue #1099, A49's since, which reads
  // a turned region as its whole rectangle (`src/assertions/footprints.ts`). PK57 is the rectangle A19 OPENS — a scan that walks past the drawing
  // into the transparent gutter finds its texel there and names nothing, so this
  // one is an assertion's own verdict and not a diagnostic.
  //
  // The population is `turnedPack`'s and not the corpus's, and that is measured
  // rather than assumed: see `PKR39`, where the only corpus region packed at 270
  // is square and therefore cannot tell the two rules apart.
  const footRectIn = (detail: string): Map<string, string> => {
    const out = new Map<string, string>();
    for (const m of detail.matchAll(/"([^"]+)" \((\d+,\d+ \d+x\d+)\)/g)) out.set(m[1], m[2]);
    return out;
  };
  const footWrong: string[] = [];
  const footByTurn = new Map<number, Map<string, string>>();
  let footNamed = 0;
  let footDiscriminating = 0;
  for (const degrees of TURNS) {
    const pack = turnedPack(turnParts, degrees);
    const text = readFileSync(pack.atlasPath, 'utf8');
    const regions = new TextureAtlas(text).regions;
    // PK20's structural move, so the overlap clause fires and PRINTS both
    // rectangles: the second region onto the first's origin. No measured
    // literal — the origin is read off the region it is moved onto, and the
    // sizes off the region being moved.
    const overlapped = withBounds(
      text,
      regions[1].name.trim(),
      regions[0].x,
      regions[0].y,
      regions[1].width,
      regions[1].height,
    );
    const report = gatePacked(pack.dir, overlapped, overlayCompile, 'rig-play', ATLAS_EDIT_TWIN);
    const printed = new Map<string, string>();
    for (const f of report.failures) {
      if (f.assertion !== 'A49_PACKED_FOOTPRINTS_DO_NOT_OVERLAP' || !f.detail.includes('overlap on page')) continue;
      for (const [name, rect] of footRectIn(f.detail)) printed.set(name, rect);
    }
    footByTurn.set(degrees, printed);
    // Re-parsed from the atlas A06 was handed, so the oracle reads the same
    // geometry the assertion did — and it is the RUNTIME's answer, never
    // `pageFootprint`'s. See `runtimePageRect`.
    for (const region of new TextureAtlas(overlapped).regions) {
      const name = region.name.trim();
      const rect = printed.get(name);
      if (rect === undefined) continue;
      footNamed++;
      const at = runtimePageRect(region);
      const want = `${at.x},${at.y} ${at.width}x${at.height}`;
      // A square region occupies the same rectangle under either rule, so it is
      // counted but cannot carry the claim.
      const turned = degrees === 90 || degrees === 270;
      if (turned && region.width !== region.height) footDiscriminating++;
      if (rect !== want) {
        footWrong.push(
          `rotate ${degrees}: A49 names "${name}" at ${rect} where the runtime samples ${want} for its ` +
            `${region.width}x${region.height} drawing`,
        );
      }
    }
  }
  // The same parts at the two quarter turns occupy the same page rectangle, so
  // the two readings have to be the same reading. This is the clause the 90-only
  // transposition fails while every other one still holds.
  const quarterApart = [...(footByTurn.get(90) ?? new Map<string, string>())].flatMap(([name, rect]) => {
    const other = footByTurn.get(270)?.get(name);
    return other === rect ? [] : [`"${name}" is ${rect} at rotate 90 and ${other ?? 'unnamed'} at rotate 270`];
  });
  const footProbes = [
    ...firstFew(footWrong, 'rectangle(s)'),
    ...firstFew(quarterApart, 'region(s)'),
    ...floorProbes(
      [
        [footNamed, TURNS.length * 2, `A49 printed ${footNamed} rectangle(s) in all`],
        [footDiscriminating, 1, `${footDiscriminating} of them are a quarter turn of a non-square drawing`],
      ],
      'a rectangle nobody printed, or one that is square at a quarter turn, cannot tell the two rules apart',
    ),
  ];
  const footHeld = footProbes.length === 0;
  say(
    'PK56_THE_PAGE_RECTANGLE_A49_NAMES_FOR_A_TURNED_REGION_IS_THE_ONE_THE_PAGE_HOLDS',
    footHeld,
    probeDetail(
      footHeld,
      footProbes,
      `${footNamed} rectangle(s) printed across rotate: ${TURNS.join(', ')}, each one the page rectangle ` +
        `MeshAttachment.computeUVs samples for that region — ${footDiscriminating} of them a quarter turn of a ` +
        'non-square drawing, and every region named at both quarter turns named with the same rectangle',
    ),
    'the message is the UI, so a rectangle in it is a measurement and not decoration: a reader repairing an ' +
      'overlapping pack moves a region by the numbers this line gives. The 90-against-270 clause is what makes ' +
      'the case two-sided — the transposition was there and applied to one turn, so a control that only asked ' +
      '"is it transposed" would have been green on the defect',
  );

  // PK57 is the same rectangle on the other site, and the reason this card was
  // not the cosmetic one it was filed as. A19 opens the rectangle and stops at
  // the first transparent texel it finds.
  const turnedOpaqueDirs = writeProbeRig();
  writeOpaqueProbeArt(turnedOpaqueDirs);
  writeFileSync(join(turnedOpaqueDirs.dir, 'probe.motion.json'), `${JSON.stringify(SLIDE_MOTION, null, 2)}\n`);
  const turnedOpaqueResult = compile({
    rigPath: turnedOpaqueDirs.rigPath,
    motionPath: join(turnedOpaqueDirs.dir, 'probe.motion.json'),
    outDir: turnedOpaqueDirs.outDir,
    imagesDir: turnedOpaqueDirs.dir,
  });
  const opaqueNames = turnedOpaqueResult.images.map((img) => img.region);
  const scanWrong: string[] = [];
  let scanNamed = 0;
  let scanDiscriminating = 0;
  for (const degrees of TURNS) {
    const pack = turnedPack(packInputsOf(turnedOpaqueResult.images), degrees);
    const text = readFileSync(pack.atlasPath, 'utf8');
    const report = gatePacked(pack.dir, text, turnedOpaqueResult, 'rig-play', ATLAS_EDIT_TWIN);
    const named = new Map<string, string>();
    for (const f of report.failures) {
      if (f.assertion !== 'A19_OVERLAY_PNGS_HAVE_ALPHA') continue;
      const m = /part "([^"]+)" is opaque in every one of its (\d+x\d+) texels/.exec(f.detail);
      if (m) named.set(m[1], m[2]);
    }
    for (const region of new TextureAtlas(text).regions) {
      const name = region.name.trim();
      if (!opaqueNames.includes(name)) continue;
      // The runtime's answer, not `pageFootprint`'s — see `runtimePageRect`.
      const at = runtimePageRect(region);
      const want = `${at.width}x${at.height}`;
      if ((degrees === 90 || degrees === 270) && region.width !== region.height) scanDiscriminating++;
      const rect = named.get(name);
      if (rect === undefined) {
        scanWrong.push(
          `rotate ${degrees}: A19 said nothing about "${name}", which is opaque in every one of the ${want} ` +
            'texels it covers — the scan walked off the drawing into the gutter and found its transparent texel there',
        );
        continue;
      }
      scanNamed++;
      if (rect !== want) scanWrong.push(`rotate ${degrees}: A19 names "${name}" over ${rect} texels where it covers ${want}`);
    }
  }
  const scanProbes = [
    ...firstFew(scanWrong, 'part(s)'),
    ...floorProbes(
      [
        [scanNamed, TURNS.length * opaqueNames.length, `A19 named ${scanNamed} opaque part(s)`],
        [scanDiscriminating, 1, `${scanDiscriminating} region(s) are a quarter turn of a non-square drawing`],
      ],
      'a part A19 never named, or a square one at a quarter turn, cannot tell the two rules apart',
    ),
  ];
  const scanHeld = scanProbes.length === 0;
  say(
    'PK57_A19_OPENS_THE_RECTANGLE_THE_PAGE_HOLDS_SO_A_TURNED_OPAQUE_PART_IS_STILL_NAMED',
    scanHeld,
    probeDetail(
      scanHeld,
      scanProbes,
      `${opaqueNames.length} fully opaque part(s) — ${opaqueNames.join(', ')} — on one shared page at each of ` +
        `rotate: ${TURNS.join(', ')}: A19 named every one of the ${scanNamed}, over exactly the texels ` +
        `MeshAttachment.computeUVs samples for its region, ${scanDiscriminating} of those readings a quarter ` +
        'turn of a non-square drawing',
    ),
    'the card this came from reasoned that a wrong rectangle here could only degrade a diagnostic printed beside ' +
      'A06\'s rotation refusal, which already fails any turned region under this profile. Measurement refutes it: ' +
      'the scan walks the rectangle, so one wider than the drawing reaches the transparent gutter, takes that ' +
      'texel for the part\'s own and returns. Two solid rectangles on one page were measured GREEN by A19 at ' +
      'rotate: 270 and red at 0, 90 and 180 — the same pixels, the same assertion, opposite verdicts',
  );

  return { turnParts, turnedOpaqueDirs, turnedOpaqueResult };
}
