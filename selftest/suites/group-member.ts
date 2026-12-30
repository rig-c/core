import { refusal } from '../support/probe-refusal.ts';
import { writeProbeRig } from '../support/probe-rig.ts';
import { reportCase, probeDetail, firstFew } from '../support/report.ts';
import { runCli } from '../support/run-cli.ts';
import { compile, f32 } from '../../src/compile.ts';
import { type CompileResult } from '../../src/types.ts';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { MEMBER_R, MEMBER_BONES, MEMBER_RIG, memberMotion } from './group-member/fixture.ts';
import { checkProjection } from './group-member/projection.ts';
import { checkMemberRefusals } from './group-member/refusals.ts';
import { checkInherit } from './group-member/inherit.ts';

/**
 * A group track's per-member values, and the six rules that keep the construct
 * honest (#295).
 *
 * ⭐ The control the suite rests on is GM00, and it is a **three-way** one:
 * six separate bone tracks, one group track carrying a `v` map, and one group
 * track carrying a `derive` model all have to emit the **same skeleton bytes**.
 * The first two spellings are a pure relocation of numbers this file derived
 * from docs/FACE.md §3 and §5, so byte agreement with the third is the claim
 * that the compiler's closed form is the document's closed form — a generator
 * compared against its own output proves nothing.
 *
 * The rest are refusals, and each one is a silent wrong answer if it does not
 * fire: a member the group names twice is two delays and two values for one
 * bone; a member the map omits would be keyed with a different motion in
 * silence; a model over members under different parents averages coordinates
 * measured from different origins; and a foreshortening behind the axis is a
 * different model wearing the same name.
 */
