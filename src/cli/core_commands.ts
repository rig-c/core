import { MESH_KIND_NOTES, memberReportLines, SCALE_PRODUCT_NOTE, asParsed, keyTimeOf, scaleProduct } from './explain_report.ts';
import { cmdDelegate } from './delegate.ts';
import { parseAtlasText } from '../atlas.ts';
import { validateEmittedText } from '../assertions/emitted/index.ts';
import { validateModel } from '../assertions/model/index.ts';
import { reportLines } from '../assertions/report.ts';
import { compile, type CompileOptions, droppedStateReason, relativeImagesPath } from '../compile.ts';
import { CoreInputError, readModel } from '../core/index.ts';
import { leverFractionWhy, leverHeader, leverLines, leverReading, type LeverReading, type WhirlAnimation, WHIRL_HEADER, whirlLines, whirlReading } from '../whirl.ts';
import { surveyOfBuild } from '../deformbuild.ts';
import { type DeformSurvey } from '../deformsurvey.ts';
import { deformReportBlock } from '../deformreport.ts';
import { findingLine, ingest, type IngestFinding, IngestSpecRefused, type IngestStage } from '../ingest.ts';
import { MODEL_DOCUMENT_FILE, modelDocument } from '../model.ts';
import { parseMotionSpec } from '../motion.ts';
import { splitMesh, SplitError } from '../meshsplit.ts';
import { parseRigSpec } from '../rig.ts';
import { type PoserName } from '../render_shared.ts';
import { type CompileResult } from '../types.ts';
import { attachmentRegionJoins } from '../region_joins.ts';
import { cmdRepack } from './repack.ts';
import { writeWhole } from './write_whole.ts';
import { runStampClock, spelledDir, spelledInput } from './run_stamp.ts';
import { GUIDE_FILE, GUIDE_RULE_TABLES_ELSEWHERE, guideAnswer, refusalLine } from '../guide.ts';
import { type CommandRun, type BuildGate, runBuild, PACKAGE_ROOT, ExplainError, GuideError, printAlphaClips, meshBudget, meshDepthNote, meshFit, meshInfluenceNote, PAGE_GRID_UNLOCATED, readJsonFile, readVersion, documentStageBeside, readPoserFlag, resolveCut, UsageError, writeJson } from './shared.ts';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { cmdDiff, cmdCheck } from './compare_commands.ts';
import { cmdRender } from './render_command.ts';
import { cmdTextureScale, cmdInspect } from './inspect_commands.ts';
import { cmdPose, cmdChainFit } from './fit_commands.ts';
import { cmdSkills } from './skills_command.ts';

/**
 * The registry for commands that reach nothing of spine-core. Their bodies
 * live here and in sibling modules, re-exported here for both entries (#1937).
 * Both entries register them (`CORE_COMMAND_RUNS`):
 * `cli.ts` beside the runtime's, `cli_core.ts` alone. And the body
 * `cli_core.ts` runs as `build` (`CORE_ENTRY_RUNS`, issue #1060): `runBuild`
 * with a gate that links none of the runtime.
 *
 * Which commands these are is not a list kept here: it is `COMMANDS`'s
 * `runtime` field (`./shared.ts`), which `RC26` in `selftest.ts` holds to the
 * import graph of this module. A body here that reaches the runtime turns it
 * red naming the chain, and `cli_core.ts` would stop linking with the package
 * absent, which `RC24` runs.
 */

export { cmdDiff, cmdCheck } from './compare_commands.ts';
export { readFramesAtFlag } from './render_options.ts';
export { cmdRender } from './render_command.ts';
export { cmdTextureScale, DEFAULT_INSPECT_OUT, cmdInspect } from './inspect_commands.ts';
export { cmdPose, cmdChainFit } from './fit_commands.ts';
export { type DiscoveredSkillSource, discoverSkillSources, cmdSkills } from './skills_command.ts';
export { framesAtRefusal } from './render_limits.ts';
export { overlapsRecord, PHYSICS_NONE_LINE, physicsSteppedOf, physicsLine } from './render_report.ts';
export { spawnKeepsEmptyArguments, emptyArgumentRefusal, shellWord, delegateArguments, notInstalledRefusal, bunFloorRefusal } from './delegate.ts';

/**
 * The `DEFORM` report block — what each deform key does to the geometry, per key
 * and then per animation (issue #316).
 *
 * ## Why this is a report and not an assertion
 *
 * Because a 3× stretch is a real thing to author, for the same reason issue #277
 * settled mesh coverage as a printed figure on authored geometry rather than a
 * bar. The one deformed-geometry fault that has no legitimate counter-example is
 * the fold, and that one already IS an assertion —
 * `A39_DEFORM_KEEPS_TRIANGLE_WINDING`. What this block adds is **the approach to
 * that wall**: FACE §4.2's table of ratios down to the fold at 31.37° was
 * measured by rendering seven variants of `gallery/portrait` and looking at them,
 * and `0.637` was a number an author derived from the closed form rather than one
 * the tool printed.
 *
 * ## It quotes; it does not re-derive
 *
 * - the reversal and collapse counts are the **survey's**, which is A39's own
 *   survey ([`src/deformmeasure.ts`](src/deformmeasure.ts)) — one measurement,
 *   two readers, so the block and the gate cannot disagree about a fold;
 * - 🔒 and so is **the frame each key was posed in** (issue #407), which every
 *   `DEFORM` line now names: `on a track`, or the slider that applies the
 *   animation and the dial value its own mapping had to be inverted to. The
 *   derivation moved and the report had to move with it — a block that went on
 *   printing the same figures under a changed meaning would be worse than the
 *   red it replaced;
 * - a key's model is the **compiler's** `transform` report (§4.11.1), so the
 *   block names the same `kind` and parameters the spec stated;
 * - the fold ANGLE is nowhere here. It is A39's, derived at run time from the
 *   grid, and a second copy of it printed beside a ratio would be a number that
 *   goes stale when somebody moves a column;
 * - and a key the gate read **no winding** off — because the slot draws no pixels
 *   of the mesh at that key's own time (issue #401) — says so on a `skipped` line
 *   with the survey's own sentence, and is kept out of the rollup's counts,
 *   because that line ends by claiming A39 reads the same two;
 * - the **spans** between the keys are the survey's too (issue #403). A `BETWEEN`
 *   line appears wherever the closed form found a fold at a time no key lands
 *   on, whether the gate refuses it or passes it over because nothing is drawn
 *   there — and a `spans` line says how many were scanned even when nothing was
 *   found, because a scan that ran and found nothing has to be distinguishable
 *   from a scan that never ran.
 *
 * ## And what it deliberately does not print
 *
 * **Deformed coverage**, which #296 asked for. The coverage figure is rasterised
 * from the attachment's **uvs** against the part's alpha, and a deform moves
 * positions and never uvs — so it is identical at every key by construction, and
 * a `coverage 100.00% (setup 100.00%)` line would be a tautology wearing a
 * measurement's clothes. The header line says so and points at `meshes`, because
 * an author who came here asking whether their deform broke the coverage
 * deserves the answer rather than a silence. What does move is the stretch.
 */
