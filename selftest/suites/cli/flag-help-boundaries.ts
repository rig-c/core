import { FLAG_MEANINGS, FLAG_VALUES } from '../../../src/cli/flag_help.ts';
import { commandHelp } from '../../../src/cli/shared/help.ts';

export function flagHelpBoundaryControls(say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  const keys = ['__proto__', 'constructor', 'toString'];
  const overrides = Object.fromEntries(keys.map((key) => [key, { meaning: `meaning for ${key}` }]));
  const page = commandHelp('probe', [{
    name: 'probe',
    usage: ['rigc probe'],
    flags: keys,
    overrides,
    runtime: false,
    spineFormat: false,
  }]);
  const rows = page.split('\n');
  const faults: string[] = [];
  for (const key of keys) {
    const row = rows.find((line) => line.startsWith(`  --${key} `));
    if (FLAG_MEANINGS[key] !== undefined) faults.push(`--${key} found an undeclared shared meaning`);
    if (FLAG_VALUES[key] !== undefined) faults.push(`--${key} found an undeclared shared value label`);
    if (row?.trim().replace(/ +/g, ' ') !== `--${key} meaning for ${key}`) {
      faults.push(`--${key} printed ${JSON.stringify(row)} instead of a bare switch with its own meaning`);
    }
  }
  say(
    'CLI134_HELP_LOOKS_UP_ONLY_DECLARED_SHARED_FLAG_KEYS',
    faults.length === 0,
    faults.length === 0 ? 'three prototype names print as bare switches with their own descriptions' : faults.join('\n          '),
    'an inherited property can supply a value label for a bare switch or a meaning with no declaration',
  );
}
