import { delimiter, join } from 'node:path';
import { existsSync } from 'node:fs';

/** The first directory on PATH holding an executable literally named `name`, or null. */
function firstOnPath(name: string): string | null {
  for (const dir of (process.env.PATH ?? '').split(delimiter)) {
    if (dir !== '' && existsSync(join(dir, name))) return dir;
  }
  return null;
}

export { firstOnPath };