function deformReportLines(result: CompileResult, exempt: ReadonlySet<string>, poser: PoserName | undefined, label: string): string[] {
  // Read and posed through rigc's own core over the model document the build carries (issues #969, #1019) —
  // spine-core is not touched — and through spine-core under `--poser spine` or when the core refuses the
  // document, which the block then names; `tools/survey_hashes.ts` holds the two to one block. The block
  // itself is `deformReportBlock` (`src/deformreport.ts`), so a control renders it off either reader's survey.
  const input = { skeletonText: result.skeletonText, atlasText: result.atlasText, modelText: modelDocument(result.model, result.skeletonText, result.atlasText), label: `the deform survey of ${label}` };
  let survey: DeformSurvey;
  try {
    survey = surveyOfBuild(input, new Set(), poser === undefined ? 'auto' : poser === 'core' ? 'model' : 'spine-core');
  } catch (err) {
    // `--poser core` on a build the core refuses: a refusal of the invocation, as `render` and `check` give it.
    if (poser === 'core' && err instanceof CoreInputError) throw new ExplainError(`--poser core: the core refused to pose the deform survey's model document — ${err.message}`);
    throw err;
  }
  return deformReportBlock(survey, result.deformTransforms, exempt);
}

/**
 * Refuse a compiled pair whose art `explain` cannot pose through, by name.
 *
 * 🚨 `explain` poses the rig — `deformReportLines` measures what each deform key
 * did — and spine-core's reading of the pair resolves EVERY attachment against
 * the atlas, whether or not anything deforms it. (Since issue #1019 a build's
 * survey is read off its model document and posed by the core, which resolves
 * nothing against the atlas; spine-core reads it under `--poser spine` and on a
 * fallback, and this refusal is unchanged and comes before either.) On the specs
 * `ingest --art none` writes there is nothing to resolve against: the entries
 * state a size and name no `image`, so the compile atlases nothing, and the load
 * threw the runtime's own `Region not found in atlas: rear-upper-arm (attachment:
 * rear-upper-arm)` with a spine-core stack trace under it and exit 1 (measured on
 * `examples/spineboy/export/spineboy-ess.json`, issue #697). That is the tool
 * telling an agent about its own internals instead of about the rig, on the one
 * input `docs/INGEST.md` §2.0 documents as the route through a foreign skeleton.
 *
 * ⭐ Both halves of the join are rigc's own readers rather than a second opinion
 * on somebody else's format: the walk is `attachmentRegionJoins`, which `PS127`
 * measures against the loader's own `findRegion` calls, and the region names come
 * from `parseAtlasText`, which is what `--atlas-in` already resolves against.
 * Names are compared EXACTLY — as `A08` compares them and as `findRegion`
 * matches them — so a padded region name is a miss on both sides.
 *
 * ⚠️ What it deliberately does not do is catch the pose. A blanket `try` around
 * `skeletonDataFromText` would convert any exception the runtime raises into a
 * sentence claiming the cause is missing art, and a rigc defect reported under
 * somebody else's name is the doctrine's second bullet inverted. This refuses
 * the case it can NAME, before a line of the report is printed, and leaves
 * anything else to arrive as itself.
 */
function refuseUnposableArt(result: CompileResult, opts: CompileOptions): void {
  const regionNames = parseAtlasText(result.atlasText).pages.flatMap((page) => page.regions.map((region) => region.name));
  const have = new Set(regionNames);
  const misses: Array<{ at: string; attachment: string; lookup: string }> = [];
  let lookups = 0;
  for (const join of attachmentRegionJoins(JSON.parse(result.skeletonText))) {
    // A `sequence` this walk will not guess at names no region it can check, and
    // `A08` passes over it for the same reason.
    if (join.lookups === null) continue;
    for (const lookup of join.lookups) {
      lookups++;
      if (!have.has(lookup)) {
        misses.push({
          at: `skin "${join.skin}" slot "${join.slot}" placeholder "${join.placeholder}"`,
          attachment: join.name,
          lookup,
        });
      }
    }
  }
  if (misses.length === 0) return;
  const first = misses[0];
  // Reported because it was measured, and absent where there is none — `A08`'s
  // own near-miss clause, in `A08`'s own words.
  const near = regionNames.find((region) => region.trim().toLowerCase() === first.lookup.toLowerCase());
  const has =
    regionNames.length === 0
      ? 'it declares no region at all'
      : `it declares ${regionNames.length} region(s) and none of them is that${
          near === undefined ? '' : `, though it does have ${JSON.stringify(near)}`
        }`;
  const remedy =
    opts.atlasInPath === undefined
      ? 'Art reaches a compile two ways and this run took neither: `--atlas-in <pack.atlas>` resolves the parts ' +
        'against a pack somebody already made, and an "image" per attachment resolves them as loose PNGs under ' +
        '`--images <dir>` — a spec that states a size and names no image is what `ingest --art none` writes, and ' +
        '`--atlas-in` is what reads it'
      : `Either the spec's region name or ${opts.atlasInPath} is the one that moved: fix the name, or point ` +
        '`--atlas-in` at the pack that has it';
  throw new ExplainError(
    `${first.at}: attachment ${JSON.stringify(first.attachment)} wants region ${JSON.stringify(first.lookup)}, ` +
      `which this build's atlas does not have (${has}). \`explain\` poses the rig to measure its deform keys and a ` +
      `pose resolves every attachment against the atlas, so there is nothing to pose it against. ${remedy}. ` +
      `${misses.length} of ${lookups} attachment lookup(s) here resolve to no region.`,
  );
}

