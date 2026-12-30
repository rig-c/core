import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { probeDetail } from '../../support/report.ts';
import { withoutAtlasRects, withoutPages } from '../../support/emit-hash-helpers.ts';
import { modelDocument } from '../../../src/model.ts';
import { type CompileResult } from '../../../src/types.ts';
import { pageTrimLeaves, ATLAS_RECT_KEYS, rectOfRecord, leafDifferences, documentRegions } from './rectangles.ts';
import { writeRectProbe, buildRectProbe, type AtlasContext } from './probe.ts';

export function checkTrim({ greenOf, say }: AtlasContext): void {
  // --- MG01: one rig, two packs differing in one trim: the Spine file identical, the documents differ by the rectangle --
  {
    const probes: string[] = [];
    let detail = '';
    const pairProbe = writeRectProbe({ badge: { path: 'badge', width: 32, height: 32 } });
    const pair = [pairProbe.trimmed, pairProbe.untrimmed].map((pack, i) => buildRectProbe(pairProbe, join(pairProbe.dirs.dir, `pack${i}`), pack));
    if (greenOf('trimmed-badge', pair[0], probes) && greenOf('untrimmed-badge', pair[1], probes)) {
      const a = pair[0].built;
      const b = pair[1].built;
      if (a.skeletonText !== b.skeletonText) probes.push('skeleton.json differs between the two packs — the pair measures nothing about the document');
      const docA = JSON.parse(modelDocument(a.model, a.skeletonText, a.atlasText)) as unknown;
      const docB = JSON.parse(modelDocument(b.model, b.skeletonText, b.atlasText)) as unknown;
      const differ = leafDifferences(docA, docB);
      // The trim lives in the pack, so since issue #1016 the page's own region moves with the record's rectangle.
      const pageLeaves = pageTrimLeaves(docA, 'badge');
      const expected = [...['width', 'height', 'offsetX', 'offsetY'].map((k) => `.skins[0].attachments.badge.badge.atlas.${k}`), ...pageLeaves];
      if (pageLeaves.length !== 4 || JSON.stringify(differ) !== JSON.stringify(expected)) probes.push(`the documents differ at [${differ.join(', ')}], not exactly [${expected.join(', ')}]`);
      const stripOf = (r: CompileResult): string | null => { const unpaged = withoutPages(modelDocument(r.model, r.skeletonText, r.atlasText)); return unpaged === null ? null : withoutAtlasRects(unpaged); };
      const stripA = stripOf(a);
      if (stripA === null || stripA !== stripOf(b)) probes.push('with the rectangles and the pages removed the two documents still differ');
      const badgeOf = (doc: unknown): string => rectOfRecord(documentRegions(doc).find((r) => r.region === 'badge')?.record.atlas);
      detail = `a region naming no image, resolved through "badge" of two packs that differ in its trim alone: skeleton.json byte-identical (${a.skeletonText.length} bytes); the documents differ at exactly ${differ.length} leaves, badge's atlas ${badgeOf(docA)} against ${badgeOf(docB)} (${ATLAS_RECT_KEYS.join(', ')}) and the same four numbers of its region in \`pages\` (${pageLeaves[0] ?? '?'}…); with the rectangles and the pages removed, byte-identical — which is what the two documents were before issue #935`;
    }
    rmSync(pairProbe.dirs.dir, { recursive: true, force: true });
    const ok = probes.length === 0;
    say(
      'MG01_TWO_PACKS_DIFFERING_IN_ONE_TRIM_WRITE_ONE_SKELETON_AND_TWO_DOCUMENTS_THAT_DIFFER_IN_THAT_TRIM_ALONE',
      ok,
      probeDetail(ok, probes, detail),
      'issue #935: before it, two packs differing only in a region\'s trim wrote byte-identical skeleton.json AND skeleton.model.json while spine-core posed the region\'s corners apart (issue #931\'s build pair: 11.925 world units), so no core reading the document could tell the two rigs apart',
    );
  }
}
