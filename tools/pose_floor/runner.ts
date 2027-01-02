/**
 * Corpus loading, slot selection, trial execution, and cell aggregation for `tools/pose_floor.ts`.
 */
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { hypot2 } from '../../src/numeric.ts';
import { estimatePose, type PoseTrace } from '../../src/pose.ts';
import {
  BACKGROUND,
  blitPiece,
  fill,
  loadPosable,
  pageFor,
  projector,
  sampleAnimation,
  sampleSetupPose,
  unionBounds,
  viewportOfSize,
  type Piece,
  type Posable,
} from '../../src/render.ts';
import { Plate } from '../plate.ts';
import { alphaBox, retexture, uvRect } from './pixels.ts';
import { residualAtTruth, searchColumns } from './trace.ts';
import {
  FLOOR_EXAMPLE,
  FLOOR_WITHIN_PX,
  type FloorCell,
  type FloorOutcome,
  type FloorTexture,
  type FloorTrial,
  type Scene,
} from './types.ts';

/**
 * The slots a trial is taken from: every drawn slot whose material the rest of
 * the figure leaves at least this share visible.
 */
const MIN_VISIBLE = 0.75;

function corpusPaths(root: string): { skeleton: string; atlas: string; dir: string } {
  const dir = join(root, FLOOR_EXAMPLE, 'export');
  return { skeleton: join(dir, 'spineboy-pro.json'), atlas: join(dir, 'spineboy.atlas'), dir };
}

export function floorCorpusPresent(root: string): boolean {
  const p = corpusPaths(root);
  return existsSync(p.skeleton) && existsSync(p.atlas);
}

export function loadFloorScenes(root: string): { posable: Posable; scenes: Scene[] } {
  const p = corpusPaths(root);
  const posable = loadPosable(p.skeleton, p.atlas, p.dir);
  const setup = sampleSetupPose(posable.data)[0];
  const walk = sampleAnimation(posable.data, 'walk', 30);
  const mid = walk[Math.floor(walk.length / 3)];
  return {
    posable,
    scenes: [
      { name: 'setup', pieces: setup.pieces },
      { name: 'walk@1/3', pieces: mid.pieces },
    ],
  };
}

/** The slots of one scene a trial may be taken from, in draw order. */
export function floorSlots(posable: Posable, scene: Scene): string[] {
  if (scene.pieces.length === 0) return [];
  const bounds = unionBounds([[{ index: 0, time: 0, pieces: scene.pieces }]]);
  const scale = 1;
  const pad = 4;
  const w = Math.ceil((bounds.maxX - bounds.minX) * scale) + pad * 2;
  const h = Math.ceil((bounds.maxY - bounds.minY) * scale) + pad * 2;
  const viewport = viewportOfSize(bounds.minX - pad, bounds.minY - pad, w / scale, h / scale, scale, w, h);
  const project = projector(viewport);
  const out: string[] = [];
  scene.pieces.forEach((piece, index) => {
    const alone = new Plate(w, h);
    blitPiece(alone, pageFor(posable.pages, piece), piece, project);
    const over = new Plate(w, h);
    for (const later of scene.pieces.slice(index + 1)) blitPiece(over, pageFor(posable.pages, later), later, project);
    let own = 0;
    let seen = 0;
    for (let i = 3; i < alone.data.length; i += 4) {
      const a = alone.data[i] / 255;
      own += a;
      seen += a * (1 - over.data[i] / 255);
    }
    const box = alphaBox(alone);
    if (own > 0 && box !== null && Math.max(box.w, box.h) >= 16 && seen / own >= MIN_VISIBLE) out.push(piece.slot);
  });
  return out;
}

/**
 * One trial: `slot` of `scene` at `size` frame pixels and `texture`, placed by
 * `pose`, scored against the crop's own offset.
 */
