import { packInputsOf, SERIES_PACK_SIZES, writeSeriesPack } from '../support/atlas-fixture-probes.ts';
import { writeJsonAsAuthored } from '../support/authored-json.ts';
import { everySpec } from '../support/authoring-spec-scan.ts';
import { refusalOf } from '../support/build-probes.ts';
import { contourRefusal, RING_ATTACHMENT } from '../support/contour-probes.ts';
import { gateProbe } from '../support/gate-probe.ts';
import { harnessTemp } from '../support/harness-temp.ts';
import { differingJsonPaths } from '../support/ingest-json.ts';
import { optsForFixture, ARTICULATED, OVERLAY, type Options } from '../support/legacy-fixtures.ts';
import { meshProbe, compileProbe } from '../support/mesh-probe.ts';
import { gateTextsOf } from '../support/model-probes.ts';
import { raisedBy } from '../support/plant-faults.ts';
import type { ProbeDirs } from '../support/probe-refusal.ts';
import { writeProbeRig } from '../support/probe-rig.ts';
import { reportCase, probeDetail } from '../support/report.ts';
import { PHYSICS_TIMELINE_RIG } from '../support/rig-fixture-variants.ts';
import { ROOT } from '../support/root.ts';
import { runCli } from '../support/run-cli.ts';
import { buildSeriesProbe, writeSeriesProbe, SERIES_COUNT, seriesFrame } from '../support/series-probe.ts';
import { STATIC_MOTION } from '../support/static-motion.ts';
import { validate } from '../support/supplier-journal.ts';
import { packAtlas, DEFAULT_PADDING } from '../../src/atlas.ts';
import { compile, CompileError } from '../../src/compile.ts';
import { foldBlend } from '../../src/core/index.ts';
import { PARSER_DEFAULTS } from '../../src/keyorder.ts';
import { FLOAT32_MAX, SPEC_VALUE_TYPES, CHECKED_SPEC_VALUE_TYPES, type SpecEnumRule } from '../../src/keys.ts';
import { modelDocument } from '../../src/model.ts';
import { MOTION_KEYS, MOTION_TYPES, MOTION_ENUMS } from '../../src/motion.ts';
import { posableFromText } from '../../src/render.ts';
import {
  parseRigSpec,
  RIG_KEYS,
  RIG_TYPES,
  RIG_FROM_ROTATIONS,
  RIG_BONE_INDEXING,
  RIG_GENERATOR_KINDS,
  RIG_ENUMS,
  RIG_SLOT_BLEND,
} from '../../src/rig.ts';
import {
  type CompileResult,
  MANIFEST_TYPES,
  MANIFEST_MESH_KINDS,
  MANIFEST_ENUMS,
  type CompiledImage,
} from '../../src/types.ts';
import { SKIP_NO_SEQUENCE } from '../../src/validate.ts';
import {
  Skeleton,
  AnimationState,
  AnimationStateData,
  Physics,
  IkConstraintData,
  TransformConstraintData,
  PathConstraintData,
  PhysicsConstraintData,
  SkeletonJson,
  AtlasAttachmentLoader,
  TextureAtlas,
  RegionAttachment,
  type TextureAtlasRegion,
  MeshAttachment,
} from '@esotericsoftware/spine-core';
import {
  readFileSync,
  mkdtempSync,
  writeFileSync,
  existsSync,
  readdirSync,
  rmSync,
  mkdirSync,
  copyFileSync,
  cpSync,
} from 'node:fs';
import { join, relative, dirname } from 'node:path';

