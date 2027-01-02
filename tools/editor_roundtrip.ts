/**
 * The editor round trip, as a tool (issue #374).
 *
 * `build` → import into the Spine editor → export back to JSON → gate, `diff`,
 * `render` and `check` the export against the build it came from — the last two
 * **once per skin both files declare** (issue #571; see `skinBlocks`), with a
 * skin only one of them declares named as lost or added by the export and
 * rendered on neither side (issue #801; see `skinRoster`).
 *
 * Drives only the documented Spine CLI (https://esotericsoftware.com/spine-command-line-interface)
 * and requires a licensed editor unless `--exported <file>` is supplied to
 * exercise the measuring half alone. Refusals are gated by the `ERT` suite in
 * `selftest/suites/editor-roundtrip.ts`.
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { realDir, resolveWrittenPath } from '../src/written_path.ts';
import { addedConvexClipFailures } from './editor_roundtrip/clip_semantics.ts';
import {
  declaredSpineVersion, DEFAULT_TIMEOUT_S, EDITOR_DEFAULTS, editorVersion, NO_EDITOR_HINT,
  trialRefusal, trialSignalFromVersion, trialSignalsFromPath, versionAgreement, versionSource,
} from './editor_roundtrip/editor.ts';
import { editorSaid, type RigcCommand, rigcSaid, run, verdictLines } from './editor_roundtrip/exec.ts';
import { FieldError } from './editor_roundtrip/fields.ts';
import { readDiffReport, summarizeDiff } from './editor_roundtrip/reports.ts';
import {
  imagesProbeFault, readBuildAtlas, readBuildSkeleton, readSkeletonObject, skeletonFacts,
  shapeDiff,
} from './editor_roundtrip/skeleton.ts';
import {
  emitSkinRollup, measureSkin, skinBlocks, skinRoster,
} from './editor_roundtrip/skins.ts';

export { EDITOR_DEFAULTS, versionAgreement } from './editor_roundtrip/editor.ts';
export { diffSummaryLines } from './editor_roundtrip/reports.ts';
export { shapeDiff, shapeOf, skinsDeclaredBy, type Shape } from './editor_roundtrip/skeleton.ts';
export { skinBlocks, skinRoster, type BlockVerdict, type SkinBlock } from './editor_roundtrip/skins.ts';

const ATLAS_PAGE_EXTENSIONS = ['.png', '.jpg', '.jpeg'];

interface Options {
  build: string;
  out: string;
  name: string;
  editor: string;
  editorVersion: string | null;
  fps: number;
  timeoutS: number;
  /** Measure an export the editor already made, instead of making one. */
  exported: string | null;
}

function usage(): never {
  console.error(
    [
      'usage: bun tools/editor_roundtrip.ts --build <dir> [flags]',
      '',
      '  --build <dir>        a rigc build directory (skeleton.json + atlas + pages)   REQUIRED',
      '  --out <dir>          where the round trip writes            (default <build>/../roundtrip)',
      '  --name <name>        skeleton name given to the import      (default the build dir\'s name)',
      `  --editor <path>      the Spine editor executable            (default ${EDITOR_DEFAULTS[process.platform] ?? '(unknown for this platform)'})`,
      '  --editor-version <v> pin the editor with -u, e.g. 4.3.xx    (default: let the editor choose)',
      '  --fps <n>            render rate for the check              (default 12)',
      '  --timeout <s>        bound on each editor call              (default 600)',
      '  --exported <file>    measure an export the editor ALREADY made and skip steps 1-2.',
      '                       Not a bypass: the editor still produced the file, and every',
      '                       measurement below still runs. It exists so the measuring half',
      '                       can be exercised on a machine with no editor installed.',
      '',
      'Step 5 renders and checks once per skin BOTH files declare; a skin only one of them',
      'declares is a FAIL naming it as lost (or added) by the export, and is rendered on',
      'neither side.',
      '',
      'Requires a licensed Spine editor on this machine. It drives the documented command',
      'line only, and refuses by name when the editor is not there.',
    ].join('\n'),
  );
  process.exit(2);
}

