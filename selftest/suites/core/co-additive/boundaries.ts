import { AtlasAttachmentLoader, MixFrom, Skeleton, SkeletonJson, TextureAtlas } from '@esotericsoftware/spine-core';
import { ADDITIVE_MODE, additiveBehaviour, additiveCells, type AdditiveMode, type AdditiveTimeline } from '../../../../src/core/additive.ts';
import { CORE_DOCUMENT_SPEC_1, CORE_SECTIONS_1, readModel, underNoSkin, underSkin } from '../../../../src/core/index.ts';
import { timelineAddCells } from '../../../../src/validate/additive.ts';

export function additiveBoundaryProbes(): string[] {
  const xy = [0, 0, 10, 0, 0, 10];
  const slots = [
    { name: 'arm', bone: 'constructor', setup: null },
    { name: 'arm/lower', bone: 'constructor', setup: 'box' },
    { name: 'constructor', bone: 'constructor', setup: '__proto__' },
  ];
  const box = { kind: 'boundingbox', vertices: { weighted: false, xy } };
  const doc = readModel(JSON.stringify({
    ...Object.fromEntries(CORE_SECTIONS_1.map((section) => [section, []])),
    spec: CORE_DOCUMENT_SPEC_1,
    referenceScale: 100,
    spine: { sha256: '0'.repeat(64) },
    bones: [{ name: 'constructor' }],
    slots,
    skins: [{ name: 'default', bones: [], constraints: {}, attachments: {
      arm: { 'lower/box': box },
      'arm/lower': { box },
      constructor: { ['__proto__']: box },
    } }],
    constraints: [{ kind: 'physics', name: 'spring', declaredIn: 'rig', bone: 'constructor' }],
  }));
  const views = [{ name: '(none)', doc: underNoSkin(doc) }, { name: 'default', doc: underSkin(doc, 'default') }];
  const probes: string[] = [];

  const bone: AdditiveTimeline = { group: 'bone', word: 'rotate', bone: 'constructor', keys: [
    { time: 0, values: [1], stated: { time: 0, values: [1] }, curve: 'linear' },
  ] };
  const prototype = { 'bone rotate': 'writes nothing' } satisfies Readonly<Record<string, AdditiveMode>>;
  const inherited = Object.create(prototype) as Readonly<Record<string, AdditiveMode>>;
  let refusal: string | undefined;
  try {
    additiveCells(views, bone, { modes: inherited });
  } catch (err) {
    refusal = err instanceof Error ? err.message : String(err);
  }
  if (refusal !== 'internal: "bone rotate" is no row of the additive table') probes.push(`inherited additive mode: expected the missing-row refusal, read ${JSON.stringify(refusal)}`);
  const own = Object.assign(Object.create(null) as Record<string, AdditiveMode>, ADDITIVE_MODE);
  if (additiveBehaviour(additiveCells(views, bone, { modes: own })) !== 'accumulates') probes.push('own additive mode on a null-prototype table did not accumulate');

  const empty: AdditiveTimeline[] = [
    { ...bone, keys: [] },
    { group: 'slot', word: 'alpha', slot: 'constructor', keys: [] },
    { group: 'physics', word: 'wind', constraint: 'spring', keys: [] },
  ];
  for (const timeline of empty) {
    const cells = additiveCells(views, timeline);
    if (cells.length !== 4 || cells.some((cell) => cell.letter !== '-' || cell.values.length !== 0)) {
      probes.push(`empty ${timeline.group} ${timeline.word}: expected four inert cells with no samples, read ${JSON.stringify(cells)}`);
    }
  }

  // The first two records have the same slash-joined address; only the second is shown.
  const spineBox = { type: 'boundingbox', vertexCount: 3, vertices: xy };
  const data = new SkeletonJson(new AtlasAttachmentLoader(new TextureAtlas(''))).readSkeletonData({
    skeleton: { spine: '4.3.13' },
    bones: [{ name: 'constructor' }],
    slots: slots.map(({ setup, ...slot }) => setup === null ? slot : { ...slot, attachment: setup }),
    skins: [{ name: 'default', attachments: {
      arm: { 'lower/box': spineBox },
      'arm/lower': { box: spineBox },
      constructor: { ['__proto__']: spineBox },
    } }],
    animations: {
      hidden: { attachments: { default: { arm: { 'lower/box': { deform: [{ vertices: [2, 0] }] } } } } },
      shown: { attachments: { default: { 'arm/lower': { box: { deform: [{ vertices: [2, 0] }] } } } } },
      own: { attachments: { default: { constructor: { ['__proto__']: { deform: [{ vertices: [2, 0] }] } } } } },
    },
  });
  const addresses = [
    { animation: 'hidden', slot: 'arm', attachment: 'lower/box', letters: '----' },
    { animation: 'shown', slot: 'arm/lower', attachment: 'box', letters: 'A-A-' },
    { animation: 'own', slot: 'constructor', attachment: '__proto__', letters: 'A-A-' },
  ];
  for (const { animation, slot, attachment, letters } of addresses) {
    const timeline = data.findAnimation(animation)?.timelines[0];
    const runtime = timeline === undefined ? 'missing' : timelineAddCells(data, timeline, (loaded) => new Skeleton(loaded), (skeleton, time) => {
      timeline.apply(skeleton, time, time, null, 1, MixFrom.current, true, false, true);
    }).map((cell) => cell.letter).join('');
    const cells = additiveCells(views, { group: 'attachment', word: 'deform', skin: 'default', slot, attachment, keys: [
      { time: 0, stated: 0, curve: 'linear', offset: 0, vertices: [2, 0] },
    ] });
    const model = cells.map((cell) => cell.letter).join('');
    if (runtime !== letters || model !== letters) probes.push(`${animation} deform: expected ${letters}, runtime read ${runtime}, additive probe read ${model}`);
  }

  return probes;
}
