import { mkdtempSync, existsSync, readFileSync, writeFileSync, mkdirSync, rmSync, cpSync, readdirSync, realpathSync } from 'node:fs';
import { join, basename } from 'node:path';
import { harnessTemp } from '../../support/harness-temp.ts';
import { probeDetail, firstFew } from '../../support/report.ts';
import { stagelessOptionsFor } from '../../support/loose-packed-probes.ts';
import { runCli } from '../../support/run-cli.ts';
import { floorProbes } from '../../support/floor-probes.ts';
import { packWithFirstPageReplaced, minimalWebp } from '../../support/atlas-fixture-probes.ts';
import { OVERLAY, ARTICULATED, type Options, optsForFixture } from '../../support/legacy-fixtures.ts';
import { readPngInfo } from '../../../src/png.ts';
import { halvedMeshPacks, explainHalvedMesh } from '../../support/halved-mesh-probes.ts';
import { buildRootIn } from '../../support/omission-builds.ts';
import { compile } from '../../../src/compile.ts';
import { stageFieldsOf } from '../../support/skeleton-probes.ts';

/** The report's `meshes` block, from its heading to the next blank line — where every figure off a texel lands. */
function meshesBlock(stdout: string): string {
  const at = stdout.indexOf('\nmeshes\n');
  if (at < 0) return '';
  const end = stdout.indexOf('\n\n', at + 1);
  return stdout.slice(at + 1, end < 0 ? undefined : end);
}

