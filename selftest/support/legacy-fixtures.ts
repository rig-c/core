import { articulatedFixture, containedFixture, overlayFixture, placeFixturesUnder, type Fixture } from '../../fixtures/public.ts';
import { harnessTemp } from './harness-temp.ts';

interface Options {
  rigPath: string;
  motionPath: string;
  outDir: string;
  manifestPath?: string;
  imagesDir?: string;
}

function optsForFixture(fixture: Fixture): Options {
  return {
    rigPath: fixture.rigPath,
    motionPath: fixture.motionPath,
    outDir: fixture.outDir,
    manifestPath: fixture.manifestPath,
  };
}

/**
 * The overlay fixture: a base plate, two slots that fade, and one ring mesh.
 * Everything the region, timeline, atlas, mesh and physics assertions look at.
 */
let OVERLAY: Fixture;

/**
 * The articulated fixture. Its invariants live on bones the overlay rig does not
 * have — an axis, a detached emitter, a grip ring, a bone chain — so they need
 * their own artifacts to break. Same discipline, second suite.
 */
let ARTICULATED: Fixture;

/**
 * The third fixture earns its place the way its predecessor did, and not by
 * symmetry: it is the only one that declares a cap-containment ceiling, so A30 is
 * VACUOUS on the other two and a break there would be caught by nothing; and it
 * is the only one whose manifest names a slot something other than the rig does,
 * so the mapping that resolves that is worth a break of its own.
 */
let CONTAINED: Fixture;

function initializeLegacyFixtures(): void {
  // The fixtures live in this process's run root, which the exit removes (issue #1137).
  placeFixturesUnder(harnessTemp());
  OVERLAY = overlayFixture();
  ARTICULATED = articulatedFixture();
  CONTAINED = containedFixture();
}

export { initializeLegacyFixtures, OVERLAY, ARTICULATED, CONTAINED, optsForFixture };
export type { Options };
