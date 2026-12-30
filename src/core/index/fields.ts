/** A colour the core reads: six or eight hex digits, either case (the core header's measurement; anything else is refused). */
export const HEX_COLOUR = /^[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/;

export const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

export function unknownFields(record: Record<string, unknown>, known: readonly string[], where: string, problems: string[]): void {
  for (const key of Object.keys(record)) {
    if (!known.includes(key)) problems.push(`${where}: field "${key}" is not one this reader knows; it reads [${known.join(', ')}]`);
  }
}

// A roster resolves by name. Keep its first declaration for the diagnostic,
// even if later declarations disagree about every other field.
export function declareName(seen: Map<string, string>, name: unknown, where: string, problems: string[], kind?: string | null): void {
  if (typeof name !== 'string' || name === '') {
    problems.push(`${where}: name is ${JSON.stringify(name)}, not a non-empty string`);
    return;
  }
  if (kind === null) return; // An unknown constraint kind has already been refused.
  const key = kind === undefined ? name : `${kind}:${name}`;
  const first = seen.get(key);
  if (first === undefined) seen.set(key, where);
  else {
    const subject = kind === undefined ? 'name' : `${kind} constraint name`;
    problems.push(`${where} "${name}": the ${subject} is declared twice (first at ${first})`);
  }
}
