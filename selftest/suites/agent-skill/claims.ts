import { runCli } from '../../support/run-cli.ts';
import { trackedIn } from '../../support/tracked-paths.ts';
import { existsSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { ASSERTION_NAMES } from '../../../src/validate.ts';
import { MODEL_SIDE_CODES } from '../../../src/assertions/model/index.ts';
import { linesOutsideFences } from '../../support/doc-text.ts';
import { commandHelp, COMMANDS } from '../../../src/cli/shared.ts';

// ---------------------------------------------------------------------------
// what a skill's BODY says — the references it makes and the verdicts it states
// (issue #673)
// ---------------------------------------------------------------------------
//
// ⭐ The suite above reads a skill as a router: its frontmatter, and whether its
// pointers resolve. It says nothing about the text between them, and #673 is what
// that costs. Five sentences across the five files were about two months stale,
// and the first was behavioural: `skills/face` told an agent that *"a key that
// folds a mesh inside out gates green"*, which `A39_DEFORM_KEEPS_TRIANGLE_WINDING`
// had stopped being true of — so an agent meeting a correct A39 refusal reads it
// as impossible and reaches for `invariants.deformMayFold`, the one field that
// turns the check off.
//
// Three forms are derivable and one is not, and the split is the whole design:
//
//   * an `A??` code or `A??_NAME` has to be one the registry has;
//   * a `§N.M` has to be a section of the page the sentence names;
//   * a `rigc <command>` has to be a command the CLI offers;
//   * whether a sentence's CLAIM is true is not readable at all — so the one
//     class this file can judge is a **negative verdict**: a sentence saying the
//     tool measures nothing here. The registry cannot tell whether a blanket
//     "nothing measures X" is true, so the blanket form is refused and the
//     sentence is required to name the rule whose limit it is stating. The
//     registry then decides whether that name exists.
//
// ⚠️ Its blind spots, each measured rather than asserted — `SKL09`'s second half
// runs both spellings of the rows this reader CANNOT read and requires both to be
// silent, so the reach of the gate is a figure in the run rather than a claim
// here:
//
//   1. A section that exists but is the wrong one. `skills/ingest` sent a reader
//      to *"the coordinate contract (§11)"*, and AUTHORING §11 is *Reading a pose
//      you were given* — §11.2 is the contract. Both resolve, so only a human
//      reading catches it.
//   2. A claim about another document's contents (*"README states the licensing
//      reason"*), which is a fact about a file this reader does not parse.
//   3. An unqualified equality (*"rebuild it, byte for byte"*), which carries no
//      verdict vocabulary at all.
//   4. What a skill does NOT say — the `explain` command was in no skill — since
//      absence has no site to fault.
//
// ⚠️ And the vocabulary is deliberately short of one obvious member: *"passes the
// gate"*. Two correct sentences in this tree use it — `skills/rigging` and
// `skills/rigc` both say a rig with its head off its torso passes the gate, which
// is true and is not about an assertion — so admitting the phrase would refuse
// correct text, and telling those from a false one needs the sentence's subject,
// which this reader cannot read. A check that refuses what is right is worse than
// one with a hole in it, and the hole is named here.

/** The one class of verdict a registry can be held against: the tool measures nothing here. */
const SKILL_NEGATIVE_VERDICTS: ReadonlyArray<{ phrase: string; re: () => RegExp }> = [
  { phrase: 'gates green', re: () => /\bgates? green\b/gi },
  { phrase: 'builds green', re: () => /\bbuilds? green\b/gi },
  { phrase: 'nothing … measures', re: () => /\bnothing\b[^.;:!?]{0,80}?\bmeasur(?:e|es|ed)\b/gi },
  { phrase: 'no rule … measures', re: () => /\bno (?:assertion|rule|gate|check)\b[^.;:!?]{0,80}?\bmeasur(?:e|es|ed)\b/gi },
  { phrase: 'is not measured', re: () => /\bis not measured\b/gi },
];

type SkillClaimKind = 'assertion' | 'section' | 'command' | 'flag' | 'verdict';

export interface SkillClaimFault {
  kind: SkillClaimKind;
  /** `<file>:<line>`, the line a reader opens. */
  where: string;
  what: string;
}

/** Everything the tool itself answers, so no reference below is checked against a list written here. */
interface SkillClaimTruth {
  /** `A39`, from the registry's own names. */
  codes: Set<string>;
  names: Set<string>;
  /**
   * Every code a build report prints, on either entry: the registry's names and
   * the model side's own (issue #1183 — `A00_MODEL_READ` and
   * `A00_MODEL_REGIONS_ON_PAGES` are printed by `cli_core.ts build` and are not
   * in the registry). A reference is checked against this; `names` stays the
   * registry, which is what the messages count.
   */
  printed: Set<string>;
  /** Page (`FACE`) to the section numbers its headings carry. */
  sections: Map<string, Set<string>>;
  /** What `rigc` offers, read off its own usage. */
  commands: Set<string>;
  /** Every `--flag` the CLI usage and per-command help pages offer. */
  flags: Set<string>;
  /** Per command, the `--flag` names its own usage and flag table list. */
  commandFlags: Map<string, Set<string>>;
}

export function skillClaimTruth(root: string): SkillClaimTruth {
  const sections = new Map<string, Set<string>>();
  const docsDir = join(root, 'docs');
  if (existsSync(docsDir)) {
    for (const file of trackedIn(root, 'docs', (name) => name.endsWith('.md')).map((path) => basename(path))) {
      const numbers = new Set<string>();
      for (const line of readFileSync(join(docsDir, file), 'utf8').split('\n')) {
        const head = /^#{2,6}\s+(.*)$/.exec(line);
        if (head === null) continue;
        // A heading may open with an emoji or a bold marker before its number.
        const numbered = /^[^0-9A-Za-z]*(\d+(?:\.\d+)*[a-z]?)(?=[.\s)]|$)/.exec(head[1]);
        if (numbered !== null) numbers.add(numbered[1]);
      }
      sections.set(file.replace(/\.md$/, ''), numbers);
    }
  }
  const usage = runCli([]).stderr;
  const commands = new Set([...usage.matchAll(/^ {2}rigc ([a-z][a-z-]*) /gm)].map((m) => m[1]));
  const flags = new Set([...usage.matchAll(/--([a-z][a-z-]*)\b/g)].map((m) => m[1]));
  const commandFlags = new Map<string, Set<string>>();
  for (const cmd of commands) {
    const help = COMMANDS.some((c) => c.name === cmd) ? commandHelp(cmd) : runCli([cmd, '--help']).stdout;
    const head = help.split('\n\n').slice(0, 2).join('\n\n');
    const own = new Set([...head.matchAll(/--([a-z][a-z-]*)\b/g)].map((m) => m[1]));
    for (const f of own) flags.add(f);
    commandFlags.set(cmd, own);
  }
  return {
    codes: new Set(ASSERTION_NAMES.map((name) => name.slice(0, 3))),
    names: new Set(ASSERTION_NAMES),
    printed: new Set([...ASSERTION_NAMES, ...MODEL_SIDE_CODES]),
    sections,
    commands,
    flags,
    commandFlags,
  };
}

