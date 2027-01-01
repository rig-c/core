import { probeDetail } from '../../support/report.ts';
import { runCli } from '../../support/run-cli.ts';
import { ROOT } from '../../support/root.ts';
import { CONTAINED } from '../../support/legacy-fixtures.ts';
import { buildRootIn } from '../../support/omission-builds.ts';
import { RUN_STAMP_FILE } from '../../../src/cli/run_stamp.ts';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { MODEL_DOCUMENT_FILE } from '../../../src/model.ts';
import {
  ASSERTION_NAMES,
  reportLines,
  validate as validateOverSpine,
  type ValidateProfile,
  type ValidateReport,
} from '../../../src/validate.ts';
import { MOVED_ASSERTIONS } from '../../../src/assertions/model/index.ts';
import { commandHelp, COMMANDS, entryCommands, gatedOnWriteSentence } from '../../../src/cli/shared.ts';
import { roundTripOnlyCodes, SKIP_NO_ROUND_TRIP, validateEmittedText } from '../../../src/assertions/emitted/index.ts';
import { POSING_RUNTIME_TAIL, SPINE_SIDE_ABSENT, SPINE_SIDE_ROUTE, SURVEY_RUNTIME_TAIL } from '../../../src/spine_side.ts';
import { absentTree, runEntryIn } from '../../support/entry-probes.ts';
import type { Gallery } from './gallery.ts';
import type { RunInParallel } from './hash-command.ts';
import { spineCoreImportNames, writeSpineCoreStub, runCliStubbed } from './runtime-stub.ts';
import { digestDifferences, dirDigests } from './digests.ts';

