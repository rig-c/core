import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import type { IngestStage } from '../../ingest.ts';
import { MODEL_DOCUMENT_FILE, MODEL_DOCUMENT_SPEC, spineFileSha256 } from '../../model.ts';
import { UsageError } from '../args.ts';
import { parseJsonNamed } from '../cut_inputs.ts';

/**
 * A skeleton a command was pointed at, as text — refused like every other JSON
 * file on the command line (`parseJsonNamed`) when it is not JSON (issue
 * #1042). `render`, `check`, `bench` and `bonedist` hand the text to a loader
 * that parses it again, and on a file that is not JSON that parse surfaced as
 * the runtime's `SyntaxError` and a stack, where `diff`, `preview`, `vote` and
 * `ingest` already said `cannot read <path>`.
 */
export function readSkeletonText(path: string): string {
  const text = readFileSync(path, 'utf8');
  parseJsonNamed(text, path);
  return text;
}

/**
 * What a path names as a build — the one statement of it every command that
 * takes a build resolves through (issue #1046): the Spine skeleton, the atlas
 * and the model document, each with whether it is there.
 *
 * ⭐ A build is a directory holding `skeleton.json` and `skeleton.atlas`, and
 * `skeleton.model.json` beside them when rigc wrote it — or a `.json`
 * skeleton named directly, a foreign export's. A directory holding no
 * `skeleton.json`, or a path with nothing at it, is refused here, `nothing at
 * <path>`, for every command alike: before this, `validate` read the missing
 * file unguarded and died on an ENOENT and a stack (#1046), and `diff` on a
 * directory on an EISDIR. What a command then needs beyond the skeleton is the
 * command's to say — `spinePairOf` for the atlas, `resolveDrawable` for a
 * rigc build drawn without one.
 *
 * Two shapes of target, because rigc's own output and a foreign export are
 * named differently and both have to be gateable. rigc writes
 * `skeleton.json` + `skeleton.atlas` into a directory. Everybody else writes
 * whatever the editor called the project, and the official examples are not
 * even consistent with themselves — `7-anticipation/export/` holds
 * `sack-pro.json`, `spineboy/export/` holds two skeletons and two atlases.
 *
 * ⚠️ When more than one atlas sits beside a named skeleton, the atlas is not
 * chosen: guessing by name would be wrong on the corpus that motivated it —
 * `spineboy-ess` shares a longer prefix with `spineboy-run.atlas` than with
 * the `spineboy.atlas` it actually uses, so the plausible heuristic picks the
 * wrong file and every attachment then resolves against the wrong pixels —
 * silently, which is the exact failure mode this tool exists to remove. The
 * refusal is the atlas's (`atlasRefusal`), said by a command that reads one;
 * `diff`, which reads the skeleton alone, is not refused for it.
 */
export interface BuildFiles {
  /** The Spine skeleton — `skeleton.json` in a directory, or the `.json` named — and there, or `resolveBuild` refuses. */
  skeletonPath: string;
  /** The atlas: `--atlas`, else `skeleton.atlas` in a directory, else the one `.atlas` beside a named `.json` (or `skeleton.atlas` there, when there is none). */
  atlasPath: string;
  /** `there` — a file at `atlasPath`; `absent` — none; `ambiguous` — several beside a named `.json` and no `--atlas`. */
  atlas: 'there' | 'absent' | 'ambiguous';
  /** What a command that reads the atlas says where `atlas` is not `there`. */
  atlasRefusal: string;
  /** `skeleton.model.json` beside the skeleton, or `null` where there is none (a Spine export). */
  modelPath: string | null;
}

