import { join } from 'node:path';
import { writeFileSync, readFileSync, mkdirSync } from 'node:fs';
import { type reportCase, probeDetail } from '../../support/report.ts';
import { Plate, readPlate } from '../../../tools/plate.ts';
import { measureBuild, regionWindow } from '../../../tools/hull_ceiling.ts';
import { parseAtlasText, extractRegion } from '../../../src/atlas.ts';

export function checkRotation(work: string, say: (...args: Parameters<typeof reportCase>) => void): void {
  // --- HUL06: one drawing at four turns reads the same in every column ---
  {
    const probes: string[] = [];
    let said = '';
    // An L of 12x8: the left 4 columns and the bottom 3 rows, so no turn of it is another.
    const W = 12;
    const H = 8;
    const art = (x: number, y: number): boolean => x < 4 || y >= H - 3;
    const turns = [0, 90, 180, 270];
    try {
      const dir = join(work, 'hul06');
      mkdirSync(dir, { recursive: true });
      const page = new Plate(80, 20);
      const atlas = ['page.png', 'size: 80, 20', 'filter: Linear, Linear', 'pma: false'];
      const attachments: Record<string, Record<string, unknown>> = {};
      const tri = [0, 0, 1, 0, 0, 1];
      turns.forEach((d, i) => {
        const rx = i * 20;
        for (let y = 0; y < H; y++) {
          for (let x = 0; x < W; x++) {
            if (!art(x, y)) continue;
            const px = d === 90 ? rx + y : d === 180 ? rx + W - 1 - x : d === 270 ? rx + H - 1 - y : rx + x;
            const py = d === 90 ? W - 1 - x : d === 180 ? H - 1 - y : d === 270 ? x : y;
            page.set(px, py, [200, 120, 40, 255]);
          }
        }
        atlas.push(`r${d}`, `bounds: ${rx}, 0, ${W}, ${H}`, `offsets: 0, 0, ${W}, ${H}`, `rotate: ${d}`);
        attachments[`s${d}`] = { [`r${d}`]: { type: 'mesh', uvs: tri, hull: 3, triangles: [0, 1, 2], vertices: tri } };
      });
      page.writePng(join(dir, 'page.png'));
      writeFileSync(join(dir, 'skeleton.atlas'), `${atlas.join('\n')}\n`);
      writeFileSync(join(dir, 'skeleton.json'), JSON.stringify({ skeleton: {}, bones: [{ name: 'root' }], skins: [{ name: 'default', attachments }] }));
      // What the drawing holds, counted in the drawing: the art, and the art whose centre is under the
      // triangle (0,0)-(W,0)-(0,H), i.e. x/W + y/H < 1 at the centre.
      let opaque = 0;
      let drawn = 0;
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (art(x, y)) {
        opaque++;
        if ((x + 0.5) / W + (y + 0.5) / H < 1) drawn++;
      }
      const measured = measureBuild(dir);
      const parsed = parseAtlasText(readFileSync(join(dir, 'skeleton.atlas'), 'utf8'));
      const plate = readPlate(join(dir, 'page.png'));
      for (const d of turns) {
        const m = measured.measures.find((x) => x.name === `r${d}`);
        if (m === undefined) {
          probes.push(`no region r${d} measured`);
          continue;
        }
        if (m.opaque !== opaque || m.opaqueDrawn !== drawn || m.silhouette !== opaque || m.meshHull !== (W * H) / 2) {
          probes.push(`rotate ${d}: opaque ${m.opaque}, drawn ${m.opaqueDrawn}, silhouette ${m.silhouette}, hull ${m.meshHull} — not ${opaque}, ${drawn}, ${opaque}, ${(W * H) / 2}`);
        }
        const region = parsed.regions.find((r) => r.name === `r${d}`);
        if (region === undefined) continue;
        const lifted = extractRegion(plate, region);
        const mine = regionWindow(plate, region);
        let differ = 0;
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (lifted.data[(y * W + x) * 4 + 3] !== mine.alpha[y * W + x]) differ++;
        if (differ > 0) probes.push(`rotate ${d}: the window differs from extractRegion's lift in ${differ} texel(s)`);
      }
      said = `an L of ${opaque} texels in a ${W}x${H} drawing at rotate 0, 90, 180 and 270 on one page: every turn reads opaque ${opaque}, drawn ${drawn} under the triangle hull, silhouette ${opaque} and hull ${(W * H) / 2}, and its window equals extractRegion's lift texel for texel`;
    } catch (err) {
      probes.push(`measuring threw: ${(err as Error).message}`);
    }
    const held = probes.length === 0;
    say(
      'HUL06_ONE_DRAWING_AT_FOUR_TURNS_READS_THE_SAME_IN_EVERY_COLUMN_AND_LIFTS_AS_EXTRACTREGION_DOES',
      held,
      probeDetail(held, probes, said),
      'issue #1093: three production rigs read 0 opaque texels under nonzero hulls, and they turn many regions; a turned ' +
        'region is read through a hand-written index map, so the map is held to `extractRegion` — the tree\'s one lift — ' +
        'and the counts to the drawing, at every turn',
    );
  }
}
