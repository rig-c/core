import { CompileError } from '../../errors.ts';
import type { MotionSpec } from '../../types.ts';
import { DEFAULT_SKIN } from '../editor-order.ts';

/** Names may contain slashes, so the display path cannot key the attachment. */
export function turnAttachmentKey(skin: string, slot: string, attachment: string): string {
  return JSON.stringify([skin, slot, attachment]);
}

/** Supply the per-axis turn mode used to measure each generated mesh's ceiling. */
export function collectTurnNarrowing(motion: MotionSpec): Map<string, { yaw?: boolean; pitch?: boolean }> {
  const attachmentTurnNarrowing = new Map<string, { yaw?: boolean; pitch?: boolean }>();
  const attachmentTurnNarrowingBy = new Map<string, { yaw?: { mode: boolean; anim: string }; pitch?: { mode: boolean; anim: string } }>();
  for (const [turnAnimName, turnAnim] of Object.entries(motion.animations ?? {}).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    for (const turnTrack of turnAnim.deform ?? []) {
      const turnDeformSkin = turnTrack.skin ?? DEFAULT_SKIN;
      const lookup = turnAttachmentKey(turnDeformSkin, turnTrack.slot, turnTrack.attachment);
      for (const turnKey of turnTrack.keys ?? []) {
        const turnSpec = turnKey.transform as { kind?: unknown; narrowing?: unknown } | undefined;
        if (turnSpec && (turnSpec.kind === 'yaw' || turnSpec.kind === 'pitch')) {
          const turnAxis = turnSpec.kind;
          const turnNarrowMode = turnSpec.narrowing !== false;
          const turnPrev = attachmentTurnNarrowingBy.get(lookup)?.[turnAxis];
          if (turnPrev !== undefined && turnPrev.mode !== turnNarrowMode) {
            const turnTriple = `${turnDeformSkin}/${turnTrack.slot}/${turnTrack.attachment}`;
            const turnFalseAnim = turnNarrowMode ? turnPrev.anim : turnAnimName;
            const turnTrueAnim = turnNarrowMode ? turnAnimName : turnPrev.anim;
            throw new CompileError(
              `deform ${turnTriple} keys "${turnAxis}" with narrowing=false in animation "${turnFalseAnim}" and with narrowing=true in animation "${turnTrueAnim}". ` +
                'An attachment\'s turn ceiling on one axis is either asin(|A₀ / A_axis|) (without narrowing) or atan(|A₀ / A_axis|) (with narrowing) — ' +
                `mixing both on one attachment and axis would report one ceiling where two apply. Use one "narrowing" setting across every "${turnAxis}" key on ${turnTriple}.`,
              'CE_COMPILE_DEFORM_TURN_NARROWING_MIXED',
            );
          }
          const curBy = attachmentTurnNarrowingBy.get(lookup) ?? {};
          if (curBy[turnAxis] === undefined) curBy[turnAxis] = { mode: turnNarrowMode, anim: turnAnimName };
          attachmentTurnNarrowingBy.set(lookup, curBy);
          if (!turnNarrowMode) {
            const cur = attachmentTurnNarrowing.get(lookup) ?? {};
            cur[turnAxis] = false;
            attachmentTurnNarrowing.set(lookup, cur);
          }
        }
      }
    }
  }
  return attachmentTurnNarrowing;
}
