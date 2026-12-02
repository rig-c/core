export function reportCase(name: string, ok: boolean, detail: string, why: string): number {
  if (ok) {
    console.log(`  PASS  ${name}`);
    console.log(`          ${detail}`);
    console.log(`          origin: ${why}`);
    return 0;
  }
  console.log(`  FAIL  ${name}: ${detail}`);
  return 1;
}

/**
 * The detail of a control whose verdict is a PROBE LIST: one list whose
 * emptiness is the verdict and whose contents are what a FAIL prints. It is the
 * construction `DQ01`, `DQ03`, `GT03` and `DS03` each re-type, made a thing a
 * control can call (issue #496). ⚠️ Those four still carry their own copies and
 * `GT01` and `DS01` are the only callers, so the pattern is not yet gone from
 * this file — only available.
 *
 * 🚨 What it exists to make unwritable is one shape, found four separate times
 * by accident before anybody counted it and derived in bulk by issue #496: a
 * verdict decided on a conjunction beside a detail chosen by a selector that
 * does not read all of it. ⚠️ The consequence is not one thing, and the two are
 * worth keeping apart: sometimes the branch that prints has the term's value in
 * it and only its BOUND is missing, which is a poorer line rather than a false
 * one; sometimes the term is nowhere in that branch and the FAIL prints the
 * sentence saying everything is fine, on the one run that sentence exists for.
 * Only the second is a lie, and the first is the commoner.
 *
 * 🔸 So this is not the only remedy and should not be reached for as if it
 * were. Where one bound is missing, `RD02`'s line — bind `over ${n} of 12
 * row(s)` once, in front of BOTH branches — repairs the reader for a fraction
 * of the change. What a list buys over that is scale: it names the one row that
 * fell instead of asking a reader to compare N pairs of figures by eye.
 *
 * ⭐ Which is why the first parameter is the verdict itself. `ok` is what the
 * caller is about to hand `say`, passed in beside the list it is supposed to
 * have come from, and a FALSE verdict over an EMPTY list is exactly the
 * defect's signature: this says so by name instead of printing `clean`. The
 * call site states the verdict once and gives the same value to both slots —
 *
 *     const held = probes.length === 0;
 *     say(NAME, held, probeDetail(held, probes, clean, header), why);
 *
 * — so a term added to that one line later cannot reach the clean sentence: it
 * makes `held` false while the list stays empty, and this function names that.
 * ⚠️ The other spelling — a term added to `say`'s verdict slot alone, leaving
 * `held` behind — is invisible here and visible to #496's structural sweep,
 * which reads whether the detail's selector covers every verdict term. Neither
 * instrument covers both spellings, and saying so is the point: this is the
 * half that survives a run, not a proof.
 */
export function probeDetail(ok: boolean, probes: readonly string[], clean: string, header?: (count: number) => string): string {
  if (probes.length > 0) {
    return (header === undefined ? '' : `${header(probes.length)}\n          `) + probes.join('\n          ');
  }
  return ok
    ? clean
    : 'this control failed on a term its own probe list does not carry, so nothing here can name what fell — the ' +
        'verdict and the detail were derived from different things, which is the one shape `probeDetail` refuses ' +
        'to let a green sentence cover';
}

/**
 * A fault list capped at a dozen rows, with the remainder counted rather than
 * printed. One instance of a scan-wide fault is the finding; thousands only
 * happens when the criterion itself is wrong, and there the first few plus the
 * count say everything the whole list would.
 */
function firstFew(rows: readonly string[], what: string): string[] {
  return rows.length <= 12 ? [...rows] : [...rows.slice(0, 12), `…and ${rows.length - 12} more ${what}`];
}

export { firstFew };
