import type { DeformSpan } from '../deformsurvey/types.ts';

export function appendDeformFolds(out: string[], spans: readonly DeformSpan[], exempt: ReadonlySet<string>): void {
  // The folds at times no key lands on (issue #403), printed after the keys they
  // lie between rather than interleaved: they are a different measurement — the
  // closed form named the time and the runtime was posed there — and a reader
  // needs to be able to tell the two apart at a glance.
  for (const span of spans) {
    if (span.fold === null) continue;
    const at = span.fold;
    out.push(
      `  BETWEEN ${span.animation}${span.reach.kind === 'slider' ? ` via ${span.reach.slider}` : ''}  ` +
        `${span.skin}/${span.slot}/${span.placeholder}  key ${span.fromKey} -> ` +
        `${span.toKey}  t=${at.time.toFixed(6)}  ${span.curve}` +
        (span.curve === 'stepped' ? '  (held, not interpolated)' : `  ${(at.percent * 100).toFixed(1)}% of the way`),
    );
    out.push(
      `          winding    ${at.measure.triangles - at.measure.reversed.length} of ${at.measure.triangles} kept, ` +
        `${at.measure.collapsed} collapsed  <- a fold at a time no key lands on` +
        (at.measure.draw.blank !== null
          ? ', and nothing gates it: nothing is drawn there'
          : exempt.has(span.slot)
            ? ', and A39 does not gate it (invariants.deformMayFold)'
            : `: A39 refuses this span by name, at alpha ${at.measure.draw.alpha.toFixed(4)}`),
    );
  }
}

/** What the between-keys scan found, in one clause (issue #403). */
export function spanTally(spans: readonly DeformSpan[]): string {
  const folds = spans.filter((s) => s.fold !== null).length;
  const notDrawn = spans.filter((s) => s.notDrawn > 0).length;
  const unconfirmed = spans.filter((s) => s.unconfirmed).length;
  const probes = spans.reduce((n, s) => n + s.probed.length, 0);
  if (folds === 0 && notDrawn === 0 && unconfirmed === 0) {
    return `none folds (the closed form flagged nothing, so no span cost a posed measurement)`;
  }
  return (
    [
      folds ? `${folds} fold(s)` : '',
      notDrawn ? `${notDrawn} folding only where nothing is drawn` : '',
      unconfirmed ? `${unconfirmed} predicted a fold no probe reproduced` : '',
    ]
      .filter(Boolean)
      .join(', ') + `, at a cost of ${probes} posed measurement(s)`
  );
}