interface RigMutant {
  name: string;
  origin: string;
  /** A substring the refusal must contain. Whole messages are too brittle. */
  expect: string;
  mutate: (rig: Record<string, unknown>) => void;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
const RIG_MUTANTS: RigMutant[] = [
  {
    name: 'RF01_bone_names_a_parent_declared_after_it',
    origin: 'SkeletonJson.ts:90-118 — `parent` resolves against the bones already read, so a forward reference loads as a second root',
    expect: 'is not declared before it',
    mutate: (rig) => {
      (rig as any).bones.find((b: any) => b.name === 'cam').parent = 'trail_c';
    },
  },
  {
    name: 'RF02_two_bones_share_one_name',
    origin: 'bone names are the join key for slots, meshes and every timeline; a duplicate makes the join ambiguous with no error',
    expect: 'two bones are called',
    mutate: (rig) => {
      (rig as any).bones.push({ name: 'plunger', parent: 'root' });
    },
  },
  {
    name: 'RF03_slot_names_a_bone_the_rig_does_not_have',
    origin: "SkeletonJson.ts:127 — the parser throws `Couldn't find bone … for slot …`, but in the consumer's process",
    expect: 'which this rig does not declare',
    mutate: (rig) => {
      (rig as any).slots.find((s: any) => s.name === 'collar').bone = 'rim_typo';
    },
  },
  {
    name: 'RF04_attachment_image_is_not_on_disk',
    origin: 'a rig-declared attachment naming a missing PNG used to surface as a raw ENOENT from readFileSync',
    expect: 'is not on disk at',
    mutate: (rig) => {
      // `near` is a slot the manifest carries no part for, so filling it from the
      // rig is the one place this fixture can exercise the rig-skin path.
      (rig as any).skins = { default: { near: { probe_missing: { image: 'nope_not_here.png' } } } };
    },
  },
  {
    name: 'RF05_ik_constraint_targets_an_unknown_bone',
    origin: 'SkeletonJson.ts:149-176 — ik `bones`/`target` resolve by name and throw on a miss, again in the consumer',
    expect: 'which the rig does not declare as a bone',
    mutate: (rig) => {
      (rig as any).constraints = [{ name: 'probe_ik', type: 'ik', bones: ['plunger'], target: 'nowhere' }];
    },
  },
  {
    name: 'RF08_authored_mesh_binds_a_bone_the_rig_does_not_have',
    origin:
      'issue #45 — an authored mesh used to bind bones by INDEX into the emitted bone array, ' +
      'so a wrong binding had no name to be wrong and nothing could refuse it; by name it joins RF01/RF03/RF05',
    expect: 'which the rig does not declare as a bone',
    mutate: (rig) => {
      (rig as any).slots.find((sl: any) => sl.name === 'near').attachment = 'probe_mesh';
      (rig as any).skins = {
        default: {
          near: {
            probe_mesh: {
              type: 'mesh',
              uvs: [0, 0, 1, 0, 1, 1, 0, 1],
              triangles: [0, 1, 2, 0, 2, 3],
              hull: 4,
              width: 10,
              height: 10,
              weights: [
                [{ bone: 'plunger', x: 0, y: 0, weight: 1 }],
                [{ bone: 'plunger', x: 10, y: 0, weight: 1 }],
                [{ bone: 'no_such_bone', x: 10, y: 10, weight: 1 }],
                [{ bone: 'plunger', x: 0, y: 10, weight: 1 }],
              ],
            },
          },
        },
      };
    },
  },
  {
    name: 'RF09_authored_mesh_uses_raw_bone_indices_without_saying_so',
    origin:
      'issue #45 — the index form is still reachable, deliberately, but it costs silence: ' +
      'inserting a bone rebinds every vertex. It has to be asked for by name.',
    expect: 'boneIndexing',
    mutate: (rig) => {
      (rig as any).slots.find((sl: any) => sl.name === 'near').attachment = 'probe_mesh';
      (rig as any).skins = {
        default: {
          near: {
            probe_mesh: {
              type: 'mesh',
              uvs: [0, 0, 1, 0, 1, 1, 0, 1],
              triangles: [0, 1, 2, 0, 2, 3],
              hull: 4,
              width: 10,
              height: 10,
              // Spine's own run: boneCount, (boneIndex, bindX, bindY, weight) x n
              vertices: [1, 1, 0, 0, 1, 1, 1, 10, 0, 1, 1, 1, 10, 10, 1, 1, 1, 0, 10, 1],
            },
          },
        },
      };
    },
  },
  {
    name: 'RF10_bounding_box_without_a_vertex_count',
    origin:
      'SkeletonJson.ts:552 — the parser reads `map.vertexCount << 1`, and `undefined << 1` is 0, ' +
      'so the coordinate array is decoded as a weight run and the box ends up with no vertices at all',
    expect: 'vertexCount is undefined',
    mutate: (rig) => {
      (rig as any).slots.find((sl: any) => sl.name === 'near').attachment = 'probe_bb';
      (rig as any).skins = {
        default: { near: { probe_bb: { type: 'boundingbox', vertices: [0, 0, 10, 0, 10, 10, 0, 10] } } },
      };
    },
  },
  {
    name: 'RF11_bounding_box_vertices_disagree_with_its_vertex_count',
    origin:
      'the same length comparison that decides a mesh’s encoding (A04), minus the uvs that would have caught it: ' +
      'a count that does not match makes readVertices take the weighted branch and read coordinates as weights',
    expect: 'reads that as a WEIGHTED run',
    mutate: (rig) => {
      (rig as any).slots.find((sl: any) => sl.name === 'near').attachment = 'probe_bb';
      (rig as any).skins = {
        default: { near: { probe_bb: { type: 'boundingbox', vertexCount: 4, vertices: [0, 0, 10, 0, 10, 10] } } },
      };
    },
  },
  {
    name: 'RF12_clipping_ends_at_a_slot_the_rig_does_not_have',
    origin:
      'SkeletonJson.ts:626-627 — `findSlot` returns null on a miss and the parser assigns it, so the clip ' +
      'never ends: it runs to the bottom of the draw order and takes every slot below it out of the frame',
    expect: 'which this rig does not declare',
    mutate: (rig) => {
      (rig as any).slots.find((sl: any) => sl.name === 'near').attachment = 'probe_clip';
      (rig as any).skins = {
        default: {
          near: {
            probe_clip: {
              type: 'clipping',
              end: 'collarr',
              vertexCount: 3,
              vertices: [0, 0, 10, 0, 0, 10],
            },
          },
        },
      };
    },
  },
  {
    name: 'RF13_attachment_type_the_emitter_cannot_write',
    origin: 'SkeletonJson.ts:653 — an unknown attachment `type` returns null and the attachment disappears with no error',
    expect: 'rigc does not emit it yet',
    mutate: (rig) => {
      (rig as any).slots.find((sl: any) => sl.name === 'near').attachment = 'probe_point';
      (rig as any).skins = { default: { near: { probe_point: { type: 'point', x: 1, y: 2 } } } };
    },
  },
  {
    name: 'RF06_wrong_spec_version_field',
    origin: 'the envelope is the only thing standing between a v1 reader and a v2 file',
    expect: 'unknown rig spec version',
    mutate: (rig) => {
      rig.spec = 'rigc-rig/2';
    },
  },
  {
    name: 'RF07_constraint_type_the_format_does_not_have',
    origin: 'SkeletonJson.ts:148-367 — an entry whose `type` matches no case is dropped with no error and no default branch',
    // The five types are all emitted now (issue #2 closed the last two), so what
    // this mutant proves is what it always proved: the parser has no `default:`
    // branch, so a type nobody recognises has to be refused HERE or it vanishes.
    expect: 'is not one Spine 4.3 knows',
    mutate: (rig) => {
      (rig as any).constraints = [{ name: 'probe_twist', type: 'twist', bones: ['plunger'], target: 'collar' }];
    },
  },

  // --- issue #545: a key nothing reads, at each shape of the format ---------
  //
  // 🚨 Every one of these compiled GREEN before the refusal existed — exit 0,
  // every assertion passing, the key absent from the emitted skeleton and absent
  // from the console. Measured on `gallery/look` at `eec8806`, planted one at a
  // time: 8 rig-spec shapes, 8 clean builds, 0 lines of output mentioning any of
  // them. That is the input-side twin of the silence this whole tool exists to
  // convert into a named failure.
  //
  // They are separate cases rather than one because they are separate BRANCHES
  // of the walk: the constraint one is dispatched on `type`, the attachment one
  // on `type` again with a different table, the generator one on `kind`, and a
  // walk that reached only the shallow ones would pass a single case aimed at
  // the root.
  {
    name: 'RF14_a_root_key_nothing_reads',
    origin: 'the shallowest case and the one a hand-written spec hits first — `"bone"` for `"bones"` is a rig with no bones and a stray key, and the second of those was invisible',
    expect: 'this rig spec has a key this compiler does not read: "wobble"',
    mutate: (rig) => {
      (rig as any).wobble = 9;
    },
  },
  {
    name: 'RF15_a_bone_key_nothing_reads_is_named_with_its_near_miss',
    origin: 'a bone carries eight numeric fields whose names differ by one character, so a typo lands on a plausible-looking key rather than an obvious one',
    expect: 'bone "cam" has a key this compiler does not read: "scaleZ" (did you mean "scaleX", "scaleY"?)',
    mutate: (rig) => {
      (rig as any).bones.find((b: any) => b.name === 'cam').scaleZ = 2;
    },
  },
  {
    name: 'RF16_a_bone_from_key_nothing_reads',
    origin: 'a nested block is where a key check that only walked the top level of each object would stop, and `from` is the rigc extension an author is least likely to have memorised',
    expect: 'bone "cam"\'s "from" has a key this compiler does not read: "rotaton"',
    mutate: (rig) => {
      (rig as any).bones.find((b: any) => b.name === 'cam').from.rotaton = 'axis';
    },
  },
  {
    name: 'RF17_a_slot_key_nothing_reads',
    origin: '`blendMode` is what the editor calls this field and `blend` is what the format calls it, so the wrong one is a reasonable guess rather than a slip',
    expect: 'slot "near" has a key this compiler does not read: "blendMode" (did you mean "blend"?)',
    mutate: (rig) => {
      (rig as any).slots.find((sl: any) => sl.name === 'near').blendMode = 'additive';
    },
  },
  {
    name: 'RF18_the_physics_key_this_file_documented_and_nothing_ever_read',
    origin:
      'issue #545 itself. `src/rig.ts` declared `scaleYMode` and `SkeletonJson.js:299` reads `scaleY`, so the ' +
      'interface errored on the key that works and was silent on the key that does nothing — and `scaleYMode` ' +
      'occurred exactly once in the whole tree, in that declaration. It is refused with the working spelling beside it',
    expect: '"scaleYMode" (did you mean "scaleY"',
    mutate: (rig) => {
      (rig as any).constraints = [{ name: 'settle', type: 'physics', bone: 'mass', x: 1, scaleYMode: 'volume' }];
    },
  },
  {
    name: 'RF19_a_real_key_in_the_wrong_case_is_named_with_the_case_that_works',
    origin:
      'the near-miss search lower-cases both sides, so a key that is right but for its case comes back at ' +
      'distance 0 and leads the suggestions. It is the one an author is least likely to spot by re-reading, ' +
      'because the word is correct',
    expect: '"ROTATE" (did you mean "rotate"?)',
    mutate: (rig) => {
      (rig as any).constraints = [{ name: 'settle', type: 'physics', bone: 'mass', x: 1, ROTATE: 1 }];
    },
  },
  {
    name: 'RF20_an_attachment_key_nothing_reads',
    origin:
      'the emitter reaches an attachment only through a slot it is going to draw, so a check riding along with ' +
      'it would inherit that blind spot — the shape #293 was lost in. This walk visits the skin table itself',
    expect: 'skin "default" slot "near" attachment "probe_region" (region) has a key this compiler does not read: "imgae"',
    mutate: (rig) => {
      (rig as any).slots.find((sl: any) => sl.name === 'near').attachment = 'probe_region';
      (rig as any).skins = { default: { near: { probe_region: { imgae: 'plates/05_pool.png' } } } };
    },
  },
  {
    name: 'RF21_a_mesh_generator_key_nothing_reads',
    origin:
      'two levels below the skin table, and dispatched on `kind` rather than on `type`: a `grid` takes `cols` ' +
      'and a `ring` takes `controls`, so one flattened key set over the four kinds would accept either on both',
    expect: 'generator (grid) has a key this compiler does not read: "colls" (did you mean "cols"?)',
    mutate: (rig) => {
      (rig as any).slots.find((sl: any) => sl.name === 'near').attachment = 'probe_grid';
      (rig as any).skins = {
        default: {
          near: {
            probe_grid: {
              type: 'mesh',
              image: 'plates/05_pool.png',
              generator: { kind: 'grid', cols: 2, rows: 2, colls: 3 },
            },
          },
        },
      };
    },
  },
  {
    name: 'RF22_an_invariants_key_nothing_reads',
    origin:
      'the block that turns assertions on and off, where a key nothing reads is a check nobody asked for and ' +
      'nobody notices the absence of — the same failure mode `deformMayFold`\'s own name check was written for',
    expect: '"invariants" has a key this compiler does not read: "meshVertices"',
    mutate: (rig) => {
      (rig as any).invariants.meshVertices = 400;
    },
  },
  // 🔒 `invariants.idleDrivesMeshes` turns A15 off (issue #855), so every
  // spelling that would switch it off with no reason attached is refused by
  // name — the `deformMayFold` standard, and one row per way to miss it.
  {
    name: 'RF84_an_idle_mesh_declaration_with_no_why',
    origin: 'an exemption with no reason is how a defect ships as a decision — the `deformMayFold` standard',
    expect: 'invariants.idleDrivesMeshes needs a "why" (a non-blank string), got none',
    mutate: (rig) => {
      (rig as any).invariants.idleDrivesMeshes = {};
    },
  },
  {
    name: 'RF85_an_idle_mesh_declaration_with_a_blank_why',
    origin: 'whitespace is a reason nobody wrote',
    expect: 'invariants.idleDrivesMeshes needs a "why" (a non-blank string), got "   "',
    mutate: (rig) => {
      (rig as any).invariants.idleDrivesMeshes = { why: '   ' };
    },
  },
  {
    name: 'RF86_an_idle_mesh_declaration_whose_why_is_not_a_string',
    origin:
      'a number where the reason goes still reads as "declared" to anybody skimming the spec. Since issue #890 the ' +
      'type half is the type walk\'s, which runs before any field check reads a value; the blank and absent halves ' +
      'above keep their own sentence',
    expect: 'invariants.idleDrivesMeshes.why is a number 42; a string is required',
    mutate: (rig) => {
      (rig as any).invariants.idleDrivesMeshes = { why: 42 };
    },
  },
  {
    name: 'RF87_an_idle_mesh_declaration_spelled_as_a_bare_true',
    origin: 'the obvious spelling of a switch, and exactly the one with no reason attached',
    expect: 'invariants.idleDrivesMeshes is true, expected { "why":',
    mutate: (rig) => {
      (rig as any).invariants.idleDrivesMeshes = true;
    },
  },
  {
    name: 'RF88_an_idle_mesh_declaration_key_nothing_reads',
    origin: 'a misspelled `why` would otherwise arrive as the missing-why refusal and send the author looking for the wrong fault',
    expect: 'invariants.idleDrivesMeshes has a key this compiler does not read: "reason"',
    mutate: (rig) => {
      (rig as any).invariants.idleDrivesMeshes = { why: 'a painting rig', reason: 'sway' };
    },
  },
  // 🔒 A number the skeleton file cannot carry (issue #881). JSON reads `1e309`
  // as Infinity and the emitter wrote it as `null`, green; `1e308` is a finite
  // double whose float32 is Infinity and did the same. One walk over the file
  // refuses both, so these rows are one per SURFACE the sweep found written
  // through — a bone, an attachment, a constraint and the invariants block —
  // plus the float32 line itself. `writeJsonAsAuthored` spells what JSON.stringify
  // would turn into `null`.
  {
    name: 'RF94_a_bone_stated_at_1e309_is_refused_by_the_bone_the_field_and_Infinity',
    origin: 'issue #881: `x: 1e309` on a bone built green as `"x": null`, which the runtime reads as 0 — a value the spec never stated',
    expect: 'bone "root" x is Infinity; a number in this file is finite at float32 precision',
    mutate: (rig) => {
      (rig as any).bones.find((b: any) => b.name === 'root').x = Infinity;
    },
  },
  {
    name: 'RF95_a_finite_double_past_float32_is_refused_as_the_file_would_carry_it',
    origin: 'issue #881: every emitted number is rounded to a float32 and Math.fround(1e308) is Infinity — measured, 1e308 emitted the same `null` 1e309 did, and 3.4028234663852886e38 did not',
    expect: 'bone "root" rotation is 1e+308; a number in this file is finite at float32 precision',
    mutate: (rig) => {
      (rig as any).bones.find((b: any) => b.name === 'root').rotation = 1e308;
    },
  },
  {
    name: 'RF96_an_attachment_rotation_at_minus_infinity_is_refused_by_its_skin_slot_and_attachment',
    origin: 'issue #881: a region attachment\'s x, y, rotation, scale and size were each emitted as `null` with the gate green',
    expect: 'skin "default" slot "near" attachment "probe_missing" rotation is -Infinity; a number in this file is finite',
    mutate: (rig) => {
      (rig as any).skins = { default: { near: { probe_missing: { image: 'nope_not_here.png', rotation: -Infinity } } } };
    },
  },
  {
    name: 'RF97_a_constraint_mix_at_infinity_is_refused_by_the_constraint',
    origin: 'issue #881: every ik and transform constraint number the sweep planted — mix, softness, offsets, property maxima — built green as `null`',
    expect: 'constraint "reach" mix is Infinity; a number in this file is finite',
    mutate: (rig) => {
      (rig as any).constraints = [{ type: 'ik', name: 'reach', bones: ['trail_b'], target: 'trail_c', mix: Infinity }];
    },
  },
  {
    name: 'RF98_an_invariants_budget_at_infinity_is_refused_rather_than_switching_the_check_off',
    origin: 'issue #881: `meshTriangles: 1e309` changed no emitted byte and handed A13 a ceiling nothing can reach — the budget measured nothing and printed a pass',
    expect: 'invariants.meshTriangles is Infinity; a number in this file is finite',
    mutate: (rig) => {
      (rig as any).invariants.meshTriangles = Infinity;
    },
  },
  // 🔒 A value of the wrong JSON type (issue #890). #881's walk refuses every
  // NUMBER the file cannot carry, and a value that is not a number never reached
  // it: the arithmetic that read it coerced it first. Measured before the type
  // walk, 287 of 581 wrong-typed plants over 27 rig shapes built green — the
  // root bone's `"x": "5"` as 5, `true` as 1, `[1]` as 1. One row
  // per JSON type an author could put where a number goes, then one per surface.
  {
    name: 'RF104_a_bone_number_given_as_a_string_is_refused_by_the_bone_the_field_and_both_types',
    origin: 'issue #890: `"x": "5"` on the root bone built green as `"x": 5`, a value the spec spelled and never stated',
    expect: 'bone "root" x is a string "5"; a number is required',
    mutate: (rig) => {
      (rig as any).bones.find((b: any) => b.name === 'root').x = '5';
    },
  },
  {
    name: 'RF105_a_bone_number_given_as_a_boolean_is_refused',
    origin: 'issue #890: `"x": true` built green as `"x": 1` — JavaScript arithmetic reads true as one',
    expect: 'bone "root" x is a boolean true; a number is required',
    mutate: (rig) => {
      (rig as any).bones.find((b: any) => b.name === 'root').x = true;
    },
  },
  {
    name: 'RF106_a_bone_number_given_as_a_one_element_array_is_refused',
    origin: 'issue #890: `"x": [1]` built green as `"x": 1` — a one-element array coerces to its element',
    expect: 'bone "root" x is an array [1]; a number is required',
    mutate: (rig) => {
      (rig as any).bones.find((b: any) => b.name === 'root').x = [1];
    },
  },
  {
    name: 'RF107_a_json_null_on_a_number_is_refused_as_null_rather_than_read_as_absent',
    origin:
      'issue #890: `"rotation": null` built green on the segments probe with its bytes moved. `null` is a value in ' +
      'JSON, and it is accepted only where ' +
      'the field says so — a stage stated absent, a slot showing nothing — which this field does not',
    expect: 'bone "root" rotation is null; a number is required',
    mutate: (rig) => {
      (rig as any).bones.find((b: any) => b.name === 'root').rotation = null;
    },
  },
  {
    name: 'RF108_a_constraint_number_given_as_a_string_is_refused_by_the_constraint',
    origin: 'issue #890: 32 of 40 transform-constraint plants in the sweep built green, a spelt `mixRotate` among them',
    expect: 'constraint "reach" mix is a string "0.5"; a number is required',
    mutate: (rig) => {
      (rig as any).constraints = [{ type: 'ik', name: 'reach', bones: ['trail_b'], target: 'trail_c', mix: '0.5' }];
    },
  },
  {
    name: 'RF109_an_attachment_number_given_as_a_string_is_refused_by_its_skin_slot_and_attachment',
    origin: 'issue #890: 43 of 77 region-attachment plants in the sweep built green, a spelt `rotation` among them',
    expect: 'skin "default" slot "near" attachment "probe_missing" rotation is a string "90"; a number is required',
    mutate: (rig) => {
      (rig as any).skins = { default: { near: { probe_missing: { image: 'nope_not_here.png', rotation: '90' } } } };
    },
  },
  {
    name: 'RF110_a_weight_binding_with_a_string_coordinate_is_refused_by_vertex_and_binding_index',
    origin: 'issue #890: 6 of 8 mesh-binding plants built green; an element of an array is typed, not only the array',
    expect: 'skin "default" slot "near" attachment "probe_mesh" weights[1][0].x is a string "1"; a number is required',
    mutate: (rig) => {
      const bind = (x: unknown) => [{ bone: 'root', x, y: 0, weight: 1 }];
      (rig as any).skins = {
        default: {
          near: {
            probe_mesh: {
              type: 'mesh', image: 'nope_not_here.png', uvs: [0, 0, 1, 0, 1, 1], triangles: [0, 1, 2],
              weights: [bind(0), bind('1'), bind(1)],
            },
          },
        },
      };
    },
  },
  {
    name: 'RF111_a_boolean_given_as_the_string_true_is_refused',
    origin:
      'issue #890: the flags are read with `=== true`, so `"skin": "true"` on a bone compiled as a bone no skin ' +
      'gates. Measured, the gate caught it on all 10 sweep rigs — as `A38_SKIN_MEMBERS_ARE_SKIN_REQUIRED`, a ' +
      'sentence about skin membership, which is the consequence rather than the typo',
    expect: 'bone "root" skin is a string "true"; a boolean (true or false) is required',
    mutate: (rig) => {
      (rig as any).bones.find((b: any) => b.name === 'root').skin = 'true';
    },
  },
  // 🔒 A name outside an `enum` row's closed set (issue #900). #890's walk
  // types every field and deliberately not an `enum`, whose type says nothing
  // about which names exist — and three rows had nobody holding the name.
  // Measured before the set was stated: `boneIndexing` and `from.rotation`
  // built green at `5` and `"foo"`, and a generator `kind` of either threw a
  // TypeError. One row per value an author could write in the wrong place.
  {
    name: 'RF118_a_bone_indexing_outside_its_set_is_refused_naming_the_value_and_both_names',
    origin: 'issue #900: `"boneIndexing": "foo"` built green, read as the default "name" — byte for byte the build that states no key',
    expect: 'skin "default" slot "near" attachment "probe_mesh" boneIndexing is "foo"; one of "name", "raw"',
    mutate: (rig) => {
      (rig as any).skins = {
        default: {
          near: {
            probe_mesh: { type: 'mesh', image: 'nope_not_here.png', uvs: [0, 0, 1, 0, 1, 1], triangles: [0, 1, 2], vertices: [0, 0, 1, 0, 1, 1], boneIndexing: 'foo' },
          },
        },
      };
    },
  },
  {
    name: 'RF119_a_bone_indexing_given_as_a_number_is_refused_by_the_set_not_by_the_type',
    origin:
      'issue #900: `5` built green as "name" too. The type walk does not check an `enum` row, so a number there ' +
      'is a value outside the set, and it is named as one',
    expect: 'skin "default" slot "near" attachment "probe_mesh" boneIndexing is 5; one of "name", "raw"',
    mutate: (rig) => {
      (rig as any).skins = {
        default: {
          near: {
            probe_mesh: { type: 'mesh', image: 'nope_not_here.png', uvs: [0, 0, 1, 0, 1, 1], triangles: [0, 1, 2], vertices: [0, 0, 1, 0, 1, 1], boneIndexing: 5 },
          },
        },
      };
    },
  },
  {
    name: 'RF120_a_bone_indexing_one_letter_past_the_name_is_refused_rather_than_read_as_it',
    origin:
      'issue #900 wrote the set as "named" and "raw", and `"named"` built green, read as "name" — a near miss of the ' +
      'right word is exactly what a set nobody holds lets through',
    expect: 'skin "default" slot "near" attachment "probe_mesh" boneIndexing is "named"; one of "name", "raw"',
    mutate: (rig) => {
      (rig as any).skins = {
        default: {
          near: {
            probe_mesh: { type: 'mesh', image: 'nope_not_here.png', uvs: [0, 0, 1, 0, 1, 1], triangles: [0, 1, 2], vertices: [0, 0, 1, 0, 1, 1], boneIndexing: 'named' },
          },
        },
      };
    },
  },
  {
    name: 'RF121_a_rotation_source_outside_its_set_is_refused_by_the_bone',
    origin:
      'issue #900: `"rotation": "foo"` on an anchored bone built green with the bone\'s setup rotation dropped — ' +
      'byte for byte the build that states no from.rotation',
    expect: 'bone "mass_a" from.rotation is "foo"; one of "axis", "anchor"',
    mutate: (rig) => {
      (rig as any).bones.find((b: any) => b.name === 'mass_a').from.rotation = 'foo';
    },
  },
  {
    name: 'RF122_a_rotation_source_given_as_a_number_is_refused_by_the_bone',
    origin: 'issue #900: `"rotation": 5` under `from` is not a literal rotation, and it built green as no rotation at all',
    expect: 'bone "mass_a" from.rotation is 5; one of "axis", "anchor"',
    mutate: (rig) => {
      (rig as any).bones.find((b: any) => b.name === 'mass_a').from.rotation = 5;
    },
  },
  {
    name: 'RF123_a_generator_kind_outside_the_five_is_refused_naming_all_five',
    origin:
      'issue #900: the scan skipped a `kind` it had no row for as "the mesh builder\'s refusal", and the builder had ' +
      'none — it fell through to its ring branch and threw `TypeError: undefined is not an object`',
    expect: 'skin "default" slot "near" attachment "probe_mesh" generator.kind is "foo"; one of "ring", "ribbon", "contour", "grid", "segments"',
    mutate: (rig) => {
      (rig as any).skins = { default: { near: { probe_mesh: { type: 'mesh', image: 'nope_not_here.png', generator: { kind: 'foo', cols: 2, rows: 2 } } } } };
    },
  },
  {
    name: 'RF124_a_generator_kind_given_as_a_number_is_refused',
    origin: 'issue #900: `"kind": 5` threw the same TypeError',
    expect: 'skin "default" slot "near" attachment "probe_mesh" generator.kind is 5; one of "ring", "ribbon", "contour", "grid", "segments"',
    mutate: (rig) => {
      (rig as any).skins = { default: { near: { probe_mesh: { type: 'mesh', image: 'nope_not_here.png', generator: { kind: 5, cols: 2, rows: 2 } } } } };
    },
  },
  {
    name: 'RF125_a_generator_that_states_no_kind_is_refused_as_absent',
    origin: 'issue #900: a generator with no `kind` reached the same fall-through, since the scan could not choose a row for it either',
    expect: 'skin "default" slot "near" attachment "probe_mesh" generator.kind is absent; one of "ring", "ribbon", "contour", "grid", "segments"',
    mutate: (rig) => {
      (rig as any).skins = { default: { near: { probe_mesh: { type: 'mesh', image: 'nope_not_here.png', generator: { cols: 2, rows: 2 } } } } };
    },
  },
  {
    name: 'RF131_a_slot_blend_the_runtime_reads_as_no_mode_is_refused_with_the_enum_sentence',
    origin:
      'issue #946: the parser compared the name case-insensitively and built `ADDITIVE` green, while `SkeletonJson.js:124` ' +
      'reads it through `Utils.enumValue`, which upper-cases only the first letter — `tools/pose_oracle.ts dump` read the ' +
      'slot as no mode (`null`), with no error',
    expect:
      'slot "near" has blend "ADDITIVE"; known: normal, additive, multiply, screen (only the first letter\'s case is free',
    mutate: (rig) => {
      (rig as any).slots.find((sl: any) => sl.name === 'near').blend = 'ADDITIVE';
    },
  },
  {
    name: 'RF142_an_ik_over_three_bones_is_refused_by_count',
    origin:
      'issue #1205: an ik over three bones loaded, built green on both profiles and moved nothing — the runtime\'s update ' +
      'applies one bone or two',
    expect:
      'ik constraint "probe_ik" names 3 bones ("trail_a", "trail_b", "trail_c"); the solver applies one or two, so a ' +
      'constraint over 3 moves nothing',
    mutate: (rig) => {
      (rig as any).constraints = [{ name: 'probe_ik', type: 'ik', bones: ['trail_a', 'trail_b', 'trail_c'], target: 'plunger_tip' }];
    },
  },
  {
    name: 'RF143_an_ik_pair_with_a_bone_between_is_refused_naming_the_bone',
    origin:
      'issue #1205: a two-bone ik whose second bone is not the first\'s child built green and solved a triangle nobody drew, ' +
      'the bone between left out of it',
    expect: 'ik constraint "probe_ik": "trail_c" is not a child of "trail_a" ("trail_b" stands between), so the two-bone solve is not of the chain drawn',
    mutate: (rig) => {
      (rig as any).constraints = [{ name: 'probe_ik', type: 'ik', bones: ['trail_a', 'trail_c'], target: 'plunger_tip' }];
    },
  },
];
/* eslint-enable @typescript-eslint/no-explicit-any */

function runRigSuite(): number {
  const opts = optsForFixture(ARTICULATED);
  const sourceText = readFileSync(opts.rigPath, 'utf8');
  const dir = mkdtempSync(join(harnessTemp(), 'rigc-rigspec-'));
  const rigPath = join(dir, 'probe.rig.json');
  let bad = 0;
  console.log(`\n── rig spec refusals (${ARTICULATED.rig}) ──`);

  // Positive control. The copy must compile to the same bytes as the original,
  // or every refusal below could be the copy's fault rather than the edit's.
  writeFileSync(rigPath, sourceText);
  const pristine = compile(opts);
  try {
    const copied = compile({ ...opts, rigPath });
    if (copied.skeletonText === pristine.skeletonText && copied.atlasText === pristine.atlasText) {
      console.log('  PASS  CONTROL_RIG_COPY_COMPILES_IDENTICALLY');
    } else {
      bad++;
      console.log('  FAIL  CONTROL_RIG_COPY_COMPILES_IDENTICALLY: the untouched copy emitted different bytes');
    }
  } catch (err) {
    bad++;
    console.log(`  FAIL  CONTROL_RIG_COPY_COMPILES_IDENTICALLY: ${(err as Error).message}`);
  }

  for (const mutant of RIG_MUTANTS) {
    const rig = JSON.parse(sourceText) as Record<string, unknown>;
    mutant.mutate(rig);
    writeJsonAsAuthored(rigPath, rig);
    let message: string | null = null;
    try {
      compile({ ...opts, rigPath });
    } catch (err) {
      message = err instanceof CompileError ? err.message : `NOT a CompileError: ${(err as Error).message}`;
    }
    if (message !== null && message.includes(mutant.expect)) {
      console.log(`  PASS  ${mutant.name}`);
      console.log(`          refused with: ${message}`);
      console.log(`          origin: ${mutant.origin}`);
    } else {
      bad++;
      console.log(
        `  FAIL  ${mutant.name}: expected a refusal naming ${JSON.stringify(mutant.expect)}, got ` +
          (message === null ? 'a clean compile — the broken rig went through' : message),
      );
    }
  }

  // --- the other side of RF142/RF143 (issue #1205) -----------------------------
  //
  // The two ik shapes the solver applies as drawn, on the chain those two broke:
  // one bone, and a parent with its child. A shape rule that refused either would
  // refuse every ik of every corpus counted for the issue.
  {
    const rig = JSON.parse(sourceText) as Record<string, unknown>;
    rig.constraints = [
      { name: 'probe_one', type: 'ik', bones: ['trail_a'], target: 'plunger_tip' },
      { name: 'probe_pair', type: 'ik', bones: ['trail_b', 'trail_c'], target: 'plunger_tip' },
    ];
    writeJsonAsAuthored(rigPath, rig);
    let message: string | null = null;
    let emitted = 0;
    try {
      const built = JSON.parse(compile({ ...opts, rigPath }).skeletonText) as { constraints?: Array<{ type?: string }> };
      emitted = (built.constraints ?? []).filter((c) => c.type === 'ik').length;
    } catch (err) {
      message = (err as Error).message;
    }
    bad += reportCase(
      'RF144_an_ik_over_one_bone_and_one_over_a_parent_and_its_child_compile',
      message === null && emitted === 2,
      message === null ? `compiled; the skeleton carries ${emitted} ik constraint(s) of the 2 stated` : `refused: ${message}`,
      'issue #1205\'s positive control: the shape rule reads the count and the second bone\'s parent, and both of these are the shapes the solver applies',
    );
  }

  // --- the other side of the unknown-key refusal (issue #545) ---------------
  //
  // 🔒 **A check that refuses everything is not a check.** Nine of the cases
  // above break a rig by adding a key; these two are what stop the repair from
  // being "refuse any key you do not immediately recognise". The first plants a
  // LEGAL optional key at every shape the mutants broke — a `note` at the root,
  // `color` and `icon` on a bone, `dark` on a slot — and requires the same
  // bytes out as the untouched rig. The second is the corpus: every rig spec
  // this repository has, parsed.
  {
    const rig = JSON.parse(sourceText) as Record<string, unknown>;
    const bones = rig.bones as Array<Record<string, unknown>>;
    const slots = rig.slots as Array<Record<string, unknown>>;
    rig.note = `${String(rig.note)} (tolerance control)`;
    bones.find((b) => b.name === 'cam')!.color = '00ff00ff';
    bones.find((b) => b.name === 'cam')!.icon = 'circle';
    slots.find((s) => s.name === 'pool')!.dark = '404040';
    (rig.invariants as Record<string, unknown>).massBone = 'mass';
    writeFileSync(rigPath, `${JSON.stringify(rig, null, 2)}\n`);
    let message: string | null = null;
    let moved: string | null = null;
    try {
      const built = compile({ ...opts, rigPath });
      // `dark` and the two bone affordances DO reach the artifact, so the bytes
      // are allowed to move; what must not move is anything else, and `note` is
      // emitted nowhere at all. The check is that the compile happened and that
      // the one added slot field is the only thing the skeleton gained.
      const before = JSON.parse(pristine.skeletonText) as { slots: Array<Record<string, unknown>>; bones: Array<Record<string, unknown>> };
      const after = JSON.parse(built.skeletonText) as { slots: Array<Record<string, unknown>>; bones: Array<Record<string, unknown>> };
      if (JSON.stringify(after.slots.find((s) => s.name === 'pool')?.dark) !== '"404040"') {
        moved = 'the legal `dark` did not reach the emitted slot';
      } else if (before.bones.length !== after.bones.length || before.slots.length !== after.slots.length) {
        moved = 'the tolerance edit changed the bone or slot count';
      }
    } catch (err) {
      message = (err as Error).message;
    }
    const ok = message === null && moved === null;
    if (ok) {
      console.log('  PASS  CONTROL_A_RIG_THAT_ADDS_ONLY_KNOWN_KEYS_IS_STILL_ACCEPTED');
      console.log('          a `note` at the root, `color` and `icon` on a bone, `dark` on a slot and a known `invariants` field: compiled, and the emitted slot carries the new `dark`');
      console.log('          origin: the refusal is a subtraction of the known set from the author\'s, so a wrong known set refuses correct work — and that failure looks exactly like the gate working');
    } else {
      bad++;
      console.log(`  FAIL  CONTROL_A_RIG_THAT_ADDS_ONLY_KNOWN_KEYS_IS_STILL_ACCEPTED: ${message ?? moved}`);
    }
  }

  // --- invariants.idleDrivesMeshes, end to end (issue #855) -----------------
  //
  // The A15 rows in `MUTANTS` hand the gate a rig info with the declaration
  // already in it, so they cannot see whether a rig SPEC's declaration ever
  // reaches it. These two compile one: the declaration must arrive in
  // `RigInfo` word for word and change no emitted byte, and the gate must then
  // read it — here as stale, because this fixture's `idle` keys `cam` alone and
  // `cam` drives no mesh, which is the fixture saying so rather than an edit.
  {
    const why = 'a painting rig: the idle sways every layer on purpose';
    const rig = JSON.parse(sourceText) as Record<string, unknown>;
    (rig.invariants as Record<string, unknown>).idleDrivesMeshes = { why };
    writeFileSync(rigPath, `${JSON.stringify(rig, null, 2)}\n`);
    let built: CompileResult | null = null;
    let message: string | null = null;
    try {
      built = compile({ ...opts, rigPath });
    } catch (err) {
      message = (err as Error).message;
    }
    const sameBytes = built !== null && built.skeletonText === pristine.skeletonText && built.atlasText === pristine.atlasText;
    bad += reportCase(
      'IDM01_AN_IDLE_MESH_DECLARATION_REACHES_RIG_INFO_AND_CHANGES_NO_BYTE',
      built !== null && sameBytes && built.rig.idleDrivesMeshes === why && pristine.rig.idleDrivesMeshes === null,
      built === null
        ? `the declaring rig was refused: ${message}`
        : `rig info carries ${JSON.stringify(built.rig.idleDrivesMeshes)} (the undeclared build: ` +
            `${JSON.stringify(pristine.rig.idleDrivesMeshes)}), and the emitted skeleton and atlas are ` +
            `${sameBytes ? 'byte-identical to the undeclared build' : 'DIFFERENT from the undeclared build'}`,
      'a declaration is a statement to the gate; one that moved a byte would be a second emit path, and one that ' +
        'never reached `RigInfo` would leave every A15 row in the mutation suite testing a rig info no spec can produce',
    );
    const report =
      built === null
        ? null
        : validate({
            skeletonText: built.skeletonText,
            atlasText: built.atlasText,
            atlasDir: opts.outDir,
            declaredDurations: built.declaredDurations,
            modelText: modelDocument(built.model, built.skeletonText, built.atlasText),
            rig: built.rig,
            profile: 'rig-play',
          });
    const said = report?.failures.find((f) => f.assertion === 'A15_IDLE_NO_MESH_BONE_KEYS')?.detail ?? '';
    bad += reportCase(
      'IDM02_THE_GATE_REFUSES_A_COMPILED_DECLARATION_WHOSE_IDLE_KEYS_NO_MESH_BONE',
      said.includes('"idle" keys no bone that drives a mesh') && said.includes(`("${why}")`),
      said === '' ? `A15 did not fail on the declaring build: [${report?.failures.map((f) => f.assertion).join(', ') ?? 'not built'}]` : said,
      'the stale-declaration refusal read off a rig spec rather than a hand-made rig info — the fixture\'s idle keys ' +
        'only `cam`, so the declaration switches off nothing and has to be named for it',
    );
  }

  {
    const specs = everySpec(ROOT, '"rigc-rig/1"');
    const refused: string[] = [];
    for (const path of specs) {
      try {
        parseRigSpec(JSON.parse(readFileSync(path, 'utf8')), path);
      } catch (err) {
        refused.push(`${relative(ROOT, path)}: ${(err as Error).message}`);
      }
    }
    const ok = specs.length > 0 && refused.length === 0;
    if (ok) {
      console.log('  PASS  CONTROL_EVERY_RIG_SPEC_IN_THIS_REPOSITORY_PARSES_CLEAN');
      console.log(`          ${specs.length} spec(s) parsed — the gallery, the transcriptions and every benchmark run, which is the format as it is actually written`);
      console.log(
        '          origin: `MP30` is this control for the motion spec and it is what caught the `loop` mistake ' +
          'there; the rig spec had no equivalent, so issue #545\'s refusal shipped against a corpus nobody had ' +
          'run it over. Measured before the refusal was written: 0 of these 39 carried a key outside the ' +
          'declared shapes, which is what made it a change with no migration',
      );
    } else {
      bad++;
      console.log(
        `  FAIL  CONTROL_EVERY_RIG_SPEC_IN_THIS_REPOSITORY_PARSES_CLEAN: ${
          specs.length === 0 ? 'found no rig specs at all, which is not a pass' : `${refused.length} refused — ${refused[0]}`
        }`,
      );
    }
  }

  // --- numbers the file cannot carry, off the rig spec's own route (issue #881)
  //
  // RF94–RF98 above are the refusal on each surface. These are what a row in
  // `RIG_MUTANTS` cannot say: the NaN only a library caller can hand in, the
  // legal edge that must still build (and build twice alike), the CLI writing
  // nothing, and the same walk over the two other files whose numbers reach
  // the skeleton. They are cases rather than rows because the manifest and
  // motion ones are not broken rig specs, and the summary counts rows as that.
  {
    const MARK = 'a number in this file is finite at float32 precision';
    const refusalOf = (fn: () => unknown): string => {
      try {
        fn();
        return '';
      } catch (err) {
        return err instanceof CompileError ? err.message : `NOT a CompileError: ${(err as Error).message}`;
      }
    };
    const edited = (edit: (rig: { bones: Array<Record<string, unknown>> } & Record<string, unknown>) => void) => {
      const rig = JSON.parse(sourceText) as { bones: Array<Record<string, unknown>> } & Record<string, unknown>;
      edit(rig);
      return rig;
    };
    const rootOf = (rig: { bones: Array<Record<string, unknown>> }): Record<string, unknown> => {
      const root = rig.bones.find((b) => b.name === 'root');
      if (root === undefined) throw new Error(`${ARTICULATED.rig} declares no bone "root"`);
      return root;
    };

    // (c) JSON cannot spell NaN, so a file cannot carry one — the library can.
    const nanSaid = refusalOf(() => parseRigSpec(edited((rig) => { rootOf(rig).x = Number.NaN; }), 'api-rig'));
    bad += reportCase(
      'RF99_A_NAN_HANDED_TO_THE_LIBRARY_IS_REFUSED_BY_THE_BONE_AND_THE_FIELD',
      nanSaid.startsWith(`api-rig: bone "root" x is NaN; ${MARK}`),
      nanSaid === '' ? 'parseRigSpec accepted a bone at x = NaN' : `refused with: ${nanSaid}`,
      'JSON has no NaN, so no rig spec FILE can state one; `parseRigSpec` is exported and takes an object, and an ' +
        'object can — so the walk is the parser\'s, not the file reader\'s',
    );

    // (d)+(e) the legal edge: the largest float32 and a negative zero build, pass the gate, and build alike twice.
    {
      const edge = edited((rig) => {
        rootOf(rig).x = FLOAT32_MAX;
        rootOf(rig).rotation = -0;
      });
      writeJsonAsAuthored(rigPath, edge);
      const spelled = readFileSync(rigPath, 'utf8');
      let message = '';
      let report: ReturnType<typeof validate> | null = null;
      let emitted: unknown;
      try {
        const first = compile({ ...opts, rigPath });
        const second = compile({ ...opts, rigPath });
        emitted = (JSON.parse(first.skeletonText) as { bones: Array<Record<string, unknown>> }).bones.find((b) => b.name === 'root')?.x;
        report = validate({
          skeletonText: first.skeletonText,
          atlasText: first.atlasText,
          atlasDir: opts.outDir,
          declaredDurations: first.declaredDurations,
          rig: first.rig,
          profile: 'rig-play',
          modelText: modelDocument(first.model, first.skeletonText, first.atlasText),
          reEmit: gateTextsOf(second),
        });
      } catch (err) {
        message = (err as Error).message;
      }
      const probes: string[] = [];
      if (!spelled.includes('"rotation": -0') || !spelled.includes(`"x": ${String(FLOAT32_MAX)}`)) {
        probes.push('the harness did not write -0 and the largest float32 as literals');
      }
      if (message !== '') probes.push(`the legal edge was refused: ${message}`);
      if (report !== null && report.failures.length > 0) {
        probes.push(`the gate failed it: ${[...new Set(report.failures.map((f) => f.assertion))].join(', ')}`);
      }
      if (report !== null && !report.passed.includes('A18_DETERMINISTIC_EMIT')) probes.push('A18 did not pass on two compiles of it');
      if (typeof emitted !== 'number' || Math.fround(emitted) !== FLOAT32_MAX) probes.push(`root x was emitted as ${JSON.stringify(emitted)}, which is not the largest float32`);
      bad += reportCase(
        'RF100_THE_LARGEST_FLOAT32_AND_A_NEGATIVE_ZERO_STILL_BUILD_GREEN_AND_BUILD_ALIKE_TWICE',
        probes.length === 0,
        probes.length === 0
          ? `root x ${String(FLOAT32_MAX)} and rotation -0: compiled, gate green, A18 passed, x emitted as ${JSON.stringify(emitted)}`
          : probes.join('; '),
        'the positive control for RF94–RF98: a rule that refused every large number would print the same sentences, ' +
          'and 3.4028234663852886e38 is the last double that is still a number once the file rounds it to a float32',
      );
    }

    // (3) nothing is written: the CLI's `build` refuses before it writes a file.
    {
      const work = mkdtempSync(join(harnessTemp(), 'rigc-finite-'));
      const planted = join(work, 'planted.rig.json');
      writeJsonAsAuthored(planted, edited((rig) => { rootOf(rig).x = Infinity; }));
      const out = join(work, 'out');
      const run = runCli(['build', '--rig', planted, '--motion', opts.motionPath, '--manifest', opts.manifestPath ?? '', '--out', out]);
      const written = existsSync(out) ? readdirSync(out) : [];
      const probes: string[] = [];
      if (run.status === 0) probes.push('build exited 0');
      if (!run.stderr.includes(`bone "root" x is Infinity; ${MARK}`)) probes.push(`build said ${JSON.stringify(run.stderr.trim().split('\n').slice(-2).join(' | '))}`);
      if (written.length > 0) probes.push(`build wrote ${written.length} file(s) into --out: ${written.slice(0, 3).join(', ')}`);
      bad += reportCase(
        'RF101_A_BUILD_REFUSED_FOR_A_NUMBER_THE_FILE_CANNOT_CARRY_WRITES_NOTHING',
        probes.length === 0,
        probes.length === 0 ? `exit ${String(run.status)}, the bone named on stderr, --out ${existsSync(out) ? 'empty' : 'never created'}` : probes.join('; '),
        'emit only after green: a skeleton with "x": null on disk outlives the console line that refused it',
      );
    }

    // The manifest and the motion spec: the same walk over the other two files whose numbers are emitted.
    {
      const manifestPath = opts.manifestPath;
      const work = mkdtempSync(join(harnessTemp(), 'rigc-finite-inputs-'));
      let manifestSaid = 'the fixture has no manifest';
      if (manifestPath !== undefined) {
        const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as { crop: Record<string, unknown> };
        manifest.crop.h = Infinity;
        // Beside the original, so every plate path in it still resolves.
        const planted = join(dirname(manifestPath), 'finite_probe.manifest.json');
        writeJsonAsAuthored(planted, manifest);
        manifestSaid = refusalOf(() => compile({ ...opts, manifestPath: planted }));
        rmSync(planted);
        bad += reportCase(
          'RF102_A_MANIFEST_NUMBER_THE_FILE_CANNOT_CARRY_IS_REFUSED_BY_ITS_PATH',
          manifestSaid.startsWith(`${planted}: crop.h is Infinity; ${MARK}`),
          manifestSaid === '' ? 'a manifest crop of height 1e309 compiled' : `refused with: ${manifestSaid}`,
          'issue #881, measured before the change: `crop.h: 1e309` built with `"height": null` in the skeleton header ' +
            'and was caught only through A20 on this probe\'s weighted meshes — a rig without them would have gone green',
        );
      }
      const motion = JSON.parse(readFileSync(opts.motionPath, 'utf8')) as {
        animations: Record<string, { tracks: Array<{ keys: Array<{ v?: unknown[] }> }> }>;
      };
      const [animation, anim] = Object.entries(motion.animations)[0] ?? [];
      const key = anim?.tracks[0]?.keys.findIndex((k) => Array.isArray(k.v) && typeof k.v[0] === 'number') ?? -1;
      const motionAt = (value: number): string => {
        const edit = JSON.parse(JSON.stringify(motion)) as typeof motion;
        const values = edit.animations[animation ?? '']?.tracks[0]?.keys[key]?.v;
        if (values === undefined) return 'the probe motion has no numeric key to plant';
        values[0] = value;
        const planted = join(work, 'planted.motion.json');
        writeJsonAsAuthored(planted, edit);
        return refusalOf(() => compile({ ...opts, motionPath: planted }));
      };
      const overflow = motionAt(1e308);
      const infinite = motionAt(Infinity);
      const at = `\`animations.${animation ?? ''}.tracks[0].keys[${key}].v[0]\``;
      // A field `parseMotionSpec` checks itself keeps that check's sentence: the walk runs after it.
      const physics = Object.entries((motion as { physics?: Record<string, Record<string, unknown>> }).physics ?? {})[0];
      let tuned = 'the probe motion has no physics entry to plant';
      if (physics !== undefined) {
        const edit = JSON.parse(JSON.stringify(motion)) as { physics: Record<string, Record<string, unknown>> };
        edit.physics[physics[0]].strength = Infinity;
        const planted = join(work, 'physics.motion.json');
        writeJsonAsAuthored(planted, edit);
        tuned = refusalOf(() => compile({ ...opts, motionPath: planted }));
      }
      bad += reportCase(
        'RF103_A_MOTION_NUMBER_THE_FILE_CANNOT_CARRY_IS_REFUSED_BY_ITS_PATH_AND_A_CHECKED_FIELD_KEEPS_ITS_SENTENCE',
        overflow.includes(`${at} is 1e+308; ${MARK}`) &&
          infinite.includes(`${at} is Infinity; ${MARK}`) &&
          tuned.includes('every tuning field of a physics constraint is a finite number') &&
          !tuned.includes(MARK),
        `key at 1e308: ${overflow === '' ? 'compiled' : overflow} | key at 1e309: ${infinite === '' ? 'compiled' : infinite} | ` +
          `physics strength at 1e309: ${tuned === '' ? 'compiled' : tuned}`,
        'issue #881, measured before the change: a motion key at 1e308 built green with a `null` in it, and one at ' +
          '1e309 was refused only later, by the timeline compiler — the walk runs after every field check ' +
          '`parseMotionSpec` makes, so a checked field such as a physics tuning number keeps its own sentence',
      );
    }
  }

  // --- values of the wrong type, off the rig spec's own route (issue #890) --
  //
  // RF104–RF111 are the refusal on the rig spec's surfaces. These are what a
  // row in `RIG_MUTANTS` cannot say: the motion spec and the manifest, the legal
  // spellings of a number that must still build alike, the CLI writing nothing,
  // and the two claims that make the type table a table rather than a list —
  // that it types exactly the keys the scan admits, and that each checked type
  // is the one the interface declares.
  {
    const TYPE_MARK = 'a number is required';
    const refusalOf = (fn: () => unknown): string => {
      try {
        fn();
        return '';
      } catch (err) {
        return err instanceof CompileError ? err.message : `NOT a CompileError: ${(err as Error).message}`;
      }
    };
    const work = mkdtempSync(join(harnessTemp(), 'rigc-types-'));

    // (e) the motion spec: a field nothing in `parseMotionSpec` reads, refused by
    // its path — and a field it does read keeps its own sentence.
    {
      const motion = JSON.parse(readFileSync(opts.motionPath, 'utf8')) as {
        animations: Record<string, unknown>;
        physics?: Record<string, Record<string, unknown>>;
      };
      const ikEdit = JSON.parse(JSON.stringify(motion)) as typeof motion;
      ikEdit.animations.type_probe = { duration: 1, tracks: [], ik: [{ constraint: 'reach', keys: [{ t: 0, mix: '1' }] }] };
      const ikPath = join(work, 'ik.motion.json');
      writeFileSync(ikPath, `${JSON.stringify(ikEdit, null, 2)}\n`);
      const ikSaid = refusalOf(() => compile({ ...opts, motionPath: ikPath }));
      const physics = Object.entries(motion.physics ?? {})[0];
      let tuned = 'the probe motion has no physics entry to plant';
      if (physics !== undefined) {
        const edit = JSON.parse(JSON.stringify(motion)) as { physics: Record<string, Record<string, unknown>> };
        edit.physics[physics[0]].strength = 'stiff';
        const planted = join(work, 'physics.motion.json');
        writeFileSync(planted, `${JSON.stringify(edit, null, 2)}\n`);
        tuned = refusalOf(() => compile({ ...opts, motionPath: planted }));
      }
      bad += reportCase(
        'RF112_A_MOTION_VALUE_OF_THE_WRONG_TYPE_IS_REFUSED_BY_ITS_PATH_AND_A_CHECKED_FIELD_KEEPS_ITS_SENTENCE',
        ikSaid.startsWith(`${ikPath}: \`animations."type_probe".ik[0].keys[0].mix\` is a string "1"; ${TYPE_MARK}`) &&
          tuned.includes('every tuning field of a physics constraint is a finite number') &&
          !tuned.includes(TYPE_MARK),
        `ik key mix "1": ${ikSaid === '' ? 'compiled' : ikSaid} | physics strength "stiff": ${tuned === '' ? 'compiled' : tuned}`,
        'issue #890, measured before the walk: all 303 wrong-typed plants over 18 motion shapes were refused, but by ' +
          'the timeline compiler, and 7 of those sentences named another fault (`"float": "1"` as *float 1 is not ' +
          'finite*). The walk runs after every field check `parseMotionSpec` makes, so a checked field keeps its own',
      );
    }

    // (f) the manifest: `crop.h` spelt as a string, refused by its path.
    if (opts.manifestPath !== undefined) {
      const manifest = JSON.parse(readFileSync(opts.manifestPath, 'utf8')) as { crop: Record<string, unknown> };
      const stated = manifest.crop.h;
      manifest.crop.h = String(stated);
      // Beside the original, so every plate path in it still resolves.
      const planted = join(dirname(opts.manifestPath), 'type_probe.manifest.json');
      writeFileSync(planted, `${JSON.stringify(manifest, null, 2)}\n`);
      const said = refusalOf(() => compile({ ...opts, manifestPath: planted }));
      rmSync(planted);
      bad += reportCase(
        'RF113_A_MANIFEST_NUMBER_SPELT_AS_A_STRING_IS_REFUSED_BY_ITS_PATH',
        said.startsWith(`${planted}: crop.h is a string ${JSON.stringify(String(stated))}; ${TYPE_MARK}`),
        said === '' ? `a manifest crop of height ${JSON.stringify(String(stated))} compiled` : `refused with: ${said}`,
        'issue #890, measured before the walk: 62 of 84 wrong-typed plants on the three fixture manifests built ' +
          'green, and a spelt `crop.h` that was caught was caught as *the plate is 256x256 but the window is 256x256*',
      );
    }

    // (h) the legal spellings of a number: -0, 1.0, 1e3 and the largest float32
    // build green, A18 holds, and they emit the same bytes as the plain twin.
    {
      const MARK = '__rigc_type_literal__';
      const spelled = (rotation: string, scaleX: string, y: string): string => {
        const rig = JSON.parse(sourceText) as { bones: Array<Record<string, unknown>> };
        const root = rig.bones.find((b) => b.name === 'root');
        if (root === undefined) return '';
        root.x = FLOAT32_MAX;
        root.rotation = `${MARK}${rotation}`;
        root.scaleX = `${MARK}${scaleX}`;
        root.y = `${MARK}${y}`;
        return `${JSON.stringify(rig, null, 2).replace(new RegExp(`"${MARK}([^"]*)"`, 'g'), '$1')}\n`;
      };
      const literalPath = join(dirname(rigPath), 'literal.rig.json');
      const plainPath = join(dirname(rigPath), 'plain.rig.json');
      const literalText = spelled('-0', '1.0', '1e3');
      writeFileSync(literalPath, literalText);
      writeFileSync(plainPath, spelled('0', '1', '1000'));
      const probes: string[] = [];
      if (!literalText.includes('"rotation": -0') || !literalText.includes('"scaleX": 1.0') || !literalText.includes('"y": 1e3')) {
        probes.push('the harness did not write -0, 1.0 and 1e3 as literals');
      }
      try {
        const first = compile({ ...opts, rigPath: literalPath });
        const second = compile({ ...opts, rigPath: literalPath });
        const plain = compile({ ...opts, rigPath: plainPath });
        const report = validate({
          skeletonText: first.skeletonText,
          atlasText: first.atlasText,
          atlasDir: opts.outDir,
          declaredDurations: first.declaredDurations,
          rig: first.rig,
          profile: 'rig-play',
          modelText: modelDocument(first.model, first.skeletonText, first.atlasText),
          reEmit: gateTextsOf(second),
        });
        if (report.failures.length > 0) probes.push(`the gate failed it: ${[...new Set(report.failures.map((f) => f.assertion))].join(', ')}`);
        if (!report.passed.includes('A18_DETERMINISTIC_EMIT')) probes.push('A18 did not pass on two compiles of it');
        if (first.skeletonText !== plain.skeletonText) probes.push('the literal spellings emitted different bytes from 0, 1 and 1000');
      } catch (err) {
        probes.push(`the legal spellings were refused: ${(err as Error).message}`);
      }
      bad += reportCase(
        'RF114_NEGATIVE_ZERO_ONE_POINT_ZERO_1E3_AND_THE_LARGEST_FLOAT32_BUILD_GREEN_ALIKE_TWICE_AND_AS_THEIR_PLAIN_TWIN',
        probes.length === 0,
        probes.length === 0
          ? `root rotation -0, scaleX 1.0, y 1e3 and x ${String(FLOAT32_MAX)}: compiled, gate green, A18 passed, bytes equal to the build spelling 0, 1 and 1000`
          : probes.join('; '),
        'the positive control for RF104–RF113: a type is a property of the JSON value, not of its spelling, so a rule ' +
          'that refused any of these would be reading the text rather than the number',
      );
    }

