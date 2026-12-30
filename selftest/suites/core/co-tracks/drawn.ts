import { floorProbes } from '../../../support/floor-probes.ts';
import { firstFew, probeDetail } from '../../../support/report.ts';
import { raisedBy } from '../../../support/plant-faults.ts';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileAnimationOrder } from '../../../../src/compile.ts';
import { MODEL_DOCUMENT_FILE } from '../../../../src/model.ts';
import { readColour, readModel, viewColours, type CompiledDocument } from '../../../../src/core/index.ts';
import { regionCorners, worldVertices, type MeshArrays } from '../../../../src/core/vertices.ts';
import { noSkinView } from '../../../../src/render_core.ts';
import { type TimelinePlant } from '../../../../src/core/animation.ts';
import { poseRawAnimationEach, type RawDrawn, type RawPose } from '../../../../src/core/raw.ts';
import { openTrack } from '../../../../src/core/track.ts';
import { type TrackContext } from './walks.ts';

export function checkDrawn({ built, say }: TrackContext, clipModels: string[]): void {
  // The subjects of CO59 and CO60: the clipping probe both ways and the gallery rows as built — not `scanPopulation`'s forged
  // documents, whose non-finite numbers the raw entry refuses by name (CO49 holds that refusal).
  const drawnSubjects = [
    ...clipModels.map((model, i) => ({ where: `the clipping probe${i === 0 ? ' with physics' : ''}`, model })),
    ...built.filter((b) => b.name.startsWith('gallery/') && b.exits.every((e) => e === 0)).map((b) => ({ where: b.name, model: readFileSync(join(b.out, MODEL_DOCUMENT_FILE), 'utf8') })),
  ];

  // --- CO59: a frame a consumer keeps still reads its own pose after the poses after it (issue #1530) --
  //
  // The raw entry no longer maps a drawn row's vertices, a clip polygon or a clipped row into a second array (`numbersOf` in
  // `src/core/raw.ts`), and `poseGeometry` hands a row the poser's own array wherever rounding moves no number (`roundedRow` in
  // `src/core/vertices.ts`). A player keeps frame N to draw while N+1 is posed, so that is sound only while no pose writes into an
  // array an earlier pose handed out. Live: each walk's and each live track's frames are copied as they are posed, kept to the
  // walk's end, and read against their copies. Planted: a region poser and a vertex poser that keep one buffer per attachment and
  // write every pose into it — the shape of a reused output buffer — are read red, each walk by `raisedBy` on its own name.
  {
    const probes: string[] = [];
    const steps = new Array<number>(12).fill(0.1);
    const arraysOf = (p: RawPose): number[][] => [...p.drawn.map((d) => d.vertices), ...p.clips.map((c) => c[3]), ...p.clipped.flatMap((c) => [c[3], c[4]])];
    const copyOf = (p: RawPose): number[][] => arraysOf(p).map((a) => [...a]);
    /** Each kept frame against the copy taken when it was posed: the first number that moved, per frame, named. */
    const keptFaults = (label: string, poses: readonly RawPose[], copies: readonly number[][][]): string[] => {
      const faults: string[] = [];
      poses.forEach((pose, i) => {
        const now = arraysOf(pose);
        const then = copies[i];
        for (let k = 0; k < then.length; k++) {
          const j = then[k].findIndex((v, n) => !Object.is(v, now[k]?.[n]));
          if (j >= 0 || now[k]?.length !== then[k].length) {
            faults.push(`${label} frame ${i} array ${k}: number ${j} reads ${now[k]?.[j]} where it was posed as ${then[k][j]}`);
            break;
          }
        }
      });
      return faults;
    };
    /** Every way a consumer is handed a series of poses — the batch walk (`poseRawAnimationEach`) and a held and a looping live track — each kept to its end. */
    const keptWalks = (view: CompiledDocument, label: string, name: string, plant: TimelinePlant): { faults: string[]; frames: number; moves: boolean } => {
      const faults: string[] = [];
      let frames = 0;
      let moves = false;
      const read = (how: string, poses: RawPose[], copies: number[][][]): void => {
        frames += poses.length;
        moves ||= copies.some((c) => JSON.stringify(c) !== JSON.stringify(copies[0]));
        faults.push(...keptFaults(`${label} "${name}" ${how}`, poses, copies));
      };
      const walked: RawPose[] = [];
      const walkedCopies: number[][][] = [];
      poseRawAnimationEach(view, name, steps, plant, 'animation', (pose) => {
        walked.push(pose);
        walkedCopies.push(copyOf(pose));
      });
      read('walk', walked, walkedCopies);
      for (const loop of [false, true]) {
        const track = openTrack(view, name, { loop, reset: 'animation' }, plant);
        const poses = [track.first];
        const copies = [copyOf(track.first)];
        for (const dt of steps) {
          const pose = track.step(dt);
          poses.push(pose);
          copies.push(copyOf(pose));
        }
        read(loop ? 'looping track' : 'held track', poses, copies);
      }
      return { faults, frames, moves };
    };
    let walks = 0;
    let frames = 0;
    let moving = 0;
    let plantedRed = 0;
    for (const { where, model } of drawnSubjects) {
      const view = noSkinView(readModel(model, where));
      for (const name of fileAnimationOrder(view)) {
        walks++;
        const live = keptWalks(view, where, name, {});
        frames += live.frames;
        probes.push(...live.faults);
        if (!live.moves) continue;
        moving++;
        // The plant: one buffer per attachment — keyed on the atlas rectangle a region is posed over and the vertex array a mesh is
        // posed from, both the document's — written by every pose, so each pose hands out the array the pose before it handed out.
        const buffers = new Map<object, number[]>();
        const reuse = (key: object, fresh: number[]): number[] => {
          const kept = buffers.get(key) ?? [];
          kept.length = 0;
          kept.push(...fresh);
          buffers.set(key, kept);
          return kept;
        };
        const planted = keptWalks(view, where, name, {
          region: (region, bone) => reuse(region.atlas, regionCorners(region, bone)),
          vertices: (vertices, bone, world, coords) => reuse(vertices, worldVertices(vertices, bone, world, coords)),
        });
        const raised = raisedBy(planted.faults, { was: live.faults, at: `${where} "${name}" ` });
        if (raised.length === 0) probes.push(`${where} "${name}": a poser writing every pose into one buffer per attachment was not caught — every kept frame read its copy`);
        else plantedRed++;
      }
    }
    probes.push(...floorProbes([[frames, 1, `${frames} frame(s) kept`], [moving, 1, `${moving} walk(s) whose arrays move`], [plantedRed, 1, `${plantedRed} planted walk(s) read red`]], 'so a frame overwritten by a later pose was not seen to fail'));
    const ok = probes.length === 0;
    say(
      'CO59_A_FRAME_KEPT_PAST_THE_POSES_AFTER_IT_READS_ITS_OWN_POSE_AND_A_POSER_REUSING_ONE_BUFFER_IS_READ_RED',
      ok,
      probeDetail(ok, probes.slice(0, 12), `${walks} animation(s) of the clipping probe and the gallery rows, each walked, held and looped and kept whole: ${frames} frame(s) read against the copy taken when each was posed, every number unmoved; a poser writing every pose into one buffer per attachment read red on ${plantedRed} of the ${moving} walk(s) whose arrays move`),
      'issue #1530: the raw entry hands a frame the arrays its pose built rather than a copy of them, and a player keeps frame N while N+1 is posed; that holds only while no pose writes into an array an earlier pose handed out',
    );
  }

  // --- CO60: a drawn attachment's UVs and triangles are one frozen array per document view, the same on every pose (issue #1530) --
  //
  // The raw entry used to spread a drawn attachment's UVs and triangles into new arrays on every pose. It now hands out
  // `REGION_UVS`/`REGION_TRIANGLES` for a region and `meshArraysOf`'s copy for a mesh — frozen, and the same object on every pose of
  // the document view — while the document's own arrays stay its reader's: not frozen, never handed out. Live: across a held
  // track's poses, every drawn row's UVs and triangles are frozen, the document's are not, and one slot drawing one attachment
  // hands out the same two arrays on every pose. Planted, each read red by `raisedBy` at its own fault's name: a cache that keeps
  // one copy per mesh unfrozen, and the old copy per pose.
  {
    const steps = new Array<number>(6).fill(0.1);
    const census = { rows: 0, meshes: 0, regions: 0, repeats: 0 };
    const sharedFaults = (plant: TimelinePlant, count: boolean): string[] => {
      const faults: string[] = [];
      for (const { where, model } of drawnSubjects) {
        const view = noSkinView(readModel(model, where));
        for (const skin of view.skins) {
          for (const [slot, records] of Object.entries(skin.attachments)) {
            for (const [placeholder, record] of Object.entries(records)) {
              const g = record.geometry;
              if (g?.kind === 'mesh' && (Object.isFrozen(g.uvs) || Object.isFrozen(g.triangles))) faults.push(`document: ${where} skin "${skin.name}" slot "${slot}" "${placeholder}": the document's own arrays were frozen`);
            }
          }
        }
        for (const name of fileAnimationOrder(view)) {
          const track = openTrack(view, name, { loop: true, reset: 'animation' }, plant);
          const first = new Map<string, { uvs: readonly number[]; triangles: readonly number[] }>();
          for (const pose of [track.first, ...steps.map((dt) => track.step(dt))]) {
            for (const d of pose.drawn) {
              const at = `${where} "${name}" slot "${d.slot}" "${d.attachment}"`;
              if (count) {
                census.rows++;
                if (d.kind === 'mesh') census.meshes++;
                else census.regions++;
              }
              if (!Object.isFrozen(d.uvs) || !Object.isFrozen(d.triangles)) faults.push(`frozen: ${at}: its ${Object.isFrozen(d.uvs) ? 'triangles' : 'uvs'} can be written`);
              const key = `${d.slot}\u0000${d.attachment}`;
              const seen = first.get(key);
              if (seen === undefined) first.set(key, { uvs: d.uvs, triangles: d.triangles });
              else {
                if (count) census.repeats++;
                if (seen.uvs !== d.uvs || seen.triangles !== d.triangles) faults.push(`identity: ${at}: a later pose handed out other ${seen.uvs !== d.uvs ? 'uvs' : 'triangles'} than its first`);
              }
            }
          }
        }
      }
      return faults;
    };
    const live = sharedFaults({}, true);
    const probes: string[] = [...firstFew(live, 'shared-array fault(s)')];
    const unfrozenCache = new WeakMap<object, MeshArrays>();
    const unfrozen = sharedFaults({
      meshArrays: (mesh) => {
        const kept = unfrozenCache.get(mesh) ?? { uvs: [...mesh.uvs], triangles: [...mesh.triangles] };
        unfrozenCache.set(mesh, kept);
        return kept;
      },
    }, false);
    const copied = sharedFaults({ meshArrays: (mesh) => ({ uvs: [...mesh.uvs], triangles: [...mesh.triangles] }) }, false);
    const unfrozenRaised = raisedBy(unfrozen, { was: live, at: 'frozen: ' });
    const copiedRaised = raisedBy(copied, { was: live, at: 'identity: ' });
    if (unfrozenRaised.length === 0) probes.push('a mesh cache handing out one unfrozen copy per mesh was not caught');
    if (copiedRaised.length === 0) probes.push('a copy of the mesh arrays per pose, the reading before issue #1530, was not caught');
    probes.push(...floorProbes([[census.meshes, 1, `${census.meshes} drawn mesh row(s)`], [census.regions, 1, `${census.regions} drawn region row(s)`], [census.repeats, 1, `${census.repeats} row(s) drawn again by a later pose`]], 'so a kind of drawn row was not held'));
    const ok = probes.length === 0;
    say(
      'CO60_A_DRAWN_ATTACHMENTS_UVS_AND_TRIANGLES_ARE_ONE_FROZEN_ARRAY_PER_DOCUMENT_VIEW_AND_A_COPY_OR_AN_UNFROZEN_CACHE_IS_READ_RED',
      ok,
      probeDetail(ok, probes, `${census.rows} drawn row(s) of the clipping probe and the gallery rows — ${census.meshes} mesh, ${census.regions} region — every one's UVs and triangles frozen, the document's own arrays not, and the same two arrays on each of the ${census.repeats} row(s) a later pose drew again; an unfrozen cache read red on ${unfrozenRaised.length} row(s), a copy per pose on ${copiedRaised.length}`),
      'issue #1530: the raw entry stopped copying a drawn attachment\'s UVs and triangles on every pose; handing one array out to every frame is sound only while no frame can write it, and it is worth something only while it is the same array on every pose',
    );
  }

  // --- CO63: a stated colour is read once per document view, and every pose's drawn colours are still that pose's own --
  //
  // The slot rows and the drawn rows parsed every stated colour's hex on every pose; they now read it through `viewColours`, once per
  // view and spelling, and the tuple it keeps is shared by every pose — so it is sound only while no pose hands it out. Live: the
  // clipping probe and the gallery rows, every drawn record respelled by its slot (eight digits and six, so both alpha readings), each
  // animation walked on a looping track; every drawn row's colour is `readColour` of its spelling channel for channel (`Object.is`),
  // no two rows of any kept pose share a colour array, the consumer writes NaN into each kept pose's colours before the next pose,
  // and a record respelled in place between two poses reads its new spelling. Planted: the view's kept tuple handed out in place of
  // the pose's copy — what the drawn rows would hand out without it — written by the consumer, read red at the next pose's value.
  {
    const probes: string[] = [];
    const SPELLINGS = ['ff8040c0', '336699', 'c0c0c0ff'];
    const DRAWN_KINDS = new Set(['region', 'mesh', 'linkedmesh']);
    const steps = new Array<number>(6).fill(0.1);
    const census = { walks: 0, rows: 0, written: 0, respelled: 0 };
    /** Every drawn record of the view respelled by its slot's index; the spelling each slot reads, by slot name. */
    const respell = (view: CompiledDocument, shift: number): Map<string, string> => {
      const by = new Map<string, string>();
      view.slots.forEach((slot, k) => by.set(slot.name, SPELLINGS[(k + shift) % SPELLINGS.length]));
      for (const skin of view.skins) for (const [slot, records] of Object.entries(skin.attachments)) for (const record of Object.values(records)) if (DRAWN_KINDS.has(record.kind)) record.color = by.get(slot);
      return by;
    };
    /** One walk's faults: each pose's drawn colours against their spelling, then written as a consumer keeping the frame writes the array `handed` gives it; then a respelling in place and one more pose. */
    const walkFaults = (where: string, model: string, name: string, handed: (view: CompiledDocument, row: RawDrawn, spelling: string) => number[], count: boolean): string[] => {
      const faults: string[] = [];
      const view = noSkinView(readModel(model, where));
      const spelled = respell(view, 0);
      const track = openTrack(view, name, { loop: true, reset: 'animation' }, {});
      const seen = new Set<object>();
      const at = `${where} "${name}"`;
      const valueFault = (d: RawDrawn, spelling: string, label: string): string | null => {
        const want = readColour(spelling);
        const k = want.findIndex((v, c) => !Object.is(v, d.colour[c]));
        return k < 0 ? null : `${label}: ${at} slot "${d.slot}": channel ${k} reads ${d.colour[k]}, the spelling "${spelling}" reads ${want[k]}`;
      };
      const take = (pose: RawPose, i: number): void => {
        for (const d of pose.drawn) {
          const s = spelled.get(d.slot);
          if (s === undefined) continue;
          if (count) census.rows++;
          const fault = valueFault(d, s, `value: pose ${i}`);
          if (fault !== null) faults.push(fault);
          if (seen.has(d.colour)) faults.push(`shared: ${at} pose ${i} slot "${d.slot}": its colour array is one an earlier row was handed`);
          seen.add(d.colour);
        }
        // The consumer keeps the frame and writes into what it was handed, before the next pose.
        for (const d of pose.drawn) {
          const s = spelled.get(d.slot);
          if (s === undefined) continue;
          handed(view, d, s).fill(Number.NaN);
          if (count) census.written++;
        }
      };
      take(track.first, 0);
      steps.forEach((dt, i) => take(track.step(dt), i + 1));
      // Respelled in place: every drawn record given its neighbour slot's spelling, which the view has already read once.
      const respelled = respell(view, 1);
      for (const d of track.step(0.1).drawn) {
        const s = respelled.get(d.slot);
        if (s === undefined) continue;
        if (count) census.respelled++;
        const fault = valueFault(d, s, 'respell: the pose after');
        if (fault !== null) faults.push(fault);
      }
      if (count) census.walks++;
      return faults;
    };
    const ownColour = (_view: CompiledDocument, row: RawDrawn): number[] => row.colour;
    const keptTuple = (view: CompiledDocument, _row: RawDrawn, spelling: string): number[] => viewColours(view)(spelling) as unknown as number[];
    let moving = 0;
    let plantedRed = 0;
    for (const { where, model } of drawnSubjects) {
      for (const name of fileAnimationOrder(noSkinView(readModel(model, where)))) {
        const live = walkFaults(where, model, name, ownColour, true);
        probes.push(...live);
        moving++;
        const raised = raisedBy(walkFaults(where, model, name, keptTuple, false), { was: live, at: 'value: ' });
        if (raised.length > 0) plantedRed++;
        else probes.push(`${where} "${name}": the view's kept colour handed out and written by the consumer was not caught`);
      }
    }
    probes.push(...floorProbes([[census.rows, 1, `${census.rows} drawn row(s) read against their spelling`], [census.written, 1, `${census.written} kept colour(s) written`], [census.respelled, 1, `${census.respelled} row(s) read after a respelling`], [plantedRed, 1, `${plantedRed} planted walk(s) read red`]], 'so a shared colour was not seen to fail'));
    const ok = probes.length === 0;
    say(
      'CO63_A_STATED_COLOUR_IS_READ_ONCE_PER_VIEW_AND_EVERY_POSES_DRAWN_COLOURS_ARE_ITS_OWN_AND_A_HANDED_OUT_KEPT_TUPLE_IS_READ_RED',
      ok,
      probeDetail(ok, firstFew(probes, 'colour fault(s)'), `${census.walks} looping walk(s) of the clipping probe and the gallery rows, every drawn record respelled: ${census.rows} drawn row(s) equal to readColour of their spelling channel for channel, no colour array shared, ${census.written} kept colour(s) written NaN by the consumer without moving a later pose, ${census.respelled} row(s) reading their new spelling after a respelling in place; the view's kept tuple handed out in place of the pose's copy read red on ${plantedRed} of ${moving} walk(s)`),
      'a stated colour is parsed once per document view and spelling and shared by every pose; that is sound only while each pose copies its channels out of the shared tuple, and right only while the cache is keyed on the spelling the record states now',
    );
  }
}
