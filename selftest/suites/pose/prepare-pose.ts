import { buildPoseFixture } from './fixtures.ts';
import { estimatePose } from '../../../src/pose.ts';
import { type PosePlacementTruth } from '../../support/pose-fixture-helpers.ts';

export type Say = (name: string, ok: boolean, detail: string, why: string) => void;

export function preparePose() {
  const fixture = buildPoseFixture();
  const report = estimatePose({ imagesDir: fixture.parts, framePath: fixture.framePath });
  const byName = new Map(report.parts.map((p) => [p.part, p]));
  const want = (slot: string): PosePlacementTruth => {
    const t = fixture.truth.get(slot);
    if (!t) throw new Error(`internal: the fixture posed no slot "${slot}"`);
    return t;
  };

  return { byName, want, report, fixture };
}