    // (i) the type tables type exactly the keys the key tables admit.
    {
      const compare = (keys: Record<string, readonly string[]>, types: Record<string, Record<string, unknown>>, label: string): string[] => {
        const faults: string[] = [];
        for (const shape of Object.keys(keys)) if (!(shape in types)) faults.push(`${label}: shape ${shape} has keys and no type row`);
        for (const shape of Object.keys(types)) if (!(shape in keys)) faults.push(`${label}: type row ${shape} has no key set`);
        for (const [shape, list] of Object.entries(keys)) {
          const row = types[shape];
          if (row === undefined) continue;
          for (const key of list) if (!(key in row)) faults.push(`${label}: ${shape}.${key} is admitted by the scan and has no type`);
          for (const key of Object.keys(row)) if (!list.includes(key)) faults.push(`${label}: ${shape}.${key} is typed and the scan does not admit it`);
        }
        return faults;
      };
      const faults = [...compare(RIG_KEYS, RIG_TYPES, 'rig'), ...compare(MOTION_KEYS, MOTION_TYPES, 'motion')];
      const planted = [
        ...(raisedBy(compare({ P: ['a', 'b'] }, { P: { a: 'number' } }, 'plant'), { at: 'plant: P.b is admitted by the scan and has no type' }).length === 1 ? [] : ['a key with no type was not faulted']),
        ...(raisedBy(compare({ P: ['a'] }, { P: { a: 'number', b: 'string' } }, 'plant'), { at: 'plant: P.b is typed and the scan does not admit it' }).length === 1 ? [] : ['a typed key the scan does not admit was not faulted']),
        ...(raisedBy(compare({ P: ['a'] }, {}, 'plant'), { at: 'plant: shape P has keys and no type row' }).length === 1 ? [] : ['a shape with no type row was not faulted']),
      ];
      const unknownTypes = [...Object.entries(RIG_TYPES), ...Object.entries(MOTION_TYPES), ...Object.entries(MANIFEST_TYPES)].flatMap(
        ([shape, row]) => Object.entries(row).filter(([, t]) => !(SPEC_VALUE_TYPES as readonly string[]).includes(t)).map(([k, t]) => `${shape}.${k} is typed "${t}", which is not a type the walk knows`),
      );
      const keyCount = [...Object.values(RIG_KEYS), ...Object.values(MOTION_KEYS)].reduce((n, list) => n + list.length, 0);
      const probes = [...faults, ...planted, ...unknownTypes];
      bad += reportCase(
        'RF115_EVERY_KEY_THE_SCAN_ADMITS_HAS_A_TYPE_AND_NO_TYPED_KEY_IS_UNKNOWN_TO_THE_SCAN',
        probes.length === 0 && keyCount > 0,
        probes.length === 0
          ? `${Object.keys(RIG_TYPES).length} rig and ${Object.keys(MOTION_TYPES).length} motion shape(s), ${keyCount} key(s), each set equal to its type row; a missing type, an extra type and a missing row were each faulted`
          : probes.join('; '),
        'a key the scan admits and the type table does not know would pass the walk untyped — exactly the silence ' +
          'the walk exists to remove — so the two tables are held equal here as well as by `satisfies` in the source',
      );
    }

    // The checked types agree with the declarations they shadow, and the
    // manifest's rows are its interfaces' field lists (it has no key set).
    {
      const sources = ['src/rig.ts', 'src/types.ts', 'src/trackgen.ts', 'src/deformgen.ts'].map((rel) => readFileSync(join(ROOT, rel), 'utf8'));
      const aliases = new Map<string, string>();
      for (const text of sources) for (const [k, v] of typeAliasesIn(text)) aliases.set(k, v);
      const declared = (shape: string): Array<[string, string]> | null => {
        const [iface, inline] = shape.split('.');
        const fields = sources.map((text) => interfaceFieldTypesIn(text, iface)).find((f) => f !== null) ?? null;
        if (fields === null || inline === undefined) return fields;
        const literal = fields.find(([k]) => k === inline)?.[1];
        const body = literal === undefined ? null : /^\{([\s\S]*)\}$/.exec(literal);
        return body === null ? null : inlineFieldTypes(body[1]);
      };
      const faults: string[] = [];
      let compared = 0;
      const tables: Array<[string, Record<string, Record<string, string>>]> = [['rig', RIG_TYPES], ['motion', MOTION_TYPES], ['manifest', MANIFEST_TYPES]];
      for (const [label, table] of tables) {
        for (const [shape, row] of Object.entries(table)) {
          const fields = declared(shape);
          if (fields === null) {
            faults.push(`${label}: ${shape} is declared nowhere this reads`);
            continue;
          }
          if (label === 'manifest') {
            for (const [k] of fields) if (!(k in row)) faults.push(`manifest: ${shape}.${k} is declared and has no type`);
            for (const k of Object.keys(row)) if (!fields.some(([f]) => f === k)) faults.push(`manifest: ${shape}.${k} is typed and not declared`);
          }
          for (const [key, text] of fields) {
            const typed = row[key];
            if (typed === undefined) continue;
            compared += 1;
            const derived = checkedTypeOf(text, aliases);
            if (derived !== null && derived !== typed) faults.push(`${label}: ${shape}.${key} is declared \`${text}\` (${derived}) and typed "${typed}"`);
            if (derived === null && (CHECKED_SPEC_VALUE_TYPES as readonly string[]).includes(typed)) {
              faults.push(`${label}: ${shape}.${key} is typed "${typed}" and declared \`${text}\`, which is not that type`);
            }
          }
        }
      }
      const noAliases = new Map<string, string>();
      const planted = [
        ...(checkedTypeOf('number', noAliases) === 'number' ? [] : ['`number` did not derive as number']),
        ...(checkedTypeOf('[number, number]', noAliases) === 'number[]' ? [] : ['a pair did not derive as number[]']),
        ...(checkedTypeOf("'a' | 'b'", noAliases) === null ? [] : ['a union of literals derived as a checked type']),
        ...(checkedTypeOf('Name', new Map([['Name', 'string']])) === 'string' ? [] : ['an alias of string did not derive through its declaration']),
        ...(JSON.stringify(inlineFieldTypes(' a: number; b?: { c: string; d: number };\n e: string[]; ')) ===
        JSON.stringify([['a', 'number'], ['b', '{ c: string; d: number }'], ['e', 'string[]']])
          ? []
          : ['the field reader does not read a nested literal whole']),
      ];
      const probes = [...faults, ...planted];
      bad += reportCase(
        'RF116_EVERY_CHECKED_TYPE_IS_THE_TYPE_ITS_INTERFACE_DECLARES',
        probes.length === 0 && compared > 0,
        probes.length === 0
          ? `${compared} typed field(s) across ${tables.map(([l, t]) => `${Object.keys(t).length} ${l}`).join(', ')} row(s) read against their declarations: every field declared a checked type is typed so, and no field is checked as a type it is not declared`
          : probes.join('; '),
        'a hand-written type beside a declaration is the antipattern this tree has a judgment about: typed `string` ' +
          'where the interface says `number`, the walk would refuse every correct rig. So each checked type is derived ' +
          'from the declaration and compared, in both directions, with the reader driven over plants it must read',
      );
    }

