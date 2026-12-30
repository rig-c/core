import { splitPartitionFaults } from './partition.ts';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { type reportCase, probeDetail } from '../../support/report.ts';
import { runCli } from '../../support/run-cli.ts';
import { type SplitRecord, splitMesh, SplitError, meshPieces } from '../../../src/meshsplit.ts';
import { type RigSpec, parseRigSpec, type RigAttachment } from '../../../src/rig.ts';
import { type MotionSpec } from '../../../src/types.ts';
import { SPLIT_PLATE, splitProbeSpecs, writeSplitProbe, parsedSplitProbe, type Subject } from './fixture.ts';
import { splitBarFaults } from './pose.ts';

export function checkSplitEdges(work: string, subjects: Subject[], say: (...args: Parameters<typeof reportCase>) => void): void {
  // --- SPL08: what the split cannot carry is refused by name, before anything is written ---
  {
    const probes: string[] = [];
    type Edit = (spec: { rig: RigSpec; motion: MotionSpec }) => void;
    const legsOf = (rig: RigSpec): Record<string, RigAttachment> => (rig.skins?.default as Record<string, Record<string, RigAttachment>>).legs;
    const cases: Array<{ label: string; edit: Edit; attachment?: string; slot?: string; status: 1 | 2; want: string }> = [
      { label: 'a derived name already taken', edit: ({ rig }) => rig.slots.push({ name: 'legs_2', bone: 'hip' }), status: 1, want: 'piece 2\'s slot would be "legs_2", which the rig spec already declares' },
      { label: 'the slot filled in another skin', edit: ({ rig }) => Object.assign(rig.skins ?? {}, { alt: { legs: { legs: { image: 'legs.png' } } } }), status: 1, want: 'skin "alt" also fills slot "legs"' },
      { label: 'a draw-order key naming the slot', edit: ({ motion }) => (motion.animations.walk.drawOrder = [{ t: 0.5, offsets: [{ slot: 'legs', offset: -1 }] }]), status: 1, want: 'animation "walk" moves slot "legs" in its draw order at t=0.5' },
      { label: 'a transform deform key', edit: ({ motion }) => motion.animations.walk.deform?.[0].keys.push({ t: 2, transform: { kind: 'affine', scale: [1, 1] } }), status: 1, want: 'states a "affine" transform, which is evaluated over the whole attachment\'s geometry' },
      {
        label: 'a slot-property track on a group holding the slot',
        edit: ({ motion }) => {
          motion.groups = { lower: ['legs'] };
          motion.animations.walk.tracks.push({ group: 'lower', property: 'alpha', keys: [{ t: 0, v: [1] }, { t: 2, v: [1] }] });
        },
        status: 1,
        want: 'animation "walk" keys "alpha" on group "lower", which holds slot "legs"',
      },
      { label: 'a sequence timeline on the attachment', edit: ({ motion }) => (motion.animations.walk.sequence = [{ slot: 'legs', attachment: 'legs', keys: [{ t: 0 }] }]), status: 1, want: 'animation "walk" keys a sequence on skin "default" slot "legs" attachment "legs"' },
      {
        label: 'a linked mesh borrowing the mesh',
        edit: ({ rig }) => {
          rig.slots.push({ name: 'shadow', bone: 'hip' });
          Object.assign(rig.skins?.default ?? {}, { shadow: { shade: { type: 'linkedmesh', source: 'legs', slot: 'legs', image: 'legs.png' } } });
        },
        status: 1,
        want: 'skin "default" slot "shadow" attachment "shade" is a linked mesh borrowing this mesh\'s geometry',
      },
      {
        label: 'a clip ending at the slot',
        edit: ({ rig }) => {
          rig.slots.unshift({ name: 'mask', bone: 'hip' });
          Object.assign(rig.skins?.default ?? {}, { mask: { clip: { type: 'clipping', vertexCount: 3, vertices: [0, 0, 10, 0, 0, 10], end: 'legs' } } });
        },
        status: 1,
        want: 'skin "default" slot "mask" attachment "clip" is a clip whose range ends at slot "legs"',
      },
      { label: 'a generated mesh', edit: ({ rig }) => (legsOf(rig).legs = { type: 'mesh', image: 'legs.png', generator: { kind: 'contour' } } as unknown as RigAttachment), status: 1, want: 'is built by a "contour" generator' },
      { label: 'a region', edit: () => undefined, slot: 'body', attachment: 'body', status: 1, want: 'skin "default" slot "body" attachment "body" is a "region" attachment; only a mesh has triangles to split' },
      { label: 'fromVertex over a two-bone vertex', edit: ({ motion }) => motion.animations.walk.deform?.[0].keys.push({ t: 2, fromVertex: 0, vertices: [1, 1] }), status: 1, want: '"fromVertex" counts VERTICES, and this attachment is weighted — vertex 0 has 2 of them' },
      { label: 'a run past the array', edit: ({ motion }) => motion.animations.walk.deform?.[0].keys.push({ t: 2, offset: 46, vertices: [1, 1, 1, 1] }), status: 1, want: 'the run starts at deform index 46 and is 4 long, which ends at 50; skin "default" slot "legs" attachment "legs"\'s deform array is 48 long' },
      {
        label: 'stated edges joining two pieces',
        edit: ({ rig }) => Object.assign(legsOf(rig).legs, { edges: [0, 6] }),
        status: 1,
        want: 'stated edge 0 joins vertex 0 (piece 2) to vertex 3 (piece 1)',
      },
      {
        label: 'a piece with a pinch',
        edit: ({ rig }) => {
          const mesh = legsOf(rig).legs as unknown as { uvs: number[]; weights: Array<Array<{ bone: string; x: number; y: number; weight: number }>>; triangles: number[] };
          mesh.uvs.push(94 / SPLIT_PLATE.width, 26 / SPLIT_PLATE.height, 94 / SPLIT_PLATE.width, 38 / SPLIT_PLATE.height);
          mesh.weights.push([{ bone: 'leg_r', x: 22, y: -2, weight: 1 }], [{ bone: 'leg_r', x: 22, y: -14, weight: 1 }]);
          mesh.triangles.push(6, 18, 19);
        },
        status: 1,
        want: 'piece 1 (vertices [3, 4, 5, 6, 7, 8, 9, 16, 17, 18, 19]) is not one mesh either: the triangles\' outline is not one closed loop',
      },
    ];
    for (const c of cases) {
      const parsed = parsedSplitProbe({ bridged: false, weighted: true });
      c.edit(parsed);
      let thrown: unknown = null;
      try {
        splitMesh({ ...parsed, slot: c.slot ?? 'legs', ...(c.attachment === undefined ? {} : { attachment: c.attachment }) });
      } catch (err) {
        thrown = err;
      }
      if (!(thrown instanceof SplitError)) probes.push(`${c.label}: ${thrown === null ? 'split, unrefused' : `threw ${String(thrown)}`}`);
      else if (thrown.status !== c.status || !thrown.message.includes(c.want)) probes.push(`${c.label}: status ${thrown.status}, ${JSON.stringify(thrown.message.slice(0, 400))}; required status ${c.status} and ${JSON.stringify(c.want)}`);
    }
    // And through the CLI: an --out that holds anything — the specs' own directory first among them.
    const s = subjects[0];
    const own = runCli(['split', '--rig', s.islands.rig, '--motion', s.islands.motion, '--slot', 'legs', '--out', dirname(s.islands.rig)]);
    if (own.status !== 2 || !own.stderr.includes('the proposal is written into an absent or empty directory only')) probes.push(`--out at the specs' own directory: exit ${String(own.status)}, ${JSON.stringify(own.stderr.trim().slice(0, 300))}`);
    const ok = probes.length === 0;
    say(
      'SPL08_WHAT_THE_SPLIT_CANNOT_CARRY_IS_REFUSED_BY_NAME',
      ok,
      probeDetail(ok, probes.slice(0, 12), `${cases.length} refusals, each a SplitError with its status and its sentence: ${cases.map((c) => c.label).join(', ')}; and an --out that holds the specs themselves is refused, exit 2`),
      'issue #1414: each of these needs a decision the spec does not state — which skin, where the new slots go in time, how a model evaluated over the whole attachment divides — so it is named rather than guessed',
    );
  }

  // --- SPL09: the specs read are byte-identical after every run, and a second split writes the same bytes ---
  {
    const probes: string[] = [];
    const s = subjects[0];
    const sha = (path: string): string => createHash('sha256').update(readFileSync(path)).digest('hex');
    const fresh = splitProbeSpecs({ bridged: false, weighted: true });
    if (readFileSync(s.islands.rig, 'utf8') !== `${JSON.stringify(fresh.rig, null, 2)}\n`) probes.push('the two-island rig spec changed on disk');
    if (readFileSync(s.islands.motion, 'utf8') !== `${JSON.stringify(fresh.motion, null, 2)}\n`) probes.push('the two-island motion spec changed on disk');
    // Beside the first proposal, at its depth: `images` is restated from --out, so a proposal written elsewhere differs there by design.
    const again = join(work, s.label, 'again');
    const run = runCli(['split', '--rig', s.islands.rig, '--motion', s.islands.motion, '--slot', 'legs', '--out', again]);
    if (run.status !== 0) probes.push(`the second split exited ${String(run.status)}`);
    else for (const file of ['rig.json', 'motion.json', 'split.json']) if (sha(join(again, file)) !== sha(join(s.proposalDir, file))) probes.push(`${file} differs between two splits of the same specs`);
    // The in-process answer is the file: what splitMesh hands back is what the CLI wrote, but for `images`.
    const parsed = parsedSplitProbe({ bridged: false, weighted: true });
    const result = splitMesh({ ...parsed, slot: 'legs', images: './' });
    if (result.kind === 'split' && JSON.stringify(result.record) !== JSON.stringify(JSON.parse(readFileSync(join(again, 'split.json'), 'utf8')))) probes.push('splitMesh\'s record is not the split.json the CLI wrote');
    if (meshPieces(18, [0, 1, 2, 3, 4, 5]).pieces.length !== 2 || meshPieces(4, [0, 1, 2, 2, 3, 0]).pieces.length !== 1) probes.push('meshPieces counts two disjoint triangles or two sharing an edge wrongly');
    const ok = probes.length === 0;
    say(
      'SPL09_THE_SPECS_ARE_UNTOUCHED_AND_A_SECOND_SPLIT_IS_THE_SAME_BYTES',
      ok,
      probeDetail(ok, probes, 'after every run above the two-island specs are the bytes the probe wrote; a second split of them writes rig.json, motion.json and split.json byte-identical to the first; and the record splitMesh returns is the one the CLI wrote'),
      'issue #1414: nothing is applied to the author\'s files — and a proposal that changed between two runs of the same input could not be reviewed against itself',
    );
  }

  // --- SPL10: a vertex no triangle names is dropped, by name, and the rest still poses as the original ---
  {
    const probes: string[] = [];
    const s = subjects[0];
    const dir = join(work, 'orphan');
    const orphan = writeSplitProbe(dir, { bridged: false, weighted: true }, (specs) => {
      const mesh = (specs.rig as { skins: { default: { legs: { legs: { uvs: number[]; weights: unknown[] } } } } }).skins.default.legs.legs;
      mesh.uvs.push(48 / SPLIT_PLATE.width, 32 / SPLIT_PLATE.height);
      mesh.weights.push([{ bone: 'hip', x: 0, y: -8, weight: 1 }]);
    });
    const out = join(dir, 'proposal');
    const run = runCli(['split', '--rig', orphan.rig, '--motion', orphan.motion, '--slot', 'legs', '--out', out]);
    let figures = '';
    if (run.status !== 0) probes.push(`split exited ${String(run.status)}: ${(run.stdout + run.stderr).trim().slice(-300)}`);
    else {
      const record = JSON.parse(readFileSync(join(out, 'split.json'), 'utf8')) as SplitRecord;
      if (JSON.stringify(record.dropped) !== '[18]') probes.push(`the record drops ${JSON.stringify(record.dropped)}, required [18]`);
      if (!run.stdout.includes('dropped  1 vertex(es) no triangle names, [18]: no piece holds them and neither rig draws them')) probes.push('no dropped line names vertex 18');
      const specs = splitProbeSpecs({ bridged: false, weighted: true });
      const mesh = (specs.rig as { skins: { default: { legs: { legs: { uvs: number[]; triangles: number[] } } } } }).skins.default.legs.legs;
      const proposal = parseRigSpec(JSON.parse(readFileSync(join(out, 'rig.json'), 'utf8')), 'the orphan proposal');
      probes.push(...splitPartitionFaults(record, { uvs: [...mesh.uvs, 48 / SPLIT_PLATE.width, 32 / SPLIT_PLATE.height], triangles: mesh.triangles }, proposal, 'orphan'));
      const reading = splitBarFaults(s.originalOut, { rig: join(out, 'rig.json'), motion: join(out, 'motion.json') }, join(dir, 'out'), record, 'orphan');
      probes.push(...reading.faults);
      figures = reading.figures;
    }
    const ok = probes.length === 0;
    say(
      'SPL10_A_VERTEX_NO_TRIANGLE_NAMES_IS_DROPPED_BY_NAME',
      ok,
      probeDetail(ok, probes, `vertex 18, in no triangle, is in no piece and named on a dropped line and in the record; the 18 others partition as before, and the proposal builds green and poses as the bridged original (${figures})`),
      'issue #1414: deleting the bridge can leave a vertex only the bridge used; it draws nothing in either rig, and no piece can hold it and still build',
    );
  }

  // --- SPL11: pieces whose triangles interleave in the list are named, because the split draws each whole ---
  {
    const probes: string[] = [];
    const ORDER = 'order    piece 2\'s triangle';
    const lines = (edit: (mesh: { triangles: number[] }) => void): string[] => {
      const parsed = parsedSplitProbe({ bridged: false, weighted: true });
      edit((parsed.rig.skins?.default as Record<string, Record<string, RigAttachment>>).legs.legs as unknown as { triangles: number[] });
      const result = splitMesh({ ...parsed, slot: 'legs' });
      return result.kind === 'split' ? result.lines : [`answered ${result.kind}`];
    };
    const blocks = lines(() => undefined);
    // Move the left leg's first triangle (index 8, after the right leg's 8) to the front of the list: piece order
    // flips (the left leg is now triangles 0 and 9-15), and the right leg — piece 2 — has its first, 1, before 15.
    const interleaved = lines((mesh) => {
      const t = mesh.triangles.splice(24, 3);
      mesh.triangles.splice(0, 0, ...t);
    });
    if (blocks.some((l) => l.startsWith(ORDER))) probes.push(`the probe lists each piece's triangles together and still prints ${JSON.stringify(blocks.find((l) => l.startsWith(ORDER)))}`);
    const line = interleaved.find((l) => l.startsWith(ORDER));
    if (line === undefined || !line.includes('piece 2\'s triangle 1 is listed before triangle 15 of an earlier piece')) probes.push(`the interleaved list prints ${JSON.stringify(line ?? null)}`);
    const ok = probes.length === 0;
    say(
      'SPL11_PIECES_WHOSE_TRIANGLES_INTERLEAVE_ARE_NAMED',
      ok,
      probeDetail(ok, probes, `with each leg's triangles together no order line; with one left-leg triangle moved to the front, ${JSON.stringify(line)}`),
      'issue #1414: Spine draws a mesh\'s triangles in list order and the split draws each piece whole, so where the original interleaved them the stacking can change — said, rather than left for a picture to find',
    );
  }
}
