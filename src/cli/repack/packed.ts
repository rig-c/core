import { parseAtlasText } from '../../atlas/reader.ts';
import { MODEL_DOCUMENT_FILE } from '../../model.ts';
import { atlasRefusals, type InputPage } from '../../repack/atlas-refusals.ts';
import { RepackError } from '../../repack/contract.ts';
import { skeletonDifferences } from '../../repack/comparisons.ts';
import { liftAtlas, type Lift, polygonOwnedTexels, regionDifferences } from '../../repack/regions.ts';
import { resolveWrittenPath } from '../../written_path.ts';
import { type BuildGate, type BuildReport, writeBuildReport } from '../build_command.ts';
import { parseJsonNamed } from '../cut_inputs.ts';
import { copyFileSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ACCEPT_FLAG } from './options.ts';
import { SKELETON_DIFFERENCES_SHOWN, skeletonHead, stagedBuild } from './rebuild.ts';

/** The three files besides the pages that every repacked build is, in the order `runBuild` writes them. */
const BUILD_TEXTS = ['skeleton.json', 'skeleton.atlas', MODEL_DOCUMENT_FILE] as const;

/** The pages and the atlas against the input's: a line saying which are byte-identical. */
function pagesLine(inputAtlas: string, inputPages: readonly InputPage[], outAtlas: string, buildDir: string, outPages: readonly string[]): string {
  const inputBytes = new Map(inputPages.map((p) => [p.page.name, p.path]));
  const same = outPages.filter((name) => {
    const from = inputBytes.get(name);
    return from !== undefined && readFileSync(from).equals(readFileSync(resolveWrittenPath(buildDir, name)));
  });
  if (inputAtlas === outAtlas && same.length === outPages.length && outPages.length === inputPages.length) {
    return `  ..    pages  skeleton.atlas and all ${outPages.length} page(s) byte-identical to the input's — these settings pack these regions as the input was packed`;
  }
  return (
    `  ..    pages  skeleton.atlas ${inputAtlas === outAtlas ? 'byte-identical to' : 'differs from'} the input's; ${same.length} of ${outPages.length} page(s) byte-identical to the input's page of the same name ` +
    `(the input had ${inputPages.length}) — pages move under other pack settings; what (a) holds is every region`
  );
}

/** Check the staged pack and write it once the gate, pixels and skeleton agree. */
export function writePackedBuild(c: {
  gate: BuildGate;
  record: BuildReport | null;
  packing: Record<string, string>;
  accepting: boolean;
  skeletonPath: string;
  skeletonText: string;
  atlasText: string;
  inputPages: readonly InputPage[];
  lifted: Lift;
  out: string;
  rigPath: string;
  motionPath: string;
  buildDir: string;
}): void {
  const { gate, record, packing, accepting, skeletonPath, skeletonText, atlasText, inputPages, lifted, out, rigPath, motionPath, buildDir } = c;

  // (c) `build --pack` through the entry's own gate. It returns only green; a red gate exits from inside it.
  stagedBuild({ rig: rigPath, motion: motionPath, out: buildDir, pack: 'true', ...packing }, gate, record);

  // (a) and (b), both before the first write.
  const outAtlas = readFileSync(join(buildDir, 'skeleton.atlas'), 'utf8');
  const repacked = atlasRefusals(parseAtlasText(outAtlas), buildDir);
  if (repacked.refusals.length > 0) {
    throw new Error(`internal: the repacked atlas is one this command would refuse to lift:\n${repacked.refusals.join('\n')}`);
  }
  const outSkeleton = readFileSync(join(buildDir, 'skeleton.json'), 'utf8');
  const owned = packing['pack-shape'] === 'polygon' ? polygonOwnedTexels(outSkeleton, lifted.parts, Number(packing.padding)) : undefined;
  const regions = regionDifferences(lifted.parts, liftAtlas(repacked.pages).parts, owned);
  const lost: string[] = [];
  if (regions.differences.length > 0) lost.push(`(a) ${regions.differences.length} region(s) are not pixel-identical to the input's:`, ...regions.differences.map((d) => `  ${d}`));
  else {
    console.log(
      `  ..    check  (a) regions: ${regions.identical} of ${lifted.parts.size} pixel-identical, by name, to the same region lifted off the input's pages — ` +
        (regions.byFootprint === 0
          ? 'each over its whole rectangle'
          : `${regions.identical - regions.byFootprint} over the whole rectangle, ${regions.byFootprint} that only meshes draw over the footprint a polygon page keeps as its own (the rest of its rectangle may hold a neighbour, by design)`),
    );
  }
  if (outSkeleton === skeletonText) {
    console.log(
      "  ..    check  (b) skeleton.json: byte-identical to the input's — the pack owns none of it" +
        (accepting ? `; --${ACCEPT_FLAG} accepted nothing, because there was nothing to accept` : ''),
    );
  } else {
    // Accepted, every path is printed: an accepted difference nobody is shown is the silence the check exists to remove.
    const diff = skeletonDifferences(parseJsonNamed(skeletonText, skeletonPath), parseJsonNamed(outSkeleton, join(buildDir, 'skeleton.json')), accepting ? Infinity : SKELETON_DIFFERENCES_SHOWN);
    const head = skeletonHead(diff.total, skeletonText, outSkeleton);
    if (accepting) {
      console.log(`  ..    check  (b) ${head}, accepted by --${ACCEPT_FLAG} — the output's skeleton is this rigc's rebuild, not the input's bytes:`);
      for (const line of diff.lines) console.log(`  ..             ${line}`);
    } else {
      lost.push(
        `(b) ${head}, which the pack does not own${diff.total > diff.lines.length ? ` (the first ${diff.lines.length})` : ''}:`,
        ...diff.lines.map((d) => `  ${d}`),
        '  a repack changes where regions sit and nothing in the skeleton; this skeleton is not what this rigc writes from what it states. ' +
          `--${ACCEPT_FLAG} writes the rebuild anyway — the skeleton this rigc writes from what the input states, every difference listed — ` +
          'with check (a) and the gate exactly as they are; a build written before 2.2.0, whose header was the stage, differs here in its header box and nowhere else',
      );
    }
  }
  if (lost.length > 0) throw new RepackError(`the repack lost something, so nothing was written to ${out}:\n${lost.map((l) => `  ${l}`).join('\n')}`);
  console.log('  ..    check  (c) gate: green — the report above, on the compile and on the packed pair');

  const outParsed = parseAtlasText(outAtlas);
  const outPages = outParsed.pages.map((p) => p.name);
  const staged = readdirSync(buildDir).sort();
  const expected = [...BUILD_TEXTS, ...outPages].sort();
  if (staged.join('\n') !== expected.join('\n')) throw new Error(`internal: the staged build holds [${staged.join(', ')}], not [${expected.join(', ')}]`);
  console.log(pagesLine(atlasText, inputPages, outAtlas, buildDir, outPages));

  mkdirSync(out, { recursive: true });
  const copyStaged = (from: string, name: string): void => {
    const to = join(out, name);
    copyFileSync(from, to);
    console.log(`rigc: wrote ${to}`);
  };
  for (const name of outPages) copyStaged(resolveWrittenPath(buildDir, name), name);
  for (const name of BUILD_TEXTS) copyStaged(join(buildDir, name), name);
  if (record !== null) writeBuildReport(record);
  console.log(gate.look(out));
}
