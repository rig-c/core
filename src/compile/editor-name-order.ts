import { createEditorOrders, NAME_FOLDER } from './editor-order.ts';

/** An ASCII digit — the characters a run of which the editor reads as a number. */
const DIGIT = /[0-9]/;

/** The one whitespace character the round trips measured the editor skipping. */
const MEASURED_SPACE = / /;

/** The reading the round trips leave standing beside it: skip every whitespace. */
const WIDER_SPACE = /\s/;

/** What made a pair's order a matter of opinion, and what the author has to do. */
interface Ambiguity {
  kind: 'number' | 'separator' | 'folder';
  because: string;
  repair: string;
}

/**
 * One name folded the way the round trips returned it, as code points.
 *
 * ⚠️ Per character and UP, and only where the character has a single-character
 * upper case. `'ß'.toUpperCase()` is `'SS'`, and the editor returned `ß` at its
 * own code point rather than among the `S`s — so whole-string `toUpperCase` is
 * refuted and this leaves such a character alone.
 */
function foldUp(name: string): string[] {
  const out: string[] = [];
  for (const char of name) {
    const up = char.toUpperCase();
    out.push([...up].length === 1 ? up : char);
  }
  return out;
}

/** What one reading of the comparison skipped, and what it had left to compare. */
interface ReadName {
  chars: string[];
  skipped: number;
}

/**
 * The characters the editor folds before it compares two names, as
 * `[first, last, to]` code point ranges: each of `first`…`last` is read as
 * `to` plus its offset from `first` (issue #791).
 *
 * 🔬 **Measured on a production set, not on the probes or `examples/`.** One
 * skin's `attachments` map of 95 slot keys, 7 of them carrying U+3000
 * IDEOGRAPHIC SPACE or a full-width digit (U+FF12, U+FF14), came back in an
 * order this comparator reproduces **95 of 95** once U+3000 is read as U+0020
 * and U+FF10–U+FF19 as `0`–`9` — an order neither a plain codepoint sort nor a
 * case-insensitive sort without the fold reproduces. No name in the five probes, the
 * twelve exports or any spec in this tree carries either character, so the set
 * is the only measurement of them there is.
 *
 * ⚠️ **Exactly those two classes, and not `normalize('NFKC')`, although NFKC
 * folds both the same way.** Three readings reproduce the measurement and
 * disagree past it: NFKC (which also turns `ﬁ` into `fi`, `²` and `①` into
 * digits, U+00A0 and U+2000–U+200A into a space, and composes `e` + U+0301
 * into `é`); a classifier that reads every Unicode decimal digit as a digit and
 * every space separator as a space (which also reads `٣` as 3, and does none
 * of NFKC's other folds); and a width fold alone (which also reads `Ａ` as `A`,
 * and folds no other space). What all three agree on is exactly U+3000 and the
 * ten full-width digits — the ten are one class under every reading, so the
 * eight the set did not carry are folded with the two it did — and that
 * intersection is what is applied. Every other character is compared at its own
 * code point as before, and a whitespace character that is not a space is still
 * `leafOrder`'s `separator`.
 *
 * One comparator (#728), so the fold reaches `skins` and `animations` too: an
 * animation name with a full-width digit was compared at the digit's code point,
 * the order the only measurement of such a name contradicts, and a pair that
 * U+3000 decided was refused as `separator` and is now ordered.
 */
export const EDITOR_NAME_FOLD: ReadonlyArray<readonly [number, number, number]> = [
  [0x3000, 0x3000, 0x0020],
  [0xff10, 0xff19, 0x0030],
];

/** `name` with every character `EDITOR_NAME_FOLD` covers read as the character it folds to. */
function foldBeforeComparing(name: string): string {
  let out = '';
  for (const char of name) {
    const code = char.codePointAt(0) ?? 0;
    const range = EDITOR_NAME_FOLD.find(([first, last]) => code >= first && code <= last);
    out += range === undefined ? char : String.fromCodePoint(range[2] + code - range[0]);
  }
  return out;
}

