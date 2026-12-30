import { SPINE_VERSION } from '../compile.ts';
import { RIG_KEYS } from '../rig.ts';
import { IngestError, type IngestOptions, type IngestStage, type Reports } from './contract.ts';
import { arr, nameOf, obj, type JsonObject } from './json.ts';

/** The header fields rigc writes that no rig spec field holds. */
const HEADER_REDERIVED = ['spine'];

/** The four fields a stage is, in the order the editor and `compile` write them. */
const STAGE_FIELDS = ['x', 'y', 'width', 'height'] as const;

/**
 * Does this header declare a stage?
 *
 * 🔒 One reading, three callers below — the refusal, the origin default and the
 * early return — because they are three statements about the same header and two
 * spellings of "declares a stage" would be two things that have to agree. The
 * EXTENT is what declares one: an origin for a box that is not there is a shape
 * no export carries, which is how `diff`'s `stageFacts` and `compile`'s stage
 * guard already read it.
 */
function declaresStage(head: JsonObject): boolean {
  return head.width !== undefined && head.height !== undefined;
}

/**
 * A stage as one string, for a message that has to put two of them side by side.
 *
 * The origin is spelled `0` where it is absent, for the reason `HEADER_ORIGIN`
 * writes it: inside a declared extent that is what the omission means, so a
 * refusal that printed the file's box as `undefined,undefined,…` would be
 * quoting the file against the reading every other part of this tree holds.
 */
function spellStage(x: unknown, y: unknown, width: unknown, height: unknown): string {
  return [x ?? 0, y ?? 0, width, height].map((value) => String(value)).join(',');
}

/**
 * The rig spec's header fields a skeleton's own header can state — every one
 * but `stageBox`, which is the caller's reading of a slot (`--stage-box`,
 * issue #1168) and never a key of the Spine header: a header that carried a
 * key of that name would otherwise be copied into the rebuilt spec as a
 * request for a box nobody named.
 */
const HEADER_FIELDS_FROM_FILE: readonly string[] = RIG_KEYS.RigSkeletonHeader.filter((field) => field !== 'stageBox');

/** The stage box `--stage-box` read (`readStageBox`): its slot, its attachment and the stage its four corners are. */
export interface StageBoxRead {
  slot: string;
  attachment: string;
  stage: IngestStage;
}

/**
 * Read the stage from the bounding box in `slotName` (issue #1168,
 * `--stage-box`): the box `build` writes for a rig that asks for one
 * (`skeleton.stageBox`), read back as the rebuild's stage.
 *
 * 🔒 **Only a box `build` could write back is read, and everything else is
 * refused by name** — the slot is named by the caller, so a shape that is not
 * the stage is a mistake to report, not a guess to make. Refused: a slot the
 * skeleton does not have; a slot on a bone other than the root, or on a root
 * that states a setup transform (the box would not be the stage in world
 * space, and `build` refuses the same); a slot with no attachment in the
 * `default` skin, more than one, or one in another skin; an attachment that
 * is not a bounding box, states a `name` other than its placeholder, or is not
 * four unweighted vertices; four vertices that are not the corners of one
 * axis-aligned rectangle of positive size.
 *
 * The stage is the rectangle's least corner and its extent. What the rebuild
 * writes differently is one lossy finding, `STAGE_BOX_REWRITTEN`: `build`
 * writes the corners bottom-left first and counter-clockwise and states no
 * `color`, so a box in another order or with the editor's colour comes back as
 * the same rectangle, spelled `build`'s way.
 */
