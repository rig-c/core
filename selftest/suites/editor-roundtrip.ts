import { ROOT } from '../support/root.ts';
import { spawnSync } from 'node:child_process';
import {
  mkdirSync,
  writeFileSync,
  mkdtempSync,
  existsSync,
  readFileSync,
  copyFileSync,
  readdirSync,
  rmSync,
} from 'node:fs';
import { join, dirname } from 'node:path';
import { reportCase, probeDetail } from '../support/report.ts';
import { harnessTemp } from '../support/harness-temp.ts';
import { writeStubEditor } from '../support/stub-editor.ts';
import { shapeDiff, shapeOf, skinsDeclaredBy, skinBlocks, diffSummaryLines, EDITOR_DEFAULTS } from '../../tools/editor_roundtrip.ts';
import { writeProbePng } from '../support/probe-rig.ts';
import { STATIC_MOTION } from '../support/static-motion.ts';
import { runCli } from '../support/run-cli.ts';
import {
  type DiffReport,
  diffSkeletons,
  diffLines,
  movedMeasures,
  movedAgnosticMeasures,
  movedReportedMeasures,
} from '../../src/diff.ts';
import { floorProbes } from '../support/floor-probes.ts';
import { editorNamesInOrder } from '../../src/compile.ts';
import { type RGBA, Plate } from '../../tools/plate.ts';

// ---------------------------------------------------------------------------
// the editor round trip's refusals — issue #410
// ---------------------------------------------------------------------------
//
// `tools/editor_roundtrip.ts` needs a LICENSED Spine editor and CI has none, so
// what is gated here is not the round trip — it is what the tool does when the
// editor is wrong. That is the whole half of the file a machine with no editor
// can answer for, and it was the unexercised half: the no-editor branch had
// never executed anywhere until 2026-09-05, because the tool was written on the
// machine that has the editor.
//
// ⛔ Nothing here needs an editor. Every case points the tool at a STUB written
// into a temp directory, so the question is whether the refusal fires and what
// it says, never whether any editor works. A control that needed an editor would
// report SKIP forever, which this file treats as worse than useless.
//
// ⭐ ERT05 is the load-bearing one and it is the only case that must NOT be
// refused. `--editor` exists precisely so a licensed editor at a nonstandard
// path can be used; a detector that refused on a hunch would lock out the one
// caller the flag was built for, and a suite made only of refusals would pass a
// tool that refuses everything.
//
// ⚠️ ERT02 and ERT03 also assert that the stub was never RUN. Running the trial
// is the hazard — `--version` on the 4.3.06 macOS trial printed its banner and
// then did not return, measured at a 20 s bound on 2026-09-05 — so "refused" and
// "refused before starting a process" are different claims and only the second
// one is worth anything.
// ---------------------------------------------------------------------------

