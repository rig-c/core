import { MV_H } from '../../../support/mesh-quality-probes.ts';
import { probeDetail } from '../../../support/report.ts';
import {
  MeshReductionError, r6, SkinningCarry, skinningEnvelopeBone, skinningEnvelopeBonePlanted,
  validateReductionSkinning, writeMeshQualityReport,
  type BoneMotionRange, type EnvelopePlant, type MeasureRow, type MeshQualityReport,
  type SkinningEnvelope, type SkinningResidualInput, type SourceMesh,
} from '../../../../src/mesh.ts';
import { SK_A_WORLD, skBuild, skSource } from '../rigs.ts';
import type { compareContext } from '../strip.ts';
import type { SkinningHelpers } from './helpers.ts';

export function runRefusalAndCarry(
  context: ReturnType<typeof compareContext>,
  helpers: SkinningHelpers,
): void {
  const { dir, mcGuard, say } = context;
  const {
    skVariants, skAttachment, skStill, skRange, skChainOf, skReferenceChain,
    skEnvelope, skDeclared, skMeasure, skRow, skSaid, skDeformations, skCase,
  } = helpers;
    mcGuard('MQ200', () => {
      const probes: string[] = [];
      const source = skSource(() => ({ a: 0.5, b: 0.5 }));
      const declared = skDeclared(source, skEnvelope(skVariants[0].bones), 1e6);
      const baseline = skRow(skMeasure(source, declared));
      if (baseline?.state !== 'pass' || baseline.value !== 0) probes.push(`identity: ${skSaid(baseline)}`);
      for (const [shares, code] of [
        [[{ bone: 'a', weight: 1.25 }, { bone: 'b', weight: -0.25 }], 'SKINNING_WEIGHT_INVALID'],
        [[{ bone: 'a', weight: 0.9 }], 'SKINNING_WEIGHT_SUM'],
        [[], 'SKINNING_WEIGHT_SUM'],
        [[{ bone: 'other', weight: 1 }], 'SKINNING_BONE_NOT_DECLARED'],
      ] as const) {
        const candidate = { ...source, weights: [[...shares], ...source.weights!.slice(1)] };
        const report = skMeasure(candidate, declared);
        const row = skRow(report);
        if (row?.state !== 'refused' || row.value !== null || !row.reason?.startsWith(code) || !row.reason.includes('candidate vertex 0') || report.candidates[0].accepted) {
          probes.push(`${JSON.stringify(shares)}: ${skSaid(row)}, required ${code} at candidate vertex 0`);
        }
      }
      say(
        'MQ200_A_CLOSED_SUM_CANNOT_HIDE_A_NEGATIVE_CANDIDATE_SHARE',
        probes.length === 0,
        probeDetail(probes.length === 0, probes, 'identity 0, refused negative share at sum 1, short sum, empty bindings and undeclared bone at vertex 0'),
        'a large residual bound cannot make invalid weights admissible',
      );
    });

    mcGuard('MQ201', () => {
      const probes: string[] = [];
      const source = skSource(() => ({ a: 0.5, b: 0.5 }));
      const envelope = skEnvelope(skVariants[0].bones);
      const check = (path: string, read: () => unknown): void => {
        try {
          read();
          probes.push(`${path} was accepted`);
        } catch (err) {
          if (!(err instanceof MeshReductionError) || err.code !== 'REDUCE_INPUT_MISSING' || !err.message.includes(path)) probes.push(`${path}: ${err}`);
        }
      };
      for (const field of ['points', 'uvs', 'triangles', 'weights', 'binding'] as const) {
        const mesh = structuredClone(source);
        if (field === 'binding') delete mesh.weights![0][0];
        else delete mesh[field]![0];
        check('skinning.source.mesh.' + (field === 'binding' ? 'weights[0]' : field), () => skMeasure(source, skDeclared(mesh, envelope)));
      }
      for (const weight of [NaN, Infinity, -0.25]) {
        const mesh = { ...source, weights: [[{ bone: 'a', weight }], ...source.weights!.slice(1)] };
        check('skinning.source.mesh.weights[0]', () => skMeasure(source, skDeclared(mesh, envelope)));
      }
      check('skinning.source.mesh.uvs', () => skMeasure(source, skDeclared({ ...source, uvs: source.uvs.slice(1) }, envelope)));
      check('skinning.deform[0].keys[0]', () => skMeasure(source, skDeclared(source, envelope, 1, {
        deform: [{ animation: 'idle', attachment: skAttachment, keys: [{ time: NaN, kind: 'setup' }] }],
      })));
      check('referenceChain[0]', () => skinningEnvelopeBone({ referenceChain: new Array<BoneMotionRange>(1), chain: [skStill('b', [0, 0])] }));
      say(
        'MQ201_SKINNING_REJECTS_MISSING_SOURCE_ENTRIES_AND_UNREADABLE_BINDINGS_BY_PATH',
        probes.length === 0,
        probeDetail(probes.length === 0, probes, 'sparse points, UVs, triangles, weights, bindings and reference chain, odd UV count and invalid source weights all named'),
        'array length can stay correct while a vertex or a motion step is absent',
      );
    });

    mcGuard('MQ216', () => {
      const source = skSource(() => ({ ['__proto__']: 1 }));
      const attachment = { skin: null, slot: '__proto__', attachment: 'constructor' };
      const setup = { animation: 'idle', attachment, keys: [{ time: 0, kind: 'setup' as const }] };
      const envelope = { reference: '__proto__', bones: [] };
      const declared = skDeclared(source, envelope, 0, { deform: [setup] });
      const measure = (skinning: unknown) => skMeasure(source, skinning as SkinningResidualInput, null, { attachment });
      const baseline = skRow(measure(declared));
      const probes: string[] = [];
      if (baseline?.state !== 'pass' || baseline.value !== 0) probes.push(`identity: ${skSaid(baseline)}`);
      const check = (path: string, read: () => unknown): void => {
        try {
          read();
          probes.push(`${path} was accepted`);
        } catch (err) {
          if (!(err instanceof MeshReductionError) || err.code !== 'REDUCE_INPUT_MISSING' || !err.message.includes(path)) probes.push(`${path}: ${err}`);
        }
      };
      check('skinning.deform[0].attachment', () => measure({ ...declared, deform: [{ ...setup, attachment: {} }] }));
      check('skinning.deform[0].attachment', () => measure({ ...declared, deform: [{ ...setup, attachment: Object.create(attachment) }] }));
      check('skinning.envelope.reference', () => measure({
        ...declared, envelope: Object.assign(Object.create({ reference: envelope.reference }), { bones: [] }),
      }));
      check('targets.skinning.maxResidual', () => validateReductionSkinning('skinning declaration', Object.assign(Object.create({ maxResidual: 0 }), { envelope })));
      say(
        'MQ216_SKINNING_REQUIRES_STATED_DEFORM_IDENTITIES_AND_ENVELOPE_FIELDS',
        probes.length === 0,
        probeDetail(probes.length === 0, probes, 'missing and inherited identities, inherited reference and inherited bound refused by path; explicit names measure zero'),
        'the report echoes the envelope and deformation declaration used to certify the residual',
      );
    });

    mcGuard('MQ202', () => {
      const source: SourceMesh = {
        points: [[0, 0], [0, 4], [4, 0]], uvs: [0, 0, 0, 1, 1, 0], hull: 3, triangles: [0, 1, 2],
        weights: ['a', 'b', 'a'].map((bone) => [{ bone, weight: 1 }]),
      };
      const weights = [[{ bone: 'b', weight: 1 }], ...source.weights!.slice(1)];
      const pos = source.points.slice();
      const uv = pos.map(([x, y]): [number, number] => [x / 4, y / 4]);
      const envelope = { reference: 'a', bones: [{ bone: 'b', linear: 0, pivot: [0, 0] as [number, number], translation: 2 }] };
      const carry = new SkinningCarry('triangle', { pos, uv, weights }, pos.length, [[0, 1, 2]], source, envelope, new Uint8Array([1]), 1, 1, { width: 4, height: 4 });
      const check = carry.compareWithFull({ ...source, weights });
      pos.push([1, 1]);
      uv.push([0.25, 0.25]);
      weights.push([{ bone: 'a', weight: 1.25 }, { bone: 'b', weight: -0.25 }]);
      const trial = carry.trial([[0, 1, 3], [1, 2, 3], [2, 0, 3]]);
      carry.rollback();
      const restored = carry.reading();
      const expected = envelope.bones[0].translation;
      const held = check.equal && check.full.max === expected && trial.state === 'refused' && trial.reason.startsWith('SKINNING_WEIGHT_INVALID') &&
        restored.state === 'measured' && restored.value === expected;
      say(
        'MQ202_IDENTICAL_UV_TRIANGLES_REUSE_CARRIERS_WITHOUT_ERASING_CHANGED_WEIGHTS',
        held, JSON.stringify({ check, trial, restored }),
        'moving one hull vertex entirely onto the translating bone costs its full translation, including after rollback of an invalid insertion',
      );
    });

    mcGuard('MQ203', () => {
      const probes: string[] = [];
      const source = skSource(() => ({ a: 0.5, b: 0.5 }));
      const envelope = skEnvelope(skVariants[0].bones);
      const bone = envelope.bones[0];
      const identity = skRow(skMeasure(source, skDeclared(source, { ...envelope, bones: [{ ...bone, pivot: [1e200, 0] }] })));
      const translated = skRow(skMeasure(skSource(() => ({ b: 1 })), skDeclared(source, { ...envelope, bones: [{ ...bone, translation: 1e305 }] })));
      for (const row of [identity, translated]) {
        if (row?.state !== 'refused' || row.value !== null || !row.reason?.startsWith('SKINNING_RESIDUAL_NONFINITE')) probes.push(skSaid(row));
      }
      try {
        skinningEnvelopeBone({
          referenceChain: [{ ...skStill('a', [0, 0]), scaleX: [1, Number.MAX_VALUE] }],
          chain: [{ ...skStill('b', [0, 0]), translate: 2 }],
        });
        probes.push('accepted an infinite translation');
      } catch (err) {
        if (!(err instanceof MeshReductionError) || err.code !== 'SKINNING_RANGE_UNSUPPORTED' || !err.message.includes('translation Infinity')) probes.push(String(err));
      }
      say(
        'MQ203_FINITE_INPUTS_CANNOT_TURN_OVERFLOW_INTO_A_SKINNING_BOUND',
        probes.length === 0,
        probeDetail(probes.length === 0, probes, 'refused non-finite sample, grid rounding overflow and composed translation overflow'),
        'a NaN sample never wins a maximum, so it can leave the initial sentinel as a passing bound',
      );
    });

    // Direct users of SkinningCarry can start from a different candidate than the source.
    const triangleCarry = () => {
      const source: SourceMesh = {
        points: [[0, 0], [0, 4], [4, 0]], uvs: [0, 0, 0, 1, 1, 0], hull: 3, triangles: [0, 1, 2],
        weights: ['__proto__', 'constructor', '__proto__'].map((bone) => [{ bone, weight: 1 }]),
      };
      const mesh = {
        pos: source.points.slice(), uv: source.points.map(([x, y]): [number, number] => [x / 4, y / 4]),
        weights: structuredClone(source.weights!),
      };
      const envelope: SkinningEnvelope = { reference: '__proto__', bones: [{ bone: 'constructor', linear: 1, pivot: [0, 0], translation: 2 }] };
      const start = (triangles: Array<[number, number, number]> = [[0, 1, 2]], interior = true) =>
        new SkinningCarry('triangle', mesh, source.points.length, triangles, source, envelope, Uint8Array.of(Number(interior), 0, 0, 0), 2, 2, { width: 4, height: 4 });
      return { source, mesh, envelope, start };
    };

    mcGuard('MQ207', () => {
      const { source, mesh, envelope, start } = triangleCarry();
      const probes: string[] = [];
      envelope.bones[0].pivot = [1e200, 0];
      const overflow = start().reading();
      if (overflow.state !== 'refused' || overflow.reason !== 'SKINNING_RESIDUAL_NONFINITE: triangle sample 0 has residual NaN; required a finite bound in drawing px on the r6 grid') {
        probes.push(`overflow: ${JSON.stringify(overflow)}`);
      }
      envelope.bones[0].pivot = [1e40, 0];
      const finite = start().reading();
      if (finite.state !== 'measured' || finite.value !== 0) probes.push(`finite: ${JSON.stringify(finite)}`);
      envelope.bones[0].pivot = [0, 0];
      for (const weight of [NaN, Infinity, -0.25]) {
        mesh.weights[0] = [{ bone: '__proto__', weight }, { bone: 'constructor', weight: 1 - weight }];
        const r = start().reading();
        if (r.state !== 'refused' || r.reason !== `SKINNING_WEIGHT_INVALID: triangle: candidate vertex 0 binds bone "__proto__" with weight ${weight}; required a finite share, 0 or more`) {
          probes.push(`${weight}: ${JSON.stringify(r)}`);
        }
      }
      mesh.weights[0] = [];
      const empty = start().reading();
      if (empty.state !== 'refused' || !empty.reason.startsWith('SKINNING_WEIGHT_SUM: triangle: candidate vertex 0') || !empty.reason.includes('sum to 0; required 1')) probes.push(JSON.stringify(empty));
      envelope.bones[0].linear = 0; // Isolate the translation at the fully rebound hull vertex.
      mesh.weights[0] = [{ bone: 'constructor', weight: 0.25 }, { bone: 'constructor', weight: 0.75 }];
      const check = start().compareWithFull({ ...source, weights: mesh.weights });
      if (!check.equal || check.full.max !== envelope.bones[0].translation) probes.push(JSON.stringify(check));
      const malformed = (path: string, create: () => SkinningCarry = start, code = 'REDUCE_INPUT_MISSING'): void => {
        try {
          create();
          probes.push(`accepted ${path}`);
        } catch (err) {
          if (!(err instanceof Error) || !err.message.startsWith(`${code}: triangle:`) || !err.message.includes(path) || !err.message.includes('required')) probes.push(String(err));
        }
      };
      malformed('artBits has 0 entries for 2x2', () => new SkinningCarry('triangle', mesh, source.points.length,
        [[0, 1, 2]], source, envelope, new Uint8Array(0), 2, 2, { width: 4, height: 4 }), 'REDUCE_MASK_SIZE');
      source.hull = source.points.length + 1;
      malformed(`source.hull is ${source.hull}`);
      source.hull = source.points.length;
      const last = mesh.uv.pop()!;
      malformed('candidate has 4 UV coordinates for 3 points');
      mesh.uv.push(last);
      delete mesh.weights[0][0];
      malformed('candidate vertex 0 binding 0 is undefined');
      mesh.weights[0] = source.weights![0];
      envelope.bones.push(envelope.bones[0]);
      malformed('envelope.bones[1].bone "constructor" is declared twice');
      say(
        'MQ207_CARRY_CHECKS_BINDINGS_AND_THE_IDENTITY_LEVER_BEFORE_REPORTING_ZERO',
        probes.length === 0,
        probeDetail(probes.length === 0, probes, 'identity refused overflow, retained finite double, accumulated duplicate shares by name and refused invalid bindings and duplicate declarations'),
        'equal terms can multiply zero by infinity, and a binding omitted by interpolation can otherwise look like an exact match',
      );
    });

    mcGuard('MQ208', () => {
      const { source, mesh, start } = triangleCarry();
      const c = start();
      const probes: string[] = [];
      mesh.pos.push([0, 2]);
      mesh.uv.push([0, 0.5]);
      mesh.weights.push([{ bone: '__proto__', weight: 1 }]);
      for (const axis of [mesh.pos, mesh.uv]) {
        for (const x of [NaN, Infinity]) {
          axis[3][0] = x;
          const trial = c.trial([[0, 1, 2], [0, 1, 3]]);
          if (trial.state !== 'refused' || !trial.reason.startsWith('SKINNING_SETUP_MISMATCH: triangle:') || !trial.reason.includes(String(x)) || !trial.reason.includes('required within')) {
            probes.push(`${x}: ${JSON.stringify(trial)}`);
          }
          c.rollback();
          if (!c.compareWithFull(source).equal) probes.push('rollback changed the source reading');
          axis[3][0] = 0;
        }
      }
      const sparse = c.trial(new Array<[number, number, number]>(1));
      if (sparse.state !== 'refused' || !sparse.reason.includes('triangle 0 is undefined; required three vertex indices')) probes.push(JSON.stringify(sparse));
      c.rollback();
      const valid = c.trial([[0, 1, 2], [0, 1, 3]]);
      c.commit();
      const candidate = { ...source, points: mesh.pos, uvs: mesh.uv.flat(), triangles: [...source.triangles, 0, 1, 3], weights: mesh.weights };
      if (valid.state !== 'measured' || valid.value !== 0 || !c.compareWithFull(candidate).equal) probes.push(JSON.stringify(valid));
      say(
        'MQ208_CARRY_CHECKS_INSERTED_COORDINATES_EVEN_WHEN_NO_SAMPLE_READS_THE_VERTEX',
        probes.length === 0,
        probeDetail(probes.length === 0, probes, 'non-finite point and UV refused, same vertex checked again after rollback, finite collinear insertion retained zero'),
        'a dead triangle cannot expose malformed setup through sample arithmetic',
      );
    });

    mcGuard('MQ209', () => {
      const { start, source } = triangleCarry();
      const copies: Array<[number, number, number]> = [[0, 1, 2], [1, 2, 0]];
      const c = start();
      const overlap = c.trial(copies);
      c.rollback();
      const followed = start();
      followed.trial(copies);
      followed.commit();
      const committed = followed.reading();
      const hull = start(copies, false);
      const before = hull.reading();
      const removed = hull.trial([]);
      hull.commit();
      const after = hull.compareWithFull({ ...source, triangles: [] });
      const held = overlap.state === 'refused' && overlap.reason.startsWith('SKINNING_UV_CARRIER_NOT_UNIQUE:') &&
        committed.state === 'refused' && committed.reason === overlap.reason &&
        overlap.reason.includes('uv (0.25, 0.25)') && overlap.reason.includes('required one carrier') && c.compareWithFull(source).equal &&
        before.state === 'measured' && before.value === 0 && removed.state === 'not-measurable' && after.equal && after.full.uncarried === source.hull;
      say(
        'MQ209_REPEATED_TRIANGLE_KEYS_NEITHER_HIDE_OVERLAPS_NOR_STRAND_SAMPLES_AFTER_REMOVAL',
        held, JSON.stringify({ overlap, committed, before, removed, after }),
        'a shared hull vertex has one carrier, an interior overlap has none to choose, and removing both copies must remove every carrier',
      );
    });

    mcGuard('MQ132', () => {
      const probes: string[] = [];
      const ramp = skCase('ramp, strict');
      if (ramp === undefined) {
        probes.push('the ramp case was not built');
      } else {
        const { source, candidate, envelope } = ramp;
        const offText = writeMeshQualityReport(skMeasure(candidate, undefined));
        if (writeMeshQualityReport(skMeasure(candidate, undefined)) !== offText) probes.push('two measurements without the field wrote other bytes');
        if (/"skinning"|MQ_SKINNING_RESIDUAL/.test(offText)) probes.push('the measurement without the field writes a skinning key or row');
        /** The text with the residual's row, its echo and the summary taken out: what the field may not move. */
        const beyond = (r: MeshQualityReport): string => {
          const doc = JSON.parse(writeMeshQualityReport(r));
          delete doc.effective.skinning;
          for (const c of doc.candidates) {
            if (c.geometry === null) continue;
            c.geometry.rows = c.geometry.rows.filter((x: MeasureRow) => x.code !== 'MQ_SKINNING_RESIDUAL');
            delete c.geometry.summary;
          }
          return JSON.stringify(doc);
        };
        const undeclared = skMeasure(candidate, skDeclared(source, envelope, null));
        if (beyond(undeclared) !== beyond(skMeasure(candidate, undefined))) probes.push('a byte beyond the row, the echo and the summary moved under the field with no bound');
        if (skRow(undeclared)?.state !== 'undeclared' || undeclared.candidates[0]?.geometry?.summary.undeclared !== (skMeasure(candidate, undefined).candidates[0]?.geometry?.summary.undeclared ?? 0) + 1) probes.push(`maxResidual null: ${skSaid(skRow(undeclared))}; required one more undeclared row and nothing else counted`);
        const nul = skMeasure(candidate, null);
        const nulDoc = JSON.parse(writeMeshQualityReport(nul));
        if (nulDoc.effective.skinning !== null || skRow(nul)?.state !== 'not-measurable' || !(skRow(nul)?.reason ?? '').includes('declared absent')) probes.push(`null: echo ${JSON.stringify(nulDoc.effective.skinning)}, row ${skSaid(skRow(nul))}; required the echo null and the row not-measurable saying declared absent`);
        if (beyond(nul) !== beyond(skMeasure(candidate, undefined))) probes.push('a byte beyond the row, the echo and the summary moved under null');
        // Determinism, and the key order of the declaration.
        const on = writeMeshQualityReport(skMeasure(candidate, skDeclared(source, envelope)));
        const reversed: SkinningResidualInput = {
          deform: [],
          maxResidual: 1,
          envelope: { bones: envelope.bones.map((b) => ({ translation: b.translation, pivot: b.pivot, linear: b.linear, bone: b.bone })), reference: envelope.reference },
          source: { mesh: { weights: source.weights, hull: source.hull, triangles: source.triangles, uvs: source.uvs, points: source.points }, id: 'source' },
        };
        if (writeMeshQualityReport(skMeasure(candidate, skDeclared(source, envelope))) !== on) probes.push('two measurements with the field wrote other bytes');
        if (writeMeshQualityReport(skMeasure(candidate, reversed)) !== on) probes.push('the declaration built in reverse key order wrote other bytes');
        const digest = JSON.parse(on).effective.skinning?.source?.digest as string | undefined;
        if (digest === undefined || !/^sha256:[0-9a-f]{64}$/.test(digest)) probes.push(`the source's digest is ${digest}`);
        const otherDigest = JSON.parse(writeMeshQualityReport(skMeasure(candidate, skDeclared(candidate, envelope)))).effective.skinning?.source?.digest;
        if (otherDigest === digest) probes.push('another source mesh wrote the same digest');
        // The plants: the echo, or the row, written for a call that did not set the field.
        const echoPlant = writeMeshQualityReport(skMeasure(candidate, undefined, 'echo-when-unset'));
        const rowPlant = writeMeshQualityReport(skMeasure(candidate, undefined, 'row-when-unset'));
        if (echoPlant === offText) probes.push('the plant (the echo written when unset) wrote the bytes of the call without the field');
        if (rowPlant === offText) probes.push('the plant (the row written when unset) wrote the bytes of the call without the field');
        const held = probes.length === 0;
        say(
          'MQ132_A_MEASUREMENT_WITHOUT_THE_FIELD_IS_UNCHANGED_AND_ONE_WITH_IT_ONE_ROW_ONE_ECHO_AND_ONE_TEXT',
          held,
          probeDetail(
            held,
            probes,
            `without the field: one text (${offText.length} bytes) twice, no skinning key or row; maxResidual null: every byte but the row, its echo and the summary that text's, one more undeclared row; null: echo null, row not-measurable; with the field: one text twice and in reverse key order, the source named by ${digest?.slice(0, 15)}…; the plants (echo, row written when unset) moved the bytes`,
          ),
          'issue #1294 acceptance 4: calls without the feature keep their output bytes — measured out of suite on the 18 recorded inputs (docs/MESH_REDUCTION.md §7) — and repeated reports are deterministic',
        );
        return;
      }
      say('MQ132_A_MEASUREMENT_WITHOUT_THE_FIELD_IS_UNCHANGED_AND_ONE_WITH_IT_ONE_ROW_ONE_ECHO_AND_ONE_TEXT', false, probes.join('; '), 'issue #1294 acceptance 4');
    });

    mcGuard('MQ133', () => {
      const probes: string[] = [];
      // The helper against the poser: each fixture bone's envelope entry against the largest ‖Ak − A0‖ and
      // |(Dk − D0) ck| the core poses over idle at 48 steps a second. The poser's own matrices carry rounding the exact
      // rotation does not — measured up to 5.4e-9 in the linear part, which a joint 400 px from the origin turns into
      // 1.7e-6 px — so the linear part is held to 1e-8 and the lever to 1e-8 × |ck| + 1e-6.
      const LINEAR_TOLERANCE = 1e-8;
      const leverTolerance = (c: readonly [number, number]): number => 1e-8 * Math.hypot(c[0], c[1]) + 1e-6;
      const norm2 = (a: number, b: number, c: number, d: number): number => {
        const s = a * a + b * b + c * c + d * d;
        const det = a * d - b * c;
        return Math.sqrt((s + Math.sqrt(Math.max(0, s * s - 4 * det * det))) / 2);
      };
      const lines: string[] = [];
      const caught: Record<string, string[]> = { 'scale-ignored': [], 'translation-ignored': [] };
      skVariants.forEach((v, vi) => {
        const model = skBuild(dir, `sk-helper-${vi}`, skSource(v.field), v.bones);
        const poses = skDeformations(model, Array.from({ length: 96 }, () => 2 / 96));
        for (const b of v.bones) {
          const ranges = { referenceChain: skReferenceChain, chain: skChainOf(v.bones, b).map(skRange) };
          const entry = skinningEnvelopeBone(ranges);
          const c: [number, number] = [SK_A_WORLD + b.joint[0], SK_A_WORLD + MV_H / 2 - b.joint[1]];
          let linear = 0;
          let lever = 0;
          for (const D of poses) {
            const Dk = D.get(b.name)!;
            const D0 = D.get('a')!;
            const E = Dk.map((x, i) => x - D0[i]);
            linear = Math.max(linear, norm2(E[0], E[1], E[2], E[3]));
            lever = Math.max(lever, Math.hypot(E[0] * c[0] + E[1] * c[1] + E[4], E[2] * c[0] + E[3] * c[1] + E[5]));
          }
          lines.push(`${v.name} ${b.name}: ε ${r6(entry.linear)} ≥ ${r6(linear)}, τ ${r6(entry.translation)} ≥ ${r6(lever)}`);
          if (linear - entry.linear > LINEAR_TOLERANCE || lever - entry.translation > leverTolerance(c)) probes.push(`${v.name}, bone ${b.name}: the poser reaches ‖Ak − A0‖ ${linear} and lever ${lever}; the helper declares ${entry.linear} and ${entry.translation}`);
          for (const plant of Object.keys(caught) as EnvelopePlant[]) {
            const p = skinningEnvelopeBonePlanted(ranges, plant);
            if (linear - p.linear > LINEAR_TOLERANCE || lever - p.translation > leverTolerance(c)) caught[plant].push(`${v.name} ${b.name}`);
          }
        }
      });
      for (const [plant, where] of Object.entries(caught)) if (where.length === 0) probes.push(`the plant ${plant} understates no bone of the fixtures`);
      // Refusals: what the helper cannot certify, by name; what is malformed, by path.
      const base = { referenceChain: skReferenceChain, chain: [skRange(skVariants[0].bones[0])] };
      const refusedBy = (ranges: unknown): string | null => {
        try {
          skinningEnvelopeBone(ranges as Parameters<typeof skinningEnvelopeBone>[0]);
          return null;
        } catch (err) {
          return err instanceof MeshReductionError ? `${err.code}: ${err.message}` : `(not a MeshReductionError) ${(err as Error).message}`;
        }
      };
      const one = base.chain[0];
      const cases: Array<[string, unknown, string, string]> = [
        ['a physics range', { ...base, chain: [{ ...one, source: 'physics' }] }, 'SKINNING_RANGE_UNSUPPORTED', 'chain[0] (bone "b").source'],
        ['a nonuniform setup scale', { ...base, chain: [{ ...one, setup: { ...one.setup, scaleY: 2 } }] }, 'SKINNING_RANGE_UNSUPPORTED', 'setup scale'],
        ['a setup shear', { ...base, chain: [{ ...one, setup: { ...one.setup, shearX: 10 } }] }, 'SKINNING_RANGE_UNSUPPORTED', 'setup shear'],
        ['another inherit', { ...base, chain: [{ ...one, setup: { ...one.setup, inherit: 'noScale' } }] }, 'SKINNING_RANGE_UNSUPPORTED', 'setup.inherit'],
        ['a nonuniform reference setup', { ...base, referenceChain: [skReferenceChain[0], { ...skReferenceChain[1], setup: { ...skReferenceChain[1].setup, scaleX: 3 } }] }, 'SKINNING_RANGE_UNSUPPORTED', 'referenceChain[1]'],
        ['an empty chain', { ...base, chain: [] }, 'REDUCE_INPUT_MISSING', 'chain is empty'],
        ['a rotation range backwards', { ...base, chain: [{ ...one, rotate: [5, -5] }] }, 'REDUCE_INPUT_MISSING', '.rotate'],
        ['a scale of 0', { ...base, chain: [{ ...one, scaleX: [0, 1] }] }, 'REDUCE_INPUT_MISSING', '.scaleX'],
        ['a negative translate', { ...base, chain: [{ ...one, translate: -1 }] }, 'REDUCE_INPUT_MISSING', '.translate'],
      ];
      const refused: string[] = [];
      for (const [label, input, code, path] of cases) {
        const m = refusedBy(input);
        if (m === null || !m.startsWith(code) || !m.includes(path)) probes.push(`${label}: ${m ?? 'derived'}; required ${code} naming ${path}`);
        else refused.push(label);
      }
      const held = probes.length === 0;
      say(
        'MQ133_THE_HELPERS_LINEAR_AND_TRANSLATION_BOUND_THE_POSERS_BONE_MOTION_AND_WHAT_IT_CANNOT_CERTIFY_IS_REFUSED_BY_NAME',
        held,
        probeDetail(held, probes, `${lines.join('; ')} (within ${LINEAR_TOLERANCE} and 1e-8 × |ck| + 1e-6 px); understated by the plants — scale ignored: ${caught['scale-ignored'].join(', ')}; joint motion ignored: ${caught['translation-ignored'].join(', ')}; refused: ${refused.join(', ')}`),
        'issue #1294 work 3 (rig-parts#126 Q3): one definition of linear, rig-c\'s, held to the poser it stands in for, and an input outside its assumptions refused rather than turned into a number',
      );
    });
}
