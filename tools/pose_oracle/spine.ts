import {
  AtlasAttachmentLoader,
  IkConstraintData,
  MixFrom,
  PathAttachment,
  PathConstraintData,
  Physics,
  PhysicsConstraintData,
  PositionMode,
  RotateMode,
  ScaleYMode,
  Skeleton,
  type SkeletonData,
  SkeletonJson,
  Skin,
  SliderData,
  SpacingMode,
  TextureAtlas,
  TransformConstraintData,
  Vector2,
} from '@esotericsoftware/spine-core';
import {
  ORACLE_SPEC,
  ORACLE_RAW_SPEC,
  ORACLE_DUMPER,
  OracleInputError,
  type OraclePose,
  type OracleSample,
  type OracleAnimation,
  type OracleOptions,
  type OraclePhysicsRow,
  type OraclePathRow,
  type OraclePathAttachmentRow,
  type OracleDump,
} from './document.ts';
import { ORACLE_NO_SKIN, sampleTime, checkSampling, roundOf } from './sampling.ts';
import { readPose, firedBetween } from './spine-pose.ts';

/** Parse a skeleton through spine-core, or refuse naming the file and what the runtime said. */
export function loadOracleData(skeletonText: string, atlasText: string, where: string): SkeletonData {
  let json: unknown;
  try {
    json = JSON.parse(skeletonText);
  } catch (err) {
    throw new OracleInputError(`${where}: not JSON — ${(err as Error).message}`);
  }
  try {
    const atlas = new TextureAtlas(atlasText);
    return new SkeletonJson(new AtlasAttachmentLoader(atlas)).readSkeletonData(json);
  } catch (err) {
    throw new OracleInputError(`${where}: spine-core did not load it — ${(err as Error).message}`);
  }
}

/**
 * The setup-pose bounding box as spine-core returns it (issue #907): a fresh
 * `Skeleton` — no skin set — posed by `updateWorldTransform(Physics.none)`
 * and bounded by `getBounds(offset, size, temp)`, called without a clipper,
 * in full doubles: `[x, y, width, height]`, or `null` where it returned an
 * infinite offset (nothing drawn). The reading `src/core/raw.ts`'s
 * `setupBounds` is held to at tolerance 0 by `tools/core_gate.ts`'s bounds
 * rows.
 */
export function spineSetupBounds(data: SkeletonData): [number, number, number, number] | null {
  const skeleton = new Skeleton(data);
  skeleton.updateWorldTransform(Physics.none);
  const offset = new Vector2();
  const size = new Vector2();
  skeleton.getBounds(offset, size, []);
  if (!Number.isFinite(offset.x) || !Number.isFinite(offset.y)) return null;
  return [offset.x, offset.y, size.x, size.y];
}

export function constraintType(c: unknown, name: string): string {
  if (c instanceof IkConstraintData) return 'ik';
  if (c instanceof TransformConstraintData) return 'transform';
  if (c instanceof PathConstraintData) return 'path';
  if (c instanceof PhysicsConstraintData) return 'physics';
  if (c instanceof SliderData) return 'slider';
  throw new OracleInputError(`constraint "${name}" is none of ik, transform, path, physics, slider — this dumper has no row for it`);
}

