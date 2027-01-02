import type { SkinEntryFacts } from '../../src/assertions/facts/skin_entries.ts';
import type { ModelGiven } from '../../src/assertions/model/given.ts';
import { MODEL_SUPPLY, type ModelValidateInput } from '../../src/assertions/model/index.ts';
import type { ReadDocument } from '../../src/assertions/model/parse.ts';
import { readModel } from '../../src/core/index.ts';
import type { FamilyTally } from './types.ts';

/** A walk of the skins as one string: every region's name and size in order. */
export function walkSpelling(facts: SkinEntryFacts): string {
  return JSON.stringify(facts.regionAttachments.map((r) => [r.name, r.width, r.height]));
}

/** The fact families cut 4c-1 added, as one supplier states them. */
export interface FactSet {
  skinEntries: SkinEntryFacts;
  animatedBones: ReturnType<ModelSupplyOf<'animatedBones'>>;
  skinMembers: ReturnType<ModelSupplyOf<'skinMembers'>>;
  regionJoins: ReturnType<ModelSupplyOf<'regionJoins'>>;
  atlasRegions: ReturnType<ModelSupplyOf<'atlasRegions'>>;
  stage: ReturnType<ModelSupplyOf<'stage'>>;
  slotColour: ReturnType<ModelSupplyOf<'slotColour'>>;
  skeletonRoster: ReturnType<ModelSupplyOf<'skeletonRoster'>>;
  boneTimelines: ReturnType<ModelSupplyOf<'boneTimelines'>>;
  eventKeys: ReturnType<ModelSupplyOf<'eventKeys'>>;
}
type ModelSupplyOf<K extends keyof typeof MODEL_SUPPLY> = (typeof MODEL_SUPPLY)[K];

/** The model side's `FactSet` over a document and what it is given. */
export function modelFactSet(
  modelText: string,
  given: ModelGiven | undefined,
  supply: typeof MODEL_SUPPLY = MODEL_SUPPLY,
): FactSet {
  const read: ReadDocument = { doc: readModel(modelText), json: JSON.parse(modelText) as Record<string, unknown> };
  const input: ModelValidateInput = { modelText, atlasDir: '', profile: 'spine', given };
  return {
    skinEntries: supply.skinEntries(read),
    animatedBones: supply.animatedBones(read),
    skinMembers: supply.skinMembers(read),
    regionJoins: supply.regionJoins(read),
    atlasRegions: supply.atlasRegions(read, input),
    stage: supply.stage(read, input),
    slotColour: supply.slotColour(read),
    skeletonRoster: supply.skeletonRoster(read),
    boneTimelines: supply.boneTimelines(read),
    eventKeys: supply.eventKeys(read),
  };
}

/** Each family of a `FactSet` as one string. */
export function factSpellings(f: FactSet, animations: readonly string[]): Record<string, string> {
  const atlas = f.atlasRegions.atlas;
  const members = f.skinMembers;
  const names = atlas === null ? [] : [...new Set(atlas.regions.map((r) => r.name)), '\u0000no such region'];
  return {
    'region paths': JSON.stringify(f.skinEntries.regionAttachments.map((r) => [r.name, r.path ?? null])),
    'animated bones': JSON.stringify(
      animations.map((name) => {
        const keyed = f.animatedBones.bonesKeyedBy(name);
        return [name, keyed ?? (keyed === null ? 'no bone timeline' : 'no such animation')];
      }),
    ),
    'skin members': JSON.stringify([
      members.skins.map((s) => [
        s.name,
        s.bones.map((b) => members.bones.indexOf(b)),
        s.constraints.map((c) => members.constraints.indexOf(c)),
      ]),
      members.bones.map((b) => [b.name, b.skinRequired, b.parent === null ? null : members.bones.indexOf(b.parent)]),
      members.constraints.map((c) => [c.name, c.skinRequired]),
    ]),
    'region joins': JSON.stringify(f.regionJoins),
    atlas:
      atlas === null
        ? 'null'
        : JSON.stringify([
            atlas.pages.map((p) => [p.name, p.width, p.height, p.pma]),
            atlas.regions.map((r) => [
              r.name, atlas.pages.indexOf(r.page), r.x, r.y, r.width, r.height,
              r.degrees, r.offsetX, r.offsetY, r.originalWidth, r.originalHeight,
            ]),
            names.map((name) => {
              const found = atlas.findRegion(name);
              return found === null ? -1 : atlas.regions.indexOf(found);
            }),
          ]),
    stage: JSON.stringify([f.stage.width ?? null, f.stage.height ?? null]),
    'slot timelines': JSON.stringify(f.slotColour.slotTimelines.map((s) => [s.animation, s.slot, s.timelines])),
    roster: JSON.stringify([
      f.skeletonRoster.bones.map((b) => [b.name, b.parent]),
      f.skeletonRoster.slots.map((s) => [s.name, s.dark]),
    ]),
    'bone timelines': JSON.stringify(f.boneTimelines.boneTimelines.map((b) => [b.animation, b.bone, b.timelines])),
    'event keys': JSON.stringify([
      f.eventKeys.parsed,
      f.eventKeys.animations,
      f.eventKeys.timelines,
      f.eventKeys.keys.map((k) => [k.animation, k.index, k.kept, k.stopped, k.name, k.sets.volume, k.sets.balance, k.audio]),
    ]),
  };
}

/** The animation names a row's `bonesKeyedBy` is asked for. */
export function askedAnimations(modelText: string): string[] {
  let named: string[] = [];
  try {
    const parsed: unknown = JSON.parse(modelText);
    const anims = typeof parsed === 'object' && parsed !== null ? (parsed as { animations?: unknown }).animations : undefined;
    if (Array.isArray(anims)) {
      named = anims
        .filter((a): a is { name?: unknown } => typeof a === 'object' && a !== null)
        .map((a) => String(a.name));
    }
  } catch {
    named = [];
  }
  return [...new Set([...named, 'idle', '\u0000no such animation'])];
}

/** One family read whole (cuts 4c-1 and 4c-2). */
export function wholeFamilyReading(t: FamilyTally): { family: string; spine: string; model: string; identical: boolean } {
  const d = t.differing[0];
  const r = t.refused[0];
  if (d !== undefined) return { family: t.family, spine: d.spine, model: d.model, identical: false };
  if (r !== undefined) return { family: t.family, spine: '(answered)', model: `refused by the core by name: ${r.why}`, identical: false };
  return { family: t.family, spine: '', model: '', identical: true };
}
