import { probeDetail } from '../../support/report.ts';
import type { ProbeDirs } from '../../support/probe-refusal.ts';
import { runCli } from '../../support/run-cli.ts';
import { writeProbeRig } from '../../support/probe-rig.ts';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { Physics, Skeleton } from '@esotericsoftware/spine-core';
import { MODEL_DOCUMENT_FILE } from '../../../src/model.ts';
import {
  BACKGROUND,
  framingViewport,
  loadPosable,
  PROTOCOL_FPS,
  renderFrame,
  sampleAnimation,
  sampleSetupPose,
  candidatePosers,
  throughPoser,
  substituteTexture,
  textureSubstitutionFromText,
  type BoneSnapshot,
  type Posed,
  type Poser,
} from '../../../src/render.ts';
import { readRenderHashes } from '../../../tools/render_hashes.ts';
import { readModel, underSkin } from '../../../src/core/index.ts';
import { clipThrough, clipTriangles } from '../../../src/core/clipping.ts';
import { corePoser } from '../../../src/render_core.ts';
import { poseRawSetup } from '../../../src/core/raw.ts';
import { CLIP_PROBE_POLYGON } from '../../support/clip-preview-probes.ts';
import { writeClipPixelProbe, writePolygonClipProbe } from './clip-probes.ts';
import { posedDigests, digestDifferences, poserLine, dirDigests } from './digests.ts';

/** A core poser whose every posed moment moves vertex 0 of its first piece `dx` world units right — `RC02`'s plant. */
function shiftedCorePoser(dx: number): (modelText: string, atlasText: string, where: string, skeleton: { path: string; bytes: Uint8Array }) => Poser {
  return (modelText, atlasText, where, skeleton) => {
    const core = corePoser(modelText, atlasText, where, skeleton);
    const shift = (posed: Posed): Posed => ({
      ...posed,
      pieces: (draw) => posed.pieces(draw).map((piece, i) => (i === 0 ? { ...piece, world: piece.world.map((v, k) => (k === 0 ? v + dx : v)) } : piece)),
    });
    return {
      ...core,
      setup: (skin) => shift(core.setup(skin)),
      animation: (name, skin, fps, count, visit) => core.animation(name, skin, fps, count, (i, posed) => visit(i, shift(posed))),
    };
  };
}

/** The builds and reference digests measured once for all subsequent poser checks. */
export interface Gallery {
  work: string;
  say: (name: string, ok: boolean, detail: string, why: string) => void;
  galleryBuilds: Array<{ name: string; out: string }>;
  coreDigests: Map<string, Map<string, string>>;
}

