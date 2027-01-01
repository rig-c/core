import { relativeImagesPath } from '../../compile.ts';
import { findingLine, ingest, IngestError, type IngestFinding, type IngestOptions, IngestSpecRefused, type IngestStage } from '../../ingest.ts';
import { MODEL_DOCUMENT_FILE } from '../../model.ts';
import { firstLineApart } from '../../repack/comparisons.ts';
import { RepackError } from '../../repack/contract.ts';
import { readVersion } from '../../package_meta.ts';
import { type BuildGate, type BuildReport, runBuild } from '../build_command.ts';
import { parseJsonNamed } from '../cut_inputs.ts';
import { mkdirSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';

/** How every gate's closing line opens (`BuildGate.look`), which a staged build drops. */
const LOOK_LINE = 'rigc: look at it: ';

/** How many skeleton differences a refusal lists before it says how many more there are. */
export const SKELETON_DIFFERENCES_SHOWN = 8;

/**
 * The one place `repack` calls `ingest`'s options: the skeleton read back with
 * `--art loose` (an `image` per attachment, named after the region it draws,
 * which is the file the lift wrote), the parts directory spelled from the
 * specs, and the stage by `ingest`'s own rules — a caller's `--stage`, else
 * the model document beside the skeleton when it is this skeleton's, else the
 * header. A new `ingest` option goes in here and nowhere else.
 */
function ingestOptionsFor(
  skeletonPath: string,
  specsDir: string,
  liftDir: string,
  stage: IngestStage | undefined,
  stageBox: string | undefined,
  documentStage: IngestStage | null | undefined,
): IngestOptions {
  return {
    ...(stageBox === undefined ? {} : { stageBox }),
    ...(documentStage === undefined ? {} : { documentStage }),
    name: basename(skeletonPath, '.json'),
    art: 'loose',
    images: relativeImagesPath(specsDir, liftDir),
    stage,
    source: basename(skeletonPath),
    version: readVersion(),
  };
}

/** The stage line: the box the rebuild declares and where it came from (issue #1169's step 6). */
function stageLine(
  rig: { skeleton?: { x?: number | null; y?: number | null; width?: number | null; height?: number | null } },
  flagged: boolean,
  stageBox: string | undefined,
  documentStage: IngestStage | null | undefined,
): string {
  const head = rig.skeleton;
  const box =
    head !== undefined && typeof head.width === 'number' && typeof head.height === 'number'
      ? `${head.width} x ${head.height} at ${head.x ?? 0},${head.y ?? 0}`
      : 'none';
  const why = flagged
    ? '— from --stage, which ingest takes only for a skeleton that states no box'
    : stageBox !== undefined
      ? `— read from the bounding box in slot "${stageBox}" (--stage-box), the stage the build carried in its own files${documentStage === undefined ? '' : `, and equal to the ${MODEL_DOCUMENT_FILE} beside it (ingest refuses the two disagreeing)`}`
      : documentStage !== undefined
      ? `— read from the ${MODEL_DOCUMENT_FILE} beside it (its spine.sha256 is this skeleton's)${documentStage === null ? ', which states the rig declared none' : ''}`
      : box === 'none'
        ? `— the skeleton's header states no box and no ${MODEL_DOCUMENT_FILE} of this skeleton is beside it`
        : `— read from the skeleton's header box: no ${MODEL_DOCUMENT_FILE} of this skeleton is beside it, and which box it is depends on the rigc that wrote it — on a build written before 2.2.0 it is the stage itself, on one written since it is the setup-pose bounding box, not the stage the rig declared, and nothing in the skeleton says which; keep ${MODEL_DOCUMENT_FILE} beside the pair to carry the stage, or, for a build that carries it as a bounding box (skeleton.stageBox), pass --stage-box <slot> to read it exactly`;
  return `  ..    stage  ${box} ${why}. skeleton.json is held byte-identical below whatever it is; ${MODEL_DOCUMENT_FILE}'s stage, and the stage rules on the rebuild, read it`;
}

/** The findings `ingest` reported, in its own format, blockers first. */
function findingLines(findings: readonly IngestFinding[]): string[] {
  const lines: string[] = [];
  for (const kind of ['blocker', 'judgement', 'lossy'] as const) {
    for (const f of findings.filter((x) => x.kind === kind)) lines.push(findingLine(f));
  }
  return lines;
}

/**
 * `runBuild` with its two closing lines restated for a build that is staged:
 * `rigc: wrote <work>/…` becomes `staged <work>/…`, and the `look at it` line
 * is dropped — the work directory is removed when the command ends, and
 * `repack` names `--out` itself once it has written there. Every other line is
 * printed as it comes, so a gate that exits mid-way loses none.
 */
export function stagedBuild(flags: Record<string, string>, gate: BuildGate, record: BuildReport | null): void {
  const print = console.log;
  console.log = (...args: unknown[]): void => {
    const line = args.map((a) => (typeof a === 'string' ? a : String(a))).join(' ');
    if (line.startsWith('rigc: wrote ')) print(`  ..    staged ${line.slice('rigc: wrote '.length)}`);
    else if (!line.startsWith(LOOK_LINE)) print(...args);
  };
  try {
    runBuild(flags, gate, record);
  } finally {
    console.log = print;
  }
}

/** Check (b)'s head: how many places differ, or — values equal, bytes not — the first line apart. */
export function skeletonHead(total: number, skeletonText: string, outSkeleton: string): string {
  return total === 0
    ? `skeleton.json: the rebuild states the same values in other bytes — ${firstLineApart(skeletonText, outSkeleton)}`
    : `skeleton.json: ${total} place(s) differ from the input`;
}

/** Rebuild the two specs from the skeleton, leaving the build gate to the selected repack mode. */
export function writeRebuildSpecs(
  skeletonPath: string,
  skeletonText: string,
  specsDir: string,
  liftDir: string,
  stage: IngestStage | undefined,
  stageBox: string | undefined,
  documentStage: IngestStage | null | undefined,
): { rigPath: string; motionPath: string } {
  let result: { rig: unknown; motion: unknown; findings: IngestFinding[] };
  try {
    result = ingest(parseJsonNamed(skeletonText, skeletonPath), ingestOptionsFor(skeletonPath, specsDir, liftDir, stage, stageBox, documentStage));
  } catch (err) {
    if (err instanceof IngestError) throw new RepackError(`ingest refused the skeleton: ${err.message} — nothing was written`, 2);
    if (!(err instanceof IngestSpecRefused)) throw err;
    result = { rig: err.rig, motion: err.motion, findings: err.findings };
  }
  console.log(stageLine(result.rig as Parameters<typeof stageLine>[0], stage !== undefined, stageBox, documentStage));
  const blockers = result.findings.filter((f) => f.kind === 'blocker');
  console.log(`  ..    ingest ${result.findings.length} finding(s), ${blockers.length} blocker(s)`);
  for (const line of findingLines(result.findings)) console.log(line);
  if (blockers.length > 0) {
    throw new RepackError(
      `ingest found ${blockers.length} blocker(s) (${[...new Set(blockers.map((f) => f.code))].join(', ')}), so a rebuild would not be the skeleton that was read — nothing was written`,
    );
  }
  mkdirSync(specsDir, { recursive: true });
  const rigPath = join(specsDir, 'rig.json');
  const motionPath = join(specsDir, 'motion.json');
  writeFileSync(rigPath, `${JSON.stringify(result.rig, null, 2)}\n`);
  writeFileSync(motionPath, `${JSON.stringify(result.motion, null, 2)}\n`);
  return { rigPath, motionPath };
}
