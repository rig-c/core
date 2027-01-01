import { createAnimationOrders } from './editor-order/animations.ts';
import { createEditorNameOrder } from './editor-order/certificate.ts';
import { createDocumentOrders } from './editor-order/document.ts';
import { createSkinOrders } from './editor-order/skins.ts';

export { DEFAULT_SKIN, NAME_FOLDER, keyedOrder } from './editor-order/keys.ts';
export { skinsInFileOrder, type OrderedDocument } from './editor-order/document.ts';

/** Bind both the model and the emitter to the same measured comparator. */
export function createEditorOrders(
  editorNameOrder: (a: string, b: string) => number | { kind: string; because: string; repair: string },
) {
  const editorNamesInOrder = createEditorNameOrder(editorNameOrder);
  const { editorAnimationOrder, sliderAnimationTheEditorRepoints } = createAnimationOrders(editorNamesInOrder);
  const { editorSkinOrder, editorSlotKeyOrder } = createSkinOrders(editorNameOrder, editorNamesInOrder);
  // The model and the emitter receive the same functions.
  const EDITOR_ORDERS = { skins: editorSkinOrder, slotKeys: editorSlotKeyOrder, animations: editorAnimationOrder } as const;
  const { editorOrderOver, fileAnimationOrder, fileSkinOrder } = createDocumentOrders(EDITOR_ORDERS);

  return {
    EDITOR_ORDERS, sliderAnimationTheEditorRepoints,
    editorAnimationOrder, editorNamesInOrder, editorSkinOrder, editorSlotKeyOrder,
    editorOrderOver, fileAnimationOrder, fileSkinOrder,
  };
}
