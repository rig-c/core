import { isAbsolute, join } from 'node:path';
import { ATLAS_SCALE_LINE } from '../model.ts';
import { resolveWrittenPath } from '../written_path.ts';

/** Keep render's join semantics for page names, including absolute-looking names. */
export function atlasPagePath(atlasDir: string, name: string): string {
  return isAbsolute(name) ? join(atlasDir, name) : resolveWrittenPath(atlasDir, name);
}

/**
 * The `scale:` values an atlas text declares, read off the text.
 *
 * ⚠️ Off the text, and reluctantly: `TextureAtlas` drops the field (its page
 * reader silently ignores every key it has no handler for), because `scale:` is
 * an instruction to whoever *imports* the pack — "the artwork was this much
 * bigger than these texels" — and a runtime has nothing to do with it. It is
 * nevertheless the one line that says a pack is coarser than the drawing it came
 * from, which is exactly the fact a reader of an MAE needs (issue #171), so it is
 * read here rather than left unreported.
 *
 * Narrow on purpose: an indented `scale:` line inside a page block, and nothing
 * else. It is not a second parser for the format and must not grow into one.
 * The line's pattern is `ATLAS_SCALE_LINE` (`src/model.ts`), which the model
 * document reads a page's own `scale:` with (issue #1026) — one pattern, so the
 * figure `check` reports off an atlas and off a document cannot drift apart.
 */
export function atlasScales(atlasText: string): number[] {
  const out: number[] = [];
  for (const line of atlasText.split(/\r\n|\r|\n/)) {
    const m = ATLAS_SCALE_LINE.exec(line);
    if (!m) continue;
    const value = Number(m[1]);
    if (Number.isFinite(value)) out.push(value);
  }
  return out;
}
