import { MeshAttachment } from '@esotericsoftware/spine-core';
import { type ContourBuild, buildContourRig, RING_ATTACHMENT, CONTOUR_W, CONTOUR_H, loadedContourMesh } from '../../support/contour-probes.ts';
import { type Options } from '../../support/legacy-fixtures.ts';
import { reportCase } from '../../support/report.ts';
import { compile } from '../../../src/compile.ts';
import { type Posable, posableFromText } from '../../../src/render.ts';

export function runRingControls(opts: Options): number {
  let bad = 0;
  // --- what a ring's `controls` actually bind (issue #684) ------------------
  //
  // 🚨 The defect these four measure was invisible to every per-vertex rule in
  // the gate, and that is the point of them. A rig-spec ring naming two grips
  // built the SINGLE-bone geometry: `buildGeneratedMesh` passed no angles, the
  // angular split collapsed to control 0, and the second bone was printed on the
  // `MESH` line, added to `meshBones`, and bound by nothing. Measured on the
  // branch point: 25 vertices, 40 triangles, `bones=[blob, grip_a, grip_b]`, and
  // a weighted run referencing two bone indices. `--profile rig-play` green.
  //
  // ⭐ Every figure below is read back through spine-core rather than off the
  // emitted JSON, and each vertex's part-local pixel comes from its own
  // `regionUVs` — so "the grip below the centre owns the vertices below the
  // centre" is a statement about the file a runtime loads, not about an
  // intermediate the compiler happens to hold.
  {
    /** A grip `(dx, dy)` from the aperture centre in the ring's own pixels, y DOWN. */
    const grip = (name: string, dx: number, dy: number): Record<string, unknown> => ({ name, parent: 'blob', x: dx, y: -dy });
    /** The generator suite's ring probe, with these bones as its `controls`. */
    const ringOf = (grips: Array<Record<string, unknown>>): ContourBuild =>
      buildContourRig(
        { ...RING_ATTACHMENT, generator: { ...RING_ATTACHMENT.generator, controls: grips.map((b) => String(b.name)) } },
        { bones: grips },
      );
    interface RingVertex {
      /** Part-local pixels, y down, recovered from the vertex's own uv pair. */
      x: number;
      y: number;
      bound: Array<{ bone: string; weight: number }>;
      /** The bind coordinates, which live in each bound bone's own local space. */
      bind: number[];
    }
    const bindingsOfMesh = (p: Posable, mesh: MeshAttachment): RingVertex[] => {
      const out: RingVertex[] = [];
      if (!mesh.bones) return out;
      // ⚠️ Two arrays, two strides — `bones` holds `boneCount, index…` and
      // `vertices` an `x, y, weight` triple per influence. `CT03`'s note is why.
      for (let bi = 0, vi = 0, v = 0; bi < mesh.bones.length; v++) {
        const boneCount = mesh.bones[bi++];
        const bound: Array<{ bone: string; weight: number }> = [];
        const bind: number[] = [];
        for (let n = 0; n < boneCount; n++, bi++, vi += 3) {
          bound.push({ bone: p.data.bones[mesh.bones[bi]].name, weight: mesh.vertices[vi + 2] });
          bind.push(mesh.vertices[vi], mesh.vertices[vi + 1]);
        }
        out.push({ x: mesh.regionUVs[v * 2] * CONTOUR_W, y: mesh.regionUVs[v * 2 + 1] * CONTOUR_H, bound, bind });
      }
      return out;
    };
    const bindingsOf = (build: ContourBuild): RingVertex[] => {
      const loaded = loadedContourMesh(build);
      return bindingsOfMesh(loaded.posable, loaded.mesh);
    };
    const controlsOf = (vertex: RingVertex): Array<{ bone: string; weight: number }> =>
      vertex.bound.filter((b) => b.bone !== 'blob');
    const controlTotal = (vertex: RingVertex): number => controlsOf(vertex).reduce((sum, b) => sum + b.weight, 0);
    const boneNames = (vertices: RingVertex[]): string[] => [
      ...new Set(vertices.flatMap((v) => v.bound.map((b) => b.bone))),
    ];
    const countFor = (vertices: RingVertex[], bone: string): number =>
      vertices.filter((v) => v.bound.some((b) => b.bone === bone)).length;
    const [, ringCy] = RING_ATTACHMENT.generator.center;

    const twoWay = bindingsOf(ringOf([grip('grip_below', 0, 12), grip('grip_above', 0, -12)]));
    // Off the centre LINE, because a vertex on it is equidistant from both grips
    // by construction and a claim about "its own side" would be a coin toss.
    const sided = twoWay.filter((v) => controlsOf(v).length > 0 && Math.abs(v.y - ringCy) > 1e-6);
    const ownSide = sided.filter((v) => {
      const dominant = controlsOf(v).reduce((best, b) => (b.weight > best.weight ? b : best));
      return dominant.bone === (v.y > ringCy ? 'grip_below' : 'grip_above');
    });
    bad += reportCase(
      'M52_A_RIG_SPEC_RING_BINDS_BOTH_CONTROLS_AND_SPLITS_BY_WHERE_THE_RIG_PUT_THEM',
      sided.length > 0 &&
        ownSide.length === sided.length &&
        countFor(twoWay, 'grip_below') > 0 &&
        countFor(twoWay, 'grip_above') > 0,
      `${twoWay.length} vertices bind [${boneNames(twoWay).join(', ')}] — grip_below on ${countFor(twoWay, 'grip_below')} ` +
        `of them and grip_above on ${countFor(twoWay, 'grip_above')} — and of the ${sided.length} shared vertices off ` +
        `the centre line, ${ownSide.length} are dominated by the grip the rig put on their own side`,
      'the branch point bound only the first name and the whole gate was green on it: a bone no vertex references ' +
        'is in no weight, no sum and no index, so every per-vertex rule there is passes over it (issue #684)',
    );

    const singleAtCentre = bindingsOf(ringOf([grip('blob_ctl', 0, 0)]));
    const singleMoved = bindingsOf(ringOf([grip('blob_ctl', 0, 12)]));
    const sameWeights =
      JSON.stringify(singleAtCentre.map((v) => v.bound)) === JSON.stringify(singleMoved.map((v) => v.bound));
    // The bind coordinates are in the control bone's OWN local space, so moving
    // it has to move them. Without this half the case could pass on two builds
    // that were never different.
    const bindMoved = JSON.stringify(singleAtCentre.map((v) => v.bind)) !== JSON.stringify(singleMoved.map((v) => v.bind));
    bad += reportCase(
      'M53_A_ONE_CONTROL_RING_DOES_NOT_ASK_WHERE_ITS_BONE_IS',
      sameWeights && bindMoved && countFor(singleAtCentre, 'blob_ctl') > 0,
      sameWeights
        ? `the same ${singleAtCentre.length} weight lists with the control bone moved 12px below the aperture centre ` +
            `(blob_ctl on ${countFor(singleAtCentre, 'blob_ctl')} of them), while the bind coordinates ` +
            `${bindMoved ? 'moved with it' : 'DID NOT MOVE — the two builds are the same build'}`
        : 'moving the single control bone changed the weights it is not supposed to be consulted for',
      'one control owns the whole ring and a face rig deliberately puts it ON the aperture centre, where there is no ' +
        'radial direction to measure — so the angle path has to stay unasked rather than answer 0 degrees',
    );

    const threeWay = bindingsOf(ringOf([grip('grip_e', 14, 0), grip('grip_s', -7, 12), grip('grip_n', -7, -12)]));
    const spread = ['grip_e', 'grip_s', 'grip_n'].map((bone) => countFor(threeWay, bone));
    // Six decimals per share and six per product, so the sum of N shares can miss
    // the single-control weight by a few ulps of that rounding and nothing more.
    const conserved = singleAtCentre.every(
      (v, i) =>
        Math.abs(controlTotal(v) - controlTotal(twoWay[i])) < 1e-5 &&
        Math.abs(controlTotal(v) - controlTotal(threeWay[i])) < 1e-5,
    );
    bad += reportCase(
      'M54_SPLITTING_A_RING_MOVES_AUTHORITY_RATHER_THAN_MAKING_OR_LOSING_IT',
      conserved && spread.every((count) => count > 0) && singleAtCentre.length === threeWay.length,
      `every one of the ${singleAtCentre.length} vertices gives its controls the same total weight with one, two and ` +
        `three of them (within 1e-5), and the three-way split reaches all three: ${spread.join(' / ')} vertices`,
      'a split that redistributed only part of the authority would leave the aperture stiffer than the one-bone ring ' +
        "and no assertion would see it — A20 reads the sum of ALL a vertex's weights, which the anchor keeps at 1",
    );

    // The positive control for the refactor: the manifest route measured these
    // angles before this landing and must answer identically after it, so this
    // asks the same question of the fixture's two rings and its ribbon.
    const manifestBuild = compile(opts);
    const manifestPosable = posableFromText(manifestBuild.skeletonText, manifestBuild.atlasText, opts.outDir);
    const unbound: string[] = [];
    const measured: string[] = [];
    for (const record of manifestBuild.meshes) {
      const slot = manifestPosable.data.findSlot(record.slot);
      for (const name of record.attachments) {
        const found = slot ? manifestPosable.data.findSkin('default')?.getAttachment(slot.index, name) : null;
        if (!(found instanceof MeshAttachment)) {
          unbound.push(`${record.slot}/${name} is not a mesh in the loaded skin`);
          continue;
        }
        const vertices = bindingsOfMesh(manifestPosable, found);
        const bound = new Set(boneNames(vertices));
        for (const bone of record.bones) {
          if (!bound.has(bone)) unbound.push(`${record.slot} declares ${bone}, nothing binds it`);
        }
        measured.push(`${record.slot} ${record.kind} ${record.bones.length} declared / ${bound.size} bound`);
      }
    }
    bad += reportCase(
      'M55_THE_MANIFEST_ROUTE_STILL_BINDS_EVERY_BONE_ITS_MESHES_DECLARE',
      unbound.length === 0 && measured.length > 0,
      unbound.length === 0
        ? `${measured.length} mesh attachment(s) on this fixture: ${measured.join('; ')}`
        : unbound.join('; '),
      'this route already measured its control angles, so it is what the shared helper has to leave alone — a ' +
        'refactor that fixed the rig-spec route by changing this one would trade a silent bug for a silent change',
    );
  }
  return bad;
}
