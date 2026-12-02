import { gateProbe } from '../support/gate-probe.ts';
import { harnessTemp } from '../support/harness-temp.ts';
import { ARTICULATED, optsForFixture } from '../support/legacy-fixtures.ts';
import {
  A19,
  manifestBaseAndOverlay,
  gateLooseAndPacked,
  privateFixtureCopy,
  stagelessOptionsFor,
} from '../support/loose-packed-probes.ts';
import { buildRootIn } from '../support/omission-builds.ts';
import { writeProbeRig } from '../support/probe-rig.ts';
import { reportCase, probeDetail } from '../support/report.ts';
import { runCli } from '../support/run-cli.ts';
import { STATIC_MOTION } from '../support/static-motion.ts';
import { validate } from '../support/supplier-journal.ts';
import { writeTypedPng, writeGreyAlphaPng, writeSolidRgbaPng } from '../support/typed-png-probes.ts';
import { readPngInfo } from '../../src/png.ts';
import { PNG_SIGNATURE, pngChunk, readPlate } from '../../tools/plate.ts';
import { writeFileSync, mkdtempSync, readFileSync, mkdirSync } from 'node:fs';
import { join, basename } from 'node:path';

/**
 * A truecolour file (colour type 2) with no `tRNS` whose chunk list is whole and
 * whose IDAT is not a zlib stream: every header reader accepts it and every
 * decode throws, so a verdict on it says which of the two ran.
 */
