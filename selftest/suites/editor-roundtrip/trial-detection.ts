import { join } from 'node:path';
import { writeStubEditor } from '../../support/stub-editor.ts';
import { writeBundlePlist } from './stubs.ts';
import { existsSync } from 'node:fs';
import { type Say, type prepareEditor } from './prepare-editor.ts';

export function trialDetection(say: Say, editorFixture: ReturnType<typeof prepareEditor>): void {
  const { root, invoke } = editorFixture;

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
}
