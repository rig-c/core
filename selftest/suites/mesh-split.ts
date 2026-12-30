import { readFileSync, mkdtempSync, existsSync } from 'node:fs';
import { join, relative } from 'node:path';
import { harnessTemp } from '../support/harness-temp.ts';
import { reportCase, probeDetail } from '../support/report.ts';
import { runCli } from '../support/run-cli.ts';
import { type SplitRecord, SPLIT_SPEC, pieceSlotName, type SplitPlant, splitMesh } from '../../src/meshsplit.ts';
import { PROTOCOL_FPS } from '../../src/render.ts';
import { parseRigSpec } from '../../src/rig.ts';
import { SPLIT_PLATE, splitProbeSpecs, writeSplitProbe, parsedSplitProbe, writeSplitProposal, type Subject } from './mesh-split/fixture.ts';
import { splitBarFaults } from './mesh-split/pose.ts';
import { splitPartitionFaults } from './mesh-split/partition.ts';
import { checkSplitEdges } from './mesh-split/edges.ts';
import { checkSplitCli } from './mesh-split/cli.ts';

function runMeshSplitSuite(): number {
  console.log('\n── mesh-split: one authored mesh\'s pieces, proposed as one mesh each (issue #1414) ──');
  let bad = 0;
  const say = (name: string, ok: boolean, detail: string, why: string): void => {
    bad += reportCase(name, ok, detail, why);
  };
  const work = mkdtempSync(join(harnessTemp(), 'rigc-split-'));
  const ENCODINGS = [
    { label: 'weighted', weighted: true },
    { label: 'unweighted', weighted: false },
  ] as const;
  const subjects: Subject[] = ENCODINGS.map(({ label, weighted }) => {
    const pre: string[] = [];
    const bridged = writeSplitProbe(join(work, label, 'bridged'), { bridged: true, weighted });
    const originalOut = join(work, label, 'bridged-out');
    const built = runCli(['build', '--rig', bridged.rig, '--motion', bridged.motion, '--out', originalOut]);
    if (built.status !== 0) pre.push(`${label}: the bridged original did not build (exit ${String(built.status)}): ${(built.stdout + built.stderr).trim().slice(-300)}`);
    const islands = writeSplitProbe(join(work, label, 'islands'), { bridged: false, weighted });
    const proposalDir = join(work, label, 'proposal');
    const split = runCli(['split', '--rig', islands.rig, '--motion', islands.motion, '--slot', 'legs', '--out', proposalDir]);
    if (split.status !== 0) pre.push(`${label}: rigc split exited ${String(split.status)}: ${(split.stdout + split.stderr).trim().slice(-300)}`);
    return { label, weighted, originalOut, islands, proposalDir, split, pre };
  });
  const recordOf = (s: Subject): SplitRecord | null => (s.pre.length > 0 ? null : (JSON.parse(readFileSync(join(s.proposalDir, 'split.json'), 'utf8')) as SplitRecord));

  // --- SPL01: Bar 1 — the pieces partition the original's vertices and triangles one to one ---
  {
    const probes: string[] = [];
    const said: string[] = [];
    for (const s of subjects) {
      probes.push(...s.pre);
      const record = recordOf(s);
      if (record === null) continue;
      const specs = splitProbeSpecs({ bridged: false, weighted: s.weighted });
      const mesh = (specs.rig as { skins: { default: { legs: { legs: { uvs: number[]; triangles: number[] } } } } }).skins.default.legs.legs;
      const proposal = parseRigSpec(JSON.parse(readFileSync(join(s.proposalDir, 'rig.json'), 'utf8')), `${s.label} proposal`);
      if (record.spec !== SPLIT_SPEC) probes.push(`${s.label}: split.json declares ${JSON.stringify(record.spec)}`);
      probes.push(...splitPartitionFaults(record, mesh, proposal, s.label));
      const want = [pieceSlotName('legs', 1), pieceSlotName('legs', 2)];
      if (JSON.stringify(record.pieces.map((p) => p.slot)) !== JSON.stringify(want)) probes.push(`${s.label}: pieces in slots [${record.pieces.map((p) => p.slot).join(', ')}], required [${want.join(', ')}]`);
      // Piece 1 is the right leg (its triangles are listed first) and keeps its order; piece 2 is renumbered outline first.
      if (JSON.stringify(record.pieces.map((p) => p.renumbered)) !== '[false,true]') probes.push(`${s.label}: renumbered ${JSON.stringify(record.pieces.map((p) => p.renumbered))}, required [false, true] — the right leg's ascending order is its outline, the left leg's is not`);
      const slots = proposal.slots.map((x) => x.name).join(', ');
      if (slots !== 'body, legs, legs_2') probes.push(`${s.label}: the proposal's slots are [${slots}], required [body, legs, legs_2] — the new slot directly after the original`);
      said.push(`${s.label}: ${record.pieces.map((p) => `"${p.slot}" ${p.vertices.length} vertices / ${p.triangles.length} triangles (hull ${p.hull}${p.renumbered ? ', renumbered' : ''})`).join(' + ')} of ${record.vertices} / ${record.triangles}`);
    }
    const ok = probes.length === 0;
    say(
      'SPL01_THE_PIECES_PARTITION_THE_MESH_ONE_TO_ONE',
      ok,
      probeDetail(ok, probes.slice(0, 12), `${said.join('; ')} — every original vertex and triangle in exactly one piece, each piece's uvs the original's at the vertices its record names, each triangle mapping back to the original's vertex for vertex in its winding; the new slot directly after "legs"`),
      'issue #1414 bar 1: a split is a renumbering, so the record of where each vertex and triangle went has to account for every one of them once',
    );
  }

  // --- SPL02: Bar 1 — every proposal builds green and poses as the original, on both posers, to the bit ---
  const clean = new Map<string, string[]>();
  {
    const probes: string[] = [];
    const said: string[] = [];
    for (const s of subjects) {
      const record = recordOf(s);
      if (record === null) {
        probes.push(...s.pre);
        continue;
      }
      const reading = splitBarFaults(s.originalOut, { rig: join(s.proposalDir, 'rig.json'), motion: join(s.proposalDir, 'motion.json') }, join(work, s.label, 'proposal-out'), record, s.label);
      clean.set(s.label, reading.faults);
      probes.push(...reading.faults);
      said.push(`${s.label}: ${reading.figures}`);
    }
    const ok = probes.length === 0;
    say(
      'SPL02_THE_SPLIT_BUILDS_GREEN_AND_POSES_AS_THE_ORIGINAL_ON_BOTH_POSERS',
      ok,
      probeDetail(ok, probes.slice(0, 12), `both proposals build green, and posed against the bridged original — the setup pose and "walk" and "blink" at ${PROTOCOL_FPS} and 60 fps, deform keys, colour and the hidden quarter second included — every piece vertex sits where its original vertex sits and every other slot is unchanged, at tolerance 0 on the core and on spine-core (${said.join('; ')})`),
      'issue #1414 bar 1: the split may change which slot draws a vertex and nothing about where it is — deleting the bridge moved no vertex, so the bridged mesh is the original every frame is held to',
    );
  }

  // --- SPL03: the compile refusal of a mesh in pieces names the command; one in one piece does not ---
  {
    const probes: string[] = [];
    const s = subjects[0];
    const islands = runCli(['build', '--rig', s.islands.rig, '--motion', s.islands.motion, '--out', join(work, 'islands-out')]);
    const text = islands.stdout + islands.stderr;
    if (islands.status !== 1) probes.push(`the two-island probe built with exit ${String(islands.status)}, required 1`);
    if (!text.includes("the triangles' outline is not one closed loop")) probes.push('the two-island refusal does not say the outline is not one closed loop');
    if (!text.includes('the triangles are 2 pieces that share no vertex') || !text.includes('`rigc split --rig <rig> --motion <motion> --slot legs --attachment legs --out <dir>`')) {
      probes.push(`the two-island refusal does not name the pieces and the command: ${JSON.stringify(text.split('\n').find((l) => l.includes('compile error')) ?? '')}`);
    }
    // A pinch: one piece, refused for its outline, and the pointer is not printed — splitting would not fix it.
    const pinched = writeSplitProbe(join(work, 'pinched'), { bridged: true, weighted: false }, (specs) => {
      const mesh = (specs.rig as { skins: { default: { legs: { legs: { uvs: number[]; vertices: number[]; triangles: number[] } } } } }).skins.default.legs.legs;
      // Two new vertices beyond the right edge and one triangle meeting the mesh at vertex 6 alone.
      mesh.uvs.push(94 / SPLIT_PLATE.width, 26 / SPLIT_PLATE.height, 94 / SPLIT_PLATE.width, 38 / SPLIT_PLATE.height);
      mesh.vertices.push(46, -2, 46, -14);
      mesh.triangles.push(6, 18, 19);
    });
    const pinch = runCli(['build', '--rig', pinched.rig, '--motion', pinched.motion, '--out', join(work, 'pinched-out')]);
    const pinchText = pinch.stdout + pinch.stderr;
    if (pinch.status !== 1 || !pinchText.includes('not one closed loop')) probes.push(`the pinched probe exited ${String(pinch.status)} without the outline refusal: ${pinchText.trim().slice(-300)}`);
    if (pinchText.includes('rigc split')) probes.push('the pinched probe (one piece) is pointed at rigc split, which would not fix it');
    const ok = probes.length === 0;
    say(
      'SPL03_A_MESH_IN_PIECES_IS_REFUSED_NAMING_THE_SPLIT_AND_A_PINCH_IS_NOT',
      ok,
      probeDetail(ok, probes, 'the two-island probe is refused at compile, exit 1, with the outline sentence, "the triangles are 2 pieces that share no vertex" and the split command for its slot and placeholder; a pinched one-piece mesh is refused with the outline sentence and no pointer'),
      'issue #1414: the polisher met the refusal and scripted the split by hand — the refusal is where the next author learns the command exists, and only where it would fix the mesh',
    );
  }

  // --- SPL04: Bar 2 — a mesh of one piece gets a named line and no output ---
  {
    const probes: string[] = [];
    const bridged = join(work, subjects[0].label, 'bridged');
    const out = join(work, 'one-piece');
    const run = runCli(['split', '--rig', join(bridged, 'rig.json'), '--motion', join(bridged, 'motion.json'), '--slot', 'legs', '--out', out]);
    const line = run.stdout.split('\n').find((l) => l.startsWith('rigc split: ')) ?? '';
    if (run.status !== 0) probes.push(`exited ${String(run.status)}, required 0: ${(run.stdout + run.stderr).trim().slice(-300)}`);
    if (!line.includes('skin "default" slot "legs" attachment "legs" is one piece') || !line.includes('nothing to split, and nothing written')) probes.push(`the line is ${JSON.stringify(line)}`);
    if (existsSync(out)) probes.push(`${out} exists after a run with nothing to split`);
    if (run.stdout.includes('rigc: wrote')) probes.push('the run printed a wrote line');
    const ok = probes.length === 0;
    say(
      'SPL04_ONE_PIECE_IS_NAMED_AND_NOTHING_IS_WRITTEN',
      ok,
      probeDetail(ok, probes, `the bridged probe exits 0 with ${JSON.stringify(line)}, and --out is never created`),
      'issue #1414 bar 2: one piece is a correct mesh, not a failure — and a proposal identical to its input would be a file to diff for nothing',
    );
  }

  // --- SPL05: Bar 2 — an unknown slot, attachment or skin is refused by name, and nothing is written ---
  {
    const probes: string[] = [];
    const s = subjects[0];
    const missing = join(work, 'no-such.motion.json');
    const cases: Array<[string[], string, string?]> = [
      [['--slot', 'leggs'], 'the rig spec declares no slot "leggs"; it declares "body", "legs"'],
      [['--slot', 'legs', '--attachment', 'leg'], 'slot "legs" in skin "default" has no attachment "leg"; it has "legs"'],
      [['--slot', 'legs', '--skin', 'alt'], 'the rig spec declares no skin "alt"; it declares "default"'],
      [['--slot', 'body'], 'slot "body" in skin "default" holds 0 mesh(es) (none) among "body"; name the one to split with --attachment'],
      [['--slot', 'legs'], `--motion ${missing}: no file there`, missing],
    ];
    const read: string[] = [];
    cases.forEach(([args, want, motion], i) => {
      const out = join(work, `unknown-${i}`);
      const run = runCli(['split', '--rig', s.islands.rig, '--motion', motion ?? s.islands.motion, ...args, '--out', out]);
      if (run.status !== 2 || !run.stderr.includes(`rigc split: ${want}`)) probes.push(`${args.join(' ')}: exit ${String(run.status)}, ${JSON.stringify(run.stderr.trim().slice(0, 300))}, required exit 2 and ${JSON.stringify(want)}`);
      if (existsSync(out)) probes.push(`${args.join(' ')}: ${out} was created`);
      read.push(motion === undefined ? args.join(' ') : '--motion <a path with no file>');
    });
    const ok = probes.length === 0;
    say(
      'SPL05_AN_UNKNOWN_SLOT_ATTACHMENT_SKIN_OR_FILE_IS_REFUSED_BY_NAME',
      ok,
      probeDetail(ok, probes, `${read.map((r) => JSON.stringify(r)).join(', ')}: each exit 2, the name it asked for and the names the specs hold, nothing written`),
      'issue #1414 bar 2: the slot and the placeholder are the whole of the invocation, and a miss that guessed the nearest name would split a mesh nobody asked about',
    );
  }

  // --- SPL06 / SPL07: Bar 3 — each plausible wrong renumbering is red by Bar 1's own reading ---
  for (const [code, plant, what] of [
    ['SPL06_A_RENUMBERING_OFF_BY_ONE_IS_RED', { offByOne: true }, 'the vertex data placed one position along from where the record says'],
    ['SPL07_A_DEFORM_KEY_LEFT_UNRENUMBERED_IS_RED', { deformUnrenumbered: true }, 'every deform key copied to every piece as it stood'],
  ] as const satisfies ReadonlyArray<readonly [string, SplitPlant, string]>) {
    const probes: string[] = [];
    const red: string[] = [];
    for (const s of subjects) {
      const before = clean.get(s.label);
      if (before === undefined || before.length > 0) {
        probes.push(`${s.label}: the unplanted reading is not green (${before?.[0] ?? 'not run'}), so a red plant would prove nothing`);
        continue;
      }
      const parsed = parsedSplitProbe({ bridged: false, weighted: s.weighted });
      const dir = join(work, s.label, `plant-${code.slice(0, 5)}`);
      const result = splitMesh({ ...parsed, slot: 'legs', images: `${relative(dir, join(work, s.label, 'islands'))}/` }, plant);
      if (result.kind !== 'split') {
        probes.push(`${s.label}: the planted split answered "${result.kind}"`);
        continue;
      }
      const proposal = writeSplitProposal(dir, result.rig, result.motion, result.record);
      if (plant.offByOne === true) {
        // SPL01's reader, too: the record and the data it describes no longer agree, so the partition is red before anything is posed.
        const mesh = (splitProbeSpecs({ bridged: false, weighted: s.weighted }).rig as { skins: { default: { legs: { legs: { uvs: number[]; triangles: number[] } } } } }).skins.default.legs.legs;
        const partition = splitPartitionFaults(result.record, mesh, result.rig, `${s.label} planted`);
        if (partition.length === 0) probes.push(`${s.label}: SPL01's partition reader finds nothing wrong with the planted proposal`);
        else red.push(`${s.label}, SPL01's reader: ${partition[0]}`);
      }
      const reading = splitBarFaults(s.originalOut, proposal, join(dir, 'out'), result.record, `${s.label} planted`);
      if (reading.faults.length === 0) probes.push(`${s.label}: ${JSON.stringify(plant)} planted and the proposal still builds green and poses as the original`);
      else {
        // Both plants build, so the pose reading is what sees them — and it has to, on each poser.
        const blind = ['core', 'spine-core'].filter((poser) => !reading.faults.some((f) => f.startsWith(`${s.label} planted, ${poser}: `)));
        if (blind.length > 0) probes.push(`${s.label}: the plant is red (${reading.faults[0]}) but not by the pose reading on ${blind.join(' and ')}`);
        red.push(`${s.label}: ${reading.faults[0]}`);
      }
    }
    const ok = probes.length === 0;
    say(
      code,
      ok,
      probeDetail(ok, probes, `${what}, planted into splitMesh, builds and goes red by the pose reading on both posers and both encodings — ${red.join('; ')}`),
      'issue #1414 bar 3: the two ways a hand split goes wrong are a renumbering one off and a deform key that was not renumbered, and the bar 1 reading has to see both',
    );
  }

  checkSplitEdges(work, subjects, say);
  checkSplitCli(work, say);
  return bad;
}

export { runMeshSplitSuite };
