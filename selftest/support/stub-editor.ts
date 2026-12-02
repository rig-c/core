import { mkdirSync, writeFileSync, chmodSync } from 'node:fs';
import { dirname } from 'node:path';

/**
 * An executable stub that prints `banner` and touches `ran` when it is invoked.
 *
 * The sentinel is the whole reason it is a script rather than an empty file: a
 * refusal that fired only after the process had started would look identical
 * from the outside, and on the real trial that difference is minutes.
 */
function writeStubEditor(path: string, ran: string, banner: string[], extra: string[] = []): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(
    path,
    `#!/bin/sh\n: > '${ran}'\n${banner.map((l) => `echo '${l}'`).join('\n')}\n${extra.join('\n')}\nexit 0\n`,
  );
  chmodSync(path, 0o755);
}

export { writeStubEditor };
