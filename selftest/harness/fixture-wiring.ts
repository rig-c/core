import { type Fixture } from '../../fixtures/public.ts';
import { type Suite } from '../support/legacy-fixture-rows.ts';
import { MUTANTS, ARTICULATED_MUTANTS, CONTAINED_MUTANTS } from './fixture-mutants.ts';
import { OVERLAY, ARTICULATED, CONTAINED, optsForFixture } from '../support/legacy-fixtures.ts';

export function legacySuites(): Suite[] {
  return [
    { name: OVERLAY.rig, opts: optsForFixture(OVERLAY), mutants: MUTANTS },
    { name: ARTICULATED.rig, opts: optsForFixture(ARTICULATED), mutants: ARTICULATED_MUTANTS },
    { name: `${CONTAINED.rig} (contained cut)`, opts: optsForFixture(CONTAINED), mutants: CONTAINED_MUTANTS },
  ];
}

export function packFixtures(): ReadonlyArray<readonly [string, Fixture]> {
  return [
    ['overlay', OVERLAY],
    ['articulated', ARTICULATED],
    ['contained', CONTAINED],
  ];
}
