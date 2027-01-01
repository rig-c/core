import { floorProbes } from '../../support/floor-probes.ts';
import { probeDetail } from '../../support/report.ts';
import { writeProbeRig } from '../../support/probe-rig.ts';
import { STATIC_MOTION } from '../../support/static-motion.ts';
import { SUPPLIERS } from '../../support/supplier-journal.ts';
import { rmSync } from 'node:fs';
import { AtlasAttachmentLoader, SkeletonJson, TextureAtlas } from '@esotericsoftware/spine-core';
import {
  editorNamesInOrder,
  fileAnimationOrder,
  fileSkinOrder,
  editorSkinOrder,
  keyedOrder,
} from '../../../src/compile.ts';
import { runtimeFacts, runtimeRigFacts } from '../../../src/validate.ts';
import type { ModelSupply } from '../../../src/assertions/model/index.ts';
import { modelSkinEntries } from '../../../src/assertions/model/skin_entries.ts';
import { modelConstraintFacts, type AnimationFileOrder } from '../../../src/assertions/model/constraints.ts';
import type { ConstraintFacts } from '../../../src/assertions/facts/constraints.ts';
import { walkSpelling, compareFactFamilies, wholeFamilyReading } from '../../../tools/verdict_gate.ts';
import { modelRegionJoinsWith, type SlotKeyWalk } from '../../../src/assertions/model/region_joins.ts';
import { modelBoneTimelines } from '../../../src/assertions/model/bone_timelines.ts';
import { modelEventKeys } from '../../../src/assertions/model/event_keys.ts';
import { rigFactsSpelling } from '../../../tools/rig_facts.ts';
import { readModel } from '../../../src/core/index.ts';
import { gateProbe } from '../../support/gate-probe.ts';
import { PROBE_BLOCK_ONLY_SKIN } from '../../support/timeline-pose-probes.ts';
import type { Say } from './verdict-lines.ts';
import type { IntegerNamedBuilds } from './fixture-builds.ts';

// VF05: the skins are walked in the file's order on both sides
export function checkSkinWalkOrder(say: Say): void {
  gateProbe(
    writeProbeRig({
      skins: { default: { ...PROBE_BLOCK_ONLY_SKIN }, zulu: { marker: { marker: { image: 'marker.png' } } }, mike: { marker: { marker: { image: 'block.png' } } } },
    }),
    STATIC_MOTION,
    'spine',
  );
  const w = SUPPLIERS.walks;
  const probes = [
    ...SUPPLIERS.faults.filter((f) => f.fault.startsWith('the skins walk')).map((f) => `${f.case}: ${f.fault}`),
    ...floorProbes(
      [
        [w.compared, 1, `${w.compared} multi-skin build(s) walked`],
        [w.documentOrderDiffers, 1, `${w.documentOrderDiffers} of them walk differently in the document's own order`],
      ],
      'so nothing here shows the emitter\'s order is the one that matters',
    ),
  ];
  const held = probes.length === 0;
  say(
    'VF05_THE_MODEL_SIDE_WALKS_THE_SKINS_IN_THE_FILES_ORDER_BY_THE_EMITTERS_RULE',
    held,
    probeDetail(
      held,
      probes,
      `${w.equal} of ${w.compared} build(s) with more than one skin walk their regions and clippings in spine-core's order on the model side, name and size, ` +
        `with the skins put in the file's order by \`fileSkinOrder\` (the stated order on /3, \`editorSkinOrder\` on /2); walked in the document's own order instead, ${w.documentOrderDiffers} of them would print in another order`,
    ),
    'an order no line has failed on yet is still a fact: two FAIL lines of A03 on a rig whose skins the comparator moves would come out ' +
      'in another order from a supplier that walked the document as it is written',
  );
}

