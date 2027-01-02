/**
 * Reading, comparing, and formatting verdicts for `render-hashes/1` documents.
 */
import { existsSync, readFileSync } from 'node:fs';
import { HashesInputError, readRecipes, recipesOfValue, type Recipe } from '../emit_hashes.ts';
import { renderHashesText } from './format.ts';
import {
  byCodeUnit,
  FRAMING_KEYS,
  RENDER_BASE_COMMAND,
  RENDER_HASHES_SPEC,
  type Framing,
  type RenderFile,
  type RenderHashesDocument,
  type RenderRow,
} from './types.ts';

const isHash = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{64}$/.test(v);

function isValidFraming(f: unknown): f is Framing | null {
  if (f === null) return true;
  if (typeof f !== 'object' || f === undefined) return false;
  const rec = f as Record<string, unknown>;
  if (!FRAMING_KEYS.every((k) => typeof rec[k] === 'number' && Number.isFinite(rec[k]))) return false;
  return (
    (rec.scale as number) > 0 &&
    Number.isSafeInteger(rec.pixelWidth) &&
    (rec.pixelWidth as number) > 0 &&
    Number.isSafeInteger(rec.pixelHeight) &&
    (rec.pixelHeight as number) > 0
  );
}

/** A `render-hashes/1` document, every malformed field named in one refusal. */
export function readRenderHashes(path: string): RenderHashesDocument {
  if (!existsSync(path)) throw new HashesInputError(`no such file ${path}`);
  let value: unknown;
  try {
    value = JSON.parse(readFileSync(path, 'utf8'));
  } catch (err) {
    throw new HashesInputError(`${path}: not JSON — ${(err as Error).message}`);
  }
  const record = (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>;
  if (record.spec !== RENDER_HASHES_SPEC) throw new HashesInputError(`${path}: spec is ${JSON.stringify(record.spec ?? value)}, not ${JSON.stringify(RENDER_HASHES_SPEC)}`);
  const problems: string[] = [];
  if (!Array.isArray(record.render) || !record.render.every((a) => typeof a === 'string')) problems.push('render is not an array of strings');
  if (!Array.isArray(record.recipes)) problems.push('recipes is not an array');
  // The recipes half is `emit_hashes.ts`'s reader, so one name cannot mean two
  // shapes of recipe in the two tools.
  let recipes: Recipe[] = [];
  if (problems.length === 0) {
    try {
      recipes = recipesOfValue(record.recipes, path, true);
    } catch (err) {
      if (!(err instanceof HashesInputError)) throw err;
      problems.push(err.message);
    }
  }
  const rows: RenderRow[] = [];
  (Array.isArray(record.recipes) ? record.recipes : []).forEach((entry, i) => {
    const e = (typeof entry === 'object' && entry !== null ? entry : {}) as Record<string, unknown>;
    const recipe = recipes.find((r) => r.name === e.name);
    const exitsOk = Array.isArray(e.exits) && e.exits.every((x) => x === null || Number.isSafeInteger(x));
    if (!exitsOk) problems.push(`recipes[${i}].exits is not an array of integers or null`);
    if (!(e.renderExit === null || Number.isSafeInteger(e.renderExit))) problems.push(`recipes[${i}].renderExit is not an integer or null`);
    const framingOk = isValidFraming(e.framing);
    if (!framingOk) problems.push(`recipes[${i}].framing is not null or { ${FRAMING_KEYS.join(', ')} }`);
    const files: RenderFile[] = [];
    const seenPaths = new Set<string>();
    if (!Array.isArray(e.files)) problems.push(`recipes[${i}].files is not an array`);
    else {
      e.files.forEach((x, j) => {
        const file = (typeof x === 'object' && x !== null ? x : {}) as Record<string, unknown>;
        const px = (typeof file.pixels === 'object' && file.pixels !== null ? file.pixels : null) as Record<string, unknown> | null;
        const bytesOk =
          file.size === undefined && file.sha256 === undefined
            ? null
            : Number.isSafeInteger(file.size) && (file.size as number) >= 0 && isHash(file.sha256);
        const pixelsOk =
          file.pixels === undefined
            ? null
            : px !== null &&
              Number.isSafeInteger(px.width) &&
              (px.width as number) > 0 &&
              Number.isSafeInteger(px.height) &&
              (px.height as number) > 0 &&
              isHash(px.sha256);
        if (typeof file.path !== 'string' || bytesOk === false || pixelsOk === false || (bytesOk === null && pixelsOk === null)) {
          problems.push(`recipes[${i}].files[${j}] is not { path, size, sha256 } and/or { path, pixels: { width, height, sha256 } }`);
          return;
        }
        if (seenPaths.has(file.path)) {
          problems.push(`recipes[${i}].files[${j}] duplicates path ${JSON.stringify(file.path)}`);
          return;
        }
        seenPaths.add(file.path);
        files.push({
          path: file.path,
          ...(bytesOk === true ? { size: file.size as number, sha256: file.sha256 as string } : {}),
          ...(pixelsOk === true && px !== null ? { pixels: { width: px.width as number, height: px.height as number, sha256: px.sha256 as string } } : {}),
        });
      });
    }
    if (recipe !== undefined && exitsOk && framingOk) {
      rows.push({ ...recipe, exits: e.exits as Array<number | null>, renderExit: (e.renderExit as number | null) ?? null, framing: (e.framing as Framing | null) ?? null, files });
    }
  });
  if (problems.length > 0) throw new HashesInputError(`${path}: not a ${RENDER_HASHES_SPEC} document — ${problems.join('; ')}`);
  return { spec: RENDER_HASHES_SPEC, render: record.render as string[], recipes: rows.sort((a, b) => byCodeUnit(a.name, b.name)) };
}

/** The recipes a `run` executes: a recipes file, an `emit-hashes/1` document, or a `render-hashes/1` one. */
export function recipesFrom(path: string): Recipe[] {
  if (existsSync(path)) {
    let spec: unknown;
    try {
      const parsed: unknown = JSON.parse(readFileSync(path, 'utf8'));
      spec = typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>).spec : undefined;
    } catch {
      spec = undefined;
    }
    if (spec === RENDER_HASHES_SPEC) return readRenderHashes(path).recipes.map(({ name, stage, commands }) => ({ name, stage, commands }));
  }
  return readRecipes(path);
}

