import { writeFileSync } from 'node:fs';

/**
 * An input file as the text an author could have written — `JSON.stringify` with
 * the three numbers it cannot spell spelled (issue #881). It writes `Infinity`
 * as `null` and `-0` as `0`, so a mutant planting either would test a
 * different file from the one it names; `1e309` is the literal JSON reads as
 * Infinity. NaN has no JSON spelling at all, so a mutant planting it is a
 * harness fault and is refused here rather than written as something else.
 */
export function writeJsonAsAuthored(path: string, spec: unknown): void {
  const MARK = '__rigc_literal__';
  const text = JSON.stringify(
    spec,
    (_key, value: unknown) => {
      if (typeof value !== 'number') return value;
      if (Number.isNaN(value)) throw new Error('a rig spec cannot state NaN: JSON has no spelling for it');
      if (value === Infinity) return `${MARK}1e309`;
      if (value === -Infinity) return `${MARK}-1e309`;
      if (Object.is(value, -0)) return `${MARK}-0`;
      return value;
    },
    2,
  );
  writeFileSync(path, `${text.replace(new RegExp(`"${MARK}([^"]*)"`, 'g'), '$1')}\n`);
}
