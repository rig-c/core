import { foldExtent, foldsOf, type FoldFrame, type FoldRest } from '../../../src/folds.ts';

/** The setup apex is above the x axis. Mirroring it alone turns triangle 0 over. */
const posed = [0, 0, 1, 0, 0, -1];
const rest: FoldRest = {
  slot: '__proto__',
  attachment: 'constructor',
  kind: 'mesh',
  vertices: [0, 0, 1, 0, 0, 1],
  triangles: [0, 1, 2],
  uvs: [0, 0, 1, 0, 0, 1],
};

function frame(slot: string, attachment: string, vertices: readonly number[]): FoldFrame {
  return { index: 1, time: 1 / 12, attachments: [{ slot, attachment, vertices }] };
}

export function runBoundaryControls(say: (name: string, ok: boolean, detail: string, why: string) => void): void {
  {
    const unseen = { ...rest, slot: 'a', attachment: 'b\u0000c' };
    const seen = { ...rest, slot: 'a\u0000b', attachment: 'c' };
    const meshes = foldsOf([rest, unseen, seen], [frame(seen.slot, seen.attachment, posed), frame(rest.slot, rest.attachment, posed)]);
    const actual = JSON.stringify(meshes.map(({ slot, attachment, folded }) => [slot, attachment, folded]));
    const expected = JSON.stringify([[rest.slot, rest.attachment, [0]], [seen.slot, seen.attachment, [0]]]);
    say(
      'FO19_FOLD_READING_MATCHES_THE_SLOT_AND_ATTACHMENT_SEPARATELY',
      actual === expected,
      `read ${actual}; required ${expected} in setup table order`,
      'both components can contain a NUL or be an object prototype name, and an unshown mesh must stay out of the report',
    );
  }
  {
    const read = (mesh: FoldRest = rest, vertices: readonly number[] = posed) => foldsOf([mesh], [frame(mesh.slot, mesh.attachment, vertices)]);
    const sparse = rest.vertices.slice();
    delete sparse[4];
    const sparseTriangles = rest.triangles.slice();
    delete sparseTriangles[1];
    const wide = [0, 0, 1.25e154, 0, 0, 1.25e154];
    const probes: Array<[string, () => unknown]> = [
      ['posed world coordinate[5] is NaN', () => read(rest, [0, 0, 1, 0, 0, NaN])],
      ['setup world coordinate[2] is Infinity', () => read({ ...rest, vertices: [0, 0, Math.fround(3.5e38), 0, 0, 1] })],
      ['setup world coordinate[4] is undefined', () => read({ ...rest, vertices: sparse })],
      ['setup world has 5 coordinates', () => read({ ...rest, vertices: [0, 0, 1, 0, 0] }, [0, 0, 1, 0, 0])],
      ['setup UV coordinate[5] is NaN', () => read({ ...rest, uvs: [0, 0, 1, 0, 0, NaN] })],
      ['triangles has 4 indices', () => read({ ...rest, triangles: [0, 1, 2, 0] })],
      ['triangles[1] is undefined', () => read({ ...rest, triangles: sparseTriangles })],
      ['triangles[1] is -1', () => read({ ...rest, triangles: [0, -1, 2] })],
      ['setup world triangle 0 has doubled signed area Infinity', () => read({ ...rest, vertices: [0, 0, 1e160, 0, 0, 1e160] })],
      ['setup triangle 2 makes the unsigned area sum Infinity', () => read({ ...rest, vertices: wide, triangles: [0, 1, 2, 0, 1, 2, 0, 1, 2] })],
      ['folded triangle index is 8', () => foldExtent(rest, posed, [8], 0.5)],
    ];
    const faults: string[] = [];
    for (const [detail, probe] of probes) {
      const expected = `FOLDS_GEOMETRY_INVALID: slot "__proto__" mesh "constructor": ${detail};`;
      try {
        probe();
        faults.push(`${detail} returned a reading`);
      } catch (error) {
        if (!(error instanceof Error) || !error.message.startsWith(expected)) faults.push(`${detail} threw ${String(error)}`);
      }
    }
    say(
      'FO20_INVALID_FOLD_GEOMETRY_REFUSES_BY_FIELD_BEFORE_REPORTING',
      faults.length === 0,
      faults.length === 0 ? `${probes.length} invalid geometries refused with their mesh, field and value` : faults.join('; '),
      'an invalid coordinate can look like a negative orientation and put nulls in a world box, and an incomplete triplet can silently lose a triangle',
    );
  }
  {
    // The length fits in a double while its square exceeds Number.MAX_VALUE.
    const width = 1e155;
    const height = 1e146;
    const mesh = { ...rest, vertices: [0, 0, width, 0, 0, height] };
    const [reading] = foldsOf([mesh], [frame(rest.slot, rest.attachment, [0, 0, width, 0, 0, -height])]);
    const squared = width * width;
    const expected = width * height / 2;
    const held = squared === Infinity && reading?.setup.degenerate.length === 0 && reading.worst?.triangles.join(',') === '0' && reading.area === expected;
    say(
      'FO21_EDGE_SQUARING_OVERFLOW_DOES_NOT_HIDE_A_MEASURABLE_FOLD',
      held,
      `edge squared ${squared}, setup-degenerate [${reading?.setup.degenerate}], folded [${reading?.folded}], area ${reading?.area}; required triangle 0 folded with area ${expected}`,
      'the height is above the degeneracy threshold and the triangle turns over even though squaring the edge overflows',
    );
  }
}