export function resolveBuild(target: string, atlasFlag: string | undefined): BuildFiles {
  const abs = resolve(target);
  if (!existsSync(abs)) throw new UsageError(`nothing at ${/[\r\n]/.test(abs) ? JSON.stringify(abs) : abs}`);
  let skeletonPath: string;
  let atlasPath: string;
  let atlas: BuildFiles['atlas'];
  let atlasRefusal: string;
  if (statSync(abs).isDirectory()) {
    skeletonPath = join(abs, 'skeleton.json');
    atlasPath = atlasFlag ? resolve(atlasFlag) : join(abs, 'skeleton.atlas');
    atlas = existsSync(atlasPath) ? 'there' : 'absent';
    atlasRefusal = `nothing at ${atlasPath}`;
  } else {
    if (!abs.endsWith('.json')) throw new UsageError(`${abs} is neither a directory nor a .json skeleton`);
    skeletonPath = abs;
    if (atlasFlag) {
      atlasPath = resolve(atlasFlag);
      atlas = existsSync(atlasPath) ? 'there' : 'absent';
      atlasRefusal = `nothing at ${atlasPath}`;
    } else {
      const dir = dirname(abs);
      const atlases = readdirSync(dir)
        .filter((f) => f.endsWith('.atlas'))
        .sort();
      atlasPath = join(dir, atlases.length === 1 ? atlases[0] : 'skeleton.atlas');
      atlas = atlases.length === 1 ? 'there' : atlases.length === 0 ? 'absent' : 'ambiguous';
      atlasRefusal =
        atlases.length === 0
          ? `no .atlas beside ${abs}; name one with --atlas <path>`
          : `${atlases.length} atlases beside ${abs} (${atlases.join(', ')}); name the right one with --atlas <path> ` +
            '— guessing by filename is how an attachment quietly resolves against the wrong page';
    }
  }
  if (!existsSync(skeletonPath)) throw new UsageError(`nothing at ${skeletonPath}`);
  const model = join(dirname(skeletonPath), MODEL_DOCUMENT_FILE);
  return { skeletonPath, atlasPath, atlas, atlasRefusal, modelPath: existsSync(model) ? model : null };
}

/**
 * The build's Spine pair, for a command that reads both files — the round
 * trip (`validate`, `bench`), `bonedist`, `preview`, `vote` — refused naming
 * the atlas where it is not there (`atlasRefusal`); the skeleton is
 * `resolveBuild`'s.
 */
export function spinePairOf(build: BuildFiles): { skeletonPath: string; atlasPath: string; atlasDir: string } {
  if (build.atlas !== 'there') throw new UsageError(build.atlasRefusal);
  return { skeletonPath: build.skeletonPath, atlasPath: build.atlasPath, atlasDir: dirname(build.atlasPath) };
}

export function writeJson(target: string, body: unknown): void {
  const out = resolve(target);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, `${JSON.stringify(body, null, 2)}\n`);
  console.log(`rigc: wrote ${out}`);
}

// ---------------------------------------------------------------------------
// seeing the result — render and preview
// ---------------------------------------------------------------------------
//
// ⭐ Why two commands exist for one question. `validate` says the artifact is
// valid, `check` says how close it is to reference frames — and a first user has
// neither a reference nor any way to look at what they built. A rig whose head
// sits visibly off its torso passes the gate, loads in `spine-core` and steps
// cleanly, because the offsets are the ones the spec asked for. The only remedy
// is looking (issue #216).
//
// `render` looks with OUR rasteriser: PNGs on disk, no browser, no network, and
// the same frame geometry `check` compares against — so its output is a frame set
// like any other, sidecar included. `preview` looks with ESOTERIC'S, in one HTML
// file, which is the stronger statement of the two: a rig that plays there has
// been played by the reference implementation rather than by ours (issue #151).
//
// Both take a COMPILED artifact rather than a rig and motion spec. That is what
// `check`, `bench` and `validate` all take, it is what `build --out` leaves
// behind, and it keeps `--out` meaning one thing per command instead of naming
// the build directory on the way in and the pictures on the way out.

/** `--candidate`, the one build `preview`, `bench` and `bonedist` read the Spine pair of (`spinePairOf`). */
export function resolveViewable(flags: Record<string, string>): {
  skeletonPath: string;
  atlasPath: string;
  atlasDir: string;
} {
  if (flags.candidate === undefined) {
    throw new UsageError('needs --candidate <dir | skeleton.json> — the directory `build --out` wrote');
  }
  return spinePairOf(resolveBuild(flags.candidate, flags.atlas));
}

/** What `render` and `check` say where a rigc build's atlas is not there (issue #1020). */
export const ATLAS_ABSENT = 'a build the core poses from a rigc-compiled/2 or /3 document needs none';

/**
 * The candidate `render` and `check` draw, with its atlas text — or `null`
 * where the atlas file is not there and need not be (issue #1020).
 *
 * ⭐ A rigc build is drawn by the core from its `skeleton.model.json`, and a
 * `rigc-compiled/2` document states where each region sits on its page, so
 * the build's `skeleton.atlas` is not needed to draw it. Its absence is let
 * through here only where it can be that case — no `--atlas` named, a model
 * document beside the skeleton, and no atlas beside it at all — and the poser
 * choice decides the rest: anything that is read through an atlas after all
 * (a `rigc-compiled/1` document, a build the core refuses) is refused there
 * naming the file and why (`CandidateAtlasError`). An atlas that IS there is
 * read, as it always was: the core holds it to the document's `pages` and
 * draws through spine-core, saying why, when it is not the one the build
 * wrote (#1016), and `check` reads its `scale:` lines for the texture note.
 * Everywhere else this is `resolveViewable`'s refusal, word for word — both
 * read the build off `resolveBuild` (issue #1046).
 */
