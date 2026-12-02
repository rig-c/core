import { mkdtempSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { runtimePoserCases } from '../../tools/runtime_poser_cases.ts';
import { runtimeStage1Cases } from '../../tools/runtime_stage1_cases.ts';
import { runtimeStage2Cases } from '../../tools/runtime_stage2_cases.ts';
import { runtimeStage3Cases } from '../../tools/runtime_stage3_cases.ts';
import { codeOnly } from '../support/code-only.ts';
import { coreTreeProblems, specifiersOf, srcPopulation } from '../support/core-source-scan.ts';
import { harnessTemp } from '../support/harness-temp.ts';
import { probeDetail, reportCase } from '../support/report.ts';
import { ROOT } from '../support/root.ts';
import { seededRandom } from '../support/seeded-draws.ts';

// ---------------------------------------------------------------------------
// the runtime poser (issue #1591)
// ---------------------------------------------------------------------------
function runRuntimePoserSuite(): number {
  console.log('\n── the runtime poser: a production in-place poser held equal to the oracle at tolerance 0 by core_gate\'s third dumper (issue #1591) ──');
  let bad = 0;
  const why = 'issue #1591: the runtime poser is a second implementation of every construct it covers, so it is held to the oracle at tolerance 0 rather than trusted, and every construct it does not cover is refused by name';
  const say = (name: string, probes: string[], detail: string): void => {
    bad += reportCase(name, probes.length === 0, probeDetail(probes.length === 0, probes, detail), why);
  };
  const root = ROOT;
  const work = mkdtempSync(join(harnessTemp(), 'rigc-runtime-poser-'));
  try {
    runtimeStage1Cases(say);
    runtimeStage2Cases(say);
    runtimeStage3Cases(say);
    runtimePoserCases(say, { root, work, random: seededRandom });
  } finally {
    rmSync(work, { recursive: true, force: true });
  }

  // --- RP10: src/runtime/ links nothing from spine-core and nothing impure, and the oracle does not import it --
  {
    const population = srcPopulation(root);
    const probes = coreTreeProblems(population, 'src/runtime/');
    const files = [...population.keys()].filter((p) => p.startsWith('src/runtime/'));
    const base = population.get('src/runtime/model.ts') ?? '';
    const plants: Array<[string, string]> = [
      ['a value import of the runtime package', `${base}\nimport { Skeleton } from '@esotericsoftware/spine-core';\n`],
      ['a type import of the runtime package', `${base}\nimport type { Skeleton } from '@esotericsoftware/spine-core';\n`],
      ['a clock', `${base}\nconst at = performance.now();\n`],
      ['a module outside src/', `${base}\nimport { r } from '../../tools/pose_oracle.ts';\n`],
      ['a src module that links the runtime package', `${base}\nimport { validate } from '../validate.ts';\n`],
    ];
    for (const [label, text] of plants) {
      const planted = new Map(population);
      planted.set('src/runtime/model.ts', text);
      if (coreTreeProblems(planted, 'src/runtime/').length <= probes.length) probes.push(`${label}, planted in src/runtime/model.ts, raised nothing`);
    }
    // The oracle is the reference: no file under src/core/ reaches the runtime poser, so the two are not checking each other's assumptions.
    const oracleImports = (pop: ReadonlyMap<string, string>): string[] => [...pop].filter(([p]) => p.startsWith('src/core/')).flatMap(([p, text]) => specifiersOf(codeOnly(text)).filter(({ spec }) => spec.startsWith('.') && join(dirname(p), spec).split('\\').join('/').startsWith('src/runtime/')).map(({ spec }) => `${p} imports "${spec}"`));
    probes.push(...oracleImports(population));
    const reached = new Map(population);
    reached.set('src/core/raw.ts', `${population.get('src/core/raw.ts') ?? ''}\nimport { RuntimePose } from '../runtime/index.ts';\n`);
    if (oracleImports(reached).length === 0) probes.push('an import of the runtime poser planted in src/core/raw.ts was not seen');
    say(
      'RP10_SRC_RUNTIME_LINKS_NOTHING_FROM_SPINE_CORE_NOTHING_IMPURE_AND_THE_ORACLE_DOES_NOT_IMPORT_IT',
      probes,
      `${files.length} file(s) under src/runtime/ and the src/ modules they reach by value: no import of the runtime package, as a value or a type, no child process, network, file system or clock, nothing outside src/; ${plants.length} plants each raise a problem; no file under src/core/ imports src/runtime/, and one planted there is seen`,
    );
  }
  return bad;
}

export { runRuntimePoserSuite };
