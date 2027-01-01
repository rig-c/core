import { readFileSync } from 'node:fs';

export function failRefusal(message: string): never {
  console.error(`sheet_readers error: ${message}`);
  process.exit(1);
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function own(value: unknown, key: string): unknown {
  return isRecord(value) && Object.hasOwn(value, key) ? value[key] : undefined;
}

// The native parser validates syntax first. Walk only structural tokens and
// strings here, before the parsed object can hide an earlier occurrence of a key.
function refuseDuplicateKeys(text: string, path: string): void {
  const tokens = /"(?:[^"\\]|\\[\s\S])*"|\/\/[^\r\n]*|\/\*[\s\S]*?\*\/|[{}\[\]:,]/g;
  const objects: Set<string>[] = [];
  let quoted: RegExpMatchArray | undefined;
  for (const match of text.matchAll(tokens)) {
    const token = match[0];
    if (token.startsWith('/')) continue;
    if (token === '{') objects.push(new Set());
    else if (token === '}') objects.pop();
    else if (token === ':' && quoted !== undefined) {
      const keys = objects[objects.length - 1]!;
      const key = JSON.parse(quoted[0]) as string;
      if (keys.has(key)) {
        const line = text.slice(0, quoted.index).split(/\r\n|[\r\n]/).length;
        failRefusal(`${path} has duplicate key ${JSON.stringify(key)} on line ${line}`);
      }
      keys.add(key);
    }
    quoted = token.startsWith('"') ? match : undefined;
  }
}

export function readObject(path: string, parse: (text: string) => unknown = JSON.parse): Record<string, unknown> {
  let text: string;
  let value: unknown;
  try {
    text = readFileSync(path, 'utf8');
    value = parse(text);
  } catch (err) {
    failRefusal(`failed to parse ${path}: ${(err as Error).message}`);
  }
  if (!isRecord(value)) {
    failRefusal(`${path} contains ${JSON.stringify(value)}, required a JSON object`);
  }
  refuseDuplicateKeys(text, path);
  return value;
}
