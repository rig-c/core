import { type GalleryContext } from './context.ts';
import { runCoReadBindMatrices, runCoReadPathAndSequence } from './co-read/runtime-parity.ts';
import { runCoReadDumpAndPurity, runCoReadGateAndCensus } from './co-read/dump-and-purity.ts';
import { runCoReadModelReaders } from './co-read/model-readers.ts';
import { runCoReadSourceHygiene } from './co-read/source-hygiene.ts';

export { rowFormingCalls } from './co-read/row-forming.ts';

export function runCoRead(ctx: GalleryContext): void {
  runCoReadModelReaders(ctx);
  runCoReadDumpAndPurity(ctx);
  runCoReadPathAndSequence(ctx);
  runCoReadSourceHygiene(ctx);
  runCoReadBindMatrices(ctx);
  runCoReadGateAndCensus(ctx);
}
