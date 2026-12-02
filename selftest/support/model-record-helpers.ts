import { inEditorKeyOrder, withoutParserDefaults } from '../../src/keyorder.ts';
import type { CompiledModel, SkinTable } from '../../src/model.ts';

/** A compiled model's table for one skin, or undefined when the model has no such skin. */
function tableOfSkin(model: CompiledModel, name: string): SkinTable | undefined {
  return model.skins.find((skin) => skin.name === name)?.attachments;
}

/** One attachment through the two whole-object passes the compiler applies, as the JSON text the file carries. */
function attachmentAsFileText(att: unknown): string {
  const holder = { skins: [{ name: 'default', attachments: { s: { a: att } } }] };
  inEditorKeyOrder(withoutParserDefaults(holder));
  return JSON.stringify(holder.skins[0].attachments.s.a);
}

/** An object's keys moved: `key` taken out and put back right after `after`, every value kept. */
function withKeyMoved<T extends object>(object: T, key: string, after: string): T {
  const out: Record<string, unknown> = {};
  const record = object as Record<string, unknown>;
  for (const [k, v] of Object.entries(record)) {
    if (k === key) continue;
    out[k] = v;
    if (k === after) out[key] = record[key];
  }
  return out as T;
}

export { tableOfSkin, attachmentAsFileText, withKeyMoved };