function parseArgs(argv: string[]): Options {
  const flags = new Map<string, string>();
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) usage();
    const key = a.slice(2);
    const value = argv[++i];
    if (value === undefined || value.startsWith('--')) {
      console.error(`rigc editor_roundtrip: --${key} needs a value`);
      process.exit(2);
    }
    flags.set(key, value);
  }
  const build = flags.get('build');
  if (build === undefined) usage();
  const known = new Set(['build', 'out', 'name', 'editor', 'editor-version', 'fps', 'timeout', 'exported']);
  for (const key of flags.keys()) {
    if (!known.has(key)) {
      console.error(`rigc editor_roundtrip: unknown flag --${key}`);
      process.exit(2);
    }
  }
  const fps = numberFlag(flags, 'fps', 12);
  const timeoutS = numberFlag(flags, 'timeout', DEFAULT_TIMEOUT_S);
  const buildDir = resolve(build);
  return {
    build: buildDir,
    out: resolve(flags.get('out') ?? join(buildDir, '..', 'roundtrip')),
    name: flags.get('name') ?? basename(buildDir),
    editor: flags.get('editor') ?? EDITOR_DEFAULTS[process.platform] ?? '',
    editorVersion: flags.get('editor-version') ?? null,
    fps,
    timeoutS,
    exported: flags.get('exported') === undefined ? null : resolve(flags.get('exported')!),
  };
}

function numberFlag(flags: ReadonlyMap<string, string>, name: 'fps' | 'timeout', fallback: number): number {
  const raw = flags.get(name);
  if (raw === undefined) return fallback;
  const value = Number(raw);
  const timeoutMs = value * 1000;
  if (!Number.isFinite(value) || value <= 0 || (name === 'timeout' && (timeoutMs < 1 || timeoutMs > 2_147_483_647))) {
    const required = name === 'timeout' ? 'a finite timeout from 0.001 to 2147483.647 seconds' : 'a finite positive number';
    console.error(`rigc editor_roundtrip: --${name} needs ${required}, got ${JSON.stringify(raw)}`);
    process.exit(2);
  }
  return value;
}

function rigcCommand(): RigcCommand {
  const local = join(import.meta.dir, '..', 'cli.ts');
  if (existsSync(local)) return { cmd: process.execPath, prefix: [local], how: `${process.execPath} ${local}` };
  return { cmd: 'rigc', prefix: [], how: 'rigc (installed)' };
}

/** Clearing the output tree must leave the inputs (and declared images dir) intact. */
function outputConflict(opts: Options, imagesDir: string | null = null): string | null {
  if (!existsSync(opts.out)) return null;
  const contains = (dir: string, input: string): boolean => {
    const path = relative(dir, input);
    return !isAbsolute(path) && path !== '..' && !path.startsWith(`..${sep}`);
  };
  const output = realDir(opts.out);
  const inputs: Array<[string, string]> = [
    ['--build', opts.build],
    opts.exported === null ? ['--editor', opts.editor] : ['--exported', opts.exported],
  ];
  if (imagesDir !== null) inputs.push(['skeleton.images', imagesDir]);
  for (const [flag, input] of inputs) {
    if (existsSync(input) && (contains(opts.out, input) || contains(output, realDir(input)))) {
      return `clearing --out ${opts.out} would remove ${flag} ${input}. Choose an output directory separate from the inputs.`;
    }
  }
  return null;
}

function isStageableBuildEntry(name: string): boolean {
  const lower = name.toLowerCase();
  return lower.endsWith('.atlas') || ATLAS_PAGE_EXTENSIONS.some((ext) => lower.endsWith(ext));
}

