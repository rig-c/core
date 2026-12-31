import { Plate } from '../../../tools/plate.ts';
import {
  buildSheetSet, sheetPackFaults, SHEET_PADDING, SHEET_PAGE_SIZE, SheetInvariantError,
  SheetUsageError, trimTransparentFrame, verifySheetPack, type SheetSetPack,
} from '../../../src/sheet.ts';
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

  checkSheetBoundaries(say);
}

// Blank frames make malformed cells indistinguishable from valid cells by
// pixels alone. Keep both frames on one page so we can also break membership.
function blankPack(): SheetSetPack {
  return buildSheetSet({
    rigName: 'constructor', setName: '__proto__', animation: '__proto__', fps: 12, maxSide: 8,
    viewport: { minX: 1, minY: 1, maxX: 9, maxY: 9, width: 8, height: 8, scale: 1 },
    frames: [{ index: 0, time: 0, pieces: [] }, { index: 1, time: 1 / 12, pieces: [] }],
    atlasPages: new Map(),
    pageEdges: 'free',
  });
}

function checkSheetBoundaries(say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  const why = 'issue #1968: sheet verification must cover every rendered frame even when the canvas is transparent';
  const badSizes: string[] = [];
  for (const width of [0, NaN, 0.5]) {
    try {
      trimTransparentFrame(new Plate(width, 1));
      badSizes.push(`${width}x1 accepted`);
    } catch (error) {
      if (!(error instanceof SheetUsageError && error.message.includes(`trim source is ${width}x1, required positive`))) {
        badSizes.push(String(error));
      }
    }
  }
  say('SH26_INVALID_TRIM_DIMENSIONS_ARE_NOT_EMPTY_SENTINELS', badSizes.length === 0,
    badSizes.join(', ') || 'zero, nonfinite and fractional widths refused by value', why);

  function refusal(mutate: (pack: SheetSetPack) => void, ...required: string[]): string[] {
    const pack = blankPack();
    mutate(pack);
    try {
      verifySheetPack(pack.pages, pack.manifest, pack.untrimmedPlates, pack.setName);
      return [`accepted, expected ${required.join(', ')}`];
    } catch (error) {
      if (error instanceof SheetInvariantError && required.every(part => error.message.includes(part))) return [];
      return [`expected ${required.join(', ')}, got ${String(error)}`];
    }
  }
  function check(name: string, ...problems: string[][]): void {
    const failures = problems.flat();
    say(name, failures.length === 0, failures.join(' / ') || `${problems.length} named refusal(s)`, why);
  }
  check('SH27_MISSING_REFERENCE_CANNOT_SKIP_RECONSTRUCTION',
    refusal(p => { delete p.untrimmedPlates[1]; }, 'expectedUntrimmed[1]', 'required a rendered canvas', 'f0001'));
  check('SH28_MANIFEST_CANNOT_RELAX_GUTTER_OR_PAGE_LIMITS',
    refusal(p => { p.manifest.padding = 0; }, `manifest.padding is 0, required ${SHEET_PADDING}`),
    refusal(p => { p.manifest.pageSize *= 2; }, `manifest.pageSize is ${2 * SHEET_PAGE_SIZE}, required ${SHEET_PAGE_SIZE}`));
  check('SH29_ANIMATION_MUST_BE_AN_OWN_KEY',
    refusal(p => {
      const { json } = p.pages[0];
      json.animations = Object.create(json.animations);
    }, 'animations["constructor/__proto__"]', 'missing own key', 'required own frame key array'));
  check('SH30_MANIFEST_PAGE_MEMBERSHIP_AND_ROWS_MUST_BE_COMPLETE',
    refusal(p => {
      const page = p.manifest.pages[0];
      page.frames = [page.frames[0], page.frames[0]];
    }, 'manifest.pages[0].frames', 'required', 'f0001'),
    refusal(p => { delete p.manifest.pages[0]; }, 'manifest.pages[0]', 'required page record'),
    refusal(p => { delete p.manifest.frames[0]; }, 'manifest.frames[0]', 'required frame', 'f0000'));
  check('SH31_NONFINITE_ANCHOR_CANNOT_PASS_DRIFT_CHECK',
    refusal(p => {
      const f = p.manifest.frames[0];
      f.anchor.x = p.pages[f.page].json.frames[f.key].anchor.x = NaN;
    }, 'f0000', 'anchor (NaN,', 'required finite coordinates'));
  check('SH32_EMPTY_FRAME_STILL_NEEDS_POSITIVE_CELL_DIMENSIONS',
    ...[0, -1, NaN].map(width => refusal(p => {
      const f = p.manifest.frames[0];
      const row = p.pages[f.page].json.frames[f.key];
      f.frame.w = f.spriteSourceSize.w = row.frame.w = row.spriteSourceSize.w = width;
    }, 'f0000', `${width}x1`, 'positive safe integer pixel dimensions')));
  check('SH33_NONFINITE_FRAME_TIME_CANNOT_SERIALIZE_AS_NULL',
    refusal(p => { p.manifest.frames[0].time = Infinity; }, 'manifest.frames[0].time is Infinity', 'required finite seconds'));
  check('SH34_SAMPLED_AND_TABLE_COUNTS_MUST_MATCH_THE_MANIFEST',
    refusal(p => { p.manifest.sampled++; }, 'manifest.sampled is 3', 'required a matching positive count'),
    refusal(p => {
      p.manifest.frames.pop();
      p.untrimmedPlates.pop();
      p.manifest.sampled--;
      p.manifest.duration = 0;
    }, 'sheet tables have 2 distinct frame keys', 'required 1'));
}
