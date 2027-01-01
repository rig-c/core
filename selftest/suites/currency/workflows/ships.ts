import { squashSubject } from '../../../../scripts/commit_parse.ts';
import { type CurrencyContext } from '../context.ts';
import { raisedBy } from '../../../support/plant-faults.ts';
import { probeDetail } from '../../../support/report.ts';
import { BUN_YAML, reportYamlHole } from '../yaml.ts';
import { parseAll } from './workflow-yaml.ts';
import { once } from './workflow-plants.ts';

// --- CUR126: `ships` reads the subject the squash writes (issue #1359) ----
//
// `ships` read the pull request TITLE as the squash subject, and under
// `COMMIT_OR_PR_TITLE` that is only true for a branch of several commits:
// #1356's one commit was retyped `ci:` → `fix(release):` and `ships` stayed
// red until the title was edited, and a `docs:` commit under a `fix:` title
// would have passed it and landed hidden from the release. It now reads
// `bun scripts/commit_parse.ts subject`, which is `squashSubject` over the
// same `squashText` CUR124 holds. This holds the reader on fixtures — with a
// title-reader beside it that must disagree, so the rows can tell the two
// apart — and holds the job: one `ships` in the tree, in the workflow that
// re-runs on `edited`, installing what the reader imports, handing it the
// pull request through `env:`, and judging what it printed.
export function checkShips(say: CurrencyContext['say'], texts: Record<string, string>): void {
  if (BUN_YAML === null) {
    reportYamlHole('CUR126_SHIPS_JUDGES_THE_SUBJECT_THE_SQUASH_WRITES_READ_FROM_THE_ONE_ASSEMBLY_AND_RERUNS_ON_A_TITLE_EDIT');
  } else {
    const FILE = 'squash-text.yml';
    const rowsFor = (reader: (input: { title: string; number: string; commits: string[] }) => string): { rows: string[]; wrong: string[] } => {
      const cases: Array<{ what: string; title: string; commits: string[]; want: string }> = [
        { what: 'one docs commit under a fix title', title: 'fix: the title', commits: ['docs: the one commit\n\nA body the subject does not carry.\n'], want: 'docs: the one commit' },
        { what: 'one fix commit under a ci title', title: 'ci: the title', commits: ['fix(release): the one commit\n'], want: 'fix(release): the one commit' },
        { what: 'two fix commits under a docs title', title: 'docs: the title', commits: ['fix: the first\n', 'fix: the second\n'], want: 'docs: the title' },
      ];
      const rows: string[] = [];
      const wrong: string[] = [];
      for (const c of cases) {
        const got = reader({ title: c.title, number: '1359', commits: c.commits });
        rows.push(`${c.what} -> ${JSON.stringify(got)}`);
        if (got !== c.want) wrong.push(`${c.what}: the reader answered ${JSON.stringify(got)} where the squash writes ${JSON.stringify(c.want)}`);
      }
      return { rows, wrong };
    };
    const reader = rowsFor(squashSubject);
    const titleReader = rowsFor((input) => input.title);
    const shipsFaults = (edited: Record<string, string>): string[] => {
      const faults: string[] = [];
      const all = parseAll(edited, faults);
      if (all === null) return faults;
      const homes = Object.entries(all)
        .filter(([, flow]) => (flow.jobs ?? {}).ships !== undefined)
        .map(([file]) => file);
      if (homes.length > 0) {
        faults.push(`a job named \`ships\` is still defined in ${homes.join(', ')}, where release-please and its visibility gate are retired`);
      }
      for (const [file, text] of Object.entries(edited)) {
        if (text.includes('release-please-config.json') || text.includes('.release-please-manifest.json')) {
          faults.push(`${file}: references retired release-please config or manifest`);
        }
      }
      const flow = all[FILE];
      for (const requiredJob of ['parses', 'removals']) {
        if ((flow?.jobs ?? {})[requiredJob] === undefined) {
          faults.push(`${FILE}: missing required job \`${requiredJob}\``);
        }
      }
      return faults;
    };
    const standing = shipsFaults(texts);
    const fileText = texts[FILE] ?? '';
    const ciText = texts['ci.yml'] ?? '';
    const plants: Array<{ what: string; edit: Record<string, string | null>; at?: string; quiet?: boolean }> = [
      { what: 'a ships job re-added to squash-text.yml', edit: { [FILE]: `${fileText.trimEnd()}\n\n  ships:\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo planted\n` }, at: 'a job named `ships`' },
      { what: 'a ships job re-added to ci.yml', edit: { 'ci.yml': `${ciText.trimEnd()}\n\n  ships:\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo planted\n` }, at: 'a job named `ships`' },
      {
        what: 'release-please-config.json referenced in squash-text.yml',
        edit: { [FILE]: once(fileText, 'bun scripts/commit_parse.ts pr', 'bun scripts/commit_parse.ts pr # release-please-config.json') },
        at: `${FILE}: references retired release-please config`,
      },
      {
        what: 'removals job dropped from squash-text.yml',
        edit: { [FILE]: once(fileText, '\n  removals:\n', '\n  other-job:\n') },
        at: `${FILE}: missing required job`,
      },
      { what: 'the parses step renamed', edit: { [FILE]: once(fileText, '- name: The conventional-commits parser reads the text the squash will write', '- name: the squash text parses') }, quiet: true },
    ];
    const probes: string[] = [...reader.wrong];
    if (titleReader.wrong.length === 0) probes.push('a reader that returns the title agreed with every fixture row, so the rows cannot tell the squash subject from the title');
    const cases: string[] = [];
    for (const plant of plants) {
      if (Object.values(plant.edit).some((text) => text === null)) {
        probes.push(`"${plant.what}": the edit found nothing to change, so this plant was never made`);
        continue;
      }
      const raised = raisedBy(shipsFaults({ ...texts, ...(plant.edit as Record<string, string>) }), { at: plant.at, was: standing });
      if (plant.quiet === true) {
        if (raised.length > 0) probes.push(`"${plant.what}" changes nothing this gate is about and ${raised.length} fault(s) fired: ${raised[0].slice(0, 160)}`);
        cases.push(`${plant.what} -> quiet`);
        continue;
      }
      if (raised.length === 0) probes.push(`"${plant.what}" was planted and this gate did not fire`);
      cases.push(`${plant.what} -> ${raised.length}`);
    }
    const held = standing.length === 0 && probes.length === 0;
    say(
      'CUR126_SHIPS_JUDGES_THE_SUBJECT_THE_SQUASH_WRITES_READ_FROM_THE_ONE_ASSEMBLY_AND_RERUNS_ON_A_TITLE_EDIT',
      held,
      probeDetail(
        held,
        [...standing, ...probes],
        `squashSubject answers the one commit's subject for one commit and the title for several — ${reader.rows.join('; ')} — where a title-reader ` +
          `gets ${titleReader.wrong.length} of ${reader.rows.length} row(s) wrong; \`ships\` and \`release-please-config.json\` are retired from ${FILE} while \`parses\` and \`removals\` remain — over ${cases.length} plant(s): ${cases.join('; ')}`,
      ),
      'issue #1359 / #1730: squashSubject still distinguishes one-commit and multi-commit squashes, while the release-please ships job is retired',
    );
  }
}
