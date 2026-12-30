import { type ProbeDirs } from '../../support/probe-refusal.ts';
import { writeProbeRig, writeProbePng } from '../../support/probe-rig.ts';
import { join } from 'node:path';
import { writeFileSync } from 'node:fs';
import { compile, CompileError } from '../../../src/compile.ts';
import { probeDetail } from '../../support/report.ts';
import { PROBE_BLOCK_ONLY_SKIN } from '../../support/timeline-pose-probes.ts';
import { validate } from '../../support/supplier-journal.ts';
import { STATIC_MOTION } from '../../support/static-motion.ts';
import { type Options } from '../../support/legacy-fixtures.ts';
import { parseAtlasText } from '../../../src/atlas.ts';
import { modelDocument } from '../../../src/model.ts';
import type { createContext } from './context.ts';
import type { EmittedSkin } from './skins.ts';

export function runDefaultSkin({ say }: ReturnType<typeof createContext>) {
  // --- the default skin may not share a placeholder (issue #567) ------------
  //
  // 🚨 Two editor round trips, both Spine 4.3.26, on a rig whose three skins
  // fill one placeholder `patch` from three PNGs — and between them they close
  // the case, because each ruled out one of the only two spellings there are.
  //
  // **Trip 7**, the default skin's entry given a name of its own (`#552`):
  //
  //     built     "default": { "patch": { "patch":         { "name": "default/patch", … } } }
  //     exported  "default": { "patch": { "default/patch": {                          … } } }
  //
  // The editor IMPORTS it and re-keys the default skin's attachment by its own
  // name, because the editor's default skin holds no skin placeholders: an
  // attachment there hangs on the slot and is known by its name alone. The
  // slot's setup `attachment: "patch"` then resolves in no default-skin key and
  // the default skin draws NOTHING — `check` mean MAE 98.52, `drewSlots: 0` on
  // the `patch` chain, `validate --profile spine` green.
  //
  // **Trip 8**, the same rig with that entry left as its placeholder (no
  // `name`, the obvious repair, and what this suite asserted for one day). The
  // editor REFUSES the import:
  //
  //     ERROR: Unable to import skeleton.
  //     Cause: [error] Error reading attachment: mike/patch (nSX)
  //     Cause: [error] Multiple attachments have the same name:
  //     patch
  //     patch
  //
  // ⇒ **The editor has no representation for a placeholder the default skin and
  // a named skin both fill.** In one slot, a default-skin attachment name and a
  // named skin's placeholder name are the same namespace. So this is a refusal
  // and not a scheme — #543's shape: refuse by name and say what to do.
  //
  // ⚠️ The other half of trip 8 was a positive control: two NAMED skins filling
  // one placeholder, the default skin holding `block` only, imported and
  // exported at **0.0000 mean MAE** — then with #552's composed names on them.
  // Issue #796 retired the composition (the editor imports that shape without
  // names — it is the shape it exports), and `PS176` is the remedy building
  // green as the spec states it.
  const threeSkinDirs = (defaultSkinFills: boolean): ProbeDirs => {
    const shared = { marker: { marker: { image: 'art_a.png' } } };
    const dirs = writeProbeRig({
      skins: {
        // The contested entry sits in `default` or in a named `base`, which is
        // the difference the refusal is about and the only difference between
        // these two rigs.
        default: defaultSkinFills ? { ...PROBE_BLOCK_ONLY_SKIN, ...shared } : { ...PROBE_BLOCK_ONLY_SKIN },
        ...(defaultSkinFills ? {} : { base: shared }),
        zulu: { marker: { marker: { image: 'art_b.png' } } },
        mike: { marker: { marker: { image: 'art_c.png' } } },
      },
    });
    for (const [rel, size] of [
      ['art_a.png', [14, 9]],
      ['art_b.png', [22, 11]],
      ['art_c.png', [18, 18]],
    ] as Array<[string, [number, number]]>) {
      writeProbePng(join(dirs.dir, rel), size[0], size[1], [200, 90, 60, 255]);
    }
    return dirs;
  };
  interface SkinTexts {
    skins: EmittedSkin[];
    atlasRegions: string[];
    gate: ReturnType<typeof validate> | null;
    refused: string | null;
  }
  const buildSkinTexts = (dirs: ProbeDirs): SkinTexts => {
    const motionPath = join(dirs.dir, 'probe.motion.json');
    writeFileSync(motionPath, `${JSON.stringify(STATIC_MOTION, null, 2)}\n`);
    const opts: Options = { rigPath: dirs.rigPath, motionPath, outDir: dirs.outDir, imagesDir: dirs.dir };
    try {
      const built = compile(opts);
      return {
        skins: (JSON.parse(built.skeletonText) as { skins: EmittedSkin[] }).skins,
        atlasRegions: parseAtlasText(built.atlasText).pages.flatMap((page) => page.regions.map((r) => r.name.trim())),
        gate: validate({
          skeletonText: built.skeletonText,
          atlasText: built.atlasText,
          atlasDir: opts.outDir,
          declaredDurations: built.declaredDurations,
          modelText: modelDocument(built.model, built.skeletonText, built.atlasText),
          rig: built.rig,
          profile: 'spine',
        }),
        refused: null,
      };
    } catch (err) {
      return {
        skins: [],
        atlasRegions: [],
        gate: null,
        refused: err instanceof CompileError ? err.message : `NOT a CompileError: ${(err as Error).message}`,
      };
    }
  };
  /** `skin -> the attachment slot "marker" holds for it under placeholder "marker"`. */
  const markerOf = (build: SkinTexts, skin: string): { name?: string; path?: string } | undefined =>
    build.skins.find((s) => s.name === skin)?.attachments.marker?.marker;

  const defaultContests = buildSkinTexts(threeSkinDirs(true));
  const contestProbes: string[] = [];
  if (defaultContests.refused === null) {
    contestProbes.push(
      'a rig whose default skin shares placeholder "marker" with two named skins COMPILED, emitting ' +
        `[${defaultContests.skins
          .map((s) => `${s.name}:${JSON.stringify(markerOf(defaultContests, s.name)?.name ?? null)}`)
          .join(', ')}] — the editor holds neither spelling of that rig`,
    );
  } else {
    // The message is the UI, so every part an author has to act on is required
    // by name: which slot, which placeholder, which skins, both measured
    // outcomes, and the remedy.
    for (const phrase of [
      'slot "marker"',
      'placeholder "marker"',
      'filled by the "default" skin',
      '"zulu", "mike"',
      'Multiple attachments have the same name: marker marker',
      'a name of its own',
      'resolves in no default-skin key',
      'Move the default skin\'s entry for this slot into a named skin',
      '"base"',
    ]) {
      if (!defaultContests.refused.includes(phrase)) {
        contestProbes.push(`the refusal does not say ${JSON.stringify(phrase)}: ${defaultContests.refused}`);
      }
    }
  }
  const contestHeld = contestProbes.length === 0;
  say(
    'PS70_A_PLACEHOLDER_THE_DEFAULT_SKIN_SHARES_WITH_A_NAMED_SKIN_IS_REFUSED_BY_NAME',
    contestHeld,
    probeDetail(
      contestHeld,
      contestProbes,
      `refused with: ${defaultContests.refused ?? '(not refused)'}`,
    ),
    'this is the one shape the Spine editor cannot hold, and it took two round trips to establish because each ' +
      'spelling fails differently: NAME the default skin\'s attachment and the editor re-keys it by that name on ' +
      'export, so the slot\'s setup attachment resolves in no default-skin key and the default skin draws nothing ' +
      '(trip 7, mean MAE 98.52 with the gate green); leave it as the placeholder and the import is refused with ' +
      '`Multiple attachments have the same name: patch patch`, because a default-skin attachment hangs on the slot ' +
      'beside the named skins\' placeholder of that name (trip 8). ⭐ With both spellings measured there is no ' +
      'third to find, which is what makes a refusal the repair rather than a scheme — and the message carries both ' +
      'readings, because an author who has only seen one of them will otherwise go looking for the other',
  );

  return { threeSkinDirs, buildSkinTexts, markerOf };
}
