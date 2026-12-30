/**
 * ingest — Spine 4.3 skeleton JSON back into a rig spec and a motion spec.
 *
 * ## What this is, and what makes it checkable
 *
 * `build` turns two spec files into a skeleton. This turns a skeleton back into
 * two spec files, so that the contract is an **equality against the file it was
 * read from**: `build(ingest(A)) === A`, byte for byte on `skeleton.json`. Every
 * other gate in this repository compares rigc to rigc — the compiler against the
 * validator, one compile against a second (`A18`), the emitter against its own
 * assertions. This one compares rigc's output against an input rigc did not
 * write, which is the only reference of that kind the tree has.
 *
 * The readers under `ingest/` name the [compiler](compile.ts) operations
 * they invert. This entry point orders those reads, binds the findings to
 * their codes and sends both assembled specs through the public parsers.
 *
 * ## The rule it is held to
 *
 * 🔒 **A decompiler never invents a value the skeleton does not carry.** It is
 * CLAUDE.md's *"the compiler never invents a value that is not in the spec"*,
 * mirrored — and the mirror is where a decompiler's defects live, because a
 * plausible guess here produces a spec that compiles, gates green and says
 * something nobody wrote. A coded finding records each
 * judgement, loss or blocker alongside the specs. A parser refusal carries
 * those same findings and both raw specs in `IngestSpecRefused`. An option
 * that contradicts the file raises `IngestError` before assembly.
 *
 * ## What it does not read
 *
 * Skeleton JSON, and nothing else. Not the atlas, not a `.spine` project, not a
 * binary `.skel`, not the art. A rig spec's texture side is therefore the
 * caller's (`IngestOptions.art`) and is stated as such.
 *
 * ## Purity
 *
 * No clock, no randomness, no filesystem, no network, and no `spine-core` — the
 * three files allowed to link the runtime are named in CLAUDE.md and this is not
 * one of them (`CUR07` refuses a fourth). The provenance `note` therefore carries
 * a version the caller passes in and **no timestamp**, because a timestamp would
 * break `A18_DETERMINISTIC_EMIT` the first time anybody rebuilt from an ingested
 * spec.
 */
import { CompileError } from './errors.ts';
import { guidePointer } from './guide.ts';
import { MOTION_SPEC_VERSION, parseMotionSpec } from './motion.ts';
import { parseRigSpec, RIG_SPEC_VERSION } from './rig.ts';
import { ingestAnimation } from './ingest/animation.ts';
import { ingestSkins } from './ingest/attachments.ts';
import {
  IngestSpecRefused, type IngestFinding, type IngestFindingKind, type IngestOptions, type IngestResult, type Reports,
} from './ingest/contract.ts';
import { readGeneration } from './ingest/generation.ts';
import { ingestHeader, readStageBox } from './ingest/header.ts';
import { arr, isObj, nameOf, obj, objEntries, type JsonObject } from './ingest/json.ts';
import { physicsOmissions, reportOmissions } from './ingest/physics.ts';
import { consumerMixes, ingestBones, ingestConstraints, ingestSlots } from './ingest/setup.ts';
import { checkTimelineSources } from './ingest/source-timelines.ts';

export {
  IngestError, IngestSpecRefused, type IngestFinding, type IngestFindingKind, type IngestOptions, type IngestResult, type IngestStage,
} from './ingest/contract.ts';
export { INGEST_VOCABULARY, UNSPELT_SLOT_TRACKS } from './ingest/fields.ts';

/**
 * The gutter each kind prints under — the token a reader meets before the code,
 * and the column `docs/INGEST.md` §2.0's finding-code table is keyed on.
 *
 * ⭐ Exported for the reason `SLOT_TRACKS` in `ingest/fields.ts` is read off `compile.ts`
 * (issue #650): it was a local table inside `cmdIngest`, so the CLI that prints
 * a gutter, the page that documents one and the gate that compares the two
 * would have held three copies of the same three pairs. The CLI pads it to one
 * width for the column; the width is a printing decision and stays there.
 */
