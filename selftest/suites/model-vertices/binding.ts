import { rmSync } from 'node:fs';
import { probeDetail } from '../../support/report.ts';
import { type ProbeDirs } from '../../support/probe-refusal.ts';
import { writeProbeRig } from '../../support/probe-rig.ts';
import { meshProbe, compileProbe } from '../../support/mesh-probe.ts';
import { tableOfSkin, attachmentAsFileText } from '../../support/model-record-helpers.ts';
import { bindWeightedVertices, type MeshGeometry } from '../../../src/mesh.ts';
import { CompileError } from '../../../src/compile.ts';
import { boneIndexOf, emitBoundingBox, emitClipping, emitMesh, emitPath, emitVertices } from '../../../src/emit_spine.ts';
import { isModelVertexAttachment, type ModelBoundingBoxAttachment, type ModelClippingAttachment, type ModelMeshAttachment, type ModelPathAttachment, type ModelVertices } from '../../../src/model.ts';
import { computeWorldTransforms, toBoneLocal } from '../../../src/transform.ts';
import { type SpineSkeletonJson } from '../../../src/types.ts';
import { priorEncodeWeightedVertices, firstNumberDifference } from './prior-geometry.ts';
import { writeModelVerticesProbe, type VertexReporter } from './probe.ts';

