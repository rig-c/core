import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { runCli } from '../../support/run-cli.ts';
import { type SplitRecord } from '../../../src/meshsplit.ts';
import { MODEL_DOCUMENT_FILE } from '../../../src/model.ts';
import { type Poser, type Frame, sampleSetupPose, PROTOCOL_FPS, sampleAnimation, spinePoser } from '../../../src/render.ts';
import { corePoser } from '../../../src/render_core.ts';
import { loadOracleData } from '../../../tools/pose_oracle.ts';

/** What posing a split build against the original's build reads: every difference, and how much was compared. */
interface SplitPoseReading {
  faults: string[];
  frames: number;
  vertices: number;
  /** Frames on which the original's split slot showed its mesh — the floor under `vertices`. */
  shown: number;
}

/**
 * Pose the original build and the split build on one poser — the setup pose and
 * every animation at the protocol rate and at 60 fps — and hold the split to the
 * original at tolerance 0: every slot the split did not touch draws the same
 * attachment at the same vertices and colour, and each piece's slot shows its
 * piece exactly when the original showed the mesh, with piece vertex `j` at
 * original vertex `record.pieces[p].vertices[j]`, to the bit.
 */
function splitPoseReading(original: Poser, split: Poser, record: SplitRecord, label: string): SplitPoseReading {
  // Every number to its shortest round-trip spelling, −0 apart from 0: two readings agree here exactly when they agree to the bit.
  const bits = (x: unknown): string => JSON.stringify(x, (_k, v: unknown) => (typeof v === 'number' ? (Object.is(v, -0) ? '-0' : String(v)) : v));
  const reading: SplitPoseReading = { faults: [], frames: 0, vertices: 0, shown: 0 };
  const fault = (line: string): void => {
    if (reading.faults.length < 8) reading.faults.push(`${label}: ${line}`);
  };
  const names = (p: Poser): string => p.animations.map((a) => a.name).join(', ');
  if (names(original) !== names(split)) fault(`the split's animations are [${names(split)}], the original's [${names(original)}]`);
  const pieceSlots = new Set(record.pieces.map((p) => p.slot));
  const compare = (a: Frame, b: Frame, at: string): void => {
    reading.frames++;
    const left = new Map((a.attachments ?? []).map((x) => [x.slot, x]));
    const right = new Map((b.attachments ?? []).map((x) => [x.slot, x]));
    for (const [slot, pose] of left) {
      if (slot === record.slot) continue;
      const other = right.get(slot);
      if (other === undefined || other.attachment !== pose.attachment || bits(other.vertices) !== bits(pose.vertices) || bits(other.color) !== bits(pose.color)) {
        fault(`${at}: slot "${slot}" poses differently in the split`);
      }
    }
    for (const slot of right.keys()) if (!left.has(slot) && !pieceSlots.has(slot)) fault(`${at}: the split draws slot "${slot}", which the original does not`);
    const mesh = left.get(record.slot);
    if (mesh !== undefined) reading.shown++;
    for (const piece of record.pieces) {
      const pose = right.get(piece.slot);
      if ((mesh === undefined) !== (pose === undefined)) {
        fault(`${at}: the original ${mesh === undefined ? 'shows nothing' : 'shows the mesh'} in "${record.slot}" and piece slot "${piece.slot}" ${pose === undefined ? 'shows nothing' : 'shows its piece'}`);
        continue;
      }
      if (mesh === undefined || pose === undefined) continue;
      if (pose.attachment !== mesh.attachment || bits(pose.color) !== bits(mesh.color)) fault(`${at}: piece slot "${piece.slot}" shows "${pose.attachment}" coloured ${bits(pose.color)}, the original "${mesh.attachment}" ${bits(mesh.color)}`);
      if (pose.vertices.length !== 2 * piece.vertices.length) fault(`${at}: piece slot "${piece.slot}" poses ${pose.vertices.length / 2} vertices, the record lists ${piece.vertices.length}`);
      piece.vertices.forEach((v, j) => {
        reading.vertices++;
        if (!Object.is(pose.vertices[2 * j], mesh.vertices[2 * v]) || !Object.is(pose.vertices[2 * j + 1], mesh.vertices[2 * v + 1])) {
          fault(`${at}: piece "${piece.slot}" vertex ${j} is at (${pose.vertices[2 * j]}, ${pose.vertices[2 * j + 1]}), original vertex ${v} at (${mesh.vertices[2 * v]}, ${mesh.vertices[2 * v + 1]})`);
        }
      });
    }
  };
  compare(sampleSetupPose(original, { geometry: true })[0], sampleSetupPose(split, { geometry: true })[0], 'the setup pose');
  for (const animation of original.animations) {
    if (!split.animations.some((a) => a.name === animation.name)) continue;
    for (const fps of [PROTOCOL_FPS, 60]) {
      const a = sampleAnimation(original, animation.name, fps, { geometry: true });
      const b = sampleAnimation(split, animation.name, fps, { geometry: true });
      if (a.length !== b.length) fault(`"${animation.name}" at ${fps} fps: ${b.length} frame(s), the original ${a.length}`);
      a.forEach((frame, i) => {
        if (b[i] !== undefined) compare(frame, b[i], `"${animation.name}" frame ${i} at ${fps} fps`);
      });
    }
  }
  return reading;
}

/** Both posers of the build in `out` — the core over the model document, spine-core over the Spine pair. */
function splitPosers(out: string, label: string): { core: Poser; spine: Poser } {
  const modelPath = join(out, MODEL_DOCUMENT_FILE);
  const skeletonPath = join(out, 'skeleton.json');
  const atlasText = readFileSync(join(out, 'skeleton.atlas'), 'utf8');
  return {
    core: corePoser(readFileSync(modelPath, 'utf8'), atlasText, modelPath, { path: skeletonPath, bytes: readFileSync(skeletonPath) }),
    spine: spinePoser(loadOracleData(readFileSync(skeletonPath, 'utf8'), atlasText, label)),
  };
}

/**
 * Bar 1's reading of one proposal: it builds green, and it poses as the original
 * on both posers. Empty when both hold; otherwise what fell, the build's own
 * refusal first. `figures` carries the counts a clean reading is stated over.
 */
export function splitBarFaults(originalOut: string, proposal: { rig: string; motion: string }, out: string, record: SplitRecord, label: string): { faults: string[]; figures: string } {
  const build = runCli(['build', '--rig', proposal.rig, '--motion', proposal.motion, '--out', out]);
  if (build.status !== 0) {
    const said = (build.stdout + build.stderr).split('\n').filter((l) => /FAIL|error/.test(l)).slice(0, 2).join(' | ');
    return { faults: [`${label}: the proposal does not build (exit ${String(build.status)}): ${said.slice(0, 400)}`], figures: '' };
  }
  const original = splitPosers(originalOut, `${label} original`);
  const split = splitPosers(out, `${label} split`);
  const core = splitPoseReading(original.core, split.core, record, `${label}, core`);
  const spine = splitPoseReading(original.spine, split.spine, record, `${label}, spine-core`);
  const faults = [...core.faults, ...spine.faults];
  for (const [name, r] of [['core', core], ['spine-core', spine]] as const) {
    if (r.shown === 0 || r.vertices === 0) faults.push(`${label}, ${name}: the original showed the mesh on ${r.shown} frame(s) and ${r.vertices} vertices were compared — nothing was measured`);
  }
  return { faults, figures: `${core.frames} frame(s) and ${core.vertices} piece vertices per poser` };
}
