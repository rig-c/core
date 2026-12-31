import { isObj, type Json, num, str } from './json.ts';
import { agreement, jaccard, measure, sectionOf } from './measures.ts';
import type { DiffReported, DiffSection } from './report-types.ts';

function eventFacts(root: Json, side: string): Map<string, string> {
  const out = new Map<string, string>();
  if (!isObj(root.events)) return out;
  for (const [name, def] of Object.entries(root.events)) {
    const d = isObj(def) ? def : {};
    const at = `${side}.events[${JSON.stringify(name)}]`;
    // The typed payload, in the parser's own defaults (`:469-484`), so that a
    // field written explicitly at its default reads the same as one omitted.
    out.set(
      name,
      JSON.stringify({
        int: num(d.int, `${at}.int`) ?? 0,
        float: num(d.float, `${at}.float`) ?? 0,
        string: str(d.string) ?? '',
        audio: str(d.audio) ?? '',
        volume: num(d.volume, `${at}.volume`) ?? 1,
        balance: num(d.balance, `${at}.balance`) ?? 0,
      }),
    );
  }
  return out;
}

export function diffEvents(c: Json, r: Json): DiffSection {
  const a = eventFacts(c, 'candidate');
  const b = eventFacts(r, 'reference');
  return sectionOf('events', [
    jaccard('events.names', 'the event names', new Set(a.keys()), new Set(b.keys())),
    agreement('events.payloads', 'each event carries the same typed payload', a, b, (x, y) => x === y),
  ]);
}

// ---------------------------------------------------------------------------
// the skeleton header
// ---------------------------------------------------------------------------

/**
 * The header's box: `x`, `y`, `width`, `height` of the setup-pose bounding box
 * — the box around the attachments at the setup pose, which is what the Spine
 * format says the four are — or the absence of all four.
 *
 * 🔁 **Renamed from `stage_present`/`stage_box` by issue #907, because the old
 * name had become a lie.** Until then `build` copied rigc's stage — the crop
 * the art was painted in — into these four fields, so on a rigc candidate the
 * measure read a stage and on an editor export it read a bounding box, under
 * one word. Since #907 `build` writes the setup-pose bounding box there too
 * (`headerBoundsOf` in `src/compile.ts`, held to spine-core's `getBounds`), so
 * both sides of every comparison carry the same kind of value, and the stage —
 * which a rig spec states and the model document carries — is not in the file
 * at all. A measure called `stage` would send a reader to change the stage,
 * which no longer moves this number.
 *
 * 🔍 **Why this measure exists at all** (issue #578). The header box was the
 * one value `build` required and no instrument in this tree could see:
 * `validate`, `check` and `render` all ignore it — `render` frames from the
 * posed bounds — and `diff` had no header measure, so a sweep that handed a
 * deliberately absurd unit stage `0,0,1,1` to 37 real exports read **1.000 on
 * every measure** for 32 of them.
 *
 * ⭐ **`bounds_present` is 1/1 or 0/1 and never `0/0`.** Both sides always have
 * a presence to compare, including when both say "none" — that is agreement,
 * not an absence of data, and `total: 0` here would be the vacuous 1.000 this
 * file refuses. `bounds_box` is the one that goes vacuous, and only when there
 * are not two boxes to compare.
 */
interface HeaderBox {
  present: boolean;
  /**
   * The four fields as the header MEANS them: the extent exactly as stated, and
   * the origin of a stated box as stated or `0` where it is omitted. See
   * `headerBox` for why the second half is a reading and not a fallback.
   */
  box: Array<number | null>;
}

const BOX_FIELDS = ['x', 'y', 'width', 'height'] as const;