    // (j) nothing is written: the CLI's `build` refuses before it writes a file.
    {
      const planted = join(work, 'planted.rig.json');
      const rig = JSON.parse(sourceText) as { bones: Array<Record<string, unknown>> };
      const root = rig.bones.find((b) => b.name === 'root');
      if (root !== undefined) root.x = '5';
      writeFileSync(planted, `${JSON.stringify(rig, null, 2)}\n`);
      const out = join(work, 'out');
      const run = runCli(['build', '--rig', planted, '--motion', opts.motionPath, '--manifest', opts.manifestPath ?? '', '--out', out]);
      const probes: string[] = [];
      if (run.status !== 1) probes.push(`build exited ${String(run.status)}, not 1`);
      if (!run.stderr.includes(`bone "root" x is a string "5"; ${TYPE_MARK}`)) probes.push(`build said ${JSON.stringify(run.stderr.trim().split('\n').slice(-2).join(' | '))}`);
      if (existsSync(out)) probes.push(`build created --out (${readdirSync(out).length} file(s) in it)`);
      bad += reportCase(
        'RF117_A_BUILD_REFUSED_FOR_A_VALUE_OF_THE_WRONG_TYPE_EXITS_1_AND_CREATES_NO_OUT',
        probes.length === 0,
        probes.length === 0 ? 'exit 1, the bone and both types named on stderr, --out never created' : probes.join('; '),
        'emit only after green: a skeleton with "x": 5 on disk is a value the spec spelt and never stated, and it ' +
          'outlives the console line that refused it',
      );
    }
    rmSync(work, { recursive: true, force: true });
  }

  // --- names outside an `enum` row's set, off the rig spec's own route (#900)
  //
  // RF118–RF125 are the refusal on the rig spec's three unheld rows. These are
  // what a row in `RIG_MUTANTS` cannot say: the manifest's `mesh.kind`, which was
  // the fourth, every legal name still building green, the table claim that a
  // fifth cannot arrive unheld, an owner keeping its own sentence, and the CLI
  // writing nothing.
  {
    const refusalOf = (fn: () => unknown): string => {
      try {
        fn();
        return '';
      } catch (err) {
        return err instanceof CompileError ? err.message : `NOT a CompileError: ${(err as Error).message}`;
      }
    };
    const work = mkdtempSync(join(harnessTemp(), 'rigc-enums-'));

    // The manifest's `mesh.kind`, planted on a ring part: before the set was
    // stated it was refused as a ribbon missing its rows — a fault it did not have.
    if (opts.manifestPath !== undefined) {
      const manifest = JSON.parse(readFileSync(opts.manifestPath, 'utf8')) as { parts: Array<{ mesh?: Record<string, unknown> }> };
      const at = manifest.parts.findIndex((p) => p.mesh !== undefined && (p.mesh.kind ?? 'ring') === 'ring');
      let said = `the fixture manifest has no ring part to plant (${opts.manifestPath})`;
      let planted = '';
      if (at >= 0) {
        manifest.parts[at].mesh!.kind = 'foo';
        planted = join(dirname(opts.manifestPath), 'enum_probe.manifest.json');
        writeFileSync(planted, `${JSON.stringify(manifest, null, 2)}\n`);
        said = refusalOf(() => compile({ ...opts, manifestPath: planted }));
        rmSync(planted);
      }
      bad += reportCase(
        'RF126_A_MANIFEST_MESH_KIND_OUTSIDE_ITS_SET_IS_REFUSED_BY_ITS_PATH_RATHER_THAN_AS_A_RIBBON',
        at >= 0 && said.startsWith(`${planted}: parts[${at}].mesh.kind is "foo"; one of "ring", "ribbon"`) && !said.includes('ribbon mesh needs'),
        said === '' ? 'a ring part with mesh.kind "foo" compiled' : `refused with: ${said}`,
        'issue #900, measured before the set: the mesh checks read "foo" as a ribbon and the control-bone reader and the ' +
          'geometry builder read it as a ring, so a ring part was refused as *a ribbon mesh needs mesh.rows and a ' +
          'mesh.chain* and a ribbon part as *a mesh with no control bone deforms nothing*',
      );
    }

    // Every legal name of the four sets, and every generator kind, still builds
    // green — so the refusal above is about the name and not about the row.
    {
      const probes: string[] = [];
      const seen: string[] = [];
      const gateOf = (built: ReturnType<typeof compile>, atlasDir: string): string[] => {
        const report = validate({
          skeletonText: built.skeletonText,
          atlasText: built.atlasText,
          atlasDir,
          declaredDurations: built.declaredDurations,
          modelText: modelDocument(built.model, built.skeletonText, built.atlasText),
          rig: built.rig,
          profile: 'rig-play',
        });
        return [...new Set(report.failures.map((f) => f.assertion))];
      };
      // `from.rotation` and `mesh.kind`: every name in the set is stated in the
      // articulated fixture, and its pristine build emits the rotation it asked for.
      const rig = JSON.parse(sourceText) as { bones: Array<{ name: string; from?: { rotation?: string } }> };
      const pristine = compile(opts);
      const emittedBones = (JSON.parse(pristine.skeletonText) as { bones: Array<{ name: string; rotation?: number }> }).bones;
      const failed = gateOf(pristine, opts.outDir);
      if (failed.length > 0) probes.push(`the articulated fixture's own build failed ${failed.join(', ')}`);
      for (const source of RIG_FROM_ROTATIONS) {
        const users = rig.bones.filter((b) => b.from?.rotation === source);
        if (users.length === 0) probes.push(`no bone of the fixture states from.rotation "${source}", so it was not built`);
        for (const b of users) {
          if (emittedBones.find((e) => e.name === b.name)?.rotation === undefined) probes.push(`bone "${b.name}" (from.rotation "${source}") was emitted with no rotation`);
        }
        if (users.length > 0) seen.push(`from.rotation "${source}" (${users.length} bone(s))`);
      }
      const manifest = opts.manifestPath === undefined ? null : (JSON.parse(readFileSync(opts.manifestPath, 'utf8')) as { parts: Array<{ mesh?: { kind?: string } }> });
      for (const kind of MANIFEST_MESH_KINDS) {
        const parts = (manifest?.parts ?? []).filter((p) => p.mesh?.kind === kind);
        if (parts.length === 0) probes.push(`no part of the fixture manifest states mesh.kind "${kind}", so it was not built`);
        else seen.push(`mesh.kind "${kind}" (${parts.length} part(s))`);
      }
      // `boneIndexing`: one quad bound to `block`, three ways — by `weights`,
      // with `"name"` stated beside them, and as Spine's index run behind
      // `"raw"`. The index is the bone's place in the emitted array, which the
      // probe rig fixes; all three must emit the same attachment.
      const quad = { uvs: [0, 0, 1, 0, 1, 1, 0, 1], triangles: [0, 1, 2, 0, 2, 3], hull: 4 };
      const corners = [[-6, -4], [6, -4], [6, 4], [-6, 4]];
      const byName = { type: 'mesh', image: 'block.png', ...quad, weights: corners.map(([x, y]) => [{ bone: 'block', x, y, weight: 1 }]) };
      const forms: Record<(typeof RIG_BONE_INDEXING)[number] | 'absent', Record<string, unknown>> = {
        absent: byName,
        name: { ...byName, boneIndexing: 'name' },
        raw: { type: 'mesh', image: 'block.png', ...quad, boneIndexing: 'raw', vertices: corners.flatMap(([x, y]) => [1, 1, x, y, 1]) },
      };
      const meshes: Record<string, string> = {};
      for (const [form, mesh] of Object.entries(forms)) {
        const dirs = meshProbe(mesh);
        try {
          const built = compileProbe(dirs);
          const gate = gateOf(built, dirs.outDir);
          if (gate.length > 0) probes.push(`boneIndexing ${form}: the gate failed ${gate.join(', ')}`);
          const skins = (JSON.parse(built.skeletonText) as { skins: Array<{ attachments: Record<string, Record<string, unknown>> }> }).skins;
          meshes[form] = JSON.stringify(skins[0]?.attachments.block?.block ?? null);
        } catch (err) {
          probes.push(`boneIndexing ${form}: refused — ${(err as Error).message}`);
        } finally {
          rmSync(dirs.dir, { recursive: true, force: true });
        }
      }
      for (const form of RIG_BONE_INDEXING) {
        if (meshes[form] === undefined) continue;
        if (meshes[form] !== meshes.absent) probes.push(`boneIndexing "${form}" emitted a different mesh from the one that states no key`);
        else seen.push(`boneIndexing "${form}"`);
      }
      // Every generator kind, one slot each, on the probe's 12x8 block.
      const hull = [[3, 0], [9, 0], [12, 2], [12, 6], [9, 8], [3, 8], [0, 6], [0, 2]];
      const generators: Record<(typeof RIG_GENERATOR_KINDS)[number], Record<string, unknown>> = {
        ring: { kind: 'ring', size: [12, 8], center: [6, 4], inner: 0.45, controls: ['tip'], hull },
        ribbon: { kind: 'ribbon', size: [12, 8], rows: 3, chain: ['block', 'tip'] },
        contour: { kind: 'contour', tolerance: 1 },
        grid: { kind: 'grid', cols: 2, rows: 2 },
        segments: { kind: 'segments', cell: 4, bones: ['block'], falloff: { radius: 4 } },
      };
      const kinds = Object.keys(generators);
      const dirs = writeProbeRig({
        invariants: { meshSlots: kinds.length, meshTriangles: 400 },
        bones: [{ name: 'root' }, { name: 'block', parent: 'root', x: 0, y: 0, length: 12 }, { name: 'tip', parent: 'block', x: 6 }],
        slots: kinds.map((k) => ({ name: `gen_${k}`, bone: 'block', attachment: 'block' })),
        skins: { default: Object.fromEntries(kinds.map((k) => [`gen_${k}`, { block: { type: 'mesh', image: 'block.png', generator: generators[k as keyof typeof generators] } }])) },
      });
      try {
        const built = compileProbe(dirs);
        const gate = gateOf(built, dirs.outDir);
        if (gate.length > 0) probes.push(`the five generators: the gate failed ${gate.join(', ')}`);
        const attachments = (JSON.parse(built.skeletonText) as { skins: Array<{ attachments: Record<string, Record<string, { type?: string }>> }> }).skins[0]?.attachments ?? {};
        for (const k of kinds) {
          if (attachments[`gen_${k}`]?.block?.type !== 'mesh') probes.push(`generator "${k}" emitted no mesh`);
          else seen.push(`generator "${k}"`);
        }
      } catch (err) {
        probes.push(`the five generators were refused: ${(err as Error).message}`);
      } finally {
        rmSync(dirs.dir, { recursive: true, force: true });
      }
      bad += reportCase(
        'RF127_EVERY_NAME_IN_EVERY_STATED_SET_AND_EVERY_GENERATOR_KIND_STILL_BUILDS_GREEN',
        probes.length === 0 && seen.length > 0,
        probes.length === 0
          ? `${seen.length} legal name(s) built with the gate green: ${seen.join(', ')}; "name" and "raw" emit the mesh the unflagged build does`
          : probes.join('; '),
        'the positive control for RF118–RF126: a set that refused a name it lists would be a gate reading its own ' +
          'table wrong. "raw" is built here on a run whose indices are right, which is what makes its mesh equal the ' +
          'by-name one; what the escape costs when they are wrong is MR07\'s to show',
      );
    }

    // Every `enum` row of the three type tables has an entry, and every entry
    // is a set or an owner that reads the key — derived from the tables, so a
    // fourth unheld row is a red run rather than a comment.
    {
      const srcDir = join(ROOT, 'src');
      const sources = readdirSync(srcDir).filter((f) => f.endsWith('.ts')).sort().map((f) => readFileSync(join(srcDir, f), 'utf8'));
      const bodyOf = (name: string): string | null => {
        for (const text of sources) {
          const at = new RegExp(`^(?:export )?function ${name}\\b`, 'm').exec(text);
          if (at === null) continue;
          const rest = text.slice(at.index);
          const end = rest.search(/\n\}\n/);
          return end < 0 ? rest : rest.slice(0, end);
        }
        return null;
      };
      type EnumTables = Record<string, Record<string, SpecEnumRule>>;
      const faultsOf = (label: string, types: Record<string, Record<string, string>>, enums: EnumTables): string[] => {
        const faults: string[] = [];
        for (const [shape, row] of Object.entries(types)) {
          for (const [key, type] of Object.entries(row)) {
            const rule = enums[shape]?.[key];
            if (type !== 'enum') {
              if (rule !== undefined) faults.push(`${label}: ${shape}.${key} is typed "${type}" and has an enum entry`);
              continue;
            }
            if (rule === undefined) faults.push(`${label}: ${shape}.${key} is an enum row with neither a set nor an owner`);
            else if ('set' in rule) {
              if (rule.set.length === 0 || new Set(rule.set).size !== rule.set.length) faults.push(`${label}: ${shape}.${key} states a set that is empty or repeats a name`);
              if (rule.readAs.trim() === '') faults.push(`${label}: ${shape}.${key} states a set and not what anything else was read as`);
            } else {
              const body = bodyOf(rule.owner);
              if (body === null) faults.push(`${label}: ${shape}.${key} names owner ${rule.owner}, which no file in src/ declares`);
              else if (!new RegExp(`\\b${key}\\b`).test(body)) faults.push(`${label}: ${shape}.${key} names owner ${rule.owner}, whose body never mentions ${key}`);
            }
          }
        }
        return faults;
      };
      const tables: Array<[string, Record<string, Record<string, string>>, EnumTables]> = [
        ['rig', RIG_TYPES, RIG_ENUMS],
        ['motion', MOTION_TYPES, MOTION_ENUMS],
        ['manifest', MANIFEST_TYPES, MANIFEST_ENUMS],
      ];
      const faults = tables.flatMap(([label, types, enums]) => faultsOf(label, types, enums));
      const rows = tables.flatMap(([, types, enums]) =>
        Object.entries(types).flatMap(([shape, row]) => Object.keys(row).filter((k) => row[k] === 'enum').map((k) => enums[shape]?.[k])),
      );
      const sets = rows.filter((r) => r !== undefined && 'set' in r).length;
      // The plant's key names occur nowhere in `src/`, so an owner that is real
      // (`parseRigSpec`) and does not read the key is exactly what is planted.
      const plantTypes = { P: { planted_enum_key: 'enum', planted_number_key: 'number' } };
      const planted: ReadonlyArray<readonly [EnumTables, string, string]> = [
        [{}, 'plant: P.planted_enum_key is an enum row with neither a set nor an owner', 'an enum row with no entry'],
        [
          { P: { planted_enum_key: { owner: 'noSuchFunctionAnywhere' } } },
          'plant: P.planted_enum_key names owner noSuchFunctionAnywhere, which no file in src/ declares',
          'an owner no file declares',
        ],
        [
          { P: { planted_enum_key: { owner: 'parseRigSpec' } } },
          'plant: P.planted_enum_key names owner parseRigSpec, whose body never mentions planted_enum_key',
          'an owner that never reads the key',
        ],
        [{ P: { planted_enum_key: { set: [], readAs: 'x' } } }, 'plant: P.planted_enum_key states a set that is empty or repeats a name', 'an empty set'],
        [
          { P: { planted_enum_key: { set: ['a'], readAs: 'x' }, planted_number_key: { set: ['a'], readAs: 'x' } } },
          'plant: P.planted_number_key is typed "number" and has an enum entry',
          'an entry on a row that is not an enum',
        ],
      ];
      const plantProbes = planted.flatMap(([enums, fault, what]) => {
        const said = faultsOf('plant', plantTypes, enums);
        return raisedBy(said, { at: fault }).length === 1 ? [] : [`${what} was not faulted (said: ${said.join('; ') || 'nothing'})`];
      });
      const probes = [...faults, ...plantProbes];
      bad += reportCase(
        'RF128_EVERY_ENUM_ROW_OF_THE_THREE_TYPE_TABLES_STATES_A_SET_OR_NAMES_AN_OWNER_THAT_READS_IT',
        probes.length === 0 && rows.length > 0,
        probes.length === 0
          ? `${rows.length} enum row(s) across the rig, motion and manifest tables: ${sets} state a set, ${rows.length - sets} name an owner whose body reads the key; ` +
              `${planted.length} plants (${planted.map(([, , what]) => what).join(', ')}) were each faulted`
          : probes.join('; '),
        'issue #900: the type table\'s own comment listed three enum keys nobody held, and a fourth — the manifest\'s ' +
          'mesh.kind — was listed as held and was not. `satisfies SpecEnumTable` holds the rows at compile time; this ' +
          'holds them at runtime and reads each owner for the key, so a row cannot be held by a function that never looks',
      );
    }

    // An owner keeps its own sentence: the set walk passes over a row whose
    // entry names an owner, so a slot's `blend` is refused exactly as before.
    {
      const rig = JSON.parse(sourceText) as { slots: Array<{ name: string; blend?: string }> };
      const slot = rig.slots[0];
      const planted = join(dirname(rigPath), 'blend_probe.rig.json');
      let said = 'the fixture has no slot to plant';
      if (slot !== undefined) {
        slot.blend = 'foo';
        writeFileSync(planted, `${JSON.stringify(rig, null, 2)}\n`);
        said = refusalOf(() => compile({ ...opts, rigPath: planted }));
      }
      const sentence =
        slot === undefined
          ? ''
          : `${planted}: slot "${slot.name}" has blend "foo"; known: ${RIG_SLOT_BLEND.join(', ')} (only the first letter's case ` +
            "is free — the parser's enumValue uppercases that one character and nothing else, and an unresolved name " +
            'becomes undefined without an error)';
      bad += reportCase(
        'RF129_AN_ENUM_ROW_WITH_AN_OWNER_KEEPS_THE_OWNERS_SENTENCE',
        slot !== undefined && said === sentence && RIG_ENUMS.RigSlot.blend.owner === 'parseRigSpec',
        said === '' ? 'a slot with blend "foo" compiled' : `refused with: ${said}`,
        'the set walk runs ahead of every reader, so a row it judged would lose its reader\'s sentence — which for ' +
          '`inherit` and `scaleY` says the first letter\'s case is free, something a set cannot say. So an owned row is ' +
          'passed over, and this holds one owner\'s sentence to the character',
      );
    }

    // The positive side of RF131 (issue #946): every spelling the runtime
    // resolves builds and is emitted as written, and every spelling the parser
    // refuses is one the core — which reads a blend by `CO19`'s measured rule —
    // also reads as no mode. The two rules are held to each other, not to a list.
    {
      const rig = JSON.parse(sourceText) as { slots: Array<{ name: string; blend?: string }> };
      const planted = join(dirname(rigPath), 'blend_spellings.rig.json');
      const probes: string[] = [];
      const read: string[] = [];
      const refused: string[] = [];
      const slot = rig.slots[0];
      if (slot === undefined) probes.push('the fixture has no slot to plant');
      for (const lower of RIG_SLOT_BLEND) {
        const upperFirst = lower.charAt(0).toUpperCase() + lower.slice(1);
        for (const spelling of [lower, upperFirst]) {
          if (slot === undefined) break;
          slot.blend = spelling;
          writeFileSync(planted, `${JSON.stringify(rig, null, 2)}\n`);
          try {
            const built = compile({ ...opts, rigPath: planted });
            const emitted = (JSON.parse(built.skeletonText) as { slots: Array<{ name: string; blend?: string }> }).slots.find(
              (sl) => sl.name === slot.name,
            )?.blend;
            // The parser's own default spelling is left out (`withoutParserDefaults`), and the core reads an absent blend as Normal.
            const expected = spelling === PARSER_DEFAULTS.slot.blend ? undefined : spelling;
            if (emitted !== expected) probes.push(`"${spelling}" was emitted as ${JSON.stringify(emitted)}, not ${JSON.stringify(expected)}`);
            else if (foldBlend(spelling) !== upperFirst) probes.push(`"${spelling}" built, and the core reads it as ${JSON.stringify(foldBlend(spelling))}`);
            else read.push(spelling);
          } catch (err) {
            probes.push(`"${spelling}" was refused: ${(err as Error).message}`);
          }
        }
        for (const spelling of [lower.toUpperCase(), lower.charAt(0) + lower.slice(1).toUpperCase()]) {
          if (slot === undefined) break;
          slot.blend = spelling;
          writeFileSync(planted, `${JSON.stringify(rig, null, 2)}\n`);
          let said: string | null = null;
          try {
            compile({ ...opts, rigPath: planted });
          } catch (err) {
            said = (err as Error).message;
          }
          if (said === null || !said.includes(`has blend "${spelling}"; known:`)) probes.push(`"${spelling}" was not refused by name (said: ${said ?? 'nothing'})`);
          else if (foldBlend(spelling) !== null) probes.push(`"${spelling}" was refused, and the core reads it as ${foldBlend(spelling)}`);
          else refused.push(spelling);
        }
      }
      rmSync(planted, { force: true });
      bad += reportCase(
        'RF132_EVERY_BLEND_SPELLING_THE_RUNTIME_RESOLVES_BUILDS_AS_WRITTEN_AND_EVERY_ONE_REFUSED_IS_NO_MODE_TO_THE_CORE',
        probes.length === 0 && read.length > 0 && refused.length > 0,
        probes.length === 0
          ? `${read.length} spelling(s) built, emitted as written (the parser's default "${String(PARSER_DEFAULTS.slot.blend)}" left out) and read by the core as the mode named (${read.join(', ')}); ` +
              `${refused.length} refused by name, each no mode to the core (${refused.join(', ')})`
          : probes.join('; '),
        'the positive control for RF131: a parser rule that refused `Additive` would refuse a file the runtime reads, and one ' +
          'that let `ADDITIVE` through would be the case-insensitive comparison issue #946 removed. Emitted as written, not ' +
          'folded to lower case: every spelling that passes is one the runtime already resolves, as the constraint enums are',
      );
    }

    // Nothing is written: the CLI's `build` refuses before it writes a file.
    {
      const planted = join(work, 'planted.rig.json');
      const rig = JSON.parse(sourceText) as { bones: Array<{ name: string; from?: Record<string, unknown> }> };
      const bone = rig.bones.find((b) => b.from?.rotation !== undefined);
      if (bone?.from !== undefined) bone.from.rotation = 'foo';
      writeFileSync(planted, `${JSON.stringify(rig, null, 2)}\n`);
      const out = join(work, 'out');
      const run = runCli(['build', '--rig', planted, '--motion', opts.motionPath, '--manifest', opts.manifestPath ?? '', '--out', out]);
      const probes: string[] = [];
      if (bone === undefined) probes.push('the fixture has no bone stating from.rotation to plant');
      if (run.status !== 1) probes.push(`build exited ${String(run.status)}, not 1`);
      if (bone !== undefined && !run.stderr.includes(`bone "${bone.name}" from.rotation is "foo"; one of "axis", "anchor"`)) {
        probes.push(`build said ${JSON.stringify(run.stderr.trim().split('\n').slice(-2).join(' | '))}`);
      }
      if (existsSync(out)) probes.push(`build created --out (${readdirSync(out).length} file(s) in it)`);
      bad += reportCase(
        'RF130_A_BUILD_REFUSED_FOR_A_NAME_OUTSIDE_ITS_SET_EXITS_1_AND_CREATES_NO_OUT',
        probes.length === 0,
        probes.length === 0 ? 'exit 1, the bone, the value and both names on stderr, --out never created' : probes.join('; '),
        'emit only after green: the skeleton this used to write had a bone without the rotation its spec asked for, ' +
          'and that file outlives the console line that would have refused it',
      );
    }
    rmSync(work, { recursive: true, force: true });
  }

  // --- a slot track naming a timeline the emitter does not have (issue #650) -
  //
  // ⭐ These four break the MOTION spec, and they are cases at the end of this
  // suite rather than rows in `RIG_MUTANTS` for one reason: the summary prints
  // that array's length as *"broken rig specs the compiler refused by name"*,
  // and a motion spec counted there would make that sentence false for every
  // one it counted. The suite is still the right home — it is the one that asks
  // whether an INPUT Spine's own parser would swallow is refused by name here,
  // where the file that has to change can be named.
  //
  // 🚨 What was silent: `compileTrack` dispatched `attachment` and fell THROUGH
  // to rgba, so every other property name was a legal spelling of an rgba
  // timeline. `{"slot": "pool", "property": "sequence", "v": [0,0,0,0]}`
  // compiled, wrote `slots.pool.sequence` with rgba-shaped keys, and reached
  // the gate — which refused the file by name (`A00_ROUNDTRIP_PARSE: threw:
  // Invalid timeline type for a slot: undefined`, and `A05_CURVE_ARRAY_LENGTH:
  // … unchecked slot timeline "sequence"`), so nothing wrong was ever written.
  // What the author got at COMPILE time for the one-channel spelling of the
  // same mistake was `rgba value needs 4 channels, got 1`: a message telling
  // them to add three channels to a key they never wrote.
  //
  // 🔒 The last case is the negative side, and it is what stops the repair from
  // being "refuse anything that is not in the table": a REAL rgba key with the
  // wrong channel count has to keep its own message. The positive control is
  // first for this suite's own reason — the probe writes a copy of the fixture's
  // motion spec with one animation added, so a harness that refused everything
  // would make all three refusals pass while measuring the copy.
  {
    const motionSource = JSON.parse(readFileSync(opts.motionPath, 'utf8')) as { animations: Record<string, unknown> };
    const probeMotion = join(dir, 'probe.motion.json');
    const probeAnimation = 'slot_track_probe';
    /** Compile the fixture with one animation added, holding one slot track. */
    const withSlotTrack = (property: string, values: number[][]): { message: string | null; skeletonText: string | null } => {
      const motion = JSON.parse(JSON.stringify(motionSource)) as { animations: Record<string, unknown> };
      motion.animations[probeAnimation] = {
        duration: values.length - 1,
        loop: false,
        tracks: [{ slot: 'pool', property, keys: values.map((v, i) => ({ t: i, v })) }],
      };
      writeFileSync(probeMotion, `${JSON.stringify(motion, null, 2)}\n`);
      try {
        return { message: null, skeletonText: compile({ ...opts, motionPath: probeMotion }).skeletonText };
      } catch (err) {
        return {
          message: err instanceof CompileError ? err.message : `NOT a CompileError: ${(err as Error).message}`,
          skeletonText: null,
        };
      }
    };
    /** The emitted keys of the probe animation's slot timeline, whatever it was called. */
    const probeTimelines = (skeletonText: string | null): Record<string, unknown[]> => {
      if (skeletonText === null) return {};
      const skeleton = JSON.parse(skeletonText) as {
        animations?: Record<string, { slots?: Record<string, Record<string, unknown[]>> }>;
      };
      return skeleton.animations?.[probeAnimation]?.slots?.pool ?? {};
    };

    const legal = withSlotTrack('rgba', [
      [0, 0, 0, 0],
      [1, 0, 0, 1],
    ]);
    const legalKeys = probeTimelines(legal.skeletonText).rgba;
    bad += reportCase(
      'CONTROL_A_MOTION_SPEC_THAT_ADDS_A_LEGAL_SLOT_TRACK_STILL_COMPILES',
      legal.message === null && Array.isArray(legalKeys) && legalKeys.length === 2,
      legal.message === null
        ? `the copy with one rgba track added compiled, and the emitted animation carries slots.pool.rgba with ${
            Array.isArray(legalKeys) ? legalKeys.length : 0
          } key(s): ${JSON.stringify(legalKeys ?? null)}`
        : `the copy did not compile at all: ${legal.message}`,
      'the three refusals below are measured on this same probe, so a harness that refused every spec it wrote — a ' +
        'bad copy, a path that no longer resolves — would make all three of them pass for reasons that have ' +
        'nothing to do with the property name. This is the case that fails instead',
    );

    const unknownFour = withSlotTrack('sequence', [
      [0, 0, 0, 0],
      [1, 0, 0, 0],
    ]);
    const namesIt = (message: string | null): boolean =>
      message !== null && message.includes('has no timeline "sequence"') && message.includes('(it has: attachment, rgba, rgb, alpha, rgba2, rgb2)');
    bad += reportCase(
      'RF23_a_slot_track_names_a_timeline_the_emitter_does_not_have',
      namesIt(unknownFour.message),
      unknownFour.message === null
        ? `compiled, and the emitted animation carries ${JSON.stringify(probeTimelines(unknownFour.skeletonText))}`
        : `refused with: ${unknownFour.message}`,
      'the accepted list is quoted here rather than read out of `SLOT_TRACKS`, and that is deliberate: a control ' +
        "that derived the list from the emitter would agree with the emitter whatever the emitter said. Typed, it " +
        'is the interface an author is promised, and widening the table without saying so in `docs/AUTHORING.md` ' +
        'turns this red — which is exactly what it did when `rgba2` joined the table (issue #690), and again when ' +
        '`rgb`, `alpha` and `rgb2` did (issue #730): this line is the fourth spelling it has had',
    );

    const unknownOne = withSlotTrack('sequence', [[0], [1]]);
    bad += reportCase(
      'RF24_the_one_channel_spelling_of_the_same_mistake_names_the_property_and_not_the_channels',
      namesIt(unknownOne.message) && !(unknownOne.message ?? '').includes('rgba value needs 4 channels'),
      unknownOne.message === null
        ? `compiled, and the emitted animation carries ${JSON.stringify(probeTimelines(unknownOne.skeletonText))}`
        : `refused with: ${unknownOne.message}`,
      'this is the spelling issue #650 was found through. The author wrote one number because the property they ' +
        'meant takes one, and the tool told them their rgba key was three channels short — the subject of the ' +
        'message was a key nobody had written. A refusal raised before any key is shaped cannot say that',
    );

    const shortRgba = withSlotTrack('rgba', [
      [0, 0, 0],
      [1, 0, 0],
    ]);
    bad += reportCase(
      'RF25_a_real_rgba_key_with_the_wrong_channel_count_keeps_its_own_message',
      shortRgba.message !== null && shortRgba.message.includes('rgba value needs 4 channels, got 3'),
      shortRgba.message === null
        ? `compiled, and the emitted animation carries ${JSON.stringify(probeTimelines(shortRgba.skeletonText))}`
        : `refused with: ${shortRgba.message}`,
      'the negative side. A property refusal that also swallowed this one would read as the same repair from the ' +
        'outside — every broken slot track refused by name — while having replaced a message about the channels ' +
        'with one about the property, on the one input where the channels really are the fault',
    );
  }

  // --- a bone track naming a timeline the emitter does not have (issue #656) -
  //
  // ⭐ The same shape as the four above, one family over, and the same reason
  // they are cases here rather than rows in `RIG_MUTANTS`: these break the
  // MOTION spec, and the summary prints that array's length as *"broken rig
  // specs the compiler refused by name"*.
  //
  // 🚨 What was wrong: the bone dispatch WAS already a table (`BONE_TRACKS`),
  // so nothing silent ever reached disk — a property that missed it was
  // refused. It was refused as *"bone X cannot take slot property Y"*, which
  // names the SLOT family for a spelling that in nine cases out of ten belongs
  // to no family at all, and enumerates nothing. It was the one target family
  // whose refusal offered no way forward, which is also why the spelling census
  // (`PS143`, `PS144`) had to STATE the ten bone spellings: the other four
  // families print their own vocabulary and the bone family printed none.
  //
  // 🔒 The last case is the negative side, and it is what stops the repair from
  // reading "refuse anything whose keys do not fit": a LEGAL bone property with
  // a key of the wrong arity has to keep its own message. The positive control
  // is first for this suite's own reason — the probe writes a copy of the
  // fixture's motion spec with one animation added, so a harness that refused
  // everything would make all four refusals pass while measuring the copy.
  {
    const motionSource = JSON.parse(readFileSync(opts.motionPath, 'utf8')) as { animations: Record<string, unknown> };
    const probeMotion = join(dir, 'bone.motion.json');
    const probeAnimation = 'bone_track_probe';
    /** Compile the fixture with one animation added, holding one bone track. */
    const withBoneTrack = (property: string, values: number[][]): { message: string | null; skeletonText: string | null } => {
      const motion = JSON.parse(JSON.stringify(motionSource)) as { animations: Record<string, unknown> };
      motion.animations[probeAnimation] = {
        duration: values.length - 1,
        loop: false,
        tracks: [{ bone: 'plunger', property, keys: values.map((v, i) => ({ t: i, v })) }],
      };
      writeFileSync(probeMotion, `${JSON.stringify(motion, null, 2)}\n`);
      try {
        return { message: null, skeletonText: compile({ ...opts, motionPath: probeMotion }).skeletonText };
      } catch (err) {
        return {
          message: err instanceof CompileError ? err.message : `NOT a CompileError: ${(err as Error).message}`,
          skeletonText: null,
        };
      }
    };
    /** The emitted keys of the probe animation's bone timelines, whatever they were called. */
    const probeBoneTimelines = (skeletonText: string | null): Record<string, unknown[]> => {
      if (skeletonText === null) return {};
      const skeleton = JSON.parse(skeletonText) as {
        animations?: Record<string, { bones?: Record<string, Record<string, unknown[]>> }>;
      };
      return skeleton.animations?.[probeAnimation]?.bones?.plunger ?? {};
    };
    const TEN = '(it has: translate, translatex, translatey, scale, scalex, scaley, shear, shearx, sheary, rotate, inherit)';

    const legalBone = withBoneTrack('rotate', [[0], [30]]);
    const legalBoneKeys = probeBoneTimelines(legalBone.skeletonText).rotate;
    bad += reportCase(
      'CONTROL_A_MOTION_SPEC_THAT_ADDS_A_LEGAL_BONE_TRACK_STILL_COMPILES',
      legalBone.message === null && Array.isArray(legalBoneKeys) && legalBoneKeys.length === 2,
      legalBone.message === null
        ? `the copy with one rotate track added compiled, and the emitted animation carries bones.plunger.rotate with ${
            Array.isArray(legalBoneKeys) ? legalBoneKeys.length : 0
          } key(s): ${JSON.stringify(legalBoneKeys ?? null)}`
        : `the copy did not compile at all: ${legalBone.message}`,
      'the four refusals below are measured on this same probe, so a harness that refused every spec it wrote — a ' +
        'bad copy, a path that no longer resolves — would make all four of them pass for reasons that have nothing ' +
        'to do with the property name. This is the case that fails instead',
    );

    const unknownBone = withBoneTrack('wobble', [[0], [1]]);
    bad += reportCase(
      'RF26_a_bone_track_names_a_timeline_the_emitter_does_not_have',
      unknownBone.message !== null &&
        unknownBone.message.includes('bone "plunger" has no timeline "wobble"') &&
        unknownBone.message.includes(TEN),
      unknownBone.message === null
        ? `compiled, and the emitted animation carries ${JSON.stringify(probeBoneTimelines(unknownBone.skeletonText))}`
        : `refused with: ${unknownBone.message}`,
      'the eleven are quoted here rather than read out of `BONE_TRACKS`, for the reason `RF23` quotes the slot pair: a ' +
        'control that derived the list from the emitter would agree with the emitter whatever the emitter said. ' +
        'Typed, it is the interface `docs/AUTHORING.md` §4.4 promises, and widening the table without moving that ' +
        'page turns this red (it did, when `inherit` joined in issue #733). What is derived instead is the CENSUS: `PS144` reads the same eleven off this same ' +
        'message and compares them against the spellings it poses, both ways',
    );

    const slotOnBone = withBoneTrack('rgba', [
      [0, 0, 0, 0],
      [1, 0, 0, 1],
    ]);
    bad += reportCase(
      'RF27_a_slot_timeline_keyed_on_a_bone_names_the_field_that_carries_it',
      slotOnBone.message !== null &&
        slotOnBone.message.includes('bone "plunger" has no timeline "rgba"') &&
        slotOnBone.message.includes(TEN) &&
        slotOnBone.message.includes('"rgba" is a slot timeline — put the name in "slot"') &&
        !slotOnBone.message.includes('cannot take slot property'),
      slotOnBone.message === null
        ? `compiled, and the emitted animation carries ${JSON.stringify(probeBoneTimelines(slotOnBone.skeletonText))}`
        : `refused with: ${slotOnBone.message}`,
      'the two spellings the message it replaced was RIGHT about. `rgba` and `attachment` really are slot ' +
        'timelines, so "cannot take slot property" said something true here and something false on every other ' +
        'name — the redirect survives as a clause read off `SLOT_TRACKS`, beside the list, rather than as the ' +
        'whole sentence. The negative half of this case is what keeps the old wording from coming back for the ' +
        'two inputs it fitted',
    );

    const unknownShaped = withBoneTrack('wobble', [
      [0, 0],
      [1, 1],
    ]);
    bad += reportCase(
      'RF28_the_bone_property_is_refused_before_any_key_is_shaped',
      unknownShaped.message !== null &&
        unknownShaped.message.includes('has no timeline "wobble"') &&
        !unknownShaped.message.includes('key value must be an array'),
      unknownShaped.message === null
        ? `compiled, and the emitted animation carries ${JSON.stringify(probeBoneTimelines(unknownShaped.skeletonText))}`
        : `refused with: ${unknownShaped.message}`,
      'the ordering clause, and it is the one `RF24` measures on the slot side. A track naming a property the ' +
        'emitter has no shape for has no shape to be missing fields from, so a message about its keys would be ' +
        'about a shape nobody chose — two numbers is a legal arity for `translate` and for no timeline called ' +
        '`wobble`. The refusal is raised in `resolveTargets`, before the keys are read at all',
    );

    const wrongArity = withBoneTrack('rotate', [
      [0, 0],
      [30, 0],
    ]);
    bad += reportCase(
      'RF29_a_legal_bone_track_with_the_wrong_key_arity_keeps_its_own_message',
      wrongArity.message !== null &&
        wrongArity.message.includes('key value must be an array of 1 number(s)') &&
        !wrongArity.message.includes('has no timeline'),
      wrongArity.message === null
        ? `compiled, and the emitted animation carries ${JSON.stringify(probeBoneTimelines(wrongArity.skeletonText))}`
        : `refused with: ${wrongArity.message}`,
      'the negative side. A property refusal that also swallowed this one would read as the same repair from the ' +
        'outside — every broken bone track refused by name — while having replaced a message about the key with ' +
        'one about the property, on the one input where the key really is the fault',
    );
  }

  // --- a group naming a timeline no table has (issue #661) -------------------
  //
  // ⭐ The third family of the same shape, and the one target a track can name
  // that is not a family at all: a group's members are bones, slots OR physics
  // constraints, and which of the three they are is decided by the PROPERTY.
  // `constraintFamilyOf` asks `property in PHYSICS_TRACKS`, `resolveTargets`
  // asks `property in BONE_TRACKS`, and what neither claims falls through to the
  // slot branch. A property in no table therefore left the dispatch with no
  // family, and what the author read was about a member: `animation "A" targets
  // unknown slot "rim_grip_a"` for a group of bones and a misspelled bone
  // property — a bone refused for not being a slot, on a file that named neither.
  //
  // 🚨 The slot-group half is the one the card understates. Its members ARE
  // slots, so it reached `compileTrack` and got issue #650's refusal — `slot
  // "pool" has no timeline "tint" (it has: attachment, rgba, rgba2)`, which names one
  // table and one member for a track that named a group and whose family the
  // compiler never determined. Refused by name, and by the wrong name.
  //
  // 🔒 The last two cases are the negative side. One holds the ORDER against the
  // group's own existence check — a group the file does not declare keeps
  // `unknown group "G"`, because "group G has no timeline P" would otherwise
  // assert a group that is not there — and the other holds it against the member
  // checks, which is the whole of what moved: the property is now refused before
  // any member is resolved against the rig. The three positive controls are
  // first for this suite's own reason: each of the three legal families still
  // compiles on the same probe, so a harness that refused everything cannot make
  // the refusals pass.
  {
    const motionSource = JSON.parse(readFileSync(opts.motionPath, 'utf8')) as { animations: Record<string, unknown> };
    const probeMotion = join(dir, 'group.motion.json');
    const probeAnimation = 'group_track_probe';
    const grips = ['rim_grip_a', 'rim_grip_b', 'rim_grip_c', 'rim_grip_d'];
    const washes = ['pool', 'collar'];
    const settles = ['mass_a_settle', 'rim_a_settle', 'trail_a_hang'];
    const strangers = ['nothing_a', 'nothing_b'];
    /** Compile the fixture with one group declared and one track naming a group. */
    const withGroupTrack = (
      declared: string,
      members: string[],
      property: string,
      values: number[][],
      named = declared,
    ): { message: string | null; skeletonText: string | null } => {
      const motion = JSON.parse(JSON.stringify(motionSource)) as {
        animations: Record<string, unknown>;
        groups?: Record<string, string[]>;
      };
      motion.groups = { ...(motion.groups ?? {}), [declared]: members };
      motion.animations[probeAnimation] = {
        duration: values.length - 1,
        loop: false,
        tracks: [{ group: named, property, keys: values.map((v, i) => ({ t: i, v })) }],
      };
      writeFileSync(probeMotion, `${JSON.stringify(motion, null, 2)}\n`);
      try {
        return { message: null, skeletonText: compile({ ...opts, motionPath: probeMotion }).skeletonText };
      } catch (err) {
        return {
          message: err instanceof CompileError ? err.message : `NOT a CompileError: ${(err as Error).message}`,
          skeletonText: null,
        };
      }
    };
    /** The probe animation's timelines under one of the three family keys the emitter writes. */
    const probeGroupTimelines = (
      skeletonText: string | null,
      family: 'bones' | 'slots' | 'physics',
    ): Record<string, Record<string, unknown[]>> => {
      if (skeletonText === null) return {};
      const skeleton = JSON.parse(skeletonText) as {
        animations?: Record<string, Partial<Record<'bones' | 'slots' | 'physics', Record<string, Record<string, unknown[]>>>>>;
      };
      return skeleton.animations?.[probeAnimation]?.[family] ?? {};
    };
    /** Every member that came back carrying the property, so a control cannot pass on one member of four. */
    const keyedMembers = (timelines: Record<string, Record<string, unknown[]>>, property: string, keys: number): string[] =>
      Object.keys(timelines).filter((member) => (timelines[member]?.[property] ?? []).length === keys);
    const BONE_LIST = 'a bone group has: translate, translatex, translatey, scale, scalex, scaley, shear, shearx, sheary, rotate, inherit';
    const SLOT_LIST = 'a slot group has: attachment, rgba, rgb, alpha, rgba2, rgb2';
    const PHYSICS_LIST = 'a physics constraint group has: inertia, strength, damping, mass, wind, gravity, mix, reset';
    /** The whole message, on the group and property a case wrote. */
    const namesGroup = (message: string | null, group: string, property: string): boolean =>
      message !== null &&
      message.includes(`group "${group}" has no timeline "${property}"`) &&
      message.includes(BONE_LIST) &&
      message.includes(SLOT_LIST) &&
      message.includes(PHYSICS_LIST);

    const legalBones = withGroupTrack('grips', grips, 'rotate', [[0], [30]]);
    const legalBoneMembers = keyedMembers(probeGroupTimelines(legalBones.skeletonText, 'bones'), 'rotate', 2);
    bad += reportCase(
      'CONTROL_A_MOTION_SPEC_THAT_ADDS_A_LEGAL_BONE_GROUP_TRACK_STILL_COMPILES',
      legalBones.message === null && legalBoneMembers.length === grips.length,
      legalBones.message === null
        ? `the copy with one rotate track on a group of ${grips.length} bones compiled, and the emitted animation carries a 2-key rotate on ${
            legalBoneMembers.length
          } of them: ${legalBoneMembers.join(', ')}`
        : `the copy did not compile at all: ${legalBones.message}`,
      'the five refusals below are measured on this same probe, so a harness that refused every spec it wrote — a ' +
        'bad copy, a path that no longer resolves — would make all five of them pass for reasons that have nothing ' +
        'to do with the property name. Every member is counted rather than the animation being looked at, because a ' +
        'group track that keyed one member of four would be a different defect wearing this one\'s green',
    );

    const legalSlots = withGroupTrack('washes', washes, 'rgba', [
      [0, 0, 0, 0],
      [1, 1, 1, 1],
    ]);
    const legalSlotMembers = keyedMembers(probeGroupTimelines(legalSlots.skeletonText, 'slots'), 'rgba', 2);
    bad += reportCase(
      'CONTROL_A_MOTION_SPEC_THAT_ADDS_A_LEGAL_SLOT_GROUP_TRACK_STILL_COMPILES',
      legalSlots.message === null && legalSlotMembers.length === washes.length,
      legalSlots.message === null
        ? `the copy with one rgba track on a group of ${washes.length} slots compiled, and the emitted animation carries a 2-key rgba on ${
            legalSlotMembers.length
          } of them: ${legalSlotMembers.join(', ')}`
        : `the copy did not compile at all: ${legalSlots.message}`,
      'the same control one family over, and it is the one that makes the slot half of the repair measurable: a ' +
        'group of slots is legal, so the refusal below it is about the property and not about the members',
    );

    const legalPhysics = withGroupTrack('settles', settles, 'inertia', [[0], [1]]);
    const legalPhysicsMembers = keyedMembers(probeGroupTimelines(legalPhysics.skeletonText, 'physics'), 'inertia', 2);
    bad += reportCase(
      'CONTROL_A_MOTION_SPEC_THAT_ADDS_A_LEGAL_PHYSICS_GROUP_TRACK_STILL_COMPILES',
      legalPhysics.message === null && legalPhysicsMembers.length === settles.length,
      legalPhysics.message === null
        ? `the copy with one inertia track on a group of ${settles.length} physics constraints compiled, and the emitted animation carries a 2-key inertia on ${
            legalPhysicsMembers.length
          } of them: ${legalPhysicsMembers.join(', ')}`
        : `the copy did not compile at all: ${legalPhysics.message}`,
      'the third family a group can be, and the one the message would have left out if it printed two lists. This ' +
        'control is what makes that third list more than a courtesy: a group of physics constraints compiles, so an ' +
        'author who misspells one of its timelines is an author the refusal has to answer',
    );

    const unknownOnBones = withGroupTrack('grips', grips, 'wobble', [[0], [1]]);
    bad += reportCase(
      'RF30_a_group_of_bones_names_a_timeline_no_table_has',
      namesGroup(unknownOnBones.message, 'grips', 'wobble') && !(unknownOnBones.message ?? '').includes('targets unknown slot'),
      unknownOnBones.message === null
        ? `compiled, and the emitted animation carries ${JSON.stringify(probeGroupTimelines(unknownOnBones.skeletonText, 'bones'))}`
        : `refused with: ${unknownOnBones.message}`,
      'the input issue #661 was found through, and the negative half is the point: what it said before was ' +
        '`targets unknown slot "rim_grip_a"` — a bone named for not being a slot, on a track that named neither, ' +
        'because a property in no table leaves the dispatch with no family and the slot branch is where it lands. ' +
        'The three lists are quoted here rather than read out of the tables, for the reason `RF23` and `RF26` quote ' +
        'theirs: a control that derived them from the emitter would agree with the emitter whatever it said',
    );

    const unknownOnSlots = withGroupTrack('washes', washes, 'tint', [
      [0, 0, 0, 0],
      [1, 1, 1, 1],
    ]);
    bad += reportCase(
      'RF31_a_group_of_slots_gets_the_same_message_and_it_names_the_group_rather_than_a_member',
      namesGroup(unknownOnSlots.message, 'washes', 'tint') && !(unknownOnSlots.message ?? '').includes('slot "pool" has no timeline'),
      unknownOnSlots.message === null
        ? `compiled, and the emitted animation carries ${JSON.stringify(probeGroupTimelines(unknownOnSlots.skeletonText, 'slots'))}`
        : `refused with: ${unknownOnSlots.message}`,
      'the half the card reads as the same defect and is not: a group of slots reached issue #650\'s refusal and ' +
        'was told `slot "pool" has no timeline "tint" (it has: attachment, rgba, rgba2)` — true of the member, and about a ' +
        'family the compiler never determined, on a file that wrote `"group": "washes"`. The negative clause is ' +
        'what keeps that sentence from coming back: a message may not answer a group by picking one of its members',
    );

    const misspeltPhysics = withGroupTrack('settles', settles, 'inertai', [[0], [1]]);
    bad += reportCase(
      'RF32_a_group_of_physics_constraints_gets_the_third_list_the_two_family_shape_would_have_left_out',
      namesGroup(misspeltPhysics.message, 'settles', 'inertai') && !(misspeltPhysics.message ?? '').includes('targets unknown slot'),
      misspeltPhysics.message === null
        ? `compiled, and the emitted animation carries ${JSON.stringify(probeGroupTimelines(misspeltPhysics.skeletonText, 'physics'))}`
        : `refused with: ${misspeltPhysics.message}`,
      'the case that decides how many lists the message prints. A `group` may name physics constraints — that is ' +
        'the form `constraintFamilyOf` reads `PHYSICS_TRACKS` for — so a misspelled physics timeline lands here ' +
        'with the other two, and a message that printed a bone list and a slot list would have handed this author ' +
        'two vocabularies and withheld the one they wanted. A correctly spelled physics timeline never reaches the ' +
        'refusal at all: the control above compiles it',
    );

    const unknownOnStrangers = withGroupTrack('ghosts', strangers, 'wobble', [[0], [1]]);
    const legalOnStrangers = withGroupTrack('ghosts', strangers, 'rotate', [[0], [1]]);
    bad += reportCase(
      'RF33_the_group_property_is_refused_before_a_member_is_resolved_against_the_rig',
      namesGroup(unknownOnStrangers.message, 'ghosts', 'wobble') &&
        !(unknownOnStrangers.message ?? '').includes('unknown bone') &&
        (legalOnStrangers.message ?? '').includes('keys unknown bone'),
      `${unknownOnStrangers.message === null ? 'compiled' : `unknown property: ${unknownOnStrangers.message}`} — and the same group with a ` +
        `legal property: ${legalOnStrangers.message ?? 'compiled'}`,
      'the ordering clause, and for a group it is stronger than the one `RF28` holds on a bone track: the members ' +
        'here are in neither the rig\'s bones nor its slots, so the old dispatch had a member to complain about ' +
        'before it had a property. Both halves are measured in one case because either alone is satisfiable by a ' +
        'refusal that says nothing — a legal property on the same group still names the member it cannot find, ' +
        'which is what makes the first half an ordering rather than a blanket',
    );

    const strayName = withGroupTrack('grips', grips, 'wobble', [[0], [1]], 'grps');
    bad += reportCase(
      'RF34_an_unknown_group_name_keeps_its_own_message',
      strayName.message !== null &&
        strayName.message.includes('unknown group "grps"') &&
        !strayName.message.includes('has no timeline'),
      strayName.message === null
        ? `compiled, and the emitted animation carries ${JSON.stringify(probeGroupTimelines(strayName.skeletonText, 'bones'))}`
        : `refused with: ${strayName.message}`,
      'the other negative side, and the reason the new refusal is raised after the group lookup rather than before ' +
        'it. `group "grps" has no timeline "wobble"` would be a sentence about a group the file does not declare — ' +
        'it would answer a typo in the target with a lecture about properties, and imply the target resolved. Two ' +
        'things are wrong in this spec and the one named is the one that has to change first',
    );
  }

  // --- a misspelt required key is named as the typo (issue #672) ------------
  //
  // 🚨 What was silent, measured on `370ab01`: renaming this fixture's `slots`
  // to `slot` printed `a rig spec needs a "slots" array (it may be empty; its
  // ORDER is the draw order)` and never named the `"slot"` the file carried.
  // The unknown-key scan that names it sat three lines BELOW that throw, under
  // a comment arguing that it belongs above — so the commonest way to lose a
  // required array got the CONSEQUENCE, and an author reading the refusal was
  // told to write a key their file already had, spelt one character off.
  //
  // ⭐ The two ends are what make this an ordering rather than a blanket, and
  // both are positive controls that were green before the reorder and have to
  // stay green after it. A key that is genuinely absent has no near miss to
  // name, so it must keep the envelope sentence — the scan finding nothing is
  // what lets the throw below it speak. And `parseMotionSpec` has always run
  // its scan first and cited `parseRigSpec` as the precedent, while the
  // precedent was the prose here rather than the code: its message is the shape
  // this change copies, so it must print exactly what it printed before.
  {
    /** Compile the fixture with one edit to the rig spec, and return the refusal. */
    const refusalFor = (edit: (rig: Record<string, unknown>) => void): string | null => {
      const rig = JSON.parse(sourceText) as Record<string, unknown>;
      edit(rig);
      writeFileSync(rigPath, `${JSON.stringify(rig, null, 2)}\n`);
      try {
        compile({ ...opts, rigPath });
        return null;
      } catch (err) {
        return err instanceof CompileError ? err.message : `NOT a CompileError: ${(err as Error).message}`;
      }
    };
    const said = (message: string | null): string =>
      message === null ? 'compiled — the broken rig went through' : `refused with: ${message}`;

    const misspeltSlots = refusalFor((rig) => {
      rig.slot = rig.slots;
      delete rig.slots;
    });
    bad += reportCase(
      'RF40_a_misspelt_slots_key_is_named_as_the_typo_rather_than_as_the_array_it_lost',
      misspeltSlots !== null &&
        misspeltSlots.includes('"slot" (did you mean "slots"') &&
        !misspeltSlots.includes('needs a "slots" array'),
      said(misspeltSlots),
      'the case in the card. Both halves are measured because either alone passes on the wrong file: naming the ' +
        'typo would still be satisfied by a message that went on to demand the array as well, and refusing the ' +
        'envelope sentence would be satisfied by any refusal at all',
    );

    const misspeltBones = refusalFor((rig) => {
      rig.bone = rig.bones;
      delete rig.bones;
    });
    bad += reportCase(
      'RF41_the_same_ordering_holds_for_the_other_required_array',
      misspeltBones !== null &&
        misspeltBones.includes('"bone" (did you mean "bones"') &&
        !misspeltBones.includes('needs a non-empty "bones" array'),
      said(misspeltBones),
      'one case would not say whether the fix was the ordering or one throw rewritten. `bones` is the throw ABOVE ' +
        'the `slots` one, so a repair that appended a near-miss search to a single message would leave this one ' +
        'where it was — and the near-miss list here is `"bones", "note"`, both at distance 1, which is the search ' +
        'the reorder inherits rather than a new one',
    );

    const absentSlots = refusalFor((rig) => {
      delete rig.slots;
    });
    bad += reportCase(
      'RF42_a_required_key_that_is_GENUINELY_absent_keeps_the_envelope_sentence',
      absentSlots !== null &&
        absentSlots.includes('a rig spec needs a "slots" array') &&
        !absentSlots.includes('this compiler does not read'),
      said(absentSlots),
      'the positive control for the envelope, and the reason the repair is a REORDER rather than a rewrite of the ' +
        'four throws. Nothing here was misspelt, so there is no key to name and the scan finds nothing: the ' +
        'sentence that says what the file has to grow is still the only useful one, and it still arrives',
    );

    const typoAndAbsent = refusalFor((rig) => {
      rig.slot = rig.slots;
      delete rig.slots;
      delete rig.bones;
    });
    bad += reportCase(
      'RF43_a_typo_beside_a_genuinely_missing_key_names_the_typo_first',
      typoAndAbsent !== null &&
        typoAndAbsent.includes('"slot" (did you mean "slots"') &&
        !typoAndAbsent.includes('needs a non-empty "bones" array'),
      said(typoAndAbsent),
      'two faults in one file, and the one named is the one that is cheaper to be wrong about. `bones` is really ' +
        'gone here and the old order would have said so — a true sentence that sends the author to add an array ' +
        'while the `"slot"` beside it stays unread. One refusal per compile means the first one has to be the ' +
        'one an author can act on without re-reading the file',
    );

    const probeMotion = join(dir, 'key_order_probe.motion.json');
    const motionSpec = JSON.parse(readFileSync(opts.motionPath, 'utf8')) as Record<string, unknown>;
    motionSpec.animation = motionSpec.animations;
    delete motionSpec.animations;
    writeFileSync(probeMotion, `${JSON.stringify(motionSpec, null, 2)}\n`);
    writeFileSync(rigPath, sourceText);
    let motionMisspelt: string | null = null;
    try {
      compile({ ...opts, rigPath, motionPath: probeMotion });
    } catch (err) {
      motionMisspelt = err instanceof CompileError ? err.message : `NOT a CompileError: ${(err as Error).message}`;
    }
    bad += reportCase(
      'RF44_the_motion_spec_this_order_was_copied_FROM_is_unchanged',
      motionMisspelt !== null &&
        motionMisspelt.includes('`this motion spec` has a key this compiler does not read: "animation" (did you mean "animations"?)') &&
        !motionMisspelt.includes('`animations` is absent'),
      said(motionMisspelt),
      'the positive control for the precedent, and the one case here that breaks the OTHER file. `parseMotionSpec` ' +
        'already scanned before its required-key checks and said in its own comment that it did so "for the reason ' +
        '`parseRigSpec` puts its own first" — which was true of the rig parser\'s comment and false of its code. ' +
        'This case is what makes that sentence checkable from now on: the two parsers answer the same mistake the ' +
        'same way, and a reorder measured only on the rig side could not tell whether it had matched the precedent ' +
        'or moved it',
    );
  }

  // --- a manifest state whose art is not where the manifest says (#671) ------
  //
  // 🚨 What was wrong: the slot the setup pose named WAS filled by a manifest
  // part. The part's art was not on disk, so every state of it was dropped,
  // `names` came back empty, and the refusal said `which no skin and no
  // manifest part fills` — a true sentence about a different object. Measured
  // on the branch point, deleting `parts/lens_l_shut.png` and misspelling its
  // path in the manifest printed the SAME sentence, word for word, and it named
  // neither the state nor either path. Applying its documented remedy — state
  // the setup pose as `null` — rebuilt at exit 0 with 18 of 18 measured
  // assertions green and `regionAttachments` 3 → 2: the art gone, the gate
  // green, the guide's own advice.
  //
  // 🔑 The `DROP` line that held the whole truth was printed from the compile
  // RESULT, which a throw never returns, so the one output naming the file was
  // suppressed exactly on the run that failed because of it.
  //
  // These cases break the MANIFEST and the art directory rather than the rig
  // spec, and they are cases at the end of this suite rather than rows in
  // `RIG_MUTANTS` for the reason the block above gives: the summary prints that
  // array's length as *"broken rig specs the compiler refused by name"*.
  {
    /** A self-contained copy of the overlay fixture's inputs, minus the art named. */
    const artWithout = (name: string, missing: string[]): string => {
      const art = join(dir, name);
      mkdirSync(art, { recursive: true });
      for (const file of ['overlay_probe.rig.json', 'overlay_probe.motion.json', 'manifest.json']) {
        copyFileSync(join(OVERLAY.dir, file), join(art, file));
      }
      // Only the two art directories, rather than the fixture directory whole:
      // by the time this suite runs, other suites have written builds and packs
      // into it, and a copy that carried them would make these probes depend on
      // the order the suites happen to run in.
      for (const sub of ['parts', 'plates']) cpSync(join(OVERLAY.dir, sub), join(art, sub), { recursive: true });
      for (const png of missing) rmSync(join(art, png));
      return art;
    };
    const buildOf = (art: string, motion = 'overlay_probe.motion.json', manifest = 'manifest.json'): Options => ({
      rigPath: join(art, 'overlay_probe.rig.json'),
      motionPath: join(art, motion),
      manifestPath: join(art, manifest),
      outDir: join(art, `spine_${motion.split('.')[0]}`),
    });
    /** A copy of the fixture's motion spec with the setup pose edited, beside the art it poses. */
    const withSetup = (art: string, name: string, edit: (setup: Record<string, unknown>) => void): string => {
      const motion = JSON.parse(readFileSync(join(art, 'overlay_probe.motion.json'), 'utf8')) as {
        setup: Record<string, unknown>;
      };
      edit(motion.setup);
      writeFileSync(join(art, name), `${JSON.stringify(motion, null, 2)}\n`);
      return name;
    };
    /** What the emitted default skin hangs on one slot. */
    const attachmentsOn = (skeletonText: string | null, slot: string): string[] => {
      if (skeletonText === null) return [];
      const skeleton = JSON.parse(skeletonText) as {
        skins?: Array<{ name: string; attachments?: Record<string, Record<string, unknown>> }>;
      };
      return Object.keys(skeleton.skins?.find((skin) => skin.name === 'default')?.attachments?.[slot] ?? {});
    };

    const LENS_PNG = 'parts/lens_l_shut.png';
    const IRIS_PNGS = ['parts/iris_open.png', 'parts/iris_wide.png'];
    const MISSPELT_PNG = 'parts/lens_l_shutt.png';
    const intact = artWithout('state_art_intact', []);
    const oneGone = artWithout('state_art_one_missing', [LENS_PNG]);
    const pairGone = artWithout('state_art_pair_missing', IRIS_PNGS);

    let intactText: string | null = null;
    let intactImages: CompiledImage[] = [];
    let intactDrops = -1;
    const intactRefusal = refusalOf(() => {
      const built = compile(buildOf(intact));
      intactText = built.skeletonText;
      intactImages = built.images;
      intactDrops = built.droppedStates.length;
    });
    bad += reportCase(
      'CONTROL_A_MANIFEST_STATE_WHOSE_ART_IS_THERE_STILL_REACHES_THE_SLOT',
      intactRefusal === null && intactDrops === 0 && attachmentsOn(intactText, 'lens_l').includes('lens_l_shut'),
      intactRefusal === null
        ? `the copy compiled with ${intactDrops} dropped state(s) and slot "lens_l" carries [${attachmentsOn(intactText, 'lens_l').join(', ')}]`
        : `the copy did not compile at all: ${intactRefusal}`,
      'the five cases below are measured on copies of this same fixture, so a harness that refused every spec it ' +
        'wrote — a bad copy, an art directory that did not come with it — would make all five pass for reasons ' +
        'that have nothing to do with a missing file. The attachment is named rather than counted because the ' +
        'defect being fixed is a build that came back GREEN with this exact attachment gone',
    );

    const oneRefusal = refusalOf(() => compile(buildOf(oneGone)));
    const pairMotion = withSetup(pairGone, 'poses_the_dropped_mesh.motion.json', (setup) => {
      setup.iris = { attachment: 'iris_open' };
    });
    const pairRefusal = refusalOf(() => compile(buildOf(pairGone, pairMotion)));
    bad += reportCase(
      'RF35_a_setup_pose_on_a_slot_whose_art_is_missing_names_the_state_and_the_path_it_tried',
      oneRefusal !== null &&
        oneRefusal.includes(`"shut" (no PNG at ${LENS_PNG})`) &&
        oneRefusal.includes('the one manifest state that fills it') &&
        !oneRefusal.includes('no skin and no manifest part fills') &&
        pairRefusal !== null &&
        pairRefusal.includes(`all ${IRIS_PNGS.length} manifest states that fill it`) &&
        IRIS_PNGS.every((png) => pairRefusal.includes(`(no PNG at ${png})`)),
      `one state gone: ${oneRefusal ?? 'compiled'}\n          ${IRIS_PNGS.length} states gone: ${pairRefusal ?? 'compiled'}`,
      'the card\'s own reproduction, and the second half is why the sentence quantifies rather than hedging: a ' +
        'state whose art IS found puts a region in `names`, so a slot that reaches this refusal has had all of ' +
        'them dropped and the message may say so. The negative clause is the defect itself — `no skin and no ' +
        'manifest part fills` was a sentence about a slot a manifest part does fill',
    );

    const misspeltManifest = (() => {
      const manifest = JSON.parse(readFileSync(join(intact, 'manifest.json'), 'utf8')) as {
        parts: Array<{ slot: string; states?: Record<string, string | null> }>;
      };
      manifest.parts.find((part) => part.slot === 'lens_l')!.states!.shut = MISSPELT_PNG;
      const name = 'misspelt.manifest.json';
      writeFileSync(join(intact, name), `${JSON.stringify(manifest, null, 2)}\n`);
      return name;
    })();
    const misspeltRefusal = refusalOf(() =>
      compile({ ...buildOf(intact), manifestPath: join(intact, misspeltManifest), outDir: join(intact, 'spine_misspelt') }),
    );
    bad += reportCase(
      'RF36_a_state_whose_path_is_misspelt_is_told_apart_from_one_whose_file_is_gone',
      misspeltRefusal !== null &&
        misspeltRefusal.includes(`"shut" (no PNG at ${MISSPELT_PNG})`) &&
        oneRefusal !== null &&
        misspeltRefusal !== oneRefusal,
      `misspelt: ${misspeltRefusal ?? 'compiled'}`,
      'the art is on disk here and the manifest points one character past it, which is the other cause of the ' +
        'same emptiness. Two causes may share one sentence only if the sentence prints the path it TRIED — that ' +
        'is the whole of what makes them distinguishable, and it is why this case asserts the two messages differ ' +
        'rather than only that this one is right. On the branch point they were identical strings',
    );

    const unfilledMotion = join(dir, 'unfilled_slot.motion.json');
    const unfilled = JSON.parse(readFileSync(opts.motionPath, 'utf8')) as { setup: Record<string, unknown> };
    // `near` is declared by the articulated rig and filled by no manifest part
    // and no skin — the shape the original sentence is true of.
    unfilled.setup.near = { attachment: 'near_plate' };
    writeFileSync(unfilledMotion, `${JSON.stringify(unfilled, null, 2)}\n`);
    const unfilledRefusal = refusalOf(() => compile({ ...opts, motionPath: unfilledMotion }));
    const otherSlotMotion = withSetup(oneGone, 'poses_a_filled_slot_wrong.motion.json', (setup) => {
      setup.lens_l = { attachment: null };
      setup.lens_r = { attachment: 'lens_r_open' };
    });
    const otherSlotRefusal = refusalOf(() => compile(buildOf(oneGone, otherSlotMotion)));
    bad += reportCase(
      'RF37_a_slot_nothing_fills_and_a_slot_filled_by_art_that_is_there_keep_their_own_messages',
      unfilledRefusal !== null &&
        unfilledRefusal.includes('which no skin and no manifest part fills') &&
        !unfilledRefusal.includes('no PNG at') &&
        otherSlotRefusal !== null &&
        otherSlotRefusal.includes('is not one of [lens_r_shut]') &&
        !otherSlotRefusal.includes('no PNG at'),
      `no part and no skin: ${unfilledRefusal ?? 'compiled'}\n          a filled slot, on a build that DID drop a state: ${
        otherSlotRefusal ?? 'compiled'
      }`,
      'both negative sides of the repair, and the second is the one that keeps it from being "any build with a ' +
        'drop in it blames the drop": that compile has a dropped state recorded and refuses on a DIFFERENT slot, ' +
        'whose art is on disk, so the drop must not reach its message. The first is the sentence the branch point ' +
        'printed for everything — it is still right here, where a manifest part really does not fill the slot',
    );

    const dropNullMotion = withSetup(oneGone, 'setup_null.motion.json', (setup) => {
      setup.lens_l = { attachment: null };
    });
    const cliArgs = (motion: string, out: string): string[] => [
      'build',
      '--rig',
      join(oneGone, 'overlay_probe.rig.json'),
      '--motion',
      join(oneGone, motion),
      '--manifest',
      join(oneGone, 'manifest.json'),
      '--out',
      join(oneGone, out),
    ];
    const greenRun = runCli(cliArgs(dropNullMotion, 'spine_cli_green'));
    const redRun = runCli(cliArgs('overlay_probe.motion.json', 'spine_cli_red'));
    const dropLineIn = (text: string): string | undefined => text.split('\n').find((line) => line.startsWith('  DROP '));
    const greenDrop = dropLineIn(greenRun.stdout);
    bad += reportCase(
      'RF38_the_drop_a_refused_compile_recorded_reaches_the_console_as_the_line_the_green_build_prints',
      greenRun.status === 0 &&
        greenDrop !== undefined &&
        greenDrop.includes('lens_l/shut') &&
        greenDrop.includes(`no PNG at ${LENS_PNG}`) &&
        redRun.status !== 0 &&
        dropLineIn(redRun.stderr) === greenDrop,
      `green exit=${String(greenRun.status)} printed ${JSON.stringify(greenDrop)}; refused exit=${String(redRun.status)} printed ${JSON.stringify(
        dropLineIn(redRun.stderr),
      )}`,
      'the same two builds of the same art, one posed `null` and one posing the state: on the branch point the ' +
        'green one printed this line and the refused one printed nothing, because `DROP` is reported from the ' +
        'compile RESULT and a throw returns none. The green run is what the expected text comes from rather than ' +
        'a literal — a control that typed the line would agree with a printer that had stopped saying anything ' +
        'true — and equality between the two is the claim: one fact, one sentence, both outcomes',
    );

    const packDir = join(dir, 'state_art_packed');
    mkdirSync(packDir, { recursive: true });
    const packedAtlas = join(packDir, 'skeleton.atlas');
    // Building the pack is inside the probe rather than beside it: the images
    // come from the control above, and a control that has gone red leaves this
    // with nothing to pack. Thrown, that ends the RUN — the case below never
    // prints and the summary never comes — so the throw becomes this case's own
    // FAIL, which is what a suite whose probe could not be built should say.
    const packBuild = refusalOf(() => {
      const packedArt = packAtlas(packInputsOf(intactImages), { padding: DEFAULT_PADDING });
      for (const page of packedArt.pages) page.plate.writePng(join(packDir, page.name));
      // One region name struck out of the pack — the `--atlas-in` spelling of
      // the same absence, structural rather than a measured number: the name is
      // the one the manifest's own `states:` path spells.
      writeFileSync(packedAtlas, packedArt.atlasText.replace(/^lens_l_shut$/m, 'lens_l_shuut'));
    });
    const packRefusal =
      packBuild === null
        ? refusalOf(() =>
            compile({ ...buildOf(intact), outDir: join(intact, 'spine_from_pack'), atlasInPath: packedAtlas }),
          )
        : null;
    bad += reportCase(
      'RF39_a_state_the_pack_is_short_offers_the_packs_remedy_and_never_names_a_file',
      packRefusal !== null &&
        packRefusal.includes('"shut" (no region "lens_l_shut" in') &&
        packRefusal.includes('add the region to the pack') &&
        !packRefusal.includes('no PNG at') &&
        !packRefusal.includes('restore the file'),
      packRefusal ?? (packBuild ?? 'compiled against a pack with the region struck out'),
      'the remedy is read off the DELIVERY and this is what stops it being read off the defect: a build that ' +
        'resolved its parts against a pack opened no file, so `restore the file` would send an author to a ' +
        'directory nobody consulted — the same wrong subject the message just stopped having, one step further ' +
        'on. `PK13B` holds the identical line for the `DROP` output; this holds it for the refusal',
    );
  }

  // --- a rig-spec ring whose control bones cannot be told apart (#684) -------
  //
  // Two refusals that were unreachable from a rig spec until this landing,
  // because the rig-spec route measured no angles at all: it passed none, the
  // split collapsed to control 0, and a second grip anywhere — on the centre,
  // on top of the first — was accepted and bound nothing. Now that both routes
  // measure the same angles, both of the builder's own refusals arrive here too,
  // and these are the cases that say so in the author's own words.
  //
  // They build through `buildContourRig`/`contourRefusal` — the ring probe the
  // generator suite already ships — rather than a second copy of a rig spec with
  // a generator in it. The bones are the whole variable.
  {
    const ringWith = (controls: string[], bones: Array<Record<string, unknown>>): string | null =>
      contourRefusal({ ...RING_ATTACHMENT, generator: { ...RING_ATTACHMENT.generator, controls } }, { bones });
    const refusalDetail = (message: string | null): string =>
      message === null ? 'compiled — the ring with two indistinguishable control bones went through' : `refused with: ${message}`;
    // `blob_ctl` is the single-control convention: a child of the slot bone at
    // (0, 0), which IS the aperture centre of this probe's ring.
    const onTheCentre = ringWith(
      ['blob_ctl', 'grip_b'],
      [
        { name: 'blob_ctl', parent: 'blob', x: 0, y: 0 },
        { name: 'grip_b', parent: 'blob', x: 0, y: -10 },
      ],
    );
    bad += reportCase(
      'RF45_a_second_control_bone_on_the_aperture_centre_is_refused_by_name',
      onTheCentre !== null &&
        onTheCentre.includes('control bone "blob_ctl" sits on the aperture centre, so it has no radial direction'),
      refusalDetail(onTheCentre),
      'the position a single control bone is SUPPOSED to occupy — it owns the whole ring and needs no direction ' +
        'at all — is the one position that cannot be shared. A ring that splits by angle has to ask each bone ' +
        'where it is, and this bone is nowhere in particular',
    );

    const sameAngle = ringWith(
      ['grip_a', 'grip_b'],
      [
        { name: 'grip_a', parent: 'blob', x: 0, y: -10 },
        { name: 'grip_b', parent: 'blob', x: 0, y: -20 },
      ],
    );
    bad += reportCase(
      'RF46_two_control_bones_on_one_angle_about_the_aperture_are_refused_by_name',
      sameAngle !== null && sameAngle.includes('two control bones share the angle 90 degrees about the aperture centre'),
      refusalDetail(sameAngle),
      'the second bone is further out, not elsewhere: an author who reads "splits the ring by angle" as "splits ' +
        'it by distance" writes exactly this rig. The arc between the two is empty, so one of them would bind ' +
        'nothing — the defect #684 is about, arriving as a refusal instead',
    );
  }

  // --- an attachment key resolves across skins, not in `default` alone (#695) -
  //
  // 🚨 What was wrong: `compileTrack` was handed `tableFor('default')` and
  // nothing else, so a key naming art that lives in a NAMED skin was refused
  // `attachment "x" is not in slot "y"` — a sentence about the one skin the
  // compiler happened to look in, printed as a fact about the slot. Measured on
  // the branch point with the two rigs below: the two-skin rig was refused at
  // `attachment "trim" is not in slot "panel"`, and the rig with **no default
  // skin** — every attachment in named skins, which is what an editor export of
  // a multi-skin character gives back — was refused on `plain` as well, because
  // the table it was checked against was empty. Every attachment key in such a
  // rig was unreachable, not just the named-skin ones.
  //
  // 🔑 The format is why this is a compiler defect rather than a policy: an
  // attachment timeline carries a slot and a NAME, never a skin, and
  // `Skeleton.getAttachment` resolves that name through the worn skin and then
  // `defaultSkin`. Which skin is worn is the consumer's, so the set a key may
  // draw from is every skin's — and `RF51` measures that the runtime does
  // exactly this with the emitted file rather than taking the paragraph's word.
  //
  // ⭐ The tree already read the union one line earlier: the setup-pose check
  // above resolves `slots[].attachment` against `names`, which for a rig whose
  // art lives in skins IS the union across them. So `plain` as a setup pose was
  // accepted on the branch point and `plain` as a key at t=0 was refused, in the
  // same compile, on the same slot.
  {
    const skinArt = (name: string): string => {
      const art = join(dir, name);
      mkdirSync(join(art, 'images'), { recursive: true });
      // Two of the overlay fixture's plates, renamed to the placeholders that
      // will carry them: `path` then derives to the placeholder on both sides,
      // so nothing here depends on the naming rule a different case owns.
      copyFileSync(join(OVERLAY.dir, 'parts', 'lens_l_shut.png'), join(art, 'images', 'plain.png'));
      copyFileSync(join(OVERLAY.dir, 'parts', 'iris_open.png'), join(art, 'images', 'trim.png'));
      return art;
    };
    /** A one-slot rig whose art is in skins, with the skin table the caller wants. */
    const swapRig = (skins: Record<string, unknown>): Record<string, unknown> => ({
      spec: 'rigc-rig/1',
      name: 'skinswap',
      images: 'images',
      skeleton: { width: 256, height: 256 },
      bones: [{ name: 'root' }, { name: 'panel', parent: 'root', x: 0, y: 40 }],
      slots: [{ name: 'panel', bone: 'panel', attachment: 'plain' }],
      skins,
    });
    /** One animation that swaps the slot from `plain` to whatever it is told to. */
    const swapMotion = (keyed: string): Record<string, unknown> => ({
      spec: 'rigc-motion/1',
      archetype: 'skinswap',
      cut: 'skinswap',
      easings: {},
      animations: {
        swap: {
          duration: 0.5,
          tracks: [
            {
              slot: 'panel',
              property: 'attachment',
              keys: [
                { t: 0, v: 'plain' },
                { t: 0.5, v: keyed },
              ],
            },
          ],
        },
      },
    });
    const plain = { panel: { plain: { image: 'plain.png' } } };
    const trim = { panel: { trim: { image: 'trim.png' } } };
    const swapOpts = (name: string, skins: Record<string, unknown>, keyed: string): Options => {
      const art = skinArt(name);
      writeFileSync(join(art, 'rig.json'), `${JSON.stringify(swapRig(skins), null, 2)}\n`);
      writeFileSync(join(art, 'motion.json'), `${JSON.stringify(swapMotion(keyed), null, 2)}\n`);
      return { rigPath: join(art, 'rig.json'), motionPath: join(art, 'motion.json'), outDir: join(art, 'build') };
    };
    /** The names an emitted animation's attachment timeline keys on one slot. */
    const keyedNames = (skeletonText: string | null, slot: string): string[] => {
      if (skeletonText === null) return [];
      const skeleton = JSON.parse(skeletonText) as {
        animations?: Record<string, { slots?: Record<string, { attachment?: Array<{ name?: string }> }> }>;
      };
      return (skeleton.animations?.swap?.slots?.[slot]?.attachment ?? []).map((key) => key.name ?? 'null');
    };

    let acrossText: string | null = null;
    let acrossAtlas: string | null = null;
    const acrossOpts = swapOpts('skin_key_across', { default: plain, alt: trim }, 'trim');
    const acrossRefusal = refusalOf(() => {
      const built = compile(acrossOpts);
      acrossText = built.skeletonText;
      acrossAtlas = built.atlasText;
    });
    bad += reportCase(
      'RF47_a_key_naming_art_a_named_skin_holds_compiles_and_reaches_the_timeline',
      acrossRefusal === null && keyedNames(acrossText, 'panel').join(', ') === 'plain, trim',
      acrossRefusal === null
        ? `the emitted attachment timeline keys [${keyedNames(acrossText, 'panel').join(', ')}]`
        : `refused: ${acrossRefusal}`,
      'the card\'s own reproduction. The emitted names are read rather than the exit code, because a compiler ' +
        'that accepted the key and dropped it would pass an exit-code check and ship a slot that never swaps',
    );

    let bareText: string | null = null;
    const bareRefusal = refusalOf(() => {
      bareText = compile(swapOpts('skin_key_no_default', { base: plain, alt: trim }, 'trim')).skeletonText;
    });
    bad += reportCase(
      'RF48_a_rig_whose_art_is_all_in_named_skins_builds_at_all',
      bareRefusal === null && keyedNames(bareText, 'panel').join(', ') === 'plain, trim',
      bareRefusal === null
        ? `the emitted attachment timeline keys [${keyedNames(bareText, 'panel').join(', ')}]`
        : `refused: ${bareRefusal}`,
      'the production shape, and the sharper half of the defect: with no default skin the table the keys were ' +
        'checked against was EMPTY, so `plain` — which the setup pose on the same slot resolved happily one ' +
        'check earlier — was refused too. A fix measured only on the two-skin rig would not have seen it',
    );

    const missRefusal = refusalOf(() => compile(swapOpts('skin_key_miss', { default: plain, alt: trim }, 'sheen')));
    bad += reportCase(
      'RF49_a_name_no_skin_holds_is_refused_naming_the_skins_searched_and_what_the_slot_has',
      missRefusal !== null &&
        missRefusal.includes('attachment "sheen" is not in slot "panel" under any skin') &&
        missRefusal.includes('(searched: default, alt)') &&
        missRefusal.includes('the slot has: plain, trim'),
      missRefusal ?? 'compiled — a name no skin holds went through',
      'the other side of the widening, and the two clauses answer two different questions the old sentence left ' +
        'open: `searched` says WHERE the compiler looked, which is the question a multi-skin rig\'s author has, ' +
        'and the placeholder list is the value required, which every failure detail here owes its reader',
    );

    let keptText: string | null = null;
    const keptRefusal = refusalOf(() => {
      keptText = compile(swapOpts('skin_key_default_only', { default: { panel: { ...plain.panel, trim: { image: 'trim.png' } } } }, 'trim')).skeletonText;
    });
    bad += reportCase(
      'RF50_a_key_the_default_skin_already_held_is_unchanged',
      keptRefusal === null && keyedNames(keptText, 'panel').join(', ') === 'plain, trim',
      keptRefusal === null
        ? `the emitted attachment timeline keys [${keyedNames(keptText, 'panel').join(', ')}]`
        : `refused: ${keptRefusal}`,
      'this suite\'s positive control for the widening, and its role is in this line rather than in its name for ' +
        'the reason issue #451 settled: a positive control is a role and not a token. A widening that widened ' +
        'the wrong way shows up here first — every rig in this repository and all twelve editor exports key ' +
        'attachments the DEFAULT skin holds, so this is the shape the change must leave exactly where it was, ' +
        'and the cases around it are worth nothing without it',
    );

    // The runtime's own answer, rather than this file's reading of the format:
    // wear the named skin, play the animation to the swap key, and ask the slot
    // what it shows. `RF47` measured that the name reached the file; this
    // measures that the name resolves to the named skin's attachment when the
    // skeleton is dressed in it, which is the whole claim the widening rests on.
    // ⚠️ It reads the `across` build rather than compiling a fourth rig, so a
    // compile that threw above leaves `shown` saying so and this case red — a
    // skip here would be the one shape this file refuses.
    let shown = 'nothing was posed';
    if (acrossText !== null && acrossAtlas !== null) {
      const data = posableFromText(acrossText, acrossAtlas, acrossOpts.outDir).data;
      const skeleton = new Skeleton(data);
      skeleton.setSkin(data.findSkin('alt')!);
      const state = new AnimationState(new AnimationStateData(data));
      state.setAnimation(0, 'swap', false);
      skeleton.setupPose();
      state.apply(skeleton);
      skeleton.update(0);
      skeleton.updateWorldTransform(Physics.reset);
      state.update(0.5);
      state.apply(skeleton);
      skeleton.update(0.5);
      skeleton.updateWorldTransform(Physics.update);
      shown = skeleton.slots.find((s) => s.data.name === 'panel')?.appliedPose.attachment?.name ?? 'no attachment';
    }
    bad += reportCase(
      'RF51_the_emitted_key_resolves_to_the_named_skins_attachment_when_that_skin_is_worn',
      shown === 'trim',
      `with skin "alt" worn, slot "panel" shows ${JSON.stringify(shown)} at the swap key`,
      'spine-core is the oracle for the sentence the widening is derived from — `Skeleton.getAttachment` checks ' +
        'the worn skin before `defaultSkin`. Reading it off the runtime rather than off the emitted JSON is what ' +
        'makes this a measurement of the claim and not a second copy of `RF47`',
    );
  }

  // --- RF52–RF56: one name under four kinds, which is Spine's namespace -----
  //
  // 🚨 The rig spec kept ONE namespace over the `constraints` array and the
  // format keeps one PER KIND: `SkeletonData.findConstraint(name, type)` tests
  // `constraint instanceof type` before it compares the name, and every
  // resolution in the file goes through it. So a skeleton the editor exports and
  // the runtime plays — an IK chain and the transform constraint that follows it,
  // both carrying the chain's name — was refused at `two constraints are called
  // "leg"`, and `ingest` could not write a spec for it (issue #692).
  //
  // The rig below carries one name under all four kinds a motion spec can key,
  // which is what makes the five cases separable: the namespace (RF52), the
  // resolution of each track (RF53), the refusal that has to survive (RF54), the
  // runtime's own answer (RF55) and the shape the change must leave alone
  // (RF56). It needs no art at all — a path attachment is geometry — so nothing
  // here depends on a plate, and the atlas it emits is 0 bytes.
  {
    const kindRoot = mkdtempSync(join(harnessTemp(), 'rigc-kindnames-'));
    /** The four kinds, named by the caller, so one rig serves the shared and the distinct case. */
    const kindRig = (named: Record<string, string>): Record<string, unknown> => ({
      spec: 'rigc-rig/1',
      name: 'kindnames',
      skeleton: { width: 128, height: 128 },
      bones: [
        { name: 'root' },
        { name: 'thigh', parent: 'root', length: 20 },
        { name: 'shin', parent: 'thigh', x: 20, length: 20 },
        { name: 'foot', parent: 'root', x: 40 },
        { name: 'aim', parent: 'root', y: 20 },
        { name: 'cart', parent: 'root' },
        { name: 'spring', parent: 'root', y: -20 },
      ],
      slots: [{ name: 'track', bone: 'root', attachment: 'track' }],
      skins: {
        default: { track: { track: { type: 'path', vertexCount: 6, vertices: [0, 0, 10, 10, 20, 10, 30, 0, 40, -10, 50, -10] } } },
      },
      constraints: [
        { name: named.ik, type: 'ik', bones: ['thigh', 'shin'], target: 'foot', mix: 1, softness: 0 },
        {
          name: named.transform,
          type: 'transform',
          bones: ['foot'],
          source: 'aim',
          properties: { rotate: { to: { rotate: {} } } },
          mixRotate: 1,
        },
        {
          name: named.path,
          type: 'path',
          bones: ['cart'],
          slot: 'track',
          positionMode: 'percent',
          spacingMode: 'percent',
          rotateMode: 'tangent',
          position: 0,
          spacing: 0,
          mixRotate: 1,
          mixX: 1,
          mixY: 1,
        },
      ],
    });
    // One animation keying all four, each through the field its own kind takes:
    // the two named groups beside `tracks`, and two `tracks` entries whose
    // property is `mix` on BOTH — the pair a claim keyed on `<name>.<property>`
    // alone cannot tell apart.
    const kindMotion = (named: Record<string, string>): Record<string, unknown> => ({
      spec: 'rigc-motion/1',
      archetype: 'kindnames',
      cut: 'kindnames',
      easings: {},
      physics: { [named.physics]: { bone: 'spring', rotate: 1, mix: 1 } },
      animations: {
        dial: {
          duration: 1,
          tracks: [
            { path: named.path, property: 'mix', keys: [{ t: 0, v: [1, 1, 1] }, { t: 1, v: [0.5, 1, 1] }] },
            { physics: named.physics, property: 'mix', keys: [{ t: 0, v: [1] }, { t: 1, v: [0.25] }] },
          ],
          ik: [{ constraint: named.ik, keys: [{ t: 0, mix: 1 }, { t: 1, mix: 0.25 }] }],
          transform: [{ constraint: named.transform, keys: [{ t: 0, mixRotate: 1 }, { t: 1, mixRotate: 0.5 }] }],
        },
      },
    });
    const kindOpts = (leaf: string, named: Record<string, string>, edit?: (rig: Record<string, unknown>) => void): Options => {
      const at = join(kindRoot, leaf);
      mkdirSync(at, { recursive: true });
      const rig = kindRig(named);
      edit?.(rig);
      writeFileSync(join(at, 'rig.json'), `${JSON.stringify(rig, null, 2)}\n`);
      writeFileSync(join(at, 'motion.json'), `${JSON.stringify(kindMotion(named), null, 2)}\n`);
      return { rigPath: join(at, 'rig.json'), motionPath: join(at, 'motion.json'), outDir: join(at, 'build') };
    };
    const oneName = { ik: 'leg', transform: 'leg', path: 'leg', physics: 'leg' };
    const perKind = { ik: 'leg_ik', transform: 'leg_transform', path: 'leg_path', physics: 'leg_physics' };

    let sharedText: string | null = null;
    let sharedAtlas: string | null = null;
    const sharedOpts = kindOpts('shared', oneName);
    const sharedRefusal = refusalOf(() => {
      const built = compile(sharedOpts);
      sharedText = built.skeletonText;
      sharedAtlas = built.atlasText;
    });
    /** `[name, type]` for every constraint the build emitted, in array order. */
    const emittedConstraints = (text: string | null): string[] => {
      if (text === null) return [];
      const skeleton = JSON.parse(text) as { constraints?: Array<{ name?: string; type?: string }> };
      return (skeleton.constraints ?? []).map((c) => `${c.type ?? '?'} "${c.name ?? '?'}"`);
    };
    /** The emitted animation's four groups, as `<group>.<name>` -> the values it carries. */
    const emittedTracks = (text: string | null): Record<string, string> => {
      if (text === null) return {};
      const skeleton = JSON.parse(text) as { animations?: Record<string, Record<string, unknown>> };
      const anim = skeleton.animations?.dial ?? {};
      const out: Record<string, string> = {};
      for (const group of ['ik', 'transform', 'path', 'physics']) {
        for (const [name, keys] of Object.entries((anim[group] ?? {}) as Record<string, unknown>)) {
          out[`${group}.${name}`] = JSON.stringify(keys);
        }
      }
      return out;
    };
    const sharedConstraints = emittedConstraints(sharedText);
    bad += reportCase(
      'RF52_one_name_under_four_kinds_compiles_and_emits_four_constraints',
      sharedRefusal === null && sharedConstraints.join(', ') === 'ik "leg", transform "leg", path "leg", physics "leg"',
      sharedRefusal === null
        ? `the emitted constraints array is [${sharedConstraints.join(', ')}]`
        : `refused: ${sharedRefusal}`,
      'the card\'s own reproduction, and the branch point refused it at `rig.json: two constraints are called ' +
        '"leg"`. The array is read rather than the exit code because a compiler that accepted the spec and ' +
        'dropped one of the pair would pass an exit-code check and ship a rig missing a constraint',
    );

    const sharedTracks = emittedTracks(sharedText);
    /**
     * The four timelines this motion spec states, under whatever the rig calls
     * each kind: the keys as the emitter writes them, typed rather than read off
     * a build, so a control that compares against this is comparing with the
     * interface and not with the tool's current opinion of it. The first key
     * of three of them is `{}`: its `time` and its mix are the values the 4.3
     * parser reads in their absence, so the emitter leaves them out the way the
     * editor does (issue #716). The path `mix` key has no row in
     * `PARSER_DEFAULTS` — no build or export carries one — so it is still
     * written whole.
     */
    const wantTracks = (named: Record<string, string>): Record<string, string> => ({
      [`ik.${named.ik}`]: JSON.stringify([{}, { time: 1, mix: 0.25 }]),
      [`transform.${named.transform}`]: JSON.stringify([{}, { time: 1, mixRotate: 0.5 }]),
      [`path.${named.path}`]: JSON.stringify({
        mix: [{ time: 0, mixRotate: 1, mixX: 1, mixY: 1 }, { time: 1, mixRotate: 0.5, mixX: 1, mixY: 1 }],
      }),
      [`physics.${named.physics}`]: JSON.stringify({ mix: [{}, { time: 1, value: 0.25 }] }),
    });
    const sharedWanted = wantTracks(oneName);
    const trackProbes = [
      ...(sharedRefusal === null ? [] : [`the rig did not compile: ${sharedRefusal}`]),
      ...Object.entries(sharedWanted).flatMap(([at, want]) =>
        sharedTracks[at] === want ? [] : [`${at} carries ${sharedTracks[at] ?? '(nothing)'}, not ${want}`],
      ),
      ...Object.keys(sharedTracks).filter((at) => sharedWanted[at] === undefined).map((at) => `${at} was emitted and nothing keyed it`),
    ];
    const tracksHeld = trackProbes.length === 0;
    bad += reportCase(
      'RF53_each_track_resolves_within_the_kind_it_names_and_keeps_its_own_values',
      tracksHeld,
      probeDetail(
        tracksHeld,
        trackProbes,
        `4 group(s) on one name, each with its own keys: ${Object.keys(sharedTracks).join(', ')}`,
        (count) => `${count} timeline(s) that did not land where the motion spec aimed them:`,
      ),
      'the resolution half, and the values are compared rather than the presence: the four kinds are told apart ' +
        'by WHICH constraint each group found, so a lookup that fell through to another kind would still emit ' +
        'four groups. `path` and `physics` both key `mix` here, which is the pair a claim keyed on ' +
        '`<name>.<property>` alone reads as one track twice',
    );

    const withinKind = refusalOf(() =>
      compile(
        kindOpts('within', oneName, (rig) => {
          const list = rig.constraints as Array<Record<string, unknown>>;
          // A second constraint OF THE SAME KIND, which is the pair no timeline
          // could aim at: `findConstraint` returns the first and the second is
          // unreachable. Built off the first so nothing else about it differs.
          list.push({ ...list[0], target: 'aim' });
        }),
      ),
    );
    bad += reportCase(
      'RF54_two_constraints_of_one_kind_with_one_name_are_still_refused_by_name',
      withinKind !== null &&
        withinKind.includes('two ik constraints are called "leg"') &&
        withinKind.includes('names are unique PER KIND'),
      withinKind ?? 'compiled — two ik constraints of one name went through',
      'the half that must NOT be widened, and the reason it reads by kind: `findConstraint` returns the FIRST ' +
        'match, so a second ik constraint called "leg" is a constraint no timeline, no skin list and no slider ' +
        'can ever name. The message says which kind the pair is, because "two constraints are called" was true ' +
        'of the correct rig above',
    );

    let resolved = 'nothing was parsed';
    let distinct = 0;
    if (sharedText !== null && sharedAtlas !== null) {
      const data = posableFromText(sharedText, sharedAtlas, sharedOpts.outDir).data;
      // One call per kind, spelled out: `findConstraint` is generic in the type
      // it is handed, so a loop over the four constructors is a union the
      // signature cannot resolve — and the four calls ARE the claim.
      const found = [
        ['ik', data.findConstraint('leg', IkConstraintData)],
        ['transform', data.findConstraint('leg', TransformConstraintData)],
        ['path', data.findConstraint('leg', PathConstraintData)],
        ['physics', data.findConstraint('leg', PhysicsConstraintData)],
      ] as const;
      resolved = found
        .map(([word, one]) => `${word} -> ${one === null ? 'null' : `${one.constructor.name} at constraints[${data.constraints.indexOf(one)}]`}`)
        .join(', ');
      distinct = new Set(found.map(([, one]) => one).filter((one) => one !== null)).size;
    }
    bad += reportCase(
      'RF55_the_runtime_finds_each_of_them_by_its_own_lookup_on_the_emitted_file',
      distinct === 4 &&
        resolved.includes('ik -> IkConstraintData') &&
        resolved.includes('transform -> TransformConstraintData') &&
        resolved.includes('path -> PathConstraintData') &&
        resolved.includes('physics -> PhysicsConstraintData'),
      `${distinct} distinct object(s) for the one name: ${resolved}`,
      'spine-core is the oracle for the rule the whole change is derived from, and reading it off the runtime ' +
        'rather than off the emitted JSON is what makes this a measurement: `findConstraint(name, type)` filters ' +
        'by `instanceof type` first, so four lookups of one name return four objects — the claim the rig spec ' +
        'now makes writable',
    );

    let distinctText: string | null = null;
    const distinctRefusal = refusalOf(() => {
      distinctText = compile(kindOpts('distinct', perKind)).skeletonText;
    });
    const distinctTracks = emittedTracks(distinctText);
    // Against the same typed table, under this rig's own names — NOT against the
    // shared-name build. A positive control has to hold when the widening is
    // taken away, and the first draft of this one compared the two builds: with
    // the per-kind namespace removed the shared build does not compile, so the
    // control went red over a rig that was never in question. The window found
    // that, which is what a window is for.
    const distinctWanted = wantTracks(perKind);
    const distinctProbes = [
      ...(distinctRefusal === null ? [] : [`the four-name rig did not compile: ${distinctRefusal}`]),
      ...Object.entries(distinctWanted).flatMap(([at, want]) =>
        distinctTracks[at] === want ? [] : [`${at} carries ${distinctTracks[at] ?? '(nothing)'}, not ${want}`],
      ),
      ...Object.keys(distinctTracks).filter((at) => distinctWanted[at] === undefined).map((at) => `${at} was emitted and nothing keyed it`),
    ];
    const distinctHeld = distinctProbes.length === 0;
    bad += reportCase(
      'RF56_four_names_under_four_kinds_emit_the_same_four_timelines',
      distinctHeld,
      probeDetail(
        distinctHeld,
        distinctProbes,
        `${Object.keys(distinctTracks).length} group(s) [${Object.keys(distinctTracks).join(', ')}] carrying the ` +
          'keys the motion spec states, each under its own kind\'s name',
        (count) => `${count} timeline(s) the four-name build does not carry as the motion spec states them:`,
      ),
      'this suite\'s positive control for the widening: every rig in this repository and all twelve editor ' +
        'exports name their constraints uniquely across the array, so this is the shape the change must leave ' +
        'exactly where it was. Held to the same typed table `RF53` is held to rather than to the shared-name ' +
        'build, because a control that reads the other build goes red when the widening is removed — over a rig ' +
        'the widening never touched',
    );
  }

  // --- the two-colour tint, keyed over time (issue #690) ---------------------
  //
  // ⭐ **What was missing is exactly one timeline.** A slot's `dark` has been a
  // rig-spec field and an emitted slot key all along — the tolerance control
  // above adds one and requires it to reach the artifact — and the motion spec
  // had no way to move it. `SLOT_TRACKS` was `attachment` and `rgba`, so a track
  // spelled `rgba2` was refused with the sentence issue #650 built for a
  // misspelling, on a name that is a real slot timeline in the format.
  //
  // 🚨 **And the pair has a precondition the format does not state.** A
  // two-colour timeline poses `SlotPose.darkColor`, which `Slot`'s constructor
  // allocates only `if (data.setupPose.darkColor != null)`; `RGBA2Timeline`
  // writes into it unconditionally. So an `rgba2` timeline on a slot with no
  // `dark` is a file every parser loads and no runtime plays — measured here on
  // the emitted skeleton with the refusal removed: `TypeError: null is not an
  // object (evaluating 'dark.r = …')` on the first `state.apply`. That is the
  // silence this compiler converts into a name, and `RF60` is where it is seen
  // converted.
  {
    const tintDir = join(dir, 'twocolour');
    mkdirSync(join(tintDir, 'images'), { recursive: true });
    copyFileSync(join(OVERLAY.dir, 'parts', 'lens_l_shut.png'), join(tintDir, 'images', 'plain.png'));
    copyFileSync(join(OVERLAY.dir, 'parts', 'iris_open.png'), join(tintDir, 'images', 'trim.png'));
    const tintRigPath = join(tintDir, 'rig.json');
    // Three slots and three states of the precondition: two that declare a
    // `dark` — so a GROUP of them is a legal track — and one that does not. The
    // third is an empty slot, which costs no art and is the shape an author most
    // easily reaches by accident: a slot the rig declares and nothing fills.
    writeFileSync(
      tintRigPath,
      `${JSON.stringify(
        {
          spec: 'rigc-rig/1',
          name: 'twocolour',
          images: 'images',
          skeleton: { width: 256, height: 256 },
          bones: [{ name: 'root' }, { name: 'panel', parent: 'root', x: 0, y: 40 }],
          slots: [
            { name: 'panel', bone: 'panel', attachment: 'plain', dark: '204060' },
            { name: 'trim', bone: 'panel', attachment: 'trim', dark: '103020' },
            { name: 'bare', bone: 'panel', attachment: null },
          ],
          skins: { default: { panel: { plain: { image: 'plain.png' } }, trim: { trim: { image: 'trim.png' } } } },
        },
        null,
        2,
      )}\n`,
    );
    const tintMotionPath = join(tintDir, 'motion.json');
    const tintOpts = { rigPath: tintRigPath, motionPath: tintMotionPath, outDir: join(tintDir, 'build') };
    /** Compile the two-colour rig against a motion spec with the given tracks and groups. */
    const tintBuild = (
      tracks: Array<Record<string, unknown>>,
      groups?: Record<string, string[]>,
    ): { message: string | null; skeletonText: string | null } => {
      writeFileSync(
        tintMotionPath,
        `${JSON.stringify(
          {
            spec: 'rigc-motion/1',
            archetype: 'twocolour',
            cut: 'twocolour',
            easings: {},
            ...(groups === undefined ? {} : { groups }),
            animations:
              tracks.length === 0 ? {} : { flash: { duration: 0.5, loop: false, tracks } },
          },
          null,
          2,
        )}\n`,
      );
      try {
        return { message: null, skeletonText: compile(tintOpts).skeletonText };
      } catch (err) {
        return {
          message: err instanceof CompileError ? err.message : `NOT a CompileError: ${(err as Error).message}`,
          skeletonText: null,
        };
      }
    };
    /** One slot's emitted timelines in the probe animation. */
    const tintTimelines = (skeletonText: string | null, slot: string): Record<string, unknown[]> => {
      if (skeletonText === null) return {};
      const skeleton = JSON.parse(skeletonText) as {
        animations?: Record<string, { slots?: Record<string, Record<string, unknown[]>> }>;
      };
      return skeleton.animations?.flash?.slots?.[slot] ?? {};
    };
    // Channels chosen as exact fifths, so every one of them is a whole byte and
    // the expected hex below is the spec's own arithmetic rather than a rounding
    // this file would have to reproduce: 0.2 → 51 → `33`, 0.6 → 153 → `99`.
    const RGBA2_KEYS = [
      { t: 0, v: [1, 1, 1, 1, 0, 0, 0] },
      { t: 0.5, v: [1, 0.8, 0.6, 1, 1, 0.4, 0.2] },
    ];
    const RGBA2_EMITTED = [
      { time: 0, light: 'ffffffff', dark: '000000' },
      { time: 0.5, light: 'ffcc99ff', dark: 'ff6633' },
    ];
    const rgba2Track = (slot: string): Record<string, unknown> => ({ slot, property: 'rgba2', keys: RGBA2_KEYS });

    const quiet = tintBuild([]);
    const keyed = tintBuild([rgba2Track('panel')]);
    const movedPaths =
      quiet.skeletonText === null || keyed.skeletonText === null
        ? ['one of the two builds was refused, so there is nothing to compare']
        : differingJsonPaths(JSON.parse(quiet.skeletonText), JSON.parse(keyed.skeletonText));
    const strayPaths = movedPaths.filter((path) => !path.startsWith('animations'));
    bad += reportCase(
      'CONTROL_ADDING_AN_RGBA2_TRACK_MOVES_THE_ANIMATION_AND_NOTHING_ELSE',
      quiet.message === null && keyed.message === null && movedPaths.length > 0 && strayPaths.length === 0,
      quiet.message !== null || keyed.message !== null
        ? `the probe did not compile: ${quiet.message ?? keyed.message}`
        : `the same rig with and without the track differs at ${movedPaths.length} field path(s), all under ` +
          `\`animations\`: ${movedPaths.join('; ')}`,
      'the positive control, and it carries the claim the card puts on the whole landing: a rig that keys no ' +
        '`rgba2` emits what it always did. Here that is measured on ONE rig by adding the track and reading back ' +
        'what moved, which is the same question the gallery builds answer at the scale of a whole tree — and the ' +
        'cases below are worth nothing without it, because a probe that refused every spec it wrote would make ' +
        'every refusal pass',
    );

    const emitted = tintTimelines(keyed.skeletonText, 'panel').rgba2 ?? null;
    bad += reportCase(
      'RF57_an_rgba2_track_compiles_and_the_emitted_key_is_the_formats_light_and_dark_pair',
      keyed.message === null && JSON.stringify(emitted) === JSON.stringify(RGBA2_EMITTED),
      keyed.message === null
        ? `slots.panel.rgba2 = ${JSON.stringify(emitted)}`
        : `refused: ${keyed.message}`,
      'the shape is the whole of what an emitter can get wrong here and none of it throws: `SkeletonJson` reads ' +
        '`keyMap.light` and `keyMap.dark` by name, and a key spelled `color` — the neighbouring timeline\'s field ' +
        '— loads as `Color.fromString(undefined)`, which is four NaN channels and no error. Seven channels go in ' +
        'as two hex strings of four and three, because the format stores three dark channels and the fourth a ' +
        'shader reads there is the premultiply flag rather than a colour',
    );

    const sixChannels = tintBuild([{ slot: 'panel', property: 'rgba2', keys: [{ t: 0, v: [1, 1, 1, 1, 0, 0] }] }]);
    const shortRgbaHere = tintBuild([{ slot: 'panel', property: 'rgba', keys: [{ t: 0, v: [1, 1, 1] }] }]);
    bad += reportCase(
      'RF58_a_six_channel_rgba2_key_is_refused_by_its_own_arity_and_the_rgba_message_is_untouched',
      sixChannels.message !== null &&
        sixChannels.message.includes('rgba2 value needs 7 channels, got 6') &&
        !sixChannels.message.includes('rgba value needs 4 channels') &&
        shortRgbaHere.message !== null &&
        shortRgbaHere.message.includes('rgba value needs 4 channels, got 3'),
      `six channels: ${sixChannels.message ?? 'compiled'}\n          three on a real rgba: ${shortRgbaHere.message ?? 'compiled'}`,
      'six is the likeliest wrong answer, because the dark half looks like it should carry an alpha and the light ' +
        'half does. Both clauses are the case: a widening that reached the arity check by widening `rgbaHex` would ' +
        'have accepted seven AND told a three-channel `rgba` key it needed seven, and from the outside that reads ' +
        'as the same repair',
    );

    const unknownSlot = tintBuild([{ slot: 'panel', property: 'sequence', keys: [{ t: 0, v: [0, 0, 0, 0] }] }]);
    const unknownGroup = tintBuild([{ group: 'washes', property: 'tint', keys: [{ t: 0, v: [0, 0, 0, 0] }] }], {
      washes: ['panel', 'trim'],
    });
    const onABone = tintBuild([{ bone: 'panel', property: 'rgba2', keys: [{ t: 0, v: [1, 1, 1, 1, 0, 0, 0] }] }]);
    const widened = [
      { what: 'the slot refusal', message: unknownSlot.message, wants: '(it has: attachment, rgba, rgb, alpha, rgba2, rgb2)' },
      { what: 'the group refusal', message: unknownGroup.message, wants: 'a slot group has: attachment, rgba, rgb, alpha, rgba2, rgb2' },
      { what: 'the bone redirect', message: onABone.message, wants: '"rgba2" is a slot timeline — put the name in "slot"' },
    ];
    const notWidened = widened.filter(({ message, wants }) => message === null || !message.includes(wants));
    bad += reportCase(
      'RF59_every_refusal_that_prints_the_slot_list_prints_the_widened_one',
      notWidened.length === 0,
      probeDetail(
        notWidened.length === 0,
        notWidened.map(({ what, message, wants }) => `${what} does not say ${JSON.stringify(wants)}: ${message ?? 'it compiled'}`),
        widened.map(({ what, message }) => `${what}: ${message}`).join('\n          '),
        (count) => `${count} refusal(s) that did not move with the table:`,
      ),
      'three readings of one object. `SLOT_TRACKS` is printed by the slot refusal, by one third of the group ' +
        "refusal's three lists, and — as a membership test rather than a list — by the bone track's redirect, so a " +
        'widening that reached only the first would leave a group of slots and a misplaced bone track both told ' +
        'that `rgba2` is not a thing. The three lists in the group message are typed in `RF30`–`RF34`, which is ' +
        'what makes this case about the emitter rather than about itself',
    );

    const noDark = tintBuild([rgba2Track('bare')]);
    bad += reportCase(
      'RF60_an_rgba2_track_on_a_slot_with_no_setup_dark_is_refused_with_the_slot_named',
      noDark.message !== null &&
        noDark.message.includes('slot "bare" declares no setup "dark"') &&
        noDark.message.includes('applying this animation throws instead of tinting') &&
        !noDark.message.includes('has no timeline'),
      noDark.message ?? 'compiled — a timeline the runtime cannot pose went through',
      'the precondition the format does not state, and the reason it is a compile error rather than a gate ' +
        'clause: the file that results parses, and the fault is in the rig spec, which by gate time is gone. ' +
        'Measured with the refusal removed — the emitted skeleton loads, `SlotData.setupPose.darkColor` is null, ' +
        'and `state.apply` throws `TypeError: null is not an object` inside `RGBA2Timeline.apply1`. The negative ' +
        'clause keeps this from being answered with the property message, which would name a timeline the slot ' +
        'does have',
    );

    const grouped = tintBuild([{ group: 'washes', property: 'rgba2', keys: RGBA2_KEYS }], { washes: ['panel', 'trim'] });
    const groupedMembers = ['panel', 'trim'].map((slot) => ({
      slot,
      keys: tintTimelines(grouped.skeletonText, slot).rgba2 ?? null,
    }));
    bad += reportCase(
      'RF61_a_group_of_slots_keys_rgba2_and_every_member_gets_the_whole_timeline',
      grouped.message === null &&
        groupedMembers.every(({ keys }) => JSON.stringify(keys) === JSON.stringify(RGBA2_EMITTED)),
      grouped.message === null
        ? groupedMembers.map(({ slot, keys }) => `slots.${slot}.rgba2 = ${JSON.stringify(keys)}`).join('\n          ')
        : `refused: ${grouped.message}`,
      'a group is the form the card\'s own use has — a hit flash is keyed on every slot of a figure at once — and ' +
        'it is a different code path: `resolveMemberTrack` copies the keys per member and `compileTrack` is ' +
        'called once each, so a shape that worked on a lone slot could still write one member\'s keys to all of ' +
        'them. Both members are read, so passing on one of two is not a pass',
    );
  }

  // --- RF62–RF66: the linked mesh's own fields (issue #691) ------------------
  //
  // 🔑 The key check is the half that had no coverage at all, because it had
  // nothing to check against: `linkedmesh` was in no `ATTACHMENT_SHAPE` entry
  // and `checkRigSpecKeys` skipped a `type: "mesh"` carrying `source` outright,
  // so on the branch point EVERY key of a link went unread in both spellings.
  {
    /** One rig, one slot, one attachment — the smallest thing `parseRigSpec` takes. */
    const parseFault = (att: Record<string, unknown>): string | null => {
      try {
        parseRigSpec(
          {
            spec: 'rigc-rig/1',
            name: 'link_keys',
            skeleton: { width: 64, height: 64 },
            bones: [{ name: 'root' }],
            slots: [{ name: 'panel', bone: 'root' }],
            skins: { default: { panel: { panel: att } } },
          },
          'link_keys.rig.json',
        );
        return null;
      } catch (err) {
        return err instanceof CompileError ? err.message : `NOT a CompileError: ${(err as Error).message}`;
      }
    };
    const wellFormed = { type: 'linkedmesh', source: 'other', width: 8, height: 8 };
    const misspelt = parseFault({ ...wellFormed, timeline: false });
    const clean = parseFault(wellFormed);
    bad += reportCase(
      'RF62_a_misspelt_key_on_a_linked_mesh_is_refused_and_the_correct_spelling_is_not',
      misspelt !== null && misspelt.includes('"timeline"') && misspelt.includes('timelines') && clean === null,
      misspelt === null
        ? 'a key no shape declares went through on a linked mesh — every key of one was unread on the branch point'
        : `${misspelt}; the same attachment spelling \`timelines\` ${clean === null ? 'parses clean' : `was ALSO refused: ${clean}`}`,
      'a key nothing reads is a value the author wrote and the emitted skeleton does not contain, and on a link ' +
        'the likeliest one is a near-miss of `source`, `slot`, `skin` or `timelines` — the four fields that are ' +
        'the whole construct. The second half is the positive control, or this is a rule against links',
    );

    const otherSpelling = parseFault({ type: 'mesh', source: 'other', width: 8, height: 8, timeline: false });
    const otherClean = parseFault({ type: 'mesh', source: 'other', width: 8, height: 8 });
    bad += reportCase(
      'RF63_the_mesh_spelling_of_a_link_is_checked_against_the_links_keys_and_not_a_meshs',
      otherSpelling !== null && otherSpelling.includes('"timeline"') && otherClean === null,
      otherSpelling === null
        ? 'a `type: "mesh"` carrying `source` skipped the key check entirely, which is the branch point\'s own `continue`'
        : `${otherSpelling}; the same map without the typo ${otherClean === null ? 'parses clean' : `was ALSO refused: ${otherClean}`}`,
      '`type: "mesh"` and `type: "linkedmesh"` share one parser branch and `source` decides between them ' +
        '(`SkeletonJson.ts:568-569`, `:582`), so the keys a link may carry are the same set under both spellings. ' +
        'Checked against a MESH\'s set the fault came out as *2 keys this compiler does not read: "source", ' +
        '"skin" … fix the spelling or remove it*, whose remedy deletes the key that makes it a link (#577) — ' +
        'which is why the branch point skipped the check rather than running the wrong one',
    );

    const geometryKey = parseFault({ ...wellFormed, uvs: [0, 0, 1, 1] });
    const nonsenseKey = parseFault({ ...wellFormed, uvz: [0, 0, 1, 1] });
    bad += reportCase(
      'RF64_a_geometry_key_reaches_the_builders_sentence_and_a_key_no_shape_has_reaches_the_typo_one',
      geometryKey === null && nonsenseKey !== null && nonsenseKey.includes('"uvz"'),
      `\`uvs\` on a link ${geometryKey === null ? 'passes the key check, so the refusal is the builder\'s own' : `was refused HERE: ${geometryKey}`}; ` +
        `\`uvz\` ${nonsenseKey === null ? 'went through' : `is the typo refusal: ${nonsenseKey}`}`,
      'the geometry fields are declared ON the link shape so the refusal can name the construct — the same move ' +
        '`RigPathAttachment.lengths` makes. Left out of the shape they come back as *keys this compiler does not ' +
        'read … fix the spelling or remove it*, and the fault is not a typo: the parser reads none of them on a ' +
        'link, which is a sentence about linked meshes and not about spelling',
    );

    const twoSkinRig = (linkFields: Record<string, unknown>): Options => {
      const probe = writeProbeRig({
        slots: [
          { name: 'block', bone: 'block', attachment: 'block' },
          { name: 'marker', bone: 'block', attachment: 'marker' },
        ],
        skins: {
          base: {
            block: {
              block: {
                type: 'mesh',
                image: 'block.png',
                uvs: [0, 0, 1, 0, 1, 1, 0, 1],
                triangles: [0, 1, 2, 0, 2, 3],
                weights: [
                  [{ bone: 'block', x: -6, y: 4, weight: 1 }],
                  [{ bone: 'block', x: 6, y: 4, weight: 1 }],
                  [{ bone: 'block', x: 6, y: -4, weight: 1 }],
                  [{ bone: 'block', x: -6, y: -4, weight: 1 }],
                ],
                hull: 4,
              },
            },
          },
          alt: { marker: { marker: { type: 'linkedmesh', image: 'marker.png', source: 'block', slot: 'block', ...linkFields } } },
        },
      });
      const motionPath = join(probe.dir, 'probe.motion.json');
      writeFileSync(motionPath, `${JSON.stringify(STATIC_MOTION, null, 2)}\n`);
      return { rigPath: probe.rigPath, motionPath, outDir: probe.outDir, imagesDir: probe.dir };
    };
    const defaulted = refusalOf(() => compile(twoSkinRig({})));
    const stated = refusalOf(() => compile(twoSkinRig({ skin: 'base' })));
    bad += reportCase(
      'RF65_an_omitted_skin_on_a_link_is_the_default_skin_and_not_the_skin_the_link_is_written_in',
      defaulted !== null &&
        defaulted.includes('no "skin" is stated, so the parser looks for the source "block" in the default skin') &&
        defaulted.includes('this rig declares no default skin') &&
        stated === null,
      defaulted === null
        ? 'a link in skin "alt" found its source in skin "base" with no `skin` key, which is not where the runtime looks'
        : `${defaulted}; the same link stating \`"skin": "base"\` ${stated === null ? 'compiles' : `was ALSO refused: ${stated}`}`,
      'the parser reads `!linkedMesh.skin ? skeletonData.defaultSkin : findSkin(...)` (`SkeletonJson.ts:429`), so ' +
        'an omitted `skin` means the DEFAULT skin and never the one the link is written in. This rig declares ' +
        'none, and since #801 rigc emits none either, so the miss lands on the SKIN — `defaultSkin` is null — and ' +
        'the sentence says no skin was stated rather than that one called "default" was. Until #801 an empty ' +
        'default was always emitted and the miss fell to the source sentence; PS183 keeps that branch, on a rig ' +
        'that states one. Both halves are read: the two differ by the one key',
    );

    const spellings = ['linkedmesh', 'mesh'].map((type) => {
      const probe = writeProbeRig({
        slots: [
          { name: 'block', bone: 'block', attachment: 'block' },
          { name: 'marker', bone: 'block', attachment: 'marker' },
        ],
        skins: {
          default: {
            block: { block: { type: 'mesh', image: 'block.png', uvs: [0, 0, 1, 0, 1, 1, 0, 1], triangles: [0, 1, 2, 0, 2, 3], vertices: [0, 0, 12, 0, 12, 8, 0, 8], hull: 4 } },
            marker: { marker: { type, image: 'marker.png', source: 'block', slot: 'block' } },
          },
        },
      });
      const motionPath = join(probe.dir, 'probe.motion.json');
      writeFileSync(motionPath, `${JSON.stringify(STATIC_MOTION, null, 2)}\n`);
      try {
        return compile({ rigPath: probe.rigPath, motionPath, outDir: probe.outDir, imagesDir: probe.dir }).skeletonText;
      } catch (err) {
        return `REFUSED: ${(err as Error).message}`;
      }
    });
    bad += reportCase(
      'RF66_both_spellings_of_one_link_compile_to_the_same_bytes',
      spellings[0] === spellings[1] && !spellings[0].startsWith('REFUSED:'),
      spellings[0].startsWith('REFUSED:') || spellings[1].startsWith('REFUSED:')
        ? `linkedmesh: ${spellings[0].slice(0, 120)}; mesh+source: ${spellings[1].slice(0, 120)}`
        : `${spellings[0].length} B out of both, ${spellings[0] === spellings[1] ? 'byte for byte identical' : 'and they DIFFER'}`,
      'this suite\'s positive control for the construct, and it is the claim the whole design rests on: the two ' +
        'spellings are one thing, so they take one builder and emit one file. Two builders that agreed today ' +
        'would be two builders to keep agreeing, and the format has no third spelling to catch the drift',
    );
  }

  // --- RF67–RF70: a member list is a per-skin SET (issue #725) --------------
  //
  // The rig spec used to refuse a bone or a constraint named by two skins — *"a
  // bone belongs to one skin"* — and the comment above that refusal said it was
  // not the parser's rule. It was not the format's either: two mutually
  // exclusive variants of one body region both listing the bone they switch on
  // is a shape a production rig has, and `Skeleton.updateCache` answers it, so
  // rigc was refusing a file every runtime loads and poses (the activation
  // itself is measured in the path-and-slider suite, off `bone.active`).
  //
  // 🔒 These four are here to say what the removal did NOT take with it. Three
  // of the refusals on a skin's lists are derivable from the file — a name the
  // rig does not declare, a name declared under another constraint kind, and
  // both halves of the `skin: true` switch — and every one of them is now
  // reached on a rig whose FIRST fault used to be the retired sentence, which
  // is the only arrangement that can tell a rule that was removed from a rule
  // that was removed along with its neighbours.
  {
    const sharedRoot = mkdtempSync(join(harnessTemp(), 'rigc-sharedskin-'));
    const TRACK = { type: 'path', vertexCount: 6, vertices: [0, 0, 10, 10, 20, 10, 30, 0, 40, -10, 50, -10] };
    /**
     * A rig with no art at all — a path attachment is geometry — carrying one
     * skin-owned bone and one skin-owned constraint for two skins to name.
     */
    const sharedRig = (skins: Record<string, unknown>, edit?: (rig: Record<string, unknown>) => void): Record<string, unknown> => {
      const rig: Record<string, unknown> = {
        spec: 'rigc-rig/1',
        name: 'sharedskin',
        skeleton: { width: 64, height: 64 },
        bones: [
          { name: 'root' },
          { name: 'hinge', parent: 'root', x: 10 },
          { name: 'wing', parent: 'hinge', x: 20, length: 10, skin: true },
          { name: 'wing-target', parent: 'root', x: 20, y: 20 },
        ],
        slots: [{ name: 'track', bone: 'root', attachment: 'track' }],
        skins,
        constraints: [{ name: 'wing-ik', type: 'ik', bones: ['wing'], target: 'wing-target', mix: 1, skin: true }],
      };
      edit?.(rig);
      return rig;
    };
    const sharedMotion = { spec: 'rigc-motion/1', archetype: 'sharedskin', cut: 'sharedskin', easings: {}, animations: {} };
    let sharedLeaf = 0;
    /** Compile one of these rigs; the refusal, or the emitted skeleton. */
    const sharedBuild = (
      skins: Record<string, unknown>,
      edit?: (rig: Record<string, unknown>) => void,
    ): { text: string | null; refusal: string | null } => {
      const at = join(sharedRoot, `case${sharedLeaf++}`);
      mkdirSync(at, { recursive: true });
      writeFileSync(join(at, 'rig.json'), `${JSON.stringify(sharedRig(skins, edit), null, 2)}\n`);
      writeFileSync(join(at, 'motion.json'), `${JSON.stringify(sharedMotion, null, 2)}\n`);
      let text: string | null = null;
      const refused = refusalOf(() => {
        text = compile({ rigPath: join(at, 'rig.json'), motionPath: join(at, 'motion.json'), outDir: join(at, 'build') }).skeletonText;
      });
      return { text, refusal: refused };
    };
    /** The attachment table, plus whatever the caller's skins activate. */
    const withTrack = (extra: Record<string, unknown>): Record<string, unknown> => ({
      default: { attachments: { track: { track: TRACK } } },
      ...extra,
    });
    /** `skinName -> [bones, ik]` off an emitted skeleton, so a claim reads the file. */
    const emittedLists = (text: string | null): Record<string, string> => {
      if (text === null) return {};
      const skeleton = JSON.parse(text) as { skins: Array<{ name: string; bones?: string[]; ik?: string[] }> };
      return Object.fromEntries(skeleton.skins.map((s) => [s.name, `bones=[${(s.bones ?? []).join(', ')}] ik=[${(s.ik ?? []).join(', ')}]`]));
    };
    /**
     * The sentence this landing retired, in the two spellings it had. Written
     * out because what a removal has to be held to is the STRING nobody should
     * be able to make rigc print again.
     */
    const RETIRED = ['a bone belongs to one skin', 'a constraint belongs to one skin'];
    const printsRetired = (message: string | null): string[] =>
      message === null ? [] : RETIRED.filter((sentence) => message.includes(sentence));

    const bothBones = sharedBuild(
      withTrack({ variantA: { bones: ['wing'], ik: ['wing-ik'] }, variantB: { bones: ['wing'], ik: ['wing-ik'] } }),
    );
    const bothLists = emittedLists(bothBones.text);
    const boneProbes = [
      ...(bothBones.refusal === null ? [] : [`refused: ${bothBones.refusal}`]),
      ...printsRetired(bothBones.refusal).map((s) => `the refusal still prints ${JSON.stringify(s)}`),
      ...(bothLists.variantA === 'bones=[wing] ik=[wing-ik]' ? [] : [`skin "variantA" emitted ${bothLists.variantA ?? '(absent)'}`]),
      ...(bothLists.variantB === 'bones=[wing] ik=[wing-ik]' ? [] : [`skin "variantB" emitted ${bothLists.variantB ?? '(absent)'}`]),
    ];
    const boneHeld = boneProbes.length === 0;
    bad += reportCase(
      'RF67_two_skins_may_name_one_bone_and_the_emitted_file_carries_it_in_both',
      boneHeld,
      probeDetail(
        boneHeld,
        boneProbes,
        `the two skins emit ${JSON.stringify(bothLists.variantA)} and ${JSON.stringify(bothLists.variantB)}`,
        (count) => `${count} thing(s) the shared rig did not do:`,
      ),
      'the card\'s own reproduction. On the branch point this spec did not compile at all — `skin "variantB" ' +
        'activates bone "wing", which skin "variantA" already activates; a bone belongs to one skin` — so the ' +
        'emitted lists are read back rather than the exit code: a compiler that accepted the spec and emitted the ' +
        'bone under one skin would pass an exit-code check and ship the variant that loses its bone',
    );

    const sharedCon = sharedBuild(
      withTrack({ variantA: { bones: ['wing'], ik: ['wing-ik'] }, variantB: { bones: ['wing'], ik: ['wing-ik'] } }),
      (rig) => {
        // A second constraint of another KIND under the same name, listed by one
        // skin only: the namespace the skin lookup uses is (name, type), and a
        // rule rewritten over names alone would read this as a third sharing.
        (rig.constraints as Array<Record<string, unknown>>).push({
          name: 'wing-ik',
          type: 'transform',
          bones: ['hinge'],
          source: 'wing-target',
          properties: { rotate: { to: { rotate: {} } } },
          mixRotate: 1,
          skin: true,
        });
        (rig.skins as Record<string, Record<string, unknown>>).variantA.transform = ['wing-ik'];
      },
    );
    const conLists = (text: string | null): Record<string, string> => {
      if (text === null) return {};
      const skeleton = JSON.parse(text) as { skins: Array<{ name: string; ik?: string[]; transform?: string[] }> };
      return Object.fromEntries(
        skeleton.skins.map((s) => [s.name, `ik=[${(s.ik ?? []).join(', ')}] transform=[${(s.transform ?? []).join(', ')}]`]),
      );
    };
    const conEmitted = conLists(sharedCon.text);
    const conProbes = [
      ...(sharedCon.refusal === null ? [] : [`refused: ${sharedCon.refusal}`]),
      ...printsRetired(sharedCon.refusal).map((s) => `the refusal still prints ${JSON.stringify(s)}`),
      ...(conEmitted.variantA === 'ik=[wing-ik] transform=[wing-ik]' ? [] : [`skin "variantA" emitted ${conEmitted.variantA ?? '(absent)'}`]),
      ...(conEmitted.variantB === 'ik=[wing-ik] transform=[]' ? [] : [`skin "variantB" emitted ${conEmitted.variantB ?? '(absent)'}`]),
    ];
    const conHeld = conProbes.length === 0;
    bad += reportCase(
      'RF68_two_skins_may_name_one_constraint_and_the_kind_is_still_half_of_the_name',
      conHeld,
      probeDetail(
        conHeld,
        conProbes,
        `"wing-ik" is an ik constraint two skins activate and a transform constraint one of them does: ` +
          `variantA ${JSON.stringify(conEmitted.variantA)}, variantB ${JSON.stringify(conEmitted.variantB)}`,
        (count) => `${count} thing(s) the shared constraint did not do:`,
      ),
      'the constraint half of the same removal, with the (name, type) namespace of #692 held against it in the ' +
        'same rig: a `transform` "wing-ik" listed by ONE skin must not be read as a second sharing of the `ik` of ' +
        'that name, which is exactly what a set keyed on the bare name would do',
    );

    const undeclaredBone = sharedBuild(withTrack({ variantA: { bones: ['wing'], ik: ['wing-ik'] }, variantB: { bones: ['nosuch'] } }));
    const undeclaredCon = sharedBuild(
      withTrack({ variantA: { bones: ['wing'], ik: ['wing-ik'] }, variantB: { bones: ['wing'], ik: ['no-such-ik'] } }),
    );
    const wrongKind = sharedBuild(
      withTrack({ variantA: { bones: ['wing'], ik: ['wing-ik'] }, variantB: { bones: ['wing'], transform: ['wing-ik'] } }),
    );
    const missProbes = [
      ...(undeclaredBone.refusal?.includes('activates bone "nosuch", which this rig does not declare')
        ? []
        : [`a bone no rig declares: ${undeclaredBone.refusal ?? 'compiled clean'}`]),
      ...(undeclaredCon.refusal?.includes('activates ik constraint "no-such-ik", which this rig does not declare')
        ? []
        : [`a constraint no rig declares: ${undeclaredCon.refusal ?? 'compiled clean'}`]),
      ...(wrongKind.refusal?.includes('lists "wing-ik" under "transform", but the rig declares it as a "ik" constraint')
        ? []
        : [`a name declared under another kind: ${wrongKind.refusal ?? 'compiled clean'}`]),
      ...[undeclaredBone, undeclaredCon, wrongKind].flatMap((r) => printsRetired(r.refusal)).map((s) => `a refusal still prints ${JSON.stringify(s)}`),
    ];
    const missHeld = missProbes.length === 0;
    bad += reportCase(
      'RF69_a_name_the_rig_does_not_declare_is_still_refused_by_name_in_the_second_skin',
      missHeld,
      probeDetail(
        missHeld,
        missProbes,
        `three misses in the SECOND skin, each named: ${JSON.stringify(undeclaredBone.refusal?.split(': ').slice(1).join(': '))}; ` +
          `${JSON.stringify(undeclaredCon.refusal?.split(': ').slice(1).join(': '))}; ` +
          `${JSON.stringify(wrongKind.refusal?.split(': ').slice(1).join(': '))}`,
        (count) => `${count} miss(es) the second skin no longer catches:`,
      ),
      'what the format itself refuses, and the reason the removal is not "stop reading the second list": ' +
        '`SkeletonJson` throws `Couldn\'t find bone nosuch for skin variantB` in the consumer\'s process, where ' +
        'the message can name neither the rig spec nor the file. Two of the three are red-first — the branch ' +
        'point reached the retired sentence before either, because the skin naming them also names the shared ' +
        'bone — and the first is not: an undeclared name was checked before the sharing was, so it answered this ' +
        'way already. All three are in the SECOND skin, so a rule that dropped that list would go red here',
    );

    // ⭐ The unflagged bone is BEHIND the shared one in the second skin's list,
    // which is what makes this half red-first: on the branch point the list was
    // refused at "wing" and the flag on "hinge" was never read, so the message
    // moved rather than stayed.
    const unflagged = sharedBuild(
      withTrack({ variantA: { bones: ['wing'], ik: ['wing-ik'] }, variantB: { bones: ['wing', 'hinge'], ik: ['wing-ik'] } }),
    );
    const unlisted = sharedBuild(withTrack({ variantA: {}, variantB: {} }));
    const switchProbes = [
      ...(unflagged.refusal?.includes('skin "variantB" activates bone "hinge", but that bone does not declare `"skin": true`')
        ? []
        : [`an unflagged bone behind a shared one: ${unflagged.refusal ?? 'compiled clean'}`]),
      ...(unlisted.refusal?.includes('bone "wing" declares `"skin": true` but no skin activates it')
        ? []
        : [`a flagged bone in neither list: ${unlisted.refusal ?? 'compiled clean'}`]),
      ...[unflagged, unlisted].flatMap((r) => printsRetired(r.refusal)).map((s) => `a refusal still prints ${JSON.stringify(s)}`),
    ];
    const switchHeld = switchProbes.length === 0;
    bad += reportCase(
      'RF70_both_halves_of_the_skin_true_switch_still_fire_on_a_shared_member',
      switchHeld,
      probeDetail(
        switchHeld,
        switchProbes,
        `unflagged, behind the shared name in the second skin's list: ${JSON.stringify(unflagged.refusal?.split(': ').slice(1).join(': '))}; ` +
          `flagged and listed by neither skin: ${JSON.stringify(unlisted.refusal?.split(': ').slice(1).join(': '))}`,
        (count) => `${count} half/halves of the switch that stopped firing:`,
      ),
      'the pairing is the half of a member list the Spine parser never checks, so it is the half that would go ' +
        'silent unnoticed. The first plant is red-first and the second is not, deliberately: the branch point read ' +
        '"variantB": ["wing", "hinge"] as far as "wing" and refused the SHARING, so the flag on "hinge" was never ' +
        'reached and the sentence an author got was about the wrong bone. The second needs no sharing at all and ' +
        'passed before this landing too — it is what says the removal did not also stop counting a shared bone as ' +
        'activated, which is the one way a set could have been wired wrong',
    );
  }

  // --- RF71–RF76: a numbered image series on one attachment (issue #729) ----
  //
  // The rig spec could not say a `sequence` on the branch point, so every case
  // here but RF76 is red-first by construction there: the key was refused as one
  // this compiler does not read, and the motion spec had no family to key it.
  // Each probe is the series probe with one thing changed, so the refusal can
  // only be about that thing — RF73 is the probe unchanged, gating green.
  {
    const refused = (probe: { dirs: ProbeDirs; motionPath: string }): string | null => buildSeriesProbe(probe).message;

    const short = refused(writeSeriesProbe({ sequence: { count: SERIES_COUNT + 1, start: 1, digits: 4 } }));
    const whole = refused(writeSeriesProbe());
    const missingFrame = `sequence frame ${SERIES_COUNT} of ${SERIES_COUNT + 1} (number ${SERIES_COUNT + 1}) is the region "${seriesFrame(SERIES_COUNT)}"`;
    bad += reportCase(
      'RF71_A_SEQUENCE_FRAME_THE_ART_DOES_NOT_HAVE_IS_REFUSED_WITH_ITS_NUMBER_AND_THE_REGION_LOOKED_FOR',
      short !== null && short.includes(missingFrame) && short.includes('the compiler draws no frame in place of another') && whole === null,
      short === null
        ? `a ${SERIES_COUNT + 1}-frame series over ${SERIES_COUNT} frames compiled — the missing one was invented or dropped`
        : `${short}; the same series at count ${SERIES_COUNT} ${whole === null ? 'compiles' : `was ALSO refused: ${whole}`}`,
      'a missing frame is the one fault the compiler can only report, never repair: any frame put in its place is a ' +
        'frame the spec did not name. The loader\'s own miss is `Region not found in atlas: <name> (attachment: ' +
        '<name>)`, which says neither that the region was a frame nor of which series — so the refusal carries the ' +
        'frame number, the count and the region it looked for, and the other half is the positive control',
    );

    const kinds = [
      {
        what: 'a sequence on a boundingbox',
        message: refused(writeSeriesProbe({ type: 'boundingbox', vertexCount: 3, vertices: [0, 0, 8, 0, 0, 8], path: undefined }, null)),
        wants: 'only the 3 kinds that draw a region carry one — region, mesh, linkedmesh',
      },
      { what: 'no count', message: refused(writeSeriesProbe({ sequence: { start: 1, digits: 4 } }, null)), wants: 'states no "count"' },
      {
        what: 'a setup past the end',
        message: refused(writeSeriesProbe({ sequence: { count: SERIES_COUNT, setup: SERIES_COUNT, digits: 4 } }, null)),
        wants: `"sequence".setup is ${SERIES_COUNT}, and a ${SERIES_COUNT}-frame series has frames 0 to ${SERIES_COUNT - 1}`,
      },
      {
        what: 'the runtime\'s field name',
        message: refused(writeSeriesProbe({ sequence: { count: SERIES_COUNT, digits: 4, setupIndex: 1 } }, null)),
        wants: '"setupIndex" (did you mean "setup"?)',
      },
      {
        what: 'an image beside it',
        message: refused(writeSeriesProbe({ image: `${seriesFrame(0)}.png` }, null)),
        wants: 'states "image" beside "sequence"',
      },
      {
        what: 'a fractional start',
        message: refused(writeSeriesProbe({ sequence: { count: SERIES_COUNT, start: 1.5, digits: 4 } }, null)),
        wants: '"sequence".start is 1.5; it is a whole number',
      },
    ];
    const kindProbes = kinds.filter(({ message, wants }) => message === null || !message.includes(wants));
    bad += reportCase(
      'RF72_A_SEQUENCE_THE_PARSER_WOULD_READ_AS_ANOTHER_SERIES_IS_REFUSED_BY_NAME',
      kindProbes.length === 0,
      probeDetail(
        kindProbes.length === 0,
        kindProbes.map(({ what, message, wants }) => `${what} does not say ${JSON.stringify(wants)}: ${message ?? 'it compiled'}`),
        kinds.map(({ what, message }) => `${what}: ${message}`).join('\n          '),
        (count) => `${count} shape(s) not refused as themselves:`,
      ),
      'six files the parser loads without a word, each into a series other than the one written — measured: a ' +
        'block with no count holds no region, `setup: 7` on four frames showed frame 4, and on a boundingbox the ' +
        'key is never read. `setupIndex` is the runtime\'s field and not the file\'s (`getValue(map, "setup", 0)`), ' +
        'so it is the likeliest misspelling and is named as one',
    );

    const green = buildSeriesProbe(writeSeriesProbe({}, [{ t: 0, mode: 'loop', delay: 0.1 }, { t: 0.5, mode: 'pingpong', index: 1, delay: 0.1 }]));
    const skin = green.built === null ? null : (JSON.parse(green.built.skeletonText) as { skins: Array<{ attachments: Record<string, Record<string, unknown>> }> }).skins[0].attachments.glint.glint;
    const keyed = green.built === null ? null : (JSON.parse(green.built.skeletonText) as { animations: Record<string, { attachments?: unknown }> }).animations.spark.attachments;
    // As stated, less what the 4.3 parser reads the same way without it (issue
    // #716): the block's `start: 1`, the first key's `time: 0`, and the second
    // key's `delay`, which is the first key's — the parser's `lastDelay`.
    const wantSkin = { width: 16, height: 16, path: 'glint_', sequence: { count: SERIES_COUNT, digits: 4 } };
    const wantKeys = { default: { glint: { glint: { sequence: [{ mode: 'loop', delay: 0.1 }, { time: 0.5, mode: 'pingpong', index: 1 }] } } } };
    const seqPassed = green.report?.passed.includes('A46_SEQUENCE_ATTACHMENTS_SHOW_THE_FRAME_THE_FILE_STATES') ?? false;
    const samples = Number(green.report?.stats.sequenceSamples ?? 0);
    bad += reportCase(
      'RF73_A_SERIES_AND_ITS_TRACK_ARE_EMITTED_AS_STATED_AND_THE_GATE_POSES_THEM',
      JSON.stringify(skin) === JSON.stringify(wantSkin) &&
        JSON.stringify(keyed) === JSON.stringify(wantKeys) &&
        seqPassed &&
        samples > 0 &&
        (green.report?.failures.length ?? 1) === 0,
      green.message !== null
        ? `refused: ${green.message}`
        : `skin entry ${JSON.stringify(skin)}; attachments timelines ${JSON.stringify(keyed)}; A46 ${seqPassed ? 'PASSED' : 'did not pass'} ` +
          `over ${samples} posed sample(s), ${green.report?.failures.length} failure(s) in the report`,
      'the positive control for the construct, and the emitted shape is the whole of what an emitter can get ' +
        'wrong here without a throw: the size is the frames\' own (all four measure the same), no `setup` or ' +
        '`index` is written where the spec stated none, and the second key\'s `index` is. The sample count is ' +
        'read so that a gate which posed nothing cannot pass for one that posed the series',
    );

    // The delay, measured through the runtime rather than read back: one key at
    // t0, and the frame at t0 + 2.5 delays is the one the arithmetic gives.
    const t0 = 0.2;
    const at = (delay: number): { frame: number; shown: string | null } => {
      const built = buildSeriesProbe(writeSeriesProbe({}, [{ t: t0, mode: 'loop', delay }])).built;
      const time = t0 + 2.5 * 0.1;
      return {
        frame: Math.floor((time - t0) / delay + 0.00001) % SERIES_COUNT,
        shown: built === null ? null : shownRegion(built.skeletonText, built.atlasText, 'spark', 'glint', time),
      };
    };
    const slow = at(0.1);
    const fast = at(0.05);
    bad += reportCase(
      'RF74_A_KEYS_DELAY_IS_THE_TIME_EACH_FRAME_SHOWS_FOR_MEASURED_THROUGH_THE_RUNTIME',
      slow.shown === seriesFrame(slow.frame) && fast.shown === seriesFrame(fast.frame) && slow.frame !== fast.frame,
      `a "loop" key at t=${t0}, posed at t=${t0 + 0.25}: at delay 0.1 the runtime shows ${JSON.stringify(slow.shown)} ` +
        `(frame ${slow.frame} wanted), at delay 0.05 ${JSON.stringify(fast.shown)} (frame ${fast.frame} wanted)`,
      'the delay is the one field whose effect is only visible in time, and a timeline that kept its keys and lost ' +
        'its rate would read back identical to the file. The two delays are chosen to land on different frames at ' +
        'one time, so an emitter that wrote either rate for both is red on one of them',
    );

    const dead = [
      {
        what: 'an attachment with no series',
        message: refused(writeSeriesProbe({ sequence: undefined, path: undefined, image: `${seriesFrame(0)}.png` })),
        wants: 'carries no "sequence" block, so there is no series to step',
      },
      {
        what: 'an index past the end',
        message: refused(writeSeriesProbe({}, [{ t: 0, mode: 'hold', index: SERIES_COUNT }])),
        wants: `index ${SERIES_COUNT} is past the end of a ${SERIES_COUNT}-frame series`,
      },
    ];
    const deadProbes = dead.filter(({ message, wants }) => message === null || !message.includes(wants));
    bad += reportCase(
      'RF75_A_SEQUENCE_TRACK_THE_RUNTIME_WOULD_PLAY_AS_ONE_FRAME_IS_REFUSED_WITH_THE_ATTACHMENT_NAMED',
      deadProbes.length === 0,
      probeDetail(
        deadProbes.length === 0,
        deadProbes.map(({ what, message, wants }) => `${what} does not say ${JSON.stringify(wants)}: ${message ?? 'it compiled'}`),
        dead.map(({ what, message }) => `${what}: ${message}`).join('\n          '),
        (count) => `${count} track(s) not refused as themselves:`,
      ),
      'both need the RIG, which is why they are compile refusals rather than parse ones: the parser gives every ' +
        'region a one-region series (`readSequence(null)`), so a loop keyed on a plain region loads and shows that ' +
        'region at every time (measured), and `Sequence.resolveIndex` clamps an index at the count to the last ' +
        'frame, so the key starts on a frame it does not name',
    );

    const plain = writeProbeRig();
    const plainReport = gateProbe(plain, STATIC_MOTION);
    const plainSkip = plainReport.skipped.find((entry) => entry.assertion === 'A46_SEQUENCE_ATTACHMENTS_SHOW_THE_FRAME_THE_FILE_STATES');
    const plainText = compile({ rigPath: plain.rigPath, motionPath: join(plain.dir, 'probe.motion.json'), outDir: plain.outDir, imagesDir: plain.dir }).skeletonText;
    bad += reportCase(
      'RF76_A_RIG_WITH_NO_SERIES_EMITS_NO_SEQUENCE_AND_THE_GATE_SKIPS_BY_NAME',
      plainSkip?.reason === SKIP_NO_SEQUENCE &&
        !plainReport.passed.includes('A46_SEQUENCE_ATTACHMENTS_SHOW_THE_FRAME_THE_FILE_STATES') &&
        !plainText.includes('"sequence"'),
      `${plainSkip ? `skipped: ${plainSkip.reason}` : 'A46 reported no skip on a rig with no series'}; the emitted ` +
        `skeleton (${plainText.length} B) ${plainText.includes('"sequence"') ? 'CARRIES' : 'carries no'} "sequence" key`,
      'almost every rig is this one, so the two halves are what keep the feature from costing it anything: the ' +
        'emitter writes the key only where a spec states a series (the gallery builds are the same claim measured ' +
        'byte for byte against the branch point), and a gate that passed here would print a green line about a ' +
        'series it never saw, on every build in the repository',
    );
  }

  // --- invariants.consumerDrivenMix, read and refused by name (issue #784) --
  //
  // The second field in `invariants` that turns a check off, so its shape is
  // held to `deformMayFold`'s standard: every way an entry can exempt nothing
  // while reading like it worked is a refusal naming the entry.
  {
    const DRIVEN_BONES = [
      { name: 'root' },
      { name: 'block', parent: 'root', x: 0, y: 0, length: 12 },
      { name: 'upper', parent: 'root', x: 0, y: 0, length: 20 },
      { name: 'goal', parent: 'root', x: 10, y: 30 },
    ];
    const reach = { name: 'reach', type: 'ik', bones: ['upper'], target: 'goal', mix: 0 };
    const aim = { name: 'reach', type: 'transform', bones: ['block'], source: 'goal', properties: { rotate: { to: { rotate: {} } } }, mixRotate: 0 };
    const drivenRig = (constraints: unknown[], entries: unknown): ProbeDirs =>
      writeProbeRig({ bones: DRIVEN_BONES, constraints, invariants: { consumerDrivenMix: entries } });
    const compiledWith = (dirs: ProbeDirs): { rig: CompileResult['rig'] | null; message: string | null } => {
      const motionPath = join(dirs.dir, 'probe.motion.json');
      writeFileSync(motionPath, `${JSON.stringify(STATIC_MOTION, null, 2)}\n`);
      try {
        return { rig: compile({ rigPath: dirs.rigPath, motionPath, outDir: dirs.outDir, imagesDir: dirs.dir }).rig, message: null };
      } catch (err) {
        return { rig: null, message: err instanceof CompileError ? err.message : `NOT a CompileError: ${(err as Error).message}` };
      }
    };

    const both = compiledWith(
      drivenRig([reach, aim], [
        { constraint: 'reach', type: 'ik', why: 'turned on from code' },
        { constraint: 'reach', type: 'transform', why: 'turned on from code' },
      ]),
    );
    const carried = both.rig?.consumerDrivenMix ?? [];
    const parsed =
      carried.length === 2 &&
      carried[0].type === 'ik' &&
      carried[1].type === 'transform' &&
      carried.every((entry) => entry.constraint === 'reach' && entry.why === 'turned on from code');
    bad += reportCase(
      'RF77_A_CONSUMER_DRIVEN_DECLARATION_PARSES_AND_REACHES_THE_GATE_ONE_ENTRY_PER_KIND',
      parsed,
      both.message ?? `an ik and a transform both called "reach", each declared: the rig info carries ${JSON.stringify(carried)}`,
      'the entry names the constraint AND its type because a constraint resolves by name and type (#692) — an ik and ' +
        'a transform may share a name, and a declaration keyed by name alone would exempt both or guess which',
    );

    const refusals: Array<{ what: string; message: string | null; wants: string[] }> = [
      {
        what: 'a name no constraint has',
        message: compiledWith(drivenRig([reach], [{ constraint: 'raech', type: 'ik', why: 'x' }])).message,
        wants: ['invariants.consumerDrivenMix names ik constraint "raech"', 'does not declare', 'exempts nothing'],
      },
      {
        what: 'a name declared under the other kind',
        message: compiledWith(drivenRig([reach], [{ constraint: 'reach', type: 'transform', why: 'x' }])).message,
        wants: ['names transform constraint "reach"', '"reach" is declared as an ik constraint', 'by name AND type'],
      },
      {
        what: 'the same entry twice',
        message: compiledWith(
          drivenRig([reach], [{ constraint: 'reach', type: 'ik', why: 'x' }, { constraint: 'reach', type: 'ik', why: 'x' }]),
        ).message,
        wants: ['names ik constraint "reach" twice'],
      },
      {
        what: 'a blank why',
        message: compiledWith(drivenRig([reach], [{ constraint: 'reach', type: 'ik', why: '  ' }])).message,
        wants: ['entry for ik constraint "reach" needs a "why"', 'A47_IK_CONSTRAINT_NOT_MUTED_THROUGHOUT'],
      },
      {
        what: 'a key nothing reads',
        message: compiledWith(drivenRig([reach], [{ constraint: 'reach', type: 'ik', why: 'x', mix: 1 }])).message,
        wants: ['invariants.consumerDrivenMix[0]', '"mix"'],
      },
    ];
    const missed = refusals.filter(({ message, wants }) => message === null || !wants.every((w) => message.includes(w)));
    bad += reportCase(
      'RF78_A_CONSUMER_DRIVEN_ENTRY_THAT_RESOLVES_TO_NOTHING_IS_REFUSED_BY_NAME',
      missed.length === 0,
      probeDetail(
        missed.length === 0,
        missed.map(({ what, message, wants }) => `${what} does not say ${JSON.stringify(wants)}: ${message ?? 'it compiled'}`),
        refusals.map(({ what, message }) => `${what}: ${message}`).join('\n          '),
        (count) => `${count} entry shape(s) not refused as themselves:`,
      ),
      'a typo in a constraint name would exempt nothing and gate everything, which reads exactly like the exemption ' +
        'working; and an exemption with no reason is unreviewable the next time somebody reads the rig',
    );

    // Per kind, and the argument is the same for all three: each has its own
    // muted-at-rest rule (A23 physics, A36 path, A37 slider), none of them reads
    // this declaration, so an entry naming one would switch nothing off. The
    // physics rig is the tree's own, so the constraint exists and the refusal is
    // about the kind rather than a missing name.
    const kinds = ['physics', 'path', 'slider'].map((type) => ({
      type,
      message: compiledWith(
        writeProbeRig({ ...PHYSICS_TIMELINE_RIG, invariants: { consumerDrivenMix: [{ constraint: 'jiggle', type, why: 'x' }] } }),
      ).message,
    }));
    const kindMissed = kinds.filter(
      ({ type, message }) =>
        message === null ||
        !message.includes(`has type "${type}"`) ||
        !message.includes('only "ik" and "transform" read this declaration') ||
        !message.includes('exempt nothing'),
    );
    const physicsNamed = kinds[0].message?.includes('the rig declares "jiggle" as a physics constraint') === true;
    bad += reportCase(
      'RF79_A_CONSUMER_DRIVEN_ENTRY_ON_A_PHYSICS_PATH_OR_SLIDER_CONSTRAINT_IS_REFUSED_AS_EXEMPTING_NOTHING',
      kindMissed.length === 0 && physicsNamed,
      probeDetail(
        kindMissed.length === 0 && physicsNamed,
        [
          ...kindMissed.map(({ type, message }) => `type "${type}": ${message ?? 'it compiled'}`),
          ...(physicsNamed ? [] : ['the physics refusal does not say what the rig declares "jiggle" as']),
        ],
        kinds.map(({ type, message }) => `${type}: ${message}`).join('\n          '),
        (count) => `${count} kind(s) not refused:`,
      ),
      'each of the three has a mix and its own muted-at-rest rule, so "has no mix" is not the argument — the argument ' +
        'is that A23, A36 and A37 read no declaration, and an entry the gate never reads is a key nothing reads (#545)',
    );
  }

  // --- RF80–RF83: a series whose frames differ in size, under --atlas-in (issue #795)
  //
  // The runtime draws every frame into the attachment's one size
  // (`RegionAttachment.computeUVs` scales each region by `width /
  // region.originalWidth`), so a stated size is the quad and no frame is
  // compared with it. RF80 and RF83 are red on the branch point, which refused
  // the stated size as "a packed frame's rectangle is fixed"; RF81 and RF82 are
  // the two halves of the omitted-size rule this landing keeps.
  {
    const sizes = SERIES_PACK_SIZES;
    const stated = sizes[0];
    const seq = { count: sizes.length, start: 1, digits: 4 };
    const packed = (attachment: Record<string, unknown>, frameSizes: readonly number[]): ReturnType<typeof buildSeriesProbe> => {
      const probe = writeSeriesProbe({ sequence: seq, ...attachment }, [{ t: 0, mode: 'loop', delay: 0.1 }], frameSizes.length);
      return buildSeriesProbe(probe, writeSeriesPack(probe.dirs.dir, frameSizes));
    };
    type SkinEntry = { width?: number; height?: number };
    const entryOf = (result: ReturnType<typeof buildSeriesProbe>): SkinEntry | null =>
      result.built === null
        ? null
        : (JSON.parse(result.built.skeletonText) as { skins: Array<{ attachments: Record<string, Record<string, SkinEntry>> }> }).skins[0].attachments.glint.glint;
    const gatedGreen = (result: ReturnType<typeof buildSeriesProbe>): string[] => [
      ...(result.message === null ? [] : [`refused: ${result.message}`]),
      ...(result.report === null || result.report.failures.length === 0
        ? []
        : [`the gate failed: ${result.report.failures.map((f) => `${f.assertion}: ${f.detail}`).join('; ')}`]),
      ...(result.report === null || result.report.passed.includes('A46_SEQUENCE_ATTACHMENTS_SHOW_THE_FRAME_THE_FILE_STATES')
        ? []
        : ['A46 did not pass']),
      ...(result.report === null || Number(result.report.stats.sequenceSamples ?? 0) > 0 ? [] : ['A46 posed no sample']),
    ];
    const sizeProbes = (entry: SkinEntry | null, want: number): string[] =>
      entry === null
        ? []
        : (['width', 'height'] as const).flatMap((field) =>
            entry[field] === want ? [] : [`the emitted ${field} is ${String(entry[field])}, and ${want} was wanted`],
          );

    // RF80 — the stated size is emitted, and the runtime draws every frame into it from its own region.
    const region = packed({ width: stated, height: stated }, sizes);
    const runtimeProbes: string[] = [];
    let quads = '';
    if (region.built !== null) {
      const data = new SkeletonJson(new AtlasAttachmentLoader(new TextureAtlas(region.built.atlasText))).readSkeletonData(region.built.skeletonText);
      const shown = new Skeleton(data).findSlot('glint')?.appliedPose.attachment;
      if (!(shown instanceof RegionAttachment)) {
        runtimeProbes.push('the runtime loaded no region attachment on "glint"');
      } else {
        const uvSets = new Set<string>();
        shown.sequence.regions.forEach((loaded, i) => {
          const atlasRegion = loaded as TextureAtlasRegion | null;
          const offsets = shown.sequence.offsets?.[i] ?? [];
          const xs = offsets.filter((_, k) => k % 2 === 0);
          const ys = offsets.filter((_, k) => k % 2 === 1);
          const extent = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
          uvSets.add(Array.from(shown.sequence.uvs?.[i] ?? []).join(','));
          if (atlasRegion?.name !== seriesFrame(i)) runtimeProbes.push(`frame ${i} resolved to ${String(atlasRegion?.name)}, not ${seriesFrame(i)}`);
          if (atlasRegion?.originalWidth !== sizes[i]) runtimeProbes.push(`frame ${i}'s region is ${String(atlasRegion?.originalWidth)} wide, not the pack's ${sizes[i]}`);
          if (JSON.stringify(extent) !== JSON.stringify([-stated / 2, stated / 2, -stated / 2, stated / 2])) {
            runtimeProbes.push(`frame ${i}'s quad spans ${extent.join(', ')}, not the attachment's ${stated}x${stated} about its origin`);
          }
        });
        if (uvSets.size !== sizes.length) runtimeProbes.push(`${uvSets.size} distinct UV set(s) over ${sizes.length} frames — some frame samples another's region`);
        quads = `every frame's quad is ±${stated / 2} and its UVs its own region's (${uvSets.size} distinct)`;
      }
    }
    const regionProbes = [...gatedGreen(region), ...sizeProbes(entryOf(region), stated), ...runtimeProbes];
    bad += reportCase(
      'RF80_A_SERIES_OF_UNEQUAL_FRAMES_AT_A_STATED_SIZE_BUILDS_UNDER_ATLAS_IN_AND_THE_RUNTIME_DRAWS_EVERY_FRAME_INTO_IT',
      regionProbes.length === 0,
      probeDetail(
        regionProbes.length === 0,
        regionProbes,
        `frames of ${sizes.join(', ')} under a stated ${stated}x${stated}: emitted at ${stated}x${stated}, gated green with ` +
          `A46 over ${String(region.report?.stats.sequenceSamples)} sample(s), and ${quads}`,
      ),
      'the size a spec states is the quad, and the frames are what is drawn into it — the editor writes the setup ' +
        'frame\'s size for a series that mixes image sizes, and refusing that refused its own exports. The runtime ' +
        'half is read through spine-core rather than assumed, so a quad that did change per frame would say so here',
    );

    // RF81 — the same frames with no size stated are still refused: they state several numbers.
    const omitted = packed({}, sizes);
    const wantOmitted = `measure ${sizes.join(', ')} in width`;
    const omittedHeld = omitted.message !== null && omitted.message.includes(wantOmitted) && omitted.message.includes('State "width" — the frames do not agree on one');
    bad += reportCase(
      'RF81_A_SERIES_OF_UNEQUAL_FRAMES_WITH_NO_SIZE_STATED_IS_STILL_REFUSED_BY_ITS_SIZES',
      omittedHeld,
      omitted.message === null ? `it compiled, at ${JSON.stringify(entryOf(omitted))} — a size the spec never stated` : omitted.message,
      'frames of different sizes state several numbers and the spec states none, so picking one would be the ' +
        'compiler choosing a value. This is the half of the old rule that was right, kept by name',
    );

    // RF82 — equal frames with no size stated still derive it.
    const equalSizes = sizes.map(() => stated);
    const equal = packed({}, equalSizes);
    const equalProbes = [...gatedGreen(equal), ...sizeProbes(entryOf(equal), stated)];
    bad += reportCase(
      'RF82_A_SERIES_OF_EQUAL_FRAMES_WITH_NO_SIZE_STATED_TAKES_THE_ONE_SIZE_THEY_STATE',
      equalProbes.length === 0,
      probeDetail(equalProbes.length === 0, equalProbes, `${equalSizes.length} frames of ${stated} emit ${JSON.stringify(entryOf(equal))}, gated green`),
      'the positive control for the omitted-size rule: when every frame measures the same that one number is the ' +
        'frames\' own statement, so the compiler reads it rather than choosing it',
    );

    // RF83 — the mesh route takes the same rule: its size comes from the same function.
    const half = stated / 2;
    const mesh = packed(
      {
        type: 'mesh',
        width: stated,
        height: stated,
        uvs: [0, 0, 1, 0, 1, 1, 0, 1],
        triangles: [0, 1, 2, 0, 2, 3],
        vertices: [-half, half, half, half, half, -half, -half, -half],
      },
      sizes,
    );
    const meshProbes = [...gatedGreen(mesh), ...sizeProbes(entryOf(mesh), stated)];
    bad += reportCase(
      'RF83_A_MESH_SERIES_OF_UNEQUAL_FRAMES_AT_A_STATED_SIZE_BUILDS_UNDER_ATLAS_IN',
      meshProbes.length === 0,
      probeDetail(meshProbes.length === 0, meshProbes, `a mesh over frames of ${sizes.join(', ')} emits ${JSON.stringify(entryOf(mesh))}, gated green`),
      'a mesh maps each frame by its uvs (`MeshAttachment.computeUVs`), so its stated size is the image size it ' +
        'declares, not a claim about any frame — the branch point refused it through the same comparison',
    );
  }

  return bad;
}

