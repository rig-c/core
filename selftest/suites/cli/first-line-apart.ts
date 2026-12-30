/** The first line two texts differ on, quoted short, for a FAIL detail. */
function firstLineApartOf(a: string, b: string): string {
  const la = a.split('\n');
  const lb = b.split('\n');
  for (let i = 0; i < Math.max(la.length, lb.length); i++) {
    if (la[i] !== lb[i]) return `line ${i + 1}: ${JSON.stringify((la[i] ?? '(none)').slice(0, 100))} vs ${JSON.stringify((lb[i] ?? '(none)').slice(0, 100))}`;
  }
  return 'equal';
}

export { firstLineApartOf };