export function runCoreBuild({ work, say, galleryBuilds }: Gallery, inParallel: RunInParallel): void {
  // --- RC27–RC32: one statement of a build, and the second entry's build (issues #1046, #1060) --
  //
  // RC27 holds the one statement of a build (`resolveBuild` in src/cli/shared/build-files.ts): every command that takes one
  // refuses a directory holding no skeleton.json, and a path with nothing at it, by the same `nothing at <path>`,
  // exit 2, no stack, nothing written — #1046's ENOENT on `validate` and the EISDIR on `diff` were the two that read
  // the path unguarded — and the plant is that guard taken out. RC28 holds the round trip's rules restated over the
  // emitted text to the round trip's own lines, on a gallery build and on a mutant per rule; RC29 the second entry's
  // build to cli.ts's, file for file, plain, --copy-images and --pack, with A00 a SKIP naming spine-core; RC30 its
  // writing nothing on red; RC31 the command table's two bodies of `build`; RC32 the absent state's pipeline over
  // what that build wrote.
  {
    const row1060 = [...galleryBuilds].sort((x, y) => statSync(join(x.out, 'skeleton.json')).size - statSync(join(y.out, 'skeleton.json')).size || (x.name < y.name ? -1 : 1))[0];
    const spec1060 = row1060 === undefined ? '' : join(ROOT, row1060.name);
    const ready = row1060 !== undefined && existsSync(join(spec1060, 'rig.json')) && existsSync(join(spec1060, 'parts'));
    const probes: Record<string, string[]> = { RC27: [], RC28: [], RC29: [], RC30: [], RC31: [], RC32: [], RC33: [], RC34: [], RC35: [], RC36: [], RC37: [], RC38: [], RC39: [], RC40: [], RC41: [] };
    const figures: Record<string, string> = { RC27: '', RC28: '', RC29: '', RC30: '', RC31: '', RC32: '', RC33: '', RC34: '', RC35: '', RC36: '', RC37: '', RC38: '', RC39: '', RC40: '', RC41: '' };
    const firstErr = (r: { stderr: string }): string => r.stderr.split('\n').find((l) => l.trim() !== '') ?? '';
    const stacked = (r: { stderr: string }): boolean => /^\s+at \S/m.test(r.stderr);
    if (!ready) {
      for (const key of Object.keys(probes)) probes[key].push(`no gallery build with its spec beside it to run (${row1060?.name ?? 'none'})`);
    } else {
      const parts = join(spec1060, 'parts');
      const tree = absentTree(join(work, 'rc27-tree'));
      const buildArgs = (out: string, extra: string[] = []): string[] => ['build', '--rig', join(spec1060, 'rig.json'), '--motion', join(spec1060, 'motion.json'), '--images', parts, '--out', out, ...extra];
      const fullOut = join(work, 'rc27-full');
      const coreOut = join(work, 'rc27-core');
      const fullRun = runCli(buildArgs(fullOut));
      const coreRun = runEntryIn(tree, 'cli_core.ts', buildArgs(coreOut), work);
      const built = fullRun.status === 0 && coreRun.status === 0;
      if (!built) for (const key of Object.keys(probes)) probes[key].push(`the two builds exited ${fullRun.status} (cli.ts) and ${coreRun.status} (cli_core.ts, the package absent) — ${JSON.stringify(firstErr(coreRun).slice(0, 200))}`);
      const frames = join(work, 'rc27-frames');
      const framesRun = built ? runCli(['render', '--candidate', fullOut, '--max', '96', '--out', frames]) : null;
      const firstSet = existsSync(frames) ? readdirSync(frames).filter((f) => statSync(join(frames, f)).isDirectory()).sort()[0] : undefined;
      const frame = join(frames, firstSet ?? 'none', 'f0000.png');
      if (built && (framesRun?.status !== 0 || !existsSync(frame))) for (const key of Object.keys(probes)) probes[key].push(`the reference render of the full build exited ${framesRun?.status}`);

      if (built) {
        // RC27 — the one statement of a build, on every command that takes one.
        const empty = join(work, 'rc27-empty');
        mkdirSync(empty, { recursive: true });
        const documentOnly = join(work, 'rc27-document-only');
        mkdirSync(documentOnly, { recursive: true });
        cpSync(join(fullOut, MODEL_DOCUMENT_FILE), join(documentOnly, MODEL_DOCUMENT_FILE));
        const absent = join(work, 'rc27-absent', 'out');
        const corpus = existsSync(join(ROOT, 'examples', '3-timing-and-spacing', 'export'));
        const takes: Array<{ name: string; args: (x: string, o: string) => string[] }> = [
          { name: 'validate', args: (x) => ['validate', x] },
          { name: 'render', args: (x, o) => ['render', '--candidate', x, '--out', o] },
          { name: 'render --geometry', args: (x, o) => ['render', '--candidate', x, '--geometry', '--out', o] },
          { name: 'check', args: (x, o) => ['check', '--candidate', x, '--frames', frames, '--json', join(o, 'check.json')] },
          { name: 'chainfit', args: (x, o) => ['chainfit', '--candidate', x, '--images', parts, '--frame', frame, '--out', join(o, 'chainfit.json')] },
          ...(corpus ? [{ name: 'bench', args: (x: string) => ['bench', '3', '--candidate', x] }] : []),
          { name: 'bonedist', args: (x, o) => ['bonedist', '--candidate', x, '--reference', fullOut, '--bones', 'identity', '--json', join(o, 'b.json')] },
          { name: 'preview', args: (x, o) => ['preview', '--candidate', x, '--out', join(o, 'p.html')] },
          { name: 'vote', args: (x, o) => ['vote', '--candidate', x, '--candidate', fullOut, '--out', join(o, 'b.html')] },
          { name: 'diff', args: (x, o) => ['diff', x, join(fullOut, 'skeleton.json'), '--json', join(o, 'd.json')] },
        ];
        const states = [
          ['an empty directory', empty, join(empty, 'skeleton.json')],
          ['a directory holding the model document alone', documentOnly, join(documentOnly, 'skeleton.json')],
          ['a path with nothing at it', absent, absent],
        ] as const;
        let refused27 = 0;
        // ⚡ Issue #1128: the 30 refusals are independent — each its own --out, each
        // expected to write nothing, none reading another's — so they run through
        // `inParallel` and are read below in the order the loop always read them.
        const runs27 = inParallel(
          takes.flatMap((c, i) => states.map(([, x], k) => ({ argv: [process.execPath, 'cli.ts', ...c.args(x, join(work, `rc27-o-${i}-${k}`))], cwd: ROOT }))),
        );
        for (const [i, c] of takes.entries()) {
          for (const [k, [state, , said]] of states.entries()) {
            const o = join(work, `rc27-o-${i}-${k}`);
            const r = runs27[i * states.length + k];
            if (r.status !== 2 || firstErr(r) !== `rigc: nothing at ${said}` || stacked(r)) probes.RC27.push(`${c.name} on ${state} exited ${r.status} saying ${JSON.stringify(firstErr(r).slice(0, 160))}${stacked(r) ? ' with a stack' : ''}, not "rigc: nothing at ${said}"`);
            else if (existsSync(o)) probes.RC27.push(`${c.name} on ${state} wrote ${o}`);
            else refused27++;
          }
        }
        // The plant: the statement's guard on a skeleton that is not there, taken out — validate goes back to the ENOENT #1046 filed.
        const planted = absentTree(join(work, 'rc27-planted'));
        rmSync(join(planted, 'node_modules'), { recursive: true, force: true });
        symlinkSync(join(ROOT, 'node_modules'), join(planted, 'node_modules'), 'dir');
        const guard = '  if (!existsSync(skeletonPath)) throw new UsageError(`nothing at ${skeletonPath}`);\n';
        const buildFiles = join(planted, 'src', 'cli', 'shared', 'build-files.ts');
        const sharedText = readFileSync(buildFiles, 'utf8');
        if (sharedText.split(guard).length !== 2) probes.RC27.push('the plant found its guard line not exactly once in src/cli/shared/build-files.ts');
        writeFileSync(buildFiles, sharedText.split(guard).join(''));
        const plantedRun = runEntryIn(planted, 'cli.ts', ['validate', empty], work);
        if (plantedRun.status === 2 && firstErr(plantedRun) === `rigc: nothing at ${join(empty, 'skeleton.json')}`) probes.RC27.push('with the guard planted out, validate on an empty directory still refused by name — the probe does not see the guard');
        figures.RC27 =
          `${takes.length} command(s) taking a build [${takes.map((c) => c.name).join(', ')}]${corpus ? '' : ' (bench left out: no example corpus)'}: ${refused27} of ${takes.length * states.length} runs on an empty directory, ` +
          'a directory holding the model document alone and a path with nothing at it exit 2 saying "nothing at <path>", no stack, nothing written; ' +
          `the guard planted out, validate on the empty directory exits ${plantedRun.status}${stacked(plantedRun) ? ' with a stack' : ''}`;

        // RC28 — the round trip's rules restated over the emitted text print the round trip's lines.
        const restated = roundTripOnlyCodes().filter((code) => code !== 'A00_ROUNDTRIP_PARSE');
        const linesOf = (report: { passed: string[]; failures: Array<{ assertion: string; detail: string }>; skipped: Array<{ assertion: string; reason: string }>; profileSkipped: Array<{ assertion: string; kind: 'renderer' | 'archetype' }>; profile: ValidateProfile; stats: Record<string, number | string> }, code: string): string[] =>
          reportLines(report as ValidateReport).filter((line) => new RegExp(`^ {2}(PASS|SKIP|PROF|FAIL) {2}${code}\\b`).test(line));
        const skeletonText = readFileSync(join(fullOut, 'skeleton.json'), 'utf8');
        const atlasText = readFileSync(join(fullOut, 'skeleton.atlas'), 'utf8');
        const modelText = readFileSync(join(fullOut, MODEL_DOCUMENT_FILE), 'utf8');
        const pairOf = (texts: { skeletonText: string; atlasText: string; second?: { skeletonText: string; atlasText: string; modelText: string } }): { spine: ValidateReport; text: ReturnType<typeof validateEmittedText> } => ({
          spine: validateOverSpine({ skeletonText: texts.skeletonText, atlasText: texts.atlasText, atlasDir: fullOut, profile: 'spine', modelText, ...(texts.second === undefined ? {} : { reEmit: texts.second }) }),
          text: validateEmittedText({ skeletonText: texts.skeletonText, atlasText: texts.atlasText, modelText, profile: 'spine', ...(texts.second === undefined ? {} : { reEmit: texts.second }) }),
        });
        const same = { skeletonText, atlasText, modelText };
        const clean = pairOf({ skeletonText, atlasText, second: same });
        for (const code of restated) {
          if (JSON.stringify(linesOf(clean.spine, code)) !== JSON.stringify(linesOf(clean.text, code))) probes.RC28.push(`${code} on ${row1060.name}: the round trip printed ${JSON.stringify(linesOf(clean.spine, code))} and the restated rule ${JSON.stringify(linesOf(clean.text, code))}`);
        }
        const a00 = clean.text.skipped.find((x) => x.assertion === 'A00_ROUNDTRIP_PARSE');
        if (a00?.reason !== SKIP_NO_ROUND_TRIP || clean.text.passed.includes('A00_ROUNDTRIP_PARSE')) probes.RC28.push(`A00 on the restated side read ${JSON.stringify(a00 ?? clean.text.passed.filter((c) => c.startsWith('A00')))}, not a SKIP naming spine-core`);
        const accounted = new Set([...MOVED_ASSERTIONS.map((m) => m.code), ...roundTripOnlyCodes()]);
        if (accounted.size !== ASSERTION_NAMES.length) probes.RC28.push(`the model side and the restated rules account for ${accounted.size} of ${ASSERTION_NAMES.length} assertions`);
        const skeleton = JSON.parse(skeletonText) as Record<string, unknown>;
        const edited = (edit: (root: Record<string, unknown>) => void): string => {
          const copy = JSON.parse(skeletonText) as Record<string, unknown>;
          edit(copy);
          return `${JSON.stringify(copy, null, 2)}\n`;
        };
        const firstAnimation = Object.keys((skeleton.animations as Record<string, unknown> | undefined) ?? {})[0];
        const firstSlot = ((skeleton.slots as Array<{ name: string }> | undefined) ?? [])[0]?.name;
        const mutants: Array<{ code: string; label: string; texts: { skeletonText: string; atlasText: string; second?: { skeletonText: string; atlasText: string; modelText: string } } }> = [
          { code: 'A07_ATLAS_TEXT_SHAPE', label: 'a blank line before the atlas', texts: { skeletonText, atlasText: `\n${atlasText}` } },
          { code: 'A07_ATLAS_TEXT_SHAPE', label: 'a blank line after the atlas', texts: { skeletonText, atlasText: `${atlasText}\n\n` } },
          { code: 'A16_SKELETON_VERSION_4_3', label: 'a 4.2 label', texts: { skeletonText: edited((r) => void ((r.skeleton as Record<string, unknown>).spine = '4.2.43')), atlasText } },
          { code: 'A01_NO_LEGACY_TOPLEVEL_CONSTRAINT_ARRAYS', label: 'a top-level ik array', texts: { skeletonText: edited((r) => void (r.ik = [])), atlasText } },
          { code: 'A02_NO_BONE_TRANSFORM_KEY', label: "a bone's transform key", texts: { skeletonText: edited((r) => void ((r.bones as Array<Record<string, unknown>>)[0].transform = 'normal')), atlasText } },
          ...(firstAnimation === undefined || firstSlot === undefined
            ? []
            : [
                { code: 'A31_DRAW_ORDER_OFFSETS_RESOLVE', label: 'a draw-order offset past the slots', texts: { skeletonText: edited((r) => void ((r.animations as Record<string, Record<string, unknown>>)[firstAnimation].drawOrder = [{ offsets: [{ slot: firstSlot, offset: 1000 }] }])), atlasText } },
                { code: 'A05_CURVE_ARRAY_LENGTH', label: 'a rotate curve one number short', texts: { skeletonText: edited((r) => void ((r.animations as Record<string, Record<string, unknown>>)[firstAnimation].bones = { [String((r.bones as Array<{ name: string }>)[0].name)]: { rotate: [{ time: 0, curve: [0, 0, 1] }, { time: 1 }] } })), atlasText } },
                { code: 'A35_DEFORM_KEYS_FIT_THE_ATTACHMENT', label: 'a deform key on an attachment the skin does not have', texts: { skeletonText: edited((r) => void ((r.animations as Record<string, Record<string, unknown>>)[firstAnimation].attachments = { default: { [firstSlot]: { rc28_absent: { deform: [{ time: 0, vertices: [1, 2] }] } } } })), atlasText } },
              ]),
          // A weighted mesh whose two blended vertices list bones 0 and 1 in opposite orders (issue #1407).
          ...(firstSlot === undefined
            ? []
            : [
                {
                  code: 'A52_WEIGHTED_VERTICES_SHARE_ONE_BONE_ORDER',
                  label: 'a weighted mesh whose two vertices list two bones in opposite orders',
                  texts: {
                    skeletonText: edited((r) => {
                      const skin = (r.skins as Array<{ attachments: Record<string, Record<string, unknown>> }>)[0];
                      skin.attachments[firstSlot] = {
                        ...skin.attachments[firstSlot],
                        rc28_order: { type: 'mesh', uvs: [0, 0, 1, 0, 0, 1], triangles: [0, 1, 2], hull: 3, vertices: [2, 0, 0, 0, 0.5, 1, 0, 0, 0.5, 2, 1, 1, 0, 0.5, 0, 1, 0, 0.5, 1, 0, 0, 1, 1] },
                      };
                    }),
                    atlasText,
                  },
                },
              ]),
          { code: 'A18_DETERMINISTIC_EMIT', label: 'a second compile whose skeleton.json differs', texts: { skeletonText, atlasText, second: { ...same, skeletonText: `${skeletonText}\n` } } },
          { code: 'A18_DETERMINISTIC_EMIT', label: 'a second compile whose document differs', texts: { skeletonText, atlasText, second: { ...same, modelText: modelText.replace('"spec"', '"spec" ') } } },
        ];
        const fired: string[] = [];
        for (const m of mutants) {
          const run = pairOf(m.texts);
          const a = linesOf(run.spine, m.code);
          const b = linesOf(run.text, m.code);
          if (!a.some((line) => line.startsWith('  FAIL  '))) probes.RC28.push(`${m.label}: the round trip did not fail ${m.code} (${JSON.stringify(a)}), so the mutant measures nothing`);
          else if (JSON.stringify(a) !== JSON.stringify(b)) probes.RC28.push(`${m.label}: the round trip printed ${JSON.stringify(a)} and the restated rule ${JSON.stringify(b)}`);
          else fired.push(m.code);
        }
        const missed = restated.filter((code) => !fired.includes(code));
        if (missed.length > 0) probes.RC28.push(`no mutant fired ${missed.join(', ')}`);
        figures.RC28 =
          `the ${restated.length} rule(s) the model side does not run and the round trip's text bears [${restated.join(', ')}], restated over the emitted text: ` +
          `${row1060.name}'s lines the round trip's, and ${fired.length} of ${mutants.length} mutant(s) failing the same code in the same words on both; A00 a SKIP naming spine-core; ` +
          `${MOVED_ASSERTIONS.length} on the model side and ${roundTripOnlyCodes().length} here account for all ${ASSERTION_NAMES.length}`;

        // RC29 — the second entry's build writes what cli.ts build writes, the package absent.
        const variants: Array<{ label: string; extra: string[] }> = [
          { label: 'plain', extra: [] },
          { label: '--copy-images', extra: ['--copy-images'] },
          { label: '--pack', extra: ['--pack'] },
        ];
        const same29: string[] = [];
        for (const v of variants) {
          // One basename for both: under --copy-images `skeleton.images` is spelled from --out's own name (`../<out>/`).
          const a = join(work, `rc29-full-${v.label}`, 'out');
          const b = join(work, `rc29-core-${v.label}`, 'out');
          const ra = runCli(buildArgs(a, v.extra));
          const rb = runEntryIn(tree, 'cli_core.ts', buildArgs(b, v.extra), work);
          const da = dirDigests(a);
          const db = dirDigests(b);
          const namesMatch = JSON.stringify([...da.keys()].sort()) === JSON.stringify([...db.keys()].sort());
          const stampsPresent = da.has(RUN_STAMP_FILE) && db.has(RUN_STAMP_FILE);
          da.delete(RUN_STAMP_FILE);
          db.delete(RUN_STAMP_FILE);
          const differ = digestDifferences(db, da);
          if (ra.status !== 0 || rb.status !== 0) probes.RC29.push(`${v.label}: cli.ts exited ${ra.status} and cli_core.ts ${rb.status} — ${JSON.stringify(firstErr(rb).slice(0, 200))}`);
          else if (!namesMatch || !stampsPresent || differ.length > 0 || da.size !== db.size || !db.has('skeleton.json') || !db.has('skeleton.atlas') || !db.has(MODEL_DOCUMENT_FILE)) probes.RC29.push(`${v.label}: cli_core.ts wrote other files than cli.ts: ${differ.join(', ') || `${db.size} against ${da.size}`}`);
          else if (!rb.stdout.includes(`  SKIP  A00_ROUNDTRIP_PARSE: ${SKIP_NO_ROUND_TRIP}`) || /^ {2}PASS {2}A00_ROUNDTRIP_PARSE$/m.test(rb.stdout) || !rb.stdout.includes('not run: A00_ROUNDTRIP_PARSE')) probes.RC29.push(`${v.label}: the second entry's report does not name A00 as not run here`);
          else same29.push(`${v.label} ${db.size} deterministic file(s), both stamps present`);
        }
        figures.RC29 = `${row1060.name}, cli_core.ts build with the package absent against cli.ts build, the same flags: ${same29.join(', ')} to the byte; its report says A00_ROUNDTRIP_PARSE did not run here and SKIPs it naming spine-core`;

        // RC30 — the second entry's build writes nothing on red, with cli.ts's refusal.
        const meshRow = galleryBuilds.find((g) => {
          const rig = JSON.parse(readFileSync(join(ROOT, g.name, 'rig.json'), 'utf8')) as { invariants?: { meshTriangles?: number } };
          const doc = JSON.parse(readFileSync(join(g.out, MODEL_DOCUMENT_FILE), 'utf8')) as { meshes?: unknown[] };
          return typeof rig.invariants?.meshTriangles === 'number' && (doc.meshes?.length ?? 0) > 0 && existsSync(join(ROOT, g.name, 'parts'));
        });
        if (meshRow === undefined) probes.RC30.push('no gallery rig declares a mesh budget and carries a mesh to plant a red on');
        else {
          const redSpec = join(work, 'rc30-spec');
          cpSync(join(ROOT, meshRow.name), redSpec, { recursive: true });
          const rig = JSON.parse(readFileSync(join(redSpec, 'rig.json'), 'utf8')) as { invariants: { meshTriangles: number } };
          rig.invariants.meshTriangles = 1;
          writeFileSync(join(redSpec, 'rig.json'), `${JSON.stringify(rig, null, 2)}\n`);
          const red = (entry: 'cli.ts' | 'cli_core.ts'): { r: ReturnType<typeof runCli>; out: string } => {
            const out = join(work, `rc30-red-${entry}`);
            const args = ['build', '--rig', join(redSpec, 'rig.json'), '--motion', join(redSpec, 'motion.json'), '--images', join(redSpec, 'parts'), '--out', out, '--profile', 'rig-play'];
            return { r: entry === 'cli.ts' ? runCli(args) : runEntryIn(tree, entry, args, work), out };
          };
          const redFull = red('cli.ts');
          const redCore = red('cli_core.ts');
          const a13 = (r: { stdout: string }): string[] => r.stdout.split('\n').filter((l) => l.startsWith('  FAIL  A13_MESH_BUDGET'));
          for (const [entry, run] of [['cli.ts', redFull], ['cli_core.ts', redCore]] as const) {
            if (run.r.status !== 1 || !run.r.stderr.includes('assertion(s) failed — nothing written') || existsSync(run.out)) probes.RC30.push(`${entry} on a rig over its budget exited ${run.r.status}, ${existsSync(run.out) ? 'and wrote its --out' : 'wrote nothing'}: ${JSON.stringify(firstErr(run.r).slice(0, 160))}`);
          }
          if (a13(redCore.r).length === 0 || JSON.stringify(a13(redCore.r)) !== JSON.stringify(a13(redFull.r))) probes.RC30.push(`the A13 lines differ: ${JSON.stringify(a13(redFull.r))} against ${JSON.stringify(a13(redCore.r))}`);
          figures.RC30 = `${meshRow.name} with its mesh budget planted to 1 triangle, --profile rig-play: both entries exit 1, write nothing, and print the same ${a13(redCore.r).length} A13 line(s) — "${(a13(redCore.r)[0] ?? '').trim().slice(0, 100)}"`;
        }

        // RC31 — one name, two bodies: the command table says which entry runs which, and each page says so.
        const fullBuildDoc = COMMANDS.find((d) => d.name === 'build');
        const core31 = fullBuildDoc === undefined || fullBuildDoc.runtime === false ? undefined : fullBuildDoc.runtime.core;
        if (core31 === undefined || !entryCommands(false).some((d) => d.name === 'build')) probes.RC31.push('the second entry runs no build, or the table states no second body for it');
        else {
          const help = runEntryIn(tree, 'cli_core.ts', ['--help'], work);
          for (const line of core31.usage) if (!help.stdout.includes(`  ${line}\n`)) probes.RC31.push(`cli_core.ts --help leaves out ${JSON.stringify(line.slice(0, 60))}`);
          if (!core31.usage[0].includes('gated without spine-core')) probes.RC31.push("the second body's first usage line does not say how it is gated");
          const buildHelp = runEntryIn(tree, 'cli_core.ts', ['build', '--help'], work);
          if (buildHelp.status !== 0 || !core31.notes.every((line) => buildHelp.stdout.includes(line)) || !buildHelp.stdout.includes('A00_ROUNDTRIP_PARSE')) probes.RC31.push(`cli_core.ts build --help exited ${buildHelp.status} without the second body's notes naming what does not run`);
          const fullHelp = runCli(['build', '--help']);
          if (fullHelp.stdout !== `${commandHelp('build')}\n` || core31.notes.some((line) => fullHelp.stdout.includes(line))) probes.RC31.push("cli.ts build --help is not the command's own page, or carries the second body's notes");
          if (runCli(['--help']).stdout.includes(core31.usage[0])) probes.RC31.push("cli.ts --help prints the second body's usage line");
          figures.RC31 = `build: cli.ts's page is the command's own (${fullBuildDoc?.usage.length} usage line(s), no second-body note); cli_core.ts --help prints the second body's ${core31.usage.length} line(s), the first saying how it is gated, and build --help its ${core31.notes.length} line(s) of notes naming A00_ROUNDTRIP_PARSE as not run`;
        }

        // RC32 — the absent state: build, then every command that reads what it wrote, each held to cli.ts on cli.ts's build.
        const anchor = join(work, 'rc32-anchor.json');
        const two = join(work, 'rc32-two-parts');
        mkdirSync(two, { recursive: true });
        for (const name of readdirSync(parts).filter((f) => f.endsWith('.png')).sort((x, y) => statSync(join(parts, x)).size - statSync(join(parts, y)).size || (x < y ? -1 : 1)).slice(0, 2)) cpSync(join(parts, name), join(two, name));
        const pipe: Array<{ name: string; args: (build: string, dir: string) => string[] }> = [
          { name: 'render', args: (build, dir) => ['render', '--candidate', build, '--max', '96', '--out', dir] },
          { name: 'render --geometry', args: (build, dir) => ['render', '--candidate', build, '--geometry', '--max', '96', '--out', dir] },
          { name: 'check', args: (build, dir) => ['check', '--candidate', build, '--frames', frames, '--json', join(dir, 'check.json')] },
          { name: 'explain', args: (_build, dir) => ['explain', '--rig', join(spec1060, 'rig.json'), '--motion', join(spec1060, 'motion.json'), '--images', parts, '--out', dir] },
          { name: 'pose', args: (_build, dir) => ['pose', '--images', two, '--frame', frame, '--scale', '0.45,0.6', '--rotation', '-20,20', '--out', join(dir, 'pose.json')] },
          { name: 'chainfit', args: (build, dir) => ['chainfit', '--candidate', build, '--images', parts, '--frame', frame, '--anchor', anchor, '--hinge', '-10,10', '--passes', '1', '--out', join(dir, 'chainfit.json')] },
        ];
        let files32 = 0;
        for (const [i, p] of pipe.entries()) {
          const a = join(work, `rc32-full-${i}`);
          const b = join(work, `rc32-core-${i}`);
          mkdirSync(a, { recursive: true });
          mkdirSync(b, { recursive: true });
          const ra = runCli(p.args(fullOut, a));
          const rb = runEntryIn(tree, 'cli_core.ts', p.args(coreOut, b), work);
          if (p.name === 'pose' && existsSync(join(a, 'pose.json'))) cpSync(join(a, 'pose.json'), anchor);
          // The candidate's own path is in what check and chainfit write; every other byte is held.
          const spelled = (dir: string, build: string): Map<string, string> => {
            const out = new Map<string, string>();
            for (const [rel, digest] of dirDigests(dir)) {
              out.set(rel, rel.endsWith('.json') ? createHash('sha256').update(readFileSync(join(dir, rel), 'utf8').split(build).join('<build>').split(dir).join('<out>')).digest('hex') : digest);
            }
            return out;
          };
          const differ = digestDifferences(spelled(b, coreOut), spelled(a, fullOut));
          files32 += dirDigests(b).size;
          if (ra.status !== 0 || rb.status !== 0) probes.RC32.push(`${p.name}: cli.ts exited ${ra.status} on its build and cli_core.ts ${rb.status} on its own — ${JSON.stringify(firstErr(rb).slice(0, 200))}`);
          else if (differ.length > 0) probes.RC32.push(`${p.name}: cli_core.ts wrote other files of its build than cli.ts of its own: ${differ.join(', ')}`);
          else if (rb.stdout.split(coreOut).join('<build>').split(b).join('<out>') !== ra.stdout.split(fullOut).join('<build>').split(a).join('<out>')) probes.RC32.push(`${p.name}: cli_core.ts printed other lines of its build than cli.ts of its own`);
        }
        figures.RC32 =
          `in a copy of the tree beside an empty node_modules: cli_core.ts build of ${row1060.name}, then ${pipe.map((p) => p.name).join(', ')} on what it wrote, exit 0 — ` +
          `the lines and ${files32} file(s) cli.ts prints and writes of cli.ts's build of the same spec, the two builds' paths spelled alike`;

        // RC33–RC35 — the install route (issue #1079). On an install, bin/rigc.cjs runs cli_core.ts wherever the runtime does
        // not resolve, so a sentence that entry prints naming `cli.ts` is read by somebody with no clone; #1072 made each such
        // sentence name the install route too, and RC33 is what holds it. The population is derived, never listed: --help and
        // the bare invocation, `<command> --help` for every command the table gives this entry (entryCommands(false)), the
        // refusal of every command it does not, the build's report (coreRun above: A00's SKIP and the `not run:` line), and the
        // three inputs the posing and survey seams refuse (RC24's). The unit is the printed sentence, not the line: a help
        // page's prose is wrapped, and `build --help` ends its route sentence on a line holding only "`bun cli.ts`.".
        const ROUTE = /@esotericsoftware\/spine-core is (?:not )?installed beside the package/;
        const NAMES_CLI = /\bcli\.ts\b/;
        /** The sentences of a printed text: an indented line is a unit of its own (a usage line, a report line), consecutive unindented lines are one wrapped paragraph. */
        const sentencesOf = (text: string): string[] => {
          const units: string[] = [];
          let prose: string[] = [];
          const flush = (): void => {
            if (prose.length > 0) units.push(prose.join(' '));
            prose = [];
          };
          for (const line of text.split('\n')) {
            if (line.trim() === '') flush();
            else if (/^\s/.test(line)) {
              flush();
              units.push(line.trim());
            } else prose.push(line.trim());
          }
          flush();
          return units.flatMap((unit) => unit.split(/(?<=\.)\s+(?=[A-Z`(])/));
        };
        const seamArgs = (root: string): Array<{ label: string; args: string[] }> => {
          const exportDir = join(root, '..', `${basename(root)}-export`);
          if (!existsSync(exportDir)) {
            cpSync(coreOut, exportDir, { recursive: true });
            rmSync(join(exportDir, MODEL_DOCUMENT_FILE));
          }
          return [
            { label: 'render --poser spine', args: ['render', '--candidate', coreOut, '--poser', 'spine', '--out', join(root, '..', `${basename(root)}-r-spine`)] },
            { label: 'render of a Spine export', args: ['render', '--candidate', exportDir, '--out', join(root, '..', `${basename(root)}-r-export`)] },
            { label: 'explain --poser spine', args: ['explain', '--rig', join(spec1060, 'rig.json'), '--motion', join(spec1060, 'motion.json'), '--images', parts, '--poser', 'spine', '--out', join(root, '..', `${basename(root)}-e-spine`)] },
          ];
        };
        type Reading = 'help' | 'refusal' | 'seam';
        /** RC33 over the entry at `root` with the package absent: every sentence naming cli.ts without the route, and what was read. */
        const routeFaults = (
          root: string,
          readings: ReadonlySet<Reading>,
          report: string | null,
        ): { faults: string[]; texts: number; sentences: number; naming: number; read: Array<{ label: string; sentence: string }> } => {
          const texts: Array<{ label: string; text: string }> = [];
          const runs = entryCommands(false);
          if (readings.has('help')) {
            for (const [label, args] of [['--help', ['--help']], ['the bare invocation', []], ...runs.map((doc) => [`${doc.name} --help`, [doc.name, '--help']])] as Array<[string, string[]]>) {
              const r = runEntryIn(root, 'cli_core.ts', args, work);
              texts.push({ label, text: `${r.stdout}\n${r.stderr}` });
            }
          }
          if (readings.has('refusal')) {
            for (const doc of COMMANDS.filter((d) => !runs.some((run) => run.name === d.name))) {
              const r = runEntryIn(root, 'cli_core.ts', [doc.name], work);
              texts.push({ label: `the refusal of ${doc.name}`, text: r.stderr });
              // Issue #1097: a command that re-runs the gate is refused on a rigc build with one sentence more, read here too (RC37).
              if (doc.runtime !== false && doc.runtime.rerunsTheGate === true) {
                const g = runEntryIn(root, 'cli_core.ts', [doc.name, coreOut], work);
                texts.push({ label: `the refusal of ${doc.name} on a rigc build`, text: g.stderr });
              }
            }
          }
          if (readings.has('seam')) {
            for (const s of seamArgs(root)) {
              const r = runEntryIn(root, 'cli_core.ts', s.args, work);
              texts.push({ label: s.label, text: r.stderr });
            }
          }
          if (report !== null) texts.push({ label: "build's report", text: report });
          const faults: string[] = [];
          let sentences = 0;
          let naming = 0;
          const read: Array<{ label: string; sentence: string }> = [];
          for (const t of texts) {
            for (const sentence of sentencesOf(t.text)) {
              sentences++;
              read.push({ label: t.label, sentence });
              if (!NAMES_CLI.test(sentence)) continue;
              naming++;
              if (!ROUTE.test(sentence)) faults.push(`${t.label}: names cli.ts and not the install route — ${JSON.stringify(sentence.slice(0, 240))}`);
            }
          }
          return { faults, texts: texts.length, sentences, naming, read };
        };
        const live33 = routeFaults(tree, new Set<Reading>(['help', 'refusal', 'seam']), `${coreRun.stdout}\n${coreRun.stderr}`);
        probes.RC33.push(...live33.faults);
        // The positive half: a walk that met no sentence naming cli.ts would hold the invariant over nothing.
        const reportNaming = sentencesOf(coreRun.stdout).filter((s) => NAMES_CLI.test(s)).length;
        if (live33.naming === 0 || reportNaming < 2) probes.RC33.push(`the walk met ${live33.naming} sentence(s) naming cli.ts, ${reportNaming} of them in the build's report (A00's SKIP and the not-run line are two), so it measures nothing`);
        figures.RC33 =
          `${live33.texts} printed text(s) of cli_core.ts with the package absent — --help, the bare invocation, ${entryCommands(false).length} command page(s) by entryCommands(false), ` +
          `${COMMANDS.length - entryCommands(false).length} refusal(s) of the commands it does not run and ${COMMANDS.filter((d) => d.runtime !== false && d.runtime.rerunsTheGate === true).length} of one that re-runs the gate on a rigc build, the three seam refusals and ${row1060.name}'s build report — ` +
          `${live33.sentences} sentence(s), ${live33.naming} naming cli.ts, each naming the install route too`;

        // RC34 — the seam's tail: the route where the entry links none of the runtime, and not where the runtime is there and failed.
        const seamFaults = (absentRoot: string | null, presentRoot: string | null, stub: string): string[] => {
          const out: string[] = [];
          if (absentRoot !== null) {
            for (const s of seamArgs(absentRoot)) {
              const r = runEntryIn(absentRoot, 'cli_core.ts', s.args, work);
              const said = r.stderr.trim().split('\n')[0] ?? '';
              const tail = s.label.startsWith('explain') ? SURVEY_RUNTIME_TAIL : POSING_RUNTIME_TAIL;
              if (r.status !== 1 || !said.includes(`${SPINE_SIDE_ABSENT}. ${tail}`)) out.push(`absent, ${s.label}: exited ${r.status} saying ${JSON.stringify(said.slice(0, 200))}, not the absent side's refusal`);
              else if (!said.endsWith(`${tail}; ${SPINE_SIDE_ROUTE}`) || !ROUTE.test(said)) out.push(`absent, ${s.label}: the refusal does not end on the install route — ${JSON.stringify(said.slice(-200))}`);
            }
          }
          if (presentRoot !== null) {
            for (const s of seamArgs(join(work, 'rc34-present'))) {
              const r = runCliStubbed(stub, presentRoot, s.args);
              const said = r.stderr.trim().split('\n')[0] ?? '';
              const tail = s.label.startsWith('explain') ? SURVEY_RUNTIME_TAIL : POSING_RUNTIME_TAIL;
              if (r.status !== 1 || !said.includes('and the runtime could not be used: SPINE_CORE_LOADED') || !said.includes(tail)) out.push(`present and failing, ${s.label}: exited ${r.status} saying ${JSON.stringify(said.slice(0, 200))}, not the runtime's own failure`);
              else if (ROUTE.test(said) || said.includes(SPINE_SIDE_ROUTE)) out.push(`present and failing, ${s.label}: the refusal names the install route, and the runtime is installed — ${JSON.stringify(said.slice(-200))}`);
            }
          }
          return out;
        };
        const stub34 = writeSpineCoreStub(work, spineCoreImportNames(ROOT));
        probes.RC34.push(...seamFaults(tree, ROOT, stub34));
        figures.RC34 =
          `${seamArgs(tree).map((s) => s.label).join(', ')} on ${row1060.name}: with the package absent each exits 1 ending on the install route; under RC11's stub ` +
          "(the runtime there, every access throwing) each exits 1 on the runtime's own failure with the same tail and no route";

        // RC35 — the plants, each in its own copy.
        const reds35: string[] = [];
        const copyWith = (label: string, linked: boolean, file: string, from: string, to: string): string | null => {
          const root = absentTree(join(work, `rc35-${label}`));
          if (linked) {
            rmSync(join(root, 'node_modules'), { recursive: true, force: true });
            symlinkSync(join(ROOT, 'node_modules'), join(root, 'node_modules'), 'dir');
          }
          const text = readFileSync(join(root, file), 'utf8');
          const n = text.split(from).length - 1;
          if (n !== 1) {
            probes.RC35.push(`the ${label} plant found its text ${n} time(s) in ${file}, not once`);
            return null;
          }
          writeFileSync(join(root, file), text.split(from).join(to));
          return root;
        };
        // (a) The refusal of a command the entry does not run, reworded to `bun cli.ts <command>` alone.
        const reworded = copyWith('reworded', false, join('src', 'cli', 'shared', 'dispatch.ts'), 'installed, \\`rigc ${doc.name}\\` once @esotericsoftware/spine-core is installed beside the package; from a source checkout, ', '');
        if (reworded !== null) {
          const read = routeFaults(reworded, new Set<Reading>(['refusal']), null);
          if (read.faults.length === 0) probes.RC35.push('the refusal reworded to `bun cli.ts <command>` alone left RC33 green');
          else if (!read.faults[0].startsWith('the refusal of ')) probes.RC35.push(`the reworded refusal read red for another reason: ${read.faults[0].slice(0, 200)}`);
          else reds35.push(`reworded refusal: RC33 red on ${read.faults.length} sentence(s), the first "${read.faults[0].slice(0, 90)}…"`);
        }
        // (b) The absent side's tail without the route — RC33 cannot see it (the tail then names no cli.ts), RC34 has to.
        const routeless = copyWith('routeless', false, join('src', 'spine_side.ts'), '`${POSING_RUNTIME_TAIL}; ${SPINE_SIDE_ROUTE}`', 'POSING_RUNTIME_TAIL');
        if (routeless !== null) {
          const blind = routeFaults(routeless, new Set<Reading>(['seam']), null).faults.length;
          const read = seamFaults(routeless, null, stub34);
          if (read.length === 0) probes.RC35.push("the absent side's posing tail without the route left RC34 green");
          else if (!read.every((p) => p.includes('does not end on the install route'))) probes.RC35.push(`the routeless tail read red for another reason: ${read[0].slice(0, 200)}`);
          else reds35.push(`routeless absent tail: RC34 red on ${read.length} input(s), RC33 on ${blind}`);
        }
        // (c) The route added where the runtime is linked and failed to load.
        const misplaced = copyWith(
          'misplaced',
          true,
          join('src', 'render.ts'),
          '(err as Error).message, POSING_RUNTIME_TAIL));',
          "(err as Error).message, `${POSING_RUNTIME_TAIL}; the entry that links it runs them — installed, the same \\`rigc\\` once @esotericsoftware/spine-core is installed beside the package`));",
        );
        if (misplaced !== null) {
          const read = seamFaults(null, misplaced, stub34);
          if (read.length === 0) probes.RC35.push('the route added to the present-and-failing posing refusal left RC34 green');
          else if (!read.every((p) => p.includes('names the install route'))) probes.RC35.push(`the misplaced route read red for another reason: ${read[0].slice(0, 200)}`);
          else reds35.push(`route on the present-and-failing side: RC34 red on ${read.length} input(s)`);
        }
        if (reds35.length !== 3 && probes.RC35.length === 0) probes.RC35.push(`${reds35.length} of 3 plants read red`);
        figures.RC35 = `in copies of the tree: ${reds35.join('; ')}`;

        // RC36–RC38 — the refusal of `validate` on a rigc build says that build already ran the gate (issue #1097). A consumer
        // read the refusal as a gate the install could not run (#1095). RC36 holds the sentence to the directory: on the build
        // cli_core.ts wrote above, as the positional, as its skeleton.json and with the consumer's own `--profile spine`, the
        // refusal is the one an export gets with gatedOnWriteSentence inserted after its first sentence and nothing else moved;
        // on that build with its model document taken away, and with no target at all, it is the export's, word for word.
        // RC37 holds RC33's walk to the new sentence: the walk read it whole as one sentence. RC38 plants each of three
        // faults in its own copy and reads which control turns red.
        const gatedFaults = (root: string): { faults: string[]; shapes: number } => {
          const out: string[] = [];
          const exportDir = join(root, '..', `${basename(root)}-rc36-export`);
          if (!existsSync(exportDir)) {
            cpSync(coreOut, exportDir, { recursive: true });
            rmSync(join(exportDir, MODEL_DOCUMENT_FILE));
          }
          const lineOf = (args: string[]): { status: number | null; line: string } => {
            const r = runEntryIn(root, 'cli_core.ts', args, work);
            return { status: r.status, line: firstErr(r) };
          };
          const plain = lineOf(['validate', exportDir]);
          const head = `rigc validate: \`validate\` runs through spine-core (`;
          const seam = `${SPINE_SIDE_ABSENT}. `;
          if (plain.status !== 1 || !plain.line.startsWith(head) || plain.line.split(seam).length !== 2) {
            out.push(`validate on a Spine export exited ${plain.status} saying ${JSON.stringify(plain.line.slice(0, 200))}, not the runtime refusal`);
            return { faults: out, shapes: 0 };
          }
          const bare = lineOf(['validate']);
          if (bare.line !== plain.line) out.push(`validate with no target printed ${JSON.stringify(bare.line.slice(0, 200))}, not the export's refusal`);
          if (plain.line.includes(`has ${MODEL_DOCUMENT_FILE} beside it`)) out.push(`validate on a Spine export says it is a rigc build: ${JSON.stringify(plain.line.slice(0, 400))}`);
          const skeleton = join(coreOut, 'skeleton.json');
          const shapes: Array<[string, string[]]> = [
            ['the build directory', ['validate', coreOut]],
            ['its skeleton.json', ['validate', skeleton]],
            ['the build directory with --profile spine', ['validate', coreOut, '--profile', 'spine']],
          ];
          for (const [label, args] of shapes) {
            const got = lineOf(args);
            const want = plain.line.split(seam).join(`${seam}${gatedOnWriteSentence(skeleton)} `);
            if (got.status !== 1 || got.line !== want) out.push(`validate on ${label} exited ${got.status} saying ${JSON.stringify(got.line.slice(0, 600))}, not the export's refusal with the gated-on-write sentence after its first`);
          }
          return { faults: out, shapes: shapes.length + 2 };
        };
        const live36 = gatedFaults(tree);
        probes.RC36.push(...live36.faults);
        figures.RC36 =
          `${row1060.name} as cli_core.ts built it, the package absent: validate on ${live36.shapes - 2} spelling(s) of the build exits 1 with the gated-on-write sentence ` +
          'between the refusal\'s first sentence and the install route and nothing else moved; on the build with its model document removed, and with no target, it is the refusal it was';

        const wanted = gatedOnWriteSentence(join(coreOut, 'skeleton.json'));
        const met = live33.read.filter((r) => r.sentence === wanted);
        if (met.length !== 1) probes.RC37.push(`RC33's walk read the gated-on-write sentence ${met.length} time(s) as a whole sentence, not once`);
        else {
          const at = live33.read.indexOf(met[0]);
          const next = live33.read[at + 1];
          if (next === undefined || next.label !== met[0].label || !NAMES_CLI.test(next.sentence) || !ROUTE.test(next.sentence)) {
            probes.RC37.push(`the sentence after the gated-on-write one in ${met[0].label} is ${JSON.stringify(next?.sentence.slice(0, 200) ?? 'none')}, not the install route`);
          }
          figures.RC37 = `RC33's walk read ${met[0].label} and met the gated-on-write sentence whole, once, followed in the same refusal by the sentence naming cli.ts and the install route`;
        }

        const reds38: string[] = [];
        const gateSource = join('src', 'cli', 'shared', 'dispatch.ts');
        // (a) The sentence keyed on the wrong condition — on an export, not on a build.
        const inverted = copyWith('gated-inverted', false, gateSource, 'build.modelPath === null ? null : gatedOnWriteSentence', 'build.modelPath !== null ? null : gatedOnWriteSentence');
        if (inverted !== null) {
          const read = gatedFaults(inverted).faults;
          if (read.length === 0) probes.RC38.push('the sentence keyed on an export rather than a build left RC36 green');
          else reds38.push(`inverted condition: RC36 red on ${read.length} probe(s)`);
        }
        // (b) The table's mark taken off `validate` — the sentence never prints.
        const unmarked = copyWith('gated-unmarked', false, join('src', 'cli', 'shared', 'commands', 'spec.ts'), ', rerunsTheGate: true }', ' }');
        if (unmarked !== null) {
          const read = gatedFaults(unmarked).faults;
          if (read.length === 0) probes.RC38.push("validate's rerunsTheGate mark taken away left RC36 green");
          else if (!read.every((p) => p.startsWith('validate on '))) probes.RC38.push(`the unmarked table read red for another reason: ${read[0].slice(0, 200)}`);
          else reds38.push(`mark removed: RC36 red on ${read.length} spelling(s)`);
        }
        // (c) The new sentence sending its reader to `bun cli.ts validate` with no install route.
        const routeless38 = copyWith('gated-routeless', false, gateSource, "'with A00_ROUNDTRIP_PARSE alone reported as a SKIP.'", "'with A00_ROUNDTRIP_PARSE alone reported as a SKIP, which `bun cli.ts validate` runs.'");
        if (routeless38 !== null) {
          const read = routeFaults(routeless38, new Set<Reading>(['refusal']), null).faults;
          if (read.length === 0) probes.RC38.push('the gated-on-write sentence naming cli.ts without the route left RC33 green');
          else if (!read.every((p) => p.startsWith('the refusal of validate on a rigc build: '))) probes.RC38.push(`the routeless sentence read red elsewhere: ${read[0].slice(0, 200)}`);
          else reds38.push(`sentence naming cli.ts without the route: RC33 red on ${read.length} sentence(s), "${read[0].slice(0, 90)}…"`);
        }
        if (reds38.length !== 3 && probes.RC38.length === 0) probes.RC38.push(`${reds38.length} of 3 plants read red`);
        figures.RC38 = `in copies of the tree: ${reds38.join('; ')}`;

        // RC39–RC41 — the figures line (issue #1114). A consumer building with the published package read the build's closing
        // `..` line as the summary of what was written, and on the entry without spine-core it carried the four constraint
        // counts alone. RC39 holds the two entries' figures lines on every gallery build to the same keys, in the same order,
        // with the same values — profile included, since both entries read it off the one `--profile` argument. RC40 plants
        // a key dropped from the core side's stats, and the old merge order, each in its own copy, and reads RC39's
        // comparison name the fault. RC41 is the consumer's case: a build with no constraint at all (the contained probe,
        // physicsConstraints=0) under the profile that runs its archetype rules, whose figures follow `rig` and `profile`.
        const figuresOf = (stdout: string): Array<Array<[string, string]>> =>
          stdout
            .split('\n')
            .filter((line) => /^ {2}\.\. {4}[A-Za-z]\w*=/.test(line))
            .map((line) => line.slice('  ..    '.length).split(' ').map((pair): [string, string] => [pair.slice(0, pair.indexOf('=')), pair.slice(pair.indexOf('=') + 1)]));
        const figuresFaults = (label: string, full: string, core: string): string[] => {
          const a = figuresOf(full);
          const b = figuresOf(core);
          if (a.length === 0) return [`${label}: cli.ts build printed no figures line, so there is nothing to compare`];
          if (a.length !== b.length) return [`${label}: cli.ts build printed ${a.length} figures line(s) and cli_core.ts ${b.length}`];
          const out: string[] = [];
          a.forEach((lineA, i) => {
            const keysA = lineA.map(([k]) => k);
            const keysB = b[i].map(([k]) => k);
            const valueB = new Map(b[i]);
            const missing = lineA.filter(([k]) => !valueB.has(k));
            const extra = keysB.filter((k) => !keysA.includes(k));
            if (missing.length > 0) out.push(`${label}: cli_core.ts's figures line has no ${missing.map(([k, v]) => `${k} (cli.ts: ${k}=${v})`).join(', ')}`);
            if (extra.length > 0) out.push(`${label}: cli_core.ts's figures line has ${extra.join(', ')}, which cli.ts's does not`);
            for (const [k, v] of lineA) if (valueB.has(k) && valueB.get(k) !== v) out.push(`${label}: ${k}=${v} on cli.ts and ${k}=${String(valueB.get(k))} on cli_core.ts`);
            if (missing.length === 0 && extra.length === 0 && keysA.join(' ') !== keysB.join(' ')) out.push(`${label}: the same keys in another order — cli.ts [${keysA.join(' ')}], cli_core.ts [${keysB.join(' ')}]`);
          });
          return out;
        };
        const fullOf = (name: string, out: string): ReturnType<typeof runCli> =>
          runCli(['build', '--rig', join(ROOT, name, 'rig.json'), '--motion', join(ROOT, name, 'motion.json'), '--images', join(ROOT, name, 'parts'), '--out', out]);
        const coreOf = (root: string, name: string, out: string): ReturnType<typeof runCli> =>
          runEntryIn(root, 'cli_core.ts', ['build', '--rig', join(ROOT, name, 'rig.json'), '--motion', join(ROOT, name, 'motion.json'), '--images', join(ROOT, name, 'parts'), '--out', out], work);
        const rows39 = [...galleryBuilds].filter((g) => existsSync(join(ROOT, g.name, 'rig.json')) && existsSync(join(ROOT, g.name, 'parts'))).sort((x, y) => (x.name < y.name ? -1 : 1));
        const keys39: number[] = [];
        for (const [i, g] of rows39.entries()) {
          const pairRun = g.name === row1060.name ? { full: fullRun, core: coreRun } : { full: fullOf(g.name, join(work, `rc39-full-${i}`)), core: coreOf(tree, g.name, join(work, `rc39-core-${i}`)) };
          if (pairRun.full.status !== 0 || pairRun.core.status !== 0) {
            probes.RC39.push(`${g.name}: cli.ts exited ${pairRun.full.status} and cli_core.ts ${pairRun.core.status} — ${JSON.stringify(firstErr(pairRun.core).slice(0, 200))}`);
            continue;
          }
          probes.RC39.push(...figuresFaults(g.name, pairRun.full.stdout, pairRun.core.stdout));
          keys39.push(figuresOf(pairRun.core.stdout)[0]?.length ?? 0);
        }
        if (keys39.length === 0) probes.RC39.push('no gallery build with its spec and parts beside it was compared');
        figures.RC39 =
          `${keys39.length} gallery build(s) [${rows39.map((g) => g.name).join(', ')}], each by both entries with the package absent for cli_core.ts: ` +
          `the figures line the same keys in the same order with the same values, ${Math.min(...keys39)} to ${Math.max(...keys39)} key(s) per line, profile included`;

        const reds40: string[] = [];
        const plants40: Array<{ label: string; file: string; from: string; to: string; names: string }> = [
          { label: 'version dropped from the emitted side', file: join('src', 'assertions', 'emitted', 'index.ts'), from: '  stats.version = ', to: '  void ', names: 'has no version' },
          { label: 'the model side merged first', file: join('src', 'cli', 'core_commands.ts'), from: 'stats: { ...text.stats, ...model.stats },', to: 'stats: { ...model.stats, ...text.stats },', names: 'the same keys in another order' },
        ];
        for (const [i, plant] of plants40.entries()) {
          const root = absentTree(join(work, `rc40-${i}`));
          const text = readFileSync(join(root, plant.file), 'utf8');
          const n = text.split(plant.from).length - 1;
          if (n !== 1) {
            probes.RC40.push(`the plant "${plant.label}" found its text ${n} time(s) in ${plant.file}, not once`);
            continue;
          }
          writeFileSync(join(root, plant.file), text.split(plant.from).join(plant.to));
          const planted = coreOf(root, row1060.name, join(work, `rc40-core-${i}`));
          const read = planted.status === 0 ? figuresFaults(row1060.name, fullRun.stdout, planted.stdout) : [`cli_core.ts exited ${planted.status}`];
          if (read.length === 0) probes.RC40.push(`the plant "${plant.label}" left RC39's comparison green`);
          else if (!read.some((fault) => fault.includes(plant.names))) probes.RC40.push(`the plant "${plant.label}" read red for another reason: ${read[0].slice(0, 200)}`);
          else reds40.push(`${plant.label}: RC39 red on "${read.find((fault) => fault.includes(plant.names))?.slice(0, 120)}"`);
        }
        if (reds40.length !== plants40.length && probes.RC40.length === 0) probes.RC40.push(`${reds40.length} of ${plants40.length} plants read red`);
        figures.RC40 = `in copies of the tree, ${row1060.name} built by cli_core.ts against cli.ts's: ${reds40.join('; ')}`;

        const containedArgs = (out: string): string[] => ['build', '--rig', CONTAINED.rigPath, '--motion', CONTAINED.motionPath, '--manifest', CONTAINED.manifestPath, '--profile', 'rig-play', '--out', out];
        // Built inside the fixture's own directory (issue #1127), so neither entry's pages spell a temp directory.
        const rc41Root = buildRootIn(CONTAINED.dir, 'rigc-rc41-');
        const fullBare = runCli(containedArgs(join(rc41Root, 'rc41-full')));
        const coreBare = runEntryIn(tree, 'cli_core.ts', containedArgs(join(rc41Root, 'rc41-core')), work);
        const bareLine = figuresOf(coreBare.stdout)[0] ?? [];
        const bareKeys = bareLine.map(([k]) => k);
        if (fullBare.status !== 0 || coreBare.status !== 0) probes.RC41.push(`${CONTAINED.rig} (contained cut): cli.ts exited ${fullBare.status} and cli_core.ts ${coreBare.status} — ${JSON.stringify(firstErr(coreBare).slice(0, 200))}`);
        else {
          const constraintCounts = bareKeys.filter((k) => /Constraints$|TimelineKeys$|SharedTargets$/.test(k));
          if (new Map(bareLine).get('physicsConstraints') !== '0') probes.RC41.push(`the contained probe's cli_core.ts line reads physicsConstraints=${String(new Map(bareLine).get('physicsConstraints'))}, not 0 — it is not the build with no constraints`);
          if (bareKeys.length <= constraintCounts.length) probes.RC41.push(`cli_core.ts's figures line on the contained probe is the constraint counts alone: [${bareKeys.join(' ')}]`);
          probes.RC41.push(...figuresFaults(`${CONTAINED.rig} (contained cut)`, fullBare.stdout, coreBare.stdout));
        }
        figures.RC41 = `the contained probe (no constraints), --profile rig-play, by both entries: cli_core.ts prints [${bareKeys.join(' ')}], cli.ts's line key for key`;
      }
    }
    const cases: Array<[string, string, string]> = [
      ['RC27', 'RC27_EVERY_COMMAND_TAKING_A_BUILD_REFUSES_A_PATH_HOLDING_NONE_BY_ONE_STATEMENT', 'issue #1046: validate on a directory holding no skeleton.json died on an ENOENT and a stack, and diff on a directory on an EISDIR; the refusal comes from the one function that states what a build is, so a command added later cannot read the path unguarded. The plant is the guard #1046 is about, taken out'],
      ['RC28', 'RC28_THE_ROUND_TRIPS_RULES_RESTATED_OVER_THE_EMITTED_TEXT_PRINT_ITS_LINES_AND_A00_SKIPS_BY_NAME', 'issue #1060: the build a user runs links no spine-core, so the rules only the round trip ran must run over the text the emitter wrote — each is the round trip\'s clause word for word, which only a comparison on the same texts and the same mutants shows; the parse itself has no second reader, and its SKIP names it'],
      ['RC29', 'RC29_THE_SECOND_ENTRYS_BUILD_WRITES_WHAT_CLI_TS_BUILD_WRITES_PLAIN_COPIED_AND_PACKED', 'issue #1060: one package, and the entry a user runs is the one without the runtime — its build is the product\'s, so it is the same build only if every file is the same bytes, under every flag that changes what is written'],
      ['RC30', 'RC30_THE_SECOND_ENTRYS_BUILD_WRITES_NOTHING_ON_RED_WITH_CLI_TSS_REFUSAL', 'emit only after green is the doctrine on every entry, and a gate that went red on one entry and green on the other would be two products'],
      ['RC31', 'RC31_ONE_COMMAND_NAME_TWO_BODIES_EACH_PAGE_SAYS_HOW_ITS_BUILD_IS_GATED', 'issue #1060: runtime: false | { for } said which entry runs a command; a command whose body differs by entry needs the table to say so, cli.ts\'s page must stay the page it was, and the second page has to say which rules did not run'],
      ['RC32', 'RC32_THE_ABSENT_STATE_BUILDS_AND_EVERY_COMMAND_READS_WHAT_IT_WROTE_AS_CLI_TS_READS_ITS_OWN', 'issue #1060: the build is the start of the loop; the commands after it have to read what it wrote exactly as they read cli.ts\'s, with the package absent, or the entry a user runs is a different tool'],
      ['RC33', 'RC33_EVERY_SENTENCE_THE_SECOND_ENTRY_PRINTS_NAMING_CLI_TS_NAMES_THE_INSTALL_ROUTE', 'issue #1079: on an install the second entry is what `rigc` runs without the runtime, and a sentence sending its reader to `bun cli.ts` alone gives somebody with no clone nothing to do; #1072 fixed seven such sentences by hand, and only a walk over everything the entry prints, derived from the command table, keeps the next one from landing green'],
      ['RC34', 'RC34_THE_SEAMS_TAIL_NAMES_THE_ROUTE_WHERE_THE_RUNTIME_IS_ABSENT_AND_NOT_WHERE_IT_FAILED', 'issue #1079: render --poser spine, an export and explain --poser spine on an install said the runtime could not be used and stopped there; the same tail is printed when the runtime is installed and fails to load, where "install it" is the wrong sentence, so the route is held on one side and its absence on the other'],
      ['RC35', 'RC35_A_REFUSAL_REWORDED_TO_CLI_TS_ALONE_OR_THE_ROUTE_ON_THE_WRONG_SIDE_OF_THE_SEAM_TURNS_RC33_OR_RC34_RED', 'RC33 and RC34 read green on a tree that names the route everywhere and on a walk that reads nothing alike; the plants are what show each sees the sentence it is about'],
      ['RC36', 'RC36_VALIDATE_REFUSED_ON_A_RIGC_BUILD_SAYS_THE_BUILD_RAN_THE_GATE_AND_ON_AN_EXPORT_SAYS_WHAT_IT_SAID', 'issue #1097: a consumer ran validate after every build, met the refusal on the entry without spine-core and read it as a gate the install could not run (#1095), because the refusal said only what validate needs; the one fact that ends the question is in the directory, and an export, which carries no record, keeps the sentence it had'],
      ['RC37', 'RC37_RC33S_WALK_READS_THE_GATED_ON_WRITE_SENTENCE_WHOLE_BEFORE_THE_INSTALL_ROUTE', 'issue #1097: RC33 holds every sentence the entry prints to the install route, so a sentence added to a refusal is in its population only if the walk reads a refusal that carries it — and reads it as one sentence, not split on a path'],
      ['RC38', 'RC38_THE_SENTENCE_ON_AN_EXPORT_THE_MARK_REMOVED_OR_CLI_TS_WITHOUT_THE_ROUTE_TURNS_RC36_OR_RC33_RED', 'RC36 and RC37 read green on a tree that prints the sentence nowhere if they read nothing; the plants show each sees the fault it is about'],
      ['RC39', 'RC39_BOTH_ENTRIES_PRINT_ONE_FIGURES_LINE_THE_SAME_KEYS_IN_THE_SAME_ORDER_WITH_THE_SAME_VALUES', 'issue #1114: the closing figures line is what a consumer without the runtime reads as the summary of what the build wrote, and on that entry it carried four constraint counts where cli.ts prints pages, regions, bones, slots, animations and the version — every one of them readable from what the entry already parses, so the line differing is a fault, and only a comparison of the two lines on the same builds shows it'],
      ['RC40', 'RC40_A_KEY_DROPPED_FROM_THE_CORE_SIDES_STATS_OR_THE_OLD_MERGE_ORDER_TURNS_RC39_RED_BY_NAME', 'RC39 reads green on two lines that print nothing if it reads nothing; the plants are a figure dropped and the merge order this issue changed, and each must be named by what it broke'],
      ['RC41', 'RC41_A_BUILD_WITH_NO_CONSTRAINTS_PRINTS_THE_WHOLE_FIGURES_LINE_ON_THE_CORE_ENTRY', 'issue #1114: the consumer\'s build had no constraint, so the core entry\'s line was physicsConstraints=0 alone; the build with nothing for the constraint rules to count is the case the report was about, under the profile whose archetype rules write figures after rig and profile'],
    ];
    for (const [key, code, why] of cases) {
      const held = probes[key].length === 0;
      say(code, held, probeDetail(held, probes[key], figures[key]), why);
    }
  }
}
