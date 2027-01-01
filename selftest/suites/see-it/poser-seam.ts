import { writeProbeRig } from '../../support/probe-rig.ts';
import { probeDetail } from '../../support/report.ts';
import { ROOT } from '../../support/root.ts';
import { runCli } from '../../support/run-cli.ts';
import { trackedFiles } from '../../support/tracked-paths.ts';
import {
  PROTOCOL_FPS,
  loadPosable,
  framingViewport,
  unionBounds,
  spinePoser,
  type Poser,
  type Posed,
  sampleAll,
  type Frame,
  renderFrame,
  BACKGROUND,
  geometryText,
  geometryFileOf,
} from '../../../src/render.ts';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * The functions on the generic side of `src/render.ts`'s posing seam (issue
 * #965): everything that samples, frames or exports a pose through `Poser`.
 */
const SEAM_GENERIC = ['sampleAnimation', 'sampleSetupPose', 'sampleAll', 'framingViewport', 'geometryFileOf', 'nonFinitePoseOf', 'drawResolver', 'frameOf'] as const;

/**
 * Which of `SEAM_GENERIC` names an identifier render.ts imports from
 * spine-core (read off `importing`, `src/render.ts`), read off `text` — since
 * issue #1052 the shared renderer, including the implementations behind
 * its facade. A missing or ambiguous body must not empty the scan.
 */
