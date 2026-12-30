import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { type DocLink, relativeLinks } from '../../support/package-paths.ts';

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
export const SKILL_DESCRIPTION_MAX = 1024;

/** The `plugin.json` fields whose string (or string[]) values are paths relative to the plugin root. */
const PLUGIN_PATH_FIELDS = ['skills', 'commands', 'agents', 'workflows', 'hooks', 'mcpServers', 'outputStyles', 'lspServers'];

export type SkillFaultKind =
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
export const SKILL_FAULT_KINDS: SkillFaultKind[] = [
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
export interface SkillFault {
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
export function readSkillFrontmatter(text: string): SkillFrontmatter {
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
export function auditSkillSurface(root: string): SkillSurface {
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
