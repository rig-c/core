import { existsSync, mkdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { buildPreview, buildPreviewPanes, PLAYER_LINE, type PreviewGate, type PreviewInput, type PreviewPage } from '../../preview.ts';
import { atlasPageNames } from '../../render.ts';
import { atlasPagePath } from '../../render_shared.ts';
import { CLI_DEFAULT_PROFILE, reportLines, validate } from '../../validate.ts';
import { spelledDir } from '../../written_path.ts';
import { modelTextBeside, readAnimationFlag, readVersion, resolveBuild, resolveViewable, spinePairOf, STAGELESS_FRAMING, UsageError } from '../shared.ts';
import { skeletonAnimationNames } from './candidate_animations.ts';

/**
 * Does this skeleton declare a setup stage — a numeric width AND height?
 *
 * Read off the file's header for `preview`, which never loads one; `render`
 * reads the same statement off its candidate (`SkeletonFacts.declaresStage`:
 * the header again on a rigc build the core poses, the loaded `SkeletonData`
 * on an export). Both are the same two fields, because
 * `SkeletonJson` copies them across unconditionally (`SkeletonJson.js:70-73`),
 * so a header that omits them leaves `undefined` on a field typed `number`.
 */
function declaresSetupStage(header: { width?: unknown; height?: unknown }): boolean {
  return typeof header.width === 'number' && typeof header.height === 'number';
}

/** The `skeleton` block of a skeleton file's text, or an empty one where it has none. */
function skeletonHeaderOf(skeletonText: string): { width?: unknown; height?: unknown } {
  const root = JSON.parse(skeletonText) as { skeleton?: { width?: unknown; height?: unknown } };
  return root.skeleton ?? {};
}

/**
 * The gate's reading of one candidate, taken the way `rigc validate <dir>`
 * takes it (issue #837).
 *
 * ⭐ The same call `cmdValidate` makes on a bare directory: the two texts, the
 * atlas's own directory, the default profile, the build's model document
 * where the one beside the skeleton is its own (`modelTextBeside`, issue #907
 * — the stage A14 and A19 read), and nothing a directory cannot supply — no
 * rig spec, no declared durations, no second compile. So `A09` and
 * `A18` report SKIP here exactly as they do there, and the line is the line
 * that command prints for these files, not the one `build` printed for the
 * compile that wrote them. Measured on every run, because the page must not
 * carry a figure this run did not measure.
 */
function previewGate(skeletonPath: string, skeletonText: string, atlasText: string, atlasDir: string): PreviewGate {
  const modelText = modelTextBeside(skeletonPath, skeletonText);
  const lines = reportLines(validate({ skeletonText, atlasText, atlasDir: spelledDir(atlasDir), ...(modelText === undefined ? {} : { modelText }), profile: CLI_DEFAULT_PROFILE }));
  const refusal = lines.find((line) => line.startsWith('  FAIL  '));
  return {
    // `reportLines` ends on the summary by construction; the gutter is the
    // report's layout, not part of what the gate said.
    summary: lines[lines.length - 1].replace(/^ {2}\.\. {4}/, ''),
    refusal: refusal === undefined ? null : refusal.trimStart(),
  };
}

/**
 * preview — the artifact playing in Esoteric's own web player, as one file.
 *
 * ⚠️ Nothing is rasterised here and nothing is decoded. The pages go into the
 * page as the bytes they are on disk, so a preview works for any PNG a BROWSER
 * can draw rather than for the ones our own decoder reads — which is the right
 * direction for the command whose whole job is "just show me".
 */
export function cmdPreview(flags: Record<string, string>, candidates: string[]): void {
  const several = candidates.length > 1;
  // `--atlas` names ONE atlas, and with several skeletons there is no
  // unambiguous thing it could mean — the refusal `vote` makes, for the reason
  // it makes it.
  if (several && flags.atlas !== undefined) {
    throw new UsageError(
      `--atlas names one atlas and ${candidates.length} --candidate were given; each candidate's atlas has to sit ` +
        'beside its skeleton, which is what `build --out` leaves behind',
    );
  }
  const found = several
    ? candidates.map((target) => {
        const { skeletonPath, atlasPath, atlasDir } = spinePairOf(resolveBuild(target, undefined));
        return { target, skeletonPath, atlasPath, atlasDir };
      })
    : [{ target: flags.candidate, ...resolveViewable(flags) }];
  // ⚠️ By the FILE each one resolves to, not by the text typed: `build/` and
  // `build/skeleton.json` are two spellings of one candidate, and so are
  // `/tmp/x` and `/private/tmp/x` on a machine where one is a link to the other
  // — `resolve` alone left that pair unrefused, measured on macOS. A page
  // showing one skeleton twice is two panes that look like a comparison of
  // nothing. (`vote` accepts a repeat today, exit 0; that is its own card.)
  const identities = found.map((f) => realpathSync(f.skeletonPath));
  for (let i = 1; i < found.length; i++) {
    const first = identities.indexOf(identities[i]);
    if (first < i) {
      throw new UsageError(
        `--candidate ${JSON.stringify(found[i].target)} is ${identities[i]}, which --candidate ` +
          `${JSON.stringify(found[first].target)} already names (candidates ${first + 1} and ${i + 1}); a pane per ` +
          'candidate would show the same skeleton twice',
      );
    }
  }

  // Every candidate's texts and animation are read before a line is printed,
  // so a refusal about any of them comes before the report, as it always has.
  const loaded = found.map((f, i) => {
    const skeletonText = readFileSync(f.skeletonPath, 'utf8');
    const atlasText = readFileSync(f.atlasPath, 'utf8');
    const animations = skeletonAnimationNames(skeletonText, f.skeletonPath);
    let chosen: string | undefined;
    try {
      chosen = readAnimationFlag(flags, animations);
    } catch (err) {
      // With several candidates the refusal has to say WHICH one lacks it.
      if (several && err instanceof UsageError) {
        throw new UsageError(`candidate ${i + 1} (${f.skeletonPath}): ${err.message}`);
      }
      throw err;
    }
    return { ...f, skeletonText, atlasText, animations, chosen };
  });

  // A directory for --out is taken as "put the default name in here", because
  // `--out render/` is what the sibling command means by the same flag and a
  // preview written OVER a directory is not a recoverable mistake.
  const target = resolve(flags.out ?? 'preview.html');
  const out = existsSync(target) && statSync(target).isDirectory() ? join(target, 'preview.html') : target;
  const version = readVersion();

  console.log('rigc preview');
  const inputs: PreviewInput[] = loaded.map((candidate, i) => {
    const { skeletonPath, atlasPath, atlasDir, skeletonText, atlasText, animations, chosen } = candidate;
    if (several) console.log(`  ..    pane ${i + 1} of ${loaded.length}`);
    console.log(`  ..    skeleton ${skeletonPath}`);
    console.log(`  ..    atlas    ${atlasPath}`);
    const pages: PreviewPage[] = atlasPageNames(atlasText).map((name) => {
      const path = atlasPagePath(atlasDir, name);
      if (!existsSync(path)) {
        throw new UsageError(
          `the atlas declares page "${name}", which resolves to ${path} and is not there — ` +
            'a page a preview cannot embed is a page the player could not have loaded either',
        );
      }
      return { name, bytes: readFileSync(path) };
    });
    for (const page of pages) {
      console.log(`  ..    page     ${page.name.padEnd(28)} ${(page.bytes.length / 1024).toFixed(1)} KiB`);
    }
    if (!declaresSetupStage(skeletonHeaderOf(skeletonText))) console.log(`  ..    ${STAGELESS_FRAMING.preview}`);
    const gate = previewGate(skeletonPath, skeletonText, atlasText, atlasDir);
    console.log(`  ..    gate     ${gate.summary}`);
    if (gate.refusal !== null) {
      console.log(
        `  ..    gate     refused — ${gate.refusal}. Previewed anyway: looking at a red build is what preview is ` +
          'for, and the page header says the same',
      );
    }
    return {
      skeletonText,
      atlasText,
      pages,
      animation: chosen ?? animations[0] ?? null,
      animations,
      label: skeletonPath,
      version,
      gate,
    };
  });

  const html = several ? buildPreviewPanes(inputs, version) : buildPreview(inputs[0]);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, html);
  const pageCount = inputs.reduce((n, input) => n + input.pages.length, 0);
  console.log(
    several
      ? `  ..    embedded ${pageCount} page(s) + ${inputs.length} skeletons and atlases as data URIs, one pane each; ` +
          `the player itself loads from unpkg (@${PLAYER_LINE}), so the first open needs a network`
      : `  ..    embedded ${pageCount} page(s) + the skeleton and atlas as data URIs; ` +
          `the player itself loads from unpkg (@${PLAYER_LINE}), so the first open needs a network`,
  );
  console.log(`rigc: wrote ${out}  (${(html.length / 1024).toFixed(1)} KiB — open it in a browser)`);
}