// VF11: issue #1034 — the file's orders on names an object lists first, read off /3 and derived on /2, and each restated order red
export function checkIntegerNamedOrder(say: Say, integerNamed: IntegerNamedBuilds): void {
  const probes: string[] = [];
  const table: string[] = [];
  const plants: string[] = [];
  let animationsApart = 0;
  let slotKeysApart = 0;
  let skinsOwnApart = 0;
  const list = (names: readonly string[]): string => `[${names.join(', ')}]`;
  const comparatorOrder: AnimationFileOrder = (doc) => editorNamesInOrder(doc.animations.map((a) => a.name), 'animations');
  const comparatorSlotKeys: SlotKeyWalk = (skins) =>
    editorSkinOrder(skins).map((skin) => ({ skin, slots: editorNamesInOrder(typeof skin.attachments === 'object' && skin.attachments !== null ? Object.keys(skin.attachments) : [], 'animations') }));
  if (integerNamed === null) probes.push('gallery/nod or gallery/walk is not in the tree, so the probe was not built');
  else {
    probes.push(...integerNamed.refused.map((why) => `a probe build was refused: ${why}`));
    if (integerNamed.builds.length !== 3) probes.push(`${integerNamed.builds.length} of the probe's 3 builds were built`);
    for (const b of integerNamed.builds) {
      const { skeletonText, atlasText } = b.result;
      const raw = JSON.parse(skeletonText) as { animations?: Record<string, unknown>; skins?: Array<{ name: string; attachments?: Record<string, unknown> }> };
      const data = new SkeletonJson(new AtlasAttachmentLoader(new TextureAtlas(atlasText))).readSkeletonData(skeletonText);
      // The file's orders as spine-core reads them, which is the order the facts' runtime side walks.
      const file = {
        animations: data.animations.map((a) => a.name),
        skins: data.skins.map((k) => k.name),
        slotKeys: (raw.skins ?? []).map((k) => Object.keys(k.attachments ?? {})),
      };
      if (Object.keys(raw.animations ?? {}).join('\u0000') !== file.animations.join('\u0000')) probes.push(`${b.name}: skeleton.json keys the animations ${list(Object.keys(raw.animations ?? {}))} and spine-core reads ${list(file.animations)}`);
      const own = readModel(b.v3);
      const comparator = editorNamesInOrder(own.animations.map((a) => a.name), 'animations');
      if (comparator.join('\u0000') !== file.animations.join('\u0000')) animationsApart++;
      if (raw.skins?.some((k, i) => editorNamesInOrder(Object.keys(k.attachments ?? {}), 'animations').join('\u0000') !== file.slotKeys[i].join('\u0000'))) slotKeysApart++;
      if (own.skins.map((k) => k.name).join('\u0000') !== file.skins.join('\u0000')) skinsOwnApart++;
      table.push(
        `${b.name} (${b.carries}): animations file ${list(file.animations)}, comparator ${list(comparator)}, document ${list(own.animations.map((a) => a.name))}; ` +
          `skins file ${list(file.skins)}, document ${list(own.skins.map((k) => k.name))}; first skin's slot keys file ${list(file.slotKeys[0] ?? [])}`,
      );
      for (const [spec, text] of [['/3', b.v3], ['/2', b.v2]] as const) {
        const read = { doc: readModel(text), json: JSON.parse(text) as Record<string, unknown> };
        if ((read.doc.stated === null) !== (spec === '/2')) probes.push(`${b.name} ${spec}: the document read with stated ${read.doc.stated === null ? 'null' : 'present'}`);
        const animations = fileAnimationOrder(read.doc);
        const skins = fileSkinOrder(read.doc);
        if (animations.join('\u0000') !== file.animations.join('\u0000')) probes.push(`${b.name} ${spec}: fileAnimationOrder reads ${list(animations)}, the file ${list(file.animations)}`);
        if (skins.map((k) => k.name).join('\u0000') !== file.skins.join('\u0000')) probes.push(`${b.name} ${spec}: fileSkinOrder reads ${list(skins.map((k) => k.name))}, the file ${list(file.skins)}`);
        skins.forEach((k, i) => {
          if (k.slots.join('\u0000') !== (file.slotKeys[i] ?? []).join('\u0000')) probes.push(`${b.name} ${spec}: skin "${k.name}" reads its slot keys ${list(k.slots)}, the file ${list(file.slotKeys[i] ?? [])}`);
        });
        // The suppliers over this document, fact by fact, against spine-core — /2 included, which no call of the run hands them.
        // Cuts 4c-1's and 4c-2's families on the one walk (issue #1054), read whole.
        for (const t of compareFactFamilies(skeletonText, atlasText, text, {}, {}, ['4c-1', '4c-2']) ?? []) {
          const r = wholeFamilyReading(t);
          if (!r.identical) probes.push(`${b.name} ${spec}: the facts "${t.family}" (cut ${t.cut}) differ — spine-core ${r.spine.slice(0, 160)}; model ${r.model.slice(0, 160)}`);
        }
        const runtime = runtimeFacts(skeletonText, atlasText);
        if (runtime === null) probes.push(`${b.name}: spine-core refused the pair`);
        else if (walkSpelling(modelSkinEntries(read)) !== walkSpelling(runtime.skinEntries)) probes.push(`${b.name} ${spec}: the skins walk in another order than spine-core's`);
      }
      // The stated order is the one source on /3: the same document with its editorOrder reversed — still a permutation, so read —
      // moves the facts the readers walk in that order, where a reader deriving the order beside the document would move nothing.
      // The two halves are planted apart, so a reader deriving one of them beside the document cannot hide behind the other.
      {
        type Stated = { editorOrder: { skins: Array<{ name: string; slots: string[] }>; animations: string[] } };
        const movedBy = (edit: (doc: Stated) => void): string[] => {
          const planted = JSON.parse(b.v3) as Stated;
          edit(planted);
          const text = `${JSON.stringify(planted, null, 2)}\n`;
          return [
            ...(compareFactFamilies(skeletonText, atlasText, text, {}, {}, ['4c-1', '4c-2']) ?? []).filter((t) => !wholeFamilyReading(t).identical).map((t) => t.family),
          ];
        };
        const hasTimelines = (runtimeRigFacts(skeletonText, atlasText)?.constraints.timelines.length ?? 0) > 0;
        if (hasTimelines) {
          const moved = movedBy((doc) => void doc.editorOrder.animations.reverse());
          if (!moved.includes('timelines')) probes.push(`${b.name}: its /3 document with the stated animation order reversed moved [${moved.join(', ')}], not the constraint timelines, so no reader was seen reading the stated animation order`);
          else plants.push(`${b.name}: the stated animation order reversed moves [${moved.join(', ')}]`);
        }
        const moved = movedBy((doc) => {
          doc.editorOrder.skins.reverse();
          for (const skin of doc.editorOrder.skins) skin.slots.reverse();
        });
        if (moved.length === 0) probes.push(`${b.name}: its /3 document with the stated skin and slot-key order reversed moved no fact, so no reader was seen reading the stated skin order`);
        else plants.push(`${b.name}: the stated skin and slot-key order reversed moves [${moved.join(', ')}]`);
      }
      // Plants: a reader restating an order, on this build's /3 document — each must read another order than spine-core's.
      const read3 = { doc: own, json: JSON.parse(b.v3) as Record<string, unknown> };
      const runtimeRig = runtimeRigFacts(skeletonText, atlasText);
      const modelRig = modelConstraintFacts(read3);
      if (runtimeRig !== null && runtimeRig.constraints.timelines.length > 0) {
        const spelled = (constraints: ConstraintFacts): string => rigFactsSpelling({ ...runtimeRig, constraints }).timelines;
        const base = spelled(runtimeRig.constraints);
        const red = (label: string, constraints: ConstraintFacts): void => {
          if (spelled(constraints) === base) probes.push(`${b.name}: ${label} spelled the timelines as spine-core does, so the probe cannot see it`);
          else plants.push(`${b.name}: ${label}`);
        };
        red('the constraint timelines walked in the comparator\'s order on /3', modelConstraintFacts(read3, comparatorOrder));
        red('the constraint timelines walked in the comparator\'s order on /2 (the derivation before #1034)', modelConstraintFacts({ doc: readModel(b.v2), json: JSON.parse(b.v2) as Record<string, unknown> }, comparatorOrder));
        // Each animation's ik group in the document's order rather than keyed: the file lists an integer-like constraint name first.
        const ikOf = (animation: string): string[] => own.animations.find((a) => a.name === animation)?.constraints.ik.map((t) => t.name) ?? [];
        const timelines = [...modelRig.timelines];
        for (const animation of new Set(timelines.map((t) => t.animation))) {
          const at = timelines.flatMap((t, i) => (t.animation === animation && t.kind === 'ik' ? [i] : []));
          const docOrder = ikOf(animation);
          const sorted = at.map((i) => timelines[i]).sort((x, y) => docOrder.indexOf(modelRig.constraints[x.constraint]?.name ?? '') - docOrder.indexOf(modelRig.constraints[y.constraint]?.name ?? ''));
          at.forEach((i, k) => (timelines[i] = sorted[k]));
        }
        red('each animation\'s ik group in the document\'s order rather than the order the file keys it', { ...modelRig, timelines });
      }
      if ((raw.skins ?? []).some((k, i) => editorNamesInOrder(Object.keys(k.attachments ?? {}), 'animations').join('\u0000') !== (file.slotKeys[i] ?? []).join('\u0000'))) {
        const unplanted = JSON.stringify(modelRegionJoinsWith(read3));
        if (JSON.stringify(modelRegionJoinsWith(read3, comparatorSlotKeys)) === unplanted) probes.push(`${b.name}: the region joins with each skin's slot keys in the comparator's order joined as the file's do`);
        else plants.push(`${b.name}: the region joins with each skin's slot keys in the comparator's order`);
      }
      if (file.skins.length > 1 && runtimeFacts(skeletonText, atlasText) !== null) {
        const runtimeWalk = walkSpelling((runtimeFacts(skeletonText, atlasText) as NonNullable<ReturnType<typeof runtimeFacts>>).skinEntries);
        if (walkSpelling(modelSkinEntries(read3, (skins) => [...skins])) === runtimeWalk) probes.push(`${b.name}: the skins walked in the document's own order walked as spine-core does`);
        else plants.push(`${b.name}: the skins walked in the document's own order`);
        if (walkSpelling(modelSkinEntries(read3, editorSkinOrder)) !== runtimeWalk) probes.push(`${b.name}: the skins walked by the comparator alone (editorSkinOrder) walked in another order than spine-core's — the measurement said an array keeps the comparator's order`);
      }
    }
    probes.push(
      ...floorProbes(
        [
          [animationsApart, 1, `${animationsApart} build(s) whose file lists the animations out of the comparator's order`],
          [slotKeysApart, 1, `${slotKeysApart} build(s) keying a skin's slots out of the comparator's order`],
          [skinsOwnApart, 1, `${skinsOwnApart} build(s) whose file lists the skins out of the document's own order`],
          [plants.length, 9, `${plants.length} plant(s) red`],
        ],
        'so the probe cannot tell the file\'s order from the one a reader would restate',
      ),
    );
    for (const d of integerNamed.dirs) rmSync(d, { recursive: true, force: true });
  }
  const held = probes.length === 0;
  say(
    'VF11_THE_FILES_ORDER_OF_NAMES_AN_OBJECT_LISTS_FIRST_IS_READ_OFF_A_V3_DOCUMENT_AND_DERIVED_FOR_A_V2_ONE_AND_A_RESTATED_ORDER_IS_RED',
    held,
    probeDetail(
      held,
      probes,
      `issue #1034's ${integerNamed?.builds.length ?? 0} probe build(s) — ${table.join('; ')} — each read on /3 (the stated order) and on /2 (derived) with the animations, skins and slot keys in spine-core's order and every fact family and rig fact equal to spine-core's; ` +
        `${plants.length} plant(s) of a reader restating an order each read another: ${plants.join('; ')}; the skins, an array, walk alike by the comparator alone`,
    ),
    'issue #1034: a JSON object lists an integer-like key first whatever order it was filled in, so the file keys animations "5, 10, -a, 01, 2b" where the editor\'s comparator says "-a, 01, 2b, 5, 10" — ' +
      'a reader of a /2 document that called the comparator, and a supplier that called it even on /3, walked another order than the file\'s, and no corpus row has such a name',
  );
}

