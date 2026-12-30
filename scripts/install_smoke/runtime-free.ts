import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { type CaseContext } from './case-context.ts';
import { NAME, RUNTIME } from './package.ts';
import { type Ran, childExit, onPath } from './child.ts';
import { RIG_SPEC } from './fixture.ts';
import { FULL_OUT } from './build-evidence.ts';
import { bundlerOnce } from './tools.ts';
import { MESHCOMPARE_CASE, MESHCOMPARE_MOVED, MESHCOMPARE_PROBE_SOURCE, MESHCOMPARE_STEP } from './meshcompare-probe.ts';
import { CORE_POSE_STEP, CORE_POSE_CASE, CORE_BROWSER_STEP, CORE_BROWSER_CASE, CORE_PROBE_BONE, CORE_BUNDLE_DIR, CORE_BUNDLE_FILE, NODE_REFUSAL, CORE_PROBE_SOURCE, BROWSER_ENTRY_SOURCE, browserConfigSource } from './core-probe.ts';

export function probeMeshComparison(ctx: CaseContext, outDir: string): void {
  const { home, run, fault, result } = ctx;
  const { notes } = result;
  // MQ45 (issue #1230): the motion comparison from this install, the runtime gone. It reads `build/` for the reason
  // render and check do — the build comparison holds it to the core entry's bytes, and a broken core build
  // then reddens one step rather than three.
  if (existsSync(join(outDir, 'skeleton.model.json'))) {
    writeFileSync(
      join(home, 'meshcompare_probe.json'),
      `${JSON.stringify({ runtime: RUNTIME, model: `${FULL_OUT}/skeleton.model.json`, plate: 'parts/flag.png', slot: 'flag', attachment: 'flag', animation: 'wave', fps: 12, moved: MESHCOMPARE_MOVED }, null, 2)}\n`,
    );
    writeFileSync(join(home, 'meshcompare_probe.mjs'), MESHCOMPARE_PROBE_SOURCE);
    const compared = run('bun', [join(home, 'meshcompare_probe.mjs')], home);
    result.output += compared.out;
    const compareBad = compared.out.split('\n').filter((line) => line.startsWith('MESHCOMPARE_BAD '));
    const compareCounts = /^MESHCOMPARE_COUNTS (.+)$/m.exec(compared.out)?.[1];
    for (const line of compareBad) fault(MESHCOMPARE_STEP, `${MESHCOMPARE_CASE}: ${line.slice('MESHCOMPARE_BAD '.length)}`);
    if (compareCounts === undefined || compared.status !== 0) {
      if (compareBad.length === 0) fault(MESHCOMPARE_STEP, `${MESHCOMPARE_CASE}: the comparison probe ${childExit(compared)} without a verdict. ${compared.out.trim().slice(0, 2000)}`);
    } else {
      notes.push(`without ${RUNTIME}: ${MESHCOMPARE_CASE} — ${compareCounts}`);
    }
  } else {
    fault(MESHCOMPARE_STEP, `${MESHCOMPARE_CASE}: the full entry wrote no build/skeleton.model.json, so there is no build to compare`);
  }
}