export function cmdExplain(flags: Record<string, string>): void {
  // `--poser` is refused by its spelling before anything compiles (issue #1019): it chooses the deform survey's reader and poser.
  const poser = readPoserFlag(flags);
  // `--lever-fold` is refused by its value before anything compiles, too (issue #1427): the fraction is the caller's and
  // has no default, so a value that is not one is a usage error rather than a reading taken at a guess.
  const leverFold = flags['lever-fold'] === undefined ? null : Number(flags['lever-fold']);
  const leverWhy = leverFold === null ? null : leverFractionWhy(leverFold);
  if (leverWhy !== null) throw new UsageError(`--lever-fold ${JSON.stringify(flags['lever-fold'])}: ${leverWhy}`);
  const { label, opts } = resolveCut(flags, 'explain');
  console.log(`rigc explain ${label}`);
  // See the identical pair of lines in `cmdBuild` for why both paths are named
  // here rather than only the one the header's `label` happens to carry.
  console.log(`  ..    rig    ${opts.rigPath}`);
  console.log(`  ..    motion ${opts.motionPath}`);
  const result = compile(opts);
  // Before a line of the report, rather than at the pose two hundred lines in:
  // the blocks that need the art — DEFORM, meshes, dropped states — all sit
  // BELOW the pose, so a run that printed the bone and timeline dump and then
  // refused would be a report missing everything the missing art decides, with
  // the sentence saying so scrolled off the top. It is the invocation that has
  // to change, so it is refused before the report it cannot finish (issue #697).
  refuseUnposableArt(result, opts);
  // 📐 **A page whose file is not its declared size is said where the report
  // starts, and nothing is refused for it** (issue #750). `explain` never
  // gates, so on such a pack nothing stood between the region lift and the
  // figures it fed: the mesh block printed a fit taken off another part of the
  // page. The pack still compiles — a runtime draws it, and most of this report
  // (bones, slots, timelines) reads no texel at all — so the page is named
  // here, once, with the ratio `A06` refuses it by, and every figure that WOULD
  // have been taken off its texels is withheld on its own line and says so.
  // `build` prints no such line: `A06` is its statement of the same fact.
  for (const grid of result.pageGrids) {
    console.log(
      `  ..    ${grid.said}: every figure below taken off this page's texels is withheld, and says so where it ` +
        `would have stood. ${PAGE_GRID_UNLOCATED}`,
    );
  }
  // `compile` has already parsed this file, so the read below cannot fail — but
  // it goes through the same parser rather than a cast, because the cast was the
  // last one in the repository and issue #307 was about exactly that.
  const motion = parseMotionSpec(readJsonFile(opts.motionPath), opts.motionPath);

  // A rig may state that it has no stage at all (issue #578), and the two must
  // not print alike: `undefined x undefined` is what a template does with an
  // absence, and it reads like a defect in the tool rather than a claim in the
  // spec. The stage is the model's (issue #907): the header's box is the
  // setup-pose bounding box, which is not the stage and is not printed as it.
  const stage = result.model.stage === null ? 'none declared' : `${result.model.stage.width} x ${result.model.stage.height}`;
  console.log(`\nstage  ${stage}  (spine ${result.skeleton.skeleton.spine})`);

  // The crop note describes where the numbers CAME from, and without a manifest
  // they came from the rig spec's own literals — there is no crop to be relative
  // to. Printing it anyway told a rung-3 author their bone positions were in a
  // coordinate system that did not exist in their rig.
  const frame = opts.manifestPath ? '  (crop y-down -> spine y-up, origin at the bottom-left of the crop)' : '  (spine world: y up)';
  console.log(`\nbones${frame}`);
  for (const b of result.skeleton.bones) {
    // `rotation` is the axis keystone and the grips' radial facing, so it earns
    // a column even though it is absent on most bones.
    const rot = b.rotation === undefined ? '' : `  rotation=${b.rotation}`;
    console.log(`  ${b.name.padEnd(12)} parent=${(b.parent ?? '-').padEnd(10)} x=${b.x ?? 0} y=${b.y ?? 0}${rot}`);
  }

  console.log('\nslots  (array order IS the draw order)');
  // The DEFAULT skin's placeholders, resolved by name. It was `skins[0]` until
  // issue #541, which is the same thing only because rigc pins `default` at
  // index 0 — a property of the emitter that this report should not be quietly
  // relying on. Reading it by name means a change to the skins ORDER cannot turn
  // this line into a report about some other skin.
  const defaultSkin = result.skeleton.skins.find((skin) => skin.name === 'default');
  // ...and a skeleton may declare none (issue #801), in which case every
  // `attachments=[]` below is true and says nothing — so the line above the
  // column says where the placeholders are instead of letting it read as
  // "this rig has no art".
  if (defaultSkin === undefined) {
    const names = result.skeleton.skins.map((skin) => JSON.stringify(skin.name));
    console.log(
      `  (this skeleton declares no default skin, so the attachments column lists none; its placeholders are in ` +
        `${names.length === 0 ? 'no skin at all' : `the named skin(s) ${names.join(', ')}`})`,
    );
  }
  for (const s of result.skeleton.slots) {
    const atts = Object.keys(defaultSkin?.attachments[s.name] ?? {});
    console.log(
      `  ${s.name.padEnd(12)} bone=${s.bone.padEnd(12)} setup=${(s.attachment ?? 'null').padEnd(22)} color=${s.color ?? 'ffffffff'}  attachments=[${atts.join(', ')}]`,
    );
  }

  console.log('\nanimations');
  for (const [animName, anim] of Object.entries(result.skeleton.animations)) {
    const spec = motion.animations[animName];
    console.log(`  ${animName}  declared=${spec.duration}s loop=${spec.loop}`);
    for (const [boneName, timelines] of Object.entries(anim.bones ?? {})) {
      // "(mesh tier)" is a claim about what the bone DRIVES, and it was printed
      // on every bone track regardless — which reads, on a rig with no mesh in
      // it at all, as though the track were deforming one.
      const drives = result.meshBones.includes(boneName) ? '  <- drives a mesh' : '';
      for (const [timelineName, keys] of Object.entries(timelines)) {
        console.log(`    ${boneName}.${timelineName}  ${keys.length} key(s)${drives}`);
        if (timelineName === 'scale') console.log(`      ${SCALE_PRODUCT_NOTE}`);
        for (const emitted of keys) {
          // Every channel, as the parser reads it: a channel at its parser
          // default is not in the file (issue #716), and this list shows the
          // value a reader has to reason about rather than the bytes.
          const key = asParsed(`bone ${timelineName} key`, emitted);
          const fields = Object.entries(key)
            .filter(([k]) => k !== 'time' && k !== 'curve')
            .map(([k, v]) => `${k}=${String(v)}`)
            .join(' ');
          const curve = Array.isArray(key.curve)
            ? `bezier[${key.curve.length}]`
            : key.curve === 'stepped'
              ? 'stepped'
              : 'linear';
          console.log(`      t=${String(key.time).padEnd(7)} ${fields.padEnd(30)} ${curve}${scaleProduct(timelineName, key)}`);
        }
      }
    }
    for (const [slotName, timelines] of Object.entries(anim.slots ?? {})) {
      for (const [timelineName, keys] of Object.entries(timelines)) {
        console.log(`    ${slotName}.${timelineName}  ${keys.length} key(s)`);
        for (const emitted of keys) {
          const key = asParsed(`slot ${timelineName} key`, emitted);
          const curve = key.curve;
          const shape = Array.isArray(curve)
            ? `bezier[${curve.length}] ${curve.slice(12).join(', ')}  <- alpha channel, absolute (t,v)`
            : curve === 'stepped'
              ? 'stepped'
              : timelineName === 'attachment'
                ? 'stepped (attachment timelines always are)'
                : 'linear';
          const value = 'color' in key ? `#${String(key.color)}` : `attachment=${String(key.name)}`;
          console.log(`      t=${String(key.time).padEnd(7)} ${value.padEnd(30)} ${shape}`);
        }
      }
    }
    // The two constraint groups: one unnamed timeline per constraint, so the
    // name printed is the constraint's and there is no timeline name to print
    // beside it. Every field a key carries is shown, because each one is
    // optional in the file and the ABSENT ones are what a reader has to see —
    // an omitted `softness` is 0, not "unchanged".
    for (const group of ['ik', 'transform'] as const) {
      for (const [name, keys] of Object.entries(anim[group] ?? {})) {
        console.log(`    ${group}.${name}  ${keys.length} key(s)  <- one timeline per constraint`);
        for (const key of keys) {
          const fields = Object.entries(key)
            .filter(([k]) => k !== 'time' && k !== 'curve')
            .map(([k, v]) => `${k}=${String(v)}`)
            .join(' ');
          const curve = Array.isArray(key.curve) ? `bezier[${key.curve.length}]` : key.curve === 'stepped' ? 'stepped' : 'linear';
          console.log(`      t=${String(keyTimeOf(`${group} key`, key)).padEnd(7)} ${(fields || '(all defaults)').padEnd(46)} ${curve}`);
        }
      }
    }
    // The other two constraint groups. These DO carry a timeline name under the
    // constraint (`path.<name>.position`), which is the physics shape rather
    // than the ik/transform one, so the name printed is both.
    for (const group of ['path', 'slider'] as const) {
      for (const [name, timelines] of Object.entries(anim[group] ?? {})) {
        for (const [timelineName, keys] of Object.entries(timelines)) {
          console.log(`    ${group}.${name}.${timelineName}  ${keys.length} key(s)`);
          for (const key of keys) {
            const fields = Object.entries(key)
              .filter(([k]) => k !== 'time' && k !== 'curve')
              .map(([k, v]) => `${k}=${String(v)}`)
              .join(' ');
            const curve = Array.isArray(key.curve) ? `bezier[${key.curve.length}]` : key.curve === 'stepped' ? 'stepped' : 'linear';
            console.log(`      t=${String(keyTimeOf(`${group} ${timelineName} key`, key)).padEnd(7)} ${(fields || '(all defaults)').padEnd(46)} ${curve}`);
          }
        }
      }
    }
    // Deform timelines are keyed on a skin/slot/attachment triple, and the run
    // is printed as its span rather than its numbers: `offset` plus a length is
    // what tells a reader whether the key lands where they meant, and a hundred
    // vertex offsets on one line tells them nothing.
    for (const [skinName, slotMap] of Object.entries(anim.attachments ?? {})) {
      for (const [slotName, attMap] of Object.entries(slotMap)) {
        for (const [attName, timelines] of Object.entries(attMap)) {
          for (const [timelineName, keys] of Object.entries(timelines)) {
            console.log(`    ${skinName}/${slotName}/${attName}.${timelineName}  ${keys.length} key(s)`);
            for (const emitted of keys) {
              const key = asParsed(`attachment ${timelineName} key`, emitted);
              const run = Array.isArray(key.vertices) ? (key.vertices as number[]) : null;
              const offset = typeof key.offset === 'number' ? key.offset : 0;
              const span = run
                ? `deform[${offset}..${offset + run.length}]  ${run.length / 2} pair(s)`
                : 'back to the setup pose';
              const curve = Array.isArray(key.curve) ? `bezier[${key.curve.length}]` : key.curve === 'stepped' ? 'stepped' : 'linear';
              console.log(`      t=${String(key.time).padEnd(7)} ${span.padEnd(46)} ${curve}`);
              // A generated key prints its MODEL and then every offset the model
              // produced (issue #294). Both halves are the point: the model is
              // what a reviewer checks a claim against, and the offsets are what
              // reaches the file — printing only the first would ask a reader to
              // trust an evaluation they cannot see, which is the gap FACE §9.3
              // records. The numbers are the emitted ones, not a second
              // evaluation, so this block and the artifact cannot disagree.
              const gen = result.deformTransforms.find(
                (g) => g.animation === animName && g.skin === skinName && g.slot === slotName && g.attachment === attName && g.time === key.time,
              );
              if (gen === undefined) continue;
              console.log(`               transform ${gen.kind}  ${gen.stated}`);
              console.log(`               ${gen.formula}`);
              for (const line of gen.derived) console.log(`                 ${line}`);
              // The envelope's weights, one per vertex, because they are half
              // of every number below (issue #1413): each offset is
              // round(w × the un-enveloped offset), and a reader holding these
              // and the model reproduces the run without a second evaluation.
              if (gen.envelope !== undefined) {
                const env = gen.envelope;
                console.log(`               envelope  ${env.stated}`);
                console.log(`               ${env.formula}`);
                console.log(
                  `                 each offset below is round(w × the un-enveloped offset): ${env.zero} vertex(es) at w 0, ` +
                    `${env.full} at 1, ${gen.vertexCount - env.zero - env.full} between`,
                );
                for (let v = 0; v < env.weights.length; v += 8) {
                  const ws: string[] = [];
                  for (let k = v; k < Math.min(v + 8, env.weights.length); k++) ws.push(`v${String(k).padStart(3)} ${env.weights[k]}`);
                  console.log(`                 w  ${ws.join('  ')}`);
                }
              }
              console.log(
                `               ${gen.vertexCount} vertices, largest offset ${gen.maxOffset}px at vertex ${gen.maxOffsetVertex}`,
              );
              for (let v = 0; v < gen.vertexCount; v += 4) {
                const pairs: string[] = [];
                for (let k = v; k < Math.min(v + 4, gen.vertexCount); k++) {
                  pairs.push(`v${String(k).padStart(3)} (${gen.offsets[2 * k]}, ${gen.offsets[2 * k + 1]})`);
                }
                console.log(`                 ${pairs.join('  ')}`);
              }
              // On a multi-influence attachment those pairs are the model's
              // WORLD displacements, and the file holds one `Mᵢ⁻¹·D` pair per
              // influence instead (issue #389). Printing the first without the
              // second would put numbers on the screen that are nowhere in the
              // artifact — the exact gap this block exists to close.
              if (gen.expanded !== undefined) {
                console.log(
                  `               written as ${gen.expanded.length / 2} per-influence pair(s), each vertex's D through ` +
                    'its own bone inverse',
                );
                for (let i = 0; i < gen.expanded.length / 2; i += 4) {
                  const pairs: string[] = [];
                  for (let k = i; k < Math.min(i + 4, gen.expanded.length / 2); k++) {
                    pairs.push(`i${String(k).padStart(3)} (${gen.expanded[2 * k]}, ${gen.expanded[2 * k + 1]})`);
                  }
                  console.log(`                 ${pairs.join('  ')}`);
                }
              }
            }
          }
        }
      }
    }
    // The draw-order timeline names no target, so it hangs off the animation
    // rather than off a slot — and a timeline `explain` did not print would be a
    // timeline nobody could check without reading the emitted JSON.
    if (anim.drawOrder) {
      console.log(`    drawOrder  ${anim.drawOrder.length} key(s)  <- whole animation, offsets against the SETUP order`);
      for (const key of anim.drawOrder) {
        const offsets = Array.isArray(key.offsets)
          ? (key.offsets as Array<{ slot: string; offset: number }>)
              .map((o) => `${o.slot}${o.offset >= 0 ? '+' : ''}${o.offset}`)
              .join(' ')
          : 'back to the setup order';
        console.log(`      t=${String(keyTimeOf('drawOrder key', key)).padEnd(7)} ${offsets}`);
      }
    }
  }

  // The `MEMBER` block sits beside the `DEFORM` one and for the same reason:
  // both re-print timelines the reader has just read, in the arrangement the
  // question needs rather than the one the format has.
  for (const line of memberReportLines(result)) console.log(line);

  // The `DEFORM` block goes after the timelines and before the constraints,
  // because it is a measurement OF the deform timelines printed above — the keys
  // it names are the keys the reader has just read, by the same index.
  for (const line of deformReportLines(result, new Set(result.rig.deformMayFold), poser, label)) console.log(line);

  if (result.physics.length) {
    console.log('\nphysics constraints (4.3 top-level `constraints` array, type per entry)');
    for (const ph of result.physics) {
      console.log(`  ${ph.name.padEnd(12)} bone=${ph.bone.padEnd(14)} components=[${ph.components.join(', ')}] mix=${ph.mix} drivesMesh=${ph.drivesMesh}`);
    }
    // The whirl reading (issue #1423): how far each constraint's bone turns in one step, walked by the core from the
    // setup pose — `src/whirl.ts` says why that walk and not render's. It decides nothing, so it sits in the report
    // rather than in the gate, and explain's exit is the same whatever it prints.
    console.log(`\n${WHIRL_HEADER}`);
    let reading: WhirlAnimation[] | null = null;
    try {
      reading = whirlReading(readModel(modelDocument(result.model, result.skeletonText, result.atlasText), `the whirl reading of ${label}`));
    } catch (err) {
      if (!(err instanceof CoreInputError)) throw err;
      console.log(`  ..    turn     not read — the core refused the model document: ${err.message}`);
    }
    if (reading !== null && reading.length === 0) console.log('  ..    turn     not read — the skeleton declares no animation to walk');
    for (const line of whirlLines(reading ?? [])) console.log(`  ..    turn     ${line}`);
    // The lever reading (issue #1427): on the same walk, the steps a scaleX drive's inertia lever divides by a collapsed
    // divisor, and the steps its scale factor jumps. Only when asked for, because its fraction has no default —
    // and said so when not asked, rather than left out in silence.
    if (leverFold === null) {
      console.log('\n  ..    lever    not read — `--lever-fold <fraction>` states the fraction of its setup divisor a scaleX lever is named for dividing below, and it has no default');
    } else {
      console.log(`\n${leverHeader(leverFold)}`);
      let levers: LeverReading | null = null;
      try {
        levers = leverReading(readModel(modelDocument(result.model, result.skeletonText, result.atlasText), `the lever reading of ${label}`), leverFold);
      } catch (err) {
        if (!(err instanceof CoreInputError)) throw err;
        console.log(`  ..    lever    not read — the core refused the model document: ${err.message}`);
      }
      if (levers !== null && levers.animations.length === 0 && levers.unread.length < result.physics.length) console.log('  ..    lever    not read — the skeleton declares no animation to walk');
      for (const line of levers === null ? [] : leverLines(levers)) console.log(`  ..    lever    ${line}`);
    }
  }

  // Path constraints, with the curve each one follows MEASURED — its length and
  // its curve count are the two numbers an author cannot get from the spec, and
  // `position` means nothing without the first of them under `positionMode:
  // "percent"`. Read off the emitted attachment rather than recomputed here.
  const constraintsOf = (type: string) => (result.skeleton.constraints ?? []).filter((c) => c.type === type);
  const pathConstraints = constraintsOf('path');
  if (pathConstraints.length) {
    console.log('\npath constraints  (position is a fraction of the measured length under positionMode "percent")');
    for (const c of pathConstraints) {
      const slot = String(c.slot);
      const attachments = result.skeleton.skins.flatMap((skin) => Object.values(skin.attachments[slot] ?? {}));
      const curve = attachments.find((att) => (att as { type?: string }).type === 'path') as
        | { lengths?: number[]; closed?: boolean; constantSpeed?: boolean }
        | undefined;
      // `vertexCount / 3` entries on both shapes since issue #804, so an open
      // path's curves are one fewer than its entries and its length is the last
      // CURVE's entry — the trailing one is the wrap-around curve nothing reads.
      const lengths = (curve?.lengths ?? []).slice(0, curve?.closed ? undefined : -1);
      console.log(
        `  ${c.name.padEnd(12)} slot=${slot.padEnd(12)} bones=[${(c.bones as string[]).join(', ')}] ` +
          `position=${c.position ?? 0} ${String(c.positionMode ?? 'percent')}/${String(c.spacingMode ?? 'length')}/${String(c.rotateMode ?? 'tangent')}`,
      );
      console.log(
        `  ${''.padEnd(12)} curve: ${lengths.length} curve(s), ${lengths[lengths.length - 1] ?? 0} long, ` +
          `${curve?.closed ? 'closed' : 'open'}, constantSpeed=${curve?.constantSpeed ?? true}`,
      );
    }
  }

  const sliders = constraintsOf('slider');
  if (sliders.length) {
    console.log('\nsliders  (each applies one animation at a time it chooses)');
    for (const c of sliders) {
      const driver = c.bone === undefined ? `time=${c.time ?? 0} (keyed by slider.${c.name}.time)` : `bone=${String(c.bone)}.${String(c.property)}`;
      console.log(
        `  ${c.name.padEnd(12)} applies=${String(c.animation).padEnd(14)} ${driver}  ` +
          `mix=${c.mix ?? 1} loop=${c.loop ?? false} additive=${c.additive ?? false}`,
      );
    }
  }

  // Which bones and constraints a skin switches on. Printed because the pairing
  // with `skin: true` is invisible in the emitted file: a member list and a
  // skinRequired flag are two keys in two places, and only together do they mean
  // "this bone belongs to this skin".
  const skinMembers = result.skeleton.skins.filter((skin) => skin.bones?.length || skin.ik?.length || skin.transform?.length || skin.path?.length || skin.physics?.length || skin.slider?.length);
  if (skinMembers.length) {
    console.log('\nskin members  (skinRequired bones and constraints, active only under their own skin)');
    for (const skin of skinMembers) {
      const lists = (['bones', 'ik', 'transform', 'path', 'physics', 'slider'] as const)
        .filter((key) => skin[key]?.length)
        .map((key) => `${key}=[${skin[key]!.join(', ')}]`)
        .join(' ');
      console.log(`  ${skin.name.padEnd(12)} ${lists}`);
    }
  }

  printAlphaClips(result);
  if (result.meshes.length) {
    console.log('\nmeshes');
    for (const kind of new Set(result.meshes.map((m) => m.kind))) console.log(`  ${MESH_KIND_NOTES[kind]}`);
    for (const m of result.meshes) {
      // The depth block belongs here more than it belongs in `build`: `explain`
      // is the command that says what a spec MEANS, and the turn ceiling is the
      // number an author needs before writing a key rather than after a refusal.
      // It was absent, while `docs/AUTHORING.md` said both commands printed it.
      console.log(
        `  ${m.slot.padEnd(12)} ${m.kind.padEnd(8)} ${m.vertices} vertices / ${m.triangles} triangles  ` +
          `${meshBudget(result.rig)}  bones=[${m.bones.join(', ')}]${meshFit(m)}` +
          meshDepthNote(m) +
          meshInfluenceNote(m),
      );
    }
  }

  if (result.droppedStates.length) {
    // The heading said "no PNG on disk" and the line printed the path, on a
    // command that takes `--atlas-in` like `build` does — so an explain of a
    // pack build named a file it never opened. Same renderer as the other two
    // printers now, for the same reason they share one (issue #671).
    console.log('\ndropped states (listed in the manifest, no art behind them)');
    for (const d of result.droppedStates) console.log(`  ${d.slot}/${d.state}  ${droppedStateReason(d)}`);
  }

  console.log('\nmix table (player config, not skeleton JSON)');
  console.log(`  default=${motion.mix?.default ?? 0} pairs=${JSON.stringify(motion.mix?.pairs ?? [])}`);
}

