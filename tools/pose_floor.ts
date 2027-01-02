/**
 * pose_floor — how small and how plain a part can be before `rigc pose` stops
 * placing it, measured on real art with known truth (issue #857).
 *
 *   bun tools/pose_floor.ts [--sizes 24,32,48,64,96,128,192] [--textures native,blur1,blur2,flat]
 *                           [--json out.json] | --from a.json,b.json
 *
 * Implementation lives in acyclic sub-modules under `tools/pose_floor/`.
 */
export {
  FLOOR_DETAIL_LADDER,
  FLOOR_EXAMPLE,
  FLOOR_FAIL_RATE,
  FLOOR_MIN_TRIALS,
  FLOOR_SIZES,
  FLOOR_TEXTURES,
  FLOOR_WITHIN_PX,
  type DerivedFloor,
  type FloorCell,
  type FloorCoarseSeed,
  type FloorLevel,
  type FloorOutcome,
  type FloorPolish,
  type FloorTexture,
  type FloorTrial,
} from './pose_floor/types.ts';
export { floorCell, floorCorpusPresent, floorSlots, floorTrial, loadFloorScenes } from './pose_floor/runner.ts';
export { deriveFloor, detailBands, floorTable, searchLine, trialDetail } from './pose_floor/report.ts';
import { poseFloorMain } from './pose_floor/cli.ts';

if (import.meta.main) poseFloorMain(process.argv.slice(2));
