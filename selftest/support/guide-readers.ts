import type { IngestFinding } from '../../src/ingest.ts';

/** One line per case, in the same shape the fixture suites print. Returns 1 when it failed. */
/**
 * The opening of a guide row keyed on `code`, with or without the web anchor its
 * first cell carries since issue #1397 (`| <a id="CODE"></a>\`CODE\` |`) — the one
 * spelling every reader of a code-keyed row here matches, so a reader that wants
 * the row is not also asserting the anchor's absence.
 */
const ROW_ANCHOR = '(?:<a id="[^"]*"><\\/a>)?';

function ruleRowOf(line: string, code: string): boolean {
  return new RegExp(`^\\| ${ROW_ANCHOR}\`${code.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\` \\|`).test(line);
}

/**
 * Every finding code `src/ingest.ts` can print, under the kinds it prints each
 * one with — read out of the module's own `note(` calls.
 *
 * 🚨 **A code is not always a literal, and that is the whole difficulty.** Three
 * calls COMPOSE one from an identifier, so a scan for quoted codes comes back
 * with nineteen while five more exist: `<GROUP>_TIMELINE` over `path`, `physics`
 * and `slider`, and `<GROUP>_KEY_FIELD` over `ik` and `transform`. An
 * interpolation is therefore expanded over the union its identifier is DECLARED
 * with, taking the nearest declaration above the call — the same identifier
 * `group` carries two different unions in this module, so a file-wide lookup
 * would answer with whichever came last.
 *
 * ⭐ One interpolation cannot be resolved that way and is not pretended to be:
 * `ATTACHMENT_${type.toUpperCase()}` composes from the FILE's text, so it
 * renders as `ATTACHMENT_<TYPE>` — a family, which the page documents as one.
 *
 * 🔒 `calls` is what keeps the rest honest. A second, dumber regex counts
 * `note(` however its arguments are written, because a call this one cannot read
 * is missing from BOTH sides of the comparison a table gate makes, and two sets
 * that agree about nothing agree.
 */
function ingestFindingCodes(source: string): {
  codes: Map<string, Set<IngestFinding['kind']>>;
  sites: number;
  calls: number;
  unresolved: string[];
} {
  const codes = new Map<string, Set<IngestFinding['kind']>>();
  const unresolved: string[] = [];
  const calls = [...source.matchAll(/(?<![A-Za-z_$.])note\(/g)].length;
  let sites = 0;
  for (const match of source.matchAll(/(?<![A-Za-z_$.])note\(\s*'(blocker|judgement|lossy)'\s*,\s*(?:'([A-Z_]+)'|`([^`]*)`)/g)) {
    sites++;
    const kind = match[1] as IngestFinding['kind'];
    const spellings = match[2] !== undefined ? [match[2]] : findingCodeSpellings(match[3], source, match.index ?? 0);
    if (spellings.length === 0) {
      unresolved.push(
        `a \`note(\` call writes its code as \`${match[3]}\`, which this scan cannot expand — it reads a quoted ` +
          'code, or an interpolation of one identifier\'s `.toUpperCase()`',
      );
      continue;
    }
    for (const code of spellings) {
      const kinds = codes.get(code) ?? new Set<IngestFinding['kind']>();
      kinds.add(kind);
      codes.set(code, kinds);
    }
  }
  return { codes, sites, calls, unresolved };
}

/**
 * One `note(` call's code argument written as a template, as every spelling it
 * can produce — and `[]` where the template holds something this cannot read,
 * which the caller reports rather than skips.
 */
function findingCodeSpellings(template: string, source: string, at: number): string[] {
  let out = [''];
  let rest = template;
  while (rest.length > 0) {
    const literal = /^[A-Z_]+/.exec(rest);
    if (literal !== null) {
      out = out.map((prefix) => prefix + literal[0]);
      rest = rest.slice(literal[0].length);
      continue;
    }
    const interpolated = /^\$\{\s*([A-Za-z_$][\w$]*)\.toUpperCase\(\)\s*\}/.exec(rest);
    if (interpolated === null) return [];
    const members = unionAbove(interpolated[1], source, at);
    const parts = members.length > 0 ? members.map((member) => member.toUpperCase()) : [`<${interpolated[1].toUpperCase()}>`];
    out = out.flatMap((prefix) => parts.map((part) => prefix + part));
    rest = rest.slice(interpolated[0].length);
  }
  return out;
}

/**
 * The string union an identifier is declared with, nearest declaration above a
 * position — `[]` where it has none, which is what makes a family a family.
 */
function unionAbove(name: string, source: string, at: number): string[] {
  let members: string[] = [];
  for (const match of source.matchAll(new RegExp(`\\b${name}\\s*:\\s*('[a-z]+'(?:\\s*\\|\\s*'[a-z]+')+)`, 'g'))) {
    if ((match.index ?? 0) > at) break;
    members = [...match[1].matchAll(/'([a-z]+)'/g)].map((member) => member[1]);
  }
  return members;
}

export { ROW_ANCHOR, ruleRowOf, ingestFindingCodes };
