import { readFileSync, writeFileSync, rmSync, existsSync, cpSync } from 'node:fs';
import { join } from 'node:path';
import { probeDetail } from '../../support/report.ts';
import { parseAtlasText } from '../../../src/atlas.ts';
import { checkRepackBoundaries } from './boundaries.ts';
import { bareBuildCopy, type RepackContext } from './fixtures.ts';

export function checkRefusals(context: RepackContext): void {
  const { work, repack, nodIn, say } = context;
  // --- RPK03..RPK06: what cannot be lifted exactly, refused by name with nothing made ---
  const refusal = (label: string, input: string, wants: string[], extra: readonly string[] = []): string[] => {
    const out = join(work, `${label}-out`);
    const run = repack(label, ['cli.ts', 'repack', input, '--out', out, ...extra]);
    const probes: string[] = [];
    if (run.status !== 1) probes.push(`${label}: exit ${run.status}, not 1`);
    for (const want of wants) if (!run.stderr.includes(want)) probes.push(`${label}: stderr does not name ${JSON.stringify(want)}: ${JSON.stringify(run.stderr.trim().slice(0, 300))}`);
    if (!run.stderr.includes('nothing was written')) probes.push(`${label}: the refusal does not say nothing was written`);
    if (existsSync(out)) probes.push(`${label}: --out ${out} exists after the refusal`);
    if (run.made !== null) probes.push(`${label}: a work directory was made before the refusal (${run.made})`);
    return probes;
  };
  {
    const input = join(work, 'moved');
    cpSync(nodIn, input, { recursive: true });
    const atlasPath = join(input, 'skeleton.atlas');
    const text = readFileSync(atlasPath, 'utf8');
    const first = parseAtlasText(text).regions[0];
    const moved = text.replace(`bounds: ${first.x}, ${first.y},`, `bounds: ${first.x + 1}, ${first.y},`);
    writeFileSync(atlasPath, moved);
    const name = first.name.trim();
    const probes = moved === text ? ['the plant found no bounds line to move'] : refusal('moved', input, [`region "${name}" x: ${first.x + 1} in the atlas, ${first.x} in the document`, 'disagree']);
    const held = probes.length === 0;
    say(
      'RPK03_A_REGION_WHOSE_BOUNDS_MOVED_ONE_TEXEL_AGAINST_ITS_BUILDS_DOCUMENT_IS_REFUSED_BY_NAME',
      held,
      probeDetail(held, probes, `nod's first region "${name}" moved one texel right in the atlas text, beside the build's skeleton.model.json: refused naming the region, both values and the document, exit 1, nothing made`),
      'issue #1169: a lift by bounds that moved is still a plausible part, so the one record of where the build placed each region — the model document beside the pair — is what the atlas is held to',
    );
  }
  {
    const input = bareBuildCopy(nodIn, join(work, 'missing'));
    const pageName = parseAtlasText(readFileSync(join(input, 'skeleton.atlas'), 'utf8')).pages[0].name;
    rmSync(join(input, pageName));
    const probes = refusal('missing', input, [`page "${pageName}" is not on disk`]);
    const held = probes.length === 0;
    say(
      'RPK04_A_PAGE_THE_ATLAS_NAMES_AND_THE_DISK_DOES_NOT_HOLD_IS_REFUSED_BY_NAME',
      held,
      probeDetail(held, probes, `nod's ${pageName} removed from a copy of its three kinds of file: refused naming the page and the path, exit 1, nothing made`),
      'issue #1169: a lift with no page has no texels to read; refusing by name before anything is made is the whole difference from a script',
    );
  }
  {
    const input = bareBuildCopy(nodIn, join(work, 'twice'));
    const atlasPath = join(input, 'skeleton.atlas');
    const parsed = parseAtlasText(readFileSync(atlasPath, 'utf8'));
    const [a, b] = parsed.regions;
    const lines = parsed.lines.slice();
    const at = lines.indexOf(b.name);
    lines[at] = a.name;
    writeFileSync(atlasPath, lines.join('\n'));
    const probes = at < 0 ? ['the plant found no second region line'] : refusal('twice', input, [`region "${a.name.trim()}" is named twice`]);
    const held = probes.length === 0;
    say(
      'RPK05_A_REGION_THE_ATLAS_NAMES_TWICE_IS_REFUSED_BY_NAME',
      held,
      probeDetail(held, probes, `nod's second region renamed "${a.name.trim()}", the first's name: refused naming it, exit 1, nothing made`),
      'issue #1169: one part per name is how the lift hands parts to ingest --art loose, and the runtime draws the first of two regions alike — so the second has no part to become',
    );
  }
  {
    const input = bareBuildCopy(nodIn, join(work, 'scaled'));
    const atlasPath = join(input, 'skeleton.atlas');
    const text = readFileSync(atlasPath, 'utf8');
    const sizeLine = text.split('\n')[1];
    writeFileSync(atlasPath, text.replace(`${sizeLine}\n`, `${sizeLine}\nscale: 0.5\n`));
    const pma = bareBuildCopy(nodIn, join(work, 'pma'));
    writeFileSync(join(pma, 'skeleton.atlas'), text.replace('pma: false', 'pma: true'));
    const pageName = parseAtlasText(text).pages[0].name;
    const probes = [
      ...(sizeLine.startsWith('size:') ? refusal('scaled', input, [`page "${pageName}" states scale: 0.5`, 'rigc\'s packer writes every page at scale 1']) : [`the page's second line is ${JSON.stringify(sizeLine)}, not its size`]),
      ...refusal('pma', pma, [`page "${pageName}" states pma: true`, 'premultiplied']),
    ];
    const held = probes.length === 0;
    say(
      'RPK06_A_PAGE_SCALE_AND_PREMULTIPLIED_ALPHA_ARE_REFUSED_BY_THEIR_REASON',
      held,
      probeDetail(held, probes, `nod's page given scale: 0.5, and separately pma: true: each refused by the fact the repacked atlas would contradict — texels coarser than the drawings, and premultiplied texels read as straight — exit 1, nothing made`),
      'issue #1169: every editor export under examples/ packs at scale 0.4 or 0.5, and rigc\'s packer writes neither a scale nor premultiplied pages, so the shapes the corpus brings that the repacked atlas cannot state are refused rather than silently restated',
    );
  }
  checkRepackBoundaries(context);
}
