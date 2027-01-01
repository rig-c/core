import { CompileError } from '../errors.ts';
import type { RigSpec } from './spec-types.ts';
import { isObj } from './object.ts';

/** Read the optional declaration identically in the authoring spec and compiled model. */
export function deformSliderCombinationProblem(
  value: unknown,
  at: string,
  kindsOf?: (name: string) => readonly string[],
): string | undefined {
  if (value === undefined) return;
  if (!Array.isArray(value)) return `${at} is ${JSON.stringify(value)}, expected an array of combinations`;
  for (const [i, entry] of value.entries()) {
    const combination = `${at}[${i}]`;
    if (!isObj(entry) || !Array.isArray(entry.inputs) || entry.inputs.length < 2) {
      return `${combination} is ${JSON.stringify(entry)}, expected an object with at least two inputs`;
    }
    const extra = Object.keys(entry).find((key) => key !== 'inputs');
    if (extra !== undefined) return `${combination} has unknown field ${JSON.stringify(extra)}`;
    const seen = new Set<string>();
    for (const [j, input] of entry.inputs.entries()) {
      const path = `${combination}.inputs[${j}]`;
      if (!isObj(input) || typeof input.slider !== 'string' || input.slider.length === 0) {
        return `${path} is ${JSON.stringify(input)}, expected an input with a non-empty slider name and finite value`;
      }
      const extra = Object.keys(input).find((key) => key !== 'slider' && key !== 'value');
      if (extra !== undefined) return `${path} has unknown field ${JSON.stringify(extra)}`;
      const dial = `${path} slider ${JSON.stringify(input.slider)} with value ${typeof input.value === 'number' ? String(input.value) : JSON.stringify(input.value) ?? 'absent'}`;
      if (typeof input.value !== 'number' || !Number.isFinite(input.value)) return `${dial}, expected a finite number`;
      if (seen.has(input.slider)) return `${dial} repeats a slider in this combination`;
      seen.add(input.slider);
      const kinds = kindsOf?.(input.slider);
      if (kinds !== undefined && !kinds.includes('slider')) {
        return kinds.length === 0 ? `${dial} names an unknown slider` : `${dial} names ${kinds.join('/')} constraints, expected a slider`;
      }
    }
  }
}

export function checkFoldExemptions(spec: RigSpec, where: string, slotNames: ReadonlySet<string>): void {
  // `invariants.deformMayFold` — one of the three fields in this file that TURN
  // A CHECK OFF (`consumerDrivenMix` and `idleDrivesMeshes`, below, are the
  // others), so its own shape is checked harder than the fields that turn one on. A
  // typo in a slot name here would silently exempt nothing and gate everything,
  // which reads exactly like the check working; and an exemption with no reason
  // is unreviewable six months later. Both are refused by name.
  const mayFold = spec.invariants?.deformMayFold;
  if (mayFold !== undefined) {
    if (!Array.isArray(mayFold)) {
      throw new CompileError(
        `${where}: invariants.deformMayFold is ${JSON.stringify(mayFold)}, expected an array of { "slot": …, "why": … }`, 'CE_RIG_DEFORM_FOLD_EXEMPTIONS_SHAPE',
      );
    }
    const declared = new Set<string>();
    for (const entry of mayFold) {
      if (!isObj(entry) || typeof entry.slot !== 'string' || entry.slot.length === 0) {
        throw new CompileError(`${where}: every invariants.deformMayFold entry needs a "slot"`, 'CE_RIG_DEFORM_FOLD_SLOT_REQUIRED');
      }
      if (!slotNames.has(entry.slot)) {
        throw new CompileError(
          `${where}: invariants.deformMayFold exempts slot "${entry.slot}", which this rig does not declare — ` +
            'a name that resolves to nothing exempts nothing, and reads like the exemption worked', 'CE_RIG_DEFORM_FOLD_SLOT_UNKNOWN',
        );
      }
      if (declared.has(entry.slot)) {
        throw new CompileError(`${where}: invariants.deformMayFold names slot "${entry.slot}" twice`, 'CE_RIG_DEFORM_FOLD_SLOT_DUPLICATE');
      }
      declared.add(entry.slot);
      if (typeof entry.why !== 'string' || entry.why.trim().length === 0) {
        throw new CompileError(
          `${where}: invariants.deformMayFold entry for slot "${entry.slot}" needs a "why" — this field switches ` +
            'A39_DEFORM_KEEPS_TRIANGLE_WINDING off for that slot, and an exemption nobody can date or justify is ' +
            'how a defect ships as a decision', 'CE_RIG_DEFORM_FOLD_REASON_REQUIRED',
        );
      }
    }
  }
}

