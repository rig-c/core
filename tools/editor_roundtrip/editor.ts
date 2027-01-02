import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isRecord } from './fields.ts';

/** Where the editor lives, per platform, from Esoteric's own CLI page. */
export const EDITOR_DEFAULTS: Record<string, string> = {
  darwin: '/Applications/Spine.app/Contents/MacOS/Spine',
  win32: 'C:\\Program Files\\Spine\\Spine.com',
  linux: '/opt/Spine/Spine',
};

/** Every editor call is bounded so a GUI prompt or hang cannot block indefinitely. */
export const DEFAULT_TIMEOUT_S = 600;

/** The tail both refusals end on (issue #410). */
export const NO_EDITOR_HINT =
  'Pass --editor <path to a licensed editor>, or run this on a machine that has one installed. ' +
  'What you can still do here: --exported <file> measures an export the editor ALREADY made, skips steps 1-2 ' +
  'and runs every measurement below. ' +
  'See https://esotericsoftware.com/spine-command-line-interface';

const TRIAL_NAME = /^spine[\s_-]*trial$/i;
const TRIAL_BANNER = /^[^\n]*\bSpine Launcher\b[^\n]*\bTrial\b[^\n]*$/im;
const EDITOR_VERSION_LINE = /^Spine[ \t]+\d+\.\d+\.\d+\b[^\n]*$/m;

/** `CFBundleName` out of an XML `Info.plist`, or null when unreadable. */
function bundleName(plist: string): string | null {
  if (!existsSync(plist)) return null;
  try {
    const m = /<key>\s*CFBundleName\s*<\/key>\s*<string>([^<]*)<\/string>/i.exec(readFileSync(plist, 'utf8'));
    return m === null ? null : m[1].trim();
  } catch {
    return null;
  }
}

/** Everything about this path that says it is the Spine TRIAL, read off disk without launching it. */
export function trialSignalsFromPath(editor: string): string[] {
  const found: string[] = [];
  const exe = editor.split(/[/\\]/).filter((s) => s !== '').pop() ?? '';
  if (TRIAL_NAME.test(exe.replace(/\.(exe|com|bat|cmd)$/i, ''))) found.push(`its executable is named "${exe}"`);

  const bundleDir = /^(.*?\.app)(?:[/\\]|$)/i.exec(editor)?.[1];
  if (bundleDir !== undefined) {
    const bundle = bundleDir.split(/[/\\]/).pop() ?? '';
    if (TRIAL_NAME.test(bundle.replace(/\.app$/i, ''))) found.push(`it sits inside the bundle "${bundle}"`);
    const declared = bundleName(join(bundleDir, 'Contents', 'Info.plist'));
    if (declared !== null && TRIAL_NAME.test(declared)) {
      found.push(`its bundle's Info.plist declares CFBundleName "${declared}"`);
    }
  }
  return found;
}

/** Step 0's single editor version line and extracted `x.y.z` (issues #1077, #1199). */
export function editorVersion(output: string): { line: string; version: string | null } {
  const found = EDITOR_VERSION_LINE.exec(output);
  if (found === null) return { line: 'editor version: not found in --version output', version: null };
  return { line: found[0].trim(), version: /^Spine[ \t]+(\d+\.\d+\.\d+)/.exec(found[0])?.[1] ?? null };
}

/** Where step 0 read the editor's version, in the words the report prints it in (issue #1199). */
export function versionSource(pinned: string | null): string {
  return pinned === null
    ? 'read from --version with no -u: the editor the launcher starts by default'
    : `read from --version under -u ${pinned}, the pin every editor call of this trip carries`;
}

/** The editor's own statement of the data version in its export. */
export function declaredSpineVersion(parsed: Record<string, unknown>): string | null {
  const head = parsed.skeleton;
  return isRecord(head) && typeof head.spine === 'string' ? head.spine : null;
}

/** Compare step 0's version against the export's `skeleton.spine` (issue #1199). */
export function versionAgreement(
  read: string | null,
  pinned: string | null,
  declared: string | null,
): { line: string; fail: boolean } {
  const source = versionSource(pinned);
  if (declared === null) {
    return {
      line: `  the export declares no skeleton.spine, so the version step 0 ${read === null ? 'did not find' : `read (${read}, ${source})`} is not checked against it`,
      fail: false,
    };
  }
  if (read === null) {
    return {
      line: `  the export declares skeleton.spine "${declared}"; step 0 found no version line (${source}) to check it against`,
      fail: false,
    };
  }
  if (read === declared) {
    return { line: `  the export declares skeleton.spine "${declared}", the version step 0 read (${source})`, fail: false };
  }
  return {
    line:
      `  FAIL  step 0 read the editor as ${read} (${source}) and the export declares skeleton.spine "${declared}" — ` +
      'the version line names an editor this trip did not export on, which is a fault in the instrument rather ' +
      'than in the rig, so the trip is not green',
    fail: true,
  };
}

/** The trial naming itself in its own `--version` output, or null. */
export function trialSignalFromVersion(output: string): string | null {
  const banner = TRIAL_BANNER.exec(output);
  return banner === null ? null : `it introduces itself as "${banner[0].trim()}"`;
}

/** Refusal text for a detected Spine Trial editor. */
export function trialRefusal(editor: string, signals: string[]): string {
  return (
    `the editor at ${editor} is the Spine TRIAL, not a licensed editor — ${signals.join('; ')}. ` +
    'The trial cannot save projects or export animation data, which is the whole of what steps 1-2 do, so ' +
    'there is no round trip to be had on it; worse, it does not fail cleanly — a trial call with no export ' +
    'verb has been measured opening a window and never returning. This tool needs the licensed editor, whose ' +
    'bundle and executable are named "Spine". ' +
    NO_EDITOR_HINT
  );
}
