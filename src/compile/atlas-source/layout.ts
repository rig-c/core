import { basename, relative } from 'node:path';
import { writeAtlasText } from '../../atlas.ts';
import type { CompiledImage } from '../../types.ts';

/**
 * `skeleton.images` — where the editor's import looks for the part images, as a
 * path from the skeleton file (issue #370).
 *
 * The editor reads a build with this field absent, shows every attachment
 * missing, and prints `Images path not found` on the way out, because nothing
 * told it where the parts are — and under `--copy-images` they are RIGHT BESIDE
 * `skeleton.json`, one PNG per part, named as the attachments are. So the field
 * states a fact about the build's own layout, the same fact the atlas's page
 * names already state, and it is derived the same way they are (`relative` from
 * `outDir`, POSIX separators — so two checkouts of one tree emit one file and
 * A18 holds). In precedence order:
 *
 *   1. `--copy-images` → the output directory itself, spelled from the skeleton's
 *      own point of view as `../<its basename>/`. The flag moved the pages next to
 *      the skeleton, and a declared path would be a claim about a layout the flag
 *      replaced — exactly as the flag rewrites the atlas's page names.
 *   2. A declared `skeleton.images` → verbatim. R1: a field the author wrote is
 *      emitted as written.
 *   3. Otherwise the relative path from `outDir` to the ONE directory the spec
 *      names every part PNG in — the rig's images directory, or the manifest's
 *      plates. `partDirs` is that set: read from the spec's own paths, so a
 *      `--atlas-in` build names the same directory its loose twin does (the pack
 *      changed the pixel source, not the rig) and the two skeletons stay
 *      byte-identical. Parts spread over more than one directory have no single
 *      path that is true of all of them, and a rig with no parts has nothing to
 *      point at: neither writes the field. An absence is a fact; a guess is not.
 *
 * ⚠️ Why `../build/` and never `./` for "this very directory": the editor was
 * measured (Spine 4.3.23, CLI import then export, issue #370). It resolves
 * `images` against the skeleton file's directory and re-anchors it to the project
 * on export — `./images` and `../parts/` both come back as a path to the same
 * directory with every part found — but it collapses `./` and `.` to no path at
 * all, after which the parts are found only if the project happens to be saved
 * beside the skeleton. Naming the directory says the same thing in the one
 * spelling the editor keeps.
 *
 * A trailing `/` throughout, as the format page's own example (`"./images/"`)
 * spells it, so `../build/` and `../parts/` read alike.
 */
export function skeletonImagesPath(
  declared: string | undefined,
  opts: { copyImages?: boolean },
  outDir: string,
  partDirs: Set<string>,
): string | undefined {
  // `outDir` named from inside itself. The filesystem root has no basename to
  // name it by; `./` is the only spelling left there, and nobody builds into `/`.
  const self = basename(outDir) === '' ? './' : `../${basename(outDir)}/`;
  if (opts.copyImages) return self;
  if (declared !== undefined) return declared;
  if (partDirs.size !== 1) return undefined;
  const [partsDir] = partDirs;
  const spelled = relativeImagesPath(outDir, partsDir);
  // `./` is the one spelling the editor collapses to nothing (see above), so
  // "the parts are in this very directory" is said the way the editor keeps.
  // That substitution is the ONLY thing this path does that a rig spec's own
  // `images` does not, which is why the rest of the spelling is one function.
  return spelled === './' ? self : spelled;
}

/**
 * An images directory spelled as a path from the directory of the file that
 * names it — the one convention this repository has for saying where the parts
 * are, in one function rather than in each of its callers (issue #595).
 *
 * Three rules, and each is load-bearing: POSIX separators, so two checkouts of
 * one tree emit one file and `A18` holds; a trailing `/`, as the format page's
 * own example (`"./images/"`) spells it; and `./` on a descendant, so the value
 * reads as a relative path rather than as a bare name.
 *
 * ⚠️ `./` for "the very directory the file is in" is returned rather than
 * decided here, because who reads the field differs. `skeletonImagesPath`
 * replaces it — the editor was measured collapsing a literal `./` to no path at
 * all (issue #370) — while a rig spec's own `images` is read by rigc, which
 * resolves `./` against the spec's own directory and finds the parts.
 *
 * Both callers pass two ABSOLUTE directories, and `relative` reads neither of
 * them off disk — which is what lets `cli.ts` spell a rig spec's `images` for
 * `ingest` here, rather than `src/ingest.ts` growing a notion of an output
 * directory it otherwise has none of.
 */
export function relativeImagesPath(from: string, to: string): string {
  const rel = relative(from, to).split('\\').join('/');
  if (rel === '') return './';
  return rel.startsWith('..') ? `${rel}/` : `./${rel}/`;
}

/**
 * One part = one page. No packer in this shape, so no PMA trap, no rotation, no
 * strip offsets. Region covers the page exactly => u2=v2=1.
 *
 * ⭐ The BODY of the emit moved to [`src/atlas.ts`](../../atlas.ts) in issue #4, and
 * that is the whole point of the move: `--pack` writes a different arrangement
 * through the same `writeAtlasText`, so "the defaults change nothing" is a
 * property of one function rather than a promise made by two that look alike.
 * The two text-shape traps A07 checks (a region name is the RAW line; a blank
 * line closes a page block) live there now.
 *
 * Exported (rather than inlined into `compile`) so `--copy-images` can call it a
 * second time with `page` rewritten to the copies' filenames, after the copy
 * itself has happened — see [`src/emit.ts`](../../emit.ts). Everything else about an
 * image (`region`, `width`, `height`) is unchanged by that rewrite; only where the
 * bytes live moved.
 */
export function buildAtlasText(images: CompiledImage[]): string {
  return writeAtlasText(
    images.map((img) => ({
      name: img.page,
      width: img.width,
      height: img.height,
      regions: [
        {
          name: img.region,
          x: 0,
          y: 0,
          width: img.width,
          height: img.height,
          offsetX: 0,
          offsetY: 0,
          originalWidth: img.width,
          originalHeight: img.height,
        },
      ],
    })),
  );
}
