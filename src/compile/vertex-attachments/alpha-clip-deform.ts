import type {
  ModelBinding, ModelClippingAttachment, ModelVertexAttachment, SkinTableEntry,
} from '../../model.ts';
import type { Carrier } from '../../meshcarriers.ts';
import type { MotionSpec, MotionDeformTrack } from '../../types.ts';
import { CompileError } from '../../errors.ts';
import type { AttachmentContext } from '../attachment-context.ts';
import { type DeformGeometry, deformGeometryOf } from '../deform-geometry.ts';

/**
 * Carry sampled depths on the clip and require an explicitly matching deform
 * in a compatible frame before allowing a moving source to drive the clip.
 */
export function carryAlphaClipDepthAndCheckDeform(
  out: ModelClippingAttachment,
  source: SkinTableEntry,
  geometry: SkinTableEntry,
  sourceBone: string,
  sourceBindings: ModelBinding[][],
  carriers: readonly Carrier[],
  sourceWhere: string,
  depthKey: string,
  targetIdentity: string,
  label: string,
  ctx: AttachmentContext,
  motion: MotionSpec,
): void {
  // Authored depth turns use setup-world geometry, even for a rigid source.
  // Preserve that frame on the clip's own vertex/influence roster, not the source's.
  const sourceDepth = ctx.depths.get(depthKey);
  const z = sourceDepth === undefined || Array.isArray(sourceDepth) ? sourceDepth : sourceDepth.z;
  let clipDepthGeometry: DeformGeometry | undefined;
  if (z !== undefined) {
    const depths = carriers.map((carrier) =>
      carrier.corners.reduce((sum, vertex, i) => sum + carrier.bary[i] * z[vertex], 0));
    if (sourceDepth !== undefined && !Array.isArray(sourceDepth)) {
      clipDepthGeometry = {
        ...deformGeometryOf(out, label, ctx.transforms, ctx.transforms.get(ctx.anchorBone)!),
        depth: depths,
      };
    }
    ctx.depths.set(targetIdentity,
      clipDepthGeometry === undefined ? depths : { z: depths, geometry: clipDepthGeometry });
  }
  // The helper, not the number of distinct bone names, defines the frame.
  // Duplicate influences on one bone also take the world-space path.
  const frameOf = (attachment: ModelVertexAttachment, unweightedBone: string, depthGeometry: DeformGeometry | undefined,
    key: MotionDeformTrack['keys'][number] | undefined): {
    name: string; geometry: DeformGeometry;
  } => {
    // Match compileDeformTrack's per-key choice, including authored depth:true.
    const geometry = (key?.transform !== undefined && 'depth' in key.transform && key.transform.depth === true
      ? depthGeometry : undefined) ?? deformGeometryOf(attachment, label, ctx.transforms);
    const vertices = attachment.vertices;
    const bone = vertices.weighted ? vertices.bindings[0]?.[0]?.bone : unweightedBone;
    return { name: geometry.influenceBones === null ? `bone:${bone}` : 'world', geometry };
  };
  for (const [animationName, animation] of Object.entries(motion.animations ?? {})) {
    const sourceIdentity = source.kind === 'linkedmesh' && source.timelines ? depthKey : sourceWhere;
    const sourceTrack = animation.deform?.find((track) =>
      `${track.skin ?? 'default'}/${track.slot}/${track.attachment}` === sourceIdentity);
    const clipTrack = animation.deform?.find((track) =>
      `${track.skin ?? 'default'}/${track.slot}/${track.attachment}` === targetIdentity);
    if (!sourceTrack && !clipTrack) continue;
    const sourceDepthGeometry = sourceDepth !== undefined && !Array.isArray(sourceDepth) ? sourceDepth.geometry : undefined;
    const frames = (sourceTrack?.keys.length ? sourceTrack.keys : [undefined]).map((key, index) => ({
      source: geometry.kind === 'mesh' ? frameOf(geometry, sourceBone, sourceDepthGeometry, key) : null,
      clip: frameOf(out, ctx.anchorBone, clipDepthGeometry, clipTrack?.keys[index]),
    }));
    const compatible = frames.every(({ source, clip }) => source !== null && source.geometry.setup !== null &&
      clip.geometry.setup !== null && source.name === clip.name);
    const { source: sourceFrame, clip: clipFrame } = frames.find(({ source, clip }) =>
      source === null || source.geometry.setup === null || clip.geometry.setup === null || source.name !== clip.name) ?? frames[0];
    // With a world-space deform, varying per-vertex influence shares would
    // correlate the deform with moving bone matrices. Constant shares commute
    // with the affine/depth projection; no new deformation transfer is implied.
    const sharesOf = (vertex: ModelBinding[]): string => {
      const shares = new Map<string, number>();
      for (const binding of vertex) {
        shares.set(binding.bone, (shares.get(binding.bone) ?? 0) + binding.weight);
      }
      return JSON.stringify([...shares].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0));
    };
    const constantWorldShares = !frames.some(({ source }) => source?.name === 'world') ||
      sourceBindings.every((vertex) => sharesOf(vertex) === sharesOf(sourceBindings[0]));
    const shared = sourceTrack !== undefined && clipTrack !== undefined &&
      JSON.stringify(sourceTrack.keys) === JSON.stringify(clipTrack.keys);
    const linear = sourceTrack?.keys.every((key) => {
      const transform = key.transform;
      return transform !== undefined && transform.envelope === undefined &&
        (transform.kind === 'affine' || ((transform.kind === 'yaw' || transform.kind === 'pitch') &&
          transform.depth === true && z !== undefined));
    });
    if (!shared || !linear || !compatible || !constantWorldShares) {
      throw new CompileError(
        `${label}: animation "${animationName}" has ${sourceTrack?.keys.length ?? 0} source and ` +
          `${clipTrack?.keys.length ?? 0} clip keys; source frame=${sourceFrame?.name ?? 'no vertex geometry'}, ` +
          `clip frame=${clipFrame.name}, constant world influence shares=${constantWorldShares}. ` +
          'Required matching explicit affine/depth-yaw/pitch transforms in compatible DeformGeometry frames, ' +
          'with constant shares for world-space transfer. Fix the named frame/keys or author corresponding clip motion.',
        'CE_COMPILE_ALPHA_CLIP_DEFORM',
      );
    }
  }
}
