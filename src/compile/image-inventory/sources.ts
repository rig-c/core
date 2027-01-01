import { basename, dirname, relative, resolve } from 'node:path';
import { canonicalAtlasShape, rewritePageNames } from '../../atlas.ts';
import { CompileError } from '../../errors.ts';
import type { CompiledImage } from '../../types.ts';
import { buildAtlasText, fromLoosePng, readAtlasIn, resolveFromAtlas } from '../atlas-source.ts';

export function imageSources(atlasIn: ReturnType<typeof readAtlasIn> | null, outDir: string) {
  const images: CompiledImage[] = [];
  /**
   * Region name -> the absolute path of the file whose pixels that region holds.
   *
   * ⭐ A region is named by its PNG's **basename**, so two files in two
   * directories can want one name, and the loser draws the winner's art with
   * nothing said (issue #555). The map records who took the name, which lets
   * one PNG legitimately serve two skins.
   */
  const regionSource = new Map<string, string>();
  /**
   * Every directory the spec names a part PNG in — `skeletonImagesPath` reads it.
   * Recorded from the spec's own path whether or not the pixels came from there:
   * `--atlas-in` changes the pixel source, not where the rig says its parts are,
   * and the skeleton has to stay byte-identical between the two (PK11).
   */
  const partDirs = new Set<string>();

  const addImage = (
    relPath: string,
    baseDir: string,
    isBase: boolean,
    region: string = basename(relPath, '.png'),
    /**
     * The directory this part counts as named in, for `skeletonImagesPath`, or
     * `null` for none. Default: the file's own directory, as it always was.
     */
    partDir: string | null = dirname(resolve(baseDir, relPath)),
  ): CompiledImage => {
    if (regionSource.has(region)) {
      throw new CompileError(`duplicate region name "${region}" (${relPath})`, 'CE_COMPILE_REGION_NAME_DUPLICATE');
    }
    const loosePath = resolve(baseDir, relPath);
    const img =
      atlasIn === null
        ? fromLoosePng(relPath, loosePath, region, isBase, outDir)
        : resolveFromAtlas(relPath, region, isBase, outDir, atlasIn);
    regionSource.set(region, loosePath);
    if (partDir !== null) partDirs.add(partDir);
    images.push(img);
    return img;
  };

  function atlasText(): string {
    // Two shapes. The default builds one page per part out of what was measured.
    // `--atlas-in` emits the imported atlas itself, verbatim except for its page
    // NAMES, which are paths and have to be re-anchored to `outDir`. Re-serialising
    // it from the parse would silently drop every field this compiler has no reader
    // for — `scale:` most expensively — so the text passes through by line and only
    // the name lines are replaced (`rewritePageNames`).
    //
    // Its blank lines are the one thing put into rigc's shape
    // (`canonicalAtlasShape`, issue #803): none before the first entry, one between
    // blocks, one trailing newline. The runtime reads any run of blank lines as
    // one, and a 3.8-era packer opens every file with one, which `A07` read at
    // `line 1` and refused — the gate refusing a whitespace choice of a packer
    // rigc re-anchored, on a pack every 4.x runtime loads. Non-blank lines are
    // untouched, so a pack already in that shape is emitted byte for byte as before.
    //
    // ⚠️ Regions the rig does not use stay in the emitted atlas. They are not a
    // defect: a real pack is shared between cuts, an unused region costs a consumer
    // nothing, and dropping them would make `--out` disagree with the pack it was
    // built from — which is the one thing an importer must not do.
    return atlasIn === null
      ? buildAtlasText(images)
      : canonicalAtlasShape(
          rewritePageNames(atlasIn.parsed, (name) => relative(outDir, resolve(atlasIn.dir, name)).split('\\').join('/')),
        );
  }

  return { addImage, atlasIn, atlasText, images, partDirs, regionSource };
}

export type ImageSources = ReturnType<typeof imageSources>;
