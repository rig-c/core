/**
 * `source` with every brace-matched block whose head matches `opener` removed —
 * how `CUR18` takes a declaration out of a module without taking the module out.
 */
export function cutBracedBlocks(source: string, opener: RegExp): string {
  let out = source;
  for (;;) {
    const head = opener.exec(out);
    if (head === null) return out;
    let depth = 0;
    let end = -1;
    for (let i = head.index + head[0].length - 1; i < out.length; i++) {
      if (out[i] === '{') depth++;
      else if (out[i] === '}' && --depth === 0) {
        end = i;
        break;
      }
    }
    // An unbalanced head would loop forever on the same match; stop instead.
    if (end === -1) return out;
    out = out.slice(0, head.index) + out.slice(end + 1);
  }
}

/**
 * The field names declared at depth 0 of `export interface <name>` in `source`,
 * or null when the source has no such interface.
 *
 * ⚠️ It reads the SOURCE rather than the type, because the type is gone by the
 * time anything here runs — which is the whole reason `RIG_KEYS` exists. Comments
 * go first (a `/** b?: number; *\/` inside one is not a field), then a brace
 * walk keeps nested object types out: only a `name:` or `name?:` sitting at the
 * interface's own level is a field of it.
 *
 * An `extends` clause carries the base's fields in, because the key sets are
 * about what a JSON object may hold and the base's fields are part of that.
 */
export function interfaceFieldsIn(source: string, name: string): string[] | null {
  const head = new RegExp(`export interface ${name}(?: extends (\\w+))? \\{`).exec(source);
  if (head === null) return null;
  let depth = 0;
  let end = -1;
  for (let i = head.index + head[0].length - 1; i < source.length; i++) {
    if (source[i] === '{') depth++;
    else if (source[i] === '}' && --depth === 0) {
      end = i;
      break;
    }
  }
  if (end === -1) return null;
  const body = source
    .slice(head.index + head[0].length, end)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/[^\n]*/g, '');
  const fields: string[] = [];
  let level = 0;
  for (const raw of body.split('\n')) {
    const line = raw.trim();
    if (level === 0) {
      const field = /^(\w+)\??\s*:/.exec(line);
      if (field !== null) fields.push(field[1]);
    }
    for (const ch of line) {
      if (ch === '{' || ch === '(' || ch === '[') level++;
      if (ch === '}' || ch === ')' || ch === ']') level--;
    }
  }
  const base = head[1] === undefined ? [] : (interfaceFieldsIn(source, head[1]) ?? []);
  return [...base, ...fields];
}
