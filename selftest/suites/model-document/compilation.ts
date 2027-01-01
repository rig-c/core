import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { probeDetail } from '../../support/report.ts';
import { ANIMATIONS_PROBE_IDLE, EVERY_GROUP_ANIMATION, writeModelRecordsProbe } from '../../support/model-fixtures.ts';
import { validate } from '../../support/supplier-journal.ts';
import { compile, compileModel, type CompileOptions } from '../../../src/compile.ts';
import { MODEL_DOCUMENT_FILE, modelDocument, type CompiledModel } from '../../../src/model.ts';
import { type CompileResult } from '../../../src/types.ts';
import { type ValidateReport } from '../../../src/validate.ts';
import { gateTextsOf } from '../../support/model-probes.ts';
import { ROOT } from '../../support/root.ts';

export type Say = (name: string, ok: boolean, detail: string, why: string) => void;

/** The record probe with four animations — the spec's order `zeta, idle, Alpha, every`, not the editor's — kept on disk until `done`. */
export function modelDocumentProbe(): { result: CompileResult | null; again: CompileResult | null; opts: CompileOptions | null; refusal: string; outDir: string; done: () => void } {
  const { dirs, motionPath } = writeModelRecordsProbe();
  const body = { duration: 1, tracks: [{ bone: 'a', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 1, v: [5] }] }] };
  const done = (): void => rmSync(dirs.dir, { recursive: true, force: true });
  try {
    const motion = JSON.parse(readFileSync(motionPath, 'utf8')) as Record<string, unknown>;
    const animations = { zeta: body, idle: ANIMATIONS_PROBE_IDLE, Alpha: body, every: EVERY_GROUP_ANIMATION };
    writeFileSync(motionPath, `${JSON.stringify({ ...motion, easings: { glide: [0.42, 0, 0.58, 1] }, animations }, null, 2)}\n`);
    const opts: CompileOptions = { rigPath: dirs.rigPath, motionPath, outDir: dirs.outDir, imagesDir: dirs.dir };
    return { result: compile(opts), again: compile(opts), opts, refusal: '', outDir: dirs.outDir, done };
  } catch (err) {
    return { result: null, again: null, opts: null, refusal: (err as Error).message, outDir: dirs.outDir, done };
  }
}

