import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { probeDetail } from '../../support/report.ts';
import { codeOnly } from '../../support/code-only.ts';
import { ANIMATIONS_PROBE_IDLE } from '../../support/model-fixtures.ts';
import { CompileError } from '../../../src/compile.ts';
import { emitAnimation } from '../../../src/emit_spine.ts';
import { type SpineSkeletonJson } from '../../../src/types.ts';
import { ROOT } from '../../support/root.ts';
import { modelKey, modelAnimation, compileAnimationsProbe, type AnimationProbe } from './probe.ts';

/** The source rules `MA10` holds `compile.ts` to; each entry is a problem found. */
function compileAnimationSourceProblems(text: string): string[] {
  const code = codeOnly(text);
  const count = (re: RegExp): number => (code.match(re) ?? []).length;
  const problems: string[] = [];
  const spine = count(/\bSpine(Animation|TimelineKey)\b/g);
  if (spine !== 0) problems.push(`a Spine animation or timeline-key type is named ${spine} time(s); compile builds model keys`);
  const section = count(/SpineSkeletonJson\['animations'\]/g);
  if (section !== 0) problems.push(`the Spine \`animations\` section type is named ${section} time(s); the emitter writes it`);
  // Called inside `emitSkeleton` since issue #922 (`MD02`), so never here.
  const calls = count(/\bemitAnimations\(/g);
  if (calls !== 0) problems.push(`emitAnimations is called ${calls} time(s); the section is emitted once, inside emitSkeleton`);
  return problems;
}

export function checkOrdering(say: (name: string, ok: boolean, detail: string, why: string) => void, probe: AnimationProbe): void {
  const { everyModel, everyFile, setupIndex } = probe;
  // --- MA09: draw-order moves held as stated, written in setup order --------
  {
    const probes: string[] = [];
    const movesOf = (key: Record<string, unknown> | undefined): string =>
      Array.isArray(key?.offsets) ? (key.offsets as Array<{ slot: string }>).map((move) => move.slot).join(', ') : '(none)';
    const modelMoves = movesOf(everyModel?.drawOrder[0]);
    const fileMoves = movesOf((everyFile?.drawOrder as Array<Record<string, unknown>> | undefined)?.[0]);
    if (modelMoves !== 'trackslot, plain') probes.push(`the model holds the moves [${modelMoves}]`);
    if (fileMoves !== 'plain, trackslot') probes.push(`the file writes the moves [${fileMoves}]`);
    let refusal = '';
    try {
      emitAnimation(modelAnimation({ drawOrder: [modelKey(0, { offsets: [{ slot: 'nope', offset: 1 }] })] }), setupIndex);
    } catch (err) {
      refusal = err instanceof CompileError ? err.message : `not a CompileError: ${(err as Error).message}`;
    }
    if (!refusal.includes('"nope"')) probes.push(`a move naming a slot the model lacks is ${refusal === '' ? 'written' : `refused as "${refusal}"`}`);
    const held = probes.length === 0;
    say(
      'MA09_DRAW_ORDER_MOVES_ARE_HELD_AS_STATED_AND_WRITTEN_IN_SETUP_ORDER',
      held,
      probeDetail(held, probes, `moves stated trackslot, plain are held [${modelMoves}] and written [${fileMoves}]; a move naming a slot the model lacks is refused by name`),
      'issue #921, census §2.1 and §3: the setup-order sort is the format\'s requirement (`readDrawOrder`\'s forward-only cursor), so the model holds the moves as stated and the emitter sorts',
    );
  }

  // --- MA10: compile.ts names no Spine animation type -----------------------
  {
    const probes: string[] = [];
    const source = readFileSync(resolve(ROOT, 'src', 'compile.ts'), 'utf8');
    probes.push(...compileAnimationSourceProblems(source));
    const plants: Array<[string, string]> = [
      ['a Spine key named', `${source}\ntype Back = SpineTimelineKey;\n`],
      ['the section type named', `${source}\ntype Section = SpineSkeletonJson['animations'];\n`],
      ['a second emission', `${source}\nconst again = emitAnimations(animations, slots, editorAnimationOrder);\n`],
    ];
    for (const [label, text] of plants) {
      if (compileAnimationSourceProblems(text).length !== 1) probes.push(`the plant "${label}" raised ${compileAnimationSourceProblems(text).length} problem(s), not one`);
    }
    const held = probes.length === 0;
    say(
      'MA10_COMPILE_NAMES_NO_SPINE_ANIMATION_TYPE_AND_EMITS_THE_ANIMATIONS_ONCE',
      held,
      probeDetail(held, probes, `\`src/compile.ts\`, comments aside, names neither \`SpineAnimation\` nor \`SpineTimelineKey\` nor the \`animations\` section's type, and calls no \`emitAnimations\` (it runs once inside \`emitSkeleton\`, issue #922); each of ${plants.length} plants raises exactly its own problem`),
      'issue #921\'s shape, and #379\'s rule for the animations: the compilers build model keys and the assembly is the one place they become Spine\'s',
    );
  }

  // --- MA11: the model in the spec's order, the file in the editor's --------
  {
    const probes: string[] = [];
    const declared = ['zeta', 'idle', 'Alpha', 'beta10', 'beta2'];
    const body = { duration: 1, tracks: [{ bone: 'a', property: 'rotate', keys: [{ t: 0, v: [0] }, { t: 1, v: [5] }] }] };
    const probe = compileAnimationsProbe(Object.fromEntries(declared.map((name) => [name, name === 'idle' ? ANIMATIONS_PROBE_IDLE : body])));
    const modelOrder = probe.result === null ? [] : [...probe.result.model.animations.keys()];
    const fileOrder = probe.result === null ? [] : Object.keys((JSON.parse(probe.result.skeletonText) as SpineSkeletonJson).animations);
    if (probe.result === null) probes.push(`the order probe did not compile: ${probe.refusal}`);
    if (JSON.stringify(modelOrder) !== JSON.stringify(declared)) probes.push(`the model holds [${modelOrder.join(', ')}]`);
    if (JSON.stringify(fileOrder) !== JSON.stringify(['Alpha', 'beta2', 'beta10', 'idle', 'zeta'])) probes.push(`the file keys [${fileOrder.join(', ')}]`);
    const held = probes.length === 0;
    say(
      'MA11_THE_MODEL_HOLDS_THE_ANIMATIONS_IN_THE_SPECS_ORDER_AND_THE_FILE_KEYS_THEM_IN_THE_EDITORS',
      held,
      probeDetail(held, probes, `declared [${declared.join(', ')}], held [${modelOrder.join(', ')}], keyed [${fileOrder.join(', ')}]`),
      'issue #921, census §2: the order is the emitter\'s (a slider\'s animation is an ordinal the editor re-sorts, #535) and the model holds the spec\'s, which is also the order every refusal names first',
    );
  }
}
