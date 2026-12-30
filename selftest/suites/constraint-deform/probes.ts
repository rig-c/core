import { docAnimationConstraints, type DocTimeline } from '../../support/document-timeline-probes.ts';
import { CompileError } from '../../../src/compile.ts';
import type { ProbeDirs } from '../../support/probe-refusal.ts';
import { gateProbeArtifacts } from '../../support/probe-build.ts';
import type { validate } from '../../support/supplier-journal.ts';

export type Say = (name: string, ok: boolean, detail: string, why: string) => void;

export const near = (a: number, b: number, tol = 1e-4): boolean => Math.abs(a - b) <= tol;

/** One physics timeline's keys in one animation, as the document lists them (`constraints.physics[] = { name, timelines: [{ name, keys }] }`). */
export function docPhysicsKeys(doc: Record<string, unknown>, animation: string, constraint: string, timeline: string): Array<Record<string, unknown>> {
  const entry = (docAnimationConstraints(doc, animation).physics as Array<{ name: string; timelines: DocTimeline[] }>).find((e) => e.name === constraint);
  const found = entry?.timelines.find((t) => t.name === timeline);
  if (found === undefined) throw new Error(`the document's animation "${animation}" keys no "${timeline}" on physics "${constraint}"`);
  return found.keys;
}

/**
 * `gateProbeArtifacts`, but a refusal comes back as a string instead of taking
 * the run down.
 *
 * The four controls that use it are positive ones — they assert that a legal
 * construct compiles — and a positive control whose compile throws would abort
 * the suite at the first one, hiding the state of the other three. The message is
 * what a reader needs either way, so it is returned rather than raised.
 */
export function gateProbeOrRefusal(
  dirs: ProbeDirs,
  motion: Record<string, unknown>,
  capture: Array<Record<string, unknown>>,
): { report: ReturnType<typeof validate> | null; refused: string | null } {
  try {
    const report = gateProbeArtifacts(dirs, motion, (skeleton) => {
      capture.push(skeleton);
    });
    return { report, refused: null };
  } catch (err) {
    return { report: null, refused: err instanceof CompileError ? err.message : `NOT a CompileError: ${(err as Error).message}` };
  }
}