// ---------------------------------------------------------------------------
// guide — the row a failure line names, or one section (issue #1397)
// ---------------------------------------------------------------------------

/**
 * `rigc guide <RULE>` / `rigc guide §<n>[.<m>[.<k>]] [--all]`: a slice of the `docs/AUTHORING.md`
 * this package ships, read now — never a copy (`src/guide.ts` says why). A
 * finding code's table is read from the shipped document it lives in, and the
 * answer names that file.
 */
export function cmdGuide(flags: Record<string, string>, positional: string[]): void {
  if (positional.length !== 1) {
    throw new UsageError(
      positional.length === 0
        ? 'guide takes one rule name — the one a failure line names before its colon — or one §<n> / §<n>.<m> / §<n>.<m>.<k>'
        : `guide takes one rule name or one §section, and ${positional.length} were given: ${positional.map((p) => JSON.stringify(p)).join(', ')}`,
    );
  }
  if (flags.all !== undefined && !positional[0].startsWith('§')) throw new UsageError(`guide --all takes a §section, and ${JSON.stringify(positional[0])} is a rule name — omit --all to read its row`);
  const elsewhere: Record<string, string> = {};
  for (const table of GUIDE_RULE_TABLES_ELSEWHERE) {
    const path = join(PACKAGE_ROOT, table.file);
    if (existsSync(path)) elsewhere[table.file] = readFileSync(path, 'utf8');
  }
  const answer = guideAnswer(positional[0], { guide: readFileSync(join(PACKAGE_ROOT, GUIDE_FILE), 'utf8'), elsewhere }, { all: flags.all !== undefined });
  if (!answer.ok) throw new GuideError(refusalLine(answer.rule, answer.detail));
  // One write of the whole answer, not `console.log`: a §section with `--all` runs past 64 KiB, which Bun 1.2.0's
  // console corrupts at a chunk boundary and a non-blocking pipe cuts short on every Bun (issue #1487, `writeWhole`).
  writeWhole(1, answer.lines.map((line) => `${line}\n`).join(''));
}

