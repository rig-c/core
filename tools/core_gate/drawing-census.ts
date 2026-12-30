import { type CompiledDocument } from '../../src/core/index.ts';
import { sampleTime } from '../../src/core/animation.ts';
import { drawnRegions, shownAtSample, shownAtSetup, type DrawnRegion, type UvSource } from '../../src/core/uvs.ts';
import { type OracleDocument, type OracleOptions } from '../pose_oracle.ts';
import { type ClippedCensusRow, type UvCensusRow } from './schema.ts';

/** The clipping census of one spine-core dump. */
export function clippedCensusOf(spine: OracleDocument): ClippedCensusRow {
  const out: ClippedCensusRow = { drawn: 0, whole: 0, cut: 0, gone: 0 };
  const poses = [spine.setup.clipped ?? [], ...(spine.animations ?? []).flatMap((a) => a.samples.map((x) => x.clipped ?? []))];
  for (const rows of poses) {
    for (const r of rows) {
      out.drawn++;
      if (r[2] === 0) out.whole++;
      else if (r[5].length === 0) out.gone++;
      else out.cut++;
    }
  }
  return out;
}

/** Every drawn row the core resolves to an atlas region — the setup pose's and every sample's under `options`, as `drawnRegions` in `src/core/uvs.ts` resolves them; a pose the core leaves out contributes none. */
export function uvDrawnOf(doc: CompiledDocument, uv: UvSource, options: OracleOptions): DrawnRegion[] {
  const order = doc.slots.map((s) => s.name);
  const poses = [shownAtSetup(doc), ...doc.animations.flatMap((a) => Array.from({ length: options.samples }, (_v, i) => shownAtSample(doc, a, sampleTime(options.phase, a.timelines.duration, i, options.samples))))];
  return poses.flatMap((pose) => (pose.why.length > 0 ? [] : (drawnRegions(doc, pose.shown, order, uv).drawn ?? [])));
}

/** The page-UV census of one model and its atlas, under `options`' samples. */
export function uvCensusOf(doc: CompiledDocument, uv: UvSource, options: OracleOptions): UvCensusRow {
  const out: UvCensusRow = { region: 0, mesh: 0, linkedmesh: 0, rotate90: 0, rotate180: 0, rotate270: 0, rotateOther: 0, trimmed: 0, sequence: 0, pathDiffers: 0, pages: 0 };
  const pages = new Set<string>();
  for (const d of uvDrawnOf(doc, uv, options)) {
    out[d.kind]++;
    const g = d.found.region;
    if (g.degrees === 90) out.rotate90++;
    else if (g.degrees === 180) out.rotate180++;
    else if (g.degrees === 270) out.rotate270++;
    else if (g.degrees !== 0) out.rotateOther++;
    if (isTrimmed(g)) out.trimmed++;
    if (d.frame !== null) out.sequence++;
    if (d.region !== d.name) out.pathDiffers++;
    pages.add(d.found.page.name);
  }
  out.pages = pages.size >= 2 ? pages.size : 0;
  return out;
}

/** A region whose atlas kept less than the drawing: offsets other than 0, or an original size other than the kept one. */
export function isTrimmed(g: { offsetX: number; offsetY: number; width: number; height: number; originalWidth: number; originalHeight: number }): boolean {
  return g.offsetX !== 0 || g.offsetY !== 0 || g.originalWidth !== g.width || g.originalHeight !== g.height;
}
