import type { AllocationDetail, EvidenceSection, MeasureRow, WorstSample } from '../contract.ts';
import type { SkinningDetail } from '../contract/skinning.ts';
import { attachmentJson, pair, type Json } from './fields.ts';
import { frameRefJson, motionDetailJson } from './motion.ts';

function worstJson(w: WorstSample | null): Json {
  if (w === null) return null;
  const at: { [key: string]: Json } = {};
  if (w.at.pixel !== undefined) at.pixel = pair(w.at.pixel);
  if (w.at.triangle !== undefined) at.triangle = w.at.triangle;
  if (w.at.edge !== undefined) at.edge = pair(w.at.edge);
  if (w.at.vertex !== undefined) at.vertex = w.at.vertex;
  if (w.at.uv !== undefined) at.uv = pair(w.at.uv);
  const out: { [key: string]: Json } = { at };
  if (w.frame !== undefined) out.frame = frameRefJson(w.frame);
  return out;
}

function rowJson(r: MeasureRow): Json {
  const out: { [key: string]: Json } = {
    code: r.code,
    object: r.object.line === undefined ? { attachment: attachmentJson(r.object.attachment), region: r.object.region } : { attachment: attachmentJson(r.object.attachment), region: r.object.region, line: r.object.line },
    state: r.state,
    value: r.value,
    bound: r.bound === null ? null : { op: r.bound.op, value: r.bound.value },
    unit: r.unit,
    worst: worstJson(r.worst),
    reason: r.reason,
  };
  if (r.art !== undefined) out.art = { threshold: r.art.threshold, connectivity: r.art.connectivity, samples: r.art.samples };
  if (r.raster !== undefined) {
    const g = r.raster.grid;
    out.raster = {
      grid: { width: g.width, height: g.height, pageScale: g.pageScale },
      spatialQuantum: r.raster.spatialQuantum,
      valueIncrement: r.raster.valueIncrement,
      nearBound: r.raster.nearBound,
    };
  }
  if (r.sampling !== undefined) out.sampling = { domain: r.sampling.domain, count: r.sampling.count };
  if (r.motion !== undefined) out.motion = motionDetailJson(r.motion);
  if (r.allocation !== undefined) out.allocation = allocationDetailJson(r.allocation);
  if (r.skinning !== undefined) out.skinning = skinningDetailJson(r.skinning);
  return out;
}

function skinningDetailJson(d: SkinningDetail): Json {
  return {
    reading: d.reading,
    source: { id: d.source.id, digest: d.source.digest },
    reference: d.reference,
    samples: { measured: d.samples.measured, uncarried: { source: d.samples.uncarried.source.map(pair), candidate: d.samples.uncarried.candidate.map(pair) } },
    worst: d.worst === null ? null : { covariance: d.worst.covariance, lever: d.worst.lever, bones: d.worst.bones.map((b) => ({ bone: b.bone, covariance: b.covariance, lever: b.lever })) },
    weightField: { l1: d.weightField.l1, lInf: d.weightField.lInf },
    setup: { vertexGap: d.setup.vertexGap, vertexSlack: pair(d.setup.vertexSlack), sampleGap: d.setup.sampleGap, weightSumGap: d.setup.weightSumGap },
  };
}

function allocationDetailJson(a: AllocationDetail): Json {
  const out: { [key: string]: Json } = { reading: a.reading };
  if (a.contrast !== undefined) {
    const c = a.contrast;
    out.contrast = {
      economy: c.economy,
      dense: { vertices: c.dense.vertices, removableAlone: c.dense.removableAlone },
      rest: { vertices: c.rest.vertices, removableAlone: c.rest.removableAlone },
    };
  }
  if (a.search !== undefined) out.search = { shortcutsTested: a.search.shortcutsTested, bound: a.search.bound };
  return out;
}

export function sectionJson(s: EvidenceSection): { [key: string]: Json } {
  const m = s.summary;
  return {
    rows: s.rows.map(rowJson),
    summary: { pass: m.pass, fail: m.fail, undeclared: m.undeclared, refused: m.refused, notMeasurable: m.notMeasurable, measured: m.measured },
    verdict: s.verdict,
  };
}
