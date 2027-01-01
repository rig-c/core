import { MAX_CANDIDATES, MIN_CANDIDATES } from '../../../ballot.ts';
import { UsageError } from '../../args.ts';
import { DEFAULT_BALLOT, DEFAULT_LEDGER, DEFAULT_SKILLS_DIR } from '../../flag_help.ts';
import { requireBallotCandidates, requireSkillsInstall } from '../input-readers.ts';
import type { CommandDoc } from './contract.ts';

export const TOOLS_COMMANDS: CommandDoc[] = [
  {
    name: 'vote',
    runtime: { for: "it names each candidate's pages through spine-core's atlas reader, as preview does" },
    spineFormat: true,
    usage: [
      `rigc vote --candidate <dir | skeleton.json> --candidate <…> [--candidate …] [--animation <name>] [--out ${DEFAULT_BALLOT}]`,
      `rigc vote --record <result.json> [--ballot ${DEFAULT_BALLOT}] [--ledger ${DEFAULT_LEDGER}] [--again]`,
    ],
    flags: ['candidate', 'animation', 'out', 'record', 'ballot', 'ledger', 'again'],
    refuseUndeclaredFlags(names, _declared, { flags, lists }) {
      if (!names.includes('atlas') || flags.record !== undefined) return;
      requireBallotCandidates(lists.candidate?.length ?? 0);
      throw new UsageError(
        "--atlas names one atlas and a ballot has several candidates; each one's atlas has to sit beside its skeleton",
      );
    },
    overrides: {
      candidate: {
        value: '<dir|skeleton.json>',
        meaning: `repeat it ${MIN_CANDIDATES}–${MAX_CANDIDATES} times — one compiled artifact per pane, labelled A, B, C, D in the order given`,
      },
      animation: {
        meaning:
          'the one animation every pane plays (default: the first of candidate A). A candidate that does not have ' +
          'it is refused — two panes playing two animations is not a comparison',
      },
      out: {
        value: '<file>',
        meaning: `the .html ballot to write (default \`${DEFAULT_BALLOT}\`); a directory means "the default name in here"`,
      },
    },
  },
  {
    name: 'guide',
    runtime: false,
    spineFormat: false,
    usage: [
      'rigc guide <RULE>             (the guide\'s row for the rule a failure line names — the line ends with this command)',
      'rigc guide §<n> | §<n>.<m> | §<n>.<m>.<k> [--all]    (a section\'s own prose and subsection index; --all includes their bodies)',
    ],
    flags: ['all'],
    refuseUndeclaredFlags(names) {
      throw new UsageError(`guide takes only --all, and ${names.map((f) => `--${f}`).join(', ')} was given — name one rule or one §section`);
    },
    notes: [
      'guide reads the docs/AUTHORING.md this command ships with, at the moment it runs, and',
      'prints a slice of it — the row(s) whose first cell names the rule, each under the',
      'file, section and heading it sits in, or a section\'s heading, own prose and child index.',
      '§<n> is ## <n>., §<n>.<m> the m-th ### under it, §<n>.<m>.<k> the k-th #### under that.',
      '--all includes the subsection bodies; a leaf prints its full text either way. The',
      'header and index sizes describe full ledger spans. --all with a rule is refused.',
      'An ingest finding',
      'code\'s row lives in docs/INGEST.md\'s finding-code table, and its answer names that',
      'file. A name the guide does not have is refused with the nearest real names, exit 1.',
    ],
  },
  {
    name: 'skills',
    runtime: false,
    spineFormat: false,
    usage: [`rigc skills install [--dir ${DEFAULT_SKILLS_DIR}] [--copy]   (every skill this package and any installed rig-c package ship, where an agent host looks)`],
    flags: ['dir', 'copy'],
    refuseUndeclaredFlags(names, declared, { positional }) {
      requireSkillsInstall(positional);
      throw new UsageError(
        `skills install takes ${declared.map((flag) => `--${flag}`).join(' and ')}; ` +
          `${names.map((flag) => `--${flag}`).join(', ')} is not one of them`,
      );
    },
    notes: [
      'scans the skills/ directory of the package this command runs from and every',
      'node_modules/@rig-c/*/skills/<name>/SKILL.md and rig-c alias package (resolving by',
      'realpathSync into @rig-c/* or declaring a github.com/rig-c/ repository in',
      'package.json, never by directory name alone) reachable',
      'from the project\'s node_modules (never a loose skills/ in the working directory),',
      'reporting which package each skill came from. An alias or symlink that resolves',
      '(realpathSync) to the same skill folder is deduplicated; two copies of the same',
      'product (rig-c ↔ @rig-c/core, rig-<name> ↔ @rig-c/<name>) choose the project\'s',
      'node_modules copy first and the scoped package over the alias, printing which copy',
      'was chosen; two different products shipping the same skill name refuse the call',
      'naming both sources and write nothing. Each skill becomes <dir>/<name>: a relative',
      'symlink into that folder, or with --copy a copy of it (use `bunx @rig-c/core skills',
      'install --copy` in a project without @rig-c/core installed so no link points into a',
      'temporary .bunx cache). An entry already there that is not a link to the same folder',
      '— or, with --copy, not the same bytes — is refused by name, exit 1, and nothing is',
      'written; a run over only what this command made has nothing to do and exits 0. Codex,',
      'Gemini CLI and Antigravity read',
      `<workspace>/${DEFAULT_SKILLS_DIR}; Claude Code installs the plugin instead (README,`,
      '"Install it into your agent").',
    ],
  },
  {
    name: 'review',
    runtime: false,
    spineFormat: false,
    delegateFlags: true,
    // rig-review's own first words: every one of them, `--help`, `-h` and `--` (rig-review's way to its legacy bare
    // form) pass through; anything else first is a build directory, handed over as `open <dir>` (issue #1486).
    delegate: { package: '@rig-c/review', bin: 'rig-review', bareTarget: 'open', subcommands: ['open', 'check', 'feedback', 'control', 'strip', 'compare'] },
    usage: [
      "rigc review <dir> [--reference <video>] [--animation <name>] [--compare <dir>]   (rig-review open <dir> …: prints a loopback URL to give a person)",
      "rigc review open|check|feedback|control|strip|compare|--help …   (@rig-c/review's rig-review, installed beside: every argument handed over untouched, its stdout and exit code returned; rigc never installs it)",
    ],
    flags: [],
  },
];
