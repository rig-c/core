import type { RigSpec } from '../rig.ts';
import type { MotionSpec } from '../types.ts';
import type { JsonObject } from './json.ts';

/**
 * The invocation this module refuses outright, rather than recording.
 *
 * ⚠️ **A finding is about the FILE; this is about the call.** Everything below
 * that a skeleton cannot answer is a `finding` and the specs are still written,
 * because a spec plus a list of what is missing from it beats no spec. An
 * `IngestError` is the other thing: an option that contradicts the file it was
 * given, where writing anything at all would be writing something the caller did
 * not ask for. It is one re-run away from everything, which is what makes
 * refusing cheaper than recording here (issue #626).
 */
export class IngestError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'IngestError';
  }
}

/**
 * The specs this module wrote, and the tree's own parser refusing one of them.
 *
 * 🚨 **A parser refusal mid-`ingest` used to be the run's last word** (issue
 * #692). `parseRigSpec` throws a `CompileError`, it went straight out through
 * `ingest()`, and the run exited 1 with **no `BLOCK` line, no code and no
 * `findings.json` on disk** — so a census that counts finding codes read those
 * files as refused for no stated reason. A shape the spec format cannot hold is
 * exactly what a coded `blocker` is for, and the code rides in `findings` here
 * with everything else the run found.
 *
 * It carries the two spec objects because they are what the parser was given:
 * writing them is what lets the sentence be read against a file rather than
 * against the console. They are the same objects a successful run returns —
 * `parseRigSpec` hands its input back typed — so the bytes on disk do not depend
 * on which way the parse went.
 */
export class IngestSpecRefused extends Error {
  constructor(
    message: string,
    readonly findings: IngestFinding[],
    readonly rig: JsonObject,
    readonly motion: JsonObject,
  ) {
    super(message);
    this.name = 'IngestSpecRefused';
  }
}

// ---------------------------------------------------------------------------
// findings
// ---------------------------------------------------------------------------

/**
 * What a finding is about, which is also what the caller's exit code turns on.
 *
 * - `blocker` — the spec format cannot say this, so the rebuilt skeleton will
 *   NOT be the one that was read. Non-zero exit.
 * - `judgement` — the skeleton does not carry it and somebody decided. These
 *   include a supplied stage, a derived duration and a consumer-driven mix.
 * - `lossy` — the skeleton's spelling and rigc's differ, on purpose, and the
 *   difference is named: a value rigc re-derives rather than takes (the
 *   `spine` version), a field the spec has no home for (`hash`), or
 *   a default the source left to the format and the rebuild writes out
 *   (`HEADER_ORIGIN`, issue #622). The rebuilt file is a different file in that
 *   field; it is not a different rig.
 */
export type IngestFindingKind = 'blocker' | 'judgement' | 'lossy';

export interface IngestFinding {
  /** Stable code, so a table can count them and a doc can name one. */
  code: string;
  /** The object this is about, named the way a validator failure names one. */
  where: string;
  /** One sentence: what was found, and what it means for the rebuild. */
  detail: string;
  kind: IngestFindingKind;
}

