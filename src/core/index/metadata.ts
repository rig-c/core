import type { ModelEditorOrder, ModelPage, ModelPageRegion, ModelStage } from '../../model.ts';
import { isRecord, unknownFields } from './fields.ts';
import {
  CORE_DOCUMENT_SPEC, CORE_DOCUMENT_SPEC_1, CORE_DOCUMENT_SPEC_2, CORE_DOCUMENT_SPECS, CORE_SECTIONS, CORE_SECTIONS_1, CORE_SECTIONS_2,
  CORE_PAGE_FIELDS, CORE_PAGE_FIELDS_2, CORE_PAGE_REGION_FIELDS, CORE_STAGE_FIELDS, CORE_STAGE_BOX_FIELDS, CoreInputError,
} from './schema.ts';

export function readSections(text: string, where: string, problems: string[]) {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (err) {
    throw new CoreInputError(`${where}: not JSON — ${(err as Error).message}`);
  }
  if (!isRecord(value)) throw new CoreInputError(`${where}: not a JSON object`);
  if (!Object.hasOwn(value, 'spec') || typeof value.spec !== 'string' || !CORE_DOCUMENT_SPECS.includes(value.spec)) {
    throw new CoreInputError(
      `${where}: spec is ${JSON.stringify(value.spec)}, not "${CORE_DOCUMENT_SPEC}" (or "${CORE_DOCUMENT_SPEC_2}", read without its stage, editor order and page flags, or "${CORE_DOCUMENT_SPEC_1}", read without its pages too)`,
    );
  }
  const spec = value.spec;
  const sections: readonly string[] = spec === CORE_DOCUMENT_SPEC ? CORE_SECTIONS : spec === CORE_DOCUMENT_SPEC_2 ? CORE_SECTIONS_2 : CORE_SECTIONS_1;
  for (const key of sections) if (!Object.hasOwn(value, key)) problems.push(`section "${key}" is missing`);
  for (const key of Object.keys(value)) {
    if (key !== 'spec' && !sections.includes(key)) problems.push(`section "${key}" is not one a ${spec} document has`);
  }
  const pages = spec !== CORE_DOCUMENT_SPEC_1 && Object.hasOwn(value, 'pages') ? readPages(value.pages, problems, spec === CORE_DOCUMENT_SPEC) : null;
  const stage = spec === CORE_DOCUMENT_SPEC && Object.hasOwn(value, 'stage') ? readStage(value.stage, problems) : null;
  // The skeleton's reference scale (issue #958): wind and gravity act over it, so a missing one is the section refusal above, and a value the runtime could not read as a number is refused here by name.
  const statedScale = Object.hasOwn(value, 'referenceScale') ? value.referenceScale : undefined;
  const referenceScale = typeof statedScale === 'number' && Number.isFinite(statedScale) ? statedScale : NaN;
  if (statedScale !== undefined && Number.isNaN(referenceScale)) problems.push(`referenceScale is ${JSON.stringify(statedScale)}, not a finite number — wind and gravity act over it`);
  const spine = readSpineDigest(value.spine, problems);
  return { value, spec, pages, stage, referenceScale, spine };
}

/**
 * The `pages` section, checked: a list of pages, each holding exactly
 * `CORE_PAGE_FIELDS` — a non-empty name, a size of two positive finite
 * numbers, a list of at least one region (issue #1054) — and each region exactly
 * `CORE_PAGE_REGION_FIELDS`, a non-empty name and nine finite numbers. Every
 * fault is named by its path. Nothing is defaulted: a field the writer always
 * writes is required here.
 */
