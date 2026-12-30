import {
  ORACLE_SPEC,
  ORACLE_RAW_SPEC,
  OracleInputError,
  type OracleDump,
  ORACLE_BLOCKS,
  SAMPLE_BLOCKS,
  type SampleBlock,
  sampleField,
  type OracleDocument,
  blockOf,
} from './document.ts';
import { checkRows } from './rows.ts';

/** Throws naming the first field that is not what a `pose-oracle/4` document has. */
export function asOracleDump(value: unknown, where: string): OracleDump {
  if (typeof value !== 'object' || value === null) throw new OracleInputError(`${where}: not a JSON object`);
  const v = value as Record<string, unknown>;
  if (v.spec !== ORACLE_SPEC) throw new OracleInputError(`${where}: spec is ${JSON.stringify(v.spec)}, not "${ORACLE_SPEC}"`);
  for (const key of ['options', 'setup', 'source'] as const) {
    if (typeof v[key] !== 'object' || v[key] === null) throw new OracleInputError(`${where}: no ${key} object`);
  }
  for (const key of ['bones', 'slots', 'skins', 'constraints', 'physics', 'paths', 'pathAttachments', 'animations'] as const) {
    if (!Array.isArray(v[key])) throw new OracleInputError(`${where}: ${key} is not a list`);
  }
  const doc = asOracleDocument(value, where);
  if (doc.absent?.length) throw new OracleInputError(`${where}: ${doc.absent[0][0]} is not a list`);
  return doc as OracleDump;
}

/**
 * Throws naming the first field that is not what a `pose-oracle/4` document
 * has — either dumper's: a block may be `null`, and then the document's
 * `absent` list must name it, and name nothing else.
 */
export function asOracleDocument(value: unknown, where: string): OracleDocument {
  if (typeof value !== 'object' || value === null) throw new OracleInputError(`${where}: not a JSON object`);
  const v = value as Record<string, unknown>;
  if (v.spec !== ORACLE_SPEC && v.spec !== ORACLE_RAW_SPEC) throw new OracleInputError(`${where}: spec is ${JSON.stringify(v.spec)}, not "${ORACLE_SPEC}" (or "${ORACLE_RAW_SPEC}", a --raw dump)`);
  for (const key of ['options', 'setup', 'source'] as const) {
    if (typeof v[key] !== 'object' || v[key] === null || Array.isArray(v[key])) throw new OracleInputError(`${where}: no ${key} object`);
  }
  const doc = value as OracleDocument;
  const absent = v.absent;
  if (absent !== undefined && !(Array.isArray(absent) && Array.from(absent).every((x) => Array.isArray(x) && x.length === 2 && typeof x[0] === 'string' && typeof x[1] === 'string'))) {
    throw new OracleInputError(`${where}: absent is not a list of [block, why] pairs`);
  }
  const named = absent === undefined ? [] : (absent as Array<[string, string]>).map((x) => x[0]);
  const duplicate = named.find((name, i) => named.indexOf(name) !== i);
  if (duplicate !== undefined) throw new OracleInputError(`${where}: the absent list names ${duplicate} twice`);
  const nulls: string[] = [];
  for (const block of ORACLE_BLOCKS) {
    const sample = (SAMPLE_BLOCKS as readonly string[]).includes(block);
    // With no animations the sample blocks are nobody's: the `animations` line speaks for them.
    if (sample && doc.animations === null) continue;
    if (sample) {
      // Named absent: null in every sample. Not named: a list in every sample.
      const field = sampleField(block as SampleBlock);
      const cells = (doc.animations ?? []).flatMap((a) => (Array.isArray(a?.samples) ? a.samples.map((x) => x?.[field]) : [undefined]));
      const leftOut = named.includes(block);
      const odd = cells.findIndex((c) => (leftOut ? c !== null : !Array.isArray(c)));
      if (odd >= 0) throw new OracleInputError(`${where}: ${block} is ${leftOut ? 'named absent and a sample carries it' : 'not named absent and a sample carries no list for it'} (sample ${odd} in document order)`);
      if (leftOut) nulls.push(block);
      continue;
    }
    const b = blockOf(doc, block);
    if (b === undefined || (b !== null && !Array.isArray(b))) throw new OracleInputError(`${where}: ${block} is neither a list nor null`);
    if (b === null) nulls.push(block);
  }
  const unnamed = nulls.filter((b) => !named.includes(b));
  const extra = named.filter((b) => !nulls.includes(b));
  if (unnamed.length > 0) throw new OracleInputError(`${where}: ${unnamed.join(', ')} ${unnamed.length === 1 ? 'is' : 'are'} null and the absent list does not say why`);
  if (extra.length > 0) throw new OracleInputError(`${where}: the absent list names ${extra.join(', ')}, which ${extra.length === 1 ? 'is' : 'are'} present or no block of the document`);
  checkRows(doc, where);
  return doc;
}
