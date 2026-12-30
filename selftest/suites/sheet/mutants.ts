import { sheetPackFaults, SHEET_PADDING } from '../../../src/sheet.ts';
import { ORIGIN, type SheetFixture, type PackFixture } from './fixture.ts';

export function checkPackMutants(say: (name: string, ok: boolean, detail: string, why: string) => void, fixture: SheetFixture, packs: PackFixture): void {
  const { stretchUntrimmed } = fixture;
  const { clonePack } = packs;

  // SH07: +1 px shift in spriteSourceSize.x
  {
    const m = clonePack();
    const k0 = m.manifest.frames[0].key;
    m.manifest.frames[0].spriteSourceSize.x += 1;
    m.pages[0].json.frames[k0].spriteSourceSize.x += 1;
    const faults = sheetPackFaults(m.pages, m.manifest, stretchUntrimmed);
    const caught = faults.filter((f) => f.includes(k0) && f.includes('reconstruction mismatch'));
    say(
      'SH07_PLANTED_PLUS_1PX_SPRITE_SOURCE_SIZE_SHIFT_IS_CAUGHT_BY_NAME',
      caught.length > 0,
      caught.length > 0
        ? `+1 px shift in ${k0} spriteSourceSize.x caught: ${caught[0]}`
        : '+1 px shift in spriteSourceSize.x went uncaught',
      ORIGIN,
    );
  }

  // SH08: 1-LSB RGBA corruption on one interior pixel in sheet.png
  {
    const m = clonePack();
    const f0 = m.manifest.frames[0];
    const px = f0.frame.x + Math.floor(f0.frame.w / 2);
    const py = f0.frame.y + Math.floor(f0.frame.h / 2);
    const idx = (py * m.pages[0].plate.width + px) * 4;
    m.pages[0].plate.data[idx] ^= 1;
    const faults = sheetPackFaults(m.pages, m.manifest, stretchUntrimmed);
    const caught = faults.filter((f) => f.includes(f0.key) && f.includes('reconstruction mismatch'));
    say(
      'SH08_PLANTED_1LSB_INTERIOR_PIXEL_CORRUPTION_IS_CAUGHT_BY_NAME',
      caught.length > 0,
      caught.length > 0
        ? `1-LSB flip at sheet.png (${px}, ${py}) inside ${f0.key} caught: ${caught[0]}`
        : '1-LSB interior pixel flip went uncaught',
      ORIGIN,
    );
  }

  // SH09: swapped frame key order (f0001 before f0000)
  {
    const m = clonePack();
    const entries = Object.entries(m.pages[0].json.frames);
    const swapped = [entries[1], entries[0], ...entries.slice(2)];
    const swappedKeys = swapped.map(([k]) => k);
    m.pages[0].json = {
      ...m.pages[0].json,
      frames: Object.fromEntries(swapped),
      animations: { [m.manifest.namespace]: swappedKeys },
    };
    const faults = sheetPackFaults(m.pages, m.manifest, stretchUntrimmed);
    const caught = faults.filter((f) => f.includes('out of chronological order'));
    say(
      'SH09_PLANTED_SWAPPED_FRAME_KEY_ORDER_IS_CAUGHT_BY_NAME',
      caught.length > 0,
      caught.length > 0
        ? `swapped f0001/f0000 in sheet.json frames caught: ${caught[0]}`
        : 'swapped frame key order went uncaught',
      ORIGIN,
    );
  }

  // SH10: overlapping cell placement (intruding into neighbour's 2-px padding)
  {
    const m = clonePack();
    const f0 = m.manifest.frames[0];
    const f1 = m.manifest.frames[1];
    // Place f1 right next to f0 with only 1 px gap (violating 2-px padding on each cell)
    const overlapX = f0.frame.x + f0.frame.w + 1;
    const overlapY = f0.frame.y;
    f1.frame.x = overlapX;
    f1.frame.y = overlapY;
    m.pages[0].json.frames[f1.key].frame.x = overlapX;
    m.pages[0].json.frames[f1.key].frame.y = overlapY;
    const faults = sheetPackFaults(m.pages, m.manifest, stretchUntrimmed);
    const caught = faults.filter((f) => f.includes('padded cells overlap'));
    say(
      'SH10_PLANTED_OVERLAPPING_CELL_PLACEMENT_IS_CAUGHT_BY_NAME',
      caught.length > 0,
      caught.length > 0
        ? `padded-cell overlap between ${f0.key} and ${f1.key} caught: ${caught[0]}`
        : 'overlapping padded cells went uncaught',
      ORIGIN,
    );
  }

  // SH11: out-of-page rectangle
  {
    const m = clonePack();
    const f0 = m.manifest.frames[0];
    const outX = m.pages[0].plate.width - f0.frame.w - SHEET_PADDING + 1;
    f0.frame.x = outX;
    m.pages[0].json.frames[f0.key].frame.x = outX;
    const faults = sheetPackFaults(m.pages, m.manifest, stretchUntrimmed);
    const caught = faults.filter((f) => f.includes('lies outside'));
    say(
      'SH11_PLANTED_OUT_OF_PAGE_CELL_RECTANGLE_IS_CAUGHT_BY_NAME',
      caught.length > 0,
      caught.length > 0
        ? `out-of-page cell on ${f0.key} caught: ${caught[0]}`
        : 'out-of-page cell went uncaught',
      ORIGIN,
    );
  }
}