export function checkBinding(say: VertexReporter): void {
  const chain = computeWorldTransforms([
    { name: 'root', x: 3, y: -2 },
    { name: 'arm', parent: 'root', x: 20, y: 4, rotation: 35, scaleX: 1.5, scaleY: 0.5 },
    { name: 'hand', parent: 'arm', x: 12, rotation: -20, shearX: 5 },
  ]);
  const toBindOf = (name: string) => (wx: number, wy: number): [number, number] => toBoneLocal(chain.get(name)!, wx, wy);

  // --- MV01: the binder and the emitter write the run the index encoder wrote --
  {
    const probes: string[] = [];
    const geometry: MeshGeometry = {
      kind: 'ring',
      points: [[0, 0], [10, 0], [10, 8], [0, 8], [5, 4]],
      uvs: [0, 0, 1, 0, 1, 1, 0, 1, 0.5, 0.5],
      triangles: [0, 1, 4, 1, 2, 4, 2, 3, 4, 3, 0, 4],
      weights: [
        [{ bone: 'anchor', weight: 1 }],
        [{ bone: 'anchor', weight: 0.7 }, { bone: 'control', weight: 0.3 }],
        [{ bone: 'control', control: 0, weight: 1 / 3 }, { bone: 'anchor', weight: 2 / 3 }],
        [{ bone: 'anchor', weight: 1 }],
        [{ bone: 'control', weight: 1 }],
      ],
      hullVertices: 4,
    };
    const place = (x: number, y: number): [number, number] => [7 + x * 1.25, 30 - y];
    const bones = ['root', 'arm', 'hand'];
    const prior = priorEncodeWeightedVertices(geometry, place, {
      anchor: { index: bones.indexOf('arm'), toBind: toBindOf('arm') },
      controls: [{ index: bones.indexOf('hand'), toBind: toBindOf('hand') }],
    });
    const bound = bindWeightedVertices(geometry, place, { anchor: { name: 'arm', toBind: toBindOf('arm') }, controls: [{ name: 'hand', toBind: toBindOf('hand') }] });
    const emitted = emitVertices(bound, boneIndexOf(bones.map((name) => ({ name }))));
    const d = firstNumberDifference(emitted, prior);
    if (d !== null) probes.push(`the by-name run through the emitter differs from the index encoder's at ${d}`);
    const names = [...new Set(bound.bindings.flat().map((b) => b.bone))].sort().join(',');
    if (names !== 'arm,hand') probes.push(`the bindings name ${names}; the probe binds arm and hand`);
    // The plant: the same run encoded against the bone list with arm and hand swapped must differ,
    // or equality above says nothing about which bone each index names.
    const swapped = emitVertices(bound, boneIndexOf(['root', 'hand', 'arm'].map((name) => ({ name }))));
    if (firstNumberDifference(swapped, prior) === null) probes.push('the run emitted against a swapped bone list equals the old one, so the comparison cannot see an index');
    const held = probes.length === 0;
    say(
      'MV01_THE_BY_NAME_BINDER_THROUGH_THE_EMITTER_WRITES_THE_INDEX_ENCODERS_RUN',
      held,
      probeDetail(held, probes, `a ${geometry.points.length}-vertex probe mesh over two bones (a rotated, scaled anchor and a sheared control, one vertex split three ways): \`bindWeightedVertices\` then \`emitVertices\` is the removed \`encodeWeightedVertices\`'s run, all ${prior.length} numbers \`Object.is\`-equal; the same bindings against a list with the two bones swapped differ`),
      'issue #917: the binder keeps the bone\'s name and the emitter writes its position; the numbers between must be the ones the index encoder wrote, or the byte-identity gate is hiding a moved value',
    );
  }

  // --- MV02: reversing the bone order moves every emitted index and no binding name --
  {
    const probes: string[] = [];
    const vertices: ModelVertices = { weighted: true, bindings: [[{ bone: 'root', x: 1, y: 2, weight: 0.5 }, { bone: 'hand', x: 3, y: 4, weight: 0.5 }], [{ bone: 'arm', x: 5, y: 6, weight: 1 }]] };
    const forward = ['root', 'arm', 'hand'].map((name) => ({ name }));
    const before = JSON.stringify(vertices);
    const a = emitVertices(vertices, boneIndexOf(forward));
    const b = emitVertices(vertices, boneIndexOf([...forward].reverse()));
    // Run: [2, i, 1, 2, 0.5, i, 3, 4, 0.5, 1, i, 5, 6, 1] — the three indexes sit at 1, 5 and 10.
    const indexAt = [1, 5, 10];
    for (const i of indexAt) if (a[i] !== 2 - b[i]) probes.push(`index at [${i}] is ${a[i]} forward and ${b[i]} reversed; reversal maps i to ${forward.length - 1} - i`);
    for (let i = 0; i < a.length; i++) if (!indexAt.includes(i) && !Object.is(a[i], b[i])) probes.push(`[${i}] is not an index and moved: ${a[i]} against ${b[i]}`);
    if (JSON.stringify(vertices) !== before) probes.push('emitting changed the model\'s bindings');
    // The same through the compiler: one rig with its two leaf bones declared in either order.
    const runs: Record<string, { names: string; file: number[] }> = {};
    for (const order of ['ab', 'ba'] as const) {
      const dirs = writeModelVerticesProbe(order);
      try {
        const built = compileProbe(dirs);
        const record = tableOfSkin(built.model, 'default')?.block?.block;
        const file = (JSON.parse(built.skeletonText) as SpineSkeletonJson).skins.find((s) => s.name === 'default')?.attachments.block?.block as { vertices?: number[] } | undefined;
        if (record === undefined || !isModelVertexAttachment(record) || !record.vertices.weighted || file?.vertices === undefined) probes.push(`order ${order}: no weighted model mesh and emitted twin`);
        else runs[order] = { names: JSON.stringify(record.vertices.bindings), file: file.vertices };
      } catch (err) {
        probes.push(`order ${order}: ${(err as Error).message}`);
      } finally {
        rmSync(dirs.dir, { recursive: true, force: true });
      }
    }
    let moved = 0;
    if (runs.ab !== undefined && runs.ba !== undefined) {
      if (runs.ab.names !== runs.ba.names) probes.push('the model\'s bindings differ between the two bone orders');
      if (runs.ab.file.length !== runs.ba.file.length) probes.push('the two emitted runs differ in length');
      else {
        // Walk the run: every index flips between the two leaf bones (2 <-> 3), every other number stands.
        for (let i = 0; i < runs.ab.file.length; ) {
          const n = runs.ab.file[i++];
          for (let k = 0; k < n; k++, i += 4) {
            if (runs.ab.file[i] + runs.ba.file[i] !== 5 || runs.ab.file[i] === runs.ba.file[i]) probes.push(`index at [${i}] is ${runs.ab.file[i]} and ${runs.ba.file[i]}`);
            else moved++;
            for (let j = 1; j < 4; j++) if (!Object.is(runs.ab.file[i + j], runs.ba.file[i + j])) probes.push(`[${i + j}] moved with the bone order`);
          }
        }
      }
    }
    const held = probes.length === 0;
    say(
      'MV02_REVERSING_THE_BONE_ORDER_MOVES_EVERY_EMITTED_INDEX_AND_NO_BINDING',
      held,
      probeDetail(held, probes, `emitted against a reversed bone list every index of a two-vertex run maps i to 2 - i and no other number moves; compiled with its two leaf bones declared in either order, a probe mesh keeps identical by-name bindings in the model while all ${moved} emitted indexes swap between 2 and 3`),
      'issue #917 and #45: inserting or reordering a bone is a renumbering in the file and nothing in the model; before this cut the model had no binding to keep, only the run',
    );
  }

  // --- MV03: an unweighted run is xy verbatim, and its length is the uv count --
  {
    const probes: string[] = [];
    const xy = [1.5, -2, 3.25, 4, -0.125, 7];
    const out = emitVertices({ weighted: false, xy }, () => {
      throw new Error('an unweighted run asked for a bone index');
    });
    const d = firstNumberDifference(out, xy);
    if (d !== null) probes.push(`emitVertices changed an unweighted run at ${d}`);
    if (out === xy) probes.push('the emitted array is the model\'s own array, which the file passes would then share');
    const dirs = meshProbe({ type: 'mesh', image: 'block.png', uvs: [0, 0, 1, 0, 1, 1, 0, 1], triangles: [0, 1, 2, 0, 2, 3], vertices: [-6, -4, 6, -4, 6, 4, -6, 4] });
    try {
      const built = compileProbe(dirs);
      const record = tableOfSkin(built.model, 'default')?.block?.block;
      const file = (JSON.parse(built.skeletonText) as SpineSkeletonJson).skins[0]?.attachments.block?.block as { uvs?: number[]; vertices?: number[] } | undefined;
      if (record === undefined || !isModelVertexAttachment(record) || record.vertices.weighted) probes.push('the compiled unweighted mesh is not an unweighted model record');
      else if (file?.vertices === undefined || file.uvs === undefined) probes.push('the file carries no mesh');
      else {
        const e = firstNumberDifference(file.vertices, record.vertices.xy);
        if (e !== null) probes.push(`the file's run is not the model's xy: ${e}`);
        if (file.vertices.length !== file.uvs.length) probes.push(`the run holds ${file.vertices.length} numbers and uvs ${file.uvs.length}; the reader would take it as weighted`);
      }
    } catch (err) {
      probes.push(`the unweighted probe did not compile: ${(err as Error).message}`);
    } finally {
      rmSync(dirs.dir, { recursive: true, force: true });
    }
    const held = probes.length === 0;
    say(
      'MV03_AN_UNWEIGHTED_RUN_IS_EMITTED_VERBATIM_AT_THE_UV_COUNT',
      held,
      probeDetail(held, probes, 'an unweighted run leaves the emitter number for number without asking for a bone, in an array of its own; a compiled unweighted mesh is an unweighted record whose `xy` is the file\'s run, of `uvs.length` numbers'),
      'the reader tells the encodings apart by length alone (`readVertices`); the model says `weighted` outright, so the emitter is the one place it becomes a length and has to be the right one',
    );
  }

  // --- MV04: an authored raw run is decoded to names once and emitted as stated --
  {
    const probes: string[] = [];
    const quad = { uvs: [0, 0, 1, 0, 1, 1, 0, 1], triangles: [0, 1, 2, 0, 2, 3] };
    // Two bones per vertex, indexes into the probe's [root, block], every vertex listing them in one order: a run
    // whose vertices list them in two is the one run `build` rewrites (issue #1407, `WO01`), and this one listed
    // vertex 1's backwards until then.
    const raw = [2, 0, -6, -4, 0.25, 1, -6, -4, 0.75, 2, 0, 6, -4, 0.5, 1, 6, -4, 0.5, 1, 1, 6, 4, 1, 2, 0, -6, 4, 0.125, 1, -6, 4, 0.875];
    const boxRaw = [1, 1, 0, 0, 1, 1, 0, 5, 0, 1, 2, 0, 0, 5, 0.5, 1, 0, 5, 0.5];
    const rigWith = (mesh: Record<string, unknown>, box?: Record<string, unknown>): ProbeDirs =>
      writeProbeRig({ skins: { default: { block: { block: mesh }, marker: { marker: { image: 'marker.png' }, ...(box ? { box } : {}) } } } });
    const dirs = rigWith({ type: 'mesh', image: 'block.png', ...quad, boneIndexing: 'raw', vertices: raw }, { type: 'boundingbox', vertexCount: 3, boneIndexing: 'raw', vertices: boxRaw });
    try {
      const built = compileProbe(dirs);
      const skin = (JSON.parse(built.skeletonText) as SpineSkeletonJson).skins[0];
      for (const [slot, placeholder, stated] of [['block', 'block', raw], ['marker', 'box', boxRaw]] as const) {
        const record = tableOfSkin(built.model, 'default')?.[slot]?.[placeholder];
        const file = skin?.attachments[slot]?.[placeholder] as { vertices?: number[] } | undefined;
        if (record === undefined || !isModelVertexAttachment(record) || !record.vertices.weighted) probes.push(`${slot}/${placeholder}: the raw run is not a weighted model record`);
        else {
          const names = [...new Set(record.vertices.bindings.flat().map((b) => b.bone))].sort().join(',');
          if (names !== 'block,root') probes.push(`${slot}/${placeholder}: the decoded bindings name ${names}`);
          const d = firstNumberDifference(file?.vertices ?? [], [...stated]);
          if (d !== null) probes.push(`${slot}/${placeholder}: the emitted run is not the run the spec stated: ${d}`);
        }
      }
    } catch (err) {
      probes.push(`the raw probe did not compile: ${(err as Error).message}`);
    } finally {
      rmSync(dirs.dir, { recursive: true, force: true });
    }
    // The plants: runs the model cannot hold are refused at intake, by name. Before issue #917 the
    // off-the-end index was skipped at compile on every reader but a measured path's lengths.
    const cut = (run: number[], i: number, v: number): number[] => run.map((n, k) => (k === i ? v : n));
    /** A six-vertex open path bound one bone a vertex, its second vertex to bone index `second`. */
    const pathRaw = (second: number): number[] => [0, 1, 2, 3, 4, 5].flatMap((x, i) => [1, i === 1 ? second : 1, x * 4, 0, 1]);
    const plants: Array<[string, ProbeDirs, string]> = [
      ['a mesh index past the bone list', rigWith({ type: 'mesh', image: 'block.png', ...quad, boneIndexing: 'raw', vertices: cut(raw, 10, 7) }), 'vertex 1 binds bone index 7, which is not in the bone list'],
      ['a fractional mesh index', rigWith({ type: 'mesh', image: 'block.png', ...quad, boneIndexing: 'raw', vertices: cut(raw, 1, 0.5) }), 'vertex 0 binds bone index 0.5, which is not in the bone list'],
      ['a bounding-box index past the bone list', rigWith({ type: 'mesh', image: 'block.png', ...quad, boneIndexing: 'raw', vertices: raw }, { type: 'boundingbox', vertexCount: 3, boneIndexing: 'raw', vertices: cut(boxRaw, 6, 9) }), 'vertex 1 binds bone index 9, which is not in the bone list'],
      ['a clipping index past the bone list', rigWith({ type: 'mesh', image: 'block.png', ...quad, boneIndexing: 'raw', vertices: raw }, { type: 'clipping', vertexCount: 3, boneIndexing: 'raw', vertices: cut(boxRaw, 6, 9) }), 'vertex 1 binds bone index 9, which is not in the bone list'],
      // A path with `lengths` stated was the case nothing refused at compile: only the measurement of an omitted
      // `lengths` decoded the run, so the stated one went to `A33`. The omitted one is planted beside it.
      ['a path index past the bone list, lengths stated', rigWith({ type: 'mesh', image: 'block.png', ...quad, boneIndexing: 'raw', vertices: raw }, { type: 'path', vertexCount: 6, lengths: [1, 2], boneIndexing: 'raw', vertices: pathRaw(9) }), 'vertex 1 binds bone index 9, which is not in the bone list'],
      ['a path index past the bone list, lengths measured', rigWith({ type: 'mesh', image: 'block.png', ...quad, boneIndexing: 'raw', vertices: raw }, { type: 'path', vertexCount: 6, boneIndexing: 'raw', vertices: pathRaw(9) }), 'vertex 1 binds bone index 9, which is not in the bone list'],
      ['a mesh bone count of 0', rigWith({ type: 'mesh', image: 'block.png', ...quad, boneIndexing: 'raw', vertices: [0, ...raw] }), 'the raw weighted run has a bone count of 0 at index 0'],
      ['a truncated mesh run', rigWith({ type: 'mesh', image: 'block.png', ...quad, boneIndexing: 'raw', vertices: raw.slice(0, -2) }), 'the raw weighted run is truncated — vertex 3 claims 2 bone(s) and the array ends first'],
      ['a mesh run one vertex short', rigWith({ type: 'mesh', image: 'block.png', ...quad, boneIndexing: 'raw', vertices: raw.slice(0, 23) }), 'the raw weighted run decodes to 3 vertices but there are 4 uv pairs'],
    ];
    for (const [label, plant, expected] of plants) {
      try {
        compileProbe(plant);
        probes.push(`${label}: compiled`);
      } catch (err) {
        if (!(err instanceof CompileError) || !(err as Error).message.includes(expected)) probes.push(`${label}: refused as "${(err as Error).message}"`);
      } finally {
        rmSync(plant.dir, { recursive: true, force: true });
      }
    }
    const held = probes.length === 0;
    say(
      'MV04_AN_AUTHORED_RAW_RUN_IS_DECODED_TO_NAMES_ONCE_AND_EMITTED_AS_STATED',
      held,
      probeDetail(held, probes, `a raw mesh run and a raw bounding-box run over [root, block], two bones a vertex where it can, decode to bindings naming both bones and emit number for number as stated; ${plants.length} runs the model cannot hold — an index past the list on each of the four kinds (a path with its \`lengths\` stated and with them measured), a fractional one, a bone count of 0, a truncated run, a run one vertex short — are each refused by name at compile`),
      'issue #917: `"boneIndexing": "raw"` is decoded against the model\'s bone order at intake, so the emitter writing indexes from that order reproduces the stated run; before it, a mesh or polygon index off the end compiled and was left to `A20` or `A33` at the gate',
    );
  }

  // --- MV05: each kind emits its keys in its builder's order --
  {
    const probes: string[] = [];
    const indexOf = boneIndexOf([{ name: 'root' }, { name: 'b' }]);
    const run: ModelVertices = { weighted: true, bindings: [[{ bone: 'b', x: 1, y: 2, weight: 1 }]] };
    // Each record built in REVERSE key order, so an emitter copying the input's order would fail.
    const mesh: ModelMeshAttachment = { sequence: { count: 2 }, height: 5, width: 4, edges: [0, 2], hull: 1, vertices: run, triangles: [0, 0, 0], uvs: [0, 0], color: 'ff0000ff', path: 'art', name: 'full', kind: 'mesh' };
    const box: ModelBoundingBoxAttachment = { editorColor: '00ff00ff', vertices: run, vertexCount: 1, name: 'box', kind: 'boundingbox' };
    const clip: ModelClippingAttachment = { editorColor: '0000ffff', vertices: run, vertexCount: 1, inverse: true, convex: true, end: 's', name: 'clip', kind: 'clipping' };
    const path: ModelPathAttachment = { editorColor: 'ff00ffff', lengths: [5], vertices: run, vertexCount: 1, constantSpeed: false, closed: true, name: 'p', kind: 'path' };
    const cases: Array<[string, Record<string, unknown>, string]> = [
      ['mesh', emitMesh(mesh, indexOf) as unknown as Record<string, unknown>, '{"name":"full","type":"mesh","path":"art","color":"ff0000ff","uvs":[0,0],"triangles":[0,0,0],"vertices":[1,1,1,2,1],"hull":1,"edges":[0,2],"width":4,"height":5,"sequence":{"count":2}}'],
      ['boundingbox', emitBoundingBox(box, indexOf) as unknown as Record<string, unknown>, '{"name":"box","type":"boundingbox","vertexCount":1,"vertices":[1,1,1,2,1],"color":"00ff00ff"}'],
      ['clipping', emitClipping(clip, indexOf) as unknown as Record<string, unknown>, '{"name":"clip","type":"clipping","end":"s","convex":true,"inverse":true,"vertexCount":1,"vertices":[1,1,1,2,1],"color":"0000ffff"}'],
      ['path', emitPath(path, indexOf) as unknown as Record<string, unknown>, '{"name":"p","type":"path","closed":true,"constantSpeed":false,"vertexCount":1,"vertices":[1,1,1,2,1],"lengths":[5],"color":"ff00ffff"}'],
    ];
    let mutantsSeen = 0;
    for (const [kind, emitted, expected] of cases) {
      const text = JSON.stringify(emitted);
      if (text !== expected) probes.push(`${kind} emitted ${text}`);
      // The mutant: `name` inserted after `type` rather than before it. No row lists `name`,
      // so the key-order pass cannot put it back: insertion order IS the bytes.
      const mutant: Record<string, unknown> = {};
      for (const [key, value] of Object.entries(emitted)) {
        if (key === 'name') continue;
        mutant[key] = value;
        if (key === 'type') mutant.name = emitted.name;
      }
      if (attachmentAsFileText(emitted) === attachmentAsFileText(mutant)) probes.push(`${kind}: a constructor that put \`name\` after \`type\` wrote the same file text, so this control cannot see an order`);
      else mutantsSeen++;
    }
    const held = probes.length === 0;
    say(
      'MV05_EACH_VERTEX_KIND_EMITS_ITS_KEYS_IN_ITS_BUILDERS_ORDER',
      held,
      probeDetail(held, probes, `a mesh, bounding box, clipping polygon and path carrying every key, each built in reverse key order, emit exactly the text their builders wrote before issue #917 (\`name\` first, then \`type\`, then each builder's own order); for all ${mutantsSeen} kinds a mutant with \`name\` after \`type\` still differs after both passes`),
      'issue #917: for a key the key-order table does not list — every attachment\'s `name`, a mesh\'s `path`, `color` and `sequence`, a clipping\'s `convex` and `inverse`, all of a path\'s — the constructor\'s insertion order is the byte contract (docs/COMPILED_MODEL.md §3); the nineteen recipes carry none of those keys on a vertex attachment, so only this text holds them',
    );
  }
}