/**
 * A header states a box by its EXTENT: a numeric `width` and `height`.
 *
 * `x`/`y` alone are an origin for a box that is not there — no export carries
 * that shape, and rigc never emits it — so they do not make a box on their own.
 *
 * ⭐ **Inside a stated box, an omitted `x`/`y` IS `0`** (issue #620). That is a
 * reading of the format, not a value invented for a gap — the distinction this
 * file lives or dies by — and three measurements carry it, none of them
 * anybody's word for the convention:
 *
 * - **The header's writer omits a field at its default.** All twelve exports
 *   under `examples/` omit `referenceScale`, whose default the parser itself
 *   spells two lines below the four raw assignments (`SkeletonJson.js:74`,
 *   `getValue(skeletonMap, "referenceScale", 100)`), and none of the 389 bone
 *   `x`/`y`/`rotation`/`shearX`/`shearY` values those same files DO write is an
 *   explicit `0`. A box at the origin therefore has no spelling but the
 *   omission, so reading the omission as absence reads a value the format cannot
 *   express. (An editor round trip of a header stating `"x": 0, "y": 0` wrote
 *   neither back — measured through a licensed 4.3.26 editor for issue #907.)
 * - **The binary reader supplies it unconditionally.** `SkeletonBinary.js:69-72`
 *   reads the four as four floats with no key to be missing, so one skeleton's
 *   origin is `0` in a `.skel` and absent in a `.json`. A measure that called
 *   those two different boxes would be reporting the container.
 * - **The JSON reader's silence is an oversight rather than a meaning.**
 *   `SkeletonJson.js:70-73` is `skeletonData.x = skeletonMap.x`, a raw
 *   assignment that overwrites `SkeletonData`'s own `0` with `undefined`. The
 *   line beside it does the same to `fps`, whose default is `30` and which every
 *   one of the twelve omits — so taking `undefined` for a meaning would say the
 *   editor has never exported a frame rate.
 *
 * ⚠️ **The default is the ORIGIN's alone**, and the guard is the paragraph above
 * it: the extent is what states a box, so defaulting it would turn the box-less
 * header of issue #578 into a `0x0` box at `0,0` and answer the question
 * instead of reading it.
 */
function headerBox(root: Json, side: string): HeaderBox {
  const header = isObj(root.skeleton) ? root.skeleton : {};
  const box = BOX_FIELDS.map((k) => num(header[k], `${side}.skeleton.${k}`));
  const present = box[2] !== null && box[3] !== null;
  return { present, box: present ? [box[0] ?? 0, box[1] ?? 0, box[2], box[3]] : box };
}

/**
 * The two header measures.
 *
 * ⚠️ **The box is compared EXACTLY, and that is a measurement rather than a
 * choice.** The structural measures in this report have exactly one tolerance —
 * `FRAME`, one sixtieth of a second, used once, for `animations.duration` — and
 * no spatial one anywhere, because they compare no position at all (that is
 * `bonedist.ts`). Each side's box is a number its writer computed: rigc's is
 * spine-core's `getBounds` on the header's 1e-6 grid at float32 (`headerBoxNumber`; `tools/core_gate.ts` holds it), and
 * the editor's is its own arithmetic, which on the twelve examples sits up to
 * 0.0071 units from `getBounds` on the same skeleton and agrees with its
 * float32 on 13 of the 48 numbers (issue #907's measurement). A rebuild and its
 * export therefore read below 4/4 here by the editor's arithmetic alone, and an
 * epsilon chosen to hide that would be a number nobody measured, in the file
 * whose whole job is to report measured ones. The measure is reported and gates
 * nothing on the ladder.
 *
 * ⭐ `diffSkeletonValues` (issue #615) is a separate comparison and
 * it does not weaken this one. It compares positions, so it needs one; both its
 * terms are read off other code — the 1e-6 grid rigc's closed-form models are
 * evaluated on and the parser's float32 storage — rather than chosen here; and
 * the four numbers above are the one place the two overlap, where `bounds_box`
 * stays the stricter reading and says so by staying exact.
 */
export function diffHeader(c: Json, r: Json): DiffReported {
  const a = headerBox(c, 'candidate');
  const b = headerBox(r, 'reference');
  const both = a.present && b.present;
  const agreed = both ? a.box.filter((v, i) => v === b.box[i]).length : 0;
  const side = (f: HeaderBox): string => (f.present ? `${f.box[2]}x${f.box[3]} at ${f.box[0]},${f.box[1]}` : 'none');
  return {
    measures: [
      measure(
        'skeleton.bounds_present',
        'both headers carry a setup-pose bounding box, or neither does',
        a.present === b.present ? 1 : 0,
        1,
        `candidate ${side(a)}; reference ${side(b)}. A header carries a box by stating a width and a height`,
      ),
      measure(
        'skeleton.bounds_box',
        'the header carries the same box (x, y, width, height — the extent as stated, an omitted origin as the 0 it means)',
        agreed,
        both ? BOX_FIELDS.length : 0,
        both
          ? `candidate ${side(a)}; reference ${side(b)}`
          : a.present === b.present
            ? 'neither header carries a box, so there is no box to compare — `bounds_present` carries that'
            : 'only one header carries a box, so there is no second box to compare — `bounds_present` carries that',
      ),
    ],
  };
}
