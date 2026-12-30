import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { GEOMETRY_FILE } from '../../../src/render.ts';
import { probeDetail } from '../../support/report.ts';
import type { Say } from './spelling.ts';

/** The key lists §8.2 states, read off its sentence: top level (with `?` for a key written only when set), a frame, `setup`, a bone, an attachment. */
function geometryKeysStated(guide: string): { top: Array<{ key: string; optional: boolean }>; frame: string[]; setup: string[]; bone: string[]; attachment: string[] } | string {
  const folded = guide.replace(/\s+/g, ' ');
  const at = folded.indexOf('**The keys, as the file writes them.**');
  if (at < 0) return '§8.2 has no "**The keys, as the file writes them.**" sentence';
  const sentence = folded.slice(at, folded.indexOf('Inside `setup` and each frame:', at));
  const clause = (from: string, to: string): string | null => {
    const i = sentence.indexOf(from);
    const j = sentence.indexOf(to, i + from.length);
    return i < 0 || j < 0 ? null : sentence.slice(i + from.length, j);
  };
  const top = clause('Top level: ', ' — ');
  const frame = clause('Each frame: ', ';');
  const setup = clause('and `setup`: ', '.');
  if (top === null || frame === null || setup === null) return `§8.2's keys sentence has no "Top level: … — ", "Each frame: …;" or "and \`setup\`: …." clause: ${JSON.stringify(sentence.slice(0, 200))}`;
  const spans = (text: string): Array<{ key: string; optional: boolean }> => [...text.matchAll(/`([A-Za-z]+)`(\?)?/g)].map((m) => ({ key: m[1], optional: m[2] === '?' }));
  const braces = (lead: string): string[] => {
    const i = folded.indexOf(lead);
    const m = i < 0 ? null : /`\{ ([^}]*) \}`/.exec(folded.slice(i));
    return m === null ? [] : m[1].split(',').map((k) => k.trim());
  };
  return {
    top: spans(top),
    frame: spans(frame).map((s) => s.key),
    setup: spans(setup).map((s) => s.key),
    bone: braces('- `bones` — every bone in declaration order:'),
    attachment: braces('- `attachments` — every slot showing a region or a mesh'),
  };
}

/** The stated key lists against two written files — one with every optional key unset, one with every one set. */
function geometryKeysFaults(stated: ReturnType<typeof geometryKeysStated>, plain: Record<string, unknown>, full: Record<string, unknown>): string[] {
  if (typeof stated === 'string') return [stated];
  const faults: string[] = [];
  const same = (label: string, want: readonly string[], got: readonly string[]): void => {
    if (JSON.stringify(want) !== JSON.stringify(got)) faults.push(`${label}: the guide says [${want.join(', ')}], the file is written with [${got.join(', ')}]`);
  };
  same('top level, nothing optional set', stated.top.filter((k) => !k.optional).map((k) => k.key), Object.keys(plain));
  same('top level, every optional key set', stated.top.map((k) => k.key), Object.keys(full));
  const frames = plain.frames as Array<Record<string, unknown>>;
  const first = frames[0] ?? {};
  same('a frame', stated.frame, Object.keys(first));
  same('setup', stated.setup, Object.keys(plain.setup as Record<string, unknown>));
  same('a bone', stated.bone, Object.keys(((first.bones as unknown[]) ?? [])[0] ?? {}));
  same('an attachment', stated.attachment, Object.keys(((first.attachments as unknown[]) ?? [])[0] ?? {}));
  return faults;
}

export function checkGeometry(say: Say, guide: string, probe: { work: string }, pre: string[]): void {
  // RN03 — item 5: §8.2 names geometry.json's keys as written, read off two written files.
  const readGeometry = (root: string): Record<string, unknown> | null => {
    const path = join(probe.work, root, 'turn', GEOMETRY_FILE);
    return existsSync(path) ? (JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>) : null;
  };
  const plainFile = pre.length > 0 ? null : readGeometry('r_default');
  const fullFile = pre.length > 0 ? null : readGeometry('r_full');
  const stated = geometryKeysStated(guide);
  {
    const probes = [...pre];
    if (pre.length === 0) {
      if (plainFile === null || fullFile === null) probes.push('a render --geometry wrote no geometry.json for "turn"');
      else probes.push(...geometryKeysFaults(stated, plainFile, fullFile));
    }
    const ok = probes.length === 0;
    say(
      'RN03_THE_GUIDE_NAMES_GEOMETRY_JSONS_KEYS_AS_WRITTEN',
      ok,
      probeDetail(ok, probes, `§8.2's keys sentence and its two brace lists against two written files: top level [${typeof stated === 'string' ? '?' : stated.top.map((k) => `${k.key}${k.optional ? '?' : ''}`).join(', ')}] in order — the optional keys absent from a plain --geometry render and present under --skin and --environment — and a frame's, setup's, a bone's and an attachment's keys as the file writes them`),
      'issue #1414 item 5: a reader looked for a frame\'s pieces under `slots`, the rig spec\'s word, and the file writes them under `attachments`; the sentence that names the keys is read against a file, so the two cannot drift',
    );
  }

  // RN04 — a sentence that names the frame's pieces `slots`, and a file written with a key the sentence lacks, each go red.
  {
    const cleanFaults = pre.length > 0 ? pre : plainFile === null || fullFile === null ? ['no file'] : geometryKeysFaults(stated, plainFile, fullFile);
    const wrongWord = pre.length > 0 || plainFile === null || fullFile === null ? [] : geometryKeysFaults(geometryKeysStated(guide.replace('Each frame: `index`, `time`, `bones`, `attachments`', 'Each frame: `index`, `time`, `bones`, `slots`')), plainFile, fullFile);
    const extraKey =
      pre.length > 0 || plainFile === null || fullFile === null
        ? []
        : geometryKeysFaults(stated, { ...plainFile, frames: (plainFile.frames as Array<Record<string, unknown>>).map((f) => ({ ...f, pieces: [] })) }, fullFile);
    say(
      'RN04_A_STALE_KEY_SENTENCE_OR_AN_UNNAMED_KEY_IS_RED',
      cleanFaults.length === 0 && wrongWord.length > 0 && extraKey.length > 0,
      cleanFaults.length > 0
        ? `the unplanted reading is already red: ${cleanFaults[0]}`
        : wrongWord.length === 0
          ? 'the sentence planted with `slots` for a frame\'s `attachments` read clean'
          : extraKey.length === 0
            ? 'a file planted with a frame key `pieces` the sentence does not name read clean'
            : `\`slots\` planted for \`attachments\`: ${wrongWord[0]}; a frame key \`pieces\` planted in the file: ${extraKey[0]}`,
      'issue #1414: the polisher\'s own wrong word is the plant — the check has to name it',
    );
  }
}
