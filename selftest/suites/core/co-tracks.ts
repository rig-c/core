import { type runCl } from './cl.ts';
import { type CoreContext } from './context.ts';
import { checkWalks } from './co-tracks/walks.ts';
import { checkScans } from './co-tracks/scan.ts';
import { checkDrawn } from './co-tracks/drawn.ts';
import { checkLiveTrack } from './co-tracks/live.ts';
import { checkAdjustments } from './co-tracks/adjustments.ts';
import { checkMixing } from './co-tracks/mixing.ts';

export function runCoTracks(
  { unit, built, say, examplesHole }: CoreContext,
  { clipPair }: ReturnType<typeof runCl>,
): void {

  unit('CO25+CO26', () => {
    const context = { built, say };
    const walks = checkWalks(context, () => {
      if (examplesHole !== null) console.log(`          ⚠️ HOLE: ${examplesHole} — the walk was held on the gallery's rows, the seeded rigs and the forged walks alone`);
    });
    const clipModels = checkScans(context, walks, clipPair);
    checkDrawn(context, clipModels);
    const live = checkLiveTrack(context, walks, clipPair, () => {
      console.log(`          ⚠️ HOLE: ${examplesHole ?? 'no built row keys an event'} — the wrap was held on the seeded population alone`);
    });
    checkAdjustments(live);
    checkMixing(live);
  });
}
