import { weightRuns } from '../../support/mesh-geometry-probes.ts';
import { type DocRecord, docSkinTable, docRecord, docBindings, docSkin } from '../../support/document-skin-probes.ts';
import { docKeys } from '../../support/document-timeline-probes.ts';
import { editJson } from '../../support/artifact-edits.ts';
import { type Mutant } from '../../support/legacy-fixture-rows.ts';
import { stageOfAtlas } from './atlas-pages.ts';
import { docConstraint, docBoneTimelineList } from './document-twins.ts';
import { firstBlendedRun } from './mesh.ts';

/* eslint-disable @typescript-eslint/no-explicit-any */
const ARTICULATED_MUTANTS: Mutant[] = [
  {
    name: 'M24_base_plate_promoted_to_a_mesh',
    origin: 'a full-frame mesh is a full-frame canvas that can never dirty-skip',
    expect: 'A14_NO_FULL_FRAME_MESH',
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        // Already covered: A14 recognises the base plate structurally (its mesh
        // spans the stage), so "base is never a mesh" needed a MUTANT, not a new
        // assertion. The compiler refuses it too, which is why this has to be
        // forged in the artifact to be tested at all.
        const stage = (j as any).bones.findIndex((b: any) => b.name === 'stage');
        // The stage off the atlas (`stageOfAtlas`): since issue #907 the header carries the setup-pose bounding box.
        const box = stageOfAtlas(a.atlasText);
        const halfW = box.width / 2;
        const halfH = box.height / 2;
        (j as any).skins[0].attachments.stage['00_stage'] = {
          type: 'mesh',
          uvs: [0, 0, 1, 0, 1, 1, 0, 1],
          triangles: [0, 1, 2, 0, 2, 3],
          vertices: [
            1, stage, -halfW, halfH, 1,
            1, stage, halfW, halfH, 1,
            1, stage, halfW, -halfH, 1,
            1, stage, -halfW, -halfH, 1,
          ],
          hull: 4,
          width: box.width,
          height: box.height,
        };
      }),
    }),
    // The same mesh, in the document's spelling: bound by bone NAME, sized by the stage — read off the atlas, as
    // the mutant above reads it (issue #1025, cut 4c-1; issue #907).
    twin: {
      forge: (doc, call) => {
        const stage = stageOfAtlas(call.atlasText);
        const halfW = stage.width / 2;
        const halfH = stage.height / 2;
        const corner = (x: number, y: number): unknown[] => [{ bone: 'stage', x, y, weight: 1 }];
        docSkin(doc, 'default').attachments.stage['00_stage'] = {
          kind: 'mesh',
          uvs: [0, 0, 1, 0, 1, 1, 0, 1],
          triangles: [0, 1, 2, 0, 2, 3],
          vertices: { weighted: true, bindings: [corner(-halfW, halfH), corner(halfW, halfH), corner(halfW, -halfH), corner(-halfW, -halfH)] },
          hull: 4,
          edges: [],
          width: stage.width,
          height: stage.height,
        };
      },
    },
  },
  {
    name: 'M25_travel_key_carries_a_screen_space_y',
    origin: "a generator's `x: 30, y: 8` pairs, which is why its animation could not move to another cut",
    expect: 'A24_AXIS_SPACE_STROKE',
    twin: { forge: (doc) => void (docKeys(docBoneTimelineList(doc, 'advance_slow', 'plunger'), 'translate')[1].y = 8) },
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        // Loads clean, animates, and looks right on THIS cut. It is wrong only in
        // the sense that the direction is now half in the keys and half in the
        // axis bone, so the next cut inherits a lie.
        (j as any).animations.advance_slow.bones.plunger.translate[1].y = 8;
      }),
    }),
  },
  {
    name: 'M26_axis_bone_is_animated',
    origin: 'the axis angle is the one per-cut SETUP value; animating it swings the whole formation',
    expect: 'A24_AXIS_SPACE_STROKE',
    twin: { forge: (doc) => {
      const timelines = docBoneTimelineList(doc, 'idle', 'axis', true);
      timelines.splice(0, timelines.length, { name: 'rotate', keys: [{ time: 0, value: 3 }] });
    } },
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        (j as any).animations.idle.bones.axis = { rotate: [{ time: 0, value: 3 }] };
      }),
    }),
  },
  {
    name: 'M27_emitter_reparented_under_the_moving_part',
    origin: 'what the emitter released gets dragged left and right with every stroke',
    expect: 'A25_DETACHED_BONE_PARENTAGE',
    twin: { forge: (doc) => void ((doc.bones as Array<Record<string, unknown>>).find((b) => b.name === 'emitter')!.parent = 'plunger') },
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        (j as any).bones.find((b: any) => b.name === 'emitter').parent = 'plunger';
      }),
    }),
  },
  {
    name: 'M28_occluder_drawn_before_the_moving_part',
    origin: 'the entry point only reads as covered while the occluder is drawn in front of it',
    expect: 'A26_SLOT_DRAW_ORDER',
    // The document's slots are the file's draw order, slot for slot (`emitSlots` never re-sorts them).
    twin: { forge: (doc) => {
      const slots = doc.slots as Array<{ name: string }>;
      const collar = slots.findIndex((s) => s.name === 'collar');
      const plunger = slots.findIndex((s) => s.name === 'plunger');
      slots.splice(plunger, 0, slots.splice(collar, 1)[0]);
    } },
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        const slots = (j as any).slots;
        const collar = slots.findIndex((s: any) => s.name === 'collar');
        const plunger = slots.findIndex((s: any) => s.name === 'plunger');
        slots.splice(plunger, 0, slots.splice(collar, 1)[0]);
      }),
    }),
  },
  {
    // A27_REGION_NAME_MATCHES_PAGE_FILENAME's mutant until issue #1404 retired
    // the rule, and now the retirement's control: a region alone on a page
    // named for something else is accepted under the opt-in profile, so a rule
    // re-registered to refuse it goes red here by name. No reader joins a
    // region to its page's basename — spine-core and the player `rig-play`
    // names both take the region off the page record the atlas states it
    // under, and the player draws this case in both modes (rig-c/play #120,
    // the `named` rig).
    name: 'M29_region_name_diverges_from_its_page_filename_and_is_accepted',
    origin: 'issue #1404 — the join is attachment -> region -> page record, never the page file basename, in spine-core and in the player rig-play names',
    expect: null,
    mutate: (a) => ({
      // Renamed on BOTH sides, so the attachment still resolves and A08 stays
      // green: the attachment and the region agree, and the page is called
      // something else, which no reader looks at.
      atlasText: a.atlasText.replace('\n05_pool\n', '\n05_pool_typo\n'),
      skeletonText: editJson(a.skeletonText, (j) => {
        const atts = (j as any).skins[0].attachments.pool;
        atts['05_pool_typo'] = atts['05_pool'];
        delete atts['05_pool'];
      }),
    }),
    // No twin: a twin is the model side's copy of a break that fails a moved
    // assertion (VF03), and this edit now fails none.
  },
  {
    name: 'M30_ribbon_row_weights_diverge',
    origin: 'a strip changes length without changing width',
    expect: 'A28_RIBBON_ROWS_SHARE_WEIGHTS',
    twin: {
      forge: (doc) => {
        const blended = docBindings(docRecord(doc, 'trail', '03_trail')).find((vertex) => vertex.length > 1);
        if (blended === undefined) throw new Error('the document\'s ribbon binds no vertex to two bones');
        blended[0].weight = 0.5;
        blended[1].weight = 0.5;
      },
    },
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        // The first blended vertex is one side of row 1: [2, b0, x, y, w0, b1, x,
        // y, w1]. Re-splitting it 50/50 keeps the sum at 1, so A20 has nothing to
        // say and the strip quietly develops a taper that grows with its travel.
        const mesh = (j as any).skins[0].attachments.trail['03_trail'];
        const run = firstBlendedRun(mesh.vertices);
        mesh.vertices[run + 4] = 0.5;
        mesh.vertices[run + 8] = 0.5;
      }),
    }),
  },
  {
    name: 'M31_ribbon_entry_row_rides_the_chain',
    origin: 'a ribbon may move its tip, never its entry: that row is where the strip joins what it comes out of',
    expect: 'A21_MESH_RIM_PINNED',
    twin: { forge: (doc) => void (docBindings(docRecord(doc, 'trail', '03_trail'))[0][0].bone = 'trail_c') },
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        const mesh = (j as any).skins[0].attachments.trail['03_trail'];
        mesh.vertices[weightRuns(mesh.vertices)[0] + 1] = (j as any).bones.findIndex((b: any) => b.name === 'trail_c');
      }),
    }),
  },
  {
    name: 'M44_one_mesh_slot_past_the_declared_budget',
    origin:
      'the budget is the RIG\'s (`invariants.meshTriangles` / `meshSlots`), not the validator\'s — so this mutant is what keeps the reading of it honest after the numbers stopped being constants',
    expect: 'A13_MESH_BUDGET',
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        // A fourth mesh slot, small enough that A14 has nothing to say and
        // weighted correctly so A20 has nothing to say either. The only thing
        // wrong with it is that the rig budgeted three.
        const rim = (j as any).bones.findIndex((b: any) => b.name === 'rim');
        (j as any).skins[0].attachments.pool['05_pool'] = {
          type: 'mesh',
          uvs: [0, 0, 1, 0, 1, 1, 0, 1],
          triangles: [0, 1, 2, 0, 2, 3],
          vertices: [1, rim, -20, 10, 1, 1, rim, 20, 10, 1, 1, rim, 20, -10, 1, 1, rim, -20, -10, 1],
          hull: 4,
          width: 40,
          height: 20,
        };
      }),
    }),
    // The same fourth mesh slot, in the document's spelling (issue #1025, cut 4c-1).
    twin: {
      forge: (doc) => {
        const corner = (x: number, y: number): unknown[] => [{ bone: 'rim', x, y, weight: 1 }];
        docSkin(doc, 'default').attachments.pool['05_pool'] = {
          kind: 'mesh',
          uvs: [0, 0, 1, 0, 1, 1, 0, 1],
          triangles: [0, 1, 2, 0, 2, 3],
          vertices: { weighted: true, bindings: [corner(-20, 10), corner(20, 10), corner(20, -10), corner(-20, -10)] },
          hull: 4,
          edges: [],
          width: 40,
          height: 20,
        };
      },
    },
  },
  {
    name: 'M32_travel_drives_past_the_contact_point',
    origin: 'inward travel goes at most until the moving mass touches the part that occludes it',
    expect: 'A29_STROKE_WITHIN_CONTACT_DEPTH',
    twin: { forge: (doc) => void ((docKeys(docBoneTimelineList(doc, 'advance_fast', 'plunger'), 'translate')[1].x as number) += 10) },
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        // +10px on the deepest key. Loads, plays, and renders two plates passing
        // through each other; nothing in the file has an opinion about it. The
        // fixture's deepest key is 57 against a contact depth of 66, so +10 is the
        // smallest whole-pixel edit that crosses the line and +9 is not.
        const keys = (j as any).animations.advance_fast.bones.plunger.translate;
        keys[1].x += 10;
      }),
    }),
  },
  {
    name: 'M51_a_control_bone_the_ring_declares_and_no_vertex_binds',
    origin:
      'the one thing about a mesh no vertex can answer: the bone is in no weight, no sum and no index, so every per-vertex rule passes over it and the ring quietly deforms with one grip fewer (issue #684)',
    expect: 'A20_MESH_WEIGHTS_COHERENT',
    twin: {
      forge: (doc) => {
        const table = docSkinTable(doc).collar;
        for (const vertex of docBindings(table[Object.keys(table)[0]])) for (const binding of vertex) if (binding.bone === 'rim_grip_d') binding.bone = 'rim_grip_c';
      },
    },
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        const names = (j as any).bones.map((b: any) => b.name);
        // Rebound onto the grip beside it rather than deleted: the run keeps its
        // length, every vertex still sums to 1 and no weight becomes 0, so the
        // clauses above this one have nothing to say. What is gone is a NAME the
        // rig declared, which is exactly the class this mutant is for.
        const orphaned = names.indexOf('rim_grip_d');
        const takesOver = names.indexOf('rim_grip_c');
        const attachments = (j as any).skins[0].attachments.collar;
        const mesh = attachments[Object.keys(attachments)[0]];
        for (let i = 0; i < mesh.vertices.length; ) {
          const influences = mesh.vertices[i++];
          for (let n = 0; n < influences; n++, i += 4) {
            if (mesh.vertices[i] === orphaned) mesh.vertices[i] = takesOver;
          }
        }
      }),
    }),
  },
  // ─── a lever drive on a bone with no lever (issue #1195) ──────────────────
  //
  // The fixture's first physics constraint (`mass_a_settle`) drives `x` and `y`
  // on `mass_a`, which states no `length` — the case that must stay accepted
  // (`M98e`). Each break switches one lever component on and leaves the bone at
  // 0; `M98d` gives the same bone a length and switches all three on, which the
  // clause must let past. The sentence is the product, so each break holds the
  // whole of it rather than the code alone.
  leverMutant('M98_rotate_physics_on_a_zero_length_bone_is_aimed_at_world_0', 'rotate'),
  leverMutant('M98b_shearx_physics_on_a_zero_length_bone_is_aimed_at_world_0', 'shearX'),
  leverMutant('M98c_scalex_physics_on_a_zero_length_bone_drives_nothing', 'scaleX'),
  {
    name: 'M98d_the_same_three_drives_on_a_bone_with_a_length_are_accepted',
    origin: 'the positive control of issue #1195: any tip at all makes the rotation chase the bone\'s own direction and gives scaleX a radius',
    expect: null,
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        const c = (j as any).constraints.find((x: any) => x.type === 'physics');
        c.rotate = 1;
        c.shearX = 1;
        c.scaleX = 1;
        (j as any).bones.find((b: any) => b.name === c.bone).length = 20;
      }),
    }),
    holds: (report, broken) => {
      const { name, bone, length } = firstPhysicsLever(broken.skeletonText);
      return {
        held: report.passed.includes('A23_PHYSICS_CONSTRAINT_EFFECTIVE') && length === 20,
        read: `physics "${name}" drives rotate, shearX and scaleX on bone "${bone}" of length ${length}; A23 ${report.passed.includes('A23_PHYSICS_CONSTRAINT_EFFECTIVE') ? 'PASS' : 'not PASS'}`,
      };
    },
  },
  {
    name: 'M98e_x_and_y_on_a_zero_length_bone_are_accepted',
    origin:
      'x and y read the origin and never the tip: the editor\'s example exports and rigc\'s public builds carry them on ' +
      'bones of length 0 and they step as authored, so the clause of issue #1195 must not reach them',
    expect: null,
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        const c = (j as any).constraints.find((x: any) => x.type === 'physics');
        delete (j as any).bones.find((b: any) => b.name === c.bone).length;
      }),
    }),
    holds: (report, broken) => {
      const { name, bone, length, drives } = firstPhysicsLever(broken.skeletonText);
      const xyOnly = drives.length > 0 && drives.every((k) => k === 'x' || k === 'y');
      return {
        held: report.passed.includes('A23_PHYSICS_CONSTRAINT_EFFECTIVE') && length === 0 && xyOnly,
        read: `physics "${name}" drives [${drives.join(', ')}] on bone "${bone}" of length ${length}; A23 ${report.passed.includes('A23_PHYSICS_CONSTRAINT_EFFECTIVE') ? 'PASS' : 'not PASS'}`,
      };
    },
  },
];