/** The stage a skeleton does not carry. See `NO_STAGE` in the header reader. */
export interface IngestStage {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface IngestOptions {
  /** The rig spec's `name`, which the motion spec's `archetype` must equal. */
  name: string;
  /**
   * How the rebuilt spec gets at the art.
   *
   * `loose` names an `image` per attachment, so `build --images <dir>` measures
   * the PNGs; `none` states `width`/`height` only, for a rebuild that resolves
   * through `build --atlas-in <pack>`. The skeleton encodes neither, which is
   * why this is a flag rather than a derivation.
   */
  art: 'loose' | 'none';
  /**
   * The rig spec's own `images` — the directory every `image` written below
   * resolves against — ALREADY spelled relative to the directory the spec will
   * be written into (issue #595).
   *
   * Absent leaves the field out, and an absent `images` resolves against the
   * spec's own directory: a caller who extracted the parts anywhere else then
   * carries `build --images <dir>` on every rebuild forever, and a spec that
   * needs a flag to build is a spec whose `note` would have to say so.
   *
   * ⚠️ Spelled by the CALLER, not here. Turning a directory somebody typed into
   * an absolute path reads a working directory, and this module reads nothing;
   * `cli.ts` resolves it and spells it with `relativeImagesPath`, which is the
   * same function `build` spells `skeleton.images` with, so the two cannot
   * drift. Meaningless under `art: 'none'`, which writes no `image` at all —
   * `cli.ts` refuses that pair rather than writing a field nothing reads.
   */
  images?: string;
  /**
   * Supplied stage, for a skeleton that declares none.
   *
   * ⛔ **Beside a skeleton that declares one this is an `IngestError`, not an
   * override** (issue #626). It used to be read only after the early return in
   * `ingestHeader`, so a caller who passed it alongside a declared box got the
   * file's box, no finding and exit 0 — and the sharper case is the caller who
   * meant to correct a wrong box and believed they had. The file is the record
   * of what was measured; two sources for one value is a question, and rigc
   * refuses it rather than answering it quietly.
   */
  stage?: IngestStage;
  /**
   * The stage a rigc build's model document states (issue #907): its `stage`,
   * or `null` for a rig that declared none. Given, it is read IN PLACE OF the
   * header's `x`, `y`, `width`, `height` — which on a rigc build since #907 are
   * the setup-pose bounding box, not the stage — and everything below reads it
   * as it would read a header stating it (`--stage` beside it is the same
   * refusal). Absent, the header is read, as for an export: an export carries
   * no other box. The caller reads it — `src/` reads no files —
   * (`documentStageBeside` in `src/cli/shared.ts`: the `rigc-compiled/3`
   * document beside the skeleton, only when its digest is that skeleton's).
   */
  documentStage?: IngestStage | null;
  /**
   * The slot whose bounding box carries the stage (issue #1168, `--stage-box
   * <slot>`): a rig built with `skeleton.stageBox` carries its stage there,
   * in the files a consumer ships, while the header carries the setup-pose
   * bounding box. Named, that box is read as the stage — in place of the
   * header's box, as `documentStage` is — and the rebuilt rig spec asks for
   * the same box (`skeleton.stageBox`) instead of transcribing it as an
   * attachment. Every shape `build` could not write back is refused by name
   * (`readStageBox`). Absent, nothing is read from a slot: no box is the stage
   * because of its name.
   */
  stageBox?: string;
  /** The source file's basename, for the provenance note. No path: no leak. */
  source: string;
  /** rigc's own version, for the provenance note. Passed in — `src/` reads no files. */
  version: string;
}

export interface IngestResult {
  rig: RigSpec;
  motion: MotionSpec;
  findings: IngestFinding[];
}

type Report = (where: string, detail: string) => void;

/** The facade binds each operation to one finding kind and code. */
export interface Reports {
  boneField: Report;
  slotField: Report;
  constraintType: Report;
  constraintField: Report;
  timelineField: Report;
  timeOrder: Report;
  physicsDrivesNothing: Report;
  consumerDrivenMix: Report;
  specRefused: Report;
  generationUnknown: Report;
  generationUnsupported: Report;
  stageBoxRewritten: Report;
  headerRederived: Report;
  headerBookkeeping: Report;
  headerOrigin: Report;
  partialStage: Report;
  suppliedStage: Report;
  attachmentLinkGeometry: Report;
  attachmentType: (type: string, where: string, detail: string) => void;
  attachmentSequence: Report;
  valueKeyField: Report;
  valueKeyRestated: Report;
  familyTimeline: (group: 'path' | 'physics' | 'slider', where: string, detail: string) => void;
  inheritKeyField: Report;
  inheritKeyRestated: Report;
  boneTimeline: Report;
  slotTimeline: Report;
  attachmentTimeline: Report;
  physicsGlobalReachesNothing: Report;
  animationGroup: Report;
  duration: Report;
  constraintKeyField: (group: 'ik' | 'transform', where: string, detail: string) => void;
  constraintKeyRestated: Report;
}
