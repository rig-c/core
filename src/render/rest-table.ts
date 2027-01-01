import type { AttachmentPose, AttachmentRest } from '../render_shared.ts';

/** Collect rest geometry once per (slot, attachment), in first-appearance order. */
export function restTable(
  shown: readonly AttachmentPose[][],
  read: (slot: string, attachment: string) => AttachmentRest | undefined,
): AttachmentRest[] {
  const seen = new Map<string, Set<string>>();
  const out: AttachmentRest[] = [];
  for (const entries of shown) {
    for (const { slot, attachment } of entries) {
      const names = seen.get(slot) ?? new Set<string>();
      if (names.has(attachment)) continue;
      names.add(attachment);
      seen.set(slot, names);
      const rest = read(slot, attachment);
      if (rest === undefined) {
        throw new Error(
          `slot ${JSON.stringify(slot)} showed attachment ${JSON.stringify(attachment)} in a frame, and ` +
            'the setup skeleton resolves no region or mesh of that name there',
        );
      }
      out.push(rest);
    }
  }
  return out;
}
