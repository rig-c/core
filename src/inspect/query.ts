import { DEFAULT_SHOW, InspectError, type InspectRequest, ON_GRID_FRAMES, SHOW_SPELLINGS, SHOW_WORDS, type ShowWord } from './contract.ts';

// ---------------------------------------------------------------------------
// reading the request against the build
// ---------------------------------------------------------------------------

/**
 * `--show`'s words, refused by name — a word this command does not draw lists
 * every one it does — and the bone `weights:<bone>` names. The bone is checked
 * against the build later, where its roster is known.
 */
export function readShow(raw: string | undefined): { show: ShowWord[]; weightsBone?: string } {
  if (raw === undefined) return { show: [...DEFAULT_SHOW] };
  const words = raw.split(',').map((w) => w.trim()).filter((w) => w !== '');
  if (words.length === 0) throw new InspectError(`--show ${JSON.stringify(raw)} names no view; it takes [${SHOW_SPELLINGS.join(', ')}]`);
  const out: ShowWord[] = [];
  let weightsBone: string | undefined;
  for (const spelled of words) {
    let word = spelled;
    if (spelled === 'weights' || spelled.startsWith('weights:')) {
      const bone = spelled.slice('weights:'.length);
      if (spelled === 'weights' || bone === '') {
        throw new InspectError(`--show ${JSON.stringify(spelled)} needs the bone whose weights it paints: weights:<bone>`);
      }
      word = 'weights';
      weightsBone = bone;
    }
    const known = SHOW_WORDS.find((w) => w === word);
    if (known === undefined) throw new InspectError(`--show ${JSON.stringify(spelled)} is not a view inspect draws; it draws [${SHOW_SPELLINGS.join(', ')}]`);
    if (out.includes(known)) throw new InspectError(`--show names ${JSON.stringify(word)} twice`);
    out.push(known);
  }
  // In the drawing order, so two spellings of one set are one picture and one legend.
  return { show: SHOW_WORDS.filter((w) => out.includes(w)), ...(weightsBone === undefined ? {} : { weightsBone }) };
}

/** `--show` as the legend spells it: the words in drawing order, `weights` with its bone. */
export function showSpelled(request: InspectRequest, weightsBone: string | undefined): string[] {
  return request.show.map((w) => (w === 'weights' ? `weights:${weightsBone ?? ''}` : w));
}

/**
 * `--bone` / `--hide-bone`'s patterns: comma-separated globs, `*` any run of
 * characters and `?` one, matched against a bone's whole name. Checked against
 * the build later, where a pattern that matches no bone is refused.
 */
export function readBonePatterns(flag: string, raw: string | undefined, example = 'bang_*,*_ctl'): string[] | undefined {
  if (raw === undefined) return undefined;
  const patterns = raw.split(',').map((p) => p.trim());
  if (patterns.some((p) => p === '')) throw new InspectError(`--${flag} ${JSON.stringify(raw)}: an empty pattern; it takes globs, comma-separated, e.g. --${flag} '${example}'`);
  return patterns;
}

/** A glob as the regular expression it means: `*` any run, `?` one character, everything else itself, the whole name. */
export function globMatcher(pattern: string): (name: string) => boolean {
  const body = [...pattern].map((c) => (c === '*' ? '.*' : c === '?' ? '.' : c.replace(/[.+^${}()|[\]\\/]/g, '\\$&'))).join('');
  const re = new RegExp(`^${body}$`, 'su');
  return (name) => re.test(name);
}

/** `--at`'s seconds. Their grid frames are checked against the animation later, where its length is known. */
export function readTimes(raw: string | undefined): number[] {
  if (raw === undefined) return [];
  const parts = raw.split(',').map((s) => s.trim());
  const times = parts.map(Number);
  const bad = parts.find((s, i) => s === '' || !Number.isFinite(times[i]) || times[i] < 0);
  if (bad !== undefined) throw new InspectError(`--at ${JSON.stringify(raw)}: ${JSON.stringify(bad)} is not a time in seconds of at least 0`);
  return times;
}

/** `--zoom <name>[:<pad>]`: the name — a bone, a slot or `folds` — and the pad in world units when one is stated. */
export function readZoom(raw: string): { target: string; pad: number | null } {
  const colon = raw.lastIndexOf(':');
  if (colon > 0) {
    const tail = raw.slice(colon + 1);
    const pad = Number(tail);
    if (tail.trim() !== '' && Number.isFinite(pad)) {
      if (pad < 0) throw new InspectError(`--zoom ${JSON.stringify(raw)}: the pad ${tail} is below 0; it is world units on every side`);
      return { target: raw.slice(0, colon), pad };
    }
  }
  if (raw === '') throw new InspectError('--zoom needs a bone or slot name, or folds: --zoom <name|folds>[:<pad>]');
  return { target: raw, pad: null };
}

/** The grid frame `t` names at `fps`, or the refusal naming the two either side. */
export function gridFrame(t: number, fps: number, duration: number, animation: string): number {
  if (!Number.isFinite(t) || t < 0) throw new InspectError(`--at ${t} for "${animation}" must be a finite time at or above 0`);
  if (!Number.isFinite(fps) || fps <= 0) throw new InspectError(`--fps ${fps} for "${animation}" must be positive and finite`);
  const exact = t * fps;
  const frame = Math.round(exact);
  const last = Math.round(duration * fps);
  if (Math.abs(exact - frame) > ON_GRID_FRAMES) {
    const below = Math.floor(exact);
    throw new InspectError(
      `--at ${t} is not on the ${fps} fps frame grid render draws "${animation}" on: the frames either side are ` +
        `${below} (${(below / fps).toFixed(4)}s) and ${below + 1} (${((below + 1) / fps).toFixed(4)}s). Name one of them, or pass --fps for another grid`,
    );
  }
  if (frame > last) {
    throw new InspectError(
      `--at ${t} is past the end of "${animation}": it lasts ${duration}s, frame ${last} (${(last / fps).toFixed(4)}s) at ${fps} fps`,
    );
  }
  return frame;
}
