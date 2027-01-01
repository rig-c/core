import { ASSERTION_NAMES } from '../../src/validate.ts';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/** Follow the phase calls in execution order. Imports and directory listings have no such order. */
export function checkSource(root: string): string {
  const dir = join(root, 'src', 'validate');
  const entry = readFileSync(join(dir, 'checks.ts'), 'utf8');
  const phases = new Map<string, string>();
  for (const [, name, file] of entry.matchAll(/^import \{ (run\w+Checks) \} from '(\.\/checks\/[^']+)'/gm)) {
    phases.set(name, file);
  }
  const source = entry.split('\n').map((line) => {
    const call = /^  (?:const .+ = )?(run\w+Checks)\(/.exec(line);
    if (!call) return line;
    const file = phases.get(call[1]);
    if (!file) throw new Error(`src/validate/checks.ts: cannot resolve phase ${call[1]}`);
    phases.delete(call[1]);
    return readFileSync(join(dir, file), 'utf8');
  });
  if (phases.size) throw new Error(`src/validate/checks.ts: uncalled phases ${[...phases.keys()].join(', ')}`);
  return source.join('\n');
}

/**
 * `validate()`'s source as the two roster scans below read it: the ordered phases
 * with every body that moved to `src/assertions/bodies/` (issue #1025) put back
 * in place of the one-line `check` that calls it.
 *
 * ⭐ Why the scans read this and not the file. A body moved out of
 * `validate()` is still a body of `validate()` — its `check` call, and so its
 * place behind the round trip, did not move — and a scan that read only the
 * file would lose every moved rule from both rosters at once: measured on the
 * first cut, `S09`'s "behind the round trip" fell from 30 to 29 (A17's
 * `if (!atlas)` left the file) and `S48`'s quantified population from 40 to 37,
 * with `S50` red over the same three. The view is rebuilt from the files rather
 * than kept, so a body added under `bodies/` is read the moment its `check`
 * delegates to it.
 *
 * 🔒 A `check` that delegates to a function no file under `bodies/` exports
 * throws here by name rather than reading as a body with nothing in it, which
 * would drop that rule from both rosters in silence.
 */
function validateSourceWithBodies(root: string): string {
  const dir = join(root, 'src', 'assertions', 'bodies');
  const bodies = new Map<string, string[]>();
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.ts')).sort()) {
    const source = readFileSync(join(dir, file), 'utf8');
    const lines = source.split('\n');
    const helperLines: string[] = [];
    for (const match of source.matchAll(/from '\.\/([^/']+)\/([^']+\.ts)'/g)) {
      const subPath = join(dir, match[1], match[2]);
      if (!existsSync(subPath)) continue;
      for (const subLine of readFileSync(subPath, 'utf8').split('\n')) {
        helperLines.push(subLine === '' ? '' : `  ${subLine}`);
      }
    }
    lines.forEach((line, i) => {
      const opened = /^export function (\w+)\(/.exec(line);
      if (opened === null) return;
      const close = lines.indexOf('}', i + 1);
      if (close < 0) throw new Error(`src/assertions/bodies/${file}: ${opened[1]} has no closing brace at column 0`);
      bodies.set(opened[1], [...lines.slice(i + 1, close), ...helperLines]);
    });
  }
  const out: string[] = [];
  for (const line of checkSource(root).split('\n')) {
    const delegating = /^( +)check\('(A\d\d_[A-Z0-9_]+)', \(\) => (\w+)\(.*\)\);$/.exec(line);
    if (delegating === null) {
      out.push(line);
      continue;
    }
    const [, indent, code, fn] = delegating;
    const body = bodies.get(fn);
    if (body === undefined) throw new Error(`src/validate/checks.ts: check('${code}') calls ${fn}, which no file under src/assertions/bodies/ exports`);
    out.push(`${indent}check('${code}', () => {`);
    for (const b of body) out.push(b === '' ? '' : `${indent}${b}`);
    out.push(`${indent}});`);
  }
  return out.join('\n');
}

/**
 * The assertions whose bodies sit behind the round trip, read off
 * the phases called by `src/validate/checks.ts`.
 *
 * ⭐ **Derived, because a roster kept here would be the defect again.** #568 is
 * an inventory nobody was keeping: twenty rules moved behind a guard and the
 * report stopped mentioning them, and no list anywhere said which twenty. So
 * this reads the file for the two shapes the guard takes —
 *
 *   * a `check()` call INDENTED past the top level of `validate()`, which in
 *     this file means nested inside the `if (skeletonData)` block;
 *   * a body that opens by testing `!atlas`.
 *
 * ⚠️ The second shape is matched on the GUARD and never on what the guard does,
 * and that is the difference between a control and a tautology. Reading the
 * roster off `skip(…, SKIP_NO_ATLAS)` would name exactly the sites already
 * repaired, so re-planting the defect would shrink the roster to match and the
 * case would go green over the bug it exists to catch — measured: the first
 * spelling of this function found 24 sites on the repaired tree and 20 on the
 * re-planted one, silently dropping the four the repair was about. `if
 * (!atlas)` is written in both spellings and in neither is it optional.
 *
 * A derivation that came back empty would make the cases below vacuous, so the
 * emptiness is itself a probe at the call site.
 */
