/**
 * ### Which region, on which page
 *
 * - A region or mesh draws the atlas region named by its `path`, else its
 *   name — the oracle's `path` cell (`shownRow` in `../index.ts`). The first
 *   region of that name in the file wins (two regions named alike, the first
 *   drawn), and the name is compared as the atlas line spells it: a region
 *   line `art ` is not found as `art`, while CRLF line ends are not part of a
 *   name (`parseAtlasText` splits on them).
 * - A **sequence**'s frame `i` draws `path + (start + i)`, the number padded
 *   with zeros to `digits` (`padStart`): `start` 1 and `digits` 0 when
 *   unstated — a three-frame `x` drew `x1, x2, x3`; `start 8, digits 0` drew
 *   `x8, x9, x10`; `start 99, digits 1` `x99, x100`; `start 5, digits 4`
 *   `x0005, x0006`. The atlas's own `index:` field is not how a frame is
 *   found: regions named `seq` with `index: 1` and `2` loaded as `Region not
 *   found in atlas: seq1`. Each frame draws on its own region's page: a
 *   four-frame series over two pages drew frames 0–1 on the first and 2–3 on
 *   the second, a mesh's frames alike.
 * - The frame drawn is the one the pose shows (`../deform.ts`'s sequence rule,
 *   measured there through a region's corners), or the sequence's `setup` (0
 *   unstated) where no timeline set one.
 * - A **linked mesh** draws its OWN `path`'s region (and its own sequence's
 *   frames — a link stating one drew `l1, l2, l3` from setup frame 2 whatever
 *   its source stated; a link stating none drew its own path) over its
 *   SOURCE's UVs: a link on page `a.png` whose source sat on `b.png` drew
 *   `a.png`, and its uvs were `computeUVs` of its own region over the
 *   source's `regionUVs`.
 * - The page cell is the page's name as `parseAtlasText` trims it — the
 *   runtime's `page.name` for a page line ` p.png ` read `p.png`.
 */

import type { CompiledDocument } from '../index.ts';
import { attachmentRecord, type CoreAttachment } from '../index/attachments.ts';
import { CoreInputError } from '../index/schema.ts';
import type { ShownGeometry } from '../vertices.ts';
import { meshPageUvs, regionPageUvs, type UvLookup, type UvPage, type UvReading, type UvRegion } from './page.ts';
import { frameRegionName, uvSequenceOf, type UvSequences } from './sequences.ts';

/** What `poseUvs` reads besides the pose: the atlas lookup, the document's series, and a plant's reading. */
export interface UvSource {
  lookup: UvLookup;
  sequences: UvSequences;
  reading?: UvReading;
}

/** One row of `uvs`: `[slot, attachment, page, uvs]`, the oracle's row. */
export type CoreUvRow = [string, string, string, Array<number | null>];

/** One drawn attachment resolved to its atlas region: what `poseUvs` maps, and what a census reads. */
export interface DrawnRegion {
  slot: string;
  /** The attachment's name — the row's second cell. */
  name: string;
  kind: 'region' | 'mesh' | 'linkedmesh';
  /** The region name drawn: the path, with the frame's number for a series. */
  region: string;
  /** The series' frame drawn, or `null` for a record with no series. */
  frame: number | null;
  found: { page: UvPage; region: UvRegion };
  /** The attachment's own UVs for a mesh — a linked mesh's source's — or `null` for a region. */
  art: readonly number[] | null;
}

function recordOf(doc: CompiledDocument, skin: string, slot: string, placeholder: string): CoreAttachment | undefined {
  const found = doc.skins.find((entry) => entry.name === skin);
  return found === undefined ? undefined : attachmentRecord(found, slot, placeholder);
}

/**
 * Every slot of `order` showing a region, a mesh or a linked mesh, resolved to
 * the atlas region it draws — the header's *Which region, on which page* — or
 * why the pose is not posed. A region the atlas lacks is refused by name.
 */
export function drawnRegions(doc: CompiledDocument, shown: readonly ShownGeometry[], order: readonly string[], source: UvSource): { drawn: DrawnRegion[] | null; why: string | null } {
  const bySlot = new Map(shown.map((s) => [s.slot, s]));
  const drawn: DrawnRegion[] = [];
  const unmeasured: string[] = [];
  for (const slot of order) {
    const s = bySlot.get(slot);
    if (s === undefined) continue;
    const g = s.geometry;
    if (g.kind !== 'region' && g.kind !== 'mesh' && g.kind !== 'linkedmesh') continue;
    const record = recordOf(doc, s.skin, s.slot, s.placeholder);
    if (record === undefined) throw new CoreInputError(`slot "${s.slot}": skin "${s.skin}" files no record under placeholder "${s.placeholder}" (readModel refuses it first)`);
    const path = record.path ?? s.name;
    const sequence = uvSequenceOf(source.sequences, s.skin, s.slot, s.placeholder);
    if (g.kind === 'linkedmesh' && sequence !== undefined && s.frame !== undefined) {
      const sourceCount = recordOf(doc, g.skin, g.slot, g.source)?.sequenceCount;
      if (sourceCount !== sequence.count) {
        unmeasured.push(`slot "${s.slot}" shows linked mesh "${s.name}", whose own ${sequence.count}-frame series a sequence timeline steps over its source's ${sourceCount ?? 'unstated'} frame(s)`);
        continue;
      }
    }
    const frame = sequence === undefined ? null : (s.frame ?? sequence.setup);
    const name = sequence === undefined || frame === null ? path : frameRegionName(path, sequence, frame);
    const found = source.lookup(name);
    if (found === null) {
      throw new CoreInputError(
        `slot "${s.slot}" shows "${s.name}", which draws atlas region "${name}"${frame === null ? '' : ` (frame ${frame} of its series over "${path}")`}, and the atlas has no region of that name — spine-core refuses to load the pair ("Region not found in atlas")`,
      );
    }
    let art: readonly number[] | null = null;
    if (g.kind === 'mesh') art = g.uvs;
    else if (g.kind === 'linkedmesh') {
      // A linked mesh draws its source's UVs over its own region (the header's *Which region*).
      const from = recordOf(doc, g.skin, g.slot, g.source)?.geometry;
      if (from?.kind !== 'mesh') throw new CoreInputError(`slot "${s.slot}": the linked mesh's source "${g.source}" carries no uvs (readModel refuses it first)`);
      art = from.uvs;
    }
    drawn.push({ slot: s.slot, name: s.name, kind: g.kind, region: name, frame, found, art });
  }
  if (unmeasured.length > 0) return { drawn: null, why: `${unmeasured.join('; ')} — which of the two counts the runtime steps it over was not measured` };
  return { drawn, why: null };
}

/**
 * The `uvs` rows of one pose: `shown` (from `shownAtSetup`/`shownAtSample`) in
 * `order`, the pose's draw order, every number through `round` (the oracle's,
 * `gridRound`) — or why the block is left out. A region the atlas lacks is
 * refused by name.
 */
export function poseUvs(doc: CompiledDocument, shown: readonly ShownGeometry[], order: readonly string[], source: UvSource, round: (v: number) => number | null): { rows: CoreUvRow[] | null; why: string | null } {
  const reading = source.reading ?? {};
  const { drawn, why } = drawnRegions(doc, shown, order, source);
  if (drawn === null) return { rows: null, why };
  const rows = drawn.map((d): CoreUvRow => {
    const uvs = d.art === null ? regionPageUvs(d.found.region, d.found.page, reading) : meshPageUvs(d.found.region, d.found.page, d.art, reading);
    return [d.slot, d.name, d.found.page.name, uvs.map(round)];
  });
  return { rows, why: null };
}
