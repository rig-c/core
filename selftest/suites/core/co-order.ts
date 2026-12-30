import { floorProbes } from '../../support/floor-probes.ts';
import { probeDetail } from '../../support/report.ts';
import { harnessTemp } from '../../support/harness-temp.ts';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { compile, headerBoundsOf, SPINE_VERSION } from '../../../src/compile.ts';
import { ingest } from '../../../src/ingest.ts';
import { modelDocument } from '../../../src/model.ts';
import type { CompileResult } from '../../../src/types.ts';
import { posableFromText } from '../../../src/render.ts';
import { spineStage } from '../../../src/validate.ts';
import { compareDumps, dumpSkeleton, loadOracleData, type OracleOptions, uvSourceOf, coreDump } from '../../../tools/pose_oracle.ts';
import { readModel } from '../../../src/core/index.ts';
import { regionCorners } from '../../../src/core/vertices.ts';
import { boundsOfTexts } from '../../../tools/core_gate.ts';
import { INTEGER_LIKE_NAMES, integerNamedBuilds } from '../../support/integer-name-probes.ts';
import { type CoreContext } from './context.ts';

export function runCoOrder(
  { parent, say, root, work, names, galleryRoot }: CoreContext,
): void {

  // --- CO33, CO34: issue #1039 — the order of an animation's bone timelines, and whether it reaches a pose --------
  // The core applies an animation's bone timelines bone by bone in the document's order and, on one bone, timeline by timeline
  // in the document's order; spine-core in the order the file keys them. An integer-like bone name puts the first of those
  // orders apart (CO33), and no name puts the second apart, because a bone's timelines are keyed by the ten words of the
  // format; the order of two timelines writing one property on one bone is still a posed value (CO34). Both under `--raw`.
  const ORDER_RAW: OracleOptions = { phase: 'grid', samples: 9, skin: 'all', physics: 'none', dt: null, raw: true };
  /** spine-core's raw grid against the core's over one Spine pair and one document: the comparison. */
  const orderCompare = (skeletonText: string, atlasText: string, modelText: string, where: string): ReturnType<typeof compareDumps> =>
    compareDumps(dumpSkeleton(loadOracleData(skeletonText, atlasText, where), ORDER_RAW), coreDump(readModel(modelText, where), ORDER_RAW, {}, uvSourceOf(atlasText, modelText)), { xy: 0, m: 0 });
  type OrderDoc = { animations: Array<{ name: string; bones: Array<{ name: string; timelines: Array<{ name: string; keys: Array<Record<string, unknown>> }> }> }> };
  /** A document with `edit` applied, spelled back as `modelDocument` spells it. */
  const editedDocument = (text: string, edit: (doc: OrderDoc) => void): string => {
    const doc = JSON.parse(text) as OrderDoc;
    edit(doc);
    return `${JSON.stringify(doc, null, 2)}\n`;
  };
  if (parent) {
    const probes: string[] = [];
    const rows: string[] = [];
    let apart = 0;
    let boneSamples = 0;
    const built = integerNamedBuilds();
    const walk = built?.builds.find((b) => b.name === 'gallery/walk renamed');
    if (built === null) probes.push('gallery/nod or gallery/walk is not in the tree, so the probe was not built');
    else if (walk === undefined) probes.push(`the walk probe was not built: ${built.refused.join('; ') || 'no refusal named'}`);
    else {
      const { skeletonText, atlasText } = walk.result;
      const data = loadOracleData(skeletonText, atlasText, walk.name);
      const model = readModel(walk.v3, walk.name);
      for (const anim of data.animations) {
        const loaded: string[] = [];
        for (const t of anim.timelines) {
          const index = (t as unknown as { boneIndex?: unknown }).boneIndex;
          if (typeof index === 'number' && !loaded.includes(data.bones[index].name)) loaded.push(data.bones[index].name);
        }
        const core = model.animations.find((a) => a.name === anim.name)?.timelines.bones.map((b) => b.name) ?? [];
        if (core.join('\u0000') !== loaded.join('\u0000')) {
          apart++;
          if (apart === 1) rows.push(`"${anim.name}": the core applies [${core.join(', ')}], spine-core [${loaded.join(', ')}]`);
        }
      }
      // The document as built, at /3 and /2; every animation's bones reversed, which no order of the file is; and the sensitivity
      // control — one key of bone "5" one unit off — which must differ, or the comparison sees nothing of the bones it claims.
      const reversed = editedDocument(walk.v3, (doc) => doc.animations.forEach((a) => a.bones.reverse()));
      for (const [label, text] of [['/3', walk.v3], ['/2', walk.v2], ['/3 with every animation\'s bones reversed', reversed]] as const) {
        const c = orderCompare(skeletonText, atlasText, text, `${walk.name} ${label}`);
        boneSamples += c.boneSamples;
        if (!c.identical) probes.push(`${walk.name} ${label}: the core's raw grid differs from spine-core's — ${c.first}`);
      }
      const moved = editedDocument(walk.v3, (doc) => {
        const key = doc.animations[0]?.bones.find((b) => b.name === INTEGER_LIKE_NAMES[0])?.timelines[0]?.keys[1];
        if (key !== undefined && typeof key.x === 'number') key.x += 1;
      });
      if (moved === walk.v3) probes.push(`${walk.name}: bone "${INTEGER_LIKE_NAMES[0]}" has no second key with an x to move, so the sensitivity control planted nothing`);
      else if (orderCompare(skeletonText, atlasText, moved, `${walk.name} one key moved`).identical) probes.push(`${walk.name}: a key of bone "${INTEGER_LIKE_NAMES[0]}" one unit off read identical to spine-core, so the comparison sees nothing of the bones`);
      for (const d of built.dirs) rmSync(d, { recursive: true, force: true });
    }
    probes.push(...floorProbes([[apart, 1, `${apart} animation(s) whose bone timelines the core applies in another order than spine-core`]], 'so the probe does not put the two orders apart'));
    const ok = probes.length === 0;
    say(
      'CO33_THE_ORDER_OF_AN_ANIMATIONS_BONES_REACHES_NO_POSE_THE_CORE_APPLYING_THE_DOCUMENTS_AND_SPINE_CORE_THE_FILES',
      ok,
      probeDetail(ok, probes, `${apart} animation(s) of the walk probe applied in another bone order — ${rows.join('; ')} — and the raw grid equal at 0 ulp on /3, on /2 and with every animation's bones reversed (${boneSamples} bone-sample(s)); one key of bone "${INTEGER_LIKE_NAMES[0]}" one unit off differs`),
      'issue #1039: the file keys an animation\'s bones by name, so it lists an integer-like bone first and the core applies the document\'s order — each bone\'s timelines write that bone alone, so the order is one lines are printed in and not a posed value',
    );
  }
  if (parent) {
    const probes: string[] = [];
    const rows: string[] = [];
    let boneSamples = 0;
    const gallery = join(root, 'gallery', 'walk');
    if (!existsSync(join(gallery, 'rig.json'))) probes.push('gallery/walk is not in the tree, so the probe was not built');
    else {
      type Spec = Record<string, unknown>;
      // The walk with a `translatex` track on `hip` beside its `translate`: both write the bone's x, and the later one applied wins.
      const twice = (first: 'translate' | 'translatex'): { result: CompileResult; text: string; order: string[] } => {
        const at = mkdtempSync(join(work, `co34-${first}-`));
        const rig = JSON.parse(readFileSync(join(gallery, 'rig.json'), 'utf8')) as Spec;
        const motion = JSON.parse(readFileSync(join(gallery, 'motion.json'), 'utf8')) as Spec;
        rig.images = join(gallery, String(rig.images));
        const tracks = ((motion.animations as Spec).walk as { tracks: Spec[] }).tracks;
        const i = tracks.findIndex((t) => t.bone === 'hip');
        tracks.splice(first === 'translate' ? i + 1 : i, 0, { bone: 'hip', property: 'translatex', keys: [{ t: 0, v: [7] }, { t: 0.45, v: [-9] }, { t: 0.9, v: [7] }] });
        writeFileSync(join(at, 'rig.json'), `${JSON.stringify(rig, null, 2)}\n`);
        writeFileSync(join(at, 'motion.json'), `${JSON.stringify(motion, null, 2)}\n`);
        const result = compile({ rigPath: join(at, 'rig.json'), motionPath: join(at, 'motion.json'), outDir: join(at, 'out') });
        const text = modelDocument(result.model, result.skeletonText, result.atlasText);
        const order = Object.keys((JSON.parse(result.skeletonText) as { animations: Record<string, { bones: Record<string, object> }> }).animations.walk.bones.hip);
        return { result, text, order };
      };
      const builds = (['translate', 'translatex'] as const).map((first) => ({ first, ...twice(first) }));
      for (const b of builds) {
        const doc = (JSON.parse(b.text) as OrderDoc).animations.find((a) => a.name === 'walk')?.bones.find((x) => x.name === 'hip')?.timelines.map((t) => t.name) ?? [];
        if (doc.join('\u0000') !== b.order.join('\u0000')) probes.push(`${b.first} first: the document keys hip [${doc.join(', ')}], the file [${b.order.join(', ')}]`);
        if (b.order[0] !== b.first) probes.push(`${b.first} first: the file keys hip [${b.order.join(', ')}], not the track order`);
        const c = orderCompare(b.result.skeletonText, b.result.atlasText, b.text, `${b.first} first`);
        boneSamples += c.boneSamples;
        if (!c.identical) probes.push(`${b.first} first: the core's raw grid differs from spine-core's — ${c.first}`);
        rows.push(`${b.first} first: the file and the document key hip [${b.order.join(', ')}]`);
      }
      // The positive control: the two orders pose differently in spine-core itself, so equality above is the core following the order.
      const [a, b] = builds;
      const between = compareDumps(dumpSkeleton(loadOracleData(a.result.skeletonText, a.result.atlasText, 'translate first'), ORDER_RAW), dumpSkeleton(loadOracleData(b.result.skeletonText, b.result.atlasText, 'translatex first'), ORDER_RAW), { xy: 0, m: 0 });
      if (between.identical) probes.push('the two orders posed alike in spine-core, so the probe cannot show the order reaching a pose');
      else rows.push(`spine-core poses the two orders apart (${between.first})`);
      // The plant: the first build's document with hip's two timelines swapped — a core applying them in any order but the document's
      // would read it as the file, so it must differ.
      const swapped = editedDocument(a.text, (doc) => doc.animations.find((x) => x.name === 'walk')?.bones.find((x) => x.name === 'hip')?.timelines.reverse());
      if (orderCompare(a.result.skeletonText, a.result.atlasText, swapped, 'translate first, document swapped').identical) probes.push('the translate-first document with hip\'s timelines swapped read identical to spine-core, so the core is not seen applying the document\'s order');
      else rows.push('its document with hip\'s timelines swapped differs');
    }
    const ok = probes.length === 0;
    say(
      'CO34_TWO_TIMELINES_OF_ONE_BONE_APPLY_IN_THE_DOCUMENTS_ORDER_WHICH_IS_THE_FILES_AND_THE_ORDER_IS_A_POSED_VALUE',
      ok,
      probeDetail(ok, probes, `gallery/walk with a translatex track beside hip's translate, in both orders: ${rows.join('; ')}; the core equal to spine-core at 0 ulp on both (${boneSamples} bone-sample(s))`),
      'issue #1039: the order of two timelines on one bone is a posed value — the one applied later sets the property — so it is held where it can move: the core applies the document\'s order, the emitter writes the file\'s from the same map, and a bone\'s timelines are keyed by words no integer-like name reorders',
    );
  }

  // --- CO35–CO40: the header's setup-pose bounding box (issue #907) ----------
  //
  // `build` writes the setup-pose bounding box into the header, computed by the
  // core over the model (`setupBounds`, `headerBoundsOf`), and the stage stays
  // the model's. Each control builds a hand-written Spine skeleton through
  // `ingest` and `compile` against a two-region atlas, reads the three boxes
  // `tools/core_gate.ts`'s bounds row reads — the core's, spine-core's
  // `getBounds`, the header's — and plants the one misreading it exists to see.
  if (parent) {
    const boxRoot = mkdtempSync(join(harnessTemp(), 'rigc-bounds-'));
    const boxAtlas = join(boxRoot, 'p.atlas');
    writeFileSync(boxAtlas, ['p.png', 'size: 64, 32', 'filter: Linear, Linear', 'a', 'bounds: 0, 0, 20, 20', 'b', 'bounds: 20, 0, 20, 20', ''].join('\n'));
    const regionAt = (x: number, y = 0): Record<string, unknown> => ({ width: 20, height: 20, x, y });
    const boxSource = (extra: Record<string, unknown>): Record<string, unknown> => ({ skeleton: { spine: SPINE_VERSION, x: 0, y: 0, width: 10, height: 10 }, ...extra });
    /** One hand-written skeleton through `ingest` and `compile`, with the bounds row of what was built; `stageless` states the rig's stage absent. */
    const boxBuild = (name: string, source: Record<string, unknown>, stageless = false): { result: CompileResult; modelText: string; row: ReturnType<typeof boundsOfTexts> } => {
      const dir = join(boxRoot, name);
      mkdirSync(dir, { recursive: true });
      const decompiled = ingest(source, { name, art: 'none', source: `${name}.json`, version: '0' });
      const rig = decompiled.rig as unknown as Record<string, unknown>;
      if (stageless) rig.skeleton = { width: null, height: null };
      writeFileSync(join(dir, 'rig.json'), `${JSON.stringify(rig, null, 2)}\n`);
      writeFileSync(join(dir, 'motion.json'), `${JSON.stringify(decompiled.motion, null, 2)}\n`);
      const result = compile({ rigPath: join(dir, 'rig.json'), motionPath: join(dir, 'motion.json'), outDir: join(dir, 'out'), atlasInPath: boxAtlas });
      const modelText = modelDocument(result.model, result.skeletonText, result.atlasText);
      return { result, modelText, row: boundsOfTexts(name, result.skeletonText, result.atlasText, modelText) };
    };
    /** The same build with its header carrying a box it should not — the forgery each "no box" control must refuse. */
    const forgedBox = (b: { result: CompileResult; modelText: string }): ReturnType<typeof boundsOfTexts> => {
      const j = JSON.parse(b.result.skeletonText) as { skeleton: Record<string, unknown> };
      Object.assign(j.skeleton, { x: 0, y: 0, width: 1, height: 1 });
      return boundsOfTexts('forged', JSON.stringify(j), b.result.atlasText, b.modelText);
    };
    const boxOf = (text: string): string => JSON.stringify(['x', 'y', 'width', 'height'].map((k) => (JSON.parse(text) as { skeleton: Record<string, unknown> }).skeleton[k] ?? null));
    const far = [-5000, -5000, 5000, -5000, 5000, 5000, -5000, 5000];

    // CO35: what is counted — the default skin's regions and meshes on active bones, nothing else.
    {
      const b = boxBuild('counted', boxSource({
        bones: [{ name: 'root' }, { name: 'off', parent: 'root', x: 1000, skin: true }],
        slots: [{ name: 's1', bone: 'root', attachment: 'a' }, { name: 's2', bone: 'off', attachment: 'b' }, { name: 's3', bone: 'root', attachment: 'b' }, { name: 'c', bone: 'root', attachment: 'clip' }, { name: 'bb', bone: 'root', attachment: 'box' }, { name: 'pa', bone: 'root', attachment: 'path' }],
        skins: [
          { name: 'default', attachments: { s1: { a: regionAt(0) }, s2: { b: regionAt(0) }, c: { clip: { type: 'clipping', end: 's3', vertexCount: 4, vertices: far } }, bb: { box: { type: 'boundingbox', vertexCount: 4, vertices: far } }, pa: { path: { type: 'path', vertexCount: 6, lengths: [10000, 10000], vertices: [-5000, 0, -5000, 0, -2500, 0, 2500, 0, 5000, 0, 5000, 0] } } } },
          { name: 'k', bones: ['off'], attachments: { s3: { b: regionAt(3000) } } },
        ],
      }));
      const header = JSON.parse(boxOf(b.result.skeletonText)) as number[];
      const planted = boundsOfTexts('planted', b.result.skeletonText, b.result.atlasText, b.modelText, { region: (r, bone) => regionCorners(r, bone).map((v, i) => (i % 2 === 0 ? v + 1 : v)) });
      const probes = [
        ...(b.row.verdict === 'IDENTICAL' ? [] : [`the row read ${b.row.verdict}: ${b.row.why}`]),
        ...(header[2] !== null && header[2] < 100 && header[3] !== null && header[3] < 100 ? [] : [`the header ${JSON.stringify(header)} reaches past the one region the default skin shows on an active bone`]),
        ...(planted.verdict === 'DIFF' ? [] : [`a core moving every region corner one unit right read ${planted.verdict}`]),
      ];
      say(
        'CO35_THE_HEADER_IS_GETBOUNDS_OF_THE_DEFAULT_SKINS_REGIONS_AND_MESHES_ON_ACTIVE_BONES',
        probes.length === 0,
        probeDetail(probes.length === 0, probes, `header ${JSON.stringify(header)} = getBounds ${JSON.stringify(b.row.spine)} on the header's grid = rigc's core; a region in a named skin 3000 out, a region on a skin-required bone 1000 out, and a clipping polygon, a bounding box and a path 5000 out moved neither; a core shifting each region corner one unit read DIFF: ${planted.why}`),
        'issue #907: the header is the setup-pose bounding box — what a fresh skeleton bounds with no skin set, `Physics.none` and no clipper — and both entries write it from rigc\'s core, so the core is held to getBounds at tolerance 0 on exactly the attachments getBounds reads',
      );
    }
    // CO36: nothing drawn — no box, and a forged one is seen.
    {
      const b = boxBuild('empty', boxSource({ bones: [{ name: 'root' }], slots: [{ name: 's1', bone: 'root' }], skins: [{ name: 'default', attachments: { s1: { a: regionAt(0) } } }] }));
      const why = headerBoundsOf(b.result.model, b.result.atlasText).why;
      const forged = forgedBox(b);
      const probes = [
        ...(b.result.model.stage !== null ? [] : ['the probe declares no stage, so the case measures the stageless branch instead']),
        ...(boxOf(b.result.skeletonText) === JSON.stringify([null, null, null, null]) ? [] : [`the header carries ${boxOf(b.result.skeletonText)} over a setup pose that draws nothing`]),
        ...(b.row.verdict === 'IDENTICAL' && b.row.spine === null ? [] : [`the row read ${b.row.verdict} with getBounds ${JSON.stringify(b.row.spine)}`]),
        ...(why !== null && why.includes('draws nothing') ? [] : [`build would print ${JSON.stringify(why)}`]),
        ...(forged.verdict === 'DIFF' ? [] : [`a header forged with a box read ${forged.verdict}`]),
      ];
      say(
        'CO36_A_SETUP_POSE_THAT_DRAWS_NOTHING_WRITES_NO_BOX_AND_SAYS_WHY',
        probes.length === 0,
        probeDetail(probes.length === 0, probes, `a stage declared and no slot showing anything: no box in the header, getBounds bounded nothing, build prints "${why}"; a forged box read DIFF: ${forged.why}`),
        'issue #907: getBounds over no vertex returns an infinite offset and a negative-infinite size, which is not a box; writing 0,0,0,0 for it would be a number nobody measured',
      );
    }
    // CO37: the pose is the setup pose with its constraints applied.
    {
      const b = boxBuild('constrained', boxSource({
        bones: [{ name: 'root' }, { name: 'up', parent: 'root', length: 100, rotation: 10 }, { name: 'lo', parent: 'up', x: 100, length: 100 }, { name: 't', parent: 'root', x: 50, y: 150 }],
        slots: [{ name: 's1', bone: 'up', attachment: 'a' }, { name: 's2', bone: 'lo', attachment: 'b' }],
        skins: [{ name: 'default', attachments: { s1: { a: regionAt(50) }, s2: { b: regionAt(100) } } }],
        constraints: [{ type: 'ik', name: 'reach', bones: ['up', 'lo'], target: 't' }],
      }));
      const unconstrained = boundsOfTexts('unconstrained', b.result.skeletonText, b.result.atlasText, b.modelText, { constraints: () => [] });
      const probes = [
        ...(b.row.verdict === 'IDENTICAL' ? [] : [`the row read ${b.row.verdict}: ${b.row.why}`]),
        ...(unconstrained.verdict === 'DIFF' ? [] : [`a core that applies no constraint read ${unconstrained.verdict}, so the ik moved nothing the box sees`]),
      ];
      say(
        'CO37_THE_BOX_IS_OF_THE_SETUP_POSE_WITH_EVERY_CONSTRAINT_APPLIED',
        probes.length === 0,
        probeDetail(probes.length === 0, probes, `an ik chain reaching for its target: header ${boxOf(b.result.skeletonText)}, the core and getBounds equal; the core with no constraint applied read DIFF: ${unconstrained.why}`),
        'issue #907: measured on examples/spineboy/export/spineboy-pro.json, the editor\'s own header is within 0.0035 of getBounds with its ik and transform constraints applied and 0.31 off with them stripped — the box is of the constrained pose',
      );
    }
    // CO38: a stage and its box apart — the gallery rig whose two differ most, measured rather than named.
    {
      const galleryNames = names;
      const rows = galleryNames.map((name) => {
        const result = compile({ rigPath: join(galleryRoot, name, 'rig.json'), motionPath: join(galleryRoot, name, 'motion.json'), outDir: join(boxRoot, `g-${name}`) });
        const box = JSON.parse(boxOf(result.skeletonText)) as Array<number | null>;
        const stage = result.model.stage;
        const ratio = stage === null || box[2] === null || box[3] === null ? 1 : (box[2] * box[3]) / (stage.width * stage.height);
        return { name, result, box, stage, ratio };
      });
      const widest = rows.reduce<(typeof rows)[number] | null>((m, r) => (m === null || Math.abs(Math.log(r.ratio)) > Math.abs(Math.log(m.ratio)) ? r : m), null);
      const probes: string[] = [];
      let read = '';
      if (widest === null || widest.stage === null) probes.push('no gallery rig built with a stage');
      else {
        const modelText = modelDocument(widest.result.model, widest.result.skeletonText, widest.result.atlasText);
        const row = boundsOfTexts(widest.name, widest.result.skeletonText, widest.result.atlasText, modelText);
        const data = posableFromText(widest.result.skeletonText, widest.result.atlasText, join(boxRoot, `g-${widest.name}`)).data;
        const read2 = spineStage(data, modelText);
        const header = spineStage(data);
        const rigStage = (JSON.parse(readFileSync(join(galleryRoot, widest.name, 'rig.json'), 'utf8')) as { skeleton?: { width?: number; height?: number } }).skeleton;
        if (row.verdict !== 'IDENTICAL') probes.push(`the row read ${row.verdict}: ${row.why}`);
        if (widest.ratio === 1) probes.push('no gallery rig\'s box differs from its stage, so nothing here tells the two apart');
        if (read2.width !== widest.stage.width || read2.height !== widest.stage.height) probes.push(`A14 and A19 would read ${read2.width}x${read2.height} with the document handed over, not the stage ${widest.stage.width}x${widest.stage.height}`);
        if (header.width === widest.stage.width && header.height === widest.stage.height) probes.push('the header still states the stage');
        if (rigStage?.width !== undefined && (rigStage.width !== widest.stage.width || rigStage.height !== widest.stage.height)) probes.push(`the model's stage ${widest.stage.width}x${widest.stage.height} is not the rig's ${rigStage.width}x${rigStage.height}`);
        read = `gallery/${widest.name}: stage ${widest.stage.width}x${widest.stage.height}, header box ${JSON.stringify(widest.box)} (area ratio ${widest.ratio.toFixed(4)}, the widest of ${rows.length}); A14 and A19 read ${read2.width}x${read2.height} off the document, and the header alone would have handed them ${header.width}x${header.height}`;
      }
      say(
        'CO38_THE_STAGE_STAYS_THE_MODELS_WHERE_THE_HEADER_BOX_DIFFERS_FROM_IT_AND_THE_STAGE_READERS_READ_IT_THERE',
        probes.length === 0,
        probeDetail(probes.length === 0, probes, read),
        'issue #907: changing the header must not move a coordinate transform or a gate\'s reference — the stage is the rig\'s, stated in the model document, and the planted reading (the header as the stage) is the one this control shows differs',
      );
    }
    // CO39: a rig that declares no stage writes no box, as before.
    {
      const b = boxBuild('stageless', boxSource({ bones: [{ name: 'root' }], slots: [{ name: 's1', bone: 'root', attachment: 'a' }], skins: [{ name: 'default', attachments: { s1: { a: regionAt(0) } } }] }), true);
      const forged = forgedBox(b);
      const probes = [
        ...(b.result.model.stage === null ? [] : ['the rig was meant to declare no stage and the model states one']),
        ...(boxOf(b.result.skeletonText) === JSON.stringify([null, null, null, null]) ? [] : [`the header carries ${boxOf(b.result.skeletonText)} for a rig that asked for none`]),
        ...(b.row.verdict === 'IDENTICAL' && b.row.spine !== null ? [] : [`the row read ${b.row.verdict} with getBounds ${JSON.stringify(b.row.spine)} — the case needs a drawn region to be one`]),
        ...(forged.verdict === 'DIFF' ? [] : [`a header forged with a box read ${forged.verdict}`]),
      ];
      say(
        'CO39_A_RIG_THAT_DECLARES_NO_STAGE_WRITES_NO_BOX_THOUGH_IT_DRAWS',
        probes.length === 0,
        probeDetail(probes.length === 0, probes, `"width": null, "height": null over a drawn region (getBounds ${JSON.stringify(b.row.spine)}): no box in the header; a forged box read DIFF: ${forged.why}`),
        'issue #907 with #578: an input that explicitly omitted the header size keeps its behaviour — the box is computable here and is still not written, because the rig said there is none',
      );
    }
    // CO40: a setup pose the core leaves out writes no box on either entry, and the bounds row SKIPs naming it.
    {
      const b = boxBuild('unposed', boxSource({
        bones: [{ name: 'root' }, { name: 'up', parent: 'root', length: 100, rotation: 10 }, { name: 'lo', parent: 'up', x: 100, length: 100 }, { name: 't', parent: 'root', x: 50, y: 150 }, { name: 'dial', parent: 'root' }],
        slots: [{ name: 's1', bone: 'up', attachment: 'a' }, { name: 's2', bone: 'lo', attachment: 'b' }],
        skins: [{ name: 'default', attachments: { s1: { a: regionAt(50) }, s2: { b: regionAt(100) } } }],
        constraints: [{ type: 'ik', name: 'reach', bones: ['up', 'lo'], target: 't' }, { type: 'slider', name: 'dialled', animation: 'pose', bone: 'dial', property: 'rotate', scale: 0.01 }],
        animations: { pose: { ik: { reach: [{ mix: 0 }, { time: 1, mix: 1 }] } } },
      }));
      const why = headerBoundsOf(b.result.model, b.result.atlasText).why;
      const forged = forgedBox(b);
      const probes = [
        ...(boxOf(b.result.skeletonText) === JSON.stringify([null, null, null, null]) ? [] : [`the header carries ${boxOf(b.result.skeletonText)} over a setup pose the core does not pose`]),
        ...(b.row.verdict === 'SKIP' && b.row.why !== null && b.row.why.includes('dialled') ? [] : [`the row read ${b.row.verdict}: ${b.row.why}`]),
        ...(why !== null && why.includes('dialled') ? [] : [`build would print ${JSON.stringify(why)}, which does not name the slider`]),
        ...(forged.verdict === 'DIFF' ? [] : [`a header forged with a box read ${forged.verdict}`]),
      ];
      say(
        'CO40_A_SETUP_POSE_THE_CORE_LEAVES_OUT_WRITES_NO_BOX_SAYS_WHY_AND_IS_A_SKIP',
        probes.length === 0,
        probeDetail(probes.length === 0, probes, `a slider keying an ik constraint's mix: no box in the header (getBounds would read ${JSON.stringify(b.row.spine)}), the row SKIP, build prints "${why}"; a forged box read DIFF: ${forged.why}`),
        'issue #907: both entries must write the same bytes and the entry without spine-core has only the core to pose with, so where the core leaves the setup pose out the box is absent on both and said so — never a box from one poser on one entry, and never a pass',
      );
    }
    rmSync(boxRoot, { recursive: true, force: true });
  }
}
