import { Buffer } from 'node:buffer';
import { mkdtempSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { readModel, underSkin } from '../../src/core/index.ts';
import { physicsClockStep } from '../../src/core/raw.ts';
import { compileRuntime, RuntimePose, type RuntimeAnimation } from '../../src/runtime/index.ts';
import { probeModel, runtimePoserCases } from '../../tools/runtime_poser_cases.ts';
import { runtimeStage1Cases } from '../../tools/runtime_stage1_cases.ts';
import { runtimeStage2Cases } from '../../tools/runtime_stage2_cases.ts';
import { runtimeStage3Cases } from '../../tools/runtime_stage3_cases.ts';
import { codeOnly } from '../support/code-only.ts';
import { coreTreeProblems, specifiersOf, srcPopulation } from '../support/core-source-scan.ts';
import { harnessTemp } from '../support/harness-temp.ts';
import { probeDetail, reportCase } from '../support/report.ts';
import { ROOT } from '../support/root.ts';
import { seededRandom } from '../support/seeded-draws.ts';

function mixedPhysicsScene(): { probes: string[]; detail: string } {
  const scene = [true, false].map((physics) => {
    const ik = { kind: 'ik', name: 'aim', bones: ['arm'], target: 'root', mix: 0.25 };
    const spring = { kind: 'physics', name: 'j', bone: 'spring', x: 1, y: 1, rotate: 0.7, fps: 120, wind: 0.4, gravity: 1.1, mix: 0 };
    const atlas = { width: 10, height: 10, offsetX: 0, offsetY: 0, originalWidth: 10, originalHeight: 10 };
    const text = probeModel({
      bones: [{ name: 'root', rotation: 13 }, { name: 'arm', parent: 'root', x: -5 }, { name: 'spring', parent: 'root', x: 7, y: 3, length: 20 }],
      slots: [{ name: 's', bone: 'spring', setup: 'p' }],
      attachments: { s: { p: { kind: 'region', width: 10, height: 10, atlas } } },
      constraints: physics ? [ik, spring] : [ik],
      events: [{ name: 'cue' }],
      animations: [{
        name: 'a', duration: 1,
        bones: [{ name: 'root', timelines: [{ name: 'rotate', keys: [{ time: 0, value: 0 }, { time: 1, value: 70 }] }] }],
        // The plain rig can still carry global physics keys with no targets.
        constraints: { ik: [], transform: [], path: [], slider: [], physics: [{ name: physics ? 'j' : '*', timelines: [
          { name: 'mix', keys: [{ time: 0, value: 0, curve: 'stepped' }, { time: 0.25, value: 1 }] },
          { name: 'reset', keys: [{ time: 0.5 }, { time: 0.875 }] },
        ] }] },
        events: [{ time: 0.25, name: 'cue' }, { time: 0.625, name: 'cue' }],
      }],
    });
    const model = compileRuntime(underSkin(readModel(text), 'default'));
    const pose = new RuntimePose(model, { clock: physicsClockStep });
    const baseline = new RuntimePose(model, { clock: physicsClockStep });
    // The unguarded physicsValues from main at 9c0fdc6e. Run it on a separate
    // pose so the reference uses local floating-point results and never the guard under test.
    baseline['physicsValues'] = function (this: RuntimePose, anim: RuntimeAnimation | null, t: number, resets: boolean): void {
      const cs = this.model.constraints;
      for (let k = 0; k < cs.length; k++) {
        const c = cs[k];
        if (c.kind !== 'physics') continue;
        const r = this['physicsRecords'][k]!;
        r.inertia = c.setup.inertia; r.strength = c.setup.strength; r.damping = c.setup.damping;
        r.massInverse = c.setup.massInverse; r.wind = c.setup.wind; r.gravity = c.setup.gravity; r.mix = c.setup.mix;
      }
      if (anim !== null) this['physicsTimelines'](anim.physics, t, 1, false, true, resets);
      if (resets) this['physicsLast'] = t;
    };
    return { physics, pose, baseline };
  });

  const probes: string[] = [];
  let frames = 0, bytes = 0, differentWorlds = 0;
  const fields = ['locals', 'world', 'light', 'dark', 'shown', 'drawOrder', 'vertices', 'deform'] as const;
  const asBytes = (values: Float64Array | Int32Array): Buffer => Buffer.from(values.buffer, values.byteOffset, values.byteLength);
  const clocks = (pose: RuntimePose, physics: boolean): Float64Array => new Float64Array([
    pose.trackTime, pose.time, pose.physicsTime, ...(physics ? [pose['physicsLast']] : []),
  ]);
  const frame = (label: string, apply: (pose: RuntimePose) => void): void => {
    frames++;
    for (const { physics, pose, baseline } of scene) {
      apply(pose); apply(baseline);
      pose.computeVertices(); baseline.computeVertices();
      const compare = (name: string, actual: Buffer, expected: Buffer): void => {
        bytes += expected.length;
        if (!actual.equals(expected)) probes.push(`${label}, ${physics ? 'physics' : 'no physics'}, ${name}: differs from main`);
      };
      for (const field of fields) compare(field, asBytes(pose[field]), asBytes(baseline[field]));
      compare(physics ? 'clocks and reset cursor' : 'clocks', asBytes(clocks(pose, physics)), asBytes(clocks(baseline, physics)));
      compare('events', Buffer.from(JSON.stringify(pose.events)), Buffer.from(JSON.stringify(baseline.events)));
    }
    if (!asBytes(scene[0].baseline.world).equals(asBytes(scene[1].baseline.world))) differentWorlds++;
  };

  frame('setup', (pose) => pose.setupPose('reset'));
  for (const { pose, baseline } of scene) { pose.setAnimation('a'); baseline.setAnimation('a'); }
  for (const [i, dt] of [0.125, 0.125, 0.125, 0.25].entries()) frame(`step ${i + 1}`, (pose) => pose.step(dt));
  frame('backward seek with physics', (pose) => pose.apply(0.375, 'update'));
  frame('wrap', (pose) => pose.step(0.5));
  frame('static seek', (pose) => pose.apply(0.75));
  frame('restore', (pose) => pose.restore('a', 2.375, 0.375));
  for (const [i, dt] of [0.125, 0.25, 0.375].entries()) frame(`restored step ${i + 1}`, (pose) => pose.step(dt));
  if (differentWorlds === 0) probes.push('the reference physics never moved either rig away from the other');
  return { probes, detail: `${frames} scene frames, two rigs, ${bytes} bytes against main; ${differentWorlds} frames with different physics and plain world transforms; setup, stepped clock, loop wrap, seeks and restore` };
}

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
  const mixed = mixedPhysicsScene();
  say('RP57_MIXED_PHYSICS_SCENE_MATCHES_MAIN_THROUGH_STEP_AND_SEEK', mixed.probes, mixed.detail);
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
