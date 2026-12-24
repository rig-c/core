import { BUILD_REPORT_SPEC } from '../../src/assertions/report.ts';
import { ROOT } from '../support/root.ts';
import {
  mkdtempSync,
  existsSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
  copyFileSync,
  rmSync,
  cpSync,
  readdirSync,
  symlinkSync,
  realpathSync,
  statSync,
  lstatSync,
  readlinkSync,
  openSync,
  closeSync,
} from 'node:fs';
import { join, isAbsolute, relative, sep, resolve, basename, dirname } from 'node:path';
import { harnessTemp } from '../support/harness-temp.ts';
import { spawnSync } from 'node:child_process';
import { probeDetail, reportCase, firstFew } from '../support/report.ts';
import { writeProbeRig, writeProbePng } from '../support/probe-rig.ts';
import { writeTypedPng } from '../support/typed-png-probes.ts';
import { STATIC_MOTION } from '../support/static-motion.ts';
import { A19, stagelessOptionsFor } from '../support/loose-packed-probes.ts';
import { createHash } from 'node:crypto';
import {
  RUN_STAMP_FILE,
  RENDER_RUN_FILE,
  filesWrittenUnder,
  isRenderRunRecord,
  RENDER_RUN_TEMP_FILE,
  LINK_RULE,
  linkRuleFor,
} from '../../src/cli/run_stamp.ts';
import { absentTree, runEntryIn } from '../support/entry-probes.ts';
import { filesUnder as renderHashedFiles } from '../../tools/render_hashes.ts';
import { MODEL_DOCUMENT_FILE } from '../../src/model.ts';
import { bytesApart, buildBytes } from '../support/build-byte-probes.ts';
import { parseAtlasText, type ParsedAtlas, pageFootprint } from '../../src/atlas.ts';
import ts from 'typescript-api';
import { entryCommands, COMMANDS } from '../../src/cli/shared.ts';
import { isDeepStrictEqual } from 'node:util';
import { runCli } from '../support/run-cli.ts';
import { assertionCountForProfile, ASSERTION_NAMES, validate as validateOverSpine } from '../../src/validate.ts';
import { ASSERTION_KIND, kindRunsUnder, type AssertionProfile } from '../../src/assertions/kinds.ts';
import { validateModel } from '../../src/assertions/model/index.ts';
import {
  type ContourBuild,
  buildContourRig,
  CONTOUR_ATTACHMENT,
  fanMeshAttachment,
  FAN_ART_R,
  FAN_SIZE,
  discArt,
  CONTOUR_MOTION,
} from '../support/contour-probes.ts';
import { raisedBy } from '../support/plant-faults.ts';
import { corpusExports } from '../support/corpus-exports.ts';
import { INGEST_CORPUS_ROOT } from '../support/corpus-root.ts';
import { turnedPack, writeOpaqueProbeArt } from '../support/packer-probe-art.ts';
import { floorProbes } from '../support/floor-probes.ts';
import { packWithFirstPageReplaced, minimalWebp } from '../support/atlas-fixture-probes.ts';
import { OVERLAY, ARTICULATED, type Options, optsForFixture } from '../support/legacy-fixtures.ts';
import { readPngInfo } from '../../src/png.ts';
import { halvedMeshPacks, explainHalvedMesh } from '../support/halved-mesh-probes.ts';
import { buildRootIn } from '../support/omission-builds.ts';
import { compile } from '../../src/compile.ts';
import { stageFieldsOf } from '../support/skeleton-probes.ts';
import { trackedFiles } from '../support/tracked-paths.ts';
import { packageNameOf } from '../support/package-paths.ts';
import { type FramesSidecar, FRAMES_SIDECAR, BACKGROUND, atlasPageNames } from '../../src/render.ts';
import { Plate, readPlate } from '../../tools/plate.ts';
import { buildIdentityExample, renderOwnFrames, IDENTITY_FPS } from '../support/check-identity-probes.ts';
import { SLIDE_MOTION } from '../support/slide-probe-motion.ts';
import { packageVersion } from '../support/package-version.ts';
import { PLAYER_SCRIPT_URL, type PreviewGate, buildPreview } from '../../src/preview.ts';
import { MANIFEST_ELEMENT_ID } from '../../src/ballot.ts';
import { emptyArgumentRefusal, spawnKeepsEmptyArguments, bunFloorRefusal } from '../../src/cli/core_commands.ts';

/** The report's `meshes` block, from its heading to the next blank line — where every figure off a texel lands. */
function meshesBlock(stdout: string): string {
  const at = stdout.indexOf('\nmeshes\n');
  if (at < 0) return '';
  const end = stdout.indexOf('\n\n', at + 1);
  return stdout.slice(at + 1, end < 0 ? undefined : end);
}

/** A build's report as its printed lines state it, read off the lines alone — the reader `BR` holds the document to, written without the serialiser. */
interface ReportStatedByLines {
  gates: Array<{
    atlas: 'compiled' | 'packed';
    passed: string[];
    skipped: Array<{ code: string; reason: string }>;
    failures: Array<{ code: string; detail: string }>;
    summary: { assertions: number; measured: number; passed: number; failed: number; skipped: number; notInProfile: number; profile: string } | null;
    stats: Array<[string, string]>;
    here: { modelSide: number; restated: number; notRun: string[] } | null;
  }>;
  pack: Array<{ page: string; width: number; height: number; regions: number; coveredPct: number; padding: number; pageEdges: 'pot' | 'free'; packShape: string }>;
}

/**
 * Every field the sentences state, read the way a dependant reads them: a gate
 * opens on its `profile` line (`packed` when the line before it is the packed
 * gate's heading), its rows are the `PASS`, `SKIP` and `FAIL` lines, its
 * summary the `N assertions:` line and its stats the `k=v` line after it, the
 * core entry's `here:` line its `here`, and every `pack:` line a pack entry.
 */
function reportStatedByLines(stdout: string): ReportStatedByLines {
  const out: ReportStatedByLines = { gates: [], pack: [] };
  const lines = stdout.split('\n');
  let afterSummary = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const gate = out.gates[out.gates.length - 1];
    if (/^ {2}\.\. {4}profile \S+ — /.test(line)) {
      out.gates.push({ atlas: lines[i - 1] === '  ..    validate (packed atlas, pages on disk)' ? 'packed' : 'compiled', passed: [], skipped: [], failures: [], summary: null, stats: [], here: null });
      afterSummary = false;
      continue;
    }
    const pass = /^ {2}PASS {2}([A-Z0-9_]+)$/.exec(line);
    const skip = /^ {2}SKIP {2}([A-Z0-9_]+): (.*)$/.exec(line);
    // A FAIL line ends with the pointer to its rule's row (issue #1397), and the document's `detail` stops before it:
    // read the line only when the pointer names the line's own rule, so a line without one is no FAIL row at all here.
    const fail = /^ {2}FAIL {2}([A-Z0-9_]+): (.*) \(see rigc guide \1\)$/.exec(line);
    const summary = /^ {2}\.\. {4}(\d+) assertions: (\d+) measured \((\d+) passed, (\d+) failed\), (\d+) skipped, (\d+) not in profile "([^"]+)"$/.exec(line);
    const here = /^ {2}\.\. {4}here: (\d+) rule\(s\) on the model side over the document, (\d+) of the round trip's own restated over the emitted text; not run: (.*?) — /.exec(line);
    const pack = /^ {2}\.\. {4}pack: (\S+) (\d+)x(\d+), (\d+) region\(s\), (\d+(?:\.\d+)?)% covered, padding (\d+)(, page edges free)?, shape (\S+)$/.exec(line);
    if (gate !== undefined && pass !== null) gate.passed.push(pass[1]);
    else if (gate !== undefined && skip !== null) gate.skipped.push({ code: skip[1], reason: skip[2] });
    else if (gate !== undefined && fail !== null) gate.failures.push({ code: fail[1], detail: fail[2] });
    else if (gate !== undefined && summary !== null) {
      const n = summary.slice(1, 7).map(Number);
      gate.summary = { assertions: n[0], measured: n[1], passed: n[2], failed: n[3], skipped: n[4], notInProfile: n[5], profile: summary[7] };
      afterSummary = true;
      continue;
    } else if (gate !== undefined && afterSummary && /^ {2}\.\. {4}\S[^\s=]*=\S*(?: \S[^\s=]*=\S*)*$/.test(line)) {
      gate.stats = line
        .slice('  ..    '.length)
        .split(' ')
        .map((kv): [string, string] => [kv.slice(0, kv.indexOf('=')), kv.slice(kv.indexOf('=') + 1)]);
    } else if (gate !== undefined && here !== null) gate.here = { modelSide: Number(here[1]), restated: Number(here[2]), notRun: here[3] === 'none' ? [] : here[3].split(', ') };
    else if (pack !== null) {
      out.pack.push({
        page: pack[1],
        width: Number(pack[2]),
        height: Number(pack[3]),
        regions: Number(pack[4]),
        coveredPct: Number(pack[5]),
        padding: Number(pack[6]),
        pageEdges: pack[7] === undefined ? 'pot' : 'free',
        packShape: pack[8],
      });
    }
    afterSummary = false;
  }
  return out;
}

/** The first place two JSON values differ, as a path and both values — `null` when they are equal. */
function firstJsonDifference(a: unknown, b: unknown, at = '$'): string | null {
  if (Array.isArray(a) && Array.isArray(b)) {
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
      if (i >= a.length || i >= b.length) return `${at} has ${a.length} entr(ies) in the document and ${b.length} on the lines`;
      const d = firstJsonDifference(a[i], b[i], `${at}[${i}]`);
      if (d !== null) return d;
    }
    return null;
  }
  if (typeof a === 'object' && a !== null && typeof b === 'object' && b !== null && !Array.isArray(a) && !Array.isArray(b)) {
    const ka = Object.keys(a);
    const kb = Object.keys(b);
    if (ka.join(',') !== kb.join(',')) return `${at} has keys [${ka.join(', ')}] in the document and [${kb.join(', ')}] on the lines`;
    for (const k of ka) {
      const d = firstJsonDifference((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], `${at}.${k}`);
      if (d !== null) return d;
    }
    return null;
  }
  return a === b ? null : `${at} is ${JSON.stringify(a)} in the document and ${JSON.stringify(b)} on the lines`;
}

/**
 * Where a report document and the lines its build printed disagree: the
 * document with its stats spelled as the line spells them (`k=v`, in order)
 * set against `reportStatedByLines`, and its `spec`, `command` and `supplier`
 * against what the run was. Empty when every field the sentences state is the
 * document's and the document states nothing else of a gate or a pack line.
 */
function reportAgainstLines(docText: string, stdout: string, command: 'build' | 'repack', supplier: 'round-trip' | 'model'): string[] {
  let doc: { spec?: unknown; command?: unknown; supplier?: unknown; gates?: Array<Record<string, unknown>>; pack?: unknown };
  try {
    doc = JSON.parse(docText) as typeof doc;
  } catch (err) {
    return [`the document does not parse: ${(err as Error).message}`];
  }
  const problems: string[] = [];
  if (doc.spec !== BUILD_REPORT_SPEC) problems.push(`spec is ${JSON.stringify(doc.spec)}, not ${JSON.stringify(BUILD_REPORT_SPEC)}`);
  if (doc.command !== command) problems.push(`command is ${JSON.stringify(doc.command)}, not ${JSON.stringify(command)}`);
  if (doc.supplier !== supplier) problems.push(`supplier is ${JSON.stringify(doc.supplier)}, not ${JSON.stringify(supplier)}`);
  const lines = reportStatedByLines(stdout);
  const gates = (doc.gates ?? []).map((g) => ({ ...g, stats: Object.entries((g.stats ?? {}) as Record<string, unknown>).map(([k, v]) => [k, String(v)]) }));
  const gateDiff = firstJsonDifference(gates, lines.gates, '$.gates');
  if (gateDiff !== null) problems.push(gateDiff);
  const packDiff = firstJsonDifference(doc.pack, lines.pack.length === 0 ? null : lines.pack, '$.pack');
  if (packDiff !== null) problems.push(packDiff);
  return problems;
}

/**
 * The census (issue #1213, step 1): every key the document may carry, by path,
 * with the type it has — each one a field a dependant reads off the printed
 * sentences today or a figure the summary line states. `*` is any key of a
 * map; `[]` an array's members. An object in the document whose keys are not
 * exactly its census children is named, so a field added without a census row
 * — or a census row the serialiser stopped writing — is red here.
 */
const BUILD_REPORT_CENSUS: Readonly<Record<string, string>> = {
  '$': 'object',
  '$.spec': 'string',
  '$.command': 'string',
  '$.supplier': 'string',
  '$.gates': 'array',
  '$.gates[]': 'object',
  '$.gates[].atlas': 'string',
  '$.gates[].passed': 'array',
  '$.gates[].passed[]': 'string',
  '$.gates[].skipped': 'array',
  '$.gates[].skipped[]': 'object',
  '$.gates[].skipped[].code': 'string',
  '$.gates[].skipped[].reason': 'string',
  '$.gates[].failures': 'array',
  '$.gates[].failures[]': 'object',
  '$.gates[].failures[].code': 'string',
  '$.gates[].failures[].detail': 'string',
  '$.gates[].summary': 'object',
  '$.gates[].summary.assertions': 'number',
  '$.gates[].summary.measured': 'number',
  '$.gates[].summary.passed': 'number',
  '$.gates[].summary.failed': 'number',
  '$.gates[].summary.skipped': 'number',
  '$.gates[].summary.notInProfile': 'number',
  '$.gates[].summary.profile': 'string',
  '$.gates[].stats': 'object',
  '$.gates[].stats.*': 'number|string',
  '$.gates[].here': 'object|null',
  '$.gates[].here.modelSide': 'number',
  '$.gates[].here.restated': 'number',
  '$.gates[].here.notRun': 'array',
  '$.gates[].here.notRun[]': 'string',
  '$.pack': 'array|null',
  '$.pack[]': 'object',
  '$.pack[].page': 'string',
  '$.pack[].width': 'number',
  '$.pack[].height': 'number',
  '$.pack[].regions': 'number',
  '$.pack[].coveredPct': 'number',
  '$.pack[].padding': 'number',
  '$.pack[].pageEdges': 'string',
  '$.pack[].packShape': 'string',
};

/** Every place a parsed document leaves the census: a key with no row, a row's key missing, a value of another type. */
function censusProblems(value: unknown, at = '$'): string[] {
  const kind = value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value;
  const row = BUILD_REPORT_CENSUS[at];
  if (row === undefined) return [`${at}: no census row — a field nobody was observed reading`];
  if (!row.split('|').includes(kind)) return [`${at} is ${kind}; the census states ${row}`];
  if (kind === 'array') return (value as unknown[]).flatMap((v) => censusProblems(v, `${at}[]`));
  if (kind !== 'object') return [];
  const record = value as Record<string, unknown>;
  if (BUILD_REPORT_CENSUS[`${at}.*`] !== undefined) return Object.values(record).flatMap((v) => censusProblems(v, `${at}.*`));
  const children = Object.keys(BUILD_REPORT_CENSUS).filter((p) => p.startsWith(`${at}.`) && !p.slice(at.length + 1).includes('.') && !p.slice(at.length + 1).includes('['));
  const named = children.map((p) => p.slice(at.length + 1));
  return [
    ...named.filter((k) => !(k in record)).map((k) => `${at}.${k}: in the census, absent from the document`),
    ...Object.keys(record).flatMap((k) => censusProblems(record[k], `${at}.${k}`)),
  ];
}

/** The `BR` controls (issue #1213), run inside the `cli` suite: they spawn both entries, as a dependant does. */
function buildReportControls(say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  const work = mkdtempSync(join(harnessTemp(), 'rigc-build-report-'));
  const nod = join(ROOT, 'gallery', 'nod');
  const entryRun = (entry: string, args: string[]): { status: number | null; stdout: string; stderr: string } => {
    const r = spawnSync(process.execPath, [entry, ...args], { cwd: ROOT, encoding: 'utf8' });
    return { status: r.status, stdout: r.stdout, stderr: r.stderr };
  };
  const nodBuild = (out: string, extra: string[]): string[] => ['build', '--rig', join(nod, 'rig.json'), '--motion', join(nod, 'motion.json'), '--out', out, '--pack', ...extra];
  const entries = [
    { entry: 'cli.ts', supplier: 'round-trip' as const, tag: 'BR01_THE_ROUND_TRIP_BUILDS_REPORT_STATES_EVERY_FIELD_ITS_LINES_STATE_ON_A_GREEN_PACKED_BUILD' },
    { entry: 'cli_core.ts', supplier: 'model' as const, tag: 'BR02_THE_CORE_BUILDS_REPORT_STATES_EVERY_FIELD_ITS_LINES_STATE_AND_SAYS_THE_MODEL_SIDE_JUDGED' },
  ];
  const docs: Array<{ label: string; text: string }> = [];
  const stdoutProbes: string[] = [];
  const twinProbes: string[] = [];
  for (const { entry, supplier, tag } of entries) {
    const outA = join(work, `${entry}-a`);
    const reportA = join(work, `${entry}-a.report.json`);
    const reportB = join(work, `${entry}-b.report.json`);
    const bare = entryRun(entry, nodBuild(outA, []));
    const flagged = entryRun(entry, nodBuild(outA, ['--report', reportA]));
    const twin = entryRun(entry, nodBuild(join(work, `${entry}-b`), ['--report', reportB]));
    const text = existsSync(reportA) ? readFileSync(reportA, 'utf8') : '';
    const lines = reportStatedByLines(flagged.stdout);
    const probes = [
      ...(flagged.status === 0 ? [] : [`exit ${String(flagged.status)}: ${flagged.stderr.trim().split('\n')[0]}`]),
      ...(text === '' ? ['no document at --report'] : reportAgainstLines(text, flagged.stdout, 'build', supplier)),
      // The premise: a comparison over a build whose lines state nothing compares nothing.
      ...(lines.gates.length === 2 && lines.pack.length > 0 && lines.gates.every((g) => g.passed.length > 0 && g.skipped.length > 0) ? [] : [`the lines state ${lines.gates.length} gate(s) and ${lines.pack.length} pack line(s) — a packed build prints two and at least one`]),
      ...(supplier === 'model' && lines.gates.some((g) => g.here === null) ? ['a core gate printed no here: line'] : []),
    ];
    say(
      tag,
      probes.length === 0,
      probeDetail(
        probes.length === 0,
        probes,
        `gallery/nod --pack through ${entry}: ${lines.gates.length} gates (${lines.gates.map((g) => `${g.atlas} ${g.passed.length} PASS, ${g.skipped.length} SKIP`).join('; ')}), ` +
          `${lines.pack.length} pack line(s), the stats and ${supplier === 'model' ? 'the here: line' : 'no here: line'} — every field equal to the document's, and the document states nothing else`,
        (count) => `${count} way(s) the document is not what the lines state:`,
      ),
      'a dependant read these figures off sentences with regular expressions (issue #1213); the document replaces the sentences only if it states exactly what they state',
    );
    if (text !== '') docs.push({ label: `${entry} green`, text });
    if (bare.stdout !== flagged.stdout) stdoutProbes.push(`${entry}: stdout differs with --report — ${firstLineApartOf(bare.stdout, flagged.stdout)}`);
    if (bare.stderr !== flagged.stderr) stdoutProbes.push(`${entry}: stderr differs with --report — ${firstLineApartOf(bare.stderr, flagged.stderr)}`);
    if (bare.status !== flagged.status) stdoutProbes.push(`${entry}: exit ${String(bare.status)} without, ${String(flagged.status)} with`);
    const textB = existsSync(reportB) ? readFileSync(reportB, 'utf8') : '';
    if (twin.status !== 0 || textB === '' || textB !== text) twinProbes.push(`${entry}: ${twin.status !== 0 ? `the second build exited ${String(twin.status)}` : textB === '' ? 'the second build wrote no document' : `the two documents differ — ${firstLineApartOf(text, textB)}`}`);
  }

  say(
    'BR03_A_BUILDS_PRINTED_LINES_ARE_THE_SAME_BYTES_WITH_REPORT_AND_WITHOUT',
    stdoutProbes.length === 0,
    probeDetail(stdoutProbes.length === 0, stdoutProbes, 'gallery/nod --pack into one --out, through both entries: stdout, stderr and the exit code are byte-identical with --report and without it', (count) => `${count} difference(s) the flag made:`),
    'the printed sentences are the UI and a reader of them was never told about the document; a flag that moved a byte of them would break that reader to serve another',
  );
  say(
    'BR04_TWO_REPORTS_OF_ONE_BUILD_INTO_TWO_DIRECTORIES_ARE_BYTE_IDENTICAL',
    twinProbes.length === 0,
    probeDetail(twinProbes.length === 0, twinProbes, 'gallery/nod --pack built twice per entry into two --out directories with two --report paths: each pair of documents byte-identical, so no path, time or machine detail is in either', (count) => `${count} pair(s) that differ:`),
    'the build\'s own files are held byte-identical (A18, emit_hashes); a report of that build that carried a time or a path could not be, and a dependant comparing two runs would read a change that is not there',
  );

  // A red build: the A19 probe of CLI07 — an opaque indexed PNG with no tRNS — under rig-play, where A19 FAILs and the static probe SKIPs.
  {
    const dirs = writeProbeRig();
    writeTypedPng(join(dirs.dir, 'block.png'), 12, 8, { colourType: 3, trns: false });
    const motionPath = join(dirs.dir, 'probe.motion.json');
    writeFileSync(motionPath, `${JSON.stringify(STATIC_MOTION, null, 2)}\n`);
    const report = join(dirs.dir, 'red.report.json');
    const red = entryRun('cli.ts', ['build', '--rig', dirs.rigPath, '--motion', motionPath, '--images', dirs.dir, '--out', dirs.outDir, '--profile', 'rig-play', '--report', report]);
    const text = existsSync(report) ? readFileSync(report, 'utf8') : '';
    const lines = reportStatedByLines(red.stdout);
    const fails = lines.gates.flatMap((g) => g.failures);
    const skips = lines.gates.flatMap((g) => g.skipped);
    const probes = [
      ...(red.status === 1 ? [] : [`exit ${String(red.status)}, not 1`]),
      ...(existsSync(dirs.outDir) ? ['the red build wrote --out'] : []),
      ...(fails.some((f) => f.code === A19) && skips.length > 0 ? [] : [`the lines state ${fails.length} FAIL (${A19} ${fails.some((f) => f.code === A19) ? 'among them' : 'not among them'}) and ${skips.length} SKIP — the control needs both`]),
      ...(text === '' ? ['no document at --report on a red gate'] : reportAgainstLines(text, red.stdout, 'build', 'round-trip')),
    ];
    say(
      'BR05_A_RED_BUILDS_REPORT_STATES_ITS_FAIL_AND_SKIP_ROWS_AND_IS_WRITTEN_BEFORE_THE_EXIT',
      probes.length === 0,
      probeDetail(
        probes.length === 0,
        probes,
        `the opaque probe under rig-play: exit 1, --out absent, and the document states its ${fails.length} FAIL row(s) (${fails.map((f) => f.code).join(', ')}), ${skips.length} SKIP row(s) with their reasons and the summary's ${lines.gates[0]?.summary?.failed ?? '?'} failed, as the lines do`,
        (count) => `${count} way(s) the red build's document is not its lines:`,
      ),
      'a red build is the one a dependant most needs to read, and the document has to reach the disk before the exit that leaves the build unwritten',
    );
    if (text !== '') docs.push({ label: 'cli.ts red', text });
  }

  // Refused inside --out, by name, with nothing written; and a stale document never outlives a run that reaches no gate.
  {
    const out = join(work, 'inside-out');
    const inside = entryRun('cli.ts', nodBuild(out, ['--report', join(out, 'report.json')]));
    const same = entryRun('cli_core.ts', nodBuild(out, ['--report', out]));
    const probes = [
      ...[inside, same].flatMap((r, i) =>
        r.status === 2 && r.stderr.includes('--report') && r.stderr.includes('is inside --out') ? [] : [`${i === 0 ? 'a file inside --out' : '--out itself'}: exit ${String(r.status)}, stderr ${JSON.stringify(r.stderr.split('\n')[0].slice(0, 160))}`],
      ),
      ...(existsSync(out) ? ['--out was created by a refused run'] : []),
    ];
    say(
      'BR06_A_REPORT_INSIDE_OUT_IS_REFUSED_BY_NAME_BEFORE_ANYTHING_IS_WRITTEN',
      probes.length === 0,
      probeDetail(probes.length === 0, probes, `--report inside --out (cli.ts) and --report equal to --out (cli_core.ts): exit 2, the refusal names --report and --out, and --out was never made — ${inside.stderr.split('\n')[0].slice(0, 120)}`, (count) => `${count} way(s) the refusal failed:`),
      '--out holds the files A18 and emit_hashes hold byte-identical; a report inside it would be a file of the build that is not the build',
    );

    const cut = join(work, 'no-parts');
    mkdirSync(cut, { recursive: true });
    copyFileSync(join(nod, 'rig.json'), join(cut, 'rig.json'));
    copyFileSync(join(nod, 'motion.json'), join(cut, 'motion.json'));
    const stale = join(work, 'stale.report.json');
    writeFileSync(stale, '{"spec":"build-report/1","planted":"an earlier run"}\n');
    const errored = entryRun('cli.ts', ['build', '--rig', join(cut, 'rig.json'), '--motion', join(cut, 'motion.json'), '--out', join(cut, 'out'), '--report', stale]);
    const staleProbes = [
      ...(errored.status === 1 && errored.stderr.includes('rigc compile error') ? [] : [`exit ${String(errored.status)}, stderr ${JSON.stringify(errored.stderr.split('\n')[0].slice(0, 160))} — the plant needs a compile error`]),
      ...(existsSync(stale) ? ['the earlier document is still at --report after a run that reached no gate'] : []),
    ];
    say(
      'BR07_A_RUN_THAT_REACHES_NO_GATE_LEAVES_NO_DOCUMENT_NOT_AN_EARLIER_ONE',
      staleProbes.length === 0,
      probeDetail(staleProbes.length === 0, staleProbes, 'a document planted at --report, then a build whose parts are not on disk: a compile error, and nothing at --report', (count) => `${count} way(s) a stale document survived:`),
      'a compile error names an absolute path, so it cannot go in the document; then the absence of a document is what says the gate did not run, and an earlier run\'s file at the same path would say the opposite',
    );
  }

  // repack writes the same document, command "repack", over its build's two gates.
  {
    const input = join(work, 'cli.ts-a');
    const out = join(work, 'repacked');
    const report = join(work, 'repack.report.json');
    const r = entryRun('cli.ts', ['repack', input, '--out', out, '--page-edges', 'free', '--report', report]);
    const text = existsSync(report) ? readFileSync(report, 'utf8') : '';
    const lines = reportStatedByLines(r.stdout);
    const probes = [
      ...(r.status === 0 ? [] : [`exit ${String(r.status)}: ${r.stderr.trim().split('\n').slice(-1)[0]}`]),
      ...(lines.gates.length === 2 && lines.pack.length > 0 ? [] : [`the lines state ${lines.gates.length} gate(s) and ${lines.pack.length} pack line(s)`]),
      ...(text === '' ? ['no document at --report'] : reportAgainstLines(text, r.stdout, 'repack', 'round-trip')),
    ];
    say(
      'BR08_REPACK_WRITES_THE_SAME_DOCUMENT_OVER_ITS_BUILDS_TWO_GATES',
      probes.length === 0,
      probeDetail(probes.length === 0, probes, `gallery/nod's packed build repacked --page-edges free: command "repack", ${lines.gates.length} gates and pack ${lines.pack.map((p) => `${p.page} ${p.width}x${p.height} ${p.pageEdges}`).join(', ')} — equal to its lines`, (count) => `${count} way(s) repack's document is not its lines:`),
      'repack runs build --pack over the lifted parts and prints its report; a reader moving off the sentences reads both commands the same way',
    );
    if (text !== '') docs.push({ label: 'repack', text });
  }

  // The census: every key of every document above is a row of BUILD_REPORT_CENSUS and every row of an object is there —
  // with the plants that make it fire: the field the brief proposed and the census has no reader for, a time, and spec removed.
  {
    const probes = docs.flatMap(({ label, text }) => censusProblems(JSON.parse(text)).map((p) => `${label}: ${p}`));
    const base = docs.length > 0 ? (JSON.parse(docs[0].text) as Record<string, unknown> & { gates: Array<{ summary: Record<string, unknown> }> }) : null;
    const plants: Array<{ what: string; doc: unknown; names: string }> =
      base === null
        ? []
        : [
            { what: 'an `outputs` list beside the gates', doc: { ...base, outputs: ['skeleton.json'] }, names: '$.outputs' },
            { what: 'a time in a summary', doc: { ...base, gates: [{ ...base.gates[0], summary: { ...base.gates[0].summary, seconds: 1.5 } }] }, names: '$.gates[].summary.seconds' },
            { what: 'no spec', doc: Object.fromEntries(Object.entries(base).filter(([k]) => k !== 'spec')), names: '$.spec' },
          ];
    const unfired = plants.filter((p) => !censusProblems(p.doc).some((line) => line.startsWith(p.names))).map((p) => `the plant "${p.what}" was not named at ${p.names}`);
    const all = [...(docs.length >= 4 ? [] : [`${docs.length} document(s) to read — the controls above wrote fewer than four`]), ...probes, ...unfired];
    say(
      'BR09_THE_DOCUMENTS_KEYS_ARE_THE_CENSUS_AND_A_KEY_OUTSIDE_IT_IS_NAMED',
      all.length === 0,
      probeDetail(
        all.length === 0,
        all,
        `${docs.length} documents (${docs.map((d) => d.label).join(', ')}) hold exactly the ${Object.keys(BUILD_REPORT_CENSUS).length} census rows' keys with their types, spec "${BUILD_REPORT_SPEC}"; ` +
          `${plants.length} plants (${plants.map((p) => p.what).join('; ')}) each named at its path`,
        (count) => `${count} way(s) the documents leave the census:`,
      ),
      'issue #1213: the first version carries only what a dependant reads today — a field added without a reader is a promise nobody asked for, and a spec that moves is how that promise is kept',
    );
  }
  rmSync(work, { recursive: true, force: true });
}

/** The first line two texts differ on, quoted short, for a FAIL detail. */
function firstLineApartOf(a: string, b: string): string {
  const la = a.split('\n');
  const lb = b.split('\n');
  for (let i = 0; i < Math.max(la.length, lb.length); i++) {
    if (la[i] !== lb[i]) return `line ${i + 1}: ${JSON.stringify((la[i] ?? '(none)').slice(0, 100))} vs ${JSON.stringify((lb[i] ?? '(none)').slice(0, 100))}`;
  }
  return 'equal';
}

/** Producer stamps are measured through both real executable entries. */
function runStampControls(say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  const work = mkdtempSync(join(harnessTemp(), 'rigc-run-stamp-'));
  const fixture = join(work, 'fixture');
  cpSync(join(ROOT, 'gallery', 'nod'), fixture, { recursive: true });
  const rig = join(fixture, 'rig.json');
  const motion = join(fixture, 'motion.json');
  const digest = (file: string): string => createHash('sha256').update(readFileSync(file)).digest('hex');
  interface Stamp {
    spec: string; package: { name: string; version: string }; command: string;
    started_at: string; finished_at: string;
    inputs: Array<{ role: string; path: string; sha256: string }>;
    outputs: Array<{ path: string; sha256: string }>;
  }
  const version = (JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { version: string }).version;
  // The wall-clock controls below run with SOURCE_DATE_EPOCH unset whatever the harness inherited (issue #1725).
  const unsetEnv: Record<string, string | undefined> = { ...process.env };
  delete unsetEnv.SOURCE_DATE_EPOCH;
  for (const entry of ['cli.ts', 'cli_core.ts']) {
    for (const mode of ['plain', 'copy', 'pack', 'cut']) {
      const out = join(fixture, `${entry}-${mode}`);
      mkdirSync(out);
      writeFileSync(join(out, 'stray.txt'), 'not a stage output');
      const cuts = join(fixture, 'cuts.json');
      writeFileSync(cuts, JSON.stringify({ probe: { rig: 'rig.json', motion: 'motion.json', out: `${entry}-${mode}` } }));
      const args = mode === 'cut' ? ['--cut', 'probe', '--cuts', cuts] : ['--rig', rig, '--motion', motion, '--out', out];
      if (mode === 'copy') args.push('--copy-images');
      if (mode === 'pack') args.push('--pack');
      const run = (): ReturnType<typeof spawnSync> => spawnSync(process.execPath, [entry, 'build', ...args], { cwd: ROOT, encoding: 'utf8', env: unsetEnv });
      const first = run();
      const stampPath = join(out, RUN_STAMP_FILE);
      const read = (): Stamp | null => existsSync(stampPath) ? JSON.parse(readFileSync(stampPath, 'utf8')) as Stamp : null;
      const audit = (stamp: Stamp | null, status: number | null): string[] => {
        if (status !== 0) return stamp === null ? [] : ['stamp on refusal'];
        if (stamp === null) return ['stamp missing on green'];
        const faults: string[] = [];
        if (stamp.spec !== 'rigc-run/1' || stamp.package.name !== '@rig-c/core' || stamp.package.version !== version || stamp.command !== 'build') faults.push('identity');
        if (Object.keys(stamp).join(',') !== 'spec,package,command,started_at,finished_at,inputs,outputs') faults.push('key order');
        if (!/^\d{4}-.*Z$/.test(stamp.started_at) || !/^\d{4}-.*Z$/.test(stamp.finished_at) || stamp.finished_at < stamp.started_at) faults.push('time');
        const roles = mode === 'cut' ? 'rig,motion,cuts' : 'rig,motion';
        if (stamp.inputs.map((row) => row.role).join(',') !== roles) faults.push('input roles');
        for (const row of [...stamp.inputs, ...stamp.outputs]) {
          if (isAbsolute(row.path) || row.path.includes('\\') || digest(join(out, row.path)) !== row.sha256) faults.push('path/hash');
        }
        const files = readdirSync(out).filter((file) => file !== RUN_STAMP_FILE && file !== 'stray.txt').sort();
        if (JSON.stringify(stamp.outputs.map((row) => row.path)) !== JSON.stringify(files)) faults.push('output inventory');
        return faults;
      };
      const original = read();
      const faults = audit(original, first.status);
      say('RS01_BOTH_ENTRIES_WRITE_THE_RETURNED_OUTPUTS_AND_INPUTS', faults.length === 0 && first.status === 0,
        `${entry} ${mode}: exit=${String(first.status)}, ${original?.outputs.length ?? 0} outputs, faults=${faults.join(',')}`, 'a successful producer names its inputs and actual output bytes');
      if (original === null) continue;
      const wrongVersion = structuredClone(original); wrongVersion.package.version += '-plant';
      const wrongHash = structuredClone(original); wrongHash.outputs[0].sha256 = '0'.repeat(64);
      say('RS02_THE_STAMP_READER_REJECTS_PLANTED_FAILURES',
        audit(null, 0).includes('stamp missing on green') && audit(original, 1).includes('stamp on refusal') && audit(wrongVersion, 0).includes('identity') && audit(wrongHash, 0).includes('path/hash'),
        `${entry} ${mode}: missing, refused, version and hash plants`, 'a reader must be observed refusing every claimed failure');
      const usage = spawnSync(process.execPath, [entry, 'build', ...args.filter((arg) => arg !== '--pack'), '--page-size', 'bad', '--pack'], { cwd: ROOT, encoding: 'utf8', env: unsetEnv });
      say('RS07_USAGE_ERRORS_PRESERVE_THE_EARLIER_STAMP', usage.status === 2 && readFileSync(stampPath, 'utf8') === JSON.stringify(original, null, 2) + '\n',
        `${entry} ${mode}: exit=${String(usage.status)}`, 'usage errors must stop before touching the output directory');
      const previousMotion = readFileSync(motion, 'utf8');
      writeFileSync(motion, previousMotion + '\n');
      const second = run();
      const changed = read();
      say('RS03_MOTION_CHANGES_ARE_BOUND_AND_OTHER_OUTPUT_BYTES_STAY_IDENTICAL',
        second.status === 0 && audit(changed, second.status).length === 0 && changed?.inputs.find((row) => row.role === 'motion')?.sha256 !== original.inputs.find((row) => row.role === 'motion')?.sha256 && JSON.stringify(changed?.outputs) === JSON.stringify(original.outputs),
        `${entry} ${mode}: exit=${String(second.status)}, motion whitespace changed, output hashes compared`, 'a changed input replaces the earlier receipt while deterministic artifacts remain equal');
      writeFileSync(motion, '{');
      const refused = run();
      say('RS04_REFUSAL_REMOVES_AN_EARLIER_STAMP', refused.status !== 0 && !existsSync(stampPath),
        `${entry} ${mode}: exit=${String(refused.status)}, stamp exists=${existsSync(stampPath)}`, 'a reused output directory must not retain an earlier success receipt');
      writeFileSync(motion, previousMotion);
    }
  }
  for (const entry of ['cli.ts', 'cli_core.ts']) {
    const out = join(fixture, `${entry}-report`);
    const report = join(fixture, `${entry}.report.json`);
    const built = spawnSync(process.execPath, [entry, 'build', '--rig', rig, '--motion', motion, '--out', out, '--report', report], { cwd: ROOT, encoding: 'utf8' });
    const stampPath = join(out, RUN_STAMP_FILE);
    const outputs = existsSync(stampPath)
      ? (JSON.parse(readFileSync(stampPath, 'utf8')) as Stamp).outputs : [];
    const reportPath = relative(out, report).split(sep).join('/');
    const row = outputs.find((output) => output.path === reportPath);
    const matched = existsSync(report) && row?.sha256 === digest(report);
    say('RS08_THE_REQUESTED_REPORT_IS_IN_THE_OUTPUT_INVENTORY', built.status === 0 && matched,
      `${entry}: exit=${String(built.status)}, report path=${reportPath}, disk hash matched=${matched}`,
      'the receipt must bind the optional file this same build wrote outside its output directory');
    if (matched) {
      writeFileSync(report, 'planted report difference');
      say('RS09_A_CHANGED_REPORT_NO_LONGER_MATCHES_THE_STAMP', row?.sha256 !== digest(report),
        `${entry}: altered report bytes differ from the recorded hash`, 'the report row must measure the bytes on disk');
    }
  }

  // SOURCE_DATE_EPOCH (issue #1725): set, both times are that instant on both entries; unset, the wall clock as before; anything else refused by name.
  {
    const epochBuild = (entry: string, out: string, epoch: string | undefined): { status: number | null; stderr: string; text: string | null } => {
      const env = { ...unsetEnv };
      if (epoch !== undefined) env.SOURCE_DATE_EPOCH = epoch;
      const r = spawnSync(process.execPath, [entry, 'build', '--rig', rig, '--motion', motion, '--out', out], { cwd: ROOT, encoding: 'utf8', env });
      const stampPath = join(out, RUN_STAMP_FILE);
      return { status: r.status, stderr: r.stderr, text: existsSync(stampPath) ? readFileSync(stampPath, 'utf8') : null };
    };
    const FIXED = '1762560000';
    const FIXED_ISO = '2025-11-08T00:00:00.000Z';
    const timesOf = (text: string | null): string => {
      if (text === null) return '(no stamp)';
      const stamp = JSON.parse(text) as Stamp;
      return `${stamp.started_at}/${stamp.finished_at}`;
    };
    const timeless = (text: string | null): string | null => text === null ? null
      : text.replace(/"started_at": "[^"]*"/, '"started_at": "T"').replace(/"finished_at": "[^"]*"/, '"finished_at": "T"');
    const fixedTexts: Array<string | null> = [];
    for (const entry of ['cli.ts', 'cli_core.ts']) {
      const a = epochBuild(entry, join(fixture, `${entry}-epoch-a`), FIXED);
      const b = epochBuild(entry, join(fixture, `${entry}-epoch-b`), FIXED);
      fixedTexts.push(a.text, b.text);
      const pinned = timesOf(a.text) === `${FIXED_ISO}/${FIXED_ISO}`;
      const planted = a.text === null ? null : a.text.replace(FIXED_ISO, '2025-11-08T00:00:00.001Z');
      const plantSeen = planted !== null && planted !== b.text;
      say('RS11_SOURCE_DATE_EPOCH_FIXES_BOTH_TIMES_BYTE_FOR_BYTE',
        a.status === 0 && b.status === 0 && a.text !== null && a.text === b.text && pinned && plantSeen,
        `${entry}: SOURCE_DATE_EPOCH=${FIXED}, exits ${String(a.status)}/${String(b.status)}, times ${timesOf(a.text)} and ${timesOf(b.text)}, stamps byte-identical=${a.text !== null && a.text === b.text}, a planted 1 ms difference read as different=${plantSeen}`,
        'a caller binding every output byte by hash can reproduce the stamp only when both times come from the instant it named');
    }
    say('RS11_SOURCE_DATE_EPOCH_FIXES_BOTH_TIMES_BYTE_FOR_BYTE',
      fixedTexts.length === 4 && fixedTexts.every((text) => text !== null && text === fixedTexts[0]),
      `both entries: ${fixedTexts.filter((text) => text !== null && text === fixedTexts[0]).length} of ${fixedTexts.length} fixed stamps byte-identical across cli.ts and cli_core.ts`,
      'the two entries write one stamp for one recipe at one instant');
    for (const entry of ['cli.ts', 'cli_core.ts']) {
      const before = new Date().toISOString();
      const unset = epochBuild(entry, join(fixture, `${entry}-epoch-unset`), undefined);
      const after = new Date().toISOString();
      const [started, finished] = timesOf(unset.text).split('/');
      const wall = unset.text !== null && before <= started && started <= finished && finished <= after;
      const shaped = unset.text !== null && timeless(unset.text) === timeless(fixedTexts[0]);
      say('RS12_UNSET_SOURCE_DATE_EPOCH_STAMPS_THE_WALL_CLOCK_IN_THE_SAME_SHAPE',
        unset.status === 0 && wall && shaped,
        `${entry}: unset, exit=${String(unset.status)}, times ${timesOf(unset.text)} within the harness's ${before}..${after}=${wall}, every other byte equal to the fixed stamp's=${shaped}`,
        'opting out of the fixed clock leaves the stamp as it was before the variable existed, its two times read off the wall clock');
    }
    for (const [epoch, iso] of [['0', '1970-01-01T00:00:00.000Z'], ['253402300799', '9999-12-31T23:59:59.000Z']]) {
      for (const entry of ['cli.ts', 'cli_core.ts']) {
        const edge = epochBuild(entry, join(fixture, `${entry}-epoch-${epoch}`), epoch);
        say('RS13_THE_ENDS_OF_THE_SOURCE_DATE_EPOCH_RANGE_ARE_ACCEPTED',
          edge.status === 0 && timesOf(edge.text) === `${iso}/${iso}`,
          `${entry}: SOURCE_DATE_EPOCH=${epoch}, exit=${String(edge.status)}, times ${timesOf(edge.text)}`,
          'the positive control beside RS14: the first and the last second the stamp\'s four-digit ISO form can hold are stamped, not refused');
      }
    }
    for (const epoch of ['', '-1', '1.5', 'abc', ' 1', '1e3', '0x10', '01', '00', '253402300800', '99999999999999999999']) {
      for (const entry of ['cli.ts', 'cli_core.ts']) {
        const out = join(fixture, `${entry}-epoch-bad`);
        rmSync(out, { recursive: true, force: true });
        const bad = epochBuild(entry, out, epoch);
        const named = bad.stderr.includes('CE_RUN_STAMP_EPOCH') && bad.stderr.includes(`SOURCE_DATE_EPOCH is ${JSON.stringify(epoch)}`) && bad.stderr.includes('from 0 to 253402300799, written in decimal digits only with no leading zero');
        const untouched = !existsSync(out);
        say('RS14_A_MALFORMED_SOURCE_DATE_EPOCH_IS_REFUSED_BY_NAME_BEFORE_ANY_OUTPUT',
          bad.status === 1 && named && untouched,
          `${entry}: SOURCE_DATE_EPOCH=${JSON.stringify(epoch)}, exit=${String(bad.status)}, names the variable, value and requirement=${named}, output directory absent=${untouched}`,
          'a typo must not quietly bring back the wall clock the caller asked to remove, and a refused value writes nothing at all');
      }
    }
    const kept = join(fixture, 'cli_core.ts-epoch-a');
    const earlier = existsSync(join(kept, RUN_STAMP_FILE)) ? readFileSync(join(kept, RUN_STAMP_FILE), 'utf8') : null;
    const refusedOver = epochBuild('cli_core.ts', kept, 'abc');
    say('RS14_A_MALFORMED_SOURCE_DATE_EPOCH_IS_REFUSED_BY_NAME_BEFORE_ANY_OUTPUT',
      earlier !== null && refusedOver.status === 1 && refusedOver.text === earlier,
      `cli_core.ts over an earlier build: exit=${String(refusedOver.status)}, earlier stamp kept byte for byte=${earlier !== null && refusedOver.text === earlier}`,
      'like a usage error, the refusal stops before the earlier stamp is removed, so the directory still describes the build that wrote it');
    // A run killed between the stamp's write and its rename leaves `run.json.tmp` (issue #1772): the next build removes it.
    for (const entry of ['cli.ts', 'cli_core.ts']) {
      const out = join(fixture, `${entry}-leftover-temp`);
      mkdirSync(out);
      writeFileSync(join(out, `${RUN_STAMP_FILE}.tmp`), 'left by a killed run');
      const leftover = epochBuild(entry, out, FIXED);
      const sound = leftover.text !== null && timesOf(leftover.text) === `${FIXED_ISO}/${FIXED_ISO}`;
      say('RS15_A_LEFTOVER_TEMPORARY_STAMP_DOES_NOT_FAIL_THE_BUILD', leftover.status === 0 && sound && !existsSync(join(out, `${RUN_STAMP_FILE}.tmp`)),
        `${entry}: exit=${String(leftover.status)}, stamp written=${sound}, temporary left=${existsSync(join(out, `${RUN_STAMP_FILE}.tmp`))}`,
        'the stamp is written after every output, so a leftover of an earlier killed run must not fail a finished build over its receipt');
    }
  }

  // Plant only in an isolated source copy, then exercise the normal CLI entry points.
  const volumeTree = absentTree(join(work, 'volume-tree'));
  rmSync(join(volumeTree, 'node_modules'), { recursive: true });
  symlinkSync(join(ROOT, 'node_modules'), join(volumeTree, 'node_modules'), 'dir');
  const modulePath = join(volumeTree, 'src', 'cli', 'run_stamp.ts');
  const source = readFileSync(modulePath, 'utf8');
  const relativeLine = '  const path = relative(resolve(out), resolve(file));';
  for (const entry of ['cli.ts', 'cli_core.ts']) {
    for (const target of ['rig', 'report']) {
      const out = join(fixture, `${entry}-${target}-volume`);
      const report = join(fixture, `${entry}-${target}-volume.report.json`);
      writeFileSync(report, 'earlier report');
      // `build` hands its inputs on through their links (issue #1773), so the plant names the rig by its real path.
      const file = target === 'rig' ? realpathSync(rig) : report;
      const planted = `  const path = file === ${JSON.stringify(file)} ? resolve('planted-other-volume') : relative(resolve(out), resolve(file));`;
      const applied = source.split(relativeLine).length === 2;
      writeFileSync(modulePath, source.replace(relativeLine, planted));
      const refused = runEntryIn(volumeTree, entry, ['build', '--rig', rig, '--motion', motion, '--out', out, '--report', report], ROOT);
      const untouched = !existsSync(out) && readFileSync(report, 'utf8') === 'earlier report';
      say('RS10_AN_ABSOLUTE_RELATIVE_PATH_REFUSES_BEFORE_OUTPUT_IO', applied && refused.status === 1 && refused.stderr.includes('CE_RUN_STAMP_PATH_VOLUME') && untouched,
        `${entry} ${target}: exit=${String(refused.status)}, output absent and earlier report preserved=${untouched}`,
        'a simulated other-volume relative result must be refused on every OS before the first output write or removal');
    }
  }

  // A minimal copy of the receipt module gives metadata plants their own package.
  const root = join(work, 'package');
  mkdirSync(join(root, 'src', 'cli'), { recursive: true });
  for (const file of ['src/cli/run_stamp.ts', 'src/errors.ts', 'src/package_meta.ts', 'src/written_path.ts']) cpSync(join(ROOT, file), join(root, file));
  for (const metadata of [{ name: '@rig-c/core' }, { name: '', version }, { name: '@rig-c/core', version: '' }]) {
    writeFileSync(join(root, 'package.json'), JSON.stringify(metadata));
    const planted = spawnSync(process.execPath, ['-e', "import {runStampPackage} from './src/cli/run_stamp.ts'; runStampPackage();"], { cwd: root, encoding: 'utf8' });
    say('RS05_INVALID_PACKAGE_METADATA_IS_REFUSED', planted.status !== 0 && planted.stderr.includes('RUN_STAMP_PACKAGE'),
      `metadata=${JSON.stringify(metadata)}, exit=${String(planted.status)}`, 'missing or empty metadata cannot identify a producer');
  }
  writeFileSync(join(root, 'package.json'), JSON.stringify({ name: '@rig-c/core', version }));
  writeFileSync(join(root, 'motion.json'), '{}');
  const changedInput = spawnSync(process.execPath, ['-e', `
    import {readRunInputs, writeRunStamp, runStampPackage} from './src/cli/run_stamp.ts';
    import {writeFileSync} from 'node:fs';
    const inputs = readRunInputs([{role: 'motion', path: 'motion.json'}]);
    writeFileSync('motion.json', '{}\\n');
    writeRunStamp('.', inputs, [], runStampPackage(), '2026-01-01T00:00:00.000Z', () => '2026-01-01T00:00:01.000Z');
  `], { cwd: root, encoding: 'utf8' });
  say('RS06_AN_INPUT_CHANGED_DURING_BUILD_REFUSES_PUBLICATION', changedInput.status !== 0 && changedInput.stderr.includes('RUN_STAMP_INPUT_CHANGED') && !existsSync(join(root, RUN_STAMP_FILE)),
    `exit=${String(changedInput.status)}, stamp exists=${existsSync(join(root, RUN_STAMP_FILE))}`, 'the receipt cannot bind a recipe changed while the stage ran');
  rmSync(work, { recursive: true, force: true });
}

/**
 * `render`'s receipt (issue #1770): `render-run.json`, `rigc-run/2`, through both real entries. Its promise is that the
 * recorded `argv`, run from the output directory with the same package version, renders the same bytes — so the
 * control does exactly that, and reads the result through `render_hashes`' own file list, which must leave the
 * receipt out.
 */
function renderRunControls(say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  const work = mkdtempSync(join(harnessTemp(), 'rigc-render-run-'));
  const fixture = join(work, 'fixture');
  cpSync(join(ROOT, 'gallery', 'nod'), fixture, { recursive: true });
  const digest = (file: string): string => createHash('sha256').update(readFileSync(file)).digest('hex');
  interface RenderStamp {
    spec: string; package: { name: string; version: string }; command: string; argv: string[];
    started_at: string; finished_at: string;
    inputs: Array<{ role: string; path: string; sha256: string }>;
    outputs: Array<{ path: string; sha256: string }>;
  }
  const KEYS = 'spec,package,command,argv,started_at,finished_at,inputs,outputs';
  const epoch = '1762560000';
  const fixedIso = '2025-11-08T00:00:00.000Z';
  const nextIso = '2025-11-08T00:00:01.000Z';
  const unsetEnv = { ...process.env };
  delete unsetEnv.SOURCE_DATE_EPOCH;
  const version = (JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { version: string }).version;
  const buildIn = (entry: string, out: string, env = unsetEnv) => spawnSync(process.execPath, [entry, 'build', '--rig', join(fixture, 'rig.json'), '--motion', join(fixture, 'motion.json'), '--out', out], { cwd: ROOT, encoding: 'utf8', env });
  const built = buildIn('cli.ts', join(work, 'build'));
  if (built.status !== 0) {
    say('RR01_RENDER_WRITES_ONE_RIGC_RUN_2_RECORD', false, `the fixture build exited ${String(built.status)}: ${built.stderr.slice(-300)}`, 'nothing to render');
    rmSync(work, { recursive: true, force: true });
    return;
  }
  const read = (out: string): RenderStamp | null => existsSync(join(out, RENDER_RUN_FILE)) ? JSON.parse(readFileSync(join(out, RENDER_RUN_FILE), 'utf8')) as RenderStamp : null;
  const audit = (stamp: RenderStamp | null, out: string): string[] => {
    if (stamp === null) return ['record missing on green'];
    const faults: string[] = [];
    if (stamp.spec !== 'rigc-run/2' || stamp.package.name !== '@rig-c/core' || stamp.package.version !== version || stamp.command !== 'render') faults.push('identity');
    if (Object.keys(stamp).join(',') !== KEYS) faults.push('key order');
    if (!Array.isArray(stamp.argv) || stamp.argv.some((token) => typeof token !== 'string' || isAbsolute(token))) faults.push('argv');
    for (const row of [...(stamp.inputs ?? []), ...(stamp.outputs ?? [])]) {
      if (isAbsolute(row.path) || row.path.includes('\\') || !existsSync(join(out, row.path)) || digest(join(out, row.path)) !== row.sha256) faults.push(`path/hash ${row.path}`);
    }
    const files = filesWrittenUnder(out).map((file) => relative(out, file).split(sep).join('/')).filter((file) => !isRenderRunRecord(file)).sort();
    if (JSON.stringify((stamp.outputs ?? []).map((row) => row.path)) !== JSON.stringify(files)) faults.push('output inventory');
    return faults;
  };
  const renderIn = (root: string, entry: string, args: string[], cwd: string, sourceDateEpoch?: string): ReturnType<typeof runEntryIn> => {
    const env = sourceDateEpoch === undefined ? unsetEnv : { ...unsetEnv, SOURCE_DATE_EPOCH: sourceDateEpoch };
    const { status, stdout, stderr } = spawnSync(process.execPath, [join(root, entry), 'render', ...args], { cwd, encoding: 'utf8', env, maxBuffer: 64 * 1024 * 1024 });
    return { status, stdout, stderr };
  };
  const contents = (dir: string): string => JSON.stringify(renderHashedFiles(dir).map((file) => [file, digest(join(dir, file))]));
  const text = (dir: string): string => readFileSync(join(dir, RENDER_RUN_FILE), 'utf8');
  const timeless = (receipt: string): string => receipt.replace(/^  "(started_at|finished_at)": "[^"]*",$/gm, '  "$1": "T",');
  const at = (stamp: RenderStamp | null, iso: string): boolean => stamp?.started_at === iso && stamp.finished_at === iso;
  const validTimes = (stamp: RenderStamp | null): boolean => stamp !== null && [stamp.started_at, stamp.finished_at].every(
    (value) => typeof value === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value) &&
      Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value,
  );
  const badEpoch = '01';
  const refusedEpoch = (result: ReturnType<typeof runEntryIn>, out: string, diagnostic: string): boolean =>
    result.status === 1 && diagnostic.includes('CE_RUN_STAMP_EPOCH') && result.stderr === diagnostic && !existsSync(out);
  for (const entry of ['cli.ts', 'cli_core.ts']) {
    // The candidate relative to the working directory, the output absolute: both must come back relative to the output.
    const out = join(work, `${entry}-a`);
    const args = ['--candidate', 'build', '--max', '64', '--geometry', '--out', out];
    const first = renderIn(ROOT, entry, args, work, epoch);
    const stamp = read(out);
    const faults = audit(stamp, out);
    const argvSaid = JSON.stringify(stamp?.argv ?? null);
    const argvExpected = JSON.stringify(['--candidate', '../build', '--max', '64', '--geometry', '--out', '.']);
    say('RR01_RENDER_WRITES_ONE_RIGC_RUN_2_RECORD', first.status === 0 && faults.length === 0 && argvSaid === argvExpected,
      `${entry}: exit=${String(first.status)}, faults=${faults.join(',') || 'none'}, argv=${argvSaid}, inputs=${stamp?.inputs.map((row) => row.role).join(',') ?? '-'}, ${stamp?.outputs.length ?? 0} outputs`,
      'the receipt names the tokens the render received, every path relative to the output directory, and every byte it wrote');
    if (stamp === null) continue;
    // A planted reader fault for each claim RR01 makes, so the audit is seen refusing them.
    const noArgv: Record<string, unknown> = { ...stamp };
    delete noArgv.argv;
    const absoluteArgv = { ...stamp, argv: [...stamp.argv.slice(0, 1), join(work, 'build'), ...stamp.argv.slice(2)] };
    const wrongHash = structuredClone(stamp); wrongHash.outputs[0].sha256 = '0'.repeat(64);
    say('RR02_THE_RECORD_READER_REJECTS_PLANTED_FAILURES',
      audit(noArgv as unknown as RenderStamp, out).includes('key order') && audit(absoluteArgv, out).includes('argv') && audit(wrongHash, out).some((f) => f.startsWith('path/hash')) && audit(null, out).includes('record missing on green'),
      `${entry}: argv removed, an absolute token, a wrong hash and no record`, 'a reader must be observed refusing every claimed failure');
    // The promise itself: the recorded argv, run from the output directory of a copy, renders the same bytes.
    const copy = join(work, `${entry}-b`);
    mkdirSync(copy);
    cpSync(join(out, RENDER_RUN_FILE), join(copy, RENDER_RUN_FILE));
    const again = renderIn(ROOT, entry, stamp.argv, copy, epoch);
    const second = read(copy);
    const sameBytes = renderHashedFiles(out).length > 0 && contents(out) === contents(copy);
    const fixedText = text(out);
    const sameRecord = second !== null && fixedText === text(copy);
    say('RR03_THE_RECORDED_ARGV_RUN_FROM_THE_OUTPUT_DIRECTORY_RENDERS_THE_SAME_BYTES', again.status === 0 && sameBytes && sameRecord,
      `${entry}: exit=${String(again.status)}, ${renderHashedFiles(out).length} compared file(s) identical=${sameBytes}, records byte-identical=${sameRecord}`,
      'what the record promises: the same package version, run from the output directory with those tokens, writes every compared artefact again byte for byte');
    const changed = renderIn(ROOT, entry, args, work, '1762560001');
    const changedStamp = read(out);
    const otherBytesSame = changedStamp !== null && timeless(text(out)) === timeless(fixedText);
    say('RR14_SOURCE_DATE_EPOCH_FIXES_ONLY_THE_TWO_TIMES',
      first.status === 0 && again.status === 0 && sameRecord && at(stamp, fixedIso) && changed.status === 0 && at(changedStamp, nextIso) && otherBytesSame,
      `${entry}: exits=${first.status}/${again.status}/${changed.status}, same epoch byte-identical=${sameRecord}, changed epoch times=${changedStamp?.started_at}/${changedStamp?.finished_at}, other bytes identical=${otherBytesSame}`,
      'two renders at the same epoch reproduce the whole receipt, and one second later changes only the two times');
    const wall = renderIn(ROOT, entry, args, work);
    const wallStamp = read(out);
    const wallShape = wallStamp !== null && timeless(text(out)) === timeless(fixedText);
    const badStart = { ...stamp, started_at: fixedIso.replace('.000', '') };
    const badFinish = { ...stamp, finished_at: fixedIso.replace('Z', '+00:00') };
    say('RR15_FIXED_AND_UNSET_TIMES_KEEP_THE_CONSUMER_ISO_FORMAT',
      wall.status === 0 && audit(wallStamp, out).length === 0 && wallShape && validTimes(wallStamp) && validTimes(stamp) &&
        !validTimes(badStart) && !validTimes(badFinish),
      `${entry}: unset exit=${wall.status}, fixed ISO=${validTimes(stamp)}, unset ISO=${validTimes(wallStamp)}, other bytes identical=${wallShape}, malformed start/finish rejected=${!validTimes(badStart) && !validTimes(badFinish)}`,
      'Create reads canonical UTC millisecond timestamps in both fields, with or without a fixed epoch');
    const badOut = join(work, `bad-epoch-${entry}`);
    const badArgs = ['--candidate', 'build', '--max', '32', '--out', badOut];
    const badBuild = buildIn(entry, badOut, { ...unsetEnv, SOURCE_DATE_EPOCH: badEpoch });
    const badRender = renderIn(ROOT, entry, badArgs, work, badEpoch);
    const kept = text(out);
    const refusedOver = renderIn(ROOT, entry, args, work, badEpoch);
    say('RR16_BAD_EPOCH_REFUSES_LIKE_BUILD_BEFORE_THE_FIRST_WRITE',
      badBuild.status === 1 && refusedEpoch(badRender, badOut, badBuild.stderr) &&
        refusedOver.status === 1 && refusedOver.stderr === badBuild.stderr && text(out) === kept,
      `${entry}: build/render exits=${badBuild.status}/${badRender.status}, same diagnostic=${badRender.stderr === badBuild.stderr}, fresh output absent=${!existsSync(badOut)}, existing record kept=${text(out) === kept}`,
      'a malformed epoch has the same named refusal as build and stops before the render creates or removes output');
    // The receipt is outside the compared set: render_hashes' file list leaves it out while it is on disk.
    const listed = renderHashedFiles(out);
    say('RR04_THE_RECORD_IS_OUTSIDE_THE_RENDER_HASHES_SET', existsSync(join(out, RENDER_RUN_FILE)) && !listed.includes(RENDER_RUN_FILE) && listed.includes('frames.json'),
      `${entry}: ${listed.length} file(s) listed, ${RENDER_RUN_FILE} on disk=${existsSync(join(out, RENDER_RUN_FILE))} and listed=${listed.includes(RENDER_RUN_FILE)}, frames.json listed=${listed.includes('frames.json')}`,
      'the record holds wall-clock times, so a byte comparison that read it would fail two identical renders');
    // A usage error stops before the first write and keeps the earlier record; another mode writes its own.
    const before = readFileSync(join(out, RENDER_RUN_FILE), 'utf8');
    const usage = renderIn(ROOT, entry, ['--candidate', 'build', '--animation', 'no-such-animation', '--out', out], work);
    say('RR05_A_USAGE_ERROR_KEEPS_THE_EARLIER_RECORD', usage.status === 2 && readFileSync(join(out, RENDER_RUN_FILE), 'utf8') === before,
      `${entry}: exit=${String(usage.status)}, earlier record kept byte for byte=${readFileSync(join(out, RENDER_RUN_FILE), 'utf8') === before}`,
      'a refused render writes nothing, so the directory still describes the render that wrote it');
    const only = join(work, `${entry}-extremes-only`);
    const extremes = renderIn(ROOT, entry, ['--candidate', 'build', '--max', '64', '--extremes-only', '--out', only], work, epoch);
    const onlyStamp = read(only);
    const onlyFaults = audit(onlyStamp, only);
    say('RR06_EVERY_MODE_WRITES_ONE_RECORD_OF_ITS_OWN_OUTPUTS', extremes.status === 0 && onlyFaults.length === 0 && at(onlyStamp, fixedIso) && (onlyStamp?.outputs.every((row) => /\/extremes\.(json|png)$/.test(row.path)) ?? false),
      `${entry} --extremes-only: exit=${String(extremes.status)}, faults=${onlyFaults.join(',') || 'none'}, ${onlyStamp?.outputs.length ?? 0} output(s)`,
      'an observation-only render writes no frames.json and is still one invocation with one receipt');
  }

  // Review finding (a): an animation whose frame-set directory spells the record's name or its temporary one, in any
  // case, is refused before anything is written — the rename after the frames would otherwise fail on the directory.
  // The near miss beside them renders, so the refusal is the reserved names and nothing wider.
  for (const [name, refused] of [['render-run.json', true], ['Render-Run.JSON.tmp', true], ['render-run.jsonx', false]] as const) {
    const motionPath = join(fixture, 'motion.json');
    const motion = JSON.parse(readFileSync(motionPath, 'utf8')) as { animations: Record<string, unknown> };
    const animations: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(motion.animations)) animations[key === 'bow' ? name : key] = value;
    const renamedMotion = join(work, `motion-${name}.json`);
    writeFileSync(renamedMotion, JSON.stringify({ ...motion, animations }));
    const renamedBuild = join(work, `build-${name}`);
    const rebuilt = spawnSync(process.execPath, ['cli.ts', 'build', '--rig', join(fixture, 'rig.json'), '--motion', renamedMotion, '--out', renamedBuild], { cwd: ROOT, encoding: 'utf8', env: unsetEnv });
    for (const entry of ['cli.ts', 'cli_core.ts']) {
      const out = join(work, `named-${entry}-${name}`);
      const run = renderIn(ROOT, entry, ['--candidate', renamedBuild, '--max', '32', '--out', out], work);
      const named = run.stderr.includes(`animation ${JSON.stringify(name)} maps to the frame-set directory`) && run.stderr.includes(RENDER_RUN_FILE);
      const held = rebuilt.status === 0 && (refused ? run.status === 2 && named && !existsSync(out) : run.status === 0 && audit(read(out), out).length === 0);
      say('RR09_A_SET_DIRECTORY_ON_THE_RECORD_NAME_IS_REFUSED_BEFORE_ANY_WRITE', held,
        `${entry} animation ${JSON.stringify(name)}: build exit=${String(rebuilt.status)}, render exit=${String(run.status)}, ${refused ? `refusal names it=${named}, --out absent=${!existsSync(out)}` : `rendered with a sound record=${run.status === 0 && audit(read(out), out).length === 0}`}`,
        'a finished render must not fail over its receipt: the collision is caught where the set directories are named, before any frame is written');
    }
  }

  // Review finding (b): a --candidate naming a linked skeleton.json keeps the link's name, so the rerun reads the
  // atlas and model beside the link. The target sits alone, so a record that followed the link replays to exit 2.
  {
    const target = join(work, 'link-target');
    const linked = join(work, 'linked');
    mkdirSync(target);
    mkdirSync(linked);
    cpSync(join(work, 'build', 'skeleton.json'), join(target, 'skeleton.json'));
    for (const file of readdirSync(join(work, 'build'))) {
      if (file !== 'skeleton.json' && file !== RUN_STAMP_FILE && statSync(join(work, 'build', file)).isFile()) cpSync(join(work, 'build', file), join(linked, file));
    }
    symlinkSync(join('..', 'link-target', 'skeleton.json'), join(linked, 'skeleton.json'), 'file');
    for (const entry of ['cli.ts', 'cli_core.ts']) {
      const out = join(work, `linked-${entry}-a`);
      const first = renderIn(ROOT, entry, ['--candidate', join('linked', 'skeleton.json'), '--max', '64', '--out', out], work);
      const stamp = read(out);
      const copy = join(work, `linked-${entry}-b`);
      mkdirSync(copy);
      const again = stamp === null ? null : renderIn(ROOT, entry, stamp.argv, copy);
      const same = again !== null && renderHashedFiles(out).length > 0 && contents(out) === contents(copy);
      say('RR10_A_LINKED_SKELETON_FILE_REPLAYS_BESIDE_THE_LINK', first.status === 0 && stamp?.argv[1] === '../linked/skeleton.json' && again?.status === 0 && same,
        `${entry}: exit=${String(first.status)}, --candidate recorded as ${JSON.stringify(stamp?.argv[1] ?? null)}, replay exit=${String(again?.status ?? null)}, ${renderHashedFiles(out).length} compared file(s) identical=${same}`,
        'the link names the directory the atlas and model are read from; following it to its target would replay a render the record does not describe');
    }
  }

  // Planted in a source copy: the writer without argv must fail the key-order check, and a path with no relative
  // spelling (another volume) is written as given rather than refusing the render.
  const plantTree = absentTree(join(work, 'plant-tree'));
  rmSync(join(plantTree, 'node_modules'), { recursive: true });
  symlinkSync(join(ROOT, 'node_modules'), join(plantTree, 'node_modules'), 'dir');
  const modulePath = join(plantTree, 'src', 'cli', 'run_stamp.ts');
  const source = readFileSync(modulePath, 'utf8');
  const argvLine = '    argv: [...argv],\n';
  const noArgvApplied = source.split(argvLine).length === 2;
  writeFileSync(modulePath, source.replace(argvLine, ''));
  const mutantOut = join(work, 'mutant-no-argv');
  const mutant = renderIn(plantTree, 'cli_core.ts', ['--candidate', 'build', '--max', '64', '--out', mutantOut], work);
  const mutantFaults = audit(read(mutantOut), mutantOut);
  say('RR07_A_WRITER_WITHOUT_ARGV_FAILS_THE_KEY_ORDER_CHECK', noArgvApplied && mutant.status === 0 && mutantFaults.includes('key order'),
    `mutant applied=${noArgvApplied}, exit=${String(mutant.status)}, faults=${mutantFaults.join(',') || 'none'}`,
    'the mutant the field exists for: a record that lost argv is refused by name, not read as a pass');
  const relativeLine = '  const rel = relative(spelledDir(outRoot), spelledKeepingName(path));';
  const volumeApplied = source.split(relativeLine).length === 2;
  writeFileSync(modulePath, source.replace(relativeLine, "  const rel = path === 'build' ? resolve('planted-other-volume') : relative(spelledDir(outRoot), spelledKeepingName(path));"));
  const volumeOut = join(work, 'volume');
  const volume = renderIn(plantTree, 'cli_core.ts', ['--candidate', 'build', '--max', '64', '--out', volumeOut], work);
  const volumeArgv = read(volumeOut)?.argv ?? [];
  say('RR08_A_PATH_WITH_NO_RELATIVE_SPELLING_IS_WRITTEN_AS_GIVEN', volumeApplied && volume.status === 0 && volumeArgv[1] === 'build',
    `plant applied=${volumeApplied}, exit=${String(volume.status)}, argv=${JSON.stringify(volumeArgv)}`,
    'a receipt never refuses the render it records: with no path from the output directory, the token stays as the caller gave it');

  // A render killed between the record's write and its rename leaves the temporary file (issue #1772): the next render
  // into the same --out removes it and writes a sound record. The plant takes the removal out and sees the render fail.
  const leftoverRender = (root: string, entry: string, out: string): { status: number | null; faults: string[]; left: boolean } => {
    mkdirSync(out);
    writeFileSync(join(out, RENDER_RUN_TEMP_FILE), 'left by a killed render');
    const run = renderIn(root, entry, ['--candidate', 'build', '--max', '32', '--out', out], work);
    return { status: run.status, faults: audit(read(out), out), left: existsSync(join(out, RENDER_RUN_TEMP_FILE)) };
  };
  for (const entry of ['cli.ts', 'cli_core.ts']) {
    const r = leftoverRender(ROOT, entry, join(work, `leftover-${entry}`));
    say('RR11_A_LEFTOVER_TEMPORARY_RECORD_DOES_NOT_FAIL_THE_RENDER', r.status === 0 && r.faults.length === 0 && !r.left,
      `${entry}: exit=${String(r.status)}, faults=${r.faults.join(',') || 'none'}, temporary left=${r.left}`,
      'the record is written after every frame, so a leftover of an earlier killed render must not fail a finished render over its receipt');
  }
  const removalLine = '  rmSync(temporary, { force: true });\n  try {\n';
  const removalApplied = source.split(removalLine).length === 2;
  writeFileSync(modulePath, source.replace(removalLine, '  try {\n'));
  const unremoved = leftoverRender(plantTree, 'cli_core.ts', join(work, 'leftover-planted'));
  say('RR12_THE_LEFTOVER_REMOVAL_TAKEN_OUT_FAILS_RR11', removalApplied && unremoved.status !== 0 && unremoved.faults.includes('record missing on green'),
    `plant applied=${removalApplied}, exit=${String(unremoved.status)}, faults=${unremoved.faults.join(',') || 'none'}`,
    'the control must be seen failing on the fault it was written for, or a pass says nothing');
  writeFileSync(modulePath, source);

  // Restore the 3.9.1 render clock in the copy. The same render succeeds but
  // loses both fixed times and accepts malformed input.
  const commandPath = join(plantTree, 'src', 'cli', 'core_commands.ts');
  const commands = readFileSync(commandPath, 'utf8');
  const fixedClock = 'now: runStampClock(sourceDateEpoch, now)';
  const clockPlant = commands.split(fixedClock).length === 2;
  writeFileSync(commandPath, commands.replace(fixedClock, 'now'));
  const clockOut = join(work, 'clock-plant');
  const clockArgs = ['--candidate', 'build', '--max', '32', '--out', clockOut];
  const pinned = renderIn(ROOT, 'cli_core.ts', clockArgs, work, epoch);
  const pinnedText = pinned.status === 0 && read(clockOut) !== null ? text(clockOut) : null;
  const old = renderIn(plantTree, 'cli_core.ts', clockArgs, work, epoch);
  const oldStamp = read(clockOut);
  const oldOtherBytesMatch = pinnedText !== null && oldStamp !== null && timeless(text(clockOut)) === timeless(pinnedText);
  const clockBad = join(work, 'clock-plant-bad');
  const badBuild = buildIn('cli_core.ts', clockBad, { ...unsetEnv, SOURCE_DATE_EPOCH: badEpoch });
  const oldBad = renderIn(plantTree, 'cli_core.ts', ['--candidate', 'build', '--max', '32', '--out', clockBad], work, badEpoch);
  say('RR17_RESTORING_THE_OLD_CLOCK_BREAKS_EPOCH_PINNING_AND_REFUSAL',
    clockPlant && pinned.status === 0 && old.status === 0 && validTimes(oldStamp) && oldOtherBytesMatch && !at(oldStamp, fixedIso) &&
      badBuild.status === 1 && oldBad.status === 0 && read(clockBad) !== null && !refusedEpoch(oldBad, clockBad, badBuild.stderr),
    `plant applied=${clockPlant}, pinned/old exits=${pinned.status}/${old.status}, 3.9.1 clock path keeps other bytes=${oldOtherBytesMatch}, old malformed exit=${oldBad.status}`,
    'the old clock fails the fixed-time assertion and writes a record where the new refusal leaves no directory');

  // `--out` named through a link shallower than its target (issues #1770, #1775): the recorded argv replayed from a
  // sibling directory named through the same link renders the same bytes under this host's own link rule.
  {
    const outDeep = join(work, 'out-real', 'deep');
    mkdirSync(outDeep, { recursive: true });
    const outLink = join(work, 'out-link');
    symlinkSync(outDeep, outLink, 'dir');
    for (const entry of ['cli.ts', 'cli_core.ts']) {
      const out = join(outLink, `${entry}-a`);
      const first = renderIn(ROOT, entry, ['--candidate', 'build', '--max', '64', '--geometry', '--out', out], work, epoch);
      const stamp = read(out);
      const base = LINK_RULE === 'as-spelled' ? out : join(outDeep, `${entry}-a`);
      const faults = audit(stamp, base);
      const copy = join(outLink, `${entry}-b`);
      mkdirSync(copy);
      const again = stamp === null ? null : renderIn(ROOT, entry, stamp.argv, copy, epoch);
      const sameBytes = renderHashedFiles(out).length > 0 && contents(out) === contents(copy);
      const sameRecord = stamp !== null && read(copy) !== null && text(out) === text(copy);
      say('RR13_A_RECORD_THROUGH_A_LINKED_OUT_REPLAYS_UNDER_THE_HOST_RULE', first.status === 0 && faults.length === 0 && at(stamp, fixedIso) && again?.status === 0 && sameBytes && sameRecord,
        `${entry} (${LINK_RULE}): exit=${String(first.status)}, faults=${faults.join(',') || 'none'}, replay exit=${String(again?.status ?? null)}, identical=${sameBytes}, records equal=${sameRecord}`,
        'a render receipt written through a linked --out must replay from that --out under this platform\'s link rule');
      if (stamp === null) continue;
      const badCopy = join(outLink, `${entry}-bad-replay`);
      mkdirSync(badCopy);
      const badArgv = [...stamp.argv];
      badArgv[badArgv.indexOf('--candidate') + 1] = 'missing-candidate';
      const refused = renderIn(ROOT, entry, badArgv, badCopy, epoch);
      say('RR18_REPLAY_REJECTS_A_PLANTED_BAD_CANDIDATE_PATH',
        refused.status === 2 && refused.stderr.includes('missing-candidate') && read(badCopy) === null,
        `${entry} (${LINK_RULE}): planted replay exit=${refused.status}, receipt absent=${read(badCopy) === null}`,
        'the linked replay control must see a wrong candidate spelling fail before it writes a record');
    }
  }
  rmSync(work, { recursive: true, force: true });
}

/**
 * An output directory named through a link (issue #1773). `build` spells `skeleton.images` and the atlas's page names,
 * and `ingest` the rig spec's `images`, as relative paths from `--out`; computed on the text, `..` climbed out of the
 * linked directory and named a path that did not resolve from the real one, and the two spellings of one directory
 * wrote different bytes. The control makes its own link — two levels shallower than its target, so a climb through it
 * lands somewhere else — and holds both spellings to one set of bytes that resolves from the real directory.
 */
function linkedOutControls(say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  const work = mkdtempSync(join(harnessTemp(), 'rigc-linked-out-'));
  const fixture = join(work, 'fixture');
  cpSync(join(ROOT, 'gallery', 'nod'), fixture, { recursive: true });
  const deep = join(work, 'real', 'deep');
  mkdirSync(deep, { recursive: true });
  const link = join(work, 'link');
  symlinkSync(deep, link, 'dir');
  const FILES = ['skeleton.json', 'skeleton.atlas', 'skeleton.model.json'];
  const bytesOf = (dir: string, files: readonly string[]): string[] => files.map((file) => existsSync(join(dir, file)) ? readFileSync(join(dir, file), 'utf8') : '(absent)');
  // What a reader in the real directory finds: the parts directory `images` names, and the first page the atlas names.
  const resolves = (dir: string): boolean => {
    if (!existsSync(join(dir, 'skeleton.json'))) return false;
    const images = (JSON.parse(readFileSync(join(dir, 'skeleton.json'), 'utf8')) as { skeleton: { images?: string } }).skeleton.images;
    const page = readFileSync(join(dir, 'skeleton.atlas'), 'utf8').split('\n')[0];
    return images !== undefined && existsSync(join(dir, images, 'head.png')) && existsSync(join(dir, page));
  };
  const buildBoth = (root: string, entry: string, name: string): { linked: number | null; real: number | null; same: boolean; found: boolean } => {
    const args = (out: string): string[] => ['build', '--rig', join(fixture, 'rig.json'), '--motion', join(fixture, 'motion.json'), '--out', out];
    const linked = runEntryIn(root, entry, args(join(link, name)), ROOT);
    const viaLink = bytesOf(join(deep, name), FILES);
    const found = resolves(join(deep, name));
    rmSync(join(deep, name), { recursive: true, force: true });
    const real = runEntryIn(root, entry, args(join(deep, name)), ROOT);
    const same = JSON.stringify(viaLink) === JSON.stringify(bytesOf(join(deep, name), FILES)) && !viaLink.includes('(absent)');
    return { linked: linked.status, real: real.status, same, found };
  };
  for (const entry of ['cli.ts', 'cli_core.ts']) {
    const r = buildBoth(ROOT, entry, `build-${entry}`);
    say('LO01_A_BUILD_THROUGH_A_LINKED_OUT_WRITES_THE_BYTES_OF_THE_REAL_PATH', r.linked === 0 && r.real === 0 && r.same && r.found,
      `${entry}: exit through the link=${String(r.linked)}, through the real path=${String(r.real)}, ${FILES.join(', ')} identical=${r.same}, images and first page resolve from the real directory=${r.found}`,
      'one directory under two spellings is one build: the paths it writes are read from where the files really are');
  }
  // `ingest` restates the rig spec's `images` from its `--out` by the same arithmetic.
  {
    const built = join(work, 'built');
    const ran = runEntryIn(ROOT, 'cli.ts', ['build', '--rig', join(fixture, 'rig.json'), '--motion', join(fixture, 'motion.json'), '--out', built], ROOT);
    const ingestTo = (out: string): { status: number | null; rig: string } => {
      const run = runEntryIn(ROOT, 'cli.ts', ['ingest', join(built, 'skeleton.json'), '--images', join(fixture, 'parts'), '--out', out], ROOT);
      return { status: run.status, rig: existsSync(join(out, 'rig.json')) ? readFileSync(join(out, 'rig.json'), 'utf8') : '(absent)' };
    };
    const viaLink = ingestTo(join(link, 'specs'));
    const images = viaLink.rig === '(absent)' ? undefined : (JSON.parse(viaLink.rig) as { images?: string }).images;
    const found = images !== undefined && existsSync(join(deep, 'specs', images, 'head.png'));
    rmSync(join(deep, 'specs'), { recursive: true, force: true });
    const viaReal = ingestTo(join(deep, 'specs'));
    say('LO02_INGEST_THROUGH_A_LINKED_OUT_WRITES_THE_IMAGES_OF_THE_REAL_PATH', ran.status === 0 && viaLink.status === 0 && viaReal.status === 0 && viaLink.rig === viaReal.rig && found,
      `build exit=${String(ran.status)}, ingest exit through the link=${String(viaLink.status)}, through the real path=${String(viaReal.status)}, rig.json identical=${viaLink.rig === viaReal.rig}, images ${JSON.stringify(images ?? null)} resolves from the real directory=${found}`,
      'the rig spec\'s images is a path from the directory it is written in, so it is computed from where that directory really is');
  }
  // Planted: the plain arithmetic restored at the door `build`'s paths come in by makes LO01 fail.
  const plantTree = absentTree(join(work, 'plant-tree'));
  rmSync(join(plantTree, 'node_modules'), { recursive: true });
  symlinkSync(join(ROOT, 'node_modules'), join(plantTree, 'node_modules'), 'dir');
  const modulePath = join(plantTree, 'src', 'cli', 'shared.ts');
  const source = readFileSync(modulePath, 'utf8');
  const doorLine = '      outDir: spelledDir(flags.out),\n';
  const applied = source.split(doorLine).length === 2;
  writeFileSync(modulePath, source.replace(doorLine, '      outDir: resolve(flags.out),\n'));
  const planted = buildBoth(plantTree, 'cli_core.ts', 'build-planted');
  say('LO03_THE_PLAIN_ARITHMETIC_RESTORED_FAILS_LO01', applied && planted.linked === 0 && planted.real === 0 && !planted.same && !planted.found,
    `plant applied=${applied}, exit through the link=${String(planted.linked)}, through the real path=${String(planted.real)}, identical=${planted.same}, resolves=${planted.found}`,
    'the control must be seen failing on the fault it was written for, or a pass says nothing');

  // Platform link rule (issue #1775): this host's own rule on `build --report`'s receipt, and the win32 rule
  // (`as-spelled`) modelled on every host — with the other platform's rule planted in a source copy to fail it.
  {
    interface RunStampRows {
      inputs: Array<{ role: string; path: string }>;
      outputs: Array<{ path: string }>;
    }
    interface RenderStampRows {
      argv: string[];
      started_at: string;
      finished_at: string;
      inputs: Array<{ role: string; path: string; sha256: string }>;
      outputs: Array<{ path: string; sha256: string }>;
    }
    const stampResolves = (base: string, stampPath: string): boolean => {
      if (!existsSync(stampPath)) return false;
      const stamp = JSON.parse(readFileSync(stampPath, 'utf8')) as RunStampRows;
      const rows = [...stamp.inputs, ...stamp.outputs];
      return rows.length > 0 && rows.every((row) => !isAbsolute(row.path) && !row.path.includes('\\') && existsSync(join(base, row.path)));
    };
    const ruleExpected = process.platform === 'win32' ? 'as-spelled' : 'through-links';
    const tableOk = LINK_RULE === ruleExpected && linkRuleFor('win32') === 'as-spelled' && linkRuleFor('linux') === 'through-links' && linkRuleFor('darwin') === 'through-links';
    for (const entry of ['cli.ts', 'cli_core.ts']) {
      const spelledOut = join(link, `host-${entry}`);
      const realOut = join(deep, `host-${entry}`);
      const report = join(link, `host-${entry}.report.json`);
      const ran = runEntryIn(ROOT, entry, ['build', '--rig', join(fixture, 'rig.json'), '--motion', join(fixture, 'motion.json'), '--out', spelledOut, '--report', report], ROOT);
      const base = LINK_RULE === 'as-spelled' ? spelledOut : realOut;
      const ok = tableOk && ran.status === 0 && resolves(base) && stampResolves(base, join(realOut, RUN_STAMP_FILE));
      say('LO04_THE_HOST_LINK_RULE_HOLDS_FOR_THIS_PLATFORM', ok,
        `${entry} (${process.platform} -> ${LINK_RULE}): exit=${String(ran.status)}, rule table=${tableOk}, resolves from ${LINK_RULE} base=${resolves(base)}, run.json rows resolve=${stampResolves(base, join(realOut, RUN_STAMP_FILE))}`,
        'each host spells written relative paths by its own platform rule, including --report in run.json');
    }

    // Anchor the win32 model under `realpathSync(work)` so an OS link above `work` (macOS `/var` -> `/private/var`)
    // does not mix into the child's `process.cwd()`: the only link between the paths is `realLink` -> `realDeep`, two
    // levels shallower than its target, modelling a Windows junction under a working directory spelled through it.
    const realWork = realpathSync(work);
    const realFixture = join(realWork, 'fixture');
    const realBuilt = join(realWork, 'built');
    const realDeep = join(realWork, 'real', 'deep');
    const realLink = join(realWork, 'link');
    const digest = (file: string): string => createHash('sha256').update(readFileSync(file)).digest('hex');
    const contents = (dir: string): string => JSON.stringify(renderHashedFiles(dir).map((file) => [file, digest(join(dir, file))]));
    const timeless = (r: RenderStampRows | null): string => r === null ? '(none)' : JSON.stringify({ ...r, started_at: 'T', finished_at: 'T' });
    const winTree = absentTree(join(realWork, 'win-tree'));
    rmSync(join(winTree, 'node_modules'), { recursive: true });
    symlinkSync(join(ROOT, 'node_modules'), join(winTree, 'node_modules'), 'dir');
    const rulesPath = join(winTree, 'src', 'written_path.ts');
    const rulesSource = readFileSync(rulesPath, 'utf8');
    const ruleLine = 'export const LINK_RULE: LinkRule = linkRuleFor(process.platform);';
    const winApplied = rulesSource.split(ruleLine).length === 2;

    // A sibling alias keeps the writer's lexical depth on Windows. On POSIX the alias's depth differs
    // from the physical directory's, so an old lexical reader climbs past the only copy of the art.
    const peer = join(realWork, 'link-peer');
    symlinkSync(realDeep, peer, process.platform === 'win32' ? 'junction' : 'dir');
    const readBuild = (root: string, candidate: string, tag: string) => {
      const render = (entry: string, poser: string) => {
        const out = join(realWork, `${tag}-${poser}`);
        const run = runEntryIn(root, entry, ['render', '--candidate', candidate, '--poser', poser, '--animation', 'idle', '--fps', '1', '--max', '32', '--out', out], realWork);
        return { run, out };
      };
      const core = render('cli_core.ts', 'core');
      const spine = render('cli.ts', 'spine');
      const out = join(realWork, `${tag}-repack`);
      const run = runEntryIn(root, 'cli_core.ts', ['repack', candidate, '--out', out], realWork);
      return { core, spine, repack: { run, out } };
    };
    type BuildReads = ReturnType<typeof readBuild>;
    const readExits = ({ core, spine, repack }: BuildReads): string =>
      `core render=${core.run.status}, Spine render=${spine.run.status}, repack=${repack.run.status}`;
    const readsGreen = ({ core, spine, repack }: BuildReads): boolean =>
      [core, spine].every(({ run, out }) => run.status === 0 && renderHashedFiles(out).some((file) => file.endsWith('.png'))) &&
      repack.run.status === 0 && /\(a\) regions: (\d+) of \1 pixel-identical/.test(repack.run.stdout) &&
      repack.run.stdout.includes('(b) skeleton.json: byte-identical') &&
      repack.run.stdout.includes('(c) gate: green') && existsSync(join(repack.out, MODEL_DOCUMENT_FILE));
    const sameReads = (a: BuildReads, b: BuildReads): boolean =>
      readsGreen(a) && readsGreen(b) && contents(a.core.out) === contents(b.core.out) && contents(a.spine.out) === contents(b.spine.out) &&
      bytesApart(buildBytes(a.repack.out), buildBytes(b.repack.out)).length === 0;
    const pageMissing = (reads: BuildReads, path: string): boolean =>
      reads.core.run.status === 2 && reads.spine.run.status === 2 && reads.repack.run.status === 1 &&
      [reads.core, reads.spine, reads.repack].every(({ run, out }) =>
        run.stderr.includes(path) && !existsSync(out));
    const firstPage = (candidate: string): string => {
      const atlas = join(candidate, 'skeleton.atlas');
      return existsSync(atlas) ? parseAtlasText(readFileSync(atlas, 'utf8')).pages[0]?.name ?? '' : '';
    };
    const pageAtOnly = (goodBase: string, badBase: string, page: string): boolean =>
      page.startsWith('../') && existsSync(resolve(goodBase, page)) && !existsSync(resolve(badBase, page));
    const validateBuild = (root: string, candidate: string): ReturnType<typeof runEntryIn> =>
      runEntryIn(root, 'cli.ts', ['validate', candidate], realWork);
    const validationGreen = (validated: ReturnType<typeof runEntryIn>): boolean =>
      validated.status === 0 && validated.stdout.includes('PASS  A17_ATLAS_PAGE_FILES_EXIST') && validated.stdout.includes('PASS  A06_ATLAS_PAGE_SIZE_MATCHES_PNG');

    const exerciseAsSpelled = (root: string, tag: string, entries: readonly string[]): { buildOk: boolean; ingestOk: boolean; renderOk: boolean } => {
      let buildOk = true;
      let renderOk = true;
      for (const entry of entries) {
        const spelledOut = join(realLink, `${tag}-build-${entry}`);
        const deepOut = join(realDeep, `${tag}-build-${entry}`);
        const report = join(realLink, `${tag}-${entry}.report.json`);
        const builtRun = runEntryIn(root, entry, ['build', '--rig', join(realFixture, 'rig.json'), '--motion', join(realFixture, 'motion.json'), '--out', spelledOut, '--report', report], realWork);
        // Under Windows `..` collapses textually on the spelled path (`join(spelledOut, ...)`), climbing beside the junction.
        buildOk = buildOk && builtRun.status === 0 && resolves(spelledOut) && !resolves(deepOut) && stampResolves(spelledOut, join(deepOut, RUN_STAMP_FILE));

        const spelledRender = join(realLink, `${tag}-render-${entry}`);
        const renderRun = runEntryIn(root, entry, ['render', '--candidate', 'built', '--max', '64', '--geometry', '--out', join('link', `${tag}-render-${entry}`)], realWork);
        const stampFile = join(spelledRender, RENDER_RUN_FILE);
        const stamp = existsSync(stampFile) ? JSON.parse(readFileSync(stampFile, 'utf8')) as RenderStampRows : null;
        const rowsResolve = stamp !== null && [...stamp.inputs, ...stamp.outputs].every((row) => !isAbsolute(row.path) && !row.path.includes('\\') && existsSync(join(spelledRender, row.path)));
        // On Windows a process started in `link/<dir>` keeps that two-segment spelling as its cwd and collapses `..`
        // textually, landing at the same place a two-segment directory under `realWork` does on every host.
        const spelledCwd = join(realWork, 'spelled-cwd', `${tag}-${entry}`);
        mkdirSync(spelledCwd, { recursive: true });
        const replay = stamp === null ? null : runEntryIn(root, entry, ['render', ...stamp.argv], spelledCwd);
        const replayStamp = existsSync(join(spelledCwd, RENDER_RUN_FILE)) ? JSON.parse(readFileSync(join(spelledCwd, RENDER_RUN_FILE), 'utf8')) as RenderStampRows : null;
        const sameBytes = renderHashedFiles(spelledRender).length > 0 && contents(spelledRender) === contents(spelledCwd);
        renderOk = renderOk && renderRun.status === 0 && rowsResolve && replay?.status === 0 && sameBytes && timeless(stamp) === timeless(replayStamp);
      }
      const spelledSpecs = join(realLink, `${tag}-specs`);
      const ingestRun = runEntryIn(root, 'cli.ts', ['ingest', join(realBuilt, 'skeleton.json'), '--images', join(realFixture, 'parts'), '--out', spelledSpecs], realWork);
      const rigText = existsSync(join(spelledSpecs, 'rig.json')) ? readFileSync(join(spelledSpecs, 'rig.json'), 'utf8') : null;
      const images = rigText === null ? undefined : (JSON.parse(rigText) as { images?: string }).images;
      const ingestOk = ingestRun.status === 0 && images !== undefined && existsSync(join(spelledSpecs, images, 'head.png')) && !existsSync(join(realDeep, `${tag}-specs`, images, 'head.png'));
      return { buildOk, ingestOk, renderOk };
    };

    writeFileSync(rulesPath, rulesSource.replace(ruleLine, "export const LINK_RULE: LinkRule = linkRuleFor('win32');"));
    const win = exerciseAsSpelled(winTree, 'win32', ['cli.ts', 'cli_core.ts']);
    say('LO05_THE_WIN32_LINK_RULE_MODELS_AS_SPELLED_ACROSS_BUILD_INGEST_AND_RENDER', winApplied && win.buildOk && win.ingestOk && win.renderOk,
      `applied=${winApplied}, build=${win.buildOk}, ingest=${win.ingestOk}, render+replay=${win.renderOk}`,
      'on Windows `..` resolves textually beside a junction, so written relative paths must be computed from the paths as spelled');
    const modeledName = 'win32-build-cli_core.ts';
    const modeled = join(peer, modeledName);
    const modeledPhysical = join(realDeep, modeledName);
    const modeledPage = firstPage(modeled);
    const asSpelledOnly = pageAtOnly(modeled, modeledPhysical, modeledPage);
    const winReads = readBuild(winTree, modeled, 'read-win32');
    const winValidation = validateBuild(winTree, modeled);
    writeFileSync(rulesPath, rulesSource.replace(ruleLine, "export const LINK_RULE: LinkRule = linkRuleFor('linux');"));
    const other = exerciseAsSpelled(winTree, 'other', ['cli_core.ts']);
    say('LO06_THE_OTHER_PLATFORM_RULE_PLANTED_FAILS_THE_WIN32_MODEL', winApplied && !other.buildOk && !other.ingestOk && !other.renderOk,
      `applied=${winApplied}, build=${other.buildOk}, ingest=${other.ingestOk}, render+replay=${other.renderOk}`,
      'planting through-links into the win32 model climbs one level too many on build, ingest and render replay, reproducing issue #1775');

    const hostName = 'host-cli_core.ts';
    const hostWritten = join(realLink, hostName);
    const hostAlias = join(peer, hostName);
    const hostPhysical = join(realDeep, hostName);
    const hostPage = firstPage(hostWritten);
    const hostHasArt = LINK_RULE === 'as-spelled' ? pageAtOnly(hostWritten, hostPhysical, hostPage) : pageAtOnly(hostPhysical, hostAlias, hostPage);
    const hostRead = readBuild(ROOT, hostWritten, 'read-host-linked');
    const aliasRead = readBuild(ROOT, hostAlias, 'read-host-peer');
    const sameHost = sameReads(hostRead, aliasRead);
    say('LO07_READERS_FOLLOW_THE_HOST_BASE_OF_A_LINK_WRITTEN_BUILD', hostHasArt && sameHost,
      `${LINK_RULE}: page at writer's base only=${hostHasArt}, writer (${readExits(hostRead)}), sibling alias (${readExits(aliasRead)}), outputs identical=${sameHost}`,
      'a linked --out writes page names using the host rule, and the sibling alias resolves those same names from the corresponding base');

    if (LINK_RULE === 'through-links') {
      const physicalName = 'build-cli_core.ts';
      const physical = join(realDeep, physicalName);
      const alias = join(peer, physicalName);
      const separated = pageAtOnly(physical, alias, firstPage(physical));
      const physicalRead = readBuild(ROOT, physical, 'read-host-physical');
      const physicalAliasRead = readBuild(ROOT, alias, 'read-host-physical-peer');
      const same = sameReads(physicalRead, physicalAliasRead);
      say('LO08_A_PHYSICAL_BUILD_READ_THROUGH_AN_ALIAS_KEEPS_ITS_PAGES', separated && same,
        `page at physical base only=${separated}, physical (${readExits(physicalRead)}), alias (${readExits(physicalAliasRead)}), outputs identical=${same}`,
        'a POSIX reader can enter an existing build through an alias because the writer used the physical directory');
    }

    const hostValidation = validateBuild(ROOT, hostAlias);
    const editorOut = join(realWork, 'read-host-editor');
    const editor = runEntryIn(ROOT, 'tools/editor_roundtrip.ts', ['--build', hostAlias, '--out', editorOut, '--editor', join(realWork, 'missing-editor')], realWork);
    const editorFoundImages = editor.status === 1 && editor.stderr.includes('atlas names its pages by path, not by filename') && !existsSync(editorOut);
    say('LO09_VALIDATE_AND_EDITOR_IMAGES_PREFLIGHT_FOLLOW_THE_HOST_BASE', hostHasArt && validationGreen(hostValidation) && editorFoundImages,
      `validate exit=${hostValidation.status}, editor preflight exit=${editor.status}: ${editor.stderr.trim().split('\n')[0]}`,
      'validate measures page presence and size, and the editor tool finds the loose images before refusing an atlas whose external pages cannot travel with the export');

    say('LO10_THE_WIN32_MODEL_READS_PAGES_FROM_THE_JUNCTION_SPELLING', winApplied && win.buildOk && asSpelledOnly && readsGreen(winReads) && validationGreen(winValidation),
      `rule planted=${winApplied}, page at lexical base only=${asSpelledOnly}, ${readExits(winReads)}, validate=${winValidation.status}`,
      'reading through a junction on Windows keeps the lexical base even when the physical directory is at another depth');

    const otherReads = readBuild(winTree, modeled, 'read-other');
    const wrongWinPage = resolve(modeledPhysical, modeledPage);
    const otherValidation = validateBuild(winTree, modeled);
    const validationRed = otherValidation.status === 1 &&
      otherValidation.stdout.includes('FAIL  A17_ATLAS_PAGE_FILES_EXIST') && otherValidation.stdout.includes(wrongWinPage);
    say('LO11_THROUGH_LINKS_READERS_REFUSE_THE_SAME_FROZEN_WIN32_BUILD',
      winApplied && asSpelledOnly && readsGreen(winReads) && pageMissing(otherReads, wrongWinPage) && validationRed,
      `${readExits(otherReads)}, all name the missing page ${wrongWinPage} and leave no output=${pageMissing(otherReads, wrongWinPage)}, A17 red=${validationRed}`,
      'switching only the reader to through-links makes it look for the same written page names beside the physical target');

    // Keep LO06's through-links build frozen, even on Windows. Change only the two read sites in a separate copy.
    const lexicalTree = absentTree(join(realWork, 'lexical-tree'));
    rmSync(join(lexicalTree, 'node_modules'), { recursive: true });
    symlinkSync(join(ROOT, 'node_modules'), join(lexicalTree, 'node_modules'), 'dir');
    if (process.platform === 'win32') {
      writeFileSync(join(lexicalTree, 'src', 'written_path.ts'), rulesSource.replace(ruleLine, "export const LINK_RULE: LinkRule = linkRuleFor('linux');"));
    }
    const through = join(peer, 'other-build-cli_core.ts');
    const throughPhysical = join(realDeep, 'other-build-cli_core.ts');
    const throughPage = firstPage(through);
    const throughOnly = pageAtOnly(throughPhysical, through, throughPage);
    const before = readBuild(lexicalTree, through, 'read-through');
    const plantLine = (file: string, line: string, lexical: string, addResolve = false): boolean => {
      const path = join(lexicalTree, 'src', file);
      const source = readFileSync(path, 'utf8');
      const anchor = `\n${line}\n`;
      if (source.split(anchor).length !== 2) return false;
      const changed = source.replace(anchor, `\n${lexical}\n`);
      writeFileSync(path, addResolve ? `import { resolve } from 'node:path';\n${changed}` : changed);
      return true;
    };
    const renderPlanted = plantLine('render_shared.ts', '    const path = atlasPagePath(atlasDir, name);', '    const path = join(atlasDir, name);');
    const repackPlanted = plantLine('repack.ts', '    const path = resolveWrittenPath(atlasDir, page.name);', '    const path = resolve(atlasDir, page.name);', true);
    const lexical = readBuild(lexicalTree, through, 'read-lexical');
    const wrongPage = resolve(through, throughPage);
    say('LO12_LEXICAL_LOOKUP_PLANTED_IN_A_COPY_REFUSES_THE_THROUGH_LINKS_BUILD',
      winApplied && renderPlanted && repackPlanted && throughOnly && readsGreen(before) && pageMissing(lexical, wrongPage),
      `render plant=${renderPlanted}, repack plant=${repackPlanted}, baseline (${readExits(before)}), lexical (${readExits(lexical)}), all name the missing page and leave no output=${pageMissing(lexical, wrongPage)}`,
      'restoring either reader\'s lexical lookup misses the existing page through the alias');
  }
  rmSync(work, { recursive: true, force: true });
}

/** Follow the flag bags from the live registrations into the handlers and the readers they call. */
function cliFlagReads(sourceOverride?: { path: string; text: string }): {
  reads: Map<string, ReadonlySet<string>>;
  faults: string[];
} {
  const registries = new Map([
    ['CORE_COMMAND_RUNS', ['cli.ts', 'cli_core.ts']],
    ['CORE_ENTRY_RUNS', ['cli_core.ts']],
    ['SPINE_COMMAND_RUNS', ['cli.ts']],
  ]);
  const files = ['src/cli/core_commands.ts', 'src/cli/spine_commands.ts', 'src/cli/shared.ts', 'src/cli/repack.ts'];
  const options: ts.CompilerOptions = {
    noLib: true,
    noResolve: true,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
  };
  const host = ts.createCompilerHost(options);
  const readFile = host.readFile;
  host.readFile = (path) => sourceOverride !== undefined && resolve(path) === sourceOverride.path
    ? sourceOverride.text
    : readFile.call(host, path);
  const program = ts.createProgram(files.map((file) => join(ROOT, file)), options, host);
  const checker = program.getTypeChecker();
  const faults: string[] = [];
  const reads = new Map<string, ReadonlySet<string>>();
  const declarationOf = (node: ts.Identifier): ts.Declaration | undefined => {
    const symbol = checker.getSymbolAtLocation(node);
    if (symbol === undefined) return undefined;
    return (symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol).valueDeclaration;
  };
  const nameOf = (node: ts.Node): string | undefined =>
    ts.isIdentifier(node) || ts.isStringLiteralLike(node) ? node.text : undefined;
  const bag = (node: ts.Node): boolean =>
    ts.isIdentifier(node) && (node.text === 'flags' || node.text === 'lists');

  const inspect = (
    root: ts.Node,
    label: string,
    names: Set<string>,
    supplied: ReadonlyMap<ts.Declaration, string[]>,
    ancestors: ReadonlySet<ts.Node>,
  ): void => {
    if (ancestors.has(root)) return;
    const visited = new Set(ancestors).add(root);
    const keyNames = (node: ts.Node): string[] => {
      if (ts.isStringLiteralLike(node)) return [node.text];
      if (ts.isAsExpression(node)) return keyNames(node.expression);
      if (ts.isArrayLiteralExpression(node)) return node.elements.flatMap(keyNames);
      if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
        const { expression, name } = node.expression;
        if (name.text === 'sort' && node.arguments.length === 0) return keyNames(expression);
        // A conflict table can supply the keys to a loop over the caller's flags.
        const table = node.arguments[0];
        if (name.text === 'keys' && expression.getText() === 'Object' && table !== undefined && ts.isIdentifier(table)) {
          const declaration = declarationOf(table);
          if (declaration && ts.isVariableDeclaration(declaration) && declaration.initializer && ts.isObjectLiteralExpression(declaration.initializer)) {
            return declaration.initializer.properties.flatMap(({ name: key }) => {
              if (key === undefined) return [];
              if (ts.isComputedPropertyName(key)) return keyNames(key.expression);
              const name = nameOf(key);
              return name === undefined ? [] : [name];
            });
          }
        }
      }
      if (!ts.isIdentifier(node)) return [];
      const declaration = declarationOf(node);
      if (declaration === undefined) return [];
      const given = supplied.get(declaration);
      if (given !== undefined) return given;
      if (!ts.isVariableDeclaration(declaration)) return [];
      if (declaration.initializer !== undefined) return keyNames(declaration.initializer);
      const loop = declaration.parent.parent;
      return ts.isForOfStatement(loop) ? keyNames(loop.expression) : [];
    };
    const visit = (node: ts.Node): void => {
      if (ts.isPropertyAccessExpression(node) && bag(node.expression)) names.add(node.name.text);
      if (ts.isElementAccessExpression(node) && bag(node.expression)) {
        const keys = keyNames(node.argumentExpression);
        if (keys.length === 0) faults.push(`${label}: cannot resolve ${node.getText()} in ${basename(node.getSourceFile().fileName)}`);
        for (const key of keys) names.add(key);
      }
      if (ts.isVariableDeclaration(node) && node.initializer !== undefined && bag(node.initializer)) {
        const unresolvedBinding = (binding: ts.Node): void => {
          faults.push(`${label}: cannot resolve flag binding ${binding.getText()} in ${basename(node.getSourceFile().fileName)}`);
        };
        if (ts.isObjectBindingPattern(node.name)) {
          for (const element of node.name.elements) {
            const key = element.propertyName ?? element.name;
            const keys = ts.isComputedPropertyName(key)
              ? keyNames(key.expression)
              : [ts.isNumericLiteral(key) ? key.text : nameOf(key)];
            if (element.dotDotDotToken !== undefined || keys.length !== 1 || keys[0] === undefined) {
              unresolvedBinding(element);
            } else {
              names.add(keys[0]);
            }
          }
        } else {
          unresolvedBinding(node.name);
        }
      }
      if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) &&
          node.arguments.some((arg) => bag(arg) || nameOf(arg) === 'args')) {
        const callee = declarationOf(node.expression);
        if (callee && ts.isFunctionDeclaration(callee) && callee.body !== undefined) {
          const given = new Map(callee.parameters.map((param, index) =>
            [param, node.arguments[index] === undefined ? [] : keyNames(node.arguments[index])] as const,
          ));
          inspect(callee.body, label, names, given, visited);
        } else {
          faults.push(`${label}: cannot follow the flag bag into ${node.expression.text}`);
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(root);
  };

  for (const file of program.getRootFileNames()) {
    const source = program.getSourceFile(file);
    if (source === undefined) {
      faults.push(`missing CLI source ${basename(file)}`);
      continue;
    }
    for (const statement of source.statements) {
      if (!ts.isVariableStatement(statement)) continue;
      for (const binding of statement.declarationList.declarations) {
        const entries = registries.get(nameOf(binding.name) ?? '');
        if (entries === undefined) continue;
        if (binding.initializer === undefined || !ts.isObjectLiteralExpression(binding.initializer)) {
          faults.push(`${binding.name.getText()} does not register commands in an object literal`);
          continue;
        }
        for (const member of binding.initializer.properties) {
          const command = member.name === undefined ? undefined : nameOf(member.name);
          if (command === undefined || !ts.isPropertyAssignment(member)) {
            faults.push(`cannot read registered command ${member.getText()}`);
            continue;
          }
          const names = new Set<string>();
          inspect(member.initializer, command, names, new Map(), new Set());
          for (const entry of entries) {
            const key = `${entry} ${command}`;
            if (reads.has(key)) faults.push(`${key}: duplicate registration`);
            reads.set(key, names);
          }
        }
      }
    }
  }
  return { reads, faults };
}

function cliFlagControls(say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  const entries = [
    { entry: 'cli.ts', docs: entryCommands(true) },
    { entry: 'cli_core.ts', docs: entryCommands(false) },
  ];
  const delegationFaults = (docs: readonly (typeof COMMANDS)[number][]): string[] =>
    docs.flatMap((doc) => (doc.delegateFlags === true) === (doc.name === 'review')
      ? []
      : [`${doc.name}: ${doc.delegateFlags === true ? 'unexpected flag delegation' : 'missing flag delegation'}`]);
  const plantedDelegation = delegationFaults(COMMANDS.map((doc) => doc.name === 'diff' ? { ...doc, delegateFlags: true } : doc));
  const delegation = [
    ...entries.flatMap(({ entry, docs }) => delegationFaults(docs).map((fault) => `${entry} ${fault}`)),
    ...(plantedDelegation.join('\n') === 'diff: unexpected flag delegation' ? [] : [`second delegate plant: ${plantedDelegation.join('; ') || 'no fault'}`]),
  ];
  say(
    'CLI124_REVIEW_ALONE_DELEGATES_FLAGS_AND_A_SECOND_DELEGATE_IS_RED',
    delegation.length === 0,
    probeDetail(delegation.length === 0, delegation, 'both command tables mark review alone; marking diff too faults by name; RV09 holds review’s argv and exit'),
    'delegation bypasses core’s flag check, so accidentally marking another command must be visible even if its probe would otherwise be skipped',
  );

  const sentinel = '--selftest-unknown-flag';
  const probeArgs = (command: string): string[] =>
    [command, ...(command === 'skills' ? ['install'] : []), sentinel, 'value'];
  const refusalFault = (label: string, run: ReturnType<typeof runEntryIn>): string | null => {
    const first = run.stderr?.split('\n')[0] ?? '';
    const namesUnknownFlag = first.includes(sentinel) &&
      /(?:unknown|unrecognized|unexpected|unsupported) (?:flag|option)|takes no|takes only|does not take|is not one of them/.test(first);
    return run.status === 2 && namesUnknownFlag && run.stdout === ''
      ? null
      : `${label}: exit ${String(run.status)}, stdout ${JSON.stringify(run.stdout?.split('\n')[0])}, stderr ${JSON.stringify(first)}`;
  };

  const work = mkdtempSync(join(harnessTemp(), 'rigc-unknown-flag-'));
  try {
    const faults: string[] = [];
    let probes = 0;
    for (const { entry, docs } of entries) {
      for (const doc of docs) {
        if (doc.name === 'review') continue;
        if (doc.flags.includes(sentinel.slice(2))) {
          faults.push(`${entry} ${doc.name}: ${sentinel} is declared and cannot probe rejection`);
          continue;
        }
        probes++;
        const fault = refusalFault(`${entry} ${doc.name}`, runEntryIn(ROOT, entry, probeArgs(doc.name), work));
        if (fault !== null) faults.push(fault);
      }
    }
    const written = readdirSync(work);
    if (written.length > 0) faults.push(`refused subprocesses wrote ${written.join(', ')}`);
    say(
      'CLI125_EACH_COMMAND_OWNING_FLAGS_REFUSES_AN_UNKNOWN_FLAG_BY_NAME',
      faults.length === 0,
      probeDetail(faults.length === 0, faults, `${probes} command/entry pairs exit 2 naming ${sentinel}, with empty stdout and no writes`),
      'a missing required argument can also exit 2, so the first diagnostic must identify the unknown flag itself',
    );

    // The refusal of `render --sets` / `--set` says where attachment sets are applied (issue #1848), and no other flag's or command's does.
    const setsClause = '; attachment sets are applied by the player (@rig-c/play, setSets), and a sheet for a set is rendered there';
    const setsFault = (label: string, run: ReturnType<typeof runEntryIn>, wanted: string): string | null => {
      const first = run.stderr?.split('\n')[0] ?? '';
      return run.status === 2 && run.stdout === '' && first === wanted
        ? null
        : `${label}: exit ${String(run.status)}, first line ${JSON.stringify(first)}, wanted ${JSON.stringify(wanted)}`;
    };
    const setsFaults: string[] = [];
    for (const { entry, docs } of entries) {
      for (const [command, flag, clause] of [
        ['render', '--sets', setsClause],
        ['render', '--set', setsClause],
        ['render', sentinel, ''],
        ['diff', '--sets', ''],
      ]) {
        const declared = docs.find((doc) => doc.name === command)?.flags ?? [];
        const wanted = `rigc: ${command} takes no ${flag}; it takes --${[...declared, 'help'].join(', --')}`;
        const run = runEntryIn(ROOT, entry, [command, flag, 'blue'], work);
        const fault = setsFault(`${entry} ${command} ${flag}`, run, wanted + clause);
        if (fault !== null) setsFaults.push(fault);
        if (clause !== '' && setsFault('plant', run, wanted) === null) setsFaults.push(`${entry} ${command} ${flag}: the refusal without the clause passes`);
      }
    }
    const setsWritten = readdirSync(work);
    if (setsWritten.length > 0) setsFaults.push(`refused subprocesses wrote ${setsWritten.join(', ')}`);
    say(
      'CLI128_RENDER_SETS_REFUSAL_SAYS_WHERE_ATTACHMENT_SETS_ARE_APPLIED',
      setsFaults.length === 0,
      probeDetail(setsFaults.length === 0, setsFaults, 'render --sets and --set exit 2 on both entries with the clause at the end of the first line; render with another unknown flag and diff --sets carry no clause; nothing written'),
      'issue #1848: a refusal that only names the flag leaves the caller asking core for what the player does',
    );

    // Admit the test flag for diff on this child only, through the same declaration the dispatcher reads.
    const bypassScript = `
      import { COMMANDS } from ${JSON.stringify(join(ROOT, 'src', 'cli', 'shared.ts'))};
      COMMANDS.find((doc) => doc.name === 'diff').flags.push(${JSON.stringify(sentinel.slice(2))});
      process.argv.splice(1, Infinity, 'cli_core.ts', ...${JSON.stringify(probeArgs('diff'))});
      await import(${JSON.stringify(join(ROOT, 'cli_core.ts'))});
    `;
    const bypass = spawnSync(process.execPath, ['-e', bypassScript], { cwd: work, encoding: 'utf8' });
    const bypassFault = refusalFault('cli_core.ts diff', bypass);
    const reachedBody = bypass.status === 2 && bypass.stderr?.startsWith('rigc: diff takes two paths:');
    say(
      'CLI126_AN_UNKNOWN_FLAG_LET_THROUGH_ON_ONE_COMMAND_IS_RED',
      bypassFault !== null && reachedBody,
      reachedBody && bypassFault !== null
        ? 'diff’s body still exits 2 on missing paths, and CLI125’s judge catches the missing unknown-flag diagnostic'
        : `diff bypass did not reach the expected refusal: ${bypassFault ?? 'judge accepted it'}`,
      'the subprocess probe distinguishes its own refusal from an unrelated exit 2 after a flag has been admitted',
    );
  } finally {
    rmSync(work, { recursive: true, force: true });
  }

  const audit = ({ reads, faults }: ReturnType<typeof cliFlagReads>): string[] => [
    ...faults,
    ...entries.flatMap(({ entry, docs }) => docs.flatMap((doc) => {
      const label = `${entry} ${doc.name}`;
      const names = reads.get(label);
      if (names === undefined) return [`${label}: no registered command inspected`];
      return [...names].filter((flag) => !doc.flags.includes(flag)).sort()
        .map((flag) => `${label}: reads undeclared --${flag}`);
    })),
  ];
  const live = cliFlagReads();
  const liveFaults = audit(live);
  const path = join(ROOT, 'src', 'cli', 'shared.ts');
  const source = readFileSync(path, 'utf8');
  const head = "): Pick<CheckOptions, 'fps' | 'viewport' | 'as' | 'framing' | 'textureFrom' | 'skin'> {";
  const chainfitBinding = 'const { candidate, images, frame } = flags;';
  const plant = 'selftest-undeclared-read';
  const aliasKey = 'selftest-undeclared-binding';
  const shorthandKey = 'selftestUndeclaredBinding';
  const plantedSource = source
    .replace(head, `${head}\n  void flags['${plant}'];`)
    .replace(chainfitBinding, `${chainfitBinding}\n  const { ${shorthandKey}, '${aliasKey}': plantedAlias, ...plantedRest } = flags;`);
  const planted = audit(cliFlagReads({ path, text: plantedSource }));
  const added = planted.filter((fault) => !liveFaults.includes(fault));
  const wanted = [
    ...['cli.ts bench', 'cli.ts check', 'cli_core.ts check'].map((label) => `${label}: reads undeclared --${plant}`),
    ...entries.flatMap(({ entry }) =>
      [aliasKey, shorthandKey].map((key) => `${entry} chainfit: reads undeclared --${key}`),
    ),
    'chainfit: cannot resolve flag binding ...plantedRest in shared.ts',
  ];
  const plantHeld = isDeepStrictEqual(added.sort(), wanted.sort());
  say(
    'CLI127_EACH_FLAG_READ_BY_A_HANDLER_IS_DECLARED_AND_A_PLANTED_READ_IS_RED',
    liveFaults.length === 0 && plantHeld,
    probeDetail(liveFaults.length === 0 && plantHeld, [
      ...liveFaults,
      ...(plantHeld ? [] : [`planted read raised ${added.join('; ') || 'no faults'}`]),
    ], `${live.reads.size} command/entry registrations inspected; the shared read is named by bench and check, and chainfit reports the shorthand and aliased flag keys and the unresolved rest binding`),
    'flag reads can be reached through shared readers and can appear as object bindings; the audit checks the flag key from either path',
  );
}

function runCliSuite(): number {
  console.log('\n── cli ergonomics (subprocess: bun cli.ts …) ──');
  let bad = 0;
  const say = (name: string, ok: boolean, detail: string, why: string): void => {
    bad += reportCase(name, ok, detail, why);
  };

  runStampControls(say);
  renderRunControls(say);
  linkedOutControls(say);
  cliFlagControls(say);

  {
    const { status, stderr } = runCli(['init']);
    say(
      'CLI01_UNKNOWN_SUBCOMMAND_IS_NAMED_AND_NONZERO',
      status !== 0 && status !== null && stderr.includes('unknown command: init'),
      `exit=${String(status)} stderr=${JSON.stringify(stderr.split('\n')[0])}`,
      '`rigc init` used to fall through to the plain usage text, silently indistinguishable from any other typo',
    );
  }

  {
    const { status: bareStatus, stderr: bareStderr } = runCli([]);
    say(
      'CLI02_NO_ARGS_IS_USAGE_NOT_AN_UNKNOWN_COMMAND',
      bareStatus !== 0 && bareStatus !== null && bareStderr.includes('usage:') && !bareStderr.includes('unknown command'),
      `exit=${String(bareStatus)} stderr=${JSON.stringify(bareStderr.split('\n')[0])}`,
      'a bare invocation is a caller asking for the shape of the tool, not a typo\'d command name',
    );
  }

  {
    const { status, stdout, stderr } = runCli(['build', '--help']);
    say(
      'CLI03_BUILD_HELP_NO_LONGER_ERRORS',
      status === 0 && stderr === '' && stdout.includes('--rig') && stdout.includes('flags:'),
      `exit=${String(status)} stderr=${JSON.stringify(stderr)} stdout starts ${JSON.stringify(stdout.slice(0, 60))}`,
      '`rigc build --help` used to fail argument parsing itself: "rigc: --help needs a value"',
    );
  }

  {
    const pkgVersion = (JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { version: string })
      .version;
    const { status, stdout } = runCli(['--version']);
    say(
      'CLI04_VERSION_PRINTS_THE_PACKAGE_VERSION',
      status === 0 && stdout.trim() === pkgVersion,
      `expected ${pkgVersion}, got ${JSON.stringify(stdout.trim())} (exit=${String(status)})`,
      '`rigc --version` used to fall through to the plain usage text instead of naming a version at all',
    );
  }

  {
    const { status, stdout } = runCli(['-v']);
    say(
      'CLI05_SHORT_VERSION_FLAG_WORKS_TOO',
      status === 0 && /^\d+\.\d+\.\d+/.test(stdout.trim()),
      `got ${JSON.stringify(stdout.trim())} (exit=${String(status)})`,
      'cheap to add alongside --version, and every other CLI\'s users reach for it out of habit',
    );
  }

  // --- the default profile, exercised as a stranger meets it (issue #221) ----
  //
  // ⭐ The art is chosen so that ONE rule separates the two profiles: `block.png`
  // is an opaque indexed PNG with no tRNS, which A19 — renderer policy — refuses
  // and no validity rule has an opinion about. So the same two files must build
  // green with no flag and RED under `--profile rig-play`, and the pair states
  // the default in the only place a default can be stated honestly: what happens
  // when nobody says anything.
  //
  // It runs the real subprocess rather than reading `CLI_DEFAULT_PROFILE`,
  // because the constant is not the thing users meet — the flag plumbing between
  // it and the gate is, and a test that imported the constant would go on passing
  // if `readProfile` stopped consulting it.
  {
    const dirs = writeProbeRig();
    writeTypedPng(join(dirs.dir, 'block.png'), 12, 8, { colourType: 3, trns: false });
    const motionPath = join(dirs.dir, 'probe.motion.json');
    writeFileSync(motionPath, `${JSON.stringify(STATIC_MOTION, null, 2)}\n`);
    const args = (extra: string[]): string[] => [
      'build',
      '--rig',
      dirs.rigPath,
      '--motion',
      motionPath,
      '--images',
      dirs.dir,
      '--out',
      dirs.outDir,
      ...extra,
    ];
    const assertions = (out: string): Set<string> =>
      new Set([...out.matchAll(/^ {2}(?:PASS|FAIL|SKIP|PROF) {2}(A\d\d_[A-Z0-9_]+)/gm)].map((m) => m[1]));

    // ⚠️ Both counts below are DERIVED from the validator's own registry rather
    // than written here. They used to be the literals `14` and `39`, and a
    // literal is a guardrail that has to be remembered: adding one assertion
    // failed two cases whose names said nothing about counting.
    const everyAssertion = assertionCountForProfile('rig-play');
    const policyAssertions = everyAssertion - assertionCountForProfile('spine');

    const bare = runCli(args([]));
    const bareProf = [...bare.stdout.matchAll(/^ {2}PROF {2}(A\d\d_[A-Z0-9_]+)/gm)].map((m) => m[1]);
    say(
      'CLI06_NO_PROFILE_FLAG_MEANS_SPINE',
      bare.status === 0 &&
        /profile spine\b/.test(bare.stdout) &&
        !/profile rig-play/.test(bare.stdout) &&
        bareProf.includes(A19) &&
        bareProf.length === policyAssertions,
      bare.status === 0
        ? `green, profile=${/rig=\S+ profile=(\S+)/.exec(bare.stdout)?.[1] ?? '?'}, ${bareProf.length} PROF of ` +
            `${policyAssertions} policy rules, including ${bareProf.includes(A19) ? A19 : `NOT ${A19}`}`
        : `exit=${String(bare.status)} — the default refused art only renderer policy objects to: ${bare.stderr.trim()}`,
      "the npm pitch is that the output imports into the Spine editor, and a stranger's first build was being " +
        "judged against a third-party renderer's policy instead (#221)",
    );

    const opted = runCli(args(['--profile', 'rig-play']));
    const optedAll = assertions(opted.stdout);
    const optedProf = [...opted.stdout.matchAll(/^ {2}PROF {2}A\d\d_/gm)].length;
    say(
      'CLI07_PROFILE_RIG_PLAY_STILL_RUNS_EVERY_ASSERTION',
      opted.status !== 0 &&
        opted.status !== null &&
        optedAll.size === everyAssertion &&
        optedProf === 0 &&
        new RegExp(`^ {2}FAIL {2}${A19}`, 'm').test(opted.stdout),
      `exit=${String(opted.status)}, ${optedAll.size}/${everyAssertion} assertions reported, ${optedProf} PROF, ` +
        `A19 ${new RegExp(`^ {2}FAIL {2}${A19}`, 'm').test(opted.stdout) ? 'FAILED as it must' : 'did not fire'}`,
      'flipping a default is only safe if the old one is still reachable and still complete — the opt-in has to be ' +
        'every rule it always was, not a weakened copy',
    );

    // Issue #1668: 3.0 removes the former profile, without changing either rulebook.
    const former = 'spine-html';
    const removed = runCli(args(['--profile', former]));
    say(
      'CLI110_THE_REMOVED_PROFILE_IS_REFUSED_BY_NAME',
      removed.status === 2 && removed.stdout === '' &&
        removed.stderr.includes('--profile "spine-html"; known profiles: spine, rig-play') &&
        !removed.stderr.includes('deprecated'),
      `exit ${String(removed.status)}, stderr ${JSON.stringify(removed.stderr.split('\n')[0])}`,
      'the major removes the alias; silently falling back would run a rulebook the caller did not ask for (#1668)',
    );
    const typo = runCli(args(['--profile', 'spine-htlm']));
    say(
      'CLI111_AN_UNKNOWN_PROFILE_IS_REFUSED_BY_NAME_AND_LISTS_THE_PROFILES',
      typo.status === 2 && typo.stdout === '' &&
        typo.stderr.includes('--profile "spine-htlm"; known profiles: spine, rig-play'),
      `exit ${String(typo.status)}, stderr ${JSON.stringify(typo.stderr.split('\n')[0])}`,
      'a near miss must remain a usage error',
    );
    // Independent rulebook: the old opt-in ran every validity, renderer and archetype rule.
    // Drop one renderer rule as a negative control for exact membership.
    const before = ASSERTION_NAMES.filter((name) => ['validity', 'renderer', 'archetype'].includes(ASSERTION_KIND[name]));
    const direct = ASSERTION_NAMES.filter((name) => kindRunsUnder(ASSERTION_KIND[name], 'rig-play'));
    const membershipDiff = (a: readonly string[], b: readonly string[]): string[] => [
      ...a.filter((name) => !b.includes(name)).map((name) => `only before: ${name}`),
      ...b.filter((name) => !a.includes(name)).map((name) => `only after: ${name}`),
    ];
    const dropped = ASSERTION_NAMES.filter((name) => ASSERTION_KIND[name] === 'renderer').slice(-1)[0] ?? '(no renderer rule)';
    const planted = membershipDiff(before, direct.filter((name) => name !== dropped));
    say(
      'CLI112_RIG_PLAY_RUNS_EXACTLY_THE_RULES_THE_FORMER_PROFILE_RAN',
      before.length === ASSERTION_NAMES.length && membershipDiff(before, direct).length === 0 &&
        planted.length === 1 && planted[0] === `only before: ${dropped}`,
      `before ${before.length} rules, rig-play ${direct.length}; planted: ${planted.join('; ')}`,
      'removing a spelling does not retire an assertion or weaken the replacement profile',
    );
    const resolvedOut = join(dirs.dir, 'cli113-out');
    const greenBuild = runCli(['build', '--rig', dirs.rigPath, '--motion', motionPath, '--images', dirs.dir, '--out', resolvedOut]);
    const readOut = (file: string): string => existsSync(join(resolvedOut, file)) ? readFileSync(join(resolvedOut, file), 'utf8') : '';
    const faults: string[] = [];
    for (const profile of [former, 'nonesuch']) {
      for (const supplier of ['validate', 'the model side']) {
        let refusal = '';
        try {
          if (supplier === 'validate') validateOverSpine({ skeletonText: readOut('skeleton.json'), atlasText: readOut('skeleton.atlas'), atlasDir: resolvedOut, modelText: readOut('skeleton.model.json'), profile: profile as AssertionProfile });
          else validateModel({ modelText: readOut('skeleton.model.json'), atlasDir: resolvedOut, profile: profile as AssertionProfile });
        } catch (err) { refusal = (err as Error).message; }
        const expected = `${supplier}: profile ${JSON.stringify(profile)} is not a profile; the profiles are "spine" and "rig-play"`;
        if (refusal !== expected) faults.push(`${supplier} under ${profile}: ${JSON.stringify(refusal)}`);
      }
    }
    say(
      'CLI113_REMOVED_AND_UNKNOWN_PROFILES_ARE_REFUSED_BY_BOTH_SUPPLIERS',
      greenBuild.status === 0 && faults.length === 0,
      `control build exit ${String(greenBuild.status)}; ${faults.length ? faults.join('; ') : 'both suppliers refuse both names by name'}`,
      'a caller past the CLI must not bypass profile validation and silently get the validity rules alone',
    );
  }

  // --- issues #275 and #277: what the MESH line actually says ---------------
  //
  // 🚨 A subprocess, because the line is printed by `cli.ts` and by nothing else,
  // and both defects were in the SENTENCE rather than in the numbers. A control
  // that imported `compile` and read `result.meshes` would have gone on passing
  // while the report said `(budget 80)` to a rig that declared 64 and never
  // mentioned the hole it had measured.
  {
    /** A donut: art whose traced outline encloses transparent pixels. */
    const donut = (x: number, y: number): boolean => {
      const d = Math.hypot(x + 0.5 - 48, y + 0.5 - 48);
      return d <= 40 && d >= 16;
    };
    const meshLine = (build: ContourBuild): string =>
      runCli([
        'build',
        '--rig',
        build.opts.rigPath,
        '--motion',
        build.opts.motionPath,
        '--images',
        build.opts.imagesDir ?? build.dir,
        '--out',
        build.opts.outDir,
      ])
        .stdout.split('\n')
        .find((row) => row.startsWith('  MESH')) ?? '';

    // 41 rather than 80, so a hardcoded literal and the declared budget cannot
    // agree by accident — which is exactly how the old line went unnoticed on
    // every rig that happened to budget 80.
    const declared = meshLine(
      buildContourRig(CONTOUR_ATTACHMENT, {
        art: donut,
        width: 96,
        height: 96,
        invariants: { meshSlots: 1, meshTriangles: 41 },
      }),
    );
    const holeFigure = /enclosing (\d+)px of hole/.exec(declared);
    say(
      'CLI08_THE_MESH_LINE_PRINTS_THE_RIGS_BUDGET_AND_THE_HOLE_IT_MEASURED',
      declared.includes('(budget 41)') && !declared.includes('(budget 80)') && Number(holeFigure?.[1]) > 0,
      declared === '' ? 'the build printed no MESH line at all' : declared.trim(),
      'issue #275: `(budget 80)` was a literal, and under the default `--profile spine` A13 is PROF, so the printed ' +
        'number is the only budget figure in the output; and `holePixels` was measured and never printed, which ' +
        'left an unintentional hole — a gap in the art, a stroke that failed to join — invisible in the loop',
    );

    const undeclared = meshLine(
      buildContourRig(fanMeshAttachment(FAN_ART_R, FAN_SIZE), {
        art: discArt(FAN_ART_R, FAN_SIZE),
        width: FAN_SIZE,
        height: FAN_SIZE,
        invariants: null,
      }),
    );
    say(
      'CLI09_AN_AUTHORED_MESH_WITH_NO_BUDGET_SAYS_SO_AND_STILL_REPORTS_ITS_COVERAGE',
      undeclared.includes('(no budget declared)') &&
        undeclared.includes('authored') &&
        /covers 9\d\.\d\d% of the art/.test(undeclared),
      undeclared === '' ? 'the build printed no MESH line at all' : undeclared.trim(),
      'the same distinction A13 SKIPs on — an undeclared budget is unmeasured and not a wall — and issue #277\'s ' +
        'octagon rim, which used to print counts and nothing else',
    );
  }

  // --- issue #328: the help and the parser are one statement about a flag ----
  //
  // ⭐ Both cases below DERIVE their flag lists from what `rigc <command> --help`
  // prints, and neither names a flag. That is the whole point of them: the defect
  // was a hand-kept list that had drifted out from under three documents. In
  // `cli.ts`, `--all-bones` was in `bonedist`'s usage line, in the shared flag
  // table with no `<value>` column, and — worse — in the hint `src/bonedist.ts`
  // prints under a truncated bone table (`--all-bones for every row`). It was not
  // in `BOOLEAN_FLAGS`, so the parser took the value branch and the caller who
  // followed rigc's own hint got `rigc: --all-bones needs a value`, an error
  // whose text points nowhere near the cause. A control spelling `--all-bones`
  // would have had to be REMEMBERED when the next switch was added; these two
  // read the same column the reader does, so the next one is covered on arrival.
  //
  // 🚨 They are a pair and neither is sufficient. CLI10 alone is satisfied by
  // deleting the value branch — by inferring "a switch is a flag whose next
  // argument starts with --", which is exactly what the comment over
  // `BOOLEAN_FLAGS` refuses because it turns the real typo `--out --json r.json`
  // into a silent switch plus a stray positional. CLI11 is that refusal's
  // positive control: a flag the help spells WITH a value must still be refused
  // when it is given none.
  {
    /**
     * Command names as the tool itself lists them, from the `usage:` block of a bare invocation — less the ones
     * whose `--help` is another program's page (`delegate`, issue #1457), which have no flag table of rigc's to read.
     */
    const commands = [...new Set([...runCli([]).stderr.matchAll(/^ {2}rigc ([a-z][a-z-]*) /gm)].map((m) => m[1]))].filter(
      (name) => COMMANDS.find((doc) => doc.name === name)?.delegate === undefined,
    );

    /**
     * One command's flag table, split into the switches and the value-takers.
     *
     * The table is `  --flag <value>` then two-or-more spaces then the meaning,
     * so a row whose first column is a lone `--flag` is the tool stating, to the
     * reader, that this flag takes nothing.
     */
    const flagTable = (command: string): { bare: string[]; valued: string[] } => {
      const { stdout } = runCli([command, '--help']);
      const bare: string[] = [];
      const valued: string[] = [];
      for (const line of stdout.split('\n')) {
        const row = /^ {2}(--[a-z][a-z-]*)( \S+)? {2,}\S/.exec(line);
        if (row === null) continue;
        (row[2] === undefined ? bare : valued).push(row[1].slice(2));
      }
      return { bare, valued };
    };

    const tables = new Map(commands.map((command) => [command, flagTable(command)] as const));

    // The parse of the help output is itself derived, so it needs a floor: every
    // command documents `--help` and every command documents at least one
    // value-taker. A regex that matched nothing would otherwise make both cases
    // below vacuously green — which is the failure mode this whole file exists
    // to refuse.
    // ⚠️ "At least one value-taker" held for every command until `guide` (issue #1397), which takes none: its
    // table is `--help` alone. So the floor is the table's own size — every flag the command table documents for
    // the command, plus `--help`, parsed off its page — which still refuses a regex that matched nothing.
    const emptyTables = commands.filter((command) => {
      const table = tables.get(command)!;
      const documented = COMMANDS.find((doc) => doc.name === command)?.flags.length ?? 0;
      return !table.bare.includes('help') || table.bare.length + table.valued.length !== documented + 1;
    });

    /** Every switch any command documents, and the first command that documents each. */
    const switches = new Map<string, string>();
    for (const [command, { bare }] of tables) for (const flag of bare) if (!switches.has(flag)) switches.set(flag, command);

    const refusedBare = [...switches]
      .filter(([flag, command]) => runCli([command, `--${flag}`]).stderr.includes(`--${flag} needs a value`))
      .map(([flag, command]) => `rigc ${command} --${flag}`);
    say(
      'CLI10_A_FLAG_THE_HELP_SPELLS_BARE_IS_ACCEPTED_BARE',
      commands.length > 0 && emptyTables.length === 0 && switches.size > 0 && refusedBare.length === 0,
      emptyTables.length > 0
        ? `the flag table of ${emptyTables.join(', ')} did not parse — this case cannot conclude anything`
        : `${switches.size} switch(es) documented across ${commands.length} commands ` +
            `(${[...switches.keys()].join(', ')}); ${refusedBare.length} refused bare` +
            (refusedBare.length > 0 ? `: ${refusedBare.join('; ')}` : ''),
      'issue #328: `--all-bones` was printed bare by two commands, by the shared flag table and by bonedist\'s own ' +
        'report hint, and refused bare by the parser — the working spelling, `--all-bones=1`, was documented nowhere',
    );

    // The other direction, over one value-taker per command rather than all of
    // them: the flags are shared, the parser is not per-command, and a value
    // branch that survives for `--rig` survives for every one of them.
    const swallowed = commands
      .map((command) => [command, tables.get(command)!.valued[0]] as const)
      .filter(([, flag]) => flag !== undefined)
      .filter(([command, flag]) => !runCli([command, `--${flag}`]).stderr.includes(`--${flag} needs a value`))
      .map(([command, flag]) => `rigc ${command} --${flag}`);
    say(
      'CLI11_A_FLAG_THE_HELP_SPELLS_WITH_A_VALUE_IS_STILL_REFUSED_WITHOUT_ONE',
      commands.length > 0 && emptyTables.length === 0 && swallowed.length === 0,
      emptyTables.length > 0
        ? `the flag table of ${emptyTables.join(', ')} did not parse — this case cannot conclude anything`
        : `${commands.length - swallowed.length} of ${commands.length} commands refused their first value-taker ` +
            `with no value` + (swallowed.length > 0 ? `; swallowed: ${swallowed.join('; ')}` : ''),
      'the positive control for CLI10: the cheap way to pass that one is to infer switches from "the next argument ' +
        'starts with --", which turns the real typo `--out --json report.json` into a silent switch and a stray ' +
        'positional — a report about a file the caller did not name',
    );
  }

  // --- CLI12: the scale key's own area factor, and the key that has none ----
  //
  // `explain` already printed this reading for the OTHER spelling of squash and
  // stretch: a `transform: affine` deform key reports `area x1.020800`, which is
  // exactly its own 0.88 x 1.16. The `scale` timeline got nothing — so the
  // author who reached for the advanced spelling was told whether the volume
  // held and the author who reached for the cheap one was not, while
  // `docs/MOTION.md` §7 points a first candidate at the cheap one on purpose
  // (issue #377).
  //
  // 🔒 Read through the SUBPROCESS, because the report is the product.
  //
  // ⚠️ `scaleProduct`'s "both axes or nothing" branch is NOT exercised here, and
  // saying so is the point. It was written for a key that moves one axis, on the
  // assumption that Spine's writer omits a value of 1 — measured, and rigc's
  // emitter does not: a `v: [2, 1]` key comes back as `x=2 y=1`. So the branch is
  // type narrowing over an `unknown`, not a reachable case, and a clause
  // asserting it would have been a control over something this tool cannot
  // produce. The figure moving between two keys is what is checked instead.
  {
    const scaleMotion = {
      ...CONTOUR_MOTION,
      animations: {
        squash: {
          duration: 1,
          tracks: [
            {
              bone: 'blob',
              property: 'scale',
              // 0.8 x 1.25 is EXACTLY 1 — the volume kept — and 1.6 x 0.5 is
              // 0.8, which is not. Two keys on one track, so the reader sees
              // the figure move rather than one number that might be a constant.
              keys: [
                { t: 0, v: [0.8, 1.25] },
                { t: 1, v: [1.6, 0.5] },
              ],
            },
          ],
        },
      },
    };
    let printed: string[] = [];
    let ran = false;
    try {
      const build = buildContourRig(CONTOUR_ATTACHMENT, { motion: scaleMotion });
      const out = runCli(['explain', '--rig', build.opts.rigPath, '--motion', build.opts.motionPath, '--out', build.opts.outDir, '--images', build.dir]);
      ran = out.status === 0;
      printed = out.stdout.split('\n').filter((l) => /x=|x·y=|area factor/.test(l));
    } catch (err) {
      ran = false;
      printed = [`(refused: ${(err as Error).message})`];
    }
    // 0.8 x 1.25 is exactly 1, which is the volume KEPT — and 1.6 x 0.5 is 0.8,
    // which is not. Both stated, because a reader has to see the figure move.
    const kept = printed.some((l) => /x=0\.8 y=1\.25/.test(l) && /x·y=1\.0000/.test(l));
    const lost = printed.some((l) => /x=1\.6 y=0\.5/.test(l) && /x·y=0\.8000/.test(l));
    const caveat = printed.some((l) => /never a rule/.test(l));
    say(
      'CLI12_A_SCALE_KEY_REPORTS_ITS_OWN_AREA_FACTOR_BESIDE_THE_CAVEAT_THAT_IT_IS_NOT_A_RULE',
      ran && kept && lost && caveat,
      ran
        ? `0.8x1.25 ${kept ? 'reads x·y=1.0000' : 'did NOT read 1.0000'}; 1.6x0.5 ${lost ? 'reads x·y=0.8000' : 'did NOT read 0.8000'}; ` +
          `the caveat line is ${caveat ? 'present' : 'MISSING'}`
        : `explain did not run on the probe, so nothing here concluded — ${(printed[0] ?? '(no reason captured)').slice(0, 400)}`,
      'the volume an animator asks about is a product, and rigc printed it for one spelling of squash and stretch ' +
        'and not for the other — the one the guide recommends first. It is a READING and can never be a gate: a ' +
        'shadow, a zoom and a cartoon squash all change area on purpose',
    );
  }

  // --- CLI13: the two build modes write one skeleton ------------------------
  //
  // 🚨 **Nothing in this tree compared the two build modes**, and the hole is
  // older than the card that exposed it. `A18_DETERMINISTIC_EMIT` re-compiles
  // with the SAME options and compares byte for byte, which is a statement about
  // one mode run twice; `--copy-images` is a second set of options, and no
  // assertion has ever put the two side by side.
  //
  // ⭐ It was found the way holes like this are found — by somebody measuring
  // through the hole and reporting a defect that was not there. A build made
  // with `--copy-images` was observed carrying no attachment names while the
  // default build carried all four, which would have meant the flag reached the
  // skin table. It does not: `copyImages` has exactly one consumer in `src/`
  // (`skeletonImagesPath`), `cli.ts` compiles once and writes
  // `result.skeletonText` unchanged in both modes, and the flag's only other
  // effect rewrites the ATLAS text after the gate (`src/emit.ts`). The reading
  // was an artifact of measuring a tree while a plant was applied to it.
  //
  // ⇒ The claim is therefore not "the flag is safe for skins", it is the whole
  // invariant, stated once where both halves are visible: **`--copy-images`
  // moves `skeleton.images` and nothing else.** A control scoped to the naming
  // would have gone green on a flag that broke something else in the skeleton,
  // which is how this hole survived the first time.
  {
    /**
     * Each skin's entry STATES a name of its own. Until issue #796 the names
     * here were the ones rigc composed (`<skin>/marker`); nothing is composed any
     * more, and a stated `name` is now the newest field on the emit — which is
     * the property this rig was chosen for.
     */
    const skinOf = (skin: string, x: number): Record<string, unknown> => ({
      marker: { marker: { name: `${skin}-marker`, image: 'marker.png', x } },
    });
    /**
     * The non-default skins, named once so the expected names are DERIVED from
     * the fixture rather than counted by hand. `default` holds `block` only
     * (#567), so it is deliberately not in here — a count would have been one
     * literal to retune when that rule changed, and it was.
     */
    const contestingSkins = { zulu: 1, mike: 2, alpha: 3 };
    const dirs = writeProbeRig({
      skins: {
        // ⚠️ The default skin holds `block` only. It filled `marker` beside the
        // three until issue #567, which refuses a placeholder the default skin
        // shares with a named skin — so the fixture follows the refusal's own
        // remedy rather than asserting a shape the editor cannot hold.
        default: { block: { block: { image: 'block.png' } } },
        ...Object.fromEntries(Object.entries(contestingSkins).map(([name, x]) => [name, skinOf(name, x)])),
      },
    });
    const motionPath = join(dirs.dir, 'probe.motion.json');
    writeFileSync(motionPath, `${JSON.stringify(STATIC_MOTION, null, 2)}\n`);
    const buildInto = (out: string, extra: string[]): { status: number | null; stdout: string; stderr: string } =>
      runCli(['build', '--rig', dirs.rigPath, '--motion', motionPath, '--images', dirs.dir, '--out', out, ...extra]);
    const plainDir = join(dirs.dir, 'plain');
    const copiedDir = join(dirs.dir, 'copied');
    const plain = buildInto(plainDir, []);
    const copied = buildInto(copiedDir, ['--copy-images']);
    const read = (dir: string): Record<string, unknown> | null => {
      const path = join(dir, 'skeleton.json');
      return existsSync(path) ? (JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>) : null;
    };
    const a = read(plainDir);
    const b = read(copiedDir);
    /** Every field but the one the flag is FOR, so "identical" is a real claim. */
    const withoutImages = (skeleton: Record<string, unknown> | null): string => {
      if (skeleton === null) return '(no skeleton written)';
      const header = { ...(skeleton.skeleton as Record<string, unknown>) };
      delete header.images;
      return JSON.stringify({ ...skeleton, skeleton: header });
    };
    const imagesOf = (skeleton: Record<string, unknown> | null): unknown =>
      skeleton === null ? null : (skeleton.skeleton as Record<string, unknown>).images;
    /** The stated names the four-skin rig must carry, in BOTH builds. */
    const namesIn = (skeleton: Record<string, unknown> | null): string[] => {
      if (skeleton === null) return [];
      const skins = skeleton.skins as Array<{ attachments: Record<string, Record<string, { name?: string }>> }>;
      return skins
        .flatMap((skin) => Object.values(skin.attachments).flatMap((table) => Object.values(table)))
        .map((att) => att.name)
        .filter((name): name is string => name !== undefined)
        .sort();
    };
    const sameBody = a !== null && b !== null && withoutImages(a) === withoutImages(b);
    const movedImages = imagesOf(a) !== imagesOf(b);
    const names = namesIn(a);
    const wantNames = Object.keys(contestingSkins)
      .map((skin) => `${skin}-marker`)
      .sort();
    say(
      'CLI13_COPY_IMAGES_MOVES_SKELETON_IMAGES_AND_NOTHING_ELSE_IN_THE_SKELETON',
      plain.status === 0 &&
        copied.status === 0 &&
        sameBody &&
        movedImages &&
        JSON.stringify(names) === JSON.stringify(wantNames) &&
        JSON.stringify(names) === JSON.stringify(namesIn(b)),
      plain.status !== 0 || copied.status !== 0
        ? `a build refused: no-flag exit=${String(plain.status)}, --copy-images exit=${String(copied.status)} — ` +
          `${(copied.stderr || plain.stderr).trim().split('\n').pop() ?? ''}`
        : `both builds green; skeleton.images ${JSON.stringify(imagesOf(a))} -> ${JSON.stringify(imagesOf(b))} ` +
          `(${movedImages ? 'moved, as the flag is for' : 'DID NOT MOVE, so this case is vacuous'}), and every ` +
          `other byte ${sameBody ? 'identical' : 'DIFFERS'}; the stated attachment names are [${names.join(', ')}] ` +
          `in both, against [${wantNames.join(', ')}] derived from the fixture's non-default skins`,
      'the second clause is what stops it being vacuous — a flag that moved nothing at all would satisfy "the ' +
        'skeletons agree" without doing its job. The four-skin rig is deliberate: the fields most recently added ' +
        'to the emit are the ones least likely to be reached by every path that writes it. ⚠️ The expected names ' +
        'are derived from the skin table rather than counted: this case said `4` until #567 stopped the DEFAULT ' +
        "skin filling `marker`, and a count cannot tell \"the flag dropped a name\" from \"the emitter's rule moved\". " +
        'Since #796 the names are the spec\'s own rather than composed ones, so the emitter has no rule of its own ' +
        'about them left to move',
    );
  }

  // --- CLI71-CLI73: what earns a per-command flag override ------------------
  //
  // `cli.ts` keeps one meaning per flag name and a table of per-command
  // exceptions to it. The comment over that table said *"Three flags earn it"*
  // while nine flag names carried one (issue #605) — a count in a comment, which
  // nothing reads and nothing compares, so it was wrong by six and had been for
  // long enough that nobody could say when.
  //
  // ⭐ The repair is not a re-count. A count is the wrong thing for that sentence
  // to carry: it tells an author how many exceptions exist and not whether the
  // one they are about to add is allowed. So the sentence states the CRITERION,
  // and these cases hold it — which is only possible because half of it turned
  // out to be mechanical.
  //
  // 🔒 **The mechanical half is the one that bites.** A flag only one command
  // takes has nothing to differ FROM, so an override for it is the second table
  // the comment forbids, with its wording in the wrong file. And an override
  // whose printed row is the row every other taker prints bought nothing at all.
  // Both are read off `--help` — what a reader actually sees — rather than off
  // the strings in the source, so a wording that stops reaching the page fails
  // here even while the table still carries it.
  {
    // The command table and its interface are `src/cli/shared.ts`'s since issue #1052, where every entry reads them.
    const source = readFileSync(join(ROOT, 'src', 'cli', 'shared.ts'), 'utf8');

    /** The text between one bracket and the one that closes it, brackets excluded. */
    const balanced = (text: string, from: number, open: string, close: string): string => {
      let depth = 0;
      for (let i = from; i < text.length; i++) {
        if (text[i] === open) depth++;
        else if (text[i] === close && --depth === 0) return text.slice(from + 1, i);
      }
      return '';
    };
    /** The top-level `{…}` members of a `[…]` region, in order. */
    const objectsOf = (region: string): string[] => {
      const out: string[] = [];
      let depth = 0;
      let opened = -1;
      for (let i = 0; i < region.length; i++) {
        const c = region[i];
        if (c === '{' || c === '[') {
          if (depth === 0 && c === '{') opened = i;
          depth++;
        } else if ((c === '}' || c === ']') && --depth === 0 && c === '}') out.push(region.slice(opened, i + 1));
      }
      return out;
    };
    /** The quoted entries of `<field>: [ … ]`. */
    const listField = (body: string, field: string): string[] => {
      const at = body.indexOf(`${field}: [`);
      return at < 0 ? [] : [...balanced(body, body.indexOf('[', at), '[', ']').matchAll(/'([^']+)'/g)].map((m) => m[1]);
    };
    /** The top-level keys of `<field>: { … }`. */
    const keyField = (body: string, field: string): string[] => {
      const at = body.indexOf(`${field}: {`);
      if (at < 0) return [];
      const inner = balanced(body, body.indexOf('{', at), '{', '}');
      const parts: string[] = [];
      let depth = 0;
      let from = 0;
      for (let i = 0; i < inner.length; i++) {
        if (inner[i] === '{' || inner[i] === '[') depth++;
        else if (inner[i] === '}' || inner[i] === ']') depth--;
        else if (inner[i] === ',' && depth === 0) {
          parts.push(inner.slice(from, i));
          from = i + 1;
        }
      }
      parts.push(inner.slice(from));
      return parts.map((part) => /^\s*'?([A-Za-z-]+)'?\s*:/.exec(part)?.[1] ?? '').filter((key) => key !== '');
    };

    const declaration = source.indexOf('const COMMANDS: CommandDoc[] = [');
    const table =
      declaration < 0 ? [] : objectsOf(balanced(source, source.indexOf('[', source.indexOf('= [', declaration)), '[', ']'));
    const commands = table.map((body) => ({
      name: /name: '([^']+)'/.exec(body)?.[1] ?? '',
      flags: listField(body, 'flags'),
      overrides: keyField(body, 'overrides'),
    }));

    /** Every command that documents a flag, from the tables the source carries. */
    const takers = new Map<string, string[]>();
    for (const command of commands) {
      for (const flag of command.flags) takers.set(flag, [...(takers.get(flag) ?? []), command.name]);
    }

    /**
     * One command's help, as `flag -> "<value>|<meaning>"`.
     *
     * The row is `  --flag <value>` then a column gap then the meaning — CLI10's
     * parse, kept to the same shape. The gap itself is normalised away because
     * the column each command aligns to is its own longest flag, which is a fact
     * about that command's table and not about this flag's wording.
     */
    const helpRows = (command: string): Map<string, string> => {
      const rows = new Map<string, string>();
      for (const line of runCli([command, '--help']).stdout.split('\n')) {
        const row = /^ {2}(--[a-z][a-z-]*)((?: \S+)?) {2,}(\S.*)$/.exec(line.replace(/\s+$/, ''));
        if (row !== null) rows.set(row[1].slice(2), `${row[2].trim()}|${row[3].replace(/\s+/g, ' ')}`);
      }
      return rows;
    };
    const rows = new Map(commands.filter((c) => c.name !== '').map((c) => [c.name, helpRows(c.name)] as const));

    /**
     * The criterion, as a function of the two derived tables, so the plants below
     * can hand it a doctored one. Returns a fault per override that fails it.
     */
    const audit = (
      model: Array<{ name: string; flags: string[]; overrides: string[] }>,
      printed: Map<string, Map<string, string>>,
    ): string[] => {
      const by = new Map<string, string[]>();
      for (const command of model) for (const flag of command.flags) by.set(flag, [...(by.get(flag) ?? []), command.name]);
      const faults: string[] = [];
      for (const command of model) {
        for (const flag of command.overrides) {
          const shared = by.get(flag) ?? [];
          if (shared.length < 2) {
            faults.push(
              `\`${command.name}\` overrides \`--${flag}\`, and ${shared.length === 0 ? 'no command' : `only \`${shared[0]}\``} ` +
                'takes it — a flag one command takes has nothing to differ from, so its wording belongs in ' +
                'FLAG_MEANINGS/FLAG_VALUES rather than in a second table',
            );
            continue;
          }
          const wordings = new Set(shared.map((name) => printed.get(name)?.get(flag) ?? `<${name} prints no row>`));
          if (wordings.size < 2) {
            faults.push(
              `\`${command.name}\` overrides \`--${flag}\`, and all ${shared.length} command(s) that take it ` +
                `(${shared.join(', ')}) print the same row "${[...wordings][0]}" — the override restates the default`,
            );
          }
        }
      }
      return faults;
    };

    const faults = audit(commands, rows);
    const entries = commands.reduce((n, command) => n + command.overrides.length, 0);
    const names = new Set(commands.flatMap((command) => command.overrides));
    const unparsed = commands.flatMap((command) =>
      command.flags.filter((flag) => !rows.get(command.name)?.has(flag)).map((flag) => `${command.name} --${flag}`),
    );

    say(
      'CLI71_EVERY_PER_COMMAND_FLAG_OVERRIDE_NAMES_A_SHARED_FLAG_AND_CHANGES_WHAT_IT_PRINTS',
      faults.length === 0 && commands.length >= 2 && entries >= 2 && names.size >= 2 && unparsed.length === 0,
      commands.length < 2 || entries < 2 || unparsed.length > 0
        ? `the source parse found ${commands.length} command(s) and ${entries} override entry(ies), and ` +
          `${unparsed.length} documented flag(s) had no help row${unparsed.length > 0 ? ` (${unparsed.join(', ')})` : ''} ` +
          '— this case cannot conclude anything'
        : faults.length === 0
          ? `${entries} override entry(ies) over ${names.size} flag name(s) (${[...names].sort().join(', ')}): each ` +
            'names a flag at least two commands take, and each prints a row at least one other taker does not'
          : faults.join('\n          '),
      'issue #605: the comment over this table counted the exceptions instead of saying what earns one, so it told ' +
        'an author a number that was wrong by six and nothing about the question they had. The criterion is the ' +
        'half of that sentence worth keeping, and it is checkable, so it is checked',
    );

    // The positive control. Both halves of the criterion are stated as a bound
    // on something that could be widened by accident, so each is planted by
    // widening it — a fabricated override on a flag nobody shares, and a real
    // one whose printed row is flattened onto its neighbours'.
    const single = commands.find((command) => command.flags.some((flag) => (takers.get(flag) ?? []).length === 1));
    const soleFlag = single?.flags.find((flag) => (takers.get(flag) ?? []).length === 1);
    const shared = commands.find((command) => command.overrides.length > 0);
    const sharedFlag = shared?.overrides[0];
    const flattened = new Map([...rows].map(([name, table]) => [name, new Map(table)] as const));
    if (sharedFlag !== undefined) {
      for (const name of takers.get(sharedFlag) ?? []) flattened.get(name)?.set(sharedFlag, 'one wording|for all of them');
    }
    const plants = [
      ...(single === undefined || soleFlag === undefined
        ? ['no command documents a flag no other command takes, so the first half could not be planted']
        : audit(
            commands.map((command) =>
              command === single ? { ...command, overrides: [...command.overrides, soleFlag] } : command,
            ),
            rows,
          ).some((fault) => fault.includes(`--${soleFlag}`))
          ? []
          : [`an override fabricated on \`--${soleFlag}\`, which only \`${single.name}\` takes, was not faulted`]),
      ...(sharedFlag === undefined
        ? ['no command carries an override, so the second half could not be planted']
        : audit(commands, flattened).some((fault) => fault.includes(`--${sharedFlag}`))
          ? []
          : [`\`--${sharedFlag}\` flattened onto one wording for every taker was not faulted`]),
    ];
    say(
      'CLI72_THE_OVERRIDE_CRITERION_FAULTS_A_FABRICATED_ENTRY_AND_A_FLATTENED_WORDING',
      plants.length === 0,
      plants.length === 0
        ? `\`--${String(soleFlag)}\` is taken by \`${String(single?.name)}\` alone and an override fabricated on it ` +
          `faults; \`--${String(sharedFlag)}\` faults once every command that takes it prints the same row, and ` +
          'neither plant is in the tree'
        : plants.join('\n          '),
      'CLI71 passing means nothing until it has been seen to fail: an audit that returned an empty list whatever it ' +
        'was handed would print the same PASS, and so would one that only ever checked the half the tree happens ' +
        'to satisfy more comfortably',
    );

    // --- CLI73: and the sentence itself --------------------------------------
    //
    // ⚠️ A count and a criterion are not two wordings of one thing: a count
    // answers a question nobody asks of this table, and it is the only half that
    // can go stale. So the check is one-directional on purpose — the comment may
    // say whatever it likes about what earns an entry, and may not put a number
    // in front of the flags.
    //
    // ⛔ The number words are written down, and they are the one literal here
    // that cannot be derived from anything: they are a fact about English rather
    // than a measurement of this tree, and a scan keyed only on digits would have
    // read straight past the word *"Three"* this case exists because of.
    const NUMBER_BEFORE_FLAGS =
      /\b(\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\s+(?:\*\*)?flags?\b/i;
    const shape = source.indexOf('interface CommandDoc {');
    const members = shape < 0 ? '' : balanced(source, source.indexOf('{', shape), '{', '}');
    const upToOverrides = members.slice(0, members.indexOf('overrides?:'));
    const opened = upToOverrides.lastIndexOf('/**');
    const comment = opened < 0 ? '' : upToOverrides.slice(opened);
    const counted = NUMBER_BEFORE_FLAGS.exec(comment);
    const probes = [
      ...(NUMBER_BEFORE_FLAGS.test(`${comment} Three flags earn it.`)
        ? []
        : ['the sentence this case was written against was not caught when planted back into the comment']),
      ...(NUMBER_BEFORE_FLAGS.test(`${comment} Several flags earn it.`)
        ? ['a comment naming no count at all was caught, so the rule reads more than the number']
        : []),
    ];
    say(
      'CLI73_THE_OVERRIDE_COMMENT_SAYS_WHAT_EARNS_AN_ENTRY_AND_DOES_NOT_COUNT_THEM',
      counted === null && comment.length > 200 && probes.length === 0,
      comment.length <= 200
        ? `the doc comment over \`overrides\` was located as ${comment.length} character(s) — this case cannot ` +
          'conclude anything'
        : counted === null && probes.length === 0
          ? `${comment.length} character(s) of comment over \`overrides\`, naming no count of the flags it covers; ` +
            'a planted count is caught and a countless sentence beside it is not'
          : [
              ...(counted === null ? [] : [`the comment states "${counted[0]}", a count of a table nothing compares it to`]),
              ...probes,
            ].join('\n          '),
      'the defect in #605 was not that the number was wrong, it was that a number was there at all: it answers ' +
        '"how many exceptions exist", which no author needs, instead of "may I add this one", which is the ' +
        'question the table raises. CLAUDE.md *The selftest and its fixtures* — a hand-kept figure with no gate ' +
        'under it drifts, and this one drifted by six',
    );
  }

  // --- CLI74-CLI76: the stage belongs to the file, not to the editor --------
  //
  // `--stage`'s help said, in substance, that an editor export carries no
  // `skeleton` box and that the flag is how a caller supplies one (issue #616).
  // Issue #594 measured the corpus and it is false of every file in it: all
  // twelve `examples/*/export/*.json` declare `x`, `y`, `width` and `height`,
  // `ingest` takes `ingestHeader`'s early return on each of them, and `--stage`
  // was used nowhere — by hand or in the `IG` suite.
  //
  // ⭐ The claim that survives is about the FILE and not about the editor: a
  // skeleton JSON need not carry the stage, and when it does not rigc cannot
  // derive one — posing the rig gives the ANIMATED extent, which is a different
  // number from the setup box. An editor export MAY be such a file: a rigc build
  // declaring no stage (issue #578) came back from a Spine 4.3.26 round trip with
  // a header of `hash`, `spine`, `images`, `audio` and no box at all, so the
  // editor preserves an absence rather than inventing a stage (issue #616).
  //
  // 🔒 The two halves fail in opposite directions, which is why one case holds
  // both. Refusing the pairing alone is satisfied by DELETING the sentence, and
  // the deletion takes the underivability with it — the one thing a caller who
  // really has no stage has to be told. Requiring the clause alone is satisfied
  // by the retired text, which already carried it. What separates the two is the
  // hedge: *an editor export MAY carry none* is the measured claim and *an editor
  // export carries none* is the retired one, the same words but one.
  //
  // ⚠️ Read off `--help` rather than off `FLAG_MEANINGS`, for CLI71's reason: a
  // wording that stops reaching the page fails here while the source still
  // carries it.
  {
    const surfaces = [
      { where: 'rigc --help', text: runCli(['--help']).stdout },
      { where: 'rigc ingest --help', text: runCli(['ingest', '--help']).stdout },
    ];

    /** The meaning column of the `--stage` row, as `rigc ingest --help` prints it. */
    const stageRow =
      surfaces[1].text
        .split('\n')
        .map((line) => /^ {2}--stage(?: \S+)? {2,}(\S.*)$/.exec(line.replace(/\s+$/, ''))?.[1] ?? '')
        .find((meaning) => meaning !== '') ?? '';

    // A clause, because the pairing is a claim made in one breath: a hedge three
    // sentences away does not make *an editor export carries none* any less of an
    // assertion, and splitting on the punctuation the help wraps its clauses in
    // is what stops one rescuing the other.
    const clausesOf = (text: string): string[] =>
      text
        .replace(/\s+/g, ' ')
        .split(/(?<=[.;:!?])\s+|\s+—\s+|\s*[()]\s*/)
        .map((clause) => clause.trim())
        .filter((clause) => clause !== '');
    const EXPORT = /\bexports?\b/i;
    const ABSENCE = /\bcarr(?:y|ies)\s+(?:none|no\b)|\bno\s+stage\b|\bnever\s+(?:does|carries|has)\b/i;
    const HEDGE = /\bmay\b|\bmight\b|\bcan\b|\bneed not\b/i;
    const pairings = (read: ReadonlyArray<{ where: string; text: string }>): string[] =>
      read.flatMap(({ where, text }) =>
        clausesOf(text)
          .filter((clause) => EXPORT.test(clause) && ABSENCE.test(clause) && !HEDGE.test(clause))
          .map((clause) => `${where} tells a caller an editor export has no stage, unhedged: "${clause}"`),
      );

    // ⛔ Written down, and the one thing here not derived from the tree: they are
    // what a caller who really has no stage needs the row to say, and a scan for
    // the flag's own name would read straight past a row that had stopped saying
    // any of it.
    const REQUIRED: ReadonlyArray<{ what: string; test: RegExp }> = [
      { what: 'that rigc cannot derive a stage', test: /\bcannot be derived\b|\bnot derivable\b|\bnever derived\b/i },
      { what: 'what posing gives instead', test: /\banimated\b/i },
      { what: 'which file the flag is for', test: /\bdeclares none\b|\bcarries none\b|\bhas none\b/i },
    ];

    const stageProbes = [
      ...(stageRow === ''
        ? ['`rigc ingest --help` printed no `--stage` row — this case cannot conclude anything']
        : REQUIRED.filter(({ test }) => !test.test(stageRow)).map(({ what }) => `the --stage row does not say ${what}`)),
      ...pairings(surfaces),
    ];
    const stageHeld = stageProbes.length === 0;
    say(
      'CLI74_THE_STAGE_HELP_SAYS_A_SKELETON_MAY_LACK_A_STAGE_AND_NOT_THAT_AN_EDITOR_EXPORT_DOES',
      stageHeld,
      probeDetail(
        stageHeld,
        stageProbes,
        `the --stage row (${stageRow.length} characters) says all ${REQUIRED.length} of: ` +
          `${REQUIRED.map(({ what }) => what).join(', ')}; and across ${surfaces.length} help surface(s) ` +
          `(${surfaces.map(({ where }) => where).join(', ')}, ` +
          `${surfaces.reduce((n, surface) => n + clausesOf(surface.text).length, 0)} clause(s) read) not one pairs ` +
          'an editor export with an absent stage without hedging it',
        (count) => `${count} thing(s) the --stage help says or fails to say:`,
      ),
      'issue #616: the row said an editor export carries no stage and the flag is how you supply one, which #594 ' +
        'measured false of all twelve exports in the corpus — they declare the box and `ingest` reads it straight ' +
        'through. The true sentence is narrower and it is about the file: a skeleton JSON need not carry a stage, ' +
        'and when it does not there is nothing to derive one from. ⚠️ Both halves, because either alone is ' +
        'satisfied by the defect pointed the other way — a deleted sentence carries no false pairing, and the ' +
        'retired sentence carried every required clause',
    );

    // The positive control. Three plants, and the third is the one that decides
    // whether this rule reads an assertion or a word: the measured claim is the
    // retired sentence with `MAY` in it, so a rule that faulted it would be
    // faulting `export` and reporting it as a judgement about stages.
    const RETIRED_ROW = 'An editor export carries none and rigc refuses a compile without one';
    const RETIRED_OVERVIEW = 'setup stage (--stage; an export carries none) and how the spec reaches the art';
    const HEDGED = 'An editor export MAY carry none, and every one measured here carries a box';
    const struck = stageRow.replace(new RegExp(REQUIRED[0].test.source, 'i'), 'is derived from the art');

    // 🔒 Both marks, because a plant is made into a surface that can carry a
    // fault of its OWN: the overview plant goes into the real `rigc --help`, so a
    // pairing already standing there would satisfy the row that reports this
    // plant going unnoticed. The baseline is the same surface under the same
    // label, which is what makes the subtraction exact — nothing here moves a
    // clause, it only adds one (issue #506).
    const planted = (text: string): string[] => pairings([{ where: 'plant', text }]);
    const rowStanding = planted(stageRow);
    const overviewStanding = planted(surfaces[0].text);
    const stagePlants = [
      ...(raisedBy(planted(`${stageRow} ${RETIRED_ROW}.`), { was: rowStanding, at: 'plant' }).length > 0
        ? []
        : ['the retired sentence planted back into the --stage row was not faulted']),
      ...(raisedBy(planted(`${surfaces[0].text}\n${RETIRED_OVERVIEW}`), { was: overviewStanding, at: 'plant' }).length > 0
        ? []
        : ['the retired parenthetical planted back into `rigc --help`\'s ingest paragraph was not faulted']),
      ...(raisedBy(planted(`${stageRow} ${HEDGED}.`), { was: rowStanding, at: 'plant' }).length === 0
        ? []
        : [
            'the hedged sentence — the claim the corpus supports — was faulted too, so this rule reads the word ' +
              '"export" rather than what the clause asserts about one',
          ]),
      ...(struck === stageRow
        ? ['the underivability clause could not be struck from the row, so the required half was never planted']
        : REQUIRED.some(({ test }) => !test.test(struck))
          ? []
          : ['the row with its underivability clause struck still satisfied every required clause']),
    ];
    const plantsHeld = stagePlants.length === 0;
    say(
      'CLI75_THE_STAGE_HELP_RULE_FAULTS_THE_RETIRED_SENTENCE_AND_LEAVES_THE_HEDGED_ONE_ALONE',
      plantsHeld,
      probeDetail(
        plantsHeld,
        stagePlants,
        'the retired row sentence and the retired overview parenthetical are each faulted where they used to ' +
          'stand, the same sentence hedged with "MAY" is not, and the row with its underivability clause struck ' +
          `fails ${REQUIRED.filter(({ test }) => !test.test(struck)).length} of ${REQUIRED.length} required ` +
          'clause(s); none of the four plants is in the tree',
      ),
      'CLI74 passing means nothing until it has been seen to fail, and a one-sided plant would not have been ' +
        'enough here: a rule that faulted every mention of an editor export would fault the corrected sentence ' +
        'too and print the same PASS on a tree that had simply stopped talking about exports',
    );

    // --- CLI76: the measurement the sentence rests on -------------------------
    //
    // ⚠️ Fetched, not tracked — an absent `examples/` is a HOLE here and never a
    // pass, the way `IG11` and `IG16` report one.
    //
    // 🔒 Not a second ingest run. `IG16` already ingests every export in this
    // corpus and gates `blockers.length === 0`, which covers a `NO_STAGE` blocker
    // without naming it; what was missing is the fact underneath, said out loud
    // where the sentence lives. So this reads the twelve headers and nothing
    // else, and it is what stops CLI74 being a rule about vocabulary: the day an
    // export in this corpus stops declaring a box, the help's hedged sentence
    // stops being a hedge and this goes red, rather than CLI74 staying green on a
    // word list.
    const stageCorpus = corpusExports();
    if (stageCorpus.length === 0) {
      console.log(`  SKIP  CLI76 did not run: no editor export under ${INGEST_CORPUS_ROOT}.`);
      console.log('          run `bun run fetch-examples` and re-run this suite.');
      console.log(
        '          ⚠️ This is a HOLE in this run, not a pass — the sentence CLI74 holds was measured against a ' +
          'word list and against no editor export at all.',
      );
    } else {
      const STAGE_FIELDS = ['x', 'y', 'width', 'height'] as const;
      const corpusProbes: string[] = [];
      for (const entry of stageCorpus) {
        const head = ((JSON.parse(readFileSync(entry.path, 'utf8')) as Record<string, unknown>).skeleton ?? {}) as Record<
          string,
          unknown
        >;
        const missing = STAGE_FIELDS.filter((field) => typeof head[field] !== 'number');
        if (missing.length > 0) corpusProbes.push(`${entry.label} declares no ${missing.join('/')}`);
      }
      const corpusHeld = corpusProbes.length === 0;
      say(
        'CLI76_EVERY_EDITOR_EXPORT_IN_THE_CORPUS_DECLARES_THE_STAGE_THE_HELP_ONCE_SAID_IT_LACKS',
        corpusHeld,
        probeDetail(
          corpusHeld,
          corpusProbes,
          `${stageCorpus.length} editor export(s) under ${INGEST_CORPUS_ROOT}, and every one declares all ` +
            `${STAGE_FIELDS.length} of skeleton.${STAGE_FIELDS.join('/')} — so \`ingest\` takes the early return ` +
            'on each, no NO_STAGE finding can arise, and --stage is needed by none of them',
          (count) => `${count} export(s) carry no stage, which the --stage help may now say of them:`,
        ),
        'the measurement issue #594 made, and issue #616 is the last place it had not reached. It is the fact the ' +
          'help sentence is about, kept beside the sentence: `IG16` is the run that ingests these twelve and gates ' +
          'no blocker, and this names why a NO_STAGE blocker is not among them without ingesting anything twice',
      );
    }
  }

  // --- CLI77-CLI81: `explain` poses, so it needs the art a pose resolves -----
  //
  // 🚨 `explain` loads the emitted pair through `spine-core` to measure what each
  // deform key did, and that load resolves EVERY attachment against the atlas —
  // deformed or not. On the specs `ingest --art none` writes there is nothing to
  // resolve against: the entries state a size and name no image, so the compile
  // atlases nothing, and the load threw the runtime's own `Region not found in
  // atlas: shade (attachment: shade)` with a spine-core stack trace under it and
  // exit 1 (issue #697). `build` reads those same two files through `--atlas-in
  // <pack>` and gates them green, which is what made the gap a gap rather than a
  // limit — and `--atlas-in` already reached `explain` through the shared cut
  // resolver, so what was missing on that half was the help row saying so.
  //
  // ⭐ The fixture is written here rather than taken from the tree, because the
  // shape under test is a spec with sizes and NO art and every rig in this
  // repository has art. Its pack is a few lines of atlas text in rigc's own
  // emitted dialect: a pose reads region rectangles out of the TEXT and never
  // opens a page, which is why an attachment resolves against a pack whose PNG
  // does not exist. Nothing here is fetched, so none of these five can HOLE.
  {
    const artless = mkdtempSync(join(harnessTemp(), 'rigc-sizes-only-'));
    const rigPath = join(artless, 'rig.json');
    const motionPath = join(artless, 'motion.json');
    const packPath = join(artless, 'pack.atlas');
    const outDir = join(artless, 'out');
    // The slot, the placeholder and the animation are three different words on
    // purpose: a refusal that names one of them can then be told from one that
    // names all three, which is the whole of what CLI78 measures. They are bound
    // once and read by the fixture, the probes and the plants alike, so nothing
    // below is a second spelling of a name this block chose.
    const slot = 'lamp';
    const placeholder = 'shade';
    const animation = 'sway';
    writeFileSync(
      rigPath,
      JSON.stringify({
        spec: 'rigc-rig/1',
        name: placeholder,
        skeleton: { width: 200, height: 200 },
        bones: [{ name: 'root' }, { name: slot, parent: 'root', x: 0, y: 40 }],
        slots: [{ name: slot, bone: slot, attachment: placeholder }],
        skins: { default: { [slot]: { [placeholder]: { width: 64, height: 48 } } } },
      }),
    );
    writeFileSync(
      motionPath,
      JSON.stringify({
        spec: 'rigc-motion/1',
        archetype: placeholder,
        cut: placeholder,
        easings: {},
        animations: {
          [animation]: {
            duration: 1,
            loop: true,
            tracks: [{ bone: slot, property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 1, v: [12] }] }],
          },
        },
      }),
    );
    writeFileSync(
      packPath,
      `pack.png\nsize: 64, 48\nfilter: Linear, Linear\npma: false\n${placeholder}\nbounds: 0, 0, 64, 48\noffsets: 0, 0, 64, 48\nrotate: 0\n`,
    );

    const withPack = runCli(['explain', '--rig', rigPath, '--motion', motionPath, '--out', outDir, '--atlas-in', packPath]);
    // The report is checked on what the two specs put in it rather than on a
    // count of its sections: a section list is this fixture's shape and would go
    // red the day `explain` grows a block, while the slot and the animation are
    // what the files say and what the report is an account OF.
    const missing = [`setup=${placeholder}`, `${animation}  declared=1s`, `${slot}.rotate`].filter(
      (said) => !withPack.stdout.includes(said),
    );
    say(
      'CLI77_EXPLAIN_READS_A_SIZE_ONLY_SPEC_THROUGH_THE_PACK_ITS_SIZES_WERE_WRITTEN_FOR',
      withPack.status === 0 && withPack.stderr === '' && missing.length === 0,
      `exit=${String(withPack.status)} stderr=${JSON.stringify(withPack.stderr.split('\n')[0])} ` +
        (missing.length === 0
          ? "the report names the slot's setup attachment, the animation and its one track"
          : `the report never printed: ${missing.join(', ')}`),
      'the half of #697 that was reachable and undocumented: the cut resolver has always read `--atlas-in` for ' +
        'every command that goes through it, so this exact run was green before the flag was listed anywhere. ' +
        'It is here as the positive half — a rule that only ever refuses is a rule nobody can tell from a break',
    );

    const withoutPack = runCli(['explain', '--rig', rigPath, '--motion', motionPath, '--out', outDir]);
    /**
     * What the refusal has to say, as a probe list — one sentence per term that
     * is NOT there. The plants below are handed the same function, so what they
     * catch is what the live run is being held to rather than a second reading
     * of it, and every content probe reads rigc's OWN line rather than stderr at
     * large: a term that reaches the screen only inside somebody else's stack
     * trace is not a term the refusal said.
     */
    const refusalFaults = (status: number | null, stderr: string): string[] => {
      const said = stderr.split('\n').find((line) => line.startsWith('rigc explain: ')) ?? '';
      return [
        ...(status === 2 ? [] : [`it exited ${String(status)} rather than 2`]),
        ...(said === '' ? ['it printed no `rigc explain:` line at all'] : []),
        ...(said.includes(`slot "${slot}"`) ? [] : ['it does not name the slot']),
        ...(said.includes(`placeholder "${placeholder}"`) ? [] : ['it does not name the placeholder']),
        ...(said.includes(`wants region "${placeholder}"`) ? [] : ['it does not name the region that was wanted']),
        ...(said.includes('--atlas-in') ? [] : ['it does not name `--atlas-in`, the way this spec reaches art']),
        ...(said.includes('--images') ? [] : ['it does not name `--images`, the other way art reaches a compile']),
        ...(/^\s+at \S+ \(/m.test(stderr) ? ['it carries a stack frame'] : []),
        ...(stderr.includes('Region not found in atlas') ? ["it hands back the runtime's own sentence"] : []),
      ];
    };
    const liveFaults = refusalFaults(withoutPack.status, withoutPack.stderr);
    say(
      'CLI78_A_SPEC_WITH_NO_ART_TO_POSE_IS_REFUSED_BY_NAME_RATHER_THAN_THROWN_THROUGH',
      liveFaults.length === 0,
      probeDetail(
        liveFaults.length === 0,
        liveFaults,
        `exit=${String(withoutPack.status)}, and the refusal names the slot, the placeholder, the region it ` +
          'wanted and both ways art reaches a compile, with no stack frame under it',
        (count) => `${count} thing(s) the refusal owes an author it did not say:`,
      ),
      'the branch point printed the whole bone and timeline dump and then died inside `AtlasAttachmentLoader` at ' +
        'exit 1, on the one input `docs/INGEST.md` §2.0 sends an author to — a runtime exception standing in for ' +
        "rigc's own sentence, which is the first paragraph of CLAUDE.md inverted",
    );

    // CLI78 passing means nothing until the criterion has been seen to fault, so
    // it is handed the shape the branch point actually printed and four
    // abridgements of the live one — each breaking a different term of the
    // sentence and none of them touching the function that reads it.
    const plants: Array<[string, number | null, string]> = [
      [
        'the runtime exception this used to print',
        1,
        `error: Region not found in atlas: ${placeholder} (attachment: ${placeholder})\n` +
          '      at findRegion (node_modules/@esotericsoftware/spine-core/dist/AtlasAttachmentLoader.js:58:23)\n',
      ],
      ['the same refusal at exit 0', 0, withoutPack.stderr],
      [
        'the refusal with its object dropped',
        2,
        withoutPack.stderr.split(`skin "default" slot "${slot}" placeholder "${placeholder}": `).join(''),
      ],
      [
        'the refusal with the region it wanted left vague',
        2,
        withoutPack.stderr.split(`wants region "${placeholder}"`).join('wants a region'),
      ],
      [
        'the refusal with neither remedy named',
        2,
        withoutPack.stderr.split('--atlas-in').join('a pack flag').split('--images').join('a loose-art flag'),
      ],
    ];
    const uncaught = plants.filter(([, status, stderr]) => refusalFaults(status, stderr).length === 0).map(([what]) => what);
    say(
      'CLI79_THE_REFUSAL_CRITERION_FAULTS_THE_RUNTIME_EXCEPTION_AND_EVERY_ABRIDGED_SENTENCE',
      uncaught.length === 0 && liveFaults.length === 0,
      probeDetail(
        uncaught.length === 0 && liveFaults.length === 0,
        [
          ...uncaught.map((what) => `${what} passed the criterion unfaulted`),
          ...(liveFaults.length === 0 ? [] : ['the live refusal itself faulted, so this control cannot be two-sided']),
        ],
        `${plants.length} planted stderr(s) each faulted by name, and the live refusal faulted nothing — the two ` +
          'sides a criterion needs before a green from it means anything',
        (count) => `${count} side(s) of this control did not hold:`,
      ),
      'a criterion assembled out of `includes` is exactly the shape that goes green on a sentence nobody wrote: ' +
        'every plant here leaves the reader intact and breaks the DATA, which is the only way to find out whether ' +
        'the reader reads',
    );

    // Read off `--help` rather than off `FLAG_MEANINGS`, for CLI71's reason — a
    // wording that stops reaching the page has stopped being the UI — and
    // compared against `build`'s own row, because the claim is that this is the
    // SAME flag rather than a second one worded here.
    const atlasInRow = (command: string): string =>
      (runCli([command, '--help']).stdout.split('\n').find((line) => line.startsWith('  --atlas-in ')) ?? '')
        .replace(/\s+/g, ' ')
        .trim();
    const explainRow = atlasInRow('explain');
    const buildRow = atlasInRow('build');
    say(
      'CLI80_EXPLAIN_HELP_LISTS_ATLAS_IN_IN_THE_WORDING_BUILD_PRINTS',
      explainRow !== '' && explainRow === buildRow,
      explainRow === ''
        ? '`explain --help` prints no `--atlas-in` row at all, so the flag is reachable and undocumented'
        : explainRow === buildRow
          ? `both commands print ${JSON.stringify(explainRow.slice(0, 72))}…, one wording for one flag`
          : `explain prints ${JSON.stringify(explainRow.slice(0, 48))}… where build prints ${JSON.stringify(buildRow.slice(0, 48))}…`,
      'the flag worked and no page said so, which for a tool whose messages are its UI is the same as not having ' +
        'it: an agent that cannot see the rig cannot try a flag it has never been shown',
    );

    // The other side of CLI78, on a rig whose art DOES resolve: the pre-check
    // has to be invisible there, and the DEFORM block is the proof the pose it
    // guards actually ran rather than being skipped into a green.
    const withArt = runCli([
      'explain',
      '--rig',
      'gallery/look/rig.json',
      '--motion',
      'gallery/look/motion.json',
      '--out',
      join(artless, 'look-out'),
    ]);
    const deformLines = withArt.stdout.split('\n').filter((line) => line.startsWith('  DEFORM  ')).length;
    say(
      'CLI81_A_RIG_WHOSE_ART_RESOLVES_STILL_POSES_AND_PRINTS_ITS_DEFORM_BLOCK',
      withArt.status === 0 && withArt.stderr === '' && deformLines > 0,
      `exit=${String(withArt.status)} stderr=${JSON.stringify(withArt.stderr.split('\n')[0])} ` +
        `DEFORM key line(s): ${deformLines}`,
      'a check that runs before a pose is one refusal away from refusing every rig in the tree, and the cheapest ' +
        'way for it to be wrong is to be right about a name and wrong about the atlas it reads names out of',
    );
  }

  // --- CLI82-CLI83: the rectangle a turned region occupies, on the line that
  // already says where it is (issue #718) -------------------------------------
  //
  // ⭐ The atlas line prints the DRAWING's size, because that is what an
  // attachment's width and height mean — and a packer that turned the drawing a
  // quarter to fit it wrote `bounds:` in the drawing's orientation too. So
  // neither the report nor the pack stated the rectangle an author has to cut
  // out of the page to measure a part against a rendered frame, and the one
  // place rigc printed it was `A06`'s overlap text, reachable only under
  // `--profile spine-html`. `pageFootprint` has derived that rectangle for every
  // reader of it since issue #579; nothing an author reads said it.
  //
  // 🔒 The pair is what makes either half worth anything, and one pack supplies
  // both sides of `CLI82` on its own: the probe rig's two parts are 12x8 and
  // 6x6, so at `rotate: 90` the first has a footprint `bounds:` does not state
  // and the second has one it does. The rule is therefore measured as an `iff`
  // rather than as "a turned region carries a clause", which is the form that
  // would go quiet the day the clause started printing a restatement.
  //
  // ⚠️ `CLI83` is "no line this repository already quotes moves", in the only
  // form a run holding one version of the tool can state it: on a pack laid flat
  // by the same packer, nothing is appended after the coordinates. Byte identity
  // against the branch point is measurable, but only from outside a run — the
  // landing measures it there, against a `git archive` copy of the branch point.
  {
    const dirs = writeProbeRig();
    const motionPath = join(dirs.dir, 'probe.motion.json');
    writeFileSync(motionPath, `${JSON.stringify(STATIC_MOTION, null, 2)}\n`);
    const parts = ['block', 'marker'].map((region) => ({ region, absPath: join(dirs.dir, `${region}.png`) }));
    type PackedRegion = ParsedAtlas['regions'][number];
    /** A `--atlas-in` build through one pack: its exit, and its part lines by region name. */
    const buildThrough = (
      pack: ReturnType<typeof turnedPack>,
      out: string,
    ): { status: number | null; stderr: string; stdout: string; lines: Map<string, string> } => {
      const run = runCli([
        'build',
        '--rig',
        dirs.rigPath,
        '--motion',
        motionPath,
        '--out',
        join(dirs.dir, out),
        '--atlas-in',
        pack.atlasPath,
      ]);
      const lines = new Map<string, string>();
      for (const line of run.stdout.split('\n')) {
        const named = /^ {2}\.{2} {6}(\S+) +\d+x\d+ {2}<- /.exec(line);
        if (named) lines.set(named[1], line);
      }
      return { status: run.status, stderr: run.stderr, stdout: run.stdout, lines };
    };
    const regionsOf = (pack: ReturnType<typeof turnedPack>): Map<string, PackedRegion> =>
      new Map(parseAtlasText(readFileSync(pack.atlasPath, 'utf8')).regions.map((r) => [r.name.trim(), r]));
    /**
     * The whole criterion, as one function, so the live line and the forged ones
     * are judged by the same thing rather than by two readings of it: the clause
     * is present exactly where `pageFootprint`'s rectangle is not the one
     * `bounds:` states, and its two numbers are that rectangle's.
     */
    const clauseFaults = (region: PackedRegion, line: string): string[] => {
      const foot = pageFootprint(region);
      const stated = foot.width === region.width && foot.height === region.height;
      const want = `, occupies ${foot.width}x${foot.height}`;
      const name = region.name.trim();
      if (stated) {
        return / occupies \d+x\d+/.test(line)
          ? [`"${name}" occupies the rectangle its own bounds: line states and the report restates it: ${JSON.stringify(line)}`]
          : [];
      }
      return line.endsWith(want)
        ? []
        : [`the line for "${name}" does not end in "${want}": ${JSON.stringify(line)}`];
    };

    const quarter = turnedPack(parts, 90, 90, dirs.dir);
    const quarterRun = buildThrough(quarter, 'out_quarter');
    const quarterRegions = regionsOf(quarter);
    const clauseProbes: string[] = [];
    if (quarterRun.status !== 0) {
      clauseProbes.push(
        `the build through a rotate: 90 pack exited ${String(quarterRun.status)}: ` +
          JSON.stringify(quarterRun.stderr.split('\n')[0]),
      );
    }
    let transposed = 0;
    let untransposed = 0;
    const said: string[] = [];
    for (const [name, region] of quarterRegions) {
      const line = quarterRun.lines.get(name);
      if (line === undefined) {
        clauseProbes.push(`the build printed no part line for "${name}", which the pack declares`);
        continue;
      }
      const foot = pageFootprint(region);
      const differs = foot.width !== region.width || foot.height !== region.height;
      if (differs) transposed++;
      else untransposed++;
      clauseProbes.push(...clauseFaults(region, line));
      said.push(`${name} ${region.width}x${region.height} at rotate ${region.degrees} -> ${line.split('<- ')[1] ?? line}`);
      if (!differs) continue;
      // The plant, aimed at the DATA the criterion reads rather than at the
      // criterion: the same line with the two numbers swapped, and the same line
      // with the clause struck out. Either passing would mean this case is
      // reading the clause's presence and not its content.
      const swapped = line.replace(`, occupies ${foot.width}x${foot.height}`, `, occupies ${foot.height}x${foot.width}`);
      if (clauseFaults(region, swapped).length === 0) {
        clauseProbes.push(`the criterion passes a line whose two numbers are swapped: ${JSON.stringify(swapped)}`);
      }
      const struck = line.replace(/, occupies \d+x\d+$/, '');
      if (clauseFaults(region, struck).length === 0) {
        clauseProbes.push(`the criterion passes a line with the clause struck out: ${JSON.stringify(struck)}`);
      }
    }
    clauseProbes.push(
      ...floorProbes(
        [
          [transposed, 1, `${transposed} region(s) of the pack occupy a rectangle their bounds: line does not state`],
          [untransposed, 1, `${untransposed} turned region(s) of the pack occupy the rectangle it does state`],
        ],
        'one turned region of each kind is what makes this an `iff` rather than a count of clauses — a pack of ' +
          'squares could not tell a right print from a swapped one, and a pack of oblongs could not show the ' +
          'clause staying silent',
      ),
    );
    const clauseHeld = clauseProbes.length === 0;
    say(
      'CLI82_A_TURNED_REGIONS_LINE_CARRIES_THE_RECTANGLE_IT_OCCUPIES_ON_ITS_PAGE',
      clauseHeld,
      probeDetail(
        clauseHeld,
        clauseProbes,
        `${quarterRegions.size} region(s) through a rotate: 90 pack — ${said.join('; ')} — every clause equal to ` +
          `\`pageFootprint\`'s rectangle, present on the ${transposed} whose bounds: line does not state it and ` +
          `absent on the ${untransposed} whose does; the same line with its two numbers swapped, and with the ` +
          'clause struck out, are each refused',
      ),
      'an author holding the pack had neither end of this rectangle: `bounds:` is the kept rectangle in the ' +
        "DRAWING's orientation and the size on the left of this line is the drawing's, so the page rectangle was " +
        'the one quantity a turned region never stated. The numbers are `pageFootprint`\'s rather than a second ' +
        'reading of `degrees`, which is the duplication #579 was filed on — four readers derived this rectangle ' +
        'and two derived it wrongly',
    );

    const flat = turnedPack(parts, 0, 0, dirs.dir);
    const flatRun = buildThrough(flat, 'out_flat');
    const flatProbes: string[] = [];
    if (flatRun.status !== 0) {
      flatProbes.push(
        `the build through a rotate: 0 pack exited ${String(flatRun.status)}: ` +
          JSON.stringify(flatRun.stderr.split('\n')[0]),
      );
    }
    for (const [name, line] of flatRun.lines) {
      if (!/ @ \d+,\d+$/.test(line)) {
        flatProbes.push(`the line for "${name}" carries something after its coordinates: ${JSON.stringify(line)}`);
      }
    }
    if (/ occupies /.test(flatRun.stdout)) {
      flatProbes.push('the build through an unturned pack printed an `occupies` clause somewhere in its report');
    }
    // The pairing, and the half that stops this being a case that would pass on a
    // tool that never learnt to print the clause at all.
    if (![...quarterRun.stdout.split('\n')].some((line) => / occupies \d+x\d+$/.test(line))) {
      flatProbes.push('the turned build printed no `occupies` clause either, so this silence says nothing');
    }
    flatProbes.push(
      ...floorProbes(
        [[flatRun.lines.size, parts.length, `${flatRun.lines.size} part line(s) were read`]],
        'a build whose report this case could not read would be silent for a reason that is not the rule',
      ),
    );
    const flatHeld = flatProbes.length === 0;
    say(
      'CLI83_AN_UNTURNED_REGIONS_LINE_ENDS_WHERE_IT_ALWAYS_DID',
      flatHeld,
      probeDetail(
        flatHeld,
        flatProbes,
        `${flatRun.lines.size} part line(s) through a rotate: 0 pack laid out by the same packer — ` +
          `${[...flatRun.lines.values()].map((line) => line.split('<- ')[1] ?? line).join('; ')} — each ending at ` +
          'its coordinates with nothing appended, and no `occupies` anywhere in that report, while the turned ' +
          'build of the same rig printed one',
      ),
      'the clause is a report line and not an emitted byte, so the thing it must not do is move a line somebody ' +
        'already quotes. Byte identity against the branch point cannot be measured inside a run that holds one ' +
        'version of the tool; what can is that nothing was appended, and the turned build beside it is what ' +
        'stops that passing on a tool that prints the clause nowhere',
    );
  }

  // --- CLI84-CLI85: `diff --as`, the flag and the heading it moves (#720) ----
  //
  // The pair is one flag seen from its two ends. `CLI84` is what a caller who
  // spells it like `check`'s — one bare name — is told, and `CLI85` is what the
  // report then prints when the pairing is right. Both run the real subprocess
  // for `CLI71`'s reason: the wording an agent meets is the printed page, not
  // the string in the source.
  //
  // ⛔ No corpus: `gallery/walk` is the one shipped example with exactly ONE
  // animation, which is what makes the two sides pair by position with no flag
  // at all — so the second case measures the heading the feature adds rather
  // than the flag that is optional beside it.
  {
    const dir = mkdtempSync(join(harnessTemp(), 'rigc-diff-as-'));
    const built = join(dir, 'built');
    const build = runCli(['build', '--rig', 'gallery/walk/rig.json', '--motion', 'gallery/walk/motion.json', '--out', built]);
    const skeletonPath = join(built, 'skeleton.json');
    const renamedPath = join(dir, 'renamed.json');
    let was: string[] = [];
    let now: string[] = [];
    if (build.status === 0 && existsSync(skeletonPath)) {
      const skeleton = JSON.parse(readFileSync(skeletonPath, 'utf8')) as Record<string, unknown>;
      const animations = (skeleton.animations ?? {}) as Record<string, unknown>;
      was = Object.keys(animations);
      now = was.map((_, i) => `shot0${i + 1}`);
      skeleton.animations = Object.fromEntries(was.map((name, i) => [now[i], animations[name]]));
      writeFileSync(renamedPath, `${JSON.stringify(skeleton, null, 2)}\n`);
    }
    const ready = build.status === 0 && was.length === 1;

    const bare = runCli(['diff', renamedPath, skeletonPath, '--as', now[0] ?? 'shot01']);
    const bareLine = bare.stderr.split('\n')[0];
    say(
      'CLI84_A_ONE_NAME_AS_IS_REFUSED_WITH_THE_PAIR_IT_TAKES_AND_THE_ROSTERS_EITHER_SIDE',
      ready &&
        bare.status === 2 &&
        bareLine.includes('<candidate>=<reference>') &&
        bareLine.includes(now[0]) &&
        bareLine.includes(was[0]),
      ready
        ? `exit=${String(bare.status)} stderr=${JSON.stringify(bareLine.slice(0, 160))}`
        : `the fixture build exited ${String(build.status)} with ${was.length} animation(s), so this case could not run`,
      '`check --as <name>` takes one name and `diff --as` cannot: it compares two skeletons, either of which may ' +
        'have its own name for the shot, so a caller who carries the habit over from one command to the other has ' +
        'to be told which spelling this one takes and what each side is called',
    );

    const paired = runCli(['diff', renamedPath, skeletonPath]);
    const heading =
      paired.stdout.split('\n').find((line) => line.trim().startsWith('animations (name-agnostic)')) ?? '';
    const namesLine = paired.stdout.split('\n').find((line) => /^\s+\S+\s+names\s/.test(line) && line.includes('0.000')) ?? '';
    say(
      'CLI85_THE_HUMAN_REPORT_HEADS_THE_PAIRED_BLOCK_AND_SAYS_HOW_IT_PAIRED',
      ready &&
        paired.status === 0 &&
        heading.includes('mean 1.000') &&
        heading.includes('paired by position') &&
        heading.includes(`${now[0]}=${was[0]}`) &&
        namesLine !== '',
      ready
        ? `exit=${String(paired.status)} heading=${JSON.stringify(heading.trim().slice(0, 170))}`
        : `the fixture build exited ${String(build.status)} with ${was.length} animation(s), so this case could not run`,
      'a block whose figures depend on a pairing, printed without the pairing beside it, is a measurement of ' +
        'something the reader cannot name — and the heading is where a reader of the console table meets it',
    );
    rmSync(dir, { recursive: true, force: true });
  }

  // --- CLI86-CLI87: a page that is not a PNG, at the commands that open one (#732)
  //
  // The gate's half is PKR49–PKR54. These are the commands that open a page
  // without the gate in front of them — `render` poses the pack, `explain
  // --atlas-in` compiles against it, and a loose build reads each part as the
  // page it becomes — and each of them printed a stack trace out of the reader
  // on the branch point, one line of rigc's source above the message.
  {
    const stackOf = (stderr: string): string[] => stderr.split('\n').filter((line) => /^\s+at /.test(line));
    const webpPack = packWithFirstPageReplaced((_png, page) => minimalWebp(page.width, page.height));
    const honestPack = packWithFirstPageReplaced((png) => png);
    const renderRoot = mkdtempSync(join(harnessTemp(), 'rigc-page-bytes-render-'));
    const honestRender = runCli(['render', '--candidate', honestPack.dir, '--out', join(renderRoot, 'honest')]);
    const webpRender = runCli(['render', '--candidate', webpPack.dir, '--out', join(renderRoot, 'webp')]);
    const firstError = webpRender.stderr.split('\n').find((line) => line.startsWith('rigc')) ?? '';
    const renderProbes = [
      ...(honestRender.status === 0 ? [] : [`the pack with its real page did not render (exit ${String(honestRender.status)})`]),
      ...(webpRender.status === 1 ? [] : [`render exited ${String(webpRender.status)} on the WebP page, where a file refusal is 1`]),
      ...(firstError.startsWith(`rigc: ${webpPack.pagePath} is a WebP image`) ? [] : [`render's refusal reads ${JSON.stringify(firstError.slice(0, 160))}`]),
      ...firstFew(stackOf(webpRender.stderr).map((line) => `a stack frame reached the author: ${line.trim()}`), 'frame(s)'),
    ];
    const renderHeld = renderProbes.length === 0;
    say(
      'CLI86_RENDER_NAMES_A_PAGE_THAT_IS_NOT_A_PNG_BY_PATH_AND_FORMAT_WITHOUT_A_STACK',
      renderHeld,
      probeDetail(
        renderHeld,
        renderProbes,
        `the real pack renders; the WebP one exits ${String(webpRender.status)} on one line naming the page's path ` +
          'and its format, with no stack frame',
      ),
      'render reads every page to draw it, and on the branch point it said `cannot decode PNG …: unexpected end of ' +
        'file` under the source line that threw it — an inflate error about a file that was never a PNG',
    );

    // A loose part, copied out of the fixture so the fixture itself is untouched.
    const looseRoot = mkdtempSync(join(harnessTemp(), 'rigc-page-bytes-loose-'));
    cpSync(OVERLAY.dir, looseRoot, { recursive: true });
    const looseParts = readdirSync(join(looseRoot, 'parts')).filter((name) => name.endsWith('.png')).sort();
    const loosePart = looseParts.length === 0 ? null : join(looseRoot, 'parts', looseParts[0]);
    if (loosePart !== null) {
      const info = readPngInfo(loosePart);
      writeFileSync(loosePart, minimalWebp(info.width, info.height));
    }
    const inCopy = (path: string): string => join(looseRoot, basename(path));
    const looseBuild = runCli([
      'build', '--rig', inCopy(OVERLAY.rigPath), '--motion', inCopy(OVERLAY.motionPath),
      '--manifest', inCopy(OVERLAY.manifestPath), '--out', join(looseRoot, 'out'),
    ]);
    const explained = runCli([
      'explain', '--rig', OVERLAY.rigPath, '--motion', OVERLAY.motionPath, '--manifest', OVERLAY.manifestPath,
      '--atlas-in', webpPack.atlasPath, '--out', join(renderRoot, 'explain'),
    ]);
    const openProbes = [
      ...(loosePart === null ? ['the fixture has no loose part to replace, so the loose route was not measured'] : []),
      ...(looseBuild.status === 1 ? [] : [`the loose build exited ${String(looseBuild.status)}`]),
      ...(loosePart !== null && looseBuild.stderr.includes('rigc compile error: image "parts/') && looseBuild.stderr.includes(`${loosePart} is a WebP image`)
        ? []
        : [`the loose build's refusal reads ${JSON.stringify(looseBuild.stderr.split('\n').find((l) => l.startsWith('rigc')) ?? looseBuild.stderr.slice(0, 160))}`]),
      ...(existsSync(join(looseRoot, 'out', 'skeleton.json')) ? ['the loose build wrote a skeleton anyway'] : []),
      ...(explained.status === 1 ? [] : [`explain --atlas-in exited ${String(explained.status)}`]),
      // `explain` reads the pack it was handed through its links (issue #1773), and names it where it read it.
      ...(explained.stderr.includes(`rigc compile error: --atlas-in ${realpathSync(webpPack.atlasPath)}`) && explained.stderr.includes(`${realpathSync(webpPack.pagePath)} is a WebP image`)
        ? []
        : [`explain's refusal reads ${JSON.stringify(explained.stderr.split('\n').find((l) => l.startsWith('rigc')) ?? explained.stderr.slice(0, 160))}`]),
      ...firstFew(
        [...stackOf(looseBuild.stderr), ...stackOf(explained.stderr)].map((line) => `a stack frame reached the author: ${line.trim()}`),
        'frame(s)',
      ),
    ];
    const openHeld = openProbes.length === 0;
    say(
      'CLI87_EXPLAIN_ATLAS_IN_AND_A_LOOSE_BUILD_NAME_THE_FILE_THAT_IS_NOT_A_PNG_AS_A_COMPILE_ERROR',
      openHeld,
      probeDetail(
        openHeld,
        openProbes,
        `a loose part replaced by a WebP refuses the build as a compile error naming the image, the path and the ` +
          `format, exit ${String(looseBuild.status)} and nothing written; explain --atlas-in against the WebP pack ` +
          `refuses the same way, exit ${String(explained.status)}; no stack frame in either`,
      ),
      '`explain` compiles exactly what `build` compiles, so the naming has to reach it through the compiler rather ' +
        'than be repeated in it — and a loose part is the page of the atlas the default route emits, so it is the ' +
        'same file question asked one step earlier',
    );
    for (const root of [renderRoot, looseRoot, webpPack.dir, honestPack.dir]) rmSync(root, { recursive: true, force: true });
  }

  // --- CLI88-CLI90: `explain` on a page that is not its declared size (#750) ---
  //
  // `explain` never gates, so on a pack whose PNG is not the size its atlas
  // declares nothing stood between the region lift and the figures it printed:
  // the lift addresses the page at the atlas's coordinates, and on such a file
  // those are another part of the picture. The gate's half of the same fact is
  // `A06` (PKR45–PKR48); these are the report's. The contour, which cannot be
  // withheld, is PKR55's.
  {
    const packs = halvedMeshPacks();
    if (typeof packs === 'string') {
      console.log(`  SKIP  the explain page-grid cases (CLI88, CLI89, CLI90) did not run: ${packs}.`);
    } else {
      const lines = (stdout: string): string[] => stdout.split('\n');
      const fanLine = (stdout: string): string => lines(stdout).find((line) => /^  fan +authored /.test(line)) ?? '';
      const figureLines = (stdout: string): string[] =>
        lines(stdout).filter((line) => /covers \d+\.\d+% of the art|\d+ of \d+ vertices sample a texel/.test(line));

      // CLI88 — the card's own case: the page is named, and no figure taken off it is printed.
      const half = explainHalvedMesh(packs, packs.rigs.measured, packs.half);
      const heading = (said: string): string => `  ..    ${said}: every figure below taken off this page's texels is withheld`;
      const withheld = lines(half.stdout).filter((line) => line.includes('not measured: page "'));
      const halfProbes = [
        ...(half.status === 0 ? [] : [`explain exited ${String(half.status)} on the half-resolution pack: ${half.stderr.slice(0, 160)}`]),
        ...packs.said
          .filter((said) => !half.stdout.includes(heading(said)))
          .map((said) => `no line names the page the way A06 does, at the top of the report: ${said}`),
        ...(fanLine(half.stdout).includes(`fit not measured: ${packs.said[0]}`)
          ? []
          : [`the authored mesh's line does not withhold its fit by the page: ${JSON.stringify(fanLine(half.stdout).slice(0, 160))}`]),
        ...(half.stdout.includes(`the count of vertices on undrawn texels is not measured: ${packs.said[0]}`)
          ? []
          : ["the grid's depth block does not withhold its undrawn count by the page"]),
        ...firstFew(
          figureLines(half.stdout).map((line) => `a figure taken off the page's texels was printed: ${line.trim().slice(0, 160)}`),
          'line(s)',
        ),
        ...floorProbes(
          [[withheld.length, 2, `${withheld.length} line(s) withhold a figure by the page`]],
          'the fixture carries one mesh whose fit is measured and one whose depth count is, so fewer means one of ' +
            'the two readers was not reached at all',
        ),
      ];
      const halfHeld = halfProbes.length === 0;
      say(
        'CLI88_EXPLAIN_NAMES_A_PAGE_THAT_IS_NOT_ITS_DECLARED_SIZE_AND_PRINTS_NO_FIGURE_TAKEN_OFF_ITS_TEXELS',
        halfHeld,
        probeDetail(
          halfHeld,
          halfProbes,
          `explain exits ${String(half.status)} on the half-resolution pack, names ${packs.said.length} page(s) with ` +
            `both sizes and both ratios where the report starts, and withholds ${withheld.length} figure(s) by the ` +
            'page where they would have stood; no fit and no undrawn count is printed',
        ),
        'on the branch point this report printed a fit of 68.49% reaching 76.24px, and a depth sheet with 12 of 12 ' +
          'vertices on undrawn texels, for parts that measure 100.00%, 16.00px and 10 of 12 on the page they were ' +
          'packed from — and no line said why. The report is the UI too',
      );

      // CLI89 — the positive control: a pack whose page is its declared size is read through the same texels as
      // the loose parts it was packed from, so its mesh block is the loose route's, figure for figure.
      const declared = explainHalvedMesh(packs, packs.rigs.measured, packs.declared);
      const viaLoose = explainHalvedMesh(packs, packs.rigs.measured, null);
      const declaredMeshes = meshesBlock(declared.stdout);
      const looseMeshes = meshesBlock(viaLoose.stdout);
      const declaredProbes = [
        ...(declared.status === 0 && viaLoose.status === 0
          ? []
          : [`explain exited ${String(declared.status)} on the declared-size pack and ${String(viaLoose.status)} on the loose parts`]),
        ...(declaredMeshes !== '' && declaredMeshes === looseMeshes
          ? []
          : [
              `the declared-size pack's mesh block is not the loose parts': ${JSON.stringify(declaredMeshes.slice(0, 120))} ` +
                `against ${JSON.stringify(looseMeshes.slice(0, 120))}`,
            ]),
        ...firstFew(
          lines(declared.stdout)
            .filter((line) => line.includes('not measured: page "') || line.includes("taken off this page's texels"))
            .map((line) => `a page-grid line on a page that is its declared size: ${line.trim().slice(0, 140)}`),
          'line(s)',
        ),
        ...floorProbes(
          [[figureLines(declared.stdout).length, 2, `${figureLines(declared.stdout).length} figure line(s) printed`]],
          'both readers the half-resolution case withholds have to print here, or the comparison is between two ' +
            'blocks that measured nothing',
        ),
      ];
      const declaredHeld = declaredProbes.length === 0;
      say(
        'CLI89_A_PACK_WHOSE_PAGE_IS_ITS_DECLARED_SIZE_PRINTS_THE_FIGURES_THE_LOOSE_PARTS_MEASURE',
        declaredHeld,
        probeDetail(
          declaredHeld,
          declaredProbes,
          `the declared-size pack's mesh block is the loose parts', ${figureLines(declared.stdout).length} figure ` +
            'line(s) and all, and no line anywhere in its report withholds anything',
        ),
        'withholding is only worth having if a page that is the size it says is left exactly alone — and "exactly" ' +
          'is measurable here, because a truthful pack lifts the same texels the loose parts hold',
      );

      // CLI90 — the honest restatement is measured, not withheld.
      const honest = explainHalvedMesh(packs, packs.rigs.fan, packs.honest);
      const fullFan = explainHalvedMesh(packs, packs.rigs.fan, packs.declared);
      const coverageOf = (stdout: string): string | null => /covers (\d+\.\d+)% of the art/.exec(fanLine(stdout))?.[1] ?? null;
      const honestProbes = [
        ...(honest.status === 0 ? [] : [`explain exited ${String(honest.status)} on the \`scale:\` pack: ${honest.stderr.slice(0, 160)}`]),
        ...(coverageOf(honest.stdout) === null ? [`the \`scale:\` pack's fan line prints no fit: ${JSON.stringify(fanLine(honest.stdout).slice(0, 160))}`] : []),
        ...(coverageOf(honest.stdout) === coverageOf(fullFan.stdout)
          ? []
          : [`the \`scale:\` pack reads coverage ${String(coverageOf(honest.stdout))}% where the declared-size pack reads ${String(coverageOf(fullFan.stdout))}%`]),
        ...firstFew(
          lines(honest.stdout)
            .filter((line) => line.includes('not measured: page "') || line.includes("taken off this page's texels"))
            .map((line) => `a page-grid line on the re-declared pack: ${line.trim().slice(0, 140)}`),
          'line(s)',
        ),
      ];
      const honestHeld = honestProbes.length === 0;
      say(
        'CLI90_THE_SCALE_RESTATEMENT_OF_THE_SAME_FILE_IS_MEASURED_AND_NOT_WITHHELD',
        honestHeld,
        probeDetail(
          honestHeld,
          honestProbes,
          `the half-resolution file under the \`size:\`/\`scale:\` pair A06 prints reads the fan at ` +
            `${String(coverageOf(honest.stdout))}% coverage, as the declared-size pack does, and nothing is withheld`,
        ),
        'the repair the refusal hands over has to bring the figures back, or withholding would be a second ' +
          'refusal with no way out. Coverage and not overshoot is compared here: the overshoot is measured on the ' +
          "page's own texels, and whether its drawing-pixel figure matches is CLI94's question",
      );
    }
    if (typeof packs !== 'string') rmSync(packs.dir, { recursive: true, force: true });
  }


  // --- CLI91–CLI93: the stageless skeleton through the commands (issue #714) -
  //
  //   CLI91  ingest   exit 0, no BLOCK line, the absence written as the null pair
  //   CLI92  render   one line saying the framing is the posed extent; frames
  //                   byte-identical to the staged twin's; no such line on it
  //   CLI93  preview  the same line for the player; none on the staged twin
  //
  // The twin is the articulated fixture compiled twice, once as it is (its crop
  // is its stage) and once stating the absence, so the two artifacts differ in
  // the header and nowhere else (S90 measures that).
  {
    const say = (name: string, ok: boolean, detail: string, why: string): void => {
      bad += reportCase(name, ok, detail, why);
    };
    const root = buildRootIn(ARTICULATED.dir, 'rigc-cli-stageless-');
    const stagedOpts: Options = { ...optsForFixture(ARTICULATED), outDir: join(root, 'staged') };
    mkdirSync(stagedOpts.outDir, { recursive: true });
    const stagelessOpts = stagelessOptionsFor(ARTICULATED, root, 'stageless');
    for (const opts of [stagedOpts, stagelessOpts]) {
      const result = compile(opts);
      writeFileSync(join(opts.outDir, 'skeleton.json'), result.skeletonText);
      writeFileSync(join(opts.outDir, 'skeleton.atlas'), result.atlasText);
    }
    const outputLines = (stdout: string): string[] => stdout.split('\n');
    const framingLines = (stdout: string): string[] => outputLines(stdout).filter((line) => /^ {2}\.\. {4}framing /.test(line));

    // CLI91
    const specs = join(root, 'specs');
    const ingested = runCli(['ingest', join(stagelessOpts.outDir, 'skeleton.json'), '--out', specs, '--art', 'none']);
    const writtenRig = existsSync(join(specs, 'rig.json'))
      ? ((JSON.parse(readFileSync(join(specs, 'rig.json'), 'utf8')) as Record<string, unknown>).skeleton as Record<string, unknown> | undefined)
      : undefined;
    const blockLines = outputLines(ingested.stdout).filter((line) => /^ {2}BLOCK /.test(line));
    const ingestProbes = [
      ...(stageFieldsOf(readFileSync(join(stagelessOpts.outDir, 'skeleton.json'), 'utf8')).length === 0
        ? []
        : ['the stageless build carries a stage field, so ingest was not handed the shape this case is about']),
      ...(ingested.status === 0 ? [] : [`rigc ingest exited ${String(ingested.status)}: ${ingested.stderr.slice(0, 160)}`]),
      ...blockLines.map((line) => `a blocker was printed: ${line.trim().slice(0, 140)}`),
      ...(writtenRig?.width === null && writtenRig?.height === null
        ? []
        : [`the written rig spec's skeleton is ${JSON.stringify(writtenRig)}, not the stated absence`]),
    ];
    const ingestHeld = ingestProbes.length === 0;
    say(
      'CLI91_INGEST_OF_A_STAGELESS_SKELETON_EXITS_ZERO_AND_WRITES_THE_ABSENCE',
      ingestHeld,
      probeDetail(
        ingestHeld,
        ingestProbes,
        `rigc ingest on the stageless build exited 0 with no BLOCK line, and rig.json states skeleton ` +
          `${JSON.stringify(writtenRig)}`,
        (count) => `${count} thing(s) the command did not do:`,
      ),
      'the exit code is what a census counts, so the absence has to leave it at 0 at the command and not only in ' +
        'the function IG06 calls — a blocker there was the exam\'s round trip failing on every production file',
    );

    // CLI92
    const renderedStaged = runCli(['render', '--candidate', stagedOpts.outDir, '--out', join(root, 'render-staged')]);
    const renderedStageless = runCli(['render', '--candidate', stagelessOpts.outDir, '--out', join(root, 'render-stageless')]);
    const frameFiles = (dir: string): string[] =>
      existsSync(dir)
        ? readdirSync(dir, { recursive: true })
            .map(String)
            .filter((file) => file.endsWith('.png'))
            .sort()
        : [];
    const stagedFrames = frameFiles(join(root, 'render-staged'));
    const stagelessFrames = frameFiles(join(root, 'render-stageless'));
    const renderProbes = [
      ...(renderedStaged.status === 0 && renderedStageless.status === 0
        ? []
        : [`render exited ${String(renderedStaged.status)} (staged) and ${String(renderedStageless.status)} (stageless)`]),
      ...(framingLines(renderedStageless.stdout).length === 1
        ? []
        : [`the stageless render printed ${framingLines(renderedStageless.stdout).length} framing line(s), not 1`]),
      ...framingLines(renderedStageless.stdout)
        .filter((line) => !line.includes('posed extent') || !line.includes('declares no stage'))
        .map((line) => `the framing line does not say the posed extent stands for no stage: ${line.trim()}`),
      ...(framingLines(renderedStaged.stdout).length === 0 ? [] : ['the staged render printed a framing line too']),
      ...(stagedFrames.length > 0 && stagedFrames.join('|') === stagelessFrames.join('|')
        ? []
        : [`the two renders wrote ${stagedFrames.length} and ${stagelessFrames.length} frame file(s) under different names`]),
      ...stagedFrames
        .filter((file) => existsSync(join(root, 'render-stageless', file)))
        .filter((file) => !readFileSync(join(root, 'render-staged', file)).equals(readFileSync(join(root, 'render-stageless', file))))
        .slice(0, 3)
        .map((file) => `${file} differs between the staged and the stageless render`),
    ];
    const renderHeld = renderProbes.length === 0;
    say(
      'CLI92_RENDER_OF_A_STAGELESS_SKELETON_SAYS_IT_FRAMES_THE_POSED_EXTENT_AND_DRAWS_THE_SAME_FRAMES',
      renderHeld,
      probeDetail(
        renderHeld,
        renderProbes,
        `${stagedFrames.length} frame file(s), byte-identical between the staged and the stageless render; the ` +
          `stageless run printed "${framingLines(renderedStageless.stdout)[0]?.trim() ?? ''}", the staged run no such line`,
        (count) => `${count} thing(s) the stageless render did not do:`,
      ),
      'issue #714 asks the framing to label the animated extent where a stage is absent, never a default. The ' +
        'frames are compared byte for byte because the label is only honest if nothing stood in for the stage — ' +
        'and the staged twin is held to printing nothing, so its output stays what it always was',
    );

    // CLI93
    const previewStaged = runCli(['preview', '--candidate', stagedOpts.outDir, '--out', join(root, 'staged.html')]);
    const previewStageless = runCli(['preview', '--candidate', stagelessOpts.outDir, '--out', join(root, 'stageless.html')]);
    const previewProbes = [
      ...(previewStaged.status === 0 && previewStageless.status === 0
        ? []
        : [`preview exited ${String(previewStaged.status)} (staged) and ${String(previewStageless.status)} (stageless)`]),
      ...(framingLines(previewStageless.stdout).length === 1
        ? []
        : [`the stageless preview printed ${framingLines(previewStageless.stdout).length} framing line(s), not 1`]),
      ...framingLines(previewStageless.stdout)
        .filter((line) => !line.includes('posed extent') || !line.includes('declares no stage'))
        .map((line) => `the framing line does not say the posed extent stands for no stage: ${line.trim()}`),
      ...(framingLines(previewStaged.stdout).length === 0 ? [] : ['the staged preview printed a framing line too']),
    ];
    const previewHeld = previewProbes.length === 0;
    say(
      'CLI93_PREVIEW_OF_A_STAGELESS_SKELETON_SAYS_THE_PLAYER_FRAMES_THE_POSED_EXTENT',
      previewHeld,
      probeDetail(
        previewHeld,
        previewProbes,
        `the stageless preview printed "${framingLines(previewStageless.stdout)[0]?.trim() ?? ''}", the staged one no such line`,
        (count) => `${count} thing(s) the stageless preview did not do:`,
      ),
      'the page states no viewport, so the Spine Web Player frames the animation it plays by its own posed ' +
        'bounds on every skeleton; on one with no stage that has to be said rather than left for a reader to ' +
        'guess which rectangle the page used',
    );
    rmSync(root, { recursive: true, force: true });
  }

  // --- CLI94–CLI96: a fit's overshoot is stated in the drawing's pixels (#762) ---
  //
  // `explain`'s fit line says `px`, and on a page that declares a `scale:` the
  // distance behind it was taken on the page's texels: one mesh over one
  // drawing read 16.00px on the declared-size page, 8.00px on its `scale: 0.5`
  // restatement and 32.00px on a `scale: 2` one. The figure is now the texel
  // distance over the stated scale, and the line names the grid it was taken
  // on. The relation is measured against the texels themselves: `halfParts`
  // hands the `scale: 0.5` page's own texels over as loose parts, a route with
  // no scale to divide by, so what the scaled page prints has to be that
  // figure over the scale — derived, not typed.
  {
    const packs = halvedMeshPacks();
    if (typeof packs === 'string') {
      console.log(`  SKIP  the overshoot-unit cases (CLI94, CLI95, CLI96) did not run: ${packs}.`);
    } else {
      const explainOn = (rig: string, images: string, atlasIn: string | null): ReturnType<typeof runCli> =>
        runCli([
          'explain', '--rig', rig, '--motion', packs.motionPath, '--images', images,
          ...(atlasIn === null ? [] : ['--atlas-in', atlasIn]),
          '--out', join(packs.dir, 'explain-unit'),
        ]);
      const lineOf = (stdout: string, slot: string, kind: string): string =>
        stdout.split('\n').find((line) => new RegExp(`^  ${slot} +${kind} `).test(line)) ?? '';
      const reachOf = (line: string): string | null => /reaching (\d+\.\d+)px past it/.exec(line)?.[1] ?? null;
      const gridClause = (scale: number): string =>
        `(the drawing's pixels, measured on the page's texels at scale: ${scale} — a texel is ${(1 / scale).toFixed(2)}px of the drawing)`;
      const anyGridClause = "measured on the page's texels at scale:";
      // The texel figure, off the route that has no scale: what the `scale: 0.5` page measures on, undivided.
      const texelFigure = (rig: string): number | string => {
        try {
          const result = compile({ rigPath: rig, motionPath: packs.motionPath, outDir: join(packs.dir, 'texels'), imagesDir: packs.halfParts });
          return result.meshes[0]?.overshoot ?? 'the loose texel parts compiled no fit';
        } catch (err) {
          return err instanceof Error ? err.message : String(err);
        }
      };
      const agreesWith = (printed: string | null, figure: number | string): boolean =>
        printed !== null && typeof figure === 'number' && printed === (figure / packs.ratio).toFixed(2);

      // CLI94 — the authored fan, on the two `scale:` pages and the declared-size one.
      const onDeclared = lineOf(explainOn(packs.rigs.fan, packs.parts, packs.declared).stdout, 'fan', 'authored');
      const coarse = explainOn(packs.rigs.fan, packs.parts, packs.honest);
      const fine = explainOn(packs.rigs.fan, packs.parts, packs.twice);
      const onCoarse = lineOf(coarse.stdout, 'fan', 'authored');
      const onFine = lineOf(fine.stdout, 'fan', 'authored');
      const fanTexels = texelFigure(packs.rigs.fan);
      const fanProbes = [
        ...(coarse.status === 0 && fine.status === 0
          ? []
          : [`explain exited ${String(coarse.status)} on the \`scale: ${packs.ratio}\` pack and ${String(fine.status)} on the \`scale: ${1 / packs.ratio}\` one`]),
        ...(reachOf(onDeclared) === null ? [`the declared-size pack's fan line prints no overshoot: ${JSON.stringify(onDeclared.slice(0, 160))}`] : []),
        ...(
          [
            [packs.ratio, onCoarse],
            [1 / packs.ratio, onFine],
          ] as const
        ).flatMap(([scale, line]) => [
          ...(reachOf(line) === reachOf(onDeclared)
            ? []
            : [`the \`scale: ${scale}\` page reads the fan ${String(reachOf(line))}px past its art where the declared-size page reads ${String(reachOf(onDeclared))}px`]),
          ...(line.includes(gridClause(scale))
            ? []
            : [`the \`scale: ${scale}\` page's fan line does not name the grid it was measured on: ${JSON.stringify(line.slice(0, 200))}`]),
        ]),
        ...(agreesWith(reachOf(onCoarse), fanTexels)
          ? []
          : [`the \`scale: ${packs.ratio}\` page's ${String(reachOf(onCoarse))}px is not its own texels' ${String(fanTexels)} over the scale`]),
        ...(onDeclared.includes(anyGridClause) ? [`the declared-size page names a texel grid: ${JSON.stringify(onDeclared.slice(0, 200))}`] : []),
      ];
      const fanHeld = fanProbes.length === 0;
      say(
        'CLI94_A_SCALE_PAGE_STATES_AN_AUTHORED_OVERSHOOT_IN_THE_DRAWINGS_PIXELS_AND_NAMES_THE_GRID_IT_WAS_TAKEN_ON',
        fanHeld,
        probeDetail(
          fanHeld,
          fanProbes,
          `the fan reaches ${String(reachOf(onDeclared))}px past its art on the declared-size page, ${String(reachOf(onCoarse))}px on ` +
            `\`scale: ${packs.ratio}\` and ${String(reachOf(onFine))}px on \`scale: ${1 / packs.ratio}\`, each scaled line naming its ` +
            `texel; the \`scale: ${packs.ratio}\` page's own texels read ${String(fanTexels)} undivided`,
        ),
        'the figure said `px` on every page and was counted in whichever grid it was taken on, so the same mesh ' +
          'over the same drawing read three different distances, and an author reading 8.00px against the art they ' +
          'drew would be off by the page\'s scale. The drawing\'s pixels are the unit every attachment size is in',
      );

      // CLI95 — the contour's figure is converted too, and the trace it measures is the page's own.
      // Since issue #779 the scaled page applies its spec's distances times its scale, so the spec that
      // traces there what `traced` traces on the loose texel parts is `traced`'s over the ratio.
      const tracedCoarse = explainOn(packs.rigs.coarseTraced, packs.parts, packs.honest);
      const onTracedCoarse = lineOf(tracedCoarse.stdout, 'blob', 'contour');
      const onTracedTexels = lineOf(explainOn(packs.rigs.traced, packs.halfParts, null).stdout, 'blob', 'contour');
      const onTracedDeclared = lineOf(explainOn(packs.rigs.traced, packs.parts, packs.declared).stdout, 'blob', 'contour');
      const blobTexels = texelFigure(packs.rigs.traced);
      const tracedProbes = [
        ...(tracedCoarse.status === 0 ? [] : [`explain exited ${String(tracedCoarse.status)} tracing the contour on the \`scale:\` page`]),
        ...(onTracedCoarse.includes(gridClause(packs.ratio))
          ? []
          : [`the contour's line does not name the grid it was measured on: ${JSON.stringify(onTracedCoarse.slice(0, 200))}`]),
        ...(agreesWith(reachOf(onTracedCoarse), blobTexels)
          ? []
          : [`the contour reads ${String(reachOf(onTracedCoarse))}px where its own texels read ${String(blobTexels)} — not that over the scale`]),
        ...[onTracedTexels, onTracedDeclared]
          .filter((line) => line === '' || line.includes(anyGridClause))
          .map((line) => `a route with no scale names a texel grid, or printed no contour line: ${JSON.stringify(line.slice(0, 200))}`),
      ];
      const tracedHeld = tracedProbes.length === 0;
      say(
        'CLI95_A_CONTOURS_OVERSHOOT_ON_A_SCALE_PAGE_IS_ITS_TEXEL_DISTANCE_OVER_THE_SCALE_AND_SAYS_SO',
        tracedHeld,
        probeDetail(
          tracedHeld,
          tracedProbes,
          `the contour on \`scale: ${packs.ratio}\` reads ${String(reachOf(onTracedCoarse))}px, its own texels ${String(blobTexels)} ` +
            `undivided, and the loose texel route and the declared-size page name no grid`,
        ),
        'a contour is traced on the texels the page has, so on a coarser `scale:` page its geometry is the coarser ' +
          'grid\'s and need not equal the declared-size page\'s — which is why the relation is held to the page\'s ' +
          'own texels, traced at the spec\'s distances times the scale (issue #779), and why the line has to say ' +
          'which grid it counted',
      );

      // CLI96 — `build`'s MESH line is the same fit in the same unit.
      const built = runCli([
        'build', '--rig', packs.rigs.fan, '--motion', packs.motionPath, '--images', packs.parts,
        '--atlas-in', packs.honest, '--out', join(packs.dir, 'build-unit'),
      ]);
      const meshLine = built.stdout.split('\n').find((line) => /^  MESH  fan +authored /.test(line)) ?? '';
      const fitOf = (line: string): string => line.slice(line.indexOf('covers '));
      const buildProbes = [
        ...(built.status === 0 ? [] : [`build exited ${String(built.status)} on the \`scale: ${packs.ratio}\` pack`]),
        ...(meshLine !== '' && onCoarse.includes('covers ') && fitOf(meshLine) === fitOf(onCoarse)
          ? []
          : [`the MESH line's fit ${JSON.stringify(fitOf(meshLine).slice(0, 200))} is not explain's ${JSON.stringify(fitOf(onCoarse).slice(0, 200))}`]),
      ];
      const buildHeld = buildProbes.length === 0;
      say(
        'CLI96_BUILDS_MESH_LINE_STATES_THE_SCALE_PAGES_FIT_AS_EXPLAIN_DOES',
        buildHeld,
        probeDetail(buildHeld, buildProbes, `build exits ${String(built.status)} and its MESH line reads ${JSON.stringify(fitOf(meshLine))}, explain's words`),
        'the two commands print one fit, and a unit fixed on one of them would leave the other printing the texel ' +
          'figure beside a green gate',
      );
    }
    if (typeof packs !== 'string') rmSync(packs.dir, { recursive: true, force: true });
  }

  // --- CLI97–CLI99: `rigc skills install` (issue #831) ----------------------
  //
  // Every run below is a real subprocess in its own temp workspace, because the
  // command's default target is a path under the WORKING DIRECTORY and `runCli`
  // runs from the repository root — a green run there would write
  // `.agents/skills/` into the tree this file is measuring. The skills it must
  // install are read off the tree (`skills/<name>/SKILL.md`, tracked), never
  // listed here, and the entry the refusals plant is the first of them.
  {
    const cli = join(ROOT, 'cli.ts');
    const inWs = (cwd: string, args: string[]): { status: number | null; stdout: string; stderr: string } => {
      const ran = spawnSync(process.execPath, [cli, ...args], { cwd, encoding: 'utf8' });
      return { status: ran.status, stdout: ran.stdout, stderr: ran.stderr };
    };
    const shipped = trackedFiles(ROOT)
      .map((path) => /^skills\/([^/]+)\/SKILL\.md$/.exec(path)?.[1])
      .filter((name): name is string => name !== undefined)
      .sort();
    const realSkill = (name: string): string => realpathSync(join(ROOT, 'skills', name));
    const work = mkdtempSync(join(harnessTemp(), 'rigc-skills-install-'));
    const ws = (label: string): string => {
      const dir = join(work, label);
      mkdirSync(dir, { recursive: true });
      return realpathSync(dir);
    };
    /** Every entry under `dir`, as `name -> "link <text>" | "dir" | "file"`, so two moments compare as one string. */
    const snapshot = (dir: string): string =>
      existsSync(dir)
        ? readdirSync(dir)
            .sort()
            .map((name) => {
              const stat = lstatSync(join(dir, name));
              return `${name} ${stat.isSymbolicLink() ? `link ${readlinkSync(join(dir, name))}` : stat.isDirectory() ? 'dir' : 'file'}`;
            })
            .join('; ')
        : '(absent)';
    const first = shipped[0] ?? '';
    const entry = trackedFiles(ROOT).includes('.claude-plugin/plugin.json')
      ? (JSON.parse(readFileSync(join(ROOT, '.claude-plugin/plugin.json'), 'utf8')) as { name?: string }).name ?? ''
      : '';

    // CLI97 — a fresh workspace, the default --dir, and the run after it.
    const fresh = ws('fresh');
    const target = join(fresh, '.agents', 'skills');
    const one = inWs(fresh, ['skills', 'install']);
    const afterOne = snapshot(target);
    const two = inWs(fresh, ['skills', 'install']);
    const freshProbes: string[] = [];
    if (shipped.length === 0) freshProbes.push('the tree tracks no skills/<name>/SKILL.md, so there is nothing this case can expect');
    if (one.status !== 0) freshProbes.push(`the first run exited ${String(one.status)}: ${(one.stderr || one.stdout).trim().slice(0, 300)}`);
    for (const name of shipped) {
      const at = join(target, name);
      if (!existsSync(at) || !lstatSync(at).isSymbolicLink()) {
        freshProbes.push(`${name} is ${existsSync(at) ? 'not a symlink' : 'not there'} after the first run`);
        continue;
      }
      const text = readlinkSync(at);
      if (text.startsWith('/')) freshProbes.push(`${name} links to the absolute ${text}; a relative link was required`);
      if (realpathSync(at) !== realSkill(name)) freshProbes.push(`${name} resolves to ${realpathSync(at)}, not ${realSkill(name)}`);
      // `<target> -> `, because `.agents/skills/rigc` is a prefix of `.agents/skills/rigc-face`.
      const said = one.stdout.split('\n').filter((line) => line.includes(`${at} -> `) && line.includes(`(${join(ROOT, 'skills', name)})`));
      if (said.length !== 1) freshProbes.push(`the first run printed ${said.length} line(s) naming both ${at} and its source; one was required`);
    }
    if (entry !== '' && existsSync(join(target, entry, 'SKILL.md'))) {
      if (!readFileSync(join(target, entry, 'SKILL.md')).equals(readFileSync(join(ROOT, 'skills', entry, 'SKILL.md')))) {
        freshProbes.push(`${entry}/SKILL.md read through the link is not the package's bytes`);
      }
    } else {
      freshProbes.push(`the entry skill "${entry}" is not readable through ${join(target, entry, 'SKILL.md')}`);
    }
    if (two.status !== 0) freshProbes.push(`the second run exited ${String(two.status)}: ${(two.stderr || two.stdout).trim().slice(0, 300)}`);
    if (!/nothing to do/.test(two.stdout)) freshProbes.push(`the second run did not say it had nothing to do: ${JSON.stringify(two.stdout.trim().split('\n').pop() ?? '')}`);
    const alreadyLines = two.stdout.split('\n').filter((line) => /^ {2}already linked {2}/.test(line)).length;
    if (alreadyLines !== shipped.length) freshProbes.push(`the second run printed ${alreadyLines} "already linked" line(s) over ${shipped.length} skill(s)`);
    if (snapshot(target) !== afterOne) freshProbes.push(`the second run changed the directory: ${afterOne} became ${snapshot(target)}`);
    const freshHeld = freshProbes.length === 0;
    say(
      'CLI97_SKILLS_INSTALL_LINKS_EVERY_SHIPPED_SKILL_RELATIVE_INTO_THE_WORKING_DIRECTORY_AND_A_SECOND_RUN_IS_A_NO_OP',
      freshHeld,
      probeDetail(
        freshHeld,
        freshProbes,
        `${shipped.length} skill(s) (${shipped.join(', ')}) linked into <cwd>/.agents/skills as relative links that ` +
          `resolve to the package's own folders, one line each naming both ends, "${entry}/SKILL.md" readable through ` +
          `its link; the second run exits 0 with ${alreadyLines} "already linked" line(s), says it has nothing to do, ` +
          'and leaves the directory as it found it',
      ),
      'issue #831: after `bun add -d spine-rigc` the skills sat in node_modules, which no host reads, and the README ' +
        'said an agent would find them. A command that puts them where Codex, Gemini CLI and Antigravity look is only ' +
        'worth having if running it twice is safe, so both runs are the case',
    );

    // CLI98 — an entry in the way is refused by name and nothing is written;
    // a link to the same folder that this command did not make is not in the way.
    const refusals: string[] = [];
    const refuse = (label: string, plant: (at: string) => void, found: string): void => {
      const dir = ws(label);
      const skills = join(dir, '.agents', 'skills');
      mkdirSync(skills, { recursive: true });
      plant(join(skills, first));
      const before = snapshot(skills);
      const ran = inWs(dir, ['skills', 'install']);
      const said = ran.stderr;
      if (ran.status !== 1) refusals.push(`${label}: exited ${String(ran.status)}; 1 was required`);
      if (!said.includes(`${join(skills, first)} is ${found}`)) refusals.push(`${label}: stderr does not say "${join(skills, first)} is ${found}": ${JSON.stringify(said.trim().slice(0, 300))}`);
      if (!said.includes('was required')) refusals.push(`${label}: stderr does not say what was required`);
      if (!said.includes('nothing was written')) refusals.push(`${label}: stderr does not say nothing was written`);
      if (snapshot(skills) !== before) refusals.push(`${label}: the refused run changed the directory: ${before} became ${snapshot(skills)}`);
    };
    refuse('plain-file', (at) => writeFileSync(at, 'somebody else\n'), 'a plain file');
    const elsewhere = ws('elsewhere');
    refuse('foreign-link', (at) => symlinkSync(elsewhere, at, 'dir'), `a symlink to ${elsewhere}`);
    refuse('directory', (at) => mkdirSync(at), 'a directory');
    // The case that must NOT be refused: the same folder, linked by somebody
    // else and spelled absolute — "a link to the same target" is the rule, not
    // "a link this command spelled".
    const theirs = ws('same-target');
    const theirSkills = join(theirs, '.agents', 'skills');
    mkdirSync(theirSkills, { recursive: true });
    symlinkSync(realSkill(first), join(theirSkills, first), 'dir');
    const kept = inWs(theirs, ['skills', 'install']);
    if (kept.status !== 0) refusals.push(`same-target: a link to the package's own ${first} was refused (exit ${String(kept.status)}): ${kept.stderr.trim().slice(0, 300)}`);
    if (!kept.stdout.split('\n').some((line) => /^ {2}already linked {2}/.test(line) && line.includes(join(theirSkills, first)))) {
      refusals.push(`same-target: no "already linked" line for ${first}`);
    }
    if (readlinkSync(join(theirSkills, first)) !== realSkill(first)) refusals.push('same-target: the existing link was rewritten');
    const refusedHeld = refusals.length === 0;
    say(
      'CLI98_SKILLS_INSTALL_REFUSES_AN_ENTRY_IN_THE_WAY_BY_NAME_AND_WRITES_NOTHING_AND_KEEPS_A_LINK_TO_THE_SAME_FOLDER',
      refusedHeld,
      probeDetail(
        refusedHeld,
        refusals,
        `a plain file, a link to another directory and a directory at .agents/skills/${first} each exit 1 naming the ` +
          'path, what is there and what was required, and leave the directory as it was; an absolute link to the ' +
          `package's own ${first} is kept, reported "already linked", and the rest are linked beside it`,
      ),
      'a host directory is shared with every other tool that installs skills, so an entry this command did not make ' +
        'is somebody else\'s, and overwriting it is the silent failure pointed outward — while refusing a link that ' +
        'already points where this one would is the false refusal that would make a re-run the thing to avoid',
    );

    // CLI99 — `--copy`, a relative `--dir`, and the invocations that are refused before anything is touched.
    const copies = ws('copy');
    const copied = join(copies, 'vendor', 'skills');
    const copyOne = inWs(copies, ['skills', 'install', '--copy', '--dir', 'vendor/skills']);
    const copyTwo = inWs(copies, ['skills', 'install', '--copy', '--dir', 'vendor/skills']);
    const copyProbes: string[] = [];
    if (copyOne.status !== 0) copyProbes.push(`the --copy run exited ${String(copyOne.status)}: ${(copyOne.stderr || copyOne.stdout).trim().slice(0, 300)}`);
    for (const name of shipped) {
      const at = join(copied, name);
      if (!existsSync(at) || lstatSync(at).isSymbolicLink() || !lstatSync(at).isDirectory()) {
        copyProbes.push(`${name} is ${existsSync(at) ? 'not a plain directory' : 'not there'} under the relative --dir vendor/skills`);
      } else if (!readFileSync(join(at, 'SKILL.md')).equals(readFileSync(join(ROOT, 'skills', name, 'SKILL.md')))) {
        copyProbes.push(`${name}/SKILL.md is not the package's bytes`);
      }
    }
    if (copyTwo.status !== 0 || !/nothing to do/.test(copyTwo.stdout)) {
      copyProbes.push(`the second --copy run exited ${String(copyTwo.status)} saying ${JSON.stringify(copyTwo.stdout.trim().split('\n').pop() ?? copyTwo.stderr.trim())}`);
    }
    if (first !== '' && existsSync(join(copied, first, 'SKILL.md'))) {
      writeFileSync(join(copied, first, 'SKILL.md'), `${readFileSync(join(copied, first, 'SKILL.md'), 'utf8')}\nedited\n`);
      const stale = inWs(copies, ['skills', 'install', '--copy', '--dir', 'vendor/skills']);
      if (stale.status !== 1 || !stale.stderr.includes(`${join(copied, first)} is a directory that is not the package's copy (SKILL.md differs)`)) {
        copyProbes.push(`an edited copy of ${first} was not refused naming SKILL.md (exit ${String(stale.status)}): ${JSON.stringify(stale.stderr.trim().slice(0, 300))}`);
      }
    }
    const usage = ws('usage');
    for (const [args, says] of [
      [['skills'], 'skills takes a subcommand'],
      [['skills', '--copy'], 'skills takes a subcommand'],
      [['skills', 'uninstall'], 'unknown skills subcommand: uninstall'],
      [['skills', 'install', 'here'], 'takes no positional argument'],
      [['skills', 'install', '--rig', 'x'], '--rig is not one of them'],
    ] as const) {
      const ran = inWs(usage, [...args]);
      if (ran.status !== 2 || !ran.stderr.includes(says)) {
        copyProbes.push(`\`rigc ${args.join(' ')}\` exited ${String(ran.status)} without saying "${says}": ${JSON.stringify(ran.stderr.split('\n')[0])}`);
      }
    }
    if (readdirSync(usage).length !== 0) copyProbes.push(`the refused invocations wrote into their working directory: ${readdirSync(usage).join(', ')}`);
    const copyHeld = copyProbes.length === 0;
    say(
      'CLI99_SKILLS_INSTALL_COPY_WRITES_THE_PACKAGES_BYTES_A_STALE_COPY_IS_REFUSED_AND_A_BAD_INVOCATION_TOUCHES_NOTHING',
      copyHeld,
      probeDetail(
        copyHeld,
        copyProbes,
        `--copy --dir vendor/skills writes ${shipped.length} plain folder(s) under the working directory, byte for ` +
          'byte the package\'s, and a second run has nothing to do; one edited SKILL.md makes the third run exit 1 ' +
          'naming the file; `skills` with no subcommand, with an unknown one, with a positional or with another ' +
          'command\'s flag exits 2 and writes nothing',
      ),
      'a copy is the one shape an upgrade does not reach, so a copy that is no longer the package\'s is refused rather ' +
        'than kept or overwritten; and the refusals are measured to happen before the first write, because CLI10 and ' +
        'CLI11 run `rigc skills` from the repository root',
    );

    // CLI122–CLI123 — sibling @rig-c/* and alias discovery, realpath deduplication, duplicate-name refusal, and planted regressions (issue #1672).
    const ownPackageName = packageNameOf(ROOT);
    const writeSkillPkg = (
      pkgRoot: string,
      pkgName: string,
      skillName: string,
      body: string,
      repository = 'git+https://github.com/rig-c/core.git',
    ): string => {
      const skillDir = join(pkgRoot, 'skills', skillName);
      mkdirSync(skillDir, { recursive: true });
      writeFileSync(
        join(pkgRoot, 'package.json'),
        `${JSON.stringify({ name: pkgName, version: '0.0.0', repository: { type: 'git', url: repository } }, null, 2)}\n`,
      );
      writeFileSync(join(skillDir, 'SKILL.md'), `---\nname: ${skillName}\ndescription: ${body}\n---\n\n# ${skillName}\n${body}\n`);
      return skillDir;
    };
    const evaluateDiscovery = (runnerScript: string, rootDir: string, labelPrefix: string): string[] => {
      const faults: string[] = [];
      const runWith = (cwd: string, args: string[]): { status: number | null; stdout: string; stderr: string } => {
        const ran = spawnSync(process.execPath, [runnerScript, ...args], { cwd, encoding: 'utf8' });
        return { status: ran.status, stdout: ran.stdout, stderr: ran.stderr };
      };
      const ownRealSkill = (name: string): string => realpathSync(join(rootDir, 'skills', name));

      // 1. A project with no sibling keeps today's behavior and output shape, tagging each line with `[<package>]`.
      const solo = ws(`${labelPrefix}-solo`);
      const soloTarget = join(solo, '.agents', 'skills');
      const soloRun = runWith(solo, ['skills', 'install']);
      if (soloRun.status !== 0) faults.push(`no-sibling: exited ${String(soloRun.status)}: ${(soloRun.stderr || soloRun.stdout).trim().slice(0, 300)}`);
      const soloInstalled = existsSync(soloTarget) ? readdirSync(soloTarget).sort() : [];
      if (JSON.stringify(soloInstalled) !== JSON.stringify(shipped)) {
        faults.push(`no-sibling: installed ${JSON.stringify(soloInstalled)}, required ${JSON.stringify(shipped)}`);
      }
      for (const name of shipped) {
        const at = join(soloTarget, name);
        const line = soloRun.stdout.split('\n').find((l) => l.includes(`${at} -> `)) ?? '';
        if (!line.includes(`(${join(rootDir, 'skills', name)})`) || !line.includes(`[${ownPackageName}]`)) {
          faults.push(`no-sibling: line for ${name} is ${JSON.stringify(line)}, missing (${join(rootDir, 'skills', name)}) or [${ownPackageName}]`);
        }
      }
      const soloSummary = `rigc skills install: ${shipped.length} of ${shipped.length} skill(s) linked into ${soloTarget}`;
      if (!soloRun.stdout.split('\n').includes(soloSummary)) {
        faults.push(`no-sibling: summary line ${JSON.stringify(soloSummary)} absent from ${JSON.stringify(soloRun.stdout.trim().split('\n').pop() ?? '')}`);
      }

      // 2. Sibling @rig-c/* packages, unscoped alias package, symlink alias to the same realpath (deduplicated),
      //    unrelated third-party packages with skills/ (including `rig-foreign` with a `rig-` prefix and non-rig-c repository, ignored), and second run as a no-op.
      const sib = ws(`${labelPrefix}-siblings`);
      const sibTarget = join(sib, '.agents', 'skills');
      const partsSkill = writeSkillPkg(
        join(sib, 'node_modules', '@rig-c', 'parts'),
        '@rig-c/parts',
        'rig-parts',
        'cut parts fixture',
        'git+https://github.com/rig-c/parts.git',
      );
      const playSkill = writeSkillPkg(
        join(sib, 'node_modules', '@rig-c', 'play'),
        '@rig-c/play',
        'rig-play',
        'play fixture',
        'git+https://github.com/rig-c/play.git',
      );
      const poseSkill = writeSkillPkg(
        join(sib, 'node_modules', 'rig-pose'),
        'rig-pose',
        'rig-pose',
        'pose alias fixture',
        'git+https://github.com/rig-c/pose.git',
      );
      writeSkillPkg(
        join(sib, 'node_modules', 'unrelated-tool'),
        'unrelated-tool',
        'unrelated-skill',
        'must not be installed',
        'git+https://github.com/other-org/unrelated-tool.git',
      );
      writeSkillPkg(
        join(sib, 'node_modules', 'rig-foreign'),
        'rig-foreign',
        'x',
        'foreign skill with rig- prefix',
        'git+https://github.com/other-org/rig-c/rig-foreign.git',
      );
      // An alias symlink and a self-symlink into rootDir: both resolve (`realpathSync`) to already-discovered folders.
      symlinkSync(join(sib, 'node_modules', '@rig-c', 'parts'), join(sib, 'node_modules', 'rig-parts'), 'dir');
      symlinkSync(rootDir, join(sib, 'node_modules', '@rig-c', 'core'), 'dir');

      const expectedAll: Array<{ name: string; pkg: string; real: string }> = [
        ...shipped.map((name) => ({ name, pkg: ownPackageName, real: ownRealSkill(name) })),
        { name: 'rig-parts', pkg: '@rig-c/parts', real: realpathSync(partsSkill) },
        { name: 'rig-play', pkg: '@rig-c/play', real: realpathSync(playSkill) },
        { name: 'rig-pose', pkg: 'rig-pose', real: realpathSync(poseSkill) },
      ].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));

      const sibOne = runWith(sib, ['skills', 'install']);
      const afterSibOne = snapshot(sibTarget);
      const sibTwo = runWith(sib, ['skills', 'install']);
      if (sibOne.status !== 0) faults.push(`siblings first run: exited ${String(sibOne.status)}: ${(sibOne.stderr || sibOne.stdout).trim().slice(0, 300)}`);
      const sibInstalled = existsSync(sibTarget) ? readdirSync(sibTarget).sort() : [];
      if (sibInstalled.includes('x') || sibOne.stdout.includes('rig-foreign') || sibOne.stdout.includes('/skills/x')) {
        faults.push(
          `siblings: third-party rig-foreign was installed or printed: installed=${JSON.stringify(sibInstalled)} stdout=${JSON.stringify(sibOne.stdout.trim().slice(0, 300))}`,
        );
      }
      const expectedNames = expectedAll.map((e) => e.name);
      if (JSON.stringify(sibInstalled) !== JSON.stringify(expectedNames)) {
        faults.push(`siblings: installed ${JSON.stringify(sibInstalled)}, required ${JSON.stringify(expectedNames)}`);
      }
      for (const item of expectedAll) {
        const at = join(sibTarget, item.name);
        if (!existsSync(at) || !lstatSync(at).isSymbolicLink()) {
          faults.push(`siblings: ${item.name} is ${existsSync(at) ? 'not a symlink' : 'absent'}`);
          continue;
        }
        const linkText = readlinkSync(at);
        if (linkText.startsWith('/')) faults.push(`siblings: ${item.name} is an absolute link ${linkText}`);
        if (realpathSync(at) !== item.real) faults.push(`siblings: ${item.name} resolves to ${realpathSync(at)}, required ${item.real}`);
        if (!readFileSync(join(at, 'SKILL.md')).equals(readFileSync(join(item.real, 'SKILL.md')))) {
          faults.push(`siblings: ${item.name}/SKILL.md bytes do not match ${item.real}/SKILL.md`);
        }
        const matchingLines = sibOne.stdout.split('\n').filter((l) => l.includes(`${at} -> `) && l.includes(`[${item.pkg}]`));
        if (matchingLines.length !== 1) {
          faults.push(`siblings: printed ${matchingLines.length} line(s) for ${item.name} naming [${item.pkg}]; 1 was required`);
        }
      }
      if (sibOne.stdout.includes('(chose ')) {
        faults.push(`siblings: symlink alias was treated as a second copy instead of deduplicated by realpathSync: ${JSON.stringify(sibOne.stdout.trim().slice(0, 300))}`);
      }
      if (sibTwo.status !== 0) faults.push(`siblings second run: exited ${String(sibTwo.status)}: ${(sibTwo.stderr || sibTwo.stdout).trim().slice(0, 300)}`);
      if (!/nothing to do/.test(sibTwo.stdout)) faults.push(`siblings second run: did not say "nothing to do": ${JSON.stringify(sibTwo.stdout.trim().split('\n').pop() ?? '')}`);
      const sibAlready = sibTwo.stdout.split('\n').filter((l) => /^ {2}already linked {2}/.test(l)).length;
      if (sibAlready !== expectedAll.length) faults.push(`siblings second run: printed ${sibAlready} "already linked" line(s), required ${expectedAll.length}`);
      if (snapshot(sibTarget) !== afterSibOne) faults.push(`siblings second run changed the target directory`);

      // 3. Same product under two names (`@rig-c/parts` beside `rig-parts`, and project `rig-c` beside running package),
      //    with differing bytes: not refused; project `node_modules` copy wins over running package, and scoped `@rig-c/*`
      //    wins over unscoped `rig-*` alias, printing which copy was chosen.
      const sameProd = ws(`${labelPrefix}-same-product`);
      const sameProdTarget = join(sameProd, '.agents', 'skills');
      const scopedPartsSource = writeSkillPkg(
        join(sameProd, 'node_modules', '@rig-c', 'parts'),
        '@rig-c/parts',
        'rig-parts',
        'scoped parts bytes v2.0.2',
        'git+https://github.com/rig-c/parts.git',
      );
      const aliasPartsSource = writeSkillPkg(
        join(sameProd, 'node_modules', 'rig-parts'),
        'rig-parts',
        'rig-parts',
        'unscoped alias parts bytes v1.0.0',
        'git+https://github.com/rig-c/parts.git',
      );
      const projectRigcSource = writeSkillPkg(
        join(sameProd, 'node_modules', 'rig-c'),
        'rig-c',
        'rigc',
        'project unscoped rig-c bytes',
        'git+https://github.com/rig-c/core.git',
      );
      const sameProdRun = runWith(sameProd, ['skills', 'install']);
      if (sameProdRun.status !== 0) {
        faults.push(`same-product: exited ${String(sameProdRun.status)}: ${(sameProdRun.stderr || sameProdRun.stdout).trim().slice(0, 300)}`);
      } else {
        const installedParts = join(sameProdTarget, 'rig-parts', 'SKILL.md');
        if (!existsSync(installedParts) || !readFileSync(installedParts, 'utf8').includes('scoped parts bytes v2.0.2')) {
          faults.push(`same-product: rig-parts bytes were not taken from scoped @rig-c/parts (${scopedPartsSource})`);
        }
        const expectedPartsChoice = `(chose @rig-c/parts at ${scopedPartsSource} over rig-parts at ${aliasPartsSource})`;
        if (!sameProdRun.stdout.includes(expectedPartsChoice)) {
          faults.push(`same-product: stdout did not print chosen copy ${JSON.stringify(expectedPartsChoice)}: ${JSON.stringify(sameProdRun.stdout.trim().slice(0, 400))}`);
        }
        const installedRigc = join(sameProdTarget, 'rigc', 'SKILL.md');
        if (!existsSync(installedRigc) || !readFileSync(installedRigc, 'utf8').includes('project unscoped rig-c bytes')) {
          faults.push(`same-product: rigc bytes were not taken from project node_modules/rig-c (${projectRigcSource})`);
        }
        const expectedRigcChoice = `(chose rig-c at ${projectRigcSource} over ${ownPackageName} at ${join(rootDir, 'skills', 'rigc')})`;
        if (!sameProdRun.stdout.includes(expectedRigcChoice)) {
          faults.push(`same-product: stdout did not print chosen copy ${JSON.stringify(expectedRigcChoice)}: ${JSON.stringify(sameProdRun.stdout.trim().slice(0, 400))}`);
        }
      }

      // 4. Duplicate skill name across two DIFFERENT products (`@rig-c/parts` and `@rig-c/pose`) is refused naming both sources, and writes nothing.
      const dup = ws(`${labelPrefix}-collision`);
      const dupTarget = join(dup, '.agents', 'skills');
      const dupSourceA = writeSkillPkg(join(dup, 'node_modules', '@rig-c', 'parts'), '@rig-c/parts', 'rig-parts', 'canonical parts skill', 'git+https://github.com/rig-c/parts.git');
      const dupSourceB = writeSkillPkg(join(dup, 'node_modules', '@rig-c', 'pose'), '@rig-c/pose', 'rig-parts', 'different product shipping rig-parts', 'git+https://github.com/rig-c/pose.git');
      const dupRun = runWith(dup, ['skills', 'install']);
      if (dupRun.status !== 1) faults.push(`collision: exited ${String(dupRun.status)}; 1 was required`);
      if (!dupRun.stderr.includes('duplicate skill name(s) across packages')) {
        faults.push(`collision: stderr does not name duplicate skill names across packages: ${JSON.stringify(dupRun.stderr.trim().slice(0, 300))}`);
      }
      if (!dupRun.stderr.includes(`@rig-c/parts (${dupSourceA})`) || !dupRun.stderr.includes(`@rig-c/pose (${dupSourceB})`)) {
        faults.push(`collision: stderr does not name both sources (@rig-c/parts (${dupSourceA}) and @rig-c/pose (${dupSourceB})): ${JSON.stringify(dupRun.stderr.trim().slice(0, 300))}`);
      }
      if (!dupRun.stderr.includes('nothing was written')) faults.push('collision: stderr does not say nothing was written');
      if (existsSync(dupTarget) || existsSync(join(dup, '.agents'))) {
        faults.push(`collision: refused run wrote ${snapshot(dupTarget)} under ${dup}`);
      }
      return faults;
    };

    const discoveryProbes = evaluateDiscovery(cli, ROOT, 'live');
    const discoveryHeld = discoveryProbes.length === 0;
    say(
      'CLI122_SKILLS_INSTALL_REACHES_EVERY_SIBLING_AND_ALIAS_PACKAGE_DEDUPLICATES_BY_REALPATH_AND_REFUSES_DUPLICATE_SKILL_NAMES',
      discoveryHeld,
      probeDetail(
        discoveryHeld,
        discoveryProbes,
        `a project with no sibling installs the ${shipped.length} own skill(s) keeping today's summary and tagging [${ownPackageName}]; ` +
          `a project with @rig-c/parts, @rig-c/play, unscoped rig-pose, a symlink alias rig-parts -> @rig-c/parts, a self-symlink @rig-c/core, ` +
          `and unrelated third-party packages (including rig-foreign with skills/x/SKILL.md and a non-rig-c repository) installs ${shipped.length + 3} skill(s) ` +
          '(ignoring both unrelated packages and deduplicating both symlinks by realpathSync), ' +
          'names the source package on every line, and is a no-op on the second run; two copies of the same product with differing bytes ' +
          '(@rig-c/parts beside rig-parts, and project rig-c beside the running package) choose the project copy first and the scoped package over the alias, ' +
          'printing which copy was chosen; two different products (@rig-c/parts and @rig-c/pose) shipping rig-parts exit 1 naming both sources and write nothing',
      ),
      'issue #1672: a user installing @rig-c/core alongside @rig-c/parts or @rig-c/play previously got only core\'s five skills while sibling skills sat unlinked in node_modules',
    );

    // CLI123 — planted negative controls on a copy of the tree (`absentTree` + `skills/`), proving CLI122 catches each regression.
    const plantBase = join(work, 'plant-tree');
    absentTree(plantBase);
    cpSync(join(ROOT, 'skills'), join(plantBase, 'skills'), { recursive: true });
    const coreCommandsFile = join(plantBase, 'src', 'cli', 'core_commands.ts');
    const originalCoreCommands = readFileSync(coreCommandsFile, 'utf8');
    const plantRunner = join(plantBase, 'cli_core.ts');
    const discoveryPlants: Array<{ label: string; target: string; replacement: string; expectedSubstring: string }> = [
      {
        label: 'scan only PACKAGE_ROOT/skills',
        target: 'for (const nm of nodeModulesRoots(cwd, packageRoot)) {',
        replacement: 'for (const nm of [] as string[]) {',
        expectedSubstring: 'siblings: installed',
      },
      {
        label: 'accept unscoped directory by rig- name prefix without repository check',
        target: 'function isRigcAliasDir(pkgDir: string): boolean {',
        replacement: 'function isRigcAliasDir(pkgDir: string): boolean {\n  if (basename(pkgDir).startsWith(\'rig-\')) return true;',
        expectedSubstring: 'siblings: third-party rig-foreign was installed or printed',
      },
      {
        label: 'deduplicate by raw path string instead of realpathSync',
        target: 'if (list.some((item) => item.realFrom === realFrom)) {',
        replacement: 'if (list.some((item) => item.source === from)) {',
        expectedSubstring: 'siblings: symlink alias was treated as a second copy',
      },
      {
        label: 'refuse alias beside scoped copy of the same product',
        target: 'if (packageName.startsWith(\'rig-\')) {',
        replacement: 'if (packageName.startsWith(\'__never__\')) {',
        expectedSubstring: 'same-product: exited 1',
      },
      {
        label: 'prefer unscoped alias over scoped package for two project copies',
        target: 'if (a.isScoped !== b.isScoped) return a.isScoped ? -1 : 1;',
        replacement: 'if (a.isScoped !== b.isScoped) return a.isScoped ? 1 : -1;',
        expectedSubstring: 'same-product: rig-parts bytes were not taken from scoped @rig-c/parts',
      },
      {
        label: 'drop duplicate-skill collision refusal',
        target: 'if (collisions.length > 0) {',
        replacement: 'if (collisions.length > 999) {',
        expectedSubstring: 'collision: exited 0; 1 was required',
      },
      {
        label: 'omit package provenance from output lines',
        target: '(${entry.source})  [${entry.packageName}]',
        replacement: '(${entry.source})',
        expectedSubstring: 'missing',
      },
    ];
    const plantRegressionProbes: string[] = [];
    const plantNotes: string[] = [];
    for (const [idx, p] of discoveryPlants.entries()) {
      const firstHit = originalCoreCommands.indexOf(p.target);
      if (firstHit === -1 || firstHit !== originalCoreCommands.lastIndexOf(p.target)) {
        plantRegressionProbes.push(`plant "${p.label}": target snippet was not unique in src/cli/core_commands.ts`);
        continue;
      }
      writeFileSync(coreCommandsFile, originalCoreCommands.replace(p.target, p.replacement));
      const caughtFaults = raisedBy(evaluateDiscovery(plantRunner, plantBase, `plant-${idx}`), { was: discoveryProbes });
      if (!caughtFaults.some((f) => f.includes(p.expectedSubstring))) {
        plantRegressionProbes.push(
          `plant "${p.label}" was not caught with "${p.expectedSubstring}": faults were ${JSON.stringify(caughtFaults)}`,
        );
      } else {
        plantNotes.push(`${p.label} -> caught (${caughtFaults.find((f) => f.includes(p.expectedSubstring))?.slice(0, 90) ?? ''})`);
      }
    }
    writeFileSync(coreCommandsFile, originalCoreCommands);
    const plantRegressionHeld = plantRegressionProbes.length === 0;
    say(
      'CLI123_SKILLS_INSTALL_DISCOVERY_CONTROLS_CATCH_PLANTED_REGRESSIONS',
      plantRegressionHeld,
      probeDetail(
        plantRegressionHeld,
        plantRegressionProbes,
        `${discoveryPlants.length} planted regression(s) each caught by CLI122's evaluator: ${plantNotes.join('; ')}`,
      ),
      'issue #1672: a gate nobody has seen fail is not a gate — each clause of CLI122 is proven against a planted regression in src/cli/core_commands.ts',
    );
    rmSync(work, { recursive: true, force: true });
  }

  // --- CLI100-CLI103: a subset of the slots, drawn on the whole rig's grid
  // (issue #835) --------------------------------------------------------------
  //
  // ⭐ The question a picture of a whole rig cannot answer is *which part is this
  // pixel*, and the answer is the difference between two frames of ONE grid —
  // the rig with a slot and the rig without it. So the framing is the load-
  // bearing half: the viewport is still fitted to every slot, and the three
  // renders below are held to one sidecar viewport and one frame size before any
  // pixel is compared. Every figure is counted off the frames `render` wrote;
  // the only name typed is the slot the card asks about, and every other name
  // comes off the skeleton `build` emitted.
  //
  // ⚠️ What the pixels do NOT say, measured on this rig: hiding `head` leaves the
  // COUNT of drawn pixels where it was — something is drawn under the head
  // everywhere it reaches — so the control reads which pixels changed value,
  // not how many are drawn. And "every pixel that changed is one `--slot head`
  // draws" was measured and rejected as a clause: it misses by a couple of
  // pixels where the head's edge coverage is too faint to leave the background
  // on its own and still moves the composite by a level.
  {
    const work = mkdtempSync(join(harnessTemp(), 'rigc-slot-subset-'));
    const build = join(work, 'look');
    const built = runCli(['build', '--rig', 'gallery/look/rig.json', '--motion', 'gallery/look/motion.json', '--out', build]);
    const renderInto = (
      name: string,
      extra: string[],
      candidate: string[] = ['--candidate', build],
    ): ReturnType<typeof runCli> => runCli(['render', ...candidate, '--animation', 'tilt', ...extra, '--out', join(work, name)]);
    const sidecarOf = (name: string): FramesSidecar | null => {
      const path = join(work, name, FRAMES_SIDECAR);
      return existsSync(path) ? (JSON.parse(readFileSync(path, 'utf8')) as FramesSidecar) : null;
    };
    const firstFrameOf = (name: string): Plate | null => {
      const set = sidecarOf(name)?.sets[0];
      const path = set === undefined ? '' : join(work, name, set.dir, 'f0000.png');
      return path !== '' && existsSync(path) ? readPlate(path) : null;
    };
    const filesUnder = (name: string): string[] =>
      existsSync(join(work, name))
        ? readdirSync(join(work, name), { recursive: true })
            .map(String)
            .filter((file) => statSync(join(work, name, file)).isFile() && !isRenderRunRecord(file))
            .sort()
        : [];
    const whole = renderInto('whole', []);
    const hidden = renderInto('hidden', ['--hide', 'head']);
    const hiddenAgain = renderInto('hidden-again', ['--hide', 'head']);
    const only = renderInto('only', ['--slot', 'head']);

    // CLI100
    const [wholeSide, hiddenSide, onlySide] = [sidecarOf('whole'), sidecarOf('hidden'), sidecarOf('only')];
    const [wholeFrame, hiddenFrame, onlyFrame] = [firstFrameOf('whole'), firstFrameOf('hidden'), firstFrameOf('only')];
    const background = wholeSide?.background ?? BACKGROUND;
    const isDrawn = (plate: Plate, x: number, y: number): boolean =>
      plate.get(x, y).some((channel, i) => channel !== background[i]);
    let wholeDrawn = 0;
    let onlyDrawn = 0;
    let onlyOutsideWhole = 0;
    let changedByHiding = 0;
    const sameSize =
      wholeFrame !== null &&
      hiddenFrame !== null &&
      onlyFrame !== null &&
      [hiddenFrame, onlyFrame].every((plate) => plate.width === wholeFrame.width && plate.height === wholeFrame.height);
    if (sameSize && wholeFrame !== null && hiddenFrame !== null && onlyFrame !== null) {
      for (let y = 0; y < wholeFrame.height; y++) {
        for (let x = 0; x < wholeFrame.width; x++) {
          const inWhole = isDrawn(wholeFrame, x, y);
          if (inWhole) wholeDrawn++;
          if (isDrawn(onlyFrame, x, y)) {
            onlyDrawn++;
            if (!inWhole) onlyOutsideWhole++;
          }
          const a = wholeFrame.get(x, y);
          const b = hiddenFrame.get(x, y);
          if (a.some((channel, i) => channel !== b[i])) changedByHiding++;
        }
      }
    }
    const viewportText = (side: FramesSidecar | null): string => JSON.stringify(side?.viewport ?? null);
    const subsetText = (side: FramesSidecar | null): string => JSON.stringify({ slots: side?.slots, hidden: side?.hidden });
    const hiddenFiles = filesUnder('hidden');
    const againFiles = filesUnder('hidden-again');
    const unlike = hiddenFiles.filter(
      (file) =>
        !existsSync(join(work, 'hidden-again', file)) ||
        !readFileSync(join(work, 'hidden', file)).equals(readFileSync(join(work, 'hidden-again', file))),
    );
    const runs: Array<[ReturnType<typeof runCli>, string]> = [
      [whole, 'the whole rig'],
      [hidden, '--hide head'],
      [hiddenAgain, '--hide head, again'],
      [only, '--slot head'],
    ];
    const framingProbes = [
      ...(built.status === 0 ? [] : [`gallery/look did not build: exit ${String(built.status)}`]),
      ...runs
        .filter(([run]) => run.status !== 0)
        .map(([run, what]) => `render ${what} exited ${String(run.status)}: ${run.stderr.split('\n')[0]}`),
      ...(wholeSide !== null && wholeSide.slots === undefined && wholeSide.hidden === undefined
        ? []
        : [`the whole rig's ${FRAMES_SIDECAR} records ${subsetText(wholeSide)}, where it should carry neither key`]),
      ...(JSON.stringify(hiddenSide?.hidden) === JSON.stringify(['head']) && hiddenSide?.slots === undefined
        ? []
        : [`--hide head's ${FRAMES_SIDECAR} records ${subsetText(hiddenSide)}, not hidden: [head] alone`]),
      ...(JSON.stringify(onlySide?.slots) === JSON.stringify(['head']) && onlySide?.hidden === undefined
        ? []
        : [`--slot head's ${FRAMES_SIDECAR} records ${subsetText(onlySide)}, not slots: [head] alone`]),
      ...(wholeSide !== null &&
      viewportText(hiddenSide) === viewportText(wholeSide) &&
      viewportText(onlySide) === viewportText(wholeSide)
        ? []
        : [
            `the viewports differ: whole ${viewportText(wholeSide)}, --hide head ${viewportText(hiddenSide)}, ` +
              `--slot head ${viewportText(onlySide)}`,
          ]),
      ...(sameSize ? [] : ['the three first frames are not one size, or one of them is missing']),
      ...(changedByHiding > 0 ? [] : ['hiding head changed no pixel of the first frame']),
      ...(onlyDrawn > 0 && onlyDrawn < wholeDrawn && onlyOutsideWhole === 0
        ? []
        : [
            `--slot head draws ${onlyDrawn} px, ${onlyOutsideWhole} of them where the whole rig draws nothing, against ` +
              `the whole rig's ${wholeDrawn}`,
          ]),
      ...(hiddenFiles.length > 0 && hiddenFiles.join('|') === againFiles.join('|') && unlike.length === 0
        ? []
        : [
            `two --hide head renders differ: ${hiddenFiles.length} and ${againFiles.length} file(s), unlike: ` +
              `${unlike.slice(0, 3).join(', ') || '(none)'}`,
          ]),
    ];
    const framingHeld = framingProbes.length === 0;
    say(
      'CLI100_A_SLOT_SUBSET_IS_DRAWN_ON_THE_WHOLE_RIGS_GRID_AND_RECORDED_IN_THE_SIDECAR',
      framingHeld,
      probeDetail(
        framingHeld,
        framingProbes,
        `gallery/look, the first frame of tilt at ${wholeFrame?.width ?? 0}x${wholeFrame?.height ?? 0}px under one ` +
          `viewport in all three sidecars: the whole rig draws ${wholeDrawn} px, --hide head changes ${changedByHiding} ` +
          `of them, --slot head draws ${onlyDrawn} px, every one inside the whole rig's; the sidecars record ` +
          `hidden: [head], slots: [head] and neither; two --hide head renders are ${hiddenFiles.length} identical file(s)`,
        (count) => `${count} thing(s) the subset renders did not do:`,
      ),
      'a frame with a part hidden is only worth its difference from the frame with it, and a difference is only ' +
        'readable on one grid — a subset framed to its own extent would move every pixel it kept. The sidecar says ' +
        'which picture of the rig a set is, because `check` refuses the partial ones by reading it',
    );

    // CLI101
    const skeletonPath = join(build, 'skeleton.json');
    const emitted = (existsSync(skeletonPath) ? JSON.parse(readFileSync(skeletonPath, 'utf8')) : {}) as {
      slots?: Array<{ name: string }>;
      skins?: Array<{ name: string; attachments: Record<string, unknown> }>;
      animations?: Record<string, { attachments?: Record<string, Record<string, unknown>> }>;
    };
    const declared = (emitted.slots ?? []).map((slot) => slot.name);
    const undeclared = `${declared.join('')}_undeclared`;
    const listing = `this skeleton declares, in draw order: ${declared.join(', ')} (${declared.length})`;
    const missedSlot = renderInto('missed-slot', ['--slot', undeclared]);
    const missedHide = renderInto('missed-hide', ['--hide', undeclared]);
    // A second skin holding one slot's art, and that art taken out of the skin
    // that held it: under no skin the slot then draws nothing, so `--slot` on it
    // there would be a blank picture that looks like an answer. The slot is the
    // first in draw order whose art no animation keys BY SKIN — a deform
    // timeline names its skin, and moving art out from under one makes a file
    // spine-core refuses to parse (measured: `head` is such a slot here, keyed
    // by `turn`), which would test the parser rather than this.
    const moved = 'moved';
    const skins = emitted.skins ?? [];
    const skinKeyed = new Set(
      Object.values(emitted.animations ?? {}).flatMap((animation) =>
        Object.values(animation.attachments ?? {}).flatMap((bySlot) => Object.keys(bySlot)),
      ),
    );
    const movedSlot = declared.find((name) => !skinKeyed.has(name) && skins.some((skin) => skin.attachments[name] !== undefined));
    const holder = movedSlot === undefined ? undefined : skins.find((skin) => skin.attachments[movedSlot] !== undefined);
    const variantDir = join(work, 'variant');
    mkdirSync(variantDir, { recursive: true });
    if (holder !== undefined && movedSlot !== undefined) {
      const kept = Object.fromEntries(Object.entries(holder.attachments).filter(([slot]) => slot !== movedSlot));
      const variant = {
        ...emitted,
        skins: [
          ...skins.map((skin) => (skin === holder ? { ...skin, attachments: kept } : skin)),
          { name: moved, attachments: { [movedSlot]: holder.attachments[movedSlot] } },
        ],
      };
      writeFileSync(join(variantDir, 'skeleton.json'), JSON.stringify(variant));
    }
    const variantCandidate = ['--candidate', join(variantDir, 'skeleton.json'), '--atlas', join(build, 'skeleton.atlas')];
    const movedName = movedSlot ?? '';
    const skinless = renderInto('skinless', ['--slot', movedName], variantCandidate);
    const skinned = renderInto('skinned', ['--slot', movedName, '--skin', moved], variantCandidate);
    const misses: Array<[string, string, ReturnType<typeof runCli>]> = [
      ['--slot', 'missed-slot', missedSlot],
      ['--hide', 'missed-hide', missedHide],
    ];
    const nameProbes = [
      ...(declared.length > 0 ? [] : ['the emitted skeleton declares no slot, so there is no listing to check']),
      ...misses
        .filter(
          ([flag, dir, run]) =>
            run.status !== 2 ||
            !run.stderr.includes(`${flag} ${JSON.stringify(undeclared)} names no slot; ${listing}`) ||
            existsSync(join(work, dir)),
        )
        .map(([flag, , run]) => `${flag} on an undeclared name: exit ${String(run.status)}, stderr ${JSON.stringify(run.stderr.split('\n')[0])}`),
      ...(hidden.status === 0 && only.status === 0 ? [] : ['a declared name was refused']),
      ...(holder !== undefined
        ? []
        : ['no slot of the emitted skeleton has art that no animation keys by skin, so there was nothing to move']),
      ...(skinless.status === 2 &&
      skinless.stderr.includes(`--slot ${JSON.stringify(movedName)} draws nothing under no skin`) &&
      skinless.stderr.includes(`declared only under skin ${JSON.stringify(moved)}`) &&
      !existsSync(join(work, 'skinless'))
        ? []
        : [
            `--slot ${movedName} with its art only under skin "${moved}": exit ${String(skinless.status)}, stderr ` +
              JSON.stringify(skinless.stderr.split('\n')[0]),
          ]),
      ...(skinned.status === 0 &&
      sidecarOf('skinned')?.skin === moved &&
      JSON.stringify(sidecarOf('skinned')?.slots) === JSON.stringify([movedName])
        ? []
        : [
            `--slot ${movedName} --skin ${moved}: exit ${String(skinned.status)}, sidecar ` +
              JSON.stringify({ skin: sidecarOf('skinned')?.skin, slots: sidecarOf('skinned')?.slots }),
          ]),
    ];
    const namesHeld = nameProbes.length === 0;
    say(
      'CLI101_A_SUBSET_NAME_IS_RESOLVED_AGAINST_THE_SLOTS_AND_THE_SKIN_OR_REFUSED_WITH_WHAT_WOULD_HAVE_WORKED',
      namesHeld,
      probeDetail(
        namesHeld,
        nameProbes,
        `an undeclared name exits 2 under --slot and --hide listing all ${declared.length} declared slot(s) in draw ` +
          `order and writes nothing; head is drawn and hidden; with ${movedName}'s art moved to skin "${moved}" it is ` +
          `refused naming that skin under no skin, and drawn with --skin ${moved}, which the sidecar records beside ` +
          'the subset',
        (count) => `${count} thing(s) the name resolution did not do:`,
      ),
      'a typo in a subset is a picture with a part missing for no reason, and a slot whose art only another skin ' +
        'carries is a blank frame — both are answers to a question nobody asked, so both are refused with the names ' +
        'that would have worked, the way --skin and --animation are',
    );

    // CLI102
    const both = renderInto('both', ['--slot', 'head', '--hide', declared.find((name) => name !== 'head') ?? 'head']);
    const bothHeld =
      both.status === 2 &&
      both.stderr.includes(
        '--slot and --hide are one statement two ways; name the slots to draw or the slots to hide, not both',
      ) &&
      !existsSync(join(work, 'both'));
    say(
      'CLI102_SLOT_WITH_HIDE_IS_REFUSED_AS_ONE_STATEMENT_TWO_WAYS_AND_WRITES_NOTHING',
      bothHeld,
      `exit=${String(both.status)} stderr=${JSON.stringify(both.stderr.split('\n')[0])}, --out ` +
        (existsSync(join(work, 'both')) ? 'written' : 'not created'),
      'the two flags say one thing two ways, and a run given both would have to pick which to believe — so it ' +
        'believes neither, as --rig with --cut is refused',
    );

    // CLI103
    const previewRuns = (['--slot', '--hide'] as const).map((flag) => ({
      flag,
      run: runCli(['preview', '--candidate', build, flag, 'head', '--out', join(work, `preview${flag}.html`)]),
    }));
    const subsetRows = (command: string): string[] =>
      runCli([command, '--help'])
        .stdout.split('\n')
        .filter((line) => /^ {2}--(slot|hide) /.test(line));
    const previewProbes = [
      ...previewRuns
        .filter(
          ({ flag, run }) =>
            run.status !== 2 ||
            !run.stderr.includes(`preview takes no ${flag}`) ||
            existsSync(join(work, `preview${flag}.html`)),
        )
        .map(({ flag, run }) => `preview ${flag} head: exit ${String(run.status)}, stderr ${JSON.stringify(run.stderr.split('\n')[0])}`),
      ...(subsetRows('preview').length === 0 ? [] : [`preview --help lists ${subsetRows('preview').length} subset row(s)`]),
      ...(subsetRows('render').length === 2 ? [] : [`render --help lists ${subsetRows('render').length} subset row(s), not 2`]),
    ];
    const previewHeld = previewProbes.length === 0;
    say(
      'CLI103_PREVIEW_REFUSES_A_SLOT_SUBSET_BY_NAME_AND_ONLY_RENDER_LISTS_THE_FLAGS',
      previewHeld,
      probeDetail(
        previewHeld,
        previewProbes,
        'preview --slot head and preview --hide head each exit 2 naming the flag and write no page; render --help ' +
          'lists both flags and preview --help neither',
        (count) => `${count} thing(s) the preview side did not do:`,
      ),
      'the Spine Web Player draws what the skeleton draws, and a flag preview does not read is otherwise ignored — ' +
        'so a preview asked to hide a part would play the whole rig and look like the answer. Refused, it is a ' +
        'sentence pointing at render instead',
    );
    rmSync(work, { recursive: true, force: true });
  }

  // --- CLI104-CLI105: `check --out` at the command line (issue #834) ---------
  //
  // On a gallery example against its own render, so a fresh clone runs these:
  // what is measured is the flag's refusals and its closing lines, not a figure.
  {
    const picturesIn = (dir: string): number =>
      existsSync(dir) ? readdirSync(dir).filter((n) => /^f\d+\.png$/.test(n)).length : 0;
    const identity = buildIdentityExample(null);
    const frames = renderOwnFrames(identity, IDENTITY_FPS);
    const setDir = readdirSync(frames).find((n) => statSync(join(frames, n)).isDirectory()) ?? '';
    const work = mkdtempSync(join(harnessTemp(), 'rigc-check-out-'));
    const aFile = join(work, 'a-file');
    writeFileSync(aFile, 'not a directory\n');
    const emptyDir = join(work, 'empty');
    mkdirSync(emptyDir);
    const fresh = join(work, 'fresh', 'pictures');
    const sidecarBefore = readFileSync(join(frames, FRAMES_SIDECAR));
    const framesBefore = picturesIn(join(frames, setDir));
    const check = (out: string, from = frames): ReturnType<typeof runCli> =>
      runCli(['check', '--candidate', identity.atlasDir, '--frames', from, '--out', out]);

    const outProbes: string[] = [];
    const refusals = [
      { what: 'a file', run: check(aFile), says: `check: --out ${aFile} is a file; it names a directory` },
      { what: 'the --frames directory itself', run: check(frames), says: `check: --out ${frames} is --frames ${frames}` },
      {
        what: 'the directory holding the --frames set',
        run: check(frames, join(frames, setDir)),
        says: `check: --out ${frames} holds --frames ${join(frames, setDir)}`,
      },
    ];
    for (const { what, run, says } of refusals) {
      if (run.status !== 2 || !run.stderr.includes(says)) {
        outProbes.push(`--out ${what} exited ${String(run.status)} without saying "${says}": ${JSON.stringify(run.stderr.split('\n')[0])}`);
      }
    }
    if (readFileSync(aFile, 'utf8') !== 'not a directory\n') outProbes.push('the refused run wrote over the file at --out');
    if (!readFileSync(join(frames, FRAMES_SIDECAR)).equals(sidecarBefore) || picturesIn(join(frames, setDir)) !== framesBefore) {
      outProbes.push('a refused run touched the reference frame set');
    }
    const accepted = [
      { what: 'a path that does not exist yet', out: fresh, run: check(fresh) },
      { what: 'an existing empty directory', out: emptyDir, run: check(emptyDir) },
    ];
    for (const { what, out, run } of accepted) {
      if (run.status !== 0 || !existsSync(join(out, FRAMES_SIDECAR))) {
        outProbes.push(`--out ${what} exited ${String(run.status)} and ${existsSync(join(out, FRAMES_SIDECAR)) ? 'wrote' : 'did not write'} ${FRAMES_SIDECAR}: ${JSON.stringify(run.stderr.split('\n')[0])}`);
      }
    }
    const outHeld = outProbes.length === 0;
    say(
      'CLI104_CHECK_OUT_REFUSES_A_FILE_AND_THE_FRAMES_OWN_DIRECTORY_BY_NAME_AND_WRITES_TO_A_FRESH_PATH_OR_AN_EMPTY_DIRECTORY',
      outHeld,
      probeDetail(
        outHeld,
        outProbes,
        `a file at --out, --frames itself and the directory holding a --frames set each exit 2 by name and leave the ` +
          `file and the frames as they were; a fresh path and an empty directory exit 0 with ${FRAMES_SIDECAR} written`,
        (count) => `${count} thing(s) --out did wrong:`,
      ),
      '`<out>/<set>/` is cleared before it is written, as `render` clears its own — pointed at the frames it reads, ' +
        'that is the reference set deleted by the command that compares against it',
    );

    // The same comparison without --out, against the run with it: the report is
    // unchanged byte for byte, and what follows it names only files that exist.
    const plain = runCli(['check', '--candidate', identity.atlasDir, '--frames', frames]);
    const withOut = accepted[0].run;
    const tailProbes: string[] = [];
    if (plain.status !== 0) tailProbes.push(`the plain run exited ${String(plain.status)}`);
    const tail = withOut.stdout.startsWith(plain.stdout) ? withOut.stdout.slice(plain.stdout.length) : null;
    if (tail === null) {
      tailProbes.push('the report printed with --out is not the report printed without it, byte for byte');
    } else {
      const lines = tail.split('\n').filter((l) => l !== '');
      const setLines = lines.filter((l) => /^ {2}\.\. {4}/.test(l));
      for (const line of setLines) {
        const m = /(\d+) picture\(s\).* -> (.+)$/.exec(line);
        if (m === null) {
          tailProbes.push(`a closing line names no count and path: ${JSON.stringify(line)}`);
        } else if (picturesIn(m[2]) !== Number(m[1])) {
          tailProbes.push(`${JSON.stringify(line)} — ${picturesIn(m[2])} picture(s) are there`);
        }
      }
      const wrote = lines.filter((l) => l.startsWith('rigc: wrote '));
      if (wrote.length !== 1 || !existsSync(wrote[0].slice('rigc: wrote '.length)) || !wrote[0].endsWith(join(fresh, FRAMES_SIDECAR))) {
        tailProbes.push(`the run ended ${JSON.stringify(wrote)} rather than naming the ${FRAMES_SIDECAR} it wrote`);
      }
      if (setLines.length === 0) tailProbes.push('no closing line named a set directory');
      if (setLines.length + wrote.length !== lines.length) tailProbes.push(`${lines.length - setLines.length - wrote.length} other line(s) follow the report`);
    }
    const tailHeld = tailProbes.length === 0;
    say(
      'CLI105_CHECK_OUT_PRINTS_THE_REPORT_UNCHANGED_AND_THEN_NAMES_ONLY_WHAT_IT_WROTE',
      tailHeld,
      probeDetail(
        tailHeld,
        tailProbes,
        `with --out the report is the plain run's ${plain.stdout.length} byte(s) exactly, then one line per set whose ` +
          `count is the pictures on disk and one naming the ${FRAMES_SIDECAR}`,
        (count) => `${count} thing(s) the --out run printed wrong:`,
      ),
      'an instrument that adds a file must not move a figure, and a line saying what was written is a claim about ' +
        'the disk that the disk can be asked about',
    );
    rmSync(work, { recursive: true, force: true });
  }

  // --- CLI106-CLI109: build names the page to look at; preview carries the gate (issue #837)
  //
  // On the probe rig with its own art, so a fresh clone runs these. What is
  // measured is lines against lines — the header against what `validate <dir>`
  // printed for the same files, the closing line against the --out given —
  // and never a figure written here.
  {
    const work = mkdtempSync(join(harnessTemp(), 'rigc-handoff-'));
    const lastLine = (text: string): string => text.split('\n').filter((l) => l !== '').pop() ?? '';
    /** What the validator prints for a directory, gutters off — the strings the page must carry. */
    const validateSays = (dir: string): { status: number | null; summary: string; firstFail: string | null } => {
      const run = runCli(['validate', dir]);
      const lines = run.stdout.split('\n');
      const summary = lines.find((l) => /^ {2}\.\. {4}\d+ assertions: /.test(l));
      const firstFail = lines.find((l) => l.startsWith('  FAIL  '));
      return {
        status: run.status,
        summary: summary === undefined ? '' : summary.replace(/^ {2}\.\. {4}/, ''),
        firstFail: firstFail === undefined ? null : firstFail.trimStart(),
      };
    };
    const unescape = (html: string): string =>
      html.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
    /** Every gate span on a page, in document order, as `{ state, text }`. */
    const gateSpans = (page: string): Array<{ state: string; text: string }> =>
      [...page.matchAll(/<span class="rigc-gate" data-gate="([a-z]+)"[^>]*>([\s\S]*?)<\/span>/g)].map((m) => ({
        state: m[1],
        text: unescape(m[2].replace(/<\/?code>/g, '')),
      }));
    const readIfThere = (path: string): string => (existsSync(path) ? readFileSync(path, 'utf8') : '');

    // The green candidate, and a red one: the same rig with its art opaque in
    // every texel, under the profile whose A19 refuses exactly that.
    const green = writeProbeRig();
    const motionPath = join(green.dir, 'probe.motion.json');
    writeFileSync(motionPath, `${JSON.stringify(SLIDE_MOTION, null, 2)}\n`);
    const greenBuild = runCli(['build', '--rig', green.rigPath, '--motion', motionPath, '--images', green.dir, '--out', green.outDir]);
    const red = writeProbeRig();
    writeOpaqueProbeArt(red);
    const redMotion = join(red.dir, 'probe.motion.json');
    writeFileSync(redMotion, `${JSON.stringify(SLIDE_MOTION, null, 2)}\n`);
    const redBuild = runCli([
      'build', '--rig', red.rigPath, '--motion', redMotion, '--images', red.dir, '--out', red.outDir, '--profile', 'rig-play',
    ]);

    // CLI106
    // `build` hands its output directory on through its links (issue #1773), so the hand-off names the real one.
    const handOff = `rigc: look at it: rigc preview --candidate ${realpathSync(green.outDir)}`;
    const named = lastLine(greenBuild.stdout).startsWith('rigc: look at it: ')
      ? lastLine(greenBuild.stdout).slice('rigc: look at it: rigc preview --candidate '.length)
      : null;
    const followed = named === null ? null : runCli(['preview', '--candidate', named, '--out', join(work, 'followed.html')]);
    const buildProbes = [
      ...(greenBuild.status === 0 ? [] : [`the green build exited ${String(greenBuild.status)}: ${greenBuild.stderr.split('\n')[0]}`]),
      ...(lastLine(greenBuild.stdout) === handOff
        ? []
        : [`the green build ends ${JSON.stringify(lastLine(greenBuild.stdout))}, not ${JSON.stringify(handOff)}`]),
      ...(greenBuild.stdout.split('\n').filter((l) => l.startsWith('rigc: look at it')).length === 1
        ? []
        : ['the green build does not print the hand-off exactly once']),
      ...(followed !== null && followed.status === 0 && existsSync(join(work, 'followed.html'))
        ? []
        : [`the command the line names did not write a page: exit ${String(followed?.status ?? null)}`]),
      ...(redBuild.status === 1 && redBuild.stderr.includes('nothing written')
        ? []
        : [`the planted red build exited ${String(redBuild.status)} without "nothing written", so it is not the red case`]),
      ...(redBuild.stdout.split('\n').some((l) => l.startsWith('rigc: look at it') || l.startsWith('rigc: wrote '))
        ? ['the red build names a page to look at, or a file it wrote, over a directory it left empty']
        : []),
      ...(existsSync(join(red.outDir, 'skeleton.json')) ? ['the red build wrote a skeleton'] : []),
    ];
    const buildHeld = buildProbes.length === 0;
    say(
      'CLI106_A_GREEN_BUILD_ENDS_BY_NAMING_THE_PREVIEW_OF_ITS_OUT_AND_A_RED_ONE_DOES_NOT',
      buildHeld,
      probeDetail(
        buildHeld,
        buildProbes,
        `the green build's last line is the preview of ${resolve(green.outDir)}, once, and running it writes a page; ` +
          'the red build (A19 under rig-play) exits 1, nothing written, and names neither a file nor a page',
        (count) => `${count} thing(s) the hand-off did wrong:`,
      ),
      'the next command is part of the message — a build that ends on the files it wrote leaves the one question ' +
        'a person has, "does it look right", to be answered by a page an agent writes by hand',
    );

    // CLI107 — a second green candidate, then planted red on disk: one part
    // redrawn at twice its measured size, so the atlas no longer states the
    // file (A06, a validity rule, under the profile `validate <dir>` uses).
    const refused = writeProbeRig();
    const refusedMotion = join(refused.dir, 'probe.motion.json');
    writeFileSync(refusedMotion, `${JSON.stringify(SLIDE_MOTION, null, 2)}\n`);
    const refusedBuild = runCli([
      'build', '--rig', refused.rigPath, '--motion', refusedMotion, '--images', refused.dir, '--out', refused.outDir,
    ]);
    const blockArt = join(refused.dir, 'block.png');
    const blockPlate = existsSync(blockArt) ? readPlate(blockArt) : null;
    if (blockPlate !== null) writeProbePng(blockArt, blockPlate.width * 2, blockPlate.height * 2, [40, 60, 90, 255]);
    const greenSays = validateSays(green.outDir);
    const refusedSays = validateSays(refused.outDir);
    const greenHtml = join(work, 'green.html');
    const refusedHtml = join(work, 'refused.html');
    const greenPreview = runCli(['preview', '--candidate', green.outDir, '--out', greenHtml]);
    const refusedPreview = runCli(['preview', '--candidate', refused.outDir, '--out', refusedHtml]);
    const greenSpans = gateSpans(readIfThere(greenHtml));
    const refusedSpans = gateSpans(readIfThere(refusedHtml));
    const version = packageVersion();
    const headerProbes = [
      ...(greenSays.status === 0 && greenSays.summary !== '' ? [] : [`validate <green> exited ${String(greenSays.status)} with summary ${JSON.stringify(greenSays.summary)}`]),
      ...(refusedBuild.status === 0 && refusedSays.status === 1 && refusedSays.firstFail !== null
        ? []
        : [`the plant did not make validate refuse the candidate: build exit ${String(refusedBuild.status)}, validate exit ${String(refusedSays.status)}`]),
      ...(greenPreview.status === 0 ? [] : [`preview <green> exited ${String(greenPreview.status)}: ${greenPreview.stderr.split('\n')[0]}`]),
      ...(refusedPreview.status === 0
        ? []
        : [`preview <refused> exited ${String(refusedPreview.status)} — a red build must still be previewable: ${refusedPreview.stderr.split('\n')[0]}`]),
      ...(greenSpans.length === 1 && greenSpans[0].state === 'green' && greenSpans[0].text.endsWith(`: ${greenSays.summary}`)
        ? []
        : [`the green page's gate line(s) ${JSON.stringify(greenSpans)} do not end on validate's ${JSON.stringify(greenSays.summary)}`]),
      ...(greenSpans.every((s) => s.text.startsWith(`rigc ${version}, `)) ? [] : [`a gate line does not name rigc ${version}`]),
      ...(greenPreview.stdout.includes(`  ..    gate     ${greenSays.summary}\n`) ? [] : ["preview's own stdout does not print validate's summary"]),
      ...(refusedSpans.length === 1 &&
      refusedSpans[0].state === 'refused' &&
      refusedSays.firstFail !== null &&
      refusedSpans[0].text.includes(`: ${refusedSays.summary} — refused: ${refusedSays.firstFail}`)
        ? []
        : [
            `the refused page's gate line(s) ${JSON.stringify(refusedSpans)} do not carry validate's ` +
              `${JSON.stringify(refusedSays.summary)} and ${JSON.stringify(refusedSays.firstFail)}`,
          ]),
    ];
    const headerHeld = headerProbes.length === 0;
    say(
      'CLI107_THE_PREVIEW_HEADER_CARRIES_THE_LINES_VALIDATE_PRINTS_FOR_THE_SAME_FILES_GREEN_OR_REFUSED',
      headerHeld,
      probeDetail(
        headerHeld,
        headerProbes,
        `green: ${JSON.stringify(greenSays.summary)}; refused: ${JSON.stringify(refusedSays.firstFail)} under ` +
          `${JSON.stringify(refusedSays.summary)} — each read off \`validate <dir>\` and found in its page's header, ` +
          'and the refused one was still previewed',
        (count) => `${count} thing(s) the header did not carry:`,
      ),
      'the page is the one artifact a person opens, and it said less than the console did: the gate ran, and nothing ' +
        'on the page could show it. A figure carried over from the build would describe a different run — a bare ' +
        'directory skips what only a rig spec can supply',
    );

    // CLI108
    const pairHtml = join(work, 'pair.html');
    const swappedHtml = join(work, 'swapped.html');
    const pair = runCli(['preview', '--candidate', green.outDir, '--candidate', refused.outDir, '--out', pairHtml]);
    const swapped = runCli(['preview', '--candidate', refused.outDir, '--candidate', green.outDir, '--out', swappedHtml]);
    const dupHtml = join(work, 'dup.html');
    const dup = runCli([
      'preview', '--candidate', green.outDir, '--candidate', join(green.outDir, 'skeleton.json'), '--out', dupHtml,
    ]);
    const paneOrder = (page: string): string[] =>
      [...page.matchAll(/<section class="pane">\n {2}<header><b>([^<]*)<\/b>/g)].map((m) => unescape(m[1]));
    const stageOrder = (page: string): string[] => [...page.matchAll(/<div class="stage" id="([^"]+)">/g)].map((m) => m[1]);
    const pairPage = readIfThere(pairHtml);
    const swappedPage = readIfThere(swappedHtml);
    const greenSkeleton = join(resolve(green.outDir), 'skeleton.json');
    const refusedSkeleton = join(resolve(refused.outDir), 'skeleton.json');
    const paneProbes = [
      ...(pair.status === 0 && swapped.status === 0 ? [] : [`two candidates exited ${String(pair.status)} and ${String(swapped.status)}`]),
      ...(JSON.stringify(paneOrder(pairPage)) === JSON.stringify([greenSkeleton, refusedSkeleton])
        ? []
        : [`the pair's panes are ${JSON.stringify(paneOrder(pairPage))}, not green then refused`]),
      ...(JSON.stringify(paneOrder(swappedPage)) === JSON.stringify([refusedSkeleton, greenSkeleton])
        ? []
        : [`the swapped pair's panes are ${JSON.stringify(paneOrder(swappedPage))}, not refused then green`]),
      ...(JSON.stringify(gateSpans(pairPage).map((s) => s.state)) === JSON.stringify(['green', 'refused'])
        ? []
        : [`the pair's gate lines are ${JSON.stringify(gateSpans(pairPage).map((s) => s.state))}, not one per pane in order`]),
      ...(JSON.stringify(stageOrder(pairPage)) === JSON.stringify(['rigc-player-1', 'rigc-player-2'])
        ? []
        : [`the pair mounts its players in ${JSON.stringify(stageOrder(pairPage))}`]),
      ...(pairPage.includes('spine-runtimes-license') && pairPage.includes(PLAYER_SCRIPT_URL)
        ? []
        : ['the pair does not reference the player line or name its licence']),
      ...(pairPage.includes(MANIFEST_ELEMENT_ID) || pairPage.includes('data-choice') ? ['the pair carries the ballot\'s manifest or its vote'] : []),
      ...(dup.status === 2 && dup.stderr.includes(`is ${realpathSync(greenSkeleton)}, which --candidate`) && !existsSync(dupHtml)
        ? []
        : [`one skeleton spelled two ways: exit ${String(dup.status)}, stderr ${JSON.stringify(dup.stderr.split('\n')[0])}`]),
    ];
    const paneHeld = paneProbes.length === 0;
    say(
      'CLI108_PREVIEW_PUTS_A_PANE_PER_CANDIDATE_IN_THE_ORDER_GIVEN_AND_REFUSES_ONE_SKELETON_TWICE',
      paneHeld,
      probeDetail(
        paneHeld,
        paneProbes,
        `two candidates, two panes in the order given either way round, each headed by its own path and gate line; ` +
          `the directory and its skeleton.json together exit 2 naming the one file both resolve to, and write no page`,
        (count) => `${count} thing(s) the page of panes did wrong:`,
      ),
      'two rigs side by side is what an agent built by hand, and vote is the wrong tool for it — it asks a question, ' +
        'hides the paths, and records an answer',
    );

    // CLI109 — the one-candidate page, rebuilt in process from the same files
    // with the CLI's own gate, is the CLI's page byte for byte; with any other
    // gate it differs on one line, and that line is the header.
    const skeletonText = readIfThere(join(green.outDir, 'skeleton.json'));
    const atlasText = readIfThere(join(green.outDir, 'skeleton.atlas'));
    const pages = atlasText === '' ? [] : atlasPageNames(atlasText).map((name) => ({ name, bytes: readFileSync(join(green.outDir, name)) }));
    const animations = skeletonText === '' ? [] : Object.keys((JSON.parse(skeletonText) as { animations?: object }).animations ?? {});
    const rebuilt = (gate: PreviewGate): string =>
      buildPreview({
        skeletonText,
        atlasText,
        pages,
        animation: animations[0] ?? null,
        animations,
        label: greenSkeleton,
        version,
        gate,
      });
    const cliPage = readIfThere(greenHtml);
    const same = rebuilt({ summary: greenSays.summary, refusal: null });
    const other = rebuilt({ summary: refusedSays.summary, refusal: refusedSays.firstFail });
    const cliLines = cliPage.split('\n');
    const otherLines = other.split('\n');
    const differing = cliLines.flatMap((line, i) => (line === otherLines[i] ? [] : [i]));
    const oneLineProbes = [
      ...(cliPage !== '' && same === cliPage ? [] : ['the page rebuilt in process with the CLI\'s gate is not the CLI\'s page byte for byte']),
      ...(cliLines.length === otherLines.length ? [] : [`another gate changes the line count, ${cliLines.length} to ${otherLines.length}`]),
      ...(differing.length === 1 && cliLines[differing[0]].startsWith('<header>')
        ? []
        : [`another gate changes ${differing.length} line(s): ${differing.slice(0, 3).map((i) => JSON.stringify(cliLines[i].slice(0, 60))).join(', ')}`]),
    ];
    const oneLineHeld = oneLineProbes.length === 0;
    say(
      'CLI109_THE_ONE_CANDIDATE_PAGE_DEPENDS_ON_THE_GATE_ON_ITS_HEADER_LINE_ALONE',
      oneLineHeld,
      probeDetail(
        oneLineHeld,
        oneLineProbes,
        `the CLI's page is the in-process page for the same files and gate, byte for byte (${(cliPage.length / 1024).toFixed(1)} KiB), ` +
          `and another gate moves line ${differing[0] + 1} of ${cliLines.length}, the header, and nothing else`,
        (count) => `${count} way(s) the gate reaches past the header:`,
      ),
      'a one-candidate page that differs from the page before this change anywhere but its header is a change ' +
        'nobody asked for, and the header is the only line the gate has any business in',
    );
    rmSync(work, { recursive: true, force: true });
  }
  // --- CLI114-CLI117: `rigc help <command>` is `rigc <command> --help` (issue #1440) ---
  //
  // 🚨 Read off the two printed runs rather than off `commandHelp`, for CLI71's reason: what an agent typing the
  // familiar spelling meets is the process's stdout, stderr and exit code, and the claim is that those are the
  // ones the other spelling gets. The command list is the table's (`COMMANDS`, every name on both entries — the
  // ones cli_core.ts refuses are refused through `help` too), never a list written here.
  {
    const work = mkdtempSync(join(harnessTemp(), 'rigc-help-'));
    type Run = { status: number | null; stdout: string; stderr: string };
    const sameRun = (a: Run, b: Run): string | null =>
      a.status !== b.status
        ? `exit ${String(a.status)} vs ${String(b.status)}`
        : a.stdout !== b.stdout
          ? `stdout ${firstLineApartOf(a.stdout, b.stdout)}`
          : a.stderr !== b.stderr
            ? `stderr ${firstLineApartOf(a.stderr, b.stderr)}`
            : null;
    /** Every way `help` and `--help` part on `entry` in `root`, over `names` and the bare page. */
    const helpFaults = (root: string, entry: string, names: readonly string[], runs: ReadonlySet<string>): { faults: string[]; pairs: number } => {
      const faults: string[] = [];
      let pairs = 0;
      const cases: Array<{ viaHelp: string[]; viaFlag: string[]; page: string | null }> = [
        { viaHelp: ['help'], viaFlag: ['--help'], page: 'usage:' },
        // A delegating command's page is its delegate's (issue #1457): the two spellings are still compared, and RV02 reads the page.
        ...names.map((name) => ({ viaHelp: ['help', name], viaFlag: [name, '--help'], page: runs.has(name) && COMMANDS.find((doc) => doc.name === name)?.delegate === undefined ? 'flags:' : null })),
      ];
      for (const { viaHelp, viaFlag, page } of cases) {
        const a = runEntryIn(root, entry, viaHelp, work);
        const b = runEntryIn(root, entry, viaFlag, work);
        pairs++;
        const apart = sameRun(a, b);
        if (apart !== null) faults.push(`${entry} \`${viaHelp.join(' ')}\` and \`${viaFlag.join(' ')}\` differ: ${apart}`);
        // Not vacuous: a page this entry runs is a page with a flag table (or the usage), exit 0.
        if (page !== null && !(b.status === 0 && b.stdout.includes(page))) {
          faults.push(`${entry} \`${viaFlag.join(' ')}\` printed no ${JSON.stringify(page)} page at exit 0 (exit ${String(b.status)}), so the comparison read nothing`);
        }
      }
      return { faults, pairs };
    };
    // `help` itself is listed beside the table's commands on both usages, and answers `help --help` with its own
    // page as they do, so `help help` is one more pair rather than an exception.
    const names = [...COMMANDS.map((doc) => doc.name), 'help'];
    const entries = [
      { entry: 'cli.ts', runs: new Set([...entryCommands(true).map((doc) => doc.name), 'help']) },
      { entry: 'cli_core.ts', runs: new Set([...entryCommands(false).map((doc) => doc.name), 'help']) },
    ];
    const live = entries.map(({ entry, runs }) => ({ entry, runs, ...helpFaults(ROOT, entry, names, runs) }));
    const faults114 = live.flatMap((l) => l.faults);
    say(
      'CLI114_HELP_COMMAND_PRINTS_WHAT_COMMAND_HELP_PRINTS_ON_BOTH_ENTRIES',
      faults114.length === 0,
      probeDetail(
        faults114.length === 0,
        faults114,
        live
          .map((l) => `${l.entry}: ${l.pairs} pair(s) — \`help\` alone and each of the ${names.length} listed name(s) (the table's ${COMMANDS.length} and help), ${l.runs.size} of them run here — byte-identical stdout and stderr, same exit`)
          .join('; '),
        (count) => `${count} way(s) the two spellings part:`,
      ),
      "issue #1440: an agent's first move was `rigc help render`, the spelling git and npm accept, and it was answered \"unknown command\"",
    );

    // Bar 2: a name the table lacks, refused by name with the nearest command, exiting as the unknown command does.
    const faults115: string[] = [];
    const subject = names[0];
    const typo = `${subject.slice(0, -1)}x`;
    for (const { entry } of entries) {
      const viaHelp = runEntryIn(ROOT, entry, ['help', typo], work);
      const bare = runEntryIn(ROOT, entry, [typo], work);
      const first = viaHelp.stderr.split('\n')[0];
      if (viaHelp.status !== bare.status || viaHelp.status !== 2) faults115.push(`${entry} \`help ${typo}\` exits ${String(viaHelp.status)} and \`${typo}\` exits ${String(bare.status)}; both 2 required`);
      if (!first.startsWith(`rigc: unknown command: ${typo} `)) faults115.push(`${entry} \`help ${typo}\` does not refuse the name: ${JSON.stringify(first)}`);
      if (!first.includes(`the nearest command is ${subject} `)) faults115.push(`${entry} \`help ${typo}\` does not name ${subject} as the nearest command: ${JSON.stringify(first)}`);
      if (viaHelp.stdout !== '') faults115.push(`${entry} \`help ${typo}\` printed on stdout`);
    }
    say(
      'CLI115_HELP_ON_AN_UNKNOWN_NAME_IS_REFUSED_BY_NAME_WITH_THE_NEAREST_COMMAND',
      faults115.length === 0,
      probeDetail(
        faults115.length === 0,
        faults115,
        `\`help ${typo}\` on both entries: exit 2, as \`${typo}\` alone exits, naming ${typo} and the nearest command, ${subject}`,
        (count) => `${count} fault(s):`,
      ),
      'a refusal that names no nearest command costs the reader a second round trip to find the name it meant',
    );

    // Bar 3: `help` is on the usage both entries print, and in the guide's CLI section and the README's commands.
    const faults116: string[] = [];
    for (const { entry } of entries) {
      const usage = runEntryIn(ROOT, entry, ['--help'], work).stdout.split('\n');
      if (!usage.some((line) => line.startsWith('  rigc help [<command>] '))) faults116.push(`${entry} --help lists no \`rigc help [<command>]\` line`);
    }
    for (const doc of ['docs/AUTHORING.md', 'README.md']) {
      if (!readFileSync(join(ROOT, doc), 'utf8').includes('`rigc help <command>`')) faults116.push(`${doc} does not name \`rigc help <command>\``);
    }
    say(
      'CLI116_HELP_IS_ON_THE_USAGE_AND_IN_THE_GUIDE',
      faults116.length === 0,
      probeDetail(
        faults116.length === 0,
        faults116,
        "both entries' --help list `rigc help [<command>]`, and AUTHORING.md and README.md name `rigc help <command>`",
        (count) => `${count} place(s) it is missing:`,
      ),
      'a spelling the usage does not list is found only by guessing, which is what the command exists to make unnecessary',
    );

    // Bar 4: two plants in a copy of the tree, run through cli_core.ts (the dispatch is one, in src/cli/shared.ts) —
    // a `help` that drops the command's flag table, and one that prints the top-level usage instead. CLI114's own
    // judge has to name each on every command that entry runs.
    const faults117: string[] = [];
    const genuine = "  if (KNOWN_COMMANDS.includes(name)) return [name, '--help'];";
    const plants = [
      {
        label: 'drops the flags',
        to: "  if (KNOWN_COMMANDS.includes(name)) { console.log(commandHelp(name, entryCommands(false)).split('\\n\\nflags:')[0]); process.exit(0); }",
      },
      { label: 'prints the usage', to: "  if (KNOWN_COMMANDS.includes(name)) return ['--help'];" },
    ];
    // Less a delegating command (issue #1457): its page is not rigc's, so neither plant can change it.
    const coreRuns = new Set(entryCommands(false).filter((doc) => doc.delegate === undefined).map((doc) => doc.name));
    const fired: string[] = [];
    for (const plant of plants) {
      const root = absentTree(join(work, `plant-${plant.label.replace(/ /g, '-')}`));
      const file = join(root, 'src', 'cli', 'shared.ts');
      const text = readFileSync(file, 'utf8');
      const n = text.split(genuine).length - 1;
      if (n !== 1) {
        faults117.push(`the "${plant.label}" plant found its text ${n} time(s) in src/cli/shared.ts, not once`);
        continue;
      }
      writeFileSync(file, text.split(genuine).join(plant.to));
      const read = helpFaults(root, 'cli_core.ts', [...coreRuns], coreRuns);
      const named = read.faults.filter((f) => f.includes(' differ: stdout '));
      if (named.length !== coreRuns.size) {
        faults117.push(`the "${plant.label}" plant was named on ${named.length} of ${coreRuns.size} command(s): ${read.faults.slice(0, 2).join('; ') || 'nothing named'}`);
      } else fired.push(`${plant.label}: ${named.length}/${coreRuns.size}`);
    }
    say(
      'CLI117_A_PLANTED_HELP_THAT_DROPS_THE_FLAGS_OR_PRINTS_THE_USAGE_IS_RED',
      faults117.length === 0,
      probeDetail(
        faults117.length === 0,
        faults117,
        `CLI114's judge over a planted tree names every command cli_core.ts runs, for each plant (${fired.join('; ')})`,
        (count) => `${count} plant(s) not seen:`,
      ),
      'a comparison nobody has seen fail is not a comparison: both plants print a plausible page with exit 0',
    );
    rmSync(work, { recursive: true, force: true });
  }
  // The build report document (issue #1213): `build --report` and `repack --report`, through both entries.
  buildReportControls(say);
  reviewDelegateControls(say);
  nonBlockingStdoutControls(say);
  return bad;
}

/**
 * The non-blocking reader the CLI118–CLI120 controls run (issue #1493): a program written to the work directory and
 * run by this Bun, reading a JSON list of jobs. Each job runs `bun <argv>` with its stdout on the write end of a FIFO
 * that was opened `O_NONBLOCK` — the shape a harness that set `O_NONBLOCK` on its pipe hands a child, made without
 * `fcntl` (Bun has none): `mkfifo`, then `node:fs` opens both ends non-blocking — and reads 4 KB every 10 ms, so a
 * command that prints faster than that meets a full pipe. A `head` job instead reads a plain pipe until its first
 * chunk and closes it, as `| head -1` does. Each job's figures go to its `result` file.
 *
 * ⚠️ Each FIFO job is started through `perl`, which sets `O_NONBLOCK` on its stdout again and then `exec`s the
 * command. Measured: from Bun 1.4.3 a PARENT's `spawn` — `node:child_process` and `Bun.spawn` alike — hands the
 * child an inherited pipe put back into blocking mode, so under a 1.4.3 reader one raw 196,608-byte `writeSync`
 * came through whole from a 1.4.2 child and from a 1.4.3 child, where a 1.4.2 parent cut both to 8,192 bytes; with
 * the shim all four pairs are cut. That is what turned CLI119 red on CI (ubuntu, Bun 1.4.3). `perl` is on the
 * ubuntu runners and on macOS; without it every FIFO job reports the refusal by name, and CLI118 and CLI119 go red
 * rather than reading a blocking pipe as a pass.
 */
const NON_BLOCKING_READER = `
import { closeSync, constants, openSync, readFileSync, readSync, writeFileSync, writeSync } from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const shim = process.argv[1].replace(/reader\.mjs$/, 'nonblock.pl');
const perl = spawnSync('perl', ['-e', '1']);
const noPerl = perl.error !== undefined || perl.status !== 0 ? 'perl is not on PATH, so the non-blocking shim could not run and no non-blocking pipe was handed to the command' : null;
for (const job of JSON.parse(readFileSync(process.argv[2], 'utf8'))) {
  if (job.head) {
    const child = spawn(process.execPath, job.argv, { cwd: job.cwd, stdio: ['ignore', 'pipe', 'pipe'] });
    let first = 0;
    let stderr = '';
    child.stderr.on('data', (d) => { stderr += d; });
    child.stdout.on('data', (d) => { if (first === 0) { first = d.length; child.stdout.destroy(); } });
    const [code, signal] = await new Promise((done) => child.on('close', (c, s) => done([c, s])));
    writeFileSync(job.result, JSON.stringify({ code, signal, first, stderr }));
    continue;
  }
  if (noPerl !== null) {
    writeFileSync(job.result, JSON.stringify({ error: noPerl }));
    continue;
  }
  if (spawnSync('mkfifo', [job.fifo]).status !== 0) {
    writeFileSync(job.result, JSON.stringify({ error: 'mkfifo could not make a FIFO, so no non-blocking pipe was built' }));
    continue;
  }
  const r = openSync(job.fifo, constants.O_RDONLY | constants.O_NONBLOCK);
  const w = openSync(job.fifo, constants.O_WRONLY | constants.O_NONBLOCK);
  const out = openSync(job.out, 'w');
  const child = spawn('perl', [shim, process.execPath, ...job.argv], { cwd: job.cwd, stdio: ['ignore', w, 'ignore'] });
  closeSync(w);
  let exit = null;
  child.on('exit', (code, signal) => { exit = { code, signal }; });
  const buf = Buffer.alloc(4096);
  let eagain = 0;
  for (;;) {
    await sleep(10);
    let n = 0;
    try {
      n = readSync(r, buf, 0, buf.length, null);
    } catch (err) {
      if (err.code !== 'EAGAIN') throw err;
      eagain++;
      continue;
    }
    if (n > 0) writeSync(out, buf, 0, n);
    else if (exit !== null) break;
  }
  closeSync(r);
  closeSync(out);
  writeFileSync(job.result, JSON.stringify({ ...exit, eagain }));
}
`;

/**
 * CLI118–CLI121: every command's stdout through a non-blocking pipe and a closed one (issue #1493).
 *
 * On a stdout whose pipe is non-blocking, Bun's `console.log` met `EAGAIN` once the pipe was full and dropped the
 * rest with exit 0, on 1.2.0 and 1.4.2: `explain` on `gallery/look` kept 19,874 of 98,134 bytes through this
 * reader on 1.4.2 and 23,872–27,968 on 1.2.0 (macOS, measured), 80,776 of 98,260 on 1.4.2 (linux). Bun 1.4.3
 * delivers the same unrouted tree whole through the same reader on the same machine (measured), so the baseline
 * cut is a fact about a Bun and CLI121 states it per Bun. `runCli` now routes `console.log` through `writeWhole`
 * (`src/cli/write_whole.ts`), and these controls read every page the table documents, on both entries, through
 * the reader; CLI119 proves the reader sees a cut on every Bun with a writer that cannot survive a full pipe.
 */
function nonBlockingStdoutControls(say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  const work = mkdtempSync(join(harnessTemp(), 'rigc-nonblocking-'));
  const reader = join(work, 'reader.mjs');
  writeFileSync(reader, NON_BLOCKING_READER);
  // The shim: stdout set O_NONBLOCK again in the child, then the command — see NON_BLOCKING_READER for why.
  writeFileSync(join(work, 'nonblock.pl'), "use Fcntl;\nmy $fl = fcntl(STDOUT, F_GETFL, 0) or die \"F_GETFL: $!\";\nfcntl(STDOUT, F_SETFL, $fl | O_NONBLOCK) or die \"F_SETFL: $!\";\nexec @ARGV or die \"exec: $!\";\n");
  const sha = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex').slice(0, 12);
  const LARGE = 64 * 1024;
  const explainLook = ['explain', '--rig', join(ROOT, 'gallery', 'look', 'rig.json'), '--motion', join(ROOT, 'gallery', 'look', 'motion.json'), '--out', join(work, 'explain-out')];
  const large = [['guide', '§5', '--all'], explainLook];
  const invocations = [['--help'], ['--version'], ['help'], ...COMMANDS.map((doc) => [doc.name, '--help']), ...large];
  type Reading = { label: string; file: Buffer; fileStatus: number | null; piped: Buffer; result: { code?: number | null; signal?: string | null; eagain?: number; error?: string } };
  let jobSeq = 0;
  /** An argument as a label shows it: a path under the repository relative to it. */
  const shown = (arg: string): string => (arg.startsWith(ROOT) ? relative(ROOT, arg) : arg);
  /** Each invocation of `entry` in `root` written to a file, then through the non-blocking reader. */
  const read = (root: string, entry: string, list: readonly string[][]): Reading[] => {
    const jobs = list.map((args) => {
      const id = jobSeq++;
      return { label: `${entry} ${args.slice(0, 3).map(shown).join(' ')}`, args, argv: [join(root, entry), ...args], cwd: ROOT, fifo: join(work, `p${id}`), out: join(work, `nb${id}.out`), result: join(work, `nb${id}.json`), file: join(work, `f${id}.out`) };
    });
    const fileStatus = jobs.map((job) => {
      const fd = openSync(job.file, 'w');
      try {
        return spawnSync(process.execPath, job.argv, { cwd: job.cwd, stdio: ['ignore', fd, 'ignore'] }).status;
      } finally {
        closeSync(fd);
      }
    });
    const list_ = join(work, `jobs${jobSeq}.json`);
    writeFileSync(list_, JSON.stringify(jobs));
    const ran = spawnSync(process.execPath, [reader, list_], { cwd: work, encoding: 'utf8' });
    if (ran.status !== 0) throw new Error(`the non-blocking reader exited ${String(ran.status)}: ${ran.stderr.slice(0, 400)}`);
    return jobs.map((job, i) => ({
      label: job.label,
      file: readFileSync(job.file),
      fileStatus: fileStatus[i],
      piped: existsSync(job.out) ? readFileSync(job.out) : Buffer.alloc(0),
      result: JSON.parse(readFileSync(job.result, 'utf8')) as Reading['result'],
    }));
  };
  const apart = (r: Reading): string | null =>
    r.result.error !== undefined
      ? r.result.error
      : !r.piped.equals(r.file)
        ? `${r.piped.length} of ${r.file.length} byte(s) (${sha(r.piped)} vs ${sha(r.file)})`
        : r.result.code !== r.fileStatus
          ? `exit ${String(r.result.code)} through the pipe and ${String(r.fileStatus)} to a file`
          : null;

  // CLI118 — the live tree: every page, both entries, byte-identical to the file and the same exit.
  {
    const faults: string[] = [];
    const notes: string[] = [];
    for (const entry of ['cli.ts', 'cli_core.ts']) {
      const readings = read(ROOT, entry, invocations);
      for (const r of readings) {
        const why = apart(r);
        if (why !== null) faults.push(`${r.label}: ${why}`);
      }
      // Not vacuous: the large pages are larger than a pipe holds, and the reader met a full pipe on them.
      for (const r of readings.slice(-large.length)) {
        if (r.file.length <= LARGE) faults.push(`${r.label}: ${r.file.length} byte(s) to a file — not past ${LARGE}, so no pipe filled`);
        if ((r.result.eagain ?? 0) === 0 && r.result.error === undefined) faults.push(`${r.label}: the reader never found the pipe empty, so it never read at the writer's pace`);
      }
      notes.push(`${entry}: ${readings.length} page(s) whole, ${readings.slice(-large.length).map((r) => `${r.label.split(' ')[1]} ${r.file.length} B`).join(', ')}`);
    }
    say(
      'CLI118_EVERY_COMMAND_DELIVERS_ITS_WHOLE_STDOUT_THROUGH_A_NON_BLOCKING_PIPE_ON_BOTH_ENTRIES',
      faults.length === 0,
      probeDetail(faults.length === 0, faults, `${notes.join('; ')} — the usage, --version, help and the ${COMMANDS.length} command(s) of the table each --help, guide §5 --all and explain on gallery/look; through a FIFO opened O_NONBLOCK read 4 KB every 10 ms, the same bytes and exit as to a file`, (count) => `${count} page(s) cut or changed:`),
      'issue #1493: console.log on a non-blocking stdout stopped near 64 KiB with exit 0 on Bun 1.2.0 and 1.4.2 (1.4.3 delivers it whole, measured) — a truncated guide or explain reads as a whole one',
    );
  }

  // CLI119 — the reader must be able to see a cut, on every Bun and with no timing to win: a child writes
  // 196,608 bytes with ONE raw writeSync, and one write larger than the pipe is short at the kernel — 65,536 on
  // linux, 8,192 on macOS — because the reader cannot drain inside a syscall. The same bytes through writeWhole
  // are the positive half. A plant inside the tree is not timing-free, measured twice: one writeSync per line
  // fills a 64 KiB pipe only when the writer outruns the 4 KB / 10 ms drain, and explain computes between its
  // lines; one writeSync at exit came through whole on Bun 1.4.3, which flushes stdout blocking at exit.
  // CLI121 — the baseline this card was filed on: console.log unrouted. Cut on Bun 1.2.0 and 1.4.2; Bun 1.4.3's
  // console.log survives the same non-blocking pipe (measured under a 1.4.2 parent, child 1.4.3: whole), so there
  // the plant cannot be seen to cut and the control says so by name rather than passing.
  {
    const faults119: string[] = [];
    const burst = join(work, 'burst.ts');
    writeFileSync(
      burst,
      [
        "import { writeSync } from 'node:fs';",
        `import { writeWhole } from ${JSON.stringify(join(ROOT, 'src', 'cli', 'write_whole.ts'))};`,
        "const text = `${Array.from({ length: 4096 }, (_, i) => String(i).padStart(47, '0')).join('\\n')}\\n`;",
        "if (process.argv[2] === 'whole') writeWhole(1, text);",
        'else writeSync(1, text);',
        '',
      ].join('\n'),
    );
    const [raw, whole] = read(work, 'burst.ts', [['raw'], ['whole']]);
    const rawWhy = apart(raw);
    if (raw.file.length !== 196608) faults119.push(`the burst wrote ${raw.file.length} byte(s) to a file, not 196608`);
    if (rawWhy === null) faults119.push(`one raw writeSync of ${raw.file.length} byte(s) came through whole — the reader cannot see a cut`);
    const wholeWhy = apart(whole);
    if (wholeWhy !== null) faults119.push(`the same bytes through writeWhole: ${wholeWhy}`);
    say(
      'CLI119_ONE_RAW_WRITESYNC_LARGER_THAN_THE_PIPE_IS_CUT_SHORT_BY_THE_SAME_READER_AND_WRITEWHOLE_IS_NOT',
      faults119.length === 0,
      probeDetail(faults119.length === 0, faults119, `one raw writeSync of 196608 bytes: ${rawWhy ?? 'whole'}; the same bytes through writeWhole: whole, exit 0`),
      'a reader that never fills is a blocking pipe by another name: CLI118 is only a reading if a writer that cannot survive a full pipe fails it — one raw write larger than a non-blocking FIFO is short at the kernel on every Bun, with no timing to win',
    );
  }
  {
    const root = absentTree(join(work, 'plant'));
    const file = join(root, 'src', 'cli', 'shared.ts');
    const genuine = '  routeConsoleLogThroughWriteWhole();\n';
    const text = readFileSync(file, 'utf8');
    const n = text.split(genuine).length - 1;
    const planted = (line: string): Reading => {
      writeFileSync(file, text.split(genuine).join(line));
      const [r] = read(root, 'cli_core.ts', [explainLook]);
      return r;
    };
    if (n !== 1) say('CLI121_THE_UNROUTED_CONSOLE_LOG_OF_THIS_BUN_IS_CUT_SHORT_BY_THE_SAME_READER', false, `the plant found its text ${n} time(s) in src/cli/shared.ts, not once`, 'issue #1493 was filed on this cut');
    if (n === 1) {
      const r = planted('');
      const why = apart(r);
      const name = 'CLI121_THE_UNROUTED_CONSOLE_LOG_OF_THIS_BUN_IS_CUT_SHORT_BY_THE_SAME_READER';
      if (why === null) {
        console.log(`  SKIP  ${name}  (Bun ${Bun.version}'s own console.log, unrouted, survived the non-blocking pipe: ${r.label} came through whole, ${r.file.length} of ${r.file.length} byte(s), so the cut this card was filed on cannot be seen on this Bun)`);
        console.log(`          ⚠️ This is a HOLE in this run, not a pass — the pipe is non-blocking (CLI119 cut a raw write through it in this run); Bun 1.2.0 and 1.4.2 cut console.log (explain on gallery/look to 80,776 of 98,260 bytes on 1.4.2, linux, this reader), and Bun 1.4.3 queues it instead, measured. On this Bun the route is held by CLI118 and the reader by CLI119.`);
      } else {
        say(name, true, `caught: ${r.label} with console.log unrouted: ${why}`, 'issue #1493 was filed on this cut: console.log on a non-blocking stdout stopped near the pipe\'s capacity with exit 0 on Bun 1.2.0 and 1.4.2');
      }
    }
  }

  // CLI120 — `| head -1`: the reader closes after its first chunk, and a large page exits 0 with nothing on stderr.
  {
    const faults: string[] = [];
    const jobs = (['cli.ts', 'cli_core.ts'] as const).flatMap((entry) =>
      large.map((args, i) => ({ head: true, label: `${entry} ${args.slice(0, 3).map(shown).join(' ')}`, argv: [join(ROOT, entry), ...args], cwd: ROOT, result: join(work, `head-${entry}-${i}.json`) })),
    );
    const list_ = join(work, 'head.json');
    writeFileSync(list_, JSON.stringify(jobs));
    const ran = spawnSync(process.execPath, [reader, list_], { cwd: work, encoding: 'utf8' });
    if (ran.status !== 0) faults.push(`the reader exited ${String(ran.status)}: ${ran.stderr.slice(0, 400)}`);
    else {
      for (const job of jobs) {
        const r = JSON.parse(readFileSync(job.result, 'utf8')) as { code: number | null; signal: string | null; first: number; stderr: string };
        if (r.code !== 0 || r.signal !== null || r.stderr !== '' || r.first === 0) faults.push(`${job.label}: exit ${String(r.code)}${r.signal === null ? '' : ` by ${r.signal}`}, ${r.first} byte(s) read before the close, stderr ${JSON.stringify(r.stderr.slice(0, 160))}`);
      }
    }
    say(
      'CLI120_A_READER_THAT_CLOSES_AFTER_ITS_FIRST_CHUNK_LEAVES_EXIT_0_AND_NO_ERROR_LINE',
      faults.length === 0,
      probeDetail(faults.length === 0, faults, `${jobs.map((j) => j.label).join(', ')}: exit 0, nothing on stderr, after the reader closed its end`, (count) => `${count} run(s) that did not stop quietly:`),
      'issue #1487 ruled EPIPE a quiet stop — `rigc guide §5 --all | head -1` has what it asked for',
    );
  }
  rmSync(work, { recursive: true, force: true });
}

/**
 * RV01–RV05: `rigc review` hands its arguments to `@rig-c/review`'s bin, or refuses by name (issue #1457) — and
 * refuses an empty argument by name under a Bun that would drop it (issue #1465; RV04 forces both answers of the
 * probe, RV05 holds the live answer to a script's reading).
 *
 * The package itself is never installed here: a stub with the same name and bin stands in for it, echoing the
 * argv it was handed as JSON and exiting with a code of its own, so what reaches it and what comes back are read
 * rather than assumed. RV01 is the refusal, on a copy of the tree (`absentTree`) run from a directory with no
 * `node_modules` above it; RV02 is its positive control — the same command line beside the stub is not refused,
 * and arrives verbatim — and RV03 holds the stated resolution order: the working directory first, rig-c's own
 * root second.
 */
function reviewDelegateControls(say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  const delegate = COMMANDS.find((doc) => doc.name === 'review')?.delegate;
  const work = mkdtempSync(join(harnessTemp(), 'rigc-review-'));
  /** RV01's and RV06's refusal, written out here rather than read off the launcher: the code and the two guidance lines, the second carrying `bunxArgs` (issue #1486). */
  const notInstalled = (bunxArgs: string): string =>
    'rigc review: REVIEW_NOT_INSTALLED: @rig-c/review is not installed beside this project or beside rig-c, and rigc does not install it — install it, or run it once without installing:\n' +
    'bun add -d @rig-c/review\n' +
    `bunx @rig-c/review ${bunxArgs}\n`;
  type Ran = { status: number | null; signal: NodeJS.Signals | null; stdout: string; stderr: string };
  const runFrom = (cwd: string, script: string, args: string[]): Ran => {
    const r = spawnSync(process.execPath, [script, ...args], { cwd, encoding: 'utf8', env: { ...process.env, NODE_PATH: '' } });
    return { status: r.status, signal: r.signal, stdout: r.stdout, stderr: r.stderr };
  };
  const shown = (r: Ran): string => `exit ${String(r.status)}${r.signal === null ? '' : ` by ${r.signal}`}, stdout ${JSON.stringify(r.stdout.slice(0, 160))}, stderr ${JSON.stringify(r.stderr.slice(0, 160))}`;
  /** A stand-in for the package under `<dir>/node_modules`: prints its argv as JSON, then dies by SIGTERM when told to, or exits `code`. */
  const stub = (dir: string, code: number): void => {
    if (delegate === undefined) return;
    const root = join(dir, 'node_modules', ...delegate.package.split('/'));
    mkdirSync(join(root, 'bin'), { recursive: true });
    writeFileSync(join(root, 'package.json'), `${JSON.stringify({ name: delegate.package, version: '0.0.0', bin: { [delegate.bin]: 'bin/stub.ts' } }, null, 2)}\n`);
    writeFileSync(
      join(root, 'bin', 'stub.ts'),
      `const argv = process.argv.slice(2);\nconsole.log(JSON.stringify(argv));\nif (argv[0] === '--die-by-signal') process.kill(process.pid, 'SIGTERM');\nelse process.exit(${code});\n`,
    );
  };
  /** Whether `<dir>` or an ancestor holds the package — the state RV01 needs absent, checked rather than assumed. */
  const reaches = (dir: string): string | null => {
    if (delegate === undefined) return null;
    for (let at = dir; ; at = dirname(at)) {
      if (existsSync(join(at, 'node_modules', delegate.package, 'package.json'))) return at;
      if (dirname(at) === at) return null;
    }
  };

  const nowhere = join(work, 'nowhere');
  mkdirSync(nowhere, { recursive: true });
  const project = join(work, 'project');
  mkdirSync(project, { recursive: true });
  stub(project, 7);

  // --- RV01: not installed → the refusal, exit 2, nothing else -------------------
  const faults01: string[] = [];
  const tree = absentTree(join(work, 'absent'));
  if (delegate === undefined) faults01.push('the command table has no `review` row with a delegate');
  for (const at of [nowhere, tree]) {
    const holder = reaches(at);
    if (holder !== null) faults01.push(`${at} reaches ${delegate?.package ?? 'the package'} through ${holder}/node_modules, so this run cannot be the absent state`);
  }
  const cases01: Array<{ args: string[]; bunx: string }> = [
    { args: ['review', 'check', 'build'], bunx: 'check build' },
    { args: ['review', '--help'], bunx: '--help' },
    { args: ['review'], bunx: 'open <output>' },
    { args: ['help', 'review'], bunx: '--help' },
  ];
  for (const entry of ['cli.ts', 'cli_core.ts']) {
    for (const c of cases01) {
      // cli.ts links spine-core, which the copy does not have; its refusal is read in the checkout, from `nowhere`.
      const r = entry === 'cli.ts' ? runFrom(nowhere, join(ROOT, entry), c.args) : runFrom(nowhere, join(tree, entry), c.args);
      if (r.status !== 2 || r.stdout !== '' || r.stderr !== notInstalled(c.bunx)) faults01.push(`${entry} ${c.args.join(' ')}: ${shown(r)} — stderr ${JSON.stringify(notInstalled(c.bunx))} was required`);
    }
  }
  if (faults01.length === 0 && reaches(ROOT) !== null) faults01.push(`the checkout reaches the package (${String(reaches(ROOT))}), so cli.ts's refusal was not read in the absent state`);
  say(
    'RV01_REVIEW_WITH_THE_PACKAGE_ABSENT_IS_REFUSED_BY_NAME_EXIT_2_AND_NOTHING_ELSE',
    faults01.length === 0,
    probeDetail(
      faults01.length === 0,
      faults01,
      `${cases01.length} command line(s) on each entry (cli_core.ts in a copy with an empty node_modules), run from a directory nothing above holds the package in, NODE_PATH empty: exit 2, stdout empty, stderr exactly REVIEW_NOT_INSTALLED and the two guidance lines, the second carrying what the bin would have been handed (\`open <output>\` when nothing was)`,
      (count) => `${count} fault(s):`,
    ),
    'issues #1457 and #1486: core does not depend on @rig-c/review, so what `rigc review` can say without it is how to get it — installed, or once without installing — and printing anything more, or exiting as a review would, reads as a review that ran',
  );

  // The selftest's own reading of whether this Bun hands an empty argument to a child, taken without the
  // probe under test: a script that prints its argv, started with one empty argument between two others.
  const echoArgv = join(work, 'echo_argv.ts');
  writeFileSync(echoArgv, 'console.log(JSON.stringify(process.argv.slice(2)));\n');
  const measured = spawnSync(process.execPath, [echoArgv, 'a', '', 'b'], { encoding: 'utf8' }).stdout.trim();
  const keepsEmpty = measured === JSON.stringify(['a', '', 'b']);
  const dropsEmpty = measured === JSON.stringify(['a', 'b']);

  // --- RV02: beside the package, every argument arrives untouched and its exit comes back ---------------------
  // (an empty argument under a Bun that drops one is RV04's refusal instead, issue #1465)
  const faults02: string[] = [];
  const handed = ['open', 'a dir with spaces', '--help', '--animation', 'wave', '--', '-x', ''];
  const cases02: Array<{ args: string[]; argv: string[]; status: number | null; signal: NodeJS.Signals | null }> = [
    { args: ['review', ...handed], argv: handed, status: 7, signal: null },
    { args: ['review', '--help'], argv: ['--help'], status: 7, signal: null },
    { args: ['help', 'review'], argv: ['--help'], status: 7, signal: null },
    { args: ['review'], argv: [], status: 7, signal: null },
    { args: ['review', '--die-by-signal'], argv: ['--die-by-signal'], status: null, signal: 'SIGTERM' },
  ];
  if (!keepsEmpty && !dropsEmpty) faults02.push(`a script started with ["a", "", "b"] printed ${JSON.stringify(measured)} — neither the three arguments nor the two, so this Bun's handling of an empty one is unread`);
  for (const entry of ['cli.ts', 'cli_core.ts']) {
    for (const c of cases02) {
      const r = runFrom(project, join(ROOT, entry), c.args);
      // Under a Bun that drops an empty argument this spawn drops it too, before rigc runs, so rigc is handed the
      // others and hands them on: the refusal cannot be reached from here, and RV04 holds it with the answer forced.
      const argv = dropsEmpty ? c.argv.filter((a) => a !== '') : c.argv;
      if (r.status !== c.status || r.signal !== c.signal || r.stdout !== `${JSON.stringify(argv)}\n` || r.stderr !== '') {
        faults02.push(`${entry} ${JSON.stringify(c.args)}: ${shown(r)} — exit ${String(c.status)}${c.signal === null ? '' : ` by ${c.signal}`} and stdout ${JSON.stringify(JSON.stringify(argv))} were required`);
      }
    }
  }
  say(
    'RV02_REVIEW_HANDS_EVERY_ARGUMENT_TO_THE_INSTALLED_BIN_UNTOUCHED_AND_RETURNS_ITS_EXIT',
    faults02.length === 0,
    probeDetail(
      faults02.length === 0,
      faults02,
      `${cases02.length} command line(s) on each entry beside a stub ${delegate?.package ?? ''} bin, among them ${JSON.stringify(handed)}: the stub's argv equal to the arguments after \`review\` (\`help review\` as \`review --help\`), its exit 7 returned, its SIGTERM died by, nothing else printed${dropsEmpty ? ` — on Bun ${String(process.versions.bun)}, which drops an empty argument, this run's own spawn dropped the "" before rigc saw it, so it was required absent (RV04 holds the refusal)` : ''}`,
      (count) => `${count} fault(s):`,
    ),
    "issue #1457: the positive control for RV01 — a refusal that fired on every machine would pass it — and the bar that rigc parses none of review's arguments: `--help` is review's, and so is an argument with a space in it",
  );

  // --- RV03: the working directory first, rig-c's own root second ------------------------------------------
  const faults03: string[] = [];
  const side = join(work, 'side');
  const installed = absentTree(join(side, 'node_modules', 'rig-c'));
  stub(side, 5);
  const fromRoot = runFrom(nowhere, join(installed, 'cli_core.ts'), ['review', 'check']);
  if (fromRoot.status !== 5 || fromRoot.stdout !== '["check"]\n') faults03.push(`from a directory holding nothing, an install of rig-c beside the package: ${shown(fromRoot)}; the package beside it (exit 5) was required`);
  const fromCwd = runFrom(project, join(installed, 'cli_core.ts'), ['review', 'check']);
  if (fromCwd.status !== 7 || fromCwd.stdout !== '["check"]\n') faults03.push(`from a project holding its own, the same install: ${shown(fromCwd)}; the project's (exit 7) was required`);
  say(
    'RV03_REVIEW_RESOLVES_FROM_THE_WORKING_DIRECTORY_FIRST_AND_FROM_RIG_C_S_ROOT_SECOND',
    faults03.length === 0,
    probeDetail(
      faults03.length === 0,
      faults03,
      "one install of rig-c with a stub beside it (exit 5) and a project with its own (exit 7): run from nowhere it reaches the one beside it, run from the project the project's",
      (count) => `${count} fault(s):`,
    ),
    "the order is stated in src/cli/core_commands.ts (`resolveDelegate`): a project's own install is what `npm i -D` made, and the copy beside rig-c is for a command run from elsewhere",
  );

  // --- RV04: both answers of the empty-argument probe, forced (issue #1465) ----------------------------------
  const faults04: string[] = [];
  const pkg = delegate?.package ?? '@rig-c/review';
  let asked = 0;
  const answer = (keeps: boolean) => (): boolean => {
    asked++;
    return keeps;
  };
  const drops = emptyArgumentRefusal(pkg, ['open', '', 'x'], answer(false), '1.2.0');
  const want04 = `argument 2 is empty, and Bun 1.2.0, the Bun running this, drops an empty argument when it starts a process — ${pkg} would receive the others without it, and nothing would say so. Give it a value, or run rigc under a Bun that keeps it`;
  if (drops !== want04) faults04.push(`forced to "drops": ${JSON.stringify(drops)}, required ${JSON.stringify(want04)}`);
  const keeps = emptyArgumentRefusal(pkg, ['open', '', 'x'], answer(true), '1.4.2');
  if (keeps !== null) faults04.push(`forced to "keeps": ${JSON.stringify(keeps)}, required no refusal`);
  const before = asked;
  const whole = emptyArgumentRefusal(pkg, ['open', 'x'], answer(false), '1.2.0');
  if (whole !== null) faults04.push(`no empty argument, the probe forced to "drops": ${JSON.stringify(whole)}, required no refusal`);
  if (asked !== before) faults04.push('a command line with no empty argument started the probe');
  say(
    'RV04_AN_EMPTY_ARGUMENT_IS_REFUSED_BY_NAME_WHERE_THIS_BUN_DROPS_IT_AND_HANDED_OVER_WHERE_IT_KEEPS_IT',
    faults04.length === 0,
    probeDetail(faults04.length === 0, faults04, `\`review open "" x\` with the probe forced to "drops" is refused naming argument 2 and the Bun; forced to "keeps", not refused; \`review open x\` never asks the probe`, (count) => `${count} fault(s):`),
    'issue #1465 Bar 2: CI runs one Bun, so the answer it does not give is forced — a refusal that fired on every Bun, or on none, is red here',
  );

  // --- RV05: the live probe agrees with the selftest's own reading of this Bun --------------------------------
  const live = spawnKeepsEmptyArguments();
  const faults05: string[] = [];
  if (!keepsEmpty && !dropsEmpty) faults05.push(`this Bun's handling of an empty argument is unread (a script printed ${JSON.stringify(measured)})`);
  else if (live !== keepsEmpty) faults05.push(`the probe says ${live ? 'keeps' : 'drops'}; a script started with ["a", "", "b"] printed ${measured}`);
  say(
    'RV05_THE_EMPTY_ARGUMENT_PROBE_READS_THIS_BUN_AS_A_SCRIPT_DOES',
    faults05.length === 0,
    probeDetail(faults05.length === 0, faults05, `Bun ${String(process.versions.bun)}: the probe says ${live ? 'keeps' : 'drops'}, and a script started with ["a", "", "b"] printed ${measured}`, (count) => `${count} fault(s):`),
    'issue #1465 Bar 2: the forced answers prove what the refusal does with each; this proves the probe gives the true one on the Bun running it',
  );

  // --- RV06–RV10: the launcher (issue #1486) -----------------------------------------------------------------
  const md5 = (file: string): string => createHash('md5').update(readFileSync(file)).digest('hex');
  const listing = (dir: string): string => JSON.stringify(readdirSync(dir, { recursive: true }).map(String).sort());

  // --- RV06: absent → REVIEW_NOT_INSTALLED and the two lines carrying the flags received, the project untouched ---
  // 🔒 Nothing on the launcher's path reads `process.stdin.isTTY` (or any terminal state): the refusal is built from
  // the package name and the argument list alone, so the run here, whose stdin is not a terminal, is the TTY run too.
  const faults06: string[] = [];
  const bare = join(work, 'bare-project');
  mkdirSync(join(bare, 'out'), { recursive: true });
  mkdirSync(join(bare, 'other build'), { recursive: true });
  writeFileSync(join(bare, 'package.json'), `${JSON.stringify({ name: 'a-project', private: true, devDependencies: {} }, null, 2)}\n`);
  writeFileSync(join(bare, 'bun.lock'), '{\n  "lockfileVersion": 1,\n  "workspaces": { "": { "name": "a-project" } },\n  "packages": {}\n}\n');
  const bareHolder = reaches(bare);
  if (bareHolder !== null) faults06.push(`${bare} reaches the package through ${bareHolder}/node_modules, so this run cannot be the absent state`);
  const cases06: Array<{ args: string[]; bunx: string }> = [
    { args: ['review', 'out', '--reference', 'reference.mp4', '--animation', 'wave', '--compare', 'other build'], bunx: "open out --reference reference.mp4 --animation wave --compare 'other build'" },
    { args: ['review', 'out', '--animation', "it's"], bunx: "open out --animation 'it'\\''s'" },
    { args: ['review', 'open', 'out', '--reference', 'a clip.mp4'], bunx: "open out --reference 'a clip.mp4'" },
    { args: ['review', 'feedback', 'out'], bunx: 'feedback out' },
  ];
  const tree06 = absentTree(join(work, 'absent06'));
  for (const entry of ['cli.ts', 'cli_core.ts']) {
    for (const c of cases06) {
      const before = { pkg: md5(join(bare, 'package.json')), lock: md5(join(bare, 'bun.lock')), tree: listing(bare) };
      const r = runFrom(bare, entry === 'cli.ts' ? join(ROOT, entry) : join(tree06, entry), c.args);
      const after = { pkg: md5(join(bare, 'package.json')), lock: md5(join(bare, 'bun.lock')), tree: listing(bare) };
      if (r.status !== 2 || r.stdout !== '' || r.stderr !== notInstalled(c.bunx)) faults06.push(`${entry} ${JSON.stringify(c.args)}: ${shown(r)} — stderr ${JSON.stringify(notInstalled(c.bunx))} was required`);
      if (after.pkg !== before.pkg || after.lock !== before.lock) faults06.push(`${entry} ${JSON.stringify(c.args)}: package.json md5 ${before.pkg} → ${after.pkg}, bun.lock md5 ${before.lock} → ${after.lock}; both unchanged were required`);
      if (after.tree !== before.tree) faults06.push(`${entry} ${JSON.stringify(c.args)}: the project's listing changed, ${before.tree} → ${after.tree}`);
    }
  }
  say(
    'RV06_REVIEW_ABSENT_PRINTS_THE_TWO_GUIDANCE_LINES_WITH_THE_FLAGS_RECEIVED_AND_TOUCHES_NOTHING',
    faults06.length === 0,
    probeDetail(
      faults06.length === 0,
      faults06,
      `${cases06.length} command line(s) on each entry in a project holding a package.json and a bun.lock and no @rig-c/review: exit 2, stdout empty, stderr REVIEW_NOT_INSTALLED, \`bun add -d @rig-c/review\` and \`bunx @rig-c/review <what it received>\` shell-quoted word for word; package.json and bun.lock md5 and the project's listing unchanged`,
      (count) => `${count} fault(s):`,
    ),
    "issue #1486 Bars 1–2: the launcher never installs — not with `bun add`, not with a `bunx` fallback, not after a prompt — so the run that finds nothing has to leave the project byte for byte as it was and hand the caller both ways to proceed",
  );

  // --- RV07: a Bun below the package's declared floor is refused by name before the spawn ---------------------
  const faults07: string[] = [];
  const running = String(process.versions.bun);
  const floorProject = (name: string, engines: unknown): string => {
    const dir = join(work, name);
    mkdirSync(dir, { recursive: true });
    stub(dir, 7);
    if (delegate !== undefined) {
      const manifest = join(dir, 'node_modules', ...delegate.package.split('/'), 'package.json');
      writeFileSync(manifest, `${JSON.stringify({ ...(JSON.parse(readFileSync(manifest, 'utf8')) as object), engines }, null, 2)}\n`);
    }
    return dir;
  };
  const floorCases: Array<{ dir: string; status: number; stdout: string; stderr: string }> = [
    { dir: floorProject('floor-high', { bun: '>=99.0.0' }), status: 2, stdout: '', stderr: `rigc review: REVIEW_BUN_TOO_OLD: Bun ${running}, @rig-c/review needs >=99.0.0\n` },
    { dir: floorProject('floor-here', { bun: `>=${running.replace(/-.*$/, '')}` }), status: 7, stdout: '["check"]\n', stderr: '' },
    { dir: floorProject('floor-none', { node: '>=20' }), status: 7, stdout: '["check"]\n', stderr: '' },
    { dir: floorProject('floor-caret', { bun: '^1.3.0' }), status: 2, stdout: '', stderr: `rigc review: REVIEW_BUN_RANGE_UNREAD: @rig-c/review declares engines.bun "^1.3.0", and rigc reads only ">=X.Y.Z" — it did not guess whether Bun ${running} satisfies it\n` },
  ];
  for (const entry of ['cli.ts', 'cli_core.ts']) {
    for (const c of floorCases) {
      const r = runFrom(c.dir, join(ROOT, entry), ['review', 'check']);
      if (r.status !== c.status || r.stdout !== c.stdout || r.stderr !== c.stderr) faults07.push(`${entry} in ${basename(c.dir)}: ${shown(r)} — exit ${c.status}, stdout ${JSON.stringify(c.stdout)}, stderr ${JSON.stringify(c.stderr)} were required`);
    }
  }
  const order: Array<[string, string, boolean]> = [
    ['1.3.0', '>=1.3.0', false],
    ['1.2.9', '>=1.3.0', true],
    ['1.3.0-canary.1', '>=1.3.0', true],
    ['1.10.0', '>=1.9.0', false],
    ['2.0.0', '>=1.99.99', false],
    ['1.2.0', '>= 1.3.0', true],
  ];
  for (const [bun, range, old] of order) {
    const said = bunFloorRefusal('@rig-c/review', { bun: range }, bun);
    if ((said !== null) !== old || (said !== null && said !== `REVIEW_BUN_TOO_OLD: Bun ${bun}, @rig-c/review needs ${range}`)) faults07.push(`Bun ${bun} against ${JSON.stringify(range)}: ${JSON.stringify(said)}, ${old ? 'the refusal' : 'no refusal'} was required`);
  }
  say(
    'RV07_A_BUN_BELOW_THE_PACKAGES_DECLARED_FLOOR_IS_REFUSED_BY_NAME_AND_THE_BIN_NEVER_STARTS',
    faults07.length === 0,
    probeDetail(
      faults07.length === 0,
      faults07,
      `on each entry, stubs declaring engines.bun ">=99.0.0" (refused REVIEW_BUN_TOO_OLD naming Bun ${running}, exit 2, the stub's stdout absent), ">=${running.replace(/-.*$/, '')}" and no bun key (both run, exit 7), "^1.3.0" (refused REVIEW_BUN_RANGE_UNREAD); and ${order.length} orderings read numerically, a pre-release below its release`,
      (count) => `${count} fault(s):`,
    ),
    "issue #1486 Bar 1: review declares its floor in its own manifest, so the launcher reads it there rather than restating it — and a range shape it does not read is refused, not guessed at",
  );

  // --- RV08: review's stdout is rigc's stdout, byte for byte (the URL line) --------------------------------------
  const faults08: string[] = [];
  const urlProject = join(work, 'url-project');
  mkdirSync(join(urlProject, 'out'), { recursive: true });
  stub(urlProject, 0);
  if (delegate !== undefined) {
    writeFileSync(
      join(urlProject, 'node_modules', ...delegate.package.split('/'), 'bin', 'stub.ts'),
      "const argv = process.argv.slice(2);\nprocess.stdout.write(`http://127.0.0.1:4318/instances/${argv.length}/?open=${encodeURIComponent(argv.join(' '))}\\n`);\nprocess.stderr.write('Review started; feedback: rig-review feedback out\\n');\nprocess.exit(argv[0] === 'open' ? 0 : 3);\n",
    );
  }
  const urlBin = delegate === undefined ? '' : join(urlProject, 'node_modules', ...delegate.package.split('/'), 'bin', 'stub.ts');
  const urlCases: Array<{ rigc: string[]; bin: string[] }> = [
    { rigc: ['review', 'out', '--animation', 'wave'], bin: ['open', 'out', '--animation', 'wave'] },
    { rigc: ['review', 'open', 'out'], bin: ['open', 'out'] },
    { rigc: ['review', 'check', 'out'], bin: ['check', 'out'] },
  ];
  for (const c of urlCases) {
    const direct = spawnSync(process.execPath, [urlBin, ...c.bin], { cwd: urlProject });
    for (const entry of ['cli.ts', 'cli_core.ts']) {
      const via = spawnSync(process.execPath, [join(ROOT, entry), ...c.rigc], { cwd: urlProject, env: { ...process.env, NODE_PATH: '' } });
      if (!Buffer.from(via.stdout).equals(Buffer.from(direct.stdout)) || !Buffer.from(via.stderr).equals(Buffer.from(direct.stderr)) || via.status !== direct.status) {
        faults08.push(`${entry} ${JSON.stringify(c.rigc)}: exit ${String(via.status)}, stdout ${JSON.stringify(String(via.stdout))}, stderr ${JSON.stringify(String(via.stderr))}; the bin run as ${JSON.stringify(c.bin)} gave exit ${String(direct.status)}, stdout ${JSON.stringify(String(direct.stdout))}, stderr ${JSON.stringify(String(direct.stderr))}`);
      }
    }
  }
  say(
    'RV08_REVIEWS_STDOUT_STDERR_AND_EXIT_ARE_RIGCS_BYTE_FOR_BYTE',
    faults08.length === 0,
    probeDetail(
      faults08.length === 0,
      faults08,
      `${urlCases.length} command line(s) on each entry beside a stub that prints a loopback URL on stdout and a line on stderr: rigc's three equal to the stub's own, run directly with what rigc hands it, byte for byte`,
      (count) => `${count} fault(s):`,
    ),
    'issue #1486 Bar 2: an agent reads the URL off stdout and gives it to a person, so a launcher line on stdout — an announcement, a trailing newline — breaks the one thing the command is for',
  );

  // --- RV09: a bare target is `open <dir>`; every one of review's own first words passes through ------------------
  const faults09: string[] = [];
  mkdirSync(join(project, 'out'), { recursive: true });
  mkdirSync(join(project, 'a build'), { recursive: true });
  const cases09: Array<{ args: string[]; argv: string[] }> = [
    { args: ['out'], argv: ['open', 'out'] },
    { args: ['out', '--reference', 'reference.mp4', '--animation', 'wave', '--compare', 'a build'], argv: ['open', 'out', '--reference', 'reference.mp4', '--animation', 'wave', '--compare', 'a build'] },
    { args: ['a build', '--animation', 'wave'], argv: ['open', 'a build', '--animation', 'wave'] },
    ...['open', 'check', 'feedback', 'control', 'strip', 'compare'].map((word) => ({ args: [word, 'out'], argv: [word, 'out'] })),
    { args: ['-h'], argv: ['-h'] },
    { args: ['--', 'out'], argv: ['--', 'out'] },
  ];
  for (const entry of ['cli.ts', 'cli_core.ts']) {
    for (const c of cases09) {
      const r = runFrom(project, join(ROOT, entry), ['review', ...c.args]);
      if (r.status !== 7 || r.stdout !== `${JSON.stringify(c.argv)}\n` || r.stderr !== '') faults09.push(`${entry} review ${JSON.stringify(c.args)}: ${shown(r)} — the stub handed ${JSON.stringify(c.argv)}, exit 7, stderr empty were required`);
    }
  }
  say(
    'RV09_A_BARE_TARGET_IS_HANDED_OVER_AS_OPEN_AND_REVIEWS_OWN_FIRST_WORDS_PASS_THROUGH',
    faults09.length === 0,
    probeDetail(
      faults09.length === 0,
      faults09,
      `${cases09.length} command line(s) on each entry beside the stub: \`review <dir> …\` reaches it as \`open <dir> …\` with --reference/--animation/--compare 1:1 and nothing added (no --reference without one given, nothing announced); open, check, feedback, control, strip, compare, -h and -- unchanged`,
      (count) => `${count} fault(s):`,
    ),
    "issue #1486 Bar 3's two halves the tree can answer: a given --reference is the one handed over, and none is added when none is given — and rig-review's first words, read off its own dispatch, are not mistaken for a target",
  );

  // --- RV10: a bare target that is not a directory is refused by name, before the package is looked for ----------
  const faults10: string[] = [];
  writeFileSync(join(project, 'a-file.json'), '{}\n');
  writeFileSync(join(bare, 'a-file.json'), '{}\n');
  for (const entry of ['cli.ts', 'cli_core.ts']) {
    for (const [cwd, where] of [[project, 'beside the stub'], [bare, 'with the package absent']] as const) {
      for (const [target, why] of [['nowhere-here', 'nothing is there'], ['a-file.json', 'it is not a directory']] as const) {
        const r = runFrom(cwd, join(ROOT, entry), ['review', target, '--animation', 'wave']);
        const want = `rigc review: REVIEW_OUTPUT_MISSING ${target}: ${why} — `;
        if (r.status !== 2 || r.stdout !== '' || !r.stderr.startsWith(want) || r.stderr.split('\n').length !== 2) faults10.push(`${entry} ${where}, review ${target}: ${shown(r)} — exit 2, stdout empty and the one line starting ${JSON.stringify(want)} were required`);
      }
    }
  }
  say(
    'RV10_A_BARE_TARGET_THAT_IS_NOT_A_DIRECTORY_IS_REFUSED_REVIEW_OUTPUT_MISSING',
    faults10.length === 0,
    probeDetail(
      faults10.length === 0,
      faults10,
      'on each entry, beside the stub and with the package absent, a target with nothing at it and a target that is a file: exit 2, stdout empty, one line REVIEW_OUTPUT_MISSING <path> with the reason, the stub never started',
      (count) => `${count} fault(s):`,
    ),
    'issue #1486 Bar 4: the bin would refuse it too, in its own words and after a start; refused here, by name, the guidance lines never point a caller at nothing',
  );

  // No RV11: a `--reference` filled from a build's record is not built — no build rigc writes records the clip
  // it was retargeted from — and a control that could only ever SKIP would read as a gate kept. RV09 holds the
  // two halves that exist (a given --reference wins; none given, none added and nothing announced).
  rmSync(work, { recursive: true, force: true });
}

export { runCliSuite };
