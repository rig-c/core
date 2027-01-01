import { GeometryError, geometryFileOf, geometryText, projector, regionTrim, sampleAnimation, unionBounds, viewportFor, type AttachmentPose, type Frame, type PoseSource, type Quad } from '../../../src/render_shared.ts';
import { Plate } from '../../../tools/plate.ts';
import { probeDetail } from '../../support/report.ts';

export function geometryBoundaries(source: PoseSource, name: string, say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  const probes: string[] = [];
  const viewport = viewportFor(0, 0, 2, 1, 8);
  const frames = sampleAnimation(source, name, 4, { bones: true, geometry: true });
  const make = (rows: Frame[]) => geometryFileOf(source, name, 4, rows, viewport, undefined);
  const file = make(frames);
  const first = frames[0];
  let refusals = 0;
  const refuses = (run: () => unknown, expected: string, kind: new (message?: string) => Error = GeometryError): void => {
    try {
      run();
      probes.push(`accepted input needing ${expected}`);
    } catch (error) {
      if (error instanceof kind && error.message === expected) refusals++;
      else probes.push(`got ${String(error)}, expected ${expected}`);
    }
  };
  refuses(() => sampleAnimation(source, name, Number.MIN_VALUE), `animation "${name}" fps is 5e-324, expected a finite frame interval`, Error);
  refuses(() => geometryText({ ...file, fps: NaN }), 'geometry fps is NaN, expected a finite positive rate with a finite frame interval');
  refuses(() => geometryText({ ...file, viewport: { ...file.viewport, scale: Infinity } }), 'viewport scale is Infinity, expected a finite positive number');
  refuses(() => make(new Array<Frame>(1)), 'geometry frames[0] is undefined, expected a sampled frame');
  refuses(() => make([{ ...first, time: -Infinity }]), 'geometry frame 0 time is -Infinity, expected finite seconds');
  refuses(() => make([{ ...first, index: -1 }]), 'geometry frames[0].index is -1, expected a non-negative safe integer');
  refuses(() => make([{ ...first, attachments: [{ slot: 'panel', attachment: 'ink', vertices: [1, 2, 3], color: [1, 1, 1, 1] }] }]),
    'frame 0: slot "panel" attachment "ink" has 3 coordinates, expected x,y pairs');
  refuses(() => projector(viewport)(Number.MAX_VALUE, 0), `world point (${Number.MAX_VALUE}, 0) projects to (Infinity, 4), expected finite pixel coordinates`, Error);
  const page = new Plate(1, 1);
  const quad: Quad = { slot: 'panel', kind: 'region', page: 'ink', tint: [1, 1, 1, 1], world: [1], uvs: new Array<number>(8).fill(0) };
  refuses(() => unionBounds([[{ ...first, pieces: [quad] }]]), 'slot "panel" has 1 world coordinates, expected x,y pairs', Error);
  refuses(() => regionTrim(page, { ...quad, uvs: [0, 0] }, new Map()), 'slot "panel" has 2 UV values, expected four pairs', Error);
  refuses(() => regionTrim(page, { ...quad, uvs: [Infinity, 0, 0, 0, 0, 1, 1, 1] }, new Map()), 'slot "panel" uvs[0] is Infinity, expected a finite coordinate', Error);
  if (regionTrim(page, quad, new Map()) !== null) probes.push('a degenerate region produced a trim');
  if (JSON.parse(geometryText(file)).frames.length !== frames.length) probes.push('the clean frame count changed');
  const ok = probes.length === 0;
  say('GY1984_GEOMETRY_AND_PROJECTION_BOUNDARIES', ok, probeDetail(ok, probes, `${refusals} exact refusals, ${frames.length} clean frames and a degenerate region`),
    'An invalid sampling clock or projection can lose a coordinate before a pixel is drawn. JSON silently writes non-finite numbers as null.');

  const colorProbeStart = probes.length;
  const earlierRefusals = refusals;
  const firstAttachment = first.attachments?.[0];
  if (firstAttachment === undefined) probes.push('the fixture frame has no attachment whose color can be planted');
  else {
    const where = `animation ${JSON.stringify(name)} frame 0 at 4 fps (t=0.0000s): slot ${JSON.stringify(firstAttachment.slot)} attachment ${JSON.stringify(firstAttachment.attachment)}`;
    refuses(() => make([{ ...first, attachments: [{ ...firstAttachment, color: [1, Infinity, 1, 1] }] }]),
      `${where} color[1] is Infinity, expected a finite RGBA channel`);
  }
  const attachment: AttachmentPose = { slot: '__proto__', attachment: 'constructor', vertices: [1, 2], color: [1, 1, 1, 1] };
  const setupWith = (color: AttachmentPose['color']) => ({ ...file, setup: { ...file.setup, attachments: [{ ...attachment, color }] } });
  const setupWhere = 'the setup pose: slot "__proto__" attachment "constructor"';
  refuses(() => geometryText(setupWith([NaN, 1, 1, 1])), `${setupWhere} color[0] is NaN, expected a finite RGBA channel`);
  refuses(() => geometryText(setupWith(new Array<number>(4) as AttachmentPose['color'])), `${setupWhere} color[0] is undefined, expected a finite RGBA channel`);
  refuses(() => geometryText(setupWith([] as unknown as AttachmentPose['color'])), `${setupWhere} has 0 color channels, expected four RGBA channels`);
  const text = geometryText(setupWith([0, 0.5, 0.25, 1]));
  if (!text.includes('"color":[0,0.5,0.25,1]')) probes.push('the finite straight RGBA tint did not round-trip');
  const colorProbes = probes.slice(colorProbeStart);
  const colorOk = colorProbes.length === 0;
  say('GY2013_GEOMETRY_COLOR_CHANNELS_ARE_FINITE', colorOk, probeDetail(colorOk, colorProbes, `${refusals - earlierRefusals} exact refusals and a straight RGBA tint preserved`),
    'JSON silently replaces non-finite or sparse attachment color channels with null.');
}
