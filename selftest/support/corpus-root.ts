import { resolve } from 'node:path';
import { ROOT } from './root.ts';

/** The fetched example corpus, which is the only art in this file rigc did not make. */
const INGEST_CORPUS_ROOT = resolve(ROOT, 'examples');

export { INGEST_CORPUS_ROOT };
