import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildContourRig, contourRefusal, DEPTH_Z_SCALE, loadedContourMesh, type ContourBuild } from '../../support/contour-probes.ts';
import { ROOT } from '../../support/root.ts';
import { CompileError } from '../../../src/errors.ts';
import { buildGridMesh, signedArea } from '../../../src/mesh.ts';
import { contourPointsOf, triangleFaults, type Say } from './shared.ts';

export function checkGrid(say: Say): ContourBuild {
  // --- the lattice, generated instead of hand-numbered (issue #382) --------
  //
  // The `grid` generator exists because this topology was being written by
  // hand, and its correctness is the least visible in the format: Spine's
  // `hull` is a COUNT, so a perimeter that is not listed first and in walk
  // order makes the loader read interior vertices as the outline. GR01 is the
  // control that matters — the generator has to reproduce the shipped
  // hand-written grid EXACTLY, or it is not a replacement for it.
  {
    const shipped = join(ROOT, 'gallery/portrait/rig.json');
    if (!existsSync(shipped)) {
      say('GR01_THE_GENERATOR_REPRODUCES_THE_SHIPPED_HAND_WRITTEN_GRID', false, `${shipped} is missing`, 'the shipped grid is the reference this generator replaces');
    } else {
      interface AuthoredMesh { uvs: number[]; triangles: number[]; width: number; height: number }
      const head = (
        JSON.parse(readFileSync(shipped, 'utf8')) as {
          skins: { default: { head: { head: AuthoredMesh } } };
        }
      ).skins.default.head.head;
      const axis = (offset: number): number[] =>
        [...new Set(Array.from({ length: head.uvs.length / 2 }, (_, i) => head.uvs[i * 2 + offset]))].sort((a, b) => a - b);
      const built = buildGridMesh({ size: [head.width, head.height], us: axis(0), vs: axis(1) });
      // uvs to the six decimals the emitter writes; triangles exactly, because
      // an index list that differs at all is a different mesh.
      const uvGap = built.uvs.reduce((m, u, i) => Math.max(m, Math.abs(u - head.uvs[i])), 0);
      const sameTris = built.triangles.length === head.triangles.length && built.triangles.every((t, i) => t === head.triangles[i]);
      const ok = built.uvs.length === head.uvs.length && sameTris && uvGap < 2e-4;
      say(
        'GR01_THE_GENERATOR_REPRODUCES_THE_SHIPPED_HAND_WRITTEN_GRID',
        ok,
        ok
          ? `${built.uvs.length / 2} vertices and ${built.triangles.length / 3} triangles identical to gallery/portrait's ` +
            `authored head mesh (worst uv gap ${uvGap.toExponential(1)}), hull ${built.hullVertices}, from its own five ` +
            `column positions [${axis(0).map((u) => u.toFixed(4)).join(', ')}]`
          : `vertices ${built.uvs.length / 2} vs ${head.uvs.length / 2}, triangles equal: ${sameTris}, worst uv gap ${uvGap}`,
        'the shipped grid was a person\'s arithmetic on the one topology whose correctness is least visible; a generator that does not reproduce it is not a replacement for it',
      );
    }
  }

  const gridBuild = buildContourRig({
    type: 'mesh',
    image: 'blob.png',
    generator: { kind: 'grid', cols: 5, rows: 4 },
  });
  {
    const { mesh } = loadedContourMesh(gridBuild);
    // Read back through spine-core: the hull the loader sees, and the fact that
    // every vertex of it is pinned to the slot bone at weight 1 — which is what
    // A21 measures and what makes the lattice geometry rather than an authority
    // split. `hullLength` is in floats, hence the halving.
    const hull = mesh.hullLength / 2;
    const perimeter = 2 * (5 + 4) - 4;
    const pts = contourPointsOf(mesh);
    const faults = triangleFaults(pts, mesh.triangles);
    // ⚠️ Absolute winding, asserted here and not left to `triangleFaults`.
    // That helper checks the triangles agree with EACH OTHER, and a lattice
    // built inside out agrees with itself perfectly — flipping every triangle
    // left it silent (measured: the mutant passed this case until this line
    // existed). uvs are y-DOWN, Spine world is y-up, so the winding the format
    // wants comes out as a NEGATIVE shoelace area in uv space.
    let wrongWay = 0;
    for (let t = 0; t < mesh.triangles.length; t += 3) {
      const [a, b, c] = [mesh.triangles[t], mesh.triangles[t + 1], mesh.triangles[t + 2]];
      const area = signedArea([pts[a], pts[b], pts[c]]);
      if (area >= 0) wrongWay++;
    }
    say(
      'GR02_AN_EVEN_LATTICE_LOADS_WITH_ITS_PERIMETER_AS_THE_HULL_AND_ITS_FACES_THE_RIGHT_WAY_OUT',
      hull === perimeter && faults.length === 0 && wrongWay === 0 && mesh.triangles.length / 3 === 2 * 4 * 3,
      `5x4 lattice: hull ${hull} (perimeter is ${perimeter}), ${mesh.triangles.length / 3} triangles, ` +
        `${wrongWay} wound the wrong way, ${faults.length === 0 ? 'well formed' : faults.join('; ')}`,
      'Spine reads `hull` as a COUNT of leading vertices, so a perimeter listed anywhere but first turns interior vertices into the outline with no error — and a uniformly inverted winding is self-consistent, so it needs an absolute check rather than a comparison',
    );
  }

  const gridRefusals: Array<[string, string | null, string]> = [
    [
      'positions and a count, which are two answers to one question',
      contourRefusal({ type: 'mesh', image: 'blob.png', generator: { kind: 'grid', us: [0, 1], vs: [0, 1], cols: 3 } }),
      'two answers to where the columns go',
    ],
    [
      'neither positions nor a count',
      contourRefusal({ type: 'mesh', image: 'blob.png', generator: { kind: 'grid' } }),
      'A lattice is not a default',
    ],
    [
      'one axis stated and not the other',
      contourRefusal({ type: 'mesh', image: 'blob.png', generator: { kind: 'grid', us: [0, 0.5, 1] } }),
      'a lattice needs both axes',
    ],
    [
      'positions that do not ascend',
      contourRefusal({ type: 'mesh', image: 'blob.png', generator: { kind: 'grid', us: [0, 0.6, 0.6, 1], vs: [0, 1] } }),
      'is not ascending',
    ],
    [
      'a position outside the window',
      contourRefusal({ type: 'mesh', image: 'blob.png', generator: { kind: 'grid', us: [0, 1.4], vs: [0, 1] } }),
      'fractions of the part window',
    ],
    [
      'a single column, which is a line and not a lattice',
      contourRefusal({ type: 'mesh', image: 'blob.png', generator: { kind: 'grid', cols: 1, rows: 4 } }),
      'a whole number of at least 2',
    ],
    [
      'no image, so no window to lay the lattice over',
      contourRefusal({ type: 'mesh', generator: { kind: 'grid', cols: 3, rows: 3 } }),
      'needs an "image"',
    ],
    [
      'a depth sheet the lattice reaches past — named as a GRID, not as a contour',
      contourRefusal(
        {
          type: 'mesh',
          image: 'blob.png',
          generator: { kind: 'grid', cols: 5, rows: 5, depth: { image: 'blob_depth.png', near: 'white', zScale: DEPTH_Z_SCALE } },
        },
        { depth: { kind: 'tight' } },
      ),
      'A grid spans the whole part window',
    ],
  ];
  const gridMissed = gridRefusals.filter(([, got, want]) => got === null || !got.includes(want));
  say(
    'GR03_THE_EIGHT_WAYS_TO_ASK_FOR_A_LATTICE_THAT_CANNOT_EXIST_ARE_REFUSED_BY_NAME',
    gridMissed.length === 0,
    gridMissed.length === 0
      ? gridRefusals.map(([label]) => label).join('; ')
      : gridMissed
          .map(([label, got, want]) => `${label}: expected "${want}", got ${got === null ? 'a clean compile' : got}`)
          .join(' | '),
    'the last of these is the one a shared message would get wrong: a grid runs out of sheet at the window corners and a contour at the silhouette, and an author sent to the wrong fix is worse off than one sent nowhere',
  );

  let overflow: CompileError | undefined;
  try {
    buildContourRig({ image: 'blob.png' }, {
      // Both scales fit float32 and the determinant is near 1. The inverse
      // still makes the first vertex's local x too large for the output file.
      bones: [{ name: 'thin', parent: 'root', scaleX: 1e-38, scaleY: 1e38 }],
      slots: [{ name: 'thin', bone: 'thin', attachment: 'grid' }],
      attachments: {
        thin: { grid: { type: 'mesh', image: 'blob.png', generator: { kind: 'grid', cols: 2, rows: 2 } } },
      },
    });
  } catch (err) {
    if (!(err instanceof CompileError)) throw err;
    overflow = err;
  }
  say(
    'GR04_A_GRID_BINDING_OUTSIDE_FLOAT32_IS_REFUSED_BEFORE_EMISSION',
    overflow?.code === 'CE_COMPILE_VERTEX_BIND_VALUE_NONFINITE' &&
      /vertex 0 binding 0 for bone "thin" has x=-\S+; required a finite float32 number/.test(overflow.message),
    overflow?.message ?? 'the grid compiled with an overflowing bind coordinate',
    'finite input scales can give an unrepresentable local vertex after the setup inverse, and the emitted JSON would otherwise carry null instead of its coordinate',
  );

  return gridBuild;
}