function readPages(value: unknown, problems: string[], flags: boolean): ModelPage[] {
  if (!Array.isArray(value)) {
    problems.push(`pages is ${JSON.stringify(value) ?? 'absent'}, not a list of pages`);
    return [];
  }
  const out: ModelPage[] = [];
  value.forEach((raw, i) => {
    const where = `pages[${i}]`;
    if (!isRecord(raw)) {
      problems.push(`${where} is not an object`);
      return;
    }
    const before = problems.length;
    const label = typeof raw.name === 'string' ? `${where} "${raw.name}"` : where;
    unknownFields(raw, flags ? CORE_PAGE_FIELDS : CORE_PAGE_FIELDS_2, label, problems);
    if (typeof raw.name !== 'string' || raw.name === '') problems.push(`${where}: name is ${JSON.stringify(raw.name) ?? 'absent'}, not a non-empty string`);
    for (const key of ['width', 'height'] as const) {
      const v = raw[key];
      if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0) problems.push(`${label}: ${key} is ${JSON.stringify(v) ?? 'absent'}, not a positive finite number — a page UV divides by it`);
    }
    // Issue #1026: a /3 page states its `pma:` as the runtime reads it and the number its own `scale:` line states, or null for none.
    if (flags) {
      if (typeof raw.pma !== 'boolean') problems.push(`${label}: pma is ${JSON.stringify(raw.pma) ?? 'absent'}, not true or false — whether the page's texels are premultiplied`);
      if (raw.scale !== null && (typeof raw.scale !== 'number' || !Number.isFinite(raw.scale))) problems.push(`${label}: scale is ${JSON.stringify(raw.scale) ?? 'absent'}, not a finite number or null — the number the page's scale: line states, null where it has none`);
    }
    const regions: ModelPageRegion[] = [];
    if (!Array.isArray(raw.regions)) problems.push(`${label}: regions is not a list`);
    // Issue #1054: a page holding no region is one no build writes — the atlas text's block for it would end before any region line, which
    // the round trip refuses (A07_ATLAS_TEXT_SHAPE: "the last page block declares no region") — so a document stating one is refused here by
    // the page's name rather than read, where nothing on the model side would name it.
    else if (raw.regions.length === 0) problems.push(`${label}: regions is an empty list — a page holds at least one region; the atlas text cannot state a page with none (its block would end before a region line, which A07_ATLAS_TEXT_SHAPE refuses), so no build writes one`);
    else {
      raw.regions.forEach((region, j) => {
        const at = `${label}.regions[${j}]`;
        if (!isRecord(region)) {
          problems.push(`${at} is not an object`);
          return;
        }
        const named = typeof region.name === 'string' ? `${at} "${region.name}"` : at;
        unknownFields(region, CORE_PAGE_REGION_FIELDS, named, problems);
        if (typeof region.name !== 'string' || region.name === '') problems.push(`${at}: name is ${JSON.stringify(region.name) ?? 'absent'}, not a non-empty string`);
        for (const key of CORE_PAGE_REGION_FIELDS) {
          if (key === 'name') continue;
          const v = region[key];
          if (typeof v !== 'number' || !Number.isFinite(v)) problems.push(`${named}: ${key} is ${JSON.stringify(v) ?? 'absent'}, not a finite number`);
        }
        regions.push(region as unknown as ModelPageRegion);
      });
    }
    if (problems.length === before) {
      out.push(
        flags
          ? { name: raw.name as string, width: raw.width as number, height: raw.height as number, pma: raw.pma as boolean, scale: raw.scale as number | null, regions }
          : { name: raw.name as string, width: raw.width as number, height: raw.height as number, regions },
      );
    }
  });
  return out;
}

/** The `spine` section's value, checked: `{ "sha256": <64 lowercase hex> }` and nothing else, each fault named by path (issue #968). */
function readSpineDigest(value: unknown, problems: string[]): string {
  if (value === undefined) return '';
  if (!isRecord(value)) {
    problems.push(`spine is ${JSON.stringify(value)}, not { "sha256": "<64 lowercase hex digits>" }`);
    return '';
  }
  for (const key of Object.keys(value)) if (key !== 'sha256') problems.push(`spine: field "${key}" is not one this reader knows; it reads [sha256]`);
  const sha = value.sha256;
  if (typeof sha !== 'string' || !/^[0-9a-f]{64}$/.test(sha)) {
    problems.push(`spine.sha256 is ${JSON.stringify(sha) ?? 'absent'}, not 64 lowercase hex digits — the SHA-256 of the skeleton.json written beside the document`);
    return '';
  }
  return sha;
}

/**
 * The `stage` section, checked (issue #1026): `null` — the header declares no
 * stage — or exactly `CORE_STAGE_FIELDS`, four finite numbers, each fault
 * named by path. Nothing is defaulted: the writer always writes all four.
 */
