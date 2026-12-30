import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { type ProbeDirs } from '../../support/probe-refusal.ts';
import { harnessTemp } from '../../support/harness-temp.ts';
import { validate } from '../../support/supplier-journal.ts';
import { compile } from '../../../src/compile.ts';
import { modelDocument } from '../../../src/model.ts';
import { type CompileResult } from '../../../src/types.ts';
import { type ValidateReport } from '../../../src/validate.ts';
import { writeProbePng } from '../../support/probe-rig.ts';
import { gateTextsOf } from '../../support/model-probes.ts';

/** The frame count of the rectangle probe's series, and its region stem. */
const RECT_PROBE_FRAMES = 2;
const RECT_PROBE_STEM = 'glint_';

/**
 * The rectangle probe (issue #935): one root bone and three region slots —
 * `plate` names `plate.png`; `alias` names no image and resolves through
 * `path: "plate"`, the region an ingested rig's region is; `glint` is a
 * two-frame series `glint_0001`, `glint_0002`. `extra` slots are added with
 * their one attachment each. Loose PNGs beside the spec, and two hand-written
 * packs on one 64x32 page at `scale: 0.5`, both trimming `plate` (bounds 10x6,
 * offsets 1, 2 of a 12x8 drawing) and the second frame (bounds 14x12 at
 * `rotate: 90`, offsets 1, 3 of 16x16), and both carrying a fourth region,
 * `badge`, which no PNG and no `image` names — an ingested rig's region, whose
 * rectangle lives in the pack alone. `trimmed` trims it (bounds 12x12, offsets
 * 2, 1 of 16x16); `untrimmed` differs from `trimmed` in `badge`'s two lines alone.
 */
export function writeRectProbe(extra: Record<string, Record<string, unknown>> = {}): { dirs: ProbeDirs; motionPath: string; trimmed: string; untrimmed: string } {
  const dir = mkdtempSync(join(harnessTemp(), 'rigc-atlas-rect-'));
  writeProbePng(join(dir, 'plate.png'), 12, 8, [40, 60, 90, 255]);
  for (let i = 0; i < RECT_PROBE_FRAMES; i++) writeProbePng(join(dir, `${RECT_PROBE_STEM}${String(1 + i).padStart(4, '0')}.png`), 16, 16, [60 * (i + 1), 60, 90, 255]);
  const rigPath = join(dir, 'probe.rig.json');
  const slots = [
    { name: 'plate', bone: 'root', attachment: 'plate' },
    { name: 'alias', bone: 'root', attachment: 'alias' },
    { name: 'glint', bone: 'root', attachment: 'glint' },
    ...Object.keys(extra).map((name) => ({ name, bone: 'root', attachment: name })),
  ];
  const skin: Record<string, Record<string, Record<string, unknown>>> = {
    plate: { plate: { image: 'plate.png' } },
    alias: { alias: { path: 'plate', width: 24, height: 16 } },
    glint: { glint: { path: RECT_PROBE_STEM, sequence: { count: RECT_PROBE_FRAMES, start: 1, digits: 4 } } },
  };
  for (const [name, attachment] of Object.entries(extra)) skin[name] = { [name]: attachment };
  writeFileSync(rigPath, `${JSON.stringify({ spec: 'rigc-rig/1', name: 'atlas_rect_probe', skeleton: { width: 64, height: 64 }, bones: [{ name: 'root' }], slots, skins: { default: skin } }, null, 2)}\n`);
  const motionPath = join(dir, 'probe.motion.json');
  writeFileSync(
    motionPath,
    `${JSON.stringify({ spec: 'rigc-motion/1', archetype: 'atlas_rect_probe', cut: 'atlas_rect_probe', easings: {}, animations: { idle: { duration: 1, tracks: [{ bone: 'root', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 1, v: [0] }] }] } } }, null, 2)}\n`,
  );
  const packDir = join(dir, 'pack');
  mkdirSync(packDir);
  writeProbePng(join(packDir, 'pack.png'), 64, 32, [90, 90, 90, 255]);
  const pack = (badge: string): string =>
    ['pack.png', '\tsize: 64, 32', '\tfilter: Linear, Linear', '\tscale: 0.5', 'plate', '\tbounds: 0, 0, 10, 6', '\toffsets: 1, 2, 12, 8', `${RECT_PROBE_STEM}0001`, '\tbounds: 12, 0, 16, 16', `${RECT_PROBE_STEM}0002`, '\tbounds: 30, 0, 14, 12', '\toffsets: 1, 3, 16, 16', '\trotate: 90', 'badge', badge, ''].join('\n');
  const trimmed = join(packDir, 'trimmed.atlas');
  const untrimmed = join(packDir, 'untrimmed.atlas');
  writeFileSync(trimmed, pack('\tbounds: 46, 0, 12, 12\n\toffsets: 2, 1, 16, 16'));
  writeFileSync(untrimmed, pack('\tbounds: 46, 0, 16, 16'));
  return { dirs: { dir, rigPath, outDir: join(dir, 'spine') }, motionPath, trimmed, untrimmed };
}

/** The rectangle probe compiled (into `out`, through `atlasInPath` when given) and gated under `spine`, or the refusal. */
export function buildRectProbe(probe: { dirs: ProbeDirs; motionPath: string }, out: string, atlasInPath?: string): { built: CompileResult | null; report: ValidateReport | null; refusal: string } {
  try {
    const built = compile({ rigPath: probe.dirs.rigPath, motionPath: probe.motionPath, outDir: out, imagesDir: probe.dirs.dir, ...(atlasInPath === undefined ? {} : { atlasInPath }) });
    const report = validate({ skeletonText: built.skeletonText, atlasText: built.atlasText, atlasDir: out, declaredDurations: built.declaredDurations, rig: built.rig, profile: 'spine', modelText: modelDocument(built.model, built.skeletonText, built.atlasText), reEmit: gateTextsOf(built) });
    return { built, report, refusal: '' };
  } catch (err) {
    return { built: null, report: null, refusal: (err as Error).message };
  }
}

export function atlasContext(work: string, say: (name: string, ok: boolean, detail: string, why: string) => void) {
  const probe = writeRectProbe();
  const loose = buildRectProbe(probe, join(probe.dirs.dir, 'loose'));
  const trimmed = buildRectProbe(probe, join(probe.dirs.dir, 'trimmed'), probe.trimmed);
  const greenOf = (label: string, b: ReturnType<typeof buildRectProbe>, probes: string[]): b is { built: CompileResult; report: ValidateReport; refusal: string } => {
    if (b.built === null || b.report === null) {
      probes.push(`the ${label} build did not compile: ${b.refusal}`);
      return false;
    }
    if (b.report.failures.length > 0) probes.push(`the ${label} build is not green: ${b.report.failures.map((f) => `${f.assertion}: ${f.detail}`).join(' | ').slice(0, 300)}`);
    return true;
  };
  return { work, say, probe, loose, trimmed, greenOf };
}

export type AtlasContext = ReturnType<typeof atlasContext>;
