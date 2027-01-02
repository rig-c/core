import type { Gallery } from './gallery.ts';
import { runCoreIsolation } from './runtime-isolation/core-isolation.ts';
import { runAtlasless } from './runtime-isolation/atlasless.ts';
import { runSwappedBuild } from './runtime-isolation/swapped-build.ts';
import { runPairsAndJson } from './runtime-isolation/pairs-and-json.ts';

export function runRuntimeIsolation(gallery: Gallery): void {
  const core = runCoreIsolation(gallery);
  runAtlasless(gallery, core);
  const swapped = runSwappedBuild(gallery, core);
  runPairsAndJson(gallery, core, swapped);
}