export const INGEST_GUTTERS: Record<IngestFindingKind, string> = {
  blocker: 'BLOCK',
  judgement: 'JUDGE',
  lossy: 'LOSS',
};

/**
 * One finding as `ingest` and `repack` print it: the gutter padded to one width
 * so the codes line up, the code, where, the detail, and the pointer to the
 * code's row (issue #1397) — the one writer of the line, so both commands print
 * the same one.
 */
export function findingLine(finding: IngestFinding): string {
  const width = Math.max(...Object.values(INGEST_GUTTERS).map((gutter) => gutter.length));
  return `  ${INGEST_GUTTERS[finding.kind].padEnd(width)} ${finding.code}: ${finding.where} — ${finding.detail}${guidePointer(finding.code)}`;
}

// IG25 and the guide read the code and kind from these calls. Only the
// attachment family is open-ended. Keep each group's literal union beside
// its call so the reader can enumerate the other two computed families.
function reports(note: Note): Reports {
  return {
    boneField: (where, detail) => note('blocker', 'BONE_FIELD', where, detail),
    slotField: (where, detail) => note('blocker', 'SLOT_FIELD', where, detail),
    constraintType: (where, detail) => note('blocker', 'CONSTRAINT_TYPE', where, detail),
    constraintField: (where, detail) => note('blocker', 'CONSTRAINT_FIELD', where, detail),
    timelineField: (where, detail) => note('blocker', 'TIMELINE_FIELD', where, detail),
    timeOrder: (where, detail) => note('blocker', 'TIMELINE_FIELD', where, detail),
    physicsDrivesNothing: (where, detail) => note('lossy', 'PHYSICS_DRIVES_NOTHING', where, detail),
    consumerDrivenMix: (where, detail) => note('judgement', 'CONSUMER_DRIVEN_MIX', where, detail),
    specRefused: (where, detail) => note('blocker', 'SPEC_REFUSED', where, detail),
    generationUnknown: (where, detail) => note('blocker', 'GENERATION_UNKNOWN', where, detail),
    generationUnsupported: (where, detail) => note('blocker', 'GENERATION_UNSUPPORTED', where, detail),
    stageBoxRewritten: (where, detail) => note('lossy', 'STAGE_BOX_REWRITTEN', where, detail),
    headerRederived: (where, detail) => note('lossy', 'HEADER_REDERIVED', where, detail),
    headerBookkeeping: (where, detail) => note('lossy', 'HEADER_BOOKKEEPING', where, detail),
    headerOrigin: (where, detail) => note('lossy', 'HEADER_ORIGIN', where, detail),
    partialStage: (where, detail) => note('blocker', 'NO_STAGE', where, detail),
    suppliedStage: (where, detail) => note('judgement', 'NO_STAGE', where, detail),
    attachmentLinkGeometry: (where, detail) => note('lossy', 'ATTACHMENT_LINK_GEOMETRY', where, detail),
    attachmentType: (type: string, where: string, detail: string) => note('blocker', `ATTACHMENT_${type.toUpperCase()}`, where, detail),
    attachmentSequence: (where, detail) => note('blocker', 'ATTACHMENT_SEQUENCE', where, detail),
    valueKeyField: (where, detail) => note('blocker', 'TIMELINE_FIELD', where, detail),
    valueKeyRestated: (where, detail) => note('lossy', 'TIMELINE_KEY_RESTATED', where, detail),
    familyTimeline: (group: 'path' | 'physics' | 'slider', where: string, detail: string) => note('blocker', `${group.toUpperCase()}_TIMELINE`, where, detail),
    inheritKeyField: (where, detail) => note('blocker', 'TIMELINE_FIELD', where, detail),
    inheritKeyRestated: (where, detail) => note('lossy', 'TIMELINE_KEY_RESTATED', where, detail),
    boneTimeline: (where, detail) => note('blocker', 'BONE_TIMELINE', where, detail),
    slotTimeline: (where, detail) => note('blocker', 'SLOT_TIMELINE', where, detail),
    attachmentTimeline: (where, detail) => note('blocker', 'ATTACHMENT_TIMELINE', where, detail),
    physicsGlobalReachesNothing: (where, detail) => note('lossy', 'PHYSICS_GLOBAL_REACHES_NOTHING', where, detail),
    animationGroup: (where, detail) => note('blocker', 'ANIMATION_GROUP', where, detail),
    duration: (where, detail) => note('judgement', 'DURATION', where, detail),
    constraintKeyField: (group: 'ik' | 'transform', where: string, detail: string) => note('blocker', `${group.toUpperCase()}_KEY_FIELD`, where, detail),
    constraintKeyRestated: (where, detail) => note('lossy', 'CONSTRAINT_KEY_RESTATED', where, detail),
  };
}

