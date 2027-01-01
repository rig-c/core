import { fitMeanings, inputMeanings, toolMeanings } from './command-meanings.ts';
import { inspectMeanings } from './inspect-meanings.ts';
import { diagnosticMeanings, frameMeanings } from './render-meanings.ts';

/**
 * One meaning per flag name, shared by every command that takes it — the
 * single place this project states what a flag means. AUTHORING.md §0 quotes
 * this table for `build`'s `--rig`/`--motion`/`--out`/`--images`/`--manifest`/
 * `--profile`; if the two ever disagree, this is the one the code runs.
 * Help looks up flag names directly, so only declared keys have meanings.
 */
export const FLAG_MEANINGS: Record<string, string> = Object.assign(
  Object.create(null) as Record<string, string>,
  inputMeanings,
  diagnosticMeanings,
  fitMeanings,
  frameMeanings,
  inspectMeanings,
  toolMeanings,
);