export interface RenderComparison {
  identical: boolean;
  /** Per row, the PNGs whose bytes differ while their pixels agree — the encoder, not the render. */
  encodingOnly: Array<{ name: string; files: string[] }>;
  recipes: number;
  files: number;
  onlyA: string[];
  onlyB: string[];
  differ: Array<{ name: string; findings: string[] }>;
}

function short(hash: string | undefined): string {
  return hash === undefined ? '(none)' : hash.slice(0, 12);
}

/**
 * One file present on both sides: `null` when they agree on every hash they
 * both carry, `'encoding'` when the bytes differ and the pixels agree, else
 * the finding. Pixels decide a PNG whenever both sides carry them.
 */
function fileVerdict(f: RenderFile, g: RenderFile): string | 'encoding' | null {
  const bytesBoth = f.sha256 !== undefined && g.sha256 !== undefined;
  const bytesDiffer = bytesBoth && (f.sha256 !== g.sha256 || f.size !== g.size);
  if (f.pixels !== undefined && g.pixels !== undefined) {
    const p = f.pixels;
    const q = g.pixels;
    if (p.width !== q.width || p.height !== q.height || p.sha256 !== q.sha256) {
      return `${f.path} differs: pixels ${p.width}x${p.height} ${short(p.sha256)} in A, ${q.width}x${q.height} ${short(q.sha256)} in B`;
    }
    return bytesDiffer ? 'encoding' : null;
  }
  if (!bytesBoth) return `${f.path} carries no hash both sides hold (bytes on one, pixels on the other) — nothing to compare`;
  return bytesDiffer ? `${f.path} differs: ${f.size} bytes ${short(f.sha256)} in A, ${g.size} bytes ${short(g.sha256)} in B` : null;
}

