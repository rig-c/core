import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readAtlasIn, resolveFromAtlas } from '../../../src/compile/atlas-source.ts';
import { CompileError } from '../../../src/errors.ts';
import { Plate } from '../../../tools/plate.ts';
import type { PackerContext } from './context.ts';

export function checkAtlasSourceBoundaries(say: PackerContext['say'], fixtureDir: string): void {
  const dir = join(fixtureDir, 'atlas_source_boundaries');
  mkdirSync(dir, { recursive: true });
  new Plate(2, 3).writePng(join(dir, 'page.png'));
  const path = join(dir, 'probe.atlas');
  const resolvePart = (scale: string, bounds = '0, 0, 2, 3', offsets = '0, 0, 2, 3') => {
    writeFileSync(path, `page.png\nsize: 2, 3\nscale: ${scale}\npart\nbounds: ${bounds}\noffsets: ${offsets}\n`);
    return resolveFromAtlas('part.png', 'part', false, dir, readAtlasIn(path));
  };
  const reading = (scale: string, bounds?: string, offsets?: string): string => {
    try {
      const image = resolvePart(scale, bounds, offsets);
      return `${image.width}x${image.height}`;
    } catch (error) {
      if (!(error instanceof CompileError)) throw error;
      return `${error.code}: ${error.message}`;
    }
  };
  const wantSize = (scale: string, original: string, rounded: string): string =>
    `CE_COMPILE_ATLAS_REGION_SIZE_UNREPRESENTABLE: region "part" on page "page.png" in ${path} states an untrimmed size of ${original} texels at scale: ${scale}; ` +
    `the recovered drawing size rounds to ${rounded}, but both dimensions must be positive and finite in float32`;
  const sizes = [
    ['Float32 overflow', reading('1e-39'), wantSize('1e-39', '2x3', 'InfinityxInfinity')],
    ['Float32 underflow', reading('1e47'), wantSize('1e+47', '2x3', '0x0')],
    ['zero original width', reading('1', undefined, '0, 0, 0, 3'), wantSize('1', '0x3', '0x3')],
    ['negative original width', reading('1', undefined, '0, 0, -2, 3'), wantSize('1', '-2x3', '-2x3')],
    ['malformed original width', reading('1', undefined, '0, 0, NaN, 3'), wantSize('1', 'NaNx3', 'NaNx3')],
    ['large representable drawing', reading('1e-38'), '2e+38x3e+38'],
    ['subnormal representable drawing', reading('1e45'), '1e-45x3e-45'],
  ];
  const failedSizes = sizes.filter(([, actual, want]) => actual !== want);
  say(
    'ATB01_IMPORTED_DRAWING_DIMENSIONS_MUST_BE_POSITIVE_AND_FINITE_IN_FLOAT32',
    failedSizes.length === 0,
    failedSizes.length === 0 ? `${sizes.length} size cases matched` : failedSizes.map(([name, actual]) => `${name}: ${actual}`).join('; '),
    'a scale can be positive and finite while the recovered attachment size serializes as null or collapses to zero',
  );

  const wantField = (field: string): string =>
    `CE_COMPILE_ATLAS_REGION_GEOMETRY_INVALID: region "part" on page "page.png" in ${path} has ${field}=NaN; its bounds and trim offsets must be finite texel values`;
  const geometry = [
    ['unreadable origin', reading('1', 'NaN, 0, 2, 3'), wantField('x')],
    ['missing bounds height', reading('1', '0, 0, 2'), wantField('height')],
    ['unreadable trim offset', reading('1', undefined, 'NaN, 0, 2, 3'), wantField('offsetX')],
    ['finite origin and offsets', reading('1'), '2x3'],
  ];
  const failedGeometry = geometry.filter(([, actual, want]) => actual !== want);
  say(
    'ATB02_IMPORTED_REGION_BOUNDS_AND_TRIM_OFFSETS_MUST_BE_FINITE',
    failedGeometry.length === 0,
    failedGeometry.length === 0 ? `${geometry.length} geometry cases matched` : failedGeometry.map(([name, actual]) => `${name}: ${actual}`).join('; '),
    'the parser preserves NaN from malformed atlas fields, and a comparison against the page edges alone cannot detect it',
  );
}
