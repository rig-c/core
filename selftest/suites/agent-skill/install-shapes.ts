import { harnessTemp } from '../../support/harness-temp.ts';
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { installedPathPattern } from '../../support/package-paths.ts';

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

export type SkillInstallShape = 'repository' | 'package as plugin' | 'bare folder' | 'symlinked folder';
export const SKILL_INSTALL_SHAPES: SkillInstallShape[] = ['repository', 'package as plugin', 'bare folder', 'symlinked folder'];

export type SkillReferenceForm = 'relative link' | 'repository URL' | 'package path' | 'plugin path';

interface SkillReference {
  /** `skills/<name>/SKILL.md:<line>`. */
  where: string;
  form: SkillReferenceForm;
  /** As written. */
  text: string;
}

export interface SkillShapeReading {
  references: SkillReference[];
  /** Shape → how many of `references` resolve there. */
  resolved: Map<SkillInstallShape, number>;
  /** How many relative links open when `..` is resolved through the symlink rather than over the path. */
  physical: number;
  faults: string[];
}

export const SKILL_REPO_URL = /https:\/\/github\.com\/rig-c\/core\/(?:blob|tree)\/main\/([A-Za-z\d_./-]*[A-Za-z\d_/-])/g;

const SKILL_PLUGIN_PATH = /\$\{CLAUDE_PLUGIN_ROOT\}\/([A-Za-z\d_./-]*[A-Za-z\d_/-])/g;

/**
 * Build the four shapes for every skill under `source` and resolve each of its
 * references in each. `shipped` is the package's file set and `tracked` the
 * tree's, both handed in so a planted surface is read by this same code.
 */
export function readSkillInstallShapes(source: string, skills: string[], shipped: Set<string>, tracked: Set<string>, packageName: string): SkillShapeReading {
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
