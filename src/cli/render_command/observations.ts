import type { Plate } from '../../../tools/plate.ts';
import { AngleRangeError, type AngleRangeReading, angleRangesOf, type BonePair } from '../../anglerange.ts';
import { extremesOf, extremesPlate, extremesRefusal } from '../../extremes.ts';
import { foldsFileOf, foldsOf } from '../../folds.ts';
import { OverlapError, overlapPlate, overlapsFileOf, overlapsOf, plateParticipants } from '../../overlaps.ts';
import { type PassPair, passThroughFileOf, passThroughOf, PassThroughError } from '../../passthrough.ts';
import { type Candidate, type Frame, geometryFileOf, geometryText, type PoseOptions, type Poser, sampleSetupPose, SETUP_POSE_DIR, type SkeletonFacts, type Viewport } from '../../render_shared.ts';
import { seamFileOf, SeamError, seamsOf, setupCellReader } from '../../seam.ts';
import type { readEnvironmentFlag } from '../render_options.ts';
import type { readSeamFlag } from '../render_limits.ts';
import { UsageError } from '../shared.ts';
import type { sampleLoopSeams } from './loop-seam.ts';

export interface ObservationOptions {
  extremes: boolean;
  geometry: boolean;
  folds: boolean;
  passPairs: PassPair[] | undefined;
  seamPairs: ReturnType<typeof readSeamFlag>;
  seamCells: boolean;
  anglePairs: BonePair[] | undefined;
  overlaps: boolean;
}

