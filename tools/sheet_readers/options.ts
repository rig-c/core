import { existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

const MAX_TIMEOUT_MS = 2_147_483_647;

interface CliOptions {
  sheetDir: string;
  browserPath: string;
  packageRoot: string;
  timeoutSec: number;
}

function usage(): string {
  return [
    'Usage: bun tools/sheet_readers.ts --sheet <dir> [--browser <path>] [--package-root <dir>] [--timeout <s>]',
    '',
    '  --sheet <dir>         REQUIRED. A render --sheet set directory (containing sheet-manifest.json)',
    '                        or a render --sheet output root (containing frames.json).',
    '  --browser <path>      Headless Playwright Chromium executable (default: auto-detected under',
    '                        $PLAYWRIGHT_BROWSERS_PATH or platform ms-playwright cache; never system Chrome).',
    `  --package-root <dir>  Directory holding package.json, bun.lock, and node_modules (default: repo root).`,
    '  --timeout <s>         Bound in seconds on the headless browser run (default: 120).',
  ].join('\n');
}

function failUsage(message: string): never {
  console.error(`sheet_readers usage error: ${message}\n\n${usage()}`);
  process.exit(2);
}

/**
 * Locate the Playwright Chromium binary in the Playwright cache without falling
 * back to a system-installed Chrome. When no cached binary exists, returns the
 * canonical default path under the cache root so the refusal names the exact
 * path it looked at.
 */
export function defaultPlaywrightBrowserPath(): string {
  const envPath = process.env.PLAYWRIGHT_BROWSERS_PATH;
  const cacheRoots: string[] = [];
  if (envPath !== undefined && envPath.length > 0 && envPath !== '0') {
    cacheRoots.push(resolve(envPath));
  }
  const home = homedir();
  if (process.platform === 'darwin') {
    cacheRoots.push(join(home, 'Library', 'Caches', 'ms-playwright'));
  } else if (process.platform === 'win32') {
    const localAppData = process.env.LOCALAPPDATA ?? join(home, 'AppData', 'Local');
    cacheRoots.push(join(localAppData, 'ms-playwright'));
  } else {
    cacheRoots.push(join(home, '.cache', 'ms-playwright'));
  }

  const relCandidates =
    process.platform === 'darwin'
      ? [
          join('chrome-mac-arm64', 'Google Chrome for Testing.app', 'Contents', 'MacOS', 'Google Chrome for Testing'),
          join('chrome-mac-x64', 'Google Chrome for Testing.app', 'Contents', 'MacOS', 'Google Chrome for Testing'),
          join('chrome-mac', 'Chromium.app', 'Contents', 'MacOS', 'Chromium'),
          join('chrome-headless-shell-mac-arm64', 'chrome-headless-shell'),
          join('chrome-headless-shell-mac-x64', 'chrome-headless-shell'),
        ]
      : process.platform === 'win32'
        ? [
            join('chrome-win64', 'chrome.exe'),
            join('chrome-win', 'chrome.exe'),
            join('chrome-headless-shell-win64', 'chrome-headless-shell.exe'),
          ]
        : [
            join('chrome-linux64', 'chrome'),
            join('chrome-linux', 'chrome'),
            join('chrome-headless-shell-linux64', 'chrome-headless-shell'),
          ];

  for (const root of cacheRoots) {
    if (!existsSync(root)) continue;
    let entries: string[] = [];
    try {
      entries = readdirSync(root);
    } catch {
      continue;
    }
    const chromiumDirs = entries
      .filter((e) => e.startsWith('chromium-') || e.startsWith('chromium_headless_shell-'))
      .sort((a, b) => {
        const revA = Number(a.split('-').pop() ?? 0);
        const revB = Number(b.split('-').pop() ?? 0);
        if (revA !== revB) return revB - revA;
        // Prefer full chromium-* before chromium_headless_shell-* at the same revision
        return a.startsWith('chromium-') ? -1 : 1;
      });
    for (const dir of chromiumDirs) {
      for (const rel of relCandidates) {
        const candidate = join(root, dir, rel);
        if (existsSync(candidate)) return candidate;
      }
    }
  }

  const fallbackRoot = cacheRoots[0] ?? join(home, '.cache', 'ms-playwright');
  return join(fallbackRoot, 'chromium', relCandidates[0]!);
}

export function parseCliArgs(argv: readonly string[], defaultPackageRoot: string): CliOptions {
  let sheetDir: string | undefined;
  let browserPath: string | undefined;
  let packageRoot = defaultPackageRoot;
  let timeoutSec = 120;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === '--help' || arg === '-h') {
      console.log(usage());
      process.exit(0);
    }
    if (!arg.startsWith('--')) {
      failUsage(`unexpected positional argument ${JSON.stringify(arg)}`);
    }
    const val = argv[i + 1];
    if (arg === '--sheet') {
      if (val === undefined || val.startsWith('--')) failUsage('--sheet requires a directory path');
      sheetDir = resolve(val);
      i++;
    } else if (arg === '--browser') {
      if (val === undefined || val.startsWith('--')) failUsage('--browser requires an executable path');
      browserPath = resolve(val);
      i++;
    } else if (arg === '--package-root') {
      if (val === undefined || val.startsWith('--')) failUsage('--package-root requires a directory path');
      packageRoot = resolve(val);
      i++;
    } else if (arg === '--timeout') {
      if (val === undefined || val.startsWith('--')) failUsage('--timeout requires a number of seconds');
      const parsed = Number(val);
      if (!Number.isFinite(parsed) || parsed <= 0) {
        failUsage(`--timeout must be a positive finite number of seconds (got ${JSON.stringify(val)})`);
      }
      if (parsed * 1000 > MAX_TIMEOUT_MS) {
        failUsage(`--timeout exceeds the maximum of ${MAX_TIMEOUT_MS / 1000} seconds (got ${JSON.stringify(val)})`);
      }
      timeoutSec = parsed;
      i++;
    } else {
      failUsage(`unknown flag ${JSON.stringify(arg)}`);
    }
  }

  if (sheetDir === undefined) {
    failUsage('missing required --sheet <dir>');
  }

  return {
    sheetDir,
    browserPath: browserPath ?? defaultPlaywrightBrowserPath(),
    packageRoot,
    timeoutSec,
  };
}
