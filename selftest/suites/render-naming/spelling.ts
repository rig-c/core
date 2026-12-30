import { existsSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { SETUP_POSE_DIR, frameSetSuffix } from '../../../src/render_shared.ts';
import { FRAMES_SIDECAR, type FramesSidecar, PROTOCOL_FPS } from '../../../src/render.ts';

export type Say = (name: string, ok: boolean, detail: string, why: string) => void;

/** The guide's and `render --help`'s sentence on the set directories, as the naming function spells it — every fragment it must carry. */
/**
 * The rate rule as the help and the guide spell it over a placeholder: `frameSetDir` with its name left unmapped, since
 * `<anim>` stands for a name rather than being one (issue #1744 — the mapping would spell it `~003canim~003e`).
 */
export const frameSetSpelling = (animation: string, fps: number): string => `${animation}${frameSetSuffix(fps)}`;

export function fpsNamingFragments(name: (animation: string, fps: number) => string): string[] {
  const other = 24;
  return [
    `\`${name('<anim>', other).split(String(other)).join('<fps>')}/\``,
    `\`--fps ${other}\` writes \`${name('<anim>', other)}/\``,
    `the default ${PROTOCOL_FPS} writes \`${name('<anim>', PROTOCOL_FPS)}/\``,
  ];
}

/**
 * The setup-pose case of the `--out` sentence (issue #1524): the one set a rig
 * with no animation writes, named by the naming function over `SETUP_POSE_DIR`
 * at the default rate and at another, and the `animation: null` frames.json
 * records it with. Held at the two `--out` places only — the `--out` row and
 * AUTHORING's `--out` paragraph are where a reader of the render root looks.
 */
export function setupNamingFragments(name: (animation: string, fps: number) => string): string[] {
  const other = 24;
  return [
    `\`${name(SETUP_POSE_DIR, PROTOCOL_FPS)}/\` at the default`,
    `\`${name(SETUP_POSE_DIR, other).split(String(other)).join('<fps>')}/\` at any other`,
    `\`--fps ${other}\` writes \`${name(SETUP_POSE_DIR, other)}/\``,
    '`animation: null`',
  ];
}

/** Each place's text against the setup-pose fragments, whitespace folded — `fpsNamingFaults`' shape, so a fault starts with its place's label. */
export function setupNamingFaults(places: ReadonlyArray<readonly [string, string]>, name: (animation: string, fps: number) => string): string[] {
  const faults: string[] = [];
  for (const [label, text] of places) {
    const folded = text.replace(/\s+/g, ' ');
    for (const fragment of setupNamingFragments(name)) if (!folded.includes(fragment)) faults.push(`${label} does not say ${JSON.stringify(fragment)}`);
  }
  return faults;
}

/**
 * docs/AUTHORING.md's two statements of where `render` writes (issue #1468): the render
 * paragraph of the CLI reference, from its bold lead to the next command's, and the
 * `render` row of the command table. Each is cut out by its own lead so a
 * sentence moved into the neighbouring paragraph does not count, and a lead that
 * is gone is returned as the fault rather than read as an empty, clean place.
 */
export function readmeRenderPlaces(readme: string): { places: Array<readonly [string, string]>; faults: string[] } {
  const places: Array<readonly [string, string]> = [];
  const faults: string[] = [];
  const lead = '**`render`** samples every animation';
  const at = readme.indexOf(lead);
  const end = at < 0 ? -1 : readme.indexOf('**`preview`**', at);
  if (at < 0 || end < 0) faults.push(`docs/AUTHORING.md has no render paragraph from ${JSON.stringify(lead)} to the **\`preview\`** one`);
  else places.push(['docs/AUTHORING.md render paragraph', readme.slice(at, end)]);
  const row = readme.split('\n').find((line) => line.startsWith('| `render --candidate <dir>` |'));
  if (row === undefined) faults.push('docs/AUTHORING.md\'s command table has no "| `render --candidate <dir>` |" row');
  else places.push(['docs/AUTHORING.md Commands row', row]);
  return { places, faults };
}

/** Each place's text against the fragments, whitespace folded so a wrapped line reads as one. */
export function fpsNamingFaults(places: ReadonlyArray<readonly [string, string]>, name: (animation: string, fps: number) => string): string[] {
  const faults: string[] = [];
  for (const [label, text] of places) {
    const folded = text.replace(/\s+/g, ' ');
    for (const fragment of fpsNamingFragments(name)) if (!folded.includes(fragment)) faults.push(`${label} does not say ${JSON.stringify(fragment)}`);
  }
  return faults;
}

/**
 * `render --help`'s `--out` row (issue #1505): the line from `  --out <dir>` to
 * the next flag's, so the rule stated under `--fps` cannot stand in for it — a
 * reader of `--out` reads that row and no other. A row that is gone is the fault.
 */
export function renderOutRow(help: string): { row: string | null; fault: string | null } {
  const row = help.split('\n').find((line) => line.startsWith('  --out <dir>')) ?? null;
  return row === null ? { row, fault: 'render --help has no "  --out <dir>" row' } : { row, fault: null };
}

/**
 * The per-set lines a render printed (`  ..    <name> N frame(s), … -> <dir>`)
 * against the root it wrote (issue #1505): every path a line ends in must be a
 * directory on disk and one of frames.json's `sets[].dir` under that root, and
 * every set frames.json names must have a line. The path is what the reader
 * copies, so it is held to the disk and the sidecar, never to the naming function.
 */
export function setLineFaults(label: string, stdout: string, root: string, sheet: FramesSidecar): string[] {
  const faults: string[] = [];
  const printed = stdout
    .split('\n')
    .map((line) => /^ {2}\.\. {4}\S.* \d+ frame\(s\), .* -> (.+)$/.exec(line))
    .filter((m): m is RegExpExecArray => m !== null)
    .map((m) => resolve(m[1]));
  const sets = sheet.sets.map((set) => resolve(root, set.dir));
  if (printed.length === 0) faults.push(`${label}: printed no per-set line ending in "-> <dir>"`);
  for (const path of printed) {
    if (!existsSync(path)) faults.push(`${label}: a set line ends in "<out>/${relative(root, path)}", which is not on disk`);
    if (!sets.includes(path)) faults.push(`${label}: a set line ends in "<out>/${relative(root, path)}", which is none of ${FRAMES_SIDECAR}'s sets[].dir [${sheet.sets.map((set) => set.dir).join(', ')}]`);
  }
  for (const path of sets) if (!printed.includes(path)) faults.push(`${label}: ${FRAMES_SIDECAR} names set "${relative(root, path)}" and no set line ends in it`);
  return faults;
}
