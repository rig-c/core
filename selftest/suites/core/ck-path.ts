import { probeDetail } from '../../support/report.ts';
import { seededRandom } from '../../support/seeded-draws.ts';
import { cpSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { UNSTATED_REFERENCE_SCALE } from '../../../src/emit_spine.ts';
import { MODEL_DOCUMENT_FILE } from '../../../src/model.ts';
import { type OracleDump } from '../../../tools/pose_oracle.ts';
import { readModel } from '../../../src/core/index.ts';
import { gateBuilt, type BuiltRow } from '../../../tools/core_gate.ts';
import { type runCp } from './cp.ts';
import { type PathSpec, type Obj, type CoreContext } from './context.ts';
import { type runCc } from './cc.ts';
import { type runCk } from './ck.ts';
import { type runCq } from './cq.ts';
import { type runClAfterCorpus } from './cl.ts';

export function runCkPath(
  { parent, say, unit, built, work, examplesHole }: CoreContext,
  { WALK_POINTS, pathLengthsOf, pathPair, pathCompare }: ReturnType<typeof runCp>,
  { amplify, within }: ReturnType<typeof runCc>,
  { ckModels, stepOptions, stepSpine, oneStepProbe, someComponents, stepCompare, plantedRecord }: ReturnType<typeof runCk>,
  { posedSkips }: ReturnType<typeof runCq>,
  { GRID9 }: ReturnType<typeof runClAfterCorpus>,
): void {

  // --- CK14: a stepped physics constraint and a deformed walked path pose in the runtime's order, before and after the path --
  if (parent) {
    const probes: string[] = [];
    const xy = WALK_POINTS[3];
    const deform = { slot: 'o', attachment: 'q', keys: [{ time: 0, offset: 2, vertices: [3, -4, 5, 6] }, { time: 1 }] };
    const physics = { type: 'physics', name: 'k', bone: 's', x: 1, y: 1, rotate: 1, inertia: 0.7, strength: 60 };
    const path = { type: 'path', name: 'p', bones: ['b', 'c'], slot: 'o', rotateMode: 'chain', spacingMode: 'proportional' };
    const specOf = (order: 'physics first' | 'path first', deformed: boolean): PathSpec => ({
      bones: [{ name: 'root' }, { name: 's', parent: 'root', x: 20, y: 10, length: 30 }, { name: 'b', parent: 'root', length: 10 }, { name: 'c', parent: 'b', x: 10, length: 10 }, ...amplify('c')],
      slots: [{ name: 'o', bone: 's', attachment: 'q' }],
      paths: { o: { q: { xy, closed: true, constantSpeed: false, lengths: pathLengthsOf(xy) } } },
      constraints: order === 'physics first' ? [physics, path] : [path, physics],
      boneKeys: { s: { translate: [{ time: 0, x: 0, y: 0 }, { time: 0.4, x: 40, y: -20 }, { time: 1, x: -10, y: 5 }] } },
      ...(deformed ? { deform } : {}),
    });
    const lines: string[] = [];
    for (const order of ['physics first', 'path first'] as const) {
      const pair = pathPair(specOf(order, true));
      ckModels.push(pair.model);
      for (const options of [stepOptions(1 / 60), stepOptions(0.013, 30, 'irr')]) {
        const c = pathCompare(pair, options);
        const skipped = posedSkips(c).concat(c.skipped.filter((x) => /^animations\.(attachments|drawOrder|clips|events):/.test(x)));
        if (!c.identical || skipped.length > 0) probes.push(`${order}, dt ${options.dt}: ${skipped.join('; ') || c.first}`);
      }
      const stepped = stepSpine(pair, stepOptions(1 / 60));
      const unstepped = stepSpine(pair, GRID9);
      const undeformed = stepSpine(pathPair(specOf(order, false)), stepOptions(1 / 60));
      const cRows = (d: OracleDump): string => JSON.stringify(d.animations[0].samples.map((x) => x.bones.find((r) => r[0] === 'c')));
      const physicsMoves = cRows(stepped) !== cRows(unstepped);
      const deformMoves = cRows(stepped) !== cRows(undeformed);
      if (order === 'physics first' && !physicsMoves) probes.push('physics first: the stepped physics did not move the walked chain, so the probe held nothing about the order');
      if (!deformMoves) probes.push(`${order}: the deform did not move the walked chain`);
      lines.push(`${order}: the chain ${physicsMoves ? 'moved' : 'unmoved'} by the step, moved by the deform`);
    }
    const ok = probes.length === 0;
    say(
      'CK14_A_STEPPED_PHYSICS_CONSTRAINT_AND_A_DEFORMED_WALKED_PATH_POSE_IN_THE_RUNTIMES_ORDER',
      ok,
      probeDetail(ok, probes, `a physics constraint on the slot bone of a deformed closed path walked by a two-bone chain, before and after the path constraint: ${lines.join('; ')}; every block of both documents exact at dt 1/60 over nine grid samples and at dt 0.013 over thirty irr samples`),
      'issue #956 rebased onto #955: at each step the deform is applied with the animation and the physics constraint moves its bone inside the constraint pass, so a path after it walks the deformed curve on the stepped bone and a path before it the deformed curve on the animated one — the order is the runtime\'s, held here because no public row carries both',
    );
  }

  // --- CK15: the step reads the document's referenceScale, and a document stating 50 against a file read as 100 goes red (#958) --
  unit('CK15', () => {
    const probes: string[] = [];
    const OTHER = UNSTATED_REFERENCE_SCALE / 2;
    /** The pair with both spellings stating `spine` and `model` as the reference scale (`undefined`: the Spine header omits it). */
    const rescaled = (pair: { spine: string; model: string }, spine: number | undefined, model: number): { spine: string; model: string } => {
      const file = JSON.parse(pair.spine) as { skeleton: Obj };
      if (spine === undefined) delete file.skeleton.referenceScale;
      else file.skeleton.referenceScale = spine;
      return { spine: JSON.stringify(file), model: JSON.stringify({ ...(JSON.parse(pair.model) as Obj), referenceScale: model }) };
    };
    const N = 50;
    const rnd = seededRandom(95801);
    let agreeing = 0;
    let moved = 0;
    let constant = 0;
    let still = 0;
    let samples = 0;
    for (let i = 0; i < N; i++) {
      const R = within(rnd);
      const withWind = oneStepProbe(rnd, { ...someComponents(rnd), wind: R(-50, 50), gravity: R(-50, 50) });
      const without = oneStepProbe(rnd, someComponents(rnd));
      ckModels.push(withWind.pair.model);
      // Both spellings stating the other value: the core reads the document's, so it is exact.
      const both = stepCompare(rescaled(withWind.pair, OTHER, OTHER), withWind.options);
      samples += both.boneSamples;
      if (both.identical && posedSkips(both).length === 0) agreeing++;
      else if (probes.length < 3) probes.push(`probe ${i}, both stating ${OTHER}: ${posedSkips(both).join('; ') || both.first}`);
      // The step reading the parser's value as a constant, as it did before #958, in a copy: red where the plant below is.
      if (!stepCompare(rescaled(withWind.pair, OTHER, OTHER), withWind.options, plantedRecord((r) => ({ ...r, referenceScale: UNSTATED_REFERENCE_SCALE }))).identical) constant++;
      // The planted document: stating the other value against a file whose header omits it (read as the parser's).
      if (!stepCompare(rescaled(withWind.pair, undefined, OTHER), withWind.options).identical) moved++;
      // Without wind or gravity the field reaches nothing: the same plant stays exact.
      if (stepCompare(rescaled(without.pair, undefined, OTHER), without.options).identical) still++;
      else if (probes.length < 3) probes.push(`probe ${i} without wind or gravity went red with the document stating ${OTHER}`);
    }
    if (agreeing !== N) probes.push(`${agreeing} of ${N} probes exact with both spellings stating ${OTHER}`);
    if (moved === 0) probes.push(`the document stating ${OTHER} against a file read as ${UNSTATED_REFERENCE_SCALE} left every wind-and-gravity probe exact`);
    if (constant !== moved) probes.push(`the step reading ${UNSTATED_REFERENCE_SCALE} as a constant in a copy turned ${constant} of ${N} red, the planted document ${moved}`);
    // The tree: each row's document rewritten to state the other value, its Spine files untouched.
    const reads = (text: string): boolean => {
      const doc = readModel(text);
      const stated = doc.constraints.some((c) => c.record?.kind === 'physics' && (c.record.wind !== 0 || c.record.gravity !== 0));
      const keyed = doc.animations.some((a) => (a.constraints.physicsKeyed ?? []).some((t) => t.kind === 'wind' || t.kind === 'gravity'));
      return stated || keyed;
    };
    const planted: BuiltRow[] = [];
    const declaring: string[] = [];
    const reading: string[] = [];
    for (const b of built) {
      const path = join(b.out, MODEL_DOCUMENT_FILE);
      if (!existsSync(path)) continue;
      const text = readFileSync(path, 'utf8');
      if (readModel(text).constraints.some((c) => c.kind === 'physics')) declaring.push(b.name);
      if (reads(text)) reading.push(b.name);
      const dir = join(work, 'refscale', basename(dirname(b.out)));
      cpSync(dirname(b.out), dir, { recursive: true });
      const out = join(dir, basename(b.out));
      writeFileSync(join(out, MODEL_DOCUMENT_FILE), `${JSON.stringify({ ...(JSON.parse(text) as Obj), referenceScale: OTHER }, null, 2)}\n`);
      planted.push({ ...b, out });
    }
    const red = gateBuilt(planted).filter((r) => r.stepped?.verdict === 'DIFF').map((r) => r.name).sort();
    reading.sort();
    if (JSON.stringify(red) !== JSON.stringify(reading)) probes.push(`the tree with every document stating ${OTHER}: red on [${red.join(', ')}], the rows reading wind or gravity are [${reading.join(', ')}]`);
    const quiet = declaring.filter((n) => !reading.includes(n));
    const tree = reading.length === 0 ? `HOLE: no tree row reads wind or gravity${examplesHole === null ? '' : ` (${examplesHole})`}, so the tree half turned nothing red` : `red on exactly [${red.join(', ')}], the ${reading.length} row(s) reading wind or gravity`;
    const ok = probes.length === 0;
    say(
      'CK15_THE_STEP_READS_THE_DOCUMENTS_REFERENCE_SCALE_AND_A_DOCUMENT_STATING_ANOTHER_THAN_THE_FILE_TURNS_THE_WIND_AND_GRAVITY_ROWS_RED',
      ok,
      probeDetail(ok, probes, `${N} wind-and-gravity probes exact with both spellings stating ${OTHER} (${samples} bone-samples), ${moved} of ${N} red with the document alone stating it against a file read as ${UNSTATED_REFERENCE_SCALE} and ${constant} of ${N} with the step reading ${UNSTATED_REFERENCE_SCALE} as a constant in a copy, and ${still} of ${N} without wind or gravity exact under the same plant; over the ${built.length} tree rows with every document stating ${OTHER}: ${tree}; declaring physics and reading neither, exact: [${quiet.join(', ')}]`),
      'issue #958: the core stepped wind and gravity over the parser\'s 100 as a constant; the document now states the skeleton\'s reference scale and the step reads it, so a document disagreeing with the file it came from turns red exactly where wind or gravity reads it — a row declaring physics that reads neither is untouched by it',
    );
  });
}