/** Run `bun tools/editor_roundtrip.ts <args>` as a real subprocess, from the repository root. */
function runRoundtrip(args: string[]): { status: number | null; stdout: string; stderr: string } {
  const result = spawnSync(process.execPath, ['tools/editor_roundtrip.ts', ...args], {
    cwd: ROOT,
    encoding: 'utf8',
  });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

/**
 * The lines one `## …` step of the report printed, its heading excluded.
 *
 * Read off the report by SECTION rather than by searching the whole of stdout,
 * because "the words reached the report" and "they were attached to the step
 * that went wrong" are two claims and only the second one is worth anything: the
 * `--version` banner is already echoed at the top of every run, so a check that
 * merely found a string somewhere would pass on a tool that printed nothing new
 * at all.
 */
function reportBlock(stdout: string, heading: string): string[] {
  const lines = stdout.split('\n');
  const from = lines.findIndex((l) => l.startsWith(heading));
  if (from < 0) return [];
  const block: string[] = [];
  for (let i = from + 1; i < lines.length && !lines[i].startsWith('## '); i++) block.push(lines[i]);
  return block;
}

/**
 * The lines the tool quoted from a CHILD — the editor in steps 1-2, `rigc
 * render` and `rigc check` in step 5 (issue #621) — under the step heading they
 * were printed beneath.
 */
function quotedChildOutput(stdout: string, heading: string): string[] {
  return reportBlock(stdout, heading)
    .filter((l) => l.startsWith('    | '))
    .map((l) => l.slice(6));
}

/** An XML `Info.plist` declaring one `CFBundleName`, the way a real .app carries it. */
function writeBundlePlist(bundleDir: string, name: string): void {
  mkdirSync(join(bundleDir, 'Contents'), { recursive: true });
  writeFileSync(
    join(bundleDir, 'Contents', 'Info.plist'),
    '<?xml version="1.0" encoding="UTF-8"?>\n<plist version="1.0">\n<dict>\n' +
      `\t<key>CFBundleName</key>\n\t<string>${name}</string>\n</dict>\n</plist>\n`,
  );
}

function runEditorRoundtripSuite(): number {
  console.log('\n── editor_roundtrip refusals (subprocess: bun tools/editor_roundtrip.ts …) ──');
  let bad = 0;
  const say = (name: string, ok: boolean, detail: string, why: string): void => {
    bad += reportCase(name, ok, detail, why);
  };

  const root = mkdtempSync(join(harnessTemp(), 'rigc-ert-'));
  // A build directory is only a precondition here: the tool reads skeleton.json
  // and the atlas before it looks at the editor at all (the atlas since issue
  // #1107), and every case below stops long before anything else reads them.
  // The atlas's bytes are never parsed as one; the tool lists its page names and
  // copies it, and this one names a plain page so that read passes.
  const build = join(root, 'build');
  mkdirSync(build, { recursive: true });
  writeFileSync(join(build, 'skeleton.json'), '{}\n');
  writeFileSync(join(build, 'skeleton.atlas'), 'skeleton.png\nsize: 64, 64\n');
  const invoke = (editor: string): { status: number | null; stdout: string; stderr: string } =>
    runRoundtrip(['--build', build, '--out', join(root, 'out'), '--editor', editor]);

  // --- ERT01: no editor at all ----------------------------------------------
  // An explicit missing path, not the platform default: on the machine that HAS
  // the editor the default exists, and this case would quietly turn into a real
  // round trip.
  {
    const missing = join(root, 'nowhere', 'Spine');
    const { status, stderr } = invoke(missing);
    say(
      'ERT01_NO_EDITOR_IS_REFUSED_BY_THE_PATH_IT_LOOKED_AT',
      status === 1 && stderr.includes(`Spine editor not found at ${missing}`),
      `exit=${String(status)} stderr=${JSON.stringify(stderr.trim().split('\n')[0].slice(0, 160))}`,
      'the branch that says "there is no editor here" is the one branch of this tool that a machine with no ' +
        'editor can execute, and until issue #410 nothing had ever executed it',
    );
  }

  // --- ERT02: the trial by the names on disk ---------------------------------
  // The exact shape measured on this machine: bundle `SpineTrial.app`, executable
  // `Spine Trial`, and the bundle declaring itself. All three signals have to
  // appear in the refusal, so a regression in any one of them is red here.
  {
    const bundle = join(root, 'Applications', 'SpineTrial.app');
    const editor = join(bundle, 'Contents', 'MacOS', 'Spine Trial');
    const ran = join(root, 'ert02-ran');
    writeStubEditor(editor, ran, ['Spine Launcher 4.3.06 Trial (macOS Apple Silicon)']);
    writeBundlePlist(bundle, 'Spine Trial');
    const { status, stderr } = invoke(editor);
    const names = [
      'its executable is named "Spine Trial"',
      'it sits inside the bundle "SpineTrial.app"',
      'its bundle\'s Info.plist declares CFBundleName "Spine Trial"',
    ];
    say(
      'ERT02_A_TRIAL_ON_DISK_IS_REFUSED_BY_NAME_WITHOUT_BEING_RUN',
      status === 1 &&
        stderr.includes('is the Spine TRIAL, not a licensed editor') &&
        names.every((n) => stderr.includes(n)) &&
        !existsSync(ran),
      `exit=${String(status)} signals named ${names.filter((n) => stderr.includes(n)).length}/3, ` +
        `the stub was ${existsSync(ran) ? 'RUN' : 'never run'}`,
      'the refusal used to say "pass --editor <path>" on a machine whose only Spine is the trial — which cannot ' +
        'export animation data, and whose CLI has been measured opening a window and never returning',
    );
  }

  // --- ERT03: the trial by its bundle's own declaration ----------------------
  // Nothing in this path reads "trial": the bundle is `Spine.app` and the
  // executable is `Spine`. Only the Info.plist knows, which is what makes this
  // the control for that signal rather than for the two path signals.
  {
    const bundle = join(root, 'Renamed', 'Spine.app');
    const editor = join(bundle, 'Contents', 'MacOS', 'Spine');
    const ran = join(root, 'ert03-ran');
    writeStubEditor(editor, ran, ['Spine Launcher 4.3.06 (macOS Apple Silicon)']);
    writeBundlePlist(bundle, 'Spine Trial');
    const { status, stderr } = invoke(editor);
    say(
      'ERT03_A_RENAMED_TRIAL_BUNDLE_IS_STILL_REFUSED_BY_WHAT_IT_DECLARES',
      status === 1 &&
        stderr.includes('is the Spine TRIAL, not a licensed editor') &&
        stderr.includes('its bundle\'s Info.plist declares CFBundleName "Spine Trial"') &&
        !existsSync(ran),
      `exit=${String(status)} stderr names the plist = ${stderr.includes('CFBundleName "Spine Trial"')}, ` +
        `the stub was ${existsSync(ran) ? 'RUN' : 'never run'}`,
      'a bundle can be renamed and a copied executable can be renamed with it; what the application says it is ' +
        'cannot be, and reading it costs no process',
    );
  }

  // --- ERT04: the trial by its own banner ------------------------------------
  // No `.app` and no "trial" anywhere in the path, so both path signals are
  // silent and only the binary's own words are left. This is the signal that has
  // to carry a platform whose trial layout this repository has never seen.
  {
    const editor = join(root, 'editors', 'spine-4.3', 'Spine');
    const ran = join(root, 'ert04-ran');
    writeStubEditor(editor, ran, [
      'Spine Launcher 4.3.06 Trial (macOS Apple Silicon)',
      'Esoteric Software LLC (C) 2013-2026 | http://esotericsoftware.com',
    ]);
    const { status, stderr } = invoke(editor);
    say(
      'ERT04_A_TRIAL_THAT_ONLY_ITS_BANNER_NAMES_IS_STILL_REFUSED',
      status === 1 &&
        stderr.includes('is the Spine TRIAL, not a licensed editor') &&
        stderr.includes('it introduces itself as "Spine Launcher 4.3.06 Trial (macOS Apple Silicon)"') &&
        existsSync(ran),
      `exit=${String(status)} stderr quotes the banner = ` +
        `${stderr.includes('introduces itself as "Spine Launcher 4.3.06 Trial')}, the stub ran = ${existsSync(ran)}`,
      'the banner is the one signal measured from the trial itself rather than off a path — 2026-09-05, ' +
        '`Spine Launcher 4.3.06 Trial (macOS Apple Silicon)` — and it is all a platform whose trial path nobody ' +
        'here has seen would have',
    );
  }

  // --- ERT05: the ambiguous case, which must NOT be refused ------------------
  // ⭐ The load-bearing control. A licensed editor at a path nobody standardised:
  // an ordinary `Spine.app` bundle declaring `Spine`, an ordinary banner. Every
  // signal must stay silent, the tool must go on to actually run it, and the
  // refusal it eventually gives must be the real one — "you wrote no project" —
  // and not a guess about what kind of editor this is.
  {
    const bundle = join(root, 'Applications-alt', 'Spine.app');
    const editor = join(bundle, 'Contents', 'MacOS', 'Spine');
    const ran = join(root, 'ert05-ran');
    writeStubEditor(editor, ran, ['Spine Launcher 4.3.06 (macOS Apple Silicon)']);
    writeBundlePlist(bundle, 'Spine');
    const { status, stderr } = invoke(editor);
    say(
      'ERT05_AN_EDITOR_AT_AN_UNFAMILIAR_PATH_IS_NOT_REFUSED_ON_A_HUNCH',
      status === 1 &&
        !stderr.includes('TRIAL') &&
        existsSync(ran) &&
        stderr.includes('the editor wrote no project file; the import did not happen'),
      `exit=${String(status)} said TRIAL = ${stderr.includes('TRIAL')}, the stub ran = ${existsSync(ran)}, ` +
        `stderr=${JSON.stringify(stderr.trim().split('\n').pop()?.slice(0, 120) ?? '')}`,
      'rigc does not have the authority to guess its input away, and `--editor` exists for exactly the caller a ' +
        'false refusal here would lock out. A suite of nothing but refusals would pass a tool that refuses ' +
        'everything',
    );
  }

  // --- ERT06: the clause both refusals were missing --------------------------
  // Issue #410's second half, and it is one clause: `--exported` is the thing a
  // reader of either refusal CAN still run, and neither refusal said so.
  {
    const missing = invoke(join(root, 'nowhere', 'Spine')).stderr;
    const trial = invoke(join(root, 'Applications', 'SpineTrial.app', 'Contents', 'MacOS', 'Spine Trial')).stderr;
    const mentions = (s: string): boolean => s.includes('--exported <file> measures an export the editor ALREADY made');
    say(
      'ERT06_BOTH_REFUSALS_POINT_AT_THE_HALF_THAT_NEEDS_NO_EDITOR',
      mentions(missing) && mentions(trial),
      `no-editor names --exported = ${mentions(missing)}, trial names --exported = ${mentions(trial)}`,
      "`--exported`'s own usage text says it exists so the measuring half can run on a machine with no editor — " +
        'and the two messages printed in exactly that situation were the two that never mentioned it',
    );
  }

  // --- ERT07-09: the editor's own words, on the step that went wrong ---------
  // 🚨 Issue #541. The editor refused a four-skin import and named the cause —
  // `Multiple attachments have the same name: patch patch` — and this tool
  // printed `exit=1` and its own refusal and threw both streams away. The card
  // was filed as "the editor prints nothing that names a cause", and a day went
  // into bisecting the emitted file to rediscover a sentence the editor had
  // already said. A repository whose doctrine is *convert silence into a named
  // failure* had manufactured the silence.
  //
  // ⭐ All three cases use a stub, so none of them needs an editor. What they
  // separate is the three ways this can be got wrong: not printing it, printing
  // it where the reader is not looking, and printing it for a step that was fine.
  //
  // 🔒 Since issue #1082 the loud stub prints the SHAPE a licensed editor was
  // measured printing on a failing import (2026-10-02): the launcher's three
  // lines, `Starting: Spine …`, the editor's version, ONE `Licensed to: <name>
  // <<e-mail>>` line, and then the failure. Placeholder values throughout. The
  // licence line is the one line the quotation withholds, so ERT07 asserts the
  // quotation is every OTHER line in order — the half that keeps a filter from
  // eating the error lines that follow the licence line.
  const failPrefix = [
    'Spine Launcher 4.3.98 (macOS Apple Silicon)',
    'Esoteric Software LLC (C) 2013-2026 | http://esotericsoftware.com',
    'Mac OS X aarch64 99.9.9',
    'Starting: Spine 4.3.99 Professional',
    'Spine 4.3.99 Professional',
  ];
  const licensee = 'Placeholder Licensee';
  const licenseeMail = 'licensee@example.invalid';
  const licenceLine = `Licensed to: ${licensee} <${licenseeMail}>`;
  const importNote = 'Project import: skeleton.json into build';
  const withheldNote = (n: number): string =>
    `    ~ ${n} line(s) withheld here: the editor's licence block names the licence holder (issue #1082)`;
  const logOf = (dir: string): string =>
    existsSync(join(dir, 'roundtrip.log')) ? readFileSync(join(dir, 'roundtrip.log'), 'utf8') : '';
  {
    const marker = 'ERROR: Unable to import skeleton. Multiple attachments have the same name: patch patch';
    const onStderr = '[error] Error reading skeleton: skins';
    const bundle = join(root, 'Loud', 'Spine.app');
    const editor = join(bundle, 'Contents', 'MacOS', 'Spine');
    writeStubEditor(editor, join(root, 'ert07-ran'), [...failPrefix, licenceLine, importNote], [
      `echo '${marker}'`,
      `echo '${onStderr}' >&2`,
    ]);
    writeBundlePlist(bundle, 'Spine');
    const out = join(root, 'out-loud');
    const loud = runRoundtrip(['--build', build, '--out', out, '--editor', editor]);
    const quoted = quotedChildOutput(loud.stdout, '## 1 import');
    const logged = logOf(out);
    const expected = [...failPrefix, importNote, marker, onStderr];
    const inOrder = JSON.stringify(quoted) === JSON.stringify(expected);
    say(
      'ERT07_A_FAILED_STEP_QUOTES_THE_EDITOR_UNDER_THAT_STEP_AND_KEEPS_THE_REFUSAL',
      inOrder &&
        loud.status === 1 &&
        loud.stderr.includes('the editor wrote no project file; the import did not happen') &&
        logged.includes(marker) &&
        logged.includes(onStderr) &&
        logged.includes(importNote),
      `exit=${String(loud.status)}, ${quoted.length} line(s) quoted under "## 1 import", every line but the ` +
        `licence line and in order = ${inOrder}` +
        `${inOrder ? '' : ` (missing ${JSON.stringify(expected.filter((l) => !quoted.includes(l)))}, extra ${JSON.stringify(quoted.filter((l) => !expected.includes(l)))})`}, ` +
        `refusal unchanged = ${loud.stderr.includes('the editor wrote no project file')}, ` +
        `in roundtrip.log = ${logged.includes(marker) && logged.includes(onStderr) && logged.includes(importNote)}`,
      'the refusal was correct and discarding the reason was not, so this asserts BOTH — and it asserts the log, ' +
        "because #541's card cites roundtrip.log as where to read the editor's output and a refusing run used to " +
        'write none at all; and since #1082 it asserts the lines straight after the licence line, which on the ' +
        'measured editor are the failure itself',
    );

    // ERT78 — the licence line reaches nothing the run writes, on a failing
    // import (the run above) and on a failing export (a stub that writes the
    // project on the import call and prints the measured shape on the export
    // call), and its place in the quotation is stated rather than silent.
    const exportBundle = join(root, 'LoudExport', 'Spine.app');
    const exportEditor = join(exportBundle, 'Contents', 'MacOS', 'Spine');
    writeStubEditor(exportEditor, join(root, 'ert78-ran'), [], [
      'if [ "$1" = "--version" ]; then exit 0; fi',
      'if [ "$5" = "-r" ]; then : > "$4"; exit 0; fi',
      ...[...failPrefix, licenceLine, 'ERROR: Unable to export.'].map((l) => `echo '${l}'`),
    ]);
    writeBundlePlist(exportBundle, 'Spine');
    const exportOut = join(root, 'out-loud-export');
    const loudExport = runRoundtrip(['--build', build, '--out', exportOut, '--editor', exportEditor]);
    const traces = (r: { stdout: string; stderr: string }, log: string): string[] =>
      [licensee, licenseeMail, 'Licensed to'].filter((t) => `${r.stdout}\n${r.stderr}\n${log}`.includes(t));
    const importTraces = traces(loud, logged);
    const exportTraces = traces(loudExport, logOf(exportOut));
    const notedImport = reportBlock(loud.stdout, '## 1 import').includes(withheldNote(1));
    const notedExport = reportBlock(loudExport.stdout, '## 2 export').includes(withheldNote(1));
    const exportQuoted = quotedChildOutput(loudExport.stdout, '## 2 export');
    say(
      'ERT78_THE_LICENCE_LINE_OF_A_FAILED_IMPORT_OR_EXPORT_REACHES_NO_REPORT_REFUSAL_OR_LOG_AND_ITS_PLACE_IS_NAMED',
      importTraces.length === 0 &&
        exportTraces.length === 0 &&
        notedImport &&
        notedExport &&
        exportQuoted.includes('ERROR: Unable to export.') &&
        loudExport.stderr.includes('the editor wrote no json'),
      `licence traces in stdout, stderr or roundtrip.log: import ${JSON.stringify(importTraces)}, export ` +
        `${JSON.stringify(exportTraces)}; the withheld line is named under "## 1 import" = ${notedImport}, under ` +
        `"## 2 export" = ${notedExport}; the export's error quoted = ${exportQuoted.includes('ERROR: Unable to export.')}, ` +
        `exit=${String(loudExport.status)}`,
      'a failing import or export on the licensed editor prints `Licensed to: <name> <<e-mail>>` before its error ' +
        '(measured 2026-10-02), and the quotation ERT07 requires is what carried it into the log people paste — ' +
        'withholding it silently would make the quotation read as an editor that said less',
    );

    // ERT79 — the other measured shape of the block, `--version`'s (#1077):
    // a bare header, the name, the e-mail. On a failing step it is the three
    // lines that are withheld, and the line after them is quoted.
    const bareBundle = join(root, 'LoudBare', 'Spine.app');
    const bareEditor = join(bareBundle, 'Contents', 'MacOS', 'Spine');
    writeStubEditor(bareEditor, join(root, 'ert79-ran'), [...failPrefix, 'Licensed to:', licensee, licenseeMail, marker]);
    writeBundlePlist(bareBundle, 'Spine');
    const bareOut = join(root, 'out-loud-bare');
    const bare = runRoundtrip(['--build', build, '--out', bareOut, '--editor', bareEditor]);
    const bareQuoted = quotedChildOutput(bare.stdout, '## 1 import');
    const bareTraces = traces(bare, logOf(bareOut));
    const bareExpected = [...failPrefix, marker];
    say(
      'ERT79_A_BARE_LICENCE_HEADER_FOLLOWED_BY_A_NAME_AND_AN_E_MAIL_IS_WITHHELD_AS_THREE_LINES',
      bareTraces.length === 0 &&
        JSON.stringify(bareQuoted) === JSON.stringify(bareExpected) &&
        reportBlock(bare.stdout, '## 1 import').includes(withheldNote(3)),
      `licence traces: ${JSON.stringify(bareTraces)}; quoted ${JSON.stringify(bareQuoted.slice(failPrefix.length))} ` +
        `after the launcher and version lines; "3 line(s) withheld" named = ` +
        `${reportBlock(bare.stdout, '## 1 import').includes(withheldNote(3))}`,
      "`--version` prints the block on three lines (#1077), and a rule that knew only the failure's one-line form " +
        'would withhold the header and quote the name and the e-mail under it',
    );

    // ERT80 — the bound. A bare header whose second following line is not an
    // e-mail is not the measured three-line block, so only the header goes and
    // the two lines after it are the editor's and are quoted. "The header and
    // the two lines after it", applied blindly, is this case's failure.
    const boundBundle = join(root, 'LoudBound', 'Spine.app');
    const boundEditor = join(boundBundle, 'Contents', 'MacOS', 'Spine');
    writeStubEditor(boundEditor, join(root, 'ert80-ran'), [...failPrefix, 'Licensed to:', importNote, marker]);
    writeBundlePlist(boundBundle, 'Spine');
    const bound = runRoundtrip(['--build', build, '--out', join(root, 'out-loud-bound'), '--editor', boundEditor]);
    const boundQuoted = quotedChildOutput(bound.stdout, '## 1 import');
    const boundExpected = [...failPrefix, importNote, marker];
    say(
      'ERT80_A_BARE_LICENCE_HEADER_WITHHOLDS_NO_LINE_AFTER_IT_THAT_IS_NOT_THE_MEASURED_NAME_AND_E_MAIL',
      JSON.stringify(boundQuoted) === JSON.stringify(boundExpected) &&
        reportBlock(bound.stdout, '## 1 import').includes(withheldNote(1)),
      `quoted ${JSON.stringify(boundQuoted.slice(failPrefix.length))} after the launcher and version lines ` +
        `(required ${JSON.stringify(boundExpected.slice(failPrefix.length))}); "1 line(s) withheld" named = ` +
        `${reportBlock(bound.stdout, '## 1 import').includes(withheldNote(1))}`,
      'on the measured editor the lines straight after the licence line are the error, so a filter bounded by ' +
        'position rather than by what the lines are drops the one sentence the quotation exists for (#541)',
    );

    // ERT08 — the silent editor. A step that goes wrong while the editor says
    // nothing has to SAY that, because "nothing printed" and "the harness threw
    // it away" look identical from the outside, and the second is the defect.
    const quietBundle = join(root, 'Quiet', 'Spine.app');
    const quiet = join(quietBundle, 'Contents', 'MacOS', 'Spine');
    writeStubEditor(quiet, join(root, 'ert08-ran'), []);
    writeBundlePlist(quietBundle, 'Spine');
    const hush = runRoundtrip(['--build', build, '--out', join(root, 'out-quiet'), '--editor', quiet]);
    say(
      'ERT08_A_FAILED_STEP_ON_A_SILENT_EDITOR_SAYS_SO_RATHER_THAN_PRINTING_NOTHING',
      hush.status === 1 &&
        hush.stdout.includes('the editor printed nothing on stdout or stderr') &&
        quotedChildOutput(hush.stdout, '## 1 import').length === 0,
      `exit=${String(hush.status)}, named the silence = ` +
        `${hush.stdout.includes('the editor printed nothing on stdout or stderr')}, ` +
        `${quotedChildOutput(hush.stdout, '## 1 import').length} line(s) quoted`,
      'an unstated silence is what the tool already did, and it is indistinguishable from the bug — this is the ' +
        'one case where printing nothing would be the wrong answer even though there is nothing to print',
    );

    // ERT09 — ⭐ the two-sided half, on ONE run. The stub writes the project on
    // the import call (which carries `-r`) and nothing on the export call, so
    // step 1 succeeds and step 2 does not. A tool that quoted the editor
    // unconditionally would pass ERT07 and fail here.
    const halfBundle = join(root, 'Half', 'Spine.app');
    const half = join(halfBundle, 'Contents', 'MacOS', 'Spine');
    writeStubEditor(half, join(root, 'ert09-ran'), ['Spine Launcher 4.3.06 (macOS Apple Silicon)'], [
      `echo '${marker}'`,
      'if [ "$5" = "-r" ]; then : > "$4"; fi',
    ]);
    writeBundlePlist(halfBundle, 'Spine');
    const halfRun = runRoundtrip(['--build', build, '--out', join(root, 'out-half'), '--editor', half]);
    const underImport = quotedChildOutput(halfRun.stdout, '## 1 import');
    const underExport = quotedChildOutput(halfRun.stdout, '## 2 export');
    say(
      'ERT09_A_STEP_THAT_DID_WHAT_IT_WAS_FOR_QUOTES_NOTHING_AND_THE_ONE_AFTER_IT_DOES',
      halfRun.status === 1 &&
        underImport.length === 0 &&
        underExport.includes(marker) &&
        halfRun.stderr.includes('the editor wrote no json'),
      `exit=${String(halfRun.status)}, quoted under import = ${underImport.length}, under export = ` +
        `${underExport.length} (names the editor's line = ${underExport.includes(marker)}), ` +
        `refusal = ${JSON.stringify(halfRun.stderr.trim().split('\n').pop()?.slice(0, 80) ?? '')}`,
      'the same stub prints the same line on every call, so a report that quoted it under both headings would be ' +
        'attaching it to a step that worked — which is how a reader learns to skip the quotation',
    );
  }

  // --- ERT75-77: what step 0 keeps of `--version` — issue #1077 ---------------
  // 🚨 Step 0 printed the last three lines of the editor's `--version`. On the
  // licensed 4.3 editor measured 2026-10-02 those are the licensee's name, the
  // licensee's e-mail and `Complete.`; the version is four lines above them, on
  // the line that starts `Spine <x.y.z>`. A round-trip log is the file that gets
  // pasted into a PR body, so the tool keeps that one line and nothing else.
  //
  // ⭐ The stubs print the measured SHAPE, nine lines in that order, with
  // placeholder values no person has. They print it only on `--version`, so the
  // import that follows fails silently and nothing the stub said can reach the
  // report by the step-1 quotation route (ERT07) — whatever ERT76 finds, step 0
  // put there.
  {
    const placeholderName = 'Placeholder Licensee';
    const placeholderMail = 'licensee@example.invalid';
    const versionLine = 'Spine 4.3.99 Professional';
    const licensedShape = (withVersion: boolean): string[] => [
      'Spine Launcher 4.3.98 (macOS Apple Silicon)',
      'Esoteric Software LLC (C) 2013-2026 | http://esotericsoftware.com',
      'Mac OS X aarch64 99.9.9',
      ...(withVersion ? [`Starting: ${versionLine}`, versionLine] : ['Starting: the editor']),
      'Licensed to:',
      placeholderName,
      placeholderMail,
      'Complete.',
    ];
    const stub = (dir: string, withVersion: boolean): string => {
      const bundle = join(root, dir, 'Spine.app');
      const editor = join(bundle, 'Contents', 'MacOS', 'Spine');
      writeStubEditor(editor, join(root, `${dir}-ran`), [], [
        'if [ "$1" = "--version" ]; then',
        ...licensedShape(withVersion).map((l) => `echo '${l}'`),
        'fi',
      ]);
      writeBundlePlist(bundle, 'Spine');
      return editor;
    };
    const trip = (dir: string, withVersion: boolean): { status: number | null; stdout: string; stderr: string; log: string; step0: string[] } => {
      const out = join(root, `out-${dir}`);
      const ran = runRoundtrip(['--build', build, '--out', out, '--editor', stub(dir, withVersion)]);
      const logFile = join(out, 'roundtrip.log');
      const log = existsSync(logFile) ? readFileSync(logFile, 'utf8') : '';
      return { ...ran, log, step0: reportBlock(ran.stdout, '## 0 versions').map((l) => l.trim()) };
    };
    const licensed = trip('Licensed', true);
    const logStep0 = reportBlock(licensed.log, '## 0 versions').map((l) => l.trim());

    say(
      'ERT75_STEP_0_PRINTS_THE_EDITORS_OWN_VERSION_LINE_IN_THE_REPORT_AND_THE_LOG',
      licensed.step0.includes(versionLine) && logStep0.includes(versionLine),
      `report step 0 carries "${versionLine}" = ${licensed.step0.includes(versionLine)}, ` +
        `roundtrip.log step 0 = ${logStep0.includes(versionLine)}; step 0 printed ${JSON.stringify(licensed.step0.slice(2))}`,
      'the version is what step 0 exists to record, and on the measured editor it is the fifth of nine lines — the ' +
        'tail the tool used to print has none',
    );

    // Every line of the shape that is not the version line, anywhere the run
    // wrote: stdout, stderr and the log. Not just the licensee's two — the
    // launcher banner carries a version too, and printing it would be the tool
    // choosing a line by something other than the rule.
    const others = licensedShape(true).filter((l) => l !== versionLine);
    const leaked = (text: string): string[] => others.filter((l) => text.includes(l));
    const leakedAnywhere = [...new Set([...leaked(licensed.stdout), ...leaked(licensed.stderr), ...leaked(licensed.log)])];
    say(
      'ERT76_NO_OTHER_LINE_OF_VERSION_OUTPUT_REACHES_THE_REPORT_THE_REFUSAL_OR_THE_LOG',
      leakedAnywhere.length === 0 && licensed.step0.includes(versionLine) && licensed.log !== '',
      `lines of --version other than the version found in stdout, stderr or roundtrip.log: ` +
        `${leakedAnywhere.length === 0 ? 'none' : JSON.stringify(leakedAnywhere)}; the log was written = ${licensed.log !== ''}`,
      'the lines after the version are the licensee\'s name and e-mail, and a round-trip log is pasted into PR ' +
        'bodies and cards — issue #1040 had to redact one by hand',
    );

    const versionless = trip('Versionless', false);
    const named = 'editor version: not found in --version output';
    const versionlessLeaks = licensedShape(false).filter((l) =>
      `${versionless.stdout}\n${versionless.stderr}\n${versionless.log}`.includes(l),
    );
    say(
      'ERT77_A_VERSION_OUTPUT_WITH_NO_VERSION_LINE_SAYS_SO_BY_NAME_AND_PRINTS_NO_TAIL',
      versionless.step0.includes(named) &&
        versionlessLeaks.length === 0 &&
        versionless.status === 1 &&
        versionless.stderr.includes('the editor wrote no project file; the import did not happen'),
      `step 0 names the absence = ${versionless.step0.includes(named)}, lines of --version printed: ` +
        `${versionlessLeaks.length === 0 ? 'none' : JSON.stringify(versionlessLeaks)}, exit=${String(versionless.status)}, ` +
        `went on to the import = ${versionless.stderr.includes('the editor wrote no project file')}`,
      'the launcher banner carries a version and is not the editor\'s, so with no `Spine <x.y.z>` line the honest ' +
        'report is the absence, named — a fallback to the tail would print the licensee exactly when the rule found ' +
        'nothing; and an absent version is not a refusal, so the run goes on',
    );
  }

  // --- ERT10-11: step 6 can see a constraint at all — issue #561 -------------
  //
  // 🚨 `shapeOf` counted constraints out of the 4.1-era top-level arrays
  // (`d.ik`, `d.transform`, `d.path`, `d.physics`), and 4.3 puts every
  // constraint in ONE `constraints[]` array keyed by `type` — which is `A01`'s
  // subject and the first thing `src/types.ts` says. So those four rows read
  // `0 -> 0` on every trip the tool has ever run, and if the editor had dropped
  // a constraint whole the line a reader looks at first would have said
  // *"nothing at this resolution"*.
  //
  // ⭐ These two are the only `ERT` cases that do not spawn the tool, because
  // step 6 is a pure function of two skeleton files: it needs no editor AND no
  // rigc subcommand. Reaching it through a real run would mean driving `validate`,
  // `diff`, two `render`s and `check` first — paying for a round trip to test
  // arithmetic.
  //
  // 🔒 ERT11 is the negative one and it is the case that makes ERT10 worth
  // anything. Both stubs carry a **decoy** 4.1-era array, so a summary that
  // still read the old keys fails ERT10 (the decoys are equal, so it emits no
  // row at all) and a summary that read BOTH places fails ERT11 (the decoys
  // differ, so it emits a row for a difference that is not there). A repair that
  // only moved the read would pass one of these and not the other.
  {
    const skel = (constraints: unknown[], decoy: Record<string, unknown> = {}): string =>
      `${JSON.stringify(
        {
          skeleton: { spine: '4.3.13', x: 0, y: 0, width: 100, height: 100, images: './' },
          bones: [{ name: 'root' }, { name: 'rail', parent: 'root' }],
          slots: [{ name: 'track', bone: 'rail' }],
          ...decoy,
          constraints,
          skins: [{ name: 'default', attachments: {} }],
          animations: { travel: {} },
        },
        null,
        2,
      )}\n`;

    const RIDE = { name: 'ride', type: 'path', bones: ['rail'], slot: 'track' };
    const shapeDir = join(root, 'shape');
    mkdirSync(shapeDir, { recursive: true });
    const at = (name: string, text: string): string => {
      const p = join(shapeDir, name);
      writeFileSync(p, text);
      return p;
    };

    // The decoy both sides carry: a 4.1-era `path: [...]` of the SAME length, so
    // no difference can reach a row through it.
    const decoyBoth = { path: [{ name: 'legacy' }] };
    const withIt = at('with.json', skel([RIDE], decoyBoth));
    const without = at('without.json', skel([], decoyBoth));

    const dropped = shapeDiff(shapeOf(withIt), shapeOf(without));
    const constraintRows = dropped.filter((r) => r.includes('constraints'));
    const same = shapeDiff(shapeOf(withIt), shapeOf(at('same.json', skel([RIDE], decoyBoth))));

    say(
      'ERT10_A_CONSTRAINT_THE_EXPORT_LOST_IS_A_ROW_IN_THE_SUMMARY_NAMED_BY_ITS_TYPE',
      constraintRows.length === 1 &&
        constraintRows[0] === 'path constraints: build 1 -> export 0' &&
        shapeOf(withIt).constraints.path === 1 &&
        Object.keys(shapeOf(without).constraints).length === 0 &&
        same.length === 0,
      `two stubs differing only in \`constraints\` give ${constraintRows.length} constraint row(s) — ` +
        `${JSON.stringify(constraintRows)} — and the identical pair gives ${same.length} row(s) of any kind`,
      'the summary is the line this tool exists to print, and for every trip it has ever run its answer to ' +
        '"did the editor drop a constraint" was a constant: four fixed keys read off arrays a 4.3 file does not ' +
        'have. The identical pair is beside it because a row that always fires would pass the first half alone',
    );

    // ERT11 — the other direction. The two files differ ONLY in the 4.1-era
    // array; their real `constraints` are identical, so the summary must be
    // silent. This is the clause that re-planting `(d.path ?? []).length` fails.
    const decoyOnly = shapeDiff(
      shapeOf(at('decoy-a.json', skel([RIDE], { path: [{ name: 'legacy' }] }))),
      shapeOf(at('decoy-b.json', skel([RIDE], { path: [{ name: 'legacy' }, { name: 'legacy2' }] }))),
    );
    say(
      'ERT11_A_4_1_ERA_TOP_LEVEL_ARRAY_IS_NOT_WHAT_THE_SUMMARY_READS',
      decoyOnly.length === 0,
      `two stubs whose only difference is a 4.1-era top-level \`path: [...]\` give ${decoyOnly.length} row(s)` +
        `${decoyOnly.length === 0 ? '' : ` — ${JSON.stringify(decoyOnly)}`}`,
      '4.3 does not read those arrays at all — the constraint vanishes with no error, which is A01 — so a summary ' +
        'that counted them would be reporting a difference the runtime cannot see, and reporting it in the same ' +
        'column as the differences it can',
    );
  }

  // --- ERT12-14: the art the editor will look for — issue #562 --------------
  //
  // 🚨 The editor's JSON import finds art by `skeleton.images` plus the
  // attachment's own name and never through an atlas (#370). A `--pack` build
  // writes ONE shared page into `--out` and no loose parts — measured on
  // `round6/out/packed/build/`, which holds `skeleton.json`, `skeleton.atlas`,
  // `skeleton.png` and nothing else — so its `images` necessarily names the
  // loose parts directory it was packed FROM (`"../../../rigs/packed/parts/"`
  // on that run). Round 6 came back green on it only because those parts were
  // still there; move them and the import produces a skeleton with no pixels,
  // and steps 3-5 then gate, `diff` and `check` a candidate whose every region
  // is blank.
  //
  // 🔒 ERT14 is the load-bearing one, the `ERT05` shape one surface over: a
  // precondition that refuses everything would "pass" both cases above while
  // making the tool useless. It also holds the clause that keeps the refusal
  // honest about the format — a boundingbox attachment names no image, so
  // demanding a file for it would refuse a correct build.
  {
    const pk = join(root, 'pk');
    const parts = join(pk, 'parts');
    mkdirSync(parts, { recursive: true });
    // The bytes are never read: the refusal asks whether the editor would FIND
    // a file, which is `existsSync`, not whether rigc could decode one.
    writeFileSync(join(parts, 'wide.png'), 'not a png, and nothing here decodes it\n');
    const packSkeleton = (images: string): string =>
      `${JSON.stringify(
        {
          skeleton: { spine: '4.3.13', x: 0, y: 0, width: 100, height: 100, images },
          bones: [{ name: 'root' }],
          slots: [{ name: 'wide', bone: 'root' }, { name: 'panel', bone: 'root' }, { name: 'hit', bone: 'root' }],
          skins: [
            {
              name: 'default',
              attachments: {
                wide: { wide: { width: 120, height: 40 } },
                panel: { panel: { type: 'mesh', width: 64, height: 48 } },
                // Names no image, and must not be demanded as one.
                hit: { hit: { type: 'boundingbox', vertexCount: 3, vertices: [0, 0, 1, 0, 0, 1] } },
              },
            },
          ],
          animations: { turn: {} },
        },
        null,
        2,
      )}\n`;
    const buildAt = (name: string, images: string): string => {
      const dir = join(pk, name);
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'skeleton.json'), packSkeleton(images));
      writeFileSync(join(dir, 'skeleton.atlas'), 'skeleton.png\nsize: 64, 64\n');
      return dir;
    };

    // A stub editor with a sentinel, so "refused" and "refused before the editor
    // was started" stay two different claims — the distinction ERT02/ERT03 were
    // written for, and the one that decides whether a wrong build costs minutes.
    const pkBundle = join(root, 'PkEditor', 'Spine.app');
    const pkEditor = join(pkBundle, 'Contents', 'MacOS', 'Spine');
    writeBundlePlist(pkBundle, 'Spine');

    const runWithStub = (build: string, sentinel: string): { status: number | null; stderr: string; ran: boolean } => {
      const ran = join(root, sentinel);
      writeStubEditor(pkEditor, ran, ['Spine Launcher 4.3.06 (macOS Apple Silicon)']);
      const r = runRoundtrip(['--build', build, '--out', join(root, `out-${sentinel}`), '--editor', pkEditor]);
      return { status: r.status, stderr: r.stderr, ran: existsSync(ran) };
    };

    const gone = runWithStub(buildAt('gone', '../gone-parts/'), 'ert12-ran');
    say(
      'ERT12_A_BUILD_WHOSE_IMAGES_DIRECTORY_IS_NOT_THERE_IS_REFUSED_BEFORE_THE_EDITOR_STARTS',
      gone.status === 1 &&
        gone.stderr.includes('skeleton.images is "../gone-parts/"') &&
        gone.stderr.includes('there is no directory there') &&
        gone.stderr.includes('--copy-images') &&
        !gone.ran,
      `exit=${String(gone.status)}, names the declared path = ${gone.stderr.includes('skeleton.images is "../gone-parts/"')}, ` +
        `names the remedy = ${gone.stderr.includes('--copy-images')}, editor started = ${gone.ran}`,
      'a `--pack` build carries its pages and not its parts, so this is the state it reaches the moment either ' +
        'directory moves — and without the refusal the run imports a skeleton with no pixels and measures it all ' +
        'the way to a MAE, which is the one outcome worse than a red',
    );

    const short = runWithStub(buildAt('short', '../parts/'), 'ert13-ran');
    say(
      'ERT13_A_BUILD_MISSING_ONE_ATTACHMENTS_IMAGE_IS_REFUSED_BY_THAT_ATTACHMENTS_NAME',
      short.status === 1 &&
        short.stderr.includes('1 of 2 attachment image(s) are not under it') &&
        short.stderr.includes('the first is "panel"') &&
        !short.ran,
      `exit=${String(short.status)}, counts and names it = ` +
        `${short.stderr.includes('1 of 2 attachment image(s) are not under it') && short.stderr.includes('the first is "panel"')}, ` +
        `editor started = ${short.ran}`,
      'the directory being there is not the question the editor asks — it asks for one file per attachment, by ' +
        'name — so a check that stopped at the directory would pass a build the editor imports half-blank',
    );

    // ERT14 — the negative control. Every image the editor would ask for is
    // there, so this build must get PAST the images precondition; it then fails
    // for the ordinary reason, which is the assertion.
    writeFileSync(join(parts, 'panel.png'), 'not a png either\n');
    const whole = buildAt('whole', '../parts/');
    const missingEditor = join(root, 'nowhere-at-all', 'Spine');
    const past = runRoundtrip(['--build', whole, '--out', join(root, 'out-ert14'), '--editor', missingEditor]);
    say(
      'ERT14_A_BUILD_WHOSE_ART_IS_ALL_THERE_IS_NOT_REFUSED_AND_THE_BOUNDING_BOX_IS_NOT_DEMANDED',
      past.status === 1 &&
        !past.stderr.includes('skeleton.images') &&
        past.stderr.includes(`Spine editor not found at ${missingEditor}`),
      `exit=${String(past.status)}, images refusal fired = ${past.stderr.includes('skeleton.images')}, ` +
        `stopped instead at the editor = ${past.stderr.includes('Spine editor not found')} ` +
        '(no hit.png exists and the boundingbox attachment names no image)',
      'a precondition that refuses everything is indistinguishable from one that works, and this build differs ' +
        'from ERT13\'s by exactly one file — plus the clause the format decides: a boundingbox reads no texture, ' +
        'so asking for one would refuse correct data',
    );
  }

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

  // --- ERT18: step 5 renders and checks every skin — issue #571 --------------
  //
  // 🚨 Step 5 rendered and checked ONCE, with no skin, which draws the default
  // skin alone. On the ninth round trip that read `check` 0.0000 on a rig whose
  // named skins carry all of the contested art: blank against blank. So the
  // plan is one block per declared skin, and this reads the plan rather than a
  // round trip — the same reason `ERT10`/`ERT11` read `shapeDiff` directly.
  //
  // 🔒 Both directions are here and the second is the load-bearing one. A plan
  // that produced one block per skin but filed them all in ONE directory would
  // have every block overwrite the last, so "one block per skin" would be a
  // count with one measurement under it; the distinctness clause is what stops
  // that passing. And a skeleton declaring no skin at all must still get its one
  // block, with the paths it has always had, or every single-skin round trip in
  // the ledgers becomes unreadable against the next one.
  {
    const planDir = join(root, 'plan');
    mkdirSync(planDir, { recursive: true });
    // ⚠️ Numbered, not named after its own skins: one of them carries a `/` on
    // purpose, and a filename built out of it lands in a directory that is not
    // there. That is this control's own subject, met the first time it ran.
    let written = 0;
    const skelWith = (skins: string[]): string => {
      const p = join(planDir, `skel${written++}.json`);
      writeFileSync(
        p,
        `${JSON.stringify(
          {
            skeleton: { spine: '4.3.13', images: './' },
            bones: [{ name: 'root' }],
            slots: [{ name: 'patch', bone: 'root' }],
            skins: skins.map((name) => ({ name, attachments: {} })),
            animations: { travel: {} },
          },
          null,
          2,
        )}\n`,
      );
      return p;
    };
    // Three skins, one of them carrying the editor's own folder separator — the
    // case a directory named straight off the skin would file two levels down.
    const DECLARED = ['default', 'goblins/green', 'patched'];
    const read = skinsDeclaredBy(skelWith(DECLARED));
    const OUT = join(root, 'rt-out');
    const FPS = 12;
    const blocks = skinBlocks(read, OUT, FPS);
    const bare = skinBlocks(skinsDeclaredBy(skelWith([])), OUT, FPS);
    const dirs = blocks.flatMap((b) => [b.buildFrames, b.exportFrames, b.checkJson]);
    const planProbes = [
      ...(JSON.stringify(read) === JSON.stringify(DECLARED)
        ? []
        : [`the skeleton declares ${JSON.stringify(DECLARED)} and the tool read ${JSON.stringify(read)}`]),
      ...(blocks.length === DECLARED.length
        ? []
        : [`${DECLARED.length} skin(s) declared and the plan has ${blocks.length} block(s)`]),
      ...blocks.flatMap((b, i) =>
        b.skin === DECLARED[i] && b.heading.includes(`"${DECLARED[i]}"`) && JSON.stringify(b.args) === JSON.stringify(['--skin', DECLARED[i]])
          ? []
          : [
              `block ${i} is for skin ${JSON.stringify(b.skin)} with args ${JSON.stringify(b.args)} and a heading ` +
                `that ${b.heading.includes(`"${DECLARED[i]}"`) ? 'does' : 'does NOT'} name ${JSON.stringify(DECLARED[i])}`,
            ],
      ),
      ...(new Set(dirs).size === dirs.length
        ? []
        : [
            `the ${blocks.length} block(s) name ${new Set(dirs).size} distinct path(s) out of ${dirs.length}, so at ` +
              'least two of them write over each other and one skin\'s frames are another skin\'s',
          ]),
      // Derived from the fixture rather than from the name it happens to carry:
      // any skin whose own name has a path separator in it must not appear
      // verbatim in a path, or its frames land in a tree named by the skin —
      // where a sibling skin can collide with it and `rmSync` reaches further
      // than the block that owns it.
      ...blocks.flatMap((b, i) =>
        b.skin !== null &&
        /[/\\]/.test(b.skin) &&
        [b.buildFrames, b.exportFrames, b.checkJson].some((d) => d.includes(b.skin as string))
          ? [
              `block ${i} carries the skin name ${JSON.stringify(b.skin)} verbatim in its paths and that name has a ` +
                'path separator in it, so its frames would be filed in a directory tree named by the skin',
            ]
          : [],
      ),
      ...dirs.flatMap((d) => (d.startsWith(`${OUT}/`) ? [] : [`${d} is not under ${OUT}`])),
      ...(bare.length === 1 && bare[0].skin === null && bare[0].args.length === 0 && bare[0].buildFrames === join(OUT, 'render-build')
        ? []
        : [
            `a skeleton declaring no skin gives ${bare.length} block(s), the first for skin ` +
              `${JSON.stringify(bare[0]?.skin ?? '(none)')} with args ${JSON.stringify(bare[0]?.args ?? null)} into ` +
              `${bare[0]?.buildFrames ?? '(nowhere)'}`,
          ]),
    ];
    const planHeld = planProbes.length === 0;
    say(
      'ERT18_STEP_5_PLANS_ONE_RENDER_AND_CHECK_BLOCK_PER_DECLARED_SKIN',
      planHeld,
      probeDetail(
        planHeld,
        planProbes,
        `${read.length} declared skin(s) [${read.join(', ')}] give ${blocks.length} block(s), each naming its own ` +
          `skin in its heading and its \`--skin\` args, writing to ${new Set(dirs).size} distinct path(s); a ` +
          `skeleton declaring none gives ${bare.length} block with no --skin at all, into ${bare[0].buildFrames}`,
      ),
      'a round trip that renders one skin certifies one skin. The construct #552 and #567 are about lives in the ' +
        'NAMED skins, so the one measurement the trip exists to make was being taken where it could not see it — ' +
        'and the report said 0.0000, which reads like the best possible answer',
    );
  }

  // --- ERT63-65: step 4 reads every block of `diff`'s report — issue #597 ---
  //
  // 🚨 The step-4 summary walked `sections[].measures` and nothing else, so it
  // read the measures that go into a section mean and skipped three kinds that
  // deliberately do not: each section's `nameAgnostic` comparison, its
  // `reported` block, and — since #578 — the top-level `header` carrying the two
  // stage measures. A round trip in which the only thing that moved was the
  // STAGE therefore printed *"every one a perfect match"*, which is the
  // strongest sentence this tool has, about a question it had not asked. The
  // stage is the sharpest case because a header field is exactly what an editor
  // is in a position to rewrite on import and export, but it was never only the
  // stage: `attachments.mesh_edges` has been in the same silence since #46.
  //
  // ⭐ The fixtures are REAL reports — two stub skeletons through
  // `diffSkeletons`, written out as JSON and read back off disk the way the tool
  // reads what `rigc diff --json` left beside it. A hand-forged report would be
  // a second, private opinion about `DiffReport`'s shape, and a block one walk
  // knows about and another does not is this control's entire subject.
  //
  // ⚠️ The two headings are not quoted from memory. `diff` prints its own words
  // for each of these blocks and the probes below require the distinguishing
  // clause of each to appear in what `diffLines` actually prints, so a rewording
  // there cannot leave two files describing one block differently — the "✅
  // applied" shape, in the one place a reader would never think to check.
  //
  // 🔒 ERT64 is the negative control and it is what makes ERT63 worth anything:
  // a walk that dropped the perfect-match line whenever it was unsure would pass
  // ERT63 and fail here. Its count is the other half — a summary still reading
  // the sections alone prints 40 measures where the report carries 54, and the
  // sentence would be true of the 40 it read and false of the report it claims.
  //
  // 🕳️ ERT65 is the case the tool can reach without anybody breaking anything:
  // `rigcCommand()` falls back to the INSTALLED `rigc` when this file is not
  // running inside the repository, and an install predating #578 writes a report
  // with no `header` in it at all. `DiffReport` declares that block
  // non-optional for exactly this reason — over an absent one every "did it
  // move" walk returns the empty list, which is indistinguishable from a block
  // that is all 1.000 — so the summary has to say the stage was never compared
  // rather than say everything matched.
  {
    const dr = join(root, 'diff-report');
    mkdirSync(dr, { recursive: true });
    // A mesh, so the fixture reaches `attachments.mesh_edges` — the reported
    // measure that predates the header and was in the same silence.
    const MESH = {
      type: 'mesh',
      width: 32,
      height: 16,
      uvs: [0, 0, 1, 0, 1, 1, 0, 1],
      triangles: [0, 1, 2, 0, 2, 3],
      vertices: [0, 0, 32, 0, 32, 16, 0, 16],
      hull: 4,
    };
    const skelOf = (o: { width?: number; edges?: boolean; fan?: boolean } = {}): unknown => ({
      skeleton: { spine: '4.3.13', x: 0, y: 0, width: o.width ?? 100, height: 200, images: './' },
      // `b` hangs off `a` in a chain, or off `root` in a fan — the same three
      // NAMES either way, so the tree difference is what the name-agnostic
      // comparison is for.
      bones: [{ name: 'root' }, { name: 'a', parent: 'root' }, { name: 'b', parent: o.fan === true ? 'root' : 'a' }],
      slots: [{ name: 'panel', bone: 'a', attachment: 'panel' }],
      skins: [{ name: 'default', attachments: { panel: { panel: o.edges === true ? { ...MESH, edges: [0, 2] } : MESH } } }],
      animations: { travel: { bones: { a: { rotate: [{ time: 0, value: 0 }, { time: 1, value: 10 }] } } } },
    });
    const reportAt = (name: string, candidate: unknown, reference: unknown): { path: string; report: DiffReport } => {
      const report = diffSkeletons(candidate, reference);
      const path = join(dr, `${name}.json`);
      writeFileSync(path, `${JSON.stringify(report, null, 2)}\n`);
      return { path, report };
    };

    const PERFECT = 'every one a perfect match';
    const REPORTED_CLAUSE = 'unobservable from the frames, so reported and folded into nothing';
    const AGNOSTIC_CLAUSE = 'the same two skeletons compared with names thrown away';

    // The card's own fixture: every section at 1.000 and the stage box below it.
    const stage = reportAt('stage', skelOf({ width: 120 }), skelOf());
    // The same shape one block over, and the half that predates #578.
    const edges = reportAt('edges', skelOf({ edges: true }), skelOf());
    // A tree the editor could have reshaped without renaming anything.
    const tree = reportAt('tree', skelOf({ fan: true }), skelOf());

    const stageLines = diffSummaryLines(stage.path).join('\n');
    const edgesLines = diffSummaryLines(edges.path).join('\n');
    const treeLines = diffSummaryLines(tree.path).join('\n');
    const printed = diffLines(stage.report, { candidate: 'candidate.json', reference: 'reference.json' }).join('\n');

    /** What one fixture gets wrong: the id has to be named and the sentence must not be printed. */
    const blockFaults = (what: string, lines: string, report: DiffReport, heading: string): string[] => {
      const moved = [...movedMeasures(report), ...movedAgnosticMeasures(report), ...movedReportedMeasures(report)];
      return [
        ...moved.flatMap((id) => (lines.includes(id) ? [] : [`${what}: \`${id}\` moved in the report and the summary does not name it`])),
        ...(lines.includes(heading) ? [] : [`${what}: no heading carrying "${heading}" was printed over the rows`]),
        ...(lines.includes(PERFECT) ? [`${what}: the summary printed "${PERFECT}" over a report in which ${moved.length} measure(s) moved`] : []),
      ];
    };

    const probes = [
      // The fixtures first, through `src/diff.ts`'s own three walks: this case
      // is worth nothing if the stage report is not the report the card
      // describes, and "every section at 1.000" is a property of the fixture
      // that nothing else here would notice going away.
      ...(movedMeasures(stage.report).length === 0 && movedAgnosticMeasures(stage.report).length === 0
        ? []
        : [
            'the stage fixture moved something in a section or in a name-agnostic block — ' +
              `${JSON.stringify([...movedMeasures(stage.report), ...movedAgnosticMeasures(stage.report)])} — so it is ` +
              'no longer the report whose ONLY moved measure is the header one',
          ]),
      ...(JSON.stringify(movedReportedMeasures(stage.report)) === JSON.stringify(['skeleton.bounds_box'])
        ? []
        : [`the stage fixture's reported measures moved ${JSON.stringify(movedReportedMeasures(stage.report))}, and \`skeleton.bounds_box\` alone was the fixture`]),
      ...(movedMeasures(edges.report).length === 0 && JSON.stringify(movedReportedMeasures(edges.report)) === JSON.stringify(['attachments.mesh_edges'])
        ? []
        : [
            `the edges fixture moved ${JSON.stringify(movedMeasures(edges.report))} in its sections and ` +
              `${JSON.stringify(movedReportedMeasures(edges.report))} among the reported, where a section-clean report ` +
              'moving `attachments.mesh_edges` alone was the fixture',
          ]),
      ...(movedAgnosticMeasures(tree.report).length > 0
        ? []
        : ['the tree fixture moved no name-agnostic measure, so the third block is not under test here']),
      // Then the summary, on each of the two blocks it could not see.
      ...blockFaults('the stage moved', stageLines, stage.report, REPORTED_CLAUSE),
      ...blockFaults('a reported measure moved', edgesLines, edges.report, REPORTED_CLAUSE),
      ...blockFaults('the tree was reshaped', treeLines, tree.report, AGNOSTIC_CLAUSE),
      // And the headings against `diff`'s own, rather than against a copy kept
      // here: what the tool prints over these rows has to be what `diff` says
      // about the same block.
      ...(printed.includes(REPORTED_CLAUSE) ? [] : [`\`diffLines\` does not print "${REPORTED_CLAUSE}", so the summary's reported heading is quoting something that is no longer there`]),
      ...(printed.includes(AGNOSTIC_CLAUSE) ? [] : [`\`diffLines\` does not print "${AGNOSTIC_CLAUSE}", so the summary's name-agnostic heading is quoting something that is no longer there`]),
    ];
    const blocksHeld = probes.length === 0;
    say(
      'ERT63_A_MEASURE_OUTSIDE_THE_SECTIONS_IS_A_NAMED_ROW_AND_NOT_A_PERFECT_MATCH',
      blocksHeld,
      probeDetail(
        blocksHeld,
        probes,
        `three reports whose sections are clean of ${JSON.stringify(movedReportedMeasures(stage.report))}, ` +
          `${JSON.stringify(movedReportedMeasures(edges.report))} and ` +
          `${movedAgnosticMeasures(tree.report).length} name-agnostic measure(s) each print their moved rows under a ` +
          "heading carrying `diff`'s own words for that block, and none of the three prints the perfect-match line",
      ),
      'the summary read `sections[].measures` alone, so a stage the editor rewrote — the one header field a round ' +
        'trip exists to ask about — came back as *"every one a perfect match"*. The fixtures are real reports out ' +
        'of `diffSkeletons` rather than forged JSON, because a block one walk knows about and another does not is ' +
        'the whole defect, and the headings are checked against what `diffLines` prints so the two files cannot ' +
        'drift into describing one block two ways',
    );

    // ERT64 — the other direction, and the count. A walk that suppressed the
    // sentence whenever it was unsure would pass ERT63 and fail here; a walk
    // still reading the sections alone would print the sentence with 40 in it
    // where the report carries every one of its measures.
    const same = reportAt('same', skelOf(), skelOf());
    const sameLines = diffSummaryLines(same.path);
    const inSections = same.report.sections.reduce((n, s) => n + s.measures.length, 0);
    const inAgnostic = same.report.sections.reduce((n, s) => n + (s.nameAgnostic?.measures.length ?? 0), 0);
    const inReported =
      same.report.sections.reduce((n, s) => n + (s.reported?.measures.length ?? 0), 0) + same.report.header.measures.length;
    const total = inSections + inAgnostic + inReported;
    const perfectProbes = [
      ...floorProbes(
        [
          [inSections, 1, `${inSections} measure(s) sit in the report's sections`],
          [inAgnostic, 1, `${inAgnostic} measure(s) sit in a name-agnostic block`],
          [inReported, 1, `${inReported} measure(s) are reported and never gate`],
        ],
        'and a count over a block that is empty is a claim about nothing',
      ),
      ...(sameLines.length === 1 ? [] : [`a report with nothing moved printed ${sameLines.length} line(s): ${JSON.stringify(sameLines)}`]),
      ...(sameLines.join('\n').includes(PERFECT) ? [] : ['a report with every measure at 1.000 did not print the perfect-match line at all']),
      ...([`${total} measure(s)`, `${inSections} in the sections`, `${inAgnostic} name-agnostic`, `${inReported} reported`].flatMap((said) =>
        sameLines.join('\n').includes(said) ? [] : [`the perfect-match line does not say "${said}", so it claims more than it counted`],
      )),
    ];
    const perfectHeld = perfectProbes.length === 0;
    say(
      'ERT64_A_REPORT_WITH_EVERY_BLOCK_AT_A_PERFECT_MATCH_STILL_SAYS_SO_AND_SAYS_HOW_MANY',
      perfectHeld,
      probeDetail(
        perfectHeld,
        perfectProbes,
        `a skeleton against itself gives ${total} measure(s) — ${inSections} in the sections, ${inAgnostic} ` +
          `name-agnostic, ${inReported} reported — and one line, which names all four figures and calls every ` +
          'one of them a perfect match',
      ),
      'ERT63 alone is passed by a tool that never prints the sentence again, which would throw away the answer a ' +
        'green round trip exists to give. The four figures are here because the defect ERT63 names is a sentence ' +
        'that claimed more than it had read: a summary still walking the sections alone can print this line, and ' +
        'it prints the wrong number in it',
    );

    // ERT65 — the block that is not there. Modelled by REMOVING `header` from a
    // real report rather than by writing a report without one, so the fixture is
    // the artifact a pre-#578 `rigc` leaves and not a guess at its shape.
    const noHeader = JSON.parse(readFileSync(same.path, 'utf8')) as Record<string, unknown>;
    delete noHeader.header;
    const noHeaderPath = join(dr, 'no-header.json');
    writeFileSync(noHeaderPath, `${JSON.stringify(noHeader, null, 2)}\n`);
    const noHeaderLines = diffSummaryLines(noHeaderPath).join('\n');
    const SAID = 'the header\'s box was never compared';
    const absentProbes = [
      ...('header' in noHeader ? ['the fixture still carries a `header` block, so nothing was removed and this case measures a report that has one'] : []),
      ...(noHeaderLines.includes(SAID) ? [] : [`a report with no \`header\` block did not say "${SAID}" — it printed ${JSON.stringify(noHeaderLines)}`]),
      ...(noHeaderLines.includes(PERFECT) ? [`a report that never compared the stage printed "${PERFECT}"`] : []),
      // The pair, on the fixture it was cut from: a tool that said this on every
      // run would be a sentence nobody can act on.
      ...(sameLines.join('\n').includes(SAID) ? [`the same report WITH its \`header\` block also says "${SAID}"`] : []),
    ];
    const absentHeld = absentProbes.length === 0;
    say(
      'ERT65_A_DIFF_REPORT_WITH_NO_HEADER_BLOCK_IS_NOT_REPORTED_AS_A_PERFECT_MATCH',
      absentHeld,
      probeDetail(
        absentHeld,
        absentProbes,
        `the same report with its \`header\` block removed says "${SAID}" and does not call the run a perfect ` +
          'match, and with the block present it says neither',
      ),
      '`DiffReport` declares `header` non-optional because over an absent block every "did it move" walk returns ' +
        'the empty list, which reads exactly like a block that is all 1.000 — and this tool can be handed one ' +
        'without anybody breaking anything: `rigcCommand()` falls back to the INSTALLED `rigc` outside a ' +
        'checkout, and an install predating #578 writes no header at all',
    );
  }

  // --- ERT66-68: step 5 on a rig with nothing to draw — issue #621 ----------
  //
  // 🚨 A rig whose only attachment is a `boundingbox` draws nothing, and since
  // #608 that is a build rigc writes: the atlas is the empty file and `validate`
  // is green on it. Step 5 rendered both sides, threw both renderers' words
  // away, printed a bare `exit=1` off the `check` that then had no frames to
  // read, and the tool exited 1 on a correct rig. Two defects in one line — the
  // silence this repository exists to remove, and a red that is not a finding.
  //
  // ⭐ These run the WHOLE tool through `--exported`, which is the route that
  // needs no editor: the export is a file, and every measurement after step 2
  // runs against it. Three builds' worth of fixture, all three written here, so
  // nothing outside this block has to hold a shape for them.
  //
  // 🔒 ERT68 was aimed at the recognition rule rather than at the verdict:
  // `render`'s refusal is a `UsageError`, exit 2, and so was the export being
  // asked for a skin it had renamed — a tool reading a 2 as "nothing to draw"
  // would have reported that as a SKIP. Since #801 a skin one file lacks never
  // reaches a renderer (`skinRoster` names it first), so the case now holds the
  // verdict that rule protected: the renamed skin is red, by name.
  {
    const s621 = join(root, 's621');
    mkdirSync(s621, { recursive: true });
    writeProbePng(join(s621, 'block.png'), 12, 8, [40, 60, 90, 255]);
    const spec = (name: string, body: Record<string, unknown>): string => {
      const path = join(s621, name);
      writeFileSync(path, `${JSON.stringify(body, null, 2)}\n`);
      return path;
    };
    const motionFor = (rig: string): string =>
      spec(`${rig}.motion.json`, { spec: 'rigc-motion/1', archetype: rig, cut: rig, easings: {}, animations: {} });

    // The rig the card is about. Two NAMED skins rather than one default,
    // because the per-skin roll-up only prints for a rig that declares more than
    // one block — and "never as a pass, never as MAE 0" is a claim about that
    // roll-up. The spec states an empty `default` beside them, so this build
    // declares three skins and none of them draws. ⚠️ Stated rather than left to
    // the compiler since #801: rigc used to add that skin on its own, and ERT67
    // needs it — the drawn build's one skin is `default`, and it is under a skin
    // BOTH files declare that one side can be blank while the other draws.
    const boxRig = spec('hitbox_probe.rig.json', {
      spec: 'rigc-rig/1',
      name: 'hitbox_probe',
      skeleton: { width: 64, height: 64 },
      bones: [{ name: 'root' }, { name: 'body', parent: 'root', x: 0, y: 0 }],
      slots: [{ name: 'hit', bone: 'body', attachment: 'hit' }],
      skins: {
        default: {},
        base: { hit: { hit: { type: 'boundingbox', vertexCount: 4, vertices: [-8, -8, 8, -8, 8, 8, -8, 8] } } },
        alt: { hit: { hit: { type: 'boundingbox', vertexCount: 3, vertices: [-4, -4, 4, -4, 0, 6] } } },
      },
    });
    // The other side of ERT67: one region attachment, so `render` draws.
    const drawRig = spec('drawn_probe.rig.json', {
      spec: 'rigc-rig/1',
      name: 'drawn_probe',
      skeleton: { width: 64, height: 64 },
      bones: [{ name: 'root' }, { name: 'block', parent: 'root', x: 0, y: 0, length: 12 }],
      slots: [{ name: 'block', bone: 'block', attachment: 'block' }],
      skins: { default: { block: { block: { image: 'block.png' } } } },
    });
    const boxBuild = join(s621, 'box-build');
    const drawBuild = join(s621, 'draw-build');
    // `--copy-images` for the reason the tool refuses without it: an ordinary
    // build's atlas names its pages by a path back to the art directory, and the
    // round trip copies that atlas to another depth.
    const boxBuilt = runCli(['build', '--rig', boxRig, '--motion', motionFor('hitbox_probe'), '--images', s621, '--out', boxBuild, '--copy-images']);
    const drawBuilt = runCli(['build', '--rig', drawRig, '--motion', motionFor('drawn_probe'), '--images', s621, '--out', drawBuild, '--copy-images']);
    const boxSkeleton = join(boxBuild, 'skeleton.json');

    // ERT66 — both sides have nothing to draw. The export is the build's own
    // skeleton, which is the identity an editor that changed nothing would
    // return, so every other step is green and the exit code is the claim.
    const identity = join(s621, 'identity-export.json');
    if (existsSync(boxSkeleton)) copyFileSync(boxSkeleton, identity);
    const bothOut = join(s621, 'out-both');
    const both = runRoundtrip(['--build', boxBuild, '--out', bothOut, '--exported', identity]);
    const SKIPPED = 'SKIP  neither side draws a frame, so the check is not measured';
    const NOT_MEASURED = 'NOT MEASURED — neither side draws a frame under this skin';
    /**
     * A block's own SKIP VERDICT, which is a line of its own at a fixed indent.
     *
     * ⚠️ Not `includes('SKIP')`, which was the first spelling and was wrong in
     * the direction that matters: the one-sided FAIL sentence ends *"so it is a
     * failure and never a SKIP"*, so the substring search read the verdict that
     * says it is not a skip as one. Measured — ERT67 went red on a correct tool.
     */
    const skipped = (block: string[]): boolean => block.some((l) => /^ {2}SKIP\b/.test(l));
    const skinsOf = (path: string): string[] =>
      existsSync(path) ? skinsDeclaredBy(path) : [];
    const boxSkins = skinsOf(boxSkeleton);
    const headingOf = (i: number, of: number, skin: string): string => `## 5.${i + 1}/${of} skin "${skin}"`;
    const bothProbes = [
      ...(boxBuilt.status === 0 ? [] : [`the boundingbox build did not compile: ${(boxBuilt.stderr.trim().split('\n')[0] ?? '').slice(0, 200)}`]),
      // More than one skin, or the roll-up this case reads never prints.
      ...(boxSkins.length > 1 ? [] : [`the build declares ${boxSkins.length} skin(s), so step 5 prints no per-skin roll-up to read`]),
      ...boxSkins.flatMap((skin, i) => {
        const block = reportBlock(both.stdout, headingOf(i, boxSkins.length, skin));
        const quoted = quotedChildOutput(both.stdout, headingOf(i, boxSkins.length, skin));
        return [
          ...(block.some((l) => l.includes(SKIPPED)) ? [] : [`skin "${skin}" did not report the SKIP: ${JSON.stringify(block.join(' / ').slice(0, 200))}`]),
          // Both renderers, quoted — defect one. Two lines, one per side.
          ...(quoted.filter((l) => l.includes('there is nothing to draw')).length === 2
            ? []
            : [`skin "${skin}" quoted ${quoted.length} child line(s) and ${quoted.filter((l) => l.includes('there is nothing to draw')).length} of them the refusal`]),
        ];
      }),
      // The roll-up, and the two shapes it must never take.
      ...(both.stdout.split(NOT_MEASURED).length - 1 === boxSkins.length
        ? []
        : [`the roll-up printed ${both.stdout.split(NOT_MEASURED).length - 1} "not measured" row(s) for ${boxSkins.length} skin(s)`]),
      ...(both.stdout.includes('worst mean MAE') ? ['the roll-up printed an MAE for a block where nothing was compared'] : []),
      ...(both.stdout.includes('check exit=') ? ['the roll-up printed a `check` exit code for a block where `check` never ran'] : []),
      ...(both.status === 0 ? [] : [`the tool exited ${String(both.status)} on a rig every other step passed`]),
    ];
    const bothHeld = bothProbes.length === 0;
    say(
      'ERT66_A_RIG_NEITHER_SIDE_CAN_DRAW_IS_A_NAMED_SKIP_AND_NOT_A_RED_ROUND_TRIP',
      bothHeld,
      probeDetail(
        bothHeld,
        bothProbes,
        `${boxSkins.length} skin block(s), each quoting both renderers' refusal and reporting the SKIP by name; ` +
          `the roll-up shows every one as not measured and none as a figure; exit=${String(both.status)}`,
      ),
      'the question step 5 asks is whether what comes back still PLAYS the same, and a rig that draws nothing on ' +
        'both sides gives `check` nothing to compare — so the honest answer is the one this tree gives everywhere ' +
        'else, a SKIP by name, never a pass and never a red. A round trip ending red on a correct rig is the shape ' +
        '#608 removed from `build`, one tool further out',
    );

    // ERT67 — one side only, which is the loss the round trip exists to find.
    // The build draws and the export does not, so the SKIP above must not fire:
    // it is guarded by `&&` and never by `||`.
    const oneOut = join(s621, 'out-one');
    const one = runRoundtrip(['--build', drawBuild, '--out', oneOut, '--exported', boxSkeleton]);
    const drawSkins = skinsOf(join(drawBuild, 'skeleton.json'));
    const oneHeading = drawSkins.length === 1 ? headingOf(0, 1, drawSkins[0]) : '## 5 ';
    const oneBlock = reportBlock(one.stdout, oneHeading);
    const oneQuoted = quotedChildOutput(one.stdout, oneHeading);
    const oneProbes = [
      ...(drawBuilt.status === 0 ? [] : [`the drawable build did not compile: ${(drawBuilt.stderr.trim().split('\n')[0] ?? '').slice(0, 200)}`]),
      ...(oneBlock.length > 0 ? [] : [`no step-5 block was printed under ${JSON.stringify(oneHeading)}`]),
      ...(oneBlock.some((l) => l.includes('FAIL  the export has nothing to draw and the build draws'))
        ? []
        : [`the block did not name the one-sided loss: ${JSON.stringify(oneBlock.join(' / ').slice(0, 240))}`]),
      ...(skipped(oneBlock) ? ['a block with one side drawing reported a SKIP'] : []),
      // The refusing child's own sentence, under the step that ran it.
      ...(oneQuoted.some((l) => l.includes('there is nothing to draw'))
        ? []
        : [`the refusing renderer was not quoted — ${oneQuoted.length} child line(s) under the heading`]),
      // Exactly one side refused, so exactly one side is quoted.
      ...(oneQuoted.filter((l) => l.includes('there is nothing to draw')).length === 1
        ? []
        : [`${oneQuoted.filter((l) => l.includes('there is nothing to draw')).length} side(s) quoted the refusal where one was expected`]),
      ...(one.status === 0 ? ['the tool exited 0 on a round trip where one side came back with nothing to draw'] : []),
    ];
    const oneHeld = oneProbes.length === 0;
    say(
      'ERT67_ONE_SIDE_WITH_NOTHING_TO_DRAW_IS_A_NAMED_FAILURE_AND_NEVER_THE_SKIP',
      oneHeld,
      probeDetail(
        oneHeld,
        oneProbes,
        'the build draws and the export does not: the block names which side is blank, quotes that side alone, ' +
          `reports no SKIP, and the tool exits ${String(one.status)}`,
      ),
      '"nothing to draw" is an honest answer about a RIG and the loss itself about one SIDE of a round trip — an ' +
        'editor that drops every attachment in a skin says exactly this, and a SKIP guarded by `||` rather than ' +
        '`&&` would report that as not measured and exit green',
    );

    // ERT68 — the export renamed a skin the build declares. Until #801 the
    // renamed skin was RENDERED on both sides and both children exited 2 — the
    // export's for "no skin", the build's for "nothing to draw" — so this case
    // was aimed at the recognition rule that tells those two apart. Step 5 now
    // compares the two rosters first (`skinRoster`), so a skin one file lacks is
    // named as lost by the export, its new name as added, and neither is handed
    // to a renderer. What the case still holds is the verdict the old one did:
    // a skin the build declares and the export does not is RED, by name, and the
    // skins the rename left alone still SKIP on the same run.
    const renamedSkin = boxSkins.find((s) => s !== 'default' && s !== '(unnamed)') ?? 'base';
    const renamed = join(s621, 'renamed-export.json');
    if (existsSync(boxSkeleton)) {
      const skeleton = JSON.parse(readFileSync(boxSkeleton, 'utf8')) as { skins?: Array<{ name?: unknown }> };
      for (const skin of skeleton.skins ?? []) if (skin.name === renamedSkin) skin.name = `${renamedSkin}_renamed`;
      writeFileSync(renamed, `${JSON.stringify(skeleton, null, 2)}\n`);
    }
    const renamedOut = join(s621, 'out-renamed');
    const gone = runRoundtrip(['--build', boxBuild, '--out', renamedOut, '--exported', renamed]);
    const logged = existsSync(join(renamedOut, 'roundtrip.log'))
      ? readFileSync(join(renamedOut, 'roundtrip.log'), 'utf8')
      : '';
    const lostLine = `FAIL  skin "${renamedSkin}" is lost by the export: the build declares it and the export does not (diff attachments.skins `;
    const addedLine = `FAIL  skin "${renamedSkin}_renamed" is added by the export: the export declares it and the build does not (diff attachments.skins `;
    const goneProbes = [
      ...(boxSkins.includes(renamedSkin) ? [] : [`the build declares no skin to rename — it declares [${boxSkins.join(', ')}]`]),
      ...(gone.stdout.includes(lostLine) ? [] : [`the renamed skin was not named lost by the export — no line starting ${JSON.stringify(lostLine)}`]),
      ...(gone.stdout.includes(addedLine) ? [] : [`the new name was not named added by the export — no line starting ${JSON.stringify(addedLine)}`]),
      // Rendered on neither side: no block for either name.
      ...(gone.stdout.includes(`skin "${renamedSkin}" — render both`) || gone.stdout.includes(`skin "${renamedSkin}_renamed" — render both`)
        ? ['a step-5 block was planned for a skin only one file declares']
        : []),
      ...(logged.includes(lostLine) ? [] : ['the lost-skin line did not reach roundtrip.log']),
      ...(gone.status === 0 ? ['the tool exited 0 on a run where a skin the build declares was not in the export'] : []),
      // The skins the rename left alone are still the SKIP, on the same run —
      // so this is not passed by a tool that stopped skipping altogether.
      ...(gone.stdout.includes(SKIPPED) ? [] : ['no other skin on the same run reported the SKIP, so this case cannot tell the two verdicts apart']),
    ];
    const goneHeld = goneProbes.length === 0;
    say(
      'ERT68_A_SKIN_THE_EXPORT_RENAMED_IS_NAMED_LOST_AND_ADDED_BEFORE_ANY_RENDER_AND_STAYS_RED',
      goneHeld,
      probeDetail(
        goneHeld,
        goneProbes,
        `skin "${renamedSkin}" is missing from the export under its own name: it is named lost by the export and ` +
          `"${renamedSkin}_renamed" added, with diff's attachments.skins beside each, neither is rendered, ` +
          `roundtrip.log carries it, the untouched skins still SKIP, exit=${String(gone.status)}`,
      ),
      'a skin one file does not declare is the finding, and rendering it measured nothing: the export side refused ' +
        '"no skin" and the build side "nothing to draw", two exit-2 refusals for one absence. Reading the rosters ' +
        'first says it once, by name, and a run that loses a skin still cannot come back green',
    );
  }

  // --- the stored round trips this repository keeps as an oracle (issue #728) -
  //
  // 🔒 `fixtures/editor-order/probe{1..5}.{in,out}.json` is the only measurement
  // of the editor's name order in the tree, and it is a measurement rather than a
  // belief only while its PROVENANCE is readable. Both clauses below read it off
  // the files: the data version out of each half's own `skeleton.spine`, and the
  // hash the editor computes on export out of the `out` half, which the `in` half
  // does not carry because nothing but the editor writes it.
  {
    interface ProbeHalves {
      at: string;
      versions: string[];
      hashedOut: boolean;
      hashedIn: boolean;
      skins: number;
      animations: number;
    }
    const halvesOf: ProbeHalves[] = [];
    const readFaults: string[] = [];
    for (const which of [1, 2, 3, 4, 5]) {
      const at = `fixtures/editor-order/probe${which}`;
      try {
        const halves = (['in', 'out'] as const).map(
          (half) =>
            JSON.parse(readFileSync(join(ROOT, `${at}.${half}.json`), 'utf8')) as {
              skeleton: { spine?: string; hash?: string };
              skins: Array<{ name: string }>;
              animations: Record<string, unknown>;
            },
        );
        halvesOf.push({
          at,
          versions: halves.map((half) => String(half.skeleton.spine)),
          hashedIn: halves[0].skeleton.hash !== undefined,
          hashedOut: halves[1].skeleton.hash !== undefined,
          skins: halves[1].skins.length,
          animations: Object.keys(halves[1].animations).length,
        });
      } catch (err) {
        readFaults.push(`${at}: ${(err as Error).message}`);
      }
    }
    const versions = [...new Set(halvesOf.flatMap((probe) => probe.versions))];
    const provenance = [
      ...readFaults,
      ...halvesOf
        .filter((probe) => probe.versions[0] !== probe.versions[1])
        .map((probe) => `${probe.at} was given at ${probe.versions[0]} and came back at ${probe.versions[1]}`),
      ...halvesOf.filter((probe) => !probe.hashedOut).map((probe) => `${probe.at}.out.json carries no skeleton hash, so nothing in it says an editor wrote it`),
      ...halvesOf.filter((probe) => probe.hashedIn).map((probe) => `${probe.at}.in.json already carries a hash, so the hash says nothing about which half the editor wrote`),
      ...(versions.length === 1 ? [] : [`the probes name ${versions.length} data version(s) (${versions.join(', ')}) and the oracle has to be one editor`]),
      ...(halvesOf.length > 0 ? [] : ['no probe was read at all']),
      ...(halvesOf.every((probe) => probe.skins > 0 && probe.animations > 0)
        ? []
        : ['a probe came back with an empty collection, so one of its two lists measures nothing']),
    ];
    const provenanceHeld = provenance.length === 0;
    say(
      'ERT69_THE_STORED_ROUND_TRIPS_NAME_THEIR_OWN_EDITOR_VERSION_AND_CARRY_WHAT_ONLY_THE_EDITOR_WRITES',
      provenanceHeld,
      probeDetail(
        provenanceHeld,
        provenance,
        `${halvesOf.length} round trip(s) at data version ${versions.join(', ')} — read off each half's own ` +
          `\`skeleton.spine\` — returning ${halvesOf.reduce((sum, probe) => sum + probe.skins, 0)} skin name(s) and ` +
          `${halvesOf.reduce((sum, probe) => sum + probe.animations, 0)} animation name(s); every \`out\` half ` +
          'carries the skeleton hash the editor computes on export and no `in` half does',
        (count) => `${count} clause(s) of the oracle's provenance did not hold:`,
      ),
      'a fixture claiming to be an editor export is worth exactly what its provenance is worth, and "the version ' +
        'is 4.3.26" typed into a comment is worth nothing. Both halves of every probe state their own version, ' +
        'and the hash is the one field in the format that an authoring tool does not fill in',
    );

    // ⚠️ This machine may or may not have a licensed editor, and the claim must
    // not depend on which: the derivation reads the STORED outputs, so it runs
    // either way and is a PASS or a FAIL. There is no skip branch here on
    // purpose — a SKIP would be the one verdict that looks like agreement.
    const editorHere = EDITOR_DEFAULTS[process.platform] ?? '';
    const derived = halvesOf.map((probe) => {
      const text = readFileSync(join(ROOT, `${probe.at}.out.json`), 'utf8');
      const editor = (JSON.parse(text) as { skins: Array<{ name: string }> }).skins.map((skin) => skin.name);
      const again = ['default', ...editorNamesInOrder(editor.filter((name) => name !== 'default'), 'skins')];
      return { at: probe.at, held: JSON.stringify(again) === JSON.stringify(editor), got: again, editor };
    });
    const standingOffline = [
      ...readFaults,
      ...derived
        .filter((one) => !one.held)
        .map((one) => `${one.at}: re-sorting the editor's own skins gives [${one.got.join(', ')}] and the file says [${one.editor.join(', ')}]`),
      ...(derived.length > 0 ? [] : ['nothing was re-derived, so this case reports on no measurement at all']),
    ];
    const offlineHeld = standingOffline.length === 0;
    say(
      'ERT70_THE_ORDER_CLAIM_IS_RE_DERIVED_FROM_THE_STORED_OUTPUTS_WHETHER_OR_NOT_AN_EDITOR_IS_HERE',
      offlineHeld,
      probeDetail(
        offlineHeld,
        standingOffline,
        `${derived.length} stored output(s) re-sorted by the emitter's own comparator and returned unchanged, on a ` +
          `machine where ${existsSync(editorHere) ? `a licensed editor IS installed at ${editorHere}` : `no editor is installed at ${editorHere || 'any known path'}`} — ` +
          'the derivation read neither way',
        (count) => `${count} stored output(s) the emitted order does not return unchanged:`,
      ),
      'the rest of this suite is about a tool that needs the editor, and every case in it runs against a stub for ' +
        "that reason. This one is the opposite shape: the measurement is already taken and stored, so the claim " +
        'survives a machine with no Spine on it — and the case prints which machine it ran on rather than ' +
        'assuming. ⚠️ A SKIP here would report "not measured" on a fact that is measured and in the tree',
    );
  }

  // --- ERT71–ERT72: the two shapes #796 left for the editor to decide --------
  //
  // 🔬 Issue #541 read the editor's refusal of a four-skin rig as "several
  // attachments of one name" and #552 composed `<skin>/<placeholder>` for it;
  // #796 retired the composition on two measurements — a linked mesh resolves
  // its source by KEY (`PS175`), and a production rig of named skins sharing
  // placeholders imported with the composed names stripped. What neither
  // settles is #541's own fixture without the names, so these two rigs are built
  // here and handed to the licensed editor:
  //
  //   ERT71  four NAMED skins fill one placeholder, a differently shaped mesh in
  //          each, no `name` — #541's shape minus the default skin, which the
  //          compiler refuses on its own measurement (#567)
  //   ERT72  the production shape: two named skins, a mesh each under one
  //          placeholder, and a linked mesh per skin in a second slot whose
  //          source is its own skin's mesh, no `name`
  //
  // ⚠️ They run only against an editor NAMED in `RIGC_ERT_EDITOR`, never the
  // platform default, because a selftest on a machine that has Spine installed
  // must not start it unasked — the rest of this suite drives stubs for the same
  // reason. Unnamed, each is a SKIP that says so: nothing was measured, and a
  // PASS here would be the one verdict that looked like the editor agreeing. If
  // the editor refuses ERT71, the trigger is something other than "the same name
  // in two skins", and that is a card rather than a rule.
  {
    const namedEditor = process.env.RIGC_ERT_EDITOR ?? '';
    const shapeRoot = join(root, 'shapes');
    mkdirSync(shapeRoot, { recursive: true });
    for (const [file, colour] of [
      ['block.png', [40, 60, 90, 255]],
      ['panel.png', [90, 40, 60, 255]],
      ['plate.png', [30, 120, 40, 255]],
      ['echo.png', [180, 70, 50, 255]],
    ] as Array<[string, RGBA]>) {
      writeProbePng(join(shapeRoot, file), 12, 12, colour);
    }
    /** A quad mesh over one image, `shape` pulling one corner so the skins' meshes differ. */
    const shapedQuad = (image: string, shape: number): Record<string, unknown> => ({
      type: 'mesh',
      image,
      uvs: [0, 0, 1, 0, 1, 1, 0, 1],
      triangles: [0, 1, 2, 0, 2, 3],
      vertices: [0, 0, 12 + shape, 0, 12, 12 + shape, 0, 12],
      hull: 4,
    });
    const shapes: Array<{ code: string; name: string; slots: Array<Record<string, unknown>>; skins: Record<string, unknown>; asks: string }> = [
      {
        code: 'ERT71_FOUR_NAMED_SKINS_FILLING_ONE_PLACEHOLDER_WITH_NO_NAME_IMPORT_THROUGH_THE_EDITOR',
        name: 'four_skins_one_placeholder',
        slots: [
          { name: 'block', bone: 'root', attachment: 'block' },
          { name: 'patch', bone: 'root', attachment: 'patch' },
        ],
        skins: {
          default: { block: { block: { image: 'block.png' } } },
          north: { patch: { patch: shapedQuad('panel.png', 0) } },
          south: { patch: { patch: shapedQuad('plate.png', 2) } },
          east: { patch: { patch: shapedQuad('panel.png', 4) } },
          west: { patch: { patch: shapedQuad('plate.png', 6) } },
        },
        asks: "#541's four-skin shape with no composed names — whether the editor's refusal was ever about a name",
      },
      {
        code: 'ERT72_TWO_SKINS_SHARING_A_MESH_PLACEHOLDER_AND_LINKING_TO_IT_IMPORT_THROUGH_THE_EDITOR',
        name: 'two_skins_linked',
        // ⚠️ The default skin draws `block`, as ERT71's does, and that is not
        // decoration: the editor's export DROPS an empty default skin (measured
        // on 4.3.26 — three skins in, two out), and step 5 then renders a skin
        // the export no longer declares. A drawable default keeps this case on
        // the placeholder question.
        slots: [
          { name: 'block', bone: 'root', attachment: 'block' },
          { name: 'panel', bone: 'root', attachment: 'panel' },
          { name: 'echo', bone: 'root', attachment: 'echo' },
        ],
        skins: {
          default: { block: { block: { image: 'block.png' } } },
          base: {
            panel: { panel: shapedQuad('panel.png', 0) },
            echo: { echo: { type: 'linkedmesh', image: 'echo.png', source: 'panel', slot: 'panel', skin: 'base' } },
          },
          alt: {
            panel: { panel: shapedQuad('plate.png', 4) },
            echo: { echo: { type: 'linkedmesh', image: 'echo.png', source: 'panel', slot: 'panel', skin: 'alt' } },
          },
        },
        asks: 'the production shape — same-named meshes and links across two named skins, each link bound by its skin',
      },
    ];
    for (const shape of shapes) {
      if (namedEditor === '' || !existsSync(namedEditor)) {
        console.log(
          `  SKIP  ${shape.code}  (${
            namedEditor === '' ? 'no editor is named in RIGC_ERT_EDITOR' : `RIGC_ERT_EDITOR names ${namedEditor}, and nothing is there`
          } — ${shape.asks} is a question only the licensed editor answers, and this run did not ask it)`,
        );
        continue;
      }
      const rigPath = join(shapeRoot, `${shape.name}.rig.json`);
      const motionPath = join(shapeRoot, `${shape.name}.motion.json`);
      writeFileSync(
        rigPath,
        `${JSON.stringify({ spec: 'rigc-rig/1', name: shape.name, skeleton: { width: 64, height: 64 }, bones: [{ name: 'root' }], slots: shape.slots, skins: shape.skins }, null, 2)}\n`,
      );
      writeFileSync(motionPath, `${JSON.stringify({ ...STATIC_MOTION, archetype: shape.name, cut: shape.name }, null, 2)}\n`);
      const buildDir = join(shapeRoot, shape.name, 'build');
      const built = runCli(['build', '--rig', rigPath, '--motion', motionPath, '--images', shapeRoot, '--out', buildDir, '--copy-images']);
      const trip = built.status === 0 ? runRoundtrip(['--build', buildDir, '--out', join(shapeRoot, shape.name, 'roundtrip'), '--editor', namedEditor]) : null;
      const said = trip === null ? '' : `${trip.stdout}\n${trip.stderr}`.trim().split('\n').slice(-12).join(' | ');
      say(
        shape.code,
        built.status === 0 && trip !== null && trip.status === 0,
        built.status !== 0
          ? `the build was refused (exit ${String(built.status)}): ${(built.stderr || built.stdout).trim().split('\n').pop() ?? ''}`
          : `editor ${namedEditor}: round trip exit ${String(trip?.status)} — ${said}`,
        `${shape.asks}. Built by rigc with no \`name\` on any entry and handed to the editor named in RIGC_ERT_EDITOR; ` +
          'the tool quotes the editor\'s own words on a failed step, so a red line here carries the reason',
      );
    }
  }

  // --- ERT73–ERT74: which skins the editor keeps (issue #801) -----------------
  //
  // 🔬 4.3.26 exported a rig whose `default` skin was EMPTY with no `default` at
  // all (`skins` 3 → 2, found landing #796's ERT72). `compile` now writes a
  // `default` only when the spec has one, so the card's shape with the empty
  // default left out is a build the editor has nothing to drop from:
  //
  //   ERT73  two named skins and no `default` — the round trip must read
  //          `attachments.skins` 1.000 and name no lost skin
  //   ERT74  a NAMED skin that is empty, beside a drawable default and a filled
  //          named skin — the card's open question: does the editor drop an
  //          empty named skin too? Either answer is a measurement, so the case
  //          reads the export itself: PASS = kept, and the detail names the
  //          skins the export declared whichever way it went
  //
  // ⚠️ Gated behind RIGC_ERT_EDITOR exactly as ERT71–ERT72 are, and for the same
  // reason: a selftest must not start an installed editor unasked, so unnamed
  // each is a SKIP that says so, never a PASS.
  {
    const namedEditor = process.env.RIGC_ERT_EDITOR ?? '';
    const rosterRoot = join(root, 'rosters');
    mkdirSync(rosterRoot, { recursive: true });
    for (const [file, colour] of [
      ['block.png', [40, 60, 90, 255]],
      ['panel.png', [90, 40, 60, 255]],
      ['plate.png', [30, 120, 40, 255]],
    ] as Array<[string, RGBA]>) {
      writeProbePng(join(rosterRoot, file), 12, 12, colour);
    }
    const rosters: Array<{ code: string; name: string; slots: Array<Record<string, unknown>>; skins: Record<string, unknown>; asks: string; watched: string; passes: 'a clean trip' | 'the skin kept' }> = [
      {
        code: 'ERT73_A_RIG_WITH_NO_DEFAULT_SKIN_COMES_BACK_FROM_THE_EDITOR_WITH_THE_SKINS_IT_WENT_IN_WITH',
        name: 'no_default_skin',
        slots: [{ name: 'panel', bone: 'root', attachment: 'panel' }],
        skins: {
          base: { panel: { panel: { image: 'panel.png' } } },
          alt: { panel: { panel: { image: 'plate.png' } } },
        },
        asks: "the card's shape with the empty default left out — whether the round trip still moves the skins measure",
        watched: 'base',
        passes: 'a clean trip',
      },
      {
        code: 'ERT74_AN_EMPTY_NAMED_SKIN_IS_KEPT_BY_THE_EDITORS_EXPORT',
        name: 'empty_named_skin',
        slots: [
          { name: 'block', bone: 'root', attachment: 'block' },
          { name: 'panel', bone: 'root', attachment: 'panel' },
        ],
        skins: {
          default: { block: { block: { image: 'block.png' } } },
          dress: { panel: { panel: { image: 'panel.png' } } },
          bare: {},
        },
        asks: 'whether the editor drops an EMPTY named skin the way it drops an empty default',
        watched: 'bare',
        passes: 'the skin kept',
      },
    ];
    for (const shape of rosters) {
      if (namedEditor === '' || !existsSync(namedEditor)) {
        console.log(
          `  SKIP  ${shape.code}  (${
            namedEditor === '' ? 'no editor is named in RIGC_ERT_EDITOR' : `RIGC_ERT_EDITOR names ${namedEditor}, and nothing is there`
          } — ${shape.asks} is a question only the licensed editor answers, and this run did not ask it)`,
        );
        continue;
      }
      const rigPath = join(rosterRoot, `${shape.name}.rig.json`);
      const motionPath = join(rosterRoot, `${shape.name}.motion.json`);
      writeFileSync(
        rigPath,
        `${JSON.stringify({ spec: 'rigc-rig/1', name: shape.name, skeleton: { width: 64, height: 64 }, bones: [{ name: 'root' }], slots: shape.slots, skins: shape.skins }, null, 2)}\n`,
      );
      writeFileSync(motionPath, `${JSON.stringify({ ...STATIC_MOTION, archetype: shape.name, cut: shape.name }, null, 2)}\n`);
      const buildDir = join(rosterRoot, shape.name, 'build');
      const tripDir = join(rosterRoot, shape.name, 'roundtrip');
      const built = runCli(['build', '--rig', rigPath, '--motion', motionPath, '--images', rosterRoot, '--out', buildDir, '--copy-images']);
      const trip = built.status === 0 ? runRoundtrip(['--build', buildDir, '--out', tripDir, '--editor', namedEditor]) : null;
      const said = trip === null ? '' : `${trip.stdout}\n${trip.stderr}`.trim().split('\n').slice(-12).join(' | ');
      // What each side declares, off the files — the build's and the one JSON
      // the editor wrote under `export/`, which is the measurement itself.
      const declared = (path: string): string[] | null =>
        existsSync(path) ? ((JSON.parse(readFileSync(path, 'utf8')) as { skins?: Array<{ name: string }> }).skins ?? []).map((s) => s.name) : null;
      const exportDir = join(tripDir, 'export');
      const exportFile = existsSync(exportDir) ? readdirSync(exportDir).find((f) => f.endsWith('.json')) : undefined;
      const buildSkins = declared(join(buildDir, 'skeleton.json'));
      const exportSkins = exportFile === undefined ? null : declared(join(exportDir, exportFile));
      const diffPath = join(tripDir, 'diff.json');
      const skinsMeasure = existsSync(diffPath)
        ? ((JSON.parse(readFileSync(diffPath, 'utf8')) as { sections?: Array<{ measures?: Array<{ id: string; matched: number; total: number; ratio: number }> }> }).sections ?? [])
            .flatMap((s) => s.measures ?? [])
            .find((m) => m.id === 'attachments.skins')
        : undefined;
      const rosterLine =
        `the build declares [${buildSkins?.join(', ') ?? '(no build)'}], the export declares ` +
        `[${exportSkins?.join(', ') ?? '(no export was written)'}], diff attachments.skins ` +
        `${skinsMeasure === undefined ? '(not measured)' : `${skinsMeasure.matched}/${skinsMeasure.total}`}`;
      const lostLine = trip !== null && trip.stdout.includes('lost by the export');
      const ok =
        shape.passes === 'a clean trip'
          ? trip !== null && trip.status === 0 && skinsMeasure?.ratio === 1 && !lostLine
          : exportSkins !== null && exportSkins.includes(shape.watched);
      say(
        shape.code,
        ok,
        built.status !== 0
          ? `the build was refused (exit ${String(built.status)}): ${(built.stderr || built.stdout).trim().split('\n').pop() ?? ''}`
          : `editor ${namedEditor}: round trip exit ${String(trip?.status)}; ${rosterLine}` +
              `${exportSkins !== null && !exportSkins.includes(shape.watched) ? ` — skin "${shape.watched}" did not come back` : ''}` +
              `${ok ? '' : ` — ${said}`}`,
        `${shape.asks}. Read off the export the editor wrote rather than off the tool's exit, so ERT74 is a measurement ` +
          'whichever way the editor answers: a FAIL there is the editor dropping the skin, named with the roster it did write',
      );
    }
  }

  // --- ERT90-96: the editor's added convex flag — issue #1630 ---------------
  // Stub exports exercise the actual measuring tool, with no editor. A clip
  // and a bounding box draw nothing, so step 5 must still report its ordinary
  // per-skin SKIP rather than letting the new semantic failure short-circuit it.
  {
    const at = join(root, 'added-convex');
    mkdirSync(at, { recursive: true });
    const CONCAVE = [0, 0, 40, 0, 40, 40, 24, 40, 24, 16, 16, 16, 16, 40, 0, 40];
    const CONVEX = [0, 0, 40, 0, 40, 40, 0, 40];
    const reversed = (vertices: number[]): number[] => {
      const points: number[][] = [];
      for (let i = 0; i < vertices.length; i += 2) points.push(vertices.slice(i, i + 2));
      return points.reverse().flat();
    };
    interface ClipStub { type: 'clipping'; end: string; vertexCount: number; vertices: number[]; convex?: boolean }
    const clip = (vertices: number[], weighted = false, stated?: boolean): ClipStub => ({
      type: 'clipping', end: 'pupil', vertexCount: vertices.length / 2,
      vertices: weighted ? vertices.flatMap((_, i) => i % 2 === 0 ? [1, 1, vertices[i], vertices[i + 1], 1] : []) : [...vertices],
      ...(stated === undefined ? {} : { convex: stated }),
    });
    const skeleton = (skins: Array<{ name: string; clip: ClipStub }>) => ({
      skeleton: { spine: '4.3.13', x: 0, y: 0, width: 64, height: 64, images: './' },
      bones: [{ name: 'root' }, { name: 'weighted', parent: 'root', x: 5, y: 7, rotation: 23, scaleX: -1 }],
      slots: [{ name: 'clip', bone: 'root', attachment: 'clip' }, { name: 'pupil', bone: 'root', attachment: 'pupil' }],
      skins: skins.map((skin) => ({ name: skin.name, attachments: {
        clip: { clip: skin.clip },
        pupil: { pupil: { type: 'boundingbox', vertexCount: 4, vertices: [...CONVEX] } },
      } })),
      animations: {},
    });
    let sequence = 0;
    const trip = (before: unknown, after: unknown) => {
      const dir = join(at, String(sequence++));
      const buildDir = join(dir, 'build');
      mkdirSync(buildDir, { recursive: true });
      writeFileSync(join(buildDir, 'skeleton.json'), `${JSON.stringify(before)}\n`);
      writeFileSync(join(buildDir, 'skeleton.atlas'), 'skeleton.png\nsize: 64, 64\nfilter: Linear, Linear\npma: false\nunused\nbounds: 0, 0, 64, 64\noffsets: 0, 0, 64, 64\nrotate: 0\n');
      const page = new Plate(64, 64); page.data.fill(255); page.writePng(join(buildDir, 'skeleton.png'));
      const exported = join(dir, 'export.json');
      writeFileSync(exported, `${JSON.stringify(after)}\n`);
      const ran = runRoundtrip(['--build', buildDir, '--out', join(dir, 'out'), '--exported', exported, '--fps', '1']);
      return { ...ran, lines: ran.stdout.split('\n').filter((line) => line.includes('FAIL  EDITOR_ADDED_CONVEX_ON_CONCAVE_CLIP')) };
    };
    const one = (vertices: number[], weighted = false, stated?: boolean) => skeleton([{ name: 'default', clip: clip(vertices, weighted, stated) }]);
    const added = (before: ReturnType<typeof skeleton>) => {
      const after = structuredClone(before);
      for (const skin of after.skins) skin.attachments.clip.clip.convex = true;
      return after;
    };
    const named = (ran: ReturnType<typeof trip>, skin: string): boolean =>
      ran.status === 1 && ran.lines.length === 1 && ran.lines[0].includes(`skin ${JSON.stringify(skin)}`) &&
      ran.lines[0].includes('slot "clip" attachment "clip"') && ran.lines[0].includes('reflex vertices=2') &&
      ran.lines[0].includes("the editor's export clips with the convex hull of the authored concave polygon") &&
      ran.stdout.includes('## 5.') && ran.stdout.includes('## 6 what the editor rewrote');
    const quiet = (ran: ReturnType<typeof trip>): boolean => ran.status === 0 && ran.lines.length === 0 && ran.stdout.includes('## 6 what the editor rewrote');
    const detail = (runs: Array<ReturnType<typeof trip>>): string => runs.map((r) => `exit=${String(r.status)}, named lines=${r.lines.length}, ${r.lines[0] ?? r.stderr.trim().slice(-160)}, child failures=${JSON.stringify(r.stdout.split('\n').filter((line) => /^\s*FAIL/.test(line)))}`).join(' | ');
    const concave = [CONCAVE, reversed(CONCAVE)].map((v) => { const b = one(v); return trip(b, added(b)); });
    say('ERT90_ADDED_CONVEX_ON_CONCAVE_CLIP_IS_NAMED_ON_BOTH_WINDINGS_WITH_REFLEX_COUNT', concave.every((r) => named(r, 'default')), detail(concave),
      'the actual tool must name the new hull semantics, keep later skin/check reporting, and exit red; a source-only helper test would not show the line reaches the report');
    const convex = [CONVEX, [0, 0, 20, 0, 40, 0, 40, 40, 0, 40]].map((v) => { const b = one(v); return trip(b, added(b)); });
    say('ERT91_ADDED_CONVEX_ON_CONVEX_OR_COLLINEAR_CONVEX_CLIP_ADDS_NO_FAILURE', convex.every(quiet), detail(convex),
      'a convex contour, including a straight boundary vertex, has no reflex vertex; reporting every added flag would falsely fail both positive controls');
    const stated = one(CONCAVE, false, true); const own = trip(stated, added(stated));
    say('ERT92_A_BUILD_ALREADY_STATING_CONVEX_TRUE_IS_NOT_REPORTED_AS_AN_EDITOR_ADDITION', quiet(own), detail([own]),
      'the warning concerns an editor-added flag, not an authored choice already in the build');
    const wc = one(CONCAVE, true); const weightedConcave = trip(wc, added(wc));
    say('ERT93_WEIGHTED_CONCAVE_CLIP_IS_READ_IN_POSED_SETUP_WORLD_GEOMETRY', named(weightedConcave, 'default'), detail([weightedConcave]),
      'the polygon is weighted to a rotated and reflected bone other than the clipping slot bone; raw weight runs are not polygon coordinates');
    const wv = one(CONVEX, true); const weightedConvex = trip(wv, added(wv));
    say('ERT94_WEIGHTED_CONVEX_CLIP_IS_NOT_MISREAD_AS_A_CONCAVE_WEIGHT_RUN', quiet(weightedConvex), detail([weightedConvex]),
      'the same weighted encoding carries a convex positive control; treating encoded weights as points must not create a warning');
    const skins = skeleton([{ name: 'concave', clip: clip(CONCAVE) }, { name: 'convex', clip: clip(CONVEX) }]);
    const changedConvex = structuredClone(skins); changedConvex.skins[1].attachments.clip.clip.convex = true;
    const differentSkin = trip(skins, changedConvex); const matchingSkin = trip(skins, added(skins));
    say('ERT95_CLIP_FLAG_COMPARISON_MATCHES_SKIN_SLOT_AND_ATTACHMENT_IDENTITY', quiet(differentSkin) && named(matchingSkin, 'concave'), detail([differentSkin, matchingSkin]),
      'the same slot and attachment key occur in two skins: an added flag on the convex skin must not borrow concavity from the other one');
    const animated = { ...one(CONVEX), animations: { deform: { attachments: { default: { clip: { clip: { deform: [{ vertices: [0, 0, 0, 0, -24, -24, 0, 0] }] } } } } } } };
    const animatedAfter = structuredClone(animated); animatedAfter.skins[0].attachments.clip.clip.convex = true;
    const deform = trip(animated, animatedAfter);
    say('ERT96_ANIMATION_DEFORM_IS_NOT_SUBSTITUTED_FOR_THE_AUTHORED_SETUP_POLYGON', quiet(deform), detail([deform]),
      'the card concerns authored setup geometry: an animation-time deform making a convex setup concave is not an editor-added flag on a concave setup');
  }

  rmSync(root, { recursive: true, force: true });
  return bad;
}

export { runEditorRoundtripSuite };