async function main(): Promise<void> {
  const opts = parseArgs(process.argv.slice(2));
  const rigc = rigcCommand();

  const source = join(opts.build, 'skeleton.json');
  let editorSource = source;
  const log: string[] = [];
  const emit = (line: string): void => {
    console.log(line);
    log.push(line);
  };
  const logPath = join(opts.out, 'roundtrip.log');
  const keepLog = (): void => {
    if (log.length === 0) return;
    try {
      mkdirSync(opts.out, { recursive: true });
      writeFileSync(logPath, `${log.join('\n')}\n`);
    } catch {
      // A log this cannot write is not worth failing a refusal over; the same
      // lines already went to stdout.
    }
  };
  const fail = (message: string): never => {
    const line = `rigc editor_roundtrip: ${message}`;
    if (log.length > 0) log.push(line);
    keepLog();
    console.error(line);
    process.exit(1);
  };

  if (!existsSync(source)) fail(`no skeleton.json in the build directory ${opts.build}`);
  const read = readBuildSkeleton(source);
  if ('refusal' in read) return fail(read.refusal);
  const probeFault = imagesProbeFault(read.skeleton);
  if (probeFault !== null) {
    fail(
      `the build's skeleton.json at ${source} is an object, but ${probeFault} — one of the fields read before ` +
        "step 1 to check that every image the editor's import will look for is there. A skeleton `rigc build` " +
        'wrote never carries that; rebuild the directory with `rigc build … --copy-images`.',
    );
  }

  let declaredImagesDir: string | null = null;
  {
    interface ImagesProbe {
      skeleton?: { images?: string };
      skins?: Array<{ attachments?: Record<string, Record<string, { type?: string; name?: string; path?: string }>> }>;
    }
    const probe = read.skeleton as ImagesProbe;
    const declared = probe.skeleton?.images;
    if (declared !== undefined && declared !== '') {
      const imagesDir = resolveWrittenPath(opts.build, declared);
      declaredImagesDir = imagesDir;
      if (!isAbsolute(declared)) editorSource = resolveWrittenPath(opts.build, 'skeleton.json');
      const wanted = new Set<string>();
      for (const skin of probe.skins ?? []) {
        for (const slot of Object.values(skin.attachments ?? {})) {
          for (const [placeholder, att] of Object.entries(slot)) {
            if (att.type !== undefined && att.type !== 'region' && att.type !== 'mesh') continue;
            const target = typeof att.path === 'string' && att.path !== ''
              ? att.path
              : typeof att.name === 'string' && att.name !== ''
                ? att.name
                : placeholder;
            wanted.add(target);
          }
        }
      }
      if (!existsSync(imagesDir)) {
        fail(
          `the build's skeleton.images is "${declared}", which resolves to ${imagesDir} — and there is no ` +
            'directory there. The editor finds a JSON import\'s art by that path and never by the atlas, so the ' +
            'import would produce a skeleton with no pixels and every measurement after it would be of nothing. ' +
            'A `--pack` build is a runtime artifact: its pages are in --out and its `images` names the loose parts ' +
            'it was packed from, so it round-trips only while those parts are where they were at build time. ' +
            'Rebuild with `--copy-images` (which puts the parts beside the skeleton), or put that directory back.',
        );
      }
      const missing = [...wanted]
        .sort()
        .filter((name) => !ATLAS_PAGE_EXTENSIONS.some((ext) => existsSync(join(imagesDir, `${name}${ext}`))));
      if (missing.length > 0) {
        fail(
          `the build's skeleton.images is "${declared}" (${imagesDir}) and ${missing.length} of ${wanted.size} ` +
            `attachment image(s) are not under it — the first is "${missing[0]}". The editor resolves each ` +
            'attachment by name against that directory and never through the atlas, so those attachments would ' +
            'import with no pixels. If this is a `--pack` build, its one packed page is in --out and its parts are ' +
            'not: rebuild with `--copy-images`, which is the shape whose art travels with the skeleton.',
        );
      }
    }
  }

  const atlas = readBuildAtlas(opts.build);
  if ('refusal' in atlas) return fail(atlas.refusal);
  const wandering = atlas.pageNames.filter((n) => n.includes('/'));
  if (wandering.length > 0) {
    fail(
      `the build's atlas names its pages by path, not by filename — the first is "${wandering[0]}". ` +
        'The round trip copies the atlas beside the export, at a different depth, so every one of those ' +
        `${wandering.length} page name(s) would resolve to nothing and A17 would blame the editor for it. ` +
        'Rebuild with `--copy-images`, which puts the pages beside the skeleton and names them plainly.',
    );
  }

  let exportedBytes: Buffer | null = null;
  let exportedSkeleton: Record<string, unknown> | null = null;
  if (opts.exported !== null) {
    if (!existsSync(opts.exported)) fail(`no such export: ${opts.exported}`);
    const got = readSkeletonObject(
      opts.exported,
      'the --exported file',
      'Steps 3-6 measure that file as the editor\'s JSON export of this build, so it has to be one skeleton JSON ' +
        'object — `skeleton`, `bones`, `slots`, … — which is what the editor\'s `-e json` export writes.',
    );
    if ('refusal' in got) return fail(got.refusal);
    exportedBytes = got.bytes;
    exportedSkeleton = got.skeleton;
  }

  const conflict = outputConflict(opts, declaredImagesDir);
  if (conflict) return fail(conflict);
  rmSync(opts.out, { recursive: true, force: true });
  mkdirSync(join(opts.out, 'export'), { recursive: true });
  mkdirSync(join(opts.out, 'export-cand'), { recursive: true });

  emit('## 0 versions');
  emit(`  rigc     ${rigc.how}`);
  const rigcVer = run(rigc.cmd, [...rigc.prefix, '--version'], 60);
  emit(`  ${rigcVer.stdout.trim()}`);
  if (rigcVer.status !== 0 || rigcVer.timedOut) {
    for (const line of rigcSaid('rigc --version', rigcVer)) emit(line);
  }

  let exportedJson: string;
  let editorRead: string | null = null;
  let versionDisagrees = false;
  if (opts.exported !== null) {
    exportedJson = opts.exported;
    emit(`  editor   NOT RUN — measuring an export the editor already made: ${opts.exported}`);
    emit('');
    emit('## 1-2 import / export  SKIPPED (--exported)');
  } else {
    if (opts.editor === '' || !existsSync(opts.editor)) {
      fail(
        `Spine editor not found at ${opts.editor || '(no default known for platform ' + process.platform + ')'}. ` +
          'This tool round-trips through a LICENSED Spine editor and has nothing to measure without one. ' +
          NO_EDITOR_HINT,
      );
    }
    const named = trialSignalsFromPath(opts.editor);
    if (named.length > 0) fail(trialRefusal(opts.editor, named));

    const pin = opts.editorVersion === null ? [] : ['-u', opts.editorVersion];
    const ver = run(opts.editor, [...pin, '--version'], 60);
    emit(`  editor   ${opts.editor}`);
    const stated = editorVersion(`${ver.stdout}\n${ver.stderr}`);
    editorRead = stated.version;
    emit(`           ${stated.line}${opts.editorVersion === null ? '' : `  (${versionSource(opts.editorVersion)})`}`);
    const introduced = trialSignalFromVersion(`${ver.stdout}\n${ver.stderr}`);
    if (introduced !== null) fail(trialRefusal(opts.editor, [introduced]));

    emit('');
    emit('## 1 import  (json -> project)');
    const project = join(opts.out, `${opts.name}.spine`);
    const imported = run(opts.editor, [...pin, '-i', editorSource, '-o', project, '-r', opts.name], opts.timeoutS);
    emit(`  exit=${imported.status}${imported.timedOut ? `  TIMED OUT after ${opts.timeoutS}s` : ''}`);
    const importWrong = imported.status !== 0 || imported.timedOut || !existsSync(project);
    if (importWrong) for (const line of editorSaid(imported)) emit(line);
    if (imported.timedOut) fail(`the editor did not return within ${opts.timeoutS}s on import — that is a hang, not a result`);
    if (!existsSync(project)) {
      fail(`the editor wrote no project file; the import did not happen — what it printed is above and in ${logPath}`);
    }

    emit('');
    emit('## 2 export  (project -> json, default settings)');
    const exported = run(opts.editor, [...pin, '-i', project, '-o', join(opts.out, 'export'), '-e', 'json'], opts.timeoutS);
    emit(`  exit=${exported.status}${exported.timedOut ? `  TIMED OUT after ${opts.timeoutS}s` : ''}`);
    const exportDir = join(opts.out, 'export');
    const written = existsSync(exportDir)
      ? readdirSync(exportDir).filter((f) => f.endsWith('.json')).sort()
      : [];
    if (exported.status !== 0 || exported.timedOut || written.length !== 1) {
      for (const line of editorSaid(exported)) emit(line);
    }
    if (exported.timedOut) fail(`the editor did not return within ${opts.timeoutS}s on export — that is a hang, not a result`);
    if (written.length === 0) {
      fail(
        'the editor wrote no json; stopping before the re-gate rather than measuring nothing — what it printed ' +
          `is above and in ${logPath}`,
      );
    }
    if (written.length > 1) {
      fail(
        `the editor wrote ${written.length} json files (${written.join(', ')}) instead of one; refusing to pick one silently`,
      );
    }
    exportedJson = join(exportDir, written[0]);
    const editorOut = readSkeletonObject(
      exportedJson,
      "the editor's JSON export",
      'Steps 3-6 need one skeleton JSON object to measure.',
    );
    if ('refusal' in editorOut) return fail(editorOut.refusal);
    exportedBytes = editorOut.bytes;
    exportedSkeleton = editorOut.skeleton;
    const agreement = versionAgreement(editorRead, opts.editorVersion, declaredSpineVersion(exportedSkeleton));
    emit(agreement.line);
    versionDisagrees = agreement.fail;
  }

  const cand = join(opts.out, 'export-cand');
  if (exportedBytes !== null) writeFileSync(join(cand, 'skeleton.json'), exportedBytes);
  else copyFileSync(exportedJson, join(cand, 'skeleton.json'));
  for (const f of readdirSync(opts.build).sort()) {
    if (!isStageableBuildEntry(f)) continue;
    const srcPath = join(opts.build, f);
    if (statSync(srcPath).isFile()) copyFileSync(srcPath, join(cand, f));
  }

  emit('');
  emit('## 3 validate --profile spine  (the export)');
  const gate = run(rigc.cmd, [...rigc.prefix, 'validate', cand, '--profile', 'spine'], 600);
  emit(`  exit=${gate.status}${gate.timedOut ? '  TIMED OUT' : ''}`);
  if (gate.status !== 0 || gate.timedOut) for (const line of rigcSaid('validate', gate)) emit(line);
  for (const line of verdictLines(gate.stdout)) emit(`  ${line}`);

  emit('');
  emit('## 4 diff  (export against the build)');
  const diffJson = join(opts.out, 'diff.json');
  const candidateSkeleton = join(cand, 'skeleton.json');
  const diff = run(rigc.cmd, [...rigc.prefix, 'diff', candidateSkeleton, source, '--json', diffJson], 600);
  emit(`  exit=${diff.status}${diff.timedOut ? '  TIMED OUT' : ''}`);
  for (const line of verdictLines(diff.stdout)) emit(`  ${line}`);
  const diffReport = readDiffReport(diffJson);
  const diffRan = diff.status === 0 && !diff.timedOut;
  if (!diffRan) for (const line of rigcSaid('diff', diff)) emit(line);
  for (const line of summarizeDiff(diffReport)) emit(`  ${line}`);
  const diffMeasured = diffReport.data !== null && diffReport.data.sections.length > 0;
  if (diffRan && !diffMeasured) emit('  FAIL  no diff measures were read for this trip');

  let before: ReturnType<typeof skeletonFacts>;
  let after: ReturnType<typeof skeletonFacts>;
  try {
    before = skeletonFacts(read.skeleton, source);
    // Keep the figures on the bytes staged for the gate (fallback kept for ERT86's late-read plant).
    const candidate = exportedSkeleton ?? (JSON.parse(readFileSync(candidateSkeleton, 'utf8')) as Record<string, unknown>);
    after = skeletonFacts(candidate, candidateSkeleton);
  } catch (error) {
    if (error instanceof FieldError) return fail(error.message);
    throw error;
  }

  let clipFailures: string[];
  try {
    clipFailures = gate.status === 0 && !gate.timedOut && exportedSkeleton != null
      ? await addedConvexClipFailures(read.skeleton, exportedSkeleton, source, opts.build)
      : [];
  } catch (error) {
    return fail(`could not measure clipping setup geometry: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (clipFailures.length > 0) {
    emit('');
    emit('## 4.1 clipping semantics');
    for (const line of clipFailures) emit(line);
  }

  const roster = skinRoster(before.skins, after.skins);
  const measure = diffReport.data?.sections.find(({ id }) => id === 'attachments.skins');
  const skinsFigure = measure === undefined
    ? '(no `attachments.skins` measure in the diff report)'
    : `${measure.matched}/${measure.total} (${measure.ratio.toFixed(3)})`;
  for (const [side, lost] of [
    ['lost by the export: the build declares it and the export does not', roster.lostByExport],
    ['added by the export: the export declares it and the build does not', roster.addedByExport],
  ] as const) {
    for (const skin of lost) {
      emit(
        `  FAIL  skin ${JSON.stringify(skin)} is ${side} (diff attachments.skins ${skinsFigure}) — it is rendered ` +
          'on neither side, because a render of a skin one file does not have measures nothing',
      );
    }
  }
  const rosterClean = roster.lostByExport.length === 0 && roster.addedByExport.length === 0;
  const blocks = roster.both.length > 0 || rosterClean ? skinBlocks(roster.both, opts.out, opts.fps) : [];
  const checks = blocks.map((block) => measureSkin(block, opts.build, opts.fps, cand, rigc, emit));
  emitSkinRollup(checks, emit);
  const checksClean = checks.every((c) => c.verdict === 'not measured' || (c.verdict === 'measured' && c.status === 0));

  emit('');
  emit('## 6 what the editor rewrote');
  const rows = shapeDiff(before.shape, after.shape);
  if (rows.length === 0) emit('  nothing at this resolution: same version, counts, animations and timeline kinds');
  for (const row of rows) emit(`  ${row}`);

  emit('');
  emit(`log: ${logPath}`);
  keepLog();
  process.exit(
    gate.status === 0 && !gate.timedOut && diffRan && diffMeasured && checksClean && rosterClean && !versionDisagrees && clipFailures.length === 0
      ? 0
      : 1,
  );
}

if (import.meta.main) await main();