// Issue #1275: run the installed poser directly and through the browser bundle on the same full build.
export function probeCore(ctx: CaseContext, outDir: string): void {
  const { home, run, timePhase, recordChild, fault, result } = ctx;
  const { notes } = result;
  if (existsSync(join(outDir, 'skeleton.model.json'))) {
    writeFileSync(
      join(home, 'core_probe.json'),
      `${JSON.stringify({ runtime: RUNTIME, model: `${FULL_OUT}/skeleton.model.json`, bone: CORE_PROBE_BONE, bones: RIG_SPEC.bones.map((b) => b.name), bundle: `${CORE_BUNDLE_DIR}/${CORE_BUNDLE_FILE}` }, null, 2)}\n`,
    );
    writeFileSync(join(home, 'core_probe.mjs'), CORE_PROBE_SOURCE);
    const read = (ran: Ran): { bad: string[]; matrix: string | undefined; bones: string | undefined } => ({
      bad: ran.out.split('\n').filter((line) => line.startsWith('CORE_BAD ')).map((line) => line.slice('CORE_BAD '.length)),
      matrix: /^CORE_MATRIX (.+)$/m.exec(ran.out)?.[1],
      bones: /^CORE_BONES (.+)$/m.exec(ran.out)?.[1],
    });
    const direct = run('bun', [join(home, 'core_probe.mjs'), 'direct'], home);
    result.output += direct.out;
    const posed = read(direct);
    for (const line of posed.bad) fault(CORE_POSE_STEP, `${CORE_POSE_CASE}: ${line}`);
    if (direct.status !== 0 || posed.matrix === undefined || posed.bones === undefined) {
      if (posed.bad.length === 0) fault(CORE_POSE_STEP, `${CORE_POSE_CASE}: the pose probe ${childExit(direct)} without a verdict. ${direct.out.trim().slice(0, 2000)}`);
    } else {
      notes.push(`without ${RUNTIME}: ${CORE_POSE_CASE} — readModel then poseRawSetup through ${NAME}/core posed ${RIG_SPEC.bones.length} bone(s); ${CORE_PROBE_BONE} ${posed.matrix}; f32 held the decimal tie and signed zero`);
    }

    // The browser bundle.
    const tool = bundlerOnce(timePhase, run);
    const node = onPath('node', recordChild);
    for (const f of tool.faults) fault(CORE_BROWSER_STEP, f);
    if (node === null) fault(CORE_BROWSER_STEP, `${CORE_BROWSER_CASE}: \`node\` is not on PATH, and vite runs on it`);
    if (tool.faults.length === 0 && node !== null) {
      writeFileSync(join(home, 'browser_entry.mjs'), BROWSER_ENTRY_SOURCE);
      writeFileSync(join(home, 'vite.browser.config.mjs'), browserConfigSource());
      const built = timePhase('build', 'vite-browser', () => run('node', [tool.js, 'build', '--config', 'vite.browser.config.mjs'], home));
      result.output += built.out;
      const bundle = join(home, CORE_BUNDLE_DIR, CORE_BUNDLE_FILE);
      const refused = built.out.split('\n').find((line) => line.includes(NODE_REFUSAL));
      const externalised = built.out.split('\n').find((line) => /externali[sz]ed for browser compatibility/.test(line));
      if (built.status !== 0 || !existsSync(bundle)) {
        fault(CORE_BROWSER_STEP, `${CORE_BROWSER_CASE}: \`vite build\` (vite ${tool.version}, library mode) of ${NAME}/core ${childExit(built)} and wrote ${existsSync(bundle) ? '' : 'no '}${CORE_BUNDLE_DIR}/${CORE_BUNDLE_FILE}${refused === undefined ? '' : ` — ${refused.trim().slice(0, 400)}`}. ${refused === undefined ? built.out.trim().slice(0, 1500) : ''}`);
      } else if (externalised !== undefined) {
        fault(CORE_BROWSER_STEP, `${CORE_BROWSER_CASE}: vite ${tool.version} externalised a node module out of ${NAME}/core's closure: ${externalised.trim().slice(0, 400)}`);
      } else {
        const text = readFileSync(bundle, 'utf8');
        const nodeStrings = text.split('node:').length - 1;
        const modules = /(\d+) modules transformed/.exec(built.out)?.[1] ?? '?';
        if (nodeStrings !== 0) fault(CORE_BROWSER_STEP, `${CORE_BROWSER_CASE}: the bundle ${CORE_BUNDLE_DIR}/${CORE_BUNDLE_FILE} carries the string "node:" ${nodeStrings} time(s), and 0 was required`);
        const ran = run('bun', [join(home, 'core_probe.mjs'), 'bundle'], home);
        result.output += ran.out;
        const fromBundle = read(ran);
        for (const line of fromBundle.bad) fault(CORE_BROWSER_STEP, `${CORE_BROWSER_CASE}: ${line}`);
        if (ran.status !== 0 || fromBundle.bones === undefined || fromBundle.matrix === undefined) {
          if (fromBundle.bad.length === 0) fault(CORE_BROWSER_STEP, `${CORE_BROWSER_CASE}: the bundle's pose probe ${childExit(ran)} without a verdict. ${ran.out.trim().slice(0, 2000)}`);
        } else if (posed.bones !== undefined && fromBundle.bones !== posed.bones) {
          fault(CORE_BROWSER_STEP, `${CORE_BROWSER_CASE}: the bundle posed the bones ${fromBundle.bones.slice(0, 600)} and ${NAME}/core imported directly posed ${posed.bones.slice(0, 600)}; the same numbers were required`);
        } else if (nodeStrings === 0 && posed.bones !== undefined) {
          notes.push(
            `without ${RUNTIME}: ${CORE_BROWSER_CASE} — vite ${tool.version} bundled ${NAME}/core for a browser (library mode, ${modules} module(s) transformed, no node builtin resolved) into ${statSync(bundle).size} byte(s) carrying "node:" 0 times; run under Bun with globalThis.document undefined it posed ${CORE_PROBE_BONE} ${fromBundle.matrix ?? ''}, every bone identical to the direct import's; f32 held the decimal tie and signed zero`,
          );
        }
      }
    }
  } else {
    fault(CORE_POSE_STEP, `${CORE_POSE_CASE}: the full entry wrote no build/skeleton.model.json, so there is no document to pose`);
  }
}

export function renderAndCheck(ctx: CaseContext, outDir: string): void {
  const { home, bin, run, fault, result } = ctx;
  const { notes } = result;
  if (existsSync(join(outDir, 'skeleton.model.json'))) {
    const rendered = run(bin, ['render', '--candidate', 'build', '--out', 'frames'], home);
    result.output += rendered.out;
    if (rendered.status !== 0 || !existsSync(join(home, 'frames', 'frames.json'))) {
      fault('render', `SMOKE_CORE_ENTRY_RENDERS_THE_BUILD: \`rigc render --candidate build\` without ${RUNTIME} ${childExit(rendered)} and wrote ${existsSync(join(home, 'frames', 'frames.json')) ? '' : 'no '}frames/frames.json. ${rendered.out.trim().slice(0, 2000)}`);
    } else {
      notes.push(`without ${RUNTIME}: render wrote ${readdirSync(join(home, 'frames')).length} entr(ies) under frames/`);
      const checked = run(bin, ['check', '--candidate', 'build', '--frames', 'frames'], home);
      result.output += checked.out;
      const poser = checked.out.split('\n').find((line) => /\bposer\b/.test(line))?.trim() ?? '';
      if (checked.status !== 0) {
        fault('check', `SMOKE_CORE_ENTRY_CHECKS_THE_BUILD: \`rigc check --candidate build --frames frames\` without ${RUNTIME} ${childExit(checked)}. ${checked.out.trim().slice(0, 2000)}`);
      } else {
        notes.push(`without ${RUNTIME}: check exited 0${poser === '' ? '' : ` (${poser.slice(0, 160)})`}`);
      }
    }
  } else {
    fault('render', 'SMOKE_CORE_ENTRY_RENDERS_THE_BUILD: the full entry wrote no build/skeleton.model.json, so there is no build for the core entry to render');
  }
}
