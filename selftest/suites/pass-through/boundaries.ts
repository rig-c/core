import {
  type PassFrame,
  type PassPair,
  PassThroughError,
  passThroughFileOf,
  passThroughOf,
  readPassPairs,
} from '../../../src/passthrough.ts';
import type { Mesh, Piece, Quad } from '../../../src/render_shared/pose.ts';
import type { AttachmentRest } from '../../../src/render_shared/poser.ts';
import { Plate } from '../../../tools/plate.ts';
import { probeDetail } from '../../support/report.ts';

export function runPassBoundaryControls(say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  const page = new Plate(4, 4);
  page.data.fill(255);
  const pages = new Map([['constructor', page]]);
  const tint: Piece['tint'] = [1, 1, 1, 1];
  const rectangle = (x: number, width: number, height: number): number[] => [x, 0, x, height, x + width, height, x + width, 0];
  const quad = (slot: string, x: number): Quad => ({
    kind: 'region', slot, page: 'constructor', tint, world: rectangle(x, 4, 4), uvs: [0, 1, 0, 0, 1, 0, 1, 1],
  });
  const cloth = quad('__proto__', 0);
  const leg = quad('constructor', -3);
  const pair = { cloth: cloth.slot, leg: leg.slot };
  const sample = (clothPiece: Piece, legPiece: Piece): PassFrame => ({
    index: 0, time: 0, pieces: [legPiece, clothPiece], attachments: [
      { slot: clothPiece.slot, attachment: 'a\0b', vertices: clothPiece.world, color: tint },
      { slot: legPiece.slot, attachment: 'leg', vertices: legPiece.world, color: tint },
    ],
  });
  const frame = sample(cloth, leg);
  const triangles = [0, 1, 2, 2, 3, 0];
  const rest: AttachmentRest[] = frame.attachments.map(({ slot, attachment, vertices }) => ({ slot, attachment, vertices, kind: 'region', triangles }));
  const read = (setup = rest, posed = frame) => passThroughOf([pair], setup, [posed], pages);
  const refuse = (probes: string[], label: string, expected: string, run: () => unknown): void => {
    try {
      run();
      probes.push(`${label} returned a reading; expected ${JSON.stringify(expected)}`);
    } catch (err) {
      if (!(err instanceof PassThroughError) || err.message !== expected) probes.push(`${label}: got ${String(err)}, expected PassThroughError ${JSON.stringify(expected)}`);
    }
  };
  const report = (name: string, probes: string[], detail: string, why: string): void => {
    say(name, probes.length === 0, probeDetail(probes.length === 0, probes, detail), why);
  };
  const clean = read();
  const clothWhere = 'frame 0: cloth slot "__proto__" (attachment "a\0b")';
  const legWhere = 'frame 0: leg slot "constructor" (attachment "leg")';

  {
    const probes: string[] = [];
    if (clean[0].frames[0]?.cells !== 3) probes.push(`the 3-step control returned ${JSON.stringify(clean)}`);
    const other = { ...rest[0], slot: '__proto__\0a', attachment: 'b', vertices: rectangle(0, 8, 8) };
    if (JSON.stringify(read([...rest, other])) !== JSON.stringify(clean)) probes.push('a distinct slot/attachment tuple changed the 3-step reading');
    refuse(probes, 'a duplicate tuple', 'rest[2] repeats ["__proto__","a\\u0000b"]: expected one setup attachment per slot and name',
      () => read([...rest, { ...rest[0], vertices: other.vertices }]));
    const reverse = { cloth: leg.slot, leg: cloth.slot };
    const pathName = { cloth: '../cloth', leg: leg.slot };
    if (JSON.stringify(readPassPairs('__proto__:constructor,constructor:__proto__,../cloth:constructor', [cloth.slot, leg.slot, pathName.cloth])) !==
        JSON.stringify([pair, reverse, pathName])) probes.push('the parser failed to preserve literal names or declared order');
    report('PX15_SETUP_ATTACHMENT_NAMES_ARE_UNAMBIGUOUS_TUPLES', probes,
      'a NUL in each side of two different tuples leaves the 3-step reading intact; an identical tuple is refused; prototype and path-like slot names resolve literally',
      'issue #2006: joining slot and attachment with NUL conflated a distinct setup attachment with the cloth and changed the measured run');
  }

  {
    const probes: string[] = [];
    const mesh: Mesh = { ...cloth, kind: 'mesh', triangles };
    const meshRest: AttachmentRest = { ...rest[0], kind: 'mesh' };
    if (read([meshRest, rest[1]], sample(mesh, leg))[0].frames[0]?.cells !== 3) probes.push('the matching mesh did not produce the 3-step run');
    refuse(probes, 'wrong setup topology',
      `${clothWhere}: setup mesh triangles [0,1,3,1,2,3] must match the drawn mesh triangles [0,1,2,2,3,0]`,
      () => read([{ ...meshRest, triangles: [0, 1, 3, 1, 2, 3] }, rest[1]], sample(mesh, leg)));
    const clipped = (piece: Quad): Mesh => {
      const corners = (xy: ArrayLike<number>): number[] => triangles.flatMap((i) => [xy[i * 2], xy[i * 2 + 1]]);
      return { ...piece, kind: 'mesh', triangles, source: { world: corners(piece.world), uvs: corners(piece.uvs) } };
    };
    refuse(probes, 'clipped cloth with matching vertex buffer',
      'frame 0: a clip cuts cloth slot "__proto__" (attachment "a\0b"), so its drawn outline is no longer its attachment\'s and its rows cannot be read in its setup pose',
      () => read(rest, sample(clipped(cloth), leg)));
    refuse(probes, 'clipped leg with matching vertex buffer',
      'frame 0: a clip cuts leg slot "constructor" (attachment "leg"), so its drawing\'s texel cannot be read off its setup pose',
      () => read(rest, sample(cloth, clipped(leg))));
    report('PX16_PASS_THROUGH_REQUIRES_WHOLE_MATCHING_ATTACHMENT_GEOMETRY', probes,
      'the whole mesh reads 3 steps; different topology and a clip marker on either side are refused even when the vertex buffer matches',
      'issue #2006: equal vertices alone let the reader use a different setup topology or treat a clipped piece as whole');
  }

  {
    const probes: string[] = [];
    const sparse = [...cloth.world];
    delete sparse[0];
    refuse(probes, 'sparse setup coordinates', `${clothWhere} setup vertices[0] is undefined: expected a finite coordinate`,
      () => read([{ ...rest[0], vertices: sparse }, rest[1]]));
    const floatOverflow = Array.from(new Float32Array([1e40, ...cloth.world.slice(1)]));
    refuse(probes, 'Float32 overflow', `${clothWhere} setup vertices[0] is Infinity: expected a finite coordinate`,
      () => read([{ ...rest[0], vertices: floatOverflow }, rest[1]]));
    refuse(probes, 'NaN alpha', `${clothWhere} tint alpha is NaN: expected a finite value in [0, 1]`,
      () => read(rest, sample({ ...cloth, tint: [1, 1, 1, NaN] }, leg)));
    refuse(probes, 'out-of-range triangle', `${clothWhere} triangles[5] is 4: expected a vertex index in [0, 4)`,
      () => read([{ ...rest[0], kind: 'mesh' }, rest[1]], sample({ ...cloth, kind: 'mesh', triangles: [0, 1, 2, 2, 3, 4] }, leg)));
    report('PX17_MALFORMED_PASS_THROUGH_GEOMETRY_NAMES_THE_FIELD', probes,
      'a sparse setup coordinate, Float32 overflow, NaN alpha and an invalid triangle index each name the offending field',
      'issue #2006: non-finite or missing geometry was confused with a painted outline or a real attachment with zero area');
  }

  {
    const probes: string[] = [];
    refuse(probes, 'overflowed texel', `${legWhere} has texel size Infinity: expected a finite positive size`,
      () => read([rest[0], { ...rest[1], vertices: rectangle(0, 1e200, 1e200) }]));
    const wideUvs = [0, 1e80, 0, 0, 1e80, 0, 1e80, 1e80];
    refuse(probes, 'underflowed texel', `${legWhere} has texel size 0: expected a finite positive size`,
      () => read([rest[0], { ...rest[1], vertices: rectangle(0, 1e-162, 5e-162) }], sample(cloth, { ...leg, uvs: wideUvs })));
    const outlier: Mesh = { ...cloth, kind: 'mesh', world: [...cloth.world, 1e100, 1], uvs: [...Array.from(cloth.uvs), 1, 1], triangles };
    refuse(probes, 'unrepresentable grid',
      `${clothWhere} setup grid 1e+100 × 6 at cell 1: expected finite bounds with positive spans and a positive safe cell count`,
      () => read([{ ...rest[0], kind: 'mesh', vertices: outlier.world }, rest[1]], sample(outlier, leg)));
    // Keep the old reader bounded too: a transparent leg breaks at its first sample even with an invalid run limit.
    const wideLeg = { ...leg, world: rectangle(-3, 1e160, 4), tint: [1, 1, 1, 0] as Piece['tint'] };
    refuse(probes, 'unrepresentable run limit',
      `${legWhere} has run limit Infinity at stride 1: expected a safe integer step count`,
      () => read(rest, sample(cloth, wideLeg)));
    report('PX18_UNREPRESENTABLE_PASS_THROUGH_GRIDS_STEPS_AND_RUNS_ARE_REFUSED', probes,
      'overflowed and underflowed texels, an unrepresentable setup grid and a non-finite run bound are refused before the invalid measurement',
      'issue #2006: an invalid texel could disappear into the larger step, an impossible grid threw RangeError, and a run counter could lose its bound');
  }

  {
    const probes: string[] = [];
    if (passThroughOf([], rest, [frame], pages).length !== 0 || passThroughOf([pair], rest, [], pages)[0].deepest !== null) {
      probes.push('empty requests lost their valid empty reading');
    }
    refuse(probes, 'sparse pair list', 'pair[0] is missing: expected a cloth and leg slot',
      () => passThroughOf(new Array<PassPair>(1), rest, [frame], pages));
    refuse(probes, 'NaN frame time', 'frame 0 time NaN: expected finite seconds', () => read(rest, { ...frame, time: NaN }));
    refuse(probes, 'negative frame index', 'frames[0] index -1: expected a nonnegative safe integer', () => read(rest, { ...frame, index: -1 }));
    for (const fps of [NaN, Infinity, -1, 0]) {
      refuse(probes, `invalid fps ${fps}`, `pass-through report fps ${fps}: expected a finite positive rate with a finite frame interval`,
        () => passThroughFileOf(null, fps, undefined, clean));
    }
    report('PX19_PASS_THROUGH_REJECTS_MISSING_PAIRS_AND_INVALID_OUTPUT_NUMBERS', probes,
      'sparse pair arrays, a non-finite time, a negative index and four invalid rates are refused; empty pair and frame requests keep their empty readings',
      'issue #2006: sparse inputs and non-finite report numbers escaped into JSON as null, and invalid frame indices and rates escaped as numbers');
  }
}
