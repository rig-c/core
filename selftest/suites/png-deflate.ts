/**
 * png-deflate — PNG bytes that do not depend on the runtime (issue #1860).
 *
 * `src/deflate.wasm` is held twice: to the hash its build recorded, and by its
 * output to what Bun 1.4.5's own call wrote for a fixed set of inputs
 * (`tools/deflate_reference.ts` makes the inputs and wrote the reference).
 */
import { reportCase, probeDetail } from '../support/report.ts';
import { ROOT } from '../support/root.ts';
import { trackedFiles } from '../support/tracked-paths.ts';
import { deflate9 } from '../../src/deflate.ts';
import { encodePng } from '../../tools/plate.ts';
import { type DeflateReference, deflateInputs, REFERENCE_FILE, sha256 } from '../../tools/deflate_reference.ts';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';

const MODULE = 'src/deflate.wasm';
const MODULE_RECORD = 'scripts/deflate_wasm/deflate.wasm.sha256';

/** Any of the runtime's own compressors: `node:zlib`'s, Bun's, and the web stream. */
const RUNTIME_DEFLATE = /\b(?:createDeflate(?:Raw)?|deflate(?:Raw)?(?:Sync)?|gzipSync|createGzip|CompressionStream)\s*\(/;

/** The files that call one on purpose: this suite's plant, the level-one twin `render-hashes` writes, and the reference's writer. */
const CALLS_ONE_ON_PURPOSE = ['selftest/suites/png-deflate.ts', 'selftest/suites/render-hashes.ts', 'tools/deflate_reference.ts'];

function runPngDeflateSuite(): number {
  let bad = 0;
  console.log('\n── PNG deflate (self-contained: the inputs are generated, the reference is tracked) ──');
  const say = (name: string, probes: string[], clean: string, why: string): void => {
    const held = probes.length === 0;
    bad += reportCase(name, held, probeDetail(held, probes, clean), why);
  };

  const module = new Uint8Array(readFileSync(join(ROOT, MODULE)));
  const [recorded, recordedPath] = readFileSync(join(ROOT, MODULE_RECORD), 'utf8').trim().split(/\s+/);
  const moduleFaults = (bytes: Uint8Array): string[] =>
    sha256(bytes) === recorded ? [] : [`${MODULE} is ${sha256(bytes)} and ${MODULE_RECORD} says ${recorded}`];
  const moved = module.slice();
  moved[moved.length >> 1] ^= 1;
  say(
    'PZ01_THE_CARRIED_MODULE_IS_THE_ONE_ITS_BUILD_RECORDED',
    [
      ...moduleFaults(module),
      ...(recordedPath === MODULE ? [] : [`${MODULE_RECORD} records ${recordedPath}, not ${MODULE}`]),
      ...(moduleFaults(moved).length === 1 ? [] : ['the same reading passed a copy with one bit moved']),
    ],
    `${module.length} bytes, sha256 ${recorded}; a copy with one bit moved was refused`,
    'issue #1860: a binary in the tree is only as good as the record of what built it',
  );

  const reference = JSON.parse(readFileSync(REFERENCE_FILE, 'utf8')) as DeflateReference;
  const inputs = deflateInputs();
  const rows = new Map(reference.inputs.map((row) => [row.name, row]));
  const setProbes: string[] = [];
  const streamProbes: string[] = [];
  const otherLevel: string[] = [];
  let largest = 0;
  if (inputs.length !== rows.size) setProbes.push(`${inputs.length} inputs are generated and the reference has ${rows.size}`);
  const distinct = new Set(reference.inputs.map((row) => row.raw)).size;
  if (distinct !== rows.size) setProbes.push(`the reference has ${rows.size} rows and only ${distinct} distinct inputs`);
  for (const { name, make } of inputs) {
    const raw = make();
    const row = rows.get(name);
    if (row === undefined || row.bytes !== raw.length || row.raw !== sha256(raw)) {
      setProbes.push(`${name}: the input generated here is not the one the reference was recorded from`);
      continue;
    }
    largest = Math.max(largest, raw.length);
    if (sha256(deflate9(raw)) !== row.deflated) streamProbes.push(`${name} (${raw.length} bytes): the stream differs from the reference`);
    if (name.startsWith('raster') && sha256(deflateSync(raw, { level: 8 })) === row.deflated) otherLevel.push(name);
  }
  // The arena is reused without being cleared, so what ran before must not show.
  for (const { name, make } of inputs.filter((input) => input.name.startsWith('edge')).reverse()) {
    if (sha256(deflate9(make())) !== rows.get(name)?.deflated) streamProbes.push(`${name}: the stream differs when deflated again after a larger input`);
  }
  for (const name of otherLevel) streamProbes.push(`${name}: the runtime's level 8 reads as the reference too, so this row could not tell them apart`);
  say(
    'PZ02_EVERY_INPUT_IS_THE_ONE_THE_REFERENCE_WAS_RECORDED_FROM',
    setProbes,
    `${inputs.length} inputs, ${distinct} distinct, up to ${largest} bytes, generated here to the recorded hashes`,
    'issue #1860: a generator that drifted has to read as that, not as a deflate that drifted',
  );
  say(
    'PZ03_THE_CARRIED_DEFLATE_WRITES_THE_REFERENCE_RUNTIMES_BYTES',
    streamProbes,
    `${distinct}/${distinct} distinct inputs byte for byte what Bun ${reference.bun} wrote (${reference.platform}, ${reference.call}), ` +
      `on ${process.platform}-${process.arch} under Bun ${process.versions.bun}; the runtime's level 8 was told apart on every raster`,
    'issue #1860: records hash PNG files, and the ones made before the runtime changed its encoder have to stay true',
  );

  const pixels = new Uint8Array(40 * 30 * 4).map((_, i) => (i * 7) & 255);
  const scanlines = new Uint8Array(30 * (40 * 4 + 1));
  for (let y = 0; y < 30; y++) scanlines.set(pixels.subarray(y * 160, (y + 1) * 160), y * 161 + 1);
  const png = Buffer.from(encodePng(40, 30, pixels));
  const idat = png.subarray(41, 41 + png.readUInt32BE(33));
  const writerProbes: string[] = [];
  if (png.toString('latin1', 37, 41) !== 'IDAT' || !idat.equals(deflate9(scanlines))) {
    writerProbes.push('the IDAT encodePng wrote is not the carried deflate of its scanlines');
  }
  const sources = trackedFiles(ROOT).filter((path) => /\.(?:ts|mjs|cjs|js)$/.test(path) && !path.startsWith('bench/runs/'));
  const callers = sources.filter((path) => RUNTIME_DEFLATE.test(readFileSync(join(ROOT, path), 'utf8')));
  for (const path of callers) if (!CALLS_ONE_ON_PURPOSE.includes(path)) writerProbes.push(`${path} calls the runtime's deflate`);
  for (const path of CALLS_ONE_ON_PURPOSE) if (!callers.includes(path)) writerProbes.push(`${path} is listed as calling the runtime's deflate and does not`);
  say(
    'PZ04_THE_PNG_WRITER_USES_THE_CARRIED_DEFLATE_AND_NOTHING_ELSE_CALLS_THE_RUNTIMES',
    writerProbes,
    `encodePng's IDAT is deflate9 of its scanlines; ${sources.length} tracked sources read, and the only callers of a runtime deflate are ` +
      `the ${CALLS_ONE_ON_PURPOSE.length} that compare against one`,
    'issue #1860: one writer left on the runtime is enough to move a record',
  );
  return bad;
}

export { runPngDeflateSuite };