/**
 * Read a skeleton, write the two specs that rebuild it.
 *
 * Pure: the same skeleton and the same options give the same specs, every time.
 * The two returned specs have been through `parseRigSpec` and `parseMotionSpec`
 * before they leave — a decompiler that hands back something the compiler's own
 * parser would refuse has produced a file nobody can use, and saying so here
 * names the decompiler instead of leaving `build` to name the file.
 */
export function ingest(skeleton: unknown, opts: IngestOptions): IngestResult {
  const findings: IngestFinding[] = [];
  const note = (kind: IngestFindingKind, code: string, where: string, detail: string): void => {
    findings.push({ code, where, detail, kind });
  };
  const report = reports(note);

  const root = obj(skeleton);
  const boneNames: string[] = arr(root.bones).map(nameOf);

  // -- the generation -------------------------------------------------------
  // 🚨 First, because every walk below reads the file as 4.3 and a file from
  // another generation is one this module cannot honestly claim to have read
  // (issue #706 item 3). It records; it does not refuse — see `readGeneration`.
  readGeneration(root, report);

  // -- header ---------------------------------------------------------------
  // A file with no declared stage keeps that absence unless a caller supplies one.
  const stageBox = opts.stageBox === undefined ? null : readStageBox(root, opts.stageBox, report);
  const rigHeader = ingestHeader(obj(root.skeleton), opts, report, stageBox);

  // -- physics constraints that drive nothing (issue #731) ------------------
  // Read before the skins, because a skin's `physics` member list is one of the
  // three places such a constraint is named and each has to let go of it.
  const physics = physicsOmissions(root);
  const { inert, omission } = physics;
  const bones = ingestBones(root, report);
  const slots = ingestSlots(root, report);
  const skins = ingestSkins(root, boneNames, opts, stageBox, inert, omission, report);
  const constraints = ingestConstraints(root, inert, report);

  checkTimelineSources(root, report);
  const animations: JsonObject = {};
  for (const [animName, raw] of objEntries(root.animations)) {
    animations[animName] = ingestAnimation(animName, raw, root, report, inert, (name, property, lastKey) => {
      const one = omission(name);
      one.timelines.push(`animation "${animName}" ${property}`);
      one.lastKeys.set(animName, Math.max(one.lastKeys.get(animName) ?? 0, lastKey));
    });
  }

  reportOmissions(physics, animations, report);
  const consumerDrivenMix = consumerMixes(root, constraints, report);

  // -- assemble -------------------------------------------------------------
  const rig: JsonObject = {
    spec: RIG_SPEC_VERSION,
    name: opts.name,
    note: provenanceNote(opts, 'rig', consumerDrivenMix.length > 0),
  };
  if (Object.keys(rigHeader).length) rig.skeleton = rigHeader;
  // Between `skeleton` and `bones`, which is where `RIG_KEYS.RigSpec` puts it —
  // this file's key order is the spec's declared order and nothing sorts it.
  if (opts.images !== undefined) rig.images = opts.images;
  rig.bones = bones;
  rig.slots = slots;
  if (Object.keys(skins).length) rig.skins = skins;
  if (constraints.length) rig.constraints = constraints;
  if (isObj(root.events)) rig.events = { ...root.events };
  // `invariants` is absent but for one field. A skeleton states no invariant,
  // and INGEST §2.1 already says what to do about that: leave the block out,
  // because an assertion with nothing to measure reports SKIP and never a pass.
  // Writing an invariant that turns a check ON here would be certifying a rig
  // nobody measured. `consumerDrivenMix` is the other direction — it turns two
  // checks OFF for the constraints named above, which certifies nothing: what it
  // buys is a SKIP by name, and a finding says each one out loud (issue #784).
  if (consumerDrivenMix.length) rig.invariants = { consumerDrivenMix };

  const motion: JsonObject = {
    spec: MOTION_SPEC_VERSION,
    archetype: opts.name,
    cut: opts.name,
    note: provenanceNote(opts, 'motion'),
    // Empty on purpose: every curve below is written as a RAW `curve` array.
    // A named easing says "this shape, wherever it is used" and an export carries
    // a different bezier per key per channel, so there is no named easing to
    // recognise — only a shape to copy. `easingCurve`'s output is what a raw
    // curve holds, which is why the rebuild is byte-identical either way.
    easings: {},
    animations,
  };

  // 🔒 Through the tree's own parsers before they leave. `parseRigSpec` and
  // `parseMotionSpec` are what `build` reads these files with, so a spec this
  // module could produce and `build` would refuse is named here, at the
  // decompiler, rather than three commands later at the file.
  //
  // ⚠️ And the refusal is a FINDING (issue #692). It is the one place in this
  // module where a reader's exit code could come from something other than the
  // findings list, which made it the one shape the census behind the finding
  // codes could not count.
  try {
    return {
      rig: parseRigSpec(rig, `ingest(${opts.source}): rig spec`),
      motion: parseMotionSpec(motion, `ingest(${opts.source}): motion spec`),
      findings,
    };
  } catch (err) {
    if (!(err instanceof CompileError)) throw err;
    report.specRefused(
      `the specs written from "${opts.source}"`,
      `${err.message} — rigc's own parser refuses what this run wrote, so \`build\` will refuse it too. Both files ` +
        'are on disk so the sentence can be read against the skeleton it came from; nothing rebuilds this ' +
        'skeleton until the shape it names has a spelling in the spec',
    );
    throw new IngestSpecRefused(err.message, findings, rig, motion);
  }
}