export function floorTrial(
  posable: Posable,
  scene: Scene,
  slot: string,
  size: number,
  texture: FloorTexture,
  workDir: string,
  trace?: PoseTrace,
): FloorTrial {
  if (!Number.isFinite(size) || size <= 0) throw new Error(`pose_floor: invalid size ${size}; expected a finite positive number`);
  const index = scene.pieces.findIndex((p) => p.slot === slot);
  if (index < 0) throw new Error(`internal: scene ${scene.name} draws no slot "${slot}"`);
  const target = scene.pieces[index];
  const basePage = pageFor(posable.pages, target);
  const page = retexture(basePage, uvRect(target, basePage), texture);
  const pageOf = (piece: Piece, i: number): Plate => (i === index ? page : pageFor(posable.pages, piece));

  // The slot's own material span at unit scale, so the viewport can be chosen
  // to put it at `size` frame pixels.
  const bounds = unionBounds([[{ index: 0, time: 0, pieces: scene.pieces }]]);
  const unit = (scale: number, pad: number): { w: number; h: number; project: (x: number, y: number) => [number, number] } => {
    const w = Math.ceil((bounds.maxX - bounds.minX) * scale) + pad * 2;
    const h = Math.ceil((bounds.maxY - bounds.minY) * scale) + pad * 2;
    const viewport = viewportOfSize(bounds.minX - pad / scale, bounds.minY - pad / scale, w / scale, h / scale, scale, w, h);
    return { w, h, project: projector(viewport) };
  };
  const probe = unit(1, 4);
  const probePlate = new Plate(probe.w, probe.h);
  blitPiece(probePlate, page, target, probe.project);
  const probeBox = alphaBox(probePlate);
  if (probeBox === null) throw new Error(`internal: slot "${slot}" draws nothing`);
  const scale = size / Math.max(probeBox.w, probeBox.h);

  const view = unit(scale, 12);
  const frame = new Plate(view.w, view.h);
  fill(frame, BACKGROUND);
  scene.pieces.forEach((piece, i) => blitPiece(frame, pageOf(piece, i), piece, view.project));
  const alone = new Plate(view.w, view.h);
  blitPiece(alone, page, target, view.project);
  const box = alphaBox(alone);
  if (box === null) throw new Error(`internal: slot "${slot}" draws nothing at scale ${scale}`);
  const part = new Plate(box.w, box.h);
  for (let y = 0; y < box.h; y++) {
    const from = ((box.y + y) * alone.width + box.x) * 4;
    part.data.set(alone.data.subarray(from, from + box.w * 4), y * box.w * 4);
  }
  const truth = { x: box.x + box.w / 2, y: box.y + box.h / 2 };

  const partsDir = join(workDir, 'parts');
  mkdirSync(partsDir, { recursive: true });
  const safeSlot = slot.replace(/[^a-z0-9._-]/gi, '_');
  const partPath = join(partsDir, `${safeSlot}.png`);
  const framePath = join(workDir, 'frame.png');
  part.writePng(partPath);
  frame.writePng(framePath);
  const log: PoseTrace = trace ?? { levels: [], measured: [] };
  log.probe = { x: truth.x, y: truth.y, rotationDeg: 0, scale: 1 };
  const report = estimatePose({
    imagesDir: partsDir,
    framePath,
    parts: [partPath],
    trace: log,
  });
  const got = report.parts[0];
  if (got === undefined) throw new Error(`internal: estimatePose returned no part for slot "${slot}"`);
  const error = got.placement === null ? null : hypot2(got.placement.x - truth.x, got.placement.y - truth.y);
  const outcome: FloorOutcome =
    got.refusal !== null ? 'refused' : got.ambiguous ? 'ambiguous' : error !== null && error <= FLOOR_WITHIN_PX ? 'found' : 'wrong';
  const truthResidual = residualAtTruth(frame, part, box);
  const reported = got.placement === null ? [] : [got.placement, ...got.alternates];
  const missed =
    outcome !== 'found' &&
    got.placement !== null &&
    truthResidual < got.placement.residual &&
    !reported.some((p) => hypot2(p.x - truth.x, p.y - truth.y) <= FLOOR_WITHIN_PX);
  const { search, polish, coarseSeed } = searchColumns(log, truth);
  return { frame: scene.name, slot, size, texture, outcome, error, legibility: got.legibility, truthResidual, missed, search, polish, coarseSeed };
}

export function floorCell(
  posable: Posable,
  scenes: Scene[],
  slots: Map<string, string[]>,
  size: number,
  texture: FloorTexture,
  workDir: string,
): FloorCell {
  const trials: FloorTrial[] = [];
  for (const scene of scenes) {
    for (const slot of slots.get(scene.name) ?? []) {
      const dir = join(workDir, `${scene.name.replace(/[^a-z0-9]/gi, '_')}-${slot.replace(/[^a-z0-9._-]/gi, '_')}-${size}-${texture}`);
      trials.push(floorTrial(posable, scene, slot, size, texture, dir));
      rmSync(dir, { recursive: true, force: true });
    }
  }
  const count = (o: FloorOutcome): number => trials.filter((t) => t.outcome === o).length;
  const searchedCount = trials.filter((t) => t.legibility !== null).length;
  return {
    size,
    texture,
    trials,
    found: count('found'),
    wrong: count('wrong'),
    ambiguous: count('ambiguous'),
    refused: count('refused'),
    missed: trials.filter((t) => t.missed).length,
    meanTexture: searchedCount === 0 ? 0 : trials.reduce((s, t) => s + (t.legibility?.texture ?? 0), 0) / searchedCount,
  };
}
