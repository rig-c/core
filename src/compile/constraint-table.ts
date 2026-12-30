import { CompileError } from '../errors.ts';
import { f32 } from '../core/float32.ts';
import { type CompileResult, type MotionSpec } from '../types.ts';
import { EVERY_GLOBAL_PHYSICS } from '../motion.ts';
import { constraintAt, deformSliderCombinationProblem, type RigSpec } from '../rig.ts';
import { PHYSICS_PARAMS } from '../keyorder.ts';
import { type ModelConstraint, type SkinTable } from '../model.ts';
import { CONSTRAINT_TIMELINES, PHYSICS_COMPONENTS } from './keys-colour.ts';
import { type ConstraintContext, type RigConstraintInput } from './constraints.ts';

export function buildConstraintTable(
  rig: RigSpec,
  rigPath: string,
  motion: MotionSpec,
  boneNames: Set<string>,
  skinTables: Map<string, SkinTable>,
  meshBones: Set<string>,
  withMotionSource: <T>(fn: () => T) => T,
  sliderAnimationTheEditorRepoints: ConstraintContext['sliderAnimationTheEditorRepoints'],
  buildRigConstraint: (spec: RigConstraintInput, ctx: ConstraintContext) => ModelConstraint,
) {
  // -- 4b. constraints -------------------------------------------------------
  // One top-level `constraints` array, `type` per entry. Rig-declared first
  // (structure), then the motion spec's physics table (tuning). A name in both is
  // refused: `mix` timelines resolve by name, and two constraints answering to
  // one name is a timeline driving something nobody chose.
  const constraints: ModelConstraint[] = [];
  const physicsReport: CompileResult['physics'] = [];
  // `ik` and `transform` timelines resolve their target by name AND by type —
  // `findConstraint(name, IkConstraintData)` returns null for a transform
  // constraint of the same name and the parser then throws. So the table this
  // compiler resolves against is keyed by BOTH (issue #692): a name alone is not
  // a constraint in this format, and a rig may declare `leg` once per kind.
  /** `<kind> constraint "<name>"` -> declared. The key is the format's namespace. */
  const constraintDeclared = new Set<string>();
  /** name -> the kinds that declare it, for the refusal that has to say which. */
  const constraintKinds = new Map<string, string[]>();
  /** kind -> the names it declares, for the "the rig declares: …" half of one. */
  const constraintNamesOfKind = new Map<string, string[]>();
  const declareConstraint = (name: string, type: string): void => {
    // Reserved, because a track's `"physics": "*"` is the timeline that names no
    // constraint (issue #726): a physics constraint of that name is one no track
    // could key by name without meaning every global one instead.
    if (type === 'physics' && name === EVERY_GLOBAL_PHYSICS) {
      throw new CompileError(
        `physics constraint "${EVERY_GLOBAL_PHYSICS}": the name is reserved — a motion spec's \`"physics": ` +
          `"${EVERY_GLOBAL_PHYSICS}"\` is the timeline that names no constraint and drives every physics constraint ` +
          'declaring the keyed property global, so a constraint called that could not be keyed by name. Rename it', 'CE_COMPILE_PHYSICS_NAME_RESERVED',
      );
    }
    constraintDeclared.add(constraintAt(type, name));
    constraintKinds.set(name, [...(constraintKinds.get(name) ?? []), type]);
    constraintNamesOfKind.set(type, [...(constraintNamesOfKind.get(type) ?? []), name]);
  };
  /**
   * ik constraint -> its three booleans IN EFFECT: the value it declares, or
   * the parser's default where it declares none. Issue #273.
   *
   * 🚨 `SkeletonJson` reads `bendPositive`, `compress` and `stretch` in TWO
   * places with the same defaults: once on the constraint (`:155`) and once on
   * **every timeline key** (`:912`). A key that omits one does not inherit the
   * constraint's value — it asserts the parser's default. So a rig that declares
   * `bendPositive: false` and an `ik` timeline that keys only `mix` produce a
   * constraint that bends the other way for the whole animation, with the field
   * still in the file and inert: four builds differing only in these flags posed
   * one pose. So a key that states no flag takes the constraint's from this
   * map, and the model's ik key holds all three flags in effect (`ModelKey`).
   * Which of them the file carries is the Spine emitter's: only those that
   * differ from the per-key default (`emitAnimations`, issue #921), which is
   * what this map held before — a rig that says nothing and a key that says
   * nothing already agree, so nothing is written for them.
   */
  const ikFlagsInEffect = new Map<string, Record<string, boolean>>();
  // Which slots can actually show a path, for the path constraint's own check.
  // Read off the skin tables — the model records the file is emitted from —
  // rather than the spec, so it answers the question the runtime asks: is
  // there an attachment of that kind on that slot? (By `kind` since issue #919.)
  const pathSlots = new Map<string, string[]>();
  for (const [skinName, table] of skinTables) {
    for (const [slotName, perSlot] of Object.entries(table)) {
      for (const att of Object.values(perSlot)) {
        if (att.kind !== 'path') continue;
        pathSlots.set(slotName, [...(pathSlots.get(slotName) ?? []), skinName]);
        break;
      }
    }
  }
  const constraintCtx: ConstraintContext = {
    sliderAnimationTheEditorRepoints,
    boneNames,
    slotNames: new Set(rig.slots.map((s) => s.name)),
    pathSlots,
    animationNames: new Set(Object.keys(motion.animations ?? {})),
    animationDurations: new Map(Object.entries(motion.animations ?? {}).map(([name, anim]) => [name, anim.duration])),
  };
  // Read as the raw records they are on disk: `buildRigConstraint` checks every
  // field itself, because a spec that came off a file has whatever the author
  // wrote in it and the union above is a claim about a correct one.
  for (const spec of (rig.constraints ?? []) as unknown as RigConstraintInput[]) {
    constraints.push(buildRigConstraint(spec, constraintCtx));
    declareConstraint(spec.name, spec.type);
    if (spec.type === 'ik') {
      // `flag.dflt` is the per-key default, and the constraint's own parser
      // default is the same value for each of the three
      // (`PARSER_DEFAULTS['ik constraint']` and `['ik key']` in keyorder.ts).
      const inEffect: Record<string, boolean> = {};
      for (const flag of CONSTRAINT_TIMELINES.ik.flags) {
        const declared = spec[flag.field];
        inEffect[flag.field] = typeof declared === 'boolean' ? declared : flag.dflt;
      }
      ikFlagsInEffect.set(spec.name, inEffect);
    }
  }
  withMotionSource(() => {
    for (const [name, spec] of Object.entries(motion.physics ?? {})) {
      // Per kind, like everything else about a constraint name: a rig-declared
      // `ik` and a tuned `physics` constraint of one name are two objects, and
      // two PHYSICS constraints of one name are the pair no timeline can tell
      // apart.
      if (constraintDeclared.has(constraintAt('physics', name))) {
        throw new CompileError(
          `physics constraint "${name}" is declared in both the rig spec and the motion spec's physics table`, 'CE_COMPILE_PHYSICS_DECLARATION_DUPLICATE',
        );
      }
      declareConstraint(name, 'physics');
      if (!boneNames.has(spec.bone)) {
        throw new CompileError(`physics constraint "${name}" targets unknown bone "${spec.bone}"`, 'CE_COMPILE_PHYSICS_BONE_UNKNOWN');
      }
      // A stop's copy and clamps sit right after the rig constraint that swings
      // each link (`src/stop.ts`); this table is emitted after every rig
      // constraint, so a swing here would run after the clamp meant to hold it.
      const stop = (rig.stops ?? []).find((s) => s.links.includes(spec.bone));
      if (stop !== undefined) {
        throw new CompileError(
          `physics constraint "${name}" drives "${spec.bone}", a link stop "${stop.chain}" holds, from the physics table — ` +
            "the table is emitted after every rig constraint, past the stop's copy and clamp, which would read the link " +
            'before this swings it; declare the constraint in the rig spec\'s "constraints"', 'CE_COMPILE_PHYSICS_STOP_ORDER_INVALID',
        );
      }
      // Every component and parameter the table states is held, 0 and the
      // parser's default included; which of them Spine leaves out is the
      // emitter's (`emitConstraint`). `components` is the report's list of the
      // ones that DRIVE, as it always was.
      const entry: ModelConstraint = { kind: 'physics', name, declaredIn: 'motion', bone: spec.bone };
      const components: string[] = [];
      for (const comp of PHYSICS_COMPONENTS) {
        const v = spec[comp];
        if (v === undefined) continue;
        entry[comp] = f32(v);
        if (v !== 0) components.push(comp);
      }
      if (!components.length) {
        // The parser is happy with this and the constraint does nothing at all.
        // A23 catches it too; refusing here means it never reaches the gate.
        throw new CompileError(
          `physics constraint "${name}" drives no component — set at least one of ${PHYSICS_COMPONENTS.join('/')}`, 'CE_COMPILE_PHYSICS_COMPONENTS_EMPTY',
        );
      }
      for (const [param] of PHYSICS_PARAMS) {
        const v = spec[param as keyof typeof spec] as number | undefined;
        if (v === undefined) continue;
        entry[param] = f32(v);
      }
      constraints.push(entry);
      physicsReport.push({
        name,
        bone: spec.bone,
        components,
        mix: spec.mix ?? 1,
        drivesMesh: meshBones.has(spec.bone),
      });
    }
  });

  const combinationProblem = deformSliderCombinationProblem(
    rig.invariants?.deformSliderCombinations,
    'invariants.deformSliderCombinations',
    (name) => constraintKinds.get(name) ?? [],
  );
  if (combinationProblem !== undefined) throw new CompileError(`${rigPath}: ${combinationProblem}`, 'CE_RIG_DEFORM_SLIDER_COMBINATIONS');

  return { constraints, physicsReport, constraintDeclared, constraintKinds, constraintNamesOfKind, ikFlagsInEffect };
}