type Note = (kind: IngestFindingKind, code: string, where: string, detail: string) => void;

/**
 * The provenance sentence both specs carry (INGEST §2.4's rule).
 *
 * ⚠️ A decompiled spec is indistinguishable from an authored one by inspection,
 * and every gate in this tree will call it green — because it IS green. No gate
 * catches a missing note, which is exactly why `ingest` writes one itself rather
 * than leaving it to the caller.
 *
 * 🔒 No timestamp, and that is a contract rather than a style: `A18` compares two
 * independent compiles byte for byte, and a dated note in a spec would break the
 * first rebuild from it.
 */
function provenanceNote(opts: IngestOptions, which: 'rig' | 'motion', consumerDriven = false): string {
  const head =
    `DECOMPILED from ${opts.source} by \`rigc ingest\` ${opts.version}. Every number here was read out of that ` +
    'skeleton; nothing was authored, so this file says what the object IS and nothing about why.';
  if (which === 'rig') {
    // Only where the declaration was written, so every other decompiled rig spec
    // keeps its note byte for byte.
    if (consumerDriven) {
      return (
        `${head} \`invariants\` holds only \`consumerDrivenMix\`, the constraints this run read as mixes the ` +
        'consumer sets (each is a CONSUMER_DRIVEN_MIX finding); it turns a refusal into a SKIP and certifies ' +
        'nothing. A skeleton declares no other invariant, and an assertion with nothing to measure must SKIP ' +
        'rather than pass.'
      );
    }
    return (
      `${head} \`invariants\` is deliberately absent — a skeleton declares none, and an assertion with nothing to ` +
      'measure must SKIP rather than pass.'
    );
  }
  return (
    `${head} Every curve is a raw \`curve\` array — the absolute (time, value) control points verbatim — because an ` +
    'export carries a different bezier per key per channel and no named easing can say that. Each `duration` is the ' +
    'largest key time in its animation, which is the only figure skeleton JSON supports.'
  );
}
