import type { Fixture } from '../../fixtures/public.ts';
import { packInputsOf } from './atlas-fixture-probes.ts';
import { harnessTemp } from './harness-temp.ts';
import { type Options, optsForFixture } from './legacy-fixtures.ts';
import { validate, threadedModel } from './supplier-journal.ts';
import { packAtlas, DEFAULT_PADDING } from '../../src/atlas.ts';
import { compile } from '../../src/compile.ts';
import type { CompileResult } from '../../src/types.ts';
import type { ValidateProfile } from '../../src/validate.ts';
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync, cpSync } from 'node:fs';
import { join, basename, relative } from 'node:path';

/**
 * A fixture's options with its rig spec copied into `root` stating that the
 * skeleton declares no stage — `"width": null, "height": null` — and nothing
 * else changed. The manifest stays where it is, so every part resolves exactly
 * as the fixture's own build does and the crop is still there to be beaten.
 */
function stagelessOptionsFor(fixture: Fixture, root: string, outName: string): Options {
  const rig = JSON.parse(readFileSync(fixture.rigPath, 'utf8')) as Record<string, unknown>;
  const header = (rig.skeleton ?? {}) as Record<string, unknown>;
  rig.skeleton = { ...header, width: null, height: null };
  const rigPath = join(root, `${basename(fixture.rigPath, '.rig.json')}.stageless.rig.json`);
  writeFileSync(rigPath, `${JSON.stringify(rig, null, 2)}\n`);
  const outDir = join(root, outName);
  mkdirSync(outDir, { recursive: true });
  return { ...optsForFixture(fixture), rigPath, outDir };
}

const A19 = 'A19_OVERLAY_PNGS_HAVE_ALPHA';

/**
 * A private copy of a generated fixture, so a case can rewrite its art.
 *
 * ⚠️ Not a second call to the fixture's builder: every builder writes into the
 * one per-run root (`fixtureRoot` in `fixtures/public.ts`), so calling it again
 * rewrites the directory every other suite is reading.
 */
function privateFixtureCopy(fixture: Fixture, prefix: string): Fixture {
  const dir = join(mkdtempSync(join(harnessTemp(), prefix)), basename(fixture.dir));
  cpSync(fixture.dir, dir, { recursive: true });
  const moved = (path: string): string => join(dir, relative(fixture.dir, path));
  return {
    ...fixture,
    dir,
    rigPath: moved(fixture.rigPath),
    motionPath: moved(fixture.motionPath),
    manifestPath: moved(fixture.manifestPath),
    outDir: moved(fixture.outDir),
  };
}

interface ManifestPartWindow {
  slot: string;
  image: string;
  w: number;
  h: number;
}

/**
 * Read off a fixture's manifest: its base plate — the part whose window IS the
 * crop — and its first plain overlay, a part with an `image`, no mesh and a
 * window that is not the crop.
 *
 * Read from the manifest rather than from the compiled rig on purpose: the
 * controls below measure the channel that carries the base plate to `A19`, so
 * they must not learn which part it is from that same channel.
 */
function manifestBaseAndOverlay(fixture: Fixture): { base: ManifestPartWindow; overlay: ManifestPartWindow } {
  const manifest = JSON.parse(readFileSync(fixture.manifestPath, 'utf8')) as {
    crop: { w: number; h: number };
    parts: Array<{ slot: string; image?: string | null; offset: [number, number]; size?: [number, number]; mesh?: unknown }>;
  };
  const windowOf = (part: (typeof manifest.parts)[number]): ManifestPartWindow => {
    const [w, h] = part.size ?? [manifest.crop.w, manifest.crop.h];
    return { slot: part.slot, image: part.image ?? '', w, h };
  };
  const isCrop = (part: (typeof manifest.parts)[number]): boolean => {
    const win = windowOf(part);
    return part.offset[0] === 0 && part.offset[1] === 0 && win.w === manifest.crop.w && win.h === manifest.crop.h;
  };
  const base = manifest.parts.find((part) => part.image && isCrop(part));
  const overlay = manifest.parts.find((part) => part.image && !part.mesh && !isCrop(part));
  if (!base || !overlay) throw new Error(`the fixture manifest at ${fixture.manifestPath} has no base plate or no plain overlay`);
  return { base: windowOf(base), overlay: windowOf(overlay) };
}

/**
 * Compile `opts`, then gate the build twice under `profile`: as compiled (one
 * part per page) and packed onto shared pages, the pair `build --pack` gates.
 * The packed pair is written into `<outDir>/packed` as `skeleton.json` and
 * `skeleton.atlas`, so `rigc validate <dir>` can be pointed at it.
 */
function gateLooseAndPacked(
  opts: Options,
  profile: ValidateProfile,
): {
  result: CompileResult;
  loose: ReturnType<typeof validate>;
  packed: ReturnType<typeof validate>;
  packedDir: string;
  packedAtlas: string;
} {
  const result = compile(opts);
  const gate = (atlasText: string, atlasDir: string): ReturnType<typeof validate> =>
    validate({
      skeletonText: result.skeletonText,
      atlasText,
      atlasDir,
      declaredDurations: result.declaredDurations,
      modelText: threadedModel(result, atlasText),
      rig: result.rig,
      profile,
    });
  const packedDir = join(opts.outDir, 'packed');
  mkdirSync(packedDir, { recursive: true });
  const pack = packAtlas(packInputsOf(result.images), { padding: DEFAULT_PADDING });
  for (const page of pack.pages) page.plate.writePng(join(packedDir, page.name));
  writeFileSync(join(packedDir, 'skeleton.atlas'), pack.atlasText);
  writeFileSync(join(packedDir, 'skeleton.json'), result.skeletonText);
  return {
    result,
    loose: gate(result.atlasText, opts.outDir),
    packed: gate(pack.atlasText, packedDir),
    packedDir,
    packedAtlas: pack.atlasText,
  };
}

export { A19, gateLooseAndPacked, manifestBaseAndOverlay, privateFixtureCopy, stagelessOptionsFor };