function assertionsBehindTheRoundTrip(source: string): string[] {
  const names = new Set<string>();
  let current: string | null = null;
  for (const line of source.split('\n')) {
    // Comment lines are prose about the code, and this file's prose quotes the
    // very guard being matched — the paragraph above A17 spells `if (!atlas)
    // return;` to say what it used to be, which would otherwise attribute the
    // guard to whichever assertion was declared last.
    const body = line.trim();
    if (body.startsWith('//') || body.startsWith('*') || body.startsWith('/*')) continue;
    const opened = /^( +)check\('(A\d\d_[A-Z0-9_]+)'/.exec(line);
    if (opened !== null) {
      current = opened[2];
      if (opened[1].length > 2) names.add(current);
      continue;
    }
    if (current !== null && /if \(!atlas\)/.test(line)) names.add(current);
  }
  return [...names].sort();
}

/**
 * Every assertion that QUANTIFIES OVER A SUBJECT, read off the check phases and
 * its own name — the population that must not report PASS when the artifact
 * carries no member of that subject (issue #580).
 *
 * ⭐ **Neither half may be the repair.** #568's lesson is that a roster taken off
 * what the repair wrote names exactly the sites already repaired, so re-planting
 * one shrinks the roster to match and the case goes green over the bug: reading
 * this off `skip(…, SKIP_NO_MESH_ATTACHMENT)` would do precisely that. So the
 * two halves are both things a re-plant cannot touch:
 *
 *   * **the body iterates at all** — `for`, `forEach` or `walkTimelines`. A rule
 *     with no iteration measures the artifact itself and has no subject list to
 *     be empty (`A00`, `A16`, `A18`). Deleting a guard does not delete
 *     the loop it guarded, and neither does turning its `skip` back into a bare
 *     `return`, which is #568's own defect shape.
 *   * **the name is not the ¬∃ form** — the criterion stated with the SKIP
 *     reasons (`src/assertions/reasons.ts` since issue #1025), applied to the
 *     name rather than to the code. `NO_⟨construct⟩` and
 *     nothing else is a rule whose pass is the count zero; a name that also
 *     carries a locus — `IDLE_NO_…` before the construct, `…_AFTER_STEPPING`
 *     after it — names a subject as well, and its absence is a SKIP.
 *
 * ⚠️ The second half is a reading of English and the preposition list is its
 * weak point: a future `NO_` rule whose locus is spelled with a word not in it
 * would be classified as pure ¬∃ and let through. That is a smaller hole than
 * the alternative — a table of assertion names with their verdicts beside them,
 * which is the "✅ applied" antipattern this repository has a judgment about —
 * and it is stated here rather than discovered later.
 */
function subjectQuantifiedAssertions(source: string): string[] {
  const iterates = new Set<string>();
  let current: string | null = null;
  let depth = 0;
  for (const line of source.split('\n')) {
    const body = line.trim();
    if (body.startsWith('//') || body.startsWith('*') || body.startsWith('/*')) continue;
    const opened = /^( +)check\('(A\d\d_[A-Z0-9_]+)'/.exec(line);
    if (opened !== null) {
      current = opened[2];
      depth = opened[1].length;
      continue;
    }
    if (current === null) continue;
    // ⚠️ The close matters and the first spelling of this got it wrong: without
    // it, `A18_DETERMINISTIC_EMIT` — whose body is two string comparisons —
    // collected the `for (const name of ASSERTION_NAMES)` of the sweep that
    // follows it at the same indent, and was reported as iterating.
    if (line === `${' '.repeat(depth)}});`) {
      current = null;
      continue;
    }
    if (/\bfor \(|\.forEach\(|walkTimelines\(/.test(line)) iterates.add(current);
  }
  const noneOf = (name: string): boolean =>
    /^A\d\d_NO_/.test(name) && !/_(AFTER|BEFORE|DURING|UNDER|WITHIN)_/.test(name);
  return ASSERTION_NAMES.filter((name) => iterates.has(name) && !noneOf(name)).sort();
}

export { assertionsBehindTheRoundTrip, subjectQuantifiedAssertions, validateSourceWithBodies };
