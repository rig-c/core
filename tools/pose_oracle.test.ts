import { expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  ORACLE_RAW_SPEC, ORACLE_SPEC, OracleInputError, asOracleDocument, asOracleDump,
  compareDumps, compareUnposed, compareWalkDocuments, comparisonLines, dumpOptions, dumpSkeleton,
  dumpText, loadOracleData, oracleMain, roundOf, type OracleDocument, type OracleDump, type WalkDocument,
} from './pose_oracle.ts';

const exact = { xy: 0, m: 0 };

// Hand-written so a dumper dropping a field cannot move the expectation too.
function fixture(spec: string = ORACLE_SPEC): OracleDump {
  return {
    spec, dumper: 'probe', source: { spine: null, hash: null },
    options: { phase: 'grid', samples: 1, skin: 'all', physics: 'none', dt: null },
    bones: ['root'], slots: [], skins: [], constraints: [], physics: [], paths: [], pathAttachments: [],
    setup: {
      bones: [['root', 0, 0, 1, 0, 0, 1, 1, null]],
      slots: [], drawOrder: [], attachments: [], clips: [], clipped: [], uvs: [],
    },
    animations: [],
  };
}

test('the command keeps its three verdicts and refuses malformed input before printing a verdict', () => {
  const dir = mkdtempSync(join(tmpdir(), 'rigc-pose-oracle-'));
  try {
    const a = join(dir, 'a.json');
    const b = join(dir, 'b.json');
    const run = () => {
      const out: string[] = [], err: string[] = [];
      const exit = oracleMain(['compare', a, b], (line) => out.push(line), (line) => err.push(line));
      return { exit, out, err };
    };
    const doc = fixture();
    writeFileSync(a, dumpText(doc));
    expect(run()).toEqual({ exit: 2, out: [], err: [`pose_oracle: compare: no such file ${b}`] });
    writeFileSync(b, dumpText(doc));
    expect(run()).toEqual({
      exit: 0, err: [], out: [
        `pose_oracle compare A=${a} B=${b}`,
        '  SAME  (setup): 1 sample(s), 1 bone-sample(s) compared (1 exact), 0 over tolerance, 0 excluded (|det| < 0.000001); worst Δxy 0.000000, worst Δabcd 0.000000; 0 vertex-sample(s), 0 attachment-sample(s) over, worst Δvertex 0.000000',
        'IDENTICAL — 1 bone-sample(s) over 1 row(s), 0 excluded as ill-conditioned',
      ],
    });
    doc.setup.bones[0][1] = 2e-6;
    writeFileSync(b, dumpText(doc));
    const diff = run();
    expect(diff.exit).toBe(1);
    expect(diff.out.at(-1)).toContain('DIFF — first difference: the setup pose: bone "root" Δxy 0.000002');
    writeFileSync(b, dumpText(doc).replace('0.000002', '1e999'));
    expect(run()).toEqual({ exit: 2, out: [], err: [`pose_oracle: ${b}: setup.bones[0]: malformed row`] });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('readers validate nested cells and animation samples before matching by name', () => {
  const doc = fixture();
  const anim = { name: 'turn', duration: 1, samples: [{ t: 0, events: [], ...doc.setup }] };
  doc.animations.push(anim);
  expect(asOracleDump(doc, 'full')).toBe(doc);
  for (const bad of [
    { ...doc, options: [] },
    { ...doc, options: { ...doc.options, physics: 'step', dt: null } },
    { ...doc, setup: { ...doc.setup, bones: [['root']] } },
    { ...doc, setup: { ...doc.setup, slots: [null] } },
    { ...doc, setup: { ...doc.setup, clipped: [['s', 'a', 1, [0, 1], [], []]] } },
    { ...doc, physics: [{ name: 'spring' }] },
    { ...doc, animations: [anim, anim] },
    { ...doc, animations: [{ ...anim, samples: [] }] },
    { ...doc, animations: [{ ...anim, samples: [{ ...anim.samples[0], events: [['hit', 0]] }] }] },
  ]) {
    expect(() => asOracleDocument(bad, 'probe')).toThrow(OracleInputError);
    expect(() => asOracleDump(bad, 'probe')).toThrow(OracleInputError);
  }
});

test('a partial reading skips exactly the absent block, a full reading requires it', () => {
  const doc = fixture();
  const partial: OracleDocument = {
    ...doc, setup: { ...doc.setup, uvs: null }, absent: [['setup.uvs', 'no atlas']],
  };
  expect(asOracleDocument(partial, 'partial')).toBe(partial);
  expect(compareDumps(doc, partial, exact).skipped).toEqual(['setup.uvs: not produced by probe — no atlas']);
  expect(() => compareDumps(partial, partial, exact)).toThrow('setup.uvs is absent from both');
  expect(() => asOracleDump(partial, 'full')).toThrow('setup.uvs is not a list');
  expect(() => asOracleDocument({ ...partial, absent: [] }, 'probe')).toThrow('absent list does not say why');
  expect(() => asOracleDocument({ ...partial, absent: [['setup.uvs', 'x'], ['setup.uvs', 'y']] }, 'probe')).toThrow('setup.uvs twice');
});

test('grid and raw comparisons reject non-finite terms even when the two operands are the same', () => {
  for (const spec of [ORACLE_SPEC, ORACLE_RAW_SPEC]) {
    for (const v of [null, NaN, Infinity, -Infinity]) {
      const bad = fixture(spec);
      bad.setup.bones[0][1] = v;
      expect(compareDumps(bad, bad, exact).first).toContain('bone "root" has a non-finite term');
      const path = fixture(spec);
      path.pathAttachments.push({ skin: 's', slot: 'slot', placeholder: 'p', closed: false, constantSpeed: true, lengths: [v] });
      const zero = fixture(spec);
      zero.pathAttachments.push({ ...path.pathAttachments[0], lengths: [0] });
      expect(compareDumps(zero, path, exact).first).toContain('lengths[0]');
      expect(compareDumps(path, path, exact).first).toContain('lengths[0]');
      expect(compareDumps(zero, zero, exact).identical).toBe(true);
    }
  }
  expect(() => compareDumps(fixture(), fixture(), { xy: NaN, m: 0 })).toThrow(OracleInputError);
});

test('a one-ulp change stays raw when reports are formatted in a different order', () => {
  const raw = fixture(ORACLE_RAW_SPEC);
  raw.setup.bones[0][3] = 1 + Number.EPSILON;
  const diff = compareDumps(fixture(ORACLE_RAW_SPEC), raw, exact);
  const grid = compareDumps(fixture(), { ...raw, spec: ORACLE_SPEC }, exact);
  expect(grid.identical).toBe(true);
  expect(comparisonLines(diff)[0]).toContain('worst Δabcd 1 ulp');
  expect(comparisonLines(grid)[0]).toContain('worst Δabcd 0.000000');
  expect(() => compareDumps(raw, raw, { xy: 0, m: 1e-6 })).toThrow('compare at tolerance 0');
});

test('slashes in slot and attachment names do not merge two drawings', () => {
  const a = fixture();
  a.setup.attachments = [['a/b', 'c', 'mesh', [0, 0]], ['a', 'b/c', 'mesh', [1, 0]]];
  a.setup.uvs = [['a/b', 'c', 'page', [0, 0]], ['a', 'b/c', 'page', [1, 0]]];
  expect(compareDumps(a, a, exact).identical).toBe(true);
  const b = fixture();
  b.setup.attachments = [a.setup.attachments[0]];
  b.setup.uvs = [a.setup.uvs[0]];
  const c = fixture();
  c.setup.attachments = [['a', 'b/c', 'mesh', [0, 0]]];
  c.setup.uvs = [['a', 'b/c', 'page', [0, 0]]];
  expect(compareDumps(b, c, exact).rows[0].mismatches).toEqual({ attachmentRoster: 2, uvRoster: 2 });
});

test('unposed readings keep signed zero, separate HISTORY and require both sides and the fresh reading', () => {
  const a = fixture(), b = fixture();
  for (const doc of [a, b]) doc.setup.bones.push(['arm', 0, 0, 0, 0, 0, 0, 0, 'root']);
  a.setup.bones[1][4] = roundOf({ signed: true })(-0);
  expect(dumpText(a)).toBe(dumpText(b));
  expect(compareDumps(a, b, exact).excluded).toBe(1);
  expect(compareUnposed(a, b).findings[0]).toContain('-0');
  expect(compareUnposed(a, b, b)).toMatchObject({ history: 1, boneSamples: 0, findings: [] });
  expect(() => compareUnposed(a, b, fixture())).toThrow('missing from the fresh reading');
  expect(() => compareUnposed(fixture(), b)).toThrow('second document and not the first');
});

test('A10 retains NaN, distinguishes signed zeros and detects a surplus step on either side', () => {
  const walk = (x: number, n = 1): WalkDocument => {
    const setup = { track: 0, time: 0, bones: [], slots: [], drawn: [] };
    const poses = Array.from({ length: n }, () => ({ ...setup, track: 1, time: x }));
    return { setup, animations: [{ name: 'loop', duration: 1, step: 1, poses }] };
  };
  expect(compareWalkDocuments(walk(NaN), walk(NaN))).toMatchObject({ first: null, nonFinite: 1, exact: 2 });
  expect(compareWalkDocuments(walk(-0), walk(0)).first).toContain('number 1');
  expect(compareWalkDocuments(walk(0), walk(0, 2)).first).toContain('step 2: only in B');
  expect(compareWalkDocuments(walk(0, 2), walk(0)).first).toContain('step 2: only in A');
});

test('the in-memory dumper refuses invalid sampling before posing and admits a finite step', () => {
  const data = loadOracleData('{"skeleton":{},"bones":[{"name":"root"}]}', '', 'probe');
  const options = dumpOptions(new Map([['--physics', 'step']]));
  expect(dumpSkeleton(data, options).setup.bones[0][0]).toBe('root');
  for (const dt of [NaN, Infinity, 0, null]) {
    expect(() => dumpSkeleton(data, { ...options, dt })).toThrow('--physics step needs a positive --dt');
  }
  expect(() => dumpOptions(new Map([['--samples', '1e30']]))).toThrow('--samples');
});
