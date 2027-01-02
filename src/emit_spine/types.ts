import type { CompiledModel } from '../model.ts';

/**
 * The editor's orders for the two name-keyed collections a skin array carries:
 * the skins themselves (`default` pinned first, the rest by the editor's
 * comparator, refusing a pair it could key differently) and a skin's slot keys.
 */
export interface EditorOrder {
  skins: <T extends { name: string }>(skins: readonly T[]) => T[];
  slotKeys: <T>(attachments: Record<string, T>) => Record<string, T>;
}

/** The order `animations` is keyed in, over the model's names. */
export type AnimationOrder = (names: readonly string[]) => string[];

/**
 * What the emitter adds that the model does not hold: the skeleton header.
 * `referenceScale` and `stage` stay on the model.
 */
export interface SkeletonHeader {
  spine: string;
  fps?: number;
  images?: string;
  audio?: string | null;
  bounds: { x: number; y: number; width: number; height: number } | null;
}

/** The editor's orders the emitter applies. */
export interface SkeletonOrder extends EditorOrder {
  animations: AnimationOrder;
}

/** The model fields a skeleton is written from. */
export type SkeletonSource = Pick<
  CompiledModel,
  'referenceScale' | 'bones' | 'slots' | 'skins' | 'constraints' | 'events' | 'animations'
>;