/** The first physics constraint of a skeleton text: its name, its bone, the bone's length (0 where the file states none) and what it drives. */
function firstPhysicsLever(skeletonText: string): { name: string; bone: string; length: number; drives: string[] } {
  const j = JSON.parse(skeletonText) as any;
  const c = j.constraints.find((x: any) => x.type === 'physics');
  const length = j.bones.find((b: any) => b.name === c.bone).length ?? 0;
  return { name: c.name, bone: c.bone, length, drives: ['x', 'y', 'rotate', 'scaleX', 'shearX'].filter((k) => (c[k] ?? 0) > 0) };
}

/**
 * A break of issue #1195: the first physics constraint switched to `component`
 * alone, on a bone that states no length — and the model-side twin of it,
 * which the document carries in the same two fields.
 */
function leverMutant(name: string, component: 'rotate' | 'shearX' | 'scaleX'): Mutant {
  const lever = (c: any): void => {
    c.x = 0;
    c.y = 0;
    c[component] = 1;
  };
  return {
    name,
    origin:
      component === 'scaleX'
        ? 'scaleX divides the along-bone motion by length·|x column| and adds nothing when that is 0, so the drive parses and does nothing'
        : `${component} chases atan2 of the bone's tip, and with no tip that is a world direction: a length-0 bone held still turns 53.204° from a 90° rest`,
    expect: 'A23_PHYSICS_CONSTRAINT_EFFECTIVE',
    twin: {
      forge: (doc) => {
        const c = docConstraint(doc, 'physics');
        lever(c);
        delete (doc.bones as DocRecord[]).find((b) => b.name === c.bone)?.length;
      },
    },
    mutate: (a) => ({
      ...a,
      skeletonText: editJson(a.skeletonText, (j) => {
        const c = (j as any).constraints.find((x: any) => x.type === 'physics');
        lever(c);
        delete (j as any).bones.find((b: any) => b.name === c.bone).length;
      }),
    }),
    holds: (report, broken) => {
      const { name: constraint, bone } = firstPhysicsLever(broken.skeletonText);
      const want =
        component === 'scaleX'
          ? `physics "${constraint}" drives scaleX on bone "${bone}" whose length is 0, which the solver divides the motion by, so it drives nothing; give "${bone}" a length`
          : `physics "${constraint}" drives ${component} on bone "${bone}" whose length is 0 — with no tip the solver aims the bone at world angle 0 and holds it there; give "${bone}" a length or drive x/y instead`;
      const lines = report.failures.filter((f) => f.assertion === 'A23_PHYSICS_CONSTRAINT_EFFECTIVE').map((f) => f.detail);
      return { held: lines.length === 1 && lines[0] === want, read: `A23 printed ${lines.length} line(s): ${JSON.stringify(lines)}` };
    },
  };
}
/* eslint-enable @typescript-eslint/no-explicit-any */

export { ARTICULATED_MUTANTS };
