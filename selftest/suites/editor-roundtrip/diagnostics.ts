import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { writeStubEditor } from '../../support/stub-editor.ts';
import { writeBundlePlist, runRoundtrip, quotedChildOutput, reportBlock } from './stubs.ts';
import { type Say, type prepareEditor } from './prepare-editor.ts';

export function diagnostics(say: Say, editorFixture: ReturnType<typeof prepareEditor>) {
  const { root, build } = editorFixture;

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

  return { licensee, licenseeMail, logOf };
}
