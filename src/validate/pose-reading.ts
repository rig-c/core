/** Every own value of a pose object a timeline could have written, each as its key and its text. */
export function poseParts(pose: object): Array<[string, string]> {
  const parts: Array<[string, string]> = [];
  for (const key of Object.keys(pose).sort()) {
    const value = (pose as Record<string, unknown>)[key];
    if (value === null || value === undefined || typeof value === 'number' || typeof value === 'boolean' || typeof value === 'string') {
      parts.push([key, String(value)]);
      continue;
    }
    if (Array.isArray(value)) {
      const entries: unknown[] = value;
      if (entries.every((one) => typeof one === 'number')) parts.push([key, `[${entries.join(',')}]`]);
      continue;
    }
    if (typeof value !== 'object') continue;
    const record = value as Record<string, unknown>;
    const keys = Object.keys(record).sort();
    // A colour, or anything else built only of numbers. Everything with a
    // structure — a bone back-reference, a slot's data — is either an identity
    // (read by name below) or something no timeline writes.
    if (keys.length > 0 && keys.every((one) => typeof record[one] === 'number')) {
      parts.push([key, `{${keys.map((one) => `${one}:${String(record[one])}`).join(',')}}`]);
    } else if (typeof record.name === 'string') {
      parts.push([key, `@${record.name}`]);
    }
  }
  return parts;
}

/** Every own value of a pose object a timeline could have written, as text. */
export function poseReading(pose: object): string {
  return poseParts(pose).map(([key, text]) => `${key}=${text}`).join(',');
}
