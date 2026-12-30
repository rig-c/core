import { existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { probeDetail } from '../../support/report.ts';
import { validate } from '../../support/supplier-journal.ts';
import { TextureAtlas } from '@esotericsoftware/spine-core';
import { compile, editorNamesInOrder, type CompileOptions } from '../../../src/compile.ts';
import { MODEL_DOCUMENT_FILE, modelDocument, type ModelPage } from '../../../src/model.ts';
import { atlasScales } from '../../../src/render.ts';
import { readModel, type CompiledDocument, type CoreStated } from '../../../src/core/index.ts';
import { ROOT } from '../../support/root.ts';
import { writeRectProbe, buildRectProbe, type AtlasContext } from './probe.ts';
import { type checkPages } from './pages.ts';

/**
 * Every way a `rigc-compiled/3` document's stated fields differ from the
 * Spine files written beside it (issue #1026), each starting with the field's
 * name: `stage` against whether the header carries a box at all — since issue
 * #907 the header's four are the setup-pose bounding box, not the stage, so
 * what the two still share is the absence: a stage stated `null` writes no box
 * and a stated stage over a drawn, posed rig writes one (`tools/core_gate.ts`'s
 * bounds rows hold the box's numbers) — `editorOrder.animations` against the keys of `animations` in the
 * file's order, `editorOrder.skins` against `skins[]` and each one's
 * `attachments` keys, `pages[i].pma` against spine-core's `TextureAtlas`, and
 * the pages' `scale` statements against `atlasScales` over the atlas text —
 * the readings `render` and `check` made off the files before the document
 * stated them.
 */
function statedDifferences(doc: CompiledDocument, skeletonText: string, atlasText: string): string[] {
  if (doc.stated === null) return [`stated: a ${doc.spec} document states no stage or editor order`];
  const out: string[] = [];
  const file = JSON.parse(skeletonText) as { skeleton?: Record<string, unknown>; skins?: Array<{ name: string; attachments?: Record<string, unknown> }>; animations?: Record<string, unknown> };
  const head = file.skeleton ?? {};
  const fileBox = ['x', 'y', 'width', 'height'].some((k) => k in head) ? { x: head.x, y: head.y, width: head.width, height: head.height } : null;
  if ((doc.stated.stage === null) !== (fileBox === null)) out.push(`stage is ${JSON.stringify(doc.stated.stage)} in the document and skeleton.json's header carries ${fileBox === null ? 'no box' : `the box ${JSON.stringify(fileBox)}`}`);
  const animations = Object.keys(file.animations ?? {});
  if (JSON.stringify(doc.stated.editorOrder.animations) !== JSON.stringify(animations)) out.push(`editorOrder.animations is [${doc.stated.editorOrder.animations.join(', ')}] and skeleton.json keys [${animations.join(', ')}]`);
  const skins = (file.skins ?? []).map((k) => ({ name: k.name, slots: Object.keys(k.attachments ?? {}) }));
  if (JSON.stringify(doc.stated.editorOrder.skins) !== JSON.stringify(skins)) out.push(`editorOrder.skins is ${JSON.stringify(doc.stated.editorOrder.skins).slice(0, 160)} and skeleton.json lists ${JSON.stringify(skins).slice(0, 160)}`);
  const pages = doc.pages ?? [];
  const atlasPages = new TextureAtlas(atlasText).pages;
  if (pages.length !== atlasPages.length) out.push(`pages: the document states ${pages.length} page(s), the atlas has ${atlasPages.length}`);
  pages.forEach((page, i) => {
    if (atlasPages[i] !== undefined && page.pma !== atlasPages[i].pma) out.push(`pages[${i}].pma is ${JSON.stringify(page.pma)} in the document and ${atlasPages[i].pma} in spine-core's reading of the atlas`);
  });
  const scales = pages.flatMap((page) => (typeof page.scale === 'number' ? [page.scale] : []));
  if (JSON.stringify(scales) !== JSON.stringify(atlasScales(atlasText))) out.push(`pages scale: the document states [${scales.join(', ')}] and the atlas's scale: lines read [${atlasScales(atlasText).join(', ')}]`);
  return out;
}

export function checkStated({ work, greenOf, say }: AtlasContext, statedRoutes: ReturnType<typeof checkPages>): void {
  // --- MG12: what only the Spine files held is stated, equal to them on every route (issue #1026) --
  {
    const probes: string[] = [];
    let detail = '';
    if (statedRoutes.length === 0) probes.push('MG09 wrote no build to read');
    const lines: string[] = [];
    for (const route of statedRoutes) {
      const differs = statedDifferences(route.doc, route.skeletonText, route.atlasText);
      if (differs.length > 0) probes.push(`${route.label}: ${differs.join('; ')}`);
      const st = route.doc.stated;
      const pages = route.doc.pages ?? [];
      if (st !== null) lines.push(`${route.label}: stage ${st.stage === null ? 'none' : `${st.stage.width}x${st.stage.height}`}, animations [${st.editorOrder.animations.join(', ')}], ${st.editorOrder.skins.length} skin(s), ${pages.length} page(s), pma true on ${pages.filter((p) => p.pma === true).length}, scale stated [${pages.flatMap((p) => (typeof p.scale === 'number' ? [p.scale] : [])).join(', ')}]`);
    }
    // A stage the rig declares none of, in process: stated `null`, and the header writes none of the four fields.
    const stageless = writeRectProbe();
    const rig = JSON.parse(readFileSync(stageless.dirs.rigPath, 'utf8')) as { skeleton: Record<string, unknown> };
    rig.skeleton = { width: null, height: null };
    writeFileSync(stageless.dirs.rigPath, `${JSON.stringify(rig, null, 2)}\n`);
    const none = buildRectProbe(stageless, join(stageless.dirs.dir, 'stageless'));
    let noneLine = '';
    if (greenOf('stageless', none, probes)) {
      const doc = readModel(modelDocument(none.built.model, none.built.skeletonText, none.built.atlasText));
      if (doc.stated === null || doc.stated.stage !== null) probes.push(`a rig declaring no stage was stated ${JSON.stringify(doc.stated?.stage)}`);
      const differs = statedDifferences(doc, none.built.skeletonText, none.built.atlasText);
      if (differs.length > 0) probes.push(`the stageless probe: ${differs.join('; ')}`);
      noneLine = `a rig declaring no stage: stated null, the header writes none of the four`;
    }
    // A pack whose page is premultiplied, in process through --atlas-in: no route above states `pma: true`, and the field is a reading of it.
    const premultiplied = join(stageless.dirs.dir, 'pack', 'premultiplied.atlas');
    const pmaPack = readFileSync(stageless.trimmed, 'utf8').replace('\tfilter: Linear, Linear\n', '\tfilter: Linear, Linear\n\tpma: true\n');
    writeFileSync(premultiplied, pmaPack);
    let pmaLine = '';
    if (pmaPack === readFileSync(stageless.trimmed, 'utf8')) probes.push('the premultiplied pack could not be written: the probe pack states no filter line');
    else {
      const pma = buildRectProbe(stageless, join(stageless.dirs.dir, 'premultiplied'), premultiplied);
      if (greenOf('premultiplied', pma, probes)) {
        const doc = readModel(modelDocument(pma.built.model, pma.built.skeletonText, pma.built.atlasText));
        if (doc.pages?.[0]?.pma !== true || doc.pages?.[0]?.scale !== 0.5) probes.push(`a pack stating pma: true and scale: 0.5 was stated pma ${doc.pages?.[0]?.pma}, scale ${doc.pages?.[0]?.scale}`);
        const differs = statedDifferences(doc, pma.built.skeletonText, pma.built.atlasText);
        if (differs.length > 0) probes.push(`the premultiplied pack: ${differs.join('; ')}`);
        pmaLine = 'a pack stating pma: true and scale: 0.5 through --atlas-in: stated pma true, scale 0.5';
      }
    }
    // Animation names a JSON object keys out of the editor's order (issue #1026): an integer-like name is listed first whatever order
    // the object was filled in, so "-a" and "5", which the editor's comparator puts in that order, are spelled "5", "-a" in the file.
    const motion = JSON.parse(readFileSync(stageless.motionPath, 'utf8')) as { animations: Record<string, unknown> };
    const idle = motion.animations.idle;
    motion.animations = { '-a': idle, '5': idle };
    writeFileSync(stageless.motionPath, `${JSON.stringify(motion, null, 2)}\n`);
    rig.skeleton = { width: 64, height: 64 };
    writeFileSync(stageless.dirs.rigPath, `${JSON.stringify(rig, null, 2)}\n`);
    const keyed = buildRectProbe(stageless, join(stageless.dirs.dir, 'keyed'));
    let keyedLine = '';
    if (greenOf('integer-keyed', keyed, probes)) {
      const doc = readModel(modelDocument(keyed.built.model, keyed.built.skeletonText, keyed.built.atlasText));
      const sorted = editorNamesInOrder(['-a', '5'], 'animations');
      const stated = doc.stated?.editorOrder.animations ?? [];
      const differs = statedDifferences(doc, keyed.built.skeletonText, keyed.built.atlasText);
      if (differs.length > 0) probes.push(`the integer-keyed probe: ${differs.join('; ')}`);
      if (JSON.stringify(sorted) === JSON.stringify(stated)) probes.push(`the editor's comparator put [${sorted.join(', ')}] in the file's order too, so this probe cannot tell the sort from the keys`);
      const asSorted = statedDifferences({ ...doc, stated: doc.stated === null ? null : { ...doc.stated, editorOrder: { ...doc.stated.editorOrder, animations: sorted } } }, keyed.built.skeletonText, keyed.built.atlasText);
      if (asSorted.length !== 1 || !asSorted[0].startsWith('editorOrder.animations')) probes.push(`the comparator's own order read ${JSON.stringify(asSorted)}, not a difference in editorOrder.animations`);
      keyedLine = `animations "-a" and "5": the comparator orders [${sorted.join(', ')}], the file keys and the document states [${stated.join(', ')}]`;
    }
    rmSync(stageless.dirs.dir, { recursive: true, force: true });
    // One plant per field, on the first route's document: each is named by the comparison, and by its field.
    const first = statedRoutes[0];
    const named: string[] = [];
    if (first !== undefined && first.doc.stated !== null && first.doc.pages !== null && first.doc.pages.length > 0) {
      const st = first.doc.stated;
      const planted = (label: string, field: string, stated: CoreStated, pages: ModelPage[]): void => {
        const said = statedDifferences({ ...first.doc, stated, pages }, first.skeletonText, first.atlasText);
        if (said.length !== 1 || !said[0].startsWith(field)) probes.push(`${label}: the comparison read ${JSON.stringify(said)}, not one difference in ${field}`);
        else named.push(`${label} → "${said[0].slice(0, 120)}"`);
      };
      const pages = first.doc.pages;
      const anims = st.editorOrder.animations;
      const slots0 = st.editorOrder.skins[0]?.slots ?? [];
      if (st.stage === null) probes.push(`${first.label} states no stage to move`);
      else planted('the stage stated absent', 'stage', { ...st, stage: null }, pages);
      if (anims.length < 2) probes.push(`${first.label} lists ${anims.length} animation(s), so their order cannot be planted`);
      else planted('two animations swapped', 'editorOrder.animations', { ...st, editorOrder: { ...st.editorOrder, animations: [anims[1], anims[0], ...anims.slice(2)] } }, pages);
      if (slots0.length < 2) probes.push(`${first.label} keys ${slots0.length} slot(s) in its first skin, so their order cannot be planted`);
      else planted('two slot keys swapped', 'editorOrder.skins', { ...st, editorOrder: { ...st.editorOrder, skins: [{ ...st.editorOrder.skins[0], slots: [slots0[1], slots0[0], ...slots0.slice(2)] }, ...st.editorOrder.skins.slice(1)] } }, pages);
      planted('a page\'s pma flipped', 'pages[0].pma', st, [{ ...pages[0], pma: !pages[0].pma }, ...pages.slice(1)]);
      planted('a page\'s scale stated', 'pages scale', st, [{ ...pages[0], scale: pages[0].scale === 0.25 ? 0.125 : 0.25 }, ...pages.slice(1)]);
    } else probes.push('MG09\'s first route wrote no /3 document with a page to plant on');
    detail = `${statedRoutes.length} build route(s) through the CLI, each document's stage, editor order and page pma/scale equal to the skeleton.json and skeleton.atlas written beside it — ${lines.join('; ')}; ${noneLine}; ${pmaLine}; ${keyedLine}; ${named.length} plants each named by its field — ${named.join('; ')}`;
    const ok = probes.length === 0;
    say(
      'MG12_THE_STAGE_THE_EDITOR_ORDER_AND_EACH_PAGES_PMA_AND_SCALE_ARE_THE_WRITTEN_FILES_ON_EVERY_ROUTE',
      ok,
      probeDetail(ok, probes, detail),
      'issue #1026: the document states what only the Spine files held, so a reader with the document alone reads what a reader of the files would — and on every route `build` writes by, because --pack and --copy-images rewrite the atlas after compile returns',
    );
  }

  // --- MG13: A18 compares what MG12 holds (issue #1026) --
  {
    const probes: string[] = [];
    let detail = '';
    const galleryRoot = resolve(ROOT, 'gallery');
    const name = existsSync(galleryRoot) ? readdirSync(galleryRoot).sort().find((n) => existsSync(join(galleryRoot, n, 'rig.json')) && existsSync(join(galleryRoot, n, 'motion.json'))) : undefined;
    if (name === undefined) probes.push(`no gallery rig with a rig.json and motion.json under ${galleryRoot}`);
    else {
      const out = join(work, 'mg13');
      const opts: CompileOptions = { rigPath: join(galleryRoot, name, 'rig.json'), motionPath: join(galleryRoot, name, 'motion.json'), outDir: out };
      const a = compile(opts);
      const b = compile(opts);
      const a18 = 'A18_DETERMINISTIC_EMIT';
      const gate = (modelText: string) =>
        validate({ skeletonText: a.skeletonText, atlasText: a.atlasText, atlasDir: out, declaredDurations: a.declaredDurations, rig: a.rig, profile: 'spine', modelText: modelDocument(a.model, a.skeletonText, a.atlasText), reEmit: { skeletonText: b.skeletonText, atlasText: b.atlasText, modelText } });
      const clean = gate(modelDocument(b.model, b.skeletonText, b.atlasText));
      if (!clean.passed.includes(a18) || clean.failures.length > 0) probes.push(`two compiles of gallery/${name} are not green: ${clean.failures.map((f) => `${f.assertion}: ${f.detail}`).join(' | ').slice(0, 300)}`);
      const stage = b.model.stage;
      const order = b.model.editorOrder;
      const pmaLine = 'pma: false\n';
      if (!b.atlasText.includes(pmaLine)) probes.push(`gallery/${name}'s atlas states no "${pmaLine.trim()}" line to plant on`);
      const plants: Array<[string, string]> = [
        ['the stage one wider', modelDocument({ ...b.model, stage: stage === null ? { x: 0, y: 0, width: 1, height: 1 } : { ...stage, width: stage.width + 1 } }, b.skeletonText, b.atlasText)],
        ['the animations listed in reverse', modelDocument({ ...b.model, editorOrder: { ...order, animations: [...order.animations].reverse() } }, b.skeletonText, b.atlasText)],
        ['a skin\'s slot keys in reverse', modelDocument({ ...b.model, editorOrder: { ...order, skins: order.skins.map((k, i) => (i === 0 ? { ...k, slots: [...k.slots].reverse() } : k)) } }, b.skeletonText, b.atlasText)],
        ['the first page premultiplied', modelDocument(b.model, b.skeletonText, b.atlasText.replace(pmaLine, 'pma: true\n'))],
        ['the first page declaring scale: 0.5', modelDocument(b.model, b.skeletonText, b.atlasText.replace(pmaLine, `${pmaLine}\tscale: 0.5\n`))],
      ];
      const said: string[] = [];
      for (const [label, text] of plants) {
        if (text === modelDocument(b.model, b.skeletonText, b.atlasText)) {
          probes.push(`${label}: the plant did not move the document`);
          continue;
        }
        const planted = gate(text);
        const fails = planted.failures.filter((f) => f.assertion === a18).map((f) => f.detail);
        if (fails.length !== 1 || !fails[0].includes(MODEL_DOCUMENT_FILE)) probes.push(`${label}: A18 read ${JSON.stringify(fails)}`);
        else said.push(`${label} → "${fails[0].slice(0, 110)}"`);
        if (planted.failures.some((f) => f.assertion !== a18)) probes.push(`${label}: the plant failed other assertions too: ${planted.failures.filter((f) => f.assertion !== a18).map((f) => f.assertion).join(', ')}`);
      }
      detail = `two compiles of gallery/${name} pass A18 with their documents compared; ${said.length} of ${plants.length} second documents planted — the skeleton and atlas texts compared unchanged — fail A18 alone: ${said.join('; ')}`;
    }
    const ok = probes.length === 0;
    say(
      'MG13_A18_COMPARES_THE_STAGE_THE_EDITOR_ORDER_AND_THE_PAGE_FLAGS_AND_A_PLANT_IN_EACH_TURNS_IT_RED',
      ok,
      probeDetail(ok, probes, detail),
      'issue #1026: the stage and the editor order are computed in the compile and the page flags spelled from the atlas it hands the document, so each is a value A18 must see move — the Spine text is compared unchanged, so the document is the only artifact where a plant can show',
    );
  }
}
