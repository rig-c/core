import { probeDetail, reportCase } from '../support/report.ts';
import { runCli } from '../support/run-cli.ts';
import { ROOT } from '../support/root.ts';
import { harnessTemp } from '../support/harness-temp.ts';
import { trackedFiles, trackedIn } from '../support/tracked-paths.ts';
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { ASSERTION_NAMES } from '../../src/validate.ts';
import { MODEL_SIDE_CODES } from '../../src/assertions/model/index.ts';
import { type DocLink, relativeLinks, expandShippedSet, packageNameOf, installedPathPattern } from '../support/package-paths.ts';
import { linesOutsideFences } from '../support/doc-text.ts';
import { commandHelp, COMMANDS } from '../../src/cli/shared.ts';

// ---------------------------------------------------------------------------
// the agent-skill surface — `skills/*/SKILL.md` and `.claude-plugin/*.json`
// (issue #366)
// ---------------------------------------------------------------------------
//
// ⭐ The skills are routers, not guides. Each says when to load it, states the
// non-negotiables in a line apiece, and links the guide that OWNS every rule by
// relative path — #345's one-owner rule applied to a new reader, so that no rule
// gains a second copy here. That leaves the surface two ways to be wrong that
// nothing else in this file reads, and neither prints anything in a checkout:
//
//   1. a link that resolves to nothing — the router points at a guide that is not
//      where it says. In the plugin cache that is a dead pointer; in the
//      repository it is invisible, which is PKG02's class one directory over.
//   2. frontmatter a loader refuses or misreads — a `name` that is not the
//      directory's, a `description` missing or over its bound, an opening `---`
//      that is not on line 1. Claude Code answers the last by loading the body
//      with EMPTY metadata: the skill still exists and never triggers.
//
// The frontmatter contract is the Agent Skills specification's
// (https://agentskills.io/specification): `name` required, 1–64 characters,
// lowercase `a-z` and `0-9` joined by single hyphens with none at either edge,
// equal to the parent directory's name; `description` required, 1–1024 characters.
// Claude Code reads the same two fields and loads the spec's six without change
// (https://code.claude.com/docs/en/skills). The manifests are Claude Code's own
// (https://code.claude.com/docs/en/plugins-reference and /plugin-marketplaces):
// `.claude-plugin/plugin.json` with `name` required in kebab-case and every
// component path relative to the plugin root; `.claude-plugin/marketplace.json`
// with `name`, `owner.name` and `plugins[]` of `name` + `source`, a relative
// `source` resolving against the marketplace root. `claude plugin validate .`
// reads the same two files; this suite exists because CI has no `claude`.
//
// ⚠️ Scope, both edges. This suite asks whether a link resolves IN THE REPOSITORY.
// Whether it also ships is PKG02's question — `skills/` is in `files`, so PKG02
// asks it — and the two stay separate on purpose: a skill may link repository
// material by absolute URL, as the guides do, and this suite has no opinion on
// that. `version` is read only when present: the plugin carries none by design
// (commit-SHA versioning, so `package.json` stays the one version on disk), and a
// `version` that DOES appear must equal `package.json`'s, so the duplicate this
// avoids cannot come back quietly. Nothing here reads a skill's BODY for what it
// claims — that is the currency gate's job, and it reads `skills/` because the
// directory ships.
// ---------------------------------------------------------------------------

/** The specification's `name`: lowercase alphanumerics joined by single hyphens, none at either edge. */
const SKILL_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SKILL_NAME_MAX = 64;
const SKILL_DESCRIPTION_MAX = 1024;

/** The `plugin.json` fields whose string (or string[]) values are paths relative to the plugin root. */
const PLUGIN_PATH_FIELDS = ['skills', 'commands', 'agents', 'workflows', 'hooks', 'mcpServers', 'outputStyles', 'lspServers'];

type SkillFaultKind =
  | 'no-skills'
  | 'skill-without-file'
  | 'entry-skill-absent'
  | 'frontmatter-absent'
  | 'frontmatter-unclosed'
  | 'name-absent'
  | 'name-invalid'
  | 'name-mismatch'
  | 'description-absent'
  | 'description-too-long'
  | 'dead-link'
  | 'manifest-absent'
  | 'manifest-unreadable'
  | 'manifest-name'
  | 'manifest-path'
  | 'manifest-version'
  | 'marketplace-owner'
  | 'marketplace-plugins'
  | 'marketplace-entry'
  | 'marketplace-root-entry';

/** Every kind above, so the planted surfaces in SKL05 can be held to producing each one. */
const SKILL_FAULT_KINDS: SkillFaultKind[] = [
  'no-skills',
  'skill-without-file',
  'entry-skill-absent',
  'frontmatter-absent',
  'frontmatter-unclosed',
  'name-absent',
  'name-invalid',
  'name-mismatch',
  'description-absent',
  'description-too-long',
  'dead-link',
  'manifest-absent',
  'manifest-unreadable',
  'manifest-name',
  'manifest-path',
  'manifest-version',
  'marketplace-owner',
  'marketplace-plugins',
  'marketplace-entry',
  'marketplace-root-entry',
];

/** One thing wrong with the surface, named the way the refusal prints it. */
interface SkillFault {
  kind: SkillFaultKind;
  /** The file, or file:line, it was found in. */
  where: string;
  what: string;
}

interface SkillSurface {
  /** Every `skills/<dir>/SKILL.md`, repo-relative, in directory order. */
  skills: string[];
  /** Every relative link in those files. */
  links: DocLink[];
  /** The manifests that were there and parsed. */
  manifests: string[];
  /** `plugin.json`'s `name`, when it had a valid one. */
  pluginName: string | null;
  faults: SkillFault[];
}

/** What a loader reads off one SKILL.md before the body: the fence, and the scalars between its two `---`. */
interface SkillFrontmatter {
  /** `---` is the file's first line. */
  opened: boolean;
  /** A second `---` closes it. */
  closed: boolean;
  fields: Map<string, string>;
}

/**
 * The frontmatter of one SKILL.md, read the way the specification's own examples
 * are written: top-level `key: value` scalars, quoted or bare, plus the two block
 * spellings (`>` folds, `|` keeps lines) so a description written over several
 * lines reads as its text and not as a `>`. A nested map — `metadata:` — reads as
 * present with an empty value, which is all this suite asks of one.
 */
