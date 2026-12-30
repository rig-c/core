import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { FOLDS_FILE, type FoldPlant, type FoldsFile, type MeshFolds, foldsOf } from '../../../src/folds.ts';
import { GEOMETRY_FILE, type GeometryFile, PROTOCOL_FPS } from '../../../src/render.ts';
import { runCli } from '../../support/run-cli.ts';
import { foldProbeFolds, writeFoldProbe } from './probe.ts';

export function readFoldProbe() {
  const fps = PROTOCOL_FPS;
  const probe = writeFoldProbe();
  const ready = probe.built.length === 0;
  const dir = (name: string): string => join(probe.work, name);
  const folded = ready ? runCli(['render', '--candidate', probe.outDir, '--folds', '--max', '64', '--out', dir('folds')]) : null;
  const geometry = ready ? runCli(['render', '--candidate', probe.outDir, '--geometry', '--max', '64', '--out', dir('geometry')]) : null;
  const both = ready ? runCli(['render', '--candidate', probe.outDir, '--geometry', '--folds', '--max', '64', '--out', dir('both')]) : null;
  const plain = ready ? runCli(['render', '--candidate', probe.outDir, '--max', '64', '--out', dir('plain')]) : null;
  const pre: string[] = [...probe.built];
  for (const [name, run] of [['--folds', folded], ['--geometry', geometry], ['--geometry --folds', both], ['plain', plain]] as const) {
    if (run !== null && run.status !== 0) pre.push(`render ${name} exited ${String(run.status)}: ${run.stderr.trim().slice(0, 300)}`);
  }
  const fileOf = (root: string, set: string): FoldsFile | null => {
    const path = join(root, set, FOLDS_FILE);
    return existsSync(path) ? (JSON.parse(readFileSync(path, 'utf8')) as FoldsFile) : null;
  };
  const bendFile = pre.length === 0 ? fileOf(dir('folds'), 'bend') : null;
  if (pre.length === 0 && bendFile === null) pre.push(`render --folds wrote no ${FOLDS_FILE} for "bend"`);
  const stdout = folded?.stdout ?? '';
  const lines = stdout.split('\n');
  // The geometry export's file, read by the library: the reading recomputed from what --geometry writes.
  const geometryFile = pre.length === 0 ? (JSON.parse(readFileSync(join(dir('geometry'), 'bend', GEOMETRY_FILE), 'utf8')) as GeometryFile) : null;
  const fromGeometry = (plant: FoldPlant = {}): MeshFolds[] => (geometryFile === null ? [] : foldsOf(geometryFile.rest, geometryFile.frames, plant));
  const want = foldProbeFolds(fps);
  return { fps, dir, geometry, plain, pre, fileOf, bendFile, lines, geometryFile, fromGeometry, want, probe };
}
