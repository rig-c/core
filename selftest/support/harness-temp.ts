import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';

let KEEP_TEMP: boolean;
/** The system temp directory as this process found it — where the run root is made, and what `TY39` counts. */
let SYSTEM_TEMP: string;
let harnessTempRoot: string | null = null;

function configureHarnessTemp(keepTemp: boolean, systemTemp: string): void {
  KEEP_TEMP = keepTemp;
  SYSTEM_TEMP = systemTemp;
}

/**
 * The one directory this process makes under `tmpdir()` (issue #1137):
 * `rigc-selftest-XXXXXX`, made on first use, and every temp directory the
 * harness makes is made inside it under its own prefix — so a path still
 * spells `rigc-static-XXXXXX` where a control reads it, and a site cannot leak
 * by forgetting its `rmSync`. Removed once, when the process exits, on every
 * way it exits: a return from `main`, every `process.exit` (the floor's 2, a
 * partial run's 2, a red run's 1, a refused flag after the root exists) and
 * an uncaught throw. `--keep-temp` keeps it and names it on stderr instead, so
 * stdout is the same text either way.
 *
 * ⚠️ A run killed by a signal leaves its root: one directory, where it used to
 * leave every site's. Catching the signal to remove it was measured and
 * rejected — `main` is synchronous, so a JavaScript handler runs only after it
 * returns: a `--only path-slider` run sent SIGTERM mid-suite went on to the
 * end of its suite and exited 2, where without the handler it stopped
 * at once (143).
 *
 * ⚠️ Only this process's own directories live here. A child it starts — a
 * tool, the CLI, another selftest — makes its directories where its own
 * `tmpdir()` says, which this process does not redirect: a child that leaks is
 * a fault of that command, and `TY39`'s count of a child run is how it shows.
 */
function harnessTemp(): string {
  if (harnessTempRoot === null) {
    if (SYSTEM_TEMP === undefined) throw new Error('SELFTEST_TEMP_UNCONFIGURED: call configureHarnessTemp() before harnessTemp()');
    const root = mkdtempSync(join(SYSTEM_TEMP, 'rigc-selftest-'));
    harnessTempRoot = root;
    process.on('exit', () => {
      if (KEEP_TEMP) console.error(`selftest: --keep-temp kept this process's temp root: ${root}`);
      else rmSync(root, { recursive: true, force: true });
    });
  }
  return harnessTempRoot;
}

export { SYSTEM_TEMP, configureHarnessTemp, harnessTemp };
