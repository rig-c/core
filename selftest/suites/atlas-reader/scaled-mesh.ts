import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { ATLAS_EDIT_TWIN } from '../../support/atlas-fixture-probes.ts';
import { CONTOUR_MARGIN, CONTOUR_TOLERANCE } from '../../support/contour-probes.ts';
import { halvedMeshPacks, compileHalvedMesh, tracedRigWith } from '../../support/halved-mesh-probes.ts';
import { probeDetail, firstFew } from '../../support/report.ts';
import { runCli } from '../../support/run-cli.ts';
import { validate, threadedModel } from '../../support/supplier-journal.ts';
import { parseAtlasText } from '../../../src/atlas.ts';
import { compile } from '../../../src/compile.ts';
import { readPngInfo } from '../../../src/png.ts';
import { type CompileResult } from '../../../src/types.ts';

export function runScaledMesh(say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  // PKR55–PKR56: the region lift on a page that is not its declared size, at
  // the compiler (issue #750).
  //
  // `A06` judges the page (PKR45–PKR48). These are the readers under it that
  // take texels off the lift: a contour, whose outline IS those texels and so
  // cannot be withheld, and `build`'s `MESH` line, which prints a fit before
  // the gate runs.
  {
    const packs = halvedMeshPacks();
    if (typeof packs === 'string') {
      console.log(`  SKIP  the region-lift page-grid cases (PKR55, PKR56) did not run: ${packs}.`);
    } else {
      const A06 = 'A06_ATLAS_PAGE_SIZE_MATCHES_PNG';
      const compiled = (rig: string, atlasIn: string): CompileResult | string => {
        try {
          return compile({ rigPath: rig, motionPath: packs.motionPath, outDir: join(packs.dir, 'lift'), imagesDir: packs.parts, atlasInPath: atlasIn });
        } catch (err) {
          return err instanceof Error ? err.message : String(err);
        }
      };
      // `A06`'s own sentence for the half-resolution page, from the gate rather than from a copy of it.
      const full = compiled(packs.rigs.all, packs.declared);
      const gateSaid =
        typeof full === 'string'
          ? null
          : (validate({
              skeletonText: full.skeletonText,
              atlasText: readFileSync(packs.half, 'utf8'),
              atlasDir: dirname(packs.half),
              declaredDurations: full.declaredDurations,
              modelText: threadedModel(full, full.atlasText),
              rig: full.rig,
              profile: 'spine',
            }, ATLAS_EDIT_TWIN).failures.find((f) => f.assertion === A06)?.detail ?? null);

      // PKR55 — the contour is refused, with the gate's sentence, and the repair builds it.
      const traced = compiled(packs.rigs.traced, packs.half);
      // The repair is held on the spec a `scale: 0.5` page's texels can trace: since issue #779 the suite's
      // own spec is applied there in the drawing's pixels, which is under one texel, and CT12 and PKR60 hold
      // what that page does with it.
      const repaired = compiled(packs.rigs.coarseTraced, packs.honest);
      const liftProbes = [
        ...(typeof full === 'string' ? [`the declared-size pack does not compile: ${full}`] : []),
        ...(gateSaid === null ? [`${A06} raised no failure on the half-resolution page, so there is no sentence to compare`] : []),
        ...(typeof traced === 'string'
          ? [
              ...(traced.includes('a "contour" generator traces the part\'s own alpha, and "blob.png" is lifted off a packed page')
                ? []
                : [`the refusal is not the page-grid one: ${traced.slice(0, 160)}`]),
              ...(gateSaid !== null && traced.endsWith(gateSaid) ? [] : [`the refusal does not end with ${A06}'s sentence for the page`]),
            ]
          : ['a contour was traced off the half-resolution page and compiled']),
        ...(typeof repaired === 'string'
          ? [`the \`scale:\` restatement does not compile the same contour: ${repaired.slice(0, 160)}`]
          : repaired.meshes.some((m) => m.kind === 'contour')
            ? []
            : ['the `scale:` restatement compiled no contour mesh']),
      ];
      const liftHeld = liftProbes.length === 0;
      say(
        'PKR55_A_CONTOUR_ON_A_PAGE_THAT_IS_NOT_ITS_DECLARED_SIZE_IS_REFUSED_WITH_A06S_SENTENCE_AND_ITS_REPAIR_BUILDS',
        liftHeld,
        probeDetail(
          liftHeld,
          liftProbes,
          `the contour is refused as a compile error naming the part and ending with the ${String(gateSaid?.length ?? 0)}-` +
            `character sentence ${A06} prints for the page, and the same file under the \`scale:\` header that ` +
            'sentence names compiles it',
        ),
        'on the branch point the lift came back with no pixel above alpha 0 and the build said "there is no ' +
          'silhouette to trace" — a true sentence about the wrong texels, pointing at the art. A contour is its ' +
          'outline, so it cannot be withheld the way a fit is; and on `build` this refusal arrives before the gate ' +
          'would have said the same thing, which is why it carries the gate\'s sentence whole rather than a summary',
      );

      // PKR56 — `build` withholds the fit on its MESH line, says nothing of its own about the page, and A06 still refuses.
      const out = join(packs.dir, 'build');
      const built = runCli([
        'build', '--rig', packs.rigs.measured, '--motion', packs.motionPath, '--images', packs.parts,
        '--atlas-in', packs.half, '--out', out,
      ]);
      const meshLine = built.stdout.split('\n').find((line) => /^  MESH  fan +authored /.test(line)) ?? '';
      const buildProbes = [
        ...(built.status === 1 ? [] : [`build exited ${String(built.status)} on the half-resolution pack`]),
        // The page's NAME differs between the two by design — the gate reads the atlas this build emits, whose
        // pages are re-anchored relative to --out — so what is compared is everything the clause says after it.
        ...(built.stdout.split('\n').some((line) => line.startsWith(`  FAIL  ${A06}: page "`) && line.includes(packs.said[0].slice(packs.said[0].indexOf(' declares '))))
          ? []
          : [`${A06} does not refuse the page by the sizes and ratios the MESH line withholds by`]),
        ...(meshLine.includes(`fit not measured: ${packs.said[0]}`) && !meshLine.includes('covers ')
          ? []
          : [`the MESH line does not withhold the fit: ${JSON.stringify(meshLine.slice(0, 160))}`]),
        ...firstFew(
          built.stdout
            .split('\n')
            .filter((line) => line.includes("taken off this page's texels is withheld"))
            .map((line) => `build printed a page line of its own beside A06's: ${line.trim().slice(0, 120)}`),
          'line(s)',
        ),
        ...(existsSync(join(out, 'skeleton.json')) ? [`${join(out, 'skeleton.json')} was written`] : []),
      ];
      const buildHeld = buildProbes.length === 0;
      say(
        'PKR56_BUILD_WITHHOLDS_THE_FIT_ON_ITS_MESH_LINE_AND_LEAVES_THE_PAGE_TO_A06',
        buildHeld,
        probeDetail(
          buildHeld,
          buildProbes,
          `build exits ${String(built.status)}, ${A06} refuses the page, the MESH line withholds the fit by the same ` +
            'clause, no second statement of the page is printed, and nothing is written',
        ),
        '`build` prints its MESH lines before the gate, so the fit taken off the wrong texels reached the console ' +
          'there too, above the refusal that explained it. One statement of the page is the gate\'s; the MESH line ' +
          'only says which figure that statement costs',
      );
    }
    if (typeof packs !== 'string') rmSync(packs.dir, { recursive: true, force: true });
  }

  // --- PKR57–PKR59: a sheet made at the art's size, on a `scale:` page (#762) ---
  //
  // A depth sheet or a soft mask is read "in the part's own pixel grid", and on
  // a page that declares a `scale:` that grid was the page's texels — so the
  // sheet made beside the art, at the size the loose `image` is, was refused
  // on the very restatement `A06` prints, and a texel-sized one was accepted.
  // The part's grid is now the drawing's on every route: the sheet is compared
  // to `CompiledImage.width/height` and read at each vertex's texel position
  // over the stated scale. Every size below is read off a file or the atlas.
  {
    const packs = halvedMeshPacks();
    if (typeof packs === 'string') {
      console.log(`  SKIP  the sheet-grid cases (PKR57, PKR58, PKR59) did not run: ${packs}.`);
    } else {
      const compileOn = (rig: string, atlasIn: string): CompileResult | string => {
        try {
          return compile({ rigPath: rig, motionPath: packs.motionPath, outDir: join(packs.dir, 'sheet'), imagesDir: packs.parts, atlasInPath: atlasIn });
        } catch (err) {
          return err instanceof Error ? err.message : String(err);
        }
      };
      const pages = [
        ['the declared-size page', packs.declared],
        [`\`scale: ${packs.ratio}\``, packs.honest],
        [`\`scale: ${1 / packs.ratio}\``, packs.twice],
      ] as const;
      const latticeOf = (result: CompileResult | string): CompileResult['meshes'][number] | string =>
        typeof result === 'string' ? result : (result.meshes.find((m) => m.slot === 'lattice') ?? 'no lattice mesh was compiled');

      // PKR57 — the depth sheet at the art's size is read on every page, and reads the same surface.
      const depthOf = (mesh: CompileResult['meshes'][number] | string): string =>
        typeof mesh === 'string'
          ? `REFUSED: ${mesh.slice(0, 200)}`
          : mesh.depth === undefined
            ? 'no depth block'
            : JSON.stringify({ digest: mesh.depth.digest, range: mesh.depth.range, ceiling: mesh.depth.ceiling });
      const depths = pages.map(([label, atlas]) => [label, depthOf(latticeOf(compileOn(packs.rigs.measured, atlas)))] as const);
      const depthProbes = [
        ...depths.filter(([, read]) => read.startsWith('REFUSED') || read === 'no depth block').map(([label, read]) => `${label}: ${read}`),
        ...depths
          .slice(1)
          .filter(([, read]) => read !== depths[0][1])
          .map(([label, read]) => `${label} reads the sheet as ${read.slice(0, 240)} where the declared-size page reads ${depths[0][1].slice(0, 240)}`),
      ];
      const depthHeld = depthProbes.length === 0;
      say(
        'PKR57_A_DEPTH_SHEET_AT_THE_ARTS_SIZE_READS_THE_SAME_SURFACE_ON_A_SCALE_PAGE',
        depthHeld,
        probeDetail(
          depthHeld,
          depthProbes,
          `the grid's depth block — digest, sampled range and turn ceiling — is ${depths[0][1].slice(0, 160)}… on all ` +
            `${depths.length} pages, the sheet made at the art's size`,
        ),
        'one rig spec resolves against loose parts and a pack of the same parts with no edit, and a sheet is part ' +
          'of the spec. The lattice sits at the same fractions of the window on every page, so read at the drawing\'s ' +
          'position it samples the same pixels of the sheet — which is what makes the whole block comparable, and ' +
          'what a sheet read at the texel position (the left half of it on `scale: 0.5`) fails',
      );

      // PKR58 — a sheet at the page's texel size is refused on that page, by the ratio and every size in play.
      const declaredImage = (() => {
        const result = compileOn(packs.rigs.measured, packs.declared);
        return typeof result === 'string' ? null : (result.images.find((img) => img.region === 'lattice') ?? null);
      })();
      const texelRegion = parseAtlasText(readFileSync(packs.honest, 'utf8')).regions.find((r) => r.name === 'lattice') ?? null;
      const texelSheet = readPngInfo(join(packs.parts, 'lattice_texels.png'));
      const texelRefusal = compileOn(packs.rigs.texelSheet, packs.honest);
      const sheetProbes =
        declaredImage === null || texelRegion === null
          ? ['the lattice was not found on the declared-size page or in the `scale:` atlas']
          : (() => {
              const drawing = `${declaredImage.width}x${declaredImage.height}`;
              const texels = `${texelRegion.originalWidth}x${texelRegion.originalHeight}`;
              const wants = [
                `the depth map "lattice_texels.png" is ${texelSheet.width}x${texelSheet.height} and the part is a ${drawing} drawing`,
                `${texels} texels on a page that declares scale: ${packs.ratio}`,
                `a texel ${1 / packs.ratio}px of the drawing`,
                `so the sheet is ${drawing}, the size of the loose art`,
              ];
              return typeof texelRefusal !== 'string'
                ? [`a ${texelSheet.width}x${texelSheet.height} sheet was accepted for a ${drawing} drawing on the \`scale: ${packs.ratio}\` page`]
                : wants.filter((want) => !texelRefusal.includes(want)).map((want) => `the refusal does not say ${JSON.stringify(want)}: ${texelRefusal.slice(0, 260)}`);
            })();
      const sheetHeld = sheetProbes.length === 0;
      say(
        'PKR58_A_SHEET_AT_THE_PAGES_TEXEL_SIZE_IS_REFUSED_NAMING_THE_SCALE_AND_THE_DRAWING_IT_WOULD_FIT',
        sheetHeld,
        probeDetail(
          sheetHeld,
          sheetProbes,
          `refused: ${typeof texelRefusal === 'string' ? texelRefusal.slice(texelRefusal.indexOf('the depth map')) : ''}`,
        ),
        'a sheet the size of the page\'s texels matches only the one pack it was cut from, and was the only size the ' +
          '`scale:` page accepted — so an author who resampled to satisfy the old refusal got a spec that the loose ' +
          'parts then refuse. The message names the ratio and all three sizes, because the texel count is in the ' +
          'atlas and the drawing\'s is in neither file',
      );

      // PKR59 — the soft mask is the same reader, and carries the same vertices on every page.
      const softOf = (mesh: CompileResult['meshes'][number] | string): string =>
        typeof mesh === 'string'
          ? `REFUSED: ${mesh.slice(0, 200)}`
          : mesh.soft === undefined
            ? 'no soft block'
            : `${mesh.soft.digest} ${mesh.soft.carried} carried / ${mesh.soft.ramped} in the falloff`;
      const softs = pages.map(([label, atlas]) => [label, softOf(latticeOf(compileOn(packs.rigs.softened, atlas)))] as const);
      const softProbes = [
        ...softs.filter(([, read]) => read.startsWith('REFUSED') || read === 'no soft block').map(([label, read]) => `${label}: ${read}`),
        ...softs
          .slice(1)
          .filter(([, read]) => read !== softs[0][1])
          .map(([label, read]) => `${label} reads the mask as ${read} where the declared-size page reads ${softs[0][1]}`),
        ...(softs[0][1].includes(' 0 carried / 0 ') ? ['the mask carries nothing on the declared-size page, so the comparison is between two empty readings'] : []),
      ];
      const softHeld = softProbes.length === 0;
      say(
        'PKR59_A_SOFT_MASK_AT_THE_ARTS_SIZE_CARRIES_THE_SAME_VERTICES_ON_A_SCALE_PAGE',
        softHeld,
        probeDetail(softHeld, softProbes, `the mask reads ${softs[0][1]} on all ${softs.length} pages`),
        'the soft mask and the depth sheet share one reader and one size rule, so a repair made to one and not the ' +
          'other would leave the same spec half-resolving — and a mask read at the texel position carries the wrong ' +
          'vertices with every gate green',
      );
    }
    if (typeof packs !== 'string') rmSync(packs.dir, { recursive: true, force: true });
  }

  // --- PKR60–PKR61: a contour's distances and budget on a `scale:` page (#779) ---
  //
  // CT11–CT13 hold the trace. These hold what the page says when the trace is
  // refused, and which outline `maxVertices` is judged on: the refusal states
  // the spec's figure in the drawing's pixels with the texels it was applied as
  // and the scale that converted it, and a budget the declared page's outline
  // fits exactly is the budget a finer page's outline fits too.
  {
    const packs = halvedMeshPacks();
    if (typeof packs === 'string') {
      console.log(`  SKIP  the contour-budget cases (PKR60, PKR61) did not run: ${packs}.`);
    } else {
      const traceOf = (result: CompileResult | string): string =>
        typeof result === 'string' ? `REFUSED: ${result.slice(0, 240)}` : `${String(result.meshes[0]?.vertices)} vertices`;
      const declared = compileHalvedMesh(packs, packs.rigs.traced, packs.parts, packs.declared);
      const count = typeof declared === 'string' ? null : (declared.meshes[0]?.vertices ?? null);
      const fineScale = 1 / packs.ratio;
      const clause = (value: number, scale: number): string =>
        `(the drawing's pixels — applied as ${value * scale} texel(s) of this page, whose scale: ${scale} makes a texel ` +
        `${(1 / scale).toFixed(2)}px of the drawing)`;
      const exact = count === null ? null : tracedRigWith(packs, 'exact-budget.rig.json', { maxVertices: count });
      const short = count === null ? null : tracedRigWith(packs, 'short-budget.rig.json', { maxVertices: count - 1 });

      // PKR60 — the two refusals on the two `scale:` pages, in the drawing's pixels and naming the scale.
      const crossed = compileHalvedMesh(packs, packs.rigs.traced, packs.parts, packs.honest);
      const tooMany = short === null ? 'no count to tighten' : compileHalvedMesh(packs, short, packs.parts, packs.twice);
      const wantCrossed = `after a margin of ${CONTOUR_MARGIN}px ${clause(CONTOUR_MARGIN, packs.ratio)} was pushed out of a silhouette`;
      const wantMany =
        `the silhouette simplified to ${String(count)} vertices at tolerance ${CONTOUR_TOLERANCE} ` +
        `${clause(CONTOUR_TOLERANCE, fineScale)}, past the ${String((count ?? 0) - 1)} this mesh allows`;
      const sayProbes = [
        ...(count === null ? [`the declared-size page does not build the contour: ${traceOf(declared)}`] : []),
        ...(typeof crossed === 'string' && crossed.includes(wantCrossed)
          ? []
          : [`the \`scale: ${packs.ratio}\` page does not refuse the spec by the margin it states: ${JSON.stringify(traceOf(crossed))}`]),
        ...(typeof tooMany === 'string' && tooMany.includes(wantMany)
          ? []
          : [`the \`scale: ${fineScale}\` page does not refuse the tight budget by the tolerance it states: ${JSON.stringify(traceOf(tooMany))}`]),
      ];
      const sayHeld = sayProbes.length === 0;
      say(
        'PKR60_A_CONTOURS_REFUSAL_ON_A_SCALE_PAGE_STATES_ITS_DISTANCE_IN_THE_DRAWINGS_PIXELS_AND_THE_TEXELS_IT_WAS_APPLIED_AS',
        sayHeld,
        probeDetail(
          sayHeld,
          sayProbes,
          `\`scale: ${packs.ratio}\` refuses the spec "… ` +
            `${typeof crossed === 'string' ? (/edge \d+ meets edge \d+/.exec(crossed)?.[0] ?? '?') : '?'} ${wantCrossed} …"; ` +
            `\`scale: ${fineScale}\` refuses a budget of ` +
            `${String((count ?? 0) - 1)} with "${wantMany}"`,
        ),
        'the figure in a contour refusal is the spec\'s own, which is the drawing\'s pixels; on a page whose texel is ' +
          'another size, the number the trace actually ran at is the one an author needs beside it to see why a ' +
          'spec the loose parts accept is refused here',
      );

      // PKR61 — maxVertices is judged on the outline the spec asks for, on the declared page and the finer one.
      const budgets = [
        ['the declared-size page', packs.declared],
        [`\`scale: ${fineScale}\``, packs.twice],
      ] as const;
      const budgetProbes = [
        ...(count === null ? [`the declared-size page does not build the contour: ${traceOf(declared)}`] : []),
        ...budgets.flatMap(([label, atlas]) => {
          const fits = exact === null ? 'no count' : compileHalvedMesh(packs, exact, packs.parts, atlas);
          const over = short === null ? 'no count' : compileHalvedMesh(packs, short, packs.parts, atlas);
          return [
            ...(typeof fits !== 'string' && fits.meshes[0]?.vertices === count
              ? []
              : [`${label} with maxVertices ${String(count)}: ${traceOf(fits)}`]),
            ...(typeof over === 'string' && over.includes(`simplified to ${String(count)} vertices`) && over.includes(`past the ${String((count ?? 0) - 1)} `)
              ? []
              : [`${label} with maxVertices ${String((count ?? 0) - 1)}: ${traceOf(over)}`]),
          ];
        }),
      ];
      const budgetHeld = budgetProbes.length === 0;
      say(
        'PKR61_MAXVERTICES_IS_JUDGED_ON_THE_OUTLINE_THE_SPEC_ASKS_FOR_ON_EVERY_PAGE',
        budgetHeld,
        probeDetail(
          budgetHeld,
          budgetProbes,
          `a budget of ${String(count)} builds ${String(count)} vertices on both pages and a budget of ` +
            `${String((count ?? 0) - 1)} is refused at ${String(count)} on both`,
        ),
        'a budget is the author\'s statement about the outline they asked for; judged on the one a finer page ' +
          'happened to trace, the same spec over the same drawing was refused on a `scale: 2` restatement for 66 ' +
          'vertices the declared page never needed',
      );
    }
    if (typeof packs !== 'string') rmSync(packs.dir, { recursive: true, force: true });
  }
}
