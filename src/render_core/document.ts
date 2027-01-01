import { activeBones, readModel, underNoSkin, underSkin, type CompiledDocument } from '../core/index.ts';
import { CORE_DEFAULT_SKIN } from '../core/skins.ts';
import type { SkinRoster } from '../render_shared/poser.ts';
import { unposedBones } from './bones.ts';
import type { SubsetRoster } from './subset.ts';

/**
 * The document posed with no skin set — spine-core's initial state, a fresh
 * skeleton whose `setSkin` was never called: `underNoSkin` (issue #1051), no
 * skin's `bones` or constraint lists applied, the default skin's included,
 * and every slot resolved through the default skin alone — or through
 * nothing, where the document declares skins and none of them `default`
 * (`../core/skins.ts`, *No skin set*, for the measurement).
 *
 * Exported for the model side of the validator (issue #1025), which poses a
 * slot the way `validate()` does — a fresh skeleton, no skin set — and must
 * resolve that state by this rule rather than by a copy of it.
 */
export function noSkinView(doc: CompiledDocument): CompiledDocument {
  return underNoSkin(doc);
}

/**
 * The skin roster behind the core poser (`SkinRoster` in `src/render.ts`,
 * issue #1014): the bones each skin leaves unposed, read off the model
 * document — `unposedBones` over `activeBones` of the skin's view, the
 * predicate the raw pose flags its bones with, and under no skin the view the
 * core poses with no skin set (`noSkinView`). `skins` is the skin list in the Spine file's order:
 * a `rigc-compiled/3` document's `editorOrder` (issue #1026), else the file's
 * own list, which a `/2` or `/1` document does not hold (`resolveSkinView`'s
 * note in `../core/index.ts`).
 *
 * Measured against the runtime's reading (`skinRosterOf`, a fresh skeleton's
 * `active` under each skin and under none) on every rigc build the tree
 * carries: the same bones, under every skin. Since issue #1020 it is handed the
 * document `coreDocumentFacts` read for the run's other facts, so the roster
 * costs no reading of its own; a skin's view is still built only when a
 * question is asked of it.
 */
function coreSkinRoster(doc: CompiledDocument, skins: readonly string[]): SkinRoster {
  return {
    skins,
    unposedUnder: (skin) => {
      const view = skin === undefined ? noSkinView(doc) : underSkin(doc, skin);
      const active = activeBones(view);
      return unposedBones(view.bones.map((b) => ({ name: b.name, parent: b.parent ?? null, active: active.has(b.name) })));
    },
  };
}

/**
 * What `render` and `check` read off a rigc build's model document besides the
 * pose (issue #1020) — so a build the core poses draws with its
 * `skeleton.atlas` gone, and reads off `skeleton.json` only what the document
 * does not state.
 */
export interface CoreDocumentFacts {
  /** The document's spec: `rigc-compiled/3` and `/2` state where each region sits on its page, `rigc-compiled/1` does not; `/3` alone states the orders, the stage and the pages' `scale:` lines (issue #1026). */
  spec: string;
  /**
   * Every page the `pages` section states, by name, in file order — the
   * images the draw samples, read by these names; `null` for a
   * `rigc-compiled/1` document, whose pages only its atlas names.
   */
  pageNames: readonly string[] | null;
  /** The skin roster behind the core poser (`coreSkinRoster`), over this one reading. */
  roster: SkinRoster;
  /**
   * What a `rigc-compiled/3` document states that `skeleton.json` and the
   * atlas were the only place of before issue #1026 — the order the file lists
   * animations and skins in, whether a stage is declared, and the `scale:`
   * lines its pages state, in page order — or `null` for a `/2` or `/1`
   * document, whose reader takes them off the files beside it and says so.
   */
  stated: { animations: readonly string[]; skins: readonly string[]; declaresStage: boolean; scales: readonly number[] } | null;
  /**
   * The slot subset's roster (`subsetOver`): the slots in the document's draw
   * order, its default skin, and the skins the document files a slot's
   * attachments under. A refusal lists those skins, and the order it lists
   * them in is the Spine file's (`../core/index.ts`, *Several skins filling one
   * placeholder*) — so they are put in the skin order a `rigc-compiled/3`
   * document states (`editorOrder`, issue #1026), or, for a `/2` or `/1`
   * document, which does not hold it, the Spine file's own list.
   */
  subset: SubsetRoster;
}

/**
 * The document's facts for `render` and `check` (`CoreDocumentFacts`), read
 * once. `fileSkins` is the Spine file's skin list, in its order — what a
 * `rigc-compiled/2` or `/1` document does not state; a `/3` document's own
 * `editorOrder` is read instead (issue #1026). Refused by `CoreInputError`
 * where `readModel` refuses the document.
 */
export function coreDocumentFacts(modelText: string, where: string, fileSkins: readonly string[]): CoreDocumentFacts {
  const doc = readModel(modelText, where);
  const stated = doc.stated;
  const skins = stated === null ? fileSkins : stated.editorOrder.skins.map((k) => k.name);
  const rank = (name: string): number => {
    const at = skins.indexOf(name);
    return at < 0 ? skins.length : at;
  };
  return {
    spec: doc.spec,
    pageNames: doc.pages === null ? null : doc.pages.map((page) => page.name),
    roster: coreSkinRoster(doc, skins),
    stated:
      stated === null
        ? null
        : {
            animations: stated.editorOrder.animations,
            skins,
            declaresStage: stated.stage !== null,
            scales: (doc.pages ?? []).flatMap((page) => (typeof page.scale === 'number' ? [page.scale] : [])),
          },
    subset: {
      declared: doc.slots.map((s) => s.name),
      carriers: (slot) =>
        doc.skins
          .filter((k) => Object.keys(k.attachments[slot] ?? {}).length > 0)
          .map((k) => k.name)
          .sort((a, b) => rank(a) - rank(b)),
      defaultSkin: doc.skins.some((k) => k.name === CORE_DEFAULT_SKIN) ? CORE_DEFAULT_SKIN : null,
    },
  };
}