export function readStageBox(root: JsonObject, slotName: string, report: Reports): StageBoxRead {
  const flag = `--stage-box ${slotName}`;
  const slot = arr(root.slots).map(obj).find((s) => s.name === slotName);
  if (slot === undefined) {
    throw new IngestError(`${flag}: the skeleton has no slot "${slotName}"; it declares [${arr(root.slots).map(nameOf).join(', ')}]`);
  }
  const bones = arr(root.bones).map(obj);
  const bone = bones.find((b) => b.name === slot.bone);
  if (bone === undefined || bone.parent !== undefined) {
    throw new IngestError(
      `${flag}: slot "${slotName}" hangs on bone "${String(slot.bone)}", which is not the root. A stage box is the stage's ` +
        "corners in world space, and build writes one only on the root — on any other bone the box's numbers are not the stage",
    );
  }
  const moved: string[] = [
    ...['x', 'y', 'rotation', 'shearX', 'shearY'].filter((key) => bone[key] !== undefined && bone[key] !== 0),
    ...['scaleX', 'scaleY'].filter((key) => bone[key] !== undefined && bone[key] !== 1),
  ];
  if (moved.length > 0) {
    throw new IngestError(
      `${flag}: slot "${slotName}" hangs on the root "${nameOf(bone)}", which states ${moved.map((key) => `${key} ${JSON.stringify(bone[key])}`).join(', ')}. ` +
        "A box on a root that moves at setup is not the stage in world space, and build refuses to write one there",
    );
  }
  const elsewhere = arr(root.skins).map(obj).filter((skin) => skin.name !== 'default' && Object.keys(obj(obj(skin.attachments)[slotName])).length > 0);
  if (elsewhere.length > 0) {
    throw new IngestError(
      `${flag}: slot "${slotName}" is also filled by skin(s) ${elsewhere.map((skin) => `"${nameOf(skin)}"`).join(', ')}. A stage box is its ` +
        "slot's one attachment, in the default skin, so a reader of that slot finds the stage and nothing else",
    );
  }
  const table = obj(obj(arr(root.skins).map(obj).find((skin) => skin.name === 'default')?.attachments)[slotName]);
  const placeholders = Object.keys(table);
  if (placeholders.length !== 1) {
    throw new IngestError(
      `${flag}: the default skin holds ${placeholders.length === 0 ? 'no attachment' : `${placeholders.length} attachments [${placeholders.join(', ')}]`} on slot "${slotName}"; ` +
        "a stage box is its slot's one attachment",
    );
  }
  const attachment = placeholders[0];
  const att = obj(table[attachment]);
  const where = `${flag}: attachment "${attachment}" on slot "${slotName}"`;
  if (att.type !== 'boundingbox') throw new IngestError(`${where} is a ${JSON.stringify(att.type ?? 'region')}, not a bounding box`);
  if (att.name !== undefined && att.name !== attachment) {
    throw new IngestError(`${where} states the name ${JSON.stringify(att.name)}; a stage box is named by its placeholder, which is what build writes`);
  }
  const vertices = Array.isArray(att.vertices) ? att.vertices : [];
  if (att.vertexCount !== 4 || vertices.length !== 8 || !vertices.every((v) => typeof v === 'number' && Number.isFinite(v))) {
    throw new IngestError(
      `${where} states vertexCount ${JSON.stringify(att.vertexCount)} and ${vertices.length} vertex number(s); the stage is four unweighted ` +
        'corners — vertexCount 4 and eight finite numbers',
    );
  }
  const xy = vertices as number[];
  const xs = [...new Set([xy[0], xy[2], xy[4], xy[6]])].sort((a, b) => a - b);
  const ys = [...new Set([xy[1], xy[3], xy[5], xy[7]])].sort((a, b) => a - b);
  const corners = new Set([0, 2, 4, 6].map((i) => `${xy[i]},${xy[i + 1]}`));
  if (xs.length !== 2 || ys.length !== 2 || corners.size !== 4) {
    throw new IngestError(`${where} holds [${xy.join(', ')}], which is not the four corners of one axis-aligned rectangle of positive size`);
  }
  const stage: IngestStage = { x: xs[0], y: ys[0], width: xs[1] - xs[0], height: ys[1] - ys[0] };
  const rewritten: string[] = [];
  const order = [xs[0], ys[0], xs[1], ys[0], xs[1], ys[1], xs[0], ys[1]];
  if (order.some((v, i) => v !== xy[i])) rewritten.push(`its corners [${xy.join(', ')}] in build's order [${order.join(', ')}], bottom-left first and counter-clockwise`);
  if (att.color !== undefined) rewritten.push(`no color (the source states ${JSON.stringify(att.color)}, an editor affordance build does not write on a stage box)`);
  if (rewritten.length > 0) {
    report.stageBoxRewritten(`skin "default" slot "${slotName}" attachment "${attachment}"`, `the rebuild writes the same rectangle with ${rewritten.join(', and ')}`);
  }
  return { slot: slotName, attachment, stage };
}