function pageControls(say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  // --- CLI84-CLI85: `diff --as`, the flag and the heading it moves (#720) ----
  //
  // The pair is one flag seen from its two ends. `CLI84` is what a caller who
  // spells it like `check`'s — one bare name — is told, and `CLI85` is what the
  // report then prints when the pairing is right. Both run the real subprocess
  // for `CLI71`'s reason: the wording an agent meets is the printed page, not
  // the string in the source.
  //
  // ⛔ No corpus: `gallery/walk` is the one shipped example with exactly ONE
  // animation, which is what makes the two sides pair by position with no flag
  // at all — so the second case measures the heading the feature adds rather
  // than the flag that is optional beside it.
  {
    const dir = mkdtempSync(join(harnessTemp(), 'rigc-diff-as-'));
    const built = join(dir, 'built');
    const build = runCli(['build', '--rig', 'gallery/walk/rig.json', '--motion', 'gallery/walk/motion.json', '--out', built]);
    const skeletonPath = join(built, 'skeleton.json');
    const renamedPath = join(dir, 'renamed.json');
    let was: string[] = [];
    let now: string[] = [];
    if (build.status === 0 && existsSync(skeletonPath)) {
      const skeleton = JSON.parse(readFileSync(skeletonPath, 'utf8')) as Record<string, unknown>;
      const animations = (skeleton.animations ?? {}) as Record<string, unknown>;
      was = Object.keys(animations);
      now = was.map((_, i) => `shot0${i + 1}`);
      skeleton.animations = Object.fromEntries(was.map((name, i) => [now[i], animations[name]]));
      writeFileSync(renamedPath, `${JSON.stringify(skeleton, null, 2)}\n`);
    }
    const ready = build.status === 0 && was.length === 1;

    const bare = runCli(['diff', renamedPath, skeletonPath, '--as', now[0] ?? 'shot01']);
    const bareLine = bare.stderr.split('\n')[0];
    say(
      'CLI84_A_ONE_NAME_AS_IS_REFUSED_WITH_THE_PAIR_IT_TAKES_AND_THE_ROSTERS_EITHER_SIDE',
      ready &&
        bare.status === 2 &&
        bareLine.includes('<candidate>=<reference>') &&
        bareLine.includes(now[0]) &&
        bareLine.includes(was[0]),
      ready
        ? `exit=${String(bare.status)} stderr=${JSON.stringify(bareLine.slice(0, 160))}`
        : `the fixture build exited ${String(build.status)} with ${was.length} animation(s), so this case could not run`,
      '`check --as <name>` takes one name and `diff --as` cannot: it compares two skeletons, either of which may ' +
        'have its own name for the shot, so a caller who carries the habit over from one command to the other has ' +
        'to be told which spelling this one takes and what each side is called',
    );

    const paired = runCli(['diff', renamedPath, skeletonPath]);
    const heading =
      paired.stdout.split('\n').find((line) => line.trim().startsWith('animations (name-agnostic)')) ?? '';
    const namesLine = paired.stdout.split('\n').find((line) => /^\s+\S+\s+names\s/.test(line) && line.includes('0.000')) ?? '';
    say(
      'CLI85_THE_HUMAN_REPORT_HEADS_THE_PAIRED_BLOCK_AND_SAYS_HOW_IT_PAIRED',
      ready &&
        paired.status === 0 &&
        heading.includes('mean 1.000') &&
        heading.includes('paired by position') &&
        heading.includes(`${now[0]}=${was[0]}`) &&
        namesLine !== '',
      ready
        ? `exit=${String(paired.status)} heading=${JSON.stringify(heading.trim().slice(0, 170))}`
        : `the fixture build exited ${String(build.status)} with ${was.length} animation(s), so this case could not run`,
      'a block whose figures depend on a pairing, printed without the pairing beside it, is a measurement of ' +
        'something the reader cannot name — and the heading is where a reader of the console table meets it',
    );
    rmSync(dir, { recursive: true, force: true });
  }

  // --- CLI86-CLI87: a page that is not a PNG, at the commands that open one (#732)
  //
  // The gate's half is PKR49–PKR54. These are the commands that open a page
  // without the gate in front of them — `render` poses the pack, `explain
  // --atlas-in` compiles against it, and a loose build reads each part as the
  // page it becomes — and each of them printed a stack trace out of the reader
  // on the branch point, one line of rigc's source above the message.
  {
    const stackOf = (stderr: string): string[] => stderr.split('\n').filter((line) => /^\s+at /.test(line));
    const webpPack = packWithFirstPageReplaced((_png, page) => minimalWebp(page.width, page.height));
    const honestPack = packWithFirstPageReplaced((png) => png);
    const renderRoot = mkdtempSync(join(harnessTemp(), 'rigc-page-bytes-render-'));
    const honestRender = runCli(['render', '--candidate', honestPack.dir, '--out', join(renderRoot, 'honest')]);
    const webpRender = runCli(['render', '--candidate', webpPack.dir, '--out', join(renderRoot, 'webp')]);
    const firstError = webpRender.stderr.split('\n').find((line) => line.startsWith('rigc')) ?? '';
    const renderProbes = [
      ...(honestRender.status === 0 ? [] : [`the pack with its real page did not render (exit ${String(honestRender.status)})`]),
      ...(webpRender.status === 1 ? [] : [`render exited ${String(webpRender.status)} on the WebP page, where a file refusal is 1`]),
      ...(firstError.startsWith(`rigc: ${webpPack.pagePath} is a WebP image`) ? [] : [`render's refusal reads ${JSON.stringify(firstError.slice(0, 160))}`]),
      ...firstFew(stackOf(webpRender.stderr).map((line) => `a stack frame reached the author: ${line.trim()}`), 'frame(s)'),
    ];
    const renderHeld = renderProbes.length === 0;
    say(
      'CLI86_RENDER_NAMES_A_PAGE_THAT_IS_NOT_A_PNG_BY_PATH_AND_FORMAT_WITHOUT_A_STACK',
      renderHeld,
      probeDetail(
        renderHeld,
        renderProbes,
        `the real pack renders; the WebP one exits ${String(webpRender.status)} on one line naming the page's path ` +
          'and its format, with no stack frame',
      ),
      'render reads every page to draw it, and on the branch point it said `cannot decode PNG …: unexpected end of ' +
        'file` under the source line that threw it — an inflate error about a file that was never a PNG',
    );

    // A loose part, copied out of the fixture so the fixture itself is untouched.
    const looseRoot = mkdtempSync(join(harnessTemp(), 'rigc-page-bytes-loose-'));
    cpSync(OVERLAY.dir, looseRoot, { recursive: true });
    const looseParts = readdirSync(join(looseRoot, 'parts')).filter((name) => name.endsWith('.png')).sort();
    const loosePart = looseParts.length === 0 ? null : join(looseRoot, 'parts', looseParts[0]);
    if (loosePart !== null) {
      const info = readPngInfo(loosePart);
      writeFileSync(loosePart, minimalWebp(info.width, info.height));
    }
    const inCopy = (path: string): string => join(looseRoot, basename(path));
    const looseBuild = runCli([
      'build', '--rig', inCopy(OVERLAY.rigPath), '--motion', inCopy(OVERLAY.motionPath),
      '--manifest', inCopy(OVERLAY.manifestPath), '--out', join(looseRoot, 'out'),
    ]);
    const explained = runCli([
      'explain', '--rig', OVERLAY.rigPath, '--motion', OVERLAY.motionPath, '--manifest', OVERLAY.manifestPath,
      '--atlas-in', webpPack.atlasPath, '--out', join(renderRoot, 'explain'),
    ]);
    const openProbes = [
      ...(loosePart === null ? ['the fixture has no loose part to replace, so the loose route was not measured'] : []),
      ...(looseBuild.status === 1 ? [] : [`the loose build exited ${String(looseBuild.status)}`]),
      ...(loosePart !== null && looseBuild.stderr.includes('rigc compile error: image "parts/') && looseBuild.stderr.includes(`${loosePart} is a WebP image`)
        ? []
        : [`the loose build's refusal reads ${JSON.stringify(looseBuild.stderr.split('\n').find((l) => l.startsWith('rigc')) ?? looseBuild.stderr.slice(0, 160))}`]),
      ...(existsSync(join(looseRoot, 'out', 'skeleton.json')) ? ['the loose build wrote a skeleton anyway'] : []),
      ...(explained.status === 1 ? [] : [`explain --atlas-in exited ${String(explained.status)}`]),
      // `explain` reads the pack it was handed through its links (issue #1773), and names it where it read it.
      ...(explained.stderr.includes(`rigc compile error: --atlas-in ${realpathSync(webpPack.atlasPath)}`) && explained.stderr.includes(`${realpathSync(webpPack.pagePath)} is a WebP image`)
        ? []
        : [`explain's refusal reads ${JSON.stringify(explained.stderr.split('\n').find((l) => l.startsWith('rigc')) ?? explained.stderr.slice(0, 160))}`]),
      ...firstFew(
        [...stackOf(looseBuild.stderr), ...stackOf(explained.stderr)].map((line) => `a stack frame reached the author: ${line.trim()}`),
        'frame(s)',
      ),
    ];
    const openHeld = openProbes.length === 0;
    say(
      'CLI87_EXPLAIN_ATLAS_IN_AND_A_LOOSE_BUILD_NAME_THE_FILE_THAT_IS_NOT_A_PNG_AS_A_COMPILE_ERROR',
      openHeld,
      probeDetail(
        openHeld,
        openProbes,
        `a loose part replaced by a WebP refuses the build as a compile error naming the image, the path and the ` +
          `format, exit ${String(looseBuild.status)} and nothing written; explain --atlas-in against the WebP pack ` +
          `refuses the same way, exit ${String(explained.status)}; no stack frame in either`,
      ),
      '`explain` compiles exactly what `build` compiles, so the naming has to reach it through the compiler rather ' +
        'than be repeated in it — and a loose part is the page of the atlas the default route emits, so it is the ' +
        'same file question asked one step earlier',
    );
    for (const root of [renderRoot, looseRoot, webpPack.dir, honestPack.dir]) rmSync(root, { recursive: true, force: true });
  }

  // --- CLI88-CLI90: `explain` on a page that is not its declared size (#750) ---
  //
  // `explain` never gates, so on a pack whose PNG is not the size its atlas
  // declares nothing stood between the region lift and the figures it printed:
  // the lift addresses the page at the atlas's coordinates, and on such a file
  // those are another part of the picture. The gate's half of the same fact is
  // `A06` (PKR45–PKR48); these are the report's. The contour, which cannot be
  // withheld, is PKR55's.
  {
    const packs = halvedMeshPacks();
    if (typeof packs === 'string') {
      console.log(`  SKIP  the explain page-grid cases (CLI88, CLI89, CLI90) did not run: ${packs}.`);
    } else {
      const lines = (stdout: string): string[] => stdout.split('\n');
      const fanLine = (stdout: string): string => lines(stdout).find((line) => /^  fan +authored /.test(line)) ?? '';
      const figureLines = (stdout: string): string[] =>
        lines(stdout).filter((line) => /covers \d+\.\d+% of the art|\d+ of \d+ vertices sample a texel/.test(line));

      // CLI88 — the card's own case: the page is named, and no figure taken off it is printed.
      const half = explainHalvedMesh(packs, packs.rigs.measured, packs.half);
      const heading = (said: string): string => `  ..    ${said}: every figure below taken off this page's texels is withheld`;
      const withheld = lines(half.stdout).filter((line) => line.includes('not measured: page "'));
      const halfProbes = [
        ...(half.status === 0 ? [] : [`explain exited ${String(half.status)} on the half-resolution pack: ${half.stderr.slice(0, 160)}`]),
        ...packs.said
          .filter((said) => !half.stdout.includes(heading(said)))
          .map((said) => `no line names the page the way A06 does, at the top of the report: ${said}`),
        ...(fanLine(half.stdout).includes(`fit not measured: ${packs.said[0]}`)
          ? []
          : [`the authored mesh's line does not withhold its fit by the page: ${JSON.stringify(fanLine(half.stdout).slice(0, 160))}`]),
        ...(half.stdout.includes(`the count of vertices on undrawn texels is not measured: ${packs.said[0]}`)
          ? []
          : ["the grid's depth block does not withhold its undrawn count by the page"]),
        ...firstFew(
          figureLines(half.stdout).map((line) => `a figure taken off the page's texels was printed: ${line.trim().slice(0, 160)}`),
          'line(s)',
        ),
        ...floorProbes(
          [[withheld.length, 2, `${withheld.length} line(s) withhold a figure by the page`]],
          'the fixture carries one mesh whose fit is measured and one whose depth count is, so fewer means one of ' +
            'the two readers was not reached at all',
        ),
      ];
      const halfHeld = halfProbes.length === 0;
      say(
        'CLI88_EXPLAIN_NAMES_A_PAGE_THAT_IS_NOT_ITS_DECLARED_SIZE_AND_PRINTS_NO_FIGURE_TAKEN_OFF_ITS_TEXELS',
        halfHeld,
        probeDetail(
          halfHeld,
          halfProbes,
          `explain exits ${String(half.status)} on the half-resolution pack, names ${packs.said.length} page(s) with ` +
            `both sizes and both ratios where the report starts, and withholds ${withheld.length} figure(s) by the ` +
            'page where they would have stood; no fit and no undrawn count is printed',
        ),
        'on the branch point this report printed a fit of 68.49% reaching 76.24px, and a depth sheet with 12 of 12 ' +
          'vertices on undrawn texels, for parts that measure 100.00%, 16.00px and 10 of 12 on the page they were ' +
          'packed from — and no line said why. The report is the UI too',
      );

      // CLI89 — the positive control: a pack whose page is its declared size is read through the same texels as
      // the loose parts it was packed from, so its mesh block is the loose route's, figure for figure.
      const declared = explainHalvedMesh(packs, packs.rigs.measured, packs.declared);
      const viaLoose = explainHalvedMesh(packs, packs.rigs.measured, null);
      const declaredMeshes = meshesBlock(declared.stdout);
      const looseMeshes = meshesBlock(viaLoose.stdout);
      const declaredProbes = [
        ...(declared.status === 0 && viaLoose.status === 0
          ? []
          : [`explain exited ${String(declared.status)} on the declared-size pack and ${String(viaLoose.status)} on the loose parts`]),
        ...(declaredMeshes !== '' && declaredMeshes === looseMeshes
          ? []
          : [
              `the declared-size pack's mesh block is not the loose parts': ${JSON.stringify(declaredMeshes.slice(0, 120))} ` +
                `against ${JSON.stringify(looseMeshes.slice(0, 120))}`,
            ]),
        ...firstFew(
          lines(declared.stdout)
            .filter((line) => line.includes('not measured: page "') || line.includes("taken off this page's texels"))
            .map((line) => `a page-grid line on a page that is its declared size: ${line.trim().slice(0, 140)}`),
          'line(s)',
        ),
        ...floorProbes(
          [[figureLines(declared.stdout).length, 2, `${figureLines(declared.stdout).length} figure line(s) printed`]],
          'both readers the half-resolution case withholds have to print here, or the comparison is between two ' +
            'blocks that measured nothing',
        ),
      ];
      const declaredHeld = declaredProbes.length === 0;
      say(
        'CLI89_A_PACK_WHOSE_PAGE_IS_ITS_DECLARED_SIZE_PRINTS_THE_FIGURES_THE_LOOSE_PARTS_MEASURE',
        declaredHeld,
        probeDetail(
          declaredHeld,
          declaredProbes,
          `the declared-size pack's mesh block is the loose parts', ${figureLines(declared.stdout).length} figure ` +
            'line(s) and all, and no line anywhere in its report withholds anything',
        ),
        'withholding is only worth having if a page that is the size it says is left exactly alone — and "exactly" ' +
          'is measurable here, because a truthful pack lifts the same texels the loose parts hold',
      );

      // CLI90 — the honest restatement is measured, not withheld.
      const honest = explainHalvedMesh(packs, packs.rigs.fan, packs.honest);
      const fullFan = explainHalvedMesh(packs, packs.rigs.fan, packs.declared);
      const coverageOf = (stdout: string): string | null => /covers (\d+\.\d+)% of the art/.exec(fanLine(stdout))?.[1] ?? null;
      const honestProbes = [
        ...(honest.status === 0 ? [] : [`explain exited ${String(honest.status)} on the \`scale:\` pack: ${honest.stderr.slice(0, 160)}`]),
        ...(coverageOf(honest.stdout) === null ? [`the \`scale:\` pack's fan line prints no fit: ${JSON.stringify(fanLine(honest.stdout).slice(0, 160))}`] : []),
        ...(coverageOf(honest.stdout) === coverageOf(fullFan.stdout)
          ? []
          : [`the \`scale:\` pack reads coverage ${String(coverageOf(honest.stdout))}% where the declared-size pack reads ${String(coverageOf(fullFan.stdout))}%`]),
        ...firstFew(
          lines(honest.stdout)
            .filter((line) => line.includes('not measured: page "') || line.includes("taken off this page's texels"))
            .map((line) => `a page-grid line on the re-declared pack: ${line.trim().slice(0, 140)}`),
          'line(s)',
        ),
      ];
      const honestHeld = honestProbes.length === 0;
      say(
        'CLI90_THE_SCALE_RESTATEMENT_OF_THE_SAME_FILE_IS_MEASURED_AND_NOT_WITHHELD',
        honestHeld,
        probeDetail(
          honestHeld,
          honestProbes,
          `the half-resolution file under the \`size:\`/\`scale:\` pair A06 prints reads the fan at ` +
            `${String(coverageOf(honest.stdout))}% coverage, as the declared-size pack does, and nothing is withheld`,
        ),
        'the repair the refusal hands over has to bring the figures back, or withholding would be a second ' +
          'refusal with no way out. Coverage and not overshoot is compared here: the overshoot is measured on the ' +
          "page's own texels, and whether its drawing-pixel figure matches is CLI94's question",
      );
    }
    if (typeof packs !== 'string') rmSync(packs.dir, { recursive: true, force: true });
  }


  // --- CLI91–CLI93: the stageless skeleton through the commands (issue #714) -
  //
  //   CLI91  ingest   exit 0, no BLOCK line, the absence written as the null pair
  //   CLI92  render   one line saying the framing is the posed extent; frames
  //                   byte-identical to the staged twin's; no such line on it
  //   CLI93  preview  the same line for the player; none on the staged twin
  //
  // The twin is the articulated fixture compiled twice, once as it is (its crop
  // is its stage) and once stating the absence, so the two artifacts differ in
  // the header and nowhere else (S90 measures that).
  {
    const root = buildRootIn(ARTICULATED.dir, 'rigc-cli-stageless-');
    const stagedOpts: Options = { ...optsForFixture(ARTICULATED), outDir: join(root, 'staged') };
    mkdirSync(stagedOpts.outDir, { recursive: true });
    const stagelessOpts = stagelessOptionsFor(ARTICULATED, root, 'stageless');
    for (const opts of [stagedOpts, stagelessOpts]) {
      const result = compile(opts);
      writeFileSync(join(opts.outDir, 'skeleton.json'), result.skeletonText);
      writeFileSync(join(opts.outDir, 'skeleton.atlas'), result.atlasText);
    }
    const outputLines = (stdout: string): string[] => stdout.split('\n');
    const framingLines = (stdout: string): string[] => outputLines(stdout).filter((line) => /^ {2}\.\. {4}framing /.test(line));

    // An omitted coordinate must not silently become an authored zero.
    const stageSource = join(stagelessOpts.outDir, 'skeleton.json');
    const stageFaults: string[] = [];
    for (const [index, stage] of [',0,640,480', '0, ,640,480', '0,0,,480', '0,0,640,'].entries()) {
      const out = join(root, `missing-stage-${index}`);
      const result = runCli(['ingest', stageSource, '--out', out, '--art', 'none', '--stage', stage]);
      const expected = `rigc: --stage is ${JSON.stringify(stage)}; give four numbers, x,y,width,height`;
      if (result.status !== 2 || result.stderr.split('\n')[0] !== expected || existsSync(out)) {
        stageFaults.push(`${JSON.stringify(stage)}: exit ${result.status}, wrote output=${existsSync(out)}, ${result.stderr.slice(0, 160)}`);
      }
    }
    const explicit = runCli(['ingest', stageSource, '--out', join(root, 'explicit-stage'), '--art', 'none', '--stage', '0, 0,640,480']);
    if (explicit.status !== 0) stageFaults.push(`explicit zero exited ${explicit.status}: ${explicit.stderr.slice(0, 160)}`);
    say('CLI130_INGEST_REQUIRES_EVERY_STAGE_COORDINATE', stageFaults.length === 0,
      probeDetail(stageFaults.length === 0, stageFaults, 'four missing fields refused before writing, explicit zeros accepted'),
      'an empty field carries no coordinate, even though converting an empty string to a number yields zero');

    // CLI91
    const specs = join(root, 'specs');
    const ingested = runCli(['ingest', join(stagelessOpts.outDir, 'skeleton.json'), '--out', specs, '--art', 'none']);
    const writtenRig = existsSync(join(specs, 'rig.json'))
      ? ((JSON.parse(readFileSync(join(specs, 'rig.json'), 'utf8')) as Record<string, unknown>).skeleton as Record<string, unknown> | undefined)
      : undefined;
    const blockLines = outputLines(ingested.stdout).filter((line) => /^ {2}BLOCK /.test(line));
    const ingestProbes = [
      ...(stageFieldsOf(readFileSync(join(stagelessOpts.outDir, 'skeleton.json'), 'utf8')).length === 0
        ? []
        : ['the stageless build carries a stage field, so ingest was not handed the shape this case is about']),
      ...(ingested.status === 0 ? [] : [`rigc ingest exited ${String(ingested.status)}: ${ingested.stderr.slice(0, 160)}`]),
      ...blockLines.map((line) => `a blocker was printed: ${line.trim().slice(0, 140)}`),
      ...(writtenRig?.width === null && writtenRig?.height === null
        ? []
        : [`the written rig spec's skeleton is ${JSON.stringify(writtenRig)}, not the stated absence`]),
    ];
    const ingestHeld = ingestProbes.length === 0;
    say(
      'CLI91_INGEST_OF_A_STAGELESS_SKELETON_EXITS_ZERO_AND_WRITES_THE_ABSENCE',
      ingestHeld,
      probeDetail(
        ingestHeld,
        ingestProbes,
        `rigc ingest on the stageless build exited 0 with no BLOCK line, and rig.json states skeleton ` +
          `${JSON.stringify(writtenRig)}`,
        (count) => `${count} thing(s) the command did not do:`,
      ),
      'the exit code is what a census counts, so the absence has to leave it at 0 at the command and not only in ' +
        'the function IG06 calls — a blocker there was the exam\'s round trip failing on every production file',
    );

    // CLI92
    const renderedStaged = runCli(['render', '--candidate', stagedOpts.outDir, '--out', join(root, 'render-staged')]);
    const renderedStageless = runCli(['render', '--candidate', stagelessOpts.outDir, '--out', join(root, 'render-stageless')]);
    const frameFiles = (dir: string): string[] =>
      existsSync(dir)
        ? readdirSync(dir, { recursive: true })
            .map(String)
            .filter((file) => file.endsWith('.png'))
            .sort()
        : [];
    const stagedFrames = frameFiles(join(root, 'render-staged'));
    const stagelessFrames = frameFiles(join(root, 'render-stageless'));
    const renderProbes = [
      ...(renderedStaged.status === 0 && renderedStageless.status === 0
        ? []
        : [`render exited ${String(renderedStaged.status)} (staged) and ${String(renderedStageless.status)} (stageless)`]),
      ...(framingLines(renderedStageless.stdout).length === 1
        ? []
        : [`the stageless render printed ${framingLines(renderedStageless.stdout).length} framing line(s), not 1`]),
      ...framingLines(renderedStageless.stdout)
        .filter((line) => !line.includes('posed extent') || !line.includes('declares no stage'))
        .map((line) => `the framing line does not say the posed extent stands for no stage: ${line.trim()}`),
      ...(framingLines(renderedStaged.stdout).length === 0 ? [] : ['the staged render printed a framing line too']),
      ...(stagedFrames.length > 0 && stagedFrames.join('|') === stagelessFrames.join('|')
        ? []
        : [`the two renders wrote ${stagedFrames.length} and ${stagelessFrames.length} frame file(s) under different names`]),
      ...stagedFrames
        .filter((file) => existsSync(join(root, 'render-stageless', file)))
        .filter((file) => !readFileSync(join(root, 'render-staged', file)).equals(readFileSync(join(root, 'render-stageless', file))))
        .slice(0, 3)
        .map((file) => `${file} differs between the staged and the stageless render`),
    ];
    const renderHeld = renderProbes.length === 0;
    say(
      'CLI92_RENDER_OF_A_STAGELESS_SKELETON_SAYS_IT_FRAMES_THE_POSED_EXTENT_AND_DRAWS_THE_SAME_FRAMES',
      renderHeld,
      probeDetail(
        renderHeld,
        renderProbes,
        `${stagedFrames.length} frame file(s), byte-identical between the staged and the stageless render; the ` +
          `stageless run printed "${framingLines(renderedStageless.stdout)[0]?.trim() ?? ''}", the staged run no such line`,
        (count) => `${count} thing(s) the stageless render did not do:`,
      ),
      'issue #714 asks the framing to label the animated extent where a stage is absent, never a default. The ' +
        'frames are compared byte for byte because the label is only honest if nothing stood in for the stage — ' +
        'and the staged twin is held to printing nothing, so its output stays what it always was',
    );

    // CLI93
    const previewStaged = runCli(['preview', '--candidate', stagedOpts.outDir, '--out', join(root, 'staged.html')]);
    const previewStageless = runCli(['preview', '--candidate', stagelessOpts.outDir, '--out', join(root, 'stageless.html')]);
    const previewProbes = [
      ...(previewStaged.status === 0 && previewStageless.status === 0
        ? []
        : [`preview exited ${String(previewStaged.status)} (staged) and ${String(previewStageless.status)} (stageless)`]),
      ...(framingLines(previewStageless.stdout).length === 1
        ? []
        : [`the stageless preview printed ${framingLines(previewStageless.stdout).length} framing line(s), not 1`]),
      ...framingLines(previewStageless.stdout)
        .filter((line) => !line.includes('posed extent') || !line.includes('declares no stage'))
        .map((line) => `the framing line does not say the posed extent stands for no stage: ${line.trim()}`),
      ...(framingLines(previewStaged.stdout).length === 0 ? [] : ['the staged preview printed a framing line too']),
    ];
    const previewHeld = previewProbes.length === 0;
    say(
      'CLI93_PREVIEW_OF_A_STAGELESS_SKELETON_SAYS_THE_PLAYER_FRAMES_THE_POSED_EXTENT',
      previewHeld,
      probeDetail(
        previewHeld,
        previewProbes,
        `the stageless preview printed "${framingLines(previewStageless.stdout)[0]?.trim() ?? ''}", the staged one no such line`,
        (count) => `${count} thing(s) the stageless preview did not do:`,
      ),
      'the page states no viewport, so the Spine Web Player frames the animation it plays by its own posed ' +
        'bounds on every skeleton; on one with no stage that has to be said rather than left for a reader to ' +
        'guess which rectangle the page used',
    );
    rmSync(root, { recursive: true, force: true });
  }

  // --- CLI94–CLI96: a fit's overshoot is stated in the drawing's pixels (#762) ---
  //
  // `explain`'s fit line says `px`, and on a page that declares a `scale:` the
  // distance behind it was taken on the page's texels: one mesh over one
  // drawing read 16.00px on the declared-size page, 8.00px on its `scale: 0.5`
  // restatement and 32.00px on a `scale: 2` one. The figure is now the texel
  // distance over the stated scale, and the line names the grid it was taken
  // on. The relation is measured against the texels themselves: `halfParts`
  // hands the `scale: 0.5` page's own texels over as loose parts, a route with
  // no scale to divide by, so what the scaled page prints has to be that
  // figure over the scale — derived, not typed.
  {
    const packs = halvedMeshPacks();
    if (typeof packs === 'string') {
      console.log(`  SKIP  the overshoot-unit cases (CLI94, CLI95, CLI96) did not run: ${packs}.`);
    } else {
      const explainOn = (rig: string, images: string, atlasIn: string | null): ReturnType<typeof runCli> =>
        runCli([
          'explain', '--rig', rig, '--motion', packs.motionPath, '--images', images,
          ...(atlasIn === null ? [] : ['--atlas-in', atlasIn]),
          '--out', join(packs.dir, 'explain-unit'),
        ]);
      const lineOf = (stdout: string, slot: string, kind: string): string =>
        stdout.split('\n').find((line) => new RegExp(`^  ${slot} +${kind} `).test(line)) ?? '';
      const reachOf = (line: string): string | null => /reaching (\d+\.\d+)px past it/.exec(line)?.[1] ?? null;
      const gridClause = (scale: number): string =>
        `(the drawing's pixels, measured on the page's texels at scale: ${scale} — a texel is ${(1 / scale).toFixed(2)}px of the drawing)`;
      const anyGridClause = "measured on the page's texels at scale:";
      // The texel figure, off the route that has no scale: what the `scale: 0.5` page measures on, undivided.
      const texelFigure = (rig: string): number | string => {
        try {
          const result = compile({ rigPath: rig, motionPath: packs.motionPath, outDir: join(packs.dir, 'texels'), imagesDir: packs.halfParts });
          return result.meshes[0]?.overshoot ?? 'the loose texel parts compiled no fit';
        } catch (err) {
          return err instanceof Error ? err.message : String(err);
        }
      };
      const agreesWith = (printed: string | null, figure: number | string): boolean =>
        printed !== null && typeof figure === 'number' && printed === (figure / packs.ratio).toFixed(2);

      // CLI94 — the authored fan, on the two `scale:` pages and the declared-size one.
      const onDeclared = lineOf(explainOn(packs.rigs.fan, packs.parts, packs.declared).stdout, 'fan', 'authored');
      const coarse = explainOn(packs.rigs.fan, packs.parts, packs.honest);
      const fine = explainOn(packs.rigs.fan, packs.parts, packs.twice);
      const onCoarse = lineOf(coarse.stdout, 'fan', 'authored');
      const onFine = lineOf(fine.stdout, 'fan', 'authored');
      const fanTexels = texelFigure(packs.rigs.fan);
      const fanProbes = [
        ...(coarse.status === 0 && fine.status === 0
          ? []
          : [`explain exited ${String(coarse.status)} on the \`scale: ${packs.ratio}\` pack and ${String(fine.status)} on the \`scale: ${1 / packs.ratio}\` one`]),
        ...(reachOf(onDeclared) === null ? [`the declared-size pack's fan line prints no overshoot: ${JSON.stringify(onDeclared.slice(0, 160))}`] : []),
        ...(
          [
            [packs.ratio, onCoarse],
            [1 / packs.ratio, onFine],
          ] as const
        ).flatMap(([scale, line]) => [
          ...(reachOf(line) === reachOf(onDeclared)
            ? []
            : [`the \`scale: ${scale}\` page reads the fan ${String(reachOf(line))}px past its art where the declared-size page reads ${String(reachOf(onDeclared))}px`]),
          ...(line.includes(gridClause(scale))
            ? []
            : [`the \`scale: ${scale}\` page's fan line does not name the grid it was measured on: ${JSON.stringify(line.slice(0, 200))}`]),
        ]),
        ...(agreesWith(reachOf(onCoarse), fanTexels)
          ? []
          : [`the \`scale: ${packs.ratio}\` page's ${String(reachOf(onCoarse))}px is not its own texels' ${String(fanTexels)} over the scale`]),
        ...(onDeclared.includes(anyGridClause) ? [`the declared-size page names a texel grid: ${JSON.stringify(onDeclared.slice(0, 200))}`] : []),
      ];
      const fanHeld = fanProbes.length === 0;
      say(
        'CLI94_A_SCALE_PAGE_STATES_AN_AUTHORED_OVERSHOOT_IN_THE_DRAWINGS_PIXELS_AND_NAMES_THE_GRID_IT_WAS_TAKEN_ON',
        fanHeld,
        probeDetail(
          fanHeld,
          fanProbes,
          `the fan reaches ${String(reachOf(onDeclared))}px past its art on the declared-size page, ${String(reachOf(onCoarse))}px on ` +
            `\`scale: ${packs.ratio}\` and ${String(reachOf(onFine))}px on \`scale: ${1 / packs.ratio}\`, each scaled line naming its ` +
            `texel; the \`scale: ${packs.ratio}\` page's own texels read ${String(fanTexels)} undivided`,
        ),
        'the figure said `px` on every page and was counted in whichever grid it was taken on, so the same mesh ' +
          'over the same drawing read three different distances, and an author reading 8.00px against the art they ' +
          'drew would be off by the page\'s scale. The drawing\'s pixels are the unit every attachment size is in',
      );

      // CLI95 — the contour's figure is converted too, and the trace it measures is the page's own.
      // Since issue #779 the scaled page applies its spec's distances times its scale, so the spec that
      // traces there what `traced` traces on the loose texel parts is `traced`'s over the ratio.
      const tracedCoarse = explainOn(packs.rigs.coarseTraced, packs.parts, packs.honest);
      const onTracedCoarse = lineOf(tracedCoarse.stdout, 'blob', 'contour');
      const onTracedTexels = lineOf(explainOn(packs.rigs.traced, packs.halfParts, null).stdout, 'blob', 'contour');
      const onTracedDeclared = lineOf(explainOn(packs.rigs.traced, packs.parts, packs.declared).stdout, 'blob', 'contour');
      const blobTexels = texelFigure(packs.rigs.traced);
      const tracedProbes = [
        ...(tracedCoarse.status === 0 ? [] : [`explain exited ${String(tracedCoarse.status)} tracing the contour on the \`scale:\` page`]),
        ...(onTracedCoarse.includes(gridClause(packs.ratio))
          ? []
          : [`the contour's line does not name the grid it was measured on: ${JSON.stringify(onTracedCoarse.slice(0, 200))}`]),
        ...(agreesWith(reachOf(onTracedCoarse), blobTexels)
          ? []
          : [`the contour reads ${String(reachOf(onTracedCoarse))}px where its own texels read ${String(blobTexels)} — not that over the scale`]),
        ...[onTracedTexels, onTracedDeclared]
          .filter((line) => line === '' || line.includes(anyGridClause))
          .map((line) => `a route with no scale names a texel grid, or printed no contour line: ${JSON.stringify(line.slice(0, 200))}`),
      ];
      const tracedHeld = tracedProbes.length === 0;
      say(
        'CLI95_A_CONTOURS_OVERSHOOT_ON_A_SCALE_PAGE_IS_ITS_TEXEL_DISTANCE_OVER_THE_SCALE_AND_SAYS_SO',
        tracedHeld,
        probeDetail(
          tracedHeld,
          tracedProbes,
          `the contour on \`scale: ${packs.ratio}\` reads ${String(reachOf(onTracedCoarse))}px, its own texels ${String(blobTexels)} ` +
            `undivided, and the loose texel route and the declared-size page name no grid`,
        ),
        'a contour is traced on the texels the page has, so on a coarser `scale:` page its geometry is the coarser ' +
          'grid\'s and need not equal the declared-size page\'s — which is why the relation is held to the page\'s ' +
          'own texels, traced at the spec\'s distances times the scale (issue #779), and why the line has to say ' +
          'which grid it counted',
      );

      // CLI96 — `build`'s MESH line is the same fit in the same unit.
      const built = runCli([
        'build', '--rig', packs.rigs.fan, '--motion', packs.motionPath, '--images', packs.parts,
        '--atlas-in', packs.honest, '--out', join(packs.dir, 'build-unit'),
      ]);
      const meshLine = built.stdout.split('\n').find((line) => /^  MESH  fan +authored /.test(line)) ?? '';
      const fitOf = (line: string): string => line.slice(line.indexOf('covers '));
      const buildProbes = [
        ...(built.status === 0 ? [] : [`build exited ${String(built.status)} on the \`scale: ${packs.ratio}\` pack`]),
        ...(meshLine !== '' && onCoarse.includes('covers ') && fitOf(meshLine) === fitOf(onCoarse)
          ? []
          : [`the MESH line's fit ${JSON.stringify(fitOf(meshLine).slice(0, 200))} is not explain's ${JSON.stringify(fitOf(onCoarse).slice(0, 200))}`]),
      ];
      const buildHeld = buildProbes.length === 0;
      say(
        'CLI96_BUILDS_MESH_LINE_STATES_THE_SCALE_PAGES_FIT_AS_EXPLAIN_DOES',
        buildHeld,
        probeDetail(buildHeld, buildProbes, `build exits ${String(built.status)} and its MESH line reads ${JSON.stringify(fitOf(meshLine))}, explain's words`),
        'the two commands print one fit, and a unit fixed on one of them would leave the other printing the texel ' +
          'figure beside a green gate',
      );
    }
    if (typeof packs !== 'string') rmSync(packs.dir, { recursive: true, force: true });
  }
}

export { pageControls };