export function checkCompilation(say: Say, probe: ReturnType<typeof modelDocumentProbe>, work: string): void {
  // --- MD04: A18 compares the model document, and a map order the file cannot see turns it red --
  {
    const probes: string[] = [];
    const a18 = 'A18_DETERMINISTIC_EMIT';
    let detail = '';
    if (probe.result === null || probe.again === null) probes.push(`the probe did not compile: ${probe.refusal}`);
    else {
      const first = probe.result;
      const second = probe.again;
      const gate = (modelText: string | undefined, reEmit: { skeletonText: string; atlasText: string; modelText: string }) =>
        validate({ skeletonText: first.skeletonText, atlasText: first.atlasText, atlasDir: probe.outDir, declaredDurations: first.declaredDurations, rig: first.rig, profile: 'spine', modelText, reEmit });
      const a18Failures = (report: ValidateReport): string[] => report.failures.filter((f) => f.assertion === a18).map((f) => f.detail);
      const clean = gate(modelDocument(first.model, first.skeletonText, first.atlasText), gateTextsOf(second));
      if (!clean.passed.includes(a18)) probes.push(`two compiles of the probe do not pass A18: ${a18Failures(clean).join(' | ')}`);
      // The plant: the second compile's animations inserted in reverse. The Spine emitter keys them in the
      // editor's order, so skeleton.json cannot see it; the document writes the map in the map's order.
      const reordered: CompiledModel = { ...second.model, animations: new Map([...second.model.animations].reverse()) };
      const plantedText = modelDocument(reordered, second.skeletonText, second.atlasText);
      if (plantedText === modelDocument(second.model, second.skeletonText, second.atlasText)) probes.push('reversing the animations map did not move the document');
      const planted = gate(modelDocument(first.model, first.skeletonText, first.atlasText), { ...gateTextsOf(second), modelText: plantedText });
      const said = a18Failures(planted);
      if (said.length !== 1 || !said[0].includes(MODEL_DOCUMENT_FILE) || !said[0].includes('first differing line')) probes.push(`the reordered map read ${JSON.stringify(said)}`);
      const missing = a18Failures(gate(undefined, gateTextsOf(second)));
      if (missing.length !== 1 || !missing[0].includes('no first model document')) probes.push(`a gate handed no first document read ${JSON.stringify(missing)}`);
      detail = said[0] ?? '';
    }
    const ok = probes.length === 0;
    say(
      'MD04_A18_COMPARES_THE_MODEL_DOCUMENT_AND_A_MAP_ORDER_THE_FILE_CANNOT_SEE_TURNS_IT_RED',
      ok,
      probeDetail(ok, probes, `two compiles of the probe pass A18 with their documents compared; the second's animations map inserted in reverse — which skeleton.json, keyed in the editor's order, cannot show — fails A18 alone: "${detail}"; a second compile with no first document fails by name`),
      'issue #922: A18 compares a second independent compile byte for byte, and the document is the one artifact where a `Map` iterated in an order nothing fixed would show before the Spine file does',
    );
  }

  // --- MD11: compileModel yields the model without calling the Spine emitter, and compile is it followed by the emission (issue #1026) --
  {
    const probes: string[] = [];
    let detail = '';
    const opts = probe.result === null ? null : (JSON.parse(JSON.stringify(probe.opts)) as CompileOptions);
    if (probe.result === null || opts === null) probes.push(`the probe did not compile: ${probe.refusal}`);
    else {
      const result = probe.result;
      // compile()'s result is the shape it was: the keys in the order they always came, the emitted texts beside the model.
      const KEYS = ['skeleton', 'skeletonText', 'atlasText', 'declaredDurations', 'images', 'pageGrids', 'droppedStates', 'absentParts', 'meshBones', 'meshes', 'physics', 'deformTransforms', 'trackDerivations', 'rig', 'model'];
      if (JSON.stringify(Object.keys(result)) !== JSON.stringify(KEYS)) probes.push(`compile() returns [${Object.keys(result).join(', ')}], not [${KEYS.join(', ')}]`);
      const entry = compileModel(opts);
      const spelled = (model: CompiledModel, atlasText: string): string => modelDocument(model, result.skeletonText, atlasText);
      if (spelled(entry.model, entry.atlasText) !== spelled(result.model, result.atlasText)) probes.push('the document spelled from compileModel\'s model is not the one spelled from compile()\'s');
      if (entry.atlasText !== result.atlasText || JSON.stringify(entry.declaredDurations) !== JSON.stringify(result.declaredDurations)) probes.push('compileModel\'s atlas text or declared durations are not compile()\'s');
      if ('skeleton' in entry || 'skeletonText' in entry) probes.push(`compileModel returns [${Object.keys(entry).join(', ')}], which carries an emitted skeleton`);
      // A copy of the tree whose Spine emitter throws: compileModel returns the same model there, and compile() throws the emitter's
      // error. Planted, the copy's compileModel calling the emitter is seen: the entry then throws too.
      const run = (label: string, plant: [string, string] | null): { modelSha: string; entry: string; compiled: string } => {
        const root = join(work, `md11-${label}`);
        mkdirSync(join(root, 'tools'), { recursive: true });
        cpSync(join(ROOT, 'src'), join(root, 'src'), { recursive: true });
        for (const f of ['package.json', join('tools', 'plate.ts'), join('tools', 'font5x7.ts')]) cpSync(join(ROOT, f), join(root, f));
        symlinkSync(join(ROOT, 'node_modules'), join(root, 'node_modules'), 'dir');
        const throwAt = 'export function emitSkeleton(model: SkeletonSource, header: SkeletonHeader, order: SkeletonOrder): SpineSkeletonJson {\n';
        const emitPath = join(root, 'src', 'emit_spine.ts');
        const emitText = readFileSync(emitPath, 'utf8');
        if (!emitText.includes(throwAt)) return { modelSha: '', entry: `the copy's emitSkeleton has no line "${throwAt.trim()}" to make throw`, compiled: '' };
        writeFileSync(emitPath, emitText.replace(throwAt, `${throwAt}  throw new Error('MD11_EMITTER_CALLED');\n`));
        if (plant !== null) {
          const compilePath = join(root, 'src', 'compile.ts');
          const compileText = readFileSync(compilePath, 'utf8');
          if (compileText.split(plant[0]).length !== 2) return { modelSha: '', entry: `the ${label} plant's line is not in the copy's compile.ts once`, compiled: '' };
          writeFileSync(compilePath, compileText.replace(plant[0], plant[1]));
        }
        const script = [
          `const { compile, compileModel } = await import(${JSON.stringify(join(root, 'src', 'compile.ts'))});`,
          `const { modelDocument } = await import(${JSON.stringify(join(root, 'src', 'model.ts'))});`,
          `const { createHash } = await import('node:crypto');`,
          'const opts = JSON.parse(process.env.MD11_OPTS);',
          'let modelSha = "", entry = "ok", compiled = "ok";',
          'try { const b = compileModel(opts); modelSha = createHash("sha256").update(modelDocument(b.model, "", b.atlasText)).digest("hex"); } catch (e) { entry = String(e.message); }',
          'try { compile(opts); } catch (e) { compiled = String(e.message); }',
          'console.log(JSON.stringify({ modelSha, entry, compiled }));',
        ].join('\n');
        const child = spawnSync(process.execPath, ['-e', script], { cwd: root, encoding: 'utf8', env: { ...process.env, MD11_OPTS: JSON.stringify(opts) } });
        try {
          return JSON.parse(child.stdout.trim().split('\n').pop() ?? '') as { modelSha: string; entry: string; compiled: string };
        } catch {
          return { modelSha: '', entry: `the child printed no result (exit ${child.status}): ${child.stderr.slice(0, 200)}`, compiled: '' };
        }
      };
      const own = createHash('sha256').update(modelDocument(entry.model, '', entry.atlasText)).digest('hex');
      const clean = run('throwing', null);
      if (clean.entry !== 'ok') probes.push(`with the emitter made to throw, compileModel threw: ${clean.entry}`);
      else if (clean.modelSha !== own) probes.push('with the emitter made to throw, compileModel\'s model spells another document than this tree\'s');
      if (!clean.compiled.includes('MD11_EMITTER_CALLED')) probes.push(`with the emitter made to throw, compile() read ${JSON.stringify(clean.compiled.slice(0, 160))}, not the emitter's error`);
      const planted = run('entry-emits', [
        '  return withDroppedStates((droppedStates) => compileInto(opts, droppedStates));',
        '  return withDroppedStates((droppedStates) => {\n' +
          '    const built = compileInto(opts, droppedStates);\n' +
          '    emitSkeleton(built.model, { ...built.header, bounds: null }, EDITOR_ORDERS);\n' +
          '    return built;\n' +
          '  });',
      ]);
      if (!planted.entry.includes('MD11_EMITTER_CALLED')) probes.push(`the copy whose compileModel calls the emitter read ${JSON.stringify(planted.entry.slice(0, 160))}, not the emitter's error`);
      detail = `compile() returns its ${KEYS.length} keys in the order they came; compileModel's model spells the document compile()'s does, with its atlas text and declared durations, and carries no skeleton; in a copy of the tree whose emitSkeleton throws, compileModel returns that model (the same document, sha256 ${own.slice(0, 12)}…) and compile() throws the emitter's error; the copy planted to call the emitter from compileModel throws it there too`;
    }
    const ok = probes.length === 0;
    say(
      'MD11_COMPILE_MODEL_YIELDS_THE_MODEL_WITH_THE_EMITTER_THROWING_AND_COMPILE_IS_IT_FOLLOWED_BY_THE_EMISSION',
      ok,
      probeDetail(ok, probes, detail),
      'issue #1026: a build with no Spine pair needs a compile that does not call the Spine emitter, and the two entries must not drift — compile() is the entry and the emission, so the model a caller gets either way is one model',
    );
  }
}
