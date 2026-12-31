import { findingLine, type IngestFinding } from '../../ingest.ts';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { UsageError } from '../shared.ts';

export function resolveIngestSource(positional: string[]): string {
  const [source] = positional;
  if (!source) throw new UsageError('ingest takes one path: <skeleton.json>');
  const skeletonPath = resolve(source);
  if (!existsSync(skeletonPath)) throw new UsageError(`nothing at ${skeletonPath}`);
  // The same sentence `resolveArtifacts` refuses a `.spine` with, for the same
  // reason (docs/INGEST.md §5): this reads Spine 4.3 skeleton JSON and nothing
  // else — not a project file, not a binary `.skel`, not the atlas.
  if (!skeletonPath.endsWith('.json')) {
    throw new UsageError(
      `${skeletonPath} is not a .json skeleton — ingest reads Spine 4.3 skeleton JSON and nothing else: not a ` +
        '.spine project, not a binary .skel, not an atlas. Re-export as JSON',
    );
  }
  return skeletonPath;
}

export function printIngestResult(findings: IngestFinding[], outDir: string, art: 'loose' | 'none', specImages: string | undefined): void {
  // Grouped by kind rather than printed in discovery order: a blocker is what
  // decides the exit code, and a reader scanning for one should not have to
  // read past a hundred DURATION lines to find it.
  // The gutter words are `INGEST_GUTTERS`, which is also the column
  // `docs/INGEST.md` §2.0's finding-code table is keyed on (issue #675); the
  // line, its pad and its pointer to the code's row are `findingLine`'s (#1397).
  for (const kind of ['blocker', 'judgement', 'lossy'] as const) {
    for (const finding of findings.filter((f) => f.kind === kind)) console.log(findingLine(finding));
  }
  console.log(`rigc: wrote ${join(outDir, 'rig.json')}`);
  console.log(`rigc: wrote ${join(outDir, 'motion.json')}`);
  console.log(`rigc: wrote ${join(outDir, 'findings.json')}`);
  // The hint is the command the caller will actually run, so it drops `--images`
  // exactly when the spec now carries the directory itself — a hint that asks for
  // a flag the spec made unnecessary is the defect issue #595 is about, printed.
  const artFlag = art === 'none' ? ' --atlas-in <pack.atlas>' : specImages === undefined ? ' --images <dir>' : '';
  console.log(
    `rigc: build it with  rigc build --rig ${join(outDir, 'rig.json')} --motion ${join(outDir, 'motion.json')}` +
      `${artFlag} --out <dir>`,
  );

  const blockers = findings.filter((f) => f.kind === 'blocker');
  if (blockers.length > 0) {
    console.error(
      `rigc: ${blockers.length} blocker(s) — both specs were written, and a build from them will NOT be the ` +
        `skeleton that was read (${[...new Set(blockers.map((f) => f.code))].join(', ')})`,
    );
    process.exit(1);
  }
}
