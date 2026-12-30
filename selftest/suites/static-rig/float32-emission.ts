import { emittedBoneKeys } from '../../support/emitted-bone-keys.ts';
import { harnessTemp } from '../../support/harness-temp.ts';
import { writeProbeRig, writeProbePng } from '../../support/probe-rig.ts';
import { probeDetail } from '../../support/report.ts';
import { STATIC_MOTION } from '../../support/static-motion.ts';
import { compile } from '../../../src/compile.ts';
import type { CompileResult } from '../../../src/types.ts';
import { writeFileSync, readFileSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import type { StaticRigCaseReporter } from './static-pose.ts';

function runFloat32EmissionCases(say: StaticRigCaseReporter): void {
  // --- S93-S97: every emitted number is its float32's shortest name (issue #716)
  //
  // `spine-core` keeps what it samples in a `Float32Array` and the editor writes
  // each number as the shortest decimal that parses back to its float, so that is
  // what the compiler writes too. Six fixed decimals — `r6`, until #716 — kept
  // less than a float below 16 and more than one above it, so a rebuild of an
  // editor export was not the export. Each case below states its inputs and
  // derives the property they are chosen for, so a probe that stopped
  // discriminating says so instead of passing: a value six decimals already
  // spell exactly, or two values that are one float, would measure nothing.
  const sixDecimals = (n: number): number => Math.round(n * 1e6) / 1e6;
  const floatProbe = (bones: Array<Record<string, unknown>>, motion: Record<string, unknown>): CompileResult => {
    const probe = writeProbeRig({ bones: [{ name: 'root' }, ...bones] });
    const motionPath = join(probe.dir, 'probe.motion.json');
    writeFileSync(motionPath, `${JSON.stringify(motion, null, 2)}\n`);
    return compile({ rigPath: probe.rigPath, motionPath, outDir: probe.outDir, imagesDir: probe.dir });
  };
  const blockOf = (result: CompileResult): Record<string, unknown> =>
    (result.skeleton.bones as unknown as Array<Record<string, unknown>>).find((b) => b.name === 'block') ?? {};

  // S93 — the card's red-first: an authored number with more significant
  // digits than six decimals keep. The three are the editor's own spellings
  // quoted in #716, so each is a float's shortest name by the editor's
  // construction, and each is written back as the same text.
  const authored = { x: 0.20835066, y: 1.0185547, rotation: 1.4333333 };
  const authoredBuild = floatProbe([{ name: 'block', parent: 'root', ...authored, length: 12 }], STATIC_MOTION);
  const authoredBone = blockOf(authoredBuild);
  const authoredProbes = Object.entries(authored).flatMap(([field, value]) => [
    ...(sixDecimals(value) === value ? [`${field} ${value} is already six decimals, so it measures nothing`] : []),
    ...(authoredBone[field] === value ? [] : [`${field}: authored ${value}, emitted ${String(authoredBone[field])}`]),
    ...(authoredBuild.skeletonText.includes(`"${field}": ${JSON.stringify(value)}`)
      ? []
      : [`the file does not spell ${field} as ${JSON.stringify(value)}`]),
  ]);
  const authoredHeld = authoredProbes.length === 0;
  say(
    'S93_AN_AUTHORED_NUMBER_WITH_MORE_DIGITS_THAN_SIX_DECIMALS_IS_EMITTED_AS_ITS_FLOATS_SHORTEST_NAME',
    authoredHeld,
    probeDetail(
      authoredHeld,
      authoredProbes,
      `bone "block" authored ${Object.entries(authored).map(([f, v]) => `${f} ${v}`).join(', ')} and emitted ` +
        `${Object.keys(authored).map((f) => `"${f}": ${JSON.stringify(authoredBone[f])}`).join(', ')} — six ` +
        `decimals would have written ${Object.values(authored).map(sixDecimals).join(', ')}`,
    ),
    'issue #716: the editor writes every number as the shortest text naming its float32 and rigc wrote six fixed ' +
      'decimals, so every number an example export spells with more digits came back rewritten, by up to 7e-7, ' +
      'with no LOSS line, and a rebuild of an editor export was not the export',
  );

  // S94 — the defect six decimals made OBSERVABLE: two values it spells alike
  // are one value in the file, so a named easing between them was emitted as a
  // hold (`isHold` compares as emitted) and the animation stood still.
  const [near, far] = [0.20835066, 0.20835071];
  const mergedBuild = floatProbe([{ name: 'block', parent: 'root', length: 12 }], {
    ...STATIC_MOTION,
    easings: { soft: [0.42, 0, 0.58, 1] },
    animations: {
      drift: {
        duration: 1,
        loop: false,
        tracks: [{ bone: 'block', property: 'rotate', keys: [{ t: 0, v: [near], ease: 'soft' }, { t: 1, v: [far] }] }],
      },
    },
  });
  const driftKeys = emittedBoneKeys(mergedBuild, 'drift', 'block', 'rotate');
  const mergedProbes = [
    ...(sixDecimals(near) === sixDecimals(far) ? [] : [`six decimals already tell ${near} from ${far}, so this measures nothing`]),
    ...(Math.fround(near) !== Math.fround(far) ? [] : [`${near} and ${far} are one float32, so the file cannot tell them apart either`]),
    ...(driftKeys.length === 2 ? [] : [`the track emitted ${driftKeys.length} key(s), not 2`]),
    ...(driftKeys[0]?.curve === 'stepped' ? [`the first key was emitted "stepped" — a hold between ${near} and ${far}`] : []),
    ...(Math.fround(Number(driftKeys[0]?.value)) === Math.fround(near) && Math.fround(Number(driftKeys[1]?.value)) === Math.fround(far)
      ? []
      : [`the keys hold ${String(driftKeys[0]?.value)} and ${String(driftKeys[1]?.value)}, not the floats of ${near} and ${far}`]),
  ];
  const mergedHeld = mergedProbes.length === 0;
  say(
    'S94_TWO_VALUES_SIX_DECIMALS_WOULD_MERGE_STAY_TWO_AND_A_NAMED_EASING_BETWEEN_THEM_IS_NOT_A_HOLD',
    mergedHeld,
    probeDetail(
      mergedHeld,
      mergedProbes,
      `rotate keys ${near} → ${far} (six decimals spell both ${sixDecimals(near)}; they are two floats) emitted as ` +
        `${String(driftKeys[0]?.value)} → ${String(driftKeys[1]?.value)} with curve ${JSON.stringify(driftKeys[0]?.curve)}`,
    ),
    'a hold is decided on the emitted values, because the file is what the runtime interpolates. When the ' +
      'emitted values were six decimals, two distinct floats an author wrote became one number and the easing ' +
      'between them became `stepped` — a motion the file could have carried, dropped by the compiler\'s spelling',
  );

  // S95 — `-0` is never emitted, from an authored `-0` (a JSON text can state
  // one; `JSON.stringify` cannot) or from a value the float rounds to zero from
  // below. The emitted text prints "0" either way, so the object is read.
  const signedProbe = writeProbeRig({ bones: [{ name: 'root' }, { name: 'block', parent: 'root', x: 0.5, rotation: -1e-50, length: 12 }] });
  writeFileSync(signedProbe.rigPath, readFileSync(signedProbe.rigPath, 'utf8').replace('"x": 0.5', '"x": -0'));
  const signedMotion = join(signedProbe.dir, 'probe.motion.json');
  writeFileSync(signedMotion, `${JSON.stringify(STATIC_MOTION, null, 2)}\n`);
  const signedBone = blockOf(compile({ rigPath: signedProbe.rigPath, motionPath: signedMotion, outDir: signedProbe.outDir, imagesDir: signedProbe.dir }));
  const signedProbes = [
    ...(Object.is(Math.fround(-1e-50), -0) ? [] : ['-1e-50 does not round to -0 as a float, so the second half measures nothing']),
    // Either +0 or left out: a bone's `x` and `rotation` at 0 are the values
    // the 4.3 parser reads in their absence, so since issue #716 the emitter
    // leaves them out — and what must never appear is a `-0`.
    ...(signedBone.x === undefined || Object.is(signedBone.x, 0) ? [] : [`x: authored -0, emitted ${Object.is(signedBone.x, -0) ? '-0' : String(signedBone.x)}`]),
    ...(signedBone.rotation === undefined || Object.is(signedBone.rotation, 0)
      ? []
      : [`rotation: authored -1e-50, emitted ${Object.is(signedBone.rotation, -0) ? '-0' : String(signedBone.rotation)}`]),
  ];
  const signedHeld = signedProbes.length === 0;
  const spelled = (v: unknown): string => (v === undefined ? 'left out (the parser\'s default)' : Object.is(v, 0) ? '+0' : String(v));
  say(
    'S95_A_NEGATIVE_ZERO_IS_NEVER_EMITTED_WHETHER_AUTHORED_OR_ROUNDED_ONTO',
    signedHeld,
    probeDetail(
      signedHeld,
      signedProbes,
      `an authored \`-0\` and a rotation of -1e-50 (float32 -0) are neither -0 on the emitted bone: x ${spelled(signedBone.x)}, ` +
        `rotation ${spelled(signedBone.rotation)}`,
    ),
    'the one rule the old quantiser\'s header named besides its grid, carried rather than retired: one value, ' +
      'one number, so a comparison with Object.is or a sign test downstream cannot tell two spellings of zero apart',
  );

  // S96 — a value the compiler COMPUTES takes the same formatter: a region
  // lifted out of a pack declaring `scale:` is `originalWidth / scale` wide,
  // and 2 / 0.3 is 6.666666666666667 in doubles. The file says the float it
  // lands on; six decimals said something else.
  const packDir = mkdtempSync(join(harnessTemp(), 'rigc-float-pack-'));
  writeProbePng(join(packDir, 'pack.png'), 16, 16, [40, 60, 90, 255]);
  const texels = { w: 1, h: 2 };
  const packScale = 0.3;
  const packPath = join(packDir, 'pack.atlas');
  writeFileSync(
    packPath,
    `pack.png\n\tsize: 16, 16\n\tfilter: Linear, Linear\n\tscale: ${packScale}\nshade\n\tbounds: 0, 0, ${texels.w}, ${texels.h}\n`,
  );
  const packRig = join(packDir, 'rig.json');
  writeFileSync(
    packRig,
    `${JSON.stringify({
      spec: 'rigc-rig/1',
      name: 'static_probe',
      skeleton: { width: 64, height: 64 },
      bones: [{ name: 'root' }],
      slots: [{ name: 'shade', bone: 'root', attachment: 'shade' }],
      skins: { default: { shade: { shade: { image: 'shade.png' } } } },
    }, null, 2)}\n`,
  );
  const packMotion = join(packDir, 'motion.json');
  writeFileSync(packMotion, `${JSON.stringify(STATIC_MOTION, null, 2)}\n`);
  let region: Record<string, unknown> = {};
  let packRefused: string | null = null;
  try {
    const built = compile({ rigPath: packRig, motionPath: packMotion, outDir: join(packDir, 'spine'), atlasInPath: packPath });
    region = ((built.skeleton.skins as unknown as Array<{ attachments: Record<string, Record<string, Record<string, unknown>>> }>)[0]
      ?.attachments.shade?.shade ?? {});
  } catch (err) {
    packRefused = (err as Error).message;
  }
  const computedProbes = [
    ...(packRefused === null ? [] : [`the pack probe was refused: ${packRefused}`]),
    ...([['width', texels.w], ['height', texels.h]] as const).flatMap(([field, count]) => {
      const exact = count / packScale;
      const emitted = Number(region[field]);
      return [
        ...(Math.fround(exact) === exact ? [`${count} / ${packScale} is already a float, so ${field} measures nothing`] : []),
        ...(Math.fround(sixDecimals(exact)) === Math.fround(exact) ? [`six decimals of ${exact} land on its float, so ${field} measures nothing`] : []),
        ...(Math.fround(emitted) === Math.fround(exact) ? [] : [`${field}: emitted ${String(region[field])}, which is not the float of ${exact}`]),
        ...(emitted !== exact ? [] : [`${field}: emitted the double ${exact} itself`]),
      ];
    }),
  ];
  const computedHeld = computedProbes.length === 0;
  say(
    'S96_A_SIZE_THE_COMPILER_DIVIDES_OUT_OF_A_SCALED_PAGE_IS_EMITTED_AS_THE_FLOAT_IT_LANDS_ON',
    computedHeld,
    probeDetail(
      computedHeld,
      computedProbes,
      `a ${texels.w}x${texels.h}-texel region on a page at \`scale: ${packScale}\` is ${texels.w / packScale} x ` +
        `${texels.h / packScale} in doubles, and is emitted ${String(region.width)} x ${String(region.height)} — the ` +
        `floats it lands on, where six decimals wrote ${sixDecimals(texels.w / packScale)} x ${sixDecimals(texels.h / packScale)}`,
    ),
    'the formatter is the one decision about an emitted number, not a property of carried ones: a computed value ' +
      'that took a second rounding, or none, would be the place a rebuild and its source drift apart first',
  );

  // S97 — the other side of the same rule: above 16 six decimals keep MORE
  // than the float can hold, so the file stated digits the parser throws away.
  const wide = 1234.567891;
  const wideBone = blockOf(floatProbe([{ name: 'block', parent: 'root', x: wide, length: 12 }], STATIC_MOTION));
  const wideProbes = [
    ...(sixDecimals(wide) === wide ? [] : [`${wide} is not six decimals, so it states nothing about them`]),
    ...(Math.fround(wide) !== wide ? [] : [`${wide} is a float already, so this measures nothing`]),
    ...(Math.fround(Number(wideBone.x)) === Math.fround(wide) ? [] : [`x: emitted ${String(wideBone.x)}, which is not the float of ${wide}`]),
    ...(wideBone.x !== wide ? [] : [`x: emitted ${wide} verbatim, digits the float cannot hold`]),
    ...(String(wideBone.x).replace(/[-.]|e.*$/g, '').replace(/^0+/, '').length <= 9
      ? []
      : [`x: emitted ${String(wideBone.x)}, more significant digits than any float32 needs`]),
  ];
  const wideHeld = wideProbes.length === 0;
  say(
    'S97_A_NUMBER_SIX_DECIMALS_WOULD_OVERSTATE_IS_EMITTED_AT_THE_PRECISION_THE_FLOAT_HOLDS',
    wideHeld,
    probeDetail(wideHeld, wideProbes, `x authored ${wide} is emitted ${String(wideBone.x)}, the shortest name of the float the parser stores`),
    'the half of #716 a rebuild cannot show, because an editor never writes such a number: the text is the ' +
      'claim the file makes, and a claim to precision nothing downstream keeps is one a reader takes on trust',
  );
}

export { runFloat32EmissionCases };