function readSkillFrontmatter(text: string): SkillFrontmatter {
  const lines = text.split('\n');
  const fields = new Map<string, string>();
  if (lines.length === 0 || lines[0].trim() !== '---') return { opened: false, closed: false, fields };
  let closed = false;
  for (let i = 1; i < lines.length; i++) {
    if (lines[i].trim() === '---') {
      closed = true;
      break;
    }
    const kv = /^([A-Za-z][\w-]*):(?:\s+(.*))?$/.exec(lines[i]);
    if (kv === null) continue;
    let value = (kv[2] ?? '').trim();
    if (/^[>|][-+]?$/.test(value)) {
      const fold = value.startsWith('>');
      const parts: string[] = [];
      while (i + 1 < lines.length && /^\s+\S/.test(lines[i + 1])) parts.push(lines[++i].trim());
      value = parts.join(fold ? ' ' : '\n');
    } else if (/^(["']).*\1$/.test(value)) {
      value = value.slice(1, -1);
    }
    fields.set(kv[1], value);
  }
  return { opened: true, closed, fields };
}

/**
 * Everything the suite reads, over one root — the repository, or a planted
 * directory — so the negative control runs the same code the positive one does.
 */
function auditSkillSurface(root: string): SkillSurface {
  const faults: SkillFault[] = [];
  const fault = (kind: SkillFaultKind, where: string, what: string): void => {
    faults.push({ kind, where, what });
  };
  const readJson = (path: string): Record<string, unknown> | null => {
    if (!existsSync(join(root, path))) {
      fault('manifest-absent', path, 'is not there');
      return null;
    }
    try {
      const parsed: unknown = JSON.parse(readFileSync(join(root, path), 'utf8'));
      if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
        fault('manifest-unreadable', path, 'is not a JSON object');
        return null;
      }
      return parsed as Record<string, unknown>;
    } catch (e) {
      fault('manifest-unreadable', path, `does not parse: ${e instanceof Error ? e.message : String(e)}`);
      return null;
    }
  };
  const kebab = (value: unknown): value is string => typeof value === 'string' && SKILL_NAME.test(value);
  const pkgPath = join(root, 'package.json');
  const pkgVersion: unknown = existsSync(pkgPath)
    ? (JSON.parse(readFileSync(pkgPath, 'utf8')) as { version?: unknown }).version
    : undefined;
  /** A `version` is optional everywhere; one that is written has to be the package's. */
  const versionAgrees = (where: string, version: unknown): void => {
    if (version === undefined || version === pkgVersion) return;
    fault(
      'manifest-version',
      where,
      `declares version ${JSON.stringify(version)}, and package.json holds ${JSON.stringify(pkgVersion ?? null)} — ` +
        'one version on disk, or none here',
    );
  };
  /** A plugin-root-relative path: `./x` (or `.`), no `..`, and there. */
  const pathThere = (where: string, value: unknown): void => {
    if (typeof value !== 'string') {
      fault('manifest-path', where, `is ${JSON.stringify(value ?? null)}, not a path`);
      return;
    }
    if (value !== '.' && !value.startsWith('./')) {
      fault('manifest-path', where, `"${value}" does not start with ./ (paths are relative to the plugin root)`);
      return;
    }
    if (value.split('/').includes('..')) {
      fault('manifest-path', where, `"${value}" climbs out of the plugin root`);
      return;
    }
    if (!existsSync(resolve(root, value))) fault('manifest-path', where, `"${value}" resolves to nothing`);
  };

  const manifests: string[] = [];

  // --- plugin.json ------------------------------------------------------------
  const pluginPath = '.claude-plugin/plugin.json';
  const plugin = readJson(pluginPath);
  let pluginName: string | null = null;
  if (plugin !== null) {
    manifests.push(pluginPath);
    if (kebab(plugin.name)) pluginName = plugin.name;
    else fault('manifest-name', pluginPath, `name is ${JSON.stringify(plugin.name ?? null)}; a kebab-case name is required`);
    versionAgrees(pluginPath, plugin.version);
    for (const field of PLUGIN_PATH_FIELDS) {
      const value = plugin[field];
      if (value === undefined) continue;
      if (Array.isArray(value)) {
        const entries: unknown[] = value;
        entries.forEach((entry, i) => pathThere(`${pluginPath} ${field}[${i}]`, entry));
      } else if (typeof value === 'string') {
        pathThere(`${pluginPath} ${field}`, value);
      }
      // An object here is inline configuration (hooks, mcpServers), not a path.
    }
  }

  // --- marketplace.json -------------------------------------------------------
  const marketPath = '.claude-plugin/marketplace.json';
  const market = readJson(marketPath);
  if (market !== null) {
    manifests.push(marketPath);
    if (!kebab(market.name)) {
      fault('manifest-name', marketPath, `name is ${JSON.stringify(market.name ?? null)}; a kebab-case name is required`);
    }
    const owner = market.owner;
    if (typeof owner !== 'object' || owner === null || typeof (owner as { name?: unknown }).name !== 'string') {
      fault('marketplace-owner', marketPath, 'owner.name is required and absent');
    }
    const plugins = market.plugins;
    if (!Array.isArray(plugins) || plugins.length === 0) {
      fault('marketplace-plugins', marketPath, 'plugins must be a non-empty array');
    } else {
      const entries: unknown[] = plugins;
      let rootEntry = false;
      entries.forEach((entry, i) => {
        const where = `${marketPath} plugins[${i}]`;
        if (typeof entry !== 'object' || entry === null) {
          fault('marketplace-entry', where, 'is not an object');
          return;
        }
        const { name, source, version } = entry as { name?: unknown; source?: unknown; version?: unknown };
        if (!kebab(name)) fault('marketplace-entry', where, `name is ${JSON.stringify(name ?? null)}; a kebab-case name is required`);
        versionAgrees(where, version);
        if (typeof source === 'string') {
          pathThere(`${where} source`, source);
          if (existsSync(resolve(root, source)) && resolve(root, source) === resolve(root)) {
            rootEntry = true;
            if (pluginName !== null && name !== pluginName) {
              fault(
                'marketplace-root-entry',
                where,
                `sources the plugin at the marketplace root as ${JSON.stringify(name ?? null)}, and its plugin.json ` +
                  `names it "${pluginName}" — the two are what \`/plugin install\` and the skill namespace read`,
              );
            }
          }
        } else if (typeof source !== 'object' || source === null) {
          fault(
            'marketplace-entry',
            where,
            `source is ${JSON.stringify(source ?? null)}; a relative path or a source object is required`,
          );
        }
      });
      if (!rootEntry) {
        fault(
          'marketplace-root-entry',
          marketPath,
          'no entry sources "./", so the plugin at this root is not installable from its own marketplace',
        );
      }
    }
  }

  // --- skills/ ----------------------------------------------------------------
  const skills: string[] = [];
  const links: DocLink[] = [];
  const skillsDir = join(root, 'skills');
  if (!existsSync(skillsDir) || !statSync(skillsDir).isDirectory()) {
    fault('no-skills', 'skills/', 'is not there');
  } else {
    for (const entry of readdirSync(skillsDir).sort()) {
      if (!statSync(join(skillsDir, entry)).isDirectory()) continue;
      const doc = `skills/${entry}/SKILL.md`;
      if (!existsSync(join(root, doc))) {
        fault('skill-without-file', `skills/${entry}/`, 'has no SKILL.md, so it is a directory and not a skill');
        continue;
      }
      skills.push(doc);
      const front = readSkillFrontmatter(readFileSync(join(root, doc), 'utf8'));
      if (!front.opened) {
        fault(
          'frontmatter-absent',
          doc,
          'does not open with `---` on line 1, so a loader reads the whole file as body and the skill has no ' +
            'description to match against',
        );
      } else if (!front.closed) {
        fault('frontmatter-unclosed', doc, 'opens a frontmatter block and never closes it');
      } else {
        const name = front.fields.get('name');
        if (name === undefined) {
          fault('name-absent', doc, 'has no `name`; the specification requires one, equal to the directory name');
        } else if (!SKILL_NAME.test(name) || name.length > SKILL_NAME_MAX) {
          fault(
            'name-invalid',
            doc,
            `name "${name}" is not 1–${SKILL_NAME_MAX} lowercase alphanumerics joined by single hyphens`,
          );
        } else if (name !== entry) {
          fault('name-mismatch', doc, `name "${name}" is not the directory name "${entry}"`);
        }
        const description = front.fields.get('description');
        if (description === undefined || description.trim() === '') {
          fault(
            'description-absent',
            doc,
            'has no `description`, which is the one thing an agent reads before deciding to load it',
          );
        } else if (description.length > SKILL_DESCRIPTION_MAX) {
          fault(
            'description-too-long',
            doc,
            `description is ${description.length} characters; the specification allows ${SKILL_DESCRIPTION_MAX}`,
          );
        }
      }
      for (const link of relativeLinks(root, doc)) {
        links.push(link);
        if (link.resolved === null) {
          fault('dead-link', `${doc}:${link.line}`, `${link.target} resolves outside the repository`);
        } else if (!existsSync(join(root, link.resolved))) {
          fault('dead-link', `${doc}:${link.line}`, `${link.target} -> ${link.resolved}, which is not in the repository`);
        }
      }
    }
    if (skills.length === 0) fault('no-skills', 'skills/', 'holds no <name>/SKILL.md');
  }
  if (pluginName !== null && !skills.includes(`skills/${pluginName}/SKILL.md`)) {
    fault(
      'entry-skill-absent',
      `skills/${pluginName}/SKILL.md`,
      `is not there — the plugin is named "${pluginName}", and the skill an agent reaches first is the one that ` +
        'carries that name',
    );
  }

  return { skills, links, manifests, pluginName, faults };
}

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

interface SkillClaimFault {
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

function skillClaimTruth(root: string): SkillClaimTruth {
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
function readSkillClaims(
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
const SKILL_CLAIM_PROBES: ReadonlyArray<{ row: string; stale: string; clean: string }> = [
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
const SKILL_CLAIM_BLIND_SPOTS: ReadonlyArray<{ row: string; stale: string; clean: string }> = [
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

// ---------------------------------------------------------------------------
// the skill surface as a host installs it — one folder, on its own (issue #831)
// ---------------------------------------------------------------------------
//
// ⭐ `SKL03` asks whether a link resolves IN THE REPOSITORY, and every link in
// the five skills did — `../../docs/AUTHORING.md` from `skills/rigc/`. That is
// also the one shape no host outside Claude Code installs in. Codex, Gemini CLI
// and Antigravity read `<workspace>/.agents/skills/<name>/`, and what lands
// there is one skill folder with nothing around it: a copy, or a link into
// `node_modules/rig-c/skills/<name>`. From there `../../docs/` is
// `.agents/docs/`, which does not exist, so the router sends its agent to a guide
// that is not there — and the repository, where SKL03 looks, is the one place
// that reads as fine.
//
// So the shapes are BUILT rather than reasoned about: every skill folder is put,
// alone, into a temp workspace beside a simulated `node_modules/rig-c/`
// holding exactly the shipped set (`expandShippedSet`, PKG02's derivation), and
// every guide reference in it is resolved from where it landed. Four forms are
// read, because each resolves against a different root:
//
//   - a relative link, from the SKILL.md's own directory — logically, as a
//     reader who is handed the path resolves it. ⚠️ The kernel resolves `..`
//     through a symlink physically, so `.agents/skills/rigc/../../docs/X` DOES
//     open when the folder is a link into the package; a reader that normalises
//     the path first gets `.agents/docs/X`. A reference that works for only one
//     kind of reader is not a reference, so the logical reading is the one held,
//     and the physical one is printed beside it.
//   - a repository URL, `https://github.com/rig-c/core/(blob|tree)/main/<p>`,
//     read as the tracked path `<p>` — offline, against the tree being measured.
//   - a package path, `node_modules/rig-c/<p>`, against the simulated package.
//   - a plugin path, `${CLAUDE_PLUGIN_ROOT}/<p>`, against the plugin root of the
//     shape — the repository for the marketplace, the package for `--plugin-dir`.
//
// The four shapes: the **repository** (the marketplace installs the whole tree,
// so this is its plugin cache as well), the **package as a plugin**
// (`claude --plugin-dir node_modules/rig-c`, whose root is the shipped set
// and nothing else), a **bare folder** copied into `.agents/skills/`, and a
// **symlinked folder** there — the relative link `rigc skills install` writes.
// ---------------------------------------------------------------------------

type SkillInstallShape = 'repository' | 'package as plugin' | 'bare folder' | 'symlinked folder';
const SKILL_INSTALL_SHAPES: SkillInstallShape[] = ['repository', 'package as plugin', 'bare folder', 'symlinked folder'];

type SkillReferenceForm = 'relative link' | 'repository URL' | 'package path' | 'plugin path';

interface SkillReference {
  /** `skills/<name>/SKILL.md:<line>`. */
  where: string;
  form: SkillReferenceForm;
  /** As written. */
  text: string;
}

interface SkillShapeReading {
  references: SkillReference[];
  /** Shape → how many of `references` resolve there. */
  resolved: Map<SkillInstallShape, number>;
  /** How many relative links open when `..` is resolved through the symlink rather than over the path. */
  physical: number;
  faults: string[];
}

const SKILL_REPO_URL = /https:\/\/github\.com\/rig-c\/core\/(?:blob|tree)\/main\/([A-Za-z\d_./-]*[A-Za-z\d_/-])/g;

const SKILL_PLUGIN_PATH = /\$\{CLAUDE_PLUGIN_ROOT\}\/([A-Za-z\d_./-]*[A-Za-z\d_/-])/g;

/**
 * Build the four shapes for every skill under `source` and resolve each of its
 * references in each. `shipped` is the package's file set and `tracked` the
 * tree's, both handed in so a planted surface is read by this same code.
 */
function readSkillInstallShapes(source: string, skills: string[], shipped: Set<string>, tracked: Set<string>, packageName: string): SkillShapeReading {
  const references: SkillReference[] = [];
  const resolved = new Map<SkillInstallShape, number>(SKILL_INSTALL_SHAPES.map((shape) => [shape, 0]));
  const faults: string[] = [];
  let physical = 0;
  const work = mkdtempSync(join(harnessTemp(), 'rigc-skill-shapes-'));
  try {
    // The package, as npm would lay it down: the shipped set and nothing else.
    const pkg = join(work, 'package', 'node_modules', packageName);
    for (const path of shipped) {
      if (!existsSync(join(source, path))) continue;
      mkdirSync(dirname(join(pkg, path)), { recursive: true });
      copyFileSync(join(source, path), join(pkg, path));
    }
    for (const doc of skills) {
      const name = basename(dirname(doc));
      if (!existsSync(join(pkg, 'skills', name, 'SKILL.md'))) {
        faults.push(`${doc} is not in the shipped set, so no installed shape has it to read`);
        continue;
      }
      // One workspace per skill and per installed shape, so a folder is read
      // with nothing but the package beside it.
      const installed = new Map<SkillInstallShape, string>();
      for (const shape of ['bare folder', 'symlinked folder'] as const) {
        const ws = join(work, shape.replace(/ /g, '-'), name);
        mkdirSync(join(ws, '.agents', 'skills'), { recursive: true });
        symlinkSync(relative(ws, join(work, 'package', 'node_modules')), join(ws, 'node_modules'), 'dir');
        const at = join(ws, '.agents', 'skills', name);
        if (shape === 'bare folder') cpSync(join(pkg, 'skills', name), at, { recursive: true });
        else symlinkSync(relative(dirname(at), join(ws, 'node_modules', packageName, 'skills', name)), at, 'dir');
        installed.set(shape, ws);
      }
      const lines = readFileSync(join(source, doc), 'utf8').split('\n');
      /** Where each shape reads this SKILL.md from, its workspace, and its plugin root. */
      const shapes: Array<{ shape: SkillInstallShape; root: string; docDir: string; plugin: string | null; pkgRoot: string }> = [
        { shape: 'repository', root: source, docDir: dirname(doc), plugin: source, pkgRoot: pkg },
        { shape: 'package as plugin', root: pkg, docDir: `skills/${name}`, plugin: pkg, pkgRoot: pkg },
        ...(['bare folder', 'symlinked folder'] as const).map((shape) => ({
          shape,
          root: installed.get(shape) ?? '',
          docDir: `.agents/skills/${name}`,
          plugin: null,
          pkgRoot: join(installed.get(shape) ?? '', 'node_modules', packageName),
        })),
      ];
      const add = (line: number, form: SkillReferenceForm, text: string, at: (s: (typeof shapes)[number]) => boolean): void => {
        const where = `${doc}:${String(line)}`;
        references.push({ where, form, text });
        for (const s of shapes) {
          if (at(s)) resolved.set(s.shape, (resolved.get(s.shape) ?? 0) + 1);
          else faults.push(`${where}  ${form} ${text} resolves to nothing in the ${s.shape}`);
        }
      };
      let fence: string | null = null;
      lines.forEach((line, i) => {
        const marker = /^ {0,3}(```+|~~~+)/.exec(line);
        if (marker !== null) {
          if (fence === null) fence = marker[1][0];
          else if (marker[1][0] === fence) fence = null;
        }
        // Paths are read in fences too: a command line is where a reader copies one from.
        for (const m of line.matchAll(SKILL_REPO_URL)) add(i + 1, 'repository URL', m[0], () => tracked.has(m[1]) || [...tracked].some((p) => p.startsWith(`${m[1].replace(/\/$/, '')}/`)));
        for (const m of line.matchAll(installedPathPattern(packageName, '[A-Za-z\\d_./-]*[A-Za-z\\d_/-]', true))) add(i + 1, 'package path', m[0], (s) => existsSync(join(s.pkgRoot, m[1])));
        for (const m of line.matchAll(SKILL_PLUGIN_PATH)) {
          // The plugin root is a Claude Code line; a shape with no plugin reads it as the package's.
          add(i + 1, 'plugin path', m[0], (s) => existsSync(join(s.plugin ?? s.pkgRoot, m[1])));
        }
        if (fence !== null || marker !== null) return;
        const targets = [
          ...[...line.matchAll(/!?\[(?:[^\]\\]|\\.)*\]\(\s*(<[^>]*>|[^()\s]*)/g)].map((m) => m[1]),
          ...[...line.matchAll(/^ {0,3}\[(?:[^\]\\]|\\.)+\]:\s*(<[^>]*>|\S+)/g)].map((m) => m[1]),
        ];
        for (const raw of targets) {
          const target = raw.startsWith('<') ? raw.slice(1, -1) : raw;
          if (target === '' || target.startsWith('#') || target.startsWith('//') || /^[a-z][a-z\d+.-]*:/i.test(target)) continue;
          const path = target.split('#')[0].split('?')[0];
          if (path === '') continue;
          add(i + 1, 'relative link', target, (s) => {
            const logical = resolve(s.root, s.docDir, path);
            const opens = relative(s.root, logical).startsWith('..') ? false : existsSync(logical);
            if (!opens && s.shape === 'symlinked folder' && existsSync(`${join(s.root, s.docDir)}/${path}`)) physical += 1;
            return opens;
          });
        }
      });
    }
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
  return { references, resolved, physical, faults };
}

function runSkillSurfaceSuite(): number {
  console.log('\n── the agent-skill surface: skills/ and .claude-plugin/ (issue #366) ──');
  let bad = 0;
  const say = (name: string, ok: boolean, detail: string, why: string): void => {
    bad += reportCase(name, ok, detail, why);
  };

  const root = ROOT;
  const surface = auditSkillSurface(root);
  const of = (...kinds: SkillFaultKind[]): SkillFault[] => surface.faults.filter((f) => kinds.includes(f.kind));
  const listed = (faults: SkillFault[]): string => faults.map((f) => `\n          ${f.where}  ${f.what}`).join('');

  // --- SKL01: the derivation floor -------------------------------------------
  // PKG01's argument once more. Which skills, which links, which manifests are all
  // derived, and each can come back empty — a `skills/` that was renamed, a
  // manifest that failed to parse, a link regex that matched nothing — and each of
  // those makes SKL02–SKL04 pass while reading nothing.
  const structural = of('no-skills', 'manifest-absent', 'manifest-unreadable', 'entry-skill-absent');
  // A pointer into docs/ is spelled one of two ways: a relative link, which SKL03
  // resolves in the repository, or since issue #831 a repository URL, which SKL10
  // resolves in every install shape. The floor is on the two together, so a skill
  // surface that moved from one spelling to the other is still required to point
  // somewhere — and one whose reader matched neither is still a fault.
  const intoDocs = surface.links.filter((l) => l.resolved !== null && l.resolved.startsWith('docs/')).length;
  const urls = surface.skills.flatMap((doc) => [...readFileSync(join(root, doc), 'utf8').matchAll(SKILL_REPO_URL)].map((m) => m[1]));
  const urlsIntoDocs = urls.filter((path) => path.startsWith('docs/')).length;
  say(
    'SKL01_THE_SKILL_SCAN_READ_BOTH_MANIFESTS_EVERY_SKILL_AND_THEIR_LINKS',
    structural.length === 0 &&
      surface.skills.length > 0 &&
      surface.manifests.length === 2 &&
      surface.links.length + urls.length > 0 &&
      intoDocs + urlsIntoDocs > 0,
    structural.length > 0
      ? `the surface is not whole:${listed(structural)}`
      : `${surface.skills.length} skill(s) — ${surface.skills.map((s) => basename(dirname(s))).join(', ')} — under ` +
        `plugin "${surface.pluginName}"; both manifests read; ${surface.links.length} relative link(s) and ` +
        `${urls.length} repository URL(s), ${intoDocs + urlsIntoDocs} of them into docs/`,
    'SKL02–SKL04 are scans over a derived list, and every step of the derivation can come back empty; a manifest ' +
      'that did not parse or a skills directory that moved would otherwise report a clean surface',
  );

  // --- SKL02: the frontmatter -------------------------------------------------
  const front = of(
    'skill-without-file',
    'frontmatter-absent',
    'frontmatter-unclosed',
    'name-absent',
    'name-invalid',
    'name-mismatch',
    'description-absent',
    'description-too-long',
  );
  say(
    'SKL02_EVERY_SKILL_CARRIES_THE_FRONTMATTER_THE_SPECIFICATION_REQUIRES',
    front.length === 0,
    front.length === 0
      ? `${surface.skills.length} skill(s) open with \`---\` on line 1, close it, name themselves after their ` +
        `directory in the specification's alphabet, and describe themselves inside ${SKILL_DESCRIPTION_MAX} characters`
      : `${front.length} skill(s) a loader would refuse or misread:${listed(front)}`,
    'a skill with unparseable or absent frontmatter loads with empty metadata — it exists and never triggers — and a ' +
      '`name` that is not the directory name is refused by the specification and re-keyed by Claude Code, so the ' +
      'two fields the whole surface turns on are asserted, not assumed',
  );

  // --- SKL03: the links -------------------------------------------------------
  const dead = of('dead-link', 'manifest-path');
  say(
    'SKL03_EVERY_RELATIVE_LINK_IN_THE_SKILL_SURFACE_RESOLVES_IN_THE_REPOSITORY',
    dead.length === 0,
    dead.length === 0
      ? `${surface.links.length} relative link(s) across ${surface.skills.length} skill(s), and every path the ` +
        'manifests name, resolve to a file or directory in the repository'
      : `${dead.length} pointer(s) resolve to nothing:${listed(dead)}`,
    'a router is nothing but its pointers: a skill that links a guide which is not where it says has told the ' +
      'agent to open a file that does not exist, and the repository is the one place that reads as fine',
  );

  // --- SKL04: the manifests agree ---------------------------------------------
  const manifest = of(
    'manifest-name',
    'manifest-version',
    'marketplace-owner',
    'marketplace-plugins',
    'marketplace-entry',
    'marketplace-root-entry',
  );
  say(
    'SKL04_THE_MANIFESTS_NAME_ONE_PLUGIN_AND_AGREE_WITH_PACKAGE_JSON',
    manifest.length === 0,
    manifest.length === 0
      ? `plugin "${surface.pluginName}" is the entry the marketplace sources at "./", the marketplace names an ` +
        'owner, and no manifest carries a version that package.json does not'
      : `${manifest.length} disagreement(s):${listed(manifest)}`,
    '`/plugin install` reads the marketplace entry and the skill namespace reads plugin.json, so the two names are ' +
      'one fact stated twice; and a `version` written here would be a hand-maintained copy of package.json, which ' +
      'is the class of drift the currency gate exists against',
  );

  // --- SKL05: the planted surfaces --------------------------------------------
  // The reader above, aimed at directories built to be wrong in every way it
  // knows, and at one built to be right. Two-sided like CUR06: a check that
  // stops matching goes silent rather than red, and a check that starts matching
  // good input is the false refusal this file exists against.
  const plant = (label: string, files: Record<string, string>): string => {
    const dir = mkdtempSync(join(harnessTemp(), `rigc-skills-${label}-`));
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(join(dir, dirname(path)), { recursive: true });
      writeFileSync(join(dir, path), text);
    }
    return dir;
  };
  const broken = plant('broken', {
    'package.json': '{ "name": "probe", "version": "9.9.9" }\n',
    '.claude-plugin/plugin.json': '{ "name": "probe", "version": "1.0.0", "skills": ["./skills/", "./nowhere/"] }\n',
    '.claude-plugin/marketplace.json':
      '{ "name": "Probe Market", "plugins": [ { "name": "other", "source": "./" }, ' +
      '{ "name": "gone", "source": "./missing" }, { "name": "Bad Name", "source": 42 } ] }\n',
    'skills/probe/SKILL.md': '---\nname: not-probe\n---\n\nSee [the guide](../../docs/NOWHERE.md).\n',
    'skills/hollow/.keep': '',
    'skills/late/SKILL.md': '\n---\nname: late\ndescription: opens on line 2\n---\n',
    'skills/open/SKILL.md': '---\nname: open\ndescription: never closes\n',
    'skills/Bad_Name/SKILL.md': '---\nname: Bad_Name\ndescription: uppercase and an underscore\n---\n',
    'skills/long/SKILL.md': `---\nname: long\ndescription: ${'x'.repeat(SKILL_DESCRIPTION_MAX + 1)}\n---\n`,
    'skills/nameless/SKILL.md': '---\ndescription: has no name\n---\n',
  });
  const empty = plant('empty', {
    '.claude-plugin/plugin.json': '{ "name": "probe" }\n',
    '.claude-plugin/marketplace.json': 'not json\n',
  });
  const bare = plant('bare', {
    '.claude-plugin/marketplace.json': '{ "name": "bare", "owner": { "name": "somebody" }, "plugins": [] }\n',
  });
  const clean = plant('clean', {
    'package.json': '{ "name": "probe", "version": "9.9.9" }\n',
    'README.md': '# probe\n',
    '.claude-plugin/plugin.json': '{ "name": "probe" }\n',
    '.claude-plugin/marketplace.json':
      '{ "name": "probe", "owner": { "name": "somebody" }, "plugins": [ { "name": "probe", "source": "./" } ] }\n',
    'skills/probe/SKILL.md':
      '---\nname: probe\ndescription: >\n  A folded description,\n  over two lines.\nlicense: MIT\n---\n\n' +
      'See [the readme](../../README.md).\n',
  });
  const planted = [broken, empty, bare].flatMap((dir) => auditSkillSurface(dir).faults);
  const seen = new Set(planted.map((f) => f.kind));
  const missed = SKILL_FAULT_KINDS.filter((kind) => !seen.has(kind));
  const cleanFaults = auditSkillSurface(clean).faults;
  const folded = readSkillFrontmatter(readFileSync(join(clean, 'skills/probe/SKILL.md'), 'utf8')).fields.get(
    'description',
  );
  const foldedRight = folded === 'A folded description, over two lines.';
  say(
    'SKL05_A_PLANTED_SURFACE_FAULTS_IN_EVERY_WAY_THIS_GATE_READS_AND_A_CLEAN_ONE_IN_NONE',
    missed.length === 0 && cleanFaults.length === 0 && foldedRight,
    missed.length > 0
      ? `planted defects the reader did NOT fault: ${missed.join(', ')}`
      : cleanFaults.length > 0
        ? `a correct surface was refused:${listed(cleanFaults)}`
        : !foldedRight
          ? `a folded description read as ${JSON.stringify(folded ?? null)}`
          : `${planted.length} fault(s) across three planted surfaces cover all ${SKILL_FAULT_KINDS.length} kinds this ` +
            'reader knows, a correct surface produces none, and a description folded over two lines reads as its text',
    'a gate nobody has seen fail is not a gate: every refusal above is exercised on input built to trigger it, and ' +
      'the clean surface is the positive control that keeps the reader from refusing what the specification allows',
  );

  // --- SKL06: the body scan's derivation floor -------------------------------
  // SKL01's argument about the same surface one layer in. Every quantity SKL07
  // and SKL08 read is derived and each can come back empty — a `docs/` that moved
  // and so has no sections, a usage banner that stopped printing its commands, a
  // reference form that no longer matches the way these files spell it — and each
  // of those makes the two cases below pass over text they never read.
  const truth = skillClaimTruth(root);
  const bodies = surface.skills.map((path) => ({ path, text: readFileSync(join(root, path), 'utf8') }));
  const claims = readSkillClaims(bodies, truth);
  const claimSites = (limb: string): number => claims.sites.get(limb) ?? 0;
  const thinForms = ['assertion reference', 'section reference', 'command', 'flag', 'negative verdict'].filter(
    (limb) => claimSites(limb) === 0,
  );
  say(
    'SKL06_THE_SKILL_BODY_SCAN_READ_THE_REGISTRY_THE_SECTIONS_THE_COMMANDS_AND_EVERY_SKILL',
    bodies.length > 0 &&
      bodies.every((body) => body.text.trim() !== '') &&
      truth.names.size > 0 &&
      truth.commands.size > 0 &&
      truth.flags.size > 0 &&
      [...truth.sections.values()].some((numbers) => numbers.size > 0) &&
      thinForms.length === 0,
    thinForms.length > 0
      ? `${thinForms.length} form(s) matched nothing across ${bodies.length} skill(s): ${thinForms.join(', ')}`
      : `${bodies.length} skill body(ies) read against ${truth.names.size} registry rule(s), ` +
        `${truth.commands.size} command(s), ${truth.flags.size} flag(s) and ${truth.sections.size} page(s) of headings — ` +
        `${claimSites('assertion reference')} rule mention(s), ${claimSites('section reference')} section ` +
        `reference(s), ${claimSites('command')} command mention(s), ${claimSites('flag')} flag mention(s) and ${claimSites('negative verdict')} ` +
        'negative verdict(s)',
    'each figure below is a count of what a form matched, and a form that has stopped matching the way these files ' +
      'are written goes SILENT rather than red; the negative-verdict floor is the sharpest of the five, because one ' +
      'unanchored sentence is the whole of what issue #673 found',
  );

  // --- SKL07: every reference a skill makes resolves --------------------------
  const unresolved = claims.faults.filter((f) => f.kind !== 'verdict');
  const claimListed = (faults: SkillClaimFault[]): string =>
    faults.map((f) => `\n          ${f.where}  ${f.what}`).join('');
  say(
    'SKL07_EVERY_RULE_SECTION_AND_COMMAND_A_SKILL_NAMES_RESOLVES_IN_THE_TOOL',
    unresolved.length === 0,
    unresolved.length === 0
      ? `${claimSites('assertion reference')} rule mention(s), ${claimSites('section reference')} \`§N.M\` ` +
        `reference(s), ${claimSites('command')} command spelling(s) and ${claimSites('flag')} \`--flag\` ` +
        `spelling(s) across ${bodies.length} skill(s) all resolve — the rules against the registry, the sections ` +
        'against the headings of the page each sentence names, the commands and flags against rigc\'s own usage and `--help`'
      : `${unresolved.length} reference(s) resolve to nothing:${claimListed(unresolved)}`,
    'a skill is read by an agent that cannot open a second window: a renamed rule, a renumbered section or a ' +
      'command or flag that never existed sends it to look for something that is not there, and the repository — where the ' +
      'reader knows what was meant — is the one place that reads as fine',
  );

  // --- SKL08: a verdict the registry can be held against ----------------------
  const unanchored = claims.faults.filter((f) => f.kind === 'verdict');
  say(
    'SKL08_A_SKILL_THAT_SAYS_NOTHING_MEASURES_THIS_NAMES_THE_RULE_IT_IS_SPEAKING_ABOUT',
    unanchored.length === 0,
    unanchored.length === 0
      ? `${claimSites('negative verdict')} negative verdict(s) across ${bodies.length} skill(s), each naming a rule ` +
        `the registry's ${truth.names.size} hold — the form this file can check, and \`SKL09\` measures the four ` +
        'kinds of staleness it cannot see'
      : `${unanchored.length} verdict(s) the registry contradicts or cannot be held against:${claimListed(unanchored)}`,
    'whether a claim is TRUE is not readable here, so the blanket form is what is refused: a sentence saying the ' +
      'toolchain measures nothing about X, with no rule named, cannot be compared against anything — which is ' +
      'exactly how `skills/face` went on telling agents that a folded mesh gates green for the two months after ' +
      '`A39_DEFORM_KEEPS_TRIANGLE_WINDING` began refusing one',
  );

  // --- SKL09: the reader on the sentences that shipped ------------------------
  // #673's rows in both spellings, and the two halves are two different claims:
  // the first that the defect faults and its repair does not, the second that the
  // rows this reader CANNOT read are silent in both spellings. The second is what
  // keeps the blind-spot list above from being prose nobody measures.
  const probeFile = 'skills/probe/SKILL.md';
  const probeHead = '---\nname: probe\ndescription: a planted skill body\n---\n\n';
  const probeLine = probeHead.split('\n').length;
  const readProbe = (body: string): SkillClaimFault[] =>
    readSkillClaims([{ path: probeFile, text: `${probeHead}${body}\n` }], truth).faults;
  const probeRows = SKILL_CLAIM_PROBES.map((probe) => {
    const stale = readProbe(probe.stale);
    const clean = readProbe(probe.clean);
    const located = stale.every((fault) => fault.where === `${probeFile}:${String(probeLine)}`);
    return { probe, stale, clean, ok: stale.length > 0 && located && clean.length === 0 };
  });
  const blindRows = SKILL_CLAIM_BLIND_SPOTS.map((probe) => {
    const stale = readProbe(probe.stale);
    const clean = readProbe(probe.clean);
    return { probe, stale, clean, ok: stale.length === 0 && clean.length === 0 };
  });
  const brokenProbes = probeRows.filter((row) => !row.ok);
  const brokenBlind = blindRows.filter((row) => !row.ok);
  say(
    'SKL09_THE_SENTENCES_THAT_SHIPPED_FAULT_THEIR_REPAIRS_DO_NOT_AND_THE_ROWS_THIS_READER_CANNOT_SEE_ARE_SILENT_IN_BOTH',
    brokenProbes.length === 0 && brokenBlind.length === 0,
    brokenProbes.length > 0
      ? brokenProbes
          .map(
            (row) =>
              `${row.probe.row}: the shipped sentence faulted ${row.stale.length} time(s) ` +
              `(${row.stale.map((f) => f.where).join(', ') || 'nowhere'}, and line ${String(probeLine)} is where it ` +
              `was planted) and its repair faulted ${row.clean.length} time(s)`,
          )
          .join('\n          ')
      : brokenBlind.length > 0
        ? brokenBlind
            .map(
              (row) =>
                `${row.probe.row} is listed as unreadable and the reader answered: ${row.stale.length} fault(s) on ` +
                `the shipped sentence, ${row.clean.length} on its repair`,
            )
            .join('\n          ')
        : `${probeRows.length} row(s) this reader sees fault on the sentence that shipped — ` +
          `${probeRows.reduce((n, row) => n + row.stale.length, 0)} fault(s), each naming the planted file and ` +
          `line ${String(probeLine)} — and none on the repair; ${blindRows.length} row(s) it cannot see are silent ` +
          'in both spellings, which is what makes the four blind spots a measurement instead of a comment',
    'a gate nobody has seen fail is not a gate, and a gate whose REACH nobody has measured is a gate that grows a ' +
      'comment instead of a case: the second half goes red the day a widening makes a blind spot readable, so the ' +
      'list above cannot quietly stop being true',
  );


  // --- SKL10: every guide reference resolves in every install shape ---------
  // SKL03's question asked of the three shapes it cannot see. The shipped set is
  // PKG02's own derivation, so the package the shapes are built around is the
  // one npm would install and not a copy of the repository.
  const allowlist = (JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { files?: string[] }).files ?? [];
  const { shipped: shippedSet, unreadable: unexpanded } = expandShippedSet(root, allowlist);
  const trackedSet = new Set(trackedFiles(root));
  const packageName = packageNameOf(root);
  const shapes = readSkillInstallShapes(root, surface.skills, shippedSet, trackedSet, packageName);
  const perSkill = new Map(surface.skills.map((doc) => [doc, shapes.references.filter((r) => r.where.startsWith(`${doc}:`)).length]));
  const unreferenced = [...perSkill].filter(([, n]) => n === 0).map(([doc]) => doc);
  const shapeFloor = [
    ...(unexpanded.length > 0 ? [`the shipped set did not expand: ${unexpanded.join('; ')}`] : []),
    ...(surface.skills.length === 0 ? ['no skill was read'] : []),
    ...unreferenced.map((doc) => `${doc} makes no guide reference in any form this reader knows, so nothing about it was measured`),
  ];
  const shapeProbes = [...shapeFloor, ...shapes.faults];
  const shapesHeld = shapeProbes.length === 0;
  const byForm = (form: SkillReferenceForm): number => shapes.references.filter((r) => r.form === form).length;
  say(
    'SKL10_EVERY_GUIDE_REFERENCE_A_SKILL_MAKES_RESOLVES_IN_ALL_FOUR_INSTALL_SHAPES',
    shapesHeld,
    probeDetail(
      shapesHeld,
      shapeProbes,
      `${shapes.references.length} reference(s) across ${surface.skills.length} skill(s) — ${byForm('relative link')} ` +
        `relative link(s), ${byForm('repository URL')} repository URL(s), ${byForm('package path')} package path(s), ` +
        `${byForm('plugin path')} plugin path(s) — resolve in each of ` +
        SKILL_INSTALL_SHAPES.map((shape) => `the ${shape} (${String(shapes.resolved.get(shape) ?? 0)})`).join(', ') +
        `, with each folder installed alone beside a package of ${shippedSet.size} shipped file(s)`,
      (n) =>
        `${n} fault(s) over ${shapes.references.length} reference(s), which resolve ` +
        SKILL_INSTALL_SHAPES.map((shape) => `${String(shapes.resolved.get(shape) ?? 0)} in the ${shape}`).join(', ') +
        ` (${shapes.physical} of the relative links open in the symlinked folder only when \`..\` is resolved ` +
        'through the link):',
    ),
    'issue #831: every guide link was `../../docs/…`, which resolves in the repository and in no folder a host other ' +
      'than Claude Code installs — so SKL03 read green over a router whose every pointer was dead where three of the ' +
      'four hosts would read it',
  );

  // --- SKL11: the shapes, planted --------------------------------------------
  // A planted package through the same reader: each defect is one line, in its
  // own skill, and is required to fault in exactly the shapes it breaks — the
  // climbing link in the two installed shapes and nowhere else, which is the
  // whole of the difference between this reader and SKL03's.
  const plantRoot = mkdtempSync(join(harnessTemp(), 'rigc-skill-shape-plant-'));
  const plantFiles: Record<string, string> = {
    'README.md': '# probe\n',
    'docs/GUIDE.md': '# a shipped guide\n',
    'docs/UNSHIPPED.md': '# a guide the package leaves out\n',
    'skills/climbs/SKILL.md': '---\nname: climbs\ndescription: x\n---\n\n[GUIDE.md](../../docs/GUIDE.md)\n',
    'skills/unshipped/SKILL.md': `---\nname: unshipped\ndescription: x\n---\n\n\`node_modules/${packageName}/docs/UNSHIPPED.md\`\n`,
    'skills/deadurl/SKILL.md':
      '---\nname: deadurl\ndescription: x\n---\n\n[GUIDE.md](https://github.com/rig-c/core/blob/main/docs/NOWHERE.md)\n',
    'skills/deadplugin/SKILL.md': '---\nname: deadplugin\ndescription: x\n---\n\n`${CLAUDE_PLUGIN_ROOT}/docs/NOWHERE.md`\n',
    'skills/clean/SKILL.md':
      '---\nname: clean\ndescription: x\n---\n\n[GUIDE.md](https://github.com/rig-c/core/blob/main/docs/GUIDE.md), ' +
      `installed at \`node_modules/${packageName}/docs/GUIDE.md\` and in the plugin at \`\${CLAUDE_PLUGIN_ROOT}/docs/\`, ` +
      'beside [a file of its own](notes.md).\n',
    'skills/clean/notes.md': 'notes\n',
  };
  for (const [path, text] of Object.entries(plantFiles)) {
    mkdirSync(join(plantRoot, dirname(path)), { recursive: true });
    writeFileSync(join(plantRoot, path), text);
  }
  const plantTracked = new Set(Object.keys(plantFiles));
  const plantShipped = new Set([...plantTracked].filter((path) => path !== 'docs/UNSHIPPED.md'));
  const plantedSkill = (name: string): SkillShapeReading => readSkillInstallShapes(plantRoot, [`skills/${name}/SKILL.md`], plantShipped, plantTracked, packageName);
  const expectShapes: Array<[string, SkillInstallShape[]]> = [
    ['climbs', ['bare folder', 'symlinked folder']],
    ['unshipped', SKILL_INSTALL_SHAPES],
    ['deadurl', SKILL_INSTALL_SHAPES],
    ['deadplugin', SKILL_INSTALL_SHAPES],
    ['clean', []],
  ];
  const plantProbes: string[] = [];
  let plantFaults = 0;
  let climbPhysical = 0;
  for (const [name, broken] of expectShapes) {
    const reading = plantedSkill(name);
    plantFaults += reading.faults.length;
    if (name === 'climbs') climbPhysical = reading.physical;
    if (reading.references.length !== (name === 'clean' ? 4 : 1)) {
      plantProbes.push(`skills/${name} was read as ${reading.references.length} reference(s)`);
    }
    for (const shape of SKILL_INSTALL_SHAPES) {
      const faulted = reading.faults.some((f) => f.endsWith(`in the ${shape}`));
      if (faulted !== broken.includes(shape)) {
        plantProbes.push(`skills/${name} ${faulted ? 'faulted' : 'did not fault'} in the ${shape}`);
      }
    }
  }
  rmSync(plantRoot, { recursive: true, force: true });
  const plantHeld = plantProbes.length === 0;
  say(
    'SKL11_A_CLIMBING_LINK_AN_UNSHIPPED_GUIDE_AND_A_DEAD_URL_FAULT_IN_THE_SHAPES_THEY_BREAK_AND_A_CLEAN_SKILL_IN_NONE',
    plantHeld,
    probeDetail(
      plantHeld,
      plantProbes,
      `${plantFaults} fault(s) over five planted skills, each in exactly the shapes its defect breaks: ` +
        '`../../docs/GUIDE.md` in the bare and the symlinked folder and in neither the repository nor the package as a plugin; a package ' +
        'path to a guide `files` leaves out, a repository URL to no file and a plugin path to no file in all four; ' +
        `and none on a skill using each form correctly. The climbing link opens ${climbPhysical} time(s) through the ` +
        'symlink when `..` is resolved physically, which is why the logical reading is the one held',
    ),
    'a gate nobody has seen fail is not a gate, and this one is two-sided on purpose: a climbing link that faulted ' +
      'in the repository would be SKL03 again, and one that did not fault in the installed shapes would be the defect',
  );

  // --- SKL12: names that survive a flat directory -----------------------------
  // `.agents/skills/` has no namespace, so a skill called `motion` beside
  // somebody else's `motion` is a coin toss — Codex lists both, Gemini CLI takes
  // the higher-precedence one — and the entry skill's routing table, which names
  // skills by that bare word, points at whichever won. Every skill carries the
  // plugin's name, every own skill the router hands an agent is a skill that ships,
  // and every sibling package row (`| The request is… | Tool | Skill |`) routes
  // `@rig-c/<sub>` to `rig-<sub>` (issue #1672).
  const namingFaults = (skillDocs: string[], plugin: string | null, router: string | null): { faults: string[]; routed: number; siblingRouted: number } => {
    const faults: string[] = [];
    const names = skillDocs.map((doc) => basename(dirname(doc)));
    if (plugin === null) faults.push('no plugin name to hold the skill names to');
    for (const name of names) {
      if (plugin !== null && name !== plugin && !name.startsWith(`${plugin}-`)) {
        faults.push(`skills/${name} is not "${plugin}" and does not start with "${plugin}-", so in a flat skills directory it is anybody's ${name}`);
      }
    }
    let routed = 0;
    let siblingRouted = 0;
    if (router === null) {
      faults.push('the entry skill could not be read, so no routed name was checked');
      return { faults, routed, siblingRouted };
    }
    const SIBLING_ROW_CONTRACTS: Readonly<Record<string, { required: readonly string[]; forbidden: readonly string[] }>> = {
      'rig-parts': { required: ['See-through', 'painting'], forbidden: ['loose PNGs'] },
      'rig-pose': { required: ['body-18', 'retarget'], forbidden: ['chainfit', 'rigc pose'] },
      'rig-review': { required: ['person', 'feedback'], forbidden: ['rigc review'] },
      'rig-play': { required: ['skeleton.model.json', 'DOM'], forbidden: ['Spine pair', 'skeleton.json'] },
      'rig-pixi': { required: ['skeleton.model.json', 'PixiJS 8'], forbidden: ['Spine pair', 'skeleton.json'] },
      'rig-phaser': { required: ['skeleton.model.json', 'Phaser 4.2+'], forbidden: ['Spine pair', 'skeleton.json'] },
      'rig-three': { required: ['skeleton.model.json', 'Three.js'], forbidden: ['Spine pair', 'skeleton.json'] },
    };
    let column = -1;
    let toolColumn = -1;
    router.split('\n').forEach((line, i) => {
      if (!line.startsWith('|')) {
        column = -1;
        toolColumn = -1;
        return;
      }
      const cells = line.split('|').slice(1, -1).map((cell) => cell.trim());
      if (column === -1) {
        column = cells.indexOf('Skill');
        toolColumn = cells.indexOf('Tool');
        return;
      }
      const named = /^`([^`]+)`$/.exec(cells[column] ?? '')?.[1];
      if (named === undefined) return;
      if (toolColumn !== -1) {
        siblingRouted += 1;
        const pkgSub = /`@rig-c\/([a-z0-9-]+)`/.exec(cells[toolColumn] ?? '')?.[1];
        const expected = pkgSub === undefined ? null : `rig-${pkgSub}`;
        if (expected === null || named !== expected) {
          faults.push(
            `the router's line ${i + 1} routes tool ${cells[toolColumn] ?? '(none)'} to skill \`${named}\`, where ${expected === null ? 'a `@rig-c/<name>` tool cell' : `\`${expected}\``} was required`,
          );
          return;
        }
        const requestCell = cells[0] ?? '';
        const contract = SIBLING_ROW_CONTRACTS[named];
        if (contract !== undefined) {
          for (const reqTerm of contract.required) {
            if (!requestCell.includes(reqTerm)) {
              faults.push(`the router's line ${i + 1} for \`${named}\` omits required frontmatter term ${JSON.stringify(reqTerm)}: ${JSON.stringify(requestCell)}`);
            }
          }
          for (const badTerm of contract.forbidden) {
            if (requestCell.includes(badTerm)) {
              faults.push(`the router's line ${i + 1} for \`${named}\` contains forbidden conflation ${JSON.stringify(badTerm)}: ${JSON.stringify(requestCell)}`);
            }
          }
        }
        return;
      }
      routed += 1;
      if (!names.includes(named)) faults.push(`the router's line ${i + 1} sends an agent to skill \`${named}\`, and no skill of that name ships`);
    });
    if (routed === 0) faults.push('the entry skill\'s routing table named no skill, so the router\'s pointers were not read');
    return { faults, routed, siblingRouted };
  };
  const entryDoc = surface.pluginName === null ? null : join(root, 'skills', surface.pluginName, 'SKILL.md');
  const naming = namingFaults(surface.skills, surface.pluginName, entryDoc !== null && existsSync(entryDoc) ? readFileSync(entryDoc, 'utf8') : null);
  const table = '| The request is… | Open | Skill |\n| --- | --- | --- |\n';
  const siblingTable = '\n| The request is… | Tool | Skill |\n| --- | --- | --- |\n';
  const namingPlants: Array<[string, string[], string, number]> = [
    ['a bare name', ['skills/probe/SKILL.md', 'skills/motion/SKILL.md'], `${table}| a move | x | \`motion\` |\n`, 1],
    ['a routed name that does not ship', ['skills/probe/SKILL.md', 'skills/probe-motion/SKILL.md'], `${table}| a move | x | \`probe-moves\` |\n`, 1],
    ['a table that routes nowhere', ['skills/probe/SKILL.md'], `${table}| a person | x | — |\n`, 1],
    ['a sibling row whose skill does not match its @rig-c/<name> tool', ['skills/probe/SKILL.md', 'skills/probe-motion/SKILL.md'], `${table}| a move | x | \`probe-motion\` |\n${siblingTable}| Turn one painting and See-through into a rig | \`@rig-c/parts\` | \`parts\` |\n`, 1],
    ['a sibling row that conflates rig-pose with chainfit', ['skills/probe/SKILL.md', 'skills/probe-motion/SKILL.md'], `${table}| a move | x | \`probe-motion\` |\n${siblingTable}| retarget a body-18 pose (chainfit) | \`@rig-c/pose\` | \`rig-pose\` |\n`, 1],
    ['a clean surface', ['skills/probe/SKILL.md', 'skills/probe-motion/SKILL.md'], `${table}| a move | x | \`probe-motion\` |\n${siblingTable}| Turn one painting and See-through into a rig | \`@rig-c/parts\` | \`rig-parts\` |\n`, 0],
  ];
  const namingProbes = [
    ...naming.faults,
    ...(naming.siblingRouted < 7 ? [`the entry skill's sibling routing table named ${naming.siblingRouted} sibling skill(s); at least 7 were required`] : []),
  ];
  for (const [label, docs, router, expected] of namingPlants) {
    const got = namingFaults(docs, 'probe', router).faults.length;
    if (got !== expected) namingProbes.push(`the plant "${label}" produced ${got} fault(s); ${expected} was required`);
  }
  const namingHeld = namingProbes.length === 0;
  say(
    'SKL12_EVERY_SKILL_CARRIES_THE_PLUGIN_NAME_AND_EVERY_SKILL_THE_ROUTER_NAMES_SHIPS',
    namingHeld,
    probeDetail(
      namingHeld,
      namingProbes,
      `${surface.skills.length} skill(s) named "${surface.pluginName ?? ''}" or "${surface.pluginName ?? ''}-…", the ` +
        `entry skill's guide table routes to ${naming.routed} of them by name (each one that ships) and its sibling ` +
        `table routes ${naming.siblingRouted} \`@rig-c/<name>\` tool(s) to \`rig-<name>\` with their frontmatter domain terms and no core-command conflation; six planted surfaces — ` +
        'a bare name, a routed name that does not ship, a table routing nowhere, a mismatched sibling skill, a conflated sibling description, and a clean one — fault 1, 1, 1, 1, 1 and 0 times',
    ),
    'issues #831, #1672: `face`, `motion`, `rigging` and `ingest` are namespaced under the Claude plugin and bare everywhere ' +
      'else, and the router named them by the bare word — a pointer that resolves to whatever else is installed under it',
  );
  return bad;
}

export { runSkillSurfaceSuite };
