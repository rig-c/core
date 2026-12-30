import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { type RecordChild, type RunCommand } from './child.ts';
import { type TimePhase } from './timing.ts';
import { type Source } from './tarball.ts';
import { type Plant } from './plant-targets.ts';

export interface CaseSpec {
  name: string;
  source: Source;
  installer: 'npm' | 'bun';
  plant: Plant;
  /** A directory name for the install root, when the case is about the path itself. */
  dirName: string;
}

export interface CaseResult {
  name: string;
  faults: string[];
  /** Which named step each fault came from, so a plant can require the red where it planted it. */
  steps: string[];
  notes: string[];
  output: string;
}

/** One install and its ordered diagnostics, shared only by phases of this case. */
export interface CaseContext {
  spec: CaseSpec;
  home: string;
  bin: string;
  run: RunCommand;
  recordChild: RecordChild;
  timePhase: TimePhase;
  result: CaseResult;
  fault: (step: string, message: string) => void;
}

/** Make one directory under another and hand back its path. */
export function mkdirIn(parent: string, name: string): string {
  const path = join(parent, name);
  mkdirSync(path, { recursive: true });
  return path;
}
