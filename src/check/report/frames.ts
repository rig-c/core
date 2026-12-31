import type { AnimationCheck, FrameChange } from '../types.ts';
import { framesToList } from '../plates.ts';
import { SUBPIXEL_CLAMP, driftBound } from '../../slots.ts';
import { f2, finite } from './format.ts';

export function frameTable(anim: AnimationCheck, allFrames: boolean): string[] {
  const lines: string[] = [];
  const listed = framesToList(anim, allFrames);
  const heading =
    listed.length === anim.frames.length
      ? 'every frame'
      : `the ${listed.length} frames worth reading — worst by MAE, plus every frame whose own change disagrees`;
  lines.push(`     ${heading}, in index order`);
  lines.push('       frame      MAE   union px     Δpx  ref Δ   worst slot            drift   how       slots   note');
  for (const frame of listed) {
    const worst = frame.slots.find((s) => s.slot === frame.worstSlot) ?? null;
    const drift = frame.worstDrift === null ? '    —' : `${frame.worstDrift.toFixed(1).padStart(5)}`;
    const how =
      worst === null
        ? '—        '
        : worst.method === 'template'
          ? `tmpl ${(worst.confidence ?? 0).toFixed(2)}`
          : 'component ';
    const note = [changeNote(frame.change), frame.unmatchedComponents > 0 ? `${frame.unmatchedComponents} reference component(s) no slot reaches` : '']
      .filter(Boolean)
      .join('; ');
    const change = frame.change
      ? `${String(frame.change.candidate).padStart(7)}${String(frame.change.reference).padStart(7)}`
      : `${'—'.padStart(7)}${'—'.padStart(7)}`;
    lines.push(
      `       f${String(frame.index).padStart(4, '0')} ${f2(frame.mae).padStart(8)}  ${String(frame.unionPixels).padStart(9)} ${change}   ` +
        `${(frame.worstSlot ?? '—').padEnd(20)} ${drift}   ${how.padEnd(9)} ${String(frame.attributed)}/${String(frame.drawn)}` +
        `${note ? `   ${note}` : ''}`,
    );
  }
  return lines;
}

/**
 * What bounds the drift the summary line just printed.
 *
 * ⭐ A drift figure is unreadable on its own, and issue #698 is the bill for that:
 * §9.2 told an author to read one against `hypot(0.5, 0.5) = 0.71 px`, and four of
 * the seven shipped examples printed more than that against frames rendered from
 * themselves. The bound is per match and it is derived: a template match's
 * whole-pixel winner says how much of the figure is a *displacement*, and the
 * sub-pixel step can add at most `SUBPIXEL_CLAMP` on each axis to it. So a reader
 * comparing 0.4 px to a floor now sees the floor the match itself carries rather
 * than one read off a page about another rig.
 *
 * A component match has no such bound — the distance between two centroids is
 * bounded by nothing but how far this slot was allowed to have moved — and the
 * line says that instead of inventing one.
 */
export function driftBoundLine(anim: AnimationCheck): string | null {
  if (anim.worstDriftFrame < 0 || anim.worstDriftSlot === null) return null;
  const frame = anim.frames.find((f) => f.index === anim.worstDriftFrame);
  const track = frame?.slots.find((s) => s.slot === anim.worstDriftSlot) ?? null;
  if (track === null) return null;
  if (track.method === 'component') {
    return (
      '                ⤷ a component match: the distance between two centroids, bounded by nothing but the ' +
      `${String(track.searchRadius)} px this slot could have moved and still be itself`
    );
  }
  const bound = driftBound(track);
  if (bound === null || track.wholePixel === null) return null;
  finite(`set ${JSON.stringify(anim.dir)} frame ${frame?.index} slot ${JSON.stringify(track.slot)} drift bound`, bound);
  const { dx, dy } = track.wholePixel;
  return dx === 0 && dy === 0
    ? `                ⤷ bounded by ${bound.toFixed(2)} px — the correlation put this slot where the candidate ` +
        `drew it, so the whole figure is the sub-pixel step, clamped to ${SUBPIXEL_CLAMP} px on each axis`
    : `                ⤷ bounded by ${bound.toFixed(2)} px — the correlation moved this slot by (${dx}, ${dy}) ` +
        `whole pixel(s), plus a sub-pixel step clamped to ${SUBPIXEL_CLAMP} px on each axis`;
}

/** The per-frame change measure, as the animation's own summary line. */
export function changeSummary(anim: AnimationCheck): string {
  if (anim.changePairs === 0) {
    return (
      '     per-frame no two compared frames are adjacent, so nothing was measured about how much this shot ' +
      'changes from frame to frame'
    );
  }
  if (anim.changeDisagreements === 0) {
    return `     per-frame all ${anim.changePairs} adjacent pair(s) change by as much as the reference's own frames do`;
  }
  const worst = anim.frames.find((f) => f.index === anim.worstChangeFrame);
  const at =
    worst && worst.change
      ? `; worst f${String(worst.index).padStart(4, '0')}, yours moved ${worst.change.candidate} px where the ` +
        `reference moved ${worst.change.reference}`
      : '';
  return (
    `     per-frame ${anim.changeDisagreements} of ${anim.changePairs} adjacent pair(s) change by a different ` +
    `amount than the reference does${at}`
  );
}

/** What one frame's change disagreement says, in the words that name the defect. */
function changeNote(change: FrameChange | null): string {
  if (!change || change.verdict === 'agrees') return '';
  if (change.verdict === 'moves') {
    return change.reference === 0
      ? 'the reference holds still here and yours does not'
      : `yours moves ${(change.candidate / Math.max(1, change.reference)).toFixed(0)}x the reference`;
  }
  return change.candidate === 0
    ? 'the reference moves here and yours holds still'
    : `yours moves ${(change.reference / Math.max(1, change.candidate)).toFixed(0)}x less than the reference`;
}