/** The region the runtime shows on `slot` at `time` of `animation`, stepping the file through spine-core. */
function shownRegion(skeletonText: string, atlasText: string, animation: string, slot: string, time: number): string | null {
  const data = new SkeletonJson(new AtlasAttachmentLoader(new TextureAtlas(atlasText))).readSkeletonData(skeletonText);
  const skeleton = new Skeleton(data);
  const state = new AnimationState(new AnimationStateData(data));
  state.setAnimation(0, animation, false);
  skeleton.setupPose();
  skeleton.update(0);
  skeleton.updateWorldTransform(Physics.reset);
  state.update(time);
  state.apply(skeleton);
  const pose = skeleton.findSlot(slot)?.appliedPose;
  const shown = pose?.attachment;
  if (!pose || !(shown instanceof RegionAttachment || shown instanceof MeshAttachment)) return null;
  return (shown.sequence.regions[shown.sequence.resolveIndex(pose)] as TextureAtlasRegion | null)?.name ?? null;
}

/**
 * Each field of an exported interface with its declared type text, whitespace
 * collapsed — `interfaceFieldsIn`'s reading, carried one step further for the
 * type tables (issue #890). A type spanning lines is read to the `;` that closes
 * it at depth 0, so an inline object type such as `crop: { x: number; … }` comes
 * back whole; `inlineFieldTypes` reads that literal's own fields.
 */
