import { probeDetail } from '../../support/report.ts';
import { ANIMATIONS_PROBE_IDLE } from '../../support/model-fixtures.ts';
import { withKeyMoved } from '../../support/model-record-helpers.ts';
import { CompileError, editorAnimationOrder } from '../../../src/compile.ts';
import { emitAnimation, emitAnimations } from '../../../src/emit_spine.ts';
import { type CompiledAnimation } from '../../../src/model.ts';
import { EVERY_GLOBAL_PHYSICS } from '../../../src/motion.ts';
import { modelKey, modelAnimation, animationsAsFileText, compileAnimationsProbe, type AnimationProbe } from './probe.ts';

export function checkGroups(say: (name: string, ok: boolean, detail: string, why: string) => void, probe: AnimationProbe): void {
  const { everyCompiled, everyModel, everyFile, setupSlots, setupIndex } = probe;
  // A hand-built animation carrying one of everything, each collection inserted
  // in the reverse of the file's order; its expected text is written by hand.
  const everyGroup = (): CompiledAnimation => ({
    duration: 1,
    events: [modelKey(1, { name: 'hit' })],
    drawOrder: [modelKey(0, { offsets: [{ slot: 's1', offset: -1 }, { slot: 's0', offset: 1 }] })],
    attachments: new Map([['default', new Map([['s0', new Map([['m', { sequence: [modelKey(0, { mode: 'loop' })], deform: [modelKey(0, { vertices: [1] })] }]])]])]]),
    constraints: {
      slider: new Map([['sl', new Map([['mix', [modelKey(0, { value: 0.5 })]]])]]),
      physics: new Map([['ph', new Map([['mix', [modelKey(0, { value: 0.5 })]]])], [EVERY_GLOBAL_PHYSICS, new Map([['wind', [modelKey(0, { value: 2 })]]])]]),
      path: new Map([['pc', new Map([['position', [modelKey(0, { value: 0.25 })]]])]]),
      transform: new Map([['tc', [modelKey(0, { mixRotate: 0.5 })]]]),
      ik: new Map([['ikc', [modelKey(0, { mix: 0.5, bendPositive: false, compress: false, stretch: true })]]]),
    },
    bones: new Map([['b', new Map([['rotate', [modelKey(0, { value: 5, curve: 'stepped' }), modelKey(1, { value: 5 })]]])]]),
    slots: new Map([['s0', new Map([['alpha', [modelKey(0, { value: 1 })]]])]]),
  });
  const everyGroupText =
    '{"slots":{"s0":{"alpha":[{"time":0,"value":1}]}},' +
    '"bones":{"b":{"rotate":[{"time":0,"value":5,"curve":"stepped"},{"time":1,"value":5}]}},' +
    '"ik":{"ikc":[{"time":0,"mix":0.5,"bendPositive":false,"stretch":true}]},' +
    '"transform":{"tc":[{"time":0,"mixRotate":0.5}]},' +
    '"path":{"pc":{"position":[{"time":0,"value":0.25}]}},' +
    '"physics":{"ph":{"mix":[{"time":0,"value":0.5}]},"":{"wind":[{"time":0,"value":2}]}},' +
    '"slider":{"sl":{"mix":[{"time":0,"value":0.5}]}},' +
    '"attachments":{"default":{"s0":{"m":{"deform":[{"time":0,"vertices":[1]}],"sequence":[{"time":0,"mode":"loop"}]}}}},' +
    '"drawOrder":[{"time":0,"offsets":[{"slot":"s0","offset":1},{"slot":"s1","offset":-1}]}],' +
    '"events":[{"time":1,"name":"hit"}]}';
  const READ_ORDER = ['slots', 'bones', 'ik', 'transform', 'path', 'physics', 'slider', 'attachments', 'drawOrder', 'events'] as const;

  // --- MA01: every group, in `readAnimation`'s order --------------------------
  {
    const probes: string[] = [];
    const emitted = emitAnimation(everyGroup(), setupIndex);
    const text = JSON.stringify(emitted);
    if (text !== everyGroupText) probes.push(`the hand-built animation emits ${text}`);
    // `path` and `slider` are the two groups the key-order table's `animation`
    // row does not list, so their positions are this emitter's alone.
    const moved = animationsAsFileText({ x: withKeyMoved(emitted, 'path', 'physics') });
    if (moved === animationsAsFileText({ x: emitted })) probes.push('`path` moved after `physics` reads the same after both passes, so the emitter\'s position is not the byte');
    const compiledGroups = everyFile === undefined ? [] : Object.keys(everyFile);
    if (everyCompiled.result === null) probes.push(`the every-group probe did not compile: ${everyCompiled.refusal}`);
    else if (JSON.stringify(compiledGroups) !== JSON.stringify(READ_ORDER)) probes.push(`compiled, "every" writes the groups [${compiledGroups.join(', ')}]`);
    const held = probes.length === 0;
    say(
      'MA01_AN_ANIMATION_CARRYING_EVERY_GROUP_WRITES_THEM_IN_READANIMATIONS_ORDER',
      held,
      probeDetail(held, probes, `a model animation carrying all ten groups, each collection inserted in reverse, emits exactly ${everyGroupText}; \`path\` moved after \`physics\` still differs after both passes; compiled, the probe's "every" — tracks stated slot, physics, bone, physics "*", bone, physics, path, slider — writes [${compiledGroups.join(', ')}]`),
      'issue #921: the ten groups are the emitter\'s, in `readAnimation`\'s reading order (census §3, *Layout and order*); the `animation` row of the key-order table lists eight of them, so `path` and `slider` sit where this emitter puts them and nowhere else restores them',
    );
  }

  // --- MA02: one group alone -------------------------------------------------
  {
    const probes: string[] = [];
    const full = everyGroup();
    const only: Record<(typeof READ_ORDER)[number], CompiledAnimation> = {
      slots: modelAnimation({ slots: full.slots }),
      bones: modelAnimation({ bones: full.bones }),
      ik: modelAnimation({ constraints: { ...modelAnimation().constraints, ik: full.constraints.ik } }),
      transform: modelAnimation({ constraints: { ...modelAnimation().constraints, transform: full.constraints.transform } }),
      path: modelAnimation({ constraints: { ...modelAnimation().constraints, path: full.constraints.path } }),
      physics: modelAnimation({ constraints: { ...modelAnimation().constraints, physics: full.constraints.physics } }),
      slider: modelAnimation({ constraints: { ...modelAnimation().constraints, slider: full.constraints.slider } }),
      attachments: modelAnimation({ attachments: full.attachments }),
      drawOrder: modelAnimation({ drawOrder: full.drawOrder }),
      events: modelAnimation({ events: full.events }),
    };
    for (const group of READ_ORDER) {
      const keys = Object.keys(emitAnimation(only[group], setupIndex));
      if (JSON.stringify(keys) !== JSON.stringify([group])) probes.push(`an animation holding only ${group} writes [${keys.join(', ')}]`);
    }
    const none = JSON.stringify(emitAnimation(modelAnimation(), setupIndex));
    if (none !== '{}') probes.push(`an animation holding nothing writes ${none}`);
    const held = probes.length === 0;
    say(
      'MA02_AN_ANIMATION_HOLDING_ONE_GROUP_WRITES_THAT_GROUP_ALONE',
      held,
      probeDetail(held, probes, `each of the ${READ_ORDER.length} groups held alone writes an object of that one key, and an animation holding nothing writes {}`),
      'issue #921: each group is written only when non-empty — the ten conditional lines the assembly had — which is what keeps an animation that keys one kind of thing an object of one group',
    );
  }

  // --- MA03: the editor's animation order and its refusal, raised by the emitter --
  {
    const probes: string[] = [];
    // `PS49`'s folder row: the pair the stored round trips leave open.
    const names = ['idle', 'Fx/a', 'fx/b'];
    const body = { duration: 1, tracks: [{ bone: 'a', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 1, v: [5] }] }] };
    const viaCompile = compileAnimationsProbe(Object.fromEntries(names.map((name) => [name, name === 'idle' ? ANIMATIONS_PROBE_IDLE : body])));
    let viaEmitter = '';
    try {
      emitAnimations(new Map(names.map((name) => [name, modelAnimation()])), setupSlots, editorAnimationOrder);
      probes.push('the emitter keyed the names instead of refusing them');
    } catch (err) {
      viaEmitter = err instanceof CompileError ? err.message : `not a CompileError: ${(err as Error).message}`;
    }
    if (viaCompile.result !== null) probes.push('compile() built the rig instead of refusing the names');
    else if (viaEmitter !== viaCompile.refusal) probes.push(`the emitter says "${viaEmitter.slice(0, 160)}…" and compile() says "${viaCompile.refusal.slice(0, 160)}…"`);
    if (!/have no one order/.test(viaEmitter) || !viaEmitter.includes('"Fx/a"') || !viaEmitter.includes('"fx/b"')) probes.push('the refusal does not name both names in the order refusal\'s words');
    const ordered = Object.keys(emitAnimations(new Map(['turn10', 'turn2', 'zoom'].map((name) => [name, modelAnimation()])), setupSlots, editorAnimationOrder));
    if (JSON.stringify(ordered) !== JSON.stringify(['turn2', 'turn10', 'zoom'])) probes.push(`turn10, turn2, zoom are keyed [${ordered.join(', ')}]`);
    const asHeld = Object.keys(emitAnimations(new Map(['turn10', 'turn2', 'zoom'].map((name) => [name, modelAnimation()])), setupSlots, (list) => [...list]));
    if (JSON.stringify(asHeld) !== JSON.stringify(['turn10', 'turn2', 'zoom'])) probes.push(`an identity order keys [${asHeld.join(', ')}], so the order is not the one passed in`);
    const held = probes.length === 0;
    say(
      'MA03_A_NAME_SET_THE_EDITOR_COULD_KEY_TWO_WAYS_IS_REFUSED_BY_THE_EMITTER_IN_THE_WORDS_COMPILE_RAISES',
      held,
      probeDetail(held, probes, `[${names.join(', ')}] is refused by \`emitAnimations\` and by \`compile\` with one sentence, "${viaEmitter.slice(0, 90)}…"; turn10, turn2, zoom are keyed turn2, turn10, zoom; an identity order keys them as held`),
      'issue #921: the name order and its refusal moved to where the names are keyed, and kept their sentence and class — `PS49` plants the same pair through `compile`, and this holds the two routes to one text',
    );
  }

  {
    const names = ['idle', '__proto__', 'constructor'];
    const { result, refusal } = compileAnimationsProbe(Object.fromEntries(names.map((name) => [name, ANIMATIONS_PROBE_IDLE])));
    const probes: string[] = [];
    if (result === null) probes.push(refusal);
    else {
      const file = JSON.parse(result.skeletonText).animations;
      for (const name of names) {
        if (!Object.hasOwn(result.declaredDurations, name)) probes.push(`the duration table lost "${name}"`);
        if (!Object.hasOwn(file, name)) probes.push(`the emitted animations lost "${name}"`);
      }
    }
    const held = probes.length === 0;
    say(
      'MA1984_ANIMATION_NAMES_ARE_OWN_KEYS',
      held,
      probeDetail(held, probes, `the duration table and the emitted animation table both own [${names.join(', ')}]`),
      'A09 cannot compare the declarations with the loaded animations if both tables silently drop the same name.',
    );
  }

  // --- MA04: the every-global physics timeline at the empty name, in its position --
  {
    const probes: string[] = [];
    const modelTargets = everyModel === undefined ? [] : [...everyModel.constraints.physics.keys()];
    const fileTargets = Object.keys((everyFile?.physics ?? {}) as Record<string, unknown>);
    if (JSON.stringify(modelTargets) !== JSON.stringify(['tq', EVERY_GLOBAL_PHYSICS, 'ph'])) probes.push(`the model holds the physics targets [${modelTargets.join(', ')}]`);
    if (JSON.stringify(fileTargets) !== JSON.stringify(['tq', '', 'ph'])) probes.push(`the file writes the physics targets ${JSON.stringify(fileTargets)}`);
    const first = modelAnimation({
      constraints: {
        ...modelAnimation().constraints,
        physics: new Map([[EVERY_GLOBAL_PHYSICS, new Map([['mix', [modelKey(0)]]])], ['ph', new Map([['mix', [modelKey(0)]]])]]),
      },
    });
    const firstTargets = Object.keys(emitAnimation(first, setupIndex).physics ?? {});
    if (JSON.stringify(firstTargets) !== JSON.stringify(['', 'ph'])) probes.push(`held first, the every-global target is written at ${JSON.stringify(firstTargets)}`);
    const held = probes.length === 0;
    say(
      'MA04_THE_PHYSICS_TIMELINE_THAT_NAMES_NO_CONSTRAINT_IS_WRITTEN_UNDER_THE_EMPTY_NAME_WHERE_ITS_TRACK_STANDS',
      held,
      probeDetail(held, probes, `tracks keying "tq", "*", "ph" are held as [${modelTargets.join(', ')}] and written ${JSON.stringify(fileTargets)}; held first, "*" is written first`),
      'issue #921: the census drafted the every-global timelines as a collection of their own, and the base writes them BETWEEN named ones — `wob_b, "", wob` for tracks in that order, measured before the cut — which a separate collection cannot restate; `readAnimation` also applies the timelines in that order. So the model keys it by the motion spec\'s own name `*` in the physics map, and the empty name is the emitter\'s spelling',
    );
  }
}