function readName(name: string, skip: RegExp): ReadName {
  const chars: string[] = [];
  let skipped = 0;
  for (const char of foldUp(foldBeforeComparing(name))) {
    if (skip.test(char)) skipped++;
    else chars.push(char);
  }
  return { chars, skipped };
}

/**
 * The editor's order for two names that hold no folder separator, under ONE
 * reading of which characters the comparison skips.
 *
 * `'deferred'` is the one thing this cannot answer: two names whose only
 * difference is several digit runs that are each the same number written two
 * ways, pointing opposite ways. The round trips measured the deferral (`a01`
 * before `a1b`) and the direction (`a1` before `a01`) over ONE such run, and a
 * comparator that keeps the first deferred difference and one that keeps the
 * last are both consistent with that.
 */
function compareLeaf(a: string, b: string, skip: RegExp): number | 'deferred' {
  const ra = readName(a, skip);
  const rb = readName(b, skip);
  const deferred: number[] = [];
  let i = 0;
  let j = 0;
  while (i < ra.chars.length && j < rb.chars.length) {
    const x = ra.chars[i];
    const y = rb.chars[j];
    if (DIGIT.test(x) && DIGIT.test(y)) {
      let ei = i;
      while (ei < ra.chars.length && DIGIT.test(ra.chars[ei])) ei++;
      let ej = j;
      while (ej < rb.chars.length && DIGIT.test(rb.chars[ej])) ej++;
      const runA = ra.chars.slice(i, ei).join('');
      const runB = rb.chars.slice(j, ej).join('');
      const na = BigInt(runA);
      const nb = BigInt(runB);
      if (na !== nb) return na < nb ? -1 : 1;
      // One number written two ways. The editor walked PAST it — `a01` came back
      // before `a1b`, which deciding here would reverse — and settled it at the
      // end, leading zeros later.
      if (runA.length !== runB.length) deferred.push(runA.length < runB.length ? -1 : 1);
      i = ei;
      j = ej;
      continue;
    }
    if (x !== y) return (x.codePointAt(0) ?? 0) < (y.codePointAt(0) ?? 0) ? -1 : 1;
    i++;
    j++;
  }
  if (i < ra.chars.length) return 1;
  if (j < rb.chars.length) return -1;
  // The two tie-breaks, in the order the round trips put them: `a 1` came back
  // before `a01`, which the skipped-character count alone would reverse.
  if (deferred.length > 0) {
    if (deferred.some((one) => one !== deferred[0])) return 'deferred';
    return deferred[0];
  }
  if (ra.skipped !== rb.skipped) return ra.skipped < rb.skipped ? -1 : 1;
  return 0;
}

/**
 * How the editor orders two names that sit in one folder — or what is still open
 * about the pair, and what the author has to do about it.
 *
 * Two readings are compared rather than one chosen, which is the one thing #543's
 * shape got right and is kept: the probes measured the space and nothing else
 * about whitespace, so a pair a tab or a no-break space decides is a pair two
 * readings of the same measurement order differently.
 */
function leafOrder(a: string, b: string): number | Ambiguity {
  const measured = compareLeaf(a, b, MEASURED_SPACE);
  const wider = compareLeaf(a, b, WIDER_SPACE);
  if (measured === 'deferred' || wider === 'deferred') {
    return {
      kind: 'number',
      because:
        `"${a}" and "${b}" hold more than one digit run that is the same number written two ways, and those runs ` +
        'point opposite ways — the round trips measured the editor deferring one such run and never two',
      repair: 'write each number one way — rename so no digit run in either name has a second spelling',
    };
  }
  if (measured !== wider) {
    return {
      kind: 'separator',
      because:
        `the order of "${a}" and "${b}" turns on a whitespace character that is not a space, and the round trips ` +
        'measured the editor skipping the space alone',
      repair: 'rename so the only whitespace in either name is a space',
    };
  }
  return measured;
}

