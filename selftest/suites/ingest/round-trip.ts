import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { resolve, join, dirname } from 'node:path';
import { buildRootFor } from '../../support/build-roots.ts';
import { type IngestCandidate, writeIngestProbe } from '../../support/ingest-probe.ts';
import { OVERLAY, ARTICULATED, CONTAINED } from '../../support/legacy-fixtures.ts';
import { galleryExampleNames } from '../../support/omission-builds.ts';
import { packageVersion } from '../../support/package-version.ts';
import { ROOT } from '../../support/root.ts';
import { compile } from '../../../src/compile.ts';
import { type IngestFinding, ingest } from '../../../src/ingest.ts';
import type { CompileResult } from '../../../src/types.ts';

/** What one round trip produced, and everything a case reads off it. */
interface IngestTrip {
  a: CompileResult;
  b: CompileResult;
  findings: IngestFinding[];
  rig: Record<string, unknown>;
  motion: Record<string, unknown>;
  /** The directories the FIRST build drew its part PNGs from. */
  artDirs: string[];
  /** Where the FIRST build's `skeleton.json` and `skeleton.atlas` were written, so a case can re-gate or re-build A. */
  aDir: string;
  /** How many edits the planted defect made, or 0 when there was none. */
  mutations: number;
}

/**
 * The atlas as a multiset of its blank-line-separated blocks.
 *
 * One block is a page and the regions on it, which for a one-part-per-page build
 * — every rig in this run — is one region with its page. Sorting is the whole
 * point: it is what makes the comparison blind to the order the pages were
 * collected in, and that order is the one thing a decompiled spec cannot know.
 */
function atlasRegionBlocks(text: string): string[] {
  return text
    .split('\n\n')
    .map((block) => block.trim())
    .filter((block) => block.length > 0)
    .sort();
}

/** Every rig this run can round-trip: the gallery, the three probes, the coverage probe. */
function ingestCandidates(): IngestCandidate[] {
  const out: IngestCandidate[] = [];
  // Shared with `runGallerySuite` and `CUR13`: one criterion for *which examples
  // does this repository have*, because issue #520 is what a second one cost.
  const galleryRoot = resolve(ROOT, 'gallery');
  for (const name of galleryExampleNames(galleryRoot)) {
    out.push({ name, rigPath: join(galleryRoot, name, 'rig.json'), motionPath: join(galleryRoot, name, 'motion.json') });
  }
  for (const [name, fixture] of [
    ['overlay_probe', OVERLAY],
    ['articulated_probe', ARTICULATED],
    ['contained_probe', CONTAINED],
  ] as const) {
    out.push({ name, rigPath: fixture.rigPath, motionPath: fixture.motionPath, manifestPath: fixture.manifestPath, home: fixture.dir });
  }
  out.push(writeIngestProbe());
  return out;
}

/**
 * `build` it, `ingest` that, `build` the result — optionally with a defect
 * planted in the decompiler's output on the way through.
 *
 * ⚠️ `A` and `B` are siblings of the same depth on purpose. `skeleton.images` and
 * every atlas page name are written `relative(outDir, …)`, so two output
 * directories at different depths produce two different — and both correct —
 * strings for the same art. That is a property of the harness, not of the round
 * trip, and putting them side by side is how it is kept out of the measurement.
 *
 * `art: 'loose'` returns null when the first build drew its parts from more than
 * one directory: `skeleton.images` is then absent by construction (there is no
 * single path that is true of all of them), and a rebuild that resolves them out
 * of one directory would write the field the original had no way to. Derived
 * from the build rather than listed, and `IG00` names what it left out.
 */
function ingestRoundTrip(
  candidate: IngestCandidate,
  art: 'loose' | 'none',
  mutate?: (rig: Record<string, unknown>, motion: Record<string, unknown>) => number,
): IngestTrip | null {
  const prefix = `rigc-ingest-${candidate.name}-`;
  const root = buildRootFor(candidate.home, prefix);
  const aDir = join(root, 'A');
  const bDir = join(root, 'B');
  const specDir = join(root, 'S');
  for (const dir of [aDir, bDir, specDir]) mkdirSync(dir, { recursive: true });
  const a = compile({
    rigPath: candidate.rigPath,
    motionPath: candidate.motionPath,
    outDir: aDir,
    manifestPath: candidate.manifestPath,
    imagesDir: candidate.imagesDir,
  });
  const artDirs = [...new Set(a.images.map((img) => dirname(img.absPath)))].sort();
  if (art === 'loose' && artDirs.length !== 1) return null;
  writeFileSync(join(aDir, 'skeleton.atlas'), a.atlasText);

  const rigName = (JSON.parse(readFileSync(candidate.rigPath, 'utf8')) as { name: string }).name;
  const result = ingest(JSON.parse(a.skeletonText), {
    name: rigName,
    art,
    source: 'skeleton.json',
    version: packageVersion(),
  });
  const rig = result.rig as unknown as Record<string, unknown>;
  const motion = result.motion as unknown as Record<string, unknown>;
  const mutations = mutate === undefined ? 0 : mutate(rig, motion);
  writeFileSync(join(specDir, 'rig.json'), `${JSON.stringify(rig, null, 2)}\n`);
  writeFileSync(join(specDir, 'motion.json'), `${JSON.stringify(motion, null, 2)}\n`);

  const b = compile({
    rigPath: join(specDir, 'rig.json'),
    motionPath: join(specDir, 'motion.json'),
    outDir: bDir,
    imagesDir: art === 'loose' ? artDirs[0] : undefined,
    atlasInPath: art === 'none' ? join(aDir, 'skeleton.atlas') : undefined,
  });
  return { a, b, findings: result.findings, rig, motion, artDirs, aDir, mutations };
}

export type Say = (name: string, ok: boolean, detail: string, why: string) => void;
export type { IngestTrip };
export { atlasRegionBlocks, ingestCandidates, ingestRoundTrip };