// ---------------------------------------------------------------------------
// build — the second entry's gate (issue #1060, step 4e of #380)
// ---------------------------------------------------------------------------

/**
 * The gate `cli_core.ts build` runs (`BuildGate`), where `cli.ts build` runs
 * the round trip: the model side over the document (`validateModel`), and the
 * round trip's own rules restated over the text the emitter wrote
 * (`validateEmittedText`) — A18 among them, comparing a second, independent
 * compile's skeleton, atlas and document byte for byte — with A00, spine-core's
 * parse, a SKIP naming it. One report, printed by the printer `cli.ts build`
 * prints with, and a line saying which rules ran here and which did not.
 *
 * ⚠️ The document the model side reads is the one this gate judges: spelled
 * from the atlas text the gate is handed, so under `--copy-images` it names
 * the pages where the compile measured them — the files the round trip's own
 * A17 reads on `cli.ts` — and A18 compares the documents as written, the
 * copies' names in them. Under `--pack` the two are one text.
 *
 * Exported for the selftest's `RPK` plants (issue #1169), which run `repack`
 * through this entry's dispatch with a hook between the lift and the build.
 */
export const MODEL_AND_TEXT_GATE: BuildGate = {
  supplier: 'model',
  heading: (profile) =>
    `  ..    validate (the model side over the document + the round trip's rules restated over the emitted text, profile ${profile}; this entry links no spine-core, so the round trip does not run)`,
  run: ({ result, atlasText, atlasDir, modelText, reEmit, profile }) => {
    const model = validateModel({ modelText: modelDocument(result.model, result.skeletonText, atlasText), atlasDir, profile });
    const text = validateEmittedText({ skeletonText: result.skeletonText, atlasText, modelText, reEmit, profile });
    const report = {
      failures: [...model.failures, ...text.failures],
      passed: [...model.passed, ...text.passed],
      skipped: [...model.skipped, ...text.skipped],
      profileSkipped: [...model.profileSkipped, ...text.profileSkipped],
      // The emitted text's figures first: they are the pair's (`pages` … `version`), which `validate()` writes
      // before any other, and the model side's follow in its order — one line, keyed and ordered as `cli.ts build`'s (issue #1114, `RC39`).
      stats: { ...text.stats, ...model.stats },
      profile,
    };
    for (const line of reportLines(report)) console.log(line);
    console.log(
      `  ..    ${Object.entries(report.stats)
        .map(([k, v]) => `${k}=${v}`)
        .join(' ')}`,
    );
    const ran = (r: { passed: string[]; failures: Array<{ assertion: string }>; skipped: Array<{ assertion: string }>; profileSkipped: Array<{ assertion: string }> }): number =>
      new Set([...r.passed, ...r.failures.map((f) => f.assertion), ...r.skipped.map((x) => x.assertion), ...r.profileSkipped.map((x) => x.assertion)]).size;
    const notRun = text.skipped.filter((x) => x.assertion === 'A00_ROUNDTRIP_PARSE').map((x) => x.assertion);
    // The line is spelled from the values the `--report` document carries as the gate's `here` (issue #1213).
    const here = { modelSide: ran(model), restated: ran(text) - notRun.length, notRun };
    console.log(
      `  ..    here: ${here.modelSide} rule(s) on the model side over the document, ${here.restated} of the round trip's own restated over the emitted text; ` +
        `not run: ${here.notRun.join(', ') || 'none'} — spine-core's parse, which only the entry that links spine-core runs, on build and validate: ` +
        `installed, the same \`rigc\` once @esotericsoftware/spine-core is installed beside the package; from a source checkout, \`bun cli.ts\``,
    );
    return { report, here };
  },
  look: (outDir) => `rigc: look at it: rigc render --candidate ${outDir}`,
};

