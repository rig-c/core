import { SERIES_PACK_SIZES, writeSeriesPack } from '../../support/atlas-fixture-probes.ts';
import { reportCase, probeDetail } from '../../support/report.ts';
import { buildSeriesProbe, writeSeriesProbe, seriesFrame } from '../../support/series-probe.ts';
import { Skeleton, SkeletonJson, AtlasAttachmentLoader, TextureAtlas, RegionAttachment, type TextureAtlasRegion } from '@esotericsoftware/spine-core';

export function checkFrameSizes(): number {
  let bad = 0;
  // --- RF80–RF83: a series whose frames differ in size, under --atlas-in (issue #795)
  //
  // The runtime draws every frame into the attachment's one size
  // (`RegionAttachment.computeUVs` scales each region by `width /
  // region.originalWidth`), so a stated size is the quad and no frame is
  // compared with it. RF80 and RF83 are red on the branch point, which refused
  // the stated size as "a packed frame's rectangle is fixed"; RF81 and RF82 are
  // the two halves of the omitted-size rule this landing keeps.
  {
    const sizes = SERIES_PACK_SIZES;
    const stated = sizes[0];
    const seq = { count: sizes.length, start: 1, digits: 4 };
    const packed = (attachment: Record<string, unknown>, frameSizes: readonly number[]): ReturnType<typeof buildSeriesProbe> => {
      const probe = writeSeriesProbe({ sequence: seq, ...attachment }, [{ t: 0, mode: 'loop', delay: 0.1 }], frameSizes.length);
      return buildSeriesProbe(probe, writeSeriesPack(probe.dirs.dir, frameSizes));
    };
    type SkinEntry = { width?: number; height?: number };
    const entryOf = (result: ReturnType<typeof buildSeriesProbe>): SkinEntry | null =>
      result.built === null
        ? null
        : (JSON.parse(result.built.skeletonText) as { skins: Array<{ attachments: Record<string, Record<string, SkinEntry>> }> }).skins[0].attachments.glint.glint;
    const gatedGreen = (result: ReturnType<typeof buildSeriesProbe>): string[] => [
      ...(result.message === null ? [] : [`refused: ${result.message}`]),
      ...(result.report === null || result.report.failures.length === 0
        ? []
        : [`the gate failed: ${result.report.failures.map((f) => `${f.assertion}: ${f.detail}`).join('; ')}`]),
      ...(result.report === null || result.report.passed.includes('A46_SEQUENCE_ATTACHMENTS_SHOW_THE_FRAME_THE_FILE_STATES')
        ? []
        : ['A46 did not pass']),
      ...(result.report === null || Number(result.report.stats.sequenceSamples ?? 0) > 0 ? [] : ['A46 posed no sample']),
    ];
    const sizeProbes = (entry: SkinEntry | null, want: number): string[] =>
      entry === null
        ? []
        : (['width', 'height'] as const).flatMap((field) =>
            entry[field] === want ? [] : [`the emitted ${field} is ${String(entry[field])}, and ${want} was wanted`],
          );

    // RF80 — the stated size is emitted, and the runtime draws every frame into it from its own region.
    const region = packed({ width: stated, height: stated }, sizes);
    const runtimeProbes: string[] = [];
    let quads = '';
    if (region.built !== null) {
      const data = new SkeletonJson(new AtlasAttachmentLoader(new TextureAtlas(region.built.atlasText))).readSkeletonData(region.built.skeletonText);
      const shown = new Skeleton(data).findSlot('glint')?.appliedPose.attachment;
      if (!(shown instanceof RegionAttachment)) {
        runtimeProbes.push('the runtime loaded no region attachment on "glint"');
      } else {
        const uvSets = new Set<string>();
        shown.sequence.regions.forEach((loaded, i) => {
          const atlasRegion = loaded as TextureAtlasRegion | null;
          const offsets = shown.sequence.offsets?.[i] ?? [];
          const xs = offsets.filter((_, k) => k % 2 === 0);
          const ys = offsets.filter((_, k) => k % 2 === 1);
          const extent = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
          uvSets.add(Array.from(shown.sequence.uvs?.[i] ?? []).join(','));
          if (atlasRegion?.name !== seriesFrame(i)) runtimeProbes.push(`frame ${i} resolved to ${String(atlasRegion?.name)}, not ${seriesFrame(i)}`);
          if (atlasRegion?.originalWidth !== sizes[i]) runtimeProbes.push(`frame ${i}'s region is ${String(atlasRegion?.originalWidth)} wide, not the pack's ${sizes[i]}`);
          if (JSON.stringify(extent) !== JSON.stringify([-stated / 2, stated / 2, -stated / 2, stated / 2])) {
            runtimeProbes.push(`frame ${i}'s quad spans ${extent.join(', ')}, not the attachment's ${stated}x${stated} about its origin`);
          }
        });
        if (uvSets.size !== sizes.length) runtimeProbes.push(`${uvSets.size} distinct UV set(s) over ${sizes.length} frames — some frame samples another's region`);
        quads = `every frame's quad is ±${stated / 2} and its UVs its own region's (${uvSets.size} distinct)`;
      }
    }
    const regionProbes = [...gatedGreen(region), ...sizeProbes(entryOf(region), stated), ...runtimeProbes];
    bad += reportCase(
      'RF80_A_SERIES_OF_UNEQUAL_FRAMES_AT_A_STATED_SIZE_BUILDS_UNDER_ATLAS_IN_AND_THE_RUNTIME_DRAWS_EVERY_FRAME_INTO_IT',
      regionProbes.length === 0,
      probeDetail(
        regionProbes.length === 0,
        regionProbes,
        `frames of ${sizes.join(', ')} under a stated ${stated}x${stated}: emitted at ${stated}x${stated}, gated green with ` +
          `A46 over ${String(region.report?.stats.sequenceSamples)} sample(s), and ${quads}`,
      ),
      'the size a spec states is the quad, and the frames are what is drawn into it — the editor writes the setup ' +
        'frame\'s size for a series that mixes image sizes, and refusing that refused its own exports. The runtime ' +
        'half is read through spine-core rather than assumed, so a quad that did change per frame would say so here',
    );

    // RF81 — the same frames with no size stated are still refused: they state several numbers.
    const omitted = packed({}, sizes);
    const wantOmitted = `measure ${sizes.join(', ')} in width`;
    const omittedHeld = omitted.message !== null && omitted.message.includes(wantOmitted) && omitted.message.includes('State "width" — the frames do not agree on one');
    bad += reportCase(
      'RF81_A_SERIES_OF_UNEQUAL_FRAMES_WITH_NO_SIZE_STATED_IS_STILL_REFUSED_BY_ITS_SIZES',
      omittedHeld,
      omitted.message === null ? `it compiled, at ${JSON.stringify(entryOf(omitted))} — a size the spec never stated` : omitted.message,
      'frames of different sizes state several numbers and the spec states none, so picking one would be the ' +
        'compiler choosing a value. This is the half of the old rule that was right, kept by name',
    );

    // RF82 — equal frames with no size stated still derive it.
    const equalSizes = sizes.map(() => stated);
    const equal = packed({}, equalSizes);
    const equalProbes = [...gatedGreen(equal), ...sizeProbes(entryOf(equal), stated)];
    bad += reportCase(
      'RF82_A_SERIES_OF_EQUAL_FRAMES_WITH_NO_SIZE_STATED_TAKES_THE_ONE_SIZE_THEY_STATE',
      equalProbes.length === 0,
      probeDetail(equalProbes.length === 0, equalProbes, `${equalSizes.length} frames of ${stated} emit ${JSON.stringify(entryOf(equal))}, gated green`),
      'the positive control for the omitted-size rule: when every frame measures the same that one number is the ' +
        'frames\' own statement, so the compiler reads it rather than choosing it',
    );

    // RF83 — the mesh route takes the same rule: its size comes from the same function.
    const half = stated / 2;
    const mesh = packed(
      {
        type: 'mesh',
        width: stated,
        height: stated,
        uvs: [0, 0, 1, 0, 1, 1, 0, 1],
        triangles: [0, 1, 2, 0, 2, 3],
        vertices: [-half, half, half, half, half, -half, -half, -half],
      },
      sizes,
    );
    const meshProbes = [...gatedGreen(mesh), ...sizeProbes(entryOf(mesh), stated)];
    bad += reportCase(
      'RF83_A_MESH_SERIES_OF_UNEQUAL_FRAMES_AT_A_STATED_SIZE_BUILDS_UNDER_ATLAS_IN',
      meshProbes.length === 0,
      probeDetail(meshProbes.length === 0, meshProbes, `a mesh over frames of ${sizes.join(', ')} emits ${JSON.stringify(entryOf(mesh))}, gated green`),
      'a mesh maps each frame by its uvs (`MeshAttachment.computeUVs`), so its stated size is the image size it ' +
        'declares, not a claim about any frame — the branch point refused it through the same comparison',
    );
  }

  return bad;
}
