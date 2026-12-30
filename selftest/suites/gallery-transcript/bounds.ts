import { floorProbes } from '../../support/floor-probes.ts';
import { type GalleryBlock } from '../../support/transcript-readers.ts';

export function plantIntoReadme(readme: string, block: GalleryBlock, edited: string[]): string {
  const raw = readme.split('\n');
  return [...raw.slice(0, block.line), ...edited, ...raw.slice(block.line + block.lines.length)].join('\n');
}

/** The bounds GT05 formerly kept outside its failure list; each falling term now names its reading (issue #1447). */
export function refusalRecipeBoundFaults(read: { recipeBlocks: number; notDragged: number; elisionProbes: number; namedHeads: number; namedTags: number }): string[] {
  return [
    ...floorProbes([
      [read.recipeBlocks, 4, `${read.recipeBlocks} verified refusal recipe block(s)`],
      [read.notDragged, 14, `${read.notDragged} stated-command block(s) kept outside the refusal path`],
      [read.elisionProbes, 4, `${read.elisionProbes} path-elision probe(s)`],
      [read.namedHeads, 1, `${read.namedHeads} error head(s) named in gallery/README.md`],
      [read.namedTags, 1, `${read.namedTags} refusal verdict(s) named in gallery/README.md`],
    ], 'so the refusal recipe control did not measure its required population'),
    ...(read.elisionProbes === read.recipeBlocks ? [] : [`${read.elisionProbes} path-elision probe(s) for ${read.recipeBlocks} verified refusal recipe block(s); required one per block`]),
  ];
}