/**
 * ingest — a skeleton back into the two specs that rebuild it.
 *
 * The only command that runs against `build`'s direction, and the contract is an
 * equality rather than a rulebook: `build(ingest(A))` is `A`. Everything it
 * cannot carry is a **finding** printed here with its code, because those lines
 * are what tells an author what the rebuilt rig will not have — they are this
 * command's whole UI, exactly as the validator's messages are `build`'s.
 *
 * ⚠️ It writes both specs even when a blocker was found, and then exits
 * non-zero: a blocker means the rebuild will not be the file that was read, and
 * the useful thing at that point is the spec plus the list of what is missing
 * from it. `build`'s "nothing written" rule is not this rule — that one is about
 * a **gated artifact** on disk, and these two files are inputs to the gate
 * rather than output of it.
 */
export function cmdIngest(flags: Record<string, string>, positional: string[]): void {
  const [source] = positional;
  if (!source) throw new UsageError('ingest takes one path: <skeleton.json>');
  const skeletonPath = resolve(source);
  if (!existsSync(skeletonPath)) throw new UsageError(`nothing at ${skeletonPath}`);
  // The same sentence `resolveArtifacts` refuses a `.spine` with, for the same
  // reason (docs/INGEST.md §5): this reads Spine 4.3 skeleton JSON and nothing
  // else — not a project file, not a binary `.skel`, not the atlas.
  if (!skeletonPath.endsWith('.json')) {
    throw new UsageError(
      `${skeletonPath} is not a .json skeleton — ingest reads Spine 4.3 skeleton JSON and nothing else: not a ` +
        '.spine project, not a binary .skel, not an atlas. Re-export as JSON',
    );
  }
  if (flags.out === undefined) throw new UsageError('ingest needs --out <dir> — the directory to write rig.json and motion.json into');
  const art = flags.art ?? 'loose';
  if (art !== 'loose' && art !== 'none') {
    throw new UsageError(
      `--art is ${JSON.stringify(art)}; it is "loose" (name an image per attachment, for \`build --images <dir>\`) ` +
        'or "none" (state width/height only, for `build --atlas-in <pack>`). A skeleton encodes neither, which is ' +
        'why this is a flag',
    );
  }
  let stage: IngestStage | undefined;
  if (flags.stage !== undefined) {
    const parts = flags.stage.split(',').map(Number);
    if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) {
      throw new UsageError(`--stage is ${JSON.stringify(flags.stage)}; give four numbers, x,y,width,height`);
    }
    stage = { x: parts[0], y: parts[1], width: parts[2], height: parts[3] };
  }
  // By the platform's link rule, as `build`'s is (issues #1773, #1775): `images` below is spelled from it as a relative path.
  const outDir = spelledDir(flags.out);
  /**
   * The rig spec's own `images`, spelled from `--out` the way `build` spells
   * `skeleton.images` from its own output directory — the SAME function, so the
   * two conventions cannot drift (issue #595). Without it the field is left out,
   * an `image` name resolves against the spec's own directory, and every rebuild
   * of the spec has to carry `build --images <dir>`.
   */
  let specImages: string | undefined;
  if (flags.images !== undefined) {
    // Refused rather than ignored, for the reason `chainfit` refuses `--atlas`:
    // a flag that silently does nothing is worse than one that says why it
    // cannot. Measured — an `--art none` spec rebuilt with `--images` naming a
    // directory that does not exist is byte-identical to one rebuilt without
    // it, because no attachment carries an `image` for that directory to be the
    // base of.
    if (art === 'none') {
      throw new UsageError(
        '--images <dir> and --art none contradict: `none` writes width/height and no `image` at all, so the rig ' +
          "spec's `images` directory would be the base of nothing and no rebuild would read it. Use --art loose to " +
          'name an image per attachment, or drop --images — an `--art none` spec rebuilds with `build --atlas-in ' +
          '<pack.atlas>`',
      );
    }
    // Not checked for existence, deliberately: `ingest` reads the skeleton and
    // nothing else, so the parts may well be extracted AFTER the specs are
    // written, and refusing a directory this command never opens would refuse a
    // legitimate order of work. `build` is where a missing PNG is named.
    specImages = relativeImagesPath(outDir, spelledDir(flags.images));
  }
  console.log(`rigc ingest ${skeletonPath}`);
  console.log(`  ..    out  ${outDir}`);
  console.log(`  ..    art  ${art}`);
  if (specImages !== undefined) console.log(`  ..    images ${specImages}  (the rig spec's own, from ${outDir})`);

  /**
   * What the run has to report, however the parse went.
   *
   * 🔒 A spec the tree's own parser refuses is a **finding**, not an escape
   * (issue #692): the three files are written, the coded `BLOCK` line is
   * printed, and the exit code comes off the findings like every other run's.
   * The two specs are read as `unknown` because that is all this function does
   * with them — `JSON.stringify` — and a cast to `RigSpec` here would be this
   * file claiming a parse that did not happen.
   */
  // A rigc build's stage is the model document's beside it, when that document is this skeleton's (issue #907): its header is the
  // setup-pose bounding box. An export, or a skeleton with no such document, is read off its header.
  const documentStage = documentStageBeside(skeletonPath, readFileSync(skeletonPath, 'utf8'));
  if (documentStage !== undefined) {
    console.log(`  ..    stage  ${documentStage === null ? 'none declared' : `${documentStage.width} x ${documentStage.height}`} — read from the ${MODEL_DOCUMENT_FILE} beside it (its spine.sha256 is this skeleton's); the header's box is the setup-pose bounding box`);
  }
  if (flags['stage-box'] !== undefined) console.log(`  ..    stage  read from the bounding box in slot "${flags['stage-box']}" (--stage-box); the header's box is the setup-pose bounding box`);
  let result: { rig: unknown; motion: unknown; findings: IngestFinding[] };
  try {
    result = ingest(readJsonFile(skeletonPath), {
      ...(documentStage === undefined ? {} : { documentStage }),
      name: flags.name ?? basename(skeletonPath, '.json'),
      art,
      images: specImages,
      stage,
      ...(flags['stage-box'] === undefined ? {} : { stageBox: flags['stage-box'] }),
      source: basename(skeletonPath),
      version: readVersion(),
    });
  } catch (err) {
    if (!(err instanceof IngestSpecRefused)) throw err;
    result = { rig: err.rig, motion: err.motion, findings: err.findings };
  }

  mkdirSync(outDir, { recursive: true });
  // Indent 2, which is what `compile` writes the skeleton with. One emitter
  // convention, so a spec and the skeleton it came from read the same way.
  writeFileSync(join(outDir, 'rig.json'), `${JSON.stringify(result.rig, null, 2)}\n`);
  writeFileSync(join(outDir, 'motion.json'), `${JSON.stringify(result.motion, null, 2)}\n`);
  writeFileSync(join(outDir, 'findings.json'), `${JSON.stringify(result.findings, null, 2)}\n`);

  // Grouped by kind rather than printed in discovery order: a blocker is what
  // decides the exit code, and a reader scanning for one should not have to
  // read past a hundred DURATION lines to find it.
  // The gutter words are `INGEST_GUTTERS`, which is also the column
  // `docs/INGEST.md` §2.0's finding-code table is keyed on (issue #675); the
  // line, its pad and its pointer to the code's row are `findingLine`'s (#1397).
  for (const kind of ['blocker', 'judgement', 'lossy'] as const) {
    for (const finding of result.findings.filter((f) => f.kind === kind)) console.log(findingLine(finding));
  }
  console.log(`rigc: wrote ${join(outDir, 'rig.json')}`);
  console.log(`rigc: wrote ${join(outDir, 'motion.json')}`);
  console.log(`rigc: wrote ${join(outDir, 'findings.json')}`);
  // The hint is the command the caller will actually run, so it drops `--images`
  // exactly when the spec now carries the directory itself — a hint that asks for
  // a flag the spec made unnecessary is the defect issue #595 is about, printed.
  const artFlag = art === 'none' ? ' --atlas-in <pack.atlas>' : specImages === undefined ? ' --images <dir>' : '';
  console.log(
    `rigc: build it with  rigc build --rig ${join(outDir, 'rig.json')} --motion ${join(outDir, 'motion.json')}` +
      `${artFlag} --out <dir>`,
  );

  const blockers = result.findings.filter((f) => f.kind === 'blocker');
  if (blockers.length > 0) {
    console.error(
      `rigc: ${blockers.length} blocker(s) — both specs were written, and a build from them will NOT be the ` +
        `skeleton that was read (${[...new Set(blockers.map((f) => f.code))].join(', ')})`,
    );
    process.exit(1);
  }
}

