import { CURRENCY_HEADER_LINES, linesOutsideFences } from '../../support/doc-text.ts';
import { floorProbes } from '../../support/floor-probes.ts';
import { harnessTemp } from '../../support/harness-temp.ts';
import { raisedBy } from '../../support/plant-faults.ts';
import { spawnFailed } from '../../support/process-result.ts';
import { firstFew, probeDetail } from '../../support/report.ts';
import { type CurrencyContext } from './context.ts';
import { DATED_RECORD_MARKER, readsAsText } from './readers.ts';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative } from 'node:path';

export function checkTrackedFiles({ say, root }: CurrencyContext): void {
  // --- CUR10: what .gitignore claims to hide, git actually hides (#457) -----
  //
  // ⭐ Why a `.gitignore` case belongs in this suite. Every other case here
  // holds a claim the repository makes about itself to the thing it claims
  // about, and this file makes one on every line: *this path does not appear*.
  // Nothing derived it, and it was false on thirty-one lines at once. A pattern
  // ending in `/` matches a **directory** and nothing else — of the four things
  // a path can turn out to be (a directory, a symlink, a file, or absent) it
  // covers one. So `scratch`, a link into a private store, sat visible to
  // `git status` in this PUBLIC repository one `git add -A` from a commit, and
  // `examples` did the same in a worktree that had symlinked it to reach the
  // corpus. The judgment was made after the first occurrence and written into
  // the file beside ONE path; the other thirty kept the defect for three weeks.
  //
  // 🔒 The measurement is deliberately NOT `git check-ignore` against this
  // checkout. That call resolves the path on disk, so it answers IGNORED for
  // `examples` here — where the corpus is a real directory — and answered NOT
  // in the worktree where the same name was a link to one. A gate that reads
  // today's disk passes on one machine and fails on another, which is the
  // opposite of what a gate is for. Each entry's path is therefore planted in a
  // throwaway repository as a directory, as a symlink and as a file in turn,
  // and git is asked there. That also measures git's behaviour rather than
  // restating the syntax rule, so a pattern form nobody has thought about yet
  // is covered the day it is added.
  //
  // ⚠️ Two-sided, and neither side is a style rule about slashes. The negative
  // half is a path no line mentions, which has to come back ignored in NONE of
  // the three kinds: without it, a harness that wrote the wrong file — or a
  // `check-ignore` that answered 0 for everything — would report a perfect
  // `.gitignore` over nothing at all, which is `ERT05`'s shape. Beside it a
  // control file that both hides a path and re-includes one with `!` has to be
  // read in both directions. Both are synthetic on purpose: hanging the
  // direction half on the tree's own `!` line would turn red the day somebody
  // removed that line for a perfectly good reason, which is a two-sided clause
  // attached to the wrong thing.
  {
    type IgnoreClaim = { line: number; text: string; path: string; expect: 'hidden' | 'shown' };
    const KINDS = ['a directory', 'a symlink', 'a file'] as const;
    type PlantKind = (typeof KINDS)[number];
    type IgnoreScan = {
      claims: IgnoreClaim[];
      unreadable: string[];
      broken: string[];
      leaks: { claim: IgnoreClaim; kinds: PlantKind[] }[];
      unlisted: PlantKind[];
    };
    /** Named by no line in any file below, so every kind of it must come back visible. */
    const UNLISTED = 'a-path-no-gitignore-line-names';

    /** The file as TEXT: what each line claims, and one concrete path to claim it about. */
    const readClaims = (text: string): { claims: IgnoreClaim[]; unreadable: string[] } => {
      const claims: IgnoreClaim[] = [];
      const unreadable: string[] = [];
      text.split('\n').forEach((raw, i) => {
        const line = raw.replace(/\s+$/, '');
        if (line === '' || line.startsWith('#')) return;
        const expect: 'hidden' | 'shown' = line.startsWith('!') ? 'shown' : 'hidden';
        const rel = (expect === 'shown' ? line.slice(1) : line).replace(/^\/+/, '').replace(/\/+$/, '');
        // A pattern this case cannot plant one path for is UNREAD, and unread is
        // reported rather than skipped: a silent skip is the hand-kept exception
        // table wearing a parser's clothes.
        if (rel === '' || rel.includes('**') || /[?[\]\\]/.test(rel)) {
          unreadable.push(`.gitignore:${i + 1} \`${line}\` is a pattern this case cannot plant a single path for, so it was never measured`);
          return;
        }
        claims.push({ line: i + 1, text: line, path: rel.replace(/\*/g, 'x'), expect });
      });
      return { claims, unreadable };
    };

    /** Plant every path as `kind` in a fresh repository carrying `text`, and ask git which it ignores. */
    const askGit = (text: string, paths: string[], kind: PlantKind): { ignored: Set<string>; broken: string | null } => {
      const dir = mkdtempSync(join(harnessTemp(), 'rigc-gitignore-'));
      // A user's global excludes file would otherwise decide some of these, and
      // a machine that has one would measure something this repository does not
      // ship. Point it at a path that does not exist.
      const isolated = ['-c', `core.excludesFile=${join(dir, 'no-such-global-excludes')}`];
      try {
        const init = spawnSync('git', [...isolated, 'init', '-q', dir], { encoding: 'utf8' });
        if (init.error !== undefined || init.status !== 0) {
          return { ignored: new Set(), broken: `git could not make a throwaway repository (${init.error?.message ?? `exit ${String(init.status)}: ${init.stderr.trim()}`})` };
        }
        mkdirSync(join(dir, 'plant-target'));
        writeFileSync(join(dir, 'plant-target', 'inside.txt'), 'x');
        // Shallow first, so a parent directory exists before a child goes under it.
        const order = [...paths].sort((a, b) => a.split('/').length - b.split('/').length || a.localeCompare(b));
        for (const path of order) {
          const full = join(dir, path);
          let taken = false;
          try {
            taken = lstatSync(full, { throwIfNoEntry: false }) !== undefined;
          } catch (err) {
            // `throwIfNoEntry` only suppresses ENOENT. ENOTDIR means a line
            // above this one owns one of its parent directories, and under the
            // file kind it owns it as a file — which threw and took the whole
            // run down until a mutant did exactly that. A crash is not a report.
            return { ignored: new Set(), broken: `"${path}" could not be planted as ${kind} because a line above it owns one of its parent directories: ${(err as Error).message}` };
          }
          if (taken) {
            return { ignored: new Set(), broken: `two lines want the same planted path "${path}", so one of them was never measured on its own` };
          }
          try {
            mkdirSync(dirname(full), { recursive: true });
            if (kind === 'a directory') {
              mkdirSync(full);
              writeFileSync(join(full, 'inside.txt'), 'x');
            } else if (kind === 'a file') writeFileSync(full, 'x');
            else symlinkSync(join(dir, 'plant-target'), full);
          } catch (err) {
            return { ignored: new Set(), broken: `"${path}" could not be planted as ${kind}: ${(err as Error).message}` };
          }
        }
        writeFileSync(join(dir, '.gitignore'), text);
        const probe = spawnSync('git', [...isolated, '-C', dir, 'check-ignore', '--stdin'], { encoding: 'utf8', input: `${paths.join('\n')}\n` });
        // Exit 1 means "none of them"; anything else means git did not answer,
        // and silence read as a clean file is the failure this case is for. One
        // way it really happens, found by running the control mutant: git exits
        // 128 with `pathspec … is beyond a symbolic link` when a line's path
        // nests under a line planted as a link. No line here nests under
        // another today, and one that did would be redundant with the line
        // above it, so this is reported by name rather than accommodated.
        if (spawnFailed(probe) || (probe.status !== 0 && probe.status !== 1)) {
          return { ignored: new Set(), broken: `git check-ignore could not answer for ${kind} (${probe.error?.message ?? `exit ${String(probe.status)}: ${probe.stderr.trim()}`}); this case fails closed rather than reading that as a clean file` };
        }
        return { ignored: new Set(probe.stdout.split('\n').map((l) => l.trim()).filter((l) => l !== '')), broken: null };
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    };

    const scanIgnoreText = (text: string): IgnoreScan => {
      const { claims, unreadable } = readClaims(text);
      const paths = [...claims.map((c) => c.path), UNLISTED];
      const broken: string[] = [];
      const seen = new Map<PlantKind, Set<string>>();
      for (const kind of KINDS) {
        const answer = askGit(text, paths, kind);
        if (answer.broken !== null) broken.push(answer.broken);
        seen.set(kind, answer.ignored);
      }
      const hides = (kind: PlantKind, path: string): boolean => seen.get(kind)?.has(path) === true;
      return {
        claims,
        unreadable,
        broken,
        leaks: claims
          .map((claim) => ({ claim, kinds: KINDS.filter((kind) => hides(kind, claim.path) !== (claim.expect === 'hidden')) }))
          .filter((row) => row.kinds.length > 0),
        unlisted: KINDS.filter((kind) => hides(kind, UNLISTED)),
      };
    };

    /** Every way one scan can be wrong. The mutants below run through this same list. */
    const faultsOf = (scan: IgnoreScan): string[] => [
      // The floor is an entry here rather than a conjunct in the verdict, so a
      // planted run's detail names what went wrong instead of reading clean.
      ...(scan.claims.length === 0 ? ['not one pattern was read out of the file, so every clause below was measured against nothing'] : []),
      ...scan.unreadable,
      ...scan.broken,
      ...(scan.unlisted.length === 0
        ? []
        : [
            `"${UNLISTED}" is not the derived path of any line in the file and still came back ignored as ` +
              `${scan.unlisted.join(' and ')}: either some pattern reaches further than the line that wrote it, or this ` +
              'probe answers "hidden" whatever it is asked and every clause beside this one is vacuous',
          ]),
      ...scan.leaks.map(
        (row) =>
          `.gitignore:${row.claim.line} \`${row.claim.text}\` is there to ${row.claim.expect === 'hidden' ? 'HIDE' : 'SHOW'} "${row.claim.path}" and does not when that path is ${row.kinds.join(' or ')}` +
          (row.claim.text.endsWith('/') ? ' — a pattern ending in `/` matches a directory and nothing else, so drop the trailing slash' : ''),
      ),
    ];

    const live = readFileSync(join(root, '.gitignore'), 'utf8');
    const liveScan = scanIgnoreText(live);

    // ① the floor, seen to fire: a file with nothing readable in it.
    const floorFires = faultsOf(scanIgnoreText('# nothing but a comment\n')).length > 0;

    // ② the direction half, on a control file that does both.
    const control = ['probe-hidden', 'probe-dir/*', '!probe-dir/keep.mjs'].join('\n');
    const controlScan = scanIgnoreText(control);
    const controlFaults = faultsOf(controlScan);
    const controlShaped =
      controlScan.claims.filter((c) => c.expect === 'shown').length === 1 &&
      controlScan.claims.filter((c) => c.expect === 'hidden').length === 2;

    // ③ red-first: put the trailing slash back on one entry with a literal path.
    const victim = liveScan.claims.find((c) => c.expect === 'hidden' && !c.text.includes('*'));
    // ⚠️ What this plant RAISED, not what the file says altogether (issues
    // #505, #506). Issue #491 filed this clause with the shape that goes
    // quiet; it is the other one. A count required to be exactly ONE is not
    // satisfied by a standing fault, it is BROKEN by one — an unreadable
    // pattern added anywhere in the file stands in this scan too, and the
    // absolute form then reports the mutant as having faulted more than its
    // own line while the mutant behaved perfectly.
    //
    // 🔸 Measured rather than assumed: on a file with one standing fault this
    // case is red on that fault whatever this clause does, so what the repair
    // buys is not a green run — it is a FAIL whose detail stops naming the
    // plant for something the plant did not do, which is the `CUR09`/`TY12`
    // judgment one layer over. The plant rewrites one line in place and the
    // derived path drops a trailing slash, so nothing moves and subtracting by
    // string is exact. The leak rows are subtracted the same way, by the line
    // and kinds that make one, because `only` has to mean the leak this plant
    // raised and not the only leak in the file.
    const revertFault = ((): string[] => {
      if (victim === undefined) return ['no line in the file has a literal path, so the trailing-slash mutant had nothing to aim at'];
      const back = scanIgnoreText(live.split('\n').map((l, i) => (i + 1 === victim.line ? `${l}/` : l)).join('\n'));
      const raised = raisedBy(faultsOf(back), { was: faultsOf(liveScan) });
      const stood = new Set(liveScan.leaks.map((row) => `${row.claim.line} ${row.kinds.join(', ')}`));
      const newLeaks = back.leaks.filter((row) => !stood.has(`${row.claim.line} ${row.kinds.join(', ')}`));
      const only = newLeaks.length === 1 ? newLeaks[0] : null;
      if (raised.length === 1 && only !== null && only.claim.line === victim.line && only.kinds.join(', ') === 'a symlink, a file') return [];
      return [
        `putting the trailing slash back on .gitignore:${victim.line} \`${victim.text}\` had to fault that line and only that line, on exactly a symlink and a file; instead ` +
          (raised.length === 0 ? 'it raised nothing the unplanted file does not' : raised.join('; ')),
      ];
    })();

    const probes = [
      ...faultsOf(liveScan),
      ...(floorFires ? [] : ['a .gitignore carrying nothing but a comment was read as a clean file, so a scan that stopped matching would go quiet rather than red']),
      ...(controlShaped ? [] : ['the control file did not parse into two hiding lines and one `!` line, so the direction half of this case was never exercised']),
      ...(controlFaults.length === 0 ? [] : [`the control file that both hides and re-includes was not read in both directions: ${controlFaults.join('; ')}`]),
      ...revertFault,
    ];
    say(
      'CUR10_EVERY_GITIGNORE_LINE_HIDES_ITS_PATH_WHATEVER_THAT_PATH_TURNS_OUT_TO_BE',
      probes.length === 0,
      probes.length === 0
        ? `all ${liveScan.claims.length} pattern(s) in .gitignore hide their path — or, for the ` +
          `${liveScan.claims.filter((c) => c.expect === 'shown').length} \`!\` line(s), show it — when it is planted in a throwaway ` +
          `repository as a directory, as a symlink and as a file in turn; a path no line names comes back ignored in none of the ` +
          `three; a control file that both hides and re-includes is read in both directions; a file with nothing readable in it ` +
          `faults on the floor rather than passing; and putting the trailing slash back on \`${victim?.text ?? ''}\` faults that ` +
          'line alone, on a symlink and a file'
        : probes.join('\n          '),
      'the third occurrence of one defect (#457): `examples/` and `/scratch/` matched the directory and not the symlink, so a ' +
        'path this PUBLIC repository keeps out of sight became visible to `git status` — silent, and in the direction of ' +
        'exposure. The judgment after the first occurrence was recorded beside one path and applied to no other, which is why ' +
        'the rule is now the whole file and this case is what re-reads it. Asking git in a throwaway repository rather than ' +
        'here is the load-bearing choice: `git check-ignore` resolves on disk, so the live tree answers with what a name ' +
        'happens to be today',
    );
  }

  // --- CUR11: a byte that makes a text file binary to a text tool (#465) ----
  //
  // ⭐ **The doctrine's opening sentence, arriving in the toolchain instead of
  // in the output.** `cli.ts` carried two literal NUL bytes as separators inside
  // composite map keys — valid UTF-8, correct at runtime, and invisible: a grep
  // over the file that owns rigc's report text matched nothing and exited 1,
  // which is the same output, and the same exit code, as an absence. It had
  // already produced a wrong conclusion in the tracker: several searches came
  // back empty while investigating #440 and were written up as "the breadcrumbs
  // appear in no `.ts` file". They were two screens further down the file that
  // was searched.
  //
  // 🔸 **What is measured here rather than assumed, because the tools disagree
  // and the disagreement is the whole defect.** On this tree, with the byte
  // planted back in:
  //
  //  - `git grep`, `git grep -I` and `git diff` all read the file as TEXT and
  //    found the matches. Git's binary test reads the first 8000 bytes only, and
  //    the byte was at 43961.
  //  - `git ls-files --eol` said `-text`, because that path scans the whole
  //    blob. Two answers from one program, and the one an agent's search runs
  //    through is the other one.
  //  - `git check-attr` said `unspecified` for every path, here and for a PNG:
  //    this repository has no `.gitattributes` and never has. A criterion built
  //    on one would be a list of exceptions with git's name on it.
  //  - The `grep` an agent actually runs skipped the file in silence.
  //
  // ⇒ **Git's own answer is therefore the wrong criterion**, and it is the one
  // the issue proposed: a NUL a few thousand bytes earlier makes git call the
  // file binary, which would take it out of the scan altogether — the gate would
  // go quiet on a worse instance of the same defect. The criterion here is the
  // one that does not have that hole and is still not a list: **a file is text
  // when its whole content decodes as UTF-8.** A NUL is valid UTF-8, so a source
  // file carrying one is still text and still reported; a PNG is not valid
  // UTF-8 at any offset. Measured over all 2378 tracked files, the two
  // partitions agree exactly — 953 text, 1425 not — so this is git's own line,
  // drawn without git's blind spot.
  //
  // 🔒 Git is kept as the SECOND OPINION rather than as the criterion: any file
  // the two partitions disagree about is reported by name, in both directions.
  // That is what stops the criterion from being a private opinion. A text file
  // whose bytes are not UTF-8 would otherwise be skipped in silence, and a
  // "binary" that decodes cleanly would be scanned as source.
  //
  // ⚠️ The negative half is the load-bearing one and it is a real binary out of
  // this tree, not a fabricated one: without it the check is "every file is
  // binary", which passes on a tree of nothing but images.
  {
    type Sighting = { path: string; offset: number; line: number; column: number; source: string; size: number; total: number };
    type Disagreement = { path: string; text: boolean };
    type OpaqueScan = {
      /** Files whose bytes this scan actually read. The floor is that it is not zero. */
      read: number;
      /** Of those, the ones the criterion calls text, and the ones it does not. */
      text: number;
      opaque: number;
      /** Listed and not readable. Reported, never skipped. */
      unread: string[];
      /** Text files carrying the byte. */
      sightings: Sighting[];
      /** Files git and the criterion partition differently. */
      disagreements: Disagreement[];
      /** git declining to answer, which must not read as a clean tree. */
      gitBroke: string | null;
      /** How many files git listed as text — zero over a tree with text in it is a scan that measured nothing. */
      gitText: number;
      /**
       * Tracked symlinks whose target is another path of the same universe, left
       * out of both partitions (issue #831, `AGENTS.md` -> `CLAUDE.md`). git
       * stores a link as the path it names and `git grep` never lists one, while
       * a read here follows it into the target — so the two would be judging
       * different objects, and the target's own bytes are read under its own
       * name. A link to anything else is read as before.
       */
      links: string[];
    };

    // The criterion — a file is TEXT when its whole content decodes as UTF-8 —
    // is `readsAsText` at the top of this file, because `CUR12` reads the same
    // partition and a second spelling of it would be two criteria.

    /** The detector: the byte every text tool in this toolchain stops at. */
    const OPAQUE = 0x00;
    const NEWLINE = 0x0a;

    const sightingOf = (path: string, bytes: Buffer): Sighting | null => {
      const offset = bytes.indexOf(OPAQUE);
      if (offset < 0) return null;
      let line = 1;
      let start = 0;
      for (let i = 0; i < offset; i++) {
        if (bytes[i] === NEWLINE) {
          line++;
          start = i + 1;
        }
      }
      let end = bytes.indexOf(NEWLINE, offset);
      if (end < 0) end = bytes.length;
      // How many there are, not just where the first one is: a message naming
      // one of two would be repaired once and read as finished, which is how
      // `cli.ts` came to carry a second copy of the same separator.
      let total = 0;
      for (let i = offset; i >= 0; i = bytes.indexOf(OPAQUE, i + 1)) total++;
      return {
        path,
        offset,
        line,
        column: offset - start + 1,
        size: bytes.length,
        total,
        // The byte rendered as the escape it should have been, so the message
        // shows the repair rather than describing it.
        source: bytes.toString('utf8', start, end).replace(/\u0000/g, '\\0').trim().slice(0, 110),
      };
    };

    /**
     * Which of these files git reads as TEXT, answered in `dir`. Git declining
     * is returned rather than thrown: silence read as a clean tree is the
     * failure this case exists for.
     */
    const askGit = (dir: string, args: readonly string[]): { text: Set<string>; broke: string | null } => {
      // A user's global excludes file would otherwise decide some of this, and a
      // machine that has one would measure something this repository does not ship.
      const isolated = ['-c', `core.excludesFile=${join(dir, 'no-such-global-excludes')}`];
      const probe = spawnSync('git', [...isolated, ...args], {
        cwd: dir,
        encoding: 'buffer',
        maxBuffer: 256 * 1024 * 1024,
      });
      // Exit 1 means "it matched nothing", which is an answer.
      if (spawnFailed(probe) || (probe.status !== 0 && probe.status !== 1)) {
        return {
          text: new Set(),
          broke:
            `git could not say which files it reads as text in ${dir} ` +
            `(${probe.error?.message ?? `exit ${String(probe.status)}: ${probe.stderr.toString('utf8').trim()}`}); ` +
            'this case fails closed rather than reading that as a clean tree',
        };
      }
      return {
        text: new Set(probe.stdout.toString('utf8').split('\u0000').filter((entry) => entry !== '')),
        broke: null,
      };
    };

    const scanDir = (dir: string, universe: readonly string[], gitArgs: readonly string[]): OpaqueScan => {
      const { text: gitText, broke } = askGit(dir, gitArgs);
      const out: OpaqueScan = { read: 0, text: 0, opaque: 0, unread: [], sightings: [], disagreements: [], gitBroke: broke, gitText: gitText.size, links: [] };
      const members = new Set(universe);
      /** A link that resolves — a dangling one is read below and reported unreadable, as before. */
      const isLinkWithin = (path: string): boolean => {
        try {
          return lstatSync(path).isSymbolicLink() && existsSync(path);
        } catch {
          return false;
        }
      };
      for (const rel of universe) {
        const at = join(dir, rel);
        if (isLinkWithin(at) && members.has(relative(realpathSync(dir), realpathSync(at)))) {
          out.links.push(rel);
          continue;
        }
        let bytes: Buffer;
        try {
          bytes = readFileSync(join(dir, rel));
        } catch (err) {
          // `readFileSync` throws ENOTDIR as readily as ENOENT when an ancestor
          // of the path is not a directory, and a crash is not a report.
          out.unread.push(`"${rel}" is listed in the tree and this scan could not read it: ${(err as Error).message}`);
          continue;
        }
        out.read++;
        const text = readsAsText(bytes);
        if (text) out.text++;
        else out.opaque++;
        if (broke === null && text !== gitText.has(rel)) out.disagreements.push({ path: rel, text });
        if (!text) continue;
        const sighting = sightingOf(rel, bytes);
        if (sighting !== null) out.sightings.push(sighting);
      }
      return out;
    };

    // A message is a thing somebody reads, so the fault list is capped and the
    // remainder counted — `firstFew` at the top of this file, shared with `CUR12`.

    const faultsOf = (scan: OpaqueScan): string[] => [
      // The floor is an entry here rather than a bare conjunct in the verdict, so
      // a planted run's detail names what went wrong instead of reading clean.
      ...(scan.read === 0
        ? ['not one file was read, so every clause below was measured against nothing and this scan cannot say a tree is clean']
        : []),
      ...(scan.gitBroke === null ? [] : [scan.gitBroke]),
      ...(scan.gitBroke === null && scan.text > 0 && scan.gitText === 0
        ? [`git listed no file as text while ${scan.text} decode as UTF-8, so its partition was not read — a pattern it never received (issue #1477) answers "no files" rather than failing`]
        : []),
      ...firstFew(scan.unread, 'unreadable'),
      ...firstFew(
        scan.sightings.map(
          (hit) =>
            `${hit.path} reads as text end to end (${hit.size} bytes, valid UTF-8) and carries ${hit.total} literal ` +
            `NUL(s), the first at byte ${hit.offset}, line ${hit.line} column ${hit.column}: \`${hit.source}\`. Write ` +
            'each as an escape — `\\0` or `\\u0000` — and the string value is identical while the file stops being ' +
            'binary to a text tool. As a raw byte, a search over this file matches nothing and exits 1, which is the ' +
            'same output as an absence',
        ),
        'text file(s) carrying the byte',
      ),
      ...firstFew(
        scan.disagreements.map((row) =>
          row.text
            ? `${row.path} decodes as UTF-8 end to end and git reads it as BINARY: a byte inside the window git tests ` +
              'makes it so, and a criterion taken from git would have dropped this file out of the scan instead of ' +
              'reporting it'
            : `${row.path} does not decode as UTF-8 and git reads it as TEXT: a text tool will search it and this ` +
              'criterion will not, so the file is unscanned by exactly the check that claims to cover it',
        ),
        'file(s) the two partitions read differently',
      ),
    ];

    // The live tree. `git ls-files` is the universe and git's own `-I` partition
    // is the second opinion; both are asked of the repository this file sits in.
    const listed = spawnSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'buffer', maxBuffer: 256 * 1024 * 1024 });
    const treeFault =
      listed.error !== undefined || listed.status !== 0
        ? `git could not list the tracked files (${listed.error?.message ?? `exit ${String(listed.status)}: ${listed.stderr.toString('utf8').trim()}`})`
        : null;
    const tracked = treeFault === null ? listed.stdout.toString('utf8').split('\u0000').filter((entry) => entry !== '') : [];
    // `^` and not the empty pattern (issue #1477): both match every line, so they list the same files, but Bun
    // 1.2.0 (then the declared minimum) drops an empty argument when it starts a process, and `-e ''` reached git
    // as a bare `-e` (exit 129, 0 files). A pattern no Bun can drop is the only one this scan can rely on.
    const liveScan = scanDir(root, tracked, ['grep', '-I', '-l', '-z', '-e', '^']);

    // The controls, planted in a throwaway directory out of THIS tree's own
    // files, so no shape below is a fabricated stand-in and no offset is a
    // literal. The victims are the largest file on each side of the criterion:
    // the biggest text file is the one long enough for git to still read the
    // planted byte's file as text, which is the silent shape, and the biggest
    // non-text file is a real binary rather than an imitation of one.
    const biggestOf = (want: boolean): string | null => {
      let best: { rel: string; size: number } | null = null;
      for (const rel of tracked) {
        let bytes: Buffer;
        try {
          bytes = readFileSync(join(root, rel));
        } catch {
          continue;
        }
        if (readsAsText(bytes) !== want) continue;
        const size = bytes.length;
        if (best === null || size > best.size) best = { rel, size };
      }
      return best?.rel ?? null;
    };
    const textVictim = biggestOf(true);
    const opaqueVictim = biggestOf(false);

    const controlFaults: string[] = [];
    let controlNote = '';
    if (textVictim === null) {
      controlFaults.push('no tracked file reads as text, so the red-first plant had nothing to aim at');
    } else {
      const dir = mkdtempSync(join(harnessTemp(), 'rigc-opaque-'));
      try {
        const source = readFileSync(join(root, textVictim));
        // ① the same file, untouched: the positive control, reported in no way.
        writeFileSync(join(dir, 'pristine.txt'), source);
        // ② the byte at the END of it — as deep as this tree can put one, which
        //    is the shape git still reads as text and a search still goes silent
        //    over. This is issue #465 replayed on a real file at a real offset.
        writeFileSync(join(dir, 'deep.txt'), Buffer.concat([source, Buffer.from([OPAQUE])]));
        // ③ the byte at the FRONT of it: the instance a criterion taken from git
        //    would have dropped, so it has to be reported AND to disagree.
        writeFileSync(join(dir, 'front.txt'), Buffer.concat([Buffer.from([OPAQUE]), source]));
        // ④ a real binary out of this tree: reported in no way. 🔒 the negative
        //    half, and the one the whole case rests on — without it the check
        //    is "every file is binary", which passes on a tree of images.
        //
        //    ⚠️ It FALLS BACK rather than faulting when the tree has no binary
        //    in it. Faulting there would be a clause attached to the wrong
        //    thing: moving the reference frames out of git is a repository
        //    improvement, and it must not turn this case red. What the clause
        //    needs is a file that does not decode as UTF-8, which a real one
        //    supplies with more fidelity and a synthesised one supplies just as
        //    validly; which was used is printed either way. The live tree's own
        //    figure below is the measurement that says how many real ones were
        //    read and excluded.
        if (opaqueVictim !== null) copyFileSync(join(root, opaqueVictim), join(dir, 'opaque.bin'));
        else writeFileSync(join(dir, 'opaque.bin'), Buffer.from([0xff, 0xfe, OPAQUE, 0xff]));
        const opaqueName = opaqueVictim ?? 'four bytes no tracked file supplied, because this tree has no binary in it';

        const planted = scanDir(dir, ['pristine.txt', 'deep.txt', 'front.txt', 'opaque.bin'], [
          'grep', '--no-index', '-I', '-l', '-z', '-e', '^',
        ]);
        const named = planted.sightings.map((hit) => hit.path).sort();
        const differed = planted.disagreements.map((row) => row.path).sort();
        const deep = planted.sightings.find((hit) => hit.path === 'deep.txt');
        if (planted.gitBroke !== null) controlFaults.push(planted.gitBroke);
        if (planted.unread.length > 0) controlFaults.push(...planted.unread);
        if (planted.read !== 4) controlFaults.push(`the planted directory read ${planted.read} of its 4 files`);
        if (named.join(', ') !== 'deep.txt, front.txt') {
          controlFaults.push(
            `the byte planted at the end of \`${textVictim}\` and at the front of it had to be reported and nothing ` +
              `else had to be — the untouched copy and the binary \`${opaqueName}\` are the two halves that ` +
              `keep this from being a check that reports everything — and instead the reported set was ` +
              `[${named.join(', ') || 'nothing at all'}]`,
          );
        }
        if (differed.join(', ') !== 'front.txt') {
          controlFaults.push(
            'git had to read the deep plant as TEXT and the front plant as BINARY — that difference is why the ' +
              `criterion here is not git's — and instead the files the two partitions disagreed about were ` +
              `[${differed.join(', ') || 'none of them'}]`,
          );
        }
        if (deep !== undefined && deep.offset !== source.length) {
          controlFaults.push(`the deep plant was reported at byte ${deep.offset} and it was written at ${source.length}`);
        }
        // ⑤ the floor, seen to fire: a scan that reads nothing must not report a
        //    clean tree.
        if (faultsOf(scanDir(dir, [], ['grep', '--no-index', '-I', '-l', '-z', '-e', '^'])).length === 0) {
          controlFaults.push(
            'a scan given no files at all came back clean, so a scan that stopped finding files would go quiet ' +
              'rather than red',
          );
        }
        controlNote =
          `the byte planted at both ends of \`${textVictim}\` (${source.length} bytes, the largest text file in the ` +
          `tree) is reported at byte ${source.length} and at byte 0, git reads the first of those as text and the ` +
          `second as binary, an untouched copy and \`${opaqueName}\` are reported in no way, and a scan of nothing ` +
          'faults on its floor';
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    }

    const probes = [
      ...(treeFault === null ? [] : [treeFault]),
      ...faultsOf(liveScan),
      ...controlFaults,
    ];
    say(
      'CUR11_NO_TRACKED_FILE_THAT_READS_AS_TEXT_CARRIES_A_BYTE_THAT_MAKES_IT_BINARY',
      probes.length === 0,
      probes.length === 0
        ? `${liveScan.read} tracked file(s) read — ${liveScan.text} decode as UTF-8 end to end and ${liveScan.opaque} ` +
          `do not — and not one of the ${liveScan.text} carries a NUL. Git lists ${liveScan.gitText} as text and partitions the same ${liveScan.read} the ` +
          `same way, with no file either of them reads differently` +
          (liveScan.links.length === 0
            ? ''
            : `; ${liveScan.links.length} tracked symlink(s) left out of both, each naming a tracked file read ` +
              `under its own name (${liveScan.links.join(', ')})`) +
          `. The controls: ${controlNote}`
        : probes.join('\n          '),
      'a raw NUL two screens into `cli.ts` (#465) made every search over the file that owns rigc\'s report text come ' +
        'back empty with exit 1 — indistinguishable from an absence, and already the source of one wrong conclusion ' +
        'in the tracker (#440). The criterion for "text" is the hard half and it must not be a list: git\'s own ' +
        'answer looks like one and is not usable, because git tests the first 8000 bytes only and would have dropped ' +
        'this very file out of the scan had the byte been earlier. UTF-8 validity has no such window, and git is kept ' +
        'beside it as a second opinion so a disagreement is named rather than silently deciding which files get read',
    );
  }

  // --- CUR12: a coordinate written into prose is a figure nothing re-takes ---
  //
  // ⭐ **The same class as every case above, pointed at the one figure none of
  // them reads: a citation.** A line number naming a document looks exactly the
  // same whether the legend it points at is still on that line or five lines
  // below it, and a reader who follows it lands somewhere plausible and wrong.
  // Issue #487 re-read the seven this file carried: five named the wrong line,
  // one named a table row that cannot hold the verdict its docstring said was
  // there, and one was right. A form that is wrong six times in seven, in the
  // only file in the repository that writes it, is a form to remove rather than
  // one to maintain — which is why this refuses the shape instead of resolving
  // it. Nothing here would have caught the six; what it catches is the seventh
  // being written again.
  //
  // 🔒 **The criterion is what a LITERAL coordinate is, and that is derivable
  // rather than stylistic.** Every coordinate this run prints is interpolated
  // from a scan that just took it, so the figures in `GT01`'s and `DQ01`'s own
  // output are invisible to this and the comment that copies one down is not.
  // That is the whole line between a figure a run takes and a figure somebody
  // wrote — and this control holds to it in its own header, which is why no
  // example below carries the number that would make it readable.
  //
  // **Three exclusions, each derived, each printed or named:**
  //
  //  1. a file whose header declares it a dated record keeps its coordinates, on
  //     the footing `CUR01` already gives it: its figures were measured once and
  //     are not kept current. The set is printed rather than described, so it
  //     cannot grow quietly into a way to switch this off.
  //  2. FENCED blocks, because a quoted transcript legitimately carries the
  //     coordinates the tool printed into it, and `GT02`/`DQ02` are what hold
  //     those to their runs. Inline code spans are deliberately NOT excluded —
  //     the form this refuses is written inside one.
  //  3. a path that resolves to nothing tracked. `SkeletonJson.ts` names the
  //     runtime's own source: no gate here can resolve it, no edit here can move
  //     it, and `src/rig.ts` reads better for citing it.
  //
  // ⚠️ **What it does not reach, stated rather than implied.** A coordinate
  // written without its path — a bullet continuing the one above it — resolves
  // to nothing on its own and this scan is blind to it. Two of the seven were
  // spelled that way, which is why the repair was to take the form out rather
  // than to trust this to find it; the two that survive in this file both point
  // into the runtime. A BASENAME is resolved when exactly one tracked file
  // carries it, so `validate.ts` is not a different defect with a shorter name.
  {
    /**
     * A `path:line` in running text. The path is resolved below — punctuation
     * does not define the population. ⚠️ It opens on a dot as well as on a word
     * character because a tracked path may: the first version did not, and the
     * plant below — which takes its target off the tracked list rather than
     * choosing one — landed on a dotted directory and went quiet.
     */
    const CITATION = /(^|[^A-Za-z0-9_./-])([A-Za-z0-9_.][A-Za-z0-9_./-]*\.[A-Za-z0-9]+):(\d+)/g;

    const listed = spawnSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'buffer', maxBuffer: 256 * 1024 * 1024 });
    const treeFault =
      listed.error !== undefined || listed.status !== 0
        ? `git could not list the tracked files (${listed.error?.message ?? `exit ${String(listed.status)}: ${listed.stderr.toString('utf8').trim()}`})`
        : null;
    const tracked = treeFault === null ? listed.stdout.toString('utf8').split('\u0000').filter((entry) => entry !== '') : [];
    const trackedSet = new Set(tracked);
    const byBase = new Map<string, string[]>();
    for (const rel of tracked) byBase.set(basename(rel), [...(byBase.get(basename(rel)) ?? []), rel]);

    /** What a cited path names in this repository, or null when it names nothing tracked. */
    const resolveCited = (cited: string): string | null => {
      if (trackedSet.has(cited)) return cited;
      const sameName = byBase.get(cited);
      return sameName !== undefined && sameName.length === 1 ? sameName[0] : null;
    };

    type CitationScan = { read: number; dated: string[]; faults: string[] };
    const scanCitations = (files: ReadonlyArray<{ path: string; text: string }>): CitationScan => {
      const out: CitationScan = { read: 0, dated: [], faults: [] };
      for (const file of files) {
        const raw = file.text.split('\n');
        if (raw.slice(0, CURRENCY_HEADER_LINES).some((line) => line.includes(DATED_RECORD_MARKER))) {
          out.dated.push(file.path);
          continue;
        }
        out.read++;
        const lines = linesOutsideFences(raw);
        for (let i = 0; i < lines.length; i++) {
          const line = lines[i];
          if (line === null) continue;
          for (const found of line.matchAll(CITATION)) {
            const target = resolveCited(found[2]);
            if (target === null) continue;
            out.faults.push(
              `${file.path}:${i + 1} writes \`${found[2]}:${found[3]}\` into running text, and \`${target}\` is a ` +
                'tracked file whose line numbers move under it with nothing going red: name what is there, or quote it',
            );
          }
        }
      }
      return out;
    };

    const liveFiles: { path: string; text: string }[] = [];
    for (const rel of tracked) {
      let bytes: Buffer;
      try {
        bytes = readFileSync(join(root, rel));
      } catch {
        continue;
      }
      if (!readsAsText(bytes)) continue;
      liveFiles.push({ path: rel, text: bytes.toString('utf8') });
    }
    const live = scanCitations(liveFiles);

    // The controls, built out of this tree's own files and held in memory: the
    // scan reads text rather than a directory, so planting on disk would add a
    // filesystem to a check that has none. The victim is the SHORTEST tracked
    // text file — real, and small enough that the plant is the only thing in it
    // this scan can see. Nothing below is a literal: the paths come off the
    // tracked list and the line number is the victim's own length.
    const victim = [...liveFiles].sort(
      (a, b) => a.text.length - b.text.length || a.path.localeCompare(b.path),
    )[0];
    const nested = tracked.find((rel) => rel !== basename(rel) && (byBase.get(basename(rel)) ?? []).length === 1);
    const controlFaults: string[] = [];
    let controlNote = '';
    if (victim === undefined) controlFaults.push('no tracked file reads as text, so the plants below had nothing to aim at');
    else if (nested === undefined)
      controlFaults.push('no tracked path has a basename no other tracked path shares, so the bare-name plant could not be built');
    else {
      const at = victim.text.split('\n').length;
      const cite = (spelling: string): string => `${victim.text}\nit is stated at \`${spelling}:${at}\`, they said\n`;
      const one = (name: string, text: string, want: number): void => {
        const got = scanCitations([{ path: name, text }]);
        if (got.faults.length !== want) {
          controlFaults.push(
            `the ${name} plant was reported ${got.faults.length} time(s) and this control requires ${want}` +
              (got.faults.length === 0 ? '' : ` — it said: ${got.faults.join('; ')}`),
          );
        }
        if (want > 0 && !got.faults.some((fault) => fault.includes(nested))) {
          controlFaults.push(`the ${name} plant was not reported against \`${nested}\`, so it resolved to something else`);
        }
      };
      one('untouched', victim.text, 0);
      one('by-path', cite(nested), 1);
      one('by-name', cite(basename(nested)), 1);
      one('fenced', `${victim.text}\n\`\`\`\nit is stated at ${nested}:${at}\n\`\`\`\n`, 0);
      const datedPlant = scanCitations([
        { path: 'dated', text: `# probe\n\n${DATED_RECORD_MARKER}\n${cite(nested)}` },
      ]);
      if (datedPlant.faults.length !== 0 || datedPlant.dated.length !== 1) {
        controlFaults.push(
          `the dated-record plant was reported ${datedPlant.faults.length} time(s) and left alone ` +
            `${datedPlant.dated.length} time(s); the marker has to take it out of the scan and out of nothing else`,
        );
      }
      controlNote =
        `a copy of \`${victim.path}\` with one line added citing \`${nested}\` is reported once by that path and ` +
        `once by the bare \`${basename(nested)}\`, both naming \`${nested}\`; the same line inside a fence and the ` +
        'same line under a dated-record header are reported in no way, and the untouched copy is reported in no way';
    }

    const probes = [
      ...(treeFault === null ? [] : [treeFault]),
      ...floorProbes(
        [
          [tracked.length, 1, `git listed ${tracked.length} tracked path(s)`],
          [live.read, 1, `${live.read} of them read as text and were scanned`],
        ],
        'a step that comes back empty makes every clause below read a clean tree off nothing',
      ),
      ...firstFew(live.faults, 'coordinate(s)'),
      ...controlFaults,
    ];
    const held = probes.length === 0;
    say(
      'CUR12_NO_LINE_NUMBER_IN_THE_TREE_POINTS_AT_A_TRACKED_FILE',
      held,
      probeDetail(
        held,
        probes,
        `${live.read} tracked file(s) that read as text, scanned outside their fenced blocks, out of ` +
          `${tracked.length} tracked path(s); ${live.dated.length} left alone as dated records ` +
          `(${live.dated.length === 0 ? 'none' : live.dated.join(', ')}) — and not one line of the rest writes a ` +
          `coordinate at a tracked file. The controls: ${controlNote}`,
      ),
      'a citation is the figure this file was full of and had never checked: seven `path:line` coordinates stood in ' +
        'these comments and six of them were wrong — five naming the wrong line, one naming a table row that cannot ' +
        'hold the verdict its docstring said was there (#487). The criterion is what a LITERAL coordinate is, which ' +
        'is why it can be derived at all: every coordinate this run prints is interpolated from the scan that just ' +
        'took it, so a report\'s own figures are invisible here and a comment copying one down is not. ⚠️ It is blind ' +
        'to a coordinate written without its path, which is how two of the seven were spelled — the repair for those ' +
        'was to take the form out, not to trust this to find them',
    );
  }
}