/**
 * The rig spec's `skeleton` block — and the one judgement in this module.
 *
 * 🚨 **A skeleton JSON need not carry a box, and a stage cannot be derived.**
 * The stage is the working area the art was painted in; no pose of the rig
 * states it. So a file that declares none is written as declaring none
 * — `"width": null, "height": null`, the rig spec's spelling for that claim since
 * issue #578 — and `compile` then emits a header with none of the four fields,
 * which is the file that was read, byte for byte. No finding: nothing was lost,
 * nothing re-derived and nobody decided anything, and a line saying so would be
 * a finding about a file that rebuilds exactly (issue #714).
 *
 * ⚠️ **That is the shape of a whole production corpus, not a corner.** Until
 * #714 this branch was a `NO_STAGE` blocker and the only road through it was a
 * caller's `--stage` — a number the source never stated. Issue #714 counts 48 of
 * 48 production exports at 4.3.26 carrying no box; all twelve exports under
 * `examples/` carry all four fields, and take the declared branch below.
 *
 * 🔸 **Half a stage is still a blocker, and keeps the code.** A header that
 * states an origin with no extent, or one extent without the other, declares no
 * stage — the extent is what declares one — but it is not the absence either:
 * the rig spec holds a stage as four fields or none (`parseRigSpec` refuses the
 * pair `null` beside an `x`, and one extent alone is `compile`'s `no stage size`),
 * so the rebuild cannot carry what the file states. No export measured here has
 * that shape; the blocker names the fields it does state.
 *
 * ⭐ It is still the judgement that costs least to get wrong. `diff` does report
 * the header's box — `bounds_present` and `bounds_box` (issue #578, renamed by
 * #907) — but they sit in the `(reported)` block that no rung consults.
 *
 * 🔁 **What the box becomes (issue #907).** A header's box is its setup-pose
 * bounding box — what the format says the four are, and what every editor
 * export carries there. It is the only box a file has, so it becomes the
 * rebuild's stage (`A14` and `A19` measure against it, as they did against the
 * export's header). The rebuild's own header is not carried from it: `build`
 * computes the setup-pose bounding box of what it draws (`headerBoundsOf` in
 * `src/compile.ts`), which for a rebuild drawing the source's vertices is
 * spine-core's `getBounds` over the source on the header's 1e-6 grid at float32 — not the editor's
 * arithmetic, which on the twelve examples sits up to 0.0071 units away. A
 * rigc build's own header is likewise its bounding box, not its stage: the
 * stage is in `skeleton.model.json`, which the caller reads and hands in as
 * `documentStage` when that document digests this skeleton — and then it is
 * read in place of the header's box.
 *
 * 🔇 **Both of its silences were here, and both were around the DECLARED branch
 * rather than the missing one.** That branch used to be a bare early return, so
 * an origin the source omitted left no trace at all (issue #622) and a `--stage`
 * given beside a declared box was read after it and therefore never (issue #626).
 * Neither was wrong — the rebuild carried the right numbers both times — which is
 * exactly the shape this whole module exists to convert into something named:
 * a decompiler that is right for a reason it never states is a decompiler nobody
 * can check.
 */