/**
 * split — one authored mesh's pieces, proposed as one mesh each (issue #1414).
 *
 * Reads the two spec files and nothing else: a mesh of several pieces does not
 * compile, so there is no build to read. Writes the proposal — both specs and
 * `split.json` — into an `--out` that is absent or empty, which is the whole of
 * how it never overwrites anything: there is no in-place flag, because the
 * specs it read are the only statement of what the proposal must reproduce,
 * and a proposal nobody has built yet is not something to put over them.
 */
function cmdSplit(flags: Record<string, string>): void {
  for (const flag of ['rig', 'motion', 'slot', 'out'] as const) {
    if (flags[flag] === undefined) throw new UsageError(`split needs --${flag}`);
  }
  // By the platform's link rule, as `build`'s are (issues #1773, #1775): `images` below is spelled from `outDir` to the rig file's
  // directory as a relative path.
  const rigPath = spelledInput(flags.rig, 'file');
  const motionPath = spelledInput(flags.motion, 'file');
  const outDir = spelledDir(flags.out);
  for (const [flag, path] of [['rig', rigPath], ['motion', motionPath]] as const) {
    if (!existsSync(path) || !statSync(path).isFile()) throw new SplitError(`--${flag} ${path}: no file there`, 2);
  }
  if (existsSync(outDir) && (!statSync(outDir).isDirectory() || readdirSync(outDir).length > 0)) {
    throw new SplitError(
      `--out ${outDir} ${statSync(outDir).isDirectory() ? `holds ${readdirSync(outDir).length} entr${readdirSync(outDir).length === 1 ? 'y' : 'ies'}` : 'is a file'}; ` +
        'the proposal is written into an absent or empty directory only, so it never lands on top of a file — the specs it read included',
      2,
    );
  }
  const rig = parseRigSpec(readJsonFile(rigPath), rigPath);
  const motion = parseMotionSpec(readJsonFile(motionPath), motionPath);
  // The rig spec's `images` is relative to the rig file, and the proposal is written somewhere else: restate it from
  // there, so every `image` resolves to the file it resolved to before.
  const imagesDir = resolve(dirname(rigPath), rig.images ?? '.');
  const images = relativeImagesPath(outDir, imagesDir);
  console.log(`rigc split ${rigPath}`);
  console.log(`  ..    motion   ${motionPath}`);
  const result = splitMesh({ rig, motion, slot: flags.slot, ...(flags.attachment === undefined ? {} : { attachment: flags.attachment }), ...(flags.skin === undefined ? {} : { skin: flags.skin }), images });
  if (result.kind === 'whole') {
    console.log(`rigc split: ${result.line}`);
    return;
  }
  for (const line of result.lines) console.log(`  ..    ${line}`);
  console.log(`  ..    images   ${images}  (the rig spec's own, restated from ${outDir} — it resolves to ${imagesDir})`);
  mkdirSync(outDir, { recursive: true });
  writeJson(join(outDir, 'rig.json'), result.rig);
  writeJson(join(outDir, 'motion.json'), result.motion);
  writeJson(join(outDir, 'split.json'), result.record);
  console.log(`rigc: build it with  rigc build --rig ${join(outDir, 'rig.json')} --motion ${join(outDir, 'motion.json')} --out <dir>`);
}