export function resolveDrawable(target: string, atlasFlag: string | undefined): { skeletonPath: string; atlasPath: string; atlasText: string | null } {
  const build = resolveBuild(target, atlasFlag);
  const { skeletonPath, atlasPath } = build;
  if (atlasFlag === undefined && build.atlas === 'absent') {
    if (build.modelPath !== null) {
      return { skeletonPath, atlasPath, atlasText: null };
    }
  }
  if (build.atlas !== 'there') throw new UsageError(build.atlasRefusal);
  return { skeletonPath, atlasPath, atlasText: readFileSync(atlasPath, 'utf8') };
}

/**
 * What `render` and `preview` say of their framing on a skeleton that declares
 * no stage (issue #714).
 *
 * ⚠️ **Neither frames to a stage on ANY skeleton**, so this is not a fallback
 * being announced: `framingViewport` is the union of every animation's posed
 * bounds, and the Spine Web Player's `calculateAnimationViewport` samples the
 * playing animation's bounds whenever its config states no viewport box, which
 * `buildPreview` never does. The line is printed only where a stage is absent
 * because that is the one case where a reader can ask *what box stood in for
 * it* — and the answer has to be "none", said, rather than a rectangle that looks
 * like a default. On a staged skeleton the output is the bytes it always was.
 */
export const STAGELESS_FRAMING = {
  render:
    'framing  the posed extent of every animation, padded — this skeleton declares no stage, and nothing stands ' +
    'in for one: render frames to the posed extent whether or not a stage is declared',
  preview:
    "framing  the Spine Web Player's own: the posed extent of the animation it plays — this skeleton declares no " +
    'stage, and nothing stands in for one: the player frames that way whether or not a stage is declared',
} as const;

/**
 * The model document `build` wrote beside a skeleton, when the one beside it
 * is that build's: a `skeleton.model.json` in the skeleton's directory whose
 * `spine.sha256` is the digest of exactly this skeleton text (the digest the
 * core poser checks before it poses a build, issue #968). Since issue #907 a
 * rigc build's header carries the setup-pose bounding box and its stage is the
 * document's, so a gate run over a directory reads A14's and A19's stage from
 * this document, as `build`'s own gate did, and `ingest` reads the rebuild's
 * stage from it (`documentStageBeside`); a skeleton with no such document
 * beside it — an export, or a document of another skeleton — is read off its
 * header, as before.
 */
export function modelTextBeside(skeletonPath: string, skeletonText: string): string | undefined {
  const path = join(dirname(skeletonPath), MODEL_DOCUMENT_FILE);
  if (!existsSync(path)) return undefined;
  const text = readFileSync(path, 'utf8');
  let digest: unknown;
  try {
    const doc: unknown = JSON.parse(text);
    digest = typeof doc === 'object' && doc !== null ? (doc as { spine?: { sha256?: unknown } }).spine?.sha256 : undefined;
  } catch {
    return undefined;
  }
  return digest === spineFileSha256(skeletonText) ? text : undefined;
}

/**
 * The stage a rigc build's model document states, for `ingest` (issue #907):
 * the `rigc-compiled/3` document beside the skeleton whose digest is that
 * skeleton's (`modelTextBeside`) — its `stage`, four numbers or `null` for a
 * rig that declared none. `undefined` — read the header, as before — for an
 * export or a bare file (no document), a document of another skeleton, a
 * `/2` or `/1` document (written when the header still was the stage), or a
 * `stage` that is not one of those two shapes.
 *
 * ⭐ Why `ingest` needs it: since #907 a rigc build's header carries the
 * setup-pose bounding box, and the stage is only in the document. Reading the
 * header as the stage would rebuild a rig whose stage is its own bounding box
 * — gallery/nod's 640x700 stage came back 640x725 — so `A14` and `A19` on the
 * rebuild would measure against a box the author never stated.
 */
export function documentStageBeside(skeletonPath: string, skeletonText: string): IngestStage | null | undefined {
  const text = modelTextBeside(skeletonPath, skeletonText);
  if (text === undefined) return undefined;
  const doc = JSON.parse(text) as { spec?: unknown; stage?: unknown };
  if (doc.spec !== MODEL_DOCUMENT_SPEC || !('stage' in doc)) return undefined;
  const stage = doc.stage;
  if (stage === null) return null;
  if (typeof stage !== 'object') return undefined;
  const { x, y, width, height } = stage as Record<string, unknown>;
  return typeof x === 'number' && typeof y === 'number' && typeof width === 'number' && typeof height === 'number' ? { x, y, width, height } : undefined;
}
