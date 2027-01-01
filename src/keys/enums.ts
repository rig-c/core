import { CompileError } from '../errors.ts';
import type { ShapeVisit, SpecEnumRule, SpecTypeRow } from './spec-types.ts';

/**
 * Refuse the first value of an `enum` row whose enum table states a set and
 * that is not in it (issue #900).
 *
 * 🚨 The defect this closes was a green build again, one step past #890's:
 * the type walk does not check `enum` (a name's type says nothing about which
 * names exist), and three rows had nobody holding the name — `boneIndexing`,
 * a bone's `from.rotation` and the cut manifest's `mesh.kind`. `"foo"` and `5`
 * were each read as something the spec never said, in silence.
 *
 * It runs after the type walk and over the same visits, so a key the scan
 * refused is never judged here, and before every reader. A row whose table
 * entry names an `owner` is passed over: that reader refuses it with its own
 * sentence. The order is the type walk's — visits in the scan's order, keys in
 * the document's — so the refusal names the same value on every run.
 */
export function refuseValuesOutsideTheirSet(
  visits: readonly ShapeVisit[],
  types: Readonly<Record<string, SpecTypeRow>>,
  enums: Readonly<Record<string, Readonly<Record<string, SpecEnumRule>>>>,
  where: string,
): void {
  for (const visit of visits) {
    const row = types[visit.shape];
    if (row === undefined) throw new Error(`no type row for shape ${visit.shape} (a key scan visited a shape the type table does not have)`);
    for (const key of Object.keys(visit.node)) {
      if (row[key] !== 'enum') continue;
      const rule = enums[visit.shape]?.[key];
      if (rule === undefined) throw new Error(`${visit.shape}.${key} is an enum row with no entry in its enum table`);
      if (!('set' in rule)) continue;
      const value = visit.node[key];
      if (typeof value === 'string' && rule.set.includes(value)) continue;
      throw new CompileError(
        `${where}: ${visit.name([key])} is ${JSON.stringify(value) ?? String(value)}; one of ` +
          `${rule.set.map((name) => JSON.stringify(name)).join(', ')} — ${rule.readAs}`, 'CE_KEYS_ENUM_VALUE',
      );
    }
  }
}