function runGroupMemberSuite(): number {
  const dirs = writeProbeRig(MEMBER_RIG);
  let bad = 0;
  console.log('\n── a group track\'s per-member values (#295) ──');
  const say = (name: string, ok: boolean, detail: string, why: string): void => {
    bad += reportCase(name, ok, detail, why);
  };
  const DEG = 12;
  const build = (motion: Record<string, unknown>): CompileResult => {
    const motionPath = join(dirs.dir, 'probe.motion.json');
    writeFileSync(motionPath, `${JSON.stringify(motion, null, 2)}\n`);
    return compile({ rigPath: dirs.rigPath, motionPath, outDir: dirs.outDir, imagesDir: dirs.dir });
  };
  const round6 = (n: number): number => {
    const v = Math.round(n * 1e6) / 1e6;
    return v === 0 ? 0 : v;
  };

  const gotShift = checkProjection(DEG, build, round6, say);
  checkMemberRefusals(dirs, DEG, say);

  // --- GM07: the report, read as an author reads it ------------------------
  //
  // Through a real `bun cli.ts explain` subprocess, for DR00's reason: the block
  // IS the deliverable, and a control that read `result.trackDerivations` would
  // pass on a block that printed the wrong field. The claim under test is that
  // the printed numbers are the EMITTED ones, so they are compared against the
  // skeleton and not against a second evaluation.
  const reportMotion = memberMotion([
    {
      group: 'features',
      property: 'translatex',
      keys: [
        { t: 0, v: [0], ease: 'swell' },
        { t: 0.5, derive: { kind: 'yaw', degrees: DEG, carried: MEMBER_R, depth: Object.fromEntries(MEMBER_BONES.map((b) => [b.name, b.depth])) }, ease: 'swell' },
        { t: 1, v: [0] },
      ],
    },
  ]);
  const reportPath = join(dirs.dir, 'probe.motion.json');
  writeFileSync(reportPath, `${JSON.stringify(reportMotion, null, 2)}\n`);
  const run = runCli(['explain', '--rig', dirs.rigPath, '--motion', reportPath, '--out', dirs.outDir, '--images', dirs.dir]);
  const lines = run.stdout.split('\n');
  const start = lines.findIndex((line) => line.startsWith('group members'));
  const after = lines.findIndex((line, i) => i > start && /^\S/.test(line));
  const block = start < 0 ? [] : lines.slice(start, after < 0 ? undefined : after).filter((line) => line.trim().length > 0);
  const memberLine = (name: string): string | undefined => block.find((line) => new RegExp(`^\\s+${name}\\s`).test(line));
  const printed = MEMBER_BONES.map((b) => {
    const line = memberLine(b.name);
    const m = line?.match(/(-?\d+(?:\.\d+)?)\s+<-\s+(-?\d+(?:\.\d+)?) at depth (-?\d+(?:\.\d+)?)/);
    return m ? { value: Number(m[1]), at: Number(m[2]), depth: Number(m[3]) } : null;
  });
  const namesTheModel = block.some((line) => line.includes('derive yaw') && line.includes(`degrees=${DEG}`) && line.includes(`carried=${MEMBER_R}`));
  const namesTheFormula = block.some((line) => line.includes('(cos t − 1)') && line.includes('(depth − carried)'));
  // 🔸 `probeDetail` rather than `RD02`'s line (issue #498). The selector read
  // the subprocess's exit status, so the branch it picked on a zero exit said
  // "the block names the model and its formula" — a claim about two terms of
  // the verdict, printed by the FAIL that either of them failing raised. The
  // member rows are the one term that was already honest: both sides of the
  // comparison are interpolated, so a row that disagreed was visible. It keeps
  // its figures and gains a row that says which row moved and by what.
  const reportProbes = [
    ...(run.status === 0 ? [] : [`explain exited ${run.status}: ${run.stderr}`]),
    ...firstFew(
      printed.flatMap((p, i) =>
        p === null
          ? [`${MEMBER_BONES[i].name} has no member row in the block at all`]
          : p.value === gotShift[i] && p.at === MEMBER_BONES[i].x && p.depth === MEMBER_BONES[i].depth
            ? []
            : [
                `${MEMBER_BONES[i].name} is printed as ${p.value} <- ${p.at} at depth ${p.depth} where the emitted ` +
                  `artifact has ${gotShift[i]} <- ${MEMBER_BONES[i].x} at depth ${MEMBER_BONES[i].depth}`,
              ],
      ),
      'member row(s)',
    ),
    ...(namesTheModel
      ? []
      : [`no line of the block names the model as \`derive yaw\` with degrees=${DEG} and carried=${MEMBER_R}`]),
    ...(namesTheFormula ? [] : ['no line of the block names the formula, which is the two parenthesised factors']),
  ];
  const reportHeld = reportProbes.length === 0;
  say(
    'GM07_EXPLAIN_PRINTS_THE_MEMBERS_SIDE_BY_SIDE_AND_QUOTES_THE_ARTIFACT',
    reportHeld,
    probeDetail(
      reportHeld,
      reportProbes,
      `${block.length} line(s): the block names the model and its formula, and its ${printed.length} member rows read ` +
        `[${printed.map((p, i) => (p === null ? `${MEMBER_BONES[i].name} MISSING` : `${MEMBER_BONES[i].name} ${p.value} <- ${p.at} at depth ${p.depth}`)).join(', ')}] ` +
        `against the emitted [${gotShift.join(', ')}]`,
    ),
    'FACE §3: a residual is 1–6 units where a total is 30–40, so the audit is the column of six — and a report that ' +
      're-evaluated the model instead of quoting the file could agree with itself while the artifact said otherwise',
  );

  checkInherit(say);

  // --- GM12: `"narrowing": false` on `derive` (`yaw` and `pitch`, issue #1584) ---
  {
    const rad = (DEG * Math.PI) / 180;
    const wantYawNoNarrow = MEMBER_BONES.map((b) => f32(round6(-(b.depth - MEMBER_R) * Math.sin(rad))));
    const wantPitchNoNarrow = MEMBER_BONES.map((b) => f32(round6(-b.depth * Math.sin(rad))));
    const depthMap = Object.fromEntries(MEMBER_BONES.map((b) => [b.name, b.depth]));
    const yawNoNarrow = build(
      memberMotion([
        {
          group: 'features',
          property: 'translatex',
          keys: [
            { t: 0, v: [0] },
            { t: 0.5, derive: { kind: 'yaw', degrees: DEG, carried: MEMBER_R, narrowing: false, depth: depthMap } },
            { t: 1, v: [0] },
          ],
        },
      ]),
    );
    const pitchNoNarrow = build(
      memberMotion([
        {
          group: 'features',
          property: 'translatey',
          keys: [
            { t: 0, v: [0] },
            { t: 0.5, derive: { kind: 'pitch', degrees: DEG, narrowing: false, depth: depthMap } },
            { t: 1, v: [0] },
          ],
        },
      ]),
    );
    const yawMeta = yawNoNarrow.trackDerivations[0]?.model;
    const pitchMeta = pitchNoNarrow.trackDerivations[0]?.model;
    const yawModelValues = yawMeta?.members.map((m) => m.value) ?? [];
    const pitchModelValues = pitchMeta?.members.map((m) => m.value) ?? [];
    // Planted mutant: keeping `u·(cos t − 1)` while claiming `"narrowing": false` (`gotShift` vs `yawModelValues`).
    const mutantMemberDiffs = MEMBER_BONES.filter((b) => b.x !== 0).map((b) => Math.abs((gotShift[MEMBER_BONES.indexOf(b)] ?? NaN) - (yawModelValues[MEMBER_BONES.indexOf(b)] ?? NaN)));
    const minMutantDiff = Math.min(...mutantMemberDiffs);
    const narrowingOnScaleX = refusal(
      dirs,
      memberMotion([{ group: 'features', property: 'scalex', keys: [{ t: 0, v: [1] }, { t: 0.5, derive: { kind: 'yaw', degrees: DEG, narrowing: false, depth: depthMap } }] }]),
    );
    const narrowingOnScaleY = refusal(
      dirs,
      memberMotion([{ group: 'features', property: 'scaley', keys: [{ t: 0, v: [1] }, { t: 0.5, derive: { kind: 'pitch', degrees: DEG, narrowing: false, depth: depthMap } }] }]),
    );
    const narrowingNonBool = refusal(
      dirs,
      memberMotion([{ group: 'features', property: 'translatex', keys: [{ t: 0, v: [0] }, { t: 0.5, derive: { kind: 'yaw', degrees: DEG, narrowing: 'no', depth: depthMap } }] }]),
    );
    const gm12Probes: string[] = [
      ...(JSON.stringify(yawModelValues) === JSON.stringify(wantYawNoNarrow)
        ? []
        : [`yaw narrowing=false derived ${JSON.stringify(yawModelValues)}, wanted ${JSON.stringify(wantYawNoNarrow)}`]),
      ...(JSON.stringify(pitchModelValues) === JSON.stringify(wantPitchNoNarrow)
        ? []
        : [`pitch narrowing=false derived ${JSON.stringify(pitchModelValues)}, wanted ${JSON.stringify(wantPitchNoNarrow)}`]),
      ...(yawMeta?.formula === 'dx = −(depth − carried)·sin t' && yawMeta.stated.includes('narrowing=false')
        ? []
        : [`trackDerivations[0] reported formula=${yawMeta?.formula} stated=${yawMeta?.stated}`]),
      ...(minMutantDiff > 0.1
        ? []
        : [`planted mutant keeping x·(cos t − 1) differed by at least ${minMutantDiff} across off-axis members`]),
      ...(narrowingOnScaleX !== null && /IS the foreshortening — its whole output/.test(narrowingOnScaleX)
        ? []
        : [`narrowing on scalex refusal was ${JSON.stringify(narrowingOnScaleX)}`]),
      ...(narrowingOnScaleY !== null && /IS the foreshortening — its whole output/.test(narrowingOnScaleY)
        ? []
        : [`narrowing on scaley refusal was ${JSON.stringify(narrowingOnScaleY)}`]),
      ...(narrowingNonBool !== null && /narrowing.*a boolean \(true or false\)/.test(narrowingNonBool)
        ? []
        : [`non-boolean narrowing refusal was ${JSON.stringify(narrowingNonBool)}`]),
    ];
    const gm12Held = gm12Probes.length === 0;
    say(
      'GM12_NARROWING_FALSE_DERIVES_PURE_DEPTH_PARALLAX_AND_REFUSES_FORESHORTEN_PROPERTIES',
      gm12Held,
      probeDetail(
        gm12Held,
        gm12Probes,
        `yaw narrowing=false derives [${yawModelValues.join(', ')}] (diff 0 from −(depth − carried)·sin t, formula "${yawMeta?.formula}"); ` +
          `pitch narrowing=false derives [${pitchModelValues.join(', ')}] (diff 0); the mutant keeping u·(cos t − 1) differs by >= ${minMutantDiff.toFixed(6)}; ` +
          `scalex, scaley and non-boolean narrowing refused`,
      ),
      'issue #1584: a bone track\'s `"derive"` with `"narrowing": false` drops `u·(cos t − 1)` on `translatex`/`translatey`, ' +
        'and refuses `"narrowing"` on `scalex`/`scaley` because foreshortening IS the narrowing term',
    );
  }

  return bad;
}

export { runGroupMemberSuite };
