import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { harnessTemp } from '../../support/harness-temp.ts';
import { runRoundtrip } from './stubs.ts';

export type Say = (name: string, ok: boolean, detail: string, why: string) => void;

export function prepareEditor() {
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

  return { root, invoke, build };
}