function interfaceFieldTypesIn(source: string, name: string): Array<[string, string]> | null {
  const head = new RegExp(`export interface ${name}(?: extends (\\w+))? \\{`).exec(source);
  if (head === null) return null;
  let depth = 0;
  let end = -1;
  for (let i = head.index + head[0].length - 1; i < source.length; i++) {
    if (source[i] === '{') depth++;
    else if (source[i] === '}' && --depth === 0) {
      end = i;
      break;
    }
  }
  if (end === -1) return null;
  const body = source.slice(head.index + head[0].length, end);
  const base = head[1] === undefined ? [] : (interfaceFieldTypesIn(source, head[1]) ?? []);
  return [...base, ...inlineFieldTypes(body)];
}

/** The `name?: type;` fields of an object type's body, comments removed. */
function inlineFieldTypes(literalBody: string): Array<[string, string]> {
  const body = literalBody.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
  const out: Array<[string, string]> = [];
  let i = 0;
  while (i < body.length) {
    const field = /^\s*(\w+)\??\s*:\s*/.exec(body.slice(i));
    if (field === null) {
      i++;
      continue;
    }
    i += field[0].length;
    const start = i;
    let depth = 0;
    for (; i < body.length; i++) {
      const ch = body[i];
      if ('{([<'.includes(ch)) depth++;
      else if ('})]>'.includes(ch)) depth--;
      else if ((ch === ';' || ch === ',') && depth === 0) break;
    }
    out.push([field[1], body.slice(start, i).trim().replace(/\s+/g, ' ')]);
    i++;
  }
  return out;
}