function seamLeaks(importing: string, text: string): { names: string[]; faults: string[] } {
  // Match the local binding, including aliases from a second named import.
  const blocks = importing.matchAll(/\bimport\s+(?:type\s*)?\{([^}]*)\}\s*from\s*['"]@esotericsoftware\/spine-core['"]/g);
  const names = [...blocks].flatMap((block) => block[1].split(','))
    .map((entry) => entry.trim().replace(/^type\s+/, '').split(/\s+as\s+/).at(-1)!)
    .filter((name) => /^\w+$/.test(name));
  const faults: string[] = [];
  for (const fn of SEAM_GENERIC) {
    const matches = [...text.matchAll(new RegExp(`^(?:export )?function ${fn}\\(`, 'gm'))];
    if (matches.length !== 1) {
      faults.push(`shared renderer declares ${matches.length} functions named ${fn}, expected one`);
      continue;
    }
    const at = matches[0].index;
    const end = text.indexOf('\n}\n', at);
    const body = text.slice(at, end < 0 ? text.length : end).split('\n').filter((line) => !/^\s*(\/\/|\*|\/\*\*)/.test(line)).join('\n');
    const hit = names.filter((name) => new RegExp(`\\b${name}\\b`).test(body));
    if (hit.length > 0) faults.push(`${fn} names ${hit.join(', ')} from spine-core`);
  }
  return { names, faults };
}

export function runSeamCases(say: (name: string, ok: boolean, detail: string, why: string) => void, dirs: ReturnType<typeof writeProbeRig>, build: ReturnType<typeof runCli>): void {
  // --- R16–R17: the posing seam (issue #965, step 3a of #380) ---------------
  //
  // Every sampler poses through `Poser`, so the core-backed poser of #968 can
  // be handed to them as a second implementation. R16 holds that the samplers
  // draw what the poser hands them and nothing else — a relay changes no byte,
  // a poser that moves its pieces moves exactly those — and R17 that the
  // samplers' own bodies name nothing from spine-core, which is what "behind
  // one interface" means in text.
  const seamProbes: string[] = [];
  let seamDetail = 'the probe rig did not build';
  if (build.status !== 0) seamProbes.push(`the probe rig did not build (exit ${String(build.status)}), so no poser was measured`);
  else {
    const seamPosable = loadPosable(join(dirs.outDir, 'skeleton.json'), join(dirs.outDir, 'skeleton.atlas'), dirs.outDir);
    const spine = spinePoser(seamPosable.data);
    const relay: Poser = { ...spine };
    const shift = (posed: Posed): Posed => ({
      ...posed,
      pieces: (draw) => posed.pieces(draw).map((piece) => ({ ...piece, world: piece.world.map((v, i) => (i % 2 === 0 ? v + 1 : v)) })),
    });
    const shifted: Poser = {
      ...spine,
      setup: (skin) => shift(spine.setup(skin)),
      animation: (name, skin, fps, count, visit) => spine.animation(name, skin, fps, count, (i, posed) => visit(i, shift(posed))),
    };
    const plainBox = framingViewport(seamPosable.data, 256);
    if (plainBox === null) seamProbes.push('the probe rig framed to nothing');
    else {
      const sampling = { bones: true, geometry: true };
      const plain = sampleAll(seamPosable.data, PROTOCOL_FPS, sampling);
      const relayed = sampleAll(relay, PROTOCOL_FPS, sampling);
      const moved = sampleAll(shifted, PROTOCOL_FPS, sampling);
      const pngs = (sets: Map<string, Frame[]>): Buffer[] =>
        [...sets.values()].flat().map((frame) => Buffer.from(renderFrame(frame, seamPosable.pages, plainBox, BACKGROUND).data));
      const [plainPngs, relayPngs, movedPngs] = [pngs(plain), pngs(relayed), pngs(moved)];
      const geometryOf = (source: Poser | typeof seamPosable.data, sets: Map<string, Frame[]>): string =>
        [...sets].map(([name, frames]) => geometryText(geometryFileOf(source, name, PROTOCOL_FPS, frames, plainBox, undefined))).join('');
      if (JSON.stringify(framingViewport(relay, 256)) !== JSON.stringify(plainBox)) seamProbes.push('a relaying poser framed to a different box');
      if (plainPngs.length === 0) seamProbes.push('the probe rig sampled no frame');
      if (relayPngs.length !== plainPngs.length || relayPngs.some((b, i) => !b.equals(plainPngs[i]))) seamProbes.push('a relaying poser drew a frame that differs from the spine-core path');
      if (geometryOf(relay, relayed) !== geometryOf(seamPosable.data, plain)) seamProbes.push('a relaying poser wrote a geometry file that differs from the spine-core path');
      const movedFrames = movedPngs.filter((b, i) => !b.equals(plainPngs[i])).length;
      if (movedFrames !== plainPngs.length) seamProbes.push(`a poser moving every piece one world unit right changed ${movedFrames} of ${plainPngs.length} frame(s)`);
      const plainUnion = unionBounds(plain.values());
      const movedUnion = unionBounds(moved.values());
      if (movedUnion.minX !== plainUnion.minX + 1 || movedUnion.maxX !== plainUnion.maxX + 1 || movedUnion.minY !== plainUnion.minY || movedUnion.maxY !== plainUnion.maxY) {
        seamProbes.push(`the moved poser's pieces span ${JSON.stringify(movedUnion)} against ${JSON.stringify(plainUnion)}; x should move by exactly one and y not at all`);
      }
      if (geometryOf(shifted, moved) !== geometryOf(seamPosable.data, plain)) seamProbes.push('moving the pieces moved the geometry file too, which reads attachments, not pieces');
      seamDetail =
        `${plainPngs.length} frame(s) of the probe rig: a poser relaying spine-core's draws every frame, the framing box and the ` +
        `geometry file byte-identical to the SkeletonData path; one moving every piece one world unit right changes ` +
        `${movedFrames} of ${plainPngs.length} frame(s) and moves the pieces' box by exactly (1, 0) while the geometry file, ` +
        'read off the attachments, stays byte-identical';
    }
  }
  const seamHeld = seamProbes.length === 0;
  say(
    'R16_THE_SAMPLERS_DRAW_WHAT_THE_POSER_HANDS_THEM_AND_NOTHING_ELSE',
    seamHeld,
    probeDetail(seamHeld, seamProbes, seamDetail),
    'issue #965: step 3 of #380 swaps the runtime behind render.ts, and the swap is only a second implementation of ' +
      'one interface if every sampler reads the pose through it. A relay changing no byte is the half that shows the ' +
      'seam costs nothing; a planted poser changing exactly its own pieces is the half that shows the samplers ' +
      'cannot be reading around it',
  );

  const renderText = readFileSync(join(ROOT, 'src', 'render.ts'), 'utf8');
  const sharedText = trackedFiles(ROOT)
    .filter((file) => file === 'src/render_shared.ts' || (file.startsWith('src/render_shared/') && file.endsWith('.ts')))
    .map((file) => readFileSync(join(ROOT, file), 'utf8')).join('\n');
  const cleanScan = seamLeaks(renderText, sharedText);
  const plantedScan = seamLeaks(
    renderText,
    sharedText.replace(/(export function sampleAnimation\([^)]*\)[^{]*\{\n)/, '$1  new Skeleton(poserOf(source) as unknown as SkeletonData);\n'),
  );
  const aliasScan = seamLeaks(
    renderText + '\nimport { Skeleton as RuntimeSkeleton } from "@esotericsoftware/spine-core";',
    sharedText.replace(/(export function sampleAnimation\([^)]*\)[^{]*\{\n)/, '$1  new RuntimeSkeleton();\n'),
  );
  const leakProbes = [
    ...(aliasScan.faults.some((f) => f.includes('sampleAnimation') && f.includes('RuntimeSkeleton'))
      ? []
      : ['a second import aliased to RuntimeSkeleton escaped the sampler scan']),
    ...cleanScan.faults,
    ...(cleanScan.names.length > 0 ? [] : ['no spine-core name was read off render.ts\'s import, so the scan looked for nothing']),
    ...(plantedScan.faults.some((f) => f.includes('sampleAnimation') && f.includes('Skeleton'))
      ? []
      : [`a \`new Skeleton(...)\` planted in sampleAnimation's body was read as ${JSON.stringify(plantedScan.faults)}`]),
  ];
  const leakHeld = leakProbes.length === 0;
  say(
    'R17_THE_SAMPLERS_BODIES_NAME_NOTHING_FROM_SPINE_CORE',
    leakHeld,
    probeDetail(
      leakHeld,
      leakProbes,
      `${SEAM_GENERIC.length} function(s) on the generic side of the seam (${SEAM_GENERIC.join(', ')}) name none of the ` +
        `${cleanScan.names.length} identifier(s) render.ts imports from spine-core; a \`new Skeleton(...)\` planted in ` +
        `sampleAnimation's body is named as ${JSON.stringify(plantedScan.faults[0] ?? '')}`,
    ),
    'issue #965: the seam is only a seam while the samplers cannot reach past it. A spine-core call added to a ' +
      'sampler would work, render the same bytes, and leave #968 a rewrite instead of a second implementation — ' +
      'silent in every other control, so it is named here',
  );
}
