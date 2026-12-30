import { probeDetail } from '../../support/report.ts';
import { seededRandom } from '../../support/seeded-draws.ts';
import { poseJump, meshWorld, float32Rows } from '../../../src/core/hooks.ts';
import { underSkin as dmUnderSkin, readModel } from '../../../src/core/index.ts';
import { deformPosers } from '../../../src/deformmeasure.ts';
import { type HookCensus, HOOKS, hookCensus } from '../../../tools/survey_hashes.ts';
import { type DmObj, type DmSpec, type DmTexts, dmPair, dmRandomSpec } from './fixtures.ts';
import { dmTotals, fmt } from './census.ts';

export function runPopulationControls(say: (name: string, ok: boolean, detail: string, why: string) => void) {
  // --- DM01: the jump, its world vertices and its draw reading, on a hand-written population --
  const N = 60;
  const population: Array<{ texts: DmTexts; census: HookCensus }> = [];
  {
    const probes: string[] = [];
    const rnd = seededRandom(96901);
    for (let i = 0; i < N; i++) {
      const texts = dmPair(dmRandomSpec(rnd, true));
      let census: HookCensus;
      try {
        census = hookCensus(texts);
      } catch (err) {
        probes.push(`rig ${i}: the census threw — ${(err as Error).message.slice(0, 300)}`);
        continue;
      }
      if (census.refused !== null) probes.push(`rig ${i}: the core refused — ${census.refused.slice(0, 300)}`);
      population.push({ texts, census });
    }
    const total = dmTotals(population.map((p) => p.census));
    const jump = HOOKS.filter((h) => h.startsWith('jump.'));
    for (const h of jump) {
      if (total[h].calls === 0) probes.push(`${h} was never called: the population reads nothing`);
      else if (total[h].exact !== total[h].calls) probes.push(`${h} ${fmt(total[h])} — first ${total[h].first}`);
    }
    const held = probes.length === 0;
    say(
      'DM01_THE_JUMP_ITS_WORLD_VERTICES_AND_ITS_DRAW_READING_MATCH_SPINE_CORE_BIT_FOR_BIT_ON_A_HAND_WRITTEN_POPULATION',
      held,
      probeDetail(held, probes, `${population.length} random rigs (bones turned, scaled, reflected and in every inherit mode; unweighted, weighted and linked meshes, a smaller mesh the slot switches to, a second skin's weighted mesh; slot and mesh colours; attachment, alpha and linear and stepped deform keys), posed by spine-core's deformmeasure recipe and by poseJump at every key time, every midpoint and past the duration: ${jump.map((h) => `${h} ${fmt(total[h])}`).join(', ')}`),
      'issue #969: the survey\'s `poseAt` is a fresh skeleton, a reset at the setup pose and one update of `time`; the core answers it with the raw walk\'s `setup` reset, and every reading the survey takes off the pose — the skin, what each slot shows and at what alpha, the mesh\'s vertices with the deform as posed, cleared and replaced — is held here to the bit',
    );
  }

  // --- DM02: another mesh's deform array on the slot is read as the runtime reads it --
  {
    const probes: string[] = [];
    // m0 (four vertices) and n0 (three) on one slot; at 0.5 the slot switches to n0, which a timeline deforms, while m0's key at 0.75 is asked of it.
    const spec: DmSpec = {
      bones: [{ name: 'root' }, { name: 'b', parent: 'root', rotation: 33, x: 4 }],
      slots: [{ name: 's', bone: 'b', attachment: 'm0' }, { name: 't', bone: 'root', attachment: 'w0' }],
      skins: { default: { s: { m0: { kind: 'mesh', xy: [0, 0, 20, 0, 20, 20, 0, 20] }, n0: { kind: 'mesh', xy: [1, 1, 9, 1, 1, 9] } }, t: { w0: { kind: 'mesh', weighted: [[{ bone: 'b', x: 1, y: 2, w: 1 }], [{ bone: 'b', x: 5, y: 2, w: 0.5 }, { bone: 'root', x: 4, y: 4, w: 0.5 }], [{ bone: 'root', x: 0, y: 9, w: 1 }]] }, v0: { kind: 'mesh', xy: [2, 2, 8, 2, 8, 8, 2, 8, 5, 5] } } } },
      anims: {
        a: {
          slots: { s: { attachment: [{ time: 0.5, name: 'n0' }] }, t: { attachment: [{ time: 0.5, name: 'v0' }] } },
          deform: [
            { slot: 's', attachment: 'm0', keys: [{ time: 0, vertices: [1, 2, 3, 4, 5, 6, 7, 8] }, { time: 0.75, vertices: [-1, -2, -3, -4, -5, -6, -7, -8] }] },
            { slot: 's', attachment: 'n0', keys: [{ time: 0.25, vertices: [3, 3, 3, 3, 3, 3] }, { time: 1, vertices: [-3, 2, -3, 2, -3, 2] }] },
            { slot: 't', attachment: 'w0', keys: [{ time: 0, vertices: [1, 1, 2, 2, 3, 3, 4, 4] }, { time: 0.75, vertices: [4, 4, 3, 3, 2, 2, 1, 1] }] },
            { slot: 't', attachment: 'v0', keys: [{ time: 0.25, vertices: [9, 9, 9, 9, 9, 9, 9, 9, 9, 9] }, { time: 1 }] },
          ],
        },
      },
    };
    const texts = dmPair(spec);
    const census = hookCensus(texts);
    if (census.refused !== null) probes.push(`the core refused: ${census.refused}`);
    const total = dmTotals([census]);
    for (const h of HOOKS.filter((x) => x.startsWith('jump.'))) if (total[h].exact !== total[h].calls || total[h].calls === 0) probes.push(`${h} ${fmt(total[h])} — first ${total[h].first}`);
    // That the mismatched arrays were reached: at 0.75 slot s carries n0's six numbers and slot t v0's ten, asked of m0 (eight) and w0 (eight).
    const doc = dmUnderSkin(readModel(texts.modelText), 'default');
    const pose = poseJump(doc, 'a', 0.75);
    const lengths = ['s', 't'].map((slot) => pose.shown.find((x) => x.slot === slot)?.deform?.length ?? 0);
    if (lengths[0] !== 6 || lengths[1] !== 10) probes.push(`at 0.75 the slots carry ${lengths.join(' and ')} deform number(s), not 6 and 10 — the mismatch is not reached`);
    const short = meshWorld(pose, 's', { skin: 'default', slot: 's', placeholder: 'm0' }, 'posed');
    const long = meshWorld(pose, 't', { skin: 'default', slot: 't', placeholder: 'w0' }, 'posed');
    const nans = short.filter((v) => Number.isNaN(v)).length;
    if (nans !== 2) probes.push(`m0 read through n0's six numbers gave ${nans} NaN coordinate(s), not the 2 past the array's end`);
    if (long.some((v) => Number.isNaN(v))) probes.push('w0 read through v0\'s ten numbers carries a NaN; it reads the first eight');
    const held = probes.length === 0;
    say(
      'DM02_ANOTHER_MESHS_DEFORM_ARRAY_ON_THE_SLOT_IS_READ_AS_THE_RUNTIME_READS_IT_SHORT_AND_LONG',
      held,
      probeDetail(held, probes, `a slot switched at 0.5 to a smaller mesh a timeline deforms, and another switched to a larger one: the four-vertex mesh's key at 0.75 read through the three-vertex mesh's six numbers (two NaN coordinates past the end) and the weighted mesh's through the larger mesh's ten (the first eight), both bit-exact against spine-core with the rest of the jump: ${HOOKS.filter((x) => x.startsWith('jump.')).map((h) => `${h} ${fmt(total[h])}`).join(', ')}`),
      'issue #969: the survey asks for a key\'s geometry at its own time whatever the slot shows, and the runtime reads the slot\'s array, not the attachment\'s — so a key whose slot shows another deformed mesh is measured on that array. A39 passes such a key over (the slot does not draw the mesh); the survey still carries its figures, so the core reproduces them rather than refusing',
    );
  }

  // --- DM03: the dial pose — a bone's local field overridden — reads as spine-core's --
  const sliderTotal = dmTotals(population.map((p) => p.census));
  {
    const probes: string[] = [];
    for (const h of ['dial.base', 'dial.applied', 'dial.under', 'dial.shown', 'dial.float32.posed', 'dial.float32.cleared'] as const) {
      if (sliderTotal[h].calls === 0) probes.push(`${h} was never called`);
      else if (sliderTotal[h].exact !== sliderTotal[h].calls) probes.push(`${h} ${fmt(sliderTotal[h])} — first ${sliderTotal[h].first}`);
    }
    const held = probes.length === 0;
    say(
      'DM03_A_DIAL_POSE_WITH_A_BONES_LOCAL_FIELD_OVERRIDDEN_POSES_AND_TIMES_ITS_SLIDER_AS_SPINE_CORE_DOES',
      held,
      probeDetail(held, probes, `every slider with a bone of the ${population.length} rigs, under both skins, each of the six local fields at its setup value, a probe step on, 2.5 below, 37.125 above and −1.5 times plus 0.3: dial.base ${fmt(sliderTotal['dial.base'])}, SliderPose.time ${fmt(sliderTotal['dial.applied'])} (a slider with mix 0 keeping its pose's time), and the pose each field's last value left — skin ${fmt(sliderTotal['dial.under'])}, draw ${fmt(sliderTotal['dial.shown'])}, deformed ${fmt(sliderTotal['dial.float32.posed'])} and cleared ${fmt(sliderTotal['dial.float32.cleared'])} world vertices`),
      'issue #969: the survey solves a slider\'s dial by writing a bone\'s local field after the setup pose and re-posing under Physics.reset; the core writes the field into the pose (the view), never into the setup a slider\'s non-additive blend reads',
    );
  }

  // --- DM04: the property a slider reads off its dial, on every property local and world --
  {
    const probes: string[] = [];
    const h = sliderTotal['dial.read'];
    if (h.calls === 0) probes.push('dial.read was never called');
    else if (h.exact !== h.calls) probes.push(`dial.read ${fmt(h)} — first ${h.first}`);
    // Every property, local and world, reached by the population.
    const reached = new Set<string>();
    for (const p of population) {
      for (const c of (JSON.parse(p.texts.skeletonText) as { constraints?: DmObj[] }).constraints ?? []) if (typeof c.bone === 'string') reached.add(`${String(c.property)} ${c.local === true ? 'local' : 'world'}`);
    }
    for (const prop of ['rotate', 'x', 'y', 'scaleX', 'scaleY', 'shearY']) for (const where of ['local', 'world']) if (!reached.has(`${prop} ${where}`)) probes.push(`no slider in the population reads ${prop} ${where}`);
    const held = probes.length === 0;
    say(
      'DM04_THE_PROPERTY_A_SLIDER_READS_OFF_ITS_DIAL_MATCHES_SPINE_CORES_FROM_PROPERTY_ON_EVERY_PROPERTY_LOCAL_AND_WORLD',
      held,
      probeDetail(held, probes, `FromProperty.value(skeleton, bone.appliedPose, local, zeros) after the whole update (validateLocalTransform first when local) against sourceValue over the core solver's last state: ${fmt(h)} readings bit-exact, over the ${reached.size} property/space pairs [${[...reached].sort().join(', ')}]`),
      'issue #969: the dial reading is what the survey inverts a slider\'s mapping through; the core reads it with `sourceValue` (the transform constraint\'s source reading, no offset) over the solver state `applyConstraints` hands its `settled` sink, so a constraint moving the dial after the slider is read as the runtime reads it',
    );
  }

  // --- DM05: a bone-less slider's time overridden, and SliderPose.time read back --
  {
    const probes: string[] = [];
    const h = sliderTotal['dial.time.applied'];
    if (h.calls === 0) probes.push('dial.time.applied was never called');
    else if (h.exact !== h.calls) probes.push(`dial.time.applied ${fmt(h)} — first ${h.first}`);
    const held = probes.length === 0;
    say(
      'DM05_A_BONE_LESS_SLIDERS_TIME_OVERRIDDEN_IS_THE_TIME_SPINE_CORE_STORES',
      held,
      probeDetail(held, probes, `every bone-less slider of the population under both skins at −0.5, 0, 0.3, half its animation, its duration and one past it (looping and not, mix 0 among them): SliderPose.time ${fmt(h)} bit-exact`),
      'issue #969: a bone-less slider\'s dial is its pose\'s time; the core writes it into the slider record of the view and reads back the time `sliderTime` stored (SliderApplication.time), or the pose\'s own where the slider did not run',
    );
  }

  // --- DM06: the float32 rows are the store of doubles that are themselves exact --
  {
    const probes: string[] = [];
    const rowsHooks = ['jump.rows.posed', 'jump.rows.cleared', 'jump.rows.replaced'] as const;
    for (const h of rowsHooks) if (sliderTotal[h].exact !== sliderTotal[h].calls || sliderTotal[h].calls === 0) probes.push(`${h} ${fmt(sliderTotal[h])} — first ${sliderTotal[h].first}`);
    // The store itself, on the values a store can move: −0, a subnormal float32, past float32's range, NaN, and a double between two floats.
    const specials = [-0, 1e-45, 3.5e38, -3.5e38, Number.NaN, 0.1, 1 / 3];
    const ours = float32Rows(specials);
    const theirs = new Float32Array(specials.length);
    specials.forEach((v, i) => (theirs[i] = v));
    for (let i = 0; i < specials.length; i++) if (!Object.is(ours[i], theirs[i])) probes.push(`float32Rows(${specials[i]}) is ${ours[i]}, a Float32Array store ${theirs[i]}`);
    // Why the doubles are held and not only the rows: one ulp added to every double of the population's posed rows is seen by every row's doubles and by far fewer of its float32 rows.
    let rows = 0;
    let seenDoubles = 0;
    let seenFloats = 0;
    const nudge = (v: number): number => {
      const b = new Float64Array([v]);
      const u = new BigInt64Array(b.buffer);
      u[0] += 1n;
      return b[0];
    };
    for (const p of population.slice(0, 10)) {
      const { structure, core } = deformPosers(p.texts);
      const skin = structure.skins.find((k) => k.name === 'default') ?? null;
      for (const anim of structure.animations) {
        for (const tl of anim.deforms) {
          if (tl.mesh === null || structure.slotName(tl.slotIndex) !== 's0') continue;
          const posed = core.track(skin, anim.name, tl.frames[tl.frames.length - 1]);
          const exact = posed.rows(tl.slotIndex, tl.mesh, 'posed');
          const off = exact.map(nudge);
          rows++;
          if (exact.some((v, k) => !Object.is(v, off[k]))) seenDoubles++;
          const a = float32Rows(exact);
          const b = float32Rows(off);
          if (a.some((v, k) => !Object.is(v, b[k]))) seenFloats++;
        }
      }
    }
    if (rows === 0) probes.push('no posed row of the population was nudged');
    else if (seenDoubles !== rows) probes.push(`a one-ulp nudge showed in the doubles of ${seenDoubles} of ${rows} rows`);
    const held = probes.length === 0;
    say(
      'DM06_THE_FLOAT32_ROWS_ARE_THE_STORE_OF_DOUBLES_THAT_ARE_EXACT_AND_THE_DOUBLES_ARE_THE_SHARPER_READING',
      held,
      probeDetail(held, probes, `the population's world vertices as doubles against spine-core computing into a plain array — ${rowsHooks.map((h) => `${h} ${fmt(sliderTotal[h])}`).join(', ')} — so the float32 rows the survey holds are a store of exact doubles; float32Rows equals a Float32Array store on −0, a subnormal, past the range, NaN, 0.1 and 1/3; and a one-ulp nudge of every double shows in the doubles of ${seenDoubles} of ${rows} rows and in the float32 rows of only ${seenFloats}`),
      'issue #969: the survey stores world vertices in a Float32Array, so a float32 comparison alone would pass a core off in the last bits of a double on most rows — the census holds the doubles too, which is why the rows are called exact rather than float32-equal',
    );
  }
  return population;
}
