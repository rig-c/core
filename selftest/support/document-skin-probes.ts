

/** A twin's way into a document's skin entry (issue #1025, cut 4c-2): one record of one skin's table, as the document spells it. */
type DocRecord = Record<string, unknown>;

function docSkinTable(doc: Record<string, unknown>, skin = 'default'): Record<string, Record<string, DocRecord>> {
  const found = (doc.skins as Array<{ name: string; attachments: Record<string, Record<string, DocRecord>> }>).find((s) => s.name === skin);
  if (found === undefined) throw new Error(`the document has no skin "${skin}"`);
  return found.attachments;
}

function docRecord(doc: Record<string, unknown>, slot: string, placeholder: string, skin = 'default'): DocRecord {
  const record = docSkinTable(doc, skin)[slot]?.[placeholder];
  if (record === undefined) throw new Error(`the document's skin "${skin}" has no record "${placeholder}" on slot "${slot}"`);
  return record;
}

/** A weighted record's bindings, per vertex, as the document states them. */
function docBindings(record: DocRecord): Array<Array<{ bone: string; x: number; y: number; weight: number }>> {
  const vertices = record.vertices as { weighted: boolean; bindings?: Array<Array<{ bone: string; x: number; y: number; weight: number }>> };
  if (!vertices.weighted || vertices.bindings === undefined) throw new Error('the record is not weighted');
  return vertices.bindings;
}

export { docBindings, docRecord, docSkinTable };
export type { DocRecord };
