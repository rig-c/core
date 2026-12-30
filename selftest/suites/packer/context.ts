import type { Fixture } from '../../../fixtures/public.ts';
import type { AnchorRow, AnchorUnitSpec } from './anchors.ts';

export interface PackerSuiteDependencies {
  OVERLAY: Fixture;
  ARTICULATED: Fixture;
  PACK_FIXTURES: ReadonlyArray<readonly [string, Fixture]>;
  inUnits: (specs: readonly AnchorUnitSpec[], jobs?: number) => AnchorRow[];
  selftestUnitWork: (spec: AnchorUnitSpec) => AnchorRow;
}

/** Every case reports to the same suite counter, including checks that share a pack. */
export interface PackerContext extends PackerSuiteDependencies {
  say: (name: string, ok: boolean, detail: string, why: string) => void;
}