export function runGalleryPoses(work: string, say: Gallery['say']): Gallery {
  // --- RC01–RC04 and RC06–RC08: the core poser behind the seam (issue #968, step 3d of #380) --
  //
  // `rigc render` poses a rigc build through rigc's own core (`src/render_core.ts`)
  // and a Spine export through spine-core, choosing by what the input carries and
  // saying which on its `poser` line. RC01 holds the core poser to spine-core's
  // on every gallery row, every file a render writes and every piece `check`
  // reads; RC02 plants one vertex in a copy of it and reads red on exactly the
  // rows that pose through it; RC03 holds the `poser` line and `--poser`'s
  // refusals; RC04 a self-crossing clip, which the core refuses by name and the render
  // falls back from, named, beside a convex one it cuts through the core; RC08 the
  // concave and inverse clips the core draws, pixel for pixel (issue #964).
  const coreDigests = new Map<string, Map<string, string>>();
  const spineDigests = new Map<string, Map<string, string>>();
  const galleryBuilds: Array<{ name: string; out: string }> = [];
  {
    const probes: string[] = [];
    const freshPath = join(work, 'fresh-base.json');
    const rows = existsSync(freshPath) ? readRenderHashes(freshPath).recipes : [];
    const width = String(rows.length).length;
    let frames = 0;
    let skinned = '';
    rows.forEach((row, i) => {
      const out = join(work, 'wf', String(i).padStart(width, '0'), 'out');
      const skeleton = join(out, 'skeleton.json');
      const atlas = join(out, 'skeleton.atlas');
      if (!existsSync(skeleton)) {
        probes.push(`${row.name}: no build at ${out}`);
        return;
      }
      galleryBuilds.push({ name: row.name, out });
      const { data, pages } = loadPosable(skeleton, atlas, out);
      const choice = candidatePosers(data, skeleton, atlas, undefined);
      if (choice.core === null) {
        probes.push(`${row.name}: the core poser was not chosen — ${choice.why}`);
        return;
      }
      const core = posedDigests(choice.core, pages, undefined);
      const spine = posedDigests(choice.spine, pages, undefined);
      coreDigests.set(row.name, core);
      spineDigests.set(row.name, spine);
      frames += [...core.keys()].filter((k) => /\/f\d+$/.test(k)).length;
      const diff = digestDifferences(core, spine);
      if (diff.length > 0 || core.size !== spine.size) probes.push(`${row.name}: the core and spine-core posers differ on ${diff.join(', ') || `the roster (${core.size} against ${spine.size})`}`);
      // `--skin`, once: the named default skin through `underSkin` against `setSkin`.
      const skin = data.defaultSkin?.name;
      if (i === 0 && skin !== undefined) {
        const named = digestDifferences(posedDigests(choice.core, pages, skin), posedDigests(choice.spine, pages, skin));
        if (named.length > 0) probes.push(`${row.name} under skin "${skin}": the posers differ on ${named.join(', ')}`);
        skinned = `${row.name} again under skin "${skin}"`;
      }
    });
    if (rows.length === 0) probes.push('RH05 built no gallery row, so nothing was rendered both ways');
    const held = probes.length === 0;
    say(
      'RC01_EVERY_GALLERY_ROW_POSES_THROUGH_THE_CORE_IDENTICAL_TO_SPINE_CORE_IN_EVERY_FILE_AND_PIECE',
      held,
      probeDetail(
        held,
        probes,
        `${coreDigests.size} gallery row(s), each built by RH05 and chosen for the core by its skeleton.model.json, drawn through the core poser and ` +
          `through spine-core: the framing box, ${frames} frame(s)' pixels, every contact sheet, geometry file and bone snapshot set, the setup ` +
          `pose, and the texture-carrying pieces of the setup and of the animation first by name identical on both — and ${skinned || 'no row under a named skin'}`,
      ),
      'issue #968: step 3 of #380 switches the render to the core, and the gate is the same renders, bit-identical — ' +
        'a poser that drew one pixel differently would move every check score measured through it',
    );
  }

  {
    const probes: string[] = [];
    const reds: string[] = [];
    let blind = '';
    for (const { name, out } of galleryBuilds) {
      const skeleton = join(out, 'skeleton.json');
      const atlas = join(out, 'skeleton.atlas');
      const { data, pages } = loadPosable(skeleton, atlas, out);
      const box = framingViewport(data, 256);
      if (box === null) {
        probes.push(`${name} framed to nothing`);
        continue;
      }
      const planted = candidatePosers(data, skeleton, atlas, undefined, shiftedCorePoser(3 / box.scale));
      const theirs = coreDigests.get(name);
      const moved = planted.core === null || theirs === undefined ? [] : digestDifferences(posedDigests(planted.core, pages, undefined), theirs, 1000);
      if (moved.length === 0) probes.push(`${name}: the planted core poser drew what the core poser draws`);
      else reds.push(`${name} (${moved.length})`);
    }
    // A build with its model document taken away poses through spine-core, which the plant cannot reach.
    const first = galleryBuilds[0];
    if (first !== undefined) {
      // A sibling of the build, so the atlas's relative page paths still resolve.
      const copy = join(dirname(first.out), 'rc02-no-model');
      cpSync(first.out, copy, { recursive: true });
      rmSync(join(copy, MODEL_DOCUMENT_FILE));
      const { data, pages } = loadPosable(join(copy, 'skeleton.json'), join(copy, 'skeleton.atlas'), copy);
      const planted = candidatePosers(data, join(copy, 'skeleton.json'), join(copy, 'skeleton.atlas'), undefined, shiftedCorePoser(1000));
      const spine = spineDigests.get(first.name);
      if (planted.core !== null) probes.push(`${first.name} without its ${MODEL_DOCUMENT_FILE} still chose the core poser`);
      else if (spine !== undefined) {
        const drawn = throughPoser(planted, (poser) => posedDigests(poser, pages, undefined));
        const differ = digestDifferences(drawn.value, spine);
        if (drawn.poser !== 'spine' || differ.length > 0) probes.push(`${first.name} without its model document drew through ${drawn.poser} and differs on ${differ.join(', ') || 'nothing'}`);
        else blind = `${first.name} with its ${MODEL_DOCUMENT_FILE} removed poses through spine-core and stays identical under the plant`;
      }
    }
    const held = probes.length === 0 && reds.length === galleryBuilds.length && blind !== '';
    say(
      'RC02_ONE_VERTEX_PLANTED_IN_A_COPY_OF_THE_CORE_POSER_IS_RED_ON_EXACTLY_THE_ROWS_THAT_POSE_THROUGH_IT',
      held,
      probeDetail(
        held,
        probes,
        `vertex 0 of the first piece of every posed moment moved three pixels right in a copy of the core poser: red on ${reds.length} of ` +
          `${galleryBuilds.length} gallery row(s) — ${reds.join(', ')} digest(s) moved — and ${blind}`,
      ),
      'RC01 reads identical, which a poser that was never consulted would read too; the plant is what shows the renders ' +
        'go through the core, and the row without a model document what shows the choice routes by the input',
    );
  }

  {
    const probes: string[] = [];
    const seen: string[] = [];
    const first = galleryBuilds[0];
    if (first === undefined) probes.push('no gallery build to render');
    else {
      const render = (candidate: string, label: string, extra: string[] = []): { run: ReturnType<typeof runCli>; dir: string } => {
        const dir = join(work, `rc03-${label}`);
        return { run: runCli(['render', '--candidate', candidate, '--out', dir, ...extra]), dir };
      };
      const auto = render(first.out, 'auto');
      const autoLine = poserLine(auto.run.stdout);
      if (auto.run.status !== 0 || autoLine !== `rigc core — ${join(first.out, MODEL_DOCUMENT_FILE)}`) probes.push(`a rigc build rendered with exit ${auto.run.status} and poser line ${JSON.stringify(autoLine)}`);
      const spine = render(first.out, 'spine', ['--poser', 'spine']);
      const spineLine = poserLine(spine.run.stdout);
      if (spine.run.status !== 0 || spineLine !== 'spine-core — --poser spine') probes.push(`--poser spine rendered with exit ${spine.run.status} and poser line ${JSON.stringify(spineLine)}`);
      const differ = digestDifferences(dirDigests(auto.dir), dirDigests(spine.dir));
      if (differ.length > 0 || dirDigests(auto.dir).size === 0) probes.push(`the core render and the --poser spine render differ on ${differ.join(', ') || 'nothing — and wrote nothing'}`);
      seen.push(JSON.stringify(autoLine.split(' — ')[0]), JSON.stringify(spineLine));
      const bare = join(dirname(first.out), 'rc03-no-model');
      cpSync(first.out, bare, { recursive: true });
      rmSync(join(bare, MODEL_DOCUMENT_FILE));
      const fallback = render(bare, 'bare');
      const bareLine = poserLine(fallback.run.stdout);
      if (fallback.run.status !== 0 || !bareLine.startsWith(`spine-core — no ${MODEL_DOCUMENT_FILE} beside `)) probes.push(`a build without its model document rendered with exit ${fallback.run.status} and poser line ${JSON.stringify(bareLine)}`);
      seen.push(JSON.stringify(bareLine.split(' beside ')[0]));
      const forced = render(bare, 'forced', ['--poser', 'core']);
      if (forced.run.status !== 2 || !forced.run.stderr.includes(`rigc render: --poser core: no ${MODEL_DOCUMENT_FILE} beside `) || existsSync(forced.dir)) {
        probes.push(`--poser core on a build without its model document exited ${forced.run.status}, wrote ${existsSync(forced.dir) ? 'a directory' : 'nothing'} and said ${JSON.stringify(forced.run.stderr.trim().split('\n')[0])}`);
      }
      const bogus = render(first.out, 'bogus', ['--poser', 'bogus']);
      if (bogus.run.status !== 2 || !bogus.run.stderr.includes('--poser "bogus": known posers are core, spine')) probes.push(`--poser bogus exited ${bogus.run.status}: ${JSON.stringify(bogus.run.stderr.trim().split('\n')[0])}`);
      // A model document from another build: its rosters are not the skeleton's.
      const stale = join(dirname(first.out), 'rc03-stale');
      cpSync(first.out, stale, { recursive: true });
      const modelPath = join(stale, MODEL_DOCUMENT_FILE);
      const model = JSON.parse(readFileSync(modelPath, 'utf8')) as { animations: Array<{ name: string }>; editorOrder?: { animations: string[] } };
      if (model.animations.length > 0) {
        // A document consistent in itself (issue #1026: its editor order names the renamed animation too), and another build's.
        const was = model.animations[0].name;
        model.animations[0].name = `${was}-renamed`;
        if (model.editorOrder !== undefined) model.editorOrder.animations = model.editorOrder.animations.map((n) => (n === was ? `${was}-renamed` : n));
        writeFileSync(modelPath, `${JSON.stringify(model, null, 2)}\n`);
        const staleRun = render(stale, 'stale');
        const staleLine = poserLine(staleRun.run.stdout);
        if (staleRun.run.status !== 0 || !staleLine.includes('does not describe') || !staleLine.includes('the animations (names or durations) differ')) probes.push(`a model document from another build rendered with poser line ${JSON.stringify(staleLine)}`);
        else seen.push(JSON.stringify(`…${staleLine.slice(staleLine.indexOf(': the animations'))}`));
      }
      const forcedFirst = forced.run.stderr.trim().split('\n')[0];
      seen.push(`--poser core there: exit 2 "${forcedFirst.slice(0, forcedFirst.indexOf(' beside ') < 0 ? 60 : forcedFirst.indexOf(' beside '))} …"`);
    }
    const held = probes.length === 0;
    say(
      'RC03_THE_RENDER_NAMES_ITS_POSER_AND_WHY_AND_POSER_CORE_ON_AN_INPUT_THAT_CANNOT_CARRY_IT_IS_REFUSED',
      held,
      probeDetail(held, probes, `poser lines read ${seen.join(', ')}; the core render and --poser spine write byte-identical directories; --poser bogus refused naming the posers`),
      'issue #968: two posers behind one seam are two opinions about one pose, so which one drew a frame set has to be ' +
        'said where the run is read — a fallback nobody can see is the silent second opinion the seam exists to prevent',
    );
  }

  {
    const probes: string[] = [];
    let figures = '';
    // A bowtie: edges 0 and 2 cross. The core draws a concave or inverse clip since issue #964 (RC08), and refuses one that is not simple.
    const concave = writePolygonClipProbe([-2, -2, 2, 2, 2, -2, -2, 2]);
    const convex = writePolygonClipProbe(CLIP_PROBE_POLYGON);
    for (const [label, probe] of [['self-crossing', concave], ['convex', convex]] as const) {
      if (probe.status !== 0) probes.push(`the ${label} clip probe did not build: ${probe.stderr.trim().split('\n')[0]}`);
    }
    if (probes.length === 0) {
      const run = (outDir: string, label: string, extra: string[] = []): { run: ReturnType<typeof runCli>; dir: string } => {
        const dir = join(work, `rc04-${label}`);
        return { run: runCli(['render', '--candidate', outDir, '--geometry', '--out', dir, ...extra]), dir };
      };
      const auto = run(concave.dirs.outDir, 'concave');
      const line = poserLine(auto.run.stdout);
      if (auto.run.status !== 0 || !line.startsWith('spine-core — the core refused this input: ') || !line.includes('slot "mask" starts clip "mask"') || !line.includes('cross or touch')) {
        probes.push(`the self-crossing clip rendered with exit ${auto.run.status} and poser line ${JSON.stringify(line)}`);
      }
      const spine = run(concave.dirs.outDir, 'concave-spine', ['--poser', 'spine']);
      const differ = digestDifferences(dirDigests(auto.dir), dirDigests(spine.dir));
      if (differ.length > 0) probes.push(`the fallback render and --poser spine differ on ${differ.join(', ')}`);
      const forced = run(concave.dirs.outDir, 'concave-core', ['--poser', 'core']);
      if (forced.run.status !== 2 || !forced.run.stderr.includes('--poser core: the core refused this input: ') || !forced.run.stderr.includes('slot "mask"') || existsSync(forced.dir)) {
        probes.push(`--poser core on the self-crossing clip exited ${forced.run.status} and said ${JSON.stringify(forced.run.stderr.trim().split('\n')[0])}`);
      }
      const cut = run(convex.dirs.outDir, 'convex');
      const cutSpine = run(convex.dirs.outDir, 'convex-spine', ['--poser', 'spine']);
      const cutLine = poserLine(cut.run.stdout);
      const cutDiffer = digestDifferences(dirDigests(cut.dir), dirDigests(cutSpine.dir));
      if (cut.run.status !== 0 || !cutLine.startsWith('rigc core — ') || cutDiffer.length > 0) probes.push(`the convex clip rendered through ${JSON.stringify(cutLine)} and differs from spine-core on ${cutDiffer.join(', ') || 'nothing'}`);
      // The convex clip does cut: a render with the clip slot hidden still clips, so compare against a probe's `block` drawn whole.
      const posable = loadPosable(join(convex.dirs.outDir, 'skeleton.json'), join(convex.dirs.outDir, 'skeleton.atlas'), convex.dirs.outDir);
      const core = candidatePosers(posable.data, join(convex.dirs.outDir, 'skeleton.json'), join(convex.dirs.outDir, 'skeleton.atlas'), undefined).core;
      const pieces = core === null ? [] : sampleSetupPose(core)[0].pieces;
      const block = pieces.find((p) => p.slot === 'block');
      if (block === undefined || block.kind !== 'mesh') probes.push(`the convex clip left "block" as ${block?.kind ?? 'nothing'} through the core, not the cut mesh the clipper returns`);
      figures =
        `a bowtie clip (edges 0 and 2 cross) renders through spine-core with the poser line ${JSON.stringify(line.slice(0, line.indexOf(', and ') < 0 ? 80 : line.indexOf(', and ')))}…, ` +
        `byte-identical to --poser spine, and --poser core on it exits 2 naming slot "mask"; the square clip cuts "block" into ${block?.kind === 'mesh' ? block.triangles.length / 3 : 0} ` +
        'triangle(s) through the core, every file identical to spine-core';
    }
    for (const probe of [concave, convex]) rmSync(probe.dirs.dir, { recursive: true, force: true });
    const held = probes.length === 0;
    say(
      'RC04_A_SELF_CROSSING_CLIP_IS_REFUSED_BY_THE_CORE_BY_NAME_AND_THE_RENDER_FALLS_BACK_SAYING_SO',
      held,
      probeDetail(held, probes, figures),
      'issue #964: the core draws a concave or inverse clip through a decomposition of its own (RC08), but the runtime\'s ' +
        'coverage of a polygon that is not simple is its own triangulation\'s — a self-overlapping fan read an area that is ' +
        'neither its even-odd nor its non-zero fill. The core refuses it rather than guess, and a render must neither draw a ' +
        'guessed clip nor fall back without saying so',
    );
  }

  {
    const probes: string[] = [];
    let figures = '';
    const first = galleryBuilds[0];
    if (first === undefined) probes.push('no gallery build to edit');
    else {
      // A sibling of the build, so the atlas's relative page paths still resolve; the model is copied unedited.
      const edited = join(dirname(first.out), 'rc06-edited');
      cpSync(first.out, edited, { recursive: true });
      const skeletonPath = join(edited, 'skeleton.json');
      const skeleton = JSON.parse(readFileSync(skeletonPath, 'utf8')) as { bones: Array<Record<string, unknown>> };
      const bone = skeleton.bones.find((b) => b.parent !== undefined) ?? skeleton.bones[0];
      bone.x = (typeof bone.x === 'number' ? bone.x : 0) + 7;
      writeFileSync(skeletonPath, JSON.stringify(skeleton, null, 2));
      const found = createHash('sha256').update(readFileSync(skeletonPath)).digest('hex');
      const recorded = (JSON.parse(readFileSync(join(edited, MODEL_DOCUMENT_FILE), 'utf8')) as { spine: { sha256: string } }).spine.sha256;
      const render = (label: string, extra: string[] = []): { run: ReturnType<typeof runCli>; dir: string } => {
        const dir = join(work, `rc06-${label}`);
        return { run: runCli(['render', '--candidate', edited, '--out', dir, ...extra]), dir };
      };
      const auto = render('auto');
      const line = poserLine(auto.run.stdout);
      if (auto.run.status !== 0 || !line.startsWith('spine-core — the core refused ') || !line.includes(`is not the skeleton.json`) || !line.includes(found) || !line.includes(recorded)) {
        probes.push(`an edited skeleton.json beside its build's document rendered with exit ${auto.run.status} and poser line ${JSON.stringify(line)}`);
      }
      const spine = render('spine', ['--poser', 'spine']);
      const differ = digestDifferences(dirDigests(auto.dir), dirDigests(spine.dir));
      if (differ.length > 0) probes.push(`the fallback and --poser spine differ on ${differ.join(', ')}`);
      const unedited = join(work, 'rc06-unedited');
      runCli(['render', '--candidate', first.out, '--out', unedited]);
      if (digestDifferences(dirDigests(auto.dir), dirDigests(unedited)).length === 0) probes.push(`bone "${String(bone.name)}" moved 7 units and the frames did not move, so the fallback was not shown to draw the edited file`);
      const forced = render('core', ['--poser', 'core']);
      if (forced.run.status !== 2 || !forced.run.stderr.includes('--poser core: the core refused ') || !forced.run.stderr.includes('is not the skeleton.json') || existsSync(forced.dir)) {
        probes.push(`--poser core on the edited pair exited ${forced.run.status} and said ${JSON.stringify(forced.run.stderr.trim().split('\n')[0])}`);
      }
      figures =
        `bone "${String(bone.name)}" x +7 in a copy of ${first.name}'s skeleton.json, its ${MODEL_DOCUMENT_FILE} unedited: the file hashes to ${found.slice(0, 12)}… where the document records ${recorded.slice(0, 12)}…, ` +
        'the render poses it through spine-core naming both digests, byte-identical to --poser spine and moved from the unedited build\'s frames, and --poser core exits 2 by name';
    }
    const held = probes.length === 0;
    say(
      'RC06_A_SKELETON_JSON_EDITED_AFTER_THE_BUILD_IS_POSED_THROUGH_SPINE_CORE_NAMING_THE_DIGESTS',
      held,
      probeDetail(held, probes, figures),
      'issue #968: the pair and the document are one build output, and the render drew an edited Spine file from the document it was built with — the build\'s rig, exit 0, where RF89/RF91/RF93 expect the file\'s own refusal. The digest is the binding and the fallback is named',
    );
  }

  {
    // RC07 — a bone the posed skin leaves unposed: `arm` skin-required and named by no skin the render poses,
    // `hand` below it (not skin-required, so the runtime's flag reads it active), and a two-bone ik over both
    // that writes into their zero matrices. Measured: spine-core leaves `hand`'s b and d at -0 (rotationY
    // -179.99999734), the core at +0 (rotationY 0) until issue #979, which applies an ik naming an inactive bone
    // from the frame a fresh skeleton holds; a one-bone ik on `hand` left spine-core's at zeros and the core's at
    // NaN until the same issue. Both now agree to the sign of every zero, and the -0 is still there for the seam to
    // replace: it writes every unposed bone as the zero transform (`inactiveBoneSnapshot`).
    const probes: string[] = [];
    let figures = '';
    const makeProbe = (label: string, ik: string[]): { dirs: ProbeDirs; status: number | null; stderr: string } => {
      const dirs = writeProbeRig({
        bones: [
          { name: 'root' },
          { name: 'mid', parent: 'root', x: 3, length: 5 },
          { name: 'tgt', parent: 'root', x: 20, y: 9 },
          { name: 'arm', parent: 'mid', x: 10, y: 4, rotation: 30, length: 8, skin: true },
          { name: 'hand', parent: 'arm', x: 8, length: 4 },
        ],
        slots: [{ name: 'block', bone: 'root', attachment: 'block' }, { name: 'marker', bone: 'hand', attachment: 'marker' }],
        skins: { default: { block: { block: { image: 'block.png' } } }, extra: { attachments: { marker: { marker: { image: 'marker.png' } } }, bones: ['arm'] } },
        constraints: [{ type: 'ik', name: `ik-${label}`, bones: ik, target: 'tgt' }],
      });
      const motionPath = join(dirs.dir, 'probe.motion.json');
      writeFileSync(motionPath, `${JSON.stringify({ spec: 'rigc-motion/1', archetype: 'static_probe', cut: 'static_probe', easings: {}, animations: { spin: { duration: 1, loop: false, tracks: [{ bone: 'tgt', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 1, v: [170] }] }] } } }, null, 2)}\n`);
      const build = runCli(['build', '--rig', dirs.rigPath, '--motion', motionPath, '--images', dirs.dir, '--out', dirs.outDir, '--copy-images']);
      return { dirs, status: build.status, stderr: build.stderr };
    };
    const zero = (b: BoneSnapshot | undefined): boolean => b !== undefined && [b.a, b.b, b.c, b.d, b.worldX, b.worldY, b.rotationX, b.rotationY, b.scaleX, b.scaleY].every((v) => Object.is(v, 0));
    const read: string[] = [];
    for (const [label, ik] of [['two-bone', ['arm', 'hand']], ['one-bone', ['hand']]] as const) {
      const probe = makeProbe(label, [...ik]);
      if (probe.status !== 0) {
        probes.push(`the ${label} probe did not build: ${probe.stderr.trim().split('\n')[0]}`);
        continue;
      }
      const out = probe.dirs.outDir;
      const { data } = loadPosable(join(out, 'skeleton.json'), join(out, 'skeleton.atlas'), out);
      const choice = candidatePosers(data, join(out, 'skeleton.json'), join(out, 'skeleton.atlas'), undefined);
      if (choice.core === null) {
        probes.push(`the ${label} probe did not choose the core: ${choice.why}`);
        continue;
      }
      // What each runtime holds for `hand` under no skin, before the seam's rule: the reason it exists.
      const sk = new Skeleton(data);
      sk.setupPose();
      sk.update(0);
      sk.updateWorldTransform(Physics.reset);
      const spineHand = sk.findBone('hand')?.appliedPose;
      const coreHand = poseRawSetup(underSkin(readModel(readFileSync(join(out, MODEL_DOCUMENT_FILE), 'utf8')), 'default')).bones.find((b) => b.name === 'hand');
      const sign = (v: number | undefined): string => (v === undefined ? '?' : Object.is(v, -0) ? '-0' : String(v));
      const held = `spine-core b ${sign(spineHand?.b)}, core b ${sign(coreHand?.b)}`;
      const agree = spineHand !== undefined && coreHand !== undefined && [spineHand.a, spineHand.b, spineHand.c, spineHand.d].every((v, i) => Object.is(v, [coreHand.a, coreHand.b, coreHand.c, coreHand.d][i]));
      // Since issue #979 both probes' runtimes agree on a fresh skeleton, the sign of every zero included; the two-bone probe still leaves a -0 in hand's b, which the snapshot would read as rotationY -179.99999734 — the value the seam's zero snapshot exists to replace.
      if (!agree) probes.push(`the ${label} probe's runtimes differ on hand's matrix (${held}) — issue #979 made them agree`);
      if (label === 'two-bone' && !Object.is(spineHand?.b, -0)) probes.push(`the two-bone probe left hand's b at ${sign(spineHand?.b)}, not -0, so the zero snapshot has nothing to replace`);
      const bones = (poser: Poser): Array<BoneSnapshot[] | null> => sampleAnimation(poser, 'spin', PROTOCOL_FPS, { bones: true }).map((f) => f.bones ?? null);
      const a = bones(choice.core);
      const b = bones(choice.spine);
      if (JSON.stringify(a.map((f) => f?.map((x) => [x.name, ...Object.values(x).slice(1).map((v) => (Object.is(v, -0) ? '-0' : v))]))) !== JSON.stringify(b.map((f) => f?.map((x) => [x.name, ...Object.values(x).slice(1).map((v) => (Object.is(v, -0) ? '-0' : v))])))) {
        probes.push(`the ${label} probe's bone snapshots differ between the posers`);
      }
      if (!a.every((f) => zero(f?.find((x) => x.name === 'hand')) && zero(f?.find((x) => x.name === 'arm')))) probes.push(`the ${label} probe's unposed bones are not the zero snapshot in every frame`);
      if (a.every((f) => zero(f?.find((x) => x.name === 'mid')))) probes.push(`the ${label} probe's posed bone "mid" was zeroed too`);
      const auto = runCli(['render', '--candidate', out, '--geometry', '--out', join(work, `rc07-${label}`)]);
      const spine = runCli(['render', '--candidate', out, '--geometry', '--out', join(work, `rc07-${label}-spine`), '--poser', 'spine']);
      const line = poserLine(auto.stdout);
      const differ = digestDifferences(dirDigests(join(work, `rc07-${label}`)), dirDigests(join(work, `rc07-${label}-spine`)));
      if (auto.status !== 0 || spine.status !== 0 || !line.startsWith('rigc core — ') || differ.length > 0) probes.push(`the ${label} probe rendered with exits ${auto.status}/${spine.status}, poser line ${JSON.stringify(line)}, differing on ${differ.join(', ') || 'nothing'}`);
      read.push(`${label} ik (${held})`);
      rmSync(probe.dirs.dir, { recursive: true, force: true });
    }
    figures =
      `a skin-required "arm" no posed skin names and its child "hand" (flagged active, never posed), under ${read.join('; ')} — both probes' runtimes agreeing to the sign of every zero since issue #979, the two-bone probe's -0 left for the seam to replace: both posers write the zero snapshot for ` +
      'the two unposed bones in every frame and the posed ones as posed, and `render --geometry` through the core is byte-identical to --poser spine';
    const held = probes.length === 0 && read.length === 2;
    say(
      'RC07_A_BONE_THE_POSED_SKIN_LEAVES_UNPOSED_IS_THE_ZERO_SNAPSHOT_IN_BOTH_POSERS',
      held,
      probeDetail(held, probes, figures),
      'issue #968, the private corpus: two rigs read 508 bone rotations of 179.99999734 through spine-core and 0 through the core, every pixel equal — the sign of a zero in an unposed bone\'s matrix, which a constraint over it wrote. A value neither runtime poses is defined by the seam, not relayed from one of them. Issue #979 made both iks agree on a fresh skeleton; the two-bone ik names an inactive bone, and sample after sample what the runtime writes there depends on the pass before, which the snapshot does not relay',
    );
  }

  {
    // RC08 — issue #964: the concave and inverse clips the core draws, pixel for pixel. Each probe is posed through the core and through
    // spine-core and drawn at two sizes: every frame, sheet, geometry file and bone set identical. The rasteriser samples a clipped
    // triangle at its SOURCE triangle's affine UV (`Mesh.source`), so the core's decomposition and the runtime's draw the same pixels.
    // The plant: the core poser with region 0 of each clip's plan dropped, red on every probe the core decomposes.
    const probes: string[] = [];
    let figures = '';
    const notch = [-30, -30, 30, -30, 30, 30, 0, 0, -30, 30];
    const star = [0, 40, 9, 12, 38, 12, 15, -5, 24, -38, 0, -16, -24, -38, -15, -5, -38, 12, -9, 12];
    const cases: Array<[string, number[], { inverse?: boolean; convex?: boolean; rotation?: number; scale?: number }, boolean]> = [
      ['a notched square', notch, {}, true],
      ['the notch turned 33° and scaled 1.37', notch, { rotation: 33, scale: 1.37 }, true],
      ['an L turned −71° and scaled 0.63', [-30, -30, 30, -30, 30, 0, 0, 0, 0, 30, -30, 30], { rotation: -71, scale: 0.63 }, true],
      ['a ten-point star turned 17.5° and scaled 1.9', star, { rotation: 17.5, scale: 1.9 }, true],
      ['a concave polygon with a collinear vertex', [-30, -30, 0, -30, 30, -30, 30, 30, 0, 0, -30, 30], {}, true],
      ['an inverse notch turned 29° and scaled 0.8', notch, { inverse: true, rotation: 29, scale: 0.8 }, true],
      ['a notch under convex: true', notch, { convex: true }, false],
      ['a convex square with a repeated vertex', [-30, -30, 30, -30, 30, -30, 30, 30, -30, 30], {}, false],
    ];
    const dropped = (modelText: string, atlasText: string, where: string, skeleton: { path: string; bytes: Uint8Array }): Poser =>
      corePoser(modelText, atlasText, where, skeleton, (shape, v, t, uv) => clipThrough(shape, v, t, uv, clipTriangles, { dropRegion: 0 }));
    let frames = 0;
    let red = 0;
    let decomposed = 0;
    let unmapped = 0;
    for (const [label, polygon, flags, cutsIntoPieces] of cases) {
      const probe = writeClipPixelProbe(polygon, flags);
      try {
        if (probe.status !== 0) {
          probes.push(`${label}: the probe did not build: ${probe.stderr.trim().split('\n')[0]}`);
          continue;
        }
        const skeleton = join(probe.outDir, 'skeleton.json');
        const atlas = join(probe.outDir, 'skeleton.atlas');
        const { data, pages } = loadPosable(skeleton, atlas, probe.outDir);
        const choice = candidatePosers(data, skeleton, atlas, undefined);
        if (choice.core === null) {
          probes.push(`${label}: the core poser was not chosen — ${choice.why}`);
          continue;
        }
        // The texture-carrying piece LISTS differ by construction (each side's own decomposition); what they draw is compared as pixels,
        // re-seated on the probe's own atlas through the drawing's coordinates (`substituteTexture`, the source map's art UVs included).
        const substitution = textureSubstitutionFromText(readFileSync(atlas, 'utf8'), probe.outDir);
        const withSubstitute = new Map([...pages, ...substitution.pages]);
        const substituted = (poser: Poser, side: number): string[] => {
          const viewport = framingViewport(poser, side);
          if (viewport === null) return ['no viewport'];
          return sampleAnimation(poser, 'slide', PROTOCOL_FPS, { texture: true }).map((f) =>
            createHash('sha256').update(renderFrame(substituteTexture(f, substitution).frame, withSubstitute, viewport, BACKGROUND).data).digest('hex'),
          );
        };
        for (const side of [128, 700]) {
          const core = posedDigests(choice.core, pages, undefined, side);
          const spine = posedDigests(choice.spine, pages, undefined, side);
          frames += [...core.keys()].filter((k) => /\/f\d+$/.test(k)).length;
          const diff = digestDifferences(core, spine).filter((k) => !k.startsWith('texture/'));
          if (diff.length > 0 || core.size !== spine.size) probes.push(`${label} at ${side} px: the core and spine-core renders differ on ${diff.join(', ') || 'the roster'}`);
          const a = substituted(choice.core, side);
          const b = substituted(choice.spine, side);
          const moved = a.filter((h, i) => h !== b[i]).length;
          if (moved > 0 || a.length !== b.length) probes.push(`${label} at ${side} px: ${moved} of ${a.length} texture-substituted frame(s) differ between the posers`);
        }
        if (label === 'a notched square') {
          // The second plant: the source map stripped from both posers' pieces — each clipped triangle sampled at its own float32 corners, the
          // rasteriser before issue #964's decision. The two decompositions must then show, or the probe could not see what the source map fixes.
          const stripped = (poser: Poser): Poser => {
            const strip = (posed: Posed): Posed => ({ ...posed, pieces: (draw) => posed.pieces(draw).map((p) => (p.kind === 'mesh' ? { ...p, source: undefined } : p)) });
            return { ...poser, setup: (skin) => strip(poser.setup(skin)), animation: (name, skin, fps, count, visit) => poser.animation(name, skin, fps, count, (i, posed) => visit(i, strip(posed))) };
          };
          const without = digestDifferences(posedDigests(stripped(choice.core), pages, undefined, 700), posedDigests(stripped(choice.spine), pages, undefined, 700), 99).filter((k) => /\/f\d+$/.test(k));
          if (without.length === 0) probes.push(`${label}: with the source map stripped from both posers the renders still read identical, so the probe cannot see the decomposition`);
          else unmapped = without.length;
        }
        if (cutsIntoPieces) {
          decomposed++;
          const planted = candidatePosers(data, skeleton, atlas, undefined, dropped).core;
          if (planted === null) probes.push(`${label}: the planted core poser was not chosen`);
          else if (digestDifferences(posedDigests(planted, pages, undefined, 128), posedDigests(choice.spine, pages, undefined, 128)).length > 0) red++;
          else probes.push(`${label}: region 0 of the plan dropped and the render read identical, so the probe held nothing`);
        }
      } catch (err) {
        probes.push(`${label}: ${(err as Error).message}`);
      } finally {
        rmSync(probe.dir, { recursive: true, force: true });
      }
    }
    figures =
      `${cases.length} clip probes (${cases.map((c) => c[0]).join('; ')}), each posed through the core and through spine-core at 128 and 700 px: ` +
      `${frames} frames and every sheet, geometry file, bone set and setup pose identical, and every frame re-seated through the texture substitution identical; region 0 of the plan dropped red on ${red} of the ${decomposed} the core decomposes; the source map stripped from both posers' pieces red on ${unmapped} frame(s) of the notched square at 700 px`;
    const held = probes.length === 0;
    say(
      'RC08_A_CONCAVE_OR_INVERSE_CLIP_DRAWS_THROUGH_THE_CORE_PIXEL_IDENTICAL_TO_SPINE_CORE_AND_A_DROPPED_PIECE_IS_RED',
      held,
      probeDetail(held, probes, figures),
      'issue #964: the runtime\'s triangle list under a concave or inverse clip is its own decomposition and is not reproduced. The render samples a ' +
        'clipped triangle at its source triangle\'s affine UV, so any decomposition that covers the same area draws the same pixels — ' +
        'measured before that change at up to 50 pixels one level off per frame set, and the reference itself moved as much when the same polygon was spelled from another vertex',
    );
  }

  return { work, say, galleryBuilds, coreDigests };
}