/**
 * The reader, over files given as text so the negative control runs the same code
 * on a planted sentence that the positive one runs on the tree.
 *
 * References are read out of the RAW lines, fences included — `scanNamedThings`'s
 * argument, one surface over: a command in a shell example is exactly where a
 * reader will type it, and a rule named in a transcript is still a rule named.
 * Verdicts are read out of the prose, because a sentence inside a fence is a
 * transcript of the tool rather than a claim by the page; inline code spans keep
 * their text there, since `` `A39` `` is how a sentence names its rule.
 */
export function readSkillClaims(
  files: ReadonlyArray<{ path: string; text: string }>,
  truth: SkillClaimTruth,
): { sites: Map<string, number>; faults: SkillClaimFault[] } {
  const faults: SkillClaimFault[] = [];
  const sites = new Map<string, number>();
  const site = (limb: string): void => {
    sites.set(limb, (sites.get(limb) ?? 0) + 1);
  };
  const pages = [...truth.sections.keys()].sort((a, b) => b.length - a.length);
  const pageRe = pages.length === 0 ? null : new RegExp(`\\b(${pages.join('|')})\\b`, 'g');
  const assertionRe = /\bA\d{2}(?:_[A-Z\d_]+)?\b/g;
  const known = (token: string): boolean => (token.includes('_') ? truth.printed.has(token) : truth.codes.has(token));

  for (const file of files) {
    const raw = file.text.split('\n');
    const prose = linesOutsideFences(raw);

    raw.forEach((line, i) => {
      for (const found of line.matchAll(assertionRe)) {
        site('assertion reference');
        if (known(found[0])) continue;
        faults.push({
          kind: 'assertion',
          where: `${file.path}:${i + 1}`,
          what: `names ${found[0]}, and the assertion registry holds ${String(truth.names.size)} rules with no such name, nor is it one of the model side's own codes`,
        });
      }
    });

    // A command or flag is read where a reader would copy it: an inline code span
    // (including one wrapped across a newline), or a non-comment line of a fenced
    // block. `rigc compiles a rig spec` and `rigc is` are prose about the tool and
    // name no command.
    const codeSpans: Array<{ line: number; text: string }> = [];
    const nonFenced = prose.map((l) => l ?? '').join('\n');
    for (const m of nonFenced.matchAll(/`([^`]+)`/g)) {
      const idx = m.index ?? 0;
      const line = nonFenced.slice(0, idx).split('\n').length;
      codeSpans.push({ line, text: m[1].replace(/\s+/g, ' ').trim() });
    }
    raw.forEach((line, i) => {
      if (prose[i] !== null || /^ {0,3}(```+|~~~+)/.test(line)) return;
      const trimmed = line.replace(/\s+#.*$/, '').trim();
      if (trimmed !== '') codeSpans.push({ line: i + 1, text: trimmed });
    });

    for (const span of codeSpans) {
      const spelled = /^(?:(?:bun\s+)?rigc\s+([a-z][a-z-]*)\b|(?!rigc\b)([a-z][a-z-]*)(?=\s+--[a-z]))/.exec(span.text);
      const cmd = spelled === null ? null : (spelled[1] ?? spelled[2] ?? null);
      if (cmd !== null) {
        site('command');
        if (!truth.commands.has(cmd)) {
          faults.push({
            kind: 'command',
            where: `${file.path}:${span.line}`,
            what:
              `spells \`${span.text.startsWith('rigc') || span.text.startsWith('bun rigc') ? `rigc ${cmd}` : cmd}\`, and rigc offers ` +
              `${[...truth.commands].sort().join(', ')}`,
          });
        }
      }
      for (const flagMatch of span.text.matchAll(/(?:^|\s)--([a-z][a-z-]*)\b/g)) {
        const flag = flagMatch[1];
        site('flag');
        const cmdSet = cmd !== null ? truth.commandFlags.get(cmd) : undefined;
        if (cmdSet !== undefined) {
          if (!cmdSet.has(flag)) {
            faults.push({
              kind: 'flag',
              where: `${file.path}:${span.line}`,
              what: `spells \`--${flag}\` on \`rigc ${cmd}\`, which takes ${[...cmdSet].sort().map((f) => `--${f}`).join(', ')}`,
            });
          }
        } else if (!truth.flags.has(flag)) {
          faults.push({
            kind: 'flag',
            where: `${file.path}:${span.line}`,
            what: `spells \`--${flag}\`, and no rigc command takes that flag`,
          });
        }
      }
    }

    // Paragraphs: consecutive non-blank prose lines, with every character's own
    // line kept so a fault opens where the sentence starts rather than where the
    // paragraph does.
    interface Paragraph {
      from: number;
      text: string;
      lineAt: number[];
    }
    const paragraphs: Paragraph[] = [];
    let open: Paragraph | null = null;
    prose.forEach((line, i) => {
      if (line === null || line.trim() === '') {
        open = null;
        return;
      }
      const bare = line.replace(/`/g, ' ');
      if (open === null) {
        open = { from: i + 1, text: '', lineAt: [] };
        paragraphs.push(open);
      } else {
        open.text += ' ';
        open.lineAt.push(i + 1);
      }
      for (let k = 0; k < bare.length; k++) open.lineAt.push(i + 1);
      open.text += bare;
    });

    for (const paragraph of paragraphs) {
      const lineOf = (at: number): number => paragraph.lineAt[at] ?? paragraph.from;
      // Which page a `§` belongs to is the last one named before it — the shape
      // every reading list in these files already has, one page per item.
      const named = pageRe === null ? [] : [...paragraph.text.matchAll(pageRe)].map((m) => ({ at: m.index ?? 0, page: m[1] }));
      for (const found of paragraph.text.matchAll(/§\s*(\d+(?:\.\d+)*[a-z]?)/g)) {
        const at = found.index ?? 0;
        site('section reference');
        const page = named.filter((mark) => mark.at < at).pop();
        if (page === undefined) {
          faults.push({
            kind: 'section',
            where: `${file.path}:${String(lineOf(at))}`,
            what: `§${found[1]} names no page before it, so nothing says which document to open`,
          });
          continue;
        }
        const numbers = truth.sections.get(page.page);
        if (numbers !== undefined && numbers.has(found[1])) continue;
        faults.push({
          kind: 'section',
          where: `${file.path}:${String(lineOf(at))}`,
          what: `sends a reader to ${page.page} §${found[1]}, and docs/${page.page}.md has no heading numbered ${found[1]}`,
        });
      }

      let scanned = 0;
      for (const sentence of paragraph.text.split(/(?<=[.!?])\s+/)) {
        const at = paragraph.text.indexOf(sentence, scanned);
        scanned = at + sentence.length;
        const anchors = [...sentence.matchAll(assertionRe)].map((m) => m[0]).filter(known);
        for (const verdict of SKILL_NEGATIVE_VERDICTS) {
          for (const hit of sentence.matchAll(verdict.re())) {
            site('negative verdict');
            if (anchors.length > 0) continue;
            faults.push({
              kind: 'verdict',
              where: `${file.path}:${String(lineOf(at))}`,
              what:
                `"${hit[0].trim()}" says the toolchain measures nothing here and names no rule, and the registry ` +
                `holds ${String(truth.names.size)} of them — name the one whose limit this is, or the sentence ` +
                `cannot be checked against anything: ${JSON.stringify(sentence.trim().slice(0, 120))}`,
            });
          }
        }
      }
    }
  }
  return { sites, faults };
}

/**
 * #673's five rows, transcribed as the sentence that shipped and the sentence
 * that replaced it, and split by whether this reader can see the difference.
 *
 * ⭐ The second list is the load-bearing one. A gate whose reach is described in
 * prose is a gate whose reach nobody measures: these rows are run in BOTH
 * spellings and required to fault in neither, so the day one of them starts
 * faulting — or a widening makes the stale spelling readable — the run says so
 * instead of this comment going quietly out of date.
 */
export const SKILL_CLAIM_PROBES: ReadonlyArray<{ row: string; stale: string; clean: string }> = [
  {
    row: 'skills/face: the deform audit gap (#673 row 1)',
    stale:
      'Nothing in the toolchain measures what a `deform` key does: the setup geometry is\n' +
      'measured and printed, the deformed geometry is not, and a key that folds a mesh\n' +
      'inside out gates green. FACE §9.2 demonstrates it and §9.3 is the differential\n' +
      'audit that works today.',
    clean:
      'What `A39` still cannot say is whether the projection was the right one —\n' +
      'nothing measures whether 12° was the angle the shot wanted. FACE §9.2 is that\n' +
      'demonstration, three builds with one of them refused.',
  },
  {
    row: 'skills/rigc: planted unknown command, unknown flag, wrong-command flag, and prose rigc is (#1671)',
    stale:
      'Run `rigc noncommand --candidate out`, `rigc render --candidate out --no-such-flag`, or `rigc explain --rig a --motion b --out c --profile spine`.',
    clean:
      'rigc is a compiler: run `rigc render --candidate out --seam a:b` or `render --pass-through a:b`, and `rigc explain --rig a --motion b --out c` takes no `--profile`.',
  },
];

/** The same five rows' other three, plus the absence, which this reader cannot tell apart. */
export const SKILL_CLAIM_BLIND_SPOTS: ReadonlyArray<{ row: string; stale: string; clean: string }> = [
  {
    row: 'skills/ingest: a section that exists and is the wrong one (#673 row 4)',
    stale: '2. [AUTHORING.md](../../docs/AUTHORING.md) — the coordinate contract (§11).',
    clean: '2. [AUTHORING.md](../../docs/AUTHORING.md) — the coordinate contract (§11.2).',
  },
  {
    row: 'skills/rigc: a claim about another document (#673 row 2)',
    stale: 'AUTHORING §0 says so in as many words, and [README.md](../../README.md) states the licensing reason.',
    clean: 'AUTHORING §0 says so in as many words. Correctness is the whole of the reason.',
  },
  {
    row: 'skills/ingest: an unqualified equality (#673 row 3)',
    stale: 'It writes the rig spec and motion spec that rebuild it, byte for byte.',
    clean: 'Byte for byte holds for a skeleton rigc emitted, and not for an editor export — INGEST §2.3.',
  },
  {
    row: 'skills/rigc: a command no skill mentioned (#673 row 5)',
    stale: '2. Read the report. Every red line names the file to change; fix the spec and build again.',
    clean: '2. Read the report, and `rigc explain --rig <spec> --motion <spec> --out <dir>` when it is not enough.',
  },
];
