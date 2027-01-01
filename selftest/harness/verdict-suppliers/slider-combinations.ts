import { A39 } from '../../support/mesh-geometry-probes.ts';
import { probeDetail } from '../../support/report.ts';
import { harnessTemp } from '../../support/harness-temp.ts';
import { threadedModel, validate } from '../../support/supplier-journal.ts';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { compile } from '../../../src/compile.ts';
import { MODEL_DOCUMENT_FILE } from '../../../src/model.ts';
import { sliderCombinationFixture } from '../../suites/core.ts';
import { runEntryIn } from '../../support/entry-probes.ts';
import type { Say } from './verdict-lines.ts';

const A53 = 'A53_DECLARED_SLIDER_COMBINATIONS_KEEP_WINDING';

export function checkSliderCombinationVerdicts(say: Say, root: string): void {
  const dir = mkdtempSync(join(harnessTemp(), 'rigc-slider-combinations-'));
  const { rig, inputs, declared, motion } = sliderCombinationFixture(dir);
  const probes: string[] = [];
  const row = (stdout: string, code: string): string[] => {
    const pattern = new RegExp(`^  (PASS|SKIP|FAIL|PROF)  ${code}\\b`);
    return stdout.split('\n').filter((line) => pattern.test(line));
  };
  const left = inputs[0];
  const right = inputs[1];
  const cases = [
    { name: 'undeclared', rig, verdict: 'SKIP', exit: 0 },
    { name: 'empty', rig: { ...rig, invariants: { deformSliderCombinations: [] } }, verdict: 'SKIP', exit: 0 },
    { name: 'disjoint', rig: declared(inputs), verdict: 'PASS', exit: 0 },
    { name: 'fold', rig: declared(inputs), verdict: 'FAIL', exit: 1 },
    { name: 'reordered', rig: declared([right, left]), verdict: 'FAIL', exit: 1 },
    {
      name: 'linked',
      rig: {
        ...declared(inputs),
        slots: [{ ...rig.slots[0], attachment: 'follower' }],
        skins: { default: { panel: {
          ...rig.skins.default.panel,
          follower: { type: 'linkedmesh', image: 'panel.png', source: 'panel', timelines: true },
        } } },
      },
      verdict: 'FAIL',
      exit: 1,
    },
    { name: 'spine-profile', rig: declared(inputs), verdict: 'PROF', exit: 0 },
    { name: 'unknown', rig: declared([left, { ...right, slider: 'missing_dial' }]), refusal: 'missing_dial', exit: 1 },
    { name: 'malformed', rig: declared([left, { ...right, value: 'bad_input' }]), refusal: 'bad_input', exit: 1 },
    { name: 'duplicate', rig: declared([left, left]), refusal: 'left', exit: 1 },
    {
      name: 'conflicting',
      rig: {
        ...declared([left, { ...right, value: 0 }]),
        constraints: rig.constraints.map((slider) => ({ ...slider, bone: left.slider })),
      },
      refusal: 'shared input left.x',
      exit: 1,
    },
  ];
  for (const test of cases) {
    const rigPath = join(dir, `${test.name}.rig.json`);
    const motionPath = join(dir, `${test.name}.motion.json`);
    writeFileSync(rigPath, JSON.stringify(test.rig));
    writeFileSync(motionPath, JSON.stringify(motion(test.name === 'disjoint')));
    if (test.name === 'fold') {
      // Feed VF02's measured-assertion roster even in a sharded run.
      const outDir = join(dir, 'verdict-suppliers');
      const result = compile({ rigPath, motionPath, outDir });
      const { skeletonText, atlasText, declaredDurations, rig } = result;
      validate({ skeletonText, atlasText, atlasDir: outDir, declaredDurations, rig, modelText: threadedModel(result, atlasText), profile: 'rig-play' });
    }
    const reports: string[][] = [];
    for (const entry of ['cli.ts', 'cli_core.ts']) {
      const label = `${test.name}/${entry}`;
      const out = join(dir, `${test.name}-${entry}`);
      const run = runEntryIn(root, entry, [
        'build', '--profile', test.verdict === 'PROF' ? 'spine' : 'rig-play',
        '--rig', rigPath, '--motion', motionPath, '--out', out,
      ], root);
      const a53 = row(run.stdout, A53);
      reports.push(a53);
      if (run.status !== test.exit || existsSync(join(out, 'skeleton.json')) !== (test.exit === 0)) {
        probes.push(`${label}: exit ${run.status}, expected ${test.exit}; emitted=${existsSync(join(out, 'skeleton.json'))}; ${run.stderr.trim()}`);
      }
      if (test.refusal !== undefined) {
        const detail = `${run.stderr}\n${a53.join('\n')}`;
        const declaration = test.name === 'conflicting' ? 'combination 1' : 'invariants.deformSliderCombinations[0]';
        if (!detail.includes(declaration) || !detail.includes(test.refusal)) {
          probes.push(`${label}: expected a named declaration refusal, got ${detail.trim()}`);
        }
        continue;
      }
      if (test.verdict !== 'PROF' && !row(run.stdout, A39).some((line) => line.startsWith('  PASS  '))) {
        probes.push(`${label}: A39 did not pass`);
      }
      if (a53.length !== 1 || !a53[0].startsWith(`  ${test.verdict}  `)) {
        probes.push(`${label}: expected one ${test.verdict} row, got [${a53.join(' | ')}]`);
        continue;
      }
      if (test.verdict === 'SKIP' && !a53[0].includes('rig declares no invariants.deformSliderCombinations')) {
        probes.push(`${label}: missing no-declaration reason: ${a53[0]}`);
      }
      if (test.verdict === 'FAIL') {
        const failures = run.stdout.split('\n').filter((line) => line.startsWith('  FAIL  '));
        const detail = a53[0];
        const [first, second] = test.name === 'reordered' ? ['right_pose', 'left_pose'] : ['left_pose', 'right_pose'];
        const attachment = test.name === 'linked' ? 'panel/follower' : 'panel/panel';
        if (failures.length !== 1 || !/1 of 1.*reverse winding/.test(detail) ||
            !['default', attachment, '50.000', '-10.000', 'triangle 0', 'key 1', '"left"=1', '"right"=1'].every((token) => detail.includes(token)) ||
            detail.split('t=1.000000s').length !== 3 ||
            !detail.includes(first) || detail.indexOf(second) <= detail.indexOf(first)) {
          probes.push(`${label}: expected only A53, the folded triangle and the declared dial order: ${failures.join(' | ')}`);
        }
      }
    }
    if (JSON.stringify(reports[0]) !== JSON.stringify(reports[1])) {
      probes.push(`${test.name}: suppliers printed different A53 rows: ${JSON.stringify(reports)}`);
    }
  }
  for (const entry of ['cli.ts', 'cli_core.ts']) {
    for (const [test, files] of [
      ['empty', ['skeleton.json', 'skeleton.atlas', MODEL_DOCUMENT_FILE]],
      ['spine-profile', ['skeleton.json', 'skeleton.atlas']],
    ] as const) {
      for (const file of files) {
        const base = join(dir, `undeclared-${entry}`, file);
        const candidate = join(dir, `${test}-${entry}`, file);
        if (!existsSync(base) || !existsSync(candidate) || !readFileSync(base).equals(readFileSync(candidate))) {
          probes.push(`${test}/${entry}: ${file} missing or differs from the undeclared build`);
        }
      }
    }
  }
  const ok = probes.length === 0;
  say(
    'VF24_BOTH_BUILD_ENTRIES_GATE_DECLARED_SLIDER_COMBINATIONS',
    ok,
    probeDetail(ok, probes, `${cases.length} inputs on each CLI: undeclared and empty SKIP, disjoint PASS, fold, reorder and linked follower FAIL with A39 green, spine PROF, and four named refusals`),
    'issue #1786: two individually safe sliders can reverse winding together while disjoint edits preserve it',
  );
}