function writeUndecodableTruecolourPng(path: string, width: number, height: number): void {
  const ihdr = new Uint8Array(13);
  const view = new DataView(ihdr.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const parts = [
    PNG_SIGNATURE,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', new Uint8Array([0xff, 0xff, 0xff, 0xff])),
    pngChunk('IEND', new Uint8Array(0)),
  ];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  writeFileSync(path, out);
}

/**
 * Replace the probe rig's `block.png` with one of these files and gate the rig.
 *
 * ⚠️ The profile is `rig-play` and it has to be: A19 is renderer policy, so
 * under `spine` it is not a pass and not a skip but a third thing —
 * `profileSkipped` — and a case that read `passed` under the wrong profile would
 * report a confident green for an assertion that never ran.
 *
 * `block.png` is 12x8 against a 64x64 stage, so it is nowhere near covering the
 * stage: it is judged as an overlay, which is the branch under test. The rig is
 * rebuilt per case so no case can inherit another's art.
 */
function gatePartImage(write: (path: string) => void): ReturnType<typeof validate> {
  const dirs = writeProbeRig();
  write(join(dirs.dir, 'block.png'));
  return gateProbe(dirs, STATIC_MOTION, 'rig-play');
}

function runPngTransparencySuite(): number {
  let bad = 0;
  console.log('\n── PNG transparency (self-contained: this suite writes its own art) ──');
  const say = (name: string, ok: boolean, detail: string, why: string): void => {
    bad += reportCase(name, ok, detail, why);
  };
  const verdict = (report: ReturnType<typeof validate>): string => {
    const failure = report.failures.find((f) => f.assertion === A19);
    if (failure) return `A19 failed: ${failure.detail}`;
    if (report.passed.includes(A19)) return 'A19 passed';
    const skipped = report.skipped.find((s) => s.assertion === A19);
    if (skipped) return `A19 skipped: ${skipped.reason}`;
    return 'A19 did not run at all';
  };

  const indexedTrns = gatePartImage((p) => writeTypedPng(p, 12, 8, { colourType: 3, trns: true }));
  say(
    'PT01_INDEXED_WITH_TRNS_IS_TRANSPARENT_ART',
    indexedTrns.passed.includes(A19),
    verdict(indexedTrns),
    'colour type 3 + tRNS is what ImageMagick, PNG-8 export, GIMP indexed and pngquant produce; the art is transparent (#215)',
  );

  const greyTrns = gatePartImage((p) => writeTypedPng(p, 12, 8, { colourType: 0, trns: true }));
  say(
    'PT02_GREYSCALE_WITH_TRNS_IS_TRANSPARENT_ART',
    greyTrns.passed.includes(A19),
    verdict(greyTrns),
    'tRNS on a greyscale file names one invisible shade; the rule is transparency, not the channel it is stored in',
  );

  const rgbTrns = gatePartImage((p) => writeTypedPng(p, 12, 8, { colourType: 2, trns: true }));
  say(
    'PT03_TRUECOLOUR_WITH_TRNS_IS_TRANSPARENT_ART',
    rgbTrns.passed.includes(A19),
    verdict(rgbTrns),
    'same chunk, third colour type — a rule keyed on tRNS must not be keyed on "indexed" by accident',
  );

  const greyAlpha = gatePartImage((p) => writeGreyAlphaPng(p, 12, 8));
  say(
    'PT04_GREYSCALE_ALPHA_STILL_PASSES',
    greyAlpha.passed.includes(A19),
    verdict(greyAlpha),
    'the other half of the #215 audit: two of nine parts came out type 4 from the same command and passed',
  );

  // The break. Nothing about the fix may make A19 unable to go RED — an opaque
  // part with no alpha channel and no tRNS still paints over what is behind it.
  const opaque = gatePartImage((p) => writeTypedPng(p, 12, 8, { colourType: 3, trns: false }));
  const refusal = opaque.failures.find((f) => f.assertion === A19);
  say(
    'PT05_INDEXED_WITHOUT_TRNS_IS_STILL_REFUSED',
    refusal !== undefined,
    verdict(opaque),
    'the assertion still has to fire, or the fix has replaced a false alarm with a blind spot',
  );

  // ⭐ The message is the deliverable here, not just the verdict. #215 was ranked
  // above every other wall in the audit because the explanation was WRONG, and a
  // true verdict with an unhelpful message would leave most of that unfixed: the
  // reader has to be told what to do and that a profile exists which does not ask.
  const detail = refusal?.detail ?? '';
  const missing = [
    /re-export/i.test(detail) ? null : 'a remedy ("re-export")',
    /rgba/i.test(detail) ? null : 'the target format (RGBA)',
    /tRNS/.test(detail) ? null : 'the chunk that would make it transparent (tRNS)',
    // Both halves of the profile split, and `spine` is matched with `-` excluded
    // so that the words "--profile rig-play" cannot satisfy both requirements
    // at once. Since #221 the reader arrives here only by opting in, so the
    // message has to say which rulebook they opted into as well as which one
    // would not have asked — naming only the escape hatch now reads as though
    // the tool had chosen this rule for them.
    /--profile rig-play/.test(detail) ? null : 'the profile this rule belongs to (--profile rig-play)',
    /--profile spine\b(?!-)/.test(detail) ? null : 'the default profile that does not enforce it (--profile spine)',
    /no alpha channel/i.test(detail) ? 'DROP the old untrue "no alpha channel" phrasing' : null,
  ].filter((m): m is string => m !== null);
  say(
    'PT06_THE_REFUSAL_NAMES_A_REMEDY_AND_BOTH_PROFILES',
    refusal !== undefined && missing.length === 0,
    missing.length === 0 ? detail : `message is missing: ${missing.join(', ')} — got: ${detail}`,
    'every other error in the audit named a fix; the one a stranger meets first did not',
  );

  // Where the defect actually lived: the reader stopped at the IHDR, so a chunk
  // sitting after it could not be seen no matter what the rule above it said.
  const probe = mkdtempSync(join(harnessTemp(), 'rigc-trns-'));
  writeTypedPng(join(probe, 'with.png'), 12, 8, { colourType: 3, trns: true });
  writeTypedPng(join(probe, 'without.png'), 12, 8, { colourType: 3, trns: false });
  const withTrns = readPngInfo(join(probe, 'with.png'));
  const withoutTrns = readPngInfo(join(probe, 'without.png'));
  say(
    'PT07_READ_PNG_INFO_WALKS_PAST_THE_HEADER',
    withTrns.colourType === 3 &&
      withTrns.hasTrns &&
      withTrns.hasTransparency &&
      !withTrns.hasAlpha &&
      !withoutTrns.hasTrns &&
      !withoutTrns.hasTransparency &&
      withTrns.width === 12 &&
      withTrns.height === 8,
    `with tRNS: ${JSON.stringify(withTrns)}; without: ${JSON.stringify(withoutTrns)}`,
    'hasAlpha stays "a per-pixel alpha channel"; the tRNS chunk is a separate fact and the size must survive the walk',
  );

  // --- PT08–PT10: which image is the base plate, decided with no box (issue #770)
  //
  // A cut manifest names its base plate — the part whose window IS the crop —
  // and the size-against-the-stage reading is only the fallback for a build
  // that names none. These three hold the two edges of that: the named plate is
  // the only thing exempt (an opaque overlay beside it is still refused, with
  // no stage and with a stage stated small enough for the overlay to "cover"),
  // and a gate that has no rig says what would have decided it.
  const fromManifest = manifestBaseAndOverlay(ARTICULATED);
  const baseRegion = basename(fromManifest.base.image, '.png');
  const overlayRegion = basename(fromManifest.overlay.image, '.png');
  const a19Details = (report: ReturnType<typeof validate>): string[] =>
    report.failures.filter((f) => f.assertion === A19).map((f) => f.detail);
  /** Whether an A19 detail's SUBJECT is `region` — the packed form names the region, the loose form its page file. */
  const refuses = (detail: string, region: string): boolean =>
    detail.startsWith(`part "${region}" `) || new RegExp(`^part image "(?:[^"]*/)?${region}\\.png" `).test(detail);
  const opaqueOverlayProbes = (gated: ReturnType<typeof gateLooseAndPacked>): string[] => {
    const loose = a19Details(gated.loose);
    const packed = a19Details(gated.packed);
    return [
      ...(loose.some((d) => refuses(d, overlayRegion) && /colour type 2 \(truecolour\) with no tRNS/.test(d))
        ? []
        : [`the loose build did not refuse "${overlayRegion}" as colour type 2 with no tRNS: ${loose.join(' | ') || 'A19 raised nothing'}`]),
      ...(packed.some((d) => refuses(d, overlayRegion) && d.includes('is opaque in every one of'))
        ? []
        : [`the packed build did not refuse region "${overlayRegion}" as opaque: ${packed.join(' | ') || 'A19 raised nothing'}`]),
      ...[...loose, ...packed].filter((d) => refuses(d, baseRegion)).map((d) => `the base plate was refused: ${d.slice(0, 140)}`),
    ];
  };

  {
    const copy = privateFixtureCopy(ARTICULATED, 'rigc-baseplate-overlay-');
    writeTypedPng(join(copy.dir, fromManifest.overlay.image), fromManifest.overlay.w, fromManifest.overlay.h, {
      colourType: 2,
      trns: false,
    });
    const gated = gateLooseAndPacked(
      stagelessOptionsFor(copy, buildRootIn(copy.dir, 'rigc-baseplate-overlay-out-'), 'loose'),
      'rig-play',
    );
    const probes = opaqueOverlayProbes(gated);
    const held = probes.length === 0;
    say(
      'PT08_AN_OPAQUE_OVERLAY_ON_A_STAGELESS_MANIFEST_RIG_IS_REFUSED_ON_BOTH_ROUTES',
      held,
      probeDetail(
        held,
        probes,
        `"${overlayRegion}" rewritten as colour type 2 with no tRNS, on the articulated rig with no stage: refused ` +
          `loose by its file and packed by its texels, and the base plate "${baseRegion}" named on neither`,
        (count) => `${count} thing(s) the stageless rig's gate did not do:`,
      ),
      'exempting the plate the rig names must not become exempting every opaque part of a rig that states no box',
    );
  }

  {
    const copy = privateFixtureCopy(ARTICULATED, 'rigc-baseplate-precedence-');
    writeTypedPng(join(copy.dir, fromManifest.overlay.image), fromManifest.overlay.w, fromManifest.overlay.h, {
      colourType: 2,
      trns: false,
    });
    const rig = JSON.parse(readFileSync(copy.rigPath, 'utf8')) as Record<string, unknown>;
    rig.skeleton = { ...((rig.skeleton ?? {}) as Record<string, unknown>), x: 0, y: 0, width: fromManifest.overlay.w, height: fromManifest.overlay.h };
    const root = buildRootIn(copy.dir, 'rigc-baseplate-precedence-out-');
    const rigPath = join(root, 'stated.rig.json');
    writeFileSync(rigPath, `${JSON.stringify(rig, null, 2)}\n`);
    const outDir = join(root, 'loose');
    mkdirSync(outDir, { recursive: true });
    const gated = gateLooseAndPacked({ ...optsForFixture(copy), rigPath, outDir }, 'rig-play');
    // Two-sided: the stated stage must really be one the overlay covers, or the
    // size reading had nothing to exempt and the case measures nothing.
    // The stage the build states — the model's since issue #907; the header carries the setup-pose bounding box.
    const header: { width?: number; height?: number } = gated.result.model.stage ?? {};
    const covered =
      header.width !== undefined &&
      header.height !== undefined &&
      fromManifest.overlay.w >= header.width &&
      fromManifest.overlay.h >= header.height;
    const probes = [
      ...(covered
        ? []
        : [`the emitted stage is ${header.width}x${header.height}, which "${overlayRegion}" does not cover, so the size reading was never tempted`]),
      ...opaqueOverlayProbes(gated),
    ];
    const held = probes.length === 0;
    say(
      'PT09_THE_BASE_PLATE_THE_RIG_NAMES_DECIDES_BEFORE_THE_SIZE_OF_THE_STAGE',
      held,
      probeDetail(
        held,
        probes,
        `stage stated as ${header.width}x${header.height}, which the opaque "${overlayRegion}" covers: refused ` +
          `loose and packed all the same, because the rig names "${baseRegion}" and the size reading is only read ` +
          'when it names none',
        (count) => `${count} thing(s) the rule's precedence did not do:`,
      ),
      'two readings of "base plate" that can disagree must have an order, and a stage stated small is where they ' +
        'disagree: without the order, stating a box exempts whatever covers it',
    );
  }

  {
    const gated = gateLooseAndPacked(
      stagelessOptionsFor(ARTICULATED, buildRootIn(ARTICULATED.dir, 'rigc-baseplate-norig-'), 'loose'),
      'rig-play',
    );
    const run = runCli(['validate', gated.packedDir, '--profile', 'rig-play']);
    const line = run.stdout.split('\n').find((l) => l.startsWith(`  FAIL  ${A19}: `)) ?? '';
    const missing = [
      run.status === 1 ? null : `exit ${run.status} rather than 1`,
      line === '' ? `no ${A19} failure was printed` : null,
      line !== '' && !refuses(line.slice(`  FAIL  ${A19}: `.length), baseRegion) ? `the failure is not about "${baseRegion}"` : null,
      /no rig was given/.test(line) ? null : 'what is missing here (no rig was given)',
      /"skeleton" stage/.test(line) ? null : 'the first remedy (a "skeleton" stage the plate covers)',
      /--manifest/.test(line) ? null : 'the second remedy (validate with the --manifest it was built from)',
      /whose window is the crop/.test(line) ? null : 'what a manifest names as its base plate (the part whose window is the crop)',
    ].filter((m): m is string => m !== null);
    say(
      'PT10_VALIDATE_ON_A_DIRECTORY_SAYS_WHAT_WOULD_DECIDE_THE_BASE_PLATE',
      missing.length === 0,
      missing.length === 0 ? line.trim() : `missing: ${missing.join('; ')} — got: ${line.trim() || run.stdout.slice(-300)}`,
      '`validate <dir>` reads a stageless skeleton with no rig beside it, so nothing there can say which opaque ' +
        'image is the plate; "nothing here qualifies" left the reader with no door, and there are two',
    );
  }

  // --- PT11–PT13: one reading of a part's transparency for both routes (issue #777)
  //
  // The loose route read "can be transparent" off the file header and the
  // packed route read the texels, so a part saved as RGBA with no texel below
  // full alpha passed loose and was refused by the pack of the same rig. The
  // header is now only the fast negative; for a file that COULD be transparent
  // the texels decide on both routes.
  /** Every texel of `plate` whose alpha is below full, counted. */
  const clearTexels = (path: string): number => {
    const plate = readPlate(path);
    let clear = 0;
    for (let y = 0; y < plate.height; y++) for (let x = 0; x < plate.width; x++) if (plate.get(x, y)[3] < 255) clear++;
    return clear;
  };
  /** The region an A19 detail is about: the packed form's region, or the loose form's page file without its extension. */
  const subjectOf = (detail: string): string =>
    /^part "([^"]+)" /.exec(detail)?.[1] ?? basename(/^part image "([^"]+)" /.exec(detail)?.[1] ?? '', '.png');
  const refusedParts = (report: ReturnType<typeof validate>): string[] => [...new Set(a19Details(report).map(subjectOf))].sort();

  {
    const copy = privateFixtureCopy(ARTICULATED, 'rigc-looseopaque-');
    const overlayPath = join(copy.dir, fromManifest.overlay.image);
    const basePath = join(copy.dir, fromManifest.base.image);
    writeSolidRgbaPng(overlayPath, fromManifest.overlay.w, fromManifest.overlay.h, null);
    writeSolidRgbaPng(basePath, fromManifest.base.w, fromManifest.base.h, null);
    const gated = gateLooseAndPacked(
      stagelessOptionsFor(copy, buildRootIn(copy.dir, 'rigc-looseopaque-out-'), 'loose'),
      'rig-play',
    );
    const loose = a19Details(gated.loose);
    const packed = a19Details(gated.packed);
    const texels = `${fromManifest.overlay.w}x${fromManifest.overlay.h}`;
    const looseParts = refusedParts(gated.loose);
    const packedParts = refusedParts(gated.packed);
    const probes = [
      // Two-sided: both files have to be ones the header calls transparent and
      // the texels do not, or the case measured the header and nothing else.
      ...[overlayPath, basePath].flatMap((path) => {
        const info = readPngInfo(path);
        const clear = clearTexels(path);
        return info.hasTransparency && clear === 0
          ? []
          : [`${basename(path)} is not an RGBA file with no clear texel (colour type ${info.colourType}, ${clear} clear)`];
      }),
      ...(loose.some((d) => refuses(d, overlayRegion) && d.includes(`is opaque in every one of its ${texels} texels`) && /carries an alpha channel/.test(d))
        ? []
        : [`the loose build did not refuse "${overlayRegion}" by its ${texels} texels: ${loose.join(' | ') || 'A19 raised nothing'}`]),
      ...(packed.some((d) => refuses(d, overlayRegion) && d.includes(`is opaque in every one of its ${texels} texels`))
        ? []
        : [`the packed build did not refuse region "${overlayRegion}" by its ${texels} texels: ${packed.join(' | ') || 'A19 raised nothing'}`]),
      ...(JSON.stringify(looseParts) === JSON.stringify(packedParts)
        ? []
        : [`the two routes disagree part for part: loose refuses ${JSON.stringify(looseParts)}, packed ${JSON.stringify(packedParts)}`]),
      ...[...loose, ...packed].filter((d) => refuses(d, baseRegion)).map((d) => `the base plate was refused: ${d.slice(0, 140)}`),
    ];
    const held = probes.length === 0;
    say(
      'PT11_AN_OPAQUE_RGBA_OVERLAY_IS_REFUSED_BY_ITS_TEXELS_ON_BOTH_ROUTES',
      held,
      probeDetail(
        held,
        probes,
        `"${overlayRegion}" and the base plate "${baseRegion}" rewritten as RGBA with no clear texel, on the ` +
          `articulated rig with no stage: both routes refuse ${JSON.stringify(looseParts)} by the texels and ` +
          `exempt the plate the rig names — loose: ${/is opaque in every one of .*? texels/.exec(loose.find((d) => refuses(d, overlayRegion)) ?? '')?.[0] ?? ''}`,
        (count) => `${count} thing(s) the two routes did not agree on:`,
      ),
      'the runtime draws the texels, not the header, so a file that declares an alpha channel and never uses it ' +
        'paints the same solid rectangle loose as packed — and one part must not get two verdicts from one rig',
    );
  }

  {
    const copy = privateFixtureCopy(ARTICULATED, 'rigc-looseclear-');
    const overlayPath = join(copy.dir, fromManifest.overlay.image);
    // The one clear texel is the LAST one the scan reaches, so a pass needs the
    // whole image read rather than a lucky first row.
    const last: [number, number] = [fromManifest.overlay.w - 1, fromManifest.overlay.h - 1];
    writeSolidRgbaPng(overlayPath, fromManifest.overlay.w, fromManifest.overlay.h, last);
    const gated = gateLooseAndPacked(
      stagelessOptionsFor(copy, buildRootIn(copy.dir, 'rigc-looseclear-out-'), 'loose'),
      'rig-play',
    );
    const clear = clearTexels(overlayPath);
    const probes = [
      ...(clear === 1 ? [] : [`the overlay carries ${clear} clear texel(s) rather than one`]),
      ...(['loose', 'packed'] as const).flatMap((route) => {
        const report = gated[route];
        return report.passed.includes(A19) ? [] : [`${route}: ${verdict(report)}`];
      }),
    ];
    const held = probes.length === 0;
    say(
      'PT12_AN_RGBA_OVERLAY_WITH_ONE_CLEAR_TEXEL_PASSES_ON_BOTH_ROUTES',
      held,
      probeDetail(
        held,
        probes,
        `"${overlayRegion}" as RGBA whose one clear texel is its last, at ${last.join(',')}: A19 passed loose and packed`,
        (count) => `${count} thing(s) the one clear texel did not buy:`,
      ),
      'the scan asks "can this part draw a transparent pixel", and one texel is an answer — a scan that demands ' +
        'more has invented a threshold nobody stated',
    );
  }

  {
    // A truecolour file with no tRNS whose pixel data is not a zlib stream at
    // all: the header is whole, so a decode would throw and a scan cannot have
    // run for the refusal below to be the header's sentence.
    let path = '';
    const report = gatePartImage((p) => {
      path = p;
      writeUndecodableTruecolourPng(p, 12, 8);
    });
    let decodes = 'decodes';
    try {
      readPlate(path);
    } catch (err) {
      decodes = (err as Error).message;
    }
    const detail = a19Details(report).find((d) => refuses(d, 'block')) ?? '';
    const probes = [
      ...(decodes === 'decodes' ? ['the planted pixel data decodes, so this case cannot tell a scan from none'] : []),
      ...(/colour type 2 \(truecolour\) with no tRNS chunk/.test(detail)
        ? []
        : [`block.png was not refused by its header: ${verdict(report)}`]),
      ...(/threw/.test(verdict(report)) ? [`a decode ran: ${verdict(report)}`] : []),
    ];
    const held = probes.length === 0;
    say(
      'PT13_A_TRUECOLOUR_OVERLAY_WITH_NO_TRNS_IS_REFUSED_BY_ITS_HEADER_WITHOUT_A_SCAN',
      held,
      probeDetail(
        held,
        probes,
        `colour type 2 with no tRNS and pixel data that does not decode (${decodes.replace(path, '<the file>').slice(0, 80)}): refused by the ` +
          `header's sentence, and no decode ran — ${/cannot be transparent anywhere: .*? with no tRNS chunk/.exec(detail)?.[0] ?? ''}`,
        (count) => `${count} thing(s) the fast negative did not do:`,
      ),
      "#215's rule is the fast negative: a file with nowhere to keep a clear texel needs no scan, and paying for " +
        'one would make every opaque-by-type overlay cost a decode it cannot change',
    );
  }
  return bad;
}

export { runPngTransparencySuite };