// VF19, VF20: issue #1039 — an animation's bones and the events, on names an object lists first
// The walk probe keys five bones whose names a JSON object lists out of the document's order, and declares five events in a
// rig spec text whose order is neither the comparator's nor an object's. VF19 holds the bones, VF20 the events; both read the
// probe's /3 and /2 documents, which no call of the run hands the model side.
export function checkAnimationFileOrder(say: Say, integerNamed: IntegerNamedBuilds): void {
  {
    const probes: string[] = [];
    const rows: string[] = [];
    const plants: string[] = [];
    let apart = 0;
    const list = (names: readonly string[]): string => `[${names.join(', ')}]`;
    type DocAnimation = { name?: unknown; bones?: Array<{ name?: unknown; timelines?: Array<{ name?: unknown; keys?: unknown[] }> }> };
    const docAnimations = (json: Record<string, unknown>): DocAnimation[] => (Array.isArray(json.animations) ? (json.animations as DocAnimation[]) : []);
    // The two readers the measurement rejected, as plants: each walks an animation's bones in the document's list order.
    const documentOrderBones: Partial<ModelSupply> = {
      animatedBones: (read) => ({
        bonesKeyedBy: (name) => {
          const a = docAnimations(read.json).find((x) => x.name === name);
          if (a === undefined) return undefined;
          const bones = a.bones ?? [];
          return bones.length === 0 ? null : bones.map((b) => String(b.name));
        },
      }),
    };
    const documentOrderTimelines: Partial<ModelSupply> = {
      boneTimelines: (read) => {
        const byBone = new Map(modelBoneTimelines(read).boneTimelines.map((t) => [`${t.animation}\u0000${t.bone}`, t]));
        const out: Array<{ animation: string; bone: string; timelines: unknown }> = [];
        for (const t of modelBoneTimelines(read).boneTimelines) {
          if (out.some((o) => o.animation === t.animation)) continue;
          for (const b of docAnimations(read.json).find((x) => x.name === t.animation)?.bones ?? []) {
            const held = byBone.get(`${t.animation}\u0000${String(b.name)}`);
            if (held !== undefined) out.push(held);
          }
        }
        return { boneTimelines: out };
      },
    };
    if (integerNamed === null) probes.push('gallery/nod or gallery/walk is not in the tree, so the probe was not built');
    else {
      for (const b of integerNamed.builds) {
        const { skeletonText, atlasText } = b.result;
        const raw = JSON.parse(skeletonText) as { animations?: Record<string, { bones?: Record<string, unknown> }> };
        const data = new SkeletonJson(new AtlasAttachmentLoader(new TextureAtlas(atlasText))).readSkeletonData(skeletonText);
        let buildApart = 0;
        for (const anim of data.animations) {
          // The order spine-core builds the animation's bone timelines in: each loaded timeline that names a bone, its bone once.
          const loaded: string[] = [];
          for (const t of anim.timelines) {
            const index = (t as unknown as { boneIndex?: unknown }).boneIndex;
            if (typeof index === 'number' && !loaded.includes(data.bones[index].name)) loaded.push(data.bones[index].name);
          }
          const file = Object.keys(raw.animations?.[anim.name]?.bones ?? {});
          if (file.join('\u0000') !== loaded.join('\u0000')) probes.push(`${b.name} "${anim.name}": skeleton.json keys the bones ${list(file)} and spine-core builds their timelines ${list(loaded)}`);
          const documentOrder = (docAnimations(JSON.parse(b.v3) as Record<string, unknown>).find((x) => x.name === anim.name)?.bones ?? []).map((x) => String(x.name));
          if (documentOrder.join('\u0000') !== file.join('\u0000')) {
            buildApart++;
            if (buildApart === 1) rows.push(`${b.name} "${anim.name}": document ${list(documentOrder)}, file and spine-core ${list(file)}`);
          }
        }
        apart += buildApart;
        for (const [spec, text] of [['/3', b.v3], ['/2', b.v2]] as const) {
          for (const t of compareFactFamilies(skeletonText, atlasText, text, {}, {}, ['4c-1']) ?? []) {
            if ((t.family === 'animated bones' || t.family === 'bone timelines') && !wholeFamilyReading(t).identical) probes.push(`${b.name} ${spec}: the facts "${t.family}" differ from spine-core's`);
          }
          if (buildApart === 0) continue;
          for (const [label, supply, family] of [
            ['the bones an animation keys in the document\'s order (the reader before #1039)', documentOrderBones, 'animated bones'],
            ['the bone timelines in the document\'s order', documentOrderTimelines, 'bone timelines'],
          ] as const) {
            const red = (compareFactFamilies(skeletonText, atlasText, text, {}, supply, ['4c-1']) ?? []).filter((t) => !wholeFamilyReading(t).identical).map((t) => t.family);
            if (red.length !== 1 || red[0] !== family) probes.push(`${b.name} ${spec}: ${label} moved [${red.join(', ')}], not "${family}" alone`);
            else plants.push(`${b.name} ${spec}: ${label}`);
          }
        }
      }
      probes.push(
        ...floorProbes(
          [
            [apart, 1, `${apart} animation(s) whose document lists the bones out of the file's order`],
            [plants.length, 4, `${plants.length} plant(s) red`],
          ],
          'so the probe cannot tell the file\'s bone order from the document\'s',
        ),
      );
    }
    const held = probes.length === 0;
    say(
      'VF19_AN_ANIMATIONS_BONES_ARE_READ_IN_THE_ORDER_THE_FILE_KEYS_THEM_AND_THE_DOCUMENTS_ORDER_IS_RED',
      held,
      probeDetail(
        held,
        probes,
        `${apart} animation(s) of issue #1034's probe keying bones out of the file's order — ${rows.join('; ')} — and on each build's /3 and /2 document the bones an animation keys and its bone timelines equal to spine-core's; ` +
          `${plants.length} plant(s) of a reader walking the document's order each read another: ${plants.join('; ')}`,
      ),
      'issue #1039: an animation\'s `bones` group is an object keyed by bone name, so the file lists an integer-like bone first whatever order the emitter filled it in — ' +
        'the supplier of the bones an animation keys (A15\'s) returned the document\'s list, and the bone timelines\' supplier read the file\'s order only because it rebuilt the object',
    );
  }
  {
    const probes: string[] = [];
    const rows: string[] = [];
    const plants: string[] = [];
    let written = 0;
    let withAudio = 0;
    const list = (names: readonly string[]): string => `[${names.join(', ')}]`;
    // The plant: each animation's event keys in reverse, which the file holds as an array in the document's order.
    const reversedKeys: Partial<ModelSupply> = {
      eventKeys: (read) => {
        const f = modelEventKeys(read);
        const animations = [...new Set(f.keys.map((k) => k.animation))];
        return { ...f, keys: animations.flatMap((a) => f.keys.filter((k) => k.animation === a).reverse()) };
      },
    };
    if (integerNamed === null) probes.push('gallery/nod or gallery/walk is not in the tree, so the probe was not built');
    else {
      for (const b of integerNamed.builds) {
        const { skeletonText, atlasText } = b.result;
        const raw = JSON.parse(skeletonText) as { events?: Record<string, unknown>; animations?: Record<string, { events?: Array<{ name?: unknown }> }> };
        if (raw.events === undefined) continue;
        const data = new SkeletonJson(new AtlasAttachmentLoader(new TextureAtlas(atlasText))).readSkeletonData(skeletonText);
        const spelled = /"events": \{(.*)\}\n\}\n$/.exec(b.rigText)?.[1] ?? '';
        const inSpec = [...spelled.matchAll(/"([^"]+)": \{/g)].map((m) => m[1]);
        const file = Object.keys(raw.events);
        const loaded = data.events.map((e) => e.name);
        const document = ((JSON.parse(b.v3) as { events?: Array<{ name?: unknown }> }).events ?? []).map((e) => String(e.name));
        if (inSpec.join('\u0000') !== file.join('\u0000')) written++;
        if (keyedOrder(inSpec).join('\u0000') !== file.join('\u0000')) probes.push(`${b.name}: the rig spec's text spells the events ${list(inSpec)}, which an object keys ${list(keyedOrder(inSpec))}, and the file keys ${list(file)}`);
        for (const [what, order] of [['spine-core', loaded], ['the document', document]] as const) {
          if (order.join('\u0000') !== file.join('\u0000')) probes.push(`${b.name}: ${what} lists the events ${list(order)}, the file ${list(file)}`);
        }
        for (const [animation, anim] of Object.entries(raw.animations ?? {})) {
          const fileKeys = (anim.events ?? []).map((k) => String(k.name));
          const docKeys = ((JSON.parse(b.v3) as { animations?: Array<{ name?: unknown; events?: Array<{ name?: unknown }> }> }).animations ?? []).find((a) => a.name === animation)?.events?.map((k) => String(k.name)) ?? [];
          if (fileKeys.join('\u0000') !== docKeys.join('\u0000')) probes.push(`${b.name} "${animation}": the file fires ${list(fileKeys)}, the document ${list(docKeys)}`);
        }
        rows.push(`${b.name}: the rig spec's text ${list(inSpec)}, the file, spine-core and the document ${list(file)}`);
        for (const [spec, text] of [['/3', b.v3], ['/2', b.v2]] as const) {
          const read = { doc: readModel(text), json: JSON.parse(text) as Record<string, unknown> };
          withAudio += modelEventKeys(read).keys.filter((k) => k.audio).length;
          for (const t of compareFactFamilies(skeletonText, atlasText, text, {}, {}, ['4c-1']) ?? []) {
            if (t.family === 'event keys' && !wholeFamilyReading(t).identical) probes.push(`${b.name} ${spec}: the event keys differ from spine-core's`);
          }
          const red = (compareFactFamilies(skeletonText, atlasText, text, {}, reversedKeys, ['4c-1']) ?? []).filter((t) => !wholeFamilyReading(t).identical).map((t) => t.family);
          if (red.length !== 1 || red[0] !== 'event keys') probes.push(`${b.name} ${spec}: each animation's event keys in reverse moved [${red.join(', ')}], not "event keys" alone`);
          else plants.push(`${b.name} ${spec}`);
        }
      }
      probes.push(
        ...floorProbes(
          [
            [rows.length, 1, `${rows.length} build(s) declaring events`],
            [written, 1, `${written} build(s) whose rig spec spells the events out of the file's order`],
            [withAudio, 1, `${withAudio} event key(s) firing an event that declares audio`],
            [plants.length, 2, `${plants.length} plant(s) red`],
          ],
          'so the probe cannot tell the file\'s event order from another',
        ),
      );
    }
    const held = probes.length === 0;
    say(
      'VF20_THE_EVENTS_ARE_DECLARED_IN_THE_ORDER_THE_FILE_KEYS_THEM_AND_THEIR_KEYS_IN_THE_ORDER_IT_FIRES_THEM',
      held,
      probeDetail(
        held,
        probes,
        `${rows.join('; ')} — the rig spec's own reading (an object) puts the declarations in the file's order before the compiler sees them, so no reader holds another; ` +
          `every animation's event keys an array in the document's order, the event keys equal to spine-core's on /3 and /2 with ${withAudio} key(s) firing an event with audio; ` +
          `each animation's keys in reverse red on ${plants.length}: ${plants.join('; ')}`,
      ),
      'issue #1039: the card counted event keys among the groups the file keys by name — the declarations are an object, but the rig spec that states them is one too, ' +
        'so its parse already lists an integer-like event first; an animation\'s event keys are an array, fired in the order the document lists them',
    );
  }
}
