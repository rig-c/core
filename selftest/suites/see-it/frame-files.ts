import { readdirSync } from 'node:fs';

/** Every `f####.png` in a frame directory, in index order. */
export function frameFiles(dir: string): string[] {
  return readdirSync(dir)
    .filter((f) => /^f\d{4}\.png$/.test(f))
    .sort();
}
