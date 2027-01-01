import { FLAG_MEANINGS, FLAG_VALUES } from '../flag_help.ts';
import { USAGE_PARAGRAPHS } from '../usage_paragraphs.ts';
import { COMMANDS, type CommandDoc } from './commands.ts';

/** `rigc <command> --help`: that command's own usage line(s) and flag table, as the entry running it (`docs`) documents it. */
export function commandHelp(name: string, docs: readonly CommandDoc[] = COMMANDS): string {
  const doc = docs.find((c) => c.name === name);
  if (!doc) throw new Error(`internal: no help text for command "${name}"`);
  const keys = [...doc.flags, 'help'];
  const value = (key: string): string | undefined => doc.overrides?.[key]?.value ?? FLAG_VALUES[key];
  const meaning = (key: string): string => doc.overrides?.[key]?.meaning ?? FLAG_MEANINGS[key];
  const labels = keys.map((key) => `--${key}${value(key) ? ` ${value(key)}` : ''}`);
  const width = Math.max(...labels.map((l) => l.length)) + 2;
  return [
    'usage:',
    ...doc.usage.map((u) => `  ${u}`),
    '',
    'flags:',
    ...keys.map((key, i) => `  ${labels[i].padEnd(width)}${meaning(key)}`),
    ...(doc.notes === undefined ? [] : ['', ...doc.notes]),
  ].join('\n');
}

/**
 * The usage page of an entry that runs `docs` — the commands' invocation
 * lines, then every paragraph about only those commands (`USAGE_PARAGRAPHS`).
 * `checkout` is the file a source checkout runs this entry as.
 */
export function usageText(docs: readonly CommandDoc[], checkout: string, rules: ((profile: 'spine' | 'rig-play') => number) | undefined): string {
  const names = new Set(docs.map((doc) => doc.name));
  const takes = (flag: string): boolean => docs.some((doc) => doc.flags.includes(flag));
  const lines = [
    'rigc — the rig compiler',
    '',
    checkout === 'cli.ts'
      ? '(from a source checkout: `bun cli.ts <command>` is the same as `rigc <command>`)'
      : `(installed: \`rigc\` runs this entry where @esotericsoftware/spine-core is not installed beside the package, and every command once it is; ` +
        `from a source checkout: \`bun ${checkout} <command>\` runs the commands below, which link nothing of spine-core; \`bun cli.ts <command>\` runs every command)`,
    '',
    'usage:',
    ...docs.flatMap((c) => c.usage.map((u) => `  ${u}`)),
    '',
    '  rigc <command> --help    that command\'s own flag table',
    ...HELP_DOC.usage.map((u) => `  ${u}`),
    '  rigc --version           print the installed version (-v works too)',
  ];
  // Read only by the --profile paragraph, which only an entry running a command that takes --profile prints.
  const counts =
    rules ??
    ((): number => {
      throw new Error('internal: the --profile paragraph is printed and this entry states no rule counts');
    });
  for (const paragraph of USAGE_PARAGRAPHS) {
    const about = paragraph.about;
    const shown = 'flag' in about ? takes(about.flag) : about.every((name) => names.has(name));
    if (shown) lines.push('', ...paragraph.lines(counts));
  }
  return lines.join('\n');
}

/**
 * `rigc help` documented as a command is (issue #1440): on the usage of both
 * entries, and its own page for `rigc help --help` and `rigc help help`, as
 * every listed command answers `--help`. Not a row of `COMMANDS`, because it
 * has no body of its own: it is the dispatch reading another spelling of
 * `--help` (`helpArgv`), on every entry alike.
 */
export const HELP_DOC: CommandDoc = {
  name: 'help',
  usage: ['rigc help [<command>]    the same page as rigc [<command>] --help, and the same exit'],
  flags: [],
  runtime: false,
  spineFormat: false,
};