/** Finish the optional readings before the command opens its output directory. */
export function readObservations({
  poser, sampled, facts, fps, pose, pages, viewport, skin, environment, preroll, physicsMode, seamSamples, observations,
}: {
  poser: Poser;
  sampled: Map<string, Frame[]>;
  facts: SkeletonFacts;
  fps: number;
  pose: PoseOptions | undefined;
  pages: Candidate['pages'];
  viewport: Viewport;
  skin: string | undefined;
  environment: ReturnType<typeof readEnvironmentFlag>;
  preroll: number | undefined;
  physicsMode: 'off' | undefined;
  seamSamples: ReturnType<typeof sampleLoopSeams>;
  observations: ObservationOptions;
}) {
  const { extremes, geometry, folds, passPairs, seamPairs, seamCells, anglePairs, overlaps } = observations;
  const extremeReadings = new Map<string, { reading: ReturnType<typeof extremesOf>; plate: Plate | null }>();
  if (extremes) {
    // Setup is an optional observation too: a failed extra read cannot turn a drawable set into a gate failure.
    let setup: Frame | undefined;
    let setupFailure: string | undefined;
    for (const [name, frames] of sampled) {
      let reading: ReturnType<typeof extremesOf> | undefined;
      try {
        reading = extremesOf(name === SETUP_POSE_DIR && facts.animations.length === 0 ? null : name, fps, frames, pose);
        let plate: Plate | null = null;
        if (reading.geometryPair !== null) {
          if (setupFailure !== undefined) throw new Error(setupFailure);
          if (setup === undefined) {
            try {
              setup = sampleSetupPose(poser, pose)[0];
              if (setup === undefined) throw new Error('setup pose sample is absent');
            } catch (err) {
              setupFailure = `setup pose observation failed: ${err instanceof Error ? err.message : String(err)}`;
              throw new Error(setupFailure);
            }
          }
          plate = extremesPlate(reading, setup, frames, pages, viewport);
        }
        extremeReadings.set(name, { reading, plate });
      } catch (err) {
        const refused = extremesRefusal(name === SETUP_POSE_DIR && facts.animations.length === 0 ? null : name, fps, frames, err instanceof Error ? err.message : String(err), reading);
        extremeReadings.set(name, { reading: refused, plate: null });
      }
    }
  }
  // Every file's text before the first write, so a refused number leaves the
  // output directory as it was rather than half of a frame set behind it.
  const geometryTexts = new Map<string, string>();
  if (geometry) {
    for (const [name, frames] of sampled) {
      const animation = name === SETUP_POSE_DIR && facts.animations.length === 0 ? null : name;
      geometryTexts.set(name, geometryText(geometryFileOf(poser, animation, fps, frames, viewport, skin, environment?.steps, preroll ?? seamSamples.get(name)?.selectedPreroll, physicsMode)));
    }
  }
  // The fold reading, off the very attachments the frames were drawn from, against the rest table the geometry
  // export writes — one per set, every mesh any of its frames shows.
  const foldReadings = new Map<string, ReturnType<typeof foldsFileOf>>();
  if (folds) {
    for (const [name, frames] of sampled) {
      const animation = name === SETUP_POSE_DIR && facts.animations.length === 0 ? null : name;
      const shown = frames.map((frame) => frame.attachments ?? []);
      const read = frames.map((frame) => ({ index: frame.index, time: frame.time, attachments: frame.attachments ?? [] }));
      foldReadings.set(name, foldsFileOf(animation, fps, skin, foldsOf(poser.rest(skin, shown), read)));
    }
  }
  // The pass-through reading, off the very pieces the frames are drawn from, in their draw order — one per set, every
  // pair the flag names. A pair whose slot draws on no frame of any set drawn is refused rather than read as 0.
  const passReadings = new Map<string, ReturnType<typeof passThroughFileOf>>();
  if (passPairs !== undefined) {
    const draws = new Set<string>();
    for (const frames of sampled.values()) for (const frame of frames) for (const piece of frame.pieces) draws.add(piece.slot);
    for (const pair of passPairs) {
      for (const slot of [pair.cloth, pair.leg]) {
        if (!draws.has(slot)) {
          throw new UsageError(
            `--pass-through: slot ${JSON.stringify(slot)} draws on no frame of [${[...sampled.keys()].join(', ')}]${skin === undefined ? '' : ` under skin ${JSON.stringify(skin)}`} ` +
              '— it shows no region or mesh there, so it has no drawn outline to read',
          );
        }
      }
    }
    for (const [name, frames] of sampled) {
      const animation = name === SETUP_POSE_DIR && facts.animations.length === 0 ? null : name;
      const shown = frames.map((frame) => frame.attachments ?? []);
      const read = frames.map((frame) => ({ index: frame.index, time: frame.time, pieces: frame.pieces, attachments: frame.attachments ?? [] }));
      try {
        passReadings.set(name, passThroughFileOf(animation, fps, skin, passThroughOf(passPairs, poser.rest(skin, shown), read, pages)));
      } catch (err) {
        if (err instanceof PassThroughError) throw new UsageError(`--pass-through, ${JSON.stringify(name)}: ${err.message}`);
        throw err;
      }
    }
  }
  // The seam reading, off the very pieces the frames are drawn from — one per set, every pair the flag names. A pair
  // whose slot draws on no frame of any set drawn is refused, as --pass-through refuses it, rather than read as a SKIP.
  const seamReadings = new Map<string, ReturnType<typeof seamFileOf>>();
  if (seamPairs !== undefined) {
    const cells = seamCells ? setupCellReader(() => sampleSetupPose(poser, { skin })[0].pieces, pages) : undefined;
    const draws = new Set<string>();
    for (const frames of sampled.values()) for (const frame of frames) for (const piece of frame.pieces) draws.add(piece.slot);
    for (const pair of seamPairs) {
      for (const slot of [pair.a, pair.b]) {
        if (!draws.has(slot)) {
          throw new UsageError(
            `--seam: slot ${JSON.stringify(slot)} draws on no frame of [${[...sampled.keys()].join(', ')}]${skin === undefined ? '' : ` under skin ${JSON.stringify(skin)}`} ` +
              '— it shows no region or mesh there, so it has no drawing to read a seam of',
          );
        }
      }
    }
    for (const [name, frames] of sampled) {
      const animation = name === SETUP_POSE_DIR && facts.animations.length === 0 ? null : name;
      const shown = frames.map((frame) => frame.attachments ?? []);
      const read = frames.map((frame) => ({ index: frame.index, time: frame.time, pieces: frame.pieces, attachments: frame.attachments ?? [] }));
      try {
        seamReadings.set(name, seamFileOf(animation, fps, skin, seamsOf(seamPairs, poser.rest(skin, shown), read, pages, {}, { cells })));
      } catch (err) {
        if (err instanceof SeamError) throw new UsageError(`--seam, ${JSON.stringify(name)}: ${err.message}`);
        throw err;
      }
    }
  }
  // The angle reading, off the very bones the frames were posed with — one per set, every pair the flag names.
  const angleReadings = new Map<string, AngleRangeReading[]>();
  if (anglePairs !== undefined) {
    for (const [name, frames] of sampled) {
      const read = frames.map((frame) => ({ index: frame.index, time: frame.time, bones: frame.bones ?? [] }));
      try {
        angleReadings.set(name, angleRangesOf(anglePairs, read, JSON.stringify(name)));
      } catch (err) {
        if (err instanceof AngleRangeError) throw new UsageError(err.message);
        throw err;
      }
    }
  }
  // The overlap reading, off the very pieces the frames are drawn from, in their draw order, on the frames' own
  // viewport — one per set — and its outline plates, drawn here so a refusal leaves nothing written.
  const overlapReadings = new Map<string, { file: ReturnType<typeof overlapsFileOf>; plates: Map<number, Plate> }>();
  if (overlaps) {
    for (const [name, frames] of sampled) {
      const animation = name === SETUP_POSE_DIR && facts.animations.length === 0 ? null : name;
      try {
        const reading = overlapsOf(frames, pages, viewport);
        const participants = plateParticipants(reading.pairs);
        const plates = new Map<number, Plate>();
        for (const index of reading.plated.keys()) {
          const plate = overlapPlate(reading, index, participants, viewport);
          if (plate !== null) plates.set(index, plate);
        }
        overlapReadings.set(name, { file: overlapsFileOf(animation, fps, skin, reading), plates });
      } catch (err) {
        if (err instanceof OverlapError) throw new UsageError(`--overlaps, ${JSON.stringify(name)}: ${err.message}`);
        throw err;
      }
    }
  }
  return { extremeReadings, geometryTexts, foldReadings, passReadings, seamReadings, angleReadings, overlapReadings };
}