export function checkInvariants(spec: RigSpec, where: string, seen: ReadonlySet<string>): void {
  // `invariants.idleDrivesMeshes` — the third field that TURNS A CHECK OFF
  // (issues #855, #858), so it is held to the same standard: the one shape it
  // accepts is `{ "why": … }`, and a `why` that is missing, blank or not a
  // string is refused by name. `true` is refused too, even though it reads like
  // the obvious spelling — a switch with no reason attached is exactly the
  // exemption nobody can review later. Whether the declaration switches off
  // anything is a question about the emitted `idle`, so it is the gate's (A15
  // refuses a stale one), not this parser's.
  const idleDrives = spec.invariants?.idleDrivesMeshes;
  if (idleDrives !== undefined) {
    const shape = '{ "why": "<why this idle deforms meshes on purpose>" }';
    if (!isObj(idleDrives)) {
      throw new CompileError(`${where}: invariants.idleDrivesMeshes is ${JSON.stringify(idleDrives)}, expected ${shape}`, 'CE_RIG_IDLE_MESH_EXEMPTION_SHAPE');
    }
    if (typeof idleDrives.why !== 'string' || idleDrives.why.trim().length === 0) {
      throw new CompileError(
        `${where}: invariants.idleDrivesMeshes needs a "why" (a non-blank string), got ` +
          `${idleDrives.why === undefined ? 'none' : JSON.stringify(idleDrives.why)} — expected ${shape}. This field switches ` +
          'A15_IDLE_NO_MESH_BONE_KEYS off, and an exemption nobody can date or justify is how a defect ships as a decision', 'CE_RIG_IDLE_MESH_REASON_REQUIRED',
      );
    }
  }

  // `invariants.axes` (issue #1351) — a field that TURNS A CHECK ON, and every
  // way an entry could check nothing while reading like it did is refused by
  // name: a bone that resolves to nothing, a line through one bone, a repeated
  // name, a tolerance that is missing or admits every orientation. What it
  // cannot refuse is two `through` bones landing on one world origin: that is
  // a fact about the posed setup pose, constraints included, which this parser
  // does not pose — `A51_BONES_LIE_ALONG_THEIR_DECLARED_AXIS` refuses it by the
  // entry's name.
  const axes = spec.invariants?.axes;
  if (axes !== undefined) {
    const shape = 'an array of { "name": …, "through": [<bone>, <bone>], "bones": [<bone>, …], "tolerance": <degrees> }';
    if (!Array.isArray(axes)) throw new CompileError(`${where}: invariants.axes is ${JSON.stringify(axes)}, expected ${shape}`, 'CE_RIG_AXES_SHAPE');
    const named = new Set<string>();
    for (const [i, entry] of axes.entries()) {
      const field = `invariants.axes[${i}]`;
      if (!isObj(entry) || typeof entry.name !== 'string' || entry.name.length === 0) {
        throw new CompileError(`${where}: ${field} needs a "name" — ${shape}`, 'CE_RIG_AXIS_NAME_REQUIRED');
      }
      const axis = `${field} "${entry.name}"`;
      if (named.has(entry.name)) throw new CompileError(`${where}: ${field}: invariants.axes names "${entry.name}" twice — a failure names its entry, and two entries of one name could not be told apart`, 'CE_RIG_AXIS_NAME_DUPLICATE');
      named.add(entry.name);
      const through: unknown = entry.through;
      if (!Array.isArray(through) || through.length !== 2 || !through.every((b): b is string => typeof b === 'string')) {
        throw new CompileError(`${where}: ${axis}: "through" is ${JSON.stringify(through)}, expected two bone names — the line is drawn through their setup-pose world origins`, 'CE_RIG_AXIS_THROUGH_PAIR');
      }
      for (const [k, bone] of through.entries()) {
        if (!seen.has(bone)) throw new CompileError(`${where}: ${axis}: through[${k}] names bone "${bone}", which this rig does not declare — a line through nothing holds nothing`, 'CE_RIG_AXIS_THROUGH_BONE_UNKNOWN');
      }
      if (through[0] === through[1]) {
        throw new CompileError(`${where}: ${axis}: "through" names bone "${through[0]}" twice — one bone's origin is a point, and a point draws no line`, 'CE_RIG_AXIS_THROUGH_BONE_DUPLICATE');
      }
      const bones: unknown = entry.bones;
      if (!Array.isArray(bones) || bones.length === 0 || !bones.every((b): b is string => typeof b === 'string')) {
        throw new CompileError(`${where}: ${axis}: "bones" is ${JSON.stringify(bones)}, expected a non-empty array of bone names — the bones held to the line`, 'CE_RIG_AXIS_BONES_ARRAY');
      }
      const held = new Set<string>();
      for (const [k, bone] of bones.entries()) {
        if (!seen.has(bone)) throw new CompileError(`${where}: ${axis}: bones[${k}] names bone "${bone}", which this rig does not declare — a name that resolves to nothing is held to nothing, and reads like it was`, 'CE_RIG_AXIS_HELD_BONE_UNKNOWN');
        if (held.has(bone)) throw new CompileError(`${where}: ${axis}: "bones" names bone "${bone}" twice`, 'CE_RIG_AXIS_HELD_BONE_DUPLICATE');
        held.add(bone);
      }
      const tolerance: unknown = entry.tolerance;
      if (typeof tolerance !== 'number' || !Number.isFinite(tolerance) || !(tolerance > 0) || !(tolerance < 90)) {
        throw new CompileError(
          `${where}: ${axis}: "tolerance" is ${tolerance === undefined ? 'absent' : JSON.stringify(tolerance)}; it must be a number of degrees above 0 and below 90, ` +
            'and there is no default — two lines meet at 0° to 90°, so 90 or more admits every orientation and can never fail, ' +
            'and 0 refuses a bone rotated exactly onto the line whenever the posed arithmetic rounds', 'CE_RIG_AXIS_TOLERANCE_RANGE',
        );
      }
    }
  }
}
