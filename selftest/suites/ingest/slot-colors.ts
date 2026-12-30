import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildRootFor } from '../../support/build-roots.ts';
import { differingJsonPaths } from '../../support/ingest-json.ts';
import { INGEST_PROBE_MOTION } from '../../support/ingest-probe.ts';
import { packageVersion } from '../../support/package-version.ts';
import { probeDetail } from '../../support/report.ts';
import { compile } from '../../../src/compile.ts';
import { type IngestFinding, ingest } from '../../../src/ingest.ts';
import type { CompileResult } from '../../../src/types.ts';
import { type Say, ingestRoundTrip } from './round-trip.ts';
import type { RoundTrips } from './round-trip-cases.ts';

export function runSlotColors(say: Say, { probeTrip, candidates, probe }: RoundTrips): void {
  // --- IG54-IG56: the separable colour timelines, carried (issue #730) --------
  //
  // ⭐ `SLOT_TIMELINE` was the blocker for all three: an exam rig of the private
  // corpus keyed `rgb` and `alpha` as two timelines on their own key times, and
  // six blockers on three slots were the whole of what stood between it and a
  // rebuild. `UNSPELT_SLOT_TRACKS` is measured empty after this, which `IG36`
  // reads. What follows is the three directions the new branches can be wrong
  // in: they can fail to carry, they can carry into the wrong timeline, and a
  // file somebody else wrote can differ from rigc's in the one place the
  // format lets an alpha key be silent.
  {
    const authored = (INGEST_PROBE_MOTION.animations as Record<string, { tracks: Array<Record<string, unknown>> }>).everything.tracks;
    const separable = authored.filter((t) => t.property === 'rgb' || t.property === 'alpha' || t.property === 'rgb2');
    const decompiled = ((probeTrip.motion.animations as Record<string, { tracks?: Array<Record<string, unknown>> }>).everything
      ?.tracks ?? []) as Array<Record<string, unknown>>;
    const WIDTHS: Record<string, number> = { rgb: 3, alpha: 1, rgb2: 6 };
    const slotTimelinesIn = (skeletonText: string): Record<string, Record<string, unknown[]>> =>
      ((JSON.parse(skeletonText) as { animations: Record<string, { slots?: Record<string, Record<string, unknown[]>> }> })
        .animations.everything?.slots ?? {}) as Record<string, Record<string, unknown[]>>;
    const firstSlots = slotTimelinesIn(probeTrip.a.skeletonText);
    const rebuiltSlots = slotTimelinesIn(probeTrip.b.skeletonText);
    const carryProbes = [
      ...(separable.length === 3 ? [] : [`the probe authors ${separable.length} separable track(s), and this case reads 3`]),
      ...(probeTrip.findings.some((f) => f.code === 'SLOT_TIMELINE')
        ? [`the probe still raises ${probeTrip.findings.filter((f) => f.code === 'SLOT_TIMELINE').length} SLOT_TIMELINE blocker(s)`]
        : []),
      ...separable.flatMap((track) => {
        const back = decompiled.find((t) => t.slot === track.slot && t.property === track.property);
        const want = (track.keys as Array<{ t: number }>).map((k) => k.t);
        const got = ((back?.keys ?? []) as Array<{ t?: number; v?: unknown }>).map((k) => k.t);
        const widths = ((back?.keys ?? []) as Array<{ v?: unknown }>).map((k) => (Array.isArray(k.v) ? k.v.length : null));
        const emitted = firstSlots[String(track.slot)]?.[String(track.property)] ?? [];
        const rebuilt = rebuiltSlots[String(track.slot)]?.[String(track.property)] ?? [];
        const curve = (emitted[0] as { curve?: unknown } | undefined)?.curve;
        return [
          ...(back === undefined ? [`no "${String(track.property)}" track on slot "${String(track.slot)}" came back`] : []),
          ...(JSON.stringify(got) === JSON.stringify(want)
            ? []
            : [`"${String(track.property)}" came back keyed at [${got.join(', ')}], and the probe keys it at [${want.join(', ')}]`]),
          ...(widths.every((w) => w === WIDTHS[String(track.property)])
            ? []
            : [`"${String(track.property)}" came back with ${JSON.stringify(widths)} channel(s), and it is ${WIDTHS[String(track.property)]}`]),
          ...(Array.isArray(curve) && curve.length === 4 * WIDTHS[String(track.property)]
            ? []
            : [`the eased "${String(track.property)}" key carries curve ${JSON.stringify(curve)}`]),
          ...(JSON.stringify(emitted) === JSON.stringify(rebuilt)
            ? []
            : [`slots.${String(track.slot)}.${String(track.property)} rebuilt as ${JSON.stringify(rebuilt)}, first built as ${JSON.stringify(emitted)}`]),
        ];
      }),
      ...(Object.keys(rebuiltSlots.block ?? {}).includes('rgba') ? ['slot "block" rebuilt with an rgba timeline'] : []),
    ];
    const carryHeld = carryProbes.length === 0;
    say(
      'IG54_RGB_ALPHA_AND_RGB2_ARE_CARRIED_AS_THEMSELVES_ON_THEIR_OWN_KEY_TIMES_AND_REBUILD_KEY_FOR_KEY',
      carryHeld,
      probeDetail(
        carryHeld,
        carryProbes,
        separable
          .map((track) => `${String(track.slot)}.${String(track.property)} ${JSON.stringify(rebuiltSlots[String(track.slot)]?.[String(track.property)])}`)
          .join('\n          '),
        (count) => `${count} thing(s) the decompiler did not carry:`,
      ),
      'the three blockers closed in the direction that matters: each timeline under its own name, its keys at its ' +
        'own times, and its eased key\'s curve at its own width — 12, 4 and 24, against `rgba`\'s 16 — through ' +
        'build, ingest and build again. The key times are the clause a folding decompiler cannot pass, because an ' +
        '`rgba` has one set of them',
    );

    // The step-1 file of the card, forged into the probe's own emitted skeleton:
    // `rgb` and `alpha` on a slot that keys no colour, at times neither shares,
    // spelt the way the format spells them. Byte identity is the claim for the
    // file as written; the second forgery is the one place an editor spells an
    // alpha key differently from rigc — it omits `value` at the parser's default
    // of 0 — which rebuilds as the same pose and different bytes, and has to say so.
    const forgeOnto = (alphaKeys: Array<Record<string, unknown>>): string => {
      const forged = JSON.parse(probeTrip.a.skeletonText) as Record<string, unknown>;
      const slots = ((forged.animations as Record<string, Record<string, unknown>>).everything.slots ??= {}) as Record<string, unknown>;
      slots.box = { rgb: [{ time: 0, color: 'ffffff' }, { time: 0.5, color: '336699' }], alpha: alphaKeys };
      return `${JSON.stringify(forged, null, 2)}\n`;
    };
    const rebuildText = (text: string): { findings: IngestFinding[]; built: CompileResult | null; refusal: string } => {
      const root = buildRootFor(candidates.find((c) => c.name === 'ingest_probe')?.home, 'rigc-ingest-separable-');
      const specDir = join(root, 'S');
      const outDir = join(root, 'B');
      for (const dir of [specDir, outDir]) mkdirSync(dir, { recursive: true });
      const atlasPath = join(root, 'skeleton.atlas');
      writeFileSync(atlasPath, probeTrip.a.atlasText);
      const decompiledText = ingest(JSON.parse(text), { name: 'ingest_probe', art: 'none', source: 'skeleton.json', version: packageVersion() });
      writeFileSync(join(specDir, 'rig.json'), `${JSON.stringify(decompiledText.rig, null, 2)}\n`);
      writeFileSync(join(specDir, 'motion.json'), `${JSON.stringify(decompiledText.motion, null, 2)}\n`);
      try {
        const built = compile({ rigPath: join(specDir, 'rig.json'), motionPath: join(specDir, 'motion.json'), outDir, atlasInPath: atlasPath });
        return { findings: decompiledText.findings, built, refusal: '' };
      } catch (err) {
        return { findings: decompiledText.findings, built: null, refusal: (err as Error).message };
      }
    };
    const statedText = forgeOnto([{ time: 0.25, value: 1 }, { time: 1, value: 0.2 }]);
    const stated = rebuildText(statedText);
    const silentText = forgeOnto([{ time: 0.25 }, { time: 1, value: 0.2 }]);
    const silent = rebuildText(silentText);
    const silentPaths = silent.built === null ? [] : differingJsonPaths(JSON.parse(silent.built.skeletonText), JSON.parse(silentText));
    const restated = silent.findings.filter((f) => f.code === 'TIMELINE_KEY_RESTATED' && f.where.includes('slot "box" alpha'));
    const forgedProbes = [
      ...(stated.built === null ? [`the forged file was refused on rebuild: ${stated.refusal}`] : []),
      ...(stated.built !== null && stated.built.skeletonText === statedText
        ? []
        : stated.built === null
          ? []
          : [`the rebuild differs from the forged file at ${differingJsonPaths(JSON.parse(stated.built.skeletonText), JSON.parse(statedText)).join('; ') || 'no value — so in bytes alone'}`]),
      ...(stated.findings.some((f) => f.code === 'SLOT_TIMELINE') ? ['the forged file raised a SLOT_TIMELINE blocker'] : []),
      ...(silent.built === null ? [`the omitted-value file was refused on rebuild: ${silent.refusal}`] : []),
      ...(silentPaths.length === 1 && silentPaths[0].includes('box') && silentPaths[0].includes('alpha')
        ? []
        : [`the omitted-value rebuild differs at [${silentPaths.join('; ')}], and it should differ at the one key that omitted it`]),
      ...(restated.length === 1 && restated[0].kind === 'lossy' ? [] : [`${restated.length} TIMELINE_KEY_RESTATED line(s) for slot "box" alpha`]),
    ];
    const forgedHeld = forgedProbes.length === 0;
    say(
      'IG55_A_FORGED_RGB_AND_ALPHA_ON_THEIR_OWN_KEY_TIMES_REBUILD_AS_THE_FILE_AND_AN_OMITTED_ALPHA_IS_SAID',
      forgedHeld,
      probeDetail(
        forgedHeld,
        forgedProbes,
        `skeleton.json ${stated.built?.skeletonText.length ?? 0} B identical to the forged file; with the first alpha ` +
          `key's value omitted the rebuild differs at ${silentPaths.join('; ')} and says: ${restated[0]?.detail ?? ''}`,
        (count) => `${count} thing(s) the round trip did not do:`,
      ),
      'the file as a stranger wrote it rather than as rigc emitted it, which is what `ingest` exists for. The ' +
        'omitted value is the half with a finding: `readTimeline1` defaults it to 0, the editor leaves it out there, ' +
        'and the motion spec\'s `v` is positional — so the rebuild states the 0 and the pose is the same, which is ' +
        'a restatement the reader should be told about rather than find in a diff',
    );

    // A decompiler that folds the two into one `rgba` — at the rgb's key times,
    // with the alpha each would have had to be given — is the defect the card
    // names, and the rebuild has to notice. The folded alpha is the SETUP's
    // (the probe's `block` states none, so 1), which is the value a folding
    // converter invents: read off the rig spec the decompiler wrote, not typed.
    const folded = ingestRoundTrip(probe, 'none', (rig, motion) => {
      const animation = (motion.animations as Record<string, { tracks: Array<Record<string, unknown>> }>).everything;
      const rgb = animation.tracks.find((t) => t.slot === 'block' && t.property === 'rgb');
      if (rgb === undefined || !animation.tracks.some((t) => t.slot === 'block' && t.property === 'alpha')) return 0;
      const blockSlot = ((rig.slots as Array<Record<string, unknown>>) ?? []).find((slot) => slot.name === 'block');
      const setupAlpha = typeof blockSlot?.color === 'string' ? Number.parseInt(blockSlot.color.slice(6, 8), 16) / 255 : 1;
      animation.tracks = animation.tracks.filter((t) => !(t.slot === 'block' && (t.property === 'rgb' || t.property === 'alpha')));
      animation.tracks.push({
        slot: 'block',
        property: 'rgba',
        keys: (rgb.keys as Array<{ t: number; v: number[] }>).map((k) => ({ t: k.t, v: [...k.v, setupAlpha] })),
      });
      return 1;
    })!;
    const foldedPaths = differingJsonPaths(JSON.parse(folded.a.skeletonText), JSON.parse(folded.b.skeletonText));
    const foldedProbes = [
      ...(folded.mutations === 1 ? [] : ['the plant found no rgb and alpha on slot "block" to fold, so it checks nothing']),
      ...(folded.a.skeletonText !== folded.b.skeletonText ? [] : ['the folded rebuild is byte-identical, so IG54 would pass a decompiler that folds']),
      ...(foldedPaths.some((path) => path.includes('slots') && path.includes('block'))
        ? []
        : [`the difference is not on slot "block": ${foldedPaths.join('; ') || '(none)'}`]),
    ];
    const foldedHeld = foldedProbes.length === 0;
    say(
      'IG56_A_DECOMPILER_THAT_FOLDS_RGB_AND_ALPHA_INTO_ONE_RGBA_IS_CAUGHT_AND_THE_SLOT_IS_NAMED',
      foldedHeld,
      probeDetail(
        foldedHeld,
        foldedProbes,
        `${folded.mutations} rgb + alpha pair folded into one rgba in the decompiled spec; the rebuild differs at ` +
          `${foldedPaths.length} path(s): ${foldedPaths.join('; ')}`,
        (count) => `${count} thing(s) the round trip did not notice:`,
      ),
      'IG54 is a byte comparison and a byte comparison passes for two reasons — the timelines came back, or the ' +
        'plant did nothing. This is which, and it is the one fold that COMPILES: the folded track is a legal ' +
        '`rgba` and the gate is green on it, because the file it builds is a correct rgba — only the comparison ' +
        'with the file that was read can say it is not the same object',
    );
  }
}
