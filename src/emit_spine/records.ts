/**
 * Write an own enumerable writable configurable property without triggering
 * the `__proto__` setter on plain objects (matching `Object.fromEntries`
 * semantics without intermediate `[key, value]` tuple arrays).
 */
export function defineOwnKey<T>(out: Record<string, T>, key: string, value: T): void {
  if (key === '__proto__') {
    Object.defineProperty(out, key, { value, enumerable: true, writable: true, configurable: true });
    return;
  }
  out[key] = value;
}