export function ingestHeader(source: JsonObject, opts: IngestOptions, report: Reports, box: StageBoxRead | null = null): JsonObject {
  // The stage box the caller named (issue #1168) is the file's own statement of its stage, so a second source beside it is refused, as `--stage` beside a declared box is.
  if (box !== null) {
    const spelled = spellStage(box.stage.x, box.stage.y, box.stage.width, box.stage.height);
    if (opts.stage !== undefined) {
      throw new IngestError(
        `--stage-box ${box.slot} reads a stage of ${spelled} from the skeleton's bounding box "${box.attachment}" and --stage supplied ` +
          `${spellStage(opts.stage.x, opts.stage.y, opts.stage.width, opts.stage.height)}: two sources for one value. Drop one of the two flags`,
      );
    }
    const doc = opts.documentStage;
    if (doc !== undefined && (doc === null || spellStage(doc.x, doc.y, doc.width, doc.height) !== spelled)) {
      throw new IngestError(
        `--stage-box ${box.slot} reads a stage of ${spelled} from the skeleton's bounding box "${box.attachment}", and the model document ` +
          `beside it states ${doc === null ? 'no stage' : spellStage(doc.x, doc.y, doc.width, doc.height)}: two statements of one stage that ` +
          "disagree, about one build. rigc will not choose between them — A50_STAGE_BOX_IS_THE_STAGE refuses such a build, so one of the files was edited after it",
      );
    }
  }
  // A rigc build's stage is its model document's (issue #907, `IngestOptions.documentStage`) or its stage box's (issue #1168): read in place of the header's box.
  const replaced = box !== null ? box.stage : opts.documentStage;
  const head: JsonObject = replaced === undefined ? source : Object.fromEntries(Object.entries(source).filter(([key]) => !(STAGE_FIELDS as readonly string[]).includes(key)));
  if (replaced) Object.assign(head, replaced);
  // 🚨 Before a line of transcription, because a header the caller contradicted
  // is not a header to start writing a spec from (issue #626).
  if (declaresStage(head) && opts.stage !== undefined) {
    throw new IngestError(
      `the skeleton declares a stage of ${spellStage(head.x, head.y, head.width, head.height)} and --stage supplied ` +
        `${spellStage(opts.stage.x, opts.stage.y, opts.stage.width, opts.stage.height)}: two sources for one value. ` +
        'rigc will not overwrite a box the file states — the file is the record of what was measured, and the flag ' +
        'is for a skeleton that declares none. Drop --stage, or correct `skeleton` in the source if its box is wrong',
    );
  }
  const out: JsonObject = {};
  for (const field of HEADER_FIELDS_FROM_FILE) if (head[field] !== undefined) out[field] = head[field];
  // The stage box is the caller's reading of a slot, never a header key: a Spine header has no such field (issue #1168).
  if (box !== null) out.stageBox = { slot: box.slot, attachment: box.attachment };
  for (const key of Object.keys(head)) {
    if (HEADER_FIELDS_FROM_FILE.includes(key)) continue;
    if (HEADER_REDERIVED.includes(key)) {
      // Two-sided on purpose: the same fact reads as bookkeeping when the two
      // agree and as a warning when they do not, and a reader needs to be told
      // which — a rebuild of a 4.2 export states 4.3, in one field, silently.
      const same = head[key] === SPINE_VERSION;
      report.headerRederived(
        `skeleton.${key}`,
        `the source states ${JSON.stringify(head[key])} and the rig spec has no field for it: a rebuild writes the ` +
          `version of the runtime rigc links, ${SPINE_VERSION}` +
          (same ? ', which is the same string, so nothing moves' : ' — so this field WILL change on the rebuild'),
      );
      continue;
    }
    report.headerBookkeeping(
      `skeleton.${key}`,
      `the editor writes "${key}" and the rig spec has no field for it; it is dropped and nothing reads it back`,
    );
  }
  if (declaresStage(head)) {
    // ⭐ **Inside a declared extent, an omitted origin IS `0`** (issue #620),
    // which is a reading of the format rather than a value invented for a gap:
    // `compile` assembles `header.x = rig.skeleton?.x ?? 0` under this same
    // guard, `diff`'s `stageFacts` reads the omission the same way, and
    // `stageFacts`'s own comment carries the four measurements behind it. So the
    // spec states what the file meant instead of leaving the rebuild to a
    // default in another module — and the half that has to be said out loud is
    // the other one: the rebuilt header SPELLS a field the source omitted
    // (issue #622).
    const omitted = ['x', 'y'].filter((field) => head[field] === undefined);
    if (omitted.length > 0) {
      out.x = head.x ?? 0;
      out.y = head.y ?? 0;
      report.headerOrigin(
        `skeleton.${omitted.join('/')}`,
        `the source declares a ${String(head.width)}x${String(head.height)} stage and omits ` +
          `${omitted.map((field) => `"${field}"`).join(' and ')}; inside a declared extent an omitted origin is 0, ` +
          'which is how `compile` and `diff` read it (#620), so the rig spec states x=' +
          `${String(out.x)}, y=${String(out.y)} rather than leaving the rebuild to a default in another module. ` +
          `⚠️ The rebuilt header WILL spell ${omitted.length > 1 ? 'those fields' : 'that field'}: it carries the ` +
          'setup-pose bounding box `build` computes (#907), whose origin is wherever the art sits',
      );
    }
    return out;
  }
  if (opts.stage === undefined) {
    const stated = STAGE_FIELDS.filter((field) => head[field] !== undefined);
    if (stated.length === 0) {
      // The absence, carried: the pair goes where `RIG_KEYS` orders it, so the
      // spec reads like one a transcriber would have written by hand.
      const carried: JsonObject = {};
      for (const field of HEADER_FIELDS_FROM_FILE) {
        if (field === 'width' || field === 'height') carried[field] = null;
        else if (out[field] !== undefined) carried[field] = out[field];
      }
      return carried;
    }
    const unstated = STAGE_FIELDS.filter((field) => head[field] === undefined);
    report.partialStage(
      'skeleton.width/height',
      `the skeleton states ${stated.map((field) => `"${field}"`).join(', ')} and no ` +
        `${unstated.map((field) => `"${field}"`).join(', ')}, so it declares no stage — a width and a height are ` +
        'what declare one — and it is not the absence either. A rig spec holds a stage as four fields or none, so ' +
        'the rebuild cannot carry what this header states. Give --stage x,y,w,h if the box is known — the value is ' +
        'the caller\'s, not derived: posing the rig would give the ANIMATED extent, which is a different number from ' +
        'the setup box — or take the stray field(s) out of the source, and the absence is then carried as it stands',
    );
    return out;
  }
  Object.assign(out, opts.stage);
  report.suppliedStage(
    'skeleton.width/height',
    `the skeleton declares no stage and the caller supplied ${opts.stage.x},${opts.stage.y},${opts.stage.width},` +
      `${opts.stage.height}. Nothing measured it against the art: \`A14\` and \`A19\` measure the art against it ` +
      'and `diff` reports it, so a wrong box is green everywhere. Without --stage the absence is carried instead, ' +
      'and the rebuild declares no stage either',
  );
  return out;
}
