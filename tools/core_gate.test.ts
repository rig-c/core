import { expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import {
  GATE_OPTIONS, boundsBuilt, boundsLines, boundsOfTexts, boundsRow, gateBuild, gateBuilt, gateMain,
  gateVerdict, inactiveHistoryProbe, noSkinRun, rawOptions, runtimeBuilt, runtimeRow, strictPoseDiff,
  walkBuild, walkBuilt, walkPair,
} from './core_gate.ts';
import { firstBlockDiff, judgeBlocks } from './core_gate/blocks.ts';
import { compareDumps, dumpSkeleton, loadOracleData, ORACLE_DEFAULT_TOL, type OracleDocument } from './pose_oracle.ts';

function withDirectory(run: (dir: string) => void): void {
  const dir = mkdtempSync(join(tmpdir(), 'rigc-core-gate-control-'));
  try {
    run(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function pose(raw = true): OracleDocument {
  const { spine } = inactiveHistoryProbe(130, 1, false);
  return dumpSkeleton(loadOracleData(spine, '', 'probe'), rawOptions(GATE_OPTIONS, raw));
}

test('the CLI refuses conflicting modes before it opens a work directory', () => {
  const out: string[] = [];
  const err: string[] = [];
  expect(gateMain(['--walk', '--raw'], (line) => out.push(line), (line) => err.push(line))).toBe(2);
  expect(out).toEqual([]);
  expect(err).toEqual(['core_gate: --raw and --walk are two runs: --walk compares full doubles already, at tolerance 0']);
});

test('missing build names survive a trailing separator and directories are refused before reading', () => {
  withDirectory((dir) => {
    for (const read of [gateBuild, walkBuild, noSkinRun, boundsRow]) {
      expect(read('probe', dir + sep)).toMatchObject({
        verdict: 'REFUSED', why: 'the build wrote no skeleton.json, skeleton.atlas, skeleton.model.json',
      });
    }
    expect(runtimeRow('probe', dir + sep).why).toBe('the build wrote no skeleton.atlas, skeleton.model.json');
    mkdirSync(join(dir, 'skeleton.model.json'));
    writeFileSync(join(dir, 'skeleton.json'), '{}');
    writeFileSync(join(dir, 'skeleton.atlas'), '');
    for (const read of [gateBuild, walkBuild, noSkinRun, boundsRow, runtimeRow]) {
      expect(read('probe', dir)).toMatchObject({ verdict: 'REFUSED', why: 'skeleton.model.json is not a file' });
    }
  });
});

test('a readable pair cannot stand in for a failed, interrupted or missing build chain', () => {
  withDirectory((out) => {
    const { spine, model } = inactiveHistoryProbe(130, 1, false);
    writeFileSync(join(out, 'skeleton.json'), spine);
    writeFileSync(join(out, 'skeleton.atlas'), '');
    writeFileSync(join(out, 'skeleton.model.json'), model);
    const good = { name: 'probe', out, exits: [0] };
    expect(boundsBuilt([good])[0].verdict).toBe('IDENTICAL');
    for (const exits of [[0, 17], [null], []]) {
      const failed = [{ ...good, exits }];
      const bounds = boundsBuilt(failed);
      for (const row of [bounds[0], gateBuilt(failed)[0], runtimeBuilt(failed)[0], walkBuilt(failed)[0]]) {
        expect(row).toMatchObject({ verdict: 'REFUSED', why: `the build chain exited ${JSON.stringify(exits)}` });
      }
      expect(boundsLines([...boundsBuilt([good]), ...bounds]).ok).toBe(false);
    }
  });
});

test('unreadable Spine JSON refuses the row while a named core walk refusal stays SKIP', () => {
  const { spine, model } = inactiveHistoryProbe(130, 1, false);
  const broken = boundsOfTexts('probe', '{', '', model);
  expect(broken.verdict).toBe('REFUSED');
  expect(broken.why).toContain('probe: skeleton.json: not JSON');
  expect(walkPair('probe', '{', '', model).verdict).toBe('REFUSED');
  expect(walkPair('probe', spine, '', '{').verdict).toBe('SKIP');
  expect(walkPair('probe', spine, '', model).verdict).toBe('IDENTICAL');
});

test('an empty setup permits no box, but a partial or malformed box cannot vanish', () => {
  const { spine, model } = inactiveHistoryProbe(130, 1, false);
  const prefix = '"skeleton":{';
  const header = (fields: string) => boundsOfTexts('probe', spine.replace(prefix, prefix + fields + ','), '', model);
  expect(boundsOfTexts('probe', spine, '', model)).toMatchObject({ verdict: 'IDENTICAL', header: null });
  expect(header('"width":1').verdict).toBe('REFUSED');
  expect(header('"width":null,"height":1').verdict).toBe('REFUSED');
  expect(header('"width":1,"height":1,"x":1e999').verdict).toBe('REFUSED');
  expect(header('"width":1,"height":1')).toMatchObject({ verdict: 'DIFF', header: [0, 0, 1, 1] });
});

test('raw cells fold signed zero but keep finite differences and reject non-finite leaks and holes', () => {
  const a = pose();
  const b = structuredClone(a);
  const left = a.setup.bones![0];
  const right = b.setup.bones![0];
  left[1] = 0;
  right[1] = -0;
  const held = strictPoseDiff(a, b);
  expect(held.first).toBeNull();
  expect(held.poses).toBe(1 + GATE_OPTIONS.samples);
  expect(held.values).toBeGreaterThan(0);
  right[1] = Number.MIN_VALUE;
  expect(strictPoseDiff(a, b).first).toContain('setup.bones[0]');
  left[1] = null;
  right[1] = null;
  expect(strictPoseDiff(a, b).first).toBeNull();
  for (const leak of [NaN, Infinity, -Infinity]) {
    right[1] = leak;
    expect(strictPoseDiff(a, b).first).toContain(String(leak));
  }
  Reflect.deleteProperty(right, '1');
  expect(strictPoseDiff(a, b).first).toContain('setup.bones[0]');
});

test('only a declared omission skips a raw block, and it cannot conceal a later sample difference', () => {
  const a = pose();
  const b = structuredClone(a);
  b.setup.slots = null;
  expect(strictPoseDiff(a, b).first).toContain('setup.slots');
  b.absent = [['setup.slots', 'held out']];
  expect(strictPoseDiff(a, b).first).toBeNull();
  b.animations![0].samples[0].t = null;
  expect(strictPoseDiff(a, b).first).toContain('sample 0.t');
});

test('the isolated zero-tolerance UV verdict survives a whole-document grid match', () => {
  const a = pose(false);
  a.setup.uvs = [['slot', 'attachment', 'page', [0, 0]]];
  const b = structuredClone(a);
  b.setup.uvs![0][3][0] = ORACLE_DEFAULT_TOL;
  const tol = { xy: ORACLE_DEFAULT_TOL, m: ORACLE_DEFAULT_TOL };
  expect(compareDumps(a, b, tol).identical).toBe(true);
  const { blocks } = judgeBlocks(a, b, tol);
  expect(blocks['setup.uvs'].verdict).toBe('DIFF');
  expect(firstBlockDiff(blocks)).toContain('uvs');
  // Feed an inconsistent summary to the independent aggregate check.
  const [empty] = gateBuilt([{ name: 'probe', out: '', exits: [1] }]);
  const row = { ...empty, blocks, verdict: 'IDENTICAL' as const, why: null };
  expect(gateVerdict([row]).ok).toBe(false);
  expect(gateVerdict([{ ...row, blocks: judgeBlocks(a, a, tol).blocks }]).ok).toBe(true);
});

test('isolating geometry keeps the determinant exclusion on either side and still detects a posed vertex', () => {
  const a = pose();
  const bone = a.setup.bones![0];
  bone[3] = bone[6] = 1;
  bone[4] = bone[5] = 0;
  a.slots = [['slot', bone[0]]];
  a.setup.attachments = [['slot', 'region', 'region', [0, 0]]];
  const b = structuredClone(a);
  b.setup.attachments![0][3][0] = 1;
  const tol = { xy: 0, m: 0 };
  expect(judgeBlocks(a, b, tol).blocks['setup.attachments'].verdict).toBe('DIFF');
  b.setup.bones![0][3] = 0;
  for (const [left, right] of [[a, b], [b, a]]) {
    expect(compareDumps(left, right, tol).identical).toBe(true);
    expect(judgeBlocks(left, right, tol).blocks['setup.attachments'].verdict).toBe('IDENTICAL');
  }
});
