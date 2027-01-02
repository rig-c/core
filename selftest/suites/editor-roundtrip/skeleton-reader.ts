import { join, dirname } from 'node:path';
import { writeBundlePlist, runRoundtrip, reportBlock } from './stubs.ts';
import { writeStubEditor } from '../../support/stub-editor.ts';
import { spawnSync } from 'node:child_process';
import { ROOT } from '../../support/root.ts';
import { existsSync, writeFileSync, mkdirSync, readFileSync, copyFileSync, cpSync } from 'node:fs';
import { writeProbePng } from '../../support/probe-rig.ts';
import { STATIC_MOTION } from '../../support/static-motion.ts';
import { runCli } from '../../support/run-cli.ts';
import { probeDetail } from '../../support/report.ts';
import { type Say, type prepareEditor } from './prepare-editor.ts';
import { type diagnostics } from './diagnostics.ts';

export function skeletonReader(
  say: Say,
  editorFixture: ReturnType<typeof prepareEditor>,
  logChecks: ReturnType<typeof diagnostics>,
): void {
  const { root } = editorFixture;
  const { licensee, licenseeMail, logOf } = logChecks;

  // --- ERT81-83: a build whose skeleton.json is not one JSON object — issue #1090
  //
  // 🚨 The images probe above was the first reader of the build's skeleton and
  // read it with a bare `JSON.parse`: `not json` left the tool as a
  // `SyntaxError` and its stack, `null` as a `TypeError`, a directory as
  // `EISDIR` — and `[]` did not stop at all, but went on to start the editor on
  // a file that is not a skeleton. All of that happens before the editor, so a
  // stub with a sentinel answers it and no editor is needed.
  //
  // ⭐ ERT83 is what keeps ERT81 honest: it plants the bare parse back into a
  // copy of the tool and requires ERT81's own reading to call each input red for
  // the reason the plant causes — a stack, or the editor started — and the
  // inputs the plant does not touch still refused. A "no stack" predicate nobody
  // has seen read a stack is the gate nobody has seen fail.
  {
    const nj = join(root, 'notjson');
    const njBundle = join(root, 'NotJsonEditor', 'Spine.app');
    const njEditor = join(njBundle, 'Contents', 'MacOS', 'Spine');
    writeBundlePlist(njBundle, 'Spine');
    let sentinels = 0;
    /** Run `tool` on `build` against a fresh stub whose sentinel says whether anything started it. */
    const runAgainst = (tool: string, build: string): { status: number | null; stdout: string; stderr: string; ran: boolean } => {
      const ran = join(root, `ert81-ran-${sentinels++}`);
      writeStubEditor(njEditor, ran, ['Spine Launcher 4.3.06 (macOS Apple Silicon)']);
      const r = spawnSync(process.execPath, [tool, '--build', build, '--out', join(root, `out-ert81-${sentinels}`), '--editor', njEditor], {
        cwd: ROOT,
        encoding: 'utf8',
      });
      return { status: r.status, stdout: r.stdout, stderr: r.stderr, ran: existsSync(ran) };
    };
    const inputs: Array<{ label: string; write: (dir: string) => void; names: string; says: string; plantBreaks: 'stack' | 'editor' | null }> = [
      { label: 'not json', write: (d) => writeFileSync(join(d, 'skeleton.json'), 'not json\n'), names: 'skeleton.json', says: 'is not JSON — the parser stopped with "', plantBreaks: 'stack' },
      { label: '[]', write: (d) => writeFileSync(join(d, 'skeleton.json'), '[]\n'), names: 'skeleton.json', says: 'it holds an array rather than an object', plantBreaks: 'editor' },
      { label: 'null', write: (d) => writeFileSync(join(d, 'skeleton.json'), 'null\n'), names: 'skeleton.json', says: 'it holds null rather than an object', plantBreaks: 'stack' },
      { label: 'missing', write: () => undefined, names: '', says: 'no skeleton.json in the build directory', plantBreaks: null },
      { label: 'empty', write: (d) => writeFileSync(join(d, 'skeleton.json'), ''), names: 'skeleton.json', says: 'is empty (0 byte(s)', plantBreaks: 'stack' },
      { label: 'a directory', write: (d) => mkdirSync(join(d, 'skeleton.json')), names: 'skeleton.json', says: 'is a directory, not a file', plantBreaks: 'stack' },
      {
        label: 'images: 5',
        write: (d) => writeFileSync(join(d, 'skeleton.json'), '{"skeleton":{"images":5}}\n'),
        names: 'skeleton.json',
        says: '`skeleton.images` holds a number, not a path string',
        plantBreaks: null,
      },
      {
        label: 'skins: [null]',
        write: (d) => writeFileSync(join(d, 'skeleton.json'), '{"skeleton":{"images":"./"},"skins":[null]}\n'),
        names: 'skeleton.json',
        says: '`skins[0]` holds null, not an object',
        plantBreaks: null,
      },
    ];
    const builds = inputs.map((input, i) => {
      const dir = join(nj, `b${i}`);
      mkdirSync(dir, { recursive: true });
      input.write(dir);
      // A readable atlas beside every one, so an input the plant lets past the
      // skeleton read reaches the editor rather than the atlas read (#1107).
      writeFileSync(join(dir, 'skeleton.atlas'), 'skeleton.png\nsize: 64, 64\n');
      return { input, dir };
    });
    /**
     * ERT81's reading of one run: null when it is a refusal by name — exit 1,
     * nothing on stdout, ONE stderr line in the tool's refusal shape naming the
     * file and what was found, the stub never started — else the first thing
     * that is not. A stack is any stderr line that is not that one line.
     */
    const notARefusal = (
      r: { status: number | null; stdout: string; stderr: string; ran: boolean },
      dir: string,
      input: (typeof inputs)[number],
    ): string | null => {
      const lines = r.stderr.trim().split('\n');
      const stray = lines.find((l) => !l.startsWith('rigc editor_roundtrip: '));
      if (stray !== undefined || lines.length !== 1) {
        // Named by the error line the runtime printed under its source frame
        // when there is one, so the detail says WHAT was thrown.
        const thrown = lines.find((l) => /^(\w*Error|E[A-Z]+)\b[^\n]*:/.test(l.trim()));
        return `stack: ${JSON.stringify((thrown ?? stray ?? lines[1] ?? '').trim().slice(0, 100))}`;
      }
      if (r.ran) return 'the editor was started';
      if (r.status !== 1) return `exit=${String(r.status)}`;
      if (r.stdout !== '') return `stdout printed ${JSON.stringify(r.stdout.trim().split('\n')[0])}`;
      if (!lines[0].includes(input.names === '' ? dir : join(dir, input.names))) return 'the refusal does not name the file';
      if (!lines[0].includes(input.says)) return `the refusal does not say ${JSON.stringify(input.says)}`;
      return null;
    };
    const tool = join(ROOT, 'tools', 'editor_roundtrip.ts');
    const verdicts = builds.map(({ input, dir }) => ({ input, why: notARefusal(runAgainst(tool, dir), dir, input) }));
    const red = verdicts.filter((v) => v.why !== null);
    say(
      'ERT81_A_BUILD_WHOSE_SKELETON_JSON_IS_NOT_ONE_JSON_OBJECT_IS_REFUSED_BY_NAME_BEFORE_THE_EDITOR_WITH_NO_STACK',
      red.length === 0,
      `${verdicts.length - red.length}/${verdicts.length} input(s) refused by name, exit 1, one stderr line, stub never ` +
        `started` +
        `${red.length === 0 ? ` (${inputs.map((i) => i.label).join(', ')})` : ` — not refused: ${red.map((v) => `${v.input.label}: ${v.why}`).join('; ')}`}`,
      'the probe that reads `skeleton.images` was the first reader of this file and parsed it bare, so `not json` ' +
        'left the tool as a SyntaxError stack and `[]` started the editor on a file that is not a skeleton — before ' +
        'the editor, where the tool has every word it needs to refuse by name',
    );

    // ERT82 — the positive control: a skeleton `rigc build` wrote, with
    // `skeleton.images` declared so the probe's walk runs over real records,
    // gets past the new step, starts the stub and fails on the ordinary refusal.
    const okRoot = join(root, 'readable');
    mkdirSync(okRoot, { recursive: true });
    writeProbePng(join(okRoot, 'block.png'), 12, 12, [40, 60, 90, 255]);
    const okRig = join(okRoot, 'readable.rig.json');
    const okMotion = join(okRoot, 'readable.motion.json');
    writeFileSync(
      okRig,
      `${JSON.stringify(
        {
          spec: 'rigc-rig/1',
          name: 'readable',
          skeleton: { width: 64, height: 64 },
          bones: [{ name: 'root' }],
          slots: [{ name: 'block', bone: 'root', attachment: 'block' }],
          skins: { default: { block: { block: { image: 'block.png' } } } },
        },
        null,
        2,
      )}\n`,
    );
    writeFileSync(okMotion, `${JSON.stringify({ ...STATIC_MOTION, archetype: 'readable', cut: 'readable' }, null, 2)}\n`);
    const okBuild = join(okRoot, 'build');
    const built = runCli(['build', '--rig', okRig, '--motion', okMotion, '--images', okRoot, '--out', okBuild, '--copy-images']);
    const okSkeleton = join(okBuild, 'skeleton.json');
    const declaresImages =
      built.status === 0 && existsSync(okSkeleton) && typeof (JSON.parse(readFileSync(okSkeleton, 'utf8')) as { skeleton?: { images?: unknown } }).skeleton?.images === 'string';
    const readable = built.status === 0 ? runAgainst(tool, okBuild) : null;
    const reached =
      readable !== null &&
      readable.ran &&
      readable.status === 1 &&
      readable.stdout.startsWith('## 0 versions') &&
      readable.stderr.includes('the editor wrote no project file; the import did not happen') &&
      !readable.stderr.includes("the build's skeleton.json at");
    say(
      'ERT82_A_SKELETON_RIGC_BUILD_WROTE_GETS_PAST_THE_READ_AND_REACHES_THE_EDITOR',
      declaresImages && reached,
      built.status !== 0
        ? `the build was refused (exit ${String(built.status)}): ${(built.stderr || built.stdout).trim().split('\n').pop() ?? ''}`
        : `declares skeleton.images = ${declaresImages}, stub started = ${readable?.ran}, exit=${String(readable?.status)}, ` +
            `stderr=${JSON.stringify(readable?.stderr.trim().split('\n').pop()?.slice(0, 120) ?? '')}`,
      'a read step that refused everything would turn ERT81 green and the tool useless — so a real build, whose ' +
        '`skeleton.images` makes the probe walk every skin and attachment record, has to reach the editor and fail ' +
        'there for the ordinary reason',
    );

    // ERT83 — the plant. The read step is replaced, in a copy, by the bare
    // parse the probe used to do; ERT81's own reading must then call each input
    // red for what the plant does to it, and the rest still refused.
    const anchor = 'const read = readBuildSkeleton(source);';
    const original = readFileSync(tool, 'utf8');
    const anchors = original.split(anchor).length - 1;
    const plantedTool = join(root, 'planted-tool', 'editor_roundtrip.ts');
    mkdirSync(dirname(plantedTool), { recursive: true });
    // ERT83, ERT86 and ERT89 all import this sibling of their planted tool directories.
    mkdirSync(join(root, 'src'), { recursive: true });
    copyFileSync(join(ROOT, 'src', 'written_path.ts'), join(root, 'src', 'written_path.ts'));
    cpSync(join(ROOT, 'tools', 'editor_roundtrip'), join(dirname(plantedTool), 'editor_roundtrip'), { recursive: true });
    writeFileSync(
      plantedTool,
      original.replace(anchor, "const read = { skeleton: JSON.parse(readFileSync(source, 'utf8')) as Record<string, unknown> };"),
    );
    const plantedVerdicts = anchors === 1 ? builds.map(({ input, dir }) => ({ input, why: notARefusal(runAgainst(plantedTool, dir), dir, input) })) : [];
    const misread = plantedVerdicts.filter(({ input, why }) => {
      if (input.plantBreaks === 'stack') return why === null || !why.startsWith('stack: ');
      if (input.plantBreaks === 'editor') return why !== 'the editor was started';
      return why !== null;
    });
    say(
      'ERT83_THE_BARE_PARSE_PLANTED_BACK_IS_READ_AS_A_STACK_OR_AN_EDITOR_STARTED_AND_NOTHING_ELSE_MOVES',
      anchors === 1 && plantedVerdicts.length === inputs.length && misread.length === 0,
      anchors !== 1
        ? `the plant's anchor ${JSON.stringify(anchor)} occurs ${anchors} time(s) in tools/editor_roundtrip.ts, not once — nothing was planted`
        : plantedVerdicts.map(({ input, why }) => `${input.label}: ${why ?? 'refused'}`).join('; ') +
            `${misread.length === 0 ? '' : ` — misread: ${misread.map((m) => m.input.label).join(', ')}`}`,
      "ERT81's \"no stack\" clause is a predicate over stderr, and one that has never read a stack could be " +
        'reading nothing; the inputs the plant does not reach staying refused is the half that says the plant is ' +
        'the bare parse and not a broken tool',
    );

    // --- ERT84-86: the atlas and the `--exported` file — issue #1107 --------
    //
    // 🚨 Both were read late. The atlas at step 3, after the editor had imported
    // and exported: a missing one was refused by name only then, and a directory
    // named `*.atlas` threw `EISDIR` there as a stack. The `--exported` file
    // first at step 4, bare, by `skinsDeclaredBy`: `not json` was gated and
    // diffed by steps 3-4 and then left as a `SyntaxError` stack, and `[]` was
    // not refused at all but measured through to step 6. Neither file is the
    // editor's input, so both are now read before step 1 and refused by name.
    //
    // ⭐ ERT86 plants the two late reads back into a copy of the tool and
    // requires ERT84's own reading to call each input red for what the plant
    // does to it — the editor started, a stack, or no refusal at all — which is
    // what keeps ERT84's "before the stub, no stack" from reading nothing.
    const late = join(root, 'late');
    let lateRuns = 0;
    /** Run `tool` on `build` with `extra` arguments against a fresh stub with a sentinel. */
    const runLate = (tool: string, build: string, extra: string[]): { status: number | null; stdout: string; stderr: string; ran: boolean } => {
      const ran = join(root, `ert84-ran-${lateRuns++}`);
      writeStubEditor(njEditor, ran, ['Spine Launcher 4.3.06 (macOS Apple Silicon)']);
      const r = spawnSync(
        process.execPath,
        [tool, '--build', build, '--out', join(root, `out-ert84-${lateRuns}`), '--editor', njEditor, ...extra],
        { cwd: ROOT, encoding: 'utf8' },
      );
      return { status: r.status, stdout: r.stdout, stderr: r.stderr, ran: existsSync(ran) };
    };
    const ATLAS = 'skeleton.png\nsize: 64, 64\n';
    const lateInputs: Array<{
      label: string;
      write: (dir: string) => void;
      exported: boolean;
      named: (dir: string) => string;
      says: string;
      plantBreaks: 'stack' | 'editor' | 'no refusal';
    }> = [
      {
        label: 'the atlas is a directory',
        write: (d) => mkdirSync(join(d, 'skeleton.atlas')),
        exported: false,
        named: (d) => join(d, 'skeleton.atlas'),
        says: 'is a directory, not a file',
        plantBreaks: 'editor',
      },
      {
        label: 'no atlas',
        write: () => undefined,
        exported: false,
        named: (d) => d,
        says: 'no .atlas in the build directory',
        plantBreaks: 'editor',
      },
      {
        label: 'a second atlas is a directory',
        write: (d) => {
          writeFileSync(join(d, 'skeleton.atlas'), ATLAS);
          mkdirSync(join(d, 'zz.atlas'));
        },
        exported: false,
        named: (d) => join(d, 'zz.atlas'),
        says: 'is a directory, not a file',
        plantBreaks: 'editor',
      },
      {
        label: 'a page named by path',
        write: (d) => writeFileSync(join(d, 'skeleton.atlas'), `../pages/${ATLAS}`),
        exported: false,
        named: () => '"../pages/skeleton.png"',
        says: 'names its pages by path, not by filename',
        plantBreaks: 'editor',
      },
      {
        label: '--exported not json',
        write: (d) => {
          writeFileSync(join(d, 'skeleton.atlas'), ATLAS);
          writeFileSync(join(d, 'export.json'), 'not json\n');
        },
        exported: true,
        named: (d) => join(d, 'export.json'),
        says: 'is not JSON — the parser stopped with "',
        plantBreaks: 'stack',
      },
      {
        label: '--exported []',
        write: (d) => {
          writeFileSync(join(d, 'skeleton.atlas'), ATLAS);
          writeFileSync(join(d, 'export.json'), '[]\n');
        },
        exported: true,
        named: (d) => join(d, 'export.json'),
        says: 'it holds an array rather than an object',
        plantBreaks: 'no refusal',
      },
      {
        label: '--exported a directory',
        write: (d) => {
          writeFileSync(join(d, 'skeleton.atlas'), ATLAS);
          mkdirSync(join(d, 'export.json'));
        },
        exported: true,
        named: (d) => join(d, 'export.json'),
        says: 'is a directory, not a file',
        plantBreaks: 'stack',
      },
    ];
    const lateBuilds = lateInputs.map((input, i) => {
      const dir = join(late, `b${i}`);
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'skeleton.json'), '{}\n');
      input.write(dir);
      return { input, dir, extra: input.exported ? ['--exported', join(dir, 'export.json')] : [] };
    });
    /**
     * ERT84's reading of one run: null when it is a refusal by name before the
     * stub — exit 1, nothing on stdout, ONE stderr line in the tool's refusal
     * shape naming the object and what was found, the stub never started — else
     * the first thing that is not. Nothing on stderr at all is its own reading,
     * because a run that measured a file to the end refused nothing.
     */
    const lateReading = (
      r: { status: number | null; stdout: string; stderr: string; ran: boolean },
      named: string,
      says: string,
    ): string | null => {
      const lines = r.stderr.split('\n').filter((l) => l.trim() !== '');
      if (lines.length === 0) {
        return `no refusal: exit=${String(r.status)}, ${r.stdout.split('\n').filter((l) => l.startsWith('## ')).length} step heading(s) printed`;
      }
      const stray = lines.find((l) => !l.startsWith('rigc editor_roundtrip: '));
      if (stray !== undefined || lines.length !== 1) {
        const thrown = lines.find((l) => /^(\w*Error|E[A-Z]+)\b[^\n]*:/.test(l.trim()));
        return `stack: ${JSON.stringify((thrown ?? stray ?? lines[1] ?? '').trim().slice(0, 100))}`;
      }
      if (r.ran) return 'the editor was started';
      if (r.status !== 1) return `exit=${String(r.status)}`;
      if (r.stdout !== '') return `stdout printed ${JSON.stringify(r.stdout.trim().split('\n')[0])}`;
      if (!lines[0].includes(named)) return `the refusal does not name ${named}`;
      if (!lines[0].includes(says)) return `the refusal does not say ${JSON.stringify(says)}`;
      return null;
    };
    const lateVerdicts = lateBuilds.map(({ input, dir, extra }) => ({
      input,
      why: lateReading(runLate(tool, dir, extra), input.named(dir), input.says),
    }));
    const lateRed = lateVerdicts.filter((v) => v.why !== null);
    say(
      'ERT84_AN_UNREADABLE_ATLAS_OR_EXPORTED_FILE_IS_REFUSED_BY_NAME_BEFORE_THE_EDITOR_WITH_NO_STACK',
      lateRed.length === 0,
      `${lateVerdicts.length - lateRed.length}/${lateVerdicts.length} input(s) refused by name, exit 1, nothing on ` +
        'stdout, one stderr line, stub never started' +
        `${lateRed.length === 0 ? ` (${lateInputs.map((i) => i.label).join(', ')})` : ` — not refused: ${lateRed.map((v) => `${v.input.label}: ${v.why}`).join('; ')}`}`,
      'the atlas and the `--exported` file are rigc\'s inputs and not the editor\'s, so a fault in either can be ' +
        'refused before a licensed editor spends an import and an export on a trip that cannot finish — and was ' +
        'instead refused after it, thrown as a stack after it, or measured through to the end',
    );

    // ERT85 — the positive control, in the two halves the tool has. A build
    // with a readable atlas reaches the stub and fails on the ordinary refusal
    // (ERT82's run, read again for the atlas); and the same build with a
    // readable `--exported` file gets past both reads and runs steps 3-6 to a
    // green exit, measuring the very bytes that file holds.
    const okOut = join(root, 'out-ert85');
    const okExported = built.status === 0 ? runRoundtrip(['--build', okBuild, '--out', okOut, '--exported', okSkeleton]) : null;
    const candBytes = join(okOut, 'export-cand', 'skeleton.json');
    const sameBytes = existsSync(candBytes) && existsSync(okSkeleton) && readFileSync(candBytes).equals(readFileSync(okSkeleton));
    const okProbes = [
      ...(built.status === 0 ? [] : [`the build was refused (exit ${String(built.status)})`]),
      ...(reached ? [] : ['the build with a readable atlas did not reach the stub and fail on "the editor wrote no project file"']),
      ...(okExported !== null && okExported.status === 0 ? [] : [`the --exported run exited ${String(okExported?.status)}: ${JSON.stringify(okExported?.stderr.trim().split('\n').pop()?.slice(0, 160) ?? '')}`]),
      ...(okExported !== null && okExported.stderr.trim() === '' ? [] : ['the --exported run printed on stderr']),
      ...['## 3 validate', '## 4 diff', '## 6 what the editor rewrote'].flatMap((h) =>
        okExported !== null && okExported.stdout.includes(h) ? [] : [`the --exported run printed no "${h}"`],
      ),
      ...(sameBytes ? [] : ["the candidate's skeleton.json is not byte-identical to the --exported file"]),
    ];
    say(
      'ERT85_A_READABLE_ATLAS_AND_EXPORTED_FILE_GET_PAST_THE_READS_TO_THE_EDITOR_AND_TO_STEP_6',
      okProbes.length === 0,
      probeDetail(
        okProbes.length === 0,
        okProbes,
        'a rigc build with its atlas reached the stub and failed on "the editor wrote no project file"; with its own ' +
          `skeleton as --exported it ran steps 3-6 to exit ${String(okExported?.status)}, and the candidate step 3 ` +
          'measured is byte-identical to that file',
      ),
      'reads that refused everything would turn ERT84 green and the tool useless, and a read that handed the ' +
        'candidate anything but the bytes it parsed would measure a different file from the one it checked',
    );

    // ERT86 — the plant: both reads made to pass everything, in a copy, which
    // is the tool as it was — the atlas read only at step 3's copy, the
    // `--exported` file only by step 4's `skinsDeclaredBy`.
    const latePlants: Array<[string, string]> = [
      ['const atlas = readBuildAtlas(opts.build);', 'const atlas = { pageNames: [] as string[] };'],
      ["if ('refusal' in got) return fail(got.refusal);", "if ('refusal' in got) exportedBytes = null; else"],
    ];
    const lateAnchors = latePlants.map(([anchor]) => ({ anchor, count: original.split(anchor).length - 1 }));
    const lateAnchored = lateAnchors.every((a) => a.count === 1);
    const latePlanted = join(root, 'planted-late', 'editor_roundtrip.ts');
    mkdirSync(dirname(latePlanted), { recursive: true });
    cpSync(join(ROOT, 'tools', 'editor_roundtrip'), join(dirname(latePlanted), 'editor_roundtrip'), { recursive: true });
    writeFileSync(latePlanted, latePlants.reduce((text, [anchor, plant]) => text.replace(anchor, plant), original));
    const latePlantVerdicts = lateAnchored
      ? lateBuilds.map(({ input, dir, extra }) => ({ input, why: lateReading(runLate(latePlanted, dir, extra), input.named(dir), input.says) }))
      : [];
    const lateMisread = latePlantVerdicts.filter(({ input, why }) => {
      if (input.plantBreaks === 'stack') return why === null || !why.startsWith('stack: ');
      if (input.plantBreaks === 'editor') return why !== 'the editor was started';
      return why === null || !why.startsWith('no refusal: ');
    });
    say(
      'ERT86_THE_LATE_READS_PLANTED_BACK_ARE_READ_AS_THE_EDITOR_STARTED_A_STACK_OR_NO_REFUSAL',
      lateAnchored && latePlantVerdicts.length === lateInputs.length && lateMisread.length === 0,
      !lateAnchored
        ? `the plant's anchors occur ${lateAnchors.map((a) => `${JSON.stringify(a.anchor)} ${a.count} time(s)`).join(', ')} in ` +
            'tools/editor_roundtrip.ts, not once each — nothing was planted'
        : latePlantVerdicts.map(({ input, why }) => `${input.label}: ${why ?? 'refused'}`).join('; ') +
            `${lateMisread.length === 0 ? '' : ` — misread: ${lateMisread.map((m) => m.input.label).join(', ')}`}`,
      "ERT84's reading is a predicate over the run, and one that has never seen the editor started, a stack or a " +
        'file measured to the end could be reading nothing',
    );

    // --- ERT87-89: which editor step 0 names on a pinned run — issue #1199 ----
    //
    // 🚨 Step 0 read the editor's version with a bare `--version`, while the
    // import and the export carried `-u <v>`. Measured 2026-10-07: on a launcher
    // whose default is 4.3.26, a trip pinned to 4.3.23 exported `"spine":
    // "4.3.23"` and step 0 printed `Spine 4.3.26 Professional`. The stub below
    // is that launcher's shape: `--version` names its DEFAULT unless `-u` picks
    // another, and an export declares whatever export file the version it was
    // started under is mapped to — so whether the line follows the pin, and
    // whether a disagreement with the export is caught, are both answerable with
    // no editor. Placeholder versions and a placeholder licence block throughout.
    //
    // ⭐ ERT89 plants the bare `--version` back into a copy and requires ERT87's
    // own reading to call the pinned run red by name. The copy is also pointed
    // at this checkout's `cli.ts`, a neutral rewrite: the copy sits outside
    // `tools/`, and the tool otherwise falls back to an INSTALLED `rigc` for
    // steps 3-6, which is not the program under test.
    const DEFAULT_V = '4.3.98';
    const PINNED_V = '4.3.97';
    const OTHER_V = '4.3.96';
    const pinRoot = join(root, 'pin');
    mkdirSync(pinRoot, { recursive: true });
    let pinRuns = 0;
    /**
     * A launcher stub. `exportsBy` maps the version the call was started under
     * to the `skeleton.spine` its export declares; a version absent from it
     * exports nothing.
     */
    const pinStub = (label: string, exportsBy: Record<string, string>): string => {
      const bundle = join(pinRoot, label, 'Spine.app');
      const editor = join(bundle, 'Contents', 'MacOS', 'Spine');
      const exportsDir = join(pinRoot, label, 'exports');
      mkdirSync(exportsDir, { recursive: true });
      for (const [startedAs, declares] of Object.entries(exportsBy)) {
        const skeleton = JSON.parse(readFileSync(okSkeleton, 'utf8')) as { skeleton: { spine?: string } };
        skeleton.skeleton.spine = declares;
        writeFileSync(join(exportsDir, `${startedAs}.json`), `${JSON.stringify(skeleton, null, 2)}\n`);
      }
      writeStubEditor(editor, join(pinRoot, `${label}-ran`), [], [
        `v='${DEFAULT_V}'`,
        'if [ "$1" = "-u" ]; then v="$2"; shift 2; fi',
        'if [ "$1" = "--version" ]; then',
        "  echo 'Spine Launcher 4.3.08 (macOS Apple Silicon)'",
        "  echo 'Esoteric Software LLC (C) 2013-2026 | http://esotericsoftware.com'",
        "  echo 'Mac OS X aarch64 99.9.9'",
        '  echo "Starting: Spine $v Professional"',
        '  echo "Spine $v Professional"',
        "  echo 'Licensed to:'",
        `  echo '${licensee}'`,
        `  echo '${licenseeMail}'`,
        "  echo 'Complete.'",
        '  exit 0',
        'fi',
        'if [ "$5" = "-r" ]; then : > "$4"; exit 0; fi',
        `if [ "$5" = "-e" ]; then cp '${exportsDir}/'"$v"'.json' "$4/skeleton.json" || exit 1; exit 0; fi`,
        'exit 1',
      ]);
      writeBundlePlist(bundle, 'Spine');
      return editor;
    };
    const pinTrip = (
      tool: string,
      editor: string,
      pinned: string | null,
    ): { status: number | null; stdout: string; stderr: string; log: string; step0: string[]; step2: string[] } => {
      const out = join(pinRoot, `out-${pinRuns++}`);
      const r = spawnSync(
        process.execPath,
        [tool, '--build', okBuild, '--out', out, '--editor', editor, ...(pinned === null ? [] : ['--editor-version', pinned])],
        { cwd: ROOT, encoding: 'utf8' },
      );
      const log = logOf(out);
      return {
        status: r.status,
        stdout: r.stdout,
        stderr: r.stderr,
        log,
        step0: reportBlock(r.stdout, '## 0 versions').map((l) => l.trim()),
        step2: reportBlock(r.stdout, '## 2 export').map((l) => l.trim()),
      };
    };
    const lineOf = (v: string): string => `Spine ${v} Professional`;
    const sourcePinned = (v: string): string => `(read from --version under -u ${v}, the pin every editor call of this trip carries)`;
    const sourceUnpinned = "(read from --version with no -u: the editor the launcher starts by default)";
    const agrees = (v: string, source: string): string => `the export declares skeleton.spine "${v}", the version step 0 read ${source}`;
    /**
     * ERT87's reading of a pinned run: null when step 0 names the pinned
     * version and says where it read it, step 2 says the export agrees, the run
     * is green and nothing of the licence block reached it — else the first
     * thing that is not, naming the version step 0 printed.
     */
    const pinnedReading = (r: ReturnType<typeof pinTrip>): string | null => {
      const versionLines = r.step0.filter((l) => /^Spine \d/.test(l));
      if (!r.step0.includes(`${lineOf(PINNED_V)}  ${sourcePinned(PINNED_V)}`)) {
        return `step 0 printed ${JSON.stringify(versionLines)} on a run pinned to ${PINNED_V}`;
      }
      if (!r.step2.includes(agrees(PINNED_V, sourcePinned(PINNED_V)))) {
        return `step 2 printed ${JSON.stringify(r.step2.slice(1))}, not the export's agreement with ${PINNED_V}`;
      }
      const leaks = [licensee, licenseeMail, 'Licensed to'].filter((t) => `${r.stdout}\n${r.stderr}\n${r.log}`.includes(t));
      if (leaks.length > 0) return `the licence block reached the run: ${JSON.stringify(leaks)}`;
      if (r.status !== 0) return `exit=${String(r.status)}: ${JSON.stringify(r.stderr.trim().split('\n').pop()?.slice(0, 120) ?? '')}`;
      return null;
    };
    const twoVersions = built.status === 0 ? pinStub('two-versions', { [DEFAULT_V]: DEFAULT_V, [PINNED_V]: PINNED_V }) : null;
    const pinnedRun = twoVersions === null ? null : pinTrip(tool, twoVersions, PINNED_V);
    const unpinnedRun = twoVersions === null ? null : pinTrip(tool, twoVersions, null);
    const pinnedWhy = pinnedRun === null ? `the build was refused (exit ${String(built.status)})` : pinnedReading(pinnedRun);
    const unpinnedProbes =
      unpinnedRun === null
        ? ['the unpinned run was not taken']
        : [
            ...(unpinnedRun.step0.includes(lineOf(DEFAULT_V)) ? [] : [`unpinned step 0 printed ${JSON.stringify(unpinnedRun.step0.filter((l) => /^Spine \d/.test(l)))}, not "${lineOf(DEFAULT_V)}" alone`]),
            ...(unpinnedRun.step2.includes(agrees(DEFAULT_V, sourceUnpinned)) ? [] : [`unpinned step 2 printed ${JSON.stringify(unpinnedRun.step2.slice(1))}`]),
            ...(unpinnedRun.status === 0 ? [] : [`unpinned exit=${String(unpinnedRun.status)}`]),
          ];
    say(
      'ERT87_A_PINNED_TRIP_NAMES_THE_EDITOR_ITS_PIN_STARTED_AND_THE_EXPORT_AGREES',
      pinnedWhy === null && unpinnedProbes.length === 0,
      `pinned to ${PINNED_V} on a launcher whose default is ${DEFAULT_V}: ${pinnedWhy ?? `step 0 "${lineOf(PINNED_V)}" with its source, the export agrees, exit 0`}; ` +
        `unpinned: ${unpinnedProbes.length === 0 ? `step 0 "${lineOf(DEFAULT_V)}" alone, as before #1199, the export agrees, exit 0` : unpinnedProbes.join('; ')}`,
      'the version line is the one place the report names the editor the trip ran on, and a bare `--version` names ' +
        "the launcher's default however the trip was pinned — measured: a 4.3.23 trip reported 4.3.26. The unpinned " +
        'half is the line as it always was, so the fix is held to moving only the pinned run',
    );

    // ERT88 — the instrument disagreeing with itself: `--version` under the pin
    // names it, and the export the same pin produced declares another version.
    // The sentence names both and the run is not green — and nothing ELSE is red,
    // so the exit is the disagreement's.
    const mismatched = built.status === 0 ? pinStub('mismatched', { [PINNED_V]: OTHER_V }) : null;
    const mismatch = mismatched === null ? null : pinTrip(tool, mismatched, PINNED_V);
    const disagreement =
      `FAIL  step 0 read the editor as ${PINNED_V} ${sourcePinned(PINNED_V)} and the export declares skeleton.spine ` +
      `"${OTHER_V}" — the version line names an editor this trip did not export on, which is a fault in the ` +
      'instrument rather than in the rig, so the trip is not green';
    const mismatchProbes =
      mismatch === null
        ? [`the build was refused (exit ${String(built.status)})`]
        : [
            ...(mismatch.step2.includes(disagreement) ? [] : [`step 2 printed ${JSON.stringify(mismatch.step2.slice(1))}`]),
            ...(mismatch.status === 1 ? [] : [`exit=${String(mismatch.status)}`]),
            ...(reportBlock(mismatch.stdout, '## 3 validate').some((l) => l.trim() === 'exit=0') ? [] : ['the gate on the export was not green, so the exit is not the disagreement\'s alone']),
            ...(mismatch.stdout.split('\n').filter((l) => l.trim().startsWith('FAIL')).length === 1 ? [] : ['a FAIL other than the disagreement was printed']),
            ...(logOf(join(pinRoot, `out-${pinRuns - 1}`)).includes(disagreement) ? [] : ['roundtrip.log does not carry the disagreement']),
          ];
    say(
      'ERT88_AN_EXPORT_DECLARING_ANOTHER_VERSION_THAN_STEP_0_READ_IS_A_NAMED_FAILURE_AND_THE_TRIP_IS_NOT_GREEN',
      mismatchProbes.length === 0,
      probeDetail(
        mismatchProbes.length === 0,
        mismatchProbes,
        `step 2 named ${PINNED_V} read under -u and "${OTHER_V}" declared by the export, the gate on the export was ` +
          'green, the disagreement is the run\'s only FAIL, and the run exited 1',
      ),
      'a version line the export contradicts names an instrument the trip did not use, and printing it on a green ' +
        'run is the defect #1199 found with a different cause — the export is what the trip measured, so it is the ' +
        'reading the line is held to',
    );

    // ERT89 — the plant: the bare `--version` back, in a copy. ERT87's reading
    // must call the pinned run red by naming the launcher's default.
    const pinPlants: Array<[string, string]> = [
      ["const ver = run(opts.editor, [...pin, '--version'], 60);", "const ver = run(opts.editor, ['--version'], 60);"],
      ["const local = join(import.meta.dir, '..', 'cli.ts');", `const local = ${JSON.stringify(join(ROOT, 'cli.ts'))};`],
    ];
    const pinAnchors = pinPlants.map(([anchor]) => ({ anchor, count: original.split(anchor).length - 1 }));
    const pinAnchored = pinAnchors.every((a) => a.count === 1);
    const pinPlanted = join(root, 'planted-pin', 'editor_roundtrip.ts');
    mkdirSync(dirname(pinPlanted), { recursive: true });
    cpSync(join(ROOT, 'tools', 'editor_roundtrip'), join(dirname(pinPlanted), 'editor_roundtrip'), { recursive: true });
    writeFileSync(pinPlanted, pinPlants.reduce((text, [anchor, plant]) => text.replace(anchor, plant), original));
    const plantedRun = pinAnchored && twoVersions !== null ? pinTrip(pinPlanted, twoVersions, PINNED_V) : null;
    const plantedWhy = plantedRun === null ? null : pinnedReading(plantedRun);
    const plantedNamesDefault = plantedWhy !== null && plantedWhy.includes(lineOf(DEFAULT_V));
    const plantedDisagrees =
      plantedRun !== null && plantedRun.step2.some((l) => l.startsWith(`FAIL  step 0 read the editor as ${DEFAULT_V} `)) && plantedRun.status === 1;
    say(
      'ERT89_THE_BARE_VERSION_CALL_PLANTED_BACK_NAMES_THE_LAUNCHERS_DEFAULT_AND_ERT87_READS_IT_RED',
      pinAnchored && plantedNamesDefault && plantedDisagrees,
      !pinAnchored
        ? `the plant's anchors occur ${pinAnchors.map((a) => `${JSON.stringify(a.anchor)} ${a.count} time(s)`).join(', ')} in ` +
            'tools/editor_roundtrip.ts, not once each — nothing was planted'
        : `planted: ERT87 reads ${plantedWhy === null ? 'GREEN' : `red — ${plantedWhy}`}; step 2 names the disagreement ` +
            `with ${DEFAULT_V} and exits 1 = ${plantedDisagrees}`,
      "ERT87's reading is a predicate over step 0, and one that has never seen the launcher's default printed on a " +
        'pinned run could be reading nothing — this is the defect itself, put back',
    );
  }
}
