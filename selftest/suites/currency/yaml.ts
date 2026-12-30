/**
 * The runtime's YAML reader, or `null` on a Bun that has none (issue #1482).
 *
 * `Bun.YAML` was measured absent on Bun 1.2.0 (then the declared minimum,
 * `typeof Bun.YAML` is `undefined`) and present on the Bun this tree is
 * developed on. No YAML reader is in the dependency tree to fall back to, and a
 * second parser would change what the workflow controls read — so a control
 * that reads a workflow as YAML asks `BUN_YAML` first and, without it, prints a
 * SKIP by name and a HOLE (`reportYamlHole`). A SKIP line is not a control line
 * to the tally, so the run never counts it as a pass.
 *
 * Read through a structural type rather than `Bun.YAML` directly, because the
 * declarations this tree compiles against say the reader is always there.
 */
export const BUN_YAML: { parse(input: string): unknown } | null = ((): { parse(input: string): unknown } | null => {
  const runtime: { YAML?: { parse(input: string): unknown } } = Bun;
  return runtime.YAML ?? null;
})();

/**
 * `BUN_YAML.parse`, throwing by name when the reader is absent. Every caller
 * sits behind a `BUN_YAML === null` guard; a call that ever reached here
 * without one would read as that control's "does not parse" FAIL, not a crash
 * of the whole suite and never a pass.
 */
export function readYaml(input: string): unknown {
  if (BUN_YAML === null) throw new Error(`Bun.YAML is absent on Bun ${Bun.version}`);
  return BUN_YAML.parse(input);
}

/** The SKIP and HOLE lines of a control that reads a workflow as YAML on a Bun with no `Bun.YAML` (issue #1482). */
export function reportYamlHole(name: string): void {
  console.log(`  SKIP  ${name}  (Bun.YAML is absent on Bun ${Bun.version}; this control reads the workflows as YAML)`);
  console.log(`          ⚠️ This is a HOLE in this run, not a pass — run it on a Bun that has Bun.YAML.`);
}