function readStage(value: unknown, problems: string[]): ModelStage | null {
  if (value === null) return null;
  if (!isRecord(value)) {
    problems.push(`stage is ${JSON.stringify(value) ?? 'absent'}, not null or { x, y, width, height } — the setup-pose box the Spine header declares`);
    return null;
  }
  const before = problems.length;
  unknownFields(value, [...CORE_STAGE_FIELDS, 'box'], 'stage', problems);
  for (const key of CORE_STAGE_FIELDS) {
    const v = value[key];
    if (typeof v !== 'number' || !Number.isFinite(v)) problems.push(`stage: ${key} is ${JSON.stringify(v) ?? 'absent'}, not a finite number`);
  }
  // The stage box (issue #1168): written only where the rig asked for one, and then exactly its two names.
  const box = value.box;
  if (box !== undefined) {
    if (!isRecord(box)) problems.push(`stage.box is ${JSON.stringify(box)}, not { slot, attachment }`);
    else {
      unknownFields(box, CORE_STAGE_BOX_FIELDS, 'stage.box', problems);
      for (const key of CORE_STAGE_BOX_FIELDS) if (typeof box[key] !== 'string' || box[key] === '') problems.push(`stage.box: ${key} is ${JSON.stringify(box[key]) ?? 'absent'}, not a non-empty string`);
    }
  }
  if (problems.length !== before) return null;
  const stage: ModelStage = { x: value.x as number, y: value.y as number, width: value.width as number, height: value.height as number };
  if (isRecord(box)) stage.box = { slot: box.slot as string, attachment: box.attachment as string };
  return stage;
}

/**
 * The `editorOrder` section, checked against the records the document holds
 * (issue #1026): `skins`, every skin exactly once as `{ name, slots }` with
 * `slots` its table's slot keys exactly once each, and `animations`, every
 * animation's name exactly once. An order naming a skin, slot key or
 * animation the document does not hold, or leaving one out, is refused by
 * path — it would be another rig's order.
 */
export function readEditorOrder(value: unknown, skins: readonly { name: string; attachments: object }[], animations: readonly { name: string }[], problems: string[]): ModelEditorOrder {
  const out: ModelEditorOrder = { skins: [], animations: [] };
  if (!isRecord(value)) {
    problems.push(`editorOrder is ${JSON.stringify(value) ?? 'absent'}, not { skins, animations }`);
    return out;
  }
  unknownFields(value, ['skins', 'animations'], 'editorOrder', problems);
  const names = (list: unknown, where: string): string[] | null => {
    if (!Array.isArray(list) || list.some((n) => typeof n !== 'string')) {
      problems.push(`${where} is ${JSON.stringify(list) ?? 'absent'}, not a list of names`);
      return null;
    }
    return list as string[];
  };
  /** `stated` lists exactly the names of `held`, each once — else one problem naming the first difference. */
  const permutation = (stated: readonly string[], held: readonly string[], where: string, what: string): void => {
    const seen = new Set<string>();
    for (const name of stated) {
      if (seen.has(name)) return void problems.push(`${where} lists ${what} "${name}" twice`);
      seen.add(name);
      if (!held.includes(name)) return void problems.push(`${where} lists ${what} "${name}", which the document does not hold`);
    }
    const missing = held.find((name) => !seen.has(name));
    if (missing !== undefined) problems.push(`${where} leaves out ${what} "${missing}"`);
  };
  if (!Array.isArray(value.skins)) problems.push(`editorOrder.skins is ${JSON.stringify(value.skins) ?? 'absent'}, not a list`);
  else {
    value.skins.forEach((entry, i) => {
      const at = `editorOrder.skins[${i}]`;
      if (!isRecord(entry) || typeof entry.name !== 'string') return void problems.push(`${at} is not { name, slots }`);
      unknownFields(entry, ['name', 'slots'], at, problems);
      const slots = names(entry.slots, `${at}.slots`);
      const skin = skins.find((k) => k.name === entry.name);
      if (slots !== null && skin !== undefined) permutation(slots, Object.keys(skin.attachments), `${at}.slots`, 'slot key');
      out.skins.push({ name: entry.name, slots: slots ?? [] });
    });
    permutation(out.skins.map((k) => k.name), skins.map((k) => k.name), 'editorOrder.skins', 'skin');
  }
  const order = names(value.animations, 'editorOrder.animations');
  if (order !== null) {
    permutation(order, animations.map((a) => a.name), 'editorOrder.animations', 'animation');
    out.animations = order;
  }
  return out;
}
