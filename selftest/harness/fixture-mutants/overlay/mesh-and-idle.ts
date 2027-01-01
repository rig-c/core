import {
  ATLAS_EDIT_TWIN,
  weightRuns,
  docRecord,
  docBindings,
  docSkin,
  editJson,
  type Mutant,
  idleBonesTwin,
  idleMeshCost,
  IDLE_DRIVES_WHY,
  IRIS_IDLE_BONES,
  keyIrisInIdle,
  firstBlendedRun,
} from './dependencies.ts';

/* eslint-disable @typescript-eslint/no-explicit-any */
export const meshAndIdleMutants: Mutant[] = [
  {
    // Re-aimed by issue #266. It used to shift AND shrink the region — `bounds:
    // 4, 4, 12, 12` — on the argument that "one part per page means u2=v2=1,
    // always". Since A06's profile clause became "one part per page OR a tiling
    // page", a region that merely fails to cover its page is what a pack looks
    // like and is no longer a defect; a region outside the page it names still
    // is, under either alternative, because it samples texels that are not
    // there. So the break keeps the region's own SIZE — which the unpacked emit
    // set to the page's — and only moves it, which puts its far edge 4 texels
    // past the page. Derived from the atlas text rather than written down, so
    // the mutant carries no measured number (see CLAUDE.md).
    name: 'M14_region_runs_off_its_page',
    origin:
      'a rectangle outside the page loads clean and samples texels that are not there; under the unpacked ' +
      'convention the region IS the page, so any offset at all runs off it',
    expect: 'A06_ATLAS_PAGE_SIZE_MATCHES_PNG',
    mutate: (a) => ({
      ...a,
      atlasText: a.atlasText.replace(/^bounds: \d+, \d+, (\d+), (\d+)$/m, (_line, w, h) => `bounds: 4, 4, ${w}, ${h}`),
    }),
    // The atlas edit, as the document's `pages` spell it (issue #1025, cut 4c-1).
    twin: ATLAS_EDIT_TWIN,
  },
  {
    name: 'M16_rim_vertex_pinned_to_the_control_bone',
    origin: 'if the rim can move, the seam can move',
    expect: 'A21_MESH_RIM_PINNED',
    twin: { forge: (doc) => void (docBindings(docRecord(doc, 'iris', 'iris_wide'))[0][0].bone = 'iris_aperture') },
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        // Vertex 0 is a rim vertex: [boneCount=1, boneIndex, bindX, bindY, 1].
        // Repoint it at the control bone and the weight stays valid — the sum is
        // still 1, nothing throws, and the seam quietly gains a hinge.
        const mesh = (j as any).skins[0].attachments.iris.iris_wide;
        mesh.vertices[weightRuns(mesh.vertices)[0] + 1] = (j as any).bones.findIndex(
          (b: any) => b.name === 'iris_aperture',
        );
      }),
    }),
  },
  {
    name: 'M17_weights_do_not_sum_to_one',
    origin: 'weights are read, never checked',
    expect: 'A20_MESH_WEIGHTS_COHERENT',
    twin: {
      forge: (doc) => {
        const blended = docBindings(docRecord(doc, 'iris', 'iris_wide')).find((vertex) => vertex.length > 1);
        if (blended === undefined) throw new Error('the document\'s iris_wide binds no vertex to two bones');
        blended[0].weight = 0.9;
      },
    },
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        const mesh = (j as any).skins[0].attachments.iris.iris_wide;
        // The first vertex that blends two bones: [2, b0, x, y, w0, b1, x, y, w1].
        // Knock its first weight down and the pair no longer sums to 1.
        mesh.vertices[firstBlendedRun(mesh.vertices) + 4] = 0.9;
      }),
    }),
  },
  {
    // Issue #1025, cut 4c-2: the clause A20 keeps with the round trip, with the break that fires it.
    name: 'M17b_weighted_run_indexes_past_the_bones',
    origin: 'a binding index past the bone array loads in silence; the weights still sum and nothing but a pose reading `bones[index]` notices',
    expect: 'A20_MESH_WEIGHTS_COHERENT',
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        const mesh = (j as any).skins[0].attachments.iris.iris_wide;
        mesh.vertices[weightRuns(mesh.vertices)[0] + 1] = (j as any).bones.length;
      }),
    }),
    twin: {
      encodingOnly:
        'a binding index past the bone array: the document names a binding\'s bone (`ModelBinding.bone`, refused by name by the ' +
        'reader when it is not a bone) and the index is the emitter\'s to write (`emitVertices`), so the index run has no model-side subject',
    },
  },
  {
    // Issue #1407: the order the Spine editor refuses and spine-core reads.
    name: 'M17c_one_vertex_lists_its_two_bones_in_the_other_order',
    origin:
      'issue #1407 — rig-parts writes a vertex\'s weights heaviest-first, so two vertices of one mesh list the same two bones in ' +
      'opposite orders; spine-core and the whole gate read that green, and the Spine editor refuses the import ("Index -2 out of bounds")',
    expect: 'A52_WEIGHTED_VERTICES_SHARE_ONE_BONE_ORDER',
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        const mesh = (j as any).skins[0].attachments.iris.iris_wide;
        // The first vertex that blends two bones, its two (bone, x, y, weight) tuples swapped: the same vertex, listed backwards.
        const at = firstBlendedRun(mesh.vertices);
        const tuples = [mesh.vertices.slice(at + 1, at + 5), mesh.vertices.slice(at + 5, at + 9)];
        mesh.vertices.splice(at + 1, 8, ...tuples[1], ...tuples[0]);
      }),
    }),
    holds: (report, broken) => {
      const mesh = (JSON.parse(broken.skeletonText) as any).skins[0].attachments.iris.iris_wide;
      const at = firstBlendedRun(mesh.vertices);
      const vertex = weightRuns(mesh.vertices).indexOf(at);
      const [b0, b1] = [mesh.vertices[at + 1], mesh.vertices[at + 5]];
      const lines = report.failures.filter((f) => f.assertion === 'A52_WEIGHTED_VERTICES_SHARE_ONE_BONE_ORDER');
      const named = lines.length === 1 && lines[0].detail.startsWith('mesh "default/iris/iris_wide": ') && lines[0].detail.includes(`vertex ${vertex} lists bone ${b0} before ${b1} (its bones: ${b0}, ${b1})`);
      return { held: named, read: `${lines.length} A52 line(s); the swapped vertex is ${vertex}, bones ${b0}, ${b1}${named ? ', named in the line' : `: ${lines.map((l) => l.detail).join(' | ')}`}` };
    },
  },
  {
    name: 'M17d_one_vertex_lists_one_bone_twice',
    origin: 'issue #1407 — measured: the editor refuses a vertex that binds one bone twice, as it refuses two vertices in opposite orders; spine-core sums the two',
    expect: 'A52_WEIGHTED_VERTICES_SHARE_ONE_BONE_ORDER',
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        const mesh = (j as any).skins[0].attachments.iris.iris_wide;
        const at = firstBlendedRun(mesh.vertices);
        mesh.vertices[at + 5] = mesh.vertices[at + 1];
      }),
    }),
  },
  {
    name: 'M17e_every_vertex_in_one_descending_order_is_accepted',
    origin:
      'issue #1407 — measured: the editor imports a rig whose every vertex lists its bones in DESCENDING order, and four of the twelve ' +
      'editor exports in the example corpus list bones out of ascending order, one order per attachment; "ascending" would refuse Esoteric\'s own files',
    expect: null,
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        const mesh = (j as any).skins[0].attachments.iris.iris_wide;
        for (const at of weightRuns(mesh.vertices)) {
          const n = mesh.vertices[at];
          const tuples: number[][] = [];
          for (let k = 0; k < n; k++) tuples.push(mesh.vertices.slice(at + 1 + k * 4, at + 5 + k * 4));
          tuples.sort((p, q) => q[0] - p[0]);
          mesh.vertices.splice(at + 1, n * 4, ...tuples.flat());
        }
      }),
    }),
    holds: (report, broken) => {
      const mesh = (JSON.parse(broken.skeletonText) as any).skins[0].attachments.iris.iris_wide;
      const descending = weightRuns(mesh.vertices).filter((at) => mesh.vertices[at] > 1 && mesh.vertices[at + 1] > mesh.vertices[at + 5]).length;
      const ran = report.passed.includes('A52_WEIGHTED_VERTICES_SHARE_ONE_BONE_ORDER');
      return { held: descending > 0 && ran, read: `${descending} multi-bone vertex(es) listed in descending order; A52 ${ran ? 'ran and passed' : 'did not pass'}` };
    },
  },
  {
    name: 'M18_uv_outside_the_region',
    origin: 'uvs decide worldVerticesLength, not their own sanity',
    expect: 'A22_MESH_UVS_IN_UNIT_RANGE',
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        (j as any).skins[0].attachments.iris.iris_wide.uvs[0] = 1.4;
      }),
    }),
    // The same UV, in the document's record (issue #1025, cut 4c-1).
    twin: {
      forge: (doc) => {
        (docSkin(doc, 'default').attachments.iris.iris_wide.uvs as number[])[0] = 1.4;
      },
    },
  },
  {
    name: 'M19_idle_keys_the_mesh_control_bone',
    origin: 'a mesh keyed in idle dirties its canvas forever',
    expect: 'A15_IDLE_NO_MESH_BONE_KEYS',
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        // The pre-mesh check looked at the slot's own bone only, so this exact
        // break used to pass: the control bone is a different bone.
        (j as any).animations.idle.bones = {
          iris_aperture: { scale: [{ time: 0, x: 1, y: 1 }] },
        };
      }),
    }),
    // The same keys, in the document's spelling (issue #1025, cut 4c-1).
    twin: idleBonesTwin({ iris_aperture: { scale: [{ time: 0, x: 1, y: 1 }] } }),
  },
  {
    // 🔑 The positive control for issue #855: the same kind of break as M19,
    // on a rig that says its idle deforms meshes on purpose. What must hold is
    // not "accepted" alone — it is that A15 SKIPs rather than passes (the rule
    // was switched off, not satisfied) and that the SKIP's three figures are the
    // ones this file computes from the skeleton text by its own walk.
    name: 'M90_a_declared_painting_idle_skips_with_its_cost',
    origin: 'issue #855: 42 refusals on a rig whose idle was meant to deform every mesh, and 42 extra bones to get past them',
    expect: null,
    mutate: keyIrisInIdle,
    rig: (rig) => ({ ...rig, idleDrivesMeshes: IDLE_DRIVES_WHY }),
    holds: (report, broken) => {
      const said = report.skipped.find((s) => s.assertion === 'A15_IDLE_NO_MESH_BONE_KEYS')?.reason ?? '';
      const cost = idleMeshCost(broken.skeletonText, ['iris', 'iris_aperture']);
      const figures =
        `idle keys ${cost.bones.length} bone(s) that drive ${cost.meshes} mesh attachment(s) totalling ${cost.vertices} vertices`;
      const held =
        cost.bones.length === 2 &&
        cost.meshes > 0 &&
        said.includes(`("${IDLE_DRIVES_WHY}")`) &&
        said.includes(figures) &&
        cost.bones.every((name) => said.includes(`"${name}"`)) &&
        !report.passed.includes('A15_IDLE_NO_MESH_BONE_KEYS');
      return {
        held,
        read:
          `this file's own walk reads "${figures}"; A15 ` +
          (said === ''
            ? `did not skip — it is in ${report.passed.includes('A15_IDLE_NO_MESH_BONE_KEYS') ? '`passed`' : 'neither list'}`
            : `skipped: ${said}`),
      };
    },
  },
  {
    // The same break without the declaration: refused per bone as it always was,
    // and the genre named ONCE — on the first line, not after every bone.
    name: 'M91_idle_keys_two_mesh_bones_and_the_case_is_named_once',
    origin: 'issue #855: the first painting rig read as 42 separate mistakes because nothing said they were one case',
    expect: 'A15_IDLE_NO_MESH_BONE_KEYS',
    mutate: keyIrisInIdle,
    holds: (report) => {
      const lines = report.failures.filter((f) => f.assertion === 'A15_IDLE_NO_MESH_BONE_KEYS');
      const hinted = lines.filter((f) => f.detail.includes('invariants.idleDrivesMeshes'));
      const held =
        lines.length === 2 &&
        hinted.length === 1 &&
        lines[0] === hinted[0] &&
        hinted[0].detail.includes('2 bone(s) keyed by idle drive meshes') &&
        hinted[0].detail.includes('FACE.md §3');
      return {
        held,
        read: `${lines.length} A15 line(s) for 2 keyed mesh bones, ${hinted.length} of them naming the declaration` +
          (hinted.length ? `, first: ${hinted[0].detail}` : ''),
      };
    },
    // The same keys, in the document's spelling (issue #1025, cut 4c-1).
    twin: idleBonesTwin(IRIS_IDLE_BONES),
  },
  {
    // A declaration nothing exercises is refused, not skipped: the pristine
    // overlay's idle keys only a slot's rgba, so no bone at all.
    name: 'M92_a_declaration_on_an_idle_that_keys_no_bone',
    origin: 'an opt-out that switches off nothing reads exactly like one that worked — the "applied" antipattern',
    expect: 'A15_IDLE_NO_MESH_BONE_KEYS',
    mutate: (a) => a,
    rig: (rig) => ({ ...rig, idleDrivesMeshes: IDLE_DRIVES_WHY }),
    holds: (report) => {
      const said = report.failures.find((f) => f.assertion === 'A15_IDLE_NO_MESH_BONE_KEYS')?.detail ?? '';
      return {
        held: said.includes('carries no bone timeline') && said.includes('switches off nothing'),
        read: said || 'A15 did not fail',
      };
    },
  },
  {
    // The sharper half of the stale case: idle keys a bone, just not one that
    // drives a mesh — `root` is no slot's bone and no weight names it.
    name: 'M93_a_declaration_on_an_idle_that_keys_only_bones_that_drive_no_mesh',
    origin: 'a declaration copied onto a rig that has since moved its keys off every mesh bone',
    expect: 'A15_IDLE_NO_MESH_BONE_KEYS',
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        (j as any).animations.idle.bones = { root: { rotate: [{ time: 0, value: 0 }, { time: 1, value: 2 }] } };
      }),
    }),
    rig: (rig) => ({ ...rig, idleDrivesMeshes: IDLE_DRIVES_WHY }),
    holds: (report) => {
      const said = report.failures.find((f) => f.assertion === 'A15_IDLE_NO_MESH_BONE_KEYS')?.detail ?? '';
      return {
        held: said.includes('"idle" keys no bone that drives a mesh') && said.includes('switches off nothing'),
        read: said || 'A15 did not fail',
      };
    },
    // The same keys, in the document's spelling (issue #1025, cut 4c-1).
    twin: idleBonesTwin({ root: { rotate: [{ time: 0, value: 0 }, { time: 1, value: 2 }] } }),
  },
  {
    name: 'M20_mesh_falls_back_to_unweighted',
    origin: 'the encoding is chosen by a length comparison alone',
    expect: 'A20_MESH_WEIGHTS_COHERENT',
    twin: {
      forge: (doc) => {
        const mesh = docRecord(doc, 'iris', 'iris_wide');
        mesh.vertices = { weighted: false, xy: new Array((mesh.uvs as number[]).length).fill(0) };
      },
    },
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        const mesh = (j as any).skins[0].attachments.iris.iris_wide;
        // Exactly uvs.length numbers => the loader reads them as raw positions
        // and the bone weights are gone. No error, and the mesh stops moving.
        mesh.vertices = new Array(mesh.uvs.length).fill(0);
      }),
    }),
  },
];
/* eslint-enable @typescript-eslint/no-explicit-any */
