import { type SuiteBlock } from './faults.ts';

/**
 * The CODE at the head of a control's name — its leading letters and the digits
 * after them — or null for a name that carries none.
 *
 * `CONTROL_PRISTINE_IS_GREEN` and `GALLERY_EXAMPLE_IS_GREEN` carry none on
 * purpose: they are roles rather than codes, several suites print them, and a
 * reader chasing one of those reads the suite heading above it. A code is the
 * thing a reader greps for ON ITS OWN, which is why it is the thing that has to
 * be unique.
 */
export function codeOf(name: string): string | null {
  const match = /^([A-Za-z]+\d[A-Za-z0-9]*)_/.exec(name);
  return match === null ? null : match[1];
}

/**
 * One control's name, with the SUBJECT a parameterised suite appends removed.
 *
 * `IG00_THE_REBUILT_SKELETON_IS_THE_FILE_IT_WAS_READ_FROM[flex]` is ONE control
 * measured on one of twelve data, not twelve controls sharing a code, and the
 * bracket is how the harness already says so. Reading it as part of the name would
 * make `IG00` a collision with itself, which is the shape a checker that agrees
 * with its own convention has: it would then need a list of suites to except,
 * and the list is the defect.
 */
function controlOf(name: string): string {
  return name.replace(/\[[^\]]*\]$/, '');
}

/** The letters a code opens with, folded, and the number after them. */
function splitCode(code: string): { prefix: string; number: number } | null {
  const match = /^([A-Za-z]+)(\d+)/.exec(code);
  return match === null ? null : { prefix: match[1].toLowerCase(), number: Number(match[2]) };
}

/**
 * Codes that more than one control answers to, each named with both controls
 * and the suites that print them (issue #584).
 *
 * The join is on the code because that is what a red line gives a reader and
 * what every document that cites one of these writes down. Nothing in the harness
 * asserted it until #584: the tally counts case lines per suite and never looks
 * at what they are called, so `R01`, `P01`, `B01`, `PS01`, `T01`, `M24` and
 * thirty-two more named two controls each through a green run and an unmoved
 * summary.
 */
export function codeCollisions(blocks: readonly SuiteBlock[]): string[] {
  const byCode = new Map<string, Map<string, Set<string>>>();
  for (const block of blocks) {
    for (const name of block.names) {
      const code = codeOf(name);
      if (code === null) continue;
      if (!byCode.has(code)) byCode.set(code, new Map());
      const controls = byCode.get(code)!;
      const control = controlOf(name);
      if (!controls.has(control)) controls.set(control, new Set());
      controls.get(control)!.add(block.key);
    }
  }
  const faults: string[] = [];
  for (const [code, controls] of [...byCode].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    if (controls.size < 2) continue;
    faults.push(
      `${code} is the code of ${controls.size} controls: ` +
        [...controls].map(([control, keys]) => `"${control}" in ${[...keys].sort().join('/')}`).join(' and '),
    );
  }
  return faults;
}

/**
 * Prefixes whose LOWEST number is minted by more than one suite (issue #584).
 *
 * ⭐ This is deliberately not *"one prefix, one suite"*, which the card asked
 * for and which this tree refuses for a correct reason: `M` spans three fixture
 * profiles and `MR` three mesh suites as ONE numbering authority, with the
 * numbers running on across the brackets rather than restarting. Splitting those
 * would be renaming a namespace that is not broken, and the rule would need a
 * table of exceptions to leave them alone — the table the harness exists to refuse.
 *
 * 🔒 What separates the two shapes is where the numbering STARTS. One authority
 * opens a prefix once and everything after it continues; two authorities each
 * open at 01, which is why every collision #584 found is a pair of suites that
 * both minted the first number. So this asks the precondition rather than the
 * symptom: it fires the moment a second suite opens a prefix somebody already
 * opened, which is BEFORE the two namespaces have grown far enough to clash and
 * before any document has cited the ambiguous code.
 *
 * ⚠️ It is not a weaker `codeCollisions` and neither implies the other. A second
 * authority starting at 20 under a prefix that opens at 01 passes here and is
 * caught there as soon as it overlaps; two suites opening at 01 and staying
 * disjoint — 01-05 against 01 alone — is caught here and nowhere else.
 */
export function prefixOpeningCollisions(blocks: readonly SuiteBlock[]): string[] {
  const byPrefix = new Map<string, Map<number, Set<string>>>();
  for (const block of blocks) {
    for (const name of block.names) {
      const code = codeOf(name);
      const split = code === null ? null : splitCode(code);
      if (split === null) continue;
      if (!byPrefix.has(split.prefix)) byPrefix.set(split.prefix, new Map());
      const numbers = byPrefix.get(split.prefix)!;
      if (!numbers.has(split.number)) numbers.set(split.number, new Set());
      numbers.get(split.number)!.add(block.key);
    }
  }
  const faults: string[] = [];
  for (const [prefix, numbers] of [...byPrefix].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    const opening = Math.min(...numbers.keys());
    const keys = [...numbers.get(opening)!].sort();
    if (keys.length < 2) continue;
    faults.push(
      `prefix "${prefix.toUpperCase()}" is opened at ${String(opening).padStart(2, '0')} by ${keys.length} suites ` +
        `(${keys.join(', ')}), so each is numbering it from the start and they collide as soon as both grow`,
    );
  }
  return faults;
}