/** Two documents; throws HashesInputError when they cannot be compared. */
export function compareRenderHashes(a: RenderHashesDocument, b: RenderHashesDocument): RenderComparison {
  if (JSON.stringify(a.render) !== JSON.stringify(b.render)) {
    throw new HashesInputError(`the two documents ran different renders — ${JSON.stringify(a.render)} in A, ${JSON.stringify(b.render)} in B`);
  }
  const inA = new Map(a.recipes.map((r) => [r.name, r]));
  const inB = new Map(b.recipes.map((r) => [r.name, r]));
  const mismatched = a.recipes
    .filter((ra) => {
      const rb = inB.get(ra.name);
      return rb !== undefined && JSON.stringify([ra.stage, ra.commands]) !== JSON.stringify([rb.stage, rb.commands]);
    })
    .map((ra) => `recipe ${JSON.stringify(ra.name)}`);
  if (mismatched.length > 0) {
    throw new HashesInputError(`the two documents come from different recipe sets — ${mismatched.length} name(s) stand for different builds: ${mismatched.join(', ')}`);
  }
  const onlyA = a.recipes.filter((r) => !inB.has(r.name)).map((r) => r.name);
  const onlyB = b.recipes.filter((r) => !inA.has(r.name)).map((r) => r.name);
  const differ: RenderComparison['differ'] = [];
  const encodingOnly: RenderComparison['encodingOnly'] = [];
  let files = 0;
  for (const ra of a.recipes) {
    const rb = inB.get(ra.name);
    if (rb === undefined) continue;
    files += ra.files.length;
    const findings: string[] = [];
    const encoded: string[] = [];
    if (JSON.stringify(ra.exits) !== JSON.stringify(rb.exits)) findings.push(`build exit codes ${JSON.stringify(ra.exits)} in A, ${JSON.stringify(rb.exits)} in B`);
    if (ra.renderExit !== rb.renderExit) findings.push(`render exit ${String(ra.renderExit)} in A, ${String(rb.renderExit)} in B`);
    if ((ra.framing === null) !== (rb.framing === null)) findings.push(`framing ${JSON.stringify(ra.framing)} in A, ${JSON.stringify(rb.framing)} in B`);
    else if (ra.framing !== null && rb.framing !== null) {
      for (const k of FRAMING_KEYS) {
        if (!Object.is(ra.framing[k], rb.framing[k])) findings.push(`framing ${k} ${ra.framing[k]} in A, ${rb.framing[k]} in B`);
      }
    }
    const fa = new Map(ra.files.map((f) => [f.path, f]));
    const fb = new Map(rb.files.map((f) => [f.path, f]));
    for (const f of ra.files) {
      const g = fb.get(f.path);
      if (g === undefined) findings.push(`${f.path} only in A${f.size === undefined ? '' : ` (${f.size} bytes)`}`);
      else {
        const verdict = fileVerdict(f, g);
        if (verdict === 'encoding') encoded.push(`${f.path}: bytes differ (${f.size} bytes ${short(f.sha256)} in A, ${g.size} bytes ${short(g.sha256)} in B), pixels identical`);
        else if (verdict !== null) findings.push(verdict);
      }
    }
    for (const g of rb.files) if (!fa.has(g.path)) findings.push(`${g.path} only in B${g.size === undefined ? '' : ` (${g.size} bytes)`}`);
    if (findings.length > 0) differ.push({ name: ra.name, findings });
    if (encoded.length > 0) encodingOnly.push({ name: ra.name, files: encoded });
  }
  const identical = onlyA.length === 0 && onlyB.length === 0 && differ.length === 0;
  return { identical, encodingOnly, recipes: a.recipes.length - onlyA.length, files, onlyA, onlyB, differ };
}

/** A DIFF row names at most this many files, then says how many more; the framing and exit lines are never cut. */
const FILES_SHOWN = 12;

