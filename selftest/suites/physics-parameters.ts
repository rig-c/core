import { physicsParameter1541Cases } from '../../tools/physics_parameters_1541_cases.ts';
import { probeDetail, reportCase } from '../support/report.ts';

// ---------------------------------------------------------------------------
// live named physics parameter overrides (issue #1541)
// ---------------------------------------------------------------------------
export function runPhysicsParameters1541Suite(): number {
  console.log('\n── live named physics parameters (issue #1541) ──');
  let bad = 0;
  physicsParameter1541Cases((name, probes, detail) => {
    bad += reportCase(name, probes.length === 0, probeDetail(probes.length === 0, probes, detail),
      'issue #1541: per-instance overrides are the last parameter layer, and clear preserves physics history');
  });
  return bad;
}
