import { probeDetail } from '../../support/report.ts';
import { runCli } from '../../support/run-cli.ts';
import { ROOT } from '../../support/root.ts';
import { withoutPages, withoutStated } from '../../support/emit-hash-helpers.ts';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { MODEL_DOCUMENT_FILE } from '../../../src/model.ts';
import { parseAtlasText } from '../../../src/atlas.ts';
import {
  BACKGROUND,
  FRAMES_SIDECAR,
  framingViewport,
  loadPosable,
  PROTOCOL_FPS,
  renderFrame,
  sampleAnimation,
  substituteTexture,
  textureSubstitutionFromText,
} from '../../../src/render.ts';
import { readPlate } from '../../../tools/plate.ts';
import { readModel } from '../../../src/core/index.ts';
import { corePoser } from '../../../src/render_core.ts';
import type { Gallery } from './gallery.ts';
import { spineCoreImportNames, writeSpineCoreStub, runCliStubbed } from './runtime-stub.ts';
import { digestDifferences, poserLine, dirDigests } from './digests.ts';

export function runRuntimeIsolation({ work, say, galleryBuilds }: Gallery): void {
  // --- RC11–RC12: a rigc build the core poses reads nothing through spine-core (issue #1014) --
  //
  // `render`, `render --geometry` and `check` on a rigc build pose it through
  // the core, and since #1014 they also read everything else — the names their
  // flags are checked against, the subset and skin rosters, the stage, the
  // bone tree, the pages — without spine-core. RC11 runs them under a
  // module-resolution hook that makes every access to the runtime throw by
  // name (`writeSpineCoreStub`), on the cheapest gallery build RC01 drew, and
  // holds each to the unstubbed run: exit 0, the same stdout, every file the
  // same bytes; `--version` with no access at load; and the same commands on a
  // Spine export (that build with its model document taken away) and `--poser
  // spine` refused by name, the runtime named as what they need. RC12 plants
  // three faults in a copy of the tree — an access at load, a core-path read
  // through spine-core, and the export's sentence taken away — and reads
  // RC11's own probes red on each.
  {
    const probes: string[] = [];
    let figures = '';
    type Step = 'load' | 'render' | 'geometry' | 'check' | 'export' | 'spine';
    const ALL: ReadonlySet<Step> = new Set<Step>(['load', 'render', 'geometry', 'check', 'export', 'spine']);
    const names = spineCoreImportNames(ROOT);
    const stub = writeSpineCoreStub(work, names);
    // The cheapest row by its skeleton's bytes — chosen by measurement, so no gallery name is written here.
    const row = [...galleryBuilds].sort((x, y) => statSync(join(x.out, 'skeleton.json')).size - statSync(join(y.out, 'skeleton.json')).size || (x.name < y.name ? -1 : 1))[0];
    const exportDir = row === undefined ? '' : join(dirname(row.out), 'rc10-export');
    const sentence = (skeleton: string, why: string): string => `${skeleton} is posed through spine-core (${why}), and the runtime could not be used: SPINE_CORE_LOADED`;
    const NEEDS = 'spine-core is what poses a Spine export, --poser spine and a fallback the poser line names';
    /** The commands RC11 holds, by step; `dir` is where the run writes. */
    const commands = (out: string, frames: string): Record<'render' | 'geometry' | 'check', (dir: string) => string[]> => ({
      render: (dir) => ['render', '--candidate', out, '--max', '96', '--out', dir],
      geometry: (dir) => ['render', '--candidate', out, '--geometry', '--max', '96', '--out', dir],
      check: (dir) => ['check', '--candidate', out, '--frames', frames, '--json', join(dir, 'check.json')],
    });
    /** One unstubbed run of each command, the twin each stubbed run is held to. */
    const plain = new Map<string, { status: number | null; stdout: string; dir: string; files: Map<string, string> }>();
    /** What a stubbed run that failed says: the stub's own `SPINE_CORE_LOADED: <name>…` token where it reached one, else its first line. */
    const touched = (stderr: string): string =>
      /SPINE_CORE_LOADED: [A-Za-z]\w*(?:\.\w+)*(?: \(new\)|\(\))?/.exec(stderr)?.[0] ?? JSON.stringify(stderr.trim().split('\n')[0]?.slice(0, 200) ?? '');
    /** RC11's probes over the tree at `root`, for the steps asked: empty is the tree green. */
    const readStubbed = (root: string, label: string, steps: ReadonlySet<Step>): string[] => {
      const out: string[] = [];
      if (row === undefined) return ['no gallery build to run'];
      const frames = existsSync(join(dirname(row.out), 'ch01-frames', FRAMES_SIDECAR)) ? join(dirname(row.out), 'ch01-frames') : join(dirname(row.out), 'render');
      if (steps.has('load')) {
        const version = runCliStubbed(stub, root, ['--version']);
        const twin = runCli(['--version']);
        if (version.status !== 0 || version.stdout !== twin.stdout) out.push(`${label}: --version exited ${version.status} — ${touched(version.stderr)}`);
      }
      const cmds = commands(row.out, frames);
      for (const step of ['render', 'geometry', 'check'] as const) {
        if (!steps.has(step)) continue;
        let twin = plain.get(step);
        if (twin === undefined) {
          const dir = join(work, `rc10-plain-${step}`);
          const run = runCli(cmds[step](dir));
          twin = { status: run.status, stdout: run.stdout.split(dir).join('<out>'), dir, files: dirDigests(dir) };
          plain.set(step, twin);
        }
        const dir = join(work, `rc10-${label}-${step}`);
        const run = runCliStubbed(stub, root, cmds[step](dir));
        const files = dirDigests(dir);
        const differ = digestDifferences(files, twin.files);
        if (twin.status !== 0 || twin.files.size === 0) out.push(`${label}: the unstubbed ${step} exited ${twin.status} and wrote ${twin.files.size} file(s)`);
        else if (run.status !== 0) out.push(`${label}: ${step} under the stub exited ${run.status} — ${touched(run.stderr)}`);
        else if (run.stdout.split(dir).join('<out>') !== twin.stdout) out.push(`${label}: ${step} under the stub printed other lines than the unstubbed run`);
        else if (differ.length > 0 || files.size !== twin.files.size) out.push(`${label}: ${step} under the stub wrote other files than the unstubbed run: ${differ.join(', ') || `${files.size} against ${twin.files.size}`}`);
      }
      if (steps.has('export')) {
        if (!existsSync(exportDir)) {
          cpSync(row.out, exportDir, { recursive: true });
          rmSync(join(exportDir, MODEL_DOCUMENT_FILE));
        }
        const skeleton = join(exportDir, 'skeleton.json');
        const want = sentence(skeleton, `no ${MODEL_DOCUMENT_FILE} beside ${skeleton} — a Spine export, not a rigc build`);
        for (const [cmd, args] of [['render', ['render', '--candidate', exportDir, '--out', join(work, `rc10-${label}-export`)]], ['check', ['check', '--candidate', exportDir, '--frames', frames]]] as const) {
          const run = runCliStubbed(stub, root, [...args]);
          const said = run.stderr.trim().split('\n')[0] ?? '';
          if (run.status !== 1 || !said.startsWith(`rigc ${cmd}: ${want}`) || !said.includes(NEEDS)) out.push(`${label}: ${cmd} of a Spine export under the stub exited ${run.status} saying ${JSON.stringify(said.slice(0, 200))}, not the runtime named as what an export needs`);
        }
        if (existsSync(join(work, `rc10-${label}-export`))) out.push(`${label}: the refused export render wrote ${join(work, `rc10-${label}-export`)}`);
      }
      if (steps.has('spine')) {
        const run = runCliStubbed(stub, root, ['render', '--candidate', row.out, '--poser', 'spine', '--out', join(work, `rc10-${label}-spine`)]);
        const said = run.stderr.trim().split('\n')[0] ?? '';
        if (run.status !== 1 || !said.startsWith(`rigc render: ${sentence(join(row.out, 'skeleton.json'), '--poser spine')}`)) out.push(`${label}: --poser spine under the stub exited ${run.status} saying ${JSON.stringify(said.slice(0, 200))}`);
      }
      return out;
    };
    probes.push(...readStubbed(ROOT, 'tree', ALL));
    if (row !== undefined) {
      figures =
        `${row.name}, the smallest gallery build by its skeleton's bytes, under a preload hook stubbing all ${names.length} spine-core name(s) the tree imports: ` +
        `--version, render, render --geometry and check exit 0 with the unstubbed run's lines and ${[...plain.values()].reduce((n, t) => n + t.files.size, 0)} file(s) to the byte; ` +
        'render and check of that build with its model document taken away, and render --poser spine, exit 1 naming the input and the runtime as what it needs';
    }
    const held = probes.length === 0;
    say(
      'RC11_A_RIGC_BUILD_RENDERS_AND_CHECKS_WITH_SPINE_CORE_STUBBED_AND_AN_EXPORT_IS_REFUSED_NAMING_THE_RUNTIME',
      held,
      probeDetail(held, probes, figures),
      'issue #1014: the core poser was independent of the runtime in its module (CO04) and not in the commands — every render ' +
        'and check of a rigc build loaded the pair through spine-core before choosing the poser, and seven reads of it at module ' +
        'load reached the runtime on every command. Only a run with the runtime made unusable can show what a command reaches',
    );

    // RC12 — each plant in its own copy of the tree (src/, cli.ts, package.json, the two tools src/ imports; node_modules linked, never written).
    const plantTree = (label: string, file: string, from: string, to: string): { root: string; occurrences: number } => {
      const root = join(work, `rc11-${label}`);
      mkdirSync(join(root, 'tools'), { recursive: true });
      cpSync(join(ROOT, 'src'), join(root, 'src'), { recursive: true });
      for (const f of ['cli.ts', 'package.json', join('tools', 'plate.ts'), join('tools', 'font5x7.ts')]) cpSync(join(ROOT, f), join(root, f));
      symlinkSync(join(ROOT, 'node_modules'), join(root, 'node_modules'), 'dir');
      const text = readFileSync(join(root, file), 'utf8');
      const occurrences = text.split(from).length - 1;
      writeFileSync(join(root, file), text.split(from).join(to));
      return { root, occurrences };
    };
    const plantProbes: string[] = [];
    const reds: string[] = [];
    const plants: Array<{ label: string; file: string; from: string; to: string; steps: Step[]; expect: string }> = [
      {
        label: 'eager',
        file: join('src', 'validate.ts'),
        from: 'export function physicsTimelineNames(): Record<number, string> {',
        to: 'export const PLANTED_EAGER_ACCESS = Property.physicsConstraintMass;\nexport function physicsTimelineNames(): Record<number, string> {',
        steps: ['load', 'render'],
        expect: 'SPINE_CORE_LOADED: Property.physicsConstraintMass',
      },
      {
        label: 'core-read',
        file: join('src', 'render_shared', 'candidate.ts'),
        // Since issue #1020 the core path's facts are `coreFacts`' (the document's, and the skeleton's own JSON for what it does not state); #1026 gave both readers the atlas text, for its scale lines.
        from: 'return { choice, facts: coreFacts(input.skeletonText, input.atlasText, choice.core, chosen.document),',
        to: 'return { choice, facts: spineFacts(spineData(), input.atlasText),',
        steps: ['render'],
        expect: 'SPINE_CORE_LOADED',
      },
      {
        label: 'no-sentence',
        file: join('src', 'render.ts'),
        from: '    void TextureAtlas.prototype;\n',
        to: '',
        steps: ['export'],
        expect: 'not the runtime named as what an export needs',
      },
    ];
    for (const plant of plants) {
      const { root, occurrences } = plantTree(plant.label, plant.file, plant.from, plant.to);
      if (occurrences !== 1) {
        plantProbes.push(`the ${plant.label} plant found ${occurrences} occurrence(s) of its line in ${plant.file}, not 1`);
        continue;
      }
      const read = readStubbed(root, plant.label, new Set(plant.steps));
      if (read.length === 0) plantProbes.push(`the ${plant.label} plant (${plant.file}) left RC11's ${plant.steps.join(', ')} green`);
      else if (!read.some((p) => p.includes(plant.expect))) plantProbes.push(`the ${plant.label} plant read red for another reason: ${read[0].slice(0, 200)}`);
      else reds.push(`${plant.label} (${plant.steps.join(', ')}: ${read.length} probe(s))`);
    }
    const plantsHeld = plantProbes.length === 0 && reds.length === plants.length;
    say(
      'RC12_AN_ACCESS_AT_LOAD_A_CORE_PATH_READ_THROUGH_SPINE_CORE_OR_A_MISSING_EXPORT_SENTENCE_TURNS_RC11_RED',
      plantsHeld,
      probeDetail(
        plantsHeld,
        plantProbes,
        `in copies of the tree: one Property read added to src/validate.ts at module load, the core path's facts read through spine-core in src/render_shared/candidate.ts, ` +
          `and the runtime probe that names the export's need removed — RC11's probes red on each: ${reds.join('; ')}`,
      ),
      'RC11 reads green on a tree that never touches the runtime and on a stub that touches nothing alike; the plants are what show the stub ' +
        'sees an access at load, a read on the core path and an export refused without its sentence',
    );

    // --- RC13–RC14: a rigc build renders and checks with its skeleton.atlas gone (issue #1020) --
    //
    // RC10 drew a build without its atlas through a driver; the commands still
    // refused one before any posing. RC13 runs them, under RC11's stub, on
    // RC11's row with `skeleton.atlas` moved away: `render`, `render
    // --geometry` and `check` exit 0, every file the unstubbed run with the
    // atlas wrote is written to the byte, the stdout the same but the atlas line
    // (which says the file is not there), and `check`'s figures the same.
    // `check --texture-from` reads the foreign atlas through rigc's reader with
    // the atlas present and absent, its figures the unstubbed run's; and in
    // process, on every gallery row, the frames substituted through rigc's
    // reader and through spine-core's are drawn pixel for pixel alike. A
    // `rigc-compiled/1` document — the row's own with `pages` dropped — names on
    // the poser line that its placement is read from the atlas, and without one
    // is refused naming the file, exit 2, nothing written. RC14 plants the core
    // path opening the atlas again, the `/1` clause dropped, and the
    // substitution routed back through the runtime, and reads RC13 red on each.
    //
    // Since issue #1026 the row's document is `rigc-compiled/3` and states the
    // pages' `scale:` lines, so `check` with the atlas gone prints the texture
    // note it prints with it; the `v2` step turns the document `/2` — which
    // states neither the scale lines nor the orders and stage — and holds the
    // poser line to naming the files it reads them from, and `check` with the
    // atlas gone to saying the scale line was not read (#1020's behaviour).
    type AtlaslessStep = 'render' | 'geometry' | 'check' | 'texture' | 'v1' | 'v2';
    const ATLASLESS: ReadonlySet<AtlaslessStep> = new Set<AtlaslessStep>(['render', 'geometry', 'check', 'texture', 'v1', 'v2']);
    const figuresOf = (path: string): string => (existsSync(path) ? JSON.stringify((JSON.parse(readFileSync(path, 'utf8')) as { animations: unknown }).animations) : '(no check.json)');
    // The lines an atlas-less run may print otherwise: the atlas line (render's and check's spelling), and check's texture
    // note, whose clause about the candidate's own `scale:` line says it was not read rather than that none was declared.
    const ATLAS_LINES = ['  ..    atlas    ', '  atlas      '];
    const TEXTURE_NOTE = '  ⚠️ part of every MAE below is TEXTURE';
    const atlasLine = (stdout: string): string => stdout.split('\n').find((l) => ATLAS_LINES.some((p) => l.startsWith(p))) ?? '(no atlas line)';
    const withoutAtlasLine = (stdout: string): string => stdout.split('\n').filter((l) => !ATLAS_LINES.some((p) => l.startsWith(p)) && !l.startsWith(TEXTURE_NOTE)).join('\n');
    let textureTwin: { status: number | null; json: string } | null = null;
    /** RC13's probes over the tree at `root`, for the steps asked: empty is the tree green. */
    const readAtlasless = (root: string, label: string, steps: ReadonlySet<AtlaslessStep>): string[] => {
      const out: string[] = [];
      if (row === undefined) return ['no gallery build to run'];
      const frames = existsSync(join(dirname(row.out), 'ch01-frames', FRAMES_SIDECAR)) ? join(dirname(row.out), 'ch01-frames') : join(dirname(row.out), 'render');
      const atlasPath = join(row.out, 'skeleton.atlas');
      const modelPath = join(row.out, MODEL_DOCUMENT_FILE);
      // The foreign atlas `--texture-from` reads: a copy of the row's own, beside it so its page paths resolve.
      const foreign = join(row.out, 'rc13-texture-from.atlas');
      if (!existsSync(foreign)) copyFileSync(atlasPath, foreign);
      const textureArgs = (dir: string): string[] => ['check', '--candidate', row.out, '--frames', frames, '--texture-from', foreign, '--json', join(dir, 'check.json')];
      if (steps.has('texture') && textureTwin === null) {
        const dir = join(work, 'rc13-plain-texture');
        const run = runCli(textureArgs(dir));
        textureTwin = { status: run.status, json: join(dir, 'check.json') };
      }
      const cmds = commands(row.out, frames);
      const unpaged = (text: string): string => withoutPages(text) ?? '';
      const unstated = (text: string): string => withoutStated(text) ?? '';
      const skeletonPath = join(row.out, 'skeleton.json');
      const modelText = readFileSync(modelPath, 'utf8');
      // With the atlas there: the substitution under the stub, and a /1 document posed through the atlas, saying so.
      if (steps.has('texture')) {
        const dir = join(work, `rc13-${label}-texture-present`);
        const run = runCliStubbed(stub, root, textureArgs(dir));
        if (textureTwin === null || textureTwin.status !== 0) out.push(`${label}: the unstubbed check --texture-from exited ${textureTwin?.status}`);
        else if (run.status !== 0) out.push(`${label}: check --texture-from under the stub, the atlas present, exited ${run.status} — ${touched(run.stderr)}`);
        else if (readFileSync(join(dir, 'check.json'), 'utf8') !== readFileSync(textureTwin.json, 'utf8')) out.push(`${label}: check --texture-from under the stub wrote another check.json than the unstubbed run`);
      }
      if (steps.has('v1')) {
        writeFileSync(modelPath, unpaged(modelText));
        try {
          const dir = join(work, `rc13-${label}-v1-present`);
          const run = runCliStubbed(stub, root, cmds.render(dir));
          const line = run.stdout.split('\n').find((l) => l.startsWith('  ..    poser    ')) ?? '(no poser line)';
          const want =
            `  ..    poser    rigc core — ${modelPath} — a rigc-compiled/1 document, which does not state where each region sits on its page: that is read from ${atlasPath}; ` +
            `nor the order its skins and animations are listed in or its stage, read from ${skeletonPath}, or its pages' scale: lines, read from ${atlasPath}`;
          const twin = plain.get('render');
          if (run.status !== 0) out.push(`${label}: a rigc-compiled/1 document beside its atlas rendered under the stub with exit ${run.status} — ${touched(run.stderr)}`);
          else if (line !== want) out.push(`${label}: a rigc-compiled/1 document beside its atlas printed the poser line ${JSON.stringify(line)}, not one naming the atlas its placement is read from`);
          else if (twin !== undefined && digestDifferences(dirDigests(dir), twin.files).length > 0) out.push(`${label}: a rigc-compiled/1 document drawn through its atlas wrote other files than the /2 document: ${digestDifferences(dirDigests(dir), twin.files).join(', ')}`);
        } finally {
          writeFileSync(modelPath, modelText);
        }
      }
      if (steps.has('v2')) {
        writeFileSync(modelPath, unstated(modelText));
        try {
          const dir = join(work, `rc13-${label}-v2-present`);
          const run = runCliStubbed(stub, root, cmds.render(dir));
          const line = run.stdout.split('\n').find((l) => l.startsWith('  ..    poser    ')) ?? '(no poser line)';
          const want = `  ..    poser    rigc core — ${modelPath} — a rigc-compiled/2 document, which does not state the order its skins and animations are listed in or its stage, read from ${skeletonPath}, or its pages' scale: lines, read from ${atlasPath}`;
          const twin = plain.get('render');
          if (run.status !== 0) out.push(`${label}: a rigc-compiled/2 document beside its atlas rendered under the stub with exit ${run.status} — ${touched(run.stderr)}`);
          else if (line !== want) out.push(`${label}: a rigc-compiled/2 document beside its atlas printed the poser line ${JSON.stringify(line)}, not one naming the files its orders, stage and scale lines are read from`);
          else if (twin !== undefined && digestDifferences(dirDigests(dir), twin.files).length > 0) out.push(`${label}: a rigc-compiled/2 document wrote other files than the /3 document: ${digestDifferences(dirDigests(dir), twin.files).join(', ')}`);
        } finally {
          writeFileSync(modelPath, modelText);
        }
      }
      // Without it.
      const away = join(row.out, 'skeleton.atlas.rc13');
      copyFileSync(atlasPath, away);
      rmSync(atlasPath);
      try {
        for (const step of ['render', 'geometry', 'check'] as const) {
          if (!steps.has(step)) continue;
          const twin = plain.get(step);
          const dir = join(work, `rc13-${label}-${step}`);
          const run = runCliStubbed(stub, root, cmds[step](dir));
          if (twin === undefined || twin.status !== 0) {
            out.push(`${label}: RC11 left no green unstubbed ${step} to hold the atlas-less run to`);
            continue;
          }
          if (run.status !== 0) {
            out.push(`${label}: ${step} under the stub, the atlas removed, exited ${run.status} — ${touched(run.stderr)}`);
            continue;
          }
          const stdout = run.stdout.split(dir).join('<out>');
          if (withoutAtlasLine(stdout) !== withoutAtlasLine(twin.stdout)) out.push(`${label}: ${step} with the atlas removed printed other lines than with it, besides the atlas line`);
          else if (!atlasLine(stdout).includes(`${atlasPath} — not there`)) out.push(`${label}: ${step} with the atlas removed printed the atlas line ${JSON.stringify(atlasLine(stdout))}, which does not say the file is not there`);
          if (step === 'check') {
            // Issue #1026: the document states the pages' scale: lines, so the note is the one the run with the atlas printed.
            const note = stdout.split('\n').find((l) => l.startsWith(TEXTURE_NOTE)) ?? '';
            const twinNote = twin.stdout.split('\n').find((l) => l.startsWith(TEXTURE_NOTE)) ?? '(no note)';
            if (note !== twinNote) out.push(`${label}: check with the atlas removed printed the texture note ${JSON.stringify(note.slice(0, 200))}, not the one the run with the atlas printed — the document states the scale: lines`);
            if (figuresOf(join(dir, 'check.json')) !== figuresOf(join(twin.dir, 'check.json'))) out.push(`${label}: check with the atlas removed scored other figures than with it`);
          } else {
            const files = dirDigests(dir);
            const differ = digestDifferences(files, twin.files);
            if (differ.length > 0 || files.size !== twin.files.size) out.push(`${label}: ${step} with the atlas removed wrote other files than with it: ${differ.join(', ') || `${files.size} against ${twin.files.size}`}`);
          }
        }
        if (steps.has('texture')) {
          const dir = join(work, `rc13-${label}-texture-absent`);
          const run = runCliStubbed(stub, root, textureArgs(dir));
          if (run.status !== 0) out.push(`${label}: check --texture-from under the stub, the atlas removed, exited ${run.status} — ${touched(run.stderr)}`);
          else if (textureTwin !== null && figuresOf(join(dir, 'check.json')) !== figuresOf(textureTwin.json)) out.push(`${label}: check --texture-from with the atlas removed scored other figures than with it`);
        }
        if (steps.has('v2')) {
          writeFileSync(modelPath, unstated(modelText));
          try {
            const dir = join(work, `rc13-${label}-v2-check-absent`);
            const run = runCliStubbed(stub, root, cmds.check(dir));
            const note = run.stdout.split('\n').find((l) => l.startsWith(TEXTURE_NOTE)) ?? '';
            const twin = plain.get('check');
            if (run.status !== 0) out.push(`${label}: check of a rigc-compiled/2 document with the atlas removed exited ${run.status} — ${touched(run.stderr)}`);
            else if (!note.includes('its atlas is not beside it, so whether that declares a scale: line is not read')) out.push(`${label}: check of a rigc-compiled/2 document with the atlas removed printed the texture note ${JSON.stringify(note.slice(0, 200))}, which does not say the candidate's scale: line was not read`);
            else if (twin !== undefined && figuresOf(join(dir, 'check.json')) !== figuresOf(join(twin.dir, 'check.json'))) out.push(`${label}: check of a rigc-compiled/2 document with the atlas removed scored other figures`);
          } finally {
            writeFileSync(modelPath, modelText);
          }
        }
        if (steps.has('v1')) {
          writeFileSync(modelPath, unpaged(modelText));
          try {
            const dir = join(work, `rc13-${label}-v1-absent`);
            const run = runCliStubbed(stub, root, cmds.render(dir));
            const said = run.stderr.trim().split('\n')[0] ?? '';
            if (run.status !== 2 || !said.startsWith(`rigc render: nothing at ${atlasPath}: `) || !said.includes('is a rigc-compiled/1 document')) out.push(`${label}: a rigc-compiled/1 document with no atlas rendered with exit ${run.status} saying ${JSON.stringify(said.slice(0, 200))}, not refused naming the file`);
            if (existsSync(dir)) out.push(`${label}: the refused rigc-compiled/1 render wrote ${dir}`);
          } finally {
            writeFileSync(modelPath, modelText);
          }
        }
      } finally {
        copyFileSync(away, atlasPath);
        rmSync(away);
      }
      return out;
    };
    {
      const probes = readAtlasless(ROOT, 'tree', ATLASLESS);
      // In process, every gallery row: the frames substituted through rigc's reader are spine-core's, pixel for pixel — the
      // first and middle frame of every animation, the row's own atlas standing in, every piece substituted.
      let substituted = 0;
      let pieces = 0;
      for (const { name, out } of galleryBuilds) {
        const modelText = readFileSync(join(out, MODEL_DOCUMENT_FILE), 'utf8');
        const atlasText = readFileSync(join(out, 'skeleton.atlas'), 'utf8');
        const poser = corePoser(modelText, '', join(out, MODEL_DOCUMENT_FILE));
        const own = new Map((readModel(modelText).pages ?? []).map((page) => [page.name, readPlate(join(out, page.name))] as const));
        const viewport = framingViewport(poser, 96);
        if (viewport === null) {
          probes.push(`${name}: framed nothing`);
          continue;
        }
        const readers = { rigc: textureSubstitutionFromText(atlasText, out, 'rigc'), spine: textureSubstitutionFromText(atlasText, out, 'spine') };
        for (const animation of poser.animations) {
          const frames = sampleAnimation(poser, animation.name, PROTOCOL_FPS, { texture: true });
          for (const frame of new Set([frames[0], frames[Math.floor(frames.length / 2)]])) {
            const drawn = (['rigc', 'spine'] as const).map((reader) => {
              const swapped = substituteTexture(frame, readers[reader]);
              if (swapped.unmatched.length > 0) probes.push(`${name} ${animation.name} f${frame.index}: ${reader} left ${swapped.unmatched.join(', ')} unsubstituted`);
              return createHash('sha256').update(renderFrame(swapped.frame, new Map([...own, ...readers[reader].pages]), viewport, BACKGROUND).data).digest('hex');
            });
            if (drawn[0] !== drawn[1]) probes.push(`${name} ${animation.name} f${frame.index}: substituted through rigc's reader and spine-core's, the pixels differ`);
            substituted += 1;
            pieces += frame.pieces.length;
          }
        }
      }
      if (substituted === 0) probes.push('no frame was substituted, so the two readers were compared on nothing');
      const held = probes.length === 0;
      say(
        'RC13_A_BUILD_RENDERS_AND_CHECKS_WITH_ITS_ATLAS_REMOVED_UNDER_THE_STUB_AND_TEXTURE_FROM_READS_NO_RUNTIME',
        held,
        probeDetail(
          held,
          probes,
          `${row?.name ?? '(none)'} with skeleton.atlas moved away, under RC11's stub: render, render --geometry and check exit 0, every file the unstubbed run with the atlas wrote to the byte, ` +
            "the same lines but the atlas line (which says the file is not there) — check's texture note included, its scale: lines stated by the rigc-compiled/3 document — and check's figures the same; check --texture-from exits 0 under the stub with the atlas present (check.json byte for byte) and removed (the same figures); " +
            'its model document turned rigc-compiled/2 renders beside the atlas naming on the poser line the skeleton and atlas its orders, stage and scale lines are read from, the same files, and with the atlas gone checks saying the scale: line was not read, the same figures; ' +
            'turned rigc-compiled/1 it renders beside the atlas naming it on the poser line, the same files, and without it is refused naming the file, exit 2, nothing written; ' +
            `in process, ${substituted} frame(s) (${pieces} piece(s)) over ${galleryBuilds.length} gallery row(s) substituted through rigc's atlas reader and spine-core's draw pixel for pixel alike`,
        ),
        "issue #1020: #1016 put each region's place on its page into the document and the core drew from it, and the commands still refused a build " +
          'without its atlas before any posing — the independence was the driver\'s, not the tool\'s. Only a run with the file gone and the runtime unusable shows what a command reaches',
      );
    }
    // RC14 — each plant in its own copy of the tree, read through RC13's probes.
    {
      const plantProbes14: string[] = [];
      const reds14: string[] = [];
      const plants14: Array<{ label: string; file: string; from: string; to: string; steps: AtlaslessStep[]; expect: string }> = [
        {
          label: 'reopen',
          file: join('src', 'cli', 'shared', 'build-files.ts'),
          from: '      return { skeletonPath, atlasPath, atlasText: null };',
          to: "      return { skeletonPath, atlasPath, atlasText: readFileSync(atlasPath, 'utf8') };",
          steps: ['render'],
          expect: 'the atlas removed, exited',
        },
        {
          label: 'no-v1-clause',
          file: join('src', 'render_shared', 'candidate-choice.ts'),
          from: '          document.pageNames === null\n',
          to: "          document.pageNames === 'planted'\n",
          steps: ['v1'],
          expect: 'not one naming the atlas its placement is read from',
        },
        {
          label: 'texture-through-runtime',
          file: join('src', 'check.ts'),
          from: "choice.core === null ? 'spine' : 'rigc'",
          to: "'spine'",
          steps: ['texture'],
          expect: 'SPINE_CORE_LOADED',
        },
      ];
      for (const plant of plants14) {
        const { root, occurrences } = plantTree(`rc14-${plant.label}`, plant.file, plant.from, plant.to);
        if (occurrences !== 1) {
          plantProbes14.push(`the ${plant.label} plant found ${occurrences} occurrence(s) of its line in ${plant.file}, not 1`);
          continue;
        }
        const read = readAtlasless(root, plant.label, new Set(plant.steps));
        if (read.length === 0) plantProbes14.push(`the ${plant.label} plant (${plant.file}) left RC13's ${plant.steps.join(', ')} green`);
        else if (!read.some((p) => p.includes(plant.expect))) plantProbes14.push(`the ${plant.label} plant read red for another reason: ${read[0].slice(0, 200)}`);
        else reds14.push(`${plant.label} (${plant.steps.join(', ')}: ${read.length} probe(s))`);
      }
      const held14 = plantProbes14.length === 0 && reds14.length === plants14.length;
      say(
        'RC14_THE_ATLAS_REOPENED_THE_V1_CLAUSE_DROPPED_OR_TEXTURE_FROM_THROUGH_THE_RUNTIME_TURNS_RC13_RED',
        held14,
        probeDetail(
          held14,
          plantProbes14,
          'in copies of the tree: src/cli/shared/build-files.ts reading the build\'s atlas file again where it is not there, the poser line\'s rigc-compiled/1 clause dropped in src/render_shared/candidate-choice.ts, ' +
            `and src/check.ts handing --texture-from to spine-core's reader on a build the core poses — RC13's probes red on each: ${reds14.join('; ')}`,
        ),
        'RC13 reads green on a command that never looks for the atlas and on one that quietly reads it alike when the file is there; the plants are what show ' +
          'its absence is what the probe measures, the /1 clause is read, and the substitution is held to the runtime\'s absence',
      );
    }
    // RC17 (issue #1026) — the same way, for what a rigc-compiled/3 document states: the core path reading the orders, the stage and
    // the scale lines off the files although the document states them, and the poser line's rigc-compiled/2 clause dropped.
    {
      const plantProbes17: string[] = [];
      const reds17: string[] = [];
      const plants17: Array<{ label: string; file: string; from: string; to: string; steps: AtlaslessStep[]; expect: string }> = [
        {
          label: 'stated-ignored',
          file: join('src', 'render_shared', 'candidate.ts'),
          from: '  const read = document.stated === null ? unstated() :',
          to: '  const read = true ? unstated() :',
          steps: ['check'],
          expect: 'not the one the run with the atlas printed',
        },
        {
          label: 'no-v2-clause',
          file: join('src', 'render_shared', 'candidate-choice.ts'),
          from: '            : document.stated === null\n',
          to: "            : document.stated === 'planted'\n",
          steps: ['v2'],
          expect: 'not one naming the files its orders, stage and scale lines are read from',
        },
      ];
      for (const plant of plants17) {
        const { root, occurrences } = plantTree(`rc17-${plant.label}`, plant.file, plant.from, plant.to);
        if (occurrences !== 1) {
          plantProbes17.push(`the ${plant.label} plant found ${occurrences} occurrence(s) of its line in ${plant.file}, not 1`);
          continue;
        }
        const read = readAtlasless(root, plant.label, new Set(plant.steps));
        if (read.length === 0) plantProbes17.push(`the ${plant.label} plant (${plant.file}) left RC13's ${plant.steps.join(', ')} green`);
        else if (!read.some((p) => p.includes(plant.expect))) plantProbes17.push(`the ${plant.label} plant read red for another reason: ${read[0].slice(0, 200)}`);
        else reds17.push(`${plant.label} (${plant.steps.join(', ')}: ${read.length} probe(s))`);
      }
      const held17 = plantProbes17.length === 0 && reds17.length === plants17.length;
      say(
        'RC17_A_STATED_FACT_READ_OFF_THE_FILES_OR_THE_V2_POSER_CLAUSE_DROPPED_TURNS_RC13_RED',
        held17,
        probeDetail(
          held17,
          plantProbes17,
          'in copies of the tree: src/render_shared/candidate.ts reading the orders, the stage and the scale lines off skeleton.json and the atlas although the rigc-compiled/3 document states them, ' +
            `and the poser line's rigc-compiled/2 clause dropped — RC13's probes red on each: ${reds17.join('; ')}`,
        ),
        'issue #1026: a reader that kept reading the Spine files would print the same bytes wherever they are there, so only the atlas gone shows the document is what is read; ' +
          'and a /2 document reads them off the files, which the poser line has to say, as #1020 made it say it for a /1 document\'s placement',
      );
    }

    // --- RC18–RC19: a directory whose files are not one build is refused by name where the runtime cannot load it (issue #1033) --
    //
    // RC11's row with another gallery build's `skeleton.json` beside its own
    // model document and atlas: the core refuses it by the digest, the fallback
    // hands the pair to spine-core, and the runtime stops at the first region the
    // atlas does not have — which surfaced as the runtime's own throw and a
    // stack, exit 1. RC18 holds `render`, `render --geometry`, `check` and
    // `bench --frames` on that pair to the refusal: exit 2, the first line naming
    // the skeleton, the atlas, the poser line's reason with both digests, the
    // runtime's own message (measured here, in process, off the same pair), and
    // that the directory is not one build; no stack, nothing written. The same
    // for another build's atlas beside this build's skeleton and document, an
    // export beside an atlas it was not exported with, and `--poser core`, which
    // is that flag's refusal. The pairs that DO load keep today's poser line to
    // the byte: the row's skeleton re-indented, and another build's document
    // beside the row's pair. And the realistic swapped atlas — one whose page
    // paths, relative to the build it came from, do not resolve here — died on
    // the first page's ENOENT the same way; it is refused naming that page. The donor is chosen by measurement — the first
    // other build, in name order, whose skeleton the runtime does not load
    // against the row's atlas — so no gallery name is written here. RC19 plants
    // the catch removed, the exit mapping removed and the `--poser core` clause
    // dropped (and the page check removed), each in a copy of the tree, and reads RC18's probes red on each.
    {
      type SwapStep = 'skeleton' | 'bench' | 'atlas' | 'page' | 'export' | 'core' | 'loads';
      const SWAPPED: ReadonlySet<SwapStep> = new Set<SwapStep>(['skeleton', 'bench', 'atlas', 'page', 'export', 'core', 'loads']);
      const runAt = (root: string, args: string[]): { status: number | null; stdout: string; stderr: string } => {
        const result = spawnSync(process.execPath, ['cli.ts', ...args], { cwd: root, encoding: 'utf8' });
        return { status: result.status, stdout: result.stdout, stderr: result.stderr };
      };
      const sha = (path: string): string => createHash('sha256').update(readFileSync(path)).digest('hex');
      const runtimeSays = (skeleton: string, atlas: string, dir: string): string | null => {
        try {
          loadPosable(skeleton, atlas, dir);
          return null;
        } catch (err) {
          return err instanceof Error ? err.message : String(err);
        }
      };
      const setupProbes: string[] = [];
      let donor: { name: string; out: string; says: string } | null = null;
      let atlasSays: string | null = null;
      let absentPage = '';
      const base = row === undefined ? '' : dirname(row.out);
      // The swapped-atlas pair sits beside the DONOR's build, so the donor atlas's relative page paths resolve and the
      // runtime meets the regions; the page case puts the same atlas two levels down, where they cannot (measured below).
      const dirs = {
        skeleton: join(base, 'rc18-skeleton'),
        atlas: '',
        page: join(base, 'rc18-page', 'elsewhere'),
        export: join(base, 'rc18-export'),
        indented: join(base, 'rc18-indented'),
        model: join(base, 'rc18-model'),
      };
      if (row === undefined) setupProbes.push('no gallery build to swap');
      else {
        for (const other of [...galleryBuilds].sort((x, y) => (x.name < y.name ? -1 : x.name > y.name ? 1 : 0))) {
          if (other.out === row.out) continue;
          const says = runtimeSays(join(other.out, 'skeleton.json'), join(row.out, 'skeleton.atlas'), row.out);
          if (says !== null) {
            donor = { name: other.name, out: other.out, says };
            break;
          }
        }
        if (donor === null) setupProbes.push(`no other gallery build's skeleton.json fails to load against ${row.name}'s atlas, so there is no swapped pair to refuse`);
        else {
          // Each a sibling of the row's build, so every atlas's relative page paths resolve as they do beside it.
          const copy = (dir: string, files: Record<string, string>): void => {
            rmSync(dir, { recursive: true, force: true });
            mkdirSync(dir, { recursive: true });
            for (const [name, from] of Object.entries(files)) copyFileSync(from, join(dir, name));
          };
          const own = (name: string): string => join(row.out, name);
          const theirs = (name: string): string => join(donor === null ? row.out : donor.out, name);
          copy(dirs.skeleton, { 'skeleton.json': theirs('skeleton.json'), 'skeleton.atlas': own('skeleton.atlas'), [MODEL_DOCUMENT_FILE]: own(MODEL_DOCUMENT_FILE) });
          dirs.atlas = join(dirname(donor.out), 'rc18-atlas');
          copy(dirs.atlas, { 'skeleton.json': own('skeleton.json'), 'skeleton.atlas': theirs('skeleton.atlas'), [MODEL_DOCUMENT_FILE]: own(MODEL_DOCUMENT_FILE) });
          copy(dirs.page, { 'skeleton.json': own('skeleton.json'), 'skeleton.atlas': theirs('skeleton.atlas'), [MODEL_DOCUMENT_FILE]: own(MODEL_DOCUMENT_FILE) });
          const firstPage = parseAtlasText(readFileSync(theirs('skeleton.atlas'), 'utf8')).pages[0]?.name ?? '';
          absentPage = resolve(dirs.page, firstPage);
          if (firstPage === '' || existsSync(absentPage)) setupProbes.push(`${donor.name}'s first page resolves from ${dirs.page} (${absentPage}), so the page case has no page missing`);
          copy(dirs.export, { 'skeleton.json': theirs('skeleton.json'), 'skeleton.atlas': own('skeleton.atlas') });
          copy(dirs.indented, { 'skeleton.atlas': own('skeleton.atlas'), [MODEL_DOCUMENT_FILE]: own(MODEL_DOCUMENT_FILE) });
          writeFileSync(join(dirs.indented, 'skeleton.json'), `${JSON.stringify(JSON.parse(readFileSync(own('skeleton.json'), 'utf8')), null, 1)}\n`);
          copy(dirs.model, { 'skeleton.json': own('skeleton.json'), 'skeleton.atlas': own('skeleton.atlas'), [MODEL_DOCUMENT_FILE]: theirs(MODEL_DOCUMENT_FILE) });
          atlasSays = runtimeSays(join(dirs.atlas, 'skeleton.json'), join(dirs.atlas, 'skeleton.atlas'), dirs.atlas);
          if (atlasSays === null) setupProbes.push(`${row.name}'s skeleton loads against ${donor.name}'s atlas, so the swapped-atlas pair has nothing to refuse`);
        }
      }
      const recordedIn = (modelPath: string): string => (JSON.parse(readFileSync(modelPath, 'utf8')) as { spine: { sha256: string } }).spine.sha256;
      /** Today's poser line for a skeleton.json that is not the one the document records — held to the byte. */
      const digestLine = (dir: string): string => {
        const model = join(dir, MODEL_DOCUMENT_FILE);
        const skeleton = join(dir, 'skeleton.json');
        return (
          `spine-core — the core refused ${model}: ${skeleton} is not the skeleton.json ${model} was written beside: its sha256 is ${sha(skeleton)}, ` +
          `the document records ${recordedIn(model)} — the Spine file was edited or replaced after the build, and the core would draw the build's rig instead of it`
        );
      };
      const stacked = (text: string): boolean => /\n\s+at \S+ \(/.test(text);
      /** RC18's probes over the tree at `root`, for the steps asked: empty is the tree green. */
      const readSwapped = (root: string, label: string, steps: ReadonlySet<SwapStep>): string[] => {
        const out: string[] = [...setupProbes];
        if (row === undefined || donor === null || out.length > 0) return out;
        const frames = existsSync(join(base, 'ch01-frames', FRAMES_SIDECAR)) ? join(base, 'ch01-frames') : join(base, 'render');
        /** One refused run: exit 2, the first stderr line `want` (prefix) carrying every `parts`, no stack, nothing at `wrote`. */
        const refused = (name: string, args: string[], wrote: string, want: string, parts: readonly string[]): void => {
          const run = runAt(root, args);
          const said = run.stderr.trim().split('\n').find((l) => l.startsWith('rigc ')) ?? run.stderr.trim().split('\n')[0] ?? '';
          const missing = parts.filter((p) => !said.includes(p));
          if (run.status !== 2) out.push(`${label}: ${name} exited ${run.status}, not 2 — ${JSON.stringify(said.slice(0, 200))}`);
          else if (!said.startsWith(want)) out.push(`${label}: ${name} said ${JSON.stringify(said.slice(0, 240))}, not ${JSON.stringify(want.slice(0, 120))}…`);
          else if (missing.length > 0) out.push(`${label}: ${name}'s refusal does not carry ${missing.map((p) => JSON.stringify(p.slice(0, 80))).join(', ')}`);
          if (stacked(run.stderr)) out.push(`${label}: ${name} printed a stack`);
          if (existsSync(wrote)) out.push(`${label}: ${name} wrote ${wrote}`);
        };
        const pairSays = (dir: string, why: string, runtime: string): { want: (cmd: string) => string; parts: string[] } => ({
          want: (cmd) => `rigc ${cmd}: ${join(dir, 'skeleton.json')} does not load against ${join(dir, 'skeleton.atlas')}: spine-core draws this pair (${why}`,
          parts: [`and could not resolve it — ${JSON.stringify(runtime)}. `, `${dir} is not one build: `],
        });
        if (steps.has('skeleton') || steps.has('bench')) {
          const model = join(dirs.skeleton, MODEL_DOCUMENT_FILE);
          const says = pairSays(dirs.skeleton, `the core refused ${model}: ${join(dirs.skeleton, 'skeleton.json')} is not the skeleton.json ${model} was written beside: `, donor.says);
          const digests = [sha(join(dirs.skeleton, 'skeleton.json')), recordedIn(model)];
          const at = (step: string): string => join(work, `rc18-${label}-${step}`);
          const runs: Array<[string, string, string[], string]> = steps.has('skeleton')
            ? [
                ['render', 'render', ['render', '--candidate', dirs.skeleton, '--out', at('render')], at('render')],
                ['render --geometry', 'render', ['render', '--candidate', dirs.skeleton, '--geometry', '--out', at('geometry')], at('geometry')],
                ['check', 'check', ['check', '--candidate', dirs.skeleton, '--frames', frames, '--json', join(at('check'), 'check.json')], at('check')],
              ]
            : [];
          if (steps.has('bench')) runs.push(['bench --frames', 'bench', ['bench', '3', '--candidate', dirs.skeleton, '--frames', frames, '--json', join(at('bench'), 'bench.json')], at('bench')]);
          for (const [name, cmd, args, wrote] of runs) refused(`${name} of another build's skeleton.json`, args, wrote, says.want(cmd), [...says.parts, ...digests]);
        }
        if (steps.has('atlas') && atlasSays !== null) {
          const model = join(dirs.atlas, MODEL_DOCUMENT_FILE);
          const says = pairSays(dirs.atlas, `the core refused ${model}: the atlas beside ${model} is not the one it was written beside: `, atlasSays);
          refused("render of another build's atlas", ['render', '--candidate', dirs.atlas, '--out', join(work, `rc18-${label}-atlas`)], join(work, `rc18-${label}-atlas`), says.want('render'), says.parts);
        }
        if (steps.has('page')) {
          const model = join(dirs.page, MODEL_DOCUMENT_FILE);
          refused(
            "render of another build's atlas whose pages are not here",
            ['render', '--candidate', dirs.page, '--out', join(work, `rc18-${label}-page`)],
            join(work, `rc18-${label}-page`),
            `rigc render: nothing at ${absentPage}: ${join(dirs.page, 'skeleton.atlas')} names it as a page, and spine-core draws this pair through that atlas (the core refused ${model}: the atlas beside ${model} is not the one it was written beside: `,
            ["so an atlas copied from another build's directory names pages that are not here. ", `${dirs.page} is not one build: `],
          );
        }
        if (steps.has('export')) {
          const skeleton = join(dirs.export, 'skeleton.json');
          refused(
            'render of an export beside an atlas it was not exported with',
            ['render', '--candidate', dirs.export, '--out', join(work, `rc18-${label}-export`)],
            join(work, `rc18-${label}-export`),
            `rigc render: ${skeleton} does not load against ${join(dirs.export, 'skeleton.atlas')}: spine-core draws this pair (no ${MODEL_DOCUMENT_FILE} beside ${skeleton} — a Spine export, not a rigc build)`,
            [`and could not resolve it — ${JSON.stringify(donor.says)}. `, 'The skeleton and the atlas are not one pair: '],
          );
        }
        if (steps.has('core')) {
          const model = join(dirs.skeleton, MODEL_DOCUMENT_FILE);
          refused(
            "render --poser core of another build's skeleton.json",
            ['render', '--candidate', dirs.skeleton, '--poser', 'core', '--out', join(work, `rc18-${label}-core`)],
            join(work, `rc18-${label}-core`),
            `rigc render: --poser core: the core refused ${model}: ${join(dirs.skeleton, 'skeleton.json')} is not the skeleton.json ${model} was written beside: `,
            [sha(join(dirs.skeleton, 'skeleton.json')), recordedIn(model)],
          );
        }
        if (steps.has('loads')) {
          for (const [what, dir] of [['the row\'s own skeleton.json re-indented', dirs.indented], ['another build\'s model document beside the row\'s pair', dirs.model]] as const) {
            const run = runAt(root, ['render', '--candidate', dir, '--out', join(work, `rc18-${label}-${basename(dir)}`)]);
            const line = poserLine(run.stdout);
            if (run.status !== 0 || line !== digestLine(dir)) out.push(`${label}: ${what} rendered with exit ${run.status} and poser line ${JSON.stringify(line.slice(0, 240))}, not today's line — ${JSON.stringify(run.stderr.trim().split('\n')[0]?.slice(0, 160) ?? '')}`);
          }
        }
        return out;
      };
      {
        const probes = readSwapped(ROOT, 'tree', SWAPPED);
        const held = probes.length === 0;
        say(
          'RC18_A_DIRECTORY_WHOSE_FILES_ARE_NOT_ONE_BUILD_IS_REFUSED_BY_NAME_WHERE_THE_RUNTIME_CANNOT_LOAD_IT',
          held,
          probeDetail(
            held,
            probes,
            `${row?.name ?? '(none)'} with ${donor?.name ?? '(none)'}'s skeleton.json beside its own document and atlas, the runtime saying ${JSON.stringify(donor?.says ?? '')}: ` +
              'render, render --geometry, check and bench --frames exit 2 naming the skeleton, the atlas, both digests, the runtime\'s words and that the directory is not one build — no stack, nothing written; ' +
              `${donor?.name ?? '(none)'}'s atlas beside the row's skeleton and document (the runtime: ${JSON.stringify(atlasSays ?? '')}) and an export beside an atlas it was not exported with are refused the same way, ` +
              "the same atlas where its pages do not resolve is refused naming the first page that is not there, and --poser core is that flag's refusal; " +
              "the row's skeleton re-indented and another build's document beside the row's pair still render, with today's poser line to the byte",
          ),
          'issue #1033: the digest refused another build\'s skeleton.json and the fallback handed it to spine-core, which threw at the first region the atlas lacks — exit 1 and a stack, ' +
            'where every other way a candidate is not one build is said by name. Only the swapped files run through the command show what it says',
        );
      }
      // RC19 — each plant in its own copy of the tree (RC12's `plantTree`), read through RC18's probes. `bench` needs the
      // ladder's corpus, which a copy of the tree does not carry, so the plants read the other commands.
      {
        const plantProbes19: string[] = [];
        const reds19: string[] = [];
        const plants19: Array<{ label: string; file: string; from: string; to: string; steps: SwapStep[]; expect: string }> = [
          {
            label: 'no-catch',
            file: join('src', 'render.ts'),
            from: '    throw refuse(err instanceof Error ? err.message : String(err));\n',
            to: '    throw err;\n',
            steps: ['skeleton'],
            expect: 'exited 1, not 2',
          },
          {
            label: 'no-exit',
            file: join('src', 'cli', 'shared', 'refusals.ts'),
            from: '  if (err instanceof CandidatePairError) {\n',
            to: '  if (err instanceof CandidatePairError && command === "planted") {\n',
            steps: ['skeleton'],
            expect: 'printed a stack',
          },
          {
            label: 'no-page-check',
            file: join('src', 'render_shared', 'candidate.ts'),
            from: '    if (!existsSync(path)) throw absent(resolve(path));\n',
            to: '    if (path === "planted") throw absent(resolve(path));\n',
            steps: ['page'],
            expect: 'exited 1, not 2',
          },
          {
            label: 'no-core-clause',
            file: join('src', 'render_shared', 'candidate.ts'),
            from: "    forced === 'core' && choice !== null && choice.core === null ? new PoserChoiceError(",
            to: "    forced === 'planted' && choice !== null && choice.core === null ? new PoserChoiceError(",
            steps: ['core'],
            expect: 'said "rigc render: ',
          },
        ];
        for (const plant of plants19) {
          const { root, occurrences } = plantTree(`rc19-${plant.label}`, plant.file, plant.from, plant.to);
          if (occurrences !== 1) {
            plantProbes19.push(`the ${plant.label} plant found ${occurrences} occurrence(s) of its line in ${plant.file}, not 1`);
            continue;
          }
          const read = readSwapped(root, plant.label, new Set(plant.steps));
          if (read.length === 0) plantProbes19.push(`the ${plant.label} plant (${plant.file}) left RC18's ${plant.steps.join(', ')} green`);
          else if (!read.some((p) => p.includes(plant.expect))) plantProbes19.push(`the ${plant.label} plant read red for another reason: ${read[0].slice(0, 200)}`);
          else reds19.push(`${plant.label} (${plant.steps.join(', ')}: ${read.length} probe(s))`);
        }
        const held19 = plantProbes19.length === 0 && reds19.length === plants19.length;
        say(
          'RC19_THE_CATCH_REMOVED_THE_EXIT_MAPPING_REMOVED_THE_PAGE_CHECK_REMOVED_OR_THE_POSER_CORE_CLAUSE_DROPPED_TURNS_RC18_RED',
          held19,
          probeDetail(
            held19,
            plantProbes19,
            "in copies of the tree: src/render.ts rethrowing the runtime's error where the pair does not load, src/cli/shared/refusals.ts no longer mapping the refusal to exit 2, src/render_shared/candidate.ts no longer looking for a page before reading it, " +
              `and --poser core's clause dropped so the pair refusal speaks for the flag — RC18's probes red on each: ${reds19.join('; ')}`,
          ),
          'RC18 reads a refusal off the command; the plants are what show it is the catch that makes it one, the mapping that makes it exit 2 with no stack, the page check that names the page, ' +
            'and the clause that keeps --poser core saying the flag\'s refusal rather than a fallback it never draws',
        );
      }
      // --- RC20–RC23: bonedist's pairs, a build moved away from its pages, a skeleton that is not JSON (issue #1042) --
      //
      // `bonedist` loaded both sides through `loadPosable`, which RC18's refusal
      // left unguarded: RC18's swapped skeleton died there with the runtime's
      // throw and a stack, exit 1, on the candidate side and on the reference
      // side alike, and so did `bench --bones`, which runs it. RC20 holds both
      // sides and `bench --bones` to the same refusal by name (`spine-core poses
      // this pair`, the side named, exit 2, no stack, nothing written) — and a
      // build moved two directories down, whose pages do not resolve there, to
      // the same figures as the build in place: `bonedist` samples no pixel and
      // no longer opens a page. RC21 holds `render`, `check` and `render --poser
      // spine` on that moved build to the page's refusal — it died on the core's
      // own page read with an ENOENT and a stack, and `--poser spine` called the
      // directory "not one build", which of a build moved whole is false. RC22
      // holds `render`, `check`, `bench` and `bonedist` on a skeleton that is not
      // JSON to `cannot read <path>`, as `diff`, `preview`, `vote` and `ingest`
      // already said it. RC23 plants each guard out in a copy of the tree and
      // reads RC20–RC22's probes red on each.
      {
        // `bench` is `bench --bones` on the swapped skeleton and `benchJson` plain `bench` on the skeleton that is not JSON: both read on the tree only.
        type Step1042 = 'bonedist' | 'bench' | 'moved' | 'json' | 'benchJson';
        const movedRoot = join(base, 'rc20-moved');
        const moved = join(movedRoot, 'x', 'y');
        const notJson = join(base, 'rc20-json');
        const setup1042: string[] = [];
        let movedPage = '';
        if (row !== undefined) {
          rmSync(movedRoot, { recursive: true, force: true });
          mkdirSync(moved, { recursive: true });
          for (const name of ['skeleton.json', 'skeleton.atlas', MODEL_DOCUMENT_FILE]) copyFileSync(join(row.out, name), join(moved, name));
          const first = parseAtlasText(readFileSync(join(row.out, 'skeleton.atlas'), 'utf8')).pages[0]?.name ?? '';
          movedPage = resolve(moved, first);
          if (first === '' || existsSync(movedPage)) setup1042.push(`${row.name}'s first page resolves from ${moved} (${movedPage}), so the moved build has no page missing`);
          rmSync(notJson, { recursive: true, force: true });
          mkdirSync(notJson, { recursive: true });
          copyFileSync(join(row.out, 'skeleton.atlas'), join(notJson, 'skeleton.atlas'));
          copyFileSync(join(row.out, MODEL_DOCUMENT_FILE), join(notJson, MODEL_DOCUMENT_FILE));
          writeFileSync(join(notJson, 'skeleton.json'), 'not json {\n');
        }
        /** RC20–RC22's probes over the tree at `root`, for the steps asked: empty is the tree green. */
        const read1042 = (root: string, label: string, steps: ReadonlySet<Step1042>): string[] => {
          const out: string[] = [...setupProbes, ...setup1042];
          if (row === undefined || donor === null || out.length > 0) return out;
          const frames = existsSync(join(base, 'ch01-frames', FRAMES_SIDECAR)) ? join(base, 'ch01-frames') : join(base, 'render');
          const at = (step: string): string => join(work, `rc20-${label}-${step}`);
          /** One refused run: exit 2, the first `rigc` line starting `want` and carrying every `parts` and none of `absent`, no stack, nothing at `wrote`. */
          const refused = (name: string, args: string[], wrote: string, want: string, parts: readonly string[], absent: readonly string[] = []): void => {
            const run = runAt(root, args);
            const said = run.stderr.trim().split('\n').find((l) => l.startsWith('rigc')) ?? run.stderr.trim().split('\n')[0] ?? '';
            const missing = parts.filter((p) => !said.includes(p));
            const present = absent.filter((p) => said.includes(p));
            if (run.status !== 2) out.push(`${label}: ${name} exited ${run.status}, not 2 — ${JSON.stringify(said.slice(0, 200))}`);
            else if (!said.startsWith(want)) out.push(`${label}: ${name} said ${JSON.stringify(said.slice(0, 260))}, not ${JSON.stringify(want.slice(0, 160))}…`);
            else if (missing.length > 0) out.push(`${label}: ${name}'s refusal does not carry ${missing.map((p) => JSON.stringify(p.slice(0, 80))).join(', ')}`);
            if (present.length > 0) out.push(`${label}: ${name} says ${present.map((p) => JSON.stringify(p)).join(', ')}`);
            if (stacked(run.stderr)) out.push(`${label}: ${name} printed a stack`);
            if (existsSync(wrote)) out.push(`${label}: ${name} wrote ${wrote}`);
          };
          const poses = (dir: string, side: 'candidate' | 'reference', cmd: string): string =>
            `rigc ${cmd}: ${join(dir, 'skeleton.json')} does not load against ${join(dir, 'skeleton.atlas')}: spine-core poses this pair (bonedist's ${side}: `;
          const runtime = `and could not resolve it — ${JSON.stringify(donor.says)}. `;
          if (steps.has('bonedist')) {
            refused(
              "bonedist of another build's skeleton.json as the candidate",
              ['bonedist', '--candidate', dirs.skeleton, '--reference', row.out, '--bones', 'identity', '--json', join(at('bd-candidate'), 'bonedist.json')],
              at('bd-candidate'),
              poses(dirs.skeleton, 'candidate', 'bonedist'),
              [runtime, `${dirs.skeleton} is not one build: `],
            );
            refused(
              'bonedist of an export beside an atlas it was not exported with as the reference',
              ['bonedist', '--candidate', row.out, '--reference', dirs.export, '--bones', 'identity', '--json', join(at('bd-reference'), 'bonedist.json')],
              at('bd-reference'),
              poses(dirs.export, 'reference', 'bonedist'),
              [runtime, 'The skeleton and the atlas are not one pair: '],
            );
            // The moved build measures what the build in place measures: the same report, its own paths aside.
            const inPlace = runAt(root, ['bonedist', '--candidate', row.out, '--reference', row.out, '--bones', 'identity', '--all-bones']);
            const away = runAt(root, ['bonedist', '--candidate', moved, '--reference', row.out, '--bones', 'identity', '--all-bones']);
            if (inPlace.status !== 0) out.push(`${label}: bonedist of ${row.name} against itself exited ${inPlace.status} — ${JSON.stringify(inPlace.stderr.trim().split('\n')[0] ?? '')}`);
            else if (away.status !== 0) out.push(`${label}: bonedist of a build moved away from its pages exited ${away.status}, not 0 — ${JSON.stringify(away.stderr.trim().split('\n')[0]?.slice(0, 200) ?? '')}`);
            else if (away.stdout.split(moved).join(row.out) !== inPlace.stdout) out.push(`${label}: bonedist of a build moved away from its pages printed another report than the build in place`);
          }
          if (steps.has('bench')) {
            refused(
              "bench --bones of another build's skeleton.json",
              ['bench', '3', '--candidate', dirs.skeleton, '--bones', 'identity', '--json', join(at('bench'), 'bench.json')],
              at('bench'),
              poses(dirs.skeleton, 'candidate', 'bench'),
              [runtime, `${dirs.skeleton} is not one build: `],
            );
          }
          if (steps.has('moved')) {
            const model = join(moved, MODEL_DOCUMENT_FILE);
            const away = 'so a build moved or copied away from the directory it was built in names pages that are not here — ';
            const core = (cmd: string): string =>
              `rigc ${cmd}: nothing at ${movedPage}: ${model} names it as a page, and the core draws this build from it. A page path is relative to the build's directory, ${away}`;
            refused('render of a build moved away from its pages', ['render', '--candidate', moved, '--out', at('moved-render')], at('moved-render'), core('render'), ['--copy-images'], ['is not one build']);
            refused(
              'check of a build moved away from its pages',
              ['check', '--candidate', moved, '--frames', frames, '--json', join(at('moved-check'), 'check.json')],
              at('moved-check'),
              core('check'),
              ['--copy-images'],
              ['is not one build'],
            );
            refused(
              'render --poser spine of a build moved away from its pages',
              ['render', '--candidate', moved, '--poser', 'spine', '--out', at('moved-spine')],
              at('moved-spine'),
              `rigc render: nothing at ${movedPage}: ${join(moved, 'skeleton.atlas')} names it as a page, and spine-core draws this pair through that atlas (--poser spine). A page path is relative to the atlas's own directory`,
              [`, ${away}`],
              ['is not one build'],
            );
          }
          if (steps.has('json')) {
            const want = `rigc: cannot read ${join(notJson, 'skeleton.json')}: `;
            const runs: Array<[string, string[], string]> = [
              ['render', ['render', '--candidate', notJson, '--out', at('json-render')], at('json-render')],
              ['check', ['check', '--candidate', notJson, '--frames', frames, '--json', join(at('json-check'), 'check.json')], at('json-check')],
              ['bonedist', ['bonedist', '--candidate', notJson, '--reference', row.out, '--bones', 'identity', '--json', join(at('json-bonedist'), 'bonedist.json')], at('json-bonedist')],
            ];
            if (steps.has('benchJson')) runs.push(['bench', ['bench', '3', '--candidate', notJson, '--json', join(at('json-bench'), 'bench.json')], at('json-bench')]);
            for (const [cmd, args, wrote] of runs) refused(`${cmd} of a skeleton.json that is not JSON`, args, wrote, want, ['(line 1, column 1)']);
          }
          return out;
        };
        {
          const probes = read1042(ROOT, 'tree', new Set<Step1042>(['bonedist', 'bench']));
          const held = probes.length === 0;
          say(
            'RC20_BONEDIST_REFUSES_A_PAIR_IT_CANNOT_POSE_BY_NAME_ON_EITHER_SIDE_AND_MEASURES_A_BUILD_WHOSE_PAGES_ARE_ELSEWHERE',
            held,
            probeDetail(
              held,
              probes,
              `${row?.name ?? '(none)'} with ${donor?.name ?? '(none)'}'s skeleton.json as bonedist's candidate, an export beside an atlas it was not exported with as its reference, and bench --bones on the first: ` +
                "exit 2 naming the side, both files, the runtime's words and whether the directory is one build — no stack, nothing written; " +
                `${row?.name ?? '(none)'} moved two directories down, where its pages do not resolve, measured by bonedist to the same report as in place`,
            ),
            'issue #1042: bonedist loaded both sides through the loader RC18 left unguarded, so the pair render refuses by name died there with the runtime\'s throw and a stack — ' +
              'and it read page images no figure of it samples, so a build whose pages are elsewhere died on an ENOENT for nothing it measures',
          );
        }
        {
          const probes = read1042(ROOT, 'tree', new Set<Step1042>(['moved']));
          const held = probes.length === 0;
          say(
            'RC21_A_BUILD_MOVED_AWAY_FROM_ITS_PAGES_IS_REFUSED_NAMING_THE_PAGE_ON_EITHER_POSER_AND_NOT_CALLED_ANOTHER_BUILDS',
            held,
            probeDetail(
              held,
              probes,
              `${row?.name ?? '(none)'}'s three files two directories down: render and check name the first page that is not there, the model document that names it and the remedy, ` +
                'render --poser spine the atlas that names it — exit 2, no stack, nothing written, and neither says the directory is not one build',
            ),
            'issue #1042: the core read a moved build\'s pages with no check, so it died on readPlate\'s ENOENT and a stack; and the page refusal #1033 added called any directory with a model document ' +
              '"not one build", which under --poser spine — where the core was never asked — is false of a build moved whole',
          );
        }
        {
          const probes = read1042(ROOT, 'tree', new Set<Step1042>(['json', 'benchJson']));
          const held = probes.length === 0;
          say(
            'RC22_A_SKELETON_THAT_IS_NOT_JSON_IS_REFUSED_NAMING_THE_FILE_BY_RENDER_CHECK_BENCH_AND_BONEDIST',
            held,
            probeDetail(held, probes, 'render, check, bench and bonedist of a skeleton.json that is not JSON: exit 2, `rigc: cannot read <path>: …(line 1, column 1)`, no stack, nothing written'),
            'issue #1042: those four parsed the skeleton inside a loader and died on the SyntaxError and a stack, where diff, preview, vote and ingest already refused the same file by name',
          );
        }
        // RC23 — each guard planted out in its own copy of the tree (RC12's `plantTree`), read through RC20–RC22's probes. `bench` is read on the tree only, as RC19 reads it.
        {
          const plantProbes23: string[] = [];
          const reds23: string[] = [];
          const plants23: Array<{ label: string; file: string; from: string; to: string; steps: Step1042[]; expect: string }> = [
            {
              label: 'bonedist-catch',
              file: join('src', 'render.ts'),
              from: "(runtime) => pairRefusal(skeletonPath, paths, why, runtime, 'poses'));",
              to: '(runtime) => new Error(runtime));',
              steps: ['bonedist'],
              expect: 'exited 1, not 2',
            },
            {
              label: 'bonedist-pages',
              file: join('src', 'render.ts'),
              from: 'export function loadPosedSkeleton(skeletonPath: string, atlasPath: string, why: string): SkeletonData {\n',
              to: 'export function loadPosedSkeleton(skeletonPath: string, atlasPath: string, why: string): SkeletonData {\n  loadPosable(skeletonPath, atlasPath, dirname(atlasPath));\n',
              steps: ['bonedist'],
              expect: 'exited 1, not 0',
            },
            {
              label: 'page-check',
              file: join('src', 'render_shared', 'candidate.ts'),
              from: '    if (!existsSync(path)) throw absent(resolve(path));\n',
              to: '    if (path === "planted") throw absent(resolve(path));\n',
              steps: ['moved'],
              expect: 'exited 1, not 2',
            },
            {
              label: 'one-build-guess',
              file: join('src', 'render_shared', 'candidate.ts'),
              from: "refusedBuild: forced !== 'spine' }",
              to: 'refusedBuild: true }',
              steps: ['moved'],
              expect: 'says "is not one build"',
            },
            {
              label: 'json',
              file: join('src', 'cli', 'shared', 'build-files.ts'),
              from: '  parseJsonNamed(text, path);\n  return text;\n',
              to: '  return text;\n',
              steps: ['json'],
              expect: 'exited 1, not 2',
            },
          ];
          for (const plant of plants23) {
            const { root, occurrences } = plantTree(`rc23-${plant.label}`, plant.file, plant.from, plant.to);
            if (occurrences !== 1) {
              plantProbes23.push(`the ${plant.label} plant found ${occurrences} occurrence(s) of its line in ${plant.file}, not 1`);
              continue;
            }
            const read = read1042(root, plant.label, new Set(plant.steps));
            if (read.length === 0) plantProbes23.push(`the ${plant.label} plant (${plant.file}) left RC20–RC22's ${plant.steps.join(', ')} green`);
            else if (!read.some((p) => p.includes(plant.expect))) plantProbes23.push(`the ${plant.label} plant read red for another reason: ${read[0].slice(0, 200)}`);
            else reds23.push(`${plant.label} (${plant.steps.join(', ')}: ${read.length} probe(s))`);
          }
          const held23 = plantProbes23.length === 0 && reds23.length === plants23.length;
          say(
            'RC23_BONEDISTS_CATCH_OR_PAGE_FREE_LOAD_THE_PAGE_CHECK_THE_ONE_BUILD_CLAUSE_OR_THE_JSON_REFUSAL_PLANTED_OUT_TURNS_RC20_TO_RC22_RED',
            held23,
            probeDetail(
              held23,
              plantProbes23,
              "in copies of the tree: bonedist's refusal replaced by the runtime's own error, bonedist reading the page images again, the page check removed, " +
                `the "not one build" clause said whatever the poser, and the CLI's JSON refusal removed — RC20–RC22's probes red on each: ${reds23.join('; ')}`,
            ),
            'RC20–RC22 read refusals and a figure off the commands; the plants are what show it is each guard that makes them, and not something the commands happen to do',
          );
        }
      }
    }
  }
}
