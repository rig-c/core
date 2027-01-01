import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { parseAtlasText } from '../../../src/atlas.ts';
import { pagesOfAtlas } from '../../../src/model.ts';
import { atlasRefusals, documentDisagreements, keptPageRefusals, skeletonDifferences } from '../../../src/repack.ts';
import { Plate } from '../../../tools/plate.ts';
import { probeDetail } from '../../support/report.ts';
import { type RepackContext } from './fixtures.ts';

export function checkRepackBoundaries({ work, nodIn, repack, say }: RepackContext): void {
  const page = 'repack-boundary.png';
  new Plate(2, 2).writePng(join(work, page));
  const atlas = (fields = ''): string => `${page}\nsize: 2, 2\nfilter: Linear, Linear\n${fields}part\nbounds: 0, 0, 2, 2\n`;
  {
    const faults: string[] = [];
    const lift = (fields: string): string[] => atlasRefusals(parseAtlasText(atlas(fields)), work).refusals;
    const keep = (fields: string): string[] => keptPageRefusals(parseAtlasText(atlas(fields)), work);
    for (const key of ['constructor', '__proto__']) {
      const [line, ...rest] = lift(`${key}: custom\n`);
      const expected = `page "${page}" states ${key}: custom, a line rigc's packer does not write — the repacked atlas would drop it`;
      if (line !== expected || rest.length !== 0) faults.push(`${key}: ${[line, ...rest].join('; ')}`);
    }
    for (const [entry, expected] of [
      ['  scale: Infinity', `page "${page}" states scale: Infinity, which is not a finite number skeleton.model.json can state`],
      ['pma: FALSE', `page "${page}" states pma: FALSE, which is not true or false as skeleton.model.json requires`],
    ]) {
      const [line, ...rest] = keep(`${entry}\n`);
      if (line !== expected || rest.length !== 0) faults.push(`${entry}: ${[line, ...rest].join('; ')}`);
    }
    if (lift('pma: false\n').length > 0 || keep('  scale: 0.5\npma: true\n').length > 0) faults.push('a valid atlas was refused');
    const held = faults.length === 0;
    say('RPK26_ATLAS_FIELD_REFUSALS_USE_OWN_KEYS_AND_KEEP_ONLY_READABLE_VALUES', held,
      probeDetail(held, faults, 'constructor and __proto__ are unknown page lines; --keep-pages refuses scale: Infinity and pma: FALSE by page and value; both valid controls pass'),
      'lookup through the prototype invented packer fields, and an unreadable kept scale or alpha mode was silently restated');
  }
  {
    const parsed = parseAtlasText(atlas());
    const good = pagesOfAtlas(atlas())[0];
    const faults: string[] = [];
    for (const [label, pages, expected] of [
      ['page', [null], `page 1 is "${page}" in the atlas and null in the document; the document must state a page object`],
      ['region', [{ ...good, regions: [null] }], `page "${page}" region 1 is "part" in the atlas and null in the document; the document must state a region object`],
      ['sparse region', [{ ...good, regions: Array(1) }], `page "${page}" region 1 is "part" in the atlas and undefined in the document; the document must state a region object`],
      ['width', [{ name: page, height: good.height, regions: good.regions }], `page "${page}" width: 2 in the atlas, undefined in the document`],
    ] as const) {
      try {
        const result = documentDisagreements(pages, parsed);
        if (result?.lines.length !== 1 || result.lines[0] !== expected) faults.push(`${label}: ${JSON.stringify(result)}`);
      } catch (err) {
        faults.push(`${label}: ${String(err)}`);
      }
    }
    const result = documentDisagreements([good], parsed);
    if (result?.regions !== 1 || result.lines.length > 0) faults.push(`valid pages: ${JSON.stringify(result)}`);
    const held = faults.length === 0;
    say('RPK27_EVERY_DECLARED_DOCUMENT_PAGE_AND_REGION_IS_CHECKED', held,
      probeDetail(held, faults, 'null page, null region, sparse region and missing width all name the page or region; valid placement still agrees'),
      'a matching skeleton digest did not prove that the document actually recorded the placement repack said it verified');
  }
  {
    const own: unknown = JSON.parse('{"constructor":1,"__proto__":2}');
    const faults: string[] = [];
    for (const [a, b, expected] of [
      [own, {}, ['constructor: 1 in the input, absent from the rebuild', '__proto__: 2 in the input, absent from the rebuild']],
      [{}, own, ['constructor: absent from the input, 1 in the rebuild', '__proto__: absent from the input, 2 in the rebuild']],
      [[null], Array(1), ['[0]: null in the input, absent from the rebuild']],
      [JSON.parse('1e999'), null, ['the top level: Infinity in the input, null in the rebuild']],
      [{ a: 1, 'a\na': 2 }, { 'a\na': 2, a: 1 }, ['the top level: keys in the order ["a","a\\na"] in the input and ["a\\na","a"] in the rebuild']],
    ] as const) {
      try {
        const diff = skeletonDifferences(a, b, Infinity);
        if (diff.total !== expected.length || JSON.stringify(diff.lines) !== JSON.stringify(expected)) faults.push(JSON.stringify(diff));
      } catch (err) {
        faults.push(String(err));
      }
    }
    if (skeletonDifferences(own, JSON.parse('{"constructor":1,"__proto__":2}'), 1).total !== 0) faults.push('equal own fields differ');
    const held = faults.length === 0;
    say('RPK28_SKELETON_DIFF_NAMES_OWN_KEYS_ARRAY_HOLES_AND_NUMERIC_OVERFLOW', held,
      probeDetail(held, faults, 'own prototype-shaped names are added or removed, sparse positions and overflow differ from null, and newline keys keep their order'),
      'check (b) must name the changed values and paths it prints under --accept-skeleton-differences');
  }
  {
    const faults: string[] = [];
    for (const [label, stage] of [['empty', ',0,640,700'], ['space', '0,   ,640,700']]) {
      const out = join(work, `stage-${label}-out`);
      const run = repack(`stage-${label}`, ['cli_core.ts', 'repack', nodIn, '--out', out, '--stage', stage]);
      const expected = `--stage is ${JSON.stringify(stage)}; give four numbers, x,y,width,height`;
      if (run.status !== 2 || !run.stderr.includes(expected) || run.made !== null || existsSync(out)) {
        faults.push(`${label}: exit ${run.status}, work made=${run.made !== null}, ${run.stderr.split('\n')[0]}`);
      }
    }
    const held = faults.length === 0;
    say('RPK29_STAGE_FLAG_REFUSES_EMPTY_OR_WHITESPACE_COORDINATES_BEFORE_READING_THE_BUILD', held,
      probeDetail(held, faults, 'both malformed --stage flags exit 2 with the four-number diagnostic and make no directory'),
      'a missing coordinate is not an authored zero, and a malformed flag should be refused before ingest reads the stage');
  }
}
