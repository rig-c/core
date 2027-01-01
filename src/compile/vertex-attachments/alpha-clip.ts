import type { ModelBinding, SkinTable, SkinTableEntry } from '../../model.ts';
import type { CompileResult, MotionSpec } from '../../types.ts';
import type { RigSpec } from '../../rig.ts';
import { f32 } from '../../core/float32.ts';
import { CompileError } from '../../errors.ts';
import { alphaClipOutline, clipCarriers, refuseClipDegeneracy, refuseClipCrossing } from '../../alpha_clip.ts';
import { regionCorners } from '../../core/vertices.ts';
import { toBoneLocal, toWorld } from '../../transform.ts';
import { hypot2 } from '../../numeric.ts';
import type { PendingAlphaClip } from '../attachment-context.ts';
import { partPlate, plateAlpha } from '../atlas-source.ts';
import { setupWorldVertices } from '../deform-geometry.ts';
import { carryAlphaClipDepthAndCheckDeform } from './alpha-clip-deform.ts';

function ownEntry<T>(table: Readonly<Record<string, T>> | undefined, name: string): T | undefined {
  return table !== undefined && Object.hasOwn(table, name) ? table[name] : undefined;
}

/** Resolve after all sources/links exist: draw order cannot decide whether a source can be measured. */
export function resolveAlphaClips(
  pending: PendingAlphaClip[],
  tables: Map<string, SkinTable>,
  rig: RigSpec,
  motion: MotionSpec,
): NonNullable<CompileResult['alphaClips']> {
  const reports: NonNullable<CompileResult['alphaClips']> = [];
  for (const { spec, out, where, ctx } of pending) {
    const targetTable = ownEntry(tables.get(ctx.skinName), ctx.slotName);
    const target = Object.entries(targetTable ?? {}).find(([, value]) => value === out)?.[0];
    // withStatedName can return a fresh object when name was declared.
    const targetKey = target ?? Object.entries(targetTable ?? {}).find(([, value]) => value.kind === 'clipping' && value.vertices === out.vertices)?.[0];
    if (targetKey === undefined) {
      throw new CompileError(
        `${where}: generated clipping target was not filed in its skin; required a resolved attachment.`,
        'CE_COMPILE_ALPHA_CLIP_SOURCE',
      );
    }
    for (const key of ['slot', 'skin', 'attachment'] as const) {
      if (typeof spec[key] !== 'string' || spec[key].length === 0) {
        throw new CompileError(
          `${where}: alphaClip.${key} is ${JSON.stringify(spec[key])}; required an explicit nonempty source name.`,
          'CE_COMPILE_ALPHA_CLIP_SOURCE',
        );
      }
    }
    const sourceWhere = `${spec.skin}/${spec.slot}/${spec.attachment}`;
    const label = `${where} alphaClip from "${sourceWhere}"`;
    const source = ownEntry(ownEntry(tables.get(spec.skin), spec.slot), spec.attachment);
    const sourceSlot = rig.slots.find((slot) => slot.name === spec.slot);
    if (!source || !sourceSlot) {
      throw new CompileError(
        `${label}: source attachment is absent; required a declared slot/skin/attachment.`,
        'CE_COMPILE_ALPHA_CLIP_SOURCE',
      );
    }
    if (source.kind !== 'region' && source.kind !== 'mesh' && source.kind !== 'linkedmesh') {
      throw new CompileError(
        `${label}: source kind is ${source.kind}; required a region or resolved mesh with pixels.`,
        'CE_COMPILE_ALPHA_CLIP_SOURCE',
      );
    }
    let geometry: SkinTableEntry = source;
    let depthKey = sourceWhere;
    if (geometry.kind === 'linkedmesh') {
      depthKey = `${geometry.skin}/${geometry.slot}/${geometry.source}`;
      const base = ownEntry(ownEntry(tables.get(geometry.skin), geometry.slot), geometry.source);
      if (!base || base.kind !== 'mesh') {
        throw new CompileError(
          `${label}: linked source resolves to ${base?.kind ?? 'nothing'}; required a resolved mesh.`,
          'CE_COMPILE_ALPHA_CLIP_SOURCE',
        );
      }
      geometry = base;
    }
    if (geometry.kind !== 'region' && geometry.kind !== 'mesh') {
      throw new CompileError(
        `${label}: source is ${(geometry as SkinTableEntry).kind}; required region or mesh geometry with a plate (a clipping source would be a dependency cycle).`,
        'CE_COMPILE_ALPHA_CLIP_SOURCE',
      );
    }
    if (source.sequence !== undefined) {
      throw new CompileError(
        `${label}: source has a ${source.sequence.count}-frame sequence; required one immutable source plate. Select a separate named attachment for the measured frame.`,
        'CE_COMPILE_ALPHA_CLIP_SOURCE',
      );
    }
    const region = source.path ?? source.name ?? spec.attachment;
    const img = ctx.images.find((image) => image.region === region);
    if (!img) {
      throw new CompileError(
        `${label}: region "${region}" has no source plate; required image/atlas pixels.`,
        'CE_COMPILE_ALPHA_CLIP_SOURCE',
      );
    }
    if (img.pageGrid !== undefined) {
      throw new CompileError(
        `${label}: source plate grid cannot be located. ${img.pageGrid.sentence}`,
        'CE_COMPILE_ALPHA_CLIP_SOURCE',
      );
    }
    const plate = partPlate(img);
    const mask = { width: plate.width, height: plate.height, alpha: plateAlpha(plate) };
    const traced = alphaClipOutline(mask, spec, label, img.atlasScale ?? 1);
    const ring = traced.points.map(([x, y]): [number, number] => [x / plate.width, y / plate.height]);
    const anchor = ctx.transforms.get(sourceSlot.bone)!;
    let sourceBindings: ModelBinding[][];
    let uvs: number[];
    let triangles: number[];
    if (geometry.kind === 'region') {
      // Full restored plate, not trimmed page rectangle: source crop pixels remain the coordinates.
      const corners = regionCorners({ ...geometry, atlas: { width: img.width, height: img.height, originalWidth: img.width, originalHeight: img.height, offsetX: 0, offsetY: 0 } }, anchor);
      uvs = [0, 1, 0, 0, 1, 0, 1, 1];
      triangles = [0, 1, 2, 2, 3, 0];
      sourceBindings = Array.from({ length: 4 }, (_, i) => {
        const [x, y] = toBoneLocal(anchor, corners[2 * i], corners[2 * i + 1]);
        return [{ bone: sourceSlot.bone, x, y, weight: 1 }];
      });
    } else {
      uvs = geometry.uvs;
      triangles = geometry.triangles;
      const vertices = geometry.vertices;
      sourceBindings = vertices.weighted ? vertices.bindings :
        Array.from({ length: vertices.xy.length / 2 }, (_, i) => [{
          bone: sourceSlot.bone, x: vertices.xy[2 * i], y: vertices.xy[2 * i + 1], weight: 1,
        }]);
    }
    const carried = clipCarriers(ring, uvs, triangles, label);
    if (carried.points.length > spec.maxVertices) {
      throw new CompileError(
        `${label}: polygonoverdeclaredvertexbudget: ${carried.points.length} vertices after source carrier crossings (${traced.points.length} simplified), required <=${spec.maxVertices}. Raise the declared budget or simplify the source/outline.`,
        'CE_COMPILE_ALPHA_CLIP_VERTEX_BUDGET',
      );
    }
    // Per-bone first moments preserve Σβ Σw M(bind) for every bone matrix; no solver or new pose model.
    const bindings: ModelBinding[][] = carried.carriers.map((carrier) => {
      const moments = new Map<string, { weight: number; x: number; y: number }>();
      carrier.corners.forEach((index, corner) => {
        for (const binding of sourceBindings[index]) {
          const share = carrier.bary[corner] * binding.weight;
          const row = moments.get(binding.bone) ?? { weight: 0, x: 0, y: 0 };
          row.weight += share;
          row.x += share * binding.x;
          row.y += share * binding.y;
          moments.set(binding.bone, row);
        }
      });
      const result: ModelBinding[] = [];
      for (const [bone, row] of moments) {
        if (row.weight > 0) {
          result.push({ bone, weight: f32(row.weight), x: f32(row.x / row.weight), y: f32(row.y / row.weight) });
        }
      }
      return result;
    });
    out.vertices = { weighted: true, bindings };
    out.vertexCount = bindings.length;
    const mappedWorld = setupWorldVertices(out.vertices, anchor, ctx.transforms, label)
      .map(([x, y]): [number, number] => [Math.fround(x), Math.fround(y)]);
    refuseClipDegeneracy(mappedWorld, `${label} final float32 world coordinates`);
    refuseClipCrossing(mappedWorld, label);
    const sourceWorld = sourceBindings.map((vertex): [number, number] => {
      let x = 0;
      let y = 0;
      for (const binding of vertex) {
        const [wx, wy] = toWorld(ctx.transforms.get(binding.bone)!, binding.x, binding.y);
        x += binding.weight * wx;
        y += binding.weight * wy;
      }
      return [x, y];
    });
    let maxBindingDeviationWorld = 0;
    carried.carriers.forEach((carrier, index) => {
      let x = 0;
      let y = 0;
      carrier.corners.forEach((corner, k) => {
        x += carrier.bary[k] * sourceWorld[corner][0];
        y += carrier.bary[k] * sourceWorld[corner][1];
      });
      maxBindingDeviationWorld = Math.max(
        maxBindingDeviationWorld,
        hypot2(mappedWorld[index][0] - x, mappedWorld[index][1] - y),
      );
    });
    const filed = targetTable![targetKey];
    if (filed.kind === 'clipping') {
      filed.vertices = out.vertices;
      filed.vertexCount = out.vertexCount;
    }
    const targetIdentity = `${ctx.skinName}/${ctx.slotName}/${targetKey}`;
    carryAlphaClipDepthAndCheckDeform(
      out, source, geometry, sourceSlot.bone, sourceBindings, carried.carriers,
      sourceWhere, depthKey, targetIdentity, label, ctx, motion,
    );
    reports.push({
      target: targetIdentity,
      source: sourceWhere,
      ...traced.report,
      vertices: out.vertexCount,
      uvs: carried.points,
      maxBindingDeviationWorld,
    });
  }
  return reports;
}