/** Pose one skeleton into a `pose-oracle/4` document — see tools/pose_oracle.ts for every field. */
export function dumpSkeleton(data: SkeletonData, options: OracleOptions): OracleDump {
  const r = roundOf(options);
  let skin: Skin | null;
  if (options.skin === ORACLE_NO_SKIN) {
    // Issue #1051: no skin set — `new Skeleton(data)` posed as it comes.
    skin = null;
  } else if (options.skin === 'all') {
    skin = new Skin('__all');
    for (const s of data.skins) skin.addSkin(s);
  } else {
    const found = data.findSkin(options.skin);
    if (!found) {
      throw new OracleInputError(
        `--skin ${JSON.stringify(options.skin)}: no such skin; this skeleton declares [${data.skins.map((s) => s.name).join(', ') || 'none'}] (or pass all)`,
      );
    }
    skin = found;
  }
  checkSampling(options);
  const fresh = (): Skeleton => {
    const s = new Skeleton(data);
    if (skin !== null) s.setSkin(skin);
    return s;
  };

  const constraints: Array<[string, string]> = data.constraints.map((c) => [constraintType(c, c.name), c.name]);
  const physics: OraclePhysicsRow[] = [];
  const paths: OraclePathRow[] = [];
  for (const c of data.constraints) {
    if (c instanceof PhysicsConstraintData) {
      const s = c.setupPose;
      physics.push({
        name: c.name,
        bone: c.bone.name,
        x: r(c.x),
        y: r(c.y),
        rotate: r(c.rotate),
        scaleX: r(c.scaleX),
        shearX: r(c.shearX),
        limit: r(c.limit),
        step: r(c.step),
        inertia: r(s.inertia),
        strength: r(s.strength),
        damping: r(s.damping),
        massInverse: r(s.massInverse),
        wind: r(s.wind),
        gravity: r(s.gravity),
        mix: r(s.mix),
        inertiaGlobal: c.inertiaGlobal,
        strengthGlobal: c.strengthGlobal,
        dampingGlobal: c.dampingGlobal,
        massGlobal: c.massGlobal,
        windGlobal: c.windGlobal,
        gravityGlobal: c.gravityGlobal,
        mixGlobal: c.mixGlobal,
        skinRequired: c.skinRequired,
        scaleYMode: ScaleYMode[c.scaleYMode] ?? String(c.scaleYMode),
      });
    } else if (c instanceof PathConstraintData) {
      const s = c.setupPose;
      paths.push({
        name: c.name,
        slot: c.slot.name,
        bones: c.bones.map((b) => b.name),
        positionMode: PositionMode[c.positionMode] ?? String(c.positionMode),
        spacingMode: SpacingMode[c.spacingMode] ?? String(c.spacingMode),
        rotateMode: RotateMode[c.rotateMode] ?? String(c.rotateMode),
        offsetRotation: r(c.offsetRotation),
        position: r(s.position),
        spacing: r(s.spacing),
        mixRotate: r(s.mixRotate),
        mixX: r(s.mixX),
        mixY: r(s.mixY),
      });
    }
  }
  const pathAttachments: OraclePathAttachmentRow[] = [];
  for (const sk of data.skins) {
    for (const e of sk.getAttachments()) {
      const a = e.attachment;
      if (!(a instanceof PathAttachment)) continue;
      pathAttachments.push({
        skin: sk.name,
        slot: data.slots[e.slotIndex].name,
        placeholder: e.placeholder,
        closed: a.closed,
        constantSpeed: a.constantSpeed,
        lengths: a.lengths.map(r),
      });
    }
  }

  const n = options.samples;
  const animations: OracleAnimation[] = [];
  let setup: OraclePose;
  if (options.physics === 'none') {
    let skeleton = fresh();
    skeleton.setupPose();
    skeleton.updateWorldTransform(Physics.none);
    setup = readPose(skeleton, r);
    for (const anim of data.animations) {
      const samples: OracleSample[] = [];
      let last = -1;
      for (let i = 0; i < n; i++) {
        const t = sampleTime(options.phase, anim.duration, i, n);
        // #979: the fresh reading poses each sample on a skeleton no earlier pass has touched.
        if (options.fresh === true) skeleton = fresh();
        skeleton.setupPose();
        anim.apply(skeleton, 0, t, false, null, 1, MixFrom.setup, false, false, false);
        skeleton.updateWorldTransform(Physics.none);
        const events = firedBetween(skeleton, anim, last, t, r);
        last = t;
        samples.push({ t: r(t), events, ...readPose(skeleton, r) });
      }
      animations.push({ name: anim.name, duration: r(anim.duration), samples });
    }
  } else {
    const dt = options.dt as number;
    const rest = fresh();
    rest.setupPose();
    rest.update(0);
    rest.updateWorldTransform(Physics.reset);
    setup = readPose(rest, r);
    for (const anim of data.animations) {
      const skeleton = fresh();
      // #960: applied from the time it was last applied at (−1 before the first, a fresh track's `animationLast`), as a player applies it, so a physics `reset` key is crossed once.
      let applied = -1;
      const poseAt = (s: number): void => {
        skeleton.setupPose();
        anim.apply(skeleton, applied, s, false, null, 1, MixFrom.setup, false, false, false);
        applied = s;
      };
      poseAt(0);
      skeleton.update(0);
      skeleton.updateWorldTransform(Physics.reset);
      let now = 0;
      const stepTo = (s: number): void => {
        poseAt(s);
        skeleton.update(s - now);
        skeleton.updateWorldTransform(Physics.update);
        now = s;
      };
      const samples: OracleSample[] = [];
      let last = -1;
      for (let i = 0; i < n; i++) {
        const t = sampleTime(options.phase, anim.duration, i, n);
        const from = now;
        for (let k = 1; from + k * dt < t; k++) stepTo(from + k * dt);
        if (t > now) stepTo(t);
        const events = firedBetween(skeleton, anim, last, t, r);
        last = t;
        samples.push({ t: r(t), events, ...readPose(skeleton, r) });
      }
      animations.push({ name: anim.name, duration: r(anim.duration), samples });
    }
  }

  return {
    spec: options.raw === true ? ORACLE_RAW_SPEC : ORACLE_SPEC,
    dumper: ORACLE_DUMPER,
    source: { spine: data.version ?? null, hash: data.hash ?? null },
    options: { phase: options.phase, samples: options.samples, skin: options.skin, physics: options.physics, dt: options.physics === 'step' ? options.dt : null },
    bones: data.bones.map((b) => b.name),
    slots: data.slots.map((s): [string, string] => [s.name, s.boneData.name]),
    skins: data.skins.map((s) => s.name),
    constraints,
    physics,
    paths,
    pathAttachments,
    setup,
    animations,
  };
}
