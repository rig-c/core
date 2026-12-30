import { harnessTemp } from '../../support/harness-temp.ts';
import { optsForFixture, ARTICULATED, type Options } from '../../support/legacy-fixtures.ts';
import { readFileSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import type { CompileResult } from '../../../src/types.ts';

/** The pristine build and the single working copy used by the refusal controls. */
export interface RigContext {
  sourceText: string;
  rigPath: string;
  opts: Options;
  pristine: CompileResult;
  dir: string;
}

/** Read the source once and allocate the copy before the positive control. */
export function prepareRigCopy() {
  const opts = optsForFixture(ARTICULATED);
  const sourceText = readFileSync(opts.rigPath, 'utf8');
  const dir = mkdtempSync(join(harnessTemp(), 'rigc-rigspec-'));
  const rigPath = join(dir, 'probe.rig.json');
  return { opts, sourceText, dir, rigPath };
}