/**
 * The checked type (`SPEC_VALUE_TYPES`' first twelve) a declared TypeScript type
 * spells, or `null` when it spells none of them — a union of literals, an
 * interface, a mixed union. `aliases` is `export type X = …;` text by name, so
 * `RigAttachmentName` (a `string`) and `EasingHandles` (four numbers) derive
 * through their declarations rather than through a list kept here.
 */
function checkedTypeOf(declared: string, aliases: ReadonlyMap<string, string>): string | null {
  let text = declared;
  for (let pass = 0; pass < 3; pass++) {
    text = text.replace(/\b[A-Z]\w*\b/g, (word) => {
      if (word === 'Array' || word === 'Record') return word;
      const rhs = aliases.get(word);
      return rhs !== undefined && checkedTypeOf(rhs, new Map()) !== null ? rhs : word;
    });
  }
  const number = /^(?:number|\[number(?:, number)*\]|number\[\]|Array<number>)$/;
  const t = text.trim();
  if (t === 'number' || t === 'string' || t === 'boolean') return t;
  if (/^(?:number \| null|null \| number)$/.test(t)) return 'number | null';
  if (/^(?:string \| null|null \| string)$/.test(t)) return 'string | null';
  if (t !== 'number' && number.test(t)) return 'number[]';
  if (/^(?:number\[\]|\[number(?:, number)*\]) \| null$/.test(t)) return 'number[] | null';
  if (t === 'string[]' || t === 'Array<string>') return 'string[]';
  if (/^(?:Array<\[number(?:, number)*\]>|number\[\]\[\])$/.test(t)) return 'number[][]';
  const map = /^Record<string, (.+)>$/.exec(t);
  if (map !== null) {
    const each = checkedTypeOf(map[1], new Map());
    if (each === 'number[]' || each === 'string[]' || each === 'string | null') return `map of ${each}`;
  }
  return null;
}

/** `export type X = …;` declarations of a module, by name. */
function typeAliasesIn(source: string): Map<string, string> {
  const aliases = new Map<string, string>();
  for (const m of source.matchAll(/export type (\w+) =\s*([^;]+);/g)) aliases.set(m[1], m[2].trim().replace(/\s+/g, ' '));
  return aliases;
}

export { RIG_MUTANTS, runRigSuite };