/**
 * The bodies the second entry runs under a name whose full-entry body is the
 * runtime's (`runtime.core` in `COMMANDS`, issue #1060) — registered by
 * `cli_core.ts` alone, beside `CORE_COMMAND_RUNS`. `build` is `runBuild` with
 * this entry's gate: it writes what `cli.ts build` writes. `repack` (issue
 * #1169) is `./repack.ts`'s body with the same gate, for the same reason: it
 * is `build --pack` run over a build's own lifted regions.
 */
// The installed-package byte-drift control also uses this module's join, readFileSync
// and writeFileSync bindings when it replaces the build registration.
export const CORE_ENTRY_RUNS: Readonly<Record<string, CommandRun>> = {
  build: ({ flags, now, sourceDateEpoch }) => runBuild(flags, MODEL_AND_TEXT_GATE, null, now, sourceDateEpoch),
  repack: (args) => cmdRepack(args, MODEL_AND_TEXT_GATE),
};

/**
 * The bodies of every command whose `runtime` is `false` (`COMMANDS`), by
 * name — what both entries register. Nothing this module imports links
 * spine-core; `RC25` in `selftest.ts` follows its imports off the disk.
 */
export const CORE_COMMAND_RUNS: Readonly<Record<string, CommandRun>> = {
  explain: ({ flags }) => cmdExplain(flags),
  ingest: ({ flags, positional }) => cmdIngest(flags, positional),
  split: ({ flags }) => cmdSplit(flags),
  diff: ({ flags, lists, positional }) => cmdDiff(flags, lists, positional),
  check: ({ flags }) => cmdCheck(flags),
  render: ({ flags, raw, now, sourceDateEpoch }) => cmdRender(flags, now === undefined ? undefined : { raw, now: runStampClock(sourceDateEpoch, now) }),
  inspect: ({ flags }) => cmdInspect(flags),
  'texture-scale': ({ flags }) => cmdTextureScale(flags),
  pose: ({ flags }) => cmdPose(flags),
  chainfit: ({ flags }) => cmdChainFit(flags),
  guide: ({ flags, positional }) => cmdGuide(flags, positional),
  skills: ({ flags, positional }) => cmdSkills(flags, positional),
  review: ({ raw }) => cmdDelegate('review', raw),
};
