interface RigMutant {
  name: string;
  origin: string;
  /** A substring the refusal must contain. Whole messages are too brittle. */
  expect: string;
  mutate: (rig: Record<string, unknown>) => void;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
export const RIG_MUTANTS: RigMutant[] = [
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