/**
 * How the editor orders two skin or animation names, folders and all — or what
 * the five round trips leave open about the pair.
 *
 * ## It is a certificate, not a hazard list
 *
 * Issue #539 proposed checking for "two names differing only in case, or sharing
 * a prefix followed by digit runs of unequal length". **That list misses the rig
 * that produced the measurement**: `Turn` and `sweep` differ in much more than
 * case and carry no digits, and they are the pair the editor reordered. A list of
 * hazards is open-ended — one was missing the day it was written — so what is
 * implemented is the other direction: an order is returned where the round trips
 * settle the pair, and everything else stops the build.
 *
 * ## The two things they do not settle, and why each is genuinely open
 *
 * - **number** — several digit runs that are each one number written two ways,
 *   disagreeing. `compareLeaf` says why.
 * - **separator** — a whitespace character that is not a space. `leafOrder` says
 *   why.
 * - **folder** — two sibling FOLDERS whose names the comparator cannot separate.
 *   A tie between two leaves is settled (file order), but a tie between two
 *   folders is not the same fact: the editor holds folders as objects and keeps
 *   each one's entries together, and a pairwise verdict of "file order" cannot
 *   express that. No round trip carried two folders one fold apart.
 *
 * ⚠️ What is deliberately NOT refused is a character no probe carried. The
 * alternative would be an allowlist of characters kept by hand — the shape this
 * file already rejects — and the competing reading it would be defending against,
 * a collator that treats punctuation as ignorable, is refuted three times over by
 * probe 4: `a-1`, `a.1` and `a_1` came back placed by `-`, `.` and `_` at their
 * own code points, on either side of the digits.
 */
function editorNameOrder(a: string, b: string): number | Ambiguity {
  const pa = a.split(NAME_FOLDER);
  const pb = b.split(NAME_FOLDER);
  const depth = Math.min(pa.length, pb.length);
  let level = 0;
  while (level < depth && pa[level] === pb[level]) level++;
  if (level === depth) {
    // One name's whole path is the start of the other's: at that level one is a
    // LEAF and the other is the FOLDER of the same name. `x` against `x/y`.
    if (pa.length === pb.length) return 0;
    const shorterLeads = depth === 1;
    return (pa.length < pb.length) === shorterLeads ? -1 : 1;
  }
  // Both sit in the same parent. Which side of the parent they sit on comes
  // first, and only then their names: at the root leaves lead, inside a folder
  // sub-folders do.
  const aIsLeaf = level === pa.length - 1;
  const bIsLeaf = level === pb.length - 1;
  const leavesLead = level === 0;
  if (aIsLeaf !== bIsLeaf) return aIsLeaf === leavesLead ? -1 : 1;
  const verdict = leafOrder(pa[level], pb[level]);
  if (typeof verdict !== 'number' || verdict !== 0) return verdict;
  if (aIsLeaf) return 0;
  return {
    kind: 'folder',
    because:
      `"${a}" and "${b}" sit in the sibling folders "${pa[level]}" and "${pb[level]}", which the comparator ` +
      'leaves in one place — and a tie is kept in file order, which orders two entries but does not say the ' +
      "editor keeps either folder's entries together",
    repair: 'rename one of the two folders so they differ by more than letter case, spacing or a leading zero',
  };
}

const {
  EDITOR_ORDERS, sliderAnimationTheEditorRepoints,
  editorAnimationOrder, editorNamesInOrder, editorSkinOrder, editorSlotKeyOrder,
  editorOrderOver, fileAnimationOrder, fileSkinOrder,
} = createEditorOrders(editorNameOrder);

export {
  EDITOR_ORDERS, sliderAnimationTheEditorRepoints,
  editorAnimationOrder, editorNamesInOrder, editorSkinOrder, editorSlotKeyOrder,
  editorOrderOver, fileAnimationOrder, fileSkinOrder,
};