export function renderComparisonLines(c: RenderComparison): string[] {
  const lines: string[] = [];
  for (const d of c.differ) {
    lines.push(`  DIFF  ${d.name}`);
    const fileLines: string[] = [];
    const other: string[] = [];
    for (const f of d.findings) {
      if (f.startsWith('render/') || f.startsWith('extra/')) fileLines.push(f);
      else other.push(f);
    }
    for (const f of other) lines.push(`          ${f}`);
    for (const f of fileLines.slice(0, FILES_SHOWN)) lines.push(`          ${f}`);
    if (fileLines.length > FILES_SHOWN) lines.push(`          … and ${fileLines.length - FILES_SHOWN} more file(s) that differ`);
  }
  for (const e of c.encodingOnly) {
    lines.push(`  BYTES  ${e.name}`);
    for (const f of e.files.slice(0, FILES_SHOWN)) lines.push(`          ${f}`);
    if (e.files.length > FILES_SHOWN) lines.push(`          … and ${e.files.length - FILES_SHOWN} more PNG(s) whose bytes differ and pixels agree`);
  }
  for (const name of c.onlyA) lines.push(`  ONLY-A  ${name}`);
  for (const name of c.onlyB) lines.push(`  ONLY-B  ${name}`);
  const encoded = c.encodingOnly.reduce((n, e) => n + e.files.length, 0);
  if (c.identical && encoded === 0) lines.push(`IDENTICAL — ${c.recipes} recipe(s), ${c.files} file(s), every exit code, framing number, size and hash equal`);
  else if (c.identical) {
    lines.push(
      `IDENTICAL IN PIXELS — ${c.recipes} recipe(s), ${c.files} file(s): every exit code, framing number and pixel equal; ` +
        `${encoded} PNG(s) in ${c.encodingOnly.length} recipe(s) differ in their bytes only — the encoder, not the render`,
    );
  } else {
    const parts = [
      `${c.differ.length} of ${c.recipes} shared recipe(s) differ${c.differ.length > 0 ? ` (${c.differ.map((d) => d.name).join(', ')})` : ''}`,
      ...(c.onlyA.length > 0 ? [`${c.onlyA.length} only in A`] : []),
      ...(c.onlyB.length > 0 ? [`${c.onlyB.length} only in B`] : []),
    ];
    lines.push(`DIFF — ${parts.join('; ')}`);
  }
  return lines;
}

/** The file at `file` against `fresh` (a `pixelsOnly` run): CURRENT only when byte-identical to what `base` writes. */
export function renderBaseVerdict(file: string, shown: string, fresh: RenderHashesDocument, command: string = RENDER_BASE_COMMAND): { current: boolean; lines: string[] } {
  const files = fresh.recipes.reduce((n, r) => n + r.files.length, 0);
  const refresh = `regenerate it with \`${command}\` in the same change, and say in the pull request which rows moved and why`;
  if (!existsSync(file)) return { current: false, lines: [`STALE — there is no base at ${shown}; ${refresh}`] };
  if (readFileSync(file, 'utf8') === renderHashesText(fresh)) {
    return { current: true, lines: [`CURRENT — ${shown} is byte-identical to a fresh render of the gallery's ${fresh.recipes.length} recipe(s): ${files} PNG(s), every pixel hash equal`] };
  }
  const lines: string[] = [];
  try {
    const c = compareRenderHashes(readRenderHashes(file), fresh);
    if (c.identical) lines.push(`  ${shown} agrees with this tree on every exit code and pixel hash, but not in its bytes: it was not written by \`${command}\``);
    else lines.push(...renderComparisonLines(c).filter((l) => l.startsWith('  ')));
  } catch (err) {
    if (!(err instanceof HashesInputError)) throw err;
    lines.push(`  ${err.message}`);
  }
  lines.push(`STALE — ${shown} is not what \`${command}\` writes on this tree (A = the file, B = this tree); a change that moves a gallery render's bytes on purpose must ${refresh}`);
  return { current: false, lines };
}
