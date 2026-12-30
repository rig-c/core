import { probeDetail } from '../../support/report.ts';
import { runCli } from '../../support/run-cli.ts';
import { isRenderRunRecord } from '../../../src/cli/run_stamp.ts';
import { SEAM_FILE } from '../../../src/seam.ts';
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { readSeamProbe } from './readings.ts';

export function runCliControls(reading: ReturnType<typeof readSeamProbe>, say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  const { pre, built, dir, seamed, again, spine, plain, sets, cli } = reading;
  // SE07 — deterministic: a second run writes the same bytes.
  {
    const probes = [...pre];
    if (pre.length === 0) {
      for (const set of sets) {
        const a = join(dir('seam'), set, SEAM_FILE);
        const b = join(dir('again'), set, SEAM_FILE);
        if (!existsSync(b) || !readFileSync(a).equals(readFileSync(b))) probes.push(`"${set}": a second render --seam wrote a ${SEAM_FILE} that is not the first's bytes`);
      }
      const strip = (out: string): string[] => out.split('\n').filter((l) => /\.\. {4}seam /.test(l));
      if (JSON.stringify(strip(seamed?.stdout ?? '')) !== JSON.stringify(strip(again?.stdout ?? ''))) probes.push('a second render --seam printed other seam lines');
    }
    const ok = probes.length === 0;
    say(
      'SE07_TWO_RUNS_ARE_BYTE_IDENTICAL',
      ok,
      probeDetail(ok, probes, `two renders of one build with one --seam: every ${SEAM_FILE} and every seam line the same, byte for byte`),
      'issue #1456 Bar 3: determinism is a contract — a consumer that diffs two runs must see the rig, not the reading',
    );
  }

  // SE08 — the flag moves no other byte, and without it nothing is read.
  {
    const probes = [...pre];
    if (pre.length === 0) {
      const files = (root: string): string[] => readdirSync(root, { recursive: true }).map(String).filter((f) => statSync(join(root, f)).isFile() && !isRenderRunRecord(f)).sort();
      const plainFiles = files(dir('plain'));
      const extra = files(dir('seam')).filter((f) => !plainFiles.includes(f));
      const want = sets.map((s) => `${s}/${SEAM_FILE}`).sort();
      if (JSON.stringify(extra) !== JSON.stringify(want)) probes.push(`render --seam wrote [${extra.join(', ')}] beyond the plain render's files, required [${want.join(', ')}]`);
      for (const f of plainFiles) if (!readFileSync(join(dir('plain'), f)).equals(readFileSync(join(dir('seam'), f)))) probes.push(`${f} differs between the plain render and render --seam`);
      if (/\.\. {4}seam /.test(plain?.stdout ?? '') || plainFiles.some((f) => f.endsWith(SEAM_FILE))) probes.push('a run without --seam printed a seam line or wrote a seam file');
    }
    const ok = probes.length === 0;
    say(
      'SE08_THE_FLAG_MOVES_NO_OTHER_BYTE',
      ok,
      probeDetail(ok, probes, `--seam adds one ${SEAM_FILE} per set and every other file — frames, sheets, frames.json — is the plain render's bytes; without it no file and no line`),
      'issue #1456: no flag, no moved byte',
    );
  }

  // SE09 — a reading, never a gate: seams that open leave the exit status 0.
  {
    const probes = [...pre];
    if (pre.length === 0) {
      const opened = [...cli.values()].flat().filter((p) => p.opens.length > 0).length;
      if (opened === 0) probes.push('no pair opened on any set — the exit status was never put to the question');
      for (const [name, run] of [['--seam', seamed], ['--seam --poser spine', spine]] as const) if (run?.status !== 0) probes.push(`render ${name} exited ${String(run?.status)} with seams open`);
    }
    const ok = probes.length === 0;
    say(
      'SE09_AN_OPEN_SEAM_NEVER_MOVES_THE_EXIT_STATUS',
      ok,
      probeDetail(ok, probes, 'render --seam exits 0 on both posers with gaps and ghosts read on several sets'),
      "issue #1456: the owner's ruling — tearing can be intentional, so this is a warning and never a gate",
    );
  }

  // SE10 — a malformed list, an unknown slot, a slot with itself, a pair named twice, a slot that never draws and a
  // subset are refused by name, nothing written.
  {
    const probes = [...pre];
    if (pre.length === 0) {
      let n = 0;
      for (const [value, extra, said] of [
        ['skirt:nope', [], 'names slot "nope", which this skeleton does not have; its slots are [leg, skirt, leg_front]'],
        ['skirt', [], 'entry 0 "skirt" has 0 ":"'],
        ['skirt:leg:leg', [], 'entry 0 "skirt:leg:leg" has no ":" where both sides are slots this skeleton has; its slots are [leg, skirt, leg_front]'],
        ['skirt:leg,,leg_front:leg', [], 'entry 1 is empty'],
        [':leg', [], 'names no first slot'],
        ['skirt:skirt', [], 'pairs slot "skirt" with itself'],
        ['skirt:leg,leg:skirt', [], 'entry 1 names "leg:skirt" again'],
        ['skirt:leg', ['--hide', 'leg_front'], '--seam takes no --hide'],
      ] as const) {
        const out = dir(`refused_${n++}`);
        const run = runCli(['render', '--candidate', built, '--seam', value, ...extra, '--max', '64', '--out', out]);
        if (run.status !== 2 || !run.stderr.includes(said)) probes.push(`--seam ${value} ${extra.join(' ')}: exit ${String(run.status)}, stderr ${JSON.stringify(run.stderr.trim().split('\n')[0])} — required exit 2 and "${said}"`);
        if (existsSync(out)) probes.push(`--seam ${value} ${extra.join(' ')} was refused and still wrote ${out}`);
      }
    }
    const ok = probes.length === 0;
    say(
      'SE10_A_MALFORMED_OR_UNKNOWN_PAIR_IS_REFUSED_BY_NAME',
      ok,
      probeDetail(ok, probes, 'an unknown slot (with the slots there are), an entry with no ":" or no ":" split into two known slots, an empty entry, an empty name, a slot with itself, a pair named twice the other way round and --hide beside the flag each exit 2 naming the entry, and write nothing'),
      'issue #1456: a pair the reading cannot read is an input error, not a finding — a typo would otherwise print a clean bill for a slot nobody asked about',
    );
  }
}
